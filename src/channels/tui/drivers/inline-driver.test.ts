/**
 * `InlineDriver` 回归锁（屏幕模型 B1——tui-screen 设计稿 §2.3 / §2.6 / §8.5 / §10 B1）：
 * 1. B1 接缝字节等同锁（覆盖常规流式、repaint、resize、fixed 行级差分——与直调 MainScreen 逐字节一致）；
 * 2. `discardPendingInput('escape')` 只弃 lone-ESC 保留在途 IME preedit vs
 *    `discardPendingInput('escape+preedit')` 一并弃 preedit 双锁；
 * 3. N4 `exitDiagnostic`（R75）+ R74 ED 0 双锁（全档与挂起档两硬退复原钩严格按
 *    `LEAVE_MAIN → ED 0 → 折叠一行诊断` 定序写出，null / 空串零写出且退出码不变）；
 * 4. R176 Startup 语境：`start()` 后首帧未画前直接 `openFull` 进入 1049 副屏、支持
 *    `requestRepaint` 与输入路由、关闭后干净恢复主屏。
 */
import { describe, expect, it } from 'vitest';
import {
  CellGrid,
  MemoryTerminalIO,
  ProcessTerminalIO,
  type CellBuffer,
  type InputEvent,
  type Region,
} from '../../engine/index.js';
import { MainScreen } from '../backend/main-screen.js';
import { LiveTranscript } from '../backend/transcript.js';
import type { OverlayContent } from '../overlay/overlay.js';
import { builtinPalette, resolveTheme } from '../theme/index.js';
import {
  ENTER_MAIN,
  ERASE_BELOW,
  InlineDriver,
  LEAVE_MAIN,
  SCROLL_REGION_RESET,
  inlineSurfaceOptions,
} from './inline-driver.js';
import type { FixedLayout } from './screen-driver.js';

/** 确定性假钟（与 tui-backend.test ManualClock 同构——lone-ESC 30ms 窗精确可控） */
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

/** 构造固定区段测试布局（与直建 CellGrid 逐格等价） */
function makeFixedLayout(
  columns: number,
  lines: readonly string[],
  cursor?: { row: number; col: number },
): FixedLayout {
  return {
    columns,
    total: lines.length,
    segments: lines.map((text, idx) => ({
      id: idx === 0 ? 'editor' : 'status',
      height: 1,
      render: (buffer: CellBuffer, region: Region) => {
        buffer.writeText(region.row, region.col, text);
        if (cursor !== undefined && idx === cursor.row) {
          buffer.setCursor(region.row, cursor.col);
        }
      },
    })),
  };
}

/** 构造与 makeFixedLayout 逐格等价的裸 CellGrid（字节等同锁对照真源） */
function makeDirectGrid(columns: number, lines: readonly string[], cursor?: { row: number; col: number }): CellGrid {
  const grid = new CellGrid(columns, lines.length);
  for (let i = 0; i < lines.length; i++) {
    grid.writeText(i, 0, lines[i]!);
  }
  if (cursor !== undefined) {
    grid.setCursor(cursor.row, cursor.col);
  }
  return grid;
}

