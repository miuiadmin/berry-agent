/**
 * SDK 线协议词汇与信封（03 篇 §10.6 线协议七原则 + 线事件词汇条——批 13a 契约先行笔）。
 *
 * 架构位（03 §10.6 件身份条）：协议核心（事件外推/请求受理/admit/seq 游标）代码位与
 * channels 通道核同体——SDK 通道后端 = UiBackend 第三后端，本件目录即其协议面；
 * stdio JSONL 传输归宿主 serve 子命令（07 §5）；HTTP+SSE 传输与 MCP server 包装归
 * core:sdk 件（plugins/sdk/ 随批 13e 起域——④批量迁移 D 腿迁位）——三传输同律吃本件词汇，零第二套。
 *
 * 信封定形（03 §10.6 线事件词汇条「信封词面（`{seq, sessionId, event}` 形）随落码
 * 批定形」——本批即定形批）：活体事件帧 kind:'event' 恰携三载荷字段 {seq, sessionId,
 * event}；线控帧族与请求应答帧平铺自持各自载荷（hello/ack 必携 sessionId——03 §10.6
 * 请求面动词族条·会话生命周期段）。全部帧以顶层 `kind` 判别、全部请求以顶层 `verb`
 * 判别（NDJSON 行一级判别，编解码见 ./jsonl.ts）。
 */
import type { AgentEvent } from '../../agent/index.js';
import type { ApprovalDecideAnswer, RetryProbe } from '../../contracts/index.js';

/** 线协议版本（③/⑤ 版本握手第一天就有：连接即 hello 双方携 protocolVersion 比对） */
export const SDK_PROTOCOL_VERSION = 1;

/**
 * 高水位约定（全件单源——05 §3.5 崩溃重连对账条）：**highWaterSeq = 会话日志当前
 * 长度**（= 下一将分配 seq；既存末条 seq = highWaterSeq − 1；空会话 = 0）。在此
 * 约定下两执法句自洽：调用方已收末 seq ≥ 高水位 ⇒ 尾被截（seq 复用/幻影）；
 * `after=N` ≥ 高水位 ⇒ 游标非法（声称已收不存在的事件）。
 */

/** 心跳阶段三形（② 心跳是协议义务——载荷「thinking / tool:<名>+<耗时> / retry <attempt>/<next>」定形为判别联合） */
export type SdkHeartbeatStage =
  | { type: 'thinking' }
  /** 工具执行中：工具名 + 该阶段已耗时毫秒 */
  | { type: 'tool'; name: string; stageElapsedMs: number }
  /**
   * 驱动重试续入中：probe = contracts RetryProbe（驱动 retryState 只读小面直载
   * ——attempt/nextAt/maxAttempts 单形单源）。重试进度状态源 = 驱动重试循环对
   * 通道核的只读小面（暴露 attempt/nextAt，非事件型、不进 durable——04 §2
   * 「重试续入零新事件型」），心跳载荷是该 seam 的唯一线面出口。
   */
  | { type: 'retry'; probe: RetryProbe };

// ---------------------------------------------------------------------------
// 服务端 → 调用方：线帧族（全部经 NDJSON 单帧一行外推）
// ---------------------------------------------------------------------------

