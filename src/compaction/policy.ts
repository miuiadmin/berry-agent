/**
 * compaction 策略面（05 §2.1——纯函数，无副作用无 I/O）。
 *
 * 持五件策略：阈值判定（真 token 主判、投影字符兜底）、区间规划（head 保首个
 * 完整 turn / tail 保末 tailKeep 条 / 最小条数保护；续接完整性律——多区间单块压缩：
 * 一次压缩覆盖上次遮蔽终点之后至触发时刻 tail 界的全部可压消息、外缘之内既有遮蔽与
 * 压缩块结构尾成孔、并集预算为入案量界）、摘要预算（产物字符制；素材预算 token
 * 估算制——批 D·④）、迭代链前次摘要提取、摘要提示词组装（五段结构）。
 */
import type { SessionEvent } from '../contracts/index.js';
import {
  type ContentBlock,
  type ProjectedCharCounts,
  type ProjectedMessage,
  isInterTurnEvent,
  splitCharCounts,
} from '../session/index.js';
import type { CompactionConfig, SegmentPlan, SegmentRange, ThresholdBasis } from './types.js';
import { DEFAULT_EFFECTIVE_MAX_TOKENS, MIN_COMPACTION_WINDOW_TOKENS } from './types.js';
import { stripCcrSection } from './ccr.js';

/** 摘要载体前缀（防注入标记：模型可辨框架文本与用户话语；提取前次摘要时剥除） */
export const SUMMARY_PREFIX = '[COMPACTION-SUMMARY]';

/**
 * 多区间案的区间上限 = **64 段**（05 §2.1 区间规划防嵌套段行尾 2026-12-06 规范先行
 * 批注〔批 E 续接完整性律：多区间单块压缩〕「区间上限 64 段」）：段数至多 =
 * 1 + 外缘内的孔数——块首成段不计孔、其结构尾计一孔，相邻孔间的空段被越过后两孔
 * 只增一段；上限只防病形日志（密集蒙布形〔每 3 轮一 retry〕在更小的上限下即每触发
 * 触顶、压后估算高于地板，「每轮一 retry」下载体稳态随上限增长——真实体量下载体栈
 * 本身可把上下文推近窗口）。超出如实收场：未入案部分属「上次遮蔽终点之后」、下一块
 * 照常入案。计数 = 宿主原案入案区间数（调整只减不增——本常量只在规划面消费）。
 */
export const MAX_SEGMENT_RANGES = 64;

/**
 * 并集预算系数（05 §2.1 区间规划防嵌套段行尾 2026-12-06 规范先行批注「并集预算」
 * 「摘要请求入窗」两条——规范常量）：一块的并集估算 token ≤ **U = 0.6 × 生效窗口**
 * （估算与判阈同尺——阈值路 / 手动路的入案量界，溢出路不设）；降级序各级的判据
 * 预算 = min(配置 `materialBudgetTokens`, 0.6 × 生效窗口)。
 *
 * 系数 0.6 的来历：请求侧上界——按最坏开销尺（非素材开销最坏 ≈ 21.8K token〔指令
 * 161 + 前次摘要上限 7.2K + 产物两倍拒收线 14.4K〕、估误差 ×1.35、约束窗 = 最小主流窗
 * 128K），0.6 × 1.35 × 128K + 21.8K ≈ 125.5K 恰入窗（占窗 98%），0.65 / 0.7 超窗
 * （128K：105% / 112%；200K：0.7 → 105%）——0.6 是最坏尺下最大的可行系数；入案侧
 * 下界——一块回线下（窗 − U + 载体 < 0.5 × 窗）在 128K 窗需 U > 55.6%。
 */
export const UNION_BUDGET_RATIO = 0.6;

/* ---------------- 阈值判定（05 §2.1「阈值」段单源） ---------------- */

/**
 * 估算 token 换算（批 C·④——05 §3.1「projectedJsonChars 可加性」2026-12-05 批注：
 * 估算兜底 CJK 分道）：`ceil(汉字字符数 × 0.6 + 其余字符数 / 4)`。系数依据：glm-5.4
 * 实测每汉字 ≈ 0.58 token（上取整 0.6）；原单道 chars/4 对纯中文低估约 2.3 倍
 * （0.58 ÷ 0.25——判 below 的静默形）；ASCII 维持 4 字 / token。两尺皆码点制
 * （session/derive splitCharCounts——全角标点归「其余」道）。摘要素材预算折算同式
 * （批 D 素材预算 token 估算制随批消费）。系数基于单一模型族实测、仅兜底路生效
 * （真值可用时不猜），风险有界。
 */
export const HAN_CHARS_PER_TOKEN = 0.6;

/** 双道字符计数 → 估算 token（阈值兜底比较量；整数——basis.estTokens 落账形） */
export function estimateTokensOf(counts: ProjectedCharCounts): number {
  return Math.ceil(counts.han * HAN_CHARS_PER_TOKEN + counts.other / 4);
}

/** 图片整块估算 token（②1 批估算器扩尺项——05 §2.1「比较量」段：图片整块 1_000 token / 图） */
export const IMAGE_TOKEN_ESTIMATE = 1_000;

/** 六窗期望表锁用常量：输出预留按窗比例封顶（40%）与滚动预留下限封顶比例（25%）、摘要输出预留封顶（15%）、安全余量封顶（2%） */
export const OUTPUT_RESERVE_WINDOW_RATIO = 0.4;
export const RESERVE_MIN_WINDOW_RATIO = 0.25;
export const SUMMARY_OUTPUT_WINDOW_RATIO = 0.15;
export const SAFETY_MARGIN_WINDOW_RATIO = 0.02;

/** 投影消息内图片块计数（image / image-ref 内容块——附件图文与工具图片输出同计；估算器扩尺项） */
export function imageCountOf(messages: readonly ProjectedMessage[]): number {
  let count = 0;
  for (const message of messages) {
    const blocks = message.type === 'toolResult' ? message.output : message.content;
    if (!Array.isArray(blocks)) continue;
    for (const block of blocks as readonly unknown[]) {
      if (typeof block !== 'object' || block === null) continue;
      const type = (block as { type?: unknown }).type;
      if (type === 'image' || type === 'image-ref') count += 1;
    }
  }
  return count;
}

/**
 * 估算安全系数与扩尺两件的乘加单源（估算路全量与锚后边际共用）：
 * base = 分道估算 + 图片整块 × 1_000 + 锚后新增工具定义 token；乘 estimateSafetyFactor 后上取整。
 */
export function estimateScaled(
  counts: ProjectedCharCounts,
  imageCount: number,
  extraToolTokens: number,
  config: Pick<CompactionConfig, 'estimateSafetyFactor'>,
): number {
  const base = estimateTokensOf(counts) + imageCount * IMAGE_TOKEN_ESTIMATE + Math.max(0, Math.floor(extraToolTokens));
  return Math.ceil(base * config.estimateSafetyFactor);
}

/**
 * 触发双条件公式组（05 §2.1「触发双条件」段单源——各分项一律整数 floor 截断）。
 * W = effectiveWindow；生效 maxTokens = 渠道声明解析值（按模型覆盖 > 渠道级 > 占位 8_192）。
 */
export function computeTriggerPoint(input: {
  readonly effectiveWindow: number;
  readonly config: CompactionConfig;
  readonly effectiveMaxTokens?: number;
}): {
  readonly ratioLimit: number;
  readonly capacityLimit: number;
  readonly triggerAt: number;
  readonly outputReserve: number;
  readonly summaryOutputTokens: number;
  readonly safetyMarginTokens: number;
  readonly reserveTokens: number;
} {
  const W = Math.max(0, Math.floor(input.effectiveWindow));
  const cfg = input.config;
  const maxTokens =
    input.effectiveMaxTokens !== undefined && Number.isFinite(input.effectiveMaxTokens) && input.effectiveMaxTokens > 0
      ? Math.floor(input.effectiveMaxTokens)
      : DEFAULT_EFFECTIVE_MAX_TOKENS;
  const ratioLimit = Math.floor(W * cfg.thresholdRatio);
  const outputReserve = Math.min(maxTokens, Math.floor(W * OUTPUT_RESERVE_WINDOW_RATIO));
  const summaryOutputTokens = Math.min(
    Math.floor(cfg.summaryOutputTokens),
    Math.floor(W * SUMMARY_OUTPUT_WINDOW_RATIO),
  );
  const safetyMarginTokens = Math.min(Math.floor(cfg.safetyMarginTokens), Math.floor(W * SAFETY_MARGIN_WINDOW_RATIO));
  const reserveMinEffective = Math.min(Math.floor(cfg.reserveMinTokens), Math.floor(W * RESERVE_MIN_WINDOW_RATIO));
  const reserveTokens = Math.max(Math.floor(W * cfg.reserveRatio), reserveMinEffective);
  const capacityLimit = W - reserveTokens - outputReserve - summaryOutputTokens - safetyMarginTokens;
  const triggerAt = Math.max(Math.floor(W * cfg.triggerFloorRatio), Math.min(ratioLimit, capacityLimit));
  return {
    ratioLimit,
    capacityLimit,
    triggerAt,
    outputReserve,
    summaryOutputTokens,
    safetyMarginTokens,
    reserveTokens,
  };
}

/**
 * 窗口护栏（05 §2.1 ②1 批）：四类预留合计 ≥ 窗（capacityLimit ≤ 0）或生效窗口 < 12_000
 * ——窗口小到无法安全压缩，阈值路显式跳过（调用方出一次 warn，不落 start / skip 词）。
 */
export function windowGuardBlocked(point: { capacityLimit: number }, effectiveWindow: number): boolean {
  return point.capacityLimit <= 0 || effectiveWindow < MIN_COMPACTION_WINDOW_TOKENS;
}

/**
 * 锚后新增工具定义 token 估算（②1 批估算器扩尺项——05 §2.1「比较量」段）：
 * 比较锚点之前最近一条 request/header 的 toolSchemas 与锚点之后末条 request/header 的
 * toolSchemas——按稳定指纹（优先 name、无 name 按序列化文本）识别锚后新增的工具定义与
 * 同名工具 schema 扩容净增量：新工具按整条序列化分道估算，同名旧工具扩容按 token 净增量
 * `max(0, afterTokens - beforeTokens)` 计入。锚点缺席或锚后无新 request/header 或零新增 = 0。纯函数。
 */
export function addedToolSchemaTokensOf(events: readonly SessionEvent[], anchorSeq: number | undefined): number {
  if (anchorSeq === undefined) return 0;
  let beforeSchemas: readonly unknown[] | undefined;
  let afterSchemas: readonly unknown[] | undefined;
  for (const event of events) {
    if (event.type !== 'request/header') continue;
    const data = event.data as { toolSchemas?: unknown } | null;
    if (data === null || typeof data !== 'object' || !Array.isArray(data.toolSchemas)) continue;
    if (event.seq <= anchorSeq) beforeSchemas = data.toolSchemas;
    else afterSchemas = data.toolSchemas;
  }
  if (afterSchemas === undefined || afterSchemas.length === 0) return 0;
  const keyOf = (schema: unknown): string => {
    if (typeof schema === 'object' && schema !== null && typeof (schema as { name?: unknown }).name === 'string') {
      return `name:${(schema as { name: string }).name}`;
    }
    return `json:${JSON.stringify(schema)}`;
  };
  const beforeTokensByKey = new Map<string, number>();
  for (const schema of beforeSchemas ?? []) {
    const key = keyOf(schema);
    const tokens = estimateTokensOf(splitCharCounts(JSON.stringify(schema)));
    beforeTokensByKey.set(key, Math.max(beforeTokensByKey.get(key) ?? 0, tokens));
  }
  let addedTokens = 0;
  const newSchemas: unknown[] = [];
  for (const schema of afterSchemas) {
    const key = keyOf(schema);
    const prev = beforeTokensByKey.get(key);
    if (prev === undefined) {
      newSchemas.push(schema);
    } else {
      const next = estimateTokensOf(splitCharCounts(JSON.stringify(schema)));
      if (next > prev) addedTokens += next - prev;
    }
  }
  if (newSchemas.length > 0) {
    addedTokens += estimateTokensOf(splitCharCounts(JSON.stringify(newSchemas)));
  }
  return addedTokens;
}

/**
 * 降级路「最旧一个完整可遮 turn」区间提取（05 §2.1 ②1 批「连续 8 次失败 → 降级路」）：
 * 按序遍历规划案各区间 `plan.ranges`，跳过仅含 `source:'compaction'` 摘要载体的纯载体段
 * （块首段 `[compaction/start, carrier]` / 单点段——降级不得仅销毁前次摘要载体而不释放
 * 任何真实对话 turn）。在首个含真实非载体消息的段中，取首个满足「含 ≥ 1 条非载体投影
 * 消息、不含摘要载体且不切 tool 配对」的 `turn/end`，终点经 `guardEndAgainstBlockHead`
 * 以 `bound = event.seq` 守卫（只进到紧随块首前一位的零投影尾，绝不越过块首把前次摘要
 * 载体吞入空降级占位而销毁前史摘要）。若全部区间均无合法真实 turn（纯载体段或空段）
 * 返回 null（调用方判降级不可执行并停机告警）。纯函数。
 */
