/**
 * ConversationDriver 本体（02 §2.3 对话本体 / 04 §2-§4 运行时骨架）——
 * loop 的驱动侧：组装回调注入 agent loop、durable 接线、turn 级 auto-retry
 * （04 §3.3）与溢出兜底（04 §3.4）。
 *
 * 批 11c 纵切面：durable 接线 + runTurns 重试循环 + 溢出兜底 + 待发队列的
 * 通道机制面（busy→steer 顶注 / idle→followUp 起跑 / 搁浅件种子续跑）。
 * 批 11d 纵切面：三通道路由正式收口（inject 停摆落账不唤醒 / busy steer
 * 合批 / 唤醒预算批消费位记账）+ 取消模型（dismantled 停摆旗标 + per-run
 * 控制器——abort()）+ resume 冷启动续接（构造折叠 + 重播种 + header resume）。
 * 批 11e 纵切面：open 域工具与审批三件装配（assembleOpenTools 消费）。
 * 批 11f 纵切面：环境披露段注入（04 §11）+ onRunSettled 终态回调（宿主
 * 装配缝——AgentLoopConfig 注入位、非插件面词汇，03 §2.2:188 定谳〔ctx.agent
 * 命名空间无此成员〕——词形勘正随 2026-10-17 硬伤处置第三批·①段二）+
 * 子代理审批挂起通知注入面（04 §10）；host 装配根接线归批 12。
 * 批 v 纵切面（2026-09-11 运行时断言批）：「模型可见即已记录」请求关口总拍
 * （05 §1.2 对拍断言）——onTransformContext 入口 timeline 活数组 vs 日志独立
 * 重建恒开对拍，红 = 驱动 bug fail-loud（暗通道/翻译失真两类病灶）。
 *
 * 重试编舞（04 §3.3 六条）：
 *  ① 遮蔽 + 落账一次 append——surfaceOp 随 llm/retry(phase=scheduled) 信封；
 *     区间 = [错误 assistant seq, durable 高水位]（伴生组与垫底 turn/end 一并
 *     盖住，防悬空 toolUse 进续入上下文）；
 *  ② 重播种走私有路径（reseedTimeline）——不清 deliverMeta、不复位 header 落账
 *     差分幂等位（header resume 形由 wiring 重建标记承载）；
 *  ③ 重试循环在 runTurns 内部——run 未终结语义上 isRunning 恒真，零新事件型；
 *  ④ 退避 = 指数 + 等比半幅抖动，sleep 挂 abort signal（打断即 aborted 落账）；
 *  ⑤ attempt 计数生命周期 = 单次 runTurns 调用（进入即零、成功返回即弃）；
 *  ⑥ 只 retry transient 桶（classifyError 注入缺席 = 一切 non-retryable 保守）。
 *
 * agent_request_error 钩子（04 §3.3 条 7——批 E）：error settle 位（判桶后、
 * 腿分派前）瀑布分派一次——钩子 retry 决策可越 ⑥ 的桶闸（不限 transient），
 * 但 attempt 并 ⑤ 的 transient 分账（帽共享防插件无限重试）且判据同含
 * retry.enabled（重试总闸单源）；overflow 桶 decision 一律不消费（钩子照发
 * 可读载荷记观测）；钩子管线失败/超时异常隔离 warn 放行缺省（咨询非关卡）。
 * 落账：host 腿 decidedBy 'host'、钩子腿 'hook'（reason 'hook'）——审计面
 * 「这次重试是谁决定的」；钩子 stop 落 exhausted reason 'hook-stop'（attempt
 * 照实可 0）。
 * 宿主凭证刷新联动腿（04 §3.3 条 8——B3 批）：overflow 腿之后、终态块之前
 * 的第四腿——钩子未表态 × retry.enabled × authFamily 判中（seam 注入）
 * × provider 归因在场四判齐 → refreshNow 强刷；成功续入与 transient 腿同
 * 编舞（reason 'auth-refresh' + decidedBy 'host' + 退避单源复用）；1/1
 * 独立分账（跨 runTurns 重获）；非成功结局不重试不落 llm/retry + notify
 * 指路（转换位去重归装配位）。seam 缺席 = 整腿短路零行为变。
 * 溢出兜底（04 §3.4）：遮蔽（llm/retry reason=overflow 复用遮蔽信封）→
 * compactForOverflow → compacted 则重播种续入；名额 1/1 独立分账；注入缺席 =
 * 溢出直接终态（05 §2.3 门三道第三道的装配面兑现）。
 * length 终值进判桶（04 §3.5 批注【批 C·③】⑵ + 主控裁定注读法甲——2026-12-05）：
 * error settle 位的起点消息判据自「末条 stopReason=error 的 assistant」扩认 length
 * （截断填满形——服务端把超限输入截到满窗、零输出空间；判 overflow 即走溢出腿
 * 自救）；**只开溢出腿**——非 overflow 的 length 维持现行收场（终态 failed、不入
 * transient 腿、不派发 agent_request_error 钩子、不走凭证刷新腿、**不进 error settle
 * 段的任何落账**——含同 runTurns 内已有续入账面的复合形，见 failedSettleTarget）；
 * 失败尾遮蔽的正门 retry 形起点判据同步扩认（05 §2.4——必要配套、不可拆）。
 */
import { startRun } from '../agent/index.js';
import { PendingMessageQueue } from '../agent/index.js';
import type { AgentContext, AgentLoopConfig, RunResult } from '../agent/index.js';
import type { AgentEvent } from '../agent/index.js';
import type { PendingItem } from '../agent/index.js';
import type {
  AgentMessage,
  AgentTool,
  AssistantMessage,
  ErrorBucket,
  ImageRefContent,
  LlmContext,
  Message,
  RetryProbe,
  ThinkingLevel,
  UserMessage,
} from '../contracts/index.js';
import { isStandardMessage, parseEventSource } from '../contracts/index.js';
import type { SessionLog } from '../session/index.js';
import { abortableSleep, retryDelay } from './backoff.js';
import { DurableWiring } from './wiring.js';
import type { ControlSendReceipt } from './control.js';
import type {
  AgentRequestErrorInput,
  ContextTransformInput,
  ConversationDriverOptions,
  GroupedQueuePreview,
  InjectedReceipt,
  PreStepInput,
  RestoredQueueItem,
  RunSettledReceipt,
  SessionLifecycleEvent,
  SubmitOptions,
  WakeRefusedReceipt,
} from './types.js';
import {
  AGENT_PRE_STEP_EVENT,
  AGENT_REQUEST_ERROR_EVENT,
  CONTEXT_TRANSFORM_EVENT,
  DEFAULT_RETRY_POLICY,
  MAX_CONSECUTIVE_WAKES,
  SESSION_LIFECYCLE_EVENT,
} from './types.js';
import { reseedTimeline } from './reseed.js';
import { assertModelVisibleTimeline, degradationMask } from './model-visible.js';
import { foldTodoTable, todoSnapshotMessage } from './todo.js';
import { evaluateFinishGate, FINISH_GATE_CLOSURE_INSTRUCTION } from './finish-gate.js';
import { notifyRunSettled } from './agent-service.js';
import { APPROVED_PLAN_INJECTION_SOURCE } from './plan-mode.js';

/**
 * submit 的返回面：run 结算（RunResult 终态三值）或通道收执两形——
 * injected（停摆期落账不唤醒）/ wake-refused（唤醒预算拒收）。
 */
export type SubmitResult = RunResult | InjectedReceipt | WakeRefusedReceipt;

/**
 * 对话驱动（per-session 实例）。timeline 活数组是投影的镜像缓存（05 §1.3
 * 单一事实源——每次入口先重播种对齐，不另立第二真相）；durable 落账经
 * DurableWiring 翻译，活体事件双腿转发（接线腿 + 外部汇腿）。
 */
export class ConversationDriver {
  readonly session: SessionLog;
  private readonly options: ConversationDriverOptions;
  private readonly wiring: DurableWiring;
  private readonly context: AgentContext;
  /** loop 回调基座（signal 每次入口另注——per-run AbortController 的协作面） */
  private readonly baseConfig: Omit<AgentLoopConfig, 'signal'>;
  /** 当前入口的 active config（transformContext 取请求时点 model——换装后取新值） */
  private activeConfig: AgentLoopConfig | undefined;
  /** 待发队列（三通道暂存——busy steer 顶注 / idle followUp 起跑同池，通道由消费点定；注入缝见 options.queue 注） */
  private readonly queue: PendingMessageQueue;
  /** 在飞 runTurns（busy 判据 + submit 搭车面） */
  private currentRun: Promise<RunResult> | undefined;
  /**
   * 当前 run 后台道声明位（04 §5——run 级后台性，2026-09-13 全面复盘修复批）：
   * launch 随起跑 submit 置位、run 结算清位；请求组装期 budgetAdvisory 取值
   * 器消费（前台 run 恒 false）。纯 run 级内存载体——不落 durable。
   */
  private runLaneValue = false;
  /**
   * 模型取值面原样持有（07 §4.1 R5——挂账解挂批 2026-09-15 ctrl+p 模型循环）：
   * 构造面 model 的定值 string 或活体取值器 () => string。每 run 起跑现取
   * 一次钉入 runModelValue（在飞 run 不中途换模型）；run 间取值器换档即
   * 生效（消费 = 下一 run 起跑）。定值形与既有快照语义零差。
   */
  private readonly modelSource: string | (() => string);
  /** 当前 run 钉定的模型 id（launch 置位、settled 链清位——run 级内存载体） */
  private runModelValue: string | undefined;
  /**
   * 思考档位取值面原样持有（2026-09-17 会话档位切换面批 F1——modelSource
   * 同构）：构造面 thinkingLevel 的定值或活体取值器（装配位闭包 =
   * fold(sessionId) 现值 ?? 栈基线）。每 run 起跑现取一次钉入
   * runThinkingValue（04 §5「run 内不可变」律——切档事件只改 fold 现值，
   * 生效 = 下一 run 起跑）。定值形与既有快照语义零差。
   */
  private readonly thinkingSource: ConversationDriverOptions['thinkingLevel'];
  /** 当前 run 钉定的思考档位（launch 置位、settled 链清位——run 级内存载体） */
  private runThinkingValue: ThinkingLevel | undefined;
  /** 当前 run 的协作中止控制器（abort() 触发——streamFn/工具执行/退避睡眠共挂） */
  private activeController: AbortController | undefined;
  /** 停摆旗标（02 §2.3 取消模型——会话级标记非 run 状态机成员；置位后一切投递转 inject） */
  private dismantledValue = false;
  /**
   * 并发帽等位台账（04 §4 L172 2026-12-04 ACP 彻底收官批——取代旧 queuedKickCount + 单布尔
   * abortRequestedValue）：仅覆盖 `await gate.acquire()` 真正等位段（局部 finally 移出，
   * 不覆盖后续 launch 运行期——消除等位计数虚报）；每条持可变浅拷贝 `seeds` 数组与入队时
   * 捕获的 `enteredAbortEpoch`，同时承接 `withdrawByDedupeKey` 对并发帽等位件的精确撤回与
   * `abort()` 的纪元化全量中止。
   */
  private readonly waitingKicks = new Set<{ readonly seeds: AgentMessage[]; readonly enteredAbortEpoch: number }>();
  /**
   * 排队期中止请求单调递增纪元（04 §4 L172 2026-12-04 ACP 彻底收官批）：`abort()` 在
   * `waitingKicks.size > 0` 时递增（不因 `activeController` 在场早退——既覆「idle + 双排队」
   * 也覆「M1 已取位在飞 + M2 仍在等位」两形）；早于 `abort()` 入等位的全部 kick 因
   * `queuedAbortEpoch > enteredAbortEpoch` 一并零 LLM 收场，晚于 `abort()` 的新入队 kick
   * 因纪元相等照常运行不被误杀。
   */
  private queuedAbortEpoch = 0;
  /** 连续后台唤醒计数（04 §4 唤醒预算——批消费位记账；前台 kick 复位） */
  private wakeStreak = 0;
  /**
   * a2a 链深内存位（03 §2.2 第十一面回合护栏——e-4 落码裁决：选计数位不选
   * 血缘回溯，O(1) 受理面单点递推同效）。更新律：人面输入（treatedAsUser
   * 源经 routeMessage）归 0、plugin: 源归 1、跨会话 send 经 deliverControl
   * 专径携 depthHint 递推（送话方深度+1）；崩溃重启归零（环物理断链——
   * 护栏目的已达，不承诺跨进程精确保留）。
   */
  private a2aDepthValue = 0;
  /**
   * 全量工具面快照（工具面切换的还原基准——backgroundTools 的对照面）。
   * pi-3 件 A：去 readonly——请求边界对账（refreshToolFace）可换新（04 §4
   * 装配接线义务「差量对账」的驱动侧承载；换新后 toolNames/applyToolFace
   * 前台还原面随之反映新代）。
   */
  private fullTools: AgentTool[] | undefined;
  /**
   * 对账返回面引用锚（pi-3 件 A）：装配根 refreshToolFace 供应商「未变返回
   * 同引用」约定（open-tools reconcileExtraTools false → 调用方返同引用）——
   * 引用判等零换面成本，同引用跳过一切换新动作。
   */
  private lastFaceRef: readonly AgentTool[] | undefined;
  /** 当前面车道（pi-3 件 A）：applyToolFace 置位——对账换新后按当前车道重铺 */
  private faceWake = false;
  /**
   * 上次请求送达的工具名集（pi-3 件 B 净差基准——模型认知面）：首请求组装位
   * 立位（初见全量不注），此后每请求组装位换新（真实送达记录——非换代面变
   * 〔件 A 到达静默形〕也更新，防下次通告把已静默送达的面当新见谎报）。
   */
  private deliveredToolNames: Set<string> | undefined;
  /** 已消费工具面世代号（pi-3 件 B——与栈级取值器比对，不同即消费通告） */
  private noticedToolFaceGeneration = 0;
  /** 警示面（缺省 stderr——护栏不静默） */
  private readonly warnFace: (message: string) => void;
  /**
   * 重试进行态探针（04 §3.3 注记 seam——批 13a）：退避等待窗内非空、其余
   * 时点 null；只读外推面 = retryState getter（SDK 心跳载荷唯一线面出口）。
   */
  private retryProbeValue: RetryProbe | undefined;
  /**
   * runTurns 在飞起点墙钟（E-1 落码批——agent_end durationMs 供源）：runTurns
   * 入口置值、finally 清空；onLiveEvent 据此为 runTurns 在飞期到达的
   * agent_end 补 durationMs（run 累计口径——重试续入不清零）。
   */
  private runTurnsStartedAt: number | null = null;
  /**
   * finish gate 窗口起点 seq（runTurns 入口捕获、finally 清空——限定本轮核对窗口；
   * 空会话为 -1 使首条 seq=0 也能入窗）。
   */
  private runFinishSeqAtLaunch: number | null = null;
  /** 本次模型请求是否已把收口指令压入 pendingReminders 提醒槽（onTransformContext 取清） */
  private pendingFinishInstruction = false;
  /** 本轮 run 是否至少有一次请求实际把收口指令送入模型消息尾瞬态层 */
  private runFinishInstructionInjected = false;
  /**
   * 连续 failed 续发计数（R59 终裁 38① 熔断 1 次）：
   * 首次非配置类 failed 续发队首候跑件时 +1；同批链第二次连续 failed 即熔断留队并 warn；
   * 任意 run completed 或新前台 idle 提交时归零。
   */
  private failedFollowUpStreak = 0;
  /**
   * 候跑出队链单飞锚（按 settledRun 引用去重）：同一次在飞 run 期间多次 Tab 候跑入队
   * 共挂同一 drain Promise，避免重复触发 seedQueuedFollowUps 或重复发熔断 warn。
   */
  private followUpDrainAnchor: { readonly run: Promise<RunResult>; readonly chain: Promise<RunResult> } | undefined;
  /**
   * R58 中断即重提在飞标记：置位期的 run 终态走 steer 合批重提、不走 R59 中断回填
   * （两路互斥——重提旗在即「用户中断而非重提」判据的反面）。
   */
  private resubmitPending = false;
  /**
   * turn 工具批闭合后延后任务队列（③B 计划准入态批准前溢出压缩等须在 tool/call→tool/result
   * 配对闭合后才可写日志的收口任务——在 prepareNextTurn 与 enterRun 闭合后排空，返回 true 时
   * 刹停本轮续发下一 LLM 请求，防溢出拒批后空发必然超窗请求；若 run 非 completed 收场则调 onDiscard
   * 显式落告警，绝不静默蒸发批准操作）。
   */
  private pendingPostTurnTasks: Array<{
    readonly run: () => Promise<boolean | void> | boolean | void;
    readonly onDiscard?: (reason: 'aborted' | 'failed') => void;
  }> = [];
  /** 延后任务请求优雅刹停本 run（由 consumeInRun / onPreModelRequest 同读，仅在 runTurns 收口复位） */
  private stopAfterPostTurnTask = false;
  /**
   * 计划批准后待注入实现轮的系统优先槽（独立于普通用户 `PendingMessageQueue`）：
   *  - 在飞 run 期由 `deliverApprovedPlan` 入列，在 `consumeInRun` / `continueConsumption` / idle `routeMessage`
   *    首位无条件优先出队（不被先到用户 steer 消息按 `one-at-a-time` 挤出实现轮）；
   *  - 彻底隔离于用户草稿队列面（`peekWaiting` / `peekWaitingGrouped` / `popWaitingAllText` /
   *    `popWaitingLast` / `interruptForRestore` / `interruptAndResubmit` 均不可触碰或销毁）；
   *  - 若在飞 run 提前中止/失败或拆解，在安全闭合边界按 `inject` 语义幂等落 durable 保底。
   */
  private pendingApprovedPlans: UserMessage[] = [];

