/**
 * conversation/plan-mode —— 计划准入态（plan/mode）核心状态机、文件域存储与启动对账
 * （2026-12-11 三支柱规范先行③B 批；机制真源 03 §10.5 ③B 批注、04 §9 ⑧、05 §1.1/§4/§9）。
 *
 * 定位（三层分层）：
 *  - 本件 = **执行前写门**（四态 Inactive / Pending / Active / ExitPending，真源 = fold(events)
 *    的 `plan/mode` 事件，无独立配置存储）；
 *  - 与 core:goal 计划态（跨轮完成门）、todo 视图（进度呈现）三层分立，互不替代、不共用状态。
 *  - 与 sandbox 档、approval-policy 三轴正交（YOLO 与各审批档均不豁免未批准计划写门）。
 *
 * 存储布局（05 §9 非库文件域——零新表、不占迁移号）：
 *  - `<dataDir>/sessions/<sessionId>/plan.md`：canonical 计划文件（宿主按 sessionId 派生，
 *    调用方不可传路径、路径不进 `plan/mode` 载荷；0600 权限 + 同目录 `.plan.<hex>.tmp` 原子 rename）；
 *  - `<dataDir>/sessions/<sessionId>/plan-blobs/<sha256>`：内容寻址不可变快照 blob（0600 权限 +
 *    `.blob.<hex>.tmp` 原子 rename；`sha256` 为原始 UTF-8 字节 SHA-256，不做换行归一）。
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BaseError, type SessionEvent, type ToolDefinition } from '../contracts/index.js';
import { EVENT_BUDGET_BYTES, escapedBytes, splitCharCounts, type SessionLog } from '../session/index.js';
import { appendSessionNotice } from './session-notice.js';

/* ---------------- 常量与闭集类型 ---------------- */

/** 计划准入态四值闭集（05 §1.1 `plan/mode` 载荷 `state`） */
export type PlanModeState = 'inactive' | 'pending' | 'active' | 'exit-pending';

/** 四态全列（运行时校验单源） */
export const PLAN_MODE_STATES: readonly PlanModeState[] = ['inactive', 'pending', 'active', 'exit-pending'];

/** 退出审阅问卷结局三值闭集（05 §1.1 `plan/reviewed` 载荷 `outcome`） */
export type PlanReviewOutcome = 'approve' | 'keep' | 'unknown';

/** 守门行 `gate/decision` 计划写门 reason 常量（04 §9 ⑧） */
export const PLAN_WRITE_GATE_REASON = 'plan-write-gate';

/** 宿主直构三件计划工具名（03 §10.5 ③B 批注④） */
export const ENTER_PLAN_MODE_TOOL_NAME = 'EnterPlanMode';
export const EXIT_PLAN_MODE_TOOL_NAME = 'ExitPlanMode';
export const PLAN_FILE_TOOL_NAME = 'plan_file';

/** 冻结快照与计划文件防病态字节硬上限 = 512 KiB（03 §10.5 ③B 批注⑤） */
export const PLAN_SNAPSHOT_MAX_BYTES = 512 * 1024;

/** 批准注入 `user/message` 单事件 JSON 转义体积上限（与 05 §1.2 60 KiB 预算刀同源——绝不截断破坏批准完整性） */
export const PLAN_INJECTION_EVENT_BUDGET_BYTES = EVENT_BUDGET_BYTES;

/** 计划快照 token 帽缺省值、硬下限与窗口占比系数（03 §10.5 ③B 批注⑤ / 04 §9 ⑥） */
export const PLAN_SNAPSHOT_DEFAULT_MAX_TOKENS = 12_000;
export const PLAN_SNAPSHOT_MIN_MAX_TOKENS = 2_000;
export const PLAN_SNAPSHOT_WINDOW_RATIO = 0.2;

/** 批准后实现轮注入消息 source 字面量（05 §3.1 闭集） */
export const APPROVED_PLAN_INJECTION_SOURCE = 'approved-plan-injection' as const;

/** 64 位小写十六进制 SHA-256 校验正则 */
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

/** 汉字分道 token 估算系数（与 compaction policy.HAN_CHARS_PER_TOKEN 同尺单源，避免跨模块加边） */
const PLAN_HAN_CHARS_PER_TOKEN = 0.6;

