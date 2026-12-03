/**
 * 主题解析件（07 §4.1 引擎节件 3 R2——批 10g）。
 *
 * 色板 + 终端色域档 → ResolvedTheme：**构造期一次性降采**（渲染路径零降采
 * 开销——样式恒等比较不被降采抖动破坏；07 R2 降采语义条款的执法位）。
 * 降采算法单源 = contrast 件（truecolor→256 = xterm 真表 CIE76 感知最近邻
 * `nearestXterm256`〔R82 翻档——engine rgbTo256 量化段位法在主题层退役〕/
 * rgbTo16 最近邻）；AnsiColor 源值全档直通（终端色板位——尊重用户自定义色板）。
 *
 * 2026-12-02 TUI 对标 Codex 批 R08（07 篇 L207 翻档注）：accent 256 档改走
 * contrast 件「达标且感知最近」专腿（key 级——源值带 RGB 主值即适用；AnsiColor /
 * Color256 直通形不扩——R82 起该腿即 `ensureContrast(…, '256')`）；ExactColor.ansi16
 * 缺省 → 16 档键缺席（accent 回退终端缺省前景）；markdown 正文语义键三键
 * （headingText / listMarker / listMarkerOrdered）。
 * 2026-12-02 Wave 1b 冷读闸甲-1 / 甲-2 翻档：
 * - `selectionBg` 动态腿改读第四参真探测底 `contrastBg`（不受「自定义板缺
 *   userMessageBg 即关混合传值门」统辖）；
 * - `resolveTheme` 增第五参 `terminalFg`（OSC 10 探测前景）；truecolor 档
 *   `shimmer` 恒定值——基色优先序 = 主题 `text` 可展值 → `terminalFg` → 中性
 *   常量 `(128,128,128)`，高光端 = 第四参真探测底 → `(255,255,255)`（对标来源
 *   codex tui/src/shimmer.rs:39-40 同款回退）；非 truecolor 档维持 undefined。
 * 2026-12-03 TUI 对标 Codex 批 3c 规范先行（R82 / R83——07 篇 L207 批注）：
 * - `warning` 键专腿：源值 RGB 主值经 `ensureContrast` 按真探测底校正，16 档缺席；
 * - `historyPromptBg` 新键：按真探测底明暗混白 16% / 黑 2%，探测缺席色深回退带
 *   （truecolor `#444444` / 256 档 238）并同步产 `userMessageText` 回退前景
 *   （`#EEEEEE` / 255），16 档无带；自定义板仅带 userMessageBg 缺本键 → 同位值。
 */
import {
  color256,
  colorRgbOf,
  rgbChannels,
  rgbTo16,
  rgbTo256,
  type AnsiColor,
  type Color256,
  type ColorValue,
  type RgbChannels,
} from '../../engine/index.js';
import { blendRgb, contrastRatio, ensureContrast, nearestXterm256, xterm256Rgb } from './contrast.js';
import { DARK_PALETTE, type ThemeBoard } from './palette.js';
import { isDarkBackground } from './detect.js';
import {
  SEMANTIC_KEYS,
  type ExactBgColor,
  type ExactColor,
  type SemanticKey,
  type SemanticPalette,
} from './semantic.js';

/** 终端色域三档（探测归 detect 件——truecolor / 256 / 16） */
export type ColorDepth = 'truecolor' | '256' | '16';

/**
 * 解析后主题（消费者唯一注入面）：语义键全键位已定值（text 可 undefined =
 * 终端缺省前景）。**冻结对象**——probe 换装走整体换引用（setTheme 幂等替换），
 * 不在原对象上改值（渲染中途主题漂移不可见）。
 */