  constructor(options: ConversationDriverOptions) {
    this.options = options;
    this.session = options.session;
    // context_transform 词汇自举注册（一词两册幂等——open-tools 同律）：独立
    // stack（无 bootPlugins）的驱动也要能发射；bootPlugins 预注册 41 词在前，
    // 已注册词跳过不撞名（EVENT_DUPLICATE 防御）
    if (!options.dispatch.isRegistered(CONTEXT_TRANSFORM_EVENT)) {
      options.dispatch.registerEventNames([CONTEXT_TRANSFORM_EVENT]);
    }
    // session/lifecycle 词汇自举注册（04 §6 e-2——同上幂等双源）：装配根
    // boot 前预注册（插件装载期订阅可达）在前，此处兜底独立 stack 形
    if (!options.dispatch.isRegistered(SESSION_LIFECYCLE_EVENT)) {
      options.dispatch.registerEventNames([SESSION_LIFECYCLE_EVENT]);
    }
    // agent_pre_step 词汇自举注册（03 §2.4 message 层行——批 #99 发射腿）：
    // 同上幂等双源——goal 件装载期 ctx.on('agent_pre_step') 可达在前，此处
    // 兜底独立 stack 形（无 bootPlugins 的驱动也要能发射）
    if (!options.dispatch.isRegistered(AGENT_PRE_STEP_EVENT)) {
      options.dispatch.registerEventNames([AGENT_PRE_STEP_EVENT]);
    }
    // agent_request_error 词汇自举注册（03 §2.5 agent 层行——批 E 发射腿）：
    // 同上幂等双源——插件装载期 ctx.on('agent_request_error') 可达在前，此处
    // 兜底独立 stack 形（无 bootPlugins 的驱动也要能发射）
    if (!options.dispatch.isRegistered(AGENT_REQUEST_ERROR_EVENT)) {
      options.dispatch.registerEventNames([AGENT_REQUEST_ERROR_EVENT]);
    }
    // resolveToolOwner 透传（tool/call 载荷 owner 位取数 seam——T9 案一批 t-1）；
    // 缺席 = 载荷不带 owner（wiring 侧可选带出形）
    this.wiring = new DurableWiring(this.session, {
      ...(options.resolveToolOwner !== undefined ? { resolveToolOwner: options.resolveToolOwner } : {}),
    });
    this.fullTools = options.tools !== undefined ? [...options.tools] : undefined;
    // 对账锚随构造立位（pi-3 件 A）：持有 options.tools 原引用——后续每请求
    // 与供应商现值引用判等，同引用 = 面未变零动作
    this.lastFaceRef = options.tools;
    this.warnFace = options.warn ?? ((message) => console.error(message));
    this.queue = options.queue ?? new PendingMessageQueue();
    this.context = {
      ...(options.systemPrompt !== undefined ? { systemPrompt: options.systemPrompt } : {}),
      ...(this.fullTools !== undefined ? { tools: [...this.fullTools] } : {}),
      messages: this.reseededTimeline(),
    };
    this.modelSource = options.model;
    // 思考档位取值面持有（会话档位切换面批 F1——modelSource 同构位）
    this.thinkingSource = options.thinkingLevel;
    // 取值器形态的构造期基座缺席律（与 model 差异位）：baseConfig 只收定值
    // 快照——取值器形构造期**不求值**（fold 坏词不阻止会话打开：fail-loud
    // 炸点收敛在 run 起钉定位，经 submit 回执面回流，不连坐会话恢复与 host；
    // model 取值器恒返 string 无此顾虑故构造期求值）。run 级真值由 launch
    // 钉定 runThinkingValue——enterRun 覆盖位，见下
    const baseThinking = typeof options.thinkingLevel === 'function' ? undefined : options.thinkingLevel;
    // 04 §2 L86 2026-12-14 批：驱动默认启用有界自动续写（单 run 最多 3 次），
    // 并经 shouldContinueOnLength 将 overflow（真溢出与上下文压力 25% 护栏缩帽）拦截交 §3.4 压缩自愈腿
    const maxLengthContinuations = options.maxLengthContinuations ?? 3;
    this.baseConfig = {
      streamFn: options.streamFn,
      // E-4 context_usage 供源透传（04 §2 E-4 批——07 §4.1 注⑪⑥b；缺席 =
      // 事件不带 maxTokens，装配注入面 JSDoc 同源）
      ...(options.contextWindowOf !== undefined ? { contextWindowOf: options.contextWindowOf } : {}),
      maxLengthContinuations,
      shouldContinueOnLength: (assistant) =>
        (this.options.classifyError?.(assistant) ?? 'non-retryable') !== 'overflow',
      // 定值形态直接快照；取值器形态构造期求值一次作基座缺省（run 级真值
      // 由 launch 钉定 runModelValue——enterRun 覆盖位，见下）
      model: typeof options.model === 'function' ? options.model() : options.model,
      ...(baseThinking !== undefined ? { thinkingLevel: baseThinking } : {}),
      convertToLlm: options.convertToLlm,
      transformContext: this.onTransformContext,
      preModelRequest: this.onPreModelRequest,
      prepareNextTurn: this.onPrepareNextTurn,
      getSteeringMessages: this.consumeInRun,
      getFollowUpMessages: this.consumeInRun,
      onEvent: this.onLiveEvent,
    };
  }

  /**
   * 用户输入入口（04 §4——三通道路由细节单源在 routeMessage；本入口只
   * 组装 user 消息：source 缺省 'user'、backgroundWake 随选项透传；
   * dedupeKey 同随选项透传 data.dedupeKey——幂等 admit 落账位 05 §3.5）。
   */
  submit(
    content: UserMessage['content'],
    options?: SubmitOptions & { source?: UserMessage['source'] },
  ): Promise<SubmitResult> {
    // session: 前缀 fail-loud 拒（e-4 provenance 盖章单源——05 §3.1）：跨会话
    // 操控注入的 source 只能由操控受理面铸（controlSourceOf——control.ts），
    // 本入口不铸——前缀专属受理面铸，结构性杜绝绕受理面伪造送话身份
    if (options?.source !== undefined && parseEventSource(options.source).kind === 'session') {
      throw new Error(
        `submit 不受理 session: 前缀 source（跨会话操控注入走操控受理面——绕受理面伪造送话身份属调用方 bug）`,
      );
    }
    const message: UserMessage = {
      role: 'user',
      content,
      timestamp: Date.now(),
      ...(options?.source !== undefined ? { source: options.source } : { source: 'user' }),
      ...(options?.dedupeKey !== undefined ? { dedupeKey: options.dedupeKey } : {}),
    };
    // 后台道声明位随起跑透传（04 §5 run 级后台性——busy steer 搭在飞 run
    // 时本位被忽略：车道随起跑 submit，不随搭车件）；候跑位同透传（busy 期
    // 分叉候跑腿——见 routeMessage）；R65 命令件位同透传（仅 busy 候跑腿入列
    // ——idle 期命令件与普通候跑同形直接起跑，TUI 侧 idle 期不经命令件形）
    return this.routeMessage(
      message,
      options?.backgroundWake,
      options?.backgroundLane === true,
      options?.queueFollowUp === true,
      options?.slashCommand === true,
    );
  }

  /**
   * steer 入列单源（挖掘 33 轮 [C-1]——回执消费）：drop-oldest 溢出驱逐必须
   * 走 warnFace 报备——被丢件尚无 durable 落账（busy 腿只入内存队列不写
   * timeline），零报备即静默丢消息（goal 唤醒/子代理结算通知/用户 steer 同
   * 池皆可成为被丢件）。与 deliverControl 回执翻译、persistSeedsAsInjected
   * 丢弃报备同律（queue 件「丢弃即回执可见不静默堆积」契约的 driver 侧
   * 兑现——修前三入列腿〔候跑/busy/kick② 转列〕弃置 EnqueueReceipt，驱逐
   * 零痕迹）。
   */
  private enqueueSteer(
    message: AgentMessage,
    options?: { backgroundWake?: boolean; queueFollowUp?: boolean; slashCommand?: true },
  ): void {
    const receipt = this.queue.enqueue(message, 'steer', options);
    if (receipt.dropped !== undefined) {
      this.warnFace(
        `待发队列已满（drop-oldest）：驱逐最旧排队件「${queuedPreviewOf(receipt.dropped.message)}」——被丢件无 durable 落账，如系关键输入请重发`,
      );
    }
  }

  /**
   * 三通道路由单源（submit 与子代理审批挂起通知共用——04 §4）：
   *  - dismantled 停摆 → **inject**：只落 durable user/message 不唤醒（随下次
   *    启动 timeline 重播种带入——队列内存态崩即丢，durable 落账是唯一诚实承载）；
   *  - busy → **steer**：入待发队列（唤醒位随条目透传）+ 搭在飞 run 结算；
   *    候跑标记形（TUI Tab 入队判据命中 / 自绑候跑键）分叉**候跑腿**——入列携候跑位（在飞 run 的
   *    steer 取件集跳过——不顶注不打断）+ 回执改搭「run 终态候跑种子批」
   *    （seedQueuedFollowUps——候 run 收场作种子新起 run）；
   *  - idle → **followUp**：搁浅件合批消费 + 新输入作种子起跑（候跑标记在
   *    idle 期与无标记同形——直接起跑不排队）。
   * 唤醒预算（04 §4 maxConsecutiveWakes=3 批消费位记账）：超帽唤醒件拒收
   * （receipt + warn，不静默）；前台输入起跑即复位计数。
   */
  private routeMessage(
    message: UserMessage,
    backgroundWake: boolean | undefined,
    backgroundLane: boolean,
    queueFollowUp = false,
    slashCommand = false,
  ): Promise<SubmitResult> {
    // a2a 链深更新律（03 §2.2 第十一面回合护栏——e-4）：人面输入归 0（用户
    // 在场即重置链深）、plugin: 源归 1（插件直唤即第一跳）；session: 源到不了
    // 这里（submit 已拒 + deliverControl 专径另走）——compaction 等其余非用户
    // 源不触碰（不是链上事件）
    const parsedSource = parseEventSource(message.source ?? 'user');
    if (parsedSource.treatedAsUser) this.a2aDepthValue = 0;
    else if (parsedSource.kind === 'plugin') this.a2aDepthValue = 1;
    // inject 通道：停摆期只落账（durable 写点单归接线器——不绕过直写 session）
    if (this.dismantledValue) {
      return Promise.resolve({ status: 'injected', seq: this.wiring.appendInjectedUser(message) });
    }
    if (this.currentRun !== undefined) {
      // 候跑腿（04 §4 queueFollowUp——TUI Tab 入队判据命中 / 自绑候跑键）：入列携候跑位（在飞
      // run 的 steer 取件集跳过）+ 回执搭 run 终态后的候跑种子批（非在飞
      // run 本体——与 enter 的 steer 搭车回执分叉可观测）
      if (queueFollowUp) {
        this.enqueueSteer(message, {
          ...(backgroundWake !== undefined ? { backgroundWake } : {}),
          queueFollowUp: true,
          ...(slashCommand ? { slashCommand: true } : {}),
        });
        const settledRun = this.currentRun;
        return this.armFollowUpDrain(settledRun);
      }
      // busy：入列（steer 顶注——唤醒位随条目透传，消费位合批/预算执法）+ 搭车
      this.enqueueSteer(message, backgroundWake !== undefined ? { backgroundWake } : undefined);
      return this.currentRun;
    }
    // idle：前台新输入复位失败续发熔断计数
    if (backgroundWake !== true) this.failedFollowUpStreak = 0;
    // idle：搁浅的候跑命令件先行出队（R65——上一轮出队遇 stop 留队的命令件在
    // 下次输入时兑现；命令件永不进模型取件集，故不随 consumeBatch 带入）
    this.flushStrandedCommands();
    // idle：搁浅件消费（超帽唤醒件在 consumeBatch 内拒收过滤）+ 待投已批准计划优先前置 + 新输入
    const pendingPlans = this.drainApprovedPlans();
    const consumed = this.consumeBatch();
    const newWake = backgroundWake === true;
    if (newWake && this.wakeStreak >= MAX_CONSECUTIVE_WAKES) {
      // 新唤醒件拒收：无搁浅余件且无待投计划 → 拒收回执；有搁浅前台件或待投计划 → 照常起前台 run
      this.warnWakeRefused();
      if (pendingPlans.length === 0 && consumed.items.length === 0) {
        return Promise.resolve({ status: 'wake-refused', reason: 'wake-budget' });
      }
      return this.kick(
        [...pendingPlans, ...consumed.items.map((item) => item.message)],
        false,
        false, // 搁浅前台件起跑——前台车道
      );
    }
    const seeds = [...pendingPlans, ...consumed.items.map((item) => item.message), message];
    // 车道随起跑 submit 声明位（搁浅件批次级近似——04 §5 修复批定形注）
    return this.kick(seeds, newWake || consumed.wakeTriggered, backgroundLane);
  }

  /**
   * 搁浅候跑命令件先行出队（R65）：队首候跑件为命令件时逐条经 `onQueuedCommand`
   * 执行（返 `'stop'` 即停、余件留队）；遇消息件即停（消息件走 consumeBatch 合批
   * 带入——FIFO 序不乱）。回调异常经 warnFace 报备不中断提交链。
   */
  private flushStrandedCommands(): void {
    for (;;) {
      const head = this.queue.snapshot().find((item) => item.queueFollowUp === true);
      if (head === undefined || head.slashCommand !== true) return;
      const popped = this.queue.shiftWhere((item) => item.queueFollowUp === true);
      if (popped === undefined) return;
      let decision: 'continue' | 'stop';
      try {
        decision = this.options.onQueuedCommand?.(fullTextOf(popped.message)) ?? 'continue';
      } catch (err) {
        this.warnFace(`候跑命令件执行异常（已跳过）：${err instanceof Error ? err.message : String(err)}`);
        continue;
      }
      if (decision === 'stop') return;
    }
  }

  /**
   * 候跑出队链单飞武装（按在飞 run 引用去重）：同一次 run 期间无论入队几条候跑件，
   * run 终态后仅触发一次 `seedQueuedFollowUps`，返回同一链 Promise。
   */
  private armFollowUpDrain(settledRun: Promise<RunResult>): Promise<RunResult> {
    if (this.followUpDrainAnchor?.run === settledRun) {
      return this.followUpDrainAnchor.chain;
    }
    const chain = settledRun.then((result) => this.seedQueuedFollowUps(result));
    this.followUpDrainAnchor = { run: settledRun, chain };
    return chain;
  }

  /**
   * 候跑种子批与命令件出队（04 §4 queueFollowUp + R59 失败续发熔断 1 次 + R65 候跑命令件）：
   *  - `aborted` / 停摆 / 已有新 run 在飞 → 不续；
   *  - `completed` → 熔断计数归零；按 FIFO 序出队：
   *    - 队首为命令件（`slashCommand: true`）→ 调 `onQueuedCommand(text)`，返 `'stop'` 停、
   *      返 `'continue'` 续处理下一条候跑件（回调异常经 warnFace 隔离后视同 `'continue'`）；
   *    - 队首为消息件 → 收集连续的消息件（遇下一条命令件即止，保 FIFO 序）合批作种子起跑，
   *      若队内仍有候跑余件则把出队链挂到新 run 终态上；
   *  - `failed`（R59 终裁 38①）：
   *    - 配置类失败（错误码闭集 / quota 桶 / authFamily 命中，或 R60 `preflightBeforeFollowUp`
   *      拒）或链内第二次连续 failed（`failedFollowUpStreak >= 1`）→ 熔断留队并发 warn；
   *    - 否则逐条出队：命令件经 `onQueuedCommand` 执行并按返回值停/续（不出模型——不递增
   *      失败连击）；消息件**真发 LLM** 续发单条并续挂链，此时才 `failedFollowUpStreak += 1`。
   */
  private async seedQueuedFollowUps(settled: RunResult): Promise<RunResult> {
    if (this.currentRun !== undefined) return this.currentRun; // 首链已起跑——搭新车
    if (this.dismantledValue || settled.status === 'aborted') return settled;

    if (settled.status === 'completed') {
      this.failedFollowUpStreak = 0;
      for (;;) {
        if (this.dismantledValue || this.currentRun !== undefined) return this.currentRun ?? settled;
        const nextWaiting = this.queue.snapshot().find((item) => item.queueFollowUp === true);
        if (nextWaiting === undefined) return settled;
        if (nextWaiting.slashCommand === true) {
          const popped = this.queue.shiftWhere((item) => item.queueFollowUp === true);
          if (popped === undefined) return settled;
          // 回调异常经 warnFace 隔离（与 flushStrandedCommands 对称——不炸 drain 链）
          let decision: 'continue' | 'stop';
          try {
            decision = (await this.options.onQueuedCommand?.(fullTextOf(popped.message))) ?? 'continue';
          } catch (err) {
            this.warnFace(`候跑命令件执行异常（已跳过）：${err instanceof Error ? err.message : String(err)}`);
            continue;
          }
          if (decision === 'stop') return this.currentRun ?? settled;
          continue;
        }
        // 收集从队首起连续的候跑消息件（遇命令件即停，保 FIFO 顺序）
        const batch: PendingItem[] = [];
        while (true) {
          const head = this.queue.snapshot().find((item) => item.queueFollowUp === true);
          if (head === undefined || head.slashCommand === true) break;
          const popped = this.queue.shiftWhere((item) => item.queueFollowUp === true);
          if (popped === undefined) break;
          batch.push(popped);
        }
        if (batch.length === 0) return settled;
        const nextRun = this.kick(
          batch.map((item) => item.message),
          batch.some((item) => item.backgroundWake === true),
          false,
        );
        // 队内若尚有候跑余件（例如刚才停在命令件前），把出队链挂到新 run 终态上
        if (this.queue.snapshot().some((item) => item.queueFollowUp === true)) {
          return this.armFollowUpDrain(nextRun);
        }
        return nextRun;
      }
    }

    // settled.status === 'failed'（R59 终裁 38①：自动续发加预检、熔断 1 次）
    const errorAssistant = lastErrorAssistant(this.context.messages);
    // 配置类失败判据三源并（07 §4.1 L253 冷读勘正）：错误码闭集 ∨ classifyError 判 quota 桶
    // ∨ authRefresh.authFamily 文案位命中（上游无 errorCode 的 401 等鉴权失败）——任一命中
    // 即续发必再败，熔断留队；seam 缺席保守不放大（undefined 助手恒 false）
    const configFailed =
      errorAssistant !== undefined &&
      (CONFIG_CLASS_ERROR_CODES.has(errorAssistant.errorCode ?? '') ||
        this.options.classifyError?.(errorAssistant) === 'quota' ||
        this.options.authRefresh?.authFamily(errorTextOf(errorAssistant), errorAssistant.errorCode) === true);
    for (;;) {
      if (this.dismantledValue || this.currentRun !== undefined) return this.currentRun ?? settled;
      const waitingAll = this.queue.snapshot().filter((item) => item.queueFollowUp === true);
      if (waitingAll.length === 0) return settled;

      const first = waitingAll[0]!;
      // R60 预检只对消息件（命令件不出模型不经预检）
      const preflightRejected =
        first.slashCommand !== true &&
        isStandardMessage(first.message) &&
        first.message.role === 'user' &&
        (this.options.preflightBeforeFollowUp?.(first.message) ?? null) !== null;

      if (configFailed || preflightRejected || this.failedFollowUpStreak >= 1) {
        const warn = this.options.onFollowUpWarn ?? this.warnFace;
        warn(`本轮失败——队列尚有 ${waitingAll.length} 条：alt+↑ 编辑末条 / 下次输入时一并发出`);
        return settled;
      }

      // 非配置类首次 failed 且预检通过：逐条出队（熔断计数只对真发 LLM 的消息件续发递增）
      const popped = this.queue.shiftWhere((item) => item.queueFollowUp === true);
      if (popped === undefined) return settled;
      if (popped.slashCommand === true) {
        // 命令件经 onQueuedCommand 执行不出模型——'continue' 续出下一条、'stop' 止步，两支均不虚增失败连击
        let decision: 'continue' | 'stop';
        try {
          decision = (await this.options.onQueuedCommand?.(fullTextOf(popped.message))) ?? 'continue';
        } catch (err) {
          this.warnFace(`候跑命令件执行异常（已跳过）：${err instanceof Error ? err.message : String(err)}`);
          continue;
        }
        if (decision === 'stop') return this.currentRun ?? settled;
        continue;
      }
      // 消息件续发 = 真发 LLM：失败连击 +1（链内下一次 failed 即熔断）
      this.failedFollowUpStreak += 1;
      const nextRun = this.kick([popped.message], popped.backgroundWake === true, false);
      if (this.queue.snapshot().some((item) => item.queueFollowUp === true)) {
        return this.armFollowUpDrain(nextRun);
      }
      return nextRun;
    }
  }

