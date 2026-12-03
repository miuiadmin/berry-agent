/**
 * 全屏转录驱动（`OwnedDriver implements ScreenDriver`——tui-screen 设计稿 §2.2 `OwnedDriver` 行 /
 * §2.3 / §2.6 / §6.1 / §8.5；屏幕模型 B6）。
 *
 * 常驻 `Engine({ screen: 'alt-screen', mouseEnabled: false })` 编舞——与 `InlineDriver`
 * 的永久性不对称（设计稿 §8.5）：Engine 持帧管线 / 生命周期四态 / 输入监听 / 硬退钩 /
 * 排空与弃置，本件只做编排层接线与 owned 专属语义：
 * - **进出场**：`start` = `engine.start(OwnedRoot)` 后立即 `renderNow()` 同步首帧（进屏到
 *   首帧之间零空白 tick）；`stop` = 收在场 full 视图（栈弹出 → `onClosed` 单源）→
 *   `engine.dispose()`（出屏按鼠标在场标志对称反序）；`suspend(reason)` / `resume` 同构
 *   `leave_alt_screen_for_handoff`（`codex tui.rs:1230-1248`）——`Engine.suspend` 复 priorRaw
 *   （无换防时外编 / 挂壳得到 cooked 终端正是所需）；ctrl+z 真挂起 = 编排层先 `suspend('shell')`
 *   （退出 1049、复原模式串与 raw）→ 排空 → 自发 SIGTSTP，SIGCONT 后 `resume` 重进备屏并全量重绘；
 * - **输入所有权**（§2.6 现律「共享 io 同一时刻只有一个在听」）：`Engine.on('input')` →
 *   `onEvent` 回调交 `TuiBackend.routeEvent(ev)`，`onOsc` / `onFocus` 同步透传——编排层
 *   `handleInput` 不装；lone-ESC 判定窗与弃置 / 排空全归 Engine（`discardPendingInput` /
 *   `drainInput` 纯转发）；
 * - **openFull = 同屏换根**（R-d）：`engine.setRoot(视图)` + 视图包一层 `presentation(): 'full'`
 *   入 `ViewStack`（仅供路由与门控——层② 模态独占、上下文位集 `OVERLAY` 位；`BottomArea` 几何
 *   不含它）；收屏通知单源 = `view.onClosed`（`ViewStack.closeEntry` 触发——关层路径不重调）；
 * - **期 1 鼠标抑制**（§2.6 / 07 篇 L209 / L219）：主屏态不写 `1002` / `1006`；进 full 视图
 *   `setMouseEnabled(true)`（写 `?1002h` `?1006h`），关时对称退出；suspend / resume / dispose /
 *   硬退钩由 Engine 按同一标志对称写出。**X10 首达降级**（`onMouseLegacy`——开了 1006 的会话里
 *   X10 形到达 ⟺ 终端无 SGR 能力）：写 DECRST 1006 / 1002 + 清鼠标在场标志 + 进程级闩
 *   （owned 常驻 Engine、解码器不重建——闩在场时 `mouseReachable` 钳 false、其后 `openFull`
 *   不再置 true，否则重写 1002h 后终端再送 X10 形时闩已发过、事件全被吞且再无降级）；
 * - **崩溃诊断**：Engine 自带 `armExitRestore`（钩尾读 `exitDiagnostic`）；`Engine.suspend` 会
 *   解除硬退钩——挂起期由本件补挂起档诊断钩（对称 `InlineDriver.armSuspendExitRestore`），
 *   写序守「终端复原完成后经 `foldExitDiagnostic` 单源写一行」；运行态硬退不经编排层两钩
 *   （探测关 / osc 外显复原）——登记不改，去向 R05 / Engine 小扩批（见 `armSuspendExitRestore` 注）；
 * - **转录语义分叉**（§6.1）：`present` = 同步会话视图 + 标脏请帧；`appendTransient` =
 *   ANSI 行解析为带样式行进尾随单元（排在 durable 末块之后、末位活槽之前）；`repaint` /
 *   `handleResize` = 权威重建（尾随清空——编排层随后补吐）；多会话每会话一份 `TranscriptView`
 *   （LRU 帽限内存——初值同 B5 缓存帽、过大实测定值归 C3），会话切换在 owned 下清屏重建
 *   （diff 驱动：引擎 front 缓冲即屏上真相，陈行经 EL 清、无需 `2J` 闪屏）；
 * - **转录交互层供给**：`transcriptInteraction`（底随 `null`、离底非空；全量可见的离底态不带
 *   `footerText`——协调者补充项 (l)）、`handleTranscriptKey`（接线层先判离底态再转）、
 *   `toggleTranscriptPresentation`（ctrl+t 在层③.5 按 `ownsScreen` 分诊）、`selectSession`。
 */