export interface ResolvedTheme {
  /** 解析时的色域档（降采依据——观测面） */
  readonly depth: ColorDepth;
  /** 暗底板旗标（板 id 单源——探测件裁定 auto 档用） */
  readonly dark: boolean;
  /**
   * 焦点指示色（R08——**16 档合法 undefined** = 终端缺省前景 Reset，不硬映射
   * ANSI 色位）：truecolor 精确主值 / 256 档达标感知最近 / 16 档缺席。消费
   * 位样式律见 semantic 件 accent 条（焦点/选中形自带 bold = Reset + bold；
   * 纯着色形 = Reset 无 bold）。类型变更影响面：原非可选键位 → 可选，直取
   * 赋 `ColorValue` 局部变量的消费位须改收 undefined（transcript 件两处）。
   */
  readonly accent: ColorValue | undefined;
  readonly text: ColorValue | undefined;
  readonly secondary: ColorValue;
  readonly thinkingText: ColorValue;
  readonly success: ColorValue;
  readonly error: ColorValue;
  readonly diffAdded: ColorValue;
  readonly diffRemoved: ColorValue;
  /**
   * 引用块行级基础色（R-3 批——markdown blockquote 整行 green 档；行内样式
   * 叠加非整行覆盖——消费位 block-rows quote 支路）。
   */
  readonly quoteText: ColorValue;
  /**
   * diff 行级全宽 bg 色带双键（R-3 批——codex diff 静态定值非探测族）：
   * ExactBgColor 形降深——truecolor rgb 直出 / 256 档 color256 覆写 / 16 档
   * undefined 回退纯前景（低档位宁可无带不错色；词级 diffAdded/diffRemoved
   * 前景恒在，色带缺席不损语义）。
   */
  readonly diffAddedBg: ColorValue | undefined;
  readonly diffRemovedBg: ColorValue | undefined;
  readonly link: ColorValue;
  readonly tableRule: ColorValue;
  readonly codeInline: ColorValue;
  /** 高亮键族五键（批 10h——keyword/string/comment/number/function） */
  readonly codeKeyword: ColorValue;
  readonly codeString: ColorValue;
  readonly codeComment: ColorValue;
  readonly codeNumber: ColorValue;
  readonly codeFunction: ColorValue;
  /**
   * R08 连带三键（07 篇 L207 注——markdown 正文配色语义键；消费位 block-rows
   * 标题/列表标记支路）：headingText 标题前景（# 前缀与正文同染）、listMarker
   * 无序标记 `- ` 前景、listMarkerOrdered 有序标记 `N. ` 前景（内置板 =
   * LightBlue 色板位全档直通）。
   */
  readonly headingText: ColorValue;
  readonly listMarker: ColorValue;
  readonly listMarkerOrdered: ColorValue;
  /**
   * composer 染色块 / menu surface 背景带（界面美化役批⑦ R2 扩键注——首个背景
   * 键；R83 起消费位收窄——历史 user 块改走 historyPromptBg）：undefined = 无
   * 背景（探测失败/缺席、16 档降采、自定义板缺本键三形同落本位）。
   */
  readonly userMessageBg: ColorValue | undefined;
  /**
   * 历史 user 块背景带（R83 新键——对标来源 codex history_prompt_style）：真探测底
   * 在场按其明暗混白 16% / 黑 2%；探测缺席色深回退带（truecolor `#444444` / 256
   * 档 238——「带恒在」）；16 档 undefined（无带）。自定义板显式带本键 → 板值优先、
   * 仅带 userMessageBg 缺本键 → userMessageBg 同位值（可能 undefined）。消费位 =
   * transcript 件 user 块。
   */
  readonly historyPromptBg: ColorValue | undefined;
  /**
   * 历史 user 块背景带上的前景（R83 新键）：仅 historyPromptBg 走探测缺席回退带
   * 时有值（truecolor `#EEEEEE` / 256 档 255）；混合带在场 / 16 档 / 自定义板显式
   * 带本键以外情形 = undefined（终端缺省前景）。
   */
  readonly userMessageText: ColorValue | undefined;
  /**
   * 警告前景（R82／R88 新键——notify warn 档 / 重试态③原因段借键）：源值经
   * `ensureContrast` 按真探测底校正——truecolor 达标直出 / 不足端点搜索；256 档
   * 滤后感知最近；探测缺席首选色按档直出；**16 档 undefined**（消费位回退 error
   * 键或零着色——色域档降级非退场）。
   */
  readonly warning: ColorValue | undefined;
  /**
   * 工具卡卡面背景带（TUI 对标 Codex 五件批 C 件 R2——第二背景键）：undefined
   * = 无卡面带（探测缺席、16 档降采、自定义板缺本键——回退形与 userMessageBg
   * 同律；消费位 tool-card 件整卡铺底、前景律全维持）。
   */
  readonly toolCardBg: ColorValue | undefined;
  /**
   * 弱存在感线（V-3 注⑨——回合记账分隔线/表格线/面板分段线三线族通用）：
   * undefined = 键缺席（板显式带值之外——混合基缺席〔text undefined 或色板
   * 位不可知〕/ 探测缺席 / 16 档 / 亮底对比不足四形），消费位回退 tableRule
   * 或 fg+dim 既有形。
   */
  readonly weakRule: ColorValue | undefined;
  /**
   * 选中行填充（TUI 对标 Codex 批 R29/spec-12——第三动态键）：弹层 / 选单
   * 选中行整行底色。truecolor = 对标来源填充色（暗底 Blue 200 / 亮底 Blue 100，
   * 与底色对比不足 1.25 换另一档）、256 档真表最近邻降采（R82 起 nearestXterm256
   * ——Blue 200 → 75 / Blue 100 → 153 落点不变）；undefined = 键
   * 缺席（探测缺席 / 16 档——消费位回退 inverse + bold）。判据读**真探测底**
   * （第四参——Wave 1b 冷读闸甲-2：自定义板缺 userMessageBg 不再使其缺席）。
   */
  readonly selectionBg: ColorValue | undefined;
  /**
   * 忙指示扫光混色对（挖掘 35 轮 B0+B3——非语义计算键，同 depth/dark 位：
   * 板不可覆写、增键不动 SEMANTIC_KEYS）：**truecolor 档恒定值**（Wave 1b
   * 冷读闸甲-1——R21 缺省微光形在内置板下可达）：`base` = 主题 text 可展值 →
   * 探测前景 → 中性常量 (128,128,128)、`highlight` = 真探测底 → 常量
   * (255,255,255)；非 truecolor 档 undefined。供通用扫光消费位（bullet 活动
   * 指示与历史加载占位行）承接回退链。
   */
  readonly shimmer: { readonly base: RgbChannels; readonly highlight: RgbChannels } | undefined;
  /**
   * 忙态 header 词 `summary_shimmer` 混色对（R77——07 篇 L271 批注，对标来源
   * summary_shimmer.rs:43-47；非语义计算键，不动 SEMANTIC_KEYS）：不吃通用中性
   * 回退常量——仅当 `depth === 'truecolor'` ∧ 前景基色（主题 text 可展值 → OSC 10
   * 探测前景）在场 ∧ 真探测底 `contrastBg` 在场时定值；任一缺席（如显式内置档不发
   * OSC 10 / 终端不答 / 非 truecolor）→ undefined，消费位整段退静态 dim（避免
   * 暗底无探测下以中性常量混色出现反色暗带）。
   */
  readonly summaryShimmer: { readonly base: RgbChannels; readonly highlight: RgbChannels } | undefined;
}

