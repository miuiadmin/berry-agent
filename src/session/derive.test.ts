/**
 * 投影 fold 单元测试（05 篇 §3.1——stepFold 唯一转换函数 / 投影快照 / 增量遮蔽）。
 *
 * 核心不变式：增量缓存（SessionLog 活态）与全量重算（deriveMessages 纯函数）
 * 共用 stepFold——两路对同一日志必产出同一投影。本文件以纯函数面钉转换语义，
 * 活态对账在 session.test.ts。
 */
import { describe, expect, it } from 'vitest';
import type { SessionEvent } from '../contracts/index.js';
import {
  applyOcclusion,
  createFoldState,
  deriveMessages,
  occludedSeqs,
  projectedCharCountsOf,
  projectedJsonChars,
  snapshotProjection,
  splitCharCounts,
  stepFold,
} from './derive.js';

/** 造事件 helper（time 与 seq 同值——测试确定性） */
function evt(seq: number, type: string, data: unknown = {}): SessionEvent {
  return { type, seq, time: seq, data };
}

/** 一轮完整对话的事件序列（user → assistant → tool 调用对 → turn 闭合） */
function dialogueEvents(): SessionEvent[] {
  return [
    evt(0, 'turn/start'),
    evt(1, 'user/message', { content: '你好' }),
    evt(2, 'assistant/message', { content: [{ type: 'text', text: '好的' }], stopReason: 'toolUse' }),
    evt(3, 'tool/call', { toolCallId: 'c1', name: 'read', arguments: '{"path":"x"}' }),
    evt(4, 'tool/result', { toolCallId: 'c1', content: '文件内容' }),
    evt(5, 'assistant/message', { content: [{ type: 'text', text: '结论' }], stopReason: 'end' }),
    evt(6, 'turn/end', { reason: 'completed' }),
  ];
}

describe('stepFold 消息折叠语义', () => {
  it('三态消息序：user → assistant(带 toolCall) → toolResult → assistant', () => {
    const state = createFoldState();
    for (const event of dialogueEvents()) stepFold(state, event);
    // 末条 assistant 留在活缓冲——快照发布折入拷贝尾（活态零改动语义）
    const messages = snapshotProjection(state);
    expect(messages.map((m) => m.type)).toEqual(['user', 'assistant', 'toolResult', 'assistant']);
    // toolCall 块内联在 assistant 消息上（tool/call 事件唯一承载、fold 归属）
    const first = messages[1]!;
    if (first.type !== 'assistant') throw new Error('形状错');
    expect(first.toolCalls).toEqual([
      { type: 'toolCall', toolCallId: 'c1', toolName: 'read', arguments: '{"path":"x"}' },
    ]);
    // toolResult 配对补齐 name/arguments（来自 pendingCalls 配对表）
    const tr = messages[2]!;
    if (tr.type !== 'toolResult') throw new Error('形状错');
    expect(tr.toolName).toBe('read');
    expect(tr.arguments).toBe('{"path":"x"}');
    expect(tr.isError).toBe(false);
  });

  it('user/message 冲刷打开中的 assistant（消息序保真）', () => {
    const state = createFoldState();
    stepFold(state, evt(0, 'assistant/message', { content: [{ type: 'text', text: 'a' }] }));
    stepFold(state, evt(1, 'user/message', { content: 'u' }));
    expect(state.messages.map((m) => m.type)).toEqual(['assistant', 'user']);
  });

  it('tool/result 带 error 字段 → isError true；source 归因原样带出', () => {
    const state = createFoldState();
    stepFold(state, evt(0, 'assistant/message', { content: [] }));
    stepFold(state, evt(1, 'tool/call', { toolCallId: 'e1', name: 't', arguments: '' }));
    stepFold(state, evt(2, 'tool/result', { toolCallId: 'e1', content: '炸了', error: true }));
    stepFold(state, evt(3, 'user/message', { content: '再来', source: 'channel:webui' }));
    // 冲刷序：tool/result 先冲出 assistant 缓冲再落自身——[assistant, toolResult, user]
    const tr = state.messages[1]!;
    if (tr.type !== 'toolResult') throw new Error('形状错');
    expect(tr.isError).toBe(true);
    const u = state.messages[2]!;
    if (u.type !== 'user') throw new Error('形状错');
    expect(u.source).toBe('channel:webui');
  });

  it('tool/result 投影透传 meta 审计位，缺席不带', () => {
    // 在场：meta（05 §1.1 预留审计位——details 整律落账）深等透传
    const state = createFoldState();
    stepFold(state, evt(0, 'assistant/message', { content: [] }));
    stepFold(state, evt(1, 'tool/call', { toolCallId: 'm1', name: 'edit', arguments: '{}' }));
    stepFold(
      state,
      evt(2, 'tool/result', {
        toolCallId: 'm1',
        content: 'ok',
        meta: { operations: [{ op: 'update', path: 'src/one.ts', startLine: 7 }] },
      }),
    );
    const withMeta = state.messages[1]!;
    if (withMeta.type !== 'toolResult') throw new Error('形状错');
    expect(withMeta.meta).toEqual({ operations: [{ op: 'update', path: 'src/one.ts', startLine: 7 }] });
    // 缺席：无 meta → 键缺席非伪 undefined 值槽（消费位 'meta' in 判据兼容）
    const state2 = createFoldState();
    stepFold(state2, evt(0, 'assistant/message', { content: [] }));
    stepFold(state2, evt(1, 'tool/call', { toolCallId: 'm2', name: 'read', arguments: '{}' }));
    stepFold(state2, evt(2, 'tool/result', { toolCallId: 'm2', content: '文件内容' }));
    const withoutMeta = state2.messages[1]!;
    if (withoutMeta.type !== 'toolResult') throw new Error('形状错');
    expect('meta' in withoutMeta).toBe(false);
  });

  it('结构/log-only 事件不产消息（fold 判定输入 ≠ 模型历史）', () => {
    const state = createFoldState();
    stepFold(state, evt(0, 'turn/start'));
    stepFold(state, evt(1, 'request/header', { systemPrompt: '' }));
    stepFold(state, evt(2, 'todo/write', { items: [] }));
    stepFold(state, evt(3, 'gate/decision', { toolCallId: 'x', decision: 'allow' }));
    stepFold(state, evt(4, 'llm/usage', { input: 1 }));
    stepFold(state, evt(5, 'turn/end', { reason: 'completed' }));
    expect(state.messages).toEqual([]);
    expect(state.chars).toBe(0);
  });
});