/** 运行时四态值域判定 */
export function isPlanModeState(value: unknown): value is PlanModeState {
  return typeof value === 'string' && (PLAN_MODE_STATES as readonly string[]).includes(value);
}

/* ---------------- 路径派生与安全护栏 ---------------- */

/** 校验 sessionId 为合法单路径段（非空、禁 `.`/`..`、禁斜杠与 NUL/控制字符） */
export function assertValidPlanSessionId(sessionId: string): void {
  if (sessionId.length === 0 || sessionId === '.' || sessionId === '..') {
    throw new Error(`非法会话目录标识：${JSON.stringify(sessionId)}`);
  }
  for (let i = 0; i < sessionId.length; i++) {
    const code = sessionId.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || sessionId[i] === '/' || sessionId[i] === '\\') {
      throw new Error(`非法会话目录标识：${JSON.stringify(sessionId)}`);
    }
  }
}

/** 校验 64 位小写 hex SHA-256 */
export function assertValidPlanSha256(sha256: string): void {
  if (!SHA256_HEX_RE.test(sha256)) {
    throw new Error(`非法计划快照哈希：${JSON.stringify(sha256)}`);
  }
}

/** 会话计划目录：`<dataDir>/sessions/<sessionId>` */
export function planSessionDir(dataDir: string, sessionId: string): string {
  assertValidPlanSessionId(sessionId);
  return join(dataDir, 'sessions', sessionId);
}

/** canonical 计划文件路径：`<dataDir>/sessions/<sessionId>/plan.md` */
export function canonicalPlanPath(dataDir: string, sessionId: string): string {
  return join(planSessionDir(dataDir, sessionId), 'plan.md');
}

/** 内容寻址快照目录：`<dataDir>/sessions/<sessionId>/plan-blobs` */
export function planBlobsDir(dataDir: string, sessionId: string): string {
  return join(planSessionDir(dataDir, sessionId), 'plan-blobs');
}

/** 单个不可变快照 blob 路径：`<dataDir>/sessions/<sessionId>/plan-blobs/<sha256>` */
export function planBlobPath(dataDir: string, sessionId: string, sha256: string): string {
  assertValidPlanSha256(sha256);
  return join(planBlobsDir(dataDir, sessionId), sha256);
}

/** 计算原始字节的 64 位小写 hex SHA-256（不做换行归一或编码转换） */
export function sha256HexOfBytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/* ---------------- Token 估算与快照帽 ---------------- */

/** 由双道字符计数估算 token（单源复用——与 compaction estimateTokensOf 同尺：ceil(汉字 × 0.6 + 其余 / 4)） */
export function estimatePlanTokensFromCounts(counts: { readonly han: number; readonly other: number }): number {
  return Math.ceil(counts.han * PLAN_HAN_CHARS_PER_TOKEN + counts.other / 4);
}

/** 计划文本估算 token（与 compaction estimateTokensOf 同尺：ceil(汉字 × 0.6 + 其余 / 4)） */
export function estimatePlanSnapshotTokens(text: string): number {
  return estimatePlanTokensFromCounts(splitCharCounts(text));
}

/** 计划正文 JSON 转义体积是否超过 05 §1.2 单事件 60 KiB 预算刀（超则 ExitPlanMode 拒冻不截断，保批准字节 === 注入字节） */
export function planTextExceedsEventBudget(text: string): boolean {
  return escapedBytes(text) > PLAN_INJECTION_EVENT_BUDGET_BYTES;
}

/** 生效计划快照 token 帽：`min(planSnapshotMaxTokens, floor(0.20 × effectiveWindow))`（03 §10.5 ③B 批注⑤） */
export function effectivePlanSnapshotMaxTokens(
  effectiveWindow: number,
  configuredMaxTokens: number = PLAN_SNAPSHOT_DEFAULT_MAX_TOKENS,
): number {
  const safeConfig =
    typeof configuredMaxTokens === 'number' && Number.isFinite(configuredMaxTokens)
      ? configuredMaxTokens
      : PLAN_SNAPSHOT_DEFAULT_MAX_TOKENS;
  const clampedConfig = Math.max(PLAN_SNAPSHOT_MIN_MAX_TOKENS, Math.floor(safeConfig));
  const safeWindow =
    typeof effectiveWindow === 'number' && Number.isFinite(effectiveWindow) && effectiveWindow > 0
      ? effectiveWindow
      : 0;
  const windowCap = Math.max(1, Math.floor(safeWindow * PLAN_SNAPSHOT_WINDOW_RATIO));
  return Math.min(clampedConfig, windowCap);
}

