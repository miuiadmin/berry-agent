/**
 * llm — StreamFn 适配层（04 §3：pi-ai 流 → agent StreamFn 契约）。
 *
 * 「永不抛错」契约的实现侧：一切解析/装配失败在本层编码为流内 error 终止
 * 事件 + stopReason='error' 的最终消息（错误是数据不是异常，loop 零 try/catch
 * 的根基）。pi-ai 自身的 lazyStream 已把 auth/网络装配失败编码为流 error
 * 事件，本层只补齐「模型解析失败」与「在飞帽拒绝」两个前置环节。
 *
 * 直通策略：messages 标准三角色零转换直通 pi-ai（同构形状，结构化赋值即可）；
 * 工具描述仅做类型收口（parameters 已是 JSON Schema 对象）。
 */

import type {
  AssistantMessage as PiAssistantMessage,
  CacheRetention,
  Context as PiContext,
  Message as PiMessage,
  Model,
  SimpleStreamOptions,
  Tool as PiTool,
} from '@earendil-works/pi-ai';
// 注意：AssistantMessageEventStream 类名被 pi-ai types 的 type-only 再输出遮蔽，
// 值只能经官方工厂函数取得（该工厂即为此用途提供——"for use in extensions"）
// clampThinkingLevel 系生效档单源（04 §5 定谳②——先升后降+map 缺省规则
// caller 侧复刻必漂移，pi-ai 知识不出 llm 域）
import { clampThinkingLevel, createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import type {
  AssistantMessage,
  AssistantStream,
  AssistantStreamEvent,
  LlmContext,
  StreamFn,
  StreamFnOptions,
  ThinkingLevel,
} from '../contracts/index.js';
import { BaseError } from '../contracts/index.js';
import type { InFlightSlot, InFlightTracker } from './inflight.js';
import type { LlmRuntime } from './runtime.js';
import { customThinkingBudgetsFor } from './custom-provider-factory.js';

/**
 * 钩子派发段只读窄面（03 §3.4 执法——02 §5.3 LLM_CALL_IN_HOOK 接线消费）。
 * host 装配根持有 guard 真身（host/hook-dispatch-guard），llm 无 host 逆边
 * （02 §4.1）——本域自持同形结构副本，装配注入。
 */
export interface HookDispatchWindow {
  /** true = 当前续体在钩子派发段内（某个未收口派发的调用链上——嵌套时取最近一层未收口派发计） */
  readonly inHookDispatch: () => boolean;
}

/**
 * StreamFn 默认请求参数（llm 闭包内持有——重试/采样档位是 provider 层配置，
 * 不进 agent 契约面；04 §3 重试四层第二行「provider SDK 透传」）。
 * abort 是终态绝不重试——pi-ai SDK 行为，本层不另加重试。
 */
export interface StreamFnDefaults {
  /**
   * SDK 级客户端重试上限（网络/限流类 transient 错误）。实证（承 berry
   * 2026-08-26）：pi-ai anthropic 路径 retryProviderRequest 缺省 **0**
   * （options.maxRetries ?? 0），主链路实际零 provider 层重试——瞬态恢复由
   * 会话层 turn 级 auto-retry 承担（04 §3.3）；OpenAI SDK 缺省 2 仅其一家。
   * 显式传值才生效，本层不加缺省。
   */
  maxRetries?: number;
  /** 重试延迟帽（毫秒）——服务器要求的长等待超帽即失败上抛，交上层可见处理 */
  maxRetryDelayMs?: number;
  temperature?: number;
  maxTokens?: number;
  /** prompt 缓存保留偏好（pi-ai 统一表达，缺省 short） */
  cacheRetention?: CacheRetention;
  /** HTTP 请求超时（毫秒）——provider SDK 透传（连接级：响应头到达即撤钟） */
  timeoutMs?: number;
  /**
   * 流活性 idle 帽（毫秒，04 §3.8）：两次流事件间最大停滞——超帽合成
   * error 终值（LLM_STREAM_IDLE_TIMEOUT，transient 桶）收口。帽停滞不帽
   * 时长（事件到点刷新钟）；**本层自产键不透传 provider**（缺省 undefined
   * = 不设帽；0 语义在装配层 resolver 收口为缺席）。SDK timeoutMs 是连接
   * 级、本帽是流中段活性——两帽正交互补。
   */
  idleTimeoutMs?: number;
  /**
   * provider 观测桩位三挂点（04 §3 provider 观测桩位——provider-event-6+pi-7
   * 批）：宿主装配位注入的**只观察**回调（窄面——model 参只见 {provider,id}
   * 元数据）。组装位统一包装（observationCallbacks）：onPayload 恒返
   * undefined（pi-ai 替换语义禁用）+三回调故障隔离（第二道防线；回调体
   * 自持 try/catch+丢账可观测是第一道，04 §3 三律）。原始面零 durable——
   * 回调体只产元数据级 debug 日志（尺寸/键名/时延，值位恒不入）。三键
   * 缺省缺席 = 观测面不接（常开指回调注入后 debug 门控归
   * BERRY_AGENT_LOG_LEVEL 既有面辖）。
   */
  onPayload?: (payload: unknown, model: { provider: string; id: string }) => void;
  onResponse?: (
    response: { status: number; headers: Record<string, string> },
    model: { provider: string; id: string },
  ) => void;
  onProviderStreamEvent?: (event: unknown, model: { provider: string; id: string }) => void;
}

/** 零用量（错误合成消息用） */
const NO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

/**
 * 创建 agent StreamFn（模型层整体注入 loop 的那一个函数）。
 * @param runtime llm 运行时（Models 宿主）
 * @param defaults 请求参数默认值（重试/采样档位，闭包持有）
 * @param tracker per-provider 在飞计数器（04 §3.6——host 装配根与 complete
 *        单发路共享同一份传入，「两出口同源计数」名实相符；不传 = 不限）
 * @param hookDispatch 钩子派发段只读面（03 §3.4 执法——02 §5.3 LLM_CALL_IN_HOOK
 *        接线：钩子 handler 执行段内流式调用即耦合死锁位，前置查命中转错误流
 *        携码；不传 = 该执法缺席〔lib/测试形〕。02 §4.1 llm 无 host 逆边——
 *        窗态经装配注入，本域自持同形结构副本）
 */
export function createStreamFn(
  runtime: LlmRuntime,
  defaults: StreamFnDefaults = {},
  tracker?: InFlightTracker,
  hookDispatch?: HookDispatchWindow,
): StreamFn {
  return (context: LlmContext, options: StreamFnOptions, signal?: AbortSignal): AssistantStream => {
    // 钩子派发段前置查（03 §3.4）：钩子 handler 内 await 流式模型面 = 耦合
    // 违法（fire-and-forget 尾链窗外合法——guard 窗随派发收口即闭；窗的作用域
    // = 该次派发的异步语境，他会话的请求不被误拒）；先于模型解析（调用方违例
    // 与模型配置无关，最先判）
    if (hookDispatch?.inHookDispatch() === true) {
      return errorStream(
        '钩子执行段禁模型调用（钩子 handler 内 await 流式即耦合；起异步任务不等结果合法）',
        'LLM_CALL_IN_HOOK',
      );
    }
    // 模型解析失败 → 编码为错误流（永不抛错；错误在此转数据）。
    // 文案携带 [CODE] 前缀维持人读可辨（机器判定位是 errorCode 字段）
    let model: Model<string>;
    try {
      model = runtime.resolveModel(options.model);
    } catch (error) {
      const baseError = error instanceof BaseError ? error : null;
      const code = baseError?.code ? `[${baseError.code}] ` : '';
      return errorStream(`模型解析失败：${code}${baseError?.message ?? String(error)}`, baseError?.code);
    }

    // 在飞帽（04 §3.6）：达帽显式拒绝——错误流带 errorCode（transient 桶，
    // 会话层 auto-retry 退避后槽已释放重试成功）。模型解析先行是顺序必然：
    // provider 名来自解析产物。
    if (tracker !== undefined) {
      const slot = tracker.tryAcquire(model.provider);
      if (slot === null) {
        return errorStream(`并发请求已达上限（provider=${model.provider}）：压力回落后自动重试`, 'LLM_INFLIGHT_LIMIT');
      }
      // idle 帽在 withRelease 外层（04 §3.8）：超帽收口经底层 return 走内层
      // withRelease 释放（§3.6 释放幂等律第四路径）
      const released = withRelease(
        runtime.models.streamSimple(
          model,
          buildPiContext(context),
          buildPiOptions(model, defaults, options, signal),
        ) as unknown as AssistantStream,
        slot,
      );
      // pi-5 兑现——真请求流恒带生效档（包装在最外层：idle 帽合成终值同样
      // 附键——请求已真实发出）；三处前置拒绝 errorStream 不经本包装（键缺席）
      return withEffectiveThinkingLevel(
        defaults.idleTimeoutMs !== undefined && defaults.idleTimeoutMs > 0
          ? withIdleTimeout(released, defaults.idleTimeoutMs)
          : released,
        model,
        options.thinkingLevel,
      );
    }

    // 事件流结构同构（12 型协议 + result()），超集兼容子集直通
    const passthrough = runtime.models.streamSimple(
      model,
      buildPiContext(context),
      buildPiOptions(model, defaults, options, signal),
    ) as unknown as AssistantStream;
    // pi-5 同上——直通分支同为真请求流（归一口径两分支同面，勿单分支漏包）
    return withEffectiveThinkingLevel(
      defaults.idleTimeoutMs !== undefined && defaults.idleTimeoutMs > 0
        ? withIdleTimeout(passthrough, defaults.idleTimeoutMs)
        : passthrough,
      model,
      options.thinkingLevel,
    );
  };
}

/**
 * 生效档实录包装（pi-5——05 §1.1 生效档实录位，04 §5 入账归一口径）：
 * 请求侧纯函数计算 clampThinkingLevel 夹取后生效档（不依赖响应——错误/
 * abort 终值同样可算），代理 result() 在终值消息附 thinkingLevel 键。
 * 事件迭代面原样转发（增量 partial 不附键——终值面单在 result()，与
 * agent 消费位 agent/stream.ts 终值落位同源）；请求档缺席归一 'off'
 * （「这轮没用思考」系有效审计信息）；夹降形照实入账（声明 xhigh 在
 * 无 map 渠道入账 high——「是否生效随模型能力」诚实句的账面兜底）。
 */
function withEffectiveThinkingLevel(
  stream: AssistantStream,
  model: Model<string>,
  requested: ThinkingLevel | undefined,
): AssistantStream {
  const effective = clampThinkingLevel(model, requested ?? 'off');
  return {
    // 迭代面零改动转发（partial 流不动——生效档只属终值面）
    [Symbol.asyncIterator]: () => stream[Symbol.asyncIterator](),
    result: async () => ({ ...(await stream.result()), thinkingLevel: effective }),
  };
}

/**
 * 标准三角色零转换直通（超集兼容子集；引用同一数组，无拷贝）。
 * mid-convo 工具面通告折叠（pi-3 件 B——03 §2.8）：toolFaceChange 在场时
 * 附加一条 pi-ai SystemMessage 增量更新（toolsAdded 完整定义 / toolsRemoved
 * 名单 / content 通告文本）——支持渠道原位发增量块、不支持渠道由 pi-ai
 * 自动 collapse 合流进 leading（宿主零渠道分叉）。类型映射停本单点
 * （07 栈纪律 pi-ai import 白名单）。
 */
function buildPiContext(context: LlmContext): PiContext {
  const base: PiContext = {
    systemPrompt: context.systemPrompt,
    messages: context.messages as PiMessage[],
    tools: context.tools?.map(toPiTool),
  };
  const notice = context.toolFaceChange;
  if (notice === undefined) return base;
  const midConvo: PiMessage = {
    role: 'system',
    content: notice.content ?? defaultToolFaceNoticeText(notice),
    ...(notice.addedTools.length > 0 ? { toolsAdded: notice.addedTools.map(toPiTool) } : {}),
    ...(notice.removedToolNames.length > 0 ? { toolsRemoved: notice.removedToolNames.map((name) => ({ name })) } : {}),
    timestamp: Date.now(),
  };
  return { ...base, messages: [...base.messages, midConvo] };
}

/** 工具面通告缺省文案（缺席 content 时单点组装——中文 UI 文案律） */
function defaultToolFaceNoticeText(notice: { addedTools: { name: string }[]; removedToolNames: string[] }): string {
  const parts: string[] = [];
  if (notice.addedTools.length > 0) {
    parts.push(`本次起可用新工具：${notice.addedTools.map((t) => t.name).join('、')}`);
  }
  if (notice.removedToolNames.length > 0) {
    parts.push(`以下工具已移除、不再可用：${notice.removedToolNames.join('、')}`);
  }
  return `[工具面更新] ${parts.join('；')}`;
}

/**
 * defaults 透传剥离（04 §3.8）：idleTimeoutMs 是本层自产键（watchdog 实现
 * 位），不透传 provider 层。两出口单源——stream 路本函数与 complete 单发
 * 路（complete.ts piOptions 组装）同用，防「defaults 与 createStreamFn 共用
 * 同一份」的接线形（JSDoc 明写）把 watchdog 键漏进 streamSimple options 面。
 */
export function stripWatchdogDefaults(defaults: StreamFnDefaults): Omit<StreamFnDefaults, 'idleTimeoutMs'> {
  const { idleTimeoutMs: _watchdogKey, ...passthrough } = defaults;
  return passthrough;
}

/**
 * 观测回调包装（04 §3 provider 观测桩位三律的组装位实现，两出口单源——
 * stream 路本函数与 complete 单发路 piOptions 组装同用，stripWatchdogDefaults
 * 同形先例）：pi-ai 钩子原签名带完整 model 参与可替换返回，包装层收紧为
 * 宿主窄面（{provider,id} 元数据）+恒只读——①onPayload 恒返 undefined
 * （返回非 undefined 即整替换外发载荷且 anthropic 腿强制 stream:true，
 * 观测用途禁用；types.d.ts 注释 Return undefined to keep the payload
 * unchanged 的语义纪律）；②三回调统一 try/catch 兜底（pi-ai 适配器裸
 * await 派发无局部 try，回调抛错经适配器外层 catch 编码 error 终值
 * =杀本次请求——本兜底保观测故障零影响；注入方回调体第一道防线仍
 * 自持）。三回调均缺席时返回空对象——options 零键扩（观测面不接）。
 */
export function observationCallbacks(defaults: StreamFnDefaults): {
  onPayload?: (payload: unknown, model: { provider: string; id: string }) => undefined;
  onResponse?: (
    response: { status: number; headers: Record<string, string> },
    model: { provider: string; id: string },
  ) => void;
  onProviderStreamEvent?: (event: unknown, model: { provider: string; id: string }) => void;
} {
  const wrapped: {
    onPayload?: (payload: unknown, model: { provider: string; id: string }) => undefined;
    onResponse?: (
      response: { status: number; headers: Record<string, string> },
      model: { provider: string; id: string },
    ) => void;
    onProviderStreamEvent?: (event: unknown, model: { provider: string; id: string }) => void;
  } = {};
  if (defaults.onPayload !== undefined) {
    wrapped.onPayload = (payload, model) => {
      try {
        defaults.onPayload?.(payload, model);
      } catch {
        // 结构性防线（第二道）：观测故障不杀请求——丢账可观测归注入方第一道
      }
      return undefined;
    };
  }
  if (defaults.onResponse !== undefined) {
    wrapped.onResponse = (response, model) => {
      try {
        defaults.onResponse?.(response, model);
      } catch {
        // 同上
      }
    };
  }
  if (defaults.onProviderStreamEvent !== undefined) {
    wrapped.onProviderStreamEvent = (event, model) => {
      try {
        defaults.onProviderStreamEvent?.(event, model);
      } catch {
        // 同上
      }
    };
  }
  return wrapped;
}

/**
 * defaults 打底 + 具名覆盖 + signal 透传（reasoning 无 'off' 档——undefined 即
 * 关闭）。pi-4 组装单点：渠道声明思考预算经工厂侧 def 注册表查询单点
 * （customThinkingBudgetsFor）进请求级 SimpleStreamOptions.thinkingBudgets
 * ——Model 接口无位，非 custom 渠道/未声明即缺席（不虚构预算）；complete
 * 单发路不经本函数（04 §5 明约——v1 射程 = 流路单点）。
 */
function buildPiOptions(
  model: Model<string>,
  defaults: StreamFnDefaults,
  options: StreamFnOptions,
  signal: AbortSignal | undefined,
): SimpleStreamOptions {
  // 组装位取注册表现值（渠道卸载/编辑重注册后新请求即见新面——与 def 可变
  // 性边界条款同向：声明活在可变 settings，请求组装时点取现值）
  const thinkingBudgets = customThinkingBudgetsFor(model.provider);
  return {
    ...stripWatchdogDefaults(defaults),
    // 观测包装后置覆盖 spread 的裸回调键（缺省两 spread 均无该键——零扩）
    ...observationCallbacks(defaults),
    reasoning:
      options.thinkingLevel !== undefined && options.thinkingLevel !== 'off' ? options.thinkingLevel : undefined,
    ...(thinkingBudgets !== undefined ? { thinkingBudgets } : {}),
    ...(options.apiKey !== undefined ? { apiKey: options.apiKey } : {}),
    ...(signal !== undefined ? { signal } : {}),
  };
}

/**
 * 流终结释放包装（释放三保险的流侧两路）：消费面 for-await **自然耗尽**
 * （next() 返回 done——正常结束不触发 return()）或**中途退出**（break/throw
 * 触发迭代 return()）即释放；不迭代的消费形态走 result() 的 finally 兜底
 * （见下）。任一路先到即减计数（slot.release 幂等，多路径只生效一次）。
 * 转发不拦截：事件与终值原样透传。
 */
function withRelease(stream: AssistantStream, slot: InFlightSlot): AssistantStream {
  return {
    [Symbol.asyncIterator]() {
      const iterator = stream[Symbol.asyncIterator]();
      return {
        next: async (value?: unknown) => {
          const r = await iterator.next(value);
          if (r.done) slot.release(); // 自然耗尽路：流终结即释放（不依赖消费面调 result()）
          return r;
        },
        return: (value?: unknown) => {
          slot.release();
          return iterator.return?.(value) ?? Promise.resolve({ value: undefined, done: true as const });
        },
        throw: (error?: unknown) => {
          slot.release();
          return iterator.throw ? iterator.throw(error) : Promise.reject(error);
        },
      };
    },
    result: async () => {
      try {
        return await stream.result();
      } finally {
        slot.release(); // result() 兜底：流未被迭代（或已早 break）的终态取值形态
      }
    },
  };
}

/** idle 竞速哨兵：symbol 唯一性保证不与任何真实事件对象混淆 */
const HUNG_SENTINEL = Symbol('llm-stream-idle-hung');

/**
 * 流活性 watchdog 包装（04 §3.8 idle 帽）——**帽停滞不帽时长**：钟只在
 * 「等待下一事件」期间走，事件到点即刷新；正常慢流不误杀，停滞流超帽收口。
 *
 * 收口形（hung 一次性位）：合成 error 终止事件 + 终值消息（errorCode=
 * LLM_STREAM_IDLE_TIMEOUT，transient 桶——重试换新连接即恢复路径）；底层
 * 迭代经 return() 收口（§3.6 释放幂等律第四路径：本包装在 withRelease
 * 外层，底层 return 即内层 release）。底层 return **不 await**——挂死流
 * （体内 await 悬置）的 return() 永不 settle，await 会假死；吞错尽力而为。
 *
 * 清钟点三路（04 §3.8.1）：真实事件到点（next 返回即撤）、消费面中途退出
 * （return()/throw()）、result() 直取形 settle。result() 未迭代直取时自
 * 调用起算兜底（不经迭代钟——那类消费形态没有事件刷新面）。消费面 return/
 * throw 同样**不 await 底层**——挂死流的 return() 永不 settle，消费面的
 * break（agent loop 收终值事件即 break）不能被底层拖死，转发尽力而为吞错。
 * @param stream 底层流（通常已含 withRelease 释放包装）
 * @param idleTimeoutMs idle 帽（毫秒）——调用方已判 >0
 */
export function withIdleTimeout(stream: AssistantStream, idleTimeoutMs: number): AssistantStream {
  // hung 位一次性：铸一次合成终值后短路一切面（重复 next/result 不重复计时）
  let hungMessage: AssistantMessage | undefined;

  /** 触发收口（幂等）：铸合成错误消息 + 收口底层迭代（释放走内层 return） */
  const fireHung = (close: () => void): AssistantMessage => {
    if (hungMessage === undefined) {
      hungMessage = {
        role: 'assistant',
        content: [],
        usage: NO_USAGE,
        stopReason: 'error',
        errorMessage: `[LLM_STREAM_IDLE_TIMEOUT] 流停滞超上限（${idleTimeoutMs}ms 无事件）——idle watchdog 收口，重试换新连接即恢复`,
        errorCode: 'LLM_STREAM_IDLE_TIMEOUT',
        timestamp: Date.now(),
      };
      close();
    }
    return hungMessage;
  };

  /** 底层迭代收口：fire-and-forget 吞错（挂死流 return() 悬置——await 即假死） */
  const closeIterator = (iterator: AsyncIterator<AssistantStreamEvent>): void => {
    try {
      const settled = iterator.return?.({ value: undefined, done: true as const });
      if (settled !== undefined) void Promise.resolve(settled).catch(() => {});
    } catch {
      // 同步抛同样吞——收口是尽力而为，合成终值才是确定产物
    }
  };

  return {
    [Symbol.asyncIterator]() {
      const iterator = stream[Symbol.asyncIterator]();
      // hung 后待发合成事件队列（error 终止事件一枚，发毕即 done）
      let syntheticQueue: AssistantStreamEvent[] = [];
      // 本轮 next 的 idle 钟（事件到点刷新——帽停滞不帽时长）
      let clock: ReturnType<typeof setTimeout> | null = null;
      const clearClock = (): void => {
        if (clock !== null) {
          clearTimeout(clock);
          clock = null;
        }
      };

      return {
        next: async (value?: unknown): Promise<IteratorResult<AssistantStreamEvent, undefined>> => {
          // hung 短路面：合成事件发毕即终（不重复计时、不触底层）
          if (hungMessage !== undefined) {
            if (syntheticQueue.length > 0) {
              return { value: syntheticQueue.shift()!, done: false };
            }
            return { value: undefined, done: true };
          }
          try {
            const raced = await Promise.race([
              iterator.next(value),
              new Promise<typeof HUNG_SENTINEL>((resolve) => {
                clock = setTimeout(() => resolve(HUNG_SENTINEL), idleTimeoutMs);
              }),
            ]);
            if (raced === HUNG_SENTINEL) {
              // 超帽收口：合成 error 终止事件入队即发 + 底层 return（释放第四路径）
              const message = fireHung(() => closeIterator(iterator));
              syntheticQueue = [{ type: 'error', reason: 'error', error: message }];
              return { value: syntheticQueue.shift()!, done: false };
            }
            return raced;
          } finally {
            clearClock(); // 真实事件到点/异常路都撤钟——不留悬置定时器
          }
        },
        return: (_value?: unknown): Promise<IteratorResult<AssistantStreamEvent, undefined>> => {
          // 清钟点：消费面中途退出（break）即撤钟。底层 return **不 await**——
          // 挂死流（体内 await 悬置）的 return() 永不 settle，await 会把消费面
          // 的 break 卡成假死（agent loop 收终值事件即 break——04 §3 收口律在
          // 消费面同向适用）；尽力而为转发吞错，本包装即刻 done。槽释放在内层
          // withRelease.return 的同步段，转发即达成（§3.6 释放不依赖底层 settle）
          clearClock();
          closeIterator(iterator);
          return Promise.resolve({ value: undefined, done: true as const });
        },
        throw: (error?: unknown): Promise<IteratorResult<AssistantStreamEvent, undefined>> => {
          // 清钟点：throw 同 return（消费面异常退出）——底层转发同律不 await
          clearClock();
          closeIterator(iterator);
          return Promise.reject(error);
        },
      };
    },
    result: async (): Promise<AssistantMessage> => {
      if (hungMessage !== undefined) return hungMessage; // hung 短路面
      // result() 直取形兜底：自调用起算的独立钟（此消费形态无事件刷新面）
      let clock: ReturnType<typeof setTimeout> | null = null;
      try {
        const raced = await Promise.race([
          stream.result(),
          new Promise<typeof HUNG_SENTINEL>((resolve) => {
            clock = setTimeout(() => resolve(HUNG_SENTINEL), idleTimeoutMs);
          }),
        ]);
        if (raced === HUNG_SENTINEL) {
          // 底层未迭代——经新开迭代的 return 走内层释放（§3.6 第四路径同律）
          return fireHung(() => closeIterator(stream[Symbol.asyncIterator]()));
        }
        return raced;
      } finally {
        if (clock !== null) clearTimeout(clock); // 直取钟一次性——settle 即撤
      }
    },
  };
}

/** 工具描述收口：LlmTool → pi-ai Tool（parameters 已是 JSON Schema 对象） */
function toPiTool(tool: { name: string; description: string; parameters: object }): PiTool {
  return {
    name: tool.name,
    description: tool.description,
    // 类型层面 JSON Schema 对象 → TSchema（运行时同一对象，typebox schema 即
    // JSON Schema；LlmTool.parameters 为宽收 object——兼容构建器产物与手写
    // schema 两种来源）
    parameters: tool.parameters as PiTool['parameters'],
  };
}

/**
 * 合成错误流：start 占位 + error 终止事件 + 终值消息（pi-ai 事件流原语自建，
 * 协议同构）。产出面按理想序供给（start 先行）使仓内合成流自洽；消费面仍须
 * 容无 start 前导形（04 §3 定形——pi-ai provider 前置失败只发 error，不可改）。
 * @param errorMessage 人读错误说明（携 [CODE] 前缀）
 * @param errorCode 宿主合成码（classifyError 判定序的机器判定位）
 */
function errorStream(errorMessage: string, errorCode?: string): AssistantStream {
  const message: AssistantMessage = {
    role: 'assistant',
    content: [],
    usage: NO_USAGE,
    stopReason: 'error',
    errorMessage: errorCode !== undefined ? `[${errorCode}] ${errorMessage}` : errorMessage,
    ...(errorCode !== undefined ? { errorCode } : {}),
    timestamp: Date.now(),
  };
  const stream = createAssistantMessageEventStream();
  // start 占位先行（partial 即错误终值快照——无增量内容的退化流形）
  stream.push({ type: 'start', partial: message as PiAssistantMessage });
  stream.push({ type: 'error', reason: 'error', error: message as PiAssistantMessage });
  stream.end(message as PiAssistantMessage);
  return stream as unknown as AssistantStream;
}
