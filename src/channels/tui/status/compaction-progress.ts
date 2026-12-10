/**
 * 态⑤「上下文压缩进度」呈现律的单源常量与纯函数（07 篇 L271 2026-12-09 批注
 * ⑤⑥⑦；落码批 = 终端界面呈现打磨批 2·界面侧）。
 *
 * 分工：本件只含**无状态纯函数**与常量——目标比率 / 缓动 / 扫满 / 条形格数 /
 * 条纹位移 / 详情行两形与让位梯；持有事件态的两处各自在件外：
 * - 组件（`task-status-line.ts`）持**渲染锚点**（上一显示值与其时刻），
 *   `setCompactionProgress` 供数时前移、渲染期按注入钟现算显示比率；
 * - 后端（`tui-backend.ts`）持**记录**（每会话至多一条）——相位、已达显示比率、
 *   `doneArrivedAt`、`r0`、完成行结算所需字段。
 *
 * 件内零自驱时钟（32ms 节拍由组件既有 tick 承载；秒针拍由后端周期定时器承载），
 * 所有时间输入皆由调用方注入。
 */
import { ellipsize, stringWidth } from '../../engine/index.js';
import { formatTokensCompact, formatTokensCompactFixed } from '../panels/usage-viewer.js';

/** 条形格数（20 格——与 `/usage` 上下文行条形同格数同取整，见 ⑤ 裁定注） */
export const COMPACTION_BAR_CELLS = 20;
/** 生成中目标比率封顶（未完成不显满格；`done` 的目标单独取 1） */
export const COMPACTION_RATIO_CAP = 0.95;
/** 缓动向目标趋近的时间常数（毫秒）——指数逼近，逐拍单调、有限拍内贴顶 */
export const COMPACTION_APPROACH_TAU_MS = 160;
/** `done` 扫满（r0 → 1）的有限拍时长（毫秒）——线性，必在缓动延后上限前到满 */
export const COMPACTION_DONE_SWEEP_MS = 320;
/**
 * 缓动延后上限常量（毫秒）——双重职责：`closing` 挂起定时器上界与 `easing`
 * 定时器时限（到点 = 记录删除 + 复原律）。按 ⑥：「`done` 扫满必在上限前到满」
 * ——`COMPACTION_DONE_SWEEP_MS` 远小于本值，留足帧距余量。
 */
export const COMPACTION_SETTLE_MAX_MS = 500;
/** 秒针拍帧距（动效关下态⑤在场期只刷括号段耗时；由后端周期定时器承载） */
export const COMPACTION_SECONDS_TICK_MS = 1_000;
/** 不定形条纹步进（毫秒/格） */
export const COMPACTION_MARQUEE_STEP_MS = 160;
/** 不定形条纹图样（20 格内循环位移——示例图样与件内常量单源） */
export const COMPACTION_MARQUEE_PATTERN = '█░░░';
/** 详情行阶段词（两形同属 `summarizing` 词面——协议阶段帧无专属呈现形） */
export const COMPACTION_STAGE_TEXT = '生成摘要';

/** 呈现相位（记录机 ③）：`active` 生成中 / `closing` 已收 `end{completed}` 待终帧 / `easing` 终帧已到缓动收满 */
export type CompactionProgressPhase = 'active' | 'closing' | 'easing';

/**
 * 态⑤供数视图（后端记录 → 组件，`setCompactionProgress` 的唯一入参形；只读）：
 * - `determinate`：本次压缩已到达过携 `generatedChars` 且 `targetChars` 为正的帧；
 * - `reachedRatio`：已达显示比率（迄今目标比率最大值，`done` 的 1 不计入）；
 * - `r0`：缓动起点（`easing` 的重建路携带；`done` 到达拍采样调用为空，
 *   由组件按迁移前事件态现算后随返回值交回）；
 * - 读数两位（已产出 / 预算）：定格末枚增量帧值；`done` 转确定形时缺席。
 */
export interface CompactionProgressView {
  /** 记录身份键（= 本次压缩 `startedAt`；计时起点） */
  readonly startedAt: number;
  readonly phase: CompactionProgressPhase;
  readonly determinate: boolean;
  readonly reachedRatio: number;
  /** `easing` 相位有值（`done` 到达字段时间） */
  readonly doneArrivedAt: number | null;
  /** `easing` 相位的缓动起点比率（重建路供数；采样拍为空） */
  readonly r0: number | null;
  readonly generatedChars: number | null;
  readonly targetChars: number | null;
}

/**
 * 目标比率 = min(0.95, 已产出 / 预算)。
 * 预算缺席 / 非正、已产出缺席 = null（界面侧落不定形——缺席值不得进格数换算，
 * `undefined / target` 的 NaN 比率会把条形渲成空括号）；已产出负值按 0 钳（防御位）。
 */
export function compactionTargetRatio(
  generatedChars: number | null | undefined,
  targetChars: number | null | undefined,
): number | null {
  if (targetChars === null || targetChars === undefined || !Number.isFinite(targetChars) || targetChars <= 0)
    return null;
  if (generatedChars === null || generatedChars === undefined || !Number.isFinite(generatedChars)) return null;
  return Math.min(COMPACTION_RATIO_CAP, Math.max(0, generatedChars) / targetChars);
}

/**
 * 缓动逼近：自锚值向目标单调趋近（指数式），逐拍不回退、不越顶。
 * 锚值已高于目标（防御形：目标回落被上游钳住后的残余拍）时维持锚值。
 */
