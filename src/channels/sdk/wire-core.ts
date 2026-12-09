/**
 * SDK 线协议核心（03 篇 §10.6 线协议七原则的运转件——批 13b-2）。
 *
 * 架构位：单连接状态机。请求面六动词受理（hello 版本握手/游标重放、prompt
 * admit+受理、interrupt、decide、getEntries、sessions）+ 活体事件外推腿
 * （delta 剥快照的订阅侧过滤 + durable 水位 seq 指派）+ 心跳装配面（静默
 * 填充式——tick 由宿主定时驱动，件内零自驱时钟）+ 出站有界队列背压（⑦）。
 *
 * **依赖全注入**（channels 边表律——conversation/session/persist 面一律经
 * 装配桥注入回调，FetchProjection 先例同款）：本件只吃契约类型与注入面，
 * 传输归宿主 serve（13c stdio）/core:sdk 件（13e HTTP+SSE）——`sink` 抽象
 * 单点承接，两传输同律吃本核，零第二套。
 *
 * **衔接序与同步读面**（05 §3.5 衔接序①②③）：注入读面全同步 ⇒ 订阅 =
 * 「先快照高水位→重放至快照→replay-end→挂活体监听」在单同步事务内原子
 * 完成——活体缓冲窗不存在（快照后事件只走直播段，零跨段重复零丢失——
 * 双轨律按构造成立）。13e 已收官仍为同步桥读面（衔接序①②③按构造零
 * 丢失——终形）；活体缓冲随异步 durable 读面真实需求再启窗，届时仅扩
 * 本件订阅相位机不改协议词汇。
 */
import type { AgentEvent } from '../../agent/index.js';
import type { ApprovalAskAnswer, ApprovalDecisionPayload, RetryProbe } from '../../contracts/index.js';
import { admitContentKey, admitMessage } from './admit.js';
import { validateAfterCursor } from './cursor.js';
import {
  SDK_PROTOCOL_VERSION,
  type SdkCapabilities,
  type SdkDurableEntry,
  type SdkPromptImage,
  type SdkRequest,
  type SdkSessionSummary,
  type SdkWireFrame,
} from './protocol.js';

/**
 * hello 帧能力位附件（B2——03 §10.6：两发射位共用的单源拼装——deps
 * capabilitiesOf 在场即携快照；异常 fail-open 帧不携位〔公告是增强面非
 * 正确性面〕；缺席 undefined 键不落——旧形零漂移）。
 */
function capabilitiesAttachmentOf(
  source: (() => SdkCapabilities) | undefined,
): { capabilities: SdkCapabilities } | Record<string, never> {
  if (source === undefined) return {};
  try {
    return { capabilities: source() };
  } catch {
    return {};
  }
}

/** 会话状态三档（prompt 受理门 + hello 订阅门共用判据——装配桥映射真源） */
export type SdkSessionState = 'open' | 'closed' | 'missing';

/** durable 读面分页（queryEntries 注入面载荷——窗口 (since, 高水位] 投影） */
export interface SdkDurablePage {
  entries: SdkDurableEntry[];
  /** 分页续读游标（05 §3.4——缺席 = 已跟尽） */
  nextCursor?: string;
}

/** prompt 受理注入面载荷（fresh 档唯一写路径——admit 判定在核内先决）。
 * images 选填 = 粘贴图族（剪贴板附件批 03 §10.4 ①）：原形透传同一 host
 * 受理漏斗（与 webui submit 同漏斗——受理执法/落盘铸块在 host，线侧零实现） */
export interface SdkSubmitInput {
  sessionId?: string;
  content: string;
  messageId: string;
  images?: readonly SdkPromptImage[];
}

/** prompt 受理结果（sessionId 缺席新建时由桥落定回示——调用方以此获会话句柄） */
export interface SdkSubmitOutcome {
  sessionId: string;
  /** 驱动侧单源路由观察（在飞 run 时的并发路由结果——缺席 = 新开轮） */
  routedChannel?: 'steer' | 'followUp';
}

/**
 * 出站传输 sink 抽象（单点承接两传输）。`write` 返回 false = 传输面暂不可写
 * （背压）——帧入有界队列待 {@link SdkWireCore.drain}（宿主 writable 时调用）。
 */
export interface SdkOutboundSink {
  write(frame: SdkWireFrame): boolean;
}

/** 注入面全集（装配桥 13c/13e 实装——channels 边表律的执法位） */
export interface SdkWireDeps {
  sink: SdkOutboundSink;
  /** prompt 受理（fresh 档唯一写路径） */
  submitPrompt(input: SdkSubmitInput): SdkSubmitOutcome;
  /** durable dedupeKey 查面（跨重启幂等腿——durable 即真相，05 §3.5 第二腿） */
  lookupDedupeKey(sessionId: string, messageId: string): string | undefined;
  /** 打断在飞 run（受理经事件流可观察——无应答帧） */
  interruptSession(sessionId: string): void;
  /** durable 平铺投影读面（(since, 高水位] 窗口——与重放同源） */
  queryEntries(sessionId: string, since: number, cursor?: string): SdkDurablePage;
  /** 会话清单 */
  listSessions(): SdkSessionSummary[];
  /** 会话全量计数（B2 截断披露单源——与 listSessions 窗分立；必填 fail-loud，
   * 缺注入编译期红；webui 注入窄面 countSessions 同族词面独立律） */
  countSessions(): number;
  /** 会话高水位（= 内存日志长度；missing 会话 = undefined） */
  highWaterOf(sessionId: string): number | undefined;
  /** 会话状态三档 */
  sessionStateOf(sessionId: string): SdkSessionState;
  /** 驱动重试只读小面（心跳 retry 阶段唯一线面出口——04 §2 零新事件型） */
  retryProbeOf(sessionId: string): RetryProbe | null;
  /**
   * 审批应答（跨入口竞速回执——unknown 归 superseded，由 13b-3 后端实装）。
   * B1（04 §9）：decision 伴行袋（approve 伴 updatedInput / always 伴
   * suggestionIndex）随答案透传 answerer 链；reject/cancel 伴行 = schema
   * 层拒整个 decide 请求（schema.ts 三消费位同判——本面不重复执法）。
   */
  decideApproval(
    approvalId: string,
    answer: ApprovalAskAnswer,
    note?: string,
    decision?: ApprovalDecisionPayload,
  ): 'applied' | 'superseded';
  /** 订阅受理钩（未决 ask 全量重推位——13b-3 挂；重连补推语义） */
  onSubscribed?(sessionId: string): void;
  /** 过载断连钩（SDK_OVERLOADED 已尽力直写后调用——宿主关传输） */
  onOverload?(retryAfterMs: number): void;
  /**
   * 能力公告供源（B2——03 §10.6 hello 能力公告位）：在场 = 每个 hello 帧
   * 携 capabilities 快照（连接级/订阅级两发射位同蒙——断线重连即重取）；
   * 缺席 = hello 帧不携位（旧形零漂移——C-4 加法不 bump 语义的落码面）。
   * 异常 = 帧不携位 + 队列诊断（公告是增强面非正确性面——fail-open）。
   */
  capabilitiesOf?: () => SdkCapabilities;
}

