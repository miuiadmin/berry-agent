/**
 * 多行输入件视图（Editor 件族渲染件）：composer 形 + 视口滚动 + 光标声明。
 *
 * 渲染职责（07 §4.1 引擎节件 6；V-0 注③ 全宽框退役——codex 对齐）：
 * - `› ` 提示符 2 列 + 续行两空格缩进（与 transcript user 块同语言同字符），
 *   框线零占位；› 恒 bold 默认前景 / 失焦·禁用档 dim（R-6 翻档——accent/
 *   secondary 两态色退役该位）；空稿占位符 dim（› 后同列，有稿即覆盖——
 *   底铬功能输入行显式 null 退役）；
 * - **R64 shell 直达态提示符**（07 §4.1 L362 R64 翻档注；codex chat_composer.rs:
 *   4956-4957 light_red bold）：bashModeOn 时提示符列画 `!`（主题 error 语义键
 *   粗体——对位 light_red bold），bash 态可见空稿不画占位符（与 R70 占位符门
 *   同一 if 的两合取——codex `:4988` textarea_is_empty 含 `!is_bash_mode`）；
 * - **R70 失焦整块降档**（07 §4.1 L211 R70 批注；codex quiet_workspace_style）：
 *   浮层占焦期底色带／正文／预编辑同 dim（以主题 userMessageBg + dim 位对位，
 *   不引混色算法与探测），**失焦不画占位符**（占位符门加 focused 位）；R36 受控
 *   子代理只读态的禁用占位同组（setDisabled——› dim、禁用文案 dim、隐光标）；
 * - 底色染色块（userMessageBg）：探测背景在场时整 region 铺底再覆写前缀/
 *   正文；缺席零背景带诚实回退——› 前缀独挑边界；
 * - 呈现最小高 1 + 上下空行垫各 1（2026-10-08 TUI 对标 Codex 五件批 A+B 起；2026-12-09 Phase 0 P0-G 由 3 纠偏为 1——空稿 1 内容 + 2 垫 = 3 行，对齐 Codex 空输入框：
 *   空稿视觉块体量化、底栈视觉呼吸垫——垫随高度一并让路的高位先行分档）；
 * - 长行折行（词边界软折 + 超宽词字素硬折——2026-12-02 R30 翻档）的视觉行视口
 *   ——光标恒可视（渲染时滚动夹取）；折点悬挂空白只落 region 内（越右界裁剪）
 *   、悬挂位光标列钳 region 末格；
 * - 滚动指示 = 右内衬列单列 dim `↑`／`↓` 无计数（R69——07 篇 L211 翻档注 / 设计稿
 *   §5.2 R-g；对位 codex chat_composer.rs:5038-5056：写在正文区右侧恒空的内衬列，
 *   不遮挡正文列、底色带连续）：**门 = 上方 / 下方有隐藏行时画**（ berry 口径
 *   ——owned 声明帽下与 inline 夹态同律，不系于「声明帽是否在场」；五勘②显式闭合）；
 *   ` ↑ N 更多 ` 全形与 `↑N` 紧凑 overlay 形自 R69 落码批退役。内衬列 = R-1
 *   右缘恒空 1 列（内容不足时让位，故非恒在——宽 ≤ 3 无内衬列即不写）；内衬格
 *   已被可见字符占用时该行不画（内容胜出）；
 * - 夹态边界（R69 勘正③）：只吃垫行（region 高落在内容行数与自然高之间）时不
 *   滚动不画指示——垫让路承五件批分档；仅 region 高 < 内容行数才进内部滚动；
 * - IME 预编辑段以下划线样式呈现于光标处（不并入正文——正文归模型提交路）；
 * - **R56 回搜呈现两件**（07 §4.1 L276）：match 态正文命中段 inverse + bold
 *   （codex REVERSED | BOLD——history_search.rs:428-444）、搜索行 query 后缀
 *   中文键位提示（keyText 单源、超宽右界截断缀先出）；
 * - 聚焦时本帧光标声明（宽字素首列——显示列算术保证不落半字）。
 */
import type { CellBuffer, Region, Renderable } from '../../engine/index.js';
import { ellipsize, graphemeWidth, splitGraphemes, tabStopAdvance } from '../../engine/index.js';
import { prefixDisplayWidth, segmentDisplayWidth } from './visual-lines.js';
import { EDITOR_CONTENT_START_COLUMN, type EditorModel } from './editor-model.js';
import { EDITOR_PAD_ROWS, MIN_PRESENTED_LINES, presentedLineCount } from './height-cap.js';
import { DEFAULT_THEME, statusStyle, type ResolvedTheme } from '../theme/index.js';
import type { CellStyle } from '../../engine/index.js';
import { DIM_STYLE } from '../../engine/index.js';
import { CURSOR_MARK } from '../panels/panel-chrome.js';

/** 提示符前缀占列宽（`› `——首行前缀与续行缩进同宽 2，折行算术对称） */
const PREFIX_WIDTH = EDITOR_CONTENT_START_COLUMN; // R121：提示符宽兼 tab 停靠起列（模型 / 视图单源）

/**
 * 右缘恒空列（R-1——Codex 样式复刻批：输入行右缘 1 列不落字——长行近缘呼吸
 * 位；与 user 块折行宽 −3 同口径〔前缀 2 + 右缘 1〕；R69 起兼作滚动指示内衬列）
 */
const RIGHT_PAD = 1;

/**
 * 空稿占位文案（R-6——Codex 样式复刻批新增面：空稿时 › 后同列 dim 弱提示；
 * 文案遵 §4.4 白话律——动词起句短词，不写「请输入…」敬语形）
 */
const EMPTY_PLACEHOLDER_TEXT = '输入消息…';

/** 最大可视行数缺省（pi 同形；生产装配 inline 取 `editorHeightCapForMode(rows, 'inline')` = Infinity——无显式帽；有限值留测试固定帽与 owned 声明帽） */
const DEFAULT_MAX_VISIBLE_LINES = 8;

/**
 * 编辑器视图：模型只读消费 + 自持视口偏移；measure / render 双段协商。
 */
