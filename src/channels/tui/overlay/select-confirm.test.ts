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
 */
import { describe, expect, it, vi } from 'vitest';
import { CellGrid, truncateToWidth } from '../../engine/index.js';
import { OverlayStack } from './overlay.js';
import { ConfirmPanel, SELECT_CANCELLED, SelectPanel } from './select-confirm.js';
import { DARK_PALETTE, resolveTheme } from '../theme/index.js';

/** 读回一行（未写格按空格、宽字素续格空串——trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) {
    const cell = grid.getCell(row, col);
    out += cell ? cell.grapheme : ' ';
  }
  return out.trimEnd();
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
  it('极长 hint 按预算 … 截断右对齐——label 完整不被覆写（修前 hint 从行首覆写整行、label 劈半红）', () => {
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
    const grid = new CellGrid(80, 5);
    panel.render(grid, { row: 0, col: 0, width: 80, height: 5 });
    const row3 = readRow(grid, 3, 80); // 「总是批准」行
    // label 完整在场（修前：hint 起列 -22，余 80 列从行首覆写——前缀与 label 全灭）
    expect(row3.startsWith('  总是批准')).toBe(true);
    // hint … 省略形收尾且按预算帽：leftReserve = min(10, 40) = 10 → rightBudget = 69
    expect(row3.endsWith('…')).toBe(true);
    const expectedHint = `${truncateToWidth(longHint, 68)}…`; // 69 列截断形
    expect(row3).toBe(`  总是批准 ${expectedHint}`);
  });

  it('label 极长以右段实占余宽为帽 … 收口（修前裸裁到缓冲界红）', () => {
    const panel = new SelectPanel({ options: [{ value: 'x', label: 'a'.repeat(70), hint: 'h' }] });
    const grid = new CellGrid(30, 1);
    panel.render(grid, { row: 0, col: 0, width: 30, height: 1 });
    // item 0 恒选中 → 前缀 `› `（R29/spec-12 翻档——› 沟槽回归，仍占 2 列，
    // 列算不变）；
    // leftReserve = min(72, 15) = 15 → rightBudget = 30-1-15 = 14（hint 'h' 适装）
    // maxLeft = 30 - 1 - 1 = 28 → label 段 = 缩进 + 'a'×25 + '…'（28 列）+ 间隔 1 + 'h'
    expect(readRow(grid, 0, 30)).toBe(`› ${'a'.repeat(25)}… h`);
  });

  it('title 超宽 … 截断（修前裸裁到缓冲界——写目标身份段静默丢失红）', () => {
    const title = `⚙ write：${'很长的写目标说明'.repeat(8)}`; // 9 + 128 = 137 列——远超 40 列
    const panel = new SelectPanel({ title, options: [{ value: 'a', label: '甲' }] });
    const grid = new CellGrid(40, 2);
    panel.render(grid, { row: 0, col: 0, width: 40, height: 2 });
    expect(readRow(grid, 0, 40)).toBe(`${truncateToWidth(title, 39)}…`);
  });

  it('短内容适装零扰动（预算律不改变既有适装形——回归面）', () => {
    const panel = new SelectPanel({
      title: '标题',
      options: [
        { value: 'a', label: '选项甲', hint: 'hint-a' },
        { value: 'b', label: '选项乙' },
      ],
    });
    const grid = new CellGrid(24, 4);
    panel.render(grid, { row: 0, col: 0, width: 24, height: 4 });
    expect(readRow(grid, 0, 24)).toBe('标题');
    expect(readRow(grid, 1, 24)).toBe('› 选项甲          hint-a'); // R29/spec-12：选中行 › 沟槽
    expect(readRow(grid, 2, 24)).toBe('  选项乙');
  });

  it('极窄窗（宽 2）预算 0 丢右段：hint 不放行原宽（单源收紧位——私拷贝放行原宽右对齐起列为负、尾段从行首覆写行内容红）', () => {
    // 宽 2：left = '› approve'（9 列）→ leftReserve = min(9, 1) = 1 →
    // rightBudget = 2 - 1 - 1 = 0——单源 row-segments 收紧为丢弃右段
    // （预算 0 = 无位可放），行内只剩左段按帽 2 … 收口（R29/spec-12：'›…'——
    // 选中行沟槽符占首格）
    const panel = new SelectPanel({ options: [{ value: 'a', label: 'approve', hint: 'hint-x' }] });
    const grid = new CellGrid(2, 1);
    panel.render(grid, { row: 0, col: 0, width: 2, height: 1 });
    expect(readRow(grid, 0, 2)).toBe('›…');
  });

  it('键面与预算律互不扰动（截断呈现不影响应答值）', () => {
    const panel = new SelectPanel({ options: [{ value: 'ok', label: '甲', hint: 'h'.repeat(200) }] });
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(key('enter'));
    expect(got).toEqual(['ok']);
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

  it('无帽注入恒满高（回归面——未接 renderFixed 的直用形零扰动）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(4) });
    expect(panel.measure(80)).toBe(5); // 标题 1 + 4 选项
  });

  it('帽内适装零窗口化（恒满高原样——指示行不出场）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(4) });
    panel.setMaxHeight(6); // 5 ≤ 6 适装
    expect(panel.measure(80)).toBe(5);
    const grid = new CellGrid(20, 5);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 5 });
    expect(readRow(grid, 1, 20)).toBe('› opt-0'); // 选中行 › 沟槽
    expect(readRow(grid, 4, 20)).toBe('  opt-3'); // 全集在场
  });

  it('超帽窗口化：窗行 + 底部指示行（首帧光标贴顶——顶部无指示）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(10) });
    panel.setMaxHeight(7); // full 11 > 7 → 窗行 = 7-1-2 = 4
    expect(panel.measure(80)).toBe(6); // 标题 1 + 窗 4 + 底指示 1（顶 0 隐藏无行）
    const grid = new CellGrid(20, 6);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 6 });
    expect(readRow(grid, 0, 20)).toBe('T');
    expect(readRow(grid, 1, 20)).toBe('› opt-0'); // 光标项窗首（居中钳 0）
    expect(readRow(grid, 4, 20)).toBe('  opt-3'); // 窗尾
    expect(readRow(grid, 5, 20)).toBe('↓ 6 更多'); // 窗外 6 项隐藏
  });

  it('光标居中跟随：移到中部——两侧指示行齐显（窗 = 光标 - 半窗）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(10) });
    panel.setMaxHeight(7);
    for (let k = 0; k < 5; k++) panel.handleEvent(key('down')); // activeIndex 5
    expect(panel.measure(80)).toBe(7); // 标题 + 双指示 + 窗 4
    const grid = new CellGrid(20, 7);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 7 });
    expect(readRow(grid, 1, 20)).toBe('↑ 3 更多'); // start = 5-2 = 3
    expect(readRow(grid, 4, 20)).toBe('› opt-5'); // 居中可视（选中行 ›）
    expect(readRow(grid, 6, 20)).toBe('↓ 3 更多');
  });

  it('末项沉底：底部指示消失、顶部指示在场（activeIndex 仍在全集——wrap 后值不漂）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(10) });
    panel.setMaxHeight(7);
    for (let k = 0; k < 9; k++) panel.handleEvent(key('down')); // activeIndex 9（末项）
    expect(panel.measure(80)).toBe(6); // 标题 + 顶指示 + 窗 4（底 0 隐藏）
    const grid = new CellGrid(20, 6);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 6 });
    expect(readRow(grid, 1, 20)).toBe('↑ 6 更多'); // start = 6（沉底钳）
    expect(readRow(grid, 5, 20)).toBe('› opt-9'); // 末项窗尾可视（选中行 ›）
  });

  it('退化小帽防御：measure 恒 ≤ 帽、render 区域界内不越写（不抛不丢格）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(10) });
    panel.setMaxHeight(2); // 窗行下限 1 兜底——量高钳帽
    expect(panel.measure(80)).toBeLessThanOrEqual(2);
    const grid = new CellGrid(20, 2);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 2 });
    expect(readRow(grid, 0, 20)).toBe('T'); // 标题优先在场
    expect(readRow(grid, 1, 20)).toBe('› opt-0'); // 光标行保底可视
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

  it('pagedown/pageup 按窗口化页幅移动（页幅 = 取景窗行数——view() 单源）', () => {
    const panel = new SelectPanel({ title: 'T', options: opts(10) });
    panel.setMaxHeight(7); // 窗行 = 7 - 1（标题）- 2（指示行）= 4
    const got: string[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(key('pagedown')); // 0 → 4（恰一窗）
    panel.handleEvent(key('enter'));
    expect(got).toEqual(['v4']); // 修前：pagedown 不动作——仍在 v0 红
    const panel2 = new SelectPanel({ title: 'T', options: opts(10) });
    panel2.setMaxHeight(7);
    const got2: string[] = [];
    panel2.onFinish = (v) => got2.push(v);
    panel2.handleEvent(key('end'));
    panel2.handleEvent(key('pageup')); // 9 → 5（回退一窗）
    panel2.handleEvent(key('enter'));
    expect(got2).toEqual(['v5']); // 修前：pageup 不动作——仍在 v9 红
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
    expect(panel.measure(80)).toBe(6); // 标题 + 顶指示 + 窗 4（底 0 隐藏——fx2-B 末项沉底同形）
    const grid = new CellGrid(20, 6);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 6 });
    expect(readRow(grid, 1, 20)).toBe('↑ 6 更多'); // 顶指示（窗外 6 项）
    expect(readRow(grid, 5, 20)).toBe('› opt-9'); // 末项窗尾可视（居中钳沉底）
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
    const grid = new CellGrid(20, 2);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 2 });
    // 选中行（行 0）：前缀 `› `（修前红：首格空格——R-6 弃符形）；label 格 bg = 填充、
    // fg = 深藏青可读色（非 accent）、bold、无 inverse
    expect(grid.getCell(0, 0)?.grapheme).toBe('›');
    expect(grid.getCell(0, 1)?.grapheme).toBe(' ');
    expect(readRow(grid, 0, 20)).toBe('› 选项甲      hint-a'); // CJK 选项甲宽 6：› 2 + 6 + 间隔 6 + hint 6 = 20
    expect(grid.getCell(0, 2)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(0, 2)?.style?.fg).toBe('#00002e');
    expect(grid.getCell(0, 2)?.style?.bold).toBe(true);
    expect(grid.getCell(0, 2)?.style?.inverse).toBeUndefined();
    // 整行填充：label 与 hint 之间的空格格、hint 尾部到区域右缘的空格格均携 bg
    for (let c = 0; c < 20; c++) expect(grid.getCell(0, c)?.style?.bg).toBe(tc.selectionBg);
    // 次级段（hint）：同底、去 dim、不 bold（次级描述段维持其字重）
    const hintCol = 20 - 'hint-a'.length;
    expect(grid.getCell(0, hintCol)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(0, hintCol)?.style?.bold).toBeUndefined();
    expect(grid.getCell(0, hintCol)?.style?.dim).toBeUndefined();
    // 未选中行（行 1）：两空格缩进、默认前景、无 bg、hint dim
    expect(readRow(grid, 1, 20)).toBe('  选项乙      hint-b');
    expect(grid.getCell(1, 0)?.grapheme).toBe(' ');
    expect(grid.getCell(1, 2)?.style?.fg).toBeUndefined();
    expect(grid.getCell(1, 2)?.style?.bold).toBeUndefined();
    expect(grid.getCell(1, 2)?.style?.bg).toBeUndefined();
    expect(grid.getCell(1, 20 - 'hint-b'.length)?.style?.dim).toBe(true);
  });

  it('回退档（16 档缺省主题）：`› ` 前缀 + inverse + bold 整行、无 bg', () => {
    const panel = new SelectPanel({ options }); // 缺省 = DEFAULT_THEME（16 档——selectionBg 缺席）
    const grid = new CellGrid(20, 2);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 2 });
    expect(grid.getCell(0, 0)?.grapheme).toBe('›');
    expect(grid.getCell(0, 2)?.style?.inverse).toBe(true);
    expect(grid.getCell(0, 2)?.style?.bold).toBe(true);
    expect(grid.getCell(0, 2)?.style?.bg).toBeUndefined();
    // 整行反显到区域右缘：label 与 hint 之间的尾垫格（col 8-13）inverse + bold；
    // hint 段恰抵右缘（col 14-19）inverse 不 bold（次级段维持字重）
    for (let c = 8; c <= 13; c++) {
      expect(grid.getCell(0, c)?.style?.inverse).toBe(true);
      expect(grid.getCell(0, c)?.style?.bold).toBe(true);
    }
    expect(grid.getCell(0, 19)?.style?.inverse).toBe(true);
    // 次级段 inverse 不 bold
    expect(grid.getCell(0, 14)?.style?.inverse).toBe(true);
    expect(grid.getCell(0, 14)?.style?.bold).toBeUndefined();
    expect(grid.getCell(0, 19)?.style?.bold).toBeUndefined();
    // 未选中行不受扰
    expect(grid.getCell(1, 2)?.style?.inverse).toBeUndefined();
  });

  it('窄宽截断行仍整行填充：label … 收口后尾段补齐到区域右缘', () => {
    const panel = new SelectPanel({
      theme: tcFlat,
      options: [{ value: 'a', label: '很长的选项标签文字很长很长' }],
    });
    const grid = new CellGrid(8, 1);
    panel.render(grid, { row: 0, col: 0, width: 8, height: 1 });
    // 修前红：fitRowSegments 只产 … 收口文本段（宽 < 8），尾段不铺——bg 只覆盖文本格
    for (let c = 0; c < 8; c++) expect(grid.getCell(0, c)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(0, 0)?.grapheme).toBe('›');
    expect(readRow(grid, 0, 8).endsWith('…')).toBe(true);
  });

  it('surface 在场：填充只铺 inset 内容宽 [col0, col0+width)——inset 边带维持 userMessageBg', () => {
    const panel = new SelectPanel({ title: 'T', theme: tc, options: [{ value: 'a', label: '选项甲' }] });
    const grid = new CellGrid(20, 5);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 5 });
    // 选中行 = row 2（inset 顶 1 + 标题 1）：内容区 col 2..17 填充、col 0-1 / 18-19 维持 surface
    expect(readRow(grid, 2, 20)).toBe('  › 选项甲');
    for (let c = 2; c < 18; c++) expect(grid.getCell(2, c)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(2, 0)?.style?.bg).toBe(tc.userMessageBg);
    expect(grid.getCell(2, 19)?.style?.bg).toBe(tc.userMessageBg);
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
    // 修前红位：measure = 3（无 surface 概念）；翻档后 = 标题 1 + 选项 2 + inset 2
    expect(panel.measure(80)).toBe(5);
    const grid = new CellGrid(20, 5);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 5 });
    // 铺底格携 userMessageBg（顶 inset 行也是底色块成员）
    expect(grid.getCell(0, 0)?.style?.bg).toBe(tc.userMessageBg);
    expect(grid.getCell(4, 19)?.style?.bg).toBe(tc.userMessageBg);
    // 内容原点内收：标题在 row 1 / col 2（非 row 0 / col 0——修前红位）
    expect(grid.getCell(1, 2)?.grapheme).toBe('T');
    expect(grid.getCell(0, 2)?.grapheme).toBe(' '); // 顶 inset 行无内容
    // 选项行随 inset 下移：row 2/3、行头 = inset 左 2 + 前缀缩进 2（共 4 空格头）
    expect(readRow(grid, 2, 20)).toBe('  › 选项甲'); // 选中行：inset 左 2 + › 沟槽
    expect(readRow(grid, 3, 20)).toBe('    选项乙'); // 未选中：inset 左 2 + 两空格
  });

  it('userMessageBg 缺席诚实回退：无底色无 inset——量高与内容原点维持现状形（16 档天然缺席腿）', () => {
    const panel = new SelectPanel({
      title: 'T',
      options: [{ value: 'a', label: '选项甲' }],
    }); // 缺省 theme = DEFAULT_THEME（16 档降采——userMessageBg 缺席）
    expect(panel.measure(80)).toBe(2); // 标题 1 + 选项 1（无 inset 加行）
    const grid = new CellGrid(20, 2);
    panel.render(grid, { row: 0, col: 0, width: 20, height: 2 });
    expect(grid.getCell(0, 0)?.grapheme).toBe('T'); // 标题在原点
    expect(grid.getCell(0, 0)?.style?.bg).toBeUndefined(); // 无底色铺底
    expect(readRow(grid, 1, 20)).toBe('› 选项甲'); // 选中行 › 沟槽
  });

  it('surface 在场窗口化：inset 行计入帽扣减（帽内自洽——固定区总高不因 surface 超帽）', () => {
    const opts = Array.from({ length: 10 }, (_, i) => ({ value: `v${i}`, label: `opt-${i}` }));
    const panel = new SelectPanel({ title: 'T', theme: tc, options: opts });
    panel.setMaxHeight(9); // full = 1+10+2 = 13 > 9 → 窗行 = 9-1-2-2 = 4
    expect(panel.measure(80)).toBe(8); // 标题 1 + 顶指示 1 + 窗 4 + 底指示 1 + inset 2（首帧贴顶无顶指示则 7——见下断言形）
    const grid = new CellGrid(20, panel.measure(80));
    panel.render(grid, { row: 0, col: 0, width: 20, height: panel.measure(80) });
    // 窗口化内容序：inset(row0) → 标题(row1) → 选项窗(row2-5，首帧贴顶无顶
    // 指示) → 底指示(row6) → 底 inset(row7)；行头 = inset 左 2 + 前缀缩进 2
    expect(readRow(grid, 2, 20)).toBe('  › opt-0'); // 首窗项（选中行 inset 左 2 + ›）
    expect(readRow(grid, 6, 20)).toBe('  ↓ 6 更多'); // 底指示（inset 下移后随行）
    expect(grid.getCell(7, 19)?.style?.bg).toBe(tc.userMessageBg); // 底 inset 行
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
    expect(panel.measure(80)).toBe(12); // 纯导航零结构变化（量高不变）
    panel.handleEvent(mod('f', { ctrl: true })); // 翻页下（未窗口化：页 = 全集 12 → 钳末）
    panel.handleEvent(key('enter'));
    expect(got).toEqual(['v11']);
    const panel2 = new SelectPanel({ options: many });
    const got2: string[] = [];
    panel2.onFinish = (v) => got2.push(v);
    panel2.handleEvent(key('end'));
    panel2.handleEvent(mod('b', { ctrl: true })); // 翻页上（钳首）
    panel2.handleEvent(key('enter'));
    expect(got2).toEqual(['v0']);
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