/** 构造选项（时钟/节拍/背压参全注入——测试确定性） */
export interface SdkWireOptions {
  /** 假钟注入位（心跳 elapsedMs/stageElapsedMs 与静默判据的时源） */
  now?: () => number;
  /** 心跳静默阈值（毫秒——会话级最近一帧距今超阈即 tick 补拍） */
  heartbeatIntervalMs?: number;
  /** 出站有界队列容量（⑦ 背压——溢出先丢纯活体帧、线控帧不可丢则断连） */
  queueCap?: number;
  /** SDK_OVERLOADED 载荷 retryAfterMs */
  overloadRetryAfterMs?: number;
  /**
   * 连接级缺省 noDelta 初值（07 §5 --no-delta：serve 收旗标为宿主侧立场
   * 缺省——连接级 hello 显式携值胜出、缺席承本缺省）
   */
  initialConnectionNoDelta?: boolean;
  /**
   * 核内增量投影开关（05 §3.5 第三腿——通道核外推腿剥快照转 delta；03 §10.6
   * 2026-12-02「ACP 续接与直播数据面码面勘正批」乙）。缺省开：单订阅核（serve
   * stdio / MCP / ACP）在 {@link SdkWireCore.pushEvent} 按会话订阅态投影。一核
   * 多流的 HTTP 面须显式关掉——由扇出位给每条流各挂一个 {@link createDeltaProjector}
   * 逐流投影（中途接入的流首帧 = 到此为止的全文）。核内与扇出位不得双重投影：
   * 核内剥过的增量到扇出位不再是前缀延伸，会被判零增量静默。
   */
  projectDelta?: boolean;
  /**
   * 幂等账条目帽（④ 幂等 admit 定形注——03 §10.6 sdk-wire#2）：admit 已知
   * 键账（按全连接内层条目合计计）与 messageId→sessionId 反查账（按条目直计）
   * 各设帽，插满后续插即 FIFO 淘汰本账最旧。缺省
   * {@link DEFAULT_ADMIT_ACCOUNT_CAP}；测试确定性注入位，不进 env 面。
   */
  admitAccountCap?: number;
}

/** 订阅相位（同步读面下 attaching/replaying 在单事务内瞬过——13e 异步腿扩用） */
type SubPhase = 'live' | 'closed';

/** 幂等账帽缺省（④ 定形注——03 §10.6：daemon 单核 / stdio / MCP 长连下连接级账有界） */
const DEFAULT_ADMIT_ACCOUNT_CAP = 4_096;

/**
 * 流增量投影器（05 §3.5 第三腿——通道核外推腿剥快照转 delta；03 §10.6 2026-12-02
 * 「ACP 续接与直播数据面码面勘正批」乙）。
 *
 * 输入活体事件、返回线面事件。助手 `message_update` 的 partial 是累计快照
 * （stream.ts 就地替换律），本投影器按「块序号 + 块型（text / thinking）」记各块
 * 已发文本，只让 text / thinking 块携增量：
 * - 同型且新快照以上一快照为前缀 → 外推后缀；
 * - 异型（同下标换块型）→ 视同新块全量外推；
 * - 同型而非前缀延伸（终值重赋、中段改写——openai-responses 腿收尾即重赋整块）
 *   → 零增量静默、不重发（追加语义下重发只会再造重复前缀），账移到新快照；
 * - 非 text / thinking 块原样；thinking 块的签名位等非文本字段随增量块保留；
 * - 空增量帧照发（发不发由调用方决定）。
 * 清账：`message_start`（助手）/ `message_end`（助手），并以 `agent_start` /
 * `agent_end` 兜底。
 *
 * **产出新对象，不原地修改入参**：助手 `message_update` 一律返回新 event / 新 partial /
 * 新内容块（含全量外推的首帧）——活体层的 partial 与块对象被模型适配器累加器原地
 * 扩写，背压期暂存在出站队列里的旧帧若仍指向它们，会被连带改写成后续全文。该对象
 * 同时被落库正文与同帧的后序消费位（TUI / webui、HTTP 面的其它流）共用。
 * 其余事件与非助手 / 非数组 content 的 `message_update` 原样返回（同一引用）。
 */
export interface DeltaProjector {
  (event: AgentEvent): AgentEvent;
  /** 清账（订阅由 noDelta 翻回 delta 等需要重来一副账的时刻） */
  reset(): void;
}

