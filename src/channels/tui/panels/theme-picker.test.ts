/**
 * /theme 主题选择器测试（B8 迁建 `ListSelectionView` + `sideContent` diff 预览——
 * 设计稿 §5.4 / §10 B8；07 篇 L211 R165/R166/R168/R169/R171 + L295 R172 + L368 R171）：
 * - 标题「选择主题」+ 两档宽度自适应副标题（无 `◆`）；
 * - `Immediate` 搜索（占位「输入以筛选主题」）、` (current)` 后缀 + 初始预选 current、
 *   自定义条目 ` (自定义)` 后缀、坏文件 `⚠ 坏文件` 诚实标注；
 * - `sideContent` 预览：宽屏（宽 ≥ 100，侧栏 ≥ 44 ∧ 列表 ≥ 40）右侧并排 8 行代码 diff +
 *   5 行角色样例；窄屏（宽 60）清单下方堆叠 4 行紧凑 diff（1 删 1 增）+ 角色样例；
 *   高 10 矮窗角色样例先让、diff 仍在；光标移动样例色随在选条目现算变化；
 * - `ctrl+y` 复制主题名不退屏（空/非空查询两态均直达、onCopy 缺席零动作不含提示）、
 *   `Immediate` 搜索不抢裸 `q`/`c`、选定先收层再回调、退出族与闭锁单次；
 * - `previewThemeOf` / `swatchOf` / `bandSwatchOf` 纯函数色深同源锁保留。
 */
import { describe, expect, it, vi } from 'vitest';
import type { InputEvent, KeyEvent, MouseEvent } from '../../engine/index.js';
import { CellGrid, color256, colorRgb, colorRgbOf, stringWidth, type ColorValue } from '../../engine/index.js';
import { bandSwatchOf, previewThemeOf, swatchOf, ThemePicker } from './theme-picker.js';
import type { ThemePickEntry, ThemePickerOptions } from './theme-picker.js';
import { displayLabel } from '../keys/hint.js';
import { builtinPalette, DARK_PALETTE, resolveTheme } from '../theme/index.js';
import { overlayBoard } from '../theme/custom.js';

/** key 事件夹具 */
const k = (key: string, mods: Partial<KeyEvent> = {}): KeyEvent => ({
  kind: 'key',
  key,
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
  phase: 'press',
  ...mods,
});

/** mouse 滚轮事件夹具 */
const wheel = (dir: 'wheel-up' | 'wheel-down'): MouseEvent => ({
  kind: 'mouse',
  phase: 'press',
  button: dir,
  col: 0,
  row: 1,
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
});

/** 条目夹具：内置三档 + 自定义两枚（其一坏文件） */
const ENTRIES: readonly ThemePickEntry[] = [
  { name: 'auto', detail: '跟随终端明暗（自动检测）', broken: false, isCustom: false },
  { name: 'dark', detail: '内置暗色', broken: false, isCustom: false },
  { name: 'light', detail: '内置亮色', broken: false, isCustom: false },
  { name: 'my-theme', detail: '自定义（themes/<名>.json）', broken: false, isCustom: true },
  { name: 'broken-one', detail: '自定义（themes/<名>.json）', broken: true, isCustom: true },
];

