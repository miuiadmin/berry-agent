/**
 * /thinking 思考档位选择器测试（B8 迁建 `ListSelectionView`——设计稿 §5.4 / §10 B8；
 * 07 篇 L211 R165/R168 + L322 R167）：
 * - 行集七档 + `buildThinkingSelectionItems` 单源导出（兼供 `/model` 子层）；
 * - 无 `◆` 头符、headerGap 1、编号沟槽 `{›|空格} {n}. ` + 数字直达（key/text 双轨）；
 * - ` (current)` 后缀 + 初始预选当前项 + `SelectedBelowWhenNarrow{24}` 窄屏降级；
 * - 选定先收层再回调（`onExit` → `onSelect`）、退出族（q 双轨 / Esc / Ctrl+C / Ctrl+D）、
 *   闭锁单次、滚轮 ±3 行、选中行填充形（truecolor `selectionBg` / 16 档 `inverse`）。
 */
import { describe, expect, it, vi } from 'vitest';
import type { InputEvent, KeyEvent, MouseEvent } from '../../engine/index.js';
import { CellGrid, stringWidth } from '../../engine/index.js';
import { buildThinkingSelectionItems, ThinkingPicker } from './thinking-picker.js';
import type { ThinkingPickerOptions } from './thinking-picker.js';
import { DARK_PALETTE, DEFAULT_THEME, resolveTheme } from '../theme/index.js';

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

/** 读回一行（trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
  return out.trimEnd();
}

/** 渲染整帧并读回所有行 */
function dumpLines(picker: ThinkingPicker, width = 72, height?: number): { grid: CellGrid; lines: string[] } {
  const h = height ?? picker.measure(width);
  const grid = new CellGrid(width, h);
  picker.render(grid, { row: 0, col: 0, width, height: h });
  return { grid, lines: Array.from({ length: h }, (_, r) => readRow(grid, r, width)) };
}

/** 测试用七档条目（与 tui-entry 装配位同构——词序单源 THINKING_LEVELS） */
const TEST_ENTRIES: readonly { level: string; detail: string }[] = [
  { level: 'off', detail: '关思考' },
  { level: 'minimal', detail: '极简' },
  { level: 'low', detail: '低' },
  { level: 'medium', detail: '中' },
  { level: 'high', detail: '高' },
  { level: 'xhigh', detail: '超高' },
  { level: 'max', detail: '最大' },
];

function makePicker(overrides: Partial<ThinkingPickerOptions> = {}) {
  const onSelect = vi.fn();
  const onExit = vi.fn();
  const onInterrupt = vi.fn();
  const onQuit = vi.fn();
  const picker = new ThinkingPicker({
    entries: TEST_ENTRIES,
    current: 'medium',
    onSelect,
    onExit,
    sessionId: 'sess-abcdef1234567890',
    onInterrupt,
    onQuit,
    ...overrides,
  });
  return { picker, onSelect, onExit, onInterrupt, onQuit };
}

describe('buildThinkingSelectionItems（R167 / 07 篇 L322 单源行集函数）', () => {
  it('构造七档 SelectionItem、标记 isCurrent 并计算 initialSelectedIndex', () => {
    const res = buildThinkingSelectionItems(TEST_ENTRIES, 'high');
    expect(res.items).toHaveLength(7);
    expect(res.initialSelectedIndex).toBe(4);
    expect(res.items[4]).toEqual({ name: 'high', description: '高', isCurrent: true });
    expect(res.items[0]?.isCurrent).toBe(false);
    // current 缺席或不在列表 → 回落 0 且全无 isCurrent
    const absent = buildThinkingSelectionItems(TEST_ENTRIES, undefined);
    expect(absent.initialSelectedIndex).toBe(0);
    expect(absent.items.every((item) => item.isCurrent === false)).toBe(true);
  });
});

