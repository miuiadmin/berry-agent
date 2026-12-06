/**
 * danger 档确认闸面板件测试（2026-12-02 TUI 对标 Codex 批 R03——07 §4.1 L322
 * 翻档注：进 danger 两路皆先弹确认；标题「启用无沙箱模式？」+ 红字后果句 +
 * 否定项排前（取消在前、「是，仍要继续」在后）；取消 = 留原档零确认回调）。
 *
 * 对标来源（只作注释引证——标识符零品牌词）：codex tui/src/chatwidget/
 * permission_popups.rs:425-503 open_full_access_confirmation——标题
 * 「Enable full access?」+ 红字风险句 + 两项；berry 有意加强两点：否定项排前
 * 且缺省光标落否定项（codex 肯定项在前且为缺省落点）。
 */
import { describe, expect, it, vi } from 'vitest';
import type { KeyEvent } from '../../engine/index.js';
import { CellGrid, colorRgb, stringWidth } from '../../engine/index.js';
import { DARK_PALETTE, DEFAULT_THEME, overlayBoard, resolveTheme } from '../theme/index.js';
import {
  DangerTierConfirm,
  DANGER_CONFIRM_TITLE,
  DANGER_CONFIRM_CONSEQUENCE,
  DANGER_CONFIRM_WARNING,
  DANGER_CONFIRM_CANCEL,
  DANGER_CONFIRM_CANCEL_HINT,
  DANGER_CONFIRM_ACCEPT,
} from './danger-tier-confirm.js';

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

function makeConfirm() {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const onExit = vi.fn();
  const onQuit = vi.fn();
  const panel = new DangerTierConfirm({
    onConfirm,
    onCancel,
    sessionId: 'sess-abcdef1234567890',
    onExit,
    onQuit,
  });
  return { panel, onConfirm, onCancel, onExit, onQuit };
}

/** 找到首个含锚串的行号（-1 = 未找到） */
function rowOf(grid: CellGrid, needle: string, width: number): number {
  for (let row = 0; row < grid.rows; row++) {
    if (readRow(grid, row, width).includes(needle)) return row;
  }
  return -1;
}

