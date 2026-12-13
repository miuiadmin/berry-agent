/**
 * 屏幕驱动接缝契约（tui-screen 设计稿 §2.1 / §2.3——2026-12-03 屏幕模型 B1 落码）。
 *
 * 四层依赖方向铁律：编排层（`backend/tui-backend.ts`）只认本接口一个面；
 * 组件层（`surface/`）不知道驱动存在；驱动层对转录与底部区一无所知，只消费
 * `FixedLayout` 段列表与 `OverlayContent`。期 1 两实装：`InlineDriver`（缺省——包裹现
 * `MainScreen` + 自持输入管线 + 两档硬退复原钩 + `AltScreenHost`）与 `OwnedDriver`
 * （B6——常驻 `Engine({ screen: 'alt-screen' })` 编舞 + `OwnedRoot` 全屏帧根同屏换根）；
 * 两驱动共用本面，owned 专属能力以可选成员表达（接口尾段——inline 缺席即零行为）。
 *
 * 接口成员按 TuiBackend 已消费面归纳（设计稿 §14 六族触点）：
 * - 屏幕触点族（`this.screen.*` 14 处）→ `start` / `present` / `appendTransient` /
 *   `setFixedLayout` / `setEmptyGuide` / `repaint` / `handleResize` /
 *   `retakeGeometry` / `lastFrameBytes` / `releaseBacklogActive` 十成员；
 * - 自持输入管线族（`io.onInput` / `setRawMode` / `pause` / `resume`、
 *   `cancelTimer('escape')`、`this.decoder.*`）→ `suspend` / `resume` /
 *   `drainInput` / `discardPendingInput(scope)`——解码后经构造回调 `onEvent`
 *   交回编排层 `routeEvent`，OSC / 焦点回执经 `onOsc` / `onFocus` 透传；
 * - 副屏入口族（`altHost.open` 23 处、`altHost.requestRepaint` 7 处）→
 *   `openFull` / `closeFull` / `fullOpen` 与句柄 `requestRepaint` 收口。
 */
import type { InputEvent } from '../../engine/index.js';
import type { OverlayContent, OverlayHandle } from '../overlay/overlay.js';
import type {
  FixedLayout,
  FixedSegment,
  FixedSegmentId,
  SurfaceOptions,
  TranscriptInteraction,
  TranscriptRowSource,
} from '../surface/index.js';

export type { FixedLayout, FixedSegment, FixedSegmentId, SurfaceOptions, TranscriptInteraction, TranscriptRowSource };

/**
 * 全屏覆盖层句柄——扩展既有 `OverlayHandle`（`close` / `closed`）将 `requestRepaint`
 * 收窄为必选位（设计稿 §14「副屏重画」族去向：inline → `AltScreenHost.requestRepaint`；
 * owned → `engine.requestRender`）。
 */
export interface FullOverlayHandle extends OverlayHandle {
  /** 程序化重画请求（副屏内容异步落位 / host 模型变更后请帧；已关零动作） */
  requestRepaint(): void;
}

/** 驱动生命周期四态（对齐 Engine / AltScreenPrimary 词表） */
export type DriverLifecycle = 'idle' | 'running' | 'suspended' | 'disposed';

/** 挂起因（handoff = 副屏换防保 raw；shell = ctrl+z 交出；external-editor = ctrl+g 外编） */
export type SuspendReason = 'handoff' | 'shell' | 'external-editor';

/** 屏幕几何与能力快照 */
export interface ScreenGeometry {
  readonly columns: number;
  readonly rows: number;
  /** 是否独占备屏（inline 恒 false；owned 恒 true） */
  readonly ownsScreen: boolean;
  /** 主屏区鼠标事件是否可达（inline 恒 false；owned 期 1 主屏态 false、full 视图在场 true——§2.6） */
  readonly mouseReachable: boolean;
}

/**
 * `InlineDriver` 构造选项（收口 TuiBackend 原自持的调度 / 钟 / 解码回调 /
 * N4 崩溃诊断注入位及生命周期编排钩）。
 */
