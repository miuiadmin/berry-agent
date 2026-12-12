/**
 * host/plan-tools —— 计划准入态宿主直构三件工具与批准问卷编排（③B 批，03 §10.5 ③B 批注④⑤⑥）。
 *
 * 三件宿主直构件（owner='core:host'，不进插件注册面、不占插件席，审批面三档均不适用）：
 *  - `EnterPlanMode`：元工具、`effect:'read'`；模型自进门 = `hasQuestionsBackend() && entryMode === 'agent'`
 *    （门先于幂等判；v1 生效值仅认 manual / off，模型自进恒拒入——fail-closed 拒入而非拒出）；
 *  - `plan_file`：计划专用工具、`effect:'write'`、`workspaceMutation:false`；仅接受 `action: 'read' | 'write'`
 *    与 `content?`，绝不接受路径参数（只认 canonical path）；写门按工具 id 白名单豁免且不入审批队列；
 *    `Pending` 首次写入迁 `Active`，`ExitPending` 与 `PLAN_FILE_MISSING` 故障态拒写；
 *  - `ExitPlanMode`：元工具、`effect:'read'`；前置 `hasQuestionsBackend()`；冻结原样字节为内容寻址 blob，
 *    校验快照帽 `min(planSnapshotMaxTokens, floor(0.20 × effectiveWindow))`、512 KiB 防病态硬上限与
 *    05 §1.2 单事件 60 KiB JSON 转义体积预算（任一超帽拒 `PLAN_SNAPSHOT_TOO_LARGE` 不截断）；发起
 *    Approve / Keep planning 问卷并内存绑定 `(snapshotSha256, frozenSeq)`（零线面修改），带独立长交互超时
 *    与联动 AbortController（不留僵尸问卷）；批准时过溢出护栏（在飞工具批期延后至 tool/result 闭合边界
 *    执行压缩与重播种，守住 tool_use→tool_result 紧邻律与总拍等价）后按事务序落账并经驱动三通道投递实现轮。
 */
import { Type } from 'typebox';
import type { AgentToolResult, ToolDefinition, UiQuestion, UiQuestionsResult } from '../contracts/index.js';
import { BaseError } from '../contracts/index.js';
import {
  ENTER_PLAN_MODE_TOOL_NAME,
  EXIT_PLAN_MODE_TOOL_NAME,
  PLAN_FILE_TOOL_NAME,
  PLAN_INJECTION_EVENT_BUDGET_BYTES,
  PLAN_SNAPSHOT_DEFAULT_MAX_TOKENS,
  PLAN_SNAPSHOT_MAX_BYTES,
  appendPlanWarnNotice,
  canonicalPlanPath,
  effectivePlanSnapshotMaxTokens,
  estimatePlanSnapshotTokens,
  estimatePlanTokensFromCounts,
  foldPlanMode,
  lastFrozenSnapshotAfterSeed,
  lastSeedBoundarySeq,
  planApprovalDedupeKey,
  planFileExists,
  planTextExceedsEventBudget,
  readPlanBlobBytes,
  readPlanFileBytes,
  reconcilePlanOnOpen,
  writePlanBlobImmutable,
  writePlanFileAtomic,
  type PlanModeState,
  type PlanReconcileResult,
  type PlanReviewOutcome,
} from '../conversation/index.js';
import { escapedBytes, type SessionLog } from '../session/index.js';

/** 计划批准问卷题干标识（纯宿主内部键，不扩展 UiQuestion 线协议） */
const PLAN_REVIEW_QUESTION_ID = 'plan_review';

/** `ExitPlanMode` 批准问卷交互超时上限（10 分钟，与 request_user_input 同阶，防管道默认 60 秒误杀） */
export const PLAN_REVIEW_TIMEOUT_MS = 600_000;

