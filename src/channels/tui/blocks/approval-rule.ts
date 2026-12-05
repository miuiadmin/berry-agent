/**
 * 审批面板呈现载荷与规则人类可读单源（Wave 3b——07 §4.3 L415 / L417 R41 / R145 / R148(a)）。
 *
 * 职责四块：
 * 1. `renderRuleHint(tool, pattern)`——规则人类可读单源（07 L417 R145 ④）：覆盖 berry 两种模式
 *    （「文件 `/abs/path`」与「以 `npm` 开头的命令」），「总是批准」选项 hint 与规则行共用；
 * 2. `formatEscalationRule(fromMode, toMode)` / `parseEscalationSummary(summary)`——升权 ask
 *    第一版整档词形「沙箱 {A} → {B}（整档）」单源（逐规则网络/路径维度随 R144 后置，本批不开分支）；
 * 3. `classifyApprovalRequest(request, opts?)`——将通道契约 `ApprovalAskRequest` 归一为审批面板
 *    四族（exec / apply-patch / escalation / mcp-elicitation，加 generic 兜底）结构化呈现载荷，
 *    源头全文不截（exec 取 `toolCall.arguments.command` 全文）。族判序 = **升权族判先**
 *    （2026-12-05 YOLO 线 Stage 2b-①——07 §4.1 L417 本日批注 ③：摘要含「沙箱升权」即归升权族、
 *    不受 `arguments.command` 在场影响——升权单问后升权 ask 携 toolCall，命令块随之呈现）；
 * 4. `buildApprovalOptions(request, alwaysHint?, opts?)`——按请求族构建选项与单键直选子集
 *    （y / n / a / p / d 按族取子集；无草案不呈现 always 项，守 64 轮件 F 律）。危险命令识别
 *    命中（`dangerousCommand` 结构位在场）不出「总是批准」与「本会话不再询问此命令」
 *    （04 §9 L344 本日主控裁定注 ②——面板只剩 批准 / 拒绝并告知 / 取消；执法在机制层，
 *    面板是其呈现结果）；exec 族增「本会话不再询问此命令」（键 a——04 §9 L344 主控裁定注 ①
 *    两形都出），选项值取会话级传输 token，**仅在呈现层声明能回传会话级答案时产出**
 *    （`opts.sessionScopeAnswer`——编排层把 token 映射为结构形答案 `{ answer: 'always',
 *    decision: { scope: 'session' } }` 之前不得出该项：未映射的 token 不是合法应答闭集值）。
 */
import type { ApprovalAskRequest, DangerousCommandMember } from '../../../contracts/index.js';
import { toolFaceZh } from '../../../contracts/index.js';
import { parsePatchSections } from './word-diff.js';

/** 审批面板请求族枚举（四族 + 通用工具兜底；network 族无生产者不虚设） */
export type ApprovalPanelKind = 'exec' | 'apply-patch' | 'escalation' | 'mcp-elicitation' | 'generic';

/** 参数明细独立暗色副行（R41 ④：「显示名: 值」，最多 3 行） */
export interface ApprovalParamRow {
  readonly label: string;
  readonly value: string;
}

/** 审批来源线程元数据（R148(a)——04 §10 L396 对端） */
export interface ApprovalOriginRef {
  readonly jobName?: string;
  readonly sessionId: string;
}

