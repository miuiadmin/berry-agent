/**
 * TUI 流式输出期间固定区高度变化的屏面不变量回归锁（R133 落码细则——07 篇 L219
 * 主屏条 2026-12-05 批注）。真实 TuiBackend + InlineDriver + MainScreen + `@xterm/headless`
 * （零 pty、零真实模型——事件直注、token 粒度逐事件落帧）。
 *
 * 用户真机报「流式输出期间一行显示成两行」（iTerm2、berry = dev `ca713a4` 构建、
 * 未按按键）。修前根因在 `MainScreen.setFixed`（见同目录 main-screen-grow.test.ts 头注）；
 * 本件锁编排层真实帧序下的触发面——底部区域变高的那一刻（前三条零按键、第四条含击键）：
 *  - 工具回合：正文 → 工具调用边界任务行恢复 +1；
 *  - 交错思考：正文之后再入思考段，任务行由 R80 隐藏复见 +1（2026-12-09 思考相位任务行
 *    稳定呈现律前为「思考详情行到位使任务行增高 +2」——思考详情供数位已退役）；
 *  - 面板弹出：工具进度面板首 update（+N 行）；
 *  - 流式中键入多行稿：输入框变高（用户击键触发面）。
 *
 * 每个事件落帧后在全缓冲（scrollback + 视口）上机械检测四条不变量：
 *  ① 已定稿标记不丢——所属消息 message_end 时在场的标记（工具进度面板内的 T 类
 *     标记随面板关闭合法消失，不纳入）此后恒在全缓冲；流式槽内尚未定稿的行可被
 *     尾窗暂时裁出视口（规范既定的 mutable tail 语义），不纳入；
 *  ② 标记不重——同一标记在全缓冲恰出现一次；
 *  ③ 间隔行素空（DECSTBM bottom 的 0 基下一行）；
 *  ④ 视口内相邻非空行不同文。
 * 标记一律为本件自造的固定串（`#字母+序号#`，另有一个无序号的单行输出标记
 * `#SINGLE#`——不涉模型生成文本）。
 */
import { Terminal } from '@xterm/headless';
import { describe, expect, it } from 'vitest';
import { MemoryTerminalIO } from '../../engine/index.js';
import type { AgentEvent } from '../../../agent/index.js';
import type { AgentMessage } from '../../../contracts/index.js';
import { TuiBackend } from './tui-backend.js';

const COLS = 80;
const ROWS = 24;
const SESSION = 's1';
/**
 * 只查重、不查丢的标记字母：T = 工具进度面板行标记（面板随回合关闭合法消失；工具结果
 * 正文另有 `#R..#` 标记受「不丢」检测）。P 类进度行在工具结果消息里有 durable 副本
 * （工具卡折叠态只渲染末几行——入已定稿账的是可见的那几行）——不豁免，副本被吞即
 * 「不丢」判红。
 */
const PANEL_ONLY_LETTERS = new Set(['T']);
const MARK_RE = /#([A-Z]+?)(\d{0,3})#/gu;
/** 标记键 = 字母段 + 序号段（无序号标记的序号段为空串） */
const markKey = (m: RegExpMatchArray): string => `${m[1]}${m[2]}`;

/** 注入钟（同 backend 测试夹具 ManualClock 形——帧与定时器全由 advance 驱动） */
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

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
type Block =
  | { type: 'thinking'; thinking: string }
  | { type: 'text'; text: string }
  | { type: 'toolCall'; id: string; name: string; arguments: Record<string, unknown> };
const assistant = (blocks: readonly Block[]): AgentMessage =>
  ({ role: 'assistant', content: blocks, usage, stopReason: 'stop', timestamp: 1 }) as unknown as AgentMessage;
const pad2 = (n: number): string => String(n).padStart(2, '0');

/** token 粒度切片（CJK 3 字一片——流式帧节拍近似真实出字） */
function tokens(text: string, size = 3): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}

interface Anomaly {
  readonly at: string;
  readonly kind: 'missing' | 'dup' | 'gap-dirty' | 'adjacent';
  readonly detail: string;
}

