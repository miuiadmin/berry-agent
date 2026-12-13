/**
 * llm — 自定义渠道 provider 工厂（2026-09-28 模型渠道批 C-1；机制真源 =
 * 立项档 00-立题-模型渠道与向导重做-20260928 §三 + 04 §9 ⑥ 第五键批注）。
 *
 * 定位：settings.json `customProviders` 定义件（非敏感——key 走凭证表绑定行
 * 单源）→ pi-ai Provider 实例的单键工厂。pi-ai 裸导入纪律属地（本文件即
 * llm 模块），host 侧只传纯配置与取 key 闭包——适配知识零外泄（评审 ② 裁决：
 * llm 域单键工厂出口，host 不手造 Provider）。
 *
 * 裸 id 律（评审致命项 #1——本件核心不变式）：**Model.id 恒写裸形**
 * （`def.models` 条目原样即裸模型 id）。全形 `${providerId}/${modelId}` 的
 * 投影单源在 complete.ts toModelInfo；注册侧填全形则 parseModelSpec 首斜杠
 * 分割后 `getModel(provider, bareId)` 恒 miss，运行时必炸 LLM_MODEL_NOT_FOUND
 * ——pi-ai 目录裸 id 约定（内置 models.json 全裸形）同律。回归锁 =
 * custom-provider-factory.test「裸 id 注册律」。
 */
import type { Api, AuthResult, Model, Provider, ProviderAuth } from '@earendil-works/pi-ai';
import { createProvider } from '@earendil-works/pi-ai';
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import {
  deleteCustomProviderMetaSources,
  normalizeModelInput,
  resolveCustomModelMeta,
  setCustomProviderMetaSources,
  type ModelInputModality,
  type ModelMetaSources,
} from './model-knowledge.js';
import { builtinProviderIds } from './runtime.js';

/**
 * 自定义渠道协议枚举——与 pi-ai KnownApi 字面精确一致（两主流 wire format；
 * 立项档 §三「协议枚举与 pi-ai KnownApi 精确一致」已核）。
 * Model.api 字段值直接用本枚举（provider 流分派键）。
 */
export type CustomProviderProtocol = 'anthropic-messages' | 'openai-completions';

/** 协议枚举运行时单源（settings 读侧校验值域共用——防两处漂移） */
export const CUSTOM_PROVIDER_PROTOCOLS: readonly CustomProviderProtocol[] = [
  'anthropic-messages',
  'openai-completions',
];

/**
 * settings.json `customProviders` 条目形（04 §9 ⑥ 第五键——非敏感定义件）。
 * - key 不入此表：供血走凭证表绑定行单源（host 侧 resolveKey 闭包注入）；
 * - headers 不得含鉴权材料（本文件模型可读、不在敏感件集——鉴权走凭证行；
 *   向导录入步警示，读侧不执法内容——定性条款归规范面）；
 * - models 为平面裸 id 清单（对象形 cost/limit 挂账——立项档 §三 v1 定形）。
 */
