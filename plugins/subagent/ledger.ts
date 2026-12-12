/**
 * Job 账本折叠与重启恢复对账六分支（04 §10 Job 账本段 / 05 §4 对账入口——①B 批落码）。
 *
 * 职责边界：
 * - 单源折叠 owner 会话日志中的 `job/start` 与 `job/end`（first-wins 取 seq 序首条 end；孤儿 end 忽略并 warn）；
 * - 恢复重放时按 04 §10 六分支对账（仅扫最近一次 `session/end-seed` 之后区间，不误碰 fork/导入父史；
 *   交付证据定向扫 `dedupeKey = subagent-settled:<jobId>` 且不跳过压缩遮蔽区间，防历史已交付任务被重复补投）；
 * - 严格按 kind 分派作用域：`trigger` 不参对账、`subagent` 走 `dedupeKey` 定向扫与通知补投、
 *   `issue` 读 owner 日志的 durable 交付动作账（不发外部网络核验）且分支 ② 为 no-op；
 * - 仅本模块（分支 ④）允许合成写入 `job/end{status:'lost'}`，运行期 settle 路径零写 `lost`。
 */
import type {
  JobEndEventData,
  JobEndStatus,
  JobKind,
  JobStartEventData,
  SessionEvent,
} from '../../src/contracts/index.js';
import {
  JOB_LEDGER_END_EVENT,
  JOB_LEDGER_START_EVENT,
  JOB_SETTLED_DEDUPE_PREFIX,
  jobSettledDedupeKey,
} from '../../src/contracts/index.js';
import { parseSettledNotificationEvidence, rebuildSettledContent } from './notify.js';

/** 折叠后的单条 Job 账本记录 */
export interface FoldedJobLedgerEntry {
  readonly start: JobStartEventData;
  readonly startSeq: number;
  readonly end?: JobEndEventData;
  readonly endSeq?: number;
}

/** 账本折叠结果（含孤儿 end 诊断计数） */
export interface FoldedJobLedger {
  readonly entries: readonly FoldedJobLedgerEntry[];
  readonly orphanEnds: readonly { readonly seq: number; readonly jobId: string }[];
}

/** 恢复对账所需的最小日志写接口（与 SessionLog 结构兼容，单测免真实库直测） */
export interface ReconcileLogFace {
  readonly sessionId: string;
  events(): readonly SessionEvent[];
  append(type: string, data: unknown): SessionEvent;
}

/** 恢复对账输入 */
export interface ReconcileJobLedgerInput {
  /** owner 会话日志活体 */
  readonly ownerLog: ReconcileLogFace;
  /** 进程内注册表现态在飞判定（分支 ⑤：防误杀本进程仍运行中的活 Job） */
  readonly isRunningInMemory: (jobId: string) => boolean;
  /** 只读加载子会话事件流（分支 ② 重建正文 / 分支 ③ 读子会话 turn/end 证据） */
  readonly loadChildEvents?: (childSessionId: string) => readonly SessionEvent[] | undefined;
  /**
   * 补投结算通知回调（分支 ②，仅 kind === 'subagent' 触发）：
   * 组合根桥向 owner 驱动注入 source='subagent-settled' + dedupeKey 消息。
   */
  readonly deliverSettled?: (input: {
    readonly jobId: string;
    readonly dedupeKey: string;
    readonly content: string;
  }) => void | Promise<unknown>;
  /**
   * issue 交付证据面判定覆盖（默认读 owner 日志 durable 交付工具账，不发外部网络核验）。
   */
  readonly hasIssueDeliveryEvidence?: (
    ownerEvents: readonly SessionEvent[],
    start: JobStartEventData,
    startSeq: number,
  ) => boolean;
  /** 时钟（epoch ms——分支 ③/④ 补形 `at` 时刻，缺省 Date.now） */
  readonly now?: () => number;
  /** 告警输出面（缺省 console.warn） */
  readonly warn?: (message: string) => void;
}