/* ---------------- 文件域读写（0600 + 同目录临时文件原子 rename） ---------------- */

/** canonical 计划文件是否存在且为常规文件 */
export function planFileExists(dataDir: string, sessionId: string): boolean {
  const target = canonicalPlanPath(dataDir, sessionId);
  if (!existsSync(target)) return false;
  try {
    return statSync(target).isFile();
  } catch {
    return false;
  }
}

/** 读取 canonical 计划文件原始字节（不存在返回 null） */
export function readPlanFileBytes(dataDir: string, sessionId: string): Buffer | null {
  const target = canonicalPlanPath(dataDir, sessionId);
  if (!existsSync(target)) return null;
  try {
    if (!statSync(target).isFile()) return null;
    return readFileSync(target);
  } catch {
    return null;
  }
}

/** 原子写入 canonical 计划文件（0700 目录、`.plan.<hex>.tmp` 0600 + rename；超 512 KiB 拒） */
export function writePlanFileAtomic(
  dataDir: string,
  sessionId: string,
  content: string,
): { readonly path: string; readonly bytes: number; readonly sha256: string } {
  const buf = Buffer.from(content, 'utf8');
  if (buf.byteLength > PLAN_SNAPSHOT_MAX_BYTES) {
    throw new BaseError(
      'PLAN_SNAPSHOT_TOO_LARGE',
      `计划文件字节数（${buf.byteLength}）超过硬上限 ${PLAN_SNAPSHOT_MAX_BYTES} 字节（512 KiB）——请精简计划内容后重试`,
    );
  }
  const dir = planSessionDir(dataDir, sessionId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = canonicalPlanPath(dataDir, sessionId);
  const tmp = join(dir, `.plan.${randomBytes(8).toString('hex')}.tmp`);
  writeFileSync(tmp, buf, { mode: 0o600, flag: 'wx' });
  try {
    renameSync(tmp, target);
  } catch (err) {
    try {
      rmSync(tmp, { force: true });
    } catch {
      // 清理失败不遮蔽原始 rename 错误
    }
    throw err;
  }
  return { path: target, bytes: buf.byteLength, sha256: sha256HexOfBytes(buf) };
}

/**
 * 写入不可变内容寻址快照 blob（`<dataDir>/sessions/<sessionId>/plan-blobs/<sha256>`）：
 *  - `sha256` 按原始字节计算，不做换行归一或编码转换；
 *  - 同内容已存在且实算哈希一致则幂等复用不覆写；若盘上文件损坏/篡改则原子覆写自愈；
 *  - 超 512 KiB 硬上限拒 `PLAN_SNAPSHOT_TOO_LARGE`。
 */
export function writePlanBlobImmutable(
  dataDir: string,
  sessionId: string,
  bytes: Buffer,
): { readonly sha256: string; readonly bytes: number; readonly path: string } {
  if (bytes.byteLength > PLAN_SNAPSHOT_MAX_BYTES) {
    throw new BaseError(
      'PLAN_SNAPSHOT_TOO_LARGE',
      `计划快照字节数（${bytes.byteLength}）超过硬上限 ${PLAN_SNAPSHOT_MAX_BYTES} 字节（512 KiB）——请精简计划内容后重试`,
    );
  }
  const sha256 = sha256HexOfBytes(bytes);
  const dir = planBlobsDir(dataDir, sessionId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = planBlobPath(dataDir, sessionId, sha256);
  if (existsSync(target)) {
    try {
      const existing = readFileSync(target);
      if (sha256HexOfBytes(existing) === sha256) {
        return { sha256, bytes: bytes.byteLength, path: target };
      }
    } catch {
      // 读失败则下方原子覆写自愈
    }
  }
  const tmp = join(dir, `.blob.${randomBytes(8).toString('hex')}.tmp`);
  writeFileSync(tmp, bytes, { mode: 0o600, flag: 'wx' });
  try {
    renameSync(tmp, target);
  } catch (err) {
    try {
      rmSync(tmp, { force: true });
    } catch {
      // 清理失败不遮蔽原始 rename 错误
    }
    throw err;
  }
  return { sha256, bytes: bytes.byteLength, path: target };
}

/** 读取并核验不可变快照 blob 原始字节（缺失或哈希不匹配返 null） */
export function readPlanBlobBytes(
  dataDir: string,
  sessionId: string,
  sha256: string,
  warn?: (message: string) => void,
): Buffer | null {
  if (!SHA256_HEX_RE.test(sha256)) return null;
  const target = planBlobPath(dataDir, sessionId, sha256);
  if (!existsSync(target)) return null;
  try {
    if (!statSync(target).isFile()) return null;
    const raw = readFileSync(target);
    if (sha256HexOfBytes(raw) !== sha256) {
      warn?.(`[PLAN_SNAPSHOT_MISSING] 会话 ${sessionId} 快照 blob ${sha256} 哈希校验失配——视为缺失`);
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

/** 清理会话计划目录（`<dataDir>/sessions/<sessionId>/` 整目录随删） */
export function removePlanSessionDir(dataDir: string, sessionId: string): void {
  const dir = planSessionDir(dataDir, sessionId);
  rmSync(dir, { recursive: true, force: true });
}

/* ---------------- 事件流 fold 与种子边界读面 ---------------- */

/**
 * 折叠会话级计划准入态（05 §1.1 `plan/mode` 真源——全量正扫、末条胜出；缺席 = `'inactive'`）。
 * 遇非法 state 词抛错（fail-closed：执法位读失败拒执行，不静默放行写门）。
 */
export function foldPlanMode(events: readonly SessionEvent[]): PlanModeState {
  let current: PlanModeState = 'inactive';
  for (const event of events) {
    if (event.type !== 'plan/mode') continue;
    const data = event.data as { state?: unknown } | null;
    const raw = data !== null && typeof data === 'object' ? data.state : undefined;
    if (!isPlanModeState(raw)) {
      throw new Error(`plan/mode 事件 seq#${event.seq} 含非法状态值：${String(raw)}`);
    }
    current = raw;
  }
  return current;
}

/** 安全折叠（呈现/诊断用；坏词 fail-closed 回落 `'active'` 以维持写门警示不崩溃） */
export function safeFoldPlanMode(events: readonly SessionEvent[]): PlanModeState {
  try {
    return foldPlanMode(events);
  } catch {
    return 'active';
  }
}

/** 最近一次 fork / 导入种子边界 seq（无种子返回 -1——05 §4 第 5 条） */
export function lastSeedBoundarySeq(events: readonly SessionEvent[], seedLength?: number): number {
  let endSeedSeq = -1;
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i]!.type === 'session/end-seed') {
      endSeedSeq = events[i]!.seq;
      break;
    }
  }
  const importBoundary = seedLength !== undefined && seedLength > 0 ? seedLength - 1 : -1;
  return Math.max(endSeedSeq, importBoundary);
}

/** 种子边界之后末条 `plan/frozen-snapshot` 记录（无则 undefined） */
export function lastFrozenSnapshotAfterSeed(
  events: readonly SessionEvent[],
  seedBoundarySeq: number,
): { readonly seq: number; readonly sha256: string; readonly bytes: number } | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    if (event.seq <= seedBoundarySeq) break;
    if (event.type !== 'plan/frozen-snapshot') continue;
    const data = event.data as { sha256?: unknown; bytes?: unknown } | null;
    if (
      data !== null &&
      typeof data === 'object' &&
      typeof data.sha256 === 'string' &&
      SHA256_HEX_RE.test(data.sha256) &&
      typeof data.bytes === 'number' &&
      Number.isInteger(data.bytes) &&
      data.bytes >= 0
    ) {
      return { seq: event.seq, sha256: data.sha256, bytes: data.bytes };
    }
  }
  return undefined;
}

