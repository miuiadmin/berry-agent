/**
 * compaction/ccr-tools 测试 — 检索工具面（05 §2.1「压缩可逆性 CCR」件 3）。
 *
 * 两路夹具：手工事件（边缘形——缺信封/空区间/渲染形态）+ 全链往返（真
 * SessionLog + 真 createCompactionService fiveStep 落账 → 工具兑付——「标记里
 * 的 hash 必须能兑付」的端到端往返契约，零 mock）。
 *
 * 纪律：不断言摘要算法产物内容（脚本通道返回固定文本非 AI 生成）；断言的是
 * 机制面（标记段/哈希映射/分段窗口/miss 文案）。
 */
import { describe, it, expect } from 'vitest';
import { SessionLog, deriveMessages } from '../session/index.js';
import type { SessionEvent } from '../contracts/index.js';
import type { ToolDefinition } from '../contracts/index.js';
import { createCompactionService } from './service.js';
import type { SummaryChannel } from './types.js';
import { SUMMARY_PREFIX } from './policy.js';
import { ccrHashOf } from './ccr.js';
import { createCcrRetrieveTool, type CcrToolsDeps } from './ccr-tools.js';

/* ---------------- 测试构造件 ---------------- */

/** 手工事件（边缘形测试不走 SessionLog 全真） */
function ev(
  seq: number,
  type: string,
  data: unknown,
  surfaceOp?: { op: 'replace'; start: number; end: number },
): SessionEvent {
  return { seq, type, time: 1_000 + seq, data, ...(surfaceOp ? { surfaceOp } : {}) };
}

/** 构造通过 ②1 摘要质量闸（五段标题 + ≥500 字符）的合规测试摘要，首段保留原 tag 供既有断言定位 */
function validSummary(tag: string): string {
  return [
    `1. 任务概述：${tag}——整理当前会话的任务背景、核心目标与边界条件，便于后续轮次无缝承接与检索对账。`,
    '2. 关键决策：维持契约单一真相源与模块单向依赖边界，所有变更均以确定性纯函数与回归锁覆盖，不引入隐式状态迁移。',
    '3. 未竟事项：继续推进后续轮次验证与边界回归测试，核对异常恢复、分段续取与归档目录恒链，并在收尾前复核门禁。',
    '4. 工具与文件痕迹：已检查相关源码、配置与测试夹具，确认路径映射、接口契约与事件落账顺序一致，关键标识符逐字保留。',
    '5. 下一步建议：按既定计划继续完成余下测试用例并执行类型检查、拓扑门禁与全仓测试，确保改动干净可追溯且符合全部工程纪律。',
    '附注：本摘要严格遵循五段结构与保真纪律，逐字保留文件路径、错误码、配置键与关键决策要点以便后续轮次无缝续接，同时避免冗余复述大段原始日志输出，确保持续压缩后信息完整、语义连贯且体积严格受控。补充核对记录：所有接口契约、事件落账顺序、遮蔽区间边界与回归验证目标均已同步确认，后续执行可直接基于本摘要承接推进，无需重复回放已归档历史原文，必要时可通过检索工具按哈希精准取回。附加核查清单：上下文触发双条件、输出预留扣减、窗口护栏、摘要四拒质量闸、连续失败指数冷却及强制截断最旧轮次降级路均按规范保持一致性，本测试夹具正文满足五段结构与最小长度下限要求。',
  ].join('\n');
}

/** 固定文本摘要通道（脚本单发——非 AI 生成面；自动包装为通过质量闸的五段长摘要） */
function fixedChannel(text: string): SummaryChannel {
  const body = text.trim().length >= 500 && text.includes('任务概述') ? text : validSummary(text);
  return { complete: async () => ({ text: body }) };
}

/** 阈值触发笔（input 100k / 窗 200k = 50% 达阈） */
const FIRE_USAGE = { input: 100_000, contextWindow: 200_000 };

/** 单工具取件 + 执行便利（text 直读——本件恒单 text 块） */
function toolOf(deps: CcrToolsDeps): ToolDefinition {
  const tools = createCcrRetrieveTool(deps);
  expect(tools).toHaveLength(1);
  return tools[0]!;
}
async function run(tool: ToolDefinition, args: Record<string, unknown>): Promise<string> {
  const result = await tool.execute(args, { toolCallId: 't-ccr' });
  expect(result.content).toHaveLength(1);
  expect(result.content[0]!.type).toBe('text');
  return (result.content[0] as { type: 'text'; text: string }).text;
}

