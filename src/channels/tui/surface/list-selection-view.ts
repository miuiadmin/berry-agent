/**
 * 统一选择列表（`ListSelectionView`——tui-screen 总体设计 §2.2 / §5.2 R-b / R-c /
 * §5.4 / §6.3 / §9.1，B7；契约真源 = 07 篇 L211〔2026-12-03 3d 规范先行 R165–R171〕
 * 批注、L467〔3c R84 / 3d R168〕与 L368〔R171〕）。
 *
 * 屏幕模型无关的呈现组件层：只认 `Renderable` 两段协议（量高 / 落位）与
 * `SurfaceView` 声明位（`presentation()` / `completion()` / `setMaxHeight()`），
 * 不 import `drivers/**`——inline 下由编排层以段承载（`BottomArea` 落位）、owned 下
 * 替换 composer（R-b）或居中对话框（R-c）。对偶 codex
 * `codex-rs/tui/src/bottom_pane/list_selection_view.rs` / `selection_popup_common.rs` /
 * `selection_picker_layout.rs` / `selection_tabs.rs` / `view_stack.rs`。
 *
 * 契约要点（编号随规范 R 项）：
 * - **R165 行形与描述列**：`autoNumberShortcuts`（缺省 true）——不可搜索选择器行前缀
 *   `{›|空格} {n}. `，n 仅对启用非子项递增，禁用 / 子项与第 10 行起等宽空槽；数字键
 *   `1`–`9` 直达（key / kitty text 双轨）；当前项后缀 ` (current)` 并入名称列；描述列经
 *   `fitDescColumn`（max 名称宽 + 2、帽 70%、`AutoAllRows` 列宽模式）——`fitRowSegments`
 *   右对齐制在选择器位退役；`SelectionRowDisplay` 缺省 `Wrapped`（描述续行对齐描述列）、
 *   `SingleLine` 供大清单；`SelectionDescriptionLayout` 三档 `Columns` /
 *   `HideWhenNarrow{24}` / `SelectedBelowWhenNarrow{24}`（末档窄窗命中时所选条目描述落
 *   页脚说明位、与视图 `footerNote` 上下并显——2026-12-13 设置选择器贴底化批）；
 *   `hideNumberingOverNine`（仅五枚贴底设置面板启用）——可编号启用项数 `> 9` 时全表
 *   去编号、不留槽宽、数字直达关闭；
 * - **R166 搜索三分与粘贴规范化**：`searchMode: 'none' | 'immediate' | { onDemand }`；
 *   搜索激活后才去编号；搜索行恒占列表上方 1 行；OnDemand 态 Esc 仅退搜索、Enter 接受
 *   当前行；过滤保留原选中、空结果 Enter 取消；`normalizePastedQuery` 接入 paste 事件轨；
 *   查询非空时仅保留其下有命中条目的所属最近前序分组头（零命中零分组头）；
 * - **R168 Chrome、8 行帽与让位序**：`headerGap` 缺省 1、标题与条目 2 列缩进（panel
 *   surface 在场时的 inset）、头部裁切留 1 行 `[… N 行]` dim；条目超视口时上下指示位
 *   各 1 行恒预留（滚动高度稳定——仅画隐藏侧 `↑`／`↓`，accent 派生，`moreHint` 计数文案
 *   保留）；**溢出 = 条目数超内帽 或 折行视觉行高放不进行区**（Wrapped 档量高按折行
 *   实高可超 8——measure／render／翻页步幅同一分配函数 `allocateAreas`）；让位序
 *   `页脚 → header_gap → tab_gap → side → rows`；页脚 `footerHint`（两段着色 + 整段
 *   让位）与 `footerNote` 两位；`maxVisibleRows = 8` 缺省（外硬帽 `setMaxHeight` 与内
 *   8 行软帽取小；`full` 长清单查看器以 `maxVisibleRows: null` 声明不受此帽；大清单
 *   `reserveResultRows`）；
 * - **R169 次要动作、显式确认与居中确认弹层**：行级 `secondaryAction?`（选中行页脚
 *   自动拼、装配期冲突校验 warn 报错——列表键面 / 互斥 / 数字直达 / 行快捷键字母 /
 *   按需搜索激活键五类遮蔽面）、`requireExplicitConfirmation?`（快捷键只移光标
 *   不执行）、`displayShortcut?`（编号面 ` (` 素色 + 键名键帽 bold + `)`——codex
 *   `append_shortcut` 定形）、`childLabel?`、`categoryTag?`；`confirmation()` 工厂声明
 *   `presentation: 'centered'`、叠在保留的父视图之上仅栈顶接输入、预选安全项 Cancel
 *   （对话框几何归 `BottomArea`——`centeredDialogWidth`）；
 * - **R170 `tabs` 面**：`tabs` / `initialTabId` / `searchItems` 与共享 `renderTabBar`
 *   （活动项填充 + bold、两端 `‹`／`›` 滑窗、`←`／`→` 与 `ctrl+h`／`ctrl+l` 切 tab
 *   清搜索重置滚动、tab 专属头与页脚）；
 * - **R171 `sideContent`**：`{ fixed: n } | 'half'` 宽屏右侧并排（侧栏 ≥
 *   `sideContentMinWidth` 且列表 ≥ 40，间隙 2）与窄屏下方堆叠——阈值由构造选项给
 *   （首个消费位 `/theme` 的 44 归 B8 接线定值）。
 *
 * 呈现声明：`presentation()` 缺省 `'inline'`；`completion()` 在选定 / 取消后返
 * `'accepted'` / `'cancelled'`（承接 B3 `ViewStack.routeEvent` 自动弹栈——ask 结算由
 * 编排层关层时 `handleEvent` 内同步 close 令 `top.closed` 先立，自动弹栈不二次触发：
 * 「不双关、不双结」不变量）。
 *
 * 零依赖驱动：不 import `drivers/**`；选中形复用 panel-chrome 单源（Wave 1b
 * `selectionBg` 三档降级链〔16 档回退反显加粗〕、`› ` 前缀 `CURSOR_MARK`、
 * `activeRowStyleOf` / `paintSelectionRow`）。
 */
import type { CellBuffer, CellStyle, InputEvent, Region, Renderable } from '../../engine/index.js';
import {
  ellipsize,
  sanitizeDisplayText,
  splitGraphemes,
  stringWidth,
  truncateToWidth,
  wrapGraphemes,
  wrapText,
} from '../../engine/index.js';
import type { ResolvedTheme } from '../theme/index.js';
import { DEFAULT_THEME, selectionFgOn } from '../theme/index.js';
import { keyEventToBinding } from '../keys/registry.js';
import { listActionOf } from '../keys/list-nav.js';
import { displayLabelChord, keyHintStyle, measureHintSpans, renderHintSpans } from '../keys/hint.js';
import type { HintSegment, HintStyleEnv } from '../keys/hint.js';
import {
  activeRowStyleOf,
  activeSecondaryStyleOf,
  CURSOR_MARK,
  moreHint,
  paintSelectionRow,
} from '../panels/panel-chrome.js';
import { stepCursorWrap } from './list-viewport.js';
import type { SurfaceView, ViewCompletion, ViewPresentation } from './types.js';

/* ---------------- 契约类型（公开签名——B8 / C4 / C6 / Wave 7 多批消费） ---------------- */

/** 搜索模式三分（R166）：不可搜索 / 即时搜索 / 按需搜索（`onDemand` = 激活键，键位册文法原串） */
export type ListSearchMode = 'none' | 'immediate' | { readonly onDemand: string };

/**
 * 行呈现（R165）：缺省折行（描述续行对齐描述列——续行按「宽 − 续行缩进」的可用宽
 * 折行、恒在宽内，codex `wrap_standard_row` 的 `subsequent_indent` 同律）；单行 `…`
 * 截断供大清单
 */
export type ListRowDisplay = 'wrapped' | 'single-line';

/**
 * 描述列布局三档（R165——对偶 `selection_row_layout.rs:12-45`）：
 * `columns` 恒双列；`hideWhenNarrow` 描述列窄于阈值即隐描述；`selectedBelowWhenNarrow`
 * 描述列窄于阈值时选中项描述落到页脚 note 位（`/thinking`·`/permissions` 取后者）。
 */
export type ListDescriptionLayout =
  'columns' | { readonly hideWhenNarrow: number } | { readonly selectedBelowWhenNarrow: number };

/** 列宽测量模式（R165）：`auto-visible` 只量视口内行；`auto-all-rows` 量全行（滚动列不跳） */
export type ListColumnWidthMode = 'auto-visible' | 'auto-all-rows';

/**
 * 面板表面（R168「标题与条目 2 列缩进」的承载位）：`panel` = menu surface——主题
 * `userMessageBg` 在场时铺底色块 + inset 上1/下1/左2/右2（Codex 复刻 R-6「面板即大号
 * 用户消息块」；缺席诚实回退无底色无 inset 现状形——16 档天然缺席腿）；`terminal` =
 * 直接落终端底色（补全弹层等 overlay 形）。
 */
export type ListSurface = 'terminal' | 'panel';

/** 侧栏内容宽度（R171）：`{ fixed: n }`（0 = 关闭）/ `'half'` 对半分（扣间隙 2） */
export type SideContentWidth = { readonly fixed: number } | 'half';

/**
 * 行级次要动作（R169——终裁 29 ③）：选中行上经 `key` 触发的第二种接受——与主接受共享
 * 收场语义（`onSelect` 第三参 `'secondary'` 分诊），收场仍按 `dismissOnSelect`。
 */
export interface SelectionSecondaryAction {
  /** 触发键——单键（键位册文法原串，如 `s` / `ctrl+s`）；两段和弦不可用于次要动作（运行时按单键匹配——装配期告警） */
  readonly key: string;
  /** 选中该行时自动拼入页脚的提示段（`footerHint` 之后追加） */
  readonly hint: readonly HintSegment[];
}

/**
 * 选择行（真源模型——过滤 / 排版前的行态；对偶 `list_selection_view.rs:170-204`
 * `SelectionItem`）。`disabled` 或 `disabledReason` 在场即禁用行：不可接受、键盘导航跳过。
 */
export interface SelectionItem {
  /** 名称（并入 ` (current)` 后缀与 `(快捷键)` 标注的名称列） */
  readonly name: string;
  /** 描述（名称列右侧描述列——dim；折行续行对齐描述列） */
  readonly description?: string;
  /** 选中时替代 `description` 的描述（缺省回落 `description`） */
  readonly selectedDescription?: string;
  /**
   * 当前项（` (current)` 后缀并入名称列——`CURRENT_MARK = '●'` 在选择器消费位退役）。
   * 只是名称列标记，**不参与预选**：预选机制是构造选项 `initialSelectedIndex`
   * （codex `initialSelectedIdx` 对位——消费位按 `isCurrent` 解析出实际下标传入）。
   */
  readonly isCurrent?: boolean;
  /** 禁用行（dim 呈现、不可接受、导航跳过） */
  readonly disabled?: boolean;
  /** 禁用原因（描述位 `disabled: 原因` 呈现；在场即禁用） */
  readonly disabledReason?: string;
  /** 子项字母标（缩进于父项之下、不占数字位、经该字母直达） */
  readonly childLabel?: string;
  /** 分类标签（描述列隐藏时仍保留的行身份元数据——dim，描述列前） */
  readonly categoryTag?: string;
  /**
   * 显示快捷键（键位册文法原串：编号面以 ` (键)` 缀于名称后——括号素色 + 键名键帽
   * bold〔codex `append_shortcut` 定形〕；不编号面替代数字位）
   */
  readonly displayShortcut?: string;
  /** 搜索值（缺省不参与过滤——搜索面须显式填充，R166「无 searchValue 的行在查询非空时消失」） */
  readonly searchValue?: string;
  /** 次要动作（R169） */
  readonly secondaryAction?: SelectionSecondaryAction;
  /** 需显式确认（快捷键直达只移光标不执行——敏感项） */
  readonly requireExplicitConfirmation?: boolean;
  /** 选定后是否收场（缺省 true；false = 留在列表——如开关型行） */
  readonly dismissOnSelect?: boolean;
  /** 节头行（分组标题——不可选、不编号、不占数字位；导航跳过） */
  readonly sectionHeader?: boolean;
  /**
   * 取消项（选中即走取消路：`onCancel` + `'cancelled'`——`confirmation()` 工厂的预选
   * 安全项 Cancel 即以此为标记；选择器内的「取消」行同形）
   */
  readonly cancel?: boolean;
  /** 选中该行时的页脚提示（覆盖视图级 `footerHint`） */
  readonly footerHint?: readonly HintSegment[];
  /** 按需搜索激活时选中该行的页脚提示（优先于 `footerHint`） */
  readonly searchFooterHint?: readonly HintSegment[];
}

/** Tab 条目（R170——对偶 `selection_tabs.rs:17-22` `SelectionTab`） */
export interface SelectionTab {
  readonly id: string;
  readonly label: string;
  readonly items: readonly SelectionItem[];
  /** tab 专属头（量高 > 0 时替代视图级头） */
  readonly header?: Renderable;
  /** tab 专属页脚提示（活动 tab 时替代视图级 `footerHint`） */
  readonly footerHint?: readonly HintSegment[];
}