/** 审批面板结构化呈现载荷（`ApprovalPanel` 与 `ApprovalFullscreenViewer` 共用单源） */
export interface ApprovalPanelRequest {
  readonly kind: ApprovalPanelKind;
  /** 粗体问句行（缺席按 kind 自动派生标准问句） */
  readonly question?: string;
  /** 来源会话标签（R148(a)——仅异会话或子代理请求在场） */
  readonly sourceLabel?: string;
  /** 来源线程（R148(a)——在场时呈「线程：<名>」bold + 空行与 `o` 键跳转） */
  readonly origin?: ApprovalOriginRef;
  /** 请求理由（在场时「理由：」+ 斜体；apply-patch 作为「描述：」行，缺席显「应用提议的文件修改」） */
  readonly reason?: string;
  /** 附加权限规则文案（escalation 族——「权限规则：」accent 行与全屏 cyan 行共用） */
  readonly permissionRule?: string;
  /** 环境标识（可选——Permissions 全屏在场时呈 Environment 行） */
  readonly environment?: string;
  /** 命令全文（exec 族——源头全文不截；命令块 `$ ` 起头 + 多行语法高亮，全屏无 `$ ` 前缀） */
  readonly command?: string;
  /** 文件修改逐文件目标路径（apply-patch 族——「目标：」bold 行） */
  readonly destinations?: readonly string[];
  /** 文件修改补丁 / diff 文本（apply-patch 全屏 `P A T C H` 消费） */
  readonly diffText?: string;
  /** MCP 服务名（mcp-elicitation 族预留夹具位） */
  readonly serverName?: string;
  /** MCP 请求消息正文（mcp-elicitation 族预留夹具位） */
  readonly message?: string;
  /** 参数明细副行（「显示名: 值」，最多 3 行） */
  readonly params?: readonly ApprovalParamRow[];
  /**
   * 危险命令识别命中位（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L344 本日主控补充注 ②：面板知
   * 「命中」的结构载体，自 ask 载荷原样透传；面板不复判）：在场 → 不出「总是批准」与「本会话
   * 不再询问此命令」；理由行由 `reason` 位（人面句）承载。
   */
  readonly dangerousCommand?: { readonly member: DangerousCommandMember };
}

/** 审批选项条目（与 `SelectOption` 结构兼容，避免 blocks → overlay 反向依赖） */
export interface ApprovalChoiceOption {
  readonly value: string;
  readonly label: string;
  readonly hint?: string;
  readonly displayShortcut?: string;
}

/** 文件写类工具名闭集（归属 apply-patch 请求族与规则「文件」模式） */
const FILE_CHANGE_TOOLS: ReadonlySet<string> = new Set([
  'write',
  'edit',
  'apply_patch',
  'delete',
  'file_write',
  'file_edit',
  'file_delete',
]);

/** 参数明细暗色副行上限（R41 ④：≤ 3 行） */
const MAX_PARAM_ROWS = 3;

/** 参数明细单值截断字符上限（避免巨长非命令字段撑爆副行；源头 command / patch 走专位不经此截） */
const MAX_PARAM_VALUE_CHARS = 120;

/** 升权摘要匹配式（锚定起止，精准对齐 `src/safety/sandbox.ts` `requestEscalation` 产出「沙箱升权 A → B」，防命令注入误匹配） */
const ESCALATION_SUMMARY_RE = /^沙箱升权\s+([a-z]+(?:-[a-z]+)*)\s*→\s*([a-z]+(?:-[a-z]+)*)$/u;

/** 参数键中文显示名表（未在表内的键保持原名） */
const PARAM_LABELS_ZH: Readonly<Record<string, string>> = Object.freeze({
  path: '路径',
  file_path: '路径',
  filePath: '路径',
  cwd: '目录',
  timeout: '超时',
  timeoutMs: '超时',
  sandbox_permissions: '沙箱权限',
  justification: '理由',
  content: '内容',
  key: '键',
  scope: '范围',
});

/**
 * 规则人类可读单源（07 篇 L417 R145 ④）：只覆盖 berry 两种模式——
 * - bash 命令前缀：`以 \`<pattern>\` 开头的命令`
 * - 文件路径：`文件 \`<pattern>\``
 * 其余未知工具兜底 `${tool} ${pattern}`。
 */
export function renderRuleHint(tool: string, pattern: string): string {
  const trimmedTool = tool.trim();
  const trimmedPattern = pattern.trim();
  if (trimmedTool === 'bash') {
    return `以 \`${trimmedPattern}\` 开头的命令`;
  }
  if (FILE_CHANGE_TOOLS.has(trimmedTool) || trimmedPattern.startsWith('/')) {
    return `文件 \`${trimmedPattern}\``;
  }
  return trimmedTool === '' ? trimmedPattern : `${trimmedTool} ${trimmedPattern}`;
}

