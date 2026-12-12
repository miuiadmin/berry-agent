/**
 * 结算通知文案构建与恢复证据解析（04 §10 两种收场 / ①B Job 账本——纯函数单源）。
 *
 * background 子代理终态时向父会话注入一条 UserMessage
 * （source='subagent-settled'，首投与恢复补投恒携同键 dedupeKey = subagent-settled:<jobId>）——
 * 父 run 运行中走 steer、空闲走 followUp 起跑、停摆走 inject 落账。
 * 本模块同时承载首投文案构建、恢复补投重建（分支 ②）与通知证据解析（分支 ③），三处格式同源。
 */
import type { JobEndStatus, SubagentResult } from '../../src/contracts/index.js';

/** 通知内输出预览上限（人读通知不刷屏——全文在子会话日志可回看） */
export const OUTPUT_PREVIEW_MAX = 512;

/** 输出预览截断（保头——通知是索引非全文载体） */
function preview(text: string): string {
  if (text.length <= OUTPUT_PREVIEW_MAX) return text;
  return `${text.slice(0, OUTPUT_PREVIEW_MAX)}…（已截断——全文见子会话日志）`;
}

/** 终态人读词（stopReason → 通知文案行） */
function stopWord(stopReason: SubagentResult['stopReason']): string {
  if (stopReason === 'stop') return '已完成';
  if (stopReason === 'aborted') return '已中止';
  return '失败';
}

/** Job 账本终态 → 通知文案终态词（与 stopWord 同源同词） */
function stopWordOfJobStatus(status: JobEndStatus): string {
  if (status === 'completed') return '已完成';
  if (status === 'killed') return '已中止';
  return '失败';
}

/**
 * 结算通知的子会话指针行（RP3——收果拉取面轻量案：通知携指针非全文）。
 * 取数自宿主机器账（in-process 工厂铸造位 structured）——第三方 provider
 * 自有形无此字段则指针行诚实缺席（防御 guard：只认 in-process v1 形的
 * string childSessionId + number messageCount，缺任一即视无指针）。
 */
function childSessionPointerLine(result: SubagentResult): string | undefined {
  const account = result.structured;
  if (account === null || typeof account !== 'object') return undefined;
  const { childSessionId, messageCount } = account as { childSessionId?: unknown; messageCount?: unknown };
  if (typeof childSessionId !== 'string' || childSessionId === '') return undefined;
  if (typeof messageCount !== 'number' || !Number.isInteger(messageCount) || messageCount < 0) {
    return undefined;
  }
  return `子会话 ${childSessionId}（${messageCount} 条消息）`;
}

/**
 * 结算通知 content（subagent-settled 首投注入体的唯一文案真源）。
 */
export function subagentSettledContent(input: { jobName: string; result: SubagentResult }): string {
  const { jobName, result } = input;
  const lines = [`子代理「${jobName}」${stopWord(result.stopReason)}。`];
  const pointer = childSessionPointerLine(result);
  if (pointer !== undefined) lines.push(pointer);
  if (result.output !== '') lines.push(`输出：${preview(result.output)}`);
  // 降级上报如实呈现（禁伪装——上报表是知情面三律之一）
  if (result.diagnostic !== undefined && result.diagnostic !== '') {
    lines.push(`诊断：${result.diagnostic}`);
  }
  return lines.join('\n');
}

/**
 * 恢复补投结算通知正文重建（04 §10 Job 账本对账分支 ②）：
 * 从 durable 事实重建 best-effort 近似正文——
 * - childSessionId 缺席时指针行诚实缺席、严禁虚造；
 * - completed 终态不附诊断行；
 * - 输出预览复用 OUTPUT_PREVIEW_MAX（512）保头截断。
 */
