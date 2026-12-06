/**
 * compaction/policy 测试 — 策略面纯函数（05 §2.1：阈值判据双源 / 区间规划三则 /
 * 摘要预算字符制 / 迭代链提取 / 提示词五段 / 冷却）。
 *
 * 纪律：SessionLog 全真（session 件——纯内存缺省）；无 mock。
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { SessionLog, splitCharCounts, type ProjectedCharCounts, type ProjectedMessage } from '../session/index.js';
import {
  DEFAULT_COMPACTION_CONFIG,
  type SessionBeforeCompactInput,
  type SegmentPlan,
  type SegmentRange,
} from './types.js';
import {
  HAN_CHARS_PER_TOKEN,
  MAX_SEGMENT_RANGES,
  SUMMARY_PREFIX,
  UNION_BUDGET_RATIO,
  buildSummaryPrompt,
  endCutsToolPairing,
  estimateTokensOf,
  evaluateThreshold,
  fitRangesToUnionBudget,
  guardEndAgainstBlockHead,
  inCooldown,
  normalizeSegmentEnd,
  planFromRange,
  planFromRanges,
  planSegment,
  prepareTranscript,
  previousSummaryText,
  summaryBudgetFor,
  type MaterialMessage,
  type MaterialStage,
} from './policy.js';

/** 组装纯内存会话日志（无 onAppend——热路径零 I/O 缺省） */
function makeLog(sessionId = 's-test'): SessionLog {
  return new SessionLog({ sessionId });
}

/** 追加一轮完整对话（turn/start → user → assistant → turn/end），返回 user 事件 seq */
function addTurn(log: SessionLog, userText: string, assistantText = `答:${userText}`): number {
  log.append('turn/start', {});
  const user = log.append('user/message', { content: userText, source: 'user' });
  log.append('assistant/message', { content: [{ type: 'text', text: assistantText }] });
  log.append('turn/end', { reason: 'completed' });
  return user.seq;
}

/** 六轮日志（12 条投影消息——tailKeep 6 下的常规规划夹具） */
function sixTurnLog(): SessionLog {
  const log = makeLog();
  for (let i = 1; i <= 6; i++) addTurn(log, `任务指令 ${i}`);
  return log;
}

const CFG = DEFAULT_COMPACTION_CONFIG;

/* ---------------- 阈值判定（真 token 主判 / 字符兜底） ---------------- */

describe('evaluateThreshold', () => {
  it('真值主判：usage input 达窗口 50% 触发、basis=usage、真窗口生效', () => {
    const fire = evaluateThreshold({
      usageTokens: 100_000,
      contextWindow: 200_000,
      projectedChars: { han: 0, other: 1 },
      config: CFG,
    });
    expect(fire).toMatchObject({ basis: 'usage', estTokens: 100_000, effectiveWindow: 200_000, fire: true });
    const notYet = evaluateThreshold({
      usageTokens: 99_999,
      contextWindow: 200_000,
      projectedChars: { han: 0, other: 1 },
      config: CFG,
    });
    expect(notYet?.fire).toBe(false);
  });

  it('无真值走估算兜底：chars/4 换算 vs fallbackWindowTokens，basis=estimate', () => {
    // 400_000 字符 / 4 = 100_000 token ≥ 50% × 200_000 → 触发
    const fire = evaluateThreshold({ usageTokens: null, projectedChars: { han: 0, other: 400_000 }, config: CFG });
    expect(fire).toMatchObject({ basis: 'estimate', estTokens: 100_000, effectiveWindow: 200_000, fire: true });
    const notYet = evaluateThreshold({ usageTokens: null, projectedChars: { han: 0, other: 399_996 }, config: CFG }); // ceil→99_999 < 100_000
    expect(notYet?.fire).toBe(false);
  });

  it('真值可用时不猜：投影字符再大也不改判（换算不稳定，真值优先）', () => {
    const verdict = evaluateThreshold({
      usageTokens: 10,
      contextWindow: 200_000,
      projectedChars: { han: 0, other: 9_999_999 },
      config: CFG,
    });
    expect(verdict).toMatchObject({ basis: 'usage', estTokens: 10, fire: false });
  });

  it('空会话（无真值且投影为零）→ null：无从判阈', () => {
    expect(evaluateThreshold({ usageTokens: null, projectedChars: { han: 0, other: 0 }, config: CFG })).toBeNull();
  });
});

/* ---------------- 区间规划三则（head turn / tail 条 / 最小条数） ---------------- */

describe('planSegment', () => {
  it('常规：head 保首个完整 turn（start=首 turn/end+1 且对齐 turn/start）、tail 保末 6 条、end 不越界', () => {
    const log = sixTurnLog();
    const plan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: CFG.tailKeep })!;
    // 六轮各 4 事件：turn i 的 user seq = 4i+1。tail 6 条 = messages[6..11]，锚 = u4(seq13)
    // → end = min(boundary 23, 12) = 12；head = 首 turn/end(3)+1 = 4（events[4]=turn/start）
    expect(plan.start).toBe(4);
    expect(plan.end).toBe(12);
    expect(plan.occludedMessages).toBe(4); // u2/a2/u3/a3（turn 1-2 的消息）
    // 区间外保留：首 turn 消息（seq 1/2）与 tail（seq 13 起）不遮
    const occludedSeqs = new Set(plan.occluded.map((m) => m.seq));
    expect(occludedSeqs.has(1)).toBe(false);
    expect(occludedSeqs.has(13)).toBe(false);
    // 字符尺与 fold 同源（逐消息 JSON 长度和）
    expect(plan.occludedChars).toBe(plan.occluded.reduce((sum, m) => sum + JSON.stringify(m).length, 0));
  });

  it('无闭合 turn → null（boundary = -1：全进行中日志无可压区间）', () => {
    const log = makeLog();
    log.append('turn/start', {});
    for (let i = 0; i < 10; i++) log.append('user/message', { content: `进行中 ${i}`, source: 'user' });
    // 10 条消息 ≥ tailKeep+2，但无 turn/end → 边界缺失诚实跳过
    expect(planSegment({ events: log.events(), messages: log.projection(), tailKeep: CFG.tailKeep })).toBeNull();
  });

  it('最小条数保护：投影不足 tailKeep+2 条 → null；够放时中段按余量遮', () => {
    const log = makeLog();
    addTurn(log, 'a');
    addTurn(log, 'b');
    addTurn(log, 'c'); // 6 条消息 < 4+2? 否——6=6 过计数闸，但 head 整 turn 占 2 条 → 中段空
    expect(planSegment({ events: log.events(), messages: log.projection(), tailKeep: 6 })).toBeNull();
    expect(planSegment({ events: log.events(), messages: log.projection(), tailKeep: 5 })).toBeNull(); // head2+tail5=7>6
    addTurn(log, 'd'); // 8 条消息：head2 + tail4 + 中段2
    expect(planSegment({ events: log.events(), messages: log.projection(), tailKeep: 4 })!.occludedMessages).toBe(2);
  });

  it('续接：既有遮蔽 → start 紧接上次遮蔽终点（对齐律第三形，不看该位事件类型）', () => {
    const log = sixTurnLog();
    const first = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 6 })!;
    // 手工落一份遮蔽指令（正门——服务五步之外的直接夹具）
    const seqs: number[] = [];
    for (let seq = first.start; seq <= first.end; seq++) seqs.push(seq);
    const summary = log.append('user/message', { content: `${SUMMARY_PREFIX} 首摘要`, source: 'compaction' });
    seqs.push(summary.seq);
    log.appendWithSurfaceOp(
      'compaction/surface',
      { summarySeq: summary.seq, occludedMessages: first.occludedMessages, occludedChars: first.occludedChars },
      { op: 'replace', start: first.start, end: first.end },
      seqs,
    );
    // 追加三轮新对话后二次规划：start = 上次 end + 1
    for (let i = 7; i <= 9; i++) addTurn(log, `续接指令 ${i}`);
    const second = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 6 });
    expect(second).not.toBeNull();
    expect(second!.start).toBe(first.end + 1);
    // 载体规避（防嵌套律规划面推论——修前必红）：终点收在前次指令载体（seq 25）之前
    expect(second!.end).toBe(24);
    expect(second!.end).toBeLessThan(25);
  });

  it('裸消息流（无 turn 骨架）→ head 对齐验证失败 → null（诚实跳过不规则日志）', () => {
    const log = makeLog();
    for (let i = 0; i < 10; i++) log.append('user/message', { content: `裸消息 ${i}`, source: 'user' });
    expect(planSegment({ events: log.events(), messages: log.projection(), tailKeep: 6 })).toBeNull();
  });

  it('tail 窗压过 turn 边界（大进行中轮）→ end 收在最近完整 turn 边界', () => {
    const log = sixTurnLog();
    // 进行中第七轮：追加多条消息（不闭合）——tail 锚被推后越过 boundary
    log.append('turn/start', {});
    for (let i = 0; i < 8; i++) log.append('user/message', { content: `进行中 ${i}`, source: 'user' });
    const boundary = log.lastClosedBoundary(); // 23（第六轮 turn/end）
    const plan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 6 });
    expect(plan).not.toBeNull();
    expect(plan!.end).toBe(boundary);
  });

  it('真实 driver 形（user/message 前置于 turn/start——提交先落消息后起 turn）→ 首遮蔽起点落在 turn/end 后一位即 turn 单元首位，可规划（U4-3 集成勘正回归锁——原「该位须是 turn/start」在真实日志形下永假，阈值路生产从未可规划）', () => {
    const log = makeLog();
    for (let i = 1; i <= 6; i++) {
      log.append('user/message', { content: `任务指令 ${i}`, source: 'user' });
      log.append('turn/start', {});
      log.append('assistant/message', { content: [{ type: 'text', text: `答:${i}` }] });
      log.append('turn/end', { reason: 'completed' });
    }
    // 0 基：turn k = user(4k-4) / turn/start(4k-3) / assistant(4k-2) / turn/end(4k-1)
    // 首遮蔽 start = 首 turn/end(3) + 1 = 4（turn2 的 user 位——turn 单元首位）
    // tailKeep 6 → tailAnchor = messages[6] = turn4 user(12) → end = 11
    const plan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 6 });
    expect(plan).toMatchObject({ start: 4, end: 11, occludedMessages: 4 });
    // 遮蔽后的续接规划：start 紧接上次遮蔽终点（11+1=12，turn4 user 位）同形可规划
    const summary = log.append('user/message', { content: `${SUMMARY_PREFIX} 首摘要`, source: 'compaction' });
    const seqs: number[] = [];
    for (let seq = plan!.start; seq <= plan!.end; seq++) seqs.push(seq);
    seqs.push(summary.seq);
    log.appendWithSurfaceOp(
      'compaction/surface',
      { summarySeq: summary.seq, occludedMessages: plan!.occludedMessages, occludedChars: plan!.occludedChars },
      { op: 'replace', start: plan!.start, end: plan!.end },
      seqs,
    );
    const next = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 4 });
    expect(next).toMatchObject({ start: 12, end: 17 });
  });
});

/* ---------------- 压缩批 E 契约（05 §2.1 区间规划防嵌套段行尾 2026-12-06 批注线面句——续接完整性律：多区间单块压缩） ---------------- */

describe('压缩批 E 契约：SegmentRange / SegmentPlan 外缘与区间表 / 两常量 / 钩子载荷类型', () => {
  it('SegmentRange = { start, end }（事件 seq 闭区间）；planFromRanges：ranges 按 seq 升序、start / end = 外缘、occluded = 各区间并集按 seq 序、规模两件 = 合计（修前红：planFromRanges 不存在）', () => {
    const log = sixTurnLog(); // 投影消息 seq = 1/2/5/6/9/10/13/14/17/18/21/22
    const messages = log.projection();
    const plan = planFromRanges(
      [
        { start: 17, end: 17 },
        { start: 9, end: 10 },
        { start: 1, end: 2 },
      ],
      messages,
    );
    // 入参乱序——产物区间表恒按 seq 升序；入参不被改写（纯函数）
    expect(plan.ranges).toEqual([
      { start: 1, end: 2 },
      { start: 9, end: 10 },
      { start: 17, end: 17 },
    ]);
    // 外缘只作端点位：首区间起点 / 末区间终点（区间之间可夹孔）
    expect(plan.start).toBe(1);
    expect(plan.end).toBe(17);
    // 并集按 seq 序——外缘之内不在任何区间内的消息（seq 5/6/13/14）不入素材
    expect(plan.occluded.map((m) => m.seq)).toEqual([1, 2, 9, 10, 17]);
    expect(plan.occludedMessages).toBe(5);
    expect(plan.occludedChars).toBe(plan.occluded.reduce((sum, m) => sum + JSON.stringify(m).length, 0));
  });

  it('单区间退化形：planFromRange(start, end) = planFromRanges([{ start, end }])——ranges.length === 1（首次压缩与一切无孔形零变；修前红：SegmentPlan 无 ranges 位）', () => {
    const messages = sixTurnLog().projection();
    const single = planFromRange(4, 12, messages);
    expect(single.ranges).toEqual([{ start: 4, end: 12 }]);
    expect(single).toEqual(planFromRanges([{ start: 4, end: 12 }], messages));
    expect(single.start).toBe(4);
    expect(single.end).toBe(12);
    expect(single.occluded.map((m) => m.seq)).toEqual([5, 6, 9, 10]);
  });

  it('规范常量：区间上限 MAX_SEGMENT_RANGES = 64、并集预算系数 UNION_BUDGET_RATIO = 0.6（修前红：两常量不存在）', () => {
    expect(MAX_SEGMENT_RANGES).toBe(64);
    expect(UNION_BUDGET_RATIO).toBe(0.6);
  });

  it('钩子载荷 plan 类型 = Pick<SegmentPlan, start | end> 与只读可选的 ranges / occluded / 规模两件（编译期锁——tsc 门禁执法：对象字面量构造调整值只需 start / end；并集与区间表经可选位读；start / end 只读）', () => {
    // 字面量构造调整值（监听器 `next({ ...value, plan: { start, end } })`）——不因 ranges 必填而类型层破坏
    const literal: SessionBeforeCompactInput['plan'] = { start: 4, end: 12 };
    // 可选位读（运行期恒在场、类型面可选——监听器读并集与区间表走可选位）
    const ranges: readonly SegmentRange[] | undefined = literal.ranges;
    const occluded: readonly ProjectedMessage[] | undefined = literal.occluded;
    const messages: number | undefined = literal.occludedMessages;
    const chars: number | undefined = literal.occludedChars;
    expect([ranges, occluded, messages, chars]).toEqual([undefined, undefined, undefined, undefined]);
    // 只读位（类型层——下方赋值须被 tsc 拒；箭头体永不执行，运行期零副作用）
    () => {
      // @ts-expect-error start / end 只读——调整必新建对象（改写必新建对象律）
      literal.start = 5;
      // @ts-expect-error 同上
      literal.end = 6;
    };
  });
});

/* ---------------- 遮蔽来源区分（llm/retry 遮蔽 ≠ 压缩前沿） ---------------- */

describe('planSegment 遮蔽来源区分（llm/retry 不推前沿）', () => {
  /**
   * 中段 retry 遮蔽日志（真实 driver 落账序）：3 轮 + 第 2 轮失败尾经
   * occludeFailedTail 遮蔽（llm/retry 载体正门 retry 形）+ 再 3 轮。返回遮蔽
   * 区间与载体位供断言。seq 布局：t1=0..3；t2 失败形 ts4/u5/尸体a6/te7；
   * retry 载体@8 遮 [6,7]；t3..t5 = 9..20。
   */
  function logWithMidRetryOcclusion(): { log: SessionLog; retryStart: number; retryEnd: number; carrierSeq: number } {
    const log = makeLog();
    addTurn(log, 't1');
    log.append('turn/start', {});
    log.append('user/message', { content: '会失败的指令', source: 'user' });
    const corpse = log.append('assistant/message', {
      content: [{ type: 'text', text: '半截输出' }],
      stopReason: 'error',
      errorMessage: 'network reset',
    });
    log.append('turn/end', { reason: 'error' });
    const retryStart = corpse.seq;
    const retryEnd = log.events().length - 1; // retry 形尾 = 追加时点高水位
    const seqs: number[] = [];
    for (let s = retryStart; s <= retryEnd; s++) seqs.push(s);
    const carrier = log.appendWithSurfaceOp(
      'llm/retry',
      { attempt: 1, maxAttempts: 5, delayMs: 1000, phase: 'scheduled', reason: 'transient' },
      { op: 'replace', start: retryStart, end: retryEnd },
      seqs,
    );
    addTurn(log, 't3');
    addTurn(log, 't4');
    addTurn(log, 't5');
    return { log, retryStart, retryEnd, carrierSeq: carrier.seq };
  }

  it('遮蔽前区段仍可规划：start 落 head 前沿（不推到 retry 区间后）、终点并集避让收在区间前（修前 start 跳到载体后 → 前段搁浅 null）', () => {
    const { log, retryStart } = logWithMidRetryOcclusion();
    const plan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 6 });
    expect(plan).not.toBeNull(); // 修前：start 跳到载体@8 之后 → 区间 [9,9] 无投影消息 → null（红）
    expect(plan!.start).toBe(4); // head 前沿 = 首 turn/end(3)+1——retry 遮蔽不推前沿
    expect(plan!.end).toBe(retryStart - 1); // 终点收在 retry 遮蔽区间之前（并集避让）
    expect(plan!.occludedMessages).toBe(1); // [4,5]：t2 的 turn/start + user 消息
  });

  it('规划产物过正门：plan 与 retry 遮蔽区间不相交 → appendWithSurfaceOp 放行（并集避让实证——若 plan 越进 retry 区间此处必炸）', () => {
    const { log } = logWithMidRetryOcclusion();
    const plan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 6 })!;
    const summary = log.append('user/message', { content: `${SUMMARY_PREFIX} 补压摘要`, source: 'compaction' });
    const seqs: number[] = [];
    for (let s = plan.start; s <= plan.end; s++) seqs.push(s);
    seqs.push(summary.seq);
    // 正门执法（防嵌套/不二次遮蔽拒相交区间）：放行即证规划终点已避让 retry 区间
    const surface = log.appendWithSurfaceOp(
      'compaction/surface',
      { summarySeq: summary.seq, occludedMessages: plan.occludedMessages, occludedChars: plan.occludedChars },
      { op: 'replace', start: plan.start, end: plan.end },
      seqs,
    );
    expect(surface.surfaceOp).toEqual({ op: 'replace', start: plan.start, end: plan.end });
  });

  it('压缩前沿续接不受 retry 遮蔽干扰：先真压缩、后 retry 遮蔽 → 再规划 start 紧接 compaction/surface 终点（终点收在前次载体前）', () => {
    const log = sixTurnLog();
    const first = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 6 })!; // [4,12]
    const summary = log.append('user/message', { content: `${SUMMARY_PREFIX} 首摘要`, source: 'compaction' });
    const seqs: number[] = [];
    for (let s = first.start; s <= first.end; s++) seqs.push(s);
    seqs.push(summary.seq);
    log.appendWithSurfaceOp(
      'compaction/surface',
      { summarySeq: summary.seq, occludedMessages: first.occludedMessages, occludedChars: first.occludedChars },
      { op: 'replace', start: first.start, end: first.end },
      seqs,
    );
    // 压缩后一轮失败 + retry 遮蔽（区间 [尸体a, 高水位]），再 3 轮累积
    log.append('turn/start', {});
    log.append('user/message', { content: '压缩后又失败', source: 'user' });
    const corpse = log.append('assistant/message', {
      content: [{ type: 'text', text: '又半截' }],
      stopReason: 'error',
      errorMessage: 'reset',
    });
    log.append('turn/end', { reason: 'error' });
    const retryStart = corpse.seq;
    const retryEnd = log.events().length - 1;
    const retrySeqs: number[] = [];
    for (let s = retryStart; s <= retryEnd; s++) retrySeqs.push(s);
    log.appendWithSurfaceOp(
      'llm/retry',
      { attempt: 1, maxAttempts: 5, delayMs: 1000, phase: 'scheduled', reason: 'transient' },
      { op: 'replace', start: retryStart, end: retryEnd },
      retrySeqs,
    );
    for (let i = 1; i <= 3; i++) addTurn(log, `续 ${i}`);
    const plan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 6 });
    expect(plan).not.toBeNull(); // 修前：retry 区间终点（29）被当压缩前沿 → start 跳 31 > end 30 → null（红）
    expect(plan!.start).toBe(first.end + 1); // 前沿只认 compaction/surface 终点（12）——紧接其后
    expect(plan!.end).toBeLessThan(retryStart); // 终点避让 retry 区间
  });
});

/* ---------------- tailKeep 数值域防御（配置槽 fail-loud 之外的双保险） ---------------- */