export class EditorView implements Renderable {
  private focused = false;
  /**
   * Centered 对话框背景降档位（tui-screen 设计稿 §5.2 R-c ③——B8 落码）：
   * 独立于 `focused` 位：当 `focused === true && dialogBackdrop === true` 时，
   * `›` 与 `isShell` `!` 走 dim 提示符样式、隐藏空稿占位符与 `disabledText`、
   * 跳过 `drawCursor()` 光标声明，底色带与正文样式保原。
   */
  private dialogBackdrop = false;
  /** 视口首行（视觉行下标——render 时对光标夹取自愈） */
  private scrollOffset = 0;
  /**
   * 最大可视行数（resize 随动可变——批 10k 遗漏修：装配层按新几何 setMaxVisibleLines）。
   * inline 主屏自 R69 落码批喂 `Infinity`（`editorHeightCapForMode(rows, 'inline')`——
   * 无显式帽）：量高 / `contentRows()` / render 决议高三处同式 `min(·, cap)` 对
   * `Infinity` 退化直通无 NaN；实得高由固定区牺牲梯末位硬夹决定（fixed-budget.ts）。
   */
  private maxVisibleLines: number;
  /**
   * 上次渲染的内容视口高（R69——翻页步幅供数：`Editor.pageSize` 取本值，帽非有限
   * 时步幅仍有限且 = 实得可见行；未渲染过为 0 由调用方退有限缺省）。
   */
  private lastVisibleRows = 0;
  /** 上次呈现行数（迟滞带决策输入——R3 批 10j） */
  private lastShownLines = 0;
  /**
   * 上次量高时的草稿整替世代（Phase 0 P0-G——`EditorModel.getReplaceGeneration()` 观测位）：
   * 世代变（`setText` / undo / redo / 快照恢复）或草稿为空（提交清稿——十勘契约下世代不变）
   * 即复位 `lastShownLines = 0`，令 `presentedLineCount` 按新稿即时落高、不把上一稿的
   * 迟滞保持值带入新稿（20 行稿夹高后整替 2 行稿仍显 3 的死锁形）。
   */
  private lastReplaceGen = -1;
  /** 呈现最小高（缺省规范值 1——Phase 0 P0-G；底铬瞬时输入行显式 1 同值） */
  private minPresentedLines: number;
  /** 上下空行垫行数（缺省规范值 2——五件批 A+B；底铬瞬时输入行显式 0） */
  private padRows: number;
  /** 上次量高的裸内容视觉行数（contentRows() 夹帽导出的底数——分配梯经 contentRows() 间接取帽内值、renderFixed 从不直读本字段〔sweep23-件1 口径，挖 24 勘正原「梯输入」断言〕） */
  private lastContentRows = 0;
  /**
   * 上次量高的回搜行数（0 / 1——R69 九勘①②：contentRows() 计入回搜行的加数，兼作
   * 末位硬夹下界取 2 的判据位；measure 回写、searchRows() 透出）
   */
  private lastSearchRows = 0;
  /**
   * › 提示符聚焦态样式（恒 bold 默认前景——2026-10-10 Codex 样式复刻批 R-6：
   * accent 着色退役该位，bold 即边界感；底色在场时携 bg 合成形 setTheme 重建）
   */
  private promptFocused: Readonly<CellStyle> = Object.freeze({ bold: true });
  /** › 提示符失焦/禁用档样式（dim 降档——secondary 退役该位；setTheme 重建） */
  private promptUnfocused: Readonly<CellStyle> = Object.freeze({ dim: true });
  /**
   * 空稿占位符样式（dim——2026-10-10 Codex 样式复刻批 R-6 新增面：空稿时
   * › 后同列弱提示「输入消息…」，有稿即被正文覆盖；底色在场时携 bg 合成）
   */
  private placeholderStyle: Readonly<CellStyle> = Object.freeze({ dim: true });
  /**
   * 底色染色块铺底样式（userMessageBg）：探测背景在场时整 region 铺底空格
   * 携底色（V-0 注③）；缺席为 null——零背景带诚实回退，› 前缀独挑边界。
   */
  private bandStyle: Readonly<CellStyle> | null =
    DEFAULT_THEME.userMessageBg === undefined ? null : Object.freeze({ bg: DEFAULT_THEME.userMessageBg });
  /** 正文样式（底色在场时正文格携 bg 覆写铺底格；缺席 undefined——透明写） */
  private contentStyle: Readonly<CellStyle> | undefined =
    DEFAULT_THEME.userMessageBg === undefined ? undefined : Object.freeze({ bg: DEFAULT_THEME.userMessageBg });
  /**
   * 空稿占位文案（R-6 呈现策略参数化族）：缺省 = 消息 composer 占位文
   * 「输入消息…」；null = 显式退役——底铬功能输入行（viewer 搜索/导出参数
   * 行——功能框非消息 composer，composer 占位文不辖该位）。
   */
  private placeholderText: string | null;

  /**
   * 敏感点符回显模式（挖掘 37 轮件 3——应答车 sensitive 形）：true = 正文与
   * 组字三段以等宽 '*' 掩码呈现（逐字素 '*'×graphemeWidth——折行几何保真，
   * 呈现面长度即真长度〔规范面域限定如实——07 §4.1 掩码定谳注〕）；false =
   * 原文呈现。模式位由 tui-backend 应答车开窗/收口位换装。
   */
  private sensitive = false;

