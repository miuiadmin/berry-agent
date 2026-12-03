/**
 * 键位提示行拼装单源（07 篇 §4.4 用户面话术律·律三——2026-09-30 话术批落码；
 * 2026-12-03 TUI 对标 Codex 批 3c/3d 规范先行 R84 / R168 增补两段着色、平台投影
 * `displayLabel` 与整段让位 `fitHintSegments`——07 篇 L467 批注）。
 *
 * 律三定形：键位提示行**全局统一形**——
 * - 串接符恒「 · 」（前后各一空格的全角间隔号），模板族 `esc 返回 · enter 选定 · q 退出`；
 * - **载体间零漂移**：panels/ 全部副屏 + 向导/引导面板 + 主屏面板的底行键位
 *   提示一律经本件拼装——修前各面板各写各的字符串退役，串接格式自此单源。
 *
 * 键名事实（esc / enter / q / ctrl+p 等实际键名）不归本件管——本件只统一
 * 拼装与格式；键名来源两律：
 * - **键位册在册动作**的键名显示经 keys/registry.ts 的 keyText(actionId)
 *   单源取（用户覆盖 keybindings 后文案随动——transcript 思考标签等消费位
 *   既有律，面板提示若引用在册动作同律走 keyText，不自写键名）；
 * - **面板本地键面**（↑↓ / u / r / space 等选择器自持键）按各面板键面事实
 *   直书——键位事实是红线（实际键名不改饰）。
 *
 * 空段容忍：入参中的空串段直接跳过——调用侧按态拼段时守卫省写
 * （例：空表面板只留「q/esc 返回」一段时，其余段传空串即无痕落位）。
 *
 * R84 / R168 增补面（本批首个消费位 = `ListSelectionView` 页脚；其余 `hintLine`
 * 调用位的全载体迁移另批——`hintLine` 既有签名与既有调用位输出本批零变化）：
 * - **两段着色**：键名段 `bold + not dim`（亮底混 0.85 否则 Reset；16 档 bold 无 dim；
 *   和弦分隔符随键名整体加粗）、动作词段 `secondary + not dim`、串接符 ` · ` 与
 *   超宽 `…` 取 `secondary`（对偶 codex tui/src/key_hint.rs:277-298 `key_hint_style` 与
 *   footer_hint.rs:25-63 `shortcut` / `HintLine`）；
 * - **平台投影 `displayLabel`**：键位册文法原串（`ctrl+alt+meta+shift+` + 键名）为
 *   真源，显示经投影——macOS `⌃⇧⌥⌘` 紧贴／Linux `^`／其余加号串接（对偶
 *   key_hint.rs:26-41 `MODIFIER_LABELS` 与 :94-124 `display_label`）；
 * - **整段让位 `fitHintSegments`**：放不下的整条不出、以 `…` 收口，不截断半段
 *   （对偶 footer_hint.rs:38-63 `HintLine::new`——放不下时 `next + overflow_space > width`
 *   即止并补 `…` / ` …` 标记，`width` 为 0 不出标记）。
 */
import type { CellBuffer, CellStyle, RgbChannels } from '../../engine/index.js';
import { colorRgbOf, stringWidth } from '../../engine/index.js';
import { rgbTo256 } from '../../engine/index.js';
import type { ResolvedTheme } from '../theme/index.js';

/**
 * 拼装键位提示行：各段以「 · 」串接，空串段跳过。
 *
 * @param segments 提示段（每段 = 键名 + 空格 + 动作词〔如 `enter 选定`〕，
 *   或纯说明段〔如 `打字过滤`〕）
 * @returns 拼装后的提示行（全部为空串段时为空串——调用侧按需省行）
 */
export function hintLine(...segments: string[]): string {
  return segments.filter((segment) => segment !== '').join(' · ');
}

/* ---------------- R84 / R168：结构化提示段（键名 + 动作词） ---------------- */

/**
 * 提示段：键名 + 动作词（律三模板 `enter 选定` 的结构化形）。
 * `keys` 为键位册文法原串（单键 `enter` / 具名 `escape` / 和弦 `ctrl+x t`——
 * 显示经 `displayLabel` 平台投影）；`keys` 为空串 = 纯说明段（只画动作词）。
 */
export interface HintSegment {
  /** 键名（键位册文法原串；空串 = 纯说明段） */
  readonly keys: string;
  /** 动作词 / 说明词 */
  readonly label: string;
}

/** 两段着色环境（主题 + 可选探测色——亮底混 0.85 的供血位） */
export interface HintStyleEnv {
  /** 解析后主题（`secondary` 动作词色单源；`depth` / `dark` 决定键名段降级档） */
  readonly theme: ResolvedTheme;
  /**
   * 真探测前景 / 背景（OSC 10 / 11——可选）：亮底且两者齐在时键名段取
   * `blend(fg, bg, 0.85)`（亮底混 0.85）；缺席 = Reset（终端缺省前景）。
   */
  readonly terminalColors?: { readonly fg?: RgbChannels; readonly bg?: RgbChannels };
}