/** shimmer 中性基色（探测与主题 text 双缺席——对标来源 shimmer.rs:39 `unwrap_or((128,128,128))`） */
const SHIMMER_NEUTRAL_BASE: RgbChannels = { r: 128, g: 128, b: 128 };
/** shimmer 缺省高光（探测底缺席——对标来源 shimmer.rs:40 `unwrap_or((255,255,255))`） */
const SHIMMER_NEUTRAL_HIGHLIGHT: RgbChannels = { r: 255, g: 255, b: 255 };

/**
 * 单键源值降采：undefined / AnsiColor（0-15）直通；Color256（16-255）
 * truecolor/256 档直通、16 档展开回真彩走 rgbTo16 单源最近邻；ExactColor
 * 16 档走覆写位（ansi16 缺省 → undefined——R08 accent / R82 warning 16 档回退终端
 * 缺省前景；256 档最近邻对 accent、warning 两键随后被 resolveTheme 专腿经
 * ensureContrast 覆写）；ExactBgColor 16 档回退 undefined（R-3 批——diff bg 纯前景
 * 律）；RgbChannels 与 ExactColor.rgb 主值按档降采——**256 档 = xterm 真表 CIE76
 * 最近邻**（R82 翻档——原 engine rgbTo256 量化段位法退役）。
 */
function toDepthValue(
  value: RgbChannels | AnsiColor | Color256 | ExactColor | ExactBgColor | undefined,
  depth: ColorDepth,
): ColorValue | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'number') {
    // 数值色双 brand 运行时同形：0-15 = 终端色板位全档直通；≥16 = 256 索引
    //（truecolor/256 档 38;5;n 两档同受支持直通；16 档须降采）
    if (value <= 15 || depth !== '16') return value;
    return rgbTo16(xterm256Rgb(value as Color256));
  }
  if ('rgb' in value) {
    // 包裹形（ExactColor / ExactBgColor 共带 rgb 主值位）——ansi16 可缺省后不可用
    // 'ansi16' in 判别（单键 {rgb} 形会漏判）；以 color256 位分背景形
    if ('color256' in value) {
      // 背景精确对位形（R-3 批）：truecolor rgb 直出 / 256 color256 直通（覆写
      // 位非最近邻）/ 16 档 undefined 回退纯前景（低档位宁可无带不错色）
      if (depth === '16') return undefined;
      return depth === '256' ? value.color256 : colorRgbOf(value.rgb.r, value.rgb.g, value.rgb.b);
    }
    // 精确对位形：rgb 主值两档照常（truecolor 直出 / 256 真表最近邻）、16 档覆写
    // 位（可缺省——缺省即键缺席，accent R08 / warning R82 回退形）
    if (depth === '16') return value.ansi16;
    return depth === '256' ? nearestXterm256(value.rgb) : colorRgbOf(value.rgb.r, value.rgb.g, value.rgb.b);
  }
  switch (depth) {
    case 'truecolor':
      return colorRgbOf(value.r, value.g, value.b);
    case '256':
      return nearestXterm256(value);
    case '16':
      return rgbTo16(value);
  }
}

