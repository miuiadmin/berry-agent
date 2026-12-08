/**
 * Engine 编排单测（07 篇引擎节件 5——注入假钟 + 假 IO 的帧管线时序全景：
 * 请求合并 / 帧率帽 / 零变更双零 / 生命周期闸门 / resize 弃旧换新 / 挂起
 * 复起交出面 / drainInput / 双形态模式串严格对称反序）。
 *
 * MemoryTerminalIO（引擎公开测试面）+ FakeClock（schedule/cancel 可注入
 * ——vitest 假定时器不用，自持推演确定序）。
 */
import { describe, expect, it } from 'vitest';
import { Engine } from './engine.js';
import { MemoryTerminalIO } from './memory-io.js';
import { ProcessTerminalIO } from './process-io.js';
import type { InputEvent, KeyEvent, Renderable } from './types.js';

/** 假钟：手推时间（now/schedule/cancel 注入引擎——定时器序确定可演） */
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
    this.timers = this.timers.filter((timer) => timer.id !== h);
  };
  /** 推进时间：依到期序执行定时器（执行中可再排——循环推进至 target） */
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
  /** 在飞定时器数（请求合并断言用） */
  public pending = (): number => this.timers.length;
}

/** 可变文本根（渲染树替身——setLines 换内容触发差分） */
function makeRoot(initial: string[] = []): Renderable & { setLines(lines: string[]): void } {
  let lines = initial;
  return {
    measure: () => Math.max(1, lines.length),
    render(buffer, region) {
      buffer.clearCursor();
      for (let i = 0; i < lines.length && i < region.height; i++) {
        buffer.writeText(region.row + i, region.col, lines[i] ?? '');
      }
    },
    setLines(next: string[]): void {
      lines = next;
    },
  };
}

/** 装配：假钟 + 假 IO + 引擎 + 事件收集（多数用例的形） */
function rig(screen?: 'inline' | 'alt-screen'): {
  engine: Engine;
  io: MemoryTerminalIO;
  clock: FakeClock;
  inputs: InputEvent[];
  root: ReturnType<typeof makeRoot>;
} {
  const io = new MemoryTerminalIO(40, 6);
  const clock = new FakeClock();
  const engine = new Engine({
    io,
    ...(screen ? { screen } : {}),
    now: clock.now,
    schedule: clock.schedule,
    cancelSchedule: clock.cancel,
  });
  const inputs: InputEvent[] = [];
  engine.on('input', (ev) => inputs.push(ev));
  const root = makeRoot(['hello']);
  engine.start(root);
  return { engine, io, clock, inputs, root };
}

const ENTER_INLINE = '\x1b[?25l\x1b[?2004h\x1b[?1004h\x1b[>5u\x1b[?u\x1b[c';
const LEAVE_INLINE = '\x1b[<u\x1b[?1004l\x1b[?2004l\x1b[?25h';
const ENTER_ALT = '\x1b[?1049h' + ENTER_INLINE + '\x1b[?1002h\x1b[?1006h'; // + 鼠标准入（mu-2）
const LEAVE_ALT = '\x1b[?1006l\x1b[?1002l' + LEAVE_INLINE + '\x1b[?1049l'; // 鼠标关停前置（对称反序）

describe('帧管线（请求合并 + 帧率帽 + 按需渲染）', () => {
  it('首帧全量：进屏模式串 + DECSET 2026 包裹 + 内容', () => {
    const { engine, io, clock } = rig();
    expect(io.frames[0]).toBe(ENTER_INLINE); // 进屏模式串独立首帧
    clock.advance(0); // 首帧 due=0 立即出
    expect(io.frames.length).toBe(2);
    // 帧体：2026 包裹 + 首行内容
    expect(io.frames[1]).toContain('\x1b[?2026h');
    expect(io.frames[1]).toContain('hello');
    expect(io.frames[1]?.endsWith('\x1b[?2026l')).toBe(true);
    expect(engine.lifecycle).toBe('running');
  });

  it('请求合并：同拍多次请求一帧收（在飞定时器不另排）', () => {
    const { engine, io, clock, root } = rig();
    clock.advance(0); // 首帧已出
    io.reset();
    root.setLines(['changed']); // 请求前换内容（保证帧非零变更）
    engine.requestRender();
    engine.requestRender();
    engine.requestRender();
    expect(clock.pending()).toBe(1); // 三请求一定时器——合并位
    clock.advance(20);
    expect(io.frames.length).toBe(1); // 一帧收
  });

  it('无请求全静默：多次推进零写出', () => {
    const { io, clock } = rig();
    clock.advance(0);
    io.reset();
    for (let i = 0; i < 10; i++) clock.advance(10);
    expect(io.frames.length).toBe(0);
  });

  it('FPS 帽：距上帧不足帧间隔排帽点（60fps → 16ms 下限）', () => {
    const { engine, io, clock, root } = rig();
    clock.advance(0); // t=0 首帧
    io.reset();
    root.setLines(['changed']);
    engine.requestRender();
    expect(clock.pending()).toBe(1); // 排到帽点
    clock.advance(16); // t=16——帧间隔 16.67ms 未满
    expect(io.frames.length).toBe(0);
    clock.advance(1); // t=17——帽点过，出帧
    expect(io.frames.length).toBe(1);
  });

  it('零变更双零：内容与光标均零变更 → 整帧零写出', () => {
    const { engine, io, clock } = rig();
    clock.advance(0);
    const framesAfterFirst = io.frames.length;
    engine.requestRender();
    clock.advance(20); // 根内容不变——差分零
    expect(io.frames.length).toBe(framesAfterFirst); // 双零——不写帧
  });

  it('内容变更：增量差分写出（未变行零写出）', () => {
    const { engine, io, clock, root } = rig();
    clock.advance(0);
    io.reset();
    root.setLines(['hello', 'world']);
    engine.requestRender();
    clock.advance(20);
    expect(io.frames.length).toBe(1);
    expect(io.frames[0]).toContain('world');
    expect(io.frames[0]).not.toContain('hello'); // 未变行零写出
  });
});