/**
 * 活体事件帧（信封形 `{seq, sessionId, event}` 恰三载荷字段——03 §10.6 线事件
 * 词汇条定形）。event = 04 §2 活体十型直出（拍板③单源律——不设第二套粗粒度
 * 词汇）；message_update 线形剥累积快照只留 delta（① delta 缺省开，改造位在
 * 通道核外推腿、不改活体层事件形状——05 §3.5 第三腿），`--no-delta` 退订降
 * 流量档（07 §5）。
 *
 * **增量语义**（05 §3.5 第三腿落码——03 §10.6 2026-12-02「ACP 续接与直播数据面
 * 码面勘正批」乙）：助手 `message_update` 的 `partial.content` 里 text / thinking
 * 块只携自上一帧以来的增量（按块序号 + 块型记账——客户端追加拼接），其余块与
 * 事件形不变；新快照不是上一快照的前缀延伸（供应商收尾重赋整块）时该块增量为
 * 空——整消息终值以 `message_end` 的 `message` 校正。中途接入的订阅首帧是到此
 * 为止的全文。主包 0.1.1-alpha.10 及之前本帧实为累计快照（迁移注见
 * docs/aggregators.md）。
 *
 * **双轨律（批 13b 落码定形——立题批可抄清单 #2「delta 仅直播、Ended 可重放」
 * 同源）**：直播段 = 本帧族（AgentEvent 直出/改造形）；重放段 = durable 平铺
 * 投影（{@link SdkDurableEntry}，queryEntries 同源读面）——两段词汇按构造零
 * 重叠（durable 词 ≠ 活体各型），衔接 = 先重放（至订阅时高水位）后全量吐直播
 * 缓冲，无跨段去重面。掉帧语义：纯活体帧（message_update 增量/工具进度/压缩
 * 进度——2026-12-09 上下文压缩进度呈现批起可丢恰三型）丢失即流式中间态缺口
 * （纯活体帧 seq 同号——调用方无从侦测），终值由直播 `message_end` 或断连后的
 * 重放（assistant/message 终值）校正；压缩进度的成败同理取 durable
 * `compaction/end`（重放流里有）。终帧例外 `deferred`：它是暂存形的终帧——
 * 摘要已产出、落账等静默期，兑现前没有 durable 对应物，该帧被丢即调用方的
 * 压缩态悬挂到兑现（其间无 `entry` 可校正）。
 */
export interface SdkEventFrame {
  kind: 'event';
  /**
   * per-session 单调 seq——**durable 水位语义**（批 13b 落码定形）：值 = 外推
   * 时刻会话内存日志长度（05 §1.1 seq = 写入时 log.length；含未落库在飞事件
   * 的内存序）。弱单调（纯活体帧间可同号）；durable 锚定帧（message_end 等——
   * durable 落账腿先于外部汇腿同步分发）恒 > 订阅重放尾。崩溃对账消费位：
   * 调用方记已收最大 seq，重连携 after 比对高水位（05 §3.5 尾截断侦测）。
   */
  seq: number;
  sessionId: string;
  event: AgentEvent;
}

/** hello 应答帧（连接受理 + 版本握手结果 + 会话高水位——崩溃对账锚） */
export interface SdkHelloFrame {
  kind: 'hello';
  /** 服务端线协议版本（与请求侧比对，不符即 SDK_PROTOCOL_MISMATCH 拒连） */
  protocolVersion: number;
  /** 订阅会话 id（请求侧未携会话订阅时 = 连接级握手缺省会话，随首个 ack 落定） */
  sessionId: string;
  /** 会话当前 seq 高水位（约定见文件头——空会话 = 0） */
  highWaterSeq: number;
  /** 能力公告（B2——03 §10.6：deps seam capabilitiesOf 在场即携、缺席零漂移；每 hello 携带断线重连即重取） */
  capabilities?: SdkCapabilities;
}

/** 能力公告载荷（B2——03 §10.6 hello 能力公告位：hello 时点快照、每 hello 携带断线重连即重取） */
export interface SdkCapabilities {
  /** 栈内已知模型 id 清单（llm 目录面投影——`<provider>/<model>` 全形） */
  readonly models: readonly string[];
  /** 宿主全局面工具名（core:mcp 异步发现在途时可滞后——快照语义非终值承诺） */
  readonly tools: readonly string[];
  /** 能力串闭集 v1（逐值判定式单源装配位）：acp/mcp-server = 安装级恒在（安装能力非进程能力）；webui = 本进程 HTTP 面可开/已开；images = 附件能力栈恒在 */
  readonly features: readonly string[];
}