/** 计划控制器装配依赖 */
export interface PlanControllerDeps {
  /** 宿主数据目录根（canonical 计划文件与 plan-blobs 根） */
  readonly dataDir: string;
  /** 生效入口策略（v1 生产由 settings-store 读侧归为 'manual' | 'off'；'agent' 仅作扩展/单测注入位） */
  readonly getEntryMode: () => 'manual' | 'off' | 'agent';
  /** 快照 token 上限声明（缺省 12_000、下限 2_000） */
  readonly getSnapshotMaxTokens?: () => number;
  /** 在线交互问答后端存在性探针（03 §10.5 ④：EnterPlanMode / ExitPlanMode 前置门控） */
  readonly hasQuestionsBackend: () => boolean;
  /** 发起多问题交互问卷（复用既有 channels.questions 面，线面零改动） */
  readonly askQuestions: (
    sessionId: string,
    questions: readonly UiQuestion[],
    opts?: { readonly signal?: AbortSignal },
  ) => Promise<UiQuestionsResult>;
  /** 生效上下文窗口读面（快照帽 20%W 与注入前溢出护栏共调） */
  readonly contextWindowOf: (log: SessionLog) => number;
  /** 注入前溢出护栏压缩入口（估算超窗时先走既有溢出压缩路径） */
  readonly compactForOverflow: (log: SessionLog) => Promise<'compacted' | 'nothing' | 'failed'>;
  /**
   * 实现轮注入投递入口（③B 批注⑥——批准后的 `user/message` 注入实现轮）：宿主装配位接
   * `ConversationDriver.deliverApprovedPlan`（三通道：在飞 run 期 steer 入列随工具批后的 turn 顶注、
   * 停摆期 inject 直落 durable、空闲期 followUp 作为种子起跑实现轮）——**必须经驱动投递**：
   * 直写 `SessionLog` 会旁路驱动 timeline 活数组（下一请求 `assertTimelineReconstructable`
   * 对拍红崩溃）并把 user/message 插进未闭合的 tool/call→tool/result 配对中间。
   * 返回 `true` = 投递受理；`false` = 驱动不可用（留待重启对账补投）。
   */
  readonly deliverApprovedPlan: (
    log: SessionLog,
    message: { readonly content: string; readonly dedupeKey: string },
  ) => boolean;
  /** 查询该会话当前是否有在飞驱动 run（在飞期溢出压缩须延后至 tool/result 闭合边界，守落账静默期律） */
  readonly isDriverRunning?: (log: SessionLog) => boolean;
  /** 在当前 turn 工具批闭合后（`prepareNextTurn`）安排收口任务；返回 `false` = 无活体驱动 */
  readonly scheduleAfterToolBatch?: (
    log: SessionLog,
    task: () => Promise<boolean | void> | boolean | void,
    onDiscard?: (reason: 'aborted' | 'failed') => void,
  ) => boolean;
  /** 压缩/对账直写日志后同步驱动内存 timeline 活数组并置位 `rebuildPending` */
  readonly syncTimeline?: (log: SessionLog) => void;
  /** 批准问卷交互超时毫秒覆盖（缺省 PLAN_REVIEW_TIMEOUT_MS = 600_000，测试可传短值） */
  readonly reviewTimeoutMs?: number;
  /** 持久化落盘屏障（批准事务序尾部刷盘） */
  readonly flush: () => Promise<void>;
  /** 诊断告警面 */
  readonly warn?: (message: string) => void;
}

/** 批准执行结果 */
export interface PlanApprovalResult {
  readonly ok: boolean;
  readonly outcome: PlanReviewOutcome | 'rejected';
  readonly message: string;
}

/** 计划准入态控制器（宿主装配根单实例） */
export interface PlanController {
  /** 宿主数据目录根（供 `/plan status` 等命令派生 canonical path） */
  readonly dataDir: string;
  /** 当前生效入口策略（供 `/plan` 命令门控消费） */
  entryMode(): 'manual' | 'off' | 'agent';
  /** 为指定会话构造宿主直构三件计划工具（owner='core:host'） */
  toolsForSession(log: SessionLog): readonly ToolDefinition[];
  /** 重启/重开会话时执行计划对账与启动收敛；若需重放批准问卷且后端在场则在后台重放 */
  reconcileSession(log: SessionLog): PlanReconcileResult;
  /** 显式重放 ExitPending 会话的批准问卷（测试或后端上线/拒批后重开入口） */
  replayExitPendingReview(log: SessionLog, signal?: AbortSignal): Promise<PlanApprovalResult | null>;
  /** 撤销指定会话在途批准问卷并清理去重账（供 `/plan off` 与会话关闭收口调用） */
  cancelInFlightReview(sessionId: string): void;
  /** 指定会话当前是否有未决批准问卷 */
  hasInFlightReview(sessionId: string): boolean;
}

/** 单条在途审阅绑定记录（按 `(sha256, frozenSeq)` 严格标定轮身份，防跨轮复用与同内容死锁） */
interface InFlightReview {
  readonly sha256: string;
  readonly frozenSeq: number;
  readonly controller: AbortController;
}

/** 文本工具回执速记 */
function textResult(text: string, isError = false): AgentToolResult {
  return { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) };
}

/** 问卷回复映射（03 §10.5 ③B 批注⑥：Approve→approve、Keep planning→keep、其余→unknown fail-closed） */
export function parsePlanReviewOutcome(result: UiQuestionsResult | undefined): PlanReviewOutcome {
  const answer = result?.[PLAN_REVIEW_QUESTION_ID]?.answer?.trim();
  if (answer === 'Approve') return 'approve';
  if (answer === 'Keep planning') return 'keep';
  return 'unknown';
}

/** 构造批准问卷单题（零线面扩字段） */
function buildPlanReviewQuestions(planPath: string, bytes: number, tokens: number): readonly UiQuestion[] {
  return [
    {
      id: PLAN_REVIEW_QUESTION_ID,
      header: '批准计划',
      question: `计划快照已冻结（${planPath}，约 ${tokens} tokens / ${bytes} 字节）。是否批准该计划并开放写入与执行权限？`,
      options: [
        { label: 'Approve', description: '批准已冻结的计划快照、注入实现上下文并开放写门' },
        { label: 'Keep planning', description: '保持只读限制，返回 Active 继续修改计划' },
      ],
      isOther: false,
    },
  ];
}

