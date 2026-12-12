/**
 * conversation/plan-mode 单元测试（③B 批，03 §10.5 / 04 §9 ⑧ / 05 §1.1/§4/§9）。
 *
 * 覆盖：
 *  1. 四态 fold 与坏词 fail-closed；
 *  2. 路径派生与 sessionId / sha256 安全校验；
 *  3. 原子写 0600、512 KiB 硬上限、原样字节 SHA-256（不做换行归一）、损坏 blob 自愈与读核；
 *  4. 快照 token 帽公式 min(planSnapshotMaxTokens, floor(0.20 × effectiveWindow))；
 *  5. 真三段管道 + installSafetyGate 评估序验证（(1) deny > (2) carve-out > 计划写门 > (3) read /
 *     (4) allow / (5′) on-request & auto-approve YOLO / (6) ask；未申报 effect 按 exec 拒；
 *     plan_file 白名单豁免且不入审批队列；Active 缺文件报 PLAN_FILE_MISSING）；
 *  6. 批准半组对账 5 条（05 §4：缺 approved 不补、blob 先核缺失报 PLAN_SNAPSHOT_MISSING 不补 mode 不补投、
 *     补 mode + 同键幂等补投、种子边界隔离、同 sha 新轮照投）；
 *  7. 启动收敛全分支（03 §10.5 ⑧：Pending 无文件→Inactive / 有文件留 Pending / Active 缺文件→PLAN_FILE_MISSING /
 *     ExitPending blob 缺→PLAN_SNAPSHOT_MISSING / blob 在场→needsReviewReplay）。
 */
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Type } from 'typebox';
import { afterEach, describe, expect, it } from 'vitest';
import { EventDispatch } from '../context/index.js';
import { TOOL_EVENT_NAMES, type ToolDefinition } from '../contracts/index.js';
import { installSafetyGate, type ApprovalPolicyMode, type SandboxMode, type ToolPolicyEntry } from '../safety/index.js';
import { SessionLog, messageShapeGate } from '../session/index.js';
import { createToolPipeline } from '../tools/index.js';
import { wireSessionApproval } from './approval-wiring.js';
import {
  APPROVED_PLAN_INJECTION_SOURCE,
  PLAN_FILE_TOOL_NAME,
  PLAN_SNAPSHOT_MAX_BYTES,
  PLAN_WRITE_GATE_REASON,
  canonicalPlanPath,
  effectivePlanSnapshotMaxTokens,
  estimatePlanSnapshotTokens,
  evaluatePlanWriteGate,
  foldPlanMode,
  hasApprovedPlanInjection,
  planApprovalDedupeKey,
  planBlobPath,
  planFileExists,
  readPlanBlobBytes,
  reconcilePlanOnOpen,
  safeFoldPlanMode,
  sha256HexOfBytes,
  writePlanBlobImmutable,
  writePlanFileAtomic,
} from './plan-mode.js';