  /** 右内衬列滚动指示样式（dim；底色在场时携 bg 维持带连续——覆盖写不凿洞） */
  private indicatorStyle: Readonly<CellStyle> = DIM_STYLE;
  /** 预编辑段样式（下划线——组字挂起提示；底色在场时携 bg 合成） */
  private preeditStyle: Readonly<CellStyle> = Object.freeze({ underline: true });
  /**
   * 回搜行样式（挖掘 31 轮 [3]）：「回搜：」前缀与「（未找到）」缀 dim 弱
   * 提示（query 本体正文色）；底色在场时携 bg 合成（与占位符同族）
   */
  private searchPromptStyle: Readonly<CellStyle> = Object.freeze({ dim: true });
  /**
   * 提及强调样式（R63——2026-12-03 TUI 对标 Codex 批 3a：插件／技能类提及着
   * accent、文件提及不着；16 档 accent 缺席 = 空样式零变化；底色在场时携 bg）
   */
  private mentionStyle: Readonly<CellStyle> = mentionStyleOf(DEFAULT_THEME);
  /**
   * 已应用提及身份集（R63——插件类 `@<label>` 与技能类 `$<name>`；文件提及不入集）
   */
  private mentionTokens: ReadonlySet<string> = new Set();
  /** 失焦帧提及强调样式（R63 × R70 合流：失焦整块降档——提及 accent 叠 dim） */
  private mentionDimStyle: Readonly<CellStyle> = withDim(mentionStyleOf(DEFAULT_THEME));
  /**
   * R56 ② match 态键位提示缀样式（dim 弱提示——与「（未找到）」缀同族；底色在场
   * 时携 bg 合成）
   */
  private searchHintStyle: Readonly<CellStyle> = Object.freeze({ dim: true });
  /**
   * R56 ① 命中反显样式（inverse + bold——codex REVERSED | BOLD，chat_composer.rs:
   * 4996-4997）；底色在场时携 bg 合成
   */
  private highlightStyle: Readonly<CellStyle> = Object.freeze({ inverse: true, bold: true });
  /**
   * R70 失焦整块降档样式组三枚（quiet_workspace_style 对位——userMessageBg + dim）：
   * 失焦帧底色带 / 正文 / 预编辑改走本组（setTheme 同步重建）。
   */
  private bandDimStyle: Readonly<CellStyle> | null =
    DEFAULT_THEME.userMessageBg === undefined ? null : Object.freeze({ bg: DEFAULT_THEME.userMessageBg, dim: true });
  private contentDimStyle: Readonly<CellStyle> | undefined =
    DEFAULT_THEME.userMessageBg === undefined
      ? Object.freeze({ dim: true })
      : Object.freeze({ bg: DEFAULT_THEME.userMessageBg, dim: true });
  private preeditDimStyle: Readonly<CellStyle> = Object.freeze({ underline: true, dim: true });
  /**
   * R64 shell 直达态提示符样式（status 单源工厂 Failure 档——error 语义键恒 bold，
   * R82；对位 codex light_red bold；setTheme 重建随主题 error 键；失焦叠 dim 随 R70
   * 整块降档）
   */
  private shellPromptStyle: Readonly<CellStyle> = statusStyle('failure', DEFAULT_THEME);
  private shellPromptDimStyle: Readonly<CellStyle> = Object.freeze({
    ...statusStyle('failure', DEFAULT_THEME),
    dim: true,
  });
  private highlightDimStyle: Readonly<CellStyle> = Object.freeze({ inverse: true, bold: true, dim: true });
  /**
   * R64 bashMode 位（backend syncShellMode 翻转后同拍调用 setShellMode）：true =
   * 提示符列画 `!`、可见空稿不画占位符
   */
  private shellMode = false;
  /**
   * R36 受控子代理只读态禁用位（R70 同组）：非 null = 禁用（文案即占位——聚焦空稿
   * 示 dim 禁用文案、› 降档、隐光标）
   */
  private disabledText: string | null = null;
  /**
   * 键位名显示面（R56 ② 搜索行键位提示 keyText 单源——Editor 装配恒注入 keymap.keyText；
   * 缺席 = 裸构直调面零回归兜底 `'enter'`；注入后直认返回值，空串 = 已解绑不回退）
   */
  private readonly keyText: ((actionId: string) => string) | undefined;

  constructor(
    private readonly model: EditorModel,
    options: {
      maxVisibleLines?: number;
      minPresentedLines?: number;
      padRows?: number;
      placeholder?: string | null;
      keyText?: (actionId: string) => string;
    } = {},
  ) {
    this.maxVisibleLines = Math.max(1, options.maxVisibleLines ?? DEFAULT_MAX_VISIBLE_LINES);
    // 呈现策略参数化（五件批 A+B）：缺省 = 规范值（主 composer——最小高 1〔Phase 0 P0-G〕+
    // 垫 2）；底铬瞬时输入行（viewer 导出/搜索行——单行形设计锁）显式
    // { minPresentedLines: 1, padRows: 0 } 回归旧几何——A+B 辖主 composer 不辖底铬。
    // 空稿占位符（R-6 参数化续位）：同族第三参——缺省 = composer 占位文，
    // 底铬功能输入行显式 null 退役（与单行档成对）
    this.minPresentedLines = Math.max(1, options.minPresentedLines ?? MIN_PRESENTED_LINES);
    this.padRows = Math.max(0, options.padRows ?? EDITOR_PAD_ROWS);
    this.placeholderText = options.placeholder === undefined ? EMPTY_PLACEHOLDER_TEXT : options.placeholder;
    // 键位名单源（R56 ② + L253 落码注⑥勘正）：保留注入在场性区分裸构与显式解绑空串
    this.keyText = options.keyText;
  }

  /**
   * R64 shell 直达态提示符切换（backend syncShellMode 翻转缓存后同拍调用）：
   * on = 提示符列画 `!` error 色 bold + 可见空稿不画占位符；off 复原 `›`。
   * 回搜态／应答窗期 shell 位恒 off（backend syncShellMode 判据已排除）。
   */
  setShellMode(on: boolean): void {
    this.shellMode = on;
  }

  /**
   * R36 受控子代理只读态禁用占位（R70 同组——codex input_disabled_placeholder）：
   * disabled=true 时聚焦空稿示禁用文案 dim（placeholder 缺省「输入已禁用」）、
   * › 降档 dim、空稿隐光标；失焦同样不画占位符；false 复原。
   */
  setDisabled(disabled: boolean, placeholder?: string): void {
    this.disabledText = disabled ? (placeholder ?? '输入已禁用') : null;
  }

  /**
   * 敏感点符回显开关（挖掘 37 轮件 3）：应答车 sensitive 形开窗期 true、
   * 收口/队列退役复位 false——只辖呈现位（正文/组字），模型文本零动。
   */
  setSensitive(on: boolean): void {
    this.sensitive = on;
  }

  /** 帽随几何重设（批 10k 遗漏修——同值早退不重置迟滞带账；`Infinity === Infinity` 同值早退照常成立） */
  setMaxVisibleLines(cap: number): void {
    const next = Math.max(1, cap);
    if (next === this.maxVisibleLines) return;
    this.maxVisibleLines = next;
  }

  /**
   * 声明高帽注入（R69——对位 `SurfaceView.setMaxHeight` 契约的编辑器侧消费位；
   * owned 接线位）：非 null 且有限 → 呈现帽同步夹至该值（与 `setMaxVisibleLines`
   * 同源同效果）；null 或非有限（`Infinity` 视同缺席——inline 无显式帽）→ 置回
   * 「声明帽缺席」、呈现帽维持现值（帽随几何归 `setMaxVisibleLines` 单源）。
   * 滚动指示形**不**系于本位（R69 落码批）：一律右内衬列单列 dim `↑`／`↓`，门 =
   * 上方 / 下方有隐藏行。
   */
  setMaxHeight(maxHeight: number | null): void {
    if (maxHeight === null || !Number.isFinite(maxHeight)) return;
    this.setMaxVisibleLines(Math.max(1, Math.floor(maxHeight)));
  }

  /**
   * 上次渲染的内容视口高（R69——翻页步幅供数；未渲染过 0）。render 每帧回写
   * `innerH`（region 高扣回搜行与上下垫后的内容区行数——夹态即实得可见行）。
   */
  visibleRows(): number {
    return this.lastVisibleRows;
  }

  /**
   * 空稿占位文运行时切换（挖掘 29 轮件 4——应答车换装柄）：undefined = 回
   * composer 缺省（ask 收场退役）；null = 退役；string = 定值（ask 激活注入
   * 「输入应答…」/opts.placeholder 透传）。语义与构造期第三参同族。
   */
  setPlaceholder(text: string | null | undefined): void {
    this.placeholderText = text === undefined ? EMPTY_PLACEHOLDER_TEXT : text;
  }

