/**
 * 内置双主题色板（07 §4.1 引擎节件 3 R2——批 10g）。
 *
 * dark / light 两套（自定义主题文件形随 /themes 命令批落码——custom 件
 * 承载，缺键回退本件基板同位键）。取值基调：GitHub Primer 明暗两系的低饱和工程色——三档降采
 * 后仍可辨（256 档 R82 起走 xterm 真表 CIE76 最近邻）、16 色最近邻落点集中（R08 起 accent
 * 为精确色形且 16 档回退终端缺省前景——见 semantic 件注；listMarkerOrdered
 * 为 LightBlue 色板位直通；success / error / diffAdded / diffRemoved 四键 R82 起为
 * 终端 ANSI 2 / 1 色板位全档直通）。
 */
import { ansiColor, color256, colorRgb, rgbChannels, type CellStyle, type ColorValue } from '../../engine/index.js';
import type { ExactBgColor, ExactColor, SemanticPalette } from './semantic.js';
import type { ColorDepth, ResolvedTheme } from './resolve.js';

/**
 * 解析输入板形（resolveTheme / applyPalette 换装消费——/themes 批泛化）：
 * 内置板与自定义板共形。`dark` 是 **ResolvedTheme.dark 的单源**（明暗旗标
 * ——auto/自定义档经 OSC 11 探测基板裁定；自定义板 = 基板 dark 旗标 +
 * 文件键级覆盖，缺键回退基板同位键）。
 */
export interface ThemeBoard {
  /** 明暗旗标（ResolvedTheme.dark 单源） */
  readonly dark: boolean;
  readonly colors: SemanticPalette;
}

/**
 * 内置色板元数据载体（ThemeBoard 特化：`id` 是板身份位——builtinPalette
 * 映射与 auto 档基板选择消费；明暗裁定走 `dark` 解析位与自定义板同律）。
 */
export interface BuiltinPalette extends ThemeBoard {
  readonly id: 'dark' | 'light';
}

/** 色板源值简写（`#rrggbb` 构造校验 + 通道拆解——静态表错值启动即抛、测试直锁） */
function rgb(hex: string) {
  return rgbChannels(colorRgb(hex));
}

/**
 * 精确对位简写（批 10k 遗漏修 + 七役扫描批扩面 + R08 ansi16 可缺省）：rgb
 * 主值 + 16 档覆写位（可缺省——缺省 = 16 档回退终端缺省前景，accent 专用形）。
 * 最近邻降采在低饱和蓝灰域系统性塌缩——高亮五键族（dark 板 4/5 键合流
 * ANSI 7）与非高亮同域塌缩键（七役扫描批：dark 板 tableRule → 0 黑零对比）
 * 照收。覆写值按「同键两板同色相族 + 互离 + 可见」人工定值：高亮五键
 * dark 9/6/8/12/13、light 1/4/8/12/5；非高亮键 dark tableRule→8（暗灰
 * 暗底可见）；R-3 行内色翻档——link/codeInline 由绿/蓝系迁 cyan 系（codex
 * 行内同构，16 档覆写位随迁 6；七役批注「codeInline→2 复绿」半句随批勘正）；
 * R08 三键——headingText dark 9 / light 1（codex 缺省主题 markup.heading 红系
 * ——最近邻落 7 亮灰塌缩故覆写）、listMarker dark 14 / light 6（markup.list
 * 青系——dark 最近邻亦塌缩 7）。
 */
function exact(hex: string, ansi16?: number): ExactColor {
  return ansi16 === undefined
    ? { rgb: rgbChannels(colorRgb(hex)) }
    : { rgb: rgbChannels(colorRgb(hex)), ansi16: ansiColor(ansi16) };
}

/**
 * 背景精确对位简写（R-3 批——diff bg 双键专用）：truecolor rgb 直出 +
 * 256 档 color256 直通覆写（22 绿暗底 / 52 红暗底——codex diff 静态定值，
 * 非最近邻降采）。16 档由 resolve 件 toDepthValue 专腿回退 undefined
 *（纯前景律——ExactBgColor 形语义位，不进本简写参数面）。
 */
function bgExact(hex: string, color256Idx: number): ExactBgColor {
  return { rgb: rgbChannels(colorRgb(hex)), color256: color256(color256Idx) };
}