export function oldestTurnRangeOf(
  plan: Pick<SegmentPlan, 'ranges'>,
  events: readonly SessionEvent[],
  messages: readonly ProjectedMessage[],
): SegmentRange | null {
  const realCountIn = (start: number, end: number): number => {
    let count = 0;
    for (const message of messages) {
      if (message.seq > end) break;
      if (message.seq >= start && !isSummaryCarrier(message)) count += 1;
    }
    return count;
  };
  const hasCarrierIn = (start: number, end: number): boolean => {
    for (const message of messages) {
      if (message.seq > end) break;
      if (message.seq >= start && isSummaryCarrier(message)) return true;
    }
    return false;
  };

  for (const range of plan.ranges) {
    if (realCountIn(range.start, range.end) < 1) continue; // 跳过纯载体块首段 / 单点段
    for (const event of events) {
      if (event.seq < range.start || event.type !== 'turn/end') continue;
      if (event.seq > range.end) break;
      if (realCountIn(range.start, event.seq) < 1) continue;
      if (endCutsToolPairing(event.seq, events)) continue;
      // bound = event.seq：遇紧随块首时最多推进到块首前一位（零投影尾），绝不吞入前次摘要载体
      const guarded = Math.min(guardEndAgainstBlockHead(events, event.seq, event.seq), range.end);
      if (guarded >= range.start && realCountIn(range.start, guarded) >= 1 && !hasCarrierIn(range.start, guarded)) {
        return { start: range.start, end: guarded };
      }
    }
    // 该段内无符合条件的 turn/end：仅当整段不含摘要载体且含真实消息时取整段（单 turn / 合成形）
    if (!hasCarrierIn(range.start, range.end)) {
      return { start: range.start, end: range.end };
    }
  }
  return null;
}

/**
 * 阈值判定（05 §2.1「触发双条件」段——②1 批判据换文）：判据式 `estTokens >= triggerAt`。
 * usage 路 estTokens = anchorTokens + trailingTokens（锚后边际）；estimate 路 = 全投影估算
 * （分道 + 图片整块 + 锚后新增工具定义）× estimateSafetyFactor。返回 fire + basis 十二件
 * （阈值路落 compaction/start 的判据快照）。入队判定与锁内复评同式同源。
 */
export function evaluateThreshold(input: {
  /** 主 loop 真 token 笔——在窗四桶全和（null = 无真值——兜底路） */
  usageTokens: number | null;
  /** 模型上下文窗口真值（缺省 fallbackWindowTokens） */
  contextWindow?: number;
  /** 投影字符双道计数（log.projectedCharCounts()——兜底路换算源；批 C·④ 分道） */
  projectedChars: ProjectedCharCounts;
  /** 锚后边际估算 token（usage 路：采用笔之后全部投影消息分道估算〔含图片整块与锚后新增工具定义〕已乘安全系数；由调用方按采用笔 seq 切分投影后供入） */
  trailingTokens?: number;
  /** estimate 路扩尺件：投影内图片块数（usage 路不取——图片计入锚后边际） */
  imageCount?: number;
  /** 锚后新增工具定义 token（估算器扩尺项——两路均可供；已随 trailingTokens 计入者不重复供） */
  extraToolTokens?: number;
  /** 生效 maxTokens（渠道声明解析值；缺席回落占位 8_192） */
  effectiveMaxTokens?: number;
  config: CompactionConfig;
}): (ThresholdBasis & { fire: boolean }) | null {
  // 无真值且投影为零（空会话）——无从判阈，null = 不触发也无判据可记
  if (
    input.usageTokens === null &&
    input.projectedChars.han === 0 &&
    input.projectedChars.other === 0 &&
    (input.imageCount ?? 0) === 0 &&
    (input.extraToolTokens ?? 0) <= 0
  ) {
    return null;
  }
  const effectiveWindow = input.contextWindow ?? input.config.fallbackWindowTokens;
  if (effectiveWindow <= 0) return null; // 防御：非正窗口无从比较
  const point = computeTriggerPoint({
    effectiveWindow,
    config: input.config,
    ...(input.effectiveMaxTokens !== undefined ? { effectiveMaxTokens: input.effectiveMaxTokens } : {}),
  });
  // 真值可用时不猜——估算仅兜底（汉字 × 0.6 + 其余 / 4——批 C·④ 分道换算 + ②1 扩尺两件）
  const shared = {
    estTokens: 0,
    effectiveWindow,
    ratioLimit: point.ratioLimit,
    capacityLimit: point.capacityLimit,
    triggerAt: point.triggerAt,
    outputReserve: point.outputReserve,
    summaryOutputTokens: point.summaryOutputTokens,
  };
  if (input.usageTokens !== null) {
    // usage 路：锚 + 锚后边际（锚 = 末条 assistant 四桶全和；锚后 = 其后全部投影估算 × 安全系数）
    const trailingTokens = Math.max(0, Math.ceil(input.trailingTokens ?? 0));
    const estTokens = input.usageTokens + trailingTokens;
    return {
      basis: 'usage',
      ...shared,
      estTokens,
      anchorTokens: input.usageTokens,
      trailingTokens,
      fire: estTokens >= point.triggerAt,
    };
  }
  // estimate 路：整个投影分道估算 × estimateSafetyFactor（扩尺两件并入后乘系数）
  const estTokens = estimateScaled(
    input.projectedChars,
    input.imageCount ?? 0,
    input.extraToolTokens ?? 0,
    input.config,
  );
  return {
    basis: 'estimate',
    ...shared,
    estTokens,
    fire: estTokens >= point.triggerAt,
  };
}

/* ---------------- 终点合法性（配对完整律——05 §2.1 tail 界批注【批 B·①】） ---------------- */

/**
 * 规划区间终点是否切断 tool 配对（事件级不变式）：终点不得落在任一
 * 「assistant 消息 seq（含）→ 该组末条 tool/result seq（不含）」区间内。
 *
 * 禁区自 assistant 消息位起、而非自 tool/call 位起——正门通用形配对判据有一处
 * 既有盲区：终点恰落 assistant 消息 seq 时放行（call 不在区间内）、投影却留
 * 下孤儿 toolResult；本不变式在规划面把它一并挡住。无 result 的 call（流中断
 * 尸体）不设禁区（正门同判——call 在区间内而 result 缺席不拒）。
 * 单次线性扫描：result 恒晚于其 call，扫到 result 即判、不必建表。
 */
export function endCutsToolPairing(end: number, events: readonly SessionEvent[]): boolean {
  let assistantSeq = -1;
  // 在途 call：toolCallId → 其所属 assistant 消息 seq（-1 = 无归属 assistant，不设禁区）
  const pending = new Map<string, number>();
  for (const event of events) {
    if (event.type === 'assistant/message') {
      assistantSeq = event.seq;
      continue;
    }
    if (event.type !== 'tool/call' && event.type !== 'tool/result') continue;
    const data = event.data as { toolCallId?: unknown } | null;
    const id =
      data !== null && typeof data === 'object' && typeof data.toolCallId === 'string' ? data.toolCallId : undefined;
    if (id === undefined) continue;
    if (event.type === 'tool/call') {
      pending.set(id, assistantSeq);
      continue;
    }
    const zoneStart = pending.get(id);
    pending.delete(id);
    if (zoneStart !== undefined && zoneStart >= 0 && end >= zoneStart && end < event.seq) return true;
  }
  return false;
}

/**
 * 终点规范化（回退迭代至不动点）：终点合法原位返回；落禁区则沿候选格——非工具
 * 结果投影消息的 seq − 1——向下取首个过事件级判定的位；候选格取尽仍无合法位
 * 返回 null（= 诚实无合法段）。
 *
 * 合法性唯一取事件级禁区；候选格只服务「规范化移动」——未被移动的合法位不要求
 * 取该形（连续压缩时终点恰为前次摘要载体 seq 是合法的常态形：载体天然并入区间）。
 */
export function normalizeSegmentEnd(
  end: number,
  events: readonly SessionEvent[],
  messages: readonly ProjectedMessage[],
): number | null {
  if (!endCutsToolPairing(end, events)) return end;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    if (message.type === 'toolResult') continue; // 其前切点必切配对——不入候选格
    const candidate = message.seq - 1;
    if (candidate >= end) continue; // 只向下退
    if (candidate < 0) break;
    if (!endCutsToolPairing(candidate, events)) return candidate;
  }
  return null;
}

/* ---------------- 区间规划（05 §2.1「区间规划三则」+ 边缘纪律；续接完整性律——多区间单块压缩） ---------------- */

/** 摘要载体判定（投影消息形——`source:'compaction'` 的 user 消息） */
function isSummaryCarrier(message: ProjectedMessage): boolean {
  return message.type === 'user' && message.source === 'compaction';
}

/** 摘要载体判定（事件形） */
function isSummaryCarrierEvent(event: Pick<SessionEvent, 'type' | 'data'>): boolean {
  if (event.type !== 'user/message') return false;
  const data = event.data as { source?: unknown } | null;
  return typeof data === 'object' && data !== null && data.source === 'compaction';
}

/**
 * 事件位是否压缩块首（compaction/start，紧随其后是该块摘要载体——写入序恒两事件）。
 * 「下一个块首」只认紧随载体的 start：块无载体的闭段对（vetoed / failed）不是块首——
 * 其事件可作区间内零投影事件被覆盖（恢复协议的压缩对计数遍历全部事件、不预滤遮蔽，
 * 无害）。
 */
export function isBlockHeadEvent(events: readonly SessionEvent[], seq: number): boolean {
  const head = events[seq];
  const next = events[seq + 1];
  return head !== undefined && head.type === 'compaction/start' && next !== undefined && isSummaryCarrierEvent(next);
}

/**
 * 自 end + 1 起零投影尾直通的下一个块首（compaction/start 位）：途中只有**不携 surfaceOp 的**
 * 非 turn 体事件才前进；先遇 turn 体事件 / 携 surfaceOp 的事件（上一块的 surface、retry 载体
 * ——区间不得跨过遮蔽者）= 不设（返回 −1）。块首之前只夹非 turn 体事件 = 不存在进行中的
 * turn——终点可以越过规划面 `boundary`（最近 turn/end）进到块首之前（终点侧块首守卫
 * 分支 (b) 的前提）。终点侧块首守卫与并集预算两条照入路共用本判据面。
 */
export function nextBlockHeadThroughNonTurnTail(events: readonly SessionEvent[], end: number): number {
  for (let seq = end + 1; seq < events.length; seq++) {
    const event = events[seq]!;
    if (!isInterTurnEvent(event) || event.surfaceOp !== undefined) return -1;
    if (isBlockHeadEvent(events, seq)) return seq;
  }
  return -1;
}

/**
 * 终点侧块首守卫（05 §2.1 区间规划防嵌套段行尾 2026-12-06 规范先行批注「终点侧块首守卫」
 * ——规划面〔tail 界 T 与每个区间终点〕与调整途同施的统一规则，单源）。
 *
 * 缘由：载体永久搁浅的两形——区间终点落在块首上（撕裂块首：start 被遮、载体留孔），或
 * 终点落在块首之前的零投影尾上〔计量笔…、块首、载体〕而不后移形下 tail 界恰被最近 turn
 * 边界压到这里——下一块续接起点推进越过计量笔落到块首，块首无前件不可落位、连同载体
 * 一并被越过。两分支（bound = 允许的终点上界：规划面 tail 界 / 调整途宿主原案终点）：
 *  - (a) 终点落 compaction/start 上：载体在界内 → 终点收到载体（块首并入本段末元）；
 *    否则退到块首前一位；
 *  - (b) 终点之后直至下一个块首只有不携 surfaceOp 的非 turn 体事件、且终点在块首前一位
 *    之前：载体在界内 → 终点收到载体（零投影尾与块首并进本段）；否则终点进到块首前一位
 *    （可越过最近 turn 边界——块首之前只有非 turn 体事件时无进行中的 turn；下一块经
 *    第三形成块首段：前一块已落账的遮蔽终点恰在块首前一位）。
 * 「下一个块首」不问其载体是否已并入——全载体窗形顺扫所遇第一个块首是已并入的链首、
 * T = 其载体位 < 外缘起点即 nothing，与「tail 窗全载体即 nothing」同果。
 * 纯函数：返回守卫后的终点（调用方再判 ≥ 起点、并钳在界内）。
 */
export function guardEndAgainstBlockHead(events: readonly SessionEvent[], end: number, bound: number): number {
  if (isBlockHeadEvent(events, end)) return end + 1 <= bound ? end + 1 : end - 1; // (a)
  const head = nextBlockHeadThroughNonTurnTail(events, end);
  if (head < 0 || end >= head - 1) return end; // 不设 / 终点已在块首前一位
  return head + 1 <= bound ? head + 1 : head - 1; // (b)
}

/**
 * 规划上下文（一次 planSegment 调用内复用的只读索引——纯函数面：索引自入参派生、入参
 * 不被改写）。遮蔽位图与区间终点集把逐位判据 / 起点对齐第三形做成 O(1) 查表。
 */
