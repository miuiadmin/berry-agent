/**
 * 流式节拍件（07 §4.1 L220 流式节拍律批①②——2026-12-13 规范先行；L211 对端注：
 * 节拍律入规范、节拍数值作为设计初值住码面常量，落码后经真实高速思考模型与真终端
 * 实测校准回填并配回归锁）。
 *
 * 纯逻辑件：零 IO、零定时器、时间全经入参 now；不持有任何组件引用（任务行 / 转录
 * 的写入由编排层在拿到产出后自走其写口——本件只裁决「何时该显示哪个值」）。
 *
 * 双轨合治：
 * - **轨道 A——覆盖采样位**（`OverlaySampler`）：任务行活头（思考标题）、折叠思考
 *   标签、本轮 token 计数与上下文槽呈现读数四类状态摘要的呈现层显示缓存——领沿生效
 *   + 最小驻留窗 + 窗内覆盖暂存 + 窗满冲出。
 * - **轨道 B——正文与展开思考体的人眼节拍**（`StreamPacer`）：32 ms 拍、基线 1 行/拍、
 *   完整行优先与未闭合尾行游标（字素簇与空白词界截断 + 至少 1 完整字素保底）、快慢
 *   判定（慢流直出零滞后、单 chunk 跨 `\n` 放 1 行留尾）、比例加速双门与 250 ms 冷却、
 *   源序多块共享预算（折叠思考块不入队列、按源序轮到显现才入已放行面与 `slot.thinking`）、
 *   有效思考展开态翻转沿回灌 / 清弃、`message_end` ≤ 200 ms 短收尾均摊放行与兜底全排、
 *   R134 首包整包直出、以及 `animations = false` / 同步单测模式全链路零延迟直通。
 */
import { isStandardMessage, type AgentMessage } from '../../../contracts/index.js';
import { graphemeWidth, splitGraphemes, stringWidth } from '../../engine/index.js';

export interface StreamPacingParams {
  /** 轨道 A：任务行活头（思考标题）最小驻留窗（ms）——设计初值 300 */
  readonly headMinDwellMs: number;
  /** 轨道 A：折叠思考标签驻留窗（ms）——复用最小驻留窗同值 */
  readonly labelMinDwellMs: number;
  /** 轨道 A：本轮 token 计数与上下文槽呈现读数显示缓存窗（ms）——规范区间 250–500，设计初值 300 */
  readonly countDisplayWindowMs: number;
  /** 轨道 B：节拍拍长（ms）——复用既有 TICK_INTERVAL_MS，设计初值 32 */
  readonly tickIntervalMs: number;
  /** 轨道 B：基线每拍放行完整行数——设计初值 1 */
  readonly baselineLinesPerTick: number;
  /** 轨道 B：未闭合尾行游标基线单拍显示列预算——规范区间 8–12，设计初值 10（自决 B.4） */
  readonly cursorBaselineCols: number;
  /** 轨道 B：常规比例加速深度门（已换行完整行或游标等效行）——设计初值 12 */
  readonly catchUpBacklogLines: number;
  /** 轨道 B：常规比例加速队首等待门（ms）——设计初值 300 */
  readonly catchUpWaitMs: number;
  /** 轨道 B：比例加速倍率除数（ceil(积压 / 除数)）——设计初值 8 */
  readonly catchUpDivisor: number;
  /** 轨道 B：比例加速倍率下限——设计初值 2 */
  readonly catchUpMinFactor: number;
  /** 轨道 B：常规比例加速倍率上限——设计初值 12 */
  readonly catchUpMaxFactor: number;
  /** 轨道 B：严重积压深度门（绕过冷却并放宽上限）——设计初值 64 */
  readonly severeBacklogLines: number;
  /** 轨道 B：严重积压队首等待门（ms，绕过冷却并放宽上限）——设计初值 800 */
  readonly severeWaitMs: number;
  /** 轨道 B：严重积压倍率上限——设计初值 24 */
  readonly severeMaxFactor: number;
  /** 轨道 B：加速态排空回基线后的冷却时长（ms，仅抑制常规加速门）——设计初值 250 */
  readonly cooldownMs: number;
  /** 轨道 B：message_end 终态短收尾排空时间帽（ms）——设计初值 200 */
  readonly tailDrainMaxMs: number;
}

/**
 * 节拍参数表（码面单源、冻结——轨道 A 与轨道 B 全部设计初值由此单点承载；
 * 测试经构造参覆盖）。
 */
export const STREAM_PACING_PARAMS: StreamPacingParams = Object.freeze({
  headMinDwellMs: 300,
  labelMinDwellMs: 300,
  countDisplayWindowMs: 300,
  tickIntervalMs: 32,
  baselineLinesPerTick: 1,
  cursorBaselineCols: 10,
  catchUpBacklogLines: 12,
  catchUpWaitMs: 300,
  catchUpDivisor: 8,
  catchUpMinFactor: 2,
  catchUpMaxFactor: 12,
  severeBacklogLines: 64,
  severeWaitMs: 800,
  severeMaxFactor: 24,
  cooldownMs: 250,
  tailDrainMaxMs: 200,
});

/** 采样位产出（value = 本拍须写出的值；null = 本拍零写出——入暂存 / 等值 / 未到期 / 无窗） */
export type OverlayEmit<T> = { readonly value: T } | null;

/** 采样位构造参 */
export interface OverlaySamplerOptions<T> {
  /** 驻留窗长（ms ≥ 0） */
  readonly windowMs: number;
  /** 直通旗（true = 全链路零延迟：offer 即生效零缓存） */
  readonly passthrough: boolean;
  /** 等值判（缺省 Object.is——结构化值〔如计数缓存项〕注入字段全等判） */
  readonly equals?: (a: T, b: T) => boolean;
}

