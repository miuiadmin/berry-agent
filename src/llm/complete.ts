/**
 * llm — 单发受托管补全服务（04 §3.7 complete 单发 + §5 预算两维）。
 *
 * complete 是后台件（compaction 摘要、goal 轮间沉淀、记忆 review）发起单次
 * 补全的唯一合法路径：
 * 1. 轻量单发就是单发——不起 subagent loop（loop 装配是任务委派的成本，
 *    不是摘要/分类的成本）；
 * 2. 复用 resolveModel + retryAssistantCall + StreamFnDefaults——与主对话
 *    同一模型解析、重试语义与请求参数面，调用方不另立炉灶。
 *
 * 预算闸门（04 §5 两维——承 berry 三维删插件维，2026-09-04 立项裁决）：
 * canAfford(priority)——foreground 恒 true（用户可见请求永远放行）；background
 * 当日后台累计 tokens < 限额（缺省 4M）。执法位点 = llm 层拒发
 * （LLM_BUDGET_EXCEEDED 拒在请求发出前）；底账 = 注入的聚合查询
 * （backgroundSpentToday 读侧）——余额不存储、重放推导（llm/usage durable
 * 事件聚合，05 篇）。硬拒之上另有软着陆层（04 §5 预警三档）：backgroundUsage
 * 投影读面 + budgetAdvisoryLevel 档位判定（70/85/95%）供装配位铸造瞬态预警
 * 注入文案；子代理 90% reserve 线常量同件单源（SUBAGENT_RESERVE_THRESHOLD）。
 */

import type { AssistantMessage, Message, ModelInfo, Usage } from '../contracts/index.js';
import { BaseError } from '../contracts/index.js';
import { randomUUID } from 'node:crypto';
import type { LlmRuntime } from './runtime.js';
import { formatModelId } from './model-id.js';
import type { HookDispatchWindow, StreamFnDefaults } from './stream-fn.js';
import { stripWatchdogDefaults, observationCallbacks } from './stream-fn.js';
import type { InFlightTracker } from './inflight.js';
import { classifyError, type ErrorBucket, retryAssistantCall, type RetryPolicy } from './recovery.js';
import type { Message as PiMessage, AssistantMessageEvent, SimpleStreamOptions } from '@earendil-works/pi-ai';

/** 单发补全请求（调用方参数面——凭证禁入：一律走 CredentialStore 缺省解析） */
export interface CompleteRequest {
  /** 系统提示词（缺省无） */
  systemPrompt?: string;
  /** 补全输入（标准三角色直通 pi-ai——超集兼容子集零转换；单发面不收工具） */
  messages: Message[];
  /** 模型标识（"provider/model-id"）；缺省继承 defaultModel() */
  model?: string;
  /** HTTP 请求超时（毫秒），覆盖构造期 StreamFnDefaults.timeoutMs */
  timeoutMs?: number;
  /** 本次单发请求的输出 token 上限覆盖（摘要请求专用输出预算例外，04 §3.7 / §5） */
  maxTokens?: number;
  /** 取消信号（透传 pi-ai + retryAssistantCall——abort 归一为 aborted 终态消息，不重试） */
  signal?: AbortSignal;
  /**
   * 'background' 接预算闸门（04 §5）：后台调用且当日后台累计 tokens 已达限额
   * → LLM_BUDGET_EXCEEDED 拒发（调用方捕获即「跳过本轮、下个周期再试」）；
   * 'foreground' 恒放行——用户可见请求永远优先。
   */
  priority?: 'background' | 'foreground';
  /**
   * 计量归因声明（04 §5 单发计量批 mq 定形——2026-09-14）：complete 是无会话
   * 态服务，落 llm/usage 需调用方声明归因会话（服务级回调无会话位是有意契约
   * 形非缝）。在场 → 装配层 onUsage 回调按该 sessionId 落 llm/usage durable 事件
   *（usageBucketsOf 单源映射 + 进程内当日缓存同推）；缺席 → 不落账（装配层
   * 落账 handler 自 warn 丢账可观测——「不静默」律）。归因三形：compaction →
   * 压缩会话流 / goal → 绑定会话流 / memory → 周期触发会话流。
   */
  metering?: { sessionId: string };
  /**
   * 增量回调（04 §3.7 2026-12-09 上下文压缩进度呈现批注 ②）：在场时单发实现改走主流式
   * 事件逐事件消费（累计文本块、逐增量回调；终值仍取终态消息——与现行 `stream.result()`
   * 消费同值），对调用方仍是单发 Promise；缺席时现行消费形态零变。回调携**迄今全文**
   * （文本块拼接串、thinking 块不计），只在首枚文本增量后出现（不设「流已建立」空回调
   * ——思考期与首 token 前零回调）；transient 重试续发时全文自空重起、如实上报；非流式
   * 通道零回调。只读观测位——产物以终值为准、回调内容不截断不采信。回调异常隔离
   * （`onUsage` 同律——观测位 = 装配选项 onProgressError）。
   */
  onProgress?: (fullTextSoFar: string) => void;
}

