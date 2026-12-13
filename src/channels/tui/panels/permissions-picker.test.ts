/**
 * /permissions 统一权限弹层测试（B8 迁建 `ListSelectionView` + 审批策略/来源预设拆两行——
 * 设计稿 §5.4 / §10 B8；07 篇 L211 R165/R168 + L288 R39 + L322 R190/R149）：
 * - 无 `◆` 头符、标题「更新模型权限」、headerGap 1、编号沟槽 `{›|空格} {n}. ` + 数字直达；
 * - ` (current)` 后缀 + 初始预选当前项 + `SelectedBelowWhenNarrow{24}`；
 * - 审批策略行与来源/预设行拆两行（100 列下三值、来源与全部预设名完整不截断）；
 * - R149 结构锁（无「替我批准」行、审批策略两行不可停光标）；
 * - 选定先收层再回调、退出族（q 双轨 / Esc / Ctrl+C / Ctrl+D）、闭锁单次。
 */
import { describe, expect, it, vi } from 'vitest';
import type { InputEvent, KeyEvent } from '../../engine/index.js';
import { CellGrid, stringWidth } from '../../engine/index.js';
import {
  CURRENT_TIER_MARK,
  PERMISSIONS_PICKER_TITLE,
  PermissionsPicker,
  splitApprovalLines,
  type PermissionsPickerOptions,
} from './permissions-picker.js';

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

/** 读回一行（trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
  return out.trimEnd();
}

function dumpLines(picker: PermissionsPicker, width = 100, height?: number): { grid: CellGrid; lines: string[] } {
  const h = height ?? picker.measure(width);
  const grid = new CellGrid(width, h);
  picker.render(grid, { row: 0, col: 0, width, height: h });
  return { grid, lines: Array.from({ length: h }, (_, r) => readRow(grid, r, width)) };
}

/** 测试用三档条目（与 tui-entry 装配位同构——词序单源 SANDBOX_MODES 三档） */
const TEST_ENTRIES: readonly { mode: string; detail: string }[] = [
  { mode: 'read-only', detail: '只读——写与执行全拒' },
  { mode: 'workspace-write', detail: '工作区可写——越界写直接拒绝' },
  { mode: 'danger', detail: '无沙箱——任何命令直跑宿主' },
];

/** 审批策略行探针（无来源形） */
const APPROVAL_LINE = '审批策略：ask · 预设 conservative / balanced / open';

/** R190 形探针（三值 + 来源 + 预设——约 105–118 列，拆两行后在 100 列内无截断） */
const APPROVAL_LINE_R190 =
  '审批策略：ask（当前） | on-request | never · 来源：默认（代码内置） · 预设 conservative / balanced / open';

function makePicker(overrides: Partial<PermissionsPickerOptions> = {}) {
  const onSelect = vi.fn();
  const onExit = vi.fn();
  const onInterrupt = vi.fn();
  const onQuit = vi.fn();
  const picker = new PermissionsPicker({
    entries: TEST_ENTRIES,
    current: 'workspace-write',
    approvalLine: APPROVAL_LINE,
    onSelect,
    onExit,
    sessionId: 'sess-abcdef1234567890',
    onInterrupt,
    onQuit,
    ...overrides,
  });
  return { picker, onSelect, onExit, onInterrupt, onQuit };
}

describe('splitApprovalLines（B8 承接 on-request 自报 ⑨——审批策略与来源/预设拆两行）', () => {
  it('按「 · 来源：」或「 · 预设 」拆为两行；单段原样；空串返回空集', () => {
    expect(splitApprovalLines(APPROVAL_LINE_R190)).toEqual([
      '审批策略：ask（当前） | on-request | never',
      '来源：默认（代码内置） · 预设 conservative / balanced / open',
    ]);
    expect(splitApprovalLines(APPROVAL_LINE)).toEqual(['审批策略：ask', '预设 conservative / balanced / open']);
    expect(splitApprovalLines('审批策略：ask（当前） | on-request | never')).toEqual([
      '审批策略：ask（当前） | on-request | never',
    ]);
    expect(splitApprovalLines('')).toEqual([]);
  });
});

