/**
 * `ListSelectionView` 组件级帧断言（tui-screen 设计稿 §9.1「`ListSelectionView` 一套用例」
 * ——07 篇 L211 R165–R171 / L467 R84·R168 批注落码锁）：
 * - 宽 `{120, 100, 80, 40, 20}` × 高 `{足, 紧, 极小}` 帧网格（行数 / 缩进列 / 段起止列）；
 * - 选中行每列 bg 相等（对偶 `selection_picker_tests.rs:95-105`）+ 16 档 inverse 回退；
 * - `autoNumberShortcuts` 编号与第 10 行起空槽、数字键直达（key / text 双轨）、` (current)` 后缀；
 * - 描述列三档布局与 70% 帽、`auto-all-rows` 列稳、折行续行对齐描述列；
 * - 搜索三分（去编号时点 / Esc 退搜索 / 空结果 Enter 取消 / `normalizePastedQuery`）；
 * - 8 行帽 + 上下指示位恒预留 + 让位序逐段帧断言；页脚两段着色与整段让位；
 * - `confirmation()` 居中几何与预选安全项；`tabs` 切页清搜索重置滚动与 `renderTabBar` 滑窗；
 * - `sideContent` 宽屏并排 / 窄屏堆叠；`setMaxHeight` 注入后窗行收缩；
 * - `presentation()` / `completion()` 与 `ViewStack` 协同；次要动作 / 显式确认 / 禁用行 /
 *   子项字母 / 分类标签 / 节头行。
 * 断言只锁结构与样式类，不断言 AI 生成文本。
 */
import { describe, expect, it, vi } from 'vitest';
import {
  type CellBuffer,
  CellGrid,
  type CellStyle,
  type InputEvent,
  type Region,
  stringWidth,
} from '../../engine/index.js';
import { DARK_PALETTE, LIGHT_PALETTE, resolveTheme, type ResolvedTheme } from '../theme/index.js';
import { displayLabel } from '../keys/hint.js';
import { ViewStack } from './view-stack.js';
import { BottomArea, centeredDialogWidth } from './bottom-area.js';
import { createFixedLayout } from './types.js';
// N-5：fitDescColumn 的参数类型自出口面具名可用（DisplayRow / ColumnConfig）
import { type ColumnConfig, type DisplayRow } from './index.js';
import {
  DEFAULT_MAX_VISIBLE_ROWS,
  fitDescColumn,
  ListSelectionView,
  normalizePastedQuery,
  renderTabBar,
  sideBySideLayoutWidths,
  type SelectionItem,
} from './list-selection-view.js';

/* ---------------- 夹具 ---------------- */

/** 16 档缺省主题（accent / selectionBg 缺席——inverse + bold 回退档） */
const T16 = resolveTheme(DARK_PALETTE, '16');
/** truecolor 暗底探测在场（selectionBg 动态腿产出） */
const TC = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
/** truecolor 暗底、无 userMessageBg（平面布局——无 surface inset） */
const TC_FLAT: ResolvedTheme = Object.freeze({ ...TC, userMessageBg: undefined });

const FOOTER: readonly { keys: string; label: string }[] = [
  { keys: 'enter', label: '选定' },
  { keys: 'esc', label: '返回' },
];

function key(k: string, mods: { ctrl?: boolean; alt?: boolean; shift?: boolean; meta?: boolean } = {}): InputEvent {
  return {
    kind: 'key',
    key: k,
    ctrl: mods.ctrl ?? false,
    alt: mods.alt ?? false,
    shift: mods.shift ?? false,
    meta: mods.meta ?? false,
    phase: 'press',
  };
}

function text(t: string): InputEvent {
  return { kind: 'text', text: t };
}

/** 读回一行纯文本（未写格按空格，宽字素续格跳过，行尾空白裁去） */
function readRow(grid: CellGrid, row: number, col = 0, width = grid.columns - col): string {
  let out = '';
  for (let c = col; c < col + width; c++) {
    const cell = grid.getCell(row, c);
    if (cell === null) out += ' ';
    else if (cell.width !== 0) out += cell.grapheme;
  }
  return out.trimEnd();
}

function dump(grid: CellGrid, height = grid.rows, col = 0, width = grid.columns - col): string[] {
  return Array.from({ length: height }, (_, r) => readRow(grid, r, col, width));
}

/** 按量高落位渲染（编排层量高一次 → 区域 = 量高结果形） */
function renderView(view: ListSelectionView, width: number, height?: number): { grid: CellGrid; lines: string[] } {
  const h = height ?? view.measure(width);
  const grid = new CellGrid(width, Math.max(1, h));
  view.render(grid, { row: 0, col: 0, width, height: h });
  return { grid, lines: dump(grid, h) };
}

const items = (n: number): SelectionItem[] => Array.from({ length: n }, (_, i) => ({ name: `opt-${i}` }));

describe('ListSelectionView 帧网格（§9.1——宽 {120,100,80,40,20} × 高 {足,紧,极小}）', () => {
  const view = (): ListSelectionView =>
    new ListSelectionView({
      title: 'TITLE',
      footerHint: FOOTER,
      items: [
        { name: 'alpha', description: 'first option' },
        { name: 'beta', description: 'second option' },
        { name: 'gamma', description: 'third option' },
      ],
    });

  it.each([120, 100, 80, 40])('宽 %i：足高 = 头 1 + 间隙 1 + 行 3 + 页脚 1，名称列与描述列起列稳定', (width) => {
    const v = view();
    expect(v.measure(width)).toBe(6);
    const { lines } = renderView(v, width);
    expect(lines[0]!).toBe('TITLE');
    expect(lines[1]!).toBe('');
    expect(lines[2]!.startsWith('› 1. alpha')).toBe(true);
    expect(lines[4]!.startsWith('  3. gamma')).toBe(true);
    expect(lines[5]!).toBe('enter 选定 · esc 返回');
    // 描述列 = max 名称宽 + 2（`› 1. gamma` 10 列 → 12）
    expect(lines[2]!.indexOf('first option')).toBe(12);
    expect(lines[4]!.indexOf('third option')).toBe(12);
  });

  it('宽 20：窄窗描述折行、量高随之增长——头钉顶、页脚贴底、行宽不越 20', () => {
    const v = view();
    const height = v.measure(20);
    expect(height).toBeGreaterThan(6);
    const { lines } = renderView(v, 20);
    expect(lines[0]!).toBe('TITLE');
    expect(lines[1]!).toBe('');
    expect(lines[2]!.startsWith('› 1. alpha')).toBe(true);
    // 整段让位（R168）：21 列提示在 20 列窗放不下次段——行尾 `…` 收口
    expect(lines[height - 1]!).toBe('enter 选定 …');
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(20);
  });

  it.each([120, 100, 80, 40, 20])(
    '宽 %i：紧高（4 行）——头间隙让、第三行让、页脚保底在场（页脚只在饿死最低内容时才让）',
    (width) => {
      const { lines } = renderView(view(), width, 4);
      expect(lines[0]!).toBe('TITLE');
      expect(lines[1]!.startsWith('› 1. alpha')).toBe(true);
      // 宽 20 时首行描述折行占位——次项行位随之下移，仅宽窗断言次项在行 2
      if (width >= 21) expect(lines[2]!.startsWith('  2. beta')).toBe(true);
      // 窄窗整段让位：次段放不下——行尾 … 收口
      expect(lines[3]!).toBe(width >= 21 ? 'enter 选定 · esc 返回' : 'enter 选定 …');
    },
  );

  it.each([120, 100, 80, 40, 20])('宽 %i：极小（2 行）——页脚先让、头 1 行 + 光标行保底可视', (width) => {
    const { lines } = renderView(view(), width, 2);
    expect(lines[0]!).toBe('TITLE');
    expect(lines[1]!.startsWith('› 1. alpha')).toBe(true);
  });

  it.each([120, 80, 20])(
    '宽 %i：1 行——头让位、光标行独占（codex minimum_header 律：仅容 1 行时结果优先于头）',
    (width) => {
      const { lines } = renderView(view(), width, 1);
      expect(lines[0]!.startsWith('› 1. alpha')).toBe(true);
    },
  );

  it('宽 20 窄窗：长描述按宽折行、续行对齐描述列；量高随之增长', () => {
    const v = new ListSelectionView({
      items: [{ name: 'alpha', description: 'a very long description that wraps' }],
      columnWidthMode: 'auto-all-rows',
    });
    const height = v.measure(20);
    expect(height).toBeGreaterThan(1);
    const { lines } = renderView(v, 20);
    expect(lines[0]!.startsWith('› 1. alpha')).toBe(true);
    // 续行缩进到描述列 12（`› 1. alpha` 10 列 + 2）
    expect(lines[1]!.startsWith(' '.repeat(12))).toBe(true);
    expect(lines[1]!.trimStart()).not.toBe('');
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(20);
  });
});

describe('选中行整行填充（对偶 selection_picker_tests.rs:95-105——每列 bg 相等）', () => {
  it('truecolor：选中行每列 bg = selectionBg、fg 可读色 + bold；次级段同底不 bold；未选中行无 bg', () => {
    const v = new ListSelectionView({
      theme: TC_FLAT,
      items: [{ name: 'alpha', description: 'note' }, { name: 'beta' }],
    });
    const { grid, lines } = renderView(v, 40);
    expect(lines[0]!.startsWith('› 1. alpha')).toBe(true);
    for (let c = 0; c < 40; c++) expect(grid.getCell(0, c)?.style?.bg).toBe(TC.selectionBg);
    expect(grid.getCell(0, 0)?.grapheme).toBe('›');
    expect(grid.getCell(0, 0)?.style?.bold).toBe(true);
    expect(grid.getCell(0, 0)?.style?.inverse).toBeUndefined();
    // 描述段（col 12 起）：同底、不 bold、不 dim
    expect(grid.getCell(0, 12)?.style?.bg).toBe(TC.selectionBg);
    expect(grid.getCell(0, 12)?.style?.bold).toBeUndefined();
    expect(grid.getCell(0, 12)?.style?.dim).toBeUndefined();
    // 未选中行：无 bg、描述 dim
    expect(grid.getCell(1, 0)?.style?.bg).toBeUndefined();
    expect(lines[1]!).toBe('  2. beta');
  });

  it('16 档回退：选中行整行 inverse + bold（无 bg）、次级段 inverse 不 bold', () => {
    const v = new ListSelectionView({ items: [{ name: 'alpha', description: 'note' }, { name: 'beta' }] });
    const { grid } = renderView(v, 20);
    for (let c = 0; c < 20; c++) {
      expect(grid.getCell(0, c)?.style?.inverse).toBe(true);
      expect(grid.getCell(0, c)?.style?.bg).toBeUndefined();
    }
    expect(grid.getCell(0, 19)?.style?.bold).toBe(true);
    expect(grid.getCell(0, 12)?.style?.bold).toBeUndefined();
    expect(grid.getCell(1, 2)?.style?.inverse).toBeUndefined();
  });

  it('折行的选中行：每一续行同样整行填充', () => {
    const v = new ListSelectionView({
      theme: TC_FLAT,
      columnWidthMode: 'auto-all-rows',
      items: [{ name: 'alpha', description: 'a very long description that wraps' }],
    });
    const { grid, lines } = renderView(v, 20);
    expect(lines.length).toBeGreaterThan(1);
    for (let r = 0; r < lines.length; r++) {
      for (let c = 0; c < 20; c++) expect(grid.getCell(r, c)?.style?.bg).toBe(TC.selectionBg);
    }
  });
});

