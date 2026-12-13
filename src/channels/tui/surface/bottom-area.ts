/**
 * 底部区几何单源（`BottomArea`——tui-screen 设计稿 §2.2 / §2.5 / §5.2 / §5.3 / §6.1 / §6.2 / §9.1，B4）。
 *
 * 屏幕模型无关的呈现组件层单源：
 * - **§2.5-1 单次量高铁律**：绝不调用任何 `measure()`——只按编排层 `layoutFixed()` 产出的
 *   不可变 `FixedLayout` 段列表、`SurfaceOptions` 与 `ViewStack` 状态落位；
 * - **五矩形 + 对话框输出 `BottomLayout`**：`area` / `above` / `composer` / `popup` / `status` /
 *   `footer` / `dialog` 与 `effectivePopupPlacement` / `cursorHost`，供 B6 `OwnedRoot` 帧合成、
 *   C1 鼠标命中与组件级帧断言共用（`placements` 另携全段落位明细）；
 * - **R-b / R-c / R-d 三态视图栈分诊**：`inline` 视图在 owned 替换 composer 区（inline 驱动下
 *   维持编辑器上方段——§6.2 裁定 1）、`centered` 先画前序视图或 composer 面为背景（置
 *   `isDialogBackdrop`、清光标声明）再清底居中画对话框（受 `warningsActive` 闸保护）、`full`
 *   由 `presentation()` 判定滤除不进底部区几何；落位 `SurfaceView` 前按可用高度余量注入 `setMaxHeight`；
 * - **R-f 弹层三态落位与降级映射表**：`above-composer` 占 `above` 槽、`overlay` 悬浮覆画于
 *   `composer.row - popupHeight` 起受 `options.overlayTop` 钳制（不占布局高）、`hidden` 零高零画；
 *   5 个触发段（`banner` / `todo` / `task` / `queue` / `question-summary`）在场时 `overlay` 降级为
 *   `above-composer`，7 个不触发段（`shortcut-hud` / `overlay` / `approval` / `tool` / `status` /
 *   `jobs` / `ask`）不降级；
 * - **R-e 横幅门**：横幅在任务运行（`isTaskRunning` 或 `task` 段在场）或视图栈非空时不可见；
 * - **R-g composer 帽**：`maxHeight` 有限时 editor 段按帽夹紧（inline `null` 不夹）；视图落位前
 *   `setMaxHeight` 余量注入仅在矩形被 `area` 夹到量高之下时生效（见 `render`）；
 * - **R-h 光标三问裁决**：非 `'full'` 视图栈顶 → `'view'`；`transcriptInteraction !== null` →
 *   `'footer'`（composer 不声明；`cursorColumn` 在场投影到 footer 首行，否则隐光标）；否则
 *   `'composer'`（无 composer 矩形时 `'none'`）；
 * - **inline blitter 逐字节等价**：`InlineDriver.setFixedLayout` 经本件渲染与直写 `CellGrid`
 *   逐格逐字节等价（维持 R29 段序与 R62 ask 提示行 inline 例外）——构造保证：inline 折算下
 *   视图走段、弹层恒 `above-composer`、`maxHeight` 恒 `null`、`area` 高恰等段总高（零截断、
 *   零余量注入），顺序流即段序原样。
 *
 * 视图与段的对应（编排层契约）：视图栈内非 `'full'` 视图须由编排层以 `overlay` / `approval`
 * 段承载（段 `height` 即 `layoutFixed()` 量高一次的结果、`render` 即 `view.render`），按栈序
 * 逐一对应；`BottomArea` 按序拉链取高度，绝不自量。无承载段的视图无从落位（视为编排层违约，
 * 不渲染、不占位）。
 */
import { EMPTY_STYLE } from '../../engine/index.js';
import type { CellBuffer, Region } from '../../engine/index.js';
import {
  viewFixedSlotOf,
  type FixedLayout,
  type FixedSegment,
  type FixedSegmentId,
  type PopupPlacement,
  type SurfaceOptions,
  type SurfaceView,
  type TranscriptInteraction,
  type ViewPresentation,
} from './types.js';
import type { ViewStack } from './view-stack.js';