interface PlanContext {
  readonly events: readonly SessionEvent[];
  readonly messages: readonly ProjectedMessage[];
  /** 既有遮蔽位图（任一携 surfaceOp 事件的区间并集——压缩块与 retry 蒙布同视） */
  readonly occluded: Uint8Array;
  /** 既有遮蔽区间终点集（起点对齐律第三形判据的查表） */
  readonly occlusionEnds: Set<number>;
  /** 携 surfaceOp 的事件（seq 升序——禁界扫描面） */
  readonly occluders: readonly SessionEvent[];
}

/** 规划上下文构造 */
function planContextOf(events: readonly SessionEvent[], messages: readonly ProjectedMessage[]): PlanContext {
  const occluded = new Uint8Array(events.length);
  const occlusionEnds = new Set<number>();
  const occluders: SessionEvent[] = [];
  for (const event of events) {
    const op = event.surfaceOp;
    if (op === undefined) continue;
    occluders.push(event);
    occlusionEnds.add(op.end);
    const to = Math.min(op.end, events.length - 1);
    for (let seq = Math.max(0, op.start); seq <= to; seq++) occluded[seq] = 1;
  }
  return { events, messages, occluded, occlusionEnds, occluders };
}

/** 区间内投影消息条数（messages 按 seq 升序——线性过滤，越过终点即止） */
function countMessagesInRange(messages: readonly ProjectedMessage[], start: number, end: number): number {
  let count = 0;
  for (const message of messages) {
    if (message.seq > end) break;
    if (message.seq >= start) count += 1;
  }
  return count;
}

/**
 * 「压缩块首」经起点对齐律第六形落位（规划面单源——与正门 session.ts
 * `landsOnCompactionBlockHead` 同判据）：cursor 位事件 = `compaction/start`、紧随其后是
 * `source:'compaction'` 摘要载体（写入序恒两事件），且自前最近 turn/end 到 cursor − 1
 * 只有非 turn 体事件、**其中含携 surfaceOp 的事件**（携信封的 `llm/retry`——溢出自救块
 * 恒是；或上一压缩块的 `compaction/surface`——背靠背块；或插件经通用形写的遮蔽）。
 * 成立返回载体 seq（块首区间 = [cursor, 载体]——前次载体并入、迭代链承接），否则 undefined。
 * 前件标记取「事件自身携 surfaceOp」而非 compaction/end：后者会把无 surface 的孤儿闭段对
 * （vetoed / failed）的 end 也算前件。
 */
function compactionBlockHeadAt(ctx: PlanContext, cursor: number): number | undefined {
  const { events } = ctx;
  const head = events[cursor];
  if (head === undefined || head.type !== 'compaction/start') return undefined;
  const carrier = events[cursor + 1];
  if (carrier === undefined || !isSummaryCarrierEvent(carrier)) return undefined;
  let sawOccluder = false;
  for (let i = cursor - 1; i >= 0; i--) {
    const event = events[i]!;
    if (event.type === 'turn/end') return sawOccluder ? carrier.seq : undefined;
    if (!isInterTurnEvent(event)) return undefined;
    if (event.surfaceOp !== undefined) sawOccluder = true;
  }
  return undefined; // 其前无 turn/end = 不设本形
}

/**
 * 「压缩块首」经起点对齐律第一 / 二 / 三 / 四形落位时的载体 seq：start = 0 / 紧随 turn/end /
 * 紧接既有遮蔽终点（所接为**已落账**的上一块——同块前序区间在干跑时未施加、不设第三形）/
 * 紧随上一压缩块闭段事件。第五形以 turn 单元首位为位、第六形见上——块首位不取这两形。
 * 块首成段条件 = 该块首起点在真实日志上可过起点对齐律**任一形**（不只第六形前件）：
 * 不后移形下 tail 界被最近 turn 边界压到块首之前，下一块续接起点可恰落在无前件的块首上
 * ——起点推进若照常把它当非 turn 体尾越过，载体落在孔内永久搁浅。
 */
function looseBlockHeadCarrierAt(ctx: PlanContext, cursor: number): number | undefined {
  const { events, occlusionEnds } = ctx;
  const head = events[cursor];
  const carrier = events[cursor + 1];
  if (head === undefined || head.type !== 'compaction/start' || carrier === undefined) return undefined;
  if (!isSummaryCarrierEvent(carrier)) return undefined;
  if (cursor === 0) return carrier.seq; // 第一形（start = 0）
  const prev = events[cursor - 1]!;
  if (prev.type === 'turn/end') return carrier.seq; // 第二形
  if (
    prev.type === 'compaction/end' && // 第四形
    events[cursor - 2]?.type === 'compaction/surface' &&
    events[cursor - 2]?.surfaceOp !== undefined
  ) {
    return carrier.seq;
  }
  if (occlusionEnds.has(cursor - 1)) return carrier.seq; // 第三形
  return undefined;
}

/** 块首落位（任一形）：返回该块载体 seq；不属块首形 / 不可落位 = undefined */
function blockHeadLandableAt(ctx: PlanContext, cursor: number): number | undefined {
  const sixth = compactionBlockHeadAt(ctx, cursor);
  if (sixth !== undefined) return sixth;
  return looseBlockHeadCarrierAt(ctx, cursor);
}

/**
 * 起点原位的对齐判据（正门起点对齐律前四形的规划面镜像——三处停驻律「停驻原位」的前提）：
 * start = 0 / 紧随 turn/end / 紧接既有遮蔽终点（任一 surfaceOp 的区间终点 + 1）/ 紧随
 * 上一压缩块闭段事件。第五 / 六形以 turn 单元首位 / 块首为位——推进前的原位不取这两形
 * （原位若可落位为块首，推进循环恒在其上停步、不走停驻分支）。
 */
function startAlignedAt(ctx: PlanContext, start: number): boolean {
  if (start === 0) return true; // 第一形
  const prev = ctx.events[start - 1];
  if (prev === undefined) return false;
  if (prev.type === 'turn/end') return true; // 第二形
  if (ctx.occlusionEnds.has(start - 1)) return true; // 第三形
  return (
    prev.type === 'compaction/end' && // 第四形
    ctx.events[start - 2]?.type === 'compaction/surface' &&
    ctx.events[start - 2]?.surfaceOp !== undefined
  );
}

/**
 * 停驻律逐位判据（三处停驻共用的**同一助手**——单点段 / 载体停驻 / 块首停驻不得各写一套）：
 *  - 原位自身不携 surfaceOp、不在既有遮蔽区间内；
 *  - 原位到目标载体前一位只有不携 surfaceOp、不在既有遮蔽区间内的非 turn 体事件；
 *  - 目标载体自身在投影（可见——未被任何既有遮蔽区间覆盖）且不携 surfaceOp。
 * 缘由：原位自身是遮蔽者（retry 载体 / 前块 `compaction/surface` 位 / 携信封的载体事件）
 * 或落在既有遮蔽区间内时，停驻段含被遮位或遮蔽者——干跑恒拒「seq N 已被遮蔽 / 自身携带
 * surfaceOp」、三路每触 failed；拒绝停驻是唯一合法结局（可见载体自身不可能被遮）。
 */
function parkingLaneClean(ctx: PlanContext, from: number, carrierSeq: number): boolean {
  const { events, occluded, messages } = ctx;
  for (let seq = from; seq < carrierSeq; seq++) {
    const event = events[seq]!;
    if (event.surfaceOp !== undefined || !isInterTurnEvent(event) || occluded[seq] === 1) return false;
  }
  const carrier = events[carrierSeq];
  if (carrier === undefined || carrier.surfaceOp !== undefined) return false;
  if (occluded[carrierSeq] === 1) return false;
  return messages.some((message) => message.seq === carrierSeq);
}

/** 候选段（nextRangeFrom 产物——入案前的形：区间 + 区间内投影消息条数 + 禁界后首位） */
interface RangeCandidate {
  readonly start: number;
  readonly end: number;
  /** 区间内投影消息条数（0 = 空段——不入案、不终止后续规划） */
  readonly occludedMessages: number;
  /**
   * 封顶本候选段的禁界之后首位（空段越过的落点：既有遮蔽区间的终点 + 1，或载体事件的
   * 后一位——其后非 turn 体尾由下一次起点推进越过）；封顶 = tail 界 T（无禁界）
   * = undefined——空段且无禁界 = 其后无段。
   */
  readonly afterBoundary: number | undefined;
}

/**
 * 自 `from` 起取下一段候选（多区间规划的步进单源：起点推进 / 让位 / 并集避让诸律原样，
 * 终点界钉 tailBound〔触发时刻 T〕）：
 *  - **单点段**（续接起点处的撕裂余载体）：`from` 位自身是可见摘要载体（其块首已被前块
 *    遮蔽盖住，或为无 start 的裸载体）且原位过起点对齐律并过逐位判据 → 取〔载体 .. 载体〕，
 *    其后照常续接；载体 > T 不入案、下一触发再并；
 *  - **起点推进**（不动点循环）原样：越过起点位的遮蔽载体链、紧随其后的非 turn 体事件尾
 *    与一切含起点的遮蔽区间。推进只在「可落位的压缩块首」位停步（该位自成一段——块首段）；
 *    推进途中另有**停驻**（停驻推进前的原位取段、终点经禁界收口并入载体）：零投影尾里的可见
 *    摘要载体——① 裸载体（无 start——有块首的由块首段承接）与 ② **不可落位的压缩块首的载体**
 *    （前件缺席——结算拍块 / 孤儿块首；既有日志形；推进在块首位不停步、下一拍到其载体位）
 *    同一分支：载体在界内（≤ T）、原位过对齐律〔典型 = 第三形〕+ 逐位判据（块首的
 *    compaction/start 在〔原位 .. 载体前一位〕内同查；载体自身在投影且不携 surfaceOp）——不越过。
 *    可落位的块首照旧落位取块首段；块首载体 > T 时照旧推进（不入案、下一触发再并）；
 *  - **块首段**：区间恒 = [compaction/start, 载体]——只遮两事件，块的结构尾仍成孔；恢复协议
 *    的压缩对计数不预滤遮蔽。块首段可连环自身不可落位的后继块首（相邻孤儿块首链——第二枚
 *    前件是载体与合成闭段、各形皆不设）：只在第一 / 二 / 三 / 四形落位的块首上连环（正门
 *    第六形要求区间终点 = 该块首自身载体），终点收到其后载体；
 *  - **让位**（被插入块劈开的配对）：起点到首个禁界之间无合法终点、且该禁界是落在某配对
 *    禁区之内的遮蔽载体 → 该 turn 单元余部永不遮蔽，落点 = 被劈 turn 的 turn/end 之后首个
 *    不携 surfaceOp、且不在既有遮蔽区间内的事件位（只越遮蔽）；仍无 = null（后续规划终止）；
 *  - **其余落位**：终点收在起点之后最近的禁界（遮蔽区间起点 / 携 surfaceOp 的载体事件）
 *    之前或 T——取小，同过终点规范化，再过终点侧块首守卫（界 = T；守卫只向块首侧移动
 *    终点、途中只有不携 surfaceOp 的非 turn 体事件，不会越过禁界）并钳在 T 内——「各区间
 *    终点 ≤ T」不变式优先，界外块首留待下一块经停驻律②并入。
 * 返回 null 的三形：推进越界 / 起点 > T（落入保留 tail 的段）/ 让位后仍无合法终点。
 */