describe('autoNumberShortcuts 编号行形（R165）', () => {
  it('编号仅对启用非子项递增：禁用行 / 子项与第 10 行起等宽空槽', () => {
    const list: SelectionItem[] = [
      { name: 'first' },
      { name: 'off', disabled: true },
      { name: 'child', childLabel: 'a' },
      { name: 'second' },
      ...Array.from({ length: 8 }, (_, i) => ({ name: `opt-${i}` })),
    ];
    // 启用非子项序：first(1) second(2) opt-0(3) … opt-6(9) opt-7(第 10 → 空槽)
    const v = new ListSelectionView({ items: list, maxVisibleRows: null });
    const { lines } = renderView(v, 60);
    expect(lines[0]!).toBe('› 1. first');
    // 禁用行：空槽宽 = numberWidth(2) + 2 = 4 → 前缀 6 列后接名称（dim）
    expect(lines[1]!).toBe('      off');
    // 子项：mark + 4 空格 + 字母标（缩进于父项、不占数字位）
    expect(lines[2]!).toBe('     a. child');
    expect(lines[3]!).toBe('  2. second');
    expect(lines[4]!).toBe('  3. opt-0');
    expect(lines[10]!).toBe('  9. opt-6');
    // 第 10 个启用行起：等宽空槽（numberWidth 2 + 2 = 4 空格）
    expect(lines[11]!).toBe('      opt-7');
  });

  it('数字键 1–9 直达（key 轨与 kitty text 轨同判）——选定并收场', () => {
    const calls: string[] = [];
    const v = new ListSelectionView({ items: items(5), onSelect: (item) => calls.push(item.name) });
    expect(v.handleEvent(key('3'))).toBe(true);
    expect(calls).toEqual(['opt-2']);
    expect(v.completion()).toBe('accepted');
    const v2 = new ListSelectionView({ items: items(5), onSelect: (item) => calls.push(item.name) });
    v2.handleEvent(text('5'));
    expect(calls).toEqual(['opt-2', 'opt-4']);
  });

  it('数字位跳过禁用行与子项：第 2 个启用非子项行 = 数字 2', () => {
    const calls: string[] = [];
    const v = new ListSelectionView({
      items: [{ name: 'off', disabled: true }, { name: 'child', childLabel: 'a' }, { name: 'one' }, { name: 'two' }],
      onSelect: (item) => calls.push(item.name),
    });
    v.handleEvent(text('2'));
    expect(calls).toEqual(['two']);
  });

  it('autoNumberShortcuts 关闭：行前缀只剩沟槽；displayShortcut 替代数字位', () => {
    const v = new ListSelectionView({
      autoNumberShortcuts: false,
      items: [{ name: 'x', displayShortcut: 's' }, { name: 'y' }],
    });
    const { lines } = renderView(v, 20);
    expect(lines[0]!).toBe('› s. x');
    expect(lines[1]!).toBe('  y');
    const calls: string[] = [];
    v.onSelect = (item) => calls.push(item.name);
    v.handleEvent(text('s'));
    expect(calls).toEqual(['x']);
  });

  it('编号面 displayShortcut 以 ` (` 素色 + 键名键帽 bold + `)` 素色缀于名称后（R169——定形按 codex `append_shortcut`：括号素色、键名 `key_hint_style` bold + not dim）', () => {
    const chord = displayLabel('ctrl+v'); // 平台投影（macOS `⌃v` / Linux `^v` / 其余 `ctrl+v`）
    const v = new ListSelectionView({
      items: [
        { name: 'x', displayShortcut: 's' },
        { name: 'y', displayShortcut: 'ctrl+v' },
      ],
    });
    const { lines, grid } = renderView(v, 40);
    expect(lines[0]!).toBe('› 1. x (s)');
    expect(lines[1]!).toBe(`  2. y (${chord})`);
    // 行 0 在选：键名段随选中主样式（bold 保住、不 dim）；行 1 未选：括号素色（无 bold 无 dim）、
    //   键名段 bold 无 dim（修前红：整段 ` (s)` 一个主段——未选行键名无 bold）
    expect(grid.getCell(0, 8)?.grapheme).toBe('s');
    expect(grid.getCell(0, 8)?.style?.bold).toBe(true);
    expect(grid.getCell(0, 8)?.style?.dim).toBeUndefined();
    const keyCol = 8; // `  2. y (` 之后
    expect(grid.getCell(1, 7)?.grapheme).toBe('(');
    expect(grid.getCell(1, 7)?.style?.bold).toBeUndefined();
    expect(grid.getCell(1, 7)?.style?.dim).toBeUndefined();
    for (let c = keyCol; c < keyCol + stringWidth(chord); c++) {
      expect(grid.getCell(1, c)?.style?.bold).toBe(true);
      expect(grid.getCell(1, c)?.style?.dim).toBeUndefined();
    }
    expect(grid.getCell(1, keyCol + stringWidth(chord))?.grapheme).toBe(')');
    expect(grid.getCell(1, keyCol + stringWidth(chord))?.style?.bold).toBeUndefined();
    // 禁用行整行 dim（codex `is_disabled` 分支——键名段同 dim）
    const off = new ListSelectionView({ items: [{ name: 'x', displayShortcut: 's', disabled: true }] });
    const offGrid = renderView(off, 40).grid;
    expect(offGrid.getCell(0, 8)?.grapheme).toBe('s');
    expect(offGrid.getCell(0, 8)?.style?.dim).toBe(true);
    // 键名计入名称宽（描述列随之后移）：` (s)` 3 列 + 键宽
    const withDesc = new ListSelectionView({
      items: [{ name: 'x', displayShortcut: 's', description: 'd' }, { name: 'yy' }],
    });
    expect(renderView(withDesc, 40).lines[0]!.indexOf('d')).toBe(12); // `› 1. x (s)` 10 + 2
  });

  it('当前项后缀 ` (current)` 并入名称列（描述列随名称宽右移）；预选只认 `initialSelectedIndex`——`isCurrent` 不触发隐式预选', () => {
    const v = new ListSelectionView({
      items: [{ name: 'alpha', isCurrent: true, description: 'd' }, { name: 'beta' }],
    });
    expect(v.selectedIndex).toBe(0); // 无显式预选 → 首个启用行（恰为首行——与 isCurrent 无关）
    const { lines } = renderView(v, 40);
    expect(lines[0]!).toBe('› 1. alpha (current)  d');
    expect(lines[1]!).toBe('  2. beta');
    // F-4 勘正：修前注释与用例标题称「不可搜索面无显式预选时落首个 current 行」——实现从未如此
    // （规范机制 = `initialSelectedIdx`）；current 不在首行时选中仍落首启用行
    const unselected = new ListSelectionView({
      items: [{ name: 'beta' }, { name: 'alpha', isCurrent: true }, { name: 'gamma' }],
    });
    expect(unselected.selectedIndex).toBe(0);
    expect(renderView(unselected, 40).lines[1]!).toBe('  2. alpha (current)');
    // 消费位要光标落当前项即显式传其下标（codex `initialSelectedIdx` 对位——五枚 picker 同律：/model /thinking /permissions /theme /tui）
    const preselected = new ListSelectionView({
      items: [{ name: 'beta' }, { name: 'alpha', isCurrent: true }, { name: 'gamma' }],
      initialSelectedIndex: 1,
    });
    expect(preselected.selectedIndex).toBe(1);
    expect(renderView(preselected, 40).lines[1]!).toBe('› 2. alpha (current)');
    // 预选行禁用 → 回落首个启用行
    const disabledPreselect = new ListSelectionView({
      items: [{ name: 'beta' }, { name: 'alpha', disabled: true }, { name: 'gamma' }],
      initialSelectedIndex: 1,
    });
    expect(disabledPreselect.selectedIndex).toBe(0);
  });
});

describe('描述列三档布局与 70% 帽（R165）', () => {
  it('fitDescColumn：max 名称宽 + 2、帽 70%、auto-all-rows 量全行而 auto-visible 只量窗内', () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({
      actualIndex: i,
      prefix: i === 0 ? '› 1. ' : '  2. ',
      name: i === 9 ? 'x'.repeat(50) : `n${i}`,
      disabled: false,
      sectionHeader: false,
    }));
    // auto-visible：窗 [0, 8) 只量短名 → 5 + 2 + 2 = 9；auto-all-rows：含 50 长名 → 55 + 2 = 57 → 帽 70% of 80 = 56
    expect(
      fitDescColumn(rows, 0, 8, 80, { mode: 'auto-visible', nameColumnWidth: undefined, descriptionLayout: 'columns' }),
    ).toBe(9);
    expect(
      fitDescColumn(rows, 0, 8, 80, {
        mode: 'auto-all-rows',
        nameColumnWidth: undefined,
        descriptionLayout: 'columns',
      }),
    ).toBe(56);
    // 名称列覆写为下限
    expect(
      fitDescColumn(rows, 0, 8, 80, { mode: 'auto-visible', nameColumnWidth: 30, descriptionLayout: 'columns' }),
    ).toBe(32);
    // 窄宽 ≤ 1 列：无描述列
    expect(
      fitDescColumn(rows, 0, 8, 1, { mode: 'auto-visible', nameColumnWidth: undefined, descriptionLayout: 'columns' }),
    ).toBe(0);
  });

  it('70% 帽：长名 + 描述在 80 列——名称截断让位、描述自 56 列起', () => {
    const v = new ListSelectionView({
      items: [{ name: 'x'.repeat(60), description: 'desc' }],
      columnWidthMode: 'auto-all-rows',
    });
    const { lines } = renderView(v, 80);
    expect(lines[0]!.indexOf('desc')).toBe(56);
    expect(lines[0]!.startsWith(`› 1. ${'x'.repeat(48)}…`)).toBe(true);
  });

  it('columns 档：窄宽仍双列（描述按余宽折行）', () => {
    const v = new ListSelectionView({
      items: [{ name: 'x'.repeat(30), description: 'd' }],
      columnWidthMode: 'auto-all-rows',
    });
    const { lines } = renderView(v, 40);
    // descCol = min(70% × 40 = 28, 35 + 2) = 28；名称按 28 - 2 - 5 = 21 封顶截断
    expect(lines[0]!.indexOf('d')).toBe(28);
    expect(lines[0]!.startsWith(`› 1. ${'x'.repeat(20)}…`)).toBe(true);
  });

  it('hideWhenNarrow{24}：描述列余宽 < 24 即隐描述（名称全显、量高不增）', () => {
    const v = new ListSelectionView({
      items: [{ name: 'x'.repeat(30), description: 'd' }],
      columnWidthMode: 'auto-all-rows',
      descriptionLayout: { hideWhenNarrow: 24 },
    });
    expect(v.measure(40)).toBe(1);
    const { lines } = renderView(v, 40);
    expect(lines[0]!).toBe(`› 1. ${'x'.repeat(30)}`);
    // 宽 120：余宽 83 ≥ 24 → 双列回来
    const wide = renderView(v, 120);
    expect(wide.lines[0]!.endsWith('  d')).toBe(true);
  });

  it('selectedBelowWhenNarrow{24}：窄宽描述落页脚 note（dim），选中项切换随动；宽屏回双列', () => {
    const v = new ListSelectionView({
      items: [
        { name: 'x'.repeat(30), description: 'about x' },
        { name: 'y', description: 'about y' },
      ],
      columnWidthMode: 'auto-all-rows',
      descriptionLayout: { selectedBelowWhenNarrow: 24 },
    });
    expect(v.measure(40)).toBe(3); // 行 2 + note 1
    const { lines, grid } = renderView(v, 40);
    expect(lines[0]!).toBe(`› 1. ${'x'.repeat(30)}`);
    expect(lines[1]!).toBe('  2. y');
    expect(lines[2]!).toBe('about x');
    expect(grid.getCell(2, 0)?.style?.dim).toBe(true);
    v.handleEvent(key('down'));
    const after = renderView(v, 40);
    expect(after.lines[2]!).toBe('about y');
    expect(v.measure(120)).toBe(2);
    expect(renderView(v, 120).lines[0]!.endsWith('about x')).toBe(true);
  });

  it('SingleLine：超宽整行 … 截断不折行（描述尾让位）', () => {
    const v = new ListSelectionView({
      rowDisplay: 'single-line',
      items: [{ name: 'x'.repeat(30), description: 'd'.repeat(30) }],
      columnWidthMode: 'auto-all-rows',
    });
    expect(v.measure(40)).toBe(1);
    const { lines } = renderView(v, 40);
    expect(lines[0]!.length).toBe(40);
    expect(lines[0]!.endsWith('…')).toBe(true);
  });
});

describe('分类标签 / 节头行 / 禁用行', () => {
  it('categoryTag：标签 dim 列于描述前（描述列隐藏时仍保留行身份）', () => {
    const v = new ListSelectionView({ items: [{ name: 'a' }, { name: 'x', categoryTag: 'TAG', description: 'd' }] });
    const { lines, grid } = renderView(v, 40);
    expect(lines[1]!).toBe('  2. x  TAG d');
    expect(grid.getCell(1, 8)?.grapheme).toBe('T');
    expect(grid.getCell(1, 8)?.style?.dim).toBe(true);
    // 隐藏描述列（hideWhenNarrow 命中）时标签仍保留、紧随名称
    const narrow = new ListSelectionView({
      items: [{ name: 'x'.repeat(30), categoryTag: 'TAG', description: 'd' }],
      columnWidthMode: 'auto-all-rows',
      descriptionLayout: { hideWhenNarrow: 24 },
    });
    expect(renderView(narrow, 40).lines[0]!).toBe(`› 1. ${'x'.repeat(30)}  TAG`);
  });

  it('禁用行 dim、导航跳过、数字位不占；名称缀 `(disabled)`、禁用原因入描述位', () => {
    const calls: string[] = [];
    const v = new ListSelectionView({
      items: [{ name: 'a' }, { name: 'off', disabledReason: 'nope' }, { name: 'c' }],
      onSelect: (item) => calls.push(item.name),
    });
    const { lines, grid } = renderView(v, 40);
    // 描述列 = max(5 + 3 + 11, 6) + 2 = 21
    expect(lines[1]!).toBe('     off (disabled)  disabled: nope');
    expect(lines[1]!.indexOf('disabled:')).toBe(21);
    expect(grid.getCell(1, 6)?.style?.dim).toBe(true);
    expect(calls).toEqual([]);
    v.handleEvent(key('down'));
    expect(v.selectedIndex).toBe(2);
    v.handleEvent(key('up'));
    expect(v.selectedIndex).toBe(0);
  });

  it('节头行：不编号不可选（导航跳过）、secondary + bold 呈现', () => {
    const v = new ListSelectionView({
      items: [
        { name: 'Group', sectionHeader: true },
        { name: 'a' },
        { name: 'G2', sectionHeader: true },
        { name: 'b' },
      ],
    });
    expect(v.selectedIndex).toBe(1);
    const { lines, grid } = renderView(v, 40);
    expect(lines[0]!).toBe('     Group');
    expect(grid.getCell(0, 5)?.style?.bold).toBe(true);
    expect(grid.getCell(0, 5)?.style?.fg).toBe(T16.secondary);
    expect(lines[1]!).toBe('› 1. a');
    expect(lines[3]!).toBe('  2. b');
    v.handleEvent(key('down'));
    expect(v.selectedIndex).toBe(3);
    v.handleEvent(key('home'));
    expect(v.selectedIndex).toBe(1);
  });
});