describe('ThinkingPicker 呈现（B8 迁建 ListSelectionView）', () => {
  it('行集恰七档（off..max 序）+ 标题副标题 + headerGap 1 + 页脚语义说明（下一轮对话起生效）', () => {
    const { picker } = makePicker();
    const { lines } = dumpLines(picker, 72);
    expect(lines[0]).toBe('深度思考');
    expect(lines[0]).not.toContain('◆');
    expect(lines[1]).toBe('7 级');
    expect(lines[2]).toBe(''); // headerGap = 1
    const levels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
    levels.forEach((level, index) => {
      expect(lines[3 + index]).toContain(level);
    });
    expect(lines.some((l) => l.includes('下一轮对话起生效'))).toBe(true);
    expect(lines[lines.length - 1]).toContain('enter 选定');
  });

  it('当前档 ` (current)` 后缀 + 初始预选 current 行（● 退役，R165）', () => {
    const { picker } = makePicker({ current: 'high' });
    const { lines } = dumpLines(picker, 72);
    expect(lines.some((l) => l.includes('●'))).toBe(false);
    expect(lines.some((l) => l.startsWith('› 5. high (current)'))).toBe(true);
    expect(lines.some((l) => l.startsWith('  1. off'))).toBe(true);
  });

  it('current 缺席（boot 缺省未设）= 诚实无 (current) 锚，光标落首项', () => {
    const { picker } = makePicker({ current: undefined });
    const { lines } = dumpLines(picker, 72);
    expect(lines.some((l) => l.includes('(current)'))).toBe(false);
    expect(lines.some((l) => l.startsWith('› 1. off'))).toBe(true);
  });

  it('窄屏 SelectedBelowWhenNarrow{24}：名称不截断、选中项描述落页脚说明位且与视图 note 并显不覆盖、行宽不越窗', () => {
    const longDetail = '中等推理深度——平衡时延与质量，具体生效随模型能力';
    const entries = TEST_ENTRIES.map((e) => (e.level === 'medium' ? { ...e, detail: longDetail } : e));
    const { picker } = makePicker({ entries, current: 'medium' });
    expect(picker.fixedSlot()).toBe('settings-panel');
    const width = 26;
    const { lines } = dumpLines(picker, width);
    expect(lines.some((l) => l.startsWith('› 4. medium (current)'))).toBe(true);
    const descIdx = lines.findIndex((l) => l.includes('中等推理深度'));
    const noteIdx = lines.findIndex((l) => l.includes('下一轮对话起生效'));
    expect(descIdx).toBeGreaterThan(0);
    expect(noteIdx).toBeGreaterThan(descIdx);
    for (const line of lines) expect(stringWidth(line)).toBeLessThanOrEqual(width);
  });
});

