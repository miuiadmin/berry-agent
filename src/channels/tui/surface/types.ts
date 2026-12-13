/**
 * 屏幕模型无关的呈现层契约（tui-screen 总体设计 §2.1 / §2.3 / §2.4 / §2.5 / §5.2——B3 契约先行）。
 *
 * 分层边界：
 * - 本目录（`src/channels/tui/surface/`）为呈现组件层，不感知任何驱动实现
 *   （`InlineDriver` / `OwnedDriver`）存在，仅通过 `SurfaceOptions` 声明值与
 *   `Renderable` 两段协议表达布局与呈现；
 * - 编排层 `layoutFixed()` 每帧统一量高一次产出不可变 `FixedLayout`，`BottomArea`
 *   与两驱动 blitter 只按段列表落位、绝不再自量高（§2.5-1 单次量高契约）；
 * - `OverlayContent` / `OverlayHandle` 收口定义于本件并由 `overlay/overlay.ts`
 *   原样再出，避免 `surface/` 与 `overlay/` 之间产生循环依赖，同时保证全部既有
 *   调用方零破坏。
 */
import type { CellBuffer, InputEvent, Region, Renderable } from '../../engine/index.js';
import type { TranscriptBlock } from '../backend/transcript.js';

/* ---------------- 视图呈现 / 完成 / 弹层落位词表 ---------------- */

/**
 * 视图呈现形（§5.2 R-b / R-c / R-d）：
 * - `inline`：底部区内联视图（owned 替换 composer，inline 按段排布；缺省呈现形）；
 * - `centered`：在底部区（含前序视图或 composer 为背景）中央叠画的对话框；
 * - `full`：脱离底部区几何（owned 同屏换根 / inline 1049 往返；入 `ViewStack` 仅供路由与门控）。
 */
export type ViewPresentation = 'inline' | 'centered' | 'full';

/**
 * 视图完成态（§5.2 R-b）：
 * - `active`：仍在交互中（缺省态）；
 * - `accepted`：已确认完成（`ViewStack.routeEvent` 尾自动弹栈）；
 * - `cancelled`：已取消结束（`ViewStack.routeEvent` 尾自动弹栈）。
 */
export type ViewCompletion = 'active' | 'accepted' | 'cancelled';

/**
 * 补全弹层落位策略（§5.2 R-f / §6.1）：
 * - `above-composer`：编辑器上方占位（inline 缺省；owned 下 composer 之上存在内容时降级至此）；
 * - `overlay`：悬浮覆画于已绘转录行之上（owned 缺省，不改转录几何）；
 * - `hidden`：零高度零画出、保留 query 与选中（栈非空 / 转录交互态 / 失焦）。
 */
export type PopupPlacement = 'above-composer' | 'overlay' | 'hidden';

/* ---------------- 屏幕模型声明选项 ---------------- */

/**
 * 组件层感知屏幕模型的唯一声明通道（§2.1 / §6.1 / §6.2）：
 * 全为只读声明值，驱动层按屏幕形态折算后下发，组件层不得反向探查驱动实例。
 */
export interface SurfaceOptions {
  /** 是否全屏独占（owned = true；inline = false） */
  readonly ownsScreen: boolean;
  /** 补全弹层落位策略 */
  readonly popupPlacement: PopupPlacement;
  /** 鼠标事件在当前屏幕形态下是否可达（inline 恒 false；owned 期 1 主屏态 false、full 视图按标志开） */
  readonly mouseReachable: boolean;
  /**
   * 编辑器高度上限（设计稿 §2.1 / §6.2 / R69）：
   * - inline：`null`（无显式帽，仅受固定区牺牲梯钳制）；
   * - owned：`min(rows, max(8, floor(rows * 2 / 3)))`。
   */
  readonly maxHeight: number | null;
  /** 状态行是否分立为独立两行形（裁定 3：两模式恒 false，V-4 三行栈两模式共享） */
  readonly separateStatusLine: false;
  /** owned 下弹层 `overlay` 可覆画的顶行下界（可选，防覆画越过转录区顶） */
  readonly overlayTop?: number;
  /** 编辑器失焦降档标记（可选，默认 false） */
  readonly unfocused?: boolean;
  /** owned 下转录区与底部区之间是否存在 1 行 gap（可选，默认 false） */
  readonly composerGap?: boolean;
}

/* ---------------- 浮层与视图栈协议 ---------------- */

