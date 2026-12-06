/**
 * compaction 策略面（05 §2.1——纯函数，无副作用无 I/O）。
 *
 * 持五件策略：阈值判定（真 token 主判、投影字符兜底）、区间规划（head 保首个
 * 完整 turn / tail 保末 tailKeep 条 / 最小条数保护）、摘要预算（产物字符制；
 * 素材预算 token 估算制——批 D·④）、迭代链前次摘要提取、摘要提示词组装（五段结构）。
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

/**
 * 阈值判定：真 token 计量主判，投影字符数仅作无真值时的保守兜底（估算换算
 * estimateTokensOf——汉字 / 其余分道；换算不稳定，真值可用时不猜）。
 * 返回 fire（是否触发）+ basis 三件（阈值路落 compaction/start 的判据快照）。
 *
 * 真值比较量 = **在窗四桶全和**（05 篇 §2.1 阈值段 2026-12-05 批注【批 A·①】——
 * 调用方以契约面 `inWindowTokensOf` 求和后传入；修前只比 `input` 单桶：pi-ai
 * 归一化后 input 不含缓存两桶，缓存命中越高判阈看到的数越小、100% 命中时
 * input = 0——「底栏满格仍不触发」即此缝）。判据式 `在窗全和 / 生效窗口 ≥
 * thresholdRatio`——原始窗口比，与呈现的百分比换算（12K 基线剩余率）分账：
 * 同已用值、同窗口值，百分比不进判阈（主控裁定注读法甲）。
 */
