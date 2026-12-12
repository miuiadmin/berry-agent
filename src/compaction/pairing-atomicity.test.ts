/**
 * compaction 配对完整律与五步骨架原子性回归锁（05 §2.1「tail 界」「五步骨架」两段
 * 2026-12-05 批注【批 B·①】–【批 B·④】及同日主控裁定注 / 补充注；用户真机报
 * 「上下文满了没有触发自动压缩」——研究工作流坐实的第二层病灶）。
 *
 * 修前缺陷（dev `ca713a4`）：
 *  - 区间规划的 tail 锚落在工具结果消息上时，终点取「锚 seq − 1」即切断 tool/call
 *    与 tool/result 的配对——遮蔽指令被会话正门拒写；工具密集会话几乎每轮结算必中，
 *    阈值 / 溢出 / 手动三路同一规划器同败；
 *  - 失败收口只包算法执行一段：start 与摘要落账在收口之外，遮蔽指令被拒即留
 *    「孤 start + 孤摘要」而无 end——摘要模型调用白烧、任务行「正在压缩」悬挂；
 *  - 摘要通道在区间合法性已知之前就被调用；溢出路失败零 warn。
 *
 * 修后不变式（本件逐条锁）：
 *  - 规划区间终点不落任一「assistant 消息 seq（含）→ 该组末条 tool/result seq
 *    （不含）」禁区（事件级）；落禁区即沿候选格回退到不动点；
 *  - 区间定案后、调摘要通道之前先过会话正门只读干跑（同一校验器同一码、零落账）；
 *  - start 之后的摘要落账 / 遮蔽指令 / end 全段纳入失败收口；
 *  - 溢出路失败落一条 warn。
 *
 * 码面冷读清偿（同日）追加锁面——起点对齐律第四形 / 第五形（05 §2.1 边缘纪律段
 * 2026-12-05 两条批注）：连续压缩第三段起恒败（H1 形）、溢出腿自救块紧随 retry
 * 载体之后的压缩链恒败（结构事件尾）两处基线既有缺陷。
 *
 * 纪律：SessionLog 全真（session 件）；摘要通道是注入面（可编程假件）。日志夹具
 * 取真实驱动的落账形（conversation/wiring：user/message 先落、后起 turn；工具批
 * 延续轮不另起 durable turn；assistant 落账后紧跟其 tool/call，结果到账落
 * tool/result）。标记一律为本件自造的固定串（不涉模型生成文本）。
 */
import { describe, expect, it } from 'vitest';
import { SessionLog, deriveMessages, isInterTurnEvent, recoverClosers, splitCharCounts } from '../session/index.js';
import {
  MAX_SEGMENT_RANGES,
  endCutsToolPairing,
  estimateTokensOf,
  normalizeSegmentEnd,
  planSegment,
  SUMMARY_PREFIX,
  UNION_BUDGET_RATIO,
} from './policy.js';
import { createCompactionService, type CompactionServiceOptions } from './service.js';
import type { SummaryChannel } from './types.js';

/* ---------------- 测试构造件 ---------------- */

const makeLog = (sessionId = 's-pair'): SessionLog => new SessionLog({ sessionId });

/** 纯问答回合（真实驱动形：user/message 先落、后起 turn） */
function qaTurn(log: SessionLog, label: string): void {
  log.append('user/message', { content: `任务 ${label}`, source: 'user' });
  log.append('turn/start', {});
  log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${label}` }], stopReason: 'stop' });
  log.append('turn/end', { reason: 'completed' });
}

/**
 * 工具循环回合（真实驱动形——一个 durable turn 内可重复多步）：每步 = assistant
 * （toolUse）→ tool/call×n → tool/result×n；收尾答后 turn/end。
 */
function toolLoopTurn(log: SessionLog, label: string, steps: readonly number[] = [1], finalAnswer = true): void {
  log.append('user/message', { content: `任务 ${label}`, source: 'user' });
  log.append('turn/start', {});
  steps.forEach((calls, i) => {
    log.append('assistant/message', {
      content: [{ type: 'text', text: `调用前说明 ${label}-${i}` }],
      stopReason: 'toolUse',
    });
    for (let k = 1; k <= calls; k++)
      log.append('tool/call', {
        toolCallId: `${label}-${i}-${k}`,
        name: 'read',
        arguments: JSON.stringify({ path: `/tmp/f-${k}.ts` }),
      });
    for (let k = 1; k <= calls; k++)
      log.append('tool/result', { toolCallId: `${label}-${i}-${k}`, content: `结果 ${label}-${i}-${k}` });
  });
  if (finalAnswer)
    log.append('assistant/message', { content: [{ type: 'text', text: `收尾答 ${label}` }], stopReason: 'stop' });
  log.append('turn/end', { reason: 'completed' });
}

/** 六轮纯问答日志（tailKeep 6 常规夹具——骨架原子性用例的底座） */
function sixTurnLog(sessionId = 's-1'): SessionLog {
  const log = makeLog(sessionId);
  for (let i = 1; i <= 6; i++) qaTurn(log, `第${i}轮`);
  return log;
}

/**
 * 工具密集尾日志（研究探针实证形）：2 轮纯问答 → 3 步单工具循环 → 1 轮纯问答。
 * 投影 14 条；tailKeep 6 时 tail 锚 = 第 9 条（第 2 步的工具结果消息）——修前终点
 * 取「锚 seq − 1」即切断该步 assistant 与其结果的配对。
 */
function toolDenseLog(sessionId = 's-1'): SessionLog {
  const log = makeLog(sessionId);
  qaTurn(log, '一');
  qaTurn(log, '二');
  toolLoopTurn(log, '循环', [1, 1, 1]);
  qaTurn(log, '三');
  return log;
}

const rangeSeqs = (start: number, end: number): number[] => {
  const out: number[] = [];
  for (let seq = start; seq <= end; seq++) out.push(seq);
  return out;
};

/**
 * 规划区间过真实会话正门（appendWithSurfaceOp——与 fiveStep 步 4 同形：先落摘要
 * 载体、溯源 = 区间全列 + 载体 seq）。每次调用用新建日志（落账有副作用）。
 */
function gateAccepts(build: () => SessionLog, plan: { start: number; end: number }): boolean {
  const log = build();
  const carrier = log.append('user/message', { content: '摘要载体', source: 'compaction' });
  try {
    log.appendWithSurfaceOp(
      'compaction/surface',
      { summarySeq: carrier.seq },
      { op: 'replace', start: plan.start, end: plan.end },
      [...rangeSeqs(plan.start, plan.end), carrier.seq],
    );
    return true;
  } catch {
    return false;
  }
}

/** 区间内 tool 配对完整性（结构断言——不经正门自证）：区间含 call 必含其 result，反之亦然 */
function pairingIntact(log: SessionLog, plan: { start: number; end: number }): boolean {
  const events = log.events();
  const inRange = (seq: number): boolean => seq >= plan.start && seq <= plan.end;
  for (const event of events) {
    if (event.type !== 'tool/call' && event.type !== 'tool/result') continue;
    const id = (event.data as { toolCallId?: string }).toolCallId;
    const kind = event.type === 'tool/call' ? 'tool/result' : 'tool/call';
    const paired = events.find(
      (other) => other.type === kind && (other.data as { toolCallId?: string }).toolCallId === id,
    );
    if (paired === undefined) continue; // 无对可切（流中断尸体）
    if (inRange(event.seq) !== inRange(paired.seq)) return false;
  }
  return true;
}

/** 构造通过 ②1 摘要质量闸（五段标题 + ≥500 字符）的合规测试摘要 */
function validSummary(tag: string): string {
  return [
    `1. 任务概述：${tag}——整理当前会话的任务背景、核心目标与边界条件，便于后续轮次无缝承接与对账。`,
    '2. 关键决策：维持契约单一真相源与模块单向依赖边界，所有变更均以确定性纯函数与回归锁覆盖，不引入隐式状态迁移。',
    '3. 未竟事项：继续推进后续轮次验证与边界回归测试，核对异常恢复、配对完整与多区间规划稳定性，并在收尾前复核门禁。',
    '4. 工具与文件痕迹：已检查相关源码、配置与测试夹具，确认路径映射、接口契约与事件落账顺序一致，关键标识符逐字保留。',
    '5. 下一步建议：按既定计划继续完成余下测试用例并执行类型检查、拓扑门禁与全仓测试，确保改动干净可追溯且符合全部工程纪律。',
    '附注：本摘要严格遵循五段结构与保真纪律，逐字保留文件路径、错误码、配置键与关键决策要点以便后续轮次无缝续接，同时避免冗余复述大段原始日志输出，确保持续压缩后信息完整、语义连贯且体积严格受控。补充核对记录：所有接口契约、事件落账顺序、遮蔽区间边界与回归验证目标均已同步确认，后续执行可直接基于本摘要承接推进，无需重复回放已归档历史原文，必要时可通过检索工具按哈希精准取回。附加核查清单：上下文触发双条件、输出预留扣减、窗口护栏、摘要四拒质量闸、连续失败指数冷却及强制截断最旧轮次降级路均按规范保持一致性，本测试夹具正文满足五段结构与最小长度下限要求。',
  ].join('\n');
}

/** 可编程摘要通道（计数 + 可注入失败） */
function makeChannel(failWith?: Error) {
  const calls: { prompt: string }[] = [];
  const channel: SummaryChannel = {
    complete: async (request) => {
      calls.push({ prompt: request.prompt });
      if (failWith !== undefined) throw failWith;
      return { text: validSummary(`摘要#${calls.length}`) };
    },
  };
  return { channel, calls };
}

function makeRig(options?: { failWith?: Error } & Partial<CompactionServiceOptions>) {
  const { failWith, config, ...rest } = options ?? {};
  const { channel, calls } = makeChannel(failWith);
  const warns: string[] = [];
  const service = createCompactionService({
    channel,
    now: () => 1_000,
    warn: (message) => warns.push(message),
    config: { cooldownMs: 0, ...config }, // 缺省冷却 0——防抖用例自覆盖
    ...rest,
  });
  return { service, calls, warns };
}

/** 真 token 触发笔（input 100k / 窗 200k = 50% 达阈） */
const FIRE_USAGE = { input: 100_000, contextWindow: 200_000 };

/** 工具密集尾日志在给定 tailKeep 下的 tail 锚消息（末 tailKeep 条的首条） */
const tailAnchorOf = (log: SessionLog, tailKeep: number) => log.projection()[log.projection().length - tailKeep]!;

const tailTypes = (log: SessionLog, count: number): string[] =>
  log
    .events()
    .slice(-count)
    .map((event) => event.type);

/**
 * 一次落账的块形结构断言（压缩批 E——多区间单块压缩的 durable 形：start → 载体 →
 * surface ×N〔同一 summarySeq〕→ end 同步连写；05 §2.1 `compaction/surface` 词表行
 * 2026-12-06 批注）：返回该块区间表（seq 升序、互不相交）。主 / 从遮蔽指令载荷位——首条
 * 携 ccrHash、其余不携；规模两件各条皆携**合计**（与 end 载荷同笔）。
 */
function expectBlockShape(log: SessionLog, before: number, label: string): { start: number; end: number }[] {
  const appended = log.events().slice(before);
  expect(appended[0]?.type, `${label} 块首`).toBe('compaction/start');
  expect(appended[1]?.type, `${label} 摘要载体`).toBe('user/message');
  expect((appended[1]?.data as { source?: string }).source, `${label} 载体归因`).toBe('compaction');
  expect(appended.at(-1)?.type, `${label} 闭段`).toBe('compaction/end');
  const surfaces = appended.slice(2, -1);
  expect(surfaces.length, `${label} 遮蔽指令条数`).toBeGreaterThanOrEqual(1);
  const endData = appended.at(-1)!.data as { occludedMessages?: number; occludedChars?: number };
  surfaces.forEach((surface, index) => {
    expect(surface.type, `${label} 第 ${index + 1} 条`).toBe('compaction/surface');
    expect(surface.data, `${label} 第 ${index + 1} 条载荷`).toMatchObject({
      summarySeq: appended[1]!.seq,
      occludedMessages: endData.occludedMessages,
      occludedChars: endData.occludedChars,
    });
    // 主遮蔽指令携 ccrHash（目录与检索只认首条）；从遮蔽指令不携
    expect('ccrHash' in (surface.data as object), `${label} 第 ${index + 1} 条 ccrHash 位`).toBe(index === 0);
  });
  const ranges = surfaces.map((surface) => ({ start: surface.surfaceOp!.start, end: surface.surfaceOp!.end }));
  for (let i = 0; i < ranges.length; i++) {
    expect(ranges[i]!.start, `${label} 区间 ${i} 起点`).toBeLessThanOrEqual(ranges[i]!.end);
    if (i > 0) expect(ranges[i]!.start, `${label} 区间互不相交`).toBeGreaterThan(ranges[i - 1]!.end);
  }
  return ranges;
}

/* ---------------- 配对完整律（规划面——纯函数） ---------------- */

describe('planSegment 配对完整律（05 §2.1 tail 界批注【批 B·①】）', () => {
  it('工具密集尾：tail 锚落工具结果消息——终点回退到配对完整位、区间过真实正门（修前红：切断 call/result 被正门拒）', () => {
    const plan = planSegment({ events: toolDenseLog().events(), messages: toolDenseLog().projection(), tailKeep: 6 });
    // 断言面非空洞：tail 锚确为工具结果消息（修前「锚 seq − 1」即切配对）
    const anchor = tailAnchorOf(toolDenseLog(), 6);
    expect(anchor.type).toBe('toolResult');
    expect(plan).not.toBeNull();
    // 终点 = 该步 assistant 之前（其 call 与 result 同在区间外）；tail 多保不少保（不越过锚）
    expect(plan!.end).toBeLessThan(anchor.seq);
    expect(pairingIntact(toolDenseLog(), plan!)).toBe(true);
    expect(gateAccepts(toolDenseLog, plan!)).toBe(true);
    // 区间内确有可压正文：首步 assistant 与其结果成对并入，第 2 步起留在 tail
    const occludedSeqs = plan!.occluded.map((message) => message.seq);
    expect(occludedSeqs).toContain(10); // 第 1 步 assistant
    expect(occludedSeqs).toContain(12); // 第 1 步工具结果
    expect(occludedSeqs).not.toContain(13); // 第 2 步 assistant（锚所在步）
  });

  it.each([1, 2, 3, 4, 5, 6])(
    'tailKeep %i：单工具循环尾的规划区间要么过真实正门、要么诚实无段——绝不产切断配对的区间',
    (tailKeep) => {
      const plan = planSegment({ events: toolDenseLog().events(), messages: toolDenseLog().projection(), tailKeep });
      if (plan === null) return;
      expect(pairingIntact(toolDenseLog(), plan)).toBe(true);
      expect(gateAccepts(toolDenseLog, plan)).toBe(true);
    },
  );

  it('并行工具调用（单响应多 toolCall）：tail 锚落并行结果之一——整组同出区间，过真实正门', () => {
    const build = (): SessionLog => {
      const log = makeLog();
      qaTurn(log, '一');
      qaTurn(log, '二');
      toolLoopTurn(log, '并行', [2, 3]);
      qaTurn(log, '三');
      return log;
    };
    // 并行形成败随锚位奇偶——逐个 tailKeep 钉到「锚 = 工具结果」的形上（防夹具落空）
    const anchorIsResult = [1, 2, 3, 4, 5, 6].filter((tailKeep) => {
      const messages = build().projection();
      return messages[messages.length - tailKeep]?.type === 'toolResult';
    });
    expect(anchorIsResult.length).toBeGreaterThan(0);
    for (const tailKeep of [1, 2, 3, 4, 5, 6]) {
      const plan = planSegment({ events: build().events(), messages: build().projection(), tailKeep });
      if (plan === null) continue;
      expect(pairingIntact(build(), plan)).toBe(true);
      expect(gateAccepts(build, plan)).toBe(true);
    }
  });

  it('前次压缩载体落在某组 call 与 result 之间（连退两步）：收口位落禁区即沿候选格回退、区间过正门、前次载体留在区间外', () => {
    const build = (): SessionLog => {
      const log = makeLog();
      qaTurn(log, '一'); // 0..3
      log.append('user/message', { content: '任务 二', source: 'user' }); // 4
      log.append('turn/start', {}); // 5
      log.append('assistant/message', { content: [{ type: 'text', text: '第一步' }], stopReason: 'toolUse' }); // 6
      log.append('tool/call', { toolCallId: 'c1', name: 'read', arguments: '{}' }); // 7
      log.append('tool/result', { toolCallId: 'c1', content: '结果一' }); // 8
      log.append('assistant/message', { content: [{ type: 'text', text: '第二步' }], stopReason: 'toolUse' }); // 9
      log.append('tool/call', { toolCallId: 'c2', name: 'read', arguments: '{}' }); // 10
      // 前次压缩（区间 [4, 5]——仅本轮的 user 消息与 turn/start）落在 c2 的 call 与 result 之间
      log.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' }); // 11
      const carrier = log.append('user/message', { content: '前次摘要', source: 'compaction' }); // 12
      log.appendWithSurfaceOp('compaction/surface', { summarySeq: carrier.seq }, { op: 'replace', start: 4, end: 5 }, [
        4,
        5,
        carrier.seq,
      ]); // 13
      log.append('compaction/end', { reason: 'completed' }); // 14
      log.append('tool/result', { toolCallId: 'c2', content: '结果二' }); // 15
      log.append('assistant/message', { content: [{ type: 'text', text: '收尾答' }], stopReason: 'stop' }); // 16
      log.append('turn/end', { reason: 'completed' }); // 17
      qaTurn(log, '三'); // 18..21
      return log;
    };
    const plan = planSegment({ events: build().events(), messages: build().projection(), tailKeep: 2 });
    // 收口位 = 前次载体 seq（12）落在禁区 [9, 15) 内 → 候选格 11 仍在禁区 → 退到 8
    expect(plan).toEqual(expect.objectContaining({ start: 6, end: 8 }));
    expect(gateAccepts(build, plan!)).toBe(true);
    // 前次摘要载体（seq 12）不被二次并入——遮蔽者不可被自己遮蔽、迭代链承接面维持
    expect(plan!.occluded.some((message) => message.seq === 12)).toBe(false);
  });

  it('纯问答连续两次压缩：第二次区间并入前次摘要载体——终点 = 载体 seq 不被移动（天然并入区间），真实正门通过（对照锁——修前亦绿：锁「不引入」）', async () => {
    const rig = makeRig({ config: { tailKeep: 4 } }); // tail 锚落在前次载体之后——终点收在前次载体位
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const carrierSeq = log
      .events()
      .findLast(
        (event) => event.type === 'user/message' && (event.data as { source?: string }).source === 'compaction',
      )!.seq;

    // 再攒两轮后第二次规划（冷却 0——结算即触发）：起点 = 上次遮蔽终点 + 1
    qaTurn(log, '第七轮');
    qaTurn(log, '第八轮');
    const plan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 4 });
    expect(plan).not.toBeNull();
    expect(plan!.end).toBe(carrierSeq); // H1 形：未被移动的合法位不要求取候选格形
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    // 真实落账过正门：第二段四事件齐全、终因 completed、遮蔽区间终点 = 前次载体 seq
    expect(tailTypes(log, 4)).toEqual(['compaction/start', 'user/message', 'compaction/surface', 'compaction/end']);
    const surfaces = log.events().filter((event) => event.type === 'compaction/surface');
    expect(surfaces).toHaveLength(2);
    expect(surfaces[1]!.surfaceOp).toEqual({ op: 'replace', start: surfaces[0]!.surfaceOp!.end + 1, end: carrierSeq });
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    expect(rig.calls).toHaveLength(2);
    expect(rig.warns).toEqual([]);
  });

  it('事件级禁区：终点恰落 assistant 消息 seq 亦切配对（正门通用形放行、投影留孤儿 toolResult 的盲区——规划面挡住）', () => {
    const log = toolDenseLog();
    const assistantSeqs = log
      .events()
      .filter(
        (event) =>
          event.type === 'assistant/message' && (event.data as { stopReason?: string }).stopReason === 'toolUse',
      )
      .map((event) => event.seq);
    expect(assistantSeqs.length).toBe(3);
    for (const seq of assistantSeqs) expect(endCutsToolPairing(seq, log.events())).toBe(true);
    // 其前一位合法；配对结果位（tool/result seq）起合法
    for (const seq of assistantSeqs) expect(endCutsToolPairing(seq - 1, log.events())).toBe(false);
  });
});

