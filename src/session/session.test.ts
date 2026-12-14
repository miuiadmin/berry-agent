/**
 * SessionLog 活态测试（05 篇 §1-§3——append 七步流水线 / 遮蔽正门执法 / 读原语）。
 *
 * 核心不变式对账：增量投影（SessionLog 内 FoldState 活态推进 + applyOcclusion
 * 回溯摘除）与全量重算（deriveMessages 纯函数）对同一日志必产出同一投影——
 * 两路共用 stepFold 是「投影的缓存而非第二事实源」的结构保证。
 */
import { describe, expect, it } from 'vitest';
import { BaseError, isKnownErrorCode, registerEventType } from '../contracts/index.js';
import type { SessionEvent } from '../contracts/index.js';
import './codes.js';
import { deriveMessages, lastAssistantReplyOf, splitCharCounts } from './derive.js';
import { recoverClosers } from './recover.js';
import { SessionLog, type SessionLogOptions } from './session.js';

// 测试用遮蔽载体类型（插件扩展正门注册——通用形遮蔽指令的事件类型由写者自选；
// 例外：载体 llm/retry 走 retry 形分支（05 §2.4）——validateSurfaceOp 在该
// 载体上分流三判据，见下方 retry 形分支测试段）
registerEventType({
  type: 'test/occlusion',
  category: 'surface',
  owner: 'session.test',
  tier: 'stable',
  description: '测试用遮蔽指令载体',
});

/** 断言抛指定码 */
function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
    expect.unreachable('未拒绝');
  } catch (err) {
    expect(err).toBeInstanceOf(BaseError);
    expect((err as BaseError).code).toBe(code);
  }
}

/** 造日志：假钟 + warn/onAppend 收集器注入 */
interface Harness {
  log: SessionLog;
  warns: string[];
  appended: unknown[];
  clockValue: { now: number };
}
function makeLog(options?: Partial<SessionLogOptions>): Harness {
  const warns: string[] = [];
  const appended: unknown[] = [];
  const clockValue = { now: 1_000 };
  const log = new SessionLog({
    sessionId: 's-test',
    clock: () => clockValue.now,
    warn: (m) => warns.push(m),
    onAppend: (e) => appended.push(e),
    ...options,
  });
  return { log, warns, appended, clockValue };
}

/** 向日志追加一轮完整对话（返回末 seq） */
function appendDialogue(log: SessionLog): void {
  log.append('turn/start', {});
  log.append('user/message', { content: '你好' });
  log.append('assistant/message', { content: [{ type: 'text', text: '好的' }], stopReason: 'toolUse' });
  log.append('tool/call', { toolCallId: 'c1', name: 'read', arguments: '{"path":"x"}' });
  log.append('tool/result', { toolCallId: 'c1', content: '文件内容' });
  log.append('assistant/message', { content: [{ type: 'text', text: '结论' }], stopReason: 'end' });
  log.append('turn/end', { reason: 'completed' });
}

describe('session 域错误码注册', () => {
  it('五枚域码全部注册在 contracts 注册表', () => {
    for (const code of [
      'SESSION_EVENT_DATA_INVALID',
      'SESSION_SURFACE_OP_INVALID',
      'SESSION_IMPORT_BAD_FORMAT',
      'SESSION_SPAWN_RATE_LIMIT',
      'SESSION_PERSISTENCE_REQUIRED',
    ]) {
      expect(isKnownErrorCode(code)).toBe(true);
    }
  });
});