describe('InlineDriver B1 接缝字节等同锁', () => {
  it('常规流式、fixed 行级差分、appendTransient、repaint、resize 与直调 MainScreen 逐字节等价', () => {
    const COLS = 80;
    const ROWS = 16;
    const ioDriver = new MemoryTerminalIO(COLS, ROWS);
    const ioDirect = new MemoryTerminalIO(COLS, ROWS);
    const theme = resolveTheme(builtinPalette('dark'), '16');
    const transcript = new LiveTranscript({ theme });

    const driver = new InlineDriver(ioDriver, { fixedHeight: 4 });
    const screen = new MainScreen(ioDirect, { fixedHeight: 4 });

    driver.start();
    screen.start();
    // 剔除 start 进屏模式串（仅归驱动层），自首帧正文起逐阶段核对字节完全相等
    ioDriver.reset();
    ioDirect.reset();

    // 1. 固定区首画 + 行级差分（仅改第一行、第二行不变）
    const layout1 = makeFixedLayout(COLS, ['› hello', 'status: idle'], { row: 0, col: 7 });
    driver.setFixedLayout(layout1);
    screen.setFixed(makeDirectGrid(COLS, ['› hello', 'status: idle'], { row: 0, col: 7 }));
    expect(ioDriver.bytes).toBe(ioDirect.bytes);

    ioDriver.reset();
    ioDirect.reset();
    const layout2 = makeFixedLayout(COLS, ['› hello world', 'status: idle'], { row: 0, col: 13 });
    driver.setFixedLayout(layout2);
    screen.setFixed(makeDirectGrid(COLS, ['› hello world', 'status: idle'], { row: 0, col: 13 }));
    expect(ioDriver.bytes).toBe(ioDirect.bytes);

    // 2. 常规流式（开槽 → 续流 → 定稿）+ lastFrameBytes / releaseBacklogActive 观测一致
    transcript.applyEvent(
      { sessionId: 's1', event: { type: 'message_end', message: { role: 'user', content: 'hi', timestamp: 1 } } },
      true,
    );
    transcript.applyEvent({ sessionId: 's1', event: { type: 'message_start', role: 'assistant' } }, true);
    transcript.applyEvent(
      {
        sessionId: 's1',
        event: {
          type: 'message_update',
          role: 'assistant',
          partial: { role: 'assistant', content: [{ type: 'text', text: 'alpha' }], timestamp: 2 },
        },
      },
      true,
    );
    const stream1 = [...transcript.snapshot];
    ioDriver.reset();
    ioDirect.reset();
    driver.present({ blocks: stream1, offset: transcript.trimmedBlockCount }, { now: 100 });
    screen.present(stream1, transcript.trimmedBlockCount, { now: 100 });
    expect(ioDriver.bytes).toBe(ioDirect.bytes);
    expect(driver.lastFrameBytes).toBeGreaterThan(0);
    expect(driver.lastFrameBytes).toBe(screen.lastSlotFrameBytes);
    expect(driver.releaseBacklogActive).toBe(screen.releaseBacklogActive);

    transcript.applyEvent(
      {
        sessionId: 's1',
        event: {
          type: 'message_update',
          role: 'assistant',
          partial: { role: 'assistant', content: [{ type: 'text', text: 'alpha\nbeta' }], timestamp: 2 },
        },
      },
      true,
    );
    const stream2 = [...transcript.snapshot];
    ioDriver.reset();
    ioDirect.reset();
    driver.present({ blocks: stream2, offset: transcript.trimmedBlockCount }, { now: 120 });
    screen.present(stream2, transcript.trimmedBlockCount, { now: 120 });
    expect(ioDriver.bytes).toBe(ioDirect.bytes);

    transcript.applyEvent(
      {
        sessionId: 's1',
        event: {
          type: 'message_end',
          message: { role: 'assistant', content: [{ type: 'text', text: 'alpha\nbeta' }], timestamp: 2 },
        },
      },
      true,
    );
    const settled = [...transcript.snapshot];
    ioDriver.reset();
    ioDirect.reset();
    driver.present({ blocks: settled, offset: transcript.trimmedBlockCount }, { now: 150 });
    screen.present(settled, transcript.trimmedBlockCount, { now: 150 });
    expect(ioDriver.bytes).toBe(ioDirect.bytes);

    // 3. 瞬时行直写
    ioDriver.reset();
    ioDirect.reset();
    driver.appendTransient(['• 瞬时通知']);
    screen.appendTransient(['• 瞬时通知']);
    expect(ioDriver.bytes).toBe(ioDirect.bytes);

    // 4. repaint 权威重画
    ioDriver.reset();
    ioDirect.reset();
    driver.repaint({ blocks: settled, offset: transcript.trimmedBlockCount });
    screen.repaint(settled, transcript.trimmedBlockCount);
    expect(ioDriver.bytes).toBe(ioDirect.bytes);

    // 5. resize：即刻 retakeGeometry + 防抖后 handleResize
    ioDriver.columns = 60;
    ioDriver.rows = 12;
    ioDirect.columns = 60;
    ioDirect.rows = 12;
    ioDriver.reset();
    ioDirect.reset();
    driver.retakeGeometry();
    screen.retakeGeometry();
    expect(ioDriver.bytes).toBe(ioDirect.bytes);
    expect(driver.geometry).toEqual({ columns: 60, rows: 12, ownsScreen: false, mouseReachable: false });

    ioDriver.reset();
    ioDirect.reset();
    driver.handleResize({ blocks: settled, offset: transcript.trimmedBlockCount });
    screen.handleResize(settled, transcript.trimmedBlockCount);
    expect(ioDriver.bytes).toBe(ioDirect.bytes);

    driver.stop();
  });
});

