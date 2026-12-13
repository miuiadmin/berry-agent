/**
 * 一次性问答面板两件呈现宽度预算回归锁（2026-09-20 TUI 视觉品质战役·组 2）。
 *
 * 修前坏形（finding C 实测定谳）：区域 = 全终端宽（renderFixed 锚 {col:0,
 * width:columns}），而面板渲染无预算律——
 * - 极长 hint 按原宽右对齐起列为负：首段被 CellGrid 越界吸收、余段从行首
 *   覆写整行（setCell 摘痕整字摘除——无乱码但 label 被销毁）。生产链：fs
 *   写审批 suggestedEntry = canonical 绝对路径折进「总是批准」行 hint——
 *   80 列终端 93 列 hint 时前缀与「总是批准」全灭只剩 dim 路径尾段；
 * - title / message 超宽裸裁到缓冲界（writeText 越界列静默吸收）——被批
 *   对象身份段静默丢失、无 … 省略形。
 *
 * 修后形（market-picker renderRow 预算律同款）：hint 先按
 * rightBudget = width - 1 - leftReserve（leftReserve = min(label 宽, 半窗)）
 * 截成 … 省略形再右对齐；label 以右段实占余宽为帽 … 收口；title/message
 * 超宽 truncateToWidth + …。
 *
 * 2026-10-10 Codex 样式复刻批 R-6：选中形翻档（整行 accent bold——› 光标
 * 前缀符与 inverse 反色退役）+ menu surface 底色块（userMessageBg 在场铺底
 * + inset 上1/下1/左2/右2；缺席诚实回退——16 档缺省主题天然缺席腿）。
 *
 * B7 迁建（2026-12-03 TUI 对标 Codex 批——07 篇 L211 R165 / R168 批注）：SelectPanel 建在
 * `ListSelectionView` 之上——既有行形断言随两条规范项翻转并在各用例注明规范句：
 * ① R165「描述列经 `fitDescColumn`（max 名称宽 + 2、帽 70%）——`fitRowSegments` 右对齐制在
 *   选择器位退役」：hint 自右对齐改为描述列左起；
 * ② R168「`SelectPanel` 增底行 `enter 选定 · esc 返回` 量高 +1」与「可见行帽 `maxVisibleRows = 8`
 *   （外硬帽与内 8 行软帽取小）、条目超视口时上下指示位各 1 行恒预留（仅画隐藏侧）」。
 * 键面 / 保守值 / 单次语义 / ctrl+d / ctrl+c / 选中形三档降级链零变化（原用例保持）。
 *
 * B7 首轮冷读清偿（2026-12-03——主控裁定「规范胜出于 inline 零回归」）：SelectPanel 行形三项
 * 改取 `ListSelectionView` 组件缺省，既有断言按规范句翻：
 * ③ R165 裁决④「`SelectPanel` 行形改编号沟槽」——行前缀 `{›|空格} {n}. `、数字键 `1`–`9` 直达
 *   （`› 批准` 族 → `› 1. 批准` 族；第 10 行起等宽空槽）；
 * ④ R168「`headerGap` 缺省 1（向导 inline 横幅取 0）」——SelectPanel 非该例外：标题与首条目间
 *   空 1 行、量高 +1（锁 0 间隙形的夹具行位 / 量高随之翻；窗口化帧头间隙按让位序让出）；
 * ⑤ R165「`SelectionRowDisplay` 缺省 `Wrapped`」——超宽 hint / label 折行（`…` 截断形断言翻
 *   折行形；被测不变量「label 完整不被覆写 / 窄宽行仍整行填充 / hint 不放行原宽」不变）。
 */
import { describe, expect, it, vi } from 'vitest';
import { CellGrid, stringWidth, truncateToWidth } from '../../engine/index.js';
import { OverlayStack } from './overlay.js';
import { ApprovalPanel, ConfirmPanel, SELECT_CANCELLED, SelectPanel, type ViewportCapAware } from './select-confirm.js';
import { viewFixedSlotOf } from '../surface/types.js';
import { ViewStack } from '../surface/view-stack.js';
import { DARK_PALETTE, resolveTheme } from '../theme/index.js';
import { Keymap } from '../keys/registry.js';
import { displayLabelChord } from '../keys/hint.js';
import { buildApprovalOptions } from '../blocks/approval-rule.js';

/** 读回一行（未写格按空格、宽字素续格空串——trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) {
    const cell = grid.getCell(row, col);
    out += cell ? cell.grapheme : ' ';
  }
  return out.trimEnd();
}

/** 按量高落位渲染（量高一次 → 区域 = 量高结果形），返回各行纯文本 */
function renderAll(panel: SelectPanel, width: number): { grid: CellGrid; lines: string[] } {
  const height = panel.measure(width);
  const grid = new CellGrid(width, Math.max(1, height));
  panel.render(grid, { row: 0, col: 0, width, height });
  return { grid, lines: Array.from({ length: height }, (_, row) => readRow(grid, row, width)) };
}

/** 键事件便捷构造 */
function key(k: string): {
  kind: 'key';
  key: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  phase: 'press' | 'release';
} {
  return { kind: 'key', key: k, ctrl: false, alt: false, shift: false, meta: false, phase: 'press' };
}

describe('SelectPanel 呈现宽度预算（组 2 修前红）', () => {
  it('极长 hint：自描述列起折行、label 完整不被覆写（R165——fitRowSegments 右对齐制退役 + 缺省 Wrapped；修前 hint 从行首覆写整行、label 劈半红）', () => {
    // 生产形：fs 写审批「总是批准」行 hint = `write <canonical 绝对路径>`（本仓
    // 自身路径常态 90+ 列 > 80 列终端宽）
    const longHint = `write ${'/very/long/path'.repeat(6)}`; // 102 列——远超 80 列区域宽
    const panel = new SelectPanel({
      title: '⚙ write：写文件',
      options: [
        { value: 'approve', label: '批准' },
        { value: 'reject', label: '拒绝' },
        { value: 'always', label: '总是批准', hint: longHint },
        { value: 'cancel', label: '取消' },
      ],
    });
    // 量高 = 标题 1 + 头间隙 1（R168）+ 行 5（「总是批准」hint 折 2 行——R165 缺省 Wrapped）+ 底行 1
    expect(panel.measure(80)).toBe(8);
    const grid = new CellGrid(80, 8);
    panel.render(grid, { row: 0, col: 0, width: 80, height: 8 });
    expect(readRow(grid, 1, 80)).toBe(''); // 头间隙 1（R168 缺省——SelectPanel 非向导横幅例外）
    expect(readRow(grid, 2, 80)).toBe('› 1. 批准'); // 编号沟槽（R165 ④）
    const row4 = readRow(grid, 4, 80); // 「总是批准」行
    // label 完整在场（修前：hint 起列 -22，余 80 列从行首覆写——前缀与 label 全灭）
    expect(row4.startsWith('  3. 总是批准')).toBe(true);
    // R165 描述列 = max 名称宽（`  3. 总是批准` 13）+ 2 = 15——hint 自 col 15 起（显示宽计——CJK 双宽）
    expect(stringWidth(row4.slice(0, row4.indexOf('write')))).toBe(15);
    // 缺省 Wrapped（B7 冷读清偿——修前 single-line … 截断）：续行对齐描述列、超宽 hint 全文在场
    const row5 = readRow(grid, 5, 80);
    expect(stringWidth(row5.trimStart())).toBeGreaterThan(0);
    expect(stringWidth(row5) - stringWidth(row5.trimStart())).toBe(15); // 续行缩进 = 描述列 15
    expect(`${row4.slice(row4.indexOf('write'))}${row5.trimStart()}`).toBe(longHint); // 折行不丢字（断点在词内 `/` 后——无空白弹丢）
    expect(readRow(grid, 6, 80)).toBe('  4. 取消');
    expect(readRow(grid, 7, 80)).toBe('enter 选定 · esc 返回');
  });

  it('label 极长以名称列封顶 … 收口（元数据列 − 2 − 前缀宽；修前裸裁到缓冲界红）', () => {
    const panel = new SelectPanel({ options: [{ value: 'x', label: 'a'.repeat(70), hint: 'h' }] });
    const grid = new CellGrid(30, 1);
    panel.render(grid, { row: 0, col: 0, width: 30, height: 1 });
    // item 0 恒选中 → 前缀 `› 1. `（编号沟槽 5 列——R165 ④；修前 `› ` 2 列）；
    // R165 描述列：max 名称宽 75 + 2 → 帽 70% × 30 = 21 → 名称按 21 − 2 − 5 = 14 封顶
    // （'a'×13 + '…'）、间隔 2 列、hint 'h' 自 col 21
    expect(readRow(grid, 0, 30)).toBe(`› 1. ${'a'.repeat(13)}…  h`);
  });

  it('title 超宽 … 按宽折行（R145 ② 翻档：旧单行 ellipsize 截断退役——写目标身份段不再静默丢失）', () => {
    const title = `⚙ write：${'很长的写目标说明'.repeat(8)}`; // 9 + 128 = 137 列——远超 40 列
    const panel = new SelectPanel({ title, options: [{ value: 'a', label: '甲' }] });
    const grid = new CellGrid(40, panel.measure(40));
    panel.render(grid, { row: 0, col: 0, width: 40, height: panel.measure(40) });
    // 旧断言 `readRow(0) === truncateToWidth(title, 39) + …` → 新断言：折行不截断、全文按行拼回
    const first = readRow(grid, 0, 40);
    expect(first).not.toContain('…');
    // 40 列按字素宽折行：首行宽 ≤ 40（前段 `⚙ write：` 9 列 + 15 个宽字素 = 39 列），全量拼回完整 title
    expect(stringWidth(first)).toBeLessThanOrEqual(40);
    expect(stringWidth(first)).toBeGreaterThanOrEqual(38);
    const totalRows = panel.measure(40) - 3; // 扣头间隙 1 + 选项 1 + 底行 1
    expect(totalRows).toBeGreaterThanOrEqual(4);
    let joined = '';
    for (let r = 0; r < totalRows; r++) joined += readRow(grid, r, 40);
    expect(joined).toBe(title);
  });

  it('短内容适装零扰动（预算律不改变既有适装形——回归面）', () => {
    const panel = new SelectPanel({
      title: '标题',
      options: [
        { value: 'a', label: '选项甲', hint: 'hint-a' },
        { value: 'b', label: '选项乙' },
      ],
    });
    expect(panel.measure(24)).toBe(5); // 标题 1 + 头间隙 1 + 行 2 + 底行 1（R168 headerGap 缺省 1）
    const grid = new CellGrid(24, 5);
    panel.render(grid, { row: 0, col: 0, width: 24, height: 5 });
    expect(readRow(grid, 0, 24)).toBe('标题');
    expect(readRow(grid, 1, 24)).toBe(''); // 头间隙（R168）
    // R29/spec-12：选中行 › 沟槽；R165 ④：编号沟槽；R165：描述列 = `› 1. 选项甲` 10 + 2 = 12（hint 左起、不再右对齐）
    expect(readRow(grid, 2, 24)).toBe('› 1. 选项甲  hint-a');
    expect(readRow(grid, 3, 24)).toBe('  2. 选项乙');
    expect(readRow(grid, 4, 24)).toBe('enter 选定 · esc 返回'); // R168 底行提示（21 列全段在场）
  });

  it('极窄窗（宽 2）hint 不放行原宽（单源收紧位——私拷贝放行原宽右对齐起列为负、尾段从行首覆写行内容红）；缺省 Wrapped 下超宽行逐字折行', () => {
    const panel = new SelectPanel({ options: [{ value: 'a', label: 'approve', hint: 'hint-x' }] });
    // 宽 2：描述列帽 70% → 1；名称按余宽封顶成 `…`、hint 折到续行——量高随折行增长
    // （修前 single-line：'›…' 一行——B7 冷读清偿取 R165 缺省 Wrapped，断言随翻）
    expect(panel.measure(2)).toBeGreaterThan(2);
    const grid = new CellGrid(2, 1);
    panel.render(grid, { row: 0, col: 0, width: 2, height: 1 });
    // 首行只剩沟槽符（`› 1` 整词放不下宽 2 → 词前断）；hint 不从行首覆写、不越 2 列
    expect(readRow(grid, 0, 2)).toBe('›');
    const full = new CellGrid(2, panel.measure(2));
    panel.render(full, { row: 0, col: 0, width: 2, height: full.rows });
    for (let r = 0; r < full.rows; r++) expect(readRow(full, r, 2).length).toBeLessThanOrEqual(2);
  });

  it('键面与预算律互不扰动（截断呈现不影响应答值）', () => {
    const panel = new SelectPanel({ options: [{ value: 'ok', label: '甲', hint: 'h'.repeat(200) }] });
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(key('enter'));
    expect(got).toEqual(['ok']);
  });
});