describe('append 七步流水线', () => {
  it('① 词汇检查：未注册类型 fail-loud', () => {
    const { log } = makeLog();
    expectCode(() => log.append('never/registered', {}), 'SESSION_UNKNOWN_EVENT_TYPE');
    expect(log.events().length).toBe(0); // 拒绝不留半笔
  });

  it('③ data 单遍校验：undefined/NaN/类实例 fail-loud', () => {
    const { log } = makeLog();
    expectCode(() => log.append('user/message', { content: undefined }), 'SESSION_EVENT_DATA_INVALID');
    expectCode(() => log.append('sandbox/mode', { v: Number.NaN }), 'SESSION_EVENT_DATA_INVALID');
    expectCode(() => log.append('sandbox/mode', { at: new Date(0) }), 'SESSION_EVENT_DATA_INVALID');
  });

  it('② 信封注入：seq 连续 0 起 / time 来自 clock / ignorable 传递', () => {
    // ignorable 是读侧向前兼容位（写入方须注册词汇——严进；读侧宽容在导入闸）
    registerEventType({
      type: 'test/ignorable-word',
      category: 'log-only',
      owner: 'session.test',
      tier: 'stable',
      description: 'ignorable 信封测试',
    });
    const { log, clockValue } = makeLog();
    clockValue.now = 111;
    const e0 = log.append('turn/start', {});
    clockValue.now = 222;
    const e1 = log.append('test/ignorable-word', { x: 1 }, { ignorable: true });
    expect(e0.seq).toBe(0);
    expect(e0.time).toBe(111);
    expect(e1.seq).toBe(1);
    expect(e1.time).toBe(222);
    expect(e1.ignorable).toBe(true);
    expect(e0.ignorable).toBeUndefined();
  });

  it('③-b 冻结终态：写入后任何持有者改不动（嵌套同冻）', () => {
    const { log } = makeLog();
    const event = log.append('user/message', { content: 'x', nested: { list: [1] } });
    expect(Object.isFrozen(event.data)).toBe(true);
    expect(() => {
      (event.data as Record<string, unknown>).y = 1;
    }).toThrow(TypeError);
    const nested = (event.data as { nested: { list: number[] } }).nested;
    expect(Object.isFrozen(nested)).toBe(true);
    expect(Object.isFrozen(nested.list)).toBe(true);
  });

  it('④ 预算刀：超帽截断降级 + warn 落账带码名义（裁腿不抛）', () => {
    const { log, warns } = makeLog();
    const event = log.append('tool/result', {
      toolCallId: 'c1',
      content: 'r'.repeat(61 * 1024),
    });
    expect(warns.length).toBe(1);
    expect(warns[0]).toContain('[SESSION_EVENT_OVER_BUDGET]');
    // 事件照常入日志（可观测降级优于静默丢弃）
    expect(log.events().length).toBe(1);
    const content = (event.data as { content: string }).content;
    expect(content).toContain('[truncated ');
    expect(content.length).toBeLessThan(61 * 1024);
  });

  it('⑥/⑦ 尾部追加 + 入队回调：onAppend 收到同引用事件（物理层接线面）', () => {
    const { log, appended } = makeLog();
    const event = log.append('turn/start', {});
    expect(appended.length).toBe(1);
    expect(appended[0]).toBe(event);
  });

  it('sourceEventSeqs 拷贝快照（传后改原数组不影响信封）', () => {
    const { log } = makeLog();
    const seqs = [1, 2];
    appendDialogue(log);
    const event = log.append('test/occlusion', {}, { sourceEventSeqs: seqs });
    seqs.push(99);
    expect(event.sourceEventSeqs).toEqual([1, 2]);
  });
});

describe('append 信封 ignorable 注册表兜底（L2-2——03 §4.3 插件注册事件类型必须标 ignorable 语义）', () => {
  // 一次性测试型：独特名防全局注册表撞名；条目测试后留存系全局 Map 既有
  // 测试常态（就近参照顶部 test/occlusion 注册）。meta 声明 ignorable:true
  // ——修复射界恰=插件注册词面（核心词表 ignorable 零赋值，兜底对核心词
  // 事件信封形零变）。
  registerEventType({
    type: 'x/ignorable-fallback-test',
    category: 'log-only',
    owner: 'session.test',
    tier: 'stable',
    description: 'ignorable 注册表兜底测试型（meta 声明 ignorable:true）',
    ignorable: true,
  });

  it('注册 meta ignorable:true：append 不传 options 信封也落章（导出→导入 round-trip 闭合的写入侧半句）', () => {
    const { log } = makeLog();
    const event = log.append('x/ignorable-fallback-test', { x: 1 });
    // 修前红锚：信封 ignorable 位只看 options（AppendFn 调用链不传）——
    // 插件流事件词（如 memory/diff 的 MEMORY_DIFF_EVENT_META）落库行恒缺章
    expect(event.ignorable).toBe(true);
  });

  it('options 显式值优先于注册表兜底（显式 false 压过 meta true——既有 options 语义不变）', () => {
    const { log } = makeLog();
    const event = log.append('x/ignorable-fallback-test', { x: 2 }, { ignorable: false });
    expect(event.ignorable).toBe(false);
  });
});

describe('种子重放（fork/导入形态）', () => {
  it('合法种子：日志同建 + 投影就绪 + 新 append 恰落种子长度位', () => {
    const seed = [
      { type: 'turn/start', seq: 0, time: 1, data: {} },
      { type: 'user/message', seq: 1, time: 2, data: { content: 'hi' } },
      { type: 'session/end-seed', seq: 2, time: 3, data: {} },
    ];
    const { log } = makeLog({ seed });
    expect(log.events().length).toBe(3);
    expect(log.projection().length).toBe(1);
    const next = log.append('turn/start', {});
    expect(next.seq).toBe(3);
  });

  it('种子 seq 断号：构造即炸（裸拷贝不走正门）', () => {
    const seed = [
      { type: 'turn/start', seq: 0, time: 1, data: {} },
      { type: 'user/message', seq: 2, time: 2, data: { content: '跳' } },
    ];
    expectCode(() => makeLog({ seed }), 'SESSION_SURFACE_OP_INVALID');
  });

  it('重开形态纯逻辑面：无遮蔽种子投影照旧（对照锁——不含 surfaceOp 的种子不受本修影响）', () => {
    const source = makeLog();
    appendDialogue(source.log);
    const { log: seeded } = makeLog({ seed: source.log.events() });
    expect(seeded.projection()).toEqual(deriveMessages(source.log.events()));
  });
});