describe('PermissionsPicker 呈现（B8 迁建 ListSelectionView）', () => {
  it('标题「更新模型权限」（无 ◆）+ 三档编号行 + 页脚语义与提示', () => {
    const { picker } = makePicker();
    const { lines } = dumpLines(picker, 80);
    expect(PERMISSIONS_PICKER_TITLE).toBe('更新模型权限');
    expect(CURRENT_TIER_MARK).toBe('（当前）');
    expect(lines[0]).toBe('更新模型权限');
    expect(lines[0]).not.toContain('◆');
    expect(lines[1]).toBe(''); // headerGap = 1
    expect(lines.some((l) => l.startsWith('  1. read-only'))).toBe(true);
    expect(lines.some((l) => l.startsWith('› 2. workspace-write (current)'))).toBe(true);
    expect(lines.some((l) => l.startsWith('  3. danger'))).toBe(true);
    expect(lines.some((l) => l.includes('即刻生效于后续工具调用'))).toBe(true);
    expect(lines[lines.length - 1]).toContain('enter 选定');
    expect(lines[lines.length - 1]).toContain('esc 返回');
  });

  it('当前项 ` (current)` 后缀 + 初始预选 current 行（● 退役，R165）', () => {
    const { picker } = makePicker({ current: 'danger' });
    const { lines } = dumpLines(picker, 80);
    expect(lines.some((l) => l.includes('●'))).toBe(false);
    expect(lines.some((l) => l.startsWith('› 3. danger (current)'))).toBe(true);
    expect(lines.some((l) => l.startsWith('  1. read-only'))).toBe(true);
  });

  it('current 缺席（boot 缺省未设）= 诚实无 (current) 锚，光标落首项', () => {
    const { picker } = makePicker({ current: undefined });
    const { lines } = dumpLines(picker, 80);
    expect(lines.some((l) => l.includes('(current)'))).toBe(false);
    expect(lines.some((l) => l.startsWith('› 1. read-only'))).toBe(true);
  });

  it('danger 行警示语在位（无沙箱——任何命令直跑宿主——07 L322 钉死句）', () => {
    const { picker } = makePicker();
    const { lines } = dumpLines(picker, 80);
    expect(lines.some((l) => l.includes('danger') && l.includes('直跑宿主'))).toBe(true);
  });

  it('审批策略行与来源/预设行拆两行：100 列下三值、来源与全部预设名完整不截断', () => {
    const { picker } = makePicker({ approvalLine: APPROVAL_LINE_R190 });
    const { lines } = dumpLines(picker, 100);
    const policyIdx = lines.findIndex((l) => l.includes('审批策略：ask（当前） | on-request | never'));
    const sourceIdx = lines.findIndex(
      (l) => l.includes('来源：默认（代码内置）') && l.includes('conservative / balanced / open'),
    );
    expect(policyIdx).toBeGreaterThan(0);
    expect(sourceIdx).toBe(policyIdx + 1);
    expect(lines[sourceIdx]).not.toContain('…');
    // 位于条目之后、页脚之前
    const dangerIdx = lines.findIndex((l) => l.includes('3. danger'));
    expect(policyIdx).toBeGreaterThan(dangerIdx);
    expect(sourceIdx).toBeLessThan(lines.length - 1);
  });

  it('空条目形：副标题「无条目」+ 诚实空态行 + 审批策略两行照在', () => {
    const { picker } = makePicker({ entries: [] });
    const { lines } = dumpLines(picker, 80);
    expect(lines[0]).toBe('更新模型权限');
    expect(lines[1]).toBe('无条目');
    expect(lines.some((l) => l.includes('（无条目）'))).toBe(true);
    expect(lines.some((l) => l.includes('审批策略：ask'))).toBe(true);
    expect(lines.some((l) => l.includes('预设 conservative / balanced / open'))).toBe(true);
  });

  it('窄窗（宽 60）：审批策略三值完整保全，超宽行整字 … 收口不越窗', () => {
    const { picker } = makePicker({ approvalLine: APPROVAL_LINE_R190 });
    const { lines } = dumpLines(picker, 60);
    for (const line of lines) expect(stringWidth(line)).toBeLessThanOrEqual(60);
    expect(lines.some((l) => l.includes('审批策略：ask（当前） | on-request | never'))).toBe(true);
  });

  it('R149 结构锁：无「替我批准」行、光标仅在三档游走（审批策略两行不可达）、enter 只回传档位词', () => {
    const { picker, onSelect } = makePicker({ current: 'read-only', approvalLine: APPROVAL_LINE_R190 });
    const selectedText = (): string => {
      const { lines } = dumpLines(picker, 100);
      for (const line of lines) {
        expect(line).not.toContain('替我批准');
        expect(line.toLowerCase()).not.toContain('approve for me');
      }
      return lines.find((l) => l.startsWith('›')) ?? '';
    };
    for (let step = 0; step < 7; step++) {
      picker.handleEvent(k('down'));
      const cur = selectedText();
      expect(['read-only', 'workspace-write', 'danger'].some((m) => cur.includes(m))).toBe(true);
      expect(cur).not.toContain('审批策略');
    }
    picker.handleEvent(k('end'));
    expect(selectedText()).toContain('danger');
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('danger');
  });

  it('极窄窗 SelectedBelowWhenNarrow{24}：档名完整保留、选中项警示语落页脚说明位且与视图 note 并显、不越窗', () => {
    const { picker } = makePicker({ current: 'danger' });
    expect(picker.fixedSlot()).toBe('settings-panel');
    const width = 26;
    const { lines } = dumpLines(picker, width);
    expect(lines.some((l) => l.startsWith('› 3. danger (current)'))).toBe(true);
    const descIdx = lines.findIndex((l) => l.includes('直跑宿主'));
    const noteIdx = lines.findIndex((l) => l.includes('即刻生效于后续工具调用'));
    expect(descIdx).toBeGreaterThan(0);
    expect(noteIdx).toBeGreaterThan(descIdx);
    for (const line of lines) expect(stringWidth(line)).toBeLessThanOrEqual(width);
  });
});