/**
 * user 块 composer / menu surface 背景带混合（界面美化役批⑦ R2 扩键注——theme 侧
 * 纯函数，backend 只传探测值）：终端背景与板档决定混合方向——dark 板混白 12%
 * alpha（每通道 c + 0.12 × (255 − c)）、light 板混黑 4%（c × 0.96）。逐通道四舍五入。
 * R83 起本混合只供 userMessageBg（composer 染色块 / menu surface）——历史 user 块
 * 走 blendHistoryPromptBg。
 */
function blendUserMessageBg(bg: RgbChannels, dark: boolean): RgbChannels {
  return dark
    ? {
        r: Math.round(bg.r + 0.12 * (255 - bg.r)),
        g: Math.round(bg.g + 0.12 * (255 - bg.g)),
        b: Math.round(bg.b + 0.12 * (255 - bg.b)),
      }
    : { r: Math.round(bg.r * 0.96), g: Math.round(bg.g * 0.96), b: Math.round(bg.b * 0.96) };
}

/**
 * 历史 user 块背景带混合（R83——对标来源 codex history_prompt_style，style.rs:103-113；
 * theme 侧纯函数）：**明暗随探测背景**（isDarkBackground——不取板旗标：用户强制
 * dark 板配亮终端时带仍对该亮底可见）——暗底混白 16% alpha（每通道
 * c + 0.16 × (255 − c)）、亮底混黑 2%（c × 0.98）。逐通道四舍五入（与
 * blendUserMessageBg 同惯例——裁决锁 bg (18,20,30) → (56,58,66) 同值；codex blend
 * 截整形在此例差 1 级，属同族近似、不另立第二混合律）。
 */
function blendHistoryPromptBg(bg: RgbChannels): RgbChannels {
  return isDarkBackground(bg)
    ? {
        r: Math.round(bg.r + 0.16 * (255 - bg.r)),
        g: Math.round(bg.g + 0.16 * (255 - bg.g)),
        b: Math.round(bg.b + 0.16 * (255 - bg.b)),
      }
    : { r: Math.round(bg.r * 0.98), g: Math.round(bg.g * 0.98), b: Math.round(bg.b * 0.98) };
}

/**
 * 历史 user 块探测缺席回退带（R83「带恒在」——对标来源 codex history_prompt_fallback，
 * style.rs:115-127：两灰是 xterm 扩展板精确表位、对比 8.4:1）：truecolor bg
 * `#444444` (68,68,68) + fg `#EEEEEE` (238,238,238)；256 档 bg 238 + fg 255；16 档
 * 无带（Reset——终端自有色板）。
 */
const HISTORY_PROMPT_FALLBACK_TRUECOLOR_BG: RgbChannels = { r: 68, g: 68, b: 68 };
const HISTORY_PROMPT_FALLBACK_TRUECOLOR_FG: RgbChannels = { r: 238, g: 238, b: 238 };
const HISTORY_PROMPT_FALLBACK_256_BG = 238;
const HISTORY_PROMPT_FALLBACK_256_FG = 255;

/**
 * 工具卡卡面混合（TUI 对标 Codex 五件批 C 件 R2——第二背景键，theme 侧纯
 * 函数）：与 blendUserMessageBg 同构、强度弱一档——dark 板混白 8% alpha
 * （每通道 c + 0.08 × (255 − c)）、light 板混黑 3%（c × 0.97）。弱一档判
 * 据：卡面是密集块面（卡头+卡体整卡铺底），同档带与 user 块并置时层级不可
 * 辨。逐通道四舍五入。
 */
function blendToolCardBg(bg: RgbChannels, dark: boolean): RgbChannels {
  return dark
    ? {
        r: Math.round(bg.r + 0.08 * (255 - bg.r)),
        g: Math.round(bg.g + 0.08 * (255 - bg.g)),
        b: Math.round(bg.b + 0.08 * (255 - bg.b)),
      }
    : { r: Math.round(bg.r * 0.97), g: Math.round(bg.g * 0.97), b: Math.round(bg.b * 0.97) };
}

/**
 * 弱存在感线混合（V-3 注⑨②——theme 侧纯函数）：主题 fg @ 20% alpha 混探测
 * bg，逐通道 round(fg×0.2 + bg×0.8)——量级对齐 userMessageBg 白 12% 形（线
 * 比带更弱：前景占比更低）。
 */