/** 单次恢复对账结果统计（供诊断与回归锁断言） */
export interface ReconcileJobLedgerOutcome {
  /** 分支 ①：已有 start + end + 交付证据（幂等零动作） */
  readonly alreadyComplete: readonly string[];
  /** 分支 ②：已有 start + end + 无交付证据，已补投结算通知（仅 subagent） */
  readonly redelivered: readonly string[];
  /** 分支 ③：有 start + 无 end + 有交付证据，已按证据真值补形 job/end */
  readonly repairedEnd: readonly { readonly jobId: string; readonly status: 'completed' | 'killed' | 'failed' }[];
  /** 分支 ④：有 start + 无 end + 无交付证据 + 内存无在飞，已合成 job/end{lost} */
  readonly markedLost: readonly string[];
  /** 分支 ⑤：有 start + 无 end + 内存仍在飞（零动作不误杀） */
  readonly skippedLive: readonly string[];
  /** 分支 ⑥：孤儿 end 无对应 start（忽略并告警） */
  readonly orphanEnds: readonly string[];
}

/** 定位最近一次 fork/导入种子边界（session/end-seed）之后的起始下标 */
function afterLastSeedIndex(events: readonly SessionEvent[]): number {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    if (events[i]!.type === 'session/end-seed') return i + 1;
  }
  return 0;
}

/** 宽容校验 job/start 载荷 */
function parseJobStartData(raw: unknown): JobStartEventData | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const d = raw as Record<string, unknown>;
  if (
    typeof d.jobId !== 'string' ||
    d.jobId === '' ||
    typeof d.kind !== 'string' ||
    d.kind === '' ||
    typeof d.name !== 'string' ||
    typeof d.owner !== 'string' ||
    typeof d.startedAt !== 'number'
  ) {
    return undefined;
  }
  return {
    jobId: d.jobId,
    kind: d.kind as JobKind,
    name: d.name,
    owner: d.owner,
    startedAt: d.startedAt,
  };
}

/** 宽容校验 job/end 载荷 */
function parseJobEndData(raw: unknown): JobEndEventData | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const d = raw as Record<string, unknown>;
  if (
    typeof d.jobId !== 'string' ||
    d.jobId === '' ||
    typeof d.at !== 'number' ||
    (d.status !== 'completed' && d.status !== 'failed' && d.status !== 'killed' && d.status !== 'lost')
  ) {
    return undefined;
  }
  return {
    jobId: d.jobId,
    status: d.status as JobEndStatus,
    at: d.at,
    ...(typeof d.detail === 'string' && d.detail !== '' ? { detail: d.detail } : {}),
    ...(typeof d.retry === 'number' && Number.isInteger(d.retry) && d.retry > 0 ? { retry: d.retry } : {}),
    ...(typeof d.childSessionId === 'string' && d.childSessionId !== '' ? { childSessionId: d.childSessionId } : {}),
  };
}

/**
 * 折叠会话事件流中的 Job 账本（first-wins：同 jobId 取 seq 序首条 job/end；
 * 仅扫描最近一次 session/end-seed 之后区间；孤儿 job/end 忽略并记 warn）。
 */
