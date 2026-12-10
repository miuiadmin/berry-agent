/**
 * 态⑤ 物理屏回放锁（@xterm/headless 吃 TuiBackend 真字节序列——与 main-screen.test.ts
 * 同法）：80×24 / 120×40 两形下断言实占行（头行 + 详情行恒两行）、条纹→条形、
 * 读数段、完成行照出、缓动到点两行全退。手动钟确定性驱动，无真实终端依赖。
 */
import { Terminal } from '@xterm/headless';
import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '../../../contracts/index.js';
import { MemoryTerminalIO } from '../../engine/index.js';
import { COMPACTION_SETTLE_MAX_MS } from '../status/compaction-progress.js';
import { TuiBackend } from './tui-backend.js';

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

const S = 's-probe';

function makeRig(cols: number, rows: number) {
  const io = new MemoryTerminalIO(cols, rows);
  const clock = new ManualClock();
  const backend = new TuiBackend(io, {
    externalEditor: async () => ({ status: 'missing-editor' as const }),
    schedule: clock.schedule,
    cancelSchedule: clock.cancel,
    now: clock.now,
    fpsCap: 1e6,
    sessionId: S,
    onSubmit: () => undefined,
    onInterrupt: () => undefined,
    onQuit: () => undefined,
  });
  backend.start();
  io.bytes = '';
  return { io, clock, backend, pump: () => clock.advance(1) };
}

const emit = (backend: TuiBackend, event: AgentEvent): void => backend.onEnvelope({ sessionId: S, event }, true);
const frame = (stage: 'planning' | 'summarizing' | 'done', startedAt: number, extra: Record<string, unknown> = {}) =>
  ({ type: 'compaction_progress', stage, startedAt, ...extra }) as unknown as AgentEvent;

async function feed(term: Terminal, chunk: string): Promise<void> {
  if (chunk === '') return;
  await new Promise<void>((resolve) => term.write(chunk, () => resolve()));
}

function dumpRows(term: Terminal): string[] {
  const rows: string[] = [];
  for (let i = 0; i < term.rows; i++) rows.push(term.buffer.active.getLine(i)?.translateToString(true) ?? '');
  return rows;
}

async function runShape(cols: number, rows: number): Promise<void> {
  const { io, clock, backend, pump } = makeRig(cols, rows);
  const term = new Terminal({ cols, rows, allowProposedApi: true });
  const flush = async (): Promise<void> => {
    const chunk = io.bytes;
    io.bytes = '';
    await feed(term, chunk);
  };
  await flush();

  // 1) 入态：不定形——头行 + 详情行实占两行
  emit(backend, frame('planning', 0));
  pump();
  await flush();
  let screen = dumpRows(term);
  const headerIdx = screen.findIndex((row) => row.includes('正在压缩上下文'));
  expect(headerIdx, `${cols}x${rows} 头行在场`).toBeGreaterThanOrEqual(0);
  expect(screen[headerIdx], '头行只括耗时').toContain('(0s)');
  expect(screen[headerIdx], '头行不携中断提示').not.toContain('esc');
  expect(screen[headerIdx + 1], '详情行紧随头行').toContain('生成摘要');
  expect(screen[headerIdx + 1]).toMatch(/\[[█░]{20}\]/);
  expect(screen.filter((row) => row.includes('生成摘要'))).toHaveLength(1);

  // 2) 确定形帧：条形 + 读数段
  emit(backend, frame('summarizing', 0, { generatedChars: 3_200, targetChars: 8_000 }));
  pump();
  await flush();
  screen = dumpRows(term);
  const detailIdx = screen.findIndex((row) => row.includes('生成摘要'));
  expect(screen[detailIdx]).toMatch(/\[[█░]{20}\]/);
  expect(screen[detailIdx]).toContain('字');

  // 3) 头行耗时随注入钟推进（动效开无后端秒针——由再供一帧驱动重绘）
  clock.advance(1_100);
  emit(backend, frame('summarizing', 0, { generatedChars: 6_400, targetChars: 8_000 }));
  pump();
  await flush();
  screen = dumpRows(term);
  const header2 = screen.find((row) => row.includes('正在压缩上下文')) ?? '';
  expect(header2).toContain('(1s)');
  expect(screen.filter((row) => row.includes('生成摘要'))).toHaveLength(1);

  // 4) 终帧：完成行照出；缓动期任务行仍两行
  io.bytes = '';
  emit(backend, frame('done', 0, { tokensBefore: 205_000, tokensAfter: 81_000 }));
  pump();
  await flush();
  screen = dumpRows(term);
  const joined = screen.join('\n');
  expect(joined).toContain('上下文已压缩');
  expect(joined).toContain('205K → 81K');
  expect(screen.filter((row) => row.includes('正在压缩上下文'))).toHaveLength(1);

  // 5) 缓动到点：任务行两行全退（零行）
  clock.advance(COMPACTION_SETTLE_MAX_MS + 50);
  pump();
  await flush();
  screen = dumpRows(term);
  expect(screen.join('\n')).not.toContain('正在压缩上下文');
  expect(screen.join('\n')).not.toContain('生成摘要');
  backend.stop();
}

describe('态⑤ 物理屏回放（@xterm/headless——实占行锁）', () => {
  it('80×24：两行实占 / 条纹→条形 / 读数 / 完成行 / 收态零行', { timeout: 20_000 }, async () => {
    await runShape(80, 24);
  });
  it('120×40：同形', { timeout: 20_000 }, async () => {
    await runShape(120, 40);
  });
});