function blendWeakRule(fg: RgbChannels, bg: RgbChannels): RgbChannels {
  return {
    r: Math.round(fg.r * 0.2 + bg.r * 0.8),
    g: Math.round(fg.g * 0.2 + bg.g * 0.8),
    b: Math.round(fg.b * 0.2 + bg.b * 0.8),
  };
}

/**
 * 弱线可见性判据（V-3 注⑨⑤亮底安全——判据定值）：混合产色与背景逐通道差
 * 绝对值的均值 < 8（0-255 域 ~3%）→ 视为对比不足，键缺席（消费位回退
 * fg+dim 既有形——dim 属性位在任意底上可见，不依赖色差）。
 */
function weakRuleVisible(blend: RgbChannels, bg: RgbChannels): boolean {
  const meanDelta = (Math.abs(blend.r - bg.r) + Math.abs(blend.g - bg.g) + Math.abs(blend.b - bg.b)) / 3;
  return meanDelta >= 8;
}

/**
 * 选中行填充对色（TUI 对标 Codex 批 R29/spec-12——对标来源 codex tui/src/style.rs
 * CHATGPT_BLUE_200 / CHATGPT_BLUE_100 定值）：暗底取 Blue 200、亮底取 Blue 100
 *（「微妙填充不得消失在同色系蓝画布上」——与底色对比不足时互换，见下）。
 */
const SELECTION_FILL_DARK: RgbChannels = { r: 0x63, g: 0xa8, b: 0xf8 }; // #63A8F8
const SELECTION_FILL_LIGHT: RgbChannels = { r: 0xa4, g: 0xcd, b: 0xfb }; // #A4CDFB

/** 填充换档阈值（codex contrast.rs selection_style：ratio(fill, bg) < 1.25 换另一档） */
const SELECTION_FILL_MIN_RATIO = 1.25;

/**
 * 选中填充取色（theme 侧纯函数）：按探测背景明暗取首选档；与底色对比不足
 * 1.25 时换另一档（且仅另一档对比更高时换——codex「换档不得更差」同构）。
 * 明暗**只随探测背景**（codex is_light(background) 同构——不取板旗标：用户
 * 强制 dark 板配亮终端时，填充须对该亮底可见）；判据 = detect 件 isDarkBackground
 *（R82 起 = 黑／白端点对比比裁定——主题层明暗裁定单源；与 codex YIQ > 128 阈值
 * 在中间调上可能分档，属同族判据的有意偏离：不另立第二判据）。对比度 = contrast
 * 件 contrastRatio（R82 起单源）。
 */
function selectionFillFor(bg: RgbChannels): RgbChannels {
  const dark = isDarkBackground(bg);
  const preferred = dark ? SELECTION_FILL_DARK : SELECTION_FILL_LIGHT;
  const alternate = dark ? SELECTION_FILL_LIGHT : SELECTION_FILL_DARK;
  const preferredRatio = contrastRatio(preferred, bg);
  if (preferredRatio < SELECTION_FILL_MIN_RATIO && contrastRatio(alternate, bg) > preferredRatio) {
    return alternate;
  }
  return preferred;
}

/**
 * 选中行缺省前景首选色（对标来源 codex contrast.rs selection_style：fg (0,0,46)
 * 深藏青）——填充底上的文字色首选，经对比校正后落格。
 */
const SELECTION_FG_PREFERRED: RgbChannels = { r: 0, g: 0, b: 46 };

/** 文字最小对比度（codex contrast.rs MIN_TEXT_CONTRAST = 4.5——WCAG AA 正文档） */
const SELECTION_FG_MIN_CONTRAST = 4.5;

/**
 * 选中填充上的缺省前景（TUI 对标 Codex 批 R29/spec-12——「前景取其上可读色」；
 * theme 侧纯函数，非语义计算键：由 selectionBg 派生、板不可覆写）：首选深藏青
 * (0,0,46)，对比 ≥ 4.5 直出；不足时向对比更高的黑 / 白端点线性搜索首个达标
 * 混色（codex foreground TrueColor 分支同构）。
 * - truecolor 填充 → 真彩直出；
 * - 256 索引填充 → 首选色经 rgbTo256 单源量化后对比达标即取之（保深色相）；
 *   不足则取对比更高的黑 / 白端点量化（codex Ansi256 分支取「达标集内感知
 *   最近邻」——同族近似：端点量化产物中性恒可读，免另立 Lab 距离判据）；
 * - 16 色板位填充 / 不可解析 → undefined（终端缺省前景——用户自定义 ANSI 色板
 *   保留终端缺省，codex「unknown capabilities retain default foreground」同义）。
 * R82 批 ensureContrast 已落，但选中行前景迁移归 R40（裁决「选中行前景（R40 后）」
 * ——本函数量化形与字节锁本批维持不动）。
 */
