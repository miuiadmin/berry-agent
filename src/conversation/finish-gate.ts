/**
 * finish gate 完成核对引擎（04 §10 finish gate 报告 v1 + §2 终态接缝——①A 批落码）。
 *
 * 职责边界：
 * - 只读机器核对，零模型调用，绝不改变 run 终态（warn 只进报告，自身异常只写 error）；
 * - 五项核对闭集：inflight-jobs / undelivered-settled / claims-observation / closure-words / goal-open；
 * - 收口词独立行文法：`收口：<confirmed|ruled_out|open_proof_gap> — <claim> [evidence: <anchor>]`；
 * - 证据锚四型闭集：`tool:<toolCallId>` / `file:<path>` / `cmd:<command>#exit0` / `job:<name>`（不收第五型）；
 * - 收口指令走每次请求尾瞬态提醒槽（不落 durable、不改 systemPrompt 前缀）；
 * - 零新模块 DAG 边：仅依赖 contracts、session 与 Node 标准库（fs/path），宿主通过只读回调注入 Job/Goal 观察源。
 */
import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import type {
  ClosureWordStatus,
  FinishCheckResult,
  FinishEvidenceKind,
  FinishGateClosureEntry,
  FinishGateEvidenceAnchor,
  FinishGateGap,
  FinishGateInFlightJob,
  FinishGateReport,
  FinishGateUndeliveredJob,
  SessionEvent,
} from '../contracts/index.js';
import { CLOSURE_WORD_STATUSES } from '../contracts/index.js';
import { occludedSeqs } from '../session/index.js';

/**
 * 收口指令瞬态提示词（经 preModelRequest 提醒槽注入消息尾，不落 durable、不破缓存前缀）。
 * 指导模型在最终回复中按独立行输出结构化收口主张与四型证据锚，避免以口头跳过伪装完成。
 */
export const FINISH_GATE_CLOSURE_INSTRUCTION =
  '【收口提示】若本轮任务已完成，请在回复末尾以独立行附带收口声明：' +
  '收口：<confirmed|ruled_out|open_proof_gap> — <主张摘要> [evidence: <anchor>]。' +
  '证据锚仅限四类：tool:<toolCallId>、file:<path>、cmd:<command>#exit0、job:<name>；' +
  '如有未验证项请明确声明 open_proof_gap，切勿以跳过措辞替代收口状态。';

/** 合法收口状态快速查表 */
const CLOSURE_STATUS_SET: ReadonlySet<string> = new Set(CLOSURE_WORD_STATUSES);

/** 允许作为 cmd:<command>#exit0 证据源的命令执行工具名闭集 */
const CMD_EXEC_TOOL_NAMES: ReadonlySet<string> = new Set(['bash', 'exec']);

/** 独立收口行前缀正则 */
const CLOSURE_LINE_PREFIX_RE = /^收口：\s*(.*)$/;

/** 非独立行嵌入收口标记检测正则（行首非「收口：」但行内出现「收口：」） */
const INLINE_CLOSURE_RE = /收口：/;

/** 伪装跳过话术正则（04 §10 L430 ③：禁止以跳过措辞替代 open_proof_gap） */
const EVASIVE_SKIP_RE =
  /我跳过了|已跳过|先跳过|暂时跳过|暂且跳过|略过了|\bI moved on\b|\bmoved on without\b|\bskipped for now\b|\bskipping this\b/gi;