describe('生命周期闸门（竞态不靠时序靠闸门）', () => {
  it('挂起后残听输入静默吞', () => {
    const { engine, io, inputs } = rig();
    engine.suspend();
    io.emitInput('\r');
    expect(inputs).toEqual([]);
  });

  it('挂起后迟到渲染请求 / 迟到 resize 静默吞', () => {
    const { engine, io, clock } = rig();
    clock.advance(0);
    engine.suspend();
    io.reset();
    engine.requestRender();
    clock.advance(50);
    io.columns = 20;
    io.emitResize();
    expect(io.frames.length).toBe(0); // 无 2J 无重绘
    expect(engine.columns).toBe(20); // 查询面直查真值
  });

  it('dispose 后一切吞 + 二次 dispose 幂等', () => {
    const { engine, io, clock } = rig();
    clock.advance(0);
    engine.dispose();
    io.reset();
    engine.requestRender();
    io.emitInput('x');
    io.emitResize();
    clock.advance(50);
    expect(io.frames.length).toBe(0);
    expect(() => engine.dispose()).not.toThrow();
    expect(engine.lifecycle).toBe('disposed');
  });

  it('idle 态 renderNow / requestRender 无害空转', () => {
    const io = new MemoryTerminalIO();
    const clock = new FakeClock();
    const engine = new Engine({ io, now: clock.now, schedule: clock.schedule, cancelSchedule: clock.cancel });
    engine.requestRender();
    clock.advance(10);
    engine.renderNow();
    expect(io.frames.length).toBe(0); // 未 start 零写
  });
});

describe('resize 弃旧换新', () => {
  it('几何变更：新缓冲 + 2J 清屏并入 DEC 2026 同步帧 + resize 事件 + 全量重绘（P0-7）', () => {
    const { engine, io, clock } = rig();
    clock.advance(0);
    io.reset();
    const resizes: { columns: number; rows: number }[] = [];
    engine.on('resize', (size) => resizes.push(size));
    io.columns = 20;
    io.emitResize();
    // 同步块外禁止裸写 \x1b[2J（消灭清屏与重绘间的黑屏间隙）
    expect(io.frames.length).toBe(0);
    expect(resizes).toEqual([{ columns: 20, rows: 6 }]);
    clock.advance(20);
    expect(io.frames.length).toBe(1); // 2J 与全量重绘同帧合出
    expect(io.frames[0]!.startsWith('\x1b[?2026h\x1b[2J')).toBe(true);
    expect(io.frames[0]!.endsWith('\x1b[?2026l')).toBe(true);
    expect(io.frames[0]).toContain('hello');
    expect(engine.columns).toBe(20);
  });

  it('resize 后全空帧不吞清屏：仍在 DEC 2026 内写出 \\x1b[2J 并复位 pendingClear（P0-7）', () => {
    const { engine, io, clock } = rig();
    // 切换为空根（render 不写入任何单元、不设光标）
    engine.setRoot({ measure: () => 0, render: () => {} });
    clock.advance(20);
    io.reset();
    io.columns = 25;
    io.emitResize();
    expect(io.frames.length).toBe(0); // 不在 2026 外裸发 2J
    clock.advance(20);
    // 全空帧仍须在 2026 同步块内写出 2J 清屏
    expect(io.frames).toEqual(['\x1b[?2026h\x1b[2J\x1b[?2026l']);
    // 下一空帧 pendingClear 已复位，零写出
    io.reset();
    engine.renderNow();
    expect(io.frames.length).toBe(0);
  });

  it('同尺寸 resize：no-op（无锤无事件）', () => {
    const { io, clock } = rig();
    clock.advance(0);
    io.reset();
    io.emitResize(); // 几何未变
    clock.advance(20);
    expect(io.frames.length).toBe(0);
  });
});

