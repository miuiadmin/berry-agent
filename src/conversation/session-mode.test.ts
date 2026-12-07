/**
 * /sandbox 会话沙箱档位切换 append + fold 测试（2026-09-17 会话档位切换面批
 * F2——立项档测试计划 sandbox 半边；05 §1.1 `sandbox/mode` 行「写入者 =
 * conversation 件档位切换面」的兑现）。
 *
 * 纪律：纯逻辑层（SessionLog 真实现——组合根口径）；fold 复用 safety
 * resolveEffectiveMode（零新 fold 实现的裁决锁——本测同时锁「预过滤 +
 * 显式 fallback」装配契约）。
 *
 * 覆盖锁（修前必红）：
 *  - 选定 → durable 事件 append（词 sandbox/mode + 载荷 {mode}）；
 *  - append 坏词 fail-loud（SANDBOX_MODE_INVALID——三档词表外不入账）；
 *  - fold 尾值胜 + **fallback 恒 = 显式传入 boot 解析值**（M2：settings 显式
 *    danger 属用户显式授权——不是「非 danger」；resolveEffectiveMode 形参
 *    缺省 workspace-write，装配显式传 boot 防缺省误用）；
 *  - fold 坏词 fail-loud（任一位置坏词抛 SANDBOX_MODE_INVALID——全量正扫）；
 *  - resume 重放恢复（事件前缀 seed 形）+ fork 双向隔离。
 *  - 模式对（2026-12-07 YOLO 模式对 Stage 2b-②——07 §4.1 L322 本日批注 ② +
 *    08 篇 L333 `session/setSandboxMode` 配对位）：见文末「模式对」describe。
 */
import { describe, expect, it } from 'vitest';
import { BaseError } from '../contracts/index.js';
import { SessionLog, forkPrefix } from '../session/index.js';
import type { ApprovalPolicyMode, SandboxMode } from '../safety/index.js';
import { foldSessionApprovalPolicy, lastSessionApprovalPolicyEntry } from './session-approval-policy.js';
import type { SessionModeBaseline } from './session-mode.js';
import { foldSessionSandboxMode, MODE_PAIR_APPROVAL_POLICY, setSessionMode } from './session-mode.js';

/** 抓错误码（thinking-level.test 同款——BaseError 码位断言形） */
function catchCode(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof BaseError ? e.code : `非 BaseError：${String(e)}`;
  }
  return undefined;
}

/** 会话基线夹具（两轴 boot 解析值——fold 缺席时的回落值；本文件恒 workspace-write × ask） */
const BASE = { sandboxMode: 'workspace-write', approvalPolicy: 'ask' } as const;