/** 造一枚流增量投影器（每条流 / 每个订阅各一枚——账不共享） */
export function createDeltaProjector(): DeltaProjector {
  interface Sent {
    type: 'text' | 'thinking';
    text: string;
  }
  const sent = new Map<number, Sent>();
  /** 推进该下标的账并返回增量 */
  const advance = (index: number, type: Sent['type'], text: string): string => {
    const prev = sent.get(index);
    let delta: string;
    if (prev === undefined || prev.type !== type) delta = text;
    else if (text.startsWith(prev.text)) delta = text.slice(prev.text.length);
    else delta = ''; // 非前缀延伸——静默，终值由 message_end 校正
    if (prev === undefined || prev.type !== type || prev.text !== text) sent.set(index, { type, text });
    return delta;
  };
  function project(event: AgentEvent): AgentEvent {
    switch (event.type) {
      case 'agent_start':
      case 'agent_end':
        sent.clear(); // run 边界兜底清账（异常路径漏 message_end 时旧账不滞留到下一轮）
        return event;
      case 'message_start':
        if (event.role === 'assistant') sent.clear();
        return event;
      case 'message_end':
        if ((event.message as { role?: unknown }).role === 'assistant') sent.clear();
        return event;
      case 'message_update': {
        if (event.role !== 'assistant') return event;
        const content = event.partial.content as unknown;
        if (!Array.isArray(content)) return event;
        // 槽清理：content 收缩即删越界旧槽（真实流只增不缩——零成本防御）
        for (const index of sent.keys()) if (index >= content.length) sent.delete(index);
        const blocks: unknown[] = [];
        // 恒产出新对象（含全量外推的首帧与空增量帧）：活体层的块对象被模型适配器累加器
        // 原地扩写——交出原引用时，背压期暂存在出站队列里的旧帧会被连带改写成后续全文
        // （拼接出重复文本）。非文本块原样（toolCall 等不在本投影器的改写面）
        content.forEach((block, index) => {
          const b = block as Record<string, unknown>;
          if (b.type === 'text' && typeof b.text === 'string') {
            blocks.push({ ...b, text: advance(index, 'text', b.text) });
          } else if (b.type === 'thinking' && typeof b.thinking === 'string') {
            blocks.push({ ...b, thinking: advance(index, 'thinking', b.thinking) });
          } else {
            sent.delete(index); // 该下标不是文本块——旧槽作废
            blocks.push(block);
          }
        });
        return { ...event, partial: { ...event.partial, content: blocks } } as unknown as AgentEvent;
      }
      default:
        return event;
    }
  }
  project.reset = (): void => {
    sent.clear();
  };
  return project;
}

/** 单会话订阅态（活体外推 + 心跳推导账） */
interface SubState {
  noDelta: boolean;
  phase: SubPhase;
  /** run 态（agent_start/end 推导——心跳 runState 源） */
  running: boolean;
  runStartAt: number;
  /** 上一 run 尾值 elapsed（agent_end 落定；idle 态回显） */
  lastElapsedMs: number;
  /** 当前阶段（message_*→thinking；tool_execution_start→tool；end 间 null；迟到入订/并行段收口后 update 就地回立——见 trackHeartbeat update case 注） */
  stage: { type: 'thinking' } | { type: 'tool'; name: string; sinceMs: number } | null;
  /**
   * 工具名台账（toolCallId → 工具名——tool_execution_start 落账；进度帧回查立
   * 阶段的供名面。update 载荷只携 toolCallId 不携名，名真源在 start）。跨 run
   * 的 call id 不复用（驱动侧单调新 id），agent_start 清账保界（单 run 内有界
   * ——04 §2 批调用数上限天然封顶）。
   */
  toolNames: Map<string, string>;
  /** 该会话最近一帧写出时刻（心跳静默判据——任何携会话帧都刷新） */
  lastFrameAt: number;
  /** 增量投影账（05 §3.5 第三腿——核内投影开启时按会话订阅态剥快照转 delta） */
  projector: DeltaProjector;
}

/** 出站帧去向（⑦ 背压三态 + 过载态） */
export type EnqueueStatus = 'sent' | 'queued' | 'dropped' | 'overload';

/**
 * 判帧是否纯活体可丢（⑦ 背压 shedding 面——03 §10.6「纯活体帧可丢」）：
 * message_update delta、tool_execution_update 进度帧与 compaction_progress 压缩
 * 进度帧（2026-12-09 上下文压缩进度呈现批——可丢帧恰三型，08 §5.2 同日翻档注）
 * ——丢帧无害，durable 定稿/锚定帧兜底（双轨律掉帧语义；压缩进度的终值由 entry
 * compaction/end 镜像校正）。其余 event 帧与全部线控/回执帧不可丢。谓词按事件词
 * 判定、不分 stage——丢帧语义（含 deferred 终帧例外）由协议面登记。
 */
export function isDroppableFrame(frame: SdkWireFrame): boolean {
  return (
    frame.kind === 'event' &&
    (frame.event.type === 'message_update' ||
      frame.event.type === 'tool_execution_update' ||
      frame.event.type === 'compaction_progress')
  );
}

/**
 * 出站有界队列（⑦）：sink 可写即直写；背压期入队；溢出先丢队内最旧可丢帧
 * （shedding——丢纯活体保线控），无可丢可让则过载（线控帧不可丢 ⇒ 断连档）。
 */
export class SdkOutboundQueue {
  private readonly queue: SdkWireFrame[] = [];
  private overloaded = false;

  constructor(
    private readonly sink: SdkOutboundSink,
    private readonly cap: number,
  ) {}

  /** 累计丢弃纯活体帧数（观测面——宿主日志/指标可读） */
  droppedCount = 0;

  /** 容量观测面（过载错误帧文案与宿主指标用） */
  get capacity(): number {
    return this.cap;
  }

  enqueue(frame: SdkWireFrame): EnqueueStatus {
    if (this.overloaded) return 'dropped'; // 断连档后全弃（宿主即将关传输）
    if (this.queue.length === 0 && this.sink.write(frame)) return 'sent';
    if (this.queue.length >= this.cap) {
      // 溢出纪律：入站纯活体帧先自弃（最廉 shedding）；线控/锚定帧入站则让
      // 位队内最旧纯活体帧，队内无可让 ⇒ 过载（线控帧不可丢——断连档）
      if (isDroppableFrame(frame)) {
        this.droppedCount++;
        return 'dropped';
      }
      while (this.queue.length >= this.cap) {
        const shedIndex = this.queue.findIndex(isDroppableFrame);
        if (shedIndex === -1) {
          this.overloaded = true;
          return 'overload';
        }
        this.queue.splice(shedIndex, 1);
        this.droppedCount++;
      }
    }
    this.queue.push(frame);
    return 'queued';
  }

  /**
   * 宿主 writable 时冲刷（按序 FIFO；sink 再拒即停——余量留下轮）。
   * @returns 本轮冲出帧数
   */
  drain(): number {
    let drained = 0;
    while (this.queue.length > 0 && this.sink.write(this.queue[0]!)) {
      this.queue.shift();
      drained++;
    }
    return drained;
  }

