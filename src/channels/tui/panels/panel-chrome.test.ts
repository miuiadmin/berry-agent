/**
 * panel-chrome 公共步进件测试（挖掘 35 轮 B6——codex scroll_state 单步环绕/
 * 翻页夹取分立律 berry 化）：picker 族光标步进与溢出指示视口收敛的单源纯
 * 函数锁——单步 ±1 环绕（顶↑绕底、底↓绕顶）、大步（翻页/滚轮/端跳）仍
 * 夹取、空表守卫；三行预留收窄窗（视口 ≥3 且溢出才立边行、光标逐轮重夹
 * 取三轮封顶、条目+边行实占恰满视口）；选中行样式单源三档降级链与整行
 * 填充（TUI 对标 Codex 批 R29/spec-12——填充形 / inverse 回退、次级段去
 * bold、保自身 fg、窄宽截断行仍整行填充）。
 */
import { describe, expect, it } from 'vitest';
import { CellGrid } from '../../engine/index.js';
import { DARK_PALETTE, DEFAULT_THEME, resolveTheme } from '../theme/index.js';
import * as listViewport from '../surface/list-viewport.js';
import {
  activeRowStyleOf,
  activeSecondaryStyleOf,
  fitIndicatorViewport,
  paintSelectionRow,
  selectedSpanStyleOf,
  stepCursorWrap,
} from './panel-chrome.js';

describe('stepCursorWrap 单步环绕步进（挖掘 35 轮 B6）', () => {
  it('单步 ±1 环绕：底行 ↓ 绕顶、顶行 ↑ 绕底、中间常规步进', () => {
    expect(stepCursorWrap(4, 1, 5)).toBe(0); // 尾行（4/5）↓——绕回首
    expect(stepCursorWrap(0, -1, 5)).toBe(4); // 首行 ↑——绕回尾
    expect(stepCursorWrap(2, 1, 5)).toBe(3); // 中间常规
    expect(stepCursorWrap(2, -1, 5)).toBe(1); // 中间常规
    expect(stepCursorWrap(0, 1, 1)).toBe(0); // 单条目表——环绕恒自身（↑↓ 不抛不断）
    expect(stepCursorWrap(0, -1, 1)).toBe(0);
  });

  it('大步仍夹取（翻页/滚轮/端跳——分立律：单步环绕 ≠ 大步环绕）', () => {
    expect(stepCursorWrap(1, 3, 5)).toBe(4); // +3 滚轮——尾夹取不绕
    expect(stepCursorWrap(3, -3, 5)).toBe(0); // -3 滚轮——首夹取不绕
    expect(stepCursorWrap(1, 99, 5)).toBe(4); // 翻页大步越界——尾夹取
    expect(stepCursorWrap(3, -99, 5)).toBe(0); // 翻页大步越界——首夹取
  });

  it('空表守卫（count=0 恒 0——调用方另有 length>0 门，本件内置防御位）', () => {
    expect(stepCursorWrap(0, 1, 0)).toBe(0);
    expect(stepCursorWrap(0, -1, 0)).toBe(0);
  });
});

