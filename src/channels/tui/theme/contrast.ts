/**
 * accent 256 档对比取色件（07 §4.1 R08——2026-12-02 TUI 对标 Codex 批，07 篇
 * L207 翻档注「256 档取达标且感知最近色」）。
 *
 * 对标来源 codex tui/src/style/contrast.rs:115-125（Ansi256 分支）：在 xterm
 * 固定色集（索引 16-255 = 6×6×6 cube + 24 级灰；0-15 随终端主题变故不入候选
 * ——terminal_palette.rs xterm_fixed_colors 同裁）中，先滤出对背景 WCAG 对比
 * ≥ 4.5 的色，再取与目标色 CIE76（Lab 欧氏）距离最小者；候选全不达标 →
 * Reset（本件返 undefined，消费位回退终端缺省前景）。背景未知（探测缺席 /
 * 显式档短路）→ 不滤、纯最近邻（contrast.rs:96 的 (None, _) 分支 =
 * best_color_for_level）。
 *
 * 纯函数、零 IO、零共享可变态；xterm 固定色表由公式惰性生成（cube 锚点
 * 0/95/135/175/215/255 与 8+10i 灰阶——resolve 件 color256ToRgb 展开式与
 * engine rgbTo256 量化锚点同值）。真彩档不经本件（主值直出——规范 R08 注
 * 未取 codex 的 truecolor 有界搜索支，落码批如实不扩）。
 */
import { color256, relativeLuminance, type Color256, type RgbChannels } from '../../engine/index.js';

/** 文本对比达标线（WCAG AA 正文档——contrast.rs MIN_TEXT_CONTRAST 同值） */
const MIN_TEXT_CONTRAST = 4.5;

/** xterm cube 通道 5 级锚点（0-255） */
const CUBE_LEVELS = [0, 95, 135, 175, 215, 255] as const;

/** xterm 固定色表（索引 16-255 → RGB；模块级一次生成——240 项小对象） */
const XTERM_FIXED: readonly RgbChannels[] = (() => {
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
})();

/** WCAG 对比度（(亮 + 0.05) / (暗 + 0.05)——relativeLuminance 单源） */
function contrastRatio(a: RgbChannels, b: RgbChannels): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** sRGB 线性化（≤ 0.04045 斜率支 / 幂律支——对标来源 codex color.rs srgb_to_linear 同式） */
function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** RGB → CIE L\*a\*b\*（D65 参考白——codex color.rs rgb_to_xyz / xyz_to_lab 同式） */
function toLab({ r, g, b }: RgbChannels): readonly [number, number, number] {
  const R = srgbToLinear(r);
  const G = srgbToLinear(g);
  const B = srgbToLinear(b);
  const x = R * 0.4124 + G * 0.3576 + B * 0.1805;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = R * 0.0193 + G * 0.1192 + B * 0.9505;
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x / 0.95047);
  const fy = f(y);
  const fz = f(z / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/**
 * CIE76 色差（Lab 欧氏距离——感知近似；测试与调参观测面，消费位为
 * accentColor256 单一调用方）。
 */
export function perceptualDistance(a: RgbChannels, b: RgbChannels): number {
  const A = toLab(a);
  const B = toLab(b);
  return Math.sqrt((A[0] - B[0]) ** 2 + (A[1] - B[1]) ** 2 + (A[2] - B[2]) ** 2);
}

/**
 * accent 256 档取色：达标（对 `background` 对比 ≥ 4.5；背景缺省不滤）且
 * CIE76 最近的 xterm 固定色；候选全不达标 → undefined（Reset 语义）。
 * 等距并列取先到者（对标来源 min_by 首最小元律）。
 */
export function accentColor256(preferred: RgbChannels, background: RgbChannels | undefined): Color256 | undefined {
  const target = toLab(preferred); // 目标 Lab 预算一次（候选循环外）
  let best = -1;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < XTERM_FIXED.length; i++) {
    const candidate = XTERM_FIXED[i]!;
    if (background !== undefined && contrastRatio(candidate, background) < MIN_TEXT_CONTRAST) continue;
    const L = toLab(candidate);
    const d = Math.sqrt((L[0] - target[0]) ** 2 + (L[1] - target[1]) ** 2 + (L[2] - target[2]) ** 2);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best < 0 ? undefined : color256(16 + best);
}