/** 当前投影估算 token（与 compaction/plan-mode 单源同尺） */
function projectedTokensOf(log: SessionLog): number {
  return estimatePlanTokensFromCounts(log.projectedCharCounts());
}

/** 解析生效交互超时上限（正有限整数，否则回落 PLAN_REVIEW_TIMEOUT_MS） */
function resolveReviewTimeoutMs(raw: number | undefined): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0
    ? Math.max(1, Math.floor(raw))
    : PLAN_REVIEW_TIMEOUT_MS;
}

/**
 * 核验本轮审阅身份是否仍有效：当前态仍为 `exit-pending`，且种子边界之后末条
 * `plan/frozen-snapshot` 的 `(sha256, seq)` 与问卷实例绑定值严格一致。
 * 防旧问卷在 `/plan off` 退出、重新进入或快照换代（含同文本重进同 sha 但不同 seq）后跨轮篡改。
 */
function isCurrentReviewRound(log: SessionLog, expectedSha256: string, expectedFrozenSeq: number): boolean {
  const events = log.events();
  let curState: PlanModeState;
  try {
    curState = foldPlanMode(events);
  } catch {
    return false;
  }
  if (curState !== 'exit-pending') return false;
  const seedBoundary = lastSeedBoundarySeq(events, log.lineage?.seedLength);
  const currentFrozen = lastFrozenSnapshotAfterSeed(events, seedBoundary);
  return (
    currentFrozen !== undefined && currentFrozen.sha256 === expectedSha256 && currentFrozen.seq === expectedFrozenSeq
  );
}

/**
 * 创建计划准入态控制器（宿主装配根单真身）。
 */