/** 种子边界之后末条 `plan/approved` 记录（无则 undefined） */
export function lastPlanApprovedAfterSeed(
  events: readonly SessionEvent[],
  seedBoundarySeq: number,
): { readonly seq: number; readonly sha256: string } | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    if (event.seq <= seedBoundarySeq) break;
    if (event.type !== 'plan/approved') continue;
    const data = event.data as { sha256?: unknown } | null;
    if (
      data !== null &&
      typeof data === 'object' &&
      typeof data.sha256 === 'string' &&
      SHA256_HEX_RE.test(data.sha256)
    ) {
      return { seq: event.seq, sha256: data.sha256 };
    }
  }
  return undefined;
}

/** 批准注入消息的幂等去重键（03 §10.5 ③B 批注⑥ / 05 §4 第 4 条） */
export function planApprovalDedupeKey(approvedSeq: number): string {
  return `plan-approved:${approvedSeq}`;
}

/** 定向扫描日志中是否已存在对应批准序号的注入 user/message */
export function hasApprovedPlanInjection(events: readonly SessionEvent[], approvedSeq: number): boolean {
  const key = planApprovalDedupeKey(approvedSeq);
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    if (event.seq <= approvedSeq) break;
    if (event.type !== 'user/message') continue;
    const data = event.data as { dedupeKey?: unknown } | null;
    if (data !== null && typeof data === 'object' && data.dedupeKey === key) return true;
  }
  return false;
}