/**
 * 将 `suggestedEntry` / `suggestions[0]`（空格形 `${tool} ${pattern}` 或裸路径）转为人类可读 hint。
 * 无法识别 tool/pattern 分段时按绝对路径判文件，其余原样保底不丢信息。
 */
export function renderSuggestedEntryHint(entry: string, fallbackTool?: string): string {
  const trimmed = entry.trim();
  if (trimmed === '') return '';
  const spaceAt = trimmed.indexOf(' ');
  if (spaceAt > 0) {
    const tool = trimmed.slice(0, spaceAt);
    const pattern = trimmed.slice(spaceAt + 1).trim();
    if (pattern !== '' && (tool === 'bash' || FILE_CHANGE_TOOLS.has(tool))) {
      return renderRuleHint(tool, pattern);
    }
  }
  if (trimmed.startsWith('/')) {
    return renderRuleHint('write', trimmed);
  }
  if (fallbackTool === 'bash' || (fallbackTool !== undefined && FILE_CHANGE_TOOLS.has(fallbackTool))) {
    return renderRuleHint(fallbackTool, trimmed);
  }
  return trimmed;
}

/** 升权权限规则整档词形（R145 ④ 第一版：逐规则网络/路径维度随 R144 后置） */
export function formatEscalationRule(fromMode: string, toMode: string): string {
  return `沙箱 ${fromMode} → ${toMode}（整档）`;
}

/** 解析升权摘要「沙箱升权 {A} → {B}」（锚定整串匹配，未命中返 null） */
export function parseEscalationSummary(summary: string): { readonly from: string; readonly to: string } | null {
  const match = ESCALATION_SUMMARY_RE.exec(summary.trim());
  if (match === null) return null;
  return { from: match[1]!, to: match[2]! };
}

/** 各族缺省粗体问句行（R41 ①） */
export function defaultApprovalQuestion(request: ApprovalPanelRequest): string {
  if (request.question !== undefined && request.question.trim() !== '') return request.question;
  switch (request.kind) {
    case 'exec':
      return '要运行下面的命令吗？';
    case 'apply-patch':
      return '要进行以下修改吗？';
    case 'escalation':
      return '要授予这些权限吗？';
    case 'mcp-elicitation':
      return request.serverName !== undefined && request.serverName.trim() !== ''
        ? `${request.serverName} 需要你的批准`
        : 'MCP 服务需要你的批准';
    case 'generic':
      return '是否批准以下操作？';
  }
}

/** 单行化参数值（折换行、限长，供独立暗色副行展示） */
function formatParamValue(value: unknown): string {
  const raw = typeof value === 'string' ? value : JSON.stringify(value);
  const single = (raw ?? '').replace(/[\r\n]+/gu, ' ').trim();
  return single.length > MAX_PARAM_VALUE_CHARS ? `${single.slice(0, MAX_PARAM_VALUE_CHARS)}…` : single;
}

/** 抽取参数明细副行（排除已由专位承载的键，最多 3 行） */
function extractParamRows(
  args: Record<string, unknown> | undefined,
  omitKeys: ReadonlySet<string>,
): readonly ApprovalParamRow[] {
  if (args === undefined) return [];
  const rows: ApprovalParamRow[] = [];
  for (const [key, value] of Object.entries(args)) {
    if (omitKeys.has(key) || value === undefined) continue;
    rows.push({
      label: PARAM_LABELS_ZH[key] ?? key,
      value: formatParamValue(value),
    });
    if (rows.length >= MAX_PARAM_ROWS) break;
  }
  return rows;
}