describe('种子重放遮蔽处置（重开/fork 形态——遮蔽离投影回归锁）', () => {
  /**
   * 缺口背景（第十三役 session-compaction#1）：种子重放循环原只 push+stepFold，
   * 对携带 surfaceOp 的事件不做摘除——经 seed 构造的 SessionLog（loadSession
   * 重开 / createSeededSession fork）fold 投影重新包含已遮蔽消息，被遮整段
   * 原始历史与摘要同时重回模型上下文（内容重复 + projectedChars 虚高误触
   * 阈值）。修复律：种子重放与 appendWithSurfaceOp 增量路同律——重放遇
   * surfaceOp 事件即 applyOcclusion 回溯摘除；fold 投影与 deriveMessages
   * 全量路（occludedSeqs 预滤）对同一事件流必产出同一投影。
   */
  it('通用形：含压缩遮蔽的种子重放后 fold 投影深等于 deriveMessages（被遮段离投影 + chars 不虚高）', () => {
    const source = makeLog();
    appendDialogue(source.log); // seq0..6 完整轮
    source.log.append('turn/start', {}); // seq7 第二轮开
    source.log.append('user/message', { content: 'again' }); // seq8
    source.log.append('turn/end', { reason: 'completed' }); // seq9
    source.log.appendWithSurfaceOp(
      'test/occlusion',
      { note: 'compacted' },
      { op: 'replace', start: 0, end: 5 },
      [0, 1, 2, 3, 4, 5],
    ); // seq10 遮蔽第一轮整段
    const seed = source.log.events();
    const { log: seeded } = makeLog({ seed });
    // 核心断言（修前红——fold 含被遮第一轮消息，与派生路不一致）
    expect(seeded.projection()).toEqual(deriveMessages(seed));
    // 被遮段四消息（user@1/assistant@2/toolResult@4/assistant@5）离投影，仅第二轮 user@8 在场
    expect(seeded.projection().map((m) => m.seq)).toEqual([8]);
    // chars 与活体一致（阈值兜底判据不虚高误触）
    expect(seeded.projectedChars()).toBe(source.log.projectedChars());
  });

  it('retry 形：llm/retry(scheduled) 携 surfaceOp 的种子同样处置（失败尾段不回投影）', () => {
    const source = makeLog();
    appendDialogue(source.log); // seq0..6 完整轮
    source.log.append('turn/start', {}); // seq7
    source.log.append('assistant/message', {
      content: [{ type: 'text', text: '半截' }],
      stopReason: 'error',
      errorMessage: 'network reset',
    }); // seq8 尸体起点
    source.log.append('tool/call', { toolCallId: 'c9', name: 'bash', arguments: '{}' }); // seq9 流中断尸体
    source.log.append('turn/end', { reason: 'error' }); // seq10
    source.log.appendWithSurfaceOp(
      'llm/retry',
      { attempt: 1, maxAttempts: 3, delayMs: 1000, phase: 'scheduled', reason: 'transient' },
      { op: 'replace', start: 8, end: 10 },
      [8, 9, 10],
    ); // seq11
    const seed = source.log.events();
    const { log: seeded } = makeLog({ seed });
    expect(seeded.projection()).toEqual(deriveMessages(seed));
    // 失败尾段（assistant@8 + 尸体 call@9）离投影，完整轮四消息保活
    expect(seeded.projection().map((m) => m.seq)).toEqual([1, 2, 4, 5]);
  });

  it('重放后续写仍可增量执法：种子重放后新遮蔽（紧接上次遮蔽终点切点）+ 两路对账', () => {
    const source = makeLog();
    source.log.append('user/message', { content: 'a' }); // seq0
    source.log.append('assistant/message', { content: [{ type: 'text', text: 'r1' }] }); // seq1
    source.log.append('assistant/message', { content: [{ type: 'text', text: 'r2' }] }); // seq2
    source.log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 0, end: 1 }, [0, 1]); // seq3 遮 [0,1]
    const seed = source.log.events();
    const { log: seeded } = makeLog({ seed });
    // 重放态：被遮 [0,1] 离投影，仅 assistant@2 在场
    expect(seeded.projection().map((m) => m.seq)).toEqual([2]);
    // 续写后再遮蔽 [2,2]（切点紧接上次遮蔽终点 1——正门起点对齐判据放行）
    seeded.append('user/message', { content: 'b' }); // seq4
    seeded.append('turn/end', { reason: 'completed' }); // seq5
    seeded.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 2, end: 2 }, [2]); // seq6
    expect(seeded.projection()).toEqual(deriveMessages(seeded.events()));
    expect(seeded.projection().map((m) => m.seq)).toEqual([4]);
  });
});