/** 屏面几何快照（Harness.geometry 返回形） */
type ScreenGeometry = {
  readonly task: number;
  readonly taskRows: number;
  readonly comp: number;
  readonly fixed: number;
  readonly scrollback: number;
  readonly label: number;
};

class Harness {
  readonly io: MemoryTerminalIO;
  readonly anomalies: Anomaly[] = [];
  private readonly clock = new ManualClock();
  private readonly backend: TuiBackend;
  private readonly term: Terminal;
  private frameIdx = 0;
  private regionBottom1: number;
  /** 已定稿标记（所属消息 message_end 时在缓冲的标记）——「不丢」只对它们查 */
  private readonly committed = new Set<string>();
  private step = 0;

  /** 列 / 行缺省 = 模块常量（80×24）；宽形回放锁另传（如 120×40——律与宽度无关的回放证据） */
  constructor(
    cols: number = COLS,
    private readonly rows: number = ROWS,
  ) {
    this.io = new MemoryTerminalIO(cols, rows);
    this.term = new Terminal({ cols, rows, allowProposedApi: true, scrollback: 5000 });
    this.regionBottom1 = rows;
    this.backend = new TuiBackend(this.io, {
      externalEditor: async () => ({ status: 'missing-editor' as const }),
      schedule: this.clock.schedule,
      cancelSchedule: this.clock.cancel,
      now: this.clock.now,
      fpsCap: 1e6, // 帧间隔 ~0——事件即落帧
      sessionId: SESSION,
      onSubmit: () => {},
      onInterrupt: () => {},
      hourCycle: 'h23',
    });
    this.backend.start();
    this.clock.advance(1);
  }

  stop(): void {
    this.backend.stop();
  }

  /** 事件直注 → 落帧 → 增量喂终端 → 四不变量检测 */
  async emit(label: string, ev: AgentEvent): Promise<void> {
    // message_end 定稿：定稿前最后一帧在场的标记即该消息内容——先记为已定稿，再处理
    // （正文 → 工具调用边界的吞行就发生在本事件的落帧里，事后才记会漏）
    if (ev.type === 'message_end') for (const key of this.visibleMarks()) this.committed.add(key);
    this.backend.onEnvelope({ sessionId: SESSION, event: ev }, true);
    await this.settle(label);
    // 定稿帧在场的标记同记（用户消息、toolResult 消息的标记只在本帧出现）
    if (ev.type === 'message_end') for (const key of this.visibleMarks()) this.committed.add(key);
  }

  /** 当前全缓冲内的标记键集（字母 + 序号） */
  private visibleMarks(): Set<string> {
    const marks = new Set<string>();
    for (const line of this.bufferLines()) for (const m of line.matchAll(MARK_RE)) marks.add(markKey(m));
    return marks;
  }

  /**
   * 屏面几何快照（思考相位任务行稳定呈现律的屏面回放锁用——07 篇 L271 批注 2026-12-09）：
   * 任务行行位与行数（`•` 起头行起、至输入框行前的连续非空行）、输入框行（自屏底起首个
   * `›` 起头行）、固定区行数、scrollback 行数（全缓冲 − 视口）、`思考中` 标签行位（缺席 −1）。
   */
  geometry(): ScreenGeometry {
    const all = this.bufferLines();
    const view = all.slice(Math.max(0, all.length - this.rows));
    let comp = -1;
    for (let y = view.length - 1; y >= 0; y--) {
      if ((view[y] ?? '').startsWith('›')) {
        comp = y;
        break;
      }
    }
    const task = view.findIndex((line) => line.startsWith('•'));
    let taskRows = 0;
    for (let y = task; y >= 0 && y < comp; y++) {
      if ((view[y] ?? '').trim() === '') break;
      taskRows += 1;
    }
    return {
      task,
      taskRows,
      comp,
      fixed: comp >= 0 ? this.rows - comp : 0,
      scrollback: Math.max(0, all.length - this.rows),
      label: view.findIndex((line) => line.startsWith('思考中')),
    };
  }

  /** 某一固定串在全缓冲（scrollback + 视口）的出现行数——单行输出标记的终态计数断言用 */
  countLinesContaining(text: string): number {
    return this.bufferLines().filter((line) => line.includes(text)).length;
  }

