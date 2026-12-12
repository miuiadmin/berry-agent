/**
 * compaction/service 测试 — 编排面全编舞（05 §2.1 五步两事件形 + 防抖三件 +
 * 全局串行 + §2.3 溢出三值；迭代链；空闲逐出帽）。
 *
 * 纪律：SessionLog 全真（session 件）；摘要通道是注入面（结构注入的假件——
 * 纪录/可编程/屏障，非被测机制的替身）；无模型层。
 */
import { describe, it, expect } from 'vitest';
import { SessionLog, isInterTurnEvent, splitCharCounts, type ProjectedMessage } from '../session/index.js';
import { createCompactionService, type CompactionServiceOptions } from './service.js';
import {
  DEFAULT_COMPACTION_CONFIG,
  type CompactionService,
  type ManualQueuedSettledEvent,
  type SummaryChannel,
} from './types.js';
import {
  endCutsToolPairing,
  estimateTokensOf,
  MAX_SEGMENT_RANGES,
  planSegment,
  prepareTranscript,
  SUMMARY_PREFIX,
  UNION_BUDGET_RATIO,
} from './policy.js';

/* ---------------- 测试构造件 ---------------- */

/** 构造通过 ②1 摘要质量闸（五段标题 + ≥500 字符）的合规测试摘要，首段保留原 tag 供既有断言定位 */
function validSummary(tag: string): string {
  return [
    `1. 任务概述：${tag}——整理当前会话的任务背景、核心目标与边界条件，便于后续轮次无缝承接与对账。`,
    '2. 关键决策：维持契约单一真相源与模块单向依赖边界，所有变更均以确定性纯函数与回归锁覆盖，不引入隐式状态迁移。',
    '3. 未竟事项：继续推进后续轮次验证与边界回归测试，核对异常恢复、跨窗触发与长期运行稳定性，并在收尾前复核门禁。',
    '4. 工具与文件痕迹：已检查相关源码、配置与测试夹具，确认路径映射、接口契约与事件落账顺序一致，关键标识符逐字保留。',
    '5. 下一步建议：按既定计划继续完成余下测试用例并执行类型检查、拓扑门禁与全仓测试，确保改动干净可追溯且符合全部工程纪律。',
    '附注：本摘要严格遵循五段结构与保真纪律，逐字保留文件路径、错误码、配置键与关键决策要点以便后续轮次无缝续接，同时避免冗余复述大段原始日志输出，确保持续压缩后信息完整、语义连贯且体积严格受控。补充核对记录：所有接口契约、事件落账顺序、遮蔽区间边界与回归验证目标均已同步确认，后续执行可直接基于本摘要承接推进，无需重复回放已归档历史原文，必要时可通过检索工具按哈希精准取回。附加核查清单：上下文触发双条件、输出预留扣减、窗口护栏、摘要四拒质量闸、连续失败指数冷却及强制截断最旧轮次降级路均按规范保持一致性，本测试夹具正文满足五段结构与最小长度下限要求。',
  ].join('\n');
}

/** 可编程摘要通道：脚本项 = 文本 | Error（失败） | Promise（屏障——放行前阻塞）；非空短标签自动包装为合规五段长摘要，空串与超预算长串原样透传 */
function makeChannel(scripts: (string | Error | Promise<void>)[] = []) {
  const calls: { prompt: string; maxChars: number; maxTokens?: number; sessionId?: string }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const channel: SummaryChannel = {
    complete: async (request) => {
      calls.push({ ...request });
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        const item = scripts.length > 0 ? scripts.shift() : validSummary(`摘要#${calls.length}`);
        if (item instanceof Error) throw item;
        if (item instanceof Promise) await item; // 屏障：排队/在飞编舞的控制面
        const raw = typeof item === 'string' ? item : validSummary(`摘要#${calls.length}`);
        const text = raw.trim().length > 0 && raw.trim().length < 500 ? validSummary(raw) : raw;
        return { text };
      } finally {
        inFlight -= 1;
      }
    },
  };
  return { channel, calls, maxInFlight: () => maxInFlight };
}

/** 组装服务 + 可编程通道 + 假钟（缺省冷却 0——防抖用例自覆盖） */
function makeRig(scripts: (string | Error | Promise<void>)[] = [], options?: Partial<CompactionServiceOptions>) {
  const { channel, calls, maxInFlight } = makeChannel(scripts);
  const warns: string[] = [];
  let clock = 1_000; // 假钟（单调推进面——测试手动拨）
  const service = createCompactionService({
    channel,
    now: () => clock,
    warn: (m) => warns.push(m),
    config: { cooldownMs: 0, ...options?.config },
    ...options,
  });
  return { service, calls, warns, maxInFlight, advance: (ms: number) => (clock += ms) };
}