  /** 主题换装（OSC 11 probe 裁定后 backend 注入——派生样式整体重建含底色合成形） */
  setTheme(theme: ResolvedTheme): void {
    const bg = theme.userMessageBg;
    this.bandStyle = bg === undefined ? null : Object.freeze({ bg });
    this.contentStyle = bg === undefined ? undefined : Object.freeze({ bg });
    this.promptFocused = Object.freeze(bg === undefined ? { bold: true } : { bold: true, bg });
    this.promptUnfocused = Object.freeze(bg === undefined ? { dim: true } : { dim: true, bg });
    this.placeholderStyle = Object.freeze(bg === undefined ? { dim: true } : { dim: true, bg });
    this.indicatorStyle = Object.freeze(bg === undefined ? { dim: true } : { dim: true, bg });
    this.preeditStyle = Object.freeze(bg === undefined ? { underline: true } : { underline: true, bg });
    this.searchPromptStyle = Object.freeze(bg === undefined ? { dim: true } : { dim: true, bg });
    // R70 失焦整块降档组（底色在场携 bg——带连续不凿洞）+ R56 两枚 + R64 提示符
    this.bandDimStyle = bg === undefined ? null : Object.freeze({ bg, dim: true });
    this.contentDimStyle = bg === undefined ? Object.freeze({ dim: true }) : Object.freeze({ bg, dim: true });
    this.preeditDimStyle = Object.freeze(
      bg === undefined ? { underline: true, dim: true } : { underline: true, bg, dim: true },
    );
    this.searchHintStyle = this.searchPromptStyle;
    this.highlightStyle = Object.freeze(
      bg === undefined ? { inverse: true, bold: true } : { inverse: true, bold: true, bg },
    );
    this.highlightDimStyle = Object.freeze(
      bg === undefined ? { inverse: true, bold: true, dim: true } : { inverse: true, bold: true, dim: true, bg },
    );
    // R64 shell 直达态提示符两形：status 单源工厂 Failure 档（R82「status 消费位恒
    // bold」——主题 × 状态合流批迁入）+ 失焦整块降档 dim（R70）。bold 与 dim 叠加
    // 关系按修前帧字节对拍定为**两者并存**（SGR 1;2;31——bold 不被 dim 顶替、dim
    // 不因工厂产物而丢：现行帧即此形），底色在场携 bg 合成
    const failure = statusStyle('failure', theme);
    this.shellPromptStyle = Object.freeze(bg === undefined ? { ...failure } : { ...failure, bg });
    this.shellPromptDimStyle = Object.freeze(
      bg === undefined ? { ...failure, dim: true } : { ...failure, dim: true, bg },
    );
    // R63 提及强调（插件／技能类提及着 accent）及其失焦降档形（R70 合流）
    this.mentionStyle = mentionStyleOf(theme);
    this.mentionDimStyle = withDim(this.mentionStyle);
  }

  /**
   * 提及身份集换装（R63——backend 在补全应用位登记后注入：插件类 `@<label>` 与
   * 技能类 `$<name>`；文件提及不入集即不着色）。
   */
  setMentionTokens(tokens: ReadonlySet<string>): void {
    this.mentionTokens = tokens;
  }

  /** 聚焦态切换（事件路由裁决后由组件调用） */
  setFocused(focused: boolean): void {
    this.focused = focused;
  }

  /**
   * Centered 对话框背景降档位切换（设计稿 §5.2 R-c ③ / §10 B8）：
   * 编排层 `TuiBackend.renderFixed` 在 `setFocused` 旁每帧直调；独立于 `focused` 位。
   */
  setDialogBackdrop(active: boolean): void {
    this.dialogBackdrop = active;
  }

  /** 本帧正文样式（R70：失焦走 dim 组） */
  private get bodyStyle(): Readonly<CellStyle> | undefined {
    return this.focused ? this.contentStyle : this.contentDimStyle;
  }

  /**
   * 量高：呈现行数 + 上下空行垫（V-0 注③——框线零占位，量高即内容行数；
   * 迟滞带——R3 批 10j：增长即时夹帽、恰降 1 行保持上次防抖、降 2 行才缩；
   * 五件批 A+B——呈现行数最小高钳底〔Phase 0 P0-G 后最小高 1：空稿不铺空内容行；实例值见构造参数〕、上下空行
   * 垫各 1 共 +2〔帽外叠加——与上方任务状态行/下方面板族的视觉呼吸垫〕；
   * 量高即分配承诺——不超卖）。
   * 回搜态 +1（挖掘 31 轮 [3]）：搜索行在呈现最小高铺垫之外另起一行；自 R69 九勘①
   * 起 contentRows 同计回搜行（分配梯「内容行数」= 帽内视觉行数 + 回搜行——量高含
   * 而内容行数不含曾令 8 行稿加回搜行入 12 行屏分配 8 行不判夹态、视图却隐首行画 ↑）。
   */
  measure(width: number): number {
    this.model.setLayoutWidth(innerWidth(width));
    const count = this.model.visualLines().length;
    this.lastContentRows = count;
    // 草稿整替 / 清稿即复位迟滞输入（Phase 0 P0-G）：世代变（setText / 快照恢复类）或空稿
    // （提交清稿——R69 十勘契约下 replaceGeneration 不变，故须兼看 isEmpty()）令下式
    // presentedLineCount 不沿用上一稿的保持值；增量编辑（逐字 / 退格 / 粘贴）不复位，
    // ±1 防抖照常。**只读本位——不改 EditorModel.replaceGeneration 契约**
    const gen = this.model.getReplaceGeneration();
    if (gen !== this.lastReplaceGen || this.model.isEmpty()) {
      this.lastShownLines = 0;
      this.lastReplaceGen = gen;
    }
    const shown = presentedLineCount(count, this.maxVisibleLines, this.lastShownLines, this.minPresentedLines);
    this.lastShownLines = shown;
    const searchRows = this.model.getHistorySearch() !== null ? 1 : 0;
    this.lastSearchRows = searchRows;
    return shown + this.padRows + searchRows;
  }

