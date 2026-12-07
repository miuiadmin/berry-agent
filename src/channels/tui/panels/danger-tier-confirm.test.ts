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
import { CellGrid, colorRgb, stringWidth, wrapText } from '../../engine/index.js';
import { DARK_PALETTE, DEFAULT_THEME, overlayBoard, resolveTheme } from '../theme/index.js';
// 模式对配对目标单源常量（面板取形入参的 pairPolicy——期望随常量走；测试文件跨模块 import 豁免律）
import { MODE_PAIR_APPROVAL_POLICY } from '../../../conversation/index.js';
import {
  DangerTierConfirm,
  DANGER_CONFIRM_ACCEPT,
  DANGER_CONFIRM_ACCEPT_HINT,
  DANGER_CONFIRM_CANCEL,
  DANGER_CONFIRM_CANCEL_HINT,
  DANGER_CONFIRM_CONSEQUENCE,
  DANGER_CONFIRM_NO_MORE_ASKS,
  DANGER_CONFIRM_STILL_ASKED,
  DANGER_CONFIRM_STILL_ASKED_BY_EXPLICIT,
  DANGER_CONFIRM_STILL_DENIED,
  DANGER_CONFIRM_STATEMENT_YIELD_RANKS,
  dangerConfirmThirdLineOf,
  DANGER_CONFIRM_TITLE,
  DANGER_CONFIRM_WARNING,
  dangerConfirmAcceptHintOf,
  dangerConfirmCopyOf,
  dangerConfirmPolicyChangeLine,
  dangerConfirmPolicyExplicitLine,
  dangerConfirmPolicyKeepLine,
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

/** 取形入参夹具：有变化形（现值 ask ≠ 配对目标）——各测试按需覆写 */
const POLICY_CHANGE = { currentPolicy: 'ask', pairPolicy: MODE_PAIR_APPROVAL_POLICY } as const;

function makeConfirm(policy: { currentPolicy: string; pairPolicy: string; explicitPolicy?: string } = POLICY_CHANGE) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const onExit = vi.fn();
  const onQuit = vi.fn();
  const panel = new DangerTierConfirm({
    onConfirm,
    onCancel,
    policy,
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
      policy: POLICY_CHANGE,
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
      policy: POLICY_CHANGE,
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

/* ---------------- 陈述段四行三形（2026-12-07 YOLO 模式对 Stage 2b-②——07 L322 本日批注 ① + 主控补充注〔承 S2〕①② / 〔承 S01 收尾〕②） ---------------- */

describe('DangerTierConfirm 陈述段四行三形（取形纯函数 + 渲染同源）', () => {
  const PAIR = MODE_PAIR_APPROVAL_POLICY;
  /** 足宽——四行各不折行、肯定项说明整行可锚 */
  const WIDE = 160;

  /** 整帧各行（trimEnd） */
  function frameRows(panel: DangerTierConfirm, width: number): string[] {
    const grid = new CellGrid(width, panel.measure(width));
    panel.render(grid, { row: 0, col: 0, width, height: grid.rows });
    return Array.from({ length: grid.rows }, (_, row) => readRow(grid, row, width));
  }

  // 2026-12-07 全自动审批策略值批翻档（07 §9 L322 五注——配对目标 auto-approve、次行两形、三行、第三形三行四句、让位序）：
  // 期望按面板常量 / 模板拼——配对目标若再改策略值，本组期望随常量走
  it('【修前红】有变化形（不携显式策略且现值 ≠ 配对目标）：四行定句（次行「所有动作都不再询问，包括已知危险命令」+ 三行「此后不再弹出任何审批询问。」）+ 肯定项说明', () => {
    const copy = dangerConfirmCopyOf({ currentPolicy: 'ask', pairPolicy: PAIR });
    expect(copy.form).toBe('change');
    expect(copy.statementLines).toEqual([
      DANGER_CONFIRM_CONSEQUENCE,
      dangerConfirmPolicyChangeLine('ask', PAIR),
      DANGER_CONFIRM_NO_MORE_ASKS,
      DANGER_CONFIRM_STILL_DENIED,
    ]);
    // 定句字面锁（07 §9 L322 主控补充注〔承主人二次澄清〕① 逐字定稿）
    expect(DANGER_CONFIRM_CONSEQUENCE).toBe('无沙箱模式下任何命令直跑宿主——可读写本机任意文件、访问网络。');
    expect(dangerConfirmPolicyChangeLine('ask', PAIR)).toBe(
      `审批策略同时由 ask 切到 ${PAIR}：命令执行、文件读写与插件管理等所有动作都不再询问，包括已知危险命令。`,
    );
    expect(DANGER_CONFIRM_NO_MORE_ASKS).toBe('此后不再弹出任何审批询问。');
    expect(DANGER_CONFIRM_STILL_DENIED).toBe(
      '仍直接拒绝：升权申请（无沙箱已是最高档）、git push、直接改写 .git 与数据目录、策略表中的拒绝条目。',
    );
    expect(copy.acceptHint).toBe(`${DANGER_CONFIRM_ACCEPT_HINT}；审批策略切到 ${PAIR}`);
    expect(copy.acceptHint).toBe(dangerConfirmAcceptHintOf('change', PAIR, undefined));
  });

  it('【修前红】无变化形（不携显式策略且现值 = 配对目标）：次行「审批策略保持 auto-approve：……所有动作都不再询问……」、三行同、肯定项说明「审批策略保持 X」', () => {
    const copy = dangerConfirmCopyOf({ currentPolicy: PAIR, pairPolicy: PAIR });
    expect(copy.form).toBe('keep');
    expect(copy.statementLines[1]).toBe(dangerConfirmPolicyKeepLine(PAIR));
    expect(copy.statementLines[1]).toBe(
      `审批策略保持 ${PAIR}：命令执行、文件读写与插件管理等所有动作都不再询问，包括已知危险命令。`,
    );
    expect(copy.statementLines[2]).toBe(DANGER_CONFIRM_NO_MORE_ASKS);
    expect(copy.acceptHint).toBe(`${DANGER_CONFIRM_ACCEPT_HINT}；审批策略保持 ${PAIR}`);
    expect(copy.statementLines[1]).not.toContain('切到');
  });

  it('【修前红】第三形（显式策略在场——不论显式值与现值是否相等）：次行不动；三行随指定策略词四句（07 §9 L322 主控补充注〔承乙路 B3〕①）；肯定项说明「审批策略为 X」', () => {
    for (const [currentPolicy, explicitPolicy] of [
      ['ask', 'ask'],
      [PAIR, 'ask'],
      ['ask', 'never'],
      ['ask', 'on-request'],
      [PAIR, 'on-request'],
      [PAIR, PAIR],
    ] as const) {
      const copy = dangerConfirmCopyOf({ currentPolicy, pairPolicy: PAIR, explicitPolicy });
      expect(copy.form).toBe('explicit');
      expect(copy.statementLines[1]).toBe(dangerConfirmPolicyExplicitLine(explicitPolicy));
      expect(copy.statementLines[1]).toBe(`审批策略按本命令指定为 ${explicitPolicy}，不随无沙箱模式切换。`);
      expect(copy.acceptHint).toBe(`${DANGER_CONFIRM_ACCEPT_HINT}；审批策略为 ${explicitPolicy}`);
      expect(`${copy.statementLines.join()}\n${copy.acceptHint}`).not.toContain(`切到 ${PAIR}`);
    }
    // 三行四句逐字（B3 定句）
    expect(DANGER_CONFIRM_STILL_ASKED_BY_EXPLICIT.ask).toBe(
      '仍会询问：文件写入与命令执行每次询问，插件管理等不在沙箱内的工具同样询问。',
    );
    expect(DANGER_CONFIRM_STILL_ASKED_BY_EXPLICIT['on-request']).toBe(
      '仍会询问：已知危险命令、插件管理与会话控制等不在沙箱内的工具。',
    );
    expect(DANGER_CONFIRM_STILL_ASKED_BY_EXPLICIT.never).toBe('需要审批的动作一律直接拒绝。');
    expect(
      dangerConfirmCopyOf({ currentPolicy: 'ask', pairPolicy: PAIR, explicitPolicy: PAIR }).statementLines[2],
    ).toBe(DANGER_CONFIRM_NO_MORE_ASKS);
    expect(
      dangerConfirmCopyOf({ currentPolicy: 'ask', pairPolicy: PAIR, explicitPolicy: 'never' }).statementLines[2],
    ).toBe('需要审批的动作一律直接拒绝。');
  });

  it('三行取值纯函数（按形）：auto-approve 两形恒 NO_MORE_ASKS；第三形随指定策略词——ask / on-request（= STILL_ASKED 定句）/ never / auto-approve 四句；未登记词回落 on-request 句', () => {
    expect(dangerConfirmThirdLineOf('change', undefined)).toBe(DANGER_CONFIRM_NO_MORE_ASKS);
    expect(dangerConfirmThirdLineOf('keep', undefined)).toBe(DANGER_CONFIRM_NO_MORE_ASKS);
    expect(dangerConfirmThirdLineOf('explicit', 'auto-approve')).toBe(DANGER_CONFIRM_NO_MORE_ASKS);
    expect(dangerConfirmThirdLineOf('explicit', 'ask')).toBe(DANGER_CONFIRM_STILL_ASKED_BY_EXPLICIT.ask);
    expect(dangerConfirmThirdLineOf('explicit', 'on-request')).toBe(DANGER_CONFIRM_STILL_ASKED);
    expect(dangerConfirmThirdLineOf('explicit', 'never')).toBe(DANGER_CONFIRM_STILL_ASKED_BY_EXPLICIT.never);
    expect(dangerConfirmThirdLineOf('explicit', 'no-such')).toBe(DANGER_CONFIRM_STILL_ASKED); // 防御回落（解析面已拦——不可达）
  });

  it('措辞律（07 §9 L322 主控补充注〔承主人二次澄清〕② 翻档）：「禁写不经审批 / 不再询问一切义」只辖第三形的 ask / on-request / never 句；auto-approve 形如实写「不再弹出任何审批询问」；恒四行；红字警示段字面不动', () => {
    const explicitCopies = (['ask', 'on-request', 'never'] as const).map((explicitPolicy) =>
      dangerConfirmCopyOf({ currentPolicy: 'ask', pairPolicy: PAIR, explicitPolicy }),
    );
    for (const copy of explicitCopies) {
      const text = [...copy.statementLines, copy.acceptHint].join('\n');
      expect(text).not.toContain('不经审批');
      expect(text).not.toContain('不再询问一切');
      expect(text).not.toContain('此后不再弹出任何审批询问');
    }
    for (const copy of [
      dangerConfirmCopyOf({ currentPolicy: 'ask', pairPolicy: PAIR }),
      dangerConfirmCopyOf({ currentPolicy: PAIR, pairPolicy: PAIR }),
      ...explicitCopies,
    ]) {
      expect(copy.statementLines).toHaveLength(4); // 恒四行
      expect(copy.statementLines[0]).toBe(DANGER_CONFIRM_CONSEQUENCE); // 首行同 Stage 0 定句
      expect(copy.statementLines[3]).toBe(DANGER_CONFIRM_STILL_DENIED); // 四行不动
      expect([...copy.statementLines, copy.acceptHint].join('\n')).not.toContain('不经审批'); // Stage 0 删句防回潮
    }
    expect(DANGER_CONFIRM_WARNING).toBe('启用无沙箱会显著增加数据丢失、泄露与意外行为的风险，请谨慎操作。');
  });

  it('【修前红】渲染同源：足宽帧四行依序落位（陈述不着色）、其后空行 → 红字警示 → 空行；肯定项说明带策略半边', () => {
    const { panel } = makeConfirm();
    const rows = frameRows(panel, WIDE);
    expect(rows[0]).toContain(DANGER_CONFIRM_TITLE);
    expect(rows[1]).toBe(`  ${DANGER_CONFIRM_CONSEQUENCE}`);
    expect(rows[2]).toBe(`  ${dangerConfirmPolicyChangeLine('ask', PAIR)}`);
    expect(rows[3]).toBe(`  ${DANGER_CONFIRM_NO_MORE_ASKS}`);
    expect(rows[4]).toBe(`  ${DANGER_CONFIRM_STILL_DENIED}`);
    expect(rows[5]).toBe(''); // 设计间隙
    expect(rows[6]).toBe(`  ${DANGER_CONFIRM_WARNING}`);
    expect(rows[7]).toBe(''); // 设计间隙
    expect(rows[8]).toContain(DANGER_CONFIRM_CANCEL);
    expect(rows[9]).toContain(DANGER_CONFIRM_ACCEPT);
    expect(rows[9]).toContain(`审批策略切到 ${PAIR}`); // 肯定项说明的策略半边
    expect(rows[10]).toContain('enter 选定');
    const grid = new CellGrid(WIDE, panel.measure(WIDE));
    panel.render(grid, { row: 0, col: 0, width: WIDE, height: grid.rows });
    for (const row of [1, 2, 3, 4]) {
      expect(grid.getCell(row, 2)?.style?.fg).not.toBe(DEFAULT_THEME.error); // 陈述段不着红
    }
    expect(grid.getCell(6, 2)?.style?.fg).toBe(DEFAULT_THEME.error); // 警示段红
  });

  it('第三形与无变化形渲染：次行 / 三行 / 肯定项说明随形（显式 ask → 「每次询问」句 + 「审批策略为 ask」；显式 never → 「一律直接拒绝」；现值 = 配对目标 → 「保持」）', () => {
    const explicitAsk = frameRows(
      makeConfirm({ currentPolicy: PAIR, pairPolicy: PAIR, explicitPolicy: 'ask' }).panel,
      WIDE,
    );
    expect(explicitAsk[2]).toBe(`  ${dangerConfirmPolicyExplicitLine('ask')}`);
    expect(explicitAsk[3]).toBe(`  ${DANGER_CONFIRM_STILL_ASKED_BY_EXPLICIT.ask}`);
    expect(explicitAsk[9]).toContain('审批策略为 ask');
    expect(explicitAsk[9]).not.toContain(`切到 ${PAIR}`);
    const explicitNever = frameRows(
      makeConfirm({ currentPolicy: 'ask', pairPolicy: PAIR, explicitPolicy: 'never' }).panel,
      WIDE,
    );
    expect(explicitNever[3]).toBe(`  ${DANGER_CONFIRM_STILL_ASKED_BY_EXPLICIT.never}`);
    const keep = frameRows(makeConfirm({ currentPolicy: PAIR, pairPolicy: PAIR }).panel, WIDE);
    expect(keep[2]).toBe(`  ${dangerConfirmPolicyKeepLine(PAIR)}`);
    expect(keep[3]).toBe(`  ${DANGER_CONFIRM_NO_MORE_ASKS}`);
    expect(keep[9]).toContain(`审批策略保持 ${PAIR}`);
  });

  it('【修前红】矮窗让位序（07 §9 L322 主控补充注〔承主人二次澄清〕②：三行先让 → 四行 → 次行；首行与红字沿既有律）：秩表 = [1, 2, 4, 3]；「三行在场 ⇒ 四行在场」恒成立；最小形只余首行与次行', () => {
    expect(DANGER_CONFIRM_STATEMENT_YIELD_RANKS).toEqual([1, 2, 4, 3]);
    const width = 24; // 内容宽 20——四行各折多行
    const { panel } = makeConfirm();
    const cols = width - 4;
    const copy = dangerConfirmCopyOf({ currentPolicy: 'ask', pairPolicy: PAIR });
    const wrapped = copy.statementLines.map((line) => wrapText(line, cols));
    const statementRows = wrapped.reduce((sum, rows) => sum + rows.length, 0);
    const warningRows = wrapText(DANGER_CONFIRM_WARNING, cols).length;
    expect(statementRows).toBeGreaterThan(4); // 窄窗下陈述段确为多行（让位有对象）
    for (const rows of wrapped) expect(rows.length).toBeGreaterThanOrEqual(1);
    // 全高：量高 = 头 + 陈述 + 空 + 警示 + 空 + 两选项 + 页脚
    expect(panel.measure(width)).toBe(1 + statementRows + 1 + warningRows + 1 + 2 + 1);
    const heightFor = (statementKept: number, blanks: number): number =>
      1 + statementKept + blanks + warningRows + 2 + 1;
    const warningFirst = wrapText(DANGER_CONFIRM_WARNING, cols)[0]!;
    /** 陈述段预算恰 N 行时陈述区各行的文本 */
    const statementAreaAt = (kept: number): string[] => {
      const grid = new CellGrid(width, heightFor(kept, 0));
      panel.render(grid, { row: 0, col: 0, width, height: grid.rows });
      return Array.from({ length: kept }, (_, i) => readRow(grid, 1 + i, width));
    };
    const lineRows = (line: number): string[] => wrapped[line]!.map((text) => `  ${text}`);
    // 预算 1 行：首行首折行（首行最后让）
    expect(statementAreaAt(1)).toEqual(lineRows(0).slice(0, 1));
    // 预算 = 首行行数 + 次行行数 − 1：首行整段 + 次行让掉尾折行——三行 / 四行整段已先让（三行先于四行）
    const firstTwo = wrapped[0]!.length + wrapped[1]!.length;
    expect(statementAreaAt(firstTwo - 1)).toEqual([...lineRows(0), ...lineRows(1).slice(0, -1)]);
    // 预算 = 首行 + 次行 + 四行 − 1：三行整段先让、四行在次行之后让尾折行——「三行在场 ⇒ 四行在场」的逆否（三行缺席时四行可在场）
    const withDenied = firstTwo + wrapped[3]!.length;
    expect(statementAreaAt(withDenied - 1)).toEqual([...lineRows(0), ...lineRows(1), ...lineRows(3).slice(0, -1)]);
    // 三行在场 ⇒ 四行在场：预算 = 首行 + 次行 + 四行（三行整段让出）之后再 +1（三行首折行回来）——四行整段已在
    expect(statementAreaAt(withDenied + 1)).toEqual([
      ...lineRows(0),
      ...lineRows(1),
      `  ${wrapped[2]![0]}`,
      ...lineRows(3),
    ]);
    // 预算恰 1 行后紧接红字首行（零空行预算）
    const keepOne = new CellGrid(width, heightFor(1, 0));
    panel.render(keepOne, { row: 0, col: 0, width, height: keepOne.rows });
    expect(readRow(keepOne, 2, width)).toBe(`  ${warningFirst}`);
    expect(keepOne.getCell(2, 2)?.style?.fg).toBe(DEFAULT_THEME.error);
    // 极矮（陈述整段让位）：红字首行仍在——警示段先于陈述段取预算
    const bare = new CellGrid(width, heightFor(0, 0));
    panel.render(bare, { row: 0, col: 0, width, height: bare.rows });
    expect(readRow(bare, 1, width)).toBe(`  ${warningFirst}`);
    // 全高前再让一行 = 总行数 − 1：让掉的是三行的尾折行（三行秩最大、同行内尾行先让）
    const thirdLast = wrapped[2]!.at(-1)!;
    const fullRows = frameRows(panel, width);
    const renderedArea = statementAreaAt(statementRows - 1);
    const expectedArea = fullRows.slice(1, 1 + statementRows).filter((text) => text !== `  ${thirdLast}`);
    expect(renderedArea).toEqual(expectedArea);
    // 最小形（07 §9 L322 主控补充注〔承乙路 S1〕②）：首行 + 次行两行已载风险事实与策略变化——两行在场时首行整段 + 次行首折行
    expect(statementAreaAt(firstTwo)).toEqual([...lineRows(0), ...lineRows(1)]);
  });

  it('外部收屏钩（OverlayContent.onClosed——F-B2）：未结算时触发一次且闭锁残键；内部确认/取消收屏不重调；ctrl+d 亦结算一次', () => {
    let closed = 0;
    let confirmed = 0;
    let cancelled = 0;
    // 1. 外部收屏（不经键面）：触发 onClosed 恰一次，二次调用幂等，此后按键零确认/零取消
    const ext = new DangerTierConfirm({
      onConfirm: () => {
        confirmed += 1;
      },
      onCancel: () => {
        cancelled += 1;
      },
      onClosed: () => {
        closed += 1;
      },
      policy: { currentPolicy: 'ask', pairPolicy: PAIR },
      sessionId: 's-ext',
      onExit: () => {},
    });
    ext.onClosed();
    ext.onClosed();
    ext.handleEvent({ kind: 'key', key: 'down', ctrl: false, alt: false, shift: false, meta: false, phase: 'press' });
    ext.handleEvent({ kind: 'key', key: 'enter', ctrl: false, alt: false, shift: false, meta: false, phase: 'press' });
    expect({ closed, confirmed, cancelled }).toEqual({ closed: 1, confirmed: 0, cancelled: 0 });

    // 2. 内部确认收口（onExit 同步触发 onClosed）：不重调 options.onClosed，只走 onConfirm
    closed = 0;
    confirmed = 0;
    let confirmPanel!: DangerTierConfirm;
    confirmPanel = new DangerTierConfirm({
      onConfirm: () => {
        confirmed += 1;
      },
      onCancel: () => {
        cancelled += 1;
      },
      onClosed: () => {
        closed += 1;
      },
      policy: { currentPolicy: 'ask', pairPolicy: PAIR },
      sessionId: 's-confirm',
      onExit: () => {
        // 模拟 AltScreenHost.close / ViewStack.closeEntry 在收屏时同步回调 content.onClosed()
        confirmPanel.onClosed();
      },
    });
    confirmPanel.handleEvent({
      kind: 'key',
      key: 'down',
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
      phase: 'press',
    });
    confirmPanel.handleEvent({
      kind: 'key',
      key: 'enter',
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
      phase: 'press',
    });
    expect({ closed, confirmed, cancelled }).toEqual({ closed: 0, confirmed: 1, cancelled: 0 });

    // 3. ctrl+d 退场：先收屏再结算一次 + 转 onQuit
    closed = 0;
    let quit = 0;
    let quitPanel!: DangerTierConfirm;
    quitPanel = new DangerTierConfirm({
      onConfirm: () => {},
      onCancel: () => {},
      onClosed: () => {
        closed += 1;
      },
      onQuit: () => {
        quit += 1;
      },
      policy: { currentPolicy: 'ask', pairPolicy: PAIR },
      sessionId: 's-quit',
      onExit: () => {
        quitPanel.onClosed();
      },
    });
    quitPanel.handleEvent({
      kind: 'key',
      key: 'd',
      ctrl: true,
      alt: false,
      shift: false,
      meta: false,
      phase: 'press',
    });
    expect({ closed, quit }).toEqual({ closed: 1, quit: 1 });
  });
});