describe('appendSynthetic 恢复合成收形', () => {
  it('time 复用最后真实事件（确定性合成标记）+ 词汇/校验同权', () => {
    const { log, clockValue } = makeLog();
    clockValue.now = 500;
    appendDialogue(log);
    const truncated = log.events().slice(0, 4); // 去掉 tool/result 及其后——制造孤儿 call
    // 直接对截断视图跑 recover（纯函数面）再回灌
    const revived = new SessionLog({
      sessionId: 's-revive',
      seed: truncated,
      clock: () => 999_999, // 合成若误用 clock 即刻暴露
    });
    const drafts = recoverClosers(revived.events());
    // 孤儿 c1 → tool/result；turn/start@0 未闭合 → turn/end(interrupted)
    expect(drafts.map((d) => d.type)).toEqual(['tool/result', 'turn/end']);
    const appended = drafts.map((d) => revived.appendSynthetic(d));
    // 假钟恒 500：末条真实事件 time=500，合成物全部复用（误用 clock=999999 即刻暴露）
    expect(appended[0]!.time).toBe(500);
    expect(appended[1]!.time).toBe(500);
  });
});

describe('appendWithSurfaceOp 遮蔽正门', () => {
  it('正路径：区间闭合 turn 整轮遮蔽 + 投影摘除 + chars 回退', () => {
    const { log } = makeLog();
    appendDialogue(log); // seq0..6
    const before = log.projectedChars();
    log.append('turn/start', {}); // seq7 第二轮开
    log.append('user/message', { content: 'again' }); // seq8
    log.append('turn/end', { reason: 'completed' }); // seq9
    // 遮蔽第一轮 [0,5]（first=log[0]=turn/start 对齐）；指令落 seq10
    const instr = log.appendWithSurfaceOp(
      'test/occlusion',
      { note: 'compacted' },
      { op: 'replace', start: 0, end: 5 },
      [0, 1, 2, 3, 4, 5],
    );
    expect(instr.seq).toBe(10);
    expect(instr.surfaceOp).toEqual({ op: 'replace', start: 0, end: 5 });
    // 投影：第一轮消息（user/assistant/toolResult/assistant）全摘，只剩第二轮 user
    const messages = log.projection();
    expect(messages.length).toBe(1);
    expect(messages[0]!.type).toBe('user');
    expect(log.projectedChars()).toBeLessThan(before);
    // 增量 vs 全量对账（两路同源的结构证明）
    expect(log.projection()).toEqual(deriveMessages(log.events()));
  });

  it('红锁：区间非法（start>end / end 越界 / 负数）', () => {
    const { log } = makeLog();
    appendDialogue(log);
    expectCode(
      () => log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 2, end: 1 }, [1]),
      'SESSION_SURFACE_OP_INVALID',
    );
    expectCode(
      () => log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 0, end: 99 }, []),
      'SESSION_SURFACE_OP_INVALID',
    );
    expectCode(
      () => log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: -1, end: 0 }, []),
      'SESSION_SURFACE_OP_INVALID',
    );
    expect(log.events().length).toBe(7); // 拒绝不留半笔
  });

  it('红锁：溯源不完整（sourceEventSeqs 未覆盖区间全部）', () => {
    const { log } = makeLog();
    appendDialogue(log);
    expectCode(
      () => log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 0, end: 5 }, [0, 1, 2]),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('红锁：溯源引用非法 seq（未来位）', () => {
    const { log } = makeLog();
    appendDialogue(log);
    expectCode(
      () => log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 0, end: 5 }, [0, 1, 2, 3, 4, 5, 99]),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('红锁：不二次遮蔽（与既存遮蔽区间相交）', () => {
    const { log } = makeLog();
    appendDialogue(log);
    log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 0, end: 2 }, [0, 1, 2]); // seq7
    expectCode(
      () => log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 1, end: 4 }, [1, 2, 3, 4]),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('红锁：不嵌套遮蔽（区间内事件自带 surfaceOp——遮蔽者不可被遮）', () => {
    const { log } = makeLog();
    appendDialogue(log);
    log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 0, end: 2 }, [0, 1, 2]); // seq7 携带 surfaceOp
    expectCode(
      () => log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 7, end: 7 }, [7]),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('红锁：不遮进行中 turn（call 在区间内、配对 result 在区间外）', () => {
    const { log } = makeLog();
    appendDialogue(log); // call@3 result@4
    expectCode(
      () => log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 0, end: 3 }, [0, 1, 2, 3]),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('红锁：反向切断（result 在区间内、call 在区间外）同样拒', () => {
    const { log } = makeLog();
    appendDialogue(log);
    expectCode(
      () => log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 3, end: 6 }, [3, 4, 5, 6]),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('红锁：区间起点未对齐 turn 边界（首条非 turn/start 且不紧接遮蔽终点）', () => {
    const { log } = makeLog();
    appendDialogue(log);
    expectCode(
      () => log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 1, end: 2 }, [1, 2]),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('真实 driver 形：切点紧随 turn/end（start-1=turn/end，首条为次 turn 的 user/message）放行——U4-3 集成勘正回归锁', () => {
    const { log } = makeLog();
    // 真实 driver 形两轮：user/message 前置于 turn/start（提交先落消息后起 turn）
    for (let i = 1; i <= 2; i++) {
      log.append('user/message', { content: `任务 ${i}` }); // turn i 的 user
      log.append('turn/start', {});
      log.append('assistant/message', { content: [{ type: 'text', text: `答 ${i}` }], stopReason: 'end' });
      log.append('turn/end', { reason: 'completed' });
    }
    // 遮蔽完整次 turn 单元 [4..7]：start=4 首条 user/message、start-1=3=turn/end——放行
    log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 4, end: 7 }, [4, 5, 6, 7]);
    expect(log.projection().length).toBe(2); // 仅首轮 user/assistant 留存投影
  });

  it('红锁：真实 driver 形切点切在 turn 中间（start-1=turn/start、首条 assistant）仍拒——user 消息不得与其 turn 拆散遮蔽', () => {
    const { log } = makeLog();
    for (let i = 1; i <= 2; i++) {
      log.append('user/message', { content: `任务 ${i}` });
      log.append('turn/start', {});
      log.append('assistant/message', { content: [{ type: 'text', text: `答 ${i}` }], stopReason: 'end' });
      log.append('turn/end', { reason: 'completed' });
    }
    // start=6 首条 assistant、start-1=5=turn/start（非 turn/end）——把 user(4) 留在区间外拆散其 turn，拒
    expectCode(
      () => log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 6, end: 7 }, [6, 7]),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('正路径：紧接上次遮蔽终点的切点合法（连续压缩形态）', () => {
    const { log } = makeLog();
    log.append('user/message', { content: 'a' }); // seq0
    log.append('assistant/message', { content: [{ type: 'text', text: 'r1' }] }); // seq1
    log.append('assistant/message', { content: [{ type: 'text', text: 'r2' }] }); // seq2（第二轮首条非 turn/start）
    // 指令落 seq3、遮 [0,1]（指令不必紧贴其区间——可晚落）
    log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 0, end: 1 }, [0, 1]);
    // 连续切点：新区间起点 2 恰为上次遮蔽终点 1 的后继——起点对齐规则放行
    expect(() => log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 2, end: 2 }, [2])).not.toThrow();
    expect(log.projection()).toEqual([]);
  });
});