  /**
   * 上次量高的帽内内容行数（**帽内视觉行数 + 回搜行**——R69 九勘①单源供数：无垫；
   * fixed-budget 梯「收缩至内容高」制度位下界、末位硬夹夹态判据、编辑器保底槽
   * 〔恒满高族帽式与弹层余量式〕三处同取——禁只补前两处：短稿 + 回搜 + 弹层形下
   * 保底槽若不含回搜行，弹层多占一行、编辑器实得行全被回搜行吃掉、内容视口 0 行）。
   * sweep23-件1：超帽部分本就不可呈现（编辑器内部滚动）——裸值会令垫行借「内容行
   * 硬地板」地位永不退让（极小视口长稿形量高钳位不咬合、固定区超屏触发 MainScreen
   * 陈货守卫整段不写），故视觉行数夹帽后供数（回搜行在帽外——帽只辖正文）。inline
   * 无显式帽（R69）下帽 = Infinity——本值即裸视觉行数 + 回搜行。
   */
  contentRows(): number {
    return Math.min(this.lastContentRows, this.maxVisibleLines) + this.lastSearchRows;
  }

  /**
   * 上次量高的回搜行数（0 / 1——R69 九勘②：回搜行在场时末位硬夹下界取 2 的判据位，
   * 编排层 layoutFixed 透传 `allocateFixedBudget.editorSearchRows`；内容行数本身已经
   * contentRows 单源，本读面不参与余量与保底槽算术）。未量高过为 0。
   */
  searchRows(): number {
    return this.lastSearchRows;
  }

  /** 落位渲染：铺底染色块 → 回搜行（搜索态） → 空行垫分档 → 提示符/视口行 → 右内衬滚动指示 → 光标声明 */
  render(buffer: CellBuffer, region: Region): void {
    const innerW = innerWidth(region.width);
    this.model.setLayoutWidth(innerW);
    if (region.height <= 0 || innerW <= 0) {
      this.lastVisibleRows = 0; // 防御早退——无内容区
      return; // 内容格都容不下——防御位（w ≤ 2）
    }

    // 回搜行占位（挖掘 31 轮 [3]）：搜索态顶行另起一行，正文整体下移
    const search = this.model.getHistorySearch();
    const searchPad = search === null ? 0 : 1;

    const map = this.model.visualLines();
    const cursorVL = this.model.currentVisualLine(map);
    // 决议内容区高（就地重推不读迟滞账——迟滞归 measure 量高位，render 只需
    // 目标值分档垫）：呈现最小高钳底（实例值——主 composer 1〔Phase 0 P0-G〕/ 底铬 1）+ 帽
    // 辖上限（与 presentedLineCount 同式）
    const wanted = Math.min(this.maxVisibleLines, Math.max(this.minPresentedLines, map.length));
    // 上下空行垫分档（五件批 A+B——「垫随高度一并让路」）：高足全垫（决议高
    // + 垫行数）；高差 1 单上垫（上侧优先——与上方任务状态行的呼吸位更关键）；
    // 高 ≤ 决议高垫全让、内容区收窄（深截断形内部滚动——牺牲梯收缩至内容高
    // 的渲染侧对偶）。底铬单行档 padRows 0——分档退化恒零垫。回搜行先扣
    // （搜索行是状态行非垫——让位序在垫之前）
    const pads = Math.max(0, Math.min(this.padRows, region.height - searchPad - wanted));
    const topPad = pads >= 1 ? 1 : 0;
    const bottomPad = pads >= 2 ? 1 : 0;
    const innerH = region.height - searchPad - topPad - bottomPad; // 内容区视口高
    // 翻页步幅供数（R69）：内容视口高回写——Editor.pageSize 取本值（帽非有限时步幅仍有限）
    this.lastVisibleRows = innerH;
    // 视口夹取自愈：光标恒可视（滚出上方提顶 / 滚出下方沉底）
    this.scrollOffset = clampScroll(this.scrollOffset, cursorVL, innerH, map.length);

    this.drawBand(buffer, region);
    if (search !== null) this.drawSearchRow(buffer, region, search);
    // 内容行位总偏移 = 回搜行 + 上垫（搜索行在垫之上——状态行贴 region 顶）
    const rowOff = searchPad + topPad;
    this.drawContent(buffer, region, map, innerH, cursorVL, rowOff, search?.highlightRanges ?? []);
    this.drawIndicators(buffer, region, map.length, innerH, rowOff);
    this.drawCursor(buffer, region, map, cursorVL, rowOff);
  }

  /* ---------------- 底色染色块（V-0 注③ + R70 失焦降档） ---------------- */

  private drawBand(buffer: CellBuffer, region: Region): void {
    const style = this.focused ? this.bandStyle : this.bandDimStyle;
    if (style === null) return; // 探测缺席/降采形——零背景带诚实回退
    for (let r = 0; r < region.height; r++) {
      for (let c = 0; c < region.width; c++) {
        buffer.setCell(region.row + r, region.col + c, ' ', style);
      }
    }
  }

  /* ---------------- 回搜行（挖掘 31 轮 [3] + R56 ② 键位提示） ---------------- */

  /**
   * 搜索行顶行呈现：「回搜：」dim 前缀 + query 本体正文色 + none 态
   * 「（未找到）」dim 缀 / match 态「  <enter 键帽> 采编 · esc 取消」dim 缀
   * （R56 ②——keyText 单源、超宽右界截断律缀先出，三段各按 writeTextClamped
   * 右界整字截断收口）。光标声明维持正文预览位。
   */
  private drawSearchRow(
    buffer: CellBuffer,
    region: Region,
    search: { query: string; status: 'idle' | 'match' | 'none' },
  ): void {
    const rightEdge = region.col + region.width;
    const next = writeTextClamped(buffer, region.row, region.col, '回搜：', rightEdge, this.searchPromptStyle);
    const afterQuery = writeTextClamped(buffer, region.row, next, search.query, rightEdge, this.bodyStyle);
    if (search.status === 'none') {
      writeTextClamped(buffer, region.row, afterQuery, '（未找到）', rightEdge, this.searchPromptStyle);
    } else if (search.status === 'match') {
      // 07 篇 L253 落码注⑥勘正（乙 N4）：注入 keyText 返回空串（editor.submit: []）时
      // 不回退硬编码 'enter'——省去「<键> 采编 · 」段，只保留「esc 取消」；未注入裸构仍
      // 沿用 'enter' 保持直调面零回归
      const submitKey = this.keyText !== undefined ? this.keyText('editor.submit') : 'enter';
      const hintText = submitKey !== '' ? `  ${submitKey} 采编 · esc 取消` : '  esc 取消';
      writeTextClamped(buffer, region.row, afterQuery, hintText, rightEdge, this.searchHintStyle);
    }
  }

  /* ---------------- 正文（提示符 + 视口内视觉行） ---------------- */