export interface CustomProviderDef {
  /** 展示名（缺省 = 渠道 id） */
  readonly name?: string;
  readonly protocol: CustomProviderProtocol;
  readonly baseUrl: string;
  readonly models: readonly string[];
  /** 额外请求头（非鉴权用途兜底——非标网关自定义头） */
  readonly headers?: Readonly<Record<string, string>>;
  /**
   * 协议分家兼容开关表（pi-8 批——04 §9 ⑥ pi-8 批注）：白名单键集与值域
   * 单源 = customCompatProblem（pi-ai 知识不出 llm 域）；读侧（settings-store）
   * 闭集执法后工厂直挂 Model.compat，本面不重复校验。
   */
  readonly compat?: Readonly<Record<string, unknown>>;
  /**
   * 模型级采样参（pi-8 批——仅 openai 腿生效：pi-ai 侧 Only applied by
   * OpenAI-compatible adapters；anthropic 腿声明 = 读侧坏形丢条）。键黑名单
   * +值标量两判据单源 = customSamplingParamsProblem。
   */
  readonly samplingParams?: Readonly<Record<string, unknown>>;
  /**
   * 按档采样参覆盖表（pi-8 批——合并序：模型级 < 按档 < per-request）。
   * v1 档位键域 = 单值 'off' 闭集（reasoning:false 占位门使 pi-ai
   * clampThinkingLevel 恒夹 'off'，非 off 档行永不命中 = 静默死键——
   * reasoning 升格批落码时扩值域）。判据单源 =
   * customSamplingParamsByThinkingLevelProblem。
   */
  readonly samplingParamsByThinkingLevel?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /**
   * 思考能力声明（pi-4 批——04 §9 ⑥ pi-4 批注）：占位元数据 reasoning:false
   * 占位族**唯一升格件**——true 时本渠道 clampThinkingLevel 可产五档
   * （off/minimal/low/medium/high；xhigh/max 须 thinkingLevelMap 显式条目，
   * 渠道声明面立题时随扩）。两腿思考预算消费均以 model.reasoning 为前置门
   * （anthropic 腿 buildParams 门内挂 budget_tokens / openai 腿
   * resolveClampedThinkingBudget !model.reasoning 门）。
   */
  readonly reasoning?: boolean;
  /**
   * 按档思考预算声明（pi-4 批）：四键闭集 minimal/low/medium/high（xhigh/max
   * 请求档预算侧由 pi-ai clampReasoning 降 high——不设键）**正整数 ≥1**
   * （0 形两义拒收：openai 腿预算 ≤0 不发 / anthropic 腿 min 形）。组装 =
   * 请求级（Model 接口无位〔实测 :930-953〕）——经工厂侧 def 注册表查询单点
   * 进 SimpleStreamOptions.thinkingBudgets。判据单源 =
   * customThinkingBudgetsProblem。
   */
  readonly thinkingBudgets?: Readonly<Partial<Record<'minimal' | 'low' | 'medium' | 'high', number>>>;
  /**
   * 上下文窗口声明——渠道级（批 C·①——04 §9 ⑥ 2026-12-05 批注；2026-12-13 知识表批
   * 翻档解析序）：渠道下全部模型同窗；值域 = **正整数且不小于 8,192**（判据单源 =
   * customContextWindowProblem；读侧 settings-store 按条目级坏形律丢条点名）。
   * 解析序第 ② 阶——压过内置知识表已知参数（显式胜隐式，既有用户零行为变化）；
   * `berry models status` 对压制知识表已知值的渠道级声明提示改用按模型 `*ByModel`。
   * 两个消费方：① 自动压缩判阈分母与呈现窗口；② pi-ai 输出余量计算（按「窗 − 输入 −
   * 余量」夹 max_tokens——声明过小会截断模型输出）。故向导提示引导聚合多模型网关
   * 优先留空，改由手编 `contextWindowByModel` 覆盖异常模型。
   */
  readonly contextWindow?: number;
  /**
   * 按模型窗口覆盖表（批 C·① 主控裁定注——读法乙随批落）：键 = 该条目 models
   * 清单内的裸模型 id，值域同渠道级。解析序第 ① 阶 = `contextWindowByModel[模型 id]`
   * > 渠道级 `contextWindow` > 内置知识表七阶漏斗（resolveCustomModelMeta）。
   * 本表是条目形里第一个**键域依赖另一可编辑字段**（models 清单）的嵌套记录：
   * 读侧对清单外键 / 坏值**降子键**丢弃点名、条目保留（pruneContextWindowByModel
   * ——整条丢渠道过重）；空表 = 无操作；向导只露渠道级一项，本表供手编
   * settings.json（公开文档写明），向导编辑保存按透传律点名透传并按终版模型清单修剪。
   */
  readonly contextWindowByModel?: Readonly<Record<string, number>>;
  /**
   * 输出上限声明——渠道级（04 §9 ⑥ 2026-12-10 批注；2026-12-13 知识表批翻档解析序）：
   * 渠道下全部模型同帽。值域 = **正整数且不小于 1,024**（判据单源 =
   * customMaxTokensProblem；读侧 settings-store 按条目级坏形律丢条点名）。消费方 =
   * pi-ai 输出预算（openai 腿 max_tokens 直取、anthropic 腿思考预算基数）——声明过低
   * 会让长回复被上游钉 `finish_reason:'length'` 截断（思考模型 reasoning tokens 计入
   * 输出预算）。解析序第 ② 阶——压过内置知识表已知参数；未声明时回落知识表/分层占位
   * （推理模型输出未公布取 32,768、其余未知取 8,192）。
   */
  readonly maxTokens?: number;
  /**
   * 按模型输出上限覆盖表（04 §9 ⑥ 2026-12-10 批注；2026-12-13 知识表批更新）：
   * 键 = 该条目 models 清单内的裸模型 id，值域同渠道级。解析序改经七阶独立漏斗
   * （按模型覆盖 > 渠道级 > 内置知识表精确/归一化/内嵌窗口同族 > 家族规则 > 分层占位）。
   * 与 contextWindowByModel 同律：读侧对清单外键 / 坏值**降子键**丢弃点名、
   * 条目保留（pruneMaxTokensByModel）；空表 = 无操作；向导只露渠道级一项，
   * 本表供手编 settings.json，向导编辑保存按透传律点名透传并按终版模型清单修剪。
   */
  readonly maxTokensByModel?: Readonly<Record<string, number>>;
  /**
   * 输入模态声明——渠道级（2026-12-13 内置模型知识表批——04 §9 ⑥ 同日批注）：
   * 作为知识表误判图片能力时的纠偏口。值域为非空字符串数组、取值闭集 `'text' | 'image'`
   * 且必含 `'text'`、禁止重复元素，顺序不限（读侧与构造 `Model.input` 时归一为规范序
   * `['text']` 或 `['text', 'image']`）。判据单源 = customInputProblem。
   */
  readonly input?: readonly ModelInputModality[];
  /**
   * 按模型输入模态覆盖表（2026-12-13 内置模型知识表批——04 §9 ⑥ 同日批注）：
   * 键 = 该条目 models 清单内的裸模型 id，值域同渠道级 `input`。解析序 =
   * `inputByModel[模型 id]` > 渠道级 `input` > 内置知识表漏斗 > 仅文本 `['text']`。
   * 与 contextWindowByModel / maxTokensByModel 同律：读侧对清单外键 / 坏值 /
   * `__proto__` 键**降子键**丢弃点名、条目保留（pruneInputByModel），保留子键一律产出
   * 规范序副本；向导首批不新增输入项，编辑保存按透传律点名透传并按终版模型清单修剪。
   */
  readonly inputByModel?: Readonly<Record<string, readonly ModelInputModality[]>>;
}

/** 取 key 闭包（host 装配位接凭证表绑定行现算——undefined = 未配置） */
export type ResolveCustomProviderKey = () => string | undefined;

// —— pi-8 批判据单源（04 §9 ⑥ pi-8 批注；读侧 settings-store 消费，pi-ai 知识不出 llm 域） ——