/** 覆盖采样位（轨道 A——最小驻留窗 + 覆盖暂存；三位同构 API：offer / due / reset） */
export class OverlaySampler<T> {
  private readonly windowMs: number;
  private readonly passthrough: boolean;
  private readonly equals: (a: T, b: T) => boolean;
  /** 在屏值（最近一次产出——领沿 / 冲出 / 直出所写）；hasShown = false 时无效 */
  private shown: T | undefined;
  private hasShown = false;
  /** 覆盖暂存槽（窗内后到覆盖先到）；hasPending = false 时无效 */
  private pending: T | undefined;
  private hasPending = false;
  /** 窗起点（null = 无窗——下一值领沿） */
  private windowStart: number | null = null;

  constructor(options: OverlaySamplerOptions<T>) {
    this.windowMs = Math.max(0, options.windowMs);
    this.passthrough = options.passthrough;
    this.equals = options.equals ?? ((a, b) => Object.is(a, b));
  }

  /** 在屏值是否与给定值全等（无在屏值恒不等） */
  private shownEquals(value: T): boolean {
    return this.hasShown && this.equals(this.shown as T, value);
  }

  /** 写在屏值账（领沿 / 冲出 / 直出的统一落账位） */
  private show(value: T): OverlayEmit<T> {
    this.shown = value;
    this.hasShown = true;
    this.hasPending = false;
    return { value };
  }

  /**
   * 采样输入：返回本拍须立即写出的值（领沿 / 直通），null = 已入暂存槽或等值零变更。
   * 无窗：等值零产出且不起窗（其后异值即刻领沿——在屏值本就已是该值）；异值领沿并起窗。
   * 有窗（含已满未冲出的窗）：只写暂存槽，冲出归 due（tick 位）。
   */
  offer(value: T, now: number): OverlayEmit<T> {
    if (this.passthrough) {
      if (this.shownEquals(value)) return null;
      return this.show(value);
    }
    if (this.windowStart !== null) {
      this.pending = value; // 后到覆盖先到——不丢最新值
      this.hasPending = true;
      return null;
    }
    if (this.shownEquals(value)) return null;
    this.windowStart = now;
    return this.show(value);
  }

  /**
   * 窗满冲出（调用方 tick 位每拍调用）：未到期 / 无窗 / 无暂存 / 冲出值与在屏值全等
   * 均返 null。到期有暂存：冲出并自本拍重起窗（至多每窗一换）；到期无暂存：关窗。
   */
  due(now: number): OverlayEmit<T> {
    if (this.passthrough || this.windowStart === null) return null;
    if (now < this.windowStart + this.windowMs) return null; // 未到期
    this.windowStart = null;
    if (!this.hasPending) return null; // 到期无暂存——关窗
    const value = this.pending as T;
    this.hasPending = false;
    if (this.shownEquals(value)) return null; // 等值静默跳过
    this.windowStart = now; // 自冲出拍重起窗
    return this.show(value);
  }

  /** 复位：清暂存槽、复位窗、清在屏值账（下一值重新领沿——同值再现亦领沿） */
  reset(): void {
    this.shown = undefined;
    this.hasShown = false;
    this.pending = undefined;
    this.hasPending = false;
    this.windowStart = null;
  }
}

/* ============================================================================
 * 轨道 B——正文与展开思考体的人眼节拍（07 §4.1 L220 ②③④）
 * ============================================================================ */

/**
 * 思考已定判据（批 10i / L220 ② 其一单源）：末思考块先于末文本块（文本已起且其后无思考）。
 * 既供上游钟戳切换侦测（thinkingSettledAt），也供 StreamPacer 已放行块序列判据消费。
 */
export function thinkingSettledBeforeText(content: readonly { readonly type: string }[]): boolean {
  let lastText = -1;
  let lastThinking = -1;
  for (let i = 0; i < content.length; i++) {
    const type = content[i]!.type;
    if (type === 'text') lastText = i;
    else if (type === 'thinking') lastThinking = i;
  }
  return lastThinking !== -1 && lastText > lastThinking;
}

/** 游标切分结果 */
export interface TailSliceResult {
  /** 本拍放行的前缀（完整字素簇边界） */
  readonly slice: string;
  /** 余下待放行尾串 */
  readonly rest: string;
  /** 是否已全量放完（rest === ''） */
  readonly complete: boolean;
}

/** 判断单字素是否为空白词界 */
function isWhitespaceGrapheme(grapheme: string): boolean {
  return /^\s+$/.test(grapheme);
}

/** 单字素列推进（与 engine/width.ts tab 8 列停靠位同源） */
function advanceDisplayCol(col: number, grapheme: string): number {
  if (grapheme === '\t') return col + (8 - (col % 8));
  return col + graphemeWidth(grapheme);
}

/**
 * 未闭合尾行游标切分（07 §4.1 L220 ② & 义务 #8）：
 * 按字素簇与空白词界截断，CJK 双宽字与 Emoji ZWJ 组合字素簇绝不撕裂；
 * 遇超预算不可切长词或单字素保底前进至少 1 个完整字素簇防停滞；
 * 无空白词界时若切点恰好劈开连续 `*`（如 `**` / `***` 行内强调定界符）且退至该星跑前
 * 仍留至少 1 字素，则退至星跑之前避免劈裂定界符。
 */
