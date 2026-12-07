/**
 * conversation 件档位切换面——审批策略半边（2026-12-05 YOLO 模式对与会话级审批
 * 策略规范先行批 Stage 1——05 §1.1 `session/approval-policy` 入表行的兑现；
 * 档位族第四员，与 `sandbox/mode`〔session-mode.ts〕、`session/thinking-level`
 * 〔thinking-level.ts〕、`session/model` 同形：append 即切换、重放即恢复）。
 *
 * 三面：
 *  - **append 面** setSessionApprovalPolicy：词法校验 fail-loud 在 append **之前**
 *    ——`policy` 四值闭集外抛 APPROVAL_POLICY_INVALID（02 §5.3 APPROVAL_ 族首码，
 *    conversation/codes.ts 注册位），`source` 两值闭集外（含缺席）同抛（写入者
 *    恒写 source——坏值零入账）；合法才 append durable 事件
 *    `session/approval-policy {policy, source}`（词汇闸只查注册不查 owner 域）；
 *  - **fold 读面** foldSessionApprovalPolicy：**全量正扫、末条胜出**——任一位置
 *    坏词即抛 APPROVAL_POLICY_INVALID（非倒扫：倒扫会静默取合法尾档、违反
 *    fail-loud——THINKING_LEVEL_INVALID / SANDBOX_MODE_INVALID 同律）；无事件回落
 *    fallback。**fallback 必填** = boot 解析值（CLI 旗标 > settings.json
 *    `approvalPolicy` > 代码常量 `ask`）——调用方〔装配位取值器 / 呈现位〕显式
 *    传入，缺省误用即编译红；
 *  - **`source` 读侧**：由写入者恒写、读侧两用——(i) `lastExplicitApprovalPolicy`
 *    取「最近一条 `source: explicit` 的值」（离开 danger 的恢复规则取值位：最近
 *    一条 explicit ?? boot——模式对落码批消费）；(ii) 来源词（/permissions 与
 *    /approval status：explicit → 「本会话内切换」、mode-pair → 「随无沙箱模式
 *    切换」——呈现文案归 host，本面只给结构值 `lastSessionApprovalPolicyEntry`）。
 *    `source` 缺席或值域外按 `mode-pair` 保守读（保守向 = 不被当作显式选择恢复；
 *    不铸码——坏值只在 `policy` 位 fail-loud）。
 *
 * 处置分位（05 §1.1 该行）：执法位读失败 fail-closed 拒执行（守门行 (5′) 免问位
 * 与审批服务 never 分支每次工具调用现取——取值器抛 → 管道守门异常 block）、
 * 呈现位读失败按各位既有降级（footer 只缩模式词 / 头卡落栈基线 / `/status` 与
 * `/approval` 落命令腿通用「命令异常：」回执）——本面只提供同一个抛源。
 *
 * 生效时机（04 §9 L317 ①）：执法消费每次工具调用现取 fold 现值 ?? boot——即刻
 * 生效于后续工具调用；settings.json `approvalPolicy` 自此只是新会话的回落值。
 *
 * 单写者律（05 §1.1）：本面不注册 ctx.get 服务面——插件零写入位，宿主装配
 * （/permissions 内联形与弹层条目、R03 确认闸模式对写入）独占。各会话独立 fold
 * （子代理会话各有其日志——不继承父会话策略事件、回落各自 boot）。冷启动恢复
 * 零独立存储：resume 重放事件流 → fold 投影自然恢复。
 */
import { BaseError } from '../contracts/index.js';
import type { SessionEvent } from '../contracts/index.js';
import type { SessionLog } from '../session/index.js';
import { APPROVAL_POLICY_MODES } from '../safety/index.js';
import type { ApprovalPolicyMode } from '../safety/index.js';