/** 从文件修改工具参数抽取逐文件目标路径（排序去重） */
function extractDestinations(args: Record<string, unknown> | undefined): readonly string[] {
  if (args === undefined) return [];
  const found = new Set<string>();
  for (const key of ['path', 'file_path', 'filePath']) {
    const val = args[key];
    if (typeof val === 'string' && val.trim() !== '') found.add(val.trim());
  }
  if (typeof args['patch'] === 'string') {
    for (const section of parsePatchSections(args['patch'])) {
      if (section.path !== undefined && section.path.trim() !== '') found.add(section.path.trim());
      if (section.moveTo !== undefined && section.moveTo.trim() !== '') found.add(section.moveTo.trim());
    }
  }
  return [...found].sort();
}

/** 从文件修改工具参数构造全屏 `P A T C H` 消费的 diff 文本（在场时原样优先） */
function extractDiffText(
  args: Record<string, unknown> | undefined,
  destinations: readonly string[],
): string | undefined {
  if (args === undefined) return undefined;
  if (typeof args['patch'] === 'string' && args['patch'].trim() !== '') return args['patch'];
  const target = destinations[0] ?? '文件';
  const oldText =
    typeof args['old_string'] === 'string'
      ? args['old_string']
      : typeof args['oldText'] === 'string'
        ? args['oldText']
        : undefined;
  const newText =
    typeof args['new_string'] === 'string'
      ? args['new_string']
      : typeof args['newText'] === 'string'
        ? args['newText']
        : undefined;
  if (oldText !== undefined || newText !== undefined) {
    const lines: string[] = [`*** Update File: ${target}`];
    if (oldText !== undefined) {
      for (const line of oldText.split('\n')) lines.push(`-${line}`);
    }
    if (newText !== undefined) {
      for (const line of newText.split('\n')) lines.push(`+${line}`);
    }
    return lines.join('\n');
  }
  if (typeof args['content'] === 'string') {
    const lines: string[] = [`*** Add File: ${target}`];
    for (const line of args['content'].split('\n')) lines.push(`+${line}`);
    return lines.join('\n');
  }
  return undefined;
}

/**
 * 将 `ApprovalAskRequest` 分类并组装为 `ApprovalPanelRequest`（源头全文不截——R145 ②）：
 * 1. 升权 ask（摘要含「沙箱升权 A → B」）→ `escalation` 族 + 「权限规则：沙箱 A → B（整档）」
 *    + 命令块（`toolCall.arguments.command` 在场时——exec 族命令块同形；单问后用户同时看见
 *    命令与理由）。**族判序 = 升权族判先**（2026-12-05 YOLO 线 Stage 2b-①——07 §4.1 L417 本日
 *    批注 ③）：修前「带 `arguments.command` 的 bash 请求不得误归升权族」的互斥分流退役——升权
 *    ask 自此携 toolCall（命令在 arguments.command），按摘要判族即可，摘要锚定整串匹配
 *    （parseEscalationSummary）使命令文本夹带升权字样无从误判；
 * 2. bash / 含 `arguments.command` → `exec` 族 + 命令全文（不截断）；
 * 3. fs 写类工具（write / edit / apply_patch / delete）→ `apply-patch` 族 + 描述与逐文件目标；
 * 4. 其余 → `generic` 族（保留工具中文名与摘要、理由、参数明细）。
 */