describe('fitIndicatorViewport 溢出指示视口收敛（39 池件 S——三行预留收窄窗单源）', () => {
  it('矮窗/不溢出零边行：on=false 原窗直排（cap=viewHeight、offset 透传）', () => {
    expect(fitIndicatorViewport(2, 0, 1, 5)).toEqual({ offset: 0, cap: 2, on: false }); // 视口 <3 行零边行
    expect(fitIndicatorViewport(3, 0, 1, 3)).toEqual({ offset: 0, cap: 3, on: false }); // 恰满不溢出
    expect(fitIndicatorViewport(8, 3, 5, 8)).toEqual({ offset: 3, cap: 8, on: false }); // 中窗不溢出透传
  });

  it('首窗只立下边行：无上预留 + 下预留 1（cap=4、4+1 恰满 5）', () => {
    expect(fitIndicatorViewport(5, 0, 0, 20)).toEqual({ offset: 0, cap: 4, on: true });
  });

  it('中段双边行：上/下各预留 1（cap=viewHeight-2=3、1+3+1 恰满 5）', () => {
    expect(fitIndicatorViewport(5, 5, 6, 20)).toEqual({ offset: 5, cap: 3, on: true });
  });

  it('尾窗下边行退役：窗下余量 0 不再下预留（cap=4、上边行+4 恰满 5）', () => {
    expect(fitIndicatorViewport(5, 16, 18, 20)).toEqual({ offset: 16, cap: 4, on: true });
  });

  it('光标越窗提窗/压窗：预留翻转后逐轮重收敛（三轮封顶内的钳位语义）', () => {
    // 提窗：cursor=2 远低于 offset=10 → off 提回光标（上边行随 off>0 再立、cap 收敛 3）
    expect(fitIndicatorViewport(5, 10, 2, 20)).toEqual({ offset: 2, cap: 3, on: true });
    // 压窗：cursor=19 越出 offset=0 收窄窗 → off 压至尾窗（尾余量 0 下边行退役）
    expect(fitIndicatorViewport(5, 0, 19, 20)).toEqual({ offset: 16, cap: 4, on: true });
  });

  it('收敛不动点不变式：产出 offset 复跑稳定 + 光标恒在收窄窗内（含 on=false 域）', () => {
    const cases: Array<[number, number, number, number]> = [
      [5, 0, 19, 20],
      [5, 10, 2, 20],
      [9, 4, 0, 30],
      [9, 25, 29, 30],
      [4, 1, 3, 12],
      [3, 0, 7, 8],
    ];
    for (const [vh, off0, cur, count] of cases) {
      const first = fitIndicatorViewport(vh, off0, cur, count);
      const second = fitIndicatorViewport(vh, first.offset, cur, count);
      expect(second).toEqual(first); // 三轮封顶——复跑不动点（防不收敛摆动）
      expect(cur).toBeGreaterThanOrEqual(first.offset);
      expect(cur).toBeLessThan(first.offset + first.cap); // 预留行不遮在选行
    }
  });
});