export function rebuildSettledContent(input: {
  readonly jobName: string;
  readonly status: JobEndStatus;
  readonly detail?: string;
  readonly childSessionId?: string;
  readonly childMessageCount?: number;
  readonly childOutput?: string;
}): string {
  const lines = [`子代理「${input.jobName}」${stopWordOfJobStatus(input.status)}。`];
  if (
    input.childSessionId !== undefined &&
    input.childSessionId !== '' &&
    input.childMessageCount !== undefined &&
    Number.isInteger(input.childMessageCount) &&
    input.childMessageCount >= 0
  ) {
    lines.push(`子会话 ${input.childSessionId}（${input.childMessageCount} 条消息）`);
  }
  if (input.childOutput !== undefined && input.childOutput !== '') {
    lines.push(`输出：${preview(input.childOutput)}`);
  }
  // completed 不置 detail（冷读轮三约定），非 completed 且 detail 在场时如实附诊断行
  if (input.status !== 'completed' && input.detail !== undefined && input.detail !== '') {
    lines.push(`诊断：${input.detail}`);
  }
  return lines.join('\n');
}

/** 结算通知文本反解析结果（04 §10 分支 ③ 证据抽取单源） */
export interface ParsedSettledNotification {
  /** 从首行抽取的运行期终态词（已完成→completed / 已中止→killed / 失败→failed） */
  readonly status?: 'completed' | 'killed' | 'failed';
  /** 从子会话指针行抽取的子会话标识 */
  readonly childSessionId?: string;
  /** 从诊断行抽取的诊断文本 */
  readonly diagnostic?: string;
}

const HEAD_STATUS_RE = /^子代理「.+」(已完成|已中止|失败)。$/;
const CHILD_POINTER_RE = /^子会话 (\S+)（\d+ 条消息）$/;
const DIAGNOSTIC_LINE_RE = /^诊断：(.+)$/;

/**
 * 从已落账的 `subagent-settled` 通知文本中解析结局词、子会话指针与诊断行，
 * 与 `subagentSettledContent` / `rebuildSettledContent` 保持严格格式互逆。
 *
 * 安全边界（防不受信任模型多行 output 注入伪造 childSessionId 或 diagnostic）：
 * - 结局词仅取第 0 行固定模板；
 * - 子会话指针仅认紧随首行的第 1 行（必位于 `输出：` 行之前）；
 * - 一旦遇到 `输出：` 段落即停止扫描（其后均为模型不可信文本，严禁从中抽取指针或诊断；
 *   含 `输出：` 的分支 ③ 优先取子会话日志 `assistant/message.errorMessage`）；
 * - 无 `输出：` 段落且非 completed 时，宿主追加的 `诊断：` 紧接首行/指针行，支持多行直到文末。
 */
export function parseSettledNotificationEvidence(content: string): ParsedSettledNotification {
  const lines = content.split(/\r?\n/);
  let status: 'completed' | 'killed' | 'failed' | undefined;
  let childSessionId: string | undefined;
  let diagnostic: string | undefined;

  const first = lines[0]?.trim() ?? '';
  const headMatch = HEAD_STATUS_RE.exec(first);
  if (headMatch !== null) {
    const word = headMatch[1]!;
    status = word === '已完成' ? 'completed' : word === '已中止' ? 'killed' : 'failed';
  }

  let cursor = 1;
  // 指针行只能位于 lines[1]（紧随首行、先于任何 `输出：` 或 `诊断：` 行）
  if (cursor < lines.length) {
    const ptrMatch = CHILD_POINTER_RE.exec(lines[cursor]!.trim());
    if (ptrMatch !== null) {
      childSessionId = ptrMatch[1]!;
      cursor += 1;
    }
  }

  // 若紧接着出现 `输出：` 段落，后续全为不受信任模型输出，立即停止扫描防注入；
  // 否则仅当非 completed 且紧接行为 `诊断：` 时提取完整（可多行）诊断文本
  if (cursor < lines.length) {
    const nextLine = lines[cursor]!;
    if (!nextLine.startsWith('输出：') && status !== 'completed') {
      const diagMatch = DIAGNOSTIC_LINE_RE.exec(nextLine);
      if (diagMatch !== null) {
        const tailLines = [diagMatch[1]!, ...lines.slice(cursor + 1)];
        const joined = tailLines.join('\n').trim();
        if (joined !== '') diagnostic = joined;
      }
    }
  }

  return {
    ...(status !== undefined ? { status } : {}),
    ...(childSessionId !== undefined ? { childSessionId } : {}),
    ...(diagnostic !== undefined && diagnostic !== '' ? { diagnostic } : {}),
  };
}
