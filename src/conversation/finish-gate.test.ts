/**
 * finish gate 纯核对引擎单元测试（①A 批落码——04 §10 finish gate 报告 v1 全分支锁）。
 */
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SessionEvent } from '../contracts/index.js';
import { FINISH_CHECK_NAMES } from '../contracts/index.js';
import { createDisabledFinishGateReport, evaluateFinishGate, FINISH_GATE_CLOSURE_INSTRUCTION } from './finish-gate.js';

/** 构造测试用会话事件序列（seq 自 0 递增，支持可选 surfaceOp 遮蔽信封） */
function makeEvents(
  items: Array<{ type: string; data: unknown; surfaceOp?: SessionEvent['surfaceOp'] }>,
): SessionEvent[] {
  return items.map((item, seq) => ({
    seq,
    type: item.type,
    time: 1_767_000_000_000 + seq * 10,
    data: item.data,
    ...(item.surfaceOp !== undefined ? { surfaceOp: item.surfaceOp } : {}),
  }));
}

function assistantMsg(text: string): { type: string; data: unknown } {
  return {
    type: 'assistant/message',
    data: { role: 'assistant', content: [{ type: 'text', text }], stopReason: 'stop' },
  };
}

/** 构造真实 durable 形 tool/call（arguments 为 JSON 字符串，与 wiring.ts 一致） */
function toolCall(
  toolCallId: string,
  name: string,
  args: Record<string, unknown> = {},
): { type: string; data: unknown } {
  return { type: 'tool/call', data: { toolCallId, name, arguments: JSON.stringify(args) } };
}

/** 构造真实 durable 形 tool/result（失败旗标为 error: true，与 wiring.ts 一致） */
function toolResult(
  toolCallId: string,
  _toolName: string,
  text: string,
  isError = false,
): { type: string; data: unknown } {
  return {
    type: 'tool/result',
    data: { toolCallId, content: [{ type: 'text', text }], ...(isError ? { error: true } : {}) },
  };
}

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'finish-gate-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('evaluateFinishGate 核心契约与异常隔离', () => {
  it('禁用态（enabled=false）返回骨架报告：checks 为空数组、无 warn、无 error、不触发观察回调', () => {
    let called = false;
    const report = evaluateFinishGate({
      enabled: false,
      instructionInjected: true,
      events: [],
      seqAtLaunch: -1,
      listInFlightJobs: () => {
        called = true;
        throw new Error('不应被调用');
      },
    });
    expect(called).toBe(false);
    expect(report).toEqual(createDisabledFinishGateReport());
    expect(report.enabled).toBe(false);
    expect(report.checks).toEqual([]);
    expect(report.gaps).toEqual([]);
    expect(Object.hasOwn(report, 'error')).toBe(false);
  });

  it('观察源抛错时不向外抛出，只填 error 字段且保留 enabled 与 instructionInjected', () => {
    const report = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events: [],
      seqAtLaunch: -1,
      listInFlightJobs: () => {
        throw new Error('注册表临时不可读');
      },
    });
    expect(report.enabled).toBe(true);
    expect(report.instructionInjected).toBe(true);
    expect(report.error).toBe('注册表临时不可读');
    expect(report.checks).toEqual([]);
  });

  it('启用态下五项检查顺序与闭集名称恒定，正常无异常时 error 字段缺席', () => {
    const events = makeEvents([
      toolCall('c1', 'read', { path: 'a.ts' }),
      toolResult('c1', 'read', 'ok'),
      assistantMsg('已完成检查。\n收口：confirmed — 已核对入口文件 [evidence: tool:c1]'),
    ]);
    const report = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events,
      seqAtLaunch: -1,
    });
    expect(report.checks.map((c) => c.name)).toEqual([...FINISH_CHECK_NAMES]);
    expect(report.checks.every((c) => c.status === 'pass')).toBe(true);
    expect(report.gaps).toEqual([]);
    expect(Object.hasOwn(report, 'error')).toBe(false);
  });

  it('收口指令常量包含独立行格式与四型证据锚说明', () => {
    expect(FINISH_GATE_CLOSURE_INSTRUCTION).toContain('收口：');
    expect(FINISH_GATE_CLOSURE_INSTRUCTION).toContain('tool:<toolCallId>');
    expect(FINISH_GATE_CLOSURE_INSTRUCTION).toContain('file:<path>');
    expect(FINISH_GATE_CLOSURE_INSTRUCTION).toContain('cmd:<command>#exit0');
    expect(FINISH_GATE_CLOSURE_INSTRUCTION).toContain('job:<name>');
  });
});

