/**
 * 上下文压缩进度呈现律 v16 场景矩阵（07 篇 L271 批注 ②③⑤⑥⑧—⑫——界面侧落码批）。
 *
 * 本文件承载规范逐条场景：命令稿路由 (i) / 守恒闸与记录建立拍盖④与④复原 (h) /
 * 切焦往返 (j) / 收态复原 (k) / 收尾期 (l) / 手动旗 (f)。夹具 = 手动时钟 rig
 * （帧随 advance 落地）+ 任务行结构化穿透（态 / 量高 / 隐藏位 / 原因位直读）。
 *
 * 事件顺序约定：`startedAt` 是压缩记录的身份键——同一压缩的进度帧与 done 帧
 * 同值、换装件另取新值；④ 用 end{failed} 镜像或 retry_wait_end{aborted}
 * 两路制造（前者无记录、后者记录在场——形二）。
 */
import { describe, expect, it } from 'vitest';
import { CellGrid, MemoryTerminalIO } from '../../engine/index.js';
import type { AgentEvent } from '../../../agent/index.js';
import type { AgentMessage, AssistantMessage } from '../../../contracts/index.js';
import type { EditorSubmitOptions } from '../editor/editor.js';
import { TuiBackend, type TuiBackendOptions } from './tui-backend.js';
import { COMPACTION_SETTLE_MAX_MS } from '../status/compaction-progress.js';

const COLS = 80;
const ROWS = 12;
/** 聚焦会话 id（makeInteractive 同例） */
const S = 's1';
/** 次焦会话 id（切焦往返用） */
const S2 = 's2';

/** 手动时钟（渲染合并 / 收尾定时器 / 秒针拍的确定性驱动——tui-backend.test.ts 同形） */
class ManualClock {
  public t = 0;
  private seq = 0;
  private timers: { id: number; at: number; fn: () => void }[] = [];
  public readonly now = (): number => this.t;
  public readonly schedule = (fn: () => void, ms: number): unknown => {
    const id = ++this.seq;
    this.timers.push({ id, at: this.t + ms, fn });
    return id;
  };
  public readonly cancel = (handle: unknown): void => {
    this.timers = this.timers.filter((timer) => timer.id !== handle);
  };
  /** 推进时间：到期定时器按序执行（执行中新排的也可在本窗内到期） */
  public advance(ms: number): void {
    const target = this.t + ms;
    for (;;) {
      const due = this.timers.filter((timer) => timer.at <= target).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.t = due.at;
      this.timers = this.timers.filter((timer) => timer !== due);
      due.fn();
    }
    this.t = target;
  }
}

/** 装配柄调用记录 */
interface RigCalls {
  submitted: [string, string, EditorSubmitOptions | undefined][];
  interrupted: string[];
  quit: number;
}

/** 交互 rig（fpsCap 极高——advance 即泵帧；sessionId 's1' 同 makeInteractive） */
function makeRig(options: Partial<TuiBackendOptions> = {}, rows = ROWS) {
  const io = new MemoryTerminalIO(COLS, rows);
  const clock = new ManualClock();
  const calls: RigCalls = { submitted: [], interrupted: [], quit: 0 };
  const backend = new TuiBackend(io, {
    // 外编受控桩（零真进程纪律——makeInteractive 同款）
    externalEditor: async () => ({ status: 'missing-editor' as const }),
    schedule: clock.schedule,
    cancelSchedule: clock.cancel,
    now: clock.now,
    fpsCap: 1e6, // 帧间隔 ~0——advance 窗内帧随窗落地
    sessionId: S,
    onSubmit: (sessionId, text, opts) => calls.submitted.push([sessionId, text, opts]),
    onInterrupt: (sessionId) => calls.interrupted.push(sessionId),
    onQuit: () => {
      calls.quit += 1;
    },
    ...options,
  });
  backend.start();
  io.bytes = ''; // start 编舞字节不入断言
  return { io, backend, clock, calls, pump: () => clock.advance(1) };
}

/** ANSI 转义剥除（帧文断言——tui-backend.test.ts 同形） */
const stripAnsi = (out: string): string => out.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');

/** 编辑器草稿读取（结构化穿透——draftTextOf 同例） */
const draftTextOf = (backend: TuiBackend): string =>
  (backend as unknown as { editor: { getText(): string } }).editor.getText();

/** 任务行结构化穿透（态 / 量高 / 隐藏位 / 原因位 / 忙态） */
interface TaskLineLike {
  readonly taskState: string;
  measure(width: number): number;
  render(grid: CellGrid, region: { row: number; col: number; width: number; height: number }): void;
  readonly isStreamTailHidden: boolean;
  readonly errorReason: string | null;
  readonly isBusy: boolean;
}
const taskLineOf = (backend: TuiBackend): TaskLineLike => (backend as unknown as { taskLine: TaskLineLike }).taskLine;

/** 任务行实渲行文（结构化渲染——不借帧差量字节：未变行的差量帧不重发） */
function renderedRowsOf(backend: TuiBackend, width: number): string[] {
  const line = taskLineOf(backend);
  const rows = Math.max(1, line.measure(width));
  const grid = new CellGrid(width, rows);
  line.render(grid, { row: 0, col: 0, width, height: rows });
  const out: string[] = [];
  for (let r = 0; r < rows; r++) {
    let s = '';
    for (let c = 0; c < width; c++) s += grid.getCell(r, c)?.grapheme ?? ' ';
    out.push(s.trimEnd());
  }
  return out;
}

/** 压缩记录视图（私有记录机结构化穿透——白盒断言） */
interface RecordLike {
  startedAt: number;
  phase: 'active' | 'closing' | 'easing';
  determinate: boolean;
  reachedRatio: number;
  /** 已产出字符定格值（取末枚正值帧——回落帧不覆写） */
  generatedChars: number | null;
  /** 摘要预算上限（取末帧值——参与比率换算，非定格） */
  targetChars: number | null;
  doneArrivedAt: number | null;
  r0: number | null;
  closingManual: boolean;
  coveredError: { readonly reason: string | null } | null;
}
interface RecordSurface {
  compactionRecords: Map<string, RecordLike>;
  /** 非聚焦会话完成行待吐账（切焦 onRepaint 补吐一次后清） */
  compactionPendingLines: Map<string, string[]>;
  /** per-session 收尾定时器柄账（资源卫生白盒断言面） */
  compactionTimerHandles: Map<string, unknown>;
  /** 手动旗暂存位（`compaction/start` 镜像簿记面——独立于记录） */
  compactionManualStaging: Map<string, boolean>;
}
const surfaceOf = (backend: TuiBackend): RecordSurface => backend as unknown as RecordSurface;
const recordOf = (backend: TuiBackend, sessionId = S): RecordLike | undefined =>
  surfaceOf(backend).compactionRecords.get(sessionId);
/** 待吐账直读（undefined = 无账） */
const pendingOf = (backend: TuiBackend, sessionId = S): string[] | undefined =>
  surfaceOf(backend).compactionPendingLines.get(sessionId);
/** 同键收尾定时器在账判据（资源卫生） */
const timerArmed = (backend: TuiBackend, sessionId = S): boolean =>
  surfaceOf(backend).compactionTimerHandles.has(sessionId);
/** 手动旗暂存位直读（`compaction/start` 镜像簿记面） */
const stagingOf = (backend: TuiBackend, sessionId = S): boolean | undefined =>
  surfaceOf(backend).compactionManualStaging.get(sessionId);
/** 秒针拍柄直读（动效关定时器白盒断言面——null = 未摆/已停） */
const secondsHandleOf = (backend: TuiBackend): unknown =>
  (backend as unknown as { compactionSecondsHandle: unknown }).compactionSecondsHandle;

/** 聚焦事件注入（缺省聚焦当前会话 S） */
const emit = (backend: TuiBackend, event: AgentEvent, focused = true, sessionId = S): void =>
  backend.onEnvelope({ sessionId, event }, focused);

/** 进度帧速构 */
const bar = (
  stage: 'planning' | 'summarizing' | 'writing' | 'done' | 'deferred',
  startedAt: number,
  extra: Record<string, unknown> = {},
): AgentEvent => ({ type: 'compaction_progress', stage, startedAt, ...extra }) as unknown as AgentEvent;

/** 零用量（assistant 消息载荷必填位） */
const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

/** assistant 消息（message_end 载荷——tui-backend.test.ts 同形） */
function assistantMsg(text: string): AgentMessage {
  return {
    role: 'assistant',
    content: text !== '' ? [{ type: 'text', text }] : [],
    usage,
    stopReason: 'stop',
    timestamp: 1,
  };
}

/** 混排累计快照（message_update 载荷——thinking 块在前、text 块在后；尾块分诊测位） */
function mixedSnapshot(thinking: readonly string[], texts: readonly string[]): AssistantMessage {
  const content: AssistantMessage['content'] = [];
  for (const chunk of thinking) content.push({ type: 'thinking', thinking: chunk });
  for (const chunk of texts) content.push({ type: 'text', text: chunk });
  return { role: 'assistant', content, usage, stopReason: 'stop', timestamp: 1 };
}

/** 态⑤ 入场（planning 帧——驱动零起） */
const enterCompacting = (backend: TuiBackend, startedAt = 0): void => {
  emit(backend, bar('planning', startedAt));
};

/** ④ 携因（end{failed} 镜像无记录形——清位后直接落态④） */
const enterErrorVia = (backend: TuiBackend, reason?: string): void => {
  backend.applyCompactionEndMirror(S, 'failed', reason);
};

/* ================= (i) 命令稿路由 ================= */

/**
 * v16 (i) 命令稿——态⑤在场 × 驱动闲态 × Tab × `/词`：R65 电容判据 = 驱动态
 * （不读任务行忙态），命令即时执行而非作为命令件入队；任务门（R27）仍读
 * `focusedTaskRunning`（含⑤ 忙态）——`/compact` 一类照堵。驱动在飞形守栏
 * （既有例）；普通消息稿提交照常达 onSubmit（host 闲态退化普通提交）。
 */
