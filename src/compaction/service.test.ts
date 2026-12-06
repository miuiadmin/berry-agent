/**
 * compaction/service 测试 — 编排面全编舞（05 §2.1 五步两事件形 + 防抖三件 +
 * 全局串行 + §2.3 溢出三值；迭代链；空闲逐出帽）。
 *
 * 纪律：SessionLog 全真（session 件）；摘要通道是注入面（结构注入的假件——
 * 纪录/可编程/屏障，非被测机制的替身）；无模型层。
 */
import { describe, it, expect } from 'vitest';
import { SessionLog, splitCharCounts, type ProjectedMessage } from '../session/index.js';
import { createCompactionService, type CompactionServiceOptions } from './service.js';
import { DEFAULT_COMPACTION_CONFIG, type SummaryChannel } from './types.js';
import { estimateTokensOf, planSegment, prepareTranscript, SUMMARY_PREFIX } from './policy.js';

/* ---------------- 测试构造件 ---------------- */

/** 可编程摘要通道：脚本项 = 文本 | Error（失败） | Promise（屏障——放行前阻塞） */
function makeChannel(scripts: (string | Error | Promise<void>)[] = []) {
  const calls: { prompt: string; maxChars: number; sessionId?: string }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const channel: SummaryChannel = {
    complete: async (request) => {
      calls.push({ ...request });
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        const item = scripts.length > 0 ? scripts.shift() : `摘要#${calls.length}`;
        if (item instanceof Error) throw item;
        if (item instanceof Promise) await item; // 屏障：排队/在飞编舞的控制面
        const text = typeof item === 'string' ? item : `摘要#${calls.length}`;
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
    const rig = makeRig(['压缩完成摘要'], { config: { fallbackWindowTokens: 10_000 } });
    const log = chineseLog();
    const expected = estimateTokensOf(log.projectedCharCounts());
    // 夹具自证：分道估算越过触发线、修前单道 chars/4 未越（10K 窗 × 50% = 5K 触发线）
    const { thresholdRatio } = DEFAULT_COMPACTION_CONFIG;
    expect(expected / 10_000).toBeGreaterThanOrEqual(thresholdRatio);
    expect(Math.ceil(log.projectedChars() / 4) / 10_000).toBeLessThan(thresholdRatio);
    rig.service.handleRunSettled({ log }); // 不携真值 → 估算路
    await rig.service.drain();
    const start = log.events().find((event) => event.type === 'compaction/start');
    expect(start?.data).toMatchObject({
      reason: 'threshold',
      basis: 'estimate',
      estTokens: expected,
      effectiveWindow: 10_000,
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
        `${SUMMARY_PREFIX} 压缩完成摘要\n\n` +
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

  it('判据兜底路：无真值时 chars/4 估算触发，basis=estimate 落账', async () => {
    const rig = makeRig(['兜底摘要'], { config: { fallbackWindowTokens: 100 } }); // 小窗让小投影达阈
    const log = sixTurnLog();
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
        `${SUMMARY_PREFIX} 溢出摘要\n\n` +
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

  it('对账锚只认 completed（failed 形）：等待期阈值路 end{failed} 不算他路已缩量——溢出腿诚实亲自尝试并报败（修前假阳性 compacted 烧掉重试名额）', async () => {
    const rig = makeRig([new Error('阈值路通道败'), new Error('溢出路通道也败')]);
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE }); // T1 阈值任务先入队（FIFO——同步紧随，锚仍 -1）
    const outcome = await rig.service.compactForOverflow(log); // T2 排 T1 后
    expect(outcome).toBe('failed'); // 修前：T1 落 end{failed} 推进锚 → 假阳性 'compacted'（红）
    expect(rig.calls).toHaveLength(2); // 修前 1——溢出腿亲自尝试压缩（非坐享其成）
    expect(log.eventsOfType('compaction/surface')).toHaveLength(0); // 全程零遮蔽——缩量从未达成
    const ends = log.eventsOfType('compaction/end');
    expect(ends).toHaveLength(2); // T1/T2 各落一条 end{failed}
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
              return { text: '插件产出的摘要' };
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
              return { text: '接管摘要' };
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
        return { text: '超时回落摘要' };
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
      async () => ({ text: '成功复位' }),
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
          return { text: 'provider 摘要' };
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
          return { text: 'provider 摘要' };
        },
      }),
      onBeforeCompact: async (input) => ({
        value: { ...input, takeover: { pluginId: 'taker', summarize: async () => ({ text: '接管摘要' }) } },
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
          return { text: 'provider 顶上摘要' };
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
    // sixTurnLog 区间 ≈ 1k 字符 → maxChars = min 帽 2000 → 两倍线 4000；产物 5000 超线
    const rig = makeRig(['z'.repeat(5_000)]);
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
  /** 遮蔽区间素材（三路同一规划器 planSegment——溢出路 / 手动路定案形；无合法段 = 夹具自证失败） */
  function occludedOf(log: SessionLog): readonly ProjectedMessage[] {
    const plan = planSegment({
      events: log.events(),
      messages: log.projection(),
      tailKeep: DEFAULT_COMPACTION_CONFIG.tailKeep,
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

  it('三路对照（同一入参大头素材、同一预算）：溢出路 stage=results-stripped reason=overflow（toolResult 侧入参副本 / 审计位不进 prompt）；阈值路 / 手动路 stage=exhausted reason=threshold / reason=manual（级④〔含 (i)〕不触发——副本仍在场）', async () => {
    const probe = writeCallLog(12, 40_000, 's-probe');
    const { budget, t3, tStrip } = stripOnlyBudget(occludedOf(probe));
    // 夹具自证：三级耗尽仍超、仅施 (i) 即入
    expect(t3).toBeGreaterThan(budget);
    expect(tStrip).toBeLessThanOrEqual(budget);
    const occluded = occludedOf(probe);
    const callIds = occluded.flatMap((m) => (m.type === 'toolResult' ? [Number(m.toolCallId.slice(3))] : []));
    expect(callIds.length).toBeGreaterThan(4); // 素材含多轮调用（head / tail 切除后）
    for (const callId of callIds) expect(pathCount(JSON.stringify(occluded), callId)).toBe(3); // 三级耗尽形的副本在场数

    // 溢出路：(i) 单独达标
    const overflowLog = writeCallLog(12, 40_000, 's-route-overflow');
    const rigOverflow = makeRig(['溢出路摘要'], { config: { materialBudgetTokens: budget } });
    expect(await rigOverflow.service.compactForOverflow(overflowLog)).toBe('compacted');
    expect(overflowLog.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    const warnOverflow = degradedOf(rigOverflow);
    expect(warnOverflow).toContain('stage=results-stripped');
    expect(warnOverflow).toContain('reason=overflow');
    const promptOverflow = rigOverflow.calls[0]!.prompt;
    for (const callId of callIds) expect(pathCount(promptOverflow, callId)).toBe(1); // toolResult 侧副本已剥
    expect(promptOverflow).not.toContain('sha256:'); // 审计位已剥
    expect(promptOverflow).not.toContain('旧消息折叠占位'); // 零条消息被折

    // 阈值路：级④〔含 (i)〕不触发——exhausted 照发三级处置后的素材
    const thresholdLog = writeCallLog(12, 40_000, 's-route-threshold');
    const rigThreshold = makeRig(['阈值路摘要'], { config: { materialBudgetTokens: budget } });
    rigThreshold.service.handleRunSettled({ log: thresholdLog, usage: FIRE_USAGE });
    await rigThreshold.service.drain();
    expect(thresholdLog.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    const warnThreshold = degradedOf(rigThreshold);
    expect(warnThreshold).toContain('stage=exhausted');
    expect(warnThreshold).toContain('reason=threshold');
    const promptThreshold = rigThreshold.calls[0]!.prompt;
    for (const callId of callIds) expect(pathCount(promptThreshold, callId)).toBe(3); // 副本仍在场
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
    for (const callId of callIds) expect(pathCount(promptManual, callId)).toBe(3);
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
