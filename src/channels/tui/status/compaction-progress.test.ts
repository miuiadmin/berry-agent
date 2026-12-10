/**
 * 态⑤ 压缩进度呈现律——纯函数与常量契约锁（07 篇 L271 2026-12-09 批注 ⑤⑥）：
 * - 目标比率 = min(0.95, 已产出 / 预算)（未完成不显满格；非正值 / 缺席 = 不定形）；
 * - 缓动 = 显示比率向目标单调趋近（渲染期按注入钟现算）；done 扫满为有限拍
 *   （必在缓动延后上限常量前到满）；
 * - 条形 20 格、实心格数 = Math.round(显示比率 × 20)（同 /usage 条形取整）；
 * - 不定形条纹 = 20 格内等距短段循环位移；
 * - 详情行两形文案与让位梯（读数段先让 → 条形整段让 → 阶段词保整 → 整段
 *   ellipsize）；动效关不定形条形段缺席（冻结条纹会被误读成确定比率）。
 */
import { describe, expect, it } from 'vitest';
import {
  COMPACTION_BAR_CELLS,
  COMPACTION_DONE_SWEEP_MS,
  COMPACTION_MARQUEE_PATTERN,
  COMPACTION_MARQUEE_STEP_MS,
  COMPACTION_SETTLE_MAX_MS,
  COMPACTION_STAGE_TEXT,
  approachCompactionRatio,
  compactionBarCells,
  compactionBarText,
  compactionDetailLine,
  compactionDetailSegments,
  compactionMarqueeBarText,
  compactionMarqueeOffset,
  compactionTargetRatio,
  sweepCompactionRatio,
  type CompactionProgressView,
} from './compaction-progress.js';

/** 视图夹具（缺省 = active 确定形；逐字段覆盖） */
function viewOf(overrides: Partial<CompactionProgressView> = {}): CompactionProgressView {
  return {
    startedAt: 1_000,
    phase: 'active',
    determinate: true,
    reachedRatio: 0.5,
    doneArrivedAt: null,
    r0: null,
    generatedChars: 6_000,
    targetChars: 12_000,
    ...overrides,
  };
}

describe('compactionTargetRatio（目标比率 = min(0.95, 已产出 / 预算)）', () => {
  it('常规比率与 95% 封顶（生成中不显满格）', () => {
    expect(compactionTargetRatio(0, 100)).toBe(0);
    expect(compactionTargetRatio(50, 100)).toBe(0.5);
    expect(compactionTargetRatio(95, 100)).toBe(0.95);
    expect(compactionTargetRatio(96, 100)).toBe(0.95);
    expect(compactionTargetRatio(1_000, 100)).toBe(0.95);
  });

  it('预算缺席 / 非正 / 已产出缺席 = null（界面侧落不定形——缺席值不得进格数换算）', () => {
    expect(compactionTargetRatio(50, 0)).toBeNull();
    expect(compactionTargetRatio(50, -1)).toBeNull();
    expect(compactionTargetRatio(null, 100)).toBeNull();
    expect(compactionTargetRatio(50, null)).toBeNull();
    expect(compactionTargetRatio(undefined, undefined)).toBeNull();
  });

  it('已产出负值按 0 钳（防御位）', () => {
    expect(compactionTargetRatio(-3, 100)).toBe(0);
  });
});

describe('approachCompactionRatio（向目标单调趋近——逐拍不回退不越顶）', () => {
  it('起点拍 = 锚值；随时间单调趋近目标；远拍贴顶', () => {
    const target = 0.95;
    expect(approachCompactionRatio(0, target, 0)).toBe(0);
    const r1 = approachCompactionRatio(0, target, 160);
    const r2 = approachCompactionRatio(0, target, 320);
    expect(r1).toBeGreaterThan(0);
    expect(r2).toBeGreaterThan(r1);
    expect(r2).toBeLessThan(target);
    expect(approachCompactionRatio(0, target, 60_000)).toBeCloseTo(target, 6);
  });

  it('锚值已高于目标（防御形）时不回退、不超过锚值', () => {
    expect(approachCompactionRatio(0.9, 0.5, 160)).toBe(0.9);
  });
});