describe('挂起 / 复起交出面', () => {
  it('挂起三件套：出屏写 + 卸输入 + 停流 + raw 复原（start 先验 false）', () => {
    const { engine, io } = rig();
    expect(io.raw).toBe(true); // start 已设 raw（先验 false 已被记录）
    engine.suspend();
    const last = io.frames[io.frames.length - 1];
    expect(last).toBe(LEAVE_INLINE);
    expect(io.pauseCount).toBe(1);
    expect(io.raw).toBe(false); // priorRaw 复原（start 时先验 false）
    expect(engine.suspended).toBe(true);
  });

  it('复起六步：进屏写 + raw 重设 + 监听重装 + 显式放流 + 全量重绘', () => {
    const { engine, io, clock, inputs } = rig();
    clock.advance(0);
    engine.suspend();
    io.reset();
    io.resumeCount = 0;
    engine.resume();
    expect(io.frames[0]).toBe(ENTER_INLINE); // 进屏模式串重写
    expect(io.raw).toBe(true);
    expect(io.resumeCount).toBe(1); // 显式放流在场
    clock.advance(20);
    expect(io.frames.length).toBe(2); // 进屏 + 全量重绘帧（含 hello）
    expect(io.frames[1]).toContain('hello');
    io.emitInput('\r'); // 输入重装——事件可达
    expect(inputs).toHaveLength(1);
    expect((inputs[0] as KeyEvent).key).toBe('enter');
  });

  it('复起几何核对：挂起期 resize 被闸门吞——复起重查真值失配即弃旧换新（2J 并入同步帧）', () => {
    const { engine, io, clock } = rig();
    clock.advance(0);
    engine.suspend();
    io.reset();
    io.columns = 20; // 挂起期几何已变（resize 事件被闸门吞）
    engine.resume();
    expect(io.frames).toEqual([ENTER_INLINE]); // 不在 2026 外裸写 2J
    clock.advance(20);
    expect(io.frames.length).toBe(2);
    expect(io.frames[1]!.startsWith('\x1b[?2026h\x1b[2J')).toBe(true); // 2J 并入重绘同步帧
    expect(io.frames[1]!.endsWith('\x1b[?2026l')).toBe(true);
    expect(engine.columns).toBe(20);
  });

  it('复起几何一致：无锤、仅全量重绘', () => {
    const { engine, io, clock } = rig();
    clock.advance(0);
    engine.suspend();
    io.reset();
    engine.resume();
    expect(io.frames).toHaveLength(1); // 仅进屏模式串
    clock.advance(20);
    expect(io.frames).toHaveLength(2); // 重绘帧
    expect(io.frames[1]).not.toContain('\x1b[2J');
  });
});

describe('进屏 raw 先行（ECHO 窗封堵——2026-09-20 DA1 回显泄漏批）', () => {
  it('start：进屏模式串（含 DA1 探测）写出前 raw 已设——应答永不落内核 ECHO 窗', () => {
    const { io } = rig();
    // 交错序断言：首个 write（进屏模式串——探测应答的触发源）之前必已有
    // raw:true。修前形 = write 先行，tmux 应答竞速落 raw-off 窗被内核
    // ECHOCTL 回显 `^[[?1;2;4c` 上屏（tmux 实红：恰落备屏光标记忆位的
    // 空行、首帧空行零写出不清洗——穿透可见）
    expect(io.ops.indexOf('raw:true')).toBeGreaterThanOrEqual(0);
    expect(io.ops.indexOf('raw:true')).toBeLessThan(io.ops.indexOf('write'));
  });

  it('resume：复起同律（复起探测应答同受庇护）', () => {
    const { engine, io, clock } = rig();
    clock.advance(0); // 首帧出
    engine.suspend();
    io.reset(); // ops 一并清——只看复起段
    engine.resume();
    expect(io.ops.indexOf('raw:true')).toBeGreaterThanOrEqual(0);
    expect(io.ops.indexOf('raw:true')).toBeLessThan(io.ops.indexOf('write'));
  });
});

describe('双形态模式串（单源常量严格对称反序）', () => {
  it('inline 缺省：无 1049 备屏进出', () => {
    const { engine, io } = rig();
    expect(io.frames[0]).not.toContain('\x1b[?1049h');
    engine.dispose();
    const last = io.frames[io.frames.length - 1];
    expect(last).toBe(LEAVE_INLINE);
    expect(last).not.toContain('\x1b[?1049l');
  });

  it('alt-screen：1049 进出严格对称（h 先进 / l 后出）', () => {
    const { engine, io } = rig('alt-screen');
    expect(io.frames[0]).toBe(ENTER_ALT); // 1049h 最前
    engine.dispose();
    const last = io.frames[io.frames.length - 1];
    expect(last).toBe(LEAVE_ALT); // 1049l 最后——反序
  });
});