/** 光标宿主三问裁决终态（§5.2 R-h） */
export type BottomCursorHost = 'view' | 'footer' | 'composer' | 'none';

/** 单段落位记录（供渲染与诊断复用同一几何单源） */
export interface BottomSegmentPlacement {
  readonly segment: FixedSegment;
  readonly region: Region;
}

/** 底部区布局输出（供 OwnedRoot 帧合成、鼠标命中与测试断言共用） */
export interface BottomLayout {
  /** 分配给底部区的整块矩形 */
  readonly area: Region;
  /** composer 之上槽位（横幅 / todo / 任务行 / 排队 / 问题摘要 / 弹层占位 / 速查 / 和弦 HUD / inline 模式的 select·confirm 段） */
  readonly above: Region | null;
  /** 编辑器或替换 composer 的 Inline 视图矩形 */
  readonly composer: Region | null;
  /** 弹层绘制矩形：`above-composer` 在 `above` 内占位；`overlay` 悬浮覆画不占布局高；`hidden` 为 `null` */
  readonly popup: Region | null;
  /** 状态行三行栈矩形（`status` 段——高即 `budget.status` 1..2；行 3 JobPanel 不在此内） */
  readonly status: Region | null;
  /** 底栈带末段（composer 之下顺序流的末段——通常即状态行；审批面板 / JobPanel / 工具进度面板在场时为其矩形），供光标让位与查找投影 */
  readonly footer: Region | null;
  /** Centered 对话框矩形（宽 `min(72, max(min(w, 8), w - 4))`，高 `min(desiredHeight, area.height)`，居中于 `area`） */
  readonly dialog: Region | null;
  /** 经 R-f 降级映射表与失焦 / 交互态 / 栈非空门控折算后的弹层终态 */
  readonly effectivePopupPlacement: PopupPlacement;
  /** R-h 光标三问裁决 */
  readonly cursorHost: BottomCursorHost;
  /** Centered 对话框在场时背景面降档标记 */
  readonly isDialogBackdrop: boolean;
  /** 栈顶非 `'full'` 视图呈现形（无底部视图为 `null`） */
  readonly topViewPresentation: ViewPresentation | null;
  /** 本帧顺序流落位的段及其矩形（自上而下；不含 overlay 弹层与对话框） */
  readonly placements: readonly BottomSegmentPlacement[];
}

/**
 * `BottomArea` 消费的视图栈读面（`ViewStack` 结构性满足；测试可给轻量桩）——只取
 * `contents`（冷读甲 ⑪：窄到实际消费面；`'full'` 视图的过滤由 `BottomArea` 自行按
 * `presentation()` 判定，不依赖栈侧 `topBottomView()`）。
 */
export type BottomAreaStackFace = Pick<ViewStack, 'contents'>;

/** 空视图栈（`stack` 缺席时的零分配缺省） */
export const EMPTY_BOTTOM_STACK: BottomAreaStackFace = Object.freeze({
  contents: Object.freeze([]),
});

/** `BottomArea` 每帧输入（全只读——绝不触发量高） */
export interface BottomAreaInput {
  /** 编排层 `layoutFixed()` 量高一次产出的不可变段列表 */
  readonly layout: FixedLayout;
  /** 屏幕模型声明值（驱动折算后下发） */
  readonly options: SurfaceOptions;
  /** 视图栈读面（R-b / R-c / R-d 三态分诊；缺席视为空栈） */
  readonly stack?: BottomAreaStackFace;
  /** 转录交互态（非空 → 弹层 `hidden` + 光标让位 `'footer'`；inline 恒 `null`） */
  readonly transcriptInteraction?: TranscriptInteraction | null;
  /** 警告视图在场（R-c `!warnings_active()` 闸：true 时栈顶 Centered 视图不覆画，退为顺序流段；缺省 false） */
  readonly warningsActive?: boolean;
  /** 任务运行态（R-e：true 时横幅不可见；缺省由 `task` 段在场推断） */
  readonly isTaskRunning?: boolean;
}