/** 六轮日志（12 条投影消息——tailKeep 6 常规夹具；projectedChars 约 1KiB 级） */
function sixTurnLog(sessionId = 's-1'): SessionLog {
  const log = new SessionLog({ sessionId });
  for (let i = 1; i <= 6; i++) {
    log.append('turn/start', {});
    log.append('user/message', { content: `任务指令 ${i}`, source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${i}` }] });
    log.append('turn/end', { reason: 'completed' });
  }
  return log;
}

/** 真 token 触发笔（input 100k / 窗 200k = 50% 达阈） */
const FIRE_USAGE = { input: 100_000, contextWindow: 200_000 };

/** 中文长日志（批 C·④ 估算兜底夹具：每轮约 360 汉字 × 30 轮——10K 窗下单道 chars/4 低于触发线、分道估算越过） */
function chineseLog(sessionId = 's-cjk'): SessionLog {
  const log = new SessionLog({ sessionId });
  const han = '请把下面这段话逐句改写得更加简洁，同时保留原意与专有名词的写法，不要遗漏任何一条要点。'.repeat(8);
  for (let i = 1; i <= 30; i++) {
    log.append('turn/start', {});
    log.append('user/message', { content: han, source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: '' }] });
    log.append('turn/end', { reason: 'completed' });
  }
  return log;
}

/* ---------------- 五步两事件形（阈值路全链） ---------------- */

describe('handleRunSettled 五步两事件形', () => {
  it('批 C·④ 估算路供数 = 投影双道分道换算：无真值时 compaction/start basis.estTokens === estimateTokensOf(log.projectedCharCounts())（修前红：单道 chars/4——中文长会话判 below）', async () => {
    // 16_384 窗（≥ 12_000 窗口护栏）触发点 = 4_915（30% 下限）：分道估算 ~6_700 越过、修前单道 chars/4 ~3_100 未越
    const rig = makeRig(['压缩完成摘要'], { config: { fallbackWindowTokens: 16_384 } });
    const log = chineseLog();
    const expected = estimateTokensOf(log.projectedCharCounts());
    expect(expected).toBeGreaterThanOrEqual(4_915);
    expect(Math.ceil(log.projectedChars() / 4)).toBeLessThan(4_915);
    rig.service.handleRunSettled({ log }); // 不携真值 → 估算路
    await rig.service.drain();
    const start = log.events().find((event) => event.type === 'compaction/start');
    expect(start?.data).toMatchObject({
      reason: 'threshold',
      basis: 'estimate',
      estTokens: expected,
      effectiveWindow: 16_384,
    });
  });

  it('触发 → 四事件落账序 start→摘要→surface(信封)→end；投影换摘要；审计载荷对账', async () => {
    const rig = makeRig(['压缩完成摘要']);
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();

    // 事件序：start → user/message(source=compaction) → compaction/surface → end
    const tailTypes = log
      .events()
      .slice(-4)
      .map((e) => e.type);
    expect(tailTypes).toEqual(['compaction/start', 'user/message', 'compaction/surface', 'compaction/end']);
    const [start, summary, surface, end] = log.events().slice(-4);

    // start：判据快照五件（RP4 扩值——cache 两桶随真值笔透传）+ willRetry
    expect(start!.data).toMatchObject({
      reason: 'threshold',
      willRetry: true,
      basis: 'usage',
      estTokens: 100_000,
      effectiveWindow: 200_000,
    });
    // 摘要：普通 append（无 surfaceOp——两事件形）、载体前缀、source 归因；
    // CCR 标记段（05 §2.1 压缩可逆性）：尾部 host 追加——当次标记行与 surface
    // 的 ccrHash 映射位同源一致（「标记里的 hash 必须能兑付」往返契约）
    const surfaceData = surface!.data as { ccrHash: string; occludedChars: number };
    expect(summary!.data).toEqual({
      content:
        `${SUMMARY_PREFIX} ${validSummary('压缩完成摘要')}\n\n` +
        `<<ccr:${surfaceData.ccrHash}>> 原文已归档（4 条消息 / ${surfaceData.occludedChars} 字符）`,
      source: 'compaction',
    });
    expect(surfaceData.ccrHash).toMatch(/^[0-9a-f]{16}$/);
    expect(summary!.surfaceOp).toBeUndefined();
    expect(summary!.seq).toBe((surface!.data as { summarySeq: number }).summarySeq);
    // surface：信封独携 + 溯源完整（区间全部 seq + 摘要 seq）+ CCR 归档映射位
    expect(surface!.surfaceOp).toEqual({ op: 'replace', start: 4, end: 12 });
    const expectedSeqs = [...Array(12 - 4 + 1).keys()].map((i) => 4 + i).concat([summary!.seq]);
    expect(surface!.sourceEventSeqs).toEqual(expectedSeqs);
    expect(surface!.data).toMatchObject({
      summarySeq: summary!.seq,
      occludedMessages: 4,
      ccrHash: surfaceData.ccrHash,
    });
    // end：完成 + 规模审计
    expect(end!.data).toMatchObject({ reason: 'completed', occludedMessages: 4, occludedChars: expect.any(Number) });

    // 投影：首 turn 保留、被遮中段消失、摘要与 tail 在场
    const texts = JSON.stringify(log.projection());
    expect(texts).toContain('任务指令 1'); // head 保首个完整 turn
    expect(texts).not.toContain('任务指令 2'); // 中段被遮
    expect(texts).toContain('压缩完成摘要'); // 摘要入投影
    expect(texts).toContain('任务指令 6'); // tail 保留
    // 投影字符量同步回退（fold chars 减法腿——遮蔽落账即生效）
    expect(log.projectedChars()).toBeGreaterThan(0);
  });

  it('判据兜底路：无真值时估算触发，basis=estimate 落账', async () => {
    const rig = makeRig(['兜底摘要'], { config: { fallbackWindowTokens: 16_384 } }); // ≥12K 窗口护栏下中文长日志越过触发点
    const log = chineseLog('s-fallback-est');
    rig.service.handleRunSettled({ log }); // 无 usage 笔
    await rig.service.drain();
    const start = log.eventsOfType('compaction/start')[0]!;
    expect(start.data).toMatchObject({ basis: 'estimate', willRetry: true });
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
  });

  it('basis 五件（RP4）：真值笔携 cache 两桶同笔落账；缺桶不落键（无 false 零值）', async () => {
    // 携桶形：cacheRead/cacheWrite 从 usage 真值笔透传进 start 判据快照
    const rig = makeRig(['摘要甲']);
    const logA = sixTurnLog();
    rig.service.handleRunSettled({
      log: logA,
      usage: { input: 100_000, contextWindow: 200_000, cacheRead: 7_000, cacheWrite: 3_000 },
    });
    await rig.service.drain();
    expect(logA.eventsOfType('compaction/start')[0]!.data).toMatchObject({
      basis: 'usage',
      cacheRead: 7_000,
      cacheWrite: 3_000,
    });
    // 缺桶形：usage 笔无 cache 桶（供应商未报/旧档）——键缺席而非 0
    const logB = sixTurnLog();
    rig.service.handleRunSettled({ log: logB, usage: FIRE_USAGE });
    await rig.service.drain();
    const startB = logB.eventsOfType('compaction/start')[0]!.data as Record<string, unknown>;
    expect(startB['cacheRead']).toBeUndefined();
    expect(startB['cacheWrite']).toBeUndefined();
  });

  it('未达阈不动作（零事件零通道调用）', async () => {
    const rig = makeRig();
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: { input: 1_000, contextWindow: 200_000 } });
    await rig.service.drain();
    expect(rig.calls).toHaveLength(0);
    expect(log.events()).toHaveLength(24);
  });

  it('通道失败 → end-failed 即时闭段 + 投影不动 + 可观测 warn', async () => {
    const rig = makeRig([new Error('通道断电')]);
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const tailTypes = log
      .events()
      .slice(-2)
      .map((e) => e.type);
    expect(tailTypes).toEqual(['compaction/start', 'compaction/end']); // 孤 start 即闭——无悬挂
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'failed' });
    expect(log.events()).toHaveLength(26); // 仅两事件——摘要/遮蔽均未落
    expect(JSON.stringify(log.projection())).toContain('任务指令 2'); // 投影原样
    expect(rig.warns.join('\n')).toContain('COMPACTION_FAILED');
  });
});

/* ---------------- 防抖三件（冷却 / 防重入 / 进行中标志） ---------------- */

describe('防抖三件', () => {
  it('冷却：成功后冷却窗内同会话不再触发（通道调用不增）', async () => {
    const rig = makeRig(['a', 'b'], { config: { cooldownMs: 600_000 } });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(rig.calls).toHaveLength(1);
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE }); // 窗内（假钟未拨）
    await rig.service.drain();
    expect(rig.calls).toHaveLength(1);
    rig.advance(600_000); // 拨过冷却窗 + 追加新轮使区间非空
    for (let i = 7; i <= 9; i++) {
      log.append('turn/start', {});
      log.append('user/message', { content: `续 ${i}`, source: 'user' });
      log.append('assistant/message', { content: [{ type: 'text', text: `答 ${i}` }] });
      log.append('turn/end', { reason: 'completed' });
    }
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(rig.calls).toHaveLength(2);
  });

  it('防重入：进行中标志期内重复触发不再入队（屏障释放后恰一次）', async () => {
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => (release = resolve));
    const rig = makeRig([barrier, '不应被消费']);
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE }); // 排队 → 执行 → 阻在屏障
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE }); // pending → 跳过
    release();
    await rig.service.drain();
    expect(rig.calls).toHaveLength(1);
  });
});

/* ---------------- 全局串行（并发上限 1） ---------------- */

describe('全局串行队列', () => {
  it('两会话并发触发：通道在飞峰值恒 1（complete 不自竞争）', async () => {
    const rig = makeRig(['A 摘要', 'B 摘要']);
    const logA = sixTurnLog('s-a');
    const logB = sixTurnLog('s-b');
    rig.service.handleRunSettled({ log: logA, usage: FIRE_USAGE });
    rig.service.handleRunSettled({ log: logB, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(rig.calls).toHaveLength(2);
    expect(rig.maxInFlight()).toBe(1);
    // 两会话各自完成压缩（分账互不串扰）
    expect(logA.eventsOfType('compaction/end')).toHaveLength(1);
    expect(logB.eventsOfType('compaction/end')).toHaveLength(1);
    // 计量归因穿线（04 §5 mq）：runHost(log) 以压缩会话 id 供通道
    expect(rig.calls.map((c) => c.sessionId)).toEqual(['s-a', 's-b']);
  });
});

/* ---------------- 迭代链（服务面端到端） ---------------- */

describe('迭代链', () => {
  it('二次压缩提示词并入前次摘要正文（前次载体已被遮蔽仍可提取）', async () => {
    const rig = makeRig(['第一份摘要正文']);
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(rig.calls[0]!.prompt).not.toContain('第一份摘要正文'); // 首压无前次

    for (let i = 7; i <= 9; i++) {
      log.append('turn/start', {});
      log.append('user/message', { content: `续 ${i}`, source: 'user' });
      log.append('assistant/message', { content: [{ type: 'text', text: `答 ${i}` }] });
      log.append('turn/end', { reason: 'completed' });
    }
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(rig.calls[1]!.prompt).toContain('第一份摘要正文'); // 前次摘要并入（读事件本体非投影）
    // 前次摘要载体事件此时已被二次遮蔽（其 seq 落在新区间内）
    const summarySeq = log.eventsOfType('compaction/surface')[0]!.data as unknown as { summarySeq: number };
    const second = log.eventsOfType('compaction/surface')[1]!.surfaceOp!;
    expect(second.start).toBeLessThanOrEqual(summarySeq.summarySeq);
    expect(summarySeq.summarySeq).toBeLessThanOrEqual(second.end);
  });
});

/* ---------------- 溢出应急面（05 §2.3 三值 + 共享互斥） ---------------- */

describe('compactForOverflow', () => {
  it('成功：compacted + 四事件（overflow 路 willRetry=false、无 basis；CCR 归档位与阈值路同律）', async () => {
    const rig = makeRig(['溢出摘要']);
    const log = sixTurnLog();
    const outcome = await rig.service.compactForOverflow(log);
    expect(outcome).toBe('compacted');
    const start = log.eventsOfType('compaction/start')[0]!;
    expect(start.data).toMatchObject({ reason: 'overflow', willRetry: false });
    expect((start.data as Record<string, unknown>)['basis']).toBeUndefined(); // 溢出路无判阈过程
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'completed' });
    // CCR 归档位两断言（2026-09-13 复盘发现 19 补锁——溢出路此前无 CCR 断言）：
    // surface 携 16-hex 归档哈希 + 摘要载体尾标记行与哈希同源（可逆往返契约
    // 不因应急路豁免——溢出压缩的原文同样可经 ccr_retrieve 取回）
    const surface = log.eventsOfType('compaction/surface')[0]!;
    const surfaceData = surface.data as { ccrHash: string; occludedMessages: number; occludedChars: number };
    expect(surfaceData.ccrHash).toMatch(/^[0-9a-f]{16}$/);
    const summary = log
      .events()
      .find((e) => e.type === 'user/message' && (e.data as { source?: string }).source === 'compaction')!;
    expect(summary.data).toEqual({
      content:
        `${SUMMARY_PREFIX} ${validSummary('溢出摘要')}\n\n` +
        `<<ccr:${surfaceData.ccrHash}>> 原文已归档（${surfaceData.occludedMessages} 条消息 / ${surfaceData.occludedChars} 字符）`,
      source: 'compaction',
    });
  });

  it('区间不足：nothing（小日志压无可压——应急档不豁免最小条数保护）', async () => {
    const rig = makeRig();
    const log = new SessionLog({ sessionId: 's-small' });
    log.append('turn/start', {});
    log.append('user/message', { content: '只有一轮', source: 'user' });
    log.append('turn/end', { reason: 'completed' });
    expect(await rig.service.compactForOverflow(log)).toBe('nothing');
    expect(rig.calls).toHaveLength(0);
  });

  it('通道失败：failed（end-failed 闭段已在五步内落账）', async () => {
    const rig = makeRig([new Error('通道断电')]);
    const log = sixTurnLog();
    expect(await rig.service.compactForOverflow(log)).toBe('failed');
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'failed' });
  });

  it('排队期间他路已缩量：归因不问路直接 compacted，不重复摘要', async () => {
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => (release = resolve));
    const rig = makeRig([barrier]);
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE }); // T1 排队执行中（阻塞在屏障）
    const overflow = rig.service.compactForOverflow(log); // T2 排 T1 后（共享串行）
    release();
    const outcome = await overflow;
    expect(outcome).toBe('compacted'); // T1 已压——缩量达成
    expect(rig.calls).toHaveLength(1); // 不重复摘要
    expect(log.eventsOfType('compaction/end')).toHaveLength(1); // 恰一次压缩
  });

  it('对账锚只认 completed（failed 形）：等待期阈值路 end{failed} 不算他路已缩量——溢出腿不假阳性 compacted；②1 批共享摘要失败冷却窗内先跳过一次、出窗后亲自尝试并报败', async () => {
    const rig = makeRig([new Error('阈值路通道败'), new Error('溢出路通道也败')]);
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE }); // T1 阈值任务先入队（失败计数=1，冷却 1 拍）
    const outcomeInCooldown = await rig.service.compactForOverflow(log); // T2 排 T1 后：锚未动（不假阳性 compacted），共享失败冷却窗内跳过并返 failed
    expect(outcomeInCooldown).toBe('failed');
    expect(rig.calls).toHaveLength(1);
    expect(rig.warns.join('\n')).toContain('COMPACTION_SUMMARY_COOLDOWN');
    // 冷却 1 拍已耗尽：再次溢出调用亲自调通道并落第二条 end{failed}（对账锚仍未推进）
    const outcomeAfterCooldown = await rig.service.compactForOverflow(log);
    expect(outcomeAfterCooldown).toBe('failed');
    expect(rig.calls).toHaveLength(2);
    expect(log.eventsOfType('compaction/surface')).toHaveLength(0); // 全程零遮蔽——缩量从未达成
    const ends = log.eventsOfType('compaction/end');
    expect(ends).toHaveLength(2); // T1 与出窗后的溢出调用各落一条 end{failed}
    expect(ends.map((e) => (e.data as { reason: string }).reason)).toEqual(['failed', 'failed']);
  });

  it('对账锚只认 completed（vetoed 形）：钩子否决不推进锚——溢出腿（恒宿主算法、钩子不作用）本可成功压缩即真压（修前假 compacted 且零遮蔽）', async () => {
    const rig = makeRig(['溢出腿摘要'], {
      onBeforeCompact: async (input) => ({ value: { ...input, veto: { reason: '任务进行中不宜压' } } }),
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE }); // T1 → 钩子 veto 落 end{vetoed}
    const outcome = await rig.service.compactForOverflow(log); // T2 排 T1 后（同步紧随，锚仍 -1）
    expect(outcome).toBe('compacted'); // 两形同值——真伪判据在遮蔽与通道调用
    expect(log.eventsOfType('compaction/surface')).toHaveLength(1); // 修前 0——假阳性零遮蔽、真压缩遮蔽在场（红）
    expect(rig.calls).toHaveLength(1); // 修前 0——溢出腿亲自压缩（钩子只作用阈值路）
    const ends = log.eventsOfType('compaction/end');
    expect(ends.map((e) => (e.data as { reason: string }).reason)).toEqual(['vetoed', 'completed']);
  });

  it('通道缺席：failed（门三道之三——无摘要则无压缩，直接终态）', async () => {
    const warns: string[] = [];
    const service = createCompactionService({ warn: (m) => warns.push(m) });
    expect(await service.compactForOverflow(sixTurnLog())).toBe('failed');
  });

  it('tailKeep 坏值（0）契约锁：compactForOverflow 恒 resolve 三值不 reject（修前 planSegment 越界 TypeError → rejected promise 违反 OverflowOutcome 消费前提）', async () => {
    const rig = makeRig(['不应被调'], { config: { tailKeep: 0, cooldownMs: 0 } });
    const log = sixTurnLog();
    // 修前：messages[length-0]!.seq 越界 TypeError 直穿 enqueue 体 → await 即抛（红）
    const outcome = await rig.service.compactForOverflow(log);
    expect(outcome).toBe('nothing'); // 坏配置 = 诚实无可压段（resolve 非 reject）
    expect(rig.calls).toHaveLength(0); // 通道零调用
  });
});

/* ---------------- compactNow 手动路（05 §2.2——五值 ManualOutcome） ---------------- */

describe('compactNow 立即形（三值——OverflowOutcome 同形）', () => {
  it('成功：compacted + 四事件（manual 路 reason/willRetry:false/summarizer:host、basis 缺席零键；end 载荷携规模数字）', async () => {
    const rig = makeRig(['手动压缩摘要']);
    const log = sixTurnLog();
    const outcome = await rig.service.compactNow(log);
    expect(outcome).toBe('compacted');
    // 事件序与阈值路同构：start → 摘要 → surface(信封) → end
    const tailTypes = log
      .events()
      .slice(-4)
      .map((e) => e.type);
    expect(tailTypes).toEqual(['compaction/start', 'user/message', 'compaction/surface', 'compaction/end']);
    const [start, , surface, end] = log.events().slice(-4);
    // start 载荷判据词零污染：精确形锁（无 basis 键、willRetry=false、恒宿主归因）
    expect(start!.data).toEqual({ reason: 'manual', willRetry: false, summarizer: 'host' });
    expect(surface!.surfaceOp).toEqual({ op: 'replace', start: 4, end: 12 });
    // end 载荷 = 回执数字源同笔（occludedMessages/occludedChars）
    expect(end!.data).toMatchObject({ reason: 'completed', occludedMessages: 4 });
    expect((end!.data as { occludedChars: number }).occludedChars).toEqual(
      (surface!.data as { occludedChars: number }).occludedChars,
    );
    // 投影换摘要（与阈值路同漏斗）
    const texts = JSON.stringify(log.projection());
    expect(texts).toContain('手动压缩摘要');
    expect(texts).not.toContain('任务指令 2');
  });

  it('薄会话：nothing（head+tail 全兜压无可压——非错误；手动路零 skip 词，零通道调用）', async () => {
    const rig = makeRig(['不应被调']);
    const log = new SessionLog({ sessionId: 's-manual-small' });
    log.append('turn/start', {});
    log.append('user/message', { content: '只有一轮', source: 'user' });
    log.append('turn/end', { reason: 'completed' });
    expect(await rig.service.compactNow(log)).toBe('nothing');
    // 手动路用户当面知情零 durable 陪审：不落 start/skip 任何 compaction 词
    expect(log.events().map((e) => e.type)).toEqual(['turn/start', 'user/message', 'turn/end']);
    expect(rig.calls).toHaveLength(0);
  });

  it('通道失败：failed（end-failed 闭段防孤 start 悬挂；冷却锚不动——紧随阈值判定不被冷却门挡）', async () => {
    const rig = makeRig([new Error('手动通道断电'), '阈值路随后照常跑'], { config: { cooldownMs: 600_000 } });
    const log = sixTurnLog();
    expect(await rig.service.compactNow(log)).toBe('failed');
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'failed' });
    // 锚不动：手动失败后阈值 fire 照常入列（未被 cooldown 门挡——skip 词零）
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/skip')).toHaveLength(0);
    expect(log.eventsOfType('compaction/start').map((e) => (e.data as { reason: string }).reason)).toEqual([
      'manual',
      'threshold',
    ]);
  });

  it('通道缺席：failed（无摘要则无压缩——立即形与 busy 排队形同判，排队无意义不入位）', async () => {
    const service = createCompactionService({ warn: () => undefined });
    expect(await service.compactNow(sixTurnLog())).toBe('failed');
    expect(await service.compactNow(sixTurnLog(), { busy: true })).toBe('failed');
  });

  it('instructions 透传（立即形）：prompt 追加「补充指引：」块；start 载荷不动（非判据非审计位）', async () => {
    const rig = makeRig(['带指引摘要']);
    const log = sixTurnLog();
    const outcome = await rig.service.compactNow(log, { instructions: '重点保留错误码与文件路径' });
    expect(outcome).toBe('compacted');
    expect(rig.calls).toHaveLength(1);
    expect(rig.calls[0]!.prompt).toContain('补充指引');
    expect(rig.calls[0]!.prompt).toContain('重点保留错误码与文件路径');
    // 载荷不动：start 精确形锁（instructions 不入 compaction/start）
    expect(log.eventsOfType('compaction/start')[0]!.data).toEqual({
      reason: 'manual',
      willRetry: false,
      summarizer: 'host',
    });
  });

  it('成功推进冷却锚：手动压缩后冷却窗内阈值 fire 被冷却门挡（防对刚压区间重复开工）', async () => {
    const rig = makeRig(['手动摘要'], { config: { cooldownMs: 600_000 } });
    const log = sixTurnLog();
    await rig.service.compactNow(log);
    rig.advance(1_000); // 冷却窗内（600s 远未过）
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/skip')[0]!.data).toMatchObject({ gate: 'cooldown' });
    expect(rig.calls).toHaveLength(1); // 只有手动那次通道调用
  });
});

describe('compactNow 防重入（pending 两撞位）', () => {
  it('撞在飞（手动立即形在飞）：屏障期内二次 compactNow 即拒 pending；释放后首单收 compacted', async () => {
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => (release = resolve));
    const rig = makeRig([barrier]);
    const log = sixTurnLog();
    const first = rig.service.compactNow(log); // 在飞（阻塞在屏障）
    expect(await rig.service.compactNow(log)).toBe('pending'); // 撞在飞位
    expect(await rig.service.compactNow(log, { busy: true })).toBe('pending'); // busy 形同拒
    release();
    expect(await first).toBe('compacted');
  });

  it('撞在飞（阈值路在飞）：阈值压缩执行期手动命令诚实拒绝（防重入与自动路同账）', async () => {
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => (release = resolve));
    const rig = makeRig([barrier]);
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE }); // 阈值路在飞
    expect(await rig.service.compactNow(log)).toBe('pending');
    release();
    await rig.service.drain();
  });

  it('撞排队（手动排队位已占）：busy 排队后一切后续手动命令即拒 pending', async () => {
    const rig = makeRig();
    const log = sixTurnLog();
    expect(await rig.service.compactNow(log, { busy: true })).toBe('queued');
    expect(await rig.service.compactNow(log, { busy: true })).toBe('pending'); // 撞排队位
    expect(await rig.service.compactNow(log)).toBe('pending'); // idle 形同拒（位已占）
  });
});

describe('compactNow 排队形（busy 排队 → run 终态排干兑现）', () => {
  it('busy 排队返 queued（零 durable 词零通道调用）；排干点 = onRunSettled 既有钩子（handleRunSettled 同一接线位）', async () => {
    const settled: unknown[] = [];
    const rig = makeRig(['排干兑现摘要'], { onManualQueuedSettled: (e) => settled.push(e) });
    const log = sixTurnLog();
    expect(await rig.service.compactNow(log, { busy: true, instructions: '保留部署步骤' })).toBe('queued');
    expect(log.events().map((e) => e.type)).toHaveLength(24); // 零 durable 词（六轮原样）
    expect(rig.calls).toHaveLength(0);
    // run 终态（agent_end 后）——既有钩子接线位触发排干
    rig.service.handleRunSettled({ log });
    await rig.service.drain();
    const start = log.eventsOfType('compaction/start')[0]!;
    expect(start.data).toEqual({ reason: 'manual', willRetry: false, summarizer: 'host' });
    // 指引不因排队丢失：排干时透传进摘要 prompt
    expect(rig.calls[0]!.prompt).toContain('保留部署步骤');
    // 兑现告知载荷：outcome + 数字两件与 end 载荷同笔
    expect(settled).toEqual([
      {
        sessionId: 's-1',
        outcome: 'compacted',
        occludedMessages: 4,
        occludedChars: (log.eventsOfType('compaction/end')[0]!.data as { occludedChars: number }).occludedChars,
      },
    ]);
  });

  it('排干先于阈值判定：settle 时手动排队位先兑现（用户显式动作优先）→ 冷却锚推进 → 紧随阈值判定被冷却门挡', async () => {
    const rig = makeRig(['手动先压'], { config: { cooldownMs: 600_000 } });
    const log = sixTurnLog();
    await rig.service.compactNow(log, { busy: true });
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE }); // settle：排干 + 判阈同钩
    await rig.service.drain();
    await rig.service.drain(); // 排干体经串行链——二次 drain 收阈值判定若再入列的尾巴
    expect(log.eventsOfType('compaction/start').map((e) => (e.data as { reason: string }).reason)).toEqual(['manual']); // 阈值路被冷却门挡——只有手动 start
    expect(log.eventsOfType('compaction/skip')[0]!.data).toMatchObject({ gate: 'cooldown' });
    expect(rig.calls).toHaveLength(1);
  });

  it('兑现失败档：载荷 outcome=failed、数字缺席（end-failed 闭段已落账）', async () => {
    const settled: unknown[] = [];
    const rig = makeRig([new Error('排干时通道败')], { onManualQueuedSettled: (e) => settled.push(e) });
    const log = sixTurnLog();
    await rig.service.compactNow(log, { busy: true });
    rig.service.handleRunSettled({ log });
    await rig.service.drain();
    expect(settled).toEqual([{ sessionId: 's-1', outcome: 'failed' }]);
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'failed' });
  });

  it('兑现薄会话档：排干时他路已压薄（planSegment 无合法段）→ 载荷 outcome=nothing、零通道调用', async () => {
    const settled: unknown[] = [];
    const rig = makeRig([], { onManualQueuedSettled: (e) => settled.push(e) });
    const log = new SessionLog({ sessionId: 's-queued-small' });
    log.append('turn/start', {});
    log.append('user/message', { content: '只有一轮', source: 'user' });
    log.append('turn/end', { reason: 'completed' });
    expect(await rig.service.compactNow(log, { busy: true })).toBe('queued');
    rig.service.handleRunSettled({ log });
    await rig.service.drain();
    expect(settled).toEqual([{ sessionId: 's-queued-small', outcome: 'nothing' }]);
    expect(rig.calls).toHaveLength(0);
  });

  it('告知回调异常隔离：兑现载荷消费者抛错不反噬排干路径（压缩事实照常落账）', async () => {
    const rig = makeRig(['照常完成'], {
      onManualQueuedSettled: () => {
        throw new Error('notify 消费者炸了');
      },
    });
    const log = sixTurnLog();
    await rig.service.compactNow(log, { busy: true });
    rig.service.handleRunSettled({ log });
    await rig.service.drain(); // 不因回调抛错 reject
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'completed' });
    expect(rig.warns.some((w) => w.includes('COMPACTION_MANUAL_SETTLED_FAILED'))).toBe(true);
  });
});

describe('compactNow 全局串行链（在飞互斥同账）', () => {
  it('手动路与自动路同链：两会话并发（手动 + 阈值触发）通道在飞峰值恒 1', async () => {
    const rig = makeRig(['手动摘要', '阈值摘要']);
    const manualLog = sixTurnLog('s-manual');
    const thresholdLog = sixTurnLog('s-threshold');
    const manual = rig.service.compactNow(manualLog); // 手动立即形
    rig.service.handleRunSettled({ log: thresholdLog, usage: FIRE_USAGE }); // 阈值路
    expect(await manual).toBe('compacted');
    await rig.service.drain();
    expect(rig.maxInFlight()).toBe(1); // complete 不自竞争
  });

  it('drain 收口含排干体：排队 → settle → drain 后手动压缩事实已落账', async () => {
    const rig = makeRig(['drain 收口摘要']);
    const log = sixTurnLog();
    await rig.service.compactNow(log, { busy: true });
    rig.service.handleRunSettled({ log });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/end')).toHaveLength(1);
  });
});

/* ---------------- 通道缺席（阈值路停用） ---------------- */

describe('通道缺席', () => {
  it('handleRunSettled no-op 且只告警一次（缺配是装配错误不是运行抖动；obs-b 后 fire 首触落一条 skip）', async () => {
    const warns: string[] = [];
    const service = createCompactionService({ warn: (m) => warns.push(m) });
    const log = sixTurnLog();
    service.handleRunSettled({ log, usage: FIRE_USAGE });
    service.handleRunSettled({ log, usage: FIRE_USAGE });
    await service.drain();
    expect(warns).toHaveLength(1);
    expect(warns[0]).toContain('COMPACTION_NO_CHANNEL');
    // obs-b：通道压缩零执行（无 start/end）——仅首触一条 no-channel skip
    expect(log.events()).toHaveLength(25);
    expect(log.eventsOfType('compaction/skip')).toHaveLength(1);
    expect(log.eventsOfType('compaction/skip')[0]!.data).toMatchObject({ gate: 'no-channel' });
  });
});

/* ---------------- 空闲逐出帽（256——防长开进程无界累积；冷却锚逐出豁免） ---------------- */

describe('空闲逐出帽（77 轮批注——冷却锚存续位条款）', () => {
  it('冷却窗内锚持态逐出豁免：灌帽逐出扫后窗内再触发被冷却门挡（修前锚随态被逐——假钟未过窗也重压落第二条 threshold start）', async () => {
    // 注入小帽（idleStatesCap 8）加速逐出路径——机制与缺省 256 同源单取
    const rig = makeRig(['首压摘要'], { config: { cooldownMs: 600_000 }, idleStatesCap: 8 });
    const logA = sixTurnLog('s-anchor');
    // ① 首压：超阈 usage 走 handleRunSettled → end completed 落账（锚推到 T0 = 假钟 1000）
    rig.service.handleRunSettled({ log: logA, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(logA.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    expect(rig.calls).toHaveLength(1);
    // 预留第二次合法段（修前锚被逐后放行重压即在此落第二条 start——红锚素材）
    for (let i = 7; i <= 9; i++) {
      logA.append('turn/start', {});
      logA.append('user/message', { content: `续 ${i}`, source: 'user' });
      logA.append('assistant/message', { content: [{ type: 'text', text: `答 ${i}` }] });
      logA.append('turn/end', { reason: 'completed' });
    }
    // ② 灌帽：互异薄会话各调 compactNow（nothing 形即建态——入口 stateOf 恒建；
    // 帽满触发逐出扫，被逐者含 A〔修前形〕）
    for (let i = 0; i < 10; i++) {
      const dummy = new SessionLog({ sessionId: `s-dummy-${i}` });
      dummy.append('turn/start', {});
      dummy.append('user/message', { content: `薄 ${i}`, source: 'user' });
      dummy.append('turn/end', { reason: 'completed' });
      expect(await rig.service.compactNow(dummy)).toBe('nothing');
    }
    await rig.service.drain();
    // ③ 窗内再触发（now = T0+ε，ε = 1s << cooldownMs 600s）：锚存活 → 冷却门挡
    rig.advance(1_000);
    rig.service.handleRunSettled({ log: logA, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(rig.calls).toHaveLength(1); // 修前 2——锚被逐、冷却门放行重压
    const starts = logA.eventsOfType('compaction/start');
    expect(starts).toHaveLength(1); // 修前 2——不得出现第二条 threshold start
    expect(starts.map((e) => (e.data as { reason: string }).reason)).toEqual(['threshold']);
    const skips = logA.eventsOfType('compaction/skip');
    expect(skips).toHaveLength(1); // 修前 0——无冷却门挡即无 skip 词
    expect(skips[0]!.data).toMatchObject({ gate: 'cooldown' });
    expect((skips[0]!.data as { remainMs: number }).remainMs).toBeGreaterThan(0);
  });

  it('极端形：全体候选都在冷却窗内 → 允许超帽驻留（帽是防空闲无界账的可用性防线非硬墙——近期压缩态有界）；窗过恢复可逐', async () => {
    const rig = makeRig([], { config: { cooldownMs: 600_000 }, idleStatesCap: 4 });
    // 四会话全部真压（锚均在窗内）——帽满且逐出扫零可逐候选
    for (let i = 0; i < 4; i++) {
      expect(await rig.service.compactNow(sixTurnLog(`s-win-${i}`))).toBe('compacted');
    }
    // 第 5 会话进压缩路：无候选可逐 → 超帽驻留不拒服务（照常压缩完成）
    const logE = sixTurnLog('s-fifth');
    rig.service.handleRunSettled({ log: logE, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(logE.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    expect(rig.calls).toHaveLength(5);
    // 窗过（拨过 cooldownMs）即恢复可逐：锚持态回到可逐集（逐出扫照常收帽——不炸不拒服务）
    rig.advance(600_000);
    expect(await rig.service.compactNow(sixTurnLog('s-sixth'))).toBe('compacted');
  });
});

/* ---------------- drain 快照语义 ---------------- */

describe('drain', () => {
  it('排空此刻在飞/排队的一切（handleRunSettled 后事件可见）', async () => {
    const rig = makeRig(['x']);
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    expect(log.eventsOfType('compaction/end')).toHaveLength(0); // fire-and-forget——此刻未必完成
    await rig.service.drain();
    expect(log.eventsOfType('compaction/end')).toHaveLength(1);
  });
});

/* ---------------- U4 接管缝（session_before_compact 位制四途） ---------------- */

describe('U4 接管缝', () => {
  /** 放行形 seam（不改值不置位——值原样透传） */
  const passthrough = async (input: Parameters<NonNullable<CompactionServiceOptions['onBeforeCompact']>>[0]) => ({
    value: input,
  });

  it('放行：宿主路照常，start.summarizer 归因 host', async () => {
    const rig = makeRig(['宿主摘要'], { onBeforeCompact: passthrough });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/start')[0]!.data).toMatchObject({ summarizer: 'host' });
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'completed' });
    expect(rig.calls).toHaveLength(1); // 宿主通道被调
  });

  it('调整途（合法缩区间）：生效区间 = 调整案，素材三件宿主重算', async () => {
    const rig = makeRig(['调整后摘要'], {
      onBeforeCompact: async (input) => ({
        // 宿主原案 [4,12]（sixTurnLog 常规夹具）——缩到 [8,12]（子区间合法）
        value: { ...input, plan: { ...input.plan, start: 8 } },
        lastAdjustedBy: 'tuner',
      }),
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const surface = log.eventsOfType('compaction/surface')[0]!;
    expect(surface.surfaceOp).toMatchObject({ start: 8, end: 12 });
    // 素材重算：区间 [8,12] 内消息 seq 10,11 → 2 条（不信载荷三件）
    expect(surface.data).toMatchObject({ occludedMessages: 2 });
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'completed', occludedMessages: 2 });
  });

  it('调整途（非法越界）：fallback 记账 stage=rejected + 归因最后调整者，宿主原案续跑', async () => {
    const rig = makeRig(['原案摘要'], {
      onBeforeCompact: async (input) => ({
        value: { ...input, plan: { ...input.plan, start: 1 } }, // 越界（< 宿主原案 start 4——扩进 head 任务锚）
        lastAdjustedBy: 'bad-tuner',
      }),
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const fallback = log.eventsOfType('compaction/fallback')[0]!;
    expect(fallback.data).toMatchObject({ source: 'plugin:bad-tuner', stage: 'rejected' });
    expect(String((fallback.data as { error: string }).error)).toContain('越宿主原案界'); // 原因分档：界检
    // 宿主原案续跑
    expect(log.eventsOfType('compaction/surface')[0]!.surfaceOp).toMatchObject({ start: 4, end: 12 });
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'completed' });
  });

  it('调整途拒绝原因分档：越界取「越宿主原案界」——正门合法的越界案与对齐位空区间案各有独立锁（不被干跑补偿）', async () => {
    const run = async (adjust: { start: number; end?: number }) => {
      const rig = makeRig(['原案摘要'], {
        onBeforeCompact: async (input) => ({
          value: { ...input, plan: { ...input.plan, ...adjust } },
          lastAdjustedBy: 'tuner',
        }),
      });
      const log = sixTurnLog();
      rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
      await rig.service.drain();
      return {
        error: String((log.eventsOfType('compaction/fallback')[0]!.data as { error: string }).error),
        surface: log.eventsOfType('compaction/surface')[0]!.surfaceOp,
      };
    };
    // 越界案本身过得了正门（start = 0 是合法对齐位）——拒绝只能来自界检，不来自干跑
    expect(await run({ start: 0 })).toMatchObject({
      error: expect.stringContaining('越宿主原案界'),
      surface: { start: 4, end: 12 },
    });
    // 扩尾到 tail 窗之外（宿主原案 end 12 → 20）：同理
    const widened = await run({ start: 4, end: 20 });
    expect(widened.error).toContain('越宿主原案界');
    expect(widened.error).not.toContain('未过会话正门干跑');
    // 对齐位上的空区间（只含 turn/start，无投影消息）：干跑本身会过，拒绝来自空区间检
    const empty = await run({ start: 8, end: 8 });
    expect(empty.error).toContain('区间内无投影消息');
    expect(empty.error).not.toContain('未过会话正门干跑');
  });

  it('veto：落 start{willRetry:true} + end{vetoed} 对；无摘要无遮蔽；冷却锚不动（重触发再问）', async () => {
    const rig = makeRig([], {
      onBeforeCompact: async (input) => ({ value: { ...input, veto: { reason: '任务进行中不宜压' } } }),
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const starts = log.eventsOfType('compaction/start');
    const ends = log.eventsOfType('compaction/end');
    expect(starts).toHaveLength(1);
    expect(ends).toHaveLength(1);
    expect(starts[0]!.data).toMatchObject({ reason: 'threshold', willRetry: true });
    expect((starts[0]!.data as Record<string, unknown>)['summarizer']).toBeUndefined(); // 无生效者不落归因位
    expect(ends[0]!.data).toMatchObject({ reason: 'vetoed' });
    expect(log.eventsOfType('user/message')).toHaveLength(6); // 无摘要落账
    expect(log.eventsOfType('compaction/surface')).toHaveLength(0); // 无遮蔽
    expect(rig.calls).toHaveLength(0); // 通道零调用
    // 冷却锚未推进：再触发即再问（第二次 veto 再落一对）
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/end')).toHaveLength(2);
    expect(log.eventsOfType('compaction/end')[1]!.data).toMatchObject({ reason: 'vetoed' });
  });

  it('位间裁决：veto + takeover 同置 → veto 先检胜出（算法零调用）', async () => {
    const takeoverCalls: number[] = [];
    const rig = makeRig([], {
      onBeforeCompact: async (input) => ({
        value: {
          ...input,
          veto: { reason: '否决优先' },
          takeover: {
            summarize: async () => {
              takeoverCalls.push(1);
              return { text: '不应执行' };
            },
          },
        },
      }),
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'vetoed' });
    expect(takeoverCalls).toHaveLength(0);
    expect(rig.calls).toHaveLength(0);
  });

  it('takeover 成功：start.summarizer 归因 plugin:<id>；宿主通道零调用；输入五件齐（plan=宿主原案）', async () => {
    const inputs: unknown[] = [];
    const rig = makeRig(['不应被调'], {
      onBeforeCompact: async (input) => ({
        value: {
          ...input,
          takeover: {
            pluginId: 'smart-summarizer',
            summarize: async (fnInput) => {
              inputs.push(fnInput);
              return { text: validSummary('插件产出的摘要') };
            },
          },
        },
      }),
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(rig.calls).toHaveLength(0); // 通道零调用
    expect(log.eventsOfType('compaction/start')[0]!.data).toMatchObject({ summarizer: 'plugin:smart-summarizer' });
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'completed' });
    const received = inputs[0] as {
      sessionId: string;
      occluded: unknown[];
      previousSummary: unknown;
      maxChars: number;
      plan: { start: number; end: number };
    };
    expect(received.sessionId).toBe('s-1');
    expect(received.occluded).toHaveLength(4); // 与 plan.occluded 同源（宿主原案 [4,12] 内 4 条）
    expect(received.previousSummary).toBeUndefined(); // 首压无前次
    expect(received.maxChars).toBeGreaterThan(0); // 宿主 policy 单源同口径
    expect(received.plan).toMatchObject({ start: 4, end: 12 });
    // 摘要载体 = 插件产物
    expect(log.eventsOfType('user/message').at(-1)!.data).toMatchObject({ source: 'compaction' });
  });

  it('takeover 输入 = 管线终值 plan（先行监听者的有效调整随值链传入）', async () => {
    const received: number[] = [];
    const rig = makeRig([], {
      onBeforeCompact: async (input) => ({
        value: {
          ...input,
          plan: { ...input.plan, start: 8 }, // 先调整
          takeover: {
            pluginId: 'taker',
            summarize: async (fnInput) => {
              received.push(fnInput.plan.start, fnInput.plan.end);
              return { text: validSummary('接管摘要') };
            },
          },
        },
      }),
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(received).toEqual([8, 12]); // 接管输入携带调整后区间
  });
});

/* ---------------- U4 回落三律 + 三振熔断 ---------------- */

describe('U4 回落三律 + 三振熔断', () => {
  /** 接管失败 seam 工厂：takeover fn 行为可编程 */
  function takeoverRig(
    fn: () => Promise<{ text: string }>,
    scripts: (string | Error | Promise<void>)[] = ['回落摘要'],
  ) {
    let dispatchCount = 0;
    const rig = makeRig(scripts, {
      onBeforeCompact: async (input) => {
        dispatchCount += 1;
        return {
          value: {
            ...input,
            takeover: { pluginId: 'flaky', summarize: fn },
          },
        };
      },
    });
    return { rig, dispatches: () => dispatchCount };
  }

  it('回落律 1（抛错）：fallback{stage=throw} + 当轮回落宿主完成 + start 归因 host', async () => {
    const { rig } = takeoverRig(async () => {
      throw new Error('插件算法崩溃');
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/fallback')[0]!.data).toMatchObject({
      source: 'plugin:flaky',
      stage: 'throw',
    });
    expect(log.eventsOfType('compaction/start')[0]!.data).toMatchObject({ summarizer: 'host' }); // 回落后记 host
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'completed' }); // 回落不失败
    expect(rig.calls).toHaveLength(1); // 直达宿主（不串联）
  });

  it('回落律 1（超预算）：fallback{stage=timeout} + 回落（60s 预算参数化注入短值）', async () => {
    const calls: { prompt: string; maxChars: number; sessionId?: string }[] = [];
    const channel: SummaryChannel = {
      complete: async (req) => {
        calls.push({ ...req });
        return { text: validSummary('超时回落摘要') };
      },
    };
    const service = createCompactionService({
      channel,
      now: () => 1_000,
      config: { cooldownMs: 0 },
      algoTimeoutMs: 20,
      onBeforeCompact: async (input) => ({
        value: { ...input, takeover: { pluginId: 'slow', summarize: () => new Promise(() => {}) } }, // 永不 settle 的算法
      }),
    });
    const log = sixTurnLog();
    service.handleRunSettled({ log, usage: FIRE_USAGE });
    await service.drain();
    expect(log.eventsOfType('compaction/fallback')[0]!.data).toMatchObject({ source: 'plugin:slow', stage: 'timeout' });
    expect(calls).toHaveLength(1);
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'completed' });
    // 原 takeover promise 永挂——产物弃用不采信（回落摘要已生效）
    expect(log.eventsOfType('user/message').at(-1)!.data).toMatchObject({ source: 'compaction' });
  });

  it('回落律 1（空文本产物）：fallback{stage=rejected}（同宿主通道失败律）+ 回落', async () => {
    const { rig } = takeoverRig(async () => ({ text: '   ' }), ['空文本回落摘要']);
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/fallback')[0]!.data).toMatchObject({
      source: 'plugin:flaky',
      stage: 'rejected',
    });
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'completed' });
  });

  it('回落失败（插件败 + 宿主通道也败）：fallback 记插件败 + end failed（终局恒宿主通道失败）', async () => {
    const { rig } = takeoverRig(async () => {
      throw new Error('插件先败');
    }, [new Error('宿主通道也败')]);
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/fallback')[0]!.data).toMatchObject({ stage: 'throw' });
    expect(log.eventsOfType('compaction/start')[0]!.data).toMatchObject({ summarizer: 'host' });
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'failed' });
    expect(rig.warns.join('\n')).toContain('COMPACTION_FAILED');
  });

  it('三振：同 pluginId 连续 3 次失败——第 3 次 fallback 记 circuit:true；此后 takeover 位被忽略（不再记 fallback、走宿主）', async () => {
    const { rig, dispatches } = takeoverRig(async () => {
      throw new Error('恒败');
    }, ['回落1', '回落2', '回落3', '回落4']);
    // 三振表是服务实例级（跨会话合并计数）——四会话各触发一次
    const all: SessionLog[] = [];
    for (let i = 0; i < 4; i++) {
      const log = sixTurnLog(`s-strike-${i}`);
      all.push(log);
      rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
      await rig.service.drain();
    }
    const fbEvents = all.flatMap((log) => log.eventsOfType('compaction/fallback'));
    expect(fbEvents).toHaveLength(3); // 第 4 轮熔断忽略——不再记
    expect(fbEvents[2]!.data).toMatchObject({ circuit: true }); // 末次记三振停用标记
    expect((fbEvents[0]!.data as Record<string, unknown>)['circuit']).toBeUndefined();
    // 第 4 轮：takeover 被忽略 → 宿主直跑 + 可观测 warn；钩子本身不停派（熔断的是算法接管资格）
    expect(all[3]!.eventsOfType('compaction/start')[0]!.data).toMatchObject({ summarizer: 'host' });
    expect(rig.warns.join('\n')).toContain('COMPACTION_CIRCUIT_IGNORE');
    expect(dispatches()).toBe(4);
  });

  it('三振复位：失败 2 次后成功 1 次 → 计数清零，再失败不熔断（第 4 轮仍执行 takeover）', async () => {
    const behavior: Array<() => Promise<{ text: string }>> = [
      async () => {
        throw new Error('败1');
      },
      async () => {
        throw new Error('败2');
      },
      async () => ({ text: validSummary('成功复位') }),
      async () => {
        throw new Error('败3-重计第1次');
      },
    ];
    let idx = 0;
    const { rig } = takeoverRig(() => behavior[Math.min(idx++, behavior.length - 1)]!(), ['回落1', '回落2', '回落3']);
    const all: SessionLog[] = [];
    for (let i = 0; i < 4; i++) {
      const log = sixTurnLog(`s-reset-${i}`);
      all.push(log);
      rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
      await rig.service.drain();
    }
    // 第 3 轮成功（插件直成——通道零消费那轮）+ 第 4 轮仍执行 takeover（未熔断）
    const fbEvents = all.flatMap((log) => log.eventsOfType('compaction/fallback'));
    expect(fbEvents).toHaveLength(3); // 败1/败2/败3 各一条——无 circuit
    for (const fb of fbEvents) {
      expect((fb.data as Record<string, unknown>)['circuit']).toBeUndefined(); // 复位后重计——三振未达
    }
    expect(all[2]!.eventsOfType('compaction/start')[0]!.data).toMatchObject({ summarizer: 'plugin:flaky' });
    expect(all[3]!.eventsOfType('compaction/start')[0]!.data).toMatchObject({ summarizer: 'host' }); // 败3 回落
    expect(all[3]!.eventsOfType('compaction/fallback')).toHaveLength(1); // 第 4 轮 takeover 仍被执行（非熔断忽略）
  });
});

/* ---------------- U4 provider 槽 + 配置槽 ---------------- */

describe('U4 provider 槽 + 配置槽', () => {
  it('provider 常设注册：阈值路算法换装（start 归因 plugin:<id>、通道零调用）；溢出 路不受槽（恒宿主）', async () => {
    const providerCalls: number[] = [];
    const rig = makeRig(['溢出路摘要'], {
      getProvider: () => ({
        pluginId: 'pro',
        fn: async () => {
          providerCalls.push(1);
          return { text: validSummary('provider 摘要') };
        },
      }),
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(providerCalls).toHaveLength(1);
    expect(log.eventsOfType('compaction/start')[0]!.data).toMatchObject({ summarizer: 'plugin:pro' });
    expect(rig.calls).toHaveLength(0); // 阈值路未走宿主通道
    // 溢出 路：槽不可及（恒宿主缺省算法）
    const overflowLog = sixTurnLog('s-of');
    const outcome = await rig.service.compactForOverflow(overflowLog);
    expect(outcome).toBe('compacted');
    expect(providerCalls).toHaveLength(1); // provider 未再被调
    expect(overflowLog.eventsOfType('compaction/start')[0]!.data).toMatchObject({ summarizer: 'host' });
    expect(rig.calls).toHaveLength(1); // 宿主通道被调
  });

  it('生效序：takeover（逐次声明）> provider 槽（常设注册）> 宿主通道', async () => {
    const providerCalls: number[] = [];
    const rig = makeRig(['不应被调'], {
      getProvider: () => ({
        pluginId: 'pro',
        fn: async () => {
          providerCalls.push(1);
          return { text: validSummary('provider 摘要') };
        },
      }),
      onBeforeCompact: async (input) => ({
        value: {
          ...input,
          takeover: { pluginId: 'taker', summarize: async () => ({ text: validSummary('接管摘要') }) },
        },
      }),
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/start')[0]!.data).toMatchObject({ summarizer: 'plugin:taker' });
    expect(providerCalls).toHaveLength(0); // takeover 在场 provider 不被问
    expect(rig.calls).toHaveLength(0);
  });

  it('熔断重选（降层重选义——不连坐）：takeover 者熔断后 provider 槽顶上', async () => {
    // 先让 taker 三振（三会话——恒败 + 恒置 takeover 位）
    const providerCalls: number[] = [];
    const rig = makeRig(['回落1', '回落2', '回落3'], {
      getProvider: () => ({
        pluginId: 'pro',
        fn: async () => {
          providerCalls.push(1);
          return { text: validSummary('provider 顶上摘要') };
        },
      }),
      onBeforeCompact: async (input) => ({
        value: {
          ...input,
          takeover: {
            pluginId: 'taker',
            summarize: async () => {
              throw new Error('恒败');
            },
          },
        },
      }),
    });
    const trippedLogs: SessionLog[] = [];
    for (let i = 0; i < 3; i++) {
      const log = sixTurnLog(`s-trip-${i}`);
      trippedLogs.push(log);
      rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
      await rig.service.drain();
    }
    // 第 4 轮：taker 已熔断——takeover 忽略（warn）+ provider 顶上（A 熔断不连坐 B）
    const log4 = sixTurnLog('s-trip-4');
    rig.service.handleRunSettled({ log: log4, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log4.eventsOfType('compaction/start')[0]!.data).toMatchObject({ summarizer: 'plugin:pro' });
    expect(providerCalls).toHaveLength(1);
    expect(rig.warns.join('\n')).toContain('COMPACTION_CIRCUIT_IGNORE');
    expect(log4.eventsOfType('compaction/fallback')).toHaveLength(0); // 熔断忽略非失败回落——不记
  });

  it('配置槽晚绑定：getConfig 现取生效（判阈用当下值）', async () => {
    let ratio = 0.99; // 起初不触发（100k/200k = 0.5 < 0.99）
    const rig = makeRig(['晚绑定摘要'], {
      getConfig: () => ({ ...DEFAULT_COMPACTION_CONFIG, cooldownMs: 0, thresholdRatio: ratio }),
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.events()).toHaveLength(24); // 未触发——零事件
    ratio = 0.1; // mount 后覆盖 settle——同会话下次判阈用新值
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/end')).toHaveLength(1); // 触发并完成
    expect(log.eventsOfType('compaction/start')[0]!.data).toMatchObject({ basis: 'usage' });
  });
});

/* ---------------- obs-b 压缩判据观测（compaction/skip 五门——05 §1.1/§2.1） ---------------- */

describe('obs-b 压缩判据观测（compaction/skip 五门）', () => {
  /** skip 事件速记（修前该词不存在——eventsOfType 恒空，红例由此成立） */
  const skipsOf = (log: SessionLog) => log.eventsOfType('compaction/skip');

  it('below 不落：未达阈值零 skip（判据素材可后算——不为 below 防 durable 膨胀落账）', async () => {
    const rig = makeRig();
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: { input: 1_000, contextWindow: 200_000 } });
    await rig.service.drain();
    expect(skipsOf(log)).toHaveLength(0);
  });

  it('判序锁：below 时通道缺席也不落不警（阈值评估先行——fire 而被门挡才落）', async () => {
    const warns: string[] = [];
    const service = createCompactionService({ warn: (m) => warns.push(m) });
    const log = sixTurnLog();
    service.handleRunSettled({ log, usage: { input: 1_000, contextWindow: 200_000 } });
    await service.drain();
    expect(skipsOf(log)).toHaveLength(0);
    expect(warns).toHaveLength(0); // 修前：通道检查先于判阈——below 也 warn（红）
  });

  it('pending 门：进行中/已排队期重复 fire 落 skip（gate=pending）+ basis 快照五件', async () => {
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => (release = resolve));
    const rig = makeRig([barrier, '后续真摘要']);
    const log = sixTurnLog();
    const usage = { ...FIRE_USAGE, cacheRead: 7_000 };
    rig.service.handleRunSettled({ log, usage }); // 排队 → 执行 → 阻在屏障
    rig.service.handleRunSettled({ log, usage }); // pending → skip（同步段落账）
    release();
    await rig.service.drain();
    const skips = skipsOf(log);
    expect(skips).toHaveLength(1);
    expect(skips[0]!.data).toMatchObject({
      gate: 'pending',
      basis: 'usage',
      estTokens: 107_000, // 在窗四桶全和 = input 100K + cacheRead 7K（05 §2.1 阈值段 2026-12-05 批注【批 A·①】）
      effectiveWindow: 200_000,
      cacheRead: 7_000, // fire 判据快照随真值笔透传（与 start 同律——全和中的缓存占比）
    });
    expect(log.eventsOfType('compaction/end')).toHaveLength(1); // 首触发真收场
  });

  it('cooldown 门：冷却窗内 fire 落 skip（gate=cooldown + remainMs 窗余 + basis）；窗过放行', async () => {
    const rig = makeRig(['首压', '窗后重压'], { config: { cooldownMs: 600_000 } });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE }); // 真压一次（冷却锚 = now）
    await rig.service.drain();
    // 追加新轮（冷却挡重触发与内容无关——保持会话有新素材的真实形）
    for (let i = 7; i <= 9; i++) {
      log.append('turn/start', {});
      log.append('user/message', { content: `续 ${i}`, source: 'user' });
      log.append('assistant/message', { content: [{ type: 'text', text: `答 ${i}` }] });
      log.append('turn/end', { reason: 'completed' });
    }
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE }); // 窗内 → skip
    await rig.service.drain();
    const skips = skipsOf(log);
    expect(skips).toHaveLength(1);
    expect(skips[0]!.data).toMatchObject({ gate: 'cooldown', basis: 'usage' });
    const remain = (skips[0]!.data as { remainMs: number }).remainMs;
    expect(remain).toBeGreaterThan(0);
    expect(remain).toBeLessThanOrEqual(600_000);
    expect(rig.calls).toHaveLength(1); // 通道不被再调
    rig.advance(600_000); // 拨过冷却窗 → 放行真压
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(rig.calls).toHaveLength(2);
    expect(skipsOf(log)).toHaveLength(1); // 放行不新增 skip
  });

  it('cooldown 门单采样律（2026-09-13 复盘发现 ⑰）：判据与窗余同账——逐采样推进的挂钟下窗余不为负', async () => {
    // 修前病灶：门③判据与 remainMs 各取一次 now()（注释自称「单一采样点」
    // 与实况矛盾）——挂钟每次采样推进 500ms 的构造下，判据说「窗内」
    // （500 < 600 即挡）而余值按第二采样算出负数（600 - 1000 = -400），
    // 回执窗余与判据不同账。单采样后：恒 600 - 500 = 100
    let clock = 0;
    const rig = makeRig(['首压'], {
      now: () => (clock += 500), // 单调但逐采样推进——双采样即跨一步
      config: { cooldownMs: 600 },
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE }); // 真压一次（冷却锚 = 500）
    await rig.service.drain();
    for (let i = 7; i <= 9; i++) {
      log.append('turn/start', {});
      log.append('user/message', { content: `续 ${i}`, source: 'user' });
      log.append('assistant/message', { content: [{ type: 'text', text: `答 ${i}` }] });
      log.append('turn/end', { reason: 'completed' });
    }
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE }); // 判据采样 = 1000 → 500 < 600 挡
    await rig.service.drain();
    const skips = skipsOf(log);
    expect(skips).toHaveLength(1);
    expect(skips[0]!.data).toMatchObject({ gate: 'cooldown' });
    const remain = (skips[0]!.data as { remainMs: number }).remainMs;
    expect(remain).toBeGreaterThan(0); // 修前 = -400 红；修后 = 100
    expect(remain).toBeLessThanOrEqual(600);
  });

  it('no-channel 门：通道缺席且 fire 首触落一条 skip（后续静默）——与 warn-once 同锚', async () => {
    const warns: string[] = [];
    const service = createCompactionService({ warn: (m) => warns.push(m) });
    const log = sixTurnLog();
    service.handleRunSettled({ log, usage: FIRE_USAGE });
    service.handleRunSettled({ log, usage: FIRE_USAGE });
    await service.drain();
    const skips = skipsOf(log);
    expect(skips).toHaveLength(1); // 首触落一条、次触静默（装配级永久门不刷屏）
    expect(skips[0]!.data).toMatchObject({ gate: 'no-channel', basis: 'usage' });
    expect(warns).toHaveLength(1);
    expect(warns[0]).toContain('COMPACTION_NO_CHANNEL');
  });

  it('no-segment 门：fire 但区间规划无合法段落 skip（gate=no-segment）——不动冷却锚、通道零调用', async () => {
    const rig = makeRig(['不应消费']);
    const log = new SessionLog({ sessionId: 's-thin' });
    log.append('turn/start', {});
    log.append('user/message', { content: '单轮薄会话', source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: '薄答' }] });
    log.append('turn/end', { reason: 'completed' });
    // usage 主判 fire（100k/200k）；投影仅 2 条——head 首 turn + tail 6 全兜 → 可遮区间空
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const skips = skipsOf(log);
    expect(skips).toHaveLength(1);
    expect(skips[0]!.data).toMatchObject({ gate: 'no-segment', basis: 'usage' });
    expect(rig.calls).toHaveLength(0);
    expect(log.eventsOfType('compaction/start')).toHaveLength(0);
  });

  it('retracted 门：排队锁内复评已不 fire 落 skip（gate=retracted——幻影触发可查）；不动冷却锚', async () => {
    let ratio = 0.4; // 入队时 fire（0.5 ≥ 0.4）
    const rig = makeRig(['不应消费'], {
      getConfig: () => ({ ...DEFAULT_COMPACTION_CONFIG, cooldownMs: 0, thresholdRatio: ratio }),
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    ratio = 0.99; // 排队期间阈值翻高——锁内复评（0.5 < 0.99）已不 fire
    await rig.service.drain();
    const skips = skipsOf(log);
    expect(skips).toHaveLength(1);
    expect(skips[0]!.data).toMatchObject({ gate: 'retracted', basis: 'usage', estTokens: 100_000 });
    expect(rig.calls).toHaveLength(0);
    expect(log.eventsOfType('compaction/start')).toHaveLength(0);
    // 不动冷却锚：阈值复原后同会话立即可再触发（retracted 非完成）
    ratio = 0.4;
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/end')).toHaveLength(1); // 复原即真压
  });
});

/* ---------------- 行为纪律三条（A2 产物防线 / A3 素材降级 / A4 溢出兜底实证） ---------------- */

describe('行为纪律三条（05 §2.1 吸收批——产物收益防线 + 素材侧降级）', () => {
  /** 六轮中 turn2 带巨工具结果（50k 字符）——投影 13 条，遮蔽区间内含巨 output */
  function bulkyLog(sessionId = 's-1'): SessionLog {
    const log = new SessionLog({ sessionId });
    for (let i = 1; i <= 6; i++) {
      log.append('turn/start', {});
      log.append('user/message', { content: `任务指令 ${i}`, source: 'user' });
      log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${i}` }] });
      if (i === 2) {
        log.append('tool/call', { toolCallId: 'tc-big', name: 'read_file', arguments: { path: '/tmp/big.txt' } });
        log.append('tool/result', { toolCallId: 'tc-big', content: 'B'.repeat(50_000) + '尾部哨兵串' });
      }
      log.append('turn/end', { reason: 'completed' });
    }
    return log;
  }

  it('A4 实证：素材超预算先降级再进 prompt——巨结果被截、warn 落降级档、照常 completed（重度溢出时自救调用不再自身溢出）', async () => {
    // 批 D·④：预算键 = token 制新字段 materialBudgetTokens（全量 ≈ 1.28 万 token > 6_000 → 工具结果截断级）
    const rig = makeRig(['压缩完成摘要'], { config: { materialBudgetTokens: 6_000 } });
    const log = bulkyLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(rig.calls).toHaveLength(1);
    // 修前红锚：原实现素材全量透传（prompt ≈ 50k+ 含尾部哨兵）
    expect(rig.calls[0]!.prompt).not.toContain('尾部哨兵串');
    expect(rig.calls[0]!.prompt.length).toBeLessThan(20_000);
    expect(rig.calls[0]!.prompt).toContain('工具结果超上限截断');
    // 降级档位走 warn 可观测面（不立 durable 位——触发低频审计价值低）；stage 字段 =
    // policy.MaterialStage 档位词
    const degraded = rig.warns.find((line) => line.includes('COMPACTION_MATERIAL_DEGRADED'));
    expect(degraded).toBeDefined();
    expect(degraded).toContain('stage=results-capped');
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
  });

  it('批 D·④ 配置槽别名（读法乙）：装配覆盖 config 只设退役字段 materialBudgetChars → 原数值读作 token 预算 + warn 恰一次（修前红：字段不存在于新制、零别名告警）', async () => {
    const rig = makeRig(['别名摘要'], { config: { materialBudgetChars: 6_000 } });
    const log = bulkyLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const aliasWarns = rig.warns.filter((line) => line.includes('COMPACTION_CONFIG_ALIAS'));
    expect(aliasWarns).toHaveLength(1);
    expect(aliasWarns[0]).toContain('materialBudgetChars');
    expect(aliasWarns[0]).toContain('materialBudgetTokens');
    // 同数值 6_000 按 token 读：全量 ≈ 1.28 万 token 超预算 → 截断级生效（别名读法与直接设新字段等效）
    expect(rig.calls[0]!.prompt).toContain('工具结果超上限截断');
    expect(rig.warns.find((line) => line.includes('COMPACTION_MATERIAL_DEGRADED'))).toContain('stage=results-capped');
    // 二次压缩不重复告警（进程内一次——warnedNoChannel 同形）
    const log2 = bulkyLog('s-alias-2');
    rig.service.handleRunSettled({ log: log2, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(rig.warns.filter((line) => line.includes('COMPACTION_CONFIG_ALIAS'))).toHaveLength(1);
  });

  it('批 D·④ 配置槽别名与 getConfig seam 分账：seam 在场时 options.config 不参与取值——别名既不生效也不告警', () => {
    const warns: string[] = [];
    const seamConfig = { ...DEFAULT_COMPACTION_CONFIG, materialBudgetTokens: 9_000 };
    const service = createCompactionService({
      channel: makeChannel().channel,
      warn: (m) => warns.push(m),
      config: { materialBudgetChars: 6_000 }, // 与 seam 并设——直装形专用位，seam 在场即闲置
      getConfig: () => seamConfig,
    });
    expect(service).toBeDefined();
    expect(warns.filter((line) => line.includes('COMPACTION_CONFIG_ALIAS'))).toEqual([]);
  });

  it('批 D·④ 降级序新级可观测：纯文本长会话素材超预算 → warn stage=texts-capped（修前两级皆不命中——stage=exhausted 照发）', async () => {
    /** 纯文本长会话：无工具结果，turn2 两条超帽长文本（汉字 6k 字 / 块） */
    const log = new SessionLog({ sessionId: 's-text' });
    for (let i = 1; i <= 6; i++) {
      log.append('turn/start', {});
      log.append('user/message', {
        content: i === 2 ? '问'.repeat(6_000) : `任务指令 ${i}`,
        source: 'user',
      });
      log.append('assistant/message', {
        content: [{ type: 'text', text: i === 2 ? '答'.repeat(6_000) : `回答 ${i}` }],
      });
      log.append('turn/end', { reason: 'completed' });
    }
    // 遮蔽区间（首 6 条投影消息）含 turn2 两条长文本：折算 ≈ 7.3k token > 预算 5_200 → 级②截断后 ≈ 4.9k 达标
    const rig = makeRig(['长文本摘要'], { config: { materialBudgetTokens: 5_200 } });
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    const degraded = rig.warns.find((line) => line.includes('COMPACTION_MATERIAL_DEGRADED'));
    expect(degraded).toContain('stage=texts-capped');
    expect(rig.calls[0]!.prompt).toContain('长文本超上限截断：原 6000 字符，保留前 4000');
    expect(rig.calls[0]!.prompt).not.toContain('问'.repeat(4_001)); // 尾部已截——修前红锚（全量透传）
  });

  it('素材侧 image-ref 降级先于折算与降级（调用位锁——码面冷读甲路 S6）：遮蔽区间内的图片引用块在 prompt 里是「[图片]」占位、不携引用串', async () => {
    const log = new SessionLog({ sessionId: 's-image-ref' });
    for (let i = 1; i <= 6; i++) {
      log.append('turn/start', {});
      log.append('user/message', {
        // turn2 落在遮蔽区间（首 6 条投影消息）——携一个图片引用块
        content:
          i === 2
            ? [
                { type: 'text', text: '看图' },
                { type: 'image-ref', ref: `sha256:${'b'.repeat(64)}`, mimeType: 'image/png', bytes: 12 },
              ]
            : `任务指令 ${i}`,
        source: 'user',
      });
      log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${i}` }] });
      log.append('turn/end', { reason: 'completed' });
    }
    const rig = makeRig(['图片摘要']);
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(rig.calls).toHaveLength(1);
    expect(rig.calls[0]!.prompt).toContain('[图片]');
    expect(rig.calls[0]!.prompt).not.toContain(`sha256:${'b'.repeat(64)}`); // 变异「runHost 跳过 degradeImageRefsForMaterial」→ 引用串在场即红
  });

  it('显式 undefined 值的配置键视同未设（Partial 语义）：装配覆盖 config 携 materialBudgetTokens: undefined → 缺省预算生效、预算内素材零降级（修前红：undefined 落席 → 预算位失值 → 素材恒判超预算、落 stage=exhausted 告警）', async () => {
    const rig = makeRig(['缺省预算摘要'], {
      config: { materialBudgetTokens: undefined } as unknown as NonNullable<CompactionServiceOptions['config']>,
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(rig.calls).toHaveLength(1);
    expect(rig.warns.filter((line) => line.includes('COMPACTION_MATERIAL_DEGRADED'))).toEqual([]);
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
  });

  it('A2 宿主路：产物超预算两倍按通道失败拒收——end-failed（防「遮五千换一万二」负收益压缩落账）', async () => {
    // sixTurnLog 区间 ≈ 1k 字符 → maxChars = min 帽 2000 → 两倍线 4000；含五段标题但 5000+ 字符超线（独立于模板拒）
    const rig = makeRig([`${validSummary('超预算产物')}${'z'.repeat(4_500)}`]);
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    // 修前红锚：原实现超长产物照常落账 completed（压缩越压越长）
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'failed' });
    expect(rig.warns.join('\n')).toContain('超预算两倍');
    // 拒收即闭段：无 surface 遮蔽落账（原文保留——回落三律第 2 律）
    expect(log.eventsOfType('compaction/surface')).toHaveLength(0);
  });

  it('A2 插件路：产物超线 fallback stage=rejected 计三振、回落宿主完成（全算法路执法）', async () => {
    const rig = makeRig(['回落宿主摘要'], {
      getProvider: () => ({
        pluginId: 'p-x',
        fn: async () => ({ text: 'y'.repeat(5_000) }), // 超两倍线（2000 × 2）
      }),
    });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    // 修前红锚：原实现无产物长度检查——超长产物照常采信 summarizer=plugin:p-x
    const fallback = log.eventsOfType('compaction/fallback').at(-1)!;
    expect(fallback.data).toMatchObject({ source: 'plugin:p-x', stage: 'rejected' });
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    expect(log.eventsOfType('compaction/start').at(-1)!.data).toMatchObject({ summarizer: 'host' }); // 回落直达宿主
  });
});

/* ---------------- 批 D·④b 溢出兜底路降级序终级④（05 §2.1「摘要参数」行尾 2026-12-05 批注——上下文自动压缩修复） ---------------- */

describe('批 D·④b 溢出兜底路终级④接线：reason 穿线与降级 warn 可观测面', () => {
  /** 素材 token 量尺（policy.test 同式——逐消息 pretty JSON 双道计数折算之和；预算取值由此推导） */
  function materialTokensOf(messages: readonly unknown[]): number {
    let han = 0;
    let other = 0;
    for (const message of messages) {
      const counts = splitCharCounts(JSON.stringify(message, null, 2));
      han += counts.han;
      other += counts.other;
    }
    return estimateTokensOf({ han, other });
  }
  /**
   * 遮蔽区间素材（三路同一规划器 planSegment——溢出路 / 手动路定案形；无合法段 = 夹具自证失败）。
   * `unionBudgetTokens` 在场 = 阈值路 / 手动路的预算案（压缩批 E 并集预算——一块并集估算 ≤
   * UNION_BUDGET_RATIO × 生效窗口、将超预算的区间在 turn 边界切分）；溢出路不设预算。
   */
  function occludedOf(log: SessionLog, unionBudgetTokens?: number): readonly ProjectedMessage[] {
    const plan = planSegment({
      events: log.events(),
      messages: log.projection(),
      tailKeep: DEFAULT_COMPACTION_CONFIG.tailKeep,
      ...(unionBudgetTokens !== undefined ? { unionBudgetTokens } : {}),
    });
    if (plan === null) throw new Error('夹具自证失败：无可遮蔽区间');
    return plan.occluded;
  }
  /** 消息文本拼接（user string 形 / 块数组 text 块；toolResult 无 content 位——返空串） */
  function textOf(m: ProjectedMessage): string {
    if (m.type === 'toolResult') return '';
    return typeof m.content === 'string'
      ? m.content
      : m.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
  }
  /** 降级 warn 行（恰一条——单次压缩） */
  function degradedOf(rig: ReturnType<typeof makeRig>): string {
    const lines = rig.warns.filter((line) => line.includes('COMPACTION_MATERIAL_DEGRADED'));
    expect(lines).toHaveLength(1);
    return lines[0]!;
  }
  /** 纯文本短会话夹具（落码批实测形：user 800 / assistant 1_200 汉字 × pairs 对——每条 ≤ 单条帽、无工具结果） */
  function plainTextLog(pairs: number, sessionId: string): SessionLog {
    const log = new SessionLog({ sessionId });
    const userText = '问'.repeat(800);
    const assistantText = '答'.repeat(1_200);
    for (let i = 1; i <= pairs; i++) {
      log.append('turn/start', {});
      log.append('user/message', { content: `${userText}（第 ${i} 问）`, source: 'user' });
      log.append('assistant/message', { content: [{ type: 'text', text: `${assistantText}（第 ${i} 答）` }] });
      log.append('turn/end', { reason: 'completed' });
    }
    return log;
  }
  /** write_file 入参串 / 审计位（与 wiring 落账形同：arguments 回写原始串、meta = details） */
  const writeArguments = (k: number, argChars: number): string =>
    JSON.stringify({ path: `/tmp/f${k}.txt`, content: 'x'.repeat(argChars) });
  const writeMeta = (k: number, argChars: number): Record<string, unknown> => ({
    path: `/tmp/f${k}.txt`,
    bytes: argChars,
    sha: `sha256:${String(k).padStart(64, '0')}`,
  });
  /** toolCall 入参大头夹具（经真 SessionLog 落账——toolResult 自动带入参副本 arguments + 审计位 meta） */
  function writeCallLog(calls: number, argChars: number, sessionId: string): SessionLog {
    const log = new SessionLog({ sessionId });
    for (let k = 1; k <= calls; k++) {
      log.append('turn/start', {});
      log.append('user/message', { content: `写入第 ${k} 份文件`, source: 'user' });
      log.append('assistant/message', { content: [{ type: 'text', text: `好的，写入第 ${k} 份` }] });
      log.append('tool/call', { toolCallId: `tc-${k}`, name: 'write_file', arguments: writeArguments(k, argChars) });
      log.append('tool/result', { toolCallId: `tc-${k}`, content: '写入完成', meta: writeMeta(k, argChars) });
      log.append('turn/end', { reason: 'completed' });
    }
    return log;
  }
  /** (i) 剥后 toolResult 骨架（测试侧模型——六键白名单，output 原样保留） */
  const skeletonOf = (m: Extract<ProjectedMessage, { type: 'toolResult' }>) => ({
    type: 'toolResult' as const,
    seq: m.seq,
    toolCallId: m.toolCallId,
    toolName: m.toolName,
    output: m.output,
    isError: m.isError,
  });
  /** 「仅施 (i) 即入、三级耗尽仍超」的带内预算（量尺推导——t3 = 三级耗尽形的量、tStrip = 仅施 (i) 后的量） */
  function stripOnlyBudget(occluded: readonly ProjectedMessage[]): { budget: number; t3: number; tStrip: number } {
    const threeLevel = prepareTranscript(occluded, 10).messages; // 两参旧形 = 现行三级耗尽形（output 已是级③占位）
    const t3 = materialTokensOf(threeLevel);
    const tStrip = materialTokensOf(
      occluded.map((m, i) =>
        m.type === 'toolResult' ? skeletonOf(threeLevel[i] as Extract<ProjectedMessage, { type: 'toolResult' }>) : m,
      ),
    );
    return { budget: t3 - Math.floor((t3 - tStrip) / 10), t3, tStrip };
  }
  /** prompt 内「/tmp/fK.txt」出现次数——入参副本在场数（assistant 侧 + toolResult 侧副本 + 审计位 path 各一） */
  const pathCount = (prompt: string, k: number): number => prompt.split(`/tmp/f${k}.txt`).length - 1;

  it('真栈一例（溢出 → 自救续入 completed）：纯文本短消息会话三级耗尽形 → 溢出路折叠旧的非工具结果消息入预算——warn stage=old-texts-collapsed reason=overflow、prompt 携占位且首条非载体 user 与未折尾部原样', async () => {
    const rig = makeRig(['溢出自救摘要']); // 缺省配置（预算 = materialBudgetTokens 缺省值）
    const log = plainTextLog(106, 's-overflow');
    const occluded = occludedOf(log);
    // 夹具自证：素材（遮蔽区间）整段超缺省预算、无工具结果、每条 ≤ 单条帽——三级耗尽形
    expect(occluded.length).toBeGreaterThan(100);
    expect(occluded.some((m) => m.type === 'toolResult')).toBe(false);
    expect(occluded.every((m) => textOf(m).length <= 4_000)).toBe(true);
    expect(materialTokensOf(occluded)).toBeGreaterThan(DEFAULT_COMPACTION_CONFIG.materialBudgetTokens);
    expect(await rig.service.compactForOverflow(log)).toBe('compacted');
    expect(log.eventsOfType('compaction/start').at(-1)!.data).toMatchObject({ reason: 'overflow' });
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    // 修前红锚：三级耗尽 exhausted 零缩量——warn 报 stage=exhausted、prompt 全量透传
    const degraded = degradedOf(rig);
    expect(degraded).toContain('stage=old-texts-collapsed');
    expect(degraded).toContain('reason=overflow');
    const prompt = rig.calls[0]!.prompt;
    expect(prompt).toContain('旧消息折叠占位：user，原 ');
    expect(prompt).toContain('旧消息折叠占位：assistant，原 ');
    // 先旧后新 + 入预算即停：素材首条非载体 user（受保护）与素材末条（未折尾部）原样在场；最旧可折消息已折
    expect(prompt).toContain(textOf(occluded[0]!));
    expect(prompt).toContain(textOf(occluded.at(-1)!));
    expect(occluded[1]!.type).toBe('assistant');
    expect(prompt).not.toContain(textOf(occluded[1]!));
  });

  it('三路对照（同一入参大头素材、同一预算——预算按阈值 / 手动路的预算案校准）：溢出路不设并集预算 stage=results-stripped reason=overflow（toolResult 侧入参副本 / 审计位不进 prompt）；阈值路 / 手动路 stage=exhausted reason=threshold / reason=manual（级④〔含 (i)〕不触发——副本仍在场）；阈值 / 手动路的入案素材经并集预算在 turn 边界切分（并集 ≤ U = 0.6 × 生效窗口）、溢出路一块覆盖全部可压消息（压缩批 E——改读缘由：原夹具预算按未裁案素材校准，并集预算把阈值 / 手动路素材裁小后落回预算内、不再降级；改按预算案校准——三路仍吃同一预算值）', async () => {
    const windowTokens = FIRE_USAGE.contextWindow; // 阈值路供笔携窗 = 生效窗口（装配缝缺席——手动 / 溢出路回落配置槽同值）
    const unionBudget = Math.floor(windowTokens * UNION_BUDGET_RATIO);
    const probe = writeCallLog(12, 40_000, 's-probe');
    const { budget, t3, tStrip } = stripOnlyBudget(occludedOf(probe, unionBudget));
    // 夹具自证：预算案（并集预算裁案后）三级耗尽仍超、仅施 (i) 即入
    expect(t3).toBeGreaterThan(budget);
    expect(tStrip).toBeLessThanOrEqual(budget);
    // 无预算案的并集更大——并集预算确实在 turn 边界切分（压缩批 E）
    const unbudgeted = planSegment({
      events: probe.events(),
      messages: probe.projection(),
      tailKeep: DEFAULT_COMPACTION_CONFIG.tailKeep,
    })!;
    const budgeted = planSegment({
      events: probe.events(),
      messages: probe.projection(),
      tailKeep: DEFAULT_COMPACTION_CONFIG.tailKeep,
      unionBudgetTokens: unionBudget,
    })!;
    expect(budgeted.occluded.length).toBeLessThan(unbudgeted.occluded.length);
    expect(budgeted.ranges.at(-1)!.end).toBeLessThan(unbudgeted.ranges.at(-1)!.end);

    // 溢出路：(i) 单独达标
    const overflowLog = writeCallLog(12, 40_000, 's-route-overflow');
    const rigOverflow = makeRig(['溢出路摘要'], { config: { materialBudgetTokens: budget } });
    expect(await rigOverflow.service.compactForOverflow(overflowLog)).toBe('compacted');
    expect(overflowLog.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    const warnOverflow = degradedOf(rigOverflow);
    expect(warnOverflow).toContain('stage=results-stripped');
    expect(warnOverflow).toContain('reason=overflow');
    const promptOverflow = rigOverflow.calls[0]!.prompt;
    const occluded = occludedOf(probe); // 溢出路无并集预算——入案素材 = 未裁案（夹具读未落账的探针日志）
    const callIds = occluded.flatMap((m) => (m.type === 'toolResult' ? [Number(m.toolCallId.slice(3))] : []));
    expect(callIds.length).toBeGreaterThan(4); // 素材含多轮调用（head / tail 切除后）
    for (const callId of callIds) expect(pathCount(promptOverflow, callId)).toBe(1); // toolResult 侧副本已剥
    expect(promptOverflow).not.toContain('sha256:'); // 审计位已剥
    expect(promptOverflow).not.toContain('旧消息折叠占位'); // 零条消息被折

    // 阈值路：入案素材 = 预算案（并集 ≤ U）；级④〔含 (i)〕不触发——exhausted 照发三级处置后的素材
    const thresholdLog = writeCallLog(12, 40_000, 's-route-threshold');
    const rigThreshold = makeRig(['阈值路摘要'], { config: { materialBudgetTokens: budget } });
    rigThreshold.service.handleRunSettled({ log: thresholdLog, usage: FIRE_USAGE });
    await rigThreshold.service.drain();
    expect(thresholdLog.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    const warnThreshold = degradedOf(rigThreshold);
    expect(warnThreshold).toContain('stage=exhausted');
    expect(warnThreshold).toContain('reason=threshold');
    const promptThreshold = rigThreshold.calls[0]!.prompt;
    const budgetedCallIds = budgeted.occluded.flatMap((m) =>
      m.type === 'toolResult' ? [Number(m.toolCallId.slice(3))] : [],
    );
    expect(budgetedCallIds.length).toBeGreaterThan(4);
    for (const callId of budgetedCallIds) expect(pathCount(promptThreshold, callId)).toBe(3); // 副本仍在场
    expect(promptThreshold).toContain('sha256:');

    // 手动路：同阈值路形
    const manualLog = writeCallLog(12, 40_000, 's-route-manual');
    const rigManual = makeRig(['手动摘要'], { config: { materialBudgetTokens: budget } });
    expect(await rigManual.service.compactNow(manualLog)).toBe('compacted');
    expect(manualLog.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    expect(manualLog.eventsOfType('compaction/start').at(-1)!.data).toMatchObject({ reason: 'manual' });
    const warnManual = degradedOf(rigManual);
    expect(warnManual).toContain('stage=exhausted');
    expect(warnManual).toContain('reason=manual');
    const promptManual = rigManual.calls[0]!.prompt;
    for (const callId of budgetedCallIds) expect(pathCount(promptManual, callId)).toBe(3);
    expect(promptManual).toContain('sha256:');
  });

  it('插件回落位穿 reason：provider 抛错回落宿主——降级 warn reason=threshold（回落位 runHost 同一穿线）；warn 文案「按序」列四级并注明级④只属溢出兜底路', async () => {
    const log = plainTextLog(106, 's-fallback');
    expect(materialTokensOf(occludedOf(log))).toBeGreaterThan(DEFAULT_COMPACTION_CONFIG.materialBudgetTokens);
    const rig = makeRig(['回落宿主摘要'], {
      getProvider: () => ({
        pluginId: 'p-x',
        fn: async () => {
          throw new Error('插件摘要抛错');
        },
      }),
    });
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/fallback').at(-1)!.data).toMatchObject({ source: 'plugin:p-x' });
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    const degraded = degradedOf(rig);
    expect(degraded).toContain('stage=exhausted');
    expect(degraded).toContain('reason=threshold');
    expect(rig.calls[0]!.prompt).not.toContain('旧消息折叠占位');
    // 文案（诊断道——warn 行自足）：reason= 字段紧随 stage=、值域取 compaction/start{reason} 英文值；「按序」列四级；级④只属溢出兜底路
    expect(degraded).toMatch(/\[COMPACTION_MATERIAL_DEGRADED\] s-fallback: stage=exhausted reason=threshold（/);
    for (const word of [
      '按序四级',
      '工具结果截断保头',
      '长文本消息截断保头',
      '旧结果折叠',
      '旧消息折叠',
      '只属溢出兜底路',
    ]) {
      expect(degraded).toContain(word);
    }
  });
});

/* ---------------- 压缩批 E：生效窗口装配缝 / 并集预算接线 / 降级序判据预算随窗 / 溢出路无预算 / 接管缝调整收窄外缘 ---------------- */

/** 真驱动形问答回合（user 先落；收尾桥接计量笔——零投影）；体量 = 汉字数 */
function ledgerQaTurn(log: SessionLog, label: string, userHan = 800, assistantHan = 1_200): void {
  log.append('user/message', { content: `任务 ${label}。${'问'.repeat(userHan)}`, source: 'user' });
  log.append('turn/start', {});
  log.append('assistant/message', {
    content: [{ type: 'text', text: `回答 ${label}。${'答'.repeat(assistantHan)}` }],
    stopReason: 'stop',
  });
  log.append('turn/end', { reason: 'completed' });
  log.append('llm/usage', {
    callId: `usage:${log.events().length}`,
    model: 'seed/m1',
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    priority: 'foreground',
  });
}

/** 真驱动形工具回合：每条工具结果 resultHan 汉字（级①可截——超 4000 字符） */
function ledgerToolTurn(log: SessionLog, label: string, resultHan: number, calls = 1): void {
  log.append('user/message', { content: `任务 ${label}`, source: 'user' });
  log.append('turn/start', {});
  log.append('assistant/message', { content: [{ type: 'text', text: `先查 ${label}` }], stopReason: 'toolUse' });
  for (let k = 1; k <= calls; k++) {
    log.append('tool/call', {
      toolCallId: `call-${label}-${k}`,
      name: 'read',
      arguments: JSON.stringify({ path: `/tmp/f-${label}-${k}.ts` }),
    });
  }
  for (let k = 1; k <= calls; k++) {
    log.append('tool/result', {
      toolCallId: `call-${label}-${k}`,
      content: `结果 ${label}-${k}。${'果'.repeat(resultHan)}`,
    });
  }
  log.append('assistant/message', { content: [{ type: 'text', text: `收尾答 ${label}` }], stopReason: 'stop' });
  log.append('turn/end', { reason: 'completed' });
  log.append('llm/usage', {
    callId: `usage:${log.events().length}`,
    model: 'seed/m1',
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    priority: 'foreground',
  });
}

/** 失败尾 + retry 载体（driver occludeFailedTail 同形）；返回蒙布起止与载体 seq */
function failedTail(log: SessionLog, withUser = true): { maskStart: number; maskEnd: number; carrier: number } {
  if (withUser) log.append('user/message', { content: '将失败的指令', source: 'user' });
  log.append('turn/start', {});
  log.append('request/header', { config: { model: 'seed/m1' } });
  const corpse = log.append('assistant/message', {
    content: [],
    stopReason: 'error',
    errorMessage: 'prompt is too long',
  });
  log.append('turn/end', { reason: 'error' });
  log.append('llm/usage', {
    callId: `u:${log.events().length}`,
    model: 'seed/m1',
    usage: { input: 0, output: 0 },
    priority: 'foreground',
  });
  const maskEnd = log.events().length - 1;
  const seqs: number[] = [];
  for (let seq = corpse.seq; seq <= maskEnd; seq++) seqs.push(seq);
  const carrier = log.appendWithSurfaceOp(
    'llm/retry',
    { attempt: 1, maxAttempts: 5, delayMs: 0, phase: 'scheduled', reason: 'overflow' },
    { op: 'replace', start: corpse.seq, end: maskEnd },
    seqs,
  ).seq;
  return { maskStart: corpse.seq, maskEnd, carrier };
}

/** 经正门写入一个完整压缩块（在飞期落账形 / 手动夹具——start + 载体 + 遮蔽指令 + 闭段事件）；返回载体 seq */
function blockVia(log: SessionLog, covered: { start: number; end: number }): number {
  log.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' });
  const carrier = log.append('user/message', { content: `${SUMMARY_PREFIX} 手放块摘要`, source: 'compaction' }).seq;
  const seqs: number[] = [];
  for (let seq = covered.start; seq <= covered.end; seq++) seqs.push(seq);
  log.appendWithSurfaceOp('compaction/surface', { summarySeq: carrier }, { op: 'replace', ...covered }, [
    ...seqs,
    carrier,
  ]);
  log.append('compaction/end', { reason: 'completed' });
  return carrier;
}

/** 续入轮（turn/start 无 user/message） */
function resumedTurn(log: SessionLog, label: string): void {
  log.append('turn/start', {});
  log.append('request/header', { config: { model: 'seed/m1' } });
  log.append('assistant/message', { content: [{ type: 'text', text: `续入答 ${label}` }], stopReason: 'stop' });
  log.append('turn/end', { reason: 'completed' });
  log.append('llm/usage', {
    callId: `u:${log.events().length}`,
    model: 'seed/m1',
    usage: { input: 0, output: 0 },
    priority: 'foreground',
  });
}

/** 素材 token 量尺（policy.test 同式——逐消息 pretty JSON 双道计数折算之和；prepareTranscript 的预算尺） */
function materialTokensPretty(messages: readonly unknown[]): number {
  let han = 0;
  let other = 0;
  for (const message of messages) {
    const counts = splitCharCounts(JSON.stringify(message, null, 2));
    han += counts.han;
    other += counts.other;
  }
  return estimateTokensOf({ han, other });
}

/** 问答回合长日志（每轮 ≈ 1,200 token——体量参数可调） */
function eQaLog(sessionId: string, turns: number, userHan = 800, assistantHan = 1_200): SessionLog {
  const log = new SessionLog({ sessionId });
  for (let n = 1; n <= turns; n++) ledgerQaTurn(log, `t${n}`, userHan, assistantHan);
  return log;
}

/** 并集估算 token（与判阈兜底同尺：逐消息紧凑 JSON 双道计数求和后折算一次） */
function unionTokensOf(messages: readonly ProjectedMessage[]): number {
  let han = 0;
  let other = 0;
  for (const message of messages) {
    const counts = splitCharCounts(JSON.stringify(message));
    han += counts.han;
    other += counts.other;
  }
  return estimateTokensOf({ han, other });
}

/** 一块落账的区间表（块内全部 compaction/surface 的信封区间，seq 升序） */
function rangesOfBlock(log: SessionLog, before: number): { start: number; end: number }[] {
  return log
    .events()
    .slice(before)
    .filter((event) => event.type === 'compaction/surface')
    .map((event) => ({ start: event.surfaceOp!.start, end: event.surfaceOp!.end }));
}

/** 落账前投影里落在区间并集内的消息 */
const unionMessagesOf = (projection: readonly ProjectedMessage[], ranges: readonly { start: number; end: number }[]) =>
  projection.filter((message) => ranges.some((range) => message.seq >= range.start && message.seq <= range.end));

const carriersIn = (log: SessionLog) =>
  log.projection().filter((message) => message.type === 'user' && message.source === 'compaction');

const WINDOW_WARN = '[COMPACTION_WINDOW_UNRESOLVED]';

describe('压缩批 E：生效窗口装配缝（05 §2.1 装配四件行尾 2026-12-06 批注）', () => {
  it('三路取源：阈值路供笔携窗优先（缝不被咨询）；供笔缺席 → 缝（threshold 路、basis.effectiveWindow = 缝值）；溢出路 = 缝（overflow 路——触发请求的窗口）；手动路 = 缝（manual 路）；缝缺席 = 零行为变回落配置槽、零 warn', async () => {
    const seamCalls: string[] = [];
    const rig = makeRig([], {
      config: { cooldownMs: 0, tailKeep: 4 },
      contextWindowOf: (_log, path) => {
        seamCalls.push(path);
        return path === 'threshold' ? 16_384 : 64_000;
      },
    });
    // 阈值路：供笔携窗 128K、input 50K → 39% 不触发（若按缝值 64K 则 78% 触发）——供笔优先、缝不被咨询
    const supplied = sixTurnLog('s-seam-supplied');
    rig.service.handleRunSettled({ log: supplied, usage: { input: 50_000, contextWindow: 128_000 } });
    await rig.service.drain();
    expect(supplied.events().filter((event) => event.type.startsWith('compaction/'))).toEqual([]);
    expect(seamCalls).toEqual([]);
    // 阈值路：供笔缺席（估算路）→ 缝（threshold 路）：判阈窗口 = 并集预算窗口 = 缝值 16_384（≥12K 窗口护栏）
    const estimate = chineseLog('s-seam-estimate');
    rig.service.handleRunSettled({ log: estimate });
    await rig.service.drain();
    expect(estimate.events().find((event) => event.type === 'compaction/start')!.data).toMatchObject({
      basis: 'estimate',
      effectiveWindow: 16_384,
    });
    expect(seamCalls).toEqual(['threshold']);
    // 溢出路 = 缝（overflow 路）；手动路 = 缝（manual 路）
    expect(await rig.service.compactForOverflow(sixTurnLog('s-seam-overflow'))).toBe('compacted');
    expect(await rig.service.compactNow(sixTurnLog('s-seam-manual'))).toBe('compacted');
    expect(seamCalls.slice(1)).toEqual(['overflow', 'manual']);
    expect(rig.warns.filter((message) => !message.includes('MATERIAL_DEGRADED'))).toEqual([]);
  });

  it('回落 warn 口径：未注入 = 零 warn；抛错 / 坏值（NaN / 负数 / 0 / Infinity）每次解析失败各一条 [COMPACTION_WINDOW_UNRESOLVED] 并回落配置槽（连失败两次 = 2 条——不做 warn-once；取值器恢复合法后不再计条、后续按缝值窗口）；返 undefined = 显式缺席回落不 warn', async () => {
    // 抛错：每次解析失败各一条、回落配置槽（判阈窗口 = 配置 fallbackWindowTokens；取 ≥12K 窗口护栏合法值 16_384）
    let broken = true;
    const throwing = makeRig([], {
      config: { cooldownMs: 0, fallbackWindowTokens: 16_384 },
      contextWindowOf: () => {
        if (broken) throw new Error('目录点查故障');
        return 14_000; // 恢复合法：按缝值窗口（≠ 配置槽 16_384——可辨，且 ≥ 12K 护栏）
      },
    });
    const first = chineseLog('s-seam-throw-1');
    throwing.service.handleRunSettled({ log: first });
    await throwing.service.drain();
    expect(first.events().find((event) => event.type === 'compaction/start')!.data).toMatchObject({
      effectiveWindow: 16_384,
    });
    const second = chineseLog('s-seam-throw-2');
    throwing.service.handleRunSettled({ log: second });
    await throwing.service.drain();
    const windowWarns = throwing.warns.filter((message) => message.startsWith(WINDOW_WARN));
    expect(windowWarns).toHaveLength(2); // 连失败两次 = 2 条（无 warn-once）
    expect(windowWarns[0]).toContain('生效窗口取值器抛错');
    expect(windowWarns[0]).toContain('目录点查故障');
    expect(windowWarns[0]).toContain('回落配置槽');
    // 取值器恢复合法：不再计条、后续按缝值窗口
    broken = false;
    const third = chineseLog('s-seam-throw-3');
    throwing.service.handleRunSettled({ log: third });
    await throwing.service.drain();
    expect(throwing.warns.filter((message) => message.startsWith(WINDOW_WARN))).toHaveLength(2);
    expect(third.events().find((event) => event.type === 'compaction/start')!.data).toMatchObject({
      effectiveWindow: 14_000,
    });
    // 坏值四形：每次解析失败各一条、回落配置槽——同一 rig 连失败两次 = 2 条（不做 warn-once；
    // 码面冷读清偿乙 R2：修前坏值四形各用新建 rig、每实例只失败一次，坏值支的「不做 warn-once」
    // 零判别力——只有抛错支被锁）
    for (const bad of [Number.NaN, -1, 0, Number.POSITIVE_INFINITY]) {
      const rig = makeRig([], {
        config: { cooldownMs: 0, fallbackWindowTokens: 16_384 },
        contextWindowOf: () => bad,
      });
      for (const round of [1, 2]) {
        const log = chineseLog(`s-seam-bad-${String(bad)}-${round}`);
        rig.service.handleRunSettled({ log });
        await rig.service.drain();
        expect(log.events().find((event) => event.type === 'compaction/start')!.data).toMatchObject({
          effectiveWindow: 16_384,
        });
      }
      const warns = rig.warns.filter((message) => message.startsWith(WINDOW_WARN));
      expect(warns, `坏值 ${String(bad)}`).toHaveLength(2);
      for (const line of warns) {
        expect(line).toContain('返坏值');
        expect(line).toContain(`（${String(bad)}，threshold 路）`);
      }
    }
    // 同一 rig 两次坏值形各异（NaN → −1）：各一条、文本各载当次坏值（非只记首条）
    let badCalls = 0;
    const mixed = makeRig([], {
      config: { cooldownMs: 0, fallbackWindowTokens: 16_384 },
      contextWindowOf: () => ((badCalls += 1) === 1 ? Number.NaN : -1),
    });
    for (const round of [1, 2]) {
      const log = chineseLog(`s-seam-bad-mixed-${round}`);
      mixed.service.handleRunSettled({ log });
      await mixed.service.drain();
    }
    expect(badCalls).toBe(2);
    const mixedWarns = mixed.warns.filter((message) => message.startsWith(WINDOW_WARN));
    expect(mixedWarns).toHaveLength(2);
    expect(mixedWarns[0]).toContain('（NaN，threshold 路）');
    expect(mixedWarns[1]).toContain('（-1，threshold 路）');
    // 返 undefined：显式缺席——回落、不 warn
    const absent = makeRig([], {
      config: { cooldownMs: 0, fallbackWindowTokens: 16_384 },
      contextWindowOf: () => undefined,
    });
    const absentLog = chineseLog('s-seam-absent');
    absent.service.handleRunSettled({ log: absentLog });
    await absent.service.drain();
    expect(absent.warns.filter((message) => message.startsWith(WINDOW_WARN))).toEqual([]); // 显式缺席不 warn
    expect(absentLog.events().find((event) => event.type === 'compaction/start')!.data).toMatchObject({
      effectiveWindow: 16_384,
    });
    // 未注入：零行为变、零 warn（既有直装形——回落配置槽）
    const plain = makeRig([], { config: { cooldownMs: 0, fallbackWindowTokens: 16_384 } });
    const plainLog = chineseLog('s-seam-plain');
    plain.service.handleRunSettled({ log: plainLog });
    await plain.service.drain();
    expect(plain.warns.filter((message) => message.startsWith(WINDOW_WARN))).toEqual([]);
    expect(plainLog.events().find((event) => event.type === 'compaction/start')!.data).toMatchObject({
      effectiveWindow: 16_384,
    });
  });

  it('降级序判据预算随窗：生效预算 = min(配置 materialBudgetTokens, 0.6 × 生效窗口)——64K 窗下级①提前介入（素材 ≤ 配置 64K 但 > 38.4K → results-capped）、128K 窗取配置值零变（同一素材 stage=full、零 warn）（修前红：预算恒取配置 64K——64K 窗下不降级）', async () => {
    const build = (sessionId: string): SessionLog => {
      const log = new SessionLog({ sessionId });
      for (let n = 1; n <= 12; n++) ledgerToolTurn(log, `t${n}`, 10_000);
      return log;
    };
    const probe = build('s-seam-material-probe');
    const plan = planSegment({
      events: probe.events(),
      messages: probe.projection(),
      tailKeep: DEFAULT_COMPACTION_CONFIG.tailKeep,
    })!;
    const materialTokens = materialTokensPretty(plan.occluded);
    const windowBudget = Math.floor(64_000 * UNION_BUDGET_RATIO);
    expect(materialTokens).toBeGreaterThan(windowBudget); // > 0.6 × 64K → 64K 窗下须降级
    expect(materialTokens).toBeLessThanOrEqual(DEFAULT_COMPACTION_CONFIG.materialBudgetTokens); // ≤ 配置 64K → 大窗零变
    const stageOf = (rig: ReturnType<typeof makeRig>): string | undefined =>
      /stage=([a-z-]+)/.exec(rig.warns.find((message) => message.includes('COMPACTION_MATERIAL_DEGRADED')) ?? '')?.[1];
    // 64K 窗（溢出路 = 触发请求的窗口）：级①介入
    const small = makeRig(['摘要'], { contextWindowOf: () => 64_000 });
    expect(await small.service.compactForOverflow(build('s-seam-material-64k'))).toBe('compacted');
    expect(stageOf(small)).toBe('results-capped');
    // 128K 窗：取配置值、零变
    const large = makeRig(['摘要'], { contextWindowOf: () => 128_000 });
    expect(await large.service.compactForOverflow(build('s-seam-material-128k'))).toBe('compacted');
    expect(stageOf(large)).toBeUndefined();
    expect(large.warns).toEqual([]);
  });

  it('插件失败回落位穿生效窗：阈值路 provider 槽抛错 → 回落宿主的降级序判据预算按本路生效窗（64K）而非配置槽 / 手动路窗——巨轮作首区间照入时级①介入（码面冷读清偿乙 S4；变异 B17〔回落位取手动路窗 200K〕下预算取配置 64K ≥ 素材 → 零降级）', async () => {
    const log = new SessionLog({ sessionId: 's-seam-fallback-window' });
    ledgerQaTurn(log, 't1'); // head 保护首个完整 turn
    ledgerQaTurn(log, 't2'); // 首单元（小）——触发 1 在此 turn 边界切分、巨轮留待
    ledgerToolTurn(log, 'giant', 18_000, 4); // 巨轮：tool/result ×4 各 18,000 汉字 ≈ 43K token
    for (let n = 3; n <= 10; n++) ledgerQaTurn(log, `t${n}`);
    // 夹具自证：无预算案素材 ∈ (0.6 × 64K, 64K] token——64K 窗须降级、配置槽 200K 窗不降级（两读可辨）
    const unbudgeted = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 4 })!;
    const materialTokens = unionTokensOf(unionMessagesOf(log.projection(), unbudgeted.ranges));
    expect(materialTokens).toBeGreaterThan(Math.floor(64_000 * UNION_BUDGET_RATIO));
    expect(materialTokens).toBeLessThanOrEqual(DEFAULT_COMPACTION_CONFIG.materialBudgetTokens);
    const rig = makeRig(['宿主摘要'], {
      config: { cooldownMs: 0, tailKeep: 4 },
      // 手动路另给大窗——回落位若误取手动路窗（配置槽静态值）即可辨
      contextWindowOf: (_log, path) => (path === 'manual' ? 200_000 : 64_000),
      getProvider: () => ({
        pluginId: 'p-throw',
        fn: async () => {
          throw new Error('插件抛错');
        },
      }),
    });
    rig.service.handleRunSettled({ log, usage: { input: 100_000, contextWindow: 64_000 } }); // 触发 1：小首单元入案、巨轮留待
    await rig.service.drain();
    rig.service.handleRunSettled({ log, usage: { input: 100_000, contextWindow: 64_000 } }); // 触发 2：巨轮作首区间照入
    await rig.service.drain();
    const fallbacks = log.events().filter((event) => event.type === 'compaction/fallback');
    expect(fallbacks.map((event) => (event.data as { stage: string }).stage)).toEqual(['throw', 'throw']); // 两次回落宿主
    expect(
      log
        .events()
        .filter((event) => event.type === 'compaction/end')
        .map((event) => (event.data as { reason: string }).reason),
    ).toEqual(['completed', 'completed']);
    const degraded = rig.warns.filter((message) => message.includes('COMPACTION_MATERIAL_DEGRADED'));
    expect(degraded).toHaveLength(1); // 仅触发 2（巨轮作首区间）——回落位按 64K 窗预算降级
    expect(degraded[0]).toContain('reason=threshold');
  });
});

describe('压缩批 E：并集预算接线（阈值路 / 手动路）与溢出路无预算（05 §2.1 区间规划防嵌套段行尾 2026-12-06 批注「并集预算」）', () => {
  const WINDOW = 64_000;
  const BUDGET = Math.floor(WINDOW * UNION_BUDGET_RATIO);

  it('手动路：将超预算的区间在 turn 边界切分——首块终点 = turn/end、并集 ≤ U；第二块续接起点 = 切分点之后；连压至 nothing 全程零失败闭段、逐块并集 ≤ U（修前红：无预算——首块照入整区间、并集 > U）', async () => {
    const rig = makeRig([], { config: { cooldownMs: 0 }, contextWindowOf: () => WINDOW });
    const log = eQaLog('s-budget-manual', 60); // ≈ 70K token > U = 38.4K
    const blocks: { start: number; end: number }[][] = [];
    for (let round = 0; round < 6; round++) {
      const before = log.events().length;
      const projection = log.projection();
      const outcome = await rig.service.compactNow(log);
      expect(
        log
          .events()
          .slice(before)
          .filter((event) => event.type === 'compaction/end' && (event.data as { reason: string }).reason === 'failed'),
      ).toEqual([]);
      if (outcome === 'nothing') break;
      expect(outcome).toBe('compacted');
      const ranges = rangesOfBlock(log, before);
      blocks.push(ranges);
      // 并集 ≤ U；切分点 = turn/end（切分块）；未切分的末块收在触发时刻 T（tail 锚前一位——计量笔）
      expect(unionTokensOf(unionMessagesOf(projection, ranges)), `块 ${round + 1} 并集`).toBeLessThanOrEqual(BUDGET);
      const anchor = projection[projection.length - DEFAULT_COMPACTION_CONFIG.tailKeep]!;
      const tailBound = Math.min(anchor.seq - 1, log.lastClosedBoundary());
      for (const range of ranges) {
        const terminal = log.events()[range.end]!.type;
        expect(
          terminal === 'turn/end' ||
            (log.events()[range.end]!.seq === tailBound && (terminal === 'llm/usage' || terminal === 'turn/start')),
          `块 ${round + 1} 终点位事件 ${terminal}`,
        ).toBe(true);
      }
      // 续接：下一块起点 = 上一块终点之后（留待段紧跟在前、不被任何块隔开）
      // 「续接起点 = 终点 + 1」是游标初值——实际区间起点在其后首个 turn 体事件（可夹零投影的 llm/usage）
      if (round > 0) {
        expect(ranges[0]!.start).toBeGreaterThan(blocks.at(-2)!.at(-1)!.end);
        expect(ranges[0]!.start).toBeLessThanOrEqual(blocks.at(-2)!.at(-1)!.end + 3);
        expect(isInterTurnEvent(log.events()[ranges[0]!.start]!), `块 ${round + 1} 起点位事件`).toBe(false); // turn 体事件位
      }
    }
    expect(blocks.length).toBeGreaterThanOrEqual(2); // 确实切分为多块
    // 全部可压消息最终入案（续接完整性）：其后至多剩 tail 首条 1 条消息（登记形⑩ 既有形）或诚实 nothing
    const finalBefore = log.events().length;
    expect(['compacted', 'nothing']).toContain(await rig.service.compactNow(log));
    expect(unionMessagesOf(log.projection(), rangesOfBlock(log, finalBefore)).length).toBeLessThanOrEqual(1);
    expect(rig.warns).toEqual([]);
  });

  it('阈值路·追压形（冷却期内涨到 ≈ 窗）：一块回到判阈线下——压前估算 ≥ 线、压后 < 线；宿主原案先经并集预算裁案再派发（监听器见到的是预算案——外缘 = 末区间终点、并集 ≤ U）', async () => {
    const seen: { start: number; end: number; ranges: unknown }[] = [];
    const rig = makeRig([], {
      config: { cooldownMs: 0, fallbackWindowTokens: WINDOW },
      contextWindowOf: () => WINDOW,
      onBeforeCompact: async (input) => {
        seen.push({ start: input.plan.start, end: input.plan.end, ranges: input.plan.ranges });
        return { value: input };
      },
    });
    const log = new SessionLog({ sessionId: 's-budget-threshold' });
    // 压前估算拉到 ≈ 0.9 × 窗（≥ 判阈线 32K）
    while (estimateTokensOf(log.projectedCharCounts()) < 57_000) ledgerQaTurn(log, `t${log.events().length}`);
    const projection = log.projection();
    expect(estimateTokensOf(log.projectedCharCounts()) / WINDOW).toBeGreaterThanOrEqual(0.5);
    rig.service.handleRunSettled({ log }); // 估算路结算
    await rig.service.drain();
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    // 监听器见到的是预算案：plan.ranges 在场、外缘 end = 末区间终点、并集 ≤ U
    expect(seen).toHaveLength(1);
    const ranges = seen[0]!.ranges as { start: number; end: number }[];
    expect(ranges.length).toBeGreaterThanOrEqual(1);
    expect(seen[0]!.end).toBe(ranges.at(-1)!.end);
    expect(unionTokensOf(unionMessagesOf(projection, ranges))).toBeLessThanOrEqual(BUDGET);
    // 一块回线下
    expect(estimateTokensOf(log.projectedCharCounts())).toBeLessThan(WINDOW / 2);
    expect(rig.warns).toEqual([]);
  });

  it('真不可切单元照入：巨轮（单个 turn 单元 > U）作后续区间——不切、照入该单元本身、一拍 completed（并集 > U 如实、超预算素材交降级序）；照入之后下一块的续接起点 = 照入区间终点之后、照常入案；巨轮之后是 turn 单元时仍只照入单元本身', async () => {
    const rig = makeRig(['摘要'], { config: { cooldownMs: 0 }, contextWindowOf: () => WINDOW });
    const log = new SessionLog({ sessionId: 's-budget-giant' });
    for (let n = 1; n <= 6; n++) ledgerQaTurn(log, `t${n}`); // 前置小轮
    failedTail(log); // 蒙布孔——把巨轮隔成后续区间
    ledgerToolTurn(log, '巨轮', 40_000, 6); // 巨轮：6 条 40,000 字结果 ≈ 144K token > U
    const giantTurnEnd = log.events().findLast((event) => event.type === 'turn/end')!.seq;
    for (let n = 1; n <= 4; n++) ledgerQaTurn(log, `尾随${n}`); // 巨轮之后是 turn 单元
    const giantSeqs = log
      .projection()
      .filter((message) => message.type === 'toolResult')
      .map((message) => message.seq);
    expect(giantSeqs).toHaveLength(6);
    expect(unionTokensOf(log.projection().filter((message) => giantSeqs.includes(message.seq)))).toBeGreaterThan(
      BUDGET,
    );
    const before = log.events().length;
    expect(await rig.service.compactNow(log)).toBe('compacted');
    const ranges = rangesOfBlock(log, before);
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    // 巨轮作后续区间被照入（一拍 completed、并集 > U 如实）；其后的尾随单元留待（只照入单元本身）
    const giantRange = ranges.find((range) => giantSeqs.every((seq) => seq >= range.start && seq <= range.end))!;
    expect(giantRange).toBeDefined();
    expect(giantRange.end).toBe(giantTurnEnd);
    expect(ranges.at(-1)).toEqual(giantRange);
    expect(log.projection().filter((message) => giantSeqs.includes(message.seq))).toHaveLength(0);
    // 下一块：续接起点 = 照入区间终点之后（计量笔之后首个 turn 体事件）、照常入案留待的尾随单元
    for (let n = 1; n <= 6; n++) ledgerQaTurn(log, `再${n}`);
    const next = log.events().length;
    expect(await rig.service.compactNow(log)).toBe('compacted');
    const nextRanges = rangesOfBlock(log, next);
    expect(nextRanges[0]!.start).toBe(giantRange.end + 2);
    expect(log.events()[giantRange.end + 1]!.type).toBe('llm/usage');
    expect(rig.warns.filter((message) => !message.includes('MATERIAL_DEGRADED'))).toEqual([]);
  });

  it('预算余量耗尽形：非首区间的首单元 ≤ U、只是放不进「U − 已入案」→ 该区间及其后留待（零失败闭段、下一块自空预算起照常入案）；切分点只认 turn/end（U 边界落 tool 配对中间不切）', async () => {
    // 预算余量耗尽：〔30 轮普通 bulk ≈ 36K〕〔蒙布孔〕〔10 轮大轮（每轮 ≈ 3.6K）〕——首区间入案后余量 < 一轮大轮
    const rig = makeRig([], { config: { cooldownMs: 0 }, contextWindowOf: () => WINDOW });
    const log = eQaLog('s-budget-exhausted', 30);
    failedTail(log);
    for (let n = 1; n <= 10; n++) ledgerQaTurn(log, `big${n}`, 3_000, 3_000);
    const projection = log.projection();
    const before = log.events().length;
    expect(await rig.service.compactNow(log)).toBe('compacted');
    const ranges = rangesOfBlock(log, before);
    expect(ranges).toHaveLength(1); // 次区间（大轮）首单元 > 余量 → 整体留待
    expect(ranges[0]!.end).toBe(log.events().findLast((event) => event.type === 'llm/retry')!.surfaceOp!.start - 1); // 首区间止于蒙布之前
    const union = unionTokensOf(unionMessagesOf(projection, ranges));
    expect(union).toBeLessThanOrEqual(BUDGET);
    expect(BUDGET - union).toBeLessThan(3_600); // 余量 < 一轮大轮（≈ 3.6K）
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    // 下一块自空预算起：大轮区间照常入案
    const second = log.events().length;
    expect(await rig.service.compactNow(log)).toBe('compacted');
    const secondRanges = rangesOfBlock(log, second);
    expect(secondRanges[0]!.start).toBeGreaterThan(ranges[0]!.end); // 越过蒙布与 retry 载体（起点推进）
    expect(secondRanges.at(-1)!.end).toBeGreaterThan(ranges[0]!.end); // 大轮区间照常入案
    expect(
      log
        .events()
        .filter((event) => event.type === 'compaction/end' && (event.data as { reason: string }).reason === 'failed'),
    ).toEqual([]);
    // 切分点只认 turn/end：工具回合（call/result 配对）——切点恒在某 turn/end、不切配对
    const pairingRig = makeRig([], { config: { cooldownMs: 0 }, contextWindowOf: () => WINDOW });
    const pairingLog = new SessionLog({ sessionId: 's-budget-pairing' });
    for (let n = 1; n <= 40; n++) ledgerToolTurn(pairingLog, `t${n}`, 1_500, 2);
    const pairingBefore = pairingLog.events().length;
    expect(await pairingRig.service.compactNow(pairingLog)).toBe('compacted');
    const pairingRanges = rangesOfBlock(pairingLog, pairingBefore);
    expect(pairingRanges.length).toBeGreaterThanOrEqual(1);
    for (const range of pairingRanges) {
      expect(pairingLog.events()[range.end]!.type).toBe('turn/end');
      expect(endCutsToolPairing(range.end, pairingLog.events())).toBe(false);
    }
  });

  it('U 把块首区间挤出 → 延后一拍并入、不搁浅：自救块首段在案尾、U 被前序区间用尽 → 留待；下一块并入自救块载体（块首段）', async () => {
    const rig = makeRig(['摘要'], { config: { cooldownMs: 0, tailKeep: 4 }, contextWindowOf: () => WINDOW });
    const log = eQaLog('s-budget-crowdout', 40); // 前序 bulk（单块压不完——≈ 48K > U）
    failedTail(log);
    const rescueCarrier = blockVia(log, { start: 5, end: 9 }); // 自救块紧随 retry 载体（手放——不动前序 bulk）
    for (let n = 1; n <= 8; n++) ledgerQaTurn(log, `n${n}`);
    const projection = log.projection();
    const before = log.events().length;
    expect(await rig.service.compactNow(log)).toBe('compacted');
    const first = rangesOfBlock(log, before);
    // 首块并集 ≤ U 且未达自救块首（块首区间被预算挤出——留待）
    expect(unionTokensOf(unionMessagesOf(projection, first))).toBeLessThanOrEqual(BUDGET);
    expect(first.at(-1)!.end).toBeLessThan(rescueCarrier);
    expect(log.projection().some((message) => message.seq === rescueCarrier)).toBe(true); // 尚未并入——留待、不算搁浅
    // 连压至留待耗尽——自救载体并入（块首段）、载体恒回 1
    let merged = false;
    for (let round = 0; round < 6; round++) {
      const at = log.events().length;
      const outcome = await rig.service.compactNow(log);
      if (outcome === 'nothing') break;
      expect(outcome, `连压第 ${round + 1} 块`).toBe('compacted');
      if (rangesOfBlock(log, at).some((range) => rescueCarrier >= range.start && rescueCarrier <= range.end))
        merged = true;
    }
    expect(merged).toBe(true);
    // 零新消息连压的载体暂态（登记形③——留待块链 / 背靠背）有界；来新消息入账后并回 1
    expect(carriersIn(log).length).toBeLessThanOrEqual(8);
    for (let n = 1; n <= 12; n++) ledgerQaTurn(log, `f${n}`);
    for (let round = 0; round < 3 && carriersIn(log).length > 1; round++) {
      await rig.service.compactNow(log);
    }
    expect(carriersIn(log)).toHaveLength(1);
    expect(rig.warns).toEqual([]);
  });

  it('溢出路无并集预算：同一日志手动路切多块、溢出路一块覆盖全部可压消息（并集 > U 如实、末段终点 = T）；其后 overflow 入口诚实 nothing（入口早返两处零变）', async () => {
    const budgeted = makeRig([], { config: { cooldownMs: 0 }, contextWindowOf: () => WINDOW });
    const manualLog = eQaLog('s-budget-manual-count', 60);
    let manualBlocks = 0;
    for (;;) {
      const outcome = await budgeted.service.compactNow(manualLog);
      if (outcome !== 'compacted') break;
      manualBlocks += 1;
    }
    expect(manualBlocks).toBeGreaterThanOrEqual(2);
    const unbudgeted = makeRig(['摘要'], { contextWindowOf: () => WINDOW });
    const overflowLog = eQaLog('s-budget-overflow', 60);
    const projection = overflowLog.projection();
    const anchor = projection[projection.length - DEFAULT_COMPACTION_CONFIG.tailKeep]!;
    const tailBound = Math.min(anchor.seq - 1, overflowLog.lastClosedBoundary());
    const before = overflowLog.events().length;
    expect(await unbudgeted.service.compactForOverflow(overflowLog)).toBe('compacted');
    const ranges = rangesOfBlock(overflowLog, before);
    expect(unionTokensOf(unionMessagesOf(projection, ranges))).toBeGreaterThan(BUDGET); // 无预算——一块全覆盖
    expect(overflowLog.events().filter((event) => event.type === 'compaction/start')).toHaveLength(1);
    expect(ranges.at(-1)!.end).toBe(tailBound); // 末段终点 = 触发时刻 T
    // 其后再压：留待段耗尽——至多剩 tail 首条 1 条消息（登记形⑩ 既有形）或诚实 nothing
    const again = overflowLog.events().length;
    const againOutcome = await unbudgeted.service.compactForOverflow(overflowLog);
    expect(['compacted', 'nothing']).toContain(againOutcome);
    void again;
  });
});

describe('压缩批 E：64K 窗回归夹具（每轮一 retry 长 run）——三路皆成、摘要请求估算 ≤ 窗、64 段触顶后的自救续入', () => {
  const WINDOW = 64_000;
  const BUDGET = Math.floor(WINDOW * UNION_BUDGET_RATIO);

  /** 一轮重试回合（失败轮〔含 user〕+ retry 载体 + 续入轮成功） */
  function retryRound(log: SessionLog, label: string): void {
    failedTail(log);
    resumedTurn(log, label);
  }

  /** 窗模型通道：摘要请求 prompt 的估算 token 超窗即抛（模拟真实通道的「请求超窗」）；记录每次请求估算 */
  function windowRig() {
    const requests: number[] = [];
    const warns: string[] = [];
    const channel: SummaryChannel = {
      complete: async (request) => {
        const tokens = estimateTokensOf(splitCharCounts(request.prompt));
        requests.push(tokens);
        if (tokens > WINDOW) throw new Error(`窗模型：摘要请求估算 ${tokens} token 超窗 ${WINDOW}`);
        return { text: validSummary(`摘要#${requests.length}`) };
      },
    };
    const service = createCompactionService({
      channel,
      config: { cooldownMs: 0, fallbackWindowTokens: WINDOW },
      warn: (message) => warns.push(message),
    });
    return { service, requests, warns };
  }

  /** 夹具：首次压缩（估算路结算、判阈线 32K）后长 run——80 ×〔问答回合 + 重试回合〕，压前估算 ≈ 140K+ */
  function buildLongRun(sessionId: string, service: CompactionService): SessionLog {
    const log = new SessionLog({ sessionId });
    while (estimateTokensOf(log.projectedCharCounts()) < 34_000) ledgerQaTurn(log, `a${log.events().length}`);
    service.handleRunSettled({ log }); // 估算路结算（生效窗口 = 配置槽 64K）——首次压缩单区间
    return log;
  }

  it('溢出路：一块恰 64 段（触顶）、请求估算 ≤ 窗、compacted；留待段由下一次自救续入（下一块起点 = 上块终点之后）、压后估算 < 窗', async () => {
    const rig = windowRig();
    const log = buildLongRun('s-window-overflow', rig.service);
    await rig.service.drain();
    expect(log.events().filter((event) => event.type === 'compaction/end')).toHaveLength(1);
    for (let r = 0; r < 80; r++) {
      ledgerQaTurn(log, `r${r}-q`);
      retryRound(log, `r${r}`);
    }
    expect(estimateTokensOf(log.projectedCharCounts())).toBeGreaterThan(100_000);
    failedTail(log); // 溢出失败尾
    const callsBefore = rig.requests.length;
    const before = log.events().length;
    expect(await rig.service.compactForOverflow(log)).toBe('compacted');
    const block = rangesOfBlock(log, before);
    expect(block).toHaveLength(MAX_SEGMENT_RANGES); // 触顶（每轮一 retry——孔数 > 63）
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    const peak = Math.max(...rig.requests.slice(callsBefore));
    expect(peak).toBeLessThanOrEqual(WINDOW); // 请求入窗（判据预算随窗 + 级④）
    expect(peak).toBeLessThan(WINDOW * 0.8);
    // 留待段：下一次自救续入——下一块起点 = 上块终点之后
    resumedTurn(log, 'r');
    for (let r = 0; r < 10; r++) {
      ledgerQaTurn(log, `s${r}-q`);
      retryRound(log, `s${r}`);
    }
    failedTail(log);
    const callsSecond = rig.requests.length;
    const second = log.events().length;
    expect(await rig.service.compactForOverflow(log)).toBe('compacted');
    const secondRanges = rangesOfBlock(log, second);
    // 下一块起点 = 上块终点之后（越过封顶上块的蒙布与 retry 载体——起点推进）
    expect(secondRanges[0]!.start).toBeGreaterThan(block.at(-1)!.end);
    expect(secondRanges[0]!.start).toBeLessThanOrEqual(block.at(-1)!.end + 6);
    expect(Math.max(...rig.requests.slice(callsSecond))).toBeLessThanOrEqual(WINDOW);
    expect(estimateTokensOf(log.projectedCharCounts())).toBeLessThan(WINDOW);
    expect(
      log
        .events()
        .filter(
          (event) => event.type === 'compaction/end' && (event.data as { reason: string }).reason !== 'completed',
        ),
    ).toEqual([]);
  }, 120_000);

  it('阈值路（估算路结算、生效窗口 64K、U = 38.4K）：每拍并集 ≤ U、请求估算 ≤ 窗、逐拍推进直至回线下；手动路同形（回线下后 nothing）', async () => {
    const rig = windowRig();
    const log = buildLongRun('s-window-threshold', rig.service);
    await rig.service.drain();
    for (let r = 0; r < 80; r++) {
      ledgerQaTurn(log, `r${r}-q`);
      retryRound(log, `r${r}`);
    }
    let beats = 0;
    for (; beats < 8; beats++) {
      const projection = log.projection();
      const callsBefore = rig.requests.length;
      const before = log.events().length;
      rig.service.handleRunSettled({ log });
      await rig.service.drain();
      const ranges = rangesOfBlock(log, before);
      if (ranges.length === 0) break; // 回线下——below 不落账
      expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
      expect(unionTokensOf(unionMessagesOf(projection, ranges)), `拍 ${beats + 1} 并集`).toBeLessThanOrEqual(BUDGET);
      expect(Math.max(...rig.requests.slice(callsBefore)), `拍 ${beats + 1} 请求`).toBeLessThanOrEqual(WINDOW);
    }
    expect(beats).toBeGreaterThanOrEqual(2);
    expect(estimateTokensOf(log.projectedCharCounts())).toBeLessThan(WINDOW / 2);
    // 回线下后：手动路至多剩 tail 首条 1 条消息（登记形⑩ 既有形）或诚实 nothing
    const finalBefore = log.events().length;
    expect(['compacted', 'nothing']).toContain(await rig.service.compactNow(log));
    const finalRanges = rangesOfBlock(log, finalBefore);
    expect(unionMessagesOf(log.projection(), finalRanges).length).toBeLessThanOrEqual(1);
    expect(
      log
        .events()
        .filter(
          (event) => event.type === 'compaction/end' && (event.data as { reason: string }).reason !== 'completed',
        ),
    ).toEqual([]);
  }, 120_000);
});