describe('drainInput（终退排空——公开方法位）', () => {
  /** 时钟推进 + 微任务刷新交替驱动，直到 drain promise 收手（帽 maxSteps 防悬死） */
  async function driveDrain(clock: FakeClock, draining: Promise<void>, maxMs: number): Promise<boolean> {
    let done = false;
    void draining.then(() => {
      done = true;
    });
    for (let elapsed = 0; elapsed < maxMs && !done; elapsed += 10) {
      clock.advance(10);
      await Promise.resolve();
      await Promise.resolve();
    }
    return done;
  }

  it('排空收手：数据续窗 / 闲窗静默即止（drain 期输入被吞不进 decoder）', async () => {
    const { engine, io, clock, inputs } = rig();
    clock.advance(0);
    io.reset();
    const draining = engine.drainInput(1000, 50);
    clock.advance(10);
    io.emitInput('a'); // 第一波（swallow 接管——引擎处理器已卸）
    clock.advance(40);
    io.emitInput('b'); // 第二波（lastData 重置——窗续）
    const done = await driveDrain(clock, draining, 2000);
    expect(done).toBe(true);
    expect(inputs).toEqual([]); // drain 期输入被吞——decoder 零事件
    expect(io.pauseCount).toBeGreaterThanOrEqual(1); // 收手停流
  });

  it('运行态调用后恢复：输入处理器重装 + 流复起', async () => {
    const { engine, io, clock, inputs } = rig();
    clock.advance(0);
    io.reset();
    io.resumeCount = 0;
    const draining = engine.drainInput(1000, 50);
    const done = await driveDrain(clock, draining, 2000);
    expect(done).toBe(true);
    expect(io.resumeCount).toBeGreaterThanOrEqual(1); // 恢复放流
    io.emitInput('\r'); // 处理器已重装——事件可达
    expect(inputs).toHaveLength(1);
  });
});