/* ---------------- 五步骨架原子性（服务面） ---------------- */

describe('五步骨架原子性与正门干跑（05 §2.1 五步骨架批注【批 B·②】【批 B·③】、§2.3 批注【批 B·④】）', () => {
  it('阈值路 · 工具密集会话尾：四事件落账 start→摘要→surface→end(completed)、工具结果被遮、投影缩量（修前红：start + 摘要而无 end）', async () => {
    const rig = makeRig();
    const log = toolDenseLog();
    const before = log.projection().length;
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(tailTypes(log, 4)).toEqual(['compaction/start', 'user/message', 'compaction/surface', 'compaction/end']);
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    expect(log.projection().length).toBeLessThan(before);
    // 触发一次只烧一次摘要调用；无失败 warn
    expect(rig.calls).toHaveLength(1);
    expect(rig.warns).toEqual([]);
  });

  it('手动路 /compact · 工具密集会话尾：兑现 compacted（修前红：failed）', async () => {
    const rig = makeRig();
    const log = toolDenseLog();
    await expect(rig.service.compactNow(log)).resolves.toBe('compacted');
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
  });

  it('溢出路 compactForOverflow · 工具密集会话尾：兑现 compacted（修前红：failed）', async () => {
    const rig = makeRig();
    const log = toolDenseLog();
    await expect(rig.service.compactForOverflow(log)).resolves.toBe('compacted');
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
  });

  it('闭段义务：遮蔽指令落账抛错 → 补 end{failed} 后上抛收口为 warn（修前红：孤 start + 孤摘要、无 end）', async () => {
    const rig = makeRig();
    const log = sixTurnLog();
    // 实例级注入桩：正门落账抛错（绕过干跑——专锁闭段义务）
    const injected = new Error('注入：遮蔽指令落账失败');
    log.appendWithSurfaceOp = (() => {
      throw injected;
    }) as never;
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const types = log.events().map((event) => event.type);
    const startIndex = types.lastIndexOf('compaction/start');
    expect(types.slice(startIndex)).toEqual(['compaction/start', 'user/message', 'compaction/end']);
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'failed' });
    expect(String((log.events().at(-1)!.data as { error: string }).error)).toContain('注入：遮蔽指令落账失败');
    expect(rig.warns.some((message) => message.includes('[COMPACTION_FAILED]'))).toBe(true);
  });

  it('溢出路失败可观测：五步任一步失败落一条 warn（修前红：warn 为空）', async () => {
    const rig = makeRig({ failWith: new Error('摘要通道故障') });
    await expect(rig.service.compactForOverflow(sixTurnLog())).resolves.toBe('failed');
    expect(rig.warns.filter((message) => message.includes('[COMPACTION_OVERFLOW_FAILED]'))).toHaveLength(1);
  });

  it('干跑口：同一校验器同一码、零落账零投影步进——合法区间不抛、切断配对的区间抛 SESSION_SURFACE_OP_INVALID', () => {
    const legal = sixTurnLog();
    const legalLength = legal.events().length;
    const legalProjection = legal.projection().length;
    expect(() =>
      legal.dryRunSurfaceOp('compaction/surface', {}, { op: 'replace', start: 4, end: 12 }, rangeSeqs(4, 12)),
    ).not.toThrow();
    expect(legal.events()).toHaveLength(legalLength);
    expect(legal.projection()).toHaveLength(legalProjection);

    const dense = toolDenseLog();
    const denseLength = dense.events().length;
    const denseProjection = dense.projection().length;
    const cutEnd = tailAnchorOf(dense, 6).seq - 1; // 修前规划器会产出的切断位（锚 = 工具结果消息）
    let caught: unknown;
    try {
      dense.dryRunSurfaceOp('compaction/surface', {}, { op: 'replace', start: 4, end: cutEnd }, rangeSeqs(4, cutEnd));
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as { code?: string }).code).toBe('SESSION_SURFACE_OP_INVALID');
    expect(String((caught as Error).message)).toContain('tool 配对被切断');
    expect(dense.events()).toHaveLength(denseLength); // 零落账
    expect(dense.projection()).toHaveLength(denseProjection); // 零投影步进
  });

  it('调整案终点落配对禁区 → 裁剪终点过规划面终点规范化回退到最近合法位（接管缝次序 = 裁剪 → 配对规范化 → 终点侧块首守卫 → 零投影剔除——压缩批 E 05 §2.1 接管缝第 3 条 2026-12-06 批注）——调整生效（零 fallback）、生效区间终点 = 规范化位、块 completed、增量 fold = 全量派生（修前读法〔压缩批 E 前〕：调整案切断配对 → 干跑不过 → fallback(rejected) + 宿主原案续跑；改读缘由：正门通用形无终点规则——放行落在 toolUse assistant 位的终点会令增量 fold ≠ 全量派生，故裁剪终点一律先过规划面规范化）', async () => {
    const dense = toolDenseLog();
    const host = planSegment({ events: dense.events(), messages: dense.projection(), tailKeep: 6 })!;
    const anchor = tailAnchorOf(dense, 6); // tail 锚 = 第 2 步的工具结果消息
    expect(anchor.type).toBe('toolResult');
    expect(host.end).toBeLessThan(anchor.seq); // 断言面非空洞：宿主原案已避开配对禁区
    const adjustedEnd = host.end - 1;
    expect(endCutsToolPairing(adjustedEnd, dense.events())).toBe(true); // 调整终点落配对禁区
    const normalizedEnd = normalizeSegmentEnd(adjustedEnd, dense.events(), dense.projection());
    expect(normalizedEnd).not.toBeNull();
    expect(normalizedEnd!).toBeLessThan(host.end);
    expect(endCutsToolPairing(normalizedEnd!, dense.events())).toBe(false);
    const dispatched: { start: number; end: number }[] = [];
    const rig = makeRig({
      onBeforeCompact: async (input) => {
        dispatched.push({ start: input.plan.start, end: input.plan.end });
        // 调整案 = 宿主原案界内的子区间、终点收在配对禁区
        return { value: { ...input, plan: { ...input.plan, end: adjustedEnd } } };
      },
    });
    const before = dense.events().length;
    rig.service.handleRunSettled({ log: dense, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(dispatched).toEqual([{ start: host.start, end: host.end }]); // 宿主原案在派发之前已过干跑
    // 规范化回退到最近合法位 → 调整生效（零 fallback）；生效区间 = 调整外缘裁剪 + 规范化
    expect(dense.events().filter((event) => event.type === 'compaction/fallback')).toEqual([]);
    expect(expectBlockShape(dense, before, '调整生效')).toEqual([{ start: host.start, end: normalizedEnd }]);
    expect(dense.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    expect(rig.calls).toHaveLength(1);
    // 增量 fold = 全量派生（规范化位不切配对——两端一致）
    expect(dense.projection()).toEqual(deriveMessages(dense.events()));
  });

  /** 实例级注入桩：模拟残留竞态形（规划合法但落账前区间被他路写入相交遮蔽） */
  const injectGateRejection = (log: SessionLog): void => {
    log.dryRunSurfaceOp = (() => {
      throw Object.assign(new Error('残留竞态：区间已被相交遮蔽'), { code: 'SESSION_SURFACE_OP_INVALID' });
    }) as never;
  };

  it('手动路 / 溢出路：干跑不过 → 兑现 failed、start + end(failed) 闭段、不调摘要通道（溢出路另落 warn）', async () => {
    const manualRig = makeRig();
    const manualLog = toolDenseLog();
    injectGateRejection(manualLog);
    const manualBefore = manualLog.events().length;
    await expect(manualRig.service.compactNow(manualLog)).resolves.toBe('failed');
    expect(manualRig.calls).toHaveLength(0);
    expect(
      manualLog
        .events()
        .slice(manualBefore)
        .map((event) => event.type),
    ).toEqual(['compaction/start', 'compaction/end']);
    expect(manualLog.events()[manualBefore]!.data).toMatchObject({
      reason: 'manual',
      willRetry: false,
      summarizer: 'host',
    });
    expect(manualLog.events().at(-1)!.data).toMatchObject({ reason: 'failed' });

    const overflowRig = makeRig();
    const overflowLog = toolDenseLog();
    injectGateRejection(overflowLog);
    const overflowBefore = overflowLog.events().length;
    await expect(overflowRig.service.compactForOverflow(overflowLog)).resolves.toBe('failed');
    expect(overflowRig.calls).toHaveLength(0);
    expect(
      overflowLog
        .events()
        .slice(overflowBefore)
        .map((event) => event.type),
    ).toEqual(['compaction/start', 'compaction/end']);
    expect(overflowLog.events()[overflowBefore]!.data).toMatchObject({ reason: 'overflow', willRetry: false });
    expect(overflowRig.warns.filter((message) => message.includes('[COMPACTION_OVERFLOW_FAILED]'))).toHaveLength(1);
  });

  it('宿主原案干跑不过 → start + end(failed) 闭段、不调摘要通道、落 warn（修前红：先烧一次摘要调用再遭正门拒、留孤摘要）', async () => {
    const log = toolDenseLog();
    const before = log.events().length;
    injectGateRejection(log);
    const rig = makeRig();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(rig.calls).toHaveLength(0); // 摘要通道未被调用
    expect(
      log
        .events()
        .slice(before)
        .map((event) => event.type),
    ).toEqual(['compaction/start', 'compaction/end']);
    expect(log.events()[before]!.data).toMatchObject({
      reason: 'threshold',
      willRetry: true,
      summarizer: 'host',
      basis: 'usage',
      estTokens: 100_000,
    });
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'failed' });
    expect(String((log.events().at(-1)!.data as { error: string }).error)).toContain('残留竞态');
    expect(rig.warns.some((message) => message.includes('[COMPACTION_FAILED]'))).toBe(true);
  });
});

/* ---------------- 连续压缩链与正门起点对齐律第四形（码面冷读甲路须修 F1 清偿） ---------------- */