const dirs: string[] = [];
function tmpDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('plan-mode 四态 fold、路径安全、原子存储与快照帽', () => {
  it('foldPlanMode 全量正扫末条胜出；缺席=inactive；坏词 fail-closed 抛错，safeFoldPlanMode 回落 active', () => {
    const log = new SessionLog({ sessionId: 's-fold' });
    expect(foldPlanMode(log.events())).toBe('inactive');
    log.append('plan/mode', { state: 'pending' });
    expect(foldPlanMode(log.events())).toBe('pending');
    log.append('plan/mode', { state: 'active' });
    expect(foldPlanMode(log.events())).toBe('active');
    log.append('plan/mode', { state: 'exit-pending' });
    expect(foldPlanMode(log.events())).toBe('exit-pending');
    log.append('plan/mode', { state: 'inactive' });
    expect(foldPlanMode(log.events())).toBe('inactive');

    log.append('plan/mode', { state: 'bogus-state' });
    expect(() => foldPlanMode(log.events())).toThrow(/非法状态值/);
    expect(safeFoldPlanMode(log.events())).toBe('active');
  });

  it('路径派生拒非法 sessionId 与非法 sha256', () => {
    const dataDir = tmpDir('plan-path-');
    for (const bad of ['', '.', '..', 'a/b', 'a\\b', 'bad\0id', 'bad\nid']) {
      expect(() => canonicalPlanPath(dataDir, bad)).toThrow(/非法会话目录标识/);
    }
    for (const badSha of ['', 'abc', 'G'.repeat(64), `${'a'.repeat(63)}Z`, '../deadbeef']) {
      expect(() => planBlobPath(dataDir, 's-ok', badSha)).toThrow(/非法计划快照哈希/);
    }
  });

  it('原子写 0600、原样字节 SHA-256（CRLF 不归一）、损坏 blob 自愈与 512 KiB 硬上限', () => {
    const dataDir = tmpDir('plan-io-');
    const sid = 's-io-1';
    const crlf = 'line1\r\nline2\r\n';
    const lf = 'line1\nline2\n';
    const written = writePlanFileAtomic(dataDir, sid, crlf);
    expect(written.bytes).toBe(Buffer.byteLength(crlf, 'utf8'));
    expect(statSync(written.path).mode & 0o777).toBe(0o600);
    expect(readFileSync(written.path, 'utf8')).toBe(crlf);

    // 原样字节 SHA-256：CRLF 与 LF 哈希严格不同
    const b1 = writePlanBlobImmutable(dataDir, sid, Buffer.from(crlf, 'utf8'));
    const b2 = writePlanBlobImmutable(dataDir, sid, Buffer.from(lf, 'utf8'));
    expect(b1.sha256).not.toBe(b2.sha256);
    expect(statSync(b1.path).mode & 0o777).toBe(0o600);

    // 篡改盘上 blob 后 readPlanBlobBytes 按损坏返 null + warn，再次 writePlanBlobImmutable 原子自愈
    writeFileSync(b1.path, 'corrupted!', 'utf8');
    const warns: string[] = [];
    expect(readPlanBlobBytes(dataDir, sid, b1.sha256, (m) => warns.push(m))).toBeNull();
    expect(warns.some((w) => w.includes('PLAN_SNAPSHOT_MISSING'))).toBe(true);
    const healed = writePlanBlobImmutable(dataDir, sid, Buffer.from(crlf, 'utf8'));
    expect(healed.sha256).toBe(b1.sha256);
    expect(readPlanBlobBytes(dataDir, sid, b1.sha256)?.toString('utf8')).toBe(crlf);

    // 超 512 KiB 硬上限拒 PLAN_SNAPSHOT_TOO_LARGE
    const huge = 'x'.repeat(PLAN_SNAPSHOT_MAX_BYTES + 1);
    expect(() => writePlanFileAtomic(dataDir, sid, huge)).toThrowError(/512 KiB/);
    expect(() => writePlanBlobImmutable(dataDir, sid, Buffer.alloc(PLAN_SNAPSHOT_MAX_BYTES + 1, 65))).toThrowError(
      /512 KiB/,
    );
  });

  it('快照 token 帽公式 min(planSnapshotMaxTokens, floor(0.20 × effectiveWindow))、非有限数 fail-closed 与分道估算', () => {
    expect(effectivePlanSnapshotMaxTokens(128_000, 12_000)).toBe(12_000); // 25_600 > 12_000
    expect(effectivePlanSnapshotMaxTokens(32_000, 12_000)).toBe(6_400); // floor(6_400) < 12_000
    expect(effectivePlanSnapshotMaxTokens(200_000, 500)).toBe(2_000); // 下限 2_000 兜底
    // 非有限数不 fail-open（绝不返回 NaN）
    expect(effectivePlanSnapshotMaxTokens(128_000, Number.NaN)).toBe(12_000);
    expect(effectivePlanSnapshotMaxTokens(128_000, Number.POSITIVE_INFINITY)).toBe(12_000);
    expect(effectivePlanSnapshotMaxTokens(Number.NaN, 12_000)).toBe(1);
    expect(effectivePlanSnapshotMaxTokens(0, 12_000)).toBe(1);
    expect(estimatePlanSnapshotTokens('你好世界test')).toBe(Math.ceil(4 * 0.6 + 4 / 4));
  });

  it('导入形状闸（05 §5.1）校全四枚 plan/* 载荷，拒坏词落库', () => {
    const base = { seq: 0, time: 1 };
    expect(() =>
      messageShapeGate([
        { ...base, seq: 0, type: 'plan/mode', data: { state: 'active' } },
        { ...base, seq: 1, type: 'plan/frozen-snapshot', data: { sha256: 'a'.repeat(64), bytes: 12 } },
        { ...base, seq: 2, type: 'plan/reviewed', data: { outcome: 'approve' } },
        { ...base, seq: 3, type: 'plan/approved', data: { sha256: 'a'.repeat(64) } },
      ]),
    ).not.toThrow();
    expect(() => messageShapeGate([{ ...base, type: 'plan/mode', data: { state: 'bogus' } }])).toThrow(
      /plan\/mode.*四值闭集/,
    );
    expect(() => messageShapeGate([{ ...base, type: 'plan/reviewed', data: { outcome: 'maybe' } }])).toThrow(
      /plan\/reviewed.*三值闭集/,
    );
    expect(() => messageShapeGate([{ ...base, type: 'plan/approved', data: { sha256: 'not-sha' } }])).toThrow(
      /plan\/approved.*64 位小写 hex/,
    );
    expect(() =>
      messageShapeGate([{ ...base, type: 'plan/frozen-snapshot', data: { sha256: 'a'.repeat(64), bytes: -1 } }]),
    ).toThrow(/plan\/frozen-snapshot.*非负整数/);
  });
});