/**
 * anthropic-messages 腿 compat 白名单+值域表（13 键——pi-ai
 * AnthropicMessagesCompat 全键；排除 allowedFallbackModels〔服务端 fallback
 * 高级面 v1 不开〕）。值域形：'boolean'＝布尔开关 / readonly string[]＝枚举值集
 * （anthropic 腿 sessionAffinityFormat 单值 'openrouter'）。
 * 2026-12-01 随 pi-ai 1.7.0 +1 键 supportsMessageThreads（04 §9 ⑥ 同日随扩注——
 * Anthropic message threads 开关）。该键与既有 sessionAffinity 两键同依赖请求级
 * sessionId，而宿主流路不向 pi-ai 传 sessionId——故在本宿主仅在册、声明不生效
 * （白名单 = pi-ai compat 全键 − 明示排除键，不按键的在本宿主是否生效取舍；
 * 诚实律落在读侧 warn 告知面——customCompatInertKeys）。
 */
const ANTHROPIC_COMPAT_SCHEMA: Readonly<Record<string, 'boolean' | readonly string[]>> = {
  supportsEagerToolInputStreaming: 'boolean',
  supportsLongCacheRetention: 'boolean',
  sendSessionAffinityHeaders: 'boolean',
  sessionAffinityFormat: ['openrouter'],
  supportsCacheControlOnTools: 'boolean',
  supportsTemperature: 'boolean',
  forceAdaptiveThinking: 'boolean',
  allowEmptySignature: 'boolean',
  supportsStrictTools: 'boolean',
  supportsMidConvoEffort: 'boolean',
  supportsMidConvoSystemMessages: 'boolean',
  supportsMidConvoToolChanges: 'boolean',
  supportsMessageThreads: 'boolean',
};

/**
 * openai-completions 腿 compat 白名单+值域表（26 标量键——pi-ai
 * OpenAICompletionsCompat 标量子集；排除四嵌套键 chatTemplateKwargs/
 * chatTemplateArgs/openRouterRouting/vercelGatewayRouting〔Record/嵌套结构键
 * v1 不开〕）。openai 腿缺省非静态（pi-ai detectCompat 按 baseUrl 探测打底、
 * 用户键逐键 ?? 覆盖）——同一份声明在不同 baseUrl 下实际行为不同。
 * 2026-12-01 随 pi-ai 1.7.0 +3 键（04 §9 ⑥ 同日随扩注）：requiresNonNullAssistantContent
 * （仅工具调用的 assistant 消息 content 须空串非 null）/ requiresToolsWithToolHistory
 * （pi-ai 自 1.5.1 起无工具时不发 `"tools": []`——要求历史含工具调用即必带 tools 的
 * 旧代理须置 true）/ promptCacheKeyMode（prompt_cache_key 发送策略三值；键值取自
 * 请求级 sessionId——本宿主不传，故同 sessionAffinity 两键仅在册、声明不生效）。
 */
const OPENAI_COMPAT_SCHEMA: Readonly<Record<string, 'boolean' | 'number' | readonly string[]>> = {
  supportsStore: 'boolean',
  supportsDeveloperRole: 'boolean',
  supportsReasoningEffort: 'boolean',
  supportsUsageInStreaming: 'boolean',
  supportsFinishReason: 'boolean',
  maxTokensField: ['max_completion_tokens', 'max_tokens'],
  requiresToolResultName: 'boolean',
  requiresAssistantAfterToolResult: 'boolean',
  requiresNonNullAssistantContent: 'boolean',
  requiresToolsWithToolHistory: 'boolean',
  requiresThinkingAsText: 'boolean',
  requiresReasoningContentOnAssistantMessages: 'boolean',
  thinkingFormat: [
    'openai',
    'openrouter',
    'deepseek',
    'together',
    'baseten',
    'zai',
    'qwen',
    'chat-template',
    'qwen-chat-template',
    'string-thinking',
    'ant-ling',
  ],
  zaiToolStream: 'boolean',
  thinkingTokenBudgetField: ['thinking_token_budget', 'thinking_budget', 'thinking_budget_tokens'],
  supportsThinkingTokenBudget: 'boolean',
  supportsOpenAIGrammarTools: 'boolean',
  supportsMidConvoSystemMessages: 'boolean',
  supportsMidConvoToolAdditions: 'boolean',
  supportsStrictMode: 'boolean',
  cacheControlFormat: ['anthropic'],
  sendSessionAffinityHeaders: 'boolean',
  sessionAffinityFormat: ['openai', 'openai-nosession', 'openrouter'],
  promptCacheKeyMode: ['auto', 'enabled', 'disabled'],
  supportsLongCacheRetention: 'boolean',
  vllmPriority: 'number',
};

/**
 * 采样参键黑名单（25 键 = pi-ai openai-completions buildParams 具名赋值字段
 * 全集测绘闭集：初始位 5〔model/messages/stream/prompt_cache_key/
 * prompt_cache_retention〕+ 赋位 17〔含 basetenParams 别名位的
 * chat_template_args〕+ 预算帽动态 3〔thinkingTokenBudgetField 三值枚举——
 * samplingParams 通道注入即预算护栏旁路，恒拒〕）。samplingParams 尾段
 * Object.assign 在 buildParams 最后（覆盖一切具名请求字段）——黑名单是
 * 护栏面/组装面的防旁路执法集；升级 pi-ai 时以 adapter 赋位位全集重测绘随迁
 * （2026-12-01 pi-ai 1.7.0 重测绘：赋位位全集与 1.1.0 一致，无新增）。
 */
const SAMPLING_PARAM_FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
  'model',
  'messages',
  'stream',
  'stream_options',
  'store',
  'prompt_cache_key',
  'prompt_cache_retention',
  'max_tokens',
  'max_completion_tokens',
  'temperature',
  'tools',
  'tool_stream',
  'tool_choice',
  'priority',
  'enable_thinking',
  'reasoning_effort',
  'reasoning',
  'thinking',
  'chat_template_kwargs',
  'chat_template_args',
  'provider',
  'providerOptions',
  'thinking_token_budget',
  'thinking_budget',
  'thinking_budget_tokens',
]);