/** composer 之上槽位的段集合（R-e 槽位序——弹层 `above-composer` 形亦在此槽；inline 驱动下 select / confirm 段在此） */
export const ABOVE_SLOT_SEGMENTS: ReadonlySet<FixedSegmentId> = new Set<FixedSegmentId>([
  'banner',
  'todo',
  'task',
  'queue',
  'question-summary',
  'popup',
  'shortcuts',
  'shortcut-hud',
  'overlay',
]);

/** 视图承载段集合（编排层以这三段承载视图栈内非 `'full'` 视图——按栈序逐一对应） */
export const VIEW_SEGMENT_IDS: ReadonlySet<FixedSegmentId> = new Set<FixedSegmentId>([
  'overlay',
  'approval',
  'settings-panel',
]);

/** R-f 触发弹层 `overlay` → `above-composer` 降级的段集合（设计稿 §5.2 R-f 映射表——5 个触发段） */
export const POPUP_DOWNGRADE_TRIGGER_SEGMENTS: ReadonlySet<FixedSegmentId> = new Set<FixedSegmentId>([
  'banner',
  'todo',
  'task',
  'queue',
  'question-summary',
]);

/** 读视图呈现形（缺省 `presentation()` 视为 `'inline'`——与 ViewStack 同律） */
function presentationOf(view: SurfaceView): ViewPresentation {
  return view.presentation?.() ?? 'inline';
}

/** 是否为视图承载段 */
function isViewSegment(segment: FixedSegment): boolean {
  return VIEW_SEGMENT_IDS.has(segment.id);
}

/** 有限非负整数帽（`null` / `Infinity` / 负数归一；负值钳 0） */
function finiteCap(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return Math.max(0, Math.floor(value));
}

/**
 * Centered 对话框宽（设计稿 §5.2 R-c，对位 codex `view_stack.rs:17-22` `dialog_area`）：
 * `(w − 4).max(min(w, 8)).min(72)`——`w − 4` 饱和到 0，与 Rust `saturating_sub` 同值。
 * 编排层量高 Centered 视图时须按本宽量（desired_height 以对话框宽计）。
 */
export function centeredDialogWidth(areaWidth: number): number {
  const width = Math.max(0, Math.floor(areaWidth));
  return Math.min(72, Math.max(Math.min(width, 8), width - 4));
}

/** R-f 门控位集 */
export interface PopupPlacementGates {
  /** 视图栈内有非 `'full'` 底部视图（`'full'` 视图仅供路由与门控，不触发） */
  readonly hasBottomView: boolean;
  /** 转录交互态在场 */
  readonly hasTranscriptInteraction: boolean;
  /** 编辑器失焦 */
  readonly unfocused: boolean;
  /** 任务运行态（true 时横幅不可见——被隐藏的横幅段不触发降级） */
  readonly isTaskRunning?: boolean;
}

/**
 * R-f 弹层三态落位折算（纯函数）：
 * 1. 强制 `'hidden'`：请求 `'hidden'`，或视图栈内有非 `'full'` 底部视图，或
 *    `transcriptInteraction !== null`，或 `options.unfocused === true`；
 * 2. `overlay` 降级：5 个触发段任一可见（height > 0；任务运行期的横幅视同隐藏）在场 →
 *    `'above-composer'`（Codex「History overlays must not clear the status and previews above
 *    this composer」）；7 个不触发段不动；
 * 3. 其余按声明值直通（inline 的 `overlay → above-composer` 折算归驱动，§6.2）。
 */