export function foldJobLedger(events: readonly SessionEvent[], warn?: (message: string) => void): FoldedJobLedger {
  const fromIdx = afterLastSeedIndex(events);
  const byJobId = new Map<
    string,
    { start: JobStartEventData; startSeq: number; end?: JobEndEventData; endSeq?: number }
  >();
  const orphanEnds: Array<{ seq: number; jobId: string }> = [];

  for (let i = fromIdx; i < events.length; i += 1) {
    const ev = events[i]!;
    if (ev.type === JOB_LEDGER_START_EVENT) {
      const start = parseJobStartData(ev.data);
      if (start === undefined) {
        warn?.(`忽略格式异常的 job/start 事件（seq ${ev.seq}）`);
        continue;
      }
      if (!byJobId.has(start.jobId)) {
        byJobId.set(start.jobId, { start, startSeq: ev.seq });
      }
      continue;
    }
    if (ev.type === JOB_LEDGER_END_EVENT) {
      const end = parseJobEndData(ev.data);
      if (end === undefined) {
        warn?.(`忽略格式异常的 job/end 事件（seq ${ev.seq}）`);
        continue;
      }
      const record = byJobId.get(end.jobId);
      if (record === undefined) {
        // 分支 ⑥：孤儿 end 无对应 start——读侧忽略并记 warn，绝不反推 start
        orphanEnds.push({ seq: ev.seq, jobId: end.jobId });
        warn?.(`发现孤儿 job/end（jobId=${end.jobId}，seq=${ev.seq}，无对应 job/start）——已忽略，不伪造起跑记录`);
        continue;
      }
      // 终态 first-wins：按 seq 序取首条 job/end，后续重复 end 静默弃
      if (record.end === undefined) {
        record.end = end;
        record.endSeq = ev.seq;
      }
    }
  }

  return { entries: [...byJobId.values()], orphanEnds };
}

/** 从 user/message 事件 data 中提取纯文本内容 */
function extractUserText(data: unknown): string {
  const content = (data as { content?: unknown } | undefined)?.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter(
      (b): b is { type: 'text'; text: string } =>
        typeof b === 'object' &&
        b !== null &&
        (b as { type?: unknown }).type === 'text' &&
        typeof (b as { text?: unknown }).text === 'string',
    )
    .map((b) => b.text)
    .join('');
}

/** 从子会话事件流提取重建补投正文所需的消息数与末条助手输出文本（与 subagent-factory.ts 同口径） */
function extractChildFacts(events: readonly SessionEvent[]): {
  readonly messageCount: number;
  readonly lastOutput: string;
} {
  let messageCount = 0;
  let lastOutput = '';
  for (const ev of events) {
    if (ev.type === 'user/message' || ev.type === 'assistant/message') messageCount += 1;
    if (ev.type === 'assistant/message') {
      const content = (ev.data as { content?: unknown } | undefined)?.content;
      if (Array.isArray(content)) {
        lastOutput = content
          .filter(
            (b): b is { type: 'text'; text: string } =>
              typeof b === 'object' &&
              b !== null &&
              (b as { type?: unknown }).type === 'text' &&
              typeof (b as { text?: unknown }).text === 'string',
          )
          .map((b) => b.text)
          .join('');
      } else if (typeof content === 'string') {
        lastOutput = content;
      }
    }
  }
  return { messageCount, lastOutput };
}

/**
 * 从会话事件流推导 run 终态真值（04 §10 分支 ③ 证据映射单源）：
 * - 按 seq 严格定序：若末条 `assistant/message` 晚于末条 `turn/end`（末轮猝死未及落 turn/end），
 *   以末条 `assistant/message.stopReason` 为准，绝不被前轮旧 `turn/end{completed}` 遮蔽；
 * - 否则以末条 `turn/end.reason` 映射（completed→completed；aborted/interrupted→killed；其余→failed）；
 * - `errorMessage` 仅取末条 `assistant/message` 自身携带值（遇新 turn/start 或新 assistant/message 立即清零，不跨轮粘滞）。
 */
