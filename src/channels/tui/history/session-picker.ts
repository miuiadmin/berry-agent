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
 * - **行呈现**（R174 翻档——07 §4.1 L220 批注；codex tui/src/resume_picker.rs:
 *   3689-3774 render_footer_lines）：两行卡片——行 1 = 光标标记 › + 活跃位 ●
 *   （进程内 driver 在场）+ 标题（缺席如实「（无题）」）+ 右侧来源标（R36——委派
 *   来源 / trigger 无头会话「子代理」dim）与损坏标（R175 sessions-082——loadSession
 *   终态错「已损坏」dim 不移除）；行 2 = 元数据 `[相对时 padEnd 12] ⌁ <目录>
 *   <⎇ 分支>`（日期列随排序键取 updated／created、目录 = 全路径 home 相对形、
 *   三者放不下按段序折成多行、`no branch`／`no cwd` 斜体；show_cwd 律——Filter=All
 *   恒显，单目录过滤时行目录 = 过滤目录则省略目录段）；basename 与短 id 段移入
 *   展开详情块。`dense` 紧凑视图（ctrl+o 切换、持久化 settings sessionPickerView
 *   ——04 篇 L354）行形 = `› <相对时 pad 12> <标题>`（日期随排序键在前、无目录／
 *   分支——codex :3516-3560）。超宽整字截断（左段适配剩余宽——CJK 双宽不产半字）。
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
 * - **行内展开详情块**（R174——codex :2480-2504 toggle_selected_expansion /
 *   :3915-4010 render_expanded_session_details）：onPreview 注入在场时 ctrl+e 展开
 *   键（toggle——按键才拉非自动加载；同一时刻只展开一行、会话内 Map 缓存）；展开
 *   体替换该行元数据行 = Session／Created／Updated／Directory／Branch 五行（标签宽
 *   10——:4081-4103）+ 空竖线 + Conversation 预览行（树形前缀 ` │ `／` └ `、user 行
 *   正文色、assistant 行 secondary、markdown 渲染后多行折行——预览帽维持 berry 6 条）。
 * - **分页续页（R175——07 §4.1 L220 批注）**：页大小归装配位（25）；近底预取（视口
 *   距底 ≤5 行）+ **搜索态零命中续页**（查询 token 制：过滤表空 ∧ nextCursor 在场 ∧
 *   未到扫描帽 → 续页，回包 token 不符丢弃，直到命中或翻完——codex :2223-2245）+
 *   PgDn 越界挂目标（落位超已载末行且 nextCursor 在场即记目标并续页，回包后补步
 *   ——:1790-1804）+ 视口未填满自动补页（帽 3 页——:2311-2330）；内联错误行占搜索
 *   行位、错误色、任意下一按键清除（续页失败「无法加载更多会话」/ 视图切换失败
 *   「无法切换视图」/ 归档失败「归档会话失败：<原因>」——:1657-1658、:2710-2713）；
 *   空态行三态「搜索中…」／「无匹配会话——已搜完全部 N 条」（到帽「已搜前 N 条，
 *   可能还有」）／「暂无会话」（:4181-4201）。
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
  truncateToWidth,
  type CellBuffer,
  type CellStyle,
  type InputEvent,
  type Region,
} from '../../engine/index.js';
import { homedir } from 'node:os';
import { basename, resolve as resolvePath } from 'node:path';
import { fitLine, fitRowSegments } from '../row-segments.js';
import { shortIdOf } from '../backend/transcript.js';
import { docRowToStyledLine } from '../backend/ansi-rows.js';
import { MarkdownDoc } from '../markdown/markdown.js';
import { homeRelativePath } from '../panels/status-viewer.js';
import type { OverlayContent } from '../overlay/overlay.js';
import {
  UI_SESSION_LIST_DEFAULT_QUERY,
  UI_SESSION_PICKER_DENSITY_VALUES,
  type UiSessionArchiveResult,
  type UiSessionDeleteResult,
  type UiSessionListQuery,
  type UiSessionListView,
  type UiSessionOriginScope,
  type UiSessionPickerDensity,
  type UiSessionPreviewLine,
  type UiSessionScope,
  type UiSessionSort,
  type UiSessionSummary,
} from '../../../contracts/index.js';
import { hintLine } from '../keys/hint.js';
import { listActionOf } from '../keys/list-nav.js';
import { foldErrorText } from '../../service.js';
import { DIM_STYLE } from '../../engine/index.js';
import {
  CURSOR_MARK,
  activeRowStyleOf,
  activeSecondaryStyleOf,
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
   * 当前目录过滤锚（R174 show_cwd 律——装配侧解析锚：Filter 单目录〔cwd / repo〕
   * 过滤时行目录与过滤目录相等则省略目录段；Filter=All 恒显；缺省 = 恒显）。
   */
  readonly filterWorkspaceRoot?: string;
  /**
   * 视图密度初值（R174——settings `sessionPickerView` 铸值；缺省 'normal'；
   * 非法值回落 'normal'——值域单源 UI_SESSION_PICKER_DENSITY_VALUES）。
   */
  readonly density?: UiSessionPickerDensity;
  /**
   * 视图密度持久化回调（R174——ctrl+o 切换后写盘 settings `sessionPickerView`）：
   * 返 true = 已落盘；false / reject = 写失败 → 搜索行位呈内联错误行「无法切换视图」
   * （密度仍已切换——codex toggle_density 同序，不炸会话）。缺席 = 纯会话内切换不写盘。
   */
  readonly onDensityChange?: (density: UiSessionPickerDensity) => boolean | Promise<boolean>;
  /** home 目录（R174 元数据行目录 home 相对形；缺省 os.homedir()——测试注入固定值） */
  readonly homeDir?: string;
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
/** 斜体弱提示样式（R174——no branch / no cwd / 空预览占位） */
const ITALIC_DIM_STYLE: Readonly<CellStyle> = Object.freeze({ dim: true, italic: true });
/** 损坏标样式（R175 sessions-082——dim「已损坏」标，不移除行） */
const CORRUPTED_STYLE: Readonly<CellStyle> = DIM_STYLE;

/** 元数据行单段（R174——文本 + 可选固定列宽 + 是否斜体） */
interface MetaPart {
  readonly text: string;
  readonly prefix?: string;
  readonly pad?: number;
  readonly italic?: boolean;
}

/** 渲染行描述符（R174——卡片/元数据/展开详情块共用统一写出管线） */
interface StyledRow {
  readonly selected: boolean;
  readonly segments: ReadonlyArray<readonly [string, CellStyle | undefined]>;
  readonly right?: string;
  readonly corruptRight?: boolean;
  /** 加载行下一帧延迟（毫秒——仅在 renderSession 实际写入画布时触发 scheduleFrame，避免量高期产生副作用） */
  readonly nextFrameDelayMs?: number;
}
/** 活跃位标记（进程内 driver 在场） */
const ACTIVE_MARK = '●';
/** 来源标（R36——委派来源 / trigger 无头会话行右段 dim 标；后随空格与短名分段） */
const SUBAGENT_TAG = '子代理 ';
/**
 * 分叉血缘后缀（R187——07 §4.1 L220 批注「分叉会话行左段后缀 dim `⟲ 分叉自
 * <父短id>`」）：紧随标题的左段后缀（非右段——右段留给来源标 / 损坏标）。
 */
const FORK_LINEAGE_PREFIX = '⟲ 分叉自 ';
/** 滚轮单步行数（ScrollView WHEEL_LINES 同值——vim mousescroll ver 缺省档三行；mu-2 件族面） */
const WHEEL_LINES = 3;
/** 删除确认视图警示记号 */
const WARN_MARK = '⚠';
/** 尾段预览条数帽（挖掘 35 轮 B5——不足帽如实 N 条） */
const PREVIEW_CAP = 6;
/** 近底预取阈值（挖掘 51 轮件 A——视口距底 ≤N 行触发续页拉；codex LOAD_NEAR_THRESHOLD 同值，改裁为视口距底形〔更早预取〕） */
const LOAD_NEAR_THRESHOLD = 5;
/** 搜索续页扫描帽（R175——已拉行数达帽即停：空态行显「已搜前 N 条，可能还有」；SQLite 单表扫完廉价，帽防长拉） */
const SEARCH_SCAN_CAP = 1000;
/** 视口未填满自动补页帽（R175——防长拉：首帧起最多连补 3 页） */
const AUTO_FILL_PAGE_CAP = 3;
/** 元数据行日期列宽（R174——codex SESSION_META_DATE_WIDTH） */
const META_DATE_WIDTH = 12;
/** 元数据行段间距（R174——codex SESSION_META_FIELD_GAP_WIDTH） */
const META_FIELD_GAP = 2;
/** 展开详情块标签宽（R174——codex expanded_detail_line LABEL_WIDTH） */
const DETAIL_LABEL_WIDTH = 10;
/** 目录符（R174——codex SESSION_META_CWD_ICON） */
const META_CWD_ICON = '⌁';
/** 分支符（R174——berry 登记符号 ⎇，codex 分支符为私区字符） */
const META_BRANCH_ICON = '⎇';
/** 无分支占位（R174——斜体） */
const NO_BRANCH_TEXT = 'no branch';
/** 无目录占位（R174——斜体） */
const NO_CWD_TEXT = 'no cwd';
/** 损坏标（R175 sessions-082——loadSession 终态错行 dim 标，不移除） */
const CORRUPTED_TAG = '已损坏';
/** 内联错误行词族（R175——codex :1657-1658/:2710-2713 inline_error 槽） */
const INLINE_ERROR_LOAD_MORE = '无法加载更多会话';
const INLINE_ERROR_SWITCH_VIEW = '无法切换视图';
const INLINE_ERROR_ARCHIVE = '归档会话失败：';
/** 空态行三态词面（R175——codex :4181-4201 render_empty_state_line） */
const EMPTY_SEARCHING = '搜索中…';
const EMPTY_NO_MATCH_ALL = (scanned: number): string => `无匹配会话——已搜完全部 ${scanned} 条`;
const EMPTY_NO_MATCH_CAPPED = (scanned: number): string => `无匹配会话——已搜前 ${scanned} 条，可能还有`;
const EMPTY_NO_SESSIONS = '暂无会话';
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
  /** 视口高实测（render 回写——fitWindow 行预算真源） */
  private viewportHeight = 1;
  /** 最近一次渲染/夹取视口实际容纳会话条目数（R174/R175——变高卡片下 PgUp/PgDn 步幅真源） */
  private lastVisibleCount = 1;
  /** 最近一次渲染/夹取视口窗口尾下标（不含——R175 近底续页判据真源） */
  private lastWindowEnd = 0;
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
  /** 错误行样式（R175 内联错误行——主题 error 语义色） */
  private readonly errorStyle: Readonly<CellStyle>;
  /** 在选行斜体辅助样式（R174——no branch / no cwd 在选行同底斜体） */
  private readonly activeItalicSecondaryStyle: Readonly<CellStyle>;
  /** secondary 前景色（R174——assistant markdown 预览行主色） */
  private readonly secondaryFg: CellStyle['fg'];
  /** 搜索续页查询代际令牌（R175——query 每次变更递增，回包 token 不符丢弃） */
  private searchToken = 0;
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
  /**
   * 行内展开的会话 id（R174——ctrl+e toggle；同一时刻只展开一行；null = 无展开）。
   * 按会话 id 记位而非光标下标——展开不随光标移动（codex toggle_selected_expansion
   * 同义），整表重载 / 行离场时清。
   */
  private expandedId: string | null = null;
  /** 预览缓存（会话 id → 呈现态——回访免重复拉；迟到回执落缓存无害） */
  private readonly previewCache = new Map<string, PreviewState>();
  /** 内联错误行（R175——占搜索行位、错误色；任意下一按键清除；null = 无错） */
  private inlineError: string | null = null;
  /** PgDn 越界挂目标（R175——落位超已载末行时记目标，续页回包后补步到目标；null = 无挂目标） */
  private pendingPageDownTarget: number | null = null;
  /** 视口未填满自动补页计数（R175——帽 AUTO_FILL_PAGE_CAP；整表重载复位） */
  private autoFillPages = 0;
  /** 视图密度（R174——normal 两行卡片 / dense 紧凑单行） */
  private density: UiSessionPickerDensity;
  /** 视图密度持久化回调（R174——缺席 = 纯会话内切换不写盘） */
  private readonly onDensityChange: ((density: UiSessionPickerDensity) => boolean | Promise<boolean>) | undefined;
  /** 目录过滤锚（R174 show_cwd 律；undefined = 恒显目录段） */
  private readonly filterWorkspaceRoot: string | undefined;
  /** home 目录（R174 目录 home 相对形；缺省 os.homedir()） */
  private readonly homeDir: string;
  /** 最近一次渲染行宽（行高算术的宽度锚——measure 与 render 同宽同账） */
  private lastWidth = 80;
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
    const resolvedTheme = options.theme ?? DEFAULT_THEME;
    this.loadingGlyphStyle = Object.freeze({ fg: resolvedTheme.accent });
    this.errorStyle = Object.freeze({ fg: resolvedTheme.error });
    this.activeItalicSecondaryStyle = Object.freeze({ ...this.activeSecondaryStyle, italic: true });
    this.secondaryFg = resolvedTheme.secondary;
    // 加载位转轮三注入（R21）：活钟 / 动效门 / 帧请求柄——缺省形 = 真钟 + 动效开
    // + 零调度（静态首帧：测试与未接线装配零自驱）
    this.clock = options.now ?? Date.now;
    this.animationsEnabled = options.animationsEnabled ?? true;
    this.scheduleFrame = options.scheduleFrame;
    this.nowMs = options.nowMs ?? Date.now();
    this.title = options.title ?? '切换会话';
    this.theme = options.theme;
    // R174：视图密度初值（非法值回落 'normal'——值域单源 contracts）+ 写盘回调 +
    // show_cwd 过滤锚 + home 目录（元数据行 home 相对形）
    this.density =
      options.density !== undefined && (UI_SESSION_PICKER_DENSITY_VALUES as readonly string[]).includes(options.density)
        ? options.density
        : 'normal';
    this.onDensityChange = options.onDensityChange;
    this.filterWorkspaceRoot = options.filterWorkspaceRoot;
    this.homeDir = options.homeDir ?? homedir();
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

  /**
   * 量高：五段纵向（R34）——固定 chrome 7 + 清单全量行高和（R174 两行卡片 /
   * 展开详情块 / dense 单行逐行计高；空表 / 零匹配 1 行占位）+ 占位行；确认视图定高。
   */
  measure(width: number): number {
    this.lastWidth = Math.max(1, width);
    if (this.view === 'confirm') return 5;
    const visible = this.visibleSessions();
    const height = FIXED_CHROME_ROWS + (visible.length === 0 ? 1 : this.visibleLines(visible, width));
    return height + (this.placeholderInUse() ? 1 : 0);
  }

  /** 清单视口内全部可见行高和（measure 用——逐会话 sessionLineCount 累加） */
  private visibleLines(visible: readonly UiSessionSummary[], width: number): number {
    let total = 0;
    for (let index = 0; index < visible.length; index++) total += this.sessionLineCount(visible[index]!, index, width);
    return total;
  }

  /**
   * 单会话行高（R174 行形单源——measure 与 render 同账）：dense 恒 1；normal =
   * 标题行 1 + 元数据折行数；展开行 = 标题行 1 + 详情块行数（替换元数据行）。
   */
  private sessionLineCount(session: UiSessionSummary, _index: number, width: number): number {
    if (this.expandedId !== null && session.id === this.expandedId) return 1 + this.detailLines(session, width).length;
    if (this.density === 'dense') return 1;
    return 1 + this.metaLines(session, width, false).length;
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
    if (this.onLoadMore === undefined || this.moreCursor === null || this.loadingMore || this.reloading) return;
    if (this.searching()) {
      this.maybeSearchLoadMore();
      return;
    }
    const visible = this.visibleSessions();
    if (visible.length === 0) return;
    if (visible.length - this.lastWindowEnd > LOAD_NEAR_THRESHOLD) return;
    this.triggerLoadMore('scroll');
  }

  /**
   * 搜索态零命中续页（R175——07 §4.1 L220 翻档注；codex :2223-2245）：
   * 过滤表空 ∧ nextCursor 在场 ∧ 已拉行数未到扫描帽 → 发查询 token 续页；回包若
   * query token 已变则丢弃，否则落表直到命中或翻完 / 到帽。
   */
  private maybeSearchLoadMore(): void {
    if (this.onLoadMore === undefined || this.moreCursor === null || this.loadingMore || this.reloading) return;
    if (!this.searching()) return;
    if (this.visibleSessions().length > 0) return;
    if (this.sessions.length >= SEARCH_SCAN_CAP) return;
    this.triggerLoadMore('search');
  }

  /**
   * 视口未填满自动补页（R175——codex ensure_minimum_rows_for_view，帽 3 页防长拉）：
   * 首帧起 render 尾判已载行高和不足视口高 ∧ 续页位在场 → 补页；搜索零命中同走搜索续页。
   */
  private maybeAutoFill(visible: readonly UiSessionSummary[], listRows: number, width: number): void {
    if (this.onLoadMore === undefined || this.moreCursor === null || this.loadingMore || this.reloading) return;
    if (this.searching()) {
      if (visible.length === 0) this.maybeSearchLoadMore();
      return;
    }
    if (listRows <= 0 || this.autoFillPages >= AUTO_FILL_PAGE_CAP) return;
    if (this.visibleLines(visible, width) >= listRows) return;
    this.autoFillPages += 1;
    this.triggerLoadMore('autofill');
  }

  /** 续页拉统一执行器（四触发源：scroll / search / pagedown / autofill） */
  private triggerLoadMore(trigger: 'scroll' | 'search' | 'pagedown' | 'autofill'): void {
    if (this.onLoadMore === undefined || this.moreCursor === null || this.loadingMore || this.reloading) return;
    this.loadingMore = true;
    this.loadingMoreSinceMs = this.clock(); // 转轮起点（R21）
    const token = new Object();
    this.loadingMoreToken = token;
    const epoch = this.listEpoch;
    const queryToken = this.searchToken;
    const cursor = this.moreCursor;
    const releaseInFlight = (): boolean => {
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
          if (released) this.requestRepaint?.();
          return;
        }
        // R175 查询 token 制：搜索续页回包时 query 已变化 → 丢弃陈包不污染结果；
        // 若新 query 仍零命中且仍有续页位，立即按新 token 发起续页
        if (trigger === 'search' && queryToken !== this.searchToken) {
          if (this.searching() && this.visibleSessions().length === 0) this.maybeSearchLoadMore();
          if (released) this.requestRepaint?.();
          return;
        }
        this.loadAttempted = true;
        const known = new Set(this.sessions.map((s) => s.id));
        for (const row of page.rows) if (!known.has(row.id)) this.sessions.push(row);
        this.moreCursor = page.nextCursor;
        // R175 PgDn 越界挂目标落位（codex :2152-2170 complete_pending_page_down）：
        // 已载长度覆盖目标即补步到位；仍越界且有续页则连拉；已到末页则停末行清挂目标
        if (this.pendingPageDownTarget !== null && !this.searching()) {
          const vis = this.visibleSessions();
          if (vis.length > this.pendingPageDownTarget) {
            this.cursor = this.pendingPageDownTarget;
            this.pendingPageDownTarget = null;
          } else if (this.moreCursor !== null) {
            this.cursor = Math.max(0, vis.length - 1);
            this.clampOffset();
            this.triggerLoadMore('pagedown');
            this.requestRepaint?.();
            return;
          } else {
            this.cursor = Math.max(0, vis.length - 1);
            this.pendingPageDownTarget = null;
          }
        }
        this.clampOffset();
        // R175 搜索续页续推：回包后仍零命中 ∧ 未到帽 ∧ 有下一页 → 继续翻页
        if (this.searching() && this.visibleSessions().length === 0) {
          this.maybeSearchLoadMore();
        }
        this.requestRepaint?.();
      },
      () => {
        const released = releaseInFlight();
        if (epoch !== this.listEpoch) {
          if (released) this.requestRepaint?.();
          return;
        }
        if (trigger === 'search' && queryToken !== this.searchToken) {
          if (this.searching() && this.visibleSessions().length === 0) this.maybeSearchLoadMore();
          if (released) this.requestRepaint?.();
          return;
        }
        this.loadAttempted = true;
        // R175（codex :1984-1992）：续页失败 → 内联错误「无法加载更多会话」+ 置空
        // moreCursor 不再重试 + 清挂目标
        this.inlineError = INLINE_ERROR_LOAD_MORE;
        this.moreCursor = null;
        this.pendingPageDownTarget = null;
        this.requestRepaint?.();
      },
    );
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
        separatorRow: -1,
        hintRows,
      };
    }
    const base = height - FIXED_CHROME_ROWS;
    let spare = Math.max(0, base - MIN_LIST_ROWS);
    const placeholderRows = this.placeholderInUse() && spare >= 1 ? 1 : 0;
    spare -= placeholderRows;
    const gaps = Math.min(MAX_GAP_ROWS, spare);
    const listRows = Math.max(0, base - gaps - placeholderRows);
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
    row += listRows + placeholderRows;
    const separatorRow = row;
    return {
      titleRow,
      toolbarRow,
      searchRow,
      listRow,
      listRows,
      placeholderRows,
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
    // 列表视口（R174 行高模型）：视口行预算回写（翻选幅依据）→ 行高窗夹取
    // （光标行恒可见）→ 溢出指示边行（39 池 P4 件——视口 ≥3 行且溢出才立边行，
    // 边行各占 1 行预算）→ 逐会话按行高落位（两行卡片 / 展开详情块 / dense 单行）；
    // 行源 visible 单源〔搜索过滤随动〕
    this.lastWidth = Math.max(1, width);
    this.viewportHeight = areas.listRows;
    let listTop = areas.listRow + row;
    if (areas.listRows > 0) {
      if (this.sessions.length === 0) {
        this.offset = 0;
        this.lastVisibleCount = 0;
        this.lastWindowEnd = 0;
        buffer.writeText(
          listTop,
          col,
          fitLine(`（${EMPTY_NO_SESSIONS}——esc 返回，输入 /new 新建）`, width),
          HINT_STYLE,
        );
      } else if (n === 0) {
        this.offset = 0;
        this.lastVisibleCount = 0;
        this.lastWindowEnd = 0;
        // 空态行三态（R175——搜索中 / 无匹配已搜完 / 到帽形）
        buffer.writeText(listTop, col, fitLine(`（${this.emptyStateText()}）`, width), HINT_STYLE);
      } else {
        const win = this.fitWindow(areas.listRows, visible, width);
        this.offset = win.top;
        this.lastVisibleCount = win.end - win.top;
        this.lastWindowEnd = win.end;
        let displayRow = listTop;
        if (win.above > 0) {
          buffer.writeText(displayRow, col, fitLine(moreHint('↑', win.above), width), HINT_STYLE);
          displayRow++;
        }
        for (let index = win.top; index < win.end && displayRow < listTop + areas.listRows; index++) {
          const bottomReserve = win.below > 0 ? 1 : 0;
          const room = Math.max(0, listTop + areas.listRows - bottomReserve - displayRow);
          if (room <= 0) break;
          displayRow += this.renderSession(buffer, displayRow, col, width, room, index, visible);
        }
        if (win.below > 0 && displayRow < listTop + areas.listRows) {
          buffer.writeText(listTop + areas.listRows - 1, col, fitLine(moreHint('↓', win.below), width), HINT_STYLE);
        }
      }
    } else {
      this.offset = 0;
      this.lastVisibleCount = 0;
      this.lastWindowEnd = 0;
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
    // 视口未填满自动补页（R175——首帧即判：已载行高和不足视口高 ∧ 续页位在场 → 续页，
    // 帽 AUTO_FILL_PAGE_CAP 页防长拉；在飞锁 / 整表重载在飞让位）
    this.maybeAutoFill(visible, areas.listRows, width);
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

  /**
   * 搜索行（R34③ / R10 + R175 内联错误行）：内联错误在场 = 占本行位、错误色
   * （codex :2710-2713 search_line 与 inline_error 同槽）；否则空查询占位「输入以
   * 搜索」dim、有查询「搜索: 词」。
   */
  private renderSearch(buffer: CellBuffer, row: number, col: number, width: number): void {
    if (this.inlineError !== null) {
      buffer.writeText(row, col, fitLine(this.inlineError, width), this.errorStyle);
      return;
    }
    if (this.searching()) buffer.writeText(row, col, fitLine(`搜索: ${this.query}`, width));
    else buffer.writeText(row, col, fitLine('输入以搜索', width), HINT_STYLE);
  }

  /**
   * 空态行词面（R175 三态：搜索中 / 无匹配已搜完〔或到帽形〕/ 暂无会话）。
   * 搜索态判据：仍在翻页（在飞或续页位在场）且未到扫描帽 → 「搜索中…」；翻完
   * （moreCursor 为 null）或已到帽 → 「无匹配」形，续页位在场即到帽形「可能还有」，
   * 否则「已搜完全部」。修前判据把「≥ 帽」当搜索中的充要条件倒置——满 1000 条
   * 且仍续页位在场时永显「搜索中…」（实际已停在帽不再翻）、恰 1000 条翻完时又
   * 误报「可能还有」。
   */
  private emptyStateText(): string {
    if (this.searching()) {
      if (
        this.loadingMore ||
        (this.onLoadMore !== undefined && this.moreCursor !== null && this.sessions.length < SEARCH_SCAN_CAP)
      ) {
        return EMPTY_SEARCHING;
      }
      return this.moreCursor !== null
        ? EMPTY_NO_MATCH_CAPPED(this.sessions.length)
        : EMPTY_NO_MATCH_ALL(this.sessions.length);
    }
    return EMPTY_NO_SESSIONS;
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
    if (hasRows) {
      const visible = this.visibleSessions();
      const isExpanded = visible[this.cursor]?.id === this.expandedId;
      hints.push({
        key: 'ctrl+e',
        wide: isExpanded ? '收起' : '展开',
        compact: isExpanded ? '收起' : '展开',
        priority: 6,
      });
    }
    hints.push({
      key: 'ctrl+o',
      wide: this.density === 'dense' ? '标准视图' : '紧凑视图',
      compact: this.density === 'dense' ? '标准' : '紧凑',
      priority: 7,
    });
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

  /**
   * 行高窗口夹取（R174——变高行模型下的「光标行恒可见」）：自 top 起按行高累加
   * 到视口预算；有上/下溢出时各预留 1 行边行；光标不在窗内即以光标行起窗
   * （fitIndicatorViewport 同义，改按行高累加；首行恒入窗——超高行由渲染截断）。
   */
  private fitWindow(
    listRows: number,
    visible: readonly UiSessionSummary[],
    width: number,
  ): { top: number; end: number; above: number; below: number } {
    const n = visible.length;
    const allowIndicators = listRows >= 3;
    const fitFrom = (start: number): { top: number; end: number; above: number; below: number } => {
      const topReserve = allowIndicators && start > 0 ? 1 : 0;
      // 先按不预留底边行试填；确有下溢出且视口 ≥3 行才让出 1 行给「↓ N 更多」边行（fitIndicatorViewport 同序）
      let end = this.fillFrom(start, Math.max(1, listRows - topReserve), visible, width);
      if (allowIndicators && n - end > 0) {
        end = this.fillFrom(start, Math.max(1, listRows - topReserve - 1), visible, width);
      }
      return {
        top: start,
        end,
        above: allowIndicators ? start : 0,
        below: allowIndicators ? n - end : 0,
      };
    };
    let top = Math.max(0, Math.min(this.offset, Math.max(0, n - 1)));
    let win = fitFrom(top);
    if (this.cursor < win.top) {
      top = this.cursor;
      win = fitFrom(top);
    } else {
      // 光标越下沿：逐条递增 top 直到 cursor 落入 [top, end)（不跳到顶留大块空白）
      while (this.cursor >= win.end && top < this.cursor) {
        top += 1;
        win = fitFrom(top);
      }
    }
    // 回填（贴尾形）：自 cursor 起窗若未填满，逐步上移 top 直到窗口仍含 cursor 且不能再上移
    // ——尾行贴窗底无空窗残行（两行卡片 / dense 同律）
    while (top > 0) {
      const prev = fitFrom(top - 1);
      if (prev.end > this.cursor) {
        top -= 1;
        win = prev;
      } else break;
    }
    return win;
  }

  /** 自 top 起按行高累加到预算为止的会话下标（不含）——首行恒入窗 */
  private fillFrom(top: number, budget: number, visible: readonly UiSessionSummary[], width: number): number {
    let used = 0;
    let index = top;
    while (index < visible.length) {
      const h = this.sessionLineCount(visible[index]!, index, width);
      if (index > top && used + h > budget) break;
      used += h;
      index++;
      if (used >= budget) break;
    }
    return index;
  }

  /**
   * 元数据行集（R174——codex render_footer_lines / pack_footer_parts 同构）：
   * `[相对时 padEnd 12] ⌁ <目录> <⎇ 分支>`；三者放不下按段序折成多行（日期独行 →
   * 加目录 → 加分支，超宽即另起一行）。日期随排序键取 updated／created；目录 =
   * 全路径 home 相对形；show_cwd 律（Filter=All 恒显，单目录过滤下行目录 = 过滤目录
   * 则省略）；no branch / no cwd 斜体（斜体位由 metaItalicAt 供——行文本单源）。
   */
  private metaLines(session: UiSessionSummary, width: number, selected: boolean): StyledRow[] {
    const stampMs = this.sortKey === 'created' ? (session.createdAt ?? session.updatedAt) : session.updatedAt;
    const hasCwd = session.workspaceRoot !== undefined && session.workspaceRoot !== '';
    const parts: MetaPart[] = [{ text: formatRelativeStamp(stampMs, this.nowMs), pad: META_DATE_WIDTH }];
    if (this.showCwd(session)) {
      parts.push({
        prefix: META_CWD_ICON,
        text: hasCwd ? homeRelativePath(session.workspaceRoot!, this.homeDir) : NO_CWD_TEXT,
        italic: !hasCwd,
      });
    }
    parts.push({
      prefix: META_BRANCH_ICON,
      text: session.branch ?? NO_BRANCH_TEXT,
      italic: session.branch === undefined,
    });
    const baseStyle = selected ? this.activeSecondaryStyle : HINT_STYLE;
    const italicStyle = selected ? this.activeItalicSecondaryStyle : ITALIC_DIM_STYLE;
    return packMetaParts(parts, width, baseStyle, italicStyle, selected);
  }

  /** show_cwd 律（R174——codex :3458-3466）：Filter=All 恒显；单目录过滤下行目录 = 过滤目录则省略 */
  private showCwd(session: UiSessionSummary): boolean {
    if (this.filterScope === 'all' || this.filterWorkspaceRoot === undefined) return true;
    return (
      session.workspaceRoot === undefined ||
      resolvePath(session.workspaceRoot) !== resolvePath(this.filterWorkspaceRoot)
    );
  }

  /**
   * 展开详情块行集（R174——codex render_expanded_session_details :3915-3970 +
   * render_conversation_preview_lines :3972-4010）：Session／Created／Updated／
   * Directory／Branch 五行（标签宽 10）+ 空竖线 + `│ Conversation:` + 预览行（树形前缀
   * ` │ `／末行 ` └ `；user 行正文色、assistant 行 secondary、markdown 渲染折行；
   * 预览帽 PREVIEW_CAP 条）。返回带样式段行（selected 行的底色由调用侧铺）。
   */
  private detailLines(session: UiSessionSummary, width: number): StyledRow[] {
    const label = (text: string): string => `${text}:`.padEnd(DETAIL_LABEL_WIDTH);
    const title = session.title !== undefined && session.title !== '' ? session.title : '（无题）';
    const created = session.createdAt ?? session.updatedAt;
    const dir =
      session.workspaceRoot !== undefined && session.workspaceRoot !== ''
        ? homeRelativePath(session.workspaceRoot, this.homeDir)
        : '-';
    const lines: StyledRow[] = [
      this.detailRow(label('Session'), [[`${title} (${session.id})`, undefined]]),
      this.detailRow(label('Created'), [
        [`${formatRelativeStamp(created, this.nowMs)} · ${formatStamp(created)}`, undefined],
      ]),
      this.detailRow(label('Updated'), [
        [`${formatRelativeStamp(session.updatedAt, this.nowMs)} · ${formatStamp(session.updatedAt)}`, undefined],
      ]),
      this.detailRow(label('Directory'), [[dir, undefined]]),
      this.detailRow(label('Branch'), [[`${META_BRANCH_ICON} ${session.branch ?? NO_BRANCH_TEXT}`, undefined]]),
    ];
    if (this.onPreview === undefined) return lines;
    lines.push({ selected: false, segments: [['  │', HINT_STYLE]] });
    lines.push({
      selected: false,
      segments: [
        ['  │ ', HINT_STYLE],
        ['Conversation:', HINT_STYLE],
      ],
    });
    const state = this.previewCache.get(session.id);
    if (state === undefined || state.status === 'loading') {
      const since = state !== undefined && state.status === 'loading' ? state.since : this.clock();
      const elapsed = Math.max(0, this.clock() - since);
      const glyph = loadingGlyph(elapsed, this.animationsEnabled);
      const delay = loadingNextFrameDelay(elapsed, this.animationsEnabled);
      lines.push({
        selected: false,
        segments: [
          ['  │ ', HINT_STYLE],
          [glyph !== '' ? `${glyph} ` : '', this.loadingGlyphStyle],
          ['加载中…', HINT_STYLE],
        ],
        ...(delay !== null ? { nextFrameDelayMs: delay } : {}),
      });
      return lines;
    }
    if (state.status === 'empty' || (state.status === 'ok' && state.lines.length === 0)) {
      lines.push({
        selected: false,
        segments: [
          ['  └ ', HINT_STYLE],
          ['（无转录）', ITALIC_DIM_STYLE],
        ],
      });
      return lines;
    }
    if (state.status === 'error') {
      lines.push({
        selected: false,
        segments: [
          ['  └ ', HINT_STYLE],
          [`预览加载失败：${state.message}`, HINT_STYLE],
        ],
      });
      return lines;
    }
    const contentWidth = Math.max(1, width - 6);
    const preview = state.lines.slice(-PREVIEW_CAP);
    const rendered: Array<{ segments: ReadonlyArray<readonly [string, CellStyle | undefined]>; user: boolean }> = [];
    for (const line of preview) {
      if (line.speaker === 'user') {
        rendered.push({ segments: [[`› ${line.text}`, undefined]], user: true });
        continue;
      }
      // assistant：markdown 渲染后多行折行（secondary 整段——codex conversation_assistant_style；
      // 按 styled.runs 与未着色 gap 交替切片，不丢纯文本段）
      const doc = MarkdownDoc.of(line.text, this.theme);
      for (const row of doc.rowsFor(contentWidth)) {
        const styled = docRowToStyledLine(row, contentWidth);
        const segments: Array<readonly [string, CellStyle | undefined]> = [];
        const baseStyle: Readonly<CellStyle> = { fg: this.secondaryFg };
        let pos = 0;
        for (const run of styled.runs) {
          if (run.start > pos) segments.push([styled.plain.slice(pos, run.start), baseStyle]);
          if (run.end > run.start) {
            segments.push([styled.plain.slice(run.start, run.end), { ...run.style, fg: this.secondaryFg }]);
          }
          pos = Math.max(pos, run.end);
        }
        if (pos < styled.plain.length) segments.push([styled.plain.slice(pos), baseStyle]);
        if (segments.length === 0) segments.push([styled.plain, baseStyle]);
        rendered.push({ segments, user: false });
      }
    }
    if (rendered.length === 0) {
      lines.push({
        selected: false,
        segments: [
          ['  └ ', HINT_STYLE],
          ['（无转录）', ITALIC_DIM_STYLE],
        ],
      });
      return lines;
    }
    rendered.forEach((item, idx) => {
      const prefix = idx + 1 === rendered.length ? '  └ ' : '  │ ';
      const segments: Array<readonly [string, CellStyle | undefined]> = [[prefix, HINT_STYLE]];
      if (!item.user) segments.push(['  ', HINT_STYLE]);
      segments.push(...item.segments);
      lines.push({ selected: false, segments });
    });
    return lines;
  }

  /** 详情块单行（`  │ ` 前缀 + 标签 dim + 两空格 + 值） */
  private detailRow(label: string, value: ReadonlyArray<readonly [string, CellStyle | undefined]>): StyledRow {
    return { selected: false, segments: [['  │ ', HINT_STYLE], [label, HINT_STYLE], ['  ', HINT_STYLE], ...value] };
  }

  /**
   * 单会话行落位（R174）：按密度 / 展开态逐行写出，返回实占行数。行 1 = 光标标记
   * （`⌄ ` 选中且展开 / `› ` 选中 / 两空格）+ 活跃位 ● + 标题 + 右侧来源标 / 损坏标；
   * dense 单行 = 标记 + 日期 pad 12 + 标题；normal 第二行起 = 元数据折行或展开详情块。
   * 在选行逐行铺选中底（R29/spec-14），行内段样式随选态（辅助段 activeSecondaryStyle）。
   */
  private renderSession(
    buffer: CellBuffer,
    row: number,
    col: number,
    width: number,
    maxRows: number,
    index: number,
    visible: readonly UiSessionSummary[],
  ): number {
    const session = visible[index]!;
    const selected = index === this.cursor;
    const expanded = this.expandedId !== null && session.id === this.expandedId;
    const originTag = session.origin === 'delegation' || session.origin === 'trigger' ? SUBAGENT_TAG : '';
    const corruptTag = session.corrupted === true ? CORRUPTED_TAG : '';
    const title = session.title !== undefined && session.title !== '' ? session.title : '（无题）';
    // 分叉血缘后缀（R187）：origin fork 且 parentId 在场才画——delegation 虽带
    // parent_id 亦不画（只认显式分叉）；短 id = 父 id 8 位前缀（shortIdOf 单源）
    const lineageSuffix =
      session.origin === 'fork' && session.parentId !== undefined
        ? ` ${FORK_LINEAGE_PREFIX}${shortIdOf(session.parentId)}`
        : '';
    const lineageSegment: ReadonlyArray<readonly [string, CellStyle | undefined]> =
      lineageSuffix === '' ? [] : [[lineageSuffix, selected ? this.activeSecondaryStyle : HINT_STYLE]];
    const rows: StyledRow[] = [];
    const right = `${originTag}${corruptTag !== '' ? `${corruptTag} ` : ''}`.trimEnd();
    if (this.density === 'dense') {
      const date = formatRelativeStamp(
        this.sortKey === 'created' ? (session.createdAt ?? session.updatedAt) : session.updatedAt,
        this.nowMs,
      );
      const marker = selected ? (expanded ? '⌄ ' : `${CURSOR_MARK} `) : '  ';
      const activePrefix = session.active ? `${ACTIVE_MARK} ` : '';
      rows.push({
        selected,
        segments: [
          [marker, selected ? this.activeRowStyle : undefined],
          [`${padEndDisplay(date, META_DATE_WIDTH)} `, selected ? this.activeSecondaryStyle : HINT_STYLE],
          [`${activePrefix}${title}`, selected ? this.activeRowStyle : undefined],
          ...lineageSegment,
        ],
        right,
        corruptRight: corruptTag !== '',
      });
      if (expanded) rows.push(...this.detailLines(session, width));
    } else {
      const marker = selected ? (expanded ? '⌄ ' : `${CURSOR_MARK} `) : '  ';
      rows.push({
        selected,
        segments: [
          [marker, selected ? this.activeRowStyle : undefined],
          [session.active ? ACTIVE_MARK : ' ', selected ? this.activeRowStyle : undefined],
          [' ', selected ? this.activeRowStyle : undefined],
          [title, selected ? this.activeRowStyle : undefined],
          ...lineageSegment,
        ],
        right,
        corruptRight: corruptTag !== '',
      });
      if (expanded) rows.push(...this.detailLines(session, width));
      else rows.push(...this.metaLines(session, width, selected));
    }
    let at = row;
    const limit = row + maxRows;
    for (const line of rows) {
      if (at >= limit) break;
      if (line.selected) paintSelectionRow(buffer, at, col, width, this.activeRowStyle);
      if (line.right !== undefined && line.right !== '') {
        // 标题行右段（来源标 / 损坏标）右对齐——左段按剩余宽整字截断
        const leftText = line.segments.map(([text]) => text).join('');
        const fit = fitRowSegments(leftText, line.right, width);
        let c = col;
        const leftLimit = col + stringWidth(fit.left);
        for (const [text, style] of line.segments) {
          if (c >= leftLimit) break;
          const room = leftLimit - c;
          if (stringWidth(text) > room) {
            buffer.writeText(at, c, truncateToWidth(text, room), style);
            break;
          }
          c = buffer.writeText(at, c, text, style);
        }
        if (fit.rightWidth > 0) {
          buffer.writeText(
            at,
            col + width - fit.rightWidth,
            fit.right,
            selected ? this.activeSecondaryStyle : line.corruptRight ? CORRUPTED_STYLE : HINT_STYLE,
          );
        }
      } else {
        let c = col;
        for (const [text, style] of line.segments) {
          if (c >= col + width) break;
          const room = col + width - c;
          if (stringWidth(text) > room) {
            buffer.writeText(at, c, truncateToWidth(text, room), style);
            break;
          }
          c = buffer.writeText(at, c, text, style);
        }
      }
      if (line.nextFrameDelayMs !== undefined) this.scheduleFrame?.(line.nextFrameDelayMs);
      at++;
    }
    return at - row;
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
    // R175（codex :1657-1658）：任意下一按键清除内联错误行
    if (
      (k !== null && k.phase !== 'release') ||
      event.kind === 'text' ||
      (event.kind === 'ime' && event.committed) ||
      event.kind === 'paste'
    ) {
      this.inlineError = null;
    }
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
      // —— 列表与工具栏单源键面（R157）：可搜索面保留裸 j/k 进搜索 query，仅具名键与 ctrl 组合走 listActionOf ——
      const nav = k.ctrl || k.key.length > 1 ? listActionOf(k) : null;
      // —— 工具栏键面（R34 / R157——Tab / BackTab 环焦、←/ctrl+h 与 →/ctrl+l 改值；无控件时无动作）——
      const controls = this.toolbarControls();
      if (isPlainKey(k, 'tab') && controls.length > 0) {
        this.focusToolbar(1);
        return true;
      }
      if (k.key === 'tab' && k.shift && !k.ctrl && !k.alt && !k.meta && controls.length > 0) {
        this.focusToolbar(-1);
        return true;
      }
      if ((nav === 'move-left' || nav === 'move-right') && controls.length > 0) {
        this.changeToolbarValue(nav === 'move-right' ? 1 : -1);
        return true;
      }
      // —— ctrl 系动作键（R10 / R174——展开 / 密度 / 开史 / 归档 / 删除）——
      if (isCtrlKey(k, 'e')) {
        this.toggleExpandedAtCursor();
        return true;
      }
      if (isCtrlKey(k, 'o')) {
        this.toggleDensity();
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
        if (nav === 'move-up') {
          this.moveCursor(-1);
          return true;
        }
        if (nav === 'move-down') {
          this.moveCursor(1);
          return true;
        }
        if (nav === 'page-up') {
          this.pendingPageDownTarget = null;
          this.moveCursor(-Math.max(1, this.lastVisibleCount));
          return true;
        }
        if (nav === 'page-down') {
          this.pageDown();
          return true;
        }
        if (nav === 'jump-top') {
          this.pendingPageDownTarget = null;
          this.cursor = 0;
          this.clampOffset();
          this.maybeLoadMore();
          return true;
        }
        if (nav === 'jump-bottom') {
          this.pendingPageDownTarget = null;
          this.cursor = visible.length - 1;
          this.clampOffset();
          this.maybeLoadMore();
          return true;
        }
        if (nav === 'accept') {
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
      // M2 / R157 / S04：粘贴事件接入搜索（折叠换行与多空白并 trim；非空查询末尾无空白时
      // 先补空格再追加，防止与前词粘连；确认视图吞）
      if (this.view === 'list') {
        const pasted = normalizePastedQuery(event.text);
        if (pasted !== '') {
          const prefix = this.query.length > 0 && !/\s$/.test(this.query) ? ' ' : '';
          this.appendQuery(`${prefix}${pasted}`);
        }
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
    this.expandedId = null;
    this.pendingPageDownTarget = null;
    this.autoFillPages = 0;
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
        if (this.expandedId === target.id) this.expandedId = null;
        this.previewCache.delete(target.id);
        this.maybeLoadMore();
        this.requestRepaint?.();
      },
      (err: unknown) => {
        // R175：归档失败走内联错误行「归档会话失败：<原因>」
        this.archiveInFlight = false;
        this.inlineError = `${INLINE_ERROR_ARCHIVE}${foldErrorText(err)}`;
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
        // R175：视图切换失败回原视图 + 内联错误「无法切换视图」
        this.sessionView = previous;
        this.inlineError = INLINE_ERROR_SWITCH_VIEW;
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
    this.searchToken += 1;
    this.pendingPageDownTarget = null;
    this.cursor = 0;
    this.clampOffset();
    if (this.searching() && this.visibleSessions().length === 0) this.maybeSearchLoadMore();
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
    this.searchToken += 1;
    this.pendingPageDownTarget = null;
    this.clampOffset();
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
  /**
   * 展开/收起光标行详情块（R174——ctrl+e；同一时刻只展开一行、懒加载预览、面板内缓存）。
   * onPreview 缺席时仍可展开查看 Session/Created/Updated/Directory/Branch 五行详情。
   */
  private toggleExpandedAtCursor(): void {
    const visible = this.visibleSessions();
    if (visible.length === 0) return;
    const id = visible[this.cursor]!.id;
    if (this.expandedId === id) {
      this.expandedId = null;
      return;
    }
    this.expandedId = id;
    if (this.onPreview !== undefined) this.ensurePreviewOf(id);
  }

  /**
   * 切换视图密度（R174——ctrl+o：normal ↔ dense）并调用持久化回调写 settings.json
   * `sessionPickerView` 键；写盘返 false 或 reject 时在搜索行位呈内联错误「无法切换视图」。
   */
  private toggleDensity(): void {
    const next: UiSessionPickerDensity = this.density === 'dense' ? 'normal' : 'dense';
    this.density = next;
    this.clampOffset();
    if (this.onDensityChange === undefined) return;
    try {
      const outcome = this.onDensityChange(next);
      if (outcome === false) {
        this.inlineError = INLINE_ERROR_SWITCH_VIEW;
        this.requestRepaint?.();
      } else if (outcome instanceof Promise) {
        void outcome.then(
          (ok) => {
            if (!ok) {
              this.inlineError = INLINE_ERROR_SWITCH_VIEW;
              this.requestRepaint?.();
            }
          },
          () => {
            this.inlineError = INLINE_ERROR_SWITCH_VIEW;
            this.requestRepaint?.();
          },
        );
      }
    } catch {
      this.inlineError = INLINE_ERROR_SWITCH_VIEW;
      this.requestRepaint?.();
    }
  }

  /**
   * PgDn 翻页（R175——codex :1790-1804 pending_page_down_target）：落位超已载末行且
   * 续页位在场 → 光标停末行并挂目标触发续页，回包后自动补步到目标；否则常规翻页。
   */
  private pageDown(): void {
    const visible = this.visibleSessions();
    if (visible.length === 0) return;
    const step = Math.max(1, this.lastVisibleCount);
    const target = this.cursor + step;
    if (target >= visible.length && this.moreCursor !== null && this.onLoadMore !== undefined && !this.searching()) {
      this.cursor = visible.length - 1;
      this.pendingPageDownTarget = target;
      this.clampOffset();
      this.triggerLoadMore('pagedown');
      return;
    }
    this.pendingPageDownTarget = null;
    this.moveCursor(step);
  }

  /** 指定会话预览懒加载（缓存命中零重发；终态错 PERSIST_DATA_CORRUPT 即时标行 corrupted） */
  private ensurePreviewOf(id: string): void {
    if (this.onPreview === undefined) return;
    if (this.previewCache.has(id)) return;
    this.previewCache.set(id, { status: 'loading', since: this.clock() });
    this.onPreview(id).then(
      (lines) => {
        this.previewCache.set(id, lines.length === 0 ? { status: 'empty' } : { status: 'ok', lines });
        this.requestRepaint?.();
      },
      (err: unknown) => {
        // R175 sessions-082：loadSession 终态错即时标行 corrupted（不从清单移除）
        if (typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'PERSIST_DATA_CORRUPT') {
          const at = this.sessions.findIndex((s) => s.id === id);
          if (at >= 0) this.sessions[at] = { ...this.sessions[at]!, corrupted: true };
        }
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
          if (this.expandedId === target.id) this.expandedId = null;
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
    this.pendingPageDownTarget = null;
    this.cursor = stepCursorWrap(this.cursor, delta, this.visibleSessions().length);
    this.clampOffset();
    this.maybeLoadMore();
  }

  /** 视口夹取（R174 变高行模型）：复用 fitWindow 单源计算，保证光标行恒在窗内并同步实际可见条目数与窗口尾下标 */
  private clampOffset(): void {
    const visible = this.visibleSessions();
    const n = visible.length;
    if (n === 0) {
      this.offset = 0;
      this.lastVisibleCount = 0;
      this.lastWindowEnd = 0;
      return;
    }
    const win = this.fitWindow(Math.max(1, this.viewportHeight), visible, this.lastWidth);
    this.offset = win.top;
    this.lastVisibleCount = win.end - win.top;
    this.lastWindowEnd = win.end;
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

/* ---------------- R174 元数据行排版（codex pack_footer_parts 同构） ---------------- */

/** 按显示宽右补空格至目标列（CJK 宽字不失准） */
function padEndDisplay(text: string, targetWidth: number): string {
  const gap = targetWidth - stringWidth(text);
  return gap > 0 ? `${text}${' '.repeat(gap)}` : text;
}

/** 计算单个元数据段在行内占宽（含前缀图标与空格；padded 时套用最小列宽） */
function metaPartWidth(part: MetaPart, padded: boolean, cwdWidth: number): number {
  const prefixW = part.prefix !== undefined ? stringWidth(part.prefix) + (part.text !== '' ? 1 : 0) : 0;
  const actual = prefixW + stringWidth(part.text);
  if (part.pad !== undefined && padded) return Math.max(part.pad, actual);
  if (part.prefix === META_CWD_ICON && padded) return cwdWidth;
  return actual;
}

/** 构造单行元数据段集（行首缩进 2 格 + 段间 META_FIELD_GAP 空格 + 斜体按段保真） */
function buildMetaRow(
  parts: readonly MetaPart[],
  width: number,
  cwdWidth: number,
  baseStyle: Readonly<CellStyle>,
  italicStyle: Readonly<CellStyle>,
  selected: boolean,
): StyledRow {
  const segments: Array<readonly [string, CellStyle | undefined]> = [['  ', baseStyle]];
  let remaining = Math.max(0, width - 2);
  parts.forEach((part, idx) => {
    if (idx > 0 && remaining > 0) {
      const gap = Math.min(META_FIELD_GAP, remaining);
      segments.push([' '.repeat(gap), baseStyle]);
      remaining -= gap;
    }
    if (remaining <= 0) return;
    const padded = idx + 1 < parts.length;
    const target =
      part.pad !== undefined && padded ? part.pad : part.prefix === META_CWD_ICON && padded ? cwdWidth : undefined;
    let used = 0;
    if (part.prefix !== undefined) {
      const pw = stringWidth(part.prefix);
      if (remaining <= pw) {
        const t = truncateToWidth(part.prefix, remaining);
        segments.push([t, baseStyle]);
        remaining -= stringWidth(t);
        return;
      }
      segments.push([part.prefix, baseStyle]);
      used += pw;
      if (part.text !== '' && used < remaining) {
        segments.push([' ', baseStyle]);
        used += 1;
      }
    }
    const textBudget = Math.max(0, Math.min(remaining - used, (target ?? remaining) - used));
    const fitted = stringWidth(part.text) <= textBudget ? part.text : fitLine(part.text, textBudget);
    const fw = stringWidth(fitted);
    segments.push([fitted, part.italic ? italicStyle : baseStyle]);
    used += fw;
    remaining = Math.max(0, remaining - used);
    if (target !== undefined && target > used && remaining > 0) {
      const pad = Math.min(target - used, remaining);
      segments.push([' '.repeat(pad), baseStyle]);
      remaining -= pad;
    }
  });
  return { selected, segments };
}

/**
 * 元数据行折行打包（R174——codex pack_footer_parts :3737-3774 同构）：
 * 三段全放得下即同行；放不下按段序（Date → Cwd → Branch）折成多行；目录列宽夹
 * 30..72（按剩余宽折半夹取）。
 */
function packMetaParts(
  parts: readonly MetaPart[],
  width: number,
  baseStyle: Readonly<CellStyle>,
  italicStyle: Readonly<CellStyle>,
  selected: boolean,
): StyledRow[] {
  if (width <= 2) return [];
  const cwdAvail = Math.max(0, width - 2 - META_DATE_WIDTH - 2 * META_FIELD_GAP);
  const cwdWidth = Math.max(30, Math.min(72, Math.floor(cwdAvail / 2)));
  const rowWidth = (group: readonly MetaPart[]): number =>
    2 +
    group.reduce(
      (sum, p, i) => sum + (i > 0 ? META_FIELD_GAP : 0) + metaPartWidth(p, i + 1 < group.length, cwdWidth),
      0,
    );
  if (rowWidth(parts) <= width) {
    return [buildMetaRow(parts, width, cwdWidth, baseStyle, italicStyle, selected)];
  }
  const rows: StyledRow[] = [];
  let current: MetaPart[] = [];
  for (const part of parts) {
    const candidate = [...current, part];
    if (candidate.length > 1 && rowWidth(candidate) > width) {
      rows.push(buildMetaRow(current, width, cwdWidth, baseStyle, italicStyle, selected));
      current = [part];
    } else {
      current = candidate;
    }
  }
  if (current.length > 0) rows.push(buildMetaRow(current, width, cwdWidth, baseStyle, italicStyle, selected));
  return rows;
}