  /**
   * 等宽点符掩码（挖掘 37 轮件 3——sensitive 形正文/组字呈现位）：逐字素
   * '*'×graphemeWidth——每字素替换后宽度不变，模型折行 map 几何保真
   * （掩码不重排版；零宽字素产空串同律）。非 sensitive 态恒原文直透。
   */
  private maskedText(text: string): string {
    if (!this.sensitive) return text;
    let out = '';
    // R121：tab 原样透（宽度行 aware——点符替换会抹掉停靠语义；tab 无可读内容）
    for (const g of splitGraphemes(text)) out += g === '\t' ? g : '*'.repeat(graphemeWidth(g));
    return out;
  }

  private drawContent(
    buffer: CellBuffer,
    region: Region,
    map: ReturnType<EditorModel['visualLines']>,
    innerH: number,
    cursorVL: number,
    rowOff: number,
    highlightRanges: readonly { readonly start: number; readonly end: number }[],
  ): void {
    const lines = this.model.getLines();
    const preedit = this.model.pendingPreedit;
    const cursor = this.model.getCursor(); // 组字三段切片位（prefix/suffix 界）
    const end = Math.min(map.length, this.scrollOffset + innerH);
    const bodyStyle = this.bodyStyle;
    const preeditStyle = this.focused ? this.preeditStyle : this.preeditDimStyle;
    const hlStyle = this.focused ? this.highlightStyle : this.highlightDimStyle;
    const activeHighlights = !this.sensitive && highlightRanges.length > 0 ? highlightRanges : [];
    // 行绝对偏移表（仅命中高亮在场时建表——零额外开销）
    let lineStarts: number[] | null = null;
    if (activeHighlights.length > 0) {
      lineStarts = [];
      let off = 0;
      for (const l of lines) {
        lineStarts.push(off);
        off += l.length + 1; // +1 = '\n'
      }
    }
    const isEmptyDraft = lines.length === 1 && lines[0] === '';
    for (let vi = this.scrollOffset; vi < end; vi++) {
      const seg = map[vi]!;
      // 行位 = region 顶 + 内容行总偏移（回搜行 + 上垫）+ 视口内偏移（五件批
      // A+B——上垫在场时内容整体下移 1；挖掘 31 轮 [3]——回搜行再加 1）
      const row = region.row + rowOff + (vi - this.scrollOffset);
      // 视口首行缀提示符：禁用态 › dim / shellMode `!` error bold（失焦或对话框背景叠 dim）/
      // 常态 › bold（失焦或对话框背景 dim）；续行两空格缩进由铺底/透明空格承载。
      const isShell = this.shellMode || this.model.isBashMode();
      const promptActive = this.focused && !this.dialogBackdrop;
      if (vi === this.scrollOffset) {
        if (this.disabledText !== null) {
          buffer.setCell(row, region.col, CURSOR_MARK, this.promptUnfocused);
        } else if (isShell) {
          buffer.setCell(row, region.col, '!', promptActive ? this.shellPromptStyle : this.shellPromptDimStyle);
        } else {
          buffer.setCell(row, region.col, CURSOR_MARK, promptActive ? this.promptFocused : this.promptUnfocused);
        }
        // 空稿占位符门（R70 + R64 + R36 + R-c ③）：
        // 聚焦态 ∧ 非对话框背景 ∧ 未组字 ∧ 空稿 ∧ 非 bashMode ∧ 占位文案在场 → 画 dim 占位；
        // 失焦不画（R70）、对话框背景隐藏占位符与 disabledText（R-c ③）、bashMode 可见空稿不画（R64）、禁用态优先示禁用文案（R36）
        const effectivePlaceholder = this.disabledText !== null ? this.disabledText : this.placeholderText;
        if (promptActive && preedit === null && isEmptyDraft && !isShell && effectivePlaceholder !== null) {
          const placeholder = ellipsize(effectivePlaceholder, region.width - PREFIX_WIDTH);
          buffer.writeText(row, region.col + PREFIX_WIDTH, placeholder, this.placeholderStyle);
        }
      }
      const line = lines[seg.line] ?? '';
      const plain = line.slice(seg.startCol, seg.startCol + seg.length);
      if (preedit !== null && vi === cursorVL) {
        const prefix = line.slice(seg.startCol, cursor.col);
        const suffix = line.slice(cursor.col, seg.startCol + seg.length);
        const rightEdge = region.col + region.width;
        const next = writeTextClamped(
          buffer,
          row,
          region.col + PREFIX_WIDTH,
          this.maskedText(prefix),
          rightEdge,
          bodyStyle,
        );
        const afterPreedit = writeTextClamped(buffer, row, next, this.maskedText(preedit), rightEdge, preeditStyle);
        writeTextClamped(buffer, row, afterPreedit, this.maskedText(suffix), rightEdge, bodyStyle);
        continue;
      }
      // R70：本帧正文样式（聚焦 contentStyle / 失焦 contentDimStyle）
      const visible = trimHangingOverflow(this.maskedText(plain), region.width - PREFIX_WIDTH);
      // R56 ① 命中反显（字素边界安全分段写出——仅本视觉段与高亮区间相交时启用；
      // 反显优先于 R63 提及着色）
      if (lineStarts !== null) {
        const segAbsStart = lineStarts[seg.line]! + seg.startCol;
        const segAbsEnd = segAbsStart + visible.length;
        if (rangesOverlap(activeHighlights, segAbsStart, segAbsEnd)) {
          writeHighlightedSegment(
            buffer,
            row,
            region.col + PREFIX_WIDTH,
            region.col + region.width,
            visible,
            segAbsStart,
            activeHighlights,
            bodyStyle,
            hlStyle,
          );
          continue;
        }
      }
      // R63 提及着色：sensitive 掩码态不着 accent（点符回显不泄露提及位）；
      // 常规态按空白分隔 token 现扫命中提及身份集 → 分段 writeText（字素边界
      // 安全：token 边界恒落空白——字素簇不含空白）；失焦帧随 R70 整块降档
      const mentionStyle = this.focused ? this.mentionStyle : this.mentionDimStyle;
      if (this.sensitive || this.mentionTokens.size === 0) {
        buffer.writeText(row, region.col + PREFIX_WIDTH, visible, bodyStyle);
        continue;
      }
      const pieces = splitByMentionTokens(visible, this.mentionTokens);
      let cursorCol = region.col + PREFIX_WIDTH;
      let budget = region.width - PREFIX_WIDTH;
      for (let p = 0; p < pieces.length; p++) {
        const piece = pieces[p]!;
        const masked = this.maskedText(piece.text);
        // 越界悬挂空白裁剪只作用于末段（整段累计宽超界时的尾部空白剥除）
        const written = p === pieces.length - 1 ? trimHangingOverflow(masked, budget) : masked;
        buffer.writeText(row, cursorCol, written, piece.hit ? mentionStyle : bodyStyle);
        // R63 × R121：行 aware 推进显示列（`\t` 按 8 列停靠位与 CellGrid.writeText 同账，避免列漂移）
        const used = prefixDisplayWidth(written, written.length, cursorCol);
        cursorCol += used;
        budget -= used;
      }
    }
  }