/* ---------------- B7 冷读清偿：SelectPanel 行形取组件缺省（R165 ④ 编号 / R168 头间隙 / R165 折行） ---------------- */

describe('SelectPanel 编号沟槽与头间隙（B7 冷读清偿——R165 ④ / R168 headerGap 缺省 1）', () => {
  const opts = (n: number) => Array.from({ length: n }, (_, i) => ({ value: `v${i}`, label: `opt-${i}` }));

  it('编号沟槽：3 个选项、按 `2` 直接选中第二项（key 轨与 kitty text 轨——修前 autoNumberShortcuts 关闭、面板终局吞红）', () => {
    const panel = new SelectPanel({ options: opts(3) });
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(key('2')); // 修前红：数字键被层内终局吞、零应答
    expect(got).toEqual(['v1']);
    expect(panel.completion()).toBe('accepted');
    const panel2 = new SelectPanel({ options: opts(3) });
    const got2: string[] = [];
    panel2.onFinish = (v) => got2.push(v);
    panel2.handleEvent({ kind: 'text', text: '3' });
    expect(got2).toEqual(['v2']);
    // 行形帧：`{›|空格} {n}. `；ApprovalPanel 零逻辑子类同形（R165 ④「SelectPanel 行形改编号沟槽」）
    const approval = new ApprovalPanel({
      options: [
        { value: 'approve', label: '批准' },
        { value: 'reject', label: '拒绝' },
        { value: 'cancel', label: '取消' },
      ],
    });
    const { lines } = renderAll(approval, 40);
    expect(lines.slice(0, 3)).toEqual(['› 1. 批准', '  2. 拒绝', '  3. 取消']);
  });

  it('头间隙 1：标题与首条目间空 1 行、量高 +1（R168「headerGap 缺省 1」——SelectPanel 非向导 inline 横幅例外）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(2) });
    expect(panel.measure(40)).toBe(5); // 标题 1 + 头间隙 1 + 行 2 + 底行 1（修前 4——headerGap 0）
    const { lines } = renderAll(panel, 40);
    expect(lines).toEqual(['T', '', '› 1. opt-0', '  2. opt-1', 'enter 选定 · esc 返回']);
  });

  it('外硬帽下翻页步幅 = 行区实得高（让位序让出的头间隙不占步幅——fx2-B「页幅 = 帽内取景窗行」）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(10) });
    panel.setMaxHeight(7); // 铬件 = 标题 1 + 头间隙 1 + 底行 1；窗口化帧头间隙让出 → 实显窗 3 行
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(key('pagedown')); // 0 → 3（修前红：按「帽 − 铬件 − 2」平扣得步幅 2 → v2）
    panel.handleEvent(key('enter'));
    expect(got).toEqual(['v3']);
    const panel2 = new SelectPanel({ title: 'T', options: opts(10) });
    panel2.setMaxHeight(7);
    panel2.handleEvent(key('end'));
    panel2.handleEvent(key('pageup')); // 9 → 6
    const got2: string[] = [];
    panel2.onFinish = (v) => got2.push(v);
    panel2.handleEvent(key('enter'));
    expect(got2).toEqual(['v6']);
  });

  it('列宽模式取组件缺省 auto-all-rows（R165「ColumnWidthMode 生产预设 AutoAllRows」）：12 选项前 8 短名后 4 长名带 hint，滚动全程描述列不跳', () => {
    const options = Array.from({ length: 12 }, (_, i) => ({
      value: `v${i}`,
      label: i < 8 ? `opt-${i}` : `long-option-name-${i}`,
      hint: 'hint',
    }));
    const panel = new SelectPanel({ title: 'T', options });
    panel.setMaxHeight(20);
    const hintColumn = (): number => {
      const grid = new CellGrid(40, panel.measure(40));
      panel.render(grid, { row: 0, col: 0, width: 40, height: grid.rows });
      const columns = Array.from({ length: grid.rows }, (_, r) => readRow(grid, r, 40))
        .filter((line) => line.includes('hint'))
        .map((line) => line.indexOf('hint'));
      expect(columns.length).toBeGreaterThan(0);
      return Math.min(...columns);
    };
    const columns = [hintColumn()];
    for (let i = 0; i < 8; i++) {
      panel.handleEvent(key('down'));
      columns.push(hintColumn());
    }
    expect(columns.every((column) => column === columns[0])).toBe(true); // 修前红：auto-visible 下 27 → 6 → 27 跳列
    expect(panel.measure(40)).toBe(13); // 标题 1 + 头间隙 1 + 行 8 + 指示位 2 + 底行 1
  });
});

describe('ConfirmPanel 呈现宽度预算（组 2 修前红）', () => {
  it('message 与键提示行超宽 … 截断（修前裸裁到缓冲界红）', () => {
    const message = `删除 ${'记忆条目说明'.repeat(8)}？`; // 远超 30 列
    const panel = new ConfirmPanel({ message, confirmHint: 'y'.repeat(40), cancelHint: 'esc 取消' });
    const grid = new CellGrid(30, 2);
    panel.render(grid, { row: 0, col: 0, width: 30, height: 2 });
    expect(readRow(grid, 0, 30)).toBe(`${truncateToWidth(message, 29)}…`);
    // 键提示行合串 'y'×40 + ' · ' + 'esc 取消'（51 列）→ 'y'×29 + '…'
    expect(readRow(grid, 1, 30)).toBe(`${'y'.repeat(29)}…`);
  });

  it('短内容适装零扰动（回归面）', () => {
    const panel = new ConfirmPanel({ message: '删除这条记忆？' });
    const grid = new CellGrid(30, 2);
    panel.render(grid, { row: 0, col: 0, width: 30, height: 2 });
    expect(readRow(grid, 0, 30)).toBe('删除这条记忆？');
    // B2 缺省翻档：y/n 双轨真可达（36aa326）后缺省提示明示双键——与
    // memory-viewer 确认态措辞对齐（原断言 'enter 确认 · esc 取消' 随真态翻档）
    expect(readRow(grid, 1, 30)).toBe('enter/y 确认 · esc/n 取消');
  });
});

/* ================= ConfirmPanel y/n text 轨（死键修复回归锁） ================= */

