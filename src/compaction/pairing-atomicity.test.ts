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
 * 纪律：SessionLog 全真（session 件）；摘要通道是注入面（可编程假件）。日志夹具
 * 取真实驱动的落账形（conversation/wiring：user/message 先落、后起 turn；工具批
 * 延续轮不另起 durable turn；assistant 落账后紧跟其 tool/call，结果到账落
 * tool/result）。标记一律为本件自造的固定串（不涉模型生成文本）。
 */
import { describe, expect, it } from 'vitest';
import { SessionLog } from '../session/index.js';
import { endCutsToolPairing, planSegment } from './policy.js';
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

/** 可编程摘要通道（计数 + 可注入失败） */
function makeChannel(failWith?: Error) {
  const calls: { prompt: string }[] = [];
  const channel: SummaryChannel = {
    complete: async (request) => {
      calls.push({ prompt: request.prompt });
      if (failWith !== undefined) throw failWith;
      return { text: `摘要#${calls.length}` };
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

  it('调整案切断配对 → 干跑不过 → 并入非法调整律：fallback(rejected) + 宿主原案续跑完成', async () => {
    const dense = toolDenseLog();
    const host = planSegment({ events: dense.events(), messages: dense.projection(), tailKeep: 6 })!;
    const anchor = tailAnchorOf(dense, 6); // tail 锚 = 第 2 步的工具结果消息
    expect(anchor.type).toBe('toolResult');
    expect(host.end).toBeLessThan(anchor.seq); // 断言面非空洞：宿主原案已避开配对禁区
    const dispatched: { start: number; end: number }[] = [];
    const rig = makeRig({
      onBeforeCompact: async (input) => {
        dispatched.push({ start: input.plan.start, end: input.plan.end });
        // 调整案 = 宿主原案界内的子区间、终点收在首步 assistant 与其结果之间（切断配对）
        return { value: { ...input, plan: { ...input.plan, end: host.end - 1 } } };
      },
    });
    rig.service.handleRunSettled({ log: dense, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(dispatched).toEqual([{ start: host.start, end: host.end }]); // 宿主原案在派发之前已过干跑
    const fallbacks = dense.events().filter((event) => event.type === 'compaction/fallback');
    expect(fallbacks).toHaveLength(1);
    expect(fallbacks[0]!.data).toMatchObject({ stage: 'rejected', source: 'host' });
    expect(String((fallbacks[0]!.data as { error: string }).error)).toContain('未过会话正门干跑');
    expect(String((fallbacks[0]!.data as { error: string }).error)).toContain('tool 配对被切断');
    // 宿主原案续跑完成（终值 = 原案；摘要通道只调一次）
    expect(tailTypes(dense, 4)).toEqual(['compaction/start', 'user/message', 'compaction/surface', 'compaction/end']);
    expect(dense.events().findLast((event) => event.type === 'compaction/surface')!.surfaceOp).toEqual({
      op: 'replace',
      start: host.start,
      end: host.end,
    });
    expect(dense.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    expect(rig.calls).toHaveLength(1);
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
    // 孤儿闭段对（vetoed 的 start + end 两件）：end 前一位不是 surface——不设第四形
    const orphan = build((log) => {
      log.append('compaction/start', { reason: 'threshold', willRetry: true });
      log.append('compaction/end', { reason: 'vetoed' });
      qaTurn(log, '三');
    });
    expect(occludeFrom(orphan, 10, 10)).toMatchObject({ code: 'SESSION_SURFACE_OP_INVALID' });
    // 恢复合成的 end{aborted}（无遮蔽指令在前）——不设第四形
    const aborted = build((log) => {
      log.append('compaction/end', { reason: 'aborted' });
      qaTurn(log, '三');
    });
    expect(occludeFrom(aborted, 9, 9)).toMatchObject({ code: 'SESSION_SURFACE_OP_INVALID' });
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
