/**
 * 加载位转轮字形（R21——2026-12-02 TUI 对标 Codex 批 07 篇 L271 翻档：
 * braille 十帧转轮自任务状态行迁**加载位**〔历史加载、会话预览加载等〕，
 * 十帧 100ms、可延迟出场；对标来源 tui/src/motion.rs:51-71 loading_glyph_
 * with_delay）。动效关（07 §4.1 呈现面动效门控）静态符 `◌`（对标来源
 * Reduced 档同符）。
 *
 * 纯函数件（零时钟零定时器——elapsedMs 由调用侧按注入钟现算；下一帧调度
 * 归调用侧经宿主请帧柄 scheduleFrame，与 requestRepaint 同「面板不自驱
 * 重画」纪律）。任务状态行的可选 braille 样式复用本帧序（settings 键
 * activityIndicator='braille'——R21 保留为可选指示样式）。
 */

/** braille 十帧帧序（对标来源 motion.rs:59 同序） */
export const LOADING_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] as const;

/** 帧距（ms——对标来源 FRAME_DURATION 100ms） */
export const LOADING_FRAME_MS = 100;

/** 动效关静态符（对标来源 Reduced 档 "◌"） */
export const LOADING_REDUCED_GLYPH = '◌';

/** 延迟出场期内返回空串（调用侧按空串零写出——快加载零闪帧） */
export const LOADING_PENDING_GLYPH = '';

/**
 * 加载位字形：动效关 → 静态 `◌`；延迟期内（elapsedMs < delayMs）→ 空串
 * （不出场）；否则按 100ms 帧距取帧（elapsedMs 自加载起点起算——调用侧
 * 注入钟现算）。
 */
export function loadingGlyph(elapsedMs: number, animationsEnabled: boolean, delayMs = 0): string {
  if (!animationsEnabled) return LOADING_REDUCED_GLYPH;
  if (elapsedMs < delayMs) return LOADING_PENDING_GLYPH;
  const frame = Math.floor(elapsedMs / LOADING_FRAME_MS);
  return LOADING_FRAMES[frame % LOADING_FRAMES.length]!;
}

/**
 * 下一帧调度等待（ms；null = 无需调度）：动效关 → null（静态符零帧）；延迟
 * 期内 → 到出场的剩余（使字形可见的那一帧）；出场后 → 到下一帧界的剩余
 * （帧界对齐——不随渲染抖动漂移）。对标来源 schedule_frame_in 同义。
 */
export function loadingNextFrameDelay(elapsedMs: number, animationsEnabled: boolean, delayMs = 0): number | null {
  if (!animationsEnabled) return null;
  if (elapsedMs < delayMs) return delayMs - elapsedMs;
  return LOADING_FRAME_MS - (elapsedMs % LOADING_FRAME_MS);
}