describe('InlineDriver discardPendingInput(scope) 双锁', () => {
  it("scope='escape' 只弃在途 lone-ESC 并保留在途 IME 预编辑", () => {
    const io = new MemoryTerminalIO(80, 12);
    const clock = new ManualClock();
    const events: InputEvent[] = [];
    const driver = new InlineDriver(io, {
      schedule: clock.schedule,
      cancelSchedule: clock.cancel,
      now: clock.now,
      escapeWindowMs: 30,
      onEvent: (ev) => events.push(ev),
    });
    driver.start();

    // 路一：lone-ESC 挂起 → discardPendingInput('escape') → 推进时钟 50ms 零 escape 事件
    io.emitInput('\x1b');
    driver.discardPendingInput('escape');
    clock.advance(50);
    expect(events.filter((e) => e.kind === 'key' && e.key === 'escape')).toEqual([]);

    // 路二：在途 IME 预编辑（'中' 首达提交 → '中国' 前缀链进 preedit）→
    // discardPendingInput('escape') 不弃预编辑 → 回车冲刷后 '中国' 完整提交
    events.length = 0;
    io.emitInput('\x1b[0;;20013u'); // '中'
    io.emitInput('\x1b[0;;20013:22269u'); // preedit '中国'
    driver.discardPendingInput('escape');
    events.length = 0;
    io.emitInput('\r');
    const committed = events.filter((e) => e.kind === 'ime' && e.committed);
    expect(committed.some((e) => e.kind === 'ime' && e.text === '中国')).toBe(true);

    driver.stop();
  });

  it("scope='escape+preedit' 同时弃置在途 lone-ESC 与 IME 预编辑", () => {
    const io = new MemoryTerminalIO(80, 12);
    const clock = new ManualClock();
    const events: InputEvent[] = [];
    const driver = new InlineDriver(io, {
      schedule: clock.schedule,
      cancelSchedule: clock.cancel,
      now: clock.now,
      escapeWindowMs: 30,
      onEvent: (ev) => events.push(ev),
    });
    driver.start();

    // 路一：lone-ESC 挂起 → discardPendingInput('escape+preedit') → 零 escape 事件
    io.emitInput('\x1b');
    driver.discardPendingInput('escape+preedit');
    clock.advance(50);
    expect(events.filter((e) => e.kind === 'key' && e.key === 'escape')).toEqual([]);

    // 路二：在途 IME 预编辑 → discardPendingInput('escape+preedit') → 回车零预编辑冲刷提交
    io.emitInput('\x1b[0;;20013u'); // '中'
    io.emitInput('\x1b[0;;20013:22269u'); // preedit '中国'
    driver.discardPendingInput('escape+preedit');
    events.length = 0;
    io.emitInput('\r');
    const committed = events.filter((e) => e.kind === 'ime' && e.committed);
    expect(committed).toEqual([]);
    expect(events.some((e) => e.kind === 'key' && e.key === 'enter')).toBe(true);

    driver.stop();
  });
});