export function evaluateThreshold(input: {
  /** 主 loop 真 token 笔——在窗四桶全和（null = 无真值——兜底路） */
  usageTokens: number | null;
  /** 模型上下文窗口真值（缺省 fallbackWindowTokens） */
  contextWindow?: number;
  /** 投影字符双道计数（log.projectedCharCounts()——兜底路换算源；批 C·④ 分道） */
  projectedChars: ProjectedCharCounts;
  config: CompactionConfig;
}): (ThresholdBasis & { fire: boolean }) | null {
  // 无真值且投影为零（空会话）——无从判阈，null = 不触发也无判据可记
  if (input.usageTokens === null && input.projectedChars.han === 0 && input.projectedChars.other === 0) return null;
  const effectiveWindow = input.contextWindow ?? input.config.fallbackWindowTokens;
  if (effectiveWindow <= 0) return null; // 防御：非正窗口无从比较
  // 真值可用时不猜——估算仅兜底（汉字 × 0.6 + 其余 / 4——批 C·④ 分道换算）
  const estTokens = input.usageTokens !== null ? input.usageTokens : estimateTokensOf(input.projectedChars);
  return {
    basis: input.usageTokens !== null ? 'usage' : 'estimate',
    estTokens,
    effectiveWindow,
    fire: estTokens / effectiveWindow >= input.config.thresholdRatio,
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

/* ---------------- 区间规划（05 §2.1「区间规划三则」+ 边缘纪律） ---------------- */

/**
 * 区间规划：在合法跨度（终点 ≤ 最近完整 turn 边界；起点对齐 turn 边界）内按
 * 三则细化——head 保首个完整 turn（任务锚；切点须 turn/start 对齐——正门对齐
 * 律的结构推论）、tail 保末 tailKeep 条、最小条数保护（head+tail 之外中段
 * ≥ 1 条放不下即不压）。
 *
 * 返回 null = 诚实无操作（区间不足/日志无闭合 turn/骨架不规则）；规划输入
 * 须为互斥锁内新投影（service 全局串行队列保证——排队等待期间他路压缩可能
 * 已改写投影，规划与落账同账零迟滞窗）。
 */
export function planSegment(input: {
  events: readonly SessionEvent[];
  messages: readonly ProjectedMessage[];
  tailKeep: number;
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
  // tail 锚：末 tailKeep 条的首条消息 seq——遮蔽不得侵入。锚落工具结果消息时
  // 「锚 seq − 1」含 call 缺 result（切配对）——终点规范化沿候选格回退到锚之前
  // 最近的非工具结果消息之前（配对两侧同在区间外；tail 多保不少保——下限律）
  const tailAnchor = messages[messages.length - tailKeep]!.seq;
  const end = normalizeSegmentEnd(Math.min(boundary, tailAnchor - 1), events, messages);
  if (end === null) return null; // tail 界之下再无配对完整位——诚实无合法段
  // 起点两形：既有压缩 → 紧接上次压缩遮蔽终点（正门对齐律第三形——连续压缩
  // 切点，不论该位置事件类型）；无压缩 → head 保首个完整 turn（首个 turn/end
  // + 1，该位即 turn 单元首位；无 turn 骨架的裸消息流诚实跳过）。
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
  let start: number;
  if (lastOcclusionEnd >= 0) {
    start = lastOcclusionEnd + 1;
  } else {
    if (firstTurnEnd < 0) return null; // 防御（boundary ≥ 0 已保证存在——死码注明不删）
    // 起点对齐 turn 单元边界（05 §2.1 边缘纪律 5）：首 turn/end 后一位即次
    // turn 单元首位——真实 driver 形该位是随 turn 的 user/message〔提交先落
    // 消息后起 turn〕、合成形是 turn/start，两者皆完整 turn 单元首位。原
    // 「该位置须是 turn/start」系合成形状的过强表述，真实日志形下永假（阈值
    // 路生产从未可规划——U4-3 装配批 e2e 抓获勘正）
    start = firstTurnEnd + 1;
  }
  // 起点推进（不动点循环）：越过起点位的遮蔽载体链（载体是结构指令事件非
  // turn 体、永不可被遮——连续压缩紧邻前指令载体的形态）、紧随其后的非 turn 体
  // 事件尾（05 §2.1 边缘纪律段 2026-12-05 第五形批注②及其「非 turn 体事件」勘正：
  // 零笔 llm/usage / 压缩骨架 / retry 终态事实 / 摘要载体 / 轮间落下的会话档位 /
  // 通知 / 停靠词——皆不属任何 durable turn；原只越 surface 后一位的 compaction/end
  // 〔第四形〕是本规则的特例）与一切含起点的遮蔽区间（正门防嵌套/不二次遮蔽拒
  // 相交区间——起点落在既有区间内的规划案必被正门拒写）。两形交替推进至不再
  // 移动。原实现只跳载体链不查区间含入——retry 蒙布把前沿后首位吞进区间时起点
  // 被推到蒙布后，遮蔽前区段整段搁浅（本役修复主笔之一）。
  // 非 turn 体事件尾越过的缘由：① 码面冷读甲路收尾须修 F4——溢出腿在 retry 载体与
  // 续入轮之间写入自救块（或失败闭段对），修前起点越过载体后停在块首的 llm/usage /
  // compaction/start 位，正门四形皆不满足，溢出自救之后的压缩链恒败；② 同路收尾二轮
  // 须修 F5——结算链写 `turn/end → compaction/skip → llm/usage`，其后闲态落下的
  // 宿主事件（轮间换模型的 session/model 等）在下一 turn 单元首位之前，只越过
  // 「结构事件」四类时起点停在该位、五形皆不满足且由日志结构固定（会话恒不可压）。
  // turn 体事件（request/header 等）不越过——落位于此仍由正门裁决
  let cursor = start;
  let moved = true;
  while (moved) {
    moved = false;
    while (cursor < events.length && (events[cursor]!.surfaceOp !== undefined || isInterTurnEvent(events[cursor]!))) {
      cursor += 1;
      moved = true;
    }
    for (const event of events) {
      const op = event.surfaceOp;
      if (op !== undefined && cursor >= op.start && cursor <= op.end) {
        cursor = op.end + 1;
        moved = true;
      }
    }
  }
  if (cursor >= events.length || cursor > end) return null; // 推进越界/中段空（tail 窗已压到头）
  start = cursor;
  // 防嵌套律的规划面推论（并集避让）：区间须整段避开一切既有遮蔽——不仅
  // 载体 seq 本身，还有遮蔽区间本体（原实现只避载体位；起点收了终点不收，
  // 会在 retry 蒙布中段产生相交区间——正门「不二次遮蔽」校验拒写）。
  // 终点收在起点之后最近的「遮蔽区间起点/载体 seq」之前；前次摘要载体恰
  // 在起点之前的天然并入区间（迭代链承接面）。
  // 「被插入块劈开的配对」的规划面让位（05 §2.1 边缘纪律段 2026-12-05 批注——码面
  // 冷读乙路收尾 C1）：压缩块落账落在某组 tool/call 与 tool/result 之间（在飞期
  // 落账形——落账静默期律落码后宿主装配下不再新产；本条是既有日志的自愈与无忙
  // 判定形的兜底）时，该配对的 assistant(toolUse) 位成为起点——终点既出不了事件级
  // 禁区、又越不过插入块（禁界 = 其 surface 位）→ 修前恒无合法段、三路永不可压。
  // 让位：起点到首个禁界之间无合法终点、且该禁界是落在配对禁区之内的遮蔽载体 →
  // 该 turn 单元余部永不遮蔽（劈开点之后到该 turn 的 turn/end），起点推进到其后
  // turn 单元首位（先越该 turn/end，再越非 turn 体事件尾），以新起点重算禁界与终点；
  // 仍无合法段 = 诚实无合法段
  for (;;) {
    let forbidAbove = Infinity;
    let firstCarrier: number | undefined; // 起点之后首个遮蔽载体位（事件自身携 surfaceOp）
    for (const event of events) {
      const op = event.surfaceOp;
      if (op === undefined) continue;
      if (op.start > start) forbidAbove = Math.min(forbidAbove, op.start);
      if (event.seq > start) {
        forbidAbove = Math.min(forbidAbove, event.seq);
        if (firstCarrier === undefined) firstCarrier = event.seq;
      }
    }
    // 收口后同过终点规范化——收口位可能落在配对禁区（前次压缩的载体事件落在
    // 某组 call 与 result 之间时须连退两步）：合法性唯一取事件级禁区，落禁区
    // 即沿候选格向下取首个合法位；候选格取尽 = 诚实无合法段
    const effectiveEnd = normalizeSegmentEnd(Math.min(end, forbidAbove - 1), events, messages);
    if (effectiveEnd !== null && start <= effectiveEnd) {
      // 区间内投影消息与字符量（字符尺与 fold.chars 同源：逐消息 JSON 长度和）
      const result = planFromRange(start, effectiveEnd, messages);
      if (result.occludedMessages < 1) return null; // 防御：区间内无投影消息（纯骨架区间不值得压）
      return result;
    }
    const yielded = firstCarrier === undefined ? undefined : headAfterSplitTurn(events, firstCarrier);
    if (yielded === undefined || yielded >= events.length || yielded > end) return null;
    start = yielded;
  }
}

/**
 * 被插入块劈开的配对的让位位：载体 seq 落在某配对禁区之内（其前一位仍在
 * 「assistant 消息 → 末条 tool/result」禁区里）时，返回其所在 turn 的 turn/end
 * 之后、非 turn 体事件尾之后的首个事件位；不属该形 / 该 turn 尚未闭合 = undefined。
 */
function headAfterSplitTurn(events: readonly SessionEvent[], carrierSeq: number): number | undefined {
  if (!endCutsToolPairing(carrierSeq - 1, events)) return undefined;
  let cursor = -1;
  for (const event of events) {
    if (event.seq > carrierSeq && event.type === 'turn/end') {
      cursor = event.seq + 1;
      break;
    }
  }
  if (cursor < 0) return undefined;
  while (cursor < events.length && (events[cursor]!.surfaceOp !== undefined || isInterTurnEvent(events[cursor]!))) {
    cursor += 1;
  }
  return cursor;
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
