/**
 * 投影：从日志到读模型（05 篇 §3.1 deriveMessages 与模型上下文投影）。
 *
 * 「模型可见即落日志」三条腿的结构腿：deriveMessages 是模型历史的唯一入口，
 * 纯函数 fold——增量缓存与全量重算共用 stepFold 同一转换函数，永不二写。
 *
 * 投影形状 ProjectedMessage 自有定义（结构对齐 pi-ai AgentMessage 联合）——
 * session 不 import llm（02 边表），llm 模块落码时负责与其请求体类型收口适配。
 */
import type { SessionEvent } from '../contracts/index.js';
import type {
  AssistantMessageData,
  ContentBlock,
  ToolCallData,
  ToolResultData,
  UserMessageData,
} from './event-data.js';

/** 投影出的工具调用块（挂在 assistant 消息上——由 tool/call 事件合成） */
export interface ProjectedToolCall {
  readonly type: 'toolCall';
  readonly toolCallId: string;
  readonly toolName: string;
  readonly arguments: string;
}

/**
 * 模型历史投影的消息形状（三态联合）。
 * seq 锚：每型带锚事件 seq（user/assistant = 各自 message 事件 seq；toolResult
 * = tool/result 事件 seq）——遮蔽写者（compaction 等）从消息序映射回事件区间
 * 的唯一通用途径；不带它则写者只能自扫原始流 = 绕投影的第二份账。
 */
export type ProjectedMessage =
  | {
      readonly type: 'user';
      readonly seq: number;
      readonly content: string | readonly ContentBlock[];
      /** 输入归因（原样带出；投影同视 user 的判据 = parseEventSource.treatedAsUser，llm 侧消费） */
      readonly source?: string;
    }
  | {
      readonly type: 'assistant';
      readonly seq: number;
      /** 模型响应内容块（text/thinking——toolCall 不内联） */
      readonly content: readonly ContentBlock[];
      /** 同一响应内发起的工具调用（由 tool/call 事件合成进本消息） */
      readonly toolCalls: readonly ProjectedToolCall[];
      readonly usage?: unknown;
      readonly stopReason?: string;
      /** 失败说明（stopReason=error 终态轮——投影透传，05 §1.1 表注） */
      readonly errorMessage?: string;
    }
  | {
      readonly type: 'toolResult';
      readonly seq: number;
      readonly toolCallId: string;
      readonly toolName: string;
      readonly arguments?: string;
      readonly output: string | readonly ContentBlock[];
      readonly isError: boolean;
      /** 审计位透传（05 §1.1 meta——挖掘 45 轮件 D）：UI 消费面字段，不进模型上下文 */
      readonly meta?: unknown;
    };

/**
 * 投影字符双道计数（批 C·④——05 §3.1「projectedJsonChars 可加性」2026-12-05 批注：
 * 汉字字符数 / 其余字符数两尺，码点制）。阈值兜底换算式 = `ceil(汉字 × 0.6 + 其余 / 4)`
 * （compaction 策略面消费）；原单尺 `chars`（逐消息紧凑 JSON 的 UTF-16 长度和）
 * 维持不动——审计面（区间字符量、CCR 标记行「N 字符」）与持久化兼容继续走单尺。
 */
export interface ProjectedCharCounts {
  /** 汉字字符数（CJK 统一表意文字及扩展区——按 Unicode 码点判） */
  readonly han: number;
  /** 其余字符数（全角标点 / 假名 / 谚文 / ASCII / emoji 等全部非汉字码位） */
  readonly other: number;
}

/** fold 内部状态（open assistant 缓冲 + 未结算 tool/call 配对表 + 字符计数） */
export interface FoldState {
  /** 已折出的投影消息（消息序 = 事件序保真） */
  messages: ProjectedMessage[];
  /**
   * 投影字符计数（05 §3.1 projectedJsonChars 可加性）：逐消息 JSON 长度累加，
   * append 加、遮蔽摘除减——阈值判据（真 token 缺席时的兜底）不重复序列化全投影。
   * 批 C·④ 起本尺只作审计面（区间字符量 / CCR 标记行）；阈值兜底换算改走下方双道。
   */
  chars: number;
  /**
   * 投影字符双道计数（批 C·④——汉字 / 其余两尺，码点制）：与 chars 同一可加律
   * （append 加、遮蔽摘除减），阈值兜底换算源——原单道 chars/4 对纯中文低估约
   * 2.3 倍（判 below 的静默形）。
   */
  hanChars: number;
  otherChars: number;
  /** 当前打开的 assistant 消息缓冲：assistant/message 开缓冲，遇 user/message 或 tool/result 先冲刷 */
  openAssistant: {
    /** 锚事件 seq（assistant/message 事件——投影消息的 seq 来源） */
    seq: number;
    content: readonly ContentBlock[];
    usage?: unknown;
    stopReason?: string;
    errorMessage?: string;
    toolCalls: ProjectedToolCall[];
  } | null;
  /**
   * toolCallId → 调用信息（tool/result 到达时取名字与参数，配对后删除）。
   * seq 锚 = tool/call 事件 seq：applyOcclusion 摘除遮蔽区间时据此清理区间内
   * call 的条目（增量路配对账与全量路预滤同源——死键不残留）。
   */
  pendingCalls: Map<string, { name: string; arguments: string; seq: number }>;
}