/** 带样式文本段（拼装产物——消费位按序 `writeText`） */
export interface HintSpan {
  readonly text: string;
  readonly style: Readonly<CellStyle>;
}

/** 串接符「 · 」显示宽 */
export const HINT_SEPARATOR_WIDTH = 3;

/** 串接符词面（律三单源） */
const HINT_SEPARATOR = ' · ';

/** 16 档键名段样式（bold 无 dim——色域降级非退场） */
const KEY_STYLE_16: Readonly<CellStyle> = Object.freeze({ bold: true });

/** 键名段缺省形（Reset + bold——暗底或探测色缺席） */
const KEY_STYLE_RESET: Readonly<CellStyle> = Object.freeze({ bold: true });

/**
 * 键名段样式（R84 两段着色——对偶 key_hint.rs:277-298 `key_hint_style`）：
 * - 16 档：`bold`、无 dim、无 fg（Reset）；
 * - 其余档：亮底 ∧ 探测前景 / 背景齐在 → `fg = blend(fg, bg, 0.85)`（256 档经
 *   `rgbTo256` 单源降采）+ bold；否则 Reset + bold。
 */
export function keyHintStyle(env: HintStyleEnv): Readonly<CellStyle> {
  const { theme } = env;
  if (theme.depth === '16') return KEY_STYLE_16;
  const fg = env.terminalColors?.fg;
  const bg = env.terminalColors?.bg;
  if (!theme.dark && fg !== undefined && bg !== undefined) {
    const blended = blendRgb(fg, bg, 0.85);
    return Object.freeze({
      fg: theme.depth === '256' ? rgbTo256(blended) : colorRgbOf(blended.r, blended.g, blended.b),
      bold: true,
    });
  }
  return KEY_STYLE_RESET;
}

/** 动作词段样式（`secondary + not dim`） */
export function labelHintStyle(env: HintStyleEnv): Readonly<CellStyle> {
  return Object.freeze({ fg: env.theme.secondary });
}

/** 串接符 / 超宽 `…` 样式（取 `secondary`） */
export function separatorHintStyle(env: HintStyleEnv): Readonly<CellStyle> {
  return labelHintStyle(env);
}

/** 三通道线性混合（codex color.rs:7-12 blend 同式——alpha 份 fg + 余份 bg，逐通道截整） */
function blendRgb(fg: RgbChannels, bg: RgbChannels, alpha: number): RgbChannels {
  return {
    r: Math.trunc(fg.r * alpha + bg.r * (1 - alpha)),
    g: Math.trunc(fg.g * alpha + bg.g * (1 - alpha)),
    b: Math.trunc(fg.b * alpha + bg.b * (1 - alpha)),
  };
}

/* ---------------- R84：平台投影 displayLabel ---------------- */

/** macOS 修饰键符（文法序 ctrl / alt / meta / shift → ⌃ ⌥ ⌘ ⇧，紧贴无加号） */
const MAC_MODIFIERS: Readonly<Record<string, string>> = Object.freeze({
  ctrl: '⌃',
  alt: '⌥',
  meta: '⌘',
  shift: '⇧',
});

/** 其余平台修饰键词（文法序 ctrl / alt / meta / shift → 加号串接；键名小写同 codex） */
const PLUS_MODIFIERS: Readonly<Record<string, string>> = Object.freeze({
  ctrl: 'ctrl',
  alt: 'alt',
  meta: 'meta',
  shift: 'shift',
});

/** 具名键显示词（键位册具名键集 → codex display_label 词面；未列者原词小写直出） */
const NAMED_KEY_LABELS: Readonly<Record<string, string>> = Object.freeze({
  escape: 'esc',
  enter: 'enter',
  space: 'space',
  tab: 'tab',
  backspace: 'backspace',
  delete: 'del',
  insert: 'insert',
  home: 'home',
  end: 'end',
  pageup: 'pgup',
  pagedown: 'pgdn',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
});

/** 文法修饰键识别序（固序 ctrl+alt+meta+shift+——与 keys/registry.ts 文法同源） */
const MODIFIER_ORDER: readonly string[] = ['ctrl', 'alt', 'meta', 'shift'];

/**
 * 单键串平台投影（对偶 key_hint.rs:94-124 `KeyBinding::display_label`）：
 * - macOS：`⌃⇧⌥⌘` 紧贴（`⌃x` / `⌥⇧tab`）；
 * - Linux：ctrl → `^` 紧贴（`^x`、`^shift+x`——shift / alt / meta 维持词 + 加号）；
 * - 其余：`ctrl+x` / `shift+tab` 加号串接。
 * 键名：具名键经显示词表（`escape` → `esc`、`pageup` → `pgup`、方向键 → 箭头），
 * 单字符键小写直出。文法外串（无修饰键段）按原串键名投影——真源仍是键位册原串。
 */