/**
 * dark 板：accent = `#63A8F8` 精确色形（**R08 翻档——07 篇 L207 注**：对标
 * 来源 codex UI_ACCENT = ChatGPT Blue 200，tui/src/style.rs:27-30；256 档走
 * resolve 件「达标且感知最近」专腿；16 档 ansi16 缺省 = 回退终端缺省前景
 * ——R2 旧裁「dark 的 accent 沿 ANSI 6 cyan」自此不再适用）。真彩键取 GitHub
 * dark 系。
 */
export const DARK_PALETTE: BuiltinPalette = {
  id: 'dark',
  dark: true,
  colors: {
    accent: exact('#63A8F8'),
    text: undefined,
    secondary: rgb('#8b949e'),
    thinkingText: rgb('#94a3b8'),
    // 终端 ANSI 色板位全档直通（R82——07 篇 L207 批注「四键改终端 ANSI 色板位」：
    // GitHub 真彩定值 #3fb950 / #f85149 退役、16 档青色错位随销；diff 增删前景同值
    // ——status 消费位恒 bold 的样式律归 status-style 件工厂，本表只定色值）
    success: ansiColor(2),
    error: ansiColor(1),
    diffAdded: ansiColor(2),
    diffRemoved: ansiColor(1),
    // 引用块行级基础色（R-3 批）：green 档 exact 形、16 档覆写 2 暗绿（最近邻 #3fb950
    // 偏亮落 10——引用块行级大面积用暗绿档更克制；R82 四键翻档不涉本键）
    quoteText: exact('#3fb950', 2),
    // diff 行级全宽 bg 色带（R-3 批）：codex diff 静态定值——truecolor 直出 /
    // 256 档覆写 22·52 / 16 档 undefined 回退纯前景（resolve 件专腿）
    diffAddedBg: bgExact('#213a2b', 22),
    diffRemovedBg: bgExact('#4a221d', 52),
    // 非高亮塌缩键 16 档覆写（七役扫描批 A1——最近邻塌缩：tableRule 落 0 黑
    // 暗底零对比）；link/codeInline R-3 批迁 cyan 系（codex 行内同构——真彩源
    // #39c5cf、16 档覆写 14 亮青：恰为最近邻落点；R08 起 accent 不再占 16 档
    // 色位，「accent 色不入场」纪律在 16 档 dark 板改由 accent 缺席承载）；
    // thinkingText 维持最近邻（#94a3b8→7 亮灰：italic 属性位已可辨，不占覆写
    // 位——规范笔定裁）
    link: exact('#39c5cf', 14),
    tableRule: exact('#30363d', 8),
    codeInline: exact('#39c5cf', 14),
    // 高亮键族（GitHub dark 语法色系——keyword 红 / string 浅蓝 / comment 灰
    // / number 蓝青 / function 紫；五键 256 降采落点互离、16 档走精确对位覆写
    // 互离——最近邻在低饱和蓝灰域塌缩，见 exact 简写注）
    codeKeyword: exact('#ff7b72', 9),
    codeString: exact('#a5d6ff', 6),
    codeComment: exact('#8b949e', 8),
    codeNumber: exact('#79c0ff', 12),
    codeFunction: exact('#d2a8ff', 13),
    // R08 连带三键（07 篇 L207 注——markdown 正文配色语义键）：标题前景取
    // 对标来源 codex 缺省语法主题 markup.heading（catppuccin-mocha 红
    // #f38ba8；16 档最近邻落 7 亮灰塌缩 → 覆写 9 亮红）；无序标记取
    // markup.list（mocha 青 #94e2d5；最近邻亦塌缩 7 → 覆写 14 亮青）；有序
    // 标记 = LightBlue 终端色板位（codex ordered_list_marker 同构——SGR 94
    // 恒指终端色板位，两板同值全档直通）
    headingText: exact('#f38ba8', 9),
    listMarker: exact('#94e2d5', 14),
    listMarkerOrdered: ansiColor(12),
    // user 块背景带（界面美化役批⑦ R2 扩键注）：内置板无静态定值位——恒
    // undefined，值由 resolve 件按 OSC 11 探测背景动态混合（dark 白 12%）；R83
    // 起消费位收窄为 composer 染色块与 menu surface（历史 user 块改走
    // historyPromptBg）
    userMessageBg: undefined,
    // 历史 user 块背景带（R83 新键）：恒 undefined 由 resolve 件按真探测背景明暗
    // 动态混合（暗底白 16% / 亮底黑 2%——方向随探测背景），探测缺席色深回退带
    //（truecolor #444444 / 256 档 238 / 16 档无带）
    historyPromptBg: undefined,
    // 回退带前景（R83 新键）：内置板恒 undefined——仅 historyPromptBg 走探测缺席
    // 回退带时由 resolve 件同步产出（truecolor #EEEEEE / 256 档 255）
    userMessageText: undefined,
    // 警告前景（R82／R88 新键）：对标来源 codex warning_notice_style_for 暗底首选值
    // (196,167,103)；resolve 件专腿经 ensureContrast 按探测背景校正，ansi16 缺省 =
    // 16 档 undefined
    warning: exact('#c4a767'),
    // 工具卡卡面带（TUI 对标 Codex 五件批 C 件 R2——第二背景键）：同
    // userMessageBg 注——恒 undefined 由 resolve 件动态混合（dark 白 8%
    // 弱一档），探测缺席/16 档 = 无卡面带
    toolCardBg: undefined,
    // 弱存在感线（V-3 注⑨）：内置板 text 恒 undefined → 无混合基 → 键恒缺席
    //（消费位回退 tableRule / fg+dim 既有形）；值只在自定义板定义 text 时
    // 由 resolve 件动态现算——本键无静态定值位
    weakRule: undefined,
    // 选中行填充（TUI 对标 Codex 批 R29/spec-12）：同 userMessageBg 注——恒
    // undefined 由 resolve 件按探测背景与色域档动态产出（truecolor 对标来源
    // 填充色 / 256 档 xterm 真表最近邻降采（R82）/ 16 档与探测缺席 = 键缺席回退 inverse）
    selectionBg: undefined,
  },
};