describe('snapshotProjection 投影快照发布', () => {
  it('活缓冲折入拷贝尾——活态零改动（缓冲可继续接收迟到 call）', () => {
    const state = createFoldState();
    stepFold(state, evt(0, 'assistant/message', { content: [{ type: 'text', text: '部分' }] }));
    const snap = snapshotProjection(state);
    expect(snap.length).toBe(1);
    expect(state.messages.length).toBe(0); // 活数组未收编缓冲
    // 缓冲继续接收 tool/call 后再发布——内容更新
    stepFold(state, evt(1, 'tool/call', { toolCallId: 'c1', name: 't', arguments: '' }));
    const snap2 = snapshotProjection(state);
    const a = snap2[0]!;
    if (a.type !== 'assistant') throw new Error('形状错');
    expect(a.toolCalls.length).toBe(1);
  });
});

describe('occludedSeqs + deriveMessages 全量投影', () => {
  it('遮蔽区间预滤：被遮蔽节点不进 fold', () => {
    const events = [
      ...dialogueEvents(),
      evt(7, 'user/message', { content: '第二轮' }),
      // 遮蔽指令：遮 [0,6]（第一轮整轮）——compaction/summary 载体形态
      { ...evt(8, 'compaction/summary', { summary: '摘要' }), surfaceOp: { op: 'replace' as const, start: 0, end: 6 } },
    ];
    expect(occludedSeqs(events)).toEqual(new Set([0, 1, 2, 3, 4, 5, 6]));
    const messages = deriveMessages(events);
    expect(messages.length).toBe(1);
    expect(messages[0]!.type).toBe('user');
    if (messages[0]!.type === 'user') expect(messages[0]!.content).toBe('第二轮');
  });

  it('deriveMessages 尾部冲刷活缓冲（与 snapshotProjection 折入语义同形）', () => {
    const events = dialogueEvents().slice(0, 3); // 到 assistant/message 为止（缓冲开着）
    const messages = deriveMessages(events);
    expect(messages.length).toBe(2);
    expect(messages[1]!.type).toBe('assistant');
  });
});