describe('DangerTierConfirm 呈现', () => {
  it('标题「启用无沙箱模式？」+ 后果句折行 + 否定项排前（取消行在肯定行之前）+ 页脚 enter 选定 / esc 返回', () => {
    const { panel } = makeConfirm();
    const width = 72;
    const grid = new CellGrid(width, panel.measure(width));
    panel.render(grid, { row: 0, col: 0, width, height: grid.rows });
    expect(DANGER_CONFIRM_TITLE).toBe('启用无沙箱模式？'); // 规范钉死句
    expect(readRow(grid, 0, width)).toContain('启用无沙箱模式？');
    const cancelRow = rowOf(grid, DANGER_CONFIRM_CANCEL, width);
    const acceptRow = rowOf(grid, DANGER_CONFIRM_ACCEPT, width);
    expect(cancelRow).toBeGreaterThan(0);
    expect(acceptRow).toBeGreaterThan(cancelRow); // 否定项排前
    expect(DANGER_CONFIRM_CANCEL).toBe('取消');
    expect(DANGER_CONFIRM_ACCEPT).toBe('是，仍要继续');
    const footer = readRow(grid, grid.rows - 1, width);
    expect(footer).toContain('enter 选定');
    expect(footer).toContain('esc 返回');
  });

  it('红字后果句：警示段着主题 error 色（theme.error——红），后果陈述段不着色（终端缺省前景）', () => {
    const { panel } = makeConfirm();
    const width = 90; // 足宽——警示段单行可整句锚定
    const grid = new CellGrid(width, panel.measure(width));
    panel.render(grid, { row: 0, col: 0, width, height: grid.rows });
    const warningRow = rowOf(grid, DANGER_CONFIRM_WARNING.slice(0, 6), width);
    expect(warningRow).toBeGreaterThan(0);
    expect(grid.getCell(warningRow, 2)?.style?.fg).toBe(DEFAULT_THEME.error); // 红字
    // 后果陈述段（警示段之前）不着 error 色
    const statementRow = rowOf(grid, '直跑宿主', width);
    expect(statementRow).toBeGreaterThan(0);
    expect(statementRow).toBeLessThan(warningRow);
    expect(grid.getCell(statementRow, 2)?.style?.fg).not.toBe(DEFAULT_THEME.error);
  });

  it('【修前红】后果陈述段 Stage 0 定句：删「不经审批」（缺省 ask 下确认后首个 bash 即弹——该句失实），保留子串「直跑宿主」；红字警示段字面逐字不动（07 L322 ①）', () => {
    // 常量面：定句整句锁（Stage 0 一句形——模式对未落，仅止血）
    expect(DANGER_CONFIRM_CONSEQUENCE).toBe('无沙箱模式下任何命令直跑宿主——可读写本机任意文件、访问网络。');
    expect(DANGER_CONFIRM_CONSEQUENCE).not.toContain('不经审批');
    expect(DANGER_CONFIRM_CONSEQUENCE).toContain('直跑宿主'); // 两处陈述段锚的子串保留
    // 红字警示段逐字锁（07 §4.4 红线④——警示段字面不动）
    expect(DANGER_CONFIRM_WARNING).toBe('启用无沙箱会显著增加数据丢失、泄露与意外行为的风险，请谨慎操作。');
    // 渲染面：陈述段折行逐行拼回后同样不含「不经审批」（渲染读常量——双面同锁防只改常量名不改呈现）
    const { panel } = makeConfirm();
    const width = 72;
    const grid = new CellGrid(width, panel.measure(width));
    panel.render(grid, { row: 0, col: 0, width, height: grid.rows });
    const warningRow = rowOf(grid, DANGER_CONFIRM_WARNING.slice(0, 6), width);
    const statement = Array.from({ length: warningRow }, (_, r) => readRow(grid, r, width)).join('');
    expect(statement).toContain('直跑宿主');
    expect(statement).toContain('访问网络。');
    expect(statement).not.toContain('不经审批');
  });

  it('【主题 × 状态合流批修前红】警示段走 status 单源工厂 Failure 档：error 键 + 恒 bold（R82「status 消费位恒 bold」——danger 档确认面板）；自定义板 error 覆写随行', () => {
    // 修前：警示段 `{ fg: error }` 无 bold——本锁红
    const width = 90;
    const { panel } = makeConfirm();
    const grid = new CellGrid(width, panel.measure(width));
    panel.render(grid, { row: 0, col: 0, width, height: grid.rows });
    const warningRow = rowOf(grid, DANGER_CONFIRM_WARNING.slice(0, 6), width);
    expect(grid.getCell(warningRow, 2)?.style).toEqual({ fg: DEFAULT_THEME.error, bold: true });
    const statementRow = rowOf(grid, '直跑宿主', width);
    expect(grid.getCell(statementRow, 2)?.style?.bold).toBeUndefined(); // 陈述段不染 bold
    const custom = resolveTheme(overlayBoard(DARK_PALETTE, { error: { r: 4, g: 5, b: 6 } }), 'truecolor');
    const customPanel = new DangerTierConfirm({
      onConfirm: () => {},
      onCancel: () => {},
      sessionId: 'sess-abcdef1234567890',
      onExit: () => {},
      theme: custom,
    });
    const grid2 = new CellGrid(width, customPanel.measure(width));
    customPanel.render(grid2, { row: 0, col: 0, width, height: grid2.rows });
    expect(grid2.getCell(rowOf(grid2, DANGER_CONFIRM_WARNING.slice(0, 6), width), 2)?.style).toEqual({
      fg: colorRgb('#040506'),
      bold: true,
    });
  });

  it('缺省光标落否定项（取消行带 ›——enter 不移动即取消）', () => {
    const { panel } = makeConfirm();
    const width = 72;
    const grid = new CellGrid(width, panel.measure(width));
    panel.render(grid, { row: 0, col: 0, width, height: grid.rows });
    const cancelRow = rowOf(grid, DANGER_CONFIRM_CANCEL, width);
    const acceptRow = rowOf(grid, DANGER_CONFIRM_ACCEPT, width);
    expect(readRow(grid, cancelRow, width).startsWith('›')).toBe(true);
    expect(readRow(grid, acceptRow, width).startsWith('›')).toBe(false);
  });

  it('窄窗：后果句按宽折行不越窗（空行恰两处设计间隙——无幽灵空行）；矮窗保底 = 头行 + 两选项 + 页脚恒在（后果句让位）', () => {
    const { panel } = makeConfirm();
    const width = 24;
    const full = new CellGrid(width, panel.measure(width));
    panel.render(full, { row: 0, col: 0, width, height: full.rows });
    let blanks = 0;
    for (let row = 0; row < full.rows; row++) {
      const line = readRow(full, row, width);
      expect(stringWidth(line)).toBeLessThanOrEqual(width); // 折行产物不越窗
      if (line === '') blanks += 1;
    }
    expect(blanks).toBe(2); // 陈述段与警示段之间 / 警示段与选项之间两处设计间隙
    // 折行衔接：陈述段首行 = 句首（20 列容 10 汉字——「无沙箱模式下任何命令」）；
    // 警示段首行在其后的空行之后（句首「启用无沙箱会…」）
    expect(rowOf(full, '无沙箱模式下任何命令', width)).toBe(1);
    const warningRow = rowOf(full, '启用无沙箱会', width);
    expect(warningRow).toBeGreaterThan(2);
    expect(readRow(full, warningRow - 1, width)).toBe(''); // 前一行是设计间隙
    // 矮窗 4 行：头 + 两项 + 页脚
    const short = new CellGrid(width, 4);
    panel.render(short, { row: 0, col: 0, width, height: 4 });
    expect(readRow(short, 0, width)).toContain('启用无沙箱模式？');
    expect(readRow(short, 1, width)).toContain(DANGER_CONFIRM_CANCEL);
    expect(readRow(short, 2, width)).toContain(DANGER_CONFIRM_ACCEPT);
    expect(readRow(short, 3, width)).toContain('enter 选定');
    // 矮窗 5 行：后果句块恰余 1 行预算——警示段（红字）首行保留到最后（Wave 1b 冷读闸乙-5 修前红：旧形留陈述段首行、红字警示整段缺席）
    const five = new CellGrid(width, 5);
    panel.render(five, { row: 0, col: 0, width, height: 5 });
    expect(readRow(five, 1, width)).toContain('启用无沙箱会');
    expect(five.getCell(1, 2)?.style?.fg).toBe(DEFAULT_THEME.error);
    expect(readRow(five, 2, width)).toContain(DANGER_CONFIRM_CANCEL);
    // 窄×矮窗口（宽 24 × 高 6）：余 2 行预算 → 红字警示段先占满，陈述段退场
    const six = new CellGrid(width, 6);
    panel.render(six, { row: 0, col: 0, width, height: 6 });
    expect(rowOf(six, '启用无沙箱会', width)).toBeGreaterThan(0);
    expect(six.getCell(rowOf(six, '启用无沙箱会', width), 2)?.style?.fg).toBe(DEFAULT_THEME.error);
    // 窄×矮窗口（宽 24 × 高 8）：余 4 行预算 → 警示段 4 行全保、陈述段整段先让
    const eight = new CellGrid(width, 8);
    panel.render(eight, { row: 0, col: 0, width, height: 8 });
    expect(rowOf(eight, '启用无沙箱会', width)).toBe(1);
    expect(eight.getCell(1, 2)?.style?.fg).toBe(DEFAULT_THEME.error);
    expect(rowOf(eight, '无沙箱模式下任何命令', width)).toBe(-1);
    // 窄×矮窗口（宽 24 × 高 9）：余 5 行预算（警示段 4 行 + 陈述段首行 1 行；陈述段尾行与设计空行先让）
    const nine = new CellGrid(width, 9);
    panel.render(nine, { row: 0, col: 0, width, height: 9 });
    expect(rowOf(nine, '无沙箱模式下任何命令', width)).toBe(1);
    const wRow9 = rowOf(nine, '启用无沙箱会', width);
    expect(wRow9).toBe(2);
    expect(nine.getCell(wRow9, 2)?.style?.fg).toBe(DEFAULT_THEME.error);
  });
});