/** 新建空 fold 状态（增量缓存的起点；全量 fold 内部同用） */
export function createFoldState(): FoldState {
  return { messages: [], chars: 0, hanChars: 0, otherChars: 0, openAssistant: null, pendingCalls: new Map() };
}

/**
 * 汉字码点判（批 C·④——05 §3.1 批注「CJK 统一表意文字及扩展区入汉字道」）：
 * 基本区 U+4E00–9FFF、扩展 A（3400–4DBF）、扩展 B（20000–2A6DF）、扩展 C–F
 * （2A700–2EBEF 连续）、扩展 I（2EBF0–2EE5F）、扩展 G–H（30000–323AF）、兼容
 * 表意文字（F900–FAFF）与其增补（2F800–2FA1F）。**不入**汉字道：全角标点
 * （3000–303F / FF00–FFEF）、假名（3040–30FF）、谚文（AC00–D7AF 等）——主控补充注
 * （承规范冷读路 CD S19）：全角标点归「其余」道。
 */
function isHanCodePoint(code: number): boolean {
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x20000 && code <= 0x2a6df) ||
    (code >= 0x2a700 && code <= 0x2ebef) ||
    (code >= 0x2ebf0 && code <= 0x2ee5f) ||
    (code >= 0x30000 && code <= 0x323af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0x2f800 && code <= 0x2fa1f)
  );
}

/**
 * 字符串双道计数（码点制——for..of 按码点迭代，emoji 与扩展区汉字的代理对算一码点，
 * 非 UTF-16 单元）。
 */
export function splitCharCounts(text: string): ProjectedCharCounts {
  let han = 0;
  let other = 0;
  for (const ch of text) {
    if (isHanCodePoint(ch.codePointAt(0)!)) han += 1;
    else other += 1;
  }
  return { han, other };
}

/** 逐消息双道计数（计量对象 = 逐消息 JSON 序列化后的字符串——与单尺 chars 同源同尺） */
function messageCharCounts(message: ProjectedMessage): ProjectedCharCounts {
  return splitCharCounts(JSON.stringify(message));
}

/**
 * 单事件步进（就地修改 state）——全量 fold 与增量缓存共用的唯一转换函数。
 * 遮蔽指令事件（携带 surfaceOp 的 compaction/surface 等）不在此处理：全量路
 * 由 deriveMessages 以 occludedSeqs 预滤；增量路由 applyOcclusion 回溯摘除
 * （见下——两路对遮蔽的处置不同但摘除语义单源于 occludedSeqs 的区间定义）。
 */
export function stepFold(state: FoldState, event: SessionEvent): void {
  switch (event.type) {
    case 'user/message': {
      // 遇用户输入先冲刷打开中的 assistant（消息序保真：assistant 在 user 前）
      flushAssistant(state);
      const data = event.data as UserMessageData;
      pushMessage(state, {
        type: 'user',
        seq: event.seq,
        content: data.content,
        ...(data.source !== undefined ? { source: data.source } : {}),
      });
      return;
    }
    case 'assistant/message': {
      // 同一 turn 内多条 assistant/message：先冲刷上一条（罕见，容错处理）
      flushAssistant(state);
      const data = event.data as AssistantMessageData;
      state.openAssistant = {
        seq: event.seq,
        content: data.content,
        usage: data.usage,
        stopReason: data.stopReason,
        ...(data.errorMessage !== undefined ? { errorMessage: data.errorMessage } : {}),
        toolCalls: [],
      };
      return;
    }
    case 'tool/call': {
      const data = event.data as ToolCallData;
      // 工具调用归属同响应的 assistant 消息；若无打开缓冲（日志残缺），补一个空缓冲兜底
      if (!state.openAssistant) {
        state.openAssistant = { seq: event.seq, content: [], toolCalls: [] };
      }
      state.openAssistant.toolCalls.push({
        type: 'toolCall',
        toolCallId: data.toolCallId,
        toolName: data.name,
        arguments: data.arguments,
      });
      state.pendingCalls.set(data.toolCallId, { name: data.name, arguments: data.arguments, seq: event.seq });
      return;
    }
    case 'tool/result': {
      // 工具结果消息排在 assistant（含其全部 toolCall 块）之后
      flushAssistant(state);
      const data = event.data as ToolResultData;
      const call = state.pendingCalls.get(data.toolCallId);
      state.pendingCalls.delete(data.toolCallId);
      pushMessage(state, {
        type: 'toolResult',
        seq: event.seq,
        toolCallId: data.toolCallId,
        toolName: call?.name ?? '',
        ...(call ? { arguments: call.arguments } : {}),
        output: data.content,
        isError: data.error !== undefined,
        // 审计位透传（挖掘 45 轮件 D——缺席不带：旧日志零伪值）
        ...(data.meta !== undefined ? { meta: data.meta } : {}),
      });
      return;
    }
    default:
      // turn 边界 / request/header / todo/write / log-only 全部不产出消息：
      // todo/write 的模型可见性走「跨 turn 每轮注入当前全表」通道（04 篇），
      // 此处落日志供 UI 投影与注入器读取。
      return;
  }
}