/** 心跳帧（②——idle 超阈值即发；间隔缺省 5000ms——批 13b 落码定值，装配定时位 serve-entry） */
export interface SdkHeartbeatFrame {
  kind: 'heartbeat';
  sessionId: string;
  /** run 态两值闭集（审批挂起属 run 内等待，经 ask 外推事件可观察——不发明第三态） */
  runState: 'idle' | 'running';
  /** 当前阶段（idle 态为 null） */
  stage: SdkHeartbeatStage | null;
  /** 当前 run 从启动起累计毫秒（idle 态 = 上一 run 尾值或 0） */
  elapsedMs: number;
}

/**
 * admit 回执帧（④ 幂等 admit——线控事件族四件之一）。同 messageId 同内容重发
 * = 幂等重收执（回执即既存事件本身，经 after 重放可取——不重跑）。
 */
export interface SdkAckFrame {
  kind: 'ack';
  sessionId: string;
  /** 回执所归属的调用方 messageId（受理时即落账为 data.dedupeKey——两词一字段两面） */
  messageId: string;
  /** true = 同键同内容既存重收执（幂等档）；false = 新受理 */
  duplicate: boolean;
  /**
   * 路由结果观察字段（驱动侧单源路由进 steer/followUp——04 §4 硬律：三通道判定
   * 是驱动侧单源、发送方不指定通道；观察非控制）。缺席 = 新开轮（受理时无在飞 run）。
   */
  routedChannel?: 'steer' | 'followUp';
  /** 受理时会话高水位（崩溃对账锚） */
  highWaterSeq: number;
}

/**
 * 重放游标标记帧（线控事件族四件之四——重放段与直播段的衔接界标）。
 * 直播起播 = 后续 event 帧 seq > lastReplayedSeq 首条（含未落库在飞——05 §3.5
 * 衔接序第 ③ 步；重放尾与直播首无缝衔接 = 落码回归锁位，见 ./cursor.ts）。
 *
 * 〔2026-09-14 遗漏扫描四役定形：本帧曾携 nextCursor 续读游标位——发射位
 * （wire-core handleHello）结构性永不携带，属死契约字段已删；v1 serve 桥
 * 单页全窗成文定案（重放腿跟尽义务由桥并页兑现），跟尽语义活位在 entries
 * 帧的 nextCursor（getEntries 腿续读位）——03 §10.6 四役注记。〕
 */
export interface SdkReplayEndFrame {
  kind: 'replay-end';
  sessionId: string;
  /** 重放段末条 seq（空重放 = after 原值或 −1） */
  lastReplayedSeq: number;
}

/**
 * 结构化错误帧（⑥ 结构化错误单源：code 直出 contracts 错误码注册表一一对应，
 * 不发明第二套）。willRetry 系**错误事件载荷位**非新事件型；retryAfterMs 系
 * `SDK_OVERLOADED` 专属载荷（⑦ 背压——codex -32001 形）。
 */
export interface SdkErrorFrame {
  kind: 'error';
  /** 关联会话（连接级错误缺席——版本握手拒连等） */
  sessionId?: string;
  code: string;
  message: string;
  /** 可重试位（错误事件载荷位——重试期不打断事件流，进度并入心跳载荷） */
  willRetry?: boolean;
  /** SDK_OVERLOADED 携带：建议重试等待毫秒 */
  retryAfterMs?: number;
}

/**
 * durable 事件线面平铺投影形（重放/getEntries 载荷——批 13b 落码定形）。
 * 05 §1.1 durable 事件信封的线面投影：{type, seq, time, data} 平铺直出
 * （queryEntries 同源读面——05 §3.5 第一腿「服务端实现即 queryEvents 同源
 * 读面，无第二查询机制」）；type 词汇 = durable 十五型（线面透传不二校验——
 * 词汇注册表单源在 session 侧）。双轨律见 {@link SdkEventFrame} 文注——
 * 本形只走重放/对账段，永不走直播段。
 */
export interface SdkDurableEntry {
  /** durable 事件类型（05 §1.1 词汇——`user/message` 式） */
  type: string;
  /** per-session 单调 seq（= 写入时 log.length——重放游标/对账锚） */
  seq: number;
  /** Unix 毫秒时间戳 */
  time: number;
  /** 事件载荷（frozen 投影——预算刀裁后形） */
  data: unknown;
}

