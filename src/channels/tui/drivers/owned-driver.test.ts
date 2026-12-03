/**
 * `OwnedDriver` 驱动私有用例（屏幕模型 B6——tui-screen 设计稿 §2.2 `OwnedDriver` 行 / §2.3 /
 * §2.6 / §8.4 / §8.5 / §9.2 / §10 B6 验收）：只测字节与几何，不测 AI 生成文本。
 *
 * 1. 常驻 Engine 编舞：1049 进出恰一次、主屏态零 `1002` / `1006` 字节、首帧同步落盘
 *    （进屏到首帧之间零空白 tick——假钟不推进即有帧）、suspend / resume 往返
 *    （`Engine.suspend` 复 priorRaw——外编得到 cooked 终端）、stop 复原严格反序；
 * 2. full 视图 = 同屏换根：入 `ViewStack`（`presentation(): 'full'`——仅供路由与门控）、
 *    鼠标字节对称（开 `?1002h` `?1006h` / 关 `?1006l` `?1002l`，含在场时 suspend / resume 往返）、
 *    收屏通知单源 = `view.onClosed`（`ViewStack.closeEntry` 触发恰一次——关层路径不重调）；
 * 3. 双监听零字节：共享 io 同一时刻只有一个在听（`io.onInput` 监听数恰 1、单字节单事件）；
 * 4. X10 首达降级（直注 `CSI M` 形）：DECRST 1006 / 1002 字节在场 + 鼠标在场标志清 +
 *    进程级闩（其后 `openFull` 不再写 1002h / 1006h、`mouseReachable` 钳 false）；
 * 5. 挂起期崩溃诊断钩（Engine.suspend 解除硬退钩后由驱动补挂起档——写序：复原完成后经
 *    `foldExitDiagnostic` 单源写一行；null 零写出）；
 * 6. 多会话：每会话一份 `TranscriptView`（阅读位互不串、LRU 帽逐出最旧）、会话切换重建、
 *    瞬时行进尾随单元、主题修订号换装逐出重排；
 * 7. 转录交互层供给：`transcriptInteraction`（follow null / 离底非空；全量可见离底态不带提示）、
 *    `handleTranscriptKey`（离底滚动键消费；全量可见离底态滚动键不消费、enter / esc 清态）、
 *    ctrl+t 呈现切换、detailed 态下会话级开关无效帧。
 */
import { describe, expect, it } from 'vitest';
import {
  MemoryTerminalIO,
  ProcessTerminalIO,
  type CellBuffer,
  type InputEvent,
  type KeyEvent,
  type Region,
} from '../../engine/index.js';
import { builtinPalette, resolveTheme } from '../theme/index.js';
import { ViewStack, type FixedLayout, type FixedSegment, type TranscriptRowSource } from '../surface/index.js';
import { OwnedDriver } from './owned-driver.js';

/** 进屏公共尾（Engine ENTER_COMMON——两形态共用）与出屏公共头 */
const ENTER_COMMON = '\x1b[?25l\x1b[?2004h\x1b[?1004h\x1b[>5u\x1b[?u\x1b[c';
const LEAVE_COMMON = '\x1b[<u\x1b[?1004l\x1b[?2004l\x1b[?25h';
const ENTER_MOUSE = '\x1b[?1002h\x1b[?1006h';
const LEAVE_MOUSE = '\x1b[?1006l\x1b[?1002l';

const count = (out: string, seq: string): number => out.split(seq).length - 1;