/** 单发补全结果：终态消息 + 用量 + 计量身份（usage 已过 onUsage 计量回调） */
export interface CompleteResult {
  message: AssistantMessage;
  usage: Usage;
  /**
   * 本次补全的结算 id（settlement 幂等身份——llm/usage 事件 callId 字段源）：
   * 每次 complete 调用唯一生成，装配层落 durable 计量事件携此 id。
   */
  callId: string;
  /** 本次调用的预算道（装配层落 llm/usage 事件的 priority 字段源） */
  priority: 'background' | 'foreground';
  /**
   * 本次调用墙钟耗时（毫秒——llm/usage 事件 elapsedMs 字段源）：全调用口径
   * （含 transient 重试）；观测面 dur_ms 聚合的源之一。
   */
  elapsedMs: number;
}

/** 单发服务面（complete + provider 注册/注销 + 模型目录只读投影 + canAfford 预算闸门） */
export interface LlmService {
  /** 注册/替换 provider（按 id upsert）；返回注销函数（插件卸载路径） */
  registerProvider(provider: Parameters<LlmRuntime['registerProvider']>[0]): () => void;
  /** 按 id 移除 provider */
  unregisterProvider(id: string): void;
  /**
   * 模型目录只读投影（pi-ai Models 接口包装——与主对话同一 Models 实例，
   * registerProvider 增补即刻可见）：投影形 ModelInfo，传输/配置面不披露。
   */
  listModels(provider?: string): ModelInfo[];
  /** 单模型查询（listModels 的点查形态，同表同账；id = "provider/model-id" 全形） */
  getModel(id: string): ModelInfo | undefined;
  /** 单发受托管补全（本文件主角） */
  complete(req: CompleteRequest): Promise<CompleteResult>;
  /**
   * 预算闸门查询（04 §5 两维）：'foreground' 恒 true；'background' = 当日后台
   * 累计 tokens（in+out 主计费桶）< 限额。数据源 = 注入的聚合查询
   * （backgroundSpentToday——底账为 llm/usage durable 事件的投影：余额不存、
   * 重放推导，重启不清零、用户可审计；llm 模块不持有账，只持有闸门机制）。
   * 超限执法只落 background（后台拒新跑）；foreground 恒放行花销照进账。
   */
  canAfford(priority: 'background' | 'foreground'): boolean;
  /**
   * 当日后台预算投影（04 §5 软着陆层——遗漏审计批 H）：spent/limit 与
   * canAfford 同源同账（spentToday / backgroundBudgetTokens 单点）的数值面
   * ——预警三档（70/85/95%）与子代理 reserve 线（90%）消费位经此取比值，
   * 不再各自读底账。llm 件不持档位语义（档位判定 budgetAdvisoryLevel 单源
   * 纯函数），文案铸造归装配位。
   */
  backgroundUsage(): BackgroundBudgetUsage;
  /**
   * 当日全道已耗 tokens（呈现专用读面——/status 副屏快照档消费〔V-4 注⑪⑤
   * 今日段退役迁位〕）：口径 =
   * foreground + background 两道合计 SUM(input+output) 主计费桶（05 §1.1
   * 表注同律——cache 桶不进）。**与闸门口径分立**：canAfford / backgroundUsage
   * / 预警三档 / reserve 线仍只认 backgroundSpentToday 注入位，本读面扩张
   * 到全道不反噬任何执法面（呈现口径，非预算口径）。缺省无装配 = 0
   * （lib 形态同 backgroundSpentToday 律）。
   */
  allLanesSpentToday(): number;
  /**
   * 错误桶判定（04 §3.5——recovery.ts classifyError 单源表的服务面公开位）：
   * conversation 件等宿主内消费方经服务面取用（拓扑不含 llm 边时判定器经
   * 服务面注入驱动——「全仓无第二分类处」的执法前提是宿主面可得）。
   * 第二参 `contextWindow`（批 C·③ 判桶携窗）：透传静默溢出 / length 零输出两路
   * 的窗口门——窗口按模型目录取（消费方经 getModel 点查携入，非装配期定死）；
   * 缺席 = 两路关闭、仅显式报错正则一路。原 `isContextOverflowFor(message, model)`
   * 同义位自此退役（批 C·③ 二选一——不留两处同义判定；修前全仓零产码消费位）。
   */
  classifyError(message: AssistantMessage, contextWindow?: number): ErrorBucket;
}