describe('上下文压缩进度呈现律 v16 (i)：态⑤在场 × Tab × 命令稿路由', () => {
  /** 命令面 rig：lookupCommand / dispatchCommand 注入（R65 既有测试同形） */
  function makeCommandRig() {
    const submitted: [string, string, EditorSubmitOptions | undefined][] = [];
    const dispatched: string[] = [];
    const rig = makeRig({
      onSubmit: (sessionId, text, opts) => submitted.push([sessionId, text, opts]),
      lookupCommand: (name) =>
        name === 'compact'
          ? { name: 'compact', handler: () => undefined, availableDuringTask: false, aliases: [], hidden: false }
          : name === 'status'
            ? { name: 'status', handler: () => undefined, availableDuringTask: true, aliases: [], hidden: false }
            : undefined,
      dispatchCommand: async (input) => {
        dispatched.push(input);
        return input.startsWith('/');
      },
    });
    return { ...rig, submitted, dispatched };
  }

  it('【修前红】态⑤ × 驱动闲 × Tab × `/status`（任务中可用）→ 命令即时执行：dispatch 一次、onSubmit 零、草稿清（修前红锚 = 命令稿按任务行忙态误入队，onSubmit 携 slashCommand 而 dispatch 零）', () => {
    const { io, backend, pump, submitted, dispatched } = makeCommandRig();
    enterCompacting(backend);
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting'); // 前置：态⑤ 在场（任务行忙态为真）
    io.emitInput('/status\t');
    pump();
    expect(dispatched).toEqual(['/status']); // 即时执行
    expect(submitted).toEqual([]); // onSubmit 零达（更无 slashCommand 入队形）
    expect(draftTextOf(backend)).toBe(''); // 命令执行清稿
  });

  it('同形 × Tab × `/compact`（任务中不可用）→ R27 任务门拦：error 提示、草稿保留、dispatch 零、onSubmit 零（修前红锚 = 只改 R65 分支时经提交前门早退绕任务门）', () => {
    const { io, backend, pump, submitted, dispatched } = makeCommandRig();
    enterCompacting(backend);
    pump();
    io.bytes = '';
    io.emitInput('/compact\t');
    pump();
    expect(dispatched).toEqual([]);
    expect(submitted).toEqual([]);
    expect(draftTextOf(backend)).toBe('/compact'); // 草稿全量保留
    expect(stripAnsi(io.bytes)).toContain('在任务进行中不可用');
  });

  it('同形 × Tab × 未注册 `/foo` → R06 即时提示、草稿保留、模型零该文本（onSubmit 零、dispatch 零）（修前红锚 = 误入队绕过即时提示）', () => {
    const { io, backend, pump, submitted, dispatched } = makeCommandRig();
    enterCompacting(backend);
    pump();
    io.bytes = '';
    io.emitInput('/foo\t');
    pump();
    expect(dispatched).toEqual([]);
    expect(submitted).toEqual([]);
    expect(draftTextOf(backend)).toBe('/foo');
    expect(stripAnsi(io.bytes)).toContain("未识别命令 '/foo'");
  });

  it('同形 × Tab × 普通消息稿 → 提交立即达 onSubmit（携 queueFollowUp 旗——host 闲态退化普通提交，不滞留）', () => {
    const { io, backend, pump, submitted } = makeCommandRig();
    enterCompacting(backend);
    pump();
    io.emitInput('继续核对');
    pump();
    io.emitInput('\t');
    pump();
    expect(submitted).toHaveLength(1);
    expect(submitted[0]![1]).toBe('继续核对');
    expect(submitted[0]![2]).toMatchObject({ queueFollowUp: true });
  });

  it('驱动在飞形 × Tab × `/status` 稿 → 命令件入队不变（守栏——onSubmit 携 slashCommand、dispatch 零）', () => {
    const { io, backend, pump, submitted, dispatched } = makeCommandRig();
    enterCompacting(backend);
    emit(backend, { type: 'agent_start' }); // 驱动在飞（态⑤ 记录同场）
    pump();
    io.emitInput('/status\t');
    pump();
    expect(submitted).toEqual([[S, '/status', expect.objectContaining({ queueFollowUp: true, slashCommand: true })]]);
    expect(dispatched).toEqual([]); // 入队不即时执行
  });
});

/* ================= (h) 守恒闸 ================= */

/**
 * v16 (h) 形一——呈⑤形逐事件喂入：任务行仍 compacting、量高恒 2、流式尾在场
 * 亦不隐藏；agent_end{completed|aborted} 仍 ⑤、收尾行照出；收态后按事件账归位。
 */
describe('上下文压缩进度呈现律 v16 (h) 守恒闸形一：⑤ 在场期逐事件喂入', () => {
  it('【修前红】全事件族喂入任务行恒 compacting 量高恒 2、流式尾隐藏位恒假；agent_end{completed} 仍 ⑤ 收尾行照出；done 收态按事件账归位闲', () => {
    const { io, backend, clock, pump } = makeRig();
    const startedAt = 0;
    enterCompacting(backend, startedAt);
    pump();
    const expectHolds = (label: string): void => {
      expect(taskLineOf(backend).taskState, label).toBe('compacting');
      expect(taskLineOf(backend).measure(COLS), label).toBe(2);
      expect(taskLineOf(backend).isStreamTailHidden, label).toBe(false);
    };
    expectHolds('入态');
    emit(backend, { type: 'agent_start' });
    expectHolds('agent_start');
    emit(backend, { type: 'message_start', role: 'assistant' });
    expectHolds('message_start');
    emit(backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot(['想一想'], []) });
    expectHolds('思考尾');
    // 文本尾 + 流式尾在场（R80 未隐藏——守恒闸拦下隐藏位写入）
    emit(backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot([], ['正文']) });
    expectHolds('文本尾');
    emit(backend, { type: 'message_end', message: assistantMsg('正文') });
    expectHolds('message_end');
    emit(backend, { type: 'tool_execution_start', toolCallId: 'tc1', name: 'grep', arguments: {} });
    expectHolds('工具起');
    emit(backend, { type: 'tool_execution_update', toolCallId: 'tc1', update: '末行输出' });
    expectHolds('工具更新');
    emit(backend, { type: 'tool_execution_end', toolCallId: 'tc1', result: { content: [] } });
    expectHolds('工具收');
    // failed 持有档：不闪 ✗、仍 ⑤
    emit(backend, { type: 'agent_end', status: 'failed', errorMessage: '网关超时' });
    expectHolds('agent_end failed');
    emit(backend, { type: 'retry_wait_start', attempt: 2, maxAttempts: 3, nextAt: 5_000 });
    expectHolds('retry_wait_start');
    emit(backend, { type: 'retry_wait_end', outcome: 'resumed' });
    expectHolds('retry_wait_end resumed');
    emit(backend, { type: 'agent_start' });
    expectHolds('续入 agent_start');
    // 真终态 completed：仍 ⑤、收尾行照出
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 9_000 });
    pump();
    expectHolds('agent_end completed');
    expect(stripAnsi(io.bytes)).toContain('✓ 用量'); // 收尾行照出
    // done → 缓动 → 到点按事件账归位（在飞净计数归零、无退避窗）→ 闲
    emit(backend, bar('done', startedAt, { tokensBefore: 205_000, tokensAfter: 81_000 }));
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting'); // 缓动期仍 ⑤
    expect(recordOf(backend)?.phase).toBe('easing');
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(taskLineOf(backend).taskState).toBe('idle');
    expect(recordOf(backend)).toBeUndefined();
    backend.stop();
  });

  it('agent_end{aborted} 仍 ⑤、⏹ 收尾行照出；done 收态归位闲', () => {
    const { io, backend, clock, pump } = makeRig();
    const startedAt = 1_000;
    enterCompacting(backend, startedAt);
    emit(backend, { type: 'agent_start' });
    pump();
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'aborted' });
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting');
    expect(taskLineOf(backend).measure(COLS)).toBe(2);
    expect(stripAnsi(io.bytes)).toContain('⏹ 已中止');
    emit(backend, bar('done', startedAt));
    pump();
    expect(recordOf(backend)?.phase).toBe('easing');
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(taskLineOf(backend).taskState).toBe('idle');
    expect(recordOf(backend)).toBeUndefined();
    backend.stop();
  });
});

/** ⑤ → agent_end failed → retry_start → retry_end aborted：④ 盖⑤ 夹具（记录在场） */
function driveToErrorOverCompacting(backend: TuiBackend, startedAt = 0): void {
  enterCompacting(backend, startedAt);
  emit(backend, { type: 'agent_start' });
  emit(backend, { type: 'agent_end', status: 'failed', errorMessage: '网关超时' });
  emit(backend, { type: 'retry_wait_start', attempt: 3, maxAttempts: 3, nextAt: 9_000 });
  emit(backend, { type: 'retry_wait_end', outcome: 'aborted' });
}

/**
 * v16 (h) 形二——④进场盖⑤：终态④（retry_wait_end{aborted} 放行栏）盖掉
 * 压缩头，量高恒 1；事件族喂入不改④；agent_start 拍记录在场即重入⑤（对账
 * force 位）；④在场时收态 = 记录照清、完成行照出、任务行不动。
 */
