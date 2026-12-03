/**
 * 通用微光件（R77——2026-12-03 TUI 对标 Codex 批 3c 规范先行，07 篇 L271 R77
 * 批注）：任务状态行忙态文案扫光与各加载文案位（`/history` 历史加载行等）的
 * 微光算法单源，自 task-status-line 抽件。两套节拍分职：
 *
 * - **通用扫光带**（挖掘 35 轮 B0+B3 形——Codex `tui/src/shimmer.rs:21-80`
 *   同形）：2s 周期余弦带、半带宽 5 列、两侧 padding 10 列；带自文案左侧入场
 *   至右侧离场匀速扫过。真彩档 = 基色向高光（探测底）混 `t × 0.9` + 恒 bold
 *   （Codex `blend(bg, fg, highlight × 0.9)` 同向同强）；非真彩档整段静态 dim
 *   （原三档阶梯〔dim／无样式／bold〕随 R77 退役）；动效关纯文本。
 *   混色对回退链（L271 Wave 1b 勘正——Codex shimmer.rs:39-40 同款）：基色 =
 *   主题 text 可展值 → OSC 10 探测前景 → 中性常量 (128,128,128)，高光 = 真探测底
 *   → 常量 (255,255,255)；该链由 theme/resolve 的 `shimmer` 计算键承接，本件只
 *   消费 `{ base, highlight } | undefined`（undefined = 非真彩档）。
 * - **summary_shimmer 节拍**（R77 翻档——忙态 header 词专用，Codex
 *   `tui/src/summary_shimmer.rs:1-66` 同形）：新头等 600ms 后每 4s 扫 1s、半宽
 *   `max(文本宽 × 0.1, 3)`、alpha `0.5 + 0.5 × 强度` 只变亮度无 bold（带外字素
 *   半混底色、带心回到全前景）；含强 RTL 字符或阿拉伯数字的 header 整段静态
 *   dim（逐格着色会破终端原生 bidi 渲染——对标同参）；探测前景或背景缺席 /
 *   非真彩 → 整段静态 dim；动效关（Reduced）纯文本。
 *
 * 相位一律按注入钟渲染期现算（件内零自驱时钟纪律——定时驱动归装配层）。
 */
import type { CellBuffer, CellStyle, RgbChannels } from '../../engine/index.js';
import {
  DIM_STYLE,
  colorRgbOf,
  graphemeWidth,
  splitGraphemes,
  stringWidth,
  tabStopAdvance,
} from '../../engine/index.js';

/** 微光混色对（theme.shimmer 计算键形——base 基色 / highlight 高光端） */
export interface ShimmerBlend {
  readonly base: RgbChannels;
  readonly highlight: RgbChannels;
}

/** 通用扫光带周期（ms——对标来源 shimmer.rs `sweep_seconds = 2.0`） */
export const SHIMMER_PERIOD_MS = 2_000;
/** 通用扫光带半带宽（列——对标来源 `band_half_width = 5.0`） */
export const SHIMMER_HALF_WIDTH = 5;
/** 通用扫光带两侧 padding（列——带自文案左侧入场至右侧离场） */
export const SHIMMER_PADDING = 10;
/** 通用扫光混色强度帽（对标来源 `highlight × 0.9`——带心字素保留 10% 基色） */
export const SHIMMER_STRENGTH = 0.9;

/** summary_shimmer 新头起扫延迟（ms——对标来源 `START_DELAY` 600） */
export const SUMMARY_SHIMMER_START_DELAY_MS = 600;
/** summary_shimmer 扫描周期（ms——对标来源 `INTERVAL_SECONDS` 4.0） */
export const SUMMARY_SHIMMER_INTERVAL_MS = 4_000;
/** summary_shimmer 单次扫描时长（ms——对标来源 `SWEEP_SECONDS` 1.0） */
export const SUMMARY_SHIMMER_SWEEP_MS = 1_000;
/** summary_shimmer 半宽下限（列——对标来源 `max(width × 0.1, 3.0)`） */
export const SUMMARY_SHIMMER_MIN_HALF_WIDTH = 3;

/**
 * 强 RTL 字符／阿拉伯数字判（summary_shimmer 整段 dim 的判据——对标来源
 * `contains_rtl_or_arabic_number` 的保守近似：JS 无 bidi class 内建表，取
 * 希伯来／阿拉伯／叙利亚／塔纳／恩科等强 RTL 字母区 + 阿拉伯数字区 +
 * 希伯来／阿拉伯呈现形区 + 显式 RTL 控制符；过判只落「整段 dim」安全档，
 * 不影响正确性——宁多判不漏判）。
 */
const RTL_OR_ARABIC_NUMBER_RE = /[֐-׿؀-ۿ܀-ࣿ‏‫‮יִ-ﭏﭐ-﷿ﹰ-﻿]/;

/** header 文本是否含强 RTL 字符或阿拉伯数字（含则微光退整段静态 dim） */
export function containsRtlOrArabicNumber(text: string): boolean {
  return RTL_OR_ARABIC_NUMBER_RE.test(text);
}

/**
 * 通用扫光强度（0..1）：文案段内列位的余弦带——带心 1、带缘 0、带外 0。相位
 * 基准 = 注入钟（pos 随 nowMs 推进、周期环绕）。纯函数（测试单源锁形）。
 */
export function shimmerIntensity(col: number, textCols: number, nowMs: number): number {
  const span = textCols + SHIMMER_PADDING * 2;
  const pos = ((nowMs % SHIMMER_PERIOD_MS) / SHIMMER_PERIOD_MS) * span;
  const dist = Math.abs(col + SHIMMER_PADDING - pos);
  if (dist > SHIMMER_HALF_WIDTH) return 0;
  return 0.5 * (1 + Math.cos((Math.PI * dist) / SHIMMER_HALF_WIDTH));
}