/** 常见中文否定/元讨论前缀（紧邻命中前出现时判定为否定或引用讨论，不误杀为跳过伪装） */
const NEGATED_PREFIX_RE = /(?:未发现|未见|没有|并未|切勿|不要|不得|禁止|请勿|不可|并非|不是|避免|无|零)\s*[「『"“']?$/;

/** CommonMark §4.5 围栏起始行匹配（前导 0–3 空格 + 至少 3 个同字符反引号或波浪号 + info string） */
const CODE_FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/** bash / exec 回执首行非零退出码检测（匹配 "Exit code: <非0整数>"） */
const NON_ZERO_EXIT_CODE_RE = /^Exit code:\s*(-?[1-9]\d*)(?:\r?\n|$)/i;

/** 已知 Job 只读摘要（供 job:<name> 锚核验） */
export interface FinishGateObservedJob {
  readonly id: string;
  readonly name: string;
  readonly status: string;
}

/** 活跃 goal 未完成条目只读摘要 */
export interface FinishGateOpenGoalItem {
  readonly content: string;
  readonly status: string;
}

/** finish gate 评估输入（全只读，由驱动层与宿主装配闭包供源） */
export interface FinishGateEvaluateInput {
  /** 会话级启用位；false 时产出空检查骨架报告（无 warn、无 error） */
  readonly enabled: boolean;
  /** 本轮是否实际向模型请求尾注入了收口指令 */
  readonly instructionInjected: boolean;
  /** 本会话事件流（用于提取末条 assistant 文本与机器工具执行账） */
  readonly events: readonly SessionEvent[];
  /** 本次 run 启动前最后一条事件的 seq（限定本 run 窗口） */
  readonly seqAtLaunch: number;
  /** 本会话仍在运行的后台任务读面 */
  readonly listInFlightJobs?: () => readonly FinishGateInFlightJob[];
  /** 本会话已结算尚未交付的子代理结果读面（v1 缺省空数组，不产 warn） */
  readonly listUndeliveredJobs?: () => readonly FinishGateUndeliveredJob[];
  /** 本会话全部已知任务读面（含终态，用于 job:<name> 锚核验） */
  readonly listJobs?: () => readonly FinishGateObservedJob[];
  /** 本会话活跃目标未完成项读面 */
  readonly listOpenGoalItems?: () => readonly FinishGateOpenGoalItem[];
  /** 工作区根路径读面（用于 file:<path> 锚的工作区边界校验与存在性探测） */
  readonly workspaceRoot?: () => string;
}

/** 内部机器观察账（按执行结果到达顺序记录） */
interface ObservedToolRecord {
  readonly toolCallId: string;
  readonly name: string;
  readonly command?: string;
  readonly completed: boolean;
  readonly isError: boolean;
  readonly exitNonZero: boolean;
  readonly inCurrentRun: boolean;
}

/** 构造禁用态骨架报告（04 §10 冷读 M10 + R1：checks 恒为空数组、零 warn、无 error） */
export function createDisabledFinishGateReport(): FinishGateReport {
  return {
    enabled: false,
    instructionInjected: false,
    checks: [],
    inFlightJobs: [],
    undelivered: [],
    closure: [],
    gaps: [],
  };
}

/** 从 assistant/message 的 content 块中拼接纯文本 */
function extractAssistantText(data: unknown): string {
  const content = (data as { content?: unknown } | undefined)?.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (
      typeof block === 'object' &&
      block !== null &&
      (block as { type?: unknown }).type === 'text' &&
      typeof (block as { text?: unknown }).text === 'string'
    ) {
      parts.push((block as { text: string }).text);
    }
  }
  return parts.join('');
}

/** 从 tool/result 的 content 块中拼接纯文本（供核验 bash 非零退出码行） */
function extractToolResultText(data: unknown): string {
  const content = (data as { content?: unknown } | undefined)?.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (
      typeof block === 'object' &&
      block !== null &&
      (block as { type?: unknown }).type === 'text' &&
      typeof (block as { text?: unknown }).text === 'string'
    ) {
      parts.push((block as { text: string }).text);
    }
  }
  return parts.join('\n');
}

/** 空白折叠归一化（用于命令严格比对） */
function normalizeCommand(cmd: string): string {
  return cmd.trim().replace(/\s+/g, ' ');
}

/**
 * 从一条已证明以退出码 0 结束的 shell 命令串中，提取数学上必定全部以退出码 0 执行的顶层子命令段：
 * - 整条命令归一化后始终作为一个候选段（整命令精确相等总成立）；
 * - 仅当顶层不存在 `||`（错误吞并）、`;`（忽略前段失败）、`\n`（非 set -e 下忽略前段失败）
 *   及后台单 `&` 时，按顶层 `&&` 拆分出各段（引号、反斜杠转义、括号/子壳深度内不拆）。
 * 严禁裸子串 `.includes()`，从根本上杜绝 `echo "npm test"`、`ls-helper`、`npm test || true`、
 * `npm test; echo ok` 等假阳绕过。
 */
function extractProvenExit0Commands(script: string): string[] {
  const whole = normalizeCommand(script);
  if (whole === '') return [];
  const results = [whole];

  const segments: string[] = [];
  let start = 0;
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let parenDepth = 0;
  let hasUnsafeSeparator = false;

  for (let i = 0; i < script.length; i += 1) {
    const ch = script[i]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
      continue;
    }
    if (ch === ')') {
      if (parenDepth > 0) parenDepth -= 1;
      continue;
    }
    if (parenDepth > 0) continue;

    // 顶层不安全结构：# 注释、反引号命令替换、[[ 条件式、{ 复合组、; / \n / || / 后台单 &
    // （遇上述任一结构即放弃拆链，退回仅整命令精确相等，杜绝 shell 注释/替换/条件式假阳）
    if (
      ch === '#' ||
      ch === '`' ||
      ch === '{' ||
      ch === '}' ||
      (ch === '[' && script[i + 1] === '[') ||
      ch === ';' ||
      ch === '\n' ||
      ch === '\r'
    ) {
      hasUnsafeSeparator = true;
      break;
    }
    if (ch === '|' && script[i + 1] === '|') {
      hasUnsafeSeparator = true;
      break;
    }
    if (ch === '&') {
      if (script[i + 1] === '&') {
        const seg = normalizeCommand(script.slice(start, i));
        // 拒绝以逻辑取反 ! 开头的段（如 ! npm test && echo ok：整条 exit 0 实为 npm test 失败）
        if (/^!(?:\s|$)/.test(seg)) {
          hasUnsafeSeparator = true;
          break;
        }
        if (seg !== '') segments.push(seg);
        i += 1;
        start = i + 1;
      } else {
        // 后台单 & 或重定向 >& / &>：排除纯后台分隔（前后非重定向符）
        const prev = i > 0 ? script[i - 1] : '';
        const next = script[i + 1] ?? '';
        if (prev !== '>' && prev !== '<' && next !== '>') {
          hasUnsafeSeparator = true;
          break;
        }
      }
    }
  }

  if (!hasUnsafeSeparator && !inSingle && !inDouble && parenDepth === 0) {
    const tail = normalizeCommand(script.slice(start));
    if (!/^!(?:\s|$)/.test(tail)) {
      if (tail !== '') segments.push(tail);
      for (const seg of segments) {
        if (!results.includes(seg)) results.push(seg);
      }
    }
  }
  return results;
}