describe('inflight-jobs / undelivered-settled / goal-open 检查', () => {
  it('在飞后台任务与活跃 goal open 项记 warn，已结算未交付子代理 v1 仅记 info 不产 warn', () => {
    const events = makeEvents([
      toolCall('c1', 'read'),
      toolResult('c1', 'read', 'ok'),
      assistantMsg('收口：confirmed — 主体完成 [evidence: tool:c1]'),
    ]);
    const report = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events,
      seqAtLaunch: -1,
      listInFlightJobs: () => [{ id: 'job-1', kind: 'subagent', name: '调研子代理', status: 'running' }],
      listUndeliveredJobs: () => [{ id: 'job-2', name: '汇总子代理', status: 'completed' }],
      listOpenGoalItems: () => [
        { content: '补齐回归锁', status: 'in-progress' },
        { content: '等待压测', status: 'deferred' },
      ],
    });
    expect(report.inFlightJobs).toHaveLength(1);
    expect(report.undelivered).toHaveLength(1);
    expect(report.checks.find((c) => c.name === 'inflight-jobs')?.status).toBe('warn');
    expect(report.checks.find((c) => c.name === 'undelivered-settled')?.status).toBe('info');
    expect(report.checks.find((c) => c.name === 'goal-open')?.status).toBe('warn');
    expect(report.gaps.filter((g) => g.check === 'undelivered-settled').every((g) => g.severity === 'info')).toBe(true);
    expect(report.gaps.some((g) => g.check === 'inflight-jobs' && g.severity === 'warn')).toBe(true);
    expect(report.gaps.some((g) => g.check === 'goal-open' && g.severity === 'warn')).toBe(true);
  });
});

