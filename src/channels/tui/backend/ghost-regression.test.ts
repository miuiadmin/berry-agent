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
import { formatTokensCompactFixed } from '../panels/usage-viewer.js';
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
  /**
   * 任务行括号段起点列（0 基；缺席 -1）——活头与「本轮 N」读数宽恒定则列位恒定
   * （流式节拍律批①屏面锁面：07 篇 L220 ⑧「活头与括号列位零横跳」）。
   */
  readonly paren: number;
  /** 任务行活头段（活动指示之后至尾段 ` · 本轮` / 括号段起——律二取法 + 轨道 A 驻留窗锁面） */
  readonly head: string;
  /** 任务行尾段本轮读数（`本轮 N`——轨道 A 计数显示缓存锁面；缺席 ''） */
  readonly turn: string;
  /** `思考中` 标签行文本（折叠思考标签——轨道 A 采样预览锁面；缺席 ''） */
  readonly labelText: string;
};

/** Harness 装配选项 */
interface HarnessOptions {
  /** 动效门（false = 全链路零延迟直通——轨道 A 不节流不缓存；缺省 true = 采样模式） */
  readonly animations?: boolean;
}

class Harness {
  readonly io: MemoryTerminalIO;
  readonly anomalies: Anomaly[] = [];
  /** 逐步观测：每步（一次 emit / type）新增写出帧数与该步内 tick 推帧次数 */
  readonly stepFrames: number[] = [];
  readonly stepTicks: number[] = [];
  /** 逐步新增写出帧的字节（零变更零写出锁面——帧内是否含转录区写出） */
  readonly stepFrameBytes: string[][] = [];
  private readonly clock = new ManualClock();
  private readonly backend: TuiBackend;
  private readonly term: Terminal;
  private frameIdx = 0;
  private tickCount = 0;
  private regionBottom1: number;
  /** 已定稿标记（所属消息 message_end 时在缓冲的标记）——「不丢」只对它们查 */
  private readonly committed = new Set<string>();
  private step = 0;