describe('applyOcclusion 增量遮蔽摘除', () => {
  it('摘除区间内消息 + chars 回退（与 pushMessage 同一把尺）', () => {
    const state = createFoldState();
    for (const event of dialogueEvents()) stepFold(state, event);
    const before = projectedJsonChars(state);
    // 被摘消息的 JSON 长度和（回退量预计算——与实现同式对账）
    const removed = state.messages
      .filter((m) => m.seq >= 1 && m.seq <= 4)
      .map((m) => JSON.stringify(m).length)
      .reduce((a, b) => a + b, 0);
    applyOcclusion(state, { start: 1, end: 4 });
    expect(projectedJsonChars(state)).toBe(before - removed);
    // 剩余：user@1/assistant@2/toolResult@4 全摘；seq0 是 turn/start、seq6 是
    // turn/end 均不产消息——只剩 seq5(assistant) 活缓冲（快照折入拷贝尾）
    expect(snapshotProjection(state).map((m) => m.type)).toEqual(['assistant']);
    expect(state.messages).toEqual([]);
  });

  it('全区间遮蔽：chars 归零、消息清空', () => {
    const state = createFoldState();
    for (const event of dialogueEvents()) stepFold(state, event);
    applyOcclusion(state, { start: 0, end: 6 });
    expect(state.messages).toEqual([]);
    expect(projectedJsonChars(state)).toBe(0);
  });

  it('增量路 vs 全量路同源对账（applyOcclusion 后活态 == deriveMessages 重算）', () => {
    const state = createFoldState();
    for (const event of dialogueEvents()) stepFold(state, event);
    applyOcclusion(state, { start: 0, end: 4 });
    // 全量重算：等价日志 = 原日志 + 遮蔽指令（同一区间——遮蔽纪律下 call/result 同进同出）
    const withOp = [
      ...dialogueEvents(),
      { ...evt(7, 'compaction/summary', { summary: 's' }), surfaceOp: { op: 'replace' as const, start: 0, end: 4 } },
    ];
    const fresh = createFoldState();
    const occluded = occludedSeqs(withOp);
    for (const event of withOp) {
      if (!occluded.has(event.seq)) stepFold(fresh, event);
    }
    expect(snapshotProjection(state)).toEqual(snapshotProjection(fresh));
    expect(projectedJsonChars(state)).toBe(projectedJsonChars(fresh));
  });

  it('遮蔽区间内 call 的 pendingCalls 条目随摘除（死键清理——区间外迟到 result 两路 toolName 一致）', () => {
    // 探针 retry-orphan-recover.mjs 漂移腿：call 入账 pendingCalls 后被遮蔽摘除
    // ——若配对表残留死键，区间外迟到 tool/result（同 id）在增量路取到 name、
    // 全量路（deriveMessages 预滤 call 后无条目）兜底 ''——两路漂移
    const before = [
      evt(0, 'assistant/message', { content: [], stopReason: 'error' }),
      evt(1, 'tool/call', { toolCallId: 'c9', name: 'bash', arguments: '{}' }),
    ];
    const lateResult = evt(3, 'tool/result', { toolCallId: 'c9', content: 'x' });

    // 增量路（活体模拟：逐事件步进，遮蔽指令到达即 applyOcclusion 回溯摘除）
    const state = createFoldState();
    for (const event of before) stepFold(state, event);
    applyOcclusion(state, { start: 0, end: 1 });
    // 修前红：pendingCalls 死键残留（applyOcclusion 不清配对表）
    expect(state.pendingCalls.has('c9')).toBe(false);
    stepFold(state, lateResult);
    const trLive = state.messages.find((m) => m.type === 'toolResult');
    if (!trLive || trLive.type !== 'toolResult') throw new Error('形状错');
    // 修前红：增量路 toolName='bash'（死键供血）vs 全量路 ''——两路漂移
    expect(trLive.toolName).toBe('');

    // 全量路对账（deriveMessages 预滤遮蔽区间后 fold——两路同源不变式）
    const withOp = [
      ...before,
      { ...evt(2, 'llm/retry', { attempt: 1 }), surfaceOp: { op: 'replace' as const, start: 0, end: 1 } },
      lateResult,
    ];
    const trFresh = deriveMessages(withOp).find((m) => m.type === 'toolResult');
    if (!trFresh || trFresh.type !== 'toolResult') throw new Error('形状错');
    expect(trLive.toolName).toBe(trFresh.toolName);
  });
});

/* ---------------- 批 C·④ 投影字符双道计数（05 §3.1「projectedJsonChars 可加性」2026-12-05 批注——上下文自动压缩修复） ---------------- */

