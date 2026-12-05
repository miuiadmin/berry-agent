/**
 * compaction/policy 测试 — 策略面纯函数（05 §2.1：阈值判据双源 / 区间规划三则 /
 * 摘要预算字符制 / 迭代链提取 / 提示词五段 / 冷却）。
 *
 * 纪律：SessionLog 全真（session 件——纯内存缺省）；无 mock。
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { SessionLog, splitCharCounts, type ProjectedCharCounts, type ProjectedMessage } from '../session/index.js';
import { DEFAULT_COMPACTION_CONFIG } from './types.js';
import {
  HAN_CHARS_PER_TOKEN,
  SUMMARY_PREFIX,
  buildSummaryPrompt,
  estimateTokensOf,
  evaluateThreshold,
  inCooldown,
  planSegment,
  prepareTranscript,
  previousSummaryText,
  summaryBudgetFor,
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
 */
function materialTokensOf(messages: readonly ProjectedMessage[]): number {
  let han = 0;
  let other = 0;
  for (const message of messages) {
    const counts = splitCharCounts(JSON.stringify(message, null, 2));
    han += counts.han;
    other += counts.other;
  }
  return estimateTokensOf({ han, other });
}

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
    /** 携工具调用的 assistant 消息判别（类型收窄——toolCalls 字段只在本型） */
    const assistantWithCalls = (m: ProjectedMessage): m is Extract<ProjectedMessage, { type: 'assistant' }> =>
      m.type === 'assistant' && m.toolCalls.length > 0;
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
  /** 级①截断形（保头 4_000 + 尾标记——与实现逐字同词面） */
  const capResult = (text: string): string =>
    `${text.slice(0, 4_000)}\n…[工具结果超上限截断：原 ${text.length} 字符，保留前 4000]`;
  /** 级②长文本截断形（与级①同形同值） */
  const capLong = (text: string): string =>
    `${text.slice(0, 4_000)}\n…[长文本超上限截断：原 ${text.length} 字符，保留前 4000]`;
  /** 级③折叠占位形（N = 被折前 output〔级①截断后〕的 pretty JSON 长度） */
  const foldResult = (output: string): string =>
    `[工具结果折叠占位：read_file，原 ${JSON.stringify(output, null, 2).length} 字符]`;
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