describe('PermissionsPicker 键面与双模式声明', () => {
  it('presentation() 声明 inline、数字直达 1–3 先收层再回调', () => {
    const { picker, onSelect, onExit } = makePicker({ current: 'workspace-write' });
    expect(picker.presentation()).toBe('inline');
    expect(picker.completion()).toBe('active');
    const order: string[] = [];
    onExit.mockImplementation(() => order.push('exit'));
    onSelect.mockImplementation(() => order.push('select'));
    picker.handleEvent(k('1'));
    expect(order).toEqual(['exit', 'select']);
    expect(onSelect).toHaveBeenCalledWith('read-only');
    expect(picker.completion()).toBe('accepted');
  });

  it('enter 选定：先收层（onExit）再回调（onSelect）——序律；档位词原样回传', () => {
    const { picker, onSelect, onExit } = makePicker({ current: 'read-only' });
    picker.handleEvent(k('down')); // read-only → workspace-write
    const order: string[] = [];
    onSelect.mockImplementation(() => order.push('select'));
    onExit.mockImplementation(() => order.push('exit'));
    expect(picker.handleEvent(k('enter'))).toBe(true);
    expect(order).toEqual(['exit', 'select']);
    expect(onSelect).toHaveBeenCalledWith('workspace-write');
  });

  it('光标移动：down/up + home/end（渲染面 › 位随行）', () => {
    const { picker } = makePicker({ current: 'read-only' });
    const selected = (): string => dumpLines(picker, 80).lines.find((l) => l.startsWith('›')) ?? '';
    picker.handleEvent(k('end'));
    expect(selected()).toContain('danger');
    picker.handleEvent(k('home'));
    expect(selected()).toContain('read-only');
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down'));
    expect(selected()).toContain('danger');
    picker.handleEvent(k('up'));
    expect(selected()).toContain('workspace-write');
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
});