describe('planSegment tailKeep 数值域防御', () => {
  it('tailKeep 域外（0/负数/非整数/NaN）→ 诚实 null 非 TypeError（修前 messages[length-0]!.seq 越界崩溃）', () => {
    const log = sixTurnLog();
    for (const bad of [0, -3, 1.5, Number.NaN]) {
      expect(planSegment({ events: log.events(), messages: log.projection(), tailKeep: bad })).toBeNull();
    }
  });
});

/* ---------------- 摘要预算（字符制） ---------------- */

describe('summaryBudgetFor', () => {
  it('目标 = 字符量 × 压缩率；小量钳下限、大量钳上限', () => {
    expect(summaryBudgetFor(10_000, CFG)).toBe(2000); // 10_000×0.2=2000 恰在界内
    expect(summaryBudgetFor(1_000, CFG)).toBe(2000); // 200 → 钳 min
    expect(summaryBudgetFor(100_000, CFG)).toBe(12000); // 20_000 → 钳 max
  });
});

/* ---------------- 迭代链（前次摘要提取） ---------------- */

describe('previousSummaryText', () => {
  it('倒扫取末条 source=compaction 载体，剥除前缀返回正文', () => {
    const log = makeLog();
    addTurn(log, 'a');
    log.append('user/message', { content: `${SUMMARY_PREFIX} 第一份摘要`, source: 'compaction' });
    addTurn(log, 'b');
    log.append('user/message', { content: `${SUMMARY_PREFIX} 第二份摘要`, source: 'compaction' });
    log.append('user/message', { content: '真用户输入', source: 'user' });
    expect(previousSummaryText(log.events())).toBe('第二份摘要');
  });

  it('无压缩载体 / 块数组形 / 前次载体已被遮蔽（读事件本体非投影）', () => {
    const log = makeLog();
    expect(previousSummaryText(log.events())).toBeNull();
    // 块数组形载体（防御面——提取器兼容 string 与块数组）
    log.append('user/message', {
      content: [{ type: 'text', text: `${SUMMARY_PREFIX} 块形摘要` }],
      source: 'compaction',
    });
    expect(previousSummaryText(log.events())).toBe('块形摘要');
  });
});

/* ---------------- 提示词五段 + 冷却 ---------------- */

describe('buildSummaryPrompt', () => {
  it('五段标签在场、迭代链前次摘要并入、预算行、素材 JSON 透传', () => {
    const log = sixTurnLog();
    const prompt = buildSummaryPrompt({
      occluded: log.projection().slice(0, 2),
      previousSummary: '前次摘要正文',
      maxChars: 2000,
    });
    for (const label of ['任务概述', '关键决策', '未竟事项', '工具与文件痕迹', '下一步建议']) {
      expect(prompt).toContain(label);
    }
    expect(prompt).toContain('前次压缩摘要');
    expect(prompt).toContain('前次摘要正文');
    expect(prompt).toContain('2000');
    expect(prompt).toContain('"type": "user"'); // 投影消息 JSON 在场
    // 保真纪律行（行为纪律三条之①）：关键精确标识逐字保留
    expect(prompt).toContain('逐字保留');
    expect(prompt).toContain('不得意译');
  });

  it('无前次摘要时不落迭代链段', () => {
    const prompt = buildSummaryPrompt({ occluded: [], previousSummary: null, maxChars: 100 });
    expect(prompt).not.toContain('前次压缩摘要');
  });
});

/* ---------------- 素材侧降级（05 §2.1 行为纪律三条之③） ---------------- */

/** 三轮日志 + turn2 巨工具结果——降级夹具（output 双形：string / 块数组） */
function bulkyLog(
  output: string | ReadonlyArray<{ type: 'text'; text: string }> = 'A'.repeat(10_000) + '尾部哨兵',
): SessionLog {
  const log = makeLog();
  addTurn(log, '任务指令 1');
  log.append('turn/start', {});
  log.append('user/message', { content: '读取大文件', source: 'user' });
  log.append('assistant/message', { content: [{ type: 'text', text: '答:读取大文件' }] });
  log.append('tool/call', { toolCallId: 'tc-big', name: 'read_file', arguments: { path: '/tmp/big.txt' } });
  log.append('tool/result', { toolCallId: 'tc-big', content: output });
  log.append('turn/end', { reason: 'completed' });
  addTurn(log, '任务指令 3');
  return log;
}

/**
 * 素材 token 估算（测试量尺——与实现同函数同系数：逐消息 pretty JSON 双道计数
 * 〔session/compaction 公开面 splitCharCounts + estimateTokensOf〕折算之和）。
 * 预算取值一律由本量尺推导（token 制——批 D·④），不写字符制魔数。
 * 入参元素只要求可 JSON 序列化——批 D·④b 起素材可含级④(ii) 折叠占位消息
 * （不入 ProjectedMessage 联合——assistant 形无 toolCalls）。
 */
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

/** 级①截断形（保头 4_000 + 尾标记——与实现逐字同词面） */
const capResult = (text: string): string =>
  `${text.slice(0, 4_000)}\n…[工具结果超上限截断：原 ${text.length} 字符，保留前 4000]`;
/** 级②长文本截断形（与级①同形同值） */
const capLong = (text: string): string =>
  `${text.slice(0, 4_000)}\n…[长文本超上限截断：原 ${text.length} 字符，保留前 4000]`;
/**
 * 级③折叠占位形（N = 被折前 output〔级①截断后〕的 pretty JSON 长度；toolName 缺省
 * read_file——批 D·④b 夹具用 write_file）
 */
const foldResult = (output: string, toolName = 'read_file'): string =>
  `[工具结果折叠占位：${toolName}，原 ${JSON.stringify(output, null, 2).length} 字符]`;

describe('prepareTranscript（素材侧降级——先削弱细节再折叠旧结果；批 D·④ token 估算制）', () => {
  it('预算内零降级：stage=full、消息原引用透传（预算 = 素材 token 估算 + 1）', () => {
    const before = bulkyLog().projection();
    const r = prepareTranscript(before, materialTokensOf(before) + 1);
    expect(r.stage).toBe('full');
    expect(r.messages).toEqual(before); // 原样（零克隆零改写）
  });

  it('Level 1 工具结果截断保头：超帽条保头 + 尾标记、stage=results-capped、不 mutate 入参', () => {
    const before = bulkyLog().projection(); // 全量 ≈ 2.7k token（10k 'A' + 包装）
    const r = prepareTranscript(before, materialTokensOf(before) - 1); // 差 1 token → Level 1 达标
    expect(r.stage).toBe('results-capped');
    const serialized = JSON.stringify(r.messages);
    expect(serialized).toContain('工具结果超上限截断'); // 尾标记说明在场
    expect(serialized).not.toContain('尾部哨兵'); // 尾部已截（修前红锚：全量透传则在场）
    expect(serialized).toContain('AAAA'); // 保头（前 4000 字符）
    // 不 mutate：入参数组的消息本体未被改写（原 output 仍 10k+）
    const toolBefore = before.find((m) => m.type === 'toolResult')!;
    expect((toolBefore as { output: string }).output.length).toBeGreaterThan(10_000);
  });

  it('Level 3 旧结果整体折叠：预算极小时最老 toolResult 占位、块数组形在此兜住（无长文本消息——Level 2 空转不升档）', () => {
    // 块数组形 output（Level 1 只截 string 形——块数组截不动留折叠级兜）
    const before = bulkyLog([{ type: 'text', text: 'C'.repeat(6_000) }]).projection();
    const r = prepareTranscript(before, 400); // Level 1/2 皆够不着 → 折叠后达标
    expect(r.stage).toBe('old-collapsed');
    expect(JSON.stringify(r.messages)).toContain('工具结果折叠占位');
    expect(JSON.stringify(r.messages)).not.toContain('CCCC');
    // Level 2 空转：非工具结果消息无超帽长文本——消息本体与入参逐条同引用
    expect(r.messages[0]).toBe(before[0]);
  });

  it('折叠耗尽仍超 = exhausted 照发（降级素材优于拒绝压缩）', () => {
    const r = prepareTranscript(bulkyLog().projection(), 10); // 连包装都装不下
    expect(r.stage).toBe('exhausted');
    expect(r.messages.length).toBe(7); // 消息数不减——照发
  });

  it('批 D·④ 预算判据 = token 估算（修前红：字符制——同数值预算下 ASCII 素材按字符量被误降级）', () => {
    // 素材 ≈ 10.6k 字符 / ≈ 2.7k token；预算 3_000：token 制下预算内零降级；
    // 修前字符制（素材字符量 10.6k > 3_000）误降级为 results-capped
    const before = bulkyLog().projection();
    expect(materialTokensOf(before)).toBeLessThan(3_000);
    expect(materialTokensOf(before)).toBeGreaterThan(2_000);
    expect(prepareTranscript(before, 3_000).stage).toBe('full');
    // 汉字道：换算系数同阈值兜底（汉字 × 0.6）——纯中文素材的预算比较量是折算值非字符量
    const han = hanTextLog(2_000).projection();
    const hanTokens = materialTokensOf(han);
    expect(hanTokens).toBeLessThan(JSON.stringify(han, null, 2).length); // 折算值 < 字符量
    expect(prepareTranscript(han, hanTokens).stage).toBe('full');
    expect(prepareTranscript(han, hanTokens - 1).stage).not.toBe('full');
  });
});

describe('批 D·④ 降级序三级：Level 2 长文本消息截断保头（05 §2.1「摘要参数」行尾 2026-12-05 批注⑵）', () => {
  /** 纯文本长会话夹具：无任何工具结果——只有 user / assistant 长短文本（锁 26/27 形） */
  function longTextLog(): SessionLog {
    const log = makeLog();
    addTurn(log, '开场短问');
    // 两条超帽长文本（汉字 8k 字 / 条——各 ≈ 4.8k token）+ 短尾
    log.append('turn/start', {});
    log.append('user/message', { content: '问'.repeat(8_000), source: 'user' });
    log.append('assistant/message', {
      content: [
        { type: 'thinking', thinking: '想'.repeat(8_000) },
        { type: 'text', text: '答'.repeat(8_000) },
      ],
    });
    log.append('turn/end', { reason: 'completed' });
    addTurn(log, '收尾短问');
    return log;
  }

  it('修前红锚：纯文本长会话素材超预算 → 修前两级皆不命中直接照发（exhausted、原文全量）；修后 stage=texts-capped + 保头 + 尾标记', () => {
    const before = longTextLog().projection();
    const full = materialTokensOf(before); // ≈ 1.9 万 token（三条 8k 汉字块）
    // 预算取「截断后达标、截断前不达标」的带内值：三条超帽块各截到 4k 字 → ≈ 7.2k token
    const budget = 10_000;
    expect(full).toBeGreaterThan(budget);
    const r = prepareTranscript(before, budget);
    expect(r.stage).toBe('texts-capped'); // 修前：results-capped 折叠级皆空转 → exhausted
    expect(materialTokensOf(r.messages)).toBeLessThanOrEqual(budget);
    const serialized = JSON.stringify(r.messages);
    expect(serialized).toContain('长文本超上限截断：原 8000 字符，保留前 4000');
    expect(serialized).not.toContain('问'.repeat(4_001)); // 尾部已截
    expect(serialized).toContain('问'.repeat(4_000)); // 保头
    expect(serialized).toContain('开场短问');
    expect(serialized).toContain('收尾短问'); // 短文本不截
  });

  it('块数组形：逐 text / thinking 块截断保头、toolCall 块不动（assistant toolCalls 原引用透传）、image-ref 块不动', () => {
    const log = makeLog();
    addTurn(log, '开场');
    log.append('turn/start', {});
    log.append('user/message', {
      content: [
        { type: 'text', text: '甲'.repeat(8_000) },
        { type: 'image-ref', ref: `sha256:${'a'.repeat(64)}`, mimeType: 'image/png', bytes: 12 },
      ],
      source: 'user',
    });
    log.append('assistant/message', {
      content: [
        { type: 'text', text: '乙'.repeat(8_000) },
        { type: 'thinking', thinking: '丙'.repeat(8_000) },
      ],
    });
    log.append('tool/call', { toolCallId: 'tc-1', name: 'read_file', arguments: { path: '/tmp/x' } });
    log.append('tool/result', { toolCallId: 'tc-1', content: 'ok' });
    log.append('turn/end', { reason: 'completed' });
    addTurn(log, '收尾');
    const before = log.projection();
    /**
     * 携工具调用的 assistant 消息判别（类型收窄——toolCalls 字段只在本型；入参取素材并集形
     * MaterialMessage：prepareTranscript 产物自批 D·④b 起可含折叠占位消息〔无 toolCalls 位〕）
     */
    const assistantWithCalls = (m: MaterialMessage): m is Extract<ProjectedMessage, { type: 'assistant' }> =>
      m.type === 'assistant' && 'toolCalls' in m && m.toolCalls.length > 0;
    const assistant = before.find(assistantWithCalls)!;
    const userBefore = before.find(
      (m): m is Extract<ProjectedMessage, { type: 'user' }> => m.type === 'user' && Array.isArray(m.content),
    )!;
    const imageRefBefore = userBefore.content[1]!;
    const r = prepareTranscript(before, 10_000);
    expect(r.stage).toBe('texts-capped');
    const user = r.messages.find(
      (m): m is Extract<ProjectedMessage, { type: 'user' }> => m.type === 'user' && Array.isArray(m.content),
    )!;
    const blocks = user.content as ReadonlyArray<{ type: string; text?: string }>;
    expect(blocks[0]!.type).toBe('text');
    expect(blocks[0]!.text!.length).toBeLessThan(4_100);
    expect(blocks[0]!.text).toContain('长文本超上限截断');
    // 引用块不动：同引用 + ref 原值（只断言 type 不足以证明「不动」——克隆改值也会过）
    expect(blocks[1]).toBe(imageRefBefore);
    expect((blocks[1] as unknown as { ref: string }).ref).toBe(`sha256:${'a'.repeat(64)}`);
    const assistantAfter = r.messages.find(assistantWithCalls)!;
    expect(assistantAfter.toolCalls).toBe(assistant.toolCalls); // toolCall 块不动（同引用）
    const content = assistantAfter.content as ReadonlyArray<{
      type: string;
      text?: string;
      thinking?: string;
    }>;
    expect(content.map((b) => b.type)).toEqual(['text', 'thinking']);
    expect(content[0]!.text).toContain('长文本超上限截断');
    expect(content[1]!.thinking).toContain('长文本超上限截断');
    // 工具结果（短）不动
    expect(r.messages.find((m) => m.type === 'toolResult')).toBe(before.find((m) => m.type === 'toolResult'));
  });

  it('纯函数：不 mutate 入参（原块数组 / 原字符串原样）', () => {
    const before = longTextLog().projection();
    const snapshot = JSON.stringify(before);
    prepareTranscript(before, 10_000);
    expect(JSON.stringify(before)).toBe(snapshot);
  });

  it('降级序累进（预算递减 → 档位沿序律递进 full → results-capped → texts-capped → old-collapsed → exhausted：不回退、不跳档）', () => {
    // 混合夹具：一条超帽工具结果 + 一条超帽 assistant 长文本 + 短文本——五档皆可达
    const log = makeLog();
    addTurn(log, '开场');
    log.append('turn/start', {});
    log.append('user/message', { content: '读取大文件', source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: '乙'.repeat(8_000) }] });
    log.append('tool/call', { toolCallId: 'tc-big', name: 'read_file', arguments: { path: '/tmp/big.txt' } });
    log.append('tool/result', { toolCallId: 'tc-big', content: 'A'.repeat(20_000) });
    log.append('turn/end', { reason: 'completed' });
    addTurn(log, '收尾');
    const before = log.projection();
    const order: MaterialStage[] = ['full', 'results-capped', 'texts-capped', 'old-collapsed', 'exhausted'];
    const seen: MaterialStage[] = [];
    // 预算自「全量 + 1」起每 50 token 递减扫到 10——各档带宽远大于步长（夹具自证：五档皆被观测到）
    for (let budget = materialTokensOf(before) + 1; budget >= 10; budget -= 50) {
      const stage = prepareTranscript(before, budget).stage;
      if (seen[seen.length - 1] !== stage) seen.push(stage);
    }
    for (let i = 1; i < seen.length; i++) {
      expect(order.indexOf(seen[i]!)).toBe(order.indexOf(seen[i - 1]!) + 1); // 相邻档恰递进一级
    }
    expect(seen).toEqual(order);
  });
});