/** 读回一行区间（trimEnd） */
function readRow(grid: CellGrid, row: number, width: number, startCol = 0): string {
  let out = '';
  for (let col = startCol; col < startCol + width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
  return out.trimEnd();
}

function dumpLines(picker: ThemePicker, width: number, height?: number): { grid: CellGrid; lines: string[] } {
  const h = height ?? picker.measure(width);
  const grid = new CellGrid(width, h);
  picker.render(grid, { row: 0, col: 0, width, height: h });
  return { grid, lines: Array.from({ length: h }, (_, r) => readRow(grid, r, width)) };
}

function makePicker(overrides: Partial<ThemePickerOptions> = {}) {
  const onSelect = vi.fn();
  const onExit = vi.fn();
  const picker = new ThemePicker({
    entries: ENTRIES,
    current: 'dark',
    onSelect,
    onExit,
    sessionId: 'sess-abcdef1234567890',
    ...overrides,
  });
  return { picker, onSelect, onExit };
}

describe('ThemePicker 呈现、Immediate 搜索与副标题两档（R165 / R166 / R172）', () => {
  it('标题「选择主题」（无 ◆）+ 两档宽度副标题 + Immediate 搜索占位 + (current) + 「 (自定义)」 + ⚠ 坏文件', () => {
    const { picker } = makePicker({ themesDir: '~/.berry-agent/themes/' });
    expect(picker.presentation()).toBe('inline');
    // 宽屏副标题显示目录路径
    const wide = dumpLines(picker, 110);
    expect(wide.lines[0]?.startsWith('选择主题')).toBe(true);
    expect(wide.lines[0]).not.toContain('◆');
    expect(wide.lines.some((l) => l.includes('~/.berry-agent/themes/'))).toBe(true);
    expect(wide.lines.some((l) => l.includes('输入以筛选主题'))).toBe(true);
    expect(wide.lines.some((l) => l.includes('› dark (current)'))).toBe(true);
    expect(wide.lines.some((l) => l.includes('my-theme (自定义)'))).toBe(true);
    expect(wide.lines.some((l) => l.includes('broken-one (自定义)') && l.includes('⚠'))).toBe(true);
    expect(wide.lines.some((l) => l.includes('●'))).toBe(false);

    // 窄屏副标题回退短文
    const narrow = dumpLines(picker, 36);
    expect(narrow.lines.some((l) => l.includes('上下移动即时预览'))).toBe(true);
    for (const line of narrow.lines) expect(stringWidth(line)).toBeLessThanOrEqual(36);

    // 即时打字过滤生效 + 粘贴规范化
    picker.handleEvent({ kind: 'text', text: 'lig' } as InputEvent);
    const filtered = dumpLines(picker, 80);
    expect(filtered.lines.some((l) => l.includes('light'))).toBe(true);
    expect(filtered.lines.some((l) => l.includes('my-theme'))).toBe(false);

    // 空结果 Enter 取消（R166）
    const p2 = makePicker();
    p2.picker.handleEvent({ kind: 'paste', text: '  zzz \n nope  ' } as InputEvent);
    expect(dumpLines(p2.picker, 80).lines.some((l) => l.includes('无匹配主题'))).toBe(true);
    p2.picker.handleEvent(k('enter'));
    expect(p2.onExit).toHaveBeenCalledTimes(1);
    expect(p2.onSelect).not.toHaveBeenCalled();
  });

  it('空条目形：副标题「无条目」+ 诚实空态行 + 无预览区', () => {
    const { picker } = makePicker({ entries: [] });
    const { lines } = dumpLines(picker, 80);
    expect(lines[0]).toBe('选择主题');
    expect(lines[1]).toBe('无条目');
    expect(lines.some((l) => l.includes('（无条目）'))).toBe(true);
    expect(lines.some((l) => l.includes('预览'))).toBe(false);
  });

  it('8 行帽与上下指示位恒预留（R168）', () => {
    const MANY: readonly ThemePickEntry[] = Array.from({ length: 12 }, (_, i) => ({
      name: `t${i}`,
      detail: '内置',
      broken: false,
      isCustom: false,
    }));
    const { picker } = makePicker({ entries: MANY, current: 't0' });
    const h0 = picker.measure(60);
    const top = dumpLines(picker, 60).lines;
    expect(top.some((l) => l.includes('↓') && l.includes('更多'))).toBe(true);
    const itemLines = top.filter((l) => /^[› ] t\d+/.test(l));
    expect(itemLines.length).toBeLessThanOrEqual(8);
    picker.handleEvent(k('end'));
    expect(picker.measure(60)).toBe(h0);
    const end = dumpLines(picker, 60).lines;
    expect(end.some((l) => l.includes('↑') && l.includes('更多'))).toBe(true);
    expect(end.some((l) => l.startsWith('› t11'))).toBe(true);
  });
});

describe('ThemePicker sideContent diff + 角色样例即时预览（R171 / 07 篇 L368）', () => {
  it('宽屏（宽 ≥ 100）：右侧并排 8 行代码 diff（含 - 与 + 及 diff 着色）+ 5 行角色样例，列表宽 ≥ 40，页脚落于底部', () => {
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    const { picker } = makePicker({ theme: tc, current: 'dark' });
    const { grid, lines } = dumpLines(picker, 104);
    let minusRows = 0;
    let plusRows = 0;
    let roleRows = 0;
    let labelFound = false;
    for (let r = 0; r < grid.rows; r++) {
      const right = readRow(grid, r, 50, 52);
      if (right.includes('预览 · dark')) labelFound = true;
      if (/\d+\s+-/.test(right)) minusRows += 1;
      if (/\d+\s+\+/.test(right)) plusRows += 1;
      if (
        right.includes('重构') ||
        right.includes('改动 3 处') ||
        right.includes('berry-agent') ||
        right.includes('✓ 已完成') ||
        right.includes('次要信息示例')
      ) {
        roleRows += 1;
      }
    }
    expect(labelFound).toBe(true);
    expect(minusRows).toBeGreaterThanOrEqual(1);
    expect(plusRows).toBeGreaterThanOrEqual(1);
    expect(roleRows).toBe(5);
    // Panel surface 含下 inset 1 行 → 页脚位于倒数第 2 行（不覆写侧栏中段）
    expect(lines.some((l) => l.includes('enter 选定'))).toBe(true);
    const footerIdx = lines.findIndex((l) => l.includes('enter 选定'));
    expect(footerIdx).toBeGreaterThanOrEqual(grid.rows - 2);
  });

  it('窄屏（宽 60）：清单下方堆叠 4 行紧凑 diff（恒含 1 删 1 增）+ 5 行角色样例', () => {
    const { picker } = makePicker({ current: 'dark' });
    const { lines } = dumpLines(picker, 60);
    const lastListIdx = lines.findIndex((l) => l.includes('broken-one'));
    expect(lastListIdx).toBeGreaterThan(0);
    const below = lines.slice(lastListIdx + 1);
    expect(below.some((l) => l.includes('预览 · dark'))).toBe(true);
    expect(below.filter((l) => /\d+\s+-/.test(l)).length).toBe(1);
    expect(below.filter((l) => /\d+\s+\+/.test(l)).length).toBe(1);
    expect(below.some((l) => l.includes('✓ 已完成'))).toBe(true);
    expect(below.some((l) => l.includes('次要信息示例'))).toBe(true);
  });

  it('高 10 矮窗：角色样例先让、diff 样例（含 - 与 +）仍在', () => {
    const { picker } = makePicker({ current: 'dark' });
    const shortWide = dumpLines(picker, 100, 10);
    expect(shortWide.lines.some((l) => /\d+\s+-/.test(l))).toBe(true);
    expect(shortWide.lines.some((l) => /\d+\s+\+/.test(l))).toBe(true);
    expect(shortWide.lines.some((l) => l.includes('次要信息示例'))).toBe(false);
  });

  it('宽屏并排态页脚按同宽实算：100 列长名自定义主题命中 SelectedBelowWhenNarrow{24} 时说明行计入量高，右侧 8 行 diff + 5 行角色样例完整呈现无死白（冷读第 1 轮清偿）', () => {
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    const entries: readonly ThemePickEntry[] = [
      { name: 'auto', detail: '跟随终端明暗（自动检测）', broken: false, isCustom: false },
      { name: 'dark', detail: '内置暗色', broken: false, isCustom: false },
      { name: 'light', detail: '内置亮色', broken: false, isCustom: false },
      // 展示名「catppuccin-mocha (自定义)」占 25 列——100 列并排态下列表宽 49、描述余宽 20 < 24
      { name: 'catppuccin-mocha', detail: '柔和暗色系自定义主题', broken: false, isCustom: true },
    ];
    // 平面布局（无 surface inset）与面板面（上下各 1 行 inset）两档同锁
    for (const theme of [undefined, tc]) {
      const { picker } = makePicker({
        entries,
        current: 'catppuccin-mocha',
        onCopy: vi.fn(),
        ...(theme !== undefined ? { theme } : {}),
      });
      const { grid, lines } = dumpLines(picker, 100);
      // 所选条目描述落底部说明位、紧贴键位提示行之上；键位提示行之下只剩面板下 inset
      const descIdx = lines.findIndex((l) => l.trimStart().startsWith('柔和暗色系自定义主题'));
      const hintIdx = lines.findIndex((l) => l.includes('enter 选定'));
      expect(descIdx).toBeGreaterThan(0);
      expect(hintIdx).toBe(descIdx + 1);
      expect(lines.slice(hintIdx + 1).every((l) => l.trim() === '')).toBe(true);
      // 右侧并排栏自标签行起到说明行之前逐行有内容：1 标签 + 8 diff + 5 角色样例 = 14 行无死白
      //（修前量高少算 1 行说明位 → 角色样例整块丢弃、并排栏下段 4 行死白）
      const labelIdx = lines.findIndex((l) => l.includes('预览'));
      expect(descIdx - labelIdx).toBe(14);
      // 并排栏左缘 = 第 51 列（100 列 − 两侧间隙 2 后对半：侧栏宽 47 / 49）
      const side = lines.slice(labelIdx, descIdx).map((_l, i) => readRow(grid, labelIdx + i, 49, 51));
      side.forEach((line, i) => expect(line, `右侧并排栏第 ${i + 1} 行`).not.toBe(''));
      expect(side.slice(1, 9).filter((l) => /^\d+\s+[-+ ]/.test(l))).toHaveLength(8);
      const roleAnchors = ['帮我把这段代码重构一下', '改动 3 处', '"berry-agent"', '已完成', '次要信息示例'];
      side.slice(9).forEach((line, i) => expect(line).toContain(roleAnchors[i]!));
    }
  });

  it('光标移动样例色与标签随在选条目即时换色（含自定义 overlay、auto / 坏文件诚实缺席）', () => {
    const overlay = { accent: { r: 9, g: 8, b: 7 } };
    const entries: readonly ThemePickEntry[] = [
      { name: 'auto', detail: '跟随终端明暗（自动检测）', broken: false, isCustom: false },
      { name: 'dark', detail: '内置暗色', broken: false, isCustom: false },
      { name: 'mine', detail: '自定义', broken: false, isCustom: true, overlay },
      { name: 'bad', detail: '自定义', broken: true, isCustom: true },
    ];
    const tc = resolveTheme(DARK_PALETTE, 'truecolor');
    const { picker } = makePicker({ entries, current: 'dark', theme: tc });
    // 初帧 = dark
    let snap = dumpLines(picker, 60);
    expect(snap.lines.some((l) => l.includes('预览 · dark'))).toBe(true);
    const darkRoleRow = snap.lines.findIndex((l) => l.includes('帮我把这段代码重构一下'));
    const darkExpected = resolveTheme(builtinPalette('dark'), 'truecolor');
    expect(snap.grid.getCell(darkRoleRow, 0)?.style?.fg).toEqual(darkExpected.accent);

    // 下移到 mine（自定义 overlay）→ 样例标签与色值即时切换
    picker.handleEvent(k('down'));
    snap = dumpLines(picker, 60);
    expect(snap.lines.some((l) => l.includes('预览 · mine'))).toBe(true);
    const mineRoleRow = snap.lines.findIndex((l) => l.includes('帮我把这段代码重构一下'));
    const mineExpected = resolveTheme(overlayBoard(builtinPalette('dark'), overlay), 'truecolor');
    expect(snap.grid.getCell(mineRoleRow, 0)?.style?.fg).toEqual(mineExpected.accent);

    // 下移到 bad（坏文件）→ 诚实缺席
    picker.handleEvent(k('down'));
    snap = dumpLines(picker, 60);
    expect(snap.lines.some((l) => l.includes('预览缺席') && l.includes('坏文件'))).toBe(true);

    // 下移到 auto → 诚实缺席（原因取 detail）
    picker.handleEvent(k('home'));
    snap = dumpLines(picker, 60);
    expect(snap.lines.some((l) => l.includes('预览缺席') && l.includes('跟随终端明暗'))).toBe(true);
  });

  it('搜索 0 匹配不回落 currentIdx：无陈旧预览残留且宽屏量高回缩（甲 F2）', () => {
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    const { picker } = makePicker({ theme: tc, current: 'dark' });
    const matchedHeight = picker.measure(104);
    picker.handleEvent({ kind: 'text', text: 'zzz' } as InputEvent);
    const wide = dumpLines(picker, 104);
    expect(wide.lines.some((l) => l.includes('无匹配主题'))).toBe(true);
    expect(wide.lines.some((l) => l.includes('预览 · dark'))).toBe(false);
    expect(wide.lines.some((l) => /\d+\s+-/.test(l))).toBe(false);
    expect(wide.lines.some((l) => l.includes('次要信息示例'))).toBe(false);
    expect(picker.measure(104)).toBeLessThan(matchedHeight);

    const narrow = dumpLines(picker, 60);
    expect(narrow.lines.some((l) => l.includes('无匹配主题'))).toBe(true);
    expect(narrow.lines.some((l) => l.includes('预览 · dark'))).toBe(false);
  });
});

describe('ThemePicker Immediate 搜索不抢裸 q/c + ctrl+y 复制（甲 F1 / R166 / R169 / R172）', () => {
  it('空查询输入 q / c 完整进入搜索词不退出不偷复制（quiet-night / catppuccin 均可完整搜出）', () => {
    const extraEntries: readonly ThemePickEntry[] = [
      ...ENTRIES,
      { name: 'quiet-night', detail: '自定义', broken: false, isCustom: true },
      { name: 'catppuccin', detail: '自定义', broken: false, isCustom: true },
    ];
    const onCopy = vi.fn();
    const qCase = makePicker({ entries: extraEntries, current: 'dark', onCopy });
    qCase.picker.handleEvent({ kind: 'text', text: 'q' } as InputEvent);
    expect(qCase.onExit).not.toHaveBeenCalled();
    expect(qCase.picker.completion()).toBe('active');
    qCase.picker.handleEvent({ kind: 'text', text: 'uiet' } as InputEvent);
    expect(dumpLines(qCase.picker, 80).lines.some((l) => l.includes('quiet-night'))).toBe(true);
    qCase.picker.handleEvent(k('enter'));
    expect(qCase.onSelect).toHaveBeenCalledWith('quiet-night');

    const cCase = makePicker({ entries: extraEntries, current: 'dark', onCopy });
    cCase.picker.handleEvent({ kind: 'text', text: 'c' } as InputEvent);
    cCase.picker.handleEvent({ kind: 'text', text: 'a' } as InputEvent);
    cCase.picker.handleEvent({ kind: 'text', text: 't' } as InputEvent);
    expect(onCopy).not.toHaveBeenCalled();
    expect(cCase.onExit).not.toHaveBeenCalled();
    const lines = dumpLines(cCase.picker, 80).lines;
    expect(lines.some((l) => l.includes('catppuccin'))).toBe(true);
    expect(lines.some((l) => l.includes('cat'))).toBe(true);
  });

  it('空查询与非空查询两态按 ctrl+y 均触发 onCopy 且驻留不退屏（经 ListSelectionView 原生 secondaryAction）', () => {
    const extraEntries: readonly ThemePickEntry[] = [
      ...ENTRIES,
      { name: 'catppuccin', detail: '自定义', broken: false, isCustom: true },
    ];
    const onCopy = vi.fn();
    const { picker, onSelect, onExit } = makePicker({ entries: extraEntries, current: 'auto', onCopy });
    // 空查询态按 ctrl+y
    expect(picker.handleEvent(k('y', { ctrl: true }))).toBe(true);
    expect(onCopy).toHaveBeenCalledWith('auto');
    expect(onExit).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    expect(picker.completion()).toBe('active');

    // 下移后空查询态再按 ctrl+y
    picker.handleEvent(k('down')); // → dark
    expect(picker.handleEvent(k('y', { ctrl: true }))).toBe(true);
    expect(onCopy).toHaveBeenLastCalledWith('dark');
    expect(onExit).not.toHaveBeenCalled();

    // 非空查询态过滤到 catppuccin 后按 ctrl+y
    picker.handleEvent({ kind: 'text', text: 'cat' } as InputEvent);
    expect(picker.handleEvent(k('y', { ctrl: true }))).toBe(true);
    expect(onCopy).toHaveBeenLastCalledWith('catppuccin');
    expect(onExit).not.toHaveBeenCalled();
    expect(picker.completion()).toBe('active');
  });

  it('空条目与 0 匹配态 ctrl+y 零动作；页脚示 esc 返回（无 q/esc），onCopy 在场示 ctrl+y 复制名', () => {
    const onCopy = vi.fn();
    const { picker: empty } = makePicker({ entries: [], onCopy });
    empty.handleEvent(k('y', { ctrl: true }));
    expect(onCopy).not.toHaveBeenCalled();
    const emptyLines = dumpLines(empty, 80).lines;
    expect(emptyLines.some((l) => l.includes('esc 返回'))).toBe(true);
    expect(emptyLines.some((l) => l.includes('q/esc'))).toBe(false);

    const { picker: noCopy } = makePicker({ current: 'auto' });
    const noCopyLines = dumpLines(noCopy, 90).lines;
    expect(noCopyLines.some((l) => l.includes('复制名'))).toBe(false);
    expect(noCopyLines.some((l) => l.includes('esc 返回'))).toBe(true);
    expect(noCopyLines.some((l) => l.includes('q/esc'))).toBe(false);

    const { picker: withCopy } = makePicker({ current: 'auto', onCopy });
    const withCopyLines = dumpLines(withCopy, 100).lines;
    // R84 平台投影：macOS `⌃y 复制名` / Linux `^y 复制名` / 其余 `ctrl+y 复制名`
    expect(withCopyLines.some((l) => l.includes(`${displayLabel('ctrl+y')} 复制名`))).toBe(true);
    expect(withCopyLines.some((l) => l.includes('q/esc'))).toBe(false);
    withCopy.handleEvent({ kind: 'text', text: 'zzz' } as InputEvent);
    withCopy.handleEvent(k('y', { ctrl: true }));
    expect(onCopy).not.toHaveBeenCalled();
  });
});

describe('ThemePicker 键面与选中形', () => {
  it('enter 选定：先收层再回调（序律）+ 闭锁单次；Esc / Ctrl+C / Ctrl+D 同族律', () => {
    const calls: string[] = [];
    const { picker } = makePicker({
      current: 'auto',
      onSelect: (name) => calls.push(`select:${name}`),
      onExit: () => calls.push('exit'),
    });
    picker.handleEvent(k('down')); // → dark
    picker.handleEvent(k('enter'));
    expect(calls).toEqual(['exit', 'select:dark']);
    expect(picker.completion()).toBe('accepted');
    picker.handleEvent(k('escape'));
    expect(calls).toEqual(['exit', 'select:dark']);

    // esc / ctrl+c / ctrl+d
    const pEsc = makePicker();
    pEsc.picker.handleEvent(k('escape'));
    expect(pEsc.onExit).toHaveBeenCalledTimes(1);

    const onInterrupt = vi.fn();
    const pC = makePicker({ onInterrupt });
    pC.picker.handleEvent(k('c', { ctrl: true }));
    expect(pC.onExit).toHaveBeenCalledTimes(1);
    expect(onInterrupt).not.toHaveBeenCalled();

    const dCalls: string[] = [];
    const pD = makePicker({
      onExit: () => dCalls.push('exit'),
      onQuit: () => dCalls.push('quit'),
    });
    pD.picker.handleEvent(k('d', { ctrl: true }));
    expect(dCalls).toEqual(['exit', 'quit']);
  });

  it('滚轮 ±3 行夹取不环绕（含过滤态首项 wheel-up / 末项 wheel-down 不环绕跳端——甲 F3）', () => {
    const { picker, onSelect } = makePicker({ current: 'auto' });
    const selected = (): string => dumpLines(picker, 80).lines.find((l) => l.startsWith('›')) ?? '';
    expect(selected()).toContain('auto');
    picker.handleEvent(wheel('wheel-down')); // 0 → 3 (my-theme)
    expect(selected()).toContain('my-theme');
    picker.handleEvent(wheel('wheel-up')); // 3 → 0 (auto)
    expect(selected()).toContain('auto');
    expect(onSelect).not.toHaveBeenCalled();

    // 过滤态仅剩 [dark-one, dark-two]，前后各有被过滤项
    const filterEntries: readonly ThemePickEntry[] = [
      { name: 'auto', detail: '内置', broken: false },
      { name: 'dark-one', detail: '自定义', broken: false },
      { name: 'light', detail: '内置', broken: false },
      { name: 'dark-two', detail: '自定义', broken: false },
      { name: 'zen', detail: '自定义', broken: false },
    ];
    const fp = makePicker({ entries: filterEntries, current: 'dark-one' });
    const selectedFp = (): string => dumpLines(fp.picker, 80).lines.find((l) => l.startsWith('›')) ?? '';
    fp.picker.handleEvent({ kind: 'text', text: 'dark' } as InputEvent);
    expect(selectedFp()).toContain('dark-one');
    fp.picker.handleEvent(wheel('wheel-up')); // 首可见项上滚：夹止不环绕
    expect(selectedFp()).toContain('dark-one');
    fp.picker.handleEvent(wheel('wheel-down')); // 下滚至末可见项 dark-two
    expect(selectedFp()).toContain('dark-two');
    fp.picker.handleEvent(wheel('wheel-down')); // 末可见项下滚：夹止不环绕
    expect(selectedFp()).toContain('dark-two');
  });

  it('在选行填充形：truecolor 整行 selectionBg + bold；16 档回退 inverse + bold', () => {
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    const { grid, lines } = dumpLines(makePicker({ theme: tc, current: 'dark' }).picker, 72);
    const activeRow = lines.findIndex((l) => l.trimStart().startsWith('› dark'));
    expect(activeRow).toBeGreaterThan(0);
    expect(grid.getCell(activeRow, 2)?.grapheme).toBe('›');
    for (let c = 2; c < 70; c++) expect(grid.getCell(activeRow, c)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(activeRow, 2)?.style?.bold).toBe(true);

    const { grid: grid16, lines: lines16 } = dumpLines(makePicker({ current: 'dark' }).picker, 72);
    const row16 = lines16.findIndex((l) => l.startsWith('› dark'));
    expect(grid16.getCell(row16, 0)?.style?.inverse).toBe(true);
    expect(grid16.getCell(row16, 0)?.style?.bold).toBe(true);
    expect(grid16.getCell(row16, 71)?.style?.inverse).toBe(true);
  });
});

describe('previewThemeOf / swatchOf / bandSwatchOf 纯函数色深同源锁（保留既有用例）', () => {
  const expectSwatch = (resolved: ReturnType<typeof resolveTheme>): readonly ColorValue[] =>
    [resolved.accent, resolved.success, resolved.error, resolved.warning, resolved.secondary].filter(
      (c): c is ColorValue => c !== undefined,
    );

  it('swatchOf / bandSwatchOf / previewThemeOf 色深透传同源：同 depth 同板同值（三档遍历；16 档无带）', () => {
    const entry = ENTRIES[1]!; // dark
    for (const depth of ['16', '256', 'truecolor'] as const) {
      const preview = previewThemeOf(entry, depth)!;
      expect(preview.depth).toBe(depth);
      expect(swatchOf(entry, depth)).toEqual(expectSwatch(preview));
      expect(bandSwatchOf(entry, depth)).toEqual(
        preview.historyPromptBg === undefined ? null : { bg: preview.historyPromptBg, fg: preview.userMessageText },
      );
    }
    const injected: readonly ColorValue[] = [colorRgbOf(1, 2, 3)];
    expect(swatchOf({ ...entry, swatch: injected }, 'truecolor')).toEqual(injected);
    expect(swatchOf(ENTRIES[0]!)).toBeNull();
    expect(swatchOf(ENTRIES[4]!)).toBeNull();
  });

  it('bandSwatchOf：16 档无带 → null；256 / truecolor 回退带与自定义显式带键优先', () => {
    const dark = ENTRIES[1]!;
    expect(bandSwatchOf(dark)).toBeNull();
    expect(bandSwatchOf(dark, '256')).toEqual({ bg: color256(238), fg: color256(255) });
    expect(bandSwatchOf(dark, 'truecolor')).toEqual({ bg: colorRgb('#444444'), fg: colorRgb('#eeeeee') });
    expect(bandSwatchOf(ENTRIES[4]!, '256')).toBeNull();
    expect(bandSwatchOf(ENTRIES[0]!, '256')).toBeNull();
    const custom: ThemePickEntry = {
      name: 'custom-x',
      detail: '自定义',
      broken: false,
      overlay: { accent: { r: 120, g: 160, b: 220 } },
    };
    expect(bandSwatchOf(custom, '256')).toEqual({ bg: color256(238), fg: color256(255) });
    const explicit: ThemePickEntry = { ...custom, overlay: { historyPromptBg: { r: 1, g: 2, b: 3 } } };
    expect(bandSwatchOf(explicit, '256')).toEqual({ bg: color256(16), fg: undefined });
    expect(bandSwatchOf(explicit, 'truecolor')).toEqual({ bg: colorRgbOf(1, 2, 3), fg: undefined });
  });

  it('贴底设置面板新契约：fixedSlot="settings-panel"、窄窗 SelectedBelowWhenNarrow{24} 描述落底部说明位、窄窗页脚保住复制名与返回', () => {
    const entries: ThemePickEntry[] = [
      { name: 'very-long-custom-theme-name', detail: '长自定义主题说明文字', broken: false, isCustom: true },
      { name: 'dark', detail: '内置暗色', broken: false, isCustom: false },
    ];
    const { picker } = makePicker({ entries, current: 'very-long-custom-theme-name', onCopy: vi.fn() });
    expect(picker.presentation()).toBe('inline');
    expect(picker.fixedSlot()).toBe('settings-panel');
    // 56 列窄窗下描述余宽 < 24：所选条目描述落至底部说明位而不整列消失
    const { lines } = dumpLines(picker, 56);
    expect(lines.some((l) => l.includes('长自定义主题说明文字'))).toBe(true);
    // 60 列窄窗（含 onCopy）：优先级整段让位保住 enter / 复制名 / esc
    const footer60 = dumpLines(picker, 60).lines.at(-1) ?? '';
    expect(footer60).toContain('enter 选定（立即生效并保存）');
    expect(footer60).toContain('esc 返回');
    expect(footer60).toContain('复制名');
  });
});