export function classifyApprovalRequest(
  request: ApprovalAskRequest,
  opts?: { readonly sourceLabel?: string },
): ApprovalPanelRequest {
  const effectiveTool = request.toolCall?.toolName ?? request.toolName;
  const args = request.toolCall?.arguments;
  const common = {
    ...(opts?.sourceLabel !== undefined ? { sourceLabel: opts.sourceLabel } : {}),
    ...(request.origin !== undefined ? { origin: request.origin } : {}),
    ...(request.reason !== undefined && request.reason.trim() !== '' ? { reason: request.reason } : {}),
    // 危险命令识别命中位（结构位原样透传——面板不复判）
    ...(request.dangerousCommand !== undefined ? { dangerousCommand: request.dangerousCommand } : {}),
  };

  // 1. 权限授予 / 升权族（escalation）——族判序 = 升权族判先（摘要锚定整串匹配）
  const rawCommand = typeof args?.['command'] === 'string' ? args['command'] : undefined;
  const escalation = parseEscalationSummary(request.summary);
  if (escalation !== null) {
    // 命令文本由命令块专位承载——参数副行不再重复列出 command
    const params = extractParamRows(args, new Set(['sandbox_permissions', 'justification', 'command']));
    return {
      kind: 'escalation',
      question: '要授予这些权限吗？',
      permissionRule: formatEscalationRule(escalation.from, escalation.to),
      ...common,
      ...(rawCommand !== undefined ? { command: rawCommand } : {}),
      ...(params.length > 0 ? { params } : {}),
    };
  }

  // 2. 执行命令族（exec）——源头全文不截（取 toolCall.arguments.command）
  if (effectiveTool === 'bash' || rawCommand !== undefined) {
    const command = rawCommand ?? request.summary;
    const params = extractParamRows(args, new Set(['command']));
    return {
      kind: 'exec',
      question: '要运行下面的命令吗？',
      command,
      ...common,
      ...(params.length > 0 ? { params } : {}),
    };
  }

  // 3. 文件修改族（apply-patch）
  if (effectiveTool !== undefined && FILE_CHANGE_TOOLS.has(effectiveTool)) {
    const destinations = extractDestinations(args);
    const diffText = extractDiffText(args, destinations);
    const params = extractParamRows(
      args,
      new Set(['path', 'file_path', 'filePath', 'patch', 'content', 'old_string', 'new_string', 'oldText', 'newText']),
    );
    return {
      kind: 'apply-patch',
      question: '要进行以下修改吗？',
      ...common,
      // 无结构化路径参数时保留 summary 供用户辨识操作摘要
      ...(destinations.length > 0
        ? { destinations }
        : request.summary.trim() !== ''
          ? { destinations: [request.summary] }
          : {}),
      ...(diffText !== undefined ? { diffText } : {}),
      ...(params.length > 0 ? { params } : {}),
    };
  }

  // 4. 通用工具 / 纯摘要兜底族（generic）
  const question = effectiveTool !== undefined ? `${toolFaceZh(effectiveTool)}：${request.summary}` : request.summary;
  const params = extractParamRows(args, new Set());
  return {
    kind: 'generic',
    question,
    ...common,
    ...(params.length > 0 ? { params } : {}),
  };
}

/**
 * 「本会话不再询问此命令」选项的应答传输 token（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L344
 * 主控裁定注 ① 键 `a`）。**不是** `ApprovalAskAnswer` 闭集值：编排层须把它映射为结构形答案
 * `{ answer: 'always', decision: { scope: 'session' } }` 再上行（`opts.sessionScopeAnswer` 声明）；
 * 答案闭集五值不扩——会话级语义经 decision 袋 `scope` 承载（05 §1.1 L68）。
 */
export const APPROVAL_SESSION_SCOPE_VALUE = 'always-session';

/** `buildApprovalOptions` 第三参（呈现层能力声明——缺省全缺席 = 既有选项集零变） */
export interface ApprovalOptionsOptions {
  /**
   * 呈现层能把「本会话不再询问此命令」的 token 回传为结构形答案时为真——为真才产出该项
   * （缺省 false：未映射的 token 若上行不是合法应答值，不如不出）。危险命令识别命中时
   * 无论本位如何都不出。
   */
  readonly sessionScopeAnswer?: boolean;
}