describe('sweepCompactionRatio（done 扫满有限拍——必在缓动延后上限前到满）', () => {
  it('线性扫满：0 → 1，中点 0.5，到点后钳 1', () => {
    expect(sweepCompactionRatio(0, 0)).toBe(0);
    expect(sweepCompactionRatio(0, COMPACTION_DONE_SWEEP_MS / 2)).toBeCloseTo(0.5, 6);
    expect(sweepCompactionRatio(0, COMPACTION_DONE_SWEEP_MS)).toBe(1);
    expect(sweepCompactionRatio(0, 10_000)).toBe(1);
  });

  it('自非零 r0 起扫（bar 自已显示的格位续满，不跳回空格）', () => {
    expect(sweepCompactionRatio(0.6, 0)).toBe(0.6);
    expect(sweepCompactionRatio(0.6, COMPACTION_DONE_SWEEP_MS / 2)).toBeCloseTo(0.8, 6);
    expect(sweepCompactionRatio(0.6, COMPACTION_DONE_SWEEP_MS)).toBe(1);
  });

  it('到点前一拍（上限常量 − 一个 32ms 帧距）已满——变异锚：时间常数取大即红', () => {
    // 32 = TICK_INTERVAL_MS（R77 帧距；后端组件节拍）
    expect(sweepCompactionRatio(0, COMPACTION_SETTLE_MAX_MS - 32)).toBe(1);
    expect(COMPACTION_DONE_SWEEP_MS).toBeLessThan(COMPACTION_SETTLE_MAX_MS);
  });
});

describe('条形（20 格；实心格数 = Math.round(显示比率 × 20)）', () => {
  it('格数取整（含半格位 Math.round 两向锁）', () => {
    expect(COMPACTION_BAR_CELLS).toBe(20);
    expect(compactionBarCells(0)).toBe(0);
    expect(compactionBarCells(0.025)).toBe(1); // 0.5 → 1（Math.round 取上）
    expect(compactionBarCells(0.27)).toBe(5); // 5.4 → 5
    expect(compactionBarCells(0.95)).toBe(19);
    expect(compactionBarCells(1)).toBe(20);
    expect(compactionBarCells(-1)).toBe(0); // 钳下界
    expect(compactionBarCells(2)).toBe(20); // 钳上界
  });

  it('确定形条形文本逐格（█ 实心 / ░ 空）', () => {
    expect(compactionBarText(0.25)).toBe(`[${'█'.repeat(5)}${'░'.repeat(15)}]`);
    expect(compactionBarText(1)).toBe(`[${'█'.repeat(20)}]`);
  });
});

describe('不定形条纹（20 格内等距短段循环位移）', () => {
  it('图样 = 短段循环位移；步进按件内常量', () => {
    expect(COMPACTION_MARQUEE_PATTERN.length).toBe(4);
    expect(compactionMarqueeOffset(0)).toBe(0);
    expect(compactionMarqueeOffset(COMPACTION_MARQUEE_STEP_MS)).toBe(1);
    expect(compactionMarqueeOffset(COMPACTION_MARQUEE_STEP_MS * 4)).toBe(0); // 周期回卷
    expect(compactionMarqueeBarText(0)).toBe(`[${COMPACTION_MARQUEE_PATTERN.repeat(5)}]`);
    const shifted = compactionMarqueeBarText(COMPACTION_MARQUEE_STEP_MS);
    expect(shifted).toHaveLength(22); // 20 格 + 两括号
    expect(shifted).not.toBe(compactionMarqueeBarText(0));
    expect(shifted).toBe(`[${'░░░█'.repeat(5)}]`);
  });
});