describe('ConfirmPanel text 轨 y/n（裸字母双轨应答）', () => {
  /** text 事件便捷构造 */
  function text(t: string): { kind: 'text'; text: string } {
    return { kind: 'text', text: t };
  }

  it('text 轨 y 确认 true（修前 asKey 对 text 事件返回 null 即吞——裸字母死键）', () => {
    const panel = new ConfirmPanel({ message: '确认？' });
    const got: boolean[] = [];
    panel.onFinish = (v) => got.push(v);
    expect(panel.handleEvent(text('y'))).toBe(true); // 面板占焦恒 true
    expect(got).toEqual([true]); // 修前：吞事件零应答（got = []）红
  });

  it('text 轨 n 取消 false', () => {
    const panel = new ConfirmPanel({ message: '确认？' });
    const got: boolean[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(text('n'));
    expect(got).toEqual([false]);
  });

  it('其它字母 text 吞不误触；完成态后续 text 静默（单次语义）', () => {
    const panel = new ConfirmPanel({ message: '确认？' });
    const got: boolean[] = [];
    panel.onFinish = (v) => got.push(v);
    expect(panel.handleEvent(text('q'))).toBe(true);
    expect(got).toEqual([]); // 未消费 text 层内终局（模态独占）
    panel.handleEvent(text('y'));
    panel.handleEvent(text('n')); // 完成态静默——不改值
    expect(got).toEqual([true]);
  });

  it('key 轨零扰动（Enter/y/escape 键事件仍应答——双轨同判）', () => {
    const cases: Array<[string, boolean]> = [
      ['enter', true],
      ['y', true],
      ['escape', false],
    ];
    for (const [k, expected] of cases) {
      const panel = new ConfirmPanel({ message: 'm' });
      const got: boolean[] = [];
      panel.onFinish = (v) => got.push(v);
      panel.handleEvent(key(k));
      expect(got).toEqual([expected]);
    }
  });
});

/* ================= TUI 第四役 fx2-B（SelectPanel 视口帽——滚动窗 + 指示行） ================= */

describe('SelectPanel 视口帽窗口化（fx2-B）', () => {
  const opts = (n: number) => Array.from({ length: n }, (_, i) => ({ value: `v${i}`, label: `opt-${i}` }));

  it('无帽注入恒满高（回归面——未接 renderFixed 的直用形零扰动；R168 底行提示量高 +1、头间隙 +1）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(4) });
    expect(panel.measure(80)).toBe(7); // 标题 1 + 头间隙 1（R168 缺省——B7 冷读清偿随翻）+ 4 选项 + 底行提示 1（R168）
  });

  it('8 行软帽无外帽亦生效（R168 maxVisibleRows = 8）：12 选项 = 标题 1 + 头间隙 1 + 行 8 + 指示位 2 + 底行 1', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(12) });
    expect(panel.measure(80)).toBe(13); // 头间隙 +1（R168 缺省——B7 冷读清偿随翻）
    const grid = new CellGrid(20, 13);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 13 });
    expect(readRow(grid, 2, 20)).toBe(''); // 上指示位恒预留——隐藏侧不画
    expect(readRow(grid, 3, 20)).toBe('› 1. opt-0'); // 编号沟槽（R165 ④）
    expect(readRow(grid, 10, 20)).toBe('  8. opt-7');
    expect(readRow(grid, 11, 20)).toBe('↓ 4 更多');
    expect(readRow(grid, 12, 20)).toBe('enter 选定 …');
  });

  it('底行提示两段着色（R84）：键名 bold、动作词与串接符 secondary；80 列全段在场', () => {
    const panel = new SelectPanel({ options: [{ value: 'a', label: '甲' }] });
    const grid = new CellGrid(80, 2);
    panel.render(grid, { row: 0, col: 0, width: 80, height: 2 });
    expect(readRow(grid, 1, 80)).toBe('enter 选定 · esc 返回');
    for (let c = 0; c < 5; c++) expect(grid.getCell(1, c)?.style?.bold).toBe(true);
    expect(grid.getCell(1, 6)?.style?.bold).toBeUndefined();
    expect(grid.getCell(1, 11)?.grapheme).toBe('·');
    expect(grid.getCell(1, 14)?.style?.bold).toBe(true); // 'esc' 键名段
  });

  it('帽内适装零窗口化（恒满高原样——指示行不出场）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(4) });
    panel.setMaxHeight(7); // 标题 1 + 头间隙 1 + 4 + 底行 1 = 7 ≤ 7 适装（R168 底行 / 头间隙计入帽——头间隙 +1 随翻）
    expect(panel.measure(80)).toBe(7);
    const grid = new CellGrid(20, 7);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 7 });
    expect(readRow(grid, 1, 20)).toBe(''); // 头间隙在场（未窗口化——R168 让位序头间隙后于行让）
    expect(readRow(grid, 2, 20)).toBe('› 1. opt-0'); // 选中行 › 沟槽 + 编号（R165 ④）
    expect(readRow(grid, 5, 20)).toBe('  4. opt-3'); // 全集在场
    expect(readRow(grid, 6, 20)).toBe('enter 选定 …');
  });

  it('超帽窗口化：外硬帽与内软帽取小——窗行 + 上下指示位恒预留（首帧仅画隐藏侧 ↓；R168）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(10) });
    panel.setMaxHeight(7); // 铬件 = 标题 1 + 底行 1（头间隙按让位序让出）→ 行预算 5 − 指示位 2 = 3
    expect(panel.measure(80)).toBe(7);
    const grid = new CellGrid(20, 7);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 7 });
    expect(readRow(grid, 0, 20)).toBe('T');
    expect(readRow(grid, 1, 20)).toBe(''); // 上指示位恒预留——首帧无隐藏侧不画（滚动高度稳定）
    expect(readRow(grid, 2, 20)).toBe('› 1. opt-0'); // 编号沟槽（R165 ④）
    expect(readRow(grid, 4, 20)).toBe('  3. opt-2'); // 窗尾
    expect(readRow(grid, 5, 20)).toBe('↓ 7 更多'); // 窗外 7 项隐藏
    expect(readRow(grid, 6, 20)).toBe('enter 选定 …');
  });

  it('光标居中跟随：移到中部——两侧指示行齐显（窗 = 光标 - 半窗）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(10) });
    panel.setMaxHeight(7);
    for (let k = 0; k < 5; k++) panel.handleEvent(key('down')); // activeIndex 5
    expect(panel.measure(80)).toBe(7); // 量高恒 7（R168 指示位恒预留——滚动高度稳定）
    const grid = new CellGrid(20, 7);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 7 });
    expect(readRow(grid, 1, 20)).toBe('↑ 3 更多'); // 窗 = [3, 6)——选中行压窗底
    expect(readRow(grid, 4, 20)).toBe('› 6. opt-5'); // 窗尾可视（选中行 › + 编号）
    expect(readRow(grid, 5, 20)).toBe('↓ 4 更多');
  });

  it('末项沉底：底部指示消失、顶部指示在场（activeIndex 仍在全集——wrap 后值不漂）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(10) });
    panel.setMaxHeight(7);
    for (let k = 0; k < 9; k++) panel.handleEvent(key('down')); // activeIndex 9（末项）
    expect(panel.measure(80)).toBe(7); // 量高恒 7——下指示位预留但不画（R168 仅画隐藏侧）
    const grid = new CellGrid(20, 7);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 7 });
    expect(readRow(grid, 1, 20)).toBe('↑ 7 更多'); // start = 7（沉底钳）
    expect(readRow(grid, 5, 20)).toBe(''); // 底指示位预留——末项无下隐藏不画
    expect(readRow(grid, 4, 20)).toBe('›     opt-9'); // 末项窗尾可视（选中行 ›；第 10 行起等宽空槽——R165）
  });

  it('退化小帽防御：measure 恒 ≤ 帽、render 区域界内不越写（不抛不丢格）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(10) });
    panel.setMaxHeight(2); // 窗行下限 1 兜底——量高钳帽
    expect(panel.measure(80)).toBeLessThanOrEqual(2);
    const grid = new CellGrid(20, 2);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 2 });
    expect(readRow(grid, 0, 20)).toBe('T'); // 标题优先在场
    expect(readRow(grid, 1, 20)).toBe('› 1. opt-0'); // 光标行保底可视（编号沟槽——R165 ④）
  });

  it('窗口化不改选值语义（enter 应答高亮项全集值——呈现取景非数据截断）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(10) });
    panel.setMaxHeight(7);
    for (let k = 0; k < 9; k++) panel.handleEvent(key('down')); // 末项（窗外曾不可见域）
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(key('enter'));
    expect(got).toEqual(['v9']); // 全集应答（窗口只是呈现取景）
  });
});

/* ================= SelectPanel 翻页键族（B1——pagedown/pageup/home/end） ================= */

describe('SelectPanel 翻页键族（B1——pagedown/pageup/home/end）', () => {
  const opts = (n: number) => Array.from({ length: n }, (_, i) => ({ value: `v${i}`, label: `opt-${i}` }));

  it('home/end 直达首末项（修前死键红——handleEvent 键面仅 ↑/↓/enter/escape，view() 开窗设计长清单四键缺席）', () => {
    const panel = new SelectPanel({ options: opts(10) });
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(key('end')); // 末项直达
    panel.handleEvent(key('enter'));
    expect(got).toEqual(['v9']); // 修前：end 不动作——仍在 v0 红
    const panel2 = new SelectPanel({ options: opts(10) });
    const got2: string[] = [];
    panel2.onFinish = (v) => got2.push(v);
    panel2.handleEvent(key('down'));
    panel2.handleEvent(key('home')); // 离首后回首直达
    panel2.handleEvent(key('enter'));
    expect(got2).toEqual(['v0']); // 修前：home 不动作——仍在 v1 红
  });

  it('pagedown/pageup 按窗口化页幅移动（页幅 = 帽内取景窗行数 = 行区实得高；R168 指示位恒预留 + 底行计入帽、头间隙窗口化时让出 → 窗 3）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(10) });
    panel.setMaxHeight(7); // 窗行 = 7 − 标题 1 − 底行 1 − 指示位 2 = 3（头间隙按让位序让出——不计入步幅扣减）
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(key('pagedown')); // 0 → 3（恰一窗）
    panel.handleEvent(key('enter'));
    expect(got).toEqual(['v3']); // 修前：pagedown 不动作——仍在 v0 红
    const panel2 = new SelectPanel({ title: 'T', options: opts(10) });
    panel2.setMaxHeight(7);
    const got2: string[] = [];
    panel2.onFinish = (v) => got2.push(v);
    panel2.handleEvent(key('end'));
    panel2.handleEvent(key('pageup')); // 9 → 6（回退一窗）
    panel2.handleEvent(key('enter'));
    expect(got2).toEqual(['v6']); // 修前：pageup 不动作——仍在 v9 红
  });

  it('未窗口化页幅 = 全集行数（视口行数量级——无帽直用形一页即全集）', () => {
    const panel = new SelectPanel({ options: opts(6) }); // 无帽注入恒满高——count = 6
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(key('down')); // 1
    panel.handleEvent(key('pagedown')); // 1 + 6 = 7 → 钳末 5
    panel.handleEvent(key('enter'));
    expect(got).toEqual(['v5']);
  });

  it('翻页越界钳首末不循环（与 ↑/↓ 单步循环节律分立——翻页是直达键语义）', () => {
    const panel = new SelectPanel({ options: opts(10) });
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(key('end'));
    panel.handleEvent(key('pagedown')); // 已在末——停
    panel.handleEvent(key('enter'));
    expect(got).toEqual(['v9']);
    const panel2 = new SelectPanel({ options: opts(10) });
    const got2: string[] = [];
    panel2.onFinish = (v) => got2.push(v);
    panel2.handleEvent(key('pageup')); // 已在首——停（不循环到末）
    panel2.handleEvent(key('enter'));
    expect(got2).toEqual(['v0']);
  });

  it('翻页后 view() 居中取景自动跟随（end 沉底钳——末项窗尾可视、顶指示在场，渲染零改）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(10) });
    panel.setMaxHeight(7);
    panel.handleEvent(key('end')); // 直达末项——取景随动
    expect(panel.measure(80)).toBe(7); // 标题 + 恒预留指示位 2 + 窗 3 + 底行 1（R168）
    const grid = new CellGrid(20, 7);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 7 });
    expect(readRow(grid, 1, 20)).toBe('↑ 7 更多'); // 顶指示（窗外 7 项）
    expect(readRow(grid, 5, 20)).toBe(''); // 底指示位预留不画
    expect(readRow(grid, 4, 20)).toBe('›     opt-9'); // 末项窗尾可视（沉底钳；第 10 行起等宽空槽——R165）
  });

  it('空集防御：四键零选项不炸、enter 应答保守值（end = max(0, -1) = 0 钳位）', () => {
    const panel = new SelectPanel({ options: [] });
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    expect(() => {
      panel.handleEvent(key('home'));
      panel.handleEvent(key('end'));
      panel.handleEvent(key('pagedown'));
      panel.handleEvent(key('pageup'));
    }).not.toThrow(); // 空集零选项——四键全钳位 0 无越界
    panel.handleEvent(key('enter'));
    expect(got).toEqual([SELECT_CANCELLED]); // options[0] 缺席 ?? 保守值（既有空集应答形）
  });
});

