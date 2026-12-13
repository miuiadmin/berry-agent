/**
 * 内联屏幕驱动（`ScreenDriver` 的期 1 inline 实装——tui-screen 设计稿 §2.2 / §2.6 / §8.5）。
 *
 * 自 `backend/tui-backend.ts` 完整平移五类底层终端拥有权：
 * 1. `MainScreen` 持有与 14 处屏幕触点（DECSTBM 滚动区 + 流式槽换装 + 行级差分固定区）；
 * 2. 自持输入管线（`InputDecoder` + lone-ESC 判定窗定时器 + `io.onInput` / `setRawMode` /
 *    `pause` / `resume` + `drainInput` + 区分范围的 `discardPendingInput('escape' | 'escape+preedit')`）；
 * 3. 主屏进出场编舞（`start` / `stop` / `suspend('handoff' | 'shell' | 'external-editor')` / `resume`——
 *    进屏 raw 先于探测模式串；副屏换防恒 raw、交子进程复 priorRaw）；
 * 4. 两档硬退复原钩（`armExitRestore` / `armSuspendExitRestore`——钩尾严格按
 *    `LEAVE_MAIN → ED 0（R74，清固定区防残影）→ N4 exitDiagnostic 折叠一行写出（R75）` 定序，
 *    null 或空串零写出且进程退出码不变）；
 * 5. `AltScreenHost` 持有与 `openFull` / `closeFull` / `fullOpen` 收口（句柄扩 `requestRepaint`，
 *    支持 R176 Startup 语境在 `start()` 后首帧绘制前直接开启 1049 副屏并干净恢复）。
 */
import { writeSync } from 'node:fs';
import {
  CellGrid,
  foldExitDiagnostic,
  InputDecoder,
  ProcessTerminalIO,
  type InputEvent,
  type TerminalIO,
} from '../../engine/index.js';
import { cup } from '../backend/ansi-rows.js';
import { MainScreen } from '../backend/main-screen.js';
import { AltScreenHost, type AltScreenPrimary } from '../overlay/alt-screen.js';
import type { OverlayContent } from '../overlay/overlay.js';
import { BottomArea, EMPTY_BOTTOM_STACK, type BottomAreaStackFace, type SurfaceOptions } from '../surface/index.js';
import type {
  DriverLifecycle,
  FixedLayout,
  FullOverlayHandle,
  InlineDriverOptions,
  ScreenDriver,
  ScreenGeometry,
  SuspendReason,
  TranscriptRowSource,
} from './screen-driver.js';

/**
 * `InlineDriver` 底部区接缝选项（B4——`InlineDriver` 自 `tui-backend.ts` 迁出后编排层持
 * 视图栈，驱动经本选项只读取 `BottomAreaStackFace` 读面供 `BottomArea` 做 R-b / R-c / R-d
 * 三态分诊；缺席视为空栈）。结构上叠加于 `InlineDriverOptions` 之上（接缝契约件不扩位）。
 */
export interface InlineDriverBottomAreaOptions {
  /** 视图栈读面（编排层注入 `this.stack`；缺省空栈——无视图态） */
  readonly viewStack?: BottomAreaStackFace;
}

/** 主屏形进屏模式串：粘贴开 + 焦点开（1004）+ kitty 推栈（>5u）+ 探测哨兵（无光标藏无 1049） */
export const ENTER_MAIN = '\x1b[?2004h' + '\x1b[?1004h' + '\x1b[>5u' + '\x1b[?u' + '\x1b[c';
/**
 * 出屏模式串（单源常量）：前三段与进屏严格对称反序；末补 `\x1b[?2026l\x1b[?25h`
 * 属「帧级动态模式的单向幂等安全复位」明示例外（07 篇 L219 Phase 0 批注），
 * 防异常退出、挂起或交出 shell 后终端滞留 DEC 2026 同步态或隐藏光标。
 */