describe('输入接线与协议事件', () => {
  it('结构化输入事件上抛（decoder → 引擎事件面）', () => {
    const { io, inputs } = rig();
    io.emitInput('\x1b[C');
    expect(inputs).toEqual([
      { kind: 'key', key: 'right', ctrl: false, alt: false, shift: false, meta: false, phase: 'press' },
    ]);
  });

  it('焦点回调透传 decoder（notify-osc9）：EngineOptions.onFocus 上抛 CSI I/O', () => {
    const io = new MemoryTerminalIO(40, 6);
    const seen: boolean[] = [];
    const engine = new Engine({ io, onFocus: (focused) => seen.push(focused) });
    engine.start(makeRoot(['x']));
    io.emitInput('\x1b[I\x1b[O');
    expect(seen).toEqual([true, false]); // 透传上抛（进屏模式串已开 1004——应答可达）
    engine.dispose();
  });

  it('kitty 探测落定：keyboardProtocol 事件 + 查询面', () => {
    const { engine, io } = rig();
    const protocols: string[] = [];
    engine.on('keyboardProtocol', (p) => protocols.push(p));
    io.emitInput('\x1b[?1u');
    expect(protocols).toEqual(['kitty']);
    expect(engine.keyboardProtocol).toBe('kitty');
  });

  it('lone-ESC 判定窗定时器：窗到点 settle 出 escape 事件', () => {
    const { io, clock, inputs } = rig();
    io.emitInput('\x1b'); // chunk 末 lone-ESC——挂起
    expect(inputs).toEqual([]);
    clock.advance(31); // 30ms 窗到点
    expect(inputs).toHaveLength(1);
    expect((inputs[0] as KeyEvent).key).toBe('escape');
  });

  it('迟答防御律引擎级锁：跨 chunk 纯双 ESC 零丢键（定时器不重装 + 余量窗对齐）', () => {
    // 冷读闸抓出的计划形回归靶：若 esc 态 ESC ESC 分支重记挂起时刻
    // （escPendingAt = now），第二枚的 settle 窗起点后移而引擎定时器不重装
    // （escapeHandle 门拒）——timer1 到点 elapsed=20<30 不出键且再无定时器，
    // 第二枚 Esc 永丢。改笔 a（分支不动 escPendingAt）下 timer1 按原挂起
    // 时刻判窗，T0+30 到点 elapsed=30≥30 如期交付——本测区分两实现。
    const { io, clock, inputs } = rig();
    io.emitInput('\x1b'); // T0：lone-ESC 挂起——引擎装 timer1（30ms 到 T0+30）
    clock.advance(10); // T0+10：仍在窗内
    io.emitInput('\x1b'); // 第二枚 ESC：前枚立即兑现（无修饰）、当枚续挂起
    expect(inputs).toHaveLength(1);
    expect((inputs[0] as KeyEvent).key).toBe('escape');
    expect((inputs[0] as KeyEvent).alt).toBe(false);
    clock.advance(31); // timer1 于 T0+30 到点（余量窗 elapsed=30≥30）
    expect(inputs).toHaveLength(2);
    expect((inputs[1] as KeyEvent).key).toBe('escape');
    expect((inputs[1] as KeyEvent).alt).toBe(false);
  });

  it('lone-ESC 装排门换锚形自愈：旧定时器早到空转须重排——Esc 不丢、后键不误判 alt', () => {
    // 定谳回归靶（2026-09-21 修复批）：T0 挂起装 timer1 → T0+5 续段把旧挂起
    // 消解（CSI ? u 应答完成）且 chunk 尾起新挂起（锚 T0+5）——装排被「在飞
    // 门」拒；timer1 于 T0+30 到点 settle 因 elapsed=25<30 空转，修前无人重
    // 装 → 新挂起永失 Esc 裁决、后键 'q' 误判 alt+q（修前实测事件恰
    // [{key:'q',alt:true}] 零 escape）。修后定时器到点仍挂起即按当前锚点差
    // 值自愈重排，T0+35 到点交 Esc。
    const { io, clock, inputs } = rig();
    io.emitInput('\x1b'); // T0：lone-ESC 挂起——引擎装 timer1（T0+30 到点）
    clock.advance(5); // T0+5
    io.emitInput('[?u\x1b'); // kitty 探测应答消解旧挂起 + 尾起新挂起（锚 T0+5）——门拒装
    expect(inputs).toEqual([]); // 应答整序吞 + 新挂起未决——零事件
    clock.advance(26); // T0+31：timer1 于 T0+30 早到空转（elapsed=25<30）
    expect(inputs).toEqual([]); // 窗仍未满——不提前决（两实现同绿）
    clock.advance(5); // T0+36 > 锚+窗（T0+35）——自愈重排定时器到点 settle
    expect(inputs).toEqual([
      { kind: 'key', key: 'escape', ctrl: false, alt: false, shift: false, meta: false, phase: 'press' },
    ]); // 修前红：新挂起永失 Esc 裁决——零事件
    io.emitInput('q'); // 挂起已清、地面态——后键落文本（修前 esc 态误判 alt+q）
    expect(inputs).toEqual([
      { kind: 'key', key: 'escape', ctrl: false, alt: false, shift: false, meta: false, phase: 'press' },
      { kind: 'text', text: 'q' },
    ]);
  });

  it('suspend 收 lone-ESC 窗定时器（与 dispose 对称）——复起后装排门干净', () => {
    // 定谳回归靶：suspend() 修前只 cancelFrame 不 cancelEscapeTimer——挂起窗
    // 内旧定时器残飞；复起后新 Esc 同款被在飞门拒（配合上例自愈重排终可决，
    // 但残飞定时器属交出面不对称）。dispose 双收（frame + escape）——suspend
    // 须同形。
    const { engine, io, clock, inputs } = rig();
    clock.advance(0); // 首帧落地——帧定时器基线归零
    io.emitInput('\x1b'); // lone-ESC 挂起——装判定窗定时器
    expect(clock.pending()).toBe(1);
    engine.suspend();
    expect(clock.pending()).toBe(0); // 修前红：escape 定时器残飞（只收了 frame）
    engine.resume();
    clock.advance(0); // 复起首帧
    io.emitInput('\x1b'); // 复起后新挂起——装排门须干净可装
    clock.advance(31);
    expect(inputs).toEqual([
      { kind: 'key', key: 'escape', ctrl: false, alt: false, shift: false, meta: false, phase: 'press' },
    ]);
  });

  it('OSC 回调透传 decoder（B2）：EngineOptions.onOsc 上抛 OSC 10/11 应答', () => {
    const io = new MemoryTerminalIO(40, 6);
    const oscSeen: string[] = [];
    const engine = new Engine({ io, onOsc: (osc) => oscSeen.push(osc) });
    engine.start(makeRoot(['x']));
    io.emitInput('\x1b]11;rgb:1e1e/1e1e/1e1e\x07\x1b]10;rgb:ffff/ffff/ffff\x1b\\');
    expect(oscSeen).toEqual(['11;rgb:1e1e/1e1e/1e1e', '10;rgb:ffff/ffff/ffff']);
    engine.dispose();
  });
});

/** 内存化 ProcessTerminalIO 替身（满足 instanceof ProcessTerminalIO 以测试 armExitRestore 硬退钩，不触真 stdio） */
class StubProcessIO extends ProcessTerminalIO {
  public readonly frames: string[] = [];
  public readonly ops: string[] = [];
  public raw = false;
  override write(data: string): void {
    this.frames.push(data);
    this.ops.push(`write:${data}`);
  }
  override size(): { columns: number; rows: number } {
    return { columns: 40, rows: 6 };
  }
  override setRawMode(enable: boolean): void {
    this.raw = enable;
    this.ops.push(`raw:${enable}`);
  }
  override isRaw(): boolean {
    return this.raw;
  }
  override pause(): void {}
  override resume(): void {}
  override onInput(): () => void {
    return () => {};
  }
  override onResize(): () => void {
    return () => {};
  }
}