describe('选中行样式单源（TUI 对标 Codex 批 R29/spec-12——填充形三档降级链）', () => {
  const DARK_BG = { r: 30, g: 30, b: 30 };

  it('truecolor 探测在场：整行 bg = 填充色、fg = 其上可读色、bold、无 inverse（修前红：fg accent 无 bg）', () => {
    const theme = resolveTheme(DARK_PALETTE, 'truecolor', DARK_BG);
    const active = activeRowStyleOf(theme);
    expect(active.bg).toEqual(theme.selectionBg); // 填充底
    expect(active.fg).toBe('#00002e'); // 深藏青 (0,0,46) 对比达标直出——非 accent
    expect(active.fg).not.toEqual(theme.accent);
    expect(active.bold).toBe(true);
    expect(active.inverse).toBeUndefined();
  });

  it('256 档：bg = rgbTo256 降采填充、fg = 16 黑、bold', () => {
    const theme = resolveTheme(DARK_PALETTE, '256', DARK_BG);
    const active = activeRowStyleOf(theme);
    expect(active.bg).toBe(75); // Blue 200 → (1,3,5) → 75
    expect(active.fg).toBe(16);
    expect(active.bold).toBe(true);
    expect(active.inverse).toBeUndefined();
  });

  it('16 档 / 探测缺席：回退 inverse + bold、无 fg/bg（codex fallback 分支同构）', () => {
    for (const theme of [
      DEFAULT_THEME,
      resolveTheme(DARK_PALETTE, 'truecolor'),
      resolveTheme(DARK_PALETTE, '16', DARK_BG),
    ]) {
      const active = activeRowStyleOf(theme);
      expect(active.inverse).toBe(true);
      expect(active.bold).toBe(true);
      expect(active.fg).toBeUndefined();
      expect(active.bg).toBeUndefined();
    }
  });

  it('次级段样式：同底（bg / inverse）、去 dim、不 bold', () => {
    const filled = activeSecondaryStyleOf(resolveTheme(DARK_PALETTE, 'truecolor', DARK_BG));
    expect(filled.bg).toBe('#63a8f8');
    expect(filled.fg).toBe('#00002e');
    expect(filled.bold).toBeUndefined();
    expect(filled.dim).toBeUndefined();
    expect(filled.inverse).toBeUndefined();
    const fallback = activeSecondaryStyleOf(DEFAULT_THEME);
    expect(fallback.inverse).toBe(true);
    expect(fallback.bold).toBeUndefined();
  });

  it('selectedSpanStyleOf：填充档保自身 fg、dim 段去 dim 不 bold；回退档 inverse 不保自身 fg', () => {
    const filled = resolveTheme(DARK_PALETTE, 'truecolor', DARK_BG);
    // 无自身样式 → 主段（缺省可读色 + bold）
    expect(selectedSpanStyleOf(filled, undefined)).toEqual(activeRowStyleOf(filled));
    // 自身语义 fg（error）→ 保留前景 + 整行 bg + bold
    const withFg = selectedSpanStyleOf(filled, { fg: filled.error });
    expect(withFg.fg).toEqual(filled.error);
    expect(withFg.bg).toBe('#63a8f8');
    expect(withFg.bold).toBe(true);
    // 自身 dim（次级段）→ 去 dim、不 bold、保自身 fg
    const dimmed = selectedSpanStyleOf(filled, { fg: filled.secondary, dim: true });
    expect(dimmed.dim).toBeUndefined();
    expect(dimmed.bold).toBeUndefined();
    expect(dimmed.fg).toEqual(filled.secondary);
    expect(dimmed.bg).toBe('#63a8f8');
    // 回退档：inverse；dim 段 inverse 不 bold；不保自身 fg
    expect(selectedSpanStyleOf(DEFAULT_THEME, { fg: DEFAULT_THEME.error })).toEqual({ inverse: true, bold: true });
    expect(selectedSpanStyleOf(DEFAULT_THEME, { dim: true })).toEqual({ inverse: true });
  });

  it('paintSelectionRow：整行铺选中样式空格到区域右缘（窄宽截断行仍整行填充）', () => {
    const theme = resolveTheme(DARK_PALETTE, 'truecolor', DARK_BG);
    const grid = new CellGrid(12, 2);
    // 先写短文本（宽 4）再铺底 → 铺底须在文本之前；此处验证铺底覆盖整行
    paintSelectionRow(grid, 0, 0, 12, activeRowStyleOf(theme));
    for (let c = 0; c < 12; c++) {
      expect(grid.getCell(0, c)?.style?.bg).toBe('#63a8f8');
    }
    // 非零 col 起 + 部分宽：只铺 [col, col+width)
    paintSelectionRow(grid, 1, 3, 5, activeRowStyleOf(theme));
    for (let c = 3; c < 8; c++) expect(grid.getCell(1, c)?.style?.bg).toBe('#63a8f8');
    expect(grid.getCell(1, 2)?.style?.bg).toBeUndefined();
    expect(grid.getCell(1, 8)?.style?.bg).toBeUndefined();
    // 回退档：铺 inverse + bold 空格（无 bg）
    paintSelectionRow(grid, 1, 0, 2, activeRowStyleOf(DEFAULT_THEME));
    expect(grid.getCell(1, 0)?.style?.inverse).toBe(true);
    expect(grid.getCell(1, 0)?.style?.bold).toBe(true);
  });
});

describe('B7 收编再出（fitIndicatorViewport / stepCursorWrap 实现迁 surface/list-viewport.ts 单源）', () => {
  it('panel-chrome 原名再出与单源件同体（引用相等——既有调用方零破坏、零双实现）', () => {
    expect(fitIndicatorViewport).toBe(listViewport.fitIndicatorViewport);
    expect(stepCursorWrap).toBe(listViewport.stepCursorWrap);
  });
});