describe('上下文压缩进度呈现律 v16 (h) 守恒闸形二：④ 进场盖⑤', () => {
  it('④ 盖⑤ 后逐事件喂入仍④量高恒 1（含文本尾+流式尾）、agent_end 仍④；agent_start 记录在场即重入⑤量高 2（变异锚——重入只挂记录缺席形即红）', () => {
    const { io, backend, pump } = makeRig();
    driveToErrorOverCompacting(backend);
    pump();
    const line = taskLineOf(backend);
    expect(line.taskState).toBe('error');
    expect(line.measure(COLS)).toBe(1);
    expect(recordOf(backend)).toBeDefined(); // 记录仍在场（形二——④ 逻辑盖⑤）
    // 文本尾 + 流式尾在场：④ 行不动
    emit(backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot([], ['正文']) });
    expect(line.taskState).toBe('error');
    expect(line.measure(COLS)).toBe(1);
    emit(backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot(['思考'], []) });
    expect(line.taskState).toBe('error');
    expect(line.measure(COLS)).toBe(1);
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(line.taskState).toBe('error');
    // agent_start：态① 写入被守恒闸拦下、对账 force 位重入态⑤ 盖掉④
    io.bytes = '';
    emit(backend, { type: 'agent_start' });
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting'); // 重入⑤
    expect(taskLineOf(backend).measure(COLS)).toBe(2);
    expect(stripAnsi(io.bytes)).toContain('正在压缩上下文');
    backend.stop();
  });

  it('④在场时收态：记录照清、live 完成行照出（耗时按到达拍单次取钟）、任务行不动；确定形 r0 = 已达比率、缓动期拨钟不重发完成行（settle ④ 守卫）', () => {
    const { io, backend, clock, pump } = makeRig();
    const startedAt = 2_000;
    driveToErrorOverCompacting(backend, startedAt);
    pump();
    expect(taskLineOf(backend).taskState).toBe('error');
    // 增量帧先行：记录已达比率 0.25——④盖⑤ 无组件采样面，done 拍 r0 应取此值
    emit(backend, bar('summarizing', startedAt, { generatedChars: 2_000, targetChars: 8_000 }));
    expect(recordOf(backend)?.reachedRatio).toBeCloseTo(0.25);
    // 端到端收态：completed 镜像 + done（到达拍 now=5000 → 耗时 5000−2000=3s）
    clock.advance(5_000);
    backend.applyCompactionEndMirror(S, 'completed');
    io.bytes = '';
    emit(backend, bar('done', startedAt, { tokensBefore: 100_000, tokensAfter: 40_000 }));
    pump();
    expect(stripAnsi(io.bytes)).toContain('上下文已压缩'); // live 完成行照出
    expect(stripAnsi(io.bytes)).toContain('· 3s'); // 耗时 = doneArrivedAt − startedAt（单次取钟——修前红锚 = 恒 <1s / 二次取钟）
    expect(recordOf(backend)?.phase).toBe('easing');
    expect(recordOf(backend)?.r0).toBeCloseTo(0.25); // ④盖⑤：r0 = 已达比率（非组件 preDisplay——修前红锚 = 0/满值）
    // 缓动期拨钟：完成行只此一条、耗时不再随钟算（done 即出——不重发行）
    io.bytes = '';
    clock.advance(COMPACTION_SETTLE_MAX_MS - 100);
    pump();
    expect(recordOf(backend)?.phase).toBe('easing');
    expect((stripAnsi(io.bytes).match(/上下文已压缩/g) ?? []).length).toBe(0);
    io.bytes = '';
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(recordOf(backend)).toBeUndefined(); // 记录照清
    expect(taskLineOf(backend).taskState).toBe('error'); // 任务行不动（④ 驻留）
    expect(taskLineOf(backend).measure(COLS)).toBe(1);
    backend.stop();
  });

  it('④盖⑤ × 不定形（零增量帧）done：r0 = 0（不定形回落、done 转确定形）', () => {
    const { backend, pump } = makeRig();
    const startedAt = 5_000;
    driveToErrorOverCompacting(backend, startedAt);
    pump();
    backend.applyCompactionEndMirror(S, 'completed');
    emit(backend, bar('done', startedAt));
    pump();
    expect(recordOf(backend)?.determinate).toBe(true); // done 转确定形（定格）
    expect(recordOf(backend)?.r0).toBe(0); // 不定形无已达比率——回落 0（不自满扫）
    backend.stop();
  });
});

/* ================= (a) 压缩开始镜像 / 帧族缺席守卫 ================= */

/**
 * v16 (a) 压缩开始镜像（durable `compaction/start` 经宿主订阅桥）：只手写
 * 手动旗暂存位——不入态、不建记录、不作计时起点（身份键与计时起点取进度帧
 * `startedAt`）；记录在场时只置暂存旗、锚点不动。另锁 `writing` / `deferred`
 * 在记录缺席时的零呈现守卫（协议阶段帧与收态帧都不是入态触发）。
 */
describe('上下文压缩进度呈现律 v16 (a)：压缩开始镜像与缺席帧族守卫', () => {
  it('仅 start 镜像：不建记录、不入态、量高不变（修前红锚 = 镜像即入态/建记录）', () => {
    const { io, backend, clock } = makeRig();
    backend.applyCompactionStartMirror(S, false);
    clock.advance(1);
    expect(recordOf(backend)).toBeUndefined();
    expect(stagingOf(backend)).toBe(false); // 簿记照记（自动路旗值）
    expect(taskLineOf(backend).taskState).toBe('idle');
    expect(taskLineOf(backend).measure(COLS)).toBe(0);
    expect(stripAnsi(io.bytes)).not.toContain('正在压缩上下文');
    backend.stop();
  });

  it('记录在场 + start 镜像：锚点不变（括号耗时按原 startedAt 续算）、仅手动旗暂存置位（修前红锚 = 镜像覆写计时锚点）', () => {
    const { io, backend, clock, pump } = makeRig();
    enterCompacting(backend, 1_000);
    pump();
    clock.advance(3_000); // now=3000 → 括号 (2s)
    io.bytes = '';
    emit(backend, bar('summarizing', 1_000, { generatedChars: 1_000, targetChars: 8_000 })); // 供数位请帧
    pump();
    expect(stripAnsi(io.bytes)).toContain('(2s)');
    backend.applyCompactionStartMirror(S, true);
    expect(recordOf(backend)?.startedAt).toBe(1_000); // 锚点未被镜像覆写
    expect(stagingOf(backend)).toBe(true); // 手动旗置位
    // 续测：同键增量帧推进到 now=4000 → 括号按原锚点现算 (3s)
    io.bytes = '';
    clock.advance(1_000);
    emit(backend, bar('summarizing', 1_000, { generatedChars: 3_200, targetChars: 12_000 }));
    pump();
    expect(recordOf(backend)?.startedAt).toBe(1_000);
    expect(taskLineOf(backend).taskState).toBe('compacting');
    expect(taskLineOf(backend).measure(COLS)).toBe(2);
    expect(stripAnsi(io.bytes)).toContain('(3s)');
    backend.stop();
  });

  it('记录缺席 × writing / deferred：零呈现（不建记录、不入态、不落完成行/待吐账）', () => {
    const { io, backend, clock } = makeRig();
    emit(backend, bar('writing', 0));
    emit(backend, bar('deferred', 0));
    clock.advance(1);
    expect(recordOf(backend)).toBeUndefined();
    expect(taskLineOf(backend).taskState).toBe('idle');
    expect(taskLineOf(backend).measure(COLS)).toBe(0);
    expect(pendingOf(backend)).toBeUndefined();
    expect(stripAnsi(io.bytes)).not.toContain('上下文已压缩');
    backend.stop();
  });
});

/* ================= (d) 比率单调与形稳定 ================= */

/**
 * v16 (d)：目标比率单调——预算回落 / 已产出回落帧不回退已达比率与读数
 * （记录机取 max）；thinking 块注入不转确定形（`message_update` 不触碰
 * `setCompactionProgress`——阶段帧才是形态变更的唯一入口）。
 */
describe('上下文压缩进度呈现律 v16 (d)：比率单调与形稳定', () => {
  it('目标回落不回退：已达比率取 max、已产出定格末枚正值帧、预算取末帧值（条形与读数同锁——修前红锚 = 直接覆写回退）', () => {
    const { io, backend, clock, pump } = makeRig({ animations: false });
    // 首帧 5K / 10K = 50%
    emit(backend, bar('summarizing', 1_000, { generatedChars: 5_000, targetChars: 10_000 }));
    pump();
    expect(recordOf(backend)?.reachedRatio).toBeCloseTo(0.5);
    expect(recordOf(backend)?.generatedChars).toBe(5_000);
    expect(recordOf(backend)?.targetChars).toBe(10_000);
    expect(stripAnsi(io.bytes)).toContain('5K / 10K 字');
    // 回落帧：已产出降 3K、预算升 30K（帧内比率 10% < 已达 50%）——两不变量保持
    io.bytes = '';
    clock.advance(1_000); // 秒针拍（动效关）——旧读数在场
    emit(backend, bar('summarizing', 1_000, { generatedChars: 3_000, targetChars: 30_000 }));
    pump();
    expect(recordOf(backend)?.reachedRatio).toBeCloseTo(0.5); // 已达比率不回退
    expect(recordOf(backend)?.generatedChars).toBe(5_000); // 已产出定格（max）
    expect(recordOf(backend)?.targetChars).toBe(30_000); // 预算取末帧值（参与比率换算）
    expect(stripAnsi(io.bytes)).toContain('5K / 30K 字'); // 读数不回退到起点
    expect(stripAnsi(io.bytes)).not.toContain('3K / 30K');
    backend.stop();
  });

  it('thinking 块注入不转确定形：不定形期 message_update（thinking）不改 determinate / 已达比率、详情行仍无读数段（修前红锚 = 注入路误喂进度供数）', () => {
    // 动效关：秒针拍请帧（注入后无需另造阶段帧即可重绘任务行——形态断言不被供数扰动）
    const { io, backend, clock, pump } = makeRig({ animations: false });
    emit(backend, bar('planning', 0)); // 不定形入态（零读数）
    pump();
    expect(recordOf(backend)?.determinate).toBe(false);
    io.bytes = '';
    emit(backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot(['想一想这一步'], []) });
    pump();
    // 记录机形不变（thinking 块不是进度帧——形态变更唯一入口是阶段帧）
    expect(recordOf(backend)?.determinate).toBe(false);
    expect(recordOf(backend)?.reachedRatio).toBe(0);
    expect(recordOf(backend)?.generatedChars).toBeNull();
    // 任务行仍两行、详情行仍为不定形阶段词（秒针拍重绘：括号耗时随钟走、无读数段收尾）
    expect(taskLineOf(backend).taskState).toBe('compacting');
    expect(taskLineOf(backend).measure(COLS)).toBe(2);
    // 秒针拍重绘（动效关：后端定时器驱动，头行耗时随注入钟走）
    io.bytes = '';
    clock.advance(1_000);
    pump();
    expect(stripAnsi(io.bytes)).toContain('正在压缩上下文 (1s)');
    // 详情行实渲同锁（结构化渲染——未变行的差量帧不重发，不借 io.bytes）
    const rows = renderedRowsOf(backend, COLS);
    expect(rows[0]).toContain('正在压缩上下文');
    // 动效关的不定形条形段整段缺席：详情行精确 = 前缀 + 阶段词（无读数段、无条段）
    expect(rows[1]).toBe('  └ 生成摘要');
    backend.stop();
  });
});