export function createPlanController(deps: PlanControllerDeps): PlanController {
  const getSnapshotMaxTokens = deps.getSnapshotMaxTokens ?? (() => PLAN_SNAPSHOT_DEFAULT_MAX_TOKENS);
  const effectiveReviewTimeoutMs = resolveReviewTimeoutMs(deps.reviewTimeoutMs);
  /** 同会话在途审阅台账（sessionId → 绑定的 sha256 / frozenSeq / 撤销控制器） */
  const inFlightReviews = new Map<string, InFlightReview>();

  function cancelInFlightReview(sessionId: string): void {
    const active = inFlightReviews.get(sessionId);
    if (active === undefined) return;
    inFlightReviews.delete(sessionId);
    active.controller.abort();
  }

  /** 提交批准事务核心三事件并经驱动三通道投递实现轮注入消息 */
  async function commitApprovedTransaction(
    log: SessionLog,
    expectedSha256: string,
    planText: string,
    byteLength: number,
  ): Promise<PlanApprovalResult> {
    // 事务序：reviewed(approve) → approved(sha256) → mode(inactive) 连续 append；
    // 注入消息经驱动三通道投递（dedupeKey='plan-approved:<批准seq>'——05 §3.5 幂等）
    log.append('plan/reviewed', { outcome: 'approve' });
    const approvedEvent = log.append('plan/approved', { sha256: expectedSha256 });
    log.append('plan/mode', { state: 'inactive' });
    deps.deliverApprovedPlan(log, { content: planText, dedupeKey: planApprovalDedupeKey(approvedEvent.seq) });
    await deps.flush();
    return {
      ok: true,
      outcome: 'approve',
      message: `计划已批准并注入实现上下文（sha256=${expectedSha256.slice(0, 12)}，${byteLength} 字节），写入与执行权限已恢复。`,
    };
  }

  /**
   * 批准事务执行体（03 §10.5 ③B 批注⑥）：
   *  1. 校验当前态仍为 `exit-pending` 且当前冻结快照 `(sha256, seq)` 与问卷绑定严格一致；
   *  2. 从不可变 blob 读出原始字节（绝不读活 `plan.md`——保证批准字节 === 注入字节）；
   *  3. 纵深复核单事件 JSON 转义体积未超 60 KiB 预算刀（绝不静默截断）；
   *  4. 注入前过 05 §2.1 溢出护栏：
   *     - 空闲期直接调 `compactForOverflow` + `syncTimeline`，压完仍超则拒批留 ExitPending；
   *     - 在飞工具批期（`ExitPlanMode` 执行体内）把压缩与落账延后至 `tool/result` 闭合后的
   *       `prepareNextTurn` 边界，杜绝 `writeCompaction` 把摘要 `user/message` 插进未闭合
   *       `tool/call→tool/result` 配对中间导致协议与总拍崩溃；
   *  5. 按事务序连续 append 并经驱动三通道投递实现轮，尾调 `flush` 屏障。
   */
  async function completeApproval(
    log: SessionLog,
    expectedSha256: string,
    expectedFrozenSeq: number,
    opts?: { readonly allowDeferOverflow?: boolean },
  ): Promise<PlanApprovalResult> {
    const sid = log.sessionId;
    const events = log.events();
    const curState = foldPlanMode(events);
    if (curState !== 'exit-pending') {
      const msg = `计划审阅已失效：当前会话已处于 ${curState} 状态，未执行批准。`;
      appendPlanWarnNotice(log, msg);
      return { ok: false, outcome: 'rejected', message: msg };
    }
    const seedBoundary = lastSeedBoundarySeq(events, log.lineage?.seedLength);
    const currentFrozen = lastFrozenSnapshotAfterSeed(events, seedBoundary);
    if (
      currentFrozen === undefined ||
      currentFrozen.sha256 !== expectedSha256 ||
      currentFrozen.seq !== expectedFrozenSeq
    ) {
      // 快照已换代／不匹配：拒绝旧问卷批准新快照，不落 plan/reviewed、不改态
      const msg =
        '计划批准被拒绝：当前冻结快照与审阅问卷绑定的快照不匹配（快照已换代或会话已重进），会话保持 ExitPending。';
      appendPlanWarnNotice(log, msg);
      return { ok: false, outcome: 'rejected', message: msg };
    }
    // 严格从不可变 blob 读字节（绝不读活 plan.md——后续对 plan.md 的改写不得影响批准注入内容）
    const blobBytes = readPlanBlobBytes(deps.dataDir, sid, expectedSha256, deps.warn);
    if (blobBytes === null) {
      const msg = `[PLAN_SNAPSHOT_MISSING] 冻结快照 blob 缺失或损坏（sha256=${expectedSha256}），拒绝批准并保持 ExitPending；请执行 /plan off 退出。`;
      appendPlanWarnNotice(log, msg);
      return { ok: false, outcome: 'rejected', message: msg };
    }
    const planText = blobBytes.toString('utf8');
    if (planTextExceedsEventBudget(planText)) {
      const msg =
        `[PLAN_SNAPSHOT_TOO_LARGE] 冻结快照 JSON 序列化体积（${escapedBytes(planText)} 字节）超过单事件预算上限` +
        `（${PLAN_INJECTION_EVENT_BUDGET_BYTES} 字节），拒绝截断注入并保持 ExitPending；` +
        '可输入 /plan 重新打开审阅问卷选择 Keep planning 精简计划，或执行 /plan off 退出。';
      appendPlanWarnNotice(log, msg);
      return { ok: false, outcome: 'rejected', message: msg };
    }
    const planTokens = estimatePlanSnapshotTokens(planText);
    const effectiveWindow = deps.contextWindowOf(log);
    const needsOverflowCompact = effectiveWindow > 0 && projectedTokensOf(log) + planTokens >= effectiveWindow;

    // 注入前溢出护栏（05 §2.1 ③B 批注）：
    // 若当前在飞工具批内，压缩须推迟到 tool/result 落账闭合边界（prepareNextTurn）执行，
    // 确保 writeCompaction 与批准注入绝不撕裂 tool_use→tool_result 配对且 timeline 总拍恒绿
    if (
      needsOverflowCompact &&
      opts?.allowDeferOverflow === true &&
      deps.isDriverRunning?.(log) === true &&
      deps.scheduleAfterToolBatch !== undefined
    ) {
      const scheduled = deps.scheduleAfterToolBatch(
        log,
        async () => {
          if (!isCurrentReviewRound(log, expectedSha256, expectedFrozenSeq)) return false;
          await deps.compactForOverflow(log);
          deps.syncTimeline?.(log);
          // 异步压缩期间会话可能已被 /plan off 退出或换代——二次核验后再决定是否落批准
          if (!isCurrentReviewRound(log, expectedSha256, expectedFrozenSeq)) return false;
          const freshWindow = deps.contextWindowOf(log);
          if (freshWindow > 0 && projectedTokensOf(log) + planTokens >= freshWindow) {
            const msg =
              `计划批准被拒绝：注入已批准计划（约 ${planTokens} tokens）在尝试压缩后仍会超出当前上下文窗口（${freshWindow} tokens），` +
              '会话保持 ExitPending；可输入 /plan 重新打开审阅问卷选择 Keep planning 精简计划，或执行 /plan off 退出。';
            appendPlanWarnNotice(log, msg);
            await deps.flush();
            return true; // 优雅刹停本轮，避免空发必然超窗的下一模型请求
          }
          await commitApprovedTransaction(log, expectedSha256, planText, blobBytes.byteLength);
          return false;
        },
        (reason) => {
          // 关联在飞任务若在闭合前以 aborted/failed 收场，显式落告警并保持 ExitPending，绝不静默蒸发批准
          if (!isCurrentReviewRound(log, expectedSha256, expectedFrozenSeq)) return;
          const msg =
            `计划批准未完成：关联任务以 ${reason} 结束，延后的溢出护栏批准未落账，会话保持 ExitPending；` +
            '可输入 /plan 重新打开审阅问卷或执行 /plan off 退出。';
          appendPlanWarnNotice(log, msg);
          void deps.flush().catch((err: unknown) => {
            deps.warn?.(
              `计划批准中止告警刷盘失败（session=${log.sessionId}）：${err instanceof Error ? err.message : String(err)}`,
            );
          });
        },
      );
      if (scheduled) {
        return {
          ok: true,
          outcome: 'approve',
          message:
            '用户已批准计划，当前上下文接近窗口上限，将在本轮工具收口后执行溢出护栏压缩；若压缩后仍超窗则批准将被拒绝并维持 ExitPending（请以随后是否收到计划注入消息为准，勿假定写门已开放）。',
        };
      }
    }

    if (needsOverflowCompact) {
      await deps.compactForOverflow(log);
      deps.syncTimeline?.(log);
      if (!isCurrentReviewRound(log, expectedSha256, expectedFrozenSeq)) {
        const msg = '计划审阅已失效：溢出压缩期间会话状态已变更，未执行批准。';
        appendPlanWarnNotice(log, msg);
        return { ok: false, outcome: 'rejected', message: msg };
      }
      const freshWindow = deps.contextWindowOf(log);
      if (freshWindow > 0 && projectedTokensOf(log) + planTokens >= freshWindow) {
        const msg =
          `计划批准被拒绝：注入已批准计划（约 ${planTokens} tokens）在尝试压缩后仍会超出当前上下文窗口（${freshWindow} tokens），` +
          '会话保持 ExitPending；可输入 /plan 重新打开审阅问卷选择 Keep planning 精简计划，或执行 /plan off 退出。';
        appendPlanWarnNotice(log, msg);
        await deps.flush();
        return { ok: false, outcome: 'rejected', message: msg };
      }
    }
    return commitApprovedTransaction(log, expectedSha256, planText, blobBytes.byteLength);
  }

  /**
   * 发起并消费批准问卷（绑定冻结快照 `(expectedSha256, expectedFrozenSeq)`，供 ExitPlanMode 与重启重放共用）。
   * 返回 `null` = 问卷已失效（会话已不在 ExitPending、快照已换代或被 `/plan off` 撤销）——不改态。
   */
  async function runApprovalReview(
    log: SessionLog,
    expectedSha256: string,
    expectedFrozenSeq: number,
    bytes: number,
    tokens: number,
    opts?: { readonly signal?: AbortSignal; readonly applyTimeout?: boolean; readonly allowDeferOverflow?: boolean },
  ): Promise<PlanApprovalResult | null> {
    const sid = log.sessionId;
    const existing = inFlightReviews.get(sid);
    if (existing !== undefined) {
      if (existing.sha256 === expectedSha256 && existing.frozenSeq === expectedFrozenSeq) {
        return { ok: false, outcome: 'rejected', message: '该冻结快照的批准问卷已在等待用户回复。' };
      }
      // 存在旧轮残留问卷：主动撤销旧问卷再开启新轮
      inFlightReviews.delete(sid);
      existing.controller.abort();
    }

    const linkedController = new AbortController();
    const entry: InFlightReview = {
      sha256: expectedSha256,
      frozenSeq: expectedFrozenSeq,
      controller: linkedController,
    };
    inFlightReviews.set(sid, entry);

    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const outerSignal = opts?.signal;
    const onOuterAbort = (): void => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      linkedController.abort();
    };
    if (outerSignal?.aborted) {
      linkedController.abort();
    } else {
      outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
    }

    let outcome: PlanReviewOutcome = 'unknown';
    let onLinkedAbort: (() => void) | undefined;
    try {
      const planPath = canonicalPlanPath(deps.dataDir, sid);
      const questions = buildPlanReviewQuestions(planPath, bytes, tokens);
      const questionsPromise = deps.askQuestions(sid, questions, { signal: linkedController.signal });
      // 防止超时或主动撤销抢先收口后底层挂起 promise 迟到拒出引发 unhandledRejection
      questionsPromise.catch(() => {});

      const racers: Array<Promise<UiQuestionsResult | undefined>> = [questionsPromise];
      // 内部联动撤销竞速：`/plan off` 或外层 abort 立即释放等待，不依赖底层 UI 后端同步 reject
      racers.push(
        new Promise<undefined>((resolve) => {
          if (linkedController.signal.aborted) {
            resolve(undefined);
            return;
          }
          onLinkedAbort = () => resolve(undefined);
          linkedController.signal.addEventListener('abort', onLinkedAbort, { once: true });
        }),
      );
      if (opts?.applyTimeout === true) {
        // 自有交互超时略早于管道硬超时，确保超时前必先主动 abort 撤销面板、释放 AskQueue 不留僵尸浮层
        const graceMs = Math.min(1_000, Math.floor(effectiveReviewTimeoutMs / 2));
        const interactiveTimeoutMs = Math.max(1, effectiveReviewTimeoutMs - graceMs);
        racers.push(
          new Promise<undefined>((resolve) => {
            if (linkedController.signal.aborted) return;
            timer = setTimeout(() => {
              timedOut = true;
              linkedController.abort();
              resolve(undefined);
            }, interactiveTimeoutMs);
          }),
        );
      }
      const result = await Promise.race(racers);
      outcome = parsePlanReviewOutcome(result);
    } catch {
      // 问卷发出后后端消失或异常：fail-closed 按 unknown 处理（迁回 Active）
      outcome = 'unknown';
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      outerSignal?.removeEventListener('abort', onOuterAbort);
      if (onLinkedAbort !== undefined) {
        linkedController.signal.removeEventListener('abort', onLinkedAbort);
      }
      if (inFlightReviews.get(sid) === entry) inFlightReviews.delete(sid);
    }

    // 轮身份核验（防旧问卷跨轮生效）：
    //  - 收到 Approve 时若已换代/不在 ExitPending → 进 completeApproval 记 warn 并拒批（不落 reviewed、不改态）；
    //  - 收到 keep / unknown（含被 /plan off 主动撤销）时若已不在本轮 → 直接静默失效返回 null，不污染新轮状态。
    if (outcome === 'approve') {
      return completeApproval(log, expectedSha256, expectedFrozenSeq, {
        ...(opts?.allowDeferOverflow !== undefined ? { allowDeferOverflow: opts.allowDeferOverflow } : {}),
      });
    }
    if (!isCurrentReviewRound(log, expectedSha256, expectedFrozenSeq)) {
      return null;
    }

    log.append('plan/reviewed', { outcome });
    log.append('plan/mode', { state: 'active' });
    await deps.flush();
    return {
      ok: false,
      outcome,
      message: timedOut
        ? '计划审阅等待超时（unknown）：已撤销问卷并返回 Active 状态，写门维持锁定；可重新调用 ExitPlanMode 发起审阅或由用户执行 /plan off。'
        : outcome === 'keep'
          ? '用户选择 Keep planning：已返回 Active 状态，请继续使用 plan_file 完善计划后再次调用 ExitPlanMode。'
          : '计划审阅已取消或未获明确回复（unknown）：已返回 Active 状态，写门维持锁定；可继续完善计划或由用户执行 /plan off。',
    };
  }

  function toolsForSession(log: SessionLog): readonly ToolDefinition[] {
    const enterPlanModeTool: ToolDefinition = {
      name: ENTER_PLAN_MODE_TOOL_NAME,
      description:
        '进入计划准入态（Inactive → Pending）。仅在宿主开启 agent 自进策略且存在交互式问答后端时可用；默认仅支持用户显式输入 /plan 进入。',
      parameters: Type.Object({}, { additionalProperties: false }),
      effect: 'read',
      repeatable: false,
      workspaceMutation: false,
      owner: 'core:host',
      execute: async (): Promise<AgentToolResult> => {
        // 门先于幂等判（03 §10.5 ③B 批注④）：自进门 = hasQuestionsBackend() && entryMode === 'agent'
        const entryMode = deps.getEntryMode();
        const hasBackend = deps.hasQuestionsBackend();
        if (!(hasBackend && entryMode === 'agent')) {
          const why =
            entryMode === 'off'
              ? '当前配置已关闭计划准入态（planModeEntry="off"）。'
              : entryMode !== 'agent'
                ? `当前配置（planModeEntry="${entryMode}"）仅允许用户显式执行 /plan 进入，不支持模型自进。`
                : '当前无可用的交互式问答后端（headless / 无界面模式），禁止进入计划模式以免锁死写门。';
          return textResult(`无法进入计划准入态：${why}会话保持当前状态与可写能力。`, true);
        }
        const curState: PlanModeState = foldPlanMode(log.events());
        const planPath = canonicalPlanPath(deps.dataDir, log.sessionId);
        if (curState !== 'inactive') {
          // 幂等：非 Inactive 态回执当前态、不落事件
          return textResult(`会话已处于计划准入态（${curState}），计划文件路径：${planPath}。`);
        }
        log.append('plan/mode', { state: 'pending' });
        return textResult(
          `已进入计划准入态（pending）：通用写入与执行工具已锁定。请使用 ${PLAN_FILE_TOOL_NAME} 编写计划文件（${planPath}），完成后调用 ${EXIT_PLAN_MODE_TOOL_NAME} 请求批准。`,
        );
      },
    };

    const planFileTool: ToolDefinition = {
      name: PLAN_FILE_TOOL_NAME,
      description:
        '读写当前会话的 canonical 计划文件（无需也不能指定路径）。action="read" 读取现行计划；action="write" 在 Pending / Active 态写入或修订计划（Pending 首次写入自动迁入 Active）。',
      parameters: Type.Object(
        {
          action: Type.Union([Type.Literal('read'), Type.Literal('write')], {
            description: '操作类型：read 读取计划文件，write 写入计划文件',
          }),
          content: Type.Optional(
            Type.String({ description: '仅 action="write" 时必填：计划正文（UTF-8 文本，非空且不超过 512 KiB）' }),
          ),
        },
        { additionalProperties: false },
      ),
      effect: 'write',
      repeatable: false,
      workspaceMutation: false,
      owner: 'core:host',
      execute: async (args): Promise<AgentToolResult> => {
        const action = args['action'];
        const sid = log.sessionId;
        const planPath = canonicalPlanPath(deps.dataDir, sid);
        const curState = foldPlanMode(log.events());

        if (action === 'read') {
          const raw = readPlanFileBytes(deps.dataDir, sid);
          if (raw === null) {
            if (curState === 'active') {
              return textResult(
                `[PLAN_FILE_MISSING] 当前会话处于 Active 计划态但计划文件缺失（${planPath}），唯一出口为人工执行 /plan off。`,
                true,
              );
            }
            return textResult(`计划文件尚未创建（当前态：${curState}，路径：${planPath}）。`);
          }
          return textResult(raw.toString('utf8'));
        }

        // action === 'write'
        if (curState === 'inactive') {
          const msg = `非法计划写入请求（当前态：inactive）：请先由用户执行 /plan 进入计划准入态后再使用 ${PLAN_FILE_TOOL_NAME} 写入。`;
          appendPlanWarnNotice(log, msg);
          return textResult(msg, true);
        }
        if (curState === 'exit-pending') {
          const msg = `非法计划写入请求（当前态：exit-pending）：计划快照已冻结等待批准，ExitPending 期间计划文件只读。`;
          appendPlanWarnNotice(log, msg);
          return textResult(msg, true);
        }
        if (curState === 'active' && !planFileExists(deps.dataDir, sid)) {
          return textResult(
            `[PLAN_FILE_MISSING] 当前会话处于 Active 故障态（计划文件 ${planPath} 缺失），禁止覆写恢复；请人工执行 /plan off 退出计划模式。`,
            true,
          );
        }
        const content = args['content'];
        if (typeof content !== 'string' || content.trim().length === 0) {
          return textResult('写入失败：action="write" 须提供非空的 content 字符串。', true);
        }
        try {
          const written = writePlanFileAtomic(deps.dataDir, sid, content);
          if (curState === 'pending') {
            // Pending → Active（含崩溃窗已有旧文件重写照迁）
            log.append('plan/mode', { state: 'active' });
          }
          const tokens = estimatePlanSnapshotTokens(content);
          return textResult(
            `已写入计划文件 ${written.path}（${written.bytes} 字节，约 ${tokens} tokens，当前态：active）。完成后请调用 ${EXIT_PLAN_MODE_TOOL_NAME} 冻结快照并请求用户批准。`,
          );
        } catch (err) {
          if (err instanceof BaseError && err.code === 'PLAN_SNAPSHOT_TOO_LARGE') {
            return textResult(`[PLAN_SNAPSHOT_TOO_LARGE] ${err.message}`, true);
          }
          return textResult(`计划文件写入失败：${err instanceof Error ? err.message : String(err)}`, true);
        }
      },
    };

    const exitPlanModeTool: ToolDefinition = {
      name: EXIT_PLAN_MODE_TOOL_NAME,
      description:
        '结束计划编写（Active → ExitPending）：冻结 canonical 计划文件为不可变快照并发起用户批准问卷；获批后注入实现上下文并开放写入权限。',
      parameters: Type.Object({}, { additionalProperties: false }),
      effect: 'read',
      repeatable: false,
      workspaceMutation: false,
      timeoutMs: effectiveReviewTimeoutMs,
      owner: 'core:host',
      execute: async (_args, toolCtx): Promise<AgentToolResult> => {
        const sid = log.sessionId;
        const planPath = canonicalPlanPath(deps.dataDir, sid);
        const curState = foldPlanMode(log.events());

        if (curState === 'inactive') {
          // 空操作：回执当前态、不落事件
          return textResult('当前未处于计划准入态（inactive），无需退出。');
        }
        if (curState === 'pending') {
          const msg = `非法迁移请求（当前态：pending，请求动作：ExitPlanMode）：尚未写入计划文件，请先使用 ${PLAN_FILE_TOOL_NAME} 写出计划或由用户执行 /plan off 取消。`;
          appendPlanWarnNotice(log, msg);
          return textResult(msg, true);
        }
        if (curState === 'exit-pending') {
          // 迁移表第 9 行（03 §10.5 ②④）：ExitPending 下再次调用 ExitPlanMode 属非法迁移，
          // 必须拒绝、维持状态并落 warn 级 session/notice
          const msg =
            '非法迁移请求（当前态：exit-pending，请求动作：ExitPlanMode）：当前会话已在等待批准已冻结的计划快照，不可重复冻结；可等待用户回复、提示用户输入 /plan 重开审阅问卷或执行 /plan off 退出。';
          appendPlanWarnNotice(log, msg);
          return textResult(msg, true);
        }
        // curState === 'active'
        // 前置 hasQuestionsBackend()（03 §10.5 ④）：无后端拒出留 Active、不冻结不落事件
        if (!deps.hasQuestionsBackend()) {
          return textResult(
            '无法退出计划模式（ExitPlanMode）：当前无可用的交互式问答后端，无法发起批准问卷（会话维持 Active，不冻结快照；可由用户执行 /plan off 退出）。',
            true,
          );
        }
        const rawBytes = readPlanFileBytes(deps.dataDir, sid);
        if (rawBytes === null) {
          return textResult(
            `[PLAN_FILE_MISSING] 无法退出计划模式：计划文件缺失（${planPath}），写门维持锁定；唯一出口为人工执行 /plan off。`,
            true,
          );
        }
        const text = rawBytes.toString('utf8');
        const effectiveWindow = deps.contextWindowOf(log);
        const tokenCap = effectivePlanSnapshotMaxTokens(effectiveWindow, getSnapshotMaxTokens());
        const estTokens = estimatePlanSnapshotTokens(text);
        if (rawBytes.byteLength > PLAN_SNAPSHOT_MAX_BYTES || estTokens > tokenCap) {
          return textResult(
            `[PLAN_SNAPSHOT_TOO_LARGE] 计划快照超限（约 ${estTokens} tokens / ${rawBytes.byteLength} 字节，当前上限 ${tokenCap} tokens / ${PLAN_SNAPSHOT_MAX_BYTES} 字节）——请把计划精简到 ${tokenCap} token 内后重新调用 ${EXIT_PLAN_MODE_TOOL_NAME}（绝不自动截断）。`,
            true,
          );
        }
        if (planTextExceedsEventBudget(text)) {
          const escBytes = escapedBytes(text);
          return textResult(
            `[PLAN_SNAPSHOT_TOO_LARGE] 计划快照 JSON 序列化体积（${escBytes} 字节）超过单事件 60 KiB 预算上限（${PLAN_INJECTION_EVENT_BUDGET_BYTES} 字节），继续注入将被截断破坏批准完整性——请把计划精简到单事件预算与 ${tokenCap} token 内后重新调用 ${EXIT_PLAN_MODE_TOOL_NAME}（绝不自动截断）。`,
            true,
          );
        }
        // 冻结内容寻址不可变 blob + 落 frozen-snapshot + 迁 ExitPending
        const frozen = writePlanBlobImmutable(deps.dataDir, sid, rawBytes);
        const frozenEvent = log.append('plan/frozen-snapshot', { sha256: frozen.sha256, bytes: frozen.bytes });
        log.append('plan/mode', { state: 'exit-pending' });
        await deps.flush();

        // 发起绑定 (snapshotSha256, frozenSeq) 的审阅问卷并按结果收口
        const reviewed = await runApprovalReview(log, frozen.sha256, frozenEvent.seq, frozen.bytes, estTokens, {
          ...(toolCtx.signal !== undefined ? { signal: toolCtx.signal } : {}),
          applyTimeout: true,
          allowDeferOverflow: true,
        });
        if (reviewed === null) {
          return textResult('计划审阅已失效（会话已退出计划模式或快照已换代），未更改当前状态。');
        }
        return textResult(reviewed.message, !reviewed.ok && reviewed.outcome === 'rejected');
      },
    };

    return [enterPlanModeTool, planFileTool, exitPlanModeTool];
  }

  function reconcileSession(log: SessionLog): PlanReconcileResult {
    const res = reconcilePlanOnOpen({
      log,
      dataDir: deps.dataDir,
      seedLength: log.lineage?.seedLength,
      warn: deps.warn,
    });
    if (res.reconciled || res.wroteNotice) {
      void deps.flush().catch((err) => {
        deps.warn?.(
          `计划对账补写刷盘失败（session=${log.sessionId}）：${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }
    // ExitPending 重启后：重放批准问卷（仅当问答后端在场；无后端时静默维持 ExitPending 待后端在场或 /plan off）
    if (res.needsReviewReplay && res.snapshotSha256 !== undefined && deps.hasQuestionsBackend()) {
      void replayExitPendingReview(log).catch((err) => {
        deps.warn?.(
          `重启重放计划批准问卷失败（session=${log.sessionId}）：${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }
    return res;
  }

  async function replayExitPendingReview(log: SessionLog, signal?: AbortSignal): Promise<PlanApprovalResult | null> {
    if (!deps.hasQuestionsBackend()) return null;
    const events = log.events();
    let curState: PlanModeState;
    try {
      curState = foldPlanMode(events);
    } catch (err) {
      deps.warn?.(
        `重放计划批准问卷中止（日志状态折叠异常，session=${log.sessionId}）：${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
    if (curState !== 'exit-pending') return null;
    const seedBoundary = lastSeedBoundarySeq(events, log.lineage?.seedLength);
    const frozen = lastFrozenSnapshotAfterSeed(events, seedBoundary);
    if (frozen === undefined) return null;
    const blobBytes = readPlanBlobBytes(deps.dataDir, log.sessionId, frozen.sha256, deps.warn);
    if (blobBytes === null) return null;
    const tokens = estimatePlanSnapshotTokens(blobBytes.toString('utf8'));
    return runApprovalReview(log, frozen.sha256, frozen.seq, frozen.bytes, tokens, {
      ...(signal !== undefined ? { signal } : {}),
      applyTimeout: false,
      allowDeferOverflow: true,
    });
  }

  return {
    dataDir: deps.dataDir,
    entryMode: () => deps.getEntryMode(),
    toolsForSession,
    reconcileSession,
    replayExitPendingReview,
    cancelInFlightReview,
    hasInFlightReview: (sessionId: string) => inFlightReviews.has(sessionId),
  };
}