function inferStatusFromSessionLog(events: readonly SessionEvent[]): {
  readonly status?: 'completed' | 'killed' | 'failed';
  readonly errorMessage?: string;
} {
  let lastTurnEnd: { readonly seq: number; readonly reason: string } | undefined;
  let lastAssistant: { readonly seq: number; readonly stopReason: string; readonly errorMessage?: string } | undefined;

  for (const ev of events) {
    if (ev.type === 'turn/start') {
      // 新 turn 起步不沿用前轮旧助手错误
      if (lastAssistant !== undefined && lastTurnEnd !== undefined && lastTurnEnd.seq >= lastAssistant.seq) {
        lastAssistant = { seq: lastAssistant.seq, stopReason: lastAssistant.stopReason };
      }
      continue;
    }
    if (ev.type === 'turn/end') {
      const reason = (ev.data as { reason?: unknown } | undefined)?.reason;
      if (typeof reason === 'string') lastTurnEnd = { seq: ev.seq, reason };
    } else if (ev.type === 'assistant/message') {
      const data = ev.data as { stopReason?: unknown; errorMessage?: unknown } | undefined;
      if (typeof data?.stopReason === 'string') {
        const errMsg =
          typeof data.errorMessage === 'string' && data.errorMessage !== '' ? data.errorMessage : undefined;
        lastAssistant = {
          seq: ev.seq,
          stopReason: data.stopReason,
          ...(errMsg !== undefined ? { errorMessage: errMsg } : {}),
        };
      }
    }
  }

  let status: 'completed' | 'killed' | 'failed' | undefined;
  if (lastAssistant !== undefined && (lastTurnEnd === undefined || lastAssistant.seq > lastTurnEnd.seq)) {
    if (lastAssistant.stopReason === 'stop') status = 'completed';
    else if (lastAssistant.stopReason === 'aborted') status = 'killed';
    else status = 'failed';
  } else if (lastTurnEnd !== undefined) {
    if (lastTurnEnd.reason === 'completed') status = 'completed';
    else if (lastTurnEnd.reason === 'aborted' || lastTurnEnd.reason === 'interrupted') status = 'killed';
    else status = 'failed';
  }

  const errorMessage =
    lastAssistant !== undefined && lastAssistant.errorMessage !== undefined ? lastAssistant.errorMessage : undefined;

  return {
    ...(status !== undefined ? { status } : {}),
    ...(errorMessage !== undefined ? { errorMessage } : {}),
  };
}

/**
 * 默认 issue 交付证据判定（03 §10.7 durable 交付动作账，不发起任何外部网络核验）：
 * core:issue 交付由编排层经危险闸与回执落账，模型工具仅含 issue_get 与 issue_escalate（请求人审，非交付完成）。
 * 无外部注入 `hasIssueDeliveryEvidence` 时，仅认 owner 日志中 startSeq 之后存在的显式交付回执
 * （如 `session/notice` 交付记录或 `gate/decision` 外部交付放行决策），不凭空虚构工具名、不把
 * `issue_escalate` 误判为交付完成；无交付证据诚实返回 false 交分支 ④ 判 lost。
 */