import { writeSync } from 'node:fs';
import { Engine, ProcessTerminalIO, foldExitDiagnostic, type InputEvent, type TerminalIO } from '../../engine/index.js';
import { parseAnsiRuns, type StyledLine } from '../backend/ansi-rows.js';
import { TranscriptView, type LayoutCacheStats } from '../surface/transcript-view.js';
import { RenderedBlockCell, type TranscriptCell } from '../surface/transcript-cell.js';
import type { ViewStack } from '../surface/view-stack.js';
import type { OverlayContent, OverlayHandle } from '../overlay/overlay.js';
import type {
  DriverLifecycle,
  FixedLayout,
  FullOverlayHandle,
  InlineDriverOptions,
  ScreenDriver,
  ScreenGeometry,
  SuspendReason,
  SurfaceOptions,
  TranscriptInteraction,
  TranscriptRowSource,
} from './screen-driver.js';
import { OwnedRoot } from './owned-root.js';

/** 鼠标关停串（与 Engine `LEAVE_MOUSE` 同序——先 1006 后 1002；X10 降级处理器直写） */
const LEAVE_MOUSE = '\x1b[?1006l\x1b[?1002l';

/** 每会话视图记录 LRU 帽缺省（B6 初值——过大实测定值归 C3；每个视图自带 64 条 / 8 MiB 块级缓存） */
const DEFAULT_SESSION_VIEW_CAP = 8;

/** 每会话尾随瞬时行单元帽（FIFO 裁旧——owned 无终端 scrollback 兜底，内存须有界） */
const DEFAULT_TRAILING_TRANSIENT_CAP = 1000;

/**
 * owned 驱动消费的视图栈面（B6——`ViewStack` 结构性满足）：`contents` 供 `BottomArea` 三态分诊
 * 与 R-j gap 门读、`push` 供 `openFull` 把 full 视图入栈（路由与门控——R-d）。
 */
export type OwnedDriverStackFace = Pick<ViewStack, 'contents' | 'push'>;

/**
 * `OwnedDriver` 构造选项——编排层接线回调面与 `InlineDriverOptions` 同形（`onEvent` →
 * `routeEvent`、`onOsc` / `onFocus` 透传、生命周期联动钩、N4 诊断注入位），叠加 owned 专属位。
 */
export type OwnedDriverOptions = Omit<InlineDriverOptions, 'fixedHeight' | 'streamReleasePacing'> & {
  /** 视图栈面（编排层注入 `this.stack`；缺省空栈） */
  readonly viewStack?: OwnedDriverStackFace;
  /** 每会话视图记录 LRU 帽（缺省 8） */
  readonly sessionViewCap?: number;
  /** 每会话尾随瞬时行单元帽（缺省 1000） */
  readonly trailingTransientCap?: number;
  /** 只读视图判据（R-j：只读视图无 gap 行——编排层按受控子代理只读态供给；缺席 false） */
  readonly readOnlyView?: () => boolean;
  /**
   * 起屏聚焦会话 id（B6 冷读乙路 S7）：首帧行集与固定区先于首次 `onRepaint` 就位，聚焦会话未知时
   * 记录只能落占位键——首次 `selectSession` 后成 LRU 孤儿记录（占一格帽）。编排层装配即注入
   * `options.sessionId`，首帧记录直接挂该会话；同会话首次 `selectSession` 早退、首帧期阅读位原地。
   */
  readonly initialSessionId?: string;
};

/**
 * 驱动装配选项（编排层向驱动工厂注入的完整接线面——两驱动同形；inline 专属位 owned 忽略）。
 */
export type ScreenDriverAssemblyOptions = InlineDriverOptions & {
  readonly viewStack?: OwnedDriverStackFace;
  readonly readOnlyView?: () => boolean;
  readonly initialSessionId?: string;
};

/** 屏幕驱动工厂（`TuiBackendOptions.driver` 注入位——缺席 = `InlineDriver`） */
export type ScreenDriverFactory = (io: TerminalIO, options: ScreenDriverAssemblyOptions) => ScreenDriver;

/** 空栈面（视图栈缺席的零分配缺省——读面空、push 返预关死句柄） */
const EMPTY_OWNED_STACK: OwnedDriverStackFace = Object.freeze({
  contents: Object.freeze([]),
  push: (): OverlayHandle => ({ close: () => {}, closed: true }),
});

/** 无修饰键非 release 相的翻页键（pageup / pagedown——底随态破随的唯一键面） */
function isPlainPageKey(ev: InputEvent): boolean {
  return (
    ev.kind === 'key' &&
    ev.phase !== 'release' &&
    !ev.ctrl &&
    !ev.alt &&
    !ev.shift &&
    !ev.meta &&
    (ev.key === 'pageup' || ev.key === 'pagedown')
  );
}

/** 会话视图记录（每会话一份视图 + 尾随瞬时行缓冲——勿跨会话共享可变锚态） */
interface SessionRecord {
  readonly view: TranscriptView;
  /** 尾随瞬时行单元（FIFO；权威重建清空） */
  trailing: TranscriptCell[];
}