describe('InlineDriver N4 exitDiagnostic（R75）与 R74 ED 0 硬退复原钩双锁', () => {
  /** 捕获 ProcessTerminalIO 子类：通过 instanceof 门同时把每次 write 记入共享时序账 */
  class OrderedCapturingProcessIO extends ProcessTerminalIO {
    readonly log: { kind: 'write' | 'diag'; payload: string }[] = [];
    captured = '';
    override write(data: string): void {
      this.captured += data;
      this.log.push({ kind: 'write', payload: data });
    }
    override setRawMode(_raw: boolean): void {
      // 测试不触真 tty raw mode
    }
  }

  it('全档 armExitRestore：非 null 诊断按 LEAVE_MAIN → ED 0 → 折叠一行诊断定序写出且退出码不变', () => {
    const io = new OrderedCapturingProcessIO();
    const diagLines: string[] = [];
    const driver = new InlineDriver(io, {
      exitDiagnostic: () => '致命错误：状态损坏\n详情见 crash.log\r\n会话：abc12345',
      writeDiagnostic: (line) => {
        diagLines.push(line);
        io.log.push({ kind: 'diag', payload: line });
      },
    });
    const prevExitCode = process.exitCode;
    const before = new Set(process.listeners('exit'));
    driver.start();
    const added = process.listeners('exit').filter((l) => !before.has(l));
    expect(added).toHaveLength(1);
    io.log.length = 0;
    io.captured = '';

    (added[0] as () => void)(); // 直调硬退复原钩（零副作用）

    const leaveIdx = io.log.findIndex((e) => e.kind === 'write' && e.payload.includes(LEAVE_MAIN));
    const ed0Idx = io.log.findIndex(
      (e) => e.kind === 'write' && e.payload.includes(SCROLL_REGION_RESET) && e.payload.includes(ERASE_BELOW),
    );
    const diagIdx = io.log.findIndex((e) => e.kind === 'diag');
    expect(leaveIdx).toBeGreaterThanOrEqual(0);
    expect(ed0Idx).toBeGreaterThan(leaveIdx); // LEAVE_MAIN → ED 0
    expect(diagIdx).toBeGreaterThan(ed0Idx); // ED 0 → 诊断行
    expect(diagLines).toEqual(['致命错误：状态损坏 详情见 crash.log 会话：abc12345']); // 折叠为一行，无换行符
    expect(process.exitCode).toBe(prevExitCode); // 进程退出码不变

    driver.stop();
  });

  it('挂起档 armSuspendExitRestore：副屏退场（1049l）→ ED 0 → 折叠一行诊断定序写出', () => {
    const io = new OrderedCapturingProcessIO();
    const diagLines: string[] = [];
    const driver = new InlineDriver(io, {
      exitDiagnostic: () => '挂起态崩溃\n见 crash.log',
      writeDiagnostic: (line) => {
        diagLines.push(line);
        io.log.push({ kind: 'diag', payload: line });
      },
    });
    const before = new Set(process.listeners('exit'));
    driver.start();
    const altView: OverlayContent = {
      measure: () => 1,
      render: (buf, region) => buf.writeText(region.row, region.col, 'alt-panel'),
      handleEvent: () => true,
    };
    driver.openFull(altView);
    const added = process.listeners('exit').filter((l) => !before.has(l));
    expect(added.length).toBeGreaterThanOrEqual(1);
    io.log.length = 0;
    io.captured = '';

    (added[0] as () => void)(); // 挂起档硬退钩（注册早于副屏 Engine 钩）

    const altLeaveIdx = io.log.findIndex((e) => e.kind === 'write' && e.payload.includes('\x1b[?1049l'));
    const ed0Idx = io.log.findIndex(
      (e) => e.kind === 'write' && e.payload.includes(SCROLL_REGION_RESET) && e.payload.includes(ERASE_BELOW),
    );
    const diagIdx = io.log.findIndex((e) => e.kind === 'diag');
    expect(altLeaveIdx).toBeGreaterThanOrEqual(0);
    expect(ed0Idx).toBeGreaterThan(altLeaveIdx);
    expect(diagIdx).toBeGreaterThan(ed0Idx);
    expect(diagLines).toEqual(['挂起态崩溃 见 crash.log']);
    expect(driver.lifecycle).toBe('disposed');

    // 清理进程监听避免泄漏
    for (const fn of added) process.removeListener('exit', fn as () => void);
  });

  it('exitDiagnostic 返回 null 或空串时零写出、进程退出码不变', () => {
    for (const value of [null, '', '   \n\t  '] as const) {
      const io = new OrderedCapturingProcessIO();
      const diagLines: string[] = [];
      const driver = new InlineDriver(io, {
        exitDiagnostic: () => value,
        writeDiagnostic: (line) => diagLines.push(line),
      });
      const prevExitCode = process.exitCode;
      const before = new Set(process.listeners('exit'));
      driver.start();
      const added = process.listeners('exit').filter((l) => !before.has(l));
      expect(added).toHaveLength(1);
      io.captured = '';

      (added[0] as () => void)();

      expect(io.captured).toContain(LEAVE_MAIN);
      expect(io.captured).toContain(ERASE_BELOW);
      expect(diagLines).toEqual([]); // 零写出
      expect(process.exitCode).toBe(prevExitCode);

      driver.stop();
    }
  });

  it('【冷读甲 F-1 / F-2 修前红】stdout 写失败（EPIPE）不吞 raw 交还与 fd 2 诊断行，且诊断行剥除 ESC/BEL/NUL 控制字符', () => {
    const io = new OrderedCapturingProcessIO();
    const diagLines: string[] = [];
    const rawCalls: boolean[] = [];
    const origWrite = io.write.bind(io);
    const origSetRawMode = io.setRawMode.bind(io);
    io.setRawMode = (on: boolean) => {
      rawCalls.push(on);
      origSetRawMode(on);
    };
    const driver = new InlineDriver(io, {
      exitDiagnostic: () => 'boom \x1b[2J\x07\x00\u009b end\ttab',
      writeDiagnostic: (line) => diagLines.push(line),
    });
    const before = new Set(process.listeners('exit'));
    driver.start();
    const added = process.listeners('exit').filter((l) => !before.has(l));
    expect(added).toHaveLength(1);
    rawCalls.length = 0;
    // 注入 stdout EPIPE 故障：硬退钩内 raw 交还与 fd 2 诊断行均不得被连坐跳过
    io.write = () => {
      throw new Error('EPIPE');
    };
    (added[0] as () => void)();
    expect(rawCalls).toEqual([false]);
    expect(diagLines).toEqual(['boom [2J end\ttab']);
    io.write = origWrite;
    driver.stop();
  });
});