  /** 用户击键（走真实输入管线）→ 落帧 → 检测 */
  type(label: string, text: string): Promise<void> {
    this.io.emitInput(text);
    return this.settle(label);
  }

  private async settle(label: string): Promise<void> {
    this.step += 1;
    this.clock.advance(2);
    const fresh = this.io.frames.slice(this.frameIdx).join('');
    this.frameIdx = this.io.frames.length;
    // 跟踪最近一次写出的 DECSTBM bottom（1 基）——间隔行 0 基行号与之相等
    const re = /\x1b\[(\d+);(\d+)r|\x1b\[r/gu;
    for (let m = re.exec(fresh); m !== null; m = re.exec(fresh))
      this.regionBottom1 = m[2] !== undefined ? Number(m[2]) : this.rows;
    await new Promise<void>((resolve) => this.term.write(fresh, () => resolve()));
    this.check(`#${this.step} ${label}`);
  }

  /** 全缓冲行（scrollback + 视口——视口恒末 this.rows 行） */
  private bufferLines(): string[] {
    const active = this.term.buffer.active;
    return Array.from({ length: active.length }, (_, y) => active.getLine(y)?.translateToString(true) ?? '');
  }

  private check(at: string): void {
    const all = this.bufferLines();
    const base = Math.max(0, all.length - this.rows);
    const view = all.slice(base);
    const counts = new Map<string, number>();
    for (const line of all) {
      for (const m of line.matchAll(MARK_RE)) counts.set(markKey(m), (counts.get(markKey(m)) ?? 0) + 1);
    }
    for (const [key, count] of counts) {
      if (count > 1) this.anomalies.push({ at, kind: 'dup', detail: `#${key.slice(0, 1)}${key.slice(1)}# ×${count}` });
    }
    for (const key of this.committed) {
      if (!counts.has(key) && !PANEL_ONLY_LETTERS.has(key.charAt(0))) {
        this.anomalies.push({ at, kind: 'missing', detail: `#${key.slice(0, 1)}${key.slice(1)}#` });
      }
    }
    const gap = this.regionBottom1;
    if (gap > 0 && gap < this.rows && (view[gap] ?? '').trim() !== '') {
      this.anomalies.push({ at, kind: 'gap-dirty', detail: `间隔行 v${gap} = |${view[gap]}|` });
    }
    for (let i = 1; i < this.rows; i++) {
      const a = (view[i - 1] ?? '').trim();
      const b = (view[i] ?? '').trim();
      if (a.length >= 4 && a === b) this.anomalies.push({ at, kind: 'adjacent', detail: `v${i - 1}===v${i} |${a}|` });
    }
  }
}

/** 普通回合：提问 → 逐 token 思考 → 逐 token 正文 →（可选）工具回合 */
async function normalTurn(h: Harness, t: number, answer: string, withTool = false): Promise<void> {
  await h.emit(`user message_end ${t}`, {
    type: 'message_end',
    message: { role: 'user', content: `#U${pad2(t)}# 请回答第 ${t} 个问题`, timestamp: t } as unknown as AgentMessage,
  });
  await h.emit('agent_start', { type: 'agent_start' });
  await h.emit('turn_start', { type: 'turn_start', turn: 1 });
  await h.emit('message_start', { type: 'message_start', role: 'assistant' });
  const think = `先分析第${t}轮的问题要点。其次检查滚动区与固定区的边界条件。最后核对间隔行与槽行账是否一致并给出结论。`;
  let th = '';
  for (const tk of tokens(think)) {
    th += tk;
    await h.emit('thinking delta', {
      type: 'message_update',
      role: 'assistant',
      partial: assistant([{ type: 'thinking', thinking: th }]),
    });
  }
  let tx = '';
  for (const tk of tokens(answer)) {
    tx += tk;
    await h.emit('text delta', {
      type: 'message_update',
      role: 'assistant',
      partial: assistant([
        { type: 'thinking', thinking: th },
        { type: 'text', text: tx },
      ]),
    });
  }
  if (withTool) {
    // 镜像驱动真实发射序：message_end(toolUse) → turn_end → 工具批 → toolResult 消息 → 下一 turn
    const call: Block = { type: 'toolCall', id: `tc${t}`, name: 'read', arguments: { path: `/tmp/file-${t}.ts` } };
    await h.emit('message_end(toolUse)', {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'thinking', thinking: th }, { type: 'text', text: tx }, call],
        usage,
        stopReason: 'toolUse',
        timestamp: 1,
      } as unknown as AgentMessage,
    });
    await h.emit('turn_end(toolUse)', { type: 'turn_end', turn: 1, stopReason: 'toolUse' });
    await h.emit('tool_execution_start', {
      type: 'tool_execution_start',
      toolCallId: `tc${t}`,
      name: 'read',
      arguments: { path: `/tmp/file-${t}.ts` },
    });
    await h.emit('tool_execution_update', {
      type: 'tool_execution_update',
      toolCallId: `tc${t}`,
      update: `#T${pad2(t)}# 工具进度输出行一\n工具进度输出行二`,
    });
    const resultText = `#R${pad2(t)}# 工具结果正文\n第二行结果`;
    await h.emit('tool_execution_end', {
      type: 'tool_execution_end',
      toolCallId: `tc${t}`,
      result: { content: [{ type: 'text', text: resultText }] } as never,
    });
    await h.emit('toolResult message_start', { type: 'message_start', role: 'toolResult' });
    await h.emit('toolResult message_end', {
      type: 'message_end',
      message: {
        role: 'toolResult',
        toolCallId: `tc${t}`,
        toolName: 'read',
        content: [{ type: 'text', text: resultText }],
        isError: false,
        timestamp: 2,
      } as unknown as AgentMessage,
    });
    await h.emit('turn_start(2)', { type: 'turn_start', turn: 2 });
    await h.emit('message_start(2)', { type: 'message_start', role: 'assistant' });
    const tx2 = `#B${pad2(t)}# 工具执行完毕，结论如下：文件内容符合预期，边界条件全部通过，无需进一步修改。`;
    let t2 = '';
    for (const tk of tokens(tx2)) {
      t2 += tk;
      await h.emit('text delta(2)', {
        type: 'message_update',
        role: 'assistant',
        partial: assistant([{ type: 'text', text: t2 }]),
      });
    }
    await h.emit('message_end(2)', { type: 'message_end', message: assistant([{ type: 'text', text: t2 }]) });
    await h.emit('turn_end(2)', { type: 'turn_end', turn: 2, stopReason: 'stop' });
  } else {
    await h.emit('message_end', {
      type: 'message_end',
      message: assistant([
        { type: 'thinking', thinking: th },
        { type: 'text', text: tx },
      ]),
    });
    await h.emit('turn_end', { type: 'turn_end', turn: 1, stopReason: 'stop' });
  }
  await h.emit('agent_end', { type: 'agent_end', status: 'completed' });
}