export function sliceTailByBudget(text: string, colBudget: number): TailSliceResult {
  if (text === '') return { slice: '', rest: '', complete: true };
  const budget = Math.max(1, Math.floor(colBudget));
  const graphemes = splitGraphemes(text);
  let col = 0;
  let maxFit = 0;
  for (let i = 0; i < graphemes.length; i++) {
    const next = advanceDisplayCol(col, graphemes[i]!);
    if (next > budget) break;
    col = next;
    maxFit = i + 1;
  }
  if (maxFit >= graphemes.length) {
    return { slice: text, rest: '', complete: true };
  }
  // 单字素超预算（如预算 1 列遇双宽汉字或 ZWJ 簇）：保底前进 1 个完整字素簇防停滞
  if (maxFit === 0) maxFit = 1;

  let cut = maxFit;
  // 若切点落在非空白连续词中间，优先退至 [1..maxFit] 内末个空白词界之后
  if (!isWhitespaceGrapheme(graphemes[cut]!) && !isWhitespaceGrapheme(graphemes[cut - 1]!)) {
    let wordBoundary = -1;
    for (let k = cut - 1; k >= 1; k--) {
      if (isWhitespaceGrapheme(graphemes[k - 1]!)) {
        wordBoundary = k;
        break;
      }
    }
    if (wordBoundary >= 1) {
      cut = wordBoundary;
    } else if (graphemes[cut - 1] === '*' && graphemes[cut] === '*') {
      // 无空白词界且恰好劈开连续 `*` 强调定界符：退至星跑前（保底 ≥ 1 字素）
      let runStart = cut - 1;
      while (runStart > 0 && graphemes[runStart - 1] === '*') runStart -= 1;
      if (runStart >= 1) cut = runStart;
    }
  }

  let slice = '';
  for (let i = 0; i < cut; i++) slice += graphemes[i]!;
  const rest = text.slice(slice.length);
  return { slice, rest, complete: rest === '' };
}

/** 轨道 B 待放行完整行（含末尾 '\n'） */
interface PendingLine {
  readonly text: string;
  readonly arrivedAt: number;
}

/** 轨道 B 未闭合尾行分片（不含 '\n'；首项 arrivedAt 即游标态队首等待起点） */
interface PendingFragment {
  text: string;
  readonly arrivedAt: number;
}

/** 源序多块内部账（与 partial.content 块下标对齐） */
interface PacerBlock {
  readonly blockIndex: number;
  readonly kind: 'thinking' | 'text' | 'image';
  /** 上游镜像全文（思考块始终留存最新原文供活头提取与折叠回灌用） */
  upstream: string;
  /** 已放行入 LiveTranscript 的文本（折叠思考块 entered=true 时与 upstream 等值以保标签在场） */
  released: string;
  /** 是否已进入已放行块序列（未轮到显现的后继块恒 false，不入 slot.thinking / tailKind / settled） */
  entered: boolean;
  /** 轨道 B 待放行完整行队列 */
  lines: PendingLine[];
  /** 轨道 B 未闭合尾行分片队列 */
  tail: PendingFragment[];
  /**
   * 挂起期 false → true 回灌载荷长度（仅思考块）：
   * 源序位于在途正文之后的思考块在挂起期发生展开时记下彼刻镜像长度；
   * 待前序正文放空轮到显现时一次性整段释放 [0, pendingRefillLen)，此后新增续走轨道 B；
   * 若挂起期再次 true → false（义务 #11）则清零并保留源序占位。
   */
  pendingRefillLen: number;
}

/** StreamPacer 每次推进后的只读投影快照（供 LiveTranscript 与 TuiBackend 单源消费） */
export interface PacerSnapshot {
  /** 已放行入 LiveTranscript 的合并正文文本（兼容 text 与 image/image-ref 占位） */
  readonly text: string;
  /** 已放行入 LiveTranscript 的合并思考文本（'\n\n' 串接全部 entered 思考块） */
  readonly thinking: string;
  /** 已放行块序列上的 thinkingSettled（末已放行思考块先于末已放行文本块） */
  readonly thinkingSettled: boolean;
  /** 上游思考首次非空到达钟戳（ms；定稿思考时长起点） */
  readonly thinkingStartAt: number | null;
  /** 上游最近一次 thinkingSettled false → true 切换钟戳（ms；义务 #4：不含放行延迟） */
  readonly thinkingSettledAt: number | null;
  /** 已放行块序列末块类型（驱动相位 / R80 单调锁 / 相位切换计数失效 / 压缩复原律） */
  readonly tailKind: 'thinking' | 'text' | null;
  /** 已放行块序列中末思考块的原始 content 下标（null = 无已放行思考块；活头块界判据） */
  readonly lastThinkingBlockIndex: number | null;
  /** 已进入已放行面的思考文本是否发生变动（义务 #12：未轮到显现的后继折叠思考块恒 false） */
  readonly enteredThinkingChanged: boolean;
  /** 已放行可见面（text / thinking / thinkingSettled / tailKind / lastThinkingBlockIndex）是否变动 */
  readonly releasedChanged: boolean;
  /** message_end 200 ms 短收尾是否在本拍排空完毕 */
  readonly tailDrainCompleted: boolean;
}

/** beginTailDrain 返值 */
export interface TailDrainStartResult {
  /** true = 队列已空（或直通），可立即同步摘槽定稿；false = 已进入 ≤ 200 ms 短收尾挂起态 */
  readonly drained: boolean;
  readonly snapshot: PacerSnapshot;
}

/** StreamPacer 构造参 */
export interface StreamPacerOptions {
  /** 直通旗（animations = false ∨ 无调度器同步单测模式 → 全链路零延迟直出） */
  readonly passthrough: boolean;
  /** 可选参数覆盖（缺席取单源 STREAM_PACING_PARAMS） */
  readonly params?: StreamPacingParams;
}

/** 前态摘要（用于精确计算 releasedChanged / enteredThinkingChanged） */
interface ReleasedDigest {
  readonly text: string;
  readonly thinking: string;
  readonly thinkingSettled: boolean;
  readonly tailKind: 'thinking' | 'text' | null;
  readonly lastThinkingBlockIndex: number | null;
}

/** 判断块在轨道 B 是否有未放行内容 */
function hasBlockPending(block: PacerBlock): boolean {
  return block.lines.length > 0 || block.tail.length > 0;
}

