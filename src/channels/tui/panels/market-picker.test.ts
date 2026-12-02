/**
 * /marketplace 插件市场选装副屏件测试（03 §9.6 mp-5 TUI 选装面）：条目呈现
 * （已装徽标/detail 右对齐/长描述整字截断）、键面（移动/翻页/home/end、
 * enter 选定先收副屏再回调 + 未装/已装动作分叉、u 未装指路/已装换装、r 刷新
 * 驻留不收屏 + **空态可达**〔修前红位：文案双处指路 r 而键被 rows 闸拦死——
 * host refresh 不依赖行集〕、busy 三键锁 fail-loud + actions 零调用、q 双轨/
 * esc/Ctrl+C/Ctrl+D 退出族）、**滚轮消费**（wheel ±3 行视口滚动 + 光标随视口
 * ——ScrollView 族内一致；busy/空表零动作）、u/r 双轨单源词法锁（dispatchLetter
 * 单源——编舞零手抄）、渲染面（busy 底行/results 结算块/空态两分文案由 host 注入）、
 * 渲染帧零控制字节（grid 零控制字节律——注入已消毒形再锁一道边界）、可变模型
 * host 拥有（每帧现读——busy 置位后渲染随动）。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { InputEvent, KeyEvent, MouseEvent } from '../../engine/index.js';
import { CellGrid } from '../../engine/index.js';
import { MarketPicker } from './market-picker.js';
import type { MarketEntryRow, MarketPanelActions, MarketPanelModel, MarketPickerOptions } from './market-picker.js';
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

/** mouse 事件便捷构造（滚轮以 press 相为主——终端只报此相；scroll-view 同形） */
const m = (
  button: 'left' | 'middle' | 'right' | 'wheel-up' | 'wheel-down',
  phase: 'press' | 'motion' | 'release' = 'press',
): MouseEvent => ({ kind: 'mouse', button, phase, col: 0, row: 0, ctrl: false, alt: false, shift: false, meta: false });

/**
 * 条目夹具：两源三目（同名条目两源并呈 + 已装徽标一枚 + 长描述截断料）。
 * 文本即已消毒形（消毒锁在 host 侧 face——面板只收纯文本）。
 */
const ROWS: readonly MarketEntryRow[] = [
  { id: 'hello@alpha', name: 'hello', version: '1.0.0', market: 'alpha', description: '问好插件', installed: true },
  { id: 'hello@beta', name: 'hello', version: '2.0.0', market: 'beta', installed: false },
  {
    id: 'long-desc@alpha',
    name: 'long-desc',
    version: '0.3.0',
    market: 'alpha',
    description: '这是一个非常长的描述文本用于截断断言——整字截断不撕开宽字符',
    installed: false,
  },
];

/** 可变模型夹具（host 拥有形——面板每帧现读的可变对象） */
function makeModel(overrides: Partial<MarketPanelModel> = {}): MarketPanelModel {
  return { rows: ROWS, tail: [], results: [], busyLabel: null, ...overrides };
}

/** 读回一行（trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
  return out.trimEnd();
}

/** 渲染一帧（按面板量高满高） */
function paint(picker: MarketPicker, width = 72): CellGrid {
  const grid = new CellGrid(width, picker.measure(width));
  picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
  return grid;
}

function makePicker(overrides: Partial<MarketPickerOptions> & { model?: MarketPanelModel } = {}) {
  const actions: MarketPanelActions = { install: vi.fn(), uninstall: vi.fn(), upgrade: vi.fn(), refresh: vi.fn() };
  const notifyWarn = vi.fn();
  const requestRepaint = vi.fn();
  const onExit = vi.fn();
  const model = overrides.model ?? makeModel();
  const picker = new MarketPicker({
    model,
    actions,
    notifyWarn,
    requestRepaint,
    onExit,
    sessionId: 'sess-abcdef1234567890',
    ...overrides,
  });
  return { picker, model, actions, notifyWarn, requestRepaint, onExit };
}