/** 折出消息入 state（chars 同步累加——可加性的写入点；双道同笔累加） */
function pushMessage(state: FoldState, message: ProjectedMessage): void {
  state.messages.push(message);
  state.chars += JSON.stringify(message).length;
  const counts = messageCharCounts(message);
  state.hanChars += counts.han;
  state.otherChars += counts.other;
}

/** 冲刷打开中的 assistant 缓冲为一条投影消息（无缓冲则无事发生） */
function flushAssistant(state: FoldState): void {
  if (!state.openAssistant) {
    return;
  }
  const buf = state.openAssistant;
  pushMessage(state, {
    type: 'assistant',
    seq: buf.seq,
    content: buf.content,
    toolCalls: [...buf.toolCalls],
    usage: buf.usage,
    stopReason: buf.stopReason,
    ...(buf.errorMessage !== undefined ? { errorMessage: buf.errorMessage } : {}),
  });
  state.openAssistant = null;
}

/**
 * 投影快照发布：拷贝 state.messages + 把 pending assistant 缓冲折成消息
 * **追加进拷贝**——活态零改动（缓冲继续接收迟到 tool/call，下次推进自然冲刷
 * 进活数组）。返回独立新数组，调用方可安全持有。
 */
export function snapshotProjection(state: FoldState): ProjectedMessage[] {
  const snapshot = [...state.messages];
  if (state.openAssistant) {
    const buf = state.openAssistant;
    snapshot.push({
      type: 'assistant',
      seq: buf.seq,
      content: buf.content,
      toolCalls: [...buf.toolCalls],
      usage: buf.usage,
      stopReason: buf.stopReason,
      ...(buf.errorMessage !== undefined ? { errorMessage: buf.errorMessage } : {}),
    });
  }
  return snapshot;
}

/**
 * 增量遮蔽摘除（05 §3.1「append 加、遮蔽减」的减法腿）：surfaceOp 指令事件
 * append 后对活体 FoldState 的回溯处置——摘除 messages 中 seq ∈ [start,end]
 * 的消息并回退 chars（单尺与双道同笔回退——与 pushMessage 同一把尺）；
 * pendingCalls / openAssistant 中锚在区间内的一并清理
 * （边缘纪律保证遮蔽只落已闭合 turn，活缓冲理应为空——防御性自足）。
 * 摘除消息的 chars 回退用同式 JSON.stringify——与 pushMessage 同一把尺。
 */
export function applyOcclusion(state: FoldState, op: { start: number; end: number }): void {
  const inRange = (seq: number) => seq >= op.start && seq <= op.end;
  if (state.messages.length > 0) {
    const kept: ProjectedMessage[] = [];
    for (const message of state.messages) {
      if (inRange(message.seq)) {
        state.chars -= JSON.stringify(message).length;
        const counts = messageCharCounts(message);
        state.hanChars -= counts.han;
        state.otherChars -= counts.other;
      } else {
        kept.push(message);
      }
    }
    state.messages = kept;
  }
  if (state.openAssistant && inRange(state.openAssistant.seq)) {
    state.openAssistant = null;
  }
  // pendingCalls 条目按 seq 锚摘除（2026-10-04 翻档：原「fold 内部无账、死键
  // 残留无害」判语不再成立——恢复协议遮蔽预滤落地后，区间外迟到同 id 的
  // tool/result 会消费死键取到 name，与全量路（预滤 call 后无条目兜底 ''）
  // 两路漂移；摘除即恢复两路同源不变式）。
  for (const [id, call] of state.pendingCalls) {
    if (inRange(call.seq)) {
      state.pendingCalls.delete(id);
    }
  }
}