function nextRangeFrom(ctx: PlanContext, from: number, tailBound: number): RangeCandidate | null {
  const { events, messages } = ctx;
  // 单点段：续接起点位自身是可见摘要载体（撕裂余载体——批 E 前规划器的 tailAnchor 恰落前次
  // 载体时，下一块区间终点落在前块 compaction/start 上、前块载体留在投影；随批 E 自愈）
  if (
    from < events.length &&
    from <= tailBound &&
    isSummaryCarrierEvent(events[from]!) &&
    startAlignedAt(ctx, from) &&
    parkingLaneClean(ctx, from, from)
  ) {
    return { start: from, end: from, occludedMessages: 1, afterBoundary: from + 1 };
  }
  let cursor = from;
  let parked = false;
  let moved = true;
  while (moved && !parked) {
    moved = false;
    while (
      cursor < events.length &&
      blockHeadLandableAt(ctx, cursor) === undefined &&
      (events[cursor]!.surfaceOp !== undefined || isInterTurnEvent(events[cursor]!))
    ) {
      if (cursor > from && cursor <= tailBound && isSummaryCarrierEvent(events[cursor]!)) {
        // 载体停驻：原位之后的零投影尾里的可见摘要载体——无 start 的裸载体，或**不可落位的压缩
        // 块首的载体**（前件缺席——结算拍块 / 孤儿块首：推进在块首位不停步，下一拍到其载体位，
        // 同一分支停驻；逐位判据覆盖〔原位 .. 载体前一位〕——块首的 compaction/start 亦在其中，
        // 载体自身在投影且不携 surfaceOp 同查——两形逐位等价，不另设分支）
        if (startAlignedAt(ctx, from) && parkingLaneClean(ctx, from, cursor)) parked = true;
      }
      if (parked) break;
      cursor += 1;
      moved = true;
    }
    if (parked) break;
    // 含起点的遮蔽区间（正门防嵌套 / 不二次遮蔽拒相交区间）——越到区间终点之后
    for (const event of ctx.occluders) {
      const op = event.surfaceOp!;
      if (cursor >= op.start && cursor <= op.end) {
        cursor = op.end + 1;
        moved = true;
      }
    }
  }
  if (!parked && (cursor >= events.length || cursor > tailBound)) return null; // 推进越界 / 落入保留 tail
  let start = parked ? from : cursor; // 停驻：起点取推进前的原位
  // 块首段（任一形落位）：区间恒 = [compaction/start, 载体]——只遮两事件，块的结构尾
  // （surface / end）仍成孔；恢复协议的压缩对计数不预滤遮蔽（start / end 成对计数不破）
  const blockCarrier = parked ? undefined : blockHeadLandableAt(ctx, start);
  if (blockCarrier !== undefined) {
    if (blockCarrier > tailBound) return null; // 块首载体落入保留 tail——不入案
    let end = blockCarrier;
    // 块首段连环（相邻孤儿块首链）：块首载体之后只夹零投影、不携 surfaceOp 的非 turn 体事件
    // （合成 end{aborted} / 计量笔）即遇另一块首且载体在界内、其自身不可落位 → 段终点连环收到
    // 其后载体。只在第一 / 二 / 三 / 四形落位的块首上连环（正门第六形要求区间终点 = 该块首
    // 自身载体）；可落位的后继自成下一段、不连环
    if (looseBlockHeadCarrierAt(ctx, start) !== undefined) {
      for (;;) {
        let probe = end + 1;
        while (
          probe < events.length &&
          !isBlockHeadEvent(events, probe) &&
          isInterTurnEvent(events[probe]!) &&
          events[probe]!.surfaceOp === undefined
        ) {
          probe += 1;
        }
        if (!isBlockHeadEvent(events, probe)) break;
        if (events[probe + 1]!.seq > tailBound) break;
        if (blockHeadLandableAt(ctx, probe) !== undefined) break;
        end = events[probe + 1]!.seq;
      }
    }
    return {
      start,
      end,
      occludedMessages: countMessagesInRange(messages, start, end),
      afterBoundary: end + 1,
    };
  }
  // 防嵌套律的规划面推论（并集避让）：区间须整段避开一切既有遮蔽——不仅载体 seq 本身，
  // 还有遮蔽区间本体（起点收了终点不收，会在 retry 蒙布中段产生相交区间——正门「不二次
  // 遮蔽」校验拒写）。终点收在起点之后最近的「遮蔽区间起点 / 载体 seq」之前；前次摘要
  // 载体恰在起点之前的天然并入区间（迭代链承接面）。
  // 「被插入块劈开的配对」的规划面让位（05 §2.1 边缘纪律段 2026-12-05 批注——码面冷读乙路
  // 收尾 C1；在飞期落账形——落账静默期律落码后宿主装配下不再新产，本条是既有日志的自愈与
  // 无忙判定形的兜底）：压缩块落账落在某组 tool/call 与 tool/result 之间时，该配对的
  // assistant(toolUse) 位成为起点——终点既出不了事件级禁区、又越不过插入块（禁界 = 其
  // surface 位）→ 修前恒无合法段、三路永不可压。让位：起点到首个禁界之间无合法终点、且
  // 该禁界是落在配对禁区之内的遮蔽载体 → 该 turn 单元余部永不遮蔽，落点改到被劈 turn 的
  // turn/end 之后首个不携 surfaceOp、且不在既有遮蔽区间内的事件位（只越遮蔽——见
  // headAfterSplitTurn），以新起点重算禁界与终点；仍无合法段 = 诚实无合法段
  for (;;) {
    let forbidAbove = Infinity;
    let afterBoundary: number | undefined; // 封顶禁界之后首位（空段越过用）
    let firstCarrier: number | undefined; // 起点之后首个携 surfaceOp 的事件位
    for (const event of ctx.occluders) {
      const op = event.surfaceOp!;
      if (op.start > start && op.start < forbidAbove) {
        forbidAbove = op.start;
        afterBoundary = op.end + 1;
      }
      if (event.seq > start) {
        if (event.seq < forbidAbove) {
          forbidAbove = event.seq;
          afterBoundary = event.seq + 1;
        }
        if (firstCarrier === undefined) firstCarrier = event.seq;
      }
    }
    // 收口后同过终点规范化——收口位可能落在配对禁区（前次压缩的载体事件落在某组 call 与
    // result 之间时须连退两步）：合法性唯一取事件级禁区，落禁区即沿候选格向下取首个合法位；
    // 候选格取尽 = 诚实无合法段。再过终点侧块首守卫（界 = T；不撕裂块首、不把终点留在
    // 零投影尾之前令下一块起点推进越过块首与载体）并钳在 T 内——「各区间终点 ≤ T」不变式
    // 优先，越出件皆零投影、界外块首留待下一块经停驻律并入
    let effectiveEnd = normalizeSegmentEnd(Math.min(tailBound, forbidAbove - 1), events, messages);
    if (effectiveEnd !== null) {
      effectiveEnd = Math.min(guardEndAgainstBlockHead(events, effectiveEnd, tailBound), tailBound);
    }
    if (effectiveEnd !== null && start <= effectiveEnd) {
      // 区间内投影消息条数（字符尺与 fold.chars 同源：逐消息 JSON 长度和——入案时
      // planFromRanges 自投影重算）。零条 = 空段：不入案、不终止后续规划（修前「区间内
      // 无投影消息即返 null」在连续两次失败重试形是永久死锁：孔后候选段零投影消息、
      // 其后的 bulk 三路永不可达）
      return {
        start,
        end: effectiveEnd,
        occludedMessages: countMessagesInRange(messages, start, effectiveEnd),
        afterBoundary,
      };
    }
    const yielded = firstCarrier === undefined ? undefined : headAfterSplitTurn(ctx, firstCarrier);
    if (yielded === undefined || yielded >= events.length || yielded > tailBound) return null;
    start = yielded;
  }
}

/**
 * 区间规划（续接完整性律——多区间单块压缩；05 §2.1 区间规划防嵌套段行尾 2026-12-06 规范
 * 先行批注）：一次压缩覆盖「上次压缩遮蔽终点之后、至触发时刻 tail 界为止」的全部可压
 * 消息，落为一个块（每区间一条遮蔽指令、同一 summarySeq、一次摘要调用）。三则细化原样
 * ——head 保首个完整 turn（任务锚）、tail 保末 tailKeep 条、最小条数保护（head+tail 之外
 * 中段 ≥ 1 条放不下即不压）。
 *
 * - **外缘定一次·tail 界钉 T**：S = 起点对齐后的续接起点（起点对齐律原样：上次遮蔽终点
 *   + 1、起点推进）；T = tail 界——tail 锚按**触发时刻的投影**取（末 tailKeep 条的首条消息
 *   seq，T = 其 seq − 1，与最近完整 turn 边界取小后再过终点规范化与 T 级终点侧块首守卫
 *   〔界 = 锚位候选〕）。T 是本次压缩的显式界：各区间终点 ≤ T；后续段规划的终点界与止步
 *   判据都取触发时刻的 T（起点 > T 即止 = 落入保留 tail 的段不入案），**不在施加前序区间
 *   的克隆 / 虚拟日志上重算 tail 界**（虚拟载体占一个 tail 槽——重算的 tail 界比 T 后移
 *   一条消息，本次压缩多吃保留 tail 的一条实消息；且后续段会以「紧接前段终点」成段——
 *   在克隆上合法、在未施加前序区间的真实日志上必被正门拒）。本实现取纯函数续规划形：
 *   无克隆无虚拟施加，T 天然只算一次。
 * - **tail 锚落摘要载体时锚后移一位**：触发时刻末 tailKeep 条的首位是 `source:'compaction'`
 *   载体、且末 tailKeep 条内只有这一枚载体 → 锚取其后首条实消息（该载体并入首段末元——
 *   修前永久搁浅）；其后无实消息 = 无合法段。**末 tailKeep 条内另有载体时不后移**（背靠背
 *   块 / 留待块链之后新消息不足的形——锚位载体与其后载体留待离开 tail 窗后并入：作首段
 *   末元或块首段；链首载体的并入由终点侧块首守卫保证）；不后移形下 tail 界收到锚位载体
 *   所在块的块首事件之前——块结构整体留在保留区，不在块首与载体之间撕裂。缘由：旧读法
 *   「连续载体一并越过」会把窗内 m 枚载体全并入、只补一枚——保留区 = tailKeep − m + 1。
 *   **落账后保留区** = 触发时刻末 tailKeep 条投影消息 + 本块载体——投影消息数 ≥ tailKeep
 *   恒成立。
 * - **成孔**：外缘之内不遮的三类——(1) 既有遮蔽区间（retry 蒙布等——不二次遮蔽）；
 *   (2) 压缩块的结构尾（携信封的 `compaction/surface` 至 `compaction/end`、及其后的非
 *   turn 体事件尾——遮蔽者不可被遮）；(3) 让位形的被劈 turn 余部（被插入块劈开的配对——
 *   该 turn 余部永不遮蔽）。「压缩块首」〔compaction/start .. 载体〕各自成段。
 * - **空段**：区间内无投影消息的候选段不入案、不终止后续规划——越过其禁界（封顶该候选段
 *   的既有遮蔽区间或载体事件及其后的非 turn 体尾）续规划下一段；空候选段封顶 = T（无禁界
 *   可越）= 其后无段、规划止。
 * - **区间上限 64 段**（MAX_SEGMENT_RANGES）：超出如实收场——未入案部分属「上次遮蔽终点
 *   之后」、下一块照常入案。
 * - **并集预算**（入参 `unionBudgetTokens` 在场时——阈值路 / 手动路）：宿主原案按 seq 序
 *   入案、将超预算的区间在 turn 边界切分——见 fitRangesToUnionBudget。
 * - **无孔形 = 单区间案**（首次压缩及一切既有形零变：首段即现行规划器原样给出的那一段）。
 *
 * 返回 null = 诚实无操作（区间不足 / 日志无闭合 turn / 骨架不规则 / 外缘内零可压消息）；
 * 规划输入须为互斥锁内新投影（service 全局串行队列保证——排队等待期间他路压缩可能已
 * 改写投影，规划与落账同账零迟滞窗）。
 */