describe('MarketPicker 呈现', () => {
  it('头行计数（条目数 + 源数）+ 条目行（name@market + 已装徽标 + detail 右段）+ 底行键面', () => {
    const { picker } = makePicker();
    const width = 72;
    const grid = paint(picker, width);
    expect(readRow(grid, 0, width)).toBe('◆ 插件市场 · 3 条目（2 源）');
    const row1 = readRow(grid, 1, width);
    expect(row1.startsWith('›')).toBe(true); // 光标在首行
    expect(row1).toContain('hello@alpha');
    expect(row1).toContain('已装'); // 已装徽标
    expect(row1).toContain('问好插件'); // description 进 detail 段
    expect(row1).toContain('1.0.0'); // version 进 detail 段
    expect(readRow(grid, 2, width)).not.toContain('已装'); // 未装条目无徽标
    expect(readRow(grid, grid.rows - 1, width)).toContain('r 刷新');
  });

  it('窄窗非条目行 … 收口（wf_3c8b00b8 组δ X-5 补漏）：头行/尾行区/busy 行/键面底行硬截断封堵（修前红）', () => {
    // 修前：头行/busy 行/键面底行 raw writeText 直写、尾行区 truncateToWidth
    // 裸截断无省略号——窄窗行尾硬截断无提示（条目行走 fitRowSegments 有 …）
    const { picker } = makePicker({
      model: makeModel({
        rows: [],
        tail: ['尾行区长文案——skipped 与刷新结局窄窗须 … 收口呈现'],
        busyLabel: '装机在飞中（marketplace install hello@alpha）',
      }),
    });
    const width = 14;
    const grid = new CellGrid(width, 4); // 头 + 尾行区 + busy + 键面（零条目）
    picker.render(grid, { row: 0, col: 0, width, height: 4 });
    expect(readRow(grid, 0, width).endsWith('…')).toBe(true); // 头行（修前红位）
    expect(readRow(grid, 1, width).endsWith('…')).toBe(true); // 尾行区 … 升级（修前裸 truncate 无 …）
    expect(readRow(grid, 2, width).endsWith('…')).toBe(true); // busy 行
    expect(readRow(grid, 3, width).endsWith('…')).toBe(true); // 键面底行
  });

  it('空态两分：零源 vs 源在册零条目——两文案由 host 拼进 tail，面板原样呈现不判', () => {
    const zeroSource = makePicker({
      model: makeModel({ rows: [], tail: ['无市场源——CLI `berry marketplace add <source>` 添加（源管理留 CLI）'] }),
    });
    const g1 = paint(zeroSource.picker);
    expect(readRow(g1, 0, 72)).toBe('◆ 插件市场 · 0 条目（0 源）');
    expect(readRow(g1, 1, 72)).toContain('无市场源');
    const emptyCatalog = makePicker({ model: makeModel({ rows: [], tail: ['源已添加但没有条目——按 r 刷新重取'] }) });
    const g2 = paint(emptyCatalog.picker);
    expect(readRow(g2, 1, 72)).toContain('源已添加但没有条目');
  });

  it('tail（skipped 原因/刷新结局）与 results（结算回执全文）逐行进尾行区', () => {
    const { picker } = makePicker({
      model: makeModel({
        tail: ['beta 跳过：缓存缺席', '已刷新：alpha（2 条目）'],
        results: ['装机完成 hello@alpha', '装机 ≠ 启用——启用走 /plugins mount hello'],
      }),
    });
    const grid = paint(picker);
    const text = Array.from({ length: grid.rows }, (_, i) => readRow(grid, i, 72)).join('\n');
    expect(text).toContain('beta 跳过：缓存缺席');
    expect(text).toContain('已刷新：alpha');
    expect(text).toContain('装机完成 hello@alpha');
    // 尾行区在条目行之后（tail 行号 > 末条目行号）
    const lines = text.split('\n');
    const lastEntry = lines.findIndex((l) => l.includes('long-desc@alpha'));
    const resultLine = lines.findIndex((l) => l.includes('装机完成'));
    expect(resultLine).toBeGreaterThan(lastEntry);
  });

  it('busyLabel 非 null：底行 ⏳ 标注（条目行与尾行区之后、键面提示行之前）', () => {
    const { picker } = makePicker({ model: makeModel({ busyLabel: '装机在飞中（marketplace install hello@alpha）' }) });
    const grid = paint(picker);
    const lines = Array.from({ length: grid.rows }, (_, i) => readRow(grid, i, 72));
    const busyLine = lines.findIndex((l) => l.includes('⏳'));
    expect(busyLine).toBeGreaterThan(-1);
    expect(lines[busyLine]).toContain('装机在飞中');
    // 结构位：busy 行在 results 区之后、键面提示行（末行）之前
    expect(busyLine).toBe(grid.rows - 2);
  });

  it('可变模型 host 拥有：同一面板实例两次渲染现读不同 busy 态（非构造快照）', () => {
    const model = makeModel({ busyLabel: null });
    const { picker } = makePicker({ model });
    const g1 = paint(picker);
    const t1 = Array.from({ length: g1.rows }, (_, i) => readRow(g1, i, 72)).join('\n');
    expect(t1).not.toContain('⏳');
    // host 侧置位（可变对象字段替换——面板每帧现读）
    (model as { busyLabel: string | null }).busyLabel = '市场刷新在飞中（marketplace update）';
    const g2 = paint(picker);
    const t2 = Array.from({ length: g2.rows }, (_, i) => readRow(g2, i, 72)).join('\n');
    expect(t2).toContain('⏳ 市场刷新在飞中');
  });

  it('宽字符/长描述整字截断：detail 右段不撕宽字符（… 截断形），左段不越右段', () => {
    const width = 40; // 窄窗逼出截断
    const { picker } = makePicker();
    const grid = paint(picker, width);
    const row3 = readRow(grid, 3, width);
    expect(row3.length).toBeLessThanOrEqual(width);
    // 截断后行内不含被撕开的半字符（grapheme 级写入——readRow 输出均为完整字素）
    expect(row3).toContain('…');
  });

  it('渲染帧零控制字节（grid 零控制字节律——注入已消毒 fixture 再锁一道边界）', () => {
    const sanitizedRows: readonly MarketEntryRow[] = [
      {
        id: 'evil@alpha',
        name: 'evil',
        version: '1.0 0', // 消毒后形：原 \x1b[31m 已剥为空格
        market: 'alpha',
        description: '伪行注入 红色', // 消毒后形：原换行与 ESC 已剥
        installed: false,
      },
    ];
    const { picker } = makePicker({ model: makeModel({ rows: sanitizedRows, tail: ['跳过：原因  消毒后形'] }) });
    const grid = paint(picker);
    // eslint-disable-next-line no-control-regex -- 零控制字节律恰是控制字符的执法断言位
    const ctrl = /[\x00-\x1f\x7f-\x9f]/;
    for (let row = 0; row < grid.rows; row++) {
      for (let col = 0; col < 72; col++) {
        const g = grid.getCell(row, col)?.grapheme ?? '';
        expect(ctrl.test(g), `控制字节漏入 grid（${row},${col}）：${JSON.stringify(g)}`).toBe(false);
      }
    }
  });
});