/** 值域判定（'boolean'/'number' 布尔开 / 数组＝枚举成员）——坏值返回描述、好值 undefined */
function compatValueProblem(
  key: string,
  value: unknown,
  domain: 'boolean' | 'number' | readonly string[],
): string | undefined {
  if (domain === 'boolean') {
    return typeof value === 'boolean' ? undefined : `compat.${key} 须为 boolean`;
  }
  if (domain === 'number') {
    return typeof value === 'number' ? undefined : `compat.${key} 须为 number`;
  }
  return domain.includes(value as string) ? undefined : `compat.${key} 须为 ${domain.join('|')} 之一`;
}

/**
 * compat 条目判据（undefined = 好形）：白名单（按协议分家）+ 值域 +
 * ToolChanges/ToolAdditions 单开依赖违例（pi-ai 侧 Requires
 * supportsMidConvoSystemMessages——单开系静默 no-op 键，诚实律同拒零效果键；
 * anthropic/openai 两腿同形执法）。
 */
export function customCompatProblem(protocol: CustomProviderProtocol, raw: unknown): string | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'compat 须为对象';
  const schema = protocol === 'anthropic-messages' ? ANTHROPIC_COMPAT_SCHEMA : OPENAI_COMPAT_SCHEMA;
  const compat = raw as Record<string, unknown>;
  for (const [key, value] of Object.entries(compat)) {
    // 只认自有键（2026-12-03 收官复审扫尾批①）：原型链键名（toString / constructor 等）不
    // 得查出函数——修前 compatValueProblem 对函数调 .includes 抛 TypeError 而非报「不被支持」
    const domain = Object.hasOwn(schema, key) ? schema[key] : undefined;
    if (domain === undefined) return `compat 键「${key}」不被支持（${protocol} 协议可用键之外）`;
    const problem = compatValueProblem(key, value, domain);
    if (problem !== undefined) return problem;
  }
  // 依赖联动执法（两腿各一——mid-convo 增量工具面键单开 = pi-ai 侧静默 no-op）
  const additionsKey =
    protocol === 'anthropic-messages' ? 'supportsMidConvoToolChanges' : 'supportsMidConvoToolAdditions';
  if (compat[additionsKey] === true && compat.supportsMidConvoSystemMessages !== true) {
    return `${additionsKey} 需与 supportsMidConvoSystemMessages 同时开启（单独开启不生效）`;
  }
  return undefined;
}

/**
 * compat 白名单键面读面（防漂移锁的对照位——本表白名单全集，协议分家）。
 */
export function customCompatKeys(protocol: CustomProviderProtocol): readonly string[] {
  return Object.keys(protocol === 'anthropic-messages' ? ANTHROPIC_COMPAT_SCHEMA : OPENAI_COMPAT_SCHEMA);
}

/**
 * compat 值域读面（防漂移锁的对照位——'boolean' | 'number' | 枚举值集；
 * 白名单外的键回 undefined）。
 */
export function customCompatDomain(
  protocol: CustomProviderProtocol,
  key: string,
): 'boolean' | 'number' | readonly string[] | undefined {
  // 只认自有键（收官复审扫尾批冷读清偿）：白名单外回 undefined 是本读面的契约——原型链键名不得查出函数
  const schema = protocol === 'anthropic-messages' ? ANTHROPIC_COMPAT_SCHEMA : OPENAI_COMPAT_SCHEMA;
  return Object.hasOwn(schema, key) ? schema[key] : undefined;
}

/**
 * 请求级 sessionId 依赖键（两腿并集）：效果取决于宿主是否向 pi-ai 传请求级
 * sessionId（message threads / session-affinity 头 / prompt_cache_key 的键值都
 * 取自它）——本宿主流路不传，故这些键在册受理、声明不生效（04 §9 ⑥ 2026-12-01
 * 随扩注：与「静默 no-op 键诚实律拒之」不冲突——诚实律执法联动键单开与读侧
 * 坏值；本族键无伴键可齐开，拒之破坏「白名单 = pi-ai compat 全键 − 明示排除
 * 键」的对照口径。诚实律落在告知面：读侧 warn 点名，键保留不动）。
 */
const SESSION_ID_DEPENDENT_COMPAT_KEYS: ReadonlySet<string> = new Set([
  'sendSessionAffinityHeaders',
  'sessionAffinityFormat',
  'supportsMessageThreads',
  'promptCacheKeyMode',
]);

/**
 * 渠道声明的 compat 键里在本宿主不生效的那些（读侧 warn 的点名面——判据单源
 * 在此，host 侧不自查键名；未声明 compat = 空数组）。
 */
export function customCompatInertKeys(def: Pick<CustomProviderDef, 'compat'>): readonly string[] {
  if (def.compat === undefined) return [];
  return Object.keys(def.compat).filter((key) => SESSION_ID_DEPENDENT_COMPAT_KEYS.has(key));
}

/**
 * 采样参条目判据（undefined = 好形）：键黑名单（buildParams 具名赋位全集——
 * 防覆盖宿主请求组装产物与预算护栏面）+ 值须 JSON 标量（string/number/
 * boolean——拒嵌套对象防结构注入）。仅 openai 腿可声明（anthropic 腿上游
 * 忽略——读侧另以「腿不支持」坏形丢条，不经本函数）。
 */