/**
 * light 板：accent = `#1C64C8` 精确色形（**R08 翻档**：对标来源 codex
 * LIGHT_BG_ACCENT_RGB，style.rs:21——accent_color_for 按终端背景明暗二选一
 * 的亮底支；10g 定值「ANSI 4 blue 色板位直通」自此不再适用，16 档同 dark
 * 板回退终端缺省前景）。
 */
export const LIGHT_PALETTE: BuiltinPalette = {
  id: 'light',
  dark: false,
  colors: {
    accent: exact('#1C64C8'),
    text: undefined,
    secondary: rgb('#57606a'),
    thinkingText: rgb('#64748b'),
    // 终端 ANSI 色板位全档直通（R82——同 dark 板注；GitHub light 定值 #1a7f37 /
    // #cf222e 退役）
    success: ansiColor(2),
    error: ansiColor(1),
    diffAdded: ansiColor(2),
    diffRemoved: ansiColor(1),
    // 引用块行级基础色（R-3 批）：green 档 exact 形、16 档覆写 2 暗绿（R82 不涉）
    quoteText: exact('#1a7f37', 2),
    // diff 行级全宽 bg 色带（R-3 批）：亮板 codex 定值——256 档**分板**覆写
    // 194·224（R115 ① 勘正：原「与 dark 板同 22·52」只对 dark 板成立——
    // codex tui/src/diff_render.rs:73-76 LIGHT_256_*_LINE_BG_IDX；明暗差由
    // truecolor 主值承载的旧注随批退役）
    diffAddedBg: bgExact('#dafbe1', 194),
    diffRemovedBg: bgExact('#ffebe9', 224),
    // 非高亮塌缩键对位（七役扫描批 A1 + R-3 翻档）：link/codeInline 迁 cyan 系
    //（真彩源 #1b7c83 深青——亮底可见、16 档覆写 6）；tableRule 最近邻恰落 7
    // 亮灰（亮底表格线弱存在感正合真彩源 #d0d7de 意图）保留最近邻
    link: exact('#1b7c83', 6),
    tableRule: rgb('#d0d7de'),
    codeInline: exact('#1b7c83', 6),
    // 高亮键族（GitHub light 语法色系——与 dark 对位同键同语义；16 档走精确
    // 对位覆写 1/4/8/12/5——同色相族对板互离，见 exact 简写注）
    codeKeyword: exact('#cf222e', 1),
    codeString: exact('#0a3069', 4),
    codeComment: exact('#57606a', 8),
    codeNumber: exact('#0550ae', 12),
    codeFunction: exact('#8250df', 5),
    // R08 连带三键（同 dark 板注）：标题前景取 catppuccin-latte markup.heading
    // 红 #d20f39（16 档覆写 1 暗红——亮底可辨取暗变体，light 板覆写惯例）；
    // 无序标记取 latte markup.list 青 #148386（16 档覆写 6 青）；有序标记
    // LightBlue 色板位两板同值
    headingText: exact('#d20f39', 1),
    listMarker: exact('#148386', 6),
    listMarkerOrdered: ansiColor(12),
    // user 块背景带（同 dark 板注——light 档混合黑 4%，resolve 件动态产出；R83 起
    // 消费位收窄为 composer 染色块与 menu surface）
    userMessageBg: undefined,
    // 历史 user 块背景带（R83 新键——同 dark 板注；明暗随探测背景非板旗标）
    historyPromptBg: undefined,
    // 回退带前景（R83 新键——同 dark 板注）
    userMessageText: undefined,
    // 警告前景（R82／R88 新键）：codex warning_notice_style_for 亮底首选值
    // (139,98,20)——经 ensureContrast 校正，16 档 undefined
    warning: exact('#8b6214'),
    // 工具卡卡面带（同 dark 板注——light 档混合黑 3% 弱一档，resolve 件动态产出）
    toolCardBg: undefined,
    // 弱存在感线（V-3 注⑨，同 dark 板注——混合基缺席恒 undefined）
    weakRule: undefined,
    // 选中行填充（R29/spec-12，同 dark 板注——恒 undefined 由 resolve 件动态产出）
    selectionBg: undefined,
  },
};