/** 构造选项（一次性配置——交互态在视图自体） */
export interface ListSelectionViewOptions {
  /** 顶层行源（tab 面可只给 tabs——缺省空集） */
  readonly items?: readonly SelectionItem[];
  /** 主题（缺省 DEFAULT_THEME；选中形 / 页脚着色 / tab 活动样式的单源） */
  readonly theme?: ResolvedTheme;
  /** 真探测前景 / 背景（可选——R84 键名段亮底混 0.85 的供血位；编排层接线） */
  readonly terminalColors?: {
    readonly fg?: { r: number; g: number; b: number };
    readonly bg?: { r: number; g: number; b: number };
  };
  /** 标题（bold——缺省头；`header` 自定义头在场时忽略） */
  readonly title?: string;
  /** 副标题（dim——随标题折行） */
  readonly subtitle?: string;
  /** 自定义头（Renderable 两段协议——量高即头高；裁切留 1 行 elision） */
  readonly header?: Renderable;
  /** 头与条目间空行数（缺省 1；向导 inline 横幅取 0） */
  readonly headerGap?: number;
  /** 页脚键位提示（两段着色 + 整段让位；tab / 行级提示在场时被替代或追加） */
  readonly footerHint?: readonly HintSegment[];
  /** 页脚说明（dim；`selectedBelowWhenNarrow` 命中时所选条目描述在上、本说明在下紧邻并显） */
  readonly footerNote?: string;
  /** Tab 条（R170） */
  readonly tabs?: readonly SelectionTab[];
  /** 初始活动 tab id（缺省首 tab） */
  readonly initialTabId?: string;
  /** tab 面查询非空时的扁平行源（跨 tab 搜索） */
  readonly searchItems?: readonly SelectionItem[];
  /** 搜索模式（缺省 `none`） */
  readonly searchMode?: ListSearchMode;
  /** 搜索占位（dim；即时搜索空查询时呈现） */
  readonly searchPlaceholder?: string;
  /** 初始查询（在场即搜索激活） */
  readonly initialSearchQuery?: string;
  /** 行前自动编号与数字直达（缺省 true） */
  readonly autoNumberShortcuts?: boolean;
  /**
   * 整表超 9 项去编号律（2026-12-13 设置选择器贴底化批——仅五枚贴底设置面板启用；缺省 false =
   * 内联运行期模态消费方零回归）：可编号启用项数（启用、非 `childLabel` 子项、非 `sectionHeader`
   * 分组头）`> 9` 时全表所有行不显示数字直达编号、不留编号槽宽（前缀统一 `{›|空格} `），
   * 且数字键 `1`–`9` 直达同步关闭；`≤ 9` 维持编号与禁用／子项既有对齐。
   */
  readonly hideNumberingOverNine?: boolean;
  /** 可见行帽（缺省 8；`null` = 不设帽——`full` 长清单查看器声明位） */
  readonly maxVisibleRows?: number | null;
  /** 过滤收缩后仍保结果区行预算（大清单查看器） */
  readonly reserveResultRows?: boolean;
  /**
   * 列宽测量模式（缺省 `auto-all-rows`——R165 裁决「`ColumnWidthMode` 生产预设
   * `AutoAllRows`」：量全行、滚动时描述列不跳；`auto-visible` 只量视口内行）
   */
  readonly columnWidthMode?: ListColumnWidthMode;
  /** 行呈现（缺省 `wrapped`） */
  readonly rowDisplay?: ListRowDisplay;
  /** 描述列布局（缺省 `columns`） */
  readonly descriptionLayout?: ListDescriptionLayout;
  /** 名称列宽覆写（auto 测宽的下限） */
  readonly nameColumnWidth?: number;
  /** 面板表面（缺省 `terminal`） */
  readonly surface?: ListSurface;
  /** 呈现形（缺省 `inline`；`confirmation()` 工厂取 `centered`） */
  readonly presentation?: ViewPresentation;
  /** 侧栏内容（R171——宽屏并排 / 窄屏堆叠的富内容） */
  readonly sideContent?: Renderable;
  /** 侧栏宽（缺省 `{ fixed: 0 }` 关闭） */
  readonly sideContentWidth?: SideContentWidth;
  /** 并排所需的最小侧栏宽（阈值由构造选项给——B8 `/theme` 接线时定 44） */
  readonly sideContentMinWidth?: number;
  /** 堆叠回退内容（缺省复用 `sideContent`） */
  readonly stackedSideContent?: Renderable;
  /**
   * 初始预选（实际行下标——codex `initialSelectedIdx` 对位；缺席时落首个启用行）。
   * `isCurrent` 不触发任何隐式预选——消费位要光标落当前项即显式传其下标。
   */
  readonly initialSelectedIndex?: number;
  /** 高亮行变化回调（导航 / 过滤 / 数字直达——实际行下标） */
  readonly onSelectionChanged?: (index: number) => void;
  /** 接受回调（主接受 / 次要动作） */
  readonly onSelect?: (item: SelectionItem, index: number, kind: 'primary' | 'secondary') => void;
  /** 取消回调（Esc / ctrl+c 且无选中可接受 / 空结果 Enter） */
  readonly onCancel?: () => void;
  /** 取消键可否收场（缺省 true；false = Esc 不关——强制选择形） */
  readonly allowCancel?: boolean;
  /** ctrl+d 退出柄（berry 副屏件族「与 esc 同路保守收层后转装配」律——缺席仅收层） */
  readonly onQuit?: () => void;
  /** 空结果占位（缺省「无匹配」——dim + italic） */
  readonly emptyMessage?: string;
  /** 装配期冲突报错位（次要动作键冲突校验——缺省 console.warn） */
  readonly onConfigError?: (message: string) => void;
}

/** 居中确认工厂选项（R169——首个消费位 `/sessions` 删除确认；消费接线归 C4） */
export interface ListConfirmationOptions {
  readonly title: string;
  readonly subtitle?: string;
  /** 确认项（危险项在前、各携 `name` 与可选 `description`） */
  readonly items: readonly SelectionItem[];
  /** 安全项标签（缺省「取消」——追加于末并预选） */
  readonly cancelLabel?: string;
  readonly footerHint?: readonly HintSegment[];
  readonly theme?: ResolvedTheme;
  readonly onSelect: (item: SelectionItem, index: number) => void;
  readonly onCancel?: () => void;
}

/** 让位序 10 段行高（header / header_gap / tabs / tab_gap / search / above / rows / below / side_gap / side）*/
type PickerAreas = [number, number, number, number, number, number, number, number, number, number];

/** 列表侧并排最小列表宽（R171「列表 ≥ 40」——codex `MIN_LIST_WIDTH_FOR_SIDE`） */
export const MIN_LIST_WIDTH_FOR_SIDE = 40;

/** 列表与侧栏的水平间隙（R171「间隙 2」——codex `SIDE_CONTENT_GAP`） */
export const SIDE_CONTENT_GAP = 2;

/** 缺省可见行帽（R168 `maxVisibleRows = 8`——codex `popup_consts.rs:14` `MAX_POPUP_ROWS`） */
export const DEFAULT_MAX_VISIBLE_ROWS = 8;

/** menu surface inset（Codex 复刻 R-6：上1/下1/左2/右2） */
const SURFACE_INSET_V = 1;
const SURFACE_INSET_H = 2;

/** 说明段样式（dim） */
const DIM_TEXT: Readonly<CellStyle> = Object.freeze({ dim: true });

/** 空结果占位样式（dim + italic——「无匹配」弱反馈） */
const EMPTY_STYLE: Readonly<CellStyle> = Object.freeze({ dim: true, italic: true });

/** 头部裁切提示样式（dim） */
const ELISION_STYLE: Readonly<CellStyle> = Object.freeze({ dim: true });

/** 按需搜索行标签（活动态——accent + bold；光标落于查询尾） */
const ON_DEMAND_SEARCH_LABEL = '搜索 › ';

/** 名称后禁用标注（dim——对偶 `build_name_spans` 的 ` (disabled)` 缀段；量宽与拼装同源） */
const DISABLED_SUFFIX = ' (disabled)';
const DISABLED_SUFFIX_WIDTH = stringWidth(DISABLED_SUFFIX);

/** 键名段缺省粗体（16 档 / 暗底 Reset + bold——与 hint 件同律的本地回退位） */
const BOLD: Readonly<CellStyle> = Object.freeze({ bold: true });

/* ---------------- 内部行模型与排版纯函数 ---------------- */

/**
 * 排版行（过滤后的呈现行——对偶 `selection_popup_common.rs:37-52` `GenericDisplayRow`）。
 * 随 `fitDescColumn` 的公开签名一并出口（N-5——外部可具名调用：`fitDescColumn(rows,
 * startIndex, visibleItems, contentWidth, config)`）。
 */
export interface DisplayRow {
  /** 实际行下标（活动行源） */
  readonly actualIndex: number;
  /** 沟槽前缀（含 `› ` / `  ` 与编号位 / 字母位——整段无样式） */
  readonly prefix: string;
  /** 名称（已并入 ` (current)`） */
  readonly name: string;
  /** 显示快捷键标注（编号面 `(键)`；不编号面已并入前缀） */
  readonly displayShortcut?: string;
  readonly description?: string;
  readonly categoryTag?: string;
  readonly disabled: boolean;
  readonly disabledReason?: string;
  /** 续行缩进（无描述行的名称续行对齐名称起列） */
  readonly wrapIndent?: number;
  readonly sectionHeader: boolean;
}

/**
 * 行内文本段样式类（`writeSpans` 据此取样式）：
 * - `primary`：主段（沟槽 / 名称 / 快捷键标注的括号素色）；
 * - `secondary`：次级段（描述 / `(disabled)` 标注 / 分类标签——dim；选中行同底不 bold）；
 * - `key-hint`：键名段（`displayShortcut` 键名——R84 键帽 `bold + not dim`；对偶 codex
 *   `selection_row_layout.rs:106` `append_shortcut`：括号素色 + 键名 `key_hint_style`）。
 */
type SpanKind = 'primary' | 'secondary' | 'key-hint';

/** 带样式类文本段 */
interface TextSpan {
  readonly text: string;
  readonly kind: SpanKind;
}

/**
 * 列宽配置（模式 + 名称列覆写 + 描述列布局）——随 `fitDescColumn` 公开签名出口（N-5）。
 */
export interface ColumnConfig {
  readonly mode: ListColumnWidthMode;
  readonly nameColumnWidth: number | undefined;
  readonly descriptionLayout: ListDescriptionLayout;
}

/** 窄判阈值（`columns` 档无阈值——不窄；两窄档各取构造阈值） */
function narrowThreshold(layout: ListDescriptionLayout): number | null {
  if (layout === 'columns') return null;
  return 'hideWhenNarrow' in layout ? layout.hideWhenNarrow : layout.selectedBelowWhenNarrow;
}

/** 窄判（对偶 `selection_row_layout.rs:24-36` `is_narrow`）：描述列宽 < 阈值 */
function descriptionIsNarrow(layout: ListDescriptionLayout, width: number, descCol: number): boolean {
  const threshold = narrowThreshold(layout);
  if (threshold === null) return false;
  const descColCapped = Math.min(descCol, Math.max(0, width));
  return Math.max(0, width - descColCapped) < threshold;
}

/** 描述列是否隐藏（`hideWhenNarrow` 档命中） */
function shouldHideDescriptionColumn(layout: ListDescriptionLayout, width: number, descCol: number): boolean {
  return typeof layout === 'object' && 'hideWhenNarrow' in layout && descriptionIsNarrow(layout, width, descCol);
}

/** 选中项描述是否落到页脚（`selectedBelowWhenNarrow` 档命中） */
function shouldShowSelectedBelow(layout: ListDescriptionLayout, width: number, descCol: number): boolean {
  return (
    typeof layout === 'object' && 'selectedBelowWhenNarrow' in layout && descriptionIsNarrow(layout, width, descCol)
  );
}

/** 行描述与禁用原因的合并（对偶 `selection_row_layout.rs:47-66` `combined_description`） */
function combinedDescription(row: DisplayRow, layout: ListDescriptionLayout): string | undefined {
  const narrowLayout = layout !== 'columns';
  if (row.description !== undefined && row.disabledReason !== undefined) {
    return `${row.description} (disabled: ${row.disabledReason})`;
  }
  if (row.description !== undefined) return row.description;
  if (row.disabledReason !== undefined) return narrowLayout ? row.disabledReason : `disabled: ${row.disabledReason}`;
  return undefined;
}

/**
 * 描述列位（R165 `fitDescColumn`——对偶 `selection_popup_common.rs:139-187`
 * `compute_desc_col`）：窗口内 max 名称宽 + 2，帽 70%（至少 1 列）；`auto-all-rows`
 * 量全行（滚动列不跳）、`auto-visible` 只量视口窗；名称列覆写为下限；
 * `hideWhenNarrow` 命中即 0（描述列隐退）。公开签名（N-5：`DisplayRow` / `ColumnConfig`
 * 随本函数出口——外部可具名调用；panel-chrome 共享段并与 autocomplete 复用另批）。
 */
export function fitDescColumn(
  rows: readonly DisplayRow[],
  startIndex: number,
  visibleItems: number,
  contentWidth: number,
  config: ColumnConfig,
): number {
  if (contentWidth <= 1) return 0;
  const maxDescCol = Math.max(0, contentWidth - 1);
  const maxAutoDescCol = Math.min(maxDescCol, Math.max(1, Math.floor((contentWidth * 70) / 100)));
  const start = config.mode === 'auto-visible' ? startIndex : 0;
  const count = config.mode === 'auto-visible' ? visibleItems : rows.length;
  let maxNameWidth = 0;
  for (let i = start; i < Math.min(rows.length, start + count); i++) {
    const row = rows[i]!;
    let width = stringWidth(row.prefix) + stringWidth(row.name);
    if (row.displayShortcut !== undefined) width += stringWidth(row.displayShortcut) + 3;
    if (row.disabledReason !== undefined) width += DISABLED_SUFFIX_WIDTH;
    maxNameWidth = Math.max(maxNameWidth, width);
  }
  const descCol = Math.min(maxAutoDescCol, Math.max(config.nameColumnWidth ?? 0, maxNameWidth) + 2);
  return shouldHideDescriptionColumn(config.descriptionLayout, contentWidth, descCol) ? 0 : descCol;
}

/** 名称截断（超帽整字截断加 `…`——对偶 `build_name_spans`） */
function truncateName(name: string, limit: number): string {
  return stringWidth(name) <= limit ? name : `${truncateToWidth(name, Math.max(0, limit - 1))}…`;
}

/**
 * 单行全行拼装（对偶 `selection_row_layout.rs:116-181` `build_full_line`）：
 * 前缀 → 名称（按元数据列 - 2 封顶截断）→ `(disabled)`（dim）→ ` (` 素色 + 键名
 * （键帽样式）+ `)` 素色（`append_shortcut` 同形——R169 `displayShortcut` 定形）→
 * 补空到元数据列 → 分类标签（dim）→ 描述（dim）。描述仅在描述列在场且未落到页脚时入行。
 */
export function buildFullLine(
  row: DisplayRow,
  descCol: number,
  width: number,
  layout: ListDescriptionLayout,
): TextSpan[] {
  const description =
    descCol > 0 && !shouldShowSelectedBelow(layout, width, descCol) ? combinedDescription(row, layout) : undefined;
  const prefixWidth = stringWidth(row.prefix);
  const disabledSuffix = row.disabledReason !== undefined ? DISABLED_SUFFIX : '';
  const shortcutKey = row.displayShortcut;
  const suffixWidth = stringWidth(disabledSuffix) + (shortcutKey === undefined ? 0 : stringWidth(shortcutKey) + 3);
  const nameWidth = stringWidth(row.name) + suffixWidth;
  let metadataCol: number | undefined;
  if (row.categoryTag !== undefined) {
    const desired = descCol > 0 ? descCol : prefixWidth + nameWidth + 2;
    metadataCol = Math.min(desired, Math.max(0, width - stringWidth(row.categoryTag)));
  } else if (description !== undefined) {
    metadataCol = descCol;
  }
  let nameLimit = metadataCol !== undefined ? Math.max(0, metadataCol - 2 - prefixWidth) : Number.POSITIVE_INFINITY;
  if (row.categoryTag !== undefined && nameWidth > nameLimit) nameLimit = Math.max(0, nameLimit - 1);
  const bareNameLimit = nameLimit === Number.POSITIVE_INFINITY ? nameLimit : Math.max(0, nameLimit - suffixWidth);
  const name =
    metadataCol !== undefined && row.categoryTag !== undefined && metadataCol <= prefixWidth
      ? ''
      : truncateName(row.name, bareNameLimit);
  const usedWidth = prefixWidth + stringWidth(name) + suffixWidth;
  const spans: TextSpan[] = [
    { text: row.prefix, kind: 'primary' },
    { text: name, kind: 'primary' },
  ];
  if (disabledSuffix !== '') spans.push({ text: disabledSuffix, kind: 'secondary' });
  if (shortcutKey !== undefined) {
    // 括号素色、键名走键帽样式（R84 两段着色同律——bold + not dim；对偶 codex append_shortcut）
    spans.push({ text: ' (', kind: 'primary' }, { text: shortcutKey, kind: 'key-hint' });
    spans.push({ text: ')', kind: 'primary' });
  }
  if (metadataCol !== undefined) {
    const gap = metadataCol - usedWidth;
    if (gap > 0) spans.push({ text: ' '.repeat(gap), kind: 'primary' });
  }
  if (row.categoryTag !== undefined) {
    spans.push({ text: row.categoryTag, kind: 'secondary' });
    if (description !== undefined) spans.push({ text: ' ', kind: 'secondary' });
  }
  if (description !== undefined) spans.push({ text: description, kind: 'secondary' });
  return spans;
}