/* ---------------- 写门评估器（插入 04 §9 评估序 (2) 后、(3) 前） ---------------- */

/** 计划写门裁决产物 */
export type PlanWriteGateOutcome =
  | { readonly action: 'exempt'; readonly allowReason: typeof PLAN_WRITE_GATE_REASON }
  | {
      readonly action: 'block';
      readonly code: 'PLAN_MODE_WRITE_BLOCKED' | 'PLAN_FILE_MISSING';
      readonly reason: string;
    };

/**
 * 计划准入态写门评估（03 §10.5 ③B 批注③④ / 04 §9 ⑧）：
 *  - 计划专用工具 `plan_file`：按工具 id 白名单豁免写门且不入审批队列（审计仍落 `gate/decision`
 *    `reason: 'plan-write-gate'`，effect 保持 `'write'`）；
 *  - Inactive 态：写门不干预（返 undefined，走常规守门序）；
 *  - 非 Inactive 三态（Pending / Active / ExitPending）：
 *    - `effect === 'read'` → 放行（返 undefined）；
 *    - `effect === 'write' | 'exec'` 或未申报 effect（按 `exec` fail-closed）→ 硬拒：
 *      - Active 且 canonical `plan.md` 缺失 → 报 `PLAN_FILE_MISSING`（写门维持，唯一出口 `/plan off`）；
 *      - 其余 → 报 `PLAN_MODE_WRITE_BLOCKED`，回执自带 canonical 计划文件路径与改道或 ExitPlanMode 指引。
 */
export function evaluatePlanWriteGate(input: {
  readonly log: SessionLog;
  readonly dataDir: string;
  readonly tool: ToolDefinition;
  readonly sessionId?: string;
}): PlanWriteGateOutcome | undefined {
  // 计划专用工具白名单豁免写门且不入审批队列（宿主封闭直构件，无路径参数）
  if (input.tool.name === PLAN_FILE_TOOL_NAME) {
    return { action: 'exempt', allowReason: PLAN_WRITE_GATE_REASON };
  }
  const state = foldPlanMode(input.log.events());
  if (state === 'inactive') return undefined;
  // 读工具放行；write / exec 及未申报 effect（按 exec 处理，fail-closed）一律拦截
  const effectiveEffect = input.tool.effect ?? 'exec';
  if (effectiveEffect === 'read') return undefined;
  const sid = input.sessionId ?? input.log.sessionId;
  const planPath = canonicalPlanPath(input.dataDir, sid);
  if (state === 'active' && !planFileExists(input.dataDir, sid)) {
    return {
      action: 'block',
      code: 'PLAN_FILE_MISSING',
      reason: `[PLAN_FILE_MISSING] ${PLAN_WRITE_GATE_REASON}：当前会话处于 Active 计划态但计划文件缺失（${planPath}）——写门维持锁定；请人工执行 /plan off 放弃当前计划后恢复写入。`,
    };
  }
  return {
    action: 'block',
    code: 'PLAN_MODE_WRITE_BLOCKED',
    reason: `[PLAN_MODE_WRITE_BLOCKED] ${PLAN_WRITE_GATE_REASON}：当前会话处于计划准入态（${state}），禁止执行 ${input.tool.name}（effect=${effectiveEffect}）。请改用 ${PLAN_FILE_TOOL_NAME} 写入计划文件 ${planPath}，或调用 ${EXIT_PLAN_MODE_TOOL_NAME} 请求用户批准后再执行修改。`,
  };
}