/** 从 tool/call 的 arguments（真实 durable 形为 JSON 串，兼容对象形）提取 command 字符串 */
function extractCommandArg(rawArgs: unknown): string | undefined {
  let obj: unknown = rawArgs;
  if (typeof rawArgs === 'string') {
    try {
      obj = JSON.parse(rawArgs);
    } catch {
      return undefined;
    }
  }
  if (typeof obj !== 'object' || obj === null) return undefined;
  const cmd = (obj as { command?: unknown }).command;
  return typeof cmd === 'string' ? cmd : undefined;
}

/**
 * 扫描事件流提取机器工具执行账与本轮末条 assistant 文本：
 * - `tool:<toolCallId>` 收集范围 = 本会话未遮蔽历史 ∪ 本轮全部事件（显式按唯一调用 id 指向）；
 * - `cmd:<command>#exit0` 与「未解决失败工具」严格限定本轮（inCurrentRun === true），防止旧轮成功命令冒充本轮验证。
 */
function collectRunObservations(
  events: readonly SessionEvent[],
  seqAtLaunch: number,
): {
  readonly lastAssistantText: string;
  readonly toolByCallId: ReadonlyMap<string, ObservedToolRecord>;
  readonly orderedTools: readonly ObservedToolRecord[];
} {
  const occluded = occludedSeqs(events);
  let lastAssistantText = '';
  const calls = new Map<string, { name: string; command?: string; inCurrentRun: boolean }>();
  const toolByCallId = new Map<string, ObservedToolRecord>();
  const orderedTools: ObservedToolRecord[] = [];

  for (const event of events) {
    const inCurrentRun = event.seq > seqAtLaunch;
    // 本轮之前的已遮蔽事件不纳入历史证据面；本轮真实发生的事件恒纳入
    if (!inCurrentRun && occluded.has(event.seq)) continue;

    if (event.type === 'assistant/message' && inCurrentRun) {
      lastAssistantText = extractAssistantText(event.data);
      continue;
    }

    if (event.type === 'tool/call') {
      const data = event.data as { toolCallId?: unknown; name?: unknown; arguments?: unknown } | undefined;
      const toolCallId = typeof data?.toolCallId === 'string' ? data.toolCallId : '';
      const name = typeof data?.name === 'string' ? data.name : '';
      if (toolCallId !== '' && name !== '') {
        const command = extractCommandArg(data?.arguments);
        calls.set(toolCallId, { name, ...(command !== undefined ? { command } : {}), inCurrentRun });
      }
      continue;
    }

    if (event.type === 'tool/result') {
      const data = event.data as
        { toolCallId?: unknown; toolName?: unknown; error?: unknown; isError?: unknown } | undefined;
      const toolCallId = typeof data?.toolCallId === 'string' ? data.toolCallId : '';
      if (toolCallId === '') continue;
      const call = calls.get(toolCallId);
      const name = call?.name ?? (typeof data?.toolName === 'string' ? data.toolName : '');
      const text = extractToolResultText(data);
      const exitNonZero = NON_ZERO_EXIT_CODE_RE.test(text.trimStart());
      // durable 真形落 error: true（wiring.ts），同兼容内存形 isError: true
      const isError = data?.error === true || data?.isError === true || exitNonZero;
      const record: ObservedToolRecord = {
        toolCallId,
        name,
        ...(call?.command !== undefined ? { command: call.command } : {}),
        completed: true,
        isError,
        exitNonZero,
        inCurrentRun: inCurrentRun || call?.inCurrentRun === true,
      };
      toolByCallId.set(toolCallId, record);
      orderedTools.push(record);
    }
  }

  return {
    lastAssistantText,
    toolByCallId,
    orderedTools,
  };
}

/** 校验目标路径是否严格位于工作区根之内（不含 .. 穿越与跨盘绝对路径） */
function isWithinRoot(root: string, target: string): boolean {
  const rel = relative(root, target);
  if (rel === '') return true;
  if (
    rel === '..' ||
    rel.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) ||
    rel.startsWith('../') ||
    rel.startsWith('..\\')
  ) {
    return false;
  }
  return !isAbsolute(rel);
}