/** 缺省崩溃诊断写出实现：绕 stderr 抑制桩直写 fd 2 */
function defaultWriteDiagnostic(line: string): void {
  writeSync(2, `${line}\n`);
}

/** 瞬时行 → 尾随单元（ANSI SGR 行解析为带样式行——颜色保真落格；每行一单元、无前垫） */
function transientLineToCell(id: string, line: string): TranscriptCell {
  const parsed: StyledLine = parseAnsiRuns(line);
  return new RenderedBlockCell({ id, lines: [parsed], leadingGap: false });
}

/**
 * 全屏转录驱动实现（期 1 可选驱动——`fullscreenTranscript` 消解为 owned 时装配）。
 */
export class OwnedDriver implements ScreenDriver {
  private readonly io: TerminalIO;
  private readonly engine: Engine;
  private readonly root: OwnedRoot;
  private readonly viewStack: OwnedDriverStackFace;
  private readonly exitDiagnostic: (() => string | null) | undefined;
  private readonly writeDiagnostic: (line: string) => void;
  private readonly onEvent: ((ev: InputEvent) => void) | undefined;
  private readonly onResize: (() => void) | undefined;
  private readonly onRequestFrame: (() => void) | undefined;
  private readonly onStartEnter: (() => void) | undefined;
  private readonly onResumeEnter: (() => void) | undefined;
  private readonly onStopLeave: (() => void) | undefined;
  private readonly onStopRestore: (() => void) | undefined;
  private readonly onExitProbeClose: (() => void) | undefined;
  private readonly onExitOscRestore: (() => void) | undefined;
  private readonly onBeforeHardExit: (() => void) | undefined;
  private readonly onFullSuspend: (() => void) | undefined;
  private readonly onFullResume: (() => void) | undefined;
  private readonly sessionViewCap: number;
  private readonly trailingTransientCap: number;

  /** 会话视图记录（Map 插入序 = LRU 序：头最旧、尾最新；命中即删重插晋升） */
  private readonly records = new Map<string, SessionRecord>();
  /** 当前会话 id（起屏聚焦会话即初值——B6 冷读乙路 S7；未注入时 null，首帧记录落占位键） */
  private activeSession: string | null;
  private activeRecord: SessionRecord | null = null;
  /** 最近一次行集快照（瞬时行追加后重同步用） */
  private lastRows: TranscriptRowSource | null = null;
  private transientSeq = 0;
  /** X10 首达进程级闩（在场 = 终端无 SGR 能力——鼠标在场开关钳 false） */
  private mouseLegacyLatched = false;

  private running = false;
  private startedOnce = false;
  private suspended = false;
  private unsubInput: (() => void) | null = null;
  private unsubResize: (() => void) | null = null;
  private disarmSuspendExitRestore: (() => void) | null = null;
  private activeFull: { readonly stackHandle: { close(): void; readonly closed: boolean } } | null = null;