export function displayLabel(binding: string, platform: NodeJS.Platform = process.platform): string {
  const parts = binding.split('+');
  let index = 0;
  let label = '';
  while (index < parts.length - 1 && MODIFIER_ORDER.includes(parts[index]!)) {
    const modifier = parts[index]!;
    if (platform === 'darwin') {
      label += MAC_MODIFIERS[modifier]!;
    } else if (platform === 'linux') {
      // Linux：ctrl 取 `^` 紧贴；其余修饰键词 + 加号（codex 非测试 Linux 分支同形）
      label += modifier === 'ctrl' ? '^' : `${PLUS_MODIFIERS[modifier]!}+`;
    } else {
      label += `${PLUS_MODIFIERS[modifier]!}+`;
    }
    index += 1;
  }
  const key = parts.slice(index).join('+');
  label += key.length === 1 ? key.toLowerCase() : (NAMED_KEY_LABELS[key] ?? key.toLowerCase());
  return label;
}

/** 和弦串平台投影（空格分段逐键投影——`ctrl+x t` → `⌃x t`） */
export function displayLabelChord(binding: string, platform: NodeJS.Platform = process.platform): string {
  return binding
    .split(' ')
    .filter((part) => part !== '')
    .map((part) => displayLabel(part, platform))
    .join(' ');
}

/* ---------------- R168：整段让位 fitHintSegments ---------------- */

/** 整段让位产出形 */
export interface HintSegmentsFit {
  /** 放得下的段（原序——整条为单位，不截断半段） */
  readonly fitted: readonly HintSegment[];
  /** 其后有放不下的段（真 = 行尾以 `…` 收口） */
  readonly overflow: boolean;
  /** 放下段实占显示宽（含串接符——量高 / 落位同一账） */
  readonly width: number;
}

/** 单段显示词（键名投影 + 空格 + 动作词；纯说明段只动作词） */
function segmentText(segment: HintSegment, platform: NodeJS.Platform): string {
  return segment.keys === '' ? segment.label : `${displayLabelChord(segment.keys, platform)} ${segment.label}`;
}

/**
 * 整段让位（对偶 footer_hint.rs:38-63 `HintLine::new`）：逐段累加 `串接符 3 + 段宽`，
 * 当段之后还有段时须再留 2 列（` …` 标记位）；放不下即止——其后有段则 `overflow`。
 * `width` 为 0 时全部让位（零宽行不出任何字）。
 */
export function fitHintSegments(
  segments: readonly HintSegment[],
  width: number,
  platform: NodeJS.Platform = process.platform,
): HintSegmentsFit {
  const fitted: HintSegment[] = [];
  let end = 0;
  let overflow = false;
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i]!;
    const start = end + (fitted.length === 0 ? 0 : HINT_SEPARATOR_WIDTH);
    const next = start + stringWidth(segmentText(segment, platform));
    const overflowSpace = i + 1 < segments.length ? 2 : 0;
    if (width <= 0 || next + overflowSpace > width) {
      overflow = true;
      break;
    }
    fitted.push(segment);
    end = next;
  }
  return { fitted, overflow, width: end };
}

/**
 * 两段着色拼装（量高与落位同一账——同一组段决定哪条在场）：
 * 放下段按序出〔键名段 bold〕〔动作词段 secondary〕、段间串接符与行尾 `…` 取 secondary。
 */
export function styledHintSpans(
  segments: readonly HintSegment[],
  width: number,
  env: HintStyleEnv,
  platform: NodeJS.Platform = process.platform,
): readonly HintSpan[] {
  const fit = fitHintSegments(segments, width, platform);
  const spans: HintSpan[] = [];
  const keyStyle = keyHintStyle(env);
  const labelStyle = labelHintStyle(env);
  const sepStyle = separatorHintStyle(env);
  for (let i = 0; i < fit.fitted.length; i++) {
    if (i > 0) spans.push({ text: HINT_SEPARATOR, style: sepStyle });
    const segment = fit.fitted[i]!;
    if (segment.keys !== '') spans.push({ text: displayLabelChord(segment.keys, platform), style: keyStyle });
    // 键名与动作词之间的空格随动作词段（codex `format!(" {label}")` 同形）
    spans.push({ text: segment.keys === '' ? segment.label : ` ${segment.label}`, style: labelStyle });
  }
  if (fit.overflow && width > 0) {
    spans.push({ text: fit.fitted.length === 0 ? '…' : ' …', style: sepStyle });
  }
  return spans;
}

/** 两段着色行实占宽（`…` 收口标记计入——量高位） */
export function measureHintSpans(
  segments: readonly HintSegment[],
  width: number,
  platform: NodeJS.Platform = process.platform,
): number {
  const fit = fitHintSegments(segments, width, platform);
  if (!fit.overflow || width <= 0) return fit.width;
  return Math.min(width, fit.width + (fit.fitted.length === 0 ? 1 : 2));
}

/** 两段着色行落位（按序写段——越界由缓冲吸收；行宽 0 零写） */
export function renderHintSpans(
  buffer: CellBuffer,
  row: number,
  col: number,
  segments: readonly HintSegment[],
  width: number,
  env: HintStyleEnv,
  platform: NodeJS.Platform = process.platform,
): number {
  if (width <= 0) return col;
  let cursor = col;
  for (const span of styledHintSpans(segments, width, env, platform)) {
    cursor = buffer.writeText(row, cursor, span.text, span.style);
  }
  return cursor;
}
