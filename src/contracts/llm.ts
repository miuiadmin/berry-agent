/**
 * L0 contracts — LLM 边界消息基础件（04 篇 §3 StreamFn 契约 + §5 模型层）。
 *
 * 承 berry 同款关键决策：agent loop 不 import llm（02 篇 §4.2 关键不依赖第
 * 一条），StreamFn 签名与消息形状收进 contracts——pi-ai 产生的消息值可原样
 * 赋给这里的类型（标准三角色零转换直通）。
 *
 * 兼容策略：字段取 pi-ai 1.0.4 对应接口的**超集兼容子集**——本文件要求的
 * 必填字段在 pi-ai 中全部存在且同名同型（2026-10-08 跨 1.0 major 复核：
 * pi-ai→repo 方向赋值仍成立）；pi-ai 独有的字段（api/responseModel/
 * deferred 等）不在此收口，多出的字段对结构化赋值透明。
 */

/* ---------------- 内容块（assistant 内联 / user 附件） ---------------- */

/** 文本块（user/assistant/toolResult 通用） */
export interface TextContent {
  type: 'text';
  text: string;
  /** 供应商侧文本签名（回放用；透传） */
  textSignature?: string;
}

/** 思考块（仅 assistant；供应商推理内容回放） */
export interface ThinkingContent {
  type: 'thinking';
  thinking: string;
  /** 供应商不透明签名（推理上下文复用；透传） */
  thinkingSignature?: string;
  /** 安全过滤已遮蔽的思考（加密载荷存 thinkingSignature 透传回 API） */
  redacted?: boolean;
}

/** 图片块（多模态附件；base64 数据） */
export interface ImageContent {
  type: 'image';
  data: string;
  mimeType: string;
}

/** 音频内容块（工具结果中的结构化音频载荷）。 */
export interface AudioContent {
  type: 'audio';
  data: string;
  mimeType: string;
}

/** 嵌入资源内容块（工具结果中的结构化资源载荷，文本型携 text、二进制型携 blob）。 */
export interface ResourceContent {
  type: 'resource';
  resource: { uri: string; text?: string; blob?: string; mimeType?: string };
}

/** 资源链接内容块（工具结果中的结构化 URI 链接载荷）。 */
export interface ResourceLinkContent {
  type: 'resource_link';
  uri: string;
  name?: string;
  mimeType?: string;
}

/** 工具结果内容块联合（文本、图片、音频、嵌入资源与资源链接）。 */
export type ToolResultContentBlock = TextContent | ImageContent | AudioContent | ResourceContent | ResourceLinkContent;

/**
 * 图片引用块（user 剪贴板附件专用——引用形非内联 base64；真源 03 §10.4 剪贴板
 * 附件批注⑤）。受理位铸：webui/SDK submit 受理链落 sha256 内容寻址附件库后铸
 * 本块入 content——timeline 活数组与 durable 事件同形单一正则形（timeline 从不
 * 持粘贴图 base64）；投影输出恒保持引用形、重播种重建侧同律——再水化单点 =
 * 请求组装转换位（convertToLlm 族）读附件库还原 ImageContent base64，文件缺席
 * 降「[图片已不可用]」文本占位；百字节级体量对 60KiB 预算刀恒过刀（05 §1.2
 * 条 4 注——base64 超帽占位规则只辖 read 工具/MCP 桥等非受理位路径）。
 */
export interface ImageRefContent {
  /** 判别字面量：图片引用块（独立成员——非在 image 块上拼可选字段） */
  type: 'image-ref';
  /** 附件库内容寻址键（`sha256:` + 64 位十六进制——附件库文件名去扩展名即本值） */
  ref: string;
  /** 声明 MIME（受理位魔数嗅探核验过的族：PNG/JPEG/GIF/WebP） */
  mimeType: string;
  /** 原始字节数（受理位 base64 解码后计量——呈现面/审计面用） */
  bytes: number;
}