describe('SelectPanel 选中形（TUI 对标 Codex 批 R29/spec-12 翻档——› 沟槽 + 填充形）', () => {
  /** truecolor 主题（探测背景在场 → selectionBg 动态取色腿产出；16 档 DEFAULT_THEME 天然回退腿对照） */
  const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
  /**
   * 无 surface 的 truecolor 主题：剥离 userMessageBg（探测在场时混合腿与 selectionBg
   * 同门产出）——本组前三例锁选中形本身（无 inset 偏移的平面布局），surface 并存
   * 形另立一例
   */
  const tcFlat = Object.freeze({ ...tc, userMessageBg: undefined });
  const options = [
    { value: 'a', label: '选项甲', hint: 'hint-a' },
    { value: 'b', label: '选项乙', hint: 'hint-b' },
  ];

  it('选中行：`› ` 光标前缀 + 整行 bg 填充到区域右缘 + fg 可读色 + bold；未选中行两空格缩进默认前景', () => {
    const panel = new SelectPanel({ options, theme: tcFlat });
    const grid = new CellGrid(20, 3); // 行 2 + 底行提示 1（R168）
    panel.render(grid, { row: 0, col: 0, width: 20, height: 3 });
    // 选中行（行 0）：前缀 `› `（修前红：首格空格——R-6 弃符形）；label 格 bg = 填充、
    // fg = 深藏青可读色（非 accent）、bold、无 inverse
    expect(grid.getCell(0, 0)?.grapheme).toBe('›');
    expect(grid.getCell(0, 1)?.grapheme).toBe(' ');
    // R165 描述列：`› 1. 选项甲` 11 + 2 = 13 → hint 自 col 13 左起（右对齐制退役；编号沟槽 +2 列——R165 ④）
    expect(readRow(grid, 0, 20)).toBe('› 1. 选项甲  hint-a');
    expect(grid.getCell(0, 2)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(0, 2)?.style?.fg).toBe('#00002e');
    expect(grid.getCell(0, 2)?.style?.bold).toBe(true);
    expect(grid.getCell(0, 2)?.style?.inverse).toBeUndefined();
    // 整行填充：label 与 hint 之间的空格格、hint 尾部到区域右缘的空格格均携 bg
    for (let c = 0; c < 20; c++) expect(grid.getCell(0, c)?.style?.bg).toBe(tc.selectionBg);
    // 次级段（hint）：同底、去 dim、不 bold（次级描述段维持其字重）
    const hintCol = 13;
    expect(grid.getCell(0, hintCol)?.grapheme).toBe('h');
    expect(grid.getCell(0, hintCol)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(0, hintCol)?.style?.bold).toBeUndefined();
    expect(grid.getCell(0, hintCol)?.style?.dim).toBeUndefined();
    // 未选中行（行 1）：两空格缩进、默认前景、无 bg、hint dim
    expect(readRow(grid, 1, 20)).toBe('  2. 选项乙  hint-b');
    expect(grid.getCell(1, 0)?.grapheme).toBe(' ');
    expect(grid.getCell(1, 2)?.style?.fg).toBeUndefined();
    expect(grid.getCell(1, 2)?.style?.bold).toBeUndefined();
    expect(grid.getCell(1, 2)?.style?.bg).toBeUndefined();
    expect(grid.getCell(1, 13)?.style?.dim).toBe(true);
  });

  it('回退档（16 档缺省主题）：`› ` 前缀 + inverse + bold 整行、无 bg', () => {
    const panel = new SelectPanel({ options }); // 缺省 = DEFAULT_THEME（16 档——selectionBg 缺席）
    const grid = new CellGrid(20, 2);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 2 });
    expect(grid.getCell(0, 0)?.grapheme).toBe('›');
    expect(grid.getCell(0, 2)?.style?.inverse).toBe(true);
    expect(grid.getCell(0, 2)?.style?.bold).toBe(true);
    expect(grid.getCell(0, 2)?.style?.bg).toBeUndefined();
    // 整行反显到区域右缘（R165 描述列 13——编号沟槽随翻）：间隔格（col 11-12）与 hint 尾垫格
    // （col 19）inverse + bold；hint 段（col 13-18）inverse 不 bold（次级段维持字重）
    for (const c of [11, 12, 19]) {
      expect(grid.getCell(0, c)?.style?.inverse).toBe(true);
      expect(grid.getCell(0, c)?.style?.bold).toBe(true);
    }
    for (const c of [13, 17, 18]) {
      expect(grid.getCell(0, c)?.style?.inverse).toBe(true);
      expect(grid.getCell(0, c)?.style?.bold).toBeUndefined();
    }
    // 未选中行不受扰（行 1 = 底行提示——键名段 inverse 不在场）
    expect(grid.getCell(1, 2)?.style?.inverse).toBeUndefined();
  });

  it('窄宽折行行仍整行填充：短行（折行首段）尾段补齐到区域右缘、续行同底（R165 缺省 Wrapped——修前 single-line … 收口形随翻）', () => {
    const panel = new SelectPanel({
      theme: tcFlat,
      options: [{ value: 'a', label: '很长的选项标签文字很长很长' }],
    });
    const height = panel.measure(8);
    expect(height).toBeGreaterThan(1); // 窄 8 列逐字折行（修前 measure 2：单行 … 截断）
    const grid = new CellGrid(8, height);
    panel.render(grid, { row: 0, col: 0, width: 8, height });
    // 修前红：fitRowSegments 只产 … 收口文本段（宽 < 8），尾段不铺——bg 只覆盖文本格；
    // 折行后首行 `› 1. 很`（7 列）同样短于区域宽——尾段铺底到右缘、续行整行同底
    expect(readRow(grid, 0, 8)).toBe('› 1. 很');
    for (let r = 0; r < height - 1; r++) {
      for (let c = 0; c < 8; c++) expect(grid.getCell(r, c)?.style?.bg).toBe(tc.selectionBg);
    }
    expect(grid.getCell(0, 0)?.grapheme).toBe('›');
    // 续行对齐名称起列（无描述行——缩进 = 沟槽宽 5）
    expect(readRow(grid, 1, 8)).toBe('     长');
  });

  it('surface 在场：填充只铺 inset 内容宽 [col0, col0+width)——inset 边带维持 userMessageBg', () => {
    const panel = new SelectPanel({ title: 'T', theme: tc, options: [{ value: 'a', label: '选项甲' }] });
    expect(panel.measure(20)).toBe(6); // inset 2 + 标题 1 + 头间隙 1 + 行 1 + 底行 1
    const grid = new CellGrid(20, 6);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 6 });
    // 选中行 = row 3（inset 顶 1 + 标题 1 + 头间隙 1）：内容区 col 2..17 填充、col 0-1 / 18-19 维持 surface
    expect(readRow(grid, 3, 20)).toBe('  › 1. 选项甲');
    for (let c = 2; c < 18; c++) expect(grid.getCell(3, c)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(3, 0)?.style?.bg).toBe(tc.userMessageBg);
    expect(grid.getCell(3, 19)?.style?.bg).toBe(tc.userMessageBg);
  });
});

/* ================= menu surface 底色块（Codex 样式复刻批 R-6——「面板即大号用户消息块」） ================= */

describe('SelectPanel menu surface 底色块（R-6 修前红）', () => {
  /** truecolor 主题（探测背景在场 → userMessageBg 动态混合腿产出；16 档 DEFAULT_THEME 天然缺席腿对照） */
  const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 100, g: 100, b: 100 });

  it('userMessageBg 在场：整区铺底色 + inset 上1/下1/左2/右2（内容原点内收、量高 +2）', () => {
    const panel = new SelectPanel({
      title: 'T',
      theme: tc,
      options: [
        { value: 'a', label: '选项甲' },
        { value: 'b', label: '选项乙' },
      ],
    });
    // 修前红位：measure = 3（无 surface 概念）；R-6 翻档后 = 标题 1 + 选项 2 + inset 2；
    // B7 R168 底行提示 +1 → 6；B7 冷读清偿 R168 headerGap 缺省 1 → 7
    expect(panel.measure(80)).toBe(7);
    const grid = new CellGrid(20, 7);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 7 });
    // 铺底格携 userMessageBg（顶 inset 行也是底色块成员）
    expect(grid.getCell(0, 0)?.style?.bg).toBe(tc.userMessageBg);
    expect(grid.getCell(6, 19)?.style?.bg).toBe(tc.userMessageBg);
    expect(readRow(grid, 5, 20)).toBe('  enter 选定 …'); // 底行提示随 inset 内收
    // 内容原点内收：标题在 row 1 / col 2（非 row 0 / col 0——修前红位）
    expect(grid.getCell(1, 2)?.grapheme).toBe('T');
    expect(grid.getCell(0, 2)?.grapheme).toBe(' '); // 顶 inset 行无内容
    expect(readRow(grid, 2, 20)).toBe(''); // 头间隙（R168 缺省 1）
    // 选项行随 inset 下移：row 3/4、行头 = inset 左 2 + 前缀缩进 2（共 4 空格头）；编号沟槽（R165 ④）
    expect(readRow(grid, 3, 20)).toBe('  › 1. 选项甲'); // 选中行：inset 左 2 + › 沟槽 + 编号
    expect(readRow(grid, 4, 20)).toBe('    2. 选项乙'); // 未选中：inset 左 2 + 两空格 + 编号
  });

  it('userMessageBg 缺席诚实回退：无底色无 inset——量高与内容原点维持现状形（16 档天然缺席腿）', () => {
    const panel = new SelectPanel({
      title: 'T',
      options: [{ value: 'a', label: '选项甲' }],
    }); // 缺省 theme = DEFAULT_THEME（16 档降采——userMessageBg 缺席）
    expect(panel.measure(80)).toBe(4); // 标题 1 + 头间隙 1（R168 缺省）+ 选项 1 + 底行提示 1（R168；无 inset 加行）
    const grid = new CellGrid(20, 4);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 4 });
    expect(grid.getCell(0, 0)?.grapheme).toBe('T'); // 标题在原点
    expect(grid.getCell(0, 0)?.style?.bg).toBeUndefined(); // 无底色铺底
    expect(readRow(grid, 1, 20)).toBe(''); // 头间隙（R168）
    expect(readRow(grid, 2, 20)).toBe('› 1. 选项甲'); // 选中行 › 沟槽 + 编号（R165 ④）
    expect(readRow(grid, 3, 20)).toBe('enter 选定 …');
  });

  it('surface 在场窗口化：inset 行计入帽扣减（帽内自洽——固定区总高不因 surface 超帽）', () => {
    const opts = Array.from({ length: 10 }, (_, i) => ({ value: `v${i}`, label: `opt-${i}` }));
    const panel = new SelectPanel({ title: 'T', theme: tc, options: opts });
    panel.setMaxHeight(9); // 铬件 = inset 2 + 标题 1 + 底行 1（头间隙窗口化时让出）→ 行预算 5 − 指示位 2 = 3
    expect(panel.measure(80)).toBe(9);
    const grid = new CellGrid(20, panel.measure(80));
    panel.render(grid, { row: 0, col: 0, width: 20, height: panel.measure(80) });
    // 窗口化内容序（R168 指示位恒预留）：inset(row0) → 标题(row1) → 上指示位(row2，首帧
    // 不画) → 选项窗(row3-5) → 底指示(row6) → 底行提示(row7) → 底 inset(row8)
    expect(readRow(grid, 2, 20)).toBe('');
    expect(readRow(grid, 3, 20)).toBe('  › 1. opt-0'); // 首窗项（选中行 inset 左 2 + › + 编号）
    expect(readRow(grid, 6, 20)).toBe('  ↓ 7 更多'); // 底指示（inset 下移后随行）
    expect(grid.getCell(8, 19)?.style?.bg).toBe(tc.userMessageBg); // 底 inset 行
  });
});