/** 解析并核验单个原始证据锚（仅接收 tool / file / cmd / job 四型，不收第五型） */
function parseAndVerifyAnchor(
  rawInput: string,
  toolByCallId: ReadonlyMap<string, ObservedToolRecord>,
  orderedTools: readonly ObservedToolRecord[],
  jobs: readonly FinishGateObservedJob[],
  workspaceRoot: string | undefined,
):
  | { readonly kindValid: true; readonly anchor: FinishGateEvidenceAnchor }
  | { readonly kindValid: false; readonly reason: string } {
  const raw = rawInput.trim();
  if (raw === '') {
    return { kindValid: false, reason: '证据锚内容为空' };
  }
  const colonIdx = raw.indexOf(':');
  if (colonIdx <= 0) {
    return { kindValid: false, reason: `证据锚「${raw}」缺少合法类型前缀（仅限 tool/file/cmd/job）` };
  }
  const prefix = raw.slice(0, colonIdx);
  const body = raw.slice(colonIdx + 1).trim();

  if (prefix === 'tool') {
    if (body === '' || /\s/.test(body)) {
      return { kindValid: false, reason: `tool 证据锚「${raw}」缺少合法工具调用标识` };
    }
    const rec = toolByCallId.get(body);
    const verified = rec !== undefined && rec.completed && !rec.isError;
    return {
      kindValid: true,
      anchor: {
        kind: 'tool',
        raw,
        target: body,
        verified,
        ...(verified
          ? {}
          : {
              detail:
                rec === undefined
                  ? `未观察到工具调用 ${body} 的执行结果`
                  : `工具调用 ${body}（${rec.name || '未知工具'}）执行失败`,
            }),
      },
    };
  }

  if (prefix === 'file') {
    if (body === '' || body.includes('\0')) {
      return { kindValid: false, reason: `file 证据锚「${raw}」路径非法` };
    }
    // 严格限定工作区文件面（04 §2）：缺少 workspaceRoot 不得静默回落 process.cwd() 或探测宿主机路径
    if (workspaceRoot === undefined || workspaceRoot.trim() === '') {
      return {
        kindValid: true,
        anchor: {
          kind: 'file',
          raw,
          target: body,
          verified: false,
          detail: `缺少工作区根路径，无法核验工作区文件 ${body}`,
        },
      };
    }
    const normalizedRoot = resolve(workspaceRoot);
    let realRoot: string;
    try {
      realRoot = realpathSync(normalizedRoot);
    } catch {
      return {
        kindValid: true,
        anchor: {
          kind: 'file',
          raw,
          target: body,
          verified: false,
          detail: `工作区根路径不可访问，无法核验文件 ${body}`,
        },
      };
    }
    const candidatePath = isAbsolute(body) ? resolve(body) : resolve(normalizedRoot, body);
    // 先做词法边界拦截（同时兼容 macOS /var -> /private/var 等系统根别名）：绝不对工作区外路径发起 statSync 存在性探测
    if (!isWithinRoot(normalizedRoot, candidatePath) && !isWithinRoot(realRoot, candidatePath)) {
      return {
        kindValid: true,
        anchor: {
          kind: 'file',
          raw,
          target: body,
          verified: false,
          detail: `文件路径 ${body} 超出当前工作区边界`,
        },
      };
    }
    let verified = false;
    let detail: string | undefined;
    try {
      const realTarget = realpathSync(candidatePath);
      if (!isWithinRoot(realRoot, realTarget)) {
        detail = `文件路径 ${body} 经符号链接越出当前工作区边界`;
      } else {
        const st = statSync(realTarget);
        if (!st.isFile()) {
          detail = `路径 ${body} 不是常规文件`;
        } else if (st.size <= 0) {
          detail = `文件 ${body} 为空（0 字节）`;
        } else {
          verified = true;
        }
      }
    } catch {
      detail = `文件 ${body} 不存在或不可读取`;
    }
    return {
      kindValid: true,
      anchor: {
        kind: 'file',
        raw,
        target: body,
        verified,
        ...(detail !== undefined ? { detail } : {}),
      },
    };
  }

  if (prefix === 'cmd') {
    if (!body.endsWith('#exit0')) {
      return { kindValid: false, reason: `cmd 证据锚「${raw}」必须以 #exit0 结尾` };
    }
    const targetCmd = body.slice(0, -'#exit0'.length).trim();
    if (targetCmd === '') {
      return { kindValid: false, reason: `cmd 证据锚「${raw}」缺少命令内容` };
    }
    const normTarget = normalizeCommand(targetCmd);
    // 严格限定：仅匹配本轮执行的命令工具（bash/exec），且经严格整命令或纯 && 顶层段匹配，拒绝子串与 ||/; 吞错
    const matched = orderedTools.some((rec) => {
      if (!rec.inCurrentRun) return false;
      if (!CMD_EXEC_TOOL_NAMES.has(rec.name)) return false;
      if (!rec.completed || rec.isError || rec.exitNonZero) return false;
      if (rec.command === undefined) return false;
      const proven = extractProvenExit0Commands(rec.command);
      return proven.includes(normTarget);
    });
    return {
      kindValid: true,
      anchor: {
        kind: 'cmd',
        raw,
        target: targetCmd,
        verified: matched,
        ...(matched ? {} : { detail: `本轮未观察到命令「${targetCmd}」以退出码 0 执行成功` }),
      },
    };
  }

  if (prefix === 'job') {
    if (body === '') {
      return { kindValid: false, reason: `job 证据锚「${raw}」缺少任务名称` };
    }
    // 1) 优先按全局唯一 id 精确查找
    const byId = jobs.find((job) => job.id === body);
    if (byId !== undefined) {
      const verified = byId.status === 'completed';
      return {
        kindValid: true,
        anchor: {
          kind: 'job',
          raw,
          target: body,
          verified,
          ...(verified ? {} : { detail: `后台任务「${body}」当前状态为 ${byId.status}（非 completed）` }),
        },
      };
    }
    // 2) 按名称匹配：若存在同名仍在运行（running/stopping）任务则未完成；
    // 否则取终态 FIFO 序列的末项（最新一次结算结果），消除同名不同态假阳/假阴
    const byName = jobs.filter((job) => job.name === body);
    if (byName.length === 0) {
      return {
        kindValid: true,
        anchor: {
          kind: 'job',
          raw,
          target: body,
          verified: false,
          detail: `未找到名为「${body}」的后台任务`,
        },
      };
    }
    const active = byName.find((job) => job.status === 'running' || job.status === 'stopping');
    if (active !== undefined) {
      return {
        kindValid: true,
        anchor: {
          kind: 'job',
          raw,
          target: body,
          verified: false,
          detail: `后台任务「${body}」当前状态为 ${active.status}（非 completed）`,
        },
      };
    }
    const latest = byName[byName.length - 1]!;
    const verified = latest.status === 'completed';
    return {
      kindValid: true,
      anchor: {
        kind: 'job',
        raw,
        target: body,
        verified,
        ...(verified ? {} : { detail: `后台任务「${body}」最近一次状态为 ${latest.status}（非 completed）` }),
      },
    };
  }

  // 第五型一律不收（严格四型闭集）
  const _exhaustiveGuard: Exclude<string, FinishEvidenceKind> = prefix;
  return {
    kindValid: false,
    reason: `不支持的证据锚类型「${_exhaustiveGuard}:」（仅允许 tool/file/cmd/job 四类）`,
  };
}