/** 交错思考回合：思考 → 正文 → 再入思考段（任务行复见 +1 使固定区增高）→ 续正文；可选工具进度面板 6 行 */
async function interleavedTurn(h: Harness, t: number, withToolPanel: boolean): Promise<void> {
  await h.emit(`user message_end ${t}`, {
    type: 'message_end',
    message: { role: 'user', content: `#U${pad2(t)}# 交错思考回合 ${t}`, timestamp: t } as unknown as AgentMessage,
  });
  await h.emit('agent_start', { type: 'agent_start' });
  await h.emit('turn_start', { type: 'turn_start', turn: 1 });
  await h.emit('message_start', { type: 'message_start', role: 'assistant' });
  const think1 = `先分析第${t}轮。其次检查边界条件。最后给出初步结论。`;
  let a = '';
  for (const tk of tokens(think1)) {
    a += tk;
    await h.emit('thinking 1 delta', {
      type: 'message_update',
      role: 'assistant',
      partial: assistant([{ type: 'thinking', thinking: a }]),
    });
  }
  const text1 = `#C${pad2(t)}# 正文先行一段。` + '逐字输出观察。'.repeat(6) + `\n\n#D${pad2(t)}# 第二段正文。`;
  let b = '';
  for (const tk of tokens(text1)) {
    b += tk;
    await h.emit('text 1 delta', {
      type: 'message_update',
      role: 'assistant',
      partial: assistant([
        { type: 'thinking', thinking: a },
        { type: 'text', text: b },
      ]),
    });
  }
  const think2 = `继续核对工具调用的参数。接着确认返回值与预期一致。最后复查边界。`;
  let c = '';
  for (const tk of tokens(think2, 8)) {
    c += tk;
    await h.emit('thinking 2 delta', {
      type: 'message_update',
      role: 'assistant',
      partial: assistant([
        { type: 'thinking', thinking: a },
        { type: 'text', text: b },
        { type: 'thinking', thinking: c },
      ]),
    });
  }
  const text2 = `\n\n#E${pad2(t)}# 思考后续写正文。` + '收尾逐字输出。'.repeat(5);
  let d = '';
  for (const tk of tokens(text2)) {
    d += tk;
    await h.emit('text 2 delta', {
      type: 'message_update',
      role: 'assistant',
      partial: assistant([
        { type: 'thinking', thinking: a },
        { type: 'text', text: b + d },
        { type: 'thinking', thinking: c },
      ]),
    });
  }
  if (withToolPanel) {
    const call: Block = { type: 'toolCall', id: `tc${t}`, name: 'bash', arguments: { command: 'ls -la' } };
    await h.emit('message_end(toolUse)', {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'thinking', thinking: a }, { type: 'text', text: b + d }, call],
        usage,
        stopReason: 'toolUse',
        timestamp: 1,
      } as unknown as AgentMessage,
    });
    await h.emit('turn_end(toolUse)', { type: 'turn_end', turn: 1, stopReason: 'toolUse' });
    await h.emit('tool_execution_start', {
      type: 'tool_execution_start',
      toolCallId: `tc${t}`,
      name: 'bash',
      arguments: { command: 'ls -la' },
    });
    const progress = Array.from({ length: 6 }, (_, i) => `#P${pad2(t)}${i}# 进度第 ${i + 1} 行`).join('\n');
    await h.emit('tool_execution_update(6 行)', {
      type: 'tool_execution_update',
      toolCallId: `tc${t}`,
      update: progress,
    });
    await h.emit('tool_execution_end', {
      type: 'tool_execution_end',
      toolCallId: `tc${t}`,
      result: { content: [{ type: 'text', text: progress }] } as never,
    });
    await h.emit('toolResult message_start', { type: 'message_start', role: 'toolResult' });
    await h.emit('toolResult message_end', {
      type: 'message_end',
      message: {
        role: 'toolResult',
        toolCallId: `tc${t}`,
        toolName: 'bash',
        content: [{ type: 'text', text: progress }],
        isError: false,
        timestamp: 2,
      } as unknown as AgentMessage,
    });
    await h.emit('turn_start(2)', { type: 'turn_start', turn: 2 });
    await h.emit('message_start(2)', { type: 'message_start', role: 'assistant' });
    await h.emit('message_end(2)', {
      type: 'message_end',
      message: assistant([{ type: 'text', text: `#G${pad2(t)}# 工具完成。` }]),
    });
    await h.emit('turn_end(2)', { type: 'turn_end', turn: 2, stopReason: 'stop' });
  } else {
    await h.emit('message_end', {
      type: 'message_end',
      message: assistant([
        { type: 'thinking', thinking: a },
        { type: 'text', text: b + d },
        { type: 'thinking', thinking: c },
      ]),
    });
    await h.emit('turn_end', { type: 'turn_end', turn: 1, stopReason: 'stop' });
  }
  await h.emit('agent_end', { type: 'agent_end', status: 'completed' });
}