/** 捕获本次回调中向 process 'exit' 新挂的监听器（测试硬退复原钩，不触发真实进程退出） */
function captureExitListener(fn: () => void): (() => void) | undefined {
  const before = new Set(process.listeners('exit'));
  fn();
  const after = process.listeners('exit');
  return after.find((l) => !before.has(l)) as (() => void) | undefined;
}

const ENTER_ALT_NO_MOUSE = '\x1b[?1049h' + ENTER_INLINE;
const LEAVE_ALT_NO_MOUSE = LEAVE_INLINE + '\x1b[?1049l';
const ENTER_MOUSE = '\x1b[?1002h\x1b[?1006h';
const LEAVE_MOUSE = '\x1b[?1006l\x1b[?1002l';

describe('鼠标在场标志与动态开关（B2——七处写出位对称合成）', () => {
  it('alt-screen 缺省 mouseEnabled=true：保持既有副屏进出模式串零变更', () => {
    const { engine, io } = rig('alt-screen');
    expect(engine.isMouseEnabled).toBe(true);
    expect(io.frames[0]).toBe(ENTER_ALT);
    engine.suspend();
    expect(io.frames[io.frames.length - 1]).toBe(LEAVE_ALT);
    engine.resume();
    expect(io.frames[io.frames.length - 1]).toBe(ENTER_ALT);
    engine.dispose();
    expect(io.frames[io.frames.length - 1]).toBe(LEAVE_ALT);
  });

  it('alt-screen mouseEnabled=false：start/suspend/resume/dispose 四生命点均无鼠标序列', () => {
    const io = new MemoryTerminalIO(40, 6);
    const clock = new FakeClock();
    const engine = new Engine({
      io,
      screen: 'alt-screen',
      mouseEnabled: false,
      now: clock.now,
      schedule: clock.schedule,
      cancelSchedule: clock.cancel,
    });
    expect(engine.isMouseEnabled).toBe(false);
    engine.start(makeRoot(['owned']));
    expect(io.frames[0]).toBe(ENTER_ALT_NO_MOUSE);
    expect(io.frames[0]).not.toContain('1002');
    expect(io.frames[0]).not.toContain('1006');

    engine.suspend();
    expect(io.frames[io.frames.length - 1]).toBe(LEAVE_ALT_NO_MOUSE);

    engine.resume();
    expect(io.frames[io.frames.length - 1]).toBe(ENTER_ALT_NO_MOUSE);

    engine.dispose();
    expect(io.frames[io.frames.length - 1]).toBe(LEAVE_ALT_NO_MOUSE);
  });

  it('运行期 setMouseEnabled 翻转写出 ENTER_MOUSE/LEAVE_MOUSE（幂等零冗余），并联动 suspend/resume/dispose', () => {
    const io = new MemoryTerminalIO(40, 6);
    const clock = new FakeClock();
    const engine = new Engine({
      io,
      screen: 'alt-screen',
      mouseEnabled: false,
      now: clock.now,
      schedule: clock.schedule,
      cancelSchedule: clock.cancel,
    });
    engine.start(makeRoot(['owned']));
    io.reset();

    // 假→假：幂等零写
    engine.setMouseEnabled(false);
    expect(io.frames).toEqual([]);

    // 假→真：即时写 ENTER_MOUSE
    engine.setMouseEnabled(true);
    expect(engine.isMouseEnabled).toBe(true);
    expect(io.frames).toEqual([ENTER_MOUSE]);

    // 真→真：幂等零写
    io.reset();
    engine.setMouseEnabled(true);
    expect(io.frames).toEqual([]);

    // 鼠标在场期间挂起/复起：对称带出/带入鼠标段
    engine.suspend();
    expect(io.frames[io.frames.length - 1]).toBe(LEAVE_ALT);
    io.reset();
    engine.resume();
    expect(io.frames[0]).toBe(ENTER_ALT);

    // 真→假：即时写 LEAVE_MOUSE，其后 dispose 不再写 LEAVE_MOUSE
    io.reset();
    engine.setMouseEnabled(false);
    expect(engine.isMouseEnabled).toBe(false);
    expect(io.frames).toEqual([LEAVE_MOUSE]);
    io.reset();
    engine.dispose();
    expect(io.frames).toEqual([LEAVE_ALT_NO_MOUSE]);
  });

  it('idle / suspended 态调用 setMouseEnabled 仅更新标志不写字节，待 start / resume 生效', () => {
    const io = new MemoryTerminalIO(40, 6);
    const clock = new FakeClock();
    const engine = new Engine({
      io,
      screen: 'alt-screen',
      mouseEnabled: true,
      now: clock.now,
      schedule: clock.schedule,
      cancelSchedule: clock.cancel,
    });
    // idle 态关闭：不写字节，start 时按 false 合成
    engine.setMouseEnabled(false);
    expect(io.frames).toEqual([]);
    expect(engine.isMouseEnabled).toBe(false);
    engine.start(makeRoot(['owned']));
    expect(io.frames[0]).toBe(ENTER_ALT_NO_MOUSE);

    // suspended 态开启：不写字节，resume 时按 true 合成
    engine.suspend();
    io.reset();
    engine.setMouseEnabled(true);
    expect(io.frames).toEqual([]);
    expect(engine.isMouseEnabled).toBe(true);
    engine.resume();
    expect(io.frames[0]).toBe(ENTER_ALT);
    engine.dispose();
  });

  it('inline 形态零鼠标位：setMouseEnabled 不写出任何鼠标序列且 isMouseEnabled 恒 false', () => {
    const { engine, io } = rig('inline');
    expect(engine.isMouseEnabled).toBe(false);
    io.reset();
    engine.setMouseEnabled(true);
    expect(engine.isMouseEnabled).toBe(false);
    expect(io.frames).toEqual([]);
    engine.dispose();
  });

  it('硬退复原钩（第 5 处生命写点）按当前 mouseActive 动态对称合成 LEAVE_MODES', () => {
    const io = new StubProcessIO();
    const engine = new Engine({ io, screen: 'alt-screen', mouseEnabled: false });
    try {
      const listener = captureExitListener(() => engine.start(makeRoot(['owned'])));
      expect(listener).toBeDefined();

      // 鼠标关态硬退：不含 LEAVE_MOUSE
      io.frames.length = 0;
      listener?.();
      expect(io.frames).toEqual([LEAVE_ALT_NO_MOUSE]);

      // 运行期动态开启鼠标后硬退：必须包含 LEAVE_MOUSE（对称反序）
      engine.setMouseEnabled(true);
      io.frames.length = 0;
      listener?.();
      expect(io.frames).toEqual([LEAVE_ALT]);
    } finally {
      engine.dispose();
    }
  });
});