/** 服务构造选项 */
export interface LlmServiceOptions {
  /** llm 运行时（Models 宿主——与主对话共用同一实例） */
  runtime: LlmRuntime;
  /** 请求参数默认值（与 createStreamFn 共用同一份——重试/采样档位全宿主一致） */
  defaults?: StreamFnDefaults;
  /**
   * per-provider 在飞计数器（04 §3.6——与 createStreamFn 共享同一份：两出口
   * 同源计数名实相符。complete 路达帽**同拒**：produce 返回 LLM_INFLIGHT_LIMIT
   * 错误终态 → pi-ai 正则归 non-retryable 上抛 LLM_COMPLETE_FAILED——过载期
   * 单发失败由调用方自然重试，不造排队口子。
   */
  tracker?: InFlightTracker;
  /** 会话当前模型缺省（函数面：运行时可变） */
  defaultModel: () => string;
  /** 有界重试策略（缺省开 1 次重试——transient 网络抖动兜底，非 loop 级成本） */
  retry?: RetryPolicy;
  /**
   * 用量计量回调（底账接线 seam——canAfford 数据源的写侧：host 装配根在此落
   * llm/usage durable 事件，read 侧聚合查询注入 backgroundSpentToday，两侧经
   * 事件日志闭合为同一本账）。回调异常被隔离：计量是观测面，不拖垮补全结果本身。
   * 第三参 metering 透传 CompleteRequest.metering（04 §5 单发计量批——归因
   * 声明随请求携带；缺席 = 调用方未声明归因，接线面自决丢账观测）。
   */
  onUsage?: (result: CompleteResult, modelSpec: string, metering?: { sessionId: string }) => void;
  /**
   * onUsage 回调异常的观测面：回调抛错时携带 { callId, model, error } 上抛给
   * 接线面落 warn——llm/usage 是预算投影唯一底账，丢账不静默。llm 边表仅
   * contracts（不引 context logger），故走窄面回调；host 接 ctx 日志。缺省
   * 不接 = 零观测（lib 形态）。
   */
  onUsageError?: (err: unknown, info: { callId: string; model: string }) => void;
  /**
   * onProgress 回调异常的观测交接位（04 §3.7 2026-12-09 上下文压缩进度呈现批注 ②——
   * 进度是观测面，不拖垮补全）：携带 { model, sessionId? } 上抛给接线面落 warn。
   * 不复用 onUsageError——其 info 以 callId 为键，而 CompleteResult.callId 补全成功
   * 后才铸、回调期不可用；sessionId 取请求的 metering 归因声明（缺席不带键）。缺省
   * 不接 = 静默隔离（lib 形态）。
   */
  onProgressError?: (err: unknown, info: { model: string; sessionId?: string }) => void;
  /**
   * 钩子派发段只读面（03 §3.4 执法——02 §5.3 LLM_CALL_IN_HOOK 接线：钩子
   * handler 执行段内 complete 单发即耦合死锁位，入口前置查命中抛
   * `LLM_CALL_IN_HOOK`；不传 = 该执法缺席〔lib/测试形〕。与 createStreamFn
   * 第四参同源——host 装配根同一 guard 只读面双入口注入）。
   */
  hookDispatch?: HookDispatchWindow;
  /** 当日后台预算限额 tokens（in+out 合计；缺省 4,000,000——04 §5 起草值随实测调） */
  backgroundBudgetTokens?: number;
  /**
   * 当日后台已耗查询（缺省 () => 0——无装配接线即无已耗；生产由 host 注入：
   * 对会话日志 llm/usage 事件的当日时间窗聚合，SUM(input+output) 主计费桶
   * ——cache 桶进观察面板不进闸门（05 §1.1 表注））。
   * write-behind 批落窗口内的最近一笔可能未及落盘（闸门偏松一笔）——与
   * 「最后一发可略超限额」同语义，预算是软闸门不是安全边界。
   */
  backgroundSpentToday?: () => number;
  /**
   * 当日全道已耗查询（呈现口径——allLanesSpentToday 服务读面的供数注入位；
   * 缺省 () => 0——无装配即零值，与 backgroundSpentToday 同律）。生产由
   * host 注入：对会话日志 llm/usage 事件的当日时间窗聚合、车道不过滤
   * （前台笔照进——与闸门口径的差异位即在此）。
   */
  allLanesSpentToday?: () => number;
}