/* ---------------- 启动收敛与批准半组对账（05 §4 / 03 §10.5 ⑧） ---------------- */

/** 启动对账结果 */
export interface PlanReconcileResult {
  /** 收敛后的最终计划准入态 */
  readonly state: PlanModeState;
  /** 若处于故障态则给出对应错误码 */
  readonly fault?: 'PLAN_FILE_MISSING' | 'PLAN_SNAPSHOT_MISSING';
  /** ExitPending 且冻结快照 blob 在场时为 true——宿主据此在有问卷后端时重放批准问卷 */
  readonly needsReviewReplay: boolean;
  /** ExitPending 需重放问卷时绑定的快照哈希 */
  readonly snapshotSha256?: string;
  /** 本次对账是否补写了 `plan/mode` 或注入消息 */
  readonly reconciled: boolean;
  /** 本次对账是否追加了故障告警 `session/notice`（仅在写出了新 notice 时置 true，供宿主及时 flush） */
  readonly wroteNotice?: boolean;
}

/** 批准所在 turn 闭合前同轮可合法出现的零投影工具审计与收尾事件（不构成新对话推进） */
const SAME_TURN_TAIL_EVENTS = new Set([
  'tool/result',
  'turn/end',
  'gate/decision',
  'approval/asked',
  'approval/decided',
  'llm/usage',
  'compaction/skip',
]);

/**
 * 判定 `plan/approved` 之后的事件是否仍属「日志末段批准半组」（05 §4 引言与第 5 条）：
 *  - 允许出现于末段崩溃半组内的事件仅限：
 *    1) 至多 1 条 `plan/mode{state:'inactive'}`（批准事务自身第 3 步），且不得晚于同轮
 *       `PLAN_SNAPSHOT_MISSING` / `PLAN_SNAPSHOT_TOO_LARGE` 故障通知（若晚于故障通知则属人工 `/plan off` 退出）；
 *    2) 批准所在 `ExitPlanMode` turn 收尾或同批兄弟工具产生的零投影闭合/审计事件
 *       （`tool/result`、`turn/end`、`gate/decision`、`approval/*`、`llm/usage`、`compaction/skip`）；
 *    3) 本批准键的注入消息 `user/message`（`dedupeKey === planApprovalDedupeKey(approvedSeq)`）；
 *    4) 重开时发出的 `session/notice`。
 *  - 凡出现其余任意事件（新对话 `turn/start`、非本键 `user/message`、`assistant/message`、`tool/call`、
 *    重进非 `inactive` 计划态、`plan/frozen-snapshot` / `plan/reviewed` / `plan/approved`、或故障通知后的
 *    `/plan off` `plan/mode{inactive}`）→ 已非日志末段半组，阶段 1 对账直接跳过。
 */
function isTailApprovalHalfGroup(eventsAfterApproved: readonly SessionEvent[], approvedSeq: number): boolean {
  const dedupeKey = planApprovalDedupeKey(approvedSeq);
  let inactiveModeCount = 0;
  let sawFaultNotice = false;
  for (const event of eventsAfterApproved) {
    if (event.type === 'plan/mode') {
      const state = (event.data as { state?: unknown } | null)?.state;
      if (state !== 'inactive') return false;
      if (sawFaultNotice) return false;
      inactiveModeCount += 1;
      if (inactiveModeCount > 1) return false;
      continue;
    }
    if (SAME_TURN_TAIL_EVENTS.has(event.type)) {
      continue;
    }
    if (event.type === 'user/message') {
      const key = (event.data as { dedupeKey?: unknown } | null)?.dedupeKey;
      if (key === dedupeKey) continue;
      return false;
    }
    if (event.type === 'session/notice') {
      const text = (event.data as { text?: unknown } | null)?.text;
      if (
        typeof text === 'string' &&
        (text.includes('PLAN_SNAPSHOT_MISSING') || text.includes('PLAN_SNAPSHOT_TOO_LARGE'))
      ) {
        sawFaultNotice = true;
      }
      continue;
    }
    return false;
  }
  return true;
}