/** 满屏前置：一段长回答把滚动区写满并进入 scrollback */
async function fillScreen(h: Harness): Promise<void> {
  const fill = Array.from({ length: 30 }, (_, i) => `#F${pad2(i + 1)}# 填充内容第 ${i + 1} 行`).join('\n\n');
  await normalTurn(h, 0, fill);
}

const summarize = (anomalies: readonly Anomaly[]): string => {
  const uniq = new Map<string, number>();
  for (const { kind, detail } of anomalies) {
    const key = `${kind}: ${detail
      .replace(/ ×\d+$/u, '')
      .replace(/（首见事件 \d+）/u, '')
      .replace(/ = \|.*\|$/u, '')}`;
    uniq.set(key, (uniq.get(key) ?? 0) + 1);
  }
  return [...uniq].map(([key, n]) => `${key} ×${n}`).join('；') || '（无异常）';
};

describe('TUI 流式输出期间固定区增高——屏面不变量（R133 落码细则；底部区域变高的触发面）', () => {
  it('满屏长会话 + 普通回合 ×3 + 工具回合 ×2：标记不丢不重、间隔行素空、相邻不同文（修前红：正文 → 工具调用边界任务行恢复 +1 吞正文末行）', async () => {
    const h = new Harness();
    await fillScreen(h);
    for (const t of [1, 2, 3])
      await normalTurn(h, t, `#A${pad2(t)}# 回答正文。` + '这是第若干段解释性文字。'.repeat(4));
    for (const t of [4, 5])
      await normalTurn(h, t, `#A${pad2(t)}# 调用工具前的最后一句回答。` + '补充说明文字。'.repeat(3), true);
    h.stop();
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
  });

  it('交错思考回合（正文之后再入思考段——任务行复见 +1 使固定区增高）：标记不丢不重、间隔行素空（修前红：相邻两行同文）', async () => {
    const h = new Harness();
    await fillScreen(h);
    for (const t of [1, 2]) await interleavedTurn(h, t, false);
    h.stop();
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
  });

  it('交错思考 + 工具进度面板 6 行弹出：标记不丢不重、间隔行素空（修前红：面板盖住正文行后被收缩支擦成空行）', async () => {
    const h = new Harness();
    await fillScreen(h);
    await interleavedTurn(h, 1, true);
    h.stop();
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
  });

  it('流式输出中键入六行稿（输入框变高）：单行输出恰一份、用户行不丢（修前红：键入使用户行被吞）', async () => {
    const h = new Harness();
    await fillScreen(h);
    const t = 9;
    await h.emit(`user message_end ${t}`, {
      type: 'message_end',
      message: { role: 'user', content: `#U${pad2(t)}# 请只回答一句话`, timestamp: t } as unknown as AgentMessage,
    });
    await h.emit('agent_start', { type: 'agent_start' });
    await h.emit('turn_start', { type: 'turn_start', turn: 1 });
    await h.emit('message_start', { type: 'message_start', role: 'assistant' });
    const answer = '#SINGLE# 这一行输出只应出现一次';
    let tx = '';
    for (const tk of tokens(answer)) {
      tx += tk;
      await h.emit('text delta', {
        type: 'message_update',
        role: 'assistant',
        partial: assistant([{ type: 'text', text: tx }]),
      });
      if (tx.length === 6) {
        // 正文出到一半时键入六行草稿（LF = ctrl+j 换行——editor.new-line 键集）——输入框一帧内长高
        // （本装置六行稿单帧到达；真终端逐行到达时长高逐帧发生——增高支两形同律）
        await h.type('type draft', '草稿第一行\n草稿第二行\n草稿第三行\n草稿第四行\n草稿第五行\n草稿第六行');
      }
    }
    await h.emit('message_end', { type: 'message_end', message: assistant([{ type: 'text', text: tx }]) });
    await h.emit('turn_end', { type: 'turn_end', turn: 1, stopReason: 'stop' });
    await h.emit('agent_end', { type: 'agent_end', status: 'completed' });
    await h.type('submit draft', '\r'); // 提交草稿——输入框收回一行（固定区缩回）
    h.stop();
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
    // 单行输出标记：全缓冲恰一行。本装置下修前亦恰一行（对照断言——真终端里该形的
    // 「隔一行多一份截断残片」在 xterm-headless 下不复现，由真 tmux 腿坐实）；计数断言
    // 独立于上面的已定稿账，重影形一旦在本装置出现即直接可见
    expect(h.countLinesContaining('#SINGLE#')).toBe(1);
  });
});