function defaultHasIssueDeliveryEvidence(
  ownerEvents: readonly SessionEvent[],
  _start: JobStartEventData,
  startSeq: number,
): boolean {
  for (const ev of ownerEvents) {
    if (ev.seq <= startSeq) continue;
    if (ev.type === 'session/notice') {
      const data = ev.data as { kind?: unknown; text?: unknown; message?: unknown } | undefined;
      const text = typeof data?.text === 'string' ? data.text : typeof data?.message === 'string' ? data.message : '';
      if (data?.kind === 'issue-delivered' || text.includes('issue 交付完成')) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 定向扫描 owner 日志中所有携带 `subagent-settled:` 前缀 dedupeKey 的 `user/message` 事件。
 * 注意：不跳过 compaction 遮蔽区间——已压缩的历史结算通知仍是成立的交付证据，绝不因压缩而重复补投；
 * 仅扫描最近一次 `session/end-seed` 之后区间，不混入 fork/导入父史。
 */
function indexSettledMessagesByDedupeKey(events: readonly SessionEvent[]): Map<string, SessionEvent> {
  const fromIdx = afterLastSeedIndex(events);
  const byKey = new Map<string, SessionEvent>();
  for (let i = fromIdx; i < events.length; i += 1) {
    const ev = events[i]!;
    if (ev.type !== 'user/message') continue;
    const key = (ev.data as { dedupeKey?: unknown } | undefined)?.dedupeKey;
    if (typeof key === 'string' && key.startsWith(JOB_SETTLED_DEDUPE_PREFIX) && !byKey.has(key)) {
      byKey.set(key, ev);
    }
  }
  return byKey;
}

/**
 * 执行 owner 会话恢复重放时的 Job 账本六分支对账（04 §10 / 05 §4）。
 */
export function reconcileJobLedger(input: ReconcileJobLedgerInput): ReconcileJobLedgerOutcome {
  const now = input.now ?? Date.now;
  const warn = input.warn ?? ((message: string) => console.warn(message));
  const ownerEvents = input.ownerLog.events();
  const folded = foldJobLedger(ownerEvents, warn);
  const settledByKey = indexSettledMessagesByDedupeKey(ownerEvents);
  const hasIssueDelivery = input.hasIssueDeliveryEvidence ?? defaultHasIssueDeliveryEvidence;

  const alreadyComplete: string[] = [];
  const redelivered: string[] = [];
  const repairedEnd: Array<{ jobId: string; status: 'completed' | 'killed' | 'failed' }> = [];
  const markedLost: string[] = [];
  const skippedLive: string[] = [];

  for (const record of folded.entries) {
    const { start, startSeq, end } = record;
    // kind === 'trigger' 无账本载体、不在对账面
    if (start.kind === 'trigger') continue;

    const dedupeKey = jobSettledDedupeKey(start.jobId);
    const settledMsg = start.kind === 'subagent' ? settledByKey.get(dedupeKey) : undefined;
    const delivered =
      start.kind === 'subagent'
        ? settledMsg !== undefined
        : start.kind === 'issue'
          ? hasIssueDelivery(ownerEvents, start, startSeq)
          : false;

    if (end !== undefined) {
      if (delivered) {
        // 分支 ①：start + end + 交付证据 → 零动作（幂等）
        alreadyComplete.push(start.jobId);
        continue;
      }
      // 分支 ②：start + end + 无交付证据
      if (start.kind !== 'subagent') {
        // issue 无结算通知可补 → no-op
        alreadyComplete.push(start.jobId);
        continue;
      }
      // 仅对运行期正常三态（及非 lost 终态；lost 本身不补发 lost 通知）补投结算通知
      if (end.status === 'lost') {
        alreadyComplete.push(start.jobId);
        continue;
      }
      // 写前二次定向扫确认仍无同键消息（防同轮并发或重入）
      const latestSettled = indexSettledMessagesByDedupeKey(input.ownerLog.events()).get(dedupeKey);
      let childMessageCount: number | undefined;
      let childOutput: string | undefined;
      if (end.childSessionId !== undefined && input.loadChildEvents !== undefined) {
        try {
          const childEvents = input.loadChildEvents(end.childSessionId);
          if (childEvents !== undefined) {
            const facts = extractChildFacts(childEvents);
            childMessageCount = facts.messageCount;
            childOutput = facts.lastOutput;
          }
        } catch (err) {
          warn(
            `恢复补投读取子会话 ${end.childSessionId} 失败（降级省略指针与输出预览）：${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
      const content = rebuildSettledContent({
        jobName: start.name,
        status: end.status,
        ...(end.detail !== undefined ? { detail: end.detail } : {}),
        ...(end.childSessionId !== undefined ? { childSessionId: end.childSessionId } : {}),
        ...(childMessageCount !== undefined ? { childMessageCount } : {}),
        ...(childOutput !== undefined ? { childOutput } : {}),
      });
      if (latestSettled !== undefined) {
        const existingContent = extractUserText(latestSettled.data);
        if (existingContent !== content) {
          warn(`[SDK_MESSAGE_CONFLICT] 恢复补投检测到同键异内容（dedupeKey=${dedupeKey}）——拒写不覆盖既存消息`);
        }
        alreadyComplete.push(start.jobId);
        continue;
      }
      if (input.deliverSettled !== undefined) {
        try {
          void Promise.resolve(input.deliverSettled({ jobId: start.jobId, dedupeKey, content })).catch(
            (err: unknown) => {
              warn(
                `恢复补投结算通知异步失败（jobId=${start.jobId}）：${err instanceof Error ? err.message : String(err)}`,
              );
            },
          );
          redelivered.push(start.jobId);
        } catch (err) {
          warn(`恢复补投结算通知同步失败（jobId=${start.jobId}）：${err instanceof Error ? err.message : String(err)}`);
        }
      }
      continue;
    }

    // ── start 存在而 end 缺席 ──
    if (delivered) {
      // 分支 ③：start + 无 end + 交付证据 → 按 kind 分派证据链补形 job/end（不改交付、不再补投）
      let status: 'completed' | 'killed' | 'failed' | undefined;
      let detail: string | undefined;
      let childSessionId: string | undefined;

      if (start.kind === 'subagent' && settledMsg !== undefined) {
        const parsedNotice = parseSettledNotificationEvidence(extractUserText(settledMsg.data));
        childSessionId = parsedNotice.childSessionId;
        let logStatus: 'completed' | 'killed' | 'failed' | undefined;
        let logErrorMessage: string | undefined;
        if (childSessionId !== undefined && input.loadChildEvents !== undefined) {
          try {
            const childEvents = input.loadChildEvents(childSessionId);
            if (childEvents !== undefined) {
              const inferred = inferStatusFromSessionLog(childEvents);
              logStatus = inferred.status;
              logErrorMessage = inferred.errorMessage;
            }
          } catch (err) {
            warn(
              `分支 ③ 读取子会话 ${childSessionId} 失败（回退通知结局词）：${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }
        if (logStatus !== undefined && parsedNotice.status !== undefined && logStatus !== parsedNotice.status) {
          // 两源冲突仲裁：以通知结局词为准（run 级归因）并记 warn
          warn(
            `Job ${start.jobId} 恢复补形证据冲突（子会话日志=${logStatus} vs 通知结局词=${parsedNotice.status}）——以通知结局词为准`,
          );
          status = parsedNotice.status;
        } else {
          status = logStatus ?? parsedNotice.status;
        }
        if (status !== 'completed') {
          detail = logErrorMessage ?? parsedNotice.diagnostic;
        }
      } else if (start.kind === 'issue') {
        const inferred = inferStatusFromSessionLog(ownerEvents.filter((ev) => ev.seq > startSeq));
        status = inferred.status;
        if (status !== 'completed') detail = inferred.errorMessage;
      }

      if (status === undefined) {
        // 两者皆不可得才降级 completed 并显式记 warn（不反猜 failed/killed）
        warn(`Job ${start.jobId} 恢复补形（分支 ③）无法从证据推导终态——按约定降级补形 completed`);
        status = 'completed';
      }

      const endData: JobEndEventData = {
        jobId: start.jobId,
        status,
        at: now(),
        ...(status !== 'completed' && detail !== undefined && detail !== '' ? { detail } : {}),
        ...(childSessionId !== undefined ? { childSessionId } : {}),
      };
      input.ownerLog.append(JOB_LEDGER_END_EVENT, endData);
      repairedEnd.push({ jobId: start.jobId, status });
      continue;
    }

    // 分支 ⑤：start + 无 end + 内存注册表仍在飞 → 零动作（不误杀活 Job）
    if (input.isRunningInMemory(start.jobId)) {
      skippedLive.push(start.jobId);
      continue;
    }

    // 分支 ④：start + 无 end + 无交付证据 + 内存无在飞 → 合成 job/end{status: 'lost'}（lost 唯一产生路径）
    const lostData: JobEndEventData = {
      jobId: start.jobId,
      status: 'lost',
      at: now(),
    };
    input.ownerLog.append(JOB_LEDGER_END_EVENT, lostData);
    markedLost.push(start.jobId);
  }

  return {
    alreadyComplete,
    redelivered,
    repairedEnd,
    markedLost,
    skippedLive,
    orphanEnds: folded.orphanEnds.map((item) => item.jobId),
  };
}