  /**
   * 跨会话操控投递入口（03 §2.2 第十一面 send——e-4 落码裁决：不复用
   * submit，因 busy 腿 submit 搭车在飞 run 结算，而跨会话调用方要**即席
   * 回执**不等目标 run 终态）。三通道与 routeMessage 同型判定：
   *  - 停摆 → inject：durable 落账（回执携 seq）；
   *  - busy → steer 入列：接 EnqueueReceipt 翻译（drop-oldest 被丢旧件呈报
   *    droppedMessageId——被丢件有撤回关联键才填，普通件无名不虚构）；
   *  - idle → followUp 起跑：搁浅件合批 + 新件作种子，fire-and-forget（run
   *    异常走 warn 面不静默——跨会话调用方已拿到回执，无人 await 这个
   *    promise）。**不置 backgroundWake**（e-4 落码裁决：a2a 委托是明确
   *    意图的协作非自激励环——链深帽才是语义护栏；不置位保目标全量工具面）。
   *
   * @param depthHint a2a 链深递推值（受理面已算：送话方深度+1 / 插件道 1）——
   * 本入口单点记账（受理序已过链深帽执法）。
   */
  deliverControl(message: UserMessage, messageId: string, depthHint: number): ControlSendReceipt {
    this.a2aDepthValue = depthHint;
    // inject 通道：停摆期只落账（「随下次启动带入」的 durable 承载）
    if (this.dismantledValue) {
      return { status: 'delivered', messageId, seq: this.wiring.appendInjectedUser(message) };
    }
    if (this.currentRun !== undefined) {
      // busy：steer 入列（撤回关联键随条目透传）+ 溢出回执翻译
      const receipt = this.queue.enqueue(message, 'steer', { id: messageId });
      if (!receipt.accepted) return { status: 'dropped', reason: 'queue-full' };
      return receipt.dropped?.id !== undefined
        ? { status: 'queued', messageId, droppedMessageId: receipt.dropped.id }
        : { status: 'queued', messageId };
    }
    // idle：搁浅件合批 + 新件作种子起跑（fire-and-forget）
    const consumed = this.consumeBatch();
    const seeds = [...consumed.items.map((item) => item.message), message];
    // 跨会话操控不置后台道（e-4 落码裁决语义同 backgroundWake——明确意图的
    // 协作非后台道编排，04 §5 修复批定形注）
    void this.kick(seeds, consumed.wakeTriggered, false).catch((error: unknown) => {
      this.warnFace(`操控投递起跑异常（会话 ${this.session.sessionId}）：${String(error)}`);
    });
    return { status: 'delivered', messageId };
  }

  /**
   * 在队撤回读面（03 §2.2 第十一面 withdraw）：按撤回关联键移除在队件。
   * @returns true = 撤到（'withdrawn'）；false = 已出队/从未在队（'delivered'
   * 语义诚实呈报——停摆清队后同 false）。
   */
  withdrawQueued(messageId: string): boolean {
    return this.queue.withdraw(messageId) !== undefined;
  }

  /**
   * 按幂等键撤回待发队列或并发帽等位段中尚未消费的用户消息（04 §4 L174 / 03 §10.6
   * 2026-12-04 ACP 彻底收官批）：
   * ① 空串早退返 false；
   * ② 先经 `PendingMessageQueue.shiftWhere` 精确移除在队件（`item.id === undefined` 与 e-4
   *    操控关联键 `withdrawQueued(id)` 分轴零串台，`isStandardMessage` 窄化 `AgentMessage`——
   *    覆盖 busy steer / queueFollowUp / kick 重验②转列三入列路，不碰他源排队件）；
   * ③ 未命中再顺扫 `waitingKicks` 并发帽等位台账，将首个匹配 `seed` 从 `entry.seeds` 原地移除
   *    并返 true（该等位 kick 醒来若 `seeds` 变空走重验⓪直接 release、零 `persistSeedsAsInjected`、
   *    零 LLM）。两处皆未命中返 false。
   */
  withdrawByDedupeKey(dedupeKey: string): boolean {
    if (dedupeKey === '') return false;
    const removed = this.queue.shiftWhere(
      (item) =>
        item.id === undefined &&
        isStandardMessage(item.message) &&
        item.message.role === 'user' &&
        item.message.dedupeKey === dedupeKey,
    );
    if (removed !== undefined) return true;
    for (const entry of this.waitingKicks) {
      const idx = entry.seeds.findIndex(
        (seed) => isStandardMessage(seed) && seed.role === 'user' && seed.dedupeKey === dedupeKey,
      );
      if (idx !== -1) {
        entry.seeds.splice(idx, 1);
        return true;
      }
    }
    return false;
  }

  /** a2a 链深读面（受理面送话方深度解析——03 §2.2 第十一面回合护栏） */
  get a2aDepth(): number {
    return this.a2aDepthValue;
  }

  /**
   * 在队快照透传（e-5 操控收口——interrupt 回执 still_queued 数据源）：
   * 打断只打断当前 run，在队 steer 件保留在队（下次 followUp 作种子续跑）
   * ——受理面据此铸「打断后队列余量」呈报。只读零副作用。
   */
  queuedItems(): readonly PendingItem[] {
    return this.queue.snapshot();
  }

  /**
   * 只读队列观察（07 §4.1 装配向接线——排队常驻面板数据源，2026-10-05 ZCode
   * TUI 对标批翻档注）：在队件预览串快照（steer 顶注件与候跑件同池全量——
   * 面板诚实呈现全部在队件；与 queuedItems 的操控回执面分立——呈现投影单
   * 独成面，消费方无需自理消息体折叠）。只读零副作用：逐件折单行预览串、
   * 新铸数组返回（调用方改写不渗队内真身——快照零副作用律）。
   */
  peekWaiting(): readonly string[] {
    return this.queue.snapshot().map((item) => queuedPreviewOf(item.message));
  }

  /**
   * 分组队列只读观察（R58——07 §4.1 L253 排队面板两组形）：
   * 按 `queueFollowUp` 拆为 `steer`（下次工具调用后提交）与 `queued`（排队的后续输入，
   * 含 R65 候跑命令件原文）两组；保留文本内部换行供面板按每条 ≤3 行折行截断，
   * 图块占位 `[图片 #N]`。只读零副作用。
   */
  peekWaitingGrouped(): GroupedQueuePreview {
    const steer: string[] = [];
    const queued: string[] = [];
    for (const item of this.queue.snapshot()) {
      const preview = groupedPreviewOf(item.message);
      if (item.queueFollowUp === true) queued.push(preview);
      else steer.push(preview);
    }
    return { steer, queued };
  }

  /**
   * 取出全部在队用户文本与含图件（R59——04 §4 L174 中断回填消费面）：
   * 按 FIFO 序弹出全部非操控件（`id === undefined`）的标准 user 条目（含 steer 件与
   * 候跑消息件），拆出正文与 `image-ref` 引用块供编辑器重建占位行；
   * 操控件（`id !== undefined`）与 R65 候跑命令件（`slashCommand: true`）留队不受累——
   * 命令件由下次提交 `flushStrandedCommands` 兑现，不与普通消息按换行拼合写回编辑器
   * （04 §4 L172 / 07 §4.1 L253 冷读勘正：避免破坏命令与正文边界）。
   */
  popWaitingAllText(): readonly RestoredQueueItem[] {
    const popped = this.queue.takeWhere(
      (item) =>
        item.id === undefined &&
        item.slashCommand !== true &&
        isStandardMessage(item.message) &&
        item.message.role === 'user',
    );
    return popped.map((item) => extractRestoredItem(item.message));
  }

  /**
   * 中断当前 run 并将全部在队 steer 件合批立即重提（R58——04 §4 L158 / L174）：
   * 仅在忙态且队内存在 steer 件（`queueFollowUp !== true`）时生效；否则返 `null`。
   * 置 `resubmitPending`（与 R59 中断回填互斥）后调用 `abort()`，待旧 run 终态后
   * 弹出全部 steer 件合批起跑新 run；候跑件留队待新 run 终态由既有出队链续跑。
   *
   * 出队链单飞（D-1 勘正）：**不在此处外挂第二道出队**——重提新 run 起跑时
   * `finishInterruptResubmit` 已按队内候跑余件挂 `armFollowUpDrain`，新 run 期间新入队
   * 的候跑件由 `routeMessage` 自挂同一锚；若再 `.then` 二次调 `seedQueuedFollowUps`，
   * 会越过命令件 `'stop'` 决定偷跑其后候跑消息、或对配置类失败重复发熔断 warn。
   */
  interruptAndResubmit(): Promise<RunResult> | null {
    const activeRun = this.currentRun;
    if (activeRun === undefined) return null;
    if (!this.queue.snapshot().some((item) => item.queueFollowUp !== true)) return null;
    this.resubmitPending = true;
    this.abort();
    return activeRun.then(
      (settled) => this.finishInterruptResubmit(settled),
      () => this.finishInterruptResubmit({ status: 'aborted' }),
    );
  }

  /** R58 重提终态收口：弹出全部 steer 件合批起跑（候跑件留队） */
  private finishInterruptResubmit(settled: RunResult): Promise<RunResult> {
    this.resubmitPending = false;
    if (this.dismantledValue || this.currentRun !== undefined) {
      return this.currentRun ?? Promise.resolve(settled);
    }
    const steers = this.queue.takeWhere((item) => item.queueFollowUp !== true);
    if (steers.length === 0) return Promise.resolve(settled);
    const nextRun = this.kick(
      steers.map((item) => item.message),
      steers.some((item) => item.backgroundWake === true),
      false,
    );
    if (this.queue.snapshot().some((item) => item.queueFollowUp === true)) {
      return this.armFollowUpDrain(nextRun);
    }
    return nextRun;
  }

  /**
   * 用户中断并回填排队件（R59——04 §4 L172 用户中断例外）：
   * TUI 发起的非重提中断（ctrl+c / 无 steer 件的 Esc）调用本方法：先协作中止在飞 run，
   * 待 run 结算为 `aborted` 且未置重提旗且未停摆时弹出全部用户文本与含图件返给调用方
   * 合并回编辑器（操控件留队）；非用户中断（watchdog / shutdown）仍走裸 `abort()`
   * 维持搁浅自愈律。
   */
  async interruptForRestore(): Promise<readonly RestoredQueueItem[]> {
    const activeRun = this.currentRun;
    this.abort();
    if (activeRun !== undefined) {
      let result: RunResult | undefined;
      try {
        result = await activeRun;
      } catch {
        result = { status: 'aborted' };
      }
      if (this.dismantledValue || this.resubmitPending || result.status !== 'aborted') {
        return [];
      }
    }
    if (this.dismantledValue || this.resubmitPending) return [];
    return this.popWaitingAllText();
  }

  /**
   * 弹回末条可弹件（挖掘 47 轮件 A——TUI 收回编辑消费面，07 §4.1 对端）：
   * 从队尾向队首找首个纯文本 user 件弹出、返全文投影（文本块按换行拼接、
   * 块内空白保全——编辑稿非呈现行，与 peekWaiting 预览折叠分形）。跳过：
   * 操控件（id 位——deliverControl 专径载荷非用户稿）/ 图片件（块数组含
   * 图块——弹回丢图是静默损失，保守跳过）/ 非 user 形（防御——队列不变式
   * 恒 UserMessage）。无可弹件返 null（诚实缺席）。
   */
  popWaitingLast(): string | null {
    const popped = this.queue.popLastWhere((item) => {
      // 操控件不弹（id 位在場 = deliverControl 专径）
      if (item.id !== undefined) return false;
      // 防御位：队列不变式恒 UserMessage，非 user 形不弹
      if (!isStandardMessage(item.message) || item.message.role !== 'user') return false;
      const content = item.message.content;
      if (typeof content === 'string') return true; // 纯文本件可弹
      return content.every((block) => block.type === 'text'); // 含图块不弹
    });
    if (popped === undefined) return null;
    const msg = popped.message;
    if (!isStandardMessage(msg)) return null; // 防御位重判（谓词窄化不跨闭包传播——谓词已过滤，此路恒不达）
    const content = msg.content;
    return typeof content === 'string'
      ? content
      : content.map((block) => (block.type === 'text' ? block.text : '')).join('\n');
  }

  /**
   * 子代理审批挂起通知（04 §10 审批挂起通知——11f 注入面；子代理机器是
   * 调用方，one-shot 形态不注入由调用方裁量）：background 子代理触发审批对
   * 时向父会话注入一条 UserMessage（source='subagent-approval-pending'，
   * 载荷 = job 名 + 工具名/理由）。三通道与 submit 同型：父 run 在飞走
   * steer、不在飞走 followUp 起跑。
   *
   * 恰一条幂等（04 §10 边界②）：同一审批请求恰注入一次——dedupeKey =
   * `subagent-approval:<approvalId>`，durable 日志已有同键通知即零动作
   * （返回原落账 seq）；「被答或 Job 终态后不追加撤回」由调用方遵守
   * （结算通知随后自愈）。纯信息位（边界①）：通知文案不携带任何应答面，
   * 应答权钉死用户。
   */
  notifySubagentApprovalPending(input: {
    approvalId: string;
    jobName: string;
    toolName: string;
    reason?: string;
  }): Promise<SubmitResult> {
    const dedupeKey = `subagent-approval:${input.approvalId}`;
    // 幂等扫描：durable 可见事件里已有同键通知 → 零动作（'injected' = 已在
    // 日志，非新落——回执语义与 inject 通道同形）
    for (const event of this.session.events()) {
      if (event.type !== 'user/message') continue;
      if ((event.data as { dedupeKey?: string }).dedupeKey === dedupeKey) {
        return Promise.resolve({ status: 'injected', seq: event.seq });
      }
    }
    const reason = input.reason !== undefined ? `——${input.reason}` : '';
    const message: UserMessage = {
      role: 'user',
      content: `子代理「${input.jobName}」等待审批：${input.toolName}${reason}（这只是通知——是否批准由用户决定，请勿代答/代批）`,
      timestamp: Date.now(),
      source: 'subagent-approval-pending',
      dedupeKey,
    };
    // 审批挂起通知 = 信息位注入非后台道编排——前台车道（04 §5 修复批定形注）
    return this.routeMessage(message, undefined, false);
  }