/**
 * 工具调用块（仅 assistant 内联；arguments 已是解析后的对象）。
 * argumentsError（pi-ai 同构字段，2026-12-01 升级随迁）：模型实参终态文本不是合法
 * JSON 对象时在场——此时 arguments 恒为 `{}`，本字段携上游诊断（含模型原文）。
 * 消费位 = agent 工具批执行腿（04 §7 schema 段的模型侧前腿——进守门之前即拒）。
 */
export interface ToolCallBlock {
  type: 'toolCall';
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  readonly argumentsError?: string;
}

/* ---------------- 用量与终态 ---------------- */

/**
 * 一次 LLM 调用的 token 用量（pi-ai 同构）：cacheRead/cacheWrite 独立拆桶，
 * cacheWrite1h（仅 Anthropic 上报拆分）与 reasoning（已含于 output，供应商
 * 不报则缺省）为可选子集。
 */
export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** cacheWrite 中 1h 保留的子集（仅 Anthropic 上报拆分） */
  cacheWrite1h?: number;
  /** 推理 token 子集（已含于 output；供应商不报则缺省） */
  reasoning?: number;
  totalTokens: number;
  /** 费用（供应商可解析时填充） */
  cost?: { total: number; input?: number; output?: number; currency?: string };
}

/**
 * 计量四桶形（05 篇 §1.1 llm/usage 事件载荷 usage 字段形）：input/output/
 * cacheRead/cacheWrite 四桶必落（供应商恒报），cacheWrite1h/reasoning 上报才落；
 * totalTokens（派生）与 cost（折算）**不入账**——token 原始值入账、货币折算
 * 在投影查询做（价格表更新不回改历史）。
 */
export interface UsageBuckets {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** cacheWrite 中 1h 保留的子集（仅 Anthropic 上报拆分；上报才落） */
  cacheWrite1h?: number;
  /** 推理 token 子集（已含于 output；上报才落） */
  reasoning?: number;
}

/**
 * 在窗口径 token 全和（05 篇 §2.1 阈值段 2026-12-05 批注【批 A·①】；07 篇 L278
 * 注⑪ 真源句）：`input + output + cacheRead + cacheWrite`——上下文槽呈现构造位
 * （`context_usage.usedTokens`）与自动压缩判阈供笔位共调的**单源纯函数**（契约面，
 * 两处不各写一遍）。与 pi-ai `totalTokens` 同向：pi-ai 归一化后 `input` 不含缓存
 * 两桶，长会话缓存命中时只看 input 会系统性低估——「底栏满格仍不触发」即此缝。
 *
 * 缺桶 / 非数按 0 计（只在求和侧——逐桶判数，坏形不产 NaN）；入参取偏形：落账
 * 原值可能缺桶、判阈供笔四桶为可选位。
 */
export function inWindowTokensOf(
  usage: Partial<Pick<Usage, 'input' | 'output' | 'cacheRead' | 'cacheWrite'>> | null | undefined,
): number {
  const bucket = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
  return bucket(usage?.input) + bucket(usage?.output) + bucket(usage?.cacheRead) + bucket(usage?.cacheWrite);
}

/**
 * LLM 调用终态（pi-ai 同构七值）。
 * loop 只消费 error/aborted（终态短路）与 length（截断防御）；
 * deferred 是 pi-ai deferred completions（响应延期）透传值——上游 1.1.0
 * 零真实渠道实现（仅契约+faux 测试件），主仓无请求声明位，桩位语义 =
 * 意外到达与 stop 同族自然收 completed（04 §2 pi-1 桩位批——真源）。
 */
export type StopReason = 'pending' | 'stop' | 'length' | 'toolUse' | 'error' | 'aborted' | 'deferred';

/**
 * 错误四桶（04 §3.5 表）。词汇归 contracts 单源（批 11b 契约先行）：唯一实现
 * 在 llm（classifyError 纯函数表），conversation（runTurns 重试循环与溢出
 * 兜底）经装配注入消费同形——两侧零词汇漂移（04 §3.5 消费通路条款）。
 * transient/non-retryable/quota 是消费动作桶（每桶一个动作无歧义态），
 * overflow 只分类不消费（动作挂溢出兜底纵切 04 §3.4）。
 */