/**
 * 通用扫光单字素样式：真彩档 = 基色向高光混 t×0.9 + 恒 bold（带外字素也恒
 * 样式——Codex 真彩档带外恒基色 bold）；非真彩（blend 缺席）= 整段静态 dim
 * （R77：三档阶梯退役）。
 */
export function shimmerStyleAt(intensity: number, blend: ShimmerBlend | undefined): Readonly<CellStyle> {
  if (blend === undefined) return DIM_STYLE;
  const a = intensity * SHIMMER_STRENGTH;
  const { base, highlight } = blend;
  return Object.freeze({
    fg: colorRgbOf(
      Math.round(highlight.r * a + base.r * (1 - a)),
      Math.round(highlight.g * a + base.g * (1 - a)),
      Math.round(highlight.b * a + base.b * (1 - a)),
    ),
    bold: true,
  });
}

/**
 * 通用扫光落格：逐字素取列位强度单写一格（宽字素按其起始列定位——列域扫光
 * 与显示几何同构；tab 按停靠位推进）。非真彩档整段 dim 单写（稳定单 span）。
 */
export function writeGenericShimmer(
  buffer: CellBuffer,
  row: number,
  col: number,
  text: string,
  nowMs: number,
  blend: ShimmerBlend | undefined,
): void {
  if (blend === undefined) {
    buffer.writeText(row, col, text, DIM_STYLE);
    return;
  }
  const cols = stringWidth(text, col); // R121：行 aware 计宽（自起列 col——与落格展开同账）
  let at = col;
  for (const g of splitGraphemes(text)) {
    buffer.writeText(row, at, g, shimmerStyleAt(shimmerIntensity(at - col, cols, nowMs), blend));
    at += g === '\t' ? tabStopAdvance(at) : graphemeWidth(g);
  }
}

/** summary_shimmer 半宽（列）：文本宽 × 0.1 与下限 3 取大——短标签不逐字母闪 */
export function summaryShimmerHalfWidth(textCols: number): number {
  return Math.max(textCols * 0.1, SUMMARY_SHIMMER_MIN_HALF_WIDTH);
}

/**
 * summary_shimmer 强度（0..1）：字素中心列位相对带心的余弦带。新头等
 * 600ms 后每 4s 扫 1s——带心自文案左侧 half 处匀速扫到右侧 half 处；带外 0。
 * elapsedMs = 自 header 文本出现起的时间（同文本不重置——调用侧持起点）。
 */
export function summaryShimmerIntensity(centerCol: number, textCols: number, elapsedMs: number): number {
  const half = summaryShimmerHalfWidth(textCols);
  const since = Math.max(0, elapsedMs - SUMMARY_SHIMMER_START_DELAY_MS);
  const sweep = Math.min(since % SUMMARY_SHIMMER_INTERVAL_MS, SUMMARY_SHIMMER_SWEEP_MS) / SUMMARY_SHIMMER_SWEEP_MS;
  const position = sweep * (textCols + 2 * half) - half;
  const distance = Math.min(Math.abs(centerCol - position) / half, 1);
  return 0.5 * (1 + Math.cos(Math.PI * distance));
}

/**
 * summary_shimmer 单字素样式：fg = 前景基色向探测底混 `0.5 + 0.5 × 强度`
 * （带外字素半混底色——只变亮度无 bold）；blend 缺席（非真彩 / 探测缺席）整段 dim。
 */
export function summaryShimmerStyleAt(intensity: number, blend: ShimmerBlend | undefined): Readonly<CellStyle> {
  if (blend === undefined) return DIM_STYLE;
  const alpha = 0.5 + 0.5 * intensity;
  const { base, highlight } = blend;
  return Object.freeze({
    fg: colorRgbOf(
      Math.round(base.r * alpha + highlight.r * (1 - alpha)),
      Math.round(base.g * alpha + highlight.g * (1 - alpha)),
      Math.round(base.b * alpha + highlight.b * (1 - alpha)),
    ),
  });
}

/** summary_shimmer 是否需要逐帧重画（动效关 / 非真彩 / RTL 整段静态——零帧请求） */
export function summaryShimmerAnimated(
  text: string,
  animationsEnabled: boolean,
  blend: ShimmerBlend | undefined,
): boolean {
  return animationsEnabled && blend !== undefined && !containsRtlOrArabicNumber(text);
}

/**
 * summary_shimmer 落格（忙态 header 词）：动效关纯文本（Reduced）；RTL／
 * 阿拉伯数字或 blend 缺席整段 dim 单写（bidi 敏感 header 保持单一稳定 span）；
 * 否则逐字素按中心列位强度着色。
 */
export function writeSummaryShimmer(
  buffer: CellBuffer,
  row: number,
  col: number,
  text: string,
  elapsedMs: number,
  animationsEnabled: boolean,
  blend: ShimmerBlend | undefined,
): void {
  if (!animationsEnabled) {
    buffer.writeText(row, col, text);
    return;
  }
  if (blend === undefined || containsRtlOrArabicNumber(text)) {
    buffer.writeText(row, col, text, DIM_STYLE);
    return;
  }
  const cols = stringWidth(text, col);
  let at = col;
  for (const g of splitGraphemes(text)) {
    const w = g === '\t' ? tabStopAdvance(at) : graphemeWidth(g);
    buffer.writeText(
      row,
      at,
      g,
      summaryShimmerStyleAt(summaryShimmerIntensity(at - col + w / 2, cols, elapsedMs), blend),
    );
    at += w;
  }
}