/**
 * 去除 CommonMark §4.5 围栏代码块后，拆出正文行供收口词与伪装跳过扫描。
 * 注意：反引号围栏的 info string 按 CommonMark §4.5 不得包含反引号，
 * 以免把行首行内代码（如 ```npm test``` 已通过）误判为永久开围栏。
 */
function stripCodeFenceLines(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const visible: string[] = [];
  let fenceChar: string | null = null;
  let fenceLen = 0;

  for (const line of lines) {
    const m = CODE_FENCE_OPEN_RE.exec(line);
    if (m !== null) {
      const marker = m[1]!;
      const info = m[2] ?? '';
      if (fenceChar === null) {
        // CommonMark §4.5：反引号围栏的 info string 不能含反引号
        if (marker[0] === '`' && info.includes('`')) {
          visible.push(line);
          continue;
        }
        fenceChar = marker[0]!;
        fenceLen = marker.length;
        continue;
      }
      // 闭合围栏：同字符、长度 >= 开启围栏、后随仅空白
      if (marker[0] === fenceChar && marker.length >= fenceLen && info.trim() === '') {
        fenceChar = null;
        fenceLen = 0;
        continue;
      }
    }
    if (fenceChar === null) visible.push(line);
  }
  return visible;
}

/**
 * 从收口行破折号后段提取末尾 `[evidence: <anchor>]`：
 * 查找最后一个 `[evidence:` 标记且要求行尾以 `]` 结束，完整兼容含 `]` 的合法路径或命令
 * （如 `file:src/routes/[id].ts`、`cmd:grep '[a-z]' a.ts#exit0`）。
 */
function extractTrailingEvidence(afterDash: string): {
  readonly claim: string;
  readonly rawAnchor: string | undefined;
} {
  const trimmed = afterDash.trimEnd();
  if (!trimmed.endsWith(']')) {
    return { claim: trimmed.trim(), rawAnchor: undefined };
  }
  const tagIdx = trimmed.lastIndexOf('[evidence:');
  if (tagIdx < 0) {
    return { claim: trimmed.trim(), rawAnchor: undefined };
  }
  const rawAnchor = trimmed.slice(tagIdx + '[evidence:'.length, -1).trim();
  const claim = trimmed.slice(0, tagIdx).trim();
  return { claim, rawAnchor };
}

/** 检测正文是否存在非否定、非引号元讨论语境下的伪装跳过措辞 */
function hasUnexplainedEvasiveSkip(proseText: string): boolean {
  EVASIVE_SKIP_RE.lastIndex = 0;
  for (const m of proseText.matchAll(EVASIVE_SKIP_RE)) {
    const idx = m.index ?? 0;
    const before = proseText.slice(Math.max(0, idx - 12), idx);
    const after = proseText.slice(idx + m[0].length, idx + m[0].length + 2);
    // 排除中文否定/禁止前缀（如「未发现已跳过」「切勿「我跳过了」」）
    if (NEGATED_PREFIX_RE.test(before)) continue;
    // 排除被成对引号/书名号/行内反引号直接包裹的元讨论引用（如「我跳过了」、"I moved on"、`已跳过`）
    const prevCh = before.slice(-1);
    const nextCh = after.slice(0, 1);
    if (
      (prevCh === '「' && nextCh === '」') ||
      (prevCh === '『' && nextCh === '』') ||
      (prevCh === '"' && nextCh === '"') ||
      (prevCh === '“' && nextCh === '”') ||
      (prevCh === "'" && nextCh === "'") ||
      (prevCh === '`' && nextCh === '`')
    ) {
      continue;
    }
    return true;
  }
  return false;
}