describe('档位切换面 sandbox · append + fold（conversation 件）', () => {
  it('选定 → durable 事件 append：词 sandbox/mode + 载荷 {mode}', () => {
    const log = new SessionLog({ sessionId: 's-sb-append' });
    const returned = setSessionMode(log, 'read-only', BASE);
    expect(returned.mode).toBe('read-only');
    expect(returned.approvalPolicy).toBeUndefined(); // 非进 danger、未离开 danger——无策略半边
    const events = log.events();
    const appended = events.filter((event) => event.type === 'sandbox/mode');
    expect(appended).toHaveLength(1);
    expect((appended[0]!.data as { mode: string }).mode).toBe('read-only');
  });

  it('append 坏词 fail-loud：SANDBOX_MODE_INVALID（三档词表外不入账）', () => {
    const log = new SessionLog({ sessionId: 's-sb-bad-append' });
    expect(() => setSessionMode(log, 'full-access', BASE)).toThrowError(BaseError);
    expect(catchCode(() => setSessionMode(log, 'full-access', BASE))).toBe('SANDBOX_MODE_INVALID');
    // 坏词不入账——日志零 sandbox/mode 事件
    expect(log.events().filter((event) => event.type === 'sandbox/mode')).toHaveLength(0);
  });

  it('fold 尾值胜；无事件返显式传入的 boot 解析值（M2：不是「非 danger」缺省）', () => {
    const log = new SessionLog({ sessionId: 's-sb-fold' });
    // 无事件 → 恒 boot 解析值——boot 为 danger（settings 显式授权形）时不得
    // 被缺省 workspace-write 吞（装配显式传 boot 防缺省误用的锁）
    expect(foldSessionSandboxMode(log.events(), 'danger')).toBe('danger');
    expect(foldSessionSandboxMode(log.events(), 'read-only')).toBe('read-only');
    setSessionMode(log, 'read-only', BASE);
    setSessionMode(log, 'danger', BASE);
    expect(foldSessionSandboxMode(log.events(), 'workspace-write')).toBe('danger'); // 尾值胜
  });

  it('fold 坏词 fail-loud：任一位置坏词抛 SANDBOX_MODE_INVALID（全量正扫非倒扫）', () => {
    const log = new SessionLog({ sessionId: 's-sb-bad-fold' });
    setSessionMode(log, 'read-only', BASE);
    // 直接落一条坏词事件（模拟持久层坏行——手改库/异源写入形）
    log.append('sandbox/mode', { mode: 'SUPER' });
    // 全量正扫：坏词在中段也要抛——倒扫会静默取合法尾档，属 fail-open
    expect(() => foldSessionSandboxMode(log.events(), 'workspace-write')).toThrowError(BaseError);
    expect(catchCode(() => foldSessionSandboxMode(log.events(), 'workspace-write'))).toBe('SANDBOX_MODE_INVALID');
  });

  it('resume 重放恢复：事件前缀 seed 新 SessionLog → 档位随事件流回来（重启形）', () => {
    const original = new SessionLog({ sessionId: 's-sb-resume' });
    setSessionMode(original, 'read-only', BASE);
    // 重启形：活体日志事件前缀 → 新 SessionLog seed 重放（冷启动恢复 = 折叠重放）
    const replayed = new SessionLog({ sessionId: 's-sb-resume-2', seed: [...original.events()] });
    expect(foldSessionSandboxMode(replayed.events(), 'workspace-write')).toBe('read-only');
  });

  it('fork 事件面隔离：forkPrefix 前缀双日志各自 append 互不影', () => {
    const parent = new SessionLog({ sessionId: 's-sb-parent' });
    setSessionMode(parent, 'danger', BASE);
    // fork 形：事件前缀拷贝成子会话（forkPrefix——fork 种子语义）
    const child = new SessionLog({
      sessionId: 's-sb-child',
      seed: forkPrefix(parent.events(), parent.events().length - 1),
    });
    expect(foldSessionSandboxMode(child.events(), 'workspace-write')).toBe('danger'); // 继承母档位
    // 双向隔离：各自切档互不影
    setSessionMode(parent, 'read-only', BASE);
    setSessionMode(child, 'workspace-write', BASE);
    expect(foldSessionSandboxMode(parent.events(), 'workspace-write')).toBe('read-only');
    expect(foldSessionSandboxMode(child.events(), 'workspace-write')).toBe('workspace-write');
  });
});

/* ---------------- 模式对（2026-12-07 YOLO 模式对 Stage 2b-②——07 §4.1 L322 本日批注 ② ⑤ / 08 篇 L333） ---------------- */

/** 基线夹具构造（两轴 boot 解析值——SessionModeBaseline 契约形） */
function baselineOf(sandboxMode: SandboxMode, approvalPolicy: ApprovalPolicyMode): SessionModeBaseline {
  return { sandboxMode, approvalPolicy };
}

/**
 * 配对态策略事件的轨迹形（期望按单源常量拼——配对目标若改策略值，本文件期望随常量走、不写死字面量）
 * @param source 来源词（缺省 = 配对写入与恢复写入的 mode-pair）
 */
function pairTrace(source: 'mode-pair' | 'explicit' = 'mode-pair'): string {
  return `policy:${MODE_PAIR_APPROVAL_POLICY}:${source}`;
}

/** 两轴事件序快照（断言简写——`sandbox/mode {mode}` 与 `session/approval-policy {policy, source}` 按落账序） */
function tierTrace(log: SessionLog): string[] {
  return log
    .events()
    .filter((event) => event.type === 'sandbox/mode' || event.type === 'session/approval-policy')
    .map((event) => {
      const data = event.data as { mode?: string; policy?: string; source?: string };
      return event.type === 'sandbox/mode' ? `mode:${data.mode}` : `policy:${data.policy}:${data.source}`;
    });
}