describe('批 D·① 码面冷读甲路 N1 清偿：降级序锁力补锁六点（十条变异修锁前存活——规范已明写、项目锁缺席）', () => {
  // 级①②③ 同词面 helper（capResult / capLong / foldResult）自批 D·④b 起上提至模块级共用
  type ToolResultMessage = Extract<ProjectedMessage, { type: 'toolResult' }>;
  type AssistantMessage = Extract<ProjectedMessage, { type: 'assistant' }>;
  type TextBlock = { type: 'text'; text: string };

  it('(a) 折算「ceil 只施一次」：各道求和后折算一次——逐道取整 / 逐消息取整皆非（三值互异先自证，再锁比较量）', () => {
    // 手工消息数组（纯函数入参形）：汉字道跨两条消息、其余道三条——三种取整口径的值两两互异（114 / 115 / 116）
    const messages: ProjectedMessage[] = [
      { type: 'user', seq: 1, content: '问'.repeat(5) },
      { type: 'assistant', seq: 2, content: [{ type: 'text', text: 'k'.repeat(6) }], toolCalls: [] },
      {
        type: 'toolResult',
        seq: 3,
        toolCallId: 'tc-3',
        toolName: 'read_file',
        output: '答'.repeat(57),
        isError: false,
      },
    ];
    let han = 0;
    let other = 0;
    let perMessage = 0;
    for (const message of messages) {
      const counts = splitCharCounts(JSON.stringify(message, null, 2));
      han += counts.han;
      other += counts.other;
      perMessage += estimateTokensOf(counts);
    }
    const once = estimateTokensOf({ han, other });
    const perChannel = Math.ceil(han * HAN_CHARS_PER_TOKEN) + Math.ceil(other / 4);
    // 夹具自证：三种取整口径两两互异（本锁对两条变异皆有区分力）
    expect(new Set([once, perChannel, perMessage]).size).toBe(3);
    expect(materialTokensOf(messages)).toBe(once);
    // 比较量 = 一次取整值：预算取它 → 预算内；差一 → 预算外（逐道 / 逐消息取整的实现在两断言之一必红）
    expect(prepareTranscript(messages, once).stage).toBe('full');
    expect(prepareTranscript(messages, once - 1).stage).not.toBe('full');
  });

  it('(b)(c)(d) 级③折叠：先旧后新、至达标即停、汉字腿增量账——两段预算边带（折最老一条恰达标 / 折两条差一即耗尽）', () => {
    const a = '东'.repeat(5_000);
    const b = '西'.repeat(5_000);
    const log = makeLog();
    addTurn(log, '开场');
    log.append('turn/start', {});
    log.append('user/message', { content: '读两份文件', source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: '答:读两份文件' }] });
    log.append('tool/call', { toolCallId: 'tc-a', name: 'read_file', arguments: { path: '/tmp/a' } });
    log.append('tool/result', { toolCallId: 'tc-a', content: a });
    log.append('tool/call', { toolCallId: 'tc-b', name: 'read_file', arguments: { path: '/tmp/b' } });
    log.append('tool/result', { toolCallId: 'tc-b', content: b });
    log.append('turn/end', { reason: 'completed' });
    addTurn(log, '收尾');
    const before = log.projection();
    const resultIndexes = before.flatMap((m, i) => (m.type === 'toolResult' ? [i] : []));
    // 夹具自证：恰两条工具结果、最老在前（第二个 tool/call 自成一条 assistant 消息——两条工具结果不相邻）
    expect(resultIndexes.length).toBe(2);
    const i0 = resultIndexes[0]!;
    const i1 = resultIndexes[1]!;
    expect(i1).toBeGreaterThan(i0);
    /** 以指定 output 替换两条工具结果后的素材量（量尺——预算取值由此推导，不写魔数） */
    const tokensWith = (first: string, second: string): number =>
      materialTokensOf(
        before.map((m, i) =>
          i === i0
            ? { ...(m as ToolResultMessage), output: first }
            : i === i1
              ? { ...(m as ToolResultMessage), output: second }
              : m,
        ),
      );
    const afterLevel1 = tokensWith(capResult(a), capResult(b));
    const oneFolded = tokensWith(foldResult(capResult(a)), capResult(b));
    const bothFolded = tokensWith(foldResult(capResult(a)), foldResult(capResult(b)));
    // 夹具自证：折一条量降、折两条再降（两段边带皆非空）
    expect(afterLevel1).toBeGreaterThan(oneFolded);
    expect(oneFolded).toBeGreaterThan(bothFolded);
    // 预算 = 折最老一条后恰达标：只折最老、新的一条保持级①截断形（先旧后新 + 达标即停）
    const r = prepareTranscript(before, oneFolded);
    expect(r.stage).toBe('old-collapsed');
    expect((r.messages[i0] as ToolResultMessage).output).toBe(foldResult(capResult(a)));
    expect((r.messages[i1] as ToolResultMessage).output).toBe(capResult(b));
    // 预算 = 折两条后恰达标 → old-collapsed（汉字腿增量账生效才会在此带内判达标）；差一 token → exhausted
    expect(prepareTranscript(before, bothFolded).stage).toBe('old-collapsed');
    expect(prepareTranscript(before, bothFolded - 1).stage).toBe('exhausted');
  });

  it('(e) 级②块形保头长度：超帽 text / thinking 块各截到单条帽 4_000（保头不短不长）、未超帽块同引用', () => {
    const long = '甲'.repeat(5_000);
    const thinking = '丙'.repeat(6_000);
    const short: TextBlock = { type: 'text', text: '短'.repeat(3_000) };
    const assistant: AssistantMessage = {
      type: 'assistant',
      seq: 2,
      toolCalls: [],
      content: [{ type: 'text', text: long }, short, { type: 'thinking', thinking }],
    };
    const r = prepareTranscript([assistant], 0); // 预算 0：三级皆施（终归 exhausted）——块形处置在此可观
    expect(r.stage).toBe('exhausted');
    const blocks = (r.messages[0] as AssistantMessage).content as ReadonlyArray<{
      type: string;
      text?: string;
      thinking?: string;
    }>;
    expect(blocks[0]!.text).toBe(capLong(long));
    expect(blocks[1]).toBe(short); // 未超帽块原引用
    expect(blocks[2]!.thinking).toBe(capLong(thinking));
  });

  it('(f) 单条帽边界与保头长度：恰 4_000 不截（级① string / 级② string / 级② text 块 / 级② thinking 块四处同一帽值）；超一字符即截且级①保头恰 4_000', () => {
    const resultAt = (output: string): ProjectedMessage => ({
      type: 'toolResult',
      seq: 1,
      toolCallId: 'tc-1',
      toolName: 'read_file',
      output,
      isError: false,
    });
    const userAt = (content: string): ProjectedMessage => ({ type: 'user', seq: 1, content });
    const textBlockAt = (text: string): ProjectedMessage => ({
      type: 'user',
      seq: 1,
      content: [{ type: 'text', text }],
    });
    const thinkingAt = (thinking: string): ProjectedMessage => ({
      type: 'assistant',
      seq: 1,
      toolCalls: [],
      content: [{ type: 'thinking', thinking }],
    });
    /**
     * 预算 = 自身量 − 1（预算外）：恰 4_000 字符不超帽 → 级②不改写——user / assistant 消息原引用透传
     * （无工具结果可折 → 终归 exhausted）；若被截则返回的是改写后的新对象（原引用断言红）
     */
    for (const [name, exactly] of [
      ['级② string', userAt('y'.repeat(4_000))],
      ['级② text 块', textBlockAt('z'.repeat(4_000))],
      ['级② thinking 块', thinkingAt('w'.repeat(4_000))],
    ] as const) {
      const r = prepareTranscript([exactly], materialTokensOf([exactly]) - 1);
      expect(r.stage, name).toBe('exhausted');
      expect(r.messages[0], name).toBe(exactly);
    }
    // 级① string：预算 0 下工具结果被级③折叠，占位词里的 N = 被折前 output 的 pretty JSON 长度——
    // 恰 4_000 不截 → N 取原串；4_001 即截 → N 取截断形（截断形带尾标记、更长）
    const exactly = 'x'.repeat(4_000);
    expect((prepareTranscript([resultAt(exactly)], 0).messages[0] as ToolResultMessage).output).toBe(
      foldResult(exactly),
    );
    // 超一字符即截：4_001 字符工具结果在预算 0 下被级③折叠，占位词里的 N = 被折前 output〔级①截断后〕的 pretty JSON 长度——
    // 级①未截则 N 是原串的 JSON 长度（更短）→ 本断言红
    const over = 'x'.repeat(4_001);
    const folded = prepareTranscript([resultAt(over)], 0);
    expect((folded.messages[0] as ToolResultMessage).output).toBe(foldResult(capResult(over)));
    // 级①保头长度：长输出截后恰达标（预算取截断形的量）——保头恰 4_000、尾标记逐字
    const long = 'x'.repeat(20_000);
    const r = prepareTranscript([resultAt(long)], materialTokensOf([resultAt(capResult(long))]));
    expect(r.stage).toBe('results-capped');
    expect((r.messages[0] as ToolResultMessage).output).toBe(capResult(long));
  });
});

/**
 * 级④(i) 剥后骨架字段闭集的编译期锁（规范「字段集以 ProjectedMessage 的 toolResult 形为闭
 * ——session 公开面新增字段时本注须复审」）：投影 toolResult 形的键集必须恰等于「骨架六键
 * + 剥离两键」。session 公开面增删字段 → 本常量的类型由 true 变 false → `= true` 赋值即
 * tsc 红（红在 `npm run typecheck` 门，非 vitest——vitest 不做类型检查，运行期断言恒 true）。
 */
type ToolResultKeys = keyof Extract<ProjectedMessage, { type: 'toolResult' }>;
type ExpectedToolResultKeys =
  | 'type'
  | 'seq'
  | 'toolCallId'
  | 'toolName'
  | 'output'
  | 'isError' // 骨架六键
  | 'arguments'
  | 'meta'; // 剥离两键
const toolResultFieldSetClosed: [Exclude<ToolResultKeys, ExpectedToolResultKeys>] extends [never]
  ? [Exclude<ExpectedToolResultKeys, ToolResultKeys>] extends [never]
    ? true
    : false
  : false = true;

