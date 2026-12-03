/**
 * core:sdk/acp — ACP（Agent Client Protocol）v1 agent 侧包装（03 §10.6 第四
 * 形态·CLI/SDK 进化批 A3 2026-11-09；`berry acp` 入口的件内承载）。
 *
 * 定位：本仓作为 ACP v1 agent 被编辑器/聚合器（Zed/paseo/hapi/t3 型宿主）
 * 驱动——行帧 JSON-RPC 手写反向位（10.1 正向位 + mcp 件反向位同栈第三例，
 * 零新增依赖）。方法词面**逐词对照官方 v1 schema 核验**（2026-11-09 批内
 * web 核验：initialization/session-setup/prompt-turn/tool-calls 四页——
 * protocolVersion 整数 1、`session/request_permission` 带前缀、permission
 * option kind `allow_always`〔非 always_allow〕、stopReason 闭集五值）。
 *
 * 与 MCP 形的分立（03 §10.6 两条款对照）：
 *  - **有直播线**：sink 收 event/ask 帧直推 session/update 通知与
 *    session/request_permission 服务端→客户端请求（MCP 形收集式 sink——零
 *    直播面；ACP 形结构性需要观众位）；
 *  - **审批双向**：ask → request_permission（options 映射 ApprovalDecideAnswer
 *    四值闭集：allow_once→approve / allow_always→always / reject_once→reject /
 *    cancelled→cancel），应答汇入跨入口审批竞速漏斗（serve decide 腿同蒙）；
 *    客户端不答/断线 = 既有 fail-closed 语义不豁免（backend.dispose 保守
 *    unavailable 收口）；**客户端以 JSON-RPC error 拒答同属无应答者档**——按
 *    unavailable 收场（backend.abandonAsk），不折成用户取消（2026-12-03 审批与
 *    受理边界批乙：修前折 decide 'cancel'，审计与闸文案把「应答者拒答」记成
 *    「用户取消、run 已打断」而 run 照常续行）。审批帧的 toolCall 取 ask 帧上的
 *    工具级明细（toolCallId = 核内 call id，与先前 tool_call 同号——客户端据此
 *    把审批卡挂到工具卡上；帧未携工具级明细时回落 approvalId）；
 *  - **prompt 晚应答**：session/prompt 受理得 ack 即挂 pending（ack 不回给
 *    客户端），run 终态到达才以 stopReason 应答。终态判据取驱动的重试收口信号
 *    （2026-12-03 批壬——与 TUI / webui 的「⚠ 持有档」同律）：agent_end
 *    (completed) → end_turn、agent_end(aborted) → cancelled 即结算；agent_end
 *    (failed) 只是持有档（驱动在可重试失败后先外推它，再进退避窗）——
 *    retry_wait_end {exhausted} 才以持有的失败结算（stopReason 为 length →
 *    max_tokens 成功回执；其余 -32603 + errorMessage）；retry_wait_end {aborted}
 *    （退避窗内被打断——驱动不再发 agent_end(aborted)）→ cancelled（B-2：
 *    官方 MUST「停止按钮不静默失效」）；{resumed} 撤销持有。
 *    **消费对账**（2026-12-03 挂账清零批乙）：completed 只结算本 run 链内确已消费的
 *    prompt（message_end 携同键 dedupeKey 到达）——终止型收场（工具批批内一致
 *    terminate，循环早于 followUp 排空 break）时留队的 prompt 由驱动续跑腿消费后随
 *    该段终态结算；修前第一段终态即全桶齐答 end_turn，后到的 prompt 在内容被处理
 *    前收到成功应答、回复 chunk 晚于应答（入口组合级锁在 dev 5038814 上实证）。
 *    **逐条提交回执兜底与撤回腿**（宿主 subscribePromptSettled / withdrawQueuedPrompt 注入在场）：
 *    终态事件链没覆盖到的挂起件按该条自己的 run 回执收口——error → -32603「run 异常终止：…」
 *    （未消费件先试撤回：成功则提示可安全重发、否则附条件句勿自动重发）、completed / failed 未消费
 *    → 先试撤回（成功提示可安全重发、未命中维持防御文案「输入未被处理…勿自动重发」）、injected /
 *    wake-refused → -32603「输入未被受理」、aborted → cancelled（未消费件先防御撤回；run 起跑即抛、
 *    收口信号未达等崩溃路径不再悬挂到连接收口）。
 *
 * 写出背压（ACP 多连接复用批）：writeMessage 写 output 返 false（对端不收）
 * 即入队等 drain，drain 恢复按序冲刷；恒塞面逾帽（缺省 5s）drain 缺席判
 * 传输面坏死退 1；收口清队列（死面零残留）。多连接复用形下后端 id 唯一档
 * （stdio 缺省 'acp'、socket 连接宿主赋 'acp-sock-<n>'——净除义务）。
 *
 * v1 基线集：initialize / session/new（cwd 受理律 + mcpServers 拒收形）/
 * session/prompt / session/cancel（通知）/ session/load（全量重放 + loadSession
 * 能力位闸）/ session/update（通知外推）/ session/request_permission（审批
 * 双向）。v1 可选方法族的其余成员（session/close、fs/*、terminal/* 等）
 * **不声明即不受理**——未知方法 -32601（挂账随真实客户端需求另裁）。未声明
 * 能力位的会话设置参数如实拒（2026-12-03 批丙）：本面不声明
 * sessionCapabilities.systemPrompt / additionalDirectories，session/new·load·resume
 * 携非 null 的 systemPrompt、或非空数组 / 非 null 非数组形的 additionalDirectories
 * 即 -32602（缺席与 null 等义；load 的拒收先于重放）——修前静默吞掉并照常建会话。
 *
 * 扩展方法（03 §10.6 2026-12-02 定形注 + 2026-12-04 彻底收官批甲——宿主注入在场才受理，
 * 缺席 -32601）。分两档：**官方 ACP v1 方法** = session/resume / session/list（两能力位按注入
 * 腿在场如实声明）/ session/set_mode / session/set_config_option；**berry 私有扩展方法** =
 * 官方下划线反域名形 `_io.github.miuiadmin.berry-agent/set_model`（在 initialize 的
 * agentCapabilities._meta 以 `"io.github.miuiadmin.berry-agent/set_model": true` 公告；旧占坑名
 * `session/set_model` 与旧 `_berry-agent/set_model` 已退役，回 -32601）。session/list
 * 取官方契约形——受理 cwd 过滤与 cursor 分页、回执携 nextCursor；面只管形状，
 * 归一与读取在装配腿（面不得 import context）。modelCatalog / modelOf 均注入时，
 * session/new·load·resume 应答携官方根级 `configOptions` 与官方扩展位 `_meta` 镜像
 * （`io.github.miuiadmin.berry-agent/models` / `io.github.miuiadmin.berry-agent/configOptions`——
 * berry acp 恒注入；旧根级自定义键 `models` 已撤除，彻底满足官方 MUST NOT 根级禁自定义键与
 * SHOULD 反域名命名规约）。session/resume 回执不带根级 sessionId
 *（官方 ResumeSessionResponse 无此键；2026-12-03 批戊收窄）。
 *
 * 入站帧三分界（2026-12-03 低级遗漏批甲——「通知形不出应答帧」只辖合法通知）：
 * 合法请求 / 通知（对象 + 非空字符串 method）走既有律；无 method 有 id 的帧——字符串
 * id 命中在飞 session/request_permission 的一律按该请求的应答处置（残缺应答 = 未识
 * 回复保守拒，即时 fail-closed 不悬置），不命中而携 result / error 键的是迟到 / 未知
 * Response 静默忽略（绝不对 Response 回 Error）；其余一切（非对象、method 非字符串
 * 或空串、非标量 id、params 在场且非对象、无 method 有 id 却既不命中在飞请求也不携
 * result / error 键）属坏请求对象，按 JSON-RPC 2.0 §4.2 回 -32600——id 为字符串 /
 * 有限数字回原值，null 照答 null，缺席或非标量回 id null（与坏行 -32700 同形；修前
 * 静默跳过，null 行还在分派位抛 TypeError）；坏请求对象判定先于「未初始化」闸。
 *
 * 官方合标态（2026-12-04 彻底收官批）：ACP v1 扩展律 MUST + SHOULD 偏离双清零（零根级自定义字段、
 * 私有方法下划线反域名、_meta 键反域名）；`session/cancel` 借队列/等位/微任务撤回腿全量合标回
 * `{ stopReason: "cancelled" }` 且零幽灵留队（StopReason 偏离清零）；tool_call 状态时机已对齐官方
 * ToolCallStatus（tool_execution_start 只发 pending、守门放行 tool_execution_admitted 才发
 * in_progress——04 §2 工具族第四型）。工具执行内部的二次升权审批（exec 件升权 ask）与放行后安全
 * 边界拒绝发生在放行之后，呈 pending → in_progress。
 *
 * 错误码表（03 §10.6 2026-12-02 对齐官方 v1 Errors 页——全表只用官方表内值）：
 * 坏行 -32700 / 坏请求对象·连接未初始化 -32600 / 方法未承载 -32601 / 形状坏参 -32602
 * （含未声明能力位的 systemPrompt / additionalDirectories、load / resume 在场 cwd 非绝对
 * 路径）/ 会话不存在·不活跃
 * -32002（携 data.sessionId + data.code）/ agent 侧失败与面自身 bug -32603（注册码
 * 携 data.code；run 以 failed 收口且 stopReason 为 length 时不走错误应答，回官方
 * stopReason "max_tokens" 成功回执）。data.code 是 berry 注册码的机器判定
 * 位（客户端勿解析 message）；通知形（无 id）各档均不应答、一律留诊断日志。
 * 传输面坏死三形同档（读侧 error / 写侧 error / 背压逾帽 → face 终值 1，其余
 * 连接受涉面为零——2026-12-03 批庚）；收口后流上的 error 监听不摘（迟到的
 * EPIPE 不逃逸成进程级崩溃）。
 */
import { randomUUID } from 'node:crypto';
import type { Readable, Writable } from 'node:stream';
import { isAbsolute } from 'node:path';

import { createSdkBackend, type SdkErrorFrame, type SdkRequest, type SdkWireFrame } from '../../src/channels/index.js';
import type { SdkHttpBridge } from './types.js';
import { BaseError, type AgentEvent, type ApprovalDecideAnswer } from '../../src/contracts/index.js';
import type { SdkPromptImage } from '../../src/channels/index.js';
import { SDK_PROTOCOL_VERSION } from '../../src/channels/index.js';

/* ---------------- ACP 协议常量（官方 v1 schema 核验位） ---------------- */

/** 已知 protocolVersion 集（v1 = 整数 1——回显制：请求值在集内即回显） */
const ACP_KNOWN_VERSIONS: readonly number[] = [1];

/** 服务端缺省 protocolVersion（请求值不在已知集时回本值——最新支持版） */
const ACP_DEFAULT_VERSION = 1;

/**
 * ACP 扩展反域名命名空间单源常量（03 §10.6 / 07 §8 2026-12-04 彻底收官批甲③）：
 * 遵循官方 ACP Extensibility / MCP 反域名规约，对齐公开仓地址（对外声明值位），杜绝手抄漂移。
 */
const ACP_EXT_PREFIX = 'io.github.miuiadmin.berry-agent';
const ACP_EXT_MODELS_KEY = `${ACP_EXT_PREFIX}/models`;
const ACP_EXT_CONFIG_OPTIONS_KEY = `${ACP_EXT_PREFIX}/configOptions`;
const ACP_EXT_SET_MODEL_CAP_KEY = `${ACP_EXT_PREFIX}/set_model`;
const ACP_SET_MODEL_METHOD = `_${ACP_EXT_PREFIX}/set_model`;

/**
 * JSON-RPC 2.0 / ACP v1 官方错误码（03 §10.6 2026-12-02 错误码对齐官方表——批内
 * web 核验 Errors 页与 schema ErrorCode 联合：面内不再出现表外码位）。
 *  - -32600 Invalid request：官方含「initialize 之前的请求」档（修前用 -32002——
 *    该码官方义为 Resource not found，对按码判义的客户端是误报）；
 *  - -32603 Internal error：官方注「Reserved for implementation-defined server
 *    errors」——agent 侧失败（动词位异常、run 失败）与面自身 bug 同归此码，注册码
 *    入 data.code 区分（修前业务错走 -32000——该码官方义为 Authentication
 *    required，按官方 SDK 解码的客户端会把任何业务失败当成要认证）；
 *  - -32002 Resource not found：会话不存在/不活跃（官方 SHOULD 携 data.sessionId）；
 *  - -32000 Authentication required：本面不发（authMethods 空）。
 */
const JSONRPC_PARSE_ERROR = -32700;
const JSONRPC_INVALID_REQUEST = -32600;
const JSONRPC_METHOD_NOT_FOUND = -32601;
const JSONRPC_INVALID_PARAMS = -32602;
const JSONRPC_INTERNAL_ERROR = -32603;
const ACP_RESOURCE_NOT_FOUND = -32002;

/**
 * 设置位请求侧注册码（03 篇 2026-12-01 设置位专门律②）：落账位以这两码抛出的拒收
 * 属「modelId 值为请求侧可修正的坏参」——折 -32602 + data.code；其余注册码（服务端
 * 故障类，如存储损坏）走 agent 侧失败档 -32603 + data.code，不按坏参档报。
 */
const SET_MODEL_REQUEST_SIDE_CODES: ReadonlySet<string> = new Set([
  'LLM_MODEL_SPEC_INVALID',
  'LLM_CREDENTIAL_UNCONFIGURED',
]);

/** 文本块内容帽（tool_call_update content 单块——超长工具输出截断披露） */
const TOOL_CONTENT_CAP_CHARS = 4096;

