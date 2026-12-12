/**
 * host — 上下文压缩进度呈现律 v16 ⑩(h)「救援形真驱动例」（07 篇 L271 批注——界面侧
 * 落码批；场景矩阵的单测锚在 compaction-progress-scenarios.test.ts 已有结构性锁，
 * 本例补「真链路」：真 SessionLog + 真 ConversationDriver + 真压缩服务 + 真 TuiBackend）。
 *
 * 归集律（逐字对齐规范 ⑩(h)）：
 * - 组链序：阈值压缩摘要期挂起 → 起 run → run 溢出〔救援件入串行链〕→ 前件摘要通道
 *   抛错〔`start` + `end{failed}` 同 tick〕→ 救援件入态；救援件全程任务行呈⑤、量高
 *   恒 2（守栏——现码同呈静态⑤）。
 * - `end{completed}` → 记录转 `closing`、`done` → live 完成行照出；其后
 *   `retry_wait_end{resumed}` 不抹⑤（修前红锚 = 现码 `end` 镜像即收、该位随即进态①）。
 * - `agent_start` → ④ 快照丢弃、⑤维持〔`easing` 自 `doneArrivedAt` 续算〕；缓动到点按
 *   事件账复原为态①、不复原④。
 * - **强制兑现变体**（同夹具、只改一处——前件摘要通道正常返回：前件暂存〔记录随暂存
 *   删除〕→ 救援件排队体头强制兑现）：兑现的 `end{completed}` 镜像到达拍记录不在场而
 *   run 在飞 → 回放形完成行照出、任务行不动（修前红锚 = 现码同位 `goIdle()` 抹在飞 run
 *   的任务行态一拍）。
 *
 * 装配纪律：只在临时目录跑（mkdtemp + 卸载即清）；durable 压缩事件经 Persistence
 * `onDurableEvent` 的 mirror 桥入 backend（与生产 tui-entry.ts 同形——只搬判据、不搬
 * 新语义）；live 事件与进度帧经 ChannelsService 扇出到同一 backend（真驱动真通道）。
 * 帧与收尾定时器用手动钟确定性驱动；真驱动自身的异步（microtask / 摘要请求）经有界
 * `until` 轮询。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';
import type { AgentEvent, SessionEvent } from '../contracts/index.js';
import { MemoryTerminalIO } from '../channels/engine/index.js';
import { TuiBackend } from '../channels/tui/backend/tui-backend.js';
import { COMPACTION_SETTLE_MAX_MS } from '../channels/tui/status/compaction-progress.js';
import { fauxProvider } from '../llm/index.js';
import { createConversationStack, type ConversationStack, type StartupSession } from './conversation-stack.js';
import { createHostRuntime } from './runtime.js';

/** faux 面 assistant 消息（pi-ai 形状——faux 自算 usage 覆写） */
function fauxMessage(partial: {
  stopReason: 'stop' | 'error' | 'length';
  text?: string;
  errorMessage?: string;
}): PiAssistantMessage {
  const content =
    partial.text !== undefined
      ? [{ type: 'text', text: partial.text }]
      : partial.stopReason === 'stop'
        ? [{ type: 'text', text: 'ok' }]
        : [];
  return {
    role: 'assistant',
    content,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
    stopReason: partial.stopReason,
    ...(partial.errorMessage !== undefined ? { errorMessage: partial.errorMessage } : {}),
    timestamp: 1,
  } as unknown as PiAssistantMessage;
}

/** 手动时钟（帧合并 / 收尾定时器确定性驱动——场景矩阵同形） */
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

