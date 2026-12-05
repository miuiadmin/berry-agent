/**
 * 会话级审批策略 · 取值器穿线与执法面测试（2026-12-05 YOLO 模式对与会话级审批
 * 策略规范先行批 Stage 1——session-mode-faces.test 同族：档位族第四员的
 * 「append 即切换、下一工具调用起生效」全链锁）。
 *
 * 锁的机制：审批服务 `policy` 接受取值器（04 §9 L350 ①——`policyMode` 由构造
 * 期定值改取值器）；装配位传 per-session 闭包 `() => foldSessionApprovalPolicy(
 * session.events(), boot)`——守门行 (5′) 免问位与审批服务 never 分支每次工具
 * 调用现取（与 sandbox 档位 `mode` 闭包同律）。settings.json `approvalPolicy`
 * 自此只是 fold 缺席时的回落值（04 §9 L317 ① / L354 ④）。
 *
 * 纪律：mock 只停在 askApproval 呈现注入位（恒答桩）；管道 / 守门 / 审批服务 /
 * 注册表 / fs 工具全走真实现（组合根口径——assembleOpenTools 同构装配台）。
 *
 * 覆盖锁（修前必红——修前 `policy` 是构造期常量、本会话切策略不生效）：
 *  - 同一会话 append on-request 后**下一工具调用**起围禁面免问（reason
 *    policy-on-request、零审批对）；
 *  - append never 后下一调用直接拒（policy-never——无问询）；
 *  - 坏词事件 → 守门读失败 fail-closed 拒执行（TOOL_GATE_FAILED 携
 *    APPROVAL_POLICY_INVALID 人读文）；
 *  - 多会话隔离 + 各会话独立 fold（子代理会话无策略事件回落栈级 boot 值）；
 *  - 缺席 fallback 恒 boot 解析值；
 *  - 重放恢复：含策略事件的事件流 seed 新会话 → 首次工具调用即按事件流执法
 *    （resume / fork 形——无独立配置存储）。
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SessionEvent } from '../contracts/index.js';
import { EventDispatch, Scope } from '../context/index.js';
import { SessionLog } from '../session/index.js';
import { foldSessionApprovalPolicy, setSessionApprovalPolicy } from './session-approval-policy.js';
import type { SessionApprovalPolicyEventData } from './session-approval-policy.js';
import { assembleOpenTools } from './open-tools.js';
import type { OpenToolsOptions } from './open-tools.js';
import type { ApprovalPolicyMode } from '../safety/index.js';

/* ---------------- 测试构造件（session-mode-faces 同族装配台） ---------------- */

type AskFace = NonNullable<OpenToolsOptions['askApproval']>;

/** 恒答呈现面（session-mode-faces 同款）——被问即答拒（免问失效时「零请求 + 产物在盘」断言即红） */
const answer =
  (value: Awaited<ReturnType<AskFace>>): AskFace =>
  async () =>
    value;

/** 装配位同构闭包（conversation-stack 装配表达式——恒折本会话；boot = fold 基线形参） */
function policyClosure(session: SessionLog, boot: ApprovalPolicyMode): () => ApprovalPolicyMode {
  return () => foldSessionApprovalPolicy(session.events(), boot);
}

/** 装配台：审批策略取值器按装配位同构表达式注入 */
function makeSession(options: {
  sessionId: string;
  boot?: ApprovalPolicyMode;
  dispatch?: EventDispatch;
  askApproval?: AskFace;
  seed?: readonly SessionEvent[];
}) {
  const workspace = mkdtempSync(join(tmpdir(), 'berry-ap-ws-'));
  const dataDir = mkdtempSync(join(tmpdir(), 'berry-ap-data-'));
  const boot = options.boot ?? 'ask';
  const session = new SessionLog({
    sessionId: options.sessionId,
    ...(options.seed !== undefined ? { seed: [...options.seed] } : {}),
  });
  const assembly = assembleOpenTools({
    sessionId: options.sessionId,
    dispatch: options.dispatch ?? new EventDispatch(),
    session,
    scope: Scope.createRoot(),
    mode: () => 'workspace-write',
    dataDir,
    workspace: () => workspace,
    policy: policyClosure(session, boot),
    ...(options.askApproval !== undefined ? { askApproval: options.askApproval } : {}),
  });
  return { workspace, dataDir, session, assembly, boot };
}

/** 会话事件 data 按类型取列（断言简写） */
function dataOf(session: SessionLog, type: string): Record<string, unknown>[] {
  return session
    .events()
    .filter((event) => event.type === type)
    .map((event) => event.data as Record<string, unknown>);
}