/** 拼接某块未闭合尾行分片 */
function joinTailFragments(block: PacerBlock): string {
  if (block.tail.length === 0) return '';
  if (block.tail.length === 1) return block.tail[0]!.text;
  let out = '';
  for (const frag of block.tail) out += frag.text;
  return out;
}

/** 消费块尾行分片队列头部指定 UTF-16 长度（保持 tail[0].arrivedAt 为最早未放行片段时刻） */
function consumeTailPrefix(block: PacerBlock, utf16Length: number): void {
  let rem = utf16Length;
  while (rem > 0 && block.tail.length > 0) {
    const front = block.tail[0]!;
    if (front.text.length <= rem) {
      rem -= front.text.length;
      block.tail.shift();
    } else {
      front.text = front.text.slice(rem);
      rem = 0;
    }
  }
}

/** 把新增文本差分按 '\n' 拆入某块的完整行队列与未闭合尾行分片（含游标中途收 '\n' 收口） */
function enqueueDelta(block: PacerBlock, delta: string, now: number): void {
  if (delta === '') return;
  let start = 0;
  let nl = delta.indexOf('\n', start);
  while (nl !== -1) {
    const piece = delta.slice(start, nl + 1); // 含末尾 '\n'
    if (block.tail.length > 0) {
      // 游标推进中途收到 '\n' 闭合该行：剩余片段（保留最早到达钟戳）并入完整行路径收口
      const oldestAt = block.tail[0]!.arrivedAt;
      const merged = joinTailFragments(block) + piece;
      block.tail = [];
      block.lines.push({ text: merged, arrivedAt: oldestAt });
    } else {
      block.lines.push({ text: piece, arrivedAt: now });
    }
    start = nl + 1;
    nl = delta.indexOf('\n', start);
  }
  if (start < delta.length) {
    block.tail.push({ text: delta.slice(start), arrivedAt: now });
  }
}

/**
 * 轨道 B 流式节拍件（07 §4.1 L220 ②③④）：
 * 纯逻辑状态机，零 IO、零定时器，所有时间经入参 `now` 注入。
 */
export class StreamPacer {
  private readonly passthrough: boolean;
  private readonly params: StreamPacingParams;
  /** 源序块表（按原始 content 下标升序） */
  private blocks: PacerBlock[] = [];
  /** 上次观测到的有效思考展开态（用于检测翻转沿） */
  private effectiveExpanded = false;
  /** 上游思考首次非空到达时刻 */
  private upstreamThinkingStartAt: number | null = null;
  /** 上游最近一次 thinkingSettled false → true 时刻（义务 #4） */
  private upstreamThinkingSettledAt: number | null = null;
  /** 上游上一次 thinkingSettled 观测值 */
  private prevUpstreamSettled = false;
  /** 上次轨道 B 实际放行时刻（null = 首放，视同满足 ≥ 1 拍——自决 B.4） */
  private lastReleaseAt: number | null = null;
  /** 比例加速滞回状态（进入后直至完整行与未闭合尾行均排空才回基线并启冷却） */
  private accelerated = false;
  /** 冷却截止时刻（null = 无冷却；now < cooldownUntil 仅抑制常规加速门） */
  private cooldownUntil: number | null = null;
  /** message_end 短收尾截止时刻（null = 非短收尾态） */
  private tailDrainDeadline: number | null = null;

  constructor(options: StreamPacerOptions) {
    this.passthrough = options.passthrough;
    this.params = options.params ?? STREAM_PACING_PARAMS;
  }

  /** 轨道 B 是否有未放行完整行或未闭合尾行（或待激活挂起回灌载荷） */
  get hasBacklog(): boolean {
    for (const block of this.blocks) {
      if (hasBlockPending(block) || block.pendingRefillLen > 0) return true;
    }
    return false;
  }

  /** 是否正处于 message_end ≤ 200 ms 短收尾挂起态 */
  get inTailDrain(): boolean {
    return this.tailDrainDeadline !== null;
  }

  /** 是否有任何轨道 B 在途队列或短收尾待 tick 推进（tick() 门控早退判据） */
  get hasPendingWork(): boolean {
    return this.tailDrainDeadline !== null || this.hasBacklog;
  }

  /** 按已放行思考块原始下标读取上游镜像最新原文（活头提取用，不经轨道 B FIFO） */
  mirroredThinkingOf(blockIndex: number): string | null {
    const block = this.blocks.find((b) => b.blockIndex === blockIndex && b.kind === 'thinking');
    return block !== undefined ? block.upstream : null;
  }

  /** 读取当前只读投影快照（无变动标记形） */
  snapshot(): PacerSnapshot {
    const d = this.digest();
    return {
      ...d,
      thinkingStartAt: this.upstreamThinkingStartAt,
      thinkingSettledAt: this.upstreamThinkingSettledAt,
      enteredThinkingChanged: false,
      releasedChanged: false,
      tailDrainCompleted: false,
    };
  }

  /** 全量复位（message_start / message_end 完成摘槽 / onRepaint / stop） */
  reset(): void {
    this.blocks = [];
    this.upstreamThinkingStartAt = null;
    this.upstreamThinkingSettledAt = null;
    this.prevUpstreamSettled = false;
    this.lastReleaseAt = null;
    this.accelerated = false;
    this.cooldownUntil = null;
    this.tailDrainDeadline = null;
  }