  /**
   * 已批准计划正文注入实现轮（③B 批，03 §10.5 ③B 批注⑥ / 05 §3.1/§3.5）：
   *  - 同 `dedupeKey`（`plan-approved:<批准seq>`）幂等扫描（覆盖 durable 日志与在途优先槽）；
   *  - 三通道分流：
   *    - 停摆期走 **inject** 直落 durable；
   *    - 在飞 run 期（典型：ExitPlanMode 工具返回前）入独立系统优先槽 `pendingApprovedPlans`，
   *      于工具批 `tool/result` 闭合后的下一 turn 顶无条件优先出队（不被先到用户 steer 按
   *      `one-at-a-time` 挤出实现轮，且彻底隔离于 TUI `Esc`/`Ctrl+C`/`Alt+↑` 队列弹出面）；
   *    - 空闲期（典型：重启重放批准问卷获批）走 **followUp** 作为种子起跑实现轮。
   */
  deliverApprovedPlan(input: { readonly content: string; readonly dedupeKey: string }): Promise<SubmitResult> {
    for (const event of this.session.events()) {
      if (event.type !== 'user/message') continue;
      if ((event.data as { dedupeKey?: string }).dedupeKey === input.dedupeKey) {
        return Promise.resolve({ status: 'injected', seq: event.seq });
      }
    }
    if (this.pendingApprovedPlans.some((msg) => msg.dedupeKey === input.dedupeKey)) {
      return this.currentRun ?? Promise.resolve({ status: 'injected', seq: -1 });
    }
    const message: UserMessage = {
      role: 'user',
      content: input.content,
      timestamp: Date.now(),
      source: APPROVED_PLAN_INJECTION_SOURCE,
      dedupeKey: input.dedupeKey,
    };
    if (this.dismantledValue) {
      return Promise.resolve({ status: 'injected', seq: this.wiring.appendInjectedUser(message) });
    }
    if (this.currentRun !== undefined) {
      // 若 runTurns 已进入 finally 清空 activeController（距 inner.then 清零 currentRun 仅差一微任务），
      // 挂到 currentRun 结算后重路由（避免写入即将收口完的优先槽后滞留内存——m-R3-2）
      if (this.activeController === undefined) {
        return this.currentRun.then(
          () => this.deliverApprovedPlan(input),
          () => this.deliverApprovedPlan(input),
        );
      }
      this.pendingApprovedPlans.push(message);
      return this.currentRun;
    }
    return this.routeMessage(message, undefined, false);
  }

  /** 按 FIFO 取出全部待投批准计划消息（幂等滤除已落 durable 的同 dedupeKey 条目） */
  private drainApprovedPlans(): UserMessage[] {
    if (this.pendingApprovedPlans.length === 0) return [];
    const queued = this.pendingApprovedPlans;
    this.pendingApprovedPlans = [];
    const existingKeys = new Set<string>();
    for (const event of this.session.events()) {
      if (event.type !== 'user/message') continue;
      const key = (event.data as { dedupeKey?: unknown } | null)?.dedupeKey;
      if (typeof key === 'string') existingKeys.add(key);
    }
    return queued.filter((msg) => msg.dedupeKey === undefined || !existingKeys.has(msg.dedupeKey));
  }

  /** 将尚未消费的待投批准计划按 inject 语义保底落 durable 并同步活数组（run 中止/失败/拆解防丢失） */
  private persistPendingApprovedPlans(): void {
    const remaining = this.drainApprovedPlans();
    if (remaining.length === 0) return;
    for (const msg of remaining) {
      this.wiring.appendInjectedUser(msg);
    }
    this.syncTimelineFromLog();
  }

  /**
   * 将内存 timeline 活数组从 `SessionLog` 投影重播种对齐，并置位 `rebuildPending`
   * （供压缩/启动对账补写等直接更新 durable 日志后的同步位调用，保总拍恒等价）。
   */
  syncTimelineFromLog(): void {
    this.context.messages = this.reseededTimeline();
    this.wiring.markRebuildPending();
  }

  /**
   * 登记一个「当前 turn 工具批闭合后执行」的收口任务（供在飞工具如 `ExitPlanMode` 在
   * `tool/result` 落账后安全执行溢出压缩与时间线重播种，严守落账静默期与工具配对紧邻律）。
   * 返回 `false` 表示当前无活跃 runTurns（含 finally 收尾微任务窗——调用方改走空闲闭合路径，m-R3-2）。
   * 若在飞 run 未及闭合即以 `aborted` / `failed` 收场，调 `onDiscard` 显式回告、不静默蒸发。
   */
  scheduleAfterToolBatch(
    task: () => Promise<boolean | void> | boolean | void,
    onDiscard?: (reason: 'aborted' | 'failed') => void,
  ): boolean {
    if (this.activeController === undefined) return false;
    this.pendingPostTurnTasks.push({ run: task, ...(onDiscard !== undefined ? { onDiscard } : {}) });
    return true;
  }

  /**
   * 拆解收尾（02 §2.3 取消模型——停摆旗标置位）：打断在飞 run（per-run 控制器
   * 协作面）+ 清待发队列（内存态不承诺跨进程——durable 真相只有已进 timeline
   * 的消息；待投已批准计划先按 inject 语义落 durable 保底）+ 置位停摆。此后一切
   * 投递转 inject（04 §4 第三通道）。
   */
  dismantle(): void {
    this.dismantledValue = true;
    this.abort();
    // 仅在无在飞 run 时当场保底落账（有在飞 run 时由 runTurns finally 于闭合边界落账，防插进未闭工具批）
    if (this.currentRun === undefined) {
      this.persistPendingApprovedPlans();
    }
    this.queue.clear();
  }

  /** 停摆旗标读面（inject 路由判据——会话级标记非 run 状态机成员） */
  get dismantled(): boolean {
    return this.dismantledValue;
  }

  /**
   * 协作中止：打断在飞 run（signal 透传流与工具）与退避睡眠（phase=aborted
   * 落账），并同时对当前在 `waitingKicks` 等位的全部排队 kick 递增中止纪元
   * （04 §4 L172 2026-12-04 ACP 彻底收官批——不因 activeController 在场早退，
   * 消除「M1 已取位在飞 + M2 仍在并发帽等位」时漏杀 M2 致幽灵起跑）；无在飞且
   * 无等位时 no-op（idle 会话 abort 无对象——现状语义）。
   */
  abort(): void {
    if (this.activeController !== undefined) {
      this.activeController.abort();
    }
    if (this.waitingKicks.size > 0) this.queuedAbortEpoch += 1;
  }

  /** 是否有在飞 runTurns（busy 判据的读面） */
  get running(): boolean {
    return this.currentRun !== undefined;
  }

  /**
   * 全量工具名快照（批 19c-1——子代理派生面的父面枚举读面：委派预检判据
   * （全父面）+ 派生面交集的基准源。整形式 = 构造快照（含后续 shape 整形
   * 后的面——子会话作祖父时以其实际面为基准）；纯对话形 undefined =
   * 不可枚举（白名单透传——fail-closed 全列）。只读快照不暴露工具体。
   */
  get toolNames(): readonly string[] | undefined {
    return this.fullTools !== undefined ? this.fullTools.map((tool) => tool.name) : undefined;
  }

  /**
   * 重试进行态只读小面（04 §3.3 注记 seam——批 13a）：退避等待窗内非空、
   * 其余时点 null。SDK 线协议心跳载荷是该探针的唯一线面出口（03 §10.6 ②）
   * ——非事件型、不进 durable；装配侧经结构共享消费（RetryProbe 归位
   * contracts，零 import 边）。
   */
  get retryState(): RetryProbe | null {
    return this.retryProbeValue ?? null;
  }

  /**
   * 活体事件双腿：durable 接线腿（同步序即落账序）+ 外部汇腿（channels 信封包装归批 12）。
   * agent_end 载荷扩（04 §2 E-0——A-3 唯一真源）：runTurns 在飞期到达的
   * agent_end 补 durationMs（runTurns 入口墙钟起算的 run 累计值——重试续入
   * 的中间态 end 也携带「至此刻」累计值，消费端只认终态 end 的值；上游已
   * 携带〔测试注入形〕不覆写）。
   */
  /** 解析当前 finishGate 会话启用态（异常传播交外层评估兜底） */
  private resolveFinishGateEnabled(): boolean {
    const opt = this.options.finishGate?.enabled;
    if (opt === undefined) return true;
    return typeof opt === 'function' ? opt() : opt;
  }