export function selectionFgOn(bg: ColorValue | undefined): ColorValue | undefined {
  if (bg === undefined) return undefined;
  let bgRgb: RgbChannels;
  let depth: ColorDepth;
  if (typeof bg === 'number') {
    if (bg <= 15) return undefined; // 色板位——RGB 随终端用户配置不可知
    bgRgb = xterm256Rgb(bg as Color256);
    depth = '256';
  } else {
    bgRgb = rgbChannels(bg);
    depth = 'truecolor';
  }
  const ratio = (c: RgbChannels): number => contrastRatio(c, bgRgb);
  // 端点选取：黑 / 白中与填充底对比更高者（校正不足时的落点基）
  const black = { r: 0, g: 0, b: 0 };
  const white = { r: 255, g: 255, b: 255 };
  const endpoint = ratio(black) >= ratio(white) ? black : white;
  if (depth === '256') {
    // 首选色单源量化（保深色相——两档对标填充上落 16 黑、对比达标）；不达标
    // 落端点量化
    const quantized = rgbTo256(SELECTION_FG_PREFERRED);
    return ratio(xterm256Rgb(quantized)) >= SELECTION_FG_MIN_CONTRAST ? quantized : rgbTo256(endpoint);
  }
  if (ratio(SELECTION_FG_PREFERRED) >= SELECTION_FG_MIN_CONTRAST) {
    return toDepthValue(SELECTION_FG_PREFERRED, depth);
  }
  // 向首选色混合搜索首个达标（有界 255 步——保留首选色相的尽可能多成分）；
  // 全不达标落端点
  for (let step = 1; step <= 255; step++) {
    const candidate = blendRgb(endpoint, SELECTION_FG_PREFERRED, step / 255);
    if (ratio(candidate) >= SELECTION_FG_MIN_CONTRAST) return toDepthValue(candidate, depth);
  }
  return toDepthValue(endpoint, depth);
}

/**
 * 混合基通道展开（V-3 注⑨②）：text 源值 → 可参与混合的 RGB 通道。RgbChannels
 * 直取 / 两种包裹形（ExactColor / ExactBgColor）取 rgb 主值 / Color256 经
 * xterm256Rgb 展开；undefined 与 AnsiColor（0-15 色板位——RGB 随终端用户配置
 * 不可知）→ 无混合基（键缺席，不猜未知 fg）。
 */
function textRgbOf(value: SemanticPalette['text']): RgbChannels | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'number') {
    // 数值色双 brand 运行时同形：0-15 色板位不可知；≥16 = 256 索引可展开
    return value <= 15 ? undefined : xterm256Rgb(value as Color256);
  }
  if ('rgb' in value) return value.rgb; // 包裹形（精确对位 / 背景精确对位）——rgb 主值即混合基
  return value;
}

/**
 * RGB 主值提取（R08 accent 256 档专腿 + R82 warning 对比校正腿共用的 key 级
 * 规则：源值带 RGB 主值即走 contrast 件）：RgbChannels 直取 / 两种包裹形取 rgb
 * 主值；数值色（AnsiColor 终端色板位 / Color256 显式索引）= 用户显式选色——尊重
 * 不扩、直通维持遍历腿产物；缺席同 undefined。
 */
function rgbMainOf(
  value: RgbChannels | ExactColor | ExactBgColor | AnsiColor | Color256 | undefined,
): RgbChannels | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'number') return undefined;
  if ('rgb' in value) return value.rgb;
  return value;
}