/** 缺省重试策略：开 1 次重试、500ms 起步指数退避（SDK 级重试之外的有界第二层） */
const DEFAULT_RETRY: RetryPolicy = { enabled: true, maxRetries: 1, baseDelayMs: 500 };

/** 零用量（达帽错误终态合成用——同 stream-fn 的 errorStream 惯例） */
const NO_USAGE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

/** 缺省后台预算：当日后台补全 tokens（in+out 合计）限额（04 §5 起草值） */
const DEFAULT_BACKGROUND_BUDGET = 4_000_000;

/**
 * 预警三档线（04 §5 软着陆层——达 70 / 85 / 95% 各档：NOTICE / URGENT /
 * CRITICAL）：常量可配置、不入库。exhausted 不设档——池尽归 canAfford 硬拒
 * 与停靠腿（04 §5 成熟度 #5 实装），本层不重复造词。
 */
export const BUDGET_ADVISORY_THRESHOLDS = { notice: 0.7, urgent: 0.85, critical: 0.95 } as const;

/** 预警档位（三档闭集——档位判定的单源产物） */
export type BudgetAdvisoryLevel = 'notice' | 'urgent' | 'critical';

/**
 * 非交互子代理 reserve 线（04 §5——总预算 90% 线强停子代理）：留余量给
 * 主循环写终态（子代理先耗尽则父终态写不出，实证失败模式）。执法位 =
 * host/subagent-factory（起跑前 + 在飞轮询），本件只持常量单源。
 */
export const SUBAGENT_RESERVE_THRESHOLD = 0.9;

/** 当日后台预算投影（spent/limit/ratio 同源单点——预警三档与 reserve 线消费面共用） */
export interface BackgroundBudgetUsage {
  readonly spent: number;
  readonly limit: number;
  readonly ratio: number;
}