/* ================= (e) 动效关秒针拍 ================= */

/**
 * v16 (e)：动效关没有逐帧动画，括号耗时由后端 1000ms 秒针拍驱动（假钟拨 3s
 * 耗时随之走）；态⑤ 离场（done / ④盖⑤ / 切焦）即停摆，其后拨钟零重绘。
 */
describe('上下文压缩进度呈现律 v16 (e)：动效关秒针拍（后端定时器）', () => {
  it('动效关 + 假钟拨 3s（零供帧）→ 括号 (3s) 随钟走；done 即收 → 秒针柄空、其后拨钟零重绘（修前红锚 = 计时只随帧落、静置不进秒）', () => {
    const { io, backend, clock, pump } = makeRig({ animations: false });
    enterCompacting(backend, 0);
    pump();
    expect(stripAnsi(io.bytes)).toContain('正在压缩上下文 (0s)');
    expect(secondsHandleOf(backend)).not.toBeNull(); // 入态摆秒针
    io.bytes = '';
    clock.advance(3_000); // 零供帧——全靠秒针拍请帧
    pump();
    expect(stripAnsi(io.bytes)).toContain('(3s)'); // 耗时随假钟走
    // done（动效关即满即收）→ 记录删、任务行归闲、秒针停
    emit(backend, bar('done', 0));
    pump();
    expect(recordOf(backend)).toBeUndefined();
    expect(taskLineOf(backend).taskState).toBe('idle');
    expect(secondsHandleOf(backend)).toBeNull();
    io.bytes = '';
    clock.advance(3_000);
    pump();
    expect(io.bytes).toBe(''); // 离场后零迟到重绘
    backend.stop();
  });

  it('④盖⑤（记录存续、任务行呈④）：秒针下一拍自行停摆——零请帧、柄空（离场即停）', () => {
    const { io, backend, clock, pump } = makeRig({ animations: false });
    driveToErrorOverCompacting(backend, 0);
    pump();
    expect(taskLineOf(backend).taskState).toBe('error');
    expect(recordOf(backend)).toBeDefined(); // 记录存续（④ 逻辑盖⑤）
    io.bytes = '';
    clock.advance(1_000); // 秒针到点：compactionPresented 假 → 停摆
    pump();
    expect(secondsHandleOf(backend)).toBeNull();
    expect(stripAnsi(io.bytes)).not.toContain('正在压缩上下文');
    backend.stop();
  });

  it('切焦离场：秒针停摆（柄空）且不随新焦重摆——其后拨钟零「正在压缩」重绘', () => {
    const { io, backend, clock, pump } = makeRig({ animations: false });
    enterCompacting(backend, 0);
    pump();
    expect(secondsHandleOf(backend)).not.toBeNull();
    backend.onRepaint(S2, [], null); // 切到无记录会话——停后不重摆
    pump();
    expect(secondsHandleOf(backend)).toBeNull();
    io.bytes = '';
    clock.advance(3_000);
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('正在压缩上下文');
    backend.stop();
  });
});

/* ================= 记录建立拍盖④与④复原 ================= */

/**
 * v16 (h) 记录建立拍盖④与④复原——夹具 = 任务行④〔原因 X〕× 驱动不在飞 ×
 * 入态帧：入态帧盖④并携快照（裸形 reason = null 为空值非缺席）；收态复原④
 * （缓动到点 / vetoed / aborted / 挂起超时同支）；agent_start 丢弃快照；
 * 换装承接快照；非聚焦快照丢弃不挂聚焦消费位。
 */
describe('上下文压缩进度呈现律 v16 (h)：记录建立拍盖④与④复原', () => {
  it('【变异锚】入态帧盖④携快照 → ⑤量高2；end{completed}→closing、done→live 完成行、缓动期仍⑤；缓动到点到复原④原因逐字、isBusy 假（变异锚——④在场不入态 / 快照缺席 / 缺④复原支即红）', () => {
    const { io, backend, clock, pump } = makeRig();
    enterErrorVia(backend, '原因X');
    pump();
    expect(taskLineOf(backend).taskState).toBe('error');
    io.bytes = '';
    enterCompacting(backend, 3_000);
    pump();
    // 入态帧盖④：⑤ 量高 2、快照携因
    expect(taskLineOf(backend).taskState).toBe('compacting');
    expect(taskLineOf(backend).measure(COLS)).toBe(2);
    expect(stripAnsi(io.bytes)).toContain('正在压缩上下文');
    expect(recordOf(backend)?.coveredError).toEqual({ reason: '原因X' });
    // end{completed} → closing
    backend.applyCompactionEndMirror(S, 'completed');
    expect(recordOf(backend)?.phase).toBe('closing');
    // done → live 完成行 + easing
    io.bytes = '';
    emit(backend, bar('done', 3_000, { tokensBefore: 205_000, tokensAfter: 81_000 }));
    pump();
    expect(stripAnsi(io.bytes)).toContain('上下文已压缩');
    expect(recordOf(backend)?.phase).toBe('easing');
    expect(taskLineOf(backend).taskState).toBe('compacting'); // 缓动期仍 ⑤
    // 缓动到点 → 复原④（原因逐字）+ isBusy 假
    io.bytes = '';
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(recordOf(backend)).toBeUndefined();
    expect(taskLineOf(backend).taskState).toBe('error');
    expect(taskLineOf(backend).errorReason).toBe('原因X');
    expect(taskLineOf(backend).isBusy).toBe(false);
    expect(stripAnsi(io.bytes)).toContain('✗ 失败 · 原因X');
  });

  it('裸形④（无因）→ 快照为空值非缺席：收态复原裸形 `✗ 失败`（变异锚——空值当缺席即红）', () => {
    const { io, backend, clock, pump } = makeRig();
    enterErrorVia(backend); // 裸形
    pump();
    expect(taskLineOf(backend).errorReason).toBeNull();
    enterCompacting(backend, 4_000);
    expect(recordOf(backend)?.coveredError).toEqual({ reason: null }); // 空值在场
    emit(backend, bar('done', 4_000));
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(taskLineOf(backend).taskState).toBe('error');
    expect(taskLineOf(backend).errorReason).toBeNull(); // 裸形复原
    expect(stripAnsi(io.bytes)).toContain('✗ 失败');
  });

  it('idle / ① 而原因位残留陈值 → 记录无快照、收态按事件账复原①（变异锚——判据取原因位非空即红）', () => {
    const { backend, clock, pump } = makeRig();
    enterErrorVia(backend, '陈因残留');
    emit(backend, { type: 'agent_start' }); // ④ → ①（原因位残留不随离场清）
    pump();
    expect(taskLineOf(backend).taskState).toBe('working');
    expect(taskLineOf(backend).errorReason).toBe('陈因残留'); // 前置：残留值在场
    enterCompacting(backend, 5_000);
    pump();
    expect(recordOf(backend)?.coveredError).toBeNull(); // 无快照（判据 = 态④，非原因位）
    emit(backend, bar('done', 5_000));
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(taskLineOf(backend).taskState).toBe('working'); // 按事件账复原①（在飞）
    backend.stop();
  });

  it('vetoed / aborted 收态与挂起超时同支复原④（挂起超时另出回放形完成行）', () => {
    const { io, backend, clock, pump } = makeRig();
    // vetoed 支
    enterErrorVia(backend, '原因V');
    enterCompacting(backend, 6_000);
    pump();
    backend.applyCompactionEndMirror(S, 'vetoed');
    pump();
    expect(taskLineOf(backend).taskState).toBe('error');
    expect(taskLineOf(backend).errorReason).toBe('原因V');
    expect(recordOf(backend)).toBeUndefined();
    // 挂起超时支：completed 镜像到、done 缺失
    enterErrorVia(backend, '原因S');
    enterCompacting(backend, 7_000);
    pump();
    backend.applyCompactionEndMirror(S, 'completed');
    expect(recordOf(backend)?.phase).toBe('closing');
    io.bytes = '';
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(recordOf(backend)).toBeUndefined();
    expect(taskLineOf(backend).taskState).toBe('error');
    expect(taskLineOf(backend).errorReason).toBe('原因S');
    expect(stripAnsi(io.bytes)).toContain('上下文已压缩'); // 回放形完成行
  });

  it('建立拍后收态前 agent_start〔新 run〕→ 快照丢弃、⑤维持、收态按事件账复原①（变异锚——快照不随新 run 离场即红）', () => {
    const { backend, clock, pump } = makeRig();
    enterErrorVia(backend, '原因X');
    enterCompacting(backend, 8_000);
    pump();
    expect(recordOf(backend)?.coveredError).toEqual({ reason: '原因X' });
    emit(backend, { type: 'agent_start' });
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting'); // ⑤ 维持
    expect(recordOf(backend)?.coveredError).toBeNull(); // 快照丢弃
    emit(backend, bar('done', 8_000));
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(taskLineOf(backend).taskState).toBe('working'); // 按事件账复原①
  });

  it('该 run 先于收态收场（agent_end completed 延后位）→ 收态归闲不复原④', () => {
    const { backend, clock, pump } = makeRig();
    enterErrorVia(backend, '原因X');
    enterCompacting(backend, 9_000);
    pump();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'agent_end', status: 'completed' });
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting');
    emit(backend, bar('done', 9_000));
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(taskLineOf(backend).taskState).toBe('idle'); // 归闲不复原④
  });

  it('非聚焦会话的 agent_start 快照丢弃（不挂聚焦消费位）：切回呈⑤、收态归闲、不复原④（变异锚——丢弃只挂 applyFocusedEvent 即红）', () => {
    const { backend, clock, pump } = makeRig();
    enterErrorVia(backend, '原因X');
    enterCompacting(backend, 10_000);
    pump();
    expect(recordOf(backend)?.coveredError).toEqual({ reason: '原因X' });
    // 切焦 B（s1 记录留存）
    backend.onRepaint(S2, [], null);
    pump();
    // A 的 agent_start（focused=false）：trackProgress 快照丢弃（聚焦位不参账）
    emit(backend, { type: 'agent_start' }, false);
    expect(recordOf(backend)?.coveredError).toBeNull();
    emit(backend, { type: 'agent_end', status: 'completed' }, false);
    // 切回 A：记录在场 → 重建态⑤
    backend.onRepaint(S, [], null);
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting');
    emit(backend, bar('done', 10_000));
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(taskLineOf(backend).taskState).toBe('idle'); // 收态归闲
  });

  it('收尾期切焦往返后收态仍复原④（变异锚——重画连清快照即红）', () => {
    const { backend, clock, pump } = makeRig();
    enterErrorVia(backend, '原因R');
    enterCompacting(backend, 11_000);
    pump();
    backend.applyCompactionEndMirror(S, 'completed');
    expect(recordOf(backend)?.phase).toBe('closing');
    // 收尾期切焦往返
    backend.onRepaint(S2, [], null);
    backend.onRepaint(S, [], null);
    pump();
    expect(recordOf(backend)?.coveredError).toEqual({ reason: '原因R' }); // 快照留存
    expect(taskLineOf(backend).taskState).toBe('compacting'); // 重建态⑤
    emit(backend, bar('done', 11_000));
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(taskLineOf(backend).taskState).toBe('error');
    expect(taskLineOf(backend).errorReason).toBe('原因R');
  });

  it('换装拍快照承接：旧件 easing 携快照 X → 新件入态帧 → 新件快照 = X、收态复原④ X（变异锚——换装丢快照即红）', () => {
    const { io, backend, clock, pump } = makeRig();
    enterErrorVia(backend, '原因X');
    enterCompacting(backend, 12_000);
    pump();
    backend.applyCompactionEndMirror(S, 'completed');
    emit(backend, bar('done', 12_000));
    pump();
    expect(recordOf(backend)?.phase).toBe('easing');
    // 新一件入态帧（异键换装——旧件 easing 作废、快照承接）
    enterCompacting(backend, 13_000);
    pump();
    expect(recordOf(backend)?.startedAt).toBe(13_000);
    expect(recordOf(backend)?.coveredError).toEqual({ reason: '原因X' });
    expect(taskLineOf(backend).taskState).toBe('compacting');
    // 渲染面同锁：量高恒 2、括号耗时与新件在场详情行（不定形阶段词）皆出新件
    expect(taskLineOf(backend).measure(COLS)).toBe(2);
    expect(stripAnsi(io.bytes)).toContain('正在压缩上下文');
    expect(stripAnsi(io.bytes)).toContain('生成摘要');
    backend.applyCompactionEndMirror(S, 'completed');
    emit(backend, bar('done', 13_000));
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(taskLineOf(backend).taskState).toBe('error');
    expect(taskLineOf(backend).errorReason).toBe('原因X');
  });

  it('非聚焦换装同锁：切焦期新件入态帧承接旧件快照，切回收态复原④', () => {
    const { backend, clock, pump } = makeRig();
    enterErrorVia(backend, '原因N');
    enterCompacting(backend, 14_000);
    pump();
    backend.applyCompactionEndMirror(S, 'completed');
    emit(backend, bar('done', 14_000));
    pump();
    backend.onRepaint(S2, [], null); // 切走
    pump();
    emit(backend, bar('planning', 15_000), false); // 非聚焦换装
    expect(recordOf(backend)?.startedAt).toBe(15_000);
    expect(recordOf(backend)?.coveredError).toEqual({ reason: '原因N' });
    expect(taskLineOf(backend).taskState).toBe('idle'); // 非聚焦零写
    backend.onRepaint(S, [], null); // 切回
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting');
    backend.applyCompactionEndMirror(S, 'completed');
    emit(backend, bar('done', 15_000));
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(taskLineOf(backend).taskState).toBe('error');
    expect(taskLineOf(backend).errorReason).toBe('原因N');
  });
});

