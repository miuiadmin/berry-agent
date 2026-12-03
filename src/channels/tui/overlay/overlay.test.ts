/**
 * 浮层基建单测：OverlayStack（模态独占 / 句柄幂等 / contents 观测面——
 * 渲染装配归 tui-backend renderFixed 直测，锚定自由定位路已整域清退〔第五役
 * F3 一刀清——OverlayAnchor 型/字段/签名全删〕）+
 * SelectPanel / ConfirmPanel（保守值 / 单次语义 / 高亮循环 / 铺底遮蔽）+
 * AltScreenHost（副屏编舞序互证：1049 进出对称 + 主屏挂起 / 复起交出面调用
 * 序 + 共享 io 放流接缝回归锁）。
 *
 * 批 10f-4 主屏绑收窄：primary 改 AltScreenPrimary 窄介面假件（主屏字节面
 * 归 tui-backend 直测——本件只锁编舞调用序与副屏字节序）。
 */
import { describe, expect, it, vi } from 'vitest';
import { CellGrid } from '../../engine/index.js';
import { MemoryTerminalIO } from '../../engine/memory-io.js';
import type { InputEvent } from '../../engine/types.js';
import { AltScreenHost, type AltScreenPrimary } from './alt-screen.js';
import { QuestionsPanel } from './questions-panel.js';
import { OverlayStack, ViewStack, type OverlayContent } from './overlay.js';
import { ConfirmPanel, SELECT_CANCELLED, SelectPanel } from './select-confirm.js';

/* ---------------- 助手 ---------------- */

/** 键事件便捷构造 */
function key(k: string, phase: 'press' | 'release' = 'press'): InputEvent {
  return { kind: 'key', key: k, ctrl: false, alt: false, shift: false, meta: false, phase };
}

/** 读回一行（未写格按空格、trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) {
    const cell = grid.getCell(row, col);
    out += cell ? cell.grapheme : ' ';
  }
  return out.trimEnd();
}

/** 单行文本浮层（渲染写文 + 事件收集） */
function textLayer(text: string): OverlayContent & { events: InputEvent[] } {
  const events: InputEvent[] = [];
  return {
    events,
    measure: () => 1,
    render: (buffer, region) => {
      buffer.writeText(region.row, region.col, text);
    },
    handleEvent(event) {
      events.push(event);
      return true;
    },
  };
}

/** 假钟（副屏编舞测试——定时器序确定可演） */
class FakeClock {
  public t = 0;
  private seq = 0;
  private timers: { id: number; at: number; fn: () => void }[] = [];
  public readonly now = (): number => this.t;
  public readonly schedule = (fn: () => void, ms: number): unknown => {
    const id = ++this.seq;
    this.timers.push({ id, at: this.t + ms, fn });
    return id;
  };
  public readonly cancel = (h: unknown): void => {
    this.timers = this.timers.filter((timer) => timer.id === h);
  };
  public advance(ms: number): void {
    const target = this.t + ms;
    for (;;) {
      const due = this.timers.filter((timer) => timer.at <= target).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.t = due.at;
      this.timers = this.timers.filter((timer) => timer !== due);
      due.fn();
    }
    this.t = target;
  }
}

/* ---------------- OverlayStack ---------------- */