/** getEntries 应答帧——断线对账读面（服务端实现即 queryEvents 同源读面，05 §3.5 第一腿） */
export interface SdkEntriesFrame {
  kind: 'entries';
  sessionId: string;
  /** (since, 高水位] 窗口内 durable 事件（重放源 = 会话内存日志——含未落库在飞，装配桥接） */
  entries: SdkDurableEntry[];
  /**
   * 分页续读游标（05 §3.4 强制有帽有界——缺省帽 1000 / 硬帽 10000；缺席 =
   * 已跟尽）。跟尽义务在调用方：在场即携 cursor 续读（SdkGetEntriesRequest
   * .cursor 位回传），单页即止 = 截断不报错（系调用方违约，协议不补发）——
   * 2026-09-14 四役定形：跟尽语义单源在本帧（replay-end 帧曾携同名字段系
   * 死契约位已删，见彼处文注）。
   */
  nextCursor?: string;
}

/**
 * sessions 应答帧——会话清单（与 webui §10.4 会话族端点同读面，词面本批定形）。
 * 截断披露（03 §10.6 2026-10-01 total 增位定形笔）：清单默认最近 100 个（按
 * 更新时间倒序）——超出即截断；可选 total = 全量计数（countSessions 单源，
 * 与窗分立）。服务端恒发（缺席值歧义只存在于旧服务端 × 新 SDK 过渡窗——
 * 客户端回退 total ?? sessions.length，超窗形诚实降级为无披露）；C-4 版本
 * 策略：可选字段加法不 bump SDK_PROTOCOL_VERSION。
 */
export interface SdkSessionsFrame {
  kind: 'sessions';
  sessions: SdkSessionSummary[];
  /** 全量会话总数（服务端恒发；与清单窗分立——超窗即截断披露判据） */
  total?: number;
}

/** 会话清单条目（id/标题/末活动时间——03 §10.6 请求面动词族条 sessions 词面定形） */
export interface SdkSessionSummary {
  id: string;
  /** 无标题会话为 null（不造占位串） */
  title: string | null;
  /** 末活动时间 epoch 毫秒 */
  lastActivityAt: number;
}

/** decide 应答帧——跨入口审批竞速回执（03 §10.6 审批外推第三腿） */
export interface SdkDecideResultFrame {
  kind: 'decide-result';
  /** 所应答审批标识（与 ask 外推事件载荷同词同源——contracts ApprovalAskRequest.approvalId） */
  approvalId: string;
  /** applied = 本应答先 settle 胜出；superseded = 已被他入口应答（幂等回执——TUI/web/SDK 三入口同漏斗） */
  outcome: 'applied' | 'superseded';
}

/**
 * 审批 ask 外推帧（03 §10.6 审批外推第三腿：「serve/SDK 面审批 = ask 外推
 * （线事件）+ decide 请求应答——汇入 10.4 跨入口审批同一 pending Promise
 * 竞速」）。审批是挂起态非活体流——独立帧族（不入 SDK_FRAME_KINDS 的 event
 * 位、不占 seq、不进 durable）；重连补推：hello 订阅受理后未决 ask 全量重推
 * （decide 的应答面才不断线）。approvalId 由 SDK 后端指派（contracts
 * ApprovalAskRequest.approvalId 缺席时补一——挂起身份短形，多连接防串答）。
 */