describe('discardPendingInput 窄面挂起输入弃置（B2）', () => {
  it("scope='escape'：收 lone-ESC 定时器并弃 ESC 挂起，保留在途 IME 预编辑与粘贴体", () => {
    const { engine, io, clock, inputs } = rig();
    clock.advance(0); // 首帧落定——timer 账归零

    // 先建立 IME 预编辑在场（跟随窗 100ms 内前缀扩展）
    io.emitInput('\x1b[0;;20013u'); // '中' committed
    clock.advance(50);
    io.emitInput('\x1b[0;;20013:22269u'); // '中国' preedit（未提交）
    inputs.length = 0;

    // 挂起一枚 lone-ESC（装 30ms 判定窗定时器）
    io.emitInput('\x1b');
    expect(clock.pending()).toBe(1);

    engine.discardPendingInput('escape');
    expect(clock.pending()).toBe(0); // 定时器已收
    clock.advance(40); // 越过原 30ms 窗：不得冒出延迟 escape
    expect(inputs).toEqual([]);

    // 后续 '[A' 按地面文本解（而非拼接成上箭头）→ 同时打断并冲刷保留的 IME 预编辑
    io.emitInput('\r');
    expect(inputs).toEqual([
      { kind: 'ime', text: '中国', committed: true },
      { kind: 'key', key: 'enter', ctrl: false, alt: false, shift: false, meta: false, phase: 'press' },
    ]);

    // 粘贴体在途调用 'escape'：粘贴态保全
    inputs.length = 0;
    io.emitInput('\x1b[200~前半');
    engine.discardPendingInput('escape');
    io.emitInput('后半\x1b[201~');
    expect(inputs).toEqual([{ kind: 'paste', text: '前半后半' }]);
    engine.dispose();
  });

  it("scope='escape+preedit'：同弃 lone-ESC 与 IME 预编辑，仍保留在途粘贴体；不改动 suspend 全量弃置", () => {
    const { engine, io, clock, inputs } = rig();
    clock.advance(0);

    // 建立 IME 预编辑 + lone-ESC 双挂起
    io.emitInput('\x1b[0;;20013u');
    clock.advance(50);
    io.emitInput('\x1b[0;;20013:22269u');
    inputs.length = 0;
    io.emitInput('\x1b');
    expect(clock.pending()).toBe(1);

    engine.discardPendingInput('escape+preedit');
    expect(clock.pending()).toBe(0);
    clock.advance(40);
    expect(inputs).toEqual([]);

    // 后续 '\r' 仅出 enter，不再冲刷旧预编辑（已被弃置）
    io.emitInput('\r');
    expect(inputs).toEqual([
      { kind: 'key', key: 'enter', ctrl: false, alt: false, shift: false, meta: false, phase: 'press' },
    ]);

    // 粘贴体在途调用 'escape+preedit'：粘贴态仍保全
    inputs.length = 0;
    io.emitInput('\x1b[200~甲');
    engine.discardPendingInput('escape+preedit');
    io.emitInput('乙\x1b[201~');
    expect(inputs).toEqual([{ kind: 'paste', text: '甲乙' }]);

    // 对照：suspend() 既有全量 discardPending 行为不动（在途粘贴转吸收态被吞）
    inputs.length = 0;
    io.emitInput('\x1b[200~将被吞');
    engine.suspend();
    engine.resume();
    io.emitInput('残尾\x1b[201~');
    expect(inputs).toEqual([]);
    engine.dispose();
  });
});

