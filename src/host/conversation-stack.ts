/**
 * host/conversation-stack — 对话栈组合根（批 12e 装配序核心件；07 §1.1
 * 表 #10 host 席「装配序」条的本体，channels/service.ts 头注装配序真源）。
 *
 * 一次成型装配五层：
 *  ① context 基座——Scope 根 + EventDispatch + ctx.agent 服务面（先于一切
 *     驱动起跑——onRunSettled 订阅面的供给前提）；
 *  ② llm 运行时——Models 宿主 + StreamFn（永不抛）+ complete 单发服务，
 *     两出口共享同一 InFlightTracker（04 §3.6 同源计数）；
 *  ③ compaction 服务——SummaryChannel 适配 LlmService（maxChars 预算入
 *     prompt 指令、输出防御性截断）+ 阈值触发器经 onRunSettled 接线
 *     （05 §2 装配挂账 + 判阈双源真值笔全兑现——run 终态从日志末条
 *     assistant 计量供笔〔lastUsageFactOf，末条不回溯——零报形 error/aborted
 *     终值例外回溯、以最近一条 compaction/surface 为界（批 C·②）〕，真 token
 *     主判、缺真值回落投影字符估算）；
 *  ④ channels 通道核——fetchProjection/history 同源投影注入（07 §4.1 边表
 *     执法：核零 session 依赖，数据源在此闭包注入）；
 *  ⑤ SessionManager——DriverFactory 注入：open 域工具一次成型（assembleOpenTools
 *     + 审批桥）+ ConversationDriver 装配注入族全接线 + 活体事件信封汇入
 *     channels.emit（per-run sink 的归汇处）。
 *
 * 装配循环依赖解法：channels 的投影源要驱动登记、驱动的审批 ask 要 channels
 * 队列——channels 创建收进本件内部（组合根自持），TUI 入口只 addBackend。
 *
 * memory 形降级（05 §6.6/07 §5）：runtime.dataDir === null 时 open 域工具整面
 * 缺席（守门恒排除位必填真 dataDir）——纯对话 run，工具面类型可选的诚实降级。
 */
import { randomUUID } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

import { canonicalWorkspaceRoot, createLogger, EventDispatch, LogLevelState, Scope } from '../context/index.js';
import type { Disposer } from '../context/index.js';
import { ASK_SETTLED_EVENT, createChannels, foldErrorText, readGitHead } from '../channels/index.js';
import type { ChannelsService, CompactionSurfaceMarker } from '../channels/index.js';
import type {
  AgentMessage,
  AgentTool,
  ApprovalAskRequest,
  FinishGateInFlightJob,
  FinishGateUndeliveredJob,
  StreamFn,
  ThinkingLevel,
  ToolDefinition,
  Usage,
} from '../contracts/index.js';
import {
  BaseError,
  getMessageRoleDefinition,
  isStandardMessage,
  UI_SESSION_LIST_DEFAULT_QUERY,
} from '../contracts/index.js';
import {
  createCompactionService,
  createCompactionSlots,
  createCcrRetrieveTool,
  BEFORE_COMPACT_ATTRIB,
  DEFAULT_COMPACTION_CONFIG,
} from '../compaction/index.js';
import type {
  BeforeCompactAttribution,
  BeforeCompactResult,
  CompactionService,
  CompactionSlotsHandle,
  SessionBeforeCompactInput,
} from '../compaction/index.js';
import {
  assembleOpenTools,
  ConversationDriver,
  createSessionsControl,
  createControlTools,
  CONTROL_CROSS_CAPABILITY,
  DEFAULT_RETRY_POLICY,
  collectTodoSnapshots,
  ensureTodoRole,
  foldApprovalDecisions,
  collectModelChanges,
  collectSessionNotices,
  collectSessionReviews,
  foldCallLedger,
  foldSessionModel,
  foldSessionApprovalPolicy,
  foldSessionSandboxMode,
  foldSessionThinkingLevel,
  foldSessionUsage,
  provideAgentService,
  reseedTimeline,
  SessionManager,
  appendSessionNotice,
  appendForkLineageNotice,
  evaluatePlanWriteGate,
  PLAN_SNAPSHOT_DEFAULT_MAX_TOKENS,
} from '../conversation/index.js';
import { createPlanController, type PlanController } from './plan-tools.js';
import type {
  ControlCaller,
  ControlUsedRecord,
  DriverFactory,
  DriverFinishGateOptions,
  FinishGateObservedJob,
  FinishGateOpenGoalItem,
  FoldedApprovalDecision,
  ModelChangeEntry,
  NoticeEntry,
  ReviewEntry,
  RunSettledReceipt,
  SubmitOptions,
  SubmitResult,
  SessionsControlFace,
  TodoSnapshotEntry,
} from '../conversation/index.js';
import { inWindowTokensOf } from '../contracts/index.js';
import type { AssistantMessage, ErrorBucket, UserMessage } from '../contracts/index.js';
import { HOST_NAMESPACE } from '../../plugins/credentials/index.js';
import type { AuthRefreshSeam } from '../conversation/types.js';
import type { AgentEvent, AgentEventSink } from '../agent/index.js';
import {
  classifyError,
  createLlmRuntime,
  builtinProviderIds,
  createLlmService,
  createStreamFn,
  diagnoseProviderFailure,
  InFlightTracker,
  modelMetaSourceOf,
  resolveDefaultModelSpec,
  parseModelSpec,
  usageBucketsOf,
} from '../llm/index.js';
import type { LlmRuntime, LlmService, LlmUsageEventData, ModelResolutionContext, Provider } from '../llm/index.js';
import type { QueryEventsFilter, QueryEventsResult } from '../persist/index.js';
import {
  clampTitleText,
  createAttachmentStore,
  resolveSessionTarget,
  sessionDisplayTitleOf,
} from '../persist/index.js';
import type { SessionTargetRow } from '../persist/index.js';
import type { AttachmentStore } from '../persist/index.js';
import { normalizeToolResultForLlm, rehydrateImageRefsForLlm } from './attachment-intake.js';
import type {
  ApprovalPolicyMode,
  SandboxMode,
  ToolPolicyDraft,
  ToolPolicyEntry,
  ToolPolicyPersistResult,
} from '../safety/index.js';
import { DEFAULT_APPROVAL_POLICY, matchToolPolicy } from '../safety/index.js';
import { deriveMessages, effectiveSummarySeqsOf } from '../session/index.js';
import type { SessionLog } from '../session/index.js';
import type { WorktreeService } from '../tools/index.js';

/** 栈级 finish gate 按会话装配提供面（宿主装配根注入 Job/策略读面，零新 DAG 边） */
export interface StackFinishGateOptions {
  /** 会话级启用判定（默认 true） */
  readonly enabled?: boolean | ((sessionId: string) => boolean);
  /** 会话级是否向请求尾注入收口指令（默认 false） */
  readonly injectInstruction?: boolean | ((sessionId: string) => boolean);
  /** 指定会话仍在运行的后台任务只读查询 */
  readonly listInFlightJobs?: (sessionId: string) => readonly FinishGateInFlightJob[];
  /** 指定会话已结算尚未交付的子代理结果只读查询 */
  readonly listUndeliveredJobs?: (sessionId: string) => readonly FinishGateUndeliveredJob[];
  /** 指定会话全部已知任务只读查询（含终态，供 job:<name> 锚核验） */
  readonly listJobs?: (sessionId: string) => readonly FinishGateObservedJob[];
  /** 指定会话活跃 goal 未完成项只读覆盖（缺省由 driver 复用 goalScopeFor 自动推导） */
  readonly listOpenGoalItems?: (sessionId: string) => readonly FinishGateOpenGoalItem[];
}

import type { HostRuntime } from './runtime.js';
import { readModelResolutionContext } from './settings-store.js';
import { createModelBindingResolver } from './model-binding.js';
import { lastResponseMarkdownOf } from './session-export.js';
import type { HookDispatchGuardFace } from './hook-dispatch-guard.js';
import type { GoalFace } from './core-plugins.js';
import { TOOL_POLICY_BASENAME } from './tool-policy-store.js';
// /compact 回执文案与 end 载荷采数单源（B2 批 2——onManualQueuedSettled
// 排队兑现接线消费；命令腿本体在 host/compact-cmd.ts，assembly 装配位直引）
import { compactOutcomeText, lastCompactionEndFactsOf, manualSettledFactsOf } from './compact-cmd.js';
import { createSessionTools, createSessionView, OBSERVE_CROSS_CAPABILITY } from '../../plugins/obs/index.js';
import type { SessionObserveUsedRecord, SessionView } from '../../plugins/obs/index.js';
import { adjudicateCapabilityDoor } from '../contracts/api.js';

/** 组合根选项（TUI 入口与测试的注入面） */
export interface ConversationStackOptions {
  readonly runtime: HostRuntime;
  /** 初始 provider 集（缺省 pi-ai 内置全家桶；测试注入 faux provider） */
  readonly providers?: readonly Provider[];
  /** 模型标识（缺省 resolveDefaultModelSpec——BERRY_AGENT_MODEL 覆盖律） */
  readonly model?: string;
  /**
   * 持久缺省模型位（2026-11-09 持久化批——settings `defaultModel` 穿线）：
   * 只参与缺省解析第三层（env 恒胜、逐次显式 model 位恒胜）；持久位指向
   * 未注册/未就绪渠道时解析照落 fail-loud（04 §5 同批注——不静默回落
   * 随包常量）。装配位条件注入（缺席不传 = 零变化）。
   */
  readonly durableDefaultModel?: string;
  /** env 面（缺省 process.env；测试注入隔离 BERRY_AGENT_MODEL） */
  readonly env?: Record<string, string | undefined>;
  /**
   * lane 帽容量显式覆盖位（04 §4 宿主级 run 并发帽——channels 消息语义批
   * m-2）：优先于 env `BERRY_AGENT_MAX_CONCURRENT_RUNS` 与缺省 16（测试/
   * 装配覆盖用——与 model 覆盖序同形）。
   */
  readonly maxConcurrentRuns?: number;
  /** 根作用域（缺省新建——插件装载层共用时注入） */
  readonly scope?: Scope;
  /** 事件总线（缺省新建） */
  readonly dispatch?: EventDispatch;
  /** 沙箱档位取值器（缺省 workspace-write——04 §7 缺省档） */
  readonly sandboxMode?: () => SandboxMode;
  /**
   * 审批策略档（04 §9 两旋钮之二——四值闭集 ask／on-request／auto-approve／never；
   * 缺省不注入 = 单源常量 DEFAULT_APPROVAL_POLICY（2026-12-07 缺省翻档 on-request）。装配根四层解析胜者注入：CLI
   * --preset/旗标 > settings.json > 代码常量；会话策略层在驱动面另有 override，
   * 不经本位）
   */
  readonly approvalPolicy?: ApprovalPolicyMode;
  /**
   * 审批策略档来源标注（R190——/permissions 审批策略行「列值域与来源」的来源
   * 位；装配根注入四层解析胜者的来源词，与 /approval status 的 policySource
   * 同一标注）。缺省不注入 = 读面 undefined（来源诚实缺席——行文案省来源段）。
   */
  readonly approvalPolicySource?: string;
  /** 工作区锚取值器（缺省 canonicalWorkspaceRoot——git 根回退字面 cwd；批 12f-4 注入面与 sandboxMode 同形态，e2e 隔离位） */
  readonly workspace?: () => string;
  /**
   * worktree 服务面（04 §7 补钉① + 03 §10.7 六役定形注）：在场则每会话
   * open 域装配挂载 worktree 三工具 + fs fence 并入本会话授予根（live
   * callback——每次可写性检查现取 grantedRoots(sessionId)）。缺省缺席 =
   * 三工具诚实缺席、无授予并入（exec 服务面同律）。装配根应注入与 issue
   * 件共享的同一实例（授予记账单源——件侧编排授予与会话内工具消费同台账）。
   */
  readonly worktree?: WorktreeService;
  /** 系统提示词基线（04 §11：披露段由驱动在 transformContext 关口另行追加） */
  readonly systemPrompt?: string;
  /** 装载工具定义取值器（批 19a 消费腿：boot 全局层定义快照——每会话装配时调用；闭包晚绑定：装配根 stack 先建、boot 后跑，会话首开时 boot 已定型） */
  readonly bootTools?: () => readonly ToolDefinition[];
  /** 插件提示词段物化取值器（批 19a 消费腿：PromptSectionRegistry.materialize 的闭包——每请求组装时重取，注册即生效面；sessionId 参透传 builder〔cache 经济批 ca-2——每会话懒冻结类段〕；空串 = 零段） */
  readonly pluginSections?: (sessionId: string) => string;
  /**
   * 钩子派发段 guard 只读面（03 §3.4 执法——cache 经济批 ca-3：host 装配根
   * 全局 guard 的只读窄面注入 llm 双入口〔StreamFn + complete〕前置查，钩子
   * handler 执行段内模型调用拒 LLM_CALL_IN_HOOK；缺席 = 该执法缺席〔测试形〕
   * ——guard 真身与 enter/exit 开合在装配根/boot 侧，本件只穿只读面）
   */
  readonly hookDispatchGuard?: HookDispatchGuardFace;
  /**
   * 自定义渠道 id 集（2026-09-28 模型渠道批 C-3——07 §8.4 env 豁免裁决）：
   * 在集 id = settings customProviders 注册的自定义渠道——**env 键不合成不
   * 供血**（`${ID}_API_KEY` 合成判据对自定义渠道是假遮蔽/假 ready 源），绑定
   * 行是其唯一供血源。装配根从 settingsLoad 供键集（boot 快照）；向导路
   * 活注册经 {@link registerCustomProvider} 同步扩集（本会话即刻）。缺省
   * 缺席 = 零豁免（无自定义渠道的常形态，判据面零变）。
   */
  readonly customProviderIds?: readonly string[];
  /**
   * 宿主凭证刷新联动腿 seam 注入位（04 §3.3 条 8——B3 批）：形状单源 =
   * conversation/types AuthRefreshSeam（authFamily 判定 / refreshNow 强刷 /
   * notify 告警三面）。真值源三面（llm authFamily 导入、credentials 刷新链
   * refreshNow 桥接、产品级 notify 文案闭包）归装配根收口位组装成整面后
   * 注入——本栈**恒等透传**进 driver options（不复制不包装）；**缺席 =
   * 联动腿整体短路**（既有三腿行为零变——渐进增强零破口，与 seam JSDoc
   * 缺席语义同源）。
   */
  readonly authRefresh?: AuthRefreshSeam;
  /** 思考档位（会话态） */
  readonly thinkingLevel?: ThinkingLevel;
  /**
   * goal 段升格锚（批 19c-3——03 §10.5 chat↔goal 数据通道组合根闭包注入）：
   * 返 {goalId, activatedSeq} = 该会话 goal active，todo fold 边界升格
   * goal 生命周期段；缺席/返 undefined = fold 退化 run-scoped 现行为。
   * 双消费位：驱动 fold 升格（goalScopeFor seam）+ goal 件 todo 换装
   * getScope 判据面。
   */
  readonly goalScopeFor?: (sessionId: string) => { goalId: string; activatedSeq: number } | undefined;
  /**
   * goal 轮间沉淀取值器（批 #99——04 §3.7 complete 单发件供给）：驱动每请求
   * 组装时经 onTransformContext 取用、注入于 todo 快照之前（瞬态 UserMessage
   * 不落 durable）；返回 null = 零注入（goal 未装载/无 active goal）。
   */
  readonly goalDeposit?: (sessionId: string) => string | null;
  /**
   * 预算预警取值器（04 §5 软着陆层——遗漏审计批 H + 2026-09-13 修复批）：
   * root/subagent 分族文案铸造归装配根（origin 判据 + backgroundLane run 级
   * 后台性声明位 + llm 后台池投影——host/budget-advisory 纯函数族）；驱动每
   * 请求组装时经 onTransformContext 取用注入瞬态层（携当前 run 车道）。
   * per-session 位在穿线时 sessionId 落格绑定（goalDeposit 同形）。
   * 缺席/返回 null = 零注入（前台 run 无池可警同形）。
   */
  readonly budgetAdvisory?: (sessionId: string, backgroundLane: boolean) => string | null;
  /**
   * run 结算回执钩（批 #99——goal 前台记账腿三入口统一）：驱动 launch settled
   * 链内嵌发射（assistant/message 窗扫计数 + userInitiated 归因——04 §5
   * 记账单位），组合根闭包接 recordTurn；钩内异常驱动侧自防炸（warn 不炸收场）。
   */
  readonly onRunSettled?: (sessionId: string, receipt: RunSettledReceipt) => void;
  /** 跨会话工具策略表条目（04 §9 粘性第 3 款 + 审批分档批双面；装配层读 tool-policy.json 载入——缺省功能关闭） */
  readonly toolPolicy?: readonly ToolPolicyEntry[];
  /**
   * 「始终允许」条目写入回调（04 §9 粘性段定形③——装配层接 tool-policy-store 文件写，只产
   * allow 条目；缺省 always 面关闭）。返回落表结果（2026-12-05 YOLO 线 Stage 2b-①——
   * 04 §9 L354 行尾主控裁定注）：审批服务 `rejected` 时不虚落 `always`。
   */
  readonly persistToolPolicy?: (draft: ToolPolicyDraft) => ToolPolicyPersistResult;
  /**
   * compaction 服务注入位（缺省内部组装真身——SummaryChannel 适配 + 缺省配置；
   * 测试注入计量替身观察阈值触发入参，未来装配覆盖位与 providers/model 同形）
   */
  readonly compaction?: CompactionService;
  /**
   * 附件库注入位（03 §10.4 ③ 2026-10-08 剪贴板附件批）：缺省 = 数据目录
   * 在场且非 memory 形时自铸（`<dataDir>/attachments` 内容寻址旁路）；
   * 缺席判据 = 双条件（memory 形〔含携 dataDir 真值的同构诊断形〕或
   * dataDir 缺席皆 undefined 诚实缺席——77 轮批注，07 §5 第八写位）——
   * 受理链在桥侧拒（400 数据目录族）、再水化降「[图片已不可用]」占位。
   * 显式注入 = 测试形/装配覆盖（与 providers/model 同形）。受理（桥）与
   * 再水化（convertToLlm）共享同一实例。
   */
  readonly attachments?: AttachmentStore;
  /**
   * 跨树观测门检接线（e-2 观测腿——03 §4.6 第五枚 sessions.observe-cross 工具
   * 腿宿主注入位；开门制扩展批 2026-09-09 授予面接线）：getOpens = 模型道
   * 门检输入 = doors 段单独（装配根接活体读——插件道订阅走 plugin-context
   * 分立判定位不经本 seam）；onCapabilityUsed = 开门后逐次审计 seam（05 §1.1
   * ——装配根接 audit 单写者位；缺席 = 零审计）。
   */
  readonly observeCross?: {
    readonly getOpens: () => ReadonlySet<string>;
    readonly onCapabilityUsed?: (record: SessionObserveUsedRecord) => void;
  };
  /**
   * 跨会话操控门检接线（e-4 操控腿——03 §4.6 第六枚 sessions.control-cross
   * 双面同门；开门制扩展批 2026-09-09 授予面接线）：getOpensFor = caller
   * 感知合成取值器（03 §4.6 双源并集律——插件道 caller = doors 段 ∪ 该插件行
   * opens、模型道 caller = doors 段单独；受理器门检位逐次现读现判，撤位即
   * 收回）；onCapabilityUsed = 开门后逐次审计 seam（05 §1.1——装配根接 audit
   * 单写者位；缺席 = 零审计）。受理器真身经 ConversationStack.sessionsControl
   * 读面外露（plugin-boot fork 绑定位消费——与工具族同一实例，双面同源）。
   */
  readonly controlCross?: {
    readonly getOpensFor: (caller: ControlCaller) => ReadonlySet<string>;
    readonly onCapabilityUsed?: (record: ControlUsedRecord) => void;
  };
  /**
   * finish gate 栈级观察源与策略开关（04 §10 finish gate 报告 v1——①A 批）：
   * 会话装配时按 sessionId 绑定为 DriverFinishGateOptions。缺省时每会话默认
   * 启用只读核对（enabled=true、injectInstruction=false，工作区根取会话锚、
   * goal open 项由 goalScopeFor 自动推导）。
   */
  readonly finishGate?: StackFinishGateOptions;
  /** 警示面（缺省 stderr——驱动护栏与压缩 warn 的落点） */
  readonly warn?: (message: string) => void;
  /**
   * 单会话收口观察穿线位（宿主内部——SessionManager.onRetired 的装配透传，
   * 2026-09-13 复盘发现 ⑯）：retire 成功路发射（dismantle + 摘登记后；
   * 观察者异常吞隔离）。消费位 = 装配根订阅面（memory 件简报冻结缓存收口
   * 摘除）。缺席 = 无外部观察（测试替身形——帽 256 FIFO 兜底仍在）。
   * 第十一轮 retire 清账批（05 retire 清账律定形注）起：装配位恒装内部
   * 观察者先走清账三步（排干屏障 → 摘计量持有 → persist 登记面出册，
   * 见 manager 装配段），本外部观察者退居尾调——发射时点不变、语义不变。
   */
  readonly onSessionRetired?: (sessionId: string) => void;
  /**
   * 会话关闭收口穿线位（宿主内部——SessionManager.onSessionClosed 的装配
   * 透传，六役 CL-C ④——04 §10 closeOwner 段）：retire 成功路 + dispose
   * 全量拆解路两路逐会话发射（区别于 onSessionRetired 只走 retire 路）。
   * 消费位 = 装配根注入 () => void jobs.closeOwner(sessionId) 形闭包（Job
   * 归属围栏会话腿——宿主位两路同源：插件卸载 closer + 会话 dispose）。
   * 缺席 = 零行为（测试替身形）。
   */
  readonly onSessionClosed?: (sessionId: string) => void;
  /**
   * 会话恢复重放穿线位（05 §4 Job 账本对账入口——①B 批）：透传至
   * SessionManager.onSessionResumed（仅 open 既有会话时惰性触发，幂等复开不重放）。
   */
  readonly onSessionResumed?: (session: {
    readonly sessionId: string;
    readonly log: SessionLog;
    readonly driver: ConversationDriver;
  }) => void;
  /**
   * 计划准入态入口策略（③B 批，04 §9 ⑥ / 03 §10.5 ⑨）：缺省 `'manual'`；
   * v1 生产由 settings-store 读侧仅产 `'manual' | 'off'`（`'agent'` 仅作扩展/单测注入位）。
   */
  readonly planModeEntry?: 'manual' | 'off' | 'agent';
  /** 退出冻结计划快照 token 上限声明（③B 批，04 §9 ⑥：缺省 12_000、下限 2_000） */
  readonly planSnapshotMaxTokens?: number;
}

/** 启动会话回执（07 §5 启动会话策略的产物面） */
export interface StartupSession {
  readonly sessionId: string;
  readonly driver: ConversationDriver;
  /** true = 续接既有会话（按 cwd 取最新）；false = 全新会话 */
  readonly resumed: boolean;
  /** 归一工作区根（会话表 workspace_root 选取键同源） */
  readonly workspaceRoot: string;
  /**
   * 续接形的展示题（2026-12-02 TUI 对标 Codex 批 R11 批注——删除编排焦点处置
   * 的复焦回执消费位：「当前会话已被删除——已切到 <题>」；sessionDisplayTitleOf
   * 合并单源——picker 行同源词汇）；全新会话缺席。
   */
  readonly title?: string;
}

/**
 * 删除编排焦点处置的复焦回执文案（2026-12-02 TUI 对标 Codex 批 R11 批注——
 * 07 L308「当前会话已被删除——已切到 <题>」；§4.4 话术律：切焦 → 切换到）。
 * `<题>` = 续接会话的展示题（无题如实「（无题）」——picker 行同源词汇）；
 * 全新会话无题 → 「新会话」。程序常量非 AI 生成文本。
 */
export function refocusReceiptText(next: Pick<StartupSession, 'resumed' | 'title'>): string {
  if (!next.resumed) return '当前会话已被删除——已切到新会话';
  return `当前会话已被删除——已切到 ${next.title !== undefined && next.title !== '' ? next.title : '（无题）'}`;
}

/**
 * 自定义渠道注册回执（R-1 评审修复役——保留字执法单源化）：拒注不抛、回执
 * 点名原因（消费位 = 装配 boot 腿 warn 跳条 + 向导活注册注记分档）。
 */
export type CustomProviderRegistration = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/**
 * 投影读面条目形（projectionWithSeqOf 返回元素——卡② 腿①「投影拉取腿」副本增位的
 * 名义名）：seq 恒在场（锚事件位三型都在场）；压缩分隔行判据位 compactionSurfaceApplied
 * 只在生效摘要载体上落键（批 D·⑤——位定义与语义见 channels 契约 CompactionSurfaceMarker）。
 * TUI 重建路（fetchProjection / history 注入）与 webui 投影读面（桥 fetchMessages）共源。
 */
export type ProjectionReadMessage = AgentMessage & { readonly seq: number } & CompactionSurfaceMarker;