export function approachCompactionRatio(anchorRatio: number, targetRatio: number, elapsedMs: number): number {
  if (elapsedMs <= 0) return anchorRatio;
  if (anchorRatio >= targetRatio) return anchorRatio;
  const next = targetRatio + (anchorRatio - targetRatio) * Math.exp(-elapsedMs / COMPACTION_APPROACH_TAU_MS);
  // 夹回 [锚, 目标]：防御位——数值退化时不得越过任一界
  return Math.max(anchorRatio, Math.min(targetRatio, next));
}

/** `done` 扫满：自 r0 线性到 1（有限拍；到点后钳 1） */
export function sweepCompactionRatio(fromRatio: number, elapsedMs: number): number {
  if (elapsedMs <= 0) return fromRatio;
  const next = fromRatio + (1 - fromRatio) * (elapsedMs / COMPACTION_DONE_SWEEP_MS);
  return Math.min(1, next);
}

/** 实心格数 = Math.round(显示比率 × 20)（同 `/usage` 条形取整；半格位两向可锁） */
export function compactionBarCells(ratio: number): number {
  if (!Number.isFinite(ratio)) return 0;
  return Math.max(0, Math.min(COMPACTION_BAR_CELLS, Math.round(ratio * COMPACTION_BAR_CELLS)));
}

/** 确定形条形文本（`[█████░░░…]`——`█` 已产出 / `░` 余量；同符而义反于 `/usage` 的剩余条，登记在案） */
export function compactionBarText(ratio: number): string {
  const filled = compactionBarCells(ratio);
  return `[${'█'.repeat(filled)}${'░'.repeat(COMPACTION_BAR_CELLS - filled)}]`;
}

/** 不定形条纹位移（按件内步进常量；周期回卷） */
export function compactionMarqueeOffset(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0;
  return Math.floor(elapsedMs / COMPACTION_MARQUEE_STEP_MS) % COMPACTION_MARQUEE_PATTERN.length;
}

/** 不定形条纹文本（20 格内等距短段循环位移） */
export function compactionMarqueeBarText(elapsedMs: number): string {
  const offset = compactionMarqueeOffset(elapsedMs);
  let cells = '';
  for (let i = 0; i < COMPACTION_BAR_CELLS; i++) {
    cells += COMPACTION_MARQUEE_PATTERN[(i + offset) % COMPACTION_MARQUEE_PATTERN.length];
  }
  return `[${cells}]`;
}

/** 详情行片段（让位梯三档的整段单位：条形 / 阶段词 / 读数段） */
export interface CompactionDetailSegments {
  /** 条形整段（含方括号）；动效关的不定形为空串（条形段缺席） */
  readonly bar: string;
  readonly stage: string;
  /** 读数段整段（以 ` · ` 起、以 ` 字` 收；不定形 / 读数缺席为空串） */
  readonly readings: string;
}

/**
 * 详情行片段（两形）：
 * - 条形：确定形 = `Math.round(显示比率 × 20)` 格；不定形 = 条纹（动效关 = 空串）；
 * - 读数：确定形且两读数在场 = ` · <定宽已产出> / <预算> 字`（已产出取定宽形
 *   防横移、预算静态不补位、不出百分比）；其余为空串。
 */
export function compactionDetailSegments(args: {
  view: CompactionProgressView;
  displayRatio: number;
  elapsedMs: number;
  animations: boolean;
}): CompactionDetailSegments {
  const { view, displayRatio, elapsedMs, animations } = args;
  const bar = view.determinate
    ? compactionBarText(displayRatio)
    : animations
      ? compactionMarqueeBarText(elapsedMs)
      : '';
  const { generatedChars, targetChars } = view;
  const hasReadings =
    view.determinate &&
    generatedChars !== null &&
    targetChars !== null &&
    Number.isFinite(generatedChars) &&
    Number.isFinite(targetChars) &&
    targetChars > 0;
  const readings = hasReadings
    ? ` · ${formatTokensCompactFixed(generatedChars)} / ${formatTokensCompact(targetChars)} 字`
    : '';
  return { bar, stage: COMPACTION_STAGE_TEXT, readings };
}

/**
 * 详情行内容（不含 `  └ ` 前缀；让位梯收口后、恒单行）：
 * 确定形：全形 → 读数段整段让 → 条形整段让（不缩格——缩格会把格数读成比率、
 * 误报进度）→ 阶段词保整 → 整段 ellipsize；不定形首档跳过（无读数段）。
 * 内容宽 ≤ 0 = null（详情行缺席——组件侧 `width ≤ 4` 守卫形的内层）。
 */
export function compactionDetailLine(args: {
  view: CompactionProgressView;
  displayRatio: number;
  elapsedMs: number;
  animations: boolean;
  contentWidth: number;
}): string | null {
  const { contentWidth } = args;
  if (contentWidth <= 0) return null;
  const { bar, stage, readings } = compactionDetailSegments(args);
  const full = bar === '' ? `${stage}${readings}` : `${bar} ${stage}${readings}`;
  const candidates = readings === '' ? [full] : [full, bar === '' ? stage : `${bar} ${stage}`];
  candidates.push(stage);
  for (const candidate of candidates) {
    if (stringWidth(candidate) <= contentWidth) return candidate;
  }
  // 阶段词亦装不下：整段 ellipsize（不在条纹 / 条形中段截断）
  return ellipsize(stage, contentWidth);
}