export function resolvePopupPlacement(
  requested: PopupPlacement,
  segments: readonly FixedSegment[],
  gates: PopupPlacementGates,
): PopupPlacement {
  if (requested === 'hidden') return 'hidden';
  if (gates.hasBottomView || gates.hasTranscriptInteraction || gates.unfocused) return 'hidden';
  if (requested === 'overlay') {
    const triggered = segments.some(
      (seg) =>
        seg.height > 0 &&
        POPUP_DOWNGRADE_TRIGGER_SEGMENTS.has(seg.id) &&
        !(seg.id === 'banner' && gates.isTaskRunning === true),
    );
    if (triggered) return 'above-composer';
  }
  return requested;
}

/** composer 之下须为视图让位预留的恒保段集合（R-i「状态行恒保底」+ R29 审批恒保底族 + ask 提示行恒保不截；
 * 低段 tool / jobs 按梯序在编辑器之后让位——area 短于段总高时不得挤掉编辑器，冷读甲 ⑦） */
export const RESERVED_BELOW_SEGMENTS: ReadonlySet<FixedSegmentId> = new Set<FixedSegmentId>([
  'ask',
  'status',
  'approval',
]);

/**
 * 低段集合（R-i「低段先缩后隐」——area 短于顺序流高的退化路径里自流尾逆序先让：
 * todo 面板 / 排队预览 / 工具进度面板 / 后台任务面板）。
 */
export const LOW_YIELD_SEGMENT_IDS: ReadonlySet<FixedSegmentId> = new Set<FixedSegmentId>([
  'todo',
  'queue',
  'tool',
  'jobs',
]);

/**
 * 底部区顺序流高（供 B6 `OwnedRoot` 锚底取 `bottomHeight = min(flowHeight, region.height − 1)`，
 * 再受底部区上限约束）——与 `BottomArea.layout` **同一流遍历单源**（冷读甲 ①：横幅门控隐藏、
 * 弹层 `overlay` / `hidden` 出流、对话框出流、composer 被视图替换时 editor 出流、`maxHeight`
 * 夹紧 editor 一并在内；视图栈形下与 `layout()` 顺序流实占高逐行相等）。
 */
export function bottomFlowHeight(input: BottomAreaInput): number {
  return new BottomArea(input).flowHeight();
}

/** 段矩形并入并集（相邻段行连续时并集即连续矩形） */
function union(a: Region | null, b: Region): Region {
  if (a === null) return b;
  const row = Math.min(a.row, b.row);
  const col = Math.min(a.col, b.col);
  return {
    row,
    col,
    width: Math.max(a.col + a.width, b.col + b.width) - col,
    height: Math.max(a.row + a.height, b.row + b.height) - row,
  };
}

/** 矩形清底（对位 ratatui `Clear`——逐格写缺省空格；覆画层自带的底色带随后覆盖） */
function clearRegion(buffer: CellBuffer, region: Region): void {
  for (let r = 0; r < region.height; r++) {
    for (let c = 0; c < region.width; c++) {
      buffer.setCell(region.row + r, region.col + c, ' ', EMPTY_STYLE);
    }
  }
}

/**
 * 底部区几何单源与渲染协调件（每帧一构——输入全只读，无跨帧态）。
 * `layout(area)` 纯计算零写出；`render(buffer, area)` = 落位 + 直渲，返回同一 `BottomLayout`。
 */
export class BottomArea {
  private readonly fixed: FixedLayout;
  private readonly options: SurfaceOptions;
  private readonly stackViews: readonly SurfaceView[];
  private readonly viewSegments: readonly FixedSegment[];
  private readonly transcriptInteraction: TranscriptInteraction | null;
  private readonly warningsActive: boolean;
  private readonly isTaskRunning: boolean;
  private readonly placement: PopupPlacement;