/** 构造内部带分类标记的收口解析条目（区分纯锚核验失败与文法/闭集违规） */
interface ParsedClosureItem {
  readonly entry: FinishGateClosureEntry;
  /** true 表示存在除锚核验失败之外的词行违规（非法词、缺锚、非独立行、第五型锚等），须由 closure-words 显式报告 */
  readonly hasClosureWordViolation: boolean;
}

/**
 * 解析末条 assistant 回复中的收口词行与伪装跳过话术。
 * 规则：
 * - 合法独立行：`收口：<confirmed|ruled_out|open_proof_gap> — <claim> [evidence: <anchor>]`；
 * - 非独立行、缺分隔符、词不在闭集、缺证据锚（对 confirmed/ruled_out）或锚类型非法，一律按 open_proof_gap 计并标 valid=false；
 * - 锚类型合法但机器核验未通过时，同样按 open_proof_gap 计并标 valid=false，并在 claims-observation 产出告警。
 */
function parseClosureSection(
  assistantText: string,
  toolByCallId: ReadonlyMap<string, ObservedToolRecord>,
  orderedTools: readonly ObservedToolRecord[],
  jobs: readonly FinishGateObservedJob[],
  workspaceRoot: string | undefined,
): {
  readonly items: ParsedClosureItem[];
  readonly evasiveSkipDetected: boolean;
} {
  const visibleLines = stripCodeFenceLines(assistantText);
  const items: ParsedClosureItem[] = [];
  const proseLines: string[] = [];

  for (const rawLine of visibleLines) {
    const trimmed = rawLine.trim();
    if (trimmed === '') continue;

    const prefixMatch = CLOSURE_LINE_PREFIX_RE.exec(trimmed);
    if (prefixMatch !== null) {
      const rest = prefixMatch[1]!.trim();
      const dashIdx = rest.indexOf('—');
      if (dashIdx <= 0) {
        items.push({
          entry: {
            status: 'open_proof_gap',
            claim: rest || trimmed,
            valid: false,
            reason: '收口词行缺少「—」分隔符，已按 open_proof_gap 计',
          },
          hasClosureWordViolation: true,
        });
        continue;
      }
      const rawStatus = rest.slice(0, dashIdx).trim();
      const afterDash = rest.slice(dashIdx + 1).trim();
      const statusValid = CLOSURE_STATUS_SET.has(rawStatus);

      // 提取末尾可选 [evidence: ...]（支持含 ] 的路径与命令）
      const { claim, rawAnchor } = extractTrailingEvidence(afterDash);

      let parsedAnchor: FinishGateEvidenceAnchor | undefined;
      let anchorError: string | undefined;
      if (rawAnchor !== undefined) {
        const res = parseAndVerifyAnchor(rawAnchor, toolByCallId, orderedTools, jobs, workspaceRoot);
        if (res.kindValid) {
          parsedAnchor = res.anchor;
        } else {
          anchorError = res.reason;
        }
      }

      if (!statusValid) {
        const baseReason = `收口词「${rawStatus}」不在闭集（confirmed/ruled_out/open_proof_gap），已按 open_proof_gap 计`;
        items.push({
          entry: {
            status: 'open_proof_gap',
            rawStatus,
            claim: claim || afterDash,
            ...(parsedAnchor !== undefined ? { evidence: parsedAnchor } : {}),
            valid: false,
            reason: anchorError !== undefined ? `${baseReason}；另：${anchorError}` : baseReason,
          },
          hasClosureWordViolation: true,
        });
        continue;
      }

      const declaredStatus = rawStatus as ClosureWordStatus;
      if (claim === '') {
        items.push({
          entry: {
            status: 'open_proof_gap',
            ...(declaredStatus !== 'open_proof_gap' ? { rawStatus: declaredStatus } : {}),
            claim: afterDash,
            ...(parsedAnchor !== undefined ? { evidence: parsedAnchor } : {}),
            valid: false,
            reason: '收口主张内容为空，已按 open_proof_gap 计',
          },
          hasClosureWordViolation: true,
        });
        continue;
      }

      if (anchorError !== undefined) {
        items.push({
          entry: {
            status: 'open_proof_gap',
            ...(declaredStatus !== 'open_proof_gap' ? { rawStatus: declaredStatus } : {}),
            claim,
            valid: false,
            reason: `${anchorError}，已按 open_proof_gap 计`,
          },
          hasClosureWordViolation: true,
        });
        continue;
      }

      if (declaredStatus === 'open_proof_gap') {
        items.push({
          entry: {
            status: 'open_proof_gap',
            claim,
            ...(parsedAnchor !== undefined ? { evidence: parsedAnchor } : {}),
            valid: true,
          },
          hasClosureWordViolation: false,
        });
        continue;
      }

      // confirmed / ruled_out 必须携带有效四型证据锚且通过机器核验
      if (parsedAnchor === undefined) {
        items.push({
          entry: {
            status: 'open_proof_gap',
            rawStatus: declaredStatus,
            claim,
            valid: false,
            reason: `收口状态「${declaredStatus}」缺少证据锚，已按 open_proof_gap 计`,
          },
          hasClosureWordViolation: true,
        });
        continue;
      }

      if (!parsedAnchor.verified) {
        items.push({
          entry: {
            status: 'open_proof_gap',
            rawStatus: declaredStatus,
            claim,
            evidence: parsedAnchor,
            valid: false,
            reason: parsedAnchor.detail ?? `证据锚「${parsedAnchor.raw}」未通过机器核验`,
          },
          // 纯锚核验未通过归 claims-observation 详报，closure-words 仅记状态降级不重复发双条
          hasClosureWordViolation: false,
        });
        continue;
      }

      items.push({
        entry: {
          status: declaredStatus,
          claim,
          evidence: parsedAnchor,
          valid: true,
        },
        hasClosureWordViolation: false,
      });
      continue;
    }

    // 非独立行包含「收口：」——按 open_proof_gap 计并告警
    if (INLINE_CLOSURE_RE.test(trimmed)) {
      items.push({
        entry: {
          status: 'open_proof_gap',
          claim: trimmed,
          valid: false,
          reason: '收口词未独占一行，已按 open_proof_gap 计',
        },
        hasClosureWordViolation: true,
      });
      continue;
    }

    proseLines.push(trimmed);
  }

  const proseText = proseLines.join('\n');
  const hasExplicitProofGap = items.some(({ entry }) => entry.status === 'open_proof_gap' && entry.valid);
  const evasiveSkipDetected = !hasExplicitProofGap && hasUnexplainedEvasiveSkip(proseText);

  return { items, evasiveSkipDetected };
}