/** 段集拼接为纯文本（折行用——样式类按字素下标回映射） */
function spansText(spans: readonly TextSpan[]): string {
  return spans.map((span) => span.text).join('');
}

/**
 * 续行缩进列（对偶 `selection_popup_common.rs:208-219` `wrap_indent`）：行自带
 * `wrapIndent`（无描述行的名称续行对齐名称起列）优先；否则描述列在场且有描述 /
 * 禁用原因取描述列（「描述续行对齐描述列」）、描述列退场取沟槽宽、其余 0；
 * 帽 = 宽 − 1（续行恒留 ≥ 1 列给内容）。
 */
function wrapIndentOf(row: DisplayRow, descCol: number, width: number): number {
  const maxIndent = Math.max(0, width - 1);
  const indent =
    row.wrapIndent ??
    (descCol === 0
      ? stringWidth(row.prefix)
      : row.description !== undefined || row.disabledReason !== undefined
        ? descCol
        : 0);
  return Math.min(maxIndent, Math.max(0, indent));
}

/**
 * 带续行缩进的词优先折行（对偶 codex `RtOptions::new(width).subsequent_indent(indent)`
 * ——`wrap_standard_row`）：首行可用宽 `width`、**续行可用宽 `width − indent`**（缩进列
 * 由本件补在续行前）——续行恒在宽内。修前先按整宽折行再给续行前置缩进，续行总宽
 * = `indent + width`，尾段越出区域右缘被缓冲静默吸收（B-2——每个满宽续行丢最多
 * `descCol` 列）。段样式类按字素下标精确回映射（引擎 `wrapGraphemes` 返回各行字素
 * 下标——不靠子串搜索定位）；显式 `\n` 段语义保留（空行保留、后续段首行同按续行缩进）。
 */
function wrapSpansWithIndent(spans: readonly TextSpan[], width: number, indent: number): TextSpan[][] {
  // 段文本逐段消毒（控制字素 / ESC 残留 / CR——引擎单源）——样式类按消毒后文本逐字对齐
  const cleanSpans = spans.map((span) => ({ text: sanitizeDisplayText(span.text), kind: span.kind }));
  const text = spansText(cleanSpans);
  const kindAt: SpanKind[] = [];
  for (const span of cleanSpans) for (let i = 0; i < span.text.length; i++) kindAt.push(span.kind);
  const out: TextSpan[][] = [];
  let base = 0; // 当前段首在全文的字符偏移
  for (const paragraph of text.split('\n')) {
    if (paragraph === '') {
      out.push(indentLead(out.length, indent));
    } else {
      const graphemes = splitGraphemes(paragraph);
      // 字素下标 → 段内字符偏移（样式类查表位）
      const offsets: number[] = new Array<number>(graphemes.length);
      for (let i = 0, cursor = 0; i < graphemes.length; i++) {
        offsets[i] = cursor;
        cursor += graphemes[i]!.length;
      }
      const kindOf = (index: number): SpanKind => kindAt[base + offsets[index]!] ?? 'primary';
      for (const line of wrapGraphemes(graphemes, { width, subsequentIndent: indent })) {
        const pieces: TextSpan[] = [];
        let start = 0;
        while (start < line.length) {
          const kind = kindOf(line[start]!);
          let end = start + 1;
          while (end < line.length && kindOf(line[end]!) === kind) end++;
          pieces.push({
            text: line
              .slice(start, end)
              .map((index) => graphemes[index]!)
              .join(''),
            kind,
          });
          start = end;
        }
        // 缩进逐行判（全文首行不缩进——含空行占位）；折行引擎只扣可用宽、缩进列在此补
        out.push([...indentLead(out.length, indent), ...pieces]);
      }
    }
    base += paragraph.length + 1;
  }
  return out;
}

/** 续行缩进段（`emitted` = 已出行数——首行无缩进；缩进 0 无段） */
function indentLead(emitted: number, indent: number): TextSpan[] {
  return emitted > 0 && indent > 0 ? [{ text: ' '.repeat(indent), kind: 'primary' }] : [];
}

/**
 * 行折行（对偶 `selection_row_links.rs:142-160` `wrap_standard_row`）：全行词优先折行，
 * 续行缩进到描述列（有描述——「描述续行对齐描述列」）或沟槽宽（无描述——名称续行对齐
 * 名称起列）。量高（`wrappedLineCount`）与落位走同一函数（R168「measure／render 同一账」）。
 */
function wrapRowLines(row: DisplayRow, descCol: number, width: number, layout: ListDescriptionLayout): TextSpan[][] {
  const spans = buildFullLine(row, descCol, width, layout);
  const safeWidth = Math.max(1, width);
  return wrapSpansWithIndent(spans, safeWidth, wrapIndentOf(row, descCol, safeWidth));
}

/** 行折行行数（量高与渲染同一账） */
function wrappedLineCount(row: DisplayRow, descCol: number, width: number, layout: ListDescriptionLayout): number {
  return wrapRowLines(row, descCol, width, layout).length;
}

/**
 * 粘贴规范化（R166——对偶 `clipboard_paste.rs:246-249` `normalize_pasted_search_query`）：
 * `trim + split(/\s+/) + filter(Boolean) + join(' ')`；全空白返 null（忽略粘贴）；
 * 已有查询非空白尾先补一空格（词界拼接）。
 */
export function normalizePastedQuery(pasted: string, existingQuery = ''): string | null {
  const normalized = pasted
    .trim()
    .split(/\s+/u)
    .filter((part) => part !== '')
    .join(' ');
  if (normalized === '') return null;
  return existingQuery !== '' && !/\s$/u.test(existingQuery) ? ` ${normalized}` : normalized;
}

/**
 * 并排布局宽（R171——对偶 `list_selection_view.rs:100-115` `side_by_side_layout_widths`）：
 * 侧栏宽 < `sideContentMinWidth` 或剩余列表宽 < 40 即放弃并排（返 null → 堆叠回退）。
 */
export function sideBySideLayoutWidths(
  contentWidth: number,
  sideWidth: SideContentWidth,
  sideContentMinWidth: number,
): { readonly listWidth: number; readonly sideWidth: number } | null {
  const width = sideWidth === 'half' ? Math.max(0, Math.floor((contentWidth - SIDE_CONTENT_GAP) / 2)) : sideWidth.fixed;
  if (width <= 0) return null;
  if (width < sideContentMinWidth) return null;
  const listWidth = Math.max(0, contentWidth - (SIDE_CONTENT_GAP + width));
  return listWidth >= MIN_LIST_WIDTH_FOR_SIDE ? { listWidth, sideWidth: width } : null;
}

/** tab 条活动项样式（填充档 = selectionBg + 可读色 + bold；16 档回退 bold + underline——codex `active_tab_style` 对位） */
function activeTabStyle(theme: ResolvedTheme): Readonly<CellStyle> {
  if (theme.selectionBg === undefined) return Object.freeze({ bold: true, underline: true });
  return Object.freeze({ bg: theme.selectionBg, fg: selectionFgOn(theme.selectionBg), bold: true });
}

/**
 * 共享 tab 条（R170 `renderTabBar`——对偶 `selection_tabs.rs:42-108` `render_filled_tab_bar`）：
 * 单行填充 tab，宽 = 标签宽 + 2（两侧各一空格）；自活动项向两端扩张至放得下为止的滑窗；
 * 两端 `‹`／`›` 滑窗标记（dim；极窄条优先保活动标签——宽 < 5 不出左标、< 7 不出右标）；
 * 活动项活动样式、其余 dim；标签超宽 `…` 收口。`/config` / `/plugins` / `/keymap` 与
 * C6 侧栏共用本件。
 */
export function renderTabBar(
  buffer: CellBuffer,
  region: Region,
  labels: readonly string[],
  activeIndex: number,
  theme: ResolvedTheme,
): void {
  if (labels.length === 0 || region.width <= 0 || region.height <= 0) return;
  const active = Math.min(Math.max(0, activeIndex), labels.length - 1);
  const widths = labels.map((label) => stringWidth(label) + 2);
  const occupied = (start: number, end: number): number =>
    widths.slice(start, end).reduce((sum, w) => sum + w, 0) +
    (end - start - 1) +
    (start > 0 ? 2 : 0) +
    (end < labels.length ? 2 : 0);
  let start = active;
  let end = active + 1;
  while (start > 0 && occupied(start - 1, end) <= region.width) start -= 1;
  while (end < labels.length && occupied(start, end + 1) <= region.width) end += 1;
  const showLeft = start > 0 && region.width >= 5;
  const showRight = end < labels.length && region.width >= 7;
  const row = region.row;
  let x = region.col;
  if (showLeft) {
    buffer.writeText(row, x, '‹', DIM_TEXT);
    x += 2;
  }
  const right = region.col + region.width - (showRight ? 2 : 0);
  const activeStyle = activeTabStyle(theme);
  for (let i = start; i < end; i++) {
    const width = Math.min(widths[i]!, Math.max(0, right - x));
    const text = ellipsize(` ${labels[i]!} `, width);
    buffer.writeText(row, x, text, i === active ? activeStyle : DIM_TEXT);
    x += width + 1;
  }
  if (showRight) buffer.writeText(row, region.col + region.width - 1, '›', DIM_TEXT);
}

/* ---------------- 视图自体 ---------------- */

/** 键位册文法原串 → 键事件（左剥修饰前缀——不裸 split('+')，防 '+' 与 'ctrl++' 错切） */
function keyEventOfBinding(binding: string): InputEvent {
  let rest = binding;
  let ctrl = false;
  let alt = false;
  let shift = false;
  let meta = false;
  while (true) {
    const lower = rest.toLowerCase();
    if (lower.startsWith('ctrl+')) {
      ctrl = true;
      rest = rest.slice(5);
    } else if (lower.startsWith('alt+')) {
      alt = true;
      rest = rest.slice(4);
    } else if (lower.startsWith('shift+')) {
      shift = true;
      rest = rest.slice(6);
    } else if (lower.startsWith('meta+')) {
      meta = true;
      rest = rest.slice(5);
    } else {
      break;
    }
  }
  return {
    kind: 'key',
    key: rest.toLowerCase() === 'space' ? ' ' : rest,
    ctrl,
    alt,
    shift,
    meta,
    phase: 'press',
  };
}

/** 事件 → 规范键串（key 事件经 registry 文法归一，含修饰空格 `+ ` → `+space`；单字符 text 走同源 singleKeyOf） */
function bindingOfEvent(event: InputEvent): string | null {
  if (event.kind === 'key') {
    if (event.phase === 'release') return null;
    const binding = keyEventToBinding(event);
    if (binding === null) return null;
    if (binding === ' ') return 'space';
    if (binding.endsWith('+ ')) return `${binding.slice(0, -1)}space`;
    return binding;
  }
  if (event.kind === 'text' && event.text.length === 1) return singleKeyOf(event.text);
  return null;
}

/**
 * 键位册文法串 → 归一单键（装配期冲突校验的查表形——与运行时 `bindingOfEvent` 同一归一：
 * `space` / ` ` 归 `space`、大写单字归 `shift+小写`、修饰空格归 `<mod>+space`、`+` / `ctrl++` 原值）；
 * 和弦 / 多键串（`ctrl+x a`）与空串不入单键面——返 null。
 */
function singleKeyOf(binding: string | undefined): string | null {
  if (binding === undefined) return null;
  if (binding === ' ') return 'space';
  if (binding.trim() === '') return null;
  if (binding.split(' ').filter((part) => part !== '').length !== 1) return null;
  return bindingOfEvent(keyEventOfBinding(binding));
}

/** 是否纯文本事件（对偶 `key_hint.rs:226-238` `is_plain_text_key_event`——搜索面据此保留可打印键给查询） */
function isPlainTextEvent(event: InputEvent): boolean {
  if (event.kind === 'text') return !/[\u0000-\u001f\u007f]/u.test(event.text);
  if (event.kind !== 'key' || event.key.length !== 1) return false;
  return !event.ctrl && !event.alt && !event.meta;
}

/** 是否无杂修饰的 ctrl+键（ctrl+d / ctrl+c 保留键判位） */
function isPlainCtrl(event: InputEvent & { kind: 'key' }, key: string): boolean {
  return event.ctrl && !event.alt && !event.shift && !event.meta && event.key.toLowerCase() === key;
}

/**
 * 统一选择列表（契约见件头）。入栈形态：`ViewStack.push(view)`——`completion()`
 * 翻 `'accepted'` / `'cancelled'` 即自动弹栈（`onClosed` 可选收尾）。
 */
export class ListSelectionView implements SurfaceView {
  private readonly items: readonly SelectionItem[];
  private readonly searchItems: readonly SelectionItem[];
  private readonly tabs: readonly SelectionTab[];
  private activeTabIndex: number | null;
  protected readonly theme: ResolvedTheme;
  private readonly hintEnv: HintStyleEnv;
  private readonly platform: NodeJS.Platform;
  private readonly header: Renderable;
  private readonly headerGap: number;
  private readonly footerHint: readonly HintSegment[] | undefined;
  private readonly footerNote: string | undefined;
  private readonly searchMode: ListSearchMode;
  private readonly searchPlaceholder: string | undefined;
  private readonly autoNumberShortcuts: boolean;
  /** 整表超 9 项去编号律开关（仅五枚贴底设置面板启用） */
  private readonly hideNumberingOverNine: boolean;
  /** 可见行帽（null = 不设帽——`full` 长清单查看器声明位） */
  private maxVisibleRows: number | null;
  private readonly reserveResultRows: boolean;
  private readonly columnConfig: ColumnConfig;
  private readonly rowDisplay: ListRowDisplay;
  private readonly surfaceStyle: Readonly<CellStyle> | null;
  private readonly presentationValue: ViewPresentation;
  private readonly sideContent: Renderable | undefined;
  private readonly sideContentWidth: SideContentWidth;
  private readonly sideContentMinWidth: number;
  private readonly stackedSide: Renderable | undefined;
  private initialSelectedIdx: number | undefined;
  /**
   * 收屏 / 出栈通知钩（`OverlayContent.onClosed` 协议位——opt-in：`handle.close()` 与
   * `completion()` 自动弹栈共用的收尾位，恰触发一次；迁建期 ask 面板不设此钩——编排层关层）
   */
  onClosed?: () => void;
  /** 回调三位（可装配期后置——同 `SelectPanel.onFinish` 形；编排层 open 句柄后接线） */
  onSelectionChanged: ((index: number) => void) | undefined;
  onSelect: ListSelectionViewOptions['onSelect'];
  onCancel: (() => void) | undefined;
  private readonly allowCancel: boolean;
  private readonly onQuit: (() => void) | undefined;
  private readonly emptyMessage: string;
  /** 选中行主段 / 次级段样式（panel-chrome 单源——构造期主题定值） */
  private readonly activeStyle: Readonly<CellStyle>;
  private readonly activeSecondaryStyle: Readonly<CellStyle>;
  /** 指示箭头样式（accent 派生；16 档 accent 缺席回退 dim——既有面板指示位同形） */
  private readonly indicatorStyle: Readonly<CellStyle>;
  /** 过滤映射（可见下标 → 实际下标） */
  private filteredIndices: number[] = [];
  /** 选中可见下标（空集 null） */
  private selectedIdx: number | null = null;
  /** 窗顶（可见下标） */
  private scrollTop = 0;
  private completionValue: ViewCompletion = 'active';
  private searchActive = false;
  private query = '';
  /** 外硬帽（`setMaxHeight` 注入——与内 8 行软帽取小；null = 未注入） */
  private maxHeight: number | null = null;
  /** 上帧实显行数（翻页步幅——渲染后回写） */
  private renderedItems = 0;
  /** 最近一次量高 / 落位的列宽（外硬帽下翻页步幅现算 chrome 高的依据） */
  private lastWidth = 80;
  private searchCursor: { row: number; col: number } | null = null;
  private lastSelectedActual: number | null = null;