  /** 列 / 行缺省 = 模块常量（80×24）；宽形回放锁另传（如 120×40——律与宽度无关的回放证据） */
  constructor(
    cols: number = COLS,
    private readonly rows: number = ROWS,
    options: HarnessOptions = {},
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
      ...(options.animations !== undefined ? { animations: options.animations } : {}),
    });
    // tick 推帧计数（公开手动驱动面包装——逐步观测「本步是否跨过 32ms 拍」）
    const origTick = this.backend.tick.bind(this.backend);
    this.backend.tick = (): void => {
      this.tickCount += 1;
      origTick();
    };
    this.backend.start();
    this.clock.advance(1);
  }

  stop(): void {
    this.backend.stop();
  }

  /** 手动推一拍（轨道 A 到期冲出 / 任务行动画推帧——tick 门控解耦锁的驱动面） */
  tick(): void {
    this.backend.tick();
  }

  /** 注入钟推进（不落帧——跨 32ms 拍时定时器自落 tick 帧） */
  advance(ms: number): void {
    this.clock.advance(ms);
  }

  /** 查询底层 LiveTranscript 流式槽是否仍在场（短收尾挂起态期间槽保持开态） */
  private isSlotOpen(): boolean {
    return (this.backend as unknown as { transcript: { readonly isSlotOpen: boolean } }).transcript.isSlotOpen;
  }

  /** 按 32 ms 步进排空 ≤ 200 ms 短收尾窗，每拍落入 xterm 检验四不变量，真正闭槽时记入 committed */
  async drainTail(label: string, steps = 8): Promise<void> {
    for (let i = 0; i < steps; i++) {
      await this.settle(`${label}[${i + 1}]`, 32);
      if (!this.isSlotOpen()) {
        for (const key of this.visibleMarks()) this.committed.add(key);
      }
    }
  }

  /** 事件直注 → 落帧 → 增量喂终端 → 四不变量检测（stepMs = 该步推进的墙钟毫秒——高速流 2ms / 慢速流 200ms） */
  async emit(label: string, ev: AgentEvent, stepMs = 2): Promise<void> {
    const marksBefore = ev.type === 'message_end' ? this.visibleMarks() : null;
    this.backend.onEnvelope({ sessionId: SESSION, event: ev }, true);
    await this.settle(label, stepMs);
    // 仅当 message_end 已真正摘槽定稿（!isSlotOpen）时才计入 committed；
    // 若进入 200 ms 短收尾挂起态（槽仍开、长未闭合尾行仍在游标推进），待 drainTail 终拍闭槽时入账。
    if (ev.type === 'message_end' && !this.isSlotOpen()) {
      if (marksBefore !== null) for (const key of marksBefore) this.committed.add(key);
      for (const key of this.visibleMarks()) this.committed.add(key);
    }
  }

  /** 当前全缓冲内的标记键集（字母 + 序号） */
  private visibleMarks(): Set<string> {
    const marks = new Set<string>();
    for (const line of this.bufferLines()) for (const m of line.matchAll(MARK_RE)) marks.add(markKey(m));
    return marks;
  }

  /**
   * 屏面几何快照（思考相位任务行稳定呈现律的屏面回放锁用——07 篇 L271 批注 2026-12-09）：
   * 任务行行位与行数（`•` / `◦` 起头行起、至输入框行前的连续非空行）、输入框行（自屏底起首个
   * `›` 起头行）、固定区行数、scrollback 行数（全缓冲 − 视口）、`思考中` 标签行位（缺席 −1）。
   * 流式节拍律批①扩面：任务行括号段起点列 / 活头段 / 本轮读数（轨道 A 三对象零横跳锁面）。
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
    const task = view.findIndex((line) => line.startsWith('•') || line.startsWith('◦'));
    let taskRows = 0;
    for (let y = task; y >= 0 && y < comp; y++) {
      if ((view[y] ?? '').trim() === '') break;
      taskRows += 1;
    }
    const taskRow = task >= 0 ? (view[task] ?? '') : '';
    return {
      task,
      taskRows,
      comp,
      fixed: comp >= 0 ? this.rows - comp : 0,
      scrollback: Math.max(0, all.length - this.rows),
      label: view.findIndex((line) => line.startsWith('思考中')),
      paren: taskRow.indexOf('('),
      head: task >= 0 ? (taskRow.slice(2).split(/ · 本轮| \(\d/)[0] ?? '') : '',
      turn: / · (本轮\s+\S+)/.exec(taskRow)?.[1] ?? '',
      labelText: view.find((line) => line.startsWith('思考中')) ?? '',
    };
  }

  /** 当前 DECSTBM 滚动区底（1 基，= rows - fixedHeight - gap；直接反映固定区真实高度） */
  scrollBottom(): number {
    return this.regionBottom1;
  }

  /** 视口内是否存在在场任务行（与 pty 同口径：排除转录区 `• ` 正文行） */
  hasVisibleTaskRow(): boolean {
    const all = this.bufferLines();
    const view = all.slice(Math.max(0, all.length - this.rows));
    return view.some(
      (line) =>
        /^[•◦] (思考中|生成中|正在对话中|重试中|正在压缩上下文)/.test(line) ||
        /^[•◦] .*\(\d+s · 按 ESC 取消对话\)$/.test(line),
    );
  }

  /** 某一固定串在全缓冲（scrollback + 视口）的出现行数——单行输出标记的终态计数断言用 */
  countLinesContaining(text: string): number {
    return this.bufferLines().filter((line) => line.includes(text)).length;
  }

  /**
   * 转录区可见占用行数（scrollback + 滚动区内最后一条非空行下标 + 1——缺席 0）：
   * 含块间空行；任意预览回折 / 嵌套空子列表收缩 / 块间空距 1→0 回缩都会令该值下降。
   */
  transcriptSpanRows(): number {
    const all = this.bufferLines();
    const base = Math.max(0, all.length - this.rows);
    const limit = Math.min(all.length, base + this.regionBottom1);
    for (let y = limit - 1; y >= 0; y--) {
      if ((all[y] ?? '').trim() !== '') return y + 1;
    }
    return 0;
  }

  /** 用户击键（走真实输入管线）→ 落帧 → 检测 */
  type(label: string, text: string): Promise<void> {
    this.io.emitInput(text);
    return this.settle(label);
  }

  private async settle(label: string, stepMs = 2): Promise<void> {
    this.step += 1;
    const ticksBefore = this.tickCount;
    this.clock.advance(stepMs);
    const fresh = this.io.frames.slice(this.frameIdx).join('');
    this.stepFrames.push(this.io.frames.length - this.frameIdx);
    this.stepTicks.push(this.tickCount - ticksBefore);
    this.stepFrameBytes.push(this.io.frames.slice(this.frameIdx));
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
  await h.drainTail(`normalTurn-${t}-drain`);
}

