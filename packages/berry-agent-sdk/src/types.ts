/**
 * berry-agent-sdk/types — 客户端契约面（批 13f-3 契约先行）。
 *
 * 类型面单源（03 §10.6 批 13f 落码定形）：线协议词面自 channels 协议件
 * 相对导入 re-export、事件/审批词面自 contracts 相对导入 re-export——构建
 * 时编译入包（同仓单源、零拷贝漂移，「生成」的实质即此）。策展式点名
 * re-export（非整桶）：发布物的公共面是稳定 API，进什么出什么逐项过目。
 *
 * 传输抽象（两形态同面）：请求档〔单帧应答事务、串行〕/ 无应答档
 * 〔interrupt——stdio 写后即决、HTTP 形 204〕/ 直播档〔stdio = 线内 hello、
 * HTTP = GET /v1/events SSE——重放帧与直播帧一律入 onFrame；订阅在
 * replay-end 落定后 resolve（衔接界标即建立点）〕。
 */
import type { ApprovalDecideAnswer, ApprovalDecisionPayload } from '../../../src/contracts/approval.js';
import type {
  SdkAckFrame,
  SdkEntriesFrame,
  SdkPromptImage,
  SdkRequest,
  SdkSessionSummary,
  SdkWireFrame,
} from '../../../src/channels/sdk/protocol.js';

/* ---------------- 类型面单源 re-export（策展点名） ---------------- */

/** 线事件词面（04 §2 开放词汇表——live 帧载荷单源 re-export，随主包增型自随、不在此计数） */
export type { AgentEvent } from '../../../src/agent/events.js';
/** 审批应答五值闭集（answerer 产出面——askApproval 应答与 fail-closed 注入位） */
export type { ApprovalAskAnswer } from '../../../src/contracts/approval.js';
/** decide 可传应答四值闭集（ApprovalAskAnswer 减 'unavailable'——第十一轮深扫 L6-2 与主包单源同形） */
export type { ApprovalDecideAnswer } from '../../../src/contracts/approval.js';
/** B1 decide 决策袋（04 §9 ③）：approve 伴 updatedInput / always 伴 suggestionIndex——client.decide 第四参类型面 */
export type { ApprovalDecisionPayload } from '../../../src/contracts/approval.js';
/** 线协议请求族（六动词——手工构造进阶位；常规用法走 client 方法面） */
export type { SdkRequest } from '../../../src/channels/sdk/protocol.js';
/** prompt 单图成员（2026-10-08 剪贴板附件批 03 §10.4 ①——线协议单源
 * re-export；挖掘 20 轮件5 删 npm 包手写副本：承载类型与线协议同一声明，
 * 形漂移在结构上不可能） */
export type { SdkPromptImage } from '../../../src/channels/sdk/protocol.js';
/** 线帧全族（kind 判别联合——onFrame 消费面 pattern-match 用） */
export type { SdkWireFrame } from '../../../src/channels/sdk/protocol.js';
/** 受理回执帧（prompt 应答——sessionId/duplicate/highWaterSeq） */
export type { SdkAckFrame } from '../../../src/channels/sdk/protocol.js';
/** durable 投影页帧（getEntries 应答） */
export type { SdkEntriesFrame } from '../../../src/channels/sdk/protocol.js';
/** 会话清单行（sessions 应答元素） */
export type { SdkSessionSummary } from '../../../src/channels/sdk/protocol.js';
/** sessions 应答帧（清单 + total——2026-10-01 total 增位定形） */
export type { SdkSessionsFrame } from '../../../src/channels/sdk/protocol.js';
/** durable 平铺事件（type/seq/time/data 四字段——重放与轮询共形） */
export type { SdkDurableEntry } from '../../../src/channels/sdk/protocol.js';
/** live 事件帧（event + seq——直播段载荷） */
export type { SdkEventFrame } from '../../../src/channels/sdk/protocol.js';
/** hello 应答帧（订阅建立序首帧——highWaterSeq 快照位） */
export type { SdkHelloFrame, SdkCapabilities } from '../../../src/channels/sdk/protocol.js';
/** 错误帧（code/message——线面业务错词面） */
export type { SdkErrorFrame } from '../../../src/channels/sdk/protocol.js';
// —— 协议件已有名纯扩出口（挖掘 37 轮件 6——「点不了名」体操形消解：四族
//    帧型此前只可经 SdkWireFrame 联合成员间接触达，消费面窄化判别须自铸
//    结构形；出口后 import 即点名——零新类型零语义变，纯策展面扩容）——
/** 心跳阶段联合（thinking / `tool:<名>+<耗时>` / `retry <attempt>/<next>` 三形——线控帧载荷单源） */
export type { SdkHeartbeatStage } from '../../../src/channels/sdk/protocol.js';
/** 心跳帧（idle 超阈补拍——run 态/阶段/累计 elapsedMs；「慢」不被误读为「死」的协议义务载体） */
export type { SdkHeartbeatFrame } from '../../../src/channels/sdk/protocol.js';
/** 重放衔接界标帧（重放段终帧——订阅建立点，此后直播段） */
export type { SdkReplayEndFrame } from '../../../src/channels/sdk/protocol.js';
/** decide 应答帧（跨入口竞速回执——applied / superseded 两态） */
export type { SdkDecideResultFrame } from '../../../src/channels/sdk/protocol.js';
/** 审批挂起帧（ask 族——独立帧族：不占 seq 不进 durable，重连补推） */
export type { SdkAskFrame } from '../../../src/channels/sdk/protocol.js';
/** 线协议版本（握手常量——与主包同一源） */
export { SDK_PROTOCOL_VERSION } from '../../../src/channels/sdk/protocol.js';
/** 线帧 kind 闭集（值导出——消费面 exhaustive 判别/测试遍历用；SDK_PROTOCOL_VERSION 同形先例：协议件常量单源 re-export，与主包同一源零漂移） */
export { SDK_FRAME_KINDS } from '../../../src/channels/sdk/protocol.js';