  constructor(options: ListSelectionViewOptions) {
    this.theme = options.theme ?? DEFAULT_THEME;
    this.platform = process.platform;
    this.hintEnv = { theme: this.theme, terminalColors: options.terminalColors };
    this.items = options.items ?? [];
    this.searchItems = options.searchItems ?? [];
    this.tabs = options.tabs ?? [];
    this.activeTabIndex =
      this.tabs.length > 0
        ? Math.max(
            0,
            this.tabs.findIndex((tab) => tab.id === options.initialTabId),
          )
        : null;
    // 标题 / 副标题 → 段落头（bold / dim——对偶 codex `ColumnRenderable` + Paragraph 折行）
    this.header = options.header ?? new TitleHeader(options.title, options.subtitle, this.theme);
    this.headerGap = options.headerGap ?? 1;
    this.footerHint = options.footerHint;
    this.footerNote = options.footerNote;
    this.searchMode = options.searchMode ?? 'none';
    this.searchPlaceholder = this.searchMode === 'none' ? undefined : options.searchPlaceholder;
    this.autoNumberShortcuts = options.autoNumberShortcuts ?? true;
    this.hideNumberingOverNine = options.hideNumberingOverNine === true;
    this.maxVisibleRows =
      options.maxVisibleRows === null
        ? null
        : Math.max(1, Math.floor(options.maxVisibleRows ?? DEFAULT_MAX_VISIBLE_ROWS));
    this.reserveResultRows = options.reserveResultRows === true;
    // 列宽模式缺省 auto-all-rows（R165「ColumnWidthMode 生产预设 AutoAllRows」——量全行、
    // 滚动时描述列不跳；SelectPanel 等消费位继承本缺省）
    this.columnConfig = {
      mode: options.columnWidthMode ?? 'auto-all-rows',
      nameColumnWidth: options.nameColumnWidth,
      descriptionLayout: options.descriptionLayout ?? 'columns',
    };
    this.rowDisplay = options.rowDisplay ?? 'wrapped';
    this.surfaceStyle =
      options.surface === 'panel' && this.theme.userMessageBg !== undefined
        ? Object.freeze({ bg: this.theme.userMessageBg })
        : null;
    this.presentationValue = options.presentation ?? 'inline';
    this.sideContent = options.sideContent;
    this.sideContentWidth = options.sideContentWidth ?? { fixed: 0 };
    this.sideContentMinWidth = options.sideContentMinWidth ?? 0;
    this.stackedSide = options.stackedSideContent;
    this.initialSelectedIdx = options.initialSelectedIndex;
    this.onSelectionChanged = options.onSelectionChanged;
    this.onSelect = options.onSelect;
    this.onCancel = options.onCancel;
    this.allowCancel = options.allowCancel ?? true;
    this.onQuit = options.onQuit;
    this.emptyMessage = options.emptyMessage ?? '无匹配';
    this.activeStyle = activeRowStyleOf(this.theme);
    this.activeSecondaryStyle = activeSecondaryStyleOf(this.theme);
    this.indicatorStyle = this.theme.accent !== undefined ? Object.freeze({ fg: this.theme.accent }) : DIM_TEXT;
    this.searchActive = this.searchMode === 'immediate' || options.initialSearchQuery !== undefined;
    this.query = options.initialSearchQuery ?? '';
    // tab 面无显式预选且过滤后无选中（如首行为禁用 / 节头）→ 落首个启用行
    const hasInitialSelectedIdx = options.initialSelectedIndex !== undefined;
    this.validateSecondaryActions(options.onConfigError);
    this.applyFilter();
    if (this.tabsEnabled() && !hasInitialSelectedIdx && this.selectedIdx === null) this.selectFirstEnabledRow();
  }

  /**
   * 居中确认工厂（R169——终裁 29 ③）：声明 `presentation: 'centered'`（叠在保留的父视图
   * 之上、仅栈顶接输入——几何归 `BottomArea` R-c 对话框位），安全项 Cancel 追加于末并预选；
   * 选 Cancel 走取消路（`onCancel` + `'cancelled'`），其余项走 `onSelect` + `'accepted'`。
   */
  static confirmation(options: ListConfirmationOptions): ListSelectionView {
    const cancelLabel = options.cancelLabel ?? '取消';
    return new ListSelectionView({
      title: options.title,
      subtitle: options.subtitle,
      items: [...options.items, { name: cancelLabel, cancel: true }],
      initialSelectedIndex: options.items.length,
      footerHint: options.footerHint ?? [
        { keys: 'enter', label: '选定' },
        { keys: 'esc', label: '返回' },
      ],
      theme: options.theme,
      presentation: 'centered',
      surface: 'panel',
      autoNumberShortcuts: false,
      headerGap: 1,
      onSelect: options.onSelect,
      onCancel: options.onCancel,
    });
  }

  /**
   * 装配期冲突校验（R169「静默遮蔽改 fail-loud」——warn 报错不抛）。次要动作键的
   * 遮蔽面五类：① 撞列表键面（list 键位册单源）；② 次要动作键互斥；③ 撞数字直达
   * `1`–`9`（`autoNumberShortcuts` 在场时数字键经 `select_shortcut` 走通——运行时
   * 选中行上次要动作压过数字直达、静默遮蔽）；④ 撞行 `displayShortcut` / `childLabel`
   * 字母（同理——次要动作先判）；⑤ 撞按需搜索激活键（`searchMode.onDemand`——次要
   * 动作先于激活键判定）。③④⑤ 为 N-6 扩面（修前只查①②）。
   */
  private validateSecondaryActions(onConfigError: ((message: string) => void) | undefined): void {
    const report = onConfigError ?? ((message: string) => console.warn(message));
    const seen = new Map<string, string>();
    const sources: readonly (readonly SelectionItem[])[] = [
      this.items,
      this.searchItems,
      ...this.tabs.map((tab) => tab.items),
    ];
    // 行快捷键字母全集（displayShortcut / childLabel——归一键串 → 首个持有行名）
    const shortcutOwners = new Map<string, string>();
    for (const list of sources) {
      for (const item of list) {
        for (const letter of [singleKeyOf(item.displayShortcut), singleKeyOf(item.childLabel)]) {
          if (letter !== null && !shortcutOwners.has(letter)) shortcutOwners.set(letter, item.name);
        }
      }
    }
    const onDemandKey = typeof this.searchMode === 'object' ? singleKeyOf(this.searchMode.onDemand) : null;
    for (const list of sources) {
      for (const item of list) {
        const action = item.secondaryAction;
        if (action === undefined) continue;
        const key = action.key;
        // 次要动作键限单键（B7 二轮窄审 G-5；PR-B F3-R3 放行单空格 ' ' 与 singleKeyOf 同口径）：
        // 两段和弦串运行时按单键匹配永不命中——装配期 fail-loud 告警并跳过其余冲突校验
        if (key !== ' ' && key.split(' ').filter((part) => part !== '').length !== 1) {
          report(`ListSelectionView：次要动作键 ${key} 不是单键——两段和弦不可用于次要动作（${item.name}）`);
          continue;
        }
        const normalized = singleKeyOf(key);
        // ctrl+c / ctrl+d 保留键在 handleEvent 头部先行消费（取消 / 收层退出），次要动作永不命中（PR-B N5）
        if (normalized === 'ctrl+c' || normalized === 'ctrl+d') {
          report(`ListSelectionView：次要动作键 ${key} 与保留键 ${normalized} 冲突（${item.name}）`);
        }
        const navAction = listActionOf(keyEventOfBinding(key) as Extract<InputEvent, { kind: 'key' }>);
        if (navAction !== null) report(`ListSelectionView：次要动作键 ${key} 与列表键面 list.${navAction} 冲突`);
        if (this.autoNumberShortcuts && /^[1-9]$/u.test(key)) {
          report(`ListSelectionView：次要动作键 ${key} 与数字直达冲突（${item.name}）`);
        }
        const shortcutOwner = normalized === null ? undefined : shortcutOwners.get(normalized);
        if (shortcutOwner !== undefined) {
          report(`ListSelectionView：次要动作键 ${key} 与行快捷键冲突（${shortcutOwner}）`);
        }
        if (onDemandKey !== null && normalized === onDemandKey) {
          report(`ListSelectionView：次要动作键 ${key} 与按需搜索激活键冲突（${item.name}）`);
        }
        const dedupKey = normalized ?? key;
        const owner = seen.get(dedupKey);
        if (owner !== undefined && owner !== item.name)
          report(`ListSelectionView：次要动作键 ${key} 重复绑定（${owner} / ${item.name}）`);
        seen.set(dedupKey, item.name);
      }
    }
  }

  /* ---------------- 观测面 ---------------- */

  /** 选中实际行下标（空集 / 无选中 null） */
  get selectedIndex(): number | null {
    return this.selectedIdx === null ? null : (this.filteredIndices[this.selectedIdx] ?? null);
  }

  /** 活动 tab id（无 tab 面 null） */
  get activeTabId(): string | null {
    return this.activeTabIndex === null ? null : (this.tabs[this.activeTabIndex]?.id ?? null);
  }

  /** 当前查询 */
  get searchQuery(): string {
    return this.query;
  }

  /** 搜索行是否在场 */
  get searchFieldVisible(): boolean {
    return this.searchMode !== 'none' && this.searchActive;
  }

  /** 上帧实显行数 */
  get renderedItemCount(): number {
    return this.renderedItems;
  }

  /** 按需搜索态光标位（渲染后有效——查询尾；非按需态 null） */
  get searchCursorPosition(): { readonly row: number; readonly col: number } | null {
    return this.searchCursor;
  }

  /** 呈现形声明（R-b / R-c） */
  presentation(): ViewPresentation {
    return this.presentationValue;
  }

  /** 完成态声明（`ViewStack.routeEvent` 据此自动弹栈） */
  completion(): ViewCompletion {
    return this.completionValue;
  }

  /** 外硬帽注入（`BottomArea` / 编排层统一按余量注入——与内软帽取小） */
  setMaxHeight(maxHeight: number): void {
    this.maxHeight = Math.max(0, Math.floor(maxHeight));
  }

  /**
   * 内可见行帽外部重设（2026-12-13 设置选择器贴底化批——`/model` 行帽随终端高度
   * `clamp(floor(行数 × 0.4), 8, 16)` 在场期动态重算的落位）：同值早退零扰动；
   * 变更即清上帧实显行数（翻页步幅 / 取景窗随新帽即时收敛——否则旧帽下的实显数
   * 会把新帽压回旧窗）、保留选中并按新帽重校取景窗。`null` = 不设帽。
   */
  setMaxVisibleRows(rows: number | null): void {
    const next = rows === null ? null : Math.max(1, Math.floor(rows));
    if (next === this.maxVisibleRows) return;
    this.maxVisibleRows = next;
    this.renderedItems = 0;
    const len = this.visibleLength();
    const visible = this.scrollWindow(len);
    // 帽增大时窗顶先回拉（2026-12-13 冷读第 1 轮清偿）：`ensureVisible` 只保证选中行
    // 落窗内、从不回拉——选中停在列表尾段（窗顶停在旧帽的末尾窗）时终端增高令行帽
    // 8 → 16，窗顶不回拉则实显仍只有旧帽的尾段条目、上方照挂「↑ N 更多」，行帽随
    // 终端高度动态扩容形同失效；`null`（不设帽）同路——窗顶归零全显
    this.scrollTop = Math.min(this.scrollTop, Math.max(0, len - visible));
    this.ensureVisible(len, visible);
  }

  /**
   * 页脚占行数只读量（2026-12-13 冷读第 1 轮清偿）：底部说明行集（视图 `footerNote`
   * 折行 + `selectedBelowWhenNarrow` 命中时所选条目描述折行）+ 键位提示行数——与
   * `measure` / `render` 同一 `frame` 账。供带并排侧栏的宿主视图（`ThemePicker`
   * 宽屏并排态）按同一宽算「侧栏共享内容区 = 总高 − 页脚」的扣减位：`measure` 既有
   * 「并排侧栏不计高」契约不变，侧栏量高由宿主自取。
   */
  measureFooterRows(width: number): number {
    const f = this.frame(width);
    return f.noteLines.length + f.hintHeight;
  }

  /** 取最近一次接受的行（父视图重建时续接——`take_last_selected_index` 对位） */
  takeLastSelectedIndex(): number | null {
    const value = this.lastSelectedActual;
    this.lastSelectedActual = null;
    return value;
  }

  /* ---------------- 行源与过滤 ---------------- */

  private tabsEnabled(): boolean {
    return this.activeTabIndex !== null;
  }

  private searchItemsActive(): boolean {
    return this.query !== '' && this.searchItems.length > 0;
  }

  /** 活动行源（搜索项在场 → searchItems；tab 面 → 活动 tab 行；否则 items） */
  activeItems(): readonly SelectionItem[] {
    if (this.searchItemsActive()) return this.searchItems;
    if (this.activeTabIndex !== null) return this.tabs[this.activeTabIndex]?.items ?? this.items;
    return this.items;
  }

  private visibleLength(): number {
    return this.filteredIndices.length;
  }

  private enabledActual(actualIndex: number): number | null {
    const item = this.activeItems()[actualIndex];
    return item !== undefined && ListSelectionView.itemIsEnabled(item) ? actualIndex : null;
  }

  private static itemIsEnabled(item: SelectionItem): boolean {
    return item.disabledReason === undefined && item.disabled !== true;
  }