  /** 解析当前是否应向请求尾瞬态注入收口指令（异常折 false 并告警，不阻断正常请求） */
  private resolveFinishGateInjectInstruction(): boolean {
    const fg = this.options.finishGate;
    if (fg === undefined) return false;
    try {
      if (!this.resolveFinishGateEnabled()) return false;
      const opt = fg.injectInstruction;
      if (opt === undefined) return false;
      return typeof opt === 'function' ? opt() : opt;
    } catch (err) {
      this.warnFace(`收口指令注入开关求值失败（已降级为未注入）：${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  /**
   * 在 completed 终态落定后执行只读 finish gate 核对（04 §10 / §2）：
   * 绝不抛错、绝不改变 run 终态；任意异常写入 report.error。
   */
  private evaluateRunFinishGate(): NonNullable<Extract<AgentEvent, { type: 'agent_end' }>['finishGate']> {
    const fg = this.options.finishGate!;
    const instructionInjected = this.runFinishInstructionInjected;
    try {
      const enabled = this.resolveFinishGateEnabled();
      const events = this.session.events();
      const seqAtLaunch = this.runFinishSeqAtLaunch ?? -1;
      // 活跃 goal open 项读面：优先调用方显式注入，否则自动复用 goalScopeFor + foldTodoTable 推导
      const listOpenGoalItems =
        fg.listOpenGoalItems ??
        (() => {
          const goalScope = this.options.goalScopeFor?.(this.session.sessionId);
          if (goalScope === undefined) return [];
          return foldTodoTable(events, goalScope)
            .filter((item) => item.status !== 'completed')
            .map((item) => ({ content: item.content, status: item.status }));
        });
      return evaluateFinishGate({
        enabled,
        instructionInjected,
        events,
        seqAtLaunch,
        ...(fg.listInFlightJobs !== undefined ? { listInFlightJobs: fg.listInFlightJobs } : {}),
        ...(fg.listUndeliveredJobs !== undefined ? { listUndeliveredJobs: fg.listUndeliveredJobs } : {}),
        ...(fg.listJobs !== undefined ? { listJobs: fg.listJobs } : {}),
        listOpenGoalItems,
        ...(fg.workspaceRoot !== undefined ? { workspaceRoot: fg.workspaceRoot } : {}),
      });
    } catch (err) {
      return {
        enabled: true,
        instructionInjected,
        checks: [],
        inFlightJobs: [],
        undelivered: [],
        closure: [],
        gaps: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /** agent_end 的 durationMs 补全（常规发射位与崩溃路径补偿发射位共用） */
  private enrichDuration(event: AgentEvent): AgentEvent {
    if (event.type !== 'agent_end') return event;
    return event.durationMs === undefined && this.runTurnsStartedAt !== null
      ? { ...event, durationMs: Math.max(0, Date.now() - this.runTurnsStartedAt) }
      : event;
  }

  /**
   * completed 终态落定后的 finishGate 挂载（04 §2 / §10——紧随 wiring.onEvent 落账
   * turn/end 安全网之后调用；aborted / failed 绝不运行且字段不出现）。
   */
  private attachFinishGate(event: AgentEvent): AgentEvent {
    if (
      event.type === 'agent_end' &&
      event.status === 'completed' &&
      event.finishGate === undefined &&
      this.options.finishGate !== undefined
    ) {
      return { ...event, finishGate: this.evaluateRunFinishGate() };
    }
    return event;
  }

  /**
   * 活体腿（外部事件汇）的隔离形：同步抛与异步拒绝皆只告警。崩溃路径的补偿发射、以及「终态事件
   * durable 腿失败后的活体腿补发」专用——常规路径的同步抛沿链传播（见 onLiveEvent）。
   */
  private readonly emitExternalLegIsolated = (event: AgentEvent, label: string): void => {
    if (this.options.onEvent === undefined) return;
    try {
      void Promise.resolve(this.options.onEvent(event)).catch((err: unknown) => {
        this.warnFace(`${label}：异步腿异常（已隔离）：${err instanceof Error ? err.message : String(err)}`);
      });
    } catch (err) {
      this.warnFace(`${label}：同步抛错（已隔离）：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  /**
   * 当前 runTurns 的段边界观测位（runTurns 起点安装、finally 摘除——一个驱动同一时刻只有一个
   * runTurns 在飞）。enterRun 把 loop 的全部活体事件先送此位、再进常规发射位：在途段旗与 failed
   * 持有旗的置位 / 清位单源（04 §3.3 2026-12-03 落码冷读二轮勘正——观测式；装在 enterRun 内部，
   * 续入段的五个调用点无一能绕过）。
   */
  private segmentObserver: ((event: AgentEvent) => void) | undefined;

  private readonly onLiveEvent = (event: AgentEvent): void => {
    const withDuration = this.enrichDuration(event);
    try {
      this.wiring.onEvent(withDuration);
    } catch (err) {
      // 终态事件（agent_end / retry_wait_end）的活体腿不因 durable 腿失败而饿死（04 §3.3 2026-12-03
      // 落码冷读二轮批注）：崩溃因 = 写链熔断时 turn 安全网落 turn/end 再抛——消费端（TUI 在飞计数 /
      // 忙态、⚠ 持有档、ACP 挂起桶）只认终态离场，活体腿不发即永悬。先把终态事件发往活体腿
      // （隔离形；completed 终态同附 finishGate），再沿 durable 腿语义原样重抛（fail-loud 不变）
      if (withDuration.type === 'agent_end' || withDuration.type === 'retry_wait_end')
        this.emitExternalLegIsolated(this.attachFinishGate(withDuration), '终态事件落账失败后仍推送事件订阅者');
      throw err;
    }
    // completed 终态 durable 落定后再执行只读 finish gate 核对（04 §2 / §10 严格时序）
    const enriched = this.attachFinishGate(withDuration);
    // 外部汇异步腿兜底（59 轮件 A-2——浮动 promise 收口）：AgentEventSink
    // 契约容 Promise 返值，裸 void 弃置 = 异步拒面无人接 → unhandledRejection
    // → 崩溃编舞 exit(1) 连坐 daemon 在飞会话。只兜异步腿——调用求值在
    // Promise.resolve 入参位，同步抛不进 catch、继续沿 durable 腿语义传播
    // 不动；镜像 conversation-stack 外部汇位同族守卫（Promise.resolve(...)
    // .catch + warn 隔离——「sink 返回 Promise 的异步腿同样兜住」注同律）
    if (this.options.onEvent !== undefined) {
      void Promise.resolve(this.options.onEvent(enriched)).catch((err: unknown) => {
        this.warnFace(`外部事件汇异步抛错（已隔离）：${err instanceof Error ? err.message : String(err)}`);
      });
    }
  };

  /**
   * 补偿发射位（runTurns 的 finally 专用——04 §3.3 2026-12-03 崩溃逃逸通则化批注）：durable 腿与
   * 活体腿解耦。durable 腿（turn 安全网等）尽力而为、抛错只告警——崩溃原因本身就是写链熔断时它必
   * 再抛；活体腿无条件发出（隔离形）——消费端的终态揭示不依赖落盘成功。
   */
  private readonly emitCompensation = (event: AgentEvent): void => {
    const enriched = this.enrichDuration(event);
    try {
      this.wiring.onEvent(enriched);
    } catch (err) {
      this.warnFace(
        `崩溃路径补发的 durable 转译异常（已隔离——活体腿照发）：${err instanceof Error ? err.message : String(err)}`,
      );
    }
    this.emitExternalLegIsolated(enriched, '崩溃路径补发的事件推送');
  };

  /**
   * 模型请求前瀑布分派（03 §2.4 agent_pre_step——批 #99 发射腿）：loop
   * while 体顶调用（steering 消费与 turn_start 之前——刹停零 dangling turn）。
   * 刹停 = warn 报备 + 'stop'（run 以 stopReason 'stop' 收 completed）；提醒
   * 槽暂存 pendingReminders、于同请求的 transformContext 关口注入（瞬态不落
   * durable）；管线失败沿链传播（fail-closed——context_transform 同律）。
   */
  private pendingReminders: string[] = [];
  private readonly onPreModelRequest = async (): Promise<'stop' | void> => {
    if (this.stopAfterPostTurnTask) {
      // 不在此处复位：保留给 runTurns 退出 enterRun 后同读，彻底阻断 continueConsumption 续跑击穿（MF-R2-2）
      return 'stop';
    }
    const input: PreStepInput = { sessionId: this.session.sessionId, reminders: [] };
    const out = await this.options.dispatch.waterfall<PreStepInput>(AGENT_PRE_STEP_EVENT, input);
    if (out.stop !== undefined) {
      this.warnFace(`agent_pre_step 刹停（${out.stop.reason}）——本 turn 不起模型请求`);
      return 'stop';
    }
    const nextReminders = out.reminders.length > 0 ? [...out.reminders] : [];
    // finish gate 收口指令瞬态注入位（04 §10——经 preModelRequest 提醒槽进消息尾，不落 durable、不破缓存前缀）
    if (this.resolveFinishGateInjectInstruction()) {
      nextReminders.push(FINISH_GATE_CLOSURE_INSTRUCTION);
      this.pendingFinishInstruction = true;
    } else {
      this.pendingFinishInstruction = false;
    }
    // 无条件覆写当次待发提醒槽（清空前次未消费残留，防收口指令跨请求错位注入）
    this.pendingReminders = nextReminders;
    // 请求边界差量对账（pi-3 件 A——04 §4 装配接线义务）：瀑布收口后、请求
    // 组装前——本位即「到达窗分面」的对账位（03 §2.1 定形注/03 §2.8）：钩内
    // 携带注册的到达先于本位落册 → 当轮即见；在飞工具执行期注册的到达在本
    // 位后的下一请求兑现。供应商缺席（无 extraTools 腿装配形）零动作。
    this.refreshToolFace();
  };

  /**
   * turn 间准备窗（loop.ts `prepareNextTurn`——本位已闭合 `tool/call→tool/result` 配对且先于下一轮
   * steering 消费）：排空在飞工具登记的 post-turn 收口任务（典型：ExitPlanMode 批准前溢出护栏压缩）。
   */
  private readonly onPrepareNextTurn = async (): Promise<void> => {
    await this.drainPostTurnTasks();
  };

  /** 顺序排空 post-turn 任务队列（单任务异常隔离告警，任一任务返 true 即置位优雅刹停） */
  private async drainPostTurnTasks(): Promise<void> {
    while (this.pendingPostTurnTasks.length > 0) {
      const entry = this.pendingPostTurnTasks.shift()!;
      try {
        const shouldStop = await entry.run();
        if (shouldStop === true) this.stopAfterPostTurnTask = true;
      } catch (err) {
        this.warnFace(`turn 尾延后任务异常（已隔离）：${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  /**
   * 工具面请求边界对账（pi-3 件 A）：调装配根供应商（open-tools
   * reconcileExtraTools + tools 投影重取）——面有变换新 fullTools 并按当前
   * 车道重铺 context.tools（本请求组装即见）；未变（同引用）零动作。纯对话
   * 形（tools undefined 且供应商在）以供应商现值为准（undefined → 纯对话
   * 形保持——供应商只对有 extraTools 腿的装配注入，恒非 undefined 面）。
   */
  private refreshToolFace(): void {
    const provider = this.options.refreshToolFace;
    if (provider === undefined) return;
    const fresh = provider();
    if (fresh === this.lastFaceRef) return;
    this.lastFaceRef = fresh;
    this.fullTools = [...fresh];
    this.applyToolFace(this.faceWake);
  }

  /**
   * 模型请求失败钩子分派（03 §2.5 agent_request_error——批 E 发射腿）：
   * error settle 位每次失败恰发一次（重试后再错再发，attempt 递增；overflow
   * 桶照发——决策不消费在 runTurns 编舞位判）。**异常隔离律**（04 §3.3 条 7
   * ——与 context_transform fail-closed 显式分歧）：本钩子语义是咨询非关卡
   * （错误已发生、宿主缺省分层仍在场），管线失败/超时（plugin-context 5s
   * 竞速钟超时按管线失败传播——两层各司其职）warn 留痕 + 视为不表态；
   * fail-closed 上抛会让一个坏插件杀掉 auto-retry 自愈力。
   * 返回 undefined = 不表态（含无监听器直通形——EventDispatch 空 chain 原样返回）。
   */
  private async dispatchRequestError(
    bucket: ErrorBucket,
    assistant: AssistantMessage,
    attempt: number,
    maxAttempts: number,
  ): Promise<{ action: 'retry'; model?: string } | { action: 'stop' } | undefined> {
    // 归因预填（裁决六）：assistant 实录位在场才带（FX-4「缺席不带」同形）
    // ——provider 供插件 map 自家凭证；model 是「入侧归因预填」非决策（同键
    // 双职——消费判别律见下方快照对比，03 §2.5 B3 注）
    const prefilledModel = assistant.model;
    const input: AgentRequestErrorInput = {
      sessionId: this.session.sessionId,
      ...(assistant.errorMessage !== undefined ? { errorMessage: assistant.errorMessage } : {}),
      ...(assistant.errorCode !== undefined ? { errorCode: assistant.errorCode } : {}),
      ...(assistant.provider !== undefined ? { provider: assistant.provider } : {}),
      ...(prefilledModel !== undefined ? { model: prefilledModel } : {}),
      stopReason: assistant.stopReason,
      bucket,
      attempt,
      maxAttempts,
    };
    let out: AgentRequestErrorInput;
    try {
      out = await this.options.dispatch.waterfall<AgentRequestErrorInput>(AGENT_REQUEST_ERROR_EVENT, input);
    } catch (err) {
      this.warnFace(
        `agent_request_error 钩子管线失败（${err instanceof Error ? err.message : String(err)}）——视为不表态，走缺省分层`,
      );
      return undefined;
    }
    if (out.decision === 'stop') return { action: 'stop' };
    if (out.decision === 'retry') {
      // 裁决六：model 只做非空串校验——无效伴生键 warn 后按无 model 形重试
      // （decision 本身仍有效；非法模型名由下一流 fail-loud 自证，attempt 帽兜底）
      // B3 同键双职判别律（03 §2.5 / 04 §3.3 条 7 修笔 M1）：model 位还有入侧
      // 归因预填一职——handler 未覆写（值 === 驱动预填快照）按无 model 决策
      // 消费（重试沿用原模型；预填值是裸 provider 内模型 id，误当决策全形
      // 'provider/model' 消费会 resolveModel fail-loud 白烧 attempt）
      const untouched = out.model === prefilledModel;
      const model = !untouched && typeof out.model === 'string' && out.model !== '' ? out.model : undefined;
      if (!untouched && out.model !== undefined && model === undefined) {
        this.warnFace('agent_request_error 钩子 model 伴生键无效（非非空串）——按无 model 形重试');
      }
      return { action: 'retry', ...(model !== undefined ? { model } : {}) };
    }
    return undefined;
  }

  /**
   * 请求组装最后关口：信封快照（边界制）在此落账——快照取原始 systemPrompt
   * （04 §11 快照序钉死：先快照后注入，瞬态注入体不入快照不落日志）。
   * 环境披露段（04 §11 迁层定形——2026-09-11 cache 经济批 RP1）：五件文本块
   * 注入消息尾瞬态 UserMessage 族首位（原 systemPrompt 尾拼装废止——git 摘要/
   * 插件计数/日期三 volatile 件随自主运行日 commit/装载/跨日 churn 杀全部
   * 前缀缓存；瞬态层每请求重算、不落日志、随请求即弃；缺席/返回 null = 无披露）。
   * todo 回看注入（05 §1.1 跨 turn 每轮当前全表）：UserMessage 追加于消息
   * 尾——瞬态层（不进 timeline 活数组不落 durable，llmContext 每请求新建
   * 零累积）；空表不注入；fold 单源 = durable 日志可见事件（遮蔽感知），
   * 冷启动 resume 首请求同覆盖。
   */
  private readonly onTransformContext = async (context: LlmContext): Promise<LlmContext> => {
    // 请求关口总拍（05 §1.2——「模型可见即已记录」收口对拍）：本入口是每次
    // LLM 请求组装的唯一关口（stream.ts 组装序 convertToLlm → 此处），先对拍
    // 持久层再注入瞬态层——下方各注入段（插件段/披露段/瀑布尾注）注入于对拍
    // 之后，属规范既定豁免面不进 v1 射程
    this.assertTimelineReconstructable();
    const config = this.activeConfig;
    if (config !== undefined) {
      this.wiring.noteRequest({
        config: {
          model: config.model,
          ...(config.thinkingLevel !== undefined ? { thinkingLevel: config.thinkingLevel } : {}),
        },
        systemPrompt: context.systemPrompt ?? '',
        toolSchemas: context.tools ?? [],
      });
    }
    // 插件提示词段注入位（批 19a 消费腿——03 §2.5 注册即生效面）：每请求
    // 重取物化（段集动态；sessionId 透传 builder——每会话懒冻结类段消费，
    // cache 经济批 ca-2）；披露段已迁瞬态层，本段区 = systemPrompt 会话内
    // 恒定面的主体；空串/缺席 = 零段跳过
    const sections =
      this.options.pluginSections !== undefined ? this.options.pluginSections(this.session.sessionId) : '';
    let transformed: LlmContext = context;
    if (sections !== '') {
      transformed = {
        ...transformed,
        systemPrompt:
          context.systemPrompt !== undefined && context.systemPrompt !== ''
            ? `${context.systemPrompt}\n\n${sections}`
            : sections,
      };
    }
    // context_transform 瀑布派发（03 §2.4——LLM 请求组装最后关口的插件管线）：
    // 载荷消息批取拷贝（handler 就地改写不外溢变换前引用）；失败上抛携带
    // 变换前原批（审计保输入——管线失败语义沿链传播，驱动不加吞）。todo 快照
    // 注入位在瀑布之后恒最后（05 §1.1「todo 走瀑布最后」——注入序 diff →
    // recall → todo）
    // 提醒槽取清位上提瀑布之前（挖掘 19 轮 G-1）：瀑布 handler 抛错即整 run
    // 崩溃（管线失败沿链传播）——取清若在瀑布之后，抛错路径永不执行、暂存
    // 提醒残留到下个请求组装被陈旧注入（违「跨请求不残留」契约）。上提后
    // 组装失败的请求其暂存随栈丢弃（一次 pre_step 暂存对应一次请求组装，
    // 组装失败即弃——下个请求的提醒由其自身 pre_step 重新推送）
    const reminders = this.pendingReminders;
    const finishInstructionPending = this.pendingFinishInstruction;
    this.pendingReminders = [];
    this.pendingFinishInstruction = false;
    const preTransformMessages = transformed.messages;
    try {
      const payload: ContextTransformInput = {
        sessionId: this.session.sessionId,
        messages: [...preTransformMessages],
      };
      const out = await this.options.dispatch.waterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, payload);
      transformed = { ...transformed, messages: out.messages };
    } catch (err) {
      // 瀑布抛错导致本次请求未送达模型，重置注入态不沿用前次请求状态
      this.runFinishInstructionInjected = false;
      throw Object.assign(err instanceof Error ? err : new Error(String(err)), {
        originalMessages: [...preTransformMessages],
      });
    }
    // 披露段 + agent_pre_step 提醒 + 预算预警 + goal 轮间沉淀（批 #99 + 批 H
    // + cache 经济批 RP1）：同属请求组装瞬态层不落 durable；注入序定律（04
    // §5 H 注单源）= 披露段 → reminders → 预算预警 → goal 沉淀 → todo 恒
    // 最后（05 §1.1）。reminders 已于瀑布前取清（上提理由见取清位注）
    const transientTail: Message[] = [];
    // mid-convo 工具面通告注入位（pi-3 件 B——03 §2.8 换装时点通告通道，
    // 序位=瀑布后披露段前）：世代号推进时现算净差（上次送达面 vs 本次组装
    // 面——非简单转发代投差集，防会话面已经件 A 对账后的重复通告；shapeTools
    // 滤形/车道面口径自然诚实——净差按本会话真实送达面算）。净差空零注入
    // （消费闸）；静默面变（件 A 到达、无换代信号）不叙事只更新送达记录。
    // 首请求立位不注（模型初见全量——tools 参数直效即知）。后台唤醒轮
    // （faceWake 车道窄面）不消费不更新——窄面是车道语义非「移除」语义，
    // 通告与送达记录都只按前台面算（防把合批收窄谎报成工具移除）。
    if (!this.faceWake) {
      const currentTools = transformed.tools ?? [];
      const currentToolNames = new Set(currentTools.map((tool) => tool.name));
      const stackGeneration = this.options.toolFaceGeneration?.() ?? 0;
      if (this.deliveredToolNames === undefined) {
        this.deliveredToolNames = currentToolNames; // 首请求立位——初见不注
      } else if (stackGeneration !== this.noticedToolFaceGeneration) {
        const deliveredNames = this.deliveredToolNames; // 局部窄化（else 分支恒已立位）
        const addedTools = currentTools.filter((tool) => !deliveredNames.has(tool.name));
        const removedToolNames = [...deliveredNames].filter((name) => !currentToolNames.has(name));
        if (addedTools.length > 0 || removedToolNames.length > 0) {
          transformed = { ...transformed, toolFaceChange: { addedTools, removedToolNames } };
        }
      }
      this.noticedToolFaceGeneration = stackGeneration; // 消费即清（世代推进——净差空也消费）
      this.deliveredToolNames = currentToolNames; // 送达面换新（每请求——真实认知记录）
    }
    // 披露段注入位（04 §11 迁层定形）：消息尾瞬态族首位——瀑布之后注入。
    // 会话键携带（F2 披露第六件）：沙箱行 per-session fold 现值——本 driver
    // 所属会话的锚；闭包侧缺键消费 = boot 解析值（M2 fallback）
    const disclosure = this.options.environmentDisclosure?.(this.session.sessionId) ?? null;
    if (disclosure !== null) {
      transientTail.push({ role: 'user', content: disclosure, timestamp: Date.now() });
    }
    if (reminders.length > 0) {
      transientTail.push({ role: 'user', content: reminders.join('\n'), timestamp: Date.now() });
    }
    // 按本次实际发往模型的请求实情覆写注入状态（重试/多轮切换开关时准确反映产出末条回复那一拍）
    this.runFinishInstructionInjected = finishInstructionPending;
    // 预算预警注入（04 §5 三档软着陆——瞬态 UserMessage；分族判据 = origin
    // 会话级两判 + 当前 run 后台道声明位〔修复批 run 级后台性〕，装配位闭包
    // 铸造，本层只管注入位与序）
    const advisory = this.options.budgetAdvisory?.(this.runLaneValue) ?? null;
    if (advisory !== null) {
      transientTail.push({ role: 'user', content: advisory, timestamp: Date.now() });
    }
    const deposit = this.options.goalDeposit?.() ?? null;
    if (deposit !== null) {
      transientTail.push({ role: 'user', content: deposit, timestamp: Date.now() });
    }
    if (transientTail.length > 0) {
      transformed = { ...transformed, messages: [...transformed.messages, ...transientTail] };
    }
    // todo 快照注入位：null = 空表跳过（从未建表/用户已重置——不打扰上下文）
    // goal 段升格（03 §10.5）：goalScopeFor 供锚 → fold 边界升格 goal 生命周期
    // 段（user/message 不重置、跨续跑轮存活）；缺席 = run-scoped 现行为
    const goalScope = this.options.goalScopeFor?.(this.session.sessionId) ?? undefined;
    const snapshot = todoSnapshotMessage(this.session.events(), Date.now(), goalScope);
    if (snapshot === null) return transformed;
    return { ...transformed, messages: [...transformed.messages, snapshot] };
  };

  /**
   * run 存续期统一取件（loop 两取件点共用——steer 顶注 getSteeringMessages /
   * 自然停候选 followUp getFollowUpMessages）：消费位合批与唤醒预算执法都在
   * 此。唤醒批 → streak+1 + 收窄工具面；前台批保持现面（run 内纯前台批不
   * 复位 streak——复位只认前台 idle 起跑，用户在场才复位预算）。
   */
  private readonly consumeInRun = (): AgentMessage[] => {
    // 延后任务在途或已置位优雅刹停时禁止消费在队 steer/followUp，防非 toolUse turn 尾
    // getFollowUpMessages 抢在 prepareNextTurn/drainPostTurnTasks 前吃掉用户消息（MF-R2-2 / MF-R3-1）
    if (this.stopAfterPostTurnTask || this.pendingPostTurnTasks.length > 0) return [];
    // 优先无条件合批取出全部待投已批准计划，再接常规用户 steer（绝不被先到 steer 按 one-at-a-time 挤出实现轮）
    const plans = this.drainApprovedPlans();
    const { items, wakeTriggered } = this.consumeBatch({ skipWaiting: true });
    if (wakeTriggered) {
      this.wakeStreak += 1;
      this.applyToolFace(true);
    }
    return plans.length === 0 ? items.map((item) => item.message) : [...plans, ...items.map((item) => item.message)];
  };

  /**
   * 入口统一 kickoff（04 §4——lane 帽两段形，channels 消息语义批 m-2）：
   * ① **排队段（不计在飞）**——acquireRunSlot 在场先取位，帽满则挂起等位
   *   （宿主级 FIFO，闸件在 host/conversation-stack）；submit 回执 promise
   *   含排队等待（语义 = 起跑延迟，run 结算回执形不变）；排队期
   *   currentRun 未置位——busy 判据 / interrupt 回执 / 后续消息路由皆读
   *   已起跑形（冷读闸 M1 裁决「排队不计在飞」的执法位）。取位器缺席 =
   *   无帽渐进增强（直通零破口）。
   * ② **起跑段（launch）**——取位成功后进入：streak 记账 / 工具面定形 /
   *   lifecycle 起拍广播 / currentRun 咬合；run 终态（launch promise 结算）
   *   后 finally 释放位——「run 终态释放位」（04 §4）。
   * steer/inject 腿不经本闸：busy 腿入列搭车（routeMessage 直入 queue）、
   * 停摆腿 durable 落账（routeMessage 直落 inject）——两腿不产生新 run。
   */
  private kick(seeds: readonly AgentMessage[], wakeTriggered: boolean, backgroundLane: boolean): Promise<RunResult> {
    const gate = this.options.acquireRunSlot;
    // 缺席直通：零包装零排队（既有「busy 回执 === 在飞 run promise」引用恒等
    // 与「受理即已落账」同步段不破——渐进增强零破口含同步段）；同步段抛
    // （run 起档位取值坏词）同转拒绝——三路径（直通/快路/排队）崩溃投递形
    // 统一（排队腿 async 形天然拒绝）
    if (gate === undefined) {
      try {
        return this.launch(seeds, wakeTriggered, backgroundLane);
      } catch (err) {
        return Promise.reject(err);
      }
    }
    // 在场同步试位：帽内有位直通（tryAcquire 零微任务边界——受理回执时种子
    // 落账已完成，投影一致性同缺席形）；终态释放挂 settled 两路（run 回执
    // promise 引用不变——busy 恒等同律保持）
    const fast = gate.tryAcquire();
    if (fast !== undefined) {
      // 快路同步抛守卫（2026-09-17 会话档位切换面批——对抗验证 A2 真缺陷修复）：
      // launch 同步段可抛（首点 = run 起思考档位取值器 fold 坏词
      // THINKING_LEVEL_INVALID fail-loud；彼时 settled promise 尚未构造，
      // fast 回调永不挂上）——不守卫则快路在飞位泄漏累计，帽 16 下坏词会话
      // 提交 16 次即耗尽全宿主 run 帽（tsx 实证全宿主 run 排队死锁）。守卫 =
      // 还位 + 转拒绝 promise（回执拒绝路回流，不连坐会话恢复与 host）。
      // 排队腿无此缺口（acquire 后 launch 包 try/finally——:791 还位恒达）。
      try {
        const settled = this.launch(seeds, wakeTriggered, backgroundLane);
        void settled.then(fast, fast);
        return settled;
      } catch (err) {
        fast(); // 还位在先——同步抛位 settled 未构造，fast 永不挂上
        // 转拒绝 promise（非原样同步上抛）：run 起跑崩溃的既有回执语义 =
        // submit 回执拒绝路（driver.test 崩溃注入先例 rejects.toThrow 形；
        // 装配 submitText 的 fire-and-forget run.catch 面只接 rejection——
        // 同步上抛会穿回流面直达通道处理器）。
        return Promise.reject(err);
      }
    }
    // 排队段（不计在飞）：帽满挂起等位（宿主级 FIFO）；取位 promise 结算后
    // 才进起跑段——排队期 currentRun 未置位（冷读闸 M1 裁决执法位）
    return (async () => {
      const waitingEntry = { seeds: [...seeds], enteredAbortEpoch: this.queuedAbortEpoch };
      this.waitingKicks.add(waitingEntry);
      let release: () => void;
      try {
        release = await gate.acquire();
      } finally {
        // 离开等位段即移出台账（只覆盖真正等位段，不覆盖后续 launch 运行期）
        this.waitingKicks.delete(waitingEntry);
      }
      // —— 取位后重验四查（2026-09-10 三查 + 2026-12-04 第 ⓪ 查与纪元化）——
      // 等位期间宿主状态可能已迁移；取位结算不能盲信起跑前快照，重验后再起跑。
      // ⓪ 已撤空快速收口（2026-12-04 ACP 彻底收官批 B2）：等位期全部种子已被
      //   withdrawByDedupeKey 撤回 → 直接还位、零 persistSeedsAsInjected（不在 durable
      //   留已取消消息）、零 LLM、返 aborted 回执。
      if (waitingEntry.seeds.length === 0) {
        release();
        return { status: 'aborted' } satisfies RunResult;
      }
      // ① 停摆/中止重验：排队期 dismantle（finish/dispose/subagent 终态停摆
      //   同置 dismantledValue）或早于 abort() 入队（queuedAbortEpoch > enteredAbortEpoch）
      //   则零 LLM 收场：还位 + 剩余种子转 inject 落账（durable 真相在——保 watchdog /
      //   dismantle 语义不变）+ aborted 终态回执。
      if (this.dismantledValue || this.queuedAbortEpoch > waitingEntry.enteredAbortEpoch) {
        release();
        this.persistSeedsAsInjected(waitingEntry.seeds);
        return { status: 'aborted' } satisfies RunResult;
      }
      // ② 单 run 不变量重验（04 §4「帽下串行不合批」执法位）：另一排队 run
      //   已先取位起跑（currentRun 已置——真闸件 FIFO 连续移交两位时后者必
      //   见前者置位）则本批不起 run：剩余种子转 steer 入列（消费位 = 在飞 run
      //   取件点/尾声 drained 续跑）+ 搭车在飞 run 回执 + 立即还位（本单元
      //   不占帽——在飞 run 持自己的位）。
      if (this.currentRun !== undefined) {
        for (const seed of waitingEntry.seeds) {
          // 已批准计划种子保持走独立系统优先槽，绝不回灌普通用户队列（m-R3-1）
          if (isStandardMessage(seed) && seed.role === 'user' && seed.source === APPROVED_PLAN_INJECTION_SOURCE) {
            if (this.activeController === undefined) {
              // runTurns 已进 finally，直接按 inject 幂等保底落账并同步活数组
              const already =
                seed.dedupeKey !== undefined &&
                this.session
                  .events()
                  .some(
                    (e) =>
                      e.type === 'user/message' &&
                      (e.data as { dedupeKey?: unknown } | null)?.dedupeKey === seed.dedupeKey,
                  );
              if (!already) {
                this.wiring.appendInjectedUser(seed);
                this.syncTimelineFromLog();
              }
            } else if (
              seed.dedupeKey === undefined ||
              !this.pendingApprovedPlans.some((existing) => existing.dedupeKey === seed.dedupeKey)
            ) {
              this.pendingApprovedPlans.push(seed);
            }
          } else {
            this.enqueueSteer(
              seed,
              wakeTriggered ? { backgroundWake: true } : undefined, // 批次级折叠位统一透传（唤醒预算宁多记不漏记）
            );
          }
        }
        const ride = this.currentRun;
        release();
        return ride;
      }
      try {
        return await this.launch(waitingEntry.seeds, wakeTriggered, backgroundLane);
      } finally {
        // run 终态释放位（幂等保护在闸件——release() 双调安全）
        release();
      }
    })();
  }

  /**
   * 排队收场种子的 durable 承载（排队段零 LLM 收场配套——2026-09-10 复盘真
   * 缺口修复）：逐条转 inject 落账保住 durable 真相。种子调用源单源
   * routeMessage/deliverControl（全 UserMessage）；非 user 形不可达——防御
   * 丢弃并 warn 报备（不静默）。
   */
  private persistSeedsAsInjected(seeds: readonly AgentMessage[]): void {
    for (const seed of seeds) {
      if (isStandardMessage(seed) && seed.role === 'user') {
        this.wiring.appendInjectedUser(seed);
      } else {
        this.warnFace(
          `排队收场种子非用户消息（role=${String((seed as { role?: unknown }).role)}）——durable 无承载位，丢弃报备`,
        );
      }
    }
  }

  /**
   * 起跑段（lane 取位后——原 kickoff 体）：streak 记账（04 §4 批消费位：
   * 唤醒起跑 +1、前台起跑归零——用户在场即复位预算）；工具面随之定形——
   * 唤醒 run 收窄、前台全量；登记在飞 promise、结算链第一拍清位（调用方
   * await 的就是清理后的 promise——resolved 后 running 必已归 false，无
   * 观察窗口）。
   */
  private launch(seeds: readonly AgentMessage[], wakeTriggered: boolean, backgroundLane: boolean): Promise<RunResult> {
    if (wakeTriggered) this.wakeStreak += 1;
    else this.wakeStreak = 0;
    // 后台道声明位随起跑置位（04 §5 run 级后台性——本 run 存续期请求组装的
    // 预警分族判据；结算链清位防跨 run 残留）
    this.runLaneValue = backgroundLane;
    // 模型活读钉定（07 §4.1 R5）：run 起跑现取一次（取值器形支持 run 间
    // 换档即生效）；在飞 run 全程用本钉定值——不中途换模型
    this.runModelValue = typeof this.modelSource === 'function' ? this.modelSource() : this.modelSource;
    // 思考档位活读钉定（2026-09-17 会话档位切换面批 F1——modelSource 同构）：
    // run 起跑现取一次（装配位闭包 = fold(sessionId) 现值 ?? 栈基线）；04 §5
    // 「run 内不可变」律——在飞 run 期切档事件只改 fold 现值，本钉定值不动
    // （消费 = 下一 run 起跑）。取值器抛 THINKING_LEVEL_INVALID（fold 坏词）
    // 在此位自然上抛：经 submit promise → 装配 catch → channels 回执面回流，
    // 不连坐会话恢复与 host（构造期零求值律的代价收敛位）
    this.runThinkingValue = typeof this.thinkingSource === 'function' ? this.thinkingSource() : this.thinkingSource;
    this.applyToolFace(wakeTriggered);
    // 记账窗锚（04 §5——批 #99）：settle 时窗扫 [seqAtLaunch, settle) 的
    // assistant/message 计数；捕获位在种子落账前（seeds 的 user/message 不入窗）
    const eventsBefore = this.session.events();
    const seqAtLaunch = eventsBefore.length > 0 ? eventsBefore[eventsBefore.length - 1]!.seq : 0;
    // session/lifecycle 起拍广播（04 §6 e-2——fire-and-forget：活体投影不阻塞
    // run 起跑；监听异常经 dispatch 隔离上报不回传）
    void this.options.dispatch.emit(SESSION_LIFECYCLE_EVENT, {
      sessionId: this.session.sessionId,
      phase: 'run-started',
      ...(wakeTriggered ? { wake: true } : {}),
    } satisfies SessionLifecycleEvent);
    const inner = this.runTurns(seeds);
    const settled: Promise<RunResult> = inner.then(
      (result) => {
        if (this.currentRun === settled) this.currentRun = undefined;
        this.runLaneValue = false; // 车道随 run 结算清位（单 run 不变量下无跨 run 竞态）
        this.runModelValue = undefined; // 模型钉定随 run 结算清位（run 级内存载体——防跨 run 陈值泄漏）
        this.runThinkingValue = undefined; // 思考档位钉定同清（run 级内存载体——防跨 run 陈值泄漏）
        this.noteRunSettled(seeds, seqAtLaunch, backgroundLane, result.status);
        return result;
      },
      (error: unknown) => {
        if (this.currentRun === settled) this.currentRun = undefined;
        this.runLaneValue = false;
        this.runModelValue = undefined; // 崩溃路径同清（下一次 launch 现取新钉定）
        this.runThinkingValue = undefined; // 崩溃路径同清
        this.pendingReminders = []; // 崩溃路径同清（挖掘 19 轮 G-1——纵深防御：组装位取清上提已治本，本位兜 pre_step 暂存后 run 未及组装即崩溃的窄窗，防跨 run 陈值泄漏）
        this.noteRunSettled(seeds, seqAtLaunch, backgroundLane); // 崩溃路径——status 缺席不虚构
        throw error;
      },
    );
    this.currentRun = settled;
    return settled;
  }

  /**
   * run 结算记账腿（04 §5 双轨第一腿——批 #99 三入口统一：TUI/webui/issue/
   * run CLI 全经 launch，一处嵌钩全入口覆盖）：窗扫 durable assistant/message
   * 计数 + 种子归因单源（kind 判据——'user'/'channel:*' 真人入口 true、
   * 'schedule' tick 源机器轮 false）。嵌于 settled 链内分支（回执 promise 引用
   * 恒等律不破）；钩体自防炸（记账失败 warn 不改写 run 终态）。
   */
  private noteRunSettled(
    seeds: readonly AgentMessage[],
    seqAtLaunch: number,
    backgroundLane: boolean,
    status?: RunResult['status'],
  ): void {
    if (this.options.onRunSettled === undefined) return;
    try {
      let assistantMessages = 0;
      for (const event of this.session.events()) {
        if (event.seq > seqAtLaunch && event.type === 'assistant/message') assistantMessages += 1;
      }
      const userInitiated = seeds.some((message) => {
        if (!isStandardMessage(message) || message.role !== 'user') return false;
        // 「用户在场」判据 = 归因 kind（user / channel:* 真人入口）——schedule/
        // budget-extended/subagent-* 机器注入位 treatedAsUser 虽 true（投影同视
        // 用户话语——05 §3.1）但不算用户在场（04 §5 唤醒预算复位语义：机器
        // 轮不复位）
        const parsed = parseEventSource(message.source ?? 'user');
        return parsed.kind === 'user' || parsed.kind === 'channel';
      });
      this.options.onRunSettled({
        sessionId: this.session.sessionId,
        assistantMessages,
        seqFromLaunch: seqAtLaunch,
        backgroundLane,
        userInitiated,
        ...(status !== undefined ? { status } : {}),
      } satisfies RunSettledReceipt);
    } catch (err) {
      this.warnFace(
        `run 结算记账失败（onRunSettled 自防炸——run 终态不受累）：${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * runTurns 本体（04 §3.3 重试循环宿主）：一次调用 = 「起跑 + 若干次重试续入 +
   * 搁浅件续跑」的完整编舞。attempt 计数生命周期 = 本调用（进入即零）；
   * transient 与 overflow 名额各自独立分账（04 §3.4 1/1）。
   */
  private async runTurns(initialSeeds: readonly AgentMessage[]): Promise<RunResult> {
    const controller = new AbortController();
    this.activeController = controller;
    const retry = this.options.retry ?? DEFAULT_RETRY_POLICY;
    let transientAttempt = 0;
    let overflowAttempt = 0;
    // auth 刷新重试 1/1 独立分账（04 §3.3 条 8——overflow 腿同形）：不占
    // transient 名额、不被 transient 占；跨 runTurns 重获（计数生命周期 =
    // 本调用——token 可再被撤销，且刷新侧三振账持续收敛）
    let authRefreshAttempt = 0;
    // 最后生效续入腿归因（04 §3.3 条 7 F6 落码批归因定形——挖掘 33 轮 [P3]）：
    // 达帽块 exhausted 落账按此分档——粗形「bucket 谓词 + transientAttempt
    // 兜底落 hook/hook」有两误（宿主腿燃尽终错异桶误归钩子 / 刷新腿燃尽被
    // transient 账面遮蔽落不出 auth-refresh）。四态各腿成功续入时置位。
    let lastContinuation: 'transient-host' | 'transient-hook' | 'overflow' | 'auth-refresh' | undefined;
    /** 终态结算值（finally 面的消费位——onRunSettled 订阅回调载荷） */
    let settled: RunResult | undefined;
    /**
     * failed 持有旗（04 §3.3 条 3 批注 + 2026-12-03 落码冷读二轮勘正——观测式）：见 `agent_end(failed)`
     * 经发射位即置位，本调用内每经统一发射位发出任一 `retry_wait_end` 即清位。finally 内仅当旗仍置位
     * 才补发 `retry_wait_end {exhausted}`——重试编排段抛错、或 `agent_end(failed)` 自身的 durable 腿
     * 抛错（enterRun 不返回）跳进 finally 时，「failed 后必随发收口信号」同样恒成立（TUI / webui
     * ⚠ 持有档与 ACP 挂起桶不再永悬）。completed / aborted / 已发任一收口信号各路径旗为 false，
     * 零动作、绝不重复发射。
     */
    let failureHeld = false;
    /**
     * 在途段旗（04 §3.3 2026-12-03 崩溃逃逸通则化批注 + 落码冷读二轮勘正——观测式）：见 `agent_start`
     * 经发射位置位、见 `agent_end` 清位——不以 enterRun 进入 / 返回位（种子落账先于 `agent_start`
     * 抛错的形不产孤儿终态）。finally 内仍置位 = `agent_start` 已外推而 `agent_end` 缺位——enterRun
     * 抛错逃逸（首段、或 `retry_wait_end {resumed}` 之后续入段：钩子瀑布抛错 / StreamFn 违约同步抛 /
     * 写链熔断后的落账即抛等）。此时消费端（TUI / webui 忙态、ACP 挂起桶）收不到任何终态——finally
     * 补发 `agent_end(failed)` 再补收口信号，使「agent_start 之后必有终态揭示」在崩溃路径上恒成立。
     */
    let segmentOpen = false;
    /** 崩溃原因捕获位（catch 记录后原样重抛——finally 补发 agent_end(failed) 的 errorMessage 供源） */
    let crashError: unknown;
    /** 段边界观测（两旗的置位 / 清位单源——经 enterRun 内置观测位到达） */
    const observeSegmentEvent = (event: AgentEvent): void => {
      if (event.type === 'agent_start') segmentOpen = true;
      else if (event.type === 'agent_end') {
        segmentOpen = false;
        failureHeld = event.status === 'failed';
      }
    };
    this.segmentObserver = observeSegmentEvent;
    /** 重试收口信号统一发射位（runTurns 内全部 retry_wait_end 发射经此——清持有旗单源） */
    const closeRetry = (outcome: 'resumed' | 'aborted' | 'exhausted'): void => {
      failureHeld = false;
      this.onLiveEvent({ type: 'retry_wait_end', outcome });
    };
    // runTurns 起点墙钟（agent_end durationMs 供源——重试续入不重置，run 累计口径）
    this.runTurnsStartedAt = Date.now();
    // finish gate 本轮窗口锚与注入旗标复位（空会话记 -1 使首条 seq=0 入窗）
    const eventsAtRunStart = this.session.events();
    this.runFinishSeqAtLaunch = eventsAtRunStart.length > 0 ? eventsAtRunStart[eventsAtRunStart.length - 1]!.seq : -1;
    this.runFinishInstructionInjected = false;
    this.pendingFinishInstruction = false;
    this.pendingReminders = [];
    this.pendingPostTurnTasks = [];
    this.stopAfterPostTurnTask = false;
    try {
      // 入口重播种：对齐投影（上次失败收场可能已遮蔽尾部——镜像先重建再起跑）
      this.context.messages = this.reseededTimeline();
      let result = await this.enterRun(initialSeeds, controller.signal);
      while (true) {
        if (result.status === 'failed') {
          // 持有旗已由 agent_end(failed) 的观测置位（本分支各退出路径必经 closeRetry 清位；
          // 中途抛错则由 finally 补发）
          // 入段判定单源 failedSettleTarget（甲 F1 / 乙 N1 裁读法甲）：非 overflow 的 length
          // 终值不进本段 settle 的任何落账——取「整段不进」形（等价修前控制流：lastError
          // Assistant 不认 length → assistant 恒 undefined、零 llm/retry），而非只给下方
          // 「达帽 / 不可重试」归因块加门：修前同 runTurns 内已有 transient / 钩子 / 溢出续入
          // 账面时，续入段以非 overflow 的 length 收场会落到归因块、给账面追加一条 exhausted
          // ——越过「维持修前收场」；整段不进后本段日后新增任何腿都不会再漏到本形
          const target = this.failedSettleTarget();
          if (target !== undefined) {
            const { assistant, bucket } = target;
            // length 终值只开溢出腿（04 §3.5 批注【批 C·③】主控裁定注读法甲）：判桶仅问
            // overflow——不入 transient 腿、不派发 agent_request_error 钩子（§3.3 条 7 射界
            // 维持「assistant error 在场」）、不走凭证刷新腿；非 overflow 的 length 不进本段
            // （见 failedSettleTarget——length → failed 映射不变）。此处为 true 时 bucket 恒 overflow
            const lengthTerminal = assistant.stopReason === 'length';
            // —— agent_request_error 钩子（04 §3.3 条 7——批 E）：判桶后、腿分派前 ——
            // 每次失败恰发一次（重试后再错再发，attempt 递增）；overflow 桶照发
            // 可读载荷（观测面）但 decision 一律不消费——溢出自愈归 §3.4 专腿
            const hook = lengthTerminal
              ? undefined
              : await this.dispatchRequestError(bucket, assistant, transientAttempt, retry.maxRetries);
            const effective = bucket === 'overflow' ? undefined : hook;
            // 钩子 stop：插件明示终止——exhausted 收口（reason hook-stop，attempt
            // 照实可 0——首错即止非达帽形；不受帽限：帽防无限重试不防终止）
            if (effective?.action === 'stop') {
              this.appendExhausted(
                'hook-stop',
                transientAttempt,
                retry.maxRetries,
                'hook-stop',
                assistant.errorMessage,
              );
              // 终态揭示信号（E-1——可无配对 start）：消费端把 agent_end(failed)
              // 的 ⚠ 持有档翻终态红 ✗
              closeRetry('exhausted');
              break;
            }
            const hookRetry = effective?.action === 'retry';
            // —— transient 腿（04 §3.3）+ 钩子 retry 腿（条 7：不限桶，attempt
            //    并 transient 分账 + retry.enabled 总闸同判）。length 终值已在本段入口
            //    整体挡在外面（failedSettleTarget——判 overflow 的 length 只走溢出腿、
            //    非 overflow 的 length 整段不进），本腿不再设门（码面冷读甲路收尾确认
            //    C1：段内门是不可达防御位——执法位在入口单点）
            if ((bucket === 'transient' || hookRetry) && retry.enabled && transientAttempt < retry.maxRetries) {
              transientAttempt += 1;
              const delayMs = retryDelay(retry, transientAttempt);
              this.occludeFailedTail(
                hookRetry ? 'hook' : 'transient',
                transientAttempt,
                retry.maxRetries,
                delayMs,
                hookRetry ? 'hook' : 'host',
              );
              // 归因置位（F6 落码批）：本腿续入成功语境——宿主腿/钩子腿分档
              lastContinuation = hookRetry ? 'transient-hook' : 'transient-host';
              // 钩子换档（裁决六）：非空串 model 生效——重试起新流即新模型
              // （error settle 是流终态，「在飞 run 不中途换」不破）；非法模型名
              // 由下一流 fail-loud 自证、attempt 帽兜底——错误自证非静默回落
              if (hookRetry && effective?.model !== undefined) this.runModelValue = effective.model;
              this.context.messages = this.reseededTimeline();
              // 重试探针窗开（04 §3.3 seam——退避等待期可见；心跳载荷唯一线面出口）
              const nextAt = Date.now() + delayMs;
              this.retryProbeValue = {
                attempt: transientAttempt,
                maxAttempts: retry.maxRetries,
                nextAt,
              };
              // 重试退避窗开活体事件（04 §2 E-1——attempt/maxAttempts/nextAt 与
              // 探针同源同刻；nextAt 绝对时刻律：倒计时消费端本地钟渲染）
              this.onLiveEvent({
                type: 'retry_wait_start',
                attempt: transientAttempt,
                maxAttempts: retry.maxRetries,
                nextAt,
              });
              if (!(await abortableSleep(delayMs, controller.signal))) {
                // 退避中被取消：phase=aborted 落账；run 终态保持已结算的 failed
                this.session.append('llm/retry', {
                  attempt: transientAttempt,
                  maxAttempts: retry.maxRetries,
                  delayMs,
                  phase: 'aborted',
                });
                // 退避窗内被打断（E-1）——aborted 收口信号（消费端把 ⚠ 持有档翻终态）
                closeRetry('aborted');
                break;
              }
              // 窗关：续入即新流（探针蒸发；E-1 活体窗关事件随后发射）
              this.retryProbeValue = undefined;
              // 退避窗关活体事件（E-1——resumed：续入即新 agent_start，消费端清
              // 重试态恢复常规忙态呈现）
              closeRetry('resumed');
              result = await this.enterRun([], controller.signal);
              continue;
            }
            // —— overflow 腿（04 §3.4：1/1 独立分账；注入缺席 = 直接终态零事件）——
            if (bucket === 'overflow' && this.options.compactForOverflow !== undefined && overflowAttempt < 1) {
              overflowAttempt += 1;
              const delayMs = retryDelay(retry, overflowAttempt);
              this.occludeFailedTail('overflow', overflowAttempt, retry.maxRetries, delayMs);
              const outcome = await this.options.compactForOverflow(this.session);
              if (outcome === 'compacted') {
                // 归因置位（F6 落码批）：溢出 compacted 续入语境
                lastContinuation = 'overflow';
                this.context.messages = this.reseededTimeline();
                // 续入发孤儿 resumed（04 §3.4 尾注——第七轮深扫批）：本腿无退避窗
                // 零 start 配对，但续入仍须让消费端置 retryContinuation——否则续入
                // agent_start 走 fresh-run 分诊，run 级账（用量/速度分母/重试计数/
                // 种子时戳）在 run 未终结（04 §3.3 条 3）时被静默清零，07 件 12
                // 「failed 后必随发」保证句亦被字面违反。裸形对齐 transient 腿续入
                // 发射位（缺省不带 attempt/maxAttempts——孤儿形信息更少是诚实形）；
                // durable 面已为本续入落 request/header reason='resume'——live 面
                // 补发系两面同步非新语义；孤儿形先例 = 本腿终态 end{exhausted}
                closeRetry('resumed');
                result = await this.enterRun([], controller.signal);
                continue;
              }
              // nothing（区间不足压无可压）/ failed（摘要通道失败）——续入必再溢出，诚实报败；
              // rescue 结构位随行（批 C·⑤——态④回执的供数位，呈现半边在批 D）
              this.appendExhausted('overflow', overflowAttempt, retry.maxRetries, outcome, undefined, undefined, {
                rescue: outcome,
              });
              // 终态揭示信号（E-1——overflow 腿无退避窗零 start 配对）
              closeRetry('exhausted');
              break;
            }
            // —— 宿主凭证刷新联动腿（04 §3.3 条 8——B3 批裁决一/五/七）：插
            //    overflow 腿之后、达帽/终态块之前（auth 通常 non-retryable 桶
            //    → transient/overflow 两腿自然跳过；腿序 = 钩子 → 宿主刷新 →
            //    终态）。判据四面：seam 注入在场（缺席 = 整腿短路零行为变）
            //    × retry.enabled 总闸（批 E F5 同律——用户显式禁重试不被任何
            //    自动重试腿绕过）× 钩子未表态（hook === undefined——钩子已
            //    表态 retry/stop 则宿主腿不叠动作；M2 落空形〔钩子 retry 且
            //    transient 帽满〕同视同已表态走条 7 既有 exhausted 'hook'
            //    收口；钩子管线失败返回 undefined 失联不丢自愈力）×
            //    authFamily 判中 + provider 归因在场（实录位缺席无法定位
            //    刷新对象——fail-closed 跳过）。1/1 分账帽在判据内 ——；length 终值
            //    整腿短路（只开溢出腿——宿主合成的截断文案不进 auth 族判定）
            const seam = this.options.authRefresh;
            if (
              seam !== undefined &&
              !lengthTerminal &&
              retry.enabled &&
              hook === undefined &&
              authRefreshAttempt < 1 &&
              assistant.provider !== undefined &&
              seam.authFamily(errorTextOf(assistant), assistant.errorCode)
            ) {
              const provider = assistant.provider;
              const outcome = await seam.refreshNow(provider);
              if (outcome.status === 'refreshed') {
                // 刷新成功：续入重试——与 transient 腿同编舞（裁决七）：
                // 遮蔽 + 退避单源复用（不开放 backoff 改写）+ 重播种 + 起新流
                authRefreshAttempt += 1;
                // 归因置位（F6 落码批）：刷新腿续入语境——M3 燃尽归此档
                lastContinuation = 'auth-refresh';
                const delayMs = retryDelay(retry, authRefreshAttempt);
                this.occludeFailedTail('auth-refresh', authRefreshAttempt, retry.maxRetries, delayMs, 'host');
                this.context.messages = this.reseededTimeline();
                // 重试探针窗开（04 §3.3 seam——退避等待期可见）
                const authNextAt = Date.now() + delayMs;
                this.retryProbeValue = {
                  attempt: authRefreshAttempt,
                  maxAttempts: retry.maxRetries,
                  nextAt: authNextAt,
                };
                // 退避窗开活体事件（E-1——与 transient 腿同编舞，探针同源同刻）
                this.onLiveEvent({
                  type: 'retry_wait_start',
                  attempt: authRefreshAttempt,
                  maxAttempts: retry.maxRetries,
                  nextAt: authNextAt,
                });
                if (!(await abortableSleep(delayMs, controller.signal))) {
                  // 退避中被取消：phase=aborted 落账（reason 'auth-refresh' ——
                  // 审计面区分中断归属腿）；run 终态保持已结算的 failed
                  this.session.append('llm/retry', {
                    attempt: authRefreshAttempt,
                    maxAttempts: retry.maxRetries,
                    delayMs,
                    phase: 'aborted',
                    reason: 'auth-refresh',
                    decidedBy: 'host',
                  });
                  // 退避窗内被打断（E-1）——aborted 收口信号
                  closeRetry('aborted');
                  break;
                }
                // 窗关：续入即新流（供血面逐请求现取——刷新后新值结构性到位）
                this.retryProbeValue = undefined;
                // 退避窗关活体事件（E-1——resumed：续入即新 agent_start）
                closeRetry('resumed');
                result = await this.enterRun([], controller.signal);
                continue;
              }
              // 非 refreshed 结局一律不重试不落 llm/retry（「quota/auth 零重试
              // 零事件」律——无重试行为发生；durable 痕在链侧行内 failures
              // 计数与 credentials/changed 词）+ notify 产品级指路（fail-closed
              // 响亮非静默空转；M4 转换位去重归装配位闭包——驱动只递归因结局）
              seam.notify({ provider, outcome });
            }
            // —— 达帽 / 不可重试：只在确有重试账面时落 exhausted (quota/auth 零重试零事件)——
            // 归因单源 = 最后生效续入腿（04 §3.3 条 7 F6 落码批归因定形——挖掘
            // 33 轮 [P3]）：修前「bucket 谓词 + transientAttempt 兜底一律落
            // hook/hook」两误——宿主腿燃尽终错异桶误归钩子；刷新腿燃尽被
            // transient 账面遮蔽（条 8 M3 落不出）。分派序五档：
            // 〔a〕终错溢出+overflow 有账 → overflow；
            // 〔b〕最后续入腿 auth-refresh → auth-refresh/host（M3 兑现）；
            // 〔c〕transient-hook → hook/hook（F6 正身+条 8 M2 落空形统一）；
            // 〔d〕transient 分账兜底 → transient/host（宿主语境，含原分支一）；
            // 〔e〕overflow 分账兜底 → overflow（compacted 续入后终错异桶的
            //      零落账形——「防零 exhausted 落账」精神覆盖）。
            if (bucket === 'overflow' && overflowAttempt > 0) {
              // 压缩成功续入后再次溢出（溢出腿终态第三形）——rescue:insufficient（批 C·⑤）；
              // errorMessage = 再溢出的 provider 原文（态④原因句供数位）
              this.appendExhausted(
                'overflow',
                overflowAttempt,
                retry.maxRetries,
                'exhausted',
                assistant.errorMessage,
                undefined,
                {
                  rescue: 'insufficient',
                },
              );
            } else if (lastContinuation === 'auth-refresh') {
              this.appendExhausted(
                'auth-refresh',
                authRefreshAttempt,
                retry.maxRetries,
                'exhausted',
                assistant.errorMessage,
                'host',
              );
            } else if (lastContinuation === 'transient-hook') {
              // 钩子救回 non-retryable/quota 桶达帽（裁决七扩形）：燃尽即落
              // exhausted（reason hook）——防钩子救回路径零落账（durable 红线）；
              // M2 落空形（钩子 retry 表态帽满）最后生效腿同此档统一归因
              this.appendExhausted(
                'hook',
                transientAttempt,
                retry.maxRetries,
                'exhausted',
                assistant.errorMessage,
                'hook',
              );
            } else if (transientAttempt > 0) {
              // 宿主 transient 分账燃尽（终错桶=transient 原分支一形 + 终错翻
              // 异桶形）——归宿主语境，不因终错桶翻转变归因
              this.appendExhausted(
                'transient',
                transientAttempt,
                retry.maxRetries,
                'exhausted',
                assistant.errorMessage,
                'host',
              );
            } else if (overflowAttempt > 0) {
              // 归因形〔e〕：压缩成功续入后以异桶终错——reason 表归因非败因，不携 rescue
              // （05 §1.1 主控补充注——读侧缺位即「非三形」，态④按原文呈现）
              this.appendExhausted('overflow', overflowAttempt, retry.maxRetries, 'exhausted', assistant.errorMessage);
            }
          }
          // 终态揭示信号（E-1——达帽燃尽/不可重试首败/刷新腿非 refreshed 收口
          // 共用此 break；可无配对 start：非重试首败全程零退避窗）。消费端据
          // 此把 agent_end(failed) 的 ⚠ 持有档翻终态红 ✗——驱动侧保证 failed
          // 终态后必随发一个收口信号（本处或 aborted/exhausted 各专属位）。
          closeRetry('exhausted');
          break;
        }
        // 非 failed 收场：completed 且队列有搁浅件（break 时未消费）→ 作种子续跑；
        // aborted 不续（用户叫停语义——取消模型 11d 正式收口）。空消费防御：
        // 搁浅件全被预算拒收时不续跑（startRun([]) 会触发无新消息的 LLM 调用）
        if (result.status !== 'completed') break;
        // 兜底排空：若 runLoop 在 prepareNextTurn 前因 terminate/shouldStopAfterTurn/stop 提前收场，
        // 仍在此闭合边界排空延后任务（如 ExitPlanMode 批准溢出压缩 + steer 入列）
        if (this.pendingPostTurnTasks.length > 0) {
          await this.drainPostTurnTasks();
        }
        if (this.stopAfterPostTurnTask) {
          this.stopAfterPostTurnTask = false;
          break;
        }
        const drained = this.continueConsumption();
        if (drained.length === 0) break;
        result = await this.enterRun(drained, controller.signal);
      }
      settled = result;
      return result;
    } catch (err) {
      crashError = err; // 原样重抛——只留崩溃原因供 finally 补发位取用
      throw err;
    } finally {
      this.segmentObserver = undefined; // 段边界观测位摘除（runTurns 收口）
      if (this.activeController === controller) this.activeController = undefined;
      // 探针随 run 收口蒸发（防御位——aborted/exhausted 各 break 路不悬空）
      this.retryProbeValue = undefined;
      // 崩溃逃逸通则化（04 §3.3 2026-12-03 批注）：agent_start 已外推而 agent_end 缺位（enterRun
      // 抛错逃逸）——补偿发射位补发 agent_end(failed) 携崩溃原因（durable 腿的 turn 安全网尽力而为：
      // 崩溃时悬开的 turn 当场闭合，写链熔断形下抛错只告警；活体腿无条件发出），再置持有旗交下方
      // 补发位发终态揭示信号。置位于起点墙钟清空与审批收口之前：durationMs 供源仍在、补发不依赖
      // 后续清理不抛
      if (segmentOpen) {
        segmentOpen = false;
        this.emitCompensation({
          type: 'agent_end',
          status: 'failed',
          errorMessage: `对话意外中断：${crashError instanceof Error ? crashError.message : String(crashError)}`,
        });
        failureHeld = true;
      }
      // 崩溃路径兜底收口（04 §3.3 条 3 2026-12-03 批注）：failed 之后、收口信号之前的重试编排段
      // 抛错进 finally——持有旗仍置位即补发终态揭示信号（消费端把 ⚠ 持有档翻终态）
      if (failureHeld) {
        failureHeld = false;
        this.emitCompensation({ type: 'retry_wait_end', outcome: 'exhausted' });
      }
      // 起点墙钟随 run 收口清空（后续散点 agent_end 不再补 durationMs）
      this.runTurnsStartedAt = null;
      this.runFinishSeqAtLaunch = null;
      this.runFinishInstructionInjected = false;
      this.pendingFinishInstruction = false;
      this.pendingReminders = [];
      // 非 completed 收场留下的未排空延后任务：显式触发 onDiscard 留痕，绝不静默蒸发批准操作
      if (this.pendingPostTurnTasks.length > 0) {
        const discardReason: 'aborted' | 'failed' = settled?.status === 'aborted' ? 'aborted' : 'failed';
        const dropped = this.pendingPostTurnTasks;
        this.pendingPostTurnTasks = [];
        for (const entry of dropped) {
          try {
            entry.onDiscard?.(discardReason);
          } catch (err) {
            this.warnFace(`turn 尾延后任务丢弃回调异常（已隔离）：${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }
      this.stopAfterPostTurnTask = false;
      // 若在飞 run 在消费前中止/失败/崩退导致已批准计划仍滞留优先槽，于此处闭合边界按 inject 语义幂等保底落 durable
      try {
        this.persistPendingApprovedPlans();
      } catch (err) {
        this.warnFace(`待投已批准计划保底落账失败：${err instanceof Error ? err.message : String(err)}`);
      }
      // run 终态 = 结算边界（04 §3）：审批对收口（04 §9 turn 界闭合——未决
      // ask 统一 unavailable；run 打断的在身 ask 已由 signal 链先收 cancel）
      this.options.settleApprovals?.();
      // onRunSettled 终态回调（宿主装配缝——AgentLoopConfig 注入位、非插件
      // 面词汇——03 §2.2:188 定谳〔ctx.agent 命名空间无此成员，消费 = 宿主
      // 装配侧/core 件经 ctx.get('agent') 服务目录〕；非总线词汇，与审批
      // 收口同界；异常/上抛路径无终态即零回调）
      if (settled !== undefined) {
        notifyRunSettled(this.options.scope, { result: settled, sessionId: this.session.sessionId });
      }
      // session/lifecycle 终态拍广播（04 §6 e-2——finally 面恒发：崩溃路径也
      // 收口〔只报 phase 不虚构终值〕；与 onRunSettled 同界但语义分立——彼系
      // 宿主装配缝终态回调携 RunResult 本体（03 §2.2:188）、此系活体投影
      // 零结果引用）
      void this.options.dispatch.emit(SESSION_LIFECYCLE_EVENT, {
        sessionId: this.session.sessionId,
        phase: 'run-settled',
        ...(settled !== undefined ? { status: settled.status } : {}),
      } satisfies SessionLifecycleEvent);
    }
  }

  /** 单次入口 startRun（seeds 空数组 = 纯续入——04 §2 入口两式） */
  /**
   * 单次入口 startRun（seeds 空数组 = 纯续入——04 §2 入口两式）。loop 的全部活体事件先过段边界
   * 观测位、再进常规发射位（观测先于发射：发射位 durable 腿抛错时「该事件已由 loop 外推」的事实
   * 不丢）——runTurns 的全部续入段调用点共用此入口，段旗的置清因此是结构性的。
   */
  private async enterRun(seeds: readonly AgentMessage[], signal: AbortSignal): Promise<RunResult> {
    const observer = this.segmentObserver;
    const config: AgentLoopConfig = {
      ...this.baseConfig,
      signal,
      ...(observer !== undefined
        ? {
            onEvent: (event: AgentEvent): void => {
              observer(event);
              this.onLiveEvent(event);
            },
          }
        : {}),
      // 模型钉定覆盖（07 §4.1 R5 模型循环数据路）：launch 已按 run 起跑现取
      // 钉入 runModelValue——本 run 全程（含重试续入/搁浅续跑的再入）用同一
      // 钉定值（在飞 run 不中途换模型）；run 间换档由下一次 launch 现取生效。
      // 缺席位零覆盖（run 外无 enterRun——构造期基座缺省仅防御性在位）。
      ...(this.runModelValue !== undefined ? { model: this.runModelValue } : {}),
      // 思考档位钉定覆盖（2026-09-17 会话档位切换面批 F1——model 覆盖同构）：
      // launch 已按 run 起跑现取钉入 runThinkingValue（fold 现值 ?? 栈基线）
      // ——04 §5「run 内不可变」律，run 期切档事件不改本值；缺席位零覆盖
      // （getter 形 baseConfig 构造期缺席 + runThinkingValue undefined =
      // llm 层走 provider 缺省——缺席档零注入语义）。
      ...(this.runThinkingValue !== undefined ? { thinkingLevel: this.runThinkingValue } : {}),
    };
    this.activeConfig = config;
    try {
      return await startRun(this.context, config, [...seeds]);
    } finally {
      if (this.activeConfig === config) this.activeConfig = undefined;
    }
  }

  /**
   * 消费位合批（04 §4 合批规则单源）：首件唤醒位 → 唤醒批取全量（合批窗口
   * ——后续件不辨唤醒/前台全部并入）；首件前台位 → one-at-a-time 取一件。
   * 预算执法：超帽唤醒件在此拒收过滤（warn 不静默）——kept 空时调用方各自
   * 空消费防御（followUp 空即收 / 续跑段不起空 run）。
   * @param options.skipWaiting true = 在飞 run 取件集滤除候跑件（候跑位件
   * 留队候 run 终态种子批——idle 起跑消费位不滤〔搁浅候跑件随下次 idle
   * 消费带入的既有搁浅律〕）
   */
  private consumeBatch(options?: { skipWaiting?: boolean }): { items: PendingItem[]; wakeTriggered: boolean } {
    if (!this.queue.hasItems()) return { items: [], wakeTriggered: false };
    // 候跑滤除判据（在飞 run 取件集专用）+ R65 候跑命令件永不进模型取件集（防搁浅命令误送模型）
    const skipOpts =
      options?.skipWaiting === true
        ? { skip: (item: PendingItem) => item.queueFollowUp === true || item.slashCommand === true }
        : { skip: (item: PendingItem) => item.slashCommand === true };
    const items = this.queue.drain(skipOpts);
    // 滤除后无可取件（队内只剩候跑件）：空批收——醒帽判据读 items[0] 前必须
    // 先判空（skip 形下 drain 空返是合法态，非空队列恒返一件的旧不变量已破）
    if (items.length === 0) return { items: [], wakeTriggered: false };
    if (items[0]!.backgroundWake === true) {
      // 唤醒头触发合批窗口：余件全量并入本批（候跑滤除下无可取件即收——
      // drain 空返作为窗尾判据，防「只剩候跑件」的空转循环）
      for (;;) {
        const more = this.queue.drain(skipOpts);
        if (more.length === 0) break;
        items.push(...more);
      }
    }
    const kept = items.filter((item) => {
      if (item.backgroundWake === true && this.wakeStreak >= MAX_CONSECUTIVE_WAKES) {
        this.warnWakeRefused();
        return false;
      }
      return true;
    });
    return { items: kept, wakeTriggered: kept.some((item) => item.backgroundWake === true) };
  }

  /**
   * 搁浅件续跑消费（runTurns 续跑段专用）：面随本批触发者——唤醒批收窄并
   * streak+1；前台批复原全量（不复位 streak——复位只认前台 idle 起跑）。
   */
  private continueConsumption(): AgentMessage[] {
    const plans = this.drainApprovedPlans();
    const { items, wakeTriggered } = this.consumeBatch({ skipWaiting: true });
    if (wakeTriggered) this.wakeStreak += 1;
    this.applyToolFace(wakeTriggered);
    return plans.length === 0 ? items.map((item) => item.message) : [...plans, ...items.map((item) => item.message)];
  }

  /**
   * 工具面切换（04 §4 合批收窄）：唤醒 run = backgroundTools 供应面产出
   * （**缺席 = 零工具**——「防后台 run 自由动用全部工具」最保守兑现）；
   * 前台 run = 全量 tools 快照（缺席 = 纯对话形态，摘除 tools 位）。
   * 请求组装（stream）与工具批执行（tools-batch）都是请求时点读
   * context.tools——换面即刻生效。
   */
  private applyToolFace(wakeTriggered: boolean): void {
    // 车道位置位（pi-3 件 A）：对账换新（refreshToolFace）重铺时按当前车道
    this.faceWake = wakeTriggered;
    if (wakeTriggered) {
      this.context.tools = [...(this.options.backgroundTools?.() ?? [])];
    } else if (this.fullTools !== undefined) {
      this.context.tools = [...this.fullTools];
    } else {
      delete this.context.tools;
    }
  }

  /** 唤醒预算拒收警示（护栏不静默——warn 面统一文案） */
  private warnWakeRefused(): void {
    this.warnFace(`唤醒预算拒收：连续后台唤醒已达 ${MAX_CONSECUTIVE_WAKES} 帽（前台输入复位预算）`);
  }

  /**
   * 遮蔽失败尾（04 §3.3 条 1：遮蔽 + 落账一次 append）：区间 = [错误 assistant
   * 锚 seq, durable 高水位]，surfaceOp 随 llm/retry(phase=scheduled) 信封携带；
   * sourceEventSeqs 全列区间 seq（溯源完整性校验）。校验红 = 驱动 bug，
   * fail-loud 上抛（正门即执法位——05 §2.4 retry 区间合法规约）。
   */
  private occludeFailedTail(
    reason: 'transient' | 'overflow' | 'hook' | 'auth-refresh',
    attempt: number,
    maxAttempts: number,
    delayMs: number,
    decidedBy?: 'host' | 'hook',
  ): void {
    const start = this.wiring.lastAssistantSeq;
    const events = this.session.events();
    const end = events.length - 1;
    if (start === undefined || end < start) {
      // 防御位：错误 assistant 锚缺席（落账序漂移）——遮蔽不成不上重试，fail-loud
      throw new Error(
        `retry 遮蔽锚缺席：lastAssistantSeq=${String(start)} 高水位=${end}（wiring 记账与落账序漂移——驱动 bug）`,
      );
    }
    const sourceEventSeqs: number[] = [];
    for (let seq = start; seq <= end; seq += 1) sourceEventSeqs.push(seq);
    this.session.appendWithSurfaceOp(
      'llm/retry',
      {
        attempt,
        maxAttempts,
        delayMs,
        phase: 'scheduled',
        ...(reason !== 'transient' ? { reason } : {}),
        // decidedBy（批 E——05 篇 llm/retry 增字段）：host 腿（宿主判桶重试）
        // 落 'host'、钩子腿落 'hook'；overflow 腿不落（1/1 独立分账非重试决策）
        ...(decidedBy !== undefined ? { decidedBy } : {}),
      },
      { op: 'replace', start, end },
      sourceEventSeqs,
    );
    // 遮蔽即重建：下一请求 header 落 resume 形（timeline 重建的边界制判据）
    this.wiring.markRebuildPending();
  }

  /**
   * error settle 的入段判定（04 §3.5 批注【批 C·③】主控裁定注读法甲——批 C 码面冷读
   * 首轮甲 F1 / 乙 N1 裁读）：timeline 尾扫失败 assistant 并判桶，返回 `{ assistant,
   * bucket }`；两种形回 undefined = **整段 settle 不进、零 durable 事件**（与修前控制流
   * 等价——修前 lastErrorAssistant 不认 length，非 overflow 的 length 终值恒走此路）：
   * - 无失败 assistant（非 error/length 收场的 failed——防御位）；
   * - `stopReason = 'length'` 且判桶非 overflow（普通 max_tokens 截断——「只开溢出腿」：
   *   不入 transient 腿、不派 agent_request_error 钩子、不走凭证刷新腿，也**不落**达帽 /
   *   归因块的 exhausted——即便同 runTurns 内已有 transient / 钩子 / 溢出续入账面。
   *   修前（扩认前）该形根本不进本段，续入腿账面止于 scheduled；只在三腿设门而放过
   *   归因块会给账面追加一条 exhausted，越过「非 overflow 的 length 维持修前收场」）。
   * 判桶只求值一次（注入的 classifyError 可能带窗取目录——单次求值不重复查）。
   */
  private failedSettleTarget(): { readonly assistant: AssistantMessage; readonly bucket: ErrorBucket } | undefined {
    const assistant = lastErrorAssistant(this.context.messages);
    if (assistant === undefined) return undefined;
    const bucket = this.options.classifyError?.(assistant) ?? 'non-retryable';
    if (assistant.stopReason === 'length' && bucket !== 'overflow') return undefined;
    return { assistant, bucket };
  }

  /**
   * exhausted 落账（达帽放弃——errorMessage 随行；delayMs=0：无实退避发生）。
   * reason 五值（批 E 扩 'hook'/'hook-stop'、B3 扩 'auth-refresh'）：transient
   * （宿主腿达帽）/ overflow（溢出腿收口）/ hook（钩子腿达帽——救回
   * non-retryable/quota 桶燃尽）/ hook-stop（钩子 stop 终止——attempt 照实可
   * 0，非达帽形）/ auth-refresh（刷新重试后再 401——1/1 已耗收口，attempt
   * 照实 1、maxAttempts 报 retry.maxRetries〔overflow 腿先例〕，B3 批 M3）。
   * `extra.rescue`（批 C·⑤）：溢出腿终态自救结果结构位——只在 reason=overflow 的
   * exhausted 形由调用位携入（nothing / failed / insufficient 三值），其余调用位不携。
   */
  private appendExhausted(
    reason: 'transient' | 'overflow' | 'hook' | 'hook-stop' | 'auth-refresh',
    attempt: number,
    maxAttempts: number,
    outcome: string,
    errorMessage?: string,
    decidedBy?: 'host' | 'hook',
    extra?: { readonly rescue?: 'nothing' | 'failed' | 'insufficient' },
  ): void {
    this.session.append('llm/retry', {
      attempt,
      maxAttempts,
      delayMs: 0,
      phase: 'exhausted',
      errorMessage: errorMessage ?? `retry 放弃：${outcome}`,
      ...(reason !== 'transient' ? { reason } : {}),
      ...(decidedBy !== undefined ? { decidedBy } : {}),
      ...(extra?.rescue !== undefined ? { rescue: extra.rescue } : {}),
    });
  }

  /** 重播种（04 §3.3 条 2 私有路径）：投影 → timeline 活数组（确定性时间源） */
  private reseededTimeline(): Message[] {
    const events = this.session.events();
    return reseedTimeline(this.session.projection(), (seq) => events[seq]?.time ?? 0);
  }

  /**
   * 请求关口总拍（05 §1.2 对拍断言——恒开无开关）：timeline 活数组（loop
   * 「入列↔emit」同步对偶维护的投影镜像缓存）vs 事件日志独立重建（投影 →
   * reseedTimeline——与冷启动 resume / 重试重播种完全同路，两侧不共享中间
   * 状态）。红 = 驱动 bug fail-loud：模型可见消息未经 durable 落账即入列
   * （暗通道——含自定义角色零写点位）或落账翻译腿失真。比较 O(n) 与请求
   * 序列化同阶（convertToLlm 全量转写已是每请求 O(n)）——恒开零边际成本；
   * 降级掩码从投影原始形判（预算刀截断豁免位——重建形已丢标记，见件注）。
   */
  private assertTimelineReconstructable(): void {
    const events = this.session.events();
    const projection = this.session.projection();
    const expected = reseedTimeline(projection, (seq) => events[seq]?.time ?? 0);
    assertModelVisibleTimeline(this.context.messages, expected, degradationMask(projection));
  }
}

/**
 * timeline 尾扫最后一条失败 assistant（runTurns 重试判定的起点消息）：终值域 =
 * `stopReason ∈ {error, length}`——length 一值随批 C·③ 扩认（04 §3.5 批注
 * 【批 C·③】⑵「length 终值进判桶」：截断填满形——服务端把超限输入截到满窗、零
 * 输出空间——判 overflow 即走 §3.4 溢出腿自救；非 overflow 的 length 只开溢出腿、
 * 维持现行收场——不进 error settle 段，见 failedSettleTarget）。
 *
 * 第二消费位 = R59 失败后续发预检（05 §2.1 同批注 / 04 §3.5 主控补充注 ②）：
 * 扩认后该位对 length 终值的 `configFailed` 仍 false（配置类错误码闭集 ∨ 判 quota
 * 桶 ∨ auth 族文案——length 终值三者皆不中），候跑续发行为零变。
 */
function lastErrorAssistant(messages: readonly AgentMessage[]): AssistantMessage | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]!;
    // 先收窄标准消息（CustomMessage.role 是宽 string，静态面可撞标准名）
    if (!isStandardMessage(message) || message.role !== 'assistant') continue;
    return message.stopReason === 'error' || message.stopReason === 'length' ? message : undefined;
  }
  return undefined;
}

/**
 * 错误文案取值（B3 批联动腿判据供源）：errorMessage 优先、缺席退 content
 * 首文本块——与 llm classifyError 的 errorText 判定面同形（文案取值单源律：
 * 同一错误经桶判定与 authFamily 分面判定读到同一文案），conversation 不可
 * import llm 故本地镜像同形实现。
 */
function errorTextOf(assistant: AssistantMessage): string {
  if (assistant.errorMessage !== undefined) return assistant.errorMessage;
  const firstText = assistant.content.find((block) => block.type === 'text');
  return firstText !== undefined && firstText.type === 'text' ? firstText.text : '';
}

/**
 * 配置类失败错误码闭集（R59 终裁 38① / 07 §4.1 L253 冷读勘正——失败后队列续发熔断判据）：
 * 命中本集合代表模型目录 / 凭证 / 配额 / 档位配置损坏或耗尽，续发下一条必然再败，直接熔断留队并 warn。
 */
const CONFIG_CLASS_ERROR_CODES = new Set<string>([
  'LLM_MODEL_SPEC_INVALID',
  'LLM_MODEL_NOT_FOUND',
  'LLM_AUTH_INVALID',
  'LLM_CREDENTIAL_UNCONFIGURED',
  'LLM_QUOTA_EXCEEDED',
  'THINKING_LEVEL_INVALID',
]);

/** 在队消息多行预览串（R58 peekWaitingGrouped 供数形：保留逻辑换行供面板按 ≤3 行截断；R67 占位编号同源） */
function groupedPreviewOf(message: AgentMessage): string {
  if (!isStandardMessage(message) || message.role !== 'user') return '（非用户消息）';
  if (typeof message.content === 'string') return message.content.trim();
  let imageSeq = 0;
  return message.content
    .map((block) => (block.type === 'text' ? block.text : `[图片 #${(imageSeq += 1)}]`))
    .join('\n')
    .trim();
}

/** 候跑命令件原文提取（R65 出队回调 onQueuedCommand 供数） */
function fullTextOf(message: AgentMessage): string {
  if (!isStandardMessage(message) || message.role !== 'user') return '';
  if (typeof message.content === 'string') return message.content;
  return message.content
    .filter((block): block is { type: 'text'; text: string } => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
}

/** 中断回填条目抽取（R59 popWaitingAllText：拆出文本与 image-ref 块） */
function extractRestoredItem(message: AgentMessage): RestoredQueueItem {
  if (!isStandardMessage(message) || message.role !== 'user') return { text: '', images: [] };
  if (typeof message.content === 'string') return { text: message.content, images: [] };
  const textParts: string[] = [];
  const images: ImageRefContent[] = [];
  for (const block of message.content) {
    if (block.type === 'text') textParts.push(block.text);
    else if (block.type === 'image-ref') images.push(block);
  }
  return { text: textParts.join('\n'), images };
}

/**
 * 在队消息单行预览串（peekWaiting 供数形——07 §4.1 排队常驻面板；R67 占位编号）：
 * user 纯文本直取；图文块数组取文本块拼接、图块按消息内图序 1 起编号占位「[图片 #N]」；
 * 空白序列折单空格（多行稿单行化——面板行不携换行）。队列件恒 UserMessage
 * （routeMessage / deliverControl 两入列位单源），非用户形防御占位不炸。
 */
function queuedPreviewOf(message: AgentMessage): string {
  if (!isStandardMessage(message) || message.role !== 'user') return '（非用户消息）';
  let raw: string;
  if (typeof message.content === 'string') {
    raw = message.content;
  } else {
    let imageSeq = 0;
    raw = message.content.map((block) => (block.type === 'text' ? block.text : `[图片 #${(imageSeq += 1)}]`)).join(' ');
  }
  return raw.replace(/\s+/g, ' ').trim();
}
