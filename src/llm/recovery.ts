/**
 * llm — 会话层恢复零件的 berry-agent 类型面包装（04 §3.5：classifyError 单源
 * 纯函数表 + pi-ai 零件复用）。
 *
 * pi-ai 的 isContextOverflow / retryAssistantCall 等零件面向 pi-ai
 * AssistantMessage 类型签名；本文件以**我们的 contracts AssistantMessage**
 * 为签名薄包装（结构同构，边界单次收口），conversation 驱动（turn 级
 * auto-retry 与溢出 compact-and-retry-once，04 §3.3/§3.4）从这里取用，
 * 不直接触 pi-ai 类型。
 */

import {
  isContextOverflow as piIsContextOverflow,
  isRecoverableLength as piIsRecoverableLength,
  isRetryableAssistantError as piIsRetryable,
  retryAssistantCall as piRetryAssistantCall,
} from '@earendil-works/pi-ai';
import type {
  AssistantMessage as PiAssistantMessage,
  RetryCallbacks as PiRetryCallbacks,
  RetryPolicy as PiRetryPolicy,
} from '@earendil-works/pi-ai';
import { LENGTH_TRUNCATED_MESSAGE } from '../contracts/index.js';
import type { AssistantMessage, ErrorBucket } from '../contracts/index.js';
import { builtinProviderIds } from './runtime.js';
// ErrorBucket 词汇归 contracts 单源（批 11b——conversation 注入消费同形）；
// 此处 re-export 维持 llm 公开面不变，实现（四桶判定）仍单源于本文件
export type { ErrorBucket };

/** 重试策略（指数退避 baseDelayMs * 2^(attempt-1)；pi-ai 同构透传） */
export type RetryPolicy = PiRetryPolicy;
/** 重试过程回调（UI 事件挂点：调度前/开始前/结束时；pi-ai 同构透传） */
export type RetryCallbacks = PiRetryCallbacks;

/** 边界收口：宿主消息 → pi-ai 签名（结构同构，超集兼容子集方向） */
function toPi(message: AssistantMessage): PiAssistantMessage {
  return message as unknown as PiAssistantMessage;
}

/**
 * 窗口实参归一（批 C·③）：只有正有限数才作窗口透传——0 / 负 / NaN / 非有限数
 * 一律折 undefined（= 两路以窗为门的判定关闭），防坏窗把判桶面放大成误判溢出。
 */
function normalizedWindow(contextWindow: number | undefined): number | undefined {
  return typeof contextWindow === 'number' && Number.isFinite(contextWindow) && contextWindow > 0
    ? contextWindow
    : undefined;
}

/**
 * 上游窗口门的实参（批 C·③ + 码面冷读首轮清偿乙 N2）：窗口归一后再过一道 usage
 * 缺席防御——pi-ai `isContextOverflow` 的 Case 2（stop）/ Case 3（length）直接解引用
 * `message.usage`，usage 缺席 / 非对象即抛 TypeError（修前不传窗两路不执行故不可达；
 * 携窗后仅违约 StreamFn 可达——流边界无 usage 归一）。stop / length 两终值携坏 usage
 * 时视同不携窗（两路关闭、不抛）；error 终值走文案路，窗不参与、usage 不涉。
 */
function effectiveWindowFor(message: AssistantMessage, contextWindow: number | undefined): number | undefined {
  const window = normalizedWindow(contextWindow);
  if (window === undefined) return undefined;
  if (
    (message.stopReason === 'stop' || message.stopReason === 'length') &&
    (typeof message.usage !== 'object' || message.usage === null)
  ) {
    return undefined;
  }
  return window;
}

/**
 * 检测上下文溢出（04 §3.4 溢出兜底的第一步）。
 * 覆盖三类：显式报错（provider 正则）、静默溢出（input+cacheRead 超窗）、
 * length 且零输出（截断填满型）。
 * @param contextWindow 模型上下文窗口——传入才启用静默溢出 / length 零输出两路
 *   检测（坏窗视同未传）；上游两路的分子是 input + cacheRead 两桶（pi-ai 内部
 *   口径，不随批 A 的四桶全和归一）
 */
export function isContextOverflow(message: AssistantMessage, contextWindow?: number): boolean {
  return piIsContextOverflow(toPi(message), effectiveWindowFor(message, contextWindow));
}

/**
 * length 截止是否低于预期输出上限（上下文压力/供应商截断信号——
 * 允许上层做一次有界 compact-and-retry）。
 */