export function customSamplingParamsProblem(raw: unknown): string | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'samplingParams 须为对象';
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (SAMPLING_PARAM_FORBIDDEN_KEYS.has(key)) {
      return `samplingParams 键「${key}」不允许设置（请求组装/预算护栏内部字段——恒拒注入）`;
    }
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      return `samplingParams.${key} 值须为 JSON 标量（string/number/boolean）`;
    }
  }
  return undefined;
}

/**
 * 档位键闭集（pi-4 批扩容——04 §9 ⑥ pi-4 批注）：off/minimal/low/medium/
 * high 五档——reasoning:true 后 getSupportedThinkingLevels 实际可产集恰五值
 * （xhigh/max 须 thinkingLevelMap 显式条目〔pi-ai models.js :686-687 特判〕，
 * 自定义渠道无 map 键恒不可产 = 静默死键，诚实律拒之；xhigh/max 档位行随
 * thinkingLevelMap 渠道声明面立题随扩）。
 */
const THINKING_LEVEL_KEYS: ReadonlySet<string> = new Set(['off', 'minimal', 'low', 'medium', 'high']);

/**
 * 按档采样参表判据（undefined = 好形）：外层档位键域 = 五档闭集（pi-4 批
 * 由 'off' 单值扩容——07 §4.4 替词表：思考域用户面文案用「级别」）+
 * 叶值同黑名单+标量两判据（内外两层同执法）。
 */
export function customSamplingParamsByThinkingLevelProblem(raw: unknown): string | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return 'samplingParamsByThinkingLevel 须为对象';
  }
  for (const [level, leaf] of Object.entries(raw as Record<string, unknown>)) {
    // 档位键闭集：五档（reasoning 升格后实际可产集——超集即死键，诚实律点名）
    if (!THINKING_LEVEL_KEYS.has(level)) {
      return `samplingParamsByThinkingLevel 级别「${level}」不支持（当前支持 off/minimal/low/medium/high）`;
    }
    const problem = customSamplingParamsProblem(leaf);
    if (problem !== undefined) return problem.replace(/^samplingParams/, `samplingParamsByThinkingLevel.${level}`);
  }
  return undefined;
}

/**
 * 按档思考预算判据（pi-4 批——undefined = 好形）：四键闭集 minimal/low/
 * medium/high（xhigh/max 请求档预算侧由 pi-ai clampReasoning 降 high——不设
 * 键）+ 值须正整数 ≥1（0 形两义拒收：openai 腿预算 ≤0 不发 / anthropic 腿
 * min 形——语义模糊不开；非整数同拒）。
 */
export function customThinkingBudgetsProblem(raw: unknown): string | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'thinkingBudgets 须为对象';
  for (const [level, value] of Object.entries(raw as Record<string, unknown>)) {
    if (level !== 'minimal' && level !== 'low' && level !== 'medium' && level !== 'high') {
      return `thinkingBudgets 级别「${level}」不支持（当前支持 minimal/low/medium/high）`;
    }
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
      return `thinkingBudgets.${level} 须为 ≥1 的整数`;
    }
  }
  return undefined;
}

// —— 批 C·① 上下文窗口声明判据单源（04 §9 ⑥ 2026-12-05 批注；读侧 settings-store
// 与向导表单校验两方消费，值域不双写） ——

/**
 * 声明窗口值域下界（04 §9 ⑥ 主控补充注 ③）：正整数且不小于 8,192。下界只是
 * 单位手误的护栏（如把 128K 填成 128）、不是输出余量的保证——`Model.contextWindow`
 * 同时喂 pi-ai 的输出余量计算（按「窗 − 输入 − 余量」夹 max_tokens），声明值过小
 * 会把输出空间夹没；真实窗口 ≥ 32K 的常态形无碍，过小的真正护栏是向导 hint。
 */
export const MIN_DECLARED_CONTEXT_WINDOW = 8_192;

/** 千分位格式化（点名文案用——不依赖运行时 ICU 数据，小构建下输出同样确定） */
function thousandsOf(value: number): string {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 值域规则句（渠道级键与覆盖表子键的点名文案共用——读侧 warn 拼接的 reason 段） */
const CONTEXT_WINDOW_RULE = `不小于 ${thousandsOf(MIN_DECLARED_CONTEXT_WINDOW)} 的整数`;

/**
 * 渠道级 / 按模型窗口值域判据（undefined = 好形）：正整数且不小于 8,192。
 * 0 / 负 / 非整数 / 非数 / NaN / 非有限数一律坏值。undefined = 未声明（可选键的
 * 缺席形非坏值）。
 */
export function customContextWindowProblem(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < MIN_DECLARED_CONTEXT_WINDOW) {
    return `contextWindow 须为${CONTEXT_WINDOW_RULE}`;
  }
  return undefined;
}

/**
 * 覆盖表整体形判据（undefined = 好形）：须为非数组对象。空表放行为无操作（与
 * models 空数组同形）；整体形坏 = 条目级坏形（读侧丢条点名——与 compat /
 * samplingParams / thinkingBudgets 诸记录表「须为对象」同律）。
 */
export function customContextWindowByModelShapeProblem(raw: unknown): string | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'contextWindowByModel 须为对象';
  return undefined;
}

/** 覆盖表修剪产物：kept = 保留的自有键子表（新对象）；dropped = 被丢弃子键的点名清单 */
export interface ContextWindowByModelPrune {
  readonly kept: Readonly<Record<string, number>>;
  readonly dropped: ReadonlyArray<{ readonly model: string; readonly problem: string }>;
}