/** 档位判定（ratio → 三档；null = 未达 notice 线无预警——消费面零注入） */
export function budgetAdvisoryLevel(ratio: number): BudgetAdvisoryLevel | null {
  if (ratio >= BUDGET_ADVISORY_THRESHOLDS.critical) return 'critical';
  if (ratio >= BUDGET_ADVISORY_THRESHOLDS.urgent) return 'urgent';
  if (ratio >= BUDGET_ADVISORY_THRESHOLDS.notice) return 'notice';
  return null;
}

/**
 * 主流式事件的增量消费（04 §3.7 2026-12-09 上下文压缩进度呈现批注 ②③）：逐事件累计
 * `text_delta`（文本块拼接串——thinking / 工具块不计），每枚文本增量回调一次迄今全文。
 * 回调只在首枚文本增量后出现：空 delta 不是文本增量（全文仍空即不回调——首枚回调全文
 * 非空；不设「流已建立」空回调）。本次尝试的全文自空起算——transient 重试续发即自空
 * 重起、如实上报（显示侧单调律归消费端）。回调异常逐枚隔离（进度是观测面、不拖垮补全
 * ——`onUsage` 同律；经 onProgressError 交接，交接位缺席 = 静默）。迭代只观测不取值
 * ——终值仍由调用方的 `stream.result()` 取终态消息（与无回调形同值）。
 */
async function consumeStreamForProgress(
  stream: AsyncIterable<AssistantMessageEvent>,
  onProgress: (fullTextSoFar: string) => void,
  onError: (err: unknown) => void,
): Promise<void> {
  let text = '';
  for await (const event of stream) {
    if (event.type !== 'text_delta') continue; // start / thinking 族 / 工具族 / end 族不计
    text += event.delta;
    if (text.length === 0) continue; // 空增量——首枚回调全文非空
    try {
      onProgress(text);
    } catch (err) {
      onError(err);
    }
  }
}

/**
 * 创建单发受托管补全服务（host 装配根 provide 的那一个对象）。
 */