export function isRecoverableLength(message: AssistantMessage, desiredMaxOutput: number): boolean {
  return piIsRecoverableLength(toPi(message), desiredMaxOutput);
}

/** 失败消息是否像 transient（网络/限流类）错误——决定 turn 级重试是否值得 */
export function isRetryableAssistantError(message: AssistantMessage): boolean {
  return piIsRetryable(toPi(message));
}

/**
 * 错误四桶（04 §3.5 表）——词汇定义已归 contracts/llm.ts（ErrorBucket），
 * 此处 re-export 维持 llm 公开面不变：
 * transient/non-retryable/quota 是消费动作桶（每桶一个动作无歧义态），
 * overflow 只分类不消费（动作挂溢出兜底纵切）。
 * 驱动 runTurns 重试循环只消费 'transient'。
 */

/**
 * 配额耗尽文案子集（pi-ai retry.ts NON_RETRYABLE 正则的配额族词表——
 * 该正则模块内私有不导出，此处同款自写；对拍锁见 recovery.test.ts：钉定
 * 快照 + 实读上游源码的动态锁，pi-ai 升级后上游词表有增删即红）。
 * 2026-12-01 随 pi-ai 1.7.0 重推导 +2 条：ChatGPT Business 工作区级用量上限、
 * 智谱/Z.ai 错误码 1308 用量上限（上游由「429 可重试」改判不可重试——此前
 * 本仓随 429 归 transient 会白重试，hours 级重置的限额重试治不了）。
 * quota 桶与 generic non-retryable 的分流：配额类失败要明示「重试治不了」
 * 的诊断语义（04 §3.5 桶③），不是重试判定差异——两者都不进 auto-retry。
 * 文件级导出（不进 llm 公开面）：镜像动态对拍锁要读正则源逐条目对上游。
 */