/** 浮层内容协议：可渲染 + 可吃键（占焦模态件的两面） */
export interface OverlayContent extends Renderable {
  /** 键 / 文本 / IME / 粘贴 / 鼠标事件分发（返回是否消费——在模态栈内未消费也不穿透） */
  handleEvent(event: InputEvent): boolean;
  /**
   * 收屏 / 出栈通知钩（07 §4.1 2026-09-23 定形——opt-in）：
   * 外部收屏路或视图自动弹栈收口时单源调用，供视图清算在飞异步编舞与悬垂状态；
   * 缺省无钩零行为变化。
   */
  onClosed?(): void;
  /**
   * ctrl+c 结算钩（R26 ③——07 §4.1 L252）：
   * 视图栈顶模态先消费 ctrl+c——返 `'handled'` 表示已结算在身交互；
   * 返 `'not-handled'` 或缺席表示模态不处理 ctrl+c，交路由层继续判中断或退出。
   */
  onInterruptKey?(): 'handled' | 'not-handled';
}

/** 浮层 / 视图句柄（主屏视图栈与副屏共用同形接口） */
export interface OverlayHandle {
  /** 关层 / 出栈（幂等；非栈顶亦可按句柄定位移除） */
  close(): void;
  /** 已关态 */
  readonly closed: boolean;
  /**
   * 请求重画在场视图（B3 扩充——可选，保持既有句柄构造位向后兼容）：
   * 视图内部异步状态变更后经本钩通知宿主 / 驱动请帧；已关层后调用为静默 no-op。
   */
  requestRepaint?(): void;
}

/**
 * 视图固定区槽位声明（2026-12-13 设置选择器贴底化批——单源声明位，供 `BottomArea` 与
 * 编排层 `layoutFixed()` 识别，不反向依赖 `panels/`）：
 * - `'overlay'`：常规模态浮层（缺省；inline 居编辑器上方、owned 替换 composer）；
 * - `'approval'`：审批面板（inline 居底栈带状态行之下、owned 替换 composer）；
 * - `'settings-panel'`：贴底设置面板（五枚设置选择器专用——双转录模式统一占编辑器槽位
 *   替换编辑器、草稿保留、仅在场期解除 owned 三分之二上限夹紧）。
 */
export type ViewFixedSlot = 'overlay' | 'approval' | 'settings-panel';

/**
 * 泛化视图协议（扩展 `OverlayContent`——既有 `OverlayContent` 零改造即可兼容）：
 * 新增呈现形 `presentation()`、自动完成弹栈 `completion()`、固定区槽位 `fixedSlot()`
 * 与统一高帽注入 `setMaxHeight()`。
 */
export interface SurfaceView extends OverlayContent {
  /** 视图呈现形（缺省视为 `'inline'`） */
  presentation?(): ViewPresentation;
  /** 视图完成态（缺省视为 `'active'`；变为 `'accepted'` 或 `'cancelled'` 时自动弹栈） */
  completion?(): ViewCompletion;
  /** 固定区槽位声明（缺省视为 `'overlay'`；`'approval'` = 底栈带；`'settings-panel'` = 贴底设置面板） */
  fixedSlot?(): ViewFixedSlot;
  /** 可用高帽注入（取代旧 `ViewportCapAware`，供 `BottomArea` 与编排层统一按余量注入） */
  setMaxHeight?(maxHeight: number): void;
  /** 终端总行数注入（可选——供 `/model` 等随终端高度动态计算可见行帽的视图在场期随 resize 重算） */
  setViewportRows?(rows: number): void;
}

/**
 * 读视图固定区槽位声明（声明位分诊单源）：只认 `'approval'` / `'settings-panel'` 两类
 * 显式声明，其余（含缺席或未识别值）一律归 `'overlay'` 常规段。
 */
export function viewFixedSlotOf(view: SurfaceView): ViewFixedSlot {
  const slot = view.fixedSlot?.();
  if (slot === 'approval' || slot === 'settings-panel') return slot;
  return 'overlay';
}

/* ---------------- 转录源与交互态轻量契约 ---------------- */

/** 转录呈现态（owned 下 `ctrl+t` 切换：compact 折叠预览 / detailed 全量展开，§2.4） */
export type TranscriptPresentation = 'compact' | 'detailed';

/**
 * 转录行源快照（`ScreenDriver.present` / `repaint` / `handleResize` 统一入参，§2.3）：
 * 封装当前帽内块快照与历史裁块累计偏移，供 `InlineDriver` 与 `OwnedDriver` 共用。
 */