export interface InlineDriverOptions {
  /** 注入调度（帧合并 / lone-ESC 窗 / 排空轮询——null/缺席 = 同步直出测试语义） */
  readonly schedule?: ((fn: () => void, ms: number) => unknown) | null;
  /** 取消注入调度句柄（缺席回退 `clearTimeout`） */
  readonly cancelSchedule?: (handle: unknown) => void;
  /** 注入钟（lone-ESC 窗 / 排空闲窗 / 副屏引擎——缺席 `Date.now`） */
  readonly now?: () => number;
  /** 帧率帽（副屏 Engine 同源注入） */
  readonly fpsCap?: number;
  /** lone-ESC 判定窗（ms；缺席 30ms） */
  readonly escapeWindowMs?: number;
  /** 主屏初始固定区高度（行；缺席 4） */
  readonly fixedHeight?: number;
  /** 溢出释放节律门（MainScreen 选项透传；缺席 false） */
  readonly streamReleasePacing?: boolean;
  /**
   * N4 崩溃诊断注入位（R75，07 篇 L210 / L247 / L349）：两档硬退复原钩尾在
   * `LEAVE_MAIN → ED 0` 之后读取；返回非空串时折叠为一行经 `writeDiagnostic`
   * 写出，返回 `null` 或空串时零写出、进程退出码不变。
   */
  readonly exitDiagnostic?: () => string | null;
  /**
   * 崩溃诊断写出实现（测试可注入观测写序——缺省 `fs.writeSync(2, line + '\n')`
   * 绕 stderr 桩直落 fd 2）。
   */
  readonly writeDiagnostic?: (line: string) => void;
  /** 解码后的输入事件回调（交回编排层 `routeEvent`） */
  readonly onEvent?: (ev: InputEvent) => void;
  /** OSC 协议回执回调（主题 auto 探测 OSC 10 / 11 应答） */
  readonly onOsc?: (data: string) => void;
  /** 终端焦点变化回调（CSI I / CSI O——主屏与副屏同源透传） */
  readonly onFocus?: (focused: boolean) => void;
  /** 终端尺寸变化回调（驱动订阅 `io.onResize` 后交编排层执行即刻重画 + 防抖重建） */
  readonly onResize?: () => void;
  /** `requestFrame()` 触发时的回调（编排层可选挂接） */
  readonly onRequestFrame?: () => void;
  /** `start()` 写出 `ENTER_MAIN` 并武装硬退钩后、启动清屏前钩（供写基线 title / 主题探测） */
  readonly onStartEnter?: () => void;
  /** `resume()` 写出 `ENTER_MAIN` 并重武装硬退钩后、恢复输入前钩（供补发 OSC 10/11 重查） */
  readonly onResumeEnter?: () => void;
  /** `stop()` 非挂起分支写出 `LEAVE_MAIN` 后钩（供写 `THEME_CHANGE_DISABLE` 等收口） */
  readonly onStopLeave?: () => void;
  /**
   * `stop()` 写出 DECSTBM 复位并卸订输入 / resize 订阅后、停流与 raw 交还前的
   * 编排层收口钩（定时器全收 + osc 外显复原——osc 字节须落在 pause/raw 之前）。
   */
  readonly onStopRestore?: () => void;
  /**
   * 两档硬退复原钩内的终端私有模式收口钩（`THEME_CHANGE_DISABLE`——auto 档
   * 2031 订阅关）：与既有钩字节序逐位一致地落在 raw 交还之前。
   */
  readonly onExitProbeClose?: () => void;
  /**
   * 两档硬退复原钩内的外显收口钩（`osc.restore()`——title 基线 + 进度清零）：
   * 全档落在 `raw(false)` 之后、R75 诊断行之前（ED 0 已于 raw 前写出）；
   * 挂起档落在 `raw(false)` 之后、`1049l` / ED 0 / R75 诊断行之前。
   */
  readonly onExitOscRestore?: () => void;
  /** 挂起档硬退钩置停前置回调（供编排层同步将 `running` 置 false 防复起探测） */
  readonly onBeforeHardExit?: () => void;
  /** `openFull` 挂起主屏时的编排层联动钩（瞬时行转账 / 定时器与编辑器态收口） */
  readonly onFullSuspend?: () => void;
  /** `openFull` 关闭后复起主屏时的编排层联动钩（全帧重画 / footer / 瞬时行补吐 / 固定区） */
  readonly onFullResume?: () => void;
}