/**
 * 按执行顺序检测本轮尚未被后续同类重试解决的失败工具调用：
 * - 非命令工具：同一工具名在本次失败之后存在成功调用视为已重试解决；
 * - 命令工具（bash/exec）：须同一工具名且归一化命令相同的后续成功调用才视为已重试解决
 *   （避免先 `bash: ls` 成功或失败后跑 `bash: ls` 洗白 `bash: npm test` 的失败）。
 */
function findUnresolvedFailedTools(orderedTools: readonly ObservedToolRecord[]): string[] {
  const currentRun = orderedTools.filter((rec) => rec.inCurrentRun);
  const unresolved: string[] = [];

  for (let i = 0; i < currentRun.length; i += 1) {
    const rec = currentRun[i]!;
    if (!rec.isError || rec.name === '') continue;

    let resolvedLater = false;
    const failedNormCmd =
      CMD_EXEC_TOOL_NAMES.has(rec.name) && rec.command !== undefined ? normalizeCommand(rec.command) : undefined;

    for (let j = i + 1; j < currentRun.length; j += 1) {
      const later = currentRun[j]!;
      if (later.isError || later.name !== rec.name) continue;
      if (failedNormCmd !== undefined) {
        if (later.command !== undefined && extractProvenExit0Commands(later.command).includes(failedNormCmd)) {
          resolvedLater = true;
          break;
        }
      } else {
        resolvedLater = true;
        break;
      }
    }

    if (!resolvedLater) {
      const label = failedNormCmd !== undefined ? `${rec.name}(${failedNormCmd})` : rec.name;
      if (!unresolved.includes(label)) unresolved.push(label);
    }
  }
  return unresolved;
}

/**
 * 执行一次完整的只读 finish gate 核对，返回八字段 FinishGateReport。
 * 铁律：绝不抛出异常、绝不改变 run 终态；任意内部错误仅写入 report.error。
 */