  constructor(input: BottomAreaInput) {
    this.fixed = input.layout;
    this.options = input.options;
    const stack = input.stack ?? EMPTY_BOTTOM_STACK;
    this.transcriptInteraction = input.transcriptInteraction ?? null;
    this.warningsActive = input.warningsActive === true;
    // 任务运行态：显式位优先，缺省由 task 段在场推断（任务状态行忙态在场闲态离场）
    this.isTaskRunning =
      input.isTaskRunning === true || input.layout.segments.some((seg) => seg.id === 'task' && seg.height > 0);
    // 非 `'full'` 视图（与编排层承载段按序拉链——`'full'` 视图不进底部区几何，R-d）
    this.stackViews = stack.contents.filter((view) => presentationOf(view) !== 'full');
    this.viewSegments = input.layout.segments.filter(isViewSegment);
    this.placement = resolvePopupPlacement(input.options.popupPlacement, input.layout.segments, {
      hasBottomView: this.stackViews.length > 0,
      hasTranscriptInteraction: this.transcriptInteraction !== null,
      unfocused: input.options.unfocused === true,
      isTaskRunning: this.isTaskRunning,
    });
  }

  /** 本帧栈顶非 `'full'` 视图（无则 null） */
  private topView(): SurfaceView | null {
    return this.stackViews.length > 0 ? this.stackViews[this.stackViews.length - 1]! : null;
  }

  /** 栈顶非 `'full'` 视图的承载段（无则 null） */
  private topViewSegment(): FixedSegment | null {
    return this.viewSegments.length > 0 ? this.viewSegments[this.viewSegments.length - 1]! : null;
  }

  /**
   * 对话框判定（R-c）：栈顶视图呈现 `centered`、承载段在场、且非警告视图在场
   * （codex `mod.rs:2476-2480` `!warnings_active()` 闸——警告在场时退为顺序流段）。
   */
  private dialogSegment(): FixedSegment | null {
    if (this.warningsActive) return null;
    const top = this.topView();
    if (top === null || presentationOf(top) !== 'centered') return null;
    return this.topViewSegment();
  }

  /**
   * 替换 composer 的 Inline 视图段判定（R-b + 2026-12-13 设置选择器贴底化批）：
   * - owned（`ownsScreen`）：全部栈顶 `inline` 视图替换 composer（Centered 对话框在场时
   *   其前序 `inline` 视图作降档背景占据 composer 位，R-c）；
   * - inline（`!ownsScreen`）：仅声明 `fixedSlot(): 'settings-panel'`（或承载段为
   *   `'settings-panel'`）的贴底设置面板替换编辑器槽位，运行期模态（`overlay` / `approval`）
   *   维持既有编辑器上方 / 底栈带段位不变（07 篇 L220 ①）。
   */
  private composerViewSegment(): FixedSegment | null {
    const top = this.topView();
    if (top === null) return null;
    const presentation = presentationOf(top);
    const topSeg = this.topViewSegment();
    const isSettingsPanel = viewFixedSlotOf(top) === 'settings-panel' || topSeg?.id === 'settings-panel';
    if (this.options.ownsScreen !== true) {
      return isSettingsPanel && presentation === 'inline' ? topSeg : null;
    }
    if (presentation === 'inline') return topSeg;
    if (presentation === 'centered' && !this.warningsActive && this.stackViews.length >= 2) {
      const below = this.stackViews[this.stackViews.length - 2]!;
      // 前序视图须为 Inline（codex view_stack 递归同形——期 1 只认一层）
      if (presentationOf(below) !== 'inline') return null;
      return this.viewSegments.length >= 2 ? this.viewSegments[this.viewSegments.length - 2]! : null;
    }
    return null;
  }