export type ErrorBucket = 'transient' | 'non-retryable' | 'quota' | 'overflow';

/**
 * length 截断宿主兜底文案（单源）：供应商 stopReason=length 且 errorMessage 缺席时
 * 写进消息本体，使 durable 落库 / 投影拉取 / message_end 事件三路同源可见。写入位
 * 在 agent（流终值落位与 loop 截断防御腿），判读位在 llm（错误桶判定的宿主补丁
 * 正则须显式排除本串——length 终值进判桶后它会进文案正则面，普通 max_tokens
 * 截断不得被判溢出）。agent 与 llm 无相互边，故居契约面单源（ccr-marker 同律）。
 */
export const LENGTH_TRUNCATED_MESSAGE = '输出被上下文窗口截断（stopReason=length）';

/* ---------------- 三角色消息 ---------------- */

/**
 * 用户消息（content 允许纯文本或图文块数组）。
 * source 归因复用会话事件词汇闭集 EventSource（05 §3.1 单源——durable 落账
 * 与 LLM 边界同一名；pi-ai UserMessage 不带此字段，多出字段对直通透明）。
 */
export interface UserMessage {
  role: 'user';
  // 两条图路径分立并存：粘贴图走 image-ref 引用块（受理位铸——03 §10.4 批注⑤，
  // 投影恒引用形、请求组装位再水化）；read 工具/MCP 桥产物走内联 image 块
  content: string | (TextContent | ImageContent | ImageRefContent)[];
  /** Unix 毫秒时间戳 */
  timestamp: number;
  /** 输入归因（缺省视为 'user'；投影带出、durable 原样落账） */
  source?: import('./types.js').EventSource;
  /**
   * 幂等去重键（05 §1.1 user/message 行：调用方自选、可选字段——serve 面
   * 幂等 admit 语义真源 05 §3.5；UI 侧不带零影响）。子代理审批挂起通知等
   * 「恰一条」机器注入以本键承载去重判据（04 §10）。
   */
  dedupeKey?: string;
}

/** 助手消息（流式组装终值；stopReason=error/aborted 时错误即数据，见 AssistantStream） */
export interface AssistantMessage {
  role: 'assistant';
  content: (TextContent | ThinkingContent | ToolCallBlock)[];
  usage: Usage;
  stopReason: StopReason;
  /** Unix 毫秒时间戳 */
  timestamp: number;
  /** 模型标识（provider 内模型 id；llm 模块解析） */
  model?: string;
  /** 供应商标识 */
  provider?: string;
  /**
   * 生效思考档实录（pi-5——05 §1.1 生效档实录位）：值 = clampThinkingLevel
   * 夹取后**生效档**（请求声明值 vs 生效值分立——声明值在 request/header
   * 快照；夹降形照实入账，如声明 xhigh 在无 map 渠道入账 high）。缺席语义：
   * 前置拒绝合成流（钩子段查/模型解析失败/在飞帽）与历史旧日志——无请求
   * 即无生效档；真实发出请求的流恒带（请求档缺席归一 'off'）。
   */
  thinkingLevel?: ThinkingLevel;
  /** stopReason=error/aborted 时的错误说明（错误是数据契约之一） */
  errorMessage?: string;
  /**
   * 错误码（04 §3.5 判定序的机器判定位）：宿主合成错误携带 LLM_ 码（如
   * LLM_INFLIGHT_LIMIT 帽拒绝）；provider 真错误码归一挂 provider 钩子纵切。
   * classifyError 判定时在场码优先、文案正则兜底。
   */
  errorCode?: string;
  /** 脱敏诊断（恢复与审计用） */
  diagnostics?: unknown[];
}

