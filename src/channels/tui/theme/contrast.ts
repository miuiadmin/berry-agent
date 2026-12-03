/**
 * 色彩基元件（07 §4.1 引擎节件 3 R2 / R08 / R82——2026-12-03 TUI 对标 Codex 批 3c
 * 规范先行「降采与对比度单源翻档」，07 篇 L207 批注「xterm 256 真表 CIE76 感知最近邻
 * + ensureContrast + readableColorOn」）。
 *
 * 职责四块（对标来源 codex tui/src/color.rs:1-75、style/contrast.rs:17-133、
 * terminal_palette.rs:78-89 / :232-234——xterm_fixed_colors 跳过 0-15 随终端主题变的
 * 色板位，只入 16-255 固定色集）：
 * - **xterm 256 真表**（`xterm256Table` / `xterm256Rgb`）：索引 16-255 = 6×6×6 cube
 *   （通道锚点 0/95/135/175/215/255）+ 24 级灰（8+10i）——表值与 codex XTERM_COLORS
 *   逐位一致（公式惰性生成，模块级一次）；256 索引 ↔ RGB 展开的单源表（原 resolve
 *   件私有 color256ToRgb 并入本件）；
 * - **感知距离与对比度**：CIE76 `perceptualDistance`（Lab 欧氏）、WCAG 对比度
 *   `contrastRatio`、线性混合 `blendRgb`（R08 批三者分居 contrast / resolve 两件各持
 *   一份——本批并归单源）；
 * - **真表最近邻降采** `nearestXterm256`（R82——truecolor→256 量化算法自此改用
 *   感知最近邻；engine rgbTo256 的量化段位法在主题层不再消费——engine 件与其余
 *   消费位不动）；
 * - **对比校正** `ensureContrast(preferred, bg, depth)`（codex contrast::foreground
 *   同构：达标直出 / 不足端点搜索 / 256 档滤后最近 / 16 档 Reset / 缓存键帽 512）
 *   与 `readableColorOn`（ColorValue 形解析 + ensureContrast——codex
 *   readable_color_on 同构）。
 *
 * 缓存是本件唯一模块级共享可变态（有界——键帽 512 满即整清，codex
 * MAX_CACHED_FOREGROUNDS 同律）：键含 preferred / background / depth 三元，探测换底
 * 或换档不会复用上一面的结果。
 */
import {
  color256,
  colorRgbOf,
  rgbChannels,
  relativeLuminance,
  type Color256,
  type ColorValue,
  type RgbChannels,
} from '../../engine/index.js';
import type { ColorDepth } from './resolve.js';

/** 文本对比达标线（WCAG AA 正文档——contrast.rs MIN_TEXT_CONTRAST 同值） */
const MIN_TEXT_CONTRAST = 4.5;

/** 对比校正缓存键帽（contrast.rs MAX_CACHED_FOREGROUNDS 同值——满即整清） */
const MAX_CACHED_FOREGROUNDS = 512;

/** xterm cube 通道 5 级锚点（0-255） */
const CUBE_LEVELS = [0, 95, 135, 175, 215, 255] as const;

/** 固定色集首索引（0-15 随终端主题变——不入候选） */
const XTERM_FIXED_BASE = 16;

/**
 * xterm 固定色表（240 项——下标 0 ↔ xterm 索引 16，下标 239 ↔ 索引 255；前 216 项
 * cube、后 24 项灰阶）。模块级一次生成，Object.freeze 封顶。
 */
const XTERM_FIXED: readonly RgbChannels[] = Object.freeze(
  (() => {
    const out: RgbChannels[] = [];
    for (let r = 0; r < 6; r++) {
      for (let g = 0; g < 6; g++) {
        for (let b = 0; b < 6; b++) {
          out.push({ r: CUBE_LEVELS[r]!, g: CUBE_LEVELS[g]!, b: CUBE_LEVELS[b]! });
        }
      }
    }
    for (let i = 0; i < 24; i++) {
      const gray = 8 + i * 10;
      out.push({ r: gray, g: gray, b: gray });
    }
    return out;
  })(),
);

/**
 * RGB → CIE L\*a\*b\*（D65 参考白——codex color.rs rgb_to_xyz / xyz_to_lab 同式；
 * sRGB 线性化 ≤ 0.04045 走斜率支 / 幂律支）
 */