export interface SdkAskFrame {
  kind: 'ask';
  sessionId: string;
  /** 挂起审批身份（decide 请求以此应答——同词同源） */
  approvalId: string;
  /** 目标动作摘要（人可读一行） */
  summary: string;
  /** 请求方/理由（可选呈现） */
  reason?: string;
  /** 发起审批的工具名（可选呈现） */
  toolName?: string;
  /** 「始终允许」草案条目（always 应答的策略表回写目标——缺席 = always 视同 approve） */
  suggestedEntry?: string;
  /**
   * tool 级裁决请求（B1——04 §9 ①：callId/toolName/arguments〔呈现消毒后
   * 形〕——守门组装位消毒、帧投影透传；呈现面以其为准〔S-1〕）。
   */
  toolCall?: { readonly callId: string; readonly toolName: string; readonly arguments: Record<string, unknown> };
  /**
   * 持久规则候选集（B1——04 §9 ②：v1 每族恰一档、空格呈现形与
   * suggestedEntry 同源；danger 高位恒不携带）。呈现串仅显示层——应答侧
   * 选定走 suggestionIndex 索引（ApprovalService 结构快照查回）。
   */
  suggestions?: readonly string[];
}

/** 服务端 → 调用方线帧全族（判别字段 `kind`；闭集见 {@link SDK_FRAME_KINDS}） */
export type SdkWireFrame =
  | SdkEventFrame
  | SdkHelloFrame
  | SdkHeartbeatFrame
  | SdkAckFrame
  | SdkReplayEndFrame
  | SdkErrorFrame
  | SdkEntriesFrame
  | SdkSessionsFrame
  | SdkDecideResultFrame
  | SdkAskFrame;

/**
 * 线帧 kind 闭集（十：活体事件帧 + 线控四件〔hello/heartbeat/ack/replay-end〕+
 * 请求应答三件〔entries/sessions/decide-result〕+ 错误帧 + ask 审批外推帧——
 * ask 独立于 event 位，审批挂起态非活体流，见 {@link SdkAskFrame} 文注）。
 */
export const SDK_FRAME_KINDS = [
  'event',
  'hello',
  'heartbeat',
  'ack',
  'replay-end',
  'error',
  'entries',
  'sessions',
  'decide-result',
  'ask',
] as const;

// ---------------------------------------------------------------------------
// 调用方 → 服务端：请求面六动词族（收窄律——v1 六动词，三通道词不出现在请求面）
// ---------------------------------------------------------------------------

/**
 * hello 请求（握手动词）。sessionId 携带 = 续接并订阅该会话事件流（携 after 先
 * 重放后直播）；缺席 = 连接级握手（后续 prompt 按各自 sessionId 路由——stdio 单
 * 连接内复用 N 会话，07 §5 serve 细则④）。after 缺席 = 只直播不重放。
 */
export interface SdkHelloRequest {
  verb: 'hello';
  protocolVersion: number;
  sessionId?: string;
  /** 订阅游标：重放窗口 = (after, 订阅时高水位]；合法性见 ./cursor.ts */
  after?: number;
  /**
   * 退订 message_update delta（`--no-delta` 线面承载位——07 §5 serve 细则：
   * 降流量档；durable 定稿事件不受影响——只剥直播 delta 流）。同会话多流
   * 形（一核多观众——daemon 扇出/重订阅）并集保守归并：任一在订流要
   * delta 即推 delta；本位系「本连接」请求位非会话覆写位（03 §10.6 ①
   * 2026-10-04 定形注——重订阅既有 live 账保账不覆写，wire-core 保账位
   * 执法）；Ended 帧/重放面照常。HTTP 面一核多流另作逐流实效 noDelta
   *（2026-12-03 续接与直播数据面勘正批乙：扇出位逐流投影、要增量的流全撤
   * 后经 setSubscriptionNoDelta 同步核内订阅态——见 plugins/sdk/http.ts）。
   */
  noDelta?: boolean;
}

/**
 * prompt 单图成员（2026-10-08 剪贴板附件批——03 §10.4 ① SDK 线同批扩形）。
 * 形与 webui SubmitSchema images 位同形（单源两消费纪律：同批批文同句定形
 * 两载体〔webui submit 体 / SDK prompt 载荷〕，形漂移由两线 schema 对拍锁；
 * 成员恰两字段收窄——受理执法在 host 受理漏斗，线侧零实现）。
 */
export interface SdkPromptImage {
  /** 图片原文 base64（标准带填充形） */
  data: string;
  /** 声明 MIME（受理漏斗与魔数嗅探族核验——勿信声明） */
  mimeType: string;
}