/** 按名取工具（注册面 agentToolsFor 已绑 sessionId——管道穿线的真源） */
function toolOf(assembly: ReturnType<typeof assembleOpenTools>, name: string) {
  const tool = assembly.tools.find((candidate) => candidate.name === name);
  if (tool === undefined) throw new Error(`工具 ${name} 不在装配面`);
  return tool;
}

/** 请求计数呈现面（恒答拒——被问即记一笔） */
function countingRejectFace(): { face: AskFace; requests: () => number } {
  let count = 0;
  const face: AskFace = async () => {
    count += 1;
    return 'reject';
  };
  return { face, requests: () => count };
}

/** 直接落一条坏词事件（持久层坏行 / 异源写入形——绕过 append 面校验） */
function appendRaw(session: SessionLog, data: unknown): void {
  session.append('session/approval-policy', data as SessionApprovalPolicyEventData);
}

/* ---------------- 取值器穿线：下一工具调用起生效 ---------------- */

describe('会话级审批策略 · 取值器穿线（append 即切换、下一工具调用起生效）', () => {
  it('基线：boot ask 下围禁面写照问（审批对落账）', async () => {
    const made = makeSession({ sessionId: 's-ap-ask', askApproval: answer('approve') });
    const result = await toolOf(made.assembly, 'write').execute('c-ask', { path: 'a.txt', content: 'x' });
    expect(result.isError).toBeUndefined();
    expect(dataOf(made.session, 'approval/asked')).toHaveLength(1);
    expect(readFileSync(join(made.workspace, 'a.txt'), 'utf8')).toBe('x');
  });

  it('【修前红】append on-request 后下一工具调用起围禁面免问：零审批交互 + 工具真执行 + 无审批对 + gate/decision reason=policy-on-request', async () => {
    const made = makeSession({ sessionId: 's-ap-onreq', askApproval: answer('reject') });
    // 会话内切策略（等价 /permissions 条目选定 / 内联形写入——source explicit）
    setSessionApprovalPolicy(made.session, 'on-request', 'explicit');
    const result = await toolOf(made.assembly, 'write').execute('c-or', { path: 'b.txt', content: 'free' });
    expect(result.isError).toBeUndefined(); // 免问只免「问」——执行段照走
    expect(readFileSync(join(made.workspace, 'b.txt'), 'utf8')).toBe('free');
    // 修前红：approval 服务 policyMode 构造期常量（boot ask）——本会话写策略后不生效、
    // 照问（呈现面答拒 → 工具被 block）
    expect(dataOf(made.session, 'approval/asked')).toHaveLength(0);
    expect(dataOf(made.session, 'approval/decided')).toHaveLength(0);
    expect(dataOf(made.session, 'gate/decision')).toEqual([
      { toolCallId: 'c-or', decision: 'allow', reason: 'policy-on-request' },
    ]);
  });

  it('【修前红】append never 后下一调用直接拒（policy-never——不发起问询、不派发呈现面）', async () => {
    const made = makeSession({ sessionId: 's-ap-never', askApproval: answer('approve') });
    setSessionApprovalPolicy(made.session, 'never', 'explicit');
    await expect(toolOf(made.assembly, 'write').execute('c-nv', { path: 'c.txt', content: 'x' })).rejects.toMatchObject(
      { code: 'TOOL_BLOCKED', message: expect.stringContaining('审批结果：rejected') },
    );
    // 修前红：照问照批（呈现面答批 → 写落盘）
    expect(() => readFileSync(join(made.workspace, 'c.txt'), 'utf8')).toThrowError();
    expect(dataOf(made.session, 'approval/asked')).toHaveLength(0);
    expect(dataOf(made.session, 'approval/decided')).toEqual([
      { approvalId: expect.any(String), decision: 'reject', source: 'policy-never' },
    ]);
  });

  it('【修前红】坏词事件 → 守门读失败 fail-closed 拒执行（TOOL_GATE_FAILED 携 APPROVAL_POLICY_INVALID 人读文；零审批对）', async () => {
    const made = makeSession({ sessionId: 's-ap-badword', askApproval: answer('approve') });
    appendRaw(made.session, { policy: 'SUPER', source: 'explicit' }); // 持久层坏行形
    await expect(
      toolOf(made.assembly, 'write').execute('c-bad', { path: 'd.txt', content: 'x' }),
    ).rejects.toMatchObject({
      code: 'TOOL_GATE_FAILED',
      // BaseError message 不含码前缀——锚人读文
      message: expect.stringContaining('审批策略无效'),
    });
    // 修前红：取值器缺席 = 常量 ask，坏词事件不读——照问照批
    expect(dataOf(made.session, 'approval/asked')).toHaveLength(0);
    expect(dataOf(made.session, 'approval/decided')).toHaveLength(0);
  });

  it('往返切换：on-request → ask 后同目标写照旧问（会话粘性不因免问位入账——免问放行无审批对即无粘性面）', async () => {
    const { face, requests } = countingRejectFace();
    const made = makeSession({ sessionId: 's-ap-round', askApproval: face });
    setSessionApprovalPolicy(made.session, 'on-request', 'explicit');
    await toolOf(made.assembly, 'write').execute('c-r1', { path: 'r.txt', content: '1' });
    expect(requests()).toBe(0);
    setSessionApprovalPolicy(made.session, 'ask', 'explicit');
    await expect(toolOf(made.assembly, 'write').execute('c-r2', { path: 'r.txt', content: '2' })).rejects.toMatchObject(
      { code: 'TOOL_BLOCKED' },
    );
    expect(requests()).toBe(1); // 切回 ask：下一调用照问
  });
});

