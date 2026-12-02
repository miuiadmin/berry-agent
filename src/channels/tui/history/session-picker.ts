/**
 * /sessions 会话切换副屏件（07 §4.1 R7 批 10k——选定走 registry.focus()
 * 既有权威路〔通道核闭包注入 onSelect〕；本件只呈现清单与光标选择）。
 *
 * - **五段纵向布局**（2026-12-02 TUI 对标 Codex 批 R34——07 §4.1 L220 批注；
 *   codex tui/src/resume_picker/layout.rs:23-45 PickerAreas）：①标题行（粗体
 *   动作题——`title` 选项随入口语境，缺省「切换会话」；截断披露以 dim 尾段随行）
 *   ②工具栏行（Filter / Status / Sort 三控件——onReload 注入在场齐现）③独立
 *   搜索行（裸字符即搜索——承 R10）④列表（最少 6 行）⑤页脚分隔线 + 两行键位；
 *   固定 chrome 7 行（标题 1 + 工具栏 1 + 搜索 1 + 页脚 4〔分隔线 + 两行键位
 *   + 末空行——codex footer Length(4) 同形〕），装饰空行 0–3 随高度让位
 *   （高度 − 7 − 6 夹 0..3——codex gaps 同式）；预览区 / 分页占位行让位律保留
 *   （让位序：装饰空行 → 预览区 → 占位行 → 清单行保底 6）。承载面维持 1049 副屏。
 * - **工具栏**（R34）：Tab / BackTab 在在场控件间环焦、←/→ 改值后整表重载
 *   （onReload——codex resume_picker.rs:2397-2431 start_initial_load 同构）；
 *   Status 控件在 onReload 缺席时回落 onSwitchView 既有路；Filter / Sort 仅
 *   onReload 在场才现（不虚报）；三档降宽：全称 → 紧凑 → 仅聚焦控件。
 * - **always-searchable**（R10——07 §4.1 L237 翻档注；codex resume_picker.rs
 *   :1665-1667「always searchable」）：裸字符先归 query（key/text 双轨 + ime 提交
 *   + paste）、独立搜索行（空查询占位「输入以搜索」/ 有查询「搜索: 词」）、query
 *   变更光标归 0；动作键迁 ctrl 系——ctrl+e 展开 / ctrl+t 开史 / ctrl+a 归档 /
 *   ctrl+x 删除（删除键席位：codex 无此键，取 ctrl+x 避开 ctrl+d 退出位）；退出
 *   仅走空查询 esc 与 ctrl+c（R183 勘正——裸 `q` 退出键退役，列表态 `q` 归搜索
 *   输入；确认视图内 `q` 取消保留）；backspace 字素删尾（空 query 无动作）。
 *   text 轨不对单次按键 trim（只把换行 / 制表折叠成空格——逐字输入多词搜索
 *   可达），粘贴事件才折叠多空白并 trim。
 * - **工具栏四控件**（R34 三控件 + R185 来源过滤独立位）：Filter 严格三态
 *   Cwd / Repo / All 缺省 Cwd（Repo 仅同 git 仓库多 linked worktree 时出现——
 *   `repoFilterAvailable` 注入；←／→ 环行、Repo 不可用跳过——codex
 *   resume_picker.rs:255-271 SessionFilterMode::change 同构）/ Status / Sort /
 *   来源（人面 / 全部来源——不并入 Filter 值域，对位 codex
 *   `--include-non-interactive` 旗标）；四者改值即整表重载（onReload），重载
 *   失败全量回滚（M7），异步回包按代际核验（M8——乱序丢弃不串页）。控件初值与
 *   首拉查询同源（UI_SESSION_LIST_DEFAULT_QUERY / initialQuery 注入）。
 * - **光标行选择**（与回看器滚动模型分立的选择模型）：↑/↓ 移动光标
 *   （PgUp/PgDn 翻选、Home/End 到首尾），Enter 选定 → 先收副屏再 onSelect
 *   （切焦异步 repaint 与收屏两序皆收敛——挂起闸/复起全帧重画各担一形）。
 * - **行呈现**：光标标记 › + 活跃位 ●（进程内 driver 在场）+ 标题（缺席
 *   如实「（无题）」）+ 右侧来源标（R36——委派来源 / trigger 无头会话「子代理」
 *   dim）/ 工作区短名（挖掘 35 轮 B9）/ 相对时（挖掘 35 轮 B10）/ 会话短 id；
 *   超宽整字截断（左段适配剩余宽——CJK 双宽不产半字）。
 * - **滚动**：光标驱动的窗口滚动（光标恒可见——offset 跟随夹取），非
 *   ScrollView 的自由滚动（选择模型下两者合一更直）。
 * - **删除键与确认位**（05 §2.5 会话删除编排定形注①）：onDelete 注入在场
 *   时 ctrl+x 进确认视图——破坏性动作必有确认；enter 确认 / esc·q 取消；
 *   回执 busy/missing 留确认视图呈就地状态行；deleted 就地滤行回清单；注入
 *   缺席键无效零行为变。R11 `/delete` 薄壳预置位：confirmTargetId 在场、在
 *   清单内且 onDelete 在场时开屏即确认视图锚该会话。
 * - **归档与视图切换**（53 轮件 B——05 §9 archived_at 专列兑现）：ctrl+a 当前
 *   视图向位翻（active 归档 / archived 恢复）免确认就地滤行 + totalCount −1 +
 *   cursor clamp；Status 控件 ←/→ 两视图互切（行集整页替换 + total + cursor
 *   归零）；归档视图 enter=恢复（不切焦不收屏；onArchive 缺席回落切焦）；
 *   归档视图开史不效（M1 裁——reopen 只携带活跃快照）。
 * - **尾段预览**（挖掘 35 轮 B5）：onPreview 注入在场时 ctrl+e 展开键（toggle
 *   ——按键才拉非自动加载）；展开态清单下方预览区（空行分隔 + 尾段 6 条帽）；
 *   光标行联动懒加载（会话内 Map 缓存）；诚实占位三态；异步回执经
 *   requestRepaint 请帧。
 * - **视口溢出指示与位置读数**（39 池 P4 件）：视口 ≥3 行且清单溢出时上/下 dim
 *   边行「↑/↓ N 更多」；页脚分隔线右缘 dim 位置读数 `(cursor+1)/n`（picker 是
 *   光标窗口非 ScrollView——离散行序直读免 percent 算术；行源 visibleSessions
 *   单源；空清单 / 搜索零命中态读数不现；行宽窄于地板 24 读数退场）。
 * - **页脚键位两行三档**（R34——codex resume_picker.rs:2997-3018 FooterHintLabelMode
 *   Wide / Compact / KeyOnly）：行 1 = enter 动作 / ctrl+a 归档 / esc / ctrl+c /
 *   tab 工具栏 / ←/→ 改值；行 2 = ctrl+x 删除 / ctrl+t 开史 / ctrl+e 预览 / ↑↓
 *   移动；按优先级逐段丢弃（enter / esc 恒保——priority 0 / 1；tab / ←→ 最低）。
 * - **退出键面**：空查询 esc 退出 / Ctrl+C 退出选择器回原会话（R26 选择器族——
 *   07 §4.1 L283 翻档注：不打断在飞 run、恒退出〔搜索态 / 确认视图不逐层退〕
 *   ——codex resume_picker.rs:1669-1676）、Ctrl+D 退出进程。
 */
import {
  splitGraphemes,
  stringWidth,
  type CellBuffer,
  type CellStyle,
  type InputEvent,
  type Region,
} from '../../engine/index.js';
import { basename } from 'node:path';
import { fitLine, fitRowSegments } from '../row-segments.js';
import { shortIdOf } from '../backend/transcript.js';
import type { OverlayContent } from '../overlay/overlay.js';
import {
  UI_SESSION_LIST_DEFAULT_QUERY,
  type UiSessionArchiveResult,
  type UiSessionDeleteResult,
  type UiSessionListQuery,
  type UiSessionListView,
  type UiSessionOriginScope,
  type UiSessionPreviewLine,
  type UiSessionScope,
  type UiSessionSort,
  type UiSessionSummary,
} from '../../../contracts/index.js';
import { hintLine } from '../keys/hint.js';
import { foldErrorText } from '../../service.js';
import { DIM_STYLE } from '../../engine/index.js';
import {
  CURSOR_MARK,
  activeRowStyleOf,
  activeSecondaryStyleOf,
  fitIndicatorViewport,
  moreHint,
  paintSelectionRow,
  stepCursorWrap,
} from '../panels/panel-chrome.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import { loadingGlyph, loadingNextFrameDelay } from '../status/loading-glyph.js';