/** 末条 surface 事件的 ccrHash（全链夹具的取哈希面） */
function lastHash(log: SessionLog): string {
  const surfaces = log.eventsOfType('compaction/surface');
  return (surfaces[surfaces.length - 1]!.data as { ccrHash: string }).ccrHash;
}

/** n 轮日志（每轮 4 事件 2 消息——turn i = 事件 4(i-1)..4(i-1)+3） */
function turnsLog(turns: number, sessionId = 's-ccr'): SessionLog {
  const log = new SessionLog({ sessionId });
  for (let i = 1; i <= turns; i++) {
    log.append('turn/start', {});
    log.append('user/message', { content: `任务指令 ${i}`, source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${i}` }] });
    log.append('turn/end', { reason: 'completed' });
  }
  return log;
}

/* ---------------- 工具定义面 ---------------- */

describe('ccr_retrieve 工具定义面', () => {
  it('单件定义：名/效面/参数 schema（hash 与 fromMessage 皆可选、禁附加键）', () => {
    const tool = toolOf({ events: () => [] });
    expect(tool.name).toBe('ccr_retrieve');
    expect(tool.effect).toBe('read'); // 只读无审批——obs 族同判
    const schema = tool.parameters as {
      additionalProperties?: boolean;
      properties: Record<string, unknown>;
    };
    expect(schema.additionalProperties).toBe(false);
    expect(Object.keys(schema.properties).sort()).toEqual(['fromMessage', 'hash']);
  });

  it('描述点名标记形与续取法（模型自足消费面——无需另教）', () => {
    const tool = toolOf({ events: () => [] });
    expect(tool.description).toContain('<<ccr:');
    expect(tool.description).toContain('fromMessage');
  });
});

/* ---------------- 目录消费面（hash 缺省） ---------------- */

describe('hash 缺省 → 归档目录', () => {
  it('无归档会话：诚实明示（未压缩过 / 批前历史不可回取）', async () => {
    const text = await run(toolOf({ events: () => [] }), {});
    expect(text).toContain('本会话暂无 CCR 归档');
  });

  it('有归档：逐段哈希/消息数/字符数（hash 传入可取回原文指路）', async () => {
    const log = turnsLog(6);
    const service = createCompactionService({ channel: fixedChannel('压缩完成摘要'), config: { cooldownMs: 0 } });
    service.handleRunSettled({ log, usage: FIRE_USAGE });
    await service.drain();
    const hash = lastHash(log);
    const text = await run(toolOf({ events: () => log.events() }), {});
    expect(text).toContain('已归档压缩段');
    expect(text).toContain(`<<ccr:${hash}>> 4 条消息`);
  });
});

/* ---------------- 全链往返（真 fiveStep 落账 → 工具兑付） ---------------- */

describe('全链往返：标记里的 hash 必须能兑付', () => {
  it('被遮中段原文完整取回（摘要是有损呈现、原文无损归档）', async () => {
    const log = turnsLog(6);
    const service = createCompactionService({ channel: fixedChannel('压缩完成摘要'), config: { cooldownMs: 0 } });
    service.handleRunSettled({ log, usage: FIRE_USAGE });
    await service.drain();

    // 投影面：中段已被遮（模型上下文里没有）
    const projection = JSON.stringify(log.projection());
    expect(projection).not.toContain('任务指令 2');

    // 检索面：哈希兑付原文（含 [user]/[assistant] 角色标注渲染）
    const hash = lastHash(log);
    const text = await run(toolOf({ events: () => log.events() }), { hash });
    expect(text).toContain('[user] 任务指令 2');
    expect(text).toContain('[assistant] 回答 2');
    expect(text).toContain('[user] 任务指令 3');
    expect(text).toContain('已渲染 4/4 条，本段已取尽');
  });

  it('兑付内容 = 遮蔽时点模型可见形（头轮保留段不混入——区间忠实）', async () => {
    const log = turnsLog(6);
    const service = createCompactionService({ channel: fixedChannel('压缩完成摘要'), config: { cooldownMs: 0 } });
    service.handleRunSettled({ log, usage: FIRE_USAGE });
    await service.drain();
    const text = await run(toolOf({ events: () => log.events() }), { hash: lastHash(log) });
    // head 保留段（turn 1）与 tail 段（turn 4-6）不在归档区间
    expect(text).not.toContain('任务指令 1');
    expect(text).not.toContain('任务指令 4');
  });
});

/* ---------------- 分段续取律（冷读闸 M1） ---------------- */

describe('分段续取：预算窗口 + 尾部账', () => {
  async function compactedLog(): Promise<SessionLog> {
    const log = turnsLog(6);
    const service = createCompactionService({ channel: fixedChannel('压缩完成摘要'), config: { cooldownMs: 0 } });
    service.handleRunSettled({ log, usage: FIRE_USAGE });
    await service.drain();
    return log;
  }

  it('预算即止：首条无条件收，随后累加超预算断窗 + 尾部账续取提示', async () => {
    const log = await compactedLog();
    // 小预算注入（15 字符——u2 渲染行 13 字符收下，a2 行 16 字符断窗）
    const text = await run(toolOf({ events: () => log.events(), renderBudgetChars: 15 }), { hash: lastHash(log) });
    expect(text).toContain('[user] 任务指令 2');
    expect(text).not.toContain('回答 2');
    expect(text).toContain('已渲染 1/4 条——续取传 fromMessage=1 可取余下');
  });

  it('续取：fromMessage 接窗取余下', async () => {
    const log = await compactedLog();
    const text = await run(toolOf({ events: () => log.events(), renderBudgetChars: 15 }), {
      hash: lastHash(log),
      fromMessage: 1,
    });
    expect(text).toContain('[assistant] 回答 2');
    expect(text).toContain('已渲染 2/4 条');
  });

  it('极小预算：至少渲染一条（无静默空窗）', async () => {
    const log = await compactedLog();
    const text = await run(toolOf({ events: () => log.events(), renderBudgetChars: 1 }), { hash: lastHash(log) });
    expect(text).toContain('[user] 任务指令 2');
    expect(text).toContain('已渲染 1/4 条');
  });

  it('fromMessage 越界夹取到末条（防御不抛错）', async () => {
    const log = await compactedLog();
    const text = await run(toolOf({ events: () => log.events(), renderBudgetChars: 15 }), {
      hash: lastHash(log),
      fromMessage: 99,
    });
    expect(text).toContain('[assistant] 回答 3');
    expect(text).toContain('已渲染 4/4 条，本段已取尽');
  });

  it('fromMessage 负值与 NaN 皆缺省同窗（2026-09-13 复盘发现 33 补锁——防御夹取不抛错）', async () => {
    const log = await compactedLog();
    const tool = toolOf({ events: () => log.events(), renderBudgetChars: 15 });
    const args = { hash: lastHash(log) };
    const baseline = await run(tool, args); // 缺省 0 起窗
    const neg = await run(tool, { ...args, fromMessage: -3 }); // 负值夹 0
    const nan = await run(tool, { ...args, fromMessage: Number.NaN }); // NaN 缺省化 0
    expect(neg).toBe(baseline);
    expect(nan).toBe(baseline);
    expect(baseline).toContain('已渲染 1/4 条——续取传 fromMessage=1 可取余下'); // 窗确自头位起算
  });

  it('缺省预算 56KiB：常规段一窗取尽', async () => {
    const log = await compactedLog();
    const text = await run(toolOf({ events: () => log.events() }), { hash: lastHash(log) });
    expect(text).toContain('已渲染 4/4 条，本段已取尽');
  });
});

/* ---------------- miss 三态（不抛错、留原因） ---------------- */

describe('miss 三态（诚实文本非异常面）', () => {
  it('态一：哈希不在本会话归档集——伪标记结构性免疫（只扫本会话 surface）', async () => {
    const log = turnsLog(6);
    const service = createCompactionService({ channel: fixedChannel('压缩完成摘要'), config: { cooldownMs: 0 } });
    service.handleRunSettled({ log, usage: FIRE_USAGE });
    await service.drain();
    // 他会话同形哈希（真实计算形——非乱数）必 miss 且零副作用
    const foreign = ccrHashOf([{ type: 'user', seq: 99, content: '他会话内容' }]);
    const tool = toolOf({ events: () => log.events() });
    const text = await run(tool, { hash: foreign });
    expect(text).toContain(`未找到哈希 ${foreign}`);
    expect(text).toContain('可先不传 hash 查看本会话归档目录核对');
    // 零副作用：本会话真归档仍可兑付
    const again = await run(tool, { hash: lastHash(log) });
    expect(again).toContain('任务指令 2');
  });

  it('态二：会话无任何归档（目录态在 hash 位重申 miss 原因）', async () => {
    const log = turnsLog(6); // 未压缩
    const text = await run(toolOf({ events: () => log.events() }), { hash: 'aaaaaaaaaaaaaaaa' });
    expect(text).toContain('未找到哈希 aaaaaaaaaaaaaaaa');
  });

  it('态三a：归档事件缺区间信封（数据形态异常）', async () => {
    const events = [ev(8, 'compaction/surface', { ccrHash: 'x1x1x1x1x1x1x1x1' })]; // 无 surfaceOp
    const text = await run(toolOf({ events: () => events }), { hash: 'x1x1x1x1x1x1x1x1' });
    expect(text).toContain('区间不可读：归档事件缺少区间信封');
  });

  it('态三b：区间内无可重导消息（事件残缺）', async () => {
    const events = [
      ev(0, 'turn/start', {}),
      ev(1, 'turn/end', { reason: 'completed' }),
      ev(2, 'compaction/surface', { ccrHash: 'y1y1y1y1y1y1y1y1' }, { op: 'replace', start: 0, end: 1 }),
    ];
    const text = await run(toolOf({ events: () => events }), { hash: 'y1y1y1y1y1y1y1y1' });
    expect(text).toContain('区间不可读：遮蔽区间内无可重导的消息');
  });

  it('retry 遮蔽区间不可经 CCR 取回（哈希真算形也 miss——2026-09-13 复盘发现 20 补锁）', async () => {
    // llm/retry 携遮蔽信封驱逐失败轮上下文，但非归档面：用与 compaction 同式
    // 的重建路径（区间切片 deriveMessages → ccrHashOf）真算该段哈希——目录无
    // 此键必 miss。与态一（伪标记免疫）的差别：这里哈希就是**本会话真实被
    // 遮蔽内容**的规范哈希，miss 证明的是「retry 遮蔽不归档」契约本身
    const events = [
      ev(0, 'turn/start', {}),
      ev(1, 'user/message', { content: '失败前指令', source: 'user' }),
      ev(2, 'assistant/message', { content: [{ type: 'text', text: '中途失败' }], errorMessage: 'boom' }),
      ev(
        3,
        'llm/retry',
        { attempt: 1, maxAttempts: 3, delayMs: 1_000, phase: 'scheduled', reason: 'transient' },
        { op: 'replace', start: 1, end: 2 },
      ),
    ];
    const retryHash = ccrHashOf(deriveMessages(events.filter((e) => e.seq >= 1 && e.seq <= 2)));
    const text = await run(toolOf({ events: () => events }), { hash: retryHash });
    expect(text).toContain(`未找到哈希 ${retryHash}`);
  });
});

/* ---------------- 渲染形态（投影消息 → 可读文本） ---------------- */

describe('渲染形态：三型投影消息全覆盖', () => {
  it('user/assistant+工具调用/toolResult（含出错形）各自呈现', async () => {
    const events = [
      ev(0, 'turn/start', {}),
      ev(1, 'user/message', { content: '装个文件', source: 'user' }),
      ev(2, 'assistant/message', { content: [{ type: 'text', text: '好的' }] }),
      ev(3, 'tool/call', { toolCallId: 'c1', name: 'read_file', arguments: '{"path":"a.txt"}' }),
      ev(4, 'tool/result', { toolCallId: 'c1', content: '文件内容' }),
      ev(5, 'assistant/message', { content: [{ type: 'text', text: '再试写入' }], errorMessage: '连接中断' }),
      ev(6, 'tool/call', { toolCallId: 'c2', name: 'write_file', arguments: '{}' }),
      ev(7, 'tool/result', { toolCallId: 'c2', content: '只读盘不可写', error: 'EACCES' }),
      // 信封 [0,7]：surface 自身 seq 8 在区间外——切片不含自身（无自遮蔽）
      ev(8, 'compaction/surface', { ccrHash: 'z1z1z1z1z1z1z1z1' }, { op: 'replace', start: 0, end: 7 }),
    ];
    const text = await run(toolOf({ events: () => events }), { hash: 'z1z1z1z1z1z1z1z1' });
    expect(text).toContain('[user] 装个文件');
    expect(text).toContain('[assistant] 好的');
    expect(text).toContain('· 工具调用 read_file(c1) 参数: {"path":"a.txt"}');
    expect(text).toContain('[toolResult read_file] 文件内容');
    expect(text).toContain('· 错误: 连接中断'); // assistant 终态轮失败说明（stopReason=error 形）
    expect(text).toContain('[toolResult·出错 write_file] 只读盘不可写');
    expect(text).toContain('已渲染 5/5 条，本段已取尽');
  });
});

/* ---------------- 迭代链目录恒链（真二次压缩） ---------------- */

describe('二次压缩：目录恒链 + 双哈希均可兑付', () => {
  it('第二份摘要载体列全两段归档；首段哈希在其载体被遮后仍可取回', async () => {
    const log = turnsLog(10);
    const service = createCompactionService({ channel: fixedChannel('迭代摘要'), config: { cooldownMs: 0 } });
    service.handleRunSettled({ log, usage: FIRE_USAGE });
    await service.drain();
    const hash1 = lastHash(log);
    const surface1 = log.eventsOfType('compaction/surface')[0]!.data as {
      occludedMessages: number;
      occludedChars: number;
    };

    // 追加两轮再压——第二段区间并入迭代链（含前份载体所在区）
    for (let i = 11; i <= 12; i++) {
      log.append('turn/start', {});
      log.append('user/message', { content: `任务指令 ${i}`, source: 'user' });
      log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${i}` }] });
      log.append('turn/end', { reason: 'completed' });
    }
    service.handleRunSettled({ log, usage: FIRE_USAGE });
    await service.drain();

    const surfaces = log.eventsOfType('compaction/surface');
    expect(surfaces).toHaveLength(2);
    const hash2 = (surfaces[1]!.data as { ccrHash: string }).ccrHash;
    expect(hash2).not.toBe(hash1);

    // 第二份载体：目录恒链——两段标记行都在（首段哈希经目录仍可达）
    const summaries = log
      .events()
      .filter((e) => e.type === 'user/message' && (e.data as { source?: string }).source === 'compaction');
    const second = summaries[summaries.length - 1]!.data as { content: string };
    expect(second.content.startsWith(`${SUMMARY_PREFIX} 1. 任务概述：迭代摘要`)).toBe(true);
    expect(second.content).toContain(
      `<<ccr:${hash1}>> 原文已归档（${surface1.occludedMessages} 条消息 / ${surface1.occludedChars} 字符）`,
    );
    // 次段字符量随投影定——正则收口（首段摘要载体在时间序上位轮 10 后，次段
    // 区间 [29,37] 含轮 8-10 的 5 条消息——u8,a8,u9,a9,u10）
    expect(second.content).toMatch(new RegExp(`<<ccr:${hash2}>> 原文已归档（5 条消息 / \\d+ 字符）$`));

    // 双哈希均可兑付：首段原文（turns 2-7）+ 次段原文（turns 8-10）
    const tool = toolOf({ events: () => log.events() });
    const first = await run(tool, { hash: hash1 });
    expect(first).toContain('任务指令 2');
    expect(first).toContain('回答 7');
    const secondText = await run(tool, { hash: hash2 });
    expect(secondText).toContain('任务指令 8');
    expect(secondText).toContain('任务指令 10');
    expect(secondText).not.toContain('任务指令 2');
  });
});