describe('计划准入态写门评估序与正交性（真三段管道 + installSafetyGate）', () => {
  function rigGate(opts: { mode?: SandboxMode; policy?: ApprovalPolicyMode; toolPolicy?: readonly ToolPolicyEntry[] }) {
    const dataDir = tmpDir('plan-gate-data-');
    const workspace = tmpDir('plan-gate-ws-');
    const log = new SessionLog({ sessionId: 's-gate' });
    const dispatch = new EventDispatch();
    dispatch.registerEventNames([...TOOL_EVENT_NAMES]);
    let askCount = 0;
    const wired = wireSessionApproval({
      sessionId: log.sessionId,
      dispatch,
      session: log,
      policy: opts.policy ?? 'auto-approve',
      askApproval: async () => {
        askCount += 1;
        return { answer: 'approve' };
      },
    });
    const gateDecisions: Array<{ toolCallId: string; decision: string; reason: string }> = [];
    installSafetyGate(dispatch, {
      approval: wired.approval,
      sessionId: log.sessionId,
      workspace,
      mode: () => opts.mode ?? 'danger',
      dataDir,
      ...(opts.toolPolicy !== undefined ? { toolPolicy: opts.toolPolicy } : {}),
      planWriteGate: ({ tool, sessionId }) => evaluatePlanWriteGate({ log, dataDir, tool, sessionId }),
    });
    const run = createToolPipeline(dispatch, {
      onGateDecision: (rec) => {
        gateDecisions.push(rec);
        log.append('gate/decision', rec);
      },
    });
    return { dataDir, workspace, log, run, gateDecisions, askCount: () => askCount };
  }

  const dummyTool = (name: string, effect?: 'read' | 'write' | 'exec'): ToolDefinition => ({
    name,
    description: name,
    parameters: Type.Object({ path: Type.Optional(Type.String()) }),
    ...(effect !== undefined ? { effect } : {}),
    execute: async () => ({ content: [{ type: 'text', text: `ran:${name}` }] }),
  });

  it('非 Inactive 三态（Pending/Active/ExitPending）在 YOLO（danger + auto-approve）与策略表 allow 命中下照拦 write / exec / 未申报 effect，放行 read，豁免 plan_file 且零审批弹窗', async () => {
    const rig = rigGate({
      mode: 'danger',
      policy: 'auto-approve',
      toolPolicy: [
        { tool: 'custom_write', pattern: '*', decision: 'allow' },
        { tool: 'custom_exec', pattern: '*', decision: 'allow' },
      ],
    });
    // 准备合法 Active 计划文件，验证三态均拦截
    writePlanFileAtomic(rig.dataDir, rig.log.sessionId, '# 计划内容');
    for (const state of ['pending', 'active', 'exit-pending'] as const) {
      rig.log.append('plan/mode', { state });
      // write / exec / 未申报 effect 全部硬拒 PLAN_MODE_WRITE_BLOCKED，带 canonical 路径与指引
      for (const tool of [
        dummyTool('custom_write', 'write'),
        dummyTool('custom_exec', 'exec'),
        dummyTool('undeclared_tool', undefined),
      ]) {
        await expect(
          rig.run(tool, `tc-${state}-${tool.name}`, {}, undefined, undefined, rig.log.sessionId),
        ).rejects.toThrow(/PLAN_MODE_WRITE_BLOCKED/);
        const lastGate = rig.gateDecisions.at(-1)!;
        expect(lastGate.decision).toBe('block');
        expect(lastGate.reason).toContain(PLAN_WRITE_GATE_REASON);
        expect(lastGate.reason).toContain(canonicalPlanPath(rig.dataDir, rig.log.sessionId));
        expect(lastGate.reason).toContain('ExitPlanMode');
      }
      // read 放行
      const readRes = await rig.run(
        dummyTool('custom_read', 'read'),
        `tc-${state}-read`,
        {},
        undefined,
        undefined,
        rig.log.sessionId,
      );
      expect((readRes.content[0] as { text: string }).text).toBe('ran:custom_read');
      // plan_file 白名单豁免（effect:'write' 但不入审批队列，审计落 plan-write-gate）
      const pfRes = await rig.run(
        dummyTool(PLAN_FILE_TOOL_NAME, 'write'),
        `tc-${state}-pf`,
        {},
        undefined,
        undefined,
        rig.log.sessionId,
      );
      expect((pfRes.content[0] as { text: string }).text).toBe(`ran:${PLAN_FILE_TOOL_NAME}`);
      expect(rig.gateDecisions.at(-1)).toMatchObject({ decision: 'allow', reason: PLAN_WRITE_GATE_REASON });
    }
    expect(rig.askCount()).toBe(0);
  });

  it('ask 审批档下 plan_file 无论 Inactive 或非 Inactive 均豁免审批队列（零 ask 弹窗）', async () => {
    const rig = rigGate({ mode: 'workspace-write', policy: 'ask' });
    // Inactive 态下调 plan_file 不弹审批
    const res = await rig.run(
      dummyTool(PLAN_FILE_TOOL_NAME, 'write'),
      'tc-inactive-pf',
      {},
      undefined,
      undefined,
      rig.log.sessionId,
    );
    expect((res.content[0] as { text: string }).text).toBe(`ran:${PLAN_FILE_TOOL_NAME}`);
    expect(rig.askCount()).toBe(0);
    expect(rig.gateDecisions.at(-1)).toMatchObject({ decision: 'allow', reason: PLAN_WRITE_GATE_REASON });
  });

  it('评估序优先级：(1) deny 与 (2) carve-out 均先于计划写门；Active 缺文件改报 PLAN_FILE_MISSING', async () => {
    const rig = rigGate({
      mode: 'danger',
      policy: 'auto-approve',
      toolPolicy: [{ tool: 'denied_write', pattern: '*', decision: 'deny', reason: '用户禁令' }],
    });
    rig.log.append('plan/mode', { state: 'active' });
    // (1) deny 先于计划写门
    await expect(
      rig.run(dummyTool('denied_write', 'write'), 'tc-deny', {}, undefined, undefined, rig.log.sessionId),
    ).rejects.toThrow(/policy-deny/);
    // (2) carve-out（写 .env）先于计划写门
    await expect(
      rig.run(dummyTool('write', 'write'), 'tc-env', { path: '.env' }, undefined, undefined, rig.log.sessionId),
    ).rejects.toThrow(/carve-out/);
    // Active 态但计划文件缺失 → 计划写门改报 PLAN_FILE_MISSING
    await expect(
      rig.run(dummyTool('write', 'write'), 'tc-missing', { path: 'a.txt' }, undefined, undefined, rig.log.sessionId),
    ).rejects.toThrow(/PLAN_FILE_MISSING/);
  });

  it('read-only 档下计划写门防升权绕过：携升权申请的 bash 被计划门硬拒不弹审批，宿主写工具照拦，plan_file 仍豁免', async () => {
    const rig = rigGate({ mode: 'read-only', policy: 'ask' });
    writePlanFileAtomic(rig.dataDir, rig.log.sessionId, '# read-only 下计划');
    rig.log.append('plan/mode', { state: 'active' });

    // 携升权申请的 bash 试图离开 read-only 围禁 → 不得借 (1′) 让棒绕过计划写门
    const bashTool: ToolDefinition = {
      name: 'bash',
      description: 'bash',
      parameters: Type.Object({
        command: Type.String(),
        sandbox_permissions: Type.Optional(Type.String()),
        justification: Type.Optional(Type.String()),
      }),
      effect: 'exec',
      execute: async () => ({ content: [{ type: 'text', text: 'ran:bash' }] }),
    };
    await expect(
      rig.run(
        bashTool,
        'tc-ro-esc',
        { command: 'touch hacked', sandbox_permissions: 'workspace-write', justification: 'write file' },
        undefined,
        undefined,
        rig.log.sessionId,
      ),
    ).rejects.toThrow(/PLAN_MODE_WRITE_BLOCKED/);
    expect(rig.askCount()).toBe(0);

    // 宿主侧写工具不让棒 → 照入计划写门被拦
    await expect(
      rig.run(dummyTool('host_mutate', 'write'), 'tc-ro-host', {}, undefined, undefined, rig.log.sessionId),
    ).rejects.toThrow(/PLAN_MODE_WRITE_BLOCKED/);

    // 无升权申请的围禁面工具维持 (1′) 让棒（由 fs fence / 只读围禁自己拦，零审批）
    const handoffRes = await rig.run(
      bashTool,
      'tc-ro-plain',
      { command: 'ls' },
      undefined,
      undefined,
      rig.log.sessionId,
    );
    expect((handoffRes.content[0] as { text: string }).text).toBe('ran:bash');

    // plan_file 在 read-only 下照常豁免且零审批
    const pfRes = await rig.run(
      dummyTool(PLAN_FILE_TOOL_NAME, 'write'),
      'tc-ro-pf',
      {},
      undefined,
      undefined,
      rig.log.sessionId,
    );
    expect((pfRes.content[0] as { text: string }).text).toBe(`ran:${PLAN_FILE_TOOL_NAME}`);
    expect(rig.askCount()).toBe(0);
  });
});