export function planSegment(input: {
  events: readonly SessionEvent[];
  messages: readonly ProjectedMessage[];
  tailKeep: number;
  /** 并集预算 U（估算 token）——阈值路 / 手动路携；缺席 = 不设预算界（溢出路） */
  unionBudgetTokens?: number;
}): SegmentPlan | null {
  const { events, messages, tailKeep } = input;
  // tailKeep 数值域防御（配置槽 fail-loud 之外的双保险）：域外值诚实 null 而非
  // messages[length-0]!.seq 越界 TypeError——阈值路吞为 warn、溢出路拒 promise
  // 违 OverflowOutcome 三值恒 resolve 契约（typecheck 拦不住运行时坏值）
  if (!Number.isInteger(tailKeep) || tailKeep < 1) return null;
  // 终点界桩：最近完整 turn 边界（无闭合 turn = 无可压区间）
  let boundary = -1;
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i]!.type === 'turn/end') {
      boundary = events[i]!.seq;
      break;
    }
  }
  if (boundary < 0) return null;
  // 最小条数保护：head（首 turn 投影消息 ≥ 1 条）+ 中段 ≥ 1 条 + tail tailKeep 条
  if (messages.length < tailKeep + 2) return null;
  // tail 锚：末 tailKeep 条的首条消息 seq——遮蔽不得侵入。锚落工具结果消息时「锚 seq − 1」
  // 含 call 缺 result（切配对）——终点规范化沿候选格回退到锚之前最近的非工具结果消息之前
  // （配对两侧同在区间外；tail 多保不少保——下限律）。锚落摘要载体时的后移适用条件见函数头
  const anchorIndex = messages.length - tailKeep;
  let tailCandidate = messages[anchorIndex]!.seq - 1;
  if (isSummaryCarrier(messages[anchorIndex]!)) {
    const carriersInTail = messages.slice(messages.length - tailKeep).filter(isSummaryCarrier).length;
    if (carriersInTail === 1) {
      const next = anchorIndex + 1;
      if (next >= messages.length) return null; // 其后无实消息 = 无合法段
      tailCandidate = messages[next]!.seq - 1; // 锚后移一位——载体并入首段末元
    } else {
      // 另有载体：不后移——tail 界收到锚位载体所在块的块首之前（块结构整体留在保留区）
      const blockHead = events[messages[anchorIndex]!.seq - 1];
      if (blockHead?.type === 'compaction/start') tailCandidate = blockHead.seq - 1;
    }
  }
  // T = tail 界（本次压缩的显式界——各区间终点 ≤ T、起点 > T 即止）。T 级终点侧块首守卫
  // （界 = 锚位候选）：不后移形下 T 可被 boundary（最近 turn/end）压低到块首之前的零投影尾
  // 上——守卫分支 (b) 把 T 进到块首前一位（越过 boundary：其间只有非 turn 体事件、不存在
  // 进行中的 turn；下一块经第三形成块首段并入链首载体）
  const tailBoundRaw = normalizeSegmentEnd(Math.min(boundary, tailCandidate), events, messages);
  if (tailBoundRaw === null) return null; // tail 界之下再无配对完整位——诚实无合法段
  const tailBound = guardEndAgainstBlockHead(events, tailBoundRaw, tailCandidate);
  // 续接起点两形（外缘起点 S——只定一次）：既有压缩 → 紧接上次压缩遮蔽终点（正门对齐律
  // 第三形——连续压缩切点，不论该位置事件类型；首段专用形——后续段的起点恒在孔或让位
  // 之后，落位恒为孔后首个 turn 单元首位〔让位形 = 被劈 turn 之后的 turn 单元首位〕或
  // 「压缩块首」，用第一 / 二 / 三 / 四 / 五 / 六形）；无压缩 → head 保首个完整 turn
  // （首个 turn/end + 1，该位即 turn 单元首位；无 turn 骨架的裸消息流诚实跳过）。
  // 前沿判据只认 compaction/surface 类遮蔽终点：llm/retry 类遮蔽是失败尾蒙布
  // （driver occludeFailedTail——日志中段的临时遮蔽非压缩达成），若也推前沿，
  // start 会跳到蒙布之后——蒙布前未压缩区段永搁浅（无法再被规划）
  let lastOcclusionEnd = -1;
  let firstTurnEnd = -1;
  for (const event of events) {
    if (event.type === 'compaction/surface' && event.surfaceOp && event.surfaceOp.end > lastOcclusionEnd) {
      lastOcclusionEnd = event.surfaceOp.end;
    }
    if (firstTurnEnd < 0 && event.type === 'turn/end') firstTurnEnd = event.seq;
  }
  let cursor: number;
  if (lastOcclusionEnd >= 0) {
    cursor = lastOcclusionEnd + 1;
  } else {
    if (firstTurnEnd < 0) return null; // 防御（boundary ≥ 0 已保证存在——死码注明不删）
    // 起点对齐 turn 单元边界（05 §2.1 边缘纪律 5）：首 turn/end 后一位即次 turn 单元首位
    // ——真实 driver 形该位是随 turn 的 user/message〔提交先落消息后起 turn〕、合成形是
    // turn/start，两者皆完整 turn 单元首位。原「该位置须是 turn/start」系合成形状的过强
    // 表述，真实日志形下永假（阈值路生产从未可规划——U4-3 装配批 e2e 抓获勘正）
    cursor = firstTurnEnd + 1;
  }
  // 多区间循环（续接完整性律）：首段 = 现行规划器原样给出的那一段（起点推进 / 让位 / 并集
  // 避让诸律原样——见 nextRangeFrom）；后续段 = 把前序段视作已遮蔽后、自前段终点 + 1 续取
  // 下一段（纯函数续规划形——「视作已遮蔽」只体现为起点自前段终点之后推进：孔〔既有遮蔽 /
  // 块结构尾 / 让位余部〕由起点推进与并集避让自然越过，无克隆无虚拟施加，T 不重算）。
  // 钉 T 下后续段的起点恒在孔或让位之后——起点对齐律第一 / 二 / 三 / 四 / 五 / 六形在
  // 未施加前序区间的真实日志上成立，「紧接上次遮蔽终点」形只可能是首段（其所接为已
  // 落账的上一块 surface）；逐区间干跑（service）以此为前提。
  // 空段（区间内无投影消息）不入案、不终止后续规划——越过其禁界续规划下一段；无禁界可越
  // （封顶 = T）= 其后无段。区间上限 MAX_SEGMENT_RANGES——超出如实收场（未入案部分下一块
  // 照常入案）。
  const ctx = planContextOf(events, messages);
  const ranges: SegmentRange[] = [];
  while (ranges.length < MAX_SEGMENT_RANGES) {
    const candidate = nextRangeFrom(ctx, cursor, tailBound);
    if (candidate === null) break; // 诚实无合法段——后续规划终止
    if (candidate.occludedMessages < 1) {
      if (candidate.afterBoundary === undefined) break; // 空段且封顶 = T：其后无段
      cursor = candidate.afterBoundary; // 越过禁界续规划
      continue;
    }
    ranges.push({ start: candidate.start, end: candidate.end });
    cursor = candidate.end + 1;
  }
  if (ranges.length === 0) return null; // 外缘内零可压消息（纯骨架区间不值得压）
  // 并集预算裁案：上限之后按 seq 序入案——先到者生效（溢出路不设）
  const admitted =
    input.unionBudgetTokens === undefined
      ? ranges
      : fitRangesToUnionBudget(ranges, events, messages, input.unionBudgetTokens, tailBound);
  return planFromRanges(admitted, messages);
}

/**
 * 被插入块劈开的配对的让位落点：载体 seq 落在某配对禁区之内（其前一位仍在「assistant
 * 消息 → 末条 tool/result」禁区里）时，返回其所在 turn 的 turn/end 之后首个**不携
 * surfaceOp、且不在既有遮蔽区间内**的事件位；不属该形 / 该 turn 尚未闭合 = undefined。
 *
 * 只越遮蔽、不越其余非 turn 体尾：原读法「再越紧随的结构事件尾」把结算拍自然写入的块首
 * 连同载体一并越过——既有让位孔的自愈可写此形（该结算拍即触发时：块的块首紧随让位 turn 的
 * 计量笔、无第六形前件），载体永久搁浅。改后无遮蔽时原位不动（turn/end + 1 即起点对齐
 * 第二形「紧随 turn/end」——计量笔 / 失败闭段对 / 块首留在落点起点：零投影、或经块首段 /
 * 终点侧块首守卫并入）；调用方对让位落点**不做起点推进**（推进会越过计量笔落到结算拍
 * 块首——它无第六形前件、不可落位、再被越过）。
 * 遮蔽越过（劈开 turn 的末请求失败并重试形——`assistant(error) → turn/end → llm/retry[.. turn/end]
 * → turn/start`：桥接计量笔只在结算后写、失败尾遮蔽的载体紧随 durable 高水位 → turn/end + 1
 * 恰落在携 surfaceOp 的 retry 载体上，区间起点自身携带 surfaceOp、干跑恒拒、三路每触
 * failed、永不可压）：落点事件携 surfaceOp 或落在既有遮蔽区间内 → 越到该遮蔽终点之后
 * （循环越到不动点——遮蔽者不可被遮蔽、两枚遮蔽者不相邻是正门下的布局断言，实现不限定
 * 一枚）。遮蔽越过后第二形已失（落点前一位是遮蔽载体 / 遮蔽区间，不是 turn/end）——自越
 * 遮蔽后的位置做**一般起点推进**：停在可落位块首〔第六形〕或 turn 体位；**不含停驻律**
 * （越遮蔽后的位未必过对齐律——与续接起点的推进分立）。
 */
function headAfterSplitTurn(ctx: PlanContext, carrierSeq: number): number | undefined {
  const { events } = ctx;
  if (!endCutsToolPairing(carrierSeq - 1, events)) return undefined;
  let cursor = -1;
  for (const event of events) {
    if (event.seq > carrierSeq && event.type === 'turn/end') {
      cursor = event.seq + 1;
      break;
    }
  }
  if (cursor < 0) return undefined;
  // 遮蔽越过：落在遮蔽区间内进到区间终点后；落点自身是遮蔽载体越到后一位（至不动点）
  const landed = cursor;
  let moved = true;
  while (moved) {
    moved = false;
    for (const event of ctx.occluders) {
      const op = event.surfaceOp!;
      if (cursor >= op.start && cursor <= op.end) {
        cursor = op.end + 1;
        moved = true;
      } else if (event.seq === cursor) {
        cursor = event.seq + 1;
        moved = true;
      }
    }
  }
  if (cursor === landed) return cursor; // 无遮蔽：turn/end + 1（第二形）原样取、不推进
  // 遮蔽越过后：第二形已失——一般起点推进（不含停驻律）
  while (
    cursor < events.length &&
    blockHeadLandableAt(ctx, cursor) === undefined &&
    (events[cursor]!.surfaceOp !== undefined || isInterTurnEvent(events[cursor]!))
  ) {
    cursor += 1;
  }
  return cursor;
}

/* ---------------- 并集预算（05 §2.1 区间规划防嵌套段行尾 2026-12-06 规范先行批注「并集预算」——阈值路 / 手动路的入案量界；溢出路不设） ---------------- */

/** 双道计数累加（新建对象——不 mutate 入参） */
function addCounts(a: ProjectedCharCounts, b: ProjectedCharCounts): ProjectedCharCounts {
  return { han: a.han + b.han, other: a.other + b.other };
}

/** 单条投影消息的双道计数（紧凑 JSON 码点制——与判阈兜底估算同尺） */
function messageCounts(message: ProjectedMessage): ProjectedCharCounts {
  return splitCharCounts(JSON.stringify(message));
}

/** 区间内投影消息的双道计数与条数（messages 按 seq 升序——线性） */
function countsOfRange(
  messages: readonly ProjectedMessage[],
  start: number,
  end: number,
): { counts: ProjectedCharCounts; count: number } {
  let han = 0;
  let other = 0;
  let count = 0;
  for (const message of messages) {
    if (message.seq > end) break;
    if (message.seq < start) continue;
    const counts = messageCounts(message);
    han += counts.han;
    other += counts.other;
    count += 1;
  }
  return { counts: { han, other }, count };
}

/** (from..to) 是否全为非 turn 体事件（计量笔 / 压缩块结构 / 摘要载体等——切分点回退的判据面之一） */
function isNonTurnTail(events: readonly SessionEvent[], from: number, to: number): boolean {
  for (let seq = from; seq <= to; seq++) {
    const event = events[seq];
    if (event === undefined) return false;
    if (!isInterTurnEvent(event)) return false;
  }
  return true;
}

/** 切分点判定产物：split = 切点（turn/end，或回退到底收载体形的块首载体位）；whole = 照入整区间 */
type SplitPoint = { readonly split: number } | { readonly whole: true };

/**
 * 区间的 turn 边界切分点（并集预算——将超「U − 已入案」的区间在 turn 边界切分）：区间内使
 * 「已入案并集 + 前半区间」估算 ≤ U 的**最末一条** `turn/end`（前半入案、后半留待）。切点只认
 * `turn/end`——不落 tool 配对中间（切点自身过事件级配对判定）；前半须含投影消息；切点不得为
 * 区间终点本身（整区间 ≤ U 时无需切分——调用方不进入本函数）。
 *
 * **切分点回退**（留待部分须以 turn 单元首位起）：候选切分点的紧后直至区间末元**或下一个
 * 块首**全为非 turn 体事件 → 该切点作废、回退一个 turn/end。两形：
 *  - 非 turn 体尾直通区间末元（典型形 = 上一块的摘要载体紧随该 turn/end——留待后半 =
 *    〔计量笔、compaction/start、载体〕；有 surface 的块首把所在区间终点收在载体〔禁界〕）；
 *  - 经零投影尾直通下一个块首（孤儿块首〔有载体无 surface〕无禁界、区间跨过它直至 T——切点
 *    落在其零投影尾之前的 turn/end 上；入口 = fork 切点在载体之后 / write-behind 批边界落在
 *    载体与首条 surface 之间 + 预算切分）。
 * 缘由：不回退时下一块续接起点推进越过「无前件的块首」、其载体永久搁浅。失败闭段对〔无载体〕
 * 不算块首——切点落在其前不回退。「下一个块首」分支以该块首载体 ≤ T 为界——载体落入保留
 * tail 的块首不入案、不触发回退（切点经调用方的终点侧块首守卫进到块首前一位〔零投影位〕，
 * 下一块经第三形成块首段并入）。
 * 回退到底（前半不含任何 turn 单元 = 无合法切分点）：耗尽缘于「下一个块首」分支且该块首载体
 * 在区间之内 → 不取整区间——区间终点收到该块首的载体（首单元 + 末元载体；孤儿块首无禁界，
 * 显式收在其载体、不取跨多个 turn 单元的整区间——超预算量回到「至多一枚载体」）；孤儿载体在
 * 区间之外或耗尽缘于非 turn 体尾直通末元形（有 surface 的块首——整区间 = 首单元 + 末元载体）
 * = 照入整区间（超预算的量至多一枚载体，交降级序）。
 * null = 无拟合预算的 turn/end（首个 turn 单元整体就超「U − 已入案」——调用方按预算余量耗尽 /
 * 真不可切分流）。纯函数。
 */