describe('InlineDriver R176 Startup 语境：首帧未画前直开 openFull', () => {
  it('start() 后未调用 present/setFixedLayout 直接开启 1049 副屏，支持 requestRepaint 与关闭恢复', () => {
    const io = new MemoryTerminalIO(80, 12);
    const mainEvents: InputEvent[] = [];
    const altEvents: InputEvent[] = [];
    let label = 'startup-picker-v1';
    let closedCount = 0;

    const driver = new InlineDriver(io, {
      onEvent: (ev) => mainEvents.push(ev),
    });
    driver.start();
    io.reset(); // 清空 start 字节，此时未调用过 present 或 setFixedLayout

    const view: OverlayContent = {
      measure: () => 1,
      render: (buffer, region) => {
        buffer.writeText(region.row, region.col, label);
      },
      handleEvent: (ev) => {
        altEvents.push(ev);
        return true;
      },
      onClosed: () => {
        closedCount += 1;
      },
    };

    const handle = driver.openFull(view);
    expect(handle).not.toBeNull();
    expect(driver.fullOpen).toBe(true);
    expect(driver.lifecycle).toBe('suspended');
    expect(io.bytes).toContain(LEAVE_MAIN);
    expect(io.bytes).toContain('\x1b[?1049h');
    expect(io.bytes).toContain('startup-picker-v1');

    // 输入路由归副屏、不泄主屏
    io.emitInput('j');
    expect(altEvents.length).toBeGreaterThanOrEqual(1);
    expect(mainEvents).toEqual([]);

    // requestRepaint 驱动副屏更新
    label = 'startup-picker-v2';
    io.reset();
    handle!.requestRepaint();
    expect(io.bytes).toContain('startup-picker-v2');

    // 关闭恢复回主屏：出 1049 + 进主屏模式串 + onClosed 触发 + 后续主屏输入恢复
    io.reset();
    handle!.close();
    expect(handle!.closed).toBe(true);
    expect(driver.fullOpen).toBe(false);
    expect(driver.lifecycle).toBe('running');
    expect(closedCount).toBe(1);
    expect(io.bytes).toContain('\x1b[?1049l');
    expect(io.bytes).toContain(ENTER_MAIN);

    io.emitInput('a');
    expect(mainEvents.some((e) => e.kind === 'text' && e.text === 'a')).toBe(true);

    driver.stop();
  });
});