  /**
   * 常规流式快照摄取（message_update）：
   * - 直通模式全量同步直出；
   * - 折叠态思考块只更新镜像，轮到显现时直接并入已放行面、不入轨道 B 队列；
   * - 慢流判定满足（入队前队空 ∧ 非短收尾 ∧ 距上次放行 ≥ 1 拍 ∧ 新增 ≤ 1 拍预算，含
   *   义务 #8 单 chunk 恰跨 '\n' 放 1 完整行留尾）时当拍直出零延迟；否则按拍入队。
   */
  ingest(message: AgentMessage, effectiveThinkingExpanded: boolean, now: number): PacerSnapshot {
    const before = this.digest();
    if (this.effectiveExpanded !== effectiveThinkingExpanded) {
      this.applyExpandedFlip(effectiveThinkingExpanded);
    }
    if (this.passthrough) {
      this.syncFromMessage(message, effectiveThinkingExpanded, now, true);
      this.lastReleaseAt = now;
      return this.buildSnapshot(before, false);
    }
    const wasEmpty = !this.hasBacklog;
    this.syncFromMessage(message, effectiveThinkingExpanded, now, false);
    this.activateReadyLeadingBlocks(effectiveThinkingExpanded);

    // 慢流直出判定（冷却期不阻塞队空慢流直出；首次 lastReleaseAt === null 视同 ≥ 1 拍）
    if (wasEmpty && this.tailDrainDeadline === null && this.hasBacklog) {
      const gapOk = this.lastReleaseAt === null || now - this.lastReleaseAt >= this.params.tickIntervalMs;
      if (gapOk) {
        this.trySlowPathRelease(effectiveThinkingExpanded, now);
      }
    }
    return this.buildSnapshot(before, false);
  }

  /**
   * 义务 #5 R134 整包换入（切回在飞会话首条无槽 assistant message_update）：
   * 一次性将当前快照全量放入已放行面、零重放积压；此后新增增量再正常进入轨道 B 节拍。
   */
  ingestWhole(message: AgentMessage, effectiveThinkingExpanded: boolean, now: number): PacerSnapshot {
    const before = this.digest();
    this.reset();
    this.effectiveExpanded = effectiveThinkingExpanded;
    this.syncFromMessage(message, effectiveThinkingExpanded, now, true);
    this.lastReleaseAt = now;
    return this.buildSnapshot(before, false);
  }

  /**
   * 有效思考展开态翻转沿（07 §4.1 L220 ② & 义务 #6 / #11）：
   * - false → true：已进入块已持镜像全文即刻显现；尚在挂起期位于在途正文之后的思考块
   *   记下回灌基线长度（pendingRefillLen）挂于正文之后不越队，轮到时整段显现；
   * - true → false：清弃全部思考块轨道 B 未放行体缓冲——已进入块回归镜像全文（仅标签行
   *   在场、事后展开不丢体），挂起块保留源序占位（不入已放行面与 slot.thinking）；
   * - true → true / false → false：零清弃、零停流。
   */
  onEffectiveThinkingExpandedChange(nextExpanded: boolean, _now: number): PacerSnapshot {
    const before = this.digest();
    if (this.effectiveExpanded === nextExpanded) {
      return this.buildSnapshot(before, false);
    }
    this.applyExpandedFlip(nextExpanded);
    return this.buildSnapshot(before, false);
  }

  /**
   * 节拍推进（TuiBackend.tick() 每 32 ms 拍调用一次）：
   * - 常规态：完整行优先（比例加速双门与 250 ms 冷却） / 无完整行时未闭合尾行游标（同比放大）；
   * - 短收尾态：按剩余拍数均摊放行完整行或游标列，至迟于 200 ms 终拍兜底全量排空。
   */
  tick(effectiveThinkingExpanded: boolean, now: number): PacerSnapshot {
    const before = this.digest();
    if (this.effectiveExpanded !== effectiveThinkingExpanded) {
      this.applyExpandedFlip(effectiveThinkingExpanded);
    }
    if (this.passthrough) {
      const hadDrain = this.tailDrainDeadline !== null;
      this.flushBlocksAll();
      this.tailDrainDeadline = null;
      return this.buildSnapshot(before, hadDrain);
    }

    // 分支一：message_end ≤ 200 ms 短收尾态
    if (this.tailDrainDeadline !== null) {
      const remainingMs = this.tailDrainDeadline - now;
      if (remainingMs <= 0 || !this.hasBacklog) {
        this.flushBlocksAll();
        this.tailDrainDeadline = null;
        this.accelerated = false;
        this.cooldownUntil = null;
        this.lastReleaseAt = now;
        return this.buildSnapshot(before, true);
      }
      const remainingTicks = Math.max(1, Math.ceil(remainingMs / this.params.tickIntervalMs));
      this.stepTailDrain(remainingTicks, effectiveThinkingExpanded, now);
      this.lastReleaseAt = now;
      this.activateReadyLeadingBlocks(effectiveThinkingExpanded);
      if (!this.hasBacklog) {
        this.tailDrainDeadline = null;
        this.accelerated = false;
        this.cooldownUntil = null;
        return this.buildSnapshot(before, true);
      }
      return this.buildSnapshot(before, false);
    }

    // 分支二：常规节拍推进
    if (!this.hasBacklog) {
      return this.buildSnapshot(before, false);
    }
    if (this.cooldownUntil !== null && now >= this.cooldownUntil) {
      this.cooldownUntil = null;
    }

    this.stepNormalTick(effectiveThinkingExpanded, now);
    this.lastReleaseAt = now;
    this.activateReadyLeadingBlocks(effectiveThinkingExpanded);

    // 加速滞回结算：仅加速态（含游标加速态）且完整行与未闭合尾行均排空时回基线并启 250 ms 冷却
    if (!this.hasBacklog && this.accelerated) {
      this.accelerated = false;
      this.cooldownUntil = now + this.params.cooldownMs;
    }
    return this.buildSnapshot(before, false);
  }