/** 假钟（lone-ESC 30ms 窗与帧率帽精确可控；不推进即零帧——首帧同步性判据） */
class ManualClock {
  public t = 0;
  private seq = 0;
  private timers: { id: number; at: number; fn: () => void }[] = [];
  public readonly now = (): number => this.t;
  public readonly schedule = (fn: () => void, ms: number): unknown => {
    const id = ++this.seq;
    this.timers.push({ id, at: this.t + ms, fn });
    return id;
  };
  public readonly cancel = (handle: unknown): void => {
    this.timers = this.timers.filter((timer) => timer.id !== handle);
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

/** 文本段夹具 */
function textSeg(id: 'editor' | 'status' | 'popup', height: number, label: string): FixedSegment {
  return {
    id,
    height,
    cursorOwner: id === 'editor',
    render: (buffer: CellBuffer, region: Region) => {
      for (let r = 0; r < region.height; r++) buffer.writeText(region.row + r, region.col, `${label}-${r}`);
    },
  };
}

function basicLayout(): FixedLayout {
  const segments = [textSeg('editor', 3, 'ed'), textSeg('status', 1, 'st')];
  return { columns: 80, segments, total: 4 };
}

const THEME = resolveTheme(builtinPalette('dark'), '16');

function userBlocks(n: number): TranscriptRowSource['blocks'] {
  return Array.from({ length: n }, (_, i) => ({
    kind: 'user' as const,
    text: `块-${String(i).padStart(2, '0')}`,
    theme: THEME,
  }));
}

/** 全屏视图夹具（OverlayContent——owned 下由驱动包一层 `presentation(): 'full'` 入栈） */
function fullView(label: string, onClosed?: () => void) {
  return {
    measure: () => 1,
    render: (buffer: CellBuffer, region: Region) => buffer.writeText(region.row, region.col, label),
    handleEvent: (_ev: InputEvent) => true,
    ...(onClosed !== undefined ? { onClosed } : {}),
  };
}

/** 剥 ANSI 后的可见文本（粗粒度「可见行文本」断言面） */
function visibleText(out: string): string {
  return out.replace(/\x1b\[[0-9;?<>]*[A-Za-z]/g, '').replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '');
}

describe('OwnedDriver 常驻 Engine 编舞（1049 进出 / 主屏态零鼠标字节 / 首帧同步）', () => {
  it('start：1049 进屏恰一次、无 1002 / 1006、raw 先于模式串；stop：出屏严格反序、1049l 恰一次；dispose 幂等', () => {
    const io = new MemoryTerminalIO(80, 24);
    const driver = new OwnedDriver(io, {});
    driver.setFixedLayout(basicLayout());
    driver.start();
    expect(count(io.bytes, '\x1b[?1049h')).toBe(1);
    expect(io.bytes.startsWith('\x1b[?1049h' + ENTER_COMMON)).toBe(true);
    expect(io.bytes).not.toContain('\x1b[?1002');
    expect(io.bytes).not.toContain('\x1b[?1006');
    expect(io.ops[0]).toBe('raw:true'); // raw 先于探测模式串（进屏序律）
    expect(io.raw).toBe(true);
    expect(driver.lifecycle).toBe('running');
    expect(driver.geometry).toEqual({ columns: 80, rows: 24, ownsScreen: true, mouseReachable: false });
    expect(io.bytes).toContain('ed-0'); // 首帧同步落盘
    expect(io.bytes).toContain('st-0');
    io.reset();
    driver.stop();
    expect(count(io.bytes, '\x1b[?1049l')).toBe(1);
    expect(io.bytes.startsWith(LEAVE_COMMON + '\x1b[?1049l')).toBe(true); // 出屏严格对称反序
    expect(io.bytes).not.toContain(LEAVE_MOUSE); // 主屏态从未开鼠标——出屏不写关停串
    expect(driver.lifecycle).toBe('disposed');
    expect(io.raw).toBe(false);
    io.reset();
    driver.dispose();
    expect(io.bytes).toHaveLength(0); // 幂等零写出
  });

  it('首帧就绪才进屏：假钟不推进即有完整首帧（布局 + 行集先于 start 就位——零空白 tick）', () => {
    const io = new MemoryTerminalIO(80, 24);
    const clock = new ManualClock();
    const driver = new OwnedDriver(io, { schedule: clock.schedule, cancelSchedule: clock.cancel, now: clock.now });
    driver.setFixedLayout(basicLayout());
    driver.present({ blocks: userBlocks(2), offset: 0 });
    driver.start();
    // 不推进假钟：进屏模式串一写 + 首帧一写 = 恰两写（首帧不经调度——零空白 tick）
    expect(io.frames.length).toBe(2);
    expect(io.frames[0]).toContain('\x1b[?1049h');
    expect(io.frames[1]).toContain('\x1b[?2026h'); // 帧内容经 DECSET 2026 同步输出包裹
    expect(visibleText(io.bytes)).toContain('块-00');
    expect(io.bytes).toContain('ed-0');
  });

  it("suspend('external-editor') → 1049l + raw 复先验（cooked 交编辑器）；resume → 1049h 重进 + 全量重绘", () => {
    const io = new MemoryTerminalIO(80, 24);
    const events: InputEvent[] = [];
    const hooks: string[] = [];
    const driver = new OwnedDriver(io, {
      onEvent: (ev) => events.push(ev),
      onFullSuspend: () => hooks.push('suspended'),
      onFullResume: () => hooks.push('resumed'),
    });
    driver.setFixedLayout(basicLayout());
    driver.start();
    io.reset();
    driver.suspend('external-editor');
    expect(driver.lifecycle).toBe('suspended');
    expect(io.bytes.startsWith(LEAVE_COMMON + '\x1b[?1049l')).toBe(true);
    expect(io.raw).toBe(false); // 复 priorRaw——外编得到 cooked 终端正是所需
    expect(hooks).toEqual(['suspended']);
    io.emitInput('x'); // 挂起期残听防御——引擎闸门
    expect(events).toEqual([]);
    io.reset();
    driver.resume();
    expect(driver.lifecycle).toBe('running');
    expect(io.bytes.startsWith('\x1b[?1049h' + ENTER_COMMON)).toBe(true);
    expect(io.raw).toBe(true);
    expect(hooks).toEqual(['suspended', 'resumed']);
    expect(io.bytes).toContain('ed-0'); // 全量重绘
    io.emitInput('x');
    expect(events.map((e) => (e.kind === 'text' ? e.text : e.kind))).toEqual(['x']);
    // restoreRaw 在 owned 下为 no-op（Engine.suspend 已复 priorRaw）
    driver.suspend('shell');
    driver.restoreRaw?.();
    expect(io.raw).toBe(false);
    driver.resume();
    driver.stop();
  });

  it('lastFrameBytes = 上帧 diff 字节；releaseBacklogActive 恒 false；requestFrame 合并请帧', () => {
    const io = new MemoryTerminalIO(80, 24);
    const driver = new OwnedDriver(io, {});
    driver.setFixedLayout(basicLayout());
    driver.start();
    io.reset();
    driver.setFixedLayout(basicLayout());
    driver.requestFrame();
    expect(io.bytes).toBe(''); // 内容与光标双零——整帧零写出
    expect(driver.lastFrameBytes).toBe(0);
    driver.setFixedLayout({
      columns: 80,
      segments: [textSeg('editor', 3, 'ed2'), textSeg('status', 1, 'st')],
      total: 4,
    });
    expect(io.bytes).toContain('ed2-0');
    expect(driver.lastFrameBytes).toBeGreaterThan(0);
    expect(io.bytes.length).toBeGreaterThanOrEqual(driver.lastFrameBytes);
    expect(driver.releaseBacklogActive).toBe(false);
    driver.stop();
  });
});

describe('OwnedDriver openFull = 同屏换根（§2.6 / R-d：鼠标字节对称 + ViewStack 路由门控 + onClosed 单源）', () => {
  it('full 视图入栈仅供路由与门控；开 → 1002h 1006h，关 → 1006l 1002l；收屏通知单源 = view.onClosed 恰一次', () => {
    const io = new MemoryTerminalIO(80, 24);
    const stack = new ViewStack();
    const driver = new OwnedDriver(io, { viewStack: stack });
    driver.setFixedLayout(basicLayout());
    driver.start();
    io.reset();
    let closed = 0;
    const handle = driver.openFull(fullView('FULLVIEW', () => (closed += 1)));
    expect(handle).not.toBeNull();
    expect(driver.fullOpen).toBe(true);
    expect(stack.size).toBe(1);
    expect(stack.topPresentation()).toBe('full');
    expect(stack.hasFullView()).toBe(true);
    expect(io.bytes).toContain('FULLVIEW'); // 同屏换根——零 1049 往返
    expect(io.bytes).not.toContain('\x1b[?1049');
    expect(io.bytes.endsWith(ENTER_MOUSE)).toBe(true);
    expect(driver.geometry.mouseReachable).toBe(true);
    expect(driver.lifecycle).toBe('running'); // 主屏不挂起
    io.reset();
    handle!.requestRepaint();
    expect(io.bytes).toBe(''); // 内容零变——零写出
    driver.closeFull();
    expect(driver.fullOpen).toBe(false);
    expect(stack.size).toBe(0);
    expect(closed).toBe(1); // ViewStack.closeEntry 单源触发
    expect(io.bytes.startsWith(LEAVE_MOUSE)).toBe(true);
    expect(io.bytes).toContain('ed-0'); // 换根回 owned 帧
    expect(driver.geometry.mouseReachable).toBe(false);
    handle!.close(); // 幂等——不重调 onClosed
    expect(closed).toBe(1);
    driver.closeFull();
    expect(closed).toBe(1);
    // 已有 full 视图在场再 open → null（无嵌套）
    const second = driver.openFull(fullView('SECOND'));
    expect(second).not.toBeNull();
    expect(driver.openFull(fullView('THIRD'))).toBeNull();
    second!.close();
    driver.stop();
  });

  it('full 视图在场时 suspend / resume 往返：出屏 LEAVE_MOUSE + 1049l、复起 1049h + ENTER_MOUSE（按标志对称写出）', () => {
    const io = new MemoryTerminalIO(80, 24);
    const driver = new OwnedDriver(io, { viewStack: new ViewStack() });
    driver.setFixedLayout(basicLayout());
    driver.start();
    driver.openFull(fullView('FULLVIEW'));
    io.reset();
    driver.suspend('external-editor');
    expect(io.bytes.startsWith(LEAVE_MOUSE + LEAVE_COMMON + '\x1b[?1049l')).toBe(true);
    io.reset();
    driver.resume();
    expect(io.bytes.startsWith('\x1b[?1049h' + ENTER_COMMON + ENTER_MOUSE)).toBe(true);
    expect(driver.fullOpen).toBe(true);
    expect(io.bytes).toContain('FULLVIEW');
    driver.closeFull();
    expect(count(io.bytes, LEAVE_MOUSE)).toBe(1);
    driver.stop();
  });

  it('stop 在 full 视图在场：收屏（onClosed 单源）+ 出屏按标志写 LEAVE_MOUSE', () => {
    const io = new MemoryTerminalIO(80, 24);
    const stack = new ViewStack();
    const driver = new OwnedDriver(io, { viewStack: stack });
    driver.setFixedLayout(basicLayout());
    driver.start();
    let closed = 0;
    driver.openFull(fullView('FULLVIEW', () => (closed += 1)));
    io.reset();
    driver.stop();
    expect(closed).toBe(1);
    expect(stack.size).toBe(0);
    expect(io.bytes).toContain(LEAVE_MOUSE);
    expect(count(io.bytes, '\x1b[?1049l')).toBe(1);
    expect(io.bytes).not.toContain('ed-0'); // 终退不画 owned 帧
  });
});

describe('OwnedDriver 输入所有权（§8.4 双监听零字节）与透传四项', () => {
  it('共享 io 同一时刻只有一个在听：监听数恰 1、单字节单事件；OSC 11 应答与焦点回执透传', () => {
    const io = new MemoryTerminalIO(80, 24);
    const events: InputEvent[] = [];
    const osc: string[] = [];
    const focus: boolean[] = [];
    const driver = new OwnedDriver(io, {
      onEvent: (ev) => events.push(ev),
      onOsc: (data) => osc.push(data),
      onFocus: (f) => focus.push(f),
    });
    driver.setFixedLayout(basicLayout());
    driver.start();
    expect((io as unknown as { inputListeners: Set<unknown> }).inputListeners.size).toBe(1);
    io.emitInput('a');
    expect(events.filter((e) => e.kind === 'text')).toHaveLength(1);
    io.emitInput('\x1b]11;rgb:0000/0000/0000\x07');
    expect(osc).toEqual(['11;rgb:0000/0000/0000']);
    io.emitInput('\x1b[I');
    expect(focus).toEqual([true]);
    // suspend 后零监听（残听防御）；resume 重装恰一
    driver.suspend('shell');
    expect((io as unknown as { inputListeners: Set<unknown> }).inputListeners.size).toBe(0);
    driver.resume();
    expect((io as unknown as { inputListeners: Set<unknown> }).inputListeners.size).toBe(1);
    driver.stop();
  });

  it('X10 首达降级（直注 CSI M 形）：DECRST 1006 / 1002 在场 + 鼠标标志清 + 进程级闩（其后 openFull 不再写 1002h / 1006h）', () => {
    const io = new MemoryTerminalIO(80, 24);
    const stack = new ViewStack();
    const driver = new OwnedDriver(io, { viewStack: stack });
    driver.setFixedLayout(basicLayout());
    driver.start();
    const handle = driver.openFull(fullView('FULLVIEW'));
    expect(driver.geometry.mouseReachable).toBe(true);
    io.reset();
    io.emitInput('\x1b[M' + ' !!'); // X10 形：bare CSI M + 三字节坐标
    expect(io.bytes).toContain(LEAVE_MOUSE);
    expect(driver.geometry.mouseReachable).toBe(false);
    handle!.close();
    io.reset();
    const again = driver.openFull(fullView('FULLVIEW-2'));
    expect(again).not.toBeNull();
    expect(io.bytes).not.toContain('\x1b[?1002h');
    expect(io.bytes).not.toContain('\x1b[?1006h');
    expect(driver.geometry.mouseReachable).toBe(false);
    // 闩在场：关时亦不写关停串（标志未置 true——Engine.setMouseEnabled 未翻转零写出）
    again!.close();
    expect(io.bytes).not.toContain(LEAVE_MOUSE);
    driver.stop();
  });

  it("discardPendingInput('escape') 经引擎窄面弃置 lone-ESC 挂起（陈键不落入新开键面）", () => {
    const io = new MemoryTerminalIO(80, 24);
    const clock = new ManualClock();
    const events: InputEvent[] = [];
    const driver = new OwnedDriver(io, {
      schedule: clock.schedule,
      cancelSchedule: clock.cancel,
      now: clock.now,
      onEvent: (ev) => events.push(ev),
    });
    driver.setFixedLayout(basicLayout());
    driver.start();
    io.emitInput('\x1b'); // lone-ESC 挂起（30ms 判定窗）
    driver.discardPendingInput('escape');
    clock.advance(100);
    expect(events).toEqual([]);
    driver.stop();
  });
});

describe('OwnedDriver 挂起期崩溃诊断钩（对称 InlineDriver.armSuspendExitRestore——N4 R75）', () => {
  class OrderedCapturingProcessIO extends ProcessTerminalIO {
    log: { kind: 'write' | 'raw' | 'diag'; payload: string }[] = [];
    captured = '';
    override write(data: string): void {
      this.captured += data;
      this.log.push({ kind: 'write', payload: data });
    }
    override setRawMode(raw: boolean): void {
      this.log.push({ kind: 'raw', payload: String(raw) });
    }
  }

  it('挂起后驱动补挂起档钩：onBeforeHardExit → 探测关 → raw 交还 → osc 复原 → 折叠一行诊断（终退复原之后）', () => {
    const io = new OrderedCapturingProcessIO();
    const calls: string[] = [];
    const diagLines: string[] = [];
    const driver = new OwnedDriver(io, {
      exitDiagnostic: () => '挂起态崩溃\n见 crash.log',
      writeDiagnostic: (line) => {
        diagLines.push(line);
        io.log.push({ kind: 'diag', payload: line });
      },
      onBeforeHardExit: () => calls.push('before'),
      onExitProbeClose: () => calls.push('probe'),
      onExitOscRestore: () => calls.push('osc'),
    });
    const before = new Set(process.listeners('exit'));
    driver.setFixedLayout(basicLayout());
    driver.start();
    driver.suspend('external-editor');
    const added = process.listeners('exit').filter((l) => !before.has(l));
    expect(added).toHaveLength(1); // Engine 解除自身钩后恰一枚挂起档钩
    io.log.length = 0;
    (added[0] as () => void)();
    const rawIdx = io.log.findIndex((e) => e.kind === 'raw' && e.payload === 'false');
    const diagIdx = io.log.findIndex((e) => e.kind === 'diag');
    expect(calls).toEqual(['before', 'probe', 'osc']);
    expect(rawIdx).toBeGreaterThanOrEqual(0);
    expect(diagIdx).toBeGreaterThan(rawIdx); // 复原完成后才写诊断行
    expect(diagLines).toEqual(['挂起态崩溃 见 crash.log']);
    expect(process.exitCode).toBeUndefined();
    driver.resume();
    expect(process.listeners('exit').filter((l) => !before.has(l))).toHaveLength(1); // 复起重武装引擎全档钩
    driver.stop();
    expect(process.listeners('exit').filter((l) => !before.has(l))).toHaveLength(0);
  });

  it('诊断返 null 零写出；挂起档钩在 resume 后解除（不叠钩）', () => {
    const io = new OrderedCapturingProcessIO();
    const diagLines: string[] = [];
    const driver = new OwnedDriver(io, { exitDiagnostic: () => null, writeDiagnostic: (line) => diagLines.push(line) });
    const before = new Set(process.listeners('exit'));
    driver.setFixedLayout(basicLayout());
    driver.start();
    driver.suspend('shell');
    const added = process.listeners('exit').filter((l) => !before.has(l));
    expect(added).toHaveLength(1);
    (added[0] as () => void)();
    expect(diagLines).toEqual([]);
    driver.resume();
    driver.suspend('external-editor');
    expect(process.listeners('exit').filter((l) => !before.has(l)).length).toBe(1);
    driver.stop();
  });
});

describe('OwnedDriver 转录视图供给（多会话 / 瞬时行 / 主题修订 / 呈现切换）', () => {
  function makeRows(n: number): TranscriptRowSource {
    return { blocks: userBlocks(n), offset: 0 };
  }

  it('多会话：每会话一份 TranscriptView（阅读位互不串）、权威重建清尾随、LRU 帽逐出最旧', () => {
    const io = new MemoryTerminalIO(80, 24);
    const driver = new OwnedDriver(io, { sessionViewCap: 2 });
    driver.setFixedLayout({ columns: 80, segments: [textSeg('status', 1, 'st')], total: 1 });
    driver.start();
    driver.selectSession?.('A');
    driver.present(makeRows(12));
    io.reset();
    expect(
      driver.handleTranscriptKey?.({
        kind: 'key',
        key: 'pageup',
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
        phase: 'press',
      }),
    ).toBe(true);
    expect(driver.transcriptInteraction?.kind).toBe('scrolled');
    expect(io.bytes).not.toContain('\x1b[?1049'); // 会话内滚动——零 1049
    // B：自有阅读位（底随）；瞬时行进 B 的尾随缓冲并可见
    driver.selectSession?.('B');
    driver.present(makeRows(1));
    expect(driver.transcriptInteraction).toBeNull();
    io.reset();
    driver.appendTransient(['提示-B']);
    expect(visibleText(io.bytes)).toContain('提示-B');
    // 回 A：阅读位保留
    driver.selectSession?.('A');
    driver.present(makeRows(12));
    expect(driver.transcriptInteraction?.kind).toBe('scrolled');
    // B 权威重建（repaint）：尾随清空、旧行经 EL 清（diff 驱动重建——零 1049）
    driver.selectSession?.('B');
    io.reset();
    driver.repaint(makeRows(1));
    expect(visibleText(io.bytes)).not.toContain('提示-B');
    expect(io.bytes).toContain('\x1b[K');
    expect(io.bytes).not.toContain('\x1b[?1049');
    // LRU 帽 2：第三会话顶掉最旧的 A
    driver.selectSession?.('C');
    driver.present(makeRows(1));
    driver.selectSession?.('A');
    driver.present(makeRows(12));
    expect(driver.transcriptInteraction).toBeNull(); // A 被逐出——新视图归底随
    driver.stop();
  });

  it('瞬时行进尾随单元（ANSI 行解析为带样式行）；主题修订号递增即逐出重排（缓存键含修订号——换装即逐出）', () => {
    const io = new MemoryTerminalIO(80, 24);
    const clock = new ManualClock();
    const driver = new OwnedDriver(io, { schedule: clock.schedule, cancelSchedule: clock.cancel, now: clock.now });
    driver.setFixedLayout({ columns: 80, segments: [textSeg('status', 1, 'st')], total: 1 });
    driver.start();
    driver.present({ blocks: userBlocks(1), offset: 0, themeRevision: 1 });
    clock.advance(50); // 首帧后的合并帧落地（布局缓存填充）
    expect(driver.layoutCacheStats.entries).toBeGreaterThan(0);
    io.reset();
    driver.appendTransient(['\x1b[2m• 提示行\x1b[0m']);
    clock.advance(50);
    expect(io.bytes).toMatch(/\x1b\[2m• 提示行/); // 样式保真落格（dim 游程原样）
    // 换装：修订号递增 → 旧修订条目即时逐出（帧未落即观测到空缓存），新修订帧重排入账
    driver.present({ blocks: userBlocks(1), offset: 0, themeRevision: 2 });
    expect(driver.layoutCacheStats.entries).toBe(0);
    clock.advance(50);
    expect(driver.layoutCacheStats.entries).toBeGreaterThan(0);
    driver.stop();
  });

  it('ctrl+t 呈现切换：compact ↔ detailed；detailed 态下会话级展开开关无效帧（零写出），退回 compact 后恢复生效', () => {
    const io = new MemoryTerminalIO(80, 24);
    const driver = new OwnedDriver(io, {});
    driver.setFixedLayout({ columns: 80, segments: [textSeg('status', 1, 'st')], total: 1 });
    driver.start();
    const body = Array.from({ length: 12 }, (_, i) => `输出-${String(i + 1).padStart(2, '0')}`);
    const card = (expanded: boolean) => ({
      kind: 'tool-card' as const,
      name: 'bash',
      brief: 'ls',
      status: 'success' as const,
      body,
      diff: false,
      expanded,
      theme: THEME,
      toggleHint: 'ctrl+x o',
    });
    const user = userBlocks(1)[0]!;
    // compact 折叠：卡体仅尾部预览（中段行不在场）
    driver.present({ blocks: [user, card(false)], offset: 0 });
    expect(visibleText(io.bytes)).toContain('输出-12');
    expect(visibleText(io.bytes)).not.toContain('输出-03');
    // compact 态会话级开关有效——展开后全量卡体可见
    io.reset();
    driver.present({ blocks: [user, card(true)], offset: 0 });
    expect(visibleText(io.bytes)).toContain('输出-03');
    // 切 detailed：已是展开形——渲染零变（无效帧）；detailed 态下会话级开关翻回折叠亦零写出
    io.reset();
    expect(driver.toggleTranscriptPresentation()).toBe(true);
    expect(driver.presentation).toBe('detailed');
    expect(io.bytes).toBe('');
    io.reset();
    driver.present({ blocks: [user, card(false)], offset: 0 });
    expect(io.bytes).toBe(''); // 整体 detailed 优先于会话级开关——零字节
    // 退回 compact：会话级开关（现为折叠）恢复生效——卡体收回预览
    io.reset();
    expect(driver.toggleTranscriptPresentation()).toBe(true);
    expect(driver.presentation).toBe('compact');
    expect(visibleText(io.bytes)).not.toContain('输出-03');
    driver.stop();
  });

  it('转录交互层供给：follow 态 null、home / end / ↑↓ 不归转录、pageup 破随；离底态非空带提示；全量可见离底态不带提示、滚动键不消费、enter / esc 清态', () => {
    const io = new MemoryTerminalIO(80, 24);
    const driver = new OwnedDriver(io, {});
    driver.setFixedLayout({ columns: 80, segments: [textSeg('status', 1, 'st')], total: 1 });
    driver.start();
    driver.present(makeRows(12));
    const key = (k: string): KeyEvent => ({
      kind: 'key',
      key: k,
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
      phase: 'press',
    });
    // 底随态：home / end / ↑↓ 不归转录；pageup 破随（接线层只在编辑器翻页为空操作时转来）
    expect(driver.transcriptInteraction).toBeNull();
    expect(driver.handleTranscriptKey?.(key('home'))).toBe(false);
    expect(driver.handleTranscriptKey?.(key('end'))).toBe(false);
    expect(driver.handleTranscriptKey?.(key('up'))).toBe(false);
    expect(driver.handleTranscriptKey?.(key('down'))).toBe(false);
    expect(driver.handleTranscriptKey?.(key('pageup'))).toBe(true);
    const interaction = driver.transcriptInteraction;
    expect(interaction?.kind).toBe('scrolled');
    expect(interaction?.footerText).toContain('enter');
    expect(interaction?.footerText).toContain('esc');
    // 离底态：滚动键恒归转录；end / enter / esc 回最新
    expect(driver.handleTranscriptKey?.(key('pageup'))).toBe(true);
    expect(driver.handleTranscriptKey?.(key('home'))).toBe(true);
    expect(driver.handleTranscriptKey?.(key('end'))).toBe(true);
    expect(driver.transcriptInteraction).toBeNull();
    expect(driver.handleTranscriptKey?.(key('pageup'))).toBe(true);
    expect(driver.handleTranscriptKey?.(key('enter'))).toBe(true);
    expect(driver.transcriptInteraction).toBeNull();
    expect(driver.handleTranscriptKey?.(key('pageup'))).toBe(true);
    expect(driver.handleTranscriptKey?.(key('escape'))).toBe(true);
    expect(driver.transcriptInteraction).toBeNull();
    // 修饰键 / release 相不归转录（透传）
    expect(driver.handleTranscriptKey?.({ ...key('pageup'), ctrl: true })).toBe(false);
    expect(driver.handleTranscriptKey?.({ ...key('pageup'), phase: 'release' })).toBe(false);
    // (l) 全量可见离底态：先离底再拉高视口——interaction 仍 scrolled 但无 footerText；滚动键不消费、enter 清态
    expect(driver.handleTranscriptKey?.(key('pageup'))).toBe(true);
    io.rows = 200;
    io.emitResize(); // 引擎弃旧换新 → 下帧视口 197 行
    io.reset();
    driver.handleResize(makeRows(12));
    const wide = driver.transcriptInteraction;
    expect(wide).toEqual({ kind: 'scrolled' }); // 无提示
    expect(driver.handleTranscriptKey?.(key('pageup'))).toBe(false);
    expect(driver.handleTranscriptKey?.(key('home'))).toBe(false);
    expect(driver.transcriptInteraction).not.toBeNull();
    expect(driver.handleTranscriptKey?.(key('enter'))).toBe(true);
    expect(driver.transcriptInteraction).toBeNull();
    driver.stop();
  });
});

/* ==================================================================================================
 * 屏幕模型 B6 首轮冷读清偿（甲路说明 1 / 3 / 6 + 乙路 S7 / F3-9 边界）——驱动私有用例
 * ================================================================================================== */

/** 引擎输入监听数（共享 io 同一时刻监听数的观测位——双监听零字节律） */
const inputListenerCount = (io: MemoryTerminalIO): number =>
  (io as unknown as { inputListeners: Set<unknown> }).inputListeners.size;

/** 键事件工厂 */
const pressKey = (key: string, over: Partial<KeyEvent> = {}): KeyEvent => ({
  kind: 'key',
  key,
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
  phase: 'press',
  ...over,
});

describe('OwnedDriver resume 同步首帧（甲路说明 1——与 start 对称：进屏到重绘之间零空白 tick）', () => {
  it('假钟不推进：suspend → resume 后即有内容帧（出屏串 + 进屏串 + 内容帧——内容帧不待调度）', () => {
    const io = new MemoryTerminalIO(80, 24);
    const clock = new ManualClock();
    const driver = new OwnedDriver(io, { schedule: clock.schedule, cancelSchedule: clock.cancel, now: clock.now });
    driver.setFixedLayout(basicLayout());
    driver.start();
    io.reset();
    driver.suspend('external-editor');
    expect(io.frames).toHaveLength(1); // 出屏串
    io.reset();
    driver.resume();
    // 不推进假钟：进屏模式串一写 + 内容帧一写（修前红：resume 只经 requestRender 异步排帧——假钟不推进即零内容帧）
    expect(io.frames).toHaveLength(2);
    expect(io.frames[0]).toContain('\x1b[?1049h');
    expect(io.frames[1]).toContain('ed-0'); // 全量重绘同步落地
    // 其后排到的帧零写出（内容与光标双零——不重复写屏）
    clock.advance(50);
    expect(io.frames).toHaveLength(2);
    driver.stop();
  });
});

describe('OwnedDriver X10 首达闩按鼠标在场门控（甲路说明 3）', () => {
  it('主屏态（鼠标未开）到达的 X10 形：只吞不闩——零 1002 / 1006 字节、其后 openFull 照常开鼠标', () => {
    const io = new MemoryTerminalIO(80, 24);
    const stack = new ViewStack();
    const driver = new OwnedDriver(io, { viewStack: stack });
    driver.setFixedLayout(basicLayout());
    driver.start();
    io.reset();
    io.emitInput('\x1b[M' + ' !!'); // 鼠标未开即到达的 X10 形（前一程序残留 / 粘贴体——现实可达性低）
    expect(io.bytes).not.toContain('\x1b[?1006');
    expect(io.bytes).not.toContain('\x1b[?1002'); // 修前红：主屏态写出 DECRST 1006 / 1002
    expect(driver.geometry.mouseReachable).toBe(false);
    // 其后 openFull 照常开鼠标（修前红：进程级闩在场——永不写 1002h / 1006h）
    const handle = driver.openFull(fullView('FULLVIEW'));
    expect(handle).not.toBeNull();
    expect(io.bytes).toContain(ENTER_MOUSE);
    expect(driver.geometry.mouseReachable).toBe(true);
    handle!.close();
    driver.stop();
  });
});

describe('OwnedDriver full 开关往返与挂起档钩在场时的输入所有权（甲路说明 6 补锁）', () => {
  it('full 开 → 关往返：监听数恒 1（开层不另挂、关层不漏卸）、单字节单事件', () => {
    const io = new MemoryTerminalIO(80, 24);
    const events: InputEvent[] = [];
    const driver = new OwnedDriver(io, { viewStack: new ViewStack(), onEvent: (ev) => events.push(ev) });
    driver.setFixedLayout(basicLayout());
    driver.start();
    expect(inputListenerCount(io)).toBe(1);
    const handle = driver.openFull(fullView('FULLVIEW'));
    expect(inputListenerCount(io)).toBe(1);
    handle!.close();
    expect(inputListenerCount(io)).toBe(1);
    io.emitInput('h');
    expect(events.filter((e) => e.kind === 'text')).toHaveLength(1);
    io.emitInput('i');
    expect(events.filter((e) => e.kind === 'text').map((e) => (e.kind === 'text' ? e.text : e))).toEqual(['h', 'i']);
    driver.stop();
    expect(inputListenerCount(io)).toBe(0);
  });

  it('挂起档硬退钩在场（ProcessTerminalIO）时：监听数恰 1、单字节单事件（钩不碰输入管线）', () => {
    class InputCapturingProcessIO extends ProcessTerminalIO {
      captured = '';
      private readonly inputs = new Set<(data: string) => void>();
      override write(data: string): void {
        this.captured += data;
      }
      override onInput(listener: (data: string) => void): () => void {
        this.inputs.add(listener);
        return () => this.inputs.delete(listener);
      }
      emitInput(data: string): void {
        for (const listener of [...this.inputs]) listener(data);
      }
      listenerCount(): number {
        return this.inputs.size;
      }
    }
    const io = new InputCapturingProcessIO();
    const events: InputEvent[] = [];
    const driver = new OwnedDriver(io, { onEvent: (ev) => events.push(ev), writeDiagnostic: () => {} });
    driver.setFixedLayout(basicLayout());
    driver.start();
    const before = new Set(process.listeners('exit'));
    expect(io.listenerCount()).toBe(1);
    driver.suspend('external-editor');
    expect(io.listenerCount()).toBe(0); // 挂起卸监听
    expect(process.listeners('exit').filter((l) => !before.has(l))).toHaveLength(1); // 挂起档钩恰一枚在场
    driver.resume();
    expect(process.listeners('exit').filter((l) => !before.has(l))).toHaveLength(1); // 引擎全档钩重武装
    expect(io.listenerCount()).toBe(1);
    io.emitInput('h');
    io.emitInput('i');
    expect(events.filter((e) => e.kind === 'text').map((e) => (e.kind === 'text' ? e.text : e))).toEqual(['h', 'i']);
    driver.stop();
    expect(process.listeners('exit').filter((l) => !before.has(l))).toHaveLength(0);
  });
});

describe('OwnedDriver 首帧会话记录键（乙路 S7——聚焦会话 id 即首帧记录键）', () => {
  it('注入 initialSessionId：首帧记录即挂该会话（无占位孤儿记录）、selectSession 同会话早退保阅读位', () => {
    const io = new MemoryTerminalIO(80, 24);
    const driver = new OwnedDriver(io, { initialSessionId: 's1', sessionViewCap: 2 });
    const records = (driver as unknown as { records: Map<string, unknown> }).records;
    driver.setFixedLayout({ columns: 80, segments: [textSeg('status', 1, 'st')], total: 1 });
    driver.start();
    driver.present({ blocks: userBlocks(12), offset: 0 });
    expect(records.has('s1')).toBe(true); // 修前红：聚焦会话未知——首帧记录落占位键 ''（成 LRU 孤儿）
    expect(records.has('')).toBe(false);
    expect(driver.handleTranscriptKey?.(pressKey('pageup'))).toBe(true);
    expect(driver.transcriptInteraction?.kind).toBe('scrolled');
    driver.selectSession('s1'); // 首次 onRepaint 即聚焦会话——同会话早退、阅读位原地
    expect(driver.transcriptInteraction?.kind).toBe('scrolled');
    expect(records.size).toBe(1);
    driver.stop();
  });

  it('未注入 initialSessionId：首帧记录落占位键（编排层缺省装配恒注入——本形只锁早退判据不误并他会话记录）', () => {
    const io = new MemoryTerminalIO(80, 24);
    const driver = new OwnedDriver(io, { sessionViewCap: 4 });
    const records = (driver as unknown as { records: Map<string, unknown> }).records;
    driver.setFixedLayout({ columns: 80, segments: [textSeg('status', 1, 'st')], total: 1 });
    driver.start();
    driver.present({ blocks: userBlocks(12), offset: 0 });
    expect(records.size).toBe(1);
    expect(driver.handleTranscriptKey?.(pressKey('pageup'))).toBe(true); // 占位记录离底
    driver.selectSession('s1');
    driver.present({ blocks: userBlocks(12), offset: 0 }); // s1 取新视图——不沿用占位记录的阅读位
    expect(records.size).toBe(2); // 占位记录与 s1 记录分立（占位键视同他会话——不并入）
    expect(driver.transcriptInteraction).toBeNull();
    driver.stop();
  });

  it('flushNow（R91 ② 同步刷帧）：带异步调度器时无需推进假钟即把 setFixedLayout 更新落盘，未启/挂起态无害空转', () => {
    const io = new MemoryTerminalIO(80, 24);
    const clock = new ManualClock();
    const driver = new OwnedDriver(io, {
      schedule: clock.schedule,
      cancelSchedule: clock.cancel,
      now: clock.now,
    });
    // 未启态无害空转
    driver.flushNow();
    expect(io.bytes).toBe('');

    driver.setFixedLayout({ columns: 80, segments: [textSeg('editor', 1, 'INITIAL')], total: 1 });
    driver.start();
    io.bytes = '';

    // 仅 setFixedLayout 在异步调度器下尚未落盘，调 flushNow() 同步写出
    driver.setFixedLayout({ columns: 80, segments: [textSeg('editor', 1, 'SHUTDOWN')], total: 1 });
    expect(io.bytes).toBe('');
    driver.flushNow();
    expect(io.bytes).toContain('SHUTDOWN-0');

    // 挂起态无害空转
    driver.suspend('external-editor');
    io.bytes = '';
    driver.flushNow();
    expect(io.bytes).toBe('');
    driver.stop();
  });
});

describe('OwnedDriver isFullyVisible 边界（乙路 F3-9——协调者补充项 (l) 全量可见判据 ±1 行）', () => {
  it('内容恰等转录区高 → 全量可见（离底态不带提示）；少 1 行 → 非全量可见（带提示）', () => {
    const io = new MemoryTerminalIO(80, 12);
    const driver = new OwnedDriver(io, {});
    driver.setFixedLayout({ columns: 80, segments: [textSeg('status', 1, 'st')], total: 1 });
    driver.start();
    // 5 个 user 块 = 19 行（首块 3 行：正文 + 块后空行；其余各带 1 行前垫共 4 行）；矮视口（12 行）离底
    driver.present({ blocks: userBlocks(5), offset: 0 });
    expect(driver.handleTranscriptKey?.(pressKey('pageup'))).toBe(true);
    expect(driver.transcriptInteraction?.footerText).toBeDefined();
    // 21 行屏：底部区 1 + gap 1 → 转录区 19 行 = 内容 19 行——恰满一屏即全量可见（无提示）
    io.rows = 21;
    io.emitResize();
    io.reset();
    driver.handleResize({ blocks: userBlocks(5), offset: 0 });
    expect(driver.transcriptInteraction).toEqual({ kind: 'scrolled' }); // 仍离底、无 footerText
    expect(visibleText(io.bytes)).not.toContain('回到底部');
    // 20 行屏：转录区 18 行 < 内容 19 行——少 1 行即非全量可见，提示回场
    io.rows = 20;
    io.emitResize();
    io.reset();
    driver.handleResize({ blocks: userBlocks(5), offset: 0 });
    expect(driver.transcriptInteraction?.footerText).toBeDefined();
    driver.stop();
  });
});