  private firstEnabledVisible(): number | null {
    const items = this.activeItems();
    for (let i = 0; i < this.filteredIndices.length; i++) {
      const item = items[this.filteredIndices[i]!];
      if (item !== undefined && ListSelectionView.itemIsEnabled(item) && item.sectionHeader !== true) return i;
    }
    return null;
  }

  private visibleIsDisabled(visibleIndex: number): boolean {
    const item = this.activeItems()[this.filteredIndices[visibleIndex] ?? -1];
    return item === undefined || !ListSelectionView.itemIsEnabled(item) || item.sectionHeader === true;
  }

  /**
   * 过滤 + 选中保留（R166「过滤保留原选中」——对偶 `apply_filter`）：原选中仍启用
   * 即保留，否则回落初始预选（`initialSelectedIndex`）→ 首个启用行 → 0。`isCurrent`
   * 只是名称列 ` (current)` 后缀标记，不参与预选（F-4 勘正——修前注释称「不可搜索面
   * 落首个启用 `isCurrent` 行」与实现不符）。
   */
  private applyFilter(): void {
    const items = this.activeItems();
    // 原选中（旧过滤映射上的实际下标——须在重算映射前取）仍启用即保留；否则取初始预选（take——用毕即清）
    const previousActual = this.selectedIdx === null ? undefined : this.filteredIndices[this.selectedIdx];
    let previous = previousActual !== undefined ? this.enabledActual(previousActual) : null;
    if (previous === null && this.initialSelectedIdx !== undefined) {
      previous = this.enabledActual(this.initialSelectedIdx);
      this.initialSelectedIdx = undefined;
    }
    if (this.searchFieldVisible && this.query !== '') {
      const query = this.query.toLowerCase();
      this.filteredIndices = [];
      // 搜索态分组头保留（2026-12-13 设置选择器贴底化批——补齐 R166）：普通条目按子串
      // 不区分大小写匹配；分组头（`sectionHeader`——不要求自填 `searchValue`）不独立成行，
      // 仅当其下出现命中条目时把该条目**所属最近前序分组头**一并纳入（头纳入即清位——
      // 同组多条命中只纳一次，去重保序）；全表零命中时零分组头、正常呈空态文案
      let pendingHeader: number | null = null;
      for (let i = 0; i < items.length; i++) {
        const item = items[i]!;
        if (item.sectionHeader === true) {
          pendingHeader = i;
          continue;
        }
        const value = item.searchValue;
        if (value !== undefined && value.toLowerCase().includes(query)) {
          if (pendingHeader !== null) {
            this.filteredIndices.push(pendingHeader);
            pendingHeader = null;
          }
          this.filteredIndices.push(i);
        }
      }
    } else {
      this.filteredIndices = items.map((_, i) => i);
    }
    const len = this.filteredIndices.length;
    let next: number | null = null;
    if (previousActual !== undefined) next = this.filteredIndices.indexOf(previousActual);
    if (next === null || next < 0) {
      next = previous !== null ? this.filteredIndices.indexOf(previous) : null;
      if (next !== null && next < 0) next = null;
    }
    if (next !== null && this.visibleIsDisabled(next)) next = null;
    next ??= this.firstEnabledVisible() ?? (len > 0 ? 0 : null);
    this.selectedIdx = next;
    const visible = this.scrollWindow(len);
    this.scrollTop = 0;
    this.ensureVisible(len, visible);
    const now = this.selectedIndex;
    if (now !== previous) this.fireSelectionChanged();
  }

  /**
   * 滚动窗行数（对偶 codex `visible_rows`：内帽与上帧实显行数取小）——`ensureVisible`
   * 据此推窗顶。不掺外硬帽钳：外硬帽下的取景窗由 `computeWindowStart` 按落位时的行区高
   * 现算（选中行恒在窗内）；若在此按「帽 − 铬件 − 指示位 2」平扣，会把窗顶推过头——
   * 清单尾段的自然行高随之缩水、让位序把空行还给头间隙，尾帧取景窗比中段少 1 行
   * （SelectPanel 折行后暴露；修前 `visibleRows` 一函数兼两用）。
   */
  private scrollWindow(len: number): number {
    const cap = this.maxVisibleRows ?? Number.POSITIVE_INFINITY;
    const limit = this.renderedItems > 0 ? Math.min(cap, this.renderedItems) : cap;
    return Math.min(limit, Math.max(1, len));
  }

  /**
   * 翻页步幅 = 帽内取景窗行数（fx2-B「页幅 = 帽内取景窗行」）：外硬帽在场时按 render
   * 同一分配函数（`allocateAreas`）取行区实得高——让位序让出的头间隙 / tab 间隙 / 侧栏
   * 不占步幅。修前按「帽 − 铬件 − 指示位 2」平扣，头间隙在窗口化帧已让位仍被扣（步幅
   * 2 而实显窗 3 行）；未渲染前以最近量高宽现算。
   */
  private pageStep(len: number): number {
    const limit = this.scrollWindow(len);
    if (this.maxHeight === null) return limit;
    const f = this.frame(this.lastWidth);
    return Math.min(limit, Math.max(1, this.allocateAreas(this.maxHeight, f).areas[6]));
  }

  /** 窗顶随选中行（对偶 `scroll_state.rs:164-181` `ensure_visible`） */
  private ensureVisible(len: number, visible: number): void {
    if (len === 0 || visible === 0) {
      this.scrollTop = 0;
      return;
    }
    if (this.selectedIdx === null) {
      this.scrollTop = 0;
      return;
    }
    if (this.selectedIdx < this.scrollTop) this.scrollTop = this.selectedIdx;
    else if (this.selectedIdx > this.scrollTop + visible - 1) this.scrollTop = this.selectedIdx + 1 - visible;
  }

  /** 外部设查询（父视图重建保过滤——对偶 `set_search_query`） */
  setSearchQuery(query: string): void {
    const selected = this.selectedIndex;
    const changesSource = this.searchItemsActive() !== (query !== '' && this.searchItems.length > 0);
    this.searchActive = true;
    this.query = query;
    if (changesSource) {
      this.selectedIdx = null;
      this.scrollTop = 0;
      this.initialSelectedIdx = undefined;
    } else {
      this.initialSelectedIdx = selected ?? undefined;
      this.selectedIdx = null;
    }
    this.applyFilter();
  }

  private editSearchQuery(edit: (query: string) => string): void {
    const sourceWasActive = this.searchItemsActive();
    this.query = edit(this.query);
    if (sourceWasActive !== this.searchItemsActive()) {
      this.selectedIdx = null;
      this.scrollTop = 0;
    }
    this.applyFilter();
  }

  private onDemandSearchActive(): boolean {
    return this.searchActive && typeof this.searchMode === 'object';
  }

  private stopOnDemandSearch(): void {
    this.searchActive = false;
    this.editSearchQuery(() => '');
  }

  /* ---------------- 导航 ---------------- */

  private fireSelectionChanged(): void {
    const index = this.selectedIndex;
    if (index !== null) this.onSelectionChanged?.(index);
  }

  private moveSelected(delta: number): void {
    const before = this.selectedIndex;
    const len = this.visibleLength();
    if (len === 0 || this.selectedIdx === null) return;
    this.selectedIdx = stepCursorWrap(this.selectedIdx, delta, len);
    // 跳过禁用 / 节头行（环绕最多一周）
    for (let i = 0; i < len && this.visibleIsDisabled(this.selectedIdx!); i++) {
      this.selectedIdx = stepCursorWrap(this.selectedIdx!, delta, len);
    }
    this.ensureVisible(len, this.scrollWindow(len));
    if (this.selectedIndex !== before) this.fireSelectionChanged();
  }

  /**
   * 过滤后可见启用项夹取步进（甲 F3——供鼠标滚轮等不环绕场景单源消费）：
   * 按当前过滤后的可见集合 `filteredIndices` 向 `delta` 方向最多步进 `|delta|` 个启用项
   * （跳过禁用 / 节头行），触达首 / 末可见启用项即夹止不环绕；返回是否发生实际移动。
   */
  stepSelectionClamped(delta: number): boolean {
    if (this.completionValue !== 'active' || delta === 0) return false;
    const len = this.visibleLength();
    if (len === 0 || this.selectedIdx === null) return false;
    const dir: 1 | -1 = delta > 0 ? 1 : -1;
    const steps = Math.abs(Math.trunc(delta));
    if (steps === 0) return false;
    const beforeActual = this.selectedIndex;
    let cur = this.selectedIdx;
    for (let step = 0; step < steps; step++) {
      let next: number | null = null;
      for (let i = cur + dir; i >= 0 && i < len; i += dir) {
        if (!this.visibleIsDisabled(i)) {
          next = i;
          break;
        }
      }
      if (next === null) break;
      cur = next;
    }
    if (cur === this.selectedIdx) return false;
    this.selectedIdx = cur;
    this.ensureVisible(len, this.scrollWindow(len));
    if (this.selectedIndex !== beforeActual) this.fireSelectionChanged();
    return true;
  }

  /**
   * 翻页 / 端跳：夹取不环绕；落到禁用 / 节头行时按 `prefer` 方向顺找最近启用行
   * （对偶 `skip_disabled_down_clamped` / `skip_disabled_up_clamped`——先顺向后逆向）。
   */
  private jumpSelected(next: number, prefer: 1 | -1): void {
    const before = this.selectedIndex;
    const len = this.visibleLength();
    if (len === 0) return;
    let target = Math.min(Math.max(0, next), len - 1);
    if (this.visibleIsDisabled(target)) {
      const found = prefer === 1 ? this.nearestEnabledForward(target, len) : this.nearestEnabledBackward(target, len);
      target = found ?? target;
    }
    this.selectedIdx = target;
    this.ensureVisible(len, this.scrollWindow(len));
    if (this.selectedIndex !== before) this.fireSelectionChanged();
  }

  private nearestEnabledForward(start: number, len: number): number | null {
    for (let i = start + 1; i < len; i++) if (!this.visibleIsDisabled(i)) return i;
    for (let i = start - 1; i >= 0; i--) if (!this.visibleIsDisabled(i)) return i;
    return null;
  }

  private nearestEnabledBackward(start: number, len: number): number | null {
    for (let i = start - 1; i >= 0; i--) if (!this.visibleIsDisabled(i)) return i;
    for (let i = start + 1; i < len; i++) if (!this.visibleIsDisabled(i)) return i;
    return null;
  }

  private page(delta: 1 | -1): void {
    const len = this.visibleLength();
    const step = Math.max(1, this.pageStep(len));
    this.jumpSelected((this.selectedIdx ?? 0) + delta * step, delta);
  }

  private switchTab(step: 1 | -1): void {
    if (this.activeTabIndex === null || this.tabs.length === 0) return;
    const len = this.tabs.length;
    this.activeTabIndex = step === -1 ? (this.activeTabIndex - 1 + len) % len : (this.activeTabIndex + 1) % len;
    if (this.searchItems.length === 0) this.query = '';
    this.renderedItems = 0;
    this.selectedIdx = null;
    this.scrollTop = 0;
    this.applyFilter();
    if (this.selectedIdx === null) this.selectFirstEnabledRow();
    this.fireSelectionChanged();
  }

  private selectFirstEnabledRow(): void {
    this.selectedIdx = this.firstEnabledVisible() ?? (this.filteredIndices.length > 0 ? 0 : null);
    this.scrollTop = 0;
  }

  /* ---------------- 接受 / 取消 ---------------- */