describe('批 D·④b 溢出兜底路降级序终级④：残余剥离 + 旧的非工具结果消息折叠占位（只属溢出兜底路）', () => {
  type ToolResultMessage = Extract<ProjectedMessage, { type: 'toolResult' }>;
  type UserMessage = Extract<ProjectedMessage, { type: 'user' }>;

  /** 级④(ii) 折叠占位说明（模型面文本——<role> = 该条 type 值；N = 被替换前逐消息 pretty JSON 长度） */
  const foldText = (role: 'user' | 'assistant', n: number): string => `[旧消息折叠占位：${role}，原 ${n} 字符]`;
  /** 级④(ii) 替换后消息的键集（恰三键——排序形） */
  const COLLAPSED_KEYS = ['content', 'seq', 'type'];
  // 判据 = 键集恰三键 ∧ 文本为占位说明形（纯键集判据会把不带 source 的普通 user 投影误判为「已折叠」——码面冷读甲路说明级 S-C）
  const isCollapsed = (m: unknown): boolean =>
    JSON.stringify(Object.keys(m as object).sort()) === JSON.stringify(COLLAPSED_KEYS) &&
    /^\[旧消息折叠占位：(user|assistant)，原 \d+ 字符\]$/.test(textOf(m as ProjectedMessage));
  /** 消息文本拼接（user string 形 / 块数组 text 块；toolResult 无 content 位——返空串）——占位与 prompt 断言取标记用 */
  const textOf = (m: ProjectedMessage): string => {
    if (m.type === 'toolResult') return '';
    return typeof m.content === 'string'
      ? m.content
      : m.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
  };
  /** (i) 剥后 toolResult 骨架（测试侧模型——六键白名单） */
  const skeletonOf = (m: ToolResultMessage): ToolResultMessage => ({
    type: 'toolResult',
    seq: m.seq,
    toolCallId: m.toolCallId,
    toolName: m.toolName,
    output: m.output,
    isError: m.isError,
  });
  /** 现行三级耗尽形（两参旧形调用——级④不在场；toolResult.output 已是级③占位、arguments / meta 仍在场） */
  const threeLevelOf = (before: readonly ProjectedMessage[]) => prepareTranscript(before, 10).messages;
  /** 仅施 (i) 后的素材（测试侧模型——三级耗尽形逐条剥 toolResult 两字段） */
  const strippedOf = (threeLevel: readonly unknown[]) =>
    threeLevel.map((m) => {
      const message = m as ProjectedMessage;
      return message.type === 'toolResult' ? skeletonOf(message) : message;
    });
  /** 深冻结（纯函数锁——就地改写入参即 TypeError；ES 模块严格模式下写冻结对象必抛） */
  function deepFreeze<T>(value: T): T {
    if (value !== null && typeof value === 'object') {
      for (const key of Object.keys(value as object)) deepFreeze((value as Record<string, unknown>)[key]);
      Object.freeze(value);
    }
    return value;
  }

  /** 单轮文本量（落码批实测形：user 800 / assistant 1_200 汉字——每条 ≤ 单条帽 4_000，级②截不着） */
  const USER_TEXT = '问'.repeat(800);
  const ASSISTANT_TEXT = '答'.repeat(1_200);
  /** 纯文本短会话夹具（pairs 对——无工具结果：级③无对象；经真 SessionLog 落账） */
  function plainTextLog(pairs: number, sessionId = 's-plain'): SessionLog {
    const log = makeLog(sessionId);
    for (let i = 1; i <= pairs; i++) addTurn(log, `${USER_TEXT}（第 ${i} 问）`, `${ASSISTANT_TEXT}（第 ${i} 答）`);
    return log;
  }
  /** write_file 入参串（JSON 形——与 wiring 落账形同：tool/call 的 arguments 回写原始串） */
  const writeArguments = (k: number, argChars: number): string =>
    JSON.stringify({ path: `/tmp/f${k}.txt`, content: 'x'.repeat(argChars) });
  /** 审计位（wiring 落账 meta = 工具 details——夹具给非零形，防「meta 不在场」断言空转） */
  const writeMeta = (k: number, argChars: number): Record<string, unknown> => ({
    path: `/tmp/f${k}.txt`,
    bytes: argChars,
    sha: `sha256:${String(k).padStart(64, '0')}`,
  });
  /**
   * toolCall 入参大头夹具——经真 SessionLog 落账 → 投影：toolResult 自动带入参副本 arguments
   * （derive stepFold）+ 审计位 meta（wiring 落账 = details）；禁用手工消息数组失真夹具
   * （缺 arguments 副本位——锁即空转）。calls 次 write_file 调用、每次一轮：user / assistant
   * （携 1 个 toolCall）/ toolResult，入参串 argChars 字符（入参在素材里有两份副本）。
   */
  function writeCallLog(calls: number, argChars: number, sessionId = 's-write'): SessionLog {
    const log = makeLog(sessionId);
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
  /** 夹具自证：真实投影形——每轮 user / assistant（携 1 个 toolCall）/ toolResult（带入参副本 + 审计位） */
  function expectWriteShape(before: readonly ProjectedMessage[], calls: number, argChars: number): void {
    expect(before).toHaveLength(calls * 3);
    for (let k = 0; k < calls; k++) {
      expect(before[k * 3]!.type).toBe('user');
      const assistant = before[k * 3 + 1] as Extract<ProjectedMessage, { type: 'assistant' }>;
      expect(assistant.type).toBe('assistant');
      expect(assistant.toolCalls.map((call) => call.arguments)).toEqual([writeArguments(k + 1, argChars)]);
      const result = before[k * 3 + 2] as ToolResultMessage;
      expect(result.type).toBe('toolResult');
      expect(result.arguments).toBe(writeArguments(k + 1, argChars)); // 入参副本在场
      expect(result.meta).toEqual(writeMeta(k + 1, argChars)); // 审计位在场
      expect(result.toolCallId).toBe(`tc-${k + 1}`);
      expect(result.toolName).toBe('write_file');
      expect(result.isError).toBe(false);
    }
  }
  /** 纠偏后的 toolResult（测试侧模型：级③既有占位 output + (i) 剥后骨架） */
  const foldedSkeletonOf = (was: ToolResultMessage): ToolResultMessage =>
    skeletonOf({ ...was, output: foldResult('写入完成', 'write_file') });

  it('级④(i) 骨架字段闭集（编译期锁——投影 toolResult 形键集恰 = 骨架六键 + 剥离两键；漂移即 typecheck 红）', () => {
    expect(toolResultFieldSetClosed).toBe(true);
  });

  it('溢出自救修前红锚：纯文本短消息会话素材超预算 → 修前三级耗尽 exhausted 零缩量；修后（溢出路）入预算且 stage=old-texts-collapsed', () => {
    const before = plainTextLog(106).projection();
    const full = materialTokensOf(before);
    const budget = CFG.materialBudgetTokens; // 缺省预算——真实自救形 = 素材整段超缺省预算
    // 夹具自证：无工具结果（级③无对象）、每条 ≤ 单条帽（级②截不着）、全量超预算
    expect(before).toHaveLength(212);
    expect(before.some((m) => m.type === 'toolResult')).toBe(false);
    for (const m of before) expect(textOf(m).length).toBeLessThanOrEqual(4_000);
    expect(full).toBeGreaterThan(budget);
    // 修前形（级④不在场——非溢出路调用恒此形）：三级耗尽 exhausted、零缩量
    const threeLevel = prepareTranscript(before, budget);
    expect(threeLevel.stage).toBe('exhausted');
    expect(materialTokensOf(threeLevel.messages)).toBe(full);
    // 修后（溢出路）：入预算 + 档位词 + 两形占位说明在场
    const r = prepareTranscript(before, budget, { reason: 'overflow' });
    expect(r.stage).toBe('old-texts-collapsed');
    expect(materialTokensOf(r.messages)).toBeLessThanOrEqual(budget);
    const serialized = JSON.stringify(r.messages);
    expect(serialized).toContain('旧消息折叠占位：user，原 ');
    expect(serialized).toContain('旧消息折叠占位：assistant，原 ');
  });

  it('(i) 残余剥离单独达标：stage=results-stripped、零条消息被折、toolResult 侧 arguments / meta 全部不在场、骨架字段原样', () => {
    const before = writeCallLog(4, 40_000).projection();
    expectWriteShape(before, 4, 40_000);
    // 量尺推导预算：t3 = 现行三级耗尽形的量；tStrip = 仅施 (i) 后的量——预算落在 (tStrip, t3]
    // 带内且贴近 t3（留足余量：「逐条剥至达标即停」的错读形在此预算下必留未剥条——本锁对其有区分力）
    const threeLevel = threeLevelOf(before);
    const t3 = materialTokensOf(threeLevel);
    const tStrip = materialTokensOf(strippedOf(threeLevel));
    const budget = t3 - Math.floor((t3 - tStrip) / 10);
    expect(t3).toBeGreaterThan(budget);
    expect(tStrip).toBeLessThanOrEqual(budget);
    const r = prepareTranscript(before, budget, { reason: 'overflow' });
    expect(r.stage).toBe('results-stripped');
    // 结果 = 三级耗尽形逐条剥两字段（toolResult）、其余逐条同引用（零条消息被折叠）
    expect(r.messages).toHaveLength(before.length);
    expect(materialTokensOf(r.messages)).toBe(tStrip);
    for (const [i, got] of r.messages.entries()) {
      const was = threeLevel[i]!;
      if (was.type !== 'toolResult') {
        expect(got).toBe(was);
        continue;
      }
      expect(got).toEqual(skeletonOf(was));
      expect(got).not.toBe(was); // 改写位是新对象——入参消息本体不动（纯函数）
      const result = got as ToolResultMessage;
      expect(result.arguments).toBeUndefined();
      expect(result.meta).toBeUndefined();
      // 骨架字段原样 + output = 级③既有占位
      expect(result.toolCallId).toBe(was.toolCallId);
      expect(result.toolName).toBe('write_file');
      expect(result.isError).toBe(false);
      expect(result.output).toBe(foldResult('写入完成', 'write_file'));
    }
    expect(JSON.stringify(r.messages)).not.toContain('旧消息折叠占位');
  });

  it('(i) 剥后仍超 → (ii) 旧的非工具结果消息折叠至入预算：toolResult 侧 arguments / meta 全部不在场、assistant 侧副本仅在被折消息上不在场（未折尾部原样）、折集 = user / assistant 子序列自最旧起的连续前缀、至达标即停', () => {
    const before = writeCallLog(8, 40_000).projection();
    expectWriteShape(before, 8, 40_000);
    const budget = CFG.materialBudgetTokens;
    // 夹具自证（带内）：仅施 (i) 后仍超预算
    expect(materialTokensOf(strippedOf(threeLevelOf(before)))).toBeGreaterThan(budget);
    const r = prepareTranscript(before, budget, { reason: 'overflow' });
    expect(r.stage).toBe('old-texts-collapsed');
    expect(materialTokensOf(r.messages)).toBeLessThanOrEqual(budget);
    // toolResult 侧（8/8）：arguments / meta 全部不在场、骨架字段原样、output = 级③既有占位
    const results = r.messages.filter((m): m is ToolResultMessage => m.type === 'toolResult');
    expect(results).toHaveLength(8);
    for (const [i, got] of results.entries()) {
      expect(got).toEqual(foldedSkeletonOf(before[i * 3 + 2] as ToolResultMessage));
    }
    // 折集 / 未折集——按 user / assistant 子序列（toolResult 不属 (ii) 折集）；首条非载体 user（index 0）受保护
    const foldable = before.flatMap((m, i) => (m.type === 'toolResult' || i === 0 ? [] : [i]));
    const folded = foldable.filter((i) => r.messages[i] !== before[i]);
    const unfolded = foldable.filter((i) => r.messages[i] === before[i]);
    expect(folded.length).toBeGreaterThan(0);
    expect(unfolded.length).toBeGreaterThan(0); // 入预算形——未全折
    expect(folded).toEqual(foldable.slice(0, folded.length)); // 自最旧起的连续前缀
    // 被折消息：键集恰三键（assistant 侧 toolCalls 副本随之不进素材）
    for (const i of folded) expect(isCollapsed(r.messages[i])).toBe(true);
    // 未折 assistant：同引用——toolCalls 入参副本仍在场（与「入预算即停」一致）
    const unfoldedAssistants = unfolded.filter((i) => before[i]!.type === 'assistant');
    expect(unfoldedAssistants.length).toBeGreaterThan(0);
    for (const i of unfoldedAssistants) expect(r.messages[i]).toBe(before[i]);
    // 至达标即停：最后被折的一条还原即超预算
    const lastFolded = folded.at(-1)!;
    const oneLess = r.messages.map((m, i) => (i === lastFolded ? before[i] : m));
    expect(materialTokensOf(oneLess)).toBeGreaterThan(budget);
    // 入参未被改写
    expectWriteShape(before, 8, 40_000);
  });

  it('边界锁：阈值路 / 手动路（含两参旧形——reason 缺席同读）级④〔含 (i)〕不触发——纯文本短消息形与含 toolResult.arguments 的素材形 stage 仍 exhausted、素材零缩量、toolResult 仍带 arguments / meta', () => {
    const plain = plainTextLog(106).projection();
    const writes = writeCallLog(4, 40_000).projection();
    expectWriteShape(writes, 4, 40_000);
    const budget = CFG.materialBudgetTokens;
    // 夹具自证：两素材全量皆超预算（三级耗尽带内）
    expect(materialTokensOf(plain)).toBeGreaterThan(budget);
    expect(materialTokensOf(writes)).toBeGreaterThan(budget);
    for (const reason of ['threshold', 'manual'] as const) {
      // 纯文本短消息形：exhausted、零折叠、逐条同引用
      const p = prepareTranscript(plain, budget, { reason });
      expect(p.stage, reason).toBe('exhausted');
      expect(JSON.stringify(p.messages), reason).not.toContain('旧消息折叠占位');
      expect(
        p.messages.every((m, i) => m === plain[i]),
        reason,
      ).toBe(true);
      // 含 toolResult.arguments 的素材形：(i) 误放到两路同享位即此红——toolResult 仍带两字段
      const w = prepareTranscript(writes, budget, { reason });
      expect(w.stage, reason).toBe('exhausted');
      const results = w.messages.filter((m): m is ToolResultMessage => m.type === 'toolResult');
      expect(results, reason).toHaveLength(4);
      for (const result of results) {
        expect(result.arguments, reason).toBeDefined();
        expect(result.meta, reason).toBeDefined();
      }
      // 非工具结果消息逐条同引用（零缩量——两路不折旧的非工具结果消息）
      expect(
        w.messages.every((m, i) => writes[i]!.type === 'toolResult' || m === writes[i]),
        reason,
      ).toBe(true);
    }
    // 两参旧形（reason 缺席 = 非溢出路）
    expect(prepareTranscript(plain, budget).stage).toBe('exhausted');
    expect(prepareTranscript(writes, budget).stage).toBe('exhausted');
    // 夹具检测力自证：同素材同预算在溢出路——(i) 生效（toolResult 侧两字段全部不在场）
    const o = prepareTranscript(writes, budget, { reason: 'overflow' });
    const oResults = o.messages.filter((m): m is ToolResultMessage => m.type === 'toolResult');
    expect(oResults).toHaveLength(4);
    expect(oResults.every((t) => t.arguments === undefined && t.meta === undefined)).toBe(true);
  });

  it('入预算形下素材末条与首条非载体 user 消息未被替换为占位（末条为 toolResult 时限定：未被 (ii) 替换为『旧消息折叠占位』——其 output 在级③已是工具结果占位）', () => {
    const budget = CFG.materialBudgetTokens;
    // 纯文本形：末条 = assistant
    const plain = plainTextLog(106).projection();
    const p = prepareTranscript(plain, budget, { reason: 'overflow' });
    expect(p.stage).toBe('old-texts-collapsed');
    expect(p.messages[0]).toBe(plain[0]); // 首条非载体 user 受保护
    expect(p.messages.at(-1)).toBe(plain.at(-1)); // 末条原样（同引用）
    expect(isCollapsed(p.messages[0])).toBe(false);
    expect(isCollapsed(p.messages.at(-1))).toBe(false);
    // toolCall 入参大头形：末条 = toolResult（级③已折其 output；不属 (ii) 折集）
    const writes = writeCallLog(8, 40_000).projection();
    const w = prepareTranscript(writes, budget, { reason: 'overflow' });
    expect(w.stage).toBe('old-texts-collapsed');
    expect(w.messages[0]).toBe(writes[0]);
    const last = w.messages.at(-1) as ToolResultMessage;
    expect(last.type).toBe('toolResult');
    expect(JSON.stringify(last)).not.toContain('旧消息折叠占位');
    expect(last.output).toBe(foldResult('写入完成', 'write_file')); // 级③既有占位
    expect(last.toolCallId).toBe('tc-8');
  });

  it('折叠序（先旧后新）：预算落在「折最旧一条可折消息即入」的带内——恰首条被折、其余可折消息全部同引用', () => {
    const before = writeCallLog(8, 40_000).projection();
    const stripped = strippedOf(threeLevelOf(before));
    // 素材 index 0 = 首条非载体 user（受保护）→ 最旧可折 = index 1（assistant）；tStrip / t1 = 折它前后的量
    const oldest = stripped[1]!;
    expect(oldest.type).toBe('assistant');
    const oldestPlaceholder = foldText('assistant', JSON.stringify(oldest, null, 2).length);
    const tStrip = materialTokensOf(stripped);
    const t1 = materialTokensOf([
      ...stripped.slice(0, 1),
      { type: 'assistant', seq: oldest.seq, content: [{ type: 'text', text: oldestPlaceholder }] },
      ...stripped.slice(2),
    ]);
    expect(tStrip).toBeGreaterThan(t1);
    const budget = t1 + Math.floor((tStrip - t1) / 10); // (t1, tStrip) 带内贴近 t1——折一条即入、折零条即超
    const r = prepareTranscript(before, budget, { reason: 'overflow' });
    expect(r.stage).toBe('old-texts-collapsed');
    expect(materialTokensOf(r.messages)).toBe(t1); // 恰折一条后的量
    expect(r.messages[1]).toEqual({
      type: 'assistant',
      seq: oldest.seq,
      content: [{ type: 'text', text: oldestPlaceholder }],
    });
    for (const [i, m] of r.messages.entries()) {
      if (i === 1 || before[i]!.type === 'toolResult') continue; // toolResult 由级③ / (i) 改写——不属 (ii) 折集
      expect(m, `index ${i}`).toBe(before[i]); // 其余可折消息未被折（先旧后新——不是自最新起）
    }
  });

  it('耗尽形：全折仍超 → exhausted、消息数不减、可折对象皆占位、首条非载体 user 原样（toolResult 留级③占位 + 剥后骨架）', () => {
    const plain = plainTextLog(106).projection();
    const e = prepareTranscript(plain, 10, { reason: 'overflow' });
    expect(e.stage).toBe('exhausted');
    expect(e.messages).toHaveLength(plain.length);
    expect(e.messages[0]).toBe(plain[0]);
    expect(e.messages.slice(1).every(isCollapsed)).toBe(true);
    expect(materialTokensOf(e.messages)).toBeGreaterThan(10);
    // 入参大头形：耗尽后素材 = 首条 user + 占位符 + toolResult 骨架
    const writes = writeCallLog(8, 40_000).projection();
    const w = prepareTranscript(writes, 10, { reason: 'overflow' });
    expect(w.stage).toBe('exhausted');
    expect(w.messages).toHaveLength(writes.length);
    expect(w.messages[0]).toBe(writes[0]);
    for (const [i, m] of w.messages.entries()) {
      if (i === 0) continue;
      if (writes[i]!.type === 'toolResult') expect(m).toEqual(foldedSkeletonOf(writes[i] as ToolResultMessage));
      else expect(isCollapsed(m)).toBe(true);
    }
  });

  it('无 user 消息形：首条 user 保护句空转、不抛——全部 assistant 可折（入预算形折至达标且尾部原样；耗尽形全占位）', () => {
    const log = makeLog('s-no-user');
    for (let i = 1; i <= 40; i++) {
      log.append('assistant/message', { content: [{ type: 'text', text: `${ASSISTANT_TEXT}（第 ${i} 答）` }] });
    }
    const before = log.projection();
    // 夹具自证：素材无 user 消息（40 条 assistant——尾部缓冲由投影快照折入）
    expect(before).toHaveLength(40);
    expect(before.every((m) => m.type === 'assistant')).toBe(true);
    const budget = Math.floor(materialTokensOf(before) / 2);
    const r = prepareTranscript(before, budget, { reason: 'overflow' }); // 不抛（无保护对象）
    expect(r.stage).toBe('old-texts-collapsed');
    expect(materialTokensOf(r.messages)).toBeLessThanOrEqual(budget);
    const folded = before.flatMap((m, i) => (r.messages[i] !== m ? [i] : []));
    expect(folded.length).toBeGreaterThan(0);
    expect(folded).toEqual(before.slice(0, folded.length).map((_, i) => i)); // 自 index 0 起的连续前缀——无保护对象
    expect(r.messages.at(-1)).toBe(before.at(-1));
    const e = prepareTranscript(before, 10, { reason: 'overflow' });
    expect(e.stage).toBe('exhausted');
    expect(e.messages.every(isCollapsed)).toBe(true);
  });

  it('替换后消息键集恰 { type, seq, content }（toolCalls / usage / stopReason / errorMessage / source 一并不进素材）；占位 N = 被替换前〔级②处置后〕逐消息 pretty JSON 长度（UTF-16 单元）', () => {
    const log = makeLog('s-shape');
    addTurn(log, '开场短问'); // 首条非载体 user——受保护
    log.append('turn/start', {});
    // 超帽长 user（9_000 UTF-16 单元 → 级②截断保头）——含代理对：UTF-16 单元数 ≠ 码点数
    log.append('user/message', { content: '长😀'.repeat(4_500), source: 'user' });
    log.append('assistant/message', {
      content: [{ type: 'text', text: '答'.repeat(1_200) }],
      usage: { input: 10, output: 5 },
      stopReason: 'error',
      errorMessage: '出错了',
    });
    log.append('tool/call', { toolCallId: 'tc-1', name: 'write_file', arguments: writeArguments(1, 50) });
    log.append('tool/result', { toolCallId: 'tc-1', content: '写入完成', meta: writeMeta(1, 50) });
    log.append('turn/end', { reason: 'completed' });
    log.append('user/message', { content: '[COMPACTION-SUMMARY] 前次摘要载体', source: 'compaction' });
    log.append('assistant/message', { content: [{ type: 'text', text: '承前次摘要续答' }] });
    addTurn(log, '收尾短问');
    const before = log.projection();
    // 夹具自证：次序 = 受保护 user 及其答 / 长 user / 携 usage·错误位·toolCall 的 assistant / toolResult / 载体 / assistant / 收尾两条
    expect(before.map((m) => m.type)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
      'toolResult',
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    expect((before[5] as UserMessage).source).toBe('compaction');
    expect(JSON.stringify(before)).toContain('出错了'); // errorMessage 在原素材
    const threeLevel = threeLevelOf(before);
    const r = prepareTranscript(before, 10, { reason: 'overflow' });
    expect(r.stage).toBe('exhausted');
    expect(r.messages[0]).toBe(before[0]);
    const serialized = JSON.stringify(r.messages);
    for (const absent of ['toolCalls', '"usage"', 'stopReason', 'errorMessage', 'COMPACTION-SUMMARY', '出错了']) {
      expect(serialized).not.toContain(absent);
    }
    for (const [i, got] of r.messages.entries()) {
      const form = threeLevel[i]!;
      if (i === 0) continue;
      if (form.type === 'toolResult') {
        expect(got).toEqual(foldedSkeletonOf(before[i] as ToolResultMessage));
        continue;
      }
      expect(Object.keys(got).sort()).toEqual(COLLAPSED_KEYS);
      // N = 被替换前〔级②处置后〕形的逐消息 pretty JSON 长度（UTF-16 单元）
      const n = JSON.stringify(form, null, 2).length;
      const expected =
        form.type === 'user'
          ? { type: 'user', seq: form.seq, content: foldText('user', n) }
          : { type: 'assistant', seq: form.seq, content: [{ type: 'text', text: foldText('assistant', n) }] };
      expect(got).toEqual(expected);
    }
    // N 取级②处置后形：超帽长 user 的 N = 截断形的 pretty JSON 长度（小于原串形）
    const longIndex = 2;
    expect(textOf(threeLevel[longIndex] as UserMessage)).toBe(capLong('长😀'.repeat(4_500)));
    const cappedJson = JSON.stringify(threeLevel[longIndex], null, 2);
    const cappedN = cappedJson.length;
    expect(cappedN).toBeLessThan(JSON.stringify(before[longIndex], null, 2).length);
    expect((r.messages[longIndex] as UserMessage).content).toBe(foldText('user', cappedN));
    // UTF-16 单元（非码点）：截断形含代理对——两口径互异先自证，再锁 N 取 UTF-16 单元
    expect([...cappedJson].length).toBeLessThan(cappedN);
    // 入参未被改写（原串仍在）
    expect(textOf(before[longIndex]!)).toBe('长😀'.repeat(4_500));
  });

  it('纯函数：不 mutate 入参——深冻结的素材在溢出路全程可处理（就地改写即 TypeError）、处理后与快照逐字节同', () => {
    const before = writeCallLog(8, 40_000).projection();
    deepFreeze(before);
    const snapshot = JSON.stringify(before);
    const r = prepareTranscript(before, CFG.materialBudgetTokens, { reason: 'overflow' });
    expect(r.stage).toBe('old-texts-collapsed');
    const e = prepareTranscript(before, 10, { reason: 'overflow' });
    expect(e.stage).toBe('exhausted');
    expect(JSON.stringify(before)).toBe(snapshot);
    expectWriteShape(before, 8, 40_000);
  });

  it('载体在场两形：载体居素材中段 → 被折而首条非载体 user 受保护；载体居首条（无非载体 user）→ 无保护对象、载体被折、不抛', () => {
    const carrierText = `[COMPACTION-SUMMARY] ${'摘'.repeat(3_000)}`;
    // 中段：首条非载体 user 之后是载体（source='compaction'——不计入首条判定）
    const log = makeLog('s-carrier-mid');
    addTurn(log, '首问');
    log.append('user/message', { content: carrierText, source: 'compaction' });
    for (let i = 1; i <= 60; i++) addTurn(log, `${USER_TEXT}（第 ${i} 问）`, `${ASSISTANT_TEXT}（第 ${i} 答）`);
    const before = log.projection();
    expect((before[0] as UserMessage).source).toBe('user');
    expect((before[2] as UserMessage).source).toBe('compaction');
    // 入预算形
    const r = prepareTranscript(before, CFG.materialBudgetTokens, { reason: 'overflow' });
    expect(r.stage).toBe('old-texts-collapsed');
    expect(r.messages[0]).toBe(before[0]); // 首条非载体 user 受保护
    expect(isCollapsed(r.messages[2])).toBe(true); // 载体被折（照下载体句处置）
    // 耗尽形
    const e = prepareTranscript(before, 10, { reason: 'overflow' });
    expect(e.stage).toBe('exhausted');
    expect(e.messages[0]).toBe(before[0]);
    expect(e.messages[2]).toEqual({
      type: 'user',
      seq: before[2]!.seq,
      content: foldText('user', JSON.stringify(before[2], null, 2).length),
    });
    // 居首：载体是素材唯一 user——无保护对象，载体亦被折、不抛
    const log2 = makeLog('s-carrier-first');
    log2.append('user/message', { content: carrierText, source: 'compaction' });
    for (let i = 1; i <= 40; i++) {
      log2.append('assistant/message', { content: [{ type: 'text', text: `${ASSISTANT_TEXT}（第 ${i} 答）` }] });
    }
    const before2 = log2.projection();
    expect(before2.filter((m) => m.type === 'user')).toHaveLength(1);
    const r2 = prepareTranscript(before2, 10, { reason: 'overflow' });
    expect(r2.stage).toBe('exhausted');
    expect(r2.messages.every(isCollapsed)).toBe(true);
    expect(r2.messages[0]).toEqual({
      type: 'user',
      seq: before2[0]!.seq,
      content: foldText('user', JSON.stringify(before2[0], null, 2).length),
    });
  });

  it('级④的启动条件 = 级③耗尽（「至达标即停」不等于全折）：溢出路在级③达标带内 → old-collapsed、(i) 不施（toolResult 仍带 arguments / meta）、素材与两参旧形逐条同值', () => {
    // 入参大头 + 长输出：级①截 output、级③折 output 后即入预算——级③未耗尽
    const log = makeLog('s-level3-enough');
    addTurn(log, '开场');
    log.append('turn/start', {});
    log.append('user/message', { content: '读取大文件', source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: '好的' }] });
    log.append('tool/call', { toolCallId: 'tc-1', name: 'write_file', arguments: writeArguments(1, 8_000) });
    log.append('tool/result', { toolCallId: 'tc-1', content: 'A'.repeat(20_000), meta: writeMeta(1, 8_000) });
    log.append('turn/end', { reason: 'completed' });
    for (let i = 1; i <= 10; i++) addTurn(log, `${USER_TEXT}（第 ${i} 问）`, `${ASSISTANT_TEXT}（第 ${i} 答）`);
    const before = log.projection();
    const resultIndex = before.findIndex((m) => m.type === 'toolResult');
    expect(resultIndex).toBeGreaterThan(0);
    const cappedOutput = capResult('A'.repeat(20_000));
    // 量尺：级①②后的量 t2 与级③再折 output 后的量 t3——预算取两者中点（级③达标带内）
    const withOutput = (output: string) =>
      before.map((m, i) => (i === resultIndex ? { ...(m as ToolResultMessage), output } : m));
    const t2 = materialTokensOf(withOutput(cappedOutput));
    const t3 = materialTokensOf(withOutput(foldResult(cappedOutput, 'write_file')));
    const budget = Math.floor((t2 + t3) / 2);
    expect(t2).toBeGreaterThan(budget);
    expect(t3).toBeLessThanOrEqual(budget);
    // 两参旧形（三级）与溢出路同带同值——级④未启动
    const legacy = prepareTranscript(before, budget);
    expect(legacy.stage).toBe('old-collapsed');
    const r = prepareTranscript(before, budget, { reason: 'overflow' });
    expect(r.stage).toBe('old-collapsed');
    expect(r.messages).toEqual(legacy.messages);
    // (i) 不施：级③之后的 toolResult 仍带入参副本与审计位（残余剥离只在级③耗尽后）
    const result = r.messages[resultIndex] as ToolResultMessage;
    expect(result.arguments).toBe(writeArguments(1, 8_000));
    expect(result.meta).toEqual(writeMeta(1, 8_000));
    expect(result.output).toBe(foldResult(cappedOutput, 'write_file'));
  });

  it('溢出路降级序全序（预算递减 → full → results-capped → texts-capped → old-collapsed → results-stripped → old-texts-collapsed → exhausted：相邻恰递进一级、不回退不跳档）', () => {
    // 混合夹具：超帽工具结果（级①）+ 超帽长文本（级②）+ 入参 / meta 副本（级④(i)）+ 多条 user / assistant（级④(ii)）
    const log = makeLog('s-order');
    addTurn(log, '开场');
    log.append('turn/start', {});
    log.append('user/message', { content: '读取大文件', source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: '乙'.repeat(8_000) }] });
    log.append('tool/call', {
      toolCallId: 'tc-big',
      name: 'read_file',
      arguments: JSON.stringify({ path: '/tmp/big.txt', blob: 'a'.repeat(8_000) }),
    });
    log.append('tool/result', {
      toolCallId: 'tc-big',
      content: 'A'.repeat(20_000),
      meta: { bytes: 20_000, blob: 'b'.repeat(4_000) },
    });
    log.append('turn/end', { reason: 'completed' });
    for (let i = 1; i <= 30; i++) addTurn(log, `${USER_TEXT}（第 ${i} 问）`, `${ASSISTANT_TEXT}（第 ${i} 答）`);
    const before = log.projection();
    const order: MaterialStage[] = [
      'full',
      'results-capped',
      'texts-capped',
      'old-collapsed',
      'results-stripped',
      'old-texts-collapsed',
      'exhausted',
    ];
    const seen: MaterialStage[] = [];
    // 预算自「全量 + 1」起每 250 token 递减扫到 10——各档带宽远大于步长（夹具自证：七档皆被观测到）。
    // 步长 50 → 250（2026-12-06 改基 dev 后 CI coverage 作业连红两轮）：本用例每次迭代把全量素材
    // 重新过一遍 prepareTranscript（约 5.3 万 token 素材 × 一千余次），插桩下约慢一个量级、
    // 贴 15s 缺省超时。实测各档预算带宽（步长 10 的探针）：full 仅在顶端约 40 token（扫描起点
    // 恒落在其内）、old-collapsed ≈ 990、texts-capped ≈ 2,380、results-stripped ≈ 3,000——
    // 最窄的非顶端带宽仍是步长的近 4 倍；步长过粗会跳档，下方「七档皆被观测到」的断言即红。
    for (let budget = materialTokensOf(before) + 1; budget >= 10; budget -= 250) {
      const stage = prepareTranscript(before, budget, { reason: 'overflow' }).stage;
      if (seen.at(-1) !== stage) seen.push(stage);
    }
    for (let i = 1; i < seen.length; i++) {
      expect(order.indexOf(seen[i]!), `${seen[i - 1]} → ${seen[i]}`).toBe(order.indexOf(seen[i - 1]!) + 1);
    }
    expect(seen).toEqual(order);
  });

  it('级④(i) 两字段各自独立剥离——单字段在场形（码面冷读甲路须修 R1）：仅 arguments（工具不给 details——生产主流形）/ 仅 meta（孤结果）/ 两字段同在场，经真 SessionLog 落账', () => {
    const ARG = JSON.stringify({ path: '/tmp/only-args.txt', content: 'a'.repeat(40_000) });
    const META = { path: '/tmp/orphan.txt', bytes: 40_000, note: 'm'.repeat(40_000) };
    const log = makeLog('s-single-field');
    // 轮 0：孤 tool/result 既无对应 tool/call 也不携 meta → toolResult「两字段皆缺」——置于带残余的三形之前：
    // 全量步不得被无残余条目截断（码面冷读甲路说明级 J1——(i) 循环的 continue 改 break 即红）
    log.append('turn/start', {});
    log.append('user/message', { content: '裸结果的孤条', source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: '好的' }] });
    log.append('tool/result', { toolCallId: 'tc-bare', content: '裸结果' });
    log.append('turn/end', { reason: 'completed' });
    // 轮 1：tool/call（大入参）+ tool/result 不携 meta → toolResult「仅 arguments」
    log.append('turn/start', {});
    log.append('user/message', { content: '只带入参的一次调用', source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: '好的' }] });
    log.append('tool/call', { toolCallId: 'tc-args', name: 'write_file', arguments: ARG });
    log.append('tool/result', { toolCallId: 'tc-args', content: '写入完成' });
    log.append('turn/end', { reason: 'completed' });
    // 轮 2：同上但 tool/result 携 meta → 两字段同在场
    log.append('turn/start', {});
    log.append('user/message', { content: '入参与审计位都在的一次调用', source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: '好的' }] });
    log.append('tool/call', { toolCallId: 'tc-both', name: 'write_file', arguments: ARG });
    log.append('tool/result', { toolCallId: 'tc-both', content: '写入完成', meta: { path: '/tmp/both.txt' } });
    log.append('turn/end', { reason: 'completed' });
    // 轮 3：孤 tool/result（无对应 tool/call、携大 meta）→ toolResult「仅 meta」
    log.append('turn/start', {});
    log.append('user/message', { content: '只有结果的孤条', source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: '好的' }] });
    log.append('tool/result', { toolCallId: 'tc-orphan', content: '孤儿结果', meta: META });
    log.append('turn/end', { reason: 'completed' });
    const before = log.projection();
    const shapesOf = (messages: readonly unknown[]): boolean[][] =>
      messages
        .filter((m): m is ToolResultMessage => (m as ProjectedMessage).type === 'toolResult')
        .map((m) => [m.arguments !== undefined, m.meta !== undefined]);
    // 夹具自证：四形恰为「两字段皆缺 / 仅 arguments / 两字段同在场 / 仅 meta」（本锁对「早退只看单字段」两条变异
    // 与「全量步被无残余条目截断」一条变异皆有区分力）
    expect(shapesOf(before)).toEqual([
      [false, false],
      [true, false],
      [true, true],
      [false, true],
    ]);
    // 锁 1（溢出路耗尽形）：四形的两个字段值皆不在场、骨架六键、output = 级③占位；素材不含入参 / meta 正文
    const exhausted = prepareTranscript(before, 10, { reason: 'overflow' });
    expect(exhausted.stage).toBe('exhausted');
    for (const got of exhausted.messages) {
      if (got.type !== 'toolResult') continue;
      expect(got.arguments).toBeUndefined();
      expect(got.meta).toBeUndefined();
      expect(Object.keys(got).sort()).toEqual(['isError', 'output', 'seq', 'toolCallId', 'toolName', 'type']);
    }
    const serialized = JSON.stringify(exhausted.messages);
    expect(serialized).not.toContain('a'.repeat(1_000));
    expect(serialized).not.toContain('m'.repeat(1_000));
    // 四条 toolResult 的 output 皆为级③占位（孤结果的 toolName 为空串——占位词不带工具名）
    expect(serialized.match(/工具结果折叠占位：/g)).toHaveLength(4);
    // 锁 2（(i)-单独达标带内）：预算 = 仅施 (i) 后的量 → results-stripped、量 = 测试侧模型、零折叠
    const threeLevel = threeLevelOf(before);
    const t3 = materialTokensOf(threeLevel);
    const tStrip = materialTokensOf(strippedOf(threeLevel));
    expect(t3).toBeGreaterThan(tStrip);
    const stripped = prepareTranscript(before, tStrip, { reason: 'overflow' });
    expect(stripped.stage).toBe('results-stripped');
    expect(materialTokensOf(stripped.messages)).toBe(tStrip);
    expect(stripped.messages.filter((m) => isCollapsed(m))).toHaveLength(0);
    // 对照（级④不属两路）：阈值路 / 手动路同素材仍各带原字段
    for (const reason of ['threshold', 'manual'] as const) {
      const r = prepareTranscript(before, 10, { reason });
      expect(r.stage).toBe('exhausted');
      expect(shapesOf(r.messages)).toEqual([
        [false, false],
        [true, false],
        [true, true],
        [false, true],
      ]);
    }
  });

  /**
   * EventSource 闭集（contracts/types.ts——投影消息 source 的全部取值）除前次摘要载体外的成员 + source 缺席形。
   * 「非载体 user」= 规范字面补集：任一注入源的 user 作素材首条非载体 user 皆受保护（码面冷读乙路须修 R1′——
   * 单钉 schedule 一例可被「只认 user + schedule」的窄化变异绕过；channel:* 是真用户输入经具名通道的源）。
   */
  const NON_CARRIER_SOURCES: ReadonlyArray<string | undefined> = [
    'user',
    'channel:webui',
    'schedule',
    'subagent-settled',
    'subagent-approval-pending',
    'budget-extended',
    'plugin:issue',
    'session:s-9',
    undefined,
    // 闭集外字面量（旧日志向前兼容形——读侧 parseEventSource 按 user 同视；码面冷读收尾确认二轮甲路 N6′ / 乙路 S10）：
    // 「非载体 user」是字面补集，允许表恰等于闭集的窄化亦须红
    'legacy:trigger',
  ];
  describe.each(NON_CARRIER_SOURCES.map((source) => [source ?? '(缺席)', source] as const))(
    '素材首条非载体 user 的 source = %s',
    (label, source) => {
      it('受保护不被折；紧随的 assistant 已折', () => {
        const log = makeLog(`s-src-${label.replace(/[^a-z0-9]/gi, '-')}`);
        log.append(
          'user/message',
          source === undefined ? { content: '无归因位的输入' } : { content: `注入输入（${source}）`, source },
        );
        log.append('turn/start', {});
        log.append('assistant/message', { content: [{ type: 'text', text: '注入后的首答' }] });
        log.append('turn/end', { reason: 'completed' });
        for (let i = 1; i <= 106; i++) {
          addTurn(log, `${USER_TEXT}（第 ${i} 问）`, `${ASSISTANT_TEXT}（第 ${i} 答）`);
        }
        const before = log.projection();
        const idx = before.findIndex((m) => m.type === 'user' && m.source === source);
        expect(idx).toBe(0); // 夹具自证：该注入源的 user 居素材首位
        const r = prepareTranscript(before, CFG.materialBudgetTokens, { reason: 'overflow' });
        expect(r.stage).toBe('old-texts-collapsed');
        // 受保护：同引用、未被替换为占位；紧随的 assistant 已折
        expect(r.messages[idx]).toBe(before[idx]);
        expect(JSON.stringify(r.messages[idx])).not.toContain('旧消息折叠占位');
        expect(JSON.stringify(r.messages[idx + 1])).toContain('旧消息折叠占位：assistant，原 ');
      });
    },
  );

  it('载体居素材首位、其后有非载体 user（防御位第三形——码面冷读乙路说明级 S7）：载体不享保护、被折；首条非载体 user 受保护', () => {
    const log = makeLog('s-carrier-first');
    log.append('user/message', { content: '[COMPACTION-SUMMARY] 前次摘要', source: 'compaction' });
    log.append('turn/start', {});
    log.append('user/message', { content: '首条非载体 user', source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: '答' }] });
    log.append('turn/end', { reason: 'completed' });
    for (let i = 1; i <= 106; i++) addTurn(log, `${USER_TEXT}（第 ${i} 问）`, `${ASSISTANT_TEXT}（第 ${i} 答）`);
    const before = log.projection();
    expect(before[0]!.type).toBe('user');
    expect((before[0] as UserMessage).source).toBe('compaction'); // 夹具自证：素材首位是载体
    expect((before[1] as UserMessage).source).toBe('user');
    const r = prepareTranscript(before, CFG.materialBudgetTokens, { reason: 'overflow' });
    expect(r.stage).toBe('old-texts-collapsed');
    expect(r.messages[0]).not.toBe(before[0]); // 载体被折——保护只给首条非载体 user
    expect(JSON.stringify(r.messages[0])).toContain('旧消息折叠占位：user，原 ');
    expect(r.messages[1]).toBe(before[1]); // 首条非载体 user 原样
    expect(JSON.stringify(r.messages[2])).toContain('旧消息折叠占位：assistant，原 ');
  });
});