/**
 * 覆盖表逐键修剪（04 §9 ⑥ 主控补充注 ②(b)——「清单外键降子键」）：键不在该条目
 * models 清单内 = 该键丢弃 + 点名（条目保留）；值域坏的子键同律丢弃点名（点名
 * 文案「值须为…」——子键语境不复用渠道级的「contextWindow 须为」措辞）；好键原值
 * 保留。调用前提 = raw 已过 customContextWindowByModelShapeProblem（非对象形不进
 * 本函数）。只认自有键（Object.entries 天然只枚举自有键——原型链键名不会被当成
 * 声明带入 kept）。
 *
 * `__proto__` 自有键（JSON.parse 可造）点名丢弃（批 C 码面冷读首轮清偿：甲 S1）
 * ——修前 kept 是普通对象、`kept['__proto__'] = 数值` 撞 `__proto__` setter 静默
 * 无操作（键丢而零点名）；即便 models 清单含同名模型 id 也不入表（原型链保留名
 * 不作覆盖键——工厂查键只认自有键的纵深位同律）。kept 经条目对 + Object.fromEntries
 * 收集（自有数据属性定义，不经 setter）。
 */
export function pruneContextWindowByModel(
  raw: Readonly<Record<string, number>>,
  models: readonly string[],
): ContextWindowByModelPrune {
  const modelSet = new Set(models);
  const keptEntries: Array<[string, number]> = [];
  const dropped: Array<{ model: string; problem: string }> = [];
  for (const [model, value] of Object.entries(raw)) {
    if (model === '__proto__') {
      dropped.push({ model, problem: '不允许作为覆盖键（原型链保留名）' });
      continue;
    }
    if (!modelSet.has(model)) {
      dropped.push({ model, problem: '不在该渠道模型清单内' });
      continue;
    }
    const problem = customContextWindowProblem(value);
    if (problem !== undefined) {
      dropped.push({ model, problem: `值须为${CONTEXT_WINDOW_RULE}` });
      continue;
    }
    keptEntries.push([model, value]);
  }
  return { kept: Object.fromEntries(keptEntries), dropped };
}

// —— 输出上限声明判据单源（04 §9 ⑥ 2026-12-10 批注；读侧 settings-store 与向导
// 表单校验两方消费，值域不双写） ——

/**
 * 声明输出上限值域下界（1,024 tokens——04 §9 ⑥ 2026-12-10 批注）：单位手误
 * 护栏（如把 32,768 填成 327 这类形）；不是配额保证——真实上限由上游模型决定，
 * 超限由上游报错自曝（不做臆造帽）。
 */
export const MIN_DECLARED_MAX_TOKENS = 1_024;

/** 值域规则句（渠道级键与覆盖表子键的点名文案共用——读侧 warn 拼接的 reason 段） */
export const MAX_TOKENS_RULE = `不小于 ${thousandsOf(MIN_DECLARED_MAX_TOKENS)} 的正整数`;

/**
 * 渠道级 / 按模型输出上限值域判据（undefined = 好形）：正整数且不小于 1,024。
 * 0 / 负 / 非整数 / 非数 / NaN / 非有限数一律坏值（Number.isSafeInteger 同时拒绝
 * 超安全整数——值域无**显式**上界，隐式上界即此）。undefined = 未声明（可选键的
 * 缺席形非坏值）。
 */
export function customMaxTokensProblem(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < MIN_DECLARED_MAX_TOKENS) {
    return `maxTokens 须为${MAX_TOKENS_RULE}`;
  }
  return undefined;
}

/**
 * 覆盖表整体形判据（undefined = 好形）：须为非数组对象。空表放行为无操作（与
 * models 空数组同形）；整体形坏 = 条目级坏形（与 contextWindowByModel 同律）。
 */
export function customMaxTokensByModelShapeProblem(raw: unknown): string | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'maxTokensByModel 须为对象';
  return undefined;
}

/** 覆盖表修剪产物：kept = 保留的自有键子表（新对象）；dropped = 被丢弃子键的点名清单 */
export interface MaxTokensByModelPrune {
  readonly kept: Readonly<Record<string, number>>;
  readonly dropped: ReadonlyArray<{ readonly model: string; readonly problem: string }>;
}

/**
 * 覆盖表逐键修剪（04 §9 ⑥ 2026-12-10 批注——与 pruneContextWindowByModel 同律）：
 * 键不在该条目 models 清单内 = 该键丢弃 + 点名（条目保留）；值域坏的子键同律丢弃
 * 点名（点名文案「值须为…」——子键语境不复用渠道级的「maxTokens 须为」措辞）；
 * 好键原值保留。调用前提 = raw 已过 customMaxTokensByModelShapeProblem（非对象形
 * 不进本函数）。只认自有键（Object.entries 天然只枚举自有键）。
 *
 * `__proto__` 自有键（JSON.parse 可造）点名丢弃（与 contextWindow 先例同族）——
 * 即便 models 清单含同名模型 id 也不入表（原型链保留名不作覆盖键）。kept 经条目
 * 对 + Object.fromEntries 收集（自有数据属性定义，不经 setter）。
 */
export function pruneMaxTokensByModel(
  raw: Readonly<Record<string, number>>,
  models: readonly string[],
): MaxTokensByModelPrune {
  const modelSet = new Set(models);
  const keptEntries: Array<[string, number]> = [];
  const dropped: Array<{ model: string; problem: string }> = [];
  for (const [model, value] of Object.entries(raw)) {
    if (model === '__proto__') {
      dropped.push({ model, problem: '不允许作为覆盖键（原型链保留名）' });
      continue;
    }
    if (!modelSet.has(model)) {
      dropped.push({ model, problem: '不在该渠道模型清单内' });
      continue;
    }
    const problem = customMaxTokensProblem(value);
    if (problem !== undefined) {
      dropped.push({ model, problem: `值须为${MAX_TOKENS_RULE}` });
      continue;
    }
    keptEntries.push([model, value]);
  }
  return { kept: Object.fromEntries(keptEntries), dropped };
}