/**
 * 屏幕驱动统一面（设计稿 §2.3）——编排层唯一消费面。期 1 实装 = `InlineDriver` / `OwnedDriver`。
 */
export interface ScreenDriver {
  /** 启动：设 raw + 主屏进屏模式串 + 硬退钩武装 + 输入订阅 + 放流 + 主屏清屏 */
  start(): void;
  /** 终退：先置停再收在场副屏 + 出屏模式串 + DECSTBM 复位 + 卸订阅 + 停流 + raw 复先验（不可复用） */
  stop(): void;
  /** 主屏挂起（交出半场——reason 区分换防保 raw 与交出子进程复 priorRaw） */
  suspend(reason: SuspendReason): void;
  /**
   * 挂起交出 shell 路径在异步排空（`drainInput`）完成后交还 raw 先验态：
   * 排空须在 raw 仍持时执行以防未读字节被内核 ECHOCTL 回显，故从 `suspend('shell')` 拆出。
   */
  restoreRaw?(): void;
  /** 主屏复起（对称复位——raw 先于进屏模式串 + 重装输入 + 显式放流） */
  resume(): void;
  /** 请求渲染帧 */
  requestFrame(): void;
  /** 增量呈现（追加块直写 + 流式槽换装） */
  present(rows: TranscriptRowSource, opts?: { now?: number }): void;
  /** 瞬时行直写 scrollback（不进行集不记 writtenBlocks） */
  appendTransient(lines: readonly string[]): void;
  /** 固定区落位（段列表 → CellGrid → 行级差分） */
  setFixedLayout(layout: FixedLayout, options?: Partial<SurfaceOptions>): void;
  /** 空态引导置态（纯状态零写出） */
  setEmptyGuide(lines: readonly string[] | null): void;
  /** 重画呈现（清屏 + 行集全量重写） */
  repaint(rows: TranscriptRowSource): void;
  /** resize 权威重建（几何重取 + 清屏 + 全量重画） */
  handleResize(rows: TranscriptRowSource): void;
  /** 几何收敛（resize 事件帧即刻重取几何——R19 之一） */
  retakeGeometry(): void;
  /**
   * 权威重建前固定区几何预置（零写出——2026-12-13 冷读第 3 轮清偿；inline 实装、owned 缺席）：
   * 编排层在 `repaint` / `handleResize` **之前**把量得的固定区总高与间隔让出态先行落到驱动的
   * 主屏几何账上，令权威重建按收敛后几何落滚动区与行集（停屏期缩窗 / 同步收层未落帧即挂起
   * 两路的陈旧几何形自此结构性不可达）。本面只置几何不写出——不画固定区、不重设滚动区、
   * 不触发收层回填（这些随即被权威重建的清屏覆盖）；调用契约 = 同帧内紧随权威重建并以
   * `setFixedLayout` 收尾。
   */
  presetFixedGeometry?(geometry: { readonly fixedHeight: number; readonly suppressGap: boolean }): void;
  /** 排空 stdin 缓冲（终退回 shell / ctrl+z 交出前——未启或已停 no-op） */
  drainInput(maxMs?: number, idleMs?: number): Promise<void>;
  /**
   * 弃置在途输入状态（两个范围语义分立——设计稿 §2.6 / §14）：
   * - `'escape'`：只取消 lone-ESC 定时器并弃置挂起 ESC，保留粘贴体与 IME 预编辑（input-ask 开窗 / 退役）；
   * - `'escape+preedit'`：同时弃置在途 IME 预编辑（模态面板开层）。
   */
  discardPendingInput(scope: 'escape' | 'escape+preedit'): void;
  /**
   * 开副屏全屏视图（inline = `AltScreenHost` 1049 往返；句柄扩展 `requestRepaint`）。
   * 收屏通知单源 = `view.onClosed`（不另立 `opts.onClosed` 避免与 `ViewStack` 双调）。
   * R176 Startup 语境：允许在 `start()` 后首帧绘制之前直接调用，关闭后安全回到主屏。
   */
  openFull(view: OverlayContent): FullOverlayHandle | null;
  /** 关闭在场全屏视图（幂等——无在场视图 no-op） */
  closeFull(): void;
  /** 当前是否有在场全屏视图 */
  readonly fullOpen: boolean;
  /** 驱动生命周期四态（idle / running / suspended / disposed） */
  readonly lifecycle: DriverLifecycle;
  /** 几何与能力快照 */
  readonly geometry: ScreenGeometry;
  /** 转录交互态（inline 恒 `null`；owned 期 1 离底态非空——全量可见的离底态不带 `footerText`，冷读补充项 l） */
  readonly transcriptInteraction: TranscriptInteraction | null;
  /** 上帧槽写出字节数（inline = `MainScreen.lastSlotFrameBytes`） */
  readonly lastFrameBytes: number;
  /** 溢出释放积压在场观测位（inline = `MainScreen.releaseBacklogActive`） */
  readonly releaseBacklogActive: boolean;
  /** 释放资源（停机清扫——同 `stop()` 幂等） */
  dispose(): void;
  /**
   * 可重入单帧原子提交批钩（Phase 0——inline 专用；`OwnedDriver` 不实现）：
   * 将同帧内的固定区更新、正文呈现与尾步复查合并为单次终端写出与单对 DEC 2026 同步块。
   */
  withFrame?(fn: () => void): void;