/**
 * 按请求族构造审批选项清单与单键直选子集（R41 ① / B7 G-2 裁定：数字与字母直选并存且立即执行；
 * 64 轮件 F：无草案不呈现 always 项）。
 *
 * 各族单键子集（2026-12-05 YOLO 线 Stage 2b-①——07 §4.1 L417 本日批注 ①②③ 与主控补充注）：
 * - `exec`：y 批准 / d 拒绝并告知 / [p 总是批准（前缀规则——有草案）] / [a 本会话不再询问此
 *   命令（`opts.sessionScopeAnswer`——两形都出）] / n 取消；**危险命令识别命中**（`dangerousCommand`
 *   在场）→ 只剩 y / d / n（「总是批准」同抑——落表的前缀规则会在更早的 (4) 免问，不同抑则判据四
 *   形同虚设；机制层已不携草案，面板是其呈现结果）；
 * - `apply-patch`：y 批准 / n 拒绝 / [a 总是批准（文件规则）] / 取消（缺 p、d）；
 * - `escalation`：y 本轮授予 / n 不授予 / 取消（三项恒定——「本会话授予」v1 恒不出：与「有效
 *   升权申请恒问」相抵，且其现机制〔always + 落表〕与「本会话」标签不符）；
 * - `mcp-elicitation`：y 允许提供信息 / d 拒绝并继续 / n 取消（缺 a、p）；
 * - `generic`：y 批准 / n 拒绝 / [a 总是批准] / 取消（缺 p、d）。
 */
export function buildApprovalOptions(
  request: ApprovalPanelRequest,
  alwaysHint?: string,
  opts?: ApprovalOptionsOptions,
): readonly ApprovalChoiceOption[] {
  // 忽略空串或纯空白 alwaysHint（无有效草案不产出 always 项）
  const trimmedAlways = alwaysHint?.trim();
  const renderedAlways =
    trimmedAlways !== undefined && trimmedAlways !== ''
      ? renderSuggestedEntryHint(
          trimmedAlways,
          request.kind === 'exec' ? 'bash' : request.kind === 'apply-patch' ? 'write' : undefined,
        )
      : '';
  const readableAlways = renderedAlways !== '' ? renderedAlways : undefined;

  switch (request.kind) {
    case 'exec': {
      // 危险命令识别命中：不出「总是批准」与「本会话不再询问此命令」（机制层同抑的呈现结果）
      const dangerous = request.dangerousCommand !== undefined;
      return [
        { value: 'approve', label: '批准', displayShortcut: 'y' },
        { value: 'reject', label: '拒绝并告知', displayShortcut: 'd' },
        ...(readableAlways !== undefined && !dangerous
          ? [{ value: 'always', label: '总是批准', hint: readableAlways, displayShortcut: 'p' }]
          : []),
        ...(opts?.sessionScopeAnswer === true && !dangerous
          ? [{ value: APPROVAL_SESSION_SCOPE_VALUE, label: '本会话不再询问此命令', displayShortcut: 'a' }]
          : []),
        { value: 'cancel', label: '取消', displayShortcut: 'n' },
      ];
    }
    case 'apply-patch':
      return [
        { value: 'approve', label: '批准', displayShortcut: 'y' },
        { value: 'reject', label: '拒绝', displayShortcut: 'n' },
        ...(readableAlways !== undefined
          ? [{ value: 'always', label: '总是批准', hint: readableAlways, displayShortcut: 'a' }]
          : []),
        { value: 'cancel', label: '取消' },
      ];
    case 'escalation':
      // 三项恒定（07 §4.1 L417 主控补充注 ③ / 收尾确认 M6）：「本会话授予」v1 恒不出——
      // alwaysHint 在本族不消费
      return [
        { value: 'approve', label: '本轮授予', displayShortcut: 'y' },
        { value: 'reject', label: '不授予', displayShortcut: 'n' },
        { value: 'cancel', label: '取消' },
      ];
    case 'mcp-elicitation':
      return [
        { value: 'approve', label: '允许提供信息', displayShortcut: 'y' },
        { value: 'reject', label: '拒绝并继续', displayShortcut: 'd' },
        { value: 'cancel', label: '取消', displayShortcut: 'n' },
      ];
    case 'generic':
      return [
        { value: 'approve', label: '批准', displayShortcut: 'y' },
        { value: 'reject', label: '拒绝', displayShortcut: 'n' },
        ...(readableAlways !== undefined
          ? [{ value: 'always', label: '总是批准', hint: readableAlways, displayShortcut: 'a' }]
          : []),
        { value: 'cancel', label: '取消' },
      ];
  }
}