/** 计算被遮蔽的 seq 集合：遍历所有 surfaceOp 的 [start,end] 区间取并集 */
export function occludedSeqs(events: readonly SessionEvent[]): Set<number> {
  const occluded = new Set<number>();
  for (const event of events) {
    if (event.surfaceOp) {
      for (let seq = event.surfaceOp.start; seq <= event.surfaceOp.end; seq++) {
        occluded.add(seq);
      }
    }
  }
  return occluded;
}

/**
 * 模型历史投影（05 §3.1）：日志减被遮蔽节点后 fold 出 ProjectedMessage 序列。
 * 纯函数——同输入同输出；未配对的 tool/call（正常路径不存在——恢复协议保证
 * 闭合）容错丢弃：其 toolCall 块保留在 assistant 消息内，但不产出悬空 toolResult。
 */
export function deriveMessages(events: readonly SessionEvent[]): ProjectedMessage[] {
  const occluded = occludedSeqs(events);
  const state = createFoldState();
  for (const event of events) {
    if (!occluded.has(event.seq)) {
      stepFold(state, event);
    }
  }
  flushAssistant(state);
  return state.messages;
}

/** 投影字符数（审计面读出——FoldState.chars 单尺；批 C·④ 起阈值兜底改走双道） */
export function projectedJsonChars(state: FoldState): number {
  return state.chars;
}

/** 投影字符双道读面（批 C·④——阈值兜底判据的查询面：FoldState 两尺的只读读出） */
export function projectedCharCountsOf(state: FoldState): ProjectedCharCounts {
  return { han: state.hanChars, other: state.otherChars };
}

/** 末条可见 assistant 回复摘要（04 §2 L86 ④ 2026-12-14 批续写链拼接单源） */
export interface AssistantReplySummary {
  /** 拼接后的全部 text 块纯文本（thinking 不入产物；零 text 块时为空串 ''） */
  readonly text: string;
  /** 是否含至少 1 个 text 块（区分「空 text 块形」与「零 text 块纯思考/工具轮」——07 §5 定形注④） */
  readonly hadText: boolean;
}

/**
 * 末条可见 assistant 回复（04 §2 L86 ④ 2026-12-14 批续写链拼接律单源）：
 * 基于 durable 事件流减去 `occludedSeqs(events)`（自动排除瞬态/刷新重试失败尾遮蔽与 overflow 压缩遮蔽），
 * 在 `event.seq >= sinceSeq` 范围内按正序追踪最后一条 assistant 回复：
 * - 未遮蔽 `user/message`：`source === 'length-continuation'` 置起续写链位；其余（真用户/摘要/他源）清链；
 * - 未遮蔽 `tool/result`：清链（工具批衔接新轮，不与残缺前文拼接）；
 * - 未遮蔽 `assistant/message`：在续写链中则拼接 text 块并取 `hadText` 并集，否则开启新链。
 * 无任何满足条件的未遮蔽 `assistant/message` 时返回 `undefined`。
 */
export function lastAssistantReplyOf(
  events: readonly SessionEvent[],
  options?: { readonly sinceSeq?: number },
): AssistantReplySummary | undefined {
  const occluded = occludedSeqs(events);
  const sinceSeq = options?.sinceSeq ?? 0;
  let result: AssistantReplySummary | undefined;
  let chainText = '';
  let chainHadText = false;
  let pendingContinuation = false;

  for (const event of events) {
    if (event.seq < sinceSeq || occluded.has(event.seq)) continue;
    if (event.type === 'user/message') {
      const source = (event.data as { source?: unknown } | null)?.source;
      if (source === 'length-continuation' && result !== undefined) {
        pendingContinuation = true;
      } else {
        pendingContinuation = false;
        chainText = '';
        chainHadText = false;
      }
      continue;
    }
    if (event.type === 'tool/result') {
      pendingContinuation = false;
      chainText = '';
      chainHadText = false;
      continue;
    }
    if (event.type !== 'assistant/message') continue;
    const content = (event.data as { content?: unknown } | null)?.content;
    let chunk = '';
    let hasTextBlock = false;
    if (typeof content === 'string') {
      hasTextBlock = true;
      chunk = content;
    } else if (Array.isArray(content)) {
      for (const block of content) {
        if (block !== null && typeof block === 'object' && (block as { type?: unknown }).type === 'text') {
          hasTextBlock = true;
          const t = (block as { text?: unknown }).text;
          if (typeof t === 'string') chunk += t;
        }
      }
    }
    if (pendingContinuation) {
      pendingContinuation = false;
      chainText += chunk;
      chainHadText = chainHadText || hasTextBlock;
    } else {
      chainText = chunk;
      chainHadText = hasTextBlock;
    }
    result = { text: chainText, hadText: chainHadText };
  }
  return result;
}