export const LEAVE_MAIN = '\x1b[<u' + '\x1b[?1004l' + '\x1b[?2004l' + '\x1b[?2026l' + '\x1b[?25h';
/** DECSTBM 滚动区复位（终端侧状态不随进程退出自复位——退出与交出 shell 必写） */
export const SCROLL_REGION_RESET = '\x1b[r';
/** ED 0（R74 终退清固定区——擦除光标起至屏尾，避免 composer 残影滞留主屏） */
export const ERASE_BELOW = '\x1b[J';

/** lone-ESC 判定窗缺省（ms——对齐 Engine DEFAULT_ESCAPE_WINDOW_MS） */
const DEFAULT_ESCAPE_WINDOW_MS = 30;
/** drainInput 缺省窗（总帽 1000ms / 闲窗 50ms——对齐 Engine.drainInput） */
const DRAIN_MAX_MS = 1000;
const DRAIN_IDLE_MS = 50;

/**
 * inline 驱动的 `SurfaceOptions` 折算（设计稿 §6.2 降级表——inline 把全屏才有的旋钮折算为
 * 常量）：`ownsScreen` false、`popupPlacement` 恒 `'above-composer'`、`mouseReachable` false、
 * `maxHeight` 恒 `null`（无显式帽，仅受固定区牺牲梯钳制）、`separateStatusLine` false；
 * 转录交互态恒 `null`（驱动自带 `transcriptInteraction`）。可选声明位（`overlayTop` /
 * `composerGap` / `unfocused`）按编排层传入直通。
 */
export function inlineSurfaceOptions(partial?: Partial<SurfaceOptions>): SurfaceOptions {
  return {
    ownsScreen: false,
    popupPlacement: 'above-composer',
    mouseReachable: false,
    maxHeight: null,
    separateStatusLine: false,
    overlayTop: partial?.overlayTop,
    unfocused: partial?.unfocused,
    composerGap: partial?.composerGap,
  };
}

/** 缺省崩溃诊断写出实现：绕 stderr 抑制桩直写 fd 2 */
function defaultWriteDiagnostic(line: string): void {
  writeSync(2, `${line}\n`);
}

/**
 * 内联屏幕驱动实现（期 1 缺省驱动）。
 */
export class InlineDriver implements ScreenDriver {
  readonly transcriptInteraction = null;

  private readonly io: TerminalIO;
  private readonly screen: MainScreen;
  private readonly decoder: InputDecoder;
  private readonly altHost: AltScreenHost;
  /** 视图栈读面（B4——`BottomArea` 三态分诊输入；缺席空栈） */
  private readonly viewStack: BottomAreaStackFace;
  private readonly scheduleFn: ((fn: () => void, ms: number) => unknown) | null;
  private readonly cancelFn: (handle: unknown) => void;
  private readonly now: () => number;
  private readonly escapeWindowMs: number;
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

  private running = false;
  private startedOnce = false;
  private suspended = false;
  private priorRaw = false;
  private lastFixedHeight: number;
  private unsubInput: (() => void) | null = null;
  private unsubResize: (() => void) | null = null;
  private escapeHandle: unknown = null;
  private disarmExitRestore: (() => void) | null = null;
  private activeFullHandle: FullOverlayHandle | null = null;

  constructor(io: TerminalIO, options: InlineDriverOptions & InlineDriverBottomAreaOptions = {}) {
    this.io = io;
    this.viewStack = options.viewStack ?? EMPTY_BOTTOM_STACK;
    this.scheduleFn = options.schedule ?? null;
    this.cancelFn = options.cancelSchedule ?? ((h) => clearTimeout(h as NodeJS.Timeout));
    this.now = options.now ?? Date.now;
    this.escapeWindowMs = options.escapeWindowMs ?? DEFAULT_ESCAPE_WINDOW_MS;
    this.lastFixedHeight = options.fixedHeight ?? 4;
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

    this.decoder = new InputDecoder({
      now: this.now,
      escapeWindowMs: this.escapeWindowMs,
      onOsc: options.onOsc,
      onFocus: options.onFocus,
    });

    this.screen = new MainScreen(io, {
      fixedHeight: this.lastFixedHeight,
      streamReleasePacing: options.streamReleasePacing ?? false,
    });

    // AltScreenPrimary 适配器：桥接 AltScreenHost 1049 往返与本驱动 suspend/resume
    const primaryAdapter: AltScreenPrimary = {
      get lifecycle(): DriverLifecycle {
        return self.lifecycle;
      },
      suspendMain: () => {
        self.suspend('handoff');
      },
      resumeMain: () => {
        if (!self.running || !self.suspended) return;
        self.resume();
      },
    };
    const self = this;

    // 副屏宿主（引擎选项与主屏同源：假钟 / 帧帽 / lone-ESC 窗 / 焦点回执直通；
    // 无注入调度时给同步直出包装——副屏首帧确定性与 lone-ESC 即决同测试语义）
    this.altHost = new AltScreenHost(primaryAdapter, io, {
      engineOptions: {
        now: this.now,
        fpsCap: options.fpsCap,
        escapeWindowMs: this.escapeWindowMs,
        schedule:
          this.scheduleFn ??
          ((fn: () => void) => {
            fn();
            return null;
          }),
        cancelSchedule: this.scheduleFn !== null ? this.cancelFn : () => {},
        onFocus: options.onFocus,
      },
    });
  }