/** 切换器装配选项 */
export interface SessionPickerOptions {
  /** 会话清单（装配序——最新在前；空表如实呈现「无会话」行） */
  readonly sessions: readonly UiSessionSummary[];
  /** 会话全量总数（B2 截断披露——超清单长时标题行 dim 尾段注记「N/M 会话」；
   *  缺席或 ≤ 清单长 = 全量已呈现，不注记） */
  readonly totalCount?: number;
  /** 选定回调（通道核闭包——registry.focus() 既有权威路） */
  readonly onSelect: (sessionId: string) => void;
  readonly onExit: () => void;
  /**
   * 打断柄——R26 选择器族 ctrl+c 改退出选择器（2026-12-02 TUI 对标 Codex 批，
   * 07 §4.1 L283 翻档注）后本键面不再消费（保留供装配面零改接线；待后续批
   * 统一摘除死注入位）。打断仍归主屏 ctrl+c。
   */
  readonly onInterrupt?: () => void;
  readonly onQuit?: () => void;
  /**
   * 删除回调（05 §2.5 定形注①——注入在场 ctrl+x 键有效〔进确认视图〕，缺席
   * 键无效零行为变）。真身 = 通道核 wrapper（回执三态路由 notify 归核——
   * 面板另呈就地状态行：busy/missing/异常留确认视图，用户可取消重试）。
   */
  readonly onDelete?: (sessionId: string) => Promise<UiSessionDeleteResult>;
  /**
   * 删除确认预置目标位（2026-12-02 TUI 对标 Codex 批 R11 批注——`/delete`
   * 薄壳直达确认）：在场、在清单内且 onDelete 在场时开屏即确认视图锚该会话
   * （复用 ctrl+x 键同一确认视图）；缺席 = 清单态现行行为零变。自守卫：目标
   * 不在清单 / onDelete 缺席回落清单态（不虚报确认视图）。
   */
  readonly confirmTargetId?: string;
  /**
   * 尾段预览懒加载闭包（挖掘 35 轮 B5——注入在场才有 ctrl+e 展开键行为，
   * 缺席键无效零行为变〔onDelete 同律〕）。异步回执归本面板缓存 +
   * requestRepaint 请帧（不经通道核路由）。
   */
  readonly onPreview?: (sessionId: string) => Promise<readonly UiSessionPreviewLine[]>;
  /**
   * 开史回调（挖掘 50 轮件 C——注入在场 ctrl+t 键有效〔光标行会话完整史两段
   * 开合〕，缺席键无效零行为变〔onDelete/onPreview 同律〕）。真身 = 通道核
   * 闭包（拉投影 → 开回看器 → 退出复原切换器含光标位）。
   */
  readonly onOpenHistory?: (sessionId: string, cursorAt: number) => void;
  /**
   * 光标复原位（挖掘 50 轮件 C——backend 重开切换器时传入开史前光标位；
   * 缺省 0；构造位显式夹取〔render 路 clampOffset 只夹 offset 从不写 cursor——
   * 界内恒定靠变更位自守，超界直赋即破不变量〕）。
   */
  readonly initialCursor?: number;
  /**
   * 续页拉闭包（挖掘 51 轮件 A——注入在场才有分页行为，缺席 = 静态窗零分页
   * 〔onDelete 同律〕；只接续页 cursor 恒有值）。异步回执归本面板 append +
   * requestRepaint 请帧（不经通道核路由——onPreview 同族）。
   */
  readonly onLoadMore?: (cursor: string) => Promise<{
    rows: readonly UiSessionSummary[];
    nextCursor: string | null;
  }>;
  /**
   * 首拉续页位（挖掘 51 轮件 A——首拉 nextCursor 直达：null = 已是最早页零
   * 占位；更名注：initialCursor 已名光标复原位故此参定名 moreCursor 防撞）。
   */
  readonly moreCursor?: string | null;
  /**
   * 归档回调（53 轮件 B——注入在场 ctrl+a 键有效〔免确认就地滤行〕，缺席键
   * 无效零行为变〔onDelete 同律〕）。回执三态路由归通道核 wrapper（missing
   * → warn）；成功位行离当前视图——面板就地滤行 + cursor clamp + total
   * −1 调账。归档视图 enter 同柄（恢复向——onArchive 在场时替代切焦）。
   */
  readonly onArchive?: (sessionId: string, archive: boolean) => Promise<UiSessionArchiveResult>;
  /**
   * 视图切换闭包（53 轮件 B——Status 控件在 onReload 缺席时的回落路：注入在场
   * 才有 Status 控件，缺席键无效零行为变）。回执行集整页替换 + 视图域 total +
   * nextCursor（token 单形经核包装）归本面板。
   */
  readonly onSwitchView?: (view: UiSessionListView) => Promise<{
    rows: readonly UiSessionSummary[];
    nextCursor: string | null;
    total: number;
  }>;
  /**
   * 整表重载闭包（R34 工具栏——注入在场 Filter / Status / Sort / 来源四控件齐现且
   * ←/→ 改值即整表重载〔光标归零、query 保留〕；缺席 = 无 Filter·Sort·来源控件、
   * Status 回落 onSwitchView——不虚报）。回执失败全量回滚控件值（M7）。
   */
  readonly onReload?: (query: UiSessionListQuery) => Promise<{
    rows: readonly UiSessionSummary[];
    nextCursor: string | null;
    total: number;
  }>;
  /**
   * Repo 档可用性（R185——同 git 仓库多 linked worktree 时 true：Filter 控件渲染
   * 「仓库」值、←／→ 环行经过 Repo；缺省 false = 非 git 目录或单工作树仓——Repo
   * 档跳过不画）。装配自首拉回执透传。
   */
  readonly repoFilterAvailable?: boolean;
  /**
   * 控件初值（R185——与首拉实际查询对齐：/delete 薄壳以不过滤首拉锚聚焦会话时
   * 传 scope 'all' + originScope 'all'，取消确认回清单后工具栏如实显示）；缺省取
   * UI_SESSION_LIST_DEFAULT_QUERY（cwd / interactive）。
   */
  readonly initialQuery?: Pick<UiSessionListQuery, 'scope' | 'originScope'>;
  /**
   * 标题行动作题（R34——随入口语境：缺省「切换会话」；/resume 续接同题）。
   * 粗体呈现；截断披露 dim 尾段随行。
   */
  readonly title?: string;
  /**
   * 异步请帧（删除回执落位后重画——面板不自驱重画；装配接 altHost
   * requestRepaint）。同步键路（视图切换/取消）由引擎事件后重画承载。
   */
  readonly requestRepaint?: () => void;
  /**
   * 主题（R-9——在选行 accent bold 注入位）：测试装配缺省 DEFAULT_THEME；
   * 主会话装配位已接线（tui-backend theme: this.theme）。
   */
  readonly theme?: ResolvedTheme;
  /**
   * 相对时基准（挖掘 35 轮 B10——构造期定格单源：呈现位确定性，重开屏
   * 才换新基准；测试注入固定钟；缺省 Date.now()）。
   */
  readonly nowMs?: number;
  /**
   * 加载位注入钟（R21——加载转轮 elapsed 基准：续页拉 / 预览拉起点起算；
   * 测试注入固定钟步进；缺省 Date.now）。与 nowMs（相对时基准，构造期定格）
   * 分职：本位是活钟（每帧现拉）。
   */
  readonly now?: () => number;
  /**
   * 动效门（R21——settings.json animations 键装配位注入；缺省 true；false =
   * 加载位静态 `◌`、零帧调度）。
   */
  readonly animationsEnabled?: boolean;
  /**
   * 加载位帧请求柄（R21——渲染期请求下一帧〔帧界对齐 100ms〕；装配接
   * backend scheduleAltFrame → altHost requestRepaint；缺席 = 静态首帧零动画
   * 〔测试缺省形〕）。与 requestRepaint 同「面板不自驱重画」纪律：本件零
   * 定时器，只请求宿主调度。
   */
  readonly scheduleFrame?: (delayMs: number) => void;
}

/** 提示行样式（dim——注⑩：engine DIM_STYLE 单源） */
const HINT_STYLE: Readonly<CellStyle> = DIM_STYLE;
/** 活跃位标记（进程内 driver 在场） */
const ACTIVE_MARK = '●';
/** 来源标（R36——委派来源 / trigger 无头会话行右段 dim 标；后随空格与短名分段） */
const SUBAGENT_TAG = '子代理 ';
/** 滚轮单步行数（ScrollView WHEEL_LINES 同值——vim mousescroll ver 缺省档三行；mu-2 件族面） */
const WHEEL_LINES = 3;
/** 删除确认视图警示记号 */
const WARN_MARK = '⚠';
/** 尾段预览条数帽（挖掘 35 轮 B5——不足帽如实 N 条） */
const PREVIEW_CAP = 6;
/** 近底预取阈值（挖掘 51 轮件 A——视口距底 ≤N 行触发续页拉；codex LOAD_NEAR_THRESHOLD 同值，改裁为视口距底形〔更早预取〕） */
const LOAD_NEAR_THRESHOLD = 5;
/**
 * 底行读数让位地板（39 池 P4 件——panel-chrome renderViewerHintBar 的
 * SCROLL_PERCENT_FLOOR_WIDTH 同值同律：行宽低于此值读数让位、键面提示独占
 * 〔提示行是不可省铬〕；各持本地常量因两读数语域分立〔离散行序 vs 连续
 * 百分比〕，值同律非同源）。
 */
const READOUT_FLOOR_WIDTH = 24;
/** 固定 chrome 行数（R34——codex layout.rs fixed_chrome_rows = 7：标题 + 工具栏 + 搜索 + 页脚 4） */
const FIXED_CHROME_ROWS = 7;
/** 列表最少行数（R34——codex MIN_LIST_ROWS = 6；装饰空行与预览 / 占位在其外让位） */
const MIN_LIST_ROWS = 6;
/** 装饰空行上限（R34——codex gaps 夹 0..3） */
const MAX_GAP_ROWS = 3;
/** 页脚键位 Wide 档起用断点（codex FOOTER_COMPACT_BREAKPOINT = 120——窄于此直接 Compact 起试） */
const FOOTER_COMPACT_BREAKPOINT = 120;

/** 预览缓存态（呈现即缓存——三占位态与成功态同账） */
type PreviewState =
  | { readonly status: 'loading'; readonly since: number }
  | { readonly status: 'ok'; readonly lines: readonly UiSessionPreviewLine[] }
  | { readonly status: 'empty' }
  | { readonly status: 'error'; readonly message: string };

/** 工具栏控件（R34——codex ToolbarControl Filter / Status / Sort + R185 来源过滤独立位） */
type ToolbarControl = 'filter' | 'status' | 'sort' | 'origin';

/** 页脚键位提示段（R34——codex PickerFooterHint：键 / 全称 / 紧凑 / 优先级） */
interface FooterHint {
  readonly key: string;
  readonly wide: string;
  readonly compact: string;
  readonly priority: number;
}

/** 页脚键位标签档（R34——codex FooterHintLabelMode） */
type FooterLabelMode = 'wide' | 'compact' | 'key-only';

/**
 * Filter 三态环行（R185——codex resume_picker.rs:255-271 SessionFilterMode::change
 * 同构）：Cwd →(→) Repo →(→) All →(→) Cwd、← 反向；Repo 不可用时 Cwd ↔ All
 * （两向皆直通 All / Cwd）。
 */
export function stepFilterScope(current: UiSessionScope, direction: 1 | -1, repoAvailable: boolean): UiSessionScope {
  const forward = direction === 1;
  switch (current) {
    case 'cwd':
      return forward && repoAvailable ? 'repo' : 'all';
    case 'repo':
      return forward ? 'all' : 'cwd';
    case 'all':
      return !forward && repoAvailable ? 'repo' : 'cwd';
  }
}

/** key 事件窄化 */
function asKey(event: InputEvent): (InputEvent & { kind: 'key' }) | null {
  return event.kind === 'key' ? (event as InputEvent & { kind: 'key' }) : null;
}