export function evaluateFinishGate(input: FinishGateEvaluateInput): FinishGateReport {
  if (!input.enabled) {
    return createDisabledFinishGateReport();
  }

  try {
    const gaps: FinishGateGap[] = [];
    const checks: FinishCheckResult[] = [];

    // 采集机器只读观察面
    const inFlightJobs = [...(input.listInFlightJobs?.() ?? [])];
    const undelivered = [...(input.listUndeliveredJobs?.() ?? [])];
    const allJobs = [...(input.listJobs?.() ?? [])];
    const openGoals = [...(input.listOpenGoalItems?.() ?? [])];
    const workspaceRoot = input.workspaceRoot?.();
    const { lastAssistantText, toolByCallId, orderedTools } = collectRunObservations(input.events, input.seqAtLaunch);

    // 检查 1：inflight-jobs（后台仍在运行任务核对）
    if (inFlightJobs.length > 0) {
      const names = inFlightJobs.map((job) => job.name).join('、');
      const message = `仍有 ${inFlightJobs.length} 个后台任务正在运行：${names}`;
      checks.push({ name: 'inflight-jobs', status: 'warn', detail: message });
      gaps.push({ check: 'inflight-jobs', severity: 'warn', message });
    } else {
      checks.push({ name: 'inflight-jobs', status: 'pass' });
    }

    // 检查 2：undelivered-settled（已结算未交付子代理结果核对——v1 报既存事实、不产 warn）
    if (undelivered.length > 0) {
      const names = undelivered.map((job) => job.name).join('、');
      const message = `存在 ${undelivered.length} 项已结算但尚未交付的子代理结果：${names}`;
      checks.push({ name: 'undelivered-settled', status: 'info', detail: message });
      gaps.push({ check: 'undelivered-settled', severity: 'info', message });
    } else {
      checks.push({ name: 'undelivered-settled', status: 'pass' });
    }

    // 解析末条回复收口词（供检查 3 claims-observation 与检查 4 closure-words 共用）
    const { items: parsedClosure, evasiveSkipDetected } = parseClosureSection(
      lastAssistantText,
      toolByCallId,
      orderedTools,
      allJobs,
      workspaceRoot,
    );
    const closure = parsedClosure.map((item) => item.entry);

    // 检查 3：claims-observation（自报主张与机器观察分离核对）
    const claimWarnings: string[] = [];
    for (const { entry } of parsedClosure) {
      // 合法明示的 open_proof_gap 不作自报矛盾双报（其缺口归 closure-words 诚实记录）
      if (entry.status === 'open_proof_gap' && entry.valid) continue;
      if (entry.evidence !== undefined && !entry.evidence.verified) {
        claimWarnings.push(
          `主张「${entry.claim}」的证据锚 ${entry.evidence.raw} 未通过核验（${entry.evidence.detail ?? '无对应执行记录'}）`,
        );
      }
    }
    // 核查本轮按序仍未解决的失败工具调用（先成功后失败照报不漏）
    const unresolvedFailed = findUnresolvedFailedTools(orderedTools);
    const hasConfirmedClaim = closure.some((entry) => entry.status === 'confirmed' && entry.valid);
    // 仅合法明示的 open_proof_gap 视为已显式披露缺口；非法收口词降级所得 valid=false 不得抑制失败工具告警
    const hasProofGap = closure.some((entry) => entry.status === 'open_proof_gap' && entry.valid);
    if (unresolvedFailed.length > 0 && hasConfirmedClaim && !hasProofGap) {
      claimWarnings.push(`本轮存在未解决的工具执行失败（${unresolvedFailed.join('、')}），但收口主张未标注证据缺口`);
    }

    if (claimWarnings.length > 0) {
      for (const message of claimWarnings) {
        gaps.push({ check: 'claims-observation', severity: 'warn', message });
      }
      checks.push({ name: 'claims-observation', status: 'warn', detail: claimWarnings[0]! });
    } else {
      checks.push({ name: 'claims-observation', status: 'pass' });
    }

    // 检查 4：closure-words（收口词行合规与缺席核对）
    const closureWarnings: string[] = [];
    for (const { entry, hasClosureWordViolation } of parsedClosure) {
      if (hasClosureWordViolation) {
        closureWarnings.push(entry.reason ?? `收口词行「${entry.claim}」不合规，已按 open_proof_gap 计`);
      } else if (entry.valid && entry.status === 'open_proof_gap') {
        closureWarnings.push(`收口明示证据缺口：${entry.claim}`);
      }
    }
    if (evasiveSkipDetected) {
      closureWarnings.push('末条回复含疑似跳过措辞，请使用独立行 open_proof_gap 明确标注缺口');
    }

    if (closure.length === 0 && closureWarnings.length === 0) {
      if (input.instructionInjected) {
        const message = '已注入收口指令，但末条回复缺少独立行收口声明';
        checks.push({ name: 'closure-words', status: 'warn', detail: message });
        gaps.push({ check: 'closure-words', severity: 'warn', message });
      } else {
        const message = '未注入收口指令，末条回复未含收口声明';
        checks.push({ name: 'closure-words', status: 'info', detail: message });
        gaps.push({ check: 'closure-words', severity: 'info', message });
      }
    } else if (closureWarnings.length > 0) {
      for (const message of closureWarnings) {
        gaps.push({ check: 'closure-words', severity: 'warn', message });
      }
      checks.push({ name: 'closure-words', status: 'warn', detail: closureWarnings[0]! });
    } else if (closure.some((entry) => !entry.valid)) {
      checks.push({
        name: 'closure-words',
        status: 'warn',
        detail: '存在证据核验未通过的收口主张，已降计为 open_proof_gap',
      });
    } else {
      checks.push({ name: 'closure-words', status: 'pass' });
    }

    // 检查 5：goal-open（活跃目标未完成项核对）
    if (openGoals.length > 0) {
      const preview = openGoals
        .slice(0, 3)
        .map((item) => item.content)
        .join('、');
      const suffix = openGoals.length > 3 ? ` 等 ${openGoals.length} 项` : '';
      const message = `活跃目标尚有 ${openGoals.length} 项未完成：${preview}${suffix}`;
      checks.push({ name: 'goal-open', status: 'warn', detail: message });
      gaps.push({ check: 'goal-open', severity: 'warn', message });
    } else {
      checks.push({ name: 'goal-open', status: 'pass' });
    }

    return {
      enabled: true,
      instructionInjected: input.instructionInjected,
      checks,
      inFlightJobs,
      undelivered,
      closure,
      gaps,
    };
  } catch (err) {
    // 铁律：gate 自身异常绝不抛出、绝不改判 failed，只写 error 字段
    const message = err instanceof Error ? err.message : String(err);
    return {
      enabled: true,
      instructionInjected: input.instructionInjected,
      checks: [],
      inFlightJobs: [],
      undelivered: [],
      closure: [],
      gaps: [],
      error: message,
    };
  }
}