/**
 * 重启/重开会话时的计划准入态对账与启动收敛（05 §4「计划批准半组对账入口」5 条 +
 * 03 §10.5 ③B 批注⑧「生命周期与启动收敛」）：
 *  1. 批准半组对账（只认最近种子边界之后、且位于日志末段的 `plan/approved`）：
 *     - 仅有 `plan/reviewed{outcome:'approve'}` 而缺 `plan/approved` → 按未批准收形（留 ExitPending 重放问卷）；
 *     - `plan/approved` 在场先核 blob：blob 缺失/损坏 → 报 `PLAN_SNAPSHOT_MISSING`，**不补 mode、不补投**；
 *     - blob 在场：缺 `plan/mode{state:'inactive'}` 则补 append；缺同 `dedupeKey` 注入消息则补投恰一次；
 *  2. 活文件存在性校正与 ExitPending 快照核验：
 *     - `pending` 无文件 → 追加 `plan/mode{state:'inactive'}`；有文件 → 维持 `pending`；
 *     - `active` 无文件 → 维持 `active` + `PLAN_FILE_MISSING` 故障态（绝不静默翻 Inactive）；
 *     - `exit-pending` 快照或 blob 缺失 → fail-closed 留 `exit-pending` + `PLAN_SNAPSHOT_MISSING`；
 *     - `exit-pending` 快照 blob 在场 → 留 `exit-pending`、`needsReviewReplay: true`。
 */