describe('ThinkingPicker 键面与双模式声明', () => {
  it('presentation() 声明 inline、completion() 随选定/取消翻转', () => {
    const { picker } = makePicker({ current: 'off' });
    expect(picker.presentation()).toBe('inline');
    expect(picker.completion()).toBe('active');
    picker.handleEvent(k('escape'));
    expect(picker.completion()).toBe('cancelled');
  });

  it('enter 选定：先收层（onExit）再回调（onSelect）——序律', () => {
    const { picker, onSelect, onExit } = makePicker({ current: 'off' });
    picker.handleEvent(k('down')); // off → minimal
    const order: string[] = [];
    onSelect.mockImplementation(() => order.push('select'));
    onExit.mockImplementation(() => order.push('exit'));
    expect(picker.handleEvent(k('enter'))).toBe(true);
    expect(order).toEqual(['exit', 'select']);
    expect(onSelect).toHaveBeenCalledWith('minimal');
    expect(picker.completion()).toBe('accepted');
  });

  it('数字直达 1–7（key 轨 + kitty text 轨双轨——R165）', () => {
    const { picker, onSelect, onExit } = makePicker({ current: 'high' });
    picker.handleEvent(k('2'));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('minimal');

    const p2 = makePicker({ current: 'high' });
    p2.picker.handleEvent({ kind: 'text', text: '3' } as InputEvent);
    expect(p2.onExit).toHaveBeenCalledTimes(1);
    expect(p2.onSelect).toHaveBeenCalledWith('low');
  });

  it('光标移动：down/up + home/end（渲染面 › 位随行）', () => {
    const { picker } = makePicker({ current: 'off' });
    const selectedLine = (): string => dumpLines(picker, 72).lines.find((l) => l.startsWith('›')) ?? '';
    picker.handleEvent(k('end'));
    expect(selectedLine()).toContain('max');
    picker.handleEvent(k('home'));
    expect(selectedLine()).toContain('off');
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down'));
    expect(selectedLine()).toContain('low');
    picker.handleEvent(k('up'));
    expect(selectedLine()).toContain('minimal');
  });

  it('矮窗滚动：首窗出下指示、end 提窗（尾条目入窗）→ home 回锚顶', () => {
    const { picker } = makePicker({ current: 'off' });
    // 高 9：标题 2 + 上指示 1 + 行区 3 + 下指示 1 + 页脚 2 = 9，容纳窗口化滚动与指示位
    const snap = () => dumpLines(picker, 72, 9).lines;
    const atTop = snap();
    expect(atTop.some((l) => l.startsWith('› 1. off'))).toBe(true);
    expect(atTop.some((l) => l.includes('↓') && l.includes('更多'))).toBe(true);
    picker.handleEvent(k('end'));
    const atEnd = snap();
    expect(atEnd.some((l) => l.startsWith('› 7. max'))).toBe(true);
    expect(atEnd.some((l) => l.includes('1. off'))).toBe(false);
    picker.handleEvent(k('home'));
    expect(snap().some((l) => l.startsWith('› 1. off'))).toBe(true);
  });

  it('pagedown/pageup 翻选：光标跳一屏夹取不越界 + 回跳', () => {
    const { picker } = makePicker({ current: 'off' });
    const snap = () => dumpLines(picker, 72, 7).lines;
    snap(); // 确立视口步幅
    picker.handleEvent(k('pagedown'));
    const mid = snap().find((l) => l.startsWith('›')) ?? '';
    expect(mid).not.toContain('off');
    picker.handleEvent(k('pagedown'));
    picker.handleEvent(k('pagedown'));
    picker.handleEvent(k('pagedown'));
    expect(snap().find((l) => l.startsWith('›'))).toContain('max');
    picker.handleEvent(k('pageup'));
    picker.handleEvent(k('pageup'));
    picker.handleEvent(k('pageup'));
    picker.handleEvent(k('pageup'));
    expect(snap().find((l) => l.startsWith('›'))).toContain('off');
  });

  it('q / Esc 收层零选定回调（q 双轨——kitty text 事件同收）', () => {
    const a = makePicker();
    expect(a.picker.handleEvent(k('escape'))).toBe(true);
    expect(a.onExit).toHaveBeenCalledTimes(1);
    expect(a.onSelect).not.toHaveBeenCalled();
    const b = makePicker();
    expect(b.picker.handleEvent(k('q'))).toBe(true);
    expect(b.onExit).toHaveBeenCalledTimes(1);
    const c = makePicker();
    expect(c.picker.handleEvent({ kind: 'text', text: 'q' } as InputEvent)).toBe(true);
    expect(c.onExit).toHaveBeenCalledTimes(1);
    expect(c.onSelect).not.toHaveBeenCalled();
  });

  it('Ctrl+C = 退出选择器不打断（R26 选择器族）；Ctrl+D = 先收层再转退柄', () => {
    const { picker, onExit, onInterrupt, onQuit } = makePicker();
    picker.handleEvent(k('c', { ctrl: true }));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onInterrupt).not.toHaveBeenCalled();
    expect(onQuit).not.toHaveBeenCalled();
    const fresh = makePicker();
    fresh.picker.handleEvent(k('d', { ctrl: true }));
    expect(fresh.onExit).toHaveBeenCalledTimes(1);
    expect(fresh.onQuit).toHaveBeenCalledTimes(1);
  });

  it('闭锁单次：选定后后续键零二次回调', () => {
    const { picker, onSelect, onExit } = makePicker();
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    picker.handleEvent(k('enter'));
    picker.handleEvent(k('escape'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('未消费键终局吞（模态独占——false 不外溢编辑器）', () => {
    const { picker } = makePicker();
    expect(picker.handleEvent(k('z'))).toBe(true);
  });

  it('滚轮 = 光标 ±3 行夹取不环绕 + 闭锁后滚轮零动作', () => {
    const { picker, onSelect } = makePicker({ current: 'off' });
    const selected = (): string => dumpLines(picker, 72).lines.find((l) => l.startsWith('›')) ?? '';
    expect(selected()).toContain('off');
    picker.handleEvent(wheel('wheel-down')); // 0 → 3 (medium)
    expect(selected()).toContain('medium');
    picker.handleEvent(wheel('wheel-up')); // 3 → 0 (off)
    expect(selected()).toContain('off');
    expect(onSelect).not.toHaveBeenCalled();
    picker.handleEvent(k('q'));
    expect(picker.handleEvent(wheel('wheel-down'))).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe('选中形（TUI 对标 Codex 批 R29/spec-14 + Panel 面——› 保符 + 整行 bg 填充）', () => {
  const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });

  it('在选行：`› ` 保符 + 整行 bg 填充 + fg 可读色 + bold；16 档回退 inverse', () => {
    // truecolor 携 userMessageBg → Panel surface inset(上1/左2/右2)，内容列 [2, 70)
    const { grid, lines } = dumpLines(makePicker({ theme: tc, current: 'off' }).picker, 72);
    const activeRow = lines.findIndex((l) => l.trimStart().startsWith('› 1. off'));
    expect(activeRow).toBeGreaterThan(0);
    expect(grid.getCell(activeRow, 2)?.grapheme).toBe('›');
    for (let c = 2; c < 70; c++) expect(grid.getCell(activeRow, c)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(activeRow, 2)?.style?.fg).toBe('#00002e');
    expect(grid.getCell(activeRow, 2)?.style?.bold).toBe(true);
    expect(grid.getCell(activeRow, 2)?.style?.inverse).toBeUndefined();
    // 16 档缺省主题：回退 inverse + bold 整行（无 userMessageBg → inset 0）
    const { grid: grid16, lines: lines16 } = dumpLines(makePicker({ theme: DEFAULT_THEME, current: 'off' }).picker, 72);
    const row16 = lines16.findIndex((l) => l.startsWith('› 1. off'));
    expect(row16).toBeGreaterThan(0);
    expect(grid16.getCell(row16, 0)?.grapheme).toBe('›');
    expect(grid16.getCell(row16, 0)?.style?.inverse).toBe(true);
    expect(grid16.getCell(row16, 0)?.style?.bold).toBe(true);
    expect(grid16.getCell(row16, 71)?.style?.inverse).toBe(true);
  });
});
