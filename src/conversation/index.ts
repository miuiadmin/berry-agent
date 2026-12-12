/**
 * conversation 模块公开面（02 §4.1 #11 对话本体——裁决①并入不可卸）。
 *
 * 批 11b 契约先行起面：构造契约（ConversationDriverOptions + 注入族）与
 * 重播种纯函数；批 11c 起 driver 本体入此面（durable 接线 + runTurns 重试
 * 循环 + 溢出兜底 + 队列通道机制面）；三通道路由收口/取消模型/resume 续接
 * 归 11d，open 域工具与审批三件归 11e，ctx.agent 服务面/多会话编排/披露段
 * 注入/审批挂起通知归 11f；批 12 host 装配根消费。
 */
export type {
  AuthRefreshNotice,
  AuthRefreshOutcome,
  AuthRefreshSeam,
  AuthRefreshUnavailableReason,
  ContextTransformInput,
  ConversationDriverOptions,
  DriverFinishGateOptions,
  ExecToolService,
  ExecSessionDeps,
  GroupedQueuePreview,
  PreStepInput,
  ReseededTimeline,
  RestoredQueueItem,
  RetryPolicyConfig,
  RunSettledReceipt,
  SessionLifecycleEvent,
  SubmitOptions,
} from './types.js';
export {
  AGENT_PRE_STEP_EVENT,
  CONTEXT_TRANSFORM_EVENT,
  DEFAULT_RETRY_POLICY,
  SESSION_LIFECYCLE_EVENT,
} from './types.js';
export { reseedTimeline } from './reseed.js';
export type { FinishGateEvaluateInput, FinishGateObservedJob, FinishGateOpenGoalItem } from './finish-gate.js';
export { FINISH_GATE_CLOSURE_INSTRUCTION, createDisabledFinishGateReport, evaluateFinishGate } from './finish-gate.js';
export { ConversationDriver } from './driver.js';
export type { SubmitResult } from './driver.js';
// 操控面码注册（02 §5.3 SESSION_ 族操控五码——e-4 落码批；import 发生才注册）
import './codes.js';
// 跨会话操控面（03 §2.2 第十一面 sessions-control——e-4 落码批：契约 + 受理器）
export type {
  ControlCaller,
  ControlInterruptReceipt,
  ControlSendReceipt,
  ControlUsedRecord,
  ControlWithdrawReceipt,
  SessionInterruptInput,
  SessionsControlDeps,
  SessionsControlFace,
  SessionSendInput,
  SessionWithdrawInput,
} from './control.js';
export {
  A2A_ROUND_LIMIT_DEFAULT,
  bindControlForPlugin,
  CONTROL_CROSS_CAPABILITY,
  controlSourceOf,
  createSessionsControl,
  SESSIONS_CONTROL_SERVICE,
} from './control.js';
export type { PluginControlFace } from './control.js';
// 跨会话操控工具族（e-4 操控腿——宿主内建固定三件薄包装，恒挂载）
export type { ControlToolsDeps } from './control-tools.js';
export { createControlTools } from './control-tools.js';
// todo 机器（11e：fold 推导 + conversation/todo 角色 + 快照注入 + 工具件；
// 15b：goal 段升格窄面 TodoGoalScope——组合根 goalScopeFor 闭包注入位；
// 挖掘 35 轮 B8：collectTodoSnapshots 快照全序列读面——TUI todo-snapshot 块）
export type { TodoItemData, TodoGoalScope, TodoSnapshotEntry } from './todo.js';
export {
  TODO_ROLE,
  collectTodoSnapshots,
  createTodoTool,
  ensureTodoRole,
  foldTodoTable,
  renderTodoTable,
  todoSnapshotMessage,
} from './todo.js';
// 会话用量折叠（R7 批 10k /usage——全 run 累计投影；装配注入通道核）
export type { SessionUsageSummary } from './usage.js';
export { foldSessionUsage, ZERO_SESSION_USAGE } from './usage.js';
// 模型调用台账折叠（ZCode TUI 对标批 B3 /calls——调用明细投影：尾窗行集 +
// 全量计数；装配注入通道核，同 usage 位姊妹）
export type { CallLogEntry, CallLogStatus, CallLedger } from './calls.js';
export { CALL_LEDGER_LIMIT, foldCallLedger } from './calls.js';
// 档位切换面 thinking 半边（2026-09-17 会话档位切换面批 F1——05 §1.1
// session/thinking-level 行写入者兑现：append 面 + fold 读面 + 七档词表单源；
// 单写者律 = 宿主装配独占，host 跨模块消费走本公开面）
export type { ThinkingLevelEventData } from './thinking-level.js';
export {
  foldSessionThinkingLevel,
  isThinkingLevel,
  setSessionThinkingLevel,
  THINKING_LEVELS,
} from './thinking-level.js';
// 档位切换面 sandbox 半边（2026-09-17 会话档位切换面批 F2——05 §1.1
// sandbox/mode 行写入者兑现：append 面 + fold 读面〔委托 safety
// resolveEffectiveMode 零新 fold〕；单写者律 = 宿主装配独占，host 跨模块
// 消费走本公开面）。2026-12-07 YOLO 模式对 Stage 2b-②：append 面增会话基线
// （两轴 boot 解析值——必填）与配对位（只在进 danger 时生效——有确认闸的入口
// 显式传入），离开 danger 的恢复腿内聚于同一入口（凡写者同律）；返回随档位
// 实际写入的策略半边（切档回执拼装的数据源）——08 篇 L333 内核入口函数契约）
export type {
  SessionModeBaseline,
  SessionModeChange,
  SessionModePolicyChange,
  SetSessionModeOptions,
  SandboxModeEventData,
} from './session-mode.js';
export { foldSessionSandboxMode, MODE_PAIR_APPROVAL_POLICY, setSessionMode } from './session-mode.js';
// 档位切换面 model 半边（挖掘 52 轮件 B——05 §1.1 session/model 行写入者
// 兑现：append 面 + fold 读面 + collect 全序列读面〔transcript model-change
// 块重建腿数据源〕；单写者律 = 宿主装配独占，host 跨模块消费走本公开面）
export type { ModelChangeEntry, SessionModelEventData } from './session-model.js';
export { collectModelChanges, foldSessionModel, setSessionModel } from './session-model.js';
// 档位切换面审批策略半边（2026-12-05 YOLO 模式对与会话级审批策略规范先行批
// Stage 1——05 §1.1 session/approval-policy 行写入者兑现：append 面 + fold 读面
// 〔全量正扫、末条胜出、坏词 fail-loud〕+ 显式选择读面〔离开 danger 的恢复规则
// 取值位〕；档位族第四员；单写者律 = 宿主装配独占，host / safety 装配位跨模块
// 消费走本公开面）
export type {
  ApprovalPolicySource,
  SessionApprovalPolicyEntry,
  SessionApprovalPolicyEventData,
} from './session-approval-policy.js';
export {
  APPROVAL_POLICY_SOURCES,
  foldSessionApprovalPolicy,
  isApprovalPolicyMode,
  isApprovalPolicySource,
  lastExplicitApprovalPolicy,
  lastSessionApprovalPolicyEntry,
  setSessionApprovalPolicy,
} from './session-approval-policy.js';
// 会话级宿主通知 durable 面（挖掘 53 轮件 C——05 §1.1 session/notice 行
// 兑现：append 面 + collect 全序列读面〔transcript notice 块重建腿数据源
// ——升级提示首例〕；owner=host 单写者律 = tui-entry 装配位通知腿独占，
// 本面纯逻辑归 conversation 事件面族，host 跨模块消费走本公开面）
export type { NoticeEntry, SessionNoticeEventData } from './session-notice.js';
export { appendSessionNotice, collectSessionNotices } from './session-notice.js';
// 分叉血缘呈现单源 helper（07 L283 R187 / 05 L565——fork 时落的血缘 notice + 无名
// fork 缺省题；现行全部 fork 入口〔TUI /fork、/cd fork 路、回看器、CLI sessions fork、
// run --fork、/rewind restore → checkpointFork——六入口〕同接本 helper——落点在消费位
// 非 manager.fork 体内〔05 §5.2 露头契约〕）
export type { ForkLineageMark } from './fork-lineage.js';
export {
  appendForkLineageNotice,
  forkDefaultTitleOf,
  forkLineageShortIdOf,
  forkLineageTextOf,
} from './fork-lineage.js';
// 评审 findings 结构化呈现 durable 面（35 池件 9 残余价值面——05 §1.1
// session/review 行兑现：append 面 + collect 全序列读面〔transcript review
// 块重建腿数据源〕；池定谳机器数据不过 prose 只做结构化契约呈现——调用方
// = 渠道/插件侧多源（写点不接线，本件只落宿主契约与呈现；不做模型
// prompt 约定面——log-only 永不进模型历史））
export type { ReviewEntry, ReviewFindingData, ReviewPriority, SessionReviewEventData } from './session-review.js';
export { appendSessionReview, collectSessionReviews, REVIEW_PRIORITIES } from './session-review.js';
// 审批三件 + open 域装配（11e：fresh 作用域审批 wiring + fs/检索/bash/todo 组装面）
export type { SessionApprovalOptions, SessionApprovalWiring } from './approval-wiring.js';
export { wireSessionApproval } from './approval-wiring.js';
// 审批决策折面（挖掘 31 轮 [1]——07 §4.1 审批决策落史行词条）：决议活体
// 总线词（直播腿数据源）+ durable 折面（投影/回看路数据源）+ 呈现谓词单源
export type { ApprovalSettledNotice, FoldedApprovalDecision } from './approval-wiring.js';
export { APPROVAL_SETTLED_EVENT, foldApprovalDecisions, isUserApprovalDecision } from './approval-wiring.js';
export type { OpenToolsOptions, OpenToolsAssembly } from './open-tools.js';
export { assembleOpenTools } from './open-tools.js';
// ctx.agent 服务面 + 多会话编排（11f：onRunSettled 终态订阅 / SessionManager）
export type { AgentService, RunSettledEvent } from './agent-service.js';
export { AGENT_SERVICE_NAME, notifyRunSettled, provideAgentService } from './agent-service.js';
export type {
  DriverFactory,
  ForkOutcome,
  ForkVetoed,
  ForkedSession,
  OpenedSession,
  SessionBeforeForkInput,
  SessionManagerOptions,
  SessionStartInput,
} from './sessions.js';
export { SESSION_HOOK_NAMES, SessionManager } from './sessions.js';
// 计划准入态（③B 批，03 §10.5 / 04 §9 ⑧ / 05 §1.1/§4/§9：四态 fold、写门评估、文件域存储与启动对账）
export type { PlanModeState, PlanReconcileResult, PlanReviewOutcome, PlanWriteGateOutcome } from './plan-mode.js';
export {
  APPROVED_PLAN_INJECTION_SOURCE,
  ENTER_PLAN_MODE_TOOL_NAME,
  EXIT_PLAN_MODE_TOOL_NAME,
  PLAN_FILE_TOOL_NAME,
  PLAN_INJECTION_EVENT_BUDGET_BYTES,
  PLAN_MODE_STATES,
  PLAN_SNAPSHOT_DEFAULT_MAX_TOKENS,
  PLAN_SNAPSHOT_MAX_BYTES,
  PLAN_SNAPSHOT_MIN_MAX_TOKENS,
  PLAN_SNAPSHOT_WINDOW_RATIO,
  PLAN_WRITE_GATE_REASON,
  appendPlanWarnNotice,
  assertValidPlanSessionId,
  assertValidPlanSha256,
  canonicalPlanPath,
  effectivePlanSnapshotMaxTokens,
  estimatePlanSnapshotTokens,
  estimatePlanTokensFromCounts,
  evaluatePlanWriteGate,
  foldPlanMode,
  hasApprovedPlanInjection,
  isPlanModeState,
  lastFrozenSnapshotAfterSeed,
  lastPlanApprovedAfterSeed,
  lastSeedBoundarySeq,
  planApprovalDedupeKey,
  planBlobPath,
  planBlobsDir,
  planFileExists,
  planSessionDir,
  planTextExceedsEventBudget,
  readPlanBlobBytes,
  readPlanFileBytes,
  reconcilePlanOnOpen,
  removePlanSessionDir,
  safeFoldPlanMode,
  sha256HexOfBytes,
  writePlanBlobImmutable,
  writePlanFileAtomic,
} from './plan-mode.js';