/**
 * 写入来源闭集（05 §1.1 `session/approval-policy` 行 `source` 位）：
 * - `explicit`——用户经 /permissions 显式选定（弹层条目选定与内联形
 *   `--approval-policy=`）；同时是「离开 danger 的恢复规则」的恢复基线；
 * - `mode-pair`——TUI 模式对经 R03 确认闸的成对写入与离开 danger 的恢复写入
 *   （配对只在 R03 确认闸这一个入口）。
 */
export const APPROVAL_POLICY_SOURCES = ['explicit', 'mode-pair'] as const;

/** 来源值类型（闭集两值） */
export type ApprovalPolicySource = (typeof APPROVAL_POLICY_SOURCES)[number];

/** `session/approval-policy` 事件载荷形（append 面 fold 面共用） */
export interface SessionApprovalPolicyEventData {
  readonly policy: ApprovalPolicyMode;
  readonly source: ApprovalPolicySource;
}

/** fold 读面的结构值：末条合法事件的 {policy, source}（来源词呈现的数据源） */
export interface SessionApprovalPolicyEntry {
  readonly policy: ApprovalPolicyMode;
  readonly source: ApprovalPolicySource;
}

/** 事件词名（本面唯一写入的 durable 词——05 §1.1 入表行） */
const EVENT_TYPE = 'session/approval-policy';

/**
 * 三值词法判据（append 校验与 fold 共用——拼错策略必须响亮失败）。
 * 值域单源 safety APPROVAL_POLICY_MODES（ask / on-request / never）；
 * isSandboxMode / isThinkingLevel 同构先例。
 */
export function isApprovalPolicyMode(value: unknown): value is ApprovalPolicyMode {
  return typeof value === 'string' && (APPROVAL_POLICY_MODES as readonly string[]).includes(value);
}

/** 来源词法判据（append 校验用——两值闭集） */
export function isApprovalPolicySource(value: unknown): value is ApprovalPolicySource {
  return typeof value === 'string' && (APPROVAL_POLICY_SOURCES as readonly string[]).includes(value);
}

/** 坏词报文：append 面（用户给定值） */
function invalidPolicyMessage(value: unknown): string {
  return `审批策略无效：${JSON.stringify(value)}（可选值：${APPROVAL_POLICY_MODES.join(' / ')}）`;
}

/** 坏词报文：fold 面（事件载荷位） */
function invalidEventPolicyMessage(value: unknown): string {
  return `session/approval-policy 事件的审批策略无效：${JSON.stringify(value)}（可选值：${APPROVAL_POLICY_MODES.join(' / ')}）`;
}

/** 坏来源报文（append 面——写入者恒写 source） */
function invalidSourceMessage(value: unknown): string {
  return `审批策略切换来源无效：${JSON.stringify(value)}（可选值：${APPROVAL_POLICY_SOURCES.join(' / ')}）`;
}

/**
 * 单条事件 → 结构值（三个读面共用的校验 + 归一单元）：`policy` 四值闭集外
 * （含载荷非对象 / 缺位）抛 APPROVAL_POLICY_INVALID；`source` 缺席或值域外按
 * `mode-pair` 保守读（不铸码）。
 */
function entryOf(event: SessionEvent): SessionApprovalPolicyEntry {
  const data: Partial<SessionApprovalPolicyEventData> | null =
    typeof event.data === 'object' && event.data !== null
      ? (event.data as Partial<SessionApprovalPolicyEventData>)
      : null;
  const policy = data?.policy;
  // 全量正扫 fail-loud：载荷缺 policy / 非对象 / 四值闭集外一律抛——不静默跳过
  if (!isApprovalPolicyMode(policy)) {
    throw new BaseError('APPROVAL_POLICY_INVALID', invalidEventPolicyMessage(policy));
  }
  // source 读侧保守律：缺席或值域外按 mode-pair（不被当作显式选择恢复）
  const rawSource = data?.source;
  const source: ApprovalPolicySource = isApprovalPolicySource(rawSource) ? rawSource : 'mode-pair';
  return { policy, source };
}

