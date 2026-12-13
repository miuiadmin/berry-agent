/**
 * `/tui` 屏幕模式选择器测试（屏幕模型 B10——设计稿 §7.4 L321 / §10 B10；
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
import { DARK_PALETTE, resolveTheme } from '../theme/index.js';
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

  it('行集构造单源与落盘回执文案逐字钉（设计稿 §7.4 `/tui` 行追注——脚注与回执两形）', () => {
    const a = buildTuiModeSelectionItems(false);
    expect(a.initialSelectedIndex).toBe(0);
    expect(a.items.map((i) => [i.name, i.isCurrent, i.requireExplicitConfirmation])).toEqual([
      ['scrollback', true, true],
      ['fullscreen', false, true],
    ]);
    const b = buildTuiModeSelectionItems(true);
    expect(b.initialSelectedIndex).toBe(1);
    expect(b.items[1]?.isCurrent).toBe(true);

    expect(TUI_MODE_FOOTER_NOTE).toBe('重启后生效；启动旗标仍优先');
    expect(formatTuiModeSavedReceipt(false)).toBe(
      '已保存 TUI 模式：终端滚动（scrollback）——重启后生效；启动旗标仍优先',
    );
    expect(formatTuiModeSavedReceipt(true)).toBe('已保存 TUI 模式：全屏视图（fullscreen）——重启后生效；启动旗标仍优先');
  });

  it('Panel 面可观测：truecolor 携 userMessageBg 主题下四周内衬——说明↔行归属、页脚键位提示与脚注逐行钉', () => {
    // 与 thinking-picker.test.ts 同形：truecolor 携 userMessageBg → Panel surface inset（上 1 / 左 2 / 右 2），
    // 内容列 [2, 118)（宽 120——足够放下 scrollback 的长说明）；surface: 'panel' 写错即内衬消失
    // （缺省主题下 userMessageBg 为 undefined，该选项不可观测）
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    const picker = new TuiModePicker({
      currentFullscreen: false,
      onSelect: () => {},
      onExit: () => {},
      theme: tc,
    });
    const { grid, lines } = dumpLines(picker, 120);
    const sbRow = lines.findIndex((l) => l.trimStart().startsWith('› 1. scrollback'));
    expect(sbRow).toBeGreaterThan(0); // 上内衬 1 行——内容不自首行起
    expect(grid.getCell(sbRow, 2)?.grapheme).toBe('›'); // 左内衬 2 列
    for (let c = 2; c < 118; c++) expect(grid.getCell(sbRow, c)?.style?.bg).toBe(tc.selectionBg);
    // 说明↔行归属（两项说明对调即红）
    expect(lines[sbRow]).toMatch(/›\s*1\.\s*scrollback \(current\)\s+终端原生复制、粘贴与滚动回看/);
    expect(lines[sbRow]).toContain('屏幕阅读器与终端原生查找用户的正式退路');
    const fsRow = lines.findIndex((l) => l.trimStart().startsWith('2. fullscreen'));
    expect(fsRow).toBe(sbRow + 1);
    expect(lines[fsRow]).toMatch(/\s2\.\s*fullscreen\s+在 berry 的全屏视图内滚动$/);
    expect(lines[fsRow]).not.toContain('终端原生');
    // 页脚键位提示（置空即红）
    const hintRow = lines.findIndex((l) => l.includes('移动') && l.includes('确认') && l.includes('取消'));
    expect(hintRow).toBeGreaterThan(fsRow);
    expect(lines[hintRow]).toMatch(/↑↓\s+移动/);
    expect(lines[hintRow]).toMatch(/enter\s+确认/);
    expect(lines[hintRow]).toMatch(/q\/esc\s+取消/);
    // 脚注逐字
    expect(lines.find((l) => l.includes('重启后生效'))?.trim()).toBe('重启后生效；启动旗标仍优先');
  });

  it('setMaxHeight 委托：设帽后量高与渲染高度被夹到帽', () => {
    const picker = new TuiModePicker({ currentFullscreen: false, onSelect: () => {}, onExit: () => {} });
    const natural = picker.measure(96);
    expect(natural).toBeGreaterThan(4);
    picker.setMaxHeight(4);
    expect(picker.measure(96)).toBeLessThanOrEqual(4);
    expect(dumpLines(picker, 96).lines.length).toBeLessThanOrEqual(4);
  });

  it('【修前红·cr2 MINOR-2】可选 notice：提示行落在标题下（选择期可见、量高随增），窄宽按宽折行；缺席时零提示行且规范脚注位不变', () => {
    const NOTICE = 'settings.json 格式异常——当前标注可能已过期，本次选定不会保存（修复该文件后重试）';
    const firstRowOf = (lines: readonly string[]): number =>
      lines.findIndex((l) => /›\s*1\.\s*scrollback \(current\)/.test(l));
    const plain = new TuiModePicker({ currentFullscreen: false, onSelect: () => {}, onExit: () => {} });
    const plainLines = dumpLines(plain, 108).lines;
    expect(plainLines.join('\n')).not.toContain('当前标注可能已过期');
    const plainTitleRow = plainLines.findIndex((l) => l.trim() === '下次启动的 TUI 模式');
    const plainFirstRow = firstRowOf(plainLines);
    expect(plainTitleRow).toBeGreaterThanOrEqual(0);
    expect(plainFirstRow).toBeGreaterThan(plainTitleRow); // 缺席：标题与其后行集之间无提示行

    const withNotice = new TuiModePicker({
      currentFullscreen: false,
      onSelect: () => {},
      onExit: () => {},
      notice: NOTICE,
    });
    // 量高随提示行增 1（宽屏单行）
    expect(withNotice.measure(108)).toBe(plain.measure(108) + 1);
    const { grid, lines } = dumpLines(withNotice, 108);
    const titleRow = lines.findIndex((l) => l.trim() === '下次启动的 TUI 模式');
    expect(lines[titleRow + 1]?.trim()).toBe(NOTICE); // 提示行紧随标题
    // 行集整体下移恰 1 行（提示行占位——标题到首行的行距 +1）
    expect(firstRowOf(lines)).toBe(titleRow + (plainFirstRow - plainTitleRow) + 1);
    expect(lines[titleRow + 1]).not.toMatch(/scrollback/); // 提示行不吞行集
    expect(lines.find((l) => l.includes('重启后生效'))?.trim()).toBe(TUI_MODE_FOOTER_NOTE); // 规范脚注位不被挤占
    // 提示行 dim（副标题样式——与标题 accent/bold 分档）
    const noticeCell = grid.getCell(titleRow + 1, 0);
    expect(noticeCell?.style?.dim).toBe(true);
    expect(noticeCell?.style?.bold).not.toBe(true);
    // 窄宽（40 列）按宽折行不丢字、不崩
    const narrow = dumpLines(withNotice, 40).lines.join('');
    expect(narrow.replace(/\s+/g, '')).toContain(NOTICE.replace(/\s+/g, ''));
    expect(withNotice.completion()).toBe('active');
  });

  it('贴底设置面板新契约：fixedSlot="settings-panel"；窄窗 SelectedBelowWhenNarrow{24} 所选描述与脚注并显不覆盖', () => {
    const picker = new TuiModePicker({ currentFullscreen: false, onSelect: () => {}, onExit: () => {} });
    expect(picker.presentation()).toBe('inline');
    expect(picker.fixedSlot()).toBe('settings-panel');
    // 40 列窄窗下描述余宽 < 24：所选条目描述折至列表下方说明位，紧邻 TUI_MODE_FOOTER_NOTE 之上并显
    const { lines } = dumpLines(picker, 40);
    const joined = lines.join('\n');
    const descIdx = lines.findIndex((l) => l.includes('终端原生复制'));
    const noteIdx = lines.findIndex((l) => l.includes('重启后生效'));
    expect(descIdx).toBeGreaterThan(0);
    expect(noteIdx).toBeGreaterThan(descIdx);
    expect(joined.replace(/\s+/g, '')).toContain('屏幕阅读器与终端原生查找用户的正式退路');
    expect(joined).toContain(TUI_MODE_FOOTER_NOTE);
    // 切换选中项到 fullscreen 后下方说明位随动
    picker.handleEvent(k('down'));
    const after = dumpLines(picker, 40).lines;
    expect(after.some((l) => l.includes('在 berry 的全屏视图内滚动'))).toBe(true);
    expect(after.some((l) => l.includes(TUI_MODE_FOOTER_NOTE))).toBe(true);
  });
});