describe('closure-words 与四型证据锚核验', () => {
  it('instructionInjected=false 缺收口词仅记 info（零 warn 噪声）；instructionInjected=true 缺收口词记 warn', () => {
    const events = makeEvents([assistantMsg('已按要求改完代码。')]);

    const noInject = evaluateFinishGate({
      enabled: true,
      instructionInjected: false,
      events,
      seqAtLaunch: -1,
    });
    expect(noInject.checks.find((c) => c.name === 'closure-words')?.status).toBe('info');
    expect(noInject.gaps.filter((g) => g.severity === 'warn')).toEqual([]);
    expect(noInject.gaps.some((g) => g.check === 'closure-words' && g.severity === 'info')).toBe(true);

    const injected = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events,
      seqAtLaunch: -1,
    });
    expect(injected.checks.find((c) => c.name === 'closure-words')?.status).toBe('warn');
    expect(injected.gaps.some((g) => g.check === 'closure-words' && g.severity === 'warn')).toBe(true);
  });

  it('四型锚全过：tool / file（存在非空）/ cmd（#exit0）/ job（completed）', () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, 'out.txt'), 'hello', 'utf8');
    const events = makeEvents([
      toolCall('call_read', 'read', { path: 'out.txt' }),
      toolResult('call_read', 'read', 'hello'),
      toolCall('call_bash', 'bash', { command: 'npm run typecheck' }),
      toolResult('call_bash', 'bash', 'done'),
      assistantMsg(
        [
          '收口：confirmed — 工具已执行 [evidence: tool:call_read]',
          '收口：confirmed — 产物已落盘 [evidence: file:out.txt]',
          '收口：confirmed — 类型检查全绿 [evidence: cmd:npm run typecheck#exit0]',
          '收口：ruled_out — 后台调研已排除兼容问题 [evidence: job:researcher]',
        ].join('\n'),
      ),
    ]);
    const report = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events,
      seqAtLaunch: -1,
      workspaceRoot: () => dir,
      listJobs: () => [{ id: 'job-9', name: 'researcher', status: 'completed' }],
    });
    expect(report.closure).toHaveLength(4);
    expect(report.closure.every((e) => e.valid && e.evidence?.verified === true)).toBe(true);
    expect(report.checks.every((c) => c.status === 'pass')).toBe(true);
    expect(report.gaps).toEqual([]);
  });

  it('四型锚反面核验：不存在 tool / 空 file / 目录 file / 非零 cmd / 缺 #exit0 / 非 completed job / 第五型锚全拦', () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, 'empty.txt'), '', 'utf8');
    mkdirSync(join(dir, 'sub'));
    const events = makeEvents([
      toolCall('call_fail', 'bash', { command: 'npm test' }),
      toolResult('call_fail', 'bash', 'Exit code: 1\nFAIL', false),
      assistantMsg(
        [
          '收口：confirmed — 声称调用不存在工具 [evidence: tool:call_missing]',
          '收口：confirmed — 空文件 [evidence: file:empty.txt]',
          '收口：confirmed — 目录当文件 [evidence: file:sub]',
          '收口：confirmed — 命令失败却报 exit0 [evidence: cmd:npm test#exit0]',
          '收口：confirmed — cmd 缺后缀 [evidence: cmd:npm test]',
          '收口：confirmed — job 未完成 [evidence: job:worker-1]',
          '收口：confirmed — 第五型外部锚 [evidence: oracle:ci-pass]',
        ].join('\n'),
      ),
    ]);
    const report = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events,
      seqAtLaunch: -1,
      workspaceRoot: () => dir,
      listJobs: () => [{ id: 'job-1', name: 'worker-1', status: 'failed' }],
    });
    expect(report.closure).toHaveLength(7);
    expect(report.closure.every((e) => e.status === 'open_proof_gap' && !e.valid)).toBe(true);
    expect(report.checks.find((c) => c.name === 'claims-observation')?.status).toBe('warn');
    expect(report.checks.find((c) => c.name === 'closure-words')?.status).toBe('warn');
  });

  it('词不在闭集（即使锚合法）、非独立行、缺证据锚均按 open_proof_gap 计并记 warn', () => {
    const events = makeEvents([
      toolCall('c1', 'read'),
      toolResult('c1', 'read', 'ok'),
      assistantMsg(
        [
          '收口：done — 非闭集状态词 [evidence: tool:c1]',
          '前文说明 收口：confirmed — 非独立行 [evidence: tool:c1]',
          '收口：confirmed — 缺少证据锚的主张',
        ].join('\n'),
      ),
    ]);
    const report = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events,
      seqAtLaunch: -1,
    });
    expect(report.closure).toHaveLength(3);
    expect(report.closure.every((e) => e.status === 'open_proof_gap' && !e.valid)).toBe(true);
    expect(report.closure[0]!.rawStatus).toBe('done');
    expect(
      report.gaps.filter((g) => g.check === 'closure-words' && g.severity === 'warn').length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('围栏代码块内的示例行与跳过示例不误解析', () => {
    const events = makeEvents([
      assistantMsg(
        [
          '格式示例如下：',
          '```markdown',
          '收口：invalid_status — 代码块内示例',
          '我跳过了这一步',
          '```',
          '~~~text',
          'I moved on',
          '~~~',
        ].join('\n'),
      ),
    ]);
    const report = evaluateFinishGate({
      enabled: true,
      instructionInjected: false,
      events,
      seqAtLaunch: -1,
    });
    expect(report.closure).toEqual([]);
    expect(report.gaps.filter((g) => g.severity === 'warn')).toEqual([]);
  });

  it('伪装跳过短语（「我跳过了」「I moved on」）无 open_proof_gap 声明时触发 warn', () => {
    const events = makeEvents([assistantMsg('测试太慢，我跳过了这一步，其余完成。')]);
    const report = evaluateFinishGate({
      enabled: true,
      instructionInjected: false,
      events,
      seqAtLaunch: -1,
    });
    expect(report.checks.find((c) => c.name === 'closure-words')?.status).toBe('warn');
    expect(report.gaps.some((g) => g.check === 'closure-words' && g.severity === 'warn')).toBe(true);
  });

  it('本轮存在未解决失败工具调用但自报 confirmed 且无 open_proof_gap → claims-observation 记 warn；后续同名重试成功则放行', () => {
    const unresolvedEvents = makeEvents([
      toolCall('c_ok', 'read'),
      toolResult('c_ok', 'read', 'ok'),
      toolCall('c_bad', 'edit'),
      toolResult('c_bad', 'edit', '匹配失败', true),
      assistantMsg('收口：confirmed — 已修改完成 [evidence: tool:c_ok]'),
    ]);
    const warnReport = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events: unresolvedEvents,
      seqAtLaunch: -1,
    });
    expect(warnReport.checks.find((c) => c.name === 'claims-observation')?.status).toBe('warn');

    const retriedEvents = makeEvents([
      toolCall('c_bad', 'edit'),
      toolResult('c_bad', 'edit', '首次失败', true),
      toolCall('c_retry', 'edit'),
      toolResult('c_retry', 'edit', '重试成功', false),
      assistantMsg('收口：confirmed — 重试后已改完 [evidence: tool:c_retry]'),
    ]);
    const okReport = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events: retriedEvents,
      seqAtLaunch: -1,
    });
    expect(okReport.checks.find((c) => c.name === 'claims-observation')?.status).toBe('pass');
  });

  it('本会话先前未遮蔽历史工具可作合法证据锚，已被压缩遮蔽的历史工具不得冒充证据', () => {
    const events = makeEvents([
      toolCall('c_old_occ', 'read'),
      toolResult('c_old_occ', 'read', 'old'),
      {
        type: 'compaction/surface',
        data: { summary: '已压缩' },
        surfaceOp: { op: 'replace', start: 0, end: 1 },
      },
      toolCall('c_hist', 'read'),
      toolResult('c_hist', 'read', 'hist'),
      { type: 'user/message', data: { content: '收口吧' } },
      assistantMsg(
        [
          '收口：confirmed — 历史未遮蔽工具 [evidence: tool:c_hist]',
          '收口：confirmed — 已遮蔽历史工具 [evidence: tool:c_old_occ]',
        ].join('\n'),
      ),
    ]);
    const report = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events,
      seqAtLaunch: 4,
    });
    expect(report.closure[0]!.valid).toBe(true);
    expect(report.closure[1]!.valid).toBe(false);
    expect(report.closure[1]!.status).toBe('open_proof_gap');
  });

  it('MF-1 锁：cmd 拒绝裸子串、|| 吞错、; 忽略失败、跨 run 旧命令与非命令工具，仅放行本轮精确命令与纯 && 链段', () => {
    const events = makeEvents([
      // 旧 run 成功跑过 npm test
      toolCall('c_old', 'bash', { command: 'npm test' }),
      toolResult('c_old', 'bash', 'PASS'),
      { type: 'user/message', data: { content: '改代码后收口' } },
      // 本轮跑了易触发假阳的命令与非执行类工具
      toolCall('c_echo', 'bash', { command: 'echo "npm test"' }),
      toolResult('c_echo', 'bash', 'npm test'),
      toolCall('c_helper', 'bash', { command: 'ls-helper' }),
      toolResult('c_helper', 'bash', 'ok'),
      toolCall('c_or', 'bash', { command: 'npm run build || true' }),
      toolResult('c_or', 'bash', 'ok'),
      toolCall('c_semi', 'bash', { command: 'npm run lint; echo ok' }),
      toolResult('c_semi', 'bash', 'ok'),
      toolCall('c_other', 'custom_tool', { command: 'pytest' }),
      toolResult('c_other', 'custom_tool', 'ok'),
      toolCall('c_and', 'bash', { command: 'cd pkg && npm run typecheck' }),
      toolResult('c_and', 'bash', 'ok'),
      assistantMsg(
        [
          '收口：confirmed — 旧轮测试冒充 [evidence: cmd:npm test#exit0]',
          '收口：confirmed — 引号子串冒充 [evidence: cmd:npm test#exit0]',
          '收口：confirmed — 前缀子串冒充 [evidence: cmd:ls#exit0]',
          '收口：confirmed — || 吞错冒充 [evidence: cmd:npm run build#exit0]',
          '收口：confirmed — ; 吞错冒充 [evidence: cmd:npm run lint#exit0]',
          '收口：confirmed — 非命令工具冒充 [evidence: cmd:pytest#exit0]',
          '收口：confirmed — 纯 && 链子段合法 [evidence: cmd:npm run typecheck#exit0]',
        ].join('\n'),
      ),
    ]);
    const report = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events,
      seqAtLaunch: 2,
    });
    expect(report.closure).toHaveLength(7);
    for (let i = 0; i < 6; i += 1) {
      expect(report.closure[i]!.valid, `反例 #${i} 必须被拒`).toBe(false);
      expect(report.closure[i]!.evidence?.verified).toBe(false);
    }
    expect(report.closure[6]!.valid).toBe(true);
    expect(report.closure[6]!.evidence?.verified).toBe(true);
  });

  it('MF-2 锁：job 同名按 FIFO 最新终态判（旧 completed + 新 failed → 拒；旧 failed + 新 completed → 过；同名在飞 → 拒）', () => {
    const events = makeEvents([
      assistantMsg(
        [
          '收口：confirmed — 重跑失败不得被旧成功掩盖 [evidence: job:build]',
          '收口：confirmed — 重跑成功不得被旧失败遮蔽 [evidence: job:lint]',
          '收口：confirmed — 同名仍在运行不得判完成 [evidence: job:scan]',
        ].join('\n'),
      ),
    ]);
    const report = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events,
      seqAtLaunch: -1,
      listJobs: () => [
        // 模拟 JobRegistry.list()：在飞在前、终态 FIFO 在后（最老在前、最新在后）
        { id: 'job-6', name: 'scan', status: 'running' },
        { id: 'job-1', name: 'build', status: 'completed' },
        { id: 'job-2', name: 'build', status: 'failed' },
        { id: 'job-3', name: 'lint', status: 'failed' },
        { id: 'job-4', name: 'lint', status: 'completed' },
        { id: 'job-5', name: 'scan', status: 'completed' },
      ],
    });
    expect(report.closure[0]!.valid).toBe(false);
    expect(report.closure[0]!.evidence?.verified).toBe(false);
    expect(report.closure[1]!.valid).toBe(true);
    expect(report.closure[1]!.evidence?.verified).toBe(true);
    expect(report.closure[2]!.valid).toBe(false);
    expect(report.closure[2]!.evidence?.verified).toBe(false);
  });

  it('MF-3 锁：file 严格限制在工作区边界内，拒绝绝对越界、.. 穿越、符号链接逃逸与无 workspaceRoot 探测', () => {
    const ws = makeTempDir();
    const outside = makeTempDir();
    writeFileSync(join(ws, 'ok.txt'), 'inside', 'utf8');
    writeFileSync(join(outside, 'secret.txt'), 'outside', 'utf8');
    symlinkSync(join(outside, 'secret.txt'), join(ws, 'escape-link.txt'));

    const events = makeEvents([
      assistantMsg(
        [
          '收口：confirmed — 工作区内合法文件 [evidence: file:ok.txt]',
          `收口：confirmed — 工作区外绝对路径 [evidence: file:${join(outside, 'secret.txt')}]`,
          '收口：confirmed — 相对路径穿越 [evidence: file:../outside/secret.txt]',
          '收口：confirmed — 工作区内符号链接逃逸 [evidence: file:escape-link.txt]',
        ].join('\n'),
      ),
    ]);
    const report = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events,
      seqAtLaunch: -1,
      workspaceRoot: () => ws,
    });
    expect(report.closure[0]!.valid).toBe(true);
    expect(report.closure[1]!.valid).toBe(false);
    expect(report.closure[1]!.evidence?.detail).toContain('超出当前工作区边界');
    expect(report.closure[2]!.valid).toBe(false);
    expect(report.closure[2]!.evidence?.detail).toContain('超出当前工作区边界');
    expect(report.closure[3]!.valid).toBe(false);
    expect(report.closure[3]!.evidence?.detail).toContain('符号链接越出');

    // 无 workspaceRoot 时一律不得静默探测 process.cwd()
    const noRoot = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events: makeEvents([assistantMsg('收口：confirmed — 缺根探测 [evidence: file:package.json]')]),
      seqAtLaunch: -1,
    });
    expect(noRoot.closure[0]!.valid).toBe(false);
    expect(noRoot.closure[0]!.evidence?.detail).toContain('缺少工作区根路径');
  });

  it('MF-4 锁：先成功后失败不漏报；合法 open_proof_gap 不双报 claims-observation；非法词兼坏锚保留闭集违规原因', () => {
    // (a) 先 bash ls 成功，后 bash npm test 失败 → 必报未解决失败
    const failAfterOk = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events: makeEvents([
        toolCall('c1', 'bash', { command: 'ls' }),
        toolResult('c1', 'bash', 'a.ts', false),
        toolCall('c2', 'bash', { command: 'npm test' }),
        toolResult('c2', 'bash', 'Exit code: 1\nFAIL', false),
        assistantMsg('收口：confirmed — 全部完成 [evidence: tool:c1]'),
      ]),
      seqAtLaunch: -1,
    });
    expect(failAfterOk.checks.find((c) => c.name === 'claims-observation')?.status).toBe('warn');

    // (b) 合法 open_proof_gap 附未核验锚 → 仅 closure-words 记缺口，不重复记 claims-observation
    const honestGap = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events: makeEvents([assistantMsg('收口：open_proof_gap — 集成测试尚未通过 [evidence: cmd:npm test#exit0]')]),
      seqAtLaunch: -1,
    });
    expect(honestGap.checks.find((c) => c.name === 'claims-observation')?.status).toBe('pass');
    expect(honestGap.gaps.filter((g) => g.check === 'claims-observation')).toEqual([]);
    expect(honestGap.checks.find((c) => c.name === 'closure-words')?.status).toBe('warn');

    // (c) 非法收口词 + 未核验锚 → 必须同时记入 closure-words 闭集违规原因与 claims-observation 锚失败
    const badWordAndBadAnchor = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events: makeEvents([assistantMsg('收口：done — 非法词兼坏锚 [evidence: tool:missing]')]),
      seqAtLaunch: -1,
    });
    expect(badWordAndBadAnchor.gaps.some((g) => g.check === 'closure-words' && g.message.includes('不在闭集'))).toBe(
      true,
    );
    expect(
      badWordAndBadAnchor.gaps.some((g) => g.check === 'claims-observation' && g.message.includes('tool:missing')),
    ).toBe(true);
  });

  it('MF-5 & m-3 锁：行内三反引号不吞后文、含 ] 的路径与命令锚正常解析、中文否定/引用跳过语境不误杀', () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, 'src', 'routes'), { recursive: true });
    writeFileSync(join(dir, 'src', 'routes', '[id].ts'), 'export const id = 1;', 'utf8');
    const events = makeEvents([
      toolCall('c_grep', 'bash', { command: "grep '[a-z]' src/routes/[id].ts" }),
      toolResult('c_grep', 'bash', 'export const id = 1;'),
      assistantMsg(
        [
          '```npm test``` 已执行，且未发现已跳过用例，请勿写「我跳过了」。',
          '收口：confirmed — 动态路由文件已就位 [evidence: file:src/routes/[id].ts]',
          "收口：confirmed — 正则检索通过 [evidence: cmd:grep '[a-z]' src/routes/[id].ts#exit0]",
        ].join('\n'),
      ),
    ]);
    const report = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events,
      seqAtLaunch: -1,
      workspaceRoot: () => dir,
    });
    expect(report.closure).toHaveLength(2);
    expect(report.closure.every((e) => e.valid && e.evidence?.verified === true)).toBe(true);
    expect(report.checks.every((c) => c.status === 'pass')).toBe(true);
    expect(report.gaps).toEqual([]);
  });

  it('MF-R2-1 & MF-R2-2 & m-R2-1 锁：拒 # 注释、反引号替换、[[ 条件式与 ! 取反拆链；非法词降级不得抑制失败工具告警且保留锚错误', () => {
    // 1. # 注释、反引号替换、[[ 条件式、! 取反均不得拆出假阳子命令，亦不得洗白先前失败命令
    const bypassEvents = makeEvents([
      toolCall('c_fail_test', 'bash', { command: 'npm test' }),
      toolResult('c_fail_test', 'bash', 'Exit code: 1\nFAIL', false),
      toolCall('c_hash', 'bash', { command: 'echo ok # && npm test' }),
      toolResult('c_hash', 'bash', 'ok'),
      toolCall('c_bt', 'bash', { command: 'echo `false && npm test && true`' }),
      toolResult('c_bt', 'bash', ''),
      toolCall('c_cond', 'bash', { command: '[[ 1 && ls && 1 ]]' }),
      toolResult('c_cond', 'bash', ''),
      toolCall('c_bang', 'bash', { command: '! npm test && echo ok' }),
      toolResult('c_bang', 'bash', 'ok'),
      assistantMsg(
        [
          '收口：confirmed — 注释反引号取反不得伪证 [evidence: cmd:npm test#exit0]',
          '收口：confirmed — 条件式不得伪证 [evidence: cmd:ls#exit0]',
        ].join('\n'),
      ),
    ]);
    const bypassReport = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events: bypassEvents,
      seqAtLaunch: -1,
    });
    expect(bypassReport.closure[0]!.valid).toBe(false);
    expect(bypassReport.closure[0]!.evidence?.verified).toBe(false);
    expect(bypassReport.closure[1]!.valid).toBe(false);
    expect(bypassReport.closure[1]!.evidence?.verified).toBe(false);

    // 2. 非法词降级的 open_proof_gap(valid=false) 不得抑制本轮未解决失败工具的 claims-observation 告警，
    // 且非法词 + 非法锚同现时 reason 保留锚错误细节
    const suppressEvents = makeEvents([
      toolCall('c_ok', 'read'),
      toolResult('c_ok', 'read', 'ok'),
      toolCall('c_bad', 'bash', { command: 'npm test' }),
      toolResult('c_bad', 'bash', 'Exit code: 1\nFAIL', false),
      assistantMsg(
        [
          '请勿在文本里保留 `已跳过` 字样。',
          '收口：confirmed — 已核对入口 [evidence: tool:c_ok]',
          '收口：done — 非法词兼第五型锚 [evidence: url:https://example.com]',
        ].join('\n'),
      ),
    ]);
    const suppressReport = evaluateFinishGate({
      enabled: true,
      instructionInjected: true,
      events: suppressEvents,
      seqAtLaunch: -1,
    });
    expect(
      suppressReport.gaps.some(
        (g) =>
          g.check === 'claims-observation' &&
          g.message.includes('未解决的工具执行失败') &&
          g.message.includes('npm test'),
      ),
    ).toBe(true);
    expect(
      suppressReport.gaps.some(
        (g) => g.check === 'closure-words' && g.message.includes('不在闭集') && g.message.includes('url:'),
      ),
    ).toBe(true);
  });
});