  /* ---------------- 滚动指示（右内衬列——R69：单列 dim ↑/↓ 无计数） ---------------- */

  /**
   * 滚动指示入口：上方 / 下方有隐藏行时在首 / 末**内容行**右内衬列画 `↑`／`↓`。
   * 门 = 隐藏行在场（不系于声明帽——owned 声明帽下与 inline 夹态同律）；
   * 只吃垫档（region 高 ≥ 内容行数）`above` / `below` 恒 0 即不画——夹态边界的
   * 渲染侧对偶。
   */
  private drawIndicators(buffer: CellBuffer, region: Region, totalLines: number, innerH: number, rowOff: number): void {
    const above = this.scrollOffset;
    const below = totalLines - this.scrollOffset - innerH;
    if (innerH <= 0 || region.width <= PREFIX_WIDTH + RIGHT_PAD) return; // 无内衬列（宽 ≤ 3）
    const col = region.col + region.width - 1;
    const style = this.indicatorStyle;
    if (above > 0) this.writeInsetIndicator(buffer, region.row + rowOff, col, '↑', style);
    if (below > 0) this.writeInsetIndicator(buffer, region.row + rowOff + innerH - 1, col, '↓', style);
  }

  /**
   * 右内衬单格写入（可见字符占用时不覆盖——不遮挡正文列；空白格〔含底色带铺底
   * 的空格〕可写，带连续不凿洞；视口高 1 且上下皆溢出时两指示同行同列——↓ 后写胜出）。
   */
  private writeInsetIndicator(
    buffer: CellBuffer,
    row: number,
    col: number,
    arrow: '↑' | '↓',
    style: Readonly<CellStyle>,
  ): void {
    const cell = buffer.getCell(row, col);
    if (cell !== null && cell.grapheme !== ' ') return;
    buffer.setCell(row, col, arrow, style);
  }

  /* ---------------- 光标声明（聚焦态独占） ---------------- */

  private drawCursor(
    buffer: CellBuffer,
    region: Region,
    map: ReturnType<EditorModel['visualLines']>,
    cursorVL: number,
    rowOff: number,
  ): void {
    if (!this.focused || this.dialogBackdrop) return; // 非聚焦或对话框背景不声明——不抢对话框与他件光标
    if (this.disabledText !== null && this.model.isEmpty()) return; // R36 禁用空稿隐光标（键入放行命令后现光标）
    // 回搜态光标声明维持正文预览位（挖掘 31 轮 [3]——搜索行无独立光标面，
    // 正文预览即采编目标；偏移随行位族整体下移）
    const seg = map[cursorVL]!;
    const cursor = this.model.getCursor();
    const line = this.model.getLines()[seg.line] ?? '';
    // 光标段内显示列（R121：段起列行 aware 计——tab 后前缀宽差与段相对宽分歧；
    // 宽字素边界由模型算术保证，落在首列）
    const displayCol = segmentDisplayWidth(line, seg.startCol, cursor.col, PREFIX_WIDTH);
    const preedit = this.model.pendingPreedit;
    let col = region.col + PREFIX_WIDTH + displayCol;
    if (preedit !== null) {
      // 组字期光标在预编辑段尾：预编辑宽计入后可越 region 右界（三段呈现右界
      // 截断的算术镜像）
      col += prefixDisplayWidth(preedit, preedit.length, PREFIX_WIDTH + displayCol);
    }
    // 右界钳制（region 末格——不越网格右界）：①组字期三段合成宽越界（setCursor
    // 不查界，越界列由发射层直写终端——视图层守门；框退役后末格即原末内容格 + 1）；
    // ②词折悬挂空白内的光标（R30 editor-034）：悬挂空白不计段宽、光标在其内仍
    // 按前缀宽定位——显示列可越内容区乃至 region，同钳末格（光标恒可视）
    col = Math.min(col, region.col + region.width - 1);
    buffer.setCursor(region.row + rowOff + (cursorVL - this.scrollOffset), col);
  }
}

/** 空白类字素判（JS `\s` 白空间 + U+2007 数字空格——只须覆盖模型侧可断空白，本位只做「剥的是空白」判） */
const SPACE_LIKE = /^[\s\u2007]+$/u;

/**
 * 悬挂空白越界裁剪（R30 editor-034——折点空白悬挂前段行尾）：文本显示宽超
 * maxCols（本位 = region 宽 − 前缀宽）时自尾端逐字素剥空白到可容。只剥空白
 * ——剥后视觉零差（空白不可见、源文本在模型零动）；正文可见宽 ≤ 内容区宽的
 * 结构保证使本函数实际只作用于悬挂空白。尾端非空白（正文本体越界的既有形
 * ——宽字素落位续格吸收等）或宽未越界时原样返回（尾码点快路零测宽）。
 */
function trimHangingOverflow(text: string, maxCols: number): string {
  const lastCode = text.charCodeAt(text.length - 1);
  if (Number.isNaN(lastCode)) return text;
  // 快路：尾码点是非空白 ASCII（字母 / 标点 / 数字）→ 无空白可剥，免测宽
  if (lastCode < 0x80 && lastCode !== 0x20 && lastCode !== 0x09) return text;
  const graphemes = splitGraphemes(text);
  // R121：自 `› ` 前缀起列行 aware 计宽（tab 按停靠位）；逐素宽留存供剥除回减
  const widths: number[] = new Array<number>(graphemes.length);
  let column = PREFIX_WIDTH;
  for (let i = 0; i < graphemes.length; i++) {
    const g = graphemes[i]!;
    widths[i] = g === '\t' ? tabStopAdvance(column) : graphemeWidth(g);
    column += widths[i]!;
  }
  let width = column - PREFIX_WIDTH;
  if (width <= maxCols) return text;
  let end = graphemes.length;
  while (end > 0 && width > maxCols && SPACE_LIKE.test(graphemes[end - 1]!)) {
    width -= widths[end - 1]!;
    end--;
  }
  return end === graphemes.length ? text : graphemes.slice(0, end).join('');
}

/**
 * 右界钳制写入（组字三段呈现专用）：从 col 起写 text，字素累计越过
 * rightEdge（绝对列，不含）即整字截断——宽字素放不下整字放弃不产半字
 * （与引擎 truncateToWidth 同律）。控制字素不占格亦不计宽（与
 * CellGrid.writeText 跳过律同步——宽度账与落格账一致，返回值可续写）；
 * tab 例外豁免——cell.writeText tab 律（R121：8 列停靠行 aware 展开、宽经
 * tabStopAdvance）随迁，组字三段路与正文路/模型账同律。
 * 返回下一可用列（= 实写末格右邻；全截断时原样返回 col）。
 */
