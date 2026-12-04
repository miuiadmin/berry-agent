/**
 * `/tui` 屏幕模式选择器测试（屏幕模型 B10——设计稿 §7.4 L319 / §10 B10；
 * 对偶 codex `chatwidget/tui_mode_picker.rs:11-42` + `app/tui_mode_picker.rs:9-33`）：
 * - 两项（scrollback / fullscreen）+ scrollback 屏幕阅读器退路说明 + 当前项 ` (current)` 标与预选；
 * - `requireExplicitConfirmation: true` 锁：数字键 `1` / `2` 只移光标不执行，须 Enter 确认；
 * - 脚注「重启后生效；启动旗标仍优先」与回执单源 `formatTuiModeSavedReceipt`；
 * - 先收层再回调（`onExit` → `onSelect`）、退出族（`q` 双轨 / Esc / Ctrl+C / Ctrl+D）、
 *   滚轮夹取、窄宽帧渲染与 `presentation(): 'inline'`。
 */
import { describe, expect, it, vi } from 'vitest';
import type { InputEvent, KeyEvent, MouseEvent } from '../../engine/index.js';
import { CellGrid } from '../../engine/index.js';
import {
  buildTuiModeSelectionItems,
  formatTuiModeSavedReceipt,
  TUI_MODE_FOOTER_NOTE,
  TuiModePicker,
} from './tui-mode-picker.js';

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

function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
  return out.trimEnd();
}

function dumpLines(picker: TuiModePicker, width = 96, height?: number): { grid: CellGrid; lines: string[] } {
  const h = height ?? picker.measure(width);
  const grid = new CellGrid(width, h);
  picker.render(grid, { row: 0, col: 0, width, height: h });
  return { grid, lines: Array.from({ length: h }, (_, r) => readRow(grid, r, width)) };
}