describe('思考相位任务行稳定呈现律——屏面回放锁（07 篇 L271 批注 2026-12-09；真后端 + inline 主屏 + xterm 全序列回放）', () => {
  /** 句读与行界密集的思考文本：句读落行中 / 句读恰落行尾 / 新行起头三形反复（修前逐 delta 翻转详情行） */
  const THINK = [
    '先看配置文件。然后核对迁移脚本与连接串。最后给出初步结论。',
    '继续核对工具调用的参数。接着确认返回值',
    '与预期一致。复查边界条件！完毕',
    'OK. Now check the tool arguments. Verify the results. Finally.',
  ].join('\n');

  /** 逐 token 流思考（每 token 落帧后取屏面几何）；返回逐帧几何序列 */
  async function streamThinking(h: Harness): Promise<ScreenGeometry[]> {
    await h.emit('user message_end', {
      type: 'message_end',
      message: { role: 'user', content: '#U90# 交错句读的思考回合', timestamp: 90 } as unknown as AgentMessage,
    });
    await h.emit('agent_start', { type: 'agent_start' });
    await h.emit('turn_start', { type: 'turn_start', turn: 1 });
    await h.emit('message_start', { type: 'message_start', role: 'assistant' });
    const geometries: ScreenGeometry[] = [];
    let th = '';
    for (const tk of tokens(THINK)) {
      th += tk;
      await h.emit('thinking delta', {
        type: 'message_update',
        role: 'assistant',
        partial: assistant([{ type: 'thinking', thinking: th }]),
      });
      geometries.push(h.geometry());
    }
    return geometries;
  }

  /** 逐帧几何断言：思考流式期屏面零几何变化 */
  function expectFrozen(geometries: readonly ScreenGeometry[]): void {
    expect(geometries.length).toBeGreaterThan(20); // 序列够长——句读 / 行界三形均已走到
    const first = geometries[0]!;
    expect(first.task).toBeGreaterThanOrEqual(0); // 任务行在场
    expect(first.taskRows).toBe(1); // 律一·量高恒一
    for (const [i, geo] of geometries.entries()) {
      expect({ ...geo, i }, `frame ${i}`).toEqual({ ...first, i }); // 行位行数 / scrollback / 标签行位逐帧恒定
    }
  }

  it('【修前红】非满屏：思考流式期任务行行位行数恒定、`思考中` 标签行位恒定、scrollback 零增量', async () => {
    const h = new Harness();
    const geometries = await streamThinking(h);
    h.stop();
    expectFrozen(geometries);
    expect(geometries[0]!.scrollback).toBe(0);
    expect(geometries[0]!.label).toBeGreaterThanOrEqual(0); // 非满屏：标签行在场且位恒
  });

  it('【修前红】宽形 120×40 满屏：思考流式期任务行行位行数恒定、scrollback 零增量（修前详情折行多行）', async () => {
    const h = new Harness(120, 40);
    expect(h.io.size()).toEqual({ columns: 120, rows: 40 });
    await fillScreen(h);
    const before = h.geometry().scrollback;
    const geometries = await streamThinking(h);
    h.stop();
    expect(geometries[0]!.scrollback).toBeGreaterThan(before); // 满屏前置成立
    expectFrozen(geometries);
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
  });

  it('【修前红】宽形 120×40 非满屏：思考流式期任务行行位行数恒定、`思考中` 标签行位恒定、scrollback 零增量（修前详情折行时至 4 行）', async () => {
    const h = new Harness(120, 40);
    expect(h.io.size()).toEqual({ columns: 120, rows: 40 }); // 自证维度（Harness 缺省回常量时本锁即红）
    const geometries = await streamThinking(h);
    h.stop();
    expectFrozen(geometries);
    expect(geometries[0]!.scrollback).toBe(0);
    expect(geometries[0]!.label).toBeGreaterThanOrEqual(0); // 宽形非满屏：标签行在场且位恒
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
  });

  it('【修前红】满屏：思考流式期任务行行位行数恒定、scrollback 零增量（修前详情行翻转逐次推史入 scrollback）', async () => {
    const h = new Harness();
    await fillScreen(h);
    const before = h.geometry().scrollback;
    const geometries = await streamThinking(h);
    h.stop();
    // 满屏前置成立：提问消息块已入史（事件驱动——思考流式期之前）
    expect(geometries[0]!.scrollback).toBeGreaterThan(before);
    expectFrozen(geometries); // 逐帧几何全等——含 scrollback 行数：思考 delta 零推史
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
  });
});