describe('详情行两形（⑤ 形态）', () => {
  it('确定形读数段：已产出走定宽形（` 3.2K`）、预算不补位、量纲「字」', () => {
    const segments = compactionDetailSegments({
      view: viewOf({ generatedChars: 3_200, targetChars: 12_000 }),
      displayRatio: 0.27,
      elapsedMs: 0,
      animations: true,
    });
    expect(segments.bar).toBe(`[${'█'.repeat(5)}${'░'.repeat(15)}]`);
    expect(segments.stage).toBe(COMPACTION_STAGE_TEXT);
    expect(segments.readings).toBe(' ·  3.2K / 12K 字');
  });

  it('不定形无读数段；动效开 = 条纹条形；动效关 = 条形段整段缺席只留阶段词', () => {
    const indeterminate = viewOf({
      phase: 'active',
      determinate: false,
      reachedRatio: 0,
      generatedChars: null,
      targetChars: null,
    });
    const on = compactionDetailSegments({ view: indeterminate, displayRatio: 0, elapsedMs: 0, animations: true });
    expect(on.bar).toBe(`[${COMPACTION_MARQUEE_PATTERN.repeat(5)}]`);
    expect(on.readings).toBe('');
    const off = compactionDetailSegments({ view: indeterminate, displayRatio: 0, elapsedMs: 0, animations: false });
    expect(off.bar).toBe('');
    expect(off.readings).toBe('');
  });

  it('done 拍仍不定形转确定形：读数段缺席（自空格扫满）、条形在场', () => {
    const doneConverted = viewOf({
      phase: 'easing',
      determinate: true,
      reachedRatio: 0,
      doneArrivedAt: 2_000,
      r0: 0,
      generatedChars: null,
      targetChars: null,
    });
    const segments = compactionDetailSegments({
      view: doneConverted,
      displayRatio: 0.5,
      elapsedMs: 160,
      animations: true,
    });
    expect(segments.readings).toBe('');
    expect(segments.bar).toBe(`[${'█'.repeat(10)}${'░'.repeat(10)}]`);
  });

  it('让位梯：读数段先让 → 条形整段让 → 阶段词保整 → 整段 ellipsize', () => {
    const view = viewOf({ generatedChars: 3_200, targetChars: 12_000 });
    const full = compactionDetailLine({ view, displayRatio: 0.27, elapsedMs: 0, animations: true, contentWidth: 80 });
    expect(full).toBe(`[${'█'.repeat(5)}${'░'.repeat(15)}] ${COMPACTION_STAGE_TEXT} ·  3.2K / 12K 字`);
    // 读数段整段让（含 `·` 与 ` 字`）——条形与阶段词保整（全形 48 列、本形 31 列）
    const noReadings = compactionDetailLine({
      view,
      displayRatio: 0.27,
      elapsedMs: 0,
      animations: true,
      contentWidth: 40,
    });
    expect(noReadings).toBe(`[${'█'.repeat(5)}${'░'.repeat(15)}] ${COMPACTION_STAGE_TEXT}`);
    // 条形整段让（不缩格——缩格会误报比率）——阶段词保整
    const stageOnly = compactionDetailLine({
      view,
      displayRatio: 0.27,
      elapsedMs: 0,
      animations: true,
      contentWidth: 10,
    });
    expect(stageOnly).toBe(COMPACTION_STAGE_TEXT);
    // 阶段词亦装不下——整段 ellipsize
    const squeezed = compactionDetailLine({
      view,
      displayRatio: 0.27,
      elapsedMs: 0,
      animations: true,
      contentWidth: 4,
    });
    expect(squeezed).not.toBeNull();
    expect(squeezed).not.toBe(COMPACTION_STAGE_TEXT);
    expect(squeezed!.endsWith('…')).toBe(true);
  });

  it('不定形让位梯首档跳过（无读数段）：条形整段让 → 阶段词保整', () => {
    const view = viewOf({ determinate: false, reachedRatio: 0, generatedChars: null, targetChars: null });
    expect(compactionDetailLine({ view, displayRatio: 0, elapsedMs: 0, animations: true, contentWidth: 40 })).toBe(
      `[${COMPACTION_MARQUEE_PATTERN.repeat(5)}] ${COMPACTION_STAGE_TEXT}`,
    );
    expect(compactionDetailLine({ view, displayRatio: 0, elapsedMs: 0, animations: true, contentWidth: 10 })).toBe(
      COMPACTION_STAGE_TEXT,
    );
  });

  it('内容宽 ≤ 0 = 详情行缺席（屏宽下界 5 的守卫形）', () => {
    const view = viewOf();
    expect(
      compactionDetailLine({ view, displayRatio: 0.5, elapsedMs: 0, animations: true, contentWidth: 0 }),
    ).toBeNull();
  });
});