export const QUOTA_TEXT_PATTERN =
  /(GoUsageLimit|FreeUsageLimit|Monthly usage limit|available balance|insufficient_quota|out of budget|quota exceeded|billing|subscription_sharing_usage_limit_exceeded|subscription_sharing_workplace_individual_usage_limit_exceeded|"code"\s*:\s*"?1308(?![0-9]))/i;

/** 错误文案的取值面：errorMessage 优先，退而 content 首文本块（与 pi-ai 判定面同源） */
function errorText(message: AssistantMessage): string {
  if (message.errorMessage !== undefined && message.errorMessage !== '') return message.errorMessage;
  const text = message.content.find((block): block is { type: 'text'; text: string } => block.type === 'text');
  return text?.text ?? '';
}

/* ---------------- 宿主自持溢出文案补丁（04 §3.5 批注【批 C·③ 之补丁件】——上下文自动压缩修复） ---------------- */

/**
 * 宿主自持溢出文案族（配额文案族 QUOTA_TEXT_PATTERN 同律：宿主补丁正则先行、与
 * 上游 OVERFLOW_PATTERNS 并存）——补上游表漏的形：
 * - 无单位的「maximum context length of N」形（上游只认带 tokens 单位或括号形；
 *   负向前瞻排除带单位形——那是上游的位，宿主不抢）；
 * - 「exceeds model maximum context length (N)」无所有格微形（上游式要求
 *   model's / models——04 §3.5 主控补充注 ③ 一并盖）；
 * - 中文超限两形（取公开可见的中文超限报错形作固定字面——04 §3.5 主控补充注
 *   ②；用户网关真实报文待确认，留扩展位）。
 * 上游表补入同形时本补丁冗余无害（对拍锁提示重推导——recovery.test）。
 */
const HOST_OVERFLOW_TEXT_PATTERNS: readonly RegExp[] = [
  /maximum context length of [\d,]+(?![\d,]*\s*tokens?)/i,
  /exceeds (?:the )?model maximum context length/i,
  /输入长度超出模型最大上下文长度/,
  /消息长度超过[^。！？\n]{0,16}?上下文上限/,
];

/**
 * 宿主补丁的自带排除（上游 NON_OVERFLOW_PATTERNS 同抄——recovery.test 对拍锁钉
 * 条目）：限流类文案含 token 词面不得误判溢出（Bedrock「ThrottlingException:
 * Too many tokens…」即此形）。
 */
const NON_OVERFLOW_TEXT_PATTERNS: readonly RegExp[] = [
  /^(Throttling error|Service unavailable):/i,
  /rate limit/i,
  /too many requests/i,
];

/**
 * 宿主补丁文案判定（classifyError 步骤 ①''）：**仅对 `stopReason = 'error'` 的终值
 * 判**（上游 Case 1 同前置——length 终值进判桶后宿主自合成的截断文案会进文案正则
 * 面），并**显式排除宿主合成截断串** LENGTH_TRUNCATED_MESSAGE（双保险：普通
 * max_tokens 截断不得被判溢出走溢出腿——遮蔽 + 压缩 + 续入；04 §3.5 主控补充注 ①）。
 * 取值面同 errorText（errorMessage 优先、退 content 首文本块）。
 */
function hostOverflowText(message: AssistantMessage): boolean {
  if (message.stopReason !== 'error') return false;
  const text = errorText(message);
  if (text === '' || text.includes(LENGTH_TRUNCATED_MESSAGE)) return false;
  if (NON_OVERFLOW_TEXT_PATTERNS.some((pattern) => pattern.test(text))) return false;
  return HOST_OVERFLOW_TEXT_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * 上下文压力缩帽截断护栏判据（04 §3.5 L137 2026-12-14 批补注）：
 * 仅在同时具备正有限 contextWindow 与 desiredMaxOutput 且 usage 在场时启用。
 * 引入 25% 窗口护栏 `effectiveFloor = min(desiredMaxOutput, floor(contextWindow * 0.25))`，
 * 避免 `out >= ctx`（如知识表 13 行推导值）及 GLM-5.1（64%）/ GLM-4.5（75%）等高 `out/ctx`
 * 比例模型在上下文尚宽松（< 75%）时误判为溢出并抢杀自动续写；仅当上下文剩余窗口与本次实际
 * 输出双双低于 `effectiveFloor` 时，确诊为上下文逼近满载导致输出空间被压窄，判归 overflow。
 */
const CONTEXT_PRESSURE_FLOOR_RATIO = 0.25;

function isContextPressuredLength(
  message: AssistantMessage,
  contextWindow: number | undefined,
  desiredMaxOutput: number | undefined,
): boolean {
  if (message.stopReason !== 'length') return false;
  const window = effectiveWindowFor(message, contextWindow);
  const desired = normalizedWindow(desiredMaxOutput);
  if (window === undefined || desired === undefined) return false;
  const effectiveFloor = Math.min(desired, Math.floor(window * CONTEXT_PRESSURE_FLOOR_RATIO));
  if (effectiveFloor <= 0) return false;
  const inputTokens = (message.usage.input ?? 0) + (message.usage.cacheRead ?? 0);
  const remaining = window - inputTokens;
  return remaining < effectiveFloor && piIsRecoverableLength(toPi(message), effectiveFloor);
}

/**
 * 错误桶判定（04 §3.5——单源纯函数表，llm 适配层唯一分类点，全仓无第二
 * 分类处；判定序 2026-09-05 llm 落码批定序）：errorCode 在场码优先、文案
 * 正则兜底。判定步：
 * ① errorCode=LLM_INFLIGHT_LIMIT（在飞帽拒绝）→ transient——并发压力自解，
 *    退避后槽已释放；
 * ①' errorCode=LLM_STREAM_IDLE_TIMEOUT（流停滞超帽）→ transient——流停滞
 *    自愈路径是重试换新连接（04 §3.8 idle 帽合成码；码优先判定，不靠文案
 *    正则撞词——④ transient 正则恰含 timeout 词面属巧合非判据）；
 * ①'' 宿主自持溢出文案补丁 → overflow（仅对 error 终值判、自带排除——见
 *    hostOverflowText；步骤②之前）；
 * ② isContextOverflow → overflow（分类不消费；携窗后静默溢出 / length 零输出
 *    两路可达）；
 * ②' isContextPressuredLength → overflow（04 §3.5 2026-12-14 批——携窗且携期望输出
 *    上限时，仅在上下文占用 ≥ 75% 且剩余窗口与实际输出均低于 25% 护栏底线时判溢出）；
 * ③ 配额文案族 → quota（429/rate limit 不在此族——归 transient 桶；
 *    provider 真错误码归一挂 provider 钩子纵切，落码前 errorCode 无 provider
 *    写点、文案正则是唯一现实路）；
 * ④ pi-ai isRetryable 正则（网络/5xx/429/overloaded/流早断）→ transient；
 * ⑤ 其余 → non-retryable（保守：未知错误不重试）。
 *
 * 第二参 `contextWindow`（批 C·③）与第三参 `desiredMaxOutput`（2026-12-14 批）：
 * 缺席或非正有限数时对应门控关闭，与既有不传参形完全兼容。
 */
export function classifyError(
  message: AssistantMessage,
  contextWindow?: number,
  desiredMaxOutput?: number,
): ErrorBucket {
  // ① 宿主合成码优先（errorCode 是机器判定位，摆脱 [CODE] 文本前缀约定）
  if (message.errorCode === 'LLM_INFLIGHT_LIMIT') return 'transient';
  // ①' 流停滞超帽（04 §3.8）——同 transient 桶：停滞是瞬态，换新连接即恢复
  if (message.errorCode === 'LLM_STREAM_IDLE_TIMEOUT') return 'transient';
  // ①'' 宿主自持溢出文案补丁（仅对 error 终值判、自带排除——上游表漏的形）
  if (hostOverflowText(message)) return 'overflow';
  // ② 溢出分类位（provider 正则 + 静默溢出 + length 零输出——后两路以窗为门）
  if (piIsContextOverflow(toPi(message), effectiveWindowFor(message, contextWindow))) return 'overflow';
  // ②' 上下文压力缩帽截断（25% 窗口护栏 + pi-ai isRecoverableLength）
  if (isContextPressuredLength(message, contextWindow, desiredMaxOutput)) return 'overflow';
  // ③ 配额族文案 → quota（在 isRetryable 之前测：insufficient_quota 在 pi-ai
  //    归 non-retryable，此处细分到 quota 桶供诊断面区分）
  if (QUOTA_TEXT_PATTERN.test(errorText(message))) return 'quota';
  // ④ transient 正则（429/5xx/网络/流早断）
  if (piIsRetryable(toPi(message))) return 'transient';
  // ⑤ 保守默认：未知即不可重试（auth/参数/内容策略类重试只会再失败）
  return 'non-retryable';
}

/* ---------------- provider 失败形态识别（07 §5 provider 产品级文案律） ---------------- */

/**
 * provider 失败形态识别产物（07 §5——headless 单发（run 入口）无 UI 可看，
 * 两类「配置错」失败必须给产品级可行动文案而非裸报文：点名 provider +
 * 配置/凭证途径 + 上游原文降附注截断；其余失败原文直出不套本面）。
 */
export interface ProviderFailureDiagnostic {
  /** unconfigured = provider/模型未配置或目录缺席；auth = 鉴权失败 */
  readonly kind: 'unconfigured' | 'auth';
  /** 产品级可行动文案（已含上游原文截断附注——调用方直写 stderr） */
  readonly hint: string;
}

/**
 * 模型解析诊断上下文（2026-12-10 模型解析指路批——04 §5 批注）：
 * host 装配位在失败交给 recovery 之前注入（读侧单源 = settings-store
 * 原始面 readRawCustomProviders——host 侧构造，llm 域只消费不读盘；
 * model-id.ts 零 IO 纯函数面维持）。同一条 LLM_MODEL_NOT_FOUND 至少三
 * 成因（渠道没定义 / 渠道定义了但模型 id 不在 models 清单 / 当前数据
 * 目录根本不是你以为的那个），本上下文携带区分三类成因所需的事实位。
 */
export interface ModelResolutionContext {
  /** 当前数据目录（绝对路径——目录隔离分支点名位） */
  readonly dataDir: string;
  /** settings.json 完整路径（渠道未定义/模型 id 缺席分支点名位） */
  readonly settingsPath: string;
  /** settings.json 是否在场（文件级存在性——非解析成功位） */
  readonly settingsExists: boolean;
  /** settings customProviders 实际在场的渠道 id 清单（原始面键序） */
  readonly customProviderIds: readonly string[];
  /** 出错 provider 的 models 清单（settings 原始面——provider 在 customProviders 时在场） */
  readonly providerModels?: readonly string[];
  /** 默认数据目录（~/.berry-agent——目录隔离分支对照位） */
  readonly defaultDataDir: string;
  readonly providerRegisteredInCatalog?: boolean;
  readonly modelInProviderCatalog?: boolean;
  /** 出错 provider 的协议（settings 原始面——openai-completions 形才附 discover 尾；anthropic-messages 形该动词必拒） */
  readonly providerProtocol?: string;
}

/** 渠道/模型清单并列点名帽（超帽截断 + 计数——防 hint 刷屏；RunOutcome.error 同族考量） */
const LISTING_CAP = 8;

/** 清单并列点名（空集如实「无」；超帽列前 8 + 总数计数） */
function listingOf(ids: readonly string[]): string {
  if (ids.length === 0) return '无';
  const shown = ids.slice(0, LISTING_CAP).join('、');
  return ids.length > LISTING_CAP ? `${shown} 等 ${ids.length} 个` : shown;
}

/**
 * 模型解析指路单源分叉（2026-12-10 模型解析指路批——04 §5 批注）：按诊断
 * 上下文把 LLM_MODEL_NOT_FOUND 的三类成因各自指路，**回 undefined = 不接管**
 * （调用方回落通用文案）。消费面两处同源：diagnoseProviderFailure 的
 * unconfigured hint（run 入口 stderr + 通道信封 enrich）与启动期模型目录
 * 探测 warn（tui-entry checkModelInCatalog 消费位）。
 *
 * 分叉序（特异性降序）：
 * ① 目录隔离——数据目录 ≠ 默认目录且无 settings.json（聚合端注入
 *    BERRY_AGENT_DATA_DIR 的真实故障主形态：渠道定义与凭证全在另一目录）；
 * ② 渠道未定义——settings 在场但 customProviders 无该 provider（点名现有
 *    渠道清单 + 手编/向导两路生效时点差）；
 * ③ 模型 id 缺席——provider 已定义但 id 不在其 models 清单（点名清单内容，
 *    照抄可修形）。
 * 边界：上下文缺席 = 不接管（旧调用面零变化）；provider 是内置目录 id =
 * 不接管（内置渠道无①②两成因，拼写指路归通用文案）；标识形非法（无斜杠/
 * 空段）= 不接管（provider 段不可提取）。文案遵 07 §4.4 替词表（用户面
 * 「默认」非「缺省」）；零凭证值入面。
 */
export function modelResolutionHint(
  modelSpec: string,
  context: ModelResolutionContext | undefined,
): string | undefined {
  if (context === undefined) return undefined;
  // 标识形非法：provider 段不可提取（SPEC_INVALID 族归通用文案，本函数不接管）
  const slash = modelSpec.indexOf('/');
  if (slash <= 0 || slash === modelSpec.length - 1) return undefined;
  const provider = modelSpec.slice(0, slash);
  const id = modelSpec.slice(slash + 1);
  // 内置渠道：目录恒在册，①②两成因结构性缺席——拼写指路归通用文案
  if (builtinProviderIds().includes(provider)) return undefined;
  // 指路交叉引用尾（04 §5 对等批注⑨）：headless（run/ACP）场景 /setup 不可
  // 达，三成因分支统一附状态面动词给可达出路；TUI 警告面同文（单源零漂移）
  const statusTail = '；berry models status 可查当前配置态';
  // ① 目录隔离形（最高特异性）：无 settings.json 且目录 ≠ 默认目录
  if (!context.settingsExists) {
    if (context.dataDir !== context.defaultDataDir) {
      return (
        `当前数据目录 ${context.dataDir} 无 settings.json——` +
        `现有自定义渠道：无，未定义渠道 "${provider}"。` +
        `渠道定义与凭证都在数据目录内，换目录即换配置（默认目录：${context.defaultDataDir}）；检查 BERRY_AGENT_DATA_DIR${statusTail}`
      );
    }
    return `数据目录 ${context.dataDir} 无 settings.json——尚未定义任何自定义渠道；/setup 向导可配置或手编 settings.json${statusTail}`;
  }
  const inventory = `当前数据目录 ${context.dataDir} 有 settings.json（${context.settingsPath}）；现有渠道：${listingOf(context.customProviderIds)}`;
  if (!context.customProviderIds.includes(provider)) {
    return `${inventory}。settings.json 未定义渠道 "${provider}"——手编 settings.json 下次启动生效，/setup 向导保存当场生效${statusTail}`;
  }
  if (context.providerRegisteredInCatalog === false) {
    return `${inventory}。settings.json 定义了渠道 "${provider}"，但当前模型目录未注册该渠道——检查渠道配置和启动警告，修正后重启${statusTail}`;
  }
  if (
    context.providerModels !== undefined &&
    !context.providerModels.includes(id) &&
    context.modelInProviderCatalog !== true
  ) {
    // 对症尾按协议分叉（增量审查 MINOR 3 清偿）：discover 动词只受理
    // openai-completions 渠道——anthropic-messages 形指路必失败命令，改附
    // status 出路
    const modelTail =
      context.providerProtocol === 'openai-completions'
        ? `；或 berry models discover ${provider} 从网关拉清单对照`
        : statusTail;
    return `${inventory}。渠道 "${provider}" 已注册，但模型 id "${id}" 不在其 models 清单（现有：${listingOf(context.providerModels)}）——把该 id 补进 settings.json 的 customProviders.${provider}.models 后重启，或使用 /setup${modelTail}`;
  }
  return `${inventory}。settings.json 已定义渠道 "${provider}"——检查启动警告；手编配置需要重启后才生效${statusTail}`;
}

/**
 * 鉴权失败文案族（401/403/invalid api key 族——provider 报文人间千姿，
 * 正则面兜大类；provider 真错误码归一挂 provider 钩子纵切落码前，文案
 * 正则是唯一现实判位——与错误桶表 quota 族判据同境况）。
 */
const AUTH_TEXT_PATTERN =
  /(\b401\b|\b403\b|invalid[^\n]{0,40}api.?key|incorrect api key|api key not (?:valid|found)|unauthorized|authentication|permission denied)/i;

/**
 * pi-ai 原生未配置报文形（2026-09-19 P0 静默链修复批——07 §5 第三判据）：
 * provider 凭证解析失败时 pi-ai models 抛出 `Provider is not configured:
 * <provider>`——非宿主合成码（无 [CODE] 前缀、无 errorCode）、非 auth 文案
 * 族（不含 401/invalid 词面）。修前该报文形 pattern-miss 裸原文直出，用户
 * 无从得知要配什么。文案判位兜底同 [CODE] 前缀判位律（provider 真错误码
 * 归一挂钩子纵切落码前，文案正则是唯一现实判位）。
 */
const UNCONFIGURED_PROVIDER_PATTERN = /Provider is not configured/i;

/**
 * auth 族分面判定（04 §3.5 分面加判注——B3 批裁决二）：独立纯函数与
 * classifyError 四桶分面分立、桶表零改零新桶（auth 桶语义仍 non-retryable
 * ——同态盲重试无意义；「刷新后重试」是换凭证的新请求非同态重试）。
 * 两判位：errorCode 在场码优先（LLM_AUTH_INVALID 即判中）；文案位
 * AUTH_TEXT_PATTERN 同源复用（与 diagnoseProviderFailure 同一正则单源）。
 * 唯一消费位 = 宿主凭证刷新联动腿判据（04 §3.3 条 8，经 AuthRefreshSeam
 * 注入 driver——classifyError 注入同族）。
 */
export function authFamily(message: string, errorCode?: string): boolean {
  // 码优先：结构化错误码是机器判定位（与 classifyError 判定步①同律）
  if (errorCode === 'LLM_AUTH_INVALID') return true;
  // 空文案不判中（与 diagnoseProviderFailure「空文案不判 auth」同律——防误伤）
  return message !== '' && AUTH_TEXT_PATTERN.test(message);
}

/** 上游报文附注截断帽（与 RunOutcome.error 同幅——≤200 字符人读够用） */
const UPSTREAM_NOTE_CAP = 200;

/** 模型标识 → provider 名（'provider/model-id' 前段；无斜杠回退原串） */
function providerNameOf(modelSpec: string): string {
  const slash = modelSpec.indexOf('/');
  return slash > 0 ? modelSpec.slice(0, slash) : modelSpec;
}

/** 上游报文附注（超帽截断加省略号——原文降附注律） */
function upstreamNote(text: string): string {
  return text.length > UPSTREAM_NOTE_CAP ? `${text.slice(0, UPSTREAM_NOTE_CAP)}…` : text;
}

/**
 * provider 失败形态识别（07 §5——与错误桶表同源居本模块；纯函数零 IO）。
 * 判据三形态（P0 静默链修复批扩第三形）：
 * - unconfigured：宿主合成码 LLM_MODEL_NOT_FOUND / LLM_MODEL_SPEC_INVALID
 *   （stream-fn resolveModel 失败——provider 未注册或目录无此模型；errorCode
 *   与 `[CODE]` 文案前缀双在位，任一判位命中即识——run settle 只透传
 *   errorMessage 时文案判位兜底）；
 * - unconfigured'：pi-ai 原生报文 `Provider is not configured: <provider>`
 *   （凭证解析失败——pi-ai models 抛出非宿主合成码；文案判位兜底）；
 * - auth：错误文案正则。
 * 非三形态回 undefined——调用方原文直出（transient/quota 族已有桶语义，
 * 不在本面越俎）。
 *
 * 第三参（2026-12-10 模型解析指路批——04 §5 批注）：可选诊断上下文——
 * unconfigured 模型族命中且 modelResolutionHint 接管时，hint 换三类成因
 * 指路文案（目录隔离/渠道未定义/模型 id 缺席）；上下文缺席或 hint 不接管
 * = 现行通用文案零变化（旧调用面兼容）。装配位注入（host 侧 settings-store
 * 原始面构造），本函数仍是纯函数零 IO。
 */
export function diagnoseProviderFailure(
  failure: { readonly errorMessage?: string; readonly errorCode?: string },
  modelSpec: string,
  context?: ModelResolutionContext,
): ProviderFailureDiagnostic | undefined {
  const text = failure.errorMessage ?? '';
  if (
    failure.errorCode === 'LLM_MODEL_NOT_FOUND' ||
    failure.errorCode === 'LLM_MODEL_SPEC_INVALID' ||
    text.includes('[LLM_MODEL_NOT_FOUND]') ||
    text.includes('[LLM_MODEL_SPEC_INVALID]')
  ) {
    // 三类成因指路（上下文在场且分叉函数接管时替换通用文案——04 §5 批注）
    const specific = modelResolutionHint(modelSpec, context);
    return {
      kind: 'unconfigured',
      hint:
        specific !== undefined
          ? `模型不可用：${modelSpec}——${specific}。上游报文：${upstreamNote(text)}`
          : `模型不可用：${modelSpec}——provider 未注册或目录中无此模型。` +
            `检查模型标识拼写（形如 provider/model-id）；更换默认模型设 BERRY_AGENT_MODEL 环境变量。` +
            `上游报文：${upstreamNote(text)}`,
    };
  }
  // pi-ai 原生未配置报文形（P0 批第三判据）：凭证解析失败非模型缺席——
  // hint 分立指凭证途径（与上面「模型不可用」形不共文案）
  if (text !== '' && UNCONFIGURED_PROVIDER_PATTERN.test(text)) {
    return {
      kind: 'unconfigured',
      // 指路写真通路两途并列：env 生态变量 + 凭证表绑定行（ob-1 回填——
      // manual 行须带 --model-provider 才进模型腿供血面：liveBindingApiKey
      // 只认 meta.modelProvider 绑定行，不带绑定的裸 manual 行不供血）
      hint:
        `模型供应商未配置（${providerNameOf(modelSpec)}）：该 provider 无可用凭证。` +
        `设置对应环境变量（如 ANTHROPIC_API_KEY / OPENAI_API_KEY），` +
        `或录入绑定凭证行：/credentials add <名> <值> --model-provider ${providerNameOf(modelSpec)}（CLI 形 berry credentials add 同参；录入即生效无需重启）；` +
        `更换默认模型设 BERRY_AGENT_MODEL 环境变量（详见 /guide 模型配置段）。` +
        `上游报文：${upstreamNote(text)}`,
    };
  }
  if (text !== '' && AUTH_TEXT_PATTERN.test(text)) {
    return {
      kind: 'auth',
      hint:
        `provider 鉴权失败（${providerNameOf(modelSpec)}）：请配置该 provider 的 API 凭证——` +
        `对应环境变量（如 ANTHROPIC_API_KEY / OPENAI_API_KEY）或数据目录凭证表。` +
        `上游报文：${upstreamNote(text)}`,
    };
  }
  return undefined;
}

/**
 * 单次 assistant 产出的有界重试（04 §3.7 complete 单发的轻量重试零件；
 * pi 原用途挂 compaction 摘要旁路）。abort 归一为 aborted 消息、非可重试
 * 错误立即返回、成功即返回——语义细节见 pi-ai retry.ts 文档注释。
 */
export async function retryAssistantCall(
  produce: () => Promise<AssistantMessage>,
  policy: RetryPolicy,
  signal?: AbortSignal,
  callbacks?: RetryCallbacks,
): Promise<AssistantMessage> {
  const final = await piRetryAssistantCall(async () => toPi(await produce()), policy, signal, callbacks);
  return final as unknown as AssistantMessage;
}