function splitPointOfRange(
  range: SegmentRange,
  used: ProjectedCharCounts,
  budgetTokens: number,
  events: readonly SessionEvent[],
  messages: readonly ProjectedMessage[],
  tailBound: number,
): SplitPoint | null {
  const turnEnds: number[] = [];
  for (const event of events) {
    if (event.seq < range.start) continue;
    if (event.seq >= range.end) break; // 区间终点本身不作切点
    if (event.type === 'turn/end') turnEnds.push(event.seq);
  }
  const fitting: number[] = []; // 拟合预算且合法的切点（升序）
  for (const turnEnd of turnEnds) {
    const head = countsOfRange(messages, range.start, turnEnd);
    if (head.count < 1) continue; // 前半无投影消息——不入案
    if (estimateTokensOf(addCounts(used, head.counts)) > budgetTokens) break; // 其后切点只会更大
    if (endCutsToolPairing(turnEnd, events)) continue; // 切点落配对禁区（防御——turn/end 正常不在禁区内）
    fitting.push(turnEnd);
  }
  if (fitting.length === 0) return null;
  // 自终点顺扫至下一个块首（途中只有不携 surfaceOp 的非 turn 体事件）且载体在界内（≤ T）——
  // 两条照入路（回退到底收载体 / 照入单元之后连载体）与本回退判据同用此判据面
  const reachableHead = (turnEnd: number): number => {
    const head = nextBlockHeadThroughNonTurnTail(events, turnEnd);
    return head >= 0 && head + 1 <= tailBound ? head : -1;
  };
  // 切分点回退：自最末拟合切点起逐个作废——紧后是非 turn 体尾（直通区间末元）或经零投影尾可达界内块首
  let index = fitting.length - 1;
  while (index >= 0 && (isNonTurnTail(events, fitting[index]! + 1, range.end) || reachableHead(fitting[index]!) >= 0)) {
    index -= 1;
  }
  if (index < 0) {
    // 回退到底：耗尽缘于「下一个块首」分支且该块首载体在区间之内 → 终点收到孤儿载体；
    // 否则（有 surface 的块首——整区间 = 首单元 + 末元载体）照入整区间
    const head = reachableHead(fitting[0]!);
    if (head >= 0 && head + 1 <= range.end) return { split: head + 1 };
    return { whole: true };
  }
  return { split: fitting[index]! };
}

/**
 * 区间首个 turn 单元（〔区间起点，区间内首条其前有投影消息的 turn/end〕）——真·不可切判定的
 * 单元与照入量的上界。返回 undefined = 区间内无含投影消息的 turn/end（整区间即一个单元）。
 * 与已入案无关（下一块自空预算起同样面对这个单元）。
 */
function firstUnitOfRange(
  range: SegmentRange,
  events: readonly SessionEvent[],
  messages: readonly ProjectedMessage[],
): { end: number; counts: ProjectedCharCounts } | undefined {
  for (const event of events) {
    if (event.seq < range.start || event.type !== 'turn/end') continue;
    if (event.seq >= range.end) break;
    const head = countsOfRange(messages, range.start, event.seq);
    if (head.count < 1) continue; // 该 turn/end 之前无投影消息——非首个实质单元
    return { end: event.seq, counts: head.counts };
  }
  return undefined;
}

/**
 * 并集预算裁案（宿主原案按 seq 序入案；只属阈值路 / 手动路——溢出路不设）：一块的并集估算
 * token ≤ **U = 0.6 × 生效窗口**（估算与判阈同尺——逐消息双道计数求和后折算一次）。
 *  - 已入案并集估算 + 本区间估算 ≤ U → 入案；
 *  - 将超「U − 已入案」→ 在本区间的 turn 边界切分（切分点见 splitPointOfRange：使「已入案 +
 *    前半」≤ U 的最末一条 turn/end，含回退；前半入案、其后留待）；切点同过终点侧块首守卫
 *    （界 = 区间终点——界内块首载体落入保留 tail 的形，切点进到块首前一位〔其间只有零投影事件
 *    ——素材不变〕，下一块经第三形成块首段并入）；
 *  - 无合法切分点且区间首个 turn 单元**自身**就超 U（真·不可切）→ 不切、照入该单元本身（不论
 *    是否首区间——不可切巨轮作后续区间时能入窗的形一拍压完；区间在其 turn/end 收口，同区间
 *    其后的 turn 单元留待；超预算素材交降级序）。照入单元之后经零投影尾可达块首且载体在界内
 *    ——连载体一并照入（判据面与切分点回退同用「自终点顺扫至下一个块首」：孤儿块首〔无禁界〕
 *    的载体不收则留待、下一块起点推进越过无前件的孤儿块首 → 永久搁浅；「巨轮 + 块首」同形）；
 *    块首载体 > T 时不收、只照入单元本身；巨轮之后是 turn 单元时仍只照入单元本身。照入之后
 *    预算已超——其后区间不再入案；
 *  - 首单元自身 ≤ U、只是超「U − 已入案」（预算余量耗尽形，非首区间）→ 本区间整体及其后留待
 *    ——下一块自空预算起可正常切分（「无合法切分点即照入」的字面读法在此形把下一整段 bulk
 *    照入、摘要请求恒超窗、逐拍 failed）。
 * 留待部分属「上次遮蔽终点之后」，下一块的续接起点 = 末入案区间终点 + 1、照常入案（续接完整性
 * 不变——留待段紧跟在前、不被任何块隔开）。切分后半 / 照入单元之后的起点在真实日志上自行过
 * 正门（切点 = turn/end，其后首位走第二形「紧随 turn/end」或经起点推进落到 turn 单元首位）。
 * 纯函数：不改写入参。
 */
export function fitRangesToUnionBudget(
  ranges: readonly SegmentRange[],
  events: readonly SessionEvent[],
  messages: readonly ProjectedMessage[],
  budgetTokens: number,
  /** tail 界 T（块首载体在界内判据；缺省 = 末区间终点） */
  tailBound?: number,
): SegmentRange[] {
  const bound = tailBound ?? ranges[ranges.length - 1]!.end;
  const kept: SegmentRange[] = [];
  let used: ProjectedCharCounts = { han: 0, other: 0 };
  for (const range of ranges) {
    const { counts } = countsOfRange(messages, range.start, range.end);
    if (estimateTokensOf(addCounts(used, counts)) <= budgetTokens) {
      kept.push(range);
      used = addCounts(used, counts);
      continue;
    }
    const split = splitPointOfRange(range, used, budgetTokens, events, messages, bound);
    if (split !== null && 'split' in split) {
      // 切分点回退耗尽形的「终点收到块首载体」切点恒 ≤ 区间终点；普通切点同过终点侧块首守卫。
      // 守卫的界 = min(区间终点, T)——「各区间终点 ≤ T」不变式优先（与规划面区间级守卫钳在 T 内
      // 同读）：规则直测传「区间终点 > T」的形下，界外块首的载体不被收进切点，切点至多进到块首
      // 前一位；规划器产的区间终点恒 ≤ T，端到端与「界 = 区间终点」零变
      const guardBound = Math.min(range.end, bound);
      const guarded = guardEndAgainstBlockHead(events, split.split, guardBound);
      kept.push({ start: range.start, end: guarded <= guardBound ? guarded : split.split });
      return kept;
    }
    if (split !== null) {
      // 回退到底照入整区间（首单元 + 末元载体，其间只夹非 turn 体尾；超预算素材交降级序），
      // 不论其是否首区间；其后区间不再入案
      kept.push(range);
      return kept;
    }
    const unit = firstUnitOfRange(range, events, messages);
    // 预算余量耗尽形（非首区间、首单元自身 ≤ U，只是放不进「U − 已入案」）：本区间整体及其后留待
    if (kept.length > 0 && unit !== undefined && estimateTokensOf(unit.counts) <= budgetTokens) return kept;
    // 照入单元本身；其后只剩非 turn 体尾直通区间末元（上一块载体紧随该单元）——连载体一并照入；
    // 其后经零投影尾可达孤儿块首（无禁界）且载体在界内、在区间之内——照入终点同样收到孤儿载体
    // （〔区间起点 .. 块首 + 1〕：首单元 + 零投影尾 + 块首 + 载体），其后的 turn 单元留待下一块
    // （续接起点 = 孤儿载体 + 1）
    const unitEnd = unit?.end ?? range.end;
    let end = unitEnd;
    if (unit !== undefined && unitEnd < range.end) {
      if (isNonTurnTail(events, unitEnd + 1, range.end)) {
        end = range.end;
      } else {
        const orphan = nextBlockHeadThroughNonTurnTail(events, unitEnd);
        if (orphan >= 0 && orphan + 1 <= bound && orphan + 1 <= range.end) end = orphan + 1;
      }
    }
    kept.push({ start: range.start, end });
    return kept;
  }
  return kept;
}

/* ---------------- 调整 = 收窄外缘（05 §2.1 接管缝第 3 条 / 03 §2.4 钩子行 2026-12-06 批注——多区间案） ---------------- */

/**
 * 宿主原案各区间按调整外缘裁剪、孔不变（区间与外缘的交；裁空的区间剔除——空段不入案）。宿主只读
 * 改写值的 `start` / `end`，监听器自填的 `ranges` / 素材位不采。纯函数——入参不改写。
 * 零投影区间的剔除见 dropProjectionEmptyRanges（调用方裁剪后必过）。
 */
export function clipRangesToOuterBounds(
  ranges: readonly SegmentRange[],
  outer: { readonly start: number; readonly end: number },
): SegmentRange[] {
  const clipped: SegmentRange[] = [];
  for (const range of ranges) {
    const start = Math.max(range.start, outer.start);
    const end = Math.min(range.end, outer.end);
    if (start <= end) clipped.push({ start, end });
  }
  return clipped;
}

/**
 * 调整裁剪区间的终点规范化 + 终点侧块首守卫（接管缝次序 = 裁剪 → **配对规范化 → 块首守卫** →
 * 零投影剔除；零投影剔除由调用方随后执行）：
 *  - 配对规范化——裁剪后的终点过 normalizeSegmentEnd（落 tool 配对禁区即沿候选格回退到最近合法位
 *    ——正门通用形无终点规则，裁到 toolUse assistant 位会放行，增量 fold 与全量派生不一致）；回退到
 *    起点之前或无合法位 = 该区间剔除；
 *  - 终点侧块首守卫（与规划面同一纯函数 guardEndAgainstBlockHead——两分支；界 = 宿主原案终点：
 *    载体在原案终点之内 → 终点收到载体；载体在原案终点之外 → 进到块首前一位〔恒不越过原案终点
 *    ——原案终点自身已过同一守卫〕；守卫只对裁剪终点所在或紧邻的块首施力、不越过调整外缘去收
 *    更后的载体——外缘之外的链载体留待、不算搁浅，来新消息后作块首段并入）；退到起点之前 = 剔除。
 */
export function normalizeClippedRanges(
  ranges: readonly SegmentRange[],
  events: readonly SessionEvent[],
  messages: readonly ProjectedMessage[],
  hostEnd: number,
): SegmentRange[] {
  const normalized: SegmentRange[] = [];
  for (const range of ranges) {
    const paired = normalizeSegmentEnd(range.end, events, messages);
    if (paired === null || paired < range.start) continue;
    const end = guardEndAgainstBlockHead(events, paired, hostEnd);
    if (end < range.start) continue; // 分支 (a) 载体在原案终点之外：退到块首之前已在起点之前——剔除
    normalized.push({ start: range.start, end });
  }
  return normalized;
}

/**
 * 调整裁剪后的零投影区间剔除（裁剪后零投影消息的区间一律剔除，整段裁空或部分裁剪致零皆然）：
 * 部分裁剪可把一个区间裁成只剩零投影事件（续入轮形〔turn/start, request/header〕、块首段只剩
 * compaction/start）——这样的区间能过正门干跑（终点无规则），落账即零素材的 `compaction/surface`。
 * 剔除后并集无投影消息 = 非法调整（调用方判）。纯函数：不改写入参。
 */
export function dropProjectionEmptyRanges(
  ranges: readonly SegmentRange[],
  messages: readonly ProjectedMessage[],
): SegmentRange[] {
  return ranges.filter((range) => countMessagesInRange(messages, range.start, range.end) >= 1);
}

/**
 * 区间表 → SegmentPlan（素材三件宿主重算单源——planSegment 尾部与 U4 调整途共用：
 * 调整案的 occluded/occludedMessages/occludedChars 恒宿主按区间从投影重算，不信载荷
 * 〔区间主权 = 唯一采用面〕）。续接完整性律（多区间单块压缩——05 §2.1 区间规划
 * 防嵌套段行尾 2026-12-06 规范先行批注线面句）：`ranges` 按 seq 升序；`start` /
 * `end` = 外缘（首区间起点 / 末区间终点——只作端点位）；`occluded` = 各区间并集按
 * seq 序（messages 本就按 seq 升序——过滤即并集序）；规模两件 = 合计。区间内投影
 * 消息可空——调用方自查（planSegment 空段不入案、调整途各区间皆空视为非法调整）。
 * 入参须非空（调用方保证——空区间表无外缘可言）。纯函数：入参区间表不被改写。
 */
export function planFromRanges(ranges: readonly SegmentRange[], messages: readonly ProjectedMessage[]): SegmentPlan {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const occluded = messages.filter((m) => sorted.some((range) => m.seq >= range.start && m.seq <= range.end));
  const occludedChars = occluded.reduce((sum, m) => sum + JSON.stringify(m).length, 0);
  return {
    start: first.start,
    end: last.end,
    ranges: sorted,
    occludedMessages: occluded.length,
    occludedChars,
    occluded,
  };
}

/** 单区间 → SegmentPlan（多区间形的退化形——`ranges.length === 1`，既有读法零变） */
export function planFromRange(start: number, end: number, messages: readonly ProjectedMessage[]): SegmentPlan {
  return planFromRanges([{ start, end }], messages);
}

/* ---------------- 调整值校验（U4 调整途——05 §2.1 槽位化第 3 层） ---------------- */