describe('模式对 · conversation 件档位切换面（setSessionMode 配对位 + 离开 danger 恢复腿）', () => {
  it('【修前红】进 danger 且携配对位 → 成对写两条会话事件：先 sandbox/mode {danger}、后 session/approval-policy {on-request, mode-pair}；返回携策略半边（非恢复形）', () => {
    const log = new SessionLog({ sessionId: 's-pair-enter' });
    const change = setSessionMode(log, 'danger', BASE, { pairApprovalPolicy: true });
    expect(tierTrace(log)).toEqual(['mode:danger', pairTrace()]); // 先档位后策略
    expect(change).toEqual({ mode: 'danger', approvalPolicy: { policy: MODE_PAIR_APPROVAL_POLICY, restored: false } });
    // 执法读面随之翻——会话 fold 现值 = 配对目标（守门行 (5′) 免问位的输入）
    expect(foldSessionApprovalPolicy(log.events(), BASE.approvalPolicy)).toBe(MODE_PAIR_APPROVAL_POLICY);
  });

  it('不携配对位的调用行为零变：进 danger 只切沙箱轴、零策略事件（webui / ACP / CLI 启动期同律——无确认闸的入口不配对）', () => {
    const log = new SessionLog({ sessionId: 's-pair-absent' });
    const change = setSessionMode(log, 'danger', BASE);
    expect(tierTrace(log)).toEqual(['mode:danger']);
    expect(change).toEqual({ mode: 'danger', approvalPolicy: undefined });
    // 配对位非 true 的其余取值（false）一律只切沙箱轴——08 篇 L333「其余取值与缺席一律只切沙箱轴」
    const log2 = new SessionLog({ sessionId: 's-pair-false' });
    expect(setSessionMode(log2, 'danger', BASE, { pairApprovalPolicy: false })).toEqual({
      mode: 'danger',
      approvalPolicy: undefined,
    });
    expect(tierTrace(log2)).toEqual(['mode:danger']);
  });

  it('非进档不配对：已在 danger 再选 danger（携配对位）——只写 sandbox/mode（等值选定照写）、零策略事件', () => {
    const log = new SessionLog({ sessionId: 's-pair-same' });
    setSessionMode(log, 'danger', BASE); // 先经无配对路进 danger（等价 CLI -s danger 会话内再选 danger）
    const change = setSessionMode(log, 'danger', BASE, { pairApprovalPolicy: true });
    expect(tierTrace(log)).toEqual(['mode:danger', 'mode:danger']);
    expect(change).toEqual({ mode: 'danger', approvalPolicy: undefined });
  });

  it('【修前红】离开 danger → 恢复事件先于档位事件（两写次序——收紧向在前，截断时留在「无沙箱 + 旧策略」的多问侧）：恢复值 = boot 解析值', () => {
    const log = new SessionLog({ sessionId: 's-pair-leave' });
    setSessionMode(log, 'danger', BASE, { pairApprovalPolicy: true });
    const change = setSessionMode(log, 'workspace-write', BASE); // 恢复腿不以配对位为前提——任何写者同律
    expect(tierTrace(log)).toEqual([
      'mode:danger',
      pairTrace(),
      'policy:ask:mode-pair', // 先策略恢复
      'mode:workspace-write', // 后档位
    ]);
    expect(change).toEqual({ mode: 'workspace-write', approvalPolicy: { policy: 'ask', restored: true } });
    expect(foldSessionApprovalPolicy(log.events(), BASE.approvalPolicy)).toBe('ask');
  });

  it('恢复值 = 最近一条 source: explicit 事件的值 ?? boot 解析值：explicit never 在场 → 离开 danger 恢复为 never（其后 mode-pair 条目不改写恢复基线）', () => {
    const log = new SessionLog({ sessionId: 's-pair-explicit' });
    log.append('session/approval-policy', { policy: 'never', source: 'explicit' }); // 等价 /permissions 显式选定（写位唯一性归 session-approval-policy.test）
    setSessionMode(log, 'danger', BASE, { pairApprovalPolicy: true });
    const change = setSessionMode(log, 'read-only', BASE);
    expect(change).toEqual({ mode: 'read-only', approvalPolicy: { policy: 'never', restored: true } });
    expect(tierTrace(log).slice(-2)).toEqual(['policy:never:mode-pair', 'mode:read-only']);
  });

  it('恢复值等于现值时不写（零变化零落账）：boot on-request 无显式事件 → 配对进 danger（无变化形仍配对写）→ 离开 danger 零恢复事件、回执无策略半边', () => {
    const log = new SessionLog({ sessionId: 's-pair-nochange' });
    const boot = baselineOf('workspace-write', MODE_PAIR_APPROVAL_POLICY);
    const entered = setSessionMode(log, 'danger', boot, { pairApprovalPolicy: true });
    expect(entered.approvalPolicy).toEqual({ policy: MODE_PAIR_APPROVAL_POLICY, restored: false }); // 无变化形回调仍配对写（规范冷读 S01 §9.3）
    const left = setSessionMode(log, 'workspace-write', boot);
    expect(left).toEqual({ mode: 'workspace-write', approvalPolicy: undefined });
    expect(tierTrace(log)).toEqual(['mode:danger', pairTrace(), 'mode:workspace-write']);
  });

  it('无配对进 danger（boot danger 单轴启动形）→ 离开 danger：恢复值 = boot = 现值 → 不写', () => {
    const log = new SessionLog({ sessionId: 's-pair-boot-danger' });
    const boot = baselineOf('danger', 'ask');
    const change = setSessionMode(log, 'read-only', boot); // 现值取 fold ?? boot = danger → 离开 danger
    expect(change).toEqual({ mode: 'read-only', approvalPolicy: undefined });
    expect(tierTrace(log)).toEqual(['mode:read-only']);
  });

  it('【修前红】坏词零入账（恢复值先于任何 append 算出——不产生「档位已切、策略未恢复」的半写形）：会话含坏策略事件时离开 danger 抛 APPROVAL_POLICY_INVALID，档位事件与策略事件皆不增', () => {
    const log = new SessionLog({ sessionId: 's-pair-badpolicy' });
    setSessionMode(log, 'danger', BASE, { pairApprovalPolicy: true });
    log.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' }); // 持久层坏行形
    const before = log.events().length;
    expect(catchCode(() => setSessionMode(log, 'workspace-write', BASE))).toBe('APPROVAL_POLICY_INVALID');
    expect(log.events().length).toBe(before); // 零入账
    expect(tierTrace(log)).toEqual(['mode:danger', pairTrace(), 'policy:SUPER:explicit']);
  });

  it('坏词零入账（档位轴）：会话含坏档位词事件时任何切换抛 SANDBOX_MODE_INVALID、零入账（离开 danger 判定须读现值——不可猜）', () => {
    const log = new SessionLog({ sessionId: 's-pair-badmode' });
    log.append('sandbox/mode', { mode: 'ULTRA' }); // 持久层坏行形
    const before = log.events().length;
    expect(catchCode(() => setSessionMode(log, 'danger', BASE, { pairApprovalPolicy: true }))).toBe(
      'SANDBOX_MODE_INVALID',
    );
    expect(catchCode(() => setSessionMode(log, 'read-only', BASE))).toBe('SANDBOX_MODE_INVALID');
    expect(log.events().length).toBe(before);
  });

  // 码面冷读乙路 F1（boot 回落位无锁——`foldSessionSandboxMode(events, baseline.sandboxMode)` 硬编码变异 555/555 存活）
  it('【修前红·变异】boot danger 单轴启动形（-s danger、会话零档位事件）再选 danger = 非进档：携配对位也只写档位、零策略事件', () => {
    const boot = baselineOf('danger', 'ask');
    const log = new SessionLog({ sessionId: 's-pair-boot-danger-reselect' });
    const change = setSessionMode(log, 'danger', boot, { pairApprovalPolicy: true });
    expect(change).toEqual({ mode: 'danger', approvalPolicy: undefined });
    expect(tierTrace(log)).toEqual(['mode:danger']);
    expect(foldSessionApprovalPolicy(log.events(), boot.approvalPolicy)).toBe('ask');
  });

  it('【修前红·变异】boot danger × 零档位事件 × 异源 mode-pair 策略事件 → 离开 danger 仍评估恢复腿（恢复值 = 最近 explicit ?? boot）', () => {
    const boot = baselineOf('danger', 'ask');
    const log = new SessionLog({ sessionId: 's-pair-boot-danger-leave' });
    log.append('session/approval-policy', { policy: MODE_PAIR_APPROVAL_POLICY, source: 'mode-pair' });
    expect(setSessionMode(log, 'workspace-write', boot)).toEqual({
      mode: 'workspace-write',
      approvalPolicy: { policy: 'ask', restored: true },
    });
    expect(tierTrace(log)).toEqual([
      `policy:${MODE_PAIR_APPROVAL_POLICY}:mode-pair`,
      'policy:ask:mode-pair',
      'mode:workspace-write',
    ]);
  });

  it('非进非离（workspace-write → read-only）零策略事件——恢复腿只在离开 danger 时触发', () => {
    const log = new SessionLog({ sessionId: 's-pair-neutral' });
    const change = setSessionMode(log, 'read-only', BASE);
    expect(tierTrace(log)).toEqual(['mode:read-only']);
    expect(change).toEqual({ mode: 'read-only', approvalPolicy: undefined });
  });

  it('重放恢复（冷启动形）：配对事件前缀 seed 新日志 → 两轴 fold 回到 on-request；再离开 danger 仍恢复', () => {
    const original = new SessionLog({ sessionId: 's-pair-replay' });
    setSessionMode(original, 'danger', BASE, { pairApprovalPolicy: true });
    const replayed = new SessionLog({ sessionId: 's-pair-replay-2', seed: [...original.events()] });
    expect(foldSessionSandboxMode(replayed.events(), BASE.sandboxMode)).toBe('danger');
    expect(foldSessionApprovalPolicy(replayed.events(), BASE.approvalPolicy)).toBe(MODE_PAIR_APPROVAL_POLICY);
    const change = setSessionMode(replayed, 'read-only', BASE);
    expect(change).toEqual({ mode: 'read-only', approvalPolicy: { policy: 'ask', restored: true } });
    expect(lastSessionApprovalPolicyEntry(replayed.events())).toEqual({ policy: 'ask', source: 'mode-pair' }); // 来源词 = 随无沙箱模式切换
  });
});
