/**
 * /permissions 统一权限弹层件测试（2026-12-02 TUI 对标 Codex 批 R39——07 §4.1
 * L288 R39 批注；承 2026-09-17 会话档位切换面批 F2 sandbox-picker 测试面）：
 * 标题式头行 / 行集三档 / 当前项「（当前）」文本标记（● 并存）/ danger 行警示语
 * / 审批策略行 / 页脚 enter 选定 · esc 返回 / 选中回调 / 「先收副屏再回调」序
 * （SessionPicker 同序律）/ 退出族（q 双轨 / Esc / Ctrl+C 退出选择器 / Ctrl+D
 * 先收屏再退柄）/ 闭锁单次；窄窗右段预算律。
 */
import { describe, expect, it, vi } from 'vitest';
import type { InputEvent, KeyEvent } from '../../engine/index.js';
import { CellGrid, stringWidth } from '../../engine/index.js';
import {
  PermissionsPicker,
  PERMISSIONS_PICKER_TITLE,
  CURRENT_TIER_MARK,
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

/** 测试用三档条目（与 tui-entry 装配位同构——词序单源 SANDBOX_MODES 三档） */
const TEST_ENTRIES: readonly { mode: string; detail: string }[] = [
  { mode: 'read-only', detail: '只读——写与执行全拒' },
  { mode: 'workspace-write', detail: '工作区可写——越界写须审批' },
  { mode: 'danger', detail: '无沙箱——任何命令直跑宿主' },
];

/** 审批策略行探针（host 侧单源合成——本件只呈现） */
const APPROVAL_LINE = '审批策略：ask · 预设 conservative / balanced / open';

/**
 * R190 形探针（2026-12-03 TUI 对标 Codex 批 3b 规范先行——07 §4.1 L322 R190 注
 * 「审批策略行列三值」+ 04 §9 审批档位值集条「列三值与来源」；与 host
 * session-tier-copy permissionsApprovalLine 产物同形——tui-entry 装配测试锁两端一致）
 */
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

describe('PermissionsPicker 呈现', () => {
  it('标题式头行「更新模型权限」（07 L288 R39 批注）+ 三档行集 + 页脚 enter 选定 / esc 返回', () => {
    const { picker } = makePicker();
    const width = 72;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    expect(PERMISSIONS_PICKER_TITLE).toBe('更新模型权限'); // 标题常量 = 规范钉死句
    expect(readRow(grid, 0, width)).toBe('◆ 更新模型权限'); // 标题式（旧「沙箱 · N 级」计数头退役）
    const modes = ['read-only', 'workspace-write', 'danger'];
    modes.forEach((mode, index) => {
      expect(readRow(grid, 1 + index, width)).toContain(mode);
    });
    const footer = readRow(grid, grid.rows - 1, width);
    expect(footer).toContain('enter 选定');
    expect(footer).toContain('esc 返回');
    expect(footer).toContain('即刻生效于后续工具调用'); // A4 分拆形语义提示保留
  });

  it('当前项「（当前）」文本标记只在 current 行（● 锚并存——approvals-049「● 可并存」）；光标 › 首行独立游走', () => {
    const { picker } = makePicker({ current: 'danger' });
    const width = 72;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    expect(CURRENT_TIER_MARK).toBe('（当前）');
    const dangerRow = readRow(grid, 3, width);
    expect(dangerRow).toContain('danger（当前）'); // 文本标记
    expect(dangerRow).toContain('●'); // ● 并存
    expect(dangerRow.startsWith('›')).toBe(false); // 光标不在 danger 行
    expect(readRow(grid, 1, width).startsWith('›')).toBe(true); // 光标 › 在首行
    for (const row of [1, 2]) expect(readRow(grid, row, width)).not.toContain('（当前）');
  });

  it('current 缺席（boot 缺省未设）= 诚实无 ● 亦无「（当前）」锚', () => {
    const { picker } = makePicker({ current: undefined });
    const width = 72;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    for (let row = 1; row <= 3; row++) {
      expect(readRow(grid, row, width)).not.toContain('●');
      expect(readRow(grid, row, width)).not.toContain('（当前）');
    }
  });

  it('danger 行警示语在位（无沙箱——任何命令直跑宿主——07 L322 钉死句）', () => {
    const { picker } = makePicker();
    const width = 72;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    expect(readRow(grid, 3, width)).toContain('直跑宿主');
  });

  it('审批策略行与预设：条目行之后、页脚之前独立一行原样呈现（host 文案单源——本件零拼装）', () => {
    const { picker } = makePicker();
    const width = 72;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    // 量高 = 头 1 + 条目 3 + 审批策略行 1 + 页脚 1 = 6
    expect(grid.rows).toBe(6);
    expect(readRow(grid, 4, width)).toBe(APPROVAL_LINE);
  });

  it('空条目形：头行「无条目」+ 诚实空态行 + 审批策略行照在', () => {
    const { picker } = makePicker({ entries: [] });
    const width = 72;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    expect(readRow(grid, 0, width)).toContain('更新模型权限');
    expect(readRow(grid, 1, width)).toContain('（无条目）');
    expect(readRow(grid, 2, width)).toBe(APPROVAL_LINE);
  });

  it('R190：审批策略行三值与来源原样呈现（host 单源合成——本件零拼装）；行仍恒一条非条目（量高不变）', () => {
    const { picker } = makePicker({ approvalLine: APPROVAL_LINE_R190 });
    const width = 120;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    expect(grid.rows).toBe(6); // 头 1 + 条目 3 + 审批策略行 1 + 页脚 1——三值扩形不增行
    const row = readRow(grid, 4, width);
    expect(row).toBe(APPROVAL_LINE_R190);
    for (const value of ['ask（当前）', 'on-request', 'never', '来源：默认（代码内置）']) {
      expect(row).toContain(value); // 列三值 + 来源（07 §4.1 L322 R190 注）
    }
  });

  it('窄窗：三值行超宽经 fitLine 整字收口不溢出——必列项（值域与来源）排前保全', () => {
    const { picker } = makePicker({ approvalLine: APPROVAL_LINE_R190 });
    const width = 60;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    const row = readRow(grid, 4, width);
    expect(stringWidth(row)).toBeLessThanOrEqual(width);
    expect(row).toContain('审批策略：ask（当前） | on-request | never'); // 值域段保全
  });

  it('R149 结构锁：弹层无「替我批准」行——条目集恒三档、光标只在条目行游走（审批策略行不可达）、enter 只回传档位词、帧内无自动审核文案（守 04 §9「无静默审批」红线）', () => {
    const { picker, onSelect } = makePicker({ approvalLine: APPROVAL_LINE_R190 });
    const width = 120;
    const cursorRow = (): number => {
      const grid = new CellGrid(width, picker.measure(width));
      picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
      for (let row = 0; row < grid.rows; row++) {
        const text = readRow(grid, row, width);
        expect(text).not.toContain('替我批准');
        expect(text.toLowerCase()).not.toContain('approve for me');
        if (text.startsWith('›')) return row;
      }
      return -1;
    };
    expect([1, 2, 3]).toContain(cursorRow());
    for (let step = 0; step < 7; step++) {
      picker.handleEvent(k('down'));
      expect([1, 2, 3]).toContain(cursorRow()); // 审批策略行（row 4）永不可达——非条目
    }
    picker.handleEvent(k('end'));
    expect(cursorRow()).toBe(3);
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('danger'); // 选定只回传档位词——无审批策略/自动审核条目可选
  });

  it('窄窗右段预算律：警示语右段先按预算 … 截断再右对齐——负起列劈毁档名坏形封堵', () => {
    const { picker } = makePicker();
    const width = 20;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    const line = readRow(grid, 3, width);
    expect(line.startsWith('  ')).toBe(true);
    expect(line).toContain('danger');
    expect(line).toContain('…');
    expect(stringWidth(line)).toBeLessThanOrEqual(width);
  });
});

describe('PermissionsPicker 键面', () => {
  it('enter 选定：先收副屏（onExit）再回调（onSelect）——序律；档位词原样回传', () => {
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
    const { picker } = makePicker();
    const width = 72;
    const paint = (): CellGrid => {
      const grid = new CellGrid(width, picker.measure(width));
      picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
      return grid;
    };
    picker.handleEvent(k('end'));
    expect(readRow(paint(), 3, width).startsWith('›')).toBe(true);
    picker.handleEvent(k('home'));
    expect(readRow(paint(), 1, width).startsWith('›')).toBe(true);
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down'));
    expect(readRow(paint(), 3, width).startsWith('›')).toBe(true);
    picker.handleEvent(k('up'));
    expect(readRow(paint(), 2, width).startsWith('›')).toBe(true);
  });

  it('q / Esc 收屏零选定回调（q 双轨——kitty text 事件同收）', () => {
    const a = makePicker();
    expect(a.picker.handleEvent(k('escape'))).toBe(true);
    expect(a.onExit).toHaveBeenCalledTimes(1);
    expect(a.onSelect).not.toHaveBeenCalled();
    const b = makePicker();
    expect(b.picker.handleEvent(k('q'))).toBe(true);
    const c = makePicker();
    expect(c.picker.handleEvent({ kind: 'text', text: 'q' } as InputEvent)).toBe(true);
    expect(c.onExit).toHaveBeenCalledTimes(1);
    expect(c.onSelect).not.toHaveBeenCalled();
  });

  it('Ctrl+C = 退出选择器不打断（R26 选择器族）；Ctrl+D = 先收屏再转退柄', () => {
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