describe('InlineDriver.inlineSurfaceOptions（设计稿 §6.2 inline 降级表单源——B4 冷读甲 ⑫）', () => {
  it('inline 折算常量恒定：ownsScreen false / above-composer / mouseReachable false / maxHeight null / separateStatusLine false；可选声明位透传', () => {
    expect(inlineSurfaceOptions()).toEqual({
      ownsScreen: false,
      popupPlacement: 'above-composer',
      mouseReachable: false,
      maxHeight: null,
      separateStatusLine: false,
      overlayTop: undefined,
      unfocused: undefined,
      composerGap: undefined,
    });
    expect(inlineSurfaceOptions({ overlayTop: 3, unfocused: true, composerGap: true })).toMatchObject({
      overlayTop: 3,
      unfocused: true,
      composerGap: true,
    });
    // 必选位不被编排层入参改写（inline 折算恒定——逐字节等价的构造保证）
    expect(inlineSurfaceOptions({ ownsScreen: true, popupPlacement: 'overlay', maxHeight: 8 })).toMatchObject({
      ownsScreen: false,
      popupPlacement: 'above-composer',
      maxHeight: null,
    });
  });
});

describe('Phase 0 P0-1 / P0-2：LEAVE_MAIN 安全复位、armSuspendExitRestore 定序、resume 光标失效与 withFrame', () => {
  class OrderedCapturingProcessIO extends ProcessTerminalIO {
    readonly log: { kind: 'write' | 'diag'; payload: string }[] = [];
    override write(data: string): void {
      this.log.push({ kind: 'write', payload: data });
    }
    override setRawMode(_raw: boolean): void {
      // 测试不触真 tty raw mode
    }
  }

  it('LEAVE_MAIN 尾补 \\x1b[?2026l\\x1b[?25h，ENTER_MAIN 维持无 1049h 与无 ?25l（P0-2）', () => {
    expect(ENTER_MAIN).not.toContain('\x1b[?1049h');
    expect(ENTER_MAIN).not.toContain('\x1b[?25l');
    expect(LEAVE_MAIN.endsWith('\x1b[?2026l\x1b[?25h')).toBe(true);
    expect(LEAVE_MAIN).toBe('\x1b[<u\x1b[?1004l\x1b[?2004l\x1b[?2026l\x1b[?25h');
  });

  it('armSuspendExitRestore：1049l 之后、R75 诊断之前写出 ?2026l → SCROLL_REGION_RESET + ED 0 → ?25h（P0-2）', () => {
    const io = new OrderedCapturingProcessIO();
    const driver = new InlineDriver(io, {
      exitDiagnostic: () => '挂起崩溃诊断',
      writeDiagnostic: (line) => io.log.push({ kind: 'diag', payload: line }),
    });
    const before = new Set(process.listeners('exit'));
    driver.start();
    const altView: OverlayContent = {
      measure: () => 1,
      render: (buf, region) => buf.writeText(region.row, region.col, 'alt'),
      handleEvent: () => true,
    };
    driver.openFull(altView);
    const added = process.listeners('exit').filter((l) => !before.has(l));
    io.log.length = 0;

    (added[0] as () => void)();

    const altLeaveIdx = io.log.findIndex((e) => e.kind === 'write' && e.payload.includes('\x1b[?1049l'));
    const restoreIdx = io.log.findIndex(
      (e) =>
        e.kind === 'write' &&
        e.payload.includes('\x1b[?2026l') &&
        e.payload.includes(SCROLL_REGION_RESET) &&
        e.payload.includes(ERASE_BELOW) &&
        e.payload.includes('\x1b[?25h'),
    );
    const diagIdx = io.log.findIndex((e) => e.kind === 'diag');
    expect(altLeaveIdx).toBeGreaterThanOrEqual(0);
    expect(restoreIdx).toBeGreaterThan(altLeaveIdx);
    expect(diagIdx).toBeGreaterThan(restoreIdx);
    const payload = io.log[restoreIdx]!.payload;
    // 串内序：?2026l 先于 SCROLL_REGION_RESET/ED 0，?25h 殿后
    expect(payload.indexOf('\x1b[?2026l')).toBeLessThan(payload.indexOf(SCROLL_REGION_RESET));
    expect(payload.indexOf(ERASE_BELOW)).toBeLessThan(payload.indexOf('\x1b[?25h'));

    for (const fn of added) process.removeListener('exit', fn as () => void);
  });

  it('suspend → resume 调用 invalidateCursorState：复起后同固定区网格须重同步光标而不短路（P0-1 / P0-2）', () => {
    const io = new MemoryTerminalIO(80, 12);
    const driver = new InlineDriver(io, { fixedHeight: 2 });
    driver.start();
    const layout = makeFixedLayout(80, ['› ready', 'status'], { row: 0, col: 7 });
    driver.setFixedLayout(layout);

    // 复起前同网格短路验证
    io.reset();
    driver.setFixedLayout(layout);
    expect(io.frames).toHaveLength(0);

    // 挂起再复起（尺寸不变，retakeGeometry 为 no-op；仅靠 invalidateCursorState 破除短路）
    driver.suspend('handoff');
    driver.resume();
    io.reset();
    driver.setFixedLayout(layout);
    expect(io.frames).toHaveLength(1);
    expect(io.bytes).toContain('\x1b[?2026h\x1b[?25l');
    expect(io.bytes.endsWith('\x1b[11;8H\x1b[?25h\x1b[?2026l')).toBe(true);

    driver.stop();
  });

  it('withFrame 透传 MainScreen：将 setFixedLayout + present 合并为单次 io.write 与单对 DEC 2026（P0-1）', () => {
    const io = new MemoryTerminalIO(80, 12);
    const driver = new InlineDriver(io, { fixedHeight: 2 });
    const theme = resolveTheme(builtinPalette('dark'), '16');
    const transcript = new LiveTranscript({ theme });
    driver.start();
    const layout = makeFixedLayout(80, ['› msg', 'status'], { row: 0, col: 5 });
    transcript.applyEvent(
      { sessionId: 's1', event: { type: 'message_end', message: { role: 'user', content: 'hi', timestamp: 1 } } },
      true,
    );
    io.reset();
    driver.withFrame(() => {
      driver.setFixedLayout(layout);
      driver.present({ blocks: transcript.snapshot, offset: transcript.trimmedBlockCount });
    });
    expect(io.frames).toHaveLength(1);
    expect(io.frames[0]!.split('\x1b[?2026h').length - 1).toBe(1);
    expect(io.frames[0]!.split('\x1b[?2026l').length - 1).toBe(1);
    driver.stop();
  });
});