  /** 数字位映射：第 n 个启用非子项行（`actual_idx_for_enabled_number` 对位） */
  private actualIndexForNumber(number: number): number | null {
    if (number === 0) return null;
    const items = this.activeItems();
    let count = 0;
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      if (ListSelectionView.itemIsEnabled(item) && item.childLabel === undefined && item.sectionHeader !== true) {
        count += 1;
        if (count === number) return i;
      }
    }
    return null;
  }

  private accept(kind: 'primary' | 'secondary'): void {
    const actual = this.selectedIndex;
    if (actual === null) {
      // 空结果 Enter 取消（R166）：先置完成态再回调，防回调重入绕过守卫或 settleTop 误判未结算
      this.completionValue = 'cancelled';
      this.onCancel?.();
      return;
    }
    const item = this.activeItems()[actual];
    if (item === undefined || !ListSelectionView.itemIsEnabled(item) || item.sectionHeader === true) return;
    if (kind === 'secondary' && item.secondaryAction === undefined) return;
    this.lastSelectedActual = actual;
    // 取消项：选中即取消路（confirmation 预选安全项 Cancel）
    if (kind === 'primary' && item.cancel === true) {
      this.completionValue = 'cancelled';
      this.onCancel?.();
      return;
    }
    // 先置完成态再回调（防回调重入触发二次结算或 onInterruptKey 覆写完成态）
    if (item.dismissOnSelect ?? true) this.completionValue = 'accepted';
    this.onSelect?.(item, actual, kind);
  }

  /** 快捷键直达（R169：`requireExplicitConfirmation` 行只移光标不执行） */
  private selectShortcut(actualIndex: number): void {
    const beforeActual = this.selectedIndex;
    const beforeVisible = this.selectedIdx;
    this.selectedIdx = this.filteredIndices.indexOf(actualIndex);
    if (this.selectedIdx < 0) {
      // 还原至可见下标域（PR-B N4：修前误将实际下标赋回可见下标）
      this.selectedIdx = beforeVisible;
      return;
    }
    this.ensureVisible(this.visibleLength(), this.scrollWindow(this.visibleLength()));
    const item = this.activeItems()[actualIndex];
    if (item?.requireExplicitConfirmation === true) {
      if (this.selectedIndex !== beforeActual) this.fireSelectionChanged();
      return;
    }
    this.accept('primary');
  }

  /** 取消（Esc / ctrl+c）：按需搜索激活仅退搜索；`allowCancel` 关闭即不收场 */
  private cancel(): void {
    if (this.onDemandSearchActive()) {
      this.stopOnDemandSearch();
      return;
    }
    if (!this.allowCancel) return;
    this.completionValue = 'cancelled';
    this.onCancel?.();
  }

  /**
   * ctrl+c 结算钩（R26 ③——OverlayContent 协议）：与 esc 同路保守收层；
   * 消费即结算在身 ask——返 `'handled'`；`allowCancel` 关闭返 `'not-handled'`。
   * 完成态单次守卫（PR-B F2）：已完成视图再次收到中断键时静默返 `'handled'`，
   * 不二次触发 `onCancel`、不覆写 `'accepted'` 完成态。
   */
  onInterruptKey(): 'handled' | 'not-handled' {
    if (this.completionValue !== 'active') return 'handled';
    if (this.onDemandSearchActive()) {
      this.stopOnDemandSearch();
      return 'handled';
    }
    if (!this.allowCancel) return 'not-handled';
    this.completionValue = 'cancelled';
    this.onCancel?.();
    return 'handled';
  }

  /* ---------------- 事件分发 ---------------- */

  /**
   * 键面（对偶 `list_selection_view.rs:1303-1465`）：list 键面单源（`keys/list-nav.ts`）
   * ——↑/ctrl+p/ctrl+k/k、↓/ctrl+n/ctrl+j/j、pgup/ctrl+b、pgdn/ctrl+f、home/end、enter、esc，
   * ←/→ 与 ctrl+h/ctrl+l 切 tab；搜索在场时可打印键归查询（导航仍走修饰键）；
   * 非搜索面裸键：选中行次要动作 → 行 `displayShortcut` / `childLabel` → 数字 1–9 直达
   * （key / text 双轨）；ctrl+d 与 esc 同路保守收层后转 `onQuit`（berry 副屏件族律）；
   * ctrl+c 走结算钩。完成态静默（单次语义）；栈内未消费不穿透（恒 true）。
   */
  handleEvent(event: InputEvent): boolean {
    if (this.completionValue !== 'active') return true;
    if (event.kind === 'key') {
      if (event.phase === 'release') return true;
      if (isPlainCtrl(event, 'd')) {
        if (this.onDemandSearchActive()) this.stopOnDemandSearch();
        else if (this.allowCancel) {
          this.completionValue = 'cancelled';
          this.onCancel?.();
          this.onQuit?.();
        }
        return true;
      }
      if (isPlainCtrl(event, 'c')) {
        this.onInterruptKey();
        return true;
      }
    }
    const searchVisible = this.searchFieldVisible;
    const plainText = isPlainTextEvent(event);
    const allowNav = !searchVisible || !plainText;
    const allowPlainActions = !this.onDemandSearchActive() || !plainText;
    if (event.kind === 'text') {
      // 非搜索面：text 游程逐字符判（裸字母 / 数字在 berry 两轨恒走 text）——按需搜索
      // 激活键经 singleKeyOf 统一归一（覆盖 '/' / 'space' / 'SPACE' / 'shift+s'，同时单字符
      // 不会命中 'ctrl+g' 等修饰串防字面误激活）；命中后同游程余下字符整段入查询
      if (!searchVisible && !this.onDemandSearchActive()) {
        const onDemandKey = typeof this.searchMode === 'object' ? singleKeyOf(this.searchMode.onDemand) : null;
        let rest = event.text;
        while (rest !== '' && this.completionValue === 'active') {
          if (onDemandKey !== null && !this.searchActive && singleKeyOf(rest[0]) === onDemandKey) {
            this.searchActive = true;
            rest = rest.slice(1);
            if (rest !== '') this.editSearchQuery((query) => query + rest);
            return true;
          }
          this.handlePlainChar(rest[0]!);
          rest = rest.slice(1);
        }
        return true;
      }
      if (searchVisible) {
        this.editSearchQuery((query) => query + event.text);
      }
      return true;
    }
    if (event.kind === 'paste') {
      if (!searchVisible) return true;
      const pasted = normalizePastedQuery(event.text, this.query);
      if (pasted !== null) this.editSearchQuery((query) => query + pasted);
      return true;
    }
    if (event.kind !== 'key') return true; // IME / 鼠标：层内终局
    if (this.onDemandSearchActive()) {
      if (!event.ctrl && !event.alt && !event.meta && event.key === 'escape') {
        this.stopOnDemandSearch();
        return true;
      }
      if (!event.ctrl && !event.alt && !event.meta && event.key === 'enter') {
        this.accept('primary');
        return true;
      }
    }
    if (searchVisible && event.key === 'backspace') {
      this.editSearchQuery((query) => [...query].slice(0, -1).join(''));
      return true;
    }
    const action = listActionOf(event);
    if (allowNav && action !== null) {
      switch (action) {
        case 'move-up':
          this.moveSelected(-1);
          return true;
        case 'move-down':
          this.moveSelected(1);
          return true;
        case 'page-up':
          this.page(-1);
          return true;
        case 'page-down':
          this.page(1);
          return true;
        case 'jump-top':
          this.jumpSelected(0, 1);
          return true;
        case 'jump-bottom':
          this.jumpSelected(this.visibleLength() - 1, -1);
          return true;
        case 'move-left':
          if (this.tabsEnabled()) this.switchTab(-1);
          return true;
        case 'move-right':
          if (this.tabsEnabled()) this.switchTab(1);
          return true;
        case 'accept':
          if (allowPlainActions) this.accept('primary');
          return true;
        case 'cancel':
          if (allowPlainActions && this.allowCancel) this.cancel();
          return true;
        default:
          return true;
      }
    }
    const binding = bindingOfEvent(event);
    const selected = this.selectedIndex === null ? undefined : this.activeItems()[this.selectedIndex];
    // 选中行次要动作（R169 / PR-B F1）：置于修饰键兜底吞键之前（对齐 codex list_selection_view.rs:1403-1421），
    // 使含修饰键的单键（如 ctrl+s）在非搜索态与搜索态均可达；保持 ctrl+c/d、onDemand enter/esc、backspace 与 listActionOf 在前
    if (allowNav && binding !== null && selected?.secondaryAction !== undefined) {
      const actionKey = singleKeyOf(selected.secondaryAction.key) ?? selected.secondaryAction.key;
      if (binding === actionKey) {
        this.accept('secondary');
        return true;
      }
    }
    // 按需搜索激活键（同样置于修饰键兜底之前，使非列表导航修饰键形如 ctrl+g / alt+/ 可达）
    if (typeof this.searchMode === 'object' && !this.searchActive && binding !== null) {
      const onDemandKey = singleKeyOf(this.searchMode.onDemand) ?? this.searchMode.onDemand;
      if (binding === onDemandKey) {
        this.searchActive = true;
        return true;
      }
    }
    if (
      event.ctrl ||
      event.alt ||
      event.meta ||
      event.key === 'enter' ||
      event.key === 'escape' ||
      event.key === 'backspace'
    ) {
      return true; // 修饰键组合层内终局（模态独占）
    }
    if (searchVisible) {
      if (event.key.length === 1) this.editSearchQuery((query) => query + event.key);
      return true;
    }
    if (event.key.length === 1) this.handlePlainChar(event.key);
    return true;
  }

  /** 非搜索面裸字符分诊：k/j 导航（list 键面 text 轨对偶）→ 选中行次要动作 → 行快捷键 / 子项字母 → 数字直达 */
  private handlePlainChar(ch: string): void {
    if (ch === 'k') {
      this.moveSelected(-1);
      return;
    }
    if (ch === 'j') {
      this.moveSelected(1);
      return;
    }
    const items = this.activeItems();
    const selected = this.selectedIndex === null ? undefined : items[this.selectedIndex];
    // text 轨字符走与配置键同一 singleKeyOf 归一（含 ' ' → 'space'、'S' → 'shift+s'、'+' → '+'）
    const binding = singleKeyOf(ch) ?? ch;
    if (selected?.secondaryAction !== undefined) {
      const actionKey = singleKeyOf(selected.secondaryAction.key) ?? selected.secondaryAction.key;
      if (actionKey === binding) {
        this.accept('secondary');
        return;
      }
    }
    const hit = items.findIndex(
      (item) => ListSelectionView.itemIsEnabled(item) && (item.displayShortcut === ch || item.childLabel === ch),
    );
    if (hit >= 0) {
      this.selectShortcut(hit);
      return;
    }
    // 整表超 9 项去编号态下数字直达关闭（编号不在场——数字键不劫）
    if (this.autoNumberShortcuts && !this.numberingSuppressed() && ch >= '1' && ch <= '9') {
      const target = this.actualIndexForNumber(Number(ch));
      if (target !== null) this.selectShortcut(target);
    }
  }

  /* ---------------- 量高与落位（R168 让位序） ---------------- */

  /** surface inset 行数（在场 2——上1/下1；缺席 0） */
  private get insetRows(): number {
    return this.surfaceStyle === null ? 0 : SURFACE_INSET_V * 2;
  }

  /** surface inset 列数（在场 4——左2/右2；缺席 0） */
  private get insetColumns(): number {
    return this.surfaceStyle === null ? 0 : SURFACE_INSET_H * 2;
  }

  /** 活动头（tab 专属头量高 > 0 即替代视图级头——R170「tab 专属头」） */
  private activeHeader(width: number): Renderable {
    if (this.activeTabIndex !== null) {
      const tabHeader = this.tabs[this.activeTabIndex]?.header;
      if (tabHeader !== undefined && tabHeader.measure(width) > 0) return tabHeader;
    }
    return this.header;
  }

  private headerHeight(width: number): number {
    const active = this.activeHeader(width).measure(width);
    if (!this.reserveResultRows) return active;
    let max = active;
    for (const tab of this.tabs) max = Math.max(max, (tab.header ?? this.header).measure(width));
    return max;
  }

  /** tab 条高（有 tab 且宽 > 0 即 1 行） */
  private tabHeight(width: number): number {
    return this.tabs.length > 0 && width > 0 ? 1 : 0;
  }

  /** 活动页脚提示（选中行提示〔按需搜索态优先 searchFooterHint〕→ 基座〔tab 专属 ?? 视图级〕+ 行级次要动作提示拼接） */
  private activeFooterHint(): readonly HintSegment[] {
    // PR-B F4：先解活动 tab 专属页脚再回落视图级页脚，使 tabs 与行级 secondaryAction 并存时保留 tab 页脚段
    const tabHint = this.activeTabIndex !== null ? this.tabs[this.activeTabIndex]?.footerHint : undefined;
    const base = tabHint ?? this.footerHint ?? [];
    const selected = this.selectedIndex === null ? undefined : this.activeItems()[this.selectedIndex];
    if (selected !== undefined) {
      if (this.onDemandSearchActive() && selected.searchFooterHint !== undefined) return selected.searchFooterHint;
      if (selected.footerHint !== undefined) return selected.footerHint;
      if (selected.secondaryAction !== undefined) return [...base, ...selected.secondaryAction.hint];
    }
    return base;
  }

  /** 页脚提示候选集（`reserveResultRows` 时按最高者保行——对偶 `footer_hint_lines`） */
  private footerHintCandidates(): readonly (readonly HintSegment[])[] {
    const out: (readonly HintSegment[])[] = [this.footerHint ?? []];
    for (const tab of this.tabs) out.push(tab.footerHint ?? []);
    const lists: readonly (readonly SelectionItem[])[] = [
      this.items,
      this.searchItems,
      ...this.tabs.map((tab) => tab.items),
    ];
    for (const list of lists) {
      for (const item of list) {
        if (item.footerHint !== undefined) out.push(item.footerHint);
        if (item.secondaryAction !== undefined) out.push(item.secondaryAction.hint);
        if (item.searchFooterHint !== undefined) out.push(item.searchFooterHint);
      }
    }
    return out;
  }

  /** 选中项描述是否落页脚（`selectedBelowWhenNarrow` 命中） */
  private showSelectedDescriptionBelow(rows: readonly DisplayRow[], maxItems: number, width: number): boolean {
    if (rows.length === 0) return false;
    const visible = Math.min(maxItems, rows.length);
    const start = this.computeWindowStart(rows, visible);
    const descCol = fitDescColumn(rows, start, visible, Math.max(1, width), this.columnConfig);
    return shouldShowSelectedBelow(this.columnConfig.descriptionLayout, Math.max(1, width), descCol);
  }

  /**
   * 页脚说明行集（`selectedBelowWhenNarrow` 命中时所选条目描述与视图级 note 上下并显
   * ——2026-12-13 设置选择器贴底化批：所选条目描述在上、视图 `footerNote` 在下，均 dim、
   * 紧邻堆叠不插空行、不覆盖 note；描述取值与行内同源 `selectedDescription ?? description`；
   * 无选中或选中项无描述时仅呈 note）。
   */
  private footerNoteLines(width: number, showSelected: boolean): string[] {
    const wrap = (text: string): string[] => wrapText(text, Math.max(1, width), { hangingIndent: false });
    const noteLines = this.footerNote === undefined ? [] : wrap(this.footerNote);
    if (!showSelected) return noteLines;
    const selected = this.selectedIndex === null ? undefined : this.activeItems()[this.selectedIndex];
    const description = selected?.selectedDescription ?? selected?.description;
    const lines = description === undefined ? [...noteLines] : [...wrap(description), ...noteLines];
    if (!this.reserveResultRows) return lines;
    // 保高口径 = max(各条目描述折行数) + footerNote 折行数（两者上下并显，逐条目切换不跳高）
    let maxDescription = 0;
    const lists: readonly (readonly SelectionItem[])[] = [
      this.items,
      this.searchItems,
      ...this.tabs.map((tab) => tab.items),
    ];
    for (const list of lists) {
      for (const item of list) {
        const text = item.selectedDescription ?? item.description;
        if (text !== undefined) maxDescription = Math.max(maxDescription, wrap(text).length);
      }
    }
    const height = maxDescription + noteLines.length;
    return lines.concat(Array.from({ length: Math.max(0, height - lines.length) }, () => ''));
  }

  /** 页脚提示行数（整段让位单行——`reserveResultRows` 时按候选最高者保行） */
  private footerHintHeight(width: number): number {
    const measure = (segments: readonly HintSegment[]): number => measureHintSpans(segments, width, this.platform);
    let height = measure(this.activeFooterHint());
    height = height > 0 ? 1 : 0;
    if (this.reserveResultRows) {
      for (const candidate of this.footerHintCandidates()) {
        if (measure(candidate) > 0) height = Math.max(height, 1);
      }
    }
    return height;
  }

  /**
   * 可编号启用项数（启用、非 `childLabel` 子项、非 `sectionHeader` 分组头——当前过滤集内）：
   * 行沟槽数字位宽与整表超 9 项去编号律的判据。
   */
  private numberableEnabledCount(): number {
    const items = this.activeItems();
    let enabledCount = 0;
    for (const actual of this.filteredIndices) {
      const item = items[actual];
      if (
        item !== undefined &&
        ListSelectionView.itemIsEnabled(item) &&
        item.childLabel === undefined &&
        item.sectionHeader !== true
      )
        enabledCount += 1;
    }
    return enabledCount;
  }

  /** 整表去编号态（`hideNumberingOverNine` 在场 ∧ 搜索未激活 ∧ 可编号启用项数 > 9） */
  private numberingSuppressed(): boolean {
    return this.hideNumberingOverNine && !this.searchFieldVisible && this.numberableEnabledCount() > 9;
  }

  /**
   * 排版行集（R165 行形成形位）：沟槽 `{›|空格} {n}. `——n 仅对启用非子项递增，禁用 /
   * 节头 / 子项与第 10 行起等宽空槽；搜索在场即去编号（R166）；` (current)` 并入名称；
   * 编号面 `displayShortcut` 以 `(键)` 缀名、不编号面替代数字位。
   * 整表超 9 项去编号律（`hideNumberingOverNine`——仅五枚贴底设置面板启用）：命中时全表
   * 前缀统一 `{›|空格} `，不留编号槽宽。
   */
  private buildRows(): DisplayRow[] {
    const items = this.activeItems();
    const enabledCount = this.numberableEnabledCount();
    const numberWidth = String(Math.max(1, enabledCount)).length;
    const suppressNumbering = this.hideNumberingOverNine && !this.searchFieldVisible && enabledCount > 9;
    let enabledRowNumber = 0;
    const rows: DisplayRow[] = [];
    for (let visible = 0; visible < this.filteredIndices.length; visible++) {
      const actual = this.filteredIndices[visible]!;
      const item = items[actual];
      if (item === undefined) continue;
      const selected = this.selectedIdx === visible;
      const mark = selected ? CURSOR_MARK : ' ';
      const disabled = !ListSelectionView.itemIsEnabled(item);
      const name = item.isCurrent === true && item.sectionHeader !== true ? `${item.name} (current)` : item.name;
      let prefix: string;
      if (this.searchFieldVisible) {
        prefix = `${mark} `; // 搜索激活后才去编号（数字键归查询）
      } else if (suppressNumbering) {
        prefix = `${mark} `; // 整表超 9 项：全表不编号、不留槽宽（数字直达同步关闭）
      } else if (item.sectionHeader === true) {
        prefix = `${mark} ${' '.repeat(numberWidth + 2)}`;
      } else if (!this.autoNumberShortcuts) {
        prefix =
          item.displayShortcut === undefined
            ? `${mark} `
            : `${mark} ${displayLabelChord(item.displayShortcut, this.platform)}. `;
      } else if (disabled) {
        prefix = `${mark} ${' '.repeat(numberWidth + 2)}`;
      } else if (item.childLabel !== undefined) {
        prefix = `${mark}    ${item.childLabel}. `;
      } else {
        enabledRowNumber += 1;
        prefix =
          enabledRowNumber <= 9
            ? `${mark} ${enabledRowNumber}. `
            : `${mark} ${' '.repeat(String(enabledRowNumber).length + 2)}`;
      }
      const description = selected ? (item.selectedDescription ?? item.description) : item.description;
      rows.push({
        actualIndex: actual,
        prefix,
        name,
        displayShortcut:
          this.autoNumberShortcuts && item.displayShortcut !== undefined
            ? displayLabelChord(item.displayShortcut, this.platform)
            : undefined,
        description,
        categoryTag: item.categoryTag,
        disabled,
        disabledReason: item.disabledReason,
        wrapIndent: description === undefined && item.disabledReason === undefined ? stringWidth(prefix) : undefined,
        sectionHeader: item.sectionHeader === true,
      });
    }
    return rows;
  }

  /** 行窗起点（对偶 `compute_item_window_start`） */
  private computeWindowStart(rows: readonly DisplayRow[], maxItems: number): number {
    if (rows.length === 0 || maxItems === 0) return 0;
    let start = Math.min(this.scrollTop, Math.max(0, rows.length - 1));
    if (this.selectedIdx !== null) {
      if (this.selectedIdx < start) start = this.selectedIdx;
      else if (this.selectedIdx > start + maxItems - 1) start = this.selectedIdx + 1 - maxItems;
    }
    return start;
  }

  /** 折行视口内选中行是否可见（对偶 `is_selected_visible_in_wrapped_viewport`） */
  private selectedVisibleInWrappedViewport(
    rows: readonly DisplayRow[],
    start: number,
    maxItems: number,
    descCol: number,
    width: number,
    viewportHeight: number,
  ): boolean {
    if (viewportHeight === 0) return false;
    let used = 0;
    for (let i = start; i < Math.min(rows.length, start + maxItems); i++) {
      const lines = Math.max(1, wrappedLineCount(rows[i]!, descCol, width, this.columnConfig.descriptionLayout));
      if (used > 0 && used + lines > viewportHeight) return false;
      if (i === this.selectedIdx) return true;
      used += lines;
      if (used >= viewportHeight) return false;
    }
    return false;
  }

  /** 折行行高把选中行挤出视口时推进窗起点（对偶 `adjust_start_for_wrapped_selection_visibility`） */
  private adjustStartForWrapped(
    rows: readonly DisplayRow[],
    maxItems: number,
    width: number,
    viewportHeight: number,
  ): number {
    let start = this.computeWindowStart(rows, maxItems);
    if (this.selectedIdx === null || viewportHeight === 0) return start;
    const descMeasure = Math.min(maxItems, Math.max(1, viewportHeight));
    while (start < this.selectedIdx) {
      const descCol = fitDescColumn(rows, start, descMeasure, width, this.columnConfig);
      if (this.selectedVisibleInWrappedViewport(rows, start, maxItems, descCol, width, viewportHeight)) break;
      start += 1;
    }
    return start;
  }

  /** 窗内行高（wrapped = 折行行数和、空集占位 1；single-line = 窗内行数、空集占位 1） */
  private rowsHeightFor(rows: readonly DisplayRow[], budget: number, width: number): number {
    if (rows.length === 0) return 1;
    const maxItems = Math.min(budget, rows.length);
    if (maxItems <= 0) return 0;
    if (this.rowDisplay === 'single-line') return maxItems;
    const start = this.adjustStartForWrapped(rows, maxItems, width, Number.MAX_SAFE_INTEGER);
    const descCol = fitDescColumn(rows, start, maxItems, Math.max(1, width), this.columnConfig);
    let total = 0;
    for (let i = start; i < Math.min(rows.length, start + maxItems); i++) {
      total += wrappedLineCount(rows[i]!, descCol, Math.max(1, width), this.columnConfig.descriptionLayout);
    }
    return Math.max(1, total);
  }

  /** 并排布局（R171）：内容宽下放得下 `(listWidth, sideWidth)`，否则 null（堆叠回退） */
  private sideBySide(contentWidth: number): { listWidth: number; sideWidth: number } | null {
    if (this.sideContent === undefined) return null;
    return sideBySideLayoutWidths(contentWidth, this.sideContentWidth, this.sideContentMinWidth);
  }

  private stackedSideRenderer(): Renderable | undefined {
    return this.stackedSide ?? this.sideContent;
  }

  /** 量高框架（与高无关的自然尺寸——measure / render 同一账） */
  private frame(width: number): {
    readonly rows: DisplayRow[];
    readonly rowsWidth: number;
    /** 行区自然高（reserveResultRows 时保行预算——渲染与量高共用） */
    readonly rowsHeight: number;
    /** 未保预算的实内容行高（溢出判定依据——不受 reserve 抬高影响） */
    readonly naturalRowsHeight: number;
    /** 条目数超内帽（与区域高无关的溢出半边；视觉行高溢出须知道区域高——归 allocateAreas 判） */
    readonly overflow: boolean;
    readonly headerHeight: number;
    readonly tabHeight: number;
    readonly searchHeight: number;
    readonly tabGap: number;
    readonly stackedSideHeight: number;
    readonly sideBySide: { listWidth: number; sideWidth: number } | null;
    readonly noteLines: string[];
    readonly hintHeight: number;
  } {
    const innerWidth = Math.max(0, width - this.insetColumns);
    const rows = this.buildRows();
    const side = this.sideBySide(innerWidth);
    // 并排时行区按扣间隙与侧栏后的列表宽量高（codex effective_rows_width）；否则取内容宽
    const rowsWidth = side === null ? innerWidth : Math.max(0, innerWidth - SIDE_CONTENT_GAP - side.sideWidth);
    const cap = this.maxVisibleRows ?? Number.POSITIVE_INFINITY;
    // reserveResultRows：过滤收缩后结果区仍保行预算（对偶 result_area_height）
    const naturalRowsHeight = this.rowsHeightFor(rows, cap, rowsWidth);
    const showSelectedBelow = this.showSelectedDescriptionBelow(rows, cap, rowsWidth);
    const footerWidth = Math.max(0, innerWidth);
    const noteLines = this.footerNoteLines(footerWidth, showSelectedBelow);
    const hintHeight = this.footerHintHeight(footerWidth);
    const headerHeight = this.headerHeight(innerWidth);
    const tabHeight = this.tabHeight(innerWidth);
    const searchHeight = this.searchFieldVisible ? 1 : 0;
    const stackedSide = side === null ? (this.stackedSideRenderer()?.measure(innerWidth) ?? 0) : 0;
    return {
      rows,
      rowsWidth,
      rowsHeight: this.reserveResultRows
        ? Math.max(naturalRowsHeight, Math.min(cap, this.maxVisibleRows ?? 0))
        : naturalRowsHeight,
      naturalRowsHeight,
      overflow: rows.length > cap,
      headerHeight,
      tabHeight,
      searchHeight,
      tabGap: tabHeight > 0 && searchHeight > 0 ? 1 : 0,
      // 堆叠侧栏内容高（间隙 1 行由 layoutAreas 的 side_gap 位另计——与 codex sizes.side 同义）
      stackedSideHeight: stackedSide,
      sideBySide: side,
      noteLines,
      hintHeight,
    };
  }

  /** 铬件固定高（头 / tab / 搜索 / 堆叠侧栏 / 页脚——行与指示位之外） */
  private chromeHeight(f: ReturnType<ListSelectionView['frame']>): number {
    return (
      this.insetRows +
      f.headerHeight +
      (f.headerHeight > 0 ? this.headerGap : 0) +
      f.tabHeight +
      f.tabGap +
      f.searchHeight +
      // 堆叠侧栏：间隙 1 行 + 侧高（并排时不计高）
      (f.stackedSideHeight > 0 ? 1 : 0) +
      f.stackedSideHeight +
      f.noteLines.length +
      f.hintHeight
    );
  }

  /**
   * 帽内行预算与溢出判定（measure / render 同一账——R168「量高按折行实高」须与落位同一
   * 分配函数）：溢出与行区实得高都取自 `allocateAreas`——**溢出 = 条目数超内帽 或 视觉行高
   * 放不进「不留指示位」分配下的行区**（两量纲各比各的：条目数比内帽、视觉行高比行区实得高）。
   * 修前两病：① 把折行视觉行高与「内帽条目数」混量纲比较（`naturalRowsHeight > min(cap,
   * available)`），≤ 8 条目折成 > 8 视觉行时即便区域高恰等量高也误判溢出——让出 2 行给
   * 指示位、行区裁掉 2 行内容并出 bogus「↓ 0 更多」（B-1）；② 可用量按「扣全部铬件」平算，
   * 让位序里本会让出的头间隙 / tab 间隙 / 侧栏也被照扣——3 条目 + tab 条在 5 行区域
   * 误判溢出、白占 2 行指示位。指示位 2 行的预留归 `layoutAreas` 单源；量高侧另有外硬帽
   * 钳定，此处不再重复扣减（修前 `available - (overflow ? 2 : 0)` 为等价冗余）。
   */
  private rowBudget(
    outerHeight: number | null,
    f: ReturnType<ListSelectionView['frame']>,
  ): { budget: number; overflow: boolean } {
    const cap = this.maxVisibleRows ?? Number.POSITIVE_INFINITY;
    if (outerHeight === null) return { budget: cap, overflow: f.overflow };
    const { areas, overflow } = this.allocateAreas(outerHeight, f);
    return { budget: areas[6], overflow };
  }

  /** 帽内行高（reserveResultRows 时保行预算——与 frame().rowsHeight 同律） */
  private rowsHeightInBudget(f: ReturnType<ListSelectionView['frame']>, budget: number): number {
    const measured = this.rowsHeightFor(f.rows, budget, f.rowsWidth);
    return this.reserveResultRows ? Math.max(measured, Math.min(budget, this.maxVisibleRows ?? 0)) : measured;
  }

  /**
   * 量高（两段协议）：自然高 = inset + 头 + 头间隙 + tab + tab 间隙 + 搜索行 + 行高 +
   * 指示位（条目超视口时恒 2 行）+ 堆叠侧栏（间隙 1 + 侧高）+ 页脚两位；外硬帽在场
   * （`setMaxHeight`）即与内 8 行软帽取小——按帽内行预算重算行高与溢出。Wrapped 档
   * 行高按折行实高计、可超 8（R168——≤ 8 条目折成 > 8 视觉行不判溢出、无指示位，
   * 以量高结果为区域高落位时全显）。
   */
  measure(width: number): number {
    this.lastWidth = width;
    const f = this.frame(width);
    if (this.maxHeight === null) return this.chromeHeight(f) + f.rowsHeight + (f.overflow ? 2 : 0);
    const { budget, overflow } = this.rowBudget(this.maxHeight, f);
    const height = this.chromeHeight(f) + this.rowsHeightInBudget(f, budget) + (overflow ? 2 : 0);
    return Math.min(this.maxHeight, height);
  }

  /**
   * 让位序落位（对偶 `selection_picker_layout.rs:18-54` `picker_areas`——R168：
   * 页脚先让，再 `header_gap → tab_gap → side → rows`；头部裁切保 1 行 elision；
   * 指示位在条目超视口时恒预留——行预算不足 `min(rows, 3) + 2` 时才让出）。
   * 矮窗 tab 条让位形（实现同 codex）：tab 条与搜索行先占（`minimum_rows` 有 tab 时
   * 取 1），标题其后才分——高 1 时留 tab 条去标题（行区亦为 0）、高 2 时 tab 条 + 1 行
   * 结果、高 3 起标题回来。返回自上而下 10 段行高：header / header_gap / tabs /
   * tab_gap / search / above / rows / below / side_gap / side。
   */
  private layoutAreas(
    height: number,
    sizes: { header: number; headerGap: number; tabs: number; search: number; rows: number; side: number },
    overflow: boolean,
  ): PickerAreas {
    const tabs = Math.min(sizes.tabs, height);
    const search = Math.min(sizes.search, Math.max(0, height - tabs));
    const minimumRowsInitial = Math.min(sizes.rows, tabs > 0 ? 1 : 3);
    const minimumHeader = sizes.header > 0 && height - tabs - search > (sizes.rows > 0 ? 1 : 0) ? 1 : 0;
    const header = Math.max(
      Math.min(sizes.header, Math.max(0, height - tabs - search - minimumRowsInitial)),
      minimumHeader,
    );
    let remaining = Math.max(0, height - header - tabs - search);
    const indicators = overflow && remaining >= minimumRowsInitial + 2 ? 1 : 0;
    remaining = Math.max(0, remaining - indicators * 2);
    const minimumRows = Math.min(sizes.rows, 3, remaining);
    const headerGap = header > 0 ? Math.min(sizes.headerGap, Math.max(0, remaining - minimumRows)) : 0;
    remaining = Math.max(0, remaining - headerGap);
    const tabGap = tabs > 0 && search > 0 && remaining > minimumRows ? 1 : 0;
    remaining = Math.max(0, remaining - tabGap);
    const side = Math.min(sizes.side, Math.max(0, remaining - minimumRows - 1));
    const sideGap = side > 0 ? 1 : 0;
    const rows = Math.max(0, Math.min(sizes.rows, remaining - side - sideGap));
    return [header, headerGap, tabs, tabGap, search, indicators, rows, indicators, sideGap, side];
  }

  /**
   * 区域分配（render 落位、量高溢出判定与翻页步幅同一函数——「量高与落位走同一分配函数」）：
   * 页脚先让（保最低内容 = 头 1 行 + tab + 搜索行 + 1 行结果）→ 以实得区域高为外硬帽 →
   * `layoutAreas` 让位序两遍：先**不留指示位**分一次，行区实得高 `plainRows` 即视觉行的
   * 可用量（让位序里会让出的头间隙 / tab 间隙 / 侧栏不占）；**溢出 = 条目数超内帽 或
   * 视觉行高 > `plainRows`**——溢出再带指示位重分一遍（行区以自然行高入让位序，折行行高
   * 可超行数——由 area 高夹紧）。
   */
  private allocateAreas(
    regionHeight: number,
    f: ReturnType<ListSelectionView['frame']>,
  ): {
    readonly areas: PickerAreas;
    readonly contentHeight: number;
    readonly footerRows: number;
    readonly overflow: boolean;
  } {
    const minimumContent = Math.min(f.headerHeight, 1) + f.tabHeight + f.searchHeight + 1;
    const footerRows = Math.min(
      f.noteLines.length + f.hintHeight,
      Math.max(0, regionHeight - this.insetRows - minimumContent),
    );
    const contentHeight = Math.max(0, regionHeight - footerRows - this.insetRows);
    const sizes = {
      header: f.headerHeight,
      headerGap: this.headerGap,
      tabs: f.tabHeight,
      search: f.searchHeight,
      rows: f.rowsHeight,
      side: f.stackedSideHeight,
    };
    const plain = this.layoutAreas(contentHeight, sizes, false);
    const overflow = f.overflow || f.naturalRowsHeight > plain[6];
    const areas = overflow ? this.layoutAreas(contentHeight, sizes, true) : plain;
    return { areas, contentHeight, footerRows, overflow };
  }

  /**
   * 落位（两段协议）：铺底（写格覆盖——未写格透出主树文字）→ 页脚先让 →
   * header（裁切留 1 行 `[… N 行]` dim）→ tab 条 → 搜索行 → 指示位 + 行 →
   * 侧栏（并排 / 堆叠）→ 页脚 note / hint。选中行整行铺底（每列 bg 相等——对偶
   * `selection_picker_tests.rs:95-105`）；按需搜索态声明光标于查询尾。
   */
  render(buffer: CellBuffer, region: Region): void {
    this.renderedItems = 0;
    this.searchCursor = null;
    if (region.width <= 0 || region.height <= 0) return;
    this.lastWidth = region.width;
    const f = this.frame(region.width);
    const base = this.surfaceStyle ?? undefined;
    for (let r = 0; r < region.height; r++) {
      for (let c = 0; c < region.width; c++) buffer.setCell(region.row + r, region.col + c, ' ', base);
    }
    const col0 = region.col + (this.surfaceStyle === null ? 0 : SURFACE_INSET_H);
    const width = Math.max(0, region.width - this.insetColumns);
    const top = region.row + (this.surfaceStyle === null ? 0 : SURFACE_INSET_V);
    const { areas, contentHeight, footerRows } = this.allocateAreas(region.height, f);
    const [
      headerRows,
      headerGapRows,
      tabRows,
      tabGapRows,
      searchRows,
      aboveRows,
      listRows,
      belowRows,
      sideGapRows,
      sideRows,
    ] = areas;
    let y = top;

    // 头：裁切留 1 行 `[… N 行]`（搜索行在场时不留——对偶 codex elision 分支）；铬件串按宽
    // ellipsize（N-7——极窄窗越界由缓冲吸收改为 … 收口）
    const header = this.activeHeader(width);
    if (headerRows < f.headerHeight && !this.searchFieldVisible) {
      if (headerRows > 0) {
        if (headerRows > 1) header.render(buffer, { row: y, col: col0, width, height: headerRows - 1 });
        buffer.writeText(y + headerRows - 1, col0, ellipsize(`[… ${f.headerHeight} 行]`, width), ELISION_STYLE);
      }
    } else if (headerRows > 0) {
      header.render(buffer, { row: y, col: col0, width, height: headerRows });
    }
    y += headerRows + headerGapRows;

    // tab 条（R170——共享 renderTabBar 滑窗）
    if (tabRows > 0) {
      renderTabBar(
        buffer,
        { row: y, col: col0, width, height: 1 },
        this.tabs.map((tab) => tab.label),
        this.activeTabIndex ?? 0,
        this.theme,
      );
    }
    y += tabRows + tabGapRows;

    // 搜索行（R166——恒占列表上方 1 行；按需态带标签 + 光标）；行内各串按剩余宽 … 收口
    if (searchRows > 0) {
      if (this.onDemandSearchActive()) {
        const labelStyle = this.theme.accent !== undefined ? { fg: this.theme.accent, bold: true } : BOLD;
        const label = ellipsize(ON_DEMAND_SEARCH_LABEL, width);
        buffer.writeText(y, col0, label, labelStyle);
        const labelWidth = stringWidth(label);
        const rest = Math.max(0, width - labelWidth);
        if (this.query === '' && this.searchPlaceholder !== undefined) {
          buffer.writeText(y, col0 + labelWidth, ellipsize(this.searchPlaceholder, rest), DIM_TEXT);
        } else {
          buffer.writeText(y, col0 + labelWidth, ellipsize(this.query, rest));
        }
        const cursorOffset = Math.min(labelWidth + stringWidth(this.query), Math.max(0, width - 1));
        this.searchCursor = { row: y, col: col0 + cursorOffset };
        buffer.setCursor(y, col0 + cursorOffset);
      } else {
        const text = this.query === '' ? (this.searchPlaceholder ?? '') : this.query;
        buffer.writeText(y, col0, ellipsize(text, width), this.query === '' ? DIM_TEXT : undefined);
      }
    }
    y += searchRows;

    // 行：窗起点（折行按行高校正）→ 描述列 → 逐行落格；选中行整行铺底
    const rowsWidth = f.rowsWidth;
    const rowsBottom = y + aboveRows + listRows + belowRows;
    if (listRows > 0) {
      if (f.rows.length === 0) {
        buffer.writeText(y + aboveRows, col0, ellipsize(this.emptyMessage, rowsWidth), EMPTY_STYLE);
      } else {
        // 可见行帽（内 8 行软帽）在此统一执法——行区行数与条目数取小
        const maxItems = Math.min(this.maxVisibleRows ?? Number.POSITIVE_INFINITY, listRows, f.rows.length);
        const wrapped = this.rowDisplay === 'wrapped';
        const start = wrapped
          ? this.adjustStartForWrapped(f.rows, maxItems, rowsWidth, listRows)
          : this.computeWindowStart(f.rows, maxItems);
        const descCol = fitDescColumn(
          f.rows,
          start,
          Math.min(maxItems, Math.max(1, listRows)),
          Math.max(1, rowsWidth),
          this.columnConfig,
        );
        let cur = y + aboveRows;
        let renderedItems = 0;
        let fullyRenderedItems = 0;
        let clipped = false;
        for (let i = start; i < Math.min(f.rows.length, start + maxItems); i++) {
          if (cur >= y + aboveRows + listRows) break;
          const row = f.rows[i]!;
          const lines = wrapped
            ? wrapRowLines(row, descCol, Math.max(1, rowsWidth), this.columnConfig.descriptionLayout)
            : [
                clipSpans(
                  buildFullLine(row, descCol, Math.max(1, rowsWidth), this.columnConfig.descriptionLayout),
                  rowsWidth,
                ),
              ];
          clipped ||= lines.length > y + aboveRows + listRows - cur;
          const selected = i === this.selectedIdx && !row.disabled;
          if (selected) {
            for (let k = 0; k < lines.length && cur + k < rowsBottom - belowRows; k++)
              paintSelectionRow(buffer, cur + k, col0, rowsWidth, this.activeStyle);
          }
          let painted = 0;
          for (const line of lines) {
            if (cur >= y + aboveRows + listRows) break;
            this.writeSpans(buffer, cur, col0, line, selected, row.disabled && !selected, row.sectionHeader);
            cur += 1;
            painted += 1;
          }
          // 两个口径分账：已画条目（画出 ≥ 1 行——取景窗与翻页步幅沿用它）与全画出的条目
          //（下指示位计数口径）。末条目只画出部分续行时它仍是「没看全的一条」，计入已画
          // 会把下方余量算少——出「↓ 0 更多」而实际还有一条没看全（B7 二轮窄审 G-1）
          if (painted > 0) renderedItems += 1;
          if (painted === lines.length) fullyRenderedItems += 1;
        }
        this.renderedItems = renderedItems;
        const hasAbove = start > 0;
        const remainingBelow = f.rows.length - start - fullyRenderedItems;
        const hasBelow = clipped || remainingBelow > 0;
        // 指示文案按行区宽 ellipsize（N-7——极窄窗 … 收口不越界）
        if (aboveRows > 0 && hasAbove) {
          buffer.writeText(y, col0, ellipsize(moreHint('↑', start), rowsWidth), this.indicatorStyle);
        }
        if (belowRows > 0 && hasBelow && y + aboveRows + listRows < rowsBottom) {
          buffer.writeText(
            y + aboveRows + listRows,
            col0,
            ellipsize(moreHint('↓', remainingBelow), rowsWidth),
            this.indicatorStyle,
          );
        }
      }
    }
    y = rowsBottom;

    // 侧栏（R171）：堆叠回退——行下间隙 1 + 侧高；并排——内容区右侧全高
    if (sideRows > 0) {
      y += sideGapRows;
      this.stackedSideRenderer()?.render(buffer, { row: y, col: col0, width, height: sideRows });
      y += sideRows;
    }
    if (f.sideBySide !== null && this.sideContent !== undefined) {
      const sideX = col0 + width - f.sideBySide.sideWidth;
      // 侧栏落终端底色（先清再画——间隙列一并清）
      for (let r = top; r < top + contentHeight; r++) {
        for (let c = Math.max(col0, sideX - SIDE_CONTENT_GAP); c < col0 + width; c++) buffer.setCell(r, c, ' ');
      }
      this.sideContent.render(buffer, { row: top, col: sideX, width: f.sideBySide.sideWidth, height: contentHeight });
    }

    // 页脚两位：note（dim 折行）→ hint（两段着色 + 整段让位）；宽屏并排态侧栏占 [top, top+contentHeight)，
    // 页脚起行取 max(y, top + contentHeight) 落于内容区之下，不覆写侧栏中段（对偶 codex footer_area）；
    // 上界以 top + contentHeight + footerRows 限界（甲 F4：极矮视口让出页脚时零绘制，不写穿底部 panel inset）
    const footerLimit = top + contentHeight + footerRows;
    let noteRow = f.sideBySide !== null && this.sideContent !== undefined ? Math.max(y, top + contentHeight) : y;
    let footerDrawn = 0;
    for (const line of f.noteLines) {
      if (footerDrawn >= footerRows || noteRow >= footerLimit) break;
      buffer.writeText(noteRow, col0, line, DIM_TEXT);
      noteRow += 1;
      footerDrawn += 1;
    }
    if (f.hintHeight > 0 && footerDrawn < footerRows && noteRow < footerLimit) {
      renderHintSpans(buffer, noteRow, col0, this.activeFooterHint(), width, this.hintEnv, this.platform);
    }
  }

  /** 行内段落格：选中行 = 主段 / 键名段取选中样式、次级段取次级选中样式；节头行 secondary + bold；禁用行 dim；键名段键帽样式；次级段 dim */
  private writeSpans(
    buffer: CellBuffer,
    row: number,
    col: number,
    spans: readonly TextSpan[],
    selected: boolean,
    dim: boolean,
    sectionHeader: boolean,
  ): void {
    let x = col;
    for (const span of spans) {
      x = buffer.writeText(row, x, span.text, this.spanStyle(span.kind, selected, dim, sectionHeader));
    }
  }

  /**
   * 段样式归档（对偶 `apply_row_state_style`）：选中行——主段与键名段取选中主样式
   * （键帽 bold 在选中行上保住、不 dim）、次级段取次级选中样式（同底不 bold）；未选中
   * ——节头行 secondary + bold、禁用行整行 dim（键名段同 dim——codex `is_disabled`
   * 分支整行 dim）、键名段键帽样式（R84 `bold + not dim`）、次级段 dim、主段缺省。
   */
  private spanStyle(
    kind: SpanKind,
    selected: boolean,
    dim: boolean,
    sectionHeader: boolean,
  ): Readonly<CellStyle> | undefined {
    if (selected) return kind === 'secondary' ? this.activeSecondaryStyle : this.activeStyle;
    if (sectionHeader) return { fg: this.theme.secondary, bold: true };
    if (dim) return DIM_TEXT;
    if (kind === 'key-hint') return keyHintStyle(this.hintEnv);
    if (kind === 'secondary') return DIM_TEXT;
    return undefined;
  }
}