  /* ---------------- owned 专属可选成员（B6——inline 实装缺席即零行为，编排层以 `?.` 消费） ---------------- */

  /**
   * 转录交互层键路由（设计稿 §5.1——owned 全屏独有）：编排层在横幅层之后、层②之前判
   * `geometry.ownsScreen && stack.size === 0 && transcriptInteraction !== null` 后转交；
   * 返回 true = 本键归转录（已消费）。接线层先判离底态再转——`TranscriptView.handleScrollKey`
   * 自身不判态（冷读接线对端 i）。inline 不实现（`transcriptInteraction` 恒 null 恒短路）。
   */
  handleTranscriptKey?(ev: InputEvent): boolean;
  /**
   * 转录呈现切换（§5.1 ctrl+t 在层③.5 按 `ownsScreen` 分诊——owned = `set_presentation`
   * `compact ↔ detailed` 各存阅读位并标脏请帧；inline 维持现行 `thinking.toggle` 绑定）。
   */
  toggleTranscriptPresentation?(): boolean;
  /**
   * 当前会话切换通知（§2.4 多会话——每会话一份 `TranscriptView` 状态与缓存）：编排层
   * `onRepaint(sessionId, …)` 切焦时先于 `repaint` 调用；owned 据此取用该会话视图并
   * 在切换时清屏重建（`codex tui.rs:1288-1304` owned 分支）。
   */
  selectSession?(sessionId: string): void;
  /**
   * 同步立即刷帧（Wave 3b R91 ② 关闭期反馈单源）：绕过帧合并调度器立即将已提交布局
   * 写出到终端流，保证 `onQuit` 回调入口前「正在关闭…」帧已同步落盘。`InlineDriver`
   * 的 `setFixedLayout` 本即同步直写、缺席即无须实现；`OwnedDriver` 委托 `engine.renderNow()`。
   */
  flushNow?(): void;
}