  get isOverloaded(): boolean {
    return this.overloaded;
  }
}

/**
 * SDK 线协议核心（单连接状态机）。
 *
 * 生命周期间隙：宿主建核 → 行解码（./jsonl.ts）→ handleRequest 逐请求；
 * 13b-3 后端把活体事件推入 {@link pushEvent}；宿主定时调
 * {@link heartbeatTick}（心跳义务的装配驱动位）与 {@link drain}（writable）。
 */
export class SdkWireCore {
  private readonly subs = new Map<string, SubState>();
  /** admit 已知键账（连接生命周期内快速档——跨重启档走 lookupDedupeKey） */
  private readonly known = new Map<string, Map<string, string>>();
  /** 连接级 messageId → sessionId 反查账（sessionId 缺席重发的快速档定位面） */
  private readonly messageIndex = new Map<string, string>();
  private readonly queue: SdkOutboundQueue;
  private readonly now: () => number;
  private readonly heartbeatIntervalMs: number;
  private readonly overloadRetryAfterMs: number;
  /** 幂等账条目帽（④ 定形注——两账各计，插满 FIFO 淘汰最旧） */
  private readonly admitAccountCap: number;
  /** 连接级缺省 noDelta（连接级 hello 落定；prompt 自动订阅继承） */
  private connectionNoDelta: boolean;
  /** 核内增量投影开关（缺省开——一核多流的 HTTP 面关掉、在扇出位逐流投影） */
  private readonly projectDelta: boolean;
  private closed = false;

  constructor(
    private readonly deps: SdkWireDeps,
    options: SdkWireOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 5_000;
    this.overloadRetryAfterMs = options.overloadRetryAfterMs ?? 1_000;
    this.admitAccountCap = options.admitAccountCap ?? DEFAULT_ADMIT_ACCOUNT_CAP;
    this.connectionNoDelta = options.initialConnectionNoDelta ?? false;
    this.projectDelta = options.projectDelta ?? true;
    this.queue = new SdkOutboundQueue(deps.sink, options.queueCap ?? 512);
  }

  // ---------------------------------------------------------------------------
  // 请求面六动词受理
  // ---------------------------------------------------------------------------

  /** 请求受理总入口（行解码后逐请求路由——本方法即 NDJSON 请求面的全语义） */
  handleRequest(req: SdkRequest): void {
    if (this.closed) {
      // 版本拒连/过载断连后的残行：同码直写重申（绕队列——连接将亡，宿主随即关传输）；
      // 宿主主动 close()（无因）后的残行静默弃（装配纪律位：关传输后不应再喂行）
      if (this.closedReason !== undefined) {
        this.deps.sink.write({
          kind: 'error',
          code: this.closedReason,
          message: '连接已关闭（版本握手拒连或出站过载断连）——残行不受理',
        });
      }
      return;
    }
    switch (req.verb) {
      case 'hello':
        this.handleHello(req.protocolVersion, req.sessionId, req.after, req.noDelta);
        break;
      case 'prompt':
        // images 原形透传（03 §10.4 ①——受理执法在 host 受理漏斗，线侧零实现）
        this.handlePrompt(req.sessionId, req.messageId, req.content, req.images);
        break;
      case 'interrupt':
        this.handleInterrupt(req.sessionId);
        break;
      case 'decide':
        // B1：伴行袋透传（schema 层值形互斥已拒 reject/cancel 伴行——纵深
        // 此不重复执法）；条件展开形与请求可选位同构
        // 伴行袋条件折形（请求两可选位 → decision 袋单载荷）
        this.handleDecide(
          req.approvalId,
          req.answer,
          req.note,
          req.updatedInput !== undefined || req.suggestionIndex !== undefined
            ? {
                ...(req.updatedInput !== undefined ? { updatedInput: req.updatedInput } : {}),
                ...(req.suggestionIndex !== undefined ? { suggestionIndex: req.suggestionIndex } : {}),
              }
            : undefined,
        );
        break;
      case 'getEntries':
        this.handleGetEntries(req.sessionId, req.since, req.cursor);
        break;
      case 'sessions':
        // total 恒发（03 §10.6 定形笔①——缺席值歧义只许存在于旧服务端过渡窗）
        this.emit({ kind: 'sessions', sessions: this.deps.listSessions(), total: this.deps.countSessions() });
        break;
    }
  }