export function reconcilePlanOnOpen(input: {
  readonly log: SessionLog;
  readonly dataDir: string;
  readonly seedLength?: number;
  readonly warn?: (message: string) => void;
}): PlanReconcileResult {
  const { log, dataDir, warn } = input;
  const sessionId = log.sessionId;
  const events = log.events();
  const seedBoundary = lastSeedBoundarySeq(events, input.seedLength ?? log.lineage?.seedLength);
  let reconciled = false;

  // ── 阶段 1：计划批准半组对账（05 §4 第 1–5 条） ──
  const approved = lastPlanApprovedAfterSeed(events, seedBoundary);
  if (approved !== undefined) {
    const eventsAfterApproved = events.filter((e) => e.seq > approved.seq);
    if (isTailApprovalHalfGroup(eventsAfterApproved, approved.seq)) {
      const hasInactiveAfter = eventsAfterApproved.some(
        (e) => e.type === 'plan/mode' && (e.data as { state?: unknown } | null)?.state === 'inactive',
      );
      const hasInjection = hasApprovedPlanInjection(events, approved.seq);
      if (!hasInactiveAfter || !hasInjection) {
        // 第 2 条：blob 先核——缺失即报 PLAN_SNAPSHOT_MISSING，不补 mode、不补投
        const blobBytes = readPlanBlobBytes(dataDir, sessionId, approved.sha256, warn);
        if (blobBytes === null) {
          const curState = safeFoldPlanMode(log.events());
          const msg =
            `[PLAN_SNAPSHOT_MISSING] 会话 ${sessionId} 已批准计划快照（sha256=${approved.sha256}）缺失或损坏——` +
            (curState === 'exit-pending'
              ? '写门维持锁定在 ExitPending，请执行 /plan off 退出后重新规划。'
              : '退出态已落盘无法回滚、未补投计划正文，请通过 /plan 重新规划或人工核对。');
          warn?.(msg);
          const alreadyNoticed = eventsAfterApproved.some((e) => {
            if (e.type !== 'session/notice') return false;
            const text = (e.data as { text?: unknown } | null)?.text;
            return typeof text === 'string' && text.includes('PLAN_SNAPSHOT_MISSING') && text.includes(approved.sha256);
          });
          if (!alreadyNoticed) {
            appendSessionNotice(log, 'warn', msg);
          }
          return {
            state: curState,
            fault: 'PLAN_SNAPSHOT_MISSING',
            needsReviewReplay: false,
            reconciled,
            ...(!alreadyNoticed ? { wroteNotice: true } : {}),
          };
        }
        const planText = blobBytes.toString('utf8');
        if (planTextExceedsEventBudget(planText)) {
          // 纵深防线：绝不让单事件 60 KiB 预算刀静默截断破坏「批准字节 === 注入字节」
          const curState = safeFoldPlanMode(log.events());
          const msg =
            `[PLAN_SNAPSHOT_TOO_LARGE] 会话 ${sessionId} 已批准计划快照（sha256=${approved.sha256}）` +
            `JSON 序列化体积超过单事件预算上限（${PLAN_INJECTION_EVENT_BUDGET_BYTES} 字节），拒绝截断补投；` +
            '请通过 /plan off 退出并精简计划后重新规划。';
          warn?.(msg);
          const alreadyNoticed = eventsAfterApproved.some((e) => {
            if (e.type !== 'session/notice') return false;
            const text = (e.data as { text?: unknown } | null)?.text;
            return (
              typeof text === 'string' && text.includes('PLAN_SNAPSHOT_TOO_LARGE') && text.includes(approved.sha256)
            );
          });
          if (!alreadyNoticed) {
            appendSessionNotice(log, 'warn', msg);
          }
          return {
            state: curState,
            needsReviewReplay: false,
            reconciled,
            ...(!alreadyNoticed ? { wroteNotice: true } : {}),
          };
        }
        // 第 3 条：blob 在场而 plan/mode{inactive} 缺 → 补 append
        if (!hasInactiveAfter) {
          log.append('plan/mode', { state: 'inactive' });
          reconciled = true;
        }
        // 第 4 条：注入消息按同 dedupeKey 缺则补投恰一次
        if (!hasInjection) {
          log.append('user/message', {
            content: planText,
            source: APPROVED_PLAN_INJECTION_SOURCE,
            dedupeKey: planApprovalDedupeKey(approved.seq),
          });
          reconciled = true;
        }
      }
    }
  }

  // ── 阶段 2：活计划文件存在性校正与 ExitPending 快照核验（03 §10.5 ⑧） ──
  const state = safeFoldPlanMode(log.events());
  if (state === 'inactive') {
    return { state: 'inactive', needsReviewReplay: false, reconciled };
  }
  if (state === 'pending') {
    if (!planFileExists(dataDir, sessionId)) {
      log.append('plan/mode', { state: 'inactive' });
      return { state: 'inactive', needsReviewReplay: false, reconciled: true };
    }
    return { state: 'pending', needsReviewReplay: false, reconciled };
  }
  if (state === 'active') {
    if (!planFileExists(dataDir, sessionId)) {
      const msg = `[PLAN_FILE_MISSING] 会话 ${sessionId} 处于 Active 计划态但计划文件缺失（${canonicalPlanPath(dataDir, sessionId)}）——写门维持锁定，唯一出口 /plan off。`;
      warn?.(msg);
      return { state: 'active', fault: 'PLAN_FILE_MISSING', needsReviewReplay: false, reconciled };
    }
    return { state: 'active', needsReviewReplay: false, reconciled };
  }
  // state === 'exit-pending'
  const frozen = lastFrozenSnapshotAfterSeed(log.events(), seedBoundary);
  if (frozen === undefined || readPlanBlobBytes(dataDir, sessionId, frozen.sha256, warn) === null) {
    const msg = `[PLAN_SNAPSHOT_MISSING] 会话 ${sessionId} 处于 ExitPending 但冻结快照 blob 缺失或损坏——写门维持锁定，问卷与注入均不可用，可执行 /plan off 退出。`;
    warn?.(msg);
    return { state: 'exit-pending', fault: 'PLAN_SNAPSHOT_MISSING', needsReviewReplay: false, reconciled };
  }
  return {
    state: 'exit-pending',
    needsReviewReplay: true,
    snapshotSha256: frozen.sha256,
    reconciled,
  };
}

/** 记一条非法迁移 / 拒因 warn 级 session/notice（零新事件——03 §10.5 ③B 批注②） */
export function appendPlanWarnNotice(log: SessionLog, message: string): void {
  appendSessionNotice(log, 'warn', message);
}