describe('压缩批 E：多区间块的 CCR（05 §2.1 压缩可逆性 CCR 归档映射行尾 2026-12-06 批注〔续接完整性律〕）', () => {
  /** 真驱动形问答回合（user 先落）+ 桥接计量笔 */
  function ledgerTurn(log: SessionLog, n: number): void {
    log.append('user/message', { content: `第${n}轮任务`, source: 'user' });
    log.append('turn/start', {});
    log.append('assistant/message', { content: [{ type: 'text', text: `第${n}轮回执` }], stopReason: 'stop' });
    log.append('turn/end', { reason: 'completed' });
    log.append('llm/usage', {
      callId: `usage:${n}`,
      model: 'seed/m1',
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      priority: 'foreground',
    });
  }

  /** 失败尾 + retry 载体（蒙布 [错误 assistant, 高水位]） */
  function retryHole(log: SessionLog): void {
    log.append('user/message', { content: '将失败的指令', source: 'user' });
    log.append('turn/start', {});
    const corpse = log.append('assistant/message', { content: [], stopReason: 'error', errorMessage: 'x' });
    log.append('turn/end', { reason: 'error' });
    const end = log.events().length - 1;
    const seqs: number[] = [];
    for (let seq = corpse.seq; seq <= end; seq++) seqs.push(seq);
    log.appendWithSurfaceOp(
      'llm/retry',
      { attempt: 1, maxAttempts: 5, delayMs: 0, phase: 'scheduled', reason: 'overflow' },
      { op: 'replace', start: corpse.seq, end },
      seqs,
    );
  }

  it('多区间块：目录一压缩一条（只认主遮蔽指令）、从遮蔽指令不携 ccrHash、检索命中主指令后原文 = 同一 summarySeq 全部区间（按 seq 序、续取位跨区间连续）、ccrHash = 并集哈希', async () => {
    const log = new SessionLog({ sessionId: 's-ccr-multi' });
    for (let n = 1; n <= 6; n++) ledgerTurn(log, n);
    retryHole(log);
    for (let n = 7; n <= 11; n++) ledgerTurn(log, n);
    const service = createCompactionService({
      channel: fixedChannel('多区间摘要'),
      config: { cooldownMs: 0, tailKeep: 4 },
    });
    service.handleRunSettled({ log, usage: FIRE_USAGE });
    await service.drain();
    const surfaces = log.eventsOfType('compaction/surface');
    expect(surfaces.length).toBeGreaterThanOrEqual(2); // 多区间块（蒙布两侧 + 载体之后——续接完整性律）
    const summarySeq = (surfaces[0]!.data as { summarySeq: number }).summarySeq;
    // 同一 summarySeq；首条 = 主遮蔽指令（携 ccrHash），其余 = 从遮蔽指令（不携 ccrHash）；规模两件 = 合计
    const endData = log.eventsOfType('compaction/end').at(-1)!.data as {
      occludedMessages: number;
      occludedChars: number;
    };
    surfaces.forEach((surface, index) => {
      expect(surface.data).toMatchObject({
        summarySeq,
        occludedMessages: endData.occludedMessages,
        occludedChars: endData.occludedChars,
      });
      expect('ccrHash' in (surface.data as object)).toBe(index === 0);
    });
    // 目录一压缩一条
    const tool = toolOf({ events: () => log.events() });
    const directory = await run(tool, {});
    expect(directory.match(/<<ccr:[0-9a-f]{16}>>/g)).toHaveLength(1);
    expect(directory).toContain(`${endData.occludedMessages} 条消息`);
    // 命中主指令后原文 = 全部区间的并集（按 seq 序）；从指令的哈希位缺席——无第二检索键
    const hash = (surfaces[0]!.data as { ccrHash: string }).ccrHash;
    const union = surfaces.flatMap((surface) =>
      deriveMessages(
        log.events().filter((event) => event.seq >= surface.surfaceOp!.start && event.seq <= surface.surfaceOp!.end),
      ),
    );
    expect(union).toHaveLength(endData.occludedMessages);
    const text = await run(tool, { hash });
    // 原文 = 全部区间的并集按 seq 序（逐条在场）
    for (const message of union) {
      // 逐条正文在场（问答两型——本夹具无工具结果）
      if (message.type === 'toolResult') throw new Error('夹具自证失败：问答日志不应出现工具结果');
      const content =
        message.type === 'assistant'
          ? message.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
          : String(message.content);
      expect(text, `并集消息 ${message.seq}`).toContain(content);
    }
    expect(text).not.toContain('第1轮任务'); // head 保首个完整 turn——不在任何区间
    expect(text).not.toContain('第11轮任务'); // tail 保留（tailKeep 4 = 末 2 轮）
    expect(union.some((message) => message.type === 'assistant' && message.stopReason === 'error')).toBe(false); // 蒙布孔内的尸体——不二次遮蔽、不入并集
    expect(text).toContain('本段已取尽');
    // 续取位在并集上跨区间连续：小预算分多窗 → fromMessage 续取恰接前窗末条，直至取尽；全窗拼接 = 大窗全文
    const small = toolOf({ events: () => log.events(), renderBudgetChars: 120 });
    const bodyOf = (piece: string): string => piece.split('\n\n（已渲染')[0]!;
    const pieces: string[] = [];
    let from = 0;
    let windows = 0;
    for (;;) {
      const piece = await run(small, { hash, fromMessage: from });
      windows += 1;
      pieces.push(bodyOf(piece));
      const rendered = Number(/已渲染 (\d+)\//.exec(piece)![1]);
      expect(rendered, `窗 ${windows}`).toBeGreaterThan(from);
      if (piece.includes('本段已取尽')) {
        expect(rendered).toBe(endData.occludedMessages);
        break;
      }
      from = rendered;
      expect(windows).toBeLessThan(endData.occludedMessages); // 防死循环
    }
    expect(windows).toBeGreaterThan(1); // 确实分窗
    expect(pieces.join('\n\n')).toBe(bodyOf(text)); // 无重无漏——续取位跨区间连续
    // ccrHash = 并集哈希（各区间并集按 seq 序的规范化 JSON——与逐区间拼接同值）
    expect(ccrHashOf(union)).toBe(hash);
  });
});