export function createLlmService(options: LlmServiceOptions): LlmService {
  const { runtime, defaults = {}, defaultModel, retry = DEFAULT_RETRY, tracker, hookDispatch } = options;
  const budget = options.backgroundBudgetTokens ?? DEFAULT_BACKGROUND_BUDGET;
  // 当日后台已耗 = 注入的聚合查询（底账 = llm/usage 事件投影，缺省无已耗）
  const spentToday = options.backgroundSpentToday ?? (() => 0);
  // 当日全道已耗 = 注入的呈现口径聚合查询（缺省零值——lib 形态）
  const allLanesSpent = options.allLanesSpentToday ?? (() => 0);

  /**
   * 预算闸门（04 §5 两维）：foreground 恒 true（用户可见请求永远优先——前台
   * 不硬断）；background = 当日后台累计 < 全局限额。
   */
  const canAfford = (priority: 'background' | 'foreground'): boolean => {
    if (priority === 'foreground') return true;
    return spentToday() < budget;
  };

  /** pi-ai Model → ModelInfo 投影（listModels/getModel 同一映射，同表同账） */
  const toModelInfo = (m: ReturnType<LlmRuntime['listModels']>[number]): ModelInfo => ({
    id: formatModelId(m.provider, m.id),
    name: m.name,
    provider: m.provider,
    reasoning: m.reasoning,
    input: [...m.input],
    contextWindow: m.contextWindow,
    maxTokens: m.maxTokens,
  });

  return {
    registerProvider: (provider) => runtime.registerProvider(provider),
    unregisterProvider: (id) => runtime.unregisterProvider(id),

    // 错误桶判定：recovery 桶表直通——单源表的公开消费位。第二参窗口透传
    // （批 C·③ 判桶携窗——静默溢出 / length 零输出两路以窗为门；缺席 = 两路关闭）；
    // 窗口由消费方经 getModel 点查目录携入。原同义位 isContextOverflowFor 退役。
    classifyError: (message, contextWindow) => classifyError(message, contextWindow),

    // 模型目录只读投影：pi-ai Model → ModelInfo 字段子集直通——id 组
    // "provider/model-id" 全形（resolveModel 同名可解析），传输/配置面不披露
    listModels(provider?: string): ModelInfo[] {
      return runtime.listModels(provider).map(toModelInfo);
    },
    // 点查复用同一投影（同表同账）；全形 id 不在目录 = undefined（点查语义——
    // 不抛 LLM_MODEL_NOT_FOUND，那是 resolveModel 发补全请求时的 fail-loud 面）
    getModel(id: string): ModelInfo | undefined {
      const found = runtime.listModels().find((m) => formatModelId(m.provider, m.id) === id);
      return found === undefined ? undefined : toModelInfo(found);
    },

    canAfford,

    // 当日后台预算投影（canAfford 同源数值面——同 spentToday/限额两单点）
    backgroundUsage: (): BackgroundBudgetUsage => {
      const spent = spentToday();
      return { spent, limit: budget, ratio: spent / budget };
    },

    // 当日全道已耗（呈现专用——注入位直通，缺省零值；不进任何执法面）
    allLanesSpentToday: (): number => allLanesSpent(),

    async complete(req: CompleteRequest): Promise<CompleteResult> {
      // 钩子派发段前置查（03 §3.4——02 §5.3 LLM_CALL_IN_HOOK）：钩子 handler
      // 内 await 单发补全 = 耦合违法（fire-and-forget 尾链窗外合法）；先于预算
      // 闸/模型解析（调用方违例最先判）
      if (hookDispatch?.inHookDispatch() === true) {
        throw new BaseError(
          'LLM_CALL_IN_HOOK',
          '钩子执行段禁模型调用（钩子 handler 内 await 单发补全即耦合；起异步任务不等结果合法）',
        );
      }
      // 预算闸门（04 §5 执法位点）：后台调用且当日已耗尽 → 拒在请求发出前
      // （不是事后记账发现超了——钱花出去才拒不是预算）。检查在调用前；入账在
      // 成功后（装配层经 onUsage 落 llm/usage durable 事件）——最后一发可略超
      // 限额（check-then-act 于单发粒度；另 write-behind 批落窗口内的最近一笔
      // 闸门可能未见，同为「略超」语义——预算是软闸门，不是安全边界）。
      if (req.priority === 'background' && !canAfford('background')) {
        throw new BaseError(
          'LLM_BUDGET_EXCEEDED',
          `当日后台预算已耗尽（限额 ${budget} tokens）——用户可见请求永远优先，后台任务下个周期再试`,
        );
      }

      // 模型解析 fail-loud（BaseError LLM_MODEL_*）；在重试环外：解析错误是
      // 确定性的，重试无意义
      const modelSpec = req.model ?? defaultModel();
      const model = runtime.resolveModel(modelSpec);

      // 标准三角色零转换直通（同 stream-fn 直通策略）；单发无工具面
      const piContext = {
        systemPrompt: req.systemPrompt,
        messages: req.messages as unknown as PiMessage[],
      };
      // defaults 打底 → 具名 timeoutMs/signal 覆盖；idleTimeoutMs 经
      // stripWatchdogDefaults 剥离（04 §3.8 自产键不透传 provider——stream
      // 路同律单源 helper，两出口同形）；观测回调包装同笔（04 §3 provider
      // 观测桩位——complete 是后台件唯一模型面，单挂流路即观测盲区）
      const piOptions: SimpleStreamOptions = {
        ...stripWatchdogDefaults(defaults),
        ...observationCallbacks(defaults),
        ...(req.maxTokens !== undefined ? { maxTokens: req.maxTokens } : {}),
        ...(req.timeoutMs !== undefined ? { timeoutMs: req.timeoutMs } : {}),
        ...(req.signal !== undefined ? { signal: req.signal } : {}),
      };

      // 单发不 loop——一次 streamSimple + 有界 transient 重试（retryAssistantCall）。
      // 计时起点：全调用口径——含重试在内的墙钟耗时，终点在成功终态后
      const startedAt = performance.now();
      const message = await retryAssistantCall(
        async () => {
          // 在飞帽（04 §3.6）：与主对话路同源计数；达帽同拒——错误终态带
          // errorCode，经 pi-ai 正则归 non-retryable 即刻上抛（不造排队口子）
          const slot = tracker?.tryAcquire(model.provider) ?? null;
          if (slot === null && tracker !== undefined) {
            return {
              role: 'assistant',
              content: [],
              usage: NO_USAGE,
              stopReason: 'error',
              errorMessage: `[LLM_INFLIGHT_LIMIT] 并发请求已达上限（provider=${model.provider}）：过载期单发失败，稍后由调用方重试`,
              errorCode: 'LLM_INFLIGHT_LIMIT',
              timestamp: Date.now(),
            } as AssistantMessage;
          }
          try {
            const stream = runtime.models.streamSimple(model, piContext, piOptions);
            // 增量回调在场（04 §3.7 2026-12-09 同日批注 ②）：改走主流式事件逐事件消费
            // （累计文本块、逐增量回调）；缺席时现行消费形态零变（不迭代、result() 直取）。
            // 观测交接位 info：model = 请求标识、sessionId = metering 归因声明（缺席不带键）
            if (req.onProgress !== undefined) {
              const onProgress = req.onProgress;
              const info = {
                model: modelSpec,
                ...(req.metering !== undefined ? { sessionId: req.metering.sessionId } : {}),
              };
              await consumeStreamForProgress(stream, onProgress, (err) => options.onProgressError?.(err, info));
            }
            return (await stream.result()) as unknown as AssistantMessage;
          } finally {
            slot?.release(); // result() 即流终结：单发消费面只走这一条路，finally 必达
          }
        },
        retry,
        req.signal,
      );

      // 错误终态 → BaseError 上抛（04 §3.7：complete 是 Promise 面不是流面——
      // 「永不抛」是 StreamFn 的流事件契约，单发面向 await 的调用方，错误
      // 回到异常形态）
      if (message.stopReason === 'error') {
        throw new BaseError('LLM_COMPLETE_FAILED', message.errorMessage ?? '单发补全失败（错误终态）');
      }
      if (message.stopReason === 'aborted') {
        throw new BaseError('LLM_COMPLETE_FAILED', message.errorMessage ?? '单发补全被取消（aborted）');
      }

      // 计量身份随结果携带：callId 供装配层落 llm/usage（settlement 幂等），
      // priority 供事件分道（聚合只计 background），elapsedMs 供事件耗时聚合
      const result: CompleteResult = {
        message,
        usage: message.usage,
        callId: randomUUID(),
        priority: req.priority ?? 'foreground',
        // 全调用耗时（performance.now 差——亚毫秒精度足够观测聚合，不取整保精度）
        elapsedMs: performance.now() - startedAt,
      };
      // 计量 seam：回调异常隔离（观测面不拖垮补全结果；底账由装配层在此落 durable）
      // 第三参透传 metering 归因声明（04 §5 单发计量批——落哪个会话流随请求携带）
      try {
        options.onUsage?.(result, modelSpec, req.metering);
      } catch (usageErr) {
        // onUsage 异常隔离不变，但不再零可观测：llm/usage 是预算闸门唯一底账，
        // 丢账必须可观测——经 onUsageError 交接线面落 warn（04 §3.7）
        options.onUsageError?.(usageErr, { callId: result.callId, model: modelSpec });
      }
      return result;
    },
  };
}