  constructor(io: TerminalIO, options: OwnedDriverOptions = {}) {
    this.io = io;
    this.viewStack = options.viewStack ?? EMPTY_OWNED_STACK;
    this.exitDiagnostic = options.exitDiagnostic;
    this.writeDiagnostic = options.writeDiagnostic ?? defaultWriteDiagnostic;
    this.onEvent = options.onEvent;
    this.onResize = options.onResize;
    this.onRequestFrame = options.onRequestFrame;
    this.onStartEnter = options.onStartEnter;
    this.onResumeEnter = options.onResumeEnter;
    this.onStopLeave = options.onStopLeave;
    this.onStopRestore = options.onStopRestore;
    this.onExitProbeClose = options.onExitProbeClose;
    this.onExitOscRestore = options.onExitOscRestore;
    this.onBeforeHardExit = options.onBeforeHardExit;
    this.onFullSuspend = options.onFullSuspend;
    this.onFullResume = options.onFullResume;
    this.sessionViewCap = Math.max(1, Math.floor(options.sessionViewCap ?? DEFAULT_SESSION_VIEW_CAP));
    this.trailingTransientCap = Math.max(0, Math.floor(options.trailingTransientCap ?? DEFAULT_TRAILING_TRANSIENT_CAP));
    this.activeSession = options.initialSessionId ?? null;
    const scheduleFn = options.schedule ?? null;
    // 无注入调度时给同步直出包装（与 InlineDriver 的副屏 Engine 同律——首帧确定性与 lone-ESC 即决）
    this.engine = new Engine({
      io,
      screen: 'alt-screen',
      mouseEnabled: false, // 主屏态期 1 抑制鼠标准入（§2.6——进屏即不写 1002 / 1006）
      fpsCap: options.fpsCap,
      escapeWindowMs: options.escapeWindowMs,
      now: options.now,
      // 同步包装须返回 null——Engine 以 `frameHandle === null` 判无在飞帧，返回 undefined 会令后续请求永不排帧
      schedule:
        scheduleFn ??
        ((fn: () => void) => {
          fn();
          return null;
        }),
      cancelSchedule:
        scheduleFn !== null ? (options.cancelSchedule ?? ((h) => clearTimeout(h as NodeJS.Timeout))) : () => {},
      onOsc: options.onOsc,
      onFocus: options.onFocus,
      // X10 首达降级处理器（§2.6 / 07 篇 L209 B0 批注）：DECRST 关鼠标签听回终端原生选区 +
      // 清鼠标在场标志 + 进程级闩（Engine 不重建、解码器常驻——闩一次性即进程级）。
      // 按鼠标在场门控（B6 冷读甲路说明 3）：设计前提「开了 1006 的会话里 X10 形到达 ⟺ 终端无
      // SGR 能力」在鼠标关时不成立——主屏态到达的 X10 形（前一程序崩溃残留 1002 态 / 粘贴体含该形）
      // 只吞不闩：不写 DECRST（主屏态零 1002 / 1006 字节律不破）、不置闩，其后 openFull 照常开鼠标。
      // 已知边界：解码器的上报闩是一次性旗标（input.ts mouseLegacyReported）——关态首达即耗掉，
      // 其后 full 视图内真 X10 到达不再回调本处理器（Engine 件归期 2 鼠标批处置）
      onMouseLegacy: () => {
        if (!this.engine.isMouseEnabled) return;
        this.io.write(LEAVE_MOUSE);
        this.engine.setMouseEnabled(false);
        this.mouseLegacyLatched = true;
      },
      exitDiagnostic: options.exitDiagnostic,
      writeDiagnostic: this.writeDiagnostic,
    });
    this.root = new OwnedRoot({
      viewStack: this.viewStack,
      transcriptView: () => this.activeRecord?.view ?? null,
      // 底部区消费的交互态：全量可见的离底态裁 null（无提示、光标回 composer）；路由层仍认离底态
      transcriptInteraction: () => {
        const interaction = this.transcriptInteraction;
        return interaction !== null && interaction.footerText !== undefined ? interaction : null;
      },
      readOnlyView: options.readOnlyView,
      mouseReachable: () => this.engine.isMouseEnabled,
    });
  }

  /* ---------------- 观测面 ---------------- */

  /** 驱动生命周期四态（idle 未启 / running 持屏 / suspended 挂起 / disposed 终退） */
  get lifecycle(): DriverLifecycle {
    if (!this.startedOnce) return 'idle';
    if (!this.running) return 'disposed';
    return this.suspended ? 'suspended' : 'running';
  }

  /** 当前几何与屏幕能力（实时取自 io.size()；owned 恒独占备屏，鼠标可达随 full 视图标志） */
  get geometry(): ScreenGeometry {
    const { columns, rows } = this.io.size();
    return { columns, rows, ownsScreen: true, mouseReachable: this.engine.isMouseEnabled };
  }

  /** 是否有在场 full 视图（同屏换根态） */
  get fullOpen(): boolean {
    return this.activeFull !== null;
  }

  /** 上帧 diff 字节（透传 Engine——流式帧字节帽判据） */
  get lastFrameBytes(): number {
    return this.engine.lastFrameBytes;
  }

  /** 溢出释放积压观测位（owned 每帧懒排版、无释放账——恒 false） */
  readonly releaseBacklogActive = false;

  /**
   * 转录交互态（§5.1 接线输入）：底随 `null`；离底态非空——全量内容已可见时仍报 `scrolled`
   * 但不带 `footerText`（协调者补充项 (l)：无可滚内容，提示是噪音；enter / esc 仍清离底态）。
   */
  get transcriptInteraction(): TranscriptInteraction | null {
    const record = this.activeRecord;
    if (record === null) return null;
    const interaction = record.view.interaction;
    if (interaction === null) return null;
    if (record.view.isFullyVisible) return { kind: 'scrolled' };
    return interaction;
  }

  /** 当前会话视图的块级布局缓存统计（观测面——换装逐出 / 帽锁的测试消费位；无视图返零账） */
  get layoutCacheStats(): LayoutCacheStats {
    return this.activeRecord?.view.cacheStats ?? { entries: 0, bytes: 0, hits: 0, misses: 0, evictions: 0 };
  }

  /** 当前呈现态（观测面；无视图 = compact） */
  get presentation(): 'compact' | 'detailed' {
    return this.activeRecord?.view.presentation ?? 'compact';
  }

  /* ---------------- 生命周期编舞 ---------------- */