describe('MarketPicker 键面', () => {
  it('光标移动：down/up 单步环绕 + home/end 跳位（› 位随行——渲染面断言；挖掘 35 轮 B6）+ 光标变更请求重画', () => {
    const { picker, requestRepaint } = makePicker();
    const width = 72;
    expect(readRow(paint(picker, width), 1, width).startsWith('›')).toBe(true);
    picker.handleEvent(k('down'));
    expect(readRow(paint(picker, width), 2, width).startsWith('›')).toBe(true);
    picker.handleEvent(k('end'));
    expect(readRow(paint(picker, width), 3, width).startsWith('›')).toBe(true);
    picker.handleEvent(k('down')); // 尾行再 down——单步环绕回首
    expect(readRow(paint(picker, width), 1, width).startsWith('›')).toBe(true);
    picker.handleEvent(k('up')); // 首行 up——单步环绕回尾
    expect(readRow(paint(picker, width), 3, width).startsWith('›')).toBe(true);
    // 副屏 Engine 输入后不自动重画——面板光标变更自请重画（程序化重画路）
    expect(requestRepaint.mock.calls.length).toBeGreaterThanOrEqual(4);
  });

  it('光标驱动滚动：光标滚出视口提窗（光标行恒可见）', () => {
    const { picker } = makePicker();
    const width = 72;
    const grid = new CellGrid(width, 4); // 头 + 1 行视口 + 尾行区/提示（矮窗）
    picker.render(grid, { row: 0, col: 0, width, height: 4 });
    expect(readRow(grid, 1, width)).toContain('hello@alpha'); // 首窗锚顶
    picker.handleEvent(k('end')); // 光标到尾——提窗
    const grid2 = new CellGrid(width, 4);
    picker.render(grid2, { row: 0, col: 0, width, height: 4 });
    // 提窗后体区两行 = 条目 1、2（hello@alpha 滚出、光标行 long-desc 在窗内可见）
    expect(readRow(grid2, 1, width)).not.toContain('hello@alpha');
    expect(readRow(grid2, 1, width)).toContain('hello@beta');
    expect(readRow(grid2, 2, width)).toContain('long-desc@alpha');
  });

  it('首渲染前击键的过深视口在 render 回写真实窗高后回拉（maxOffset 上界）', () => {
    // 修前红实证位：同 theme-picker 家族缺陷——首渲染前 end 以构造初值
    // viewportHeight=1 夹出 offset=2（真实窗高 2 的 maxOffset = 3-2 = 1），
    // render 回写后无上界分支原样保持——首行 long-desc、第二行空窗。
    const { picker } = makePicker();
    const width = 72;
    picker.handleEvent(k('end')); // 首渲染前击键（陈窗高夹深位）
    const grid = new CellGrid(width, 4); // 头 + 2 行视口 + 提示
    picker.render(grid, { row: 0, col: 0, width, height: 4 });
    expect(readRow(grid, 1, width)).toContain('hello@beta'); // 回拉后首行（offset=1）
    expect(readRow(grid, 2, width)).toContain('long-desc@alpha'); // 尾条目恰贴窗底
  });

  it('enter 未装条目：先收副屏再回调 install（同序律）', () => {
    const calls: string[] = [];
    const { picker } = makePicker({
      onExit: () => calls.push('exit'),
      actions: {
        install: (id) => calls.push(`install:${id}`),
        uninstall: vi.fn(),
        upgrade: vi.fn(),
        refresh: vi.fn(),
      },
    });
    picker.handleEvent(k('down')); // → hello@beta（未装）
    picker.handleEvent(k('enter'));
    expect(calls).toEqual(['exit', 'install:hello@beta']);
  });

  it('enter 已装条目：先收副屏再回调 uninstall', () => {
    const calls: string[] = [];
    const { picker } = makePicker({
      onExit: () => calls.push('exit'),
      actions: {
        install: vi.fn(),
        uninstall: (id) => calls.push(`uninstall:${id}`),
        upgrade: vi.fn(),
        refresh: vi.fn(),
      },
    });
    picker.handleEvent(k('enter')); // 首行 hello@alpha（已装）
    expect(calls).toEqual(['exit', 'uninstall:hello@alpha']);
  });

  it('u 已装条目：换装回调不收屏；u 未装条目：指路 warn 零回调（key 轨 + text 轨两形）', () => {
    const { picker, actions, notifyWarn } = makePicker();
    picker.handleEvent(k('u')); // 首行已装——upgrade 回调
    expect(actions.upgrade).toHaveBeenCalledWith('hello@alpha');
    expect(notifyWarn).not.toHaveBeenCalled();
    picker.handleEvent(k('down')); // → hello@beta（未装）
    picker.handleEvent(k('u'));
    expect(actions.upgrade).toHaveBeenCalledTimes(1); // 未装零回调
    expect(notifyWarn).toHaveBeenCalledTimes(1);
    expect(notifyWarn.mock.calls[0]![0]).toContain('enter 安装');
    // text 轨（kitty disambiguate 纯键打字走 text 事件）同语义
    picker.handleEvent(k('home'));
    picker.handleEvent({ kind: 'text', text: 'u' } as InputEvent);
    expect(actions.upgrade).toHaveBeenCalledTimes(2);
  });

  it('r 刷新：回调不收屏（key 轨 + text 轨两形）', () => {
    const { picker, actions, onExit } = makePicker();
    picker.handleEvent(k('r'));
    expect(actions.refresh).toHaveBeenCalledTimes(1);
    picker.handleEvent({ kind: 'text', text: 'r' } as InputEvent);
    expect(actions.refresh).toHaveBeenCalledTimes(2);
    expect(onExit).not.toHaveBeenCalled(); // 刷新驻留不收屏
  });

  it('空态 r 刷新可达（修前红）：源在册零条目形——键面提示行与 host 空态文案双处指路 r，两轨均触达 refresh；busy 锁保留', () => {
    const { picker, actions, onExit } = makePicker({ model: makeModel({ rows: [] }) });
    picker.handleEvent(k('r')); // key 轨
    expect(actions.refresh).toHaveBeenCalledTimes(1); // 修前红：key 轨 r 闸在 rows.length>0 总闸内——零回调
    picker.handleEvent({ kind: 'text', text: 'r' } as InputEvent); // kitty text 轨
    expect(actions.refresh).toHaveBeenCalledTimes(2); // 修前红：text 轨 r 同条件静默吞
    expect(onExit).not.toHaveBeenCalled(); // 刷新驻留不收屏
    // busy 锁保留：空表 busy 期 r 两轨 fail-loud 零回调（busy 与 rows 两闸分立）
    const busy = makePicker({ model: makeModel({ rows: [], busyLabel: '市场刷新在飞中（marketplace update）' }) });
    busy.picker.handleEvent(k('r'));
    busy.picker.handleEvent({ kind: 'text', text: 'r' } as InputEvent);
    expect(busy.actions.refresh).not.toHaveBeenCalled();
    expect(busy.notifyWarn).toHaveBeenCalledTimes(2);
    for (const call of busy.notifyWarn.mock.calls) {
      expect(call[0]).toContain('操作进行中，完成后可重试'); // busyLabel 原文嵌入（fail-loud 不猜语义）
    }
  });

  it('busy 锁键：enter/u/r 三键 fail-loud warn + actions 零调用（key 轨与 text 轨全形）', () => {
    const { picker, actions, notifyWarn } = makePicker({
      model: makeModel({ busyLabel: '装机在飞中（marketplace install hello@alpha）' }),
    });
    picker.handleEvent(k('enter'));
    picker.handleEvent(k('u'));
    picker.handleEvent(k('r'));
    picker.handleEvent({ kind: 'text', text: 'u' } as InputEvent);
    picker.handleEvent({ kind: 'text', text: 'r' } as InputEvent);
    expect(actions.install).not.toHaveBeenCalled();
    expect(actions.uninstall).not.toHaveBeenCalled();
    expect(actions.upgrade).not.toHaveBeenCalled();
    expect(actions.refresh).not.toHaveBeenCalled();
    // 五次锁键五次 warn，文案含 busyLabel 原文（fail-loud 呈现不猜语义）
    expect(notifyWarn).toHaveBeenCalledTimes(5);
    for (const call of notifyWarn.mock.calls) {
      expect(call[0]).toContain('装机在飞中');
      expect(call[0]).toContain('操作进行中，完成后可重试');
    }
  });

  it('q 退出（key 轨 + text 轨两形）——闭锁单次', () => {
    const { picker, onExit } = makePicker();
    expect(picker.handleEvent(k('q'))).toBe(true);
    expect(onExit).toHaveBeenCalledTimes(1);
    picker.handleEvent({ kind: 'text', text: 'q' } as InputEvent);
    expect(onExit).toHaveBeenCalledTimes(1); // 闭锁
  });

  it('Esc 同 q 退出', () => {
    const { picker, onExit } = makePicker();
    picker.handleEvent(k('escape'));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('Ctrl+C = 退出选择器不打断（R26 选择器族——退出选择器回原会话、不打断在飞 run（codex resume_picker.rs:1669-1676 Ctrl+C → Exit；修前红锚：onInterrupt 打断且留屏））', () => {
    const onInterrupt = vi.fn();
    const { picker, onExit } = makePicker({ onInterrupt });
    picker.handleEvent(k('c', { ctrl: true }));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onInterrupt).not.toHaveBeenCalled();
  });

  it('Ctrl+D = 先收副屏再转退出柄（两柄都到、序 = exit 先）', () => {
    const calls: string[] = [];
    const { picker } = makePicker({
      onExit: () => calls.push('exit'),
      onQuit: () => calls.push('quit'),
    });
    picker.handleEvent(k('d', { ctrl: true }));
    expect(calls).toEqual(['exit', 'quit']);
  });

  it('未消费键终局吞（模态独占）；空表形移动/enter 零动作、r 可达 refresh（翻档）、q 照常', () => {
    const { picker, actions, onExit } = makePicker({ model: makeModel({ rows: [] }) });
    expect(picker.handleEvent(k('x'))).toBe(true);
    picker.handleEvent(k('down'));
    picker.handleEvent(k('enter'));
    expect(actions.install).not.toHaveBeenCalled();
    expect(actions.refresh).not.toHaveBeenCalled(); // 移动/enter 在 r 之前零动作
    picker.handleEvent(k('r'));
    expect(actions.refresh).toHaveBeenCalledTimes(1); // 翻档断言（原「r 零动作」）：空态文案双处指路 r——键必达（host refresh 不依赖 rows）
    picker.handleEvent(k('q'));
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});

describe('MarketPicker 模型换血缩行防御（光标随行集夹取）', () => {
  /**
   * host rebuildRows 换血同形：字段替换式变更行集（marketplace-tui-face.ts
   * `this.model.rows = rows` 同形——host 侧变更不经面板任何夹取路径）。
   */
  const shrink = (model: MarketPanelModel, rows: readonly MarketEntryRow[]): void => {
    (model as { rows: readonly MarketEntryRow[] }).rows = rows;
  };

  it('换血缩行后 enter：光标夹取入新集不抛 TypeError，动作按新集条目分派（修前红）', () => {
    const { picker, model, actions, onExit } = makePicker();
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down')); // 光标 → 2（long-desc）
    shrink(model, [ROWS[0]!]); // r 刷新换血：3 行 → 1 行（越界形 1 ≤ 新行长 ≤ cursor）
    // 修前：rows[2] 为 undefined → 读 chosen.installed 抛 TypeError（生产链 stdin
    // data listener 内无人接 → uncaughtException 整进程退出——finding 主张坏形）
    expect(() => picker.handleEvent(k('enter'))).not.toThrow();
    expect(onExit).toHaveBeenCalledTimes(1); // 选定照常先收屏
    expect(actions.uninstall).toHaveBeenCalledWith('hello@alpha'); // 夹取后命中新集首行（已装 → uninstall 分派）
  });

  it('换血缩行后 u 键两轨（key + kitty text）：同防御不抛 + 夹取后命中新集条目', () => {
    const keyLane = makePicker();
    keyLane.picker.handleEvent(k('down'));
    keyLane.picker.handleEvent(k('down'));
    shrink(keyLane.model, [ROWS[0]!]);
    expect(() => keyLane.picker.handleEvent(k('u'))).not.toThrow();
    expect(keyLane.actions.upgrade).toHaveBeenCalledWith('hello@alpha');
    const textLane = makePicker();
    textLane.picker.handleEvent(k('down'));
    textLane.picker.handleEvent(k('down'));
    shrink(textLane.model, [ROWS[0]!]);
    expect(() => textLane.picker.handleEvent({ kind: 'text', text: 'u' } as InputEvent)).not.toThrow();
    expect(textLane.actions.upgrade).toHaveBeenCalledWith('hello@alpha');
  });

  it('render 期光标夹取：换血缩行后光标标记 › 落在新集在位行（不再悬空）', () => {
    const { picker, model } = makePicker();
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down'));
    shrink(model, [ROWS[1]!]); // 缩到 1 行（未装条目）
    const width = 72;
    const grid = new CellGrid(width, picker.measure(width));
    expect(() => picker.render(grid, { row: 0, col: 0, width, height: grid.rows })).not.toThrow();
    expect(readRow(grid, 1, width).startsWith('›')).toBe(true); // 光标标记在唯一在位行
  });

  it('换血到空表：enter/u（key 轨 + text 轨）零回调不抛；r 两轨可达 refresh（翻档——刷新不依赖行集）', () => {
    const { picker, model, actions } = makePicker();
    picker.handleEvent(k('down'));
    shrink(model, []);
    expect(() => {
      picker.handleEvent(k('enter'));
      picker.handleEvent(k('u'));
      picker.handleEvent({ kind: 'text', text: 'u' } as InputEvent);
      picker.handleEvent(k('r'));
      picker.handleEvent({ kind: 'text', text: 'r' } as InputEvent);
    }).not.toThrow();
    expect(actions.install).not.toHaveBeenCalled();
    expect(actions.uninstall).not.toHaveBeenCalled();
    expect(actions.upgrade).not.toHaveBeenCalled();
    expect(actions.refresh).toHaveBeenCalledTimes(2); // 翻档断言（原「r 零回调」）：host refresh() 不依赖 rows——空表照常分派
  });
});

describe('MarketPicker u/r 双轨单源（词法锁——行为等价重构锁形）', () => {
  it('upgrade/refresh 回调分派在面板源码恰一处（dispatchLetter 单源——key 轨复用同分派，编舞零手抄）', () => {
    // 词法锁形（assembly.test.ts credentialsWrite seam 同谱）：修前 key 轨
    // u/r 分支与 dispatchLetter 两份手抄（upgrade/refresh 调用形各两处），
    // 单源化后各恰一处——后续再手抄即本锁红。
    const source = readFileSync(new URL('./market-picker.ts', import.meta.url), 'utf8');
    expect(source.split('this.actions.upgrade(').length - 1).toBe(1);
    expect(source.split('this.actions.refresh();').length - 1).toBe(1);
  });
});

describe('MarketPicker 滚轮消费（picker 族补齐——ScrollView WHEEL_LINES=3 族内一致）', () => {
  /** 六条目夹具（窄窗逼出滚动——viewHeight=2 下载 3 步滚轮可观测） */
  const wheelRows: readonly MarketEntryRow[] = Array.from({ length: 6 }, (_, i) => ({
    id: `w${i}@alpha`,
    name: `w${i}`,
    version: '1.0.0',
    market: 'alpha',
    installed: false,
  }));

  /** 矮窗渲染（高 4 = 头 + 2 行视口 + 键面提示——viewHeight 恒 2） */
  const paintDwarf = (picker: MarketPicker, width = 72): CellGrid => {
    const grid = new CellGrid(width, 4);
    picker.render(grid, { row: 0, col: 0, width, height: 4 });
    return grid;
  };

  it('wheel-down/up ±3 行视口滚动 + 光标随视口（修前红）；滚到边界零动作零重画', () => {
    const { picker, requestRepaint } = makePicker({ model: makeModel({ rows: wheelRows }) });
    const width = 72;
    expect(readRow(paintDwarf(picker, width), 1, width)).toContain('w0@alpha'); // 首窗锚顶
    expect(picker.handleEvent(m('wheel-down'))).toBe(true); // 消费（模态独占）
    const g1 = paintDwarf(picker, width);
    expect(readRow(g1, 1, width)).toContain('w3@alpha'); // offset 0→3（+3 夹取内）
    expect(readRow(g1, 1, width).startsWith('›')).toBe(true); // 光标随视口拉回窗顶
    expect(readRow(g1, 2, width)).toContain('w4@alpha');
    picker.handleEvent(m('wheel-up'));
    const g2 = paintDwarf(picker, width);
    expect(readRow(g2, 1, width)).toContain('w0@alpha'); // offset 3→0（-3 夹取内）
    expect(readRow(g2, 2, width).startsWith('›')).toBe(true); // 光标随视口拉回窗底
    // 边界零动作：窗已在顶——wheel-up 零滚动零重画（首尾夹取静默同律）
    const before = requestRepaint.mock.calls.length;
    picker.handleEvent(m('wheel-up'));
    expect(requestRepaint.mock.calls.length).toBe(before);
  });

  it('滚到尾界夹取：offset 不越 maxOffset（尾行恰贴窗底）', () => {
    const { picker } = makePicker({ model: makeModel({ rows: wheelRows }) });
    const width = 72;
    picker.handleEvent(m('wheel-down'));
    picker.handleEvent(m('wheel-down')); // 0→3→6 夹到 maxOffset=4（6 行 - 窗高 2）
    const grid = paintDwarf(picker, width);
    expect(readRow(grid, 1, width)).toContain('w4@alpha'); // offset=4 窗 [4,5]
    expect(readRow(grid, 2, width)).toContain('w5@alpha');
  });

  it('busy 期滚轮零动作；非滚轮鼠标相终局吞零动作（模态独占）', () => {
    const busy = makePicker({
      model: makeModel({ rows: wheelRows, busyLabel: '装机在飞中（marketplace install w0@alpha）' }),
    });
    const width = 72;
    const before = busy.requestRepaint.mock.calls.length;
    busy.picker.handleEvent(m('wheel-down'));
    expect(busy.requestRepaint.mock.calls.length).toBe(before); // 零重画
    expect(readRow(paintDwarf(busy.picker, width), 1, width)).toContain('w0@alpha'); // 视口未动
    // 非滚轮鼠标相（左键 press / 滚轮 release 相——终端不报此相，防御位）：
    // 终局吞零动作零重画
    const idle = makePicker({ model: makeModel({ rows: wheelRows }) });
    const idleBefore = idle.requestRepaint.mock.calls.length;
    expect(idle.picker.handleEvent(m('left'))).toBe(true);
    expect(idle.picker.handleEvent(m('wheel-down', 'release'))).toBe(true);
    expect(idle.requestRepaint.mock.calls.length).toBe(idleBefore);
    expect(readRow(paintDwarf(idle.picker, width), 1, width)).toContain('w0@alpha');
  });

  it('空表滚轮零动作不抛（空行防御）', () => {
    const { picker, requestRepaint } = makePicker({ model: makeModel({ rows: [] }) });
    expect(() => picker.handleEvent(m('wheel-down'))).not.toThrow();
    expect(requestRepaint).not.toHaveBeenCalled();
  });
});

describe('MarketPicker 长清单滚动位置指示（界面美化役 2026-10-01 美学批）', () => {
  /** 八条目夹具（逼出溢出——单源市场名） */
  const manyRows: readonly MarketEntryRow[] = Array.from({ length: 8 }, (_, i) => ({
    id: `m${i}@alpha`,
    name: `m${i}`,
    version: '1.0.0',
    market: 'alpha',
    installed: false,
  }));

  /** 中窗渲染（高 5 = 头 + 3 行视口 + 键面提示——viewHeight 恒 3，指示档立） */
  const paintMid = (picker: MarketPicker, width = 40): CellGrid => {
    const grid = new CellGrid(width, 5);
    picker.render(grid, { row: 0, col: 0, width, height: 5 });
    return grid;
  };

  it('锚顶：条目优先占窗、下指示 dim「↓ N 更多」；尾行区溢出被窗截断可接受', () => {
    // 尾行区（tail）与条目争窗——条目满窗时尾行区让位（光标可见性第一律）；
    // 既有形（无指示时尾行区尾随）不受扰的证明在矮窗档（下一条）
    const { picker } = makePicker({ model: makeModel({ rows: manyRows, tail: ['尾行区文案'] }) });
    const grid = paintMid(picker);
    expect(readRow(grid, 1, 40)).toContain('m0@alpha');
    expect(readRow(grid, 2, 40)).toContain('m1@alpha');
    expect(readRow(grid, 3, 40)).toBe('↓ 6 更多'); // 8 - 2 实占
    expect(grid.getCell(3, 0)?.style?.dim).toBe(true); // dim 边行
  });

  it('条目不满窗：指示不立、尾行区照旧尾随（既有形零漂）', () => {
    const { picker } = makePicker({ model: makeModel({ rows: manyRows.slice(0, 2), tail: ['尾行区文案'] }) });
    const grid = paintMid(picker);
    expect(readRow(grid, 1, 40)).toContain('m0@alpha');
    expect(readRow(grid, 2, 40)).toContain('m1@alpha');
    expect(readRow(grid, 3, 40)).toContain('尾行区文案'); // 尾行区尾随既有形
    expect(readRow(grid, 1, 40)).not.toContain('更多');
  });

  it('到底：上指示「↑ N 更多」、在选行可见、贴尾无下指示', () => {
    const { picker } = makePicker({ model: makeModel({ rows: manyRows }) });
    picker.handleEvent(k('end'));
    const grid = paintMid(picker);
    expect(readRow(grid, 1, 40)).toBe('↑ 7 更多');
    expect(readRow(grid, 2, 40).startsWith('›')).toBe(true); // 在选行 m7
    expect(readRow(grid, 2, 40)).toContain('m7@alpha');
    expect(readRow(grid, 3, 40)).not.toContain('更多'); // 贴尾无下指示
  });

  it('中部：上/下双指示 + 在选行夹在中间恒可见（越窗提窗——56 轮件 3 收编段行为锁：共享段换引收敛零变）', () => {
    const { picker } = makePicker({ model: makeModel({ rows: manyRows }) });
    paintMid(picker); // 先渲染定窗（首渲染前击键以陈窗高夹取——session-picker 中部档同序律）
    for (let i = 0; i < 5; i++) picker.handleEvent(k('down')); // 光标 m5 → 越出 [0,3) 窗提窗
    const grid = paintMid(picker);
    expect(readRow(grid, 1, 40)).toBe('↑ 5 更多');
    expect(readRow(grid, 2, 40).startsWith('›')).toBe(true); // 在选行 m5 恒可见（指示行不遮在选行）
    expect(readRow(grid, 2, 40)).toContain('m5@alpha');
    expect(readRow(grid, 3, 40)).toBe('↓ 2 更多');
  });
});

describe('选中形（TUI 对标 Codex 批 R29/spec-14——› 保符 + 填充形）', () => {
  /** truecolor 主题（探测在场 → selectionBg 动态取色腿产出） */
  const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });

  it('在选行：`› ` 保符 + 整行 bg 填充到右缘 + fg 可读色 + bold；未选中行无 bg；16 档回退 inverse', () => {
    const grid = paint(makePicker({ theme: tc }).picker);
    // 在选行（行 1）：首格 `›`；整行每格 bg = 填充（含右缘尾垫格——截断行亦补齐）、
    // fg = 深藏青可读色（非 accent）、bold、无 inverse（修前红：fg accent 无 bg）
    expect(grid.getCell(1, 0)?.grapheme).toBe('›');
    for (let c = 0; c < 72; c++) expect(grid.getCell(1, c)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(1, 0)?.style?.fg).toBe('#00002e');
    expect(grid.getCell(1, 0)?.style?.bold).toBe(true);
    expect(grid.getCell(1, 0)?.style?.inverse).toBeUndefined();
    // 未选中行（行 2）：两空格缩进、无 bg、无 inverse
    expect(grid.getCell(2, 0)?.grapheme).toBe(' ');
    expect(grid.getCell(2, 0)?.style?.bg).toBeUndefined();
    expect(grid.getCell(2, 0)?.style?.inverse).toBeUndefined();
    // 缺省 16 档主题：在选行回退 inverse + bold 整行（修前红：无 inverse）
    const grid16 = paint(makePicker({ theme: DEFAULT_THEME }).picker);
    expect(grid16.getCell(1, 0)?.grapheme).toBe('›');
    expect(grid16.getCell(1, 0)?.style?.inverse).toBe(true);
    expect(grid16.getCell(1, 0)?.style?.bold).toBe(true);
    expect(grid16.getCell(1, 71)?.style?.inverse).toBe(true);
  });
});