/**
 * 单行截断（超宽整字截断加 `…`——段样式保序：对偶
 * `truncate_line_with_ellipsis_if_overflow`）。放不下的段：余宽 ≥ 2 → 截 head + `…`；
 * 余宽 1 → 仅 `…`；余宽 0（前段恰填满）→ 回退前段 1 列给 `…`（极窄窗 `›…` 形——
 * 省略号恒在场不静默丢段尾）。
 */
function clipSpans(spans: readonly TextSpan[], width: number): TextSpan[] {
  const total = spans.reduce((sum, span) => sum + stringWidth(span.text), 0);
  if (total <= width) return [...spans];
  const out: TextSpan[] = [];
  let remaining = width;
  for (const span of spans) {
    const spanWidth = stringWidth(span.text);
    if (spanWidth <= remaining) {
      out.push(span);
      remaining -= spanWidth;
      continue;
    }
    if (remaining >= 2) {
      const head = truncateToWidth(span.text, remaining - 1);
      if (head !== '') out.push({ text: head, kind: span.kind });
    } else if (remaining === 0 && out.length > 0) {
      const last = out.pop()!;
      const cut = truncateToWidth(last.text, stringWidth(last.text) - 1);
      if (cut !== '') out.push({ text: cut, kind: last.kind });
    }
    out.push({ text: '…', kind: span.kind });
    break;
  }
  return out;
}