/**
 * 色板 + 色域档 → ResolvedTheme（构造期一次降采、全键冻结）。
 * 入参形 = ThemeBoard（内置板与自定义板共形——自定义板由 custom 件合成：
 * 基板同位键 + 文件键级覆盖）。键遍历单源 = SEMANTIC_KEYS 表——增键动
 * semantic/palette/本件 interface 三处（遍历零改）。完整性契约：SEMANTIC_KEYS
 * 覆盖 ResolvedTheme 全部语义键（semantic 件头注两处清单同步义务）——编译器
 * 不核此约束，越键漏值属编程错、fail-loud 于消费。
 *
 * `terminalBg`（OSC 11 探测背景——界面美化役批⑦ R2 扩键注）喂**背景混合键族**
 * 的混合腿：userMessageBg（板缺本键 + 探测在场 + 非 16 档 → 按板档混合；16 档
 * 降采回退 undefined——背景带真彩近似混色不降采对位，低档位宁可无带不可错
 * 色；自定义板显式带本键值则板值优先）、toolCardBg（五件批 C 件 R2——第二
 * 背景键同构腿，强度弱一档）与 weakRule（V-3 注⑨——板缺本键 + 主题 fg 可
 * 展 + 探测在场 + 非 16 档 → fg @ 20% alpha 现算，走 toDepthValue 与
 * userMessageBg 同链降深；对比不足键缺席）。
 *
 * `contrastBg`（R08——accent 256 档对比取色的背景参考；Wave 1b 冷读闸甲-2 起
 * 兼 selectionBg 与 shimmer 高光的真探测底；R82 / R83 起兼 warning 对比校正与
 * historyPromptBg 明暗混合的真探测底）：缺省同 `terminalBg`；backend 位在混合门
 * 关（自定义板缺 bg 键）时仍可经本参喂真探测底——本参只读背景值，**不受「探测
 * 传值门」统辖**。selectionBg（R29/spec-12——板缺本键 + 本参在场 + 非 16 档 → 按
 * 背景明暗取对标来源填充色、对比不足 1.25 换档，同链降深；16 档 / 本参缺席 = 键
 * 缺席回退 inverse）。
 *
 * `terminalFg`（Wave 1b 冷读闸甲-1——OSC 10 探测前景）：shimmer 基色的第二
 * 优先源（主题 text 可展值 → 本参 → 中性常量）；真彩档 shimmer 恒定值（高光
 * 端 = `contrastBg` → 常量），非真彩档 undefined。
 */