/** 显式档 → 内置板（auto 档的裁定归探测件，不经本函数） */
export function builtinPalette(setting: 'dark' | 'light'): BuiltinPalette {
  return setting === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
}

/* ---------------- R115 ②：diff 行号槽派生定值（主题键面不扩键） ---------------- */

/** 亮板行号槽前景（codex LIGHT_TC_GUTTER_FG_RGB——diff_render.rs:70；16 档 ANSI 黑） */
const LIGHT_GUTTER_FG_TRUECOLOR = '#1f2328';
const LIGHT_GUTTER_FG_256 = 236;
/** 亮板行号槽 bg（增行 LIGHT_TC_ADD_NUM_BG_RGB #aceebb / 256 档 157；删行 #ffcecb / 217） */
const LIGHT_GUTTER_ADD_BG_TRUECOLOR = '#aceebb';
const LIGHT_GUTTER_DEL_BG_TRUECOLOR = '#ffcecb';
const LIGHT_GUTTER_ADD_BG_256 = 157;
const LIGHT_GUTTER_DEL_BG_256 = 217;

/**
 * diff 行号槽样式（R115 ② 落码句——07 篇 L207；对标来源 codex tui/src/
 * diff_render.rs:68-70、:77-79、:1255-1276 style_gutter_for）：
 * - **暗板**：行号槽 DIM（`style_gutter_dim`——任一 DiffLineType 同律；行 bg 在场
 *   并入槽 bg）；
 * - **亮板**：槽前景 `#1f2328`（256 档 236 / 16 档 ANSI 黑）+ 增删行槽 bg
 *   `#aceebb`／`#ffcecb`（256 档 157／217）；ctx 行无行 bg → 槽 bg 缺席；16 档
 *   行 bg 缺席腿槽 bg 同缺（`if line_style.bg.is_none() { gutter_style.bg = None }`）。
 * 主题键面不扩键——行号槽作 diffAddedBg／diffRemovedBg 派生定值随 bg 同降采链
 * （rowBg = 该行 bg 键解析值；undefined = 行 bg 缺席）。消费位 = 工具卡 diff 档
 * 行号槽（/diff 副屏不辖——L245 r-030 射界句）。
 */
export function diffGutterStyle(
  kind: 'add' | 'del' | 'ctx',
  theme: Pick<ResolvedTheme, 'dark' | 'depth'>,
  rowBg: ColorValue | undefined,
): CellStyle {
  if (theme.dark) {
    return rowBg === undefined ? { dim: true } : { dim: true, bg: rowBg };
  }
  const depth: ColorDepth = theme.depth;
  const fg: ColorValue =
    depth === 'truecolor'
      ? colorRgb(LIGHT_GUTTER_FG_TRUECOLOR)
      : depth === '256'
        ? color256(LIGHT_GUTTER_FG_256)
        : ansiColor(0);
  // 行 bg 缺席（16 档降采 / 板缺键）→ 槽 bg 同缺；ctx 行恒无槽 bg
  if (rowBg === undefined || kind === 'ctx') return { fg };
  const bg: ColorValue =
    depth === 'truecolor'
      ? colorRgb(kind === 'add' ? LIGHT_GUTTER_ADD_BG_TRUECOLOR : LIGHT_GUTTER_DEL_BG_TRUECOLOR)
      : color256(kind === 'add' ? LIGHT_GUTTER_ADD_BG_256 : LIGHT_GUTTER_DEL_BG_256);
  return { fg, bg };
}
