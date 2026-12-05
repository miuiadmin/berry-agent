/**
 * 核心事件 data 形状（05 篇 §1.1 表格 data 关键字段列的类型化）。
 *
 * 分域纪律：本文件只定 **owner=session 与 append 流水线裁腿必需** 的形状
 * （user/message·assistant/message·tool/call·tool/result 四形是预算刀裁腿面）；
 * 其余宿主件自管类型（todo/write 归 conversation、approval/*·sandbox/mode 归
 * safety、gate/decision 归 tools、llm/usage 归 llm、plugin/uninstalled 归 host）
 * 随各件落码自定——契约先于实现的纵切序不要求一次全列。
 */
import type { EventSource, TurnEndReason } from '../contracts/index.js';

/** 内容块四形（结构对齐 pi-ai 消息块；session 不 import llm——投影形状自有，llm 侧收口适配） */
export type ContentBlock = TextBlock | ThinkingBlock | ImageBlock | ImageRefBlock;

/** 文本块 */
export interface TextBlock {
  readonly type: 'text';
  readonly text: string;
}

/** 思考块（模型推理轨迹——assistant 侧） */
export interface ThinkingBlock {
  readonly type: 'thinking';
  readonly thinking: string;
}

/** 图像块（dataUrl/base64 载荷——预算刀超帽时落占位对象） */
export interface ImageBlock {
  readonly type: 'image';
  readonly data: string;
  readonly mimeType?: string;
}

/**
 * 图片引用块（剪贴板附件批——03 §10.4 ⑤）：受理位铸形的 sha256 内容寻址
 * 引用，timeline 活数组与 durable 事件同形单一正则形（timeline 从不持粘贴
 * 图 base64）；投影输出恒引用形，再水化单点在请求组装转换位
 * （convertToLlm 族——05 §3.1 再水化注）。结构对齐 contracts
 * ImageRefContent（session 投影形状自有纪律——形状对齐非类型引用）。
 */
export interface ImageRefBlock {
  readonly type: 'image-ref';
  /** 内容寻址引用（值形 `sha256:<64 位小写十六进制>`——词法执法在受理链） */
  readonly ref: string;
  readonly mimeType: string;
  /** 原始字节数（受理位嗅探后计量——审计位，非投影计量） */
  readonly bytes: number;
}

/** turn/start 的 data（空对象——起点即事件自身） */
export interface TurnStartData {
  // 无字段：一轮开始无附加语义（轮语境由 request/header 承载）
}

/** turn/end 的 data */
export interface TurnEndData {
  /** 终因闭集（可扩展——contracts TurnEndReason） */
  readonly reason: TurnEndReason;
}

/** user/message 的 data */
export interface UserMessageData {
  /** string 或内容块数组（对齐 pi-ai UserMessage 形状） */
  readonly content: string | readonly ContentBlock[];
  /** 输入归因（contracts EventSource 闭集——投影 treatedAsUser 判据） */
  readonly source?: EventSource;
}

/** assistant/message 的 data（组装完成后落账——toolCall 块不内联，由 tool/call 事件唯一承载） */
export interface AssistantMessageData {
  /** 模型响应内容块（text/thinking——不含工具调用） */
  readonly content: readonly ContentBlock[];
  /** 本次调用计量（pi-ai usage 形状原样快照） */
  readonly usage?: unknown;
  /** 停止原因（pi-ai stopReason 原样） */
  readonly stopReason?: string;
  /** 被打断（interrupt——与 aborted 终因分立的事实位） */
  readonly interrupted?: boolean;
  /** 失败说明（stopReason=error 终态轮的错误文本——2KiB 小帽独立计帽，05 §1.1 表注） */
  readonly errorMessage?: string;
  /**
   * 响应实录位（05 §1.1〔2026-09-15 FX-4 兑现批〕）：pi-ai 终值报文必带
   * provider/model（contracts AssistantMessage 收口为可选形），组装落账时随
   * 事件可选带出——缺席不带，旧日志读侧同视零迁移。
   * 审计位字段：不进投影白名单/模型上下文（§3.1 字段级白名单律——增字段默认审计位）。
   */
  readonly provider?: string;
  /** 响应实录位（同上——provider 内模型 id）：消费位 = llm/usage run 路桥接的 model 实录供源 */
  readonly model?: string;
}