/** 对话栈面（TUI 入口的消费面） */
export interface ConversationStack {
  readonly manager: SessionManager;
  readonly channels: ChannelsService<AgentMessage>;
  readonly llm: LlmService;
  /** llm 运行时出口（provider 注册面——与 llm 服务同源同实例，防双实例；插件装载批接线位） */
  readonly llmRuntime: LlmRuntime;
  readonly scope: Scope;
  readonly dispatch: EventDispatch;
  /** 计划准入态控制器（③B 批，03 §10.5；内存模式无数据目录时诚实缺席 undefined） */
  readonly plan: PlanController | undefined;
  readonly model: string;
  /**
   * 附件库读面（03 §10.4 ③ 剪贴板附件批）：受理链（装配桥 submitPrompt
   * images 位）与再水化（convertToLlm）共享的同一实例；缺席判据 = 双条件
   * （memory 形或 dataDir 缺席皆 undefined 诚实缺席——77 轮批注；受理拒
   * 400 数据目录族/再水化降占位）。
   */
  readonly attachments: AttachmentStore | undefined;
  /**
   * 会话生效模型读面（03 §10.4 ② 能力门供源；挖掘 52 轮件 B durable 化
   * 翻档）：per-session 显式覆盖 ?? `session/model` fold 现值（目录级悬空
   * 时 warn 回落栈基线）?? 栈基线旋钮——三级优先序与驱动装配取值器同语义
   * 的只读投影（受理链能力门按本值点查模型目录 input 声明，缺声明不拦、
   * 诚实失败不臆断）。行缺席（新建零 I/O 窗、未知 id）= 正常态非腐败——
   * 本面回落栈基线不抛（fail-loud 归 run 起消费位）；fold 坏形上抛
   * （fail-loud 家族律——thinkingLevel 同款）。
   */
  sessionModelOf(sessionId: string): string;
  /**
   * 模型切线全序列读面（挖掘 52 轮件 B——TUI model-change 块数据源）：
   * collectModelChanges 单源扫日志全部 session/model → [{seq, model}]
   * 升序（收集位坏形防御跳过、遮蔽事件跳过——呈现面 fail-open）；双事实
   * 纪律 approvalDecisionsOf 同款（驱动活体优先、未开回库装载）。
   */
  modelChangesOf(sessionId: string): readonly ModelChangeEntry[];
  /**
   * 宿主通知全序列读面（挖掘 53 轮件 C——TUI notice 块数据源）：
   * collectSessionNotices 单源扫日志全部 session/notice → [{seq, level,
   * text}] 升序（收集位坏形防御跳过、遮蔽事件跳过——呈现面 fail-open）；
   * 双事实纪律 modelChangesOf 同款（驱动活体优先、未开回库装载）。
   */
  noticesOf(sessionId: string): readonly NoticeEntry[];
  /**
   * 评审 findings 全序列读面（35 池件 9——TUI review 块数据源）：
   * collectSessionReviews 单源扫日志全部 session/review → [{seq,
   * findings}] 升序（收集位坏形两级防御跳过、遮蔽事件跳过——呈现面
   * fail-open）；双事实纪律 noticesOf 同款（驱动活体优先、未开回库装载）。
   */
  reviewsOf(sessionId: string): readonly ReviewEntry[];
  /**
   * 思考档位栈基线活读（2026-09-17 会话档位切换面批 F1）：装配面原始值的
   * 透传读面——会话生效档以 `foldSessionThinkingLevel(session.events()) ??
   * 本基线` 为准（驱动取值器闭包单源，run 起现取钉定），本面只供 picker
   * 锚显等宿主位读栈基线；会话级切档事件改 fold 面不改本值。缺席 = undefined
   * （无基线锚——picker 恰当诚实无锚显示）。
   */
  readonly thinkingLevel: ThinkingLevel | undefined;
  /**
   * 沙箱档位 boot 解析值活读（2026-09-17 会话档位切换面批 F2）：TUI
   * 权限弹层 current 锚（picker ● 标；2026-12-02 R39 起由 /permissions 统一
   * 弹层承载，/sandbox 为其隐藏别名）的栈级读面——会话生效档以
   * `foldSessionSandboxMode(session.events(), boot)` 为准（:850 三面单源
   * 闭包——守门行/fence/bash 同源执法），本面只供宿主位读 boot 锚；会话级
   * 切档事件改 fold 面不改本值（boot 恒定——settings 解析产物）。
   */
  readonly sandboxMode: SandboxMode;
  /**
   * 审批策略 boot 解析值活读（2026-12-02 TUI 对标 Codex 批 R39——/permissions
   * 弹层「审批策略行」取数位）：装配根四层解析胜者（CLI > settings.json >
   * 代码常量 DEFAULT_APPROVAL_POLICY）；本面 boot 恒定。2026-12-05 YOLO 线 Stage 1 生效时点翻档
   * （04 §9 L317 ① / L350 ①、05 §1.1 session/approval-policy）起：执法面 =
   * per-session 取值器（会话 fold 现值 ?? 本 boot 值——createDriver 装配位），
   * 会话级切换面 = `session/approval-policy` 事件（TUI /permissions 内联形单写者）；
   * 修前注「= approval 服务构造期定值的同一入参；进程内无会话级策略切换面
   * （持久写走 settings.json 下次启动生效）」自此失实（2026-12-05 码面冷读闸
   * 说明级陈旧注释顺手清——S-9 / O9 同类）。呈现位取数同读会话 fold 现值 ?? 本值。
   */
  readonly approvalPolicy: ApprovalPolicyMode;
  /**
   * 审批策略来源活读（2026-12-03 TUI 对标 Codex 批 3b 规范先行 R190——07 §4.1
   * L322 R190 注「/permissions 审批策略行列值域与来源」的来源位）：装配根
   * 注入的四层解析胜者来源词（与 /approval status 的 policySource 同一标注）；
   * undefined = 装配根未注入（来源诚实缺席——行文案省来源段，不臆造）。
   */
  readonly approvalPolicySource: string | undefined;
  /**
   * 模型旋钮（07 §4.1 R5——挂账解挂批 2026-09-15 ctrl+p 模型循环数据路）：
   * 会话级内存旋钮换档——不写盘（持久化不在此面，重启回落装配基线）。换档
   * 后读面 {@link model} 即时随动；已开会话的下一 run 起跑现取新值（驱动
   * 装配取值器形——run 内恒定不中途换）；per-session 显式覆盖会话不受栈级
   * 旋钮影响（覆盖序既有律：sessionModel ?? 栈基线）。
   */
  setModel(id: string): void;
  /**
   * 自定义渠道活注册（2026-09-28 模型渠道批 C-3——07 §8.4 生效时点双路的
   * 向导路）：llmRuntime.registerProvider 单源透传 + **env 豁免集同步扩**
   * （本会话即刻生效——07 §8.4 裁决：自定义渠道 env 键不合成不供血，绑定行
   * 唯一源；不扩集则环境同名 `${ID}_API_KEY` 键会假遮蔽真供血）。手编
   * settings 路经装配期注册 + customProviderIds 快照——两路同判据。
   *
   * R-1 评审修复役（2026-09-28）：**保留字执法单源下沉本口**——两腿并集：
   * ① 内置目录 id（builtinProviderIds 单源——判据不依赖运行时装配形，注入
   * 形下内置全集不在册仍是保留字）；② 运行时在册 id（插件/其他渠道）且非
   * env 豁免集自己人（在场 = 同 id upsert 更新合法）——拒注回执不抛；装配
   * boot 腿/向导活注册/编辑重入三腿同口（04 §9 ⑥ 评审修复批注①——
   * setProvider 按 id upsert 会静默顶掉内置注册，执法不得只住装配腿单侧）。
   */
  registerCustomProvider(provider: Provider): CustomProviderRegistration;
  /**
   * 自定义渠道活除名（R-1 删除腿三联动第三步）：runtime 除名 + env 豁免集
   * 同步收缩——与活注册对称的「当场失效」（删除后目录/env 判据两不见）。
   * 当前模型停在被删渠道时的复位编排归装配位（运行时目录活读——本面纯除名）。
   */
  unregisterCustomProvider(id: string): void;
  /**
   * env 豁免集成员判据（07 §8.4——#12 豁免同步）：id 是否以自定义渠道身份
   * 在豁免集（装配快照源 + 活注册扩/活除名收缩，与 envApiKeyNamesOf 同集
   * 单源）。消费位 = 呈现/指路面的「该渠道 env 是否供血」判断（如启动引导
   * 面板对自定义渠道免呈 `${ID}_API_KEY` 例键——env 永不生效的指路即误导）；
   * 官方渠道恒 false（env 合成键供血判据原样）。
   */
  isCustomProvider(id: string): boolean;
  /**
   * 模型凭证态现算（ob-2——07 §4.1 呈现面件 11 检测腿）：供血判据的纯读
   * 投影非第二实现（env 键非空 ∨ 绑定行命中——liveBindingApiKey 同判据布尔
   * 回投，含 env 遮蔽/撞绑全序/空值行不供血全执法）。派生态零哨兵——每次
   * 现算，修配置即解锁（credentials/changed 订阅不设）；态入面（值入面见
   * modelCredentialKeyOf——**全明文翻裁 2026-09-28**：人面呈现面态+完整值
   * 同入，模型读侧 carve-out 分权维持）。消费位：TUI boot 启动面板判定、
   * /status 呈现位。
   * @param modelSpec 现算锚（缺省 = 栈当前 model——旋钮换档随动）
   */
  modelCredentialStatus(modelSpec?: string): 'ready' | 'unconfigured';
  /**
   * 模型目录探测读面（R175 sessions-076——07 篇 L811 批注「启动期模型目录探测
   * warn」的机制腿）：会话当前生效模型（会话档 ?? 栈基线）不在目录时回该模型
   * 标识，在目录回 null。生效模型解析序与 sessionModelOf 同源（显式覆盖 →
   * session/model fold → 栈基线——三级只取一个生效位，不做双段分别探测）。
   * 纯读零副作用（不落 durable——呈现归装配位 notify warn）。
   * 消费位 = tui-entry 首画后一次性探测。
   */
  checkModelInCatalog(sessionId?: string): string | null;
  /** 模型解析失败的文件与运行目录事实；只在有失败需要呈现时读取。 */
  modelResolutionContext(spec: string): ModelResolutionContext | undefined;
  /**
   * 当前模型凭证完整值读面（C-4 全明文翻裁——/status 人面完整值入面）：
   * **值取序与供血判据同序同源**（#26——修前 env 先行，插件域行不受 env
   * 遮蔽的供血真相被 env 值覆盖）：绑定行胜出值优先（liveBindingApiKey 供血
   * 面透传——插件域行恒透传，host 域行 env 在场时供血面回 undefined），
   * env 键回落（env 胜位——host 域行遮蔽形与无行形；envApiKeyNamesOf 豁免
   * 判据同源内化，custom 渠道不合成假键恒走绑定行）；两源皆缺席回 undefined
   * （装配位折 null——面板只呈态）。只进人面呈现行集；模型读侧 carve-out
   * （04 §7）与注入腿净化分权维持不动。
   * @param modelSpec 现算锚（缺省 = 栈当前 model——与 modelCredentialStatus 同锚）
   */
  modelCredentialKeyOf(modelSpec?: string): string | undefined;
  /**
   * 当前绑定行 key 原值读面（ob-3 向导重入默认值）：供血胜出行原值——
   * env 遮蔽位/行缺席位回 undefined（与供血判据同执法双分立）；值只进向导
   * 流程（录入预览/回执——**全明文翻裁 2026-09-28**：人面所见即所存）。
   */
  bindingApiKeyOf(modelSpec: string): string | undefined;
  /**
   * 供血胜者域探测（2026-10-19 挖掘 66 轮件 H——03 §10.6 B3 条 8 批注
   * 「401 联动 env-static 前判以实际供血胜者域为准」）：providerId 绑定行
   * 撞绑解析胜者的 namespace 回投——与 liveBindingApiKey 供血面共享同一
   * 扫描/全序实现（同源单源，探测位不另立第二真相源）。命中行返其 ns；
   * 无绑定行/库读失败返 undefined；只回域不外泄行值。消费位 = 装配根
   * auth-refresh seam 的 env-static 前判（胜者域非宿主域 = env 非实际供血
   * 源，前判放行至刷新链）。凭证库是栈级全局面（绑定行无 per-session
   * 归属），本面只携 providerId。
   */
  bindingWinnerNamespaceOf(providerId: string): string | undefined;
  /**
   * 连通微探针（ob-3——07 ob-3 改裁注机制形）：与主对话同一 StreamFn 传输
   * 路的 1-token 探针（专用工厂 maxTokens=1 帽支出 + 显式 apiKey 位携向导
   * 新录 key——供血真路单源，非第二传输实现）；15s 双帽（AbortSignal 请求
   * 级 + timeoutMs 连接级）；usage 入 llm/usage 账（priority foreground、
   * callId `probe:` 形——账面零盲区；metering 缺席 = 丢账 warn 不静默）。
   * 失败回 {ok:false, detail}——错误是数据（StreamFn 永不抛契约同守）。
   */
  probeModelConnectivity(
    modelSpec: string,
    apiKey: string,
    metering?: { sessionId: string },
  ): Promise<{ ok: boolean; detail: string }>;
  /**
   * 会话维视图（e-2 观测腿——SessionView 纯派生读面）：装配根消费位 =
   * 插件订阅 tree 档过滤（sessionLineage 注入 plugin-boot）。工具族装配在
   * 栈内 per-session 闭包（不经本面）。
   */
  readonly sessionView: SessionView;
  /**
   * 跨会话操控受理器真身（e-4 操控腿——双面同源单源位）：栈内工具族闭包
   * 直接引用（不经本面）；本读面外露给装配根 → plugin-boot 逐插件 fork
   * 绑定（sessions-control 服务面，caller 闭包铸造防冒名）。
   */
  readonly sessionsControl: SessionsControlFace;
  /**
   * 压缩席位容器（U4-3——03 §2.2 第十二面 ctx.get("compaction") 消费面的
   * 服务真源）：plugin-boot fork 绑定位消费（bindForPlugin 逐插件面 + 卸载
   * 回收 releaseFor）；容器与服务面三 seam 同源（getConfig/getProvider/
   * onBeforeCompact 在栈内接线）。
   */
  readonly compactionSlots: CompactionSlotsHandle;
  /**
   * 压缩服务真身（07 §4.1 ZCode TUI 对标批 B2 批 2——/compact 命令面消费位）：
   * assembly 通道命令 register('compact') 经本面调 compactNow（busy 判据 =
   * 命令 handler 层读驱动 running 位后随参传入——05 §2.2「服务层无驱动边」，
   * 服务真身与席位容器同源接线不另铸）。注入替身形（options.compaction）经
   * 本面同透传——测试覆盖语义与席位容器一致。
   */
  readonly compaction: CompactionService;
  /**
   * 流活性 watchdog 双帽读面（04 §3.8——批 A）：流层 idle 帽已闭包装进
   * streamFn（本栈内部接线），编排层时滞帽由装配根经 issue 工厂注入第三
   * 判据消费。0 = 显式关（装配位已 warn 留痕）；两值经 env 双键可调、
   * 「编排 ≥ 流层」不变式装配期交叉校验 fail-loud。
   */
  readonly watchdog: {
    readonly llmIdleTimeoutMs: number;
    readonly sessionStallTimeoutMs: number;
  };
  /** 投影拉取（焦点重画与 /history 同源——驱动活体优先，未开回库装载） */
  projectionOf(sessionId: string): Promise<readonly AgentMessage[]>;
  /**
   * 投影拉取带 seq（卡② 腿①——03 §10.4 卡② 定谳版「投影拉取腿」）：GET
   * 读面局部增位——返回副本贴 seq（每消息 seq = 对应投影源事件锚位 seq，
   * 三型都在场）；reseedTimeline 共享输出与 Message 契约形零改动（模型
   * timeline 种子与 GET 读面共用同一函数，「天然不携 seq」结构性依据保持
   * ——seq 不进模型上下文）。批 D·⑤ 第二枚局部增位：生效摘要载体（被
   * compaction/surface 引用）贴 compactionSurfaceApplied=true（压缩分隔行判据位
   * ——TUI 重建路 / webui 桥两读面共源；孤儿载体与其余消息不带键）。
   */
  projectionWithSeqOf(sessionId: string): Promise<readonly ProjectionReadMessage[]>;
  /**
   * 审批决策折面读面（挖掘 31 轮 [1]——回看/投影重建路决策行数据源）：
   * durable 审批对 fold（foldApprovalDecisions 单源——遮蔽区间外全量，含
   * 非人决策档）；双事实源纪律同 usage/calls（驱动活体优先、未开回库装载）。
   * 呈现谓词滤除（isUserApprovalDecision）在消费侧单源执行。
   */
  approvalDecisionsOf(sessionId: string): readonly FoldedApprovalDecision[];
  /**
   * todo 快照全序列读面（挖掘 35 轮 B8——TUI todo-snapshot 块数据源）：
   * collectTodoSnapshots 单源扫日志全部可见 todo/write → [{seq, items}] 升序
   * （收集位不做闸——闸单源在 TUI transcript 消费位，直播/回放两路同一闸
   * 结果）；双事实源纪律 approvalDecisionsOf 同款（驱动活体优先、未开回库
   * 装载）。呈现投影映射（TodoItemData→TodoItem）在装配根 tui-entry。
   */
  todoSnapshotsOf(sessionId: string): readonly TodoSnapshotEntry[];
  driverOf(sessionId: string): ConversationDriver | undefined;
  /**
   * 工具面换代代投（pi-3 件 B——03 §2.8 换装时点通告通道）：/reload reapply
   * 成功尾、两代差集非空时调用（世代号自增）。各在飞会话的下一请求组装位
   * 现算净差注入 mid-convo 瞬态通告（净差空不注）；零请求会话不投不耗
   * （世代号随栈存续，无后台投递）。
   */
  /** 工具面换代代投（pi-3 件 B——03 §2.8 换装时点通告通道） */
  notifyToolFaceChange(): void;
  /** 注册候跑斜杠命令件出队路由槽（R65——TUI 装配位回填，conversation 零 channels 边） */
  setQueuedCommandHandler(handler: ((sessionId: string, text: string) => 'continue' | 'stop') | undefined): void;
  /** 注册失败后续发前预检槽（R59 终裁 38①——复用 R60 三检单源） */
  setFollowUpPreflight(preflight: ((sessionId: string, message: UserMessage) => string | null) | undefined): void;
  /** 注册失败续发熔断留队 warn 通知槽（R59 终裁 38①） */
  setFollowUpWarn(warn: ((sessionId: string, message: string) => void) | undefined): void;
  /** 提交入口（fire-and-forget 形——回执经信封回流；无该会话驱动时 undefined）。
   * content 宽形（03 §10.4 ② 剪贴板附件批）：string 原样（既有流零漂移）；
   * 块数组 = 受理链铸形的 text/image-ref 引用块族（image-only 合法——空文本
   * 不铸空块）；内联 image 块 = read 工具/MCP 桥既有路径不变。 */
  submitText(
    sessionId: string,
    content: UserMessage['content'],
    options?: SubmitOptions & { source?: UserMessage['source'] },
  ): Promise<SubmitResult> | undefined;
  /** 协作中止（在飞 run 的打断柄） */
  interrupt(sessionId: string): void;
  /**
   * 按幂等键撤回指定会话待发队列或并发帽等位段中尚未消费的用户输入（04 §4 L174 /
   * 03 §10.6 2026-12-04 ACP 彻底收官批）：委托在册驱动 `withdrawByDedupeKey`，
   * 未开会话返 `false`。
   */
  withdrawQueuedPrompt(sessionId: string, dedupeKey: string): boolean;
  /**
   * 栈级工作区锚取值器（03 §10.7 会话锚源律——会话行无 workspaceRoot 的
   * 回落位）：装配根显式锚优先，缺省归一根（canonical）。委派子会话
   * 「子承父锚」的父行无锚回落消费位（六役子承父锚律）。
   */
  workspaceAnchor(): string;
  /** 启动会话策略（07 §5：cwd 归一根取最新会话——有则续接无则新建） */
  openStartupSession(cwd?: string): StartupSession;
  /**
   * 会话累计读面（07 §4.1 注⑪⑥a——V-4 底栏供数链）：指定会话 llm/usage
   * durable 事件聚合 SUM(input+output) 主计费桶（呈现口径——车道不过滤；
   * 与件 6 run 级供应商直报 totalTokens 口径分立——彼直报此现算，呈现位
   * 分职不互校）。sessionId 键控缓存 + 落账增量直推（与当日全道读面同形引用）。
   */
  sessionSpentOf(sessionId: string): number;
  /**
   * 会话累计落账通知（07 §4.1 注⑪⑥a）：run 结算桥接落账尾、complete 单发
   * 落账尾与连通探针落账尾各发零载荷信号（多笔窗一次），通知后于缓存推进
   * ——订阅者经 sessionSpentOf 现拉必含本笔。有笔才通知（无计量不造零信号
   * ）。注：V-4 注⑪⑤ 今日段退役迁 /status 快照档后，今日读面的推送订阅面
   * （onSpentTodayLedgered）生产消费归零整体退役——/status 开屏现读
   * allLanesSpentToday 直取零推送依赖，本面是落账通知唯一存活面。
   */
  onSessionUsageLedgered(handler: () => void): Disposer;
}

/**
 * provider 失败指路的通道呈现面 enrich（07 §5 扩面笔——`berry run` stderr 面
 * 同律推及 TUI ✗ 错误块/webui 转录等通道信封消费位）。
 *
 * 判据与文案单源 = llm/recovery diagnoseProviderFailure（run 入口 stderr 消费
 * 先例）；**只 enrich unconfigured 族**（模型缺席/pi-ai 原生「Provider is not
 * configured」两形）——auth 族不入：auth-refresh seam 联动指路 + per-provider
 * 去重已在（M4），通道面再附即双指路刷屏。
 *
 * 返回**副本**（message_end 消息 errorMessage 换产品级指路——点名 provider +
 * 配置途径 + 上游原文降附注截断，指路前置保截断帽下可行动信息先见）；档案
 * 实录与投影重建（切焦/回看）仍走原文——enrich 只发生在 onEvent 通道信封
 * 适配位（与 auth seam 通知同律：即时指路非档案事实）。非命中形返 undefined
 * ——调用位直发原件。
 *
 * 第三参（2026-12-10 模型解析指路批——04 §5 批注）：可选诊断上下文——
 * LLM_MODEL_NOT_FOUND 族 hint 按三类成因分叉（目录隔离/渠道未定义/模型 id
 * 缺席）；上下文由调用位在 message_end 携 errorMessage 时**惰性现算**注入
 * （settings 可中途改——失败时点现读即现状；happy path 零 IO）。
 */
export function providerGuidanceForMessageEvent(
  event: AgentEvent,
  modelSpec: string,
  context?: ModelResolutionContext,
): AgentEvent | undefined {
  // ACP 的错误应答由 agent_end 的失败项结算，不消费 message_end 的指路。
  if (
    event.type === 'agent_end' &&
    event.status === 'failed' &&
    event.errorMessage?.includes('[LLM_MODEL_NOT_FOUND]')
  ) {
    const diagnostic = diagnoseProviderFailure({ errorMessage: event.errorMessage }, modelSpec, context);
    return diagnostic !== undefined ? { ...event, errorMessage: diagnostic.hint } : undefined;
  }
  if (event.type !== 'message_end') return undefined;
  const message = event.message as { errorMessage?: string };
  const raw = message.errorMessage;
  if (raw === undefined || raw === '') return undefined;
  const diagnostic = diagnoseProviderFailure({ errorMessage: raw }, modelSpec, context);
  if (diagnostic === undefined || diagnostic.kind !== 'unconfigured') return undefined;
  return { ...event, message: { ...message, errorMessage: diagnostic.hint } } as AgentEvent;
}

/**
 * 组装对话栈。副作用注册：两 closer（manager 拆解 + 在飞 run 结算等待 →
 * compaction 排空）按注册序进运行时退出序（abort 之后、write-behind flush
 * 之前——件D1：manager closer 帽内等待 run 闸归零，在飞 run 收尾事件先于
 * 关库入队，04 §1②「closer 收口 drain」码面兑现）。
 */