  /**
   * message_end 到达入口（07 §4.1 L220 ④）：
   * 先将终态消息末段增量与镜像核准入块；队列空（或直通）立即全排返回 drained: true，
   * 否则开启 ≤ 200 ms 短收尾挂起态返回 drained: false。
   */
  beginTailDrain(finalMessage: AgentMessage, effectiveThinkingExpanded: boolean, now: number): TailDrainStartResult {
    const before = this.digest();
    if (this.effectiveExpanded !== effectiveThinkingExpanded) {
      this.applyExpandedFlip(effectiveThinkingExpanded);
    }
    if (this.passthrough) {
      this.syncFromMessage(finalMessage, effectiveThinkingExpanded, now, true);
      this.tailDrainDeadline = null;
      this.lastReleaseAt = now;
      return { drained: true, snapshot: this.buildSnapshot(before, true) };
    }
    this.syncFromMessage(finalMessage, effectiveThinkingExpanded, now, false);
    this.activateReadyLeadingBlocks(effectiveThinkingExpanded);
    if (!this.hasBacklog) {
      this.flushBlocksAll();
      this.tailDrainDeadline = null;
      return { drained: true, snapshot: this.buildSnapshot(before, true) };
    }
    this.tailDrainDeadline = now + this.params.tailDrainMaxMs;
    return { drained: false, snapshot: this.buildSnapshot(before, false) };
  }

  /** 全量即刻排空（通用交互排空 / 中断 / 切视图 / resize / repaint / 终拍兜底） */
  flushAll(effectiveThinkingExpanded: boolean): PacerSnapshot {
    const before = this.digest();
    const hadDrain = this.tailDrainDeadline !== null;
    this.effectiveExpanded = effectiveThinkingExpanded;
    this.flushBlocksAll();
    this.tailDrainDeadline = null;
    this.accelerated = false;
    this.cooldownUntil = null;
    return this.buildSnapshot(before, hadDrain);
  }

  /* ---------------- 内部实现 ---------------- */

  /** 有效思考展开态翻转处理（单源） */
  private applyExpandedFlip(nextExpanded: boolean): void {
    const prev = this.effectiveExpanded;
    this.effectiveExpanded = nextExpanded;
    if (!prev && nextExpanded) {
      // false → true：已进入块已持镜像全文即刻显现；尚在挂起期未进入块记下回灌载荷挂于前序正文之后
      for (const block of this.blocks) {
        if (block.kind !== 'thinking') continue;
        if (!block.entered && block.upstream.length > 0) {
          block.pendingRefillLen = block.upstream.length;
          block.lines = [];
          block.tail = [];
        }
      }
      this.activateReadyLeadingBlocks(true);
    } else if (prev && !nextExpanded) {
      // true → false：清弃全部思考块轨道 B 未放行体缓冲——已进入块归镜像全文保标签在场，
      // 挂起块保留源序占位（义务 #11：不进入已放行面与 slot.thinking）
      for (const block of this.blocks) {
        if (block.kind !== 'thinking') continue;
        block.lines = [];
        block.tail = [];
        block.pendingRefillLen = 0;
        if (block.entered) {
          block.released = block.upstream;
        }
      }
      this.activateReadyLeadingBlocks(false);
      // 队列因折叠主动弃队而归空：复位比例加速滞回位回基线（L220 ③），不误起 250 ms 冷却
      if (!this.hasBacklog) {
        this.accelerated = false;
      }
    }
  }

  /** 将上游快照（partial / final）同步到源序块表并记录上游思考钟戳 */
  private syncFromMessage(message: AgentMessage, expanded: boolean, now: number, adoptAll: boolean): void {
    if (!isStandardMessage(message) || message.role !== 'assistant') return;
    const content = message.content;
    if (!Array.isArray(content)) return;

    // 上游思考钟戳单源（义务 #4：thinkingSettledAt 记上游 false → true 切换时刻）
    let hasNonEmptyThinking = false;
    for (const raw of content) {
      if (raw.type === 'thinking' && typeof raw.thinking === 'string' && raw.thinking !== '') {
        hasNonEmptyThinking = true;
        break;
      }
    }
    if (this.upstreamThinkingStartAt === null && hasNonEmptyThinking) {
      this.upstreamThinkingStartAt = now;
    }
    const upstreamSettled = thinkingSettledBeforeText(content);
    if (upstreamSettled && !this.prevUpstreamSettled) {
      this.upstreamThinkingSettledAt = now;
    }
    this.prevUpstreamSettled = upstreamSettled;

    // 同步每一块（宽面读取以兼容 image/image-ref 扩展块形；支持旧下标追加文本的差分入队）
    const blocksRaw: readonly { readonly type: string; readonly text?: string; readonly thinking?: string }[] = content;
    for (let i = 0; i < blocksRaw.length; i++) {
      const raw = blocksRaw[i]!;
      let kind: 'thinking' | 'text' | 'image';
      let rawText: string;
      if (raw.type === 'thinking' && typeof raw.thinking === 'string') {
        kind = 'thinking';
        rawText = raw.thinking;
      } else if (raw.type === 'text' && typeof raw.text === 'string') {
        kind = 'text';
        rawText = raw.text;
      } else if (raw.type === 'image' || raw.type === 'image-ref') {
        kind = 'image';
        rawText = '';
      } else {
        continue; // toolCall / redacted 等非呈现块跳过
      }

      let block = this.blocks.find((b) => b.blockIndex === i);
      if (block === undefined) {
        block = {
          blockIndex: i,
          kind,
          upstream: '',
          released: '',
          entered: false,
          lines: [],
          tail: [],
          pendingRefillLen: 0,
        };
        this.insertBlockSorted(block);
      }

      if (kind === 'image') {
        if (adoptAll) block.entered = true;
        continue;
      }

      const delta = rawText.length > block.upstream.length ? rawText.slice(block.upstream.length) : '';
      block.upstream = rawText;

      if (adoptAll) {
        block.released = rawText;
        block.entered = true;
        block.lines = [];
        block.tail = [];
        block.pendingRefillLen = 0;
        continue;
      }

      if (kind === 'thinking') {
        if (!expanded) {
          // 折叠态思考块不入轨道 B 队列；已进入块同步镜像到 released 供标签采样与事后展开
          if (block.entered) block.released = rawText;
        } else if (delta !== '') {
          enqueueDelta(block, delta, now);
        }
      } else if (delta !== '') {
        enqueueDelta(block, delta, now);
      }
    }
  }