  /**
   * 顺序流段发生器（`layout()` 与 `flowHeight()` 的单源——四处改流与编辑器帽夹紧在此一并裁决）：
   * 1. 横幅门控（R-e）：任务运行或视图栈非空时隐；
   * 2. 弹层出流：`hidden` 零高零画；`overlay` 悬浮覆画不占布局；
   * 3. 对话框出流（居中覆画——背景不含它）；
   * 4. composer 被视图替换时 editor 段出流（草稿不销毁——只不呈现）；
   * 5. `maxHeight` 有限时 editor 段按帽夹紧（R-g）。
   */
  private *flowSegments(): Generator<{ readonly segment: FixedSegment; readonly desired: number }> {
    const composerViewSeg = this.composerViewSegment();
    const dialogSeg = this.dialogSegment();
    const maxEditorHeight = finiteCap(this.options.maxHeight);
    for (const seg of this.fixed.segments) {
      // 横幅门控（R-e）：任务运行或视图栈非空时不可见
      if (seg.id === 'banner' && (this.isTaskRunning || this.stackViews.length > 0)) continue;
      // 弹层出流：hidden 零高零画；overlay 悬浮覆画不占布局
      if (seg.id === 'popup' && this.placement !== 'above-composer') continue;
      // 对话框出流（居中覆画——背景不含它）
      if (dialogSeg !== null && seg === dialogSeg) continue;
      // composer 被视图替换：editor 段出流（草稿不销毁——只不呈现）
      if (composerViewSeg !== null && seg.id === 'editor') continue;
      let desired = seg.height;
      if (seg.id === 'editor' && maxEditorHeight !== null) desired = Math.min(desired, maxEditorHeight);
      if (desired > 0) yield { segment: seg, desired };
    }
  }

  /** 顺序流高（视图栈形下与 `layout()` 的顺序流实占高逐行相等——B6 `OwnedRoot` 锚底取值位） */
  flowHeight(): number {
    let flow = 0;
    for (const { desired } of this.flowSegments()) flow += desired;
    return flow;
  }