describe('批 C·④ 投影字符双道计数（汉字 / 其余两尺，码点制）', () => {
  /** 混排事件序列（中文 / ASCII / 全角标点 / emoji——遮蔽区间内外各半） */
  function mixedEvents(): SessionEvent[] {
    return [
      evt(0, 'turn/start'),
      evt(1, 'user/message', { content: '请总结这份文档，谢谢！' }),
      evt(2, 'assistant/message', {
        content: [{ type: 'text', text: '好的，summary follows 😀' }],
        stopReason: 'stop',
      }),
      evt(3, 'turn/end', { reason: 'completed' }),
      evt(4, 'turn/start'),
      evt(5, 'user/message', { content: '继续 continue, done.' }),
      evt(6, 'assistant/message', { content: [{ type: 'text', text: '完成。finished' }], stopReason: 'stop' }),
      evt(7, 'turn/end', { reason: 'completed' }),
    ];
  }

  it('splitCharCounts 码位表：统一表意文字与扩展区（含代理对形）入汉字道；全角标点 / 假名 / 谚文 / emoji / ASCII 归其余；astral 算一码点', () => {
    expect(splitCharCounts('中文')).toEqual({ han: 2, other: 0 });
    expect(splitCharCounts('中abc')).toEqual({ han: 1, other: 3 });
    // 全角标点与全角字母数字归其余（主控补充注——全角标点归「其余」道）
    expect(splitCharCounts('中，。！「」Ａ１')).toEqual({ han: 1, other: 7 });
    // 假名 / 谚文归其余
    expect(splitCharCounts('かな한글')).toEqual({ han: 0, other: 4 });
    // 扩展 A / B（代理对）/ 兼容区入汉字道——码点制：每个算一
    expect(splitCharCounts('\u{3400}\u{20000}\u{2A6DF}\u{F900}\u{2F800}')).toEqual({ han: 5, other: 0 });
    // 扩展 C–F（连续）/ I / G–H 入汉字道
    expect(splitCharCounts('\u{2A700}\u{2EBEF}\u{2EBF0}\u{2EE5F}\u{30000}\u{323AF}')).toEqual({ han: 6, other: 0 });
    // B 与 C 之间的未分配位 / 扩展 I 之后不入汉字道
    expect(splitCharCounts('\u{2A6E0}\u{2EE60}')).toEqual({ han: 0, other: 2 });
    // emoji（astral 非汉字）归其余且算一码点（非 UTF-16 两单元）
    expect(splitCharCounts('中😀')).toEqual({ han: 1, other: 1 });
    expect(splitCharCounts('')).toEqual({ han: 0, other: 0 });
  });

  it('双道可加：append 加、遮蔽减（与 pushMessage 同一把尺）；增量路 == 全量重算；单尺 chars 不动', () => {
    const state = createFoldState();
    expect(projectedCharCountsOf(state)).toEqual({ han: 0, other: 0 });
    for (const event of mixedEvents()) stepFold(state, event);
    // 预计算：逐消息 JSON 双道之和（与实现同式对账）
    const sumOf = (messages: typeof state.messages) =>
      messages
        .map((m) => splitCharCounts(JSON.stringify(m)))
        .reduce((acc, c) => ({ han: acc.han + c.han, other: acc.other + c.other }), { han: 0, other: 0 });
    const all = sumOf(state.messages);
    expect(projectedCharCountsOf(state)).toEqual(all);
    expect(all.han).toBeGreaterThan(0);
    expect(all.other).toBeGreaterThan(0);
    // 遮蔽第二轮（seq 4..7）：被摘消息的双道同笔回退
    const removed = sumOf(state.messages.filter((m) => m.seq >= 4 && m.seq <= 7));
    applyOcclusion(state, { start: 4, end: 7 });
    expect(projectedCharCountsOf(state)).toEqual({ han: all.han - removed.han, other: all.other - removed.other });
    // 全量重算（deriveMessages 等价日志 = 原日志 + 遮蔽指令——尾部冲刷；本例遮蔽后活态无
    // 活缓冲，两路同形）：按投影消息 JSON 双道直算（与实现同式）
    const withOp = [
      ...mixedEvents(),
      { ...evt(8, 'compaction/surface', { summarySeq: 99 }), surfaceOp: { op: 'replace' as const, start: 4, end: 7 } },
    ];
    expect(projectedCharCountsOf(state)).toEqual(sumOf(deriveMessages(withOp)));
    // 单尺不动（审计面——UTF-16 单元制）：本夹具恰一个 emoji（😀 一码点两单元），两尺之和 + 1 = 单尺
    expect(projectedJsonChars(state)).toBe(state.hanChars + state.otherChars + 1);
    expect(state.chars).toBe(state.messages.reduce((sum, m) => sum + JSON.stringify(m).length, 0));
    // 全区间遮蔽：两尺归零
    applyOcclusion(state, { start: 0, end: 3 });
    expect(projectedCharCountsOf(state)).toEqual({ han: 0, other: 0 });
  });
});