  /** hello：版本握手（⑤）→ 会话订阅 + 游标重放（③）→ 衔接界标（既有 live 订阅保账——见订阅位注） */
  private handleHello(
    protocolVersion: number,
    sessionId: string | undefined,
    after: number | undefined,
    noDelta: boolean | undefined,
  ): void {
    // ⑤ 版本握手第一天就有：不符即拒连（先应答后置闭——emit 对 closed 自静默）
    if (protocolVersion !== SDK_PROTOCOL_VERSION) {
      this.emitError(
        'SDK_PROTOCOL_MISMATCH',
        `线协议版本不符：服务端 ${SDK_PROTOCOL_VERSION} / 调用方 ${protocolVersion}`,
      );
      this.closed = true;
      this.closedReason = 'SDK_PROTOCOL_MISMATCH';
      return;
    }
    // 连接级握手（无会话订阅）：落定连接缺省 noDelta——显式携值胜出、缺席承
    // 构造初值（07 §5 --no-delta 宿主立场缺省；选项缺席时初值 false 语义不变）
    if (sessionId === undefined) {
      this.connectionNoDelta = noDelta ?? this.connectionNoDelta;
      this.emit({
        kind: 'hello',
        protocolVersion: SDK_PROTOCOL_VERSION,
        sessionId: '',
        highWaterSeq: 0,
        ...capabilitiesAttachmentOf(this.deps.capabilitiesOf),
      });
      return;
    }
    const state = this.deps.sessionStateOf(sessionId);
    if (state === 'missing') {
      this.emitError('SESSION_NOT_FOUND', `会话 ${sessionId} 不存在`, sessionId);
      return;
    }
    // 订阅三步（同步读面下原子——文件头衔接序文注）：①快照高水位（先于挂监听，
    // 快照后事件只走直播段——零跨段重复）②重放至快照 ③replay-end 后转直播
    const highWater = this.deps.highWaterOf(sessionId) ?? 0;
    this.emit({
      kind: 'hello',
      protocolVersion: SDK_PROTOCOL_VERSION,
      sessionId,
      highWaterSeq: highWater,
      ...capabilitiesAttachmentOf(this.deps.capabilitiesOf),
    });
    let lastReplayed = -1;
    if (after !== undefined) {
      const check = validateAfterCursor(after, highWater);
      if (!check.ok) {
        this.emitError(
          'SDK_CURSOR_INVALID',
          `订阅游标非法（${check.reason}）：after=${after} 高水位=${highWater}`,
          sessionId,
        );
        return; // 游标非法即拒订阅（不挂监听——调用方重对账后再来）
      }
      const page = this.deps.queryEntries(sessionId, after);
      if (page.entries.length > 0) {
        this.emit({ kind: 'entries', sessionId, entries: page.entries, nextCursor: page.nextCursor });
        lastReplayed = page.entries[page.entries.length - 1]!.seq;
      } else {
        lastReplayed = after; // 空窗（完全追平档）——after 原值即重放尾
      }
    }
    this.emit({ kind: 'replay-end', sessionId, lastReplayedSeq: lastReplayed });
    // 既有 live 订阅保账（lens5[1]——03 §10.6 ① 2026-10-04 定形注「noDelta 系
    // 「本连接」位非会话覆写位」）：一核多流（daemon HTTP 扇出/同会话多观众）
    // 形态下后入流不覆写会话级订阅账——只并 lastFrameAt 与 noDelta 并集（任一
    // 流要 delta 即推 delta——保守形；缺席承连接缺省后再并），run 态账
    // running/runStartAt/lastElapsedMs/stage 原值保账（对照 handlePrompt 幂等
    // 守卫同律）；onSubscribed 照发（重连补推语义——保账不等于拒受理）
    const existing = this.subs.get(sessionId);
    if (existing !== undefined && existing.phase === 'live') {
      const wasNoDelta = existing.noDelta;
      existing.noDelta = existing.noDelta && (noDelta ?? this.connectionNoDelta);
      // 翻回 delta 即清投影账：退订期间未投影未记账，翻回后首帧 = 到此为止的全文
      if (wasNoDelta && !existing.noDelta) existing.projector.reset();
      existing.lastFrameAt = this.now();
      this.deps.onSubscribed?.(sessionId);
      return;
    }
    this.subs.set(sessionId, {
      noDelta: noDelta ?? this.connectionNoDelta,
      phase: 'live',
      running: false,
      runStartAt: 0,
      lastElapsedMs: 0,
      stage: null,
      toolNames: new Map<string, string>(),
      lastFrameAt: this.now(),
      projector: createDeltaProjector(),
    });
    this.deps.onSubscribed?.(sessionId);
  }

  /**
   * prompt：admit 三档（④）→ fresh 受理 / duplicate 幂等重收执 / conflict 拒收。
   * fresh 路应答序不变量：ack 先于自动订阅副作用外推（见受理尾注——sweep12 L1）。
   */
  private handlePrompt(
    sessionId: string | undefined,
    messageId: string,
    content: string,
    images?: readonly SdkPromptImage[],
  ): void {
    // sessionId 缺席但连接内既见该 messageId：定位既落会话（重发走原会话快速档——
    // 反查账是连接级索引，不参与 durable 语义）
    if (sessionId === undefined) {
      const indexed = this.messageIndex.get(messageId);
      if (indexed !== undefined) sessionId = indexed;
    }
    // 显式携带即续接：missing/closed 双拒（已闭对齐 webui 404 语义——读面走 getEntries）
    if (sessionId !== undefined) {
      const state = this.deps.sessionStateOf(sessionId);
      if (state === 'missing') {
        this.emitError('SESSION_NOT_FOUND', `会话 ${sessionId} 不存在`, sessionId);
        return;
      }
      if (state === 'closed') {
        this.emitError('SESSION_CLOSED', `会话 ${sessionId} 已关闭（新发拒收——回放走 getEntries）`, sessionId);
        return;
      }
    }
    // admit 判定：连接内快速档（known）→ durable 档（lookupDedupeKey 跨重启幂等）。
    // 含图扩形（03 §10.4 ①）：比对基准 = admitContentKey canonical 形（无图
    // 消息零漂移、有图 images 逐件等比——data 与 mimeType 逐件全等且同序才算
    // 重复）；durable 种子值域同为 canonical 形（host 落账位同源）
    let sessionKnown = sessionId === undefined ? undefined : this.known.get(sessionId);
    let verdict = admitMessage(sessionKnown ?? new Map(), messageId, content, images);
    if (verdict.status === 'fresh' && sessionId !== undefined) {
      const durable = this.deps.lookupDedupeKey(sessionId, messageId);
      if (durable !== undefined) {
        // durable 命中——种子进连接内账后按同键判定（后续快速档直达）
        sessionKnown ??= new Map();
        sessionKnown.set(messageId, durable);
        this.known.set(sessionId, sessionKnown);
        this.trimAdmitAccounts(); // 种子亦占账（幂等账帽执法位一）
        verdict = admitMessage(sessionKnown, messageId, content, images);
      }
    }
    if (verdict.status === 'conflict') {
      this.emitError('SDK_MESSAGE_CONFLICT', `messageId=${messageId} 同键异内容（幂等 admit 冲突档）`, sessionId);
      return;
    }
    if (verdict.status === 'duplicate') {
      const sid = sessionId!;
      this.messageIndex.set(messageId, sid);
      this.trimAdmitAccounts(); // 重落亦过帽（幂等账帽执法位二——重设不增条目，恒无害）
      this.emit({
        kind: 'ack',
        sessionId: sid,
        messageId,
        duplicate: true,
        highWaterSeq: this.deps.highWaterOf(sid) ?? 0,
      });
      return;
    }
    // fresh：唯一写路径过桥（sessionId 缺席即新建——桥落定回示句柄）；images
    // 原形透传（03 §10.4 ①——受理执法在 host 受理漏斗，线侧零实现）
    let outcome: SdkSubmitOutcome;
    try {
      outcome = this.deps.submitPrompt({ sessionId, content, messageId, images });
    } catch (err) {
      // —— 受理拒帧（03 §10.4 ② serve 线拒收 surfaced 形）：host 受理链拒收
      // （AttachmentIntakeRejectionError 族——status 400）鸭定识别〔channels
      // 不 import host（方向律），按 status 位判〕折错误帧 SDK_SUBMIT_REJECTED；
      // 拒收零 admit 记账——受理拒非受理事实，同键重发合法（修正重发走
      // fresh 再受理）。非 400 原样上抛：受理面系统错是连接级故障信号非
      // 用户面拒收，不折帧不吞栈
      if ((err as { status?: unknown }).status === 400) {
        this.emitError('SDK_SUBMIT_REJECTED', err instanceof Error ? err.message : String(err), sessionId);
        return;
      }
      throw err;
    }
    // 连接内账落 canonical 基准（admitContentKey——与 admitMessage 判定基准
    // 同源；无图消息即原文串，既有账零漂移）
    const record = this.known.get(outcome.sessionId) ?? new Map<string, string>();
    record.set(messageId, admitContentKey(content, images));
    this.known.set(outcome.sessionId, record);
    this.messageIndex.set(messageId, outcome.sessionId);
    this.trimAdmitAccounts(); // 双账齐插（幂等账帽执法位三——主插账点）
    // ack 回执先于副作用外推（sweep12 L1 竞态修）：「ack 恒为 prompt 应答
    // 首帧」是可依赖不变量。ack 若晚于下方自动订阅位的 onSubscribed（重连
    // 重推腿——backend 对该会话未决 ask pushFrame 同步外推）落帧，请求作用
    // 域收集器（HTTP 面 POST /v1/prompt / MCP 面 roundTrip）会先收 ask 后收
    // ack：首帧判 ack 的观众同步守卫被击穿（零观众空订阅残留 → 该会话后续
    // 审批 ask fail-open 挂死）且 POST 应答体变 ask 帧（客户端丢幂等回执）。
    // hello 位同律（应答帧先于 onSubscribed——本修对齐成序，任何传输面不再
    // 需要首帧假设）。重推 ask 被 POST 作用域吞没不达观众属语义自洽：未决
    // 账仍在，下次 hello 重订阅即重推。
    this.emit({
      kind: 'ack',
      sessionId: outcome.sessionId,
      messageId,
      duplicate: false,
      routedChannel: outcome.routedChannel,
      highWaterSeq: this.deps.highWaterOf(outcome.sessionId) ?? 0,
    });
    // 自动订阅（13b 落码定形）：prompt 落定会话即挂直播（ack 携句柄 → 事件随后
    // 即流；只直播不重放——重放走显式 hello.after）。既有订阅不覆写（订阅参数
    // 面归 hello 位——hello 对既有订阅亦保账并集不重置，见 handleHello 订阅位注）；
    // 新会话无未决 ask，onSubscribed 只对新挂者发。
    if (!this.subs.has(outcome.sessionId)) {
      this.subs.set(outcome.sessionId, {
        noDelta: this.connectionNoDelta,
        phase: 'live',
        running: false,
        runStartAt: 0,
        lastElapsedMs: 0,
        stage: null,
        toolNames: new Map<string, string>(),
        lastFrameAt: this.now(),
        projector: createDeltaProjector(),
      });
      this.deps.onSubscribed?.(outcome.sessionId);
    }
  }