/* ================= (j) 切焦往返 ================= */

/**
 * v16 (j) 切焦往返——记录按会话分账、切焦不清；聚焦会话按记录重建态⑤（量高 2、
 * 计时自 startedAt 连续、已达比率留存）；命令尾同焦 refresh 三相位同路；他会话
 * 记录随其终帧 / end 镜像清除；非聚焦完成行进待吐账、切回补吐一次。
 */
describe('上下文压缩进度呈现律 v16 (j)：切焦往返', () => {
  it('首 token 前切焦往返：量高仍 2、计时自 startedAt 连续（8s 不变）、不定形零比率；增量帧后已达比率留存', () => {
    const { io, backend, clock, pump } = makeRig();
    clock.t = 8_000; // 时间跳进（重建若以 now 起算即 0s——计时连续性判别面）
    enterCompacting(backend, 0);
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting');
    expect(recordOf(backend)?.determinate).toBe(false);
    io.bytes = '';
    backend.onRepaint(S2, [], null);
    pump();
    backend.onRepaint(S, [], null);
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting');
    expect(taskLineOf(backend).measure(COLS)).toBe(2);
    expect(stripAnsi(io.bytes)).toContain('正在压缩上下文 (8s)'); // 计时连续（非 0s 重置）
    expect(recordOf(backend)?.startedAt).toBe(0); // 身份键与计时起点不改写
    expect(recordOf(backend)?.determinate).toBe(false);
    expect(recordOf(backend)?.reachedRatio).toBe(0);
    // 增量帧（summarizing 携比率）→ 切焦往返后显示比率取已达值
    emit(backend, bar('summarizing', 0, { generatedChars: 5_000, targetChars: 10_000 }));
    pump();
    expect(recordOf(backend)?.determinate).toBe(true);
    expect(recordOf(backend)?.reachedRatio).toBeCloseTo(0.5);
    backend.onRepaint(S2, [], null);
    pump();
    backend.onRepaint(S, [], null);
    pump();
    expect(recordOf(backend)?.reachedRatio).toBeCloseTo(0.5); // 已达比率留存
    expect(taskLineOf(backend).measure(COLS)).toBe(2);
    backend.stop();
  });

  it('命令尾同焦 refresh 三相位同路：active / closing 量高 2 锚点不动；easing 自 doneArrivedAt 续算、到点严格 500ms', () => {
    const { backend, clock, pump } = makeRig();
    enterCompacting(backend, 0);
    pump();
    backend.onRepaint(S, [], null); // active 同焦 refresh
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting');
    expect(taskLineOf(backend).measure(COLS)).toBe(2);
    expect(recordOf(backend)?.phase).toBe('active');
    expect(recordOf(backend)?.startedAt).toBe(0);
    backend.applyCompactionEndMirror(S, 'completed');
    backend.onRepaint(S, [], null); // closing 同焦 refresh
    pump();
    expect(taskLineOf(backend).measure(COLS)).toBe(2);
    expect(recordOf(backend)?.phase).toBe('closing');
    emit(backend, bar('done', 0));
    pump();
    const rec = recordOf(backend)!;
    expect(rec.phase).toBe('easing');
    const deadline = rec.doneArrivedAt! + COMPACTION_SETTLE_MAX_MS;
    backend.onRepaint(S, [], null); // easing 同焦 refresh
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting');
    expect(recordOf(backend)?.doneArrivedAt).toBe(rec.doneArrivedAt); // 锚点不改写
    clock.advance(deadline - clock.t - 1);
    expect(recordOf(backend)).toBeDefined(); // 到点前仍缓动（非即满格归位）
    clock.advance(1);
    pump();
    expect(recordOf(backend)).toBeUndefined();
    expect(taskLineOf(backend).taskState).toBe('idle');
    backend.stop();
  });

  it('他会话记录随其终帧 / end 镜像清除（先正向后负向断言）：非聚焦 done 删记录、完成行入待吐账；end{aborted} 同清', () => {
    const { backend } = makeRig();
    emit(backend, bar('planning', 100), false, S2);
    expect(recordOf(backend, S2)).toBeDefined(); // 正向：非聚焦建档
    emit(backend, bar('done', 100), false, S2);
    expect(recordOf(backend, S2)).toBeUndefined(); // 负向：终帧清记录
    expect(pendingOf(backend, S2)).toHaveLength(1); // 完成行入其待吐账
    emit(backend, bar('planning', 200), false, S2);
    expect(recordOf(backend, S2)).toBeDefined();
    backend.applyCompactionEndMirror(S2, 'aborted');
    expect(recordOf(backend, S2)).toBeUndefined(); // end 镜像清
    backend.stop();
  });

  it('切焦不清记录：closing 期离焦记录留存；done 非聚焦 → 行入待吐账（先断言入账）、当前屏无该行；切回补吐一次后清、无态⑤', () => {
    const { io, backend, pump } = makeRig();
    enterCompacting(backend, 0);
    backend.applyCompactionEndMirror(S, 'completed');
    expect(recordOf(backend)?.phase).toBe('closing');
    backend.onRepaint(S2, [], null);
    pump();
    expect(recordOf(backend)).toBeDefined(); // 切焦不清任何会话记录
    expect(recordOf(backend)?.phase).toBe('closing');
    io.bytes = '';
    emit(backend, bar('done', 0, { tokensBefore: 100_000, tokensAfter: 40_000 }), false, S);
    pump();
    expect(pendingOf(backend, S)).toHaveLength(1); // 先断言入账
    expect(stripAnsi(io.bytes)).not.toContain('上下文已压缩'); // 当前屏（S2）无该行
    expect(recordOf(backend)).toBeUndefined(); // done 非聚焦随终帧删记录
    io.bytes = '';
    backend.onRepaint(S, [], null);
    pump();
    expect((stripAnsi(io.bytes).match(/上下文已压缩/g) ?? []).length).toBe(1); // 切回补吐一次
    expect(pendingOf(backend, S)).toBeUndefined(); // 吐即清
    expect(taskLineOf(backend).taskState).toBe('idle'); // 无记录 → 无态⑤
    expect(taskLineOf(backend).measure(COLS)).toBe(0);
    backend.stop();
  });

  it('done 缺失形：离焦后挂起超时回放行入待吐账（屏无行），切回补吐一次', () => {
    const { io, backend, clock, pump } = makeRig();
    enterCompacting(backend, 0);
    backend.applyCompactionEndMirror(S, 'completed');
    backend.onRepaint(S2, [], null);
    pump();
    io.bytes = '';
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(pendingOf(backend, S)).toHaveLength(1); // 回放行入账同锁
    expect(stripAnsi(io.bytes)).not.toContain('上下文已压缩'); // 非记录会话屏零行
    expect(recordOf(backend)).toBeUndefined();
    io.bytes = '';
    backend.onRepaint(S, [], null);
    pump();
    expect((stripAnsi(io.bytes).match(/上下文已压缩/g) ?? []).length).toBe(1);
    expect(pendingOf(backend, S)).toBeUndefined();
    backend.stop();
  });

  it('收尾期切焦往返（done 时聚焦）：到点前切回重建态⑤、easing 自 doneArrivedAt 续算（到点严格 500ms）', () => {
    const { backend, clock, pump } = makeRig();
    enterCompacting(backend, 0);
    backend.applyCompactionEndMirror(S, 'completed');
    emit(backend, bar('done', 0));
    pump();
    const rec = recordOf(backend)!;
    expect(rec.phase).toBe('easing');
    const deadline = rec.doneArrivedAt! + COMPACTION_SETTLE_MAX_MS;
    clock.advance(200);
    backend.onRepaint(S2, [], null);
    pump();
    backend.onRepaint(S, [], null);
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting'); // 到点前切回重建态⑤
    expect(taskLineOf(backend).measure(COLS)).toBe(2);
    expect(recordOf(backend)?.doneArrivedAt).toBe(rec.doneArrivedAt); // 续算锚点不改写
    clock.advance(deadline - clock.t - 1);
    expect(recordOf(backend)).toBeDefined();
    clock.advance(1);
    pump();
    expect(recordOf(backend)).toBeUndefined();
    expect(taskLineOf(backend).taskState).toBe('idle');
    backend.stop();
  });

  it('同件终态④进场后的压缩帧不改任务行：同键增量帧只写记录；writing 零动作；deferred 收态记录清、④驻留', () => {
    const { backend, pump } = makeRig();
    enterCompacting(backend, 0);
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'agent_end', status: 'failed', errorMessage: '网关超时' });
    emit(backend, { type: 'retry_wait_start', attempt: 3, maxAttempts: 3, nextAt: 9_000 });
    emit(backend, { type: 'retry_wait_end', outcome: 'aborted' });
    pump();
    expect(taskLineOf(backend).taskState).toBe('error');
    emit(backend, bar('summarizing', 0, { generatedChars: 2_000, targetChars: 8_000 }));
    pump();
    expect(taskLineOf(backend).taskState).toBe('error'); // 任务行不动
    expect(taskLineOf(backend).measure(COLS)).toBe(1);
    expect(recordOf(backend)?.reachedRatio).toBeCloseTo(0.25); // 记录照更
    emit(backend, bar('writing', 0));
    pump();
    expect(taskLineOf(backend).taskState).toBe('error');
    expect(recordOf(backend)).toBeDefined();
    emit(backend, bar('deferred', 0));
    pump();
    expect(recordOf(backend)).toBeUndefined(); // 收态记录清
    expect(taskLineOf(backend).taskState).toBe('error'); // ④ 驻留
    expect(taskLineOf(backend).measure(COLS)).toBe(1);
    backend.stop();
  });
});