describe('DangerTierConfirm 选中形（选中形单源——picker 族同律）', () => {
  it('在选行整行底色铺到右缘、右段说明同底不加粗；未选行无底色', () => {
    const width = 72;
    // 真彩主题 + 探测背景在场 → selectionBg 动态取色腿产出（填充形）
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    expect(tc.selectionBg).toBeDefined();
    const panel = new DangerTierConfirm({
      onConfirm: () => undefined,
      onCancel: () => undefined,
      sessionId: 'sess-abcdef1234567890',
      onExit: () => undefined,
      theme: tc,
    });
    const grid = new CellGrid(width, panel.measure(width));
    panel.render(grid, { row: 0, col: 0, width, height: grid.rows });
    const row = rowOf(grid, `› ${DANGER_CONFIRM_CANCEL}`, width); // 缺省光标落取消行
    expect(row).toBeGreaterThan(0);
    for (let col = 0; col < width; col++) expect(grid.getCell(row, col)?.style?.bg).toEqual(tc.selectionBg);
    // 左段首格加粗；右段说明（次级段样式）同底、不加粗
    expect(grid.getCell(row, 0)?.style?.bold).toBe(true);
    const hintCol = width - stringWidth(DANGER_CONFIRM_CANCEL_HINT);
    expect(grid.getCell(row, hintCol)?.style?.bg).toEqual(tc.selectionBg);
    expect(grid.getCell(row, hintCol)?.style?.bold).toBeUndefined();
    // 未选行（肯定行——紧随其后）：整行无底色
    for (let col = 0; col < width; col++) expect(grid.getCell(row + 1, col)?.style?.bg).toBeUndefined();
  });
});