/**
 * 调整值校验器（「调整值过宿主同一规划校验器」的码面单源）：调整案区间须
 * 落在宿主原案区间内——宿主原案已过规划全律（turn 边界/tail 界/起点对齐/避
 * 载体），子区间天然合法；扩界不合法（扩 tail/扩进载体区属越权——界桩移动是
 * 配置槽射程〔tailKeep 等〕非调整途）。
 */
export function validateAdjustedRange(
  adjusted: { start: number; end: number },
  host: { start: number; end: number },
): boolean {
  return adjusted.start >= host.start && adjusted.end <= host.end && adjusted.start <= adjusted.end;
}

/* ---------------- 摘要预算（字符制——05 §2.1「摘要参数」） ---------------- */

/** 摘要目标长度：被遮蔽字符量 × 压缩率，钳在 [min, max] 字符区间 */
export function summaryBudgetFor(occludedChars: number, config: CompactionConfig): number {
  const target = Math.ceil(occludedChars * config.summaryRatio);
  return Math.min(Math.max(target, config.summaryMinChars), config.summaryMaxChars);
}

/* ---------------- 迭代链（05 §2.1「迭代链」段） ---------------- */

/**
 * 前次摘要提取：倒扫日志取末条 source='compaction' 的 user/message（其自身
 * 多已被后续遮蔽——读事件本体而非投影；前次既被遮蔽，其内容唯经并入新摘要
 * 存活）。剥除载体前缀返回正文；无前次摘要返回 null。
 */
export function previousSummaryText(events: readonly SessionEvent[]): string | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    if (event.type !== 'user/message') continue;
    const data = event.data as { content?: unknown; source?: unknown };
    if (data.source !== 'compaction') continue;
    const text = plainTextOf(data.content);
    if (text === null || text.length === 0) continue; // 载体形坏（防御）——继续倒扫
    // 前缀剥除 + CCR 标记段剥离（05 §2.1 压缩可逆性——目录行是机制噪声非
    // 摘要素材，迭代链提示词只喂摘要正文；批前载体无标记段原样兼容）
    if (!text.startsWith(SUMMARY_PREFIX)) return stripCcrSection(text).trim();
    return stripCcrSection(text.slice(SUMMARY_PREFIX.length)).trim();
  }
  return null;
}

/** 内容块面 → 纯文本（string 原样；块数组取 text 块拼接——摘要载体只会有文本） */
function plainTextOf(content: unknown): string | null {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((block) =>
        (block as { type?: string; text?: unknown }).type === 'text' ? String((block as { text: unknown }).text) : '',
      )
      .join('');
  }
  return null;
}

/* ---------------- 素材侧降级（05 §2.1 行为纪律三条之③） ---------------- */

/**
 * 素材降级档位（05 §2.1「摘要参数」行尾 2026-12-05 批注【批 D·④】降级序三级 +
 * 同行批注【批 D·④b】溢出兜底路终级④）。
 * 返回值 = **达到预算的那一档**（皆施仍超 = exhausted）；序律累进——后档恒
 * 含前档的处置（texts-capped 的素材必然已过工具结果截断）：
 *  - full：预算内零降级；
 *  - results-capped：① 工具结果逐条截断保头（string 形 output 超单条帽）；
 *  - texts-capped：② 长文本消息截断保头（user / assistant 非工具结果消息——
 *    string 形同截、块数组形逐 text / thinking 块截断，toolCall 块不动）；
 *  - old-collapsed：③ 旧消息折叠（从最老 toolResult 起整体折叠占位——先旧后新）；
 *  - results-stripped：④(i) 残余剥离——对已折叠（级③之后）的全部 toolResult 剥
 *    `arguments`（入参副本）与 `meta`（审计位）两字段、其余字段原样（全量步；
 *    剥后入预算即停、不进 (ii)）——**只属溢出兜底路**；
 *  - old-texts-collapsed：④(ii) 旧的非工具结果消息逐条折叠占位（自最旧起、
 *    入预算即停）——**只属溢出兜底路**；
 *  - exhausted：耗尽仍超预算——照发（阈值路 / 手动路照发三级处置后的素材、
 *    溢出路照发四级处置后的素材；溢出路是否施过级④由 warn 的 reason= 可辨、
 *    不增词）。
 * 「先削弱细节再删除内容」= ①② 是削弱（保头）、③④ 是删除（保头截断恒先于
 * 整条折叠；工具结果恒先于非工具结果消息折叠）；「先旧后新」辖 ③ 与 ④(ii) 的
 * 折叠序。级①②③ 三路同享（阈值 / 溢出 / 手动——手动路复用同一漏斗）、级④只属
 * 溢出路（「溢出兜底路同享」律的边界定读：阈值路 / 手动路的素材本在窗内，三级
 * 耗尽 = exhausted 照发优于再折叠）。降级档位走 warn 可观测面（service
 * `[COMPACTION_MATERIAL_DEGRADED]` 的 stage 字段取本档位词）。
 */
export type MaterialStage =
  | 'full'
  | 'results-capped'
  | 'texts-capped'
  | 'old-collapsed'
  | 'results-stripped'
  | 'old-texts-collapsed'
  | 'exhausted';

/**
 * 压缩触发路值域（= `compaction/start{reason}` 落账值域：阈值 / 溢出 / 手动三路）。
 * 本件只消费「是否溢出兜底路」一判——素材降级终级④只属溢出路（批 D·④b）。
 */
export type CompactionReason = 'threshold' | 'overflow' | 'manual';

/**
 * 级④(ii) 折叠占位消息（批 D·④b——旧的非工具结果消息整条替换后的形）：键集恰
 * `{ type, seq, content }`——user 的 content 为占位字符串、assistant 的 content 为
 * 单 `text` 块；`toolCalls` / `usage` / `stopReason` / `errorMessage` / `source`
 * 一并不进素材（否则 `toolCall` 入参大头形不被覆盖）。assistant 形不带
 * `toolCalls`（投影消息形的必填位）——故不入 ProjectedMessage 联合、与投影消息
 * 并列为素材消息形。
 */
export type CollapsedTextMessage =
  | { readonly type: 'user'; readonly seq: number; readonly content: string }
  | { readonly type: 'assistant'; readonly seq: number; readonly content: readonly ContentBlock[] };

/** 摘素材消息形（prepareTranscript 产物元素 = 投影消息 ∪ 级④(ii) 折叠占位消息） */
export type MaterialMessage = ProjectedMessage | CollapsedTextMessage;

/** Level 1 单条工具结果截断帽（保头字符数——超帽条截断保头 + 尾标记说明） */
const RESULT_CAP_CHARS = 4_000;

/** Level 2 单条长文本块截断帽（批 D·④——与工具结果截断同形同值：超单条帽截断保头 + 尾标记） */
const TEXT_CAP_CHARS = RESULT_CAP_CHARS;

/**
 * 素材总量尺（按素材发出形态计量：逐消息 pretty JSON〔null, 2〕——素材实际以
 * pretty 形发模型，buildSummaryPrompt 同式）。与 planFromRange occludedChars
 * （compact 形）有意分立——素材尺=发出形、预算尺=compact 形，两尺口径不同
 * 非漂移：降级判据对齐模型实收体积，fold.chars 记账走 durable 紧凑口径。原注
 * 宣称与 occludedChars「同源」系假同源（G6 勘正——不搬实现，搬动需同步校验
 * 预算档断言）。
 *
 * 批 D·④（05 §2.1「摘要参数」行尾 2026-12-05 批注【批 D·④】⑴）：预算判据自
 * 字符制改 **token 估算制**——素材字符量先经 CJK 分道估算折 token 再与预算
 * （materialBudgetTokens）比较。折算与阈值兜底估算**同分道函数同系数、不是同尺**：
 * 分道 = session 公开面 splitCharCounts（码点制——汉字 / 其余两道）、系数 =
 * 本件 estimateTokensOf（`ceil(汉字 × 0.6 + 其余 / 4)`，与 evaluateThreshold
 * 兜底路同一函数）；但素材尺 = 素材发出形 pretty JSON（本函数）、阈值兜底尺 =
 * 投影紧凑 JSON（session/derive messageCharCounts）——两尺不并（主控补充注 ①）。
 * 逐消息计数的聚合是各道求和后再折算一次（ceil 只施一次——与整段素材一次
 * 序列化的折算同值；数组包装的括号 / 逗号 / 换行不计，量级 ≤ 条数 × 3 字符）。
 */
function materialCountsOf(m: MaterialMessage): ProjectedCharCounts {
  return splitCharCounts(materialJsonOf(m));
}

/**
 * 素材发出形（逐消息 pretty JSON〔null, 2〕——单源：素材尺 materialCountsOf 与
 * 级④(ii) 占位说明的 N 值取同一串；buildSummaryPrompt 发模型同式）。入参取
 * MaterialMessage——级④(ii) 折叠占位消息同按此尺计量。
 */
function materialJsonOf(m: MaterialMessage): string {
  return JSON.stringify(m, null, 2);
}

/** 素材双道计数（可变聚合形——折叠循环增量更新位；ProjectedCharCounts 结构同形） */
interface MaterialCounts {
  han: number;
  other: number;
}

/** 双道计数求和（逐消息 → 素材总额） */
function sumCounts(counts: readonly ProjectedCharCounts[]): MaterialCounts {
  const total: MaterialCounts = { han: 0, other: 0 };
  for (const count of counts) {
    total.han += count.han;
    total.other += count.other;
  }
  return total;
}

/** 素材 token 估算值（预算比较量——同阈值兜底换算函数 estimateTokensOf） */
function materialTokensOf(counts: MaterialCounts): number {
  return estimateTokensOf(counts);
}

/** 素材侧 image-ref 占位词（05 §3.1 同批注——非会话请求面单源） */
const MATERIAL_IMAGE_PLACEHOLDER = '[图片]';

/**
 * 素材侧 image-ref 占位降级（03 §10.4 ⑤ / 05 §3.1 同批注——非会话请求面
 * 规则）：压缩摘素材里的 image-ref 引用块降 `[图片]` 文本占位——complete
 * 单发面不读附件库（再水化单点只在会话请求组装位 convertToLlm），素材
 * 以占位保留图位语义不保像素。仅 user 块数组腿可持引用块（工具结果
 * content 无 image-ref 成员）；纯字符串/无涉行原引用直返。纯函数不
 * mutate 入参；无引用块素材恒等直返（零分配零漂移）。
 */
export function degradeImageRefsForMaterial(messages: readonly ProjectedMessage[]): readonly ProjectedMessage[] {
  // 快路径：无 user 块数组腿持引用块——恒等直返
  const hasRef = messages.some(
    (m) => m.type === 'user' && Array.isArray(m.content) && m.content.some((block) => block.type === 'image-ref'),
  );
  if (!hasRef) return messages;
  return messages.map((m) => {
    if (m.type !== 'user' || !Array.isArray(m.content)) return m;
    return {
      ...m,
      content: m.content.map((block) =>
        block.type === 'image-ref' ? { type: 'text', text: MATERIAL_IMAGE_PLACEHOLDER } : block,
      ),
    };
  });
}

/** 工具结果截断尾标记（Level 1——超帽条保头后追加的说明行） */
function cappedResultOutput(output: string): string {
  return `${output.slice(0, RESULT_CAP_CHARS)}\n…[工具结果超上限截断：原 ${output.length} 字符，保留前 ${RESULT_CAP_CHARS}]`;
}

/** 长文本块截断尾标记（Level 2——与工具结果截断同形） */
function cappedText(text: string): string {
  return `${text.slice(0, TEXT_CAP_CHARS)}\n…[长文本超上限截断：原 ${text.length} 字符，保留前 ${TEXT_CAP_CHARS}]`;
}

/**
 * Level 1：超帽工具结果截断保头（string 形——本仓工具结果主形；块数组形截不动
 * 留折叠级兜）。未超帽 / 非工具结果消息原引用直返（零克隆）。
 */
function capToolResult(m: ProjectedMessage): ProjectedMessage {
  if (m.type !== 'toolResult' || typeof m.output !== 'string' || m.output.length <= RESULT_CAP_CHARS) return m;
  return { ...m, output: cappedResultOutput(m.output) };
}

/**
 * Level 2（批 D·④ 降级序新级）：长文本消息截断保头——user / assistant 非工具
 * 结果消息（主控补充注 ③ 块数组形）：string 形 content 同截；块数组形逐
 * text / thinking 块截断（超帽块替换、未超帽块原引用），image / image-ref 块与
 * assistant 的 toolCalls（toolCall 块不内联 content——独立字段）不动；toolResult
 * 不属本级（归 Level 1 / Level 3）。无超帽块的消息原引用直返（零克隆）。
 */
function capLongText(m: ProjectedMessage): ProjectedMessage {
  if (m.type === 'toolResult') return m;
  if (m.type === 'user') {
    if (typeof m.content === 'string') {
      return m.content.length <= TEXT_CAP_CHARS ? m : { ...m, content: cappedText(m.content) };
    }
    const content = capTextBlocks(m.content);
    return content === m.content ? m : { ...m, content };
  }
  const content = capTextBlocks(m.content);
  return content === m.content ? m : { ...m, content };
}