/** 汉字长文本夹具（批 D·④ 汉字道换算锁用——n 字纯汉字 user 消息 × 2 轮） */
function hanTextLog(hanChars: number): SessionLog {
  const log = makeLog();
  addTurn(log, '问'.repeat(hanChars));
  addTurn(log, '收尾');
  return log;
}

describe('inCooldown', () => {
  it('未压过（null）不冷却；成功后冷却窗内抑制、窗外放行', () => {
    expect(inCooldown(null, 0, CFG)).toBe(false);
    expect(inCooldown(1_000, 1_000 + CFG.cooldownMs - 1, CFG)).toBe(true);
    expect(inCooldown(1_000, 1_000 + CFG.cooldownMs, CFG)).toBe(false);
  });
});

describe('materialChars 口径注记（G6 词法锁——行为等价注释勘正）', () => {
  it('注释如实声明 pretty 计量与 compact 口径有意分立（关键句恰一处——再漂移即本锁红）', () => {
    // 行为面自洽（素材以 pretty 形发模型——buildSummaryPrompt 同式），不改
    // 实现；锁的是注记诚实性：宣称与 occludedChars「同源」是假同源（pretty
    // vs compact 两把尺），勘正句在场且单源。
    const source = readFileSync(new URL('./policy.ts', import.meta.url), 'utf8');
    expect(source.split('素材尺=发出形、预算尺=compact 形').length - 1).toBe(1);
    // 实现形仍单源 pretty（搬实现需同步校验预算档断言——风险大于收益，不搬）
    expect(source.split('JSON.stringify(m, null, 2)').length - 1).toBe(1);
    // 批 D·④ 两尺注记（05 §2.1「摘要参数」行尾主控补充注 ①）：预算折算与阈值兜底估算
    // 同分道函数同系数**不是同尺**——素材尺（pretty JSON）与兜底尺（紧凑 JSON）不并，
    // 码面头注明记（关键句恰一处——再漂移即本锁红）
    expect(source.split('同分道函数同系数、不是同尺').length - 1).toBe(1);
    // 换算走公开面同函数（session splitCharCounts 分道 + 本件 estimateTokensOf 系数）——零第二套换算
    expect(source).toContain('splitCharCounts(');
  });
});

/* ---------------- 批 C·④ 估算兜底 CJK 分道（05 §3.1「projectedJsonChars 可加性」2026-12-05 批注——上下文自动压缩修复） ---------------- */

describe('批 C·④ 估算兜底 CJK 分道：换算式与三形精度锁', () => {
  /**
   * 校准参照（研究综合档实测——glm-5.4 每汉字 ≈ 0.58 token；ASCII ≈ 4 字 / token；
   * 落码批未独立复测）：参照值 = 同一双道计数 × 校准系数。精度锁断言估算 / 参照 ∈
   * [0.95, 1.10]——系数上取整（0.6 / 0.58 ≈ 1.034）落在界内。
   */
  const REF_HAN_TOKENS = 0.58;
  const REF_OTHER_TOKENS = 0.25;
  /** 三形样张（经真投影：SessionLog 落账 → projectedCharCounts——含逐消息 JSON 包装的 ASCII） */
  const HAN_TEXT = '请把下面这段话逐句改写得更加简洁，同时保留原意与专有名词的写法，不要遗漏任何一条要点。'.repeat(8);
  const ASCII_TEXT = 'Rewrite each sentence below more concisely, keep the original meaning and proper nouns. '.repeat(
    8,
  );
  const MIXED_TEXT = `${HAN_TEXT}${ASCII_TEXT}`;
  function countsOf(texts: readonly string[]): ProjectedCharCounts {
    const log = makeLog();
    for (const text of texts) addTurn(log, text, '');
    return log.projectedCharCounts();
  }
  const ratioOf = (counts: ProjectedCharCounts): number =>
    estimateTokensOf(counts) / (counts.han * REF_HAN_TOKENS + counts.other * REF_OTHER_TOKENS);

  it('换算式 = ceil(汉字 × 0.6 + 其余 / 4)；零投影 → 判阈 null（两尺皆 0）', () => {
    expect(HAN_CHARS_PER_TOKEN).toBe(0.6);
    expect(estimateTokensOf({ han: 0, other: 0 })).toBe(0);
    expect(estimateTokensOf({ han: 1_000, other: 0 })).toBe(600);
    expect(estimateTokensOf({ han: 0, other: 4_000 })).toBe(1_000);
    expect(estimateTokensOf({ han: 500, other: 2_000 })).toBe(800);
    expect(estimateTokensOf({ han: 1, other: 1 })).toBe(1); // ceil(0.85)
    expect(evaluateThreshold({ usageTokens: null, projectedChars: { han: 0, other: 0 }, config: CFG })).toBeNull();
  });

  it('三形精度锁：纯中文 / 中英混合 / 纯 ASCII——估算相对校准参照的误差上界 ±10%（经真投影）', () => {
    const han = countsOf([HAN_TEXT]);
    const mixed = countsOf([MIXED_TEXT]);
    const ascii = countsOf([ASCII_TEXT]);
    // 分道正确性：样张汉字数 = 汉字道计数（JSON 包装与 ASCII 不入汉字道）；纯 ASCII 样张汉字道为 0
    const hanInText = [...HAN_TEXT].filter((ch) => /[㐀-鿿]/.test(ch)).length;
    expect(han.han).toBe(hanInText);
    expect(ascii.han).toBe(0);
    expect(mixed.han).toBe(hanInText);
    for (const [label, counts] of [
      ['纯中文', han],
      ['中英混合', mixed],
      ['纯 ASCII', ascii],
    ] as const) {
      const ratio = ratioOf(counts);
      expect(ratio, label).toBeGreaterThanOrEqual(0.95);
      expect(ratio, label).toBeLessThanOrEqual(1.1);
    }
  });

  it('修前低估形对照：纯中文样张的单道 chars/4 对校准参照低估约 2.3 倍（≤ 0.6），分道后回到界内；ASCII 两道同值', () => {
    const han = countsOf([HAN_TEXT]);
    const ascii = countsOf([ASCII_TEXT]);
    const singleChannel = (counts: ProjectedCharCounts): number => Math.ceil((counts.han + counts.other) / 4);
    const hanReference = han.han * REF_HAN_TOKENS + han.other * REF_OTHER_TOKENS;
    expect(singleChannel(han) / hanReference).toBeLessThanOrEqual(0.6); // 修前静默形：判 below
    expect(estimateTokensOf(han) / hanReference).toBeGreaterThan(0.95);
    // ASCII：分道换算与单道同值（其余道 / 4）
    expect(estimateTokensOf(ascii)).toBe(singleChannel(ascii));
  });

  it('判阈接线：估算路 estTokens = estimateTokensOf(投影双道)；fire 判据式不变', () => {
    const log = makeLog();
    // 200 轮 × 每轮约 360 汉字：分道估算 ≈ 200 × (360 × 0.6 + 包装 / 4) ≈ 4.5 万 → 加上轮次翻倍至 64K 触发线之上；
    // 单道 chars/4 ≈ 200 × 480 / 4 ≈ 2.4 万——仍低于触发线（修前静默形的对照量级）
    for (let i = 0; i < 400; i++) addTurn(log, HAN_TEXT, '');
    const counts = log.projectedCharCounts();
    const verdict = evaluateThreshold({
      usageTokens: null,
      projectedChars: counts,
      contextWindow: 128_000,
      config: CFG,
    });
    expect(verdict).toMatchObject({ basis: 'estimate', effectiveWindow: 128_000 });
    expect(verdict!.estTokens).toBe(estimateTokensOf(counts));
    expect(verdict!.fire).toBe(estimateTokensOf(counts) / 128_000 >= CFG.thresholdRatio);
    // 修前对照：同投影按单道 chars/4 不触发、分道后触发（中文长会话的静默形）
    expect(Math.ceil(log.projectedChars() / 4) / 128_000 >= CFG.thresholdRatio).toBe(false);
    expect(verdict!.fire).toBe(true);
  });
});

/* ---------------- 压缩批 E 规划面（续接完整性律——多区间单块压缩；05 §2.1 区间规划防嵌套段行尾 2026-12-06 规范先行批注） ---------------- */

/** 摘要载体判定（投影消息形） */
const isCarrierMessage = (message: ProjectedMessage): boolean =>
  message.type === 'user' && message.source === 'compaction';

/** run 路桥接计量笔（真实驱动形：assistant 落账后 settled 窗扫转抄一笔 llm/usage——零投影） */
function usageLedgerAt(log: SessionLog): void {
  log.append('llm/usage', {
    callId: `usage:${log.events().length}`,
    model: 'seed/m1',
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    priority: 'foreground',
  });
}

/**
 * 真驱动形问答回合：`user/message → turn/start → assistant/message → turn/end → llm/usage`
 * （每轮 5 事件、2 条投影消息）。user/message 先落、后起 turn——提交序同真实驱动。
 */