/** 交错思考回合：思考 → 正文 → 再入思考段（R80 槽内单调锁下固定区高度不变）→ 续正文；可选工具进度面板 6 行 */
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
  await h.drainTail(`interleavedTurn-${t}-drain`);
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

  it('交错思考回合（正文之后再入思考段——R80 槽内单调锁保持固定区等高）：标记不丢不重、间隔行素空', async () => {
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
    // 流式节拍律批①（07 篇 L220 ⑧）：纯散文活头恒「思考中」+ 括号段起点列在场（逐帧恒定由下方全等断言承载）
    expect(first.head).toBe('思考中');
    expect(first.paren).toBeGreaterThan(0);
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

describe('流式节拍律批①——屏面回放锁（07 篇 L220 ① / ⑤ / ⑧：轨道 A 覆盖采样 / 零变更零写出 / 关动效直通）', () => {
  /** 起跑至 assistant message_start（user → agent_start → turn_start → message_start） */
  async function openTurn(h: Harness, t: number): Promise<void> {
    await h.emit(`user message_end ${t}`, {
      type: 'message_end',
      message: { role: 'user', content: `#U${pad2(t)}# 节拍律回合`, timestamp: t } as unknown as AgentMessage,
    });
    await h.emit('agent_start', { type: 'agent_start' });
    await h.emit('turn_start', { type: 'turn_start', turn: 1 });
    await h.emit('message_start', { type: 'message_start', role: 'assistant' });
  }
  const thinking = (th: string): AgentEvent => ({
    type: 'message_update',
    role: 'assistant',
    partial: assistant([{ type: 'thinking', thinking: th }]),
  });
  /** 帧内是否含转录区写出（CUU / CUD 相对定位 / CR 起笔——固定区差分只用绝对 CUP） */
  const hasTranscriptWrite = (frame: string): boolean => /\x1b\[\d*[AB]/.test(frame) || frame.includes('\r');
  /** 逐帧几何全等（律一量高恒 1 + 任务行 / 标签行在场——纯散文活头恒「思考中」、括号列位在场） */
  function expectFrozenGeometries(geometries: readonly ScreenGeometry[]): void {
    expect(geometries.length).toBeGreaterThan(20); // 序列够长——跨多个 32ms 拍
    const first = geometries[0]!;
    expect(first.task).toBeGreaterThanOrEqual(0); // 任务行在场
    expect(first.taskRows).toBe(1); // 律一·量高恒一
    expect(first.head).toBe('思考中');
    expect(first.paren).toBeGreaterThan(0);
    for (const [i, geo] of geometries.entries()) {
      expect({ ...geo, i }, `frame ${i}`).toEqual({ ...first, i }); // 行位行数 / scrollback / 标签行位 / 括号列位 / 活头段逐帧恒定
    }
  }

  it('【修前红】纯散文思考流（高速 2 ms 一拍）：任务行恒「思考中」、括号段起点列 / 标签行位 / 行位逐帧恒定、scrollback 零增量', async () => {
    const h = new Harness();
    await openTurn(h, 91);
    const sentence =
      '先看配置文件然后核对迁移脚本与数据库连接串的取值再检查回滚预案与监控告警是否齐备最后整理成清单归档备查'.repeat(
        2,
      );
    const geometries: ScreenGeometry[] = [];
    let th = '';
    for (const tk of tokens(sentence)) {
      th += tk;
      await h.emit('thinking delta', thinking(th));
      geometries.push(h.geometry());
    }
    expectFrozenGeometries(geometries); // 行位行数 / scrollback / 标签行位 / 括号列位 / 活头段逐帧全等
    expect(new Set(geometries.map((geo) => geo.head))).toEqual(new Set(['思考中']));
    expect(new Set(geometries.map((geo) => geo.paren)).size).toBe(1); // 括号段零横跳
    expect(geometries[0]!.scrollback).toBe(0);
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
    h.stop();
  });

  it('【修前红】粗体标题流：活头每 300 ms 至多换一次（屏面翻转间隔 ≥ 150 步 = 驻留窗）、窗内零变、本轮读数随窗至多一换、括号列位恒定', async () => {
    const h = new Harness();
    await openTurn(h, 92);
    const heads = ['分析需求', '核对配置', '整理方案', '输出结论', '复核边界', '收尾归档'];
    const flips: Array<[number, string]> = [];
    const turnFlipSteps: number[] = [];
    const parens = new Set<number>();
    let th = '';
    let lastHead = '';
    let lastTurn = '';
    let step = 0;
    for (let round = 0; round < heads.length; round++) {
      th += (round === 0 ? '' : '\n') + `**${heads[round]}**`;
      for (let i = 0; i < 50; i++, step++) {
        // 50 步 × 2 ms = 100 ms / 轮——六个标题 600 ms 内到达（两个驻留窗）
        await h.emit(`bold ${round}/${i}`, thinking(`${th}\n正文继续展开第 ${i} 句用于驱动流式呈现。`));
        const geo = h.geometry();
        if (geo.head !== lastHead) {
          flips.push([step, geo.head]);
          lastHead = geo.head;
        }
        if (geo.turn !== lastTurn) {
          turnFlipSteps.push(step);
          lastTurn = geo.turn;
        }
        parens.add(geo.paren);
      }
    }
    // 领沿：首个合法粗体活头当步上屏；其后每次屏面翻转间隔 ≥ 300 ms（修前红：逐 delta 换头）
    expect(flips[0]).toEqual([0, '分析需求']);
    expect(flips.length).toBeGreaterThanOrEqual(2); // 夹具自证：确有窗满冲出
    for (let k = 1; k < flips.length; k++) {
      expect(flips[k]![0] - flips[k - 1]![0], `翻转 ${k}`).toBeGreaterThanOrEqual(150);
    }
    // 窗满冲出取最新暂存（覆盖采样不丢最新头）：上屏头按到达序、中间头被覆盖
    const shown = flips.map(([, head]) => head);
    expect(shown.every((head) => heads.includes(head))).toBe(true);
    expect(shown.map((head) => heads.indexOf(head))).toEqual(
      [...shown.map((head) => heads.indexOf(head))].sort((a, b) => a - b),
    );
    // 本轮读数（轨道 A 计数显示缓存）：每次变文间隔 ≥ 驻留窗
    for (let k = 1; k < turnFlipSteps.length; k++) {
      expect(turnFlipSteps[k]! - turnFlipSteps[k - 1]!).toBeGreaterThanOrEqual(150);
    }
    expect(parens.size, '括号段起点列逐帧恒定').toBe(1);
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
    h.stop();
  });

  it('【修前红】折叠思考稳态（首行占满标签预算后继续输出）：未跨 tick 拍的步零写出帧、跨拍步仅固定区差分——全步零转录区写出；几何逐帧零变化', async () => {
    const h = new Harness();
    await openTurn(h, 93);
    const first = '这一行思考标题足够长以至于超出折叠标签的显示预算从而被截断省略处理继续延伸继续延伸继续延伸';
    let th = first;
    await h.emit('thinking lead', thinking(th)); // 标签领沿——首行占满预算（截尾形定格）
    expect(h.geometry().labelText.endsWith('…（ctrl+x t 展开）')).toBe(true);
    const from = h.stepFrames.length;
    const geometries: ScreenGeometry[] = [];
    for (let i = 1; i <= 80; i++) {
      // 80 步 × 2 ms = 160 ms——跨 5 个 32 ms 拍
      th += `\n第 ${i} 行思考正文继续展开用于验证稳态零写出与几何不变`;
      await h.emit(`thinking ${i}`, thinking(th));
      geometries.push(h.geometry());
    }
    const frames = h.stepFrames.slice(from);
    const ticks = h.stepTicks.slice(from);
    const bytes = h.stepFrameBytes.slice(from);
    expect(ticks.filter((n) => n > 0).length).toBeGreaterThanOrEqual(3); // 夹具自证：确有跨拍步与非跨拍步
    expect(ticks.filter((n) => n === 0).length).toBeGreaterThanOrEqual(20);
    for (const [i, count] of frames.entries()) {
      if (ticks[i] === 0) expect(count, `步 ${i}（未跨拍）写出帧数`).toBe(0); // 修前红：每帧 CUU + CR + line + EL + CUP 整槽重绘
    }
    for (const [i, stepFrames] of bytes.entries()) {
      for (const frame of stepFrames) {
        expect(hasTranscriptWrite(frame), `步 ${i} 帧含转录区写出`).toBe(false); // 跨拍步仅固定区差分（任务行微光）
      }
    }
    const firstGeo = geometries[0]!;
    for (const [i, geo] of geometries.entries()) {
      expect({ ...geo, i }, `稳态步 ${i}`).toEqual({ ...firstGeo, i }); // 行位 / 标签行 / 活头 / 括号列 / 本轮读数全等
    }
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
    h.stop();
  });

  it('关动效（animations: false）全链路零延迟直通：活头 / 折叠标签 / 本轮读数逐 delta 即时、tick 零副作用（不节流不缓存）', async () => {
    const h = new Harness(80, 24, { animations: false });
    await openTurn(h, 94);
    await h.emit('t1', thinking('**分析需求**'));
    expect(h.geometry().head).toBe('分析需求'); // 活头即时（无驻留窗）
    await h.emit('t2', thinking('**分析需求**\n**核对配置**'));
    expect(h.geometry().head).toBe('核对配置'); // 第二头当步上屏
    const turn1 = h.geometry().turn;
    await h.emit('t3', thinking('**分析需求**\n**核对配置**\n继续展开思考正文内容'));
    expect(h.geometry().turn).not.toBe(turn1); // 计数读数逐 delta 即时
    // 估值器 ⑥c 双道启发式：CJK 18 字 + 其余 10 字符（`**`×4 + 换行 ×2）→ 18 + ceil(10 / 4) = 21
    expect(h.geometry().turn).toBe(`本轮 ${formatTokensCompactFixed(21)}`);
    // 折叠标签：首行增长即时上屏（修前采样模式下窗内持旧）
    await h.emit('t4', thinking('**分析需求继续延伸**\n**核对配置**\n继续展开思考正文内容'));
    expect(h.geometry().labelText).toContain('思考中 · 分析需求继续延伸（');
    const framesBefore = h.io.frames.length;
    h.tick();
    h.tick();
    expect(h.io.frames.length).toBe(framesBefore); // tick 零副作用（动效硬门）
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
    h.stop();
  });

  it('【修前红】流式 Markdown 正文（含竖线 / 列表符 / 双星号 / 长链接）：全链路屏面可见行数单调不回缩、定稿零丢行', async () => {
    const h = new Harness(80, 24);
    await openTurn(h, 95);
    // 组合四类易回折语料（均避开 ⑥ 登记的已知折行边界）：
    // ① 含竖线标题与列表项（修前在 `|` 处翻块 3→2→3）
    // ② 列表项起粗体 / 编号（修前 `- *` / `- 1.` 解析为嵌套空子列表 2→1）
    // ③ 长目的串行内链接（修前未闭合长 URL 撑出 2 行，闭合 `)` 后回缩 1 行）
    // ④ 压近 78 列宽的 `**...**` 粗体行（38 个 CJK = 76 列 ≤ 78；修前未剥孤立 `**` 会撑到 2 行再回缩 1 行）
    const markdown = [
      '# 架构 | 概览',
      '',
      '- 项一 | 说明',
      '- *斜体起手*',
      '- **粗体列表项**与[查看文档](https://example.com/' + 'path/'.repeat(20) + 'end)',
      '- 1. 编号继续',
      '',
      '**' + '测'.repeat(38) + '**',
      '',
      '#END95# 终态校验行。',
    ].join('\n');
    const textEv = (text: string): AgentEvent => ({
      type: 'message_update',
      role: 'assistant',
      partial: assistant([{ type: 'text', text }]),
    });
    const spans: number[] = [];
    let acc = '';
    // 逐字符流式推进（确保每个语法起手与闭合边界帧都被真主屏 + xterm 观测）
    for (const ch of markdown) {
      acc += ch;
      await h.emit(`md ${acc.length}`, textEv(acc));
      spans.push(h.transcriptSpanRows());
    }
    await h.emit('message_end', {
      type: 'message_end',
      message: assistant([{ type: 'text', text: markdown }]),
    });
    // 轨道 B 短收尾窗（≤ 200 ms）内逐拍收口，确保终拍定稿零丢行且每拍单调不回缩
    for (let i = 0; i < 8; i++) {
      await h.drainTail(`md-drain-${i}`, 1);
      spans.push(h.transcriptSpanRows());
    }
    expect(spans.length).toBeGreaterThan(100);
    expect(spans.at(-1)!).toBeGreaterThan(spans[0]!); // 夹具自证：多行正文确已增长
    for (let i = 1; i < spans.length; i++) {
      expect(spans[i]!, `步 ${i} 处可见行数回缩（${spans[i - 1]} → ${spans[i]}）`).toBeGreaterThanOrEqual(
        spans[i - 1]!,
      );
    }
    expect(h.countLinesContaining('#END95#')).toBe(1); // 定稿零丢行
    expect(h.countLinesContaining('查看文档')).toBe(1); // 链接 label 完整在场
    expect(h.countLinesContaining('example.com')).toBe(0); // LabelOnly 档不残留目的串
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
    h.stop();
  });
});

describe('流式节拍律批②——轨道 B 全链路屏面回放锁（07 篇 L220 ②③④⑦⑧；义务 #14）', () => {
  async function openTurn(h: Harness, t: number): Promise<void> {
    await h.emit(`user message_end ${t}`, {
      type: 'message_end',
      message: { role: 'user', content: `#U${pad2(t)}# 轨道 B 节拍回合`, timestamp: t } as unknown as AgentMessage,
    });
    await h.emit('agent_start', { type: 'agent_start' });
    await h.emit('turn_start', { type: 'turn_start', turn: 1 });
    await h.emit('message_start', { type: 'message_start', role: 'assistant' });
  }

  it('【修前红】合成高速流（2 ms/chunk，30 条短源行）：单拍新增源行不超过加速上限且不整屏瞬跳，短收尾零丢行', async () => {
    const h = new Harness(80, 24);
    await openTurn(h, 81);
    const lines = Array.from({ length: 30 }, (_, i) => `#S${pad2(i + 1)}# 高速正文第 ${i + 1} 行`);
    let acc = '';
    let prevSeen = 0;
    const perStepDelta: number[] = [];
    // 每 2 ms 注入一条完整源行（远快于 32 ms 拍）
    for (let i = 0; i < lines.length; i++) {
      acc += `${lines[i]}\n`;
      await h.emit(`fast-${i + 1}`, {
        type: 'message_update',
        role: 'assistant',
        partial: assistant([{ type: 'text', text: acc }]),
      });
      const seenNow = lines.filter((line) => h.countLinesContaining(line.slice(0, 5)) > 0).length;
      perStepDelta.push(seenNow - prevSeen);
      prevSeen = seenNow;
    }
    // 全部 30 行在 60 ms 内发完，轨道 B 尚未瞬跳到第 30 行
    expect(prevSeen).toBeLessThan(30);
    // 单拍（2 ms 步或 32 ms 拍）新增源行绝不超过轨道 B 常规加速上限 12 行
    expect(Math.max(...perStepDelta)).toBeLessThanOrEqual(12);

    // message_end 启动 ≤ 200 ms 短收尾，逐拍排空后 30 行零丢失且零重影
    await h.emit('message_end', {
      type: 'message_end',
      message: assistant([{ type: 'text', text: acc }]),
    });
    await h.drainTail('fast-tail-drain');
    await h.emit('agent_end', { type: 'agent_end', status: 'completed' });
    for (let i = 0; i < lines.length; i++) {
      expect(h.countLinesContaining(`#S${pad2(i + 1)}#`)).toBe(1);
    }
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
    h.stop();
  });

  it('合成慢速流（200 ms/chunk，每条 1 短源行）：每行当拍 0 ms 直出零人工滞后，定稿零丢行', async () => {
    const h = new Harness(80, 24);
    await openTurn(h, 82);
    const lines = Array.from({ length: 8 }, (_, i) => `#M${pad2(i + 1)}# 慢速正文第 ${i + 1} 行`);
    let acc = '';
    for (let i = 0; i < lines.length; i++) {
      acc += `${lines[i]}\n`;
      // 当拍仅推进 2 ms（远小于 32 ms 拍）即检查是否已直出落屏
      await h.emit(`slow-${i + 1}`, {
        type: 'message_update',
        role: 'assistant',
        partial: assistant([{ type: 'text', text: acc }]),
      });
      expect(h.countLinesContaining(`#M${pad2(i + 1)}#`), `慢流第 ${i + 1} 行须当拍直出`).toBe(1);
      h.advance(198); // 间隔凑满 200 ms
    }
    await h.emit('message_end', {
      type: 'message_end',
      message: assistant([{ type: 'text', text: acc }]),
    });
    await h.emit('agent_end', { type: 'agent_end', status: 'completed' });
    for (let i = 0; i < lines.length; i++) {
      expect(h.countLinesContaining(`#M${pad2(i + 1)}#`)).toBe(1);
    }
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
    h.stop();
  });

  it('【修前红】交错思考固定区等高（K1 → T1 → K2 → T2）：T1 隐藏后全程 taskRows 恒 0、固定区高零 ±1 翻转', async () => {
    const h = new Harness(80, 24);
    await openTurn(h, 83);
    // K1 纯思考期：任务行在场
    await h.emit('K1', {
      type: 'message_update',
      role: 'assistant',
      partial: assistant([{ type: 'thinking', thinking: '**一阶段分析**\n准备输出正文。' }]),
    });
    expect(h.hasVisibleTaskRow()).toBe(true);
    const scrollBottomDuringK1 = h.scrollBottom();

    // T1 落屏：触发 R80 槽内单调锁，任务行隐藏（固定区减高 1 行 → 滚动区底增 1）
    await h.emit('T1', {
      type: 'message_update',
      role: 'assistant',
      partial: assistant([
        { type: 'thinking', thinking: '**一阶段分析**\n准备输出正文。' },
        { type: 'text', text: '#I01# 首段正文\n' },
      ]),
    });
    await h.drainTail('T1-release', 2);
    const scrollBottomAfterT1 = h.scrollBottom();
    expect(h.hasVisibleTaskRow()).toBe(false);
    expect(scrollBottomAfterT1).toBe(scrollBottomDuringK1 + 1);

    // K2 交错重入思考（多 delta）：任务行恒隐藏、固定区真实高度（DECSTBM bottom）逐帧恒定零 ±1 翻转
    const k2Chunks = ['**二阶段复核**', '\n核对边界条件一。', '\n核对边界条件二。'];
    let k2 = '';
    for (const chunk of k2Chunks) {
      k2 += chunk;
      await h.emit(`K2-${k2.length}`, {
        type: 'message_update',
        role: 'assistant',
        partial: assistant([
          { type: 'thinking', thinking: '**一阶段分析**\n准备输出正文。' },
          { type: 'text', text: '#I01# 首段正文\n' },
          { type: 'thinking', thinking: k2 },
        ]),
      });
      expect(h.hasVisibleTaskRow()).toBe(false);
      expect(h.scrollBottom()).toBe(scrollBottomAfterT1);
    }

    // T2 续正文直至 message_end：任务行恒隐藏、固定区真实高度持续稳定
    await h.emit('T2', {
      type: 'message_update',
      role: 'assistant',
      partial: assistant([
        { type: 'thinking', thinking: '**一阶段分析**\n准备输出正文。' },
        { type: 'text', text: '#I01# 首段正文\n' },
        { type: 'thinking', thinking: k2 },
        { type: 'text', text: '#I02# 续段结论\n' },
      ]),
    });
    await h.drainTail('T2-release', 3);
    expect(h.hasVisibleTaskRow()).toBe(false);
    expect(h.scrollBottom()).toBe(scrollBottomAfterT1);
    await h.emit('message_end', {
      type: 'message_end',
      message: assistant([
        { type: 'thinking', thinking: '**一阶段分析**\n准备输出正文。' },
        { type: 'text', text: '#I01# 首段正文\n' },
        { type: 'thinking', thinking: k2 },
        { type: 'text', text: '#I02# 续段结论\n' },
      ]),
    });
    await h.drainTail('interleave-end');
    await h.emit('agent_end', { type: 'agent_end', status: 'completed' });
    expect(h.countLinesContaining('#I01#')).toBe(1);
    expect(h.countLinesContaining('#I02#')).toBe(1);
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
    h.stop();
  });

  it('animations: false 全链路直通：30 行一次突发当拍全量落屏，message_end 无短收尾延迟零丢行', async () => {
    const h = new Harness(80, 24, { animations: false });
    await openTurn(h, 84);
    const lines = Array.from({ length: 30 }, (_, i) => `#N${pad2(i + 1)}# 直通行 ${i + 1}`);
    const full = `${lines.join('\n')}\n`;
    await h.emit('direct-burst', {
      type: 'message_update',
      role: 'assistant',
      partial: assistant([{ type: 'text', text: full }]),
    });
    // 仅推进 2 ms，全量 30 行已立即可见（零轨道 B 缓冲）
    expect(h.countLinesContaining('#N30#')).toBe(1);
    await h.emit('message_end', {
      type: 'message_end',
      message: assistant([{ type: 'text', text: full }]),
    });
    await h.emit('agent_end', { type: 'agent_end', status: 'completed' });
    for (let i = 0; i < lines.length; i++) {
      expect(h.countLinesContaining(`#N${pad2(i + 1)}#`)).toBe(1);
    }
    expect(h.anomalies, summarize(h.anomalies)).toEqual([]);
    h.stop();
  });
});