function writeTextClamped(
  buffer: CellBuffer,
  row: number,
  col: number,
  text: string,
  rightEdge: number,
  style?: CellStyle,
): number {
  let take = ''; // 可写前缀（按字素累宽拼接）
  let used = 0; // 可写前缀显示宽
  for (const g of splitGraphemes(text)) {
    const code = g.charCodeAt(0);
    // 控制字素：writeText 同律跳过——宽度账同步不计；tab 豁免（R121：cell.writeText
    // 行 aware 停靠展开、宽经 tabStopAdvance——与正文路直写、模型账同一面孔）
    if ((code < 0x20 && code !== 0x09) || code === 0x7f) continue;
    const w = g === '\t' ? tabStopAdvance(col + used) : graphemeWidth(g);
    if (col + used + w > rightEdge) break; // 右界整字截断（宽字素不劈半；tab 钳不下整素放弃）
    take += g;
    used += w;
  }
  buffer.writeText(row, col, take, style);
  return col + used;
}

/** 内容区宽（› 前缀 / 续行缩进各占 2 列 + 右缘恒空 1 列——折行算术与前缀占列对称、右缘与 user 块同口径） */
function innerWidth(width: number): number {
  const base = Math.max(0, width - PREFIX_WIDTH);
  // 右缘让位守卫：右缘恒空 1 列仅在内容尚余 ≥1 列时扣（极窄退化形 3 列 →
  // 单列内容区不灭——V-0 注③ 单列量高锁不破）
  return base > RIGHT_PAD ? base - RIGHT_PAD : base;
}

/** 提及强调样式（R63）：accent 在场 = fg accent（16 档缺席 = 空样式零变化）；底色在场携 bg 维持带连续 */
/** 叠加 dim 修饰（R63 × R70 失焦提及降档） */
function withDim(style: Readonly<CellStyle>): Readonly<CellStyle> {
  return Object.freeze({ ...style, dim: true });
}

function mentionStyleOf(theme: ResolvedTheme): Readonly<CellStyle> {
  const accent = theme.accent;
  const bg = theme.userMessageBg;
  if (accent === undefined) return bg === undefined ? Object.freeze({}) : Object.freeze({ bg });
  return Object.freeze(bg === undefined ? { fg: accent } : { fg: accent, bg });
}

/** 分段产物（R63——hit = 提及段着 accent） */
interface MentionPiece {
  readonly text: string;
  readonly hit: boolean;
}

/**
 * 提及身份集切分（R63）：扫描 `@`/`$` 起头的已登记提及令牌（优先最长匹配），
 * 仅对命中的插件/技能提及着 accent，未入集的文件提及与正文保持默认样式；边界
 * 恒落完整令牌首尾，不劈字素簇（支持 CJK / emoji 紧邻提及）。
 */
function splitByMentionTokens(text: string, tokens: ReadonlySet<string>): MentionPiece[] {
  const sorted = [...tokens].filter((t) => t.length > 0).sort((a, b) => b.length - a.length);
  const pieces: MentionPiece[] = [];
  let i = 0;
  let plainStart = 0;
  const push = (textPiece: string, hit: boolean): void => {
    if (textPiece === '') return;
    const last = pieces[pieces.length - 1];
    if (last !== undefined && last.hit === hit) {
      pieces[pieces.length - 1] = { text: last.text + textPiece, hit };
      return;
    }
    pieces.push({ text: textPiece, hit });
  };
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '@' || ch === '$') {
      const prev = i > 0 ? text[i - 1]! : '';
      // 前导非 ASCII 名称字符（空白 / 行首 / CJK / emoji / 标点均放行；邮箱 `a@b` 拦截）
      const validStart = i === 0 || !/[A-Za-z0-9_-]/.test(prev);
      if (validStart) {
        let matched: string | null = null;
        for (const token of sorted) {
          if (!text.startsWith(token, i)) continue;
          const next = text[i + token.length];
          if (next === undefined || !/[A-Za-z0-9_-]/.test(next)) {
            matched = token;
            break;
          }
        }
        if (matched !== null) {
          push(text.slice(plainStart, i), false);
          push(matched, true);
          i += matched.length;
          plainStart = i;
          continue;
        }
      }
    }
    i++;
  }
  push(text.slice(plainStart), false);
  return pieces;
}

/** 视口夹取：光标滚出上方提顶、滚出下方沉底；内容短于视口归零 */
function clampScroll(offset: number, cursorVL: number, innerH: number, total: number): number {
  let next = offset;
  if (cursorVL < next) next = cursorVL;
  if (cursorVL >= next + innerH) next = cursorVL - innerH + 1;
  const maxOffset = Math.max(0, total - innerH);
  return Math.min(Math.max(0, next), maxOffset);
}

/** 高亮区间集与 `[segStart, segEnd)` 是否相交（R56 ① 快判） */
function rangesOverlap(
  ranges: readonly { readonly start: number; readonly end: number }[],
  segStart: number,
  segEnd: number,
): boolean {
  for (const r of ranges) {
    if (r.start < segEnd && r.end > segStart) return true;
  }
  return false;
}

/**
 * 分段写出命中高亮视觉行（R56 ①——字素边界安全）：逐字素判是否与任一高亮区间
 * 重叠，相邻同样式字素合并为连续游程再经 writeTextClamped 写出，保证绝不劈裂
 * 代理对 / ZWJ 组合簇且不越 region 右界。
 */
function writeHighlightedSegment(
  buffer: CellBuffer,
  row: number,
  startCol: number,
  rightEdge: number,
  text: string,
  segAbsStart: number,
  ranges: readonly { readonly start: number; readonly end: number }[],
  normalStyle: Readonly<CellStyle> | undefined,
  highlightStyle: Readonly<CellStyle>,
): void {
  let col = startCol;
  let offset = segAbsStart;
  let run = '';
  let runHighlighted: boolean | null = null;
  for (const g of splitGraphemes(text)) {
    const gEnd = offset + g.length;
    let hit = false;
    for (const r of ranges) {
      if (r.start < gEnd && r.end > offset) {
        hit = true;
        break;
      }
    }
    if (runHighlighted !== null && hit !== runHighlighted) {
      col = writeTextClamped(buffer, row, col, run, rightEdge, runHighlighted ? highlightStyle : normalStyle);
      run = '';
    }
    run += g;
    runHighlighted = hit;
    offset = gEnd;
  }
  if (run !== '' && runHighlighted !== null) {
    writeTextClamped(buffer, row, col, run, rightEdge, runHighlighted ? highlightStyle : normalStyle);
  }
}