describe('连续压缩链：起点对齐律第四形「紧随上一压缩块的闭段事件」（05 §2.1 边缘纪律段 2026-12-05 批注）', () => {
  /** 全缓冲里的摘要载体事件（source=compaction 的 user/message） */
  const carriersOf = (log: SessionLog) =>
    log
      .events()
      .filter((event) => event.type === 'user/message' && (event.data as { source?: string }).source === 'compaction');

  it('纯问答经真实服务连续 5 次压缩（H1 形：每段终点 = 前次摘要载体）：全 completed、旧载体逐段并入不堆积（修前红：第 3 段起每触 start + end(failed)）', async () => {
    const rig = makeRig({ config: { tailKeep: 4 } });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const carriers = carriersOf(log); // 首段摘要载体在列
    let lastRangeEnd = log.events().findLast((event) => event.type === 'compaction/surface')!.surfaceOp!.end;
    for (let round = 2; round <= 5; round++) {
      const previousCarrier = carriers.at(-1)!;
      const earlierCarrier = carriers.at(-2); // 第 3 段起在场——其块紧贴在起点之前
      qaTurn(log, `续${round}甲`);
      qaTurn(log, `续${round}乙`);
      const before = log.events().length;
      rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
      await rig.service.drain();
      expect(
        log
          .events()
          .slice(before)
          .map((event) => event.type),
        `第 ${round} 段落账序`,
      ).toEqual(['compaction/start', 'user/message', 'compaction/surface', 'compaction/end']);
      expect(log.events().at(-1)!.data, `第 ${round} 段终因`).toMatchObject({ reason: 'completed' });
      // H1：每段遮蔽终点 = 前次摘要载体 seq（起点落在上一压缩块闭段事件之后）
      const surface = log.events().findLast((event) => event.type === 'compaction/surface')!;
      expect(surface.surfaceOp!.end, `第 ${round} 段终点`).toBe(previousCarrier.seq);
      if (earlierCarrier === undefined) {
        expect(surface.surfaceOp!.start, '第 2 段起点').toBe(lastRangeEnd + 1); // 紧接上次遮蔽终点
      } else {
        // 第 3 段起：起点落在前前压缩块闭段事件之后（第四形）——该块的 surface / end
        // 两件结构事件紧贴在上一段遮蔽终点（= 前次摘要载体）之后
        expect(log.events()[earlierCarrier.seq + 1]!.type).toBe('compaction/surface');
        expect(log.events()[earlierCarrier.seq + 2]!.type).toBe('compaction/end');
        expect(surface.surfaceOp!.start, `第 ${round} 段起点`).toBe(earlierCarrier.seq + 3);
      }
      lastRangeEnd = surface.surfaceOp!.end;
      carriers.push(carriersOf(log).at(-1)!);
    }
    expect(rig.warns).toEqual([]);
    // 投影里只剩最后一段的摘要载体——旧载体全部被后续段并入（迭代链承接面）
    expect(
      log.projection().filter((message) => message.type === 'user' && message.source === 'compaction'),
    ).toHaveLength(1);
  });

  it('随机真实形日志多段压缩：无一次 start + end(failed)——规划起点恒落正门对齐位', async () => {
    // 确定性伪随机（线性同余——不用 Math.random，失败可复现）
    let state = 0x2f6e2b1;
    const next = (bound: number): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state % bound;
    };
    let attempts = 0;
    for (let seed = 0; seed < 24; seed++) {
      const tailKeep = 2 + next(5);
      const rig = makeRig({ config: { tailKeep } });
      const log = makeLog(`s-rand-${seed}`);
      const turns = 5 + next(6);
      for (let t = 0; t < turns; t++) {
        if (next(3) === 0) toolLoopTurn(log, `t${t}`, [1 + next(2), 1 + next(2)], next(4) !== 0);
        else qaTurn(log, `t${t}`);
      }
      for (let round = 0; round < 3; round++) {
        qaTurn(log, `r${round}`);
        if (next(2) === 0) qaTurn(log, `r${round}b`);
        const before = log.events().length;
        rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
        await rig.service.drain();
        attempts += 1;
        const appended = log
          .events()
          .slice(before)
          .map((event) => event.type);
        const failed = log
          .events()
          .slice(before)
          .filter(
            (event) => event.type === 'compaction/end' && (event.data as { reason?: string }).reason === 'failed',
          );
        expect(failed, `seed ${seed} 第 ${round} 段出现失败闭段：${appended.join(',')}`).toEqual([]);
        expect(rig.warns, `seed ${seed}`).toEqual([]);
      }
    }
    expect(attempts).toBe(72); // 断言面非空洞
  });

  it('正门第四形：紧随完整压缩块闭段事件的起点放行；孤儿闭段对与无遮蔽指令的 end 不设第四形（修前红：第四形全拒）', () => {
    const build = (tail: (log: SessionLog) => void): SessionLog => {
      const log = makeLog();
      qaTurn(log, '一');
      qaTurn(log, '二');
      tail(log);
      return log;
    };
    const withBlock = (): SessionLog =>
      build((log) => {
        log.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' }); // 8
        const carrier = log.append('user/message', { content: '摘要', source: 'compaction' }); // 9
        log.appendWithSurfaceOp(
          'compaction/surface',
          { summarySeq: carrier.seq },
          { op: 'replace', start: 0, end: 3 },
          [0, 1, 2, 3, carrier.seq],
        ); // 10
        log.append('compaction/end', { reason: 'completed' }); // 11
        qaTurn(log, '三'); // 12..15
      });
    const occludeFrom = (log: SessionLog, start: number, end: number): unknown => {
      const carrier = log.append('user/message', { content: '摘要二', source: 'compaction' });
      try {
        log.appendWithSurfaceOp('compaction/surface', { summarySeq: carrier.seq }, { op: 'replace', start, end }, [
          ...rangeSeqs(start, end),
          carrier.seq,
        ]);
        return undefined;
      } catch (err) {
        return err;
      }
    };
    // 第四形：start = 12（前一位 compaction/end@11、再前一位携信封的 surface@10）——放行
    expect(occludeFrom(withBlock(), 12, 12)).toBeUndefined();
    // 既有三形不受影响：块后第二回合的起点（start−1 = turn/end）照旧放行
    expect(occludeFrom(withBlock(), 16, 16)).toBeUndefined();
    // 孤儿闭段对（vetoed 的 start + end 两件）：end 前一位不是 surface——不设第四形。
    // 2026-12-05 第五形批随改：落位若是其后的 turn 单元首位（user/message），改由
    // 第五形放行（其间只有结构事件）——第四形自身的两条件改由「闭集外事件落位」
    // 形锁（request/header 既非 turn 单元首位、又不属结构事件闭集——五形皆不设）
    const orphan = build((log) => {
      log.append('compaction/start', { reason: 'threshold', willRetry: true });
      log.append('compaction/end', { reason: 'vetoed' });
      qaTurn(log, '三');
    });
    expect(occludeFrom(orphan, 10, 10)).toBeUndefined(); // 第五形：结构尾之后的 turn 单元首位
    const orphanThenHeader = build((log) => {
      log.append('compaction/start', { reason: 'threshold', willRetry: true });
      log.append('compaction/end', { reason: 'vetoed' });
      log.append('request/header', { config: { model: 'seed/m1' } }); // 10：闭集外事件
      qaTurn(log, '三');
    });
    expect(occludeFrom(orphanThenHeader, 10, 10)).toMatchObject({ code: 'SESSION_SURFACE_OP_INVALID' });
    // 恢复合成的 end{aborted}（无遮蔽指令在前）——不设第四形
    const abortedThenHeader = build((log) => {
      log.append('compaction/end', { reason: 'aborted' }); // 8
      log.append('request/header', { config: { model: 'seed/m1' } }); // 9：闭集外事件
      qaTurn(log, '三');
    });
    expect(occludeFrom(abortedThenHeader, 9, 9)).toMatchObject({ code: 'SESSION_SURFACE_OP_INVALID' });
    // 码面冷读甲路收尾锁缺口闭合（互洽 2）：第四形两条件各补一夹具——
    // ① 裸 compaction/surface（无信封——真实驱动不可产，锁规范句「携 surfaceOp 的 surface」）
    const bareSurface = build((log) => {
      log.append('compaction/surface', { summarySeq: 1 }); // 8：无 surfaceOp
      log.append('compaction/end', { reason: 'completed' }); // 9
      log.append('request/header', { config: { model: 'seed/m1' } }); // 10
      qaTurn(log, '三');
    });
    expect(occludeFrom(bareSurface, 10, 10)).toMatchObject({ code: 'SESSION_SURFACE_OP_INVALID' });
    // ② start−2 非 compaction/surface（retry 载体后紧跟 end——锁规范句「再前一位是 compaction/surface」）
    const retryThenEnd = makeLog();
    retryThenEnd.append('user/message', { content: '将失败', source: 'user' }); // 0
    retryThenEnd.append('turn/start', {}); // 1
    const corpse = retryThenEnd.append('assistant/message', { content: [], stopReason: 'error', errorMessage: 'x' }); // 2
    retryThenEnd.append('turn/end', { reason: 'error' }); // 3
    retryThenEnd.appendWithSurfaceOp(
      'llm/retry',
      { attempt: 1, maxAttempts: 5, delayMs: 0, phase: 'scheduled' },
      { op: 'replace', start: corpse.seq, end: 3 },
      [2, 3],
    ); // 4：retry 载体（携信封）
    retryThenEnd.append('compaction/end', { reason: 'aborted' }); // 5
    retryThenEnd.append('request/header', { config: { model: 'seed/m1' } }); // 6：闭集外事件
    retryThenEnd.append('assistant/message', { content: [{ type: 'text', text: '续入答' }], stopReason: 'stop' }); // 7
    retryThenEnd.append('turn/end', { reason: 'completed' }); // 8
    expect(occludeFrom(retryThenEnd, 6, 8)).toMatchObject({ code: 'SESSION_SURFACE_OP_INVALID' });
  });

  it('干跑口抛非正门码异常：原样上抛不被吞成「区间非法」——阈值路零闭段落账、warn 带原始报文；手动路 promise 拒绝', async () => {
    const injected = new Error('校验器内部故障');
    const thresholdRig = makeRig();
    const thresholdLog = toolDenseLog();
    const before = thresholdLog.events().length;
    thresholdLog.dryRunSurfaceOp = (() => {
      throw injected;
    }) as never;
    thresholdRig.service.handleRunSettled({ log: thresholdLog, usage: FIRE_USAGE });
    await thresholdRig.service.drain();
    expect(thresholdLog.events().slice(before)).toEqual([]); // 零落账——不伪闭段
    expect(thresholdRig.warns.some((message) => message.includes('校验器内部故障'))).toBe(true);

    const manualRig = makeRig();
    const manualLog = toolDenseLog();
    manualLog.dryRunSurfaceOp = (() => {
      throw injected;
    }) as never;
    await expect(manualRig.service.compactNow(manualLog)).rejects.toThrow('校验器内部故障');
    expect(manualLog.events().filter((event) => event.type.startsWith('compaction/'))).toEqual([]);
  });
});

/* ---------------- 溢出腿之后的压缩链与正门起点对齐律第五形（码面冷读甲路收尾须修 F4） ---------------- */

