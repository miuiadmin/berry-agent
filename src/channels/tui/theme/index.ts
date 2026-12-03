/**
 * TUI 主题面聚合（07 §4.1 引擎节件 3 R2——批 10g 目录化：原单文件 theme.ts
 * 拆六件——语义键 / 色板 / 解析 / 探测 / 会话区分色 / 自定义文件；R08 批增
 * 第七件 contrast——accent 256 档对比取色纯函数；R82 批扩为色彩基元件（xterm
 * 真表 / 最近邻降采 / ensureContrast / readableColorOn）并增第八件 status-style
 * ——状态着色三档单源工厂）。
 *
 * 消费纪律：组件**只认 ResolvedTheme**（构造注入 + setTheme 换装），源色板
 * 与降采不进组件；accent 载体清单见 semantic 件头注（16 档 accent 合法缺席
 * ——消费位须容 undefined：焦点/选中形自带 bold、纯着色形 Reset）。
 */
export type { SemanticKey, SemanticPalette, PartialSemanticPalette, ThemeSetting } from './semantic.js';
export { SEMANTIC_KEYS } from './semantic.js';
export type { BuiltinPalette, ThemeBoard } from './palette.js';
export { builtinPalette, DARK_PALETTE, diffGutterStyle, LIGHT_PALETTE } from './palette.js';
export type { ColorDepth, ResolvedTheme } from './resolve.js';
export { DEFAULT_THEME, resolveTheme, selectionFgOn } from './resolve.js';
export type { ColorEnv } from './detect.js';
export {
  detectColorDepth,
  isDarkBackground,
  paletteForBackground,
  parseOsc10Reply,
  parseOsc11Reply,
} from './detect.js';
// 色彩基元件（R82——消费位接 warning 键 / 底上可读前景的对比校正入口）
export type { TerminalProbe } from './contrast.js';
export {
  contrastRatio,
  ensureContrast,
  ensureContrastCacheSize,
  nearestXterm256,
  perceptualDistance,
  readableColorOn,
  xterm256Rgb,
  xterm256Table,
} from './contrast.js';
// 状态着色三档单源工厂（R82——status 消费位恒 bold 的样式律单源；diffColor =
// diff 增删前景无 bold 出口，键位 diffAdded / diffRemoved——主题 × 状态合流批加法）
export type { DiffTheme, DiffTone, StatusTheme, StatusTone } from './status-style.js';
export { diffColor, statusColor, statusStyle } from './status-style.js';
export { sessionColor } from './session-color.js';
// 自定义主题文件面（/themes 批——07 §4.1 R2 挂账解挂批 + 命令面增补批）
export type { LoadCustomThemeOptions } from './custom.js';
export {
  CUSTOM_THEME_DIR,
  isValidCustomThemeName,
  listCustomThemeNames,
  loadCustomThemeColors,
  overlayBoard,
} from './custom.js';