/** tool/call 的 data（arguments 存原始未解析字符串——审计保真） */
export interface ToolCallData {
  readonly toolCallId: string;
  readonly name: string;
  readonly arguments: string;
}

/** tool/result 的 data（一调用一结果） */
export interface ToolResultData {
  readonly toolCallId: string;
  /** 结果内容（文本或块数组——预算刀截腿面） */
  readonly content: string | readonly ContentBlock[];
  /** 执行失败标记（true = 模型可见的错误结果） */
  readonly error?: boolean;
  /** 结果元数据（任意 JSON——不计入模型可见面） */
  readonly meta?: unknown;
}

/** request/header 的 data（完整请求信封快照） */
export interface RequestHeaderData {
  /** 模型与采样配置快照 */
  readonly config: unknown;
  /** 系统提示词全文 */
  readonly systemPrompt: string;
  /** 工具 schema 清单（当次请求面） */
  readonly toolSchemas: readonly unknown[];
  /** 快照成因：initial（首请求）/ resume（恢复续跑）/ change（运行中配置变更） */
  readonly reason: 'initial' | 'resume' | 'change';
}

/** session/end-seed 的 data（空对象——边界即事件自身 seq，05 §5.0） */
export interface EndSeedData {
  // 无字段：fork 种子边界标记
}

/** llm/retry 的 data（owner=session——llm 模块不知道驱动存在，注册走核心词汇） */
export interface LlmRetryData {
  /** 第几次重试（1 起；hook-stop 形可为 0——钩子首错即止非达帽形，05 篇批 E 同笔） */
  readonly attempt: number;
  /** 退避帽 */
  readonly maxAttempts: number;
  /** 本次退避延迟（毫秒；scheduled 形态含抖动后实延迟） */
  readonly delayMs: number;
  /** 阶段：scheduled（退避排定）/ aborted（退避中被取消）/ exhausted（达帽放弃） */
  readonly phase: 'scheduled' | 'aborted' | 'exhausted';
  /** 失败说明（exhausted 随行末次错误） */
  readonly errorMessage?: string;
  /** 重试决策者（批 E——agent_request_error 钩子落账面）：transient 腿（宿主判桶）落 'host'、钩子 retry 腿落 'hook'；overflow 腿不落；缺席只属批 E 前旧档会话，读面宽容 */
  readonly decidedBy?: 'host' | 'hook';
  /** 重试类目：transient（瞬时错）/ overflow（溢出兜底复用本词作遮蔽信封）/ hook（钩子 retry 腿——救回 non-retryable/quota 桶时不误读 transient 缺省形）/ hook-stop（钩子 stop 终止——非达帽形）/ auth-refresh（宿主凭证刷新联动腿的刷新重试——04 §3.3 条 8，B3 批；刷新失败/不可行不落本词——无重试行为发生）；缺省 transient 旧日志读侧同视 */
  readonly reason?: 'transient' | 'overflow' | 'hook' | 'hook-stop' | 'auth-refresh';
  /**
   * 溢出腿终态的自救结果（批 C·⑤——05 §1.1 llm/retry 词行 2026-12-05 批注 + 主控补充注）：
   * 仅 `phase=exhausted ∧ reason=overflow` 形可选携带。nothing = 压无可压（本会话没有
   * 可压缩的早期对话——首任务即占满窗口形）/ failed = 自救执行失败 / insufficient =
   * 压缩成功续入后仍超限。用户面回执（态④）自此取本结构位，不再解析 errorMessage 的
   * 「retry 放弃：<outcome>」文案前缀（前缀维持向后兼容、不再作契约）。三值闭集；
   * 归因形〔e〕（压缩成功续入后以异桶终错——此处 reason 表归因非败因）同落本组合
   * 而**不携**本位——读侧缺位即「非三形」；其余 phase / reason 组合不携本位。
   */
  readonly rescue?: 'nothing' | 'failed' | 'insufficient';
}