describe('搜索模式三分与粘贴规范化（R166）', () => {
  const searchable: SelectionItem[] = ['alpha', 'beta', 'gamma'].map((name) => ({ name, searchValue: name }));

  it('immediate：搜索行恒占列表上方 1 行、去编号；打字过滤保留原选中；Enter 接受、Esc 取消', () => {
    const v = new ListSelectionView({ items: searchable, searchMode: 'immediate', searchPlaceholder: '输入以过滤' });
    expect(v.measure(40)).toBe(4); // 搜索 1 + 行 3
    let { lines } = renderView(v, 40);
    expect(lines[0]!).toBe('输入以过滤');
    expect(lines[1]!).toBe('› alpha'); // 去编号
    expect(v.searchFieldVisible).toBe(true);
    v.handleEvent(text('a'));
    ({ lines } = renderView(v, 40));
    expect(lines[0]!).toBe('a');
    expect(lines.slice(1)).toEqual(['› alpha', '  beta', '  gamma']); // 三项皆含 a——选中保留
    v.handleEvent(key('down'));
    v.handleEvent(key('backspace')); // 清查询（选中落 beta 不动）
    v.handleEvent(text('be'));
    expect(v.selectedIndex).toBe(1); // 过滤后原选中仍在——保留
    ({ lines } = renderView(v, 40));
    expect(lines).toEqual(['be', '› beta']);
    const calls: string[] = [];
    v.onSelect = (item) => calls.push(item.name);
    v.handleEvent(key('enter'));
    expect(calls).toEqual(['beta']);
    expect(v.completion()).toBe('accepted');
    const v2 = new ListSelectionView({ items: searchable, searchMode: 'immediate' });
    const cancels = vi.fn();
    v2.onCancel = cancels;
    v2.handleEvent(key('escape'));
    expect(cancels).toHaveBeenCalledTimes(1);
    expect(v2.completion()).toBe('cancelled');
  });

  it('immediate：backspace 删尾、paste 经 normalizePastedQuery 规范化接入查询', () => {
    const v = new ListSelectionView({ items: searchable, searchMode: 'immediate' });
    v.handleEvent(text('al'));
    v.handleEvent(key('backspace'));
    expect(v.searchQuery).toBe('a');
    v.handleEvent({ kind: 'paste', text: '  lp\nha  ' });
    expect(v.searchQuery).toBe('a lp ha');
    v.handleEvent({ kind: 'paste', text: '   ' });
    expect(v.searchQuery).toBe('a lp ha'); // 全空白粘贴忽略
  });

  it('normalizePastedQuery：trim + 空白折叠 + join；已有查询非空白尾先补一空格；全空白 null', () => {
    expect(normalizePastedQuery('  foo   bar\n')).toBe('foo bar');
    expect(normalizePastedQuery('   ')).toBeNull();
    expect(normalizePastedQuery('foo', 'x')).toBe(' foo');
    expect(normalizePastedQuery('foo', 'x ')).toBe('foo');
    expect(normalizePastedQuery('foo', '')).toBe('foo');
  });

  it('onDemand：搜索激活前编号在场、激活键后出搜索行并去编号；Esc 仅退搜索不收场；Enter 接受当前行', () => {
    const v = new ListSelectionView({ items: searchable, searchMode: { onDemand: '/' }, footerHint: FOOTER });
    expect(v.measure(40)).toBe(4); // 行 3 + 页脚 1（无搜索行）
    let { lines } = renderView(v, 40);
    expect(lines[0]!).toBe('› 1. alpha'); // 搜索激活后才去编号——此前编号在场
    expect(v.handleEvent(text('/'))).toBe(true);
    expect(v.searchFieldVisible).toBe(true);
    expect(v.measure(40)).toBe(5);
    let grid: CellGrid;
    ({ grid, lines } = renderView(v, 40));
    expect(lines[0]!).toBe('搜索 ›'); // 行尾空格由读回裁去
    expect(lines[1]!).toBe('› alpha');
    // 光标落于查询尾（标签宽 7）——簿记字段与缓冲光标声明同位（R166「有词显示词 + 光标」；
    // 修前红：只断簿记字段、去 buffer.setCursor 全绿——锁弱）
    expect(v.searchCursorPosition).toEqual({ row: 0, col: 7 });
    expect(grid.cursor).toMatchObject({ row: 0, col: 7, visible: true });
    v.handleEvent(text('be'));
    expect(v.selectedIndex).toBe(1);
    // 有词后光标随查询尾（`搜索 › be`——col 9）；另起视图断（不在 Esc 前插入渲染——
    // renderedItems 收紧会改 ensureVisible 窗）
    const typed = new ListSelectionView({ items: searchable, searchMode: { onDemand: '/' } });
    typed.handleEvent(text('/'));
    typed.handleEvent(text('be'));
    grid = renderView(typed, 40).grid;
    expect(grid.cursor).toMatchObject({ row: 0, col: 9 });
    const cancels = vi.fn();
    v.onCancel = cancels;
    v.handleEvent(key('escape'));
    expect(cancels).not.toHaveBeenCalled();
    expect(v.completion()).toBe('active');
    expect(v.searchFieldVisible).toBe(false);
    expect(v.searchQuery).toBe('');
    ({ lines } = renderView(v, 40));
    expect(lines[0]!).toBe('  1. alpha');
    expect(lines[1]!).toBe('› 2. beta'); // 退搜索后编号回来（全集位）、全行回归、选中保留
    const calls: string[] = [];
    v.onSelect = (item) => calls.push(item.name);
    v.handleEvent(text('/'));
    v.handleEvent(text('ga'));
    v.handleEvent(key('enter'));
    expect(calls).toEqual(['gamma']);
    expect(v.completion()).toBe('accepted');
  });

  it('onDemand：空结果 Enter 取消（onCancel + cancelled）；空结果占位「无匹配」', () => {
    const v = new ListSelectionView({ items: searchable, searchMode: { onDemand: '/' } });
    v.handleEvent(text('/'));
    v.handleEvent(text('zz'));
    const { lines } = renderView(v, 40);
    expect(lines).toEqual(['搜索 › zz', '无匹配']);
    const cancels = vi.fn();
    v.onCancel = cancels;
    v.handleEvent(key('enter'));
    expect(cancels).toHaveBeenCalledTimes(1);
    expect(v.completion()).toBe('cancelled');
  });

  it('搜索在场时数字键归查询（不直达）；导航修饰键仍可达', () => {
    const calls: string[] = [];
    const v = new ListSelectionView({
      items: searchable,
      searchMode: 'immediate',
      onSelect: (item) => calls.push(item.name),
    });
    v.handleEvent(text('1'));
    expect(v.searchQuery).toBe('1');
    expect(calls).toEqual([]);
    v.handleEvent(key('backspace'));
    v.handleEvent(key('n', { ctrl: true })); // ctrl+n 下移——非纯文本键不被搜索吃
    expect(v.selectedIndex).toBe(1);
  });

  it('setSearchQuery：外部重建保过滤与原选中；行源切换（searchItems）时重置', () => {
    const v = new ListSelectionView({ items: searchable, searchMode: 'immediate' });
    v.handleEvent(key('down'));
    v.setSearchQuery('a');
    expect(v.selectedIndex).toBe(1);
    const v2 = new ListSelectionView({
      items: searchable,
      searchItems: [{ name: 'zeta', searchValue: 'zeta' }],
      searchMode: 'immediate',
    });
    v2.setSearchQuery('ze');
    expect(v2.selectedIndex).toBe(0);
    const { lines } = renderView(v2, 40);
    expect(lines[1]!).toBe('› zeta');
  });
});

describe('8 行帽与上下指示位恒预留（R168）', () => {
  it('DEFAULT_MAX_VISIBLE_ROWS = 8；12 行无帽 = 8 行 + 指示位 2；首帧只画隐藏侧 ↓、量高滚动稳定', () => {
    expect(DEFAULT_MAX_VISIBLE_ROWS).toBe(8);
    const v = new ListSelectionView({ items: items(12) });
    expect(v.measure(40)).toBe(10);
    let { lines } = renderView(v, 40);
    expect(lines[0]!).toBe(''); // 上指示位恒预留——隐藏侧不画
    expect(lines[1]!).toBe('› 1. opt-0');
    expect(lines[8]!).toBe('  8. opt-7');
    expect(lines[9]!).toBe('↓ 4 更多');
    expect(v.renderedItemCount).toBe(8);
    for (let i = 0; i < 8; i++) v.handleEvent(key('down'));
    expect(v.measure(40)).toBe(10);
    ({ lines } = renderView(v, 40));
    expect(lines[0]!).toBe('↑ 1 更多');
    expect(lines[1]!).toBe('  2. opt-1'); // 编号按全集位（不随窗重排）
    expect(lines[8]!).toBe('› 9. opt-8');
    expect(lines[9]!).toBe('↓ 3 更多');
    v.handleEvent(key('end'));
    expect(v.measure(40)).toBe(10);
    ({ lines } = renderView(v, 40));
    expect(lines[0]!).toBe('↑ 4 更多');
    expect(lines[8]!).toBe('›     opt-11'); // 第 10 行起空槽
    expect(lines[9]!).toBe('');
  });

  it('指示箭头 accent 派生；16 档 accent 缺席回退 dim（既有面板同形）', () => {
    const tc = new ListSelectionView({ theme: TC_FLAT, items: items(12) });
    const { grid } = renderView(tc, 40);
    expect(grid.getCell(9, 0)?.style?.fg).toBe(TC.accent);
    const flat = new ListSelectionView({ items: items(12) });
    expect(renderView(flat, 40).grid.getCell(9, 0)?.style?.dim).toBe(true);
  });

  it('maxVisibleRows: null = 不设帽（full 长清单查看器声明位）——无指示位、全行在场', () => {
    const v = new ListSelectionView({ items: items(12), maxVisibleRows: null });
    expect(v.measure(40)).toBe(12);
    expect(renderView(v, 40).lines[11]!).toBe('      opt-11'); // 第 10 行起空槽
  });

  it('reserveResultRows：过滤收缩后结果区仍保行预算（大清单查看器）', () => {
    const v = new ListSelectionView({
      items: items(12).map((item) => ({ name: item.name, searchValue: item.name })),
      searchMode: 'immediate',
      reserveResultRows: true,
    });
    v.setSearchQuery('opt-1');
    expect(v.measure(40)).toBe(9); // 搜索 1 + 保 8 行（无溢出——无指示位）
  });

  it('setMaxHeight 注入：外硬帽与内 8 行软帽取小——窗行收缩、指示位恒预留、量高 ≤ 帽', () => {
    const v = new ListSelectionView({ items: items(12) });
    expect(v.measure(40)).toBe(10);
    v.setMaxHeight(6);
    expect(v.measure(40)).toBe(6);
    let { lines } = renderView(v, 40);
    expect(lines).toEqual(['', '› 1. opt-0', '  2. opt-1', '  3. opt-2', '  4. opt-3', '↓ 8 更多']);
    v.setMaxHeight(5);
    expect(v.measure(40)).toBe(5);
    ({ lines } = renderView(v, 40));
    expect(lines).toEqual(['', '› 1. opt-0', '  2. opt-1', '  3. opt-2', '↓ 9 更多']);
    // 行预算不足下限 3 + 指示 2 时指示位让出——行区独占（codex indicators 律）
    v.setMaxHeight(3);
    expect(v.measure(40)).toBe(3);
    ({ lines } = renderView(v, 40));
    expect(lines).toEqual(['› 1. opt-0', '  2. opt-1', '  3. opt-2']);
    v.setMaxHeight(40);
    expect(v.measure(40)).toBe(10);
  });

  it('翻页步幅 = 可见窗行、端跳夹取；pgup/pgdn/ctrl+b/ctrl+f/home/end 键面（list 键面单源）', () => {
    const v = new ListSelectionView({ items: items(12) }); // 8 行帽——页幅 8
    v.handleEvent(key('pagedown'));
    expect(v.selectedIndex).toBe(8);
    v.handleEvent(key('f', { ctrl: true }));
    expect(v.selectedIndex).toBe(11);
    v.handleEvent(key('pageup'));
    expect(v.selectedIndex).toBe(3);
    v.handleEvent(key('b', { ctrl: true }));
    expect(v.selectedIndex).toBe(0);
    v.handleEvent(key('end'));
    expect(v.selectedIndex).toBe(11);
    v.handleEvent(key('home'));
    expect(v.selectedIndex).toBe(0);
  });
});

describe('让位序逐段帧断言（R168——对偶 picker_areas）', () => {
  /** 侧栏内容：SIDE × n 行 */
  const side = (n: number) => ({
    measure: () => n,
    render: (buffer: CellGrid, region: Region) => {
      for (let r = 0; r < n && r < region.height; r++) buffer.writeText(region.row + r, region.col, 'SIDE');
    },
  });
  const make = (): ListSelectionView =>
    new ListSelectionView({
      title: 'TITLE',
      tabs: [
        { id: 'a', label: 'TabA', items: items(20).map((item) => ({ name: item.name, searchValue: item.name })) },
        { id: 'b', label: 'TabB', items: items(20) },
      ],
      searchMode: 'immediate',
      initialSearchQuery: 'opt',
      footerHint: FOOTER,
      sideContent: side(3),
      sideContentWidth: { fixed: 10 },
      sideContentMinWidth: 100, // 并排阈值不可达——强制堆叠回退
    });
  /** 行结构解析：[TITLE][gap?][tab 条][tabgap?][搜索行][↑?][行…][↓?][sidegap?][SIDE…][页脚?] */
  const presence = (
    lines: string[],
  ): { footer: boolean; gap: boolean; tabGap: boolean; sideLines: number; rows: number } => {
    const titleIdx = lines.indexOf('TITLE');
    const tabIdx = lines.findIndex((l) => l.startsWith(' TabA'));
    return {
      footer: lines.includes('enter 选定 · esc 返回'),
      gap: titleIdx >= 0 && tabIdx === titleIdx + 2,
      tabGap: tabIdx >= 0 && lines[tabIdx + 1] === '',
      sideLines: lines.filter((l) => l === 'SIDE').length,
      rows: lines.filter((l) => l.includes('opt-')).length,
    };
  };

  it('自然高 = 头 1 + 间隙 1 + tab 1 + tab 间隙 1 + 搜索 1 + 指示 2 + 行 8 + 侧间隙 1 + 侧 3 + 页脚 1 = 20', () => {
    const v = make();
    expect(v.measure(80)).toBe(20);
    const { lines } = renderView(v, 80);
    expect(lines[0]!).toBe('TITLE');
    expect(lines[1]!).toBe('');
    expect(lines[2]!).toBe(' TabA   TabB');
    expect(lines[3]!).toBe('');
    expect(lines[4]!).toBe('opt');
    expect(lines[5]!).toBe(''); // 上指示位（隐藏侧不画）
    expect(lines[6]!).toBe('› opt-0'); // 搜索在场——去编号
    expect(lines[13]!).toBe('  opt-7');
    expect(lines[14]!).toBe('↓ 12 更多');
    expect(lines[15]!).toBe('');
    expect(lines[16]!).toBe('SIDE');
    expect(lines[19]!).toBe('enter 选定 · esc 返回');
  });

  it('让位序（自高向低逐帧）：行先缩 → 堆叠侧栏 → tab 间隙 → 头间隙；页脚只在饿死最低内容时让', () => {
    const v = make();
    // H=19：行 8 → 7（铬件全保——行区自 desired 向下限让）
    expect(presence(renderView(v, 80, 19).lines)).toMatchObject({
      rows: 7,
      sideLines: 3,
      gap: true,
      tabGap: true,
      footer: true,
    });
    // H=15：行 3（下限）∧ 侧栏仍 3 行
    expect(presence(renderView(v, 80, 15).lines)).toMatchObject({ rows: 3, sideLines: 3 });
    // H=14 / 13：侧栏先于头间隙 / tab 间隙让——缩至 2 / 1 行
    expect(presence(renderView(v, 80, 14).lines).sideLines).toBe(2);
    expect(presence(renderView(v, 80, 13).lines).sideLines).toBe(1);
    // H=12：侧栏全让、让出行归行（3 → 4）
    expect(presence(renderView(v, 80, 12).lines)).toMatchObject({
      rows: 4,
      sideLines: 0,
      tabGap: true,
      gap: true,
      footer: true,
    });
    // H=10：tab 间隙让（tab 条与搜索行相邻）；头间隙仍在
    expect(presence(renderView(v, 80, 10).lines)).toMatchObject({ tabGap: false, gap: true });
    // H=9：头间隙让（标题与 tab 条相邻）
    expect(presence(renderView(v, 80, 9).lines).gap).toBe(false);
    expect(renderView(v, 80, 9).lines.indexOf('TITLE')).toBe(0);
    expect(renderView(v, 80, 9).lines[1]!.startsWith(' TabA')).toBe(true);
    // H=5：页脚在场、仅 1 行结果；H=4：页脚让（最低内容 = 头 + tab + 搜索 + 1 行）
    expect(presence(renderView(v, 80, 5).lines)).toMatchObject({ footer: true, rows: 1 });
    expect(presence(renderView(v, 80, 4).lines).footer).toBe(false);
  });
});

describe('页脚两段着色与整段让位（R84 / R168）', () => {
  it('键名 bold、动作词 secondary 且 not dim、串接符 secondary；窄窗整段让位 … 收口', () => {
    const v = new ListSelectionView({ items: items(2), footerHint: FOOTER });
    const { grid, lines } = renderView(v, 40);
    const footerRow = lines.length - 1;
    expect(lines[footerRow]!).toBe('enter 选定 · esc 返回');
    for (let c = 0; c < 5; c++) {
      expect(grid.getCell(footerRow, c)?.style?.bold).toBe(true);
      expect(grid.getCell(footerRow, c)?.style?.dim).toBeUndefined(); // R84 键名段 bold + not dim
    }
    expect(grid.getCell(footerRow, 6)?.style?.fg).toBe(T16.secondary);
    expect(grid.getCell(footerRow, 6)?.style?.bold).toBeUndefined();
    // R84「动作词段 = secondary 且 not dim」（修前红：动作词加 dim 全绿——锁弱）
    expect(grid.getCell(footerRow, 6)?.style?.dim).toBeUndefined();
    expect(grid.getCell(footerRow, 11)?.style?.fg).toBe(T16.secondary);
    expect(grid.getCell(footerRow, 11)?.style?.dim).toBeUndefined();
    // 整段让位：21 列提示在 14 列窗放不下次段——`enter 选定 …`
    expect(renderView(v, 14).lines.at(-1)).toBe('enter 选定 …');
    expect(renderView(v, 5).lines.at(-1)).toBe('…');
  });

  it('footerNote：dim 说明行在提示行之上', () => {
    const v = new ListSelectionView({ items: items(1), footerNote: '说明文字', footerHint: FOOTER });
    expect(v.measure(40)).toBe(3);
    const { lines, grid } = renderView(v, 40);
    expect(lines[1]!).toBe('说明文字');
    expect(grid.getCell(1, 0)?.style?.dim).toBe(true);
    expect(lines[2]!).toBe('enter 选定 · esc 返回');
  });
});