/* ================= ctrl+d 退出柄（副屏件族「先收层再转 onQuit」同路） ================= */

describe('ctrl+d 问答浮层期退出（两面板——修前修饰键分支纯吞即死键）', () => {
  /** ctrl+d 键事件（press 无杂修饰） */
  function ctrlD(): Parameters<SelectPanel['handleEvent']>[0] {
    return { kind: 'key', key: 'd', ctrl: true, alt: false, shift: false, meta: false, phase: 'press' };
  }

  it("SelectPanel：ctrl+d 与 esc 同路保守收层（onFinish 收 ''）+ 先收层后转 onQuit（修前双回调皆零红）", () => {
    const calls: string[] = [];
    const panel = new SelectPanel({ options: [{ value: 'a', label: '甲' }], onQuit: () => calls.push('quit') });
    panel.onFinish = (value) => calls.push(`finish:${value}`);
    expect(panel.handleEvent(ctrlD())).toBe(true); // 层内终局（模态独占）
    // 修前：修饰键分支纯吞——两个回调皆不触发（ctrl+d 完全死键）
    expect(calls).toEqual(['finish:', 'quit']); // 收层回调先于退出柄（先收屏再转 onQuit）
  });

  it('ConfirmPanel：ctrl+d 与 esc 同路保守收层（onFinish 收 false）+ 先收层后转 onQuit', () => {
    const calls: string[] = [];
    const panel = new ConfirmPanel({ message: '确认？', onQuit: () => calls.push('quit') });
    panel.onFinish = (confirmed) => calls.push(`finish:${confirmed}`);
    panel.handleEvent(ctrlD());
    expect(calls).toEqual(['finish:false', 'quit']);
  });

  it('完成态后 ctrl+d 不二次触发（单次语义——onQuit 不重复转）', () => {
    const calls: string[] = [];
    const panel = new SelectPanel({ options: [{ value: 'a', label: '甲' }], onQuit: () => calls.push('quit') });
    panel.onFinish = (value) => calls.push(`finish:${value}`);
    panel.handleEvent({
      kind: 'key',
      key: 'enter',
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
      phase: 'press',
    });
    panel.handleEvent(ctrlD()); // 完成态静默
    expect(calls).toEqual(['finish:a']); // 无 quit、无二次 finish
  });

  it('其余修饰键维持纯吞（ctrl+x / alt+d / shift+d——不收层不转 quit）', () => {
    const calls: string[] = [];
    const panel = new SelectPanel({ options: [{ value: 'a', label: '甲' }], onQuit: () => calls.push('quit') });
    panel.onFinish = (value) => calls.push(`finish:${value}`);
    for (const mods of [
      { ctrl: true, alt: false, shift: false, meta: false, key: 'x' },
      { ctrl: false, alt: true, shift: false, meta: false, key: 'd' },
      { ctrl: false, alt: false, shift: true, meta: false, key: 'd' },
    ]) {
      panel.handleEvent({ kind: 'key', phase: 'press', ...mods });
    }
    expect(calls).toEqual([]); // 例外只 ctrl+d——其余修饰组合零回调
  });
});

describe('ctrl+c 结算钩 onInterruptKey（R26 ③——视图栈顶模态先消费；消费即结算在身 ask）', () => {
  it('SelectPanel：onInterruptKey → onFinish 收空串保守值 + 返 handled；单次语义（再调零二次回调）；ctrl+d 仍走收层转 onQuit', () => {
    const values: string[] = [];
    const panel = new SelectPanel({
      options: [
        { value: 'approve', label: '批准' },
        { value: 'reject', label: '拒绝' },
      ],
      onQuit: () => values.push('quit'),
    });
    panel.onFinish = (value) => values.push(`finish:${JSON.stringify(value)}`);
    expect(panel.onInterruptKey()).toBe('handled'); // 修前红锚：面板无 ctrl+c 结算钩
    expect(values).toEqual(['finish:""']); // select 保守值 ''（撤销面同语义——审批面板由装配映射 'cancel'）
    expect(panel.onInterruptKey()).toBe('handled'); // 幂等——完成态再调零二次
    expect(values).toEqual(['finish:""']);
    // handleEvent 的 ctrl+d 路不受影响（先收屏再转 onQuit）
    const quitCalls: string[] = [];
    const second = new SelectPanel({ options: [{ value: 'a', label: '甲' }], onQuit: () => quitCalls.push('quit') });
    second.onFinish = () => quitCalls.push('finish');
    expect(second.handleEvent({ ...key('d'), ctrl: true })).toBe(true);
    expect(quitCalls).toEqual(['finish', 'quit']);
  });

  it('直调面防御位：handleEvent 收 ctrl+c 同走结算钩（生产路经路由层① 不到此——两路同收场形）', () => {
    const values: string[] = [];
    const panel = new SelectPanel({ options: [{ value: 'a', label: '甲' }] });
    panel.onFinish = (value) => values.push(value);
    expect(panel.handleEvent({ ...key('c'), ctrl: true })).toBe(true); // 终局吞
    expect(values).toEqual(['']);
    const flags: boolean[] = [];
    const confirm = new ConfirmPanel({ message: '做吗？' });
    confirm.onFinish = (confirmed) => flags.push(confirmed);
    expect(confirm.handleEvent({ ...key('c'), ctrl: true })).toBe(true);
    expect(flags).toEqual([false]);
  });

  it('ConfirmPanel：onInterruptKey → onFinish(false) 保守收场 + 返 handled', () => {
    const values: boolean[] = [];
    const panel = new ConfirmPanel({ message: '做吗？' });
    panel.onFinish = (confirmed) => values.push(confirmed);
    expect(panel.onInterruptKey()).toBe('handled');
    expect(values).toEqual([false]);
    expect(panel.onInterruptKey()).toBe('handled');
    expect(values).toEqual([false]);
  });
});

/* ---------------- 3a R157：SelectPanel 消费 list 键面单源（keys/list-nav.ts） ---------------- */

describe('SelectPanel list 键面（3a R157——codex tui/src/keymap.rs:2182-2204 ListKeymap 对位）', () => {
  const options = [
    { value: 'v0', label: 'opt-0' },
    { value: 'v1', label: 'opt-1' },
    { value: 'v2', label: 'opt-2' },
    { value: 'v3', label: 'opt-3' },
  ];

  /** 修饰键事件构造 */
  const mod = (k: string, mods: { ctrl?: boolean; shift?: boolean; alt?: boolean }): ReturnType<typeof key> => ({
    ...key(k),
    ...mods,
  });

  it('ctrl+p / ctrl+k 上移、ctrl+n / ctrl+j 下移（修前红：带修饰键全吞不动光标）', () => {
    const panel = new SelectPanel({ options });
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(mod('n', { ctrl: true })); // 0 → 1
    panel.handleEvent(mod('j', { ctrl: true })); // 1 → 2
    panel.handleEvent(mod('p', { ctrl: true })); // 2 → 1
    panel.handleEvent(mod('k', { ctrl: true })); // 1 → 0
    panel.handleEvent(mod('n', { ctrl: true })); // 0 → 1（非初位——修前红锚：不动停在 v0）
    panel.handleEvent(key('enter'));
    expect(got).toEqual(['v1']);
  });

  it('裸 j / k（key 轨与 text 轨双判）同上下移；ctrl+b / ctrl+f 翻页钳首末', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ value: `v${i}`, label: `opt-${i}` }));
    const panel = new SelectPanel({ options: many });
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent({ kind: 'text', text: 'j' }); // kitty text 轨——0 → 1
    panel.handleEvent(key('k')); // key 轨——1 → 0
    expect(panel.measure(80)).toBe(11); // 纯导航零结构变化（无标题：行 8 + 指示位 2 + 底行 1 —— R168）
    panel.handleEvent(mod('f', { ctrl: true })); // 翻页下（页幅 = 8 行帽 → 钳 8）
    panel.handleEvent(key('enter'));
    expect(got).toEqual(['v8']);
    const panel2 = new SelectPanel({ options: many });
    const got2: string[] = [];
    panel2.onFinish = (v) => got2.push(v);
    panel2.handleEvent(key('end'));
    panel2.handleEvent(mod('b', { ctrl: true })); // 翻页上（11 − 8 = 3）
    panel2.handleEvent(key('enter'));
    expect(got2).toEqual(['v3']);
  });

  it('ctrl+d 仍转装配 onQuit、ctrl+c 仍走结算钩（list 键面接入零扰动两保留键）', () => {
    const quit = vi.fn();
    const panel = new SelectPanel({ options, onQuit: quit });
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(mod('d', { ctrl: true }));
    expect(quit).toHaveBeenCalledTimes(1);
    expect(got).toEqual([SELECT_CANCELLED]);
  });
});

/* ---------------- 3a R94：视图过渡激活键守卫（OverlayStack 1s 回退窗） ---------------- */

describe('OverlayStack 视图过渡激活键守卫（3a R94——codex activation_key_guard.rs:10-72）', () => {
  const options = [
    { value: 'a', label: '选项甲' },
    { value: 'b', label: '选项乙' },
  ];

  it('面板 A 以 Enter 结算 → 1s 内再按 Enter 面板 B 被吞不结算；超 1s 后 Enter 正常结算（修前红）', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(10_000);
      const stack = new OverlayStack();
      const gotA: string[] = [];
      const gotB: string[] = [];
      const panelA = new SelectPanel({ options });
      const panelB = new SelectPanel({ options });
      const handleA = stack.open(panelA);
      panelA.onFinish = (v) => {
        gotA.push(v);
        handleA.close();
        const handleB = stack.open(panelB);
        panelB.onFinish = (vb) => {
          gotB.push(vb);
          handleB.close();
        };
      };
      // 面板 A 以 Enter 结算 → 面板 B 入栈
      expect(stack.routeEvent(key('enter'))).toBe(true);
      expect(gotA).toEqual(['a']);
      expect(stack.size).toBe(1);
      // 500ms 内再按 Enter → 守卫吞（consume 返 true，面板 B 不结算）
      vi.advanceTimersByTime(500);
      expect(stack.routeEvent(key('enter'))).toBe(true);
      expect(gotB).toEqual([]);
      // 窗内同键再击续窗 1s：再过 700ms（距首击 1200ms，但距续窗仅 700ms ≤ 1000ms）仍吞
      vi.advanceTimersByTime(700);
      expect(stack.routeEvent(key('enter'))).toBe(true);
      expect(gotB).toEqual([]);
      // 超过续窗 1.1s 后 Enter 正常到达面板 B 结算
      vi.advanceTimersByTime(1100);
      expect(stack.routeEvent(key('enter'))).toBe(true);
      expect(gotB).toEqual(['a']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('窗内按他键（↓）即解守卫，随后 Enter 正常结算；release 清守卫；ctrl+c 不受守卫影响', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(20_000);
      const stack = new OverlayStack();
      const gotB: string[] = [];
      const panelA = new SelectPanel({ options });
      const panelB = new SelectPanel({ options });
      const handleA = stack.open(panelA);
      panelA.onFinish = () => {
        handleA.close();
        const handleB = stack.open(panelB);
        panelB.onFinish = (vb) => {
          gotB.push(vb);
          handleB.close();
        };
      };
      stack.routeEvent(key('enter'));
      vi.advanceTimersByTime(100);
      // 窗内按他键 ↓ → 解守卫且下移到选项乙
      stack.routeEvent(key('down'));
      vi.advanceTimersByTime(100);
      // 随后 Enter 正常结算为 'b'
      stack.routeEvent(key('enter'));
      expect(gotB).toEqual(['b']);

      // ctrl+c 不受守卫影响（独立栈，避免复用上方 panelB 刚结算的守卫窗）
      const stack2 = new OverlayStack();
      const gotC: string[] = [];
      const panelC1 = new SelectPanel({ options });
      const panelC2 = new SelectPanel({ options });
      const hC1 = stack2.open(panelC1);
      panelC1.onFinish = () => {
        hC1.close();
        const hC2 = stack2.open(panelC2);
        panelC2.onFinish = (v) => {
          gotC.push(v);
          hC2.close();
        };
      };
      stack2.routeEvent(key('enter'));
      vi.advanceTimersByTime(50);
      stack2.routeEvent({ ...key('c'), ctrl: true });
      expect(gotC).toEqual([SELECT_CANCELLED]);
    } finally {
      vi.useRealTimers();
    }
  });
});