/** 块数组形逐块截断（text / thinking 超帽块替换；其余块原引用；无改写原数组引用直返） */
function capTextBlocks(blocks: readonly ContentBlock[]): readonly ContentBlock[] {
  let changed = false;
  const out = blocks.map((block) => {
    if (block.type === 'text') {
      if (block.text.length <= TEXT_CAP_CHARS) return block;
      changed = true;
      return { ...block, text: cappedText(block.text) };
    }
    if (block.type === 'thinking') {
      if (block.thinking.length <= TEXT_CAP_CHARS) return block;
      changed = true;
      return { ...block, thinking: cappedText(block.thinking) };
    }
    return block; // image / image-ref 块不动
  });
  return changed ? out : blocks;
}

/** 投影 toolResult 形（级④(i) 残余剥离的作用对象） */
type ToolResultMessage = Extract<ProjectedMessage, { type: 'toolResult' }>;

/** 级④(ii) 的作用对象——素材里的 user / assistant 消息（投影形或已折占位形；toolResult 不属本集） */
type OldTextMessage = Extract<MaterialMessage, { type: 'user' | 'assistant' }>;

/**
 * Level 4 (i)（批 D·④b——只属溢出兜底路）残余剥离：对已折叠（级③之后）的
 * toolResult 剥 `arguments`（入参副本——与 assistant `toolCalls[].arguments`
 * 同一份）与 `meta`（审计位）两字段、其余字段原样（素材按全字段序列化，两字段
 * 在级③后仍在场——写文件形入参在素材里有两份副本）。两字段本就不在场 = 原引用
 * 直返（零克隆）；纯函数——不改写入参消息本体。
 *
 * 字段集以 `ProjectedMessage` 的 toolResult 形为闭（骨架 = type / seq /
 * toolCallId / toolName / output〔级③既有占位〕/ isError）——session 公开面新增
 * 字段时规范须复审（policy.test 持键集闭的编译期锁：漂移即 typecheck 红）。
 */
function stripToolResultResidual(m: ToolResultMessage): ProjectedMessage {
  if (m.arguments === undefined && m.meta === undefined) return m;
  // 解构剔除两键（下划线名只表「被摘除位」——rest 兄弟在场、不算未用）
  const { arguments: _arguments, meta: _meta, ...skeleton } = m;
  return skeleton;
}

/**
 * Level 4 (ii)（批 D·④b——只属溢出兜底路）整条折叠：user / assistant 消息替换为
 * `{ type, seq, content }`——user 的 content 为占位字符串、assistant 的 content 为
 * 单 `text` 块；`toolCalls` / `usage` / `stopReason` / `errorMessage` / `source`
 * 一并不进素材。占位说明 `[旧消息折叠占位：<role>，原 N 字符]`：<role> = 该条
 * `type` 字段值；N = 该条被替换前〔级②处置后〕逐消息 pretty JSON 长度（UTF-16
 * 单元——与级③「原 N 字符」同读：取级②处置后的形）。
 */
function collapseTextMessage(m: OldTextMessage): CollapsedTextMessage {
  const placeholder = `[旧消息折叠占位：${m.type}，原 ${materialJsonOf(m).length} 字符]`;
  return m.type === 'user'
    ? { type: 'user', seq: m.seq, content: placeholder }
    : { type: 'assistant', seq: m.seq, content: [{ type: 'text', text: placeholder }] };
}

/**
 * 「非载体 user」判别（批 D·④b——素材内首条非载体 user 消息不参与级④(ii) 折叠）：
 * `source:'compaction'` = 前次摘要载体，不计入本判定（照折）。折叠占位形无
 * source 位——级④(ii) 起始时素材尚无折叠消息，类型并集上按「无 source 即非
 * 载体」读。
 */
function isNonCarrierUser(m: MaterialMessage): boolean {
  return m.type === 'user' && !('source' in m && m.source === 'compaction');
}

/**
 * 素材侧降级（宿主缺省算法内政——插件算法素材自治不受此约束）：素材 token
 * 估算值（materialCountsOf 分道折算）超预算先削弱细节再删除内容、先旧后新
 * （降级序律）：① results-capped——超帽工具结果逐条截断保头；② texts-capped——
 * 超帽长文本消息（user / assistant 非工具结果）截断保头；③ old-collapsed——
 * 仍超则从最老 toolResult 起整体折叠为占位说明（块数组形在此兜住）；三级
 * （三路同享）耗尽仍超 → ④（**只属溢出兜底路**——批 D·④b）：(i) results-stripped
 * 残余剥离（全量步：对已折叠 toolResult 剥 `arguments` / `meta`，剥后入预算
 * 即停、不进 (ii)）→ 仍超则 (ii) old-texts-collapsed 旧的非工具结果消息自最旧
 * 起逐条折叠占位（素材内首条非载体 user 消息不参与折叠——`source:'compaction'`
 * 载体不计入本判定、照折；入预算即停、未折尾部原样保留；零可折叠对象 = 立即
 * 耗尽）。耗尽仍超 = exhausted 照发（降级素材仍优于拒绝压缩——阈值路 / 手动路
 * 照发三级处置后的素材、溢出路照发四级处置后的素材）。纯函数：不 mutate 入参
 * （克隆替换改写位，未改写消息原引用）。
 *
 * 调用路的 reason 自 service 穿线（fiveStep → runAlgo → runHost → 本函数）；
 * 缺席 = 非溢出路同读（级④不触发）。
 *
 * 预算判据 = token 估算制（批 D·④）：`budgetTokens` 与 `getConfig().materialBudgetTokens`
 * 同制——素材双道计数求和后经 estimateTokensOf 折算一次再比较。逐消息计数只
 * 算一次、折叠循环增量更新总额（原每轮全量重算的 O(n²) 序列化随之消解）。
 */
export function prepareTranscript(
  occluded: readonly ProjectedMessage[],
  budgetTokens: number,
  options: { readonly reason?: CompactionReason } = {},
): { messages: MaterialMessage[]; stage: MaterialStage } {
  const within = (counts: MaterialCounts): boolean => materialTokensOf(counts) <= budgetTokens;
  const baseCounts = occluded.map(materialCountsOf);
  if (within(sumCounts(baseCounts))) return { messages: [...occluded], stage: 'full' };
  // Level 1 工具结果逐条截断保头（string 形——本仓工具结果主形）
  const capped = occluded.map(capToolResult);
  const cappedCounts = capped.map((m, i) => (m === occluded[i] ? baseCounts[i]! : materialCountsOf(m)));
  if (within(sumCounts(cappedCounts))) return { messages: capped, stage: 'results-capped' };
  // Level 2 长文本消息截断保头（user / assistant 非工具结果消息——批 D·④ 新级）
  const trimmed = capped.map(capLongText);
  const trimmedCounts = trimmed.map((m, i) => (m === capped[i] ? cappedCounts[i]! : materialCountsOf(m)));
  const running = sumCounts(trimmedCounts);
  if (within(running)) return { messages: trimmed, stage: 'texts-capped' };
  // Level 3 从最老 toolResult 起整体折叠占位（先旧后新——逐条折叠至达标或耗尽）
  const folded = [...trimmed];
  for (let i = 0; i < folded.length && !within(running); i++) {
    const m = folded[i]!;
    if (m.type !== 'toolResult') continue;
    const omitted = JSON.stringify(m.output, null, 2).length;
    folded[i] = { ...m, output: `[工具结果折叠占位：${m.toolName}，原 ${omitted} 字符]` };
    const after = materialCountsOf(folded[i]!);
    const before = trimmedCounts[i]!;
    running.han += after.han - before.han;
    running.other += after.other - before.other;
  }
  if (within(running)) return { messages: folded, stage: 'old-collapsed' };
  // 级③耗尽（循环走完仍超预算——「至达标即停」不等于全折：级④的启动条件是级③耗尽）。
  // 级④只属溢出兜底路：阈值路 / 手动路的素材本在窗内——三级耗尽 = exhausted 照发
  // 三级处置后的素材（既有形不变：照发优于再折叠）。reason 缺席 = 非溢出路同读。
  if (options.reason !== 'overflow') return { messages: folded, stage: 'exhausted' };
  /**
   * 级④增量账（与级③同形 after − before）：before = 被替换消息的**现行**计数——
   * 级③改写位的现行计数未回写逐消息账（级③循环既有形不动），故就地计量一次
   * （每条至多一次、线性）。
   */
  const swap = (before: MaterialMessage, after: MaterialMessage): void => {
    const b = materialCountsOf(before);
    const a = materialCountsOf(after);
    running.han += a.han - b.han;
    running.other += a.other - b.other;
  };
  // Level 4 (i) 残余剥离（全量步——批 D·④b）：对已折叠（级③之后）的全部 toolResult
  // 剥 arguments / meta 两字段；剥后入预算即停、不进 (ii)
  const material: MaterialMessage[] = [...folded];
  for (let i = 0; i < material.length; i++) {
    const m = material[i]!;
    if (m.type !== 'toolResult') continue;
    const next = stripToolResultResidual(m);
    if (next === m) continue; // 两字段本就不在场——原引用
    swap(m, next);
    material[i] = next;
  }
  if (within(running)) return { messages: material, stage: 'results-stripped' };
  // Level 4 (ii) 旧的非工具结果消息逐条折叠占位（先旧后新——逐条折叠至入预算或耗尽）：
  // 素材内首条非载体 user 消息不参与折叠（素材段的上下文锚；载体不计入本判定、照折；
  // 素材无 user 消息时 findIndex 返 -1——保护句空转）
  const protectedIndex = material.findIndex(isNonCarrierUser);
  for (let i = 0; i < material.length && !within(running); i++) {
    if (i === protectedIndex) continue;
    const m = material[i]!;
    if (m.type === 'toolResult') continue; // toolResult 不属 (ii) 折集（级③ / (i) 已处置）
    const next = collapseTextMessage(m);
    swap(m, next);
    material[i] = next;
  }
  // 零可折叠对象 = 立即耗尽（循环体一次不入、仍超预算）
  return { messages: material, stage: within(running) ? 'old-texts-collapsed' : 'exhausted' };
}

/* ---------------- 摘要提示词（05 §2.1「摘要参数」五段结构） ---------------- */

/**
 * 摘要提示词组装：五段结构（任务概述/关键决策/未竟事项/工具与文件痕迹/下一步
 * 建议）+ 迭代链前次摘要并入 + 目标长度预算行 + 保真纪律行 + 补充指引块
 * （05 §2.2 第 7 条——手动路 instructions 透传位；ZCode buildCompactPrompt
 * 「Additional Instructions:」同构：指引作用于摘要生成、非区间规划）。
 * 对话原文以 JSON 透传（素材降级由调用方先行——service 组装序
 * prepareTranscript → 本函数；complete 通道对素材自行取舍——投影消息形即
 * 对话真身）。素材元素 = MaterialMessage（投影消息，或 prepareTranscript 级④(ii)
 * 的折叠占位消息——批 D·④b；`readonly ProjectedMessage[]` 可直接传入）。
 */
export function buildSummaryPrompt(input: {
  occluded: readonly MaterialMessage[];
  previousSummary: string | null;
  maxChars: number;
  /** 补充指引（手动路 /compact 尾参；缺席/空白 = 不追加块——自动两路恒缺席） */
  instructions?: string;
}): string {
  const transcript = JSON.stringify(input.occluded, null, 2);
  const previous = input.previousSummary
    ? `\n\n## 前次压缩摘要（迭代链——此前历史已并入其中，本摘要须承接不可丢）\n${input.previousSummary}`
    : '';
  // 补充指引块（05 §2.2 第 7 条）：置尾独立段——用户对本次摘要的额外要求，
  // 优先承接；空白视为缺席（尾参 join 后空串 = 无指引）
  const guidance =
    input.instructions !== undefined && input.instructions.trim().length > 0
      ? `\n\n## 补充指引（用户对本次摘要的额外要求——优先承接）\n${input.instructions.trim()}`
      : '';
  return [
    '请将以下对话压缩为一份上下文摘要，供后续轮次代替被压缩的原文使用。',
    `目标长度：不超过 ${input.maxChars} 字符。`,
    `摘要须按五段结构组织：`,
    '1. 任务概述：用户在做什么、目标是什么；',
    '2. 关键决策：已确定的技术/方案决策及其理由；',
    '3. 未竟事项：已开始未完成的工作、待验证的假设；',
    '4. 工具与文件痕迹：已用工具、已读写的关键文件路径与结果要点；',
    '5. 下一步建议：紧接着最该做的事。',
    // 保真纪律（05 §2.1 行为纪律三条之①）：关键精确标识逐字保留——「差不多」
    // 改写破坏后续执行（路径/错误码/行号错一个字符即不可用）
    '保真纪律：摘要须逐字保留关键精确标识——文件路径、错误码与错误文本要点、行号、命令与参数、数字阈值/版本号/配置值；这些内容不得意译、不得改写成相近表述、不得省略。',
    '只输出摘要正文，不要输出其他说明。' + previous + guidance,
    '',
    '## 待压缩对话（投影消息 JSON）',
    transcript,
  ].join('\n');
}

/* ---------------- 冷却判定（防抖三件之一） ---------------- */

/** 冷却判定：距上次成功压缩不足 cooldownMs → true（抑制触发） */
export function inCooldown(lastCompactAt: number | null, nowMs: number, config: CompactionConfig): boolean {
  return lastCompactAt !== null && nowMs - lastCompactAt < config.cooldownMs;
}