export interface TranscriptRowSource {
  /** 当前帽内转录块列表（末块可为 streaming 活槽） */
  readonly blocks: readonly TranscriptBlock[];
  /** 首块之前的历史裁块累计（绝对块位对账偏移——对应 `transcript.trimmedBlockCount`） */
  readonly offset: number;
  /** 主题修订号（可选——换装递增，供 owned 块级 layout cache 按修订逐出，§8.8 R111） */
  readonly themeRevision?: number;
  /** 当前转录呈现态（可选，缺省 `'compact'`） */
  readonly presentation?: TranscriptPresentation;
}

/** 转录交互态分类（期 1 为 `'scrolled'` 离底浏览；期 2 扩展 `'selecting'` / `'searching'`） */
export type TranscriptInteractionKind = 'scrolled' | 'selecting' | 'searching';

/**
 * 转录交互态快照（`ScreenDriver.transcriptInteraction` 观测面，§2.3 / §5.1）：
 * inline 恒为 `null`；owned 在底随（follow）态为 `null`，离底浏览、选区或查找在场时非空。
 */
export interface TranscriptInteraction {
  /** 当前交互态类别 */
  readonly kind: TranscriptInteractionKind;
  /** 可选 footer 提示文本（查找输入或离底提示等，供 `BottomArea` 渲染） */
  readonly footerText?: string;
  /** 可选 footer 光标列（查找态等交互型 footer 声明光标落位） */
  readonly cursorColumn?: number;
}

/* ---------------- 固定区不可变段布局契约 ---------------- */

/**
 * 固定区段语义标识（§5.2 R-e 完整段词汇）：
 * 供 `BottomArea` 区分 composer 之上 / 之下槽位、弹层降级映射（R-f）与审批面板按模式分诊（§5.3）。
 */
export type FixedSegmentId =
  | 'banner'
  | 'todo'
  | 'task'
  | 'queue'
  | 'question-summary'
  | 'popup'
  | 'shortcuts'
  | 'shortcut-hud'
  | 'overlay'
  | 'settings-panel'
  | 'editor'
  | 'ask'
  | 'tool'
  | 'status'
  | 'approval'
  | 'jobs';

/**
 * 固定区已量高单段（§2.5-1 单次量高契约）：
 * 编排层 `layoutFixed()` 经 measure + `allocateFixedBudget` 敲定高度后产出；
 * `BottomArea` 与两 blitter 只按 `height` 落位并调用 `render(buffer, region)`，
 * 绝不再量高（天然兼容 `Renderable` 实例与纯渲染闭包，无需为闭包段伪造空 `measure()`）。
 */
export interface FixedSegment {
  /** 段语义标识 */
  readonly id: FixedSegmentId;
  /** 本段分配高度（行数，非负整数；0 表示隐藏不占位） */
  readonly height: number;
  /** 逐段直渲回调：在指定行区间写入 CellBuffer（含组件光标声明） */
  readonly render: (buffer: CellBuffer, region: Region) => void;
  /** 本段是否为本帧光标宿主（可选——光标三问裁决标记） */
  readonly cursorOwner?: boolean;
}

/**
 * 固定区不可变段布局（`layoutFixed()` 产出、`ScreenDriver.setFixedLayout` 入参，§2.5-1）：
 * 两模式 blitter 共用的唯一布局真源。
 */
export interface FixedLayout {
  /** 编排层量高所依据的列宽 */
  readonly columns: number;
  /** 按展示序排列的已量高不可变段列表 */
  readonly segments: readonly FixedSegment[];
  /** 全部段分配高度之和 */
  readonly total: number;
  /** 可选光标宿主段标识（多段声明 `cursorOwner: true` 时按末次为准；无声明时缺席） */
  readonly cursorHost?: FixedSegmentId;
}

/**
 * 构造不可变 `FixedLayout`：防御性拷贝段列表、将负高钳至 0、汇总 `total` 并按末次为准派生 `cursorHost`。
 */
export function createFixedLayout(columns: number, segments: readonly FixedSegment[]): FixedLayout {
  const safeColumns = Math.max(0, Math.floor(columns));
  const copied: FixedSegment[] = [];
  let total = 0;
  let cursorHost: FixedSegmentId | undefined;
  for (const seg of segments) {
    const height = Math.max(0, Math.floor(seg.height));
    copied.push(height === seg.height ? seg : { ...seg, height });
    total += height;
    if (height > 0 && seg.cursorOwner === true) {
      cursorHost = seg.id;
    }
  }
  return cursorHost !== undefined
    ? { columns: safeColumns, segments: copied, total, cursorHost }
    : { columns: safeColumns, segments: copied, total };
}
