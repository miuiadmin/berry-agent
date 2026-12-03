/**
 * 通用微光件单测（R77——2026-12-03 TUI 对标 Codex 批 3c 规范先行，07 篇 L271
 * R77 批注）：通用扫光带（2s／半宽 5／padding 10、blend + bold）纯函数锁形 +
 * summary_shimmer 节拍（新头 600ms 后每 4s 扫 1s、半宽 max(宽 × 0.1, 3)、alpha
 * 0.5 + 0.5 × 强度无 bold）+ 回退三形（非真彩整段 dim / RTL 整段 dim 单写 /
 * 动效关纯文本）。
 */
import { describe, expect, it } from 'vitest';
import { CellGrid, colorRgbOf } from '../../engine/index.js';
import { DARK_PALETTE, resolveTheme } from '../theme/index.js';
import {
  containsRtlOrArabicNumber,
  shimmerIntensity,
  shimmerStyleAt,
  summaryShimmerHalfWidth,
  summaryShimmerIntensity,
  summaryShimmerStyleAt,
  writeGenericShimmer,
  writeSummaryShimmer,
  type ShimmerBlend,
} from './shimmer.js';

/** 读回一行（未写格按空格、trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
  return out.trimEnd();
}

/** 真彩档主题（text 可展 + 探测 bg 在场）的 shimmer 混色对 */
const BLEND: ShimmerBlend = { base: { r: 216, g: 222, b: 233 }, highlight: { r: 30, g: 30, b: 30 } };

describe('通用扫光带（挖掘 35 轮 B0+B3 形——Codex shimmer.rs 同形）', () => {
  it('余弦带形：带心 1 / 带中点 0.5 / 带缘 0（含界）/ 带外 0；2s 周期 mod 复现', () => {
    // textCols=10 → span=30；nowMs=1000 → phase 0.5 → pos=15（带心落列位 5）
    expect(shimmerIntensity(5, 10, 1000)).toBe(1);
    expect(shimmerIntensity(7.5, 10, 1000)).toBe(0.5);
    expect(shimmerIntensity(10, 10, 1000)).toBe(0);
    expect(shimmerIntensity(0, 10, 0)).toBe(0);
    expect(shimmerIntensity(4, 10, 2000)).toBe(shimmerIntensity(4, 10, 0));
  });

  it('回退对：主题 text 缺席（内置板）→ base = (128,128,128)、highlight = 真探测底（theme.shimmer 回退链承接）', () => {
    const blend = resolveTheme(DARK_PALETTE, 'truecolor', { r: 16, g: 16, b: 16 }).shimmer;
    expect(blend).toEqual({ base: { r: 128, g: 128, b: 128 }, highlight: { r: 16, g: 16, b: 16 } });
    // t=0 → fg = base 恒 bold；t=1 → fg = round(highlight×0.9 + base×0.1)
    expect(shimmerStyleAt(0, blend)).toEqual({ fg: colorRgbOf(128, 128, 128), bold: true });
    expect(shimmerStyleAt(1, blend)).toEqual({ fg: colorRgbOf(27, 27, 27), bold: true });
  });

  it('真彩档混色：base 向探测 bg 混 t×0.9 + 恒 bold（裁决强度 0.9 的手工算术锁）', () => {
    expect(shimmerStyleAt(0, BLEND)).toEqual({ fg: colorRgbOf(216, 222, 233), bold: true });
    // t=1 → a=0.9 → round(30×0.9 + 216×0.1) = round(48.6) = 49
    expect(shimmerStyleAt(1, BLEND)).toEqual({ fg: colorRgbOf(49, 49, 50), bold: true });
  });

  it('非真彩档（blend 缺席）：整段静态 dim 单写——三档阶梯退役', () => {
    expect(shimmerStyleAt(0.9, undefined)).toMatchObject({ dim: true });
    expect(shimmerStyleAt(0.9, undefined).bold).toBeUndefined();
    const grid = new CellGrid(20, 1);
    writeGenericShimmer(grid, 0, 0, '正在加载更早…', 1234, undefined);
    expect(readRow(grid, 0, 20)).toBe('正在加载更早…');
    for (let col = 0; col < 7; col++) {
      expect(grid.getCell(0, col)?.style?.dim).toBe(true);
      expect(grid.getCell(0, col)?.style?.bold).toBeUndefined();
    }
  });

  it('真彩档逐字素着色随注入钟变（带过境字素升档、带外基色恒 bold）', () => {
    const text = '正在加载更早…'; // 宽 14 → span 34
    const at = (now: number): unknown[] => {
      const grid = new CellGrid(20, 1);
      writeGenericShimmer(grid, 0, 0, text, now, BLEND);
      return [grid.getCell(0, 0)?.style?.fg, grid.getCell(0, 6)?.style?.fg];
    };
    // now=0：带全外——两格皆 base
    expect(at(0)).toEqual([colorRgbOf(216, 222, 233), colorRgbOf(216, 222, 233)]);
    // now=1000（phase 0.5 → pos 17）：列 6 距 1 → t≈0.905 升档（fg 向 bg 混）；列 0 距 7 带外仍 base
    const [c0, c6] = at(1000);
    expect(c0).toEqual(colorRgbOf(216, 222, 233));
    expect(c6).not.toEqual(colorRgbOf(216, 222, 233));
  });
});