describe('压缩批 E：接管缝——调整 = 收窄外缘（05 §2.1 接管缝第 3 条 2026-12-06 批注）', () => {
  /**
   * 夹具（让位孔形）：5 轮 → 劈开的工具轮〔插入块 B：start@29 载体@30 surface@31〔5..9〕end@32〕→ 结算拍块 C
   * 〔start@37 载体@38 surface@39〔10..24〕end@40〕→ 8 轮；宿主原案三区间，外缘之内夹着让位段的可见投影消息
   */
  function yieldFixture(sessionId: string): SessionLog {
    const log = new SessionLog({ sessionId });
    for (let n = 1; n <= 5; n++) ledgerQaTurn(log, `q${n}`, 10, 10); // 0..24
    log.append('user/message', { content: '任务 工具', source: 'user' }); // 25
    log.append('turn/start', {}); // 26
    log.append('assistant/message', { content: [{ type: 'text', text: '先查' }], stopReason: 'toolUse' }); // 27
    log.append('tool/call', { toolCallId: 'k-1', name: 'read', arguments: '{}' }); // 28
    log.append('compaction/start', { reason: 'threshold', willRetry: true }); // 29
    log.append('user/message', { content: '插入块摘要', source: 'compaction' }); // 30
    log.appendWithSurfaceOp(
      'compaction/surface',
      { summarySeq: 30 },
      { op: 'replace', start: 5, end: 9 },
      [5, 6, 7, 8, 9, 30],
    ); // 31
    log.append('compaction/end', { reason: 'completed' }); // 32
    log.append('tool/result', { toolCallId: 'k-1', content: '结果' }); // 33
    log.append('assistant/message', { content: [{ type: 'text', text: '收尾答' }], stopReason: 'stop' }); // 34
    log.append('turn/end', { reason: 'completed' }); // 35
    log.append('llm/usage', {
      callId: 'u36',
      model: 'seed/m1',
      usage: { input: 0, output: 0 },
      priority: 'foreground',
    }); // 36
    log.append('compaction/start', { reason: 'threshold', willRetry: true }); // 37
    log.append('user/message', { content: '结算拍块摘要', source: 'compaction' }); // 38
    log.appendWithSurfaceOp('compaction/surface', { summarySeq: 38 }, { op: 'replace', start: 10, end: 24 }, [
      ...Array.from({ length: 15 }, (_, i) => 10 + i),
      38,
    ]); // 39
    log.append('compaction/end', { reason: 'completed' }); // 40
    for (let n = 1; n <= 8; n++) ledgerQaTurn(log, `n${n}`, 10, 10); // 41..80
    return log;
  }

  /** 让位段的可见投影消息 seq（在宿主原案外缘之内、不在任何区间） */
  const holeSeqsOf = (log: SessionLog, ranges: readonly { start: number; end: number }[]): number[] =>
    log
      .projection()
      .filter((message) => message.seq > ranges[0]!.start && message.seq < ranges.at(-1)!.end)
      .filter((message) => !ranges.some((range) => message.seq >= range.start && message.seq <= range.end))
      .map((message) => message.seq);

  it('调整 = 收窄外缘：各区间按调整外缘裁剪、孔不变；素材 / 规模逐裁剪区间取（让位段可见消息不入素材与计数）；监听器自填的 ranges 不采；provider 槽素材 = 调整案并集；手动排队兑现回执数字 = 合计', async () => {
    const log = yieldFixture('s-adjust-clip');
    const host = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 4 })!;
    expect(host.ranges).toHaveLength(3);
    expect(holeSeqsOf(log, host.ranges).length).toBeGreaterThan(0); // 断言面非空洞：外缘之内夹着让位段
    const adjustedEnd = host.ranges[2]!.start + 2; // 末区间中段
    let providerInput: { occluded: readonly ProjectedMessage[]; ranges: unknown } | undefined;
    const rig = makeRig(['摘要'], {
      config: { cooldownMs: 0, tailKeep: 4 },
      getProvider: () => ({
        pluginId: 'p-e',
        fn: async (input) => {
          providerInput = { occluded: input.occluded, ranges: input.plan.ranges };
          return { text: validSummary('插件摘要') };
        },
      }),
      onBeforeCompact: async (input) => ({
        // 监听器自填的 ranges（伪造）——宿主不采
        value: { ...input, plan: { start: input.plan.start, end: adjustedEnd, ranges: [{ start: 0, end: 0 }] } },
      }),
    });
    const projection = log.projection();
    const before = log.events().length;
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    expect(log.events().filter((event) => event.type === 'compaction/fallback')).toEqual([]);
    // 生效 = 裁剪后的区间表（孔不变、末区间按外缘收窄；监听器自填的 ranges 不采）
    const effective = [host.ranges[0]!, host.ranges[1]!, { start: host.ranges[2]!.start, end: adjustedEnd }];
    expect(rangesOfBlock(log, before)).toEqual(effective);
    // provider 槽素材 = 调整案并集（逐区间取——让位段消息不在场）
    // provider 槽顶替宿主通道——宿主通道零调用；槽入参 plan.ranges = 调整案区间表、素材 = 调整案并集
    expect(providerInput).toBeDefined();
    expect(rig.calls).toHaveLength(0);
    expect(providerInput!.ranges).toEqual(effective);
    expect(providerInput!.occluded.map((message) => message.seq)).toEqual(
      projection
        .filter((message) => effective.some((range) => message.seq >= range.start && message.seq <= range.end))
        .map((message) => message.seq),
    );
    for (const seq of holeSeqsOf(log, host.ranges)) {
      expect(providerInput!.occluded.some((message) => message.seq === seq)).toBe(false);
    }
    expect(log.projection().some((message) => holeSeqsOf(log, host.ranges).includes(message.seq))).toBe(true); // 让位段仍在投影
    // 手动排队兑现回执数字 = 合计（多区间案的并集条数——入口签名不变）
    const settled: ManualQueuedSettledEvent[] = [];
    const queued = makeRig(['摘要'], {
      config: { cooldownMs: 0, tailKeep: 4 },
      onManualQueuedSettled: (event) => settled.push(event),
    });
    const queuedLog = yieldFixture('s-adjust-receipt');
    expect(await queued.service.compactNow(queuedLog, { busy: true })).toBe('queued');
    queued.service.handleRunSettled({ log: queuedLog, usage: { input: 1, contextWindow: 200_000 } }); // below——只排干
    await queued.service.drain();
    expect(settled).toHaveLength(1);
    const reference = yieldFixture('s-adjust-receipt-ref');
    const queuedHost = planSegment({ events: reference.events(), messages: reference.projection(), tailKeep: 4 })!;
    expect(settled[0]).toMatchObject({
      outcome: 'compacted',
      occludedMessages: queuedHost.occludedMessages,
      occludedChars: queuedHost.occludedChars,
    });
  });

  it('裁剪后零投影区间一律剔除（次序 = 裁剪 → 配对规范化 → 块首守卫 → 零投影剔除）：续入轮形〔turn/start, request/header〕零投影 → 剔除、余段生效、零 fallback；块首段只剩 compaction/start → 守卫先收到载体、非零生效；整段裁空 → 其后区间剔除；外缘整段落让位段（各区间皆空）= 非法调整——fallback(rejected) + 宿主原案续跑', async () => {
    // 续入轮形：自救块之后的续入轮〔turn/start, request/header, assistant〕——裁到 request/header 止 = 零投影
    const resumed = new SessionLog({ sessionId: 's-adjust-empty-resumed' });
    for (let n = 1; n <= 6; n++) ledgerQaTurn(resumed, `q${n}`, 10, 10);
    failedTail(resumed);
    const rescueRig = makeRig(['自救'], { config: { cooldownMs: 0, tailKeep: 4 } });
    expect(await rescueRig.service.compactForOverflow(resumed)).toBe('compacted'); // 自救块紧随 retry 载体
    resumedTurn(resumed, 'r');
    for (let n = 1; n <= 6; n++) ledgerQaTurn(resumed, `n${n}`, 10, 10);
    const resumedHost = planSegment({ events: resumed.events(), messages: resumed.projection(), tailKeep: 4 })!;
    expect(resumedHost.ranges).toHaveLength(3);
    expect(resumed.events()[resumedHost.ranges[2]!.start]!.type).toBe('turn/start');
    expect(resumed.events()[resumedHost.ranges[2]!.start + 1]!.type).toBe('request/header');
    const resumedRig = makeRig(['摘要'], {
      config: { cooldownMs: 0, tailKeep: 4 },
      onBeforeCompact: async (input) => ({
        value: { ...input, plan: { start: input.plan.start, end: resumedHost.ranges[2]!.start + 1 } },
      }),
    });
    const beforeResumed = resumed.events().length;
    resumedRig.service.handleRunSettled({ log: resumed, usage: FIRE_USAGE });
    await resumedRig.service.drain();
    expect(rangesOfBlock(resumed, beforeResumed)).toEqual(resumedHost.ranges.slice(0, 2)); // 零投影区间剔除
    expect(resumed.events().filter((event) => event.type === 'compaction/fallback')).toEqual([]);
    expect(resumed.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    // 让位落点段〔计量笔, compaction/start, 载体〕：调整终点 = 计量笔 →〔36..36〕零投影 → 剔除
    // （守卫 (b)：终点已在块首前一位——不进位）
    const partial = yieldFixture('s-adjust-empty-partial');
    const host = planSegment({ events: partial.events(), messages: partial.projection(), tailKeep: 4 })!;
    expect(partial.events()[host.ranges[1]!.start]!.type).toBe('llm/usage');
    expect(partial.events()[host.ranges[1]!.start + 1]!.type).toBe('compaction/start');
    const usageRig = makeRig(['摘要'], {
      config: { cooldownMs: 0, tailKeep: 4 },
      onBeforeCompact: async (input) => ({
        value: { ...input, plan: { start: input.plan.start, end: host.ranges[1]!.start } },
      }),
    });
    const beforeUsage = partial.events().length;
    usageRig.service.handleRunSettled({ log: partial, usage: FIRE_USAGE });
    await usageRig.service.drain();
    expect(rangesOfBlock(partial, beforeUsage)).toEqual([host.ranges[0]]);
    expect(partial.events().filter((event) => event.type === 'compaction/fallback')).toEqual([]);
    // 块首段只剩 compaction/start：调整终点 = 块首@37 →〔37..37〕零投影 → 块首守卫先收到载体@38 → 非零生效
    const head = yieldFixture('s-adjust-empty-head');
    const headRig = makeRig(['摘要'], {
      config: { cooldownMs: 0, tailKeep: 4 },
      onBeforeCompact: async (input) => ({
        value: { ...input, plan: { start: input.plan.start, end: host.ranges[1]!.start + 1 } },
      }),
    });
    const beforeHead = head.events().length;
    headRig.service.handleRunSettled({ log: head, usage: FIRE_USAGE });
    await headRig.service.drain();
    expect(rangesOfBlock(head, beforeHead)).toEqual([host.ranges[0], host.ranges[1]]);
    expect(head.events().filter((event) => event.type === 'compaction/fallback')).toEqual([]);
    // 整段裁空：调整终点收到首区间末 → 其后两区间整体剔除
    const whole = yieldFixture('s-adjust-empty-whole');
    const wholeRig = makeRig(['摘要'], {
      config: { cooldownMs: 0, tailKeep: 4 },
      onBeforeCompact: async (input) => ({
        value: { ...input, plan: { start: input.plan.start, end: host.ranges[0]!.end } },
      }),
    });
    const beforeWhole = whole.events().length;
    wholeRig.service.handleRunSettled({ log: whole, usage: FIRE_USAGE });
    await wholeRig.service.drain();
    expect(rangesOfBlock(whole, beforeWhole)).toEqual([host.ranges[0]]);
    // 外缘整段落让位段：各区间皆裁空 → 并集无投影消息 = 非法调整（既有律）
    const hole = yieldFixture('s-adjust-empty-hole');
    const holeRig = makeRig(['摘要'], {
      config: { cooldownMs: 0, tailKeep: 4 },
      onBeforeCompact: async (input) => ({
        value: { ...input, plan: { start: host.ranges[0]!.end + 1, end: host.ranges[1]!.start - 1 } },
      }),
    });
    const beforeHole = hole.events().length;
    holeRig.service.handleRunSettled({ log: hole, usage: FIRE_USAGE });
    await holeRig.service.drain();
    const fallbacks = hole.events().filter((event) => event.type === 'compaction/fallback');
    expect(fallbacks).toHaveLength(1);
    expect(fallbacks[0]!.data).toMatchObject({ stage: 'rejected' });
    expect(String((fallbacks[0]!.data as { error: string }).error)).toContain('区间内无投影消息');
    expect(rangesOfBlock(hole, beforeHole)).toEqual(host.ranges); // 宿主原案续跑
  });

  it('调整途终点侧块首守卫（同规划面两分支、界 = 宿主原案终点）：调整终点落上一块 compaction/start 上 → 终点收到载体（载体在原案终点内）；链形——调整终点落链中段时守卫只把终点进到最近块首的载体、调整外缘之后的链载体留待；调整终点落块首前零投影尾（末 turn/end 形）且载体在原案终点之外 → 进到块首前一位（恒不越过原案终点）', async () => {
    /** 孤儿块首链夹具：6 轮（turn/end@28、计量笔@29）→ o1〔30..31〕→ o2〔32..33〕→ 2 轮——首块〔5..29〕（T 级守卫进到块首前一位） */
    const build = (sessionId: string) => {
      const log = new SessionLog({ sessionId });
      for (let n = 1; n <= 6; n++) ledgerQaTurn(log, `a${n}`, 10, 10);
      log.append('compaction/start', { reason: 'threshold', willRetry: true }); // 30
      log.append('user/message', { content: '孤儿摘要一', source: 'compaction' }); // 31
      log.append('compaction/start', { reason: 'threshold', willRetry: true }); // 32
      log.append('user/message', { content: '孤儿摘要二', source: 'compaction' }); // 33
      for (let n = 1; n <= 2; n++) ledgerQaTurn(log, `b${n}`, 10, 10);
      return log;
    };
    const fire = async (
      log: SessionLog,
      adjustedEnd: number,
    ): Promise<{ ranges: { start: number; end: number }[]; fallbacks: number }> => {
      const rig = makeRig(['摘要'], {
        config: { cooldownMs: 0, tailKeep: 6 },
        onBeforeCompact: async (input) => ({
          value: { ...input, plan: { start: input.plan.start, end: adjustedEnd } },
        }),
      });
      const before = log.events().length;
      rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
      await rig.service.drain();
      return {
        ranges: rangesOfBlock(log, before),
        fallbacks: log
          .events()
          .slice(before)
          .filter((event) => event.type === 'compaction/fallback').length,
      };
    };
    // 子形二（末 turn/end 形）：首块〔5..29〕——调整终点 28（turn/end）：其后零投影尾〔计量笔〕直通块首、
    // 载体@31 在原案终点 29 之外 → 进到块首前一位 29（恒不越过原案终点）；载体留待
    const tail = build('s-adjust-guard-tail');
    const first = planSegment({ events: tail.events(), messages: tail.projection(), tailKeep: 6 })!;
    expect(first.ranges).toEqual([{ start: 5, end: 29 }]);
    const tailResult = await fire(tail, 28);
    expect(tailResult.fallbacks).toBe(0);
    expect(tailResult.ranges).toEqual([{ start: 5, end: 29 }]);
    expect(tail.projection().some((message) => message.seq === 31)).toBe(true); // 链首载体留待（外缘之外）
    // 子形一 / 链形：首块落账 + 4 轮 → 宿主原案〔30..33〕〔34..T〕（o1 块首段连环 o2 载体）
    const chain = build('s-adjust-guard-chain');
    const chainRig = makeRig(['摘要'], { config: { cooldownMs: 0, tailKeep: 6 } });
    chainRig.service.handleRunSettled({ log: chain, usage: FIRE_USAGE });
    await chainRig.service.drain();
    for (let n = 1; n <= 4; n++) ledgerQaTurn(chain, `c${n}`, 10, 10);
    const chainHost = planSegment({ events: chain.events(), messages: chain.projection(), tailKeep: 6 })!;
    expect(chainHost.ranges[0]).toEqual({ start: 30, end: 33 });
    // 调整终点 = 块首（30）→ 终点收到载体@31（载体在原案终点内）
    const tear = await fire(chain, 30);
    expect(tear.fallbacks).toBe(0);
    expect(tear.ranges).toEqual([{ start: 30, end: 31 }]);
    // 链形：调整终点 = o1 载体@31 → 守卫只进到最近块首（o2）的前一位 = 31（终点已在块首前一位）；o2 载体留待
    const mid = build('s-adjust-guard-mid');
    const midRig = makeRig(['摘要'], { config: { cooldownMs: 0, tailKeep: 6 } });
    midRig.service.handleRunSettled({ log: mid, usage: FIRE_USAGE });
    await midRig.service.drain();
    for (let n = 1; n <= 4; n++) ledgerQaTurn(mid, `c${n}`, 10, 10);
    const midHost = planSegment({ events: mid.events(), messages: mid.projection(), tailKeep: 6 })!;
    expect(midHost.ranges[0]).toEqual({ start: 30, end: 33 });
    const midResult = await fire(mid, 31);
    expect(midResult.ranges).toEqual([{ start: 30, end: 31 }]);
    expect(mid.projection().some((message) => message.seq === 33)).toBe(true); // 更后的链载体留待（调整外缘之外）
    // 调整终点 = o2 块首@32 → 终点收到 o2 载体@33
    const second = build('s-adjust-guard-second');
    const secondRig = makeRig(['摘要'], { config: { cooldownMs: 0, tailKeep: 6 } });
    secondRig.service.handleRunSettled({ log: second, usage: FIRE_USAGE });
    await secondRig.service.drain();
    for (let n = 1; n <= 4; n++) ledgerQaTurn(second, `c${n}`, 10, 10);
    const secondResult = await fire(second, 32);
    expect(secondResult.ranges).toEqual([{ start: 30, end: 33 }]);
  });

  it('预算 × 调整收窄外缘 × 暂存兑现三组合：阈值路预算案（多区间）→ 监听器收窄外缘 → 摘要期间起跑 run 暂存（携调整后的预算案）→ 结算拍兑现整块（区间 = 调整案、零重算、恰一次摘要调用）', async () => {
    let busy = false;
    const calls: string[] = [];
    let parked: { ranges: unknown } | undefined;
    const channel: SummaryChannel = {
      complete: async (request) => {
        calls.push(request.prompt);
        busy = true; // 摘要期间起跑 run
        return { text: validSummary('摘要') };
      },
    };
    const service = createCompactionService({
      channel,
      now: () => 1_000,
      warn: () => undefined,
      config: { cooldownMs: 0, tailKeep: 4 },
      contextWindowOf: () => 64_000,
      isBusy: () => busy,
      onBeforeCompact: async (input) => {
        parked = { ranges: input.plan.ranges };
        const ranges = input.plan.ranges!;
        return { value: { ...input, plan: { start: ranges[0]!.start, end: ranges.at(-1)!.end - 2 } } };
      },
    });
    const log = eQaLog('s-budget-adjust-park', 60);
    const projection = log.projection();
    service.handleRunSettled({ log, usage: { input: 100_000, contextWindow: 64_000 } }); // 判阈 + 预算案 + 调整 + 摘要 → 暂存
    await service.drain();
    expect(log.events().filter((event) => event.type.startsWith('compaction/'))).toEqual([]); // durable 零事件
    expect(calls).toHaveLength(1);
    const budgetRanges = parked!.ranges as { start: number; end: number }[];
    expect(budgetRanges.length).toBeGreaterThanOrEqual(1);
    expect(unionTokensOf(unionMessagesOf(projection, budgetRanges))).toBeLessThanOrEqual(
      Math.floor(64_000 * UNION_BUDGET_RATIO),
    );
    busy = false;
    const before = log.events().length;
    service.handleRunSettled({ log, usage: { input: 1, contextWindow: 200_000 } }); // 结算拍：兑现（below 不再触发）
    await service.drain();
    const written = rangesOfBlock(log, before);
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    expect(calls).toHaveLength(1); // 零重算、零新摘要调用
    // 兑现 = 暂存件所携案原样落账（调整后的预算案——末区间终点 = 调整外缘）
    expect(written).toEqual([
      ...budgetRanges.slice(0, -1),
      { start: budgetRanges.at(-1)!.start, end: budgetRanges.at(-1)!.end - 2 },
    ]);
  });

  it('调整案干跑不过 → 归「非法调整」既有律（05 §2.1 五步骨架续二：逐区间正门干跑任一不过 = 忽略该调整 + compaction/fallback{stage:rejected} + 宿主原案续跑）：调整起点落轮次中段（assistant 位——界内、有素材、起点未对齐）→ 拒绝且区间文本定位到具体区间', async () => {
    const log = eQaLog('s-adjust-gate-reject', 8);
    const host = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 4 })!;
    expect(host.ranges).toHaveLength(1); // 宿主原案单区间
    const [range] = host.ranges as [{ start: number; end: number }];
    // 夹具自证：S 位 = turn 单元首位 user/message；S+2 = assistant/message 位（界内、有素材、非对齐位）
    expect(log.events()[range.start]!.type).toBe('user/message');
    expect(log.events()[range.start + 2]!.type).toBe('assistant/message');
    const rig = makeRig(['原案摘要'], {
      config: { cooldownMs: 0, tailKeep: 4 },
      onBeforeCompact: async (input) => ({
        value: { ...input, plan: { start: range.start + 2, end: range.end } },
      }),
    });
    const before = log.events().length;
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const fallbacks = log.events().filter((event) => event.type === 'compaction/fallback');
    expect(fallbacks).toHaveLength(1);
    expect(fallbacks[0]!.data).toMatchObject({ source: 'host', stage: 'rejected' });
    const error = String((fallbacks[0]!.data as { error: string }).error);
    expect(error).toContain('未过会话正门干跑');
    expect(error).toContain(`区间 #1 [${range.start + 2},`);
    // 宿主原案续跑：落账区间 = 宿主原案、块 completed、零失败 warn
    expect(rangesOfBlock(log, before)).toEqual(host.ranges);
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    expect(rig.warns.filter((message) => message.startsWith('[COMPACTION_FAILED]'))).toEqual([]);
  });

  it('调整起点落在后续区间起点 → 前导区间整体在外缘之外被剔除、余段原样生效、零 fallback（裁剪 = 收窄外缘——区间表只裁不重排）', async () => {
    const log = eQaLog('s-adjust-later-range', 6);
    failedTail(log); // 让位孔（失败轮蒙布）——孔两侧两区间
    for (let n = 1; n <= 6; n++) ledgerQaTurn(log, `b${n}`);
    const host = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 4 })!;
    expect(host.ranges).toHaveLength(2); // 夹具自证：两区间案
    const [first, second] = host.ranges as [{ start: number; end: number }, { start: number; end: number }];
    const rig = makeRig(['摘要'], {
      config: { cooldownMs: 0, tailKeep: 4 },
      onBeforeCompact: async (input) => ({
        value: { ...input, plan: { start: second.start, end: input.plan.end } },
      }),
    });
    const before = log.events().length;
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.events().filter((event) => event.type === 'compaction/fallback')).toEqual([]);
    expect(rangesOfBlock(log, before)).toEqual([second]);
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    // 前导区间的消息仍在投影（未被并入素材）
    expect(log.projection().some((message) => message.seq >= first.start && message.seq <= first.end)).toBe(true);
  });
});