describe('头部裁切（R168——留 1 行 [… N 行] dim）', () => {
  it('自定义头量高 5 在 3 行区域：头 2 行 + 裁切提示行', () => {
    const header = {
      measure: () => 5,
      render: (buffer: CellGrid, region: Region) => {
        for (let r = 0; r < region.height; r++) buffer.writeText(region.row + r, region.col, `H${r}`);
      },
    };
    const v = new ListSelectionView({ header, headerGap: 0, items: items(1) });
    const { lines, grid } = renderView(v, 40, 4);
    expect(lines).toEqual(['H0', 'H1', '[… 5 行]', '› 1. opt-0']);
    expect(grid.getCell(2, 0)?.style?.dim).toBe(true);
    // 3 行：裁切提示与 1 行结果并存时提示保留（头 1 行 + 提示 + 结果）
    expect(renderView(v, 40, 3).lines).toEqual(['H0', '[… 5 行]', '› 1. opt-0']);
  });
});

describe('面板表面（R168「标题与条目 2 列缩进」——menu surface 在场）', () => {
  it('userMessageBg 在场：铺底 + inset 上1/下1/左2/右2、量高 +2；选中行填充只在 inset 内容宽', () => {
    const v = new ListSelectionView({ title: 'T', surface: 'panel', theme: TC, items: [{ name: 'a' }, { name: 'b' }] });
    expect(v.measure(20)).toBe(6); // inset 2 + 标题 1 + 间隙 1 + 行 2
    const { grid, lines } = renderView(v, 20);
    expect(lines[0]!).toBe('');
    expect(lines[1]!).toBe('  T');
    expect(lines[2]!).toBe('');
    expect(lines[3]!).toBe('  › 1. a');
    expect(grid.getCell(0, 0)?.style?.bg).toBe(TC.userMessageBg);
    expect(lines[5]!).toBe('');
    for (let c = 2; c < 18; c++) expect(grid.getCell(3, c)?.style?.bg).toBe(TC.selectionBg);
    expect(grid.getCell(3, 1)?.style?.bg).toBe(TC.userMessageBg);
    expect(grid.getCell(3, 18)?.style?.bg).toBe(TC.userMessageBg);
  });

  it('userMessageBg 缺席（16 档）：无底色无 inset 诚实回退', () => {
    const v = new ListSelectionView({ title: 'T', surface: 'panel', items: [{ name: 'a' }] });
    expect(v.measure(20)).toBe(3);
    const { lines, grid } = renderView(v, 20);
    expect(lines[0]!).toBe('T');
    expect(lines[2]!).toBe('› 1. a');
    expect(grid.getCell(2, 0)?.style?.inverse).toBe(true);
  });
});