  /** 保持块表按 blockIndex 严格升序 */
  private insertBlockSorted(block: PacerBlock): void {
    let idx = this.blocks.length;
    while (idx > 0 && this.blocks[idx - 1]!.blockIndex > block.blockIndex) idx -= 1;
    this.blocks.splice(idx, 0, block);
  }

  /**
   * 激活源序前导就绪块：
   * 遇到任意存在轨道 B 待放行队列的阻塞块即止步（严格守源序，绝不越队插前）。
   * - 折叠思考块：轮到时置 entered=true、镜像全文并入 released；
   * - 展开思考块：若有挂起回灌基线（pendingRefillLen > 0），轮到时一次性整段释放该基线、
   *   置 entered=true，此后队列中剩余新增继续按轨道 B 放行；
   * - 图像占位块 / 空块：前序无阻塞时直接 entered=true。
   */
  private activateReadyLeadingBlocks(expanded: boolean): void {
    for (const block of this.blocks) {
      if (block.kind === 'image') {
        block.entered = true;
        continue;
      }
      if (block.kind === 'thinking') {
        if (!expanded) {
          if (!block.entered) {
            block.entered = true;
            block.released = block.upstream;
          }
          continue;
        }
        if (block.pendingRefillLen > 0) {
          block.released = block.upstream.slice(0, block.pendingRefillLen);
          block.entered = true;
          block.pendingRefillLen = 0;
        }
        if (hasBlockPending(block)) break;
        if (!block.entered && block.upstream === '') {
          block.entered = true;
        }
        continue;
      }
      // text 块
      if (hasBlockPending(block)) break;
      if (!block.entered && block.upstream === '') {
        block.entered = true;
      }
    }
  }

  /** 慢流直出判定与当拍放行（义务 #8：单 chunk 恰跨 '\n' 放行 1 完整行、尾行留待下一拍） */
  private trySlowPathRelease(expanded: boolean, now: number): void {
    const head = this.firstPendingBlock();
    if (head === null) return;
    const totalLines = this.totalPendingLines();

    if (totalLines === 0) {
      // 纯未闭合尾行：仅单块待放行且显示宽 ≤ 游标基线预算时直出
      const otherPending = this.blocks.some((b) => b !== head && hasBlockPending(b));
      if (otherPending) return;
      const tailText = joinTailFragments(head);
      if (stringWidth(tailText) <= this.params.cursorBaselineCols) {
        head.released += tailText;
        head.entered = true;
        head.tail = [];
        this.lastReleaseAt = now;
        this.activateReadyLeadingBlocks(expanded);
      }
      return;
    }

    if (totalLines <= this.params.baselineLinesPerTick && head.lines.length === totalLines) {
      // 恰 1 条完整行（无尾行或伴 ≤ 游标基线列的少量未闭合尾行）：直出 1 条完整行，尾行留待下一拍
      const otherPending = this.blocks.some((b) => b !== head && hasBlockPending(b));
      if (otherPending) return;
      const tailWidth = head.tail.length > 0 ? stringWidth(joinTailFragments(head)) : 0;
      if (tailWidth <= this.params.cursorBaselineCols) {
        this.releaseLinesFromSourceOrder(totalLines, expanded);
        this.lastReleaseAt = now;
        this.activateReadyLeadingBlocks(expanded);
      }
    }
  }

  /** 常规拍步进（完整行优先 + 游标同比加速 + 双门冷却） */
  private stepNormalTick(expanded: boolean, now: number): void {
    const head = this.firstPendingBlock();
    if (head === null) return;
    const totalLines = this.totalPendingLines();

    if (head.lines.length > 0) {
      const waitMs = Math.max(0, now - head.lines[0]!.arrivedAt);
      const factor = this.resolvePacingFactor(totalLines, waitMs, now);
      const lineBudget = this.accelerated ? factor : this.params.baselineLinesPerTick;
      this.releaseLinesFromSourceOrder(lineBudget, expanded);
      return;
    }

    // 无完整行：未闭合尾行游标态（等效积压行 = ceil(显示列 / 基线列预算) + 后继完整行）
    const tailText = joinTailFragments(head);
    const tailCols = stringWidth(tailText);
    const equivLines = Math.max(1, Math.ceil(tailCols / this.params.cursorBaselineCols)) + totalLines;
    const waitMs = head.tail.length > 0 ? Math.max(0, now - head.tail[0]!.arrivedAt) : 0;
    const factor = this.resolvePacingFactor(equivLines, waitMs, now);
    const colBudget = this.accelerated ? this.params.cursorBaselineCols * factor : this.params.cursorBaselineCols;
    this.releaseCursorFromBlock(head, colBudget);
  }

  /** 终态短收尾均摊步进（剩余拍数 = max(1, ceil(剩余毫秒 / 拍长))） */
  private stepTailDrain(remainingTicks: number, expanded: boolean, _now: number): void {
    const head = this.firstPendingBlock();
    if (head === null) return;
    const totalLines = this.totalPendingLines();

    if (head.lines.length > 0) {
      const lineBudget = Math.max(1, Math.ceil(totalLines / remainingTicks));
      this.releaseLinesFromSourceOrder(lineBudget, expanded);
      // 若恰为终拍（remainingTicks === 1）且所有完整行已放完，同拍收口剩余尾行免多拖一拍
      if (remainingTicks === 1) {
        this.flushBlocksAll();
      }
      return;
    }

    // 剩余完整行 === 0 或前块只剩未闭合尾行：按剩余显示列均摊放行
    const tailText = joinTailFragments(head);
    const tailCols = Math.max(1, stringWidth(tailText));
    const colTicks = totalLines > 0 ? Math.max(1, remainingTicks - 1) : remainingTicks;
    const colBudget = Math.max(1, Math.ceil(tailCols / colTicks));
    this.releaseCursorFromBlock(head, colBudget);
    // 终拍（remainingTicks === 1）同拍兜底收口后续块（与完整行分支对称，守 ≤ 200 ms 上限）
    if (remainingTicks === 1) {
      this.flushBlocksAll();
    }
  }