describe('TuiModePicker（屏幕模型 B10——/tui 选择器）', () => {
  it('帧断言（scrollback 为当前项）：标题、两项说明（含屏幕阅读器退路）、(current) 标记与脚注齐全', () => {
    const picker = new TuiModePicker({
      currentFullscreen: false,
      onSelect: () => {},
      onExit: () => {},
    });
    expect(picker.presentation()).toBe('inline');
    expect(picker.completion()).toBe('active');
    const { lines } = dumpLines(picker, 108);
    const full = lines.join('\n');
    expect(full).toContain('下次启动的 TUI 模式');
    expect(full).toMatch(/›\s*1\.\s*scrollback \(current\)/);
    expect(full).toContain('终端原生复制、粘贴与滚动回看');
    expect(full).toContain('屏幕阅读器与终端原生查找用户的正式退路');
    expect(full).toMatch(/\s2\.\s*fullscreen/);
    expect(full).not.toContain('fullscreen (current)');
    expect(full).toContain('在 berry 的全屏视图内滚动');
    expect(full).toContain(TUI_MODE_FOOTER_NOTE);
  });

  it('帧断言（fullscreen 为当前项）：预选落到第 2 项且标 (current)', () => {
    const picker = new TuiModePicker({
      currentFullscreen: true,
      onSelect: () => {},
      onExit: () => {},
    });
    const { lines } = dumpLines(picker, 108);
    const full = lines.join('\n');
    expect(full).toMatch(/\s1\.\s*scrollback/);
    expect(full).not.toContain('scrollback (current)');
    expect(full).toMatch(/›\s*2\.\s*fullscreen \(current\)/);
  });

  it('requireExplicitConfirmation：数字键 1 / 2 只移动光标不直接选定，按 Enter 后先收层再回调', () => {
    const order: string[] = [];
    const onSelect = vi.fn((enabled: boolean) => order.push(`select:${String(enabled)}`));
    const onExit = vi.fn(() => order.push('exit'));
    const picker = new TuiModePicker({
      currentFullscreen: false,
      onSelect,
      onExit,
    });
    // 数字 2（key 轨）→ 光标移到 fullscreen，但不触发 onSelect / onExit
    picker.handleEvent(k('2'));
    expect(onSelect).not.toHaveBeenCalled();
    expect(onExit).not.toHaveBeenCalled();
    expect(picker.completion()).toBe('active');
    expect(dumpLines(picker, 108).lines.join('\n')).toMatch(/›\s*2\.\s*fullscreen/);

    // 数字 1（kitty text 轨）→ 移回 scrollback，仍不触发
    const text1: InputEvent = { kind: 'text', text: '1' };
    picker.handleEvent(text1);
    expect(onSelect).not.toHaveBeenCalled();
    expect(dumpLines(picker, 108).lines.join('\n')).toMatch(/›\s*1\.\s*scrollback/);

    // 下移到 fullscreen 并按 Enter → 先 onExit 后 onSelect(true)
    picker.handleEvent(k('down'));
    picker.handleEvent(k('enter'));
    expect(order).toEqual(['exit', 'select:true']);
    expect(picker.completion()).toBe('accepted');
    // 闭锁：退出后再次 Enter 不重复回调
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('取消路径：Esc / q 双轨 / Ctrl+C 均不触发 onSelect 且收口为 cancelled；Ctrl+D 转发 onQuit', () => {
    for (const ev of [k('escape'), k('q'), { kind: 'text', text: 'q' } as InputEvent]) {
      const onSelect = vi.fn();
      const onExit = vi.fn();
      const picker = new TuiModePicker({ currentFullscreen: false, onSelect, onExit });
      picker.handleEvent(ev);
      expect(onSelect).not.toHaveBeenCalled();
      expect(onExit).toHaveBeenCalledTimes(1);
      expect(picker.completion()).toBe('cancelled');
    }

    // ctrl+c（onInterruptKey）
    const onSelectInt = vi.fn();
    const onExitInt = vi.fn();
    const pInt = new TuiModePicker({ currentFullscreen: true, onSelect: onSelectInt, onExit: onExitInt });
    expect(pInt.onInterruptKey()).toBe('handled');
    expect(onSelectInt).not.toHaveBeenCalled();
    expect(onExitInt).toHaveBeenCalledTimes(1);
    expect(pInt.completion()).toBe('cancelled');

    // ctrl+d（onQuit）
    const onQuit = vi.fn();
    const pQuit = new TuiModePicker({ currentFullscreen: false, onSelect: () => {}, onExit: () => {}, onQuit });
    pQuit.handleEvent(k('d', { ctrl: true }));
    expect(onQuit).toHaveBeenCalledTimes(1);
  });

  it('滚轮夹取步进与窄宽（40 列）安全渲染不崩', () => {
    const picker = new TuiModePicker({ currentFullscreen: false, onSelect: () => {}, onExit: () => {} });
    picker.setMaxHeight(12);
    picker.handleEvent(wheel('wheel-down'));
    expect(dumpLines(picker, 96).lines.join('\n')).toMatch(/›\s*2\.\s*fullscreen/);
    picker.handleEvent(wheel('wheel-up'));
    expect(dumpLines(picker, 96).lines.join('\n')).toMatch(/›\s*1\.\s*scrollback/);
    // 窄宽不抛错且保留两项与脚注
    const narrow = dumpLines(picker, 40).lines.join('\n');
    expect(narrow).toContain('scrollback');
    expect(narrow).toContain('fullscreen');
    expect(narrow).toContain(TUI_MODE_FOOTER_NOTE);
  });

  it('行集构造单源与落盘回执文案单源', () => {
    const a = buildTuiModeSelectionItems(false);
    expect(a.initialSelectedIndex).toBe(0);
    expect(a.items.map((i) => [i.name, i.isCurrent, i.requireExplicitConfirmation])).toEqual([
      ['scrollback', true, true],
      ['fullscreen', false, true],
    ]);
    const b = buildTuiModeSelectionItems(true);
    expect(b.initialSelectedIndex).toBe(1);
    expect(b.items[1]?.isCurrent).toBe(true);

    expect(formatTuiModeSavedReceipt(false)).toContain('已保存 TUI 模式：');
    expect(formatTuiModeSavedReceipt(false)).toContain('scrollback');
    expect(formatTuiModeSavedReceipt(false)).toContain(TUI_MODE_FOOTER_NOTE);
    expect(formatTuiModeSavedReceipt(true)).toContain('已保存 TUI 模式：');
    expect(formatTuiModeSavedReceipt(true)).toContain('fullscreen');
    expect(formatTuiModeSavedReceipt(true)).toContain(TUI_MODE_FOOTER_NOTE);
  });
});