  /**
   * 几何落位（纯计算零写出，绝不调用任何 `measure()`）：顺序流 = 段序原样，改流与帽夹紧
   * 见 `flowSegments()`；弹层 `overlay` 形另算矩形于 `composer.row - height` 起受
   * `overlayTop` 钳制、宽同 composer。段高超出 `area` 底界即截断（≤ 0 不落位）。
   */
  layout(area: Region): BottomLayout {
    const composerViewSeg = this.composerViewSegment();
    const dialogSeg = this.dialogSegment();
    // 退化路径（area 短于顺序流高——仅极小屏或编排预算与 area 失配可达）：低段先让（R-i
    // 「状态行恒保底 > 编辑器 > 低段先缩后隐」）——自流尾逆序把低段（todo / queue / tool / jobs）
    // 削至填补缺口为止，恒保段与编辑器不受此削（冷读甲 ⑦）；area 不短时零削——inline 逐字节等价不变。
    // 射界如实（二轮终审说明 1 / 2）：本路径只在「缺口可由低段让尽」的形里守住 R-i 序——缺口大过
    // 低段总高时，下方顺序落位的余量夹紧（composer 夹「余量 − 恒保段」、其余段夹「余量 − 待落
    // 恒保段」）会让编辑器对弹层 / overlay 等非恒保 above 段让位、多个恒保段相互也会挤（如
    // 审批层把状态行挤出屏）；两模式的设计形均不可达（inline 的 area 恒等段总高；owned 的
    // 接线对端要求 area 高等流高——见 B6 接线对端 c），真落入即编排层违约，不为该形立序
    const items: { segment: FixedSegment; desired: number }[] = [...this.flowSegments()];
    let shortfall = items.reduce((sum, item) => sum + item.desired, 0) - Math.max(0, area.height);
    for (let i = items.length - 1; i >= 0 && shortfall > 0; i--) {
      const item = items[i]!;
      if (!LOW_YIELD_SEGMENT_IDS.has(item.segment.id)) continue;
      const cut = Math.min(item.desired, shortfall);
      item.desired -= cut;
      shortfall -= cut;
    }
    // composer 之下的保留行（恒保段 ask / status / approval 之和，扣除改流的 composer 承载段
    // 与对话框）——composer 矩形「夹 area 余量」的余量即 area 高扣此保留（footer / 状态行 /
    // 审批底栈带不因视图量高被挤掉，R-b「所存量高夹 area 余量」）；低段 tool / jobs 按梯序
    // 在编辑器之后让位、不入保留（R-i，冷读甲 ⑦）。
    // 位置感知（B6 owned 接线最小加法）：只计 composer 槽位**之后**的恒保段——owned 下 ask
    // 提示行按 R29 Codex 序迁编辑器上方后不再属「之下」（否则 composer 被多夹一行、常态落
    // 退化路径）；inline 段序 ask 恒在编辑器之后，逐值不变（零字节变）
    const isReservedBelow = (seg: FixedSegment): boolean =>
      RESERVED_BELOW_SEGMENTS.has(seg.id) && seg !== composerViewSeg && seg !== dialogSeg;
    const composerIdx = items.findIndex((item) => item.segment === composerViewSeg || item.segment.id === 'editor');
    const reservedBelow = items.reduce(
      (sum, item, idx) => (idx > composerIdx && isReservedBelow(item.segment) ? sum + item.desired : sum),
      0,
    );
    const placements: BottomSegmentPlacement[] = [];
    let above: Region | null = null;
    let composer: Region | null = null;
    let status: Region | null = null;
    let footer: Region | null = null;
    let popup: Region | null = null;
    let cursorRow = area.row;
    const limit = area.row + Math.max(0, area.height);
    const emit = (segment: FixedSegment, desiredHeight: number): Region | null => {
      if (desiredHeight <= 0) return null;
      const height = Math.min(desiredHeight, limit - cursorRow);
      if (height <= 0) return null;
      const region: Region = { row: cursorRow, col: area.col, width: area.width, height };
      cursorRow += height;
      placements.push({ segment, region });
      return region;
    };
    // 顺序落位：composer 夹「area 余量 − composer 之下恒保段」；其余非恒保段不得吃掉
    // 其后恒保段的行（pendingReserved = 尚未落位的 composer 之下恒保段高之和）。
    // PR-B 乙路 F2：扣减与 reservedBelow 统计同口径，须门控 `idx > composerIdx`——owned 下
    // 位于编辑器上方的 ask 不得误扣下方状态行保留额，并按 `idx < composerIdx` 归入 above 槽
    let pendingReserved = reservedBelow;
    for (let idx = 0; idx < items.length; idx++) {
      const { segment: seg, desired: wanted } = items[idx]!;
      if (idx > composerIdx && isReservedBelow(seg)) pendingReserved -= wanted;
      const isComposer = seg === composerViewSeg || seg.id === 'editor';
      let desired = wanted;
      if (isComposer) desired = Math.min(desired, Math.max(0, limit - cursorRow - reservedBelow));
      else if (pendingReserved > 0) desired = Math.min(desired, Math.max(0, limit - cursorRow - pendingReserved));
      const region = emit(seg, desired);
      if (region === null) continue;
      if (isComposer) {
        composer = region;
      } else if (ABOVE_SLOT_SEGMENTS.has(seg.id) || (composerIdx >= 0 && idx < composerIdx)) {
        above = union(above, region);
      } else {
        // composer 之下：status 段单独记（高即 budget.status 1..2，不含 jobs 行 3）；底栈带末段随流末更新
        if (seg.id === 'status') status = region;
        footer = region;
      }
    }
    if (this.placement === 'above-composer') {
      popup = placements.find((p) => p.segment.id === 'popup')?.region ?? null;
    } else if (this.placement === 'overlay' && composer !== null) {
      const popupSeg = this.fixed.segments.find((seg) => seg.id === 'popup');
      if (popupSeg !== undefined && popupSeg.height > 0) {
        // 覆画顶界受 overlayTop 钳制（缺省 0 = 帧缓冲顶——可越出底部区上沿覆画已绘转录行；
        // 对位 codex chat_composer.rs:4756 `composer_rect.y.saturating_sub(options.overlay_top)`）；
        // overlayTop 向下取整（矩形行号恒整数——冷读甲 ⑧），非有限值视同缺省 0；
        // 高过可用行即夹至可用行，不足 1 行不画
        const rawTop = this.options.overlayTop ?? 0;
        const top = Number.isFinite(rawTop) ? Math.max(0, Math.floor(rawTop)) : 0;
        const height = Math.min(popupSeg.height, Math.max(0, composer.row - top));
        if (height > 0) popup = { row: composer.row - height, col: composer.col, width: composer.width, height };
      }
    }
    let dialog: Region | null = null;
    if (dialogSeg !== null) {
      const width = centeredDialogWidth(area.width);
      const height = Math.min(dialogSeg.height, Math.max(0, area.height));
      if (width > 0 && height > 0) {
        dialog = {
          row: area.row + Math.floor((area.height - height) / 2),
          col: area.col + Math.floor((area.width - width) / 2),
          width,
          height,
        };
      }
    }
    const top = this.topView();
    const cursorHost: BottomCursorHost =
      top !== null ? 'view' : this.transcriptInteraction !== null ? 'footer' : composer !== null ? 'composer' : 'none';
    return {
      area,
      above,
      composer,
      popup,
      status,
      footer,
      dialog,
      effectivePopupPlacement: this.placement,
      cursorHost,
      isDialogBackdrop: dialog !== null,
      topViewPresentation: top === null ? null : presentationOf(top),
      placements,
    };
  }