/* ---------------- 客户端契约 ---------------- */

/** 业务错（线面错误帧的客户端投形——code 为 SDK_ 族/SESSION_* 线词面） */
export class SdkError extends Error {
  constructor(
    /** 线面错误码（SDK_PROTOCOL_MISMATCH / SESSION_NOT_FOUND / …） */
    readonly code: string,
    message: string,
    /** 关联会话（错误帧在场时透传——缺席 undefined） */
    readonly sessionId?: string,
  ) {
    super(`[${code}] ${message}`);
    this.name = 'SdkError';
  }
}

/** 直播帧监听面（重放段〔entries/replay-end〕与直播段〔event/heartbeat/ask〕一律入此） */
export type SdkFrameListener = (frame: SdkWireFrame) => void;

/** 订阅参数（= hello 动词载荷——after = 断线续读位、noDelta = 剥 delta） */
export interface SdkLiveParams {
  readonly sessionId: string;
  /** 重放起点（已收末条 seq——重放窗口 = (after, 订阅时高水位]；缺席 = 只直播不重放——重放须显式 after〔协议 hello 注同句，挖掘 20 轮件2 勘正：非「-1 从头」〕） */
  readonly after?: number;
  /** 剥 message_update delta 帧（07 §5 --no-delta 客户端立场） */
  readonly noDelta?: boolean;
}

/** 直播订阅柄（replay-end 落定后建立——close 退订〔stdio 形线内续用不受影响〕） */
export interface SdkLiveHandle {
  readonly sessionId: string;
  /** 订阅序首帧的快照高水位（衔接界标前的 durable 水位——对账起点参考） */
  readonly highWaterSeq: number;
  /**
   * 终局面（挖掘 74 轮批注——两传输同面）：流已终即落定（幂等 settle 恰一次；
   * 语义 = 流已终**非错误**——含 handle.close 主动退订与整连接收口）。HTTP 形
   * end/close/流错误/收向静默看门狗诸路触发；stdio 形自子进程退出派生（exited
   * 单源——handle.close 仅退客户端口径〔线内续用〕不触发）。消费方义务：终局
   * 信号是**触发点非数据源**——据此走 getEntries(since) 重对账 + 重订阅
   * （durable seq 路），不得以 ended 为数据源。
   */
  readonly ended: Promise<void>;
  /**
   * 退订（幂等）：stdio 形仅记客户端口径〔线协议无退订动词——只摘本订阅
   * 条目（多订阅互不连坐），线级退订归 transport.close 整连接收口〕、HTTP 形
   * 关 SSE 流
   */
  close(): Promise<void>;
}

/**
 * 传输抽象（spawn stdio / 直连 HTTP 两实装同面）。
 *
 * 事务串行纪律：request/openLive 一次一事务（前一事务应答落定才发下一笔）
 * ——线协议无请求 id，串行化使帧归属在结构上无歧义（乱序并发进阶位不采）。
 */