// —— 输入模态声明判据单源（2026-12-13 内置模型知识表批——04 §9 ⑥ 同日批注；
// 读侧 settings-store 与向导透传修剪共用，值域不双写） ——

/** 输入模态值域规则句（渠道级与覆盖表子键点名文案共用） */
export const CUSTOM_INPUT_RULE = '非空字符串数组，元素仅限 text|image、必含 text 且不可重复';

/**
 * 输入模态规范序副本（`['image', 'text']` → `['text', 'image']`、`['text']` → `['text']`）。
 * 读侧投影与工厂构造均经本函数归一，防顺序差异与引用共享。
 */
export function normalizeCustomInput(value: readonly ModelInputModality[]): ModelInputModality[] {
  return normalizeModelInput(value);
}

/**
 * 渠道级 / 按模型输入模态值域判据（undefined = 好形）：
 * 非空字符串数组、元素闭集 `'text' | 'image'`、必含 `'text'`、禁止重复元素、顺序不限。
 * `undefined` = 未声明（可选键缺席非坏值）。
 */
export function customInputProblem(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0) {
    return `input 须为${CUSTOM_INPUT_RULE}`;
  }
  const seen = new Set<string>();
  for (const item of value) {
    if (item !== 'text' && item !== 'image') {
      return `input 须为${CUSTOM_INPUT_RULE}`;
    }
    if (seen.has(item)) {
      return `input 须为${CUSTOM_INPUT_RULE}`;
    }
    seen.add(item);
  }
  if (!seen.has('text')) {
    return `input 须为${CUSTOM_INPUT_RULE}`;
  }
  return undefined;
}

/**
 * 输入模态覆盖表整体形判据（undefined = 好形）：须为非数组普通对象。
 * 空表放行为无操作；整体形坏 = 条目级坏形（与 contextWindowByModel / maxTokensByModel 同律）。
 */
export function customInputByModelShapeProblem(raw: unknown): string | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'inputByModel 须为对象';
  return undefined;
}

/** 输入模态覆盖表修剪产物：kept = 规范序自有键子表（新对象）；dropped = 被丢弃子键清单 */
export interface InputByModelPrune {
  readonly kept: Readonly<Record<string, readonly ModelInputModality[]>>;
  readonly dropped: ReadonlyArray<{ readonly model: string; readonly problem: string }>;
}

/**
 * 输入模态覆盖表逐键修剪（2026-12-13 内置模型知识表批——04 §9 ⑥ item 5）：
 * - `__proto__` 自有键点名丢弃（原型链保留名，即便 models 含同名也不入表）；
 * - 不在同条目 models 清单内的键点名丢弃（条目保留）；
 * - 值域坏（含显式 `undefined`）的子键点名丢弃（条目保留）；
 * - 合法保留子键一律经 `normalizeCustomInput` 产出规范序副本（`['text']` 或 `['text', 'image']`）。
 * 纯函数只返回 `{ kept, dropped }`，键保留或移除由 `settings-store` 包裹件承载。
 */
export function pruneInputByModel(
  raw: Readonly<Record<string, readonly ModelInputModality[]>>,
  models: readonly string[],
): InputByModelPrune {
  const modelSet = new Set(models);
  const keptEntries: Array<[string, ModelInputModality[]]> = [];
  const dropped: Array<{ model: string; problem: string }> = [];
  for (const [model, value] of Object.entries(raw)) {
    if (model === '__proto__') {
      dropped.push({ model, problem: '不允许作为覆盖键（原型链保留名）' });
      continue;
    }
    if (!modelSet.has(model)) {
      dropped.push({ model, problem: '不在该渠道模型清单内' });
      continue;
    }
    if (value === undefined || customInputProblem(value) !== undefined) {
      dropped.push({ model, problem: `值须为${CUSTOM_INPUT_RULE}` });
      continue;
    }
    keptEntries.push([model, normalizeCustomInput(value)]);
  }
  return { kept: Object.fromEntries(keptEntries), dropped };
}

/**
 * 占位元数据（2026-12-13 内置模型知识表批翻档——04 §9 ⑥ 同日批注）：
 * - contextWindow / maxTokens / input 三项已改走同域 `resolveCustomModelMeta` 七阶独立漏斗
 *   （按模型覆盖 > 渠道级 > 知识表精确 > 归一化 > id 内嵌窗口+同族 > 家族规则 > 分层占位：
 *   上下文未知 128K、推理模型输出未公布 32,768、其余未知输出 8,192、图片未知 `['text']`）；
 * - cost 四率全零维持占位：预算面诚实「无价目数据」（高报/臆造价目即预算护栏失真）；
 * - reasoning 维持 `def.reasoning ?? false` 由用户显式声明（不随表自动接线，避免误改请求体形态）。
 */
const ZERO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } as const;

// —— pi-4 批承载面（04 §5 定谳）：工厂侧 def 注册表 ——
// create 时登记 id→def（装配/向导两注册腿同经本工厂——单点维护）、卸载腿
// 同步摘（host 侧 unregisterCustomProviderDef）；查询单点供 stream-fn
// buildPiOptions 组装请求级 thinkingBudgets（Model 接口无位〔实测
// :930-953〕——与 pi-8 samplingParams「Model 直挂」不同形；defaults 注入
// 形否决〔穿 agent 契约面〕，def 构造者持有 def 知识链最短，llm 域内自持）
const channelDefs = new Map<string, CustomProviderDef>();