export function createConversationStack(options: ConversationStackOptions): ConversationStack {
  const warn = options.warn ?? ((message: string) => process.stderr.write(`${message}\n`));

  // provider 观测桩位（04 §3——provider-event-6+pi-7 件 B）：宿主装配位注入的
  // 只观察回调，stream/complete 两路 defaults 同面（两路同笔——complete 是
  // compaction/memory/goal 后台件唯一模型面）。debug 行走 leveled logger
  //（BERRY_AGENT_LOG_LEVEL 单源——缺省 info 下观测行不可见即零配置常开的
  // 静默形，debug 档全见）。元数据级 only：尺寸/键名/status——值位恒不入
  //（03 §10.9 模型可见性铁律同向；原始面零 durable 零新词）。回调体第一道
  // 防线：自持 try/catch+丢账 warn 不静默（llm 域 observationCallbacks 包装
  // 是第二道——恒返 undefined+故障兜底）。
  const observeLog = createLogger('host:llm-observe', LogLevelState.fromEnv(process.env.BERRY_AGENT_LOG_LEVEL));
  const observeModel = (m: { provider: string; id: string }): string => `${m.provider}/${m.id}`;
  const observationDefaults = {
    onPayload: (payload: unknown, m: { provider: string; id: string }): void => {
      try {
        const bytes = JSON.stringify(payload)?.length ?? 0;
        const keys =
          payload !== null && typeof payload === 'object'
            ? Object.keys(payload as Record<string, unknown>).join(',')
            : typeof payload;
        observeLog.debug('provider 观测 onPayload（请求载荷元数据）', { model: observeModel(m), bytes, keys });
      } catch (error) {
        observeLog.warn('provider 观测 onPayload 丢账（不静默）', { error: String(error) });
      }
    },
    onResponse: (
      response: { status: number; headers: Record<string, string> },
      m: { provider: string; id: string },
    ): void => {
      try {
        observeLog.debug('provider 观测 onResponse（响应终态元数据）', {
          model: observeModel(m),
          status: response.status,
          headerKeys: Object.keys(response.headers ?? {}).join(','),
        });
      } catch (error) {
        observeLog.warn('provider 观测 onResponse 丢账（不静默）', { error: String(error) });
      }
    },
    onProviderStreamEvent: (event: unknown, m: { provider: string; id: string }): void => {
      try {
        const type =
          event !== null && typeof event === 'object' && 'type' in event
            ? String((event as { type: unknown }).type)
            : typeof event;
        observeLog.debug('provider 观测流事件（归一化前）', { model: observeModel(m), eventType: type });
      } catch (error) {
        observeLog.warn('provider 观测流事件丢账（不静默）', { error: String(error) });
      }
    },
  };
  // 自定义渠道 env 豁免集（07 §8.4 裁决——env 不合成不供血，绑定行唯一源）
  const customProviderIdSet = new Set(options.customProviderIds ?? []);
  /** env 键名族（自定义渠道豁免形——回空数组 = env 判据恒缺席，绑定行唯一供血判据） */
  const envApiKeyNamesOf = (providerId: string): readonly string[] =>
    customProviderIdSet.has(providerId) ? [] : providerApiKeyEnvNames(providerId);
  const scope = options.scope ?? Scope.createRoot();
  const dispatch = options.dispatch ?? new EventDispatch();
  // —— ask/settled 活体词注册（挖掘 36 轮 [2]——07 §4.1 问答落史行）：UiCore
  // 收场单汇点发射 → TUI 订阅腿（tui-entry）消费。幂等守卫下双起点安全
  // （assembly 预注册 / 自建 dispatch——job_settled 先例形）；assembly 侧 belt
  // 位定谳省略（单点足矣——设计档「可省」明示，本处是唯一注册位）
  if (!dispatch.isRegistered(ASK_SETTLED_EVENT)) {
    dispatch.registerEventNames([ASK_SETTLED_EVENT]);
  }
  // 缺省解析三层（2026-11-09 持久化批）：逐次显式 model > env BERRY_AGENT_MODEL
  // > settings defaultModel（durableDefaultModel 穿线）> 随包常量——层序真源
  // resolveDefaultModelSpec 单点，本行不自行判层
  const model = options.model ?? resolveDefaultModelSpec(options.env ?? process.env, options.durableDefaultModel);
  // 模型旋钮基座（07 §4.1 R5 挂账解挂批——ctrl+p 模型循环）：可变持有与
  // const 基线同源单变量族——读面/defaultModel 闭包/驱动装配取值器三消费位
  // 活读同一持有（setModel 换档三面齐动，零第二事实源）。
  let currentModel = model;
  // 工具面世代号（pi-3 件 B——03 §2.8 换装时点通告通道的栈级槽）：/reload
  // reapply 成功尾经两代差集非空闸自增（notifyToolFaceChange）；各驱动请求
  // 组装位比对自持已消费世代号（toolFaceGeneration 取值器穿线），不同即
  // 现算净差注入 mid-convo 瞬态通告。后笔覆盖前笔天然成立（槽只保最新代）
  // ——换代窗内多笔 reload 中间代免逐笔通告。
  let toolFaceGeneration = 0;
  // R65 / R59 栈级活槽（TUI 装配位回填——conversation 零 channels 边，新旧 driver 均活读）
  let queuedCommandHandler: ((sessionId: string, text: string) => 'continue' | 'stop') | undefined;
  let followUpPreflight: ((sessionId: string, message: UserMessage) => string | null) | undefined;
  let followUpWarn: ((sessionId: string, message: string) => void) | undefined;
  // 附件库单持有（03 §10.4 ③〔2026-10-19 挖掘 77 轮批注〕+ 07 §5 第八写位）：
  // options 显式注入 ?? 自铸判据双条件——数据目录在场且非 memory 形才自铸
  // （判定信号单源 HostRuntime.memory——与 76 轮 checkpoint/browser/obs/exec
  // 四修位同律；75 轮 ephemeral 修真后 memory 同构诊断形 dataDir 恒真值，
  // 单看 dataDir 代理会让贴图 durable 落盘破「零落盘单发」）。缺席判据 =
  // 双条件：memory 形（含携 dataDir 真值的同构诊断形）或 dataDir 缺席皆
  // undefined 诚实缺席（受理链拒/再水化降占位两消费位同判）
  const attachments =
    options.attachments ??
    (options.runtime.dataDir !== null && !options.runtime.memory
      ? createAttachmentStore(options.runtime.dataDir)
      : undefined);
  // per-session 模型覆盖登记（03 §10.4 ② 能力门读面供源）：驱动工厂每次
  // 起会镜像最新构造——create 携覆盖则记、open/resume/fork 不携则摘（与
  // 驱动装配「sessionModel ?? 栈基线」同语义的只读投影面）
  const sessionModelOverrides = new Map<string, string>();
  // 静默溢出观测位「每会话一次」标册（批 C——04 §2「run 终态恰三值」主控补充注 ③）：
  // 占位窗未填的自定义渠道在降级态下可逐 run 命中，逐 run 一条即刷屏；会话 retire 清账
  const silentOverflowWarned = new Set<string>();
  // R175（07 篇 L220）：/sessions picker 路分页大小 25（codex resume_picker.rs:101
  // PAGE_SIZE 同值；store 缺省 100 不动）
  const SESSION_PICKER_PAGE_SIZE = 25;
  // R175 sessions-082（07 篇 L306）：loadSession 终态数据损坏错（PERSIST_DATA_CORRUPT）
  // 进程内标册——/sessions 清单该行加 dim「已损坏」标、不移除；瞬时错不入册
  const corruptedSessions = new Set<string>();
  const isDataCorruptError = (err: unknown): boolean => err instanceof BaseError && err.code === 'PERSIST_DATA_CORRUPT';
  const loadSessionTracked = (sessionId: string) => {
    try {
      const loaded = options.runtime.persistence.loadSession(sessionId);
      corruptedSessions.delete(sessionId);
      return loaded;
    } catch (err) {
      if (isDataCorruptError(err)) corruptedSessions.add(sessionId);
      throw err;
    }
  };
  // lane 帽（04 §4 宿主级 run 并发帽——channels 消息语义批 m-2）：全宿主
  // 单例信号量，driver 装配位 seam 注入（acquireRunSlot——kick 同步试位/
  // 排队段两面消费；steer/inject 腿不经闸）。容量解析序：显式覆盖位 > env > 缺省 16。
  const runLane = createRunLaneGate(resolveRunLaneCapacity(options.maxConcurrentRuns, options.env ?? process.env));
  // 当日后台预算限额（04 §5 env 旋钮——2026-09-13 复盘修复 #44 F3）：
  // undefined = 缺省 4M（缺省值单源在 llm 件——本层只透传覆盖位）
  const backgroundBudgetTokens = resolveBackgroundBudgetTokens(options.env ?? process.env);
  const sandboxMode = options.sandboxMode ?? (() => 'workspace-write' as SandboxMode);
  const workspaceAnchor = options.workspace ?? (() => canonicalWorkspaceRoot());
  // worktree 服务栈级单持有（缺省 undefined = 诚实缺席）；grantedRoots 闭包
  // 每次可写性检查活取（04 §7 补钉①——授予记账在服务实例内，与 issue 件
  // 共享同实例即同台账）
  const worktreeService = options.worktree;

  // ① ctx.agent 服务面先于一切驱动起跑（onRunSettled 订阅供给前提）
  const agentService = provideAgentService(scope);
  // todo 回看角色幂等注册（进程级单表——convertToLlm 消费前置）
  ensureTodoRole();

  // ② llm 运行时：两出口共享同一 InFlightTracker（04 §3.6 同源计数名实相符）；
  // 钩子派发段只读面同注双入口（03 §3.4——LLM_CALL_IN_HOOK 前置查，ca-3）。
  // 预算读面同位接线（04 §5——2026-09-13 复盘修复 #44：修前 backgroundSpentToday
  // 缺省 () => 0 空转，canAfford/预警三档/reserve 线三消费面生产恒判未超）。
  const llmRuntime = createLlmRuntime(options.providers !== undefined ? { providers: options.providers } : {});
  // —— 会话档位解析器（挖掘 52 轮件 B——durable 化核心消费位单源）：fold
  // `session/model` 现值 + 目录级悬空校验（resolveModel 失败 warn 回落栈
  // 基线——「渠道已删」是目录态非语法态，语法 fail-loud 已在 fold 面执）；
  // fold 坏形（LLM_MODEL_SPEC_INVALID）上抛——fail-loud 家族律（thinkingLevel
  // 同款，run 起钉定位经 submit 回执面回流）。记忆化键 = 日志身份 + 事件数
  // + 栈基线三入（活体日志 append-only 长度单调；onEvent 逐事件锚定消费防
  // O(n²) 折叠；**基线是本解析器的输入**——构造期求值〔driver baseConfig
  // 一次〕缓存后 setModel 换基线而事件数未变即吃陈值，键须携基线防〔修前
  // 红锚：context_usage 兜底分母活槽随行〕。目录变更〔向导活注册〕不入键
  // ——悬空结论陈值窗至多延到下一事件 append，窄径可接受）。
  let sessionModelMemo: { log: SessionLog; count: number; baseline: string; value: string } | undefined;
  const resolveSessionModelOrBaseline = (log: SessionLog): string => {
    const events = log.events();
    if (
      sessionModelMemo !== undefined &&
      sessionModelMemo.log === log &&
      sessionModelMemo.count === events.length &&
      sessionModelMemo.baseline === currentModel
    ) {
      return sessionModelMemo.value;
    }
    const folded = foldSessionModel(events);
    let value: string;
    if (folded === undefined) {
      value = currentModel; // 无切线事件——栈基线（07:336 fold 缺席回落位）
    } else {
      try {
        llmRuntime.resolveModel(folded);
        value = folded;
      } catch {
        warn(`会话模型档位悬空（渠道或模型已删）：${folded}——回落栈基线 ${currentModel}`);
        value = currentModel;
      }
    }
    sessionModelMemo = { log, count: events.length, baseline: currentModel, value };
    return value;
  };
  const tracker = new InFlightTracker();
  // 流活性 watchdog 双帽（04 §3.8——批 A）：流层 idle 帽（主防，stream-fn
  // 闭包装）+ 编排层时滞帽（纵深，issue-session watchdog 第三判据消费）。
  // 0 = 显式关且关也留痕（warn 一笔不暗关）；「编排帽 ≥ 流层帽」不变式
  // 交叉校验 fail-loud（错配是误杀面的合法配置回归形——死配置先例同律）
  const llmIdleTimeoutMs = resolveLlmIdleTimeoutMs(options.env ?? process.env);
  const sessionStallTimeoutMs = resolveSessionStallTimeoutMs(options.env ?? process.env);
  assertWatchdogHatOrder(llmIdleTimeoutMs, sessionStallTimeoutMs);
  if (llmIdleTimeoutMs === 0) {
    warn(`流层 idle 帽显式关（${LLM_IDLE_TIMEOUT_MS_ENV}=0）——流停滞主防缺席，编排层时滞帽独走（04 §3.8）`);
  }
  if (sessionStallTimeoutMs === 0) {
    warn(`编排层时滞帽显式关（${SESSION_STALL_TIMEOUT_MS_ENV}=0）——流停滞纵深缺席（04 §3.8）`);
  }
  // —— B3 裁决三供血面：streamFn 凭证现取 wrapper ——
  // 每次请求现查绑定行（meta 绑定键 modelProvider = <providerId>，任意
  // namespace——消毒腿全表 live 读同律）经 StreamFnOptions.apiKey 既有 seam
  // 透传：无缓存即无陈值，刷新链 rotate 后重试拿到新值由结构性保证。
  const credentialEnvFace = options.env ?? process.env;
  // 和清单发现共用绑定位与撞绑顺序；会话流的环境变量优先级仍在下方单独处理。
  const resolveBindingWinnerRow = createModelBindingResolver(options.runtime.persistence.store, warn);

  /**
   * 逐请求现取绑定行供血值：撞绑裁决（resolveBindingWinnerRow 同源）+ env
   * 优先律两分立执法（03 §10.9「env 与库的优先级」条忠实落地：host 域行
   * env 在场 env 胜〔静态值无刷新面——不透传走 pi-ai ambient 既有形〕；
   * 插件域行库优先〔env 无 per-plugin 归属位——不受 env 遮蔽恒透传〕）。
   * 绑定行缺席 → undefined 不透传（pi-ai env ambient 既有形零变）。
   * StreamFn 永不抛契约：库读失败 catch 后 fail-open 不透传。
   */
  const liveBindingApiKey = (modelSpec: string): string | undefined => {
    // provider 前段宽松提取（无斜杠形透传原串查表——解析失败归 llm 层
    // resolveModel fail-loud 既有执法，本层不放大）
    const slash = modelSpec.indexOf('/');
    const providerId = slash === -1 ? modelSpec : modelSpec.slice(0, slash);
    const winner = resolveBindingWinnerRow(providerId);
    if (winner === undefined) return undefined;
    // env 优先律（host 域行）：env 键在场即 env 胜——静态无刷新面，401 后
    // 联动腿走 fail-closed（seam 消费侧）；插件域行不受 env 遮蔽恒透传
    if (winner.ns === HOST_NAMESPACE) {
      const envOccupied = envApiKeyNamesOf(providerId).some((name) => (credentialEnvFace[name] ?? '') !== '');
      if (envOccupied) return undefined;
    }
    return winner.apiKey;
  };

  /** 文件中声明与运行目录实际注册是两件事，分别记录，避免把被忽略的声明误报成已注册。 */
  const modelResolutionContext = (spec: string): ModelResolutionContext | undefined => {
    if (options.runtime.dataDir === null) return undefined;
    const context = readModelResolutionContext(options.runtime.dataDir, spec);
    try {
      const { provider, id } = parseModelSpec(spec);
      const registered = llmRuntime.models.getProvider(provider) !== undefined;
      const modelInProviderCatalog = registered && llmRuntime.models.getModel(provider, id) !== undefined;
      return { ...context, providerRegisteredInCatalog: registered, modelInProviderCatalog };
    } catch {
      return context; // 格式错误仍由解析器原有文案说明。
    }
  };

  const baseStreamFn = createStreamFn(
    llmRuntime,
    // 观测回调注入（04 §3 provider 观测桩位——两路同笔之一）
    { ...observationDefaults, ...(llmIdleTimeoutMs > 0 ? { idleTimeoutMs: llmIdleTimeoutMs } : {}) },
    tracker,
    options.hookDispatchGuard,
  );
  // —— ob-3 连通微探针专用工厂（07 ob-3 改裁注）：maxTokens=1 帽支出 +
  // 连接级 15s 帽——maxTokens 是 StreamFnDefaults 构造期键非 per-call，专用
  // 工厂是唯一帽支出法；与主链路 baseStreamFn 分立 defaults 不相扰（同一
  // createStreamFn 真供血路形，非第二传输实现）。消费位 probeModelConnectivity。
  // 探针不注入观测回调：内部诊断面自有产物（连通判定+probe 计量），混入
  // 观测流即噪音——「观测缺席≠请求未发生」如实条款覆盖（04 §3）。
  const probeStreamFn = createStreamFn(
    llmRuntime,
    { maxTokens: 1, timeoutMs: SETUP_PROBE_TIMEOUT_MS },
    tracker,
    options.hookDispatchGuard,
  );
  // —— 首次切入告警（2026-12-13 内置模型知识表批——04 §9 ⑥ 同日批注）：走占位的
  // 自定义渠道模型在该渠道**首次切入**时 warn 一次——触发判据限定为 contextWindow 溯源
  // 为 'placeholder'（未命中知识表而落 128K 兜底；已命中知识表仅因官方未公布 maxTokens
  // 而走输出占位的模型不告警）。落点定死本栈主对话 streamFn 请求装配前单点：覆盖启动
  // 缺省模型、/model 切入、run 与 ACP 全部主对话入口的首轮请求；probeStreamFn 连通探针、
  // checkModelInCatalog 纯读探测与后台 complete 单发路（记忆复盘/标题摘要等）不经本闭包
  // ——天然豁免。去重集合由本栈持有（进程内按 `${providerId}/${modelId}` 去重、不逐轮刷屏）；
  // 清键挂在 registerCustomProvider（重注册成功时）与 unregisterCustomProvider（除名时）
  // 按该 providerId 前缀清理——不再跨层指派 llm 域清理宿主去重键。判据零自算：溯源单源
  // = llm 域 modelMetaSourceOf（未注册渠道/内置一方 provider 恒 undefined → 不告警）。
  const estimatedModelWarned = new Set<string>();
  const warnEstimatedContextOnce = (modelSpec: string): void => {
    const slash = modelSpec.indexOf('/');
    // 无斜杠形（注入形测试 provider 的裸 id）不入告警面——自定义渠道模型恒全形 spec
    if (slash <= 0 || slash === modelSpec.length - 1) return;
    const providerId = modelSpec.slice(0, slash);
    const modelId = modelSpec.slice(slash + 1);
    if (estimatedModelWarned.has(modelSpec)) return;
    if (modelMetaSourceOf(providerId, modelId)?.contextWindow !== 'placeholder') return;
    estimatedModelWarned.add(modelSpec);
    warn(
      `模型 ${modelSpec} 的上下文窗口未收录在内置模型知识表，暂按 128K 估算（自动压缩按估算窗口判断）——` +
        '可在 settings.json 的 customProviders 用 contextWindowByModel 声明真实窗口',
    );
  };
  // 外包闭包：现取面在 04 §3.8 watchdog 包装之外（请求装配最先到位）；
  // 上游显式 apiKey（complete 单发路/测试注入形）优先，不被绑定行改写
  const streamFn: StreamFn = (context, reqOptions, signal) => {
    // 首次切入告警先于一切请求装配分支（三支路同点覆盖——仅切入尚未发起请求时不告警）
    warnEstimatedContextOnce(reqOptions.model);
    if (reqOptions.apiKey !== undefined) return baseStreamFn(context, reqOptions, signal);
    const apiKey = liveBindingApiKey(reqOptions.model);
    if (apiKey === undefined) return baseStreamFn(context, reqOptions, signal);
    return baseStreamFn(context, { ...reqOptions, apiKey }, signal);
  };
  // 当日后台已耗读面：日键缓存 + 桥接增量（05 §1.1 口径——SUM(input+output)、
  // background 道过滤）。单写者进程（单活跃机收口）内首读聚合后只随本进程
  // 桥接落账增量推进；日翻转重聚合（昨账不跨日）。write-behind 未落盘窗内
  // 最近一笔偏松——软闸门既有语义（04 §5 定形注②）。
  let spentDayStart = -1;
  let spentCached = 0;
  const backgroundSpentToday = (): number => {
    const dayStart = startOfTodayMs();
    if (dayStart !== spentDayStart) {
      spentDayStart = dayStart;
      try {
        spentCached = aggregateBackgroundSpentToday(options.runtime.persistence.store, dayStart);
      } catch (err) {
        // 读面失败 fail-open + warn：预算是软闸门，db 抖动不应反噬请求路（欠账
        // 随下次日键重试/进程重启收口——丢弃的只是当次聚合精度）
        warn(
          `当日后台已耗聚合失败（fail-open 归既知值 ${spentCached}）：${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return spentCached;
  };
  // 当日全道已耗读面（呈现口径——/status 副屏快照档消费〔V-4 注⑪⑤ 今日段
  // 退役迁位〕）：与上方闸门口径
  // 分立成对（日键缓存 + 桥接增量同形），差异只在聚合不过滤车道（前台笔照进）。
  // **只喂呈现**：allLanesSpentToday 服务读面的供数闭包，canAfford / 预警三档
  // / reserve 线仍只认 backgroundSpentToday——全道扩张不反噬任何执法面。
  let allSpentDayStart = -1;
  let allSpentCached = 0;
  const allLanesSpentToday = (): number => {
    const dayStart = startOfTodayMs();
    if (dayStart !== allSpentDayStart) {
      allSpentDayStart = dayStart;
      try {
        allSpentCached = aggregateSpentToday(options.runtime.persistence.store, dayStart);
      } catch (err) {
        // 读面失败 fail-open + warn：呈现面更不反噬请求路（归既知值——观测精度
        // 损失与闸门读面同语义，随下次日键重试/进程重启收口）
        warn(
          `当日全道已耗聚合失败（fail-open 归既知值 ${allSpentCached}）：${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return allSpentCached;
  };
  // 会话累计读面（07 §4.1 注⑪⑥a——V-4 底栏供数链）：sessionId 键控缓存
  // 多会话并存（路3 定谳形）。与当日全道读面**全形引用但键维不同**：日键承担
  // 跨午夜归零语义，会话累计无归零概念——条目终身有效，只承担跨进程写账
  // 陈旧界（本进程未读过的会话首读库扫现值）。落账增量直推（append 即推
  // 缓存、通知后于推进——订阅者现拉必含本笔）；刷新锚 = 三落账位 + 切焦
  // 现读（消费端首读/缓存路自会覆盖，repaint 高频路零聚合读）。
  const sessionSpentCache = new Map<string, { spent: number }>();
  const sessionUsageLedgerHandlers = new Set<() => void>();
  const notifySessionUsageLedgered = (): void => {
    // 拷贝迭代防遍历中摘除（agent-service 订阅面先例形）+ handler 逐个
    // try/catch 隔离（onRunSettled 订阅面同律——非总线词汇，订阅面服务形）
    for (const handler of [...sessionUsageLedgerHandlers]) {
      try {
        handler();
      } catch (err) {
        warn(`会话累计落账通知订阅者异常（隔离不炸落账链）：${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };
  /** 落账增量直推（两落账位共用）：仅已初始化条目推进——双计不生律（未初始化时磁盘聚合随后首读自会收编本笔） */
  const bumpSessionSpent = (sessionId: string, tokens: number): void => {
    if (tokens <= 0) return; // 零账不推（无计量不造零账同律）
    const entry = sessionSpentCache.get(sessionId);
    if (entry !== undefined) entry.spent += tokens;
  };
  /** 会话累计读面实现体：首读库扫聚合（游标翻页聚尽），已缓存直返（呈现面 fail-open） */
  const sessionSpentOf = (sessionId: string): number => {
    const cached = sessionSpentCache.get(sessionId);
    if (cached !== undefined) return cached.spent;
    try {
      // 成功才落缓存：条目 = 聚合现值快照（终身有效——见上头注）
      const spent = aggregateSessionSpent(options.runtime.persistence.store, sessionId);
      sessionSpentCache.set(sessionId, { spent });
      return spent;
    } catch (err) {
      // 读面失败 fail-open + warn：呈现面不反噬请求路（今日读面同语义），当次
      // 返 0 但**失败不落缓存**（日键缓存同形——条目保持缺席，下次拉取重聚合
      // 拿全量自愈）。反例是本缺陷修前形：把 0 无条件 set 进缓存 → 此后永命中
      // 缓存直返、历史账进程内恒漏——每会话仅一次首读，「随下次首读收口」是
      // 不可达承诺（ENOSPC/sqlite 瞬态只应损失当次精度，不应进程内永久失明）。
      // bumpSessionSpent 增量腿照旧只推进已初始化条目——失败后下次拉取的重
      // 聚合已含期间落账笔，全量自愈无双计。
      warn(
        `会话累计聚合失败（fail-open 当次归 0，失败不落缓存、下次拉取重聚合）：${err instanceof Error ? err.message : String(err)}`,
      );
      return 0;
    }
  };
  // 计量写位粘滞持有（04 §5 mq 定形注补律——mq-3 收口锁批 + 四役 mq-2 勘正）：
  // 持有入位随会话驱动创建/开（createDriver 工厂 seam——manager create/open/fork
  // 共尾 adopt 均经此，创建即持）；settle 观测逐次刷新取最新活体；onUsage 解析序
  // = 活体 → 粘滞持有 → detached 铸新。
  // 病灶（compaction 链 e2e 抓获）：onUsage 回调期才解析目标日志时，「会话
  // 退役落在 complete 在飞窗内」（shutdown closer 序 conversation-manager
  // dispose 先于 compaction-drain；单会话 retire 同窗）→ driverOf 转
  // undefined → loadSession 从滞后的库（write-behind 队列未冲刷）铸第二内存
  // 日志——per-session seq 双计数器撞车 = PERSIST_DATA_CORRUPT 写序违约。
  // mq-2 勘正：settle 观测补持有存在「首 run 在飞、尚无被观测 settle 即退役」
  // 窗（retire/dispose 同步摘登记后 settle 通知必经早退分支，hold 永不落；goal
  // 沉淀单发恰在 run 组装期发起、无先导 settle）——「见过活体」的认定时点 =
  // 驱动创建/开期即算，创建即持补齐该窗；本进程创建/开过的会话，其车道日志
  // 解析永不经 detached 铸新腿（活体或持有常在）。
  // 单追加者律（一会话同一时刻至多一个可追加日志对象）：持有在场 = 同对象
  // 同计数器，append 续既有写队列尾、序不破；「从未见过活体」（跨进程/从未
  // 开驱动）才铸新——该会话本进程队列必空，安全。持有驱逐（05 retire 清账
  // 律——第十一轮深扫定形注翻档，原 v1「持有不驱逐」边界废止）：retire 成功
  // 路尾同步排干〔队列已冲刷——drainSessionNow 屏障〕后摘持有〔dismantle 摘
  // 登记后除持有位外无强引用——无外部日志引用〕，双判据在 retire 收口序内
  // 可判定；此后迟到计量写笔走 detached 铸新腿（排干后队列空、铸新不撞 seq
  // 双计数器——单追加者律保持）。进程级全量 SessionLog 单调滞留就此收口
  //（清账编排位 = manager 装配 onRetired 三步，见 :1294 段）。
  const meteringLogHold = new Map<string, SessionLog>();
  const llm = createLlmService({
    runtime: llmRuntime,
    // 观测回调注入（04 §3 provider 观测桩位——两路同笔之二：complete 单发路
    // 是后台件唯一模型面，与 baseStreamFn 同面 defaults）
    defaults: observationDefaults,
    tracker,
    defaultModel: () => currentModel,
    ...(options.hookDispatchGuard !== undefined ? { hookDispatch: options.hookDispatchGuard } : {}),
    backgroundSpentToday,
    allLanesSpentToday,
    ...(backgroundBudgetTokens !== undefined ? { backgroundBudgetTokens } : {}),
    // —— 单发计量装配单点（04 §5 mq 定形——2026-09-14）：complete 路 onUsage
    // 落 llm/usage（compaction/memory/goal 三调用位经三中间面 sessionId 穿线
    // → metering 声明到此）。manager 前向引用安全（complete 调用期必已建）。
    onUsage: (result, modelSpec, metering) => {
      // 缺席 = 调用方未声明归因：不落账 + warn 丢账可观测（「不静默」律；
      // lib/测试形不传 onUsage 零行为变化——本回调只存在宿主装配形）
      if (metering === undefined) {
        warn(
          `llm/usage 单发落账跳过——complete 未声明 metering 归因（callId=${result.callId}, model=${modelSpec}）：丢账不静默（04 §5）`,
        );
        return;
      }
      // 写路径律：活体优先 + 粘滞持有（04 §5 mq 定形注）——活体观测即刷新
      //（复开换代取最新活体）；detached loadSession（:677 既有式——
      // loadSession.log append 直通写队列，durable）只在「从未见过活体」形
      //（真退役/跨进程）铸新
      const live = manager.driverOf(metering.sessionId)?.session;
      if (live !== undefined) meteringLogHold.set(metering.sessionId, live);
      const log =
        live ??
        meteringLogHold.get(metering.sessionId) ??
        options.runtime.persistence.loadSession(metering.sessionId).log;
      log.append('llm/usage', {
        callId: result.callId,
        // model 实录优先（05 §1.1）：响应自带 provider+model 拼全形（网关改道
        // 场景请求标识与实录分叉——实录入账），缺席回落请求标识 modelSpec
        model: ledgerModelOf(result.message.provider, result.message.model, modelSpec),
        usage: usageBucketsOf(result.usage),
        priority: result.priority,
        elapsedMs: result.elapsedMs,
      } satisfies LlmUsageEventData);
      // 进程内当日缓存随落账同推（仅 background——run 路桥接同式；先经读面
      // 确保日键已初始化——未初始化时磁盘聚合随后自会收编本笔，双计不生）
      if (result.priority === 'background') {
        void backgroundSpentToday();
        if (spentDayStart === startOfTodayMs()) spentCached += result.usage.input + result.usage.output;
      }
      // 全道呈现缓存同推（车道不过滤——前台单发笔也进今日账面；先经读面
      // 确保日键已初始化，同双计不生律）
      void allLanesSpentToday();
      if (allSpentDayStart === startOfTodayMs()) allSpentCached += result.usage.input + result.usage.output;
      // 会话累计增量直推（07 §4.1 注⑪⑥a——metering 归因会话；同双计不生律）
      bumpSessionSpent(metering.sessionId, result.usage.input + result.usage.output);
      // 落账即通知（07 §4.1 注⑪⑥a 会话累计订阅面——锚本回调全尾：上方缓存
      // 推进之后，订阅者现拉必含本笔；metering 缺席早退形不达此处 = 零信号
      // 自然成立）
      notifySessionUsageLedgered();
    },
    // onUsage 回调异常的观测交接（04 §3.7——丢账不静默；llm 件窄面回调落 ctx warn）
    onUsageError: (err, info) => {
      warn(
        `llm/usage 单发落账回调异常（丢账可观测）：callId=${info.callId} model=${info.model}——${err instanceof Error ? err.message : String(err)}`,
      );
    },
    // onProgress 回调异常的观测交接（04 §3.7 2026-12-09 上下文压缩进度呈现批注 ②——进度是观测面、
    // 不拖垮补全；llm 件窄面回调落 ctx warn）。info 无 callId（补全成功后才铸、回调期不可用）；
    // sessionId 取请求的 metering 归因声明（压缩通道 = 压缩会话）、缺席不带键
    onProgressError: (err, info) => {
      warn(
        `llm/complete 增量回调异常（进度观测面，已隔离）：model=${info.model}${info.sessionId !== undefined ? ` session=${info.sessionId}` : ''}——${err instanceof Error ? err.message : String(err)}`,
      );
    },
  });

  /**
   * usage 桥接落账（04 §5 记账桥接单点——2026-09-13 复盘修复 #41/#44 定形注①）：
   * settled 回执窗扫 (seqFromLaunch, settle] 的 assistant/message 逐条转抄
   * llm/usage（真源仍是 assistant 落账位——桥接投影零改写；05 §1.1 表注）。
   * callId `run:<sid>:<seq>`（与 run CLI 旧桥接同形平移零迁移）；priority 随
   * run 级 backgroundLane（「前台花销照入账」就此收口——TUI/webui/issue/SDK
   * /run CLI 五入口统一）。model 实录优先同律（05 §1.1）：载荷自带
   * provider+model 拼全形、缺席回落请求标识。run-entry --background 块与
   * scheduler-tick recordBackgroundUsage 两处旧扫已退役（同窗同键防双计）。
   */
  const bridgeUsageLedger = (log: SessionLog, modelSpec: string, receipt: RunSettledReceipt): void => {
    let ledgered = false;
    for (const event of log.events()) {
      if (event.seq <= receipt.seqFromLaunch || event.type !== 'assistant/message') continue;
      const data = event.data as { usage?: Usage; provider?: string; model?: string };
      const usage = data.usage;
      if (usage === undefined) continue; // 无计量不造零账
      ledgered = true; // 有笔标志（无计量 continue 形不置位——零账窗自然零信号）
      log.append('llm/usage', {
        callId: `run:${receipt.sessionId}:${event.seq}`,
        // model 实录优先（05 §1.1——与 complete 路 onUsage 同律）：载荷自带
        // provider+model 拼全形（响应实录随事件落位），缺席回落请求标识
        model: ledgerModelOf(data.provider, data.model, modelSpec),
        usage: usageBucketsOf(usage),
        priority: receipt.backgroundLane ? 'background' : 'foreground',
      } satisfies LlmUsageEventData);
      // 当日缓存增量（仅后台道进闸门口径；先经读面确保日键已初始化——
      // 未初始化时磁盘聚合随后自会收编本笔，双计不生）
      if (receipt.backgroundLane) {
        void backgroundSpentToday();
        if (spentDayStart === startOfTodayMs()) spentCached += usage.input + usage.output;
      }
      // 全道呈现缓存增量（车道不过滤——前台 run 笔也进今日账面；同双计
      // 不生律）
      void allLanesSpentToday();
      if (allSpentDayStart === startOfTodayMs()) allSpentCached += usage.input + usage.output;
      // 会话累计增量直推（07 §4.1 注⑪⑥a——本 run 归属会话，桥接单点窗扫
      // 同笔同源；仅已初始化条目推进——双计不生律同上）
      bumpSessionSpent(receipt.sessionId, usage.input + usage.output);
    }
    // 有笔才通知（07 §4.1 注⑪⑥a 会话累计订阅面——本函数同步、循环收尾即
    // 通知，通知时点后于全部缓存推进；多笔窗一次通知，订阅者现拉即窗终值）
    if (ledgered) {
      notifySessionUsageLedgered();
    }
  };

  /**
   * 活体事件两腿同发的两腿核心（04 §2 2026-12-09 上下文压缩进度呈现批注 ④——驱动闭包 emitLive
   * 与压缩进度 seam 共用的**同一两腿函数**，禁两处各写一遍）：通道腿 channels.emit 在先、外部汇
   * 腿尾调；两腿各自异常隔离（通道腿 try / catch、外部汇腿同步 try / catch + 异步 Promise
   * .catch——warn 不反噬）。externalEventSink 缺席 = 仅通道腿、零抛错（无驱动会话形）。
   * channels 晚于本构造位声明——TDZ 晚绑（只在事件发射期调用、构造期零调用）。
   */
  const emitLiveTwoLegs = (
    sessionId: string,
    event: AgentEvent,
    externalEventSink: AgentEventSink | undefined,
  ): void => {
    // 通道腿异常隔离（03 §10.6 2026-12-04 彻底收官批丙①）：与下方外部汇腿对称隔离——
    // 即便 channels.emit 自身同步抛错也不阻断 externalEventSink 或驱动终态收口
    try {
      channels.emit({ sessionId, event });
    } catch (err) {
      warn(`会话事件通道推送抛错（已隔离）：${err instanceof Error ? err.message : String(err)}`);
    }
    // 外部汇尾调（07 §4.1 V-0 注①供数链——子代理重试计数供数桥）：
    // channels.emit 之后 + 异常隔离（warn 不反卷驱动事件流；sink 返回
    // Promise 的异步腿同样兜住——防 unhandledRejection）
    if (externalEventSink !== undefined) {
      try {
        Promise.resolve(externalEventSink(event)).catch((err) =>
          warn(`会话事件外部汇异步抛错（已隔离）：${err instanceof Error ? err.message : String(err)}`),
        );
      } catch (err) {
        warn(`会话事件外部汇抛错（已隔离）：${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };

  /**
   * 栈级 per-session 外部汇登记面（同批注 ④——两腿在装配点的可达形不对称：外部汇是驱动
   * 工厂入参 onEvent 的闭包、压缩服务在工厂之外装配无句柄）：驱动工厂把 externalEventSink
   * 按 sessionId 登记（携所属驱动——摘除时的身份闸）；同会话重装配 = 后写覆盖（新驱动无
   * onEvent 即摘）；随驱动处置摘除（manager 会话关闭收口 seam——retire 成功路 + dispose
   * 全量拆解路两路同发）。摘除只认登记所属驱动已 dismantle 的件——旧驱动处置不得摘除新登记。
   * 后写覆盖 / 不携即摘 / 身份闸摘除三行是规范字面防御位——经会话管理器结构上不可达（驱动
   * 工厂的唯一调用位在 manager 的登记尾 adopt，旧驱动的处置不晚于新登记的建立）、防手写装配序。
   * 进度 seam 按会话 id 取用；无登记 = 仅通道腿。
   */
  const externalEventSinks = new Map<string, { readonly sink: AgentEventSink; readonly driver: ConversationDriver }>();

  /** 驱动处置摘除（身份闸：登记所属驱动已 dismantle 才摘——新驱动的登记不被旧驱动的处置摘走） */
  const unregisterExternalEventSink = (sessionId: string): void => {
    const registered = externalEventSinks.get(sessionId);
    if (registered !== undefined && registered.driver.dismantled) externalEventSinks.delete(sessionId);
  };

  // ③ compaction：SummaryChannel 适配（maxChars 由 prompt 指令承载 + ②1 批
  // 摘要专用输出预算 maxTokens 覆盖透传 + finishReason 映射；输出防御性截断兜底）。阈值触发器接线：run 终态
  // 订阅 → handleRunSettled（真 token 笔从日志末条 assistant 计量供笔——见
  // lastUsageFactOf；注入位在则为测试替身/装配覆盖）。
  // U4-3 三 seam 容器位：席位容器（getConfig/getProvider 晚绑定——plugin-boot
  // fork 绑定装载面）+ 接管缝派发包装（waterfall + 归因箱种子/读末位）。
  // 注：options.compaction 注入覆盖时席位容器仍外露（绑定面照常可达）——注入
  // 替身不走 seam，容器位对其无效果（测试覆盖语义）。
  // 席位容器的 warn 面接栈级 warn（批 D·④：只设退役别名 materialBudgetChars 的一次
  // 提示迁移走 logger——缺省 stderr 直写只在直装形出现）
  const compactionSlots = createCompactionSlots({ warn });
  const dispatchBeforeCompact = async (input: SessionBeforeCompactInput): Promise<BeforeCompactResult> => {
    // 零监听器直通（boot 未跑/词未注册形——waterfall 面词缺席即拒，守卫免炸）
    if (!dispatch.isRegistered('session_before_compact')) return { value: input };
    // 归因箱种子：symbol 键随值链 spread 传播（改写必新建对象律）——plugin-context
    // 钩子包装层逐跳记名（mark）/铸造（forge），出口读末位改写者
    const box: BeforeCompactAttribution = {};
    const seeded = Object.assign({}, input, { [BEFORE_COMPACT_ATTRIB]: box });
    const value = await dispatch.waterfall<SessionBeforeCompactInput>('session_before_compact', seeded);
    return box.lastAdjustedBy === undefined ? { value } : { value, lastAdjustedBy: box.lastAdjustedBy };
  };
  /** 结算拍豁免集（落账静默期律的忙判定豁免——见下方 isBusy 注释） */
  const settlingSessions = new Set<string>();
  const compaction: CompactionService =
    options.compaction ??
    createCompactionService({
      channel: {
        // 第二参透传（04 §3.7 2026-12-09 上下文压缩进度呈现批注 ②）+ ②1 批 maxTokens 覆盖例外
        // 与 finishReason 映射（04 §3.7 / §5）：摘要专用输出预算透传给 llm.complete；
        // stopReason === 'length' 映射为 finishReason='length'（质量闸截断拒消费位）
        complete: async ({ prompt, maxChars, maxTokens, sessionId }, completeOptions) => {
          // 实际发包模型 = 栈基线 currentModel：当会话级切模型导致会话 maxTokens 大于基线模型上限时
          // 按实际发送模型目录上限夹紧，防上游因超出实际发包模型 maxTokens 报 400
          const channelCap = maxTokensOfModel(currentModel);
          const boundedMaxTokens =
            maxTokens !== undefined && channelCap !== undefined
              ? Math.min(maxTokens, Math.floor(channelCap))
              : maxTokens;
          const result = await llm.complete({
            messages: [{ role: 'user', content: prompt, timestamp: Date.now() }],
            priority: 'foreground',
            ...(boundedMaxTokens !== undefined ? { maxTokens: boundedMaxTokens } : {}),
            // 单发计量归因（04 §5 mq）：sessionId 穿线 → metering 声明（真源在
            // 调用方 service 侧 runHost——本适配器只透传）
            ...(sessionId !== undefined ? { metering: { sessionId } } : {}),
            ...(completeOptions?.onProgress !== undefined ? { onProgress: completeOptions.onProgress } : {}),
          });
          // 文本块拼接 + 预算截断（防御位——prompt 指令是主预算通道）
          const text = result.message.content
            .filter((block): block is { type: 'text'; text: string } => block.type === 'text')
            .map((block) => block.text)
            .join('');
          // 注：llm.complete 对 stopReason='error'|'aborted' 已抛 LLM_COMPLETE_FAILED，
          // 下方 error 分支为防御位（兜底未来扩展或自定义单发通道）
          const finishReason =
            result.message.stopReason === 'length'
              ? 'length'
              : result.message.stopReason === 'error' || result.message.stopReason === 'aborted'
                ? 'error'
                : 'stop';
          return { text: text.length > maxChars ? text.slice(0, maxChars) : text, finishReason };
        },
      },
      getConfig: compactionSlots.getConfig,
      getProvider: compactionSlots.getProvider,
      onBeforeCompact: dispatchBeforeCompact,
      // 会话忙判定（05 §2.1 触发两段式段 2026-12-05 落账静默期律批注②）：该会话
      // 驱动有在飞 run = 非静默期——阈值路 / 手动路的落账暂存，下一次结算（结算钩子
      // 嵌在驱动结算链首拍：在飞位已清、排队后继尚未起拍）或溢出腿入口兑现。修前
      // 压缩在 run 在飞期落账：在飞 run 的 timeline 活数组是入口重播种时的投影镜像，
      // 其下一请求即请求关口总拍红（真栈实证）。manager 晚于本构造位声明——TDZ 晚绑
      // （回调只在压缩链执行期触发，构造期零调用；下方 onManualQueuedSettled 同式）。
      // 结算拍豁免（settlingSessions）：下方 onRunSettled 订阅嵌在驱动 runTurns 的
      // finally——此刻 run 体已收场、其后驱动不再落账，但在飞位要到结算链首拍才清；
      // 订阅体内把该会话记入豁免集，兑现位（handleRunSettled 头部）据此判静默期
      isBusy: (log) => !settlingSessions.has(log.sessionId) && manager.driverOf(log.sessionId)?.running === true,
      // 生效窗口取值器（05 §2.1 装配四件行尾 2026-12-06 批注〔批 E 对端〕——服务组装选项
      // contextWindowOf；单向依赖 compaction → session 不变、仍在 host）：溢出路 = 触发
      // 请求的窗口（末条响应实录模型的窗口——与静默溢出观测位 observeSilentOverflow 同
      // 取值式；实录位缺席回落会话现模型）；阈值路供笔缺席 / 手动路 = 会话现模型的窗口
      // （driverModelOf 三级优先序——判阈供笔位同源）；窗口值 = 栈级目录点查闭包
      // contextWindowOfModel（目录声明 > 配置槽 fallbackWindowTokens 活值 > 静态常量）。
      // 并集预算 U = UNION_BUDGET_RATIO × 本窗（阈值 / 手动路）、降级序判据预算随窗（三路）
      // 在服务侧消费。contextWindowOfModel / driverModelOf / ledgerModelOf /
      // lastAssistantRecordOf 晚于本构造位声明——TDZ 晚绑（回调只在压缩链执行期触发、
      // 构造期零调用；上方 isBusy 同式）
      contextWindowOf: (log, path) => {
        if (path === 'overflow') {
          const record = lastAssistantRecordOf(log);
          if (record !== undefined) {
            return contextWindowOfModel(
              ledgerModelOf(
                typeof record.provider === 'string' ? record.provider : undefined,
                typeof record.model === 'string' ? record.model : undefined,
                driverModelOf(log.sessionId, log),
              ),
            );
          }
        }
        return contextWindowOfModel(driverModelOf(log.sessionId, log));
      },
      // 生效输出上限取值器（②1 批——05 §2.1 触发双条件输出预留 & 04 §5 摘要输出预算覆盖例外）：
      // 与 contextWindowOf 同源同路分叉——目录 Model.maxTokens 已按「按模型覆盖 > 渠道级 >
      // 占位 8_192」三级解析（createCustomChannelProvider）；目录缺席返 undefined（服务侧回落占位）
      effectiveMaxTokensOf: (log, path) => {
        if (path === 'overflow') {
          const record = lastAssistantRecordOf(log);
          if (record !== undefined) {
            return maxTokensOfModel(
              ledgerModelOf(
                typeof record.provider === 'string' ? record.provider : undefined,
                typeof record.model === 'string' ? record.model : undefined,
                driverModelOf(log.sessionId, log),
              ),
            );
          }
        }
        return maxTokensOfModel(driverModelOf(log.sessionId, log));
      },
      // 排队兑现告知接线（07 B2 批 2——05 §2.2 第 6 条 onManualQueuedSettled
      // seam 的 host 消费位）：排干执行完成的回执经通道 notify 归因 'compact'
      // 回流（与 /export 回执同律）。三值档文案单源 host/compact-cmd：
      // compacted 档数字优先取事件载荷（end 载荷同笔携带）；failed 档原因句
      // 事件携带位在场优先（兑现丢弃形），缺席经日志末条 end 同笔补读（driverOf
      // 活体真源；回写后必在场）。channels/manager 均晚于本构造位声明——TDZ 晚绑
      // （回调只在 run 终态排干时触发，构造期零调用；channels 选项闭包同位
      // 先例）。回调异常已在服务侧隔离（emitManualSettled try/catch warn——
      // 单消费者故障不反噬排干路径，本处零包装）。'compacted' 兑现档另触
      // 完成尾强制重画（07 B2 定形注挂账销账——B2R：与命令腿 deps.repaint
      // 同位同义——投影已变，聚焦者清屏重画使分隔行即时呈现）；refresh 拉
      // 投影 fail-loud 拒绝折 warn 回执——emitManualSettled 的 try/catch 是
      // 同步隔离，裸 void 弃接会让异步 rejection 逃成 unhandledRejection
      //（focus 弃接洞同族——先例在案）
      onManualQueuedSettled: (event) => {
        const log = manager.driverOf(event.sessionId)?.session;
        const endFacts = log !== undefined ? lastCompactionEndFactsOf(log.events()) : undefined;
        // 事实件映射单源 host/compact-cmd：failed 档原因句优先事件携带位（落账静默期律的
        // 「兑现丢弃」形零 durable 事件——读日志只会读到陈旧的旧 end），缺席回落日志补读
        void channels.notify(event.sessionId, compactOutcomeText(event.outcome, manualSettledFactsOf(event, endFacts)));
        if (event.outcome === 'compacted') {
          void channels.refresh(event.sessionId).catch((err: unknown) => {
            warn(`压缩后重画失败（${event.sessionId}）：${err instanceof Error ? err.message : String(err)}`);
          });
        }
      },
      // 压缩进度帧两腿同发（04 §2 2026-12-09 上下文压缩进度呈现批注 ④——05 §2.1 同日批注 ①）：
      // channels.emit 腿由本装配点直发；外部汇腿经栈级 per-session 登记面取用（外部汇是驱动
      // 工厂入参闭包、本装配点不可直达）；无登记 = 仅通道腿。两腿同发与异常隔离取
      // emitLiveTwoLegs（与驱动闭包 emitLive 同一函数）。回调异常已在服务侧隔离（进度发射
      // try/catch warn）——两腿各自隔离是第二道。externalEventSinks 晚绑（压缩链执行期才
      // 读、构造期零调用）
      onProgress: (sessionId, event) => emitLiveTwoLegs(sessionId, event, externalEventSinks.get(sessionId)?.sink),
      warn,
    });

  // ④ channels 通道核（投影源在⑤驱动登记之后才被调用——闭包前向引用安全）。
  // 泛型钉 ProjectionReadMessage（带 seq 形——挖掘 31 轮 [1] 审批决策行按 seq 归位
  // 需消息锚；批 D·⑤ 起兼携压缩分隔行判据位——生效摘要载体贴
  // compactionSurfaceApplied）：两注入切 projectionWithSeqOf（副本增位——Message
  // 契约形零改动，宽形向下兼容窄消费位；模型 timeline 种子不经 channels 仍走
  // projectionOf 零 seq 零判据位）
  // 机器注入 source 族镜像（挖掘 35 轮 B5——/sessions 尾段预览 user 侧过滤）：
  // transcript MACHINE_INJECTED_USER_SOURCES 同集镜像（呈现判据同律；tui 内
  // 件私有集不扩公开面——词表改两处同步）
  const MIRRORED_INJECTED_USER_SOURCES: ReadonlySet<string> = new Set([
    'subagent-settled',
    'subagent-approval-pending',
    'compaction',
    'length-continuation',
  ]);

  // ④' 敏感值兜底扫描集（04 §7 执行段 2026-09-08 落码定形⑤ + 挖掘 37 轮
  // 件 3 双消费）：credentials 库 live 读——出口消毒值基腿（管道链尾消毒步）
  // 与 UiCore answerOf 产出口掩码值基腿（落史段）**同源装配**（单闭包双消费
  // ——多会话共享），工具执行期间新入库凭证同受覆盖。单行解密失败跳过
  // 不连坐（其余行照常参与——行级隔离）；库整体故障抛给管道侧 catch 降级纯
  // 模式腿（降级诚实）。长度 ≥8 过滤在 redactKnownSecretValues 内执法（短值
  // 误伤普通文本的灾难面控制）。**定义位在 createChannels 调用前**（件 3
  // 装配序——answerOf 腿穿线需要前向可引用）。
  const sensitiveValues = (): string[] => {
    const values: string[] = [];
    for (const row of options.runtime.persistence.store.listCredentialProviders()) {
      try {
        const entry = options.runtime.persistence.store.getCredential(row.namespace, row.provider);
        if (entry !== undefined && entry.apiKey.length > 0) values.push(entry.apiKey);
      } catch {
        /* 单行坏（解密不匹配等）跳过——消毒面按行降级，不炸 provider */
      }
    }
    return values;
  };

  // 显式标注类型（R34 起 sessions / sessionsTotal 闭包晚绑定引用 channels.focusedId
  // 解析 cwd 过滤锚——自引用初始化器须显式类型防 TS7022 隐式 any）
  const channels: ChannelsService<ProjectionReadMessage> = createChannels<ProjectionReadMessage>({
    fetchProjection: (sessionId) => projectionWithSeqOf(sessionId),
    history: (sessionId) => projectionWithSeqOf(sessionId),
    // /memory 注册位（06 §7——mm 批）：库座在位即注册（persistence 在场 ⇒
    // memory 件将装载；件缺席形由命令 handler 的 notify 降级提示诚实兜底）
    memory: true,
    // /sessions 清单注入（07 §4.1 R7 批 10k）：manager 分页行 + 活跃位投影
    // （复合序 updated_at DESC, id DESC 单源——listPage ORDER BY 定序，装配位
    // 不再 sort；listActive 空集时全 inactive 如实呈现；挖掘 51 轮件 A 分页形）。
    // 53 轮件 B：TUI 装配显式钉活跃视图（view ?? 'active'——清单与总数同
    // 过滤；视图域与游标分页域正交，同视图内续页）。
    // R34 / R185 工具栏第三参（07 §4.1 L220 批注）：scope 三态 cwd / repo / all
    // （缺省 cwd——UI_SESSION_LIST_DEFAULT_QUERY 单源）+ sort 排序键 + originScope
    // 来源过滤独立位（缺省 interactive 仅人面来源）。
    // - cwd 锚 = 聚焦会话工作区根（活体镜像优先——03 §10.7「锚不能走库读」律，
    //   manager.workspaceRootOf；焦点空悬 / 无锚回落栈级锚；**取登记值原样不再
    //   归一**——库行 workspace_root 即建会话时传入的同一字面值，再归一反与行失配
    //   〔macOS /var 符链谱〕）；
    // - repo = 同 git 仓库全部 linked worktree 检出根 IN 谓词（linkedWorktreeRoots——
    //   复现 codex git-utils/src/worktree.rs:93-134 linked_worktree_cwds：当前锚 +
    //   规范化锚 + 主仓根 + common_dir/worktrees/*/gitdir 指向的各检出根，realpath
    //   去重；非 git 目录 / 单工作树仓回落 cwd 语义）；回执 repoFilterAvailable =
    //   规范化去重后 > 1（呈现件据此渲染 Repo 值并在环行经过）；
    // - 谓词经 runtime.persistence 直落 store（manager.listPage / countSessions 的
    //   选项型未扩——透传层零改，persistence 同一门面）。
    // channels 本位晚绑定——闭包调时已建
    sessions: (cursor, view, query) => {
      const effectiveView = view ?? 'active';
      const sort = query?.sort ?? UI_SESSION_LIST_DEFAULT_QUERY.sort;
      const scope = query?.scope ?? UI_SESSION_LIST_DEFAULT_QUERY.scope;
      const originScope = query?.originScope ?? UI_SESSION_LIST_DEFAULT_QUERY.originScope;
      const anchor = manager.workspaceRootOf(channels.focusedId ?? undefined) ?? workspaceAnchor();
      // Repo 档探测（每次拉取即时探测，确保首拉 cwd 态即知 Repo 档是否可用）
      const repo = linkedWorktreeRoots(anchor);
      const repoFilterAvailable = repo !== null && repo.checkouts > 1;
      const workspaceFilter =
        scope === 'all'
          ? {}
          : scope === 'repo'
            ? { workspaceRoots: repoFilterAvailable ? repo.roots : [anchor] }
            : { workspaceRoot: anchor };
      const origins = originScope === 'all' ? undefined : HUMAN_SESSION_ORIGINS;
      const active = new Set(manager.listActive().map((entry) => entry.sessionId));
      // R175（07 篇 L220 批注）：picker 路页大小 25（codex resume_picker.rs:101 PAGE_SIZE
      // 同值）——store 缺省 100 不动（manager.list 旧读面五消费面零动）；首拉与续页同键
      const page = options.runtime.persistence.listSessionsPage({
        ...(cursor !== undefined ? { cursor } : {}),
        view: effectiveView,
        sort,
        limit: SESSION_PICKER_PAGE_SIZE,
        ...workspaceFilter,
        ...(origins !== undefined ? { origins } : {}),
      });
      // 分支数据腿（R174——07 篇 L220 批注「清单拉取时按 workspaceRoot 现读」）：语义 =
      // 现行支名而非会话期快照（主控裁取甲 live read——有意偏离登记）；按 root 一拉一读
      // （同页同根会话共享一次读盘；非 git / detached / 缺席 → undefined 呈斜体 no branch）
      const branchByRoot = new Map<string, string | undefined>();
      return Promise.resolve({
        rows: page.rows.map((row) => {
          let branch: string | undefined;
          if (row.workspaceRoot !== undefined) {
            if (!branchByRoot.has(row.workspaceRoot)) {
              branchByRoot.set(row.workspaceRoot, readGitHead(row.workspaceRoot).branch ?? undefined);
            }
            branch = branchByRoot.get(row.workspaceRoot);
          }
          return {
            id: row.id,
            // 读路合并单源（05 §9 v13 分家③）：显式题优先、首问快照兜底
            title: sessionDisplayTitleOf(row),
            workspaceRoot: row.workspaceRoot,
            // R174：创建时间透传（Sort=created 日期列与展开详情块 Created 行数据源——store 已 SELECT）
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
            branch,
            active: active.has(row.id),
            // 来源位（R36——07 §4.1 L340 批注：清单行「子代理」标注的数据源，自库行直映）
            origin: row.origin,
            // 血缘父会话位（R187——07 篇 L220 批注「UiSessionSummary 增 parentId?」：
            // 分叉会话行左段后缀 dim「⟲ 分叉自 <父短id>」的数据源，自库行直映；非分叉 /
            // 无父 = 缺席不画）
            ...(row.parentId !== undefined ? { parentId: row.parentId } : {}),
            // 损坏降级位（R175 sessions-082——07 篇 L306 批注）：读面 loadSession 终态错
            // （PERSIST_DATA_CORRUPT）在册的会话标「已损坏」、不从清单移除；瞬时错不入册
            ...(corruptedSessions.has(row.id) ? { corrupted: true } : {}),
          };
        }),
        nextCursor: page.nextCursor,
        repoFilterAvailable,
        filterWorkspaceRoot: anchor,
      });
    },
    // /sessions 总数注入（B2 截断披露）：manager.list 默认 100 窗，超窗时
    // 切换器头行注记「N/M（仅显示最近）」——总数独立单源不随窗走；53 轮件 B
    // 视图参数同过滤（缺省同钉 'active'——与清单注入同一钉位）；R34 / R185
    // 目录过滤与来源过滤同律（「清单与总数同过滤」——锚解析与清单注入同式）
    sessionsTotal: (view, query) => {
      const effectiveView = view ?? 'active';
      const scope = query?.scope ?? UI_SESSION_LIST_DEFAULT_QUERY.scope;
      const originScope = query?.originScope ?? UI_SESSION_LIST_DEFAULT_QUERY.originScope;
      const anchor = manager.workspaceRootOf(channels.focusedId ?? undefined) ?? workspaceAnchor();
      const repo = scope === 'repo' ? linkedWorktreeRoots(anchor) : null;
      const repoFilterAvailable = repo !== null && repo.checkouts > 1;
      const workspaceFilter =
        scope === 'all'
          ? {}
          : scope === 'repo'
            ? { workspaceRoots: repoFilterAvailable ? repo.roots : [anchor] }
            : { workspaceRoot: anchor };
      const origins = originScope === 'all' ? undefined : HUMAN_SESSION_ORIGINS;
      return Promise.resolve(
        options.runtime.persistence.countSessions({
          view: effectiveView,
          ...workspaceFilter,
          ...(origins !== undefined ? { origins } : {}),
        }),
      );
    },
    // /usage 数据源注入（R7——同 projectionOf 双事实源纪律：驱动活体优先，
    // 未开回库装载；fold 口径 = 全 run 累计含被遮蔽 retry）
    usage: (sessionId) => {
      const log = manager.driverOf(sessionId)?.session ?? options.runtime.persistence.loadSession(sessionId).log;
      return Promise.resolve(foldSessionUsage(log.events()));
    },
    // /calls 数据源注入（07 §4.1 ZCode TUI 对标批 B3 定形注）：同 usage 双
    // 事实源纪律（驱动活体优先、未开回库装载——/rewind ③ 面板快照同谱）；
    // 快照档语义 = dispatch 时现读（开屏后新调用不进在场面板，重开重取）；
    // fold 产物 = 尾窗 50 行集 + 全量计数（截断披露真源）
    calls: (sessionId) => {
      const log = manager.driverOf(sessionId)?.session ?? options.runtime.persistence.loadSession(sessionId).log;
      return Promise.resolve(foldCallLedger(log.events()));
    },
    // /rename 写面注入（07 §4.1 2026-09-30 会话管理命令批）：净化+200 帽
    // 组合单源 clampTitleText（与 CLI `sessions rename` 第七动词同源——通道
    // 核只透传原始名，写面数据律归装配侧）；净化归空拒不落库；行在库即
    // updateSessionTitle 直写（changes>0），零消息活体会话（createSession
    // 零 I/O 行首事件才落库——TUI 刚开的新会话）走 stageSessionTitle 兜底
    // （活体挂题+行即预落），两路皆 miss 才诚实拒 missing
    renameSession: (sessionId, rawTitle) => {
      const clamped = clampTitleText(rawTitle);
      if (clamped === '') return Promise.resolve({ status: 'empty' } as const);
      return Promise.resolve(
        options.runtime.persistence.updateSessionTitle(sessionId, clamped) ||
          options.runtime.persistence.stageSessionTitle(sessionId, clamped)
          ? ({ status: 'ok', title: clamped } as const)
          : ({ status: 'missing' } as const),
      );
    },
    // /rename 现名读注入（07 L304 R181——无参预填现名 / 标题二分的数据源）：
    // manager.displayTitleOf 展示题读面（05 §9 v13 分家③读路合并单源——显式题 ??
    // 首问快照；行缺席 / 无题 → undefined → 核走「为会话命名」不预填）
    sessionTitleOf: (sessionId) => manager.displayTitleOf(sessionId),
    // /resume <id|名> 目标解析注入（07 L306 R178——resolveSessionTarget 纯函数单源
    // 〔UUID → ≥8 位短 id 前缀 → 人面来源精确名〕）：池 = 库行全集（listSessionsAll
    // 不截断——窗外行按名可命中）∪ 活体空白会话伪行（R175 sessions-045：零事件
    // 活体新会话无库行——不入池则按 id 续接被名解析判 missing 吞掉幂等例外）；
    // 映射 UiSessionTargetResolution（候选只需 id + 题——核只做呈现）
    resolveSessionTarget: (target) => {
      const rows: SessionTargetRow[] = options.runtime.persistence.listSessionsAll();
      const known = new Set(rows.map((row) => row.id));
      for (const active of manager.listActive()) {
        if (!known.has(active.sessionId)) rows.push({ id: active.sessionId, origin: active.origin });
      }
      const resolution = resolveSessionTarget(target, rows);
      return Promise.resolve(
        resolution.status === 'resolved'
          ? ({ status: 'resolved', sessionId: resolution.sessionId } as const)
          : resolution.status === 'ambiguous'
            ? ({
                status: 'ambiguous',
                candidates: resolution.candidates.map((row) => ({
                  id: row.id,
                  ...(sessionDisplayTitleOf(row) !== undefined ? { title: sessionDisplayTitleOf(row) } : {}),
                })),
              } as const)
            : ({ status: 'missing' } as const),
      );
    },
    // /resume 续接注入（07 §4.1 2026-09-30 会话管理命令批批2）：manager.open
    // 幂等续接（已 open 直达活体零成本——切焦即续接可写）。缺席判定走读面
    // 预检（store.getSessionRow）——open 的 loadSession 缺席抛 PERSIST_
    // DATA_CORRUPT（存储层 fail-loud 调用序 bug 语义，非本面词），不吞码折
    // false：真数据腐坏仍上抛呈报、不误报「会话不存在」；预检缺席才诚实拒
    // （零消息新会话行未落库——无可续接内容，拒与 /sessions 清单同口径）
    // 〔R175 sessions-045（07 篇 L306 批注）：预检增 manager.listActive() 活体腿——
    // 未动过的活体空白会话（driver 在场、行未落库）直达 manager.open 幂等复用
    // （codex resume_preparation.rs:48-97 live_blank_session 同义），对「缺席 id
    // 诚实拒」开活体例外〕
    resumeSession: (sessionId) => {
      if (
        options.runtime.persistence.store.getSessionRow(sessionId) === undefined &&
        !manager.listActive().some((entry) => entry.sessionId === sessionId)
      ) {
        return Promise.resolve(false);
      }
      try {
        manager.open(sessionId);
      } catch (err) {
        // 读盘终态错入册（R175 sessions-082——07 篇 L306 批注「loadSession 终态错清单行
        // 降级标」）：PERSIST_DATA_CORRUPT 家族 → /sessions 清单该行加 dim「已损坏」标、
        // 不从清单移除；瞬时错（IO 锁等）不入册不改态；错误原样上抛（不吞码）
        if (isDataCorruptError(err)) corruptedSessions.add(sessionId);
        throw err;
      }
      corruptedSessions.delete(sessionId); // 成功续接即摘陈标（会话已可读）
      return Promise.resolve(true);
    },
    // 会话删除注入（05 §2.5 会话删除编排定形注①②——注入模板 = resumeSession
    // 同款）：机器路 = manager.deleteSession 六步编排真身（busy 守卫→channels
    // 收口→登记拆除→物理三删→授予回收→焦点处置——seam 接线见 manager 构造
    // 位）；回执三态路由归通道核 wrapper（/sessions 面板删除键消费）
    deleteSession: (sessionId) => manager.deleteSession(sessionId),
    // 会话归档位翻注入（53 轮件 B 归档键〔R10 起 ctrl+a〕）：manager.archiveSession 位翻真身
    // （位翻非删行、归档纯视图性——无 busy 守卫驱动不拆）；回执三态路由归
    // 通道核 wrapper（archived/unarchived 静默就地滤行、missing warn）
    archiveSession: (sessionId, archive) => Promise.resolve({ status: manager.archiveSession(sessionId, archive) }),
    // 回溯编辑机器路注入（挖掘 36 轮件 8 回溯 fork 批——session-rewind-fork）：
    // manager.fork 显式 upToSeq 形——fork 边界 = beforeSeq−1 含位（所选消息不
    // 进新会话、原文回填重编辑；05 §5.1 钩子 veto 判后/洪水闸 + 04 §1 封印位
    // 全律承接，机制零改动纯新消费方）；vetoed 折通道核回执 warn 面，异常折
    // error 回执（foldErrorText 折面 + warn 日志——诚实面不静默）
    forkBeforeMessage: async (sessionId, beforeSeq) => {
      try {
        const outcome = await manager.fork(sessionId, { upToSeq: beforeSeq - 1 });
        if (outcome.status === 'vetoed') return { status: 'vetoed' } as const;
        // 分叉血缘 notice（07 L283 R187 翻档——「fork 时落 notice」：回看器 fork 路
        // 同接 conversation 层单源 helper；落点在消费位非 fork 体内〔05 §5.2 露头
        // 契约〕，父题取 manager 展示题读面——父无题只给短 id）
        const forkParentTitle = manager.displayTitleOf(sessionId);
        appendForkLineageNotice(outcome.driver.session, {
          parentId: sessionId,
          ...(forkParentTitle !== undefined ? { parentTitle: forkParentTitle } : {}),
        });
        return { status: 'forked', sessionId: outcome.sessionId } as const;
      } catch (err) {
        warn(`回溯 fork 失败（${sessionId} beforeSeq=${beforeSeq}）：${foldErrorText(err)}`);
        return { status: 'error', message: foldErrorText(err) } as const;
      }
    },
    // /sessions 尾段预览注入（挖掘 35 轮 B5——「（无题）」会话成片可辨）：
    // 投影读面过滤 user/assistant 正文消息取尾 6 条（升序旧→新）；user 侧
    // 滤机器注入族（subagent-settled/subagent-approval-pending/compaction——
    // transcript MACHINE_INJECTED_USER_SOURCES 同集镜像：主屏 user 块呈现
    // 判据同律，词表改两处同步）；单行化+200 字素帽归装配侧（载荷钳制，
    // 面板零折行知识）；空文跳过、空组归面板 empty 形
    sessionPreview: async (sessionId) => {
      const previews: Array<{ speaker: 'user' | 'assistant'; text: string }> = [];
      for (const message of await projectionWithSeqOf(sessionId)) {
        // 标准消息窄化（自定义角色注入——todo 快照等——零 source/content 形不进预览）
        if (!isStandardMessage(message)) continue;
        let speaker: 'user' | 'assistant';
        let text: string;
        if (message.role === 'user') {
          if (MIRRORED_INJECTED_USER_SOURCES.has(message.source ?? 'user')) continue;
          speaker = 'user';
          // 剪贴板附件批后 content 双形（纯文本 string / 附件块数组——块序
          // 取 text 块拼接，纯图附件归空文跳过）
          text =
            typeof message.content === 'string'
              ? message.content
              : message.content
                  .filter((block): block is { type: 'text'; text: string } => block.type === 'text')
                  .map((block) => block.text)
                  .join(' ');
        } else if (message.role === 'assistant') {
          speaker = 'assistant';
          text = message.content
            .filter((block): block is { type: 'text'; text: string } => block.type === 'text')
            .map((block) => block.text)
            .join(' ');
        } else continue; // toolResult 等角色不进预览
        if (speaker === 'user') {
          const first = text.split('\n')[0]?.trim() ?? '';
          if (first === '') continue; // 空文跳过（纯 thinking/toolCall 轮）
          previews.push({ speaker, text: Array.from(first).slice(0, 200).join('') });
        } else {
          // R174：assistant 预览保留多行 markdown 原文供面板 markdown 渲染折行（600 字素载荷帽）
          const trimmed = text.trim();
          if (trimmed === '') continue;
          previews.push({ speaker, text: Array.from(trimmed).slice(0, 600).join('') });
        }
      }
      return Promise.resolve(previews.slice(-6));
    },
    // /copy 数据源注入（挖掘 36 轮批 [2]——07 §4.1 定形注）：同 usage/calls 双
    // 事实源纪律（driver 活体优先、未开回库装载——/export eventsOf seam 同
    // 律）；末条带正文 assistant 正文 = lastResponseMarkdownOf 单源（/export
    // textOf 同律消毒——图块占位/段连接单源，重抄违单源）；快照档语义 =
    // dispatch 时现读，无订阅无推送面
    lastResponse: async (sessionId) => {
      const messages = await projectionWithSeqOf(sessionId);
      return lastResponseMarkdownOf(messages);
    },
    // ask 收场落史单汇点注入（挖掘 36 轮 [2]——07 §4.1 问答落史行）：UiCore
    // confirm/select/input 收场 → dispatch 总线词 ask/settled 广播（approval/
    // settled 同构——装配序晚绑定由总线解：UiCore 建于 createChannels、TUI
    // 后端建于 tui-entry，直连不可达）。webui/serve 路无订阅者零行为变
    //（emit 对零监听词是安全 no-op）。
    askSettledSink: (notice) => {
      void dispatch.emit(ASK_SETTLED_EVENT, notice);
    },
    // input/ask answerOf 掩码两腿之值基腿源（挖掘 37 轮件 3——04 §7 与出口
    // 消毒同源装配：上方 ④' 前移闭包，单闭包双消费）
    sensitiveValues,
  });

  // ④½ 会话维视图（e-2 观测腿——SessionView 纯派生读面）：数据三窄面全结构
  // 兼容直传（store.queryEvents/getSessionRow + manager.listActive 投影——前向
  // 闭包同 channels 律，首会话起跑时 manager 必已建）；消费位两会话工具族
  // （durable 形 per-session 闭包）+ 装配根 sessionLineage（订阅 tree 档过滤）
  const sessionStore = options.runtime.persistence.store;
  const sessionView = createSessionView({
    events: sessionStore,
    sessions: sessionStore,
    liveSessions: { listActive: () => manager.listActive() },
    workspaceRoot: workspaceAnchor,
  });

  // （值基腿闭包已前移至 createChannels 调用前 ④' 区——挖掘 37 轮件 3 装配
  // 序：answerOf 掩码腿穿线需要前向可引用，原位定义删除单源不破）

  // ⑤ SessionManager：DriverFactory 装配注入族全接线（model = per-fresh-session
  // 覆盖 ?? 栈缺省——create init.model 透传位，触发器 starter 载体，C 批 C-3；
  // systemPrompt/shapeTools/askApproval = 批 19c-1 per-session 装配覆盖通道——
  // in-process 子代理工厂消费位：系统提示覆盖、派生面白名单整形、审批升父面；
  // extraTools = 会话维追加工具面（成熟度缺口 #5——issue 起会腿消费位：件注册
  // 的只读工具面经 open 域管道注册位并入，真三段管道零旁路）
  /**
   * 栈级模型目录点查闭包（04 §2 E-4 批；05 §2.1「真值供笔定形注」2026-12-05 批注
   * 【批 A·④】；07 篇 §4.1 注⑪底栏行尾 2026-12-05 批注【真源句】——「上下文自动
   * 压缩修复——批 D 上下文槽三面同源真源句与呈现补全」。批 D·⑥ 起本注引述改指该
   * 批注：原引「07 注⑪⑥(b) 缺席兜底 200k + 估算档与呈现档同分母」在 07 正文检索
   * 不到）：返回模型的上下文窗口 token 数——上下文槽呈现供数位
   * （context_usage.maxTokens）与自动压缩判阈供笔位（分母）**共用**，
   * 「判阈 / 呈现 / 估算三面同分子同分母——用户看到多少就是判阈看到多少」的
   * 装配落点（修前判阈供笔从不携窗、分母恒取回退值 200K，与底栏读数脱钩）。
   *
   * 解析序 = 目录声明值（getModel 面 contextWindow 字段——registerProvider 增补
   * 即刻可见）> 配置槽 fallbackWindowTokens 活值（getConfig() 现取——运行时
   * ctx.compaction.setConfig 调值即刻可见，晚绑定安全）> 静态回退常量。槽读
   * 异常 / 字段坏形降级静态常量（fail-open——呈现档不因配置坏形炸）。
   */
  const contextWindowOfModel = (model: string): number => {
    const fromDirectory = llm.getModel(model)?.contextWindow;
    if (fromDirectory !== undefined) return fromDirectory;
    // 兜底腿活槽取（分母单源不二设）；缺省/坏形降 DEFAULT 静态常量
    try {
      const tuned = compactionSlots.getConfig().fallbackWindowTokens;
      if (typeof tuned === 'number' && Number.isFinite(tuned) && tuned > 0) return tuned;
    } catch {
      // 槽读抛（席位容器坏形）——降级常量（呈现面 fail-open）
    }
    return DEFAULT_COMPACTION_CONFIG.fallbackWindowTokens;
  };

  /** 栈级目录点查闭包——模型生效输出上限 maxTokens（按模型覆盖 > 渠道级 > 占位 8_192 已收口于 Model.maxTokens） */
  const maxTokensOfModel = (model: string): number | undefined => {
    const fromDirectory = llm.getModel(model)?.maxTokens;
    return typeof fromDirectory === 'number' && Number.isFinite(fromDirectory) && fromDirectory > 0
      ? fromDirectory
      : undefined;
  };

  /**
   * 计划准入态控制器（③B 批，03 §10.5 / 04 §9 ⑧ / 05 §1.1/§4/§9）：宿主单真身。
   * 内存模式无数据目录（dataDir === null）时诚实缺席 undefined（与 attachments 附件库同律）。
   */
  const planController: PlanController | undefined =
    options.runtime.dataDir !== null
      ? createPlanController({
          dataDir: options.runtime.dataDir,
          getEntryMode: () => options.planModeEntry ?? 'manual',
          getSnapshotMaxTokens: () => options.planSnapshotMaxTokens ?? PLAN_SNAPSHOT_DEFAULT_MAX_TOKENS,
          hasQuestionsBackend: () => channels.hasQuestionsBackend(),
          askQuestions: (sessionId, questions, askOpts) => channels.questions(sessionId, questions, askOpts),
          contextWindowOf: (log) => contextWindowOfModel(driverModelOf(log.sessionId, log)),
          compactForOverflow: (log) => compaction.compactForOverflow(log),
          deliverApprovedPlan: (log, message) => {
            const drv = manager.driverOf(log.sessionId);
            if (drv === undefined) return false;
            void drv.deliverApprovedPlan(message).catch((err: unknown) => {
              warn(
                `已批准计划注入实现轮失败（session=${log.sessionId}）：${err instanceof Error ? err.message : String(err)}`,
              );
            });
            return true;
          },
          isDriverRunning: (log) => manager.driverOf(log.sessionId)?.running === true,
          scheduleAfterToolBatch: (log, task, onDiscard) => {
            const drv = manager.driverOf(log.sessionId);
            if (drv === undefined) return false;
            return drv.scheduleAfterToolBatch(task, onDiscard);
          },
          syncTimeline: (log) => {
            manager.driverOf(log.sessionId)?.syncTimelineFromLog();
          },
          flush: () => options.runtime.persistence.flush(),
          warn,
        })
      : undefined;

  /**
   * 驱动在场形的会话生效模型：per-session 显式覆盖 ?? 会话模型 fold 现值 ?? 栈
   * 基线——与驱动装配的模型取值器同语义（三级优先序单源 resolveSessionModelOr
   * Baseline）。判阈供笔取窗按它取（05 §2.1「真值供笔定形注」批注——会话当前
   * 模型，与驱动每 run 起跑的取值同式）。
   */
  const driverModelOf = (sessionId: string, log: SessionLog): string =>
    sessionModelOverrides.get(sessionId) ?? resolveSessionModelOrBaseline(log);

  const createDriver: DriverFactory = ({
    session,
    model: sessionModel,
    systemPrompt,
    shapeTools,
    askApproval,
    extraTools,
    onEvent: externalEventSink,
  }) => {
    const sessionId = session.sessionId;
    // per-session 模型覆盖登记镜像（03 §10.4 ② 能力门读面）：携覆盖则记、
    // 不携则摘——sessionModelOf 读面与驱动装配同语义
    if (sessionModel !== undefined) sessionModelOverrides.set(sessionId, sessionModel);
    else sessionModelOverrides.delete(sessionId);
    // 会话锚源 = 登记行 workspaceRoot（03 §10.7 六役定形注）：驱动工厂每次
    // 起会（create/open/fork）自日志活体取锚传入工具装配——issue 起
    // headless 会话的 worktree 路径经此落位（修前恒栈级 canonical 仓根，
    // 相对路径解析锚错根）。行无 workspaceRoot（普通会话）回落栈级锚不变。
    // 锚自 durable 登记行经 SessionLog 活体直达——纯内存通道律不破（值源
    // 是行非新增通道；createSession 零 I/O，行首事件才落库，故不走库读）。
    const rowWorkspaceRoot = session.workspaceRoot;
    const sessionWorkspace = rowWorkspaceRoot !== undefined ? () => rowWorkspaceRoot : workspaceAnchor;
    // 粘滞持有入位前移（04 §5 mq-2 勘正——四役漏扫修复批）：「见过活体」自
    // 驱动创建/开期即算——manager create/open/fork 共尾 adopt 均经本工厂，
    // 创建即持，补齐「首 run 在飞、尚无被观测 settle 即退役」窗（该窗
    // live/hold 双空 → onUsage 走 detached loadSession 从滞后库铸第二内存
    // 日志 = per-session seq 双计数器撞车；goal 沉淀单发恰在 run 组装期发起、
    // 无先导 settle 同窗）。settle 观测保留「逐次刷新取最新活体」既有语义
    //（onRunSettled 订阅位）；持有驱逐随 retire 清账翻档（05 retire 清账律
    // ——第十一轮：retire 收口序内摘持有，头注见上）。
    meteringLogHold.set(sessionId, session);
    // 审批桥：driver 与 open 域工具共用同一 per-session ask 面（07 §4.3 提问队列）；
    // 工厂注入覆盖在场时胜出（委派边界①——子会话审批落父会话呈现面，04 §10）
    const askFace =
      askApproval ??
      ((request: ApprovalAskRequest, opts?: { signal?: AbortSignal }) =>
        channels.askApproval(sessionId, request, opts));
    let tools: readonly AgentTool[] | undefined;
    let settleApprovals: (() => void) | undefined;
    // 工具归因取值器（T9 案一批 t-1——tool/call 载荷 owner 位）：assembly
    // 在场时从会话注册表构造（listFor 两层并集 live 查询——覆盖装配后动态
    // 注册）；memory 形（无工具面）保持 undefined——纯对话 run 无 tool/call
    let resolveToolOwner: ((name: string) => string | undefined) | undefined;
    // 请求边界工具面对账供应商（pi-3 件 A——04 §4 装配接线义务）：非 memory
    // 形块内构造（assembly 闭包捕获）；memory 形保持 undefined（无工具面零
    // 对账源）。驱动每请求组装时调用（agent_pre_step 瀑布后）——未变返同
    // 引用、有变重取投影（tools 重赋 → backgroundTools 供应商同闭包随活，
    // 后台车道换新同步穿透）
    // 会话活体汇单源（04 §2 2026-12-03 ACP 挂账清零批丁③）：驱动 onEvent 与守门放行上抛
    // （tool_execution_admitted）共用同一闭包——channels 腿 + 外部汇腿两腿同发，子代理会话的
    // 父面供数桥同蒙。此前内联于驱动 onEvent 选项位；admitted 发射位在 tools 管道（驱动
    // onLiveEvent 之外），不提出来就会绕过外部汇腿
    const emitLive = (event: AgentEvent): void => {
      // provider 失败指路呈现面 enrich（07 §5 扩面笔——见
      // providerGuidanceForMessageEvent 头注；auth 族不入/档案实录原文同注）。
      // 诊断上下文惰性现算（2026-12-10 模型解析指路批——04 §5 批注）：只在
      // message_end 携 errorMessage 的失败形才读盘（happy path 零 IO）；
      // settings 可中途改（向导写盘），失败时点现读即现状不缓存。
      let guided: AgentEvent | undefined;
      const errorMessage =
        event.type === 'message_end'
          ? (event.message as { errorMessage?: string }).errorMessage
          : event.type === 'agent_end' && event.status === 'failed'
            ? event.errorMessage
            : undefined;
      if (errorMessage) {
        const spec = sessionModel ?? resolveSessionModelOrBaseline(session);
        const context = errorMessage.includes('[LLM_MODEL_NOT_FOUND]') ? modelResolutionContext(spec) : undefined;
        guided = providerGuidanceForMessageEvent(event, spec, context);
      }
      // 两腿同发取栈级两腿核心 emitLiveTwoLegs（04 §2 2026-12-09 上下文压缩进度呈现批注 ④
      // ——压缩进度 seam 与本闭包同一函数；通道腿在先 + 两腿异常隔离见其定义，禁两处各写一遍）
      emitLiveTwoLegs(sessionId, guided ?? event, externalEventSink);
    };
    let refreshToolFace: (() => readonly AgentTool[]) | undefined;
    if (options.runtime.dataDir !== null) {
      // goal 段换装（批 19c-3——03 §10.5）：goal 件在场 + 锚注入在位 →
      // per-session 扩展 todo 工具替换内置件（openTools todoTool 注入位——
      // 词面独立律 conversation 域零 goal 知识；未装载/锚缺席 = 内置件）
      const goalFace = scope.tryGet<GoalFace>('goal');
      const goalTodo =
        goalFace !== undefined && options.goalScopeFor !== undefined
          ? goalFace.todoFactory({
              append: (data) => session.append('todo/write', data),
              getScope: () => options.goalScopeFor?.(sessionId) ?? null,
            })
          : undefined;
      // 会话维工具族（e-2 观测腿——03 §10.8 恒挂载四件；per-session 闭包
      // callerSessionId 注入〔todoTool 换装 seam 同构〕；跨树门检输入经
      // observeCross seam——装配已接 doors 段活体真源 + capability/used
      // 审计〔assembly；缺席形 ?? 空集 = 测试/未装配兜底〕）
      const sessionTools = createSessionTools({
        view: sessionView,
        callerSessionId: sessionId,
        getOpens: () => options.observeCross?.getOpens() ?? new Set<string>(),
        ...(options.observeCross?.onCapabilityUsed !== undefined
          ? { onCapabilityUsed: options.observeCross.onCapabilityUsed }
          : {}),
        // e-3 环境自感窄面（03 §10.8 session_status 并入注）：工具清单 =
        // 本会话整形后面（shapeTools 白名单后的可见面——子代理派生面自省
        // 即其子实面，04 §10「孙代委派以子实面为基准」同律；lazy 读，execute
        // 时点装配已完成）；门态 = 与门检同吃 caller 感知合成源（开门制扩展批
        // ——本会话即模型道 caller：观测门 doors 段单独、操控门 getOpensFor
        // session caller 形；reason 与执行时拒绝 message 同源——先查后用）
        env: {
          listTools: () => (tools ?? []).map((entry) => ({ name: entry.name })),
          doorStates: () => {
            const opens = options.observeCross?.getOpens() ?? new Set<string>();
            const verdict = adjudicateCapabilityDoor(opens, OBSERVE_CROSS_CAPABILITY);
            const controlVerdict = adjudicateCapabilityDoor(
              options.controlCross?.getOpensFor({ kind: 'session', sessionId }) ?? new Set<string>(),
              CONTROL_CROSS_CAPABILITY,
            );
            return [
              {
                capability: OBSERVE_CROSS_CAPABILITY,
                open: verdict.ok,
                ...(verdict.ok ? {} : { reason: verdict.message }),
                scope: '跨树会话枚举与读取（session_list/session_read/session_trace 跨树目标）',
              },
              {
                capability: CONTROL_CROSS_CAPABILITY,
                open: controlVerdict.ok,
                ...(controlVerdict.ok ? {} : { reason: controlVerdict.message }),
                scope: '跨会话操控三动词（session_send/session_interrupt/session_withdraw——全域同门无树内豁免）',
              },
            ];
          },
          // ap-3 第四段数据源（03 §10.8 ap-3 定形注）：活表现读 + 整名族 dryRun
          // 闭包（matchToolPolicy 同源——obs 零 safety 依赖的桥位）。options.toolPolicy
          // = 装配根的活策略表（数组引用；只增不改——2026-12-05 YOLO 线 Stage 1
          // 热载〔04 §9 L354 主控裁定注读法乙〕：两条写路 appended 即并入同一数组），
          // 本 getter 每次调用现读、与守门行同表（修前注「装配期快照」自热载起失实
          // ——2026-12-05 码面冷读闸说明级 S-9 清偿）；
          // 策略表功能缺席（options.toolPolicy undefined）= getter 返 undefined
          // ——obs 段不呈现。dryRun 只喂整名族条目（write/edit/bash 条目命中
          // 依赖调用实参，整名干跑恒 miss——闭包内过滤防假报）
          ...(options.toolPolicy !== undefined
            ? {
                toolPolicy: () => {
                  // memory 形降级防御：dataDir 缺席（正常装配下不共现——
                  // assembly 只在 dataDir 非空时穿 toolPolicy）= 段不呈现
                  if (options.runtime.dataDir === null) return undefined;
                  const wholeName = options.toolPolicy!.filter(
                    (e) => e.tool !== 'write' && e.tool !== 'edit' && e.tool !== 'bash',
                  );
                  return {
                    entries: options.toolPolicy!.map((entry, index) => ({
                      index,
                      tool: entry.tool,
                      ...(entry.pattern !== undefined ? { pattern: entry.pattern } : {}),
                      ...(entry.effect !== undefined ? { effect: entry.effect } : {}),
                      decision: entry.decision,
                      ...(entry.reason !== undefined ? { reason: entry.reason } : {}),
                      ...(entry.expiresAt !== undefined ? { expiresAt: entry.expiresAt } : {}),
                    })),
                    path: join(options.runtime.dataDir, TOOL_POLICY_BASENAME),
                    dryRun: (tool: string, effect: 'read' | 'write' | 'exec') => {
                      const hit = matchToolPolicy(wholeName, { tool, effect }, Date.now());
                      return hit === undefined ? undefined : { decision: hit.entry.decision, index: hit.index };
                    },
                  };
                },
              }
            : {}),
        },
      });
      const assembly = assembleOpenTools({
        sessionId,
        dispatch,
        session,
        scope,
        // 守门放行转活体（04 §2 tool_execution_admitted）：纯活体词——不落 durable、
        // 不经驱动 wiring 腿，直发会话活体汇
        onToolAdmitted: (toolCallId) => emitLive({ type: 'tool_execution_admitted', toolCallId }),
        // 三面取档单源 per-session 翻换（F2 核心——冷读 IMPL-F1 定谳「一处翻
        // 三面齐动，禁只翻 bash 侧防执法分裂」）：mode 闭包是 assembleOpenTools
        // 的取档真源，守门行 installSafetyGate / fs fence createRootsProvider /
        // bash currentMode 三消费面同源同闭包。闭包捕获本会话 SessionLog——
        // fold 现值 fallback 恒 boot 解析值（M2：settings 显式 danger 属用户
        // 显式授权，非「非 danger」缺省）；_sessionId 形参 = 调用方会话锚
        // （gate input.sessionId / bash toolCtx.sessionId / fs fence 第二参），
        // per-session 装配下归属过滤保证与闭包会话一致，本形不另源查账（形参
        // 在位承 seam——签名统一由 SafetyGateOptions.mode 定形）。切档事件
        // append 即改 fold 现值：三面下一次调用齐动（「即刻生效于后续工具
        // 调用」的机制真身 = 取值器每次调用现取——07 §4.1 A4 勘正注）。坏词 fold 抛：gate 守门异常 →
        // TOOL_GATE_FAILED fail-closed；bash/fs 编码 isError
        // [SANDBOX_MODE_INVALID]——同一坏词工具位三面同拒。
        mode: (_sessionId?: string) => foldSessionSandboxMode(session.events(), sandboxMode()),
        dataDir: options.runtime.dataDir,
        // 会话锚（上文本工厂行锚——胜出栈级缺省；见 sessionWorkspace 注）
        workspace: sessionWorkspace,
        // worktree 消费接线（04 §7 补钉①）：三工具挂载 + 授予根 live 并入
        // fs fence（grantedRoots(sessionId) 每次可写性检查现取——授予起于
        // 会话起后，活取非快照）；服务缺席两腿同缺（诚实缺席）
        ...(worktreeService !== undefined
          ? { worktree: worktreeService, grantedRoots: () => worktreeService.grantedRoots(sessionId) }
          : {}),
        askApproval: askFace,
        ...(options.toolPolicy !== undefined ? { toolPolicy: options.toolPolicy } : {}),
        ...(options.persistToolPolicy !== undefined ? { persistToolPolicy: options.persistToolPolicy } : {}),
        // 审批策略档穿线（04 §9 两旋钮——2026-12-05 YOLO 线 Stage 1 生效时点翻档
        // 〔04 §9 L317 ① / L350 ①、05 §1.1 session/approval-policy 入表行〕）：
        // per-session 取值器 = 本会话 fold 现值 ?? boot 解析值（装配根四层解析
        // 胜者 = CLI > settings.json > 代码常量 DEFAULT_APPROVAL_POLICY——fold 缺席时的回落值）。
        // 守门行 (5′) 免问位与审批服务 never 分支每次工具调用现取同一闭包——
        // 「即刻生效于后续工具调用」的机制真身（与上方 mode 闭包同律；修前
        // approval 服务构造期定值、/permissions 写策略后本会话不生效）。坏词
        // fold 抛 APPROVAL_POLICY_INVALID：守门行 (5′) 位 / ask 入口同抛 →
        // TOOL_GATE_FAILED fail-closed（执法位读失败拒执行——同一坏词工具位
        // 两读位同拒）
        policy: () => foldSessionApprovalPolicy(session.events(), options.approvalPolicy ?? DEFAULT_APPROVAL_POLICY),
        // 计划准入态写门（③B 批，04 §9 ⑧）：插入守门评估序 (2) carve-out 后、(3) read 放行前；
        // 计划专用工具按白名单豁免写门且不入审批队列，其余 write/exec/未申报在非 Inactive 三态硬拒
        ...(planController !== undefined
          ? {
              planWriteGate: ({
                tool,
                sessionId: sid,
              }: {
                readonly tool: ToolDefinition;
                readonly sessionId?: string;
              }) =>
                evaluatePlanWriteGate({
                  log: session,
                  dataDir: planController.dataDir,
                  tool,
                  sessionId: sid ?? sessionId,
                }),
            }
          : {}),
        // 会话维工具族并入扩展位（bootTools 同位——模型可见清单恒在律）；
        // 操控三件同位并入（e-4——恒挂载，门检在受理器内执法）；
        // ccr_retrieve 同位并入（05 §2.1 压缩可逆性——恒挂载：压缩归档原文
        // 回取面，turn 1 起在场永不摘除；memory 形随工具整面缺席）；
        // 计划准入态宿主直构三件（③B 批，owner='core:host'）同位并入；
        // extraTools 会话维追加位（缺口 #5——issue 工具面经管道注册并入，
        // boot 全局层之后、会话族之前：宿主全局面 → 本会话编排面 → 观测族）
        extraTools: () => [
          ...(options.bootTools?.() ?? []),
          ...(extraTools?.() ?? []),
          ...sessionTools,
          ...createControlTools({ callerSessionId: sessionId, control: sessionsControl }),
          ...createCcrRetrieveTool({ events: () => session.events() }),
          // 委派子会话（origin='delegation'）无计划主体身份，不挂载计划三件（03 §10.5）
          ...(planController !== undefined && session.lineage?.origin !== 'delegation'
            ? planController.toolsForSession(session)
            : []),
        ],
        ...(goalTodo !== undefined ? { todoTool: goalTodo } : {}),
        sensitiveValues, // 出口消毒值基腿（栈级单闭包——多会话装配共享，live 读）
      });
      options.runtime.registerDisposer(assembly.dispose); // LIFO 拆解进运行时退出序
      // 整形钩子（批 19c-1）：装配产物进驱动前整形（语义归调用方——子代理
      // 派生面执法；fullTools 快照即整形后面——孙代委派以子实面为基准）
      tools = shapeTools !== undefined ? [...shapeTools(assembly.tools)] : assembly.tools;
      // owner 取数闭包：装配产物 registry 即会话注册表——宿主直构件已盖
      // 'core:host'、extraTools 重放的插件定义携插件 id owner，listFor 全量
      // 可查（live 形——named provider 程序化注册等后续注册天然覆盖）
      resolveToolOwner = (name) => assembly.registry.listFor(sessionId).find((def) => def.name === name)?.owner;
      settleApprovals = assembly.settlePending;
      // 对账供应商闭包（pi-3 件 A）：extraTools 腿装配恒注入（:1285）→
      // reconcileExtraTools 恒在。false = 面未变返同引用（驱动零换面）；
      // true = 重取 agentToolsFor 现值投影并按 shapeTools 重整形（tools
      // 重赋——子代理派生面随代换新同律）。「形活实死」终结位：供应商腿
      // （backgroundTools）与前台面（tools）同源重赋，两车道同享换新
      refreshToolFace = () => {
        // 非空断言：本闭包只在非 memory 块内构造——tools 于 :1298 恒已赋值
        // （两分支重赋亦恒非空），undefined 联合仅来自块外声明类型
        if (assembly.reconcileExtraTools?.() !== true) return tools!;
        // 重取须走 registry 现值（agentToolsFor 现取全局层 ∪ 驱动层）——
        // assembly.tools 是装配时点一次性快照，对账注册的新件不在其中
        const freshFace = assembly.registry.agentToolsFor(sessionId);
        tools = shapeTools !== undefined ? [...shapeTools(freshFace)] : freshFace;
        return tools!;
      };
    } // memory 形：工具整面缺席——纯对话 run（件头注降级语义）
    const driver = new ConversationDriver({
      session,
      scope,
      dispatch,
      streamFn,
      // E-4 context_usage 供源（04 §2 E-4 批；与自动压缩判阈同输入单源、非事件
      // 消费——04 篇 §2 AgentEvent 行尾 2026-12-05 批注「context_usage 消费位复核」）：
      // 栈级目录点查闭包 contextWindowOfModel（见其定义注——呈现供数位与判阈供笔位
      // 共用）。agent/conversation 零 llm import 经此闭包（getApiKey 注入律同族）。
      contextWindowOf: contextWindowOfModel,
      convertToLlm: (message: AgentMessage) => {
        const converted = isStandardMessage(message)
          ? message
          : (getMessageRoleDefinition(message.role)?.toLlm?.(message) ?? null);
        // image-ref 再水化单点（03 §10.4 ⑤——请求组装转换位）：user 块数组
        // 中的引用块读附件库还原 base64 ImageContent（文件缺席/坏形降
        // 「[图片已不可用]」文本占位）；无引用块消息恒等直返零漂移——投影
        // 与 durable 恒引用形不动（重播种侧零改）。toLlm 扩张形（todo 角色
        // 一转多）逐枚再水化（非 user 腿恒等快路径，零开销）
        if (converted === null) return null;
        return Array.isArray(converted)
          ? converted.map((one) => normalizeToolResultForLlm(rehydrateImageRefsForLlm(one, attachments)))
          : normalizeToolResultForLlm(rehydrateImageRefsForLlm(converted, attachments));
      },
      // 栈基线走取值器形（07 §4.1 R5；挖掘 52 轮件 B durable 化翻档）：每
      // run 起跑现取 resolveSessionModelOrBaseline（session/model fold 现值
      // + 悬空校验 ?? 栈基线旋钮）——ctrl+p 换档 append 即改 fold 现值，下一
      // run 生效；per-session 显式覆盖保持定值快照（覆盖序不变，旋钮不越
      // 覆盖位、fold 不越覆盖位——三级优先序单源）。
      model: sessionModel ?? (() => resolveSessionModelOrBaseline(session)),
      ...(tools !== undefined ? { tools } : {}),
      // 工具面请求边界对账供应商穿线（pi-3 件 A）：驱动每请求组装时调用
      // （agent_pre_step 瀑布后——到达窗分面对账位）；memory 形 undefined
      // 不带（装配时点定格既有行为）
      ...(refreshToolFace !== undefined ? { refreshToolFace } : {}),
      // 工具面世代取值器穿线（pi-3 件 B）：恒注入——驱动比对自持已消费世代号
      // 消费通告（世代恒 0 形 = 零通告；纯对话形 tools 缺席净差恒空同零通告）
      toolFaceGeneration: () => toolFaceGeneration,
      // 后台唤醒轮工具面供应商（ASM-1 挖掘 15 轮——04 §4 定形注：v1 装配形
      // = 恒注入、供全量工具面）：取值器形 `() => tools`——值同前台 run 工具
      // 面终值（shapeTools 整形后集，:1298 定形先于本装配位）。修前恒不注入
      // → 三编舞（goal 预算唤醒/issue 停靠恢复/子代理结算通知轮）后台 run
      // 零工具起跑——issue 续跑假完成、goal 唤醒空转烧池（driver 层单测直注
      // 供应商恒绿掩盖装配缺口）。memory 形 tools 缺席 → 空数组（与「纯对话
      // run 降级」语义一致——工具整面缺席本就零工具）。窄面词表挂真实滥用
      // 面另立题（无人场高危由 sandbox 档+审批门辖——04 §4 理由②）。
      backgroundTools: () => tools ?? [],
      // tool/call 载荷 owner 位取数（T9 案一批 t-1——memory 形 undefined 不带）
      ...(resolveToolOwner !== undefined ? { resolveToolOwner } : {}),
      // lane 帽取位器（04 §4——channels 消息语义批 m-2）：followUp 起跑前
      // 取位、run 终态释放；排队不计在飞（冷读闸 M1 裁决）。栈级单 gate
      // 全会话共享——「宿主级」并发数的真源。
      acquireRunSlot: runLane,
      // 思考档位装配（2026-09-17 会话档位切换面批 F1）：取值器形无条件装——
      // 每 run 起跑现取 fold(sessionId) 现值 ?? 栈基线（07 §4.1 该批批注；
      // model 取值器同构先例）。切档事件 append 即改 fold 现值，生效 = 下一
      // run 起跑；fold 坏词的 THINKING_LEVEL_INVALID 在 run 起钉定位上抛经
      // submit 回执面回流（构造期零求值——不连坐会话打开）。返回 undefined =
      // 本 run 不覆盖（缺席档零注入，llm 层走 provider 缺省）。
      thinkingLevel: () => foldSessionThinkingLevel(session.events()) ?? options.thinkingLevel,
      // per-session 覆盖 ?? 栈基线（open/resume 不携带——回落基线同 model 律）
      ...((systemPrompt ?? options.systemPrompt) !== undefined
        ? { systemPrompt: systemPrompt ?? options.systemPrompt }
        : {}),
      ...(options.pluginSections !== undefined ? { pluginSections: options.pluginSections } : {}),
      // goal 段升格锚穿线（批 19c-3——驱动 fold 升格消费位 driver.ts）
      ...(options.goalScopeFor !== undefined ? { goalScopeFor: options.goalScopeFor } : {}),
      // goal 轮间沉淀 + 记账回执穿线（批 #99——sessionId 位在此落格绑定）
      ...(options.goalDeposit !== undefined ? { goalDeposit: () => options.goalDeposit!(sessionId) } : {}),
      // 预算预警穿线（批 H——04 §5 软着陆层 + 修复批 run 车道透传）：sessionId
      // 落格绑定同 goalDeposit 形；backgroundLane = 驱动侧当前 run 声明位
      ...(options.budgetAdvisory !== undefined
        ? { budgetAdvisory: (backgroundLane: boolean) => options.budgetAdvisory!(sessionId, backgroundLane) }
        : {}),
      // run 结算回执链（无条件装——2026-09-13 复盘修复 #41/#44 记账桥接单点）：
      // 桥接落账先于消费侧钩（usage 底账近源先行；goal recordTurn 等
      // options.onRunSettled 消费者随后——批 #99 既有链不破）。session 直接
      // 取闭包本尊（settle 时点即本驱动日志——不经 manager 回查）
      onRunSettled: (receipt) => {
        bridgeUsageLedger(session, sessionModel ?? resolveSessionModelOrBaseline(session), receipt);
        options.onRunSettled?.(sessionId, receipt);
      },
      // 判桶携窗（批 C·③——04 §3.5 批注【批 C·③】）：注入形自「classifyError 直通」
      // 改闭包——驱动侧注入签名不变（携窗在装配闭包内完成，驱动调用点不动）。
      // 取窗以失败消息自带的 provider/model 实录位为准（04 §3.5 主控补充注 ①：
      // run 内换档或钩子换档后同 run 再失败时，实录位与会话当前模型取值器可
      // 分叉），实录位缺席回落会话当前模型取值器（与驱动 model 取值器同式）。
      classifyError: (message) =>
        classifyErrorWithWindowOf(
          message,
          sessionModel ?? resolveSessionModelOrBaseline(session),
          contextWindowOfModel,
          maxTokensOfModel,
        ),
      compactForOverflow: (log: SessionLog) => compaction.compactForOverflow(log),
      // 宿主凭证刷新联动腿 seam（04 §3.3 条 8——B3 批）：装配根组装面恒等
      // 透传；缺席不注入 = 联动腿整体短路（渐进增强零破口）
      ...(options.authRefresh !== undefined ? { authRefresh: options.authRefresh } : {}),
      environmentDisclosure: options.runtime.disclosure,
      askApproval: askFace,
      // R65 候跑命令件出队回调 + R59 失败后续发预检与熔断留队 warn（读栈级活槽）
      onQueuedCommand: (text) => queuedCommandHandler?.(sessionId, text) ?? 'continue',
      preflightBeforeFollowUp: (message) => followUpPreflight?.(sessionId, message) ?? null,
      onFollowUpWarn: (message) => {
        if (followUpWarn !== undefined) followUpWarn(sessionId, message);
        else void channels.notify(sessionId, message, { level: 'warn' });
      },
      ...(settleApprovals !== undefined ? { settleApprovals } : {}),
      // finish gate 会话级绑定（04 §10——①A 批：仅 completed 终态运行，只读不改判；
      // 默认 enabled=true、injectInstruction=false，工作区根取本会话锚）
      finishGate: ((): DriverFinishGateOptions => {
        const fg = options.finishGate;
        const enabledOpt = fg?.enabled;
        const injectOpt = fg?.injectInstruction;
        return {
          ...(enabledOpt !== undefined
            ? { enabled: typeof enabledOpt === 'function' ? () => enabledOpt(sessionId) : enabledOpt }
            : {}),
          ...(injectOpt !== undefined
            ? { injectInstruction: typeof injectOpt === 'function' ? () => injectOpt(sessionId) : injectOpt }
            : {}),
          ...(fg?.listInFlightJobs !== undefined ? { listInFlightJobs: () => fg.listInFlightJobs!(sessionId) } : {}),
          ...(fg?.listUndeliveredJobs !== undefined
            ? { listUndeliveredJobs: () => fg.listUndeliveredJobs!(sessionId) }
            : {}),
          ...(fg?.listJobs !== undefined ? { listJobs: () => fg.listJobs!(sessionId) } : {}),
          ...(fg?.listOpenGoalItems !== undefined ? { listOpenGoalItems: () => fg.listOpenGoalItems!(sessionId) } : {}),
          workspaceRoot: sessionWorkspace,
        };
      })(),
      warn,
      onEvent: emitLive,
      retry: DEFAULT_RETRY_POLICY,
    });
    // 栈级 per-session 外部汇登记（04 §2 2026-12-09 上下文压缩进度呈现批注 ④——压缩进度
    // seam 的外部汇腿取用面，见 externalEventSinks 定义注）：携 onEvent 即登记（后写覆盖
    // ——同会话重装配的新驱动胜出）、不携即摘（新驱动无外部汇 = 旧登记不残留）。摘除
    // 随驱动处置（manager 会话关闭收口 seam → unregisterExternalEventSink 身份闸）
    if (externalEventSink !== undefined) externalEventSinks.set(sessionId, { sink: externalEventSink, driver });
    else externalEventSinks.delete(sessionId);
    return driver;
  };
  // 开机会话缺省策略（提取为函数声明——栈字面量 openStartupSession 与删除
  // 编排焦点处置 seam 两消费位单源；05 §2.5 定形注②「openStartupSession 缺省
  // 策略复用」）：cwd 归一根取最新续接 / 无则新建。R185（07 §4.1 L811 / 05 篇
  // L306 对端）：选取限定人面来源（origin ∈ conversation / fork / import）——
  // trigger / delegation 无头会话不入选取，cwd 内最新若为无头会话即顺延至下一个人面
  // 会话、无则新建（manager.list 选项型未扩 origins，经 runtime.persistence 同门面直落）
  function openStartupSessionFor(cwd?: string): StartupSession {
    const workspaceRoot = canonicalWorkspaceRoot(cwd);
    // 按 cwd 归一根取最新人面会话（会话表 workspace_root 选取键——07 §5 策略真源）
    const [latest] = options.runtime.persistence.listSessions({
      workspaceRoot,
      origins: HUMAN_SESSION_ORIGINS,
      limit: 1,
    });
    if (latest !== undefined) {
      const opened = manager.open(latest.id);
      // 展示题随行（R11 复焦回执消费位——读路合并单源 sessionDisplayTitleOf）
      const title = sessionDisplayTitleOf(latest);
      return { ...opened, resumed: true, workspaceRoot, ...(title !== undefined ? { title } : {}) };
    }
    const created = manager.create({ workspaceRoot });
    return { ...created, resumed: false, workspaceRoot };
  }
  const manager = new SessionManager({
    persistence: options.runtime.persistence,
    dispatch,
    createDriver,
    // 单会话收口观察 + retire 清账三步（05 retire 清账律——第十一轮深扫
    // 定形注；规范先行笔 bec282b）：retire 成功路（dismantle + 摘登记后）
    // 同步执行——
    // ① drainSessionNow 单会话排干屏障（loadSession 读前屏障同 seam，第九轮
    //   c18cf65 既有面）：满足「队列已冲刷」判据，durable 前缀收齐；
    // ② meteringLogHold 摘持有：dismantle 摘登记后除持有位外无强引用
    //   （满足「无外部日志引用」判据——v1 边界翻档，头注见 :734 段）；此后
    //   迟到计量写笔走 detached 铸新腿（onUsage/probe 两写位既有形——排干
    //   后队列空，铸新不撞 seq 双计数器，单追加者律保持）；
    // ③ persistence.retireEntries 出册（registrations/cursors 死键清账）：
    //   排干后执行防在飞写笔回复活死键。
    // 清账三步整体 try 位：排干失败（写链熔断/同步写失败）即中止后续步骤
    // ——持有保持（迟到写笔仍走持有对象，单追加者律不破）+ 键保持，泄漏
    // 退居次位、失败不静默（warn 可观测）；manager 发射位另有吞隔离兜底。
    // 尾调外部观察者（发现 ⑯ 原穿线位——memory 件简报冻结缓存收口摘除）
    // 语义不变。goal 会话复用形不走 retire 不受辖；dispose 全拆位不发射本
    // seam（进程收尾随 close 终清，不另加全清）。
    onRetired: (sessionId) => {
      try {
        // ① 排干屏障（fail-loud 重抛——由下方 catch 收口，见上注；走
        // persistence 公开门面 drainSessionNow——与 ③ retireEntries 同门面形，
        // 不直走 writeBehind 成员〔checkpointDrain 装配位同门面先例〕）
        options.runtime.persistence.drainSessionNow(sessionId);
        // ② 粘滞持有摘除（迟到写笔转 detached 铸新腿）
        meteringLogHold.delete(sessionId);
        // 静默溢出观测「每会话一次」标册出册（同 retire 清账律）
        silentOverflowWarned.delete(sessionId);
        // ③ persist 登记面出册（排干后无在飞写——键不复活）
        options.runtime.persistence.retireEntries(sessionId);
      } catch (err) {
        warn(
          `retire 清账失败（持有与登记键保持不摘——迟到写笔仍走持有对象）：${err instanceof Error ? err.message : String(err)}`,
        );
      }
      // 外部观察者尾调（原 seam 消费位——异常由 manager 发射位吞隔离）
      options.onSessionRetired?.(sessionId);
    },
    // 会话关闭收口穿线（六役 CL-C ④）：本栈恒设组合位——先摘 per-session 外部汇登记
    // （04 §2 2026-12-09 上下文压缩进度呈现批注 ④——随驱动处置摘除；retire 成功路与
    // dispose 全量拆解路两路同发），再尾调调用方 seam（缺席形可链零动作——组合位只多
    // 一次登记面出册，测试替身零行为差）。出册步是 Map 操作不抛；调用方 seam 异常由
    // manager 发射位吞隔离（既有——不回卷收口序）
    onSessionClosed: (sessionId) => {
      planController?.cancelInFlightReview(sessionId);
      unregisterExternalEventSink(sessionId);
      options.onSessionClosed?.(sessionId);
    },
    // 会话恢复重放入口（①B Job 账本对账 + ③B 计划准入态批准半组对账与启动收敛）：
    // 仅在 open 既有会话时惰性触发一次，幂等复开不重放；若对账补写了 durable 事件，同步重播种驱动 timeline
    onSessionResumed: (resumed) => {
      const reconciled = planController?.reconcileSession(resumed.log);
      if (reconciled?.reconciled) {
        resumed.driver.syncTimelineFromLog();
      }
      options.onSessionResumed?.(resumed);
    },
    // —— 删除编排三 seam（05 §2.5 会话删除编排定形注②——编排真身 =
    // manager.deleteSession，装配位在此接线；缺席形不设位保持测试替身零行为）——
    // ① channels 收口步：unregisterSession（提问队列收口 + widget 清空——
    // 编排②步发射，先于登记拆除〔守卫先于收口不可倒的次步〕）
    onSessionChannelsClosed: (sessionId) => {
      channels.unregisterSession(sessionId);
    },
    // ② 授予回收步：worktree 槽回收（槽缺席跳过——releaseSession 自幂等）；
    // worktree 注入缺席形不设位（纯库形态删除零授予面）
    ...(worktreeService !== undefined
      ? {
          onSessionGrantsReleased: (sessionId: string) => {
            worktreeService.releaseSession(sessionId);
          },
        }
      : {}),
    // ③ 焦点处置步：删聚焦会话 → openStartupSession 缺省策略复用（cwd = 被删
    // 会话工作区锚〔manager 随 seam 透传〕——归一根最新续接 / 无则新建）+
    // 焦点切达；删非聚焦焦点不动。判据 = channels.focusedId 空悬（非比对被删
    // id——编排②步 unregisterSession 删聚焦者时已把 focusedId 清 null，闭包内
    // 比对恒假不可用；他者聚焦〔非空〕即跳过）。「删非聚焦时焦点本就空悬」的
    // headless 边（挖掘 27 轮 [10]）：focus 生产位 4 处全 TUI 路径（assembly
    // rewind adopt / tui-entry /new / tui-entry 启动 / seam 自身）——headless
    // 下 focusedId===null 是从未聚焦常态而非「刚被清」，旧判据误触
    // openStartupSessionFor 自动开新 + 焦点凭空切达。升格「曾有焦点」显式位
    // （focus 首调置位永不清）：从未聚焦零复焦零开新，曾聚焦后的空悬才走复焦。
    onFocusCleared: (_sessionId, workspaceRoot) => {
      if (channels.focusedId !== null) return; // 他者聚焦 = 删非聚焦——焦点不动
      if (!channels.hasEverFocused) return; // 从未聚焦（headless 常态）——零复焦零开新
      const next = openStartupSessionFor(workspaceRoot);
      void channels
        .focus(next.sessionId)
        .then(() => {
          // 复焦回执（2026-12-02 TUI 对标 Codex 批 R11 批注——07 L308：「删除后
          // 复焦成功 notify 持久回执『当前会话已被删除——已切到 <题>』」）。
          // 持久形分档（53 轮件 C 宿主通知 durable 化同律）：续接既有会话且
          // 日志非空 → durable notice 落该会话日志 + refresh 重画携带（瞬时行
          // 滚出即永失）；全新会话（零事件）→ 瞬时 notify 不落史（零事件会话
          // 落首事件会造无标题空会话行——升级提示腿同款降级）
          const text = refocusReceiptText(next);
          const driver = manager.driverOf(next.sessionId);
          if (next.resumed && driver !== undefined && driver.session.events().length > 0) {
            appendSessionNotice(driver.session, 'info', text);
            void channels.refresh(next.sessionId).catch(() => undefined); // 重画失败不升级——durable 块留待下次回该会话呈现
            return;
          }
          channels.notify(next.sessionId, text, { level: 'info' });
        })
        .catch((err: unknown) => {
          // foldErrorText 单源（挖掘 27 轮 [11]）：focus 拒绝的 BaseError（如
          // PERSIST_DATA_CORRUPT）码直呈——与 /sessions 切焦命令路同口径（689e5ba
          // 立规用户面折面禁裸 String；此前裸三元丢码属 wf_3c8b00b8 组α漏网位）
          channels.notify(next.sessionId, `切换会话失败：${foldErrorText(err)}`, {
            level: 'error',
          });
        });
    },
  });

  // 操控受理器（e-4——03 §2.2 第十一面双面同源单源实现位）：栈级单例——
  // 工具族（模型道 per-session 闭包）与 plugin-boot fork 绑定（插件道）消费
  // 同一实例。门检 caller 感知合成 + 审计经 controlCross seam（开门制扩展批
  // ——装配根接 doors 段 ∪ 行 opens 双源，模型道 doors 段单独）
  const sessionsControl = createSessionsControl({
    manager,
    getOpensFor: (caller) => options.controlCross?.getOpensFor(caller) ?? new Set<string>(),
    ...(options.controlCross?.onCapabilityUsed !== undefined
      ? { onCapabilityUsed: options.controlCross.onCapabilityUsed }
      : {}),
  });

  /**
   * 静默溢出观测位本体（批 C——04 §2 主控裁定注 ①）：pi-ai 溢出判定的「静默溢出」路
   * （`stopReason = 'stop'` 且 `usage.input + cacheRead` 大于生效窗口——网关族报文形）落在
   * `stop → completed` 映射上，驱动只在 failed 终态判桶——该形结构性到不了判桶位、码面
   * 从未触发过自救也无痕迹。本位只落一条 warn（**每会话一次**），为另立题的自救入口
   * （completed 终态也判桶）攒真实命中证据。取窗与判桶携窗同一取窗位（末条 assistant 的
   * provider/model 实录位 ?? 会话当前模型取值器 → 栈级目录点查闭包）。日志行属诊断道，
   * 但 check-vocab 查四机器面实扫 warn 串——文案避开禁替裸词。
   */
  const observeSilentOverflow = (sessionId: string, log: SessionLog): void => {
    if (silentOverflowWarned.has(sessionId)) return;
    const record = lastAssistantRecordOf(log);
    if (record === undefined) return;
    const model = ledgerModelOf(
      typeof record.provider === 'string' ? record.provider : undefined,
      typeof record.model === 'string' ? record.model : undefined,
      driverModelOf(sessionId, log),
    );
    const contextWindow = contextWindowOfModel(model);
    if (!isSilentOverflow(record, contextWindow)) return;
    silentOverflowWarned.add(sessionId);
    const usage = record.usage ?? {};
    const input = typeof usage.input === 'number' ? usage.input : 0;
    const cacheRead = typeof usage.cacheRead === 'number' ? usage.cacheRead : 0;
    warn(
      `${SILENT_OVERFLOW_WARN_TAG} ${sessionId}: 末条响应计量 input ${input} + cacheRead ${cacheRead} 超出模型窗口 ${contextWindow}（${model}）——仅观测，不触发溢出腿`,
    );
  };

  // 阈值触发器：run 终态 → 该会话日志入阈值判定（fire-and-forget）。判阈双源
  // 的真 token 主判在此供笔（lastUsageFactOf——日志末条 assistant 计量）；零计量
  // 不携带 → 服务侧回落投影字符估算（estimate 兜底档）
  agentService.onRunSettled((event) => {
    const driver = manager.driverOf(event.sessionId);
    if (driver === undefined) return;
    // 粘滞持有刷新（04 §5 mq 定形注）：settle 期活体日志存档——压缩链
    // fire-and-forget 异步执行，本钩子与 onUsage 回调之间会话可能退役
    //（shutdown dispose / 单会话 retire），持有保证计量写笔仍落同一日志
    // 对象（单追加者律——seq 双计数器撞车防线）
    meteringLogHold.set(event.sessionId, driver.session);
    // 静默溢出观测位（批 C——04 §2「run 终态恰三值」2026-12-05 主控裁定注 ①「观测先行、
    // 随批 C 落码」）：与 lastUsageFactOf 同一日志读笔（completed 终态亦经本钩）；只观测、
    // 不进溢出腿、终态语义零动
    observeSilentOverflow(event.sessionId, driver.session);
    // 供笔携窗（05 §2.1「真值供笔定形注」批注【批 A·④】）：分母 = 会话当前模型
    // 的目录窗口（经栈级闭包与呈现供数位共用）——修前从不携带、分母恒取回退值
    const fact = lastUsageFactOf(driver.session);
    const activeModel = driverModelOf(event.sessionId, driver.session);
    const activeMaxTokens = maxTokensOfModel(activeModel);
    // 结算拍 = 静默期（落账静默期律兑现点）：run 体已在 finally 收场、排队后继要到
    // 结算链首拍之后才起跑——本次订阅体内暂存件先兑现
    settlingSessions.add(event.sessionId);
    try {
      compaction.handleRunSettled({
        log: driver.session,
        ...(fact.usage !== undefined ? { usage: fact.usage } : {}),
        // 分母恒携（真值在场与否都携）：估算路同取目录窗口——05 §2.1「真值供笔定形注」
        // 主控裁定注（码面冷读甲须修 F2）
        contextWindow: contextWindowOfModel(activeModel),
        ...(activeMaxTokens !== undefined ? { maxTokens: activeMaxTokens } : {}),
      });
    } finally {
      settlingSessions.delete(event.sessionId);
    }
  });

  /** 投影拉取：驱动活体优先（内存最新鲜），未开回库装载（双事实源纪律同律） */
  async function projectionOf(sessionId: string): Promise<readonly AgentMessage[]> {
    const log = manager.driverOf(sessionId)?.session ?? options.runtime.persistence.loadSession(sessionId).log;
    const events = log.events();
    return reseedTimeline(deriveMessages(events), (seq) => events[seq]?.time ?? 0);
  }

  /**
   * 投影拉取带 seq（卡② 腿①——03 §10.4 卡② 定谳版「投影拉取腿」）：同一
   * 双事实源解析取 events → deriveMessages 产物（ProjectedMessage 每条已带
   * seq）→ reseedTimeline 铸 Message 后逐位回贴副本 seq。zip 结构性成立：
   * reseedTimeline 对每条投影消息恰铸一条 Message（1:1 保序——reseed.ts 三
   * 分支各恰一 push）。射界：只做副本增位——共享输出 reseedTimeline 与
   * Message 契约形零改动（projectionOf 供模型 timeline 种子天然不携 seq）。
   */
  async function projectionWithSeqOf(sessionId: string): Promise<readonly ProjectionReadMessage[]> {
    const log = manager.driverOf(sessionId)?.session ?? loadSessionTracked(sessionId).log;
    const events = log.events();
    const derived = deriveMessages(events);
    // 压缩分隔行判据位（批 D·⑤——07 篇 §4.1 分隔行词条行尾 2026-12-05 批注主控裁定注
    // 「读法甲并单源化」+ 主控补充注 ③ 取集合的落点）：判据输入 = session 公开面
    // effectiveSummarySeqsOf（全日志 compaction/surface 的 summarySeq 集——事件派生集，
    // 投影面零改动）；channels 与 session 间无 DAG 边，TUI 重建路 / webui 桥两读面经本
    // 拉取腿随带（副本贴位——与 seq 同一「GET 读面局部增位」律）：生效载体贴
    // compactionSurfaceApplied=true、孤儿载体与其余消息不带键。
    const effectiveSummarySeqs = effectiveSummarySeqsOf(events);
    return reseedTimeline(derived, (seq) => events[seq]?.time ?? 0).map((message, i) => {
      const seq = derived[i]!.seq;
      const isEffectiveSummary =
        message.role === 'user' && message.source === 'compaction' && effectiveSummarySeqs.has(seq);
      return {
        ...message,
        seq,
        ...(isEffectiveSummary ? { compactionSurfaceApplied: true } : {}),
      };
    });
  }

  /**
   * 审批决策折面读面（挖掘 31 轮 [1]——接口 doc 见 ConversationStack 同名位）：
   * 双事实源解析同 usage/calls 一字不差（驱动活体优先、未开回库装载），fold
   * 单源在 conversation 模块（遮蔽语义/簿记 consume 与直播腿同构）。
   */
  function approvalDecisionsOf(sessionId: string): readonly FoldedApprovalDecision[] {
    const log = manager.driverOf(sessionId)?.session ?? options.runtime.persistence.loadSession(sessionId).log;
    return foldApprovalDecisions(log.events());
  }

  /**
   * todo 快照全序列读面（挖掘 35 轮 B8）：双事实源解析同 approvalDecisionsOf
   * 一字不差；collect 单源在 conversation 模块（collectTodoSnapshots——
   * 收集位不做闸，闸在 TUI transcript 消费位）。
   */
  function todoSnapshotsOf(sessionId: string): readonly TodoSnapshotEntry[] {
    const log = manager.driverOf(sessionId)?.session ?? options.runtime.persistence.loadSession(sessionId).log;
    return collectTodoSnapshots(log.events());
  }

  // —— ob-3 连通微探针（07 ob-3 改裁注机制形）：真供血路 StreamFn 1-token
  // 探针——专用工厂（maxTokens=1 + 连接级帽）+ 显式 apiKey 位（向导新录
  // key 直供血，不经绑定行回读——录入前即可验证）。15s 请求级双帽由
  // AbortSignal 承担；失败折 {ok:false, detail} 数据（StreamFn 永不抛契约
  // 同守 + 迭代竞速防御位兜底）。usage 入 llm/usage 账（账面零盲区——
  // callId `probe:` 形、foreground、实录模型优先；零用量不造零账〔错误
  // 合成消息 NO_USAGE 形——bridgeUsageLedger 同律〕；metering 缺席 = 丢账
  // warn 不静默〔onUsage 同律〕）。
  async function probeModelConnectivity(
    modelSpec: string,
    apiKey: string,
    metering?: { sessionId: string },
  ): Promise<{ ok: boolean; detail: string }> {
    const startedAt = Date.now();
    const signal = AbortSignal.timeout(SETUP_PROBE_TIMEOUT_MS);
    try {
      const stream = await probeStreamFn(
        { messages: [{ role: 'user', content: 'ping', timestamp: Date.now() }] },
        { model: modelSpec, apiKey },
        signal,
      );
      // 消费至终态（agent/stream.ts 同范式——for await 自然耗尽后 result() 终值）
      for await (const _event of stream) void _event;
      const result = await stream.result();
      const spent = result.usage.input + result.usage.output;
      if (spent > 0) {
        if (metering === undefined) {
          warn(
            `llm/usage 探针落账跳过——probeModelConnectivity 未声明 metering 归因（model=${modelSpec}）：丢账不静默（04 §5）`,
          );
        } else {
          // 写路径律同 onUsage：活体优先 + 粘滞持有 → detached 铸新（mq 定形注）
          const live = manager.driverOf(metering.sessionId)?.session;
          if (live !== undefined) meteringLogHold.set(metering.sessionId, live);
          const log =
            live ??
            meteringLogHold.get(metering.sessionId) ??
            options.runtime.persistence.loadSession(metering.sessionId).log;
          log.append('llm/usage', {
            callId: `probe:${randomUUID()}`,
            // 实录优先（05 §1.1——网关改道场景请求标识与实录分叉）
            model: ledgerModelOf(result.provider, result.model, modelSpec),
            usage: usageBucketsOf(result.usage),
            priority: 'foreground',
            elapsedMs: Date.now() - startedAt,
          } satisfies LlmUsageEventData);
          // 全道呈现缓存同推（车道不过滤——前台探针笔也进今日账面；先经读面
          // 确保日键已初始化，双计不生）
          void allLanesSpentToday();
          if (allSpentDayStart === startOfTodayMs()) allSpentCached += spent;
          // 会话累计增量直推 + 落账即通知（双同步形对齐另两落账位——onUsage/
          // 桥接路同律；通知后于缓存推进，订阅者现拉必含本笔）
          bumpSessionSpent(metering.sessionId, spent);
          notifySessionUsageLedgered();
        }
      }
      if (result.stopReason === 'error' || result.stopReason === 'aborted') {
        return { ok: false, detail: result.errorMessage ?? `stopReason=${result.stopReason}` };
      }
      // stop/length/toolUse 均 = 供血通——1-token 帽下 length 是正常收尾形
      return {
        ok: true,
        detail: `${ledgerModelOf(result.provider, result.model, modelSpec)} 返回正常（${spent} tokens）`,
      };
    } catch (err) {
      // 防御位：永不抛契约下的兜底（abort 竞速/底层异常一律折数据）
      return { ok: false, detail: `探针异常：${err instanceof Error ? err.message : String(err)}` };
    }
  }

  // 退出序接线：closer 注册序即 drain 序——先拆驱动（打断在飞 run）再排空压缩链。
  // manager closer 不止拆解（件D1——04 §1②「closer 收口 drain——在飞子代理/
  // 子进程结算及在飞后台 LLM 链」条款码面兑现）：dispose 后帽内自持等待 run
  // 闸归零——run 位释放附在结算尾段（turn/end / llm/usage 桥接等收尾事件
  // 入队之后，driver 结算序），闸归零 ⟺ 收尾事件已在 write-behind 队列，
  // ③ flush 才收得到它们（修前形：closer 同步 dispose 即返，收尾事件竞速
  // 输给 ⑥ 关库 → 对已关库重试耗尽 → 未捕获拒绝进程带栈崩溃）。
  options.runtime.registerCloser({
    label: 'conversation-manager',
    fn: async () => {
      manager.dispose();
      const settled = await waitForRunLaneIdle(runLane);
      if (!settled) {
        // 到帽放弃等待（帽子语义非杀 run——残余收尾事件由 ②层关库终态折失败态兜底）
        warn(`[exit] 停机等待在飞 run 结算到帽（${RUN_SETTLE_WAIT_HAT_MS}ms）放弃——残余收尾事件可能折关库后失败态`);
      }
    },
  });
  options.runtime.registerCloser({
    label: 'compaction-drain',
    fn: () => compaction.drain(),
  });

  return {
    manager,
    channels,
    llm,
    llmRuntime,
    scope,
    dispatch,
    plan: planController,
    // 读面 getter 活读（属性快照形不随旋钮换档——测试实证抓获）
    get model() {
      return currentModel;
    },
    // 附件库读面（03 §10.4 ③）：受理/再水化共享单实例（内存模式诚实缺席）
    attachments,
    // 会话生效模型读面（03 §10.4 ② 能力门供源；挖掘 52 轮件 B durable 化
    // 翻档）：覆盖登记 ?? fold 现值（悬空回落栈基线）?? 栈基线旋钮——三级
    // 优先序与驱动装配取值器同语义（resolveSessionModelOrBaseline 单源）。
    // 行缺席（新建零 I/O 窗、未知 id）= 正常态——回落栈基线不抛（能力门是
    // 粗粒度只读面，fail-loud 归 run 起消费位）；fold 坏形上抛（家族律）。
    sessionModelOf(sessionId: string): string {
      const override = sessionModelOverrides.get(sessionId);
      if (override !== undefined) return override;
      let log: SessionLog;
      try {
        log = manager.driverOf(sessionId)?.session ?? options.runtime.persistence.loadSession(sessionId).log;
      } catch {
        return currentModel; // 行缺席（新建零 I/O 窗、未知 id）——能力门回落基线
      }
      return resolveSessionModelOrBaseline(log);
    },
    // 模型切线全序列读面（挖掘 52 轮件 B——TUI model-change 块数据源）：
    // 双事实源解析 approvalDecisionsOf 一字不差（驱动活体优先、未开回库
    // 装载），collect 单源在 conversation 模块（坏形防御跳过 + 遮蔽跳过
    // ——呈现面 fail-open，闸知识零携带）。
    modelChangesOf(sessionId: string): readonly ModelChangeEntry[] {
      const log = manager.driverOf(sessionId)?.session ?? options.runtime.persistence.loadSession(sessionId).log;
      return collectModelChanges(log.events());
    },
    // 宿主通知全序列读面（挖掘 53 轮件 C——TUI notice 块数据源）：双事实
    // 源解析 modelChangesOf 一字不差（驱动活体优先、未开回库装载），
    // collect 单源在 conversation 模块（坏形防御跳过 + 遮蔽跳过——呈现面
    // fail-open，闸知识零携带）。
    noticesOf(sessionId: string): readonly NoticeEntry[] {
      const log = manager.driverOf(sessionId)?.session ?? options.runtime.persistence.loadSession(sessionId).log;
      return collectSessionNotices(log.events());
    },
    // 评审 findings 全序列读面（35 池件 9——TUI review 块数据源）：双事实
    // 源解析 noticesOf 一字不差（驱动活体优先、未开回库装载），collect
    // 单源在 conversation 模块（坏形两级防御跳过 + 遮蔽跳过——呈现面
    // fail-open，闸知识零携带）。
    reviewsOf(sessionId: string): readonly ReviewEntry[] {
      const log = manager.driverOf(sessionId)?.session ?? options.runtime.persistence.loadSession(sessionId).log;
      return collectSessionReviews(log.events());
    },
    // 模型旋钮（07 §4.1 R5 挂账解挂批；挖掘 52 轮件 B 翻档后 = 栈基线位）：
    // 内存换档不落事件——消费位 = defaultModel 闭包/fold 缺席回落位/配置面三处；
    // 调用位 = /setup 向导腿、删渠道复位腿与记缺省主动作（/model 面板 Enter 与循环
    // 委派——写第八键的同一步刷新基线、先于写键；2026-12-07 规范先行批注 04 篇
    // L178 行尾）；会话档位切换走 durable 面 setSessionModel（TUI /model 面板与
    // 循环键委派双入口单源），本面零广播零事件（纯拉取面——换档回执由调用方自行 notify）。
    setModel(id: string) {
      currentModel = id;
    },
    // 自定义渠道活注册（C-3 向导路 + R-1 执法单源）——保留字判据两腿并集：
    // ① 内置目录 id（builtinProviderIds 单源——判据不依赖运行时装配形：
    // 注入形〔测试/诊断 providers 整体替代内置全集〕下内置全集不在册，
    // 但内置 id 仍是保留字，撞名条不得借道注册冒充官方渠道）；
    // ② 运行时在册且非豁免集自己人（在场 = 同 id upsert 更新合法——防撞
    // 插件注册的其他渠道 id）。拒注回执——装配 boot 腿/向导活注册/编辑
    // 重入三腿同口（04 §9 ⑥ 评审修复批注①）；透传 + env 豁免集同步扩
    // （本会话即刻）。
    registerCustomProvider(provider: Provider): CustomProviderRegistration {
      if (builtinProviderIds().includes(provider.id)) {
        return {
          ok: false,
          reason: `渠道 id「${provider.id}」撞内置渠道（保留字）——换个 id`,
        };
      }
      if (llmRuntime.models.getProvider(provider.id) !== undefined && !customProviderIdSet.has(provider.id)) {
        return {
          ok: false,
          reason: `渠道 id「${provider.id}」已被内置渠道或其他渠道占用`,
        };
      }
      customProviderIdSet.add(provider.id);
      llmRuntime.registerProvider(provider);
      // 首次切入告警去重键按该渠道前缀清理（重注册 = 声明可能已变，允许重新告警一次）
      for (const key of estimatedModelWarned) {
        if (key.startsWith(`${provider.id}/`)) estimatedModelWarned.delete(key);
      }
      return { ok: true };
    },
    // 自定义渠道活除名（R-1 删除腿三联动）：runtime 除名 + env 豁免集同步收缩
    // ——与活注册对称的「当场失效」（目录/env 判据两不见）。
    unregisterCustomProvider(id: string) {
      customProviderIdSet.delete(id);
      llmRuntime.unregisterProvider(id);
      // 首次切入告警去重键同步清理（除名即不留陈键）
      for (const key of estimatedModelWarned) {
        if (key.startsWith(`${id}/`)) estimatedModelWarned.delete(key);
      }
    },
    // env 豁免集成员判据（07 §8.4 豁免同步——#12）：与 envApiKeyNamesOf 同集
    // 单源薄包——呈现/指路面「自定义渠道 env 不供血」判断不得各自重算。
    isCustomProvider(id: string) {
      return customProviderIdSet.has(id);
    },
    // 模型凭证态现算（ob-2——07 §4.1 呈现面件 11 检测腿）：供血判据纯读投影
    // ——env 键非空（pi-ai ambient 供血位，与供血 wrapper env 优先律同判据面）
    // ∨ liveBindingApiKey 布尔回投（绑定行命中含遮蔽/撞绑全判据——只取在场
    // 不外泄值）。派生态零哨兵：每次现算，修配置即解锁。
    modelCredentialStatus(modelSpec) {
      const spec = modelSpec ?? currentModel;
      const slash = spec.indexOf('/');
      const providerId = slash === -1 ? spec : spec.slice(0, slash);
      const envReady = envApiKeyNamesOf(providerId).some((name) => (credentialEnvFace[name] ?? '') !== '');
      if (envReady) return 'ready';
      return liveBindingApiKey(spec) !== undefined ? 'ready' : 'unconfigured';
    },
    // 模型目录探测（R175 sessions-076——07 篇 L811 批注）：按与 sessionModelOf 一致
    // 的生效模型优先序（sessionModelOverrides → session/model fold → 栈基线 currentModel）
    // 解析唯一生效模型，再做一次目录解析——合法即返 null（folded 合法不再落空误报
    // 陈旧基线），不在目录返该模型标识；纯读零 durable 副作用
    modelResolutionContext,
    checkModelInCatalog(sessionId) {
      let spec: string | undefined = sessionId !== undefined ? sessionModelOverrides.get(sessionId) : undefined;
      if (spec === undefined && sessionId !== undefined) {
        let log: SessionLog | undefined = manager.driverOf(sessionId)?.session;
        if (log === undefined) {
          try {
            log = options.runtime.persistence.loadSession(sessionId).log;
          } catch {
            // 行缺席（新建零 I/O 窗、未知 id）——回落栈基线
          }
        }
        if (log !== undefined) {
          try {
            spec = foldSessionModel(log.events());
          } catch {
            // 二轮甲 #3：含坏形 session/model 事件的会话日志不得在启动首画抛崩（与 driver
            // 「fold 坏词不阻止打开，fail-loud 收敛在 run 起钉」同律）——保守回落栈基线
          }
        }
      }
      const effective = spec ?? currentModel;
      try {
        llmRuntime.resolveModel(effective);
        return null;
      } catch {
        return effective;
      }
    },
    // 当前绑定行 key 原值（ob-3 向导重入默认值）：liveBindingApiKey 公开薄包
    // ——遮蔽/缺席同判据回 undefined，胜出行原值只进流程「空录入沿用」位
    bindingApiKeyOf(modelSpec: string): string | undefined {
      return liveBindingApiKey(modelSpec);
    },
    // 供血胜者域探测（66 轮件 H）：撞绑解析胜者 ns 回投——resolveBindingWinnerRow
    // 同源单源（与 liveBindingApiKey 供血面共享扫描/全序实现），只回域不外泄
    // 行值；消费位 = 装配根 auth-refresh seam 的 env-static 前判胜者域判据
    bindingWinnerNamespaceOf(providerId: string): string | undefined {
      return resolveBindingWinnerRow(providerId)?.ns;
    },
    // 当前模型凭证完整值（C-4 全明文翻裁——人面呈现面专用）：**值取序与供血
    // 判据同序同源**（#26——修前 env 先行：插件域行不受 env 遮蔽恒透传的供血
    // 真相被 env 值覆盖，/status 呈 env 值而实际供血是绑定行值）。绑定行胜出
    // 值优先（liveBindingApiKey 供血面透传——host 域行 env 在场时其回 undefined
    // 即 env 胜位，自然落 env 回落）；env 键回落（envApiKeyNamesOf 豁免判据
    // 同源——custom 渠道不合成假键恒走绑定行）；两源皆缺席回 undefined
    modelCredentialKeyOf(modelSpec) {
      const spec = modelSpec ?? currentModel;
      const fromBinding = liveBindingApiKey(spec);
      if (fromBinding !== undefined) return fromBinding;
      const slash = spec.indexOf('/');
      const providerId = slash === -1 ? spec : spec.slice(0, slash);
      for (const name of envApiKeyNamesOf(providerId)) {
        const value = credentialEnvFace[name];
        if (value !== undefined && value !== '') return value;
      }
      return undefined;
    },
    // 连通微探针（ob-3 改裁注机制形）——实装见上方函数体注释
    probeModelConnectivity,
    // 思考档位栈基线活读（会话档位切换面批 F1——ConversationStack 面）：透传
    // 装配面原始值；会话生效档读面 = 会话 fold（驱动取值器闭包单源）
    get thinkingLevel() {
      return options.thinkingLevel;
    },
    // 沙箱档位 boot 解析值活读（会话档位切换面批 F2——ConversationStack 面）：
    // TUI 权限弹层 current 锚（picker ● 标 = boot 值；2026-12-02 R39 起由
    // /permissions 统一弹层承载，/sandbox 为其隐藏别名；切档回执的「当前档」
    // = 会话 fold 现值，tui-entry 侧取）。会话生效档读面 = 会话 fold
    // （:850 三面单源闭包）——本 getter 只回 boot，不是执法面。
    get sandboxMode() {
      return sandboxMode();
    },
    // 审批策略 boot 解析值活读（2026-12-02 TUI 对标 Codex 批 R39——/permissions
    // 弹层「审批策略行」取数位）：装配根四层解析胜者（CLI > settings.json >
    // 代码常量）——2026-12-05 YOLO 线 Stage 1 起降为**会话 fold 缺席时的回落值**
    // （04 §9 L317 ① / L354 ④：执法读位 = 会话 fold 现值 ?? 本基线——会话装配
    // 位取值器闭包单源，本 getter 只回 boot、不是执法面；会话生效档以
    // `foldSessionApprovalPolicy(session.events(), 本基线)` 为准）。
    get approvalPolicy(): ApprovalPolicyMode {
      return options.approvalPolicy ?? DEFAULT_APPROVAL_POLICY; // 缺省翻档（2026-12-07）——单源常量
    },
    // 审批策略来源活读（R190——/permissions 审批策略行来源位）：装配根注入即
    // 透传；缺席 = undefined（诚实缺席——不按值反推来源词：值与来源的配对
    // 真源在装配根四层解析，本位只读不推导）
    get approvalPolicySource(): string | undefined {
      return options.approvalPolicySource;
    },
    sessionView,
    sessionsControl,
    compactionSlots,
    compaction,
    // watchdog 双帽读面（04 §3.8——装配根单次解析单源；issue-session 工厂
    // 第三判据经 assembly 接线消费 stack.watchdog.sessionStallTimeoutMs）
    watchdog: {
      llmIdleTimeoutMs,
      sessionStallTimeoutMs,
    },
    projectionOf,
    // 卡② 腿①：GET 读面带 seq 投影（副本增位——共享输出零改动）
    projectionWithSeqOf,
    // 挖掘 31 轮 [1]：审批决策折面读面（回看/投影重建路决策行数据源）
    approvalDecisionsOf,
    // 挖掘 35 轮 B8：todo 快照全序列读面（todo-snapshot 块数据源——直播/
    // 投影/回看三路共用；呈现投影映射在 tui-entry）
    todoSnapshotsOf,
    driverOf: (sessionId) => manager.driverOf(sessionId),
    // 工具面换代代投（pi-3 件 B）：世代号自增——各驱动下一请求组装位消费
    notifyToolFaceChange() {
      toolFaceGeneration += 1;
    },
    setQueuedCommandHandler(handler) {
      queuedCommandHandler = handler;
    },
    setFollowUpPreflight(preflight) {
      followUpPreflight = preflight;
    },
    setFollowUpWarn(warn) {
      followUpWarn = warn;
    },
    submitText(sessionId, content, submitOptions) {
      const driver = manager.driverOf(sessionId);
      if (driver === undefined) return undefined; // 未开会话返 undefined——可达非理论位（webui 受理竞窗挖掘 20 轮：受理面双锚收口抛 SESSION_NOT_FOUND；goal 唤醒闭包消费 undefined 走自愈重停靠链〔05:291〕）
      const run = driver.submit(content, submitOptions);
      // 回执面错误经 notify 回流呈现面（fire-and-forget 无未处理拒绝；await 方仍得真回执）
      void run.catch((err: unknown) => {
        // foldErrorText 单源（挖掘 27 轮 [11]）：全部生产提交入口（TUI/webui/
        // serve/run/goal 唤醒/trigger/scheduler）的统一错误回流面——BaseError
        // 码直呈（如 THINKING_LEVEL_INVALID），与命令分发路同口径（此前裸
        // 三元丢码属 wf_3c8b00b8 组α漏网位）
        channels.notify(sessionId, `提交失败：${foldErrorText(err)}`, {
          level: 'error',
        });
      });
      return run;
    },
    interrupt(sessionId) {
      manager.driverOf(sessionId)?.abort();
    },
    withdrawQueuedPrompt(sessionId, dedupeKey) {
      return manager.driverOf(sessionId)?.withdrawByDedupeKey(dedupeKey) ?? false;
    },
    // 栈级锚取值器（闭包 const 同名 shorthand——:306 装配锚优先/缺省归一根）
    workspaceAnchor,
    // 开机会话缺省策略（提取单源 openStartupSessionFor——删除编排焦点处置
    // seam 同源消费，05 §2.5 定形注②）
    openStartupSession: openStartupSessionFor,
    // 会话累计读面 + 落账通知（07 §4.1 注⑪⑥a——V-4 底栏供数链；实现体
    // 在当日读面同域定义，同 fail-open/增量直推形）
    sessionSpentOf,
    onSessionUsageLedgered(handler: () => void): Disposer {
      sessionUsageLedgerHandlers.add(handler);
      return () => {
        sessionUsageLedgerHandlers.delete(handler);
      };
    },
  };
}

/**
 * llm/usage 记账 model 字段解析（05 §1.1「model 实录优先」——四役漏扫修复批
 * mq-3）：响应自带 provider+model 双真值在场 → 拼全形 'provider/model'（仓内
 * 全形惯例——llm/model-id.ts formatModelId 同形；网关改道场景请求标识与响应
 * 实录分叉，实录入账）；任一缺席（含空串）→ 回落请求标识兜底——半形不拼，
 * 缺席就诚实记请求标识。
 */
function ledgerModelOf(provider: string | undefined, model: string | undefined, fallback: string): string {
  return provider && model ? `${provider}/${model}` : fallback;
}

/**
 * 判桶携窗（批 C·③——04 §3.5 批注【批 C·③】⑴「判桶位携窗」）：驱动注入的
 * classifyError 闭包本体——llm 域 classifyError 增可选窗口参后，静默溢出（stop 且
 * input+cacheRead 大于窗）与 length 零输出（length 且 output 0 且不小于窗 × 0.99）
 * 两路以窗为门；修前装配位直通不携窗，两路结构性关闭。
 *
 * 取窗模型键 = **失败消息自带的 provider / model 实录位**（04 §3.5 主控补充注 ①
 * ——run 内 `/model` 切换或钩子换档后同 run 再失败时，实录位与会话当前模型取值器
 * 可分叉；实录位才是真正报错的那次请求所用模型），任一缺席（含空串）回落会话
 * 当前模型取值器（fallbackModel——与驱动 model 取值器同式：per-session 覆盖 ??
 * resolveSessionModelOrBaseline）。窗口取值 = 栈级目录点查闭包 contextWindowOfModel
 * （解析序：目录声明值〔含自定义渠道声明位〕> 配置槽回退值 > 静态常量）。
 */
/** 静默溢出观测告警标签（批 C——04 §2 主控补充注 ①：循既有 LLM_* 日志族命名；诊断道标签非错误码） */
export const SILENT_OVERFLOW_WARN_TAG = '[LLM_SILENT_OVERFLOW]';

/** 末条 assistant/message 事件的实录取值面（观测位读笔——stopReason / usage / provider / model 原样） */
export interface LastAssistantRecord {
  readonly stopReason?: unknown;
  readonly usage?: Record<string, unknown>;
  readonly provider?: unknown;
  readonly model?: unknown;
}

/**
 * 日志**末条** assistant/message 事件的实录（批 C 静默溢出观测位的读笔）：与
 * lastUsageFactOf 不同——不做零报形回溯、不做可信计量判据，只是「末条本体」。
 * 无 assistant 事件 → undefined。
 */
export function lastAssistantRecordOf(log: SessionLog): LastAssistantRecord | undefined {
  const events = log.events();
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    if (event.type !== 'assistant/message') continue;
    const data = event.data as { stopReason?: unknown; usage?: unknown; provider?: unknown; model?: unknown } | null;
    if (typeof data !== 'object' || data === null) return {};
    return {
      stopReason: data.stopReason,
      ...(typeof data.usage === 'object' && data.usage !== null
        ? { usage: data.usage as Record<string, unknown> }
        : {}),
      provider: data.provider,
      model: data.model,
    };
  }
  return undefined;
}

/**
 * 静默溢出判据（批 C——上游 isContextOverflow Case 2 同式）：`stopReason = 'stop'` 且
 * `usage.input + usage.cacheRead` 大于窗（严格大于——上游两桶口径）。坏形一律不判：
 * usage 缺席 / 桶非数或非有限 / 窗非正有限数。
 */
export function isSilentOverflow(record: LastAssistantRecord, contextWindow: number): boolean {
  if (record.stopReason !== 'stop') return false;
  if (!(typeof contextWindow === 'number' && Number.isFinite(contextWindow) && contextWindow > 0)) return false;
  const bucket = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
  const usage = record.usage ?? {};
  return bucket(usage.input) + bucket(usage.cacheRead) > contextWindow;
}

export function classifyErrorWithWindowOf(
  message: AssistantMessage,
  fallbackModel: string,
  contextWindowOfModel: (model: string) => number,
  maxTokensOfModel?: (model: string) => number | undefined,
): ErrorBucket {
  const model = ledgerModelOf(message.provider, message.model, fallbackModel);
  return classifyError(message, contextWindowOfModel(model), maxTokensOfModel?.(model));
}

/**
 * 末次真计量笔（05 §2.1 判阈双源「真 token 主判」的供笔侧）：取日志**末条**
 * assistant/message 事件的计量快照（provider 报数随落账原样在场——05 §1.1）。
 *
 * 取值律（2026-12-05「真值供笔定形注」批注【批 A·④】【批 A·⑤】翻档）：
 * - 只看末条不回溯——上一轮的读数是上一形态的真值、不是本轮的，回溯即拿
 *   旧值冒充新真值（真值可用时不猜，真值缺席就明说缺席）；**唯一例外 = 零报形
 *   回溯**（批 C·②，见下条）；
 * - **零报形回溯例外**（批 C·②——05 §2.1「真值供笔定形注」主控裁定注 + 冷读
 *   补充注 ①/S3）：末条为 `stopReason ∈ {error, aborted}` 终值且在窗全和为 0
 *   （含 usage 缺席——零报形失败是「本轮没有测到」而非「上一形态的真值」）时，
 *   **倒扫回溯**最近一条在窗全和大于 0 的 assistant/message（途中再遇零报形
 *   笔照常越过）。修「报过一次超限、自救未成之后判阈跌入估算路并对中文低估约
 *   2.3 倍而判 below」的静默形。**界 = 最近一条 `compaction/surface`**（遮蔽生效
 *   的事实位——按 end 的终因取界会漏「surface 已落而 end 未落」的崩溃子形）：
 *   压前真值不再是下界、越过它取值即「压缩成功后首个请求零报形失败时取压前
 *   旧值再触发一次」的形；**界后无真值 = 无真值不猜**（回落估算路）。边界形：
 *   `compaction/end` 各终因与 `compaction/start` 不设界；携真值的 `length` 终值
 *   不属回溯形（它本身就是本轮实测）；非 error/aborted 的零计量终值仍不回溯
 *   （上条律维持）；
 * - 带出**四桶**（input / output / cacheRead / cacheWrite——同一事件同一读笔），
 *   判阈比较量 = 在窗四桶全和（服务侧以契约面 `inWindowTokensOf` 求和）；
 * - 可信计量判据 = **在窗全和大于 0**（修前 `input > 0`：100% 缓存命中时
 *   input = 0 而 cacheRead 满窗，整条真值连缓存桶一并丢弃、回落字符估算——
 *   对中文低估约 2.3 倍而判 below 的静默形）；
 * - 缺桶 / 非数不猜（不带键——求和侧按 0 计；basis 的 cache 两件维持缺桶不落键）；
 * - 全零 / 坏形 / 缺席（中止早退、脚本零报形）= 无真值：返回不携带，调用方回落
 *   投影字符估算（批 C·④ 起汉字 / 其余分道换算——estimate 兜底档语义在此保底而非在
 *   服务侧猜测）；
 * - contextWindow 由调用方经栈级目录点查闭包携带（本函数只读日志、不查目录）。
 */
export function lastUsageFactOf(log: SessionLog): UsageFact {
  const events = log.events();
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    // 回溯界（批 C·②）：最近一条 compaction/surface——界前的真值是压前读数，不取
    if (event.type === 'compaction/surface') return {};
    if (event.type !== 'assistant/message') continue;
    const data = event.data as { usage?: unknown; stopReason?: unknown } | null;
    // 零报形终值域（error / aborted）：本笔无可信计量时回溯；其余终值 = 无真值不猜
    const zeroReportShape = data !== null && (data.stopReason === 'error' || data.stopReason === 'aborted');
    const usage = typeof data === 'object' && data !== null ? data.usage : undefined;
    const record = typeof usage === 'object' && usage !== null ? (usage as Record<string, unknown>) : undefined;
    const fact = record === undefined ? undefined : usageFactOfRecord(record, event.seq);
    if (fact !== undefined) return fact;
    if (!zeroReportShape) return {}; // 末条已见而无可信计量——无真值不猜（不回溯）
    // 零报形：本轮没有测到——继续倒扫（下一轮循环里再见 surface 即止）
  }
  return {}; // 无可取的真值（空日志 / 界后全零报形）
}

/** 真值笔形（lastUsageFactOf 产物——usage 缺席 = 无真值，调用方回落估算路） */
type UsageFact = {
  usage?: { input: number; output?: number; cacheRead?: number; cacheWrite?: number; anchorSeq?: number };
};

/**
 * 单条 assistant/message 用量记录 → 真值笔（undefined = 该笔无可信计量）：四桶
 * 数型透传、其余三桶缺桶不带键、全和不大于 0 即不可信。input 位缺桶 / 非数一律
 * 按 0 计（05 §2.1「真值供笔定形注」主控补充注——只在求和侧：input 位坏形不致
 * 整笔丢弃，可信与否只看在窗全和）。anchorSeq 随采笔 seq 携出供算锚后边际（②1 批）。
 */
function usageFactOfRecord(record: Readonly<Record<string, unknown>>, anchorSeq: number): UsageFact | undefined {
  const bucket = (key: string): number | undefined => {
    const value = record[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  };
  const input = bucket('input') ?? 0;
  const output = bucket('output');
  const cacheRead = bucket('cacheRead');
  const cacheWrite = bucket('cacheWrite');
  if (inWindowTokensOf({ input, output, cacheRead, cacheWrite }) <= 0) return undefined;
  return {
    usage: {
      input,
      ...(output !== undefined ? { output } : {}),
      ...(cacheRead !== undefined ? { cacheRead } : {}),
      ...(cacheWrite !== undefined ? { cacheWrite } : {}),
      anchorSeq,
    },
  };
}

/**
 * lane 帽缺省容量（04 §4——码面缺省参数非契约常数，观测证据可再裁；
 * 对齐常见 LLM 供应商并发档量级）。
 */
export const DEFAULT_RUN_LANE_CAPACITY = 16;

/**
 * lane 帽容量解析（04 §4 宿主级 run 并发帽——channels 消息语义批 m-2）：
 * 解析序 = 显式覆盖位 > env `BERRY_AGENT_MAX_CONCURRENT_RUNS` > 缺省 16。
 * 非正整数 fail-loud 拒（RangeError）——空帽/坏帽是死配置（queue capacity
 * 同律）。
 */
export function resolveRunLaneCapacity(override: number | undefined, env: Record<string, string | undefined>): number {
  const raw = override ?? env['BERRY_AGENT_MAX_CONCURRENT_RUNS'];
  if (raw === undefined) return DEFAULT_RUN_LANE_CAPACITY;
  // 字串形全串 /^\d+$/ 判——parseInt 截停会把 '16x'/'16.5'/'0x10'/'+16'/' 16' 类
  // 尾随垃圾静默放行成 16，与「空帽/坏帽是死配置」的 fail-loud 自述相悖
  let value: number;
  if (typeof raw === 'number') {
    value = raw;
  } else if (/^\d+$/.test(raw)) {
    value = Number.parseInt(raw, 10);
  } else {
    value = Number.NaN;
  }
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(
      `lane 并发容量须为正整数，收到 ${String(raw)}——空值/坏值是死配置（BERRY_AGENT_MAX_CONCURRENT_RUNS / maxConcurrentRuns）`,
    );
  }
  return value;
}

/** env 名（04 §5——2026-09-13 复盘修复 #44 F3；07 环境变量 BERRY_AGENT_* 前缀族） */
export const BACKGROUND_BUDGET_TOKENS_ENV = 'BERRY_AGENT_BACKGROUND_BUDGET_TOKENS';

/**
 * 当日后台预算限额解析（04 §5 env 旋钮）：env 缺席 = undefined（缺省 4M 由
 * llm 件单源持有——本函数只产覆盖位）。坏形 fail-loud 启动当场红（与 lane
 * 帽/静置窗两旋钮同律：坏预算值是死配置，静默回落缺省会吞掉用户显式
 * 降额/提额意图）。零值合法（显式关池——canAfford 恒 false，停靠腿承接）。
 */
export function resolveBackgroundBudgetTokens(env: Record<string, string | undefined>): number | undefined {
  const raw = env[BACKGROUND_BUDGET_TOKENS_ENV];
  if (raw === undefined || raw === '') return undefined;
  // 字串形全串 /^\d+$/ 判（同 resolveRunLaneCapacity——parseInt 截停防）
  if (!/^\d+$/.test(raw)) {
    throw new RangeError(
      `当日后台预算限额须为非负整数字串，收到 "${raw}"——格式不对，已停止启动（${BACKGROUND_BUDGET_TOKENS_ENV}）`,
    );
  }
  return Number.parseInt(raw, 10);
}

/* ---------------- 流活性 watchdog 双帽（04 §3.8——批 A 落码） ---------------- */

/** 流层 idle 帽 env 名（04 §3.8.1——主防线：流事件间隔监视） */
export const LLM_IDLE_TIMEOUT_MS_ENV = 'BERRY_AGENT_LLM_IDLE_TIMEOUT_MS';

/** 流层 idle 帽缺省 5 分钟（04 §3.8.1——正常流事件间隔毫秒-秒级，5min 零事件 = 网关半死/连接黑洞） */
export const DEFAULT_LLM_IDLE_TIMEOUT_MS = 300_000;

/** 编排层时滞帽 env 名（04 §3.8.3——纵深层：issue-session watchdog 第三判据） */
export const SESSION_STALL_TIMEOUT_MS_ENV = 'BERRY_AGENT_SESSION_STALL_TIMEOUT_MS';

/**
 * 编排层时滞帽缺省 15 分钟（04 §3.8.3 冷读定谳——独立键独立缺省）：须 ≥ 流层
 * 帽且 ≥ 工具单跑上限（§8 bash timeoutMs 上限 600s）+ 余量，保分层序恒立
 * 「编排帽 > 流层帽——流层先响（delta 级灵敏），编排兜底（durable 级迟钝）」。
 */
export const DEFAULT_SESSION_STALL_TIMEOUT_MS = 900_000;

/**
 * 流层 idle 帽解析（04 §3.8.1 env 解析律）：缺席 = 缺省 5min；`0` = 显式关
 * （「缺席」与「0」两态分明——关也留痕，warn 在装配位非本纯函数）；坏形
 * fail-loud 启动红（死配置同律——旋钮写错须当场可见）。
 */
export function resolveLlmIdleTimeoutMs(env: Record<string, string | undefined>): number {
  const raw = env[LLM_IDLE_TIMEOUT_MS_ENV];
  if (raw === undefined || raw === '') return DEFAULT_LLM_IDLE_TIMEOUT_MS;
  // 字串形全串 /^\d+$/ 判（同 resolveBackgroundBudgetTokens——parseInt 截停防）
  if (!/^\d+$/.test(raw)) {
    throw new RangeError(
      `流式空闲超时须为非负整数字串（毫秒），收到 "${raw}"——格式不对，已停止启动（${LLM_IDLE_TIMEOUT_MS_ENV}）`,
    );
  }
  return Number.parseInt(raw, 10);
}

/**
 * 编排层时滞帽解析（04 §3.8.3——解析律与流层键同族）：缺席 = 缺省 15min；
 * `0` = 显式关（纵深缺席，warn 留痕同款）；坏形 fail-loud 启动红。
 */
export function resolveSessionStallTimeoutMs(env: Record<string, string | undefined>): number {
  const raw = env[SESSION_STALL_TIMEOUT_MS_ENV];
  if (raw === undefined || raw === '') return DEFAULT_SESSION_STALL_TIMEOUT_MS;
  if (!/^\d+$/.test(raw)) {
    throw new RangeError(
      `会话停滞超时须为非负整数字串（毫秒），收到 "${raw}"——格式不对，已停止启动（${SESSION_STALL_TIMEOUT_MS_ENV}）`,
    );
  }
  return Number.parseInt(raw, 10);
}

/**
 * watchdog 双帽交叉校验（04 §3.8.3 执法点——装配根 fail-loud）：两键独立可调，
 * 「编排帽 ≥ 流层帽」不变式在此执法——stall < idle 即启动红（resolveRunLaneCapacity
 * 「死配置 fail-loud」先例同律：错配是误杀面的合法配置回归形）。流层帽 0 = 关
 * 时编排帽独立存在不受交叉校验约束（纵深独走合法——主防缺席纵深在场）；两关
 * 态各自由装配位 warn 留痕（§3.8.1 关也留痕同款）。
 */
export function assertWatchdogHatOrder(llmIdleTimeoutMs: number, sessionStallTimeoutMs: number): void {
  if (llmIdleTimeoutMs > 0 && sessionStallTimeoutMs > 0 && sessionStallTimeoutMs < llmIdleTimeoutMs) {
    throw new RangeError(
      `会话停滞超时（${sessionStallTimeoutMs}ms）须不小于流式空闲超时（${llmIdleTimeoutMs}ms）` +
        `——此序为防误杀设计，不可颠倒（${LLM_IDLE_TIMEOUT_MS_ENV} / ${SESSION_STALL_TIMEOUT_MS_ENV}）`,
    );
  }
}

/** 当日零点毫秒（本地时区——「当日」语义随用户挂钟；04 §5 日池窗） */
export function startOfTodayMs(now: number = Date.now()): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * pi-ai env 静态 key 键名镜像（B3 联动批——裁决三供血面 env 优先律判定位）。
 *
 * pi-ai 的 getApiKeyEnvVars 映射不在 package exports（不可 import）——此处
 * 同源自写镜像（recovery.ts QUOTA_TEXT_PATTERN「模块内私有不导出，此处同款
 * 自写」同律先例）。特例表钉定 pi-ai env-api-keys 偏离一般律的键面（对拍锁
 * 见 conversation-stack.test.ts：钉定快照 + 实读上游源码的动态锁——pi-ai
 * 升级后上游键面有变即红）；一般律 = provider id kebab → snake 大写 + 后缀
 * `_API_KEY`（pi-ai 未知 provider 不查 env，本镜像按宿主命名约定外推——
 * 03 §10.9「模型 key env 缺省位」的自定义 provider 常规命名形）。消费位 =
 * 供血 wrapper env 占位判 + 装配根 seam refreshNow 的 env-static 前判（N2：
 * env 面不在 credentials 件内注入）。
 * 2026-12-01 随 pi-ai 1.7.0 重推导：qwen-token-plan 族由单键改「按计划分键
 * 在前、两计划旧共享的区域键兜底在后」的四 provider 形（镜像此前只钉了
 * individual 的旧共享键——只设新分键的用户上游能鉴权、本宿主却报未配置）。
 */
const PROVIDER_API_KEY_ENV_SPECIALS: Readonly<Record<string, readonly string[]>> = {
  'github-copilot': ['COPILOT_GITHUB_TOKEN'],
  anthropic: ['ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_OAUTH_TOKEN', 'ANTHROPIC_API_KEY'],
  google: ['GEMINI_API_KEY'],
  'google-vertex': ['GOOGLE_CLOUD_API_KEY'],
  // pi-ai 1.0.3 由 azure-openai-responses 更名 azure（键随迁，值不变）
  azure: ['AZURE_OPENAI_API_KEY'],
  huggingface: ['HF_TOKEN'],
  'vercel-ai-gateway': ['AI_GATEWAY_API_KEY'],
  // moonshotai 单段 id 一般律外推 MOONSHOTAI_API_KEY，上游实读 MOONSHOT_API_KEY
  moonshotai: ['MOONSHOT_API_KEY'],
  'moonshotai-cn': ['MOONSHOT_API_KEY'],
  'opencode-go': ['OPENCODE_API_KEY'],
  'kimi-coding': ['KIMI_API_KEY'],
  // 上游键名拼写即 CLOUDFLARE（含 L）——曾误写 CLOUDFARE（sweep22 勘正）
  'cloudflare-workers-ai': ['CLOUDFLARE_API_KEY'],
  'cloudflare-ai-gateway': ['CLOUDFLARE_API_KEY'],
  // qwen-token-plan 族（pi-ai 1.7.0 envMap 同序）：每计划分键在前，区域共享键兜底
  'qwen-token-plan': ['QWEN_TOKEN_PLAN_TEAM_API_KEY', 'QWEN_TOKEN_PLAN_API_KEY'],
  'qwen-token-plan-cn': ['QWEN_TOKEN_PLAN_TEAM_CN_API_KEY', 'QWEN_TOKEN_PLAN_CN_API_KEY'],
  'qwen-token-plan-individual': ['QWEN_TOKEN_PLAN_INDIVIDUAL_API_KEY', 'QWEN_TOKEN_PLAN_API_KEY'],
  'qwen-token-plan-individual-cn': ['QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY', 'QWEN_TOKEN_PLAN_CN_API_KEY'],
};

/**
 * ob-3 连通微探针双帽值（毫秒）：AbortSignal 请求级（消费位铸）+
 * timeoutMs 连接级（探针工厂 defaults）——07 ob-3 改裁注「15s 双帽」。
 */
export const SETUP_PROBE_TIMEOUT_MS = 15_000;

/** provider → env 静态 key 键名族（占位判 = 任一键非空值在场） */
export function providerApiKeyEnvNames(provider: string): readonly string[] {
  // 查表只认自有键（2026-12-03 收官复审扫尾批①）：普通对象下标会把原型链名
  //（toString / constructor / __proto__ 等）查出函数，下游 .some() 抛 TypeError——
  // ACP set_model / set_config_option 传 toString/m1 会把 -32602 炸成 -32603
  const special = Object.hasOwn(PROVIDER_API_KEY_ENV_SPECIALS, provider)
    ? PROVIDER_API_KEY_ENV_SPECIALS[provider]
    : undefined;
  if (special !== undefined) return special;
  return [`${provider.replace(/-/g, '_').toUpperCase()}_API_KEY`];
}

/**
 * 特例表 provider id 集（镜像对拍锁的死键锚读面——表本体私有；宿主产码零
 * 消费位）。上游更名/下架的 provider 若残留在特例表里，env 判定永远漏判。
 */
export function providerApiKeyEnvSpecialIds(): readonly string[] {
  return Object.keys(PROVIDER_API_KEY_ENV_SPECIALS);
}

/**
 * llm/usage 聚合共享核（三读面单源——04 §5 聚合读面/07 §4.1 注⑪⑥a 会话
 * 累计读面）：queryEvents 窗过滤形参化（时间窗 sinceMs / 会话域 sessionId
 * 两维随调用方）+ 车道口径参数化（05 §1.1 口径）。SUM(input+output) 主计费
 * 桶（cache 桶进观察面板不进闸门/呈现）。lane：'background' = 闸门口径
 * （priority 过滤——canAfford/预警三档/reserve 线消费）；'all' = 全道呈现
 * 口径（车道不过滤——/status 副屏快照档消费〔V-4 注⑪⑤ 今日段退役迁位〕，
 * 前台笔照进）。分页游标走满（页帽顶格 10000——当日调用密度远不及帽，走满
 * 是完整性防御非热路径；超长会话笔数可越单页帽，聚合沿 nextCursor 翻页至
 * 尽、不做帽内近似——05 §3.4 对端注）。读失败上抛由调用方定姿态（装配位
 * fail-open + warn——预算软闸门/呈现面均不反噬请求路）。
 *
 * callId 去重（data-integrity L2——fork/导入种子前缀去重语义）：fork
 * （forkPrefix 逐字复制）、goal 切片续跑（slicePrefix）与同日导出再导入
 * 都会把源会话前缀的 llm/usage 连同**原 callId** 复制进新会话（time 原值
 * 保留）——同一笔真实开销在多会话副本中各存一份。callId 是 settlement
 * 幂等身份（complete 路随机 UUID / run 路 `run:<sessionId>:<seq>`——同
 * id 即同一笔），故按 callId 去重：副本同 id 只计一次（Set 跨分页页外
 * 持——页边界不丢身份）；无 callId 的旧事件照计不回退（字段引入前形态）。
 */
function aggregateUsageEvents(
  store: { queryEvents(filter: QueryEventsFilter): QueryEventsResult },
  window: { sinceMs?: number; sessionId?: string },
  lane: 'background' | 'all',
): number {
  let sum = 0;
  const seenCallIds = new Set<string>();
  let cursor: string | null | undefined = undefined;
  do {
    const page = store.queryEvents({
      types: ['llm/usage'],
      ...(window.sinceMs !== undefined ? { sinceMs: window.sinceMs } : {}),
      ...(window.sessionId !== undefined ? { sessionId: window.sessionId } : {}),
      limit: 10_000,
      ...(cursor !== undefined ? { cursor } : {}),
    });
    for (const event of page.events) {
      const data = event.data as {
        priority?: string;
        callId?: string;
        usage?: { input?: number; output?: number };
      };
      // 前台照入账不进闸门——仅 background 口径过滤；全道呈现口径照计。
      // 去重位在车道过滤之后：副本与原件同 priority（逐字复制）先后无影响
      if (lane === 'background' && data.priority !== 'background') continue;
      const callId = data.callId;
      if (callId !== undefined && callId !== '') {
        // fork/导入副本——同笔已计（跨会话副本在时间窗/全库聚合中相遇）
        if (seenCallIds.has(callId)) continue;
        seenCallIds.add(callId);
      }
      sum += (data.usage?.input ?? 0) + (data.usage?.output ?? 0);
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return sum;
}

/** 当日后台已耗聚合（闸门口径——canAfford/预警三档/reserve 线的读侧单源） */
export function aggregateBackgroundSpentToday(
  store: { queryEvents(filter: QueryEventsFilter): QueryEventsResult },
  sinceMs: number,
): number {
  return aggregateUsageEvents(store, { sinceMs }, 'background');
}

/** 当日全道已耗聚合（呈现口径——allLanesSpentToday 读面的聚合腿：前台笔照进） */
export function aggregateSpentToday(
  store: { queryEvents(filter: QueryEventsFilter): QueryEventsResult },
  sinceMs: number,
): number {
  return aggregateUsageEvents(store, { sinceMs }, 'all');
}

/**
 * 会话累计聚合（07 §4.1 注⑪⑥a——V-4 底栏供数链）：指定会话 llm/usage
 * durable 事件聚合 SUM(input+output) 主计费桶。与当日双读面同族但**维度
 * 分立**——按 sessionId 域（非时间窗）、车道不过滤（呈现口径，同
 * aggregateSpentToday 的 all 腿）；翻页聚尽语义同共享核头注。
 */
export function aggregateSessionSpent(
  store: { queryEvents(filter: QueryEventsFilter): QueryEventsResult },
  sessionId: string,
): number {
  return aggregateUsageEvents(store, { sessionId }, 'all');
}

/** 宿主级 run 并发闸（04 §4 lane 帽）：计数信号量 + FIFO 等位队列 */
export interface RunLaneGate {
  /**
   * 同步试位（04 §4——受理即落账的同步段保持）：帽内有空位即取并返释放器；
   * 帽满返 undefined。不变量：等位队列非空 ⟺ 帽满（释放即 FIFO 补位）——
   * 试位成功时必无排队者，公平性不破。
   */
  tryAcquire(): (() => void) | undefined;
  /** 取位（帽内有空位即 resolve 释放器；帽满挂起排 FIFO——背压不拒服务） */
  acquire(): Promise<() => void>;
  /** 在飞计数（诊断/测试面） */
  readonly inFlight: number;
  /** 排队计数（诊断/测试面——logger 观测位，v1 不立事件词） */
  readonly queued: number;
}

/**
 * 造宿主级 run 并发闸（04 §4——排队非拒收：帽满排队 FIFO、释放依序续跑；
 * openclaw CommandLane 先例的宿主级对位）。lane 队列是内存态：退出 drain
 * 不等待排队件（与 PendingMessageQueue 崩溃即丢同语义——04 §1）。释放器
 * 幂等（双调安全——driver kick 的 finally 腿防御）。
 */
export function createRunLaneGate(capacity: number): RunLaneGate {
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new RangeError(`lane 并发容量须为正整数，收到 ${capacity}——空值是死配置`);
  }
  let inFlight = 0;
  /** FIFO 等位队列（帽满时的挂起取位——resolve 载释放器） */
  const waiting: Array<(release: () => void) => void> = [];

  /** 释放在飞位；有等位者则依 FIFO 直接移交（等位者即刻在飞——无缝续跑） */
  const releaseSlot = (): void => {
    inFlight -= 1;
    const next = waiting.shift();
    if (next === undefined) return;
    inFlight += 1;
    next(makeRelease());
  };

  /** 造幂等释放器（每次取位独立一枚——双调只是无操作，不双扣在飞位） */
  const makeRelease = (): (() => void) => {
    let used = false;
    return () => {
      if (used) return;
      used = true;
      releaseSlot();
    };
  };

  return {
    tryAcquire(): (() => void) | undefined {
      if (inFlight >= capacity) return undefined;
      inFlight += 1;
      return makeRelease();
    },
    acquire(): Promise<() => void> {
      return new Promise((resolve) => {
        if (inFlight < capacity) {
          inFlight += 1;
          resolve(makeRelease());
          return;
        }
        waiting.push(resolve);
      });
    },
    get inFlight(): number {
      return inFlight;
    },
    get queued(): number {
      return waiting.length;
    },
  };
}

/**
 * 人面会话来源闭集（R185——07 §4.1 L220 / L811、05 §2.5 L306 对端）：
 * `/sessions` 清单缺省与启动按 cwd 选取最新会话均限定此三来源，
 * `trigger` / `delegation` 无头会话不入选（`/sessions` 独立来源位切至「全部来源」后可见）。
 */
const HUMAN_SESSION_ORIGINS: readonly string[] = Object.freeze(['conversation', 'fork', 'import']);

/** 路径存在性探测（文件或目录均可；权限/断链异常视同不存在） */
function fsPathExists(p: string): boolean {
  try {
    statSync(p);
    return true;
  } catch {
    return false;
  }
}

/** realpath 兜底（断链或未落盘路径回退 resolve） */
function safeRealpath(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

/** 解析 `.git` 文件内的 `gitdir:` 指针（缺席 / 不可读返回 undefined） */
function readDotGitPointer(gitFile: string): string | undefined {
  try {
    const content = readFileSync(gitFile, 'utf8');
    for (const line of content.split('\n')) {
      if (line.startsWith('gitdir:')) return line.slice('gitdir:'.length).trim();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * 解析检出根下 `.git` 条目（目录或 `gitdir:` 指针文件）对应的规范 `commonDir`：
 * - 目录形（常规主仓）：`commonDir === safeRealpath(dotGitPath)`；
 * - 文件形（linked worktree / submodule）：解析 `gitdir:`（相对路径以 `.git` 文件物理所在目录为基），
 *   校验目标目录实存；若其下有 `commondir` 文件则按相对该目录解析为规范 `commonDir`，
 *   否则（submodule 独立成域）`commonDir = gitdir 目标目录`；
 * - 同返未 realpath 的 `literalCommonDir`，保留 macOS `/var` ↔ `/private/var` 符链字面形供库行匹配；
 * - 不存在、不可读、指针畸形或目标目录缺席均返回 null。
 */
function resolveDotGitCommonDir(dotGitPath: string): {
  readonly commonDir: string;
  readonly literalCommonDir: string;
  readonly isDir: boolean;
} | null {
  let st;
  try {
    st = statSync(dotGitPath);
  } catch {
    return null;
  }
  if (st.isDirectory()) {
    const real = safeRealpath(dotGitPath);
    return { commonDir: real, literalCommonDir: resolve(dotGitPath), isDir: true };
  }
  if (!st.isFile()) return null;
  const rawGitdir = readDotGitPointer(dotGitPath);
  if (rawGitdir === undefined || rawGitdir === '') return null;
  const dotGitParentLiteral = dirname(resolve(dotGitPath));
  const dotGitParentReal = safeRealpath(dotGitParentLiteral);
  const literalGitDir = isAbsolute(rawGitdir) ? resolve(rawGitdir) : resolve(dotGitParentLiteral, rawGitdir);
  const gitDir = safeRealpath(isAbsolute(rawGitdir) ? rawGitdir : resolve(dotGitParentReal, rawGitdir));
  let gitDirSt;
  try {
    gitDirSt = statSync(gitDir);
  } catch {
    return null;
  }
  if (!gitDirSt.isDirectory()) return null;
  const commondirPath = join(gitDir, 'commondir');
  if (fsPathExists(commondirPath)) {
    let rawCommon: string;
    try {
      rawCommon = readFileSync(commondirPath, 'utf8').trim();
    } catch {
      return null;
    }
    if (rawCommon === '') return null;
    const commonDir = safeRealpath(isAbsolute(rawCommon) ? rawCommon : resolve(gitDir, rawCommon));
    const literalCommonDir = isAbsolute(rawCommon) ? resolve(rawCommon) : resolve(literalGitDir, rawCommon);
    return { commonDir, literalCommonDir, isDir: false };
  }
  // submodule 无 commondir：独立成域（gitdir 目标目录实身即公共目录）
  return { commonDir: gitDir, literalCommonDir: literalGitDir, isDir: false };
}

/**
 * 校验 `primaryRoot = dirname(commonDir)` 是否为有效主仓检出（对位 codex worktree.rs:74-81）：
 * 仅当 `basename(commonDir) === '.git'`，且 `primaryRoot/.git` 实存为非符号链目录并规范解析回同一 `commonDir`
 * 时成立——裸仓（bare repo，如 `/srv/proj.git`）的父目录 `/srv` 不满足此判据，绝不被误当主检出或纳入 `roots`。
 */
function isPrimaryCheckoutRoot(primaryRoot: string, commonDir: string): boolean {
  if (basename(commonDir) !== '.git') return false;
  const primaryDotGit = join(primaryRoot, '.git');
  try {
    const lst = lstatSync(primaryDotGit);
    if (!lst.isDirectory() || lst.isSymbolicLink()) return false;
    return safeRealpath(primaryDotGit) === commonDir;
  } catch {
    return false;
  }
}

/**
 * 同 git 仓库全部 linked worktree 检出根收集（R185——复现 codex
 * `git-utils/src/worktree.rs:93-155 linked_worktree_cwds` 与
 * `resume_picker.rs:2676-2684 local_repo_filter_available`，零 git 子进程、纯 fs 直读）：
 * - 自 `cwd` 向上找最近 `.git`；非 git 目录或损坏指针返 null（无 Repo 档）；
 * - 常规库（`.git` 目录）与 linked worktree（`.git` 文件 → `gitdir` → `commondir`）
 *   归一到同一主仓 `commonDir`；submodule 无 `commondir` 独立成域；
 * - `canonicalCheckouts` **只记检出根**（子目录 `cwd` 仅入 `roots` 匹配子目录会话、不计入检出数——
 *   避免单 worktree 仓子目录或 submodule 子目录误报 `checkouts = 2`）；
 * - 主仓根仅当 `basename(commonDir) === '.git'` 且主根下 `.git` 为非符号链目录指向 `commonDir`
 *   时才视为有效主检出（排除 bare repo 父目录误计检出与误吞无关会话）；
 * - 扫描 `commonDir/worktrees/<name>/gitdir` 时校验目标 `.git` 文件实存且反向解析回同一 `commonDir`
 *   才计入（过滤已删 `.git` 或异仓的残留 stale 记录）；
 * - `roots` 含字面路径与 realpath 双形（库行 workspace_root 取登记值原样——兼容
 *   macOS `/var` ↔ `/private/var` 符链形）；
 * - `checkouts` = realpath 去重后的独立检出数——`> 1` 即 Repo 档可用（codex 同判）。
 */
function linkedWorktreeRoots(cwd: string): { readonly roots: readonly string[]; readonly checkouts: number } | null {
  let dir = resolve(cwd);
  let gitPath: string | undefined;
  for (;;) {
    const candidate = join(dir, '.git');
    if (fsPathExists(candidate)) {
      gitPath = candidate;
      break;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  if (gitPath === undefined) return null;

  const currentMeta = resolveDotGitCommonDir(gitPath);
  if (currentMeta === null) return null;

  const resolvedCwd = resolve(cwd);
  const realCwd = safeRealpath(cwd);
  const checkoutRootLiteral = dirname(gitPath);
  const { commonDir } = currentMeta;

  const roots = new Set<string>();
  const canonicalCheckouts = new Set<string>();
  const addCheckout = (target: string): void => {
    if (!fsPathExists(target)) return; // 已移除的 worktree（prunable）——跳过
    roots.add(target);
    const real = safeRealpath(target);
    roots.add(real);
    canonicalCheckouts.add(real);
  };

  // 当前锚（字面 + realpath）仅入 roots 供子目录会话匹配，不计入检出计数
  roots.add(resolvedCwd);
  roots.add(realCwd);
  addCheckout(checkoutRootLiteral);

  // 仅当 commonDir 实为有效主仓 `.git` 目录时才将主仓根计入检出与 roots（排除 bare repo 父目录）
  const primaryRoot = safeRealpath(dirname(commonDir));
  if (isPrimaryCheckoutRoot(primaryRoot, commonDir)) {
    addCheckout(primaryRoot);
    // 同步保留主仓未 realpath 的字面形（macOS `/var` ↔ `/private/var` 符链同库匹配）
    const literalPrimaryRoot = dirname(currentMeta.literalCommonDir);
    if (fsPathExists(literalPrimaryRoot) && safeRealpath(literalPrimaryRoot) === primaryRoot) {
      roots.add(literalPrimaryRoot);
    }
  }

  // 扫描 commonDir/worktrees/*/gitdir 收集全部有效 linked worktree
  const worktreesDir = join(commonDir, 'worktrees');
  if (fsPathExists(worktreesDir)) {
    try {
      const entries = readdirSync(worktreesDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      for (const entry of entries) {
        const adminDir = join(worktreesDir, entry.name);
        const gitdirFile = join(adminDir, 'gitdir');
        if (!fsPathExists(gitdirFile)) continue;
        let rawTarget: string;
        try {
          rawTarget = readFileSync(gitdirFile, 'utf8').trim();
        } catch {
          continue;
        }
        if (rawTarget === '') continue;
        const wtDotGit = isAbsolute(rawTarget) ? rawTarget : resolve(adminDir, rawTarget);
        if (basename(wtDotGit) !== '.git') continue; // 非检出指针形（codex 同判）
        // 严格反向校验：`.git` 必须为实存文件且反向解析回同一 commonDir（过滤残留 stale worktree 记录）
        const wtMeta = resolveDotGitCommonDir(wtDotGit);
        if (wtMeta === null || wtMeta.isDir || wtMeta.commonDir !== commonDir) continue;
        addCheckout(dirname(wtDotGit));
      }
    } catch {
      // worktrees 目录不可读——降级为当前已知检出集
    }
  }

  return { roots: [...roots], checkouts: canonicalCheckouts.size };
}

/** closer 内在飞 run 结算等待帽（件D1——须小于运行时 closer 总帽 5s：留强杀余量） */
export const RUN_SETTLE_WAIT_HAT_MS = 4000;

/** 结算等待轮询步长（件D1——结算在微任务链毫秒级完成，10ms 步长观测足够细） */
export const RUN_SETTLE_POLL_MS = 10;

/**
 * 帽内自持等待 run 闸归零（件D1——04 §1②「closer 收口 drain——在飞子代理/
 * 子进程结算及在飞后台 LLM 链」条款的码面兑现）：run 位释放附在结算尾段
 * （turn/end / llm/usage 桥接等收尾事件入队之后，driver 结算序——释放器
 * 挂 settled 链尾），故闸归零 ⟺ 收尾事件已在 write-behind 队列——closer
 * 等到这里才返，③ flush 才能把这些事件落 durable（修前形：无人等在飞
 * run，收尾事件在 ⑥ 关库后才入队）。
 *
 * @returns false = 到帽未归零（调用方 warn 后放行——帽子语义是放弃等待
 *   不是杀 run；残余事件由 write-behind 关库终态折失败态兜底〔件D1 ②层〕）
 */
export async function waitForRunLaneIdle(
  gate: { readonly inFlight: number },
  options: { hatMs?: number; pollMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<boolean> {
  const hatMs = options.hatMs ?? RUN_SETTLE_WAIT_HAT_MS;
  const pollMs = options.pollMs ?? RUN_SETTLE_POLL_MS;
  const sleep = options.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let waited = 0;
  while (gate.inFlight > 0) {
    if (waited >= hatMs) return false;
    const slice = Math.min(pollMs, hatMs - waited);
    await sleep(slice);
    waited += slice;
  }
  return true;
}