/** 工具结果消息（与 assistant 内 toolCall 按 toolCallId 配对） */
export interface ToolResultMessage {
  role: 'toolResult';
  toolCallId: string;
  toolName: string;
  /** 内容块（R119：text/image + MCP 结构化三员——呈现层按块型出占位摘要） */
  content: ToolResultContentBlock[];
  isError: boolean;
  /** Unix 毫秒时间戳 */
  timestamp: number;
  /** 供日志/UI 的结构化明细（不进主上下文计费） */
  details?: unknown;
  /** 工具执行自身的用量（若可得上报；不进主上下文计费） */
  usage?: Usage;
  /**
   * 动作回执预留通道（03 §2.8 定名勘正——值恒诚实空的预留态即其名下属性）：
   * 装机/挂载类动作的工具结果携带本字段恒 `[]`（模型面动词不自动链 reload
   * ——动作时点回执不虚构）。换装时点的模型面通告走 LlmContext.toolFaceChange
   * 瞬态通道（pi-3 件 B）——两通道分立并存。
   */
  addedToolNames?: string[];
}

/** LLM 边界标准三角色（convertToLlm 透传的标准半边） */
export type Message = UserMessage | AssistantMessage | ToolResultMessage;

/* ---------------- 请求上下文与工具描述 ---------------- */

/** LLM 工具描述（parameters 为 JSON Schema——typebox 产物即此形状） */
export interface LlmTool {
  name: string;
  description: string;
  /** JSON Schema 参数描述（typebox 产物或等价 JSON Schema 对象；宽收 object 兼容构建器类型） */
  parameters: object;
}

/**
 * mid-convo 工具面变化瞬态通告（pi-3 件 B——03 §2.8「模型上下文通道启用
 * 语义」换装时点通告通道的本地形）。专用瞬态字段位而非宽 Message union
 * （本仓 union 现仅标准三角色）；不进 timeline、不落 durable——瞬态不
 * 重放，工具面真值由 request/header 边界制快照承载（重放以最后一条
 * request/header 为基准，新面全量直效）。pi-ai 类型映射（SystemMessage
 * toolsAdded/toolsRemoved 增量字段族）停在 llm 席 buildPiContext 单点。
 */
export interface ToolFaceChangeNotice {
  /** 可选通告文本（缺席时 llm 席组装缺省文案） */
  content?: string;
  /** 本请求新可用的工具完整定义（pi-ai 契约「Complete definitions」——非名账） */
  addedTools: LlmTool[];
  /** 本请求起不再可用的工具名清单 */
  removedToolNames: string[];
}

/** 单次 LLM 请求上下文（StreamFn 第一参数；04 §3） */
export interface LlmContext {
  systemPrompt?: string;
  messages: Message[];
  tools?: LlmTool[];
  /**
   * mid-convo 工具面变化瞬态通告（pi-3 件 B）：换装时点由宿主在请求组装位
   * 现算净差注入（净差空不注）；llm 席折叠为 mid-convo SystemMessage。会话
   * 粒度瞬态——同一 LlmContext 上多余一次换装由后笔覆盖前笔语义收口。
   */
  toolFaceChange?: ToolFaceChangeNotice;
}

/* ---------------- 模型层调用接缝（agent 与 llm 在此会合） ---------------- */

/**
 * 模型目录只读投影（listModels()/getModel() 返回形）：pi-ai Model 的应用友好
 * 子集——枚举/展示/能力判别所需字段直通，传输与 provider 配置面（baseUrl/
 * headers/samplingParams/compat）不披露（宿主数据只经服务面，03 篇 §3.2
 * 「防双实例」纪律的读侧配套）。
 */
export interface ModelInfo {
  /** 模型标识（"provider/model-id" 全形——resolveModel 可解析的同一名） */
  readonly id: string;
  /** 展示名（人类可读） */
  readonly name: string;
  /** 所属 provider id（目录分组用） */
  readonly provider: string;
  /** 是否推理模型（思考档位面可用性判据） */
  readonly reasoning: boolean;
  /** 输入模态清单 */
  readonly input: readonly ('text' | 'image')[];
  /** 上下文窗口（tokens） */
  readonly contextWindow: number;
  /** 单请求输出上限（tokens） */
  readonly maxTokens: number;
}

