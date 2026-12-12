/**
 * finish gate 报告与核对词汇契约（完成判定后的只读机器核对产物）。
 *
 * 本模块只定义纯数据结构、闭集常量与零依赖摘要格式化函数，供驱动层、
 * 宿主装配层、终端界面与外部协议客户端同源消费，不引入模块间新边。
 */

/**
 * finish gate 五项核对名称闭集。
 * 仅收录当前具备真实生产者的核对项，不做预留空位。
 */
export const FINISH_CHECK_NAMES = [
  'inflight-jobs',
  'undelivered-settled',
  'claims-observation',
  'closure-words',
  'goal-open',
] as const;

/** finish gate 核对项名称联合 */
export type FinishCheckName = (typeof FINISH_CHECK_NAMES)[number];

/**
 * 收口词行三态闭集：
 * - confirmed：有证据核实；
 * - ruled_out：有证据排除；
 * - open_proof_gap：明示证据缺口。
 */
export const CLOSURE_WORD_STATUSES = ['confirmed', 'ruled_out', 'open_proof_gap'] as const;

/** 收口词三态联合 */
export type ClosureWordStatus = (typeof CLOSURE_WORD_STATUSES)[number];

/**
 * 收口证据锚四型闭集：
 * - tool：tool:<toolCallId>；
 * - file：file:<path>；
 * - cmd：cmd:<command>#exit0；
 * - job：job:<name>。
 */
export const FINISH_EVIDENCE_KINDS = ['tool', 'file', 'cmd', 'job'] as const;

/** 收口证据锚类型联合 */
export type FinishEvidenceKind = (typeof FINISH_EVIDENCE_KINDS)[number];

/** 单项核对结果状态 */
export type FinishCheckOutcome = 'pass' | 'warn' | 'info' | 'skipped';

/** 单项核对结果条目 */
export interface FinishCheckResult {
  /** 核对项名称 */
  readonly name: FinishCheckName;
  /** 核对结论（绝不改变 run 终态） */
  readonly status: FinishCheckOutcome;
  /** 可选人读说明 */
  readonly detail?: string;
}

/** 收口时仍在运行的后台任务摘要 */
export interface FinishGateInFlightJob {
  /** 任务唯一标识 */
  readonly id: string;
  /** 任务种类 */
  readonly kind: string;
  /** 任务名称 */
  readonly name: string;
  /** 当前状态 */
  readonly status: string;
}

/** 已结算但尚未交付父模型的子代理结果摘要 */
export interface FinishGateUndeliveredJob {
  /** 任务唯一标识 */
  readonly id: string;
  /** 任务名称 */
  readonly name: string;
  /** 终态状态 */
  readonly status: string;
}

/** 从收口词行解析出的证据锚及其机器核验结果 */
export interface FinishGateEvidenceAnchor {
  /** 四型锚之一 */
  readonly kind: FinishEvidenceKind;
  /** 原始锚文本（不含外层括号） */
  readonly raw: string;
  /** 去掉前缀与后缀后的目标标识 */
  readonly target: string;
  /** 机器核验是否通过 */
  readonly verified: boolean;
  /** 核验补充说明 */
  readonly detail?: string;
}

/** 从末条回复解析出的一条收口词记录 */
export interface FinishGateClosureEntry {
  /** 归并后的收口状态（非法词、非独立行或坏锚一律归入 open_proof_gap） */
  readonly status: ClosureWordStatus;
  /** 原始书写词（仅与归并状态不同时保留，便于排查） */
  readonly rawStatus?: string;
  /** 收口主张文本 */
  readonly claim: string;
  /** 解析出的证据锚（缺锚或类型不合时缺席） */
  readonly evidence?: FinishGateEvidenceAnchor;
  /** 该行文法与证据锚是否完全合规 */
  readonly valid: boolean;
  /** 不合规时的原因说明 */
  readonly reason?: string;
}

/** 缺口与提示条目 */
export interface FinishGateGap {
  /** 来源核对项 */
  readonly check: FinishCheckName;
  /** 严重度：warn 为需关注缺口，info 为无噪声提示 */
  readonly severity: 'warn' | 'info';
  /** 缺口摘要说明 */
  readonly message: string;
}

/**
 * finish gate 报告（随 completed 终态 agent_end 可选带出）。
 * 报告严格只读、不落持久日志、不改判 run 终态；禁用态下仍带骨架报告且 checks 为空数组。
 */
export interface FinishGateReport {
  /** 会话启用位；false 表示已禁用，保留空检查骨架报告 */
  readonly enabled: boolean;
  /** 本轮是否实际向模型注入了收口指令 */
  readonly instructionInjected: boolean;
  /** 五项核对结果数组（禁用态为空数组） */
  readonly checks: readonly FinishCheckResult[];
  /** 收口时仍在运行的后台任务摘要 */
  readonly inFlightJobs: readonly FinishGateInFlightJob[];
  /** 已结算但尚未交付的子代理结果摘要 */
  readonly undelivered: readonly FinishGateUndeliveredJob[];
  /** 解析出的收口词行清单 */
  readonly closure: readonly FinishGateClosureEntry[];
  /** 缺口与提示汇总 */
  readonly gaps: readonly FinishGateGap[];
  /** 核对器自身异常时的诊断说明（未异常时不出现） */
  readonly error?: string;
}

/** 将文本中的换行符折叠为空格并去除首尾空白，保证单行呈现契约 */
function collapseSingleLine(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').trim();
}

/**
 * 将 finish gate 报告中的异常或 warn 级缺口格式化为单行摘要供界面展示。
 * 无异常且无 warn 级缺口（含禁用骨架报告及仅 info 提示）时返回 null，避免无谓噪声。
 */
export function formatFinishGateGapSummary(report: FinishGateReport | undefined): string | null {
  if (report === undefined) return null;
  if (report.error !== undefined && collapseSingleLine(report.error) !== '') {
    return `⚠ 收口核对执行异常（已保留完成状态）：${collapseSingleLine(report.error)}`;
  }
  if (!report.enabled) return null;
  const warnings = report.gaps.filter((gap) => gap.severity === 'warn');
  if (warnings.length === 0) return null;
  const maxShown = 2;
  const head = warnings
    .slice(0, maxShown)
    .map((gap) => collapseSingleLine(gap.message))
    .join('；');
  const tail = warnings.length > maxShown ? `（另有 ${warnings.length - maxShown} 项）` : '';
  return `⚠ 收口核对发现 ${warnings.length} 项缺口：${head}${tail}`;
}