/** 标题头（bold 标题 + dim 副标题，按宽折行——对偶 codex `Paragraph::new(title.bold()).wrap`） */
class TitleHeader implements Renderable {
  constructor(
    private readonly title: string | undefined,
    private readonly subtitle: string | undefined,
    private readonly theme: ResolvedTheme,
  ) {}

  measure(width: number): number {
    return this.lines(width).length;
  }

  render(buffer: CellBuffer, region: Region): void {
    const lines = this.lines(region.width);
    for (let i = 0; i < lines.length && i < region.height; i++) {
      buffer.writeText(region.row + i, region.col, lines[i]!.text, lines[i]!.style);
    }
  }

  private lines(width: number): { text: string; style: Readonly<CellStyle> }[] {
    const out: { text: string; style: Readonly<CellStyle> }[] = [];
    if (this.title !== undefined) {
      const titleStyle = this.theme.accent !== undefined ? { fg: this.theme.accent, bold: true } : BOLD;
      for (const line of wrapText(this.title, Math.max(1, width), { hangingIndent: false }))
        out.push({ text: line, style: titleStyle });
    }
    if (this.subtitle !== undefined) {
      for (const line of wrapText(this.subtitle, Math.max(1, width), { hangingIndent: false }))
        out.push({ text: line, style: DIM_TEXT });
    }
    return out;
  }
}