  /**
   * 幂等账帽执法（④ 幂等 admit 定形注——03 §10.6 sdk-wire#2）：两账各设
   * 条目帽，插满后续插即 FIFO 淘汰本账最旧（Map 插入序即淘汰序——真 LRU
   * 不采，重发目标恒近期）。admit 账按全连接内层条目合计计帽（外层会话
   * 插入序优先、内层键插入序继之；内层清空随删会话键——键不残留）；反查
   * 账按条目直计。淘汰语义分级：admit 账零语义损失（同键携 sessionId 重发
   * 落 durable 档直查——05 §3.5 durable 即真相，快速档本系其缓存）；反查
   * 账淘汰 = 该键 sessionId 缺席重发退 fresh 新建（连接级索引边界，与跨
   * 连接重发同形）。每次插账后调用；单次受理至多插一条，淘汰至多让位一条。
   */
  private trimAdmitAccounts(): void {
    // admit 账：内层条目合计计帽，超帽自最旧会话的内层最旧键起让位
    //（迭代中删当前项安全——Map 迭代序语义明文允许；刚插键恒最新、非淘汰对象）
    let knownTotal = 0;
    for (const record of this.known.values()) knownTotal += record.size;
    for (const [sid, record] of this.known) {
      if (knownTotal <= this.admitAccountCap) break;
      for (const key of record.keys()) {
        if (knownTotal <= this.admitAccountCap) break;
        record.delete(key);
        knownTotal--;
      }
      if (record.size === 0) this.known.delete(sid); // 空内层随删会话键
    }
    // 反查账：条目直计，FIFO 淘汰最旧
    while (this.messageIndex.size > this.admitAccountCap) {
      const oldest = this.messageIndex.keys().next().value;
      if (oldest === undefined) break;
      this.messageIndex.delete(oldest);
    }
  }

  /** interrupt：受理经事件流可观察（turn/end reason='interrupted'）——无应答帧 */
  private handleInterrupt(sessionId: string): void {
    if (this.deps.sessionStateOf(sessionId) === 'missing') {
      this.emitError('SESSION_NOT_FOUND', `会话 ${sessionId} 不存在`, sessionId);
      return;
    }
    this.deps.interruptSession(sessionId);
  }

  /** decide：跨入口审批竞速应答——applied/superseded 回执（03 §10.6 第三腿） */
  private handleDecide(
    approvalId: string,
    answer: ApprovalAskAnswer,
    note?: string,
    decision?: ApprovalDecisionPayload,
  ): void {
    const outcome = this.deps.decideApproval(approvalId, answer, note, decision);
    this.emit({ kind: 'decide-result', approvalId, outcome });
  }