/* ================= (k) 收态复原 ================= */

/**
 * v16 (k) 收态复原——记录收态后按事件账复原（在飞 → 态① 忙；退避窗 → 态③；
 * 携带④快照 → 复原④；否则归闲）；ctrl+c 判据读记录在场；R80 隐藏位按当前
 * 流式尾重算；记录不在场时 end 镜像不抹④ / 态①。
 */
describe('上下文压缩进度呈现律 v16 (k)：收态复原', () => {
  it('【变异锚】暂存形收态后在飞 run 复原为忙态、isBusy 真；其后空稿 ctrl+c 走 onInterrupt（变异锚——不按事件账复原即红）', () => {
    const { io, backend, pump, calls } = makeRig();
    emit(backend, { type: 'agent_start' });
    enterCompacting(backend, 0);
    pump();
    emit(backend, bar('deferred', 0)); // 暂存形终态
    pump();
    expect(recordOf(backend)).toBeUndefined();
    expect(taskLineOf(backend).taskState).toBe('working'); // 复原为忙态
    expect(taskLineOf(backend).isBusy).toBe(true);
    io.emitInput('\x03'); // 空稿 ctrl+c
    pump();
    expect(calls.interrupted).toEqual([S]); // 打断而非退出
    expect(calls.quit).toBe(0);
    backend.stop();
  });

  it('记录在场期 run 离场延后（仍⑤、isBusy 真）：空稿 ctrl+c 走 onInterrupt；收态按事件账归闲', () => {
    const { io, backend, clock, pump, calls } = makeRig();
    emit(backend, { type: 'agent_start' });
    enterCompacting(backend, 0);
    emit(backend, { type: 'agent_end', status: 'completed' });
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting'); // agent_end 归闲延后
    io.emitInput('\x03');
    pump();
    expect(calls.interrupted).toEqual([S]);
    expect(calls.quit).toBe(0);
    emit(backend, bar('done', 0));
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(taskLineOf(backend).taskState).toBe('idle');
    expect(recordOf(backend)).toBeUndefined();
    backend.stop();
  });

  it('【修前红】④盖⑤期记录在场：空稿 ctrl+c 仍走 onInterrupt（修前红锚 = 判据只读 taskLine.isBusy → requestQuit）', () => {
    const { io, backend, pump, calls } = makeRig();
    enterCompacting(backend, 0);
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'agent_end', status: 'failed', errorMessage: '网关超时' });
    emit(backend, { type: 'retry_wait_start', attempt: 3, maxAttempts: 3, nextAt: 9_000 });
    emit(backend, { type: 'retry_wait_end', outcome: 'aborted' });
    pump();
    expect(taskLineOf(backend).taskState).toBe('error');
    expect(taskLineOf(backend).isBusy).toBe(false); // ④ 非忙态（修前判据唯一输入）
    expect(recordOf(backend)).toBeDefined(); // 记录在场
    io.emitInput('\x03');
    pump();
    expect(calls.interrupted).toEqual([S]);
    expect(calls.quit).toBe(0);
    backend.stop();
  });

  it('【变异锚】复原律重建态①按文本尾重算 R80 隐藏位（2→0）：在飞 + 文本流式尾 → 态① 隐藏、量高 0（变异锚——只 enterWorking 复位即红）', () => {
    const { backend, clock, pump } = makeRig();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot([], ['正文']) });
    enterCompacting(backend, 0);
    pump();
    expect(taskLineOf(backend).measure(COLS)).toBe(2); // ⑤ 量高 2
    emit(backend, bar('done', 0));
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(taskLineOf(backend).taskState).toBe('working');
    expect(taskLineOf(backend).isStreamTailHidden).toBe(true); // 重算隐藏位真
    expect(taskLineOf(backend).measure(COLS)).toBe(0); // 2→0
    backend.stop();
  });

  it('思考尾子例不隐藏（2→1）：文本块在场但末枚 delta 尾类思考 → 复原态① 不隐藏、量高 1（变异锚——只判流式槽开即红）', () => {
    const { backend, clock, pump } = makeRig();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    const interleaved: AssistantMessage = {
      role: 'assistant',
      content: [
        { type: 'text', text: '正文' },
        { type: 'thinking', thinking: '重入思考' },
      ],
      usage,
      stopReason: 'stop',
      timestamp: 1,
    };
    emit(backend, { type: 'message_update', role: 'assistant', partial: interleaved });
    enterCompacting(backend, 0);
    pump();
    expect(taskLineOf(backend).measure(COLS)).toBe(2);
    emit(backend, bar('done', 0));
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(taskLineOf(backend).taskState).toBe('working');
    expect(taskLineOf(backend).isStreamTailHidden).toBe(false); // 思考尾不隐藏
    expect(taskLineOf(backend).measure(COLS)).toBe(1); // 2→1
    backend.stop();
  });

  it('【修前红】记录不在场 × ④在场：end{vetoed|aborted|completed} 任务行不动（修前红锚 = 现码无条件 goIdle 抹④）', () => {
    const { backend, pump } = makeRig();
    enterErrorVia(backend, '原因K');
    pump();
    expect(taskLineOf(backend).taskState).toBe('error');
    for (const outcome of ['vetoed', 'aborted', 'completed'] as const) {
      backend.applyCompactionEndMirror(S, outcome);
      pump();
      expect(taskLineOf(backend).taskState, outcome).toBe('error');
      expect(taskLineOf(backend).measure(COLS), outcome).toBe(1);
      expect(taskLineOf(backend).errorReason, outcome).toBe('原因K');
    }
    backend.stop();
  });

  it('【修前红】记录不在场 × 在飞 run 持有态① × end{completed}：任务行仍态①（修前红锚 = 在飞期抹态①一拍）', () => {
    const { backend, pump } = makeRig();
    emit(backend, { type: 'agent_start' });
    pump();
    expect(taskLineOf(backend).taskState).toBe('working');
    backend.applyCompactionEndMirror(S, 'completed');
    pump();
    expect(taskLineOf(backend).taskState).toBe('working');
    expect(taskLineOf(backend).measure(COLS)).toBe(1);
    backend.stop();
  });

  it('【变异锚】手动路 done → 同焦 refresh 后条形自 doneArrivedAt 续算缓动（非即满格——变异锚）', () => {
    const { backend, clock, pump } = makeRig();
    backend.applyCompactionStartMirror(S, true);
    enterCompacting(backend, 0);
    emit(backend, bar('done', 0, { generatedChars: 9_000, targetChars: 10_000 }));
    pump();
    const rec = recordOf(backend)!;
    expect(rec.phase).toBe('easing');
    const deadline = rec.doneArrivedAt! + COMPACTION_SETTLE_MAX_MS;
    backend.onRepaint(S, [], null); // 命令尾同焦 refresh
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting');
    expect(taskLineOf(backend).measure(COLS)).toBe(2);
    expect(recordOf(backend)?.phase).toBe('easing');
    expect(recordOf(backend)?.doneArrivedAt).toBe(rec.doneArrivedAt);
    clock.advance(deadline - clock.t - 1);
    expect(recordOf(backend)).toBeDefined(); // 到点前仍缓动（非即满格）
    clock.advance(1);
    pump();
    expect(recordOf(backend)).toBeUndefined();
    expect(taskLineOf(backend).taskState).toBe('idle');
    backend.stop();
  });
});