export interface SdkTransport {
  /** 请求档：发一动词、取应答帧（错误帧原样返回不抛——由 client 投形 SdkError） */
  request(req: SdkRequest): Promise<SdkWireFrame>;
  /**
   * 无应答档（interrupt——受理经事件流可观察）。
   *
   * 错误呈现位两形分立：stdio 形 interrupt 失败（missing 会话）的 error 帧无主
   * 在飞——传输吸收位路由诊断面/订阅面（onFrame 可观察——按帧会话锚路由、
   * 该会话在订才可观察，不入事务——防串味下一事务，见 stdio 件 deliver 吸收
   * 位注）；HTTP 形错误不走 SSE 帧——随 POST 应答（非 2xx + 线面错误体）到
   * 达，传输还原投形 SdkError 抛出（结构化码原码透传——与 request 档共腿还原）。
   */
  send(req: SdkRequest): Promise<void>;
  /**
   * 直播档建立：重放帧与直播帧入 onFrame；replay-end 后 resolve 订阅柄。
   * 多会话并发订阅两形同支：stdio 形按帧 sessionId 路由各会话监听面（与
   * HTTP 形每 SSE 流独立帧循环对齐——同会话重订阅覆写最新，close 只退本订阅）。
   */
  openLive(params: SdkLiveParams, onFrame: SdkFrameListener): Promise<SdkLiveHandle>;
  /** 整连接收口（幂等）：stdio 形收线子进程、HTTP 形关连接池面 */
  close(): Promise<void>;
}

/** prompt 入参（messageId 缺省 = 每次调用铸随机唯一键 `sdk-<randomUUID>`——幂等语义未申请即不虚构） */
export interface SdkPromptInput {
  /** 续接会话句柄——缺席即新建 */
  readonly sessionId?: string;
  /** 幂等键（同键同内容重发收 duplicate 收执）——缺席即随机唯一键（不与任何既有键相撞） */
  readonly messageId?: string;
  readonly content: string;
  /** 携图粘贴族（缺席/空数组 = 纯文本零漂移；上限 4 件、受理链五族校验在 host——2026-10-08 剪贴板附件批 03 §10.4 ①） */
  readonly images?: readonly SdkPromptImage[];
}

/** getEntries 入参（since 缺省 -1 从头全窗；cursor = 分页续读游标——SDK 面亦透传） */
export interface SdkEntriesInput {
  readonly sessionId: string;
  readonly since?: number;
  /** 分页续读游标（上一页 entries 帧 nextCursor 在场即携之续读——跟尽义务的回送位，分页帽落地时可跟尽） */
  readonly cursor?: string;
}

/**
 * sessions() 应答形：清单（最近 100 窗、按更新时间倒序）与全量计数 total
 * 分立——total > 清单长即截断披露判据（B2）。total 服务端恒发；旧服务端
 * 过渡窗缺席回退清单长（全量已呈现形下与真值合同，超窗形诚实降级无披露）。
 */
export interface SdkSessionsResult {
  readonly sessions: SdkSessionSummary[];
  readonly total: number;
}

/** 类型化客户端（传输无关面——两传输同方法面消费） */
export interface SdkClient {
  /** 会话发起/续接（→ ack 应答：会话句柄 + 受理回执）；错误帧 → 抛 {@link SdkError} */
  prompt(input: SdkPromptInput): Promise<SdkAckFrame>;
  /** 断线对账读面（→ entries 页帧）；跟尽义务在调用方（nextCursor 在场即续读——cursor 位透传，分页帽落地时可跟尽） */
  getEntries(input: SdkEntriesInput): Promise<SdkEntriesFrame>;
  /** 会话清单（清单 = 最近 100 窗 + total 全量计数分立——截断披露判据；旧服务端 total 缺席回退清单长） */
  sessions(): Promise<SdkSessionsResult>;
  /** 打断在飞 run（无应答档——写后即决；missing 会话错误：stdio 形走订阅帧面〔吸收位路由〕、HTTP 形随 POST 应答投形 SdkError 抛出） */
  interrupt(sessionId: string): Promise<void>;
  /** 审批应答（跨入口竞速回执——applied / superseded；answer 四值闭集 = ApprovalDecideAnswer，'unavailable' 是 answerer 产出面自报值编译期即拒〔第十一轮深扫 L6-2〕）。B1 决策袋第四参可选：approve 伴 updatedInput（整值改写）/ always 伴 suggestionIndex（候选选定）；reject/cancel 伴行服务端 schema 层拒 */
  decide(
    approvalId: string,
    answer: ApprovalDecideAnswer,
    note?: string,
    decision?: ApprovalDecisionPayload,
  ): Promise<'applied' | 'superseded'>;
  /** 直播订阅（= hello 动词承载位——重放→衔接→直播；帧全量入 onFrame）；多会话并发订阅两传输同支（stdio 形按 sessionId 路由——与 HTTP 形对齐） */
  subscribe(params: SdkLiveParams, onFrame: SdkFrameListener): Promise<SdkLiveHandle>;
  /** 整连接收口（幂等） */
  close(): Promise<void>;
}