describe('溢出腿之后的压缩链：起点对齐律第五形「结构尾之后的 turn 单元首位」（05 §2.1 边缘纪律段 2026-12-05 第五形批注）', () => {
  /**
   * 修前缺陷（基线 `82e13da` 与 `6acec1e` 同病——码面冷读甲路真驱动复现）：溢出腿在
   * retry 载体〔携遮蔽信封的 llm/retry〕与续入轮之间写入零笔 llm/usage 与自救块
   * （或失败闭段对、llm/retry{exhausted}）；下一次压缩的起点推进越过 retry 载体后
   * 停在 llm/usage / 块首位——正门四形皆不满足 → 干跑拒 → start + end(failed)，
   * 其后阈值 / 溢出 / 手动三路恒败。修后：规划面越过结构事件尾落到 turn 单元首位，
   * 正门第五形放行。
   */

  /** 零笔计量（宿主 complete 路 onUsage 的 durable 笔——溢出腿载体之后的真实形） */
  const usageAt = (log: SessionLog): void => {
    log.append('llm/usage', {
      callId: `usage:${log.events().length}`,
      model: 'seed/m1',
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      priority: 'foreground',
    });
  };

  /**
   * 失败回合 + retry 载体（真实驱动形——conversation/driver occludeFailedTail：
   * 区间 = 错误 assistant 到 durable 高水位〔含 turn/end〕，信封随 llm/retry
   * {scheduled, reason:'overflow'} 携带）+ 载体后的零笔 llm/usage。返回载体 seq。
   */
  function overflowCarrier(log: SessionLog): number {
    log.append('user/message', { content: '将溢出', source: 'user' });
    log.append('turn/start', {});
    const corpse = log.append('assistant/message', {
      content: [],
      stopReason: 'error',
      errorMessage: 'prompt is too long: 213462 tokens > 200000 maximum',
    });
    log.append('turn/end', { reason: 'error' });
    const carrier = log.appendWithSurfaceOp(
      'llm/retry',
      { attempt: 1, maxAttempts: 5, delayMs: 0, phase: 'scheduled', reason: 'overflow' },
      { op: 'replace', start: corpse.seq, end: corpse.seq + 1 },
      [corpse.seq, corpse.seq + 1],
    );
    usageAt(log);
    return carrier.seq;
  }

  /** 续入轮（真实驱动形：turn/start 无 user/message——请求随重播种的投影续入） */
  function resumedTurn(log: SessionLog, label: string): void {
    log.append('turn/start', {});
    log.append('request/header', { config: { model: 'seed/m1' } });
    log.append('assistant/message', {
      content: [{ type: 'text', text: `续入答 ${label}` }],
      stopReason: 'stop',
    });
    log.append('turn/end', { reason: 'completed' });
  }

  /** 自救未成（nothing / failed）之后驱动的终态落账（appendExhausted——overflow 腿收口） */
  const exhaustedOf = (log: SessionLog): void => {
    log.append('llm/retry', {
      attempt: 1,
      maxAttempts: 5,
      delayMs: 0,
      phase: 'exhausted',
      reason: 'overflow',
      errorMessage: 'retry 放弃：failed',
    });
  };

  const endsOf = (log: SessionLog, reason: string) =>
    log
      .events()
      .filter((event) => event.type === 'compaction/end' && (event.data as { reason?: string }).reason === reason);

  /** 投影内摘要载体（user 消息 source=compaction） */
  const carriersInProjection = (log: SessionLog) =>
    log.projection().filter((message) => message.type === 'user' && message.source === 'compaction');

  /**
   * 阈值路一次触发（结算供笔 + 排干）后断言落账 = 一块（多区间 durable 形：start → 载体 →
   * surface ×N 同 summarySeq → end——压缩批 E）且终因 completed；返回该块区间表。
   */
  async function settleCompleted(rig: ReturnType<typeof makeRig>, log: SessionLog, round: string) {
    const before = log.events().length;
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const ranges = expectBlockShape(log, before, `${round} 落账`);
    expect(log.events().at(-1)!.data, `${round} 终因`).toMatchObject({ reason: 'completed' });
    return ranges;
  }

  it('溢出自救成功续入形：自救块紧随 retry 载体——其后 3 次阈值压缩经真实服务全 completed、零 warn；首次阈值触发 = 三区间块〔前次 tail + 前次载体 ｜ 自救块首段〔compaction/start, 载体〕｜ 孔后续入轮起〕、自救块载体并入、投影内载体恒 1（修前红：起点停在 llm/usage 位 → start + end(failed)，其后恒败；压缩批 E 前：自救块载体永久搁浅——修前首个阈值块只压到 retry 区间之前、载体随自救次数累积）', async () => {
    const rig = makeRig({ config: { tailKeep: 4 } });
    const log = makeLog('s-overflow-resumed');
    for (let i = 1; i <= 6; i++) qaTurn(log, `第${i}轮`);
    const carrier = overflowCarrier(log);
    expect(await rig.service.compactForOverflow(log)).toBe('compacted'); // 自救块紧随载体之后
    const rescueSurface = log.events().findLast((event) => event.type === 'compaction/surface')!.surfaceOp!;
    const rescueHead = log.events().findLast((event) => event.type === 'compaction/start')!.seq;
    const rescueCarrier = carriersInProjection(log)[0]!.seq; // 自救块摘要载体（此刻在投影）
    expect(rescueCarrier).toBe(rescueHead + 1);
    const resumedHead = log.events().length;
    resumedTurn(log, '一');
    let previousCarrier = rescueCarrier;
    for (let round = 1; round <= 3; round++) {
      for (let i = 1; i <= 4; i++) qaTurn(log, `增${round}-${i}`);
      // 触发时刻 T（tailKeep 4、锚位非载体——无后移）：末 4 条的首条 seq − 1 与最近 turn/end 取小
      const tailAnchor = log.projection()[log.projection().length - 4]!.seq - 1;
      const boundary = log.lastClosedBoundary();
      const tailBound = Math.min(tailAnchor, boundary);
      const ranges = await settleCompleted(rig, log, `阈值第 ${round} 段`);
      if (round === 1) {
        // 续接完整性律：一次压缩覆盖 retry 蒙布两侧的全部可压消息——三区间一块
        expect(ranges).toHaveLength(3);
        // 首区间 = 前次 tail + 前次载体，止于 retry 区间之前（遮蔽禁界 = retry 的区间首条）
        expect(ranges[0]).toEqual({ start: rescueSurface.end + 1, end: carrier - 3 });
        // 次区间 = 自救块首段〔compaction/start, 载体〕——起点对齐律第六形（前件 = 携信封的 retry 载体）
        expect(ranges[1]).toEqual({ start: rescueHead, end: rescueCarrier });
        expect(log.events()[rescueHead]!.type).toBe('compaction/start');
        // 末区间 = 孔后：越过 retry 区间、retry 载体与自救块结构尾之后的续入轮起——
        // 第五形落位（修前起点停在载体后的 llm/usage 位、干跑拒、failed 闭段）
        expect(ranges[2]!.start).toBe(resumedHead);
        expect(log.events()[resumedHead - 1]!.type).toBe('compaction/end');
        expect(log.events()[resumedHead]!.type).toBe('turn/start');
      } else {
        // 其后每拍两区间：〔前次 tail + 前次载体（上一块载体并入首段末元）｜ 上一块结构尾之后的新 bulk〕
        expect(ranges).toHaveLength(2);
        expect(ranges[0]!.end).toBe(previousCarrier); // 上一块载体入案——迭代链承接、不堆积
      }
      // 末段终点 = 触发时刻 T（bulk 足够大时）；自救块载体 / 上一块载体并入——投影内摘要载体恒 1
      expect(ranges.at(-1)!.end).toBe(tailBound);
      expect(log.projection().some((message) => message.seq === rescueCarrier)).toBe(false);
      expect(carriersInProjection(log)).toHaveLength(1);
      previousCarrier = carriersInProjection(log)[0]!.seq;
    }
    expect(rig.warns).toEqual([]);
    expect(endsOf(log, 'completed')).toHaveLength(4); // 自救 1 + 阈值 3
    expect(endsOf(log, 'failed')).toEqual([]);
  });

  it('溢出自救失败终局形：失败闭段对 + llm/retry{exhausted} 紧随 retry 载体——用户续聊后的压缩链全 completed（修前红：起点停在 llm/usage 位 → start + end(failed)，其后恒败）；压缩批 E：首次阈值触发 = 两区间一块〔首段止于 retry 区间之前 ｜ 越过载体与结构尾落到续聊回合〕、投影内载体恒 1', async () => {
    const failing = makeRig({ failWith: new Error('摘要通道故障') });
    const log = makeLog('s-overflow-exhausted');
    for (let i = 1; i <= 6; i++) qaTurn(log, `第${i}轮`);
    const carrier = overflowCarrier(log);
    expect(await failing.service.compactForOverflow(log)).toBe('failed'); // 失败闭段对紧随载体之后
    exhaustedOf(log);
    // run 已以 failed 终态收场——用户看到报错后换新回合续聊
    const nextHead = log.events().length;
    qaTurn(log, '续聊');
    expect(
      log
        .events()
        .slice(carrier + 1, nextHead)
        .map((event) => event.type),
    ).toEqual(['llm/usage', 'compaction/start', 'compaction/end', 'llm/retry']);
    const rig = makeRig({ config: { tailKeep: 4 } });
    let previousCarrier: number | undefined;
    for (let round = 1; round <= 3; round++) {
      for (let i = 1; i <= 4; i++) qaTurn(log, `增${round}-${i}`);
      const tailAnchor = log.projection()[log.projection().length - 4]!.seq - 1;
      const tailBound = Math.min(tailAnchor, log.lastClosedBoundary());
      const ranges = await settleCompleted(rig, log, `阈值第 ${round} 段`);
      if (round === 1) {
        // 续接完整性律：retry 蒙布两侧的可压消息同一块入案——两区间
        expect(ranges).toHaveLength(2);
        // 首区间止于 retry 区间之前（遮蔽禁界）；次区间越过 retry 载体与结构尾
        // （零笔计量 / 失败闭段对 / retry 终态事实）落到续聊回合的 turn 单元首位
        expect(ranges[0]!.end).toBe(carrier - 3); // retry 区间首条（错误 assistant）之前一位
        expect(ranges[1]!.start).toBe(nextHead);
      }
      // 末段终点 = 触发时刻 T；上一块载体（续接链）并入首段末元——投影内摘要载体恒 1
      expect(ranges.at(-1)!.end).toBe(tailBound);
      if (previousCarrier !== undefined) expect(ranges[0]!.end).toBe(previousCarrier);
      expect(carriersInProjection(log)).toHaveLength(1);
      previousCarrier = carriersInProjection(log)[0]!.seq;
    }
    expect(rig.warns).toEqual([]);
    expect(endsOf(log, 'completed')).toHaveLength(3);
    expect(endsOf(log, 'failed')).toHaveLength(1); // 仅自救那一次（终局形的应有失败）
  });

  it('正门第五形三形：结构尾之后的 turn 单元首位放行（修前红）；闭集外事件夹在其间不设（对照——修前亦拒）；起点为摘要载体不设（对照——修前亦拒）', () => {
    const occludeFrom = (log: SessionLog, start: number, end: number): unknown => {
      const carrier = log.append('user/message', { content: '摘要', source: 'compaction' });
      try {
        log.appendWithSurfaceOp('compaction/surface', { summarySeq: carrier.seq }, { op: 'replace', start, end }, [
          ...rangeSeqs(start, end),
          carrier.seq,
        ]);
        return undefined;
      } catch (err) {
        return err;
      }
    };
    const base = (sessionId: string): SessionLog => {
      const log = makeLog(sessionId);
      qaTurn(log, '一'); // 0..3
      return log;
    };
    // 放行形一：零笔 llm/usage 夹在 turn/end 与下一回合 user/message 之间
    const usageTail = base('s-f5-usage');
    usageAt(usageTail); // 4
    qaTurn(usageTail, '二'); // 5..8
    expect(occludeFrom(usageTail, 5, 8)).toBeUndefined(); // 修前红：前一位是 llm/usage
    // 放行形二：retry 终态事实 + 失败闭段对 + 零笔计量（自救失败终局形的结构尾）
    const exhaustedTail = base('s-f5-exhausted');
    exhaustedOf(exhaustedTail); // 4
    exhaustedTail.append('compaction/start', { reason: 'overflow', willRetry: false }); // 5
    exhaustedTail.append('compaction/end', { reason: 'failed' }); // 6
    usageAt(exhaustedTail); // 7
    qaTurn(exhaustedTail, '二'); // 8..11
    expect(occludeFrom(exhaustedTail, 8, 11)).toBeUndefined(); // 修前红：前一位是 llm/usage
    // 放行形三 / 四（甲路收尾二轮 F5——「非 turn 体事件」勘正）：轮间闲态事件夹在
    // turn/end（或其后的结算计量笔）与下一回合 user/message 之间
    const tierTail = base('s-f5-tier');
    usageAt(tierTail); // 4
    tierTail.append('session/model', { model: 'seed/m2' }); // 5
    qaTurn(tierTail, '二'); // 6..9
    expect(occludeFrom(tierTail, 6, 9)).toBeUndefined(); // 修前红：前一位是 session/model
    const noticeTail = base('s-f5-notice');
    noticeTail.append('session/notice', { level: 'info', text: '样例通知' }); // 4
    qaTurn(noticeTail, '二'); // 5..8
    expect(occludeFrom(noticeTail, 5, 8)).toBeUndefined(); // 修前红：前一位是 session/notice
    // 不设形一：turn 体事件（request/header）出现在 turn/end 与 turn 单元首位之间
    const headerTail = base('s-f5-header');
    headerTail.append('request/header', { config: { model: 'seed/m1' } }); // 4
    qaTurn(headerTail, '二'); // 5..8
    expect(occludeFrom(headerTail, 5, 8)).toMatchObject({ code: 'SESSION_SURFACE_OP_INVALID' });
    // 不设形一（变体）：turn 体事件夹在非 turn 体事件尾与 turn 单元首位之间——倒扫先遇 turn 体事件
    const mixedTail = base('s-f5-mixed');
    usageAt(mixedTail); // 4
    mixedTail.append('request/header', { config: { model: 'seed/m1' } }); // 5
    qaTurn(mixedTail, '二'); // 6..9
    expect(occludeFrom(mixedTail, 6, 9)).toMatchObject({ code: 'SESSION_SURFACE_OP_INVALID' });
    // 不设形二：起点位是摘要载体（事件类型虽是 user/message，但不是 turn 体）
    const carrierHead = base('s-f5-carrier');
    carrierHead.append('compaction/start', { reason: 'threshold', willRetry: true }); // 4
    const carrier = carrierHead.append('user/message', { content: '摘要', source: 'compaction' }); // 5
    carrierHead.appendWithSurfaceOp(
      'compaction/surface',
      { summarySeq: carrier.seq },
      { op: 'replace', start: 0, end: 3 },
      [0, 1, 2, 3, carrier.seq],
    ); // 6
    carrierHead.append('compaction/end', { reason: 'completed' }); // 7
    expect(occludeFrom(carrierHead, 5, 5)).toMatchObject({ code: 'SESSION_SURFACE_OP_INVALID' });
  });

  it('含溢出腿相邻形的随机真实日志：压缩链经真实服务零失败闭段（自救成功续入 / 自救失败续聊两形；溢出前可已有多次压缩）', async () => {
    // 确定性伪随机（线性同余——不用 Math.random，失败可复现）
    let state = 0x51ed270b;
    const next = (bound: number): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state % bound;
    };
    const randomTurn = (log: SessionLog, label: string): void => {
      if (next(3) === 0) toolLoopTurn(log, label, [1 + next(2), 1 + next(2)], next(4) !== 0);
      else qaTurn(log, label);
    };
    /** 规划起点是否落在 retry 载体之后的非 turn 体事件尾之后（第五形落位——倒扫到载体全为非 turn 体事件） */
    const landsAfterCarrierTail = (log: SessionLog, start: number): boolean => {
      const events = log.events();
      for (let seq = start - 1; seq >= 0; seq--) {
        const event = events[seq]!;
        if (event.type === 'llm/retry' && event.surfaceOp !== undefined) return true;
        if (!isInterTurnEvent(event)) return false;
      }
      return false;
    };
    let legs = 0;
    let fifthFormLandings = 0;
    let completedAfterLeg = 0;
    for (let seed = 0; seed < 24; seed++) {
      const tailKeep = 2 + next(5);
      const rescueFails = next(2) === 0;
      let calls = 0;
      let failNext = false;
      const warns: string[] = [];
      const channel: SummaryChannel = {
        complete: async () => {
          calls += 1;
          if (failNext) {
            failNext = false;
            throw new Error('摘要通道故障');
          }
          return { text: validSummary(`摘要#${calls}`) };
        },
      };
      const service = createCompactionService({
        channel,
        now: () => 1_000,
        warn: (message) => warns.push(message),
        config: { cooldownMs: 0, tailKeep },
      });
      const log = makeLog(`s-overflow-rand-${seed}`);
      const label = `s${seed}`;
      const turns = 3 + next(4);
      for (let t = 0; t < turns; t++) randomTurn(log, `${label}-t${t}`);
      // 溢出腿之前可已有多次阈值压缩（日志里先有压缩块在场）
      const preRounds = next(3);
      for (let r = 0; r < preRounds; r++) {
        randomTurn(log, `${label}-p${r}`);
        service.handleRunSettled({ log, usage: FIRE_USAGE });
        await service.drain();
      }
      overflowCarrier(log);
      failNext = rescueFails;
      const outcome = await service.compactForOverflow(log);
      if (outcome === 'nothing') continue; // 区间不足压无可压——零事件，不构成相邻形
      legs += 1;
      if (outcome === 'compacted') {
        resumedTurn(log, label); // 续入轮（无 user/message）
      } else {
        exhaustedOf(log); // 自救失败终局：run 以 failed 收场，用户换新回合
        randomTurn(log, `${label}-next`);
      }
      for (let round = 0; round < 3; round++) {
        randomTurn(log, `${label}-r${round}`);
        if (next(2) === 0) qaTurn(log, `${label}-r${round}b`);
        const plan = planSegment({ events: log.events(), messages: log.projection(), tailKeep });
        // 多区间案（压缩批 E）：第五形 / 块首段落位按**区间**计——外缘起点只标首区间，
        // 孔后各区间的起点各自落位（修前单区间形下区间表恒一段、与原读法同值）
        if (plan !== null) {
          for (const range of plan.ranges) if (landsAfterCarrierTail(log, range.start)) fifthFormLandings += 1;
        }
        const before = log.events().length;
        service.handleRunSettled({ log, usage: FIRE_USAGE });
        await service.drain();
        const appended = log
          .events()
          .slice(before)
          .map((event) => event.type);
        const failed = log
          .events()
          .slice(before)
          .filter(
            (event) => event.type === 'compaction/end' && (event.data as { reason?: string }).reason === 'failed',
          );
        expect(failed, `seed ${seed} 第 ${round} 段出现失败闭段：${appended.join(',')}`).toEqual([]);
        if (rescueFails) continue; // 终局形的自救失败 warn 是应有落账—— warn 面只在续入形断言
        expect(warns, `seed ${seed}`).toEqual([]);
      }
      completedAfterLeg += Math.max(0, endsOf(log, 'completed').length - preRounds - (rescueFails ? 0 : 1));
    }
    // 断言面非空洞：相邻形确实生成、第五形落位确实被搜索命中、自救之后确有压缩成功
    expect(legs).toBeGreaterThan(12);
    expect(fifthFormLandings).toBeGreaterThan(12);
    expect(completedAfterLeg).toBeGreaterThan(24);
  });
});

/* ---------------- 轮间闲态事件与非 turn 体事件（码面冷读甲路收尾二轮须修 F5） ---------------- */