/** 有界轮询（真驱动异步——5s 上限，失败即抛不悬挂） */
async function until(predicate: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`等待超时：${label}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** ANSI 剥除（帧文断言） */
const stripAnsi = (out: string): string => out.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');

/** 任务行结构化穿透（态 / 量高 / 原因位） */
interface TaskLineLike {
  readonly taskState: string;
  measure(width: number): number;
  readonly errorReason: string | null;
}
const taskLineOf = (backend: TuiBackend): TaskLineLike => (backend as unknown as { taskLine: TaskLineLike }).taskLine;

/** 压缩记录视图（白盒断言面——与场景矩阵同形） */
interface RecordLike {
  startedAt: number;
  phase: 'active' | 'closing' | 'easing';
  coveredError: { readonly reason: string | null } | null;
}
const recordOf = (backend: TuiBackend, sessionId: string): RecordLike | undefined =>
  (backend as unknown as { compactionRecords: Map<string, RecordLike> }).compactionRecords.get(sessionId);

/** rig 收口（临时目录 / 运行时）；每个用例独立清 */
const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const clean of cleanups.splice(0).reverse()) await clean();
});

/** 真链路 rig：真驱动 + 真压缩服务 + 真 TuiBackend，全事件经真通道 */
interface Rig {
  faux: ReturnType<typeof fauxProvider>;
  stack: ConversationStack;
  session: StartupSession;
  backend: TuiBackend;
  clock: ManualClock;
  io: MemoryTerminalIO;
  /** 聚焦会话日志（durable 事件账——判据读面） */
  log: StartupSession['driver']['session'];
  /** 泵一帧（advance 1ms——帧随窗落地） */
  pump: () => void;
  /** 活体腿事件账（probe 后端按扇出序收——retry_wait_end 等活体事件不落 durable 账） */
  live: AgentEvent[];
  /** `retry_wait_end{resumed}` 到达拍的任务行快照（probe 后于 TUI 后端注册——采样即证该位不抹⑤） */
  resumedSnapshots: { state: string; measure: number }[];
  /** `compaction/end` 镜像处理前后拍的任务行快照（同步桥内采样——「任务行不动」的瞬态锁） */
  endMirrorSnapshots: { outcome: string; beforeState: string; afterState: string; hasRecordAfter: boolean }[];
}

/**
 * 组真链路：faux 提供商 + 临时目录运行时（durable mirror 桥）+ 默认压缩服务 + backend。
 * @param window faux 模型上下文窗（缺省 128K）
 */
function makeRig(window = 128_000): Rig {
  const clock = new ManualClock();
  const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1', contextWindow: window }] });
  const dir = mkdtempSync(join(tmpdir(), 'berry-rescue-'));
  // backend 晚绑：durable mirror 桥在 session 打开前就绪（生产 tui-entry 同形——判据搬运）
  let backendRef: TuiBackend | undefined;
  const endMirrorSnapshots: { outcome: string; beforeState: string; afterState: string; hasRecordAfter: boolean }[] =
    [];
  const onDurableEvent = ({ sessionId, event }: { sessionId: string; event: SessionEvent }): void => {
    if (event.type === 'compaction/start') {
      const reason = (event.data as { reason?: unknown } | undefined)?.reason;
      backendRef?.applyCompactionStartMirror(sessionId, reason === 'manual');
    } else if (event.type === 'compaction/end') {
      const data = (event.data ?? {}) as { reason?: unknown; error?: unknown };
      const reason = data.reason;
      let outcome: 'completed' | 'failed' | 'aborted' | 'vetoed' = 'vetoed';
      if (reason === 'completed' || reason === 'failed' || reason === 'aborted') outcome = reason;
      const beforeState = backendRef === undefined ? '' : taskLineOf(backendRef).taskState;
      backendRef?.applyCompactionEndMirror(sessionId, outcome, typeof data.error === 'string' ? data.error : undefined);
      if (backendRef !== undefined) {
        endMirrorSnapshots.push({
          outcome,
          beforeState,
          afterState: taskLineOf(backendRef).taskState,
          hasRecordAfter: recordOf(backendRef, sessionId) !== undefined,
        });
      }
    }
  };
  const rt = createHostRuntime({ memory: true, dataDir: dir, persistence: { onDurableEvent } });
  const stack = createConversationStack({ runtime: rt, providers: [faux.provider], model: 'faux-stack/m1', env: {} });
  const session = stack.openStartupSession();
  const io = new MemoryTerminalIO(80, 12);
  const backend = new TuiBackend(io, {
    externalEditor: async () => ({ status: 'missing-editor' as const }),
    schedule: clock.schedule,
    cancelSchedule: clock.cancel,
    now: clock.now,
    fpsCap: 1e6,
    sessionId: session.sessionId,
    onSubmit: () => undefined,
    onInterrupt: () => undefined,
    onQuit: () => undefined,
  });
  backendRef = backend;
  stack.channels.addBackend(backend);
  // 活体腿探针后端（后于 TUI 后端注册——扇出序保证采样时 TUI 已处理同一信封；
  // `retry_wait_end` 只在活体腿、不落 durable 账，本测试的「resumed 不抹⑤」以此取证）
  const live: AgentEvent[] = [];
  const resumedSnapshots: { state: string; measure: number }[] = [];
  stack.channels.addBackend({
    id: 'probe',
    capabilities: {
      notify: false,
      confirm: false,
      select: false,
      input: false,
      approval: false,
      setStatus: false,
      setWidget: false,
    },
    hasAudience: () => true,
    notify: () => undefined,
    onEnvelope: (env) => {
      if (env.sessionId !== session.sessionId) return;
      live.push(env.event);
      if (env.event.type === 'retry_wait_end' && env.event.outcome === 'resumed') {
        const line = taskLineOf(backend);
        resumedSnapshots.push({ state: line.taskState, measure: line.measure(80) });
      }
    },
  });
  backend.start();
  io.bytes = ''; // start 编舞字节不入断言
  cleanups.push(async () => {
    await rt.shutdown();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    faux,
    stack,
    session,
    backend,
    clock,
    io,
    log: session.driver.session,
    pump: () => clock.advance(1),
    live,
    resumedSnapshots,
    endMirrorSnapshots,
  };
}

/** 预热 n 轮（每轮一 stop 终值——铺满可压缩区间） */
async function warmup(rig: Rig, rounds = 3): Promise<void> {
  const { faux, stack, session } = rig;
  for (let i = 1; i <= rounds; i++) {
    faux.setResponses([() => fauxMessage({ stopReason: 'stop' })]);
    expect(await stack.submitText(session.sessionId, `预热第${i}轮`)).toMatchObject({ status: 'completed' });
  }
}

/** 合规测试摘要文本（通过 ②1 摘要质量闸：五段标题 + ≥500 字符） */
const VALID_SUMMARY_TEXT = [
  '1. 任务概述：救援摘要——整理当前会话的任务背景、核心目标与上下文边界，供续入轮次无缝承接。',
  '2. 关键决策：维持前件失败后由溢出救援件接管态⑤的进度呈现律，确保完成行与任务行状态准确一致。',
  '3. 未竟事项：继续验证救援完成后 resumed 不抹态⑤、续入 agent_start 丢弃错误快照及缓动复原。',
  '4. 工具与文件痕迹：已检查会话日志、驱动溢出腿编排、压缩服务五步落账与 TUI 后端进度状态机。',
  '5. 下一步建议：放行续入终值完成回归断言，确认事件账与界面渲染完全符合既定规范与工程纪律。',
  '附注：本测试摘要正文严格遵循五段结构与最小长度下限要求，逐字保留关键上下文要点、路径标识与验证目标，避免冗余复述历史原文，确保连续压缩后语义连贯且满足质量闸校验。补充核对记录：所有接口契约、事件落账顺序、遮蔽区间边界与回归验证目标均已同步确认，后续执行可直接基于本摘要承接推进。附加核查清单：上下文触发双条件公式组、输出预留扣减、窗口护栏、摘要四拒质量闸（空拒与截断拒与过短拒与模板拒）、连续失败指数冷却与强制截断最旧轮次降级路均按既定规范保持完整一致性，确保本测试夹具正文稳健满足五段结构与最小字符下限要求且远低于两倍预算上限。',
].join('\n');

/** 阈值压缩配置（恒触发——②1 批需同时放宽 triggerFloorRatio 下限）——预热后设定，触发轮才压 */
const TRIGGER_THRESHOLD = {
  thresholdRatio: 0.000001,
  triggerFloorRatio: 0.000001,
  cooldownMs: 60_000,
  tailKeep: 2,
};
/** 预热期阈值配置（恒不触发） */
const NO_THRESHOLD = { thresholdRatio: 2, cooldownMs: 0, tailKeep: 2 };

/** 槽位绑定句柄类型便捷读面 */
type Face = ReturnType<ConversationStack['compactionSlots']['bindForPlugin']>;
/** 建压缩槽位面（真服务——不注册 summarizer，摘要走宿主 LLM 通道即 faux） */
function bindFace(rig: Rig, pluginId: string): Face {
  return rig.stack.compactionSlots.bindForPlugin({ pluginId, inLoadWindow: () => true });
}

/** 溢出终值（显式报错文案——pi-ai OVERFLOW_PATTERNS 命中，携窗与否恒判 overflow） */
const OVERFLOW_MESSAGE = 'prompt is too long: 213462 tokens > 200000 maximum';

describe('v16 ⑩(h) 救援形真驱动例（真 SessionLog + 真驱动 + 真压缩服务 + 真 TuiBackend）', () => {
  it('主形：前件摘要抛错（start+end{failed} 同 tick）→ 救援件入态⑤量高2 → end{completed}→closing/done 完成行照出、resumed 不抹⑤ → agent_start 丢④快照、缓动到点复原①不复原④', async () => {
    const rig = makeRig();
    const { faux, stack, session, backend, clock, io, log, live, resumedSnapshots } = rig;
    const sid = session.sessionId;
    const face = bindFace(rig, 'sum-main');
    face.setConfig(NO_THRESHOLD);
    await warmup(rig);
    await stack.channels.focus(sid);

    // 1) 前件（阈值压缩）摘要期挂起：摘要通道 = 宿主 LLM（faux），闸门 promise 永挂
    let rejectC1!: (err: Error) => void;
    let c1Entered = false;
    const c1Gate = new Promise<PiAssistantMessage>((_, reject) => {
      rejectC1 = reject;
    });
    const hungC1 = () => {
      c1Entered = true;
      return c1Gate;
    };
    face.setConfig(TRIGGER_THRESHOLD);
    faux.setResponses([() => fauxMessage({ stopReason: 'stop' }), hungC1]);
    expect(await stack.submitText(sid, '触发轮')).toMatchObject({ status: 'completed' });
    await until(() => c1Entered, 'C1 阈值摘要进入');
    await until(() => recordOf(backend, sid) !== undefined, 'C1 记录建立');
    pumpFrame(rig);
    const c1StartedAt = recordOf(backend, sid)!.startedAt;
    expect(taskLineOf(backend).taskState).toBe('compacting');
    expect(taskLineOf(backend).measure(80)).toBe(2);

    // 2) 起 run → 溢出〔救援件入串行链〕：首请求溢出错误 → 判 overflow → 遮蔽载体 → compactForOverflow 排队于 C1 之后
    let releaseC2!: () => void;
    let c2Entered = false;
    const c2Gate = new Promise<PiAssistantMessage>((resolve) => {
      releaseC2 = () => resolve(fauxMessage({ stopReason: 'stop', text: VALID_SUMMARY_TEXT }));
    });
    const gatedC2 = () => {
      c2Entered = true;
      return c2Gate;
    };
    let releaseFinal!: () => void;
    const finalGate = new Promise<PiAssistantMessage>((resolve) => {
      releaseFinal = () => resolve(fauxMessage({ stopReason: 'stop', text: '续入完成' }));
    });
    const gatedFinal = () => finalGate;
    faux.setResponses([
      () => fauxMessage({ stopReason: 'error', errorMessage: OVERFLOW_MESSAGE }),
      gatedC2,
      gatedFinal,
    ]);
    const pending = stack.submitText(sid, '救援轮');
    await until(() => log.events().some((event) => event.type === 'llm/retry'), '溢出腿遮蔽载体落账');

    // 3) 前件摘要通道抛错〔start + end{failed} 同 tick〕——闭段两件紧邻落账
    rejectC1(new Error('摘要通道炸裂'));
    await until(
      () =>
        log
          .events()
          .some((event) => event.type === 'compaction/end' && (event.data as { reason?: string }).reason === 'failed'),
      'C1 失败闭段落账',
    );
    const c1FailedEndIdx = log
      .events()
      .findIndex((event) => event.type === 'compaction/end' && (event.data as { reason?: string }).reason === 'failed');
    const c1Block = log.events();
    expect(c1Block[c1FailedEndIdx - 1]!.type).toBe('compaction/start');
    expect((c1Block[c1FailedEndIdx - 1]!.data as { reason?: string }).reason).toBe('threshold');

    // 4) 救援件入态：C2 规划帧 → 新记录（覆盖错误快照来自④——修前红锚：入态盖④加
    //    「驱动不在飞」前提即红）→ ⑤ 量高 2
    await until(() => c2Entered, 'C2 溢出摘要进入（闸内保持 summarizing）');
    await until(
      () => recordOf(backend, sid) !== undefined && recordOf(backend, sid)!.startedAt !== c1StartedAt,
      'C2 记录建立（新身份键）',
    );
    pumpFrame(rig);
    const c2Record = recordOf(backend, sid)!;
    expect(taskLineOf(backend).taskState).toBe('compacting');
    expect(taskLineOf(backend).measure(80)).toBe(2);
    expect(c2Record.coveredError).not.toBeNull();
    expect(c2Record.coveredError!.reason ?? '').toContain('摘要通道炸裂');

    // 5) 兑现：写四件 end{completed} → 记录转 closing、done 渐动、live 完成行照出
    releaseC2();
    await until(
      () =>
        log
          .events()
          .some(
            (event) => event.type === 'compaction/end' && (event.data as { reason?: string }).reason === 'completed',
          ),
      'C2 兑现完成落账',
    );
    // resumed 收口不抹⑤（修前红锚：现码 end 镜像即收、该位随即进态①）——
    // retry_wait_end 是活体腿事件（durable 账零落账），以 probe 后端取证：
    // 到达拍（TUI 后端已按扇出序处理同一信封）任务行仍呈⑤、量高 2
    await until(() => resumedSnapshots.length > 0, 'resume 收口信号（活体腿）');
    pumpFrame(rig);
    expect(taskLineOf(backend).taskState).toBe('compacting');
    expect(resumedSnapshots.at(-1)).toEqual({ state: 'compacting', measure: 2 });
    // 活体序：recovered 的 resumed 先于续入 agent_start（driver 溢出腿编排位——非新语义）
    const resumedIdx = live.findIndex(
      (event) => event.type === 'retry_wait_end' && (event as { outcome?: string }).outcome === 'resumed',
    );
    const resumedAgentStartIdx = live.findIndex((event, index) => index > resumedIdx && event.type === 'agent_start');
    expect(resumedIdx).toBeGreaterThan(-1);
    expect(resumedAgentStartIdx).toBeGreaterThan(resumedIdx);

    // 6) agent_start（续入）→ ④ 快照丢弃、⑤维持〔easing 自 doneArrivedAt 续算〕
    await until(() => {
      const record = recordOf(backend, sid);
      return record !== undefined && record.coveredError === null && record.phase !== 'active';
    }, 'done 渐动 + 续入 agent_start 丢④快照');
    pumpFrame(rig);
    expect(taskLineOf(backend).taskState).toBe('compacting');
    expect(taskLineOf(backend).measure(80)).toBe(2);
    expect(recordOf(backend, sid)!.coveredError).toBeNull();
    expect(stripAnsi(io.bytes)).toContain('上下文已压缩');

    // 7) 缓动到点（收尾定时器）→ 按事件账复原为态①、不复原④
    clock.advance(COMPACTION_SETTLE_MAX_MS + 50);
    pumpFrame(rig);
    expect(recordOf(backend, sid)).toBeUndefined();
    expect(taskLineOf(backend).taskState).toBe('working');

    // 收尾：放行续入终值 → 真 run 收场（资源卫生 + pending 兑现）
    releaseFinal();
    expect(await pending).toMatchObject({ status: 'completed' });
    // durable 面：恰一次 failed（前件）/ 一次 completed（救援件）
    const ends = log
      .events()
      .filter((event) => event.type === 'compaction/end')
      .map((event) => (event.data as { reason?: string }).reason);
    expect(ends).toEqual(['failed', 'completed']);
  }, 20_000);

  it('强制兑现变体：前件摘要正常返回 → 前件暂存（记录随暂存删除）→ 救援件排队体头强制兑现：end{completed} 镜像拍记录不在场而 run 在飞 → 回放形完成行照出、任务行不动（修前红锚 = goIdle 抹在飞 run 任务行一拍）', async () => {
    const rig = makeRig();
    const { faux, stack, session, backend, io, log, endMirrorSnapshots } = rig;
    const sid = session.sessionId;
    const face = bindFace(rig, 'sum-forced');
    face.setConfig(NO_THRESHOLD);
    await warmup(rig);
    await stack.channels.focus(sid);

    // 1) 前件（阈值压缩）摘要期挂起；摘要正常返回（只保留闸门以控时）
    let releaseC1!: () => void;
    let c1Entered = false;
    const c1Gate = new Promise<PiAssistantMessage>((resolve) => {
      releaseC1 = () => resolve(fauxMessage({ stopReason: 'stop', text: VALID_SUMMARY_TEXT }));
    });
    const gatedC1 = () => {
      c1Entered = true;
      return c1Gate;
    };
    face.setConfig(TRIGGER_THRESHOLD);
    faux.setResponses([() => fauxMessage({ stopReason: 'stop' }), gatedC1]);
    expect(await stack.submitText(sid, '触发轮')).toMatchObject({ status: 'completed' });
    await until(() => c1Entered, 'C1 阈值摘要进入');
    await until(() => recordOf(backend, sid) !== undefined, 'C1 记录建立');
    pumpFrame(rig);
    expect(taskLineOf(backend).taskState).toBe('compacting');

    // 2) 起 run → 溢出〔救援件入串行链〕；续入请求另置闸门——把 run 按在飞态，
    //    以便在「兑现镜像到达拍」稳定观察任务行（瞬态在微任务burst内不可轮询捕获）
    let releaseFinal!: () => void;
    let finalGateEntered = false;
    const finalGate = new Promise<PiAssistantMessage>((resolve) => {
      releaseFinal = () => resolve(fauxMessage({ stopReason: 'stop', text: '续入完成' }));
    });
    const gatedFinal = () => {
      finalGateEntered = true;
      return finalGate;
    };
    faux.setResponses([() => fauxMessage({ stopReason: 'error', errorMessage: OVERFLOW_MESSAGE }), gatedFinal]);
    const pending = stack.submitText(sid, '救援轮');
    await until(() => log.events().some((event) => event.type === 'llm/retry'), '溢出腿遮蔽载体落账');

    // 3) 前件摘要正常返回：run 在飞（救援件在溢出腿等待）→ 暂存 + deferred → 记录随暂存删除
    releaseC1();
    await until(() => recordOf(backend, sid) === undefined, 'C1 暂存：记录随 deferred 删除');

    // 4) 救援件排队体头强制兑现：写四件 end{completed} —— 镜像到达拍记录不在场而 run 在飞
    //    （续入 agent_start 已发生、续入请求按在闸内 → 驱动 running 恒真）
    await until(() => finalGateEntered, '强制兑现完成 + 续入 agent_start 起跑（闸内保持在飞）');
    pumpFrame(rig);
    expect(recordOf(backend, sid)).toBeUndefined();
    // 修前红锚：现码同位 goIdle() 会把在飞 run 的任务行抹成 idle 一拍——修正后任务行不动。
    // 瞬态锁（同步桥内采样）：兑现镜像处理前后态一致（goIdle 变异会在此分叉）
    const fulfilled = endMirrorSnapshots.find((snapshot) => snapshot.outcome === 'completed');
    expect(fulfilled).toBeDefined();
    expect(fulfilled!.hasRecordAfter).toBe(false);
    expect(fulfilled!.afterState).toBe(fulfilled!.beforeState);
    expect(taskLineOf(backend).taskState).toBe('working');
    // 回放形完成行照出（记录不在场形）
    expect(stripAnsi(io.bytes)).toContain('上下文已压缩');

    // 5) 续入 run 完成收场
    releaseFinal();
    expect(await pending).toMatchObject({ status: 'completed' });
    // durable 面：前件暂存终帧零 durable 事件，恰一次 completed（强制兑现）
    // ——不另加冷却锚断言：本用例的实质锁是「零 failed + 恰一次 completed」
    const ends = log.events().filter((event) => event.type === 'compaction/end');
    expect(ends.map((event) => (event.data as { reason?: string }).reason)).toEqual(['completed']);
  }, 20_000);
});

/** 泵一帧（advance 1ms——帧 / 收尾定时器随窗落地） */
function pumpFrame(rig: Rig): void {
  rig.clock.advance(1);
}