/* ---------------- 多会话隔离与回落 ---------------- */

describe('会话级审批策略 · 多会话隔离与回落', () => {
  it('多会话隔离：同 dispatch 两会话异策略各自执法（s1 on-request 免问 / s2 ask 照问）', async () => {
    const dispatch = new EventDispatch();
    const s1 = makeSession({ sessionId: 's-ap-iso-1', dispatch, askApproval: answer('reject') });
    const s2 = makeSession({ sessionId: 's-ap-iso-2', dispatch, askApproval: answer('approve') });
    setSessionApprovalPolicy(s1.session, 'on-request', 'explicit');
    const first = await toolOf(s1.assembly, 'write').execute('c-1', { path: 'a.txt', content: 'x' });
    expect(first.isError).toBeUndefined();
    expect(dataOf(s1.session, 'approval/asked')).toHaveLength(0);
    const second = await toolOf(s2.assembly, 'write').execute('c-2', { path: 'b.txt', content: 'y' });
    expect(second.isError).toBeUndefined();
    expect(dataOf(s2.session, 'approval/asked')).toHaveLength(1); // 隔离不串：s2 仍按 boot ask 照问
  });

  it('缺席 fallback 恒 boot 解析值：boot=never（settings 显式形）不被代码常量 ask 吞；boot=on-request 同理', async () => {
    const never = makeSession({ sessionId: 's-ap-boot-never', boot: 'never', askApproval: answer('approve') });
    await expect(
      toolOf(never.assembly, 'write').execute('c-bn', { path: 'n.txt', content: 'x' }),
    ).rejects.toMatchObject({ code: 'TOOL_BLOCKED', message: expect.stringContaining('审批结果：rejected') });
    expect(dataOf(never.session, 'approval/decided')).toEqual([
      { approvalId: expect.any(String), decision: 'reject', source: 'policy-never' },
    ]);
    const onReq = makeSession({ sessionId: 's-ap-boot-onreq', boot: 'on-request', askApproval: answer('reject') });
    const result = await toolOf(onReq.assembly, 'write').execute('c-bo', { path: 'o.txt', content: 'x' });
    expect(result.isError).toBeUndefined();
    expect(dataOf(onReq.session, 'gate/decision')).toEqual([
      { toolCallId: 'c-bo', decision: 'allow', reason: 'policy-on-request' },
    ]);
  });
});

/* ---------------- 重放恢复（resume / fork 形——无独立配置存储） ---------------- */

describe('会话级审批策略 · 重放恢复', () => {
  it('含策略事件的事件流 seed 新会话 → 首次工具调用即按事件流执法（重启形）', async () => {
    const original = makeSession({ sessionId: 's-ap-replay-src', askApproval: answer('reject') });
    setSessionApprovalPolicy(original.session, 'on-request', 'explicit');
    // 重启形：活体日志事件前缀 → 新 SessionLog seed 重放（冷启动恢复 = 折叠重放）
    const replayed = makeSession({
      sessionId: 's-ap-replay-dst',
      askApproval: answer('reject'),
      seed: original.session.events(),
    });
    const result = await toolOf(replayed.assembly, 'write').execute('c-rp', { path: 'p.txt', content: 'x' });
    expect(result.isError).toBeUndefined(); // 首次调用即免问（若丢事件流 → 照问被拒）
    expect(dataOf(replayed.session, 'approval/asked')).toHaveLength(0);
    expect(dataOf(replayed.session, 'gate/decision').slice(-1)).toEqual([
      { toolCallId: 'c-rp', decision: 'allow', reason: 'policy-on-request' },
    ]);
  });
});