/* ================= (l) 收尾期 ================= */

/**
 * v16 (l) 收尾期——手动路 refresh 量高 2 / 到点归位；动效关 end 先到取 done 数值
 * 零双行；挂起超时回放形 + 迟到 done 零呈现；背靠背压缩按 startedAt 归属；
 * 非记录会话屏不发行；定时器资源卫生（凡删记录位皆结清同键一次性定时器）。
 */
describe('上下文压缩进度呈现律 v16 (l)：收尾期', () => {
  it('【修前红】手动路 done → 同焦 refresh 后量高仍 2、到点归位（修前红锚 = 现码 onRepaint 即 goIdle）', () => {
    const { backend, clock, pump } = makeRig();
    backend.applyCompactionStartMirror(S, true);
    enterCompacting(backend, 0);
    emit(backend, bar('done', 0));
    pump();
    const rec = recordOf(backend)!;
    const deadline = rec.doneArrivedAt! + COMPACTION_SETTLE_MAX_MS;
    backend.onRepaint(S, [], null); // 同焦 channels.refresh
    pump();
    expect(taskLineOf(backend).taskState).toBe('compacting'); // 量高仍 2（非即归闲）
    expect(taskLineOf(backend).measure(COLS)).toBe(2);
    clock.advance(deadline - clock.t - 1);
    expect(taskLineOf(backend).taskState).toBe('compacting');
    clock.advance(1);
    pump();
    expect(taskLineOf(backend).taskState).toBe('idle'); // 到点归位
    expect(recordOf(backend)).toBeUndefined();
    backend.stop();
  });

  it('动效关形：end{completed} 先到、done 仍取到数值（零双行）', () => {
    const { io, backend, pump } = makeRig({ animations: false });
    enterCompacting(backend, 0);
    backend.applyCompactionEndMirror(S, 'completed');
    io.bytes = '';
    emit(backend, bar('done', 0, { tokensBefore: 205_000, tokensAfter: 81_000 }));
    pump();
    const text = stripAnsi(io.bytes);
    expect((text.match(/上下文已压缩/g) ?? []).length).toBe(1); // 零双行
    expect(text).toContain('205K → 81K'); // done 数值在场
    expect(recordOf(backend)).toBeUndefined(); // 动效关即收
    expect(taskLineOf(backend).taskState).toBe('idle');
    backend.stop();
  });

  it('挂起超时出回放形，其后迟到 done 零呈现', () => {
    const { io, backend, clock, pump } = makeRig();
    enterCompacting(backend, 0);
    backend.applyCompactionEndMirror(S, 'completed');
    io.bytes = '';
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(stripAnsi(io.bytes)).toContain('上下文已压缩'); // 回放形
    expect(recordOf(backend)).toBeUndefined();
    io.bytes = '';
    emit(backend, bar('done', 0, { tokensBefore: 1, tokensAfter: 2 }));
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('上下文已压缩'); // 迟到 done 零呈现
    expect(recordOf(backend)).toBeUndefined();
    backend.stop();
  });

  it('收尾期记录按 startedAt 归属：背靠背压缩——旧件 closing 先结清（回放行一次）再换装、新件态⑤照常', () => {
    const { io, backend, clock, pump } = makeRig();
    enterCompacting(backend, 0);
    backend.applyCompactionEndMirror(S, 'completed'); // 旧件 closing（挂起定时器在场）
    expect(timerArmed(backend)).toBe(true);
    io.bytes = '';
    emit(backend, bar('planning', 60_000)); // 新件入态帧（异键换装）
    pump();
    expect((stripAnsi(io.bytes).match(/上下文已压缩/g) ?? []).length).toBe(1); // 旧件回放行
    expect(recordOf(backend)?.startedAt).toBe(60_000);
    expect(recordOf(backend)?.phase).toBe('active');
    expect(taskLineOf(backend).taskState).toBe('compacting'); // 新件态⑤
    expect(timerArmed(backend)).toBe(false); // 旧定时器结清
    io.bytes = '';
    clock.advance(COMPACTION_SETTLE_MAX_MS); // 旧件到点时刻——不得出第二行
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('上下文已压缩');
    expect(recordOf(backend)?.startedAt).toBe(60_000); // 新件不被旧定时器波及
    backend.stop();
  });

  it('旧件 active 期新件入态帧：零完成行零回放行；新件计时与比率锚点自新件起算（变异锚——沿用旧比率即红）', () => {
    const { io, backend, pump } = makeRig();
    enterCompacting(backend, 0);
    emit(backend, bar('summarizing', 0, { generatedChars: 5_000, targetChars: 10_000 }));
    pump();
    expect(recordOf(backend)?.reachedRatio).toBeCloseTo(0.5);
    io.bytes = '';
    emit(backend, bar('planning', 70_000, { generatedChars: 3_000, targetChars: 10_000 }));
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('上下文已压缩'); // 零完成行零回放行
    const rec = recordOf(backend)!;
    expect(rec.startedAt).toBe(70_000); // 计时锚点自新件
    expect(rec.phase).toBe('active');
    expect(rec.determinate).toBe(true);
    expect(rec.reachedRatio).toBeCloseTo(0.3); // 比率锚点自新件（非旧件 0.5 承载）
    backend.stop();
  });

  it('收尾定时器到点不在非记录会话屏上发行：聚焦 S2 时 S 挂起超时 → S 行进待吐账、S2 屏零行', () => {
    const { io, backend, clock, pump } = makeRig();
    enterCompacting(backend, 0);
    backend.applyCompactionEndMirror(S, 'completed');
    backend.onRepaint(S2, [], null);
    pump();
    io.bytes = '';
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('上下文已压缩'); // 屏上零发行
    expect(pendingOf(backend, S)).toHaveLength(1); // 行入非聚焦会话待吐账
    expect(recordOf(backend)).toBeUndefined();
    expect(taskLineOf(backend).taskState).toBe('idle'); // 聚焦会话任务行不变
    backend.stop();
    // 动效关即收变体：done 非聚焦 → finish 即收，聚焦会话任务行不变
    const rig2 = makeRig({ animations: false });
    enterCompacting(rig2.backend, 0);
    rig2.backend.applyCompactionEndMirror(S, 'completed');
    rig2.backend.onRepaint(S2, [], null);
    rig2.pump();
    emit(rig2.backend, bar('done', 0), false, S);
    rig2.pump();
    expect(taskLineOf(rig2.backend).taskState).toBe('idle');
    expect(recordOf(rig2.backend)).toBeUndefined();
    rig2.backend.stop();
  });

  it('【修前红】非聚焦会话回放形完成行入待吐账、切回补吐一次后清（修前红锚 = 镜像桥聚焦限定下不可见）', () => {
    const { io, backend, pump } = makeRig();
    backend.onRepaint(S2, [], null);
    pump();
    backend.applyCompactionEndMirror(S, 'completed'); // 记录缺席 × 非聚焦 → 回放行入账
    expect(pendingOf(backend, S)).toHaveLength(1);
    io.bytes = '';
    backend.onRepaint(S, [], null);
    pump();
    expect((stripAnsi(io.bytes).match(/上下文已压缩/g) ?? []).length).toBe(1);
    expect(pendingOf(backend, S)).toBeUndefined();
    backend.stop();
  });

  it('定时器资源卫生：done 动效开 / deferred / end{failed|vetoed|aborted} / 挂起超时自身——凡删记录位结清同键一次性定时器', () => {
    const { backend, clock, pump } = makeRig();
    // done 动效开：转缓动定时器在场、到点自身结清
    enterCompacting(backend, 0);
    emit(backend, bar('done', 0));
    expect(timerArmed(backend)).toBe(true);
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    expect(timerArmed(backend)).toBe(false);
    // deferred：删记录位零定时器账
    enterCompacting(backend, 1_000);
    emit(backend, bar('deferred', 1_000));
    expect(timerArmed(backend)).toBe(false);
    // end{failed} × closing 定时器在场 → 结清
    enterCompacting(backend, 2_000);
    backend.applyCompactionEndMirror(S, 'completed');
    expect(timerArmed(backend)).toBe(true);
    backend.applyCompactionEndMirror(S, 'failed', '摘要通道抛错');
    expect(timerArmed(backend)).toBe(false);
    // end{vetoed} × closing → 结清
    enterCompacting(backend, 3_000);
    backend.applyCompactionEndMirror(S, 'completed');
    expect(timerArmed(backend)).toBe(true);
    backend.applyCompactionEndMirror(S, 'vetoed');
    expect(timerArmed(backend)).toBe(false);
    // end{aborted} × closing → 结清
    enterCompacting(backend, 4_000);
    backend.applyCompactionEndMirror(S, 'completed');
    expect(timerArmed(backend)).toBe(true);
    backend.applyCompactionEndMirror(S, 'aborted');
    expect(timerArmed(backend)).toBe(false);
    // 挂起超时自身到点：柄先删后火，事后账零
    enterCompacting(backend, 5_000);
    backend.applyCompactionEndMirror(S, 'completed');
    expect(timerArmed(backend)).toBe(true);
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    expect(timerArmed(backend)).toBe(false);
    pump();
    backend.stop();
  });

  it('定时器资源卫生续：done 动效关即收零账；done 非聚焦随终帧撤 closing 定时器', () => {
    const off = makeRig({ animations: false });
    enterCompacting(off.backend, 0);
    off.backend.applyCompactionEndMirror(S, 'completed');
    expect(timerArmed(off.backend)).toBe(true);
    emit(off.backend, bar('done', 0));
    expect(timerArmed(off.backend)).toBe(false);
    expect(recordOf(off.backend)).toBeUndefined();
    off.backend.stop();
    const away = makeRig();
    enterCompacting(away.backend, 0);
    away.backend.applyCompactionEndMirror(S, 'completed');
    expect(timerArmed(away.backend)).toBe(true);
    away.backend.onRepaint(S2, [], null);
    away.pump();
    emit(away.backend, bar('done', 0), false, S);
    expect(timerArmed(away.backend)).toBe(false);
    expect(recordOf(away.backend)).toBeUndefined();
    away.backend.stop();
  });

  it('换装结清两支：旧件 closing 定时器结清、到点零迟到行；旧件 easing 缓动定时器结清（变异锚——任一漏撤即红）', () => {
    const { io, backend, clock, pump } = makeRig();
    enterCompacting(backend, 0);
    backend.applyCompactionEndMirror(S, 'completed');
    expect(timerArmed(backend)).toBe(true);
    emit(backend, bar('planning', 80_000)); // 旧 closing → 换装
    pump();
    expect(timerArmed(backend)).toBe(false);
    expect(recordOf(backend)?.startedAt).toBe(80_000);
    io.bytes = '';
    clock.advance(COMPACTION_SETTLE_MAX_MS); // 旧件到点时刻——换装后不得再发行
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('上下文已压缩');
    expect(recordOf(backend)?.startedAt).toBe(80_000);
    // easing 支
    emit(backend, bar('done', 80_000));
    pump();
    expect(timerArmed(backend)).toBe(true);
    io.bytes = '';
    emit(backend, bar('planning', 90_000)); // 旧 easing → 换装
    pump();
    expect(timerArmed(backend)).toBe(false);
    expect(recordOf(backend)?.startedAt).toBe(90_000);
    expect(recordOf(backend)?.phase).toBe('active');
    io.bytes = '';
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('上下文已压缩');
    expect(recordOf(backend)?.startedAt).toBe(90_000);
    backend.stop();
  });
});