describe('confirmation() 居中确认工厂（R169）', () => {
  it('声明 centered、预选安全项 Cancel、Enter 即取消路；确认项走 onSelect + accepted', () => {
    const onSelect = vi.fn();
    const onCancel = vi.fn();
    const dialog = ListSelectionView.confirmation({
      title: '删除会话？',
      items: [{ name: '删除', description: '不可恢复' }],
      onSelect,
      onCancel,
    });
    expect(dialog.presentation()).toBe('centered');
    expect(dialog.selectedIndex).toBe(1); // Cancel（追加于末）
    const { lines } = renderView(dialog, 40);
    expect(lines[0]!).toBe('删除会话？');
    expect(lines[1]!).toBe('');
    expect(lines[2]!).toBe('  删除  不可恢复');
    expect(lines[3]!).toBe('› 取消');
    expect(lines[4]!).toBe('enter 选定 · esc 返回');
    dialog.handleEvent(key('enter'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
    expect(dialog.completion()).toBe('cancelled');
    const d2 = ListSelectionView.confirmation({ title: 'T', items: [{ name: '删除' }], onSelect });
    d2.handleEvent(key('up'));
    d2.handleEvent(key('enter'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(d2.completion()).toBe('accepted');
  });

  it('BottomArea R-c 几何：叠在保留的父视图之上、宽 min(72, max(min(w,8), w-4)) 居中', () => {
    const parent = new ListSelectionView({ items: items(3) });
    const dialog = ListSelectionView.confirmation({
      title: '删除会话？',
      items: [{ name: '删除' }],
      onSelect: () => {},
    });
    const stack = new ViewStack();
    stack.push(parent);
    stack.push(dialog);
    const dialogWidth = centeredDialogWidth(80);
    const layout = createFixedLayout(80, [
      {
        id: 'overlay',
        height: parent.measure(80),
        render: (buffer: CellBuffer, region: Region) => parent.render(buffer, region),
      },
      {
        id: 'overlay',
        height: dialog.measure(dialogWidth),
        render: (buffer: CellBuffer, region: Region) => dialog.render(buffer, region),
      },
    ]);
    const bottom = new BottomArea({
      layout,
      options: {
        ownsScreen: true,
        popupPlacement: 'overlay',
        mouseReachable: false,
        maxHeight: null,
        separateStatusLine: false,
      },
      stack,
    });
    const plan = bottom.layout({ row: 0, col: 0, width: 80, height: 20 });
    // 对话框高 = 标题 1 + 间隙 1 + 行 2 + 页脚 1 = 5（surface panel 但 16 档无 inset）
    expect(plan.dialog).toEqual({ row: 7, col: 4, width: 72, height: 5 });
    expect(plan.isDialogBackdrop).toBe(true);
  });

  it('输入「父视图不接键、Esc 回父视图且父光标位不变」（R169——仅栈顶接输入；叠在保留的父视图之上）', () => {
    const parent = new ListSelectionView({ items: items(5) });
    parent.handleEvent(key('down'));
    parent.handleEvent(key('down'));
    expect(parent.selectedIndex).toBe(2); // 父光标先移到第 3 行（非初位——位移可观测）
    const dialog = ListSelectionView.confirmation({
      title: '删除会话？',
      items: [{ name: '删除' }, { name: '归档' }],
      onSelect: () => {},
    });
    const stack = new ViewStack();
    stack.push(parent);
    stack.push(dialog);
    expect(stack.size).toBe(2);
    // 栈顶接键：↓ 只动对话框光标（Cancel → 环绕到首项），父视图零位移
    stack.routeEvent(key('down'));
    expect(dialog.selectedIndex).toBe(0);
    expect(parent.selectedIndex).toBe(2);
    // Esc：对话框走取消路自动弹栈——回父视图、父光标位不变、父仍活动
    stack.routeEvent(key('escape'));
    expect(dialog.completion()).toBe('cancelled');
    expect(stack.size).toBe(1);
    expect(parent.selectedIndex).toBe(2);
    expect(parent.completion()).toBe('active');
    // 回到父视图后父重新接键
    stack.routeEvent(key('up'));
    expect(parent.selectedIndex).toBe(1);
  });
});

describe('tabs 面（R170）', () => {
  const headerB = {
    measure: () => 1,
    render: (buffer: CellGrid, region: Region) => buffer.writeText(region.row, region.col, 'B-HEAD'),
  };
  const make = (): ListSelectionView =>
    new ListSelectionView({
      tabs: [
        { id: 'a', label: 'TabA', items: items(4).map((item) => ({ name: item.name, searchValue: item.name })) },
        {
          id: 'b',
          label: 'TabB',
          items: [{ name: 'b-one' }, { name: 'b-two' }],
          header: headerB,
          footerHint: [{ keys: 'tab', label: 'B 页脚' }],
        },
      ],
      searchMode: 'immediate',
      maxVisibleRows: null,
    });

  it('tab 条 1 行、活动项样式、→/← 与 ctrl+h/ctrl+l 切页清搜索重置滚动；tab 专属头与页脚', () => {
    const v = make();
    const changed = vi.fn();
    v.onSelectionChanged = changed;
    let { lines, grid } = renderView(v, 40);
    expect(lines[0]!).toBe(' TabA   TabB');
    expect(lines[1]!).toBe(''); // tab 间隙
    expect(lines[2]!).toBe(''); // 搜索行（空查询）
    expect(lines[3]!).toBe('› opt-0'); // 搜索在场——去编号
    expect(grid.getCell(0, 0)?.style?.bold).toBe(true); // 活动项
    expect(grid.getCell(0, 8)?.style?.dim).toBe(true); // 非活动项 dim（' TabB ' 自 col 7 起）
    v.handleEvent(text('opt')); // 全部命中——选中不动
    for (let i = 0; i < 3; i++) v.handleEvent(key('down'));
    expect(v.selectedIndex).toBe(3);
    v.handleEvent(key('right'));
    expect(v.activeTabId).toBe('b');
    expect(v.searchQuery).toBe(''); // 清搜索
    expect(v.selectedIndex).toBe(0); // 重置滚动 / 选中
    ({ lines } = renderView(v, 40));
    expect(lines[0]!).toBe('B-HEAD'); // tab 专属头（头在 tab 条之上）
    expect(lines[1]!).toBe(''); // 头间隙
    expect(lines[2]!).toBe(' TabA   TabB');
    expect(lines[3]!).toBe(''); // tab 间隙
    expect(lines[4]!).toBe(''); // 搜索行
    expect(lines[5]!).toBe('› b-one');
    expect(lines.at(-1)).toBe('tab B 页脚');
    expect(changed).toHaveBeenCalled();
    v.handleEvent(key('h', { ctrl: true }));
    expect(v.activeTabId).toBe('a');
    v.handleEvent(key('l', { ctrl: true }));
    expect(v.activeTabId).toBe('b');
    v.handleEvent(key('left'));
    expect(v.activeTabId).toBe('a');
  });

  it('renderTabBar 滑窗：自活动项向两端扩张、隐藏侧 ‹/› 标记、极窄条保活动标签', () => {
    const labels = ['aaaaaa', 'bbbbbb', 'cccccc', 'dddddd', 'eeeeee'];
    const grid = new CellGrid(20, 1);
    renderTabBar(grid, { row: 0, col: 0, width: 20, height: 1 }, labels, 0, T16);
    expect(readRow(grid, 0)).toBe(' aaaaaa   bbbbbb   ›'); // 每标签两侧各 1 空格 + 标签间 1 空格
    grid.clear();
    renderTabBar(grid, { row: 0, col: 0, width: 20, height: 1 }, labels, 4, T16);
    expect(readRow(grid, 0)).toBe('‹  dddddd   eeeeee');
    expect(grid.getCell(0, 0)?.style?.dim).toBe(true);
    grid.clear();
    renderTabBar(grid, { row: 0, col: 0, width: 4, height: 1 }, labels, 2, T16);
    expect(readRow(grid, 0, 0, 4)).toBe(' cc…');
    grid.clear();
    renderTabBar(grid, { row: 0, col: 0, width: 10, height: 1 }, [], 0, T16);
    expect(readRow(grid, 0)).toBe('');
  });

  it('活动 tab 样式：填充档 = selectionBg + 可读色 + bold；无底色回退 bold + underline（R170「活动 tab 粗体 + 底色（无底色回退下划线）」——修前红：去 underline 全绿）', () => {
    const tcTab = new ListSelectionView({ theme: TC, tabs: [{ id: 'a', label: 'TabA', items: items(2) }] });
    const filled = renderView(tcTab, 40).grid;
    expect(filled.getCell(0, 1)?.style?.bg).toBe(TC.selectionBg);
    expect(filled.getCell(0, 1)?.style?.bold).toBe(true);
    expect(filled.getCell(0, 1)?.style?.underline).toBeUndefined();
    const flat = new ListSelectionView({ tabs: [{ id: 'a', label: 'TabA', items: items(2) }] }); // 16 档——selectionBg 缺席
    const { grid, lines } = renderView(flat, 40);
    expect(lines[0]!.startsWith(' TabA')).toBe(true);
    for (let c = 1; c <= 4; c++) {
      expect(grid.getCell(0, c)?.style?.bold).toBe(true);
      expect(grid.getCell(0, c)?.style?.underline).toBe(true);
      expect(grid.getCell(0, c)?.style?.bg).toBeUndefined();
    }
  });

  it('矮窗 tab 条让位形（R170——实现同 codex picker_areas：tab 条先占、标题后分）：高 1 留 tab 条去标题、高 2 tab 条 + 1 行结果、高 3 起标题回来', () => {
    const v = new ListSelectionView({
      title: 'TITLE',
      tabs: [
        { id: 'a', label: 'TabA', items: items(4) },
        { id: 'b', label: 'TabB', items: items(2) },
      ],
    });
    expect(renderView(v, 40, 1).lines).toEqual([' TabA   TabB']); // 高 1：仅 tab 条（标题与行均让）
    expect(renderView(v, 40, 2).lines).toEqual([' TabA   TabB', '› 1. opt-0']); // 高 2：tab 条 + 1 行结果——标题仍让
    expect(renderView(v, 40, 3).lines).toEqual(['TITLE', ' TabA   TabB', '› 1. opt-0']); // 高 3：标题回来、头间隙让
    expect(renderView(v, 40, 4).lines).toEqual(['TITLE', ' TabA   TabB', '› 1. opt-0', '  2. opt-1']); // 高 4：行区 2 行
    // 4 条目放不进行区即溢出：tab 在场时行区下限取 1——余量 ≥ 3 即恒预留指示位（让位序：头间隙先于行让）
    expect(renderView(v, 40, 5).lines).toEqual(['TITLE', ' TabA   TabB', '', '› 1. opt-0', '↓ 3 更多']);
    expect(renderView(v, 40, 6).lines).toEqual(['TITLE', ' TabA   TabB', '', '› 1. opt-0', '  2. opt-1', '↓ 2 更多']);
    // 高 7：4 条目全放下——不溢出，头间隙回来（标题 + 间隙 + tab + 行 4）
    expect(renderView(v, 40, 7).lines).toEqual([
      'TITLE',
      '',
      ' TabA   TabB',
      '› 1. opt-0',
      '  2. opt-1',
      '  3. opt-2',
      '  4. opt-3',
    ]);
    // 溢出判据取自同一分配函数：3 条目在 5 行区域放得下（头间隙让出）——不溢出、不白占指示位
    //   （修前红：可用量按扣全部铬件平算〔头间隙也扣〕→ 误判溢出 → 行区仅 1 行 + 上下指示位）
    const three = new ListSelectionView({
      title: 'TITLE',
      tabs: [
        { id: 'a', label: 'TabA', items: items(3) },
        { id: 'b', label: 'TabB', items: items(2) },
      ],
    });
    expect(renderView(three, 40, 5).lines).toEqual(['TITLE', ' TabA   TabB', '› 1. opt-0', '  2. opt-1', '  3. opt-2']);
  });
});

describe('sideContent 并排 / 堆叠（R171）', () => {
  const side = (n: number) => ({
    measure: () => n,
    render: (buffer: CellGrid, region: Region) => {
      for (let r = 0; r < n && r < region.height; r++) buffer.writeText(region.row + r, region.col, 'SIDE');
    },
  });

  it('sideBySideLayoutWidths：侧栏 < 阈值或列表 < 40 → null；half 对半分扣间隙；fixed 0 关闭', () => {
    expect(sideBySideLayoutWidths(100, { fixed: 20 }, 10)).toEqual({ listWidth: 78, sideWidth: 20 });
    expect(sideBySideLayoutWidths(100, { fixed: 20 }, 44)).toBeNull();
    expect(sideBySideLayoutWidths(60, { fixed: 20 }, 10)).toBeNull();
    expect(sideBySideLayoutWidths(100, 'half', 10)).toEqual({ listWidth: 49, sideWidth: 49 });
    expect(sideBySideLayoutWidths(100, { fixed: 0 }, 0)).toBeNull();
  });

  it('宽屏并排：行区按扣间隙与侧栏后的列表宽量高折行、侧栏贴右全高、不增行', () => {
    const description = `${'a'.repeat(43)} ${'b'.repeat(43)}`; // 全宽 100 单行、78 列折 2 行
    const v = new ListSelectionView({
      items: [{ name: 'n', description }],
      sideContent: side(3),
      sideContentWidth: { fixed: 20 },
      sideContentMinWidth: 10,
    });
    const plain = new ListSelectionView({ items: [{ name: 'n', description }] });
    expect(plain.measure(100)).toBe(1);
    expect(v.measure(100)).toBe(2); // 行区按 78 列量高；侧栏并排不计高
    const { lines, grid } = renderView(v, 100);
    expect(lines[0]!.startsWith('› 1. n')).toBe(true);
    expect(readRow(grid, 1, 0, 78)).toBe(' '.repeat(8) + 'b'.repeat(43)); // 续行对齐描述列 8（`› 1. n` 6 + 2）
    expect(grid.getCell(0, 80)?.grapheme).toBe('S'); // 侧栏贴右（col 80 起）全高
    expect(grid.getCell(1, 80)?.grapheme).toBe('S');
    expect(readRow(grid, 0, 78, 2)).toBe(''); // 侧栏左间隙 2 列为空
  });

  it('窄屏堆叠：侧栏落行下方（间隙 1 行）、量高随之增长', () => {
    const v = new ListSelectionView({
      items: [{ name: 'n' }],
      sideContent: side(2),
      sideContentWidth: { fixed: 20 },
      sideContentMinWidth: 10,
    });
    expect(v.measure(60)).toBe(4); // 行 1 + 间隙 1 + 侧 2
    const { lines } = renderView(v, 60);
    expect(lines).toEqual(['› 1. n', '', 'SIDE', 'SIDE']);
  });

  it('宽屏并排含页脚且区域高于列表自然高：页脚落于 contentHeight 之下，不覆写侧栏中段（B8 最小修复锁）', () => {
    const v = new ListSelectionView({
      title: 'T',
      items: [{ name: 'a' }, { name: 'b' }],
      footerHint: FOOTER,
      sideContent: side(8),
      sideContentWidth: 'half',
      sideContentMinWidth: 44,
    });
    // 宽 100、高 10：contentHeight = 9（行 0..8 给侧栏），页脚落行 9——修前 noteRow = rowsBottom = 4 覆写侧栏行 4
    const { grid } = renderView(v, 100, 10);
    expect(readRow(grid, 4, 51, 49)).toBe('SIDE');
    expect(readRow(grid, 7, 51, 49)).toBe('SIDE');
    expect(readRow(grid, 9, 0, 100)).toContain('enter 选定');
  });

  it('panel 表面极矮视口（footerRows === 0）：页脚零绘制，不写穿底部 panel inset 留白行（甲 F4）', () => {
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    expect(tc.userMessageBg).toBeDefined();
    // 并排态：高 4（inset 2 + minimumContent 2 → footerRows = 0）
    const wide = new ListSelectionView({
      title: 'T',
      items: [{ name: 'a' }, { name: 'b' }],
      theme: tc,
      surface: 'panel',
      footerHint: FOOTER,
      sideContent: side(8),
      sideContentWidth: 'half',
      sideContentMinWidth: 44,
    });
    const { grid: wideGrid } = renderView(wide, 100, 4);
    expect(readRow(wideGrid, 3, 0, 100)).toBe('');
    for (let c = 0; c < 100; c++) {
      expect(wideGrid.getCell(3, c)?.style?.bg).toBe(tc.userMessageBg);
    }

    // 非并排态：高 4（inset 2 + minimumContent 2 → footerRows = 0）同样不写穿底 inset
    const plain = new ListSelectionView({
      title: 'T',
      items: [{ name: 'a' }, { name: 'b' }],
      theme: tc,
      surface: 'panel',
      footerHint: FOOTER,
      footerNote: '附加说明',
    });
    const { grid: plainGrid } = renderView(plain, 60, 4);
    expect(readRow(plainGrid, 3, 0, 60)).toBe('');
    for (let c = 0; c < 60; c++) {
      expect(plainGrid.getCell(3, c)?.style?.bg).toBe(tc.userMessageBg);
    }
  });
});

describe('ListSelectionView.stepSelectionClamped 过滤态与禁用行夹取步进（甲 F3）', () => {
  it('按过滤后可见启用项夹取步进：首项上步 / 末项下步不环绕，跳过节头与禁用项', () => {
    const changed: number[] = [];
    const v = new ListSelectionView({
      items: [
        { name: 'zero', searchValue: 'zero' },
        { name: 'section', sectionHeader: true, searchValue: 'match-hdr' },
        { name: 'match-a', searchValue: 'match-a' },
        { name: 'match-disabled', disabled: true, searchValue: 'match-disabled' },
        { name: 'match-b', searchValue: 'match-b' },
        { name: 'tail', searchValue: 'tail' },
      ],
      searchMode: 'immediate',
      onSelectionChanged: (idx) => changed.push(idx),
    });
    v.setSearchQuery('match');
    expect(v.selectedIndex).toBe(2); // match-a
    changed.length = 0;
    // 首可见启用项向上夹止（上方的 sectionHeader 不可停、且不环绕到 match-b）
    expect(v.stepSelectionClamped(-3)).toBe(false);
    expect(v.selectedIndex).toBe(2);
    expect(changed).toEqual([]);
    // 向下步进跳过禁用项落 match-b
    expect(v.stepSelectionClamped(3)).toBe(true);
    expect(v.selectedIndex).toBe(4);
    expect(changed).toEqual([4]);
    // 末可见启用项向下夹止不环绕
    expect(v.stepSelectionClamped(1)).toBe(false);
    expect(v.selectedIndex).toBe(4);
  });
});

describe('presentation() / completion() 与 ViewStack 协同（R-b）', () => {
  it('缺省 inline；Enter 接受即 accepted、Esc → cancelled；栈路由尾自动弹栈、onClosed 恰一次', () => {
    const stack = new ViewStack();
    const v = new ListSelectionView({ items: items(2) });
    expect(v.presentation()).toBe('inline');
    const closed = vi.fn();
    v.onClosed = closed;
    const handle = stack.push(v);
    expect(stack.topPresentation()).toBe('inline');
    stack.routeEvent(key('enter'));
    expect(v.completion()).toBe('accepted');
    expect(stack.size).toBe(0);
    expect(handle.closed).toBe(true);
    expect(closed).toHaveBeenCalledTimes(1);
    const v2 = new ListSelectionView({ items: items(2) });
    stack.push(v2);
    stack.routeEvent(key('escape'));
    expect(v2.completion()).toBe('cancelled');
    expect(stack.size).toBe(0);
  });

  it('ask 编排形「不双关、不双结」：onSelect 内同步关句柄——routeEvent 不二次弹栈、onClosed 恰一次', () => {
    const stack = new ViewStack();
    const v = new ListSelectionView({ items: items(2) });
    const closed = vi.fn();
    v.onClosed = closed;
    const handle = stack.push(v);
    v.onSelect = () => handle.close();
    stack.routeEvent(key('enter'));
    expect(stack.size).toBe(0);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(v.completion()).toBe('accepted');
  });

  it('完成态静默（单次语义）；takeLastSelectedIndex 续接', () => {
    const calls: string[] = [];
    const v = new ListSelectionView({ items: items(2), onSelect: (item) => calls.push(item.name) });
    v.handleEvent(key('enter'));
    v.handleEvent(key('down'));
    v.handleEvent(text('2'));
    expect(calls).toEqual(['opt-0']);
    expect(v.takeLastSelectedIndex()).toBe(0);
    expect(v.takeLastSelectedIndex()).toBeNull();
  });

  it('dismissOnSelect: false 留在列表（completion 仍 active）；ctrl+d 保守收层转 onQuit；ctrl+c 走结算钩', () => {
    const calls: string[] = [];
    const v = new ListSelectionView({
      items: [{ name: 'toggle', dismissOnSelect: false }],
      onSelect: (item) => calls.push(item.name),
      onQuit: () => calls.push('quit'),
    });
    v.handleEvent(key('enter'));
    expect(calls).toEqual(['toggle']);
    expect(v.completion()).toBe('active');
    v.handleEvent(key('d', { ctrl: true }));
    expect(calls).toEqual(['toggle', 'quit']);
    expect(v.completion()).toBe('cancelled');
    const v2 = new ListSelectionView({ items: items(2), onQuit: () => calls.push('quit') });
    expect(v2.onInterruptKey()).toBe('handled');
    expect(v2.completion()).toBe('cancelled');
    expect(calls).toEqual(['toggle', 'quit']); // ctrl+c 不转 onQuit
    const v3 = new ListSelectionView({ items: items(2), allowCancel: false });
    v3.handleEvent(key('escape'));
    expect(v3.completion()).toBe('active');
    expect(v3.onInterruptKey()).toBe('not-handled');
  });

  it('空清单：占位「无匹配」、Enter 取消', () => {
    const v = new ListSelectionView({ items: [] });
    expect(v.measure(40)).toBe(1);
    expect(renderView(v, 40).lines).toEqual(['无匹配']);
    v.handleEvent(key('enter'));
    expect(v.completion()).toBe('cancelled');
  });
});

describe('次要动作 / 显式确认（R169）', () => {
  it('secondaryAction：选中行页脚自动拼、键触发走次要接受、装配期冲突校验 warn 报错', () => {
    const errors: string[] = [];
    const calls: string[] = [];
    const v = new ListSelectionView({
      items: [
        {
          name: 'a',
          secondaryAction: { key: 's', hint: [{ keys: 's', label: '另存' }] },
        },
        { name: 'b' },
      ],
      footerHint: FOOTER,
      onSelect: (item, _index, kind) => calls.push(`${kind}:${item.name}`),
      onConfigError: (message) => errors.push(message),
    });
    expect(errors).toEqual([]);
    expect(renderView(v, 60).lines.at(-1)).toBe('enter 选定 · esc 返回 · s 另存');
    v.handleEvent(key('down'));
    expect(renderView(v, 60).lines.at(-1)).toBe('enter 选定 · esc 返回'); // 非选中行不拼
    v.handleEvent(key('up'));
    v.handleEvent(text('s'));
    expect(calls).toEqual(['secondary:a']);
    expect(v.completion()).toBe('accepted');
    // 冲突校验：互斥 + 不撞列表键面
    new ListSelectionView({
      items: [
        { name: 'a', secondaryAction: { key: 's', hint: [] } },
        { name: 'b', secondaryAction: { key: 's', hint: [] } },
        { name: 'c', secondaryAction: { key: 'j', hint: [] } },
      ],
      onConfigError: (message) => errors.push(message),
    });
    expect(errors).toHaveLength(2);
    expect(errors.some((e) => e.includes('list.move-down'))).toBe(true); // 'j' 撞列表键面
    expect(errors.some((e) => e.includes('重复绑定'))).toBe(true); // 's' 互斥
  });

  it('装配期冲突校验扩面（N-6——R169「静默遮蔽改 fail-loud」）：次要动作键撞数字直达 / 行 displayShortcut·childLabel 字母 / 按需搜索激活键各 warn', () => {
    const errors: string[] = [];
    // ① 撞数字直达 1–9（autoNumberShortcuts 在场——运行时选中行上次要动作压过数字直达）
    new ListSelectionView({
      items: [{ name: 'a', secondaryAction: { key: '2', hint: [] } }, { name: 'b' }, { name: 'c' }],
      onConfigError: (message) => errors.push(message),
    });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('数字直达');
    // 编号关闭即无此冲突
    new ListSelectionView({
      autoNumberShortcuts: false,
      items: [{ name: 'a', secondaryAction: { key: '2', hint: [] } }],
      onConfigError: (message) => errors.push(message),
    });
    expect(errors).toHaveLength(1);
    // ② 撞行 displayShortcut / childLabel 字母（次要动作先判——字母直达被遮蔽）
    errors.length = 0;
    new ListSelectionView({
      items: [
        { name: 'a', secondaryAction: { key: 'v', hint: [] } },
        { name: 'save', displayShortcut: 'v' },
        { name: 'child', childLabel: 'd' },
        { name: 'b', secondaryAction: { key: 'd', hint: [] } },
      ],
      onConfigError: (message) => errors.push(message),
    });
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('行快捷键');
    expect(errors[0]).toContain('save');
    expect(errors[1]).toContain('行快捷键');
    expect(errors[1]).toContain('child');
    // ③ 撞按需搜索激活键（次要动作先于激活键判定——搜索入口被遮蔽）
    errors.length = 0;
    new ListSelectionView({
      searchMode: { onDemand: '/' },
      items: [{ name: 'a', secondaryAction: { key: '/', hint: [] } }],
      onConfigError: (message) => errors.push(message),
    });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('按需搜索激活键');
    // 无冲突零报错（回归面）
    errors.length = 0;
    new ListSelectionView({
      searchMode: { onDemand: '/' },
      items: [
        { name: 'a', secondaryAction: { key: 's', hint: [] } },
        { name: 'save', displayShortcut: 'v' },
      ],
      onConfigError: (message) => errors.push(message),
    });
    expect(errors).toEqual([]);
  });

  it('次要动作键限单键（B7 二轮窄审 G-5）：两段和弦串运行时按单键匹配永不命中——装配期 fail-loud 告警并跳过其余冲突校验（修前：静默受理、文档例还把它当合法形）', () => {
    const errors: string[] = [];
    new ListSelectionView({
      items: [{ name: 'a', secondaryAction: { key: 'ctrl+x a', hint: [] } }],
      onConfigError: (message) => errors.push(message),
    });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('ctrl+x a');
    expect(errors[0]).toContain('单键');
  });

  it('requireExplicitConfirmation：数字直达只移光标不执行；Enter 才接受', () => {
    const calls: string[] = [];
    const v = new ListSelectionView({
      items: [{ name: 'safe' }, { name: 'danger', requireExplicitConfirmation: true }],
      onSelect: (item) => calls.push(item.name),
    });
    v.handleEvent(text('2'));
    expect(v.selectedIndex).toBe(1);
    expect(calls).toEqual([]);
    expect(v.completion()).toBe('active');
    v.handleEvent(key('enter'));
    expect(calls).toEqual(['danger']);
  });

  it('displayShortcut / childLabel 字母直达', () => {
    const calls: string[] = [];
    const list: SelectionItem[] = [
      { name: 'p' },
      { name: 'child', childLabel: 'c' },
      { name: 'save', displayShortcut: 'v' },
    ];
    const v = new ListSelectionView({ items: list, onSelect: (item) => calls.push(item.name) });
    v.handleEvent(text('c'));
    expect(calls).toEqual(['child']);
    const v2 = new ListSelectionView({ items: list, onSelect: (item) => calls.push(item.name) }); // 完成态后另起视图
    v2.handleEvent(key('v'));
    expect(calls).toEqual(['child', 'save']);
  });
});

describe('补锁：选中态描述 / 键名段亮底混色 / 按需搜索 key 轨 / 空结果文案覆写', () => {
  it('selectedDescription：选中行优先取 selectedDescription，离开后回落 description', () => {
    const v = new ListSelectionView({
      columnWidthMode: 'auto-all-rows',
      items: [{ name: 'a', description: 'plain', selectedDescription: 'selected' }, { name: 'b' }],
    });
    expect(renderView(v, 40).lines[0]!.endsWith('selected')).toBe(true);
    v.handleEvent(key('down'));
    expect(renderView(v, 40).lines[0]!.endsWith('plain')).toBe(true);
  });

  it('页脚键名段：亮底 ∧ 探测色齐在 → fg = blend(fg, bg, 0.85) + bold（R84 两段着色供血位 terminalColors）', () => {
    const light = resolveTheme(LIGHT_PALETTE, 'truecolor', { r: 255, g: 255, b: 250 });
    const v = new ListSelectionView({
      theme: light,
      terminalColors: { fg: { r: 0, g: 0, b: 0 }, bg: { r: 255, g: 255, b: 255 } },
      items: items(1),
      footerHint: FOOTER,
    });
    const { grid, lines } = renderView(v, 40);
    expect(grid.getCell(lines.length - 1, 0)?.style?.fg).toBe('#262626');
    expect(grid.getCell(lines.length - 1, 0)?.style?.bold).toBe(true);
  });

  it('onDemand 激活键 key 轨同判（legacy 轨单字符可落 key 事件）', () => {
    const v = new ListSelectionView({ items: [{ name: 'a', searchValue: 'a' }], searchMode: { onDemand: '/' } });
    v.handleEvent(key('/'));
    expect(v.searchFieldVisible).toBe(true);
  });

  it('emptyMessage 覆写与 nameColumnWidth 下限', () => {
    const empty = new ListSelectionView({ items: [], emptyMessage: '没有条目' });
    expect(renderView(empty, 20).lines[0]).toBe('没有条目');
    const v = new ListSelectionView({ items: [{ name: 'a', description: 'd' }], nameColumnWidth: 30 });
    expect(renderView(v, 80).lines[0]!.indexOf('d')).toBe(32);
  });
});

/* ================= B7 首轮冷读清偿（阻断 2 / 须修 5 / 说明级随手清净）================= */

/**
 * 宽捕获缓冲（§9.1「无越界写」锁——冷读报告帧网格探针的用例化）：记下落在
 * 区域 `[col0, col0+width) × [row0, row0+height)` 之外的每一次写格（缓冲本会
 * 静默吸收——组件自体的越界由此可观测）。
 */
class BoundGuardGrid extends CellGrid {
  public readonly escapes: string[] = [];
  public bounds: { row: number; col: number; width: number; height: number } = { row: 0, col: 0, width: 0, height: 0 };

  setCell(row: number, col: number, grapheme: string, style?: CellStyle, href?: string): void {
    const b = this.bounds;
    if (row < b.row || row >= b.row + b.height || col < b.col || col >= b.col + b.width) {
      this.escapes.push(`writeText(row=${row}, col=${col}) '${grapheme}'`);
    }
    super.setCell(row, col, grapheme, style, href);
  }
}

/** 按「区域右缘之外另留哨兵列」的宽捕获缓冲落位：区域宽 width、缓冲宽 width + 哨兵——越右缘的写落到哨兵列即被抓 */
function captureRender(
  view: ListSelectionView,
  width: number,
  height: number,
  sentinel = 8,
): { grid: BoundGuardGrid; escapes: string[]; lines: string[] } {
  const grid = new BoundGuardGrid(width + sentinel, height + 2);
  grid.bounds = { row: 0, col: 0, width, height };
  view.render(grid, { row: 0, col: 0, width, height });
  return { grid, escapes: grid.escapes, lines: dump(grid, height, 0, width) };
}

/** 文本中某字符的出现次数（B-2 词数守恒用） */
function countChar(text: string, ch: string): number {
  return text.split(ch).length - 1;
}

describe('B-1 / F-5 折行视觉行高与溢出判定（R168「Wrapped 档量高按折行实高可超 8」）', () => {
  /** 4 条目 × `words` 个 43 列长词——宽 80 下每词独占一行（首行余 68 列放不下次词、续行可用 68 列）→ 每条目 words 视觉行 */
  const make = (words: number): ListSelectionView =>
    new ListSelectionView({
      items: Array.from({ length: 4 }, (_, i) => ({
        name: `opt-${i}`,
        description: Array.from({ length: words }, () => String.fromCharCode(97 + i).repeat(43)).join(' '),
      })),
    });

  it.each([3, 4])(
    '折行后 %i×4 视觉行仍全显：宽 80 量高恰等——无指示位、无裁切、无「↓ 0 更多」（修前红：视觉行数超 8 误判溢出、裁 2 行）',
    (words) => {
      const v = make(words);
      const height = v.measure(80);
      expect(height).toBe(words * 4); // 修前亦此值（无外硬帽——自然量高本就按实高）
      const { lines, escapes } = captureRender(v, 80, height);
      expect(escapes).toEqual([]); // 无越界写
      expect(lines).toHaveLength(words * 4);
      // 条目数 4 ≤ 内帽 8：不出指示位（修前红：rowBudget 把视觉行高与条目数帽混量纲比较 → 让 2 行给指示位）
      expect(lines.some((line) => line.includes('更多'))).toBe(false);
      expect(lines[0]!.startsWith('› 1. opt-0')).toBe(true);
      // 每条目恰 words 行、每行恰一个 43 列长词——词数守恒（修前红：行区少 2 行、末条目描述被截）
      for (let i = 0; i < 4; i++) {
        const ch = String.fromCharCode(97 + i);
        const block = lines.slice(i * words, (i + 1) * words);
        expect(block.every((line) => countChar(line, ch) === 43)).toBe(true);
        expect(countChar(block.join(''), ch)).toBe(43 * words);
      }
      expect(lines.filter((line) => line.includes('更多'))).toEqual([]);
    },
  );

  it('≤ 8 条目折成 > 8 视觉行、available 恰等量高：setMaxHeight(量高) 不判溢出——全显、无指示位（修前红：min(cap, available) 把 8 行帽套到视觉行上）', () => {
    const v = make(4); // 4 条目 × 4 视觉行 = 16
    const natural = v.measure(80);
    expect(natural).toBe(16);
    v.setMaxHeight(natural); // 外硬帽恰等自然高——available = 16
    expect(v.measure(80)).toBe(16);
    const { lines, escapes } = captureRender(v, 80, 16);
    expect(escapes).toEqual([]);
    expect(lines).toHaveLength(16);
    expect(lines.some((line) => line.includes('更多'))).toBe(false); // 修前红：行 0 空白（上指示位）+ 行 15「↓ 0 更多」
    for (let i = 0; i < 4; i++) {
      expect(countChar(lines.slice(i * 4, i * 4 + 4).join(''), String.fromCharCode(97 + i))).toBe(172);
    }
    // 再收 1 行（available 15 < 16）即溢出——指示位回来、行区 13 行（量高与落位同一分配函数）
    v.setMaxHeight(15);
    expect(v.measure(80)).toBe(15);
    const tight = captureRender(v, 80, 15);
    expect(tight.escapes).toEqual([]);
    expect(tight.lines).toHaveLength(15);
    expect(countChar(tight.lines.join(''), 'a')).toBe(172); // 首条目 4 行完整在场
    // 指示位确在（二轮窄审 G-9——原只断 'a' 计数与 15 行，指示位缺席也绿）：末条目被裁
    // 1 行 → 下指示在场、计数含这条没看全的条目（G-1 同口径）；被裁的是末条目第 4 行
    expect(tight.lines.filter((line) => line.includes('更多'))).toEqual(['↓ 1 更多']);
    expect(tight.lines[14]!.startsWith('↓ ')).toBe(true);
  });

  it('尾段取景窗行数与中段一致（外硬帽 + 头间隙：翻到清单尾段仍是 3 行窗——推窗顶不掺外硬帽平扣；修前红：尾帧 2 行 + 头间隙复现）', () => {
    const v = new ListSelectionView({ title: 'T', footerHint: FOOTER, items: items(10) });
    v.setMaxHeight(7); // 铬件 = 标题 1 + 头间隙 1 + 底行 1；窗口化帧头间隙让出 → 实显窗 3 行
    const windowOf = (): string[] => captureRender(v, 20, 7).lines.slice(1, 5);
    for (let i = 0; i < 9; i++) {
      v.handleEvent(key('down'));
      captureRender(v, 20, 7); // 键帧交替（真实使用形）
    }
    expect(windowOf()).toEqual(['↑ 7 更多', '  8. opt-7', '  9. opt-8', '›     opt-9']); // 修前红：['', '↑ 8 更多', '  9. opt-8', '›     opt-9']
    expect(v.measure(20)).toBe(7);
  });

  it('二轮窄审 G-1：末条目只画出部分续行时下指示计数含该条目——不出「↓ 0 更多」（修前红：部分画出的条目计入已画条目、计数为 0）', () => {
    // 2 条目、第二条描述折多行；外硬帽 7 把它的续行裁掉一部分——「未看全的一条」须计入下方余量
    //（SelectPanel 缺省折行后小终端 + 长 hint 即生产可达形）
    const v = new ListSelectionView({
      title: 'T',
      items: [{ name: 'one' }, { name: 'two', description: `${'x'.repeat(30)} ${'y'.repeat(30)}` }],
    });
    v.setMaxHeight(7);
    expect(v.measure(30)).toBe(7);
    const { lines, escapes } = captureRender(v, 30, 7);
    expect(escapes).toEqual([]);
    expect(lines.some((line) => line.includes('0 更多'))).toBe(false); // 修前红：行 5「↓ 0 更多」
    expect(lines.filter((line) => line.includes('更多'))).toEqual(['↓ 1 更多']);
  });
});

describe('B-2 折行续行恒在宽内（R165「描述续行对齐描述列」——codex wrap_standard_row 的 subsequent_indent）', () => {
  it.each([40, 20])(
    '宽 %i：描述含两个 43 字符长词——屏上词数 = 源词数（宽捕获缓冲零越界写；修前红：每个满宽续行丢 descCol 列尾段）',
    (width) => {
      const description = `${'a'.repeat(43)} ${'b'.repeat(43)}`;
      const v = new ListSelectionView({ items: [{ name: 'n', description }] });
      const height = v.measure(width);
      const { lines, escapes, grid } = captureRender(v, width, height, 16);
      expect(escapes).toEqual([]); // 修前红：writeText(row=1, col=…) end 越出区域右缘
      const shown = lines.join('');
      expect(countChar(shown, 'a')).toBe(43); // 修前红：宽 40 仅 31 个
      expect(countChar(shown, 'b')).toBe(43);
      // 续行缩进 = 描述列 8（`› 1. n` 6 + 2），续行总宽 ≤ 区域宽
      for (const line of lines.slice(1)) {
        expect(line.startsWith(' '.repeat(8))).toBe(true);
        expect(stringWidth(line)).toBeLessThanOrEqual(width);
      }
      // 哨兵列（区域右缘之外）零写——越界写会落到这里
      for (let r = 0; r < height; r++) for (let c = width; c < grid.columns; c++) expect(grid.getCell(r, c)).toBeNull();
    },
  );

  it('量高与落位同一折行函数：measure = 实际写出行数（修前 measure 与屏上行数一致但行内容越界——本例锁续行宽账）', () => {
    const v = new ListSelectionView({
      items: [{ name: 'alpha', description: 'a very long description that wraps' }],
      columnWidthMode: 'auto-all-rows',
    });
    const height = v.measure(20);
    const { lines } = captureRender(v, 20, height, 4);
    expect(lines.filter((line) => line.trim() !== '')).toHaveLength(height);
    expect(lines[1]!).toBe(' '.repeat(12) + 'long'); // 续行可用宽 20 − 12 = 8：`long` 独占一行
  });
});

describe('F-1 列宽模式缺省 auto-all-rows（R165「ColumnWidthMode 生产预设 AutoAllRows」）', () => {
  it('12 选项前 8 短名后 4 长名带描述、setMaxHeight(20)、下移 8 次——描述列起列恒定（修前红：auto-visible 只量窗内行、滚动跳列）', () => {
    const list: SelectionItem[] = Array.from({ length: 12 }, (_, i) => ({
      name: i < 8 ? `opt-${i}` : `long-option-name-${i}`,
      description: 'note',
    }));
    const v = new ListSelectionView({ items: list });
    v.setMaxHeight(20);
    const columnOf = (): number => {
      const height = v.measure(40);
      const grid = new CellGrid(40, height);
      v.render(grid, { row: 0, col: 0, width: 40, height });
      const columns = Array.from({ length: height }, (_, r) => readRow(grid, r))
        .filter((line) => line.includes('note'))
        .map((line) => line.indexOf('note'));
      expect(columns.length).toBeGreaterThan(0);
      return Math.min(...columns);
    };
    const trace = [columnOf()];
    for (let i = 0; i < 8; i++) {
      v.handleEvent(key('down'));
      trace.push(columnOf());
    }
    expect(new Set(trace).size).toBe(1); // 修前红：auto-visible 下 6 → 22 → 6
    expect(trace[0]).toBe(27); // `  10.` 空槽 6 + `long-option-name-11` 18 + 2 ... 全行最大名称宽 + 2
    // 显式 auto-visible 仍可声明（组件缺省翻档不废该档）
    const visible = new ListSelectionView({ items: list, columnWidthMode: 'auto-visible' });
    visible.setMaxHeight(20);
    const first = renderView(visible, 40).lines.find((line) => line.includes('note'));
    expect(first!.indexOf('note')).toBe(12); // 首窗只量短名
  });

  it('N-5：fitDescColumn 参数类型自 surface 出口面具名可用（DisplayRow / ColumnConfig）', () => {
    const rows: DisplayRow[] = [
      { actualIndex: 0, prefix: '› 1. ', name: 'alpha', disabled: false, sectionHeader: false },
      { actualIndex: 1, prefix: '  2. ', name: 'b', disabled: false, sectionHeader: false },
    ];
    const config: ColumnConfig = { mode: 'auto-all-rows', nameColumnWidth: undefined, descriptionLayout: 'columns' };
    expect(fitDescColumn(rows, 0, 2, 40, config)).toBe(12); // `› 1. alpha` 10 + 2
  });
});

describe('N-7 极窄宽铬件串按宽 ellipsize（`[… N 行]` / `↓ N 更多` / `搜索 › `——越界写由缓冲吸收改 … 收口）', () => {
  it('头部裁切提示 / 下指示 / 按需搜索标签：宽 < 8 时 … 收口、零越界写', () => {
    const header = {
      measure: () => 5,
      render: (buffer: CellBuffer, region: Region) => {
        for (let r = 0; r < region.height; r++) buffer.writeText(region.row + r, region.col, `H${r}`);
      },
    };
    // `[… 5 行]` 宽 7 → 宽 4 下 `[… …`（截 3 + …）；窄宽下条目逐字折行行区需 ≥ 3 行——
    // 头压到 1 行即只剩裁切提示行（无 `H0`）
    const clipped = new ListSelectionView({ header, headerGap: 0, items: items(1) });
    const elision = captureRender(clipped, 4, 3);
    expect(elision.escapes).toEqual([]);
    expect(elision.lines).toEqual(['[… …', '› 1.', '   o']);
    // 对照：宽 40（提示放得下）维持原形 `[… 5 行]`
    expect(renderView(clipped, 40, 3).lines[1]).toBe('[… 5 行]');
    // `↓ N 更多`（宽 8）→ 宽 5 下 `↓ N…`（窄宽条目逐字折行——N 随实显条目数，只锁 … 收口形）
    const overflow = new ListSelectionView({ items: items(12) });
    const below = captureRender(overflow, 5, 10);
    expect(below.escapes).toEqual([]);
    expect(below.lines[9]).toMatch(/^↓ \d+…$/u);
    // `搜索 › ` 宽 7 → 宽 4 下 `搜…`；查询尾随其后、光标钳在界内
    const search = new ListSelectionView({ items: [{ name: 'a', searchValue: 'a' }], searchMode: { onDemand: '/' } });
    search.handleEvent(text('/'));
    const searched = captureRender(search, 4, search.measure(4));
    expect(searched.escapes).toEqual([]);
    expect(searched.lines[0]).toBe('搜…');
    expect(searched.grid.cursor).toMatchObject({ row: 0, col: 3 });
    // 即时搜索占位同按宽收口
    const immediate = new ListSelectionView({
      items: items(2),
      searchMode: 'immediate',
      searchPlaceholder: '输入以过滤',
    });
    const placeholder = captureRender(immediate, 3, immediate.measure(3));
    expect(placeholder.escapes).toEqual([]);
    expect(placeholder.lines[0]).toBe('输…');
  });
});

describe('§9.1 帧网格零越界写（宽 {120,100,80,40,20} × 高 {足,紧,极小,1}——宽捕获缓冲）', () => {
  const side = (n: number) => ({
    measure: () => n,
    render: (buffer: CellGrid, region: Region) => {
      for (let r = 0; r < n && r < region.height; r++) buffer.writeText(region.row + r, region.col, 'SIDE');
    },
  });
  const variants: readonly [string, ListSelectionView][] = [
    [
      '编号 + 折行长描述',
      new ListSelectionView({
        items: Array.from({ length: 10 }, (_, i) => ({
          name: `opt-${i}`,
          description: `${'a'.repeat(43)} ${'b'.repeat(30)}`,
        })),
      }),
    ],
    [
      '单行 … 截断',
      new ListSelectionView({
        rowDisplay: 'single-line',
        items: Array.from({ length: 10 }, (_, i) => ({ name: `opt-${i}`, description: 'd'.repeat(60) })),
      }),
    ],
    [
      '标题 / 页脚 / 头间隙',
      new ListSelectionView({
        title: 'TITLE',
        subtitle: '副标题',
        footerNote: '说明',
        footerHint: FOOTER,
        items: items(12),
      }),
    ],
    [
      'tab + 即时搜索',
      new ListSelectionView({
        tabs: [
          { id: 'a', label: 'TabA', items: items(6).map((item) => ({ name: item.name, searchValue: item.name })) },
          { id: 'b', label: 'TabB', items: items(3) },
        ],
        searchMode: 'immediate',
        initialSearchQuery: 'opt',
      }),
    ],
    [
      '按需搜索',
      new ListSelectionView({
        items: items(12).map((item) => ({ name: item.name, searchValue: item.name })),
        searchMode: { onDemand: '/' },
        searchPlaceholder: '输入以过滤',
      }),
    ],
    [
      '禁用 / 节头 / 子项 / 快捷键',
      new ListSelectionView({
        items: [
          { name: 'G', sectionHeader: true },
          { name: 'a', displayShortcut: 's' },
          { name: 'off', disabledReason: 'nope' },
          { name: 'child', childLabel: 'c' },
          ...items(8),
        ],
      }),
    ],
    [
      '堆叠侧栏',
      new ListSelectionView({
        items: items(12),
        sideContent: side(3),
        sideContentWidth: { fixed: 10 },
        sideContentMinWidth: 100,
      }),
    ],
    [
      '并排侧栏',
      new ListSelectionView({
        items: items(12),
        sideContent: side(3),
        sideContentWidth: { fixed: 20 },
        sideContentMinWidth: 10,
      }),
    ],
    ['面板表面', new ListSelectionView({ theme: TC, surface: 'panel', title: 'T', items: items(12) })],
    [
      '居中确认',
      ListSelectionView.confirmation({
        title: '删除？',
        items: [{ name: '删除', description: '不可恢复' }],
        onSelect: () => {},
      }),
    ],
  ];
  for (const [label, view] of variants) {
    it(`${label}：全部宽高落位零越界写、measure 非负整数、行宽不越、光标在界内`, () => {
      for (const width of [120, 100, 80, 40, 20]) {
        const full = view.measure(width);
        expect(Number.isInteger(full)).toBe(true);
        expect(full).toBeGreaterThanOrEqual(0);
        for (const height of [full, 4, 2, 1]) {
          const { escapes, grid, lines } = captureRender(view, width, Math.max(1, height), 6);
          expect(escapes).toEqual([]);
          for (const line of lines) expect(stringWidth(line)).toBeLessThanOrEqual(width);
          const cursor = grid.cursor;
          if (cursor !== null) {
            expect(cursor.row).toBeGreaterThanOrEqual(0);
            expect(cursor.row).toBeLessThan(Math.max(1, height));
            expect(cursor.col).toBeGreaterThanOrEqual(0);
            expect(cursor.col).toBeLessThan(width);
          }
        }
      }
    });
  }
});

describe('PR-B 首轮冷读甲路清偿回归锁（F1 / F2 / F4 / N5）', () => {
  it('F1-a：含修饰键的 secondaryAction（ctrl+s）在非搜索态与即时搜索态均命中 onSelect（secondary）', () => {
    for (const searchMode of ['none', 'immediate'] as const) {
      const hits: [string, string][] = [];
      const warns: string[] = [];
      const view = new ListSelectionView({
        searchMode,
        items: [
          {
            name: 'Alpha',
            searchValue: 'Alpha',
            secondaryAction: { key: 'ctrl+s', hint: [{ keys: 'ctrl+s', label: '次要' }] },
          },
        ],
        onSelect: (item, _idx, kind) => hits.push([item.name, kind]),
        onConfigError: (msg) => warns.push(msg),
      });
      expect(warns).toEqual([]);
      view.handleEvent(key('s', { ctrl: true }));
      expect(hits).toEqual([['Alpha', 'secondary']]); // 修前红：修饰键早退吞掉 ctrl+s → []
      expect(view.completion()).toBe('accepted');
    }
  });

  it('F1-b：非列表导航修饰键 onDemand（ctrl+g）可激活搜索，且列表导航键 ctrl+f 仍归 list.page-down', () => {
    const onDemandCtrlG = new ListSelectionView({
      searchMode: { onDemand: 'ctrl+g' },
      items: [{ name: 'Alpha', searchValue: 'Alpha' }],
    });
    expect(onDemandCtrlG.searchFieldVisible).toBe(false);
    onDemandCtrlG.handleEvent(key('g', { ctrl: true }));
    expect(onDemandCtrlG.searchFieldVisible).toBe(true); // 修前红：修饰键早退吞掉 ctrl+g → false

    // listActionOf 优先于 onDemand（对齐 codex list_selection_view.rs:1335-1421）：ctrl+f 是 list.page-down
    const onDemandCtrlF = new ListSelectionView({
      searchMode: { onDemand: 'ctrl+f' },
      items: items(12).map((item) => ({ ...item, searchValue: item.name })),
    });
    onDemandCtrlF.handleEvent(key('f', { ctrl: true }));
    expect(onDemandCtrlF.searchFieldVisible).toBe(false);
    expect(onDemandCtrlF.selectedIndex).toBeGreaterThan(0);
  });

  it('F1-c：secondaryAction.key 为 space 时经 text 轨空格可达', () => {
    const hits: [string, string][] = [];
    const view = new ListSelectionView({
      items: [
        {
          name: 'Alpha',
          secondaryAction: { key: 'space', hint: [{ keys: 'space', label: '切换' }] },
        },
      ],
      onSelect: (item, _idx, kind) => hits.push([item.name, kind]),
    });
    view.handleEvent(text(' '));
    expect(hits).toEqual([['Alpha', 'secondary']]); // 修前红：handlePlainChar 未将 ' ' 归一为 'space' → []
  });

  it('F2：onInterruptKey() 完成态单次守卫——accept 后不覆写 accepted、双调不双触发 onCancel', () => {
    let selects = 0;
    let cancels = 0;
    const accepted = new ListSelectionView({
      items: [{ name: 'Alpha' }],
      onSelect: () => {
        selects++;
      },
      onCancel: () => {
        cancels++;
      },
    });
    accepted.handleEvent(key('enter'));
    expect(selects).toBe(1);
    expect(accepted.completion()).toBe('accepted');
    expect(accepted.onInterruptKey()).toBe('handled');
    expect(accepted.onInterruptKey()).toBe('handled');
    expect(accepted.completion()).toBe('accepted'); // 修前红：被覆写为 'cancelled'
    expect(cancels).toBe(0); // 修前红：被二次调至 2

    let cancelCount = 0;
    const cancelled = new ListSelectionView({
      items: [{ name: 'Alpha' }],
      onCancel: () => {
        cancelCount++;
      },
    });
    expect(cancelled.onInterruptKey()).toBe('handled');
    expect(cancelled.onInterruptKey()).toBe('handled');
    expect(cancelled.completion()).toBe('cancelled');
    expect(cancelCount).toBe(1); // 修前红：双调双 onCancel → 2
  });

  it('F4：tabs 专属 footerHint 与行级 secondaryAction 并存时帧末行同时含 tab 页脚段与次要动作段', () => {
    const view = new ListSelectionView({
      tabs: [
        {
          id: 'tab1',
          label: '页一',
          footerHint: [{ keys: 'enter', label: 'tab-accept' }],
          items: [
            {
              name: 'Alpha',
              secondaryAction: { key: 's', hint: [{ keys: 's', label: 'extra' }] },
            },
          ],
        },
      ],
    });
    const { lines } = renderView(view, 60);
    const footerLine = lines.at(-1) ?? '';
    expect(footerLine).toContain('tab-accept'); // 修前红：activeFooterHint 跳过 tab.footerHint → 仅剩 's extra'
    expect(footerLine).toContain('extra');
  });

  it('N5：validateSecondaryActions 对保留键 ctrl+c / ctrl+d 报装配期 fail-loud 告警', () => {
    const warns: string[] = [];
    new ListSelectionView({
      items: [
        { name: 'item-c', secondaryAction: { key: 'ctrl+c', hint: [] } },
        { name: 'item-d', secondaryAction: { key: 'ctrl+d', hint: [] } },
      ],
      onConfigError: (msg) => warns.push(msg),
    });
    expect(warns).toHaveLength(2); // 修前红：未校验 ctrl+c / ctrl+d → []
    expect(warns[0]).toContain('ctrl+c');
    expect(warns[1]).toContain('ctrl+d');
  });

  it('F1-R2(a)：大写字母次要动作（key: "S" 与 "shift+s"）经 text 轨投 "S" 正常触发', () => {
    for (const configured of ['S', 'shift+s']) {
      const calls: string[] = [];
      const view = new ListSelectionView({
        items: [{ name: 'Alpha', secondaryAction: { key: configured, hint: [{ keys: 'S', label: '次要' }] } }],
        onSelect: (item, _idx, kind) => calls.push(`${item.name}:${kind}`),
      });
      view.handleEvent(text('S'));
      // 修前红：singleKeyOf('S') 返 'shift+s' 而 handlePlainChar 留 'S'，不匹配 → []
      expect(calls, configured).toEqual(['Alpha:secondary']);
    }
  });

  it('F1-R2(b)：「+」与「ctrl++」不因 split("+") 错切失效，text 轨与 key 轨均命中', () => {
    const plusCalls: string[] = [];
    const vPlus = new ListSelectionView({
      items: [{ name: 'Alpha', secondaryAction: { key: '+', hint: [{ keys: '+', label: '加' }] } }],
      onSelect: (item, _idx, kind) => plusCalls.push(`${item.name}:${kind}`),
    });
    vPlus.handleEvent(text('+'));
    expect(plusCalls).toEqual(['Alpha:secondary']); // 修前红：'+'.split('+') 末段 '' 致永不命中

    const ctrlPlusCalls: string[] = [];
    const vCtrlPlus = new ListSelectionView({
      items: [{ name: 'Beta', secondaryAction: { key: 'ctrl++', hint: [{ keys: 'ctrl++', label: '放大' }] } }],
      onSelect: (item, _idx, kind) => ctrlPlusCalls.push(`${item.name}:${kind}`),
    });
    vCtrlPlus.handleEvent(key('+', { ctrl: true }));
    expect(ctrlPlusCalls).toEqual(['Beta:secondary']);
  });

  it('F1-R2(c)：修饰空格（ctrl+space）次要动作与按需搜索与实机事件口径一致', () => {
    const calls: string[] = [];
    const view = new ListSelectionView({
      items: [{ name: 'Alpha', secondaryAction: { key: 'ctrl+space', hint: [{ keys: 'ctrl+space', label: '选' }] } }],
      onSelect: (item, _idx, kind) => calls.push(`${item.name}:${kind}`),
    });
    // 实机 \x00 解码为 { kind: 'key', key: 'space', ctrl: true }
    view.handleEvent(key('space', { ctrl: true }));
    expect(calls).toEqual(['Alpha:secondary']); // 修前红：singleKeyOf 返 'ctrl+ ' ≠ 'ctrl+space'

    const searchView = new ListSelectionView({
      items: [{ name: 'Alpha' }, { name: 'Beta' }],
      searchMode: { onDemand: 'ctrl+space' },
    });
    searchView.handleEvent(key('space', { ctrl: true }));
    expect(searchView.searchFieldVisible).toBe(true);
  });

  it('F2-R2：accept() 空结果取消分支先置 completion=cancelled 再调 onCancel（回调内重入不二次触发）', () => {
    let cancels = 0;
    let completionInside: string | undefined;
    const view = new ListSelectionView({
      items: [],
      onCancel: () => {
        cancels++;
        completionInside = view.completion();
        view.onInterruptKey(); // 回调重入：完成态已离 active，守卫阻断二次 onCancel
      },
    });
    view.handleEvent(key('enter'));
    // 修前红：onCancel 在 completionValue = 'cancelled' 之前 → completionInside === 'active' 且 cancels === 2
    expect(completionInside).toBe('cancelled');
    expect(cancels).toBe(1);
    expect(view.completion()).toBe('cancelled');
  });

  it('F3-R2：text 轨按需搜索激活后同游程余串整段入查询（不丢首字、/1 不误接受第 1 项）；space 可达、ctrl+g 字面串不误激活', () => {
    const v1 = new ListSelectionView({
      items: [{ name: 'Alpha' }, { name: 'Beta' }],
      searchMode: { onDemand: '/' },
    });
    v1.handleEvent(text('/beta'));
    expect(v1.searchFieldVisible).toBe(true);
    expect(v1.searchQuery).toBe('beta'); // 修前红：首字 'b' 被 handlePlainChar 吃掉仅剩 'eta'

    const selects: string[] = [];
    const v2 = new ListSelectionView({
      items: [{ name: 'Alpha' }, { name: 'Item1' }],
      searchMode: { onDemand: '/' },
      onSelect: (item) => selects.push(item.name),
    });
    v2.handleEvent(text('/1'));
    expect(v2.searchFieldVisible).toBe(true);
    expect(v2.searchQuery).toBe('1');
    expect(v2.completion()).toBe('active'); // 修前红：'1' 走 handlePlainChar 触发数字直达接受 Alpha 并关屏
    expect(selects).toEqual([]);

    const vSpace = new ListSelectionView({
      items: [{ name: 'Alpha' }],
      searchMode: { onDemand: 'space' },
    });
    vSpace.handleEvent(text(' '));
    expect(vSpace.searchFieldVisible).toBe(true);

    const vCtrlG = new ListSelectionView({
      items: [{ name: 'Alpha' }],
      searchMode: { onDemand: 'ctrl+g' },
    });
    vCtrlG.handleEvent(text('ctrl+g'));
    expect(vCtrlG.searchFieldVisible).toBe(false); // 修前红：字面 'ctrl+g' 误激活按需搜索
  });

  it('N2-R2：validateSecondaryActions 查重按归一键（S 与 shift+s 报重复绑定）', () => {
    const warns: string[] = [];
    new ListSelectionView({
      items: [
        { name: 'ItemA', secondaryAction: { key: 'S', hint: [] } },
        { name: 'ItemB', secondaryAction: { key: 'shift+s', hint: [] } },
      ],
      onConfigError: (msg) => warns.push(msg),
    });
    expect(warns.some((w) => w.includes('重复绑定'))).toBe(true);
  });

  it('F3-R3：validateSecondaryActions 放行单空格 key " " 并与 "space" 检出重复；text 轨 onDemand 经 singleKeyOf 支持 shift+s 与 SPACE', () => {
    const warns: string[] = [];
    new ListSelectionView({
      items: [
        { name: 'ItemA', secondaryAction: { key: ' ', hint: [] } },
        { name: 'ItemB', secondaryAction: { key: 'space', hint: [] } },
      ],
      onConfigError: (msg) => warns.push(msg),
    });
    // 修前红：' ' 被 split(' ') 误判为「不是单键」并跳过重复校验
    expect(warns.some((w) => w.includes('不是单键'))).toBe(false);
    expect(warns.some((w) => w.includes('重复绑定'))).toBe(true);

    const vShiftS = new ListSelectionView({
      items: [{ name: 'Alpha' }, { name: 'Beta' }],
      searchMode: { onDemand: 'shift+s' },
    });
    vShiftS.handleEvent(text('Sbeta'));
    expect(vShiftS.searchFieldVisible).toBe(true); // 修前红：onDemand 'shift+s' text 轨不可达
    expect(vShiftS.searchQuery).toBe('beta');

    const vUpperSpace = new ListSelectionView({
      items: [{ name: 'Alpha' }],
      searchMode: { onDemand: 'SPACE' },
    });
    vUpperSpace.handleEvent(text(' a'));
    expect(vUpperSpace.searchFieldVisible).toBe(true);
    expect(vUpperSpace.searchQuery).toBe('a');
  });
});

/* ==================================================================================================
 * 2026-12-13 设置选择器贴底化批——组件几何锁（整表超 9 项去编号律 / 窄窗描述与 note 并显 /
 * 搜索态分组头 / 内行帽外部重设；07 篇 L212 同日批注）
 * ================================================================================================== */
describe('设置选择器贴底化批：整表超 9 项去编号律 / 窄窗描述与 note 并显 / 搜索态分组头 / 内行帽外部重设', () => {
  it('hideNumberingOverNine：可编号启用项数 > 9 时全表不编号、不留编号槽宽（含第 1–9 项与分组头），数字直达关闭', () => {
    const list: SelectionItem[] = [
      { name: '── alpha ──', sectionHeader: true },
      ...Array.from({ length: 12 }, (_, i) => ({ name: `m-${i}`, searchValue: `m-${i}` })),
    ];
    const calls: string[] = [];
    const v = new ListSelectionView({
      items: list,
      maxVisibleRows: null,
      hideNumberingOverNine: true,
      onSelect: (item) => calls.push(item.name),
    });
    const { lines } = renderView(v, 60);
    expect(lines[0]!).toBe('  ── alpha ──'); // 分组头不留槽（修前：等宽空槽）
    expect(lines[1]!).toBe('› m-0'); // 第 1 项亦不编号（修前 `› 1. m-0`）
    expect(lines[9]!).toBe('  m-8');
    expect(lines[12]!).toBe('  m-11');
    expect(lines.some((line) => /^\s*\d+\.\s/.test(line))).toBe(false);
    // 数字直达同步关闭：按 3 不选定、面板不收
    v.handleEvent(text('3'));
    expect(calls).toEqual([]);
    expect(v.completion()).toBe('active');
  });

  it('hideNumberingOverNine：可编号启用项数 ≤ 9 维持编号与禁用／分组头等宽对齐；未启用位（缺省）第 10 行起空槽律零回归', () => {
    const v = new ListSelectionView({
      items: [
        { name: '── g ──', sectionHeader: true },
        ...Array.from({ length: 9 }, (_, i) => ({ name: `m-${i}` })),
        { name: 'off', disabled: true },
      ],
      maxVisibleRows: null,
      hideNumberingOverNine: true,
    });
    const { lines } = renderView(v, 60);
    expect(lines[0]!).toBe('     ── g ──'); // numberWidth 1 + 2 = 3 空槽
    expect(lines[1]!).toBe('› 1. m-0');
    expect(lines[9]!).toBe('  9. m-8');
    expect(lines[10]!).toBe('     off'); // 禁用行等宽空槽
    // 缺省未启用：12 项仍第 10 行起等宽空槽（内联运行期模态消费方零回归）
    const legacy = new ListSelectionView({ items: items(12), maxVisibleRows: null });
    expect(renderView(legacy, 60).lines[11]!).toBe('      opt-11');
  });

  it('selectedBelowWhenNarrow + footerNote：窄窗所选条目描述在上、视图 note 在下紧邻并显（不覆盖）；宽屏回双列仅 note', () => {
    const v = new ListSelectionView({
      items: [
        { name: 'x'.repeat(30), description: 'about x', selectedDescription: 'picked x' },
        { name: 'y', description: 'about y' },
      ],
      columnWidthMode: 'auto-all-rows',
      descriptionLayout: { selectedBelowWhenNarrow: 24 },
      footerNote: 'NOTE-LINE',
    });
    expect(v.measure(40)).toBe(4); // 行 2 + 所选描述 1 + note 1（修前 3：note 被覆盖）
    const { lines, grid } = renderView(v, 40);
    expect(lines[2]!).toBe('picked x'); // 取值与行内同源：selectedDescription 优先
    expect(lines[3]!).toBe('NOTE-LINE');
    expect(grid.getCell(2, 0)?.style?.dim).toBe(true);
    expect(grid.getCell(3, 0)?.style?.dim).toBe(true);
    v.handleEvent(key('down'));
    expect(renderView(v, 40).lines.slice(2)).toEqual(['about y', 'NOTE-LINE']);
    v.handleEvent(key('up'));
    expect(v.measure(120)).toBe(3); // 宽屏双列：行 2 + note 1
    const wide = renderView(v, 120);
    expect(wide.lines[0]!.endsWith('picked x')).toBe(true);
    expect(wide.lines[2]!).toBe('NOTE-LINE');
  });

  it('selectedBelowWhenNarrow + footerNote：无选中描述时仅呈 note；reserveResultRows 保高 = max(各条目描述折行数) + note 折行数', () => {
    const v = new ListSelectionView({
      items: [
        { name: 'x'.repeat(30), description: 'about x' },
        { name: 'y', description: 'about y that is long enough to wrap twice at forty columns wide' },
      ],
      maxVisibleRows: 2,
      descriptionLayout: { selectedBelowWhenNarrow: 24 },
      footerNote: 'NOTE-LINE',
      reserveResultRows: true,
    });
    // 所选描述最长 2 行 + note 1 行 + 条目保高 2 行 = 5（首帧选 x 描述 1 行，保高补 1 空行）
    expect(v.measure(40)).toBe(5);
    v.handleEvent(key('down'));
    expect(v.measure(40)).toBe(5);
    const noDescription = new ListSelectionView({
      items: [{ name: 'x'.repeat(30) }, { name: 'y' }],
      descriptionLayout: { selectedBelowWhenNarrow: 24 },
      footerNote: 'NOTE-LINE',
    });
    expect(noDescription.measure(40)).toBe(3);
    expect(renderView(noDescription, 40).lines[2]!).toBe('NOTE-LINE');
  });

  it('搜索态分组头：仅保留其下有命中条目的所属最近前序分组头（去重保序）；零命中零分组头呈空态；清空查询全头回场', () => {
    const list: SelectionItem[] = [
      { name: '── alpha ──', sectionHeader: true },
      { name: 'a-1', searchValue: 'a-1' },
      { name: 'a-2', searchValue: 'a-2' },
      { name: '── beta ──', sectionHeader: true },
      { name: 'b-1', searchValue: 'b-1' },
      { name: 'b-2', searchValue: 'b-2' },
      { name: '── gamma ──', sectionHeader: true },
      { name: 'c-1', searchValue: 'c-1' },
    ];
    const v = new ListSelectionView({ items: list, maxVisibleRows: null, searchMode: { onDemand: '/' } });
    v.setSearchQuery('b-');
    const hit = renderView(v, 60).lines;
    expect(hit.filter((line) => line.includes('──'))).toEqual(['  ── beta ──']); // 修前：分组头全消失
    expect(hit.some((line) => line.includes('b-1'))).toBe(true);
    expect(hit.some((line) => line.includes('a-1') || line.includes('c-1'))).toBe(false);
    v.setSearchQuery('zzz');
    const empty = renderView(v, 60).lines;
    expect(empty.some((line) => line.includes('──'))).toBe(false);
    expect(empty.some((line) => line.includes('无匹配'))).toBe(true);
    v.setSearchQuery('');
    expect(renderView(v, 60).lines.filter((line) => line.includes('──'))).toHaveLength(3);
  });

  it('setMaxVisibleRows：内行帽外部重设即时收敛（量高随帽变、同值早退、实显行数随新帽）；null = 不设帽', () => {
    const v = new ListSelectionView({ items: items(30) });
    const base = v.measure(60); // 缺省 8 行帽 + 指示位 2
    v.setMaxVisibleRows(12);
    expect(v.measure(60)).toBe(base + 4);
    expect(renderView(v, 60).lines.filter((line) => line.includes('opt-')).length).toBe(12); // 旧帽实显数不压新窗
    expect(v.setMaxVisibleRows(12)).toBeUndefined(); // 同值早退（无抛错无扰动）
    expect(v.measure(60)).toBe(base + 4);
    v.setMaxVisibleRows(null);
    expect(v.measure(60)).toBe(base + 22 - 2); // 30 行全显、无指示位
    // 内行帽 8 缺省值不变（R168——其余四枚设置选择器维持）
    expect(DEFAULT_MAX_VISIBLE_ROWS).toBe(8);
  });

  it('setMaxVisibleRows 帽增大时窗顶回拉：选中末项（窗停尾段）后帽 8 → 16，量高与实显行数实际扩为 16；null 全显窗顶归零（冷读第 1 轮清偿）', () => {
    const v = new ListSelectionView({ items: items(30) });
    const base = v.measure(60); // 缺省 8 行帽 + 指示位 2
    v.handleEvent(key('end')); // 选中末项 opt-29 → 窗顶停在 22、实显末尾 8 条
    const tail = renderView(v, 60).lines.filter((line) => line.includes('opt-'));
    expect(tail).toHaveLength(8);
    expect(tail[0]).toContain('opt-22');
    expect(tail.at(-1)).toContain('opt-29');
    // 帽 8 → 16（终端 20 行 → 45 行的 /model 行帽重算）：窗顶回拉至 len − 帽，尾段 16 条实显
    v.setMaxVisibleRows(16);
    expect(v.measure(60)).toBe(base + 8); // 修前：窗顶不回拉、行高仍按末尾 8 条计
    const grown = renderView(v, 60).lines;
    const shown = grown.filter((line) => line.includes('opt-'));
    expect(shown).toHaveLength(16); // 修前：仍只有末尾 8 条、上方照挂「↑ 22 更多」
    expect(shown[0]).toContain('opt-14');
    expect(shown.at(-1)).toContain('opt-29');
    expect(v.selectedIndex).toBe(29);
    expect(grown.some((line) => line.includes('↑') && line.includes('14'))).toBe(true);
    // null = 不设帽 → 窗顶归零、30 条全显
    v.setMaxVisibleRows(null);
    expect(v.measure(60)).toBe(base + 22 - 2);
    const all = renderView(v, 60).lines.filter((line) => line.includes('opt-'));
    expect(all).toHaveLength(30);
    expect(all[0]).toContain('opt-0');
  });

  it('measureFooterRows：底部说明行集 + 键位提示行按同宽实算（selectedBelowWhenNarrow 命中随宽翻转，与落位页脚同一账）', () => {
    const v = new ListSelectionView({
      items: [
        { name: 'very-long-entry-name-that-forces-narrow', description: '条目说明文字' },
        { name: 'short', description: '短说明' },
      ],
      footerHint: FOOTER,
      footerNote: '视图级说明',
      descriptionLayout: { selectedBelowWhenNarrow: 24 },
    });
    // 60 列：描述余宽 < 24 → 所选条目描述落底部说明位，与视图说明上下叠放（2 行）+ 键位提示 1 行
    expect(v.measureFooterRows(60)).toBe(3);
    const narrow = renderView(v, 60).lines;
    expect(narrow.slice(-3)[0]).toContain('条目说明文字');
    expect(narrow.slice(-3)[1]).toContain('视图级说明');
    expect(narrow.slice(-3)[2]).toContain('选定');
    // 100 列：描述回行内 → 仅视图说明 1 行 + 键位提示 1 行
    expect(v.measureFooterRows(100)).toBe(2);
    const wide = renderView(v, 100).lines;
    expect(wide.slice(-2)[0]).toContain('视图级说明');
    expect(wide.slice(-2)[1]).toContain('选定');
    expect(wide.slice(0, -2).some((line) => line.includes('条目说明文字'))).toBe(true);
    // 视图说明缺席时只剩所选条目描述（窄）/ 零说明行（宽）
    const bare = new ListSelectionView({
      items: [{ name: 'very-long-entry-name-that-forces-narrow', description: '条目说明文字' }],
      footerHint: FOOTER,
      descriptionLayout: { selectedBelowWhenNarrow: 24 },
    });
    expect(bare.measureFooterRows(60)).toBe(2);
    expect(bare.measureFooterRows(100)).toBe(1);
  });
});