describe('appendWithSurfaceOp retry 形分支（05 §2.4 retry 区间合法规约）', () => {
  /**
   * 造「完整轮 + 失败 turn 尾巴」日志：完整轮 seq0..6；失败 turn =
   * turn/start@7 → assistant(error)@8 → 未配对 tool/call 尸体@9 →
   * turn/end(error)@10（追加时点高水位 = 10）。
   */
  function appendFailedTurnTail(log: SessionLog): void {
    appendDialogue(log); // seq0..6 完整轮
    log.append('turn/start', {}); // seq7
    log.append('assistant/message', {
      content: [{ type: 'text', text: '半截' }],
      stopReason: 'error',
      errorMessage: 'network reset',
    }); // seq8 尸体起点
    log.append('tool/call', { toolCallId: 'c9', name: 'bash', arguments: '{}' }); // seq9 流中断尸体（无 result）
    log.append('turn/end', { reason: 'error' }); // seq10
  }

  it('正路径：llm/retry(scheduled) 区间 [错误assistant, 高水位] 过闸 + 投影摘除 + 两路对账', () => {
    const { log } = makeLog();
    appendFailedTurnTail(log);
    const retryData = { attempt: 1, maxAttempts: 3, delayMs: 1000, phase: 'scheduled' as const, reason: 'transient' };
    const instr = log.appendWithSurfaceOp('llm/retry', retryData, { op: 'replace', start: 8, end: 10 }, [8, 9, 10]);
    expect(instr.seq).toBe(11); // 载体自身落区间外（高水位 10 之后）
    expect(instr.surfaceOp).toEqual({ op: 'replace', start: 8, end: 10 });
    // 投影：错误 assistant 与尸体 call 全摘，完整轮四消息保真（turn/start 本身不产消息）
    const messages = log.projection();
    expect(messages.map((m) => m.type)).toEqual(['user', 'assistant', 'toolResult', 'assistant']);
    // 增量 vs 全量对账（retry 形与通用形同一套摘除机器——occludedSeqs 区间通用）
    expect(log.projection()).toEqual(deriveMessages(log.events()));
  });

  it('红锁：相位限定——llm/retry(exhausted) 携 surfaceOp 拒（唯一合法相位 scheduled）', () => {
    const { log } = makeLog();
    appendFailedTurnTail(log);
    expectCode(
      () =>
        log.appendWithSurfaceOp(
          'llm/retry',
          { attempt: 3, maxAttempts: 3, delayMs: 0, phase: 'exhausted' },
          { op: 'replace', start: 8, end: 10 },
          [8, 9, 10],
        ),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('红锁：载体分流——通用载体不得走 retry 形（首条非 turn/start 照旧拒）', () => {
    const { log } = makeLog();
    appendFailedTurnTail(log);
    expectCode(
      () => log.appendWithSurfaceOp('test/occlusion', {}, { op: 'replace', start: 8, end: 10 }, [8, 9, 10]),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('红锁：载体分流——llm/retry 不得走通用形（turn 对齐区间也拒，起点必须是错误 assistant）', () => {
    const { log } = makeLog();
    appendFailedTurnTail(log);
    // [7,10] 首条 turn/start——通用形会放行；retry 形起点判据换轨后必拒
    expectCode(
      () =>
        log.appendWithSurfaceOp(
          'llm/retry',
          { attempt: 1, maxAttempts: 3, delayMs: 1000, phase: 'scheduled' },
          { op: 'replace', start: 7, end: 10 },
          [7, 8, 9, 10],
        ),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('红锁：尾=高水位——区间尾低于追加时点末条 seq 拒（残余未盖尽）', () => {
    const { log } = makeLog();
    appendFailedTurnTail(log);
    expectCode(
      () =>
        log.appendWithSurfaceOp(
          'llm/retry',
          { attempt: 1, maxAttempts: 3, delayMs: 1000, phase: 'scheduled' },
          { op: 'replace', start: 8, end: 9 },
          [8, 9],
        ),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('红锁：未结算 turn 不可遮——区间不含 turn/end 拒', () => {
    const { log } = makeLog();
    appendDialogue(log); // seq0..6
    log.append('turn/start', {}); // seq7
    log.append('assistant/message', {
      content: [{ type: 'text', text: '炸了' }],
      stopReason: 'error',
      errorMessage: 'boom',
    }); // seq8
    log.append('tool/call', { toolCallId: 'c9', name: 'bash', arguments: '{}' }); // seq9（高水位，无 turn/end）
    expectCode(
      () =>
        log.appendWithSurfaceOp(
          'llm/retry',
          { attempt: 1, maxAttempts: 3, delayMs: 1000, phase: 'scheduled' },
          { op: 'replace', start: 8, end: 9 },
          [8, 9],
        ),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('红锁：起点切配对——区间内 result 的配对 call 在区间外拒（result 侧照旧执法）', () => {
    const { log } = makeLog();
    appendDialogue(log); // seq0..6
    log.append('turn/start', {}); // seq7
    log.append('assistant/message', { content: [{ type: 'text', text: '用工具' }], stopReason: 'toolUse' }); // seq8
    log.append('tool/call', { toolCallId: 'c8', name: 'read', arguments: '{}' }); // seq9（配对 call 在错误 assistant 之前）
    log.append('assistant/message', {
      content: [{ type: 'text', text: '随炸' }],
      stopReason: 'error',
      errorMessage: 'boom',
    }); // seq10
    log.append('tool/result', { toolCallId: 'c8', content: '迟到结果' }); // seq11（result 落错误 assistant 之后——畸形但机械可造）
    log.append('turn/end', { reason: 'error' }); // seq12
    expectCode(
      () =>
        log.appendWithSurfaceOp(
          'llm/retry',
          { attempt: 1, maxAttempts: 3, delayMs: 1000, phase: 'scheduled' },
          { op: 'replace', start: 10, end: 12 },
          [10, 11, 12],
        ),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('红锁：共用前置照常执法——retry 形溯源不完整同样拒', () => {
    const { log } = makeLog();
    appendFailedTurnTail(log);
    expectCode(
      () =>
        log.appendWithSurfaceOp(
          'llm/retry',
          { attempt: 1, maxAttempts: 3, delayMs: 1000, phase: 'scheduled' },
          { op: 'replace', start: 8, end: 10 },
          [8, 9], // 缺 10
        ),
      'SESSION_SURFACE_OP_INVALID',
    );
  });

  it('批 C·③ 起点判据扩认 length：区间首条为 stopReason=length 的 assistant/message → 接受（修前拒——溢出腿的失败尾遮蔽被正门拒、驱动抛错）', () => {
    const { log } = makeLog();
    appendDialogue(log); // seq0..6 完整轮
    log.append('turn/start', {}); // seq7
    // length 终值（截断填满形）：宿主合成的截断文案随 errorMessage 在场
    log.append('assistant/message', {
      content: [],
      stopReason: 'length',
      errorMessage: '输出被上下文窗口截断（stopReason=length）',
    }); // seq8 失败尾起点
    log.append('turn/end', { reason: 'max-tokens' }); // seq9（length 形的轮终因）
    const retryData = { attempt: 1, maxAttempts: 3, delayMs: 1000, phase: 'scheduled' as const, reason: 'overflow' };
    // 只读干跑口同过（溢出 / 手动路的规划案干跑与正式落账同一校验器）
    expect(() =>
      log.dryRunSurfaceOp('llm/retry', retryData, { op: 'replace', start: 8, end: 9 }, [8, 9]),
    ).not.toThrow();
    const instr = log.appendWithSurfaceOp('llm/retry', retryData, { op: 'replace', start: 8, end: 9 }, [8, 9]);
    expect(instr.seq).toBe(10);
    expect(instr.surfaceOp).toEqual({ op: 'replace', start: 8, end: 9 });
    // 投影：length 终值摘除，完整轮四消息保真；增量 vs 全量对账
    expect(log.projection().map((m) => m.type)).toEqual(['user', 'assistant', 'toolResult', 'assistant']);
    expect(log.projection()).toEqual(deriveMessages(log.events()));
  });

  it('批 C·③ 射界：起点判据只扩 length 一值——toolUse / stop 起点照旧拒（非 overflow 的 length 不进重试编舞，不会有其它路以 length 起遮蔽）', () => {
    for (const stopReason of ['toolUse', 'stop']) {
      const { log } = makeLog();
      appendDialogue(log); // seq0..6
      log.append('turn/start', {}); // seq7
      log.append('assistant/message', { content: [{ type: 'text', text: '非失败' }], stopReason }); // seq8
      log.append('turn/end', { reason: stopReason === 'toolUse' ? 'toolUse' : 'completed' }); // seq9
      expectCode(
        () =>
          log.appendWithSurfaceOp(
            'llm/retry',
            { attempt: 1, maxAttempts: 3, delayMs: 1000, phase: 'scheduled' },
            { op: 'replace', start: 8, end: 9 },
            [8, 9],
          ),
        'SESSION_SURFACE_OP_INVALID',
      );
    }
  });
});

describe('读原语', () => {
  it('批 C·④ projectedCharCounts 双道读面：与全量重算一致（遮蔽前后 / 种子重放同账）；单尺 projectedChars 语义不动', () => {
    const { log } = makeLog();
    appendDialogue(log); // seq0..6（末条 assistant@5 为活缓冲——下一个 user/message 到达才冲刷入账）
    log.append('turn/start', {}); // seq7
    log.append('user/message', { content: '请继续，谢谢！' }); // seq8（中文 + 全角标点；冲刷 assistant@5）
    log.append('assistant/message', { content: [{ type: 'text', text: '完成。done' }], stopReason: 'error' }); // seq9 失败尾起点
    log.append('turn/end', { reason: 'error' }); // seq10
    // 读面对账：按投影消息 JSON 双道直算（与实现同式——pushMessage / applyOcclusion 的尺）。
    // 注：活缓冲（未冲刷的末条 assistant）两路都不计入单尺与双道——本例 seq9 在遮蔽前即被摘，两路同不计
    const countsOf = (events: readonly SessionEvent[]) =>
      deriveMessages(events)
        .map((m) => splitCharCounts(JSON.stringify(m)))
        .reduce((acc, c) => ({ han: acc.han + c.han, other: acc.other + c.other }), { han: 0, other: 0 });
    // 遮蔽前：seq9 assistant 仍是活缓冲——两路都不计入（全量重算取到 seq8 为止的事件前缀对账）
    const before = countsOf(log.events().filter((event) => event.seq <= 8));
    expect(before.han).toBeGreaterThan(0);
    expect(log.projectedCharCounts()).toEqual(before);
    // 遮蔽失败尾（seq9..10——起点 = 失败 assistant）→ 活缓冲随遮蔽清理；随后 user/message 到达不再冲刷
    log.appendWithSurfaceOp(
      'llm/retry',
      { attempt: 1, maxAttempts: 3, delayMs: 1, phase: 'scheduled', reason: 'overflow' },
      { op: 'replace', start: 9, end: 10 },
      [9, 10],
    );
    log.append('user/message', { content: '再问一次' }); // seq12——若被遮的活缓冲未被清理，此处会冲刷出已遮消息
    expect(log.projection().map((m) => `${m.type}@${m.seq}`)).toEqual([
      'user@1',
      'assistant@2',
      'toolResult@4',
      'assistant@5',
      'user@8',
      'user@12',
    ]);
    expect(log.projectedCharCounts()).toEqual(countsOf(log.events()));
    expect(log.projectedCharCounts().han).toBeGreaterThan(before.han); // 只增（被遮尾从未入账）——与全量重算同账
    expect(log.projectedChars()).toBe(log.projectedCharCounts().han + log.projectedCharCounts().other); // 本夹具无 astral：两尺之和 = 单尺（同源佐证）
    // 种子重放（同事件前缀）同账
    const seeded = new SessionLog({ sessionId: 's-seed', seed: log.events() });
    expect(seeded.projectedCharCounts()).toEqual(log.projectedCharCounts());
    expect(seeded.projectedChars()).toBe(log.projectedChars());
  });

  it('lastClosedBoundary：空日志 -1 / 取最后一条 turn/end 真实 seq', () => {
    const { log } = makeLog();
    expect(log.lastClosedBoundary()).toBe(-1);
    appendDialogue(log); // turn/end@6
    log.append('turn/start', {}); // seq7（进行中）
    expect(log.lastClosedBoundary()).toBe(6);
  });

  it('eventsOfType 按类型过滤 + fromSeq 窗口', () => {
    const { log } = makeLog();
    appendDialogue(log);
    log.append('turn/start', {}); // seq7
    expect(log.eventsOfType('turn/start').map((e) => e.seq)).toEqual([0, 7]);
    expect(log.eventsOfType('turn/start', { fromSeq: 1 }).map((e) => e.seq)).toEqual([7]);
  });

  it('projection 折入活缓冲（未闭合 assistant 也可见）', () => {
    const { log } = makeLog();
    log.append('user/message', { content: 'q' });
    log.append('assistant/message', { content: [{ type: 'text', text: '部分响应' }] });
    const messages = log.projection();
    expect(messages.length).toBe(2);
    expect(messages[1]!.type).toBe('assistant');
    // 与全量重算对账（deriveMessages 尾部冲刷——两路同形）
    expect(messages).toEqual(deriveMessages(log.events()));
  });

  it('metaOf 透传词汇注册表（诊断面）', () => {
    const { log } = makeLog();
    expect(log.metaOf('user/message')?.category).toBe('surface');
    expect(log.metaOf('turn/start')?.category).toBe('structure');
    expect(log.metaOf('never/x')).toBeUndefined();
  });

  it('lastAssistantReplyOf 单源（04 §2 L86 ④）：续写链拼接、瞬态重试遮蔽不丢前半段、overflow 压缩遮蔽不误拼压前、hadText 与 sinceSeq 精准', () => {
    const ev = (seq: number, type: string, data: unknown, surfaceOp?: SessionEvent['surfaceOp']): SessionEvent => ({
      seq,
      time: seq,
      type,
      data,
      ...(surfaceOp !== undefined ? { surfaceOp } : {}),
    });
    // ① 续写段遇 429 瞬态错并经 llm/retry 遮蔽失败尾后重试成功 → 保留前半段并拼上后半段
    const retryEvents: SessionEvent[] = [
      ev(0, 'user/message', { content: '写 JSON', source: 'user' }),
      ev(1, 'assistant/message', { content: [{ type: 'text', text: '{"a":1,' }], stopReason: 'length' }),
      ev(2, 'user/message', { content: '[自动续写]', source: 'length-continuation' }),
      ev(3, 'assistant/message', { content: [{ type: 'text', text: '失败残文' }], stopReason: 'error' }),
      ev(4, 'llm/retry', { phase: 'scheduled' }, { op: 'replace', start: 3, end: 3 }),
      ev(5, 'assistant/message', { content: [{ type: 'text', text: '"b":2}' }], stopReason: 'stop' }),
    ];
    expect(lastAssistantReplyOf(retryEvents)).toEqual({ text: '{"a":1,"b":2}', hadText: true });

    // ② overflow 压缩遮蔽压前事件（0..4）后重跑 → 绝不误拼压前文本
    const compactEvents: SessionEvent[] = [
      ...retryEvents.slice(0, 5),
      ev(5, 'user/message', { content: '摘要', source: 'compaction' }),
      ev(6, 'compaction/surface', {}, { op: 'replace', start: 0, end: 4 }),
      ev(7, 'assistant/message', { content: [{ type: 'text', text: '压后完整回答' }], stopReason: 'stop' }),
    ];
    expect(lastAssistantReplyOf(compactEvents)).toEqual({ text: '压后完整回答', hadText: true });

    // ③ 空 text 块 vs 零 text 块（纯思考）区分 hadText；sinceSeq 不混入前轮
    const emptyTextBlock: SessionEvent[] = [
      ev(0, 'assistant/message', { content: [{ type: 'text', text: '旧轮' }], stopReason: 'stop' }),
      ev(1, 'user/message', { content: '新轮', source: 'user' }),
      ev(2, 'assistant/message', { content: [{ type: 'text', text: '' }], stopReason: 'stop' }),
    ];
    expect(lastAssistantReplyOf(emptyTextBlock, { sinceSeq: 1 })).toEqual({ text: '', hadText: true });
    const thinkingOnly: SessionEvent[] = [
      ev(0, 'assistant/message', { content: [{ type: 'text', text: '旧轮' }], stopReason: 'stop' }),
      ev(1, 'user/message', { content: '新轮', source: 'user' }),
      ev(2, 'assistant/message', { content: [{ type: 'thinking', thinking: '只思考' }], stopReason: 'stop' }),
    ];
    expect(lastAssistantReplyOf(thinkingOnly, { sinceSeq: 1 })).toEqual({ text: '', hadText: false });
    expect(lastAssistantReplyOf(thinkingOnly, { sinceSeq: 3 })).toBeUndefined();

    // ④ tool/result 断开续写链：不把带文本的前轮残缺工具调用文本拼入新轮回复
    const toolBroken: SessionEvent[] = [
      ev(0, 'user/message', { content: '写文件', source: 'user' }),
      ev(1, 'assistant/message', { content: [{ type: 'text', text: '准备写入' }], stopReason: 'length' }),
      ev(2, 'tool/result', { toolCallId: 'c1', error: true }),
      ev(3, 'assistant/message', { content: [{ type: 'text', text: '分段完成' }], stopReason: 'stop' }),
    ];
    expect(lastAssistantReplyOf(toolBroken)).toEqual({ text: '分段完成', hadText: true });
  });
});