/* ---------------- B7：声明位迁建（presentation / completion / 槽位声明）与「不双关、不双结」 ---------------- */

describe('B7 声明位迁建——instanceof 分组退役改声明位分诊（设计稿 §5.3）', () => {
  it('SelectPanel / ApprovalPanel 声明 presentation inline；completion 随选定 / 取消翻 accepted / cancelled', () => {
    const panel = new SelectPanel({
      options: [
        { value: 'a', label: '甲' },
        { value: 'b', label: '乙' },
      ],
    });
    expect(panel.presentation()).toBe('inline');
    expect(panel.completion()).toBe('active');
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(key('enter'));
    expect(panel.completion()).toBe('accepted');
    const cancelled = new SelectPanel({ options: [{ value: 'a', label: '甲' }] });
    cancelled.handleEvent(key('escape'));
    expect(cancelled.completion()).toBe('cancelled');
    expect(new ApprovalPanel({ options: [{ value: 'a', label: '甲' }] }).presentation()).toBe('inline');
  });

  it('槽位声明：ApprovalPanel.fixedSlot() = approval；SelectPanel / ConfirmPanel 未声明归 overlay（viewFixedSlotOf 单源）', () => {
    const approval = new ApprovalPanel({ options: [{ value: 'approve', label: '批准' }] });
    expect(approval.fixedSlot()).toBe('approval');
    expect(viewFixedSlotOf(approval)).toBe('approval');
    expect(viewFixedSlotOf(new SelectPanel({ options: [{ value: 'a', label: '甲' }] }))).toBe('overlay');
    expect(viewFixedSlotOf(new ConfirmPanel({ message: 'm' }))).toBe('overlay');
    // 任意声明同位的视图即同带（零逻辑子类之外的可声明性——声明位分诊的判据面）
    const declared = Object.assign(new ConfirmPanel({ message: 'm' }), { fixedSlot: () => 'approval' as const });
    expect(viewFixedSlotOf(declared)).toBe('approval');
  });

  it('ConfirmPanel 声明位：presentation inline、completion 随 y / n 翻（帧与键面零变化）', () => {
    const confirm = new ConfirmPanel({ message: '做吗？' });
    expect(confirm.presentation()).toBe('inline');
    expect(confirm.completion()).toBe('active');
    confirm.handleEvent(key('y'));
    expect(confirm.completion()).toBe('accepted');
    const no = new ConfirmPanel({ message: '做吗？' });
    no.handleEvent({ kind: 'text', text: 'n' });
    expect(no.completion()).toBe('cancelled');
    const interrupted = new ConfirmPanel({ message: '做吗？' });
    interrupted.onInterruptKey();
    expect(interrupted.completion()).toBe('cancelled');
  });

  it('「不双关、不双结」：编排形 onFinish 内同步关句柄——ViewStack.routeEvent 尾不二次弹栈、onClosed 恰一次', () => {
    const stack = new ViewStack();
    const panel = new SelectPanel({ options: [{ value: 'a', label: '甲' }] });
    const closed = vi.fn();
    panel.onClosed = closed;
    const handle = stack.push(panel);
    const finishes: string[] = [];
    panel.onFinish = (v) => {
      finishes.push(v);
      handle.close();
    };
    stack.routeEvent(key('enter'));
    expect(finishes).toEqual(['a']);
    expect(stack.size).toBe(0);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(panel.completion()).toBe('accepted');
    // 完成态后续事件静默（单次语义）——不再触发 onFinish
    panel.handleEvent(key('enter'));
    expect(finishes).toEqual(['a']);
  });

  it('裸件入栈（onFinish 不关层）：completion 翻态即自动弹栈（承接 B3 ViewStack）', () => {
    const stack = new ViewStack();
    const panel = new SelectPanel({ options: [{ value: 'a', label: '甲' }] });
    stack.push(panel);
    stack.routeEvent(key('escape'));
    expect(stack.size).toBe(0);
    expect(panel.completion()).toBe('cancelled');
  });

  it('ViewportCapAware 旧接口兼容再出：SelectPanel 仍满足旧协议形（setMaxHeight 按名在场——编排层帽注入零破坏）', () => {
    const panel = new SelectPanel({ options: [{ value: 'a', label: '甲' }] });
    const legacy: ViewportCapAware = panel;
    expect(() => legacy.setMaxHeight(5)).not.toThrow();
    expect(panel.measure(80)).toBeLessThanOrEqual(5);
  });
});

/* ---------------- Wave 3b R91：ConfirmPanel 两值选项形（安全项排前、光标可选） ---------------- */

describe('ConfirmPanel 两值选项形（R91 ①——退出确认等安全项排前两项确认）', () => {
  it('choices 在场：渲染标题 / 副题 / 安全项排前预选 / 确认项 / 底行提示；默认直接 Enter → false（留下）', () => {
    const panel = new ConfirmPanel({
      message: '退出并停止 2 个运行中任务？',
      subtitle: '退出后这些任务会停止。',
      choices: { cancelLabel: '留下', confirmLabel: '停止任务并退出' },
    });
    const height = panel.measure(60);
    expect(height).toBeGreaterThanOrEqual(6); // 修前红：旧 ConfirmPanel 恒高 2 行
    const grid = new CellGrid(60, height);
    panel.render(grid, { row: 0, col: 0, width: 60, height });
    const rows = Array.from({ length: height }, (_, r) => readRow(grid, r, 60));
    const joined = rows.join('\n');
    expect(joined).toContain('退出并停止 2 个运行中任务？');
    expect(joined).toContain('退出后这些任务会停止。');
    expect(joined).toContain('› 留下'); // 安全项排前且预选
    expect(joined).toContain('停止任务并退出');
    expect(joined.indexOf('留下')).toBeLessThan(joined.indexOf('停止任务并退出'));
    expect(joined).toContain('enter 选定');
    const got: boolean[] = [];
    panel.onFinish = (confirmed) => got.push(confirmed);
    panel.handleEvent(key('enter'));
    expect(got).toEqual([false]); // 修前红：旧 ConfirmPanel 直接 Enter 返回 true
    expect(panel.completion()).toBe('cancelled');
  });

  it('choices 在场：↓ + Enter → true（停止任务并退出）；单次语义后续按键静默', () => {
    const panel = new ConfirmPanel({
      message: '退出并停止 1 个运行中任务？',
      choices: { cancelLabel: '留下', confirmLabel: '停止任务并退出' },
    });
    const got: boolean[] = [];
    panel.onFinish = (confirmed) => got.push(confirmed);
    panel.handleEvent(key('down'));
    const height = panel.measure(60);
    const grid = new CellGrid(60, height);
    panel.render(grid, { row: 0, col: 0, width: 60, height });
    const afterDown = Array.from({ length: height }, (_, r) => readRow(grid, r, 60)).join('\n');
    expect(afterDown).toContain('› 停止任务并退出'); // 修前红：旧 ConfirmPanel 无选项光标
    panel.handleEvent(key('enter'));
    expect(got).toEqual([true]);
    expect(panel.completion()).toBe('accepted');
    panel.handleEvent(key('escape'));
    expect(got).toEqual([true]);
  });

  it('choices 在场：Esc、ctrl+c（onInterruptKey 与 handleEvent 两路）与无 onQuit 时 ctrl+d 均结算 false', () => {
    const byEsc = new ConfirmPanel({
      message: '退出并停止 1 个运行中任务？',
      choices: { cancelLabel: '留下', confirmLabel: '停止任务并退出' },
    });
    const escGot: boolean[] = [];
    byEsc.onFinish = (v) => escGot.push(v);
    byEsc.handleEvent(key('down')); // 光标移到确认项后 Esc 仍回 false
    byEsc.handleEvent(key('escape'));
    expect(escGot).toEqual([false]);
    expect(byEsc.completion()).toBe('cancelled');

    const byInterrupt = new ConfirmPanel({
      message: '退出并停止 1 个运行中任务？',
      choices: { cancelLabel: '留下', confirmLabel: '停止任务并退出' },
    });
    const intGot: boolean[] = [];
    byInterrupt.onFinish = (v) => intGot.push(v);
    byInterrupt.handleEvent(key('down'));
    expect(byInterrupt.onInterruptKey()).toBe('handled');
    expect(intGot).toEqual([false]);
    expect(byInterrupt.completion()).toBe('cancelled');

    const byCtrlC = new ConfirmPanel({
      message: '退出并停止 1 个运行中任务？',
      choices: { cancelLabel: '留下', confirmLabel: '停止任务并退出' },
    });
    const ctrlCGot: boolean[] = [];
    byCtrlC.onFinish = (v) => ctrlCGot.push(v);
    byCtrlC.handleEvent(key('down'));
    byCtrlC.handleEvent({ ...key('c'), ctrl: true });
    expect(ctrlCGot).toEqual([false]);

    const byCtrlD = new ConfirmPanel({
      message: '退出并停止 1 个运行中任务？',
      choices: { cancelLabel: '留下', confirmLabel: '停止任务并退出' },
    });
    const ctrlDGot: boolean[] = [];
    byCtrlD.onFinish = (v) => ctrlDGot.push(v);
    byCtrlD.handleEvent(key('down'));
    byCtrlD.handleEvent({ ...key('d'), ctrl: true });
    expect(ctrlDGot).toEqual([false]);
  });

  it('choices 缺席：既有两键形逐字节不变（恒高 2 行、无 setMaxHeight）', () => {
    const legacy = new ConfirmPanel({ message: '删除这条记忆？' });
    expect(legacy.measure(30)).toBe(2);
    expect(typeof (legacy as { setMaxHeight?: unknown }).setMaxHeight).toBe('undefined');
    const grid = new CellGrid(30, 2);
    legacy.render(grid, { row: 0, col: 0, width: 30, height: 2 });
    expect(readRow(grid, 0, 30)).toBe('删除这条记忆？');
    expect(readRow(grid, 1, 30)).toBe('enter/y 确认 · esc/n 取消');
  });
});