  /** getEntries：对账读面（since 同 after 语义——05 §3.5 第一腿） */
  private handleGetEntries(sessionId: string, since: number, cursor?: string): void {
    if (this.deps.sessionStateOf(sessionId) === 'missing') {
      this.emitError('SESSION_NOT_FOUND', `会话 ${sessionId} 不存在`, sessionId);
      return;
    }
    const highWater = this.deps.highWaterOf(sessionId) ?? 0;
    const check = validateAfterCursor(since, highWater);
    if (!check.ok) {
      this.emitError(
        'SDK_CURSOR_INVALID',
        `游标无效（${check.reason}）：since=${since} 高水位=${highWater}`,
        sessionId,
      );
      return;
    }
    const page = this.deps.queryEntries(sessionId, since, cursor);
    this.emit({ kind: 'entries', sessionId, entries: page.entries, nextCursor: page.nextCursor });
  }

  // ---------------------------------------------------------------------------
  // 活体外推腿（13b-3 后端 onEnvelope → 此处；订阅过滤 + 水位 seq + 心跳账）
  // ---------------------------------------------------------------------------

  /**
   * 活体事件推入（双轨律直播段唯一入口）。未订阅会话丢弃；noDelta 订阅剥
   * message_update；seq = 推入时刻高水位（durable 水位语义——弱单调，协议
   * 文注定形）。同步推入顺带推导心跳账（run 态/阶段）。
   *
   * 增量投影（05 §3.5 第三腿——核内投影开启时）：助手 `message_update` 的累计
   * 快照经 {@link createDeltaProjector} 剥成增量外推；退订期间不投影不记账；
   * 其余事件过投影器只为边界清账（返回即原引用）。一核多流的 HTTP 面关核内
   * 投影、在扇出位逐流投影。
   */
  pushEvent(sessionId: string, event: AgentEvent): void {
    if (this.closed) return;
    const sub = this.subs.get(sessionId);
    if (sub === undefined || sub.phase !== 'live') return;
    this.trackHeartbeat(sub, event);
    let outbound = event;
    if (this.projectDelta) {
      if (event.type === 'message_update' && sub.noDelta) return; // ① delta 缺省开、--no-delta 退订
      outbound = sub.projector(event);
    } else if (sub.noDelta && event.type === 'message_update') return;
    this.emit({ kind: 'event', seq: this.deps.highWaterOf(sessionId) ?? 0, sessionId, event: outbound }, sessionId);
  }

  /**
   * 既有 live 订阅的 noDelta 直写（一核多流的 HTTP 面用：某会话要增量的流全撤后，
   * 把订阅态同步回「只剩不要增量的流」——否则核继续外推 message_update 刷新静默
   * 账，剩余流既收不到增量也收不到心跳）。无 live 订阅即无动作；翻回 delta 时清
   * 投影账（首帧 = 到此为止的全文）。
   */
  setSubscriptionNoDelta(sessionId: string, noDelta: boolean): void {
    const sub = this.subs.get(sessionId);
    if (sub === undefined || sub.phase !== 'live') return;
    const was = sub.noDelta;
    sub.noDelta = noDelta;
    if (was && !noDelta) sub.projector.reset();
  }

  /**
   * 非事件帧外推（批 13b-3 后端消费位——ask 审批外推帧的入口）：独立帧族
   * 不占 seq 不进 durable（03 §10.6 第三腿），直接过出站单点（背压/静默账
   * 与事件帧同律）。订阅判据由调用方先决（后端 fail-closed 位）。
   */
  pushFrame(frame: SdkWireFrame, sessionId?: string): void {
    this.emit(frame, sessionId);
  }

  /** 订阅观测面（后端 fail-closed 判据——ask 帧去向位） */
  isSubscribed(sessionId: string): boolean {
    return this.subs.get(sessionId)?.phase === 'live';
  }

  /**
   * 退订（批 13e-2 HTTP 传输位：SSE 流全撤即退——ask fail-closed 判据与真
   * 观众同步；未决 ask 不动〔重连 hello 即重推〕，admit 账不动〔连接级〕）。
   * 退订后同会话再 hello/prompt 即重挂新订阅态。
   */
  unsubscribe(sessionId: string): void {
    this.subs.delete(sessionId);
  }

  /** 活跃订阅数（后端 hasAudience 探针——零订阅即无观众） */
  get subscriptionCount(): number {
    let count = 0;
    for (const sub of this.subs.values()) if (sub.phase === 'live') count++;
    return count;
  }