/** 写出背压 drain 超帽缺省（write 返 false 后 drain 缺席逾此值——传输面坏死） */
const DEFAULT_WRITE_DRAIN_TIMEOUT_MS = 5_000;

/** 工具名 → ACP ToolKind 粗分档（呈现提示位——前缀启发，非能力声明） */
function toolKindOf(name: string): string {
  if (/^(read|glob|grep|search|list|ls|cat|head|tail)/.test(name)) return 'read';
  if (/^(write|edit|patch|apply|sed)/.test(name)) return 'edit';
  if (/^(delete|rm|remove|unlink)/.test(name)) return 'delete';
  if (/^(move|rename|mv)/.test(name)) return 'move';
  if (/^(bash|exec|shell|run|spawn|make|npm|pnpm|git)/.test(name)) return 'execute';
  if (/^(fetch|web|http|curl)/.test(name)) return 'fetch';
  if (/^(think|plan)/.test(name)) return 'think';
  return 'other';
}

/**
 * 工具结果 → ACP 内容块族（text 拼接 + 帽截断；image 块直传 image content）。
 * content 两形：数组形（工具真结果）；字符串形（崩溃恢复为孤儿调用合成的占位
 * 结果——session/recover 写 `${outcome}: …` + error）按单文本块投影。
 */
function toolResultContentOf(result: { content?: unknown; isError?: boolean }): unknown[] {
  const blocks: unknown[] = [];
  const textParts: string[] = [];
  if (result.isError === true) textParts.push('[工具报错]');
  if (typeof result.content === 'string') {
    if (result.content !== '') textParts.push(result.content);
  } else if (Array.isArray(result.content)) {
    for (const block of result.content) {
      const b = block as { type?: string; text?: string; data?: string; mimeType?: string };
      if (b?.type === 'text' && typeof b.text === 'string') textParts.push(b.text);
      else if (b?.type === 'image' && typeof b.data === 'string')
        blocks.push({ type: 'image', data: b.data, mimeType: b.mimeType ?? 'application/octet-stream' });
    }
  }
  const text = textParts.join('\n');
  if (text !== '') {
    const capped = text.length > TOOL_CONTENT_CAP_CHARS ? `${text.slice(0, TOOL_CONTENT_CAP_CHARS)}\n[超长截断]` : text;
    blocks.unshift({ type: 'text', text: capped });
  }
  return blocks.map((content) => ({ type: 'content', content }));
}

/**
 * durable `tool/call.arguments` → ACP rawInput（官方 rawInput 为对象）。真写者存
 * JSON 串（conversation wiring）；解析失败（如被预算刀截断）回落空对象。
 */