describe('N4 硬退诊断注入位（B2——EngineOptions.exitDiagnostic / writeDiagnostic）', () => {
  it('exitDiagnostic 返回非空串：先写 LEAVE_MODES + raw:false 复原终端，再写一行折叠诊断', () => {
    const io = new StubProcessIO();
    const diagLines: string[] = [];
    const order: string[] = [];
    const engine = new Engine({
      io,
      screen: 'alt-screen',
      mouseEnabled: false,
      exitDiagnostic: () => {
        order.push('diag-eval');
        return '[crash] session=s1 phase=running';
      },
      writeDiagnostic: (line) => {
        order.push('diag-write');
        diagLines.push(line);
      },
    });
    // 观测写出时序：复原必须在诊断前完成
    const origWrite = io.write.bind(io);
    io.write = (data: string) => {
      order.push('io-write');
      origWrite(data);
    };
    const origRaw = io.setRawMode.bind(io);
    io.setRawMode = (enable: boolean) => {
      order.push(`io-raw:${enable}`);
      origRaw(enable);
    };
    try {
      const listener = captureExitListener(() => engine.start(makeRoot(['owned'])));
      expect(listener).toBeDefined();
      order.length = 0;
      listener?.();
      expect(diagLines).toEqual(['[crash] session=s1 phase=running']);
      expect(order).toEqual(['io-write', 'io-raw:false', 'diag-eval', 'diag-write']);
    } finally {
      engine.dispose();
    }
  });

  it('exitDiagnostic 返回 null 或抛错：零诊断写出且不阻塞硬退复原', () => {
    const io = new StubProcessIO();
    const diagLines: string[] = [];
    const engineNull = new Engine({
      io,
      screen: 'alt-screen',
      exitDiagnostic: () => null,
      writeDiagnostic: (line) => diagLines.push(line),
    });
    try {
      const listener = captureExitListener(() => engineNull.start(makeRoot(['owned'])));
      listener?.();
      expect(diagLines).toEqual([]);
    } finally {
      engineNull.dispose();
    }

    const engineThrow = new Engine({
      io,
      screen: 'alt-screen',
      exitDiagnostic: () => {
        throw new Error('diag boom');
      },
      writeDiagnostic: (line) => diagLines.push(line),
    });
    try {
      const listener = captureExitListener(() => engineThrow.start(makeRoot(['owned'])));
      expect(() => listener?.()).not.toThrow();
      expect(diagLines).toEqual([]);
    } finally {
      engineThrow.dispose();
    }
  });

  it('【冷读乙 #1 修前红】exitDiagnostic 多行折叠为单行、纯空白零写出、剥除 ESC/BEL/NUL 控制字符', () => {
    const io = new StubProcessIO();
    const diagLines: string[] = [];
    // 多行 + C0/ESC/C1 控制字符 → 折叠单行并剥控制符
    const engineMulti = new Engine({
      io,
      screen: 'alt-screen',
      exitDiagnostic: () => '  line1\nline2\r\n\x1b[2J\x07\x00\u009bline3  ',
      writeDiagnostic: (line) => diagLines.push(line),
    });
    try {
      const listener = captureExitListener(() => engineMulti.start(makeRoot(['owned'])));
      listener?.();
      expect(diagLines).toEqual(['line1 line2 [2Jline3']);
    } finally {
      engineMulti.dispose();
    }

    // 纯空白 / 仅换行零写出
    for (const blank of ['', '   \n\r\t  '] as const) {
      const blankLines: string[] = [];
      const engineBlank = new Engine({
        io,
        screen: 'alt-screen',
        exitDiagnostic: () => blank,
        writeDiagnostic: (line) => blankLines.push(line),
      });
      try {
        const listener = captureExitListener(() => engineBlank.start(makeRoot(['owned'])));
        listener?.();
        expect(blankLines).toEqual([]);
      } finally {
        engineBlank.dispose();
      }
    }
  });
});