function toLab({ r, g, b }: RgbChannels): readonly [number, number, number] {
  const lin = (c: number): number => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  const x = R * 0.4124 + G * 0.3576 + B * 0.1805;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = R * 0.0193 + G * 0.1192 + B * 0.9505;
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x / 0.95047);
  const fy = f(y);
  const fz = f(z / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** 候选表 Lab 预算（模块级一次——最近邻循环免重复转换） */
const XTERM_FIXED_LAB: readonly (readonly [number, number, number])[] = XTERM_FIXED.map(toLab);

/**
 * xterm 256 真表固定色集（索引 16-255 → RGB；下标 = xterm 索引 − 16）。观测 /
 * 测试与调参面——降采与对比取色消费走 `nearestXterm256` / `ensureContrast`。
 */
export function xterm256Table(): readonly RgbChannels[] {
  return XTERM_FIXED;
}

/**
 * xterm 256 索引 → 真彩通道展开（16-255 值域——0-15 恒指终端色板位，RGB 随终端
 * 用户配置不可知，调用方先按值域分档；本函数不收 0-15）：232-255 = 24 级灰
 * （8+10i）、16-231 = 6×6×6 cube（通道锚点 0/95/135/175/215/255）。
 */
export function xterm256Rgb(index: Color256): RgbChannels {
  return XTERM_FIXED[index - XTERM_FIXED_BASE]!;
}

/**
 * CIE76 色差（Lab 欧氏距离——感知近似）：最近邻降采与对比取色的距离判据单源。
 */
export function perceptualDistance(a: RgbChannels, b: RgbChannels): number {
  const A = toLab(a);
  const B = toLab(b);
  return Math.sqrt((A[0] - B[0]) ** 2 + (A[1] - B[1]) ** 2 + (A[2] - B[2]) ** 2);
}

/** WCAG 对比度（(亮 + 0.05) / (暗 + 0.05)——relativeLuminance 单源；codex contrast.rs ratio 同式） */
export function contrastRatio(a: RgbChannels, b: RgbChannels): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * 三通道线性混合（codex color.rs blend 同式——alpha 份 fg + 余份 bg，逐通道截整；
 * 对比端点搜索的步进混合用）。与 resolve 件背景带混合的「四舍五入」形分立：
 * 本件服务于 codex 同构的搜索序列，不参与用户可见的带色定值。
 */
export function blendRgb(fg: RgbChannels, bg: RgbChannels, alpha: number): RgbChannels {
  return {
    r: Math.trunc(fg.r * alpha + bg.r * (1 - alpha)),
    g: Math.trunc(fg.g * alpha + bg.g * (1 - alpha)),
    b: Math.trunc(fg.b * alpha + bg.b * (1 - alpha)),
  };
}

/**
 * 固定色集最近邻内核：背景在场先滤出对比 ≥ 4.5 的候选（codex contrast::foreground
 * Ansi256 分支），再取 CIE76 最近；等距并列取先到者（低索引——codex min_by 首最小元
 * 律）。候选全不达标 → -1。
 */
function nearestFixedIndex(target: RgbChannels, background: RgbChannels | undefined): number {
  const lab = toLab(target); // 目标 Lab 预算一次（候选循环外）
  let best = -1;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < XTERM_FIXED.length; i++) {
    if (background !== undefined && contrastRatio(XTERM_FIXED[i]!, background) < MIN_TEXT_CONTRAST) continue;
    const L = XTERM_FIXED_LAB[i]!;
    const d = Math.sqrt((L[0] - lab[0]) ** 2 + (L[1] - lab[1]) ** 2 + (L[2] - lab[2]) ** 2);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

/**
 * 真表最近邻降采（R82——07 篇 L207 批注「truecolor→256 量化算法改用 xterm 256 真表
 * CIE76 感知最近邻」；codex best_color_for_color_level Ansi256 分支同构）：固定色集
 * 16-255 中与目标 CIE76 距离最小者（不滤对比——背景无关的纯降采）。
 */
export function nearestXterm256(target: RgbChannels): Color256 {
  return color256(XTERM_FIXED_BASE + nearestFixedIndex(target, undefined));
}

/**
 * 对比端点搜索（codex contrast::foreground TrueColor 分支）：黑 / 白中与底对比更高的
 * 端点为落点基，自 preferred 向端点 255 步线性混合取首个达标混色；全不达标落端点。
 */
function contrastColorTruecolor(preferred: RgbChannels, background: RgbChannels): ColorValue {
  if (contrastRatio(preferred, background) >= MIN_TEXT_CONTRAST) {
    return colorRgbOf(preferred.r, preferred.g, preferred.b);
  }
  const black = { r: 0, g: 0, b: 0 };
  const white = { r: 255, g: 255, b: 255 };
  const endpoint = contrastRatio(black, background) >= contrastRatio(white, background) ? black : white;
  // 有界搜索——保留首选色相在底色允许范围内的尽可能多成分（step=1 近 preferred、255 = 端点）
  for (let step = 1; step <= 255; step++) {
    const candidate = blendRgb(endpoint, preferred, step / 255);
    if (contrastRatio(candidate, background) >= MIN_TEXT_CONTRAST) {
      return colorRgbOf(candidate.r, candidate.g, candidate.b);
    }
  }
  return colorRgbOf(endpoint.r, endpoint.g, endpoint.b);
}

/** 对比校正纯计算体（按档分支见 ensureContrast 注） */
function computeEnsuredContrast(
  preferred: RgbChannels,
  background: RgbChannels | undefined,
  depth: ColorDepth,
): ColorValue | undefined {
  if (background === undefined) {
    // 背景缺席：首选色按档直出（codex (None, _) 分支 = best_color_for_level）
    if (depth === 'truecolor') return colorRgbOf(preferred.r, preferred.g, preferred.b);
    return depth === '256' ? nearestXterm256(preferred) : undefined;
  }
  if (depth === 'truecolor') return contrastColorTruecolor(preferred, background);
  if (depth === '256') {
    const index = nearestFixedIndex(preferred, background);
    return index < 0 ? undefined : color256(XTERM_FIXED_BASE + index);
  }
  return undefined;
}

/** 缓存键（preferred / background / depth 三元——探测换底或换档不复用上一面的结果） */
function cacheKey(preferred: RgbChannels, background: RgbChannels | undefined, depth: ColorDepth): string {
  const bg = background === undefined ? '-' : `${background.r},${background.g},${background.b}`;
  return `${depth}|${bg}|${preferred.r},${preferred.g},${preferred.b}`;
}

/** 对比校正结果缓存（模块级唯一共享可变态——键帽 512 满即整清） */
const FOREGROUNDS = new Map<string, ColorValue>();

/** 缓存规模观测面（回归锁「缓存键帽 512」用——业务零消费） */
export function ensureContrastCacheSize(): number {
  return FOREGROUNDS.size;
}

/**
 * 对比校正取色（R82——codex contrast::foreground 同构；07 篇 L207 批注「WCAG 对比度
 * ≥ 4.5 端点搜索、缓存键帽 512」）：给定首选色与所在底色，产出该底上可读的前景色。
 * - 背景缺席（探测缺席 / 显式档未查询）：首选色按档直出——truecolor 真彩 / 256 档
 *   真表最近邻 / 16 档 undefined（Reset——终端缺省前景）；
 * - truecolor + 背景：对比 ≥ 4.5 直出；不足时向对比更高的黑 / 白端点搜索首个达标
 *   混色，全不达标落端点；
 * - 256 + 背景：滤出对比 ≥ 4.5 的固定色后取感知最近；全不达标 undefined（Reset）；
 * - 16 档 + 背景：undefined（Reset——色板位随终端用户配置不可校正）。
 * 结果缓存（键 = 三元组）：缓存满 512 条整清后再入——codex 同律；undefined 结果
 * 不入缓存（Map.get 与缺席不可区分——重算代价是一次 240 项小循环）。
 */
export function ensureContrast(
  preferred: RgbChannels,
  background: RgbChannels | undefined,
  depth: ColorDepth,
): ColorValue | undefined {
  const key = cacheKey(preferred, background, depth);
  const cached = FOREGROUNDS.get(key);
  if (cached !== undefined) return cached;
  const color = computeEnsuredContrast(preferred, background, depth);
  if (color !== undefined) {
    if (FOREGROUNDS.size >= MAX_CACHED_FOREGROUNDS) FOREGROUNDS.clear();
    FOREGROUNDS.set(key, color);
  }
  return color;
}

/** 终端探测值对（readableColorOn 的缺省前景 / 缺省背景源——OSC 10 / 11 探测回执） */
export interface TerminalProbe {
  readonly fg: RgbChannels | undefined;
  readonly bg: RgbChannels | undefined;
}

/** 探测双缺席形（readableColorOn 缺省入参） */
const NO_PROBE: TerminalProbe = Object.freeze({ fg: undefined, bg: undefined });

/**
 * ColorValue → 可参与对比计算的 RGB：真彩 hex 直拆 / 256 索引查真表；undefined
 * （终端缺省）与色板位 0-15（随终端用户配置不可知）→ 无 RGB（调用位按语义分派）。
 */
function explicitRgbOf(color: ColorValue | undefined): RgbChannels | undefined {
  if (color === undefined) return undefined;
  if (typeof color === 'number') return color <= 15 ? undefined : xterm256Rgb(color as Color256);
  return rgbChannels(color);
}

/**
 * 底上可读前景（R82——codex readable_color_on 同构；07 篇 L207 批注）：把主题派生的
 * 前景按其实际落底做对比校正，终端自有色板位原样保留。
 * - `preferred`：真彩 / 256 索引 → 展开为 RGB 入校正；undefined（终端缺省前景）→
 *   取探测前景 `probe.fg`（缺席 = Reset → undefined）；色板位 0-15 → 原样返回
 *   （终端自有色不校正——codex `_ => return preferred`）；
 * - `background`：undefined（终端缺省背景）→ 取探测背景 `probe.bg`；色板位 → 底色
 *   不可知（undefined——按背景缺席分支校正）；余形展开为 RGB。
 */
export function readableColorOn(
  preferred: ColorValue | undefined,
  background: ColorValue | undefined,
  depth: ColorDepth,
  probe: TerminalProbe = NO_PROBE,
): ColorValue | undefined {
  const preferredRgb = preferred === undefined ? probe.fg : explicitRgbOf(preferred);
  // 无 RGB 可校正：色板位前景原样保留（终端自有色）；缺省前景且无探测前景 = Reset
  if (preferredRgb === undefined) return preferred === undefined ? undefined : preferred;
  const backgroundRgb = background === undefined ? probe.bg : explicitRgbOf(background);
  return ensureContrast(preferredRgb, backgroundRgb, depth);
}