export function resolveTheme(
  board: ThemeBoard,
  depth: ColorDepth,
  terminalBg?: RgbChannels,
  contrastBg: RgbChannels | undefined = terminalBg,
  terminalFg?: RgbChannels,
): ResolvedTheme {
  const colors = {} as Record<SemanticKey, ColorValue | undefined>;
  for (const key of SEMANTIC_KEYS) {
    colors[key] = toDepthValue(board.colors[key], depth);
  }
  // accent 256 档专腿（R08——07 篇 L207 注「256 档取达标且感知最近色」；R82 起
  // 即 ensureContrast 的 256 分支）：源值带 RGB 主值 → contrast 件重算（覆写遍历腿
  // 的最近邻降采——探测底在场时加对比滤）；色板位直通形与缺席维持遍历腿产物。
  // 候选全不达标 → undefined（Reset 语义）。truecolor / 16 档不经本腿（主值直出 /
  // ansi16 缺省位——R08 注未取 codex truecolor 有界搜索支）
  if (depth === '256') {
    const accentRgb = rgbMainOf(board.colors.accent);
    if (accentRgb !== undefined) colors.accent = ensureContrast(accentRgb, contrastBg, '256');
  }
  // warning 对比校正腿（R82——07 篇 L207 批注「经 ensureContrast」）：源值带 RGB
  // 主值 → 按真探测底校正（truecolor 达标直出 / 不足端点搜索；256 档滤后感知
  // 最近；探测缺席首选色按档直出）；16 档维持遍历腿产物（ansi16 缺省 = undefined
  // ——Reset）。显式数值色（色板位 / 256 索引）= 用户显式选色直通不扩
  if (depth !== '16') {
    const warningRgb = rgbMainOf(board.colors.warning);
    if (warningRgb !== undefined) colors.warning = ensureContrast(warningRgb, contrastBg, depth);
  }
  // userMessageBg 动态混合腿（背景键族——表驱动遍历后的特例单写位）：
  // 板缺本键 + 探测背景在场 + 非 16 档 → 按板档混合产出；否则维持 undefined。
  // R83 起本腿只供 composer 染色块 / menu surface（历史 user 块走下腿）
  if (board.colors.userMessageBg === undefined && terminalBg !== undefined && depth !== '16') {
    colors.userMessageBg = toDepthValue(blendUserMessageBg(terminalBg, board.dark), depth);
  }
  // historyPromptBg 动态混合腿 + 探测缺席回退带（R83——07 篇 L207 批注「两键
  // 分立」+ L196 批注「带恒在（16 档与 Unknown 除外）」）：① 板显式带本键 → 主
  // 遍历腿产物优先；② 板仅带 userMessageBg（自定义板旧形）→ 回退其同位值；③ 真
  // 探测底（contrastBg——不受混合传值门统辖）在场 + 非 16 档 → 按探测背景明暗混
  // 白 16% / 黑 2%；④ 其余非 16 档（探测缺席 / 混合门关）→ 色深回退带并同步产
  // userMessageText 回退前景（板显式带该键则板值优先）；16 档无带。
  if (board.colors.historyPromptBg === undefined) {
    if (board.colors.userMessageBg !== undefined) {
      colors.historyPromptBg = colors.userMessageBg;
    } else if (contrastBg !== undefined && depth !== '16') {
      colors.historyPromptBg = toDepthValue(blendHistoryPromptBg(contrastBg), depth);
    } else if (depth === 'truecolor') {
      colors.historyPromptBg = colorRgbOf(
        HISTORY_PROMPT_FALLBACK_TRUECOLOR_BG.r,
        HISTORY_PROMPT_FALLBACK_TRUECOLOR_BG.g,
        HISTORY_PROMPT_FALLBACK_TRUECOLOR_BG.b,
      );
      if (board.colors.userMessageText === undefined) {
        colors.userMessageText = colorRgbOf(
          HISTORY_PROMPT_FALLBACK_TRUECOLOR_FG.r,
          HISTORY_PROMPT_FALLBACK_TRUECOLOR_FG.g,
          HISTORY_PROMPT_FALLBACK_TRUECOLOR_FG.b,
        );
      }
    } else if (depth === '256') {
      colors.historyPromptBg = color256(HISTORY_PROMPT_FALLBACK_256_BG);
      if (board.colors.userMessageText === undefined) colors.userMessageText = color256(HISTORY_PROMPT_FALLBACK_256_FG);
    }
  }
  // toolCardBg 动态混合腿（五件批 C 件 R2——第二背景键同构腿）：供血同门
  //（探测传值门单源——门开后本腿随行；显式带键则板值在主遍历腿已解析优先）
  if (board.colors.toolCardBg === undefined && terminalBg !== undefined && depth !== '16') {
    colors.toolCardBg = toDepthValue(blendToolCardBg(terminalBg, board.dark), depth);
  }
  // weakRule 动态混合腿（V-3 注⑨——第二个特例单写位）：板缺本键 + 主题 fg
  // 可展（text 直值/256 展开/ExactColor 主值——色板位与缺席同无基）+ 探测
  // 背景 + 非 16 档 → 混合现算；对比不足（亮底安全判据）维持 undefined
  if (board.colors.weakRule === undefined && depth !== '16' && terminalBg !== undefined) {
    const fg = textRgbOf(board.colors.text);
    if (fg !== undefined) {
      const blend = blendWeakRule(fg, terminalBg);
      if (weakRuleVisible(blend, terminalBg)) colors.weakRule = toDepthValue(blend, depth);
    }
  }
  // selectionBg 动态取色腿（TUI 对标 Codex 批 R29/spec-12——第四个特例单写位）：
  // 板缺本键 + 真探测底（contrastBg——甲-2：不受混合传值门统辖）在场 + 非 16 档
  // → 按背景明暗取对标来源填充色（对比不足 1.25 换档）走 toDepthValue 与
  // userMessageBg 同链降深；16 档 / 探测缺席维持 undefined（消费位回退 inverse +
  // bold——codex selection_style fallback 分支同构）。自定义板显式带键则板值在
  // 主遍历腿已解析优先。
  if (board.colors.selectionBg === undefined && contrastBg !== undefined && depth !== '16') {
    colors.selectionBg = toDepthValue(selectionFillFor(contrastBg), depth);
  }
  // shimmer 混色对腿（挖掘 35 轮 B0+B3——甲-1 起真彩档恒定值）：基色优先序 =
  // 主题 text 可展值 → 探测前景 terminalFg → 中性常量；高光端 = 真探测底
  // contrastBg → 常量（codex blend 同向：带内字素向终端底色迁移）；非真彩档缺席
  const summaryBase = textRgbOf(board.colors.text) ?? terminalFg;
  const shimmerBase = summaryBase ?? SHIMMER_NEUTRAL_BASE;
  const shimmer =
    depth === 'truecolor' ? { base: shimmerBase, highlight: contrastBg ?? SHIMMER_NEUTRAL_HIGHLIGHT } : undefined;
  // summary_shimmer 混色对腿（R77——07 篇 L271）：仅前景基色与真探测底双齐且真彩档
  // 才定值，缺任一即 undefined 令忙态 header 整段退静态 dim（不吃中性常量免暗底反色）
  const summaryShimmer =
    depth === 'truecolor' && summaryBase !== undefined && contrastBg !== undefined
      ? { base: summaryBase, highlight: contrastBg }
      : undefined;
  return Object.freeze({ depth, dark: board.dark, ...colors, shimmer, summaryShimmer }) as ResolvedTheme;
}

/**
 * 缺省主题（组件构造的无注入回退位 = dark 板 16 色档）：accent 缺席 = 终端
 * 缺省前景（R08——16 档回退 Reset，不硬映射 ANSI 色位；批 10g「ANSI 6 字节
 * 同源」锚随 R08 翻档退役）。焦点/选中形消费位自带 bold 保可辨。
 */
export const DEFAULT_THEME: ResolvedTheme = resolveTheme(DARK_PALETTE, '16');