/** 无修饰命名键判 */
function isPlainKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/** ctrl+单字符键判（无 alt / shift / meta） */
function isCtrlKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/** 活动时间呈现（MM-DD HH:mm——≥7d 回退档；本地时区显示档） */
function formatStamp(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 相对时分档表（挖掘 35 轮 B10——升档序；unit = 计数单位，ceiling = 升档上界） */
const RELATIVE_TIERS: ReadonlyArray<{ unit: number; ceiling: number; label: string }> = [
  { unit: 1_000, ceiling: 60_000, label: '秒前' },
  { unit: 60_000, ceiling: 3_600_000, label: '分钟前' },
  { unit: 3_600_000, ceiling: 86_400_000, label: '小时前' },
  { unit: 86_400_000, ceiling: 7 * 86_400_000, label: '天前' },
];

/**
 * 活动时间相对时分档（挖掘 35 轮 B10——最新在前清单的直读性对齐）：
 * <60s「N 秒前」/<60m「N 分钟前」/<24h「N 小时前」/<7d「N 天前」/≥7d 回退
 * 绝对 MM-DD HH:mm（远程旧会话保日期信息量——codex 恒 Nd ago 的信息倒挂
 * 勘正）。基准 now 构造期定格单源传入（呈现位确定性——测试注入固定钟）。
 */
export function formatRelativeStamp(ms: number, nowMs: number): string {
  const diff = nowMs - ms;
  for (const tier of RELATIVE_TIERS) {
    if (diff < tier.ceiling) return `${Math.floor(diff / tier.unit)} ${tier.label}`;
  }
  return formatStamp(ms);
}

/**
 * 会话行匹配判据（挖掘 43 轮件 C——三字段小写包含，双侧 lowercase）：标题
 * （占位词「（无题）」按词面可搜——所见即可搜）/ 工作区短名（**只搜末端
 * 目录名不搜全路径**——短清单场景 basename 足够，全路径长串误匹配泛滥）/
 * 短 id。query 调用侧已 trim+lowercase（空规整 = 全匹配形在调用侧短路）。
 */
function matchesQuery(session: UiSessionSummary, query: string): boolean {
  const title = session.title !== undefined && session.title !== '' ? session.title : '（无题）';
  const ws = session.workspaceRoot !== undefined && session.workspaceRoot !== '' ? basename(session.workspaceRoot) : '';
  return `${title}\n${ws}\n${shortIdOf(session.id)}`.toLowerCase().includes(query);
}

/** 五段纵向行预算（R34——render 单源：各段起行随高度 / 让位律现算） */
interface LayoutAreas {
  /** 标题行 */
  readonly titleRow: number;
  /** 工具栏行 */
  readonly toolbarRow: number;
  /** 搜索行 */
  readonly searchRow: number;
  /** 列表起行 */
  readonly listRow: number;
  /** 列表行数（含溢出边行） */
  readonly listRows: number;
  /** 分页占位行数（0 / 1） */
  readonly placeholderRows: number;
  /** 预览区行数（0 或 1 + 内容行——含空行分隔） */
  readonly previewRows: number;
  /** 页脚分隔线行 */
  readonly separatorRow: number;
  /** 页脚键位行数（正常 2；极矮终端让位为 1 / 0） */
  readonly hintRows: number;
}

/** 工具栏值标签表（R34 / R185——Filter 严格三态〔Repo 值按可用性条件渲染〕/ Status / Sort / 来源） */
const FILTER_VALUES: ReadonlyArray<{ value: UiSessionScope; label: string }> = [
  { value: 'cwd', label: '当前目录' },
  { value: 'repo', label: '仓库' },
  { value: 'all', label: '全部' },
];
const STATUS_VALUES: ReadonlyArray<{ value: UiSessionListView; label: string }> = [
  { value: 'active', label: '活跃' },
  { value: 'archived', label: '已归档' },
];
const SORT_VALUES: ReadonlyArray<{ value: UiSessionSort; label: string }> = [
  { value: 'updated', label: '最近活动' },
  { value: 'created', label: '创建时间' },
];
/** 来源过滤独立位值域（R185——人面 / 全部来源；对位 codex --include-non-interactive） */
const ORIGIN_VALUES: ReadonlyArray<{ value: UiSessionOriginScope; label: string }> = [
  { value: 'interactive', label: '人面' },
  { value: 'all', label: '全部来源' },
];
/** 输入文本入 query 前的换行 / 制表折叠（text / ime 轨——不 trim 逐字空格，M1） */
function foldInputWhitespace(text: string): string {
  return text.replace(/[\r\n\t]+/g, ' ');
}
/** 粘贴文本规整（paste 轨——换行 / 制表 / 多空白折叠单空格 + 两端 trim，codex split_whitespace 锚） */
function normalizePastedQuery(text: string): string {
  return text
    .replace(/[\r\n\t]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
}

/**
 * 会话切换器内容件（OverlayContent——副屏 root 直收全屏 region；自持
 * 光标与视口窗口，非 ScrollView〔选择模型与滚动合一〕）。
 */
export class SessionPicker implements OverlayContent {
  /** 会话清单（删除成功就地滤行——快照档清单的确定性行移除，故持可变副本） */
  private readonly sessions: UiSessionSummary[];
  /** 会话全量总数（B2 截断披露注记源——删除成功就地滤行联动递减，故持可变副本〔2026-10-07 勘正〕） */
  private totalCount: number | undefined;
  private readonly onSelect: (sessionId: string) => void;
  private readonly onExit: () => void;
  private readonly onQuit: (() => void) | undefined;
  private readonly onDelete: ((sessionId: string) => Promise<UiSessionDeleteResult>) | undefined;
  private readonly onPreview: ((sessionId: string) => Promise<readonly UiSessionPreviewLine[]>) | undefined;
  private readonly onOpenHistory: ((sessionId: string, cursorAt: number) => void) | undefined;
  private readonly requestRepaint: (() => void) | undefined;
  /** 当前视图（list 清单 / confirm 删除确认——视图切换形同 rewind-picker） */
  private view: 'list' | 'confirm' = 'list';
  /** 确认视图目标行（进视图时光标行快照） */
  private confirmTarget: UiSessionSummary | undefined;
  /** 确认视图就地状态行（busy/missing/异常——undefined = 无状态行） */
  private confirmStatus: string | undefined;
  /** 删除在飞守卫（回执落位前 enter 不双发——防双击） */
  private deleteInFlight = false;
  /** 光标行（清单下标；空表恒 0） */
  private cursor = 0;
  /** 视口首行（光标驱动夹取） */
  private offset = 0;
  /** 视口高实测（render 回写——翻选的页幅依据） */
  private viewportHeight = 1;
  /** 退出闭锁（选定与取消两路共闭——竞发防御位） */
  private exited = false;
  /**
   * 在选行整行主段样式（panel-chrome activeRowStyleOf 单源——R29/spec-14 翻档：
   * selectionBg 在场 = bg 填充 + fg 可读色 + bold；缺席回退 inverse + bold）。
   */
  private readonly activeRowStyle: Readonly<CellStyle>;
  /** 在选行右段辅助段样式（activeSecondaryStyleOf 单源——同底、去 dim、不 bold） */
  private readonly activeSecondaryStyle: Readonly<CellStyle>;
  /** 加载位转轮字形样式（R21——accent；主题单源） */
  private readonly loadingGlyphStyle: Readonly<CellStyle>;
  /** 加载位注入钟（R21——转轮 elapsed 活钟；缺省 Date.now） */
  private readonly clock: () => number;
  /** 动效门（R21——false = 加载位静态 `◌` 零帧调度） */
  private readonly animationsEnabled: boolean;
  /** 加载位帧请求柄（R21——缺席 = 静态首帧零动画） */
  private readonly scheduleFrame: ((delayMs: number) => void) | undefined;
  /** 续页拉起点（R21——转轮 elapsed 基准；null = 不在飞） */
  private loadingMoreSinceMs: number | null = null;
  /** 相对时基准（构造期定格——挖掘 35 轮 B10） */
  private readonly nowMs: number;
  /** 预览区展开态（挖掘 35 轮 B5——ctrl+e toggle；展开才拉才画） */
  private previewOpen = false;
  /** 预览缓存（会话 id → 呈现态——光标回访免重复拉；迟到回执落缓存无害） */
  private readonly previewCache = new Map<string, PreviewState>();
  /**
   * 搜索词（R10 always-searchable——空串 = 未过滤；裸字符即归 query）。渲染 /
   * 导航 / 选定 / 删除目标 / 预览五面全经 visibleSessions 单源换源，不裂第二账
   */
  private query = '';
  /** 续页拉闭包（挖掘 51 轮件 A——缺席 = 静态窗零分页零占位） */
  private readonly onLoadMore:
    ((cursor: string) => Promise<{ rows: readonly UiSessionSummary[]; nextCursor: string | null }>) | undefined;
  /** 续页位（null = 已到最早；onLoadMore 缺席时恒 null——双保险单源） */
  private moreCursor: string | null = null;
  /** 续页拉单飞锁（在飞回执落位前不重发——ensurePreviewOfCursor 同族） */
  private loadingMore = false;
  /** 在飞续页拉的身份令牌（M8——回包只清自己这一发在飞位：陈代际回包被丢弃时不得误清后发在飞） */
  private loadingMoreToken: object | null = null;
  /** 曾发起续页拉（null 终态「已到最早」占位的在场判据——初值 null 零占位不虚报） */
  private loadAttempted = false;
  /**
   * 清单代际（M8——replaceRows / onReload / switchView 递增）：异步回包落位前先核代际，
   * 被更新的整表请求取代的陈回包（续页拉晚于重载 / 视图切换回包等乱序形）丢弃不串页。
   */
  private listEpoch = 0;
  /** 归档回调存柄（53 轮件 B——缺席 ctrl+a 键无效 + 归档视图 enter 回落切焦） */
  private readonly onArchive: ((sessionId: string, archive: boolean) => Promise<UiSessionArchiveResult>) | undefined;
  /** 视图切换闭包存柄（53 轮件 B——Status 控件在 onReload 缺席时的回落路） */
  private readonly onSwitchView:
    | ((view: UiSessionListView) => Promise<{
        rows: readonly UiSessionSummary[];
        nextCursor: string | null;
        total: number;
      }>)
    | undefined;
  /** 整表重载闭包（R34——在场才有 Filter / Sort 控件；Status 改值亦走此路） */
  private readonly onReload:
    | ((query: UiSessionListQuery) => Promise<{
        rows: readonly UiSessionSummary[];
        nextCursor: string | null;
        total: number;
      }>)
    | undefined;
  /**
   * 数据视图（53 轮件 B——active 活跃 / archived 已归档；与 view 布局名
   * 〔list/confirm〕分立两账：布局说「画哪个屏」，本位说「清单是哪个域」）。
   * 缺省 active——装配首开恒活跃视图。R34 起即工具栏 Status 控件值。
   */
  private sessionView: UiSessionListView = 'active';
  /** 归档/恢复单飞锁（回执落位前重复 ctrl+a / enter 恢复吞——deleteInFlight 同族） */
  private archiveInFlight = false;
  /** 工具栏聚焦控件（R34——恒有一个聚焦位且钳位在在场控件内；缺省 Filter；Tab / BackTab 环行） */
  private toolbarFocus: ToolbarControl = 'filter';
  /** Filter 控件值（R185——缺省 'cwd'，与首拉查询同源 UI_SESSION_LIST_DEFAULT_QUERY；可经 initialQuery 对齐首拉） */
  private filterScope: UiSessionScope;
  /** Sort 控件值（R34——缺省 'updated' 既有复合序） */
  private sortKey: UiSessionSort = 'updated';
  /** 来源过滤独立位值（R185——缺省 'interactive' 仅人面来源；'all' 放行无头会话并保留「子代理」标） */
  private originScope: UiSessionOriginScope;
  /** Repo 档可用性（R185——装配自首拉回执透传；false 时 Filter 控件不渲染「仓库」值且环行跳过） */
  private readonly repoFilterAvailable: boolean;
  /** 重载在飞锁（R34——回执落位前 ←/→ 改值吞，防乱序回执覆盖） */
  private reloading = false;
  /** 标题行动作题（R34） */
  private readonly title: string;
  /** 主题存柄（R34 标题 / 工具栏 accent 取色——构造期一次派生；缺席 = 缺省样式） */
  private readonly theme: ResolvedTheme | undefined;

  constructor(options: SessionPickerOptions) {
    this.sessions = [...options.sessions]; // 可变副本（就地滤行——不回写调用方数组）
    this.totalCount = options.totalCount;
    this.onSelect = options.onSelect;
    this.onExit = options.onExit;
    this.onQuit = options.onQuit;
    this.onDelete = options.onDelete;
    this.onPreview = options.onPreview;
    this.onOpenHistory = options.onOpenHistory;
    // 光标复原位（挖掘 50 轮件 C——构造位显式夹取：render 路 clampOffset 只夹
    // offset 从不写 cursor，界内恒定靠各变更位自守——超界直赋破不变量（enter/
    // ctrl+t 的 visible[cursor]!.id 直取即越界炸）；空表夹 0（home 同族））
    this.cursor = Math.min(Math.max(options.initialCursor ?? 0, 0), Math.max(this.sessions.length - 1, 0));
    // 分页接线（挖掘 51 轮件 A）：注入在场才持有续页位（缺席恒 null——双保险，
    // moreCursor 误传不点燃分页）
    this.onLoadMore = options.onLoadMore;
    this.moreCursor = options.onLoadMore !== undefined ? (options.moreCursor ?? null) : null;
    // 归档接线（53 轮件 B）：两闭包缺席零行为变（ctrl+a / Status / 归档视图 enter
    // 全部回落既有键面——onDelete 同律）
    this.onArchive = options.onArchive;
    this.onSwitchView = options.onSwitchView;
    this.onReload = options.onReload;
    this.requestRepaint = options.requestRepaint;
    // 控件初值与首拉查询对齐（R185——缺省 UI_SESSION_LIST_DEFAULT_QUERY 单源）
    this.filterScope = options.initialQuery?.scope ?? UI_SESSION_LIST_DEFAULT_QUERY.scope;
    this.originScope = options.initialQuery?.originScope ?? UI_SESSION_LIST_DEFAULT_QUERY.originScope;
    this.repoFilterAvailable = options.repoFilterAvailable === true;
    this.activeRowStyle = activeRowStyleOf(options.theme ?? DEFAULT_THEME);
    this.activeSecondaryStyle = activeSecondaryStyleOf(options.theme ?? DEFAULT_THEME);
    this.loadingGlyphStyle = Object.freeze({ fg: (options.theme ?? DEFAULT_THEME).accent });
    // 加载位转轮三注入（R21）：活钟 / 动效门 / 帧请求柄——缺省形 = 真钟 + 动效开
    // + 零调度（静态首帧：测试与未接线装配零自驱）
    this.clock = options.now ?? Date.now;
    this.animationsEnabled = options.animationsEnabled ?? true;
    this.scheduleFrame = options.scheduleFrame;
    this.nowMs = options.nowMs ?? Date.now();
    this.title = options.title ?? '切换会话';
    this.theme = options.theme;
    // 删除确认预置位（R11——/delete 薄壳）：目标在清单且 onDelete 在场才进确认
    // 视图（无回调的确认是死端——enter 无从删除）；光标落预置行（取消回清单
    // 后续浏览的位）。目标不在清单 / onDelete 缺席零动作 = 清单态现行行为
    if (options.confirmTargetId !== undefined && this.onDelete !== undefined) {
      const at = this.sessions.findIndex((s) => s.id === options.confirmTargetId);
      if (at >= 0) {
        this.cursor = at;
        this.confirmTarget = this.sessions[at];
        this.confirmStatus = undefined;
        this.deleteInFlight = false;
        this.view = 'confirm';
      }
    }
  }

  /** 量高：五段纵向（R34）——固定 chrome 7 + 清单全量（空表 / 零匹配 1 行占位）+ 占位 / 预览让位区；确认视图定高 */
  measure(width: number): number {
    void width;
    if (this.view === 'confirm') return 5;
    let height = FIXED_CHROME_ROWS + Math.max(1, this.visibleSessions().length);
    if (this.placeholderInUse()) height += 1;
    if (this.previewAreaInUse()) height += 1 + this.previewContentHeight();
    return height;
  }

  /**
   * 过滤表单源（挖掘 43 轮件 C——五消费位唯一行源）：query 空规整 = 全表；
   * 非空 = 三字段过滤。每调用现过滤（清单帽 100 × 三字段小写包含——键入开销
   * 可忽略，不持缓存副本防双账漂移）
   */
  private visibleSessions(): UiSessionSummary[] {
    const query = this.query.trim().toLowerCase();
    if (query === '') return this.sessions;
    return this.sessions.filter((session) => matchesQuery(session, query));
  }

  /** 搜索态判据（R10——query 非空即搜索态：esc 先清、q 归输入、hint 换清搜索段） */
  private searching(): boolean {
    return this.query !== '';
  }

  /** 占位行在场判据（挖掘 51 轮件 A——注入在场 + 三态任一：在飞/有续页/曾拉到终态；初值全否零占位不虚报） */
  private placeholderInUse(): boolean {
    return this.onLoadMore !== undefined && (this.loadingMore || this.moreCursor !== null || this.loadAttempted);
  }

  /**
   * 近底续页拉（挖掘 51 轮件 A——导航变更位后判：视口距底 ≤5 行〔codex
   * LOAD_NEAR_THRESHOLD 同值改裁为视口距底形——与光标位无关，全显窗恒
   * 触发即提前预取〕；非搜索态〔过滤表是窗内子集，全表分页与过滤正交〕+
   * 单飞锁 + 续页位非空 + 整表重载不在飞〔M8——重载期续页拉让位防跨查询串页〕）。
   * 回执 append 去重按 id 双保险（游标序防重为主、id 集为兜底）+ moreCursor 更新 +
   * requestRepaint 请帧；异常静默回占位（续页位不动可重试——面板无 notify 面，
   * 用户面错误折面走下次拉取）。代际守卫（M8）：回包先核发起时的 listEpoch——
   * 期间发生过整表替换（重载 / 视图切换）即丢弃并归位在飞位（令牌核对：只清
   * 自己这一发在飞，不误清后发）。
   * 挂点：moveCursor/home/end 尾（滚轮/↑↓/PgUp/PgDn 全经 moveCursor）。
   */
  private maybeLoadMore(): void {
    if (this.onLoadMore === undefined || this.moreCursor === null || this.loadingMore) return;
    if (this.searching()) return; // 搜索态不触发（过滤表是窗内子集）
    if (this.reloading) return; // 整表重载在飞——续页拉让位（M8）
    const visible = this.visibleSessions();
    if (visible.length === 0) return;
    if (visible.length - (this.offset + this.viewportHeight) > LOAD_NEAR_THRESHOLD) return;
    this.loadingMore = true;
    this.loadingMoreSinceMs = this.clock(); // 转轮起点（R21）
    const token = new Object();
    this.loadingMoreToken = token;
    const epoch = this.listEpoch;
    const cursor = this.moreCursor;
    const releaseInFlight = (): boolean => {
      // 令牌核对：仅当自己仍是当前在飞的那一发才清位（陈回包被丢弃时后发在飞不动）
      if (this.loadingMoreToken !== token) return false;
      this.loadingMore = false;
      this.loadingMoreSinceMs = null;
      this.loadingMoreToken = null;
      return true;
    };
    this.onLoadMore(cursor).then(
      (page) => {
        const released = releaseInFlight();
        if (epoch !== this.listEpoch) {
          // 陈代际回包——期间整表已被替换，续页行属旧查询：丢弃（修前 append 串页）
          if (released) this.requestRepaint?.();
          return;
        }
        this.loadAttempted = true;
        // append 去重按 id（双保险——游标序两页同序防重为主，构造/删除竞窗兜底）
        const known = new Set(this.sessions.map((s) => s.id));
        for (const row of page.rows) if (!known.has(row.id)) this.sessions.push(row);
        this.moreCursor = page.nextCursor;
        // 行集变长 maxOffset 变大——offset 恒仍在界（夹取幂等）；光标不动
        this.clampOffset();
        this.requestRepaint?.();
      },
      () => {
        const released = releaseInFlight();
        if (epoch !== this.listEpoch) {
          if (released) this.requestRepaint?.();
          return;
        }
        this.loadAttempted = true;
        // 续页位不动（可重试）——占位回「↓ 加载更早…」形
        this.requestRepaint?.();
      },
    );
  }

  /** 预览区在用判据（展开态 + 注入在场 + 非空过滤表——三键守卫单源〔挖掘 43 轮件 C：visible 换源〕） */
  private previewAreaInUse(): boolean {
    return this.previewOpen && this.onPreview !== undefined && this.visibleSessions().length > 0;
  }

  /** 预览内容行数（缓存态单源——占位三态 1 行 / 成功态 min(帽, N) 行〔空数组归 empty 形〕） */
  private previewContentHeight(): number {
    const state = this.previewStateOfCursor();
    if (state === undefined || state.status !== 'ok') return 1;
    return Math.min(PREVIEW_CAP, state.lines.length);
  }

  /** 光标行预览缓存态（缺席 undefined = 未拉——渲染归 loading 位占位；行源 = visible 单源） */
  private previewStateOfCursor(): PreviewState | undefined {
    const visible = this.visibleSessions();
    if (visible.length === 0) return undefined;
    return this.previewCache.get(visible[this.cursor]!.id);
  }

  /** 在场工具栏控件序（R34 / R185——Filter / Sort / 来源仅 onReload 在场；Status 在 onReload 或 onSwitchView 在场；序 = codex 环行序 + 来源居末） */
  private toolbarControls(): ToolbarControl[] {
    const controls: ToolbarControl[] = [];
    if (this.onReload !== undefined) controls.push('filter');
    if (this.onReload !== undefined || this.onSwitchView !== undefined) controls.push('status');
    if (this.onReload !== undefined) controls.push('sort');
    if (this.onReload !== undefined) controls.push('origin');
    return controls;
  }

  /**
   * 有效聚焦控件（M6——恒钳位在 toolbarControls() 内）：仅传 onSwitchView 的旧装配
   * 控件集只有 Status，而 toolbarFocus 缺省 'filter' 不在其中——渲染与改值若直读
   * 缺省位会画出假「过滤」控件 / 改值落到缺席控件。钳位规则：聚焦位在场即原样；
   * 不在场落到首控件（无控件时回落 'filter' 字面——控件集为空时无人消费该值）。
   */
  private effectiveToolbarFocus(): ToolbarControl {
    const controls = this.toolbarControls();
    return controls.includes(this.toolbarFocus) ? this.toolbarFocus : (controls[0] ?? 'filter');
  }

  /**
   * 五段纵向行预算（R34——codex layout.rs:23-45 同式 + berry 让位律）：非铬行
   * = 高度 − 7；列表保底 6 之外的富余先给占位行（与清单一体的分页尾行）、
   * 再给预览区（矮窗被截——既有「预览区先让」律）、余量给装饰空行（≤3），其余
   * 归列表。高度 ≤ 7（极矮终端，M5）：标题 / 列表 / 单行键面三件收缩——工具栏 /
   * 搜索行 / 分隔线 / 第二键位行让位，列表取余（高 7 走五段形时列表 0 行盲屏，
   * 故 ≤ 7 进紧凑分支保列表 ≥ 1 行）。
   */
  private layout(height: number): LayoutAreas {
    if (height <= FIXED_CHROME_ROWS) {
      const hintRows = height >= 3 ? 1 : 0;
      const listRows = Math.max(0, height - 1 - hintRows);
      return {
        titleRow: 0,
        toolbarRow: -1,
        searchRow: -1,
        listRow: 1,
        listRows,
        placeholderRows: 0,
        previewRows: 0,
        separatorRow: -1,
        hintRows,
      };
    }
    const base = height - FIXED_CHROME_ROWS;
    let spare = Math.max(0, base - MIN_LIST_ROWS);
    const placeholderRows = this.placeholderInUse() && spare >= 1 ? 1 : 0;
    spare -= placeholderRows;
    const previewRows = this.previewAreaInUse() ? Math.min(1 + this.previewContentHeight(), spare) : 0;
    spare -= previewRows;
    const gaps = Math.min(MAX_GAP_ROWS, spare);
    const listRows = Math.max(0, base - gaps - placeholderRows - previewRows);
    let row = 0;
    const titleRow = row;
    row += 1;
    if (gaps >= 3) row += 1;
    const toolbarRow = row;
    row += 1;
    if (gaps >= 2) row += 1;
    const searchRow = row;
    row += 1;
    if (gaps >= 1) row += 1;
    const listRow = row;
    row += listRows + placeholderRows + previewRows;
    const separatorRow = row;
    return {
      titleRow,
      toolbarRow,
      searchRow,
      listRow,
      listRows,
      placeholderRows,
      previewRows,
      separatorRow,
      hintRows: 2,
    };
  }

  /** 落位：标题行 → 工具栏行 → 搜索行 → 列表视口（光标行标记 + 活跃位 + 标题左段 / 来源标·短名·时间·短 id 右段）→ 占位 / 预览让位区 → 页脚分隔线 + 两行键位；确认视图 = 警示文案 + 就地状态行 */
  render(buffer: CellBuffer, region: Region): void {
    if (region.height < 2) return; // 防御位（极小终端）
    if (this.view === 'confirm') {
      this.renderConfirm(buffer, region);
      return;
    }
    const { row, col, width } = region;
    const areas = this.layout(region.height);
    const visible = this.visibleSessions();
    const n = visible.length;
    this.renderTitle(buffer, areas.titleRow + row, col, width, n);
    if (areas.toolbarRow >= 0) this.renderToolbar(buffer, areas.toolbarRow + row, col, width);
    if (areas.searchRow >= 0) this.renderSearch(buffer, areas.searchRow + row, col, width);
    // 列表视口：视口高回写（翻选幅依据）→ 夹取 → 溢出指示收窄窗（39 池 P4 件——
    // 共享段单源：视口 ≥3 行且溢出才立边行；预留行挤压后光标跟随；条目+边行实占
    // 恰满视口——下方占位行 / 预览区起位零迁移；行源 visible 单源〔搜索过滤随动〕）
    this.viewportHeight = areas.listRows;
    this.clampOffset();
    let listTop = areas.listRow + row;
    if (areas.listRows > 0) {
      if (this.sessions.length === 0) {
        buffer.writeText(listTop, col, fitLine('（暂无会话——esc 返回，输入 /new 新建）', width), HINT_STYLE);
      } else if (n === 0) {
        // 空结果诚实行（挖掘 43 轮件 C——空态行同位同形先例 dim）
        buffer.writeText(listTop, col, fitLine('（无匹配会话）', width), HINT_STYLE);
      } else {
        const fit = fitIndicatorViewport(areas.listRows, this.offset, this.cursor, n);
        this.offset = fit.offset;
        let displayRow = listTop;
        if (fit.on && fit.offset > 0) {
          buffer.writeText(displayRow, col, fitLine(moreHint('↑', fit.offset), width), HINT_STYLE);
          displayRow++;
        }
        for (let i = 0; i < fit.cap; i++) {
          const index = fit.offset + i;
          if (index >= n) break;
          this.renderRow(buffer, displayRow, col, width, index, visible);
          displayRow++;
        }
        if (fit.on) {
          const below = n - (fit.offset + fit.cap);
          if (below > 0) {
            buffer.writeText(displayRow, col, fitLine(moreHint('↓', below), width), HINT_STYLE);
          }
        }
      }
    }
    listTop += areas.listRows;
    // 占位行（挖掘 51 轮件 A——清单视口正下方固定行，不随滚动；三态词面：在飞
    // 「加载中…」/ 有续页「↓ 加载更早…」/ 终态「已到最早」——dim 同 hint 族）；
    // 在飞形前缀加载转轮（R21——braille 十帧 100ms / 动效关 `◌`）
    if (areas.placeholderRows > 0) {
      if (this.loadingMore) {
        this.writeLoadingLine(buffer, listTop, col, width, '加载中…', this.loadingMoreSinceMs);
      } else {
        const placeholder = this.moreCursor !== null ? '↓ 加载更早…' : '已到最早';
        buffer.writeText(listTop, col, fitLine(placeholder, width), HINT_STYLE);
      }
    }
    if (areas.previewRows > 0) {
      this.renderPreview(buffer, listTop + areas.placeholderRows, col, width, areas.previewRows);
    }
    // 页脚：分隔线 + 右缘位置读数 + 两行键位（R34）
    const hintRow1 = areas.separatorRow + row + 1;
    if (areas.separatorRow >= 0) {
      this.renderSeparator(buffer, areas.separatorRow + row, col, width, n);
      this.renderFooterLine(buffer, hintRow1, col, width, this.firstRowHints());
      this.renderFooterLine(buffer, hintRow1 + 1, col, width, this.secondRowHints());
    } else if (areas.hintRows > 0) {
      // 极矮终端：单行键面（行 1 段）
      this.renderFooterLine(buffer, row + region.height - 1, col, width, this.firstRowHints());
    }
  }

  /** 标题行（R34①）：粗体动作题 + 截断披露 dim 尾段（B2——超清单长才注记；分页在场去「仅显示最近」尾注） */
  private renderTitle(buffer: CellBuffer, row: number, col: number, width: number, _visibleCount: number): void {
    void _visibleCount;
    const loaded = this.sessions.length;
    const note =
      this.totalCount !== undefined && this.totalCount > loaded
        ? this.onLoadMore !== undefined
          ? ` · ${loaded}/${this.totalCount} 会话`
          : ` · ${loaded}/${this.totalCount} 会话（仅显示最近）`
        : '';
    const titleStyle: Readonly<CellStyle> =
      this.theme !== undefined ? { fg: this.theme.accent, bold: true } : { bold: true };
    // 动作题 accent bold + 披露尾段 dim 紧随（两写同段）；超宽整行 … 收口（窄窗尾段
    // 降为同色——披露让位于标题可读）
    if (note !== '' && stringWidth(this.title) + stringWidth(note) <= width) {
      buffer.writeText(row, col, this.title, titleStyle);
      buffer.writeText(row, col + stringWidth(this.title), note, HINT_STYLE);
      return;
    }
    buffer.writeText(row, col, fitLine(`${this.title}${note}`, width), titleStyle);
  }

  /** 工具栏行（R34②）：在场控件按序拼接（全称 → 紧凑 → 仅聚焦控件三档降宽）；聚焦控件 accent bold、现值 bold、余值 dim、标签 dim */
  private renderToolbar(buffer: CellBuffer, row: number, col: number, width: number): void {
    const controls = this.toolbarControls();
    if (controls.length === 0) return; // 无控件——空行（chrome 位保留）
    const spans = this.toolbarSpans(false);
    if (spansWidth(spans) > width) {
      const compact = this.toolbarSpans(true);
      if (spansWidth(compact) > width) {
        // 紧凑仍放不下：只留聚焦控件（紧凑形）——受 ←/→ 改值影响的控件恒可见
        //（codex toolbar_for_width 末段同构）；仍超宽则整段 … 收口降为单样式
        const focused = this.controlSpans(this.effectiveToolbarFocus(), true);
        if (spansWidth(focused) <= width) writeSpans(buffer, row, col, focused);
        else buffer.writeText(row, col, fitLine(focused.map(([text]) => text).join(''), width), HINT_STYLE);
        return;
      }
      writeSpans(buffer, row, col, compact);
      return;
    }
    writeSpans(buffer, row, col, spans);
  }

  /** 工具栏段集（compact 档 = 每控件只呈现值；全称档 = 全部值并列、现值加粗） */
  private toolbarSpans(compact: boolean): ReadonlyArray<readonly [string, CellStyle | undefined]> {
    const spans: Array<readonly [string, CellStyle | undefined]> = [];
    this.toolbarControls().forEach((control, index) => {
      if (index > 0) spans.push(['   ', HINT_STYLE]);
      spans.push(...this.controlSpans(control, compact));
    });
    return spans;
  }

  /** 单控件段集 */
  private controlSpans(
    control: ToolbarControl,
    compact: boolean,
  ): ReadonlyArray<readonly [string, CellStyle | undefined]> {
    // 聚焦控件现值 accent bold（主题在场）/ bold（缺席）；非聚焦控件现值 bold
    const focused = this.effectiveToolbarFocus() === control;
    const active: Readonly<CellStyle> =
      focused && this.theme !== undefined ? { fg: this.theme.accent, bold: true } : { bold: true };
    const value = <T>(entry: {
      readonly value: T;
      readonly label: string;
    }): readonly [string, CellStyle | undefined] => [` ${entry.label} `, active];
    const inactive = (label: string): readonly [string, CellStyle | undefined] => [` ${label} `, HINT_STYLE];
    switch (control) {
      case 'filter': {
        // R185：Repo 档仅 repoFilterAvailable 时渲染（codex filter_control_spans:2836-2842 同构）
        const visibleFilterValues = this.repoFilterAvailable
          ? FILTER_VALUES
          : FILTER_VALUES.filter((v) => v.value !== 'repo');
        const current = FILTER_VALUES.find((v) => v.value === this.filterScope)!;
        if (compact) return [['过滤:', HINT_STYLE], value(current)];
        return [
          ['过滤:', HINT_STYLE],
          ...visibleFilterValues.map((v) => (v.value === this.filterScope ? value(v) : inactive(v.label))),
        ];
      }
      case 'status': {
        const current = STATUS_VALUES.find((v) => v.value === this.sessionView)!;
        if (compact) return [['状态:', HINT_STYLE], value(current)];
        return [
          ['状态:', HINT_STYLE],
          ...STATUS_VALUES.map((v) => (v.value === this.sessionView ? value(v) : inactive(v.label))),
        ];
      }
      case 'sort': {
        const current = SORT_VALUES.find((v) => v.value === this.sortKey)!;
        if (compact) return [['排序:', HINT_STYLE], value(current)];
        return [
          ['排序:', HINT_STYLE],
          ...SORT_VALUES.map((v) => (v.value === this.sortKey ? value(v) : inactive(v.label))),
        ];
      }
      case 'origin': {
        const current = ORIGIN_VALUES.find((v) => v.value === this.originScope)!;
        if (compact) return [['来源:', HINT_STYLE], value(current)];
        return [
          ['来源:', HINT_STYLE],
          ...ORIGIN_VALUES.map((v) => (v.value === this.originScope ? value(v) : inactive(v.label))),
        ];
      }
    }
  }

  /** 搜索行（R34③ / R10）：空查询占位「输入以搜索」dim；有查询「搜索: 词」 */
  private renderSearch(buffer: CellBuffer, row: number, col: number, width: number): void {
    if (this.searching()) buffer.writeText(row, col, fitLine(`搜索: ${this.query}`, width));
    else buffer.writeText(row, col, fitLine('输入以搜索', width), HINT_STYLE);
  }

  /** 页脚分隔线（R34⑤）：整宽 dim ─ + 右缘位置读数 `(cursor+1)/n`（39 池 P4 件——离散行序直读；空清单 / 零命中不现；窄于地板退场） */
  private renderSeparator(buffer: CellBuffer, row: number, col: number, width: number, visibleCount: number): void {
    if (width <= 0) return;
    buffer.writeText(row, col, '─'.repeat(width), HINT_STYLE);
    const readout =
      visibleCount > 0 && width >= READOUT_FLOOR_WIDTH ? ` ${this.cursor + 1}/${visibleCount} ` : undefined;
    if (readout !== undefined) buffer.writeText(row, col + width - stringWidth(readout), readout, HINT_STYLE);
  }

  /** 页脚键位行 1 段集（R34——enter 动作 / ctrl+a 归档 / esc / ctrl+c / tab 工具栏 / ←/→ 改值；优先级 = codex 同序） */
  private firstRowHints(): FooterHint[] {
    const archived = this.sessionView === 'archived';
    const hasRows = this.visibleSessions().length > 0;
    const hints: FooterHint[] = [];
    // enter 段只在有行可选时注记（空表 / 零匹配不虚报——旧头行 hint 同律；codex 恒注）
    if (hasRows) {
      hints.push({
        key: 'enter',
        wide: archived && this.onArchive !== undefined ? '恢复' : '切换',
        compact: archived && this.onArchive !== undefined ? '恢复' : '切换',
        priority: 0,
      });
    }
    if (hasRows && this.onArchive !== undefined) {
      hints.push({ key: 'ctrl+a', wide: archived ? '恢复' : '归档', compact: archived ? '恢复' : '归档', priority: 2 });
    }
    hints.push({
      key: 'esc',
      wide: this.searching() ? '清搜索' : '返回',
      compact: this.searching() ? '清搜索' : '返回',
      priority: 1,
    });
    hints.push({ key: 'ctrl+c', wide: '返回', compact: '返回', priority: 2 });
    const controls = this.toolbarControls();
    if (controls.length > 1) hints.push({ key: 'tab', wide: '聚焦工具栏', compact: '工具栏', priority: 7 });
    if (controls.length > 0) hints.push({ key: '←/→', wide: '改值', compact: '改值', priority: 8 });
    return hints;
  }

  /** 页脚键位行 2 段集（R34——ctrl+x 删除 / ctrl+t 开史 / ctrl+e 预览 / ↑↓ 移动） */
  private secondRowHints(): FooterHint[] {
    const hasRows = this.visibleSessions().length > 0;
    const hints: FooterHint[] = [];
    if (hasRows && this.onDelete !== undefined)
      hints.push({ key: 'ctrl+x', wide: '删除', compact: '删除', priority: 3 });
    if (hasRows && this.onOpenHistory !== undefined && this.sessionView === 'active') {
      hints.push({ key: 'ctrl+t', wide: '开史', compact: '开史', priority: 4 });
    }
    if (hasRows && this.onPreview !== undefined) {
      hints.push({
        key: 'ctrl+e',
        wide: this.previewOpen ? '收预览' : '预览',
        compact: this.previewOpen ? '收预览' : '预览',
        priority: 6,
      });
    }
    hints.push({ key: '↑↓', wide: '移动', compact: '移动', priority: 5 });
    return hints;
  }

  /**
   * 页脚键位行落位（R34——codex hint_line_for_row 同构）：宽 ≥ 120 且全称放得下
   * → 全称；否则紧凑放得下 → 紧凑；都不放不下 → 按优先级逐段丢弃（保高优先级
   * 段——enter / esc 恒保），每档自多到少试到 1 段；全空返空行。
   */
  private renderFooterLine(buffer: CellBuffer, row: number, col: number, width: number, hints: FooterHint[]): void {
    const line = fitFooterLine(hints, width);
    if (line !== '') buffer.writeText(row, col, line, HINT_STYLE);
  }

  /**
   * 加载位占位行（R21——braille 转轮迁加载位）：`<glyph> <label>`——glyph accent
   * （对标来源 sidebar_document.rs:261-266 `glyph accent + label dim` 同形），
   * label dim（hint 族同档）；帧 = loadingGlyph(elapsed / 动效门)，延迟出场期
   * 空串零写（label 顶到行首）；渲染期经 scheduleFrame 请求下一帧（帧界对齐
   * ——宿主合并调度，面板零定时器）。since null = 起点缺席防御形（elapsed 0）。
   */
  private writeLoadingLine(
    buffer: CellBuffer,
    row: number,
    col: number,
    width: number,
    label: string,
    since: number | null,
  ): void {
    const elapsed = since === null ? 0 : Math.max(0, this.clock() - since);
    const glyph = loadingGlyph(elapsed, this.animationsEnabled);
    if (glyph !== '') {
      buffer.writeText(row, col, glyph, this.loadingGlyphStyle);
      buffer.writeText(row, col + 2, fitLine(label, Math.max(0, width - 2)), HINT_STYLE);
    } else {
      buffer.writeText(row, col, fitLine(label, width), HINT_STYLE);
    }
    const delay = loadingNextFrameDelay(elapsed, this.animationsEnabled);
    if (delay !== null) this.scheduleFrame?.(delay);
  }

  /**
   * 预览区落位（挖掘 35 轮 B5——清单视口下方：空行分隔 + 内容行）。占位
   * 三态诚实（加载中 / 无转录 / 失败折面）；成功态尾段帽内升序行（user `› `
   * 前缀与主屏 user 块同词汇、assistant 两空格缩进对齐，正文 dim 单行整字
   * 截断）。budget = 含空行的总行预算（矮窗清单视口已 clamp 0 时预算小于
   * 预期——先画先得，连首内容行都放不下则整体零画）。
   */
  private renderPreview(buffer: CellBuffer, startRow: number, col: number, width: number, budget: number): void {
    if (budget < 2) return; // 空行 + 至少 1 内容行
    // startRow 位 = 空行分隔（零写——清屏底自然空）
    const state = this.previewStateOfCursor();
    let row = startRow + 1;
    let lines = budget - 1;
    const write = (text: string): void => {
      if (lines <= 0) return;
      buffer.writeText(row, col, fitLine(text, width), HINT_STYLE);
      row += 1;
      lines -= 1;
    };
    if (state === undefined || state.status === 'loading') {
      // 预览加载位（R21 转轮）：缓存缺席（尚未起拉）按 elapsed 0 首帧形
      this.writeLoadingLine(
        buffer,
        row,
        col,
        width,
        '加载中…',
        state !== undefined && state.status === 'loading' ? state.since : null,
      );
      return;
    }
    if (state.status === 'empty') {
      write('（无转录）');
      return;
    }
    if (state.status === 'error') {
      write(`预览加载失败：${state.message}`);
      return;
    }
    // 尾段方向取帽（规范③「尾段 6 条帽」——超帽让位最旧；装配侧已取尾 6，
    // 本帽是呈现侧同向保险：载荷异常超长时仍呈最新段非最旧段）
    for (const line of state.lines.slice(-PREVIEW_CAP)) {
      write(line.speaker === 'user' ? `› ${line.text}` : `  ${line.text}`);
    }
  }

  /** 确认视图落位：删除对象明示（标题 + 短 id）+ 不可恢复警示（规范明文案）+ 就地状态行 + 底行键面 */
  private renderConfirm(buffer: CellBuffer, region: Region): void {
    const target = this.confirmTarget;
    const title = target !== undefined && target.title !== undefined && target.title !== '' ? target.title : '（无题）';
    const shortId = target !== undefined ? shortIdOf(target.id) : '';
    buffer.writeText(region.row, region.col, fitLine(`${WARN_MARK} 将删除：${title}（${shortId}）`, region.width));
    // 不可逆警示 = 规范明文（05 §2.5 定形注①确认文案——含审批记录在内的
    // 全部会话史，且不可恢复）
    buffer.writeText(
      region.row + 1,
      region.col,
      fitLine('含审批记录在内的全部会话史将被删除，且不可恢复。', region.width),
    );
    // 矮终端行预算让位律（挖掘 34 轮——与清单视图 viewHeight 下限守卫同构）：
    // 键面恒写 row+height-1 在 height=2 落 row+1 后写覆写不可逆警示（残段
    // 撕裂形——破坏性确认失警示仍可 enter）。让位序：警示两行恒在（规范
    // 明文案不让位）→ height≥3 键面回底行 → height≥4 状态行入位（height=3
    // 状态行让位——键面在底与清单视图同构）
    if (region.height >= 4 && this.confirmStatus !== undefined) {
      buffer.writeText(region.row + 2, region.col, fitLine(this.confirmStatus, region.width));
    }
    if (region.height >= 3) {
      buffer.writeText(
        region.row + region.height - 1,
        region.col,
        fitLine(hintLine('enter 确认删除', 'esc/q 取消'), region.width),
        HINT_STYLE,
      );
    }
  }

  /** 单行落位：左段（光标 + 活跃位 + 标题——适配剩余宽截断）+ 右段（来源标·工作区短名 · 时间 · 短id）右对齐；行源 = visible 单源〔挖掘 43 轮件 C〕 */
  private renderRow(
    buffer: CellBuffer,
    row: number,
    col: number,
    width: number,
    index: number,
    visible: readonly UiSessionSummary[],
  ): void {
    const session = visible[index]!;
    // 右段 = 来源标（R36——07 §4.1 L340 批注：委派来源与 trigger 无头会话「子代理」
    // dim 标居首〔右段预算律下最晚被截〕）+ 工作区短名（挖掘 35 轮 B9——右段首位形：
    // dim 辅助族样式与 R-9 光标行覆写律天然继承、窄宽走右段预算律单源收口、缺席缩位
    // 不虚报）+ 相对时（挖掘 35 轮 B10——构造期定格基准）+ 短 id
    const ws =
      session.workspaceRoot !== undefined && session.workspaceRoot !== '' ? basename(session.workspaceRoot) : '';
    const originTag = session.origin === 'delegation' || session.origin === 'trigger' ? SUBAGENT_TAG : '';
    const right = `${originTag}${ws !== '' ? `${ws} ` : ''}${formatRelativeStamp(session.updatedAt, this.nowMs)} ${shortIdOf(session.id)}`;
    // 左段 = 光标标记 + 活跃位 + 标题
    const prefix = index === this.cursor ? `${CURSOR_MARK} ` : '  ';
    const title = session.title !== undefined && session.title !== '' ? session.title : '（无题）';
    const left = `${prefix}${session.active ? ACTIVE_MARK : ' '} ${title}`;
    // 右段预算律单源：各段先按预算 … 截断再右对齐（窄窗不再负起列
    // 劈毁标题——两段各自整字截断不撕宽字符）
    const fit = fitRowSegments(left, right, width);
    // 在选行填充形（R29/spec-14 翻档——07 §4.1 L196 spec-14 翻档注）：先整行铺选中
    // 底到右缘，再写段——左段主样式、右段辅助段次级段样式（同底、去 dim、不 bold）；
    // 「全 spans 覆写为 accent」自 R-9 形退役；› 光标符保留
    const selected = index === this.cursor;
    const active = selected ? this.activeRowStyle : undefined;
    if (selected) paintSelectionRow(buffer, row, col, width, this.activeRowStyle);
    buffer.writeText(row, col, fit.left, active);
    if (fit.rightWidth > 0) {
      buffer.writeText(row, col + width - fit.rightWidth, fit.right, selected ? this.activeSecondaryStyle : HINT_STYLE);
    }
  }

  /** 事件分发（副屏内容终局消费）：滚轮 → Ctrl+C/Ctrl+D 补丁 → 确认视图（enter 确认 / esc·q 取消）→ 工具栏键（Tab / BackTab 聚焦、←/→ 改值）→ ctrl 系动作键（e 预览 / t 开史 / a 归档 / x 删除）→ 导航 / enter → 搜索键面（esc 清搜索 / backspace 删尾 / 打印键归输入） */
  handleEvent(event: InputEvent): boolean {
    if (event.kind === 'mouse') {
      // 确认视图吞鼠标（光标移动无意义——模态确认）
      if (this.view === 'confirm') return true;
      // 滚轮 = 光标 ±3 行（mu-2 件族面——经 moveCursor 既有夹取与视口跟随，
      // ↑↓ 同路）；wheel 无 release 相（终端不报——press 一相到达）；非滚轮
      // 鼠标相零动作吞（v1 无选区/点击面，模态独占）；空过滤表零动作（门随
      // visible 换源——挖掘 43 轮件 C）
      if (event.phase === 'press' && (event.button === 'wheel-up' || event.button === 'wheel-down')) {
        if (this.visibleSessions().length > 0) {
          this.moveCursor(event.button === 'wheel-up' ? -WHEEL_LINES : WHEEL_LINES);
        }
        return true;
      }
      return true;
    }
    const k = asKey(event);
    if (k !== null && k.phase !== 'release') {
      // Ctrl+C = 退出选择器回原会话、不打断在飞 run（R26 选择器族——2026-12-02 TUI 对标
      // Codex 批，07 §4.1 L283 翻档注；codex resume_picker.rs:1669-1676 Ctrl+C → Exit
      // / app/session_picker.rs:123-128 Exit 仅续接不退进程）：恒退出——搜索态 / 确认
      // 视图不逐层退（codex「ctrl+c 恒 Exit」）；打断仍归主屏 ctrl+c——onInterrupt
      // 自此不在本键面消费（柄保留供装配面兼容）
      if (isCtrlKey(k, 'c')) {
        this.exit();
        return true;
      }
      if (isCtrlKey(k, 'd')) {
        this.exit();
        this.onQuit?.();
        return true;
      }
      // —— 确认视图键面（模态独占：enter 确认 / esc·q 取消，其余吞）——
      if (this.view === 'confirm') {
        if (isPlainKey(k, 'enter')) {
          this.acceptDelete();
          return true;
        }
        if (isPlainKey(k, 'escape') || isPlainKey(k, 'q')) {
          this.cancelConfirm();
          return true;
        }
        return true;
      }
      // —— 工具栏键面（R34——Tab / BackTab 环焦、←/→ 改值；无控件时 Tab 无动作）——
      const controls = this.toolbarControls();
      if (isPlainKey(k, 'tab') && controls.length > 0) {
        this.focusToolbar(1);
        return true;
      }
      if (k.key === 'tab' && k.shift && !k.ctrl && !k.alt && !k.meta && controls.length > 0) {
        this.focusToolbar(-1);
        return true;
      }
      if ((isPlainKey(k, 'left') || isPlainKey(k, 'right')) && controls.length > 0) {
        this.changeToolbarValue(isPlainKey(k, 'right') ? 1 : -1);
        return true;
      }
      // —— ctrl 系动作键（R10——展开 / 开史 / 归档 / 删除自裸字符迁 ctrl 系；注入缺席键无效）——
      if (isCtrlKey(k, 'e')) {
        if (this.onPreview !== undefined && this.visibleSessions().length > 0) {
          this.previewOpen = !this.previewOpen;
          if (this.previewOpen) this.ensurePreviewOfCursor();
        }
        return true;
      }
      if (isCtrlKey(k, 't')) {
        this.openHistoryAtCursor();
        return true;
      }
      if (isCtrlKey(k, 'a')) {
        this.archiveAtCursor(this.sessionView === 'active');
        return true;
      }
      if (isCtrlKey(k, 'x')) {
        this.openConfirm();
        return true;
      }
      const visible = this.visibleSessions();
      if (visible.length > 0) {
        if (isPlainKey(k, 'up')) {
          this.moveCursor(-1);
          return true;
        }
        if (isPlainKey(k, 'down')) {
          this.moveCursor(1);
          return true;
        }
        if (isPlainKey(k, 'pageup')) {
          this.moveCursor(-this.viewportHeight);
          return true;
        }
        if (isPlainKey(k, 'pagedown')) {
          this.moveCursor(this.viewportHeight);
          return true;
        }
        if (isPlainKey(k, 'home')) {
          this.cursor = 0;
          this.clampOffset();
          if (this.previewAreaInUse()) this.ensurePreviewOfCursor();
          this.maybeLoadMore();
          return true;
        }
        if (isPlainKey(k, 'end')) {
          this.cursor = visible.length - 1;
          this.clampOffset();
          if (this.previewAreaInUse()) this.ensurePreviewOfCursor();
          this.maybeLoadMore();
          return true;
        }
        if (isPlainKey(k, 'enter')) {
          // 归档视图 enter = 恢复向（53 轮件 B——onArchive 在场时位翻恢复〔同
          // ctrl+a 滤行路〕，不 onSelect 不收屏〔恢复后行离归档视图，切焦归用户
          // 回活跃视图再选〕；缺席回落既有切焦路〔M1 裁：reopen 只携带活跃快
          // 照，归档会话经恢复归队——面板如实呈现切焦结果〕）
          if (this.sessionView === 'archived' && this.onArchive !== undefined) {
            this.archiveAtCursor(false);
            return true;
          }
          const chosen = visible[this.cursor]!;
          this.exit(); // 先收副屏（切焦 repaint 异步到达——收屏与重画两序皆收敛）
          this.onSelect(chosen.id);
          return true;
        }
      }
      // —— 搜索键面（R10 always-searchable）——
      if (isPlainKey(k, 'escape')) {
        if (this.searching())
          this.clearQuery(); // 先清 query 保位
        else this.exit(); // 空查询 = 退出
        return true;
      }
      if (isPlainKey(k, 'backspace')) {
        if (this.searching()) {
          // M10：字素退格——按 Intl.Segmenter 删末字素，不劈 emoji 代理对 / ZWJ 簇
          this.query = splitGraphemes(this.query).slice(0, -1).join('');
          this.afterQueryChanged();
        }
        return true;
      }
      // B5（R10/R183 勘正——07 §4.1 L237）：列表态裸 `q` 退出键退役，归搜索输入；
      // 退出仅走空查询 Esc 与 Ctrl+C（确认视图内 `q` 取消保留在上方 confirm 分支）。
      // 打印键归输入（key 轨——shift 放行大写、ctrl/alt/meta 排除组合键；space 具名键同路）
      if (isPlainKey(k, 'space')) {
        this.appendQuery(' ');
        return true;
      }
      if (!k.ctrl && !k.alt && !k.meta && k.key.length === 1) {
        this.appendQuery(k.key);
        return true;
      }
    }
    if (event.kind === 'text') {
      // kitty disambiguate 轨纯键打字走 text 事件——双轨同律（同键单轨到达）
      if (this.view === 'confirm') {
        if (event.text === 'q') this.cancelConfirm(); // text 轨 q 取消确认
        return true;
      }
      // M1：text 轨不对单次按键做 trim（否则逐字打空格被吃掉、多词搜索失效）；只把换行/制表折叠成空格
      this.appendQuery(foldInputWhitespace(event.text));
      return true;
    }
    if (event.kind === 'ime') {
      // M2：IME 已提交文本写入 query（预编辑 committed=false 吞而不入；确认视图吞）
      if (this.view === 'list' && event.committed) {
        this.appendQuery(foldInputWhitespace(event.text));
      }
      return true;
    }
    if (event.kind === 'paste') {
      // M2：粘贴事件接入搜索（折叠换行与多空白并 trim；确认视图吞）
      if (this.view === 'list') {
        this.appendQuery(normalizePastedQuery(event.text));
      }
      return true;
    }
    return true; // 未消费键终局吞（模态独占）
  }

  /** 进确认视图（光标行快照为删除目标——注入缺席/空表/已退出零动作；行源 = visible 单源〔挖掘 43 轮件 C〕） */
  private openConfirm(): void {
    if (this.onDelete === undefined || this.exited) return;
    const visible = this.visibleSessions();
    if (visible.length === 0) return;
    this.confirmTarget = visible[this.cursor]!;
    this.confirmStatus = undefined;
    this.deleteInFlight = false;
    this.view = 'confirm';
  }

  /**
   * 开史动作（挖掘 50 轮件 C——注入缺席/空表/已退出零动作〔openConfirm 同形
   * 自守卫〕；行源 = visible 单源；id + 当时光标位双参上浮——光标位供退出
   * 复原切换器用）。归档视图不效（53 轮件 B——M1 裁：reopen 只携带活跃快照，
   * 归档会话的史窗无从开——门放方法内）。
   */
  private openHistoryAtCursor(): void {
    if (this.onOpenHistory === undefined || this.exited) return;
    if (this.sessionView === 'archived') return;
    const visible = this.visibleSessions();
    if (visible.length === 0) return;
    this.onOpenHistory(visible[this.cursor]!.id, this.cursor);
  }

  /**
   * 工具栏聚焦环行（R34——codex focus_previous/next_toolbar_control）：在在场
   * 控件序内环行（单控件自环）；←/→ 改值作用于聚焦控件。
   */
  private focusToolbar(direction: 1 | -1): void {
    const controls = this.toolbarControls();
    if (controls.length === 0) return;
    const at = controls.indexOf(this.effectiveToolbarFocus());
    const base = at < 0 ? 0 : at;
    this.toolbarFocus = controls[(base + direction + controls.length) % controls.length]!;
  }

  /**
   * 工具栏改值（R34 / R185——←/→ 改值后整表重载：codex change_focused_toolbar_value →
   * start_initial_load）：Filter 走三态环行（Repo 不可用跳过）/ Status 翻视图 /
   * Sort 翻排序键 / 来源翻人面与全部；onReload 在场走重载路（光标归零、query 保留、
   * 预览缓存清）；Status 在 onReload 缺席时回落 onSwitchView 既有路。单飞锁防乱序
   * 回执；M7 发起前快照四值、reject 时全量回滚；M8 递增 listEpoch 令在飞旧续页失效。
   */
  private changeToolbarValue(direction: 1 | -1): void {
    if (this.reloading) return;
    const controls = this.toolbarControls();
    if (controls.length === 0) return;
    this.toolbarFocus = this.effectiveToolbarFocus();
    const step = <T>(values: ReadonlyArray<{ readonly value: T }>, current: T): T => {
      const at = values.findIndex((v) => v.value === current);
      return values[(at + direction + values.length) % values.length]!.value;
    };
    const snapshot = {
      filterScope: this.filterScope,
      sessionView: this.sessionView,
      sortKey: this.sortKey,
      originScope: this.originScope,
    };
    switch (this.toolbarFocus) {
      case 'filter':
        this.filterScope = stepFilterScope(this.filterScope, direction, this.repoFilterAvailable);
        break;
      case 'status': {
        const next = step(STATUS_VALUES, this.sessionView);
        if (this.onReload === undefined) {
          this.switchView(next); // 回落路（53 轮件 B 既有形）：只切视图（成败由回调定）
          return;
        }
        this.sessionView = next;
        break;
      }
      case 'sort':
        this.sortKey = step(SORT_VALUES, this.sortKey);
        break;
      case 'origin':
        this.originScope = step(ORIGIN_VALUES, this.originScope);
        break;
    }
    if (this.onReload === undefined) return; // 无重载闭包——Filter / Sort / 来源不在场（不虚报）
    this.reloading = true;
    const epoch = ++this.listEpoch;
    // 清除旧查询在飞续页位（M8——旧续页回包因代际不符被丢弃，不再占用加载中态）
    this.loadingMore = false;
    this.loadingMoreSinceMs = null;
    this.loadingMoreToken = null;
    this.onReload({
      scope: this.filterScope,
      view: this.sessionView,
      sort: this.sortKey,
      originScope: this.originScope,
    }).then(
      (page) => {
        if (epoch !== this.listEpoch) return;
        this.reloading = false;
        this.replaceRows(page.rows, page.total, page.nextCursor);
        this.requestRepaint?.();
      },
      () => {
        if (epoch !== this.listEpoch) return;
        this.reloading = false;
        // M7：重载失败全量回滚控件值至发起前快照（UI 与内部态同回滚）
        this.filterScope = snapshot.filterScope;
        this.sessionView = snapshot.sessionView;
        this.sortKey = snapshot.sortKey;
        this.originScope = snapshot.originScope;
        this.requestRepaint?.();
      },
    );
  }

  /**
   * 重载 / 视图切换落位共用：行集整替 + 总数 + 续页位 + 光标归零 + 预览缓存清
   * （跨查询陈值不复用）。M8 递增 listEpoch 并归位 loadingMore；N3 置
   * `loadAttempted = false`（重载结果不足一页且未触发续页拉时，不凭空多占一行「已到最早」）。
   */
  private replaceRows(rows: readonly UiSessionSummary[], total: number, nextCursor: string | null): void {
    this.listEpoch += 1;
    this.loadingMore = false;
    this.loadingMoreSinceMs = null;
    this.loadingMoreToken = null;
    this.sessions.length = 0;
    for (const row of rows) this.sessions.push(row);
    this.totalCount = total;
    this.moreCursor = nextCursor;
    this.loadAttempted = false;
    this.cursor = 0;
    this.offset = 0;
    this.previewCache.clear();
    this.clampOffset();
  }

  /**
   * 归档/恢复光标行（53 轮件 B——archive 向位由调用侧视图定：active 视图
   * true=归档 / archived 视图 false=恢复；归档视图 enter 恢复同柄）。成功位
   * 行离当前视图——就地滤行 + totalCount **恒 −1** 调账〔totalCount 语义 =
   * 当前视图域总数，归档/恢复两向统一是「行离视图」非 ±1 方向位——归档视图
   * 恢复即归档域 −1〕+ 光标显式夹取〔构造位同律：render 路 clampOffset 只
   * 夹 offset 从不写 cursor〕+ 预览缓存清该 id + 近底续页补拉；missing/异常
   * 行不动（missing warn 归通道核 wrapper 路由——面板无 notify 面）。单飞锁
   * 防双击（deleteInFlight 同族）。
   */
  private archiveAtCursor(archive: boolean): void {
    if (this.onArchive === undefined || this.exited || this.archiveInFlight) return;
    const visible = this.visibleSessions();
    if (visible.length === 0) return;
    const target = visible[this.cursor]!;
    this.archiveInFlight = true;
    this.onArchive(target.id, archive).then(
      (result) => {
        this.archiveInFlight = false;
        if (result.status === 'missing') {
          // 行不动（他处已删等竞窗——用户下次刷新面自愈，免谎滤）
          this.requestRepaint?.();
          return;
        }
        // 成功位：行离当前视图（archived/unarchived 同路）——sessions 副本内
        // id 滤除，搜索态过滤表经 visibleSessions 单源自然跟随
        const at = this.sessions.findIndex((s) => s.id === target.id);
        if (at >= 0) this.sessions.splice(at, 1);
        if (this.totalCount !== undefined) this.totalCount = Math.max(0, this.totalCount - 1);
        // 光标夹取（滤行后表变短；空表归 0——home 同族）
        this.cursor = Math.min(this.cursor, Math.max(this.visibleSessions().length - 1, 0));
        this.clampOffset();
        this.previewCache.delete(target.id);
        this.maybeLoadMore();
        this.requestRepaint?.();
      },
      () => {
        // 异常吞行不动（错误折面已由通道核 wrapper 折 notify 呈现——面板不重复）
        this.archiveInFlight = false;
        this.requestRepaint?.();
      },
    );
  }

  /**
   * 视图切换回落路（53 轮件 B——onReload 缺席时 Status 控件 / 旧 's' 键路）：
   * 成功位视图位翻 + 行集**整页替换**〔非 append——两视图行集互斥〕+ totalCount=
   * 回执 total〔「清单与总数同过滤」律的视图化延伸〕+ 预览缓存清；异常吞回原
   * 视图（sessionView 不动可重试）。空表可切（归档行可达的唯一路）。
   */
  private switchView(next: UiSessionListView): void {
    if (this.onSwitchView === undefined || this.exited) return;
    const previous = this.sessionView;
    const epoch = ++this.listEpoch;
    this.loadingMore = false;
    this.loadingMoreSinceMs = null;
    this.loadingMoreToken = null;
    this.onSwitchView(next).then(
      (page) => {
        if (epoch !== this.listEpoch) return; // M8：旧视图切换乱序回包丢弃
        this.sessionView = next;
        this.replaceRows(page.rows, page.total, page.nextCursor);
        this.requestRepaint?.();
      },
      () => {
        if (epoch !== this.listEpoch) return;
        // 异常吞回原视图（视图位不动——用户重按可重试）
        this.sessionView = previous;
        this.requestRepaint?.();
      },
    );
  }

  /**
   * query 变更后处理（挖掘 43 轮件 C——append/删尾/清空共用）：cursor 归 0
   * （过滤表收缩旧光标位无意义——codex query 变更 selected 归零同义）+ 视口
   * 夹取 + 展开态预览区联动新行
   */
  private afterQueryChanged(): void {
    this.cursor = 0;
    this.clampOffset();
    if (this.previewAreaInUse()) this.ensurePreviewOfCursor();
  }

  /**
   * 清搜索保位（挖掘 43 轮件 C——codex clear_query_preserving_selection 同义）：
   * 清 query 前光标行 id 经全表 findIndex 找回（过滤表恢复全表——selected 映射
   * 回同一元素）；空过滤表回退 0；找不到回退 0（防御位——picker 生命周期内
   * sessions 只经本地删除滤行，退态前 visible[cursor] 必在 sessions）。
   * 保的是「当前浏览位」非「进场位」——无须进场快照账。
   */
  private clearQuery(): void {
    const visible = this.visibleSessions();
    const heldId = visible.length > 0 ? visible[this.cursor]!.id : undefined;
    this.query = '';
    if (heldId !== undefined) {
      const at = this.sessions.findIndex((s) => s.id === heldId);
      this.cursor = at >= 0 ? at : 0;
    } else {
      this.cursor = 0;
    }
    this.clampOffset();
    if (this.previewAreaInUse()) this.ensurePreviewOfCursor();
  }

  /** query 追加（挖掘 43 轮件 C——key 轨单字符 / text 轨粘贴规整串共用） */
  private appendQuery(text: string): void {
    if (text === '') return;
    this.query += text;
    this.afterQueryChanged();
  }

  /**
   * 光标行预览懒加载（挖掘 35 轮 B5）：缓存命中零动作（同步落帧——键事件
   * 后引擎重画承载，无需请帧）；缺席置 loading 占位 + 发闭包——异步回执
   * 落缓存 + requestRepaint 请帧（onDelete 回执同族；面板不自驱重画）。
   * 空行组归 empty 形（「（无转录）」诚实占位）；异常折 foldErrorText 单源。
   * 行源 = visible 单源（挖掘 43 轮件 C——漏换此位则 query 归 0 后预览区拉
   * 全表首行会话的尾段）。
   */
  private ensurePreviewOfCursor(): void {
    if (this.onPreview === undefined) return;
    const visible = this.visibleSessions();
    if (visible.length === 0) return;
    const id = visible[this.cursor]!.id;
    if (this.previewCache.has(id)) return; // 缓存命中（含 loading 在飞——不双发）
    this.previewCache.set(id, { status: 'loading', since: this.clock() }); // 转轮起点（R21）
    this.onPreview(id).then(
      (lines) => {
        this.previewCache.set(id, lines.length === 0 ? { status: 'empty' } : { status: 'ok', lines });
        this.requestRepaint?.();
      },
      (err: unknown) => {
        // 错误折面单源 foldErrorText（用户面折面禁裸 String——acceptDelete 同律）
        this.previewCache.set(id, { status: 'error', message: foldErrorText(err) });
        this.requestRepaint?.();
      },
    );
  }

  /** 取消确认回清单（零回调——未确认不删） */
  private cancelConfirm(): void {
    this.view = 'list';
    this.confirmTarget = undefined;
    this.confirmStatus = undefined;
  }

  /**
   * 确认删除：发 onDelete（在飞守卫——回执落位前 enter 不双发）。回执路由：
   * deleted → 就地滤行回清单（刷新重拉最小形——快照档清单的确定性行移除）；
   * busy/missing → 留确认视图呈就地状态行（用户可取消重试）；异常 → 折状态行
   * （不炸面板——onSelect 链直穿会成 uncaughtException 杀 TUI）。异步落位后
   * requestRepaint 请帧（面板不自驱重画）。
   */
  private acceptDelete(): void {
    const target = this.confirmTarget;
    if (target === undefined || this.onDelete === undefined) return;
    if (this.deleteInFlight) return; // 在飞守卫（防双击）
    this.deleteInFlight = true;
    this.confirmStatus = undefined;
    this.onDelete(target.id).then(
      (result) => {
        this.deleteInFlight = false;
        if (result.status === 'deleted') {
          // 就地滤行 + 光标夹取（删尾行回退——空表如实「无会话」）
          const at = this.sessions.findIndex((s) => s.id === target.id);
          if (at >= 0) this.sessions.splice(at, 1);
          // 滤行联动总数递减（2026-10-07 勘正）：物理删后全量真值已减 1，
          // 不递减即翻「N/M（仅显示最近）」假截断注记新谎（B2 披露位——
          // total > 清单长判据两侧同步动；webui App 删除腿同裁量）
          if (this.totalCount !== undefined) this.totalCount = Math.max(0, this.totalCount - 1);
          // 光标夹取随 visible 重算（删除后 query 不变过滤自然跟随——挖掘 43 轮件 C）
          this.cursor = Math.max(0, Math.min(this.visibleSessions().length - 1, this.cursor));
          this.clampOffset();
          // 滤行后光标行已变——展开态预览区联动新行（缓存命中同步落帧）
          if (this.previewAreaInUse()) this.ensurePreviewOfCursor();
          this.view = 'list';
          this.confirmTarget = undefined;
          this.confirmStatus = undefined;
        } else if (result.status === 'busy') {
          this.confirmStatus = '会话正在运行——等待完成或先打断后再删（可按 esc 取消）';
        } else {
          this.confirmStatus = `会话不存在：${target.id}`;
        }
        this.requestRepaint?.();
      },
      (err: unknown) => {
        this.deleteInFlight = false;
        // 错误折面单源 foldErrorText（689e7ba 立规——用户面折面禁裸 String；
        // 件内可达导入，tui-backend 命令面同源）
        this.confirmStatus = `删除失败：${foldErrorText(err)}`;
        this.requestRepaint?.();
      },
    );
  }

  /** 光标移动（单步环绕/大步夹取——挖掘 35 轮 B6 分立律；移动后光标恒可见；展开态预览区光标行联动；表长随 visible 单源〔挖掘 43 轮件 C〕；近底续页拉挂点〔挖掘 51 轮件 A——滚轮/PgUp/PgDn 同经此路〕） */
  private moveCursor(delta: number): void {
    this.cursor = stepCursorWrap(this.cursor, delta, this.visibleSessions().length);
    this.clampOffset();
    if (this.previewAreaInUse()) this.ensurePreviewOfCursor();
    this.maybeLoadMore();
  }

  /** 视口夹取：光标行恒在窗内（下溢提窗 / 上溢压窗） */
  private clampOffset(): void {
    // 窗高上界：视口长高时 offset 不得深于「尾行恰贴窗底」位（首渲染前击键
    // 会以陈 viewportHeight=1 夹出过深 offset——render 回写真实窗高后回拉）
    const maxOffset = Math.max(0, this.visibleSessions().length - this.viewportHeight);
    if (this.offset > maxOffset) this.offset = maxOffset;
    if (this.cursor < this.offset) this.offset = this.cursor;
    else if (this.cursor >= this.offset + this.viewportHeight) {
      this.offset = this.cursor - this.viewportHeight + 1;
    }
  }

  /** 退出（闭锁——选定与取消单次收口） */
  private exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.onExit?.();
  }
}

/* ---------------- 页脚键位三档降宽（R34——codex footer_hint_lines / fit_footer_hints 同构，模块级纯函数） ---------------- */

/** 段宽合计（显示宽） */
function spansWidth(spans: ReadonlyArray<readonly [string, CellStyle | undefined]>): number {
  return stringWidth(spans.map(([text]) => text).join(''));
}

/** 段集顺序落位（writeText 返回落位后的绝对列——CJK 双宽按格计） */
function writeSpans(
  buffer: CellBuffer,
  row: number,
  col: number,
  spans: ReadonlyArray<readonly [string, CellStyle | undefined]>,
): void {
  let cursorCol = col;
  for (const [text, style] of spans) {
    cursorCol = buffer.writeText(row, cursorCol, text, style);
  }
}

/** 键位段 → 行文本（档位标签选取；键名在前、空格接标签） */
function footerLineText(hints: readonly FooterHint[], mode: FooterLabelMode): string {
  return hintLine(
    ...hints.map((hint) =>
      mode === 'key-only' ? hint.key : `${hint.key} ${mode === 'wide' ? hint.wide : hint.compact}`,
    ),
  );
}

/** 整行是否放得下（显示宽 ≤ 行宽） */
function footerFits(hints: readonly FooterHint[], mode: FooterLabelMode, width: number): boolean {
  return stringWidth(footerLineText(hints, mode)) <= width;
}

/**
 * 页脚键位行选档（R34——codex hint_line_for_row）：宽 ≥ 120 且全称放得下 → 全称；
 * 紧凑放得下 → 紧凑；都不放不下 → 按优先级保留（高优先级先留——enter / esc
 * 恒保），自全保留逐段丢弃到 1 段，每档（紧凑 → 仅键）各试一轮。全放不下返空。
 */
export function fitFooterLine(hints: readonly FooterHint[], width: number): string {
  if (hints.length === 0) return '';
  if (width >= FOOTER_COMPACT_BREAKPOINT && footerFits(hints, 'wide', width)) return footerLineText(hints, 'wide');
  if (footerFits(hints, 'compact', width)) return footerLineText(hints, 'compact');
  // 按优先级排序（稳定——同优先级保持行序）；自全保留逐段丢弃
  const order = hints
    .map((hint, index) => ({ hint, index }))
    .sort((a, b) => a.hint.priority - b.hint.priority || a.index - b.index);
  for (const mode of ['compact', 'key-only'] as const) {
    for (let retain = order.length; retain >= 1; retain--) {
      const kept = order.slice(0, retain).map((entry) => entry.hint);
      // 恢复行序（丢弃后的段仍按原序排列）
      kept.sort((a, b) => hints.indexOf(a) - hints.indexOf(b));
      if (footerFits(kept, mode, width)) return footerLineText(kept, mode);
    }
  }
  return '';
}