  /** 心跳账推导（事件流 → runState/stage——非事件型 probe 走 tick 时查面） */
  private trackHeartbeat(sub: SubState, event: AgentEvent): void {
    // 活体自证（lens5[0] 修形①——迟到入订；sweep9 laneG 件1 扩集）：run 起跑
    // 未被本订阅观察（running=false 且 runStartAt=0 哨兵——订阅晚于 agent_start
    // 的中途入订形）时，证据型活体事件即「run 在飞」的实证——就地置
    // running=true、runStartAt=now()。证据面九型全列：message 族三型
    //（start/update/end）+ tool 族三型（start/update/end）+ turn_start（turn
    // 已开而 message/tool 首事件未至——模型长思考/首 token 数十秒窗的唯一证据）
    // + retry_wait_start（退避窗开着 = run 未收口——重试等待窗内首 message 同样
    // 遥遥无期）+ context_usage（turn 收口随发、agent_end 未至）。turn_end /
    // retry_wait_end 不入集（非自证形）：turn_end 是收口邻接形（stopReason=stop
    // 后直连 agent_end），retry_wait_end 可无配对 start（孤儿终态揭示形——
    // aborted/exhausted 即将亡 run）——两形皆可属将亡 run，误证在飞会把 idle
    // 回显尾值翻转成短命 running 假象。起点取首见证据时刻（迟到入订近似：
    // 真实起点缺席，elapsedMs 恒为下界——诚实下界优于 idle 谎报与 epoch 幻影；
    // 对齐 message 族/tool 族既有取值律，不另设保守 0 形——0 起算会把 elapsedMs
    // 推到 epoch 尺度，恰是要修的幻影）
    if (
      !sub.running &&
      sub.runStartAt === 0 &&
      (event.type === 'message_start' ||
        event.type === 'message_update' ||
        event.type === 'message_end' ||
        event.type === 'tool_execution_start' ||
        event.type === 'tool_execution_update' ||
        event.type === 'tool_execution_end' ||
        event.type === 'turn_start' ||
        event.type === 'retry_wait_start' ||
        event.type === 'context_usage')
    ) {
      sub.running = true;
      sub.runStartAt = this.now();
    }
    switch (event.type) {
      case 'agent_start':
        sub.running = true;
        sub.runStartAt = this.now();
        sub.stage = null;
        // 工具名台账清账保界（见 SubState.toolNames 注——跨 run 的 call id 不复
        // 用，旧条目恒死键；run 边界即安全清位）
        sub.toolNames.clear();
        break;
      case 'agent_end':
        sub.running = false;
        // 哨兵形不记账（lens5[0] 修形②）：迟到入订零见活体即收 run 尾时
        // runStartAt=0——now−0≈epoch 尺度幻影。保持 lastElapsedMs 原值
        //（起点缺席不虚构耗时；活体自证命中者 runStartAt 非零、走正常记账腿）
        if (sub.runStartAt !== 0) {
          sub.lastElapsedMs = Math.max(0, this.now() - sub.runStartAt);
        }
        sub.stage = null;
        break;
      case 'message_start':
      case 'message_update':
        sub.stage = { type: 'thinking' };
        break;
      case 'tool_execution_start':
        sub.toolNames.set(event.toolCallId, event.name); // 名台账落账（update 回查面——update 载荷不携名）
        sub.stage = { type: 'tool', name: event.name, sinceMs: this.now() };
        break;
      case 'tool_execution_update':
        // 工具进度自证阶段（sweep9 laneG 件2）：进度帧到达而阶段空缺即就地立
        // tool 阶段——进度流是「工具在执行」的直接实证。空缺两源：①迟到入订于
        // 工具执行中途（start 未被本订阅观察——自证已命中 running 但阶段缺位）；
        // ②read 段内并行的姊妹件先收口（end 清阶段是 id 无关形——余件仍在推进
        // 度）。名回查 start 台账；台账缺席（①恒缺）以 toolCallId 兜底——诚实
        // 标识符优于「无阶段」谎报（名真源 start 未被观察，同 runStartAt 近似
        // 律）。阶段起点取首见进度时刻、沿用 start case 的 now() 推导形（真起点
        // 缺席或已随姊妹件 end 清阶段丢失——stageElapsedMs 恒为下界，诚实下界
        // 优于谎报）。阶段已是 tool 态则保账不重置：进度属同阶段内推进，重置
        // 起点会把 stageElapsedMs 归零谎报短耗时。
        if (sub.stage?.type !== 'tool') {
          sub.stage = {
            type: 'tool',
            name: sub.toolNames.get(event.toolCallId) ?? event.toolCallId,
            sinceMs: this.now(),
          };
        }
        break;
      case 'tool_execution_end':
        sub.stage = null; // 工具间隙（下一 message_start/tool_execution_start/update 再立）
        break;
      default:
        break; // turn_*/重试窗两型/占用快照/压缩进度不改阶段账（四族皆不承载阶段语义——压缩进度不是心跳阶段）
    }
  }

  /**
   * 心跳拍（② 协议义务的装配驱动位——宿主定间隔调）。静默填充式：会话级
   * 最近一帧距今超阈才发（活跃流自证活性，心跳只填间隙）；阶段优先 retry
   * probe（驱动退避等待期——事件流不可推导的非事件型源）。
   */
  heartbeatTick(): void {
    if (this.closed) return;
    const now = this.now();
    for (const [sessionId, sub] of this.subs) {
      if (sub.phase !== 'live' || now - sub.lastFrameAt < this.heartbeatIntervalMs) continue;
      const probe = this.deps.retryProbeOf(sessionId);
      const stage =
        probe !== null && probe.nextAt !== null
          ? { type: 'retry' as const, probe }
          : sub.stage === null
            ? null
            : sub.stage.type === 'tool'
              ? { type: 'tool' as const, name: sub.stage.name, stageElapsedMs: Math.max(0, now - sub.stage.sinceMs) }
              : { type: 'thinking' as const };
      const elapsedMs = sub.running ? Math.max(0, now - sub.runStartAt) : sub.lastElapsedMs;
      this.emit(
        { kind: 'heartbeat', sessionId, runState: sub.running ? 'running' : 'idle', stage, elapsedMs },
        sessionId,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // 出站（emit + ⑦ 背压执法）与生命周期间隙
  // ---------------------------------------------------------------------------

  /** 出站单点：入有界队列；过载即断连档（SDK_OVERLOADED 尽力直写 + 宿主关传输） */
  private emit(frame: SdkWireFrame, sessionId?: string): void {
    if (this.closed) return;
    const status = this.queue.enqueue(frame);
    if (sessionId !== undefined) {
      const sub = this.subs.get(sessionId);
      if (sub !== undefined) sub.lastFrameAt = this.now(); // 任何携会话帧都刷新静默账
    }
    if (status !== 'overload') return;
    // ⑦ 线控帧不可丢 ⇒ 过载断连：错误帧绕队列尽力直写，钩宿主关传输
    this.closed = true;
    this.closedReason = 'SDK_OVERLOADED';
    this.deps.sink.write({
      kind: 'error',
      code: 'SDK_OVERLOADED',
      message: `出站队列溢出（容量 ${this.queue.capacity}）——线控帧不可丢，断连档`,
      willRetry: true,
      retryAfterMs: this.overloadRetryAfterMs,
    });
    this.deps.onOverload?.(this.overloadRetryAfterMs);
  }

  private emitError(code: string, message: string, sessionId?: string): void {
    this.emit({ kind: 'error', sessionId, code, message }, sessionId);
  }

  private closedReason: string | undefined;

  /** 闭合观测面（13e HTTP 传输位：闭合面新请求直接 503——不留半开档） */
  get isClosed(): boolean {
    return this.closed;
  }

  /** 宿主 writable 时冲刷在队帧（背压恢复腿） */
  drain(): number {
    return this.queue.drain();
  }

  /** 出站队列观测面（dropped 计数——宿主日志/指标） */
  get droppedFrameCount(): number {
    return this.queue.droppedCount;
  }

  /** 连接收口（宿主关传输时调——清订阅，后续 push/请求全静默） */
  close(): void {
    this.closed = true;
    this.subs.clear();
  }
}