describe('轮间闲态事件与非 turn 体事件（05 §2.1 边缘纪律段 2026-12-05 第五形批注「非 turn 体事件」勘正）', () => {
  /**
   * 修前缺陷（第五形批注首稿 `ee63b23` 引入的回归——未推送；真栈形见 host/conversation-stack.test.ts
   * 「轮间闲态事件之后的压缩链」）：规划面越过与正门倒扫只认「结构事件」四类，轮间落下的会话档位 /
   * 通知事件使规划起点停在该位、正门五形皆不满足、会话恒不可压。
   */

  /** 真驱动形回合（user/message 先落、turn/start、request/header、assistant、turn/end） */
  function driverTurn(log: SessionLog, label: string): void {
    log.append('user/message', { content: `任务 ${label}`, source: 'user' });
    log.append('turn/start', {});
    log.append('request/header', { config: { model: 'seed/m1' } });
    log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${label}` }], stopReason: 'stop' });
    log.append('turn/end', { reason: 'completed' });
  }

  /** 结算计量笔（宿主 complete 路 onUsage 的 durable 形） */
  const usageAt = (log: SessionLog): void => {
    log.append('llm/usage', {
      callId: `usage:${log.events().length}`,
      model: 'seed/m1',
      usage: { input: 12, output: 3, cacheRead: 0, cacheWrite: 0 },
      priority: 'foreground',
    });
  };

  /** 一次结算（供笔 + 排干）后断言落账 = 一块（多区间 durable 形）；返回该块区间表 */
  async function settleBlock(rig: ReturnType<typeof makeRig>, log: SessionLog, label: string) {
    const before = log.events().length;
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const ranges = expectBlockShape(log, before, label);
    expect(log.events().at(-1)!.data, `${label} 终因`).toMatchObject({ reason: 'completed' });
    return ranges;
  }

  it('真驱动布局随机形（结算 llm/usage + 轮间闲态事件 + 工具回合）：压缩链经真实服务零失败闭段、每段起点都是 turn 单元首位（块首段〔compaction/start, 载体〕除外——压缩批 E 块首成段）', async () => {
    // 确定性伪随机（线性同余——不用 Math.random，失败可复现）
    let state = 0x3c6ef372;
    const next = (bound: number): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state % bound;
    };
    const idles: readonly ((log: SessionLog) => void)[] = [
      (log) => void log.append('session/model', { model: 'seed/m2' }),
      (log) => void log.append('session/thinking-level', { level: 'high' }),
      (log) => void log.append('session/notice', { level: 'info', text: '样例通知' }),
      (log) => void log.append('session/paused', { reason: '样例停靠' }),
    ];
    let segments = 0;
    let idleEvents = 0;
    for (let seed = 0; seed < 24; seed++) {
      const tailKeep = 2 + next(5);
      const rig = makeRig({ config: { tailKeep } });
      const log = makeLog(`s-idle-rand-${seed}`);
      const label = `s${seed}`;
      const rounds = 6 + next(5);
      for (let round = 0; round < rounds; round++) {
        // 轮间闲态事件 0–3 件（真实写位：/model、思考档、通知、goal 停靠）
        const count = next(4);
        for (let k = 0; k < count; k++) {
          idles[next(idles.length)]!(log);
          idleEvents += 1;
        }
        if (next(3) === 0) toolLoopTurn(log, `${label}-r${round}`, [1 + next(2)]);
        else driverTurn(log, `${label}-r${round}`);
        usageAt(log); // 结算计量笔（驱动结算链后拍）
        const before = log.events().length;
        rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
        await rig.service.drain();
        const appended = log
          .events()
          .slice(before)
          .map((event) => event.type);
        const failed = log
          .events()
          .slice(before)
          .filter(
            (event) => event.type === 'compaction/end' && (event.data as { reason?: string }).reason === 'failed',
          );
        expect(failed, `seed ${seed} 第 ${round} 段出现失败闭段：${appended.join(',')}`).toEqual([]);
        expect(rig.warns, `seed ${seed}`).toEqual([]);
        for (const surface of log
          .events()
          .slice(before)
          .filter((event) => event.type === 'compaction/surface')) {
          const head = log.events()[surface.surfaceOp!.start]!;
          // 起点恒落 turn 体事件位（可以是回合中段的 assistant——「紧接上次遮蔽终点」形），
          // 从不落在被越过的非 turn 体事件上。例外（压缩批 E 块首成段——05 §2.1 边缘纪律段
          // 2026-12-06 批注）：块首段〔compaction/start, 载体〕——起点在真实日志上可过起点
          // 对齐律任一形的块首自成一段，起点 = compaction/start（非 turn 体事件）、后一位是
          // 该块摘要载体、终点 = 载体（正门第六形；已落账即过干跑）
          const next = log.events()[surface.surfaceOp!.start + 1];
          const nextData = next?.data as { source?: unknown } | null | undefined;
          const isBlockHead =
            head.type === 'compaction/start' &&
            next?.type === 'user/message' &&
            typeof nextData === 'object' &&
            nextData !== null &&
            nextData.source === 'compaction';
          if (isBlockHead) {
            expect(surface.surfaceOp!.end, `seed ${seed} 第 ${round} 段块首段终点 = 载体`).toBe(next!.seq);
          } else {
            expect(isInterTurnEvent(head), `seed ${seed} 第 ${round} 段起点位事件 ${head.type}`).toBe(false);
          }
          segments += 1;
        }
      }
    }
    expect(idleEvents).toBeGreaterThan(60); // 断言面非空洞
    expect(segments).toBeGreaterThan(60);
  });

  it('旧日志形：压缩块落在 turn/start 与 request/header 之间——续接起点推进停在 request/header（turn 体事件不越过），由第四形位置判据放行、压缩链续通；压缩批 E：插入块两侧的可压消息同一块入案（两区间）', async () => {
    const rig = makeRig({ config: { tailKeep: 2 } });
    const log = makeLog('s-legacy-header');
    for (let i = 1; i <= 5; i++) qaTurn(log, `q${i}`); // 0..19
    log.append('user/message', { content: '任务 块后', source: 'user' }); // 20
    log.append('turn/start', {}); // 21
    const carrier = log.append('user/message', { content: '旧版本在飞期落账的块', source: 'compaction' }); // 22
    log.appendWithSurfaceOp('compaction/surface', { summarySeq: carrier.seq }, { op: 'replace', start: 4, end: 11 }, [
      ...rangeSeqs(4, 11),
      carrier.seq,
    ]); // 23
    log.append('compaction/end', { reason: 'completed' }); // 24
    log.append('request/header', { config: { model: 'seed/m1' } }); // 25
    log.append('assistant/message', { content: [{ type: 'text', text: '块后答' }], stopReason: 'stop' }); // 26
    log.append('turn/end', { reason: 'completed' }); // 27
    for (let i = 1; i <= 3; i++) qaTurn(log, `续${i}`);
    // 压缩批 E（续接完整性律）：插入块两侧的可压消息同一块入案——两区间一块
    //（修前两次触发各一段：首段止于插入块载体之前、续段下一拍才压）
    const ranges = await settleBlock(rig, log, '旧日志形触发');
    // 首区间 = [12, 22]：起点 q4 首位；终点并入插入块的摘要载体（遮蔽禁界 = 其 surface 位@23）
    expect(ranges[0]).toEqual({ start: 12, end: 22 });
    // 次区间起点 = 25（request/header——turn 体事件不越过；第四形位置判据放行——
    // 所接为已落账的插入块：compaction/end@24 + 携信封 surface@23）
    expect(ranges[1]!.start).toBe(25);
    expect(log.events()[24]!.type).toBe('compaction/end');
    expect(log.events()[23]!.surfaceOp).toBeDefined();
    // 末区间收到 tail 界（tailKeep 2 = 末 2 条实消息之前）
    expect(ranges[1]!.end).toBe(35);
    // 插入块载体并入——投影内载体恒 1；外缘之内夹着插入块结构尾（孔——不遮）
    expect(
      log.projection().filter((message) => message.type === 'user' && message.source === 'compaction'),
    ).toHaveLength(1);
    expect(log.projection().some((message) => message.seq === 22)).toBe(false);
    // 再攒三轮后下一次触发：两区间——〔前次 tail + 前次载体（上一块块首与载体并入首段末元）｜
    // 上一块结构尾之后的新 bulk〕；无孔形则单区间
    for (let i = 1; i <= 3; i++) qaTurn(log, `再续${i}`);
    const nextRanges = await settleBlock(rig, log, '旧日志形续触发');
    expect(nextRanges).toEqual([
      { start: 36, end: 41 },
      { start: 45, end: 52 },
    ]);
    expect(rig.warns).toEqual([]);
    expect(log.events().filter((event) => event.type === 'compaction/skip')).toEqual([]);
  });
});

/* ---------------- 被插入块劈开的配对：规划面让位（码面冷读乙路收尾 C1） ---------------- */

describe('被插入块劈开的配对：规划面让位（05 §2.1 边缘纪律段 2026-12-05 批注）', () => {
  /**
   * 修前缺陷（基线 `82e13da` 同病——冷读乙路确定性复现 P8 / P8c）：压缩块落账落在某组
   * tool/call 与 tool/result 之间（在飞期落账形——落账静默期律落码后宿主装配下不再新产，
   * 本组是既有日志的自愈锁）时，该配对的 assistant(toolUse) 位成为后续规划起点——终点
   * 既出不了事件级禁区、又越不过插入块 → 每次结算无合法段、三路永不可压。
   */

  /** 经正门写入一个完整压缩块（在飞期落账形的块——start + 载体 + 遮蔽指令 + 闭段事件） */
  function insertBlock(log: SessionLog, start: number, end: number): void {
    log.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' });
    const carrier = log.append('user/message', { content: '插入块摘要', source: 'compaction' });
    log.appendWithSurfaceOp('compaction/surface', { summarySeq: carrier.seq }, { op: 'replace', start, end }, [
      ...rangeSeqs(start, end),
      carrier.seq,
    ]);
    log.append('compaction/end', { reason: 'completed' });
  }

  /** 工具轮前半（落到 tool/call 为止——结果未到：在飞工具步） */
  function toolStepCalls(log: SessionLog, label: string, step: number, calls: number): string[] {
    log.append('assistant/message', {
      content: [{ type: 'text', text: `调用前说明 ${label}-${step}` }],
      stopReason: 'toolUse',
    });
    const ids: string[] = [];
    for (let k = 1; k <= calls; k++) {
      const id = `${label}-${step}-${k}`;
      log.append('tool/call', { toolCallId: id, name: 'read', arguments: JSON.stringify({ path: `/tmp/f-${k}.ts` }) });
      ids.push(id);
    }
    return ids;
  }

  const toolStepResults = (log: SessionLog, ids: readonly string[], label: string, step: number): void => {
    for (const id of ids) log.append('tool/result', { toolCallId: id, content: `结果 ${label}-${step}` });
  };

  /** 一次结算（供笔 + 排干）后断言落账 = 一块（多区间 durable 形）且终因 completed；返回区间表 */
  async function settleBlock(rig: ReturnType<typeof makeRig>, log: SessionLog, label: string) {
    const before = log.events().length;
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const ranges = expectBlockShape(log, before, label);
    expect(log.events().at(-1)!.data, `${label} 终因`).toMatchObject({ reason: 'completed' });
    return ranges;
  }

  /**
   * 区间起点形：turn 体事件位（可以是回合中段的 assistant——「紧接上次遮蔽终点」形；从不落在
   * 被越过的非 turn 体事件上）或块首段〔compaction/start、后一位是该块载体、终点 = 载体〕
   * （压缩批 E 块首成段的唯一例外）。
   */
  const startKindOf = (
    log: SessionLog,
    range: { start: number; end: number },
  ): 'turn-body' | 'block-head' | 'other' => {
    const head = log.events()[range.start]!;
    const next = log.events()[range.start + 1];
    const nextData = next?.data as { source?: unknown } | null | undefined;
    if (
      head.type === 'compaction/start' &&
      next?.type === 'user/message' &&
      typeof nextData === 'object' &&
      nextData !== null &&
      nextData.source === 'compaction' &&
      range.end === next.seq
    ) {
      return 'block-head';
    }
    if (!isInterTurnEvent(head)) return 'turn-body';
    return 'other';
  };

  /** 日志末条摘要载体 seq（最新一块的载体） */
  const lastCarrierSeqOf = (log: SessionLog): number =>
    log
      .events()
      .findLast(
        (event) => event.type === 'user/message' && (event.data as { source?: string }).source === 'compaction',
      )!.seq;

  it('确定性形（冷读乙路 P8）：块插在 call 与 result 之间——修前续灌多轮恒 skip{no-segment}；修后规划面让位、压缩链续通；压缩批 E：让位落点 = 被劈 turn/end + 1 即结算拍块首（第二形）——B 段载体并入〔块首段〕，块后新 bulk 同块入案', async () => {
    const rig = makeRig({ config: { tailKeep: 2 } });
    const log = makeLog('s-split');
    for (let i = 1; i <= 5; i++) qaTurn(log, `q${i}`); // 0..19
    log.append('user/message', { content: '任务 工具', source: 'user' }); // 20
    log.append('turn/start', {}); // 21
    const ids = toolStepCalls(log, '工具', 0, 1); // 22..23（assistant + tool/call）
    insertBlock(log, 4, 11); // 24..27——块劈开了 call@23 与其 result
    toolStepResults(log, ids, '工具', 0); // 28
    log.append('assistant/message', { content: [{ type: 'text', text: '收尾答 工具' }], stopReason: 'stop' }); // 29
    log.append('turn/end', { reason: 'completed' }); // 30
    const splitTurnHead = 20;
    const splitTurnEnd = 30;
    // 被劈开的 turn 收尾即结算：段 B =〔12, 21〕（止于插入块禁界、tail 界在配对完整位）
    expect(await settleBlock(rig, log, 'B 段')).toEqual([{ start: 12, end: 21 }]);
    const bCarrier = lastCarrierSeqOf(log);
    expect(bCarrier).toBe(32);
    expect(log.events()[bCarrier - 1]!.type).toBe('compaction/start'); // B 块首紧随被劈 turn 的 turn/end
    let blockHeadSegments = 0;
    let previousCarrier = bCarrier;
    for (let round = 1; round <= 4; round++) {
      for (let i = 1; i <= 3; i++) qaTurn(log, `续${round}-${i}`);
      // 触发时刻 tail 界候选（tailKeep 2——锚位是末 2 条实消息的首条）
      const tailCandidate = log.projection()[log.projection().length - 2]!.seq - 1;
      const ranges = await settleBlock(rig, log, `第 ${round} 段（修前红：无合法段 → skip{no-segment}）`);
      expect(ranges.length).toBeGreaterThanOrEqual(1);
      for (const range of ranges) {
        // 每区间起点 = turn 体事件位，或块首段〔compaction/start, 紧随载体、终点 = 载体〕
        // ——让位落点停在 B 块首（起点对齐第二形「紧随 turn/end」），B 的载体并入、结构尾留孔
        expect(startKindOf(log, range), `第 ${round} 段区间 ${range.start}..${range.end} 起点形`).not.toBe('other');
        if (startKindOf(log, range) === 'block-head') blockHeadSegments += 1;
      }
      // 上一块载体：≤ T 时恒在本块某区间之内（无孔形 = 首区间末元）；> T 留待下一触发
      const tailBound = Math.min(tailCandidate, log.lastClosedBoundary());
      const merged = ranges.some((range) => previousCarrier >= range.start && previousCarrier <= range.end);
      expect(merged || previousCarrier > tailBound, `第 ${round} 段上一块载体 ${previousCarrier}`).toBe(true);
      previousCarrier = lastCarrierSeqOf(log);
      // 投影内摘要载体 = 本块载体 + 让位孔内的插入块载体（@25——被劈 turn 余部永不遮蔽：存量登记、
      // 本批不辖）——此外零载体（上一块载体并入、不堆积）
      expect(
        log
          .projection()
          .filter((message) => message.type === 'user' && message.source === 'compaction')
          .map((message) => message.seq),
        `第 ${round} 段投影内载体`,
      ).toEqual([25, previousCarrier]);
    }
    expect(blockHeadSegments).toBeGreaterThanOrEqual(1); // 让位落点确在块首（断言面非空洞）
    expect(log.projection().some((message) => message.seq === bCarrier)).toBe(false); // B 载体并入——压缩成果经迭代链承接
    // 代价：被劈开 turn 的余部（result / 收尾答）仍在投影——有界让位（永不遮蔽）
    expect(log.projection().some((message) => message.seq === 28)).toBe(true);
    expect(log.projection().some((message) => message.seq === 29)).toBe(true);
    expect(log.projection().some((message) => message.seq === splitTurnHead)).toBe(false); // 被劈 turn 的 user 话语已随 B 段并入
    expect(log.events()[splitTurnEnd]!.type).toBe('turn/end');
    expect(rig.warns).toEqual([]);
    expect(log.events().filter((event) => event.type === 'compaction/skip')).toEqual([]);
  });

  it('含插入块形的随机真实日志：块劈开配对之后续灌多轮——经真实服务零 no-segment 卡死、规划过真实正门', async () => {
    // 确定性伪随机（线性同余——不用 Math.random，失败可复现）
    let state = 0x7a11c0de;
    const next = (bound: number): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state % bound;
    };
    let splits = 0;
    let segments = 0;
    for (let seed = 0; seed < 24; seed++) {
      const tailKeep = 2 + next(3); // 2..4——每轮续灌 3 回合，tail 窗外恒有可压段
      const rig = makeRig({ config: { tailKeep } });
      const log = makeLog(`s-split-rand-${seed}`);
      const label = `s${seed}`;
      const turns = 3 + next(3);
      for (let t = 0; t < turns; t++) qaTurn(log, `${label}-t${t}`);
      // 插入块区间 = 该 turn 之前的合法规划（宿主原案形）；无合法段 = 本种子不构成劈开形
      const before = planSegment({ events: log.events(), messages: log.projection(), tailKeep });
      if (before === null) continue;
      const calls = 1 + next(2);
      log.append('user/message', { content: `任务 ${label}-tool`, source: 'user' });
      log.append('turn/start', {});
      const ids = toolStepCalls(log, label, 0, calls);
      insertBlock(log, before.start, before.end); // 块落在整组 call 与整组 result 之间
      toolStepResults(log, ids, label, 0);
      log.append('assistant/message', { content: [{ type: 'text', text: `收尾答 ${label}` }], stopReason: 'stop' });
      log.append('turn/end', { reason: 'completed' });
      splits += 1;
      for (let round = 0; round < 3; round++) {
        for (let i = 0; i < 3; i++) qaTurn(log, `${label}-r${round}-${i}`);
        // 多区间 durable 形（压缩批 E）：start → 载体 → surface ×N 同 summarySeq → end
        const ranges = await settleBlock(rig, log, `seed ${seed} 第 ${round} 段`);
        segments += 1;
        for (const range of ranges) {
          expect(
            startKindOf(log, range),
            `seed ${seed} 第 ${round} 段区间 ${range.start}..${range.end} 起点形`,
          ).not.toBe('other');
        }
        expect(rig.warns, `seed ${seed}`).toEqual([]);
      }
    }
    expect(splits).toBeGreaterThan(16); // 断言面非空洞
    expect(segments).toBe(splits * 3);
  });
});

/* ---------------- 正门起点对齐律第六形「压缩块首」（压缩批 E——05 §2.1 边缘纪律「遮蔽区间起点对齐 turn 边界」行尾 2026-12-06 批注） ---------------- */

describe('正门第六形「压缩块首」（压缩批 E 续接完整性律——05 §2.1 边缘纪律段 2026-12-06 批注①）', () => {
  /**
   * 修前缺陷（dev `5a076f51`）：溢出自救块恒紧随携信封的 `llm/retry` 写入、背靠背块紧随
   * 上一压缩块结构尾写入——其载体落在一段非 turn 体尾内；续接起点推进若把它连同
   * 结构尾整段越过，载体落在孔内常驻投影（修前既有搁浅形）。修后「压缩块首」自成
   * 一段〔compaction/start, 载体〕——正门增第六形放行该区间：start 位事件 =
   * compaction/start、start + 1 = 该块 source:'compaction' 载体、自前最近 turn/end
   * 到 start − 1 只有非 turn 体事件且**其中含携 surfaceOp 的事件**、区间终点 = 载体 seq。
   */

  /** 干跑口探针（零落账）：返回正门拒绝的报文；放行 = undefined */
  const dryRunOf = (log: SessionLog, start: number, end: number): unknown => {
    try {
      log.dryRunSurfaceOp('compaction/surface', {}, { op: 'replace', start, end }, rangeSeqs(start, end));
      return undefined;
    } catch (err) {
      return err;
    }
  };
  const gateCode = (err: unknown): unknown => (err as { code?: unknown } | undefined)?.code;
  /** 零笔计量（宿主 complete 路 onUsage 的 durable 笔） */
  const usageAt = (log: SessionLog): void => {
    log.append('llm/usage', {
      callId: `usage:${log.events().length}`,
      model: 'seed/m1',
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      priority: 'foreground',
    });
  };
  /** 失败回合 + retry 载体（driver occludeFailedTail 同形：区间 = [错误 assistant, 高水位]）；返回载体 seq */
  function retryCarrier(log: SessionLog): number {
    log.append('user/message', { content: '将失败', source: 'user' });
    log.append('turn/start', {});
    const corpse = log.append('assistant/message', {
      content: [],
      stopReason: 'error',
      errorMessage: 'prompt is too long',
    });
    log.append('turn/end', { reason: 'error' });
    const end = log.events().length - 1;
    return log.appendWithSurfaceOp(
      'llm/retry',
      { attempt: 1, maxAttempts: 5, delayMs: 0, phase: 'scheduled', reason: 'overflow' },
      { op: 'replace', start: corpse.seq, end },
      rangeSeqs(corpse.seq, end),
    ).seq;
  }
  /** 块首两事件（compaction/start + 紧随的摘要载体——写入序恒两事件） */
  function blockHead(log: SessionLog): { head: number; carrier: number } {
    const head = log.append('compaction/start', { reason: 'overflow', willRetry: false, summarizer: 'host' }).seq;
    const carrier = log.append('user/message', { content: `${SUMMARY_PREFIX} 自救摘要`, source: 'compaction' }).seq;
    return { head, carrier };
  }
  /** 经正门写入一个完整压缩块（start + 载体 + 遮蔽指令 + 闭段事件） */
  function writeBlock(log: SessionLog, covered: { start: number; end: number }): void {
    const head = log.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' }).seq;
    const carrier = log.append('user/message', { content: `${SUMMARY_PREFIX} 块摘要`, source: 'compaction' }).seq;
    log.appendWithSurfaceOp('compaction/surface', { summarySeq: carrier }, { op: 'replace', ...covered }, [
      ...rangeSeqs(covered.start, covered.end),
      carrier,
    ]);
    log.append('compaction/end', { reason: 'completed' });
    expect(head).toBeLessThan(carrier);
  }

  it('放行形三：前件 = 携信封的 llm/retry（溢出自救块）/ 上一压缩块的 compaction/surface（背靠背块）/ 插件经通用形写的遮蔽——块首区间〔compaction/start, 载体〕干跑与落账皆过（修前红：判词「区间起点未对齐 turn 边界」）', () => {
    // 形一：溢出自救块紧随 retry 载体（其间夹零笔 llm/usage——真实驱动形）
    const afterRetry = makeLog('s-f6-retry');
    qaTurn(afterRetry, '一');
    qaTurn(afterRetry, '二');
    retryCarrier(afterRetry);
    usageAt(afterRetry);
    const retryHead = blockHead(afterRetry);
    expect(dryRunOf(afterRetry, retryHead.head, retryHead.carrier)).toBeUndefined(); // 修前红：干跑拒

    // 形二：背靠背块——上一压缩块的结构尾（surface / end）之前无 retry 载体
    const backToBack = makeLog('s-f6-b2b');
    qaTurn(backToBack, '一'); // 0..3
    writeBlock(backToBack, { start: 0, end: 3 }); // 4..7：start / 载体 / surface / end
    const secondHead = blockHead(backToBack); // 8..9
    expect(backToBack.events()[secondHead.head - 1]!.type).toBe('compaction/end');
    expect(dryRunOf(backToBack, secondHead.head, secondHead.carrier)).toBeUndefined(); // 修前红

    // 形三：插件经通用形写的遮蔽（载体非 compaction/surface、非 llm/retry）作前件亦设第六形
    const pluginOccluder = makeLog('s-f6-plugin');
    qaTurn(pluginOccluder, '一'); // 0..3
    pluginOccluder.appendWithSurfaceOp(
      'session/notice',
      { level: 'info', text: '插件遮蔽' },
      { op: 'replace', start: 0, end: 3 },
      rangeSeqs(0, 3),
    ); // 4：插件通用形遮蔽（携 surfaceOp——前件与前件之前只有非 turn 体事件）
    const pluginHead = blockHead(pluginOccluder); // 5..6
    expect(dryRunOf(pluginOccluder, pluginHead.head, pluginHead.carrier)).toBeUndefined(); // 修前红

    // 落账形（形一）：块首区间经正门真实写入——只遮 start 与载体两事件，块的结构尾仍在
    const log = makeLog('s-f6-write');
    qaTurn(log, '一');
    qaTurn(log, '二');
    retryCarrier(log);
    usageAt(log);
    const head = blockHead(log);
    const covering = log.append('user/message', { content: `${SUMMARY_PREFIX} 后续摘要`, source: 'compaction' });
    const surface = log.appendWithSurfaceOp(
      'compaction/surface',
      { summarySeq: covering.seq },
      { op: 'replace', start: head.head, end: head.carrier },
      [...rangeSeqs(head.head, head.carrier), covering.seq],
    ); // 修前红：正门拒写
    expect(surface.surfaceOp).toEqual({ op: 'replace', start: head.head, end: head.carrier });
    // 被遮的只有块首两事件（自救摘要载体出投影）；其后无结构尾可留——本夹具的块首即日志尾
    expect(log.projection().some((message) => message.seq === head.carrier)).toBe(false);
    expect(log.projection().some((message) => message.seq === covering.seq)).toBe(true);
  });

  it('仍拒四形：无前件（块首之前直到最近 turn/end 无携 surfaceOp 的事件——结算拍阈值块 / 孤儿闭段对之后）/ 前件与块首之间夹 turn 体事件 / 区间终点 ≠ 载体 seq（只遮 start 或越过载体）', () => {
    // 拒形一：结算拍阈值块——turn/end → llm/usage → 块首（其间无携 surfaceOp 的事件）
    const settled = makeLog('s-f6-settled');
    qaTurn(settled, '一');
    usageAt(settled);
    const settledHead = blockHead(settled);
    expect(gateCode(dryRunOf(settled, settledHead.head, settledHead.carrier))).toBe('SESSION_SURFACE_OP_INVALID');
    // 拒形二：孤儿闭段对（vetoed 的 start + end——无载体无 surface）不是前件
    const orphan = makeLog('s-f6-orphan');
    qaTurn(orphan, '一');
    orphan.append('compaction/start', { reason: 'threshold', willRetry: true });
    orphan.append('compaction/end', { reason: 'vetoed' });
    const orphanHead = blockHead(orphan);
    expect(gateCode(dryRunOf(orphan, orphanHead.head, orphanHead.carrier))).toBe('SESSION_SURFACE_OP_INVALID');
    // 拒形三：前件与块首之间夹 turn 体事件（倒扫先遇 turn 体事件即不设本形）
    const mixed = makeLog('s-f6-mixed');
    qaTurn(mixed, '一');
    qaTurn(mixed, '二');
    retryCarrier(mixed);
    mixed.append('turn/start', {}); // turn 体事件夹在前件与块首之间
    const mixedHead = blockHead(mixed);
    expect(gateCode(dryRunOf(mixed, mixedHead.head, mixedHead.carrier))).toBe('SESSION_SURFACE_OP_INVALID');
    // 拒形四：区间终点 ≠ 载体 seq——只遮 start（[head, head]）或越过载体取到块外事件皆不设第六形
    const exact = makeLog('s-f6-exact');
    qaTurn(exact, '一');
    qaTurn(exact, '二');
    retryCarrier(exact);
    usageAt(exact);
    const exactHead = blockHead(exact);
    expect(gateCode(dryRunOf(exact, exactHead.head, exactHead.head))).toBe('SESSION_SURFACE_OP_INVALID');
    expect(gateCode(dryRunOf(exact, exactHead.head, exactHead.carrier))).toBeUndefined(); // 对照：恰为〔start, 载体〕放行
  });
});

/* ---------------- 压缩批 E：多区间单块压缩（服务面——05 §2.1 区间规划防嵌套段行尾 2026-12-06 规范先行批注「回归锁口径」） ---------------- */

describe('压缩批 E：多区间单块压缩（服务面）——自然节律 / 块首成段 / 背靠背 / tail 锚落载体 / 逐区间干跑 / 保留区不变式 / 空段死锁形 / 区间上限 / 半施加', () => {
  /** 真驱动形问答回合（user/message 先落、后起 turn；收尾桥接计量笔——零投影）；体量 = 汉字数 */
  function ledgerQaTurn(log: SessionLog, label: string, userHan = 10, assistantHan = 10): void {
    log.append('user/message', { content: `任务 ${label}。${'问'.repeat(userHan)}`, source: 'user' });
    log.append('turn/start', {});
    log.append('assistant/message', {
      content: [{ type: 'text', text: `回答 ${label}。${'答'.repeat(assistantHan)}` }],
      stopReason: 'stop',
    });
    log.append('turn/end', { reason: 'completed' });
    usageAt(log);
  }

  /** run 路桥接计量笔（宿主 complete 路 onUsage 的 durable 形——零投影） */
  function usageAt(log: SessionLog): void {
    log.append('llm/usage', {
      callId: `usage:${log.events().length}`,
      model: 'seed/m1',
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      priority: 'foreground',
    });
  }

  /** 失败尾 + retry 载体（driver occludeFailedTail 同形：蒙布 [错误 assistant, 高水位]，信封随 llm/retry{scheduled}） */
  function failedTailWithCarrier(
    log: SessionLog,
    options: { withUser?: boolean } = {},
  ): { maskStart: number; maskEnd: number; carrier: number } {
    if (options.withUser === true) log.append('user/message', { content: '将失败的指令', source: 'user' });
    log.append('turn/start', {});
    log.append('request/header', { config: { model: 'seed/m1' } });
    const corpse = log.append('assistant/message', {
      content: [],
      stopReason: 'error',
      errorMessage: 'prompt is too long',
    });
    log.append('turn/end', { reason: 'error' });
    usageAt(log);
    const maskEnd = log.events().length - 1;
    const carrier = log.appendWithSurfaceOp(
      'llm/retry',
      { attempt: 1, maxAttempts: 5, delayMs: 0, phase: 'scheduled', reason: 'overflow' },
      { op: 'replace', start: corpse.seq, end: maskEnd },
      rangeSeqs(corpse.seq, maskEnd),
    ).seq;
    return { maskStart: corpse.seq, maskEnd, carrier };
  }

  /** 续入轮（真实驱动形：turn/start 无 user/message） */
  function resumedTurnAt(log: SessionLog, label: string): void {
    log.append('turn/start', {});
    log.append('request/header', { config: { model: 'seed/m1' } });
    log.append('assistant/message', { content: [{ type: 'text', text: `续入答 ${label}` }], stopReason: 'stop' });
    log.append('turn/end', { reason: 'completed' });
    usageAt(log);
  }

  /** 孤儿块首（有载体无 surface——fork 切点在载体之后 / 崩溃窗） */
  function orphanHeadAt(log: SessionLog, withAbort: boolean): { head: number; carrier: number } {
    const head = log.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' }).seq;
    const carrier = log.append('user/message', { content: `${SUMMARY_PREFIX} 孤儿摘要`, source: 'compaction' }).seq;
    if (withAbort) log.append('compaction/end', { reason: 'aborted' });
    return { head, carrier };
  }

  /** 投影内摘要载体 */
  const carriersOf = (log: SessionLog) =>
    log.projection().filter((message) => message.type === 'user' && message.source === 'compaction');

  /** 摘要 prompt 内素材消息 seq 序（「待压缩对话」段的 JSON 数组——发出形） */
  const materialSeqsOf = (prompt: string): number[] => {
    const marker = '## 待压缩对话（投影消息 JSON）\n';
    const at = prompt.indexOf(marker);
    expect(at).toBeGreaterThanOrEqual(0);
    const parsed = JSON.parse(prompt.slice(at + marker.length)) as { seq?: unknown }[];
    return parsed.map((item) => (typeof item.seq === 'number' ? item.seq : -1));
  };

  /** 阈值路一次触发（供笔 + 排干）后断言落账 = 一块且终因 completed；返回区间表 */
  async function fireBlock(rig: ReturnType<typeof makeRig>, log: SessionLog, label: string) {
    const before = log.events().length;
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const ranges = expectBlockShape(log, before, label);
    expect(log.events().at(-1)!.data, `${label} 终因`).toMatchObject({ reason: 'completed' });
    return ranges;
  }

  /** 逐区间干跑审计（落账前前缀的种子克隆上为每个区间过只读干跑）——返回拒文（空 = 零拒） */
  function dryRunRejectsOf(
    log: SessionLog,
    ranges: readonly { start: number; end: number }[],
    before: number,
  ): string[] {
    const rejects: string[] = [];
    for (const range of ranges) {
      const clone = new SessionLog({ sessionId: 'audit', seed: log.events().slice(0, before) });
      clone.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' });
      const carrier = clone.append('user/message', { content: '摘要', source: 'compaction' });
      try {
        clone.dryRunSurfaceOp(
          'compaction/surface',
          { summarySeq: carrier.seq },
          { op: 'replace', start: range.start, end: range.end },
          [...rangeSeqs(range.start, range.end), carrier.seq],
        );
      } catch (err) {
        rejects.push(`[${range.start}, ${range.end}] ${String(err)}`);
      }
    }
    return rejects;
  }

  it('自然节律夹具（bulk 内无蒙布孔、小载体）多触发 10 次：首次压缩 = 单区间案；其后每触发后投影估算回到地板（相邻触发 ±5% 带内）、投影内摘要载体恒 1、每次触发恰一次摘要调用、摘要素材 = 前次 tail + 前次载体 + 新 bulk（按 seq 序）、上一块载体恒在本块某区间之内、末段终点 = 触发时刻 T、落账后保留区投影消息数 ≥ tailKeep、其后规划的并集 ⊆ 保留区（无孔形恰 1 条残余）（修前红：同夹具隔次触发零缩量——第二触发只压〔前次 tail + 前次载体〕、投影估算不回地板）', async () => {
    const tailKeep = 4;
    const rig = makeRig({ config: { tailKeep } });
    const log = makeLog('s-e-rhythm');
    for (let i = 1; i <= 8; i++) ledgerQaTurn(log, `初始${i}`, 800, 1_200);
    let floor: number | undefined;
    let previousCarrier: number | undefined;
    for (let trigger = 1; trigger <= 10; trigger++) {
      for (let i = 1; i <= 5; i++) ledgerQaTurn(log, `增${trigger}-${i}`, 800, 1_200);
      const projectionBefore = log.projection();
      const anchor = projectionBefore[projectionBefore.length - tailKeep]!;
      expect(anchor.type).toBe('user'); // 锚位是实消息（无后移）
      const tailBound = Math.min(anchor.seq - 1, log.lastClosedBoundary());
      const callsBefore = rig.calls.length;
      const ranges = await fireBlock(rig, log, `节律触发 ${trigger}`);
      expect(rig.calls.length - callsBefore).toBe(1); // 每次触发恰一次摘要调用
      expect(rig.warns).toEqual([]);
      // 末段终点 = 触发时刻 T；各区间终点 ≤ T
      expect(ranges.at(-1)!.end).toBe(tailBound);
      for (const range of ranges) expect(range.end).toBeLessThanOrEqual(tailBound);
      // 上一块载体并入本块（≤ T 时恒在某区间之内）
      if (previousCarrier !== undefined) {
        expect(
          ranges.some((range) => previousCarrier! >= range.start && previousCarrier! <= range.end),
          `触发 ${trigger} 上一块载体`,
        ).toBe(true);
      }
      // 摘要素材 = 触发时刻投影里 [续接起点, T] 的全部可见消息按 seq 序（前次 tail + 前次载体 + 新 bulk）
      expect(materialSeqsOf(rig.calls.at(-1)!.prompt)).toEqual(
        projectionBefore.filter((m) => m.seq >= ranges[0]!.start && m.seq <= tailBound).map((m) => m.seq),
      );
      // 首次压缩 = 单区间案；其后 =〔前次 tail + 前次载体 ｜ 上一块结构尾之后的新 bulk〕两区间
      expect(ranges).toHaveLength(trigger === 1 ? 1 : 2);
      // 落账后保留区投影消息数 ≥ tailKeep；投影内摘要载体恒 1
      expect(log.projection().filter((m) => m.seq > tailBound).length).toBeGreaterThanOrEqual(tailKeep);
      expect(carriersOf(log)).toHaveLength(1);
      // 回到地板（相邻触发 ±5% 带内——修前：第二触发只压小段、估算不回地板）
      const estimate = estimateTokensOf(log.projectedCharCounts());
      if (floor === undefined) floor = estimate;
      else
        expect(Math.abs(estimate - floor) / floor, `触发 ${trigger} 估算 ${estimate} vs 地板 ${floor}`).toBeLessThan(
          0.05,
        );
      previousCarrier = carriersOf(log)[0]!.seq;
      // 其后规划（零新消息）并集 ⊆ 保留区、无孔形恰 1 条残余
      const next = planSegment({ events: log.events(), messages: log.projection(), tailKeep })!;
      expect(next.ranges).toHaveLength(1);
      expect(next.occluded).toHaveLength(1);
      expect(next.occluded.every((m) => m.seq > tailBound)).toBe(true);
    }
  });

  it('块首成段·溢出自救之后：自救块紧随 retry 载体——其后的自救 / 阈值触发把自救块首〔compaction/start, 载体〕并入；自救 ×3 后投影内载体仍 1（修前红：每次自救搁浅一个载体——载体 1 → 2 → 3 → 4、上下文地板每次 +一枚载体）', async () => {
    const rig = makeRig({ config: { tailKeep: 4 } });
    const log = makeLog('s-e-rescue-chain');
    for (let i = 1; i <= 6; i++) ledgerQaTurn(log, `第${i}轮`, 800, 1_200);
    for (let rescue = 1; rescue <= 3; rescue++) {
      failedTailWithCarrier(log, { withUser: true });
      expect(await rig.service.compactForOverflow(log)).toBe('compacted'); // 自救块紧随 retry 载体
      resumedTurnAt(log, `续入${rescue}`);
      for (let i = 1; i <= 4; i++) ledgerQaTurn(log, `增${rescue}-${i}`, 800, 1_200);
      // 阈值触发：自救块首段入案（起点对齐律第六形——前件 = retry 载体）
      const ranges = await fireBlock(rig, log, `自救 ${rescue} 后的阈值触发`);
      expect(ranges.length).toBeGreaterThanOrEqual(2);
      expect(ranges.some((range) => log.events()[range.start]!.type === 'compaction/start')).toBe(true);
      expect(carriersOf(log)).toHaveLength(1);
      expect(rig.warns).toEqual([]);
    }
    expect(log.events().filter((event) => event.type === 'compaction/start')).toHaveLength(6); // 自救 3 + 阈值 3——零失败闭段
    expect(
      log
        .events()
        .filter(
          (event) => event.type === 'compaction/end' && (event.data as { reason: string }).reason !== 'completed',
        ),
    ).toEqual([]);
  });

  it('背靠背块 ×1 / ×2 / ×3 + 终点侧块首守卫链首并入（tailKeep 2 / 3 / 4 / 6）：手动 compact 紧随自动压缩——链上各块的块首经第四 / 六形成段；加轮触发把链上载体并回 1（不后移形的链首由终点侧块首守卫进到块首前一位、下一拍块首段并入）；零失败闭段（修前红：手动第 2 次起 nothing——后一块载体永久搁浅、加轮触发后载体仍 ≥ 2）', async () => {
    for (const tailKeep of [2, 3, 4, 6]) {
      const rig = makeRig({ config: { tailKeep } });
      const log = makeLog(`s-e-b2b-${tailKeep}`);
      for (let i = 1; i <= 20; i++) ledgerQaTurn(log, `第${i}轮`);
      await fireBlock(rig, log, `tailKeep ${tailKeep} 自动块`);
      for (let manual = 1; manual <= 3; manual++) {
        // 背靠背块：前一块载体并入首段末元（迭代链承接）；无新消息时薄会话诚实 nothing
        const outcome = await rig.service.compactNow(log);
        expect(['compacted', 'nothing'], `tailKeep ${tailKeep} 手动 ${manual}`).toContain(outcome);
        expect(carriersOf(log).length, `tailKeep ${tailKeep} 手动 ${manual} 后载体上界`).toBeLessThanOrEqual(4);
      }
      for (let i = 1; i <= 6; i++) ledgerQaTurn(log, `增${i}`);
      const ranges = await fireBlock(rig, log, `tailKeep ${tailKeep} 背靠背后触发`);
      expect(ranges.some((range) => log.events()[range.start]!.type === 'compaction/start')).toBe(true); // 链首块首段
      expect(carriersOf(log)).toHaveLength(1);
      // 零新消息连触发 ×4：薄会话诚实 nothing（零事件或 skip）、载体不堆积
      for (let beat = 0; beat < 4; beat++) {
        const before = log.events().length;
        rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
        await rig.service.drain();
        const appended = log
          .events()
          .slice(before)
          .map((event) => event.type);
        expect(
          appended.every(
            (type) =>
              type === 'compaction/skip' ||
              type === 'compaction/start' ||
              type === 'user/message' ||
              type === 'compaction/surface' ||
              type === 'compaction/end',
          ),
          `tailKeep ${tailKeep} 零新消息拍 ${beat}`,
        ).toBe(true);
        expect(carriersOf(log).length, `tailKeep ${tailKeep} 零新消息拍 ${beat} 载体`).toBeLessThanOrEqual(
          tailKeep + 1,
        );
      }
      for (let i = 1; i <= 12; i++) ledgerQaTurn(log, `再${i}`);
      await fireBlock(rig, log, `tailKeep ${tailKeep} 加轮触发`);
      expect(carriersOf(log), `tailKeep ${tailKeep}：链首载体并入、载体回 1`).toHaveLength(1);
      expect(rig.warns).toEqual([]);
    }
  });

  it('tail 锚落载体（后移形）：载体之后恰 tailKeep − 1 条实消息——锚后移一位、载体并入首段末元、保留区 = tailKeep、其后触发载体仍 1（修前红：tail 界压在载体之前——规划 null / skip{no-segment}、载体永久搁浅）', async () => {
    const tailKeep = 4;
    const rig = makeRig({ config: { tailKeep } });
    const log = makeLog('s-e-anchor-carrier');
    for (let i = 1; i <= 10; i++) ledgerQaTurn(log, `第${i}轮`);
    const auto = await fireBlock(rig, log, '自动块');
    const carrier = carriersOf(log)[0]!.seq;
    // 载体之后恰 tailKeep − 1 = 3 条实消息（续入轮 1 条 + 问答回合 2 条）
    resumedTurnAt(log, '续入');
    ledgerQaTurn(log, '尾');
    expect(carriersOf(log)[0]!.seq).toBe(carrier);
    const anchor = log.projection()[log.projection().length - tailKeep]!;
    expect(anchor.seq).toBe(carrier); // 断言面非空洞：锚落载体
    const ranges = await fireBlock(rig, log, '锚落载体的触发');
    expect(ranges.some((range) => carrier >= range.start && carrier <= range.end)).toBe(true);
    expect(carriersOf(log)).toHaveLength(1);
    expect(ranges).toHaveLength(1); // 其后只剩保留 tail——无 bulk
    expect(rig.warns).toEqual([]);
    expect(auto.length).toBe(1);
  });

  it('每区间干跑、任一不过整案不落：retry 载体后紧随非 turn 单元首位的 turn 体事件——次区间起点未对齐（干跑拒）→ start + end{failed} 闭段、error 逐区间定位「区间 #2 [a, b]（共 N 段）」、不调摘要通道（修前红：单区间案只见首区间——照常 completed、孔后残缺形被静默留待）', async () => {
    const rig = makeRig({ config: { tailKeep: 4 } });
    const log = makeLog('s-e-gate-reject');
    for (let i = 1; i <= 6; i++) ledgerQaTurn(log, `第${i}轮`);
    failedTailWithCarrier(log, { withUser: true });
    // 旧日志残缺形：retry 载体之后紧随 request/header（turn 体事件、非 turn 单元首位）
    log.append('request/header', { config: { model: 'seed/m1' } });
    log.append('assistant/message', { content: [{ type: 'text', text: '续入答' }], stopReason: 'stop' });
    log.append('turn/end', { reason: 'completed' });
    usageAt(log);
    for (let i = 1; i <= 4; i++) ledgerQaTurn(log, `增${i}`);
    const plan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 4 })!;
    expect(plan.ranges).toHaveLength(2);
    expect(log.events()[plan.ranges[1]!.start]!.type).toBe('request/header');
    const before = log.events().length;
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(
      log
        .events()
        .slice(before)
        .map((event) => event.type),
    ).toEqual(['compaction/start', 'compaction/end']);
    const error = String((log.events().at(-1)!.data as { error: string }).error);
    expect(error).toContain(`区间 #2 [${plan.ranges[1]!.start}, ${plan.ranges[1]!.end}]（共 2 段）未过会话正门干跑`);
    expect(error).toContain('未对齐 turn 边界');
    expect(rig.calls).toHaveLength(0); // 不调摘要通道
    expect(rig.warns.some((message) => message.includes('[COMPACTION_FAILED]') && message.includes('区间 #2'))).toBe(
      true,
    );
    // 溢出路 / 手动路同律
    const overflowLog = makeLog('s-e-gate-reject-overflow');
    for (let i = 1; i <= 6; i++) ledgerQaTurn(overflowLog, `第${i}轮`);
    failedTailWithCarrier(overflowLog, { withUser: true });
    overflowLog.append('request/header', { config: { model: 'seed/m1' } });
    overflowLog.append('assistant/message', { content: [{ type: 'text', text: '续入答' }], stopReason: 'stop' });
    overflowLog.append('turn/end', { reason: 'completed' });
    for (let i = 1; i <= 4; i++) ledgerQaTurn(overflowLog, `增${i}`);
    expect(await rig.service.compactForOverflow(overflowLog)).toBe('failed');
    expect(await rig.service.compactNow(overflowLog)).toBe('failed');
    expect(rig.calls).toHaveLength(0);
  });

  it('空段死锁形（连续两次失败重试——修前红：孔后候选段零投影消息、规划器即返 null——三路恒 skip{no-segment}）：两枚蒙布之间的零投影候选段不入案、孔后 bulk 同块入案、零失败闭段', async () => {
    const rig = makeRig({ config: { tailKeep: 4 } });
    const log = makeLog('s-e-empty-service');
    for (let i = 1; i <= 6; i++) ledgerQaTurn(log, `第${i}轮`);
    await fireBlock(rig, log, '首块'); // 遮蔽终点收在 turn/end
    for (let i = 1; i <= 2; i++) ledgerQaTurn(log, `中${i}`);
    // 续入轮首请求即败 ×2
    for (let attempt = 1; attempt <= 2; attempt++) {
      log.append('turn/start', {});
      log.append('request/header', { config: { model: 'seed/m1' } });
      const corpse = log.append('assistant/message', { content: [], stopReason: 'error', errorMessage: 'x' });
      log.append('turn/end', { reason: 'error' });
      usageAt(log);
      log.appendWithSurfaceOp(
        'llm/retry',
        { attempt: 1, maxAttempts: 5, delayMs: 0, phase: 'scheduled', reason: 'overflow' },
        { op: 'replace', start: corpse.seq, end: log.events().length - 1 },
        rangeSeqs(corpse.seq, log.events().length - 1),
      );
    }
    const resumed = log.events().length;
    resumedTurnAt(log, '一');
    for (let i = 1; i <= 4; i++) ledgerQaTurn(log, `增${i}`);
    const ranges = await fireBlock(rig, log, '空段死锁形触发');
    expect(ranges.length).toBeGreaterThanOrEqual(2);
    expect(ranges.some((range) => range.start === resumed)).toBe(true); // 孔后 bulk 入案
    expect(ranges.every((range) => !(range.start <= resumed - 6 && range.end >= resumed - 6))).toBe(true); // 零投影候选段不入案
    expect(log.events().filter((event) => event.type === 'compaction/skip')).toEqual([]);
    expect(rig.warns).toEqual([]);
  });

  it('区间上限 64 段（服务面）：孔数超上限的日志一块恰 64 条遮蔽指令（同一 summarySeq）、留待部分下一块续入（修前红：单区间止于首个蒙布——其后 69 个回合永不可压）', async () => {
    const rig = makeRig({ config: { tailKeep: 2 } });
    const log = makeLog('s-e-cap-service');
    for (let i = 1; i <= 3; i++) ledgerQaTurn(log, `第${i}轮`);
    for (let i = 1; i <= 70; i++) {
      ledgerQaTurn(log, `回合${i}`);
      failedTailWithCarrier(log);
    }
    const first = await fireBlock(rig, log, '触顶块');
    expect(first).toHaveLength(MAX_SEGMENT_RANGES);
    expect(rig.calls).toHaveLength(1);
    for (let i = 1; i <= 2; i++) ledgerQaTurn(log, `增${i}`);
    const second = await fireBlock(rig, log, '续入块');
    expect(second[0]!.start).toBeGreaterThan(first.at(-1)!.end);
    expect(second.length).toBeGreaterThan(1);
    expect(carriersOf(log)).toHaveLength(1);
    expect(rig.warns).toEqual([]);
  });

  it('半施加崩溃窗 / fork 块内切点：载体与首条遮蔽指令已落、余下未落——恢复合成 end{aborted} 收形后已落区间遮蔽、未落区间原样可见（非孤儿摘要——载体已被引用）、下一块照常入案（半施加块载体并入首段末元）；增量 fold = 全量派生', async () => {
    const rig = makeRig({ config: { tailKeep: 4 } });
    const log = makeLog('s-e-half');
    for (let i = 1; i <= 6; i++) ledgerQaTurn(log, `第${i}轮`);
    failedTailWithCarrier(log, { withUser: true });
    for (let i = 1; i <= 6; i++) ledgerQaTurn(log, `增${i}`);
    const plan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 4 })!;
    expect(plan.ranges.length).toBeGreaterThanOrEqual(2);
    // 合成半施加：start → 载体 → 首条（主）遮蔽指令……崩溃窗（第 2 条未落、end 未落）
    log.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' });
    const halfCarrier = log.append('user/message', {
      content: `${SUMMARY_PREFIX} 半施加摘要`,
      source: 'compaction',
    }).seq;
    const applied = plan.ranges[0]!;
    log.appendWithSurfaceOp(
      'compaction/surface',
      {
        summarySeq: halfCarrier,
        occludedMessages: plan.occludedMessages,
        occludedChars: plan.occludedChars,
        ccrHash: '0'.repeat(16),
      },
      { op: 'replace', start: applied.start, end: applied.end },
      [...rangeSeqs(applied.start, applied.end), halfCarrier],
    );
    // 恢复：合成 end{aborted} 收形
    const drafts = recoverClosers(log.events());
    expect(drafts.map((draft) => draft.type)).toEqual(['compaction/end']);
    for (const draft of drafts) log.appendSynthetic(draft);
    expect(recoverClosers(log.events())).toEqual([]);
    const reopened = new SessionLog({ sessionId: 's-e-half', seed: log.events() });
    const visible = reopened.projection();
    const inRange = (seq: number, range: { start: number; end: number }) => seq >= range.start && seq <= range.end;
    for (const message of plan.occluded) {
      if (inRange(message.seq, applied))
        expect(visible.some((m) => m.seq === message.seq)).toBe(false); // 已落区间遮蔽
      else expect(visible.some((m) => m.seq === message.seq)).toBe(true); // 未落区间原样可见
    }
    expect(visible.some((m) => m.seq === halfCarrier)).toBe(true); // 非孤儿摘要——载体可见
    expect(reopened.projection()).toEqual(deriveMessages(log.events()));
    // 下一块照常入案：未落区间属「上次遮蔽终点之后」；半施加块的载体并入首段末元
    for (let i = 1; i <= 4; i++) ledgerQaTurn(log, `续${i}`);
    const ranges = await fireBlock(rig, log, '半施加后触发');
    const unapplied = plan.ranges[1]!;
    const maxEnd = ranges.at(-1)!.end;
    for (const message of plan.occluded) {
      if (!inRange(message.seq, unapplied) || message.seq > maxEnd) continue;
      expect(
        ranges.some((range) => inRange(message.seq, range)),
        `未落区间消息 ${message.seq}`,
      ).toBe(true);
    }
    expect(ranges[0]!.end).toBe(halfCarrier);
    expect(carriersOf(log)).toHaveLength(1);
    expect(rig.warns).toEqual([]);
  });

  it('随机真实形多触发（问答 / 工具回合 / retry 蒙布 / 孤儿块首交错）：逐块结构断言——区间 seq 升序互不相交、逐区间干跑零拒、落账后保留区投影消息数 ≥ tailKeep、「≤ 末段终点的非孔可见载体全在本块并集」（新产零搁浅）、增量 fold = 全量派生 = 重开投影、零失败闭段', async () => {
    // 确定性伪随机（线性同余——不用 Math.random，失败可复现）
    let state = 0x5ea1c0de;
    const next = (bound: number): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state % bound;
    };
    let blocks = 0;
    let holes = 0;
    let orphans = 0;
    for (let seed = 0; seed < 12; seed++) {
      const tailKeep = 2 + next(4);
      const rig = makeRig({ config: { tailKeep } });
      const log = makeLog(`s-e-rand-${seed}`);
      const label = `s${seed}`;
      for (let t = 0; t < 4 + next(3); t++) ledgerQaTurn(log, `${label}-t${t}`, 200, 300);
      for (let step = 0; step < 12; step++) {
        const kind = next(10);
        if (kind < 4) ledgerQaTurn(log, `${label}-${step}`, 200, 300);
        else if (kind < 6) toolLoopTurn(log, `${label}-${step}`, [1 + next(2)]);
        else if (kind < 9) {
          failedTailWithCarrier(log, { withUser: next(2) === 0 });
          holes += 1;
        } else {
          orphanHeadAt(log, next(2) === 0);
          orphans += 1;
        }
        ledgerQaTurn(log, `${label}-r${step}`, 200, 300);
        const projectionBefore = log.projection();
        if (projectionBefore.length < tailKeep + 2) continue;
        const carriersBefore = carriersOf(log).map((message) => message.seq);
        const before = log.events().length;
        rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
        await rig.service.drain();
        const appended = log.events().slice(before);
        const endEvent = appended.at(-1);
        const reason = endEvent?.type === 'compaction/end' ? (endEvent.data as { reason?: string }).reason : undefined;
        if (reason !== 'completed') {
          // nothing / skip 形：零 start（无失败闭段）
          expect(
            appended.map((event) => event.type),
            `seed ${seed} step ${step}`,
          ).not.toContain('compaction/start');
          expect(rig.warns, `seed ${seed} step ${step}`).toEqual([]);
          continue;
        }
        blocks += 1;
        const ranges = expectBlockShape(log, before, `seed ${seed} step ${step}`);
        expect(dryRunRejectsOf(log, ranges, before), `seed ${seed} step ${step} 逐区间干跑`).toEqual([]);
        const maxEnd = ranges.at(-1)!.end;
        // 落账后保留区投影消息数 ≥ tailKeep
        expect(
          log.projection().filter((m) => m.seq > maxEnd).length,
          `seed ${seed} step ${step} 保留区`,
        ).toBeGreaterThanOrEqual(tailKeep);
        // 新产零搁浅：≤ 末段终点的可见载体（非让位孔）全在本块并集
        for (const seq of carriersBefore) {
          if (seq > maxEnd || endCutsToolPairing(seq - 1, log.events())) continue;
          expect(
            ranges.some((range) => seq >= range.start && seq <= range.end),
            `seed ${seed} step ${step} 载体 ${seq} 搁浅`,
          ).toBe(true);
        }
        // 增量 fold = 全量派生 = 重开投影
        expect(log.projection()).toEqual(deriveMessages(log.events()));
        expect(new SessionLog({ sessionId: 'reopen', seed: log.events() }).projection()).toEqual(log.projection());
        expect(rig.warns, `seed ${seed} step ${step}`).toEqual([]);
      }
    }
    expect(blocks).toBeGreaterThan(60); // 断言面非空洞
    expect(holes).toBeGreaterThan(20);
    expect(orphans).toBeGreaterThan(5);
  });

  it('三窗混合随机形（64K / 128K / 200K——运行中切窗；窗模型通道恒开：摘要请求估算超窗即拒）：逐区间干跑零拒、逐块「摘要请求估算 ≤ 窗」、阈值路块并集 ≤ 0.6 × 窗、溢出路块无预算、零失败闭段（修前红：64K 窗回归夹具三路全败——预算恒取配置 64K、无多区间）', async () => {
    let state = 0x2b3c4d5e;
    const next = (bound: number): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state % bound;
    };
    const WINDOWS = [64_000, 128_000, 200_000] as const;
    let blocks = 0;
    let windowSwitches = 0;
    for (let seed = 0; seed < 10; seed++) {
      let window = WINDOWS[next(3)]!;
      const tailKeep = 2 + next(4);
      const requests: { tokens: number; window: number; path: string }[] = [];
      const warns: string[] = [];
      const channel: SummaryChannel = {
        complete: async (request) => {
          // 窗模型通道：请求估算（与判阈同尺）超窗即抛——模拟真实通道的「请求超窗」
          const tokens = estimateTokensOf(splitCharCounts(request.prompt));
          requests.push({ tokens, window, path: request.sessionId ?? '' });
          if (tokens > window) throw new Error(`窗模型：摘要请求估算 ${tokens} token 超窗 ${window}`);
          return { text: validSummary(`摘要#${requests.length}`) };
        },
      };
      const service = createCompactionService({
        channel,
        now: () => 1_000,
        warn: (message) => warns.push(message),
        config: { cooldownMs: 0, tailKeep },
        contextWindowOf: () => window,
      });
      const log = makeLog(`s-e-windows-${seed}`);
      const label = `w${seed}`;
      for (let t = 0; t < 4 + next(3); t++) ledgerQaTurn(log, `${label}-t${t}`, 200, 300);
      for (let step = 0; step < 16; step++) {
        if (next(4) === 0) {
          const picked = WINDOWS[next(3)]!;
          if (picked !== window) windowSwitches += 1;
          window = picked;
        }
        const kind = next(10);
        if (kind < 5) ledgerQaTurn(log, `${label}-${step}`, 400, 600);
        else if (kind < 7) toolLoopTurn(log, `${label}-${step}`, [1 + next(2)]);
        else if (kind < 9) failedTailWithCarrier(log, { withUser: next(2) === 0 });
        else orphanHeadAt(log, next(2) === 0);
        const projection = log.projection();
        if (projection.length < tailKeep + 2) continue;
        const before = log.events().length;
        const path = next(2) === 0 ? 'threshold' : 'overflow';
        if (path === 'threshold')
          service.handleRunSettled({ log }); // 估算路（生效窗口 = 缝值）
        else await service.compactForOverflow(log); // sessionId 穿线区分路别：手动改写不可得——以事件 reason 为准
        await service.drain();
        const appended = log.events().slice(before);
        const endEvent = appended.at(-1);
        if (endEvent?.type !== 'compaction/end' || (endEvent.data as { reason?: string }).reason !== 'completed') {
          expect(
            appended.map((event) => event.type),
            `seed ${seed} step ${step}`,
          ).not.toContain('compaction/start');
          continue;
        }
        blocks += 1;
        const ranges = expectBlockShape(log, before, `seed ${seed} step ${step}`);
        expect(dryRunRejectsOf(log, ranges, before), `seed ${seed} step ${step} 逐区间干跑`).toEqual([]);
        const reason = (appended[0]!.data as { reason: string }).reason;
        const stepRequests = requests.slice(
          requests.findIndex((r) => r === requests[requests.length - 1]) >= 0 ? requests.length - 1 : 0,
        );
        void stepRequests;
        // 逐块「摘要请求估算 ≤ 窗」——本块的请求（恰一次）按当前窗核对
        expect(requests.length, `seed ${seed} step ${step} 每块一次摘要调用`).toBeGreaterThan(0);
        const last = requests[requests.length - 1]!;
        expect(last.window).toBe(window);
        expect(last.tokens, `seed ${seed} step ${step} 请求估算`).toBeLessThanOrEqual(window);
        if (reason === 'threshold' || reason === 'manual') {
          expect(unionTokens(projection, ranges), `seed ${seed} step ${step} 并集`).toBeLessThanOrEqual(
            Math.floor(window * UNION_BUDGET_RATIO),
          );
        }
        expect(
          log.projection().filter((m) => m.seq > ranges.at(-1)!.end).length,
          `seed ${seed} step ${step} 保留区`,
        ).toBeGreaterThanOrEqual(tailKeep);
        expect(log.projection()).toEqual(deriveMessages(log.events()));
      }
      expect(warns.filter((message) => !message.includes('MATERIAL_DEGRADED'))).toEqual([]);
    }
    expect(blocks).toBeGreaterThan(40); // 断面非空洞
    expect(windowSwitches).toBeGreaterThan(5);
  });

  /** 续接起点（规划面同式：最大压缩遮蔽终点 + 1——块前日志上的值；无压缩 = 首 turn/end + 1） */
  function continuationStartOf(log: SessionLog): number {
    let last = -1;
    for (const event of log.events()) {
      if (event.type === 'compaction/surface' && event.surfaceOp && event.surfaceOp.end > last)
        last = event.surfaceOp.end;
    }
    if (last >= 0) return last + 1;
    const firstTurnEnd = log.events().find((event) => event.type === 'turn/end');
    return firstTurnEnd === undefined ? 0 : firstTurnEnd.seq + 1;
  }

  /** 续接起点位自身是否可见摘要载体（撕裂余载体 (ii) 形的判据） */
  const tornCarrierAtStart = (log: SessionLog): boolean => {
    const start = continuationStartOf(log);
    return carriersOf(log).some((message) => message.seq === start);
  };

  /** 并集估算（与判阈兜底同尺） */
  function unionTokens(
    projection: readonly { seq: number }[],
    ranges: readonly { start: number; end: number }[],
  ): number {
    let han = 0;
    let other = 0;
    for (const message of projection) {
      if (!ranges.some((range) => message.seq >= range.start && message.seq <= range.end)) continue;
      const counts = splitCharCounts(JSON.stringify(message));
      han += counts.han;
      other += counts.other;
    }
    return estimateTokensOf({ han, other });
  }

  /**
   * 旧规划器形（批 E 前 dev 规划器的无孔读法——「忠实两期」第一期）：S = 上块遮蔽终点 + 1（或首 turn/end + 1），
   * T = min(最近 turn/end, 锚位候选)，终点收在起点后最近载体之前（撕裂前块块首——存量 (ii) 形的来源）。
   */
  function oldFormBlock(log: SessionLog, tailKeep: number): { head: number; carrier: number; end: number } | null {
    const events = log.events();
    const messages = log.projection();
    let boundary = -1;
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i]!.type === 'turn/end') {
        boundary = events[i]!.seq;
        break;
      }
    }
    if (boundary < 0 || messages.length < tailKeep + 2) return null;
    let lastOcclusionEnd = -1;
    let firstTurnEnd = -1;
    for (const event of events) {
      if (event.type === 'compaction/surface' && event.surfaceOp)
        lastOcclusionEnd = Math.max(lastOcclusionEnd, event.surfaceOp.end);
      if (firstTurnEnd < 0 && event.type === 'turn/end') firstTurnEnd = event.seq;
    }
    // 起点推进（不动点）：越过遮蔽载体链 / 紧随的非 turn 体事件尾 / 含起点的遮蔽区间——落位 = 其后首个 turn 体事件
    let cursor = lastOcclusionEnd >= 0 ? lastOcclusionEnd + 1 : firstTurnEnd + 1;
    for (;;) {
      const before = cursor;
      while (cursor < events.length && (events[cursor]!.surfaceOp !== undefined || isInterTurnEvent(events[cursor]!)))
        cursor += 1;
      for (const event of events) {
        const op = event.surfaceOp;
        if (op && cursor >= op.start && cursor <= op.end) cursor = op.end + 1;
      }
      if (cursor === before) break;
    }
    const start = cursor;
    let forbidAbove = Infinity;
    for (const event of events) {
      if (event.surfaceOp === undefined) continue;
      if (event.surfaceOp.start > start) forbidAbove = Math.min(forbidAbove, event.surfaceOp.start);
      if (event.seq > start) forbidAbove = Math.min(forbidAbove, event.seq);
    }
    const end = normalizeSegmentEnd(
      Math.min(boundary, messages[messages.length - tailKeep]!.seq - 1, forbidAbove - 1),
      events,
      messages,
    );
    if (end === null || start > end) return null;
    if (!messages.some((message) => message.seq >= start && message.seq <= end)) return null;
    const head = log.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' }).seq;
    const carrier = log.append('user/message', { content: `${SUMMARY_PREFIX} 旧规划器摘要`, source: 'compaction' }).seq;
    const seqs: number[] = [];
    for (let seq = start; seq <= end; seq++) seqs.push(seq);
    log.appendWithSurfaceOp('compaction/surface', { summarySeq: carrier }, { op: 'replace', start, end }, [
      ...seqs,
      carrier,
    ]);
    log.append('compaction/end', { reason: 'completed' });
    return { head, carrier, end };
  }

  it('「新产零搁浅」忠实两期随机形：第一期 = 旧规划器形出案（撕裂前块块首——存量 (ii) 形的来源，半数旧块后恰补 tailKeep − 1 条实消息以偏置撕裂形）；第二期 = 批 E 期逐块严格审计——逐区间干跑零拒、保留区 ≥ tailKeep、「≤ 末段终点的非孔可见载体全在本块并集」、收尾撕裂余载体 0、审计违例 0', async () => {
    let state = 0x1a2b3c4d;
    const next = (bound: number): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state % bound;
    };
    let period1Blocks = 0;
    let tornCandidates = 0;
    let period2Blocks = 0;
    let selfHealed = 0;
    for (let seed = 0; seed < 12; seed++) {
      const tailKeep = 2 + next(4);
      const rig = makeRig({ config: { tailKeep } });
      const log = makeLog(`s-e-two-periods-${seed}`);
      const label = `p${seed}`;
      for (let t = 0; t < 5; t++) ledgerQaTurn(log, `${label}-a${t}`, 200, 300);
      // 第一期：旧规划器形 8 步（每步 1–3 轮 + 旧块；半数旧块后恰补 tailKeep − 1 条实消息——偏置撕裂形）
      for (let step = 0; step < 8; step++) {
        for (let t = 0; t < 1 + next(3); t++) ledgerQaTurn(log, `${label}-o${step}-${t}`, 200, 300);
        const old = oldFormBlock(log, tailKeep);
        if (old === null) continue;
        period1Blocks += 1;
        if (log.events()[old.end]!.type === 'compaction/start') tornCandidates += 1; // 终点落在前块块首——撕裂
        if (next(2) === 0) {
          // 恰补 tailKeep − 1 条实消息：续入轮 1 条 + 问答回合 2 条……取 ≤ tailKeep − 1
          const need = tailKeep - 1;
          if (need >= 2) ledgerQaTurn(log, `${label}-pad${step}`, 50, 50);
          if (need >= 3) {
            log.append('turn/start', {});
            log.append('request/header', { config: { model: 'seed/m1' } });
            log.append('assistant/message', { content: [{ type: 'text', text: '补位' }], stopReason: 'stop' });
            log.append('turn/end', { reason: 'completed' });
          }
        }
      }
      const strandedBefore = carriersOf(log).filter(
        (message) => endCutsToolPairing(message.seq - 1, log.events()) === false,
      ).length;
      // 第二期：批 E 期 20 步 + 冲刷——逐块严格审计
      const audits: string[] = [];
      for (let step = 0; step < 20; step++) {
        const kind = next(10);
        if (kind < 6) ledgerQaTurn(log, `${label}-n${step}`, 200, 300);
        else if (kind < 8) failedTailWithCarrier(log, { withUser: next(2) === 0 });
        else orphanHeadAt(log, next(2) === 0);
        ledgerQaTurn(log, `${label}-r${step}`, 200, 300);
        const projection = log.projection();
        if (projection.length < tailKeep + 2) continue;
        const carriersBefore = carriersOf(log).map((message) => message.seq);
        // 新产零搁浅的判据面：续接起点处 / 之后的可见载体（≤ 末段终点、非孔）须全在本块并集；
        // 续接起点之前的存量载体（旧规划器期留下——登记 (i)）不在本批射程
        const continuationStart = continuationStartOf(log);
        const before = log.events().length;
        rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
        await rig.service.drain();
        const appended = log.events().slice(before);
        const endEvent = appended.at(-1);
        if (endEvent?.type !== 'compaction/end' || (endEvent.data as { reason?: string }).reason !== 'completed') {
          expect(
            appended.map((event) => event.type),
            `seed ${seed} step ${step}`,
          ).not.toContain('compaction/start');
          continue;
        }
        period2Blocks += 1;
        const ranges = expectBlockShape(log, before, `seed ${seed} step ${step}`);
        // (ii) 自愈：续接起点处的撕裂余载体并入（单点段或首区间末元）
        const s = appended[0]!.seq;
        void s;
        if (carriersBefore.some((seq) => seq >= ranges[0]!.start && seq <= ranges[0]!.end)) selfHealed += 1;
        const maxEnd = ranges.at(-1)!.end;
        const rejects = dryRunRejectsOf(log, ranges, before);
        if (rejects.length > 0) audits.push(...rejects.map((r) => `干跑拒 ${r}`));
        const retained = log.projection().filter((m) => m.seq > maxEnd).length;
        if (retained < tailKeep) audits.push(`保留区 ${retained} < ${tailKeep}`);
        for (const seq of carriersBefore) {
          if (seq > maxEnd || seq < continuationStart || endCutsToolPairing(seq - 1, log.events())) continue;
          if (!ranges.some((range) => seq >= range.start && seq <= range.end)) audits.push(`搁浅载体 ${seq}`);
        }
        if (tornCarrierAtStart(log)) audits.push(`续接起点处撕裂余载体未并入（${continuationStartOf(log)}）`);
        if (JSON.stringify(log.projection()) !== JSON.stringify(deriveMessages(log.events())))
          audits.push('增量 fold ≠ 全量派生');
        if (
          JSON.stringify(new SessionLog({ sessionId: 'reopen', seed: log.events() }).projection()) !==
          JSON.stringify(log.projection())
        )
          audits.push('重开投影不一致');
        if (rig.warns.length > 0) audits.push(...rig.warns.map((w) => `warn ${w}`));
      }
      // 冲刷：加轮触发至 nothing——收尾「≤ T 的非孔可见载体」全并入
      for (let round = 0; round < 3; round++) {
        for (let i = 0; i < 4; i++) ledgerQaTurn(log, `${label}-f${round}-${i}`, 200, 300);
        rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
        await rig.service.drain();
      }
      // 收尾：续接起点处无撕裂余载体（(ii) 归零）；续接起点之后的非孔可见载体至多 1（本块载体——留待段已冲刷）
      if (tornCarrierAtStart(log)) audits.push(`收尾撕裂余载体 ${continuationStartOf(log)}`);
      const finalStart = continuationStartOf(log);
      const after = carriersOf(log)
        .map((message) => message.seq)
        .filter((seq) => seq >= finalStart && !endCutsToolPairing(seq - 1, log.events()));
      if (after.length > 1) audits.push(`收尾续接起点之后非孔载体 ${after.join(',')}`);
      expect(audits, `seed ${seed}（第一期存量可见载体 ${strandedBefore}）`).toEqual([]);
    }
    expect(period1Blocks).toBeGreaterThan(40); // 断言面非空洞
    expect(tornCandidates).toBeGreaterThan(0); // 第一期末撕裂余载体候选（原型读数 3 枚量级——存量 (ii) 的来源面非空洞）
    expect(period2Blocks).toBeGreaterThan(100);
    expect(selfHealed).toBeGreaterThan(3);
  });
});