  /**
   * 进屏：挂输入转发 → `engine.start(OwnedRoot)`（raw 先于 1049 探测模式串、武装硬退钩、
   * 监听输入 / resize、放流）→ 编排层进屏钩 → 立即 `renderNow()` 同步首帧。
   * 固定区与行集须在 `start()` 前经 `setFixedLayout` / `present` 就位（首帧就绪才进屏——
   * 编排层 owned 分支先量高后启动）；完整首帧形归 B11。
   */
  start(): void {
    if (this.startedOnce) return;
    this.startedOnce = true;
    this.running = true;
    this.unsubInput = this.engine.on('input', this.handleEngineInput);
    this.engine.start(this.root);
    if (this.onResize !== undefined) this.unsubResize = this.io.onResize(this.onResize);
    this.onStartEnter?.();
    this.engine.renderNow(); // 同步首帧——进屏到首帧之间零空白 tick
  }

  /**
   * 终退：收在场 full 视图（栈弹出 → `onClosed` 单源；不画 owned 帧）→ 卸 resize 订阅 →
   * `engine.dispose()`（出屏按鼠标在场标志对称反序 + 卸监听 + 停流 + raw 复先验）→
   * 解挂起档钩 → 编排层收口钩（探测关 / osc 外显复原——落在出屏串之后）。
   */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.detachFull();
    this.unsubResize?.();
    this.unsubResize = null;
    this.engine.dispose();
    this.unsubInput?.();
    this.unsubInput = null;
    this.disarmSuspendExitRestore?.();
    this.disarmSuspendExitRestore = null;
    this.onStopLeave?.();
    this.onStopRestore?.();
  }

  /** 释放资源（与 stop 幂等） */
  dispose(): void {
    this.stop();
  }

  /**
   * 挂起（交出备屏——`leave_alt_screen_for_handoff` 同构）：`engine.suspend()` 写出屏串
   * （1049l + 公共头；full 视图在场时前置鼠标关停串）、卸输入、全量弃在途态、停流、raw 复
   * 先验（外编 / 挂壳得到 cooked 终端）、收定时器并解除硬退钩 → 本件补挂起档诊断钩 →
   * 编排层联动钩（瞬时行转账 / 定时器与编辑器态收口）。三因同形（owned 无 DECSTBM / 换防底座
   * 差异面）；`'shell'` 的 raw 交还已由 Engine.suspend 完成，`restoreRaw()` 为 no-op。
   */
  suspend(reason: SuspendReason): void {
    if (!this.running || this.suspended) return;
    void reason; // 三因同形（参数保留给期 2 策略位——注释见上）
    this.suspended = true;
    this.engine.suspend();
    this.armSuspendExitRestore();
    this.onFullSuspend?.();
  }

  /** raw 复先验（owned 下 no-op——`Engine.suspend` 已复 priorRaw；编排层 `suspendToShell` 序位保留） */
  restoreRaw(): void {
    // 有意空实现：Engine.suspend 在出屏同时复 raw 先验，排空后无须再交还
  }

  /**
   * 复起：解挂起档钩 → `engine.resume()`（raw 先于进屏模式串 → 重武装硬退钩 → 重装输入并显式
   * 放流 → 几何核对〔挂起期 resize 被闸门整批丢弃，复起重查真值〕→ 全量重绘）→ 补发重查钩 →
   * 编排层联动钩（全帧重画 / footer / 瞬时行补吐 / 固定区）。
   */
  resume(): void {
    if (!this.running || !this.suspended) return;
    this.suspended = false;
    this.disarmSuspendExitRestore?.();
    this.disarmSuspendExitRestore = null;
    this.engine.resume();
    this.onResumeEnter?.();
    this.onFullResume?.();
    this.engine.renderNow(); // 同步内容帧——与 start 对称（B6 冷读甲路说明 1）：1049h 进屏即清备屏，复起重绘若只经
    // requestRender 异步排帧，进屏到重绘之间有一拍空白；编排层联动钩（行集 / 固定区重建）落地后立即出帧
  }

  /** 请求帧（合并入引擎帧调度；编排层可选挂接） */
  requestFrame(): void {
    this.engine.requestRender();
    this.onRequestFrame?.();
  }

  /**
   * 同步立即刷帧（Wave 3b R91 ② 关闭期反馈）：绕过 `Engine` 异步帧调度器直出当前帧，
   * 确保 `onQuit` 回调入口前「正在关闭…」字节已同步落到终端流；未运行或已挂起态无害空转。
   */
  flushNow(): void {
    if (this.running && !this.suspended) this.engine.renderNow();
  }

  /* ---------------- 转录呈现（§6.1 语义分叉） ---------------- */

  /** 增量呈现：同步会话视图（尾随单元一并接管）+ 标脏请帧（每帧懒排版——opts.now 不消费） */
  present(rows: TranscriptRowSource, _opts?: { now?: number }): void {
    this.lastRows = rows;
    this.syncActive(rows);
    this.engine.requestRender();
  }

  /**
   * 瞬时行进转录行缓冲（owned 语义分叉）：ANSI 行解析为带样式行、每行一尾随单元，排在 durable
   * 末块之后、末位活槽之前（与 inline `appendTransient`「归 durable 末」同序）；FIFO 帽裁旧。
   */
  appendTransient(lines: readonly string[]): void {
    if (lines.length === 0) return;
    const record = this.ensureActive();
    for (const line of lines) {
      record.trailing.push(transientLineToCell(`transient:${++this.transientSeq}`, line));
    }
    if (record.trailing.length > this.trailingTransientCap) {
      record.trailing.splice(0, record.trailing.length - this.trailingTransientCap);
    }
    if (this.lastRows !== null) this.syncActive(this.lastRows);
    this.engine.requestRender();
  }

  /** 固定区段落位（编排层量高一次的产物——`OwnedRoot` 只消费不自量；零写出，下帧生效） */
  setFixedLayout(layout: FixedLayout, options?: Partial<SurfaceOptions>): void {
    this.root.setFixedLayout(layout, options);
    this.engine.requestRender();
  }

  /** 空态引导置态（owned 语义分叉：画转录区中央——`OwnedRoot` 消费） */
  setEmptyGuide(lines: readonly string[] | null): void {
    this.root.setEmptyGuide(lines);
    this.engine.requestRender();
  }

  /**
   * 权威重画：行集重建 + 尾随清空（编排层随后按到达序补吐瞬时行——inline 同律）。
   * 会话切换由 `selectSession` 先行取用该会话视图——切换时 diff 驱动清屏重建（引擎 front
   * 缓冲即屏上真相：新会话行覆写、陈行经 EL 清，无需 `2J` 闪屏；1049 备屏无 scrollback 可 purge）。
   */
  repaint(rows: TranscriptRowSource): void {
    const record = this.ensureActive();
    record.trailing = [];
    this.lastRows = rows;
    this.syncActive(rows);
    this.engine.requestRender();
  }

  /** resize 权威重建（Engine 自订阅 resize 已弃旧换新 + `2J` 清屏；此处行集重同步 + 尾随清空待补吐） */
  handleResize(rows: TranscriptRowSource): void {
    this.repaint(rows);
  }

  /** resize 事件帧即刻几何收敛（Engine 自订阅已就地弃旧换新——此处仅补请帧，编排层随後 renderFixed 落新布局） */
  retakeGeometry(): void {
    this.engine.requestRender();
  }

  /** 排空 stdin 缓冲（终退回 shell / ctrl+z 交出前——转发 `engine.drainInput`） */
  drainInput(maxMs?: number, idleMs?: number): Promise<void> {
    return this.engine.drainInput(maxMs, idleMs);
  }

  /** 按范围弃置在途输入状态（转发 B2 `engine.discardPendingInput(scope)`——lone-ESC 窗与解码器归 Engine） */
  discardPendingInput(scope: 'escape' | 'escape+preedit'): void {
    this.engine.discardPendingInput(scope);
  }

  /* ---------------- owned 专属：转录交互层 / 呈现切换 / 会话 ---------------- */

  /**
   * 转录交互层键路由（设计稿 §5.1 插层的驱动侧执行面）：
   * - **离底且有可滚内容**：`TranscriptView.handleScrollKey`——pageup / pagedown / home / end
   *   恒消费，escape / enter 回最新，↑ / ↓ 不消费留给编辑器历史召回；
   * - **离底但全量可见**（协调者补充项 (l)）：仅 escape / enter 清离底态（消费），滚动键归
   *   编辑器——「不足一屏时 home / end 归编辑器行首 / 行尾、pageup / pagedown 归既有编辑器翻页」；
   * - **底随态**：接线层只在 pageup / pagedown 且编辑器翻页为空操作（稿件单视觉行）时转来
   *   ——交视图破随（期 1 键盘入口，§2.6「pgup/pgdn/home/end 键盘兜底」）；内容不足一屏时
   *   视图无处可滚返 false 透传编辑器。home / end 与多行稿翻页在底随态不转来（恒归编辑器，
   *   冷读接线对端 i）。
   */
  handleTranscriptKey(ev: InputEvent): boolean {
    const record = this.activeRecord;
    if (record === null || !this.running) return false;
    const view = record.view;
    if (view.interaction === null) {
      // 底随态：只有翻页键可破随（home / end / esc / enter 恒不归转录——归编辑器）
      return isPlainPageKey(ev) ? this.dispatchScrollKey(ev, view) : false;
    }
    if (view.isFullyVisible) {
      const clears =
        ev.kind === 'key' &&
        ev.phase !== 'release' &&
        !ev.ctrl &&
        !ev.alt &&
        !ev.shift &&
        !ev.meta &&
        (ev.key === 'escape' || ev.key === 'enter');
      if (!clears) return false;
      view.returnToLatest();
      this.engine.requestRender();
      return true;
    }
    return this.dispatchScrollKey(ev, view);
  }

  /** 滚动键交视图（自身不判态——调用位已判）；消费即请帧 */
  private dispatchScrollKey(ev: InputEvent, view: TranscriptView): boolean {
    const handled = view.handleScrollKey(ev);
    if (handled) this.engine.requestRender();
    return handled;
  }

  /** 转录呈现切换（ctrl+t owned 分诊——`set_presentation`：compact ↔ detailed 各存阅读位，标脏请帧） */
  toggleTranscriptPresentation(): boolean {
    const view = this.activeRecord?.view;
    if (view === null || view === undefined) return false;
    view.setPresentation(view.presentation === 'compact' ? 'detailed' : 'compact');
    this.engine.requestRender();
    return true;
  }

  /**
   * 当前会话切换通知（`onRepaint` 切焦位）：取用该会话视图记录（LRU 晋升；未建即惰性建），
   * 旧会话阅读位与缓存原地保留（各自一份——勿共享可变锚态）；超帽逐出最旧非活跃记录。
   */
  selectSession(sessionId: string): void {
    if (sessionId === this.activeSession) return;
    this.activeSession = sessionId;
    this.activeRecord = null;
    this.lastRows = null;
    const existing = this.records.get(sessionId);
    if (existing !== undefined) {
      this.records.delete(sessionId);
      this.records.set(sessionId, existing);
      this.activeRecord = existing;
    }
    this.evictOverflow(sessionId);
  }

  /* ---------------- openFull = 同屏换根（R-d） ---------------- */

  /**
   * 开 full 视图：`engine.setRoot(视图)`（零 1049 往返）+ 视图包一层 `presentation(): 'full'`
   * 入 `ViewStack`（仅供路由与门控）+ 进 full 视图开鼠标（X10 闩在场时不置）。拒绝位：已有
   * full 视图在场 / 未启 / 挂起期。收屏通知单源 = `view.onClosed`（`ViewStack.closeEntry` 触发）。
   *
   * 包装层**有意不转发 `completion`**（B6 冷读甲路说明 5——偏差 7 结构性不可达）：`ViewStack.routeEvent`
   * 对 full 视图永不自动弹栈——面板的关层恒经编排层 `closeAlt()`（`onExit` → 句柄 close →
   * `closeFull` 弹栈 + `engine.setRoot` 根回摆）。后人若补转发 `completion`，自动弹栈会绕开根回摆而
   * 令引擎根滞留在已出栈的 full 视图上（只弹栈不换根——主屏永不出屏），不得补。
   *
   * R94 过渡守卫在 owned 对 full 视图生效、inline 不生效（B6 冷读甲路说明 2——登记为允许差异）：
   * full 视图经 Enter 结算关闭后 1s 内的同物理键在 owned 下由栈顶换人守卫吞（面板按 Enter 开层、
   * 再按 Enter 关层即武装），inline 下副屏输入直达 `content.handleEvent` 不经 `ViewStack`——
   * 第二 Enter 即提交。属 R94「入栈面板」既定语义在 full 视图上的自然延伸（更保守），不改行为。
   *
   * 栈顶为 full 时的 ctrl+c / escape 归面板（B6 冷读甲路 B-1——编排层 `routeEvent` 层① 让路）：
   * 包装层只转发 `onInterruptKey`（面板声明了才转发——现 23 枚 full 面板无一声明，声明者只有底部区
   * 的 select / confirm / `ListSelectionView`），ctrl+c 的终局由面板 `handleEvent` 自决（R157 只读
   * viewer 族「收屏不打断」）。
   */
  openFull(view: OverlayContent): FullOverlayHandle | null {
    if (this.activeFull !== null || !this.running || this.suspended) return null;
    const stackHandle = this.viewStack.push({
      measure: (width) => view.measure(width),
      render: (buffer, region) => view.render(buffer, region),
      handleEvent: (event) => view.handleEvent(event),
      presentation: () => 'full',
      onInterruptKey: view.onInterruptKey !== undefined ? () => view.onInterruptKey!() : undefined,
      onClosed: () => view.onClosed?.(), // 单源转发——ViewStack.closeEntry 触发恰一次
    });
    this.activeFull = { stackHandle };
    this.engine.setRoot(view);
    if (!this.mouseLegacyLatched) this.engine.setMouseEnabled(true); // 写 ?1002h ?1006h（running 态即时）
    return {
      close: () => this.closeFull(),
      get closed() {
        return stackHandle.closed;
      },
      requestRepaint: () => {
        if (!stackHandle.closed) this.engine.requestRender();
      },
    };
  }

  /**
   * 关闭在场 full 视图（幂等）：鼠标对称退出 → 换根回 owned 帧 → 栈弹出（`onChange` + `onClosed`
   * 单源——已自动弹栈则不重调）→ 请帧。
   */
  closeFull(): void {
    const active = this.activeFull;
    if (active === null) return;
    this.activeFull = null;
    this.engine.setMouseEnabled(false);
    this.engine.setRoot(this.root);
    if (!active.stackHandle.closed) active.stackHandle.close();
    this.engine.requestRender();
  }

  /** 终退路收 full 视图：只弹栈（`onClosed` 单源）——鼠标关停串交 `engine.dispose()` 按标志写出 */
  private detachFull(): void {
    const active = this.activeFull;
    if (active === null) return;
    this.activeFull = null;
    if (!active.stackHandle.closed) active.stackHandle.close();
  }

  /* ---------------- 内部：会话视图记录 / 同步 ---------------- */

  /**
   * 取当前会话记录（无则惰性建——视图按当前列宽初置视口）：记录键 = 当前会话 id（起屏聚焦会话经
   * `initialSessionId` 即初值——S7；未注入且首次 `selectSession` 未到时落占位键 `''`）
   */
  private ensureActive(): SessionRecord {
    if (this.activeRecord !== null) return this.activeRecord;
    const sessionId = this.activeSession ?? '';
    let record = this.records.get(sessionId);
    if (record === undefined) {
      record = { view: new TranscriptView(), trailing: [] };
      this.records.set(sessionId, record);
    } else {
      this.records.delete(sessionId);
      this.records.set(sessionId, record);
    }
    this.activeRecord = record;
    this.evictOverflow(sessionId);
    return record;
  }

  /** 超帽逐出最旧的非活跃记录（LRU：Map 插入序头最旧） */
  private evictOverflow(activeSessionId: string): void {
    while (this.records.size > this.sessionViewCap) {
      const oldest = this.records.keys().next().value;
      if (oldest === undefined || oldest === activeSessionId) break;
      this.records.delete(oldest);
    }
  }

  /** 同步当前会话视图（尾随单元一并接管——`present` / `appendTransient` / `repaint` 共用） */
  private syncActive(rows: TranscriptRowSource): void {
    const record = this.ensureActive();
    record.view.sync(rows, { trailingCells: record.trailing });
  }

  /** 引擎输入事件转发（归一 `InputEvent` 交编排层 `routeEvent`——全仓同一时刻只有一个监听） */
  private readonly handleEngineInput = (ev: InputEvent): void => {
    if (!this.running) return;
    this.onEvent?.(ev);
  };

  /* ---------------- 内部：挂起档硬退复原钩（含 N4 R75 诊断） ---------------- */

  /** 读取 N4 崩溃诊断注入位：折叠多行 + 剥控制字符为安全单行后写出；null / 纯空白零写出 */
  private emitExitDiagnostic(): void {
    const line = foldExitDiagnostic(this.exitDiagnostic?.());
    if (line !== undefined) this.writeDiagnostic(line);
  }

  /**
   * 挂起档硬退复原钩（对称 `InlineDriver.armSuspendExitRestore`——`Engine.suspend` 解除自身钩后
   * 由本件补挂；仅真 ProcessTerminalIO 武装）：挂起时出屏串与 raw 复原已落，钩内只做编排层
   * 置停 → 探测关 → raw 交还兜底 → osc 外显复原 → **终端复原完成后**经 `foldExitDiagnostic`
   * 单源写一行诊断（null / 空串零写出、退出码不变）。
   *
   * 射界登记（B6 冷读甲路说明 4——登记不改）：**运行态**硬退走 `Engine.armExitRestore`（只写出屏串
   * 按 mouseActive 对称反序 + raw 交还 + 诊断行），不经编排层两钩 `onExitProbeClose`（2031 探测关）/
   * `onExitOscRestore`（title 基线 + 进度清零）——设计稿 §2.3 N4 对 owned 只要求诊断行，按字面合规；
   * 崩溃场景下 2031 残留令 shell 在换装时收到报文。去向：R05 落码批 / Engine 小扩批（给
   * `exitDiagnostic` 旁增复原钩注入位），本件不自行扩面。
   */
  private armSuspendExitRestore(): void {
    if (!(this.io instanceof ProcessTerminalIO)) return;
    this.disarmSuspendExitRestore?.();
    const restore = (): void => {
      try {
        this.onBeforeHardExit?.();
      } catch {
        // 复位尽力而为——退出路径不允许二次异常
      }
      try {
        this.onExitProbeClose?.();
      } catch {
        // 同上
      }
      try {
        this.io.setRawMode(false);
      } catch {
        // 同上
      }
      try {
        this.onExitOscRestore?.();
      } catch {
        // 同上
      }
      try {
        this.emitExitDiagnostic();
      } catch {
        // 诊断尽力而为——退出路径不允许二次异常
      }
    };
    process.on('exit', restore);
    this.disarmSuspendExitRestore = () => {
      process.removeListener('exit', restore);
      this.disarmSuspendExitRestore = null;
    };
  }
}
