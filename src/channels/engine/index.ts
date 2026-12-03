/**
 * 自研 TUI 引擎公共面（07 篇 §4.1 自研引擎节——件内子目录聚合面）。
 *
 * 批 10b 引擎核心四件 + 内存终端 + 批 10c 编排与输入解码：契约件（types）/
 * 文本度量（width）/ 缓冲（cell）/ 差分（diff）/ 三档色域（color——批 10g）/
 * MemoryTerminalIO / InputDecoder（含键名表拆件）/ Engine 帧管线编排 /
 * ProcessTerminalIO 真终端适配。组件层归批 10d、TUI 实装装配归批 10e——
 * 本面随批扩。
 *
 * 件内消费（channels 件内 TUI 实装侧）经本面导入；件外（其他模块）只准走
 * channels 公开面三名（02 §4.3 契约面执法——engine/ 非公开面）。
 */
export type {
  AnsiColor,
  Cell,
  CellBuffer,
  CellStyle,
  Color256,
  ColorRgb,
  ColorValue,
  CursorState,
  ImeEvent,
  InputEvent,
  KeyEvent,
  KeyPhase,
  KeyboardProtocol,
  MouseButton,
  MousePhase,
  MouseEvent,
  PasteEvent,
  Region,
  Renderable,
  RgbChannels,
  TerminalIO,
  TextInputEvent,
} from './types.js';
export { ansiColor, color256, colorRgb, colorRgbOf } from './types.js';
export { colorSgrBg, colorSgrFg, relativeLuminance, rgbChannels, rgbTo16, rgbTo256 } from './color.js';
export { MemoryTerminalIO } from './memory-io.js';
export {
  consumeEscapeSequence,
  ellipsize,
  graphemeWidth,
  isLineEndProhibited,
  isLineStartProhibited,
  sanitizeDisplayText,
  splitGraphemes,
  stringWidth,
  TAB_STOP,
  tabStopAdvance,
  truncateToWidth,
} from './width.js';
export {
  BREAK_AFTER_CODE_POINTS,
  canBreakInsideWord,
  hangingIndentOf,
  isBreakableSpace,
  isSubstantiveNonUrlToken,
  isUrlLikeToken,
  leadingWhitespaceWidth,
  textContainsUrlLike,
  textHasMixedUrlAndNonUrlTokens,
  textIsUrlOnly,
  trimUrlToken,
  urlBranchOf,
  urlTokenRanges,
  wrapGraphemes,
  wrapText,
} from './wrap-words.js';
export type { WrapTextOptions, WordWrapOptions } from './wrap-words.js';
export { CellGrid, cellEquals, DIM_STYLE, EMPTY_STYLE, styleEquals } from './cell.js';
export { renderFrameDiff } from './diff.js';
export type { InputDecoderOptions } from './input.js';
export { InputDecoder } from './input.js';
export type { EngineEventMap, EngineOptions, PendingInputScope, ScreenForm } from './engine.js';
export { Engine } from './engine.js';
export { foldExitDiagnostic } from './exit-diagnostic.js';
export { ProcessTerminalIO } from './process-io.js';