describe('summary_shimmer 节拍（R77——Codex summary_shimmer.rs 同形）', () => {
  it('半宽 = max(文本宽 × 0.1, 3)：短标签取下限、长标签随宽', () => {
    expect(summaryShimmerHalfWidth(7)).toBe(3);
    expect(summaryShimmerHalfWidth(50)).toBe(5);
  });

  it('起扫前 600ms 无带（全 0）、600ms 后带出现、每 4s 周期复现', () => {
    // 文本宽 10 → half 3；elapsed 599 → since 0 → sweep 0 → position −3：首字素中心 0.5 距 3.5 → 距比 >1 → 0
    expect(summaryShimmerIntensity(0.5, 10, 0)).toBe(0);
    expect(summaryShimmerIntensity(0.5, 10, 599)).toBe(0);
    // elapsed 1100（since 500 → sweep 0.5 → position = 0.5 × 16 − 3 = 5）：列 5 中心距 0 → 带心 1
    expect(summaryShimmerIntensity(5, 10, 1100)).toBe(1);
    // 4s 周期：600 + x 与 4600 + x 同相位
    for (const x of [0, 250, 500, 999]) {
      for (const col of [0.5, 3, 5, 9.5]) {
        expect(summaryShimmerIntensity(col, 10, 600 + x)).toBe(summaryShimmerIntensity(col, 10, 4600 + x));
      }
    }
    // 扫描外间隙（since 1500 → sweep 钳 1s → position 停在尾端）：带已离场——首半段 0
    expect(summaryShimmerIntensity(0.5, 10, 2100)).toBe(0);
  });

  it('alpha 0.5 + 0.5 × 强度只变亮度无 bold：带外半混底色、带心全前景', () => {
    const out = summaryShimmerStyleAt(0, BLEND);
    expect(out.fg).toEqual(colorRgbOf(123, 126, 132)); // 逐通道 round(基色×0.5 + 底×0.5)：216→123 / 222→126 / 233→132
    expect(out.bold).toBeUndefined();
    expect(out.dim).toBeUndefined();
    expect(summaryShimmerStyleAt(1, BLEND)).toEqual({ fg: colorRgbOf(216, 222, 233) });
  });

  it('RTL 单段 dim：含希伯来／阿拉伯／阿拉伯数字 header 整段 dim 单写（不逐格着色）；blend 缺席同形', () => {
    for (const text of ['שלום עולם', 'Checking שָׁלוֹם (test.rs) 123', 'Checking lines ١٢-٣٤', 'مرحبا']) {
      expect(containsRtlOrArabicNumber(text)).toBe(true);
      const grid = new CellGrid(40, 1);
      writeSummaryShimmer(grid, 0, 0, text, 1100, true, BLEND);
      const first = grid.getCell(0, 0)?.style;
      expect(first?.dim).toBe(true);
      expect(first?.fg).toBeUndefined();
      expect(readRow(grid, 0, 40)).toBe(text);
    }
    expect(containsRtlOrArabicNumber('正在对话中 Working 123')).toBe(false);
    // blend 缺席（非真彩）：整段 dim
    const grid = new CellGrid(20, 1);
    writeSummaryShimmer(grid, 0, 0, '正在对话中', 1100, true, undefined);
    expect(grid.getCell(0, 0)?.style?.dim).toBe(true);
    expect(grid.getCell(0, 4)?.style?.dim).toBe(true);
  });

  it('Reduced（动效关）纯文本：零样式写出', () => {
    const grid = new CellGrid(20, 1);
    writeSummaryShimmer(grid, 0, 0, '正在对话中', 1100, false, BLEND);
    expect(readRow(grid, 0, 20)).toBe('正在对话中');
    // 纯文本写出：格样式零 dim / 零 bold / 零 fg（空样式对象而非 undefined——engine 写出形）
    for (let col = 0; col < 5; col++) {
      expect(grid.getCell(0, col)?.style?.dim).toBeUndefined();
      expect(grid.getCell(0, col)?.style?.bold).toBeUndefined();
      expect(grid.getCell(0, col)?.style?.fg).toBeUndefined();
    }
  });

  it('逐字素按中心列位着色：带心字素全前景、带外半混、无 bold', () => {
    const text = 'Working'; // 宽 7 → half 3
    const fgAt = (elapsed: number, col: number): unknown => {
      const grid = new CellGrid(10, 1);
      writeSummaryShimmer(grid, 0, 0, text, elapsed, true, BLEND);
      return grid.getCell(0, col)?.style?.fg;
    };
    // elapsed 1100：sweep 0.5 → position = 0.5 × (7 + 6) − 3 = 3.5 → 'k'（列 3，中心 3.5）带心 → 全前景 base
    expect(fgAt(1100, 3)).toEqual(colorRgbOf(216, 222, 233));
    // 'W'（列 0，中心 0.5）距 3 → 距比 1 → 强度 0 → 半混
    expect(fgAt(1100, 0)).toEqual(colorRgbOf(123, 126, 132));
    const grid = new CellGrid(10, 1);
    writeSummaryShimmer(grid, 0, 0, text, 1100, true, BLEND);
    expect(grid.getCell(0, 3)?.style?.bold).toBeUndefined();
  });
});