  /** 根据积压量与队首等待时长评估双门加速与冷却，返回本拍倍率（加速态下 [2..12/24]） */
  private resolvePacingFactor(backlog: number, waitMs: number, now: number): number {
    const hitSevere = backlog >= this.params.severeBacklogLines || waitMs >= this.params.severeWaitMs;
    const inCooldown = this.cooldownUntil !== null && now < this.cooldownUntil;
    const hitNormal =
      !inCooldown && (backlog >= this.params.catchUpBacklogLines || waitMs >= this.params.catchUpWaitMs);

    if (hitSevere) {
      this.accelerated = true;
      this.cooldownUntil = null; // 严重积压门绕过并打破冷却
    } else if (hitNormal) {
      this.accelerated = true;
    }

    if (!this.accelerated) return 1;
    const upper = hitSevere ? this.params.severeMaxFactor : this.params.catchUpMaxFactor;
    const raw = Math.ceil(backlog / this.params.catchUpDivisor);
    return Math.min(upper, Math.max(this.params.catchUpMinFactor, raw));
  }

  /** 按源序消耗完整行预算（共享拍预算；遇未闭合尾行止步不启游标、严格守源序） */
  private releaseLinesFromSourceOrder(budget: number, expanded: boolean): void {
    let left = Math.max(1, budget);
    for (const block of this.blocks) {
      if (left <= 0) break;
      if (block.kind === 'image') {
        block.entered = true;
        continue;
      }
      if (block.kind === 'thinking' && !expanded) {
        if (!block.entered) {
          block.entered = true;
          block.released = block.upstream;
        }
        continue;
      }
      if (block.kind === 'thinking' && block.pendingRefillLen > 0) {
        block.released = block.upstream.slice(0, block.pendingRefillLen);
        block.entered = true;
        block.pendingRefillLen = 0;
      }
      while (left > 0 && block.lines.length > 0) {
        const line = block.lines.shift()!;
        block.released += line.text;
        block.entered = true;
        left -= 1;
      }
      if (hasBlockPending(block)) break; // 本块仍有未放行完整行或未闭合尾行——不越队偷放后块
    }
  }

  /** 对单个仅有未闭合尾行的块按列预算推进游标 */
  private releaseCursorFromBlock(block: PacerBlock, colBudget: number): void {
    const tailText = joinTailFragments(block);
    if (tailText === '') return;
    const res = sliceTailByBudget(tailText, colBudget);
    block.released += res.slice;
    block.entered = true;
    consumeTailPrefix(block, res.slice.length);
  }

  /** 将全部块强制同步至上游全文（flushAll / 终拍兜底） */
  private flushBlocksAll(): void {
    for (const block of this.blocks) {
      block.released = block.upstream;
      block.entered = true;
      block.lines = [];
      block.tail = [];
      block.pendingRefillLen = 0;
    }
  }

  /** 源序第一个存在待放行队列的块 */
  private firstPendingBlock(): PacerBlock | null {
    for (const block of this.blocks) {
      if (hasBlockPending(block)) return block;
    }
    return null;
  }

  /** 全部块待放行完整行总数（不含未闭合尾行） */
  private totalPendingLines(): number {
    let total = 0;
    for (const block of this.blocks) total += block.lines.length;
    return total;
  }

  /** 计算当前已放行面的权威投影摘要 */
  private digest(): ReleasedDigest {
    let text = '';
    let lastWasImage = false;
    let imageSeq = 0;
    const thinkingParts: string[] = [];
    const enteredTypes: Array<{ readonly type: string }> = [];
    let tailKind: 'thinking' | 'text' | null = null;
    let lastThinkingBlockIndex: number | null = null;

    for (const block of this.blocks) {
      if (!block.entered) continue;
      if (block.kind === 'thinking') {
        thinkingParts.push(block.released);
        enteredTypes.push({ type: 'thinking' });
        tailKind = 'thinking';
        lastThinkingBlockIndex = block.blockIndex;
      } else if (block.kind === 'text') {
        if (lastWasImage) text += '\n';
        text += block.released;
        lastWasImage = false;
        enteredTypes.push({ type: 'text' });
        tailKind = 'text';
      } else if (block.kind === 'image') {
        imageSeq += 1;
        if (text !== '' && !text.endsWith('\n')) text += '\n';
        text += `[图片 #${imageSeq}]`;
        lastWasImage = true;
      }
    }

    return {
      text,
      thinking: thinkingParts.join('\n\n'),
      thinkingSettled: thinkingSettledBeforeText(enteredTypes),
      tailKind,
      lastThinkingBlockIndex,
    };
  }

  /** 结合前态摘要构造快照（精确计算 releasedChanged / enteredThinkingChanged） */
  private buildSnapshot(before: ReleasedDigest, tailDrainCompleted: boolean): PacerSnapshot {
    const after = this.digest();
    const enteredThinkingChanged = after.thinking !== before.thinking;
    const releasedChanged =
      after.text !== before.text ||
      enteredThinkingChanged ||
      after.thinkingSettled !== before.thinkingSettled ||
      after.tailKind !== before.tailKind ||
      after.lastThinkingBlockIndex !== before.lastThinkingBlockIndex;
    return {
      ...after,
      thinkingStartAt: this.upstreamThinkingStartAt,
      thinkingSettledAt: this.upstreamThinkingSettledAt,
      enteredThinkingChanged,
      releasedChanged,
      tailDrainCompleted,
    };
  }
}