function rawInputOf(argumentsValue: unknown): Record<string, unknown> {
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
  if (isRecord(argumentsValue)) return argumentsValue;
  if (typeof argumentsValue !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(argumentsValue);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** ask 帧型窄化速记 */
type AskFrame = Extract<SdkWireFrame, { kind: 'ask' }>;

/**
 * 逐条提交回执（AcpFaceOptions.subscribePromptSettled 的监听载荷——03 §10.6 2026-12-03 挂账
 * 清零批乙）：`error` 档携 `message`（诊断文案——崩溃原因 / 会话已收口）；其余档为驱动
 * SubmitResult 的 status 原词。
 */
export interface PromptSettled {
  readonly sessionId: string;
  /** 该条 prompt 的幂等键（面自铸的 acp-<uuid>——与桶内条目精确命中） */
  readonly messageId: string;
  readonly status: 'error' | 'completed' | 'failed' | 'aborted' | 'injected' | 'wake-refused' | (string & {});
  readonly message?: string;
}

/* ---------------- 构造面 ---------------- */

/** ACP 面选项（acp-entry 组合根注入——bridge/createSession 与 mcp 形同族） */
export interface AcpFaceOptions {
  /** 传输流对（stdio 形 = process stdin/stdout——一行一 JSON-RPC 消息） */
  readonly io: { readonly input: Readable; readonly output: Writable };
  /** 装配桥（host 侧 createServeBridge 产物——三形态共用形） */
  readonly bridge: SdkHttpBridge;
  /**
   * session/new 的会话铸造位（cwd 受理律：官方 MUST absolute——本位收归一
   * 后铸会话，workspaceRoot 锚即 cwd〔acp-entry 注入 manager.create +
   * canonicalWorkspaceRoot 归一——A4 宿主项目上下文段的发现锚由此而来〕）
   */
  readonly createSession: (cwd: string) => string;
  /** agentInfo 披露（name/version——版本真值归宿主装配层；name 系对外声明值位） */
  readonly serverInfo: { readonly name: string; readonly version: string };
  /**
   * 通道后端 id（缺省 'acp'——stdio 连接恒用缺省；多连接复用形下 socket
   * 连接由宿主赋 `acp-sock-<n>` 唯一档〔ACP 多连接复用批〕：channels
   * removeBackend 按 id 首匹配摘除，重复 id 会错摘他人——唯一化是净除义务
   * 非装饰）
   */
  readonly backendId?: string;
  /**
   * 写出背压 drain 超帽（毫秒——缺省 5000；测试确定性注入位，不进 CLI/env
   * 面）。output.write 返 false 后协议行入队等 drain，逾帽未恢复即判传输面
   * 坏死（face 终值 1）——对端恒塞 = 线已死的诚实呈现，不无限积压内存。
   */
  readonly writeDrainTimeoutMs?: number;
  /** 诊断日志位（传输面 warn——宿主注入 stderr logger；缺席静默） */
  readonly log?: (message: string) => void;
  /**
   * 附件库只读读腿（03 §10.6 2026-12-03 挂账清零批甲——session/load 重放带图用户消息）：
   * 将 durable `user/message` 的 `image-ref` 引用块再水化为 image 内容块（字节转 base64 +
   * mimeType）。读腿缺席 / 返回 null / 读取抛错时以文本块 `[图片附件不可用]` 占位，不静默丢图、
   * 不中断其余历史重放。`berry acp` 装配在附件库在场时注入 `stack.attachments.read`（memory 形缺席）。
   */
  readonly readAttachment?: (ref: string) => { readonly bytes: Uint8Array; readonly mimeType: string } | null;
  /**
   * 聚合端契约六注入位（2026-11-10 深度适配批 + 2026-12-04 彻底收官批甲——模型轴三位 + 会话动词三位）：
   * session/new|load|resume 响应携官方 `configOptions` 与反域名 `_meta` 镜像（撤除旧根级 `models`）、
   * `session/set_config_option` 与 `_io.github.miuiadmin.berry-agent/set_model` 落 durable 事件、
   * `session/set_mode` 走沙箱档轴。全部可选——缺席时这些扩展面降级隐藏（`configOptions`/`_meta` 不发、
   * `set_*` 方法 -32601）。消费位实况（hapi 0.36.5 / 0.36.7 二进制取证，2026-12-03 三层分记 +
   * 2026-12-04 补摘）：berry 会话包装类不调 set_*；后端是 hapi 共享 ACP 适配类，其
   * `extractModelConfigOption` 可直接自官方 `configOptions` 提取模型清单与当前值。证据档：
   * 设计文档/.agents/research/2026-12-02-hapi-ACP错误码消费位证据.md 第四、五、六节。
   */
  readonly modelCatalog?: () => ReadonlyArray<{ id: string; name: string }>;
  readonly modelOf?: (sessionId: string) => string;
  /**
   * 模型落账位（`session/set_config_option` 与 `_io.github.miuiadmin.berry-agent/set_model` 两形共脚）。
   * **拒收契约**（03 篇 2026-12-01 设置位专门律 + 2026-12-02 错误码对齐官方表）：请求侧可修正的拒收以
   * `LLM_MODEL_SPEC_INVALID` / `LLM_CREDENTIAL_UNCONFIGURED` 两码的 BaseError 抛出
   * （07 ux-4 批注②）——面折 -32602、码入消息与 data.code，连接存活续答；其余注册
   * 码折 -32603 + data.code；非注册码异常折 -32603 不带码。会话不存在/不活跃由面
   * 在触达本位前拒（-32002 + data.sessionId + data.code）。抛出即不落账。
   */
  readonly setModelSpec?: (sessionId: string, spec: string) => void;
  /**
   * 逐条提交回执兜底（03 §10.6 2026-12-03 挂账清零批乙——宿主注入；缺省缺席 = 无兜底）：宿主在
   * `createServeBridge` 发起 `stack.submitText` 时给每条 `messageId` 挂接它自己的 run promise，
   * 结算后通知面。面只按自身挂起桶内精确 `messageId` 命中处置——不依赖驱动快照或定时延后
   * （驱动回执链保证：种子件搭自己起的 run〔含并发帽排队等待〕、busy steer 件搭在飞 run、候跑件
   * 搭续跑链——每条 prompt 的回执恰在消费它的 run 链结算时结算）。返回退订函数（面收口时调）。
   *
   * `status` 字面集 = 宿主合成词 `error`（`submitText` 返回 `undefined` / run promise 拒绝——
   * 非 SubmitResult 成员）+ 驱动 SubmitResult 原词 `completed` / `failed` / `aborted` / `injected` /
   * `wake-refused`（宿主原样转发、不另造归一词）。
   */
  readonly subscribePromptSettled?: (listener: (settled: PromptSettled) => void) => () => void;
  /**
   * 按幂等键撤回尚未消费的排队 / 并发帽等位 / 微任务在途输入（03 §10.6 2026-12-04 彻底收官批乙①）：
   * 仅当确已撤出（该条从未进入任何 run 且绝不随后续输入带入）返 `true`；缺席或不在队返 `false`。
   * 注：复用 `createServeBridge` 时须同注 `onPromptSettled` / `subscribePromptSettled` 以覆盖微任务窗。
   */
  readonly withdrawQueuedPrompt?: (sessionId: string, messageId: string) => boolean;
  /**
   * 跨连接会话中断协同广播订阅位（03 §10.6 2026-12-04 彻底收官批乙②）：他连接触发 `session/cancel`
   * 时通知本面立即撤回自身桶内未消费条目并答 `{ stopReason: "cancelled" }`；返回退订函数（面收口时调）。
   */
  readonly subscribeSessionInterrupted?: (listener: (sessionId: string) => void) => () => void;
  /**
   * 沙箱档落账位（session/set_mode 扩展面消费）。**拒收契约**（03 篇 2026-12-02
   * 会话动词错误面专门律）：会话不存在/不活跃由面在触达本位前拒（-32002 +
   * data.sessionId + data.code）——本位只管落账；本位抛出的注册码折 -32603 +
   * data.code，非注册码折 -32603 不带码（消息前缀「沙箱档切换失败」）。
   */
  readonly setSandboxMode?: (sessionId: string, mode: 'read-only' | 'workspace-write' | 'danger') => void;
  /**
   * 会话幂等续接位（session/resume 扩展面消费）。**拒收契约**（03 篇 2026-12-02
   * 会话动词错误面专门律）：会话不存在/不活跃由面在触达本位前拒（同上形）；本位
   * 抛出的注册码折 -32603 + data.code，非注册码折 -32603 不带码（消息前缀
   * 「会话续接失败」）。
   */
  readonly resumeSession?: (sessionId: string) => void;
  /**
   * 会话清单投影位（session/list——03 篇 §10.6 2026-12-02 能力位转报批注戊）。入参 = 面已过
   * 形状校验的过滤与分页位（缺席即不传）。回执二选一：`ok: true` 携一页行与 `nextCursor`
   * （null = 末页）；`ok: false` 携 reason——'cwd' 请求 cwd 归一失败、'cursor' 游标不可
   * 解码——属请求侧坏参，面折 -32602 不带 data（message 即错误消息）。其余抛出走 agent
   * 侧失败档（-32603）。行形：id + 展示题（空值 null 诚实缺席——装配位经
   * sessionDisplayTitleOf 合并与 sanitizeTitleText 净化，05 §9 读路单源）+ 末活动时刻
   * （epoch 毫秒——面折 ISO 8601 外发）+ 工作目录（恒携——官方 SessionInfo.cwd 必携：
   * 有根行 = 工作区根，无根行 = 本进程工作区锚）。
   */
  readonly listSessions?: (query: { cwd?: string; cursor?: string }) =>
    | {
        ok: true;
        sessions: ReadonlyArray<{ id: string; title: string | null; lastActivityAt: number; cwd: string }>;
        nextCursor: string | null;
      }
    | { ok: false; reason: 'cwd' | 'cursor'; message: string };
}

/** ACP 面产物（后端 + 终局 promise + 收口——serve/MCP 形同族三件） */
export interface AcpFaceHandle {
  /** 通道核注册面（UiBackend 契约件——宿主 stack.channels.addBackend 消费） */
  readonly backend: ReturnType<typeof createSdkBackend>['backend'];
  /** 协议核观测面（测试/诊断单源——HTTP/MCP 形同款观测位） */
  readonly core: ReturnType<typeof createSdkBackend>['core'];
  /** 终局（EOF 优雅 0 / 传输面坏死 1——含写出背压逾帽）——宿主 await 后走运行时退出序 */
  readonly done: Promise<number>;
  /** 收口（幂等）：解挂输入监听 + 后端 dispose（在飞 ask 保守 unavailable + 核关闭） */
  dispose(): void;
}

/**
 * 起 ACP v1 agent 面：一行一 JSON-RPC 消息（请求/通知进、应答/通知/服务端
 * 请求出）。直播线常开（与 MCP 收集式 sink 分立）：event/ask 帧即达即推。
 */
export function runAcpFace(options: AcpFaceOptions): AcpFaceHandle {
  /* —— 聚合端扩展腿回执块（模型目录 / 生效模型两注入位在场才发——缺席两键俱缺席）—— */

  /** 官方 configOptions 与反域名 _meta 模型镜像组装 */
  const sessionModelBlocks = (sessionId: string): Record<string, unknown> => {
    if (options.modelCatalog === undefined || options.modelOf === undefined) return {};
    const catalog = options.modelCatalog();
    const current = options.modelOf(sessionId);
    const models = {
      availableModels: catalog.map((model) => ({ modelId: model.id, name: model.name })),
      currentModelId: current,
    };
    const configOptions = [
      {
        id: 'model',
        name: 'Model',
        type: 'select',
        category: 'model',
        currentValue: current,
        options: catalog.map((model) => ({ value: model.id, name: model.name })),
      },
    ];
    // 官方扩展位镜像（03 §10.6 2026-12-04 彻底收官批甲①③）：撤除旧根级自定义键 models，
    // 回执只含官方规范根字段 configOptions 与官方反域名 _meta 镜像（MUST + SHOULD 偏离双清零）
    return {
      configOptions,
      _meta: {
        [ACP_EXT_MODELS_KEY]: models,
        [ACP_EXT_CONFIG_OPTIONS_KEY]: configOptions,
      },
    };
  };

  /** configOptions 单源重组(set_config_option 回执用) */
  const modelConfigOptions = (sessionId: string): Array<Record<string, unknown>> => {
    const blocks = sessionModelBlocks(sessionId);
    return (blocks.configOptions as Array<Record<string, unknown>>) ?? [];
  };
  const log = options.log ?? (() => {});

  // —— 连接级状态（行解码环与直播路由共用的单连接状态机位）——
  let closed = false; // 收口幂等位（dispose/EOF/error 三路单次）
  let initialized = false; // initialize 先行律执法位
  let liveMsgCounter = 0; // 直播助手消息 id 游标（连接级单调累加——messageId 须逐消息唯一，不随消息归零）
  /**
   * 各会话当前的助手消息锚（按会话分账——03 §10.6 2026-12-02「ACP 续接与直播
   * 数据面码面勘正批」丁：一连接多会话并发流交错时回复不被裂成两个 messageId、
   * 不与另一会话的 id 串用）。助手 message_end / agent_end 清锚不清游标。
   */
  const assistantAnchor = new Map<string, string>();
  let serverRequestId = 0; // 服务端→客户端请求 id 游标（request_permission——JSON-RPC 请求 id 按连接计域）
  /** roundtrip 应答捕获位（受理事务内收 ack/error/entries/sessions/hello 应答帧；直播帧旁路） */
  let capturingAnswer: { take: (frame: SdkWireFrame) => boolean } | undefined;
  /**
   * pending session/prompt 条目（按会话聚桶——2026-12-03 挂账清零批乙条目化）：`consumed` =
   * 该输入已被某 run 段消费（message_end 携同键 dedupeKey 到达）。agent_end(completed) 只结算
   * 已消费条目（未消费者留队——由驱动续跑腿消费后随该段终态结算，或 run 链收场后由逐条回执
   * 兜底答「输入未被处理」）；aborted / exhausted 收口信号全桶结算；逐条提交回执另路兜底。
   */
  interface PendingPrompt {
    /** JSON-RPC 请求 id（应答位） */
    readonly id: unknown;
    /** 幂等键（acp-<uuid>——durable user/message 的 dedupeKey；回执兜底按它精确命中） */
    readonly messageId: string;
    /** 已被某 run 段消费（message_end 携同键到达） */
    consumed: boolean;
  }
  const pendingPrompts = new Map<string, PendingPrompt[]>();
  /**
   * failed 持有档（会话 → 最近一次 agent_end(failed) 的 stopReason / errorMessage——
   * 2026-12-03 批壬）：驱动在可重试失败后先外推 agent_end(failed)，再发
   * retry_wait_start 进退避窗；真正的终态揭示信号是其后的 retry_wait_end
   * {exhausted}（燃尽 / 不可重试首败）。面在 failed 的 agent_end 上只持有不停——
   * 修前即答 -32603，客户端先收到失败应答、随后重试成功的 chunk 才到（违官方
   * 「updates MUST 先于应答」）。每次 failed 重持有（取最后一次）；agent_start /
   * {resumed} / {aborted} 与结算时清。
   */
  const heldFailure = new Map<string, { stopReason?: string; errorMessage?: string }>();
  /** prompt 应答形（stopReason 成功回执三值 / JSON-RPC 错误应答） */
  type PromptAnswer =
    { stopReason: 'end_turn' } | { stopReason: 'cancelled' } | { stopReason: 'max_tokens' } | { error: string };
  /**
   * 活体事件对 pending prompt 的收口信号：settle = 即结算全桶；hold = 只持有
   * （failed 持有档）；release = 撤销持有不结算。
   */
  type PromptSignal =
    | { kind: 'settle'; answer: PromptAnswer }
    | { kind: 'hold'; stopReason?: string; errorMessage?: string }
    | { kind: 'release' };
  /** 在飞 session/request_permission（服务端请求 id → 审批身份） */
  const pendingPermissions = new Map<string, { approvalId: string; sessionId: string }>();
  /**
   * 待放行工具调用集（会话 → toolCallId 集——03 §10.6 2026-12-03 挂账清零批丁③）：
   * tool_execution_start 只外推 tool_call(pending)；守门放行（tool_execution_admitted）才外推
   * tool_call_update(in_progress)——对齐官方 ToolCallStatus（pending = 等待审批 /
   * in_progress = 执行中）。session/load 重放的在途调用（有 tool/call 无 tool/result）同入，
   * 续播时状态可转；run 边界清账（agent_start / agent_end——跨 run 的 call id 不复用）。
   */
  const awaitingAdmit = new Map<string, Set<string>>();
  const awaitingOf = (sessionId: string): Set<string> => {
    let set = awaitingAdmit.get(sessionId);
    if (set === undefined) {
      set = new Set<string>();
      awaitingAdmit.set(sessionId, set);
    }
    return set;
  };

  let doneResolve!: (code: number) => void;
  const done = new Promise<number>((resolve) => {
    doneResolve = resolve;
  });

  // —— 写出背压（ACP 多连接复用批）：writeMessage 写 output 返 false（对端
  // 不收——高水位满）即停直写、后续协议行入队；drain 事件恢复按序冲刷。恒
  // 塞面不无限积压：入队后逾帽（缺省 5s）drain 仍缺席即判传输面坏死走
  // shutdown(1)（与行解码环 onError 同档——「写不出去」与「读不进来」同为
  // 传输面死亡信号）。收口清队列撤监听（死面零残留）。——
  const drainTimeoutMs = options.writeDrainTimeoutMs ?? DEFAULT_WRITE_DRAIN_TIMEOUT_MS;
  const outboundQueue: string[] = []; // 待写出协议行（已序列化——FIFO 保序）
  let awaitingDrain = false; // write 返 false 位（drain 事件复位）
  let drainWatch: ReturnType<typeof setTimeout> | undefined; // 逾帽表（drain 恢复即撤）
  const flushOutbound = (): void => {
    while (!awaitingDrain && outboundQueue.length > 0) {
      const line = outboundQueue.shift()!;
      if (!options.io.output.write(line)) {
        if (closed) return; // write 同步触发 error → shutdown 已收口时不再重挂 drainWatch
        awaitingDrain = true;
        armDrainWatch();
      }
    }
  };
  const onDrain = (): void => {
    if (!awaitingDrain) return; // 非 awaited 的 drain（迟到回声）——幂等忽略
    awaitingDrain = false;
    if (drainWatch !== undefined) {
      clearTimeout(drainWatch);
      drainWatch = undefined;
    }
    flushOutbound(); // 恢复写出（再拒即再等——余量留下轮）
  };
  options.io.output.on('drain', onDrain);
  const armDrainWatch = (): void => {
    if (drainWatch !== undefined) return; // 已在计时（帽锚 = 首次塞写时刻）
    drainWatch = setTimeout(() => {
      drainWatch = undefined;
      log('传输面坏死：写出背压超时（drain 缺席）——收口');
      shutdown(1);
    }, drainTimeoutMs);
  };

  const writeMessage = (msg: unknown): void => {
    if (closed) return; // 收口后零外推（队列已清——死面不复活）
    outboundQueue.push(`${JSON.stringify(msg)}\n`);
    flushOutbound();
  };
  const writeResult = (id: unknown, result: unknown): void => {
    writeMessage({ jsonrpc: '2.0', id, result });
  };
  const writeError = (id: unknown, code: number, message: string, data?: unknown): void => {
    writeMessage({ jsonrpc: '2.0', id, error: { code, message, ...(data !== undefined ? { data } : {}) } });
  };
  const writeUpdate = (sessionId: string, update: unknown): void => {
    writeMessage({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } });
  };

  /** 该会话当前的助手消息锚；无锚即铸新锚并回写（后续块续用同一 messageId） */
  const anchorOf = (sessionId: string): string => {
    const current = assistantAnchor.get(sessionId);
    if (current !== undefined) return current;
    const minted = `msg-live-${++liveMsgCounter}`;
    assistantAnchor.set(sessionId, minted);
    return minted;
  };

  /**
   * 消费标记（03 §10.6 2026-12-03 挂账清零批乙）：message_end 的 user 消息原样携 dedupeKey
   * （= 面自铸的 acp-<uuid>）——同键命中的最早未消费挂起条目标记 consumed。驱动每消费一条
   * 用户输入（种子 / steer 顶注 / followUp 续跑）都发 message_end，故「已消费 ⇔ 将由本 run
   * 段的终态结算」。他源 user 消息（TUI / webui 同会话输入——无同键）零命中。
   */
  const markConsumed = (sessionId: string, event: AgentEvent): void => {
    if (event.type !== 'message_end') return;
    const message = event.message as { role?: unknown; dedupeKey?: unknown };
    if (message.role !== 'user' || typeof message.dedupeKey !== 'string') return;
    const bucket = pendingPrompts.get(sessionId);
    if (bucket === undefined) return;
    const entry = bucket.find((candidate) => !candidate.consumed && candidate.messageId === message.dedupeKey);
    if (entry !== undefined) entry.consumed = true;
  };

  /**
   * AgentEvent → session/update 序列（映射单源薄层——直播腿专用；重放腿走
   * durable entries 投影 {@link replayUpdatesOf}）。另返回 prompt 收口信号
   * （{@link PromptSignal}——终态判据取驱动的重试收口信号，见 heldFailure 注）。
   *
   * 助手 message_update 到此已是增量形（通道核剥快照转 delta——05 §3.5 第三腿；
   * 本面投影零改动即输出增量 chunk）。
   */
  const updatesOfEvent = (sessionId: string, event: AgentEvent): { updates: unknown[]; signal?: PromptSignal } => {
    const updates: unknown[] = [];
    switch (event.type) {
      case 'agent_start':
        // 新 run 起跑——清陈持有（防御位：崩溃路径留下的持有不跨 run）；待放行集同清
        // （跨 run 的 call id 不复用——旧条目恒死键）
        awaitingAdmit.delete(sessionId);
        return { updates, signal: { kind: 'release' } };
      case 'message_start':
        // 助手消息锚定新 messageId（user 消息客户端自有——live 不回声）
        if (event.role === 'assistant') assistantAnchor.set(sessionId, `msg-live-${++liveMsgCounter}`);
        return { updates };
      case 'message_update': {
        if (event.role !== 'assistant') return { updates };
        // 缺 message_start 而直达 message_update（订阅挂接晚于 message_start——如
        // session/load 重放毕时会话正在流式回复）：铸新锚并回写，后续块续用同一 id
        const messageId = anchorOf(sessionId);
        const blocks = (event.partial.content ?? []) as readonly { type?: string; text?: string; thinking?: string }[];
        for (const block of blocks) {
          if (block.type === 'text' && block.text !== '')
            updates.push({
              sessionUpdate: 'agent_message_chunk',
              messageId,
              content: { type: 'text', text: block.text },
            });
          else if (block.type === 'thinking' && block.thinking !== '')
            updates.push({
              sessionUpdate: 'agent_thought_chunk',
              messageId,
              content: { type: 'text', text: block.thinking },
            });
        }
        return { updates };
      }
      case 'message_end':
        // 清锚限助手（user / toolResult 的 end 不动助手锚）；游标不清——逐消息唯一
        if ((event.message as { role?: unknown }).role === 'assistant') assistantAnchor.delete(sessionId);
        return { updates };
      case 'tool_execution_start':
        updates.push({
          sessionUpdate: 'tool_call',
          toolCallId: event.toolCallId,
          title: event.name,
          name: event.name,
          kind: toolKindOf(event.name),
          status: 'pending',
          rawInput: event.arguments,
        });
        // in_progress 延至守门放行（tool_execution_admitted）——此前紧邻双发，审批等待期
        // 被呈现为「执行中」，与官方 pending = 等待审批语义相悖（03 §10.6 挂账清零批丁③）
        awaitingOf(sessionId).add(event.toolCallId);
        return { updates };
      case 'tool_execution_admitted':
        // 守门放行、即将执行（04 §2 工具族第四型）：待放行集在场才转 in_progress（未见 start 的
        // 迟到放行——如订阅挂接晚于 start——不凭空外推状态帧）
        if (!awaitingOf(sessionId).delete(event.toolCallId)) return { updates };
        updates.push({ sessionUpdate: 'tool_call_update', toolCallId: event.toolCallId, status: 'in_progress' });
        return { updates };
      case 'tool_execution_update': {
        // 兜底（放行信号缺席而进度先到——嵌入宿主未上抛该词等形）：执行已开始即不再可能处于
        // 待审批，先补 in_progress 保状态机单调，再外推进度
        if (awaitingOf(sessionId).delete(event.toolCallId))
          updates.push({ sessionUpdate: 'tool_call_update', toolCallId: event.toolCallId, status: 'in_progress' });
        // 进度内容可读投影（2026-12-03 低级遗漏批丙①——#38）：update 载荷携数组 content
        //（exec 件流式预览真形 onUpdate({ content: [{ type: 'text', text }] })）时仅喂
        // content 字段进 toolResultContentOf 产出可读文本 / 图片块（同受 4096 帽；不隐式
        // 透传 isError，保证 content: [] 恒外推空数组保帧序）；其余形态（如 fs 件
        // apply_patch 的 string 摘要行、或 undefined / 循环对象等 unknown 载荷）回落
        // JSON 串（不可序列化时安全退回 String）截 4096，绝不在直播回流链抛 TypeError
        const isRecord = (value: unknown): value is Record<string, unknown> =>
          typeof value === 'object' && value !== null && !Array.isArray(value);
        let content: unknown[];
        if (isRecord(event.update) && Array.isArray(event.update.content)) {
          content = toolResultContentOf({ content: event.update.content });
        } else {
          let fallbackText: string;
          try {
            fallbackText = JSON.stringify(event.update) ?? String(event.update);
          } catch {
            fallbackText = String(event.update);
          }
          content = [
            {
              type: 'content',
              content: { type: 'text', text: fallbackText.slice(0, TOOL_CONTENT_CAP_CHARS) },
            },
          ];
        }
        updates.push({ sessionUpdate: 'tool_call_update', toolCallId: event.toolCallId, content });
        return { updates };
      }
      case 'tool_execution_end': {
        // 未放行即终局（工具不在集 / 坏形实参 / 守门与审批拒绝）：错误结果直转 failed——全程
        // pending，与官方语义一致（被拒的调用从未「执行中」）。非错误结果而仍待放行 = 执行其实已发生、
        // 只是放行信号缺席（嵌入宿主未接上抛位 / toolExecution 替换缝 / session/load 重放在途调用
        // 后的续播）——先补 in_progress 保状态机单调（pending → in_progress → completed）
        const stillAwaiting = awaitingOf(sessionId).delete(event.toolCallId);
        const result = event.result as { content?: readonly unknown[]; isError?: boolean };
        if (stillAwaiting && result.isError !== true)
          updates.push({ sessionUpdate: 'tool_call_update', toolCallId: event.toolCallId, status: 'in_progress' });
        updates.push({
          sessionUpdate: 'tool_call_update',
          toolCallId: event.toolCallId,
          status: result.isError === true ? 'failed' : 'completed',
          content: toolResultContentOf(result),
        });
        return { updates };
      }
      case 'agent_end':
        assistantAnchor.delete(sessionId); // 兜底清锚（异常路径漏 message_end 时锚不滞留）
        awaitingAdmit.delete(sessionId); // run 边界清待放行集（异常路径漏 end 的条目不跨 run）
        // 终态判据（2026-12-03 批壬）：completed / aborted 是真终态，即结算；failed
        // 只是持有档——驱动在可重试失败后先外推它，终态揭示信号是其后的
        // retry_wait_end（与 TUI / webui 的「⚠ 持有档」同律）
        if (event.status === 'completed')
          return { updates, signal: { kind: 'settle', answer: { stopReason: 'end_turn' } } };
        if (event.status === 'aborted')
          return { updates, signal: { kind: 'settle', answer: { stopReason: 'cancelled' } } };
        return {
          updates,
          signal: { kind: 'hold', stopReason: event.stopReason, errorMessage: event.errorMessage },
        };
      case 'retry_wait_start':
        // 退避窗开——持有不变、不结算（重试续入后新流的 agent_end 再走同一判据）
        return { updates };
      case 'retry_wait_end': {
        if (event.outcome === 'aborted') {
          // 退避窗内被打断（客户端 cancel 等）：驱动不再发 agent_end(aborted)、run
          // 终态维持 failed——客户端叫停必须得到取消应答（官方 Cancellation 节 MUST、
          // B-2 同律）。TUI / webui 把 aborted 归失败通知档是呈现分类，本面有意分立
          return { updates, signal: { kind: 'settle', answer: { stopReason: 'cancelled' } } };
        }
        if (event.outcome === 'exhausted') {
          // 终态揭示信号（可无配对 start——不可重试首败 / 达帽燃尽 / 钩子 stop）：以
          // 持有的失败结算；无持有而桶非空（最后一段 failed 之后、信号之前的钩子窗内
          // 入桶）答通用失败文案
          const held = heldFailure.get(sessionId);
          const answer: PromptAnswer =
            held === undefined
              ? { error: 'run 失败（重试链收口，无失败详情）' }
              : held.stopReason === 'length'
                ? // 输出撞上限——官方 StopReason 闭集成员，截断不是故障（成功回执）
                  { stopReason: 'max_tokens' }
                : { error: `run 失败：${held.errorMessage ?? '无错误说明'}` };
          return { updates, signal: { kind: 'settle', answer } };
        }
        // resumed：续入即新流——撤销持有，新流自带的 agent_end 再走同一判据
        return { updates, signal: { kind: 'release' } };
      }
      default:
        // turn 族/context_usage 等无 ACP live 投影（节奏与用量位 v1 不外推——
        // usage_update 挂账随真实客户端需求）
        return { updates };
    }
  };

  /**
   * pending prompt 收口信号的执行位：settle = 结算并清持有（end_turn 只结算已消费条目——
   * 消费对账律见分支注；叫停 / 失败全桶齐应答）；hold = 记下该次失败；release = 撤销持有
   * 不结算。桶空时 settle 无应答面（持有照清）。
   */
  /** 单条挂起 prompt 的应答写出（错误档留诊断日志——错误码表⑥同律） */
  const answerPrompt = (entry: PendingPrompt, answer: PromptAnswer): void => {
    if ('error' in answer) {
      log(`run 失败（回 -32603）：${answer.error}`);
      writeError(entry.id, JSONRPC_INTERNAL_ERROR, answer.error);
    } else writeResult(entry.id, { stopReason: answer.stopReason });
  };
  /** 「本条未被处理」提示句（回执 error 档的未消费件——未撤回形：条件句并写留队 / 未入队两形） */
  const UNPROCESSED_HINT = '（本条未被处理——若仍留在会话队列，将随下一条输入一并处理；勿自动重发）';
  /** 「本条未被处理」已撤回提示句（回执 error 档的未消费件——确已从队列撤回，可安全重发） */
  const WITHDRAWN_UNPROCESSED_HINT = '（本条未被处理，已从会话队列撤回——可安全重发）';
  /** 燃尽同式应答（持有失败在场取其 stopReason / errorMessage；length → max_tokens 成功回执） */
  const exhaustedAnswerOf = (sessionId: string, fallbackError: string): PromptAnswer => {
    const held = heldFailure.get(sessionId);
    if (held === undefined) return { error: fallbackError };
    return held.stopReason === 'length'
      ? { stopReason: 'max_tokens' }
      : { error: `run 失败：${held.errorMessage ?? '无错误说明'}` };
  };
  /**
   * 「输入未被处理」防御应答——撤回未命中（已被队列驱逐 / 嵌入宿主未注入撤回腿 / 无法确认撤出）时
   * 兜底。恒为错误档：不得因同会话持有失败是 length 而折成 max_tokens 成功回执。
   */
  const NOT_PROCESSED_ANSWER: PromptAnswer = {
    error:
      '输入未被处理（本条未进入任何 run：或已被待发队列驱逐，或仍留在会话队列、将随下一条输入一并处理——勿自动重发）',
  };
  /** 前序 run 失败（含 length 截断）时未消费件已撤回的应答——绝不留幽灵件，客户端可安全重发 */
  const WITHDRAWN_ON_FAILURE_ANSWER: PromptAnswer = {
    error: '输入未被处理（前序 run 失败，本条已从会话队列撤回——可安全重发）',
  };
  /** 逐条回执 completed / failed 结算时未消费留队件已撤回的应答（如并发帽重验②搭车错过 drained 形） */
  const WITHDRAWN_STRANDED_ANSWER: PromptAnswer = {
    error: '输入未被处理（本条未进入该次 run，已从会话队列撤回——可安全重发）',
  };
  /** 安全调撤回腿（异常隔离留日志返 false——撤回异常不阻断应答） */
  const tryWithdraw = (sessionId: string, messageId: string): boolean => {
    if (options.withdrawQueuedPrompt === undefined) return false;
    try {
      return options.withdrawQueuedPrompt(sessionId, messageId) === true;
    } catch (err) {
      log(`撤回排队输入异常（已隔离）：${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  };
  /**
   * 叫停协同撤回（03 §10.6 2026-12-04 彻底收官批乙②③）：扫描本面挂起桶内该会话全部未消费条目，
   * 凡经撤回腿确证移出（待发队列 / waitingKicks 等位台账 / 微任务表）即移出桶并答 `{ stopReason: 'cancelled' }`。
   * 已结清条目幂等无动作，零双应答。
   */
  const withdrawUnconsumedOnCancel = (sessionId: string): void => {
    const bucket = pendingPrompts.get(sessionId);
    if (bucket === undefined) return;
    const withdrawn: PendingPrompt[] = [];
    const kept: PendingPrompt[] = [];
    for (const entry of bucket) {
      if (!entry.consumed && tryWithdraw(sessionId, entry.messageId)) withdrawn.push(entry);
      else kept.push(entry);
    }
    if (withdrawn.length === 0) return;
    if (kept.length === 0) pendingPrompts.delete(sessionId);
    else pendingPrompts.set(sessionId, kept);
    for (const entry of withdrawn) answerPrompt(entry, { stopReason: 'cancelled' });
  };
  const applyPromptSignal = (sessionId: string, signal: PromptSignal | undefined): void => {
    if (signal === undefined) return;
    if (signal.kind === 'hold') {
      heldFailure.set(sessionId, { stopReason: signal.stopReason, errorMessage: signal.errorMessage });
      return;
    }
    if (signal.kind === 'release') {
      heldFailure.delete(sessionId);
      return;
    }
    // settle 一律清持有（与桶是否在场、结算范围无关——持有只跨「failed → 收口信号」一窗）
    heldFailure.delete(sessionId);
    const bucket = pendingPrompts.get(sessionId);
    if (bucket === undefined) return;
    if ('stopReason' in signal.answer && signal.answer.stopReason === 'end_turn') {
      // 只结算已消费条目（03 §10.6 2026-12-03 挂账清零批乙）：未消费者留待驱动续跑腿消费，绝不撤回
      const consumed = bucket.filter((entry) => entry.consumed);
      if (consumed.length === 0) return; // 桶内全未消费——整段续跑，零应答
      const rest = bucket.filter((entry) => !entry.consumed);
      if (rest.length === 0) pendingPrompts.delete(sessionId);
      else pendingPrompts.set(sessionId, rest);
      for (const entry of consumed) answerPrompt(entry, signal.answer);
      return;
    }
    // 叫停 / 失败结算（03 §10.6 2026-12-04 彻底收官批乙④）：以 stopReason === 'cancelled' 判叫停
    // （不以 'error' in signal.answer 判失败，防 length 截断的 max_tokens 错分流）。已消费件随终态应答；
    // 未消费件先经撤回腿移出队列 / 等位台账：叫停撤回成功即合标答 cancelled，失败撤回成功答可安全重发
    // 文案（绝不留幽灵件），撤回未命中回落防御文案 NOT_PROCESSED_ANSWER
    const isCancelled = 'stopReason' in signal.answer && signal.answer.stopReason === 'cancelled';
    pendingPrompts.delete(sessionId);
    for (const entry of bucket) {
      if (entry.consumed) {
        answerPrompt(entry, signal.answer);
        continue;
      }
      const withdrawn = tryWithdraw(sessionId, entry.messageId);
      answerPrompt(
        entry,
        isCancelled
          ? withdrawn
            ? { stopReason: 'cancelled' }
            : NOT_PROCESSED_ANSWER
          : withdrawn
            ? WITHDRAWN_ON_FAILURE_ANSWER
            : NOT_PROCESSED_ANSWER,
      );
    }
  };

  /**
   * 逐条提交回执兜底（03 §10.6 2026-12-03 挂账清零批乙 + 2026-12-04 彻底收官批乙④）：该 messageId
   * 已由活体事件链或中断协同撤回清出桶者一律幂等无动作；仍在桶内者按①②③④处置。
   */
  const onPromptSettled = (settled: PromptSettled): void => {
    const bucket = pendingPrompts.get(settled.sessionId);
    if (bucket === undefined) return;
    const idx = bucket.findIndex((entry) => entry.messageId === settled.messageId);
    if (idx === -1) return; // 已由事件链结算清出桶——幂等无动作
    const [entry] = bucket.splice(idx, 1);
    if (bucket.length === 0) pendingPrompts.delete(settled.sessionId);
    const wasConsumed = entry!.consumed;
    const sessionId = settled.sessionId;
    if (settled.status === 'error') {
      // ①（提交前会话已收口 / launch 同步抛 / run 链崩溃——回执先于收口信号到达面）。燃尽同式只给
      // **已消费**件；未消费件先试撤回——撤回成功明确告知可安全重发，未命中维持条件句（覆盖起跑即抛未入队形）
      const reason = settled.message ?? '提交失败';
      if (heldFailure.has(sessionId) && wasConsumed) {
        answerPrompt(entry!, exhaustedAnswerOf(sessionId, 'run 异常终止'));
      } else if (wasConsumed) {
        answerPrompt(entry!, { error: `run 异常终止：${reason}` });
      } else {
        const withdrawn = tryWithdraw(sessionId, entry!.messageId);
        answerPrompt(entry!, {
          error: withdrawn
            ? `run 异常终止：${reason}${WITHDRAWN_UNPROCESSED_HINT}`
            : `run 异常终止：${reason}${UNPROCESSED_HINT}`,
        });
      }
      return;
    }
    if (settled.status === 'aborted') {
      // ②（含并发帽满排队段内停摆 / 中止重验 / 微任务作废预结算——零 LLM 收场、无 agent_end 发出；
      // 落码冷读首轮 A-m1：若 channels.emit 抛错致 agent_end(aborted) 漏达，未消费件防御性补撤一次）
      if (!wasConsumed) tryWithdraw(sessionId, entry!.messageId);
      answerPrompt(entry!, { stopReason: 'cancelled' });
      return;
    }
    if (settled.status === 'injected' || settled.status === 'wake-refused') {
      // ④（从未入 run：停摆期只落 durable / 唤醒预算拒收）
      answerPrompt(entry!, { error: '输入未被受理' });
      return;
    }
    if (settled.status !== 'completed' && settled.status !== 'failed') {
      // 集外状态词（未来驱动扩型）按 injected 同档并留诊断
      log(`提交回执携集外状态词（按输入未被受理处置）：${String(settled.status)}`);
      answerPrompt(entry!, { error: '输入未被受理' });
      return;
    }
    if (!wasConsumed) {
      // ③（run 链终态而该条仍未消费）：先试撤回（如并发帽重验②搭车错过 drained 的留队件）——
      // 撤回成功告知可安全重发，未命中（如队列满 drop-oldest 驱逐）维持防御文案
      const withdrawn = tryWithdraw(sessionId, entry!.messageId);
      answerPrompt(entry!, withdrawn ? WITHDRAWN_STRANDED_ANSWER : NOT_PROCESSED_ANSWER);
      return;
    }
    // 已消费而回执结算时仍留桶（同步事件链下不可达——消费段的终态事件恒先于回执结算）：
    // 留诊断日志并按该回执折答，不悬挂
    log(`提交回执先于终态事件到达（不变式破——按回执折答）：${settled.messageId} ${settled.status}`);
    answerPrompt(
      entry!,
      settled.status === 'completed' ? { stopReason: 'end_turn' } : exhaustedAnswerOf(sessionId, 'run 失败'),
    );
  };
  const unsubscribePromptSettled = options.subscribePromptSettled?.(onPromptSettled);
  const unsubscribeSessionInterrupted = options.subscribeSessionInterrupted?.(withdrawUnconsumedOnCancel);

  /** ask 帧 → session/request_permission（审批双向外推——options 映射注释见函数体） */
  const forwardPermission = (frame: AskFrame): void => {
    serverRequestId += 1;
    const requestId = `acp-perm-${serverRequestId}`;
    // options 映射（ApprovalDecideAnswer 四值闭集的 UI 形）：「始终允许」仅在
    // suggestedEntry 在场（always 应答的策略表回写目标缺席 = always 视同
    // approve——不虚设档）；reject_always 无对应 answer 不设档
    // B1（04 §9 ② 投影）：suggestions 在场优先（候选集空格呈现形逐条生成
    // allow_always 档——optionId 携索引后缀供 suggestionIndex 映射）；
    // 缺席回落 suggestedEntry 单条（索引 0 语义等价——兼容形不废）
    const alwaysOptions: unknown[] =
      frame.suggestions !== undefined && frame.suggestions.length > 0
        ? frame.suggestions.map((label, index) => ({
            optionId: `allow-always-${index}`,
            name: `始终允许（${label}）`,
            kind: 'allow_always',
          }))
        : frame.suggestedEntry !== undefined
          ? [{ optionId: 'allow-always-0', name: `始终允许（${frame.suggestedEntry}）`, kind: 'allow_always' }]
          : [];
    const acpOptions: unknown[] = [
      ...alwaysOptions,
      { optionId: 'allow-once', name: '允许本次', kind: 'allow_once' },
      { optionId: 'reject-once', name: '拒绝', kind: 'reject_once' },
    ];
    pendingPermissions.set(requestId, { approvalId: frame.approvalId, sessionId: frame.sessionId });
    // toolCall 投影（2026-12-03 批甲——04 §9 ①「同蒙投影 toolCall」）：toolCallId 取
    // ask 帧上的工具级明细 callId（= 核内 call id，与先前 tool_call 同号——客户端据此
    // 把审批卡挂到工具卡上）；修前填每次 ask 新铸的 approvalId，两者永不相等。帧未携
    // 工具级明细（升权类等非工具审批）时回落 approvalId
    const toolCall: Record<string, unknown> =
      frame.toolCall !== undefined
        ? {
            toolCallId: frame.toolCall.callId,
            title: frame.summary,
            kind: toolKindOf(frame.toolCall.toolName),
            rawInput: frame.toolCall.arguments,
          }
        : { toolCallId: frame.approvalId, title: frame.summary };
    writeMessage({
      jsonrpc: '2.0',
      id: requestId,
      method: 'session/request_permission',
      params: {
        sessionId: frame.sessionId,
        toolCall,
        options: acpOptions,
      },
    });
  };

  // —— 协议核 + 后端（直播 sink——与 MCP 收集式分立的结构位）——
  const wire = createSdkBackend({
    ...options.bridge,
    sink: {
      write: (frame) => {
        // roundtrip 捕获优先：受理事务内的应答帧（ack/error/entries/sessions/
        // hello）由 roundTrip 取走；其余帧照走直播路由
        if (capturingAnswer?.take(frame) === true) return true;
        switch (frame.kind) {
          case 'event': {
            if (frame.sessionId === undefined) return true; // 类型上恒携——防御位
            markConsumed(frame.sessionId, frame.event);
            const { updates, signal } = updatesOfEvent(frame.sessionId, frame.event);
            for (const update of updates) writeUpdate(frame.sessionId, update);
            applyPromptSignal(frame.sessionId, signal);
            return true;
          }
          case 'ask':
            forwardPermission(frame);
            return true;
          default:
            // heartbeat/ack（事务外的迟到应答）/decide-result/error：直播面
            // 零第二动作（诊断位 log——连接级错误帧由 roundTrip 事务内消费）
            return true;
        }
      },
    },
  });
  // 后端 id 唯一档视图（多连接复用形：stdio 缺省 'acp'，socket 连接宿主赋
  // 'acp-sock-<n>'——removeBackend 按 id 首匹配摘除，唯一化是净除义务）
  const backend: ReturnType<typeof createSdkBackend>['backend'] = {
    ...wire.backend,
    id: options.backendId ?? 'acp',
  };

  /**
   * roundtrip：受理一请求并同步取首枚应答帧（ack/error/entries/sessions/
   * hello——ack 恒为 prompt 应答首帧的核级不变量同蒙）；直播帧（event/ask/
   * heartbeat）旁路直播路由不收。受理异常（注册码族 BaseError 含义同 MCP
   * 形收容律）折 error 帧回执——连接存活续答后续请求。
   */
  const roundTrip = (req: SdkRequest): SdkWireFrame | undefined => {
    let answer: SdkWireFrame | undefined;
    let answered = false;
    capturingAnswer = {
      take: (frame: SdkWireFrame): boolean => {
        if (answered) return false;
        if (
          frame.kind === 'ack' ||
          frame.kind === 'error' ||
          frame.kind === 'entries' ||
          frame.kind === 'sessions' ||
          frame.kind === 'hello'
        ) {
          answered = true;
          answer = frame;
          return true;
        }
        return false;
      },
    };
    try {
      wire.core.handleRequest(req);
    } catch (err) {
      // 收容律（MCP 形同款）：已识故障态折 error 帧单请求不连坐；真 bug 面
      // 原样上抛维持崩溃编排 fail-loud
      if (!(err instanceof Error)) throw err;
      log(`请求受理收容（连接存活续答）：${err.message}`);
      answer = {
        kind: 'error',
        sessionId: 'sessionId' in req ? req.sessionId : undefined,
        code: 'SDK_SUBMIT_REJECTED',
        message: err.message,
      };
    } finally {
      capturingAnswer = undefined;
    }
    return answer;
  };

  /** 服务端→客户端请求的应答处置（审批应答映射 + 汇入竞速漏斗） */
  const handleServerResponse = (id: unknown, result: unknown): void => {
    if (typeof id !== 'string') return; // 本面请求 id 恒字符串形（acp-perm-N）
    const pending = pendingPermissions.get(id);
    if (pending === undefined) return; // 非本面请求的应答（理论不达）——静默
    pendingPermissions.delete(id);
    const outcome = (result as { outcome?: { outcome?: string; optionId?: string } } | undefined)?.outcome;
    let answer: ApprovalDecideAnswer;
    let suggestionIndex: number | undefined;
    const optionId = outcome?.outcome === 'selected' ? outcome.optionId : undefined;
    if (optionId === 'allow-once') answer = 'approve';
    else if (typeof optionId === 'string' && optionId.startsWith('allow-always-')) {
      answer = 'always';
      // B1：索引后缀 → suggestionIndex（N-1？否——后缀即原索引，allow-always-0 = 索引 0）
      const parsed = Number(optionId.slice('allow-always-'.length));
      if (Number.isInteger(parsed) && parsed >= 0) suggestionIndex = parsed;
    } else if (optionId === 'reject-once') answer = 'reject';
    else if (outcome?.outcome === 'cancelled') answer = 'cancel';
    else {
      // 未识选项不视为批准（官方安全条款）——保守拒；cancelled 显式映射
      log(`request_permission 未识回复 ${JSON.stringify(outcome) ?? '缺席'}——保守拒`);
      answer = 'reject';
    }
    wire.core.handleRequest({
      verb: 'decide',
      approvalId: pending.approvalId,
      answer,
      ...(suggestionIndex !== undefined ? { suggestionIndex } : {}),
    });
  };

  /** prompt 内容块解析（text 拼接 / image 直传 SdkPromptImage / resource_link 内联文本行） */
  const parsePrompt = (
    blocks: unknown,
  ): { ok: true; text: string; images: SdkPromptImage[] } | { ok: false; reason: string } => {
    if (!Array.isArray(blocks) || blocks.length === 0) return { ok: false, reason: 'prompt 须为非空内容块数组' };
    const textParts: string[] = [];
    const images: SdkPromptImage[] = [];
    for (const block of blocks) {
      const b = block as {
        type?: string;
        text?: string;
        data?: string;
        mimeType?: string;
        uri?: string;
        name?: string;
      };
      if (b?.type === 'text' && typeof b.text === 'string') textParts.push(b.text);
      else if (b?.type === 'image' && typeof b.data === 'string' && typeof b.mimeType === 'string')
        images.push({ data: b.data, mimeType: b.mimeType });
      else if (b?.type === 'resource_link' && typeof b.uri === 'string')
        textParts.push(`[资源] ${b.uri}${typeof b.name === 'string' ? `（${b.name}）` : ''}`);
      else
        return {
          ok: false,
          reason: `不支持的内容块类型 ${String(b?.type)}（本面仅承载 text/image/resource_link——initialize 声明 promptCapabilities.image）`,
        };
    }
    return { ok: true, text: textParts.join('\n'), images };
  };

  /**
   * 会话能力位（能力位转报批注丁——按注入腿在场如实声明）：resumeSession 在场报 resume、
   * listSessions 在场报 list；两位皆缺席返 undefined（整个 sessionCapabilities 键缺席——
   * 与官方缺省 `{}` 同义，不报空对象）。声明 ⇔ 受理：腿缺席的宿主不声明、调用得 -32601。
   */
  const sessionCapabilitiesOf = (): { resume?: Record<string, never>; list?: Record<string, never> } | undefined => {
    const caps: { resume?: Record<string, never>; list?: Record<string, never> } = {
      ...(options.resumeSession !== undefined ? { resume: {} } : {}),
      ...(options.listSessions !== undefined ? { list: {} } : {}),
    };
    return Object.keys(caps).length > 0 ? caps : undefined;
  };

  /**
   * mcpServers 拒收执法（v1 有意边界——指路插件面）。受理形 = 缺席 / null / 空数组；其余
   * 一律拒（非空数组，以及任何对象形——含空对象：官方 v1 类型是数组，对象形属坏参）。
   */
  const mcpServersRejection = (params: Record<string, unknown>): string | undefined => {
    const servers = params.mcpServers;
    if (servers === undefined || servers === null) return undefined;
    if (Array.isArray(servers) && servers.length === 0) return undefined;
    return 'mcpServers 动态注入 v1 未承载（有意边界——MCP 客户端配置经 berry 插件面装载：plugins 命令族）；如需该能力请向上游反馈';
  };

  /**
   * 未声明能力位的会话设置参数拒收（2026-12-03 批丙——与 mcpServers「如实拒优于
   * 静默吞」同一规则）。本面不声明 sessionCapabilities.systemPrompt /
   * additionalDirectories：官方对 systemPrompt 要求 agent 用不了就必须报错、不得
   * 建 / 续会话；对 additionalDirectories 只约束客户端，本面同拒（自定政策）。
   * 判法：缺席与 null 等义（受理）；systemPrompt 非 null 即拒；additionalDirectories
   * 非空数组即拒、非 null 的非数组形（对象 / 字符串）亦拒。
   */
  const unsupportedSessionSetupRejection = (params: Record<string, unknown>): string | undefined => {
    const systemPrompt = params.systemPrompt;
    if (systemPrompt !== undefined && systemPrompt !== null) {
      return 'systemPrompt 未承载（本面未声明 sessionCapabilities.systemPrompt——会话系统提示词不随 ACP 请求注入）；请省略或传 null';
    }
    const dirs = params.additionalDirectories;
    if (dirs === undefined || dirs === null) return undefined;
    if (Array.isArray(dirs) && dirs.length === 0) return undefined;
    return 'additionalDirectories 未承载（本面未声明 sessionCapabilities.additionalDirectories——附加目录不随 ACP 请求注入）；请省略、传 null 或空数组';
  };

  /** 会话设置类拒收总判（mcpServers + 未声明能力位的两参数——session/new·load·resume 共用） */
  const sessionSetupRejection = (params: Record<string, unknown>): string | undefined =>
    mcpServersRejection(params) ?? unsupportedSessionSetupRejection(params);

  /**
   * 形状坏参拒收单源（错误码表③——-32602 不带 data）：请求形应答、通知形只留诊断
   * 日志。拒收判定与应答分支只写这一处——通知形（无 id）各档均不出应答帧，日志是
   * 其唯一可见位，散写 `if (hasId)` 会把通知形的拒收吞成无痕。
   */
  const rejectParams = (id: unknown, hasId: boolean, message: string): void => {
    if (hasId) writeError(id, JSONRPC_INVALID_PARAMS, message);
    else log(`坏参拒收（通知形不回帧）：${message}`);
  };

  /**
   * 方法未承载（错误码表②——v1 基线集外的未知方法 / 扩展腿缺席）。消息恒携官方
   * 词面 `Method not found`：不验能力位的聚合端按消息文本判回退（hapi 的
   * set_mode·set_config_option·set_model 三处 `/method not found/i` 实证）——
   * 中文词面会让这类客户端把「可降级」误判成硬失败。
   */
  const methodNotFound = (id: unknown, hasId: boolean, method: string, hint: string): void => {
    if (hasId) writeError(id, JSONRPC_METHOD_NOT_FOUND, `Method not found: ${method}（${hint}）`);
    else log(`方法未受理（通知形不回帧）：${method}（${hint}）`);
  };

  /**
   * 会话不存在/不活跃前置查（03 篇 2026-12-01 设置位专门律① / 2026-12-02 会话动词
   * 错误面专门律——错误码表④）：受理层经 sessionStateOf 判定——缺失 =
   * SESSION_NOT_FOUND（库面无行）、已收口 = SESSION_CLOSED（进程内已 dismantle，
   * 与 prompt「新发拒收」同判），均 -32002 + data.sessionId + data.code 应答并返
   * true，调用方据此不触达续接位/落账位。判定点只设这一处：续接位与落账位的会话
   * 解析都经 manager.open——未开但库面在册的 id 回库装载、在册已 dismantle 的原样
   * 返回，让它们去撞不可用会话，报出来的码面取决于装载走到哪一步；受理层判定与
   * wire-core 对 prompt / getEntries 的判缺同源同码——客户端对「会话不可用」在
   * 任何会话动词上读同一个码位与 data.code。
   */
  const rejectIfSessionUnavailable = (id: unknown, hasId: boolean, sessionId: string): boolean => {
    const state = options.bridge.sessionStateOf(sessionId);
    if (state === 'open') return false;
    const closed = state === 'closed';
    const code = closed ? 'SESSION_CLOSED' : 'SESSION_NOT_FOUND';
    const message = closed ? `会话 ${sessionId} 已关闭` : `会话 ${sessionId} 不存在`;
    log(`${code}（连接存活续答）：${sessionId}`);
    if (hasId) writeError(id, ACP_RESOURCE_NOT_FOUND, message, { sessionId, code });
    return true;
  };

  /**
   * 面自身 bug 档应答单源（错误码表⑥——-32603 不带 data）：请求形应答、通知形只留
   * 诊断日志（协议核无回复 / 意外帧形两类内部不变式破——通知形同样是唯一可见位）。
   */
  const rejectInternal = (id: unknown, hasId: boolean, message: string): void => {
    // 错误码表⑥「有 id 即应答并留诊断日志」——请求形同留痕（2026-12-03 低级遗漏批丁①）
    if (hasId) {
      log(`面内部错误（回 -32603）：${message}`);
      writeError(id, JSONRPC_INTERNAL_ERROR, message);
    } else log(`面内部错误（通知形不回帧）：${message}`);
  };

  /**
   * 协议核错误帧 → ACP 错误应答（session/prompt·session/load 的受理帧——与会话动词
   * 前置查同码）：会话资源错（SESSION_NOT_FOUND / SESSION_CLOSED）折 -32002 +
   * data.sessionId + data.code；其余注册码折 -32603 + data.code。
   */
  const rejectCoreFrame = (id: unknown, hasId: boolean, frame: SdkErrorFrame): void => {
    if (!hasId) {
      log(`协议核错误帧（通知形不回帧）：${frame.code} ${frame.message}`);
      return;
    }
    if (frame.code === 'SESSION_NOT_FOUND' || frame.code === 'SESSION_CLOSED') {
      writeError(id, ACP_RESOURCE_NOT_FOUND, frame.message, {
        ...(frame.sessionId !== undefined ? { sessionId: frame.sessionId } : {}),
        code: frame.code,
      });
      return;
    }
    writeError(id, JSONRPC_INTERNAL_ERROR, frame.message, { code: frame.code });
  };

  /**
   * 动词位异常折面（03 篇 2026-12-01 设置位专门律③ / 2026-12-02 会话动词错误面
   * 专门律——错误码表⑤：agent 侧失败 -32603）——new 铸造位 / resume 续接位 /
   * set_mode 落账位 / list 清单位 / 模型轴落账位共用单源：注册码 → 携 data.code、
   * 消息以码为前缀（客户端机器判定位不靠解析消息）；非注册码 → 不带码、消息携
   * 动词前缀（面自身 bug 不冒充注册故障）。通知形不出应答帧——留痕只在本日志。
   */
  const rejectVerbFailure = (id: unknown, hasId: boolean, verbPrefix: string, err: unknown): void => {
    const detail = err instanceof Error ? err.message : String(err);
    log(`${verbPrefix}（连接存活续答）：${err instanceof BaseError ? `${err.code} ` : ''}${detail}`);
    if (!hasId) return;
    if (err instanceof BaseError) {
      writeError(id, JSONRPC_INTERNAL_ERROR, `${err.code}: ${detail}`, { code: err.code });
      return;
    }
    writeError(id, JSONRPC_INTERNAL_ERROR, `${verbPrefix}：${detail}`);
  };

  /** durable entry → 重放 session/update 序列（session/load 腿——user/assistant 消息 + 工具两族） */
  const replayUpdatesOf = (sessionId: string, entry: { type: string; seq: number; data: unknown }): unknown[] => {
    const updates: unknown[] = [];
    const messageId = `msg-${entry.seq}`;
    if (entry.type === 'user/message') {
      const data = entry.data as { content?: unknown };
      if (typeof data.content === 'string') {
        if (data.content !== '')
          updates.push({
            sessionUpdate: 'user_message_chunk',
            messageId,
            content: { type: 'text', text: data.content },
          });
        return updates;
      }
      if (Array.isArray(data.content)) {
        // 按内容块序投影（03 §10.6 2026-12-03 挂账清零批甲）：连续文本块合并为一条
        // user_message_chunk 文本；image-ref 经 readAttachment 再水化为 image 内容块
        // （读腿缺席 / 读不回 / 抛错时以「[图片附件不可用]」文本块占位，不静默丢图、不中断重放）
        let textBuf = '';
        const flushText = (): void => {
          if (textBuf !== '') {
            updates.push({ sessionUpdate: 'user_message_chunk', messageId, content: { type: 'text', text: textBuf } });
            textBuf = '';
          }
        };
        for (const rawBlock of data.content as Array<{
          type?: unknown;
          text?: unknown;
          ref?: unknown;
          data?: unknown;
          mimeType?: unknown;
        }>) {
          if (rawBlock?.type === 'text' && typeof rawBlock.text === 'string') {
            textBuf += rawBlock.text;
          } else if (rawBlock?.type === 'image-ref') {
            flushText();
            // 再水化产物（base64 + mimeType）——undefined = 走占位。读腿抛错与畸形记录（bytes /
            // mimeType 缺席或类型不合）同档：读与形状校验、字节编码同在 try 内——守卫不得留在
            // try 之外，否则畸形记录会从重放抛出（该请求兜底 -32603、半截历史且订阅未建立）
            let image: { data: string; mimeType: string } | undefined;
            if (typeof rawBlock.ref === 'string' && options.readAttachment !== undefined) {
              try {
                const record = options.readAttachment(rawBlock.ref);
                if (
                  record !== null &&
                  record.bytes instanceof Uint8Array &&
                  typeof record.mimeType === 'string' &&
                  record.mimeType !== ''
                ) {
                  image = { data: Buffer.from(record.bytes).toString('base64'), mimeType: record.mimeType };
                }
              } catch (err) {
                log(
                  `重放附件读取失败（降级占位）：${rawBlock.ref} ${err instanceof Error ? err.message : String(err)}`,
                );
              }
            }
            updates.push({
              sessionUpdate: 'user_message_chunk',
              messageId,
              content:
                image !== undefined
                  ? { type: 'image', data: image.data, mimeType: image.mimeType }
                  : { type: 'text', text: '[图片附件不可用]' },
            });
          } else if (
            rawBlock?.type === 'image' &&
            typeof rawBlock.data === 'string' &&
            typeof rawBlock.mimeType === 'string'
          ) {
            flushText();
            updates.push({
              sessionUpdate: 'user_message_chunk',
              messageId,
              content: { type: 'image', data: rawBlock.data, mimeType: rawBlock.mimeType },
            });
          }
        }
        flushText();
      }
      return updates;
    }
    if (entry.type === 'assistant/message') {
      const data = entry.data as { content?: { type?: string; text?: string; thinking?: string }[] };
      for (const block of data.content ?? []) {
        if (block?.type === 'text' && block.text !== '')
          updates.push({
            sessionUpdate: 'agent_message_chunk',
            messageId,
            content: { type: 'text', text: block.text },
          });
        else if (block?.type === 'thinking' && block.thinking !== '')
          updates.push({
            sessionUpdate: 'agent_thought_chunk',
            messageId,
            content: { type: 'text', text: block.thinking },
          });
      }
      return updates;
    }
    // 工具两族读持久层真写者形（conversation/wiring：tool/call 写 toolCallId / name /
    // arguments〔JSON 串〕/ owner；tool/result 写 toolCallId / content + error + meta——
    // 03 §10.6 2026-12-02「ACP 续接与直播数据面码面勘正批」丙：修前读 callId / result
    // 两个不存在的字段名，工具族整段不重放）
    if (entry.type === 'tool/call') {
      const data = entry.data as { toolCallId?: unknown; name?: unknown; arguments?: unknown };
      if (typeof data.toolCallId === 'string' && typeof data.name === 'string') {
        updates.push({
          sessionUpdate: 'tool_call',
          toolCallId: data.toolCallId,
          title: data.name,
          name: data.name,
          kind: toolKindOf(data.name),
          status: 'pending',
          rawInput: rawInputOf(data.arguments),
        });
        // 入待放行集：调用若在途（无 tool/result），重放后直播来的放行 / 进度 / 终局可转状态；
        // 已有结果的调用由紧随的 tool/result 投影出终态并出集
        awaitingOf(sessionId).add(data.toolCallId);
      }
      return updates;
    }
    if (entry.type === 'tool/result') {
      const data = entry.data as { toolCallId?: unknown; content?: unknown; error?: unknown };
      if (typeof data.toolCallId === 'string' && data.content !== undefined) {
        // 已有结果——出待放行集（历史调用不占集）
        awaitingAdmit.get(sessionId)?.delete(data.toolCallId);
        updates.push({
          sessionUpdate: 'tool_call_update',
          toolCallId: data.toolCallId,
          status: data.error === true ? 'failed' : 'completed',
          content: toolResultContentOf({
            content: data.content,
            isError: data.error === true,
          }),
        });
      }
      return updates;
    }
    return updates; // 其余 durable 词（turn/request/approval 族等）无 ACP 重放投影
  };

  /** JSON-RPC 2.0 合法应答 id（string / 有限数字 / null；对象 / 数组 / 布尔等归 null） */
  const responseIdOf = (id: unknown): string | number | null => {
    if (typeof id === 'string' || id === null) return id;
    if (typeof id === 'number' && Number.isFinite(id)) return id;
    return null;
  };

  /**
   * session/load · session/resume 的可选 cwd 形状校验（2026-12-03 低级遗漏批乙——#30）：
   * 缺席或 null 受理（宽松为超集），在场且非 null 须为非空绝对路径字符串，否则 -32602；
   * 会话工作区根以 session/new 创建时为单源，load / resume 不改根。
   */
  const optionalAbsoluteCwdRejection = (params: Record<string, unknown>): string | undefined => {
    const cwd = params.cwd;
    if (cwd === undefined || cwd === null) return undefined;
    if (typeof cwd !== 'string' || cwd === '' || !isAbsolute(cwd)) {
      return 'cwd 若提供必须为非空绝对路径（缺席或 null 受理；load / resume 不改会话工作区根）';
    }
    return undefined;
  };

  /** 请求分派（行解码后——入站帧三分界 + initialize 先行律执法在首） */
  const dispatch = (raw: unknown): void => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      writeError(null, JSONRPC_INVALID_REQUEST, '坏请求对象（须为 JSON 对象）');
      return;
    }
    const msg = raw as {
      method?: unknown;
      params?: unknown;
      id?: unknown;
      result?: unknown;
      error?: unknown;
    };
    // 服务端→客户端请求的应答（无 method 有 id）——审批应答处置与迟到 Response 静默
    if (msg.method === undefined && msg.id !== undefined) {
      // 在飞请求的键恒为字符串 acp-perm-N——只认字符串 id（数组等强转形不得命中：
      // ["acp-perm-1"] 经 String() 会撞键，随后在应答处置位被类型闸静默早退）
      const pendingKey = typeof msg.id === 'string' ? msg.id : undefined;
      if (pendingKey !== undefined && pendingPermissions.has(pendingKey)) {
        if (msg.error !== undefined && msg.error !== null) {
          // 应答者以错误拒答 = 无应答者（2026-12-03 批乙）：按 unavailable 收场——与
          // 连接断开同语义（审计落 unavailable / timeout 源、闸文案「无人应答」）。
          // error 为 null 的应答不是拒答——部分序列化器在成功应答里恒出 "error": null，
          // 与 result 并存时按成功应答处置（JSON-RPC 的 error 值恒为对象，null 非其值域）
          const pending = pendingPermissions.get(pendingKey)!;
          pendingPermissions.delete(pendingKey);
          wire.abandonAsk(pending.approvalId);
          return;
        }
        // 含命中在飞请求但既无 result 也无 error 键的残缺应答：按未识回复保守拒（即时 fail-closed）
        handleServerResponse(msg.id, msg.result);
        return;
      }
      // 不命中在飞请求但携 result / error 键 = 迟到或未知 Response，静默忽略（绝不对 Response 回 Error）
      if ('result' in msg || 'error' in msg) return;
    }
    if (typeof msg.method !== 'string' || msg.method === '') {
      // JSON-RPC 2.0 §4.2：坏请求对象即使无 id 或 id 不可辨亦回 -32600（id null——与坏行同形）
      writeError(
        msg.id !== undefined ? responseIdOf(msg.id) : null,
        JSONRPC_INVALID_REQUEST,
        '坏请求对象（method 必须为非空字符串）',
      );
      return;
    }
    // 合法 method 但 id 为非标量（对象 / 数组 / 布尔 / 非有限数字）同样属 JSON-RPC 2.0 坏请求对象
    if (
      msg.id !== undefined &&
      msg.id !== null &&
      typeof msg.id !== 'string' &&
      !(typeof msg.id === 'number' && Number.isFinite(msg.id))
    ) {
      writeError(null, JSONRPC_INVALID_REQUEST, '坏请求对象（id 必须为字符串、有限数字或 null）');
      return;
    }
    // params 在场须为对象（JSON-RPC 2.0 的结构化参数位——本面不承载按位置传参的数组形）：
    // 缺席与 null 等义缺席；其余非对象形（字符串 / 数组 / 数字 / 布尔）同属坏请求对象——
    // 修前被 ?? {} 静默折成空参数受理（全可选参数的方法如 initialize / session/list 照常成功）
    if (
      msg.params !== undefined &&
      msg.params !== null &&
      (typeof msg.params !== 'object' || Array.isArray(msg.params))
    ) {
      writeError(
        msg.id !== undefined ? responseIdOf(msg.id) : null,
        JSONRPC_INVALID_REQUEST,
        '坏请求对象（params 必须为对象）',
      );
      return;
    }
    const id = msg.id;
    const params = (msg.params ?? {}) as Record<string, unknown>;
    const hasId = id !== undefined;
    // initialize 先行律（除 initialize 本身外一切请求先过闸——官方 v1「initialize
    // 之前的请求」档 = -32600 Invalid request；通知形不出应答帧只留诊断日志）
    if (!initialized && msg.method !== 'initialize') {
      if (hasId) writeError(id, JSONRPC_INVALID_REQUEST, '未初始化——必须先调 initialize');
      else log('未初始化拒收（通知形不回帧）');
      return;
    }
    switch (msg.method) {
      case 'initialize': {
        const requested = params.protocolVersion;
        const chosen =
          typeof requested === 'number' && ACP_KNOWN_VERSIONS.includes(requested) ? requested : ACP_DEFAULT_VERSION;
        initialized = true;
        if (hasId) {
          const sessionCapabilities = sessionCapabilitiesOf();
          // 官方扩展能力公告（03 §10.6 2026-12-04 彻底收官批甲③）：模型切换腿在场时在
          // agentCapabilities._meta 以反域名键公告官方下划线方法 _io.github.miuiadmin.berry-agent/set_model
          const agentMeta = options.setModelSpec !== undefined ? { [ACP_EXT_SET_MODEL_CAP_KEY]: true } : undefined;
          writeResult(id, {
            protocolVersion: chosen,
            // 能力位诚实律：只声明实支持位（loadSession ✓ / image ✓；
            // audio/embeddedContext、mcpCapabilities 未承载不虚报）。会话能力位按
            // 注入腿在场如实声明（能力位转报批注丁——声明 ⇔ 受理；两位皆缺席则
            // sessionCapabilities 键缺席）
            agentCapabilities: {
              loadSession: true,
              promptCapabilities: { image: true },
              ...(sessionCapabilities !== undefined ? { sessionCapabilities } : {}),
              ...(agentMeta !== undefined ? { _meta: agentMeta } : {}),
            },
            agentInfo: {
              name: options.serverInfo.name,
              title: options.serverInfo.name,
              version: options.serverInfo.version,
            },
            authMethods: [],
          });
        }
        return;
      }
      case 'session/new': {
        const cwd = params.cwd;
        if (typeof cwd !== 'string' || cwd === '' || !isAbsolute(cwd)) {
          rejectParams(id, hasId, 'cwd 必须为非空绝对路径（官方 v1 MUST absolute）');
          return;
        }
        const setupRejection = sessionSetupRejection(params);
        if (setupRejection !== undefined) {
          rejectParams(id, hasId, setupRejection);
          return;
        }
        // try 只包铸造位（动词位异常——03 篇 2026-12-02 错误码表⑤：注册码携
        // data.code、非注册码不带码，同归 -32603）；回执组装留在 try 之外——那里
        // 抛出属面自身 bug，逃逸到行解码环兜底应答 -32603 不带码（同表⑥）
        let sessionId: string;
        try {
          sessionId = options.createSession(cwd);
        } catch (err) {
          rejectVerbFailure(id, hasId, '会话创建失败', err);
          return;
        }
        if (hasId) writeResult(id, { sessionId, ...sessionModelBlocks(sessionId) });
        return;
      }
      case 'session/prompt': {
        const sessionId = params.sessionId;
        if (typeof sessionId !== 'string' || sessionId === '') {
          rejectParams(id, hasId, 'sessionId 必填（新会话走 session/new——官方 v1 恒携带恒续接语义）');
          return;
        }
        const parsed = parsePrompt(params.prompt);
        if (!parsed.ok) {
          rejectParams(id, hasId, parsed.reason);
          return;
        }
        // 缺省幂等键每问唯一（03 §10.6 2026-12-02「ACP 续接与直播数据面码面勘正
        // 批」甲）：ACP 的 prompt 不携客户端消息 id——修前按连接计数铸 acp-N，而 durable
        // 查重是会话级跨进程，新 face（换进程 load / resume、多连接复用的第二条连接）
        // 续接后的首问必撞旧 face 的同号键
        const messageId = `acp-${randomUUID()}`;
        const frame = roundTrip({
          verb: 'prompt',
          messageId,
          content: parsed.text,
          ...(parsed.images.length > 0 ? { images: parsed.images } : {}),
          sessionId,
        });
        if (frame === undefined) {
          rejectInternal(id, hasId, '协议核无回复（内部不变式破）');
          return;
        }
        if (frame.kind === 'error') {
          rejectCoreFrame(id, hasId, frame);
          return;
        }
        if (frame.kind !== 'ack') {
          rejectInternal(id, hasId, `意外回复帧形 ${String(frame.kind)}`);
          return;
        }
        if (frame.duplicate) {
          // 键每问唯一下 duplicate 回执只能是内部不变式破——不入晚应答桶（修前入桶
          // 无应答，被该会话随后任一 run 的 agent_end 伪收口），即答
          rejectInternal(id, hasId, '幂等重收执但本 face 的 prompt 键每问唯一（内部不变式破）');
          return;
        }
        // ack 到手：挂 pending 晚应答（run 终态到达才以 stopReason / 错误收口——终态判据
        // 见 updatesOfEvent 的 agent_end / retry_wait_end 分支，2026-12-03 批壬）
        if (hasId) {
          const bucket = pendingPrompts.get(sessionId) ?? [];
          bucket.push({ id, messageId, consumed: false });
          pendingPrompts.set(sessionId, bucket);
        }
        return;
      }
      case 'session/cancel': {
        // 标准通知位（官方：客户端以通知发送——无应答通道）：interrupt 同蒙——
        // agent_end(aborted) 以 cancelled stopReason 收口原 session/prompt（官方 MUST；
        // 退避窗内叫停由 retry_wait_end(aborted) 收口——2026-12-03 批壬）。
        // 带 id 的请求形（非官方 SDK 形）按请求律应答——JSON-RPC 带 id 即请求，不以
        // 静默悬死代替应答（错误码表⑥同律）：缺参 -32602 / 会话不存在 -32002 / 受理 {}
        const sessionId = params.sessionId;
        if (typeof sessionId !== 'string' || sessionId === '') {
          rejectParams(id, hasId, 'session/cancel 的 sessionId 必填');
          return;
        }
        const cancelled = roundTrip({ verb: 'interrupt', sessionId });
        // interrupt 无成功应答帧（受理经事件流可观察）——回形只有错误帧一种：会话不存在，或
        // interruptSession 抛出被 roundTrip 收容的 SDK_SUBMIT_REJECTED 帧
        if (cancelled?.kind === 'error') {
          rejectCoreFrame(id, hasId, cancelled);
          return;
        }
        // 幂等兜底撤回（适配未注入 subscribeSessionInterrupted 的独立嵌入式宿主与单测；
        // berry acp 装配下 interruptSession 三步序已先协同撤回，本处对已清条目无动作）
        withdrawUnconsumedOnCancel(sessionId);
        if (hasId) writeResult(id, {});
        return;
      }
      case 'session/load': {
        const sessionId = params.sessionId;
        if (typeof sessionId !== 'string' || sessionId === '') {
          rejectParams(id, hasId, 'sessionId 必填');
          return;
        }
        // cwd 形状校验置形状档（2026-12-03 低级遗漏批乙——#30）：先于 sessionSetupRejection
        // 与会话状态前置查及重放（零 update 外推）；缺席与 null 受理，不改会话工作区根
        const cwdRejection = optionalAbsoluteCwdRejection(params);
        if (cwdRejection !== undefined) {
          rejectParams(id, hasId, cwdRejection);
          return;
        }
        const setupRejection = sessionSetupRejection(params);
        if (setupRejection !== undefined) {
          rejectParams(id, hasId, setupRejection);
          return;
        }
        // 全量重放（官方 MUST replay 整段对话——无游标参数，增量合并归客户端）
        const frame = roundTrip({ verb: 'getEntries', sessionId, since: -1 });
        if (frame === undefined) {
          rejectInternal(id, hasId, '协议核无回复（内部不变式破）');
          return;
        }
        if (frame.kind === 'error') {
          rejectCoreFrame(id, hasId, frame);
          return;
        }
        if (frame.kind !== 'entries') {
          rejectInternal(id, hasId, `意外回复帧形 ${String(frame.kind)}`);
          return;
        }
        let lastSeq = -1;
        for (const entry of frame.entries) {
          lastSeq = Math.max(lastSeq, entry.seq);
          for (const update of replayUpdatesOf(sessionId, entry)) {
            writeUpdate(sessionId, update);
            if (closed) return; // 重放写出途中同步坏死收口即早退——不再调 hello 造伪不变式告警
          }
        }
        // 直播订阅挂接（hello after=尾 seq：重放窗已手动消费——建流零重放；
        // 未决 ask 重推经直播路由转发 request_permission——重连客户端的正当补推）
        const subscribed = roundTrip({
          verb: 'hello',
          protocolVersion: SDK_PROTOCOL_VERSION,
          sessionId,
          after: lastSeq,
        });
        // 订阅挂接失败只留诊断日志、结果不变：重放已外发，回错误会让客户端丢弃已收到的
        // 历史——客户端此后收不到直播是已知窄面，日志是唯一可见位。失败三形：协议核
        // 抛出（roundTrip 收容为错误帧）/ 无回帧（不变式破）/ hello 帧先出而随后的错帧
        // （游标被拒·会话不可用）走直播路由——roundTrip 只取首帧取不到它，故以协议核
        // 订阅账复核为准
        if (subscribed === undefined) log(`直播订阅挂接无回帧（协议核不变式破）：${sessionId}`);
        else if (subscribed.kind === 'error')
          log(`直播订阅挂接失败（重放已外发，结果不变）：${subscribed.code} ${sessionId}`);
        else if (!wire.core.isSubscribed(sessionId))
          log(`直播订阅未挂接（重放已外发，结果不变）：订阅游标被拒或会话不可用 ${sessionId}`);
        if (hasId) writeResult(id, sessionModelBlocks(sessionId));
        return;
      }
      case 'session/resume': {
        // 聚合端扩展面（2026-11-10 深度适配批）——库面幂等续接：只恢复句柄、不重放
        // 历史（与官方 v1 resume 语义同向）。hapi 0.36.5 的 berry 会话以 session/load
        // 续接、不调本方法（session/resume 对它的 berry 会话不可达）——本方法自
        // 2026-12-02 能力位转报起对按能力位判定的官方客户端开放。
        // 可选腿缺席即 -32601（受理判据 = 注入腿在场；resume 能力位按腿在场如实
        // 声明——03 篇 2026-12-02 能力位转报批注丁）
        if (options.resumeSession === undefined) {
          methodNotFound(id, hasId, msg.method, '扩展腿缺席——宿主未注入');
          return;
        }
        const sessionId = params.sessionId;
        if (typeof sessionId !== 'string' || sessionId === '') {
          rejectParams(id, hasId, 'sessionId 必填');
          return;
        }
        // cwd 形状校验（2026-12-03 低级遗漏批乙——#30）：缺席与 null 受理，在场且非 null
        // 须为非空绝对路径字符串（形状档先于会话状态前置查）；cwd 仅提示位，不改根
        const cwdRejection = optionalAbsoluteCwdRejection(params);
        if (cwdRejection !== undefined) {
          rejectParams(id, hasId, cwdRejection);
          return;
        }
        // mcpServers 与 session/new·session/load 同拒收形（03 篇 2026-12-02 甲——
        // 如实拒优于静默吞；修前为静默忽略）；未声明能力位的 systemPrompt /
        // additionalDirectories 同拒（2026-12-03 批丙）；cwd 只是客户端提示位，不作改根受理
        const setupRejection = sessionSetupRejection(params);
        if (setupRejection !== undefined) {
          rejectParams(id, hasId, setupRejection);
          return;
        }
        // 会话不可用前置查（03 篇 2026-12-02 会话动词错误面专门律——错误码表④）——
        // 不存在/已收口均不触续接位
        if (rejectIfSessionUnavailable(id, hasId, sessionId)) return;
        try {
          options.resumeSession?.(sessionId);
        } catch (err) {
          rejectVerbFailure(id, hasId, '会话续接失败', err);
          return;
        }
        // 回执只含官方 ResumeSessionResponse 规范根字段（configOptions 与反域名 _meta 镜像——
        // 不带根级 sessionId 或 models；2026-12-03 批戊 + 2026-12-04 彻底收官批甲①）
        if (hasId) writeResult(id, sessionModelBlocks(sessionId));
        return;
      }
      case 'session/list': {
        const listSessions = options.listSessions;
        if (listSessions === undefined) {
          methodNotFound(id, hasId, msg.method, '扩展腿缺席——宿主未注入');
          return;
        }
        // 形状档（错误码表③）：官方两键皆可缺席或 null。cwd = 会话工作目录过滤位
        // （绝对路径字符串）；cursor = 上一页 nextCursor 原样回传（非空字符串）
        const cwd = params.cwd;
        const cursor = params.cursor;
        if (cwd !== undefined && cwd !== null && (typeof cwd !== 'string' || cwd === '' || !isAbsolute(cwd))) {
          rejectParams(id, hasId, 'cwd 须为绝对路径（官方 v1：按会话工作目录过滤）');
          return;
        }
        if (cursor !== undefined && cursor !== null && (typeof cursor !== 'string' || cursor === '')) {
          rejectParams(id, hasId, 'cursor 须为非空字符串（上一页 nextCursor 原样回传）');
          return;
        }
        // 调腿（归一与库面读取在腿——面不得 import context）。腿以判别回执报请求侧
        // 坏形（归一失败 / 游标不可解码）→ -32602 不带 data、消息取腿的；腿抛出 →
        // 动词位档（错误码表⑤）
        // try 只包调腿（动词位）——坏形应答与回执组装都在 try 之外（同其余处理器纪律：
        // 应答写出若抛出走行解码环兜底 -32603，不被报成功词失败）
        let result: ReturnType<typeof listSessions>;
        try {
          result = listSessions({
            ...(typeof cwd === 'string' ? { cwd } : {}),
            ...(typeof cursor === 'string' ? { cursor } : {}),
          });
        } catch (err) {
          rejectVerbFailure(id, hasId, '会话清单读取失败', err);
          return;
        }
        if (!result.ok) {
          rejectParams(id, hasId, result.message);
          return;
        }
        const page = result;
        if (hasId)
          writeResult(id, {
            sessions: page.sessions.map((row) => ({
              sessionId: row.id,
              // 官方 SessionInfo.cwd 必携（面不补值——取值两形由装配位给）
              cwd: row.cwd,
              ...(row.title !== null ? { title: row.title } : {}),
              // 官方 SessionInfo.updatedAt = ISO 8601 字符串（注入位给 epoch 毫秒——面折）
              updatedAt: new Date(row.lastActivityAt).toISOString(),
            })),
            // 尚有后页携 nextCursor，末页缺席（官方：缺席即无更多结果）
            ...(page.nextCursor !== null ? { nextCursor: page.nextCursor } : {}),
          });
        return;
      }
      case 'session/set_mode': {
        // 聚合端扩展腿——沙箱档轴(与 DSH/Hermes 家族的 set_mode 轴同形)
        if (options.setSandboxMode === undefined) {
          methodNotFound(id, hasId, msg.method, '扩展腿缺席——宿主未注入');
          return;
        }
        const sessionId = params.sessionId;
        const modeId = params.modeId;
        if (typeof sessionId !== 'string' || sessionId === '' || typeof modeId !== 'string') {
          rejectParams(id, hasId, 'sessionId 与 modeId 必填');
          return;
        }
        // modeId 四词 → 沙箱档位。查表只认自有键（2026-12-03 收官复审扫尾批①）：普通对象
        // 下标会把原型链键（toString / constructor / __proto__ / valueOf 等）查成函数或
        // 对象——修前绕过「词表外 -32602」形状校验，落成 -32002（不存在会话）或 -32603
        //（活跃会话——SANDBOX_MODE_INVALID），错误码位错档
        const SANDBOX_BY_ACP_MODE: Record<string, string> = {
          default: 'workspace-write',
          read_only: 'read-only',
          accept_edits: 'workspace-write',
          dont_ask: 'danger',
        };
        const sandbox = Object.hasOwn(SANDBOX_BY_ACP_MODE, modeId) ? SANDBOX_BY_ACP_MODE[modeId] : undefined;
        if (sandbox === undefined) {
          rejectParams(id, hasId, `modeId 须为 ${Object.keys(SANDBOX_BY_ACP_MODE).join('/')} 之一`);
          return;
        }
        // 会话不可用前置查（03 篇 2026-12-02 会话动词错误面专门律——错误码表④）——
        // 不存在/已收口均不触落账位
        if (rejectIfSessionUnavailable(id, hasId, sessionId)) return;
        try {
          options.setSandboxMode?.(sessionId, sandbox as 'read-only' | 'workspace-write' | 'danger');
        } catch (err) {
          rejectVerbFailure(id, hasId, '沙箱档切换失败', err);
          return;
        }
        if (hasId) writeResult(id, {});
        return;
      }
      case 'session/set_config_option':
      case ACP_SET_MODEL_METHOD: {
        // 模型轴（03 §10.6 2026-12-04 彻底收官批甲②）：官方 session/set_config_option（configId='model'）
        // 与反域名下划线快捷方法 _io.github.miuiadmin.berry-agent/set_model 共用 setModelSpec 落账位；
        // 旧占坑名 session/set_model 与旧 _berry-agent/set_model 落 default → -32601 Method not found
        const sessionId = params.sessionId;
        if (options.setModelSpec === undefined) {
          methodNotFound(id, hasId, msg.method, '扩展腿缺席——宿主未注入');
          return;
        }
        const isConfigOption = msg.method === 'session/set_config_option';
        const configId = isConfigOption ? params.configId : 'model';
        const value = isConfigOption ? params.value : params.modelId;
        if (typeof sessionId !== 'string' || sessionId === '' || typeof value !== 'string' || value === '') {
          rejectParams(id, hasId, 'sessionId 与模型标识必填');
          return;
        }
        if (isConfigOption && configId !== 'model') {
          rejectParams(id, hasId, `未知 configId：${String(configId)}(仅 model 可配)`);
          return;
        }
        // 会话不可用（03 篇 2026-12-01 设置位专门律① + 2026-12-02 错误码表④）：
        // 受理层前置查，不触落账位
        if (rejectIfSessionUnavailable(id, hasId, sessionId)) return;
        // try 只包落账位（抛出即不落账——落账位契约：正常返回才算落账）；回执组装
        // 留在 try 之外（同 session/new 注——组装抛出走行解码环兜底 -32603）
        try {
          options.setModelSpec?.(sessionId, value);
        } catch (err) {
          // 错误面（03 篇 2026-12-01 设置位专门律②③）：②请求侧两码折 -32602、码入
          // 消息与 data.code，连接存活续答（模型轴独有的请求侧注册码档——错误码表
          // ③′）；③其余走与会话动词同款的 rejectVerbFailure（错误码表⑤）
          if (err instanceof BaseError && SET_MODEL_REQUEST_SIDE_CODES.has(err.code)) {
            // 留痕先于应答分支（通知形无应答帧——拒收只在本日志可见）
            log(`模型设置拒收（连接存活续答）：${err.code} ${err.message}`);
            if (hasId) writeError(id, JSONRPC_INVALID_PARAMS, `${err.code}: ${err.message}`, { code: err.code });
            return;
          }
          rejectVerbFailure(id, hasId, '模型切换失败', err);
          return;
        }
        if (hasId) writeResult(id, isConfigOption ? { configOptions: modelConfigOptions(sessionId) } : {});
        return;
      }
      default:
        // $/cancel_request 属官方 v1 schema 协议级可选通知（本面未承载，不标「v1 声明集外」——
        // 2026-12-03 低级遗漏批丁③ #40）；其余 v1 可选方法族不声明即不受理（session/close、
        // fs/*、terminal/* 等——挂账随真实客户端需求另裁；resume·list 等扩展腿在场时在前序受理）
        methodNotFound(
          id,
          hasId,
          msg.method,
          msg.method === '$/cancel_request' ? '协议级可选通知·本面未承载' : 'v1 声明集外',
        );
        return;
    }
  };

  // —— 行帧解码环（一行一 JSON-RPC——坏行 -32700；坏请求对象 -32600；合法通知无 id 不应答）——
  let buffer = '';
  const onData = (chunk: Buffer): void => {
    buffer += chunk.toString('utf8');
    let newline = buffer.indexOf('\n');
    // 收口即停：同一 chunk 余下的行不再分派（同步写坏死可在 dispatch 内 shutdown——
    // 已收口的 face 不得再触发铸造 / 落账 / 受理等持久副作用）
    while (!closed && newline !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line !== '') {
        let parsed: unknown;
        try {
          parsed = JSON.parse(line);
          dispatch(parsed);
        } catch (err) {
          if (err instanceof SyntaxError) {
            writeMessage({
              jsonrpc: '2.0',
              id: null,
              error: { code: JSONRPC_PARSE_ERROR, message: `坏行（非合法 JSON）：${err.message}` },
            });
          } else {
            // 兜底应答（03 篇 2026-12-02 错误码表⑥）：动词位 try 之外的抛出 = 面
            // 自身 bug——请求形（有 method 且带 id，含 JSON-RPC 合法但不鼓励的 null）
            // 回 -32603 不带码，不以静默悬死代替应答（id null 照答——与其余各档同形：
            // 形状坏参档对 {id: null} 请求即回 id null 应答，兜底档不该有第二套规则）；
            // 通知形（无 id）不出应答帧，对服务端请求的应答帧也不回（其 id 是本面
            // 自己的请求 id——回错误帧会造成协议错位）——两者一律留诊断日志
            const detail = err instanceof Error ? err.message : String(err);
            log(`分派异常（连接存活续答）：${detail}`);
            if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
              const record = parsed as { id?: unknown; method?: unknown };
              if (typeof record.method === 'string' && record.id !== undefined) {
                writeError(responseIdOf(record.id), JSONRPC_INTERNAL_ERROR, `内部错误：${detail}`);
              }
            }
          }
        }
      }
      newline = buffer.indexOf('\n');
    }
  };
  const onEnd = (): void => {
    shutdown(0); // EOF 优雅 0——调用方收线
  };
  /**
   * 传输面坏死（读侧 error / 写侧 error / 背压逾帽三形同档 1——2026-12-03 批庚）：
   * 该 face 收口退 1，其余连接不受涉。收口后监听**不摘**：收口时在飞的写在对端
   * 已亡时可晚到一个 EPIPE——监听摘光即未捕获异常，逃逸成进程级崩溃（多连接
   * 持有者被炸掉、全部 socket face 连坐，且每次留一份假崩溃取证）。修前只挂了
   * 输入流的 error——stdio 形的输入与输出是两条流，输出流写向坏死无人接。
   */
  const sameStream = Object.is(options.io.input, options.io.output);
  const onError = (err: Error): void => {
    if (closed) return; // 收口后的迟到 error——吞掉（no-op）
    log(sameStream ? `传输面坏死：${err.message}` : `传输面坏死（读侧）：${err.message}`);
    shutdown(1);
  };
  const onOutputError = (err: Error): void => {
    if (closed) return;
    log(`传输面坏死（写侧）：${err.message}`);
    shutdown(1);
  };
  options.io.input.on('data', onData);
  options.io.input.on('end', onEnd);
  options.io.input.on('error', onError);
  if (!sameStream) options.io.output.on('error', onOutputError);

  /** 收口（幂等——closed 单闸）：直播线撤挂 + 背压队列清空 + 后端 dispose（在飞 ask 保守 unavailable + 核关闭） */
  const shutdown = (code: number): void => {
    if (closed) return;
    closed = true;
    options.io.input.off('data', onData);
    options.io.input.off('end', onEnd);
    // 两条流的 error 监听有意不摘（见 onError 注——迟到的 EPIPE 不逃逸）；它们在
    // closed 之后是 no-op
    // 背压收口三件：撤 drain 监听 + 清待写队列 + 撤逾帽表（死面零残留——
    // writeMessage 的 closed 守卫与之成双保险）
    options.io.output.off('drain', onDrain);
    outboundQueue.length = 0;
    if (drainWatch !== undefined) {
      clearTimeout(drainWatch);
      drainWatch = undefined;
    }
    wire.dispose(); // 在飞 ask 全部 unavailable 收场 + core.close（后续静默）
    unsubscribePromptSettled?.(); // 逐条提交回执退订（死面不再被回执触达）
    unsubscribeSessionInterrupted?.(); // 会话中断协同撤回退订（死面不再被中断广播触达）
    doneResolve(code);
  };

  return {
    backend,
    core: wire.core,
    done,
    dispose(): void {
      shutdown(0);
    },
  };
}