/**
 * prompt 请求（新发——携 messageId 幂等键）。**prompt 单入口、调用方不选通道**：
 * 会话内在飞 run 时的并发 prompt 由驱动侧单源路由进 steer/followUp（04 §4 硬律），
 * 路由结果随 ack 观察字段回示；三通道词 steer/followUp/inject 不出现在请求面。
 * sessionId 缺席即新建会话（ack 与事件信封必携 sessionId——调用方以首应答获
 * 会话句柄）；显式携带即续接；命中已闭会话回结构化错误（对齐 webui 已闭 404 语义）。
 * images 选填 = 粘贴图族（03 §10.4 ①）：缺席/空数组 = 纯文本零漂移；在场时
 * handler 透传同一 host 受理漏斗（与 webui submit 同漏斗——魔数/双帽/落盘铸
 * image-ref 块单源）。
 */
export interface SdkPromptRequest {
  verb: 'prompt';
  /** 调用方自选幂等键——受理时即落账为 data.dedupeKey（05 §3.5 两词一字段两面） */
  messageId: string;
  content: string;
  /** 粘贴图族（03 §10.4 ①——缺席 = 纯文本零漂移；admit 幂等含图逐件等比） */
  images?: readonly SdkPromptImage[];
  sessionId?: string;
}

/** interrupt 请求（受理经事件流可观察：turn/end reason='interrupted'；心跳转 idle） */
export interface SdkInterruptRequest {
  verb: 'interrupt';
  sessionId: string;
}

/**
 * decide 请求（审批应答——汇入 10.4 跨入口审批同一 pending Promise 竞速：先
 * settle 者胜、后到 superseded 幂等回执）。answer 值域 = contracts
 * ApprovalDecideAnswer 四值闭集（approve/reject/cancel/always——与 TUI/web
 * 入口同一 settle 值域，跨入口竞速语义才闭合；'unavailable' 是 answerer
 * 产出面结构性自报值，decide 消费面类型与运行时 schema 同拒——第十一轮深扫
 * L6-2 类型收窄对齐）；approvalId 与 ask 外推事件载荷同词同源（contracts
 * ApprovalAskRequest.approvalId）。
 */
export interface SdkDecideRequest {
  verb: 'decide';
  approvalId: string;
  answer: ApprovalDecideAnswer;
  /** 应答附注（进审批审计面，可选） */
  note?: string;
  /**
   * B1（04 §9 ③·schema 层拒三消费位同判 S-3）：approve 伴行改写值——
   * 改写后工具参数整值替换执行（守门行改实参 + mutated 旗）；reject/cancel
   * 伴行任一键 = schema 层拒整个请求。
   */
  updatedInput?: Record<string, unknown>;
  /** B1：always 伴行选定规则索引（ApprovalService 结构快照查回真源） */
  suggestionIndex?: number;
}

/** getEntries 请求（断线对账——since 语义同 hello.after：窗口 (since, 高水位]） */
export interface SdkGetEntriesRequest {
  verb: 'getEntries';
  sessionId: string;
  since: number;
  /** 分页续读游标（首轮缺席；跟尽义务在调用方） */
  cursor?: string;
}

/** sessions 请求（会话清单——id/标题/末活动时间） */
export interface SdkSessionsRequest {
  verb: 'sessions';
}

/** 调用方请求全族（判别字段 `verb`；闭集见 {@link SDK_REQUEST_VERBS}） */
export type SdkRequest =
  | SdkHelloRequest
  | SdkPromptRequest
  | SdkInterruptRequest
  | SdkDecideRequest
  | SdkGetEntriesRequest
  | SdkSessionsRequest;

/**
 * 请求动词六件闭集（03 §10.6 请求面动词族条——v1 收窄律；steer/followUp/inject
 * 三通道词**不在场**是执法位：驱动侧单源律的结构锁，测试断言在册）。
 */
export const SDK_REQUEST_VERBS = ['hello', 'prompt', 'interrupt', 'decide', 'getEntries', 'sessions'] as const;