  /**
   * 渲染：`layout()` 落位 → 顺序流逐段直渲 → overlay 弹层清底覆画 → 对话框清底居中覆画 →
   * R-h 光标裁决。返回同一 `BottomLayout`（帧合成 / 鼠标命中复用）。
   *
   * `setMaxHeight` 统一注入（R-g 落位侧）：视图承载段落位前按**可用高度余量**注入——仅当
   * `area` 余量把矩形夹到编排层所存量高之下（`region.height < segment.height`）时注入夹紧值；
   * 矩形恰等量高时不覆写——编排层量高前已注入的帽是面板窗口化的依据（fx2-B），落位期再写
   * 量高会令窗行与量高漂移（SelectPanel 以帽定窗行数），且破坏 inline 逐字节等价。
   * 对话框在场：背景流画完后清光标声明——光标归对话框（R-c）。
   */
  render(buffer: CellBuffer, area: Region): BottomLayout {
    const plan = this.layout(area);
    const top = this.topView();
    for (const { segment, region } of plan.placements) {
      if (isViewSegment(segment)) {
        const view = this.stackViews[this.viewSegments.indexOf(segment)];
        if (view !== undefined && region.height < segment.height) view.setMaxHeight?.(region.height);
      }
      segment.render(buffer, region);
    }
    if (plan.popup !== null && this.placement === 'overlay') {
      // 覆画前清底（擦除底层转录已绘字符与样式——开合不改转录几何）
      clearRegion(buffer, plan.popup);
      this.fixed.segments.find((seg) => seg.id === 'popup')?.render(buffer, plan.popup);
    }
    const dialogSeg = this.dialogSegment();
    if (plan.dialog !== null && dialogSeg !== null) {
      buffer.clearCursor(); // 光标归对话框——背景面（composer / 前序视图）的声明不外溢
      if (top !== null && plan.dialog.height < dialogSeg.height) top.setMaxHeight?.(plan.dialog.height);
      clearRegion(buffer, plan.dialog);
      dialogSeg.render(buffer, plan.dialog);
    }
    // R-h 光标三问：视图栈顶声明 → 用之（不动）；转录交互态 → composer 让位 footer
    // （`cursorColumn` 在场投影到 footer 首行——期 2 查找态；期 1 离底态无交互 footer 即隐光标）。
    // 投影列钳 footer 右缘、footer 零宽不声明（CellGrid.setCursor 不查界——越界列会被
    // 发射层直写终端，冷读甲 ②）
    if (plan.cursorHost === 'footer') {
      const column = this.transcriptInteraction?.cursorColumn;
      if (plan.footer !== null && column !== undefined && plan.footer.width > 0) {
        const col = Math.min(plan.footer.col + Math.max(0, column), plan.footer.col + plan.footer.width - 1);
        buffer.setCursor(plan.footer.row, col);
      } else {
        buffer.clearCursor();
      }
    } else if (plan.cursorHost === 'none') {
      buffer.clearCursor();
    }
    return plan;
  }
}
