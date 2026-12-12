/**
 * host/plan-cmd —— `/plan` 通道命令面（③B 批，03 §10.5 ③B 批注④ / 07 §4.1 命令面登记）。
 *
 * 三形：
 *  - `/plan`（或 `/plan enter`）：用户显式进入计划准入态（门 = `planModeEntry !== 'off'`，门先于幂等判；
 *    `'off'` 拒入并记 warn 级 `session/notice`、维持 Inactive；非 Inactive 幂等回执当前态不落事件，
 *    其中处于 `ExitPending` 且无在途问卷时可按当前冻结快照重开批准问卷、不改态）；
 *  - `/plan off`：用户退出或放弃计划（任一非 Inactive 态可发起，**不吃问答后端门控**；同时撤销在途问卷并
 *    清去重账；Active 含 `PLAN_FILE_MISSING` 故障态与超帽计划直落 Inactive 不冻结；ExitPending 放弃批准
 *    不出注入；Inactive 空操作不落事件）；
 *  - `/plan status`：查询当前计划准入态与 canonical 计划文件路径（恒可读、不受任何门控）。
 */
import {
  appendPlanWarnNotice,
  canonicalPlanPath,
  foldPlanMode,
  lastFrozenSnapshotAfterSeed,
  lastSeedBoundarySeq,
  planFileExists,
  readPlanBlobBytes,
  type PlanModeState,
} from '../conversation/index.js';
import type { SessionLog } from '../session/index.js';

/** `/plan` 用法说明（通道命令注册 description 位） */
export const PLAN_USAGE =
  '用法：/plan [off|status] —— 管理当前会话计划准入态（无参进入计划模式、off 退出或放弃计划、status 查看当前状态与计划文件路径）';

/** `/plan` 命令执行依赖（薄注入，零宿主内部耦合） */
export interface PlanCommandDeps {
  readonly dataDir: string;
  readonly getEntryMode: () => 'manual' | 'off' | 'agent';
  readonly resolveFocusedLog: () => SessionLog | undefined;
  readonly notify: (message: string, level?: 'info' | 'warn' | 'error') => void;
  /** `/plan off` 退出时撤销本会话在途批准问卷并清理去重账（防旧问卷残留与同内容重进死锁） */
  readonly cancelReview?: (sessionId: string) => void;
  /** `ExitPending` 下 `/plan` 幂等回执时，若无在途问卷且后端在场则按当前冻结快照重开批准问卷（不改态） */
  readonly replayExitPendingReview?: (log: SessionLog) => void;
}

/** 四态人读短词 */
function stateLabel(state: PlanModeState): string {
  switch (state) {
    case 'inactive':
      return '未开启（inactive）';
    case 'pending':
      return '等待撰写计划（pending）';
    case 'active':
      return '计划编写中（active）';
    case 'exit-pending':
      return '等待批准（exit-pending）';
  }
}

/**
 * 执行 `/plan` 通道命令三形（handler 纯编排体，通道命令与单测共用）。
 */
export function runPlanCommand(rawArgs: string, deps: PlanCommandDeps): string {
  const tokens = rawArgs
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  const sub = tokens[0]?.toLowerCase();
  if (tokens.length > 1 || (sub !== undefined && sub !== 'enter' && sub !== 'off' && sub !== 'status')) {
    const msg = `参数无效：${PLAN_USAGE}`;
    deps.notify(msg, 'warn');
    return msg;
  }

  const log = deps.resolveFocusedLog();
  if (log === undefined) {
    const msg = '当前没有活动会话，无法执行 /plan 命令。';
    deps.notify(msg, 'warn');
    return msg;
  }

  const sid = log.sessionId;
  const planPath = canonicalPlanPath(deps.dataDir, sid);
  let state: PlanModeState;
  try {
    state = foldPlanMode(log.events());
  } catch (err) {
    const msg = `计划模式状态异常（${err instanceof Error ? err.message : String(err)}）：日志中存在损坏的 plan/mode 事件，写门维持 fail-closed 锁定。`;
    deps.notify(msg, 'warn');
    return msg;
  }

  // ── /plan status（恒可读，不受任何门控） ──
  if (sub === 'status') {
    const details: string[] = [`计划模式状态：${stateLabel(state)}`, `计划文件：${planPath}`];
    if (state === 'active' && !planFileExists(deps.dataDir, sid)) {
      details.push('故障：PLAN_FILE_MISSING（计划文件缺失，写门维持锁定，请执行 /plan off 退出）');
    } else if (state === 'exit-pending') {
      const seedBoundary = lastSeedBoundarySeq(log.events(), log.lineage?.seedLength);
      const frozen = lastFrozenSnapshotAfterSeed(log.events(), seedBoundary);
      if (frozen === undefined || readPlanBlobBytes(deps.dataDir, sid, frozen.sha256) === null) {
        details.push('故障：PLAN_SNAPSHOT_MISSING（冻结快照缺失，写门维持锁定，请执行 /plan off 退出）');
      } else {
        details.push(`冻结快照：${frozen.sha256.slice(0, 12)}（${frozen.bytes} 字节）`);
      }
    }
    const msg = details.join('；');
    deps.notify(msg, 'info');
    return msg;
  }

  // ── /plan off（不吃问答后端门控；Active 含故障态与超帽计划直落 Inactive 不冻结） ──
  if (sub === 'off') {
    if (state === 'inactive') {
      // 防御性清理可能残留的在途审阅句柄
      deps.cancelReview?.(sid);
      const msg = '当前未处于计划模式（inactive），无需退出。';
      deps.notify(msg, 'info');
      return msg;
    }
    // 先落 Inactive 再撤销在途问卷（确保被撤销的问卷读到 Inactive 而不落 reviewed/active）
    log.append('plan/mode', { state: 'inactive' });
    deps.cancelReview?.(sid);
    const msg = `已退出计划模式（${state} → inactive），已恢复写入与执行权限。`;
    deps.notify(msg, 'info');
    return msg;
  }

  // ── /plan 或 /plan enter（门先于幂等判：仅受 planModeEntry !== 'off' 门控） ──
  if (deps.getEntryMode() === 'off') {
    const msg = '计划模式已在配置中关闭（planModeEntry="off"），无法进入。';
    appendPlanWarnNotice(log, msg);
    deps.notify(msg, 'warn');
    return msg;
  }
  if (state !== 'inactive') {
    // 幂等：非 Inactive 态回执当前态与路径、不落事件；ExitPending 且无在途问卷时按当前快照重开审阅问卷
    if (state === 'exit-pending') {
      deps.replayExitPendingReview?.(log);
    }
    const msg = `当前已在计划模式中（${stateLabel(state)}），计划文件：${planPath}。`;
    deps.notify(msg, 'info');
    return msg;
  }
  log.append('plan/mode', { state: 'pending' });
  const msg = `已进入计划模式（pending）：写入与执行工具已锁定，计划文件：${planPath}（退出请用 /plan off）。`;
  deps.notify(msg, 'info');
  return msg;
}