describe('计划批准半组对账（05 §4）与启动收敛（03 §10.5 ⑧）', () => {
  it('仅有 plan/reviewed(approve) 缺 plan/approved → 按未批准收形，留 ExitPending 且 needsReviewReplay=true', () => {
    const dataDir = tmpDir('plan-rec-1-');
    const log = new SessionLog({ sessionId: 's-rec-1' });
    const blob = writePlanBlobImmutable(dataDir, log.sessionId, Buffer.from('# 计划 A', 'utf8'));
    log.append('plan/mode', { state: 'pending' });
    log.append('plan/mode', { state: 'active' });
    log.append('plan/frozen-snapshot', { sha256: blob.sha256, bytes: blob.bytes });
    log.append('plan/mode', { state: 'exit-pending' });
    log.append('plan/reviewed', { outcome: 'approve' }); // 崩溃：缺 plan/approved

    const res = reconcilePlanOnOpen({ log, dataDir });
    expect(res).toMatchObject({ state: 'exit-pending', needsReviewReplay: true, snapshotSha256: blob.sha256 });
    expect(log.eventsOfType('plan/approved')).toHaveLength(0);
    expect(foldPlanMode(log.events())).toBe('exit-pending');
  });

  it('plan/approved 在场但 blob 缺失 → 报 PLAN_SNAPSHOT_MISSING，不补 mode 不补投（ExitPending 留锁 / Inactive 不回滚仅报错）', () => {
    const dataDir = tmpDir('plan-rec-2-');
    const fakeSha = sha256HexOfBytes(Buffer.from('ghost-plan', 'utf8'));
    // 子形 A：末态仍 ExitPending → fail-closed 留 ExitPending，不补 mode、不补投
    const logA = new SessionLog({ sessionId: 's-rec-2a' });
    logA.append('plan/mode', { state: 'exit-pending' });
    logA.append('plan/reviewed', { outcome: 'approve' });
    logA.append('plan/approved', { sha256: fakeSha });
    const warnsA: string[] = [];
    const resA = reconcilePlanOnOpen({ log: logA, dataDir, warn: (m) => warnsA.push(m) });
    expect(resA).toMatchObject({ state: 'exit-pending', fault: 'PLAN_SNAPSHOT_MISSING', needsReviewReplay: false });
    expect(foldPlanMode(logA.events())).toBe('exit-pending');
    expect(logA.eventsOfType('user/message')).toHaveLength(0);
    expect(warnsA.join('\n')).toContain('PLAN_SNAPSHOT_MISSING');

    // 子形 B：组内 mode{inactive} 已落、缺注入而 blob 缺失 → 不可回滚、仅报错不补投
    const logB = new SessionLog({ sessionId: 's-rec-2b' });
    logB.append('plan/mode', { state: 'exit-pending' });
    logB.append('plan/reviewed', { outcome: 'approve' });
    logB.append('plan/approved', { sha256: fakeSha });
    logB.append('plan/mode', { state: 'inactive' });
    const resB = reconcilePlanOnOpen({ log: logB, dataDir });
    expect(resB).toMatchObject({ state: 'inactive', fault: 'PLAN_SNAPSHOT_MISSING', needsReviewReplay: false });
    expect(logB.eventsOfType('user/message')).toHaveLength(0);
  });

  it('plan/approved 与 blob 均在场而缺 mode{inactive} 与注入 → 补 mode + 按 dedupeKey 补投恰一次（重跑幂等）', () => {
    const dataDir = tmpDir('plan-rec-3-');
    const log = new SessionLog({ sessionId: 's-rec-3' });
    const body = '# 详细实现计划\n1. 修改模块 A\n2. 补测试';
    const blob = writePlanBlobImmutable(dataDir, log.sessionId, Buffer.from(body, 'utf8'));
    log.append('plan/mode', { state: 'exit-pending' });
    log.append('plan/reviewed', { outcome: 'approve' });
    const approved = log.append('plan/approved', { sha256: blob.sha256 });

    const r1 = reconcilePlanOnOpen({ log, dataDir });
    expect(r1).toMatchObject({ state: 'inactive', needsReviewReplay: false, reconciled: true });
    expect(foldPlanMode(log.events())).toBe('inactive');
    expect(hasApprovedPlanInjection(log.events(), approved.seq)).toBe(true);
    const injected = log.eventsOfType('user/message');
    expect(injected).toHaveLength(1);
    expect(injected[0]!.data).toEqual({
      content: body,
      source: APPROVED_PLAN_INJECTION_SOURCE,
      dedupeKey: planApprovalDedupeKey(approved.seq),
    });

    // 重跑幂等：零新增事件
    const beforeLen = log.events().length;
    const r2 = reconcilePlanOnOpen({ log, dataDir });
    expect(r2.reconciled).toBe(false);
    expect(log.events()).toHaveLength(beforeLen);
  });

  it('种子边界过滤：session/end-seed 之前的父会话 plan/approved 不参与子会话对账；同 sha 新轮照常补投', () => {
    const dataDir = tmpDir('plan-rec-seed-');
    const log = new SessionLog({ sessionId: 's-rec-seed' });
    const fakeSha = sha256HexOfBytes(Buffer.from('parent-plan', 'utf8'));
    log.append('plan/mode', { state: 'exit-pending' });
    log.append('plan/approved', { sha256: fakeSha });
    log.append('session/end-seed', {});
    log.append('plan/mode', { state: 'inactive' });
    // 父 blob 在本会话目录不存在，但在种子边界前，故零报错、零补投
    const r = reconcilePlanOnOpen({ log, dataDir });
    expect(r).toEqual({ state: 'inactive', needsReviewReplay: false, reconciled: false });
    expect(log.eventsOfType('user/message')).toHaveLength(0);

    // 同一 sha 的两轮批准：轮身份 = approved.seq 而非 sha，第二轮照常补投
    const log2 = new SessionLog({ sessionId: 's-rec-same-sha' });
    const blob = writePlanBlobImmutable(dataDir, log2.sessionId, Buffer.from('# 同内容计划', 'utf8'));
    log2.append('plan/mode', { state: 'exit-pending' });
    const a1 = log2.append('plan/approved', { sha256: blob.sha256 });
    log2.append('plan/mode', { state: 'inactive' });
    log2.append('user/message', {
      content: '# 同内容计划',
      source: APPROVED_PLAN_INJECTION_SOURCE,
      dedupeKey: planApprovalDedupeKey(a1.seq),
    });
    // 第二轮重新进入并批准同 sha 计划，但在注入前崩溃
    log2.append('plan/mode', { state: 'pending' });
    log2.append('plan/mode', { state: 'exit-pending' });
    const a2 = log2.append('plan/approved', { sha256: blob.sha256 });
    log2.append('plan/mode', { state: 'inactive' });
    const r2 = reconcilePlanOnOpen({ log: log2, dataDir });
    expect(r2.reconciled).toBe(true);
    expect(hasApprovedPlanInjection(log2.events(), a2.seq)).toBe(true);
    expect(log2.eventsOfType('user/message')).toHaveLength(2);
  });

  it('启动活文件存在性校正：Pending 无文件→Inactive / Pending 有文件→维持 Pending / Active 无文件→PLAN_FILE_MISSING / ExitPending 缺 blob→PLAN_SNAPSHOT_MISSING', () => {
    const dataDir = tmpDir('plan-rec-live-');
    // 1) Pending 无文件 → 收敛 Inactive
    const l1 = new SessionLog({ sessionId: 's-p-nofile' });
    l1.append('plan/mode', { state: 'pending' });
    expect(reconcilePlanOnOpen({ log: l1, dataDir })).toMatchObject({ state: 'inactive', reconciled: true });
    expect(foldPlanMode(l1.events())).toBe('inactive');

    // 2) Pending 有文件 → 维持 Pending（不伪造 Active）
    const l2 = new SessionLog({ sessionId: 's-p-hasfile' });
    l2.append('plan/mode', { state: 'pending' });
    writePlanFileAtomic(dataDir, l2.sessionId, '# 崩溃窗半成文');
    expect(planFileExists(dataDir, l2.sessionId)).toBe(true);
    expect(reconcilePlanOnOpen({ log: l2, dataDir })).toMatchObject({ state: 'pending', reconciled: false });

    // 3) Active 无文件 → 维持 Active + PLAN_FILE_MISSING（绝不静默翻 Inactive）
    const l3 = new SessionLog({ sessionId: 's-a-nofile' });
    l3.append('plan/mode', { state: 'active' });
    expect(reconcilePlanOnOpen({ log: l3, dataDir })).toMatchObject({
      state: 'active',
      fault: 'PLAN_FILE_MISSING',
      reconciled: false,
    });
    expect(foldPlanMode(l3.events())).toBe('active');

    // 4) ExitPending 缺 blob → fail-closed 留 ExitPending + PLAN_SNAPSHOT_MISSING
    const l4 = new SessionLog({ sessionId: 's-ep-noblob' });
    l4.append('plan/frozen-snapshot', { sha256: 'a'.repeat(64), bytes: 10 });
    l4.append('plan/mode', { state: 'exit-pending' });
    expect(reconcilePlanOnOpen({ log: l4, dataDir })).toMatchObject({
      state: 'exit-pending',
      fault: 'PLAN_SNAPSHOT_MISSING',
      needsReviewReplay: false,
    });
  });

  it('05 §4 末段半组界定与 notice 去重：/plan off 退出故障态不复报、重开不刷屏、陈年批准不幽灵补投、ExitPlanMode 闭合尾仍补投', () => {
    const dataDir = tmpDir('plan-rec-tail-');
    const fakeSha = sha256HexOfBytes(Buffer.from('missing-blob', 'utf8'));

    // 1) ExitPending 批准缺 blob：首次重开落 1 条 notice；二次重开去重不刷屏；用户 /plan off 后不再报故障
    const logFault = new SessionLog({ sessionId: 's-tail-fault' });
    logFault.append('plan/mode', { state: 'exit-pending' });
    logFault.append('plan/reviewed', { outcome: 'approve' });
    logFault.append('plan/approved', { sha256: fakeSha });
    const r1 = reconcilePlanOnOpen({ log: logFault, dataDir });
    expect(r1.fault).toBe('PLAN_SNAPSHOT_MISSING');
    expect(logFault.eventsOfType('session/notice')).toHaveLength(1);
    const r2 = reconcilePlanOnOpen({ log: logFault, dataDir });
    expect(r2.fault).toBe('PLAN_SNAPSHOT_MISSING');
    expect(logFault.eventsOfType('session/notice')).toHaveLength(1); // 幂等防重不刷屏
    // 用户按指引执行 /plan off 退出故障态
    logFault.append('plan/mode', { state: 'inactive' });
    const r3 = reconcilePlanOnOpen({ log: logFault, dataDir });
    expect(r3).toEqual({ state: 'inactive', needsReviewReplay: false, reconciled: false });
    expect(logFault.eventsOfType('session/notice')).toHaveLength(1);

    // 2) 子形 B（mode{inactive} 已落但缺注入且缺 blob）：重开幂等不刷屏；后续新对话后不再报故障
    const logSubB = new SessionLog({ sessionId: 's-tail-subb' });
    logSubB.append('plan/mode', { state: 'exit-pending' });
    logSubB.append('plan/approved', { sha256: fakeSha });
    logSubB.append('plan/mode', { state: 'inactive' });
    expect(reconcilePlanOnOpen({ log: logSubB, dataDir }).fault).toBe('PLAN_SNAPSHOT_MISSING');
    expect(logSubB.eventsOfType('session/notice')).toHaveLength(1);
    expect(reconcilePlanOnOpen({ log: logSubB, dataDir }).fault).toBe('PLAN_SNAPSHOT_MISSING');
    expect(logSubB.eventsOfType('session/notice')).toHaveLength(1);
    logSubB.append('turn/start', {});
    logSubB.append('user/message', { content: '继续常规对话', source: 'user' });
    expect(reconcilePlanOnOpen({ log: logSubB, dataDir })).toEqual({
      state: 'inactive',
      needsReviewReplay: false,
      reconciled: false,
    });

    // 3) 陈年未注入批准后已有新对话（非末段半组）：即使 blob 仍在盘上也绝不向新对话尾幽灵补投
    const logStale = new SessionLog({ sessionId: 's-tail-stale' });
    const staleBlob = writePlanBlobImmutable(dataDir, logStale.sessionId, Buffer.from('# 陈年旧计划', 'utf8'));
    logStale.append('plan/mode', { state: 'exit-pending' });
    logStale.append('plan/approved', { sha256: staleBlob.sha256 });
    logStale.append('plan/mode', { state: 'inactive' });
    logStale.append('turn/start', {});
    logStale.append('user/message', { content: '几十轮后的新问题', source: 'user' });
    logStale.append('assistant/message', { content: [{ type: 'text', text: '回答' }], stopReason: 'stop' });
    logStale.append('turn/end', { reason: 'completed' });
    const beforeUsers = logStale.eventsOfType('user/message').length;
    expect(reconcilePlanOnOpen({ log: logStale, dataDir })).toEqual({
      state: 'inactive',
      needsReviewReplay: false,
      reconciled: false,
    });
    expect(logStale.eventsOfType('user/message')).toHaveLength(beforeUsers);

    // 4) ExitPlanMode 批准事务落完 + 同批兄弟工具审计（gate/decision）与收尾（tool/result、turn/end、llm/usage、compaction/skip）后崩溃 → 仍属末段半组，精准补投一次
    const logClosed = new SessionLog({ sessionId: 's-tail-closed-tool' });
    const closedBlob = writePlanBlobImmutable(dataDir, logClosed.sessionId, Buffer.from('# 待补投计划', 'utf8'));
    logClosed.append('plan/mode', { state: 'exit-pending' });
    logClosed.append('plan/reviewed', { outcome: 'approve' });
    const approvedClosed = logClosed.append('plan/approved', { sha256: closedBlob.sha256 });
    logClosed.append('plan/mode', { state: 'inactive' });
    logClosed.append('gate/decision', { toolCallId: 'tc-sib', decision: 'allow', reason: 'read' });
    logClosed.append('tool/result', { toolCallId: 'tc-exit', content: [{ type: 'text', text: 'ok' }] });
    logClosed.append('turn/end', { reason: 'completed' });
    logClosed.append('llm/usage', { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 15 });
    logClosed.append('compaction/skip', { reason: 'below-threshold' });
    const rClosed = reconcilePlanOnOpen({ log: logClosed, dataDir });
    expect(rClosed).toMatchObject({ state: 'inactive', reconciled: true });
    expect(hasApprovedPlanInjection(logClosed.events(), approvedClosed.seq)).toBe(true);

    // 5) PLAN_SNAPSHOT_TOO_LARGE 纵深故障通知后用户 /plan off → 不再重复告警（m-R2-1 + n-R2-2）
    const logTooLarge = new SessionLog({ sessionId: 's-tail-large' });
    const over60k = `${'计'.repeat(19_500)}\n${'"\n'.repeat(1_500)}`;
    const largeBlob = writePlanBlobImmutable(dataDir, logTooLarge.sessionId, Buffer.from(over60k, 'utf8'));
    logTooLarge.append('plan/mode', { state: 'exit-pending' });
    logTooLarge.append('plan/approved', { sha256: largeBlob.sha256 });
    const rLarge1 = reconcilePlanOnOpen({ log: logTooLarge, dataDir });
    expect(rLarge1.wroteNotice).toBe(true);
    expect(logTooLarge.eventsOfType('session/notice')).toHaveLength(1);
    // 二次重开去重不刷屏
    const rLarge2 = reconcilePlanOnOpen({ log: logTooLarge, dataDir });
    expect(rLarge2.wroteNotice).toBeUndefined();
    expect(logTooLarge.eventsOfType('session/notice')).toHaveLength(1);
    // 用户执行 /plan off 退出故障态后重开 → 零告警
    logTooLarge.append('plan/mode', { state: 'inactive' });
    const rLarge3 = reconcilePlanOnOpen({ log: logTooLarge, dataDir });
    expect(rLarge3).toEqual({ state: 'inactive', needsReviewReplay: false, reconciled: false });
  });
});