/**
 * 折叠会话 session/approval-policy 事件序列 → 生效档（末条胜出）。
 * 全量正扫：任一位置坏词即抛 APPROVAL_POLICY_INVALID——静默跳过坏事件会沿用
 * 旧档，是 fail-open。无事件返 fallback。
 * **fallback 必填**：恒 = boot 解析值（CLI 旗标 > settings.json `approvalPolicy` >
 * 代码常量 `ask`——装配位四层解析胜者）；调用方显式传，缺省误用即编译红。
 */
export function foldSessionApprovalPolicy(
  events: readonly SessionEvent[],
  fallback: ApprovalPolicyMode,
): ApprovalPolicyMode {
  return lastSessionApprovalPolicyEntry(events)?.policy ?? fallback;
}

/**
 * 末条合法事件的 {policy, source}（fold 与来源词呈现共用的结构读面）：
 * 全量正扫校验每条事件的 `policy`（任一坏词抛 APPROVAL_POLICY_INVALID），
 * 返回末条的值；`source` 缺席或值域外按 `mode-pair` 保守读（不铸码）。
 * 无事件返 undefined（消费位回落 boot）。
 */
export function lastSessionApprovalPolicyEntry(
  events: readonly SessionEvent[],
): SessionApprovalPolicyEntry | undefined {
  let entry: SessionApprovalPolicyEntry | undefined;
  for (const event of events) {
    // 坏词抛出先于「是否本词」短路之后的任何取值——本词事件逐条过校验
    if (event.type !== EVENT_TYPE) continue;
    entry = entryOf(event);
  }
  return entry;
}

/**
 * 最近一条 `source: explicit` 事件的值（无则 undefined——消费位回落 boot 解析值）。
 * 离开 danger 的恢复规则取值位（07 §4.1 L322 本日批注 ②：「最近一条 explicit
 * 事件的值 ?? boot 解析值」）；其后 `mode-pair` 条目不改写恢复基线。同受全量正扫
 * fail-loud（坏词即抛——恢复值须先于任何 append 算出，不产生半写形）。
 */
export function lastExplicitApprovalPolicy(events: readonly SessionEvent[]): ApprovalPolicyMode | undefined {
  let found: SessionApprovalPolicyEntry | undefined;
  for (const event of events) {
    if (event.type !== EVENT_TYPE) continue;
    const entry = entryOf(event); // 坏词即抛（全量正扫律）
    if (entry.source === 'explicit') found = entry;
  }
  return found?.policy;
}

/**
 * 档位切换 append 面（单写者律：宿主装配独占——/permissions 内联形与弹层条目、
 * R03 确认闸模式对写入消费；不注册 ctx.get 服务面，插件结构性不可达）。词法
 * 校验 fail-loud 在 append **之前**——`policy` 四值闭集外抛 APPROVAL_POLICY_INVALID、
 * `source` 两值闭集外（含缺席）同抛（写入者恒写 source），坏值零入账；合法即
 * append `session/approval-policy {policy, source}` durable 事件（append 即切换、
 * 重放即恢复）。
 *
 * 生效时机：执法消费（守门行 (5′) 免问位 / 审批服务 never 分支）每次工具调用
 * 现取 fold——下一工具调用起生效；呈现消费位按各自刷新律重读。
 */
export function setSessionApprovalPolicy(
  session: SessionLog,
  policy: string,
  source: ApprovalPolicySource,
): ApprovalPolicyMode {
  // 先校验来源再校验策略（两坏并报时先点名来源——写入者律的违约形更靠前）；
  // 任一不过即抛、不触 append（零入账）
  if (!isApprovalPolicySource(source)) {
    throw new BaseError('APPROVAL_POLICY_INVALID', invalidSourceMessage(source));
  }
  if (!isApprovalPolicyMode(policy)) {
    throw new BaseError('APPROVAL_POLICY_INVALID', invalidPolicyMessage(policy));
  }
  session.append(EVENT_TYPE, { policy, source } satisfies SessionApprovalPolicyEventData);
  return policy;
}