describe('OverlayStack', () => {
  it('contents 观测面：栈底→栈顶只读快照，开关联动（装配量高遍历消费）', () => {
    const stack = new OverlayStack();
    expect(stack.contents).toEqual([]);
    const a = textLayer('a');
    const b = textLayer('b');
    const handleA = stack.open(a);
    stack.open(b);
    expect(stack.contents).toEqual([a, b]); // 栈底先、栈顶后
    handleA.close();
    expect(stack.contents).toEqual([b]); // 关联动
    handleA.close(); // 幂等关不重复移除
    expect(stack.contents).toEqual([b]);
  });

  it('模态独占：栈非空恒返 true 且事件达栈顶；栈空返 false', () => {
    const stack = new OverlayStack();
    expect(stack.routeEvent(key('x'))).toBe(false); // 空栈归常态路由
    const bottom = textLayer('bottom');
    const top = textLayer('top');
    stack.open(bottom);
    stack.open(top);
    const unhandled = key('f9'); // 两层都不绑的键——也不穿透
    expect(stack.routeEvent(unhandled)).toBe(true);
    expect(top.events).toEqual([unhandled]);
    expect(bottom.events).toEqual([]); // 只达栈顶
  });

  it('句柄 close 幂等 + closed 态 + 非栈顶可关', () => {
    const stack = new OverlayStack();
    const bottom = textLayer('bottom');
    const top = textLayer('top');
    const h1 = stack.open(bottom);
    stack.open(top);
    expect(stack.size).toBe(2);
    h1.close(); // 非栈顶关闭
    expect(stack.size).toBe(1);
    expect(h1.closed).toBe(true);
    h1.close(); // 幂等
    expect(stack.size).toBe(1);
    // 栈顶独占切换回 bottom
    const ev = key('a');
    stack.routeEvent(ev);
    expect(bottom.events).toEqual([]);
  });

  it('onChange 开 / 关通知', () => {
    const stack = new OverlayStack();
    const spy = vi.fn();
    stack.onChange = spy;
    const handle = stack.open(textLayer('x'));
    expect(spy).toHaveBeenCalledTimes(1);
    handle.close();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('丙 B1（R94）：consumeTransitionGuard 消费空栈期守卫，controlKeysOnly 放行合法首字且不拦 ctrl+c', () => {
    let now = 1000;
    const stack = new OverlayStack({ now: () => now });
    // select 按 Esc 结算后栈空，守卫武装 'escape'
    const panel = new SelectPanel({ options: [{ value: 'a', label: '甲' }] });
    const handle = stack.open(panel);
    panel.onFinish = () => handle.close();
    stack.routeEvent(key('escape'));
    expect(stack.size).toBe(0);
    // 1s 内连发 Esc 经 consumeTransitionGuard 消费
    now += 100;
    expect(stack.consumeTransitionGuard(key('escape'))).toBe(true);
    // ctrl+c 永不被吞且解守卫
    expect(
      stack.consumeTransitionGuard({
        kind: 'key',
        key: 'c',
        ctrl: true,
        alt: false,
        shift: false,
        meta: false,
        phase: 'press',
      }),
    ).toBe(false);

    // confirm('y') 结算后栈空，controlKeysOnly 仅护 enter/escape，不吞合法首字 text('y')
    const confirm = new ConfirmPanel({ message: '确认？' });
    const h2 = stack.open(confirm);
    confirm.onFinish = () => h2.close();
    stack.routeEvent({ kind: 'text', text: 'y' });
    expect(stack.size).toBe(0);
    now += 50;
    expect(stack.consumeTransitionGuard({ kind: 'text', text: 'y' }, { controlKeysOnly: true })).toBe(false);

    // enter 结算后栈空，controlKeysOnly 仍吞 1s 内连发 enter
    stack.armViewTransitionGuard('enter');
    now += 50;
    expect(stack.consumeTransitionGuard(key('enter'), { controlKeysOnly: true })).toBe(true);
  });

  it('向后兼容桥接（B3）：OverlayStack 与 ViewStack 单源同体且句柄支持 requestRepaint 透传', () => {
    expect(OverlayStack).toBe(ViewStack);
    const repaint = vi.fn();
    const stack = new OverlayStack({ onRequestRepaint: repaint });
    const handle = stack.open(textLayer('x'));
    expect(stack instanceof ViewStack).toBe(true);
    handle.requestRepaint?.();
    expect(repaint).toHaveBeenCalledTimes(1);
    handle.close();
    handle.requestRepaint?.(); // 关层后静默 no-op
    expect(repaint).toHaveBeenCalledTimes(1);
  });
});

/* ---------------- SelectPanel / ConfirmPanel ---------------- */

describe('SelectPanel', () => {
  const options = [
    { value: 'a', label: '选项甲', hint: 'hint-a' },
    { value: 'b', label: '选项乙' },
    { value: 'c', label: '选项丙' },
  ];

  it('↑/↓ 循环移动高亮、Enter 选定 onFinish 携 value', () => {
    const panel = new SelectPanel({ title: '选一个', options });
    const results: string[] = [];
    panel.onFinish = (v) => results.push(v);
    panel.handleEvent(key('down'));
    panel.handleEvent(key('enter'));
    expect(results).toEqual(['b']);
  });

  it('Esc 取消收空串（保守值——与撤销面同语义）', () => {
    const panel = new SelectPanel({ options });
    const results: string[] = [];
    panel.onFinish = (v) => results.push(v);
    panel.handleEvent(key('escape'));
    expect(results).toEqual([SELECT_CANCELLED]);
    expect(SELECT_CANCELLED).toBe('');
  });

  it('↑ 在顶部循环到底、单次语义（完成后不再触发）', () => {
    const panel = new SelectPanel({ options });
    const results: string[] = [];
    panel.onFinish = (v) => results.push(v);
    panel.handleEvent(key('up')); // 0 → 2（循环）
    panel.handleEvent(key('enter'));
    expect(results).toEqual(['c']);
    panel.handleEvent(key('enter')); // 完成态静默
    panel.handleEvent(key('down'));
    expect(results).toEqual(['c']);
  });

  it('release 相与修饰组合不动作', () => {
    const panel = new SelectPanel({ options });
    const results: string[] = [];
    panel.onFinish = (v) => results.push(v);
    panel.handleEvent(key('enter', 'release'));
    panel.handleEvent({ kind: 'key', key: 'enter', ctrl: true, alt: false, shift: false, meta: false, phase: 'press' });
    expect(results).toEqual([]);
  });

  it('渲染：铺底空格遮下层 + 高亮行 `› ` 沟槽填充形（16 档 inverse 回退）+ 说明描述列 + 标题 accent（R29/spec-12 翻档；B7 R165 右对齐制退役）', () => {
    const panel = new SelectPanel({ title: '标题', options });
    const grid = new CellGrid(24, 5);
    grid.writeText(1, 0, '████████████████████████'); // 下层主树文字
    panel.render(grid, { row: 0, col: 0, width: 24, height: 4 }); // 1 标题 + 3 选项（4 行区域：头间隙按让位序让出——R168）
    expect(readRow(grid, 0, 24)).toBe('标题');
    // `› ` 沟槽 + 编号沟槽（B7 冷读清偿——R165 ④「SelectPanel 行形改编号沟槽」）+ 说明描述列
    // （B7 R165：SelectPanel 建在 ListSelectionView 之上——hint 自 max 名称宽 `› 1. 选项甲` 11 + 2 = 13 列左起）
    expect(readRow(grid, 1, 24)).toBe('› 1. 选项甲  hint-a');
    // 高亮行 label 段：缺省 16 档主题 → inverse + bold（修前红：fg accent 两空格——R-6 形）
    expect(grid.getCell(1, 0)?.grapheme).toBe('›');
    expect(grid.getCell(1, 2)?.style?.inverse).toBe(true);
    expect(grid.getCell(1, 2)?.style?.bold).toBe(true);
    expect(grid.getCell(1, 2)?.style?.fg).toBeUndefined();
    expect(grid.getCell(1, 23)?.style?.inverse).toBe(true); // 整行反显到右缘
    expect(grid.getCell(1, 13)?.style?.inverse).toBe(true); // 说明段同底（次级段——不 bold；hint 自 col 13 起）
    expect(grid.getCell(1, 13)?.style?.bold).toBeUndefined();
    expect(grid.getCell(1, 13)?.style?.dim).toBeUndefined();
    expect(readRow(grid, 2, 24)).toBe('  2. 选项乙'); // 未选中：两空格缩进 + 编号（R165 ④）
    expect(grid.getCell(2, 2)?.style?.fg).toBeUndefined(); // 未选中行默认前景
    // 铺底遮蔽：选项行右侧（hint 尾 col 19 起）无主树 █ 残留（未写格 = null，写格空格遮下层）
    const cell = grid.getCell(1, 19);
    expect(cell?.grapheme).toBe(' ');
  });

  it('未接线 onFinish 时 Enter 不炸（防御位）', () => {
    const panel = new SelectPanel({ options });
    expect(() => panel.handleEvent(key('enter'))).not.toThrow();
  });
});

describe('ConfirmPanel', () => {
  it('Enter / y 确认 true、Esc / n 取消 false（保守值）', () => {
    const p1 = new ConfirmPanel({ message: '确认吗' });
    const got1: boolean[] = [];
    p1.onFinish = (v) => got1.push(v);
    p1.handleEvent(key('enter'));
    expect(got1).toEqual([true]);
    const p2 = new ConfirmPanel({ message: '确认吗' });
    const got2: boolean[] = [];
    p2.onFinish = (v) => got2.push(v);
    p2.handleEvent(key('y'));
    expect(got2).toEqual([true]);
    const p3 = new ConfirmPanel({ message: '确认吗' });
    const got3: boolean[] = [];
    p3.onFinish = (v) => got3.push(v);
    p3.handleEvent(key('escape'));
    expect(got3).toEqual([false]);
    const p4 = new ConfirmPanel({ message: '确认吗' });
    const got4: boolean[] = [];
    p4.onFinish = (v) => got4.push(v);
    p4.handleEvent(key('n'));
    expect(got4).toEqual([false]);
  });

  it('渲染：消息 + 键提示 dim + 铺底遮蔽', () => {
    const panel = new ConfirmPanel({ message: '删除这条记忆？' });
    const grid = new CellGrid(30, 3);
    grid.writeText(0, 0, 'underlying-tree-text');
    panel.render(grid, { row: 0, col: 0, width: 30, height: 2 });
    expect(readRow(grid, 0, 30)).toBe('删除这条记忆？');
    // B2 缺省翻档：y/n 双轨真可达（36aa326）后缺省提示明示双键（原断言
    // 'enter 确认 · esc 取消' 随真态翻档——与 memory-viewer 确认态措辞对齐）
    expect(readRow(grid, 1, 30)).toBe('enter/y 确认 · esc/n 取消');
    expect(grid.getCell(1, 0)?.style.dim).toBe(true);
  });

  it('单次语义：完成后静默', () => {
    const panel = new ConfirmPanel({ message: 'm' });
    const got: boolean[] = [];
    panel.onFinish = (v) => got.push(v);
    panel.handleEvent(key('enter'));
    panel.handleEvent(key('escape'));
    expect(got).toEqual([true]);
  });
});

/* ---------------- AltScreenHost ---------------- */

describe('AltScreenHost 副屏编舞', () => {
  // 副屏模式串含鼠标准入/关停（mu-2：进 1002+1006 追加于公共尾后、出对称先关 1006 再关 1002）
  const ENTER_ALT = '\x1b[?1049h\x1b[?25l\x1b[?2004h\x1b[?1004h\x1b[>5u\x1b[?u\x1b[c\x1b[?1002h\x1b[?1006h';
  const LEAVE_ALT = '\x1b[?1006l\x1b[?1002l\x1b[<u\x1b[?1004l\x1b[?2004l\x1b[?25h\x1b[?1049l';

  /**
   * 主屏假件（AltScreenPrimary 窄介面替身——批 10f-4）：记录编舞调用序
   * （callsAtFrames 锚各调用时点的已写帧数——与副屏字节序互证）+ 承担主屏
   * 侧停流 / 放流账（生产 TuiBackend.suspendMain / resumeMain 同形——放流
   * 接缝回归锁的账源）。主屏字节面（出屏串 / 全帧重画）归 tui-backend 直测。
   */
  class FakePrimary implements AltScreenPrimary {
    readonly calls: string[] = [];
    readonly callsAtFrames: number[] = [];
    state: 'idle' | 'running' | 'suspended' | 'disposed' = 'idle';
    constructor(private readonly io: MemoryTerminalIO) {}
    get lifecycle(): 'idle' | 'running' | 'suspended' | 'disposed' {
      return this.state;
    }
    suspendMain(): void {
      this.calls.push('suspendMain');
      this.callsAtFrames.push(this.io.frames.length);
      this.state = 'suspended';
      this.io.pause(); // 主屏侧停流（共享 io 换防——Engine suspend 同形）
    }
    resumeMain(): void {
      this.calls.push('resumeMain');
      this.callsAtFrames.push(this.io.frames.length);
      this.state = 'running';
      this.io.resume(); // 主屏侧放流（复起半场——共享 io 换防接缝）
    }
  }

  /** 装配：共享 MemoryTerminalIO 的主屏假件 + 副屏宿主（副屏持假钟） */
  function rig() {
    const io = new MemoryTerminalIO(40, 6);
    const primary = new FakePrimary(io);
    primary.state = 'running'; // 主屏在场的替身初态
    const altClock = new FakeClock();
    const host = new AltScreenHost(primary, io, {
      engineOptions: { now: altClock.now, schedule: altClock.schedule, cancelSchedule: altClock.cancel },
    });
    return { io, primary, host, altClock };
  }

  /** 副屏内容：写文 + 事件收集 */
  function altContent(text: string): OverlayContent & { events: InputEvent[] } {
    return textLayer(text);
  }

  it('open 编舞序：主屏挂起在前（零写出时点）→ 副屏 1049 进 + 副屏首帧', () => {
    const { io, primary, host, altClock } = rig();
    host.open(altContent('alt-frame'));
    altClock.advance(0);
    expect(primary.calls).toEqual(['suspendMain']); // 主屏挂起恰一次
    expect(primary.callsAtFrames[0]).toBe(0); // 挂起先于副屏任何字节（帧账 0 时点调）
    expect(io.frames[0]).toBe(ENTER_ALT); // 副屏进屏是首帧（1049h + 公共尾）
    expect(io.frames[1]).toContain('alt-frame'); // 副屏首帧
  });

  it('close 编舞序：副屏出在前 → 主屏复起（对称反序）', () => {
    const { io, primary, host, altClock } = rig();
    const handle = host.open(altContent('alt-frame'));
    expect(handle).not.toBeNull();
    altClock.advance(0);
    io.reset(); // 副屏首帧断言后清账——聚焦收屏序
    handle!.close();
    expect(io.frames[0]).toBe(LEAVE_ALT); // 副屏出（公共头 + 1049l）
    expect(primary.calls).toEqual(['suspendMain', 'resumeMain']); // 复起恰一次
    expect(primary.callsAtFrames[1]).toBe(1); // 复起在副屏出屏帧之后（帧账 1 时点调——序锁）
    expect(primary.state).toBe('running');
  });

  it('open 拒绝位：主屏非 running 返 null；已开再开返 null', () => {
    const io = new MemoryTerminalIO(40, 6);
    const primary = new FakePrimary(io); // state = idle——非 running
    const host = new AltScreenHost(primary, io);
    expect(host.open(altContent('x'))).toBeNull();
    primary.state = 'running';
    const handle = host.open(altContent('a'));
    expect(handle).not.toBeNull();
    expect(host.open(altContent('b'))).toBeNull(); // 无嵌套备屏
    handle!.close();
  });

  it('输入路由切换：副屏在场输入达副屏内容（主屏假件不经手）', () => {
    const { io, host } = rig();
    const content = altContent('alt');
    host.open(content);
    io.emitInput('a'); // 共享 io 字节流——仅副屏在听（主屏挂起已卸监听）
    expect(content.events.map((e) => (e.kind === 'key' ? e.key : e.kind))).toContain('text');
  });

  it('共享 io 放流接缝：主屏挂起 pause → 副屏 start 显式 resume；副屏 dispose pause → 主屏复起 resume（回归锁·进出两半场）', () => {
    const { io, host } = rig();
    const pausedAt = io.pauseCount;
    const before = io.resumeCount;
    const handle = host.open(altContent('x'));
    expect(handle).not.toBeNull();
    expect(io.pauseCount).toBe(pausedAt + 1); // 主屏挂起已 pause
    expect(io.resumeCount).toBe(before + 1); // 副屏 start 显式放流
    const pausedAt2 = io.pauseCount;
    const before2 = io.resumeCount;
    handle!.close();
    expect(io.pauseCount).toBe(pausedAt2 + 1); // 副屏 dispose 已 pause
    expect(io.resumeCount).toBe(before2 + 1); // 主屏复起放流（对称半场）
  });

  it('requestRepaint：副屏在场请求 → 新帧落地；输入已排帧请求但假钟不推进即不落地（请求 ≠ 落地互证）；未开副屏调用零抛零帧（mp-5 程序化重画路）', () => {
    const { io, host, altClock } = rig();
    expect(() => host.requestRepaint()).not.toThrow(); // 未 open——静默 no-op（调用面无须自查 isOpen）
    // 每帧换全异文本（diff 帧写全变更格——帧内容互证第二帧确已渲染）
    const texts = ['AAA-frame', 'BBB-frame'];
    let n = 0;
    const content: OverlayContent = {
      measure: () => 1,
      render: (buffer, region) => {
        buffer.writeText(region.row, region.col, texts[Math.min(n++, texts.length - 1)]!);
      },
      handleEvent: () => true,
    };
    host.open(content);
    altClock.advance(0); // 首帧落地
    expect(io.frames.some((f) => f.includes('AAA-frame'))).toBe(true);
    io.reset(); // 清进屏帧与首帧——聚焦请求帧
    io.emitInput('a'); // 输入补帧（家族修）已排帧请求——假钟不推进即不落地（排请求 ≠ 出帧；帧账仍 0）
    expect(io.frames).toHaveLength(0);
    host.requestRepaint();
    altClock.advance(100); // 帧定时器到期（FPS 帽余量内）
    expect(io.frames.some((f) => f.includes('BBB-frame'))).toBe(true); // 程序化重画帧落地
  });

  it('输入补帧（mp-5 家族修·修前红）：内容态输入后变更 → 新帧自行落地（修前缺陷——输入只转发不请帧，面板光标/视口/换装肉眼不可见）', () => {
    const { io, host, altClock } = rig();
    const texts = ['row-zero', 'row-one'];
    let cursor = 0; // 内容自持态（面板光标的最小保真）
    const content: OverlayContent = {
      measure: () => 1,
      render: (buffer, region) => {
        buffer.writeText(region.row, region.col, texts[cursor]!);
      },
      handleEvent: (event) => {
        if (event.kind === 'key' && event.phase !== 'release' && event.key === 'down') cursor = 1;
        return true;
      },
    };
    host.open(content);
    altClock.advance(0); // 首帧落地（row-zero）
    expect(io.frames.some((f) => f.includes('row-zero'))).toBe(true);
    io.reset(); // 清进屏序与首帧——聚焦输入补帧
    io.emitInput('\x1b[B'); // ↓ 内容态变更（ThemePicker/MarketPicker 光标移动同形）
    altClock.advance(100); // 让帧定时器到点（FPS 帽余量内）
    // 修前红：输入零请帧——advance 后仍零帧，row-one 永不上屏
    expect(io.frames.some((f) => f.includes('row-one'))).toBe(true);
  });

  it('onReturn 钩在出副屏后调一次（主屏 resumeMain 之后）', () => {
    const io = new MemoryTerminalIO(40, 6);
    const primary = new FakePrimary(io);
    primary.state = 'running';
    const altClock = new FakeClock();
    const onReturn = vi.fn();
    const host = new AltScreenHost(primary, io, {
      onReturn,
      engineOptions: { now: altClock.now, schedule: altClock.schedule, cancelSchedule: altClock.cancel },
    });
    const handle = host.open(altContent('a'));
    expect(onReturn).not.toHaveBeenCalled(); // 副屏在场不调
    handle!.close();
    expect(onReturn).toHaveBeenCalledTimes(1); // 出副屏调一次
    expect(primary.calls).toEqual(['suspendMain', 'resumeMain']); // resumeMain 先于钩（编舞序）
    handle!.close(); // 句柄幂等——不再调
    expect(onReturn).toHaveBeenCalledTimes(1);
  });

  it('OverlayContent onClosed 钩（07 §4.1 2026-09-23 定形——修前红）：close 单源恰调一次 + 幂等不重调 + 收屏编舞序完整', () => {
    const { primary, host, altClock } = rig();
    const calls: string[] = [];
    const content: OverlayContent = {
      measure: () => 1,
      render: () => {},
      handleEvent: () => true,
      onClosed: () => calls.push('onClosed'),
    };
    const handle = host.open(content);
    altClock.advance(0);
    expect(calls).toEqual([]); // 副屏在场不调
    handle!.close();
    // 修前红：外部收屏路不经内容件键面——onClosed 永不被调（悬垂泄漏根因）
    expect(calls).toEqual(['onClosed']);
    expect(primary.calls).toEqual(['suspendMain', 'resumeMain']); // 收屏编舞序照常（钩不扰序）
    handle!.close(); // 句柄幂等——钩不重调（host.close 的 alt null 闸自守）
    expect(calls).toEqual(['onClosed']);
  });

  /* ---------------- 鼠标降级接线（mu-2——X10 首达 DECRST + per-entry 闩） ---------------- */

  describe('AltScreenHost 鼠标降级接线（mu-2：X10 首达关鼠标签听回终端原生选区）', () => {
    it('X10 首达：写 DECRST 1006/1002（关序同出屏）+ 坐标三字节吞 + 后续键照常达内容', () => {
      const { io, host, altClock } = rig();
      const content = altContent('alt');
      host.open(content);
      altClock.advance(0); // 副屏首帧落地
      io.reset(); // 进屏字节不计入——聚焦降级写出
      io.emitInput('\x1b[M !"k'); // X10 报文（三坐标字节 ' !"'）+ 后续键 k
      expect(io.bytes).toContain('\x1b[?1006l\x1b[?1002l'); // DECRST（先关 1006 再关 1002）
      const keys = content.events.filter((ev) => ev.kind === 'key' || ev.kind === 'text');
      expect(keys).toHaveLength(1); // 坐标三字节已吞——k 照常到达（不被伪造 text/按键）
    });

    it('per-entry 闩：二次 X10 不再写 DECRST（帧账不动）', () => {
      const { io, host, altClock } = rig();
      host.open(altContent('alt'));
      altClock.advance(0);
      io.reset();
      io.emitInput('\x1b[M !"');
      expect(io.frames).toHaveLength(1); // 恰一笔降级写出
      io.emitInput('\x1b[M !"'); // 闩后——不再报
      expect(io.frames).toHaveLength(1);
    });

    it('SGR 报文不触发降级（判据可靠——只有 X10 形报无 SGR 能力）', () => {
      const { io, host, altClock } = rig();
      const content = altContent('alt');
      host.open(content);
      altClock.advance(0);
      io.reset();
      io.emitInput('\x1b[<0;1;1M'); // SGR 左键按压
      expect(io.bytes).toBe(''); // 零降级写出
      expect(content.events.some((ev) => ev.kind === 'mouse')).toBe(true); // mouse 事件照常达内容
    });

    it('重开副屏重新武装：close 后再 open 再吃一次首达（per-entry 已知代价）', () => {
      const { io, primary, host, altClock } = rig();
      const first = host.open(altContent('a'));
      altClock.advance(0);
      io.reset();
      io.emitInput('\x1b[M !"');
      expect(io.frames).toHaveLength(1);
      first!.close();
      expect(primary.state).toBe('running'); // 复起——可再开
      io.reset();
      host.open(altContent('b'));
      altClock.advance(0);
      io.reset(); // 清二次进屏帧——只看降级
      io.emitInput('\x1b[M !"');
      expect(io.frames).toHaveLength(1); // 新 Engine 新 decoder——重新武装再报一次
    });
  });
});

describe('OverlayStack × QuestionsPanel（R141 模态独占与自动弹栈）', () => {
  it('QuestionsPanel 选定提交或 Esc 取消后经 completion() 自动弹栈且不穿透', () => {
    const stack = new OverlayStack();
    let result: Record<string, { answer?: string; note?: string }> | undefined;
    const panel = new QuestionsPanel({
      questions: [{ id: 'q1', header: '确认', question: '继续吗', options: [{ label: '是' }, { label: '否' }] }],
    });
    panel.onFinish = (r) => {
      result = r;
    };
    stack.open(panel);
    expect(stack.size).toBe(1);
    const consumed = stack.routeEvent({
      kind: 'key',
      key: '1',
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
      phase: 'press',
    });
    expect(consumed).toBe(true);
    expect(result).toEqual({ q1: { answer: '是' } });
    expect(stack.size).toBe(0);
  });
});