/**
 * 除名自定义渠道 def 注册表与运行时溯源侧表（卸载腿与注册被拒回撤同步摘——
 * 04 §9 ⑥ 2026-12-13 批注：channelDefs 与溯源侧表生命周期同律）。
 */
export function unregisterCustomProviderDef(id: string): void {
  channelDefs.delete(id);
  deleteCustomProviderMetaSources(id);
}

/**
 * 生效思考预算查询（pi-4 组装位单点）：undefined = 非 custom 渠道或未声明
 * ——组装位缺席形（不虚构预算）。返回浅拷贝防注册表外泄可变引用。
 */
export function customThinkingBudgetsFor(
  providerId: string,
): Readonly<Partial<Record<'minimal' | 'low' | 'medium' | 'high', number>>> | undefined {
  const budgets = channelDefs.get(providerId)?.thinkingBudgets;
  return budgets !== undefined ? { ...budgets } : undefined;
}

/**
 * 造自定义渠道 Provider。
 *
 * @param id 渠道 id（settings customProviders 的 Record 键——保留字执法单源
 *   在 stack.registerCustomProvider 注册口〔R-1 评审修复役——装配/向导/编辑
 *   三腿同口；拒注回执 + host 侧 warn 跳条〕；本工厂同步设内置保留字撞名防写护栏，
 *   命中 `builtinProviderIds()` 时不写入 `channelDefs` 与溯源侧表，防先写后拒污染内置一方 provider）
 * @param def 渠道定义件（protocol/baseUrl/models/headers + 声明键对三族——上下文
 *   窗口 contextWindow/contextWindowByModel、输出上限 maxTokens/maxTokensByModel、
 *   输入模态 input/inputByModel）
 * @param resolveKey 凭证取值闭包（装配位接凭证表现算——缺席 = 未配置态）
 */
export function createCustomChannelProvider(
  id: string,
  def: CustomProviderDef,
  resolveKey: ResolveCustomProviderKey,
): Provider {
  // Model 构造：裸 id 律 + 七阶独立漏斗（resolveCustomModelMeta）；api 字段值 = 协议枚举
  // （Model 级 provider/baseUrl 必填——pi-ai 全 Model 携带，此处渠道级同值）。
  // pi-8 三键直挂 Model 级字段；pi-4 reasoning 维持 def.reasoning ?? false。
  // 2026-12-13 内置模型知识表批：contextWindow / maxTokens / input 经 resolveCustomModelMeta
  // 独立落源，溯源快照收集进 sourceEntries 写入同域溯源侧表（不污染 pi-ai Model 对象）。
  const sourceEntries = new Map<string, ModelMetaSources>();
  const models: Model<Api>[] = def.models.map((bareId) => {
    const meta = resolveCustomModelMeta(def, bareId);
    sourceEntries.set(bareId, meta.sources);
    return {
      id: bareId,
      name: bareId,
      api: def.protocol,
      provider: id,
      baseUrl: def.baseUrl,
      reasoning: def.reasoning ?? false,
      input: [...meta.input],
      cost: { ...ZERO_COST },
      contextWindow: meta.contextWindow,
      maxTokens: meta.maxTokens,
      // 自定义渠道头透传（非鉴权材料——定性见 CustomProviderDef 头注）
      ...(def.headers !== undefined ? { headers: { ...def.headers } } : {}),
      ...(def.compat !== undefined ? { compat: { ...def.compat } as Model<Api>['compat'] } : {}),
      ...(def.samplingParams !== undefined ? { samplingParams: { ...def.samplingParams } } : {}),
      ...(def.samplingParamsByThinkingLevel !== undefined
        ? {
            // 嵌套表深拷贝（内层 Record 共享引用会跨渠道条目串写）
            samplingParamsByThinkingLevel: Object.fromEntries(
              Object.entries(def.samplingParamsByThinkingLevel).map(([level, params]) => [level, { ...params }]),
            ),
          }
        : {}),
    } satisfies Model<Api>;
  });
  // 撞名防护第一道（工厂侧——04 §9 ⑥ 2026-12-13 批注）：id 命中内置一方保留字时不写入
  // channelDefs 与溯源侧表，防先写后拒污染内置 provider 溯源与思考预算；重注册覆写整槽清陈化项
  if (!builtinProviderIds().includes(id)) {
    channelDefs.set(id, def);
    setCustomProviderMetaSources(id, sourceEntries);
  }
  // auth 最小实装：ProviderAuth 是 {apiKey?, oauth?} 容器——走 apiKey 腿；
  // resolve 是 Models.checkAuth 的判据位（key 在场即已配置；apiKey 注入请求
  // 头由协议 streams 自理：anthropic=x-api-key / openai=Bearer——v1 按协议
  // 标准头，头风格推断挂账）；login/check 缺席 = ambient-only 语义（宿主
  // 向导自管录入路径，不走 pi-ai 交互 login）
  const auth: ProviderAuth = {
    apiKey: {
      name: `${def.name ?? id} API key`,
      resolve: async (): Promise<AuthResult | undefined> => {
        const key = resolveKey();
        if (key === undefined || key === '') return undefined;
        return { auth: { apiKey: key }, source: 'credentials' };
      },
    },
  };
  // api 单实现形（单协议渠道——streams 直接给单实现非按 model.api 分派 map）
  const api = def.protocol === 'anthropic-messages' ? anthropicMessagesApi() : openAICompletionsApi();
  return createProvider({
    id,
    name: def.name ?? id,
    baseUrl: def.baseUrl,
    ...(def.headers !== undefined ? { headers: { ...def.headers } } : {}),
    auth,
    models,
    api,
  });
}
