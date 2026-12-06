/**
 * compaction/policy 测试 — 策略面纯函数（05 §2.1：阈值判据双源 / 区间规划三则 /
 * 摘要预算字符制 / 迭代链提取 / 提示词五段 / 冷却）。
 *
 * 纪律：SessionLog 全真（session 件——纯内存缺省）；无 mock。
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { SessionLog, splitCharCounts, type ProjectedCharCounts, type ProjectedMessage } from '../session/index.js';
import { DEFAULT_COMPACTION_CONFIG, type SessionBeforeCompactInput, type SegmentRange } from './types.js';
import {
  HAN_CHARS_PER_TOKEN,
  MAX_SEGMENT_RANGES,
  SUMMARY_PREFIX,
  UNION_BUDGET_RATIO,
  buildSummaryPrompt,
  estimateTokensOf,
  evaluateThreshold,
  inCooldown,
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