/** 思考档位（pi-ai 同构七值；xhigh/max 仅部分模型家族支持——会话态非 run 态，04 §5） */
export type ThinkingLevel = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** StreamFn 每次调用的选项（model 为模型 id 字符串——解析归 llm 模块，loop 不持模型对象） */
export interface StreamFnOptions {
  /** 模型 id（llm 模块解析为具体 provider/model；可逐轮替换） */
  model: string;
  thinkingLevel?: ThinkingLevel;
  /** 凭证（缺省 undefined 由 llm 层走持久化凭证链） */
  apiKey?: string;
}

/**
 * 模型层注入签名（llm 模块整体替换位——agent 与 llm 两模块的唯一会合点，故落在
 * contracts）。契约：**永不抛错**（04 §3）——一切失败编码为返回流的 error 终止
 * 事件 + 最终消息 stopReason='error'|'aborted' + errorMessage（AssistantStream
 * 契约注释）。这是 loop 零 try/catch 的契约根基：错误是数据不是异常。
 */
export type StreamFn = (
  context: LlmContext,
  options: StreamFnOptions,
  signal?: AbortSignal,
) => AssistantStream | Promise<AssistantStream>;

/* ---------------- 流式事件协议（AssistantStream） ---------------- */

/**
 * 流式事件（pi-ai AssistantMessageEvent 同构 12 型）。
 * 协议：正常形 `start` 先行 → 各内容块 start/delta/end 交错（partial 携带累计
 * 快照）→ 以 `done`（成功）或 `error`（stopReason=error/aborted）收尾。
 * **error 可无 start 前导**（04 §3 2026-09-14 定形）：provider 前置失败形
 * （请求创建失败）只发单个 `error` 即收尾——「start 先行」非流的隐含序约束，
 * 消费面终值落位须判占位在场（未见 start 走 append，不尾替换）。
 */
export type AssistantStreamEvent =
  | { type: 'start'; partial: AssistantMessage }
  | { type: 'text_start'; contentIndex: number; partial: AssistantMessage }
  | { type: 'text_delta'; contentIndex: number; delta: string; partial: AssistantMessage }
  | { type: 'text_end'; contentIndex: number; content: string; partial: AssistantMessage }
  | { type: 'thinking_start'; contentIndex: number; partial: AssistantMessage }
  | { type: 'thinking_delta'; contentIndex: number; delta: string; partial: AssistantMessage }
  | { type: 'thinking_end'; contentIndex: number; partial: AssistantMessage }
  | { type: 'toolcall_start'; contentIndex: number; partial: AssistantMessage }
  | { type: 'toolcall_delta'; contentIndex: number; delta: string; partial: AssistantMessage }
  | { type: 'toolcall_end'; contentIndex: number; toolCall: ToolCallBlock; partial: AssistantMessage }
  | {
      type: 'done';
      reason: Extract<StopReason, 'stop' | 'length' | 'toolUse' | 'deferred'>;
      message: AssistantMessage;
    }
  | { type: 'error'; reason: Extract<StopReason, 'aborted' | 'error'>; error: AssistantMessage };

/**
 * 流式响应：异步迭代事件 + 最终消息取值口。
 * 契约（04 §3「永不抛」，loop 零 try/catch 的根基）：**永不抛错**——一切失败
 * 编码为流内 `error` 终止事件 + 最终 AssistantMessage 的 stopReason='error'|
 * 'aborted' + errorMessage。错误是数据不是异常（金样回放轨的替换点 seam）。
 */
export interface AssistantStream {
  /** 迭代流事件（以 done/error 收尾后结束） */
  [Symbol.asyncIterator](): AsyncIterator<AssistantStreamEvent>;
  /** 取最终 AssistantMessage（流耗尽后 resolve；失败编码在 stopReason/errorMessage 上） */
  result(): Promise<AssistantMessage>;
}