/* ================= (f) 手动旗 ================= */

/**
 * v16 (f) 手动旗——暂存位整值覆写（start 镜像）；closing 转相位拍采样一次入
 * 收尾旗快照；done 落 active（end 镜像缺失）读暂存位现值；换装结清与挂起超时
 * 读本压缩快照。
 */
describe('上下文压缩进度呈现律 v16 (f)：手动旗', () => {
  it('【变异锚】手动压缩收尾后紧接自动压缩：自动 live 完成行照出（变异锚——手动旗不复位即被陈旗吞掉）', () => {
    const { io, backend, clock, pump } = makeRig();
    backend.applyCompactionStartMirror(S, true);
    enterCompacting(backend, 0);
    backend.applyCompactionEndMirror(S, 'completed');
    io.bytes = '';
    emit(backend, bar('done', 0));
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('上下文已压缩'); // 手动路零完成行
    // 紧接自动压缩：start 镜像 manual=false 整值覆写暂存位
    backend.applyCompactionStartMirror(S, false);
    enterCompacting(backend, 100_000);
    backend.applyCompactionEndMirror(S, 'completed');
    io.bytes = '';
    emit(backend, bar('done', 100_000, { tokensBefore: 205_000, tokensAfter: 81_000 }));
    pump();
    expect(stripAnsi(io.bytes)).toContain('上下文已压缩'); // 自动 live 行照出
    expect(stripAnsi(io.bytes)).toContain('205K → 81K');
    backend.stop();
  });

  it('【变异锚】挂起窗内暂存位被同会话他件 start 覆写：挂起超时仍不出手动件回放行（去掉转 closing 时采样即红）', () => {
    const { io, backend, clock, pump } = makeRig();
    backend.applyCompactionStartMirror(S, true);
    enterCompacting(backend, 0);
    backend.applyCompactionEndMirror(S, 'completed'); // 采样 closingManual = true
    backend.applyCompactionStartMirror(S, false); // 暂存位被覆写
    io.bytes = '';
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('上下文已压缩'); // 快照真 → 不出回放行
    expect(recordOf(backend)).toBeUndefined();
    backend.stop();
  });

  it('换装结清读本压缩手动旗：旧件 closing 手动 → 换装零回放行', () => {
    const { io, backend, pump } = makeRig();
    backend.applyCompactionStartMirror(S, true);
    enterCompacting(backend, 0);
    backend.applyCompactionEndMirror(S, 'completed');
    io.bytes = '';
    emit(backend, bar('planning', 200_000)); // 换装
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('上下文已压缩'); // 旧件手动 → 零行
    expect(recordOf(backend)?.startedAt).toBe(200_000);
    backend.stop();
  });

  it('【变异锚】done 落在 active（end 镜像缺失——直接注入）：手动判据读暂存位现值 → 零完成行（一律读快照即红）', () => {
    const { io, backend, clock, pump } = makeRig();
    backend.applyCompactionStartMirror(S, true);
    enterCompacting(backend, 0);
    io.bytes = '';
    emit(backend, bar('done', 0)); // 无 end 镜像——record.phase 仍 active
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('上下文已压缩'); // 读暂存位现值 true → 不出行
    expect(recordOf(backend)?.phase).toBe('easing');
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    expect(recordOf(backend)).toBeUndefined();
    backend.stop();
  });
});

describe('流式节拍律批②（07 篇 L272 ② & L220 ④）：R80 单调锁压缩复原统一判据与短收尾并发压缩不死锁', () => {
  it('【修前红】有锁分支（2→0）：压缩在场期正文落屏置 R80 单调锁 → 交错重入思考 → 压缩收态复原为隐藏', () => {
    const { backend, clock, pump } = makeRig();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    enterCompacting(backend, 0);
    // 压缩守恒闸在场期：先落正文（置位 slotStreamTailHiddenLocked），再交错重入思考（lastTailKind = 'thinking'）
    emit(backend, {
      type: 'message_update',
      role: 'assistant',
      partial: { role: 'assistant', content: [{ type: 'text', text: '正文' }], timestamp: 1 } as never,
    });
    pump();
    emit(backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [
          { type: 'text', text: '正文' },
          { type: 'thinking', thinking: '交错思考' },
        ],
        timestamp: 2,
      } as never,
    });
    pump();
    // 压缩收态：统一判据（槽开 ∧ 文本有行 ∧ (单调锁 ∨ 尾非思考)）→ 有锁为真 → 复原隐藏（2→0）
    emit(backend, bar('done', 0));
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    const taskLine = (
      backend as unknown as { taskLine: { readonly isStreamTailHidden: boolean; measure(w: number): number } }
    ).taskLine;
    expect(taskLine.isStreamTailHidden).toBe(true);
    expect(taskLine.measure(80)).toBe(0);
    backend.stop();
  });

  it('无锁分支（2→1，维持 ⑩(k) 思考尾子例）：onRepaint 重置单调锁后 R134 首条整包 [text, thinking] 压缩收态不隐藏', () => {
    const { backend, clock, pump } = makeRig();
    emit(backend, { type: 'agent_start' });
    backend.onRepaint(S, [], null); // 复位单调锁 + 无槽
    enterCompacting(backend, 0);
    // R134 首条整包同时含 text 与后继 thinking（未先落纯正文尾 → 无单调锁且 tailKind === 'thinking'）
    emit(backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [
          { type: 'text', text: '已有正文' },
          { type: 'thinking', thinking: '尾部思考' },
        ],
        timestamp: 2,
      } as never,
    });
    pump();
    emit(backend, bar('done', 0));
    clock.advance(COMPACTION_SETTLE_MAX_MS);
    pump();
    const taskLine = (
      backend as unknown as { taskLine: { readonly isStreamTailHidden: boolean; measure(w: number): number } }
    ).taskLine;
    expect(taskLine.isStreamTailHidden).toBe(false);
    expect(taskLine.measure(80)).toBe(1);
    backend.stop();
  });

  it('【修前红】短收尾窗内并发压缩收态置闲不死锁：tick() 门控解耦照常排空并落位 ✓ 用量', () => {
    const { io, backend, clock, pump } = makeRig();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    const ten = Array.from({ length: 10 }, (_, i) => `压行${i + 1}\n`).join('');
    const finalMsg = {
      role: 'assistant',
      content: [{ type: 'text', text: ten }],
      usage: {
        input: 5,
        output: 15,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 20,
        cost: { input: 0, output: 0, total: 0 },
      },
      stopReason: 'stop',
      timestamp: 2,
    } as never;
    emit(backend, { type: 'message_update', role: 'assistant', partial: finalMsg });
    enterCompacting(backend, 0);
    emit(backend, { type: 'message_end', message: finalMsg });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 300 });
    // 并发压缩在短收尾窗内收态：inFlight 已归 0 → settleCompactionPresentation 将 taskLine 置闲（isBusy === false）
    emit(backend, bar('done', 0));
    clock.advance(10);
    pump();
    // 推进时钟：tick() 因门控解耦仍继续排空短收尾直至终拍完成，绝不挂死
    clock.advance(COMPACTION_SETTLE_MAX_MS + 300);
    pump();
    const all = stripAnsi(io.bytes);
    expect(all).toContain('压行10');
    expect(all).toContain('✓ 用量');
    const taskLine = (backend as unknown as { taskLine: { readonly taskState: string } }).taskLine;
    expect(taskLine.taskState).toBe('idle');
    backend.stop();
  });
});