describe('DangerTierConfirm 键面', () => {
  it('enter 缺省路 = 取消（否定项）：先收副屏（onExit）再 onCancel；零 onConfirm', () => {
    const { panel, onConfirm, onCancel, onExit } = makeConfirm();
    const order: string[] = [];
    onCancel.mockImplementation(() => order.push('cancel'));
    onExit.mockImplementation(() => order.push('exit'));
    expect(panel.handleEvent(k('enter'))).toBe(true);
    expect(order).toEqual(['exit', 'cancel']); // 先收副屏再回调
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('↓ + enter = 确认：onConfirm 恰一次、零 onCancel；↑ 回取消行', () => {
    const a = makeConfirm();
    a.panel.handleEvent(k('down'));
    a.panel.handleEvent(k('enter'));
    expect(a.onConfirm).toHaveBeenCalledTimes(1);
    expect(a.onCancel).not.toHaveBeenCalled();
    const b = makeConfirm();
    b.panel.handleEvent(k('down'));
    b.panel.handleEvent(k('up')); // 回取消行
    b.panel.handleEvent(k('enter'));
    expect(b.onConfirm).not.toHaveBeenCalled();
    expect(b.onCancel).toHaveBeenCalledTimes(1);
  });

  it('esc / q / ctrl+c = 取消路（保守值——留原档）；ctrl+c 不走打断柄；ctrl+d = 先收屏再转退柄', () => {
    const esc = makeConfirm();
    esc.panel.handleEvent(k('escape'));
    expect(esc.onCancel).toHaveBeenCalledTimes(1);
    expect(esc.onConfirm).not.toHaveBeenCalled();
    const q = makeConfirm();
    q.panel.handleEvent(k('q'));
    expect(q.onCancel).toHaveBeenCalledTimes(1);
    const cc = makeConfirm();
    cc.panel.handleEvent(k('c', { ctrl: true }));
    expect(cc.onCancel).toHaveBeenCalledTimes(1); // R26 选择器族——ctrl+c 保守收层
    const cd = makeConfirm();
    cd.panel.handleEvent(k('d', { ctrl: true }));
    expect(cd.onExit).toHaveBeenCalledTimes(1);
    expect(cd.onQuit).toHaveBeenCalledTimes(1);
    expect(cd.onConfirm).not.toHaveBeenCalled(); // 退进程路不切档
  });

  it('环绕移动：两项间 ↑↓ 循环（stepCursorWrap 单步环绕律——picker 族同律）', () => {
    const { panel, onConfirm } = makeConfirm();
    panel.handleEvent(k('up')); // 取消 → 环绕到肯定项
    panel.handleEvent(k('enter'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('闭锁单次：结算后后续键零二次回调；未消费键终局吞', () => {
    const { panel, onConfirm, onCancel, onExit } = makeConfirm();
    panel.handleEvent(k('down'));
    panel.handleEvent(k('enter'));
    panel.handleEvent(k('enter'));
    panel.handleEvent(k('escape'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    expect(onExit).toHaveBeenCalledTimes(1);
    const fresh = makeConfirm();
    expect(fresh.panel.handleEvent(k('z'))).toBe(true);
  });
});