function driverQaTurn(log: SessionLog, label: string): void {
  log.append('user/message', { content: `任务 ${label}`, source: 'user' });
  log.append('turn/start', {});
  log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${label}` }], stopReason: 'stop' });
  log.append('turn/end', { reason: 'completed' });
  usageLedgerAt(log);
}

/** 真驱动形工具回合：user → turn/start → assistant(toolUse) → call ×n → result ×n → 收尾答 → turn/end → 计量笔 */
function driverToolTurn(log: SessionLog, label: string, options: { calls?: number; resultChars?: number } = {}): void {
  const calls = options.calls ?? 1;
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
      content: `结果 ${label}-${k}。${'果'.repeat(options.resultChars ?? 200)}`,
    });
  }
  log.append('assistant/message', {
    content: [{ type: 'text', text: `收尾答 ${label}` }],
    stopReason: 'stop',
  });
  log.append('turn/end', { reason: 'completed' });
  usageLedgerAt(log);
}

/** 续入轮（真实驱动形：turn/start 无 user/message——请求随重播种的投影续入） */
function driverResumedTurn(log: SessionLog, label: string): void {
  log.append('turn/start', {});
  log.append('request/header', { config: { model: 'seed/m1' } });
  log.append('assistant/message', { content: [{ type: 'text', text: `续入答 ${label}` }], stopReason: 'stop' });
  log.append('turn/end', { reason: 'completed' });
  usageLedgerAt(log);
}

/** 事件区间全列（溯源用） */
const seqsBetween = (start: number, end: number): number[] => {
  const out: number[] = [];
  for (let seq = start; seq <= end; seq += 1) out.push(seq);
  return out;
};

/**
 * 失败尾 + retry 载体（driver occludeFailedTail 同形：区间 = [错误 assistant, durable 高水位]——
 * 盖住垫底的 turn/end 与零笔计量；信封随 `llm/retry{phase:'scheduled'}` 携带）。
 * `withUser` = 失败轮是普通回合；缺省 = 续入轮形态（turn/start 起——「续入轮首请求即败」形）。
 * 返回蒙布区间起止与载体 seq。
 */
function retryCarrierAt(
  log: SessionLog,
  options: { withUser?: boolean; ledger?: boolean } = {},
): { maskStart: number; maskEnd: number; carrier: number } {
  if (options.withUser === true) log.append('user/message', { content: '将失败的指令', source: 'user' });
  log.append('turn/start', {});
  log.append('request/header', { config: { model: 'seed/m1' } });
  const corpse = log.append('assistant/message', {
    content: [],
    stopReason: 'error',
    errorMessage: 'prompt is too long: 213462 tokens > 200000 maximum',
  });
  log.append('turn/end', { reason: 'error' });
  if (options.ledger !== false) usageLedgerAt(log);
  const maskEnd = log.events().length - 1;
  const carrier = log.appendWithSurfaceOp(
    'llm/retry',
    { attempt: 1, maxAttempts: 5, delayMs: 0, phase: 'scheduled', reason: 'overflow' },
    { op: 'replace', start: corpse.seq, end: maskEnd },
    seqsBetween(corpse.seq, maskEnd),
  ).seq;
  return { maskStart: corpse.seq, maskEnd, carrier };
}

/** 经正门写入一个完整压缩块（start + 载体 + 遮蔽指令 + 闭段事件——服务四件同形；区间须过正门） */
function writeBlockVia(
  log: SessionLog,
  covered: { start: number; end: number },
  text = '块摘要',
): { head: number; carrier: number; surface: number; end: number } {
  const head = log.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' }).seq;
  const carrier = log.append('user/message', { content: `${SUMMARY_PREFIX} ${text}`, source: 'compaction' }).seq;
  const surface = log.appendWithSurfaceOp(
    'compaction/surface',
    { summarySeq: carrier },
    { op: 'replace', ...covered },
    [...seqsBetween(covered.start, covered.end), carrier],
  ).seq;
  const end = log.append('compaction/end', { reason: 'completed' }).seq;
  return { head, carrier, surface, end };
}

/** 孤儿块首（有载体无 surface——fork 切点在载体之后 / write-behind 批边界崩溃窗；withAbort = 带合成闭段） */
function orphanHeadAt(log: SessionLog, withAbort: boolean): { head: number; carrier: number } {
  const head = log.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' }).seq;
  const carrier = log.append('user/message', { content: `${SUMMARY_PREFIX} 孤儿摘要`, source: 'compaction' }).seq;
  if (withAbort) log.append('compaction/end', { reason: 'aborted' });
  return { head, carrier };
}

/** 旧两事件形自救块（载体 + 携信封 surface、无 compaction/start——批 E 前的溢出自救落账形） */
function writeOldFormRescue(log: SessionLog, covered: { start: number; end: number }): { carrier: number } {
  const carrier = log.append('user/message', { content: `${SUMMARY_PREFIX} 旧形自救摘要`, source: 'compaction' }).seq;
  log.appendWithSurfaceOp('compaction/surface', { summarySeq: carrier }, { op: 'replace', ...covered }, [
    ...seqsBetween(covered.start, covered.end),
    carrier,
  ]);
  log.append('compaction/end', { reason: 'completed' });
  return { carrier };
}

/**
 * 独立对拍尺——触发时刻 tail 界的锚位候选（与规划器同式的镜像：末 tailKeep 条首条 seq − 1，与最近
 * turn/end 取小后过终点规范化；锚落摘要载体时——窗内仅一枚载体才后移一位〔其后无实消息 = null〕、
 * 另有载体不后移〔收到块首之前〕）。不含 T 级终点侧块首守卫（守卫只向块首侧移动终点）。
 */
function tailCandidateMirror(log: SessionLog, tailKeep: number): number | null {
  const events = log.events();
  const messages = log.projection();
  let boundary = -1;
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i]!.type === 'turn/end') {
      boundary = events[i]!.seq;
      break;
    }
  }
  if (boundary < 0 || messages.length < tailKeep) return null;
  const anchorIndex = messages.length - tailKeep;
  const anchorSeq = messages[anchorIndex]!.seq;
  let candidate = anchorSeq - 1;
  if (isCarrierMessage(messages[anchorIndex]!)) {
    const carriersInTail = messages.slice(messages.length - tailKeep).filter(isCarrierMessage).length;
    if (carriersInTail === 1) {
      const next = anchorIndex + 1;
      if (next >= messages.length) return null;
      candidate = messages[next]!.seq - 1;
    } else {
      const head = events[anchorSeq - 1];
      if (head?.type === 'compaction/start') candidate = head.seq - 1;
    }
  }
  return normalizeSegmentEnd(Math.min(boundary, candidate), events, messages);
}

/** 区间表不变式：seq 升序、互不相交、各 start ≤ end */
const rangesAreOrderedDisjoint = (ranges: readonly SegmentRange[]): boolean =>
  ranges.every((range, index) => range.start <= range.end && (index === 0 || range.start > ranges[index - 1]!.end));

/** 区间并集是否含 seq */
const unionHas = (ranges: readonly SegmentRange[], seq: number): boolean =>
  ranges.some((range) => seq >= range.start && seq <= range.end);

const planOf = (log: SessionLog, tailKeep: number) =>
  planSegment({ events: log.events(), messages: log.projection(), tailKeep });

describe('压缩批 E 规划面：多区间续规划、tail 界钉 T、块首成段、终点侧块首守卫（05 §2.1 区间规划防嵌套段行尾 2026-12-06 规范先行批注）', () => {
  it('多区间续规划：首段 = 现行规划器原样给出的那一段；retry 蒙布与其后的压缩块首成孔——块首段〔compaction/start, 载体〕与孔后 bulk 同案、三区间按 seq 序互不相交、并集 = T 之内全部可见消息（修前红：单区间——蒙布之后的 bulk 与块载体永不入案）', () => {
    const log = makeLog('s-e-basic');
    for (let i = 1; i <= 6; i++) driverQaTurn(log, `第${i}轮`); // 0..29
    const retry = retryCarrierAt(log, { withUser: true }); // 30..36：蒙布 + retry 载体
    const rescue = writeBlockVia(log, { start: 5, end: 14 }); // 紧随 retry 载体的自救块
    const afterRescue = log.events().length;
    for (let i = 1; i <= 5; i++) driverQaTurn(log, `增${i}`);
    const tailBound = tailCandidateMirror(log, 4)!;
    const plan = planOf(log, 4)!;
    expect(plan.ranges).toHaveLength(3);
    expect(rangesAreOrderedDisjoint(plan.ranges)).toBe(true);
    // 首区间：续接起点 = 上块遮蔽终点 + 1，止于 retry 蒙布之前（遮蔽禁界）——现行规划器原样
    expect(plan.ranges[0]).toEqual({ start: 15, end: retry.maskStart - 1 });
    // 次区间：自救块首段〔compaction/start, 载体〕——起点对齐律第六形（前件 = 携信封的 retry 载体）
    expect(plan.ranges[1]).toEqual({ start: rescue.head, end: rescue.carrier });
    // 末区间：孔后 bulk——越过蒙布、载体与自救块结构尾之后的回合首位起，收在触发时刻 T
    expect(plan.ranges[2]!.start).toBe(afterRescue);
    expect(plan.ranges.at(-1)!.end).toBe(tailBound);
    expect(plan.start).toBe(15);
    expect(plan.end).toBe(tailBound);
    // 并集 = 触发时刻投影里 [续接起点, T] 的全部可见消息按 seq 序（孔内零投影、不重不漏）
    expect(plan.occluded.map((m) => m.seq)).toEqual(
      log
        .projection()
        .filter((m) => m.seq >= 15 && m.seq <= tailBound)
        .map((m) => m.seq),
    );
    expect(plan.occludedMessages).toBe(log.projection().filter((m) => m.seq >= 15 && m.seq <= tailBound).length);
  });

  it('tail 界钉 T（工具重形 + tail 锚落工具结果的回退形）：各区间终点 ≤ T、末段终点 = T——T 按触发时刻投影取一次、不在施加前序区间的克隆上重算（克隆的虚拟载体占一个 tail 槽会把 T 后移一条实消息）（修前红：单区间止于蒙布之前、孔后 bulk 不入案）', () => {
    const log = makeLog('s-e-pin-t');
    for (let i = 1; i <= 3; i++) driverQaTurn(log, `第${i}轮`); // 0..14
    retryCarrierAt(log, { withUser: true }); // 15..21：蒙布 + 载体
    for (let i = 1; i <= 6; i++) driverToolTurn(log, `工具${i}`, { calls: 2, resultChars: 120 }); // 其后 6 个工具回合
    const tailKeep = 2;
    const anchor = log.projection()[log.projection().length - tailKeep]!;
    expect(anchor.type).toBe('toolResult'); // 断言面非空洞：锚落工具结果——T 须回退到配对完整位
    const tailBound = tailCandidateMirror(log, tailKeep)!;
    expect(endCutsToolPairing(anchor.seq - 1, log.events())).toBe(true); // 锚 − 1 本切配对
    expect(tailBound).toBeLessThan(anchor.seq - 1); // 回退后的 T
    const plan = planOf(log, tailKeep)!;
    expect(plan.ranges).toHaveLength(2);
    for (const range of plan.ranges) {
      expect(range.end).toBeLessThanOrEqual(tailBound);
      expect(endCutsToolPairing(range.end, log.events())).toBe(false); // 终点配对完整
    }
    expect(plan.ranges.at(-1)!.end).toBe(tailBound);
    // 素材 = 触发时刻投影里 [续接起点, T] 的全部可见消息（按 seq 序）——T 之内零遗漏
    expect(plan.occluded.map((m) => m.seq)).toEqual(
      log
        .projection()
        .filter((m) => m.seq >= plan.start && m.seq <= tailBound)
        .map((m) => m.seq),
    );
    // 落账后保留区 = 触发时刻末 tailKeep 条投影消息 + 本块载体——投影消息数 ≥ tailKeep（tail 多保不少保）
    expect(log.projection().filter((m) => m.seq > tailBound).length).toBeGreaterThanOrEqual(tailKeep);
  });

  it('块首成段·背靠背块：两块之间零 turn 体事件、只夹结构尾——后一块的块首经第六形〔前件 = 上一块的 compaction/surface〕成段并入；首区间并入前一块载体（修前红：后一块载体永久搁浅——规划器越过两块结构尾）', () => {
    const log = makeLog('s-e-b2b');
    for (let i = 1; i <= 6; i++) driverQaTurn(log, `第${i}轮`); // 0..29
    const blockA = writeBlockVia(log, { start: 5, end: 14 }); // 30..33
    const blockB = writeBlockVia(log, { start: 15, end: 24 }); // 34..37——紧随 A 的闭段事件
    expect(log.events()[blockB.head - 1]!.type).toBe('compaction/end');
    for (let i = 1; i <= 5; i++) driverQaTurn(log, `增${i}`);
    const tailBound = tailCandidateMirror(log, 4)!;
    const plan = planOf(log, 4)!;
    expect(plan.ranges).toHaveLength(3);
    // 首区间 = 前次 tail + 前次载体（A 的载体并入首段末元——迭代链承接）
    expect(plan.ranges[0]).toEqual({ start: 25, end: blockA.carrier });
    // 次区间 = B 的块首段〔compaction/start, 载体〕——成段条件 = 块首起点在真实日志上可过起点对齐律任一形
    expect(plan.ranges[1]).toEqual({ start: blockB.head, end: blockB.carrier });
    expect(plan.ranges.at(-1)!.end).toBe(tailBound);
    expect(unionHas(plan.ranges, blockA.carrier)).toBe(true);
    expect(unionHas(plan.ranges, blockB.carrier)).toBe(true);
  });

  it('终点侧块首守卫·规则直测（guardEndAgainstBlockHead）：(a) 终点落 compaction/start 上——载体在界内收到载体、界外退到块首前一位；(b) 终点之后零投影尾直通块首——载体在界内收到载体、界外进到块首前一位；终点已在块首前一位 / 其间夹携 surfaceOp 的事件 = 不设', () => {
    const log = makeLog('s-e-guard');
    driverQaTurn(log, '一'); // 0..4
    usageLedgerAt(log); // 5：零投影尾
    usageLedgerAt(log); // 6
    const head = log.append('compaction/start', { reason: 'threshold', willRetry: true }).seq; // 7
    const carrier = log.append('user/message', { content: '摘要', source: 'compaction' }).seq; // 8
    const events = log.events();
    expect(head).toBe(7);
    // (b) 终点在零投影尾上（计量笔@5），下一个块首@7：载体在界内 → 收到载体；界外 → 块首前一位
    expect(guardEndAgainstBlockHead(events, 5, carrier)).toBe(carrier);
    expect(guardEndAgainstBlockHead(events, 5, head)).toBe(head - 1);
    // (a) 终点恰落块首上（撕裂块首）：载体在界内 → 收到载体；界外 → 退到块首前一位
    expect(guardEndAgainstBlockHead(events, head, carrier)).toBe(carrier);
    expect(guardEndAgainstBlockHead(events, head, head)).toBe(head - 1);
    // 终点已在块首前一位 = 不设（原位返回——下一块经第三形落块首）
    expect(guardEndAgainstBlockHead(events, head - 1, carrier)).toBe(head - 1);
    // 其间夹携 surfaceOp 的事件（retry 载体）= 不设——区间不得跨过遮蔽者
    const occluded = makeLog('s-e-guard-op');
    driverQaTurn(occluded, '一');
    const retry = retryCarrierAt(occluded, { withUser: true });
    writeBlockVia(occluded, { start: 0, end: retry.maskStart - 1 }); // 块首在 retry 载体之后（区间不与蒙布相交）
    expect(guardEndAgainstBlockHead(occluded.events(), retry.maskEnd, 1_000)).toBe(retry.maskEnd);
    // 对照：起点到块首之间夹 turn 体事件 = 不设
    expect(guardEndAgainstBlockHead(occluded.events(), 0, 1_000)).toBe(0);
  });

  it('区间级守卫界钳到 T：T 级守卫把 T 进到孤儿载体、其后再经零投影尾遇界外块首——区间终点钳在 T 内（「各区间终点 ≤ T」不变式优先，界外块首留待下一块）（修前红：无 T 概念——单区间案终点不含孤儿载体）', () => {
    const log = makeLog('s-e-clamp');
    for (let i = 1; i <= 6; i++) driverQaTurn(log, `第${i}轮`); // 0..29（turn/end@28、计量笔@29）
    const orphan = orphanHeadAt(log, true); // 30..32：孤儿块首 + 合成闭段
    const settle = writeBlockVia(log, { start: 5, end: 18 }); // 33..36：结算拍块（载体@34）
    // 进行中轮（turn/start 未闭合）——tail 锚落在其消息上、最近 turn 边界仍在孤儿之前
    log.append('user/message', { content: '进行中的指令', source: 'user' }); // 37
    log.append('turn/start', {}); // 38
    log.append('assistant/message', { content: [{ type: 'text', text: '进行中的回答' }], stopReason: 'stop' }); // 39
    // raw T = 28（最近 turn/end）；T 级守卫 (b)：其后零投影尾直通孤儿块首、载体在锚位候选内 → T = 孤儿载体
    expect(tailCandidateMirror(log, 2)).toBe(28);
    const plan = planOf(log, 2)!;
    expect(plan.ranges).toHaveLength(1);
    // 末区间终点收到孤儿载体（= T）；区间级守卫 (b) 本欲再进到结算拍块首前一位（32 > T）——钳在 T
    expect(plan.ranges[0]!.end).toBe(orphan.carrier);
    expect(plan.ranges[0]!.end).toBeLessThan(settle.head);
    expect(unionHas(plan.ranges, settle.carrier)).toBe(false);
    expect(unionHas(plan.ranges, orphan.carrier)).toBe(true);
  });
});

/** 遮蔽失败尾（driver.occludeFailedTail 同形）：区间 = [maskStart, durable 高水位]，信封随 llm/retry{scheduled} 携带 */
function maskFailedTail(log: SessionLog, maskStart: number): { maskStart: number; maskEnd: number; carrier: number } {
  const maskEnd = log.events().length - 1;
  const carrier = log.appendWithSurfaceOp(
    'llm/retry',
    { attempt: 1, maxAttempts: 5, delayMs: 0, phase: 'scheduled', reason: 'overflow' },
    { op: 'replace', start: maskStart, end: maskEnd },
    seqsBetween(maskStart, maskEnd),
  ).seq;
  return { maskStart, maskEnd, carrier };
}

/**
 * 工具轮被插入块劈开（旧日志形——落账静默期律前的在飞期落账）+ 四形收尾：
 *  - ok：result → 收尾答 → turn/end → 计量笔；
 *  - okDirect：同上但不落计量笔（结算拍块首可紧随 turn/end）；
 *  - retry：result → 错误 assistant → turn/end{error} → retry 载体〔紧随 turn/end、无计量笔〕
 *    （劈开 turn 的末请求失败重试形——甲路 N1）；
 *  - overflowRetry：同 retry（溢出形）——自救块由调用方另起。
 */
function splitToolTurn(
  log: SessionLog,
  label: string,
  cover: { start: number; end: number },
  closing: 'ok' | 'okDirect' | 'retry' | 'overflowRetry',
): { holeCarrier: number; turnEnd: number; retry?: { maskStart: number; maskEnd: number; carrier: number } } {
  log.append('user/message', { content: `任务 ${label}`, source: 'user' });
  log.append('turn/start', {});
  log.append('assistant/message', { content: [{ type: 'text', text: `先查 ${label}` }], stopReason: 'toolUse' });
  log.append('tool/call', { toolCallId: `call-${label}-1`, name: 'read', arguments: '{}' });
  const hole = writeBlockVia(log, cover, '插入块摘要'); // 块劈开了 call 与其 result——让位孔
  log.append('tool/result', { toolCallId: `call-${label}-1`, content: `结果 ${label}` });
  if (closing === 'ok' || closing === 'okDirect') {
    log.append('assistant/message', { content: [{ type: 'text', text: `收尾答 ${label}` }], stopReason: 'stop' });
    const turnEnd = log.append('turn/end', { reason: 'completed' }).seq;
    if (closing === 'ok') usageLedgerAt(log);
    return { holeCarrier: hole.carrier, turnEnd };
  }
  const corpse = log.append('assistant/message', { content: [], stopReason: 'error', errorMessage: 'x' }).seq;
  const turnEnd = log.append('turn/end', { reason: 'error' }).seq;
  const retry = maskFailedTail(log, corpse);
  return { holeCarrier: hole.carrier, turnEnd, retry };
}

/**
 * 逐区间干跑审计：在未施加任何区间的日志上为每个区间建克隆（种子重放 + 本块 start / 载体）过
 * 正门只读干跑——返回拒文（空 = 零拒）。
 */
function dryRunRejectsOf(log: SessionLog, plan: SegmentPlan): string[] {
  const rejects: string[] = [];
  for (const range of plan.ranges) {
    const clone = new SessionLog({ sessionId: 'audit', seed: log.events() });
    clone.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' });
    const carrier = clone.append('user/message', { content: '摘要', source: 'compaction' });
    try {
      clone.dryRunSurfaceOp(
        'compaction/surface',
        { summarySeq: carrier.seq },
        { op: 'replace', start: range.start, end: range.end },
        [...seqsBetween(range.start, range.end), carrier.seq],
      );
    } catch (err) {
      rejects.push(`[${range.start}, ${range.end}] ${String(err)}`);
    }
  }
  return rejects;
}

/** 区间表是否覆盖 seq（含端点） */
const rangesCover = (ranges: readonly SegmentRange[], seq: number): boolean =>
  ranges.some((range) => seq >= range.start && seq <= range.end);

describe('压缩批 E 规划面：让位落点、起点推进不越不可落位的块首、撕裂余载体与逐位判据、块首段连环、空段、锚后移、区间上限（05 §2.1 区间规划防嵌套段行尾 2026-12-06 规范先行批注）', () => {
  it('让位落点两形（让位形旧日志自愈）：块插在 call 与 result 之间、结算拍块首紧随让位 turn/end（夹计量笔 / 直接紧随）——落点 = turn/end 之后首个不携 surfaceOp 且不在既有遮蔽区间内的事件位〔起点对齐第二形、不做起点推进〕，落点段〔落点 .. 结算拍块载体〕并入其载体、块后新 bulk 同案；让位孔内的插入块载体不入案（存量登记）（修前红：单区间止于插入块禁界——结算拍块载体永久搁浅）', () => {
    for (const closing of ['ok', 'okDirect'] as const) {
      const log = makeLog(`s-e-yield-${closing}`);
      for (let i = 1; i <= 5; i++) driverQaTurn(log, `第${i}轮`); // 0..24
      const split = splitToolTurn(log, '工具', { start: 5, end: 9 }, closing);
      // 结算拍块写在该 turn 的 turn/end 之后（夹计量笔 = ok；直接紧随 = okDirect）
      const settle = writeBlockVia(log, { start: 10, end: 24 }, '结算拍块摘要');
      const afterSettle = log.events().length;
      for (let i = 1; i <= 8; i++) driverQaTurn(log, `增${i}`);
      const tailBound = tailCandidateMirror(log, 6)!;
      const plan = planOf(log, 6)!;
      expect(plan.ranges).toHaveLength(3);
      // 首段止于插入块禁界（被劈 turn 余部永不遮蔽——有界让位）
      expect(plan.ranges[0]!.end).toBeLessThan(split.holeCarrier);
      expect(rangesCover(plan.ranges, split.holeCarrier)).toBe(false);
      // 让位落点段：起点 = turn/end + 1（夹计量笔形落在计量笔位；直接紧随形落在块首位），终点 = 结算拍块载体
      expect(plan.ranges[1]).toEqual({ start: split.turnEnd + 1, end: settle.carrier });
      // 孔后 bulk 同案、末段终点 = T
      expect(plan.ranges[2]!.start).toBe(afterSettle);
      expect(plan.ranges.at(-1)!.end).toBe(tailBound);
      expect(dryRunRejectsOf(log, plan)).toEqual([]);
      // 对照：插入块载体仍在投影（让位孔——被劈 turn 余部永不遮蔽）
      expect(log.projection().some((m) => m.seq === split.holeCarrier)).toBe(true);
    }
  });

  it('让位落点·劈开 turn 的末请求失败重试（retry 载体紧随 turn/end、无计量笔）：落点只越遮蔽——次段起点 = retry 载体之后、区间起点自身不携 surfaceOp（修前红：落点取 turn/end + 1 恰落在 retry 载体上——区间起点自身携带 surfaceOp、干跑恒拒）', () => {
    const log = makeLog('s-e-yield-retry');
    for (let i = 1; i <= 5; i++) driverQaTurn(log, `第${i}轮`); // 0..24
    const split = splitToolTurn(log, '工具', { start: 5, end: 9 }, 'retry');
    // 断言面非空洞：retry 载体紧随 turn/end（无计量笔）
    expect(log.events()[split.turnEnd + 1]!.seq).toBe(split.retry!.carrier);
    driverResumedTurn(log, '一');
    for (let i = 1; i <= 4; i++) driverQaTurn(log, `增${i}`);
    const plan = planOf(log, 6)!;
    const afterYield = plan.ranges.filter((range) => range.start > split.turnEnd);
    expect(afterYield.length).toBeGreaterThan(0);
    // 越遮蔽后的位置做一般起点推进（停在 turn 体位）——不含停驻律
    expect(afterYield[0]!.start).toBe(split.retry!.carrier + 1);
    for (const range of plan.ranges) {
      expect(log.events()[range.start]!.surfaceOp).toBeUndefined();
    }
    expect(dryRunRejectsOf(log, plan)).toEqual([]);
  });

  it('让位落点·自救块紧随 retry 载体（落点叠加形）：遮蔽越过后起点推进停在可落位块首〔第六形——前件 = retry 载体〕——落点段 = 自救块首段〔compaction/start, 载体〕、载体并入', () => {
    const log = makeLog('s-e-yield-rescue');
    for (let i = 1; i <= 5; i++) driverQaTurn(log, `第${i}轮`); // 0..24
    const split = splitToolTurn(log, '工具', { start: 5, end: 9 }, 'overflowRetry');
    const rescue = writeBlockVia(log, { start: 10, end: 24 }, '自救块摘要'); // 紧随 retry 载体的自救块
    driverResumedTurn(log, '一');
    for (let i = 1; i <= 4; i++) driverQaTurn(log, `增${i}`);
    const plan = planOf(log, 6)!;
    const landing = plan.ranges.find((range) => range.start > split.turnEnd)!;
    expect(landing).toEqual({ start: rescue.head, end: rescue.carrier });
    expect(log.events()[landing.start]!.type).toBe('compaction/start');
    expect(dryRunRejectsOf(log, plan)).toEqual([]);
  });

  it('让位落点·连续两次失败重试：第二枚蒙布紧随第一枚载体之后——落点越过两枚遮蔽，孔间零投影候选段不入案、其后 bulk 照常入案', () => {
    const log = makeLog('s-e-yield-double');
    for (let i = 1; i <= 5; i++) driverQaTurn(log, `第${i}轮`); // 0..24
    const split = splitToolTurn(log, '工具', { start: 5, end: 9 }, 'retry');
    log.append('turn/start', {}); // 续入首请求又败
    log.append('request/header', { config: { model: 'seed/m1' } });
    const corpse2 = log.append('assistant/message', { content: [], stopReason: 'error', errorMessage: 'y' }).seq;
    log.append('turn/end', { reason: 'error' });
    usageLedgerAt(log);
    const second = maskFailedTail(log, corpse2);
    driverResumedTurn(log, '一');
    for (let i = 1; i <= 4; i++) driverQaTurn(log, `增${i}`);
    const plan = planOf(log, 6)!;
    const afterYield = plan.ranges.filter((range) => range.start > split.turnEnd);
    expect(afterYield.length).toBeGreaterThan(0);
    expect(afterYield[0]!.start).toBeGreaterThanOrEqual(second.carrier + 1);
    expect(dryRunRejectsOf(log, plan)).toEqual([]);
  });

  it('起点推进不越不可落位的块首（既有日志两形：让位孔形 / 非让位形）——续接起点之后只隔计量笔即遇结算拍块首（无前件）且载体在界内：停驻推进前的原位取段〔原位 .. 块载体〕；载体在 T 之后 → 不停驻、下一触发并入（修前红：连同载体一并越过——永久搁浅）', () => {
    for (const splitForm of [false, true]) {
      const log = makeLog(`s-e-park-${splitForm ? 'yield' : 'plain'}`);
      for (let i = 1; i <= 6; i++) driverQaTurn(log, `第${i}轮`); // 0..29（turn/end@28、计量笔@29）
      const settle = writeBlockVia(log, { start: 5, end: 18 }, '结算拍块 A'); // 30..33：块首紧随计量笔——无第六形前件
      log.append('user/message', { content: '任务 第7轮', source: 'user' }); // 34
      log.append('turn/start', {}); // 35
      let holeCarrier: number | undefined;
      if (splitForm) {
        log.append('assistant/message', { content: [{ type: 'text', text: '先查' }], stopReason: 'toolUse' }); // 36
        log.append('tool/call', { toolCallId: 'k-1', name: 'read', arguments: '{}' }); // 37
        holeCarrier = writeBlockVia(log, { start: 19, end: 28 }, '在飞块 B').carrier; // 38..41：B 插在 call 与 result 之间
        log.append('tool/result', { toolCallId: 'k-1', content: '结果' });
      } else {
        log.append('request/header', { config: { model: 'seed/m1' } }); // 36
        writeBlockVia(log, { start: 19, end: 28 }, '在飞块 B'); // 37..40：B 紧随 request/header
      }
      log.append('assistant/message', { content: [{ type: 'text', text: '收尾答' }], stopReason: 'stop' });
      log.append('turn/end', { reason: 'completed' });
      usageLedgerAt(log);
      for (let i = 1; i <= 8; i++) driverQaTurn(log, `增${i}`);
      // 续接起点 = B 遮蔽终点 + 1 = 计量笔@29；A 的块首不可落位（前一位是计量笔）——停驻原位取段
      const plan = planOf(log, 6)!;
      expect(log.events()[29]!.type).toBe('llm/usage');
      expect(plan.ranges[0]!.start).toBe(29);
      expect(plan.ranges[0]!.end).toBe(settle.carrier); // 终点经禁界收口并入 A 载体
      expect(rangesCover(plan.ranges, settle.carrier)).toBe(true);
      expect(plan.ranges.at(-1)!.end).toBe(tailCandidateMirror(log, 6)!);
      expect(dryRunRejectsOf(log, plan)).toEqual([]);
      // 让位孔内的 B 载体（劈开配对形）不入案——存量登记
      if (holeCarrier !== undefined) expect(rangesCover(plan.ranges, holeCarrier)).toBe(false);
    }
    // 载体在 T 之后 → 不停驻、照旧推进（该触发规划 null）；T 前移后的下一触发停驻并入
    const log = makeLog('s-e-park-tail');
    for (let i = 1; i <= 6; i++) driverQaTurn(log, `第${i}轮`); // 0..29
    const settle = writeBlockVia(log, { start: 5, end: 18 }, '结算拍块 A'); // 30..33
    log.append('user/message', { content: '任务 第7轮', source: 'user' }); // 34
    log.append('turn/start', {}); // 35
    log.append('request/header', { config: { model: 'seed/m1' } }); // 36
    writeBlockVia(log, { start: 19, end: 28 }, '在飞块 B'); // 37..40
    log.append('assistant/message', { content: [{ type: 'text', text: '收尾答' }], stopReason: 'stop' }); // 41
    log.append('turn/end', { reason: 'completed' }); // 42
    usageLedgerAt(log); // 43
    // tailKeep 4：窗内两枚载体 → 不后移形 T = A 块首前一位（29）< A 载体（31）——该触发不入案
    expect(planOf(log, 4)).toBeNull();
    for (let i = 1; i <= 8; i++) driverQaTurn(log, `增${i}`);
    const later = planOf(log, 4)!;
    expect(rangesCover(later.ranges, settle.carrier)).toBe(true);
    expect(dryRunRejectsOf(log, later)).toEqual([]);
  });

  it('续接起点处的撕裂余载体（批 E 前规划器的存量）：续接起点位自身是可见摘要载体〔块首已被前块遮蔽盖住〕且原位过第三形——单点段〔载体 .. 载体〕并入；载体在 T 之后 → 不入案、下一触发并入（修前红：起点推进把它当非 turn 体事件越过——载体永久可见）', () => {
    const build = (sessionId: string, middleTurns: number, trailingTurns: number) => {
      const log = makeLog(sessionId);
      for (let i = 1; i <= 6; i++) driverQaTurn(log, `第${i}轮`); // 0..29
      const torn = writeBlockVia(log, { start: 5, end: 18 }, '被撕裂块 H'); // 30..33
      for (let i = 1; i <= middleTurns; i++) driverQaTurn(log, `中${i}`);
      // 批 E 前规划器形：下一块终点收在「起点后最近载体之前」= H 的 compaction/start——撕裂块首
      const tearer = writeBlockVia(log, { start: 19, end: torn.head }, '旧规划器块 B');
      expect(tearer.head).toBeGreaterThan(torn.carrier);
      for (let i = 1; i <= trailingTurns; i++) driverQaTurn(log, `增${i}`);
      return { log, torn };
    };
    // 形一：载体 ≤ T——单点段并入、其后区间续接
    const { log, torn } = build('s-e-torn', 2, 6);
    const plan = planOf(log, 4)!;
    expect(plan.ranges[0]).toEqual({ start: torn.carrier, end: torn.carrier });
    expect(log.events()[torn.carrier]!.type).toBe('user/message');
    expect(dryRunRejectsOf(log, plan)).toEqual([]);
    // 形二：载体在 T 之后（块 B 紧随 H、其后零新消息；tailKeep 2——不后移形 T = H 块首前一位）
    // ——该触发不入案；加轮后并入
    const deferred = build('s-e-torn-deferred', 0, 0);
    expect(planOf(deferred.log, 2)).toBeNull();
    for (let i = 1; i <= 6; i++) driverQaTurn(deferred.log, `增${i}`);
    const later = planOf(deferred.log, 2)!;
    expect(rangesCover(later.ranges, deferred.torn.carrier)).toBe(true);
    expect(dryRunRejectsOf(deferred.log, later)).toEqual([]);
  });

  it('逐位判据（单点段 / 载体停驻 / 块首停驻共用的同一助手）：原位自身是遮蔽者（retry 载体位 / 前块 surface 位 / 携信封载体）或原位到载体之间夹遮蔽者 → 不设、照旧推进（对照锁——判别力在变异自证）；干净零投影尾里的裸载体 → 停驻原位并入', () => {
    // 形一（乙路 F2）：续接起点 = 蒙布终点 + 1 = retry 载体位自身，其后零投影尾里旧两事件形自救载体
    const f2 = makeLog('s-e-lane-f2');
    for (let i = 1; i <= 8; i++) driverQaTurn(f2, `第${i}轮`); // 0..39
    const retry = retryCarrierAt(f2); // 40..45：蒙布 [42,44]、载体@45
    usageLedgerAt(f2); // 46
    const rescue = writeOldFormRescue(f2, { start: 4, end: 39 }); // 载体@47、surface@48、end@49
    const resumedAt = f2.events().length; // 50：续入轮 turn/start
    driverResumedTurn(f2, '一');
    for (let i = 1; i <= 8; i++) driverQaTurn(f2, `增${i}`);
    const f2Plan = planOf(f2, 6)!;
    // 原位（45）自身是遮蔽者 → 不设单点段 / 停驻段：零区间含 retry 载体位与旧形自救载体（留作存量）
    expect(rangesCover(f2Plan.ranges, retry.carrier)).toBe(false);
    expect(rangesCover(f2Plan.ranges, rescue.carrier)).toBe(false);
    expect(f2Plan.ranges[0]!.start).toBe(resumedAt);
    expect(dryRunRejectsOf(f2, f2Plan)).toEqual([]);
    // 形二（甲路跨拍形）：原位 = 前块末元载体之后（前块 surface 位），零投影尾里有裸载体——原位自身是遮蔽者 → 不停驻
    const cross = makeLog('s-e-lane-cross');
    for (let i = 1; i <= 6; i++) driverQaTurn(cross, `第${i}轮`); // 0..29
    const torn = writeBlockVia(cross, { start: 5, end: 18 }, '块 H'); // 30..33：surface@32
    const bare = cross.append('user/message', { content: `${SUMMARY_PREFIX} 裸载体`, source: 'compaction' }).seq; // 34
    for (let i = 1; i <= 6; i++) driverQaTurn(cross, `增${i}`); // 35..64
    // 前块区间终于 H 载体（末元）→ 续接起点 = H 的 surface 位（自身携 surfaceOp）
    const prior = writeBlockVia(cross, { start: 19, end: torn.carrier }, '前块');
    expect(prior.head).toBeGreaterThan(bare);
    const crossPlan = planOf(cross, 4)!;
    for (const range of crossPlan.ranges) {
      expect(cross.events()[range.start]!.surfaceOp).toBeUndefined();
      expect(rangesCover([range], torn.surface)).toBe(false);
    }
    expect(crossPlan.ranges[0]!.start).toBe(bare + 1); // 越过 surface / end / 裸载体，停在首个 turn 体事件
    expect(dryRunRejectsOf(cross, crossPlan)).toEqual([]);
    // 形三（F3）：续接起点位自身是携信封的 user/message 载体（装载面形）——不设单点段
    const f3 = makeLog('s-e-lane-f3');
    driverQaTurn(f3, '一'); // 0..4
    driverQaTurn(f3, '二'); // 5..9
    const envelope = f3.appendWithSurfaceOp(
      'user/message',
      { content: `${SUMMARY_PREFIX} 携信封载体`, source: 'compaction' },
      { op: 'replace', start: 6, end: 9 },
      seqsBetween(6, 9),
    ).seq; // 10：遮蔽第 2 回合的 turn 体
    f3.append('user/message', { content: `${SUMMARY_PREFIX} 裸载体`, source: 'compaction' }); // 11
    driverQaTurn(f3, '四'); // 12..16
    driverQaTurn(f3, '五'); // 17..21
    const f3Plan = planOf(f3, 2);
    expect(f3Plan).not.toBeNull();
    expect(rangesCover(f3Plan!.ranges, envelope)).toBe(false);
    expect(dryRunRejectsOf(f3, f3Plan!)).toEqual([]);
    // 形四（对照——干净零投影尾里的裸载体）：续接起点 = 计量笔、裸载体紧随其后 → 停驻原位取段、载体在内元并入
    const clean = makeLog('s-e-lane-clean');
    for (let i = 1; i <= 6; i++) driverQaTurn(clean, `第${i}轮`); // 0..29
    const cleanBare = clean.append('user/message', { content: `${SUMMARY_PREFIX} 裸载体`, source: 'compaction' }).seq; // 30
    for (let i = 1; i <= 6; i++) driverQaTurn(clean, `增${i}`); // 31..60
    writeBlockVia(clean, { start: 5, end: 28 }, '在飞块'); // 61..64：遮蔽终点 + 1 = 计量笔@29
    const cleanPlan = planOf(clean, 4)!;
    expect(cleanPlan.ranges[0]!.start).toBe(29); // 续接起点 = 计量笔（原位不动）
    expect(cleanPlan.ranges[0]!.end).toBe(tailCandidateMirror(clean, 4)!);
    expect(rangesCover(cleanPlan.ranges, cleanBare)).toBe(true);
    expect(dryRunRejectsOf(clean, cleanPlan)).toEqual([]);
  });

  it('块首段连环（相邻孤儿块首链——可达形）：第一 / 二 / 三 / 四形落位的块首段终点收到其后自身不可落位的后继块首载体（修前红：第二枚载体搁浅——下一续接起点恰落在它上面、连同载体被越过）', () => {
    const log = makeLog('s-e-chain');
    for (let i = 1; i <= 6; i++) driverQaTurn(log, `第${i}轮`); // 0..29（turn/end@28、计量笔@29）
    const o1 = orphanHeadAt(log, false); // 30..31（崩溃窗形——无 end）
    const o2 = orphanHeadAt(log, false); // 32..33
    for (let i = 1; i <= 2; i++) driverQaTurn(log, `增${i}`); // 34..43：窗内两枚载体 → 不后移
    // 首块：tail 界被最近 turn 边界压到块首之前的零投影尾上——终点侧块首守卫 (b) 进到块首前一位（计量笔@29）
    const first = planOf(log, 6)!;
    expect(first.ranges).toHaveLength(1);
    expect(first.ranges[0]!.end).toBe(29);
    expect(log.events()[29]!.type).toBe('llm/usage');
    const written = writeBlockVia(log, first.ranges[0]!); // 前块落账——遮蔽终点 = 计量笔
    for (let i = 1; i <= 4; i++) driverQaTurn(log, `再${i}`);
    // 续接起点 = 前块遮蔽终点 + 1 = o1 块首（第三形）；o2 不可落位（前件是载体）——块首段连环收到 o2 载体
    const second = planOf(log, 6)!;
    expect(second.ranges[0]).toEqual({ start: o1.head, end: o2.carrier });
    expect(rangesCover(second.ranges, o1.carrier)).toBe(true);
    expect(rangesCover(second.ranges, o2.carrier)).toBe(true);
    expect(dryRunRejectsOf(log, second)).toEqual([]);
    expect(written.head).toBeGreaterThan(o2.carrier);
  });

  it('空段不终止后续规划（连续两次失败重试的死锁形——修前红：孔后候选段零投影消息、规划器即返 null——三路恒 no-segment / nothing）：两枚蒙布之间的零投影候选段不入案、越过其禁界续规划，孔后 bulk 入案', () => {
    const log = makeLog('s-e-empty');
    for (let i = 1; i <= 6; i++) driverQaTurn(log, `第${i}轮`); // 0..29
    writeBlockVia(log, { start: 5, end: 28 }, '结算拍块 X'); // 30..33：遮蔽终点收在 turn/end@28
    for (let i = 1; i <= 2; i++) driverQaTurn(log, `中${i}`); // 34..43
    // 续入轮首请求即败 ×2：两枚蒙布之间只有 turn/start + request/header（零投影）
    log.append('turn/start', {}); // 44
    log.append('request/header', { config: { model: 'seed/m1' } }); // 45
    const corpse1 = log.append('assistant/message', { content: [], stopReason: 'error', errorMessage: 'x' }).seq; // 46
    log.append('turn/end', { reason: 'error' }); // 47
    usageLedgerAt(log); // 48
    const first = maskFailedTail(log, corpse1); // 载体@49
    log.append('turn/start', {}); // 50
    log.append('request/header', { config: { model: 'seed/m1' } }); // 51
    const corpse2 = log.append('assistant/message', { content: [], stopReason: 'error', errorMessage: 'y' }).seq; // 52
    log.append('turn/end', { reason: 'error' }); // 53
    usageLedgerAt(log); // 54
    const second = maskFailedTail(log, corpse2); // 载体@55
    const resumed = log.events().length; // 56：续入轮 turn/start
    driverResumedTurn(log, '一');
    for (let i = 1; i <= 4; i++) driverQaTurn(log, `增${i}`);
    const plan = planOf(log, 4)!;
    expect(plan).not.toBeNull(); // 修前：区间内无投影消息即返 null——孔后 bulk 永不可达
    expect(plan.ranges.length).toBeGreaterThanOrEqual(3);
    // 两枚蒙布之间〔50, 51〕零投影候选段不入案
    for (const range of plan.ranges) {
      expect(range.start <= 50 && range.end >= 50).toBe(false);
    }
    // 孔后 bulk 入案：续入轮起的区间在场、末段终点 = T
    expect(plan.ranges.some((range) => range.start === resumed)).toBe(true);
    expect(plan.ranges.at(-1)!.end).toBe(tailCandidateMirror(log, 4)!);
    expect(rangesCover(plan.ranges, first.carrier)).toBe(false);
    expect(rangesCover(plan.ranges, second.carrier)).toBe(false);
    expect(dryRunRejectsOf(log, plan)).toEqual([]);
  });

  it('tail 锚落摘要载体时锚后移一位的适用条件：末 tailKeep 条内只有这一枚载体 → 锚取其后首条实消息、载体并入首段末元、保留区 = tailKeep（修前红：载体永久搁浅——tail 界压在载体之前）；末 tailKeep 条内另有载体 → 不后移、tail 界收到块首之前（载体留待离开 tail 窗后并入）、保留区 ≥ tailKeep', () => {
    // 后移形
    const shift = makeLog('s-e-anchor-shift');
    for (let i = 1; i <= 8; i++) driverQaTurn(shift, `第${i}轮`); // 0..39
    const blockA = writeBlockVia(shift, { start: 5, end: 24 }); // 40..43：载体@41
    driverQaTurn(shift, '尾'); // 44..48：载体之后恰 tailKeep − 1 = 2 条实消息
    const anchor = shift.projection()[shift.projection().length - 3]!;
    expect(anchor.seq).toBe(blockA.carrier); // 断言面非空洞：锚落载体
    const shifted = planOf(shift, 3)!;
    expect(shifted.ranges).toHaveLength(1);
    expect(shifted.ranges[0]!.end).toBe(blockA.carrier); // 载体并入首段末元
    expect(dryRunRejectsOf(shift, shifted)).toEqual([]);
    // 不后移形：背靠背两块 + 1 轮 → 窗内两枚载体
    const keep = makeLog('s-e-anchor-keep');
    for (let i = 1; i <= 8; i++) driverQaTurn(keep, `第${i}轮`); // 0..39
    const a = writeBlockVia(keep, { start: 5, end: 14 }); // 40..43：载体@41
    const b = writeBlockVia(keep, { start: 15, end: 24 }); // 44..47：载体@45
    driverQaTurn(keep, '尾'); // 48..52
    const keepAnchor = keep.projection()[keep.projection().length - 4]!;
    expect(keepAnchor.seq).toBe(a.carrier);
    const kept = planOf(keep, 4)!;
    expect(rangesCover(kept.ranges, a.carrier)).toBe(false);
    expect(rangesCover(kept.ranges, b.carrier)).toBe(false);
    expect(kept.ranges.at(-1)!.end).toBe(a.head - 1); // tail 界收到锚位载体所在块的块首之前
    expect(dryRunRejectsOf(keep, kept)).toEqual([]);
  });

  it('区间上限 MAX_SEGMENT_RANGES = 64：孔数超上限的日志恰 64 段（seq 升序互不相交、各过干跑）、未入案部分留待下一块（修前红：单区间止于首个蒙布）', () => {
    const log = makeLog('s-e-cap');
    for (let i = 1; i <= 3; i++) driverQaTurn(log, `第${i}轮`); // 0..14
    for (let i = 1; i <= 70; i++) {
      driverQaTurn(log, `回合${i}`);
      retryCarrierAt(log); // 每回合后一枚蒙布 + retry 载体——孔
    }
    const plan = planOf(log, 2)!;
    expect(plan.ranges).toHaveLength(MAX_SEGMENT_RANGES);
    expect(rangesAreOrderedDisjoint(plan.ranges)).toBe(true);
    const tailBound = tailCandidateMirror(log, 2)!;
    for (const range of plan.ranges) expect(range.end).toBeLessThanOrEqual(tailBound);
    expect(plan.ranges.at(-1)!.end).toBeLessThan(tailBound); // 上限之外如实收场——留待
    expect(dryRunRejectsOf(log, plan)).toEqual([]);
  });
});

/* ---------------- 压缩批 E 规划面：并集预算（05 §2.1 区间规划防嵌套段行尾 2026-12-06 规范先行批注「并集预算」） ---------------- */

/** 区间内投影消息的并集估算 token（与判阈兜底同尺：紧凑 JSON 双道计数求和后折算一次） */
function rangeTokensOf(messages: readonly ProjectedMessage[], start: number, end: number): number {
  let han = 0;
  let other = 0;
  for (const message of messages) {
    if (message.seq > end) break;
    if (message.seq < start) continue;
    const counts = splitCharCounts(JSON.stringify(message));
    han += counts.han;
    other += counts.other;
  }
  return estimateTokensOf({ han, other });
}

/** 事件 seq 定位（按类型取第 n 个） */
function seqOfNth(log: SessionLog, type: string, n: number): number {
  return log.events().filter((event) => event.type === type)[n - 1]!.seq;
}

describe('压缩批 E 并集预算（fitRangesToUnionBudget 规则直测）：切分点 = 最末拟合 turn/end；切分点回退四形 + 孤儿块首形 + 回退到底收载体；两条照入路收载体', () => {
  it('将超预算的区间在 turn 边界切分：切分点 = 使「已入案 + 前半」≤ U 的最末一条 turn/end（切点只认 turn/end、前半含投影消息）、前半入案后半留待；按 seq 序入案、并集 ≤ U 即整区间入案', () => {
    const log = makeLog('s-e-budget-split');
    for (let i = 1; i <= 8; i++) driverQaTurn(log, `第${i}轮`); // 0..39：turn i = 5(i−1)..5(i−1)+4
    const messages = log.projection();
    const start = seqOfNth(log, 'turn/end', 1) + 1; // 首 turn/end 后一位（续接起点）
    const end = seqOfNth(log, 'turn/end', 6);
    const whole = rangeTokensOf(messages, start, end);
    const fourTurns = rangeTokensOf(messages, start, seqOfNth(log, 'turn/end', 4));
    const fiveTurns = rangeTokensOf(messages, start, seqOfNth(log, 'turn/end', 5));
    expect(fourTurns).toBeLessThan(fiveTurns);
    // 整区间 ≤ U → 原样入案
    expect(fitRangesToUnionBudget([{ start, end }], log.events(), messages, whole)).toEqual([{ start, end }]);
    // U 落在第 4、5 轮之间 → 切在第 4 轮 turn/end（最末一条拟合切点）；切点 = turn/end 事件
    const budget = fiveTurns - 1;
    const kept = fitRangesToUnionBudget([{ start, end }], log.events(), messages, budget)!;
    expect(kept).toEqual([{ start, end: seqOfNth(log, 'turn/end', 4) }]);
    expect(log.events()[kept[0]!.end]!.type).toBe('turn/end');
    expect(rangeTokensOf(messages, kept[0]!.start, kept[0]!.end)).toBeLessThanOrEqual(budget);
    // 按 seq 序入案：首区间整体入案后、次区间将超「U − 已入案」→ 次区间在其内切分
    const first = { start, end: seqOfNth(log, 'turn/end', 2) };
    const second = { start: first.end + 1, end };
    const two = fitRangesToUnionBudget([first, second], log.events(), messages, fiveTurns - 1)!;
    expect(two[0]).toEqual(first);
    expect(two).toHaveLength(2);
    expect(
      rangeTokensOf(messages, two[0]!.start, two[0]!.end) + rangeTokensOf(messages, two[1]!.start, two[1]!.end),
    ).toBeLessThanOrEqual(fiveTurns - 1);
    expect(two[1]!.end).toBeLessThan(second.end);
  });

  it('切分点回退四形：① 小轮 + 大轮 + 块首尾 → 切在小轮的 turn/end；② 单大轮 + 块首尾（真不可切）→ 照入整区间含载体；③ 大工具轮 + 块首尾 → 照入单元并连载体；④ 大轮 + 其后两轮 → 只照入单元本身', () => {
    /** 夹具：前置 2 轮 → 块 A〔遮蔽第 1 轮〕→ 大工具轮 → 块尾 B〔遮蔽第 2 轮〕（区间末元 = B 的载体） */
    const build = (sessionId: string, tail: 'block' | 'turns') => {
      const log = makeLog(sessionId);
      driverQaTurn(log, '前置一'); // 0..4
      driverQaTurn(log, '前置二'); // 5..9
      writeBlockVia(log, { start: 0, end: 4 }); // 10..13
      const bigStart = log.events().length;
      driverToolTurn(log, '大轮', { calls: 3, resultChars: 900 }); // 大轮（3 条 900 字结果）
      const bigEnd = log.events().length - 1; // 大轮计量笔
      let tailCarrier: number | undefined;
      if (tail === 'block') {
        tailCarrier = writeBlockVia(log, { start: 5, end: 9 }).carrier; // 块尾：载体 = 区间末元
      } else {
        driverQaTurn(log, '后一');
        driverQaTurn(log, '后二');
      }
      return { log, bigStart, bigEnd, tailCarrier };
    };
    // ② 单大轮 + 块首尾：大轮自身 > U → 无拟合切点 → 真不可切；照入单元本身 + 其后非 turn 体尾直通载体 → 整区间含载体
    const two = build('s-e-split-2', 'block');
    const rangeTwo = { start: two.bigStart, end: two.tailCarrier! };
    const msgsTwo = two.log.projection();
    const tokensTwo = rangeTokensOf(msgsTwo, rangeTwo.start, seqOfNth(two.log, 'turn/end', 3));
    expect(two.log.events()[seqOfNth(two.log, 'turn/end', 3) + 1]!.type).toBe('llm/usage'); // 大轮 turn/end 之后 = 计量笔（非 turn 体尾）
    const keptTwo = fitRangesToUnionBudget([rangeTwo], two.log.events(), msgsTwo, tokensTwo - 1)!;
    expect(keptTwo).toEqual([rangeTwo]);
    expect(unionHas(keptTwo, two.tailCarrier!)).toBe(true);
    // ① 小轮 + 大轮 + 块首尾：U 容小轮、不容大轮 → 切在小轮的 turn/end（其后是大轮的 turn 体事件——不回退）
    const one = makeLog('s-e-split-1');
    driverQaTurn(one, '前置一');
    driverQaTurn(one, '前置二');
    writeBlockVia(one, { start: 0, end: 4 }); // 10..13
    driverQaTurn(one, '小轮'); // 14..18（turn/end@17）
    driverToolTurn(one, '大轮', { calls: 3, resultChars: 900 }); // 19..29
    const oneTail = writeBlockVia(one, { start: 5, end: 9 }); // 块尾
    const rangeOne = { start: 14, end: oneTail.carrier };
    const msgsOne = one.projection();
    const tokensSmall = rangeTokensOf(msgsOne, 14, 17);
    const tokensWithBig = rangeTokensOf(msgsOne, 14, seqOfNth(one, 'turn/end', 4));
    expect(tokensSmall).toBeLessThan(tokensWithBig);
    const keptOne = fitRangesToUnionBudget([rangeOne], one.events(), msgsOne, tokensSmall + 1)!;
    expect(keptOne).toEqual([{ start: 14, end: 17 }]);
    expect(one.events()[17]!.type).toBe('turn/end');
    expect(unionHas(keptOne, oneTail.carrier)).toBe(false);
    // ③ 大工具轮 + 块首尾（区间收在载体）→ 照入单元并连载体（与 ② 同判据面——巨轮多对结果）
    const three = makeLog('s-e-split-3');
    driverQaTurn(three, '前置一');
    driverQaTurn(three, '前置二');
    writeBlockVia(three, { start: 0, end: 4 });
    const threeStart = three.events().length;
    driverToolTurn(three, '巨轮', { calls: 8, resultChars: 1_500 });
    const threeTail = writeBlockVia(three, { start: 5, end: 9 });
    const rangeThree = { start: threeStart, end: threeTail.carrier };
    const msgsThree = three.projection();
    const tokensThree = rangeTokensOf(msgsThree, threeStart, seqOfNth(three, 'turn/end', 3));
    const keptThree = fitRangesToUnionBudget([rangeThree], three.events(), msgsThree, tokensThree - 1)!;
    expect(keptThree).toEqual([rangeThree]);
    // ④ 大轮 + 其后两轮（区间终点不是载体——无块首尾）→ 只照入单元本身、其后两轮留待
    const four = build('s-e-split-4', 'turns');
    const rangeFour = { start: four.bigStart, end: seqOfNth(four.log, 'turn/end', 5) };
    const msgsFour = four.log.projection();
    const tokensFour = rangeTokensOf(msgsFour, rangeFour.start, seqOfNth(four.log, 'turn/end', 3));
    const keptFour = fitRangesToUnionBudget([rangeFour], four.log.events(), msgsFour, tokensFour - 1)!;
    expect(keptFour).toEqual([{ start: rangeFour.start, end: seqOfNth(four.log, 'turn/end', 3) }]);
  });

  it('切分点回退·孤儿块首形：候选切点之后经零投影尾可达孤儿块首且载体在界内 → 回退一个 turn/end（留待部分不以无前件块首起）；回退到底（唯一拟合切点之后直通孤儿块首）→ 终点收到孤儿载体（首单元 + 末元载体）；孤儿载体在 T 之后 → 不触发回退、不入案', () => {
    /** 夹具：前置 2 轮 → 块 A → T1 → T2 → 计量笔 → 孤儿块首（带合成闭段）→ T3 → T4 */
    const build = (sessionId: string) => {
      const log = makeLog(sessionId);
      driverQaTurn(log, '前置一'); // 0..4
      driverQaTurn(log, '前置二'); // 5..9
      writeBlockVia(log, { start: 0, end: 4 }); // 10..13
      driverQaTurn(log, 'T1'); // 14..18（turn/end@17）
      driverQaTurn(log, 'T2'); // 19..23（turn/end@22）
      usageLedgerAt(log); // 24
      const orphan = orphanHeadAt(log, true); // 25..27
      driverQaTurn(log, 'T3');
      driverQaTurn(log, 'T4');
      return { log, orphan };
    };
    const { log, orphan } = build('s-e-split-orphan');
    const range = { start: 14, end: seqOfNth(log, 'turn/end', 6) };
    const messages = log.projection();
    const tokensT1 = rangeTokensOf(messages, 14, 17);
    const tokensT1T2 = rangeTokensOf(messages, 14, 22);
    // U 容 T1 + T2：最末拟合切点 = T2 的 turn/end——其后经计量笔直通孤儿块首 → 回退到 T1 的 turn/end
    const kept = fitRangesToUnionBudget([range], log.events(), messages, tokensT1T2 + 1, range.end)!;
    expect(kept).toEqual([{ start: 14, end: 17 }]);
    expect(unionHas(kept, orphan.carrier)).toBe(false);
    // 孤儿载体在 T 之后（tailBound = 块首前一位、区间终点随之 = T）：载体不在区间之内——不触发
    // 「下一个块首」回退、不入案；区间在 U 内即照入〔起点 .. T〕（规则直测补充行），超 U 则按
    // 常规切分（切点之后直到区间末元全为非 turn 体事件 → r9 形回退）
    const clamped = { start: 14, end: orphan.head - 1 };
    expect(clamped.end).toBe(24);
    const keptClamped = fitRangesToUnionBudget([clamped], log.events(), messages, tokensT1T2 + 1, clamped.end)!;
    expect(keptClamped).toEqual([clamped]);
    const keptClampedSplit = fitRangesToUnionBudget([clamped], log.events(), messages, tokensT1 + 1, clamped.end)!;
    expect(keptClampedSplit).toEqual([{ start: 14, end: 17 }]);
    expect(unionHas(keptClamped, orphan.carrier)).toBe(false);
    expect(unionHas(keptClampedSplit, orphan.carrier)).toBe(false);
    // 回退到底：〔T1〕〔计量笔〕〔孤儿〕〔T2..T5〕——U 只容 T1 → 唯一拟合切点作废、无更早切点
    // → 终点收到孤儿载体（首单元 + 末元载体——超预算量回到「至多一枚载体」）
    const bottom = makeLog('s-e-split-bottom');
    driverQaTurn(bottom, '前置一');
    driverQaTurn(bottom, '前置二');
    writeBlockVia(bottom, { start: 0, end: 4 });
    driverQaTurn(bottom, 'T1'); // 14..18
    usageLedgerAt(bottom); // 19
    const orphanBottom = orphanHeadAt(bottom, true); // 20..22
    for (let i = 1; i <= 4; i++) driverQaTurn(bottom, `T${i + 1}`);
    const rangeBottom = { start: 14, end: seqOfNth(bottom, 'turn/end', 7) };
    const msgsBottom = bottom.projection();
    const budgetBottom = rangeTokensOf(msgsBottom, 14, 17) + 1;
    const keptBottom = fitRangesToUnionBudget(
      [rangeBottom],
      bottom.events(),
      msgsBottom,
      budgetBottom,
      rangeBottom.end,
    )!;
    expect(keptBottom).toEqual([{ start: 14, end: orphanBottom.carrier }]);
    expect(unionHas(keptBottom, orphanBottom.carrier)).toBe(true);
  });

  it('「照入单元本身」路经孤儿块首时照入终点收到孤儿载体（G 形）：巨轮首单元之后经零投影尾可达界内孤儿块首 →〔起点 .. 孤儿载体〕、其后单元留待；块首载体 > T → 不收、只照入单元本身（W 形）', () => {
    const build = (sessionId: string) => {
      const log = makeLog(sessionId);
      driverQaTurn(log, '前置一');
      driverQaTurn(log, '前置二');
      writeBlockVia(log, { start: 0, end: 4 });
      const giantStart = log.events().length;
      driverToolTurn(log, '巨轮', { calls: 4, resultChars: 2_000 }); // 巨轮：4 条 2,000 字结果
      const giantEnd = seqOfNth(log, 'turn/end', 3);
      usageLedgerAt(log);
      const orphan = orphanHeadAt(log, true);
      for (let i = 1; i <= 6; i++) driverQaTurn(log, `尾随${i}`);
      return { log, giantStart, giantEnd, orphan };
    };
    const g = build('s-e-carry-g');
    const range = { start: g.giantStart, end: seqOfNth(g.log, 'turn/end', 9) };
    const messages = g.log.projection();
    const tokens = rangeTokensOf(messages, range.start, g.giantEnd);
    const keptG = fitRangesToUnionBudget([range], g.log.events(), messages, tokens - 1, range.end)!;
    expect(keptG).toEqual([{ start: range.start, end: g.orphan.carrier }]); // 首单元 + 零投影尾 + 孤儿 + 载体
    expect(rangeTokensOf(messages, keptG[0]!.start, keptG[0]!.end)).toBeGreaterThan(tokens - 1); // 照入单元超预算如实
    // W：孤儿载体在 T 之后（tailBound = 块首前一位）→ 不收、只照入单元本身
    const keptW = fitRangesToUnionBudget([range], g.log.events(), messages, tokens - 1, g.orphan.head - 1)!;
    expect(keptW).toEqual([{ start: range.start, end: g.giantEnd }]);
  });
});

/* ---------------- 码面冷读清偿（甲路 N1 / N2）——切分点回退的界内条件 + 逐位判据「原位落在既有遮蔽区间内」 ---------------- */

describe('压缩批 E 码面冷读清偿（规划面两把判别锁）', () => {
  it('切分点回退「下一个块首」分支以该块首载体 ≤ T 为界（规则直测）：界内（tailBound = 区间终点）→ 回退一个 turn/end；界外（T = 块首前一位）→ 不因界外块首回退，切点经切点守卫进到块首前一位〔14..24〕（守卫界 = min(区间终点, T)——载体不入案）；区间整体 ≤ U 时照入〔..T〕（补充行）', () => {
    // 夹具：前置 2 轮 → 块 A〔遮蔽第 1 轮〕→ T1（te@17）→ T2（te@22）→ 计量笔@24 → 孤儿块首@25 载体@26 → T3 → T4
    const log = makeLog('s-e-split-bound');
    driverQaTurn(log, '前置一'); // 0..4
    driverQaTurn(log, '前置二'); // 5..9
    writeBlockVia(log, { start: 0, end: 4 }); // 10..13
    driverQaTurn(log, 'T1'); // 14..18
    driverQaTurn(log, 'T2'); // 19..23
    usageLedgerAt(log); // 24
    const orphan = orphanHeadAt(log, true); // 25..27
    driverQaTurn(log, 'T3');
    driverQaTurn(log, 'T4');
    expect(orphan.head).toBe(25);
    const messages = log.projection();
    const range = { start: 14, end: seqOfNth(log, 'turn/end', 6) }; // 14..36
    const budget = rangeTokensOf(messages, 14, seqOfNth(log, 'turn/end', 4)) + 1; // U 容 T1 + T2
    // 界内：tailBound = 区间终点——最末拟合切点（T2 的 turn/end@22）之后经计量笔直通孤儿块首、载体 ≤ 界 → 回退到 T1
    expect(fitRangesToUnionBudget([range], log.events(), messages, budget, range.end)).toEqual([
      { start: 14, end: 17 },
    ]);
    // 界外：T = 块首前一位（24）——「下一个块首」分支不触发（载体 26 > T）、切点 = 22 不回退；
    // 切点守卫界 = min(区间终点, T) = 24：终点进到块首前一位（恒不越过 T）、孤儿载体不入案
    const tailBound = orphan.head - 1;
    const kept = fitRangesToUnionBudget([range], log.events(), messages, budget, tailBound)!;
    expect(kept).toEqual([{ start: 14, end: tailBound }]);
    expect(unionHas(kept, orphan.carrier)).toBe(false);
    // 补充行：区间整体 ≤ U（区间收在 T）→ 照入〔起点 .. T〕、不回退、不入案
    const clamped = { start: 14, end: tailBound };
    expect(fitRangesToUnionBudget([clamped], log.events(), messages, budget, tailBound)).toEqual([clamped]);
    expect(unionHas([clamped], orphan.carrier)).toBe(false);
  });

  it('逐位判据「原位落在既有遮蔽区间内 → 不设停驻」：续接起点位自身被插件经通用形写的遮蔽盖住（事件不携 surfaceOp、过第二形）、其后零投影尾里有可见裸载体——不以被遮位为原位停驻、照旧推进；逐区间干跑零拒', () => {
    // 夹具：turn/end@3 | llm/usage@4 | o.start@5 o.carrier@6 | llm/usage@7 | 裸载体@8 | 6 回合；
    // 其后插件经通用形写遮蔽〔4..6〕（起点紧随 turn/end——第二形；全非 turn 体区间）
    const log = makeLog('s-e-lane-occluded-origin');
    driverQaTurn(log, '一'); // u0 ts1 a2 te3 usage4
    orphanHeadAt(log, false); // 5..6
    usageLedgerAt(log); // 7
    const bare = log.append('user/message', { content: `${SUMMARY_PREFIX} 裸载体`, source: 'compaction' }).seq; // 8
    expect(bare).toBe(8);
    for (let n = 1; n <= 6; n++) driverQaTurn(log, `n${n}`);
    log.appendWithSurfaceOp(
      'session/notice',
      { level: 'info', text: '插件遮蔽' },
      { op: 'replace', start: 4, end: 6 },
      seqsBetween(4, 6),
    );
    // 续接起点 = 首 turn/end + 1 = 4（被遮位——插件通用形遮蔽不推压缩前沿）
    const plan = planOf(log, 4)!;
    expect(plan).not.toBeNull();
    // 不以被遮位为原位停驻：首个区间起点在首个 turn 体事件位、零区间覆盖被遮位
    expect(plan.ranges[0]!.start).toBe(9);
    expect(log.events()[plan.ranges[0]!.start]!.type).toBe('user/message');
    for (const range of plan.ranges) expect(unionHas([range], 4)).toBe(false);
    expect(dryRunRejectsOf(log, plan)).toEqual([]);
    // 被遮位自身：事件不携 surfaceOp（逐位判据的「不在既有遮蔽区间内」一支才是拒绝位）
    expect(log.events()[4]!.surfaceOp).toBeUndefined();
    expect(log.projection().some((message) => message.seq === bare)).toBe(true);
  });
});