describe('Wave 3b R145 ①：40 列帧标题按宽折行（修前红：单行 ellipsize 截断）', () => {
  it('SelectPanel 长标题在 40 列折两行不截断', () => {
    const title = '请确认是否继续执行这个非常长的跨目录重构操作并保存全部变更';
    const panel = new SelectPanel({ title, options: [{ value: 'a', label: '甲' }] });
    const h = panel.measure(40);
    const grid = new CellGrid(40, h);
    panel.render(grid, { row: 0, col: 0, width: 40, height: h });
    const line0 = readRow(grid, 0, 40);
    const line1 = readRow(grid, 1, 40);
    expect(line0).not.toContain('…');
    expect(`${line0}${line1}`).toBe(title);
  });
});

describe('Wave 3b ApprovalPanel：R41 四族头形 / 单键直选 / R145 折叠与权限规则 / R148(a) 来源行', () => {
  const theme = resolveTheme(DARK_PALETTE, 'truecolor');

  function renderPanel(
    panel: ApprovalPanel | SelectPanel | ConfirmPanel,
    width: number,
  ): { grid: CellGrid; rows: string[] } {
    const h = panel.measure(width);
    const grid = new CellGrid(width, h);
    panel.render(grid, { row: 0, col: 0, width, height: h });
    const rows = Array.from({ length: h }, (_, r) => readRow(grid, r, width));
    return { grid, rows };
  }

  it('R41 Exec 头形：粗体问句 + 斜体理由 + `$ ` 多行命令语法高亮 + 暗色参数副行（≤3 行）+ 总是批准规则 hint（R145 ⑦）', () => {
    const req = {
      kind: 'exec' as const,
      reason: '需要运行测试确认修改无回归',
      command: 'echo "hello"\nnpm test',
      params: [
        { label: '目录', value: '/ws' },
        { label: '超时', value: '5000' },
      ],
    };
    const panel = new ApprovalPanel({
      request: req,
      options: buildApprovalOptions(req, 'bash npm'),
      theme,
    });
    const { grid, rows } = renderPanel(panel, 80);
    const joined = rows.join('\n');
    expect(joined).toContain('要运行下面的命令吗？');
    expect(joined).toContain('理由：需要运行测试确认修改无回归');
    expect(joined).toContain('$ echo "hello"');
    expect(joined).toContain('npm test');
    expect(joined).toContain('目录: /ws');
    expect(joined).toContain('超时: 5000');
    expect(joined).toContain('以 `npm` 开头的命令');
    // 确认问句行加粗、理由值斜体、参数副行 dim
    const qRow = rows.findIndex((r) => r.includes('要运行下面的命令吗？'));
    const rRow = rows.findIndex((r) => r.includes('理由：'));
    const pRow = rows.findIndex((r) => r.includes('目录: /ws'));
    expect(grid.getCell(qRow, 2)?.style?.bold).toBe(true);
    expect(grid.getCell(rRow, 2 + '理由：'.length * 2)?.style?.italic).toBe(true);
    expect(grid.getCell(pRow, 2)?.style?.dim).toBe(true);
  });

  it('R41 ApplyPatch 头形：粗体问句 + 缺席描述回落「应用提议的文件修改」+ 逐文件目标行（bold）', () => {
    const req = {
      kind: 'apply-patch' as const,
      destinations: ['src/a.ts', 'src/b.ts'],
    };
    const panel = new ApprovalPanel({
      request: req,
      options: buildApprovalOptions(req, 'write /ws/src/a.ts'),
      theme,
    });
    const { rows } = renderPanel(panel, 80);
    const joined = rows.join('\n');
    expect(joined).toContain('要进行以下修改吗？');
    expect(joined).toContain('描述：应用提议的文件修改');
    expect(joined).toContain('目标：src/a.ts');
    expect(joined).toContain('目标：src/b.ts');
    expect(joined).toContain('文件 `/ws/src/a.ts`');
  });

  it('R145 ⑥ 升权头形：粗体问句「要授予这些权限吗？」+ 「权限规则：沙箱 read-only → workspace-write（整档）」accent 行', () => {
    const req = {
      kind: 'escalation' as const,
      reason: '需要写入测试夹具',
      permissionRule: '沙箱 read-only → workspace-write（整档）',
    };
    const panel = new ApprovalPanel({
      request: req,
      options: buildApprovalOptions(req),
      theme,
    });
    const { grid, rows } = renderPanel(panel, 80);
    const joined = rows.join('\n');
    expect(joined).toContain('要授予这些权限吗？');
    expect(joined).toContain('权限规则：沙箱 read-only → workspace-write（整档）');
    const ruleRow = rows.findIndex((r) => r.includes('权限规则：'));
    expect(ruleRow).toBeGreaterThanOrEqual(0);
    // 面板表面左 inset 2 列 + 「权限规则：」占 10 列 → 规则值起列 = 12
    expect(grid.getCell(ruleRow, 12)?.style?.fg).toEqual(theme.accent);
    // 无命令位的升权请求不出命令块（旧调用形——ask 未携 toolCall）
    expect(joined).not.toContain('$ ');
  });

  it('【修前红】升权头形增命令块（2026-12-05 YOLO 线 Stage 2b-①——07 §4.1 L417 本日批注 ③）：理由行 → 「权限规则：」行 → `$ ` 起头命令全文（语法高亮、exec 族同形）', () => {
    const req = {
      kind: 'escalation' as const,
      reason: '目标模式 danger；理由：要出沙箱装依赖',
      permissionRule: '沙箱 workspace-write → danger（整档）',
      command: 'npm install\nnpm run build',
    };
    const panel = new ApprovalPanel({ request: req, options: buildApprovalOptions(req), theme });
    const { rows } = renderPanel(panel, 80);
    const joined = rows.join('\n');
    expect(joined).toContain('要授予这些权限吗？');
    expect(joined).toContain('理由：目标模式 danger；理由：要出沙箱装依赖');
    expect(joined).toContain('权限规则：沙箱 workspace-write → danger（整档）');
    expect(joined).toContain('$ npm install'); // 修前：升权族不渲染命令块
    expect(joined).toContain('npm run build');
    // 次序：理由行 → 权限规则行 → 命令块
    const reasonRow = rows.findIndex((r) => r.includes('理由：'));
    const ruleRow = rows.findIndex((r) => r.includes('权限规则：'));
    const commandRow = rows.findIndex((r) => r.includes('$ npm install'));
    expect(reasonRow).toBeLessThan(ruleRow);
    expect(ruleRow).toBeLessThan(commandRow);
  });

  it('R41 MCP elicitation 预留夹具帧：粗体问句「<server> 需要你的批准」+ 消息 + y/d/n 子集（缺 a/p）', () => {
    const req = {
      kind: 'mcp-elicitation' as const,
      serverName: 'github-mcp',
      message: '请授权读取仓库 issue 列表',
    };
    const panel = new ApprovalPanel({
      request: req,
      options: buildApprovalOptions(req),
      theme,
    });
    const { rows } = renderPanel(panel, 80);
    const joined = rows.join('\n');
    expect(joined).toContain('github-mcp 需要你的批准');
    expect(joined).toContain('请授权读取仓库 issue 列表');
    expect(joined).toContain('(y)');
    expect(joined).toContain('(d)');
    expect(joined).toContain('(n)');
    expect(joined).not.toContain('(a)');
    expect(joined).not.toContain('(p)');
  });

  it('R41 单键直选各族子集帧与直选执行（y / n / a / p / d 按族在场与缺席；数字与字母并存即执行）', () => {
    const execReq = { kind: 'exec' as const, command: 'npm test' };
    const execPanel = new ApprovalPanel({
      request: execReq,
      options: buildApprovalOptions(execReq, 'bash npm'),
      theme,
    });
    const execFrame = renderPanel(execPanel, 80).rows.join('\n');
    expect(execFrame).toContain('(y)');
    expect(execFrame).toContain('(d)');
    expect(execFrame).toContain('(p)');
    expect(execFrame).toContain('(n)');
    expect(execFrame).not.toContain('(a)');

    // 单键 p 直选即执行 always（B7 G-2 裁定：直选即执行）
    const got: string[] = [];
    execPanel.onFinish = (v) => got.push(v);
    execPanel.handleEvent({ kind: 'text', text: 'p' });
    expect(got).toEqual(['always']);

    // apply-patch 族：y / n / a 在场，p / d 缺席；单键 a 直选 always
    const patchReq = { kind: 'apply-patch' as const, destinations: ['a.ts'] };
    const patchPanel = new ApprovalPanel({
      request: patchReq,
      options: buildApprovalOptions(patchReq, 'write /ws/a.ts'),
      theme,
    });
    const patchFrame = renderPanel(patchPanel, 80).rows.join('\n');
    expect(patchFrame).toContain('(y)');
    expect(patchFrame).toContain('(n)');
    expect(patchFrame).toContain('(a)');
    expect(patchFrame).not.toContain('(p)');
    expect(patchFrame).not.toContain('(d)');
    const patchGot: string[] = [];
    patchPanel.onFinish = (v) => patchGot.push(v);
    patchPanel.handleEvent({ kind: 'text', text: 'a' });
    expect(patchGot).toEqual(['always']);
  });

  it('R145 ② 头部折叠：头部量高 > 帽 → 中段折叠行「[… 已省 N 行 · <key> 查看全部]」（键提示走 keyText 单源）；⌃a 与高亮行无关', () => {
    const longCommand = Array.from({ length: 16 }, (_, i) => `echo step_${i + 1}`).join('\n');
    const customKeymap = new Keymap({ 'approval.open-fullscreen': 'ctrl+g' });
    const req = { kind: 'exec' as const, command: longCommand };
    let fullscreenOpened = 0;
    const panel = new ApprovalPanel({
      request: req,
      options: buildApprovalOptions(req),
      keymap: customKeymap,
      headerMaxRows: 6,
      onOpenFullscreen: () => {
        fullscreenOpened += 1;
      },
      theme,
    });
    const frame = renderPanel(panel, 80).rows.join('\n');
    const expectedKey = displayLabelChord('ctrl+g', process.platform);
    expect(frame).toContain(`[… 已省 `);
    expect(frame).toContain(` · ${expectedKey} 查看全部]`);

    // 移动高亮到第二行后按 ctrl+g 仍触发全屏且不关闭面板
    panel.handleEvent(key('down'));
    expect(panel.selectedIndex).toBe(1);
    panel.handleEvent({ kind: 'key', key: 'g', ctrl: true, alt: false, shift: false, meta: false, phase: 'press' });
    expect(fullscreenOpened).toBe(1);
    expect(panel.completion()).toBe('active');
  });

  it('R148(a)：带 origin 帧含「线程：x」bold + 空行、页脚含「o 查看线程」、o 触发 onOpenThread；无 origin 时无 o 提示且 o 层内终局', () => {
    const focused: string[] = [];
    const reqWithOrigin = {
      kind: 'exec' as const,
      command: 'ls',
      origin: { jobName: '代码审计', sessionId: 'child-session-99' },
      sourceLabel: '主任务 · 代码审计 [子代理]',
    };
    const panel = new ApprovalPanel({
      request: reqWithOrigin,
      options: buildApprovalOptions(reqWithOrigin),
      onOpenThread: (sid) => focused.push(sid),
      theme,
    });
    const { grid, rows } = renderPanel(panel, 80);
    const joined = rows.join('\n');
    expect(joined).toContain('线程：代码审计');
    expect(joined).toContain('会话：主任务 · 代码审计 [子代理]');
    expect(joined).toContain('o 查看线程');
    const threadRow = rows.findIndex((r) => r.includes('线程：代码审计'));
    expect(rows[threadRow + 1]).toBe(''); // 线程行后空行
    expect(grid.getCell(threadRow, 2 + 6)?.style?.bold).toBe(true); // 「线程：」后值 bold

    panel.handleEvent({ kind: 'text', text: 'o' });
    expect(focused).toEqual(['child-session-99']);

    // 无 origin 时：无 o 提示且 o 键层内终局不触发回调也不结算面板
    const noOriginFocused: string[] = [];
    const reqNoOrigin = { kind: 'exec' as const, command: 'ls' };
    const plainPanel = new ApprovalPanel({
      request: reqNoOrigin,
      options: buildApprovalOptions(reqNoOrigin),
      onOpenThread: (sid) => noOriginFocused.push(sid),
      theme,
    });
    const plainFrame = renderPanel(plainPanel, 80).rows.join('\n');
    expect(plainFrame).not.toContain('查看线程');
    expect(plainPanel.handleEvent({ kind: 'text', text: 'o' })).toBe(true);
    expect(noOriginFocused).toEqual([]);
    expect(plainPanel.completion()).toBe('active');
  });

  it('R148(a)：SelectPanel 与 ConfirmPanel 带 sourceLabel 时在问句下渲染「会话：<label>」bold + 空行', () => {
    const sel = new SelectPanel({
      title: '请选择环境',
      sourceLabel: '部署会话',
      options: [{ value: 'prod', label: '生产' }],
    });
    const selRender = renderPanel(sel, 50);
    expect(selRender.rows[0]).toBe('请选择环境');
    expect(selRender.rows[1]).toBe('会话：部署会话');
    expect(selRender.grid.getCell(1, 6)?.style?.bold).toBe(true);
    expect(selRender.rows[2]).toBe('');

    const conf = new ConfirmPanel({ message: '是否继续？', sourceLabel: '后端排查' });
    expect(conf.measure(50)).toBe(4);
    const confRender = renderPanel(conf, 50);
    expect(confRender.rows[0]).toBe('是否继续？');
    expect(confRender.rows[1]).toBe('会话：后端排查');
    expect(confRender.grid.getCell(1, 6)?.style?.bold).toBe(true);
    expect(confRender.rows[2]).toBe('');
    expect(confRender.rows[3]).toContain('enter/y 确认');
  });

  it('首轮冷读清偿 B-1：ApprovalPanel.setMaxHeight 扣 insetRows 且允许帽降至 1（truecolor mh=12/7 与 16 档 mh=5 无双折叠行、不覆写查看全部）', () => {
    const longCommand = Array.from({ length: 15 }, (_, i) => `echo line_${i + 1}`).join('\n');
    const req = { kind: 'exec' as const, command: longCommand };
    const options = buildApprovalOptions(req, 'bash echo');
    const tcTheme = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    const theme16 = resolveTheme(DARK_PALETTE, '16');

    const renderCapped = (panel: ApprovalPanel, width: number, mh: number): string => {
      panel.setMaxHeight(mh);
      const h = panel.measure(width);
      expect(h).toBeLessThanOrEqual(mh);
      const grid = new CellGrid(width, h);
      panel.render(grid, { row: 0, col: 0, width, height: h });
      return Array.from({ length: h }, (_, r) => readRow(grid, r, width)).join('\n');
    };

    // truecolor mh = 12：仅呈现 ApprovalHeader 自身折叠行，不出现 ListSelectionView 的通用 `[… N 行]` 叠罗汉
    const tc12 = renderCapped(new ApprovalPanel({ request: req, options, theme: tcTheme }), 80, 12);
    expect(tc12).toContain('要运行下面的命令吗？');
    expect(tc12).toContain('查看全部]');
    expect(tc12).not.toMatch(/\[… \d+ 行\]/u);

    // truecolor mh = 7：有效头高帽降至 1，解锁单行折叠「[… 已省 N 行 · <key> 查看全部]」，不被 `[… N 行]` 吞没
    const tc7 = renderCapped(new ApprovalPanel({ request: req, options, theme: tcTheme }), 80, 7);
    expect(tc7).toContain('查看全部]');
    expect(tc7).not.toMatch(/\[… \d+ 行\]/u);

    // 16 档（insetRows = 0）mh = 5：同理有效头高帽降至 1，保留查看全部提示不落通用裁切
    const c16 = renderCapped(new ApprovalPanel({ request: req, options, theme: theme16 }), 80, 5);
    expect(c16).toContain('查看全部]');
    expect(c16).not.toMatch(/\[… \d+ 行\]/u);
  });

  it('首轮冷读清偿 B-2：SelectPanel 含 \\t 窄宽渲染按行内相对列展开不吞字不产孤立省略号', () => {
    const panel = new SelectPanel({
      title: '中文标题\t制表符',
      options: [{ value: 'a', label: '甲' }],
      theme: resolveTheme(DARK_PALETTE, '16'),
    });
    const { rows } = renderPanel(panel, 2);
    const titleSlice = rows.slice(0, 8);
    expect(titleSlice).toContain('中');
    expect(titleSlice).toContain('文');
    expect(titleSlice).toContain('标');
    expect(titleSlice).toContain('题');
    expect(titleSlice).toContain('制');
    expect(titleSlice).toContain('表');
    expect(titleSlice).toContain('符');
    expect(titleSlice.join('\n')).not.toContain('…');
  });

  it('首轮冷读清偿 C-1 + N3：ApprovalPanel 防 phase===repeat（不重复派发、不透传列表）、支持改绑 space 键、open-thread 置 done 防二次 onFinish', () => {
    let fullCount = 0;
    let threadCount = 0;
    let cancelQueueCount = 0;
    const req = {
      kind: 'exec' as const,
      command: 'ls',
      origin: { jobName: '审计', sessionId: 'child-1' },
    };
    const panel = new ApprovalPanel({
      request: req,
      options: buildApprovalOptions(req),
      onOpenFullscreen: () => {
        fullCount += 1;
      },
      onOpenThread: () => {
        threadCount += 1;
      },
      onCancelQueue: () => {
        cancelQueueCount += 1;
      },
      theme,
    });
    const finished: string[] = [];
    panel.onFinish = (v) => finished.push(v);

    // ctrl+a repeat 直接消费不触发 onOpenFullscreen，也不移动高亮
    expect(
      panel.handleEvent({
        kind: 'key',
        key: 'a',
        ctrl: true,
        alt: false,
        shift: false,
        meta: false,
        phase: 'repeat',
      }),
    ).toBe(true);
    expect(fullCount).toBe(0);
    expect(panel.selectedIndex).toBe(0);

    // o repeat 直接消费不触发 onOpenThread
    expect(
      panel.handleEvent({
        kind: 'key',
        key: 'o',
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
        phase: 'repeat',
      }),
    ).toBe(true);
    expect(threadCount).toBe(0);

    // escape repeat 直接消费不触发 onCancelQueue 也不取消面板
    expect(
      panel.handleEvent({
        kind: 'key',
        key: 'escape',
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
        phase: 'repeat',
      }),
    ).toBe(true);
    expect(cancelQueueCount).toBe(0);
    expect(panel.completion()).toBe('active');
    expect(finished).toEqual([]);

    // N3：press o 触发 onOpenThread 后置 done=true，裸组件再收 enter 不二次触发 onFinish
    expect(panel.handleEvent({ kind: 'text', text: 'o' })).toBe(true);
    expect(threadCount).toBe(1);
    expect(panel.handleEvent(key('enter'))).toBe(true);
    expect(finished).toEqual([]);

    // 改绑 approval.open-fullscreen 为 space / spacebar：text 轨 ' ' 与 key 轨 ' ' / 'space' 均触发，repeat 不触发
    let spaceFull = 0;
    const spaceKeymap = new Keymap({ 'approval.open-fullscreen': 'space' });
    const spacePanel = new ApprovalPanel({
      request: { kind: 'exec', command: 'ls' },
      options: buildApprovalOptions({ kind: 'exec', command: 'ls' }),
      keymap: spaceKeymap,
      onOpenFullscreen: () => {
        spaceFull += 1;
      },
      theme,
    });
    expect(spacePanel.handleEvent({ kind: 'text', text: ' ' })).toBe(true);
    expect(spaceFull).toBe(1);
    expect(
      spacePanel.handleEvent({
        kind: 'key',
        key: ' ',
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
        phase: 'press',
      }),
    ).toBe(true);
    expect(spaceFull).toBe(2);
    expect(
      spacePanel.handleEvent({
        kind: 'key',
        key: 'space',
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
        phase: 'press',
      }),
    ).toBe(true);
    expect(spaceFull).toBe(3);
    expect(
      spacePanel.handleEvent({
        kind: 'key',
        key: ' ',
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
        phase: 'repeat',
      }),
    ).toBe(true);
    expect(spaceFull).toBe(3);
  });

  it('首轮冷读清偿 C-2：wrapHeaderLine 按嵌入 \\n 分段，多行 question / reason / sourceLabel 渲染不粘连', () => {
    const req = {
      kind: 'exec' as const,
      question: '第一行问句\n第二行问句',
      reason: '理由甲\n理由乙',
      sourceLabel: '会话A\n会话B',
      command: 'echo ok',
    };
    const panel = new ApprovalPanel({
      request: req,
      options: buildApprovalOptions(req),
      headerMaxRows: 20,
      theme,
    });
    const { rows } = renderPanel(panel, 80);
    const joined = rows.join('\n');
    expect(joined).not.toContain('第一行问句第二行问句');
    expect(joined).not.toContain('理由甲理由乙');
    expect(joined).not.toContain('会话A会话B');
    expect(rows.some((r) => r.includes('第一行问句') && !r.includes('第二行问句'))).toBe(true);
    expect(rows.some((r) => r.includes('第二行问句') && !r.includes('第一行问句'))).toBe(true);
    expect(rows.some((r) => r.includes('理由：理由甲') && !r.includes('理由乙'))).toBe(true);
    expect(rows.some((r) => r.includes('理由乙') && !r.includes('理由甲'))).toBe(true);
    expect(rows.some((r) => r.includes('会话：会话A') && !r.includes('会话B'))).toBe(true);
    expect(rows.some((r) => r.includes('会话B') && !r.includes('会话A'))).toBe(true);
  });
});