  /** 驱动生命周期四态（idle 未启 / running 持屏 / suspended 挂起 / disposed 终退） */
  get lifecycle(): DriverLifecycle {
    if (!this.startedOnce) return 'idle';
    if (!this.running) return 'disposed';
    return this.suspended ? 'suspended' : 'running';
  }

  /** 当前几何与屏幕能力（实时取自 io.size()，确保 resize 即刻可见） */
  get geometry(): ScreenGeometry {
    const { columns, rows } = this.io.size();
    return {
      columns,
      rows,
      ownsScreen: false,
      mouseReachable: false,
    };
  }

  /** 是否有在场 1049 全屏覆盖层 */
  get fullOpen(): boolean {
    return this.activeFullHandle !== null || this.altHost.isOpen;
  }

  /** 上帧流式槽写出字节数（透传自 MainScreen——字节帽降档判据） */
  get lastFrameBytes(): number {
    return this.screen.lastSlotFrameBytes;
  }

  /** 溢出释放积压在场观测位（透传自 MainScreen——tick 续释排空判据） */
  get releaseBacklogActive(): boolean {
    return this.screen.releaseBacklogActive;
  }

  /** 启动主屏：raw 先于探测模式串 + 硬退钩武装 + 输入订阅与放流 + 清屏滚动区 */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.startedOnce = true;
    this.priorRaw = this.io.isRaw();
    // 进屏序律：raw 必须先于 ENTER_MAIN（含 DA1 探测）与 OSC 颜色查询，防 ECHOCTL 回显上屏
    this.io.setRawMode(true);
    this.io.write(ENTER_MAIN);
    this.armExitRestore();
    this.onStartEnter?.();
    this.unsubInput = this.io.onInput(this.handleInput);
    this.io.resume();
    this.screen.start();
    if (this.onResize !== undefined) {
      this.unsubResize = this.io.onResize(this.onResize);
    }
  }

  /** 对称终退：先置停防副屏关时复起主屏探测 + 收副屏 + 出屏串 + DECSTBM 复位 + 停流复 raw */
  stop(): void {
    if (!this.running) return;
    // 先置停再收副屏：closeFull → resumeMain 守卫即 skip，避免终退路发出 DA1/OSC 探测
    this.running = false;
    this.closeFull();
    if (!this.suspended) {
      this.io.write(LEAVE_MAIN);
      this.onStopLeave?.();
    }
    const { rows } = this.io.size();
    this.io.write(SCROLL_REGION_RESET + cup(rows - 1, 0));
    this.unsubInput?.();
    this.unsubInput = null;
    this.unsubResize?.();
    this.unsubResize = null;
    this.cancelEscapeTimer();
    this.onStopRestore?.();
    this.disarmExitRestore?.();
    this.io.pause();
    this.io.setRawMode(this.priorRaw);
  }

  /** 释放资源（与 stop 幂等） */
  dispose(): void {
    this.stop();
  }

  /**
   * 主屏挂起（交出半场）：
   * - `'handoff'`（副屏换防）：出屏串 + 卸输入 + 全量弃在途态 + 停流 + 挂起档硬退钩，保持 raw=true；
   * - `'external-editor'`（ctrl+g 外编）：换防底座 + `setRawMode(priorRaw)` 交 cooked 终端给子进程；
   * - `'shell'`（ctrl+z 真挂起）：换防底座 + DECSTBM 复位落底（raw 交还由调用方在排空后经
   *   `restoreRaw()` 执行——排空是 async 编舞，须夹在复位与交还之间）。
   * 编排层联动钩 `onFullSuspend` 在驱动半场之后、分因差异面之前调用（瞬时行转账 /
   * 定时器与编辑器态收口——与原 suspendMain 字节序一致：LEAVE_MAIN → pause）。
   */
  suspend(reason: SuspendReason): void {
    if (!this.running || this.suspended) return;
    this.suspended = true;
    this.io.write(LEAVE_MAIN);
    this.unsubInput?.();
    this.unsubInput = null;
    // 全量弃置在途转义 / 粘贴 / 预编辑（不经 scope 面——与 Engine suspend 同形）
    this.decoder.discardPending();
    this.io.pause();
    this.cancelEscapeTimer();
    this.armSuspendExitRestore();
    this.onFullSuspend?.();
    if (reason === 'external-editor') {
      this.io.setRawMode(this.priorRaw);
    } else if (reason === 'shell') {
      // DECSTBM 复位 + 光标落底（stop 终退同款写——margins 清则 shell 输出全区滚动）；
      // raw 交还由调用方在 `drainInput()` 之后经 `restoreRaw()` 执行——排空须在 raw
      // 仍持时进行（raw 期在途字节先排掉，复 cooked 后不回灌 shell；ops 序保持
      // write(LEAVE_MAIN) → write(reset) → raw(false)，排空的 resume/pause 夹在其中）
      const { rows } = this.io.size();
      this.io.write(SCROLL_REGION_RESET + cup(rows - 1, 0));
    }
  }

  /**
   * raw 复先验（交终端给子进程 / shell 的例外射程——换防恒 raw 律的明示例外）。
   * 公开面：suspendToShell 在 `drainInput()` 之后调用。
   */
  restoreRaw(): void {
    this.io.setRawMode(this.priorRaw);
  }

  /**
   * 主屏复起：raw 先于 ENTER_MAIN + 重武装全档硬退钩 + 补发重查钩 + 重装输入并显式放流；
   * 编排层联动钩 `onFullResume` 在驱动半场之后调用（全帧重画 / footer / 瞬时行补吐 / 固定区）。
   */
  resume(): void {
    if (!this.running || !this.suspended) return;
    this.suspended = false;
    this.io.setRawMode(true);
    this.io.write(ENTER_MAIN);
    this.armExitRestore();
    this.onResumeEnter?.();
    this.unsubInput = this.io.onInput(this.handleInput);
    this.io.resume();
    // 甲 N-5 兜底自愈：挂起/副屏期终端尺寸若发生变化，复起前先收敛 MainScreen 几何
    // （尺寸未变时 retakeGeometry 为零成本 no-op）；同时显式失效跨帧光标三态缓存
    // （对标 Codex invalidate_cursor_state——挂起期外部终端或子进程可能改写光标显隐与位置）
    this.screen.retakeGeometry();
    this.screen.invalidateCursorState();
    this.onFullResume?.();
  }

  /** 可重入单帧原子提交批钩（透传 MainScreen.withFrame，将多步写合并为单次 io.write 与单对 DEC 2026） */
  withFrame(fn: () => void): void {
    this.screen.withFrame(fn);
  }

  /** 请求帧（通知编排层驱动帧落地；无挂接回调时 no-op） */
  requestFrame(): void {
    this.onRequestFrame?.();
  }

  /** 增量呈现转录块（透传 MainScreen.present） */
  present(rows: TranscriptRowSource, opts?: { now?: number }): void {
    this.screen.present(rows.blocks, rows.offset, opts);
  }

  /** 瞬时行直写 scrollback（透传 MainScreen.appendTransient） */
  appendTransient(lines: readonly string[]): void {
    this.screen.appendTransient(lines);
  }

  /**
   * 固定区落位（inline blitter——B4 起经 `BottomArea` 底部区几何单源渲染）：按编排层
   * `layoutFixed()` 产出的段列表构建 `CellGrid`（`columns × layout.total`——区域高恰等段总高，
   * 零截断、零余量注入）并交给 `MainScreen.setFixed` 执行行级差分。
   *
   * 逐字节等价的构造保证：inline 折算下弹层恒 `above-composer`（占位不覆画）、`maxHeight`
   * 恒 `null`（editor 段不夹）、视图走段且矩形恰等量高（`setMaxHeight` 不覆写）、顺序流即
   * 段序原样——与 B4 前直写 `CellGrid` 的 blitter 逐格同值（R29 段序与 R62 ask 提示行
   * inline 例外位置不变）。
   */
  setFixedLayout(layout: FixedLayout, options?: Partial<SurfaceOptions>): void {
    const grid = new CellGrid(layout.columns, layout.total);
    new BottomArea({
      layout,
      options: inlineSurfaceOptions(options),
      stack: this.viewStack,
      transcriptInteraction: this.transcriptInteraction,
    }).render(grid, { row: 0, col: 0, width: layout.columns, height: layout.total });
    this.lastFixedHeight = layout.total;
    // 贴底设置面板在场（段表含 settings-panel 槽）时让出转录 / 固定区 1 行间隔——与全屏
    // 转录 OwnedRoot「bottom view 在场不留 composer 间隔」同形；面板占满外硬帽 rows − 1 时
    // 转录区仍保底 1 行；面板开合时 MainScreen 自回填环把被遮末段重写回可见窗
    // （2026-12-13 冷读第 2 轮清偿）——编排层紧随补一次 present 重画可变尾窗与空态引导
    this.screen.setFixed(grid, {
      suppressGap: layout.segments.some((segment) => segment.id === 'settings-panel'),
    });
  }

  /** 空态引导置态（透传 MainScreen.setEmptyGuide——纯状态零写出） */
  setEmptyGuide(lines: readonly string[] | null): void {
    this.screen.setEmptyGuide(lines);
  }

  /** 权威重画（清屏 + 行集全量重写——透传 MainScreen.repaint） */
  repaint(rows: TranscriptRowSource): void {
    this.screen.repaint(rows.blocks, rows.offset);
  }

  /** resize 权威重建（几何重取 + 清屏 + 全量重画——透传 MainScreen.handleResize） */
  handleResize(rows: TranscriptRowSource): void {
    this.screen.handleResize(rows.blocks, rows.offset);
  }

  /** resize 事件帧即刻几何收敛（透传 MainScreen.retakeGeometry——R19 之一） */
  retakeGeometry(): void {
    this.screen.retakeGeometry();
  }

  /**
   * 权威重建前固定区几何预置（零写出——透传 `MainScreen.presetFixedGeometry`，2026-12-13
   * 冷读第 3 轮清偿）：只改主屏几何账（屏高宽重取 + 固定区总高 + 间隔让出态），不画固定区、
   * 不重设滚动区、不触发收层回填；同帧内须紧随 `repaint` / `handleResize` 并以 `setFixedLayout` 收尾。
   */
  presetFixedGeometry(geometry: { readonly fixedHeight: number; readonly suppressGap: boolean }): void {
    this.lastFixedHeight = geometry.fixedHeight;
    this.screen.presetFixedGeometry(geometry.fixedHeight, geometry.suppressGap);
  }

  /**
   * 排空 stdin 缓冲（终退回 shell / ctrl+z 交出前）：临时吞处理器 + 放流 → 闲窗
   * 无新数据或总帽到点收手；未启或已停 no-op；挂起期原处理器已卸不重装。
   */
  async drainInput(maxMs: number = DRAIN_MAX_MS, idleMs: number = DRAIN_IDLE_MS): Promise<void> {
    if (!this.startedOnce || !this.running) return;
    const hadHandler = this.unsubInput !== null;
    this.unsubInput?.();
    this.unsubInput = null;
    let lastData = this.now();
    const swallow = (): void => {
      lastData = this.now();
    };
    const unsubSwallow = this.io.onInput(swallow);
    this.io.resume();
    const deadline = this.now() + maxMs;
    const schedule = this.scheduleFn ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
    while (this.now() < deadline && this.now() - lastData < idleMs) {
      await new Promise<void>((res) => void schedule(res, idleMs));
    }
    unsubSwallow();
    this.io.pause();
    if (hadHandler) {
      this.unsubInput = this.io.onInput(this.handleInput);
      this.io.resume();
    }
  }

  /**
   * 按范围弃置在途输入状态：
   * - `'escape'`：取消 lone-ESC 判定窗定时器并弃置挂起 ESC（保留在途粘贴体与 IME 预编辑）；
   * - `'escape+preedit'`：在 `'escape'` 之上同时弃置在途 IME 预编辑。
   */
  discardPendingInput(scope: 'escape' | 'escape+preedit'): void {
    this.cancelEscapeTimer();
    this.decoder.discardPendingEscape();
    if (scope === 'escape+preedit') {
      this.decoder.discardPendingPreedit();
    }
  }

  /**
   * 开启 1049 全屏副屏覆盖层（R176 Startup 语境：允许在 `start()` 后首帧绘制前直接开启）。
   * 收屏通知单源 = `view.onClosed`（经 `AltScreenHost.close` 触发）；已有副屏在场或主屏
   * 不在 `running` 态时返回 `null`。
   */
  openFull(view: OverlayContent): FullOverlayHandle | null {
    if (this.activeFullHandle !== null) return null;
    const rawHandle = this.altHost.open(view);
    if (rawHandle === null) return null;
    let closed = false;
    const handle: FullOverlayHandle = {
      close: () => {
        if (closed) return;
        closed = true;
        if (this.activeFullHandle === handle) {
          this.activeFullHandle = null;
        }
        rawHandle.close();
      },
      get closed(): boolean {
        return closed;
      },
      requestRepaint: () => {
        if (!closed) this.altHost.requestRepaint();
      },
    };
    this.activeFullHandle = handle;
    return handle;
  }

  /** 关闭在场 1049 全屏覆盖层（幂等） */
  closeFull(): void {
    const handle = this.activeFullHandle;
    if (handle === null) return;
    handle.close();
  }

  /* ---------------- 内部：自持输入管线 ---------------- */

  /** 原始字节块喂入解码器 → 装排 lone-ESC 判定窗 → 上抛归一事件 */
  private readonly handleInput = (chunk: string): void => {
    if (!this.running) return;
    this.decoder.feed(chunk);
    this.armEscapeWindow();
    this.flushDecoderEvents();
  };

  /** lone-ESC 判定窗装排（锚点剩余延时 + 到点自愈重排；无调度注入时同步直出即决） */
  private armEscapeWindow(): void {
    if (!this.decoder.hasPendingEscape) return;
    if (this.scheduleFn === null) {
      this.decoder.settle();
      return;
    }
    if (this.escapeHandle !== null) return;
    const anchor = this.decoder.escapePendingAt ?? this.now();
    this.escapeHandle = this.scheduleFn(
      () => {
        this.escapeHandle = null;
        this.decoder.settle();
        this.flushDecoderEvents();
        if (this.decoder.hasPendingEscape) this.armEscapeWindow();
      },
      Math.max(0, anchor + this.escapeWindowMs - this.now()),
    );
  }

  /** 取消在飞 lone-ESC 定时器 */
  private cancelEscapeTimer(): void {
    if (this.escapeHandle === null) return;
    this.cancelFn(this.escapeHandle);
    this.escapeHandle = null;
  }

  /** 排空解码器事件并交回编排层回调 */
  private flushDecoderEvents(): void {
    for (const ev of this.decoder.take()) {
      this.onEvent?.(ev);
    }
  }

  /* ---------------- 内部：两档硬退复原钩（含 R74 ED 0 + N4 R75 诊断） ---------------- */

  /** 计算终退清扫固定区的起行（固定区顶行，钳入有效行域） */
  private exitClearRow(): number {
    const { rows } = this.io.size();
    if (rows <= 0) return 0;
    return Math.max(0, Math.min(rows - 1, rows - Math.max(1, this.lastFixedHeight)));
  }

  /** 读取 N4 崩溃诊断注入位：折叠多行 + 剥控制字符为安全单行后写出；null / 纯空白零写出 */
  private emitExitDiagnostic(): void {
    const line = foldExitDiagnostic(this.exitDiagnostic?.());
    if (line !== undefined) this.writeDiagnostic(line);
  }

  /** 全档硬退复原钩（仅真 ProcessTerminalIO 武装——注入 MemoryTerminalIO 零污染） */
  private armExitRestore(): void {
    if (!(this.io instanceof ProcessTerminalIO)) return;
    this.disarmExitRestore?.();
    const restore = (): void => {
      // 复原逐项尽力而为：主屏出屏串写失败（如 stdout EPIPE）不得连坐跳过 raw 交还与
      // fd 2 诊断行——崩溃场景恰是 stdout 最可能已死、诊断最需要写出的场景
      try {
        this.io.write(LEAVE_MAIN);
      } catch {
        // 复位尽力而为——退出路径不允许二次异常
      }
      try {
        // [7] + R74：DECSTBM 复位后定位至固定区顶行并写 ED 0（\x1b[J）清固定区至屏尾防残影
        this.io.write(SCROLL_REGION_RESET + cup(this.exitClearRow(), 0) + ERASE_BELOW);
      } catch {
        // 同上
      }
      try {
        // 2031 复原（A2 对称律）→ raw 交还 → osc 外显复原——与既有钩序逐位一致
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
      // N4 R75：严格后于 LEAVE_MAIN、ED 0 与 osc.restore，独立 try 写出折叠一行崩溃诊断（退出码不变）
      try {
        this.emitExitDiagnostic();
      } catch {
        // 诊断尽力而为——退出路径不允许二次异常
      }
    };
    process.on('exit', restore);
    this.disarmExitRestore = () => {
      process.removeListener('exit', restore);
      this.disarmExitRestore = null;
    };
  }

  /**
   * 挂起档硬退复原钩（副屏在场窗收口）：不写 LEAVE_MAIN（主屏模式串挂起时已出），
   * 先置停防副屏关时复起探测 → 2031 关 + raw 交还 + osc 复原 → 关副屏写 1049l →
   * 重申 raw=false → 在 1049l 回主屏缓冲之后写 DECSTBM 复位与 R74 ED 0 → 钩尾写 N4 诊断行。
   */
  private armSuspendExitRestore(): void {
    if (!(this.io instanceof ProcessTerminalIO)) return;
    this.disarmExitRestore?.();
    const restore = (): void => {
      // 先置停再收副屏（挖掘 28 轮 [2]——stop() 同律）：closeFull → resume 守卫
      // 即 skip——exit 钩内不复起主屏编舞（探测应答在进程死后到达被回显进 shell）
      this.running = false;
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
        // 先收在场副屏（handle.close 写 1049l 退场——回主屏缓冲；幂等）
        this.closeFull();
      } catch {
        // 同上
      }
      try {
        // 副屏 Engine dispose 把 raw 复位成进屏前的 true——钩尾重申交还 shell
        this.io.setRawMode(false);
      } catch {
        // 同上
      }
      try {
        // 1049l 回主屏后、R75 诊断之前：先解 DEC 2026 同步态 → 复位滚动区 + ED 0 清固定区 → 恢复光标显
        this.io.write('\x1b[?2026l' + SCROLL_REGION_RESET + cup(this.exitClearRow(), 0) + ERASE_BELOW + '\x1b[?25h');
      } catch {
        // 同上
      }
      // N4 R75：严格后于 ED 0，独立 try 写出折叠一行崩溃诊断（退出码不变）
      try {
        this.emitExitDiagnostic();
      } catch {
        // 诊断尽力而为——退出路径不允许二次异常
      }
    };
    process.on('exit', restore);
    this.disarmExitRestore = () => {
      process.removeListener('exit', restore);
      this.disarmExitRestore = null;
    };
  }
}
