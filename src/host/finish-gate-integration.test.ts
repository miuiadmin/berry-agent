/**
 * ①A finish gate 组合根全栈 + TUI 呈现集成回归锁（04 §10 / 08 §5.2）。
 *
 * 覆盖：
 * 1. createConversationStack 默认挂载 finish gate，completed 经 channels 信封带出 finishGate，
 *    aborted 不带；
 * 2. assembleHostStack 真装配组合根：晚绑定 JobRegistry 实时检出本会话仍在运行任务，
 *    任务完成后 job:<name> 证据锚核验通过；
 * 3. TuiBackend 消费位：带 warn / error 的 agent_end(completed) 呈现一行告警摘要，
 *    纯 info 与禁用骨架报告零额外告警行。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';
import type { AgentEvent } from '../agent/index.js';
import type { FinishGateReport, SessionEnvelope } from '../contracts/index.js';
import type { JobRegistry } from '../../plugins/subagent/index.js';
import { fauxProvider } from '../llm/index.js';
import { MemoryTerminalIO } from '../channels/engine/index.js';
import { TuiBackend } from '../channels/tui/backend/tui-backend.js';
import { createHostRuntime } from './runtime.js';
import { createConversationStack } from './conversation-stack.js';
import { assembleHostStack } from './assembly.js';

function fauxMessage(text: string, stopReason: PiAssistantMessage['stopReason'] = 'stop'): PiAssistantMessage {
  return {
    role: 'assistant',
    content: text !== '' ? [{ type: 'text', text }] : [],
    api: 'openai-responses',
    provider: 'faux-fg',
    model: 'm1',
    usage: {
      input: 10,
      output: 5,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 15,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason,
    timestamp: Date.now(),
  };
}

const tempDirs: string[] = [];
function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'berry-fg-int-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('createConversationStack finish gate 默认装配与信封透传', () => {
  it('completed 经 channels 信封带出 finishGate（默认 enabled=true、instructionInjected=false）；aborted 不带', async () => {
    const rt = createHostRuntime({ memory: true });
    const faux = fauxProvider({ provider: 'faux-fg', models: [{ id: 'm1' }] });
    faux.setResponses([() => fauxMessage('已完成'), () => fauxMessage('', 'aborted')]);
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-fg/m1',
      env: {},
    });
    const envelopes: SessionEnvelope[] = [];
    stack.channels.addBackend({
      id: 'probe',
      capabilities: {
        notify: true,
        confirm: false,
        select: false,
        input: false,
        approval: false,
        setStatus: true,
        setWidget: false,
      },
      hasAudience: () => true,
      onEnvelope: (env) => envelopes.push(env),
      onRepaint: () => {},
      notify: () => {},
      setStatus: () => {},
    });
    const opened = stack.manager.create();
    await opened.driver.submit('第一轮');
    await opened.driver.submit('第二轮');

    const agentEnds = envelopes
      .filter((e) => e.event.type === 'agent_end')
      .map((e) => e.event as Extract<AgentEvent, { type: 'agent_end' }>);

    expect(agentEnds).toHaveLength(2);
    expect(agentEnds[0]!.status).toBe('completed');
    expect(agentEnds[0]!.finishGate).toBeDefined();
    expect(agentEnds[0]!.finishGate!.enabled).toBe(true);
    expect(agentEnds[0]!.finishGate!.instructionInjected).toBe(false);
    expect(agentEnds[0]!.finishGate!.checks).toHaveLength(5);

    expect(agentEnds[1]!.status).toBe('aborted');
    expect(Object.hasOwn(agentEnds[1]!, 'finishGate')).toBe(false);
    await rt.shutdown();
  });
});

describe('assembleHostStack 真装配根 × JobRegistry 晚绑定核对', () => {
  it('后台任务仍在运行时 completed 报 inflight-jobs warn；任务完成后 job:<name> 锚核验通过', async () => {
    const dataDir = makeTmpDir();
    const faux = fauxProvider({ provider: 'faux-fg', models: [{ id: 'm1' }] });
    faux.setResponses([
      () => fauxMessage('先回报一下阶段结果。'),
      () => fauxMessage('后台任务已收尾。\n收口：confirmed — 子代理调研已完成 [evidence: job:bg-research]'),
    ]);
    const res = await assembleHostStack({
      runtime: { dataDir },
      noPlugins: true,
      debug: false,
      version: 'test',
      providers: [faux.provider],
      model: 'faux-fg/m1',
      env: {},
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    try {
      const jobs = res.scope.tryGet<JobRegistry>('jobs');
      expect(jobs).toBeDefined();
      jobs!.registerKind('subagent');

      const opened = res.stack.manager.create();
      const ends: Array<Extract<AgentEvent, { type: 'agent_end' }>> = [];
      res.stack.channels.addBackend({
        id: 'probe-asm',
        capabilities: {
          notify: true,
          confirm: false,
          select: false,
          input: false,
          approval: false,
          setStatus: true,
          setWidget: false,
        },
        hasAudience: () => true,
        onEnvelope: (env) => {
          if (env.event.type === 'agent_end') {
            ends.push(env.event);
          }
        },
        onRepaint: () => {},
        notify: () => {},
        setStatus: () => {},
      });

      // 注册一条归属本会话且仍在运行的后台任务
      const handle = jobs!.register({ kind: 'subagent', name: 'bg-research', owner: opened.sessionId });
      const r1 = await opened.driver.submit('检查进度');
      expect(r1.status).toBe('completed');
      expect(ends).toHaveLength(1);
      expect(ends[0]!.finishGate?.inFlightJobs).toEqual([
        { id: handle.entry.id, kind: 'subagent', name: 'bg-research', status: 'running' },
      ]);
      expect(ends[0]!.finishGate?.checks.find((c) => c.name === 'inflight-jobs')?.status).toBe('warn');

      // 结算后台任务后再次提交，验证 job:<name> 证据锚核验通过且 inflight-jobs 变 pass
      handle.settle({ status: 'completed' });
      const r2 = await opened.driver.submit('正式收口');
      expect(r2.status).toBe('completed');
      expect(ends).toHaveLength(2);
      expect(ends[1]!.finishGate?.inFlightJobs).toEqual([]);
      expect(ends[1]!.finishGate?.checks.find((c) => c.name === 'inflight-jobs')?.status).toBe('pass');
      expect(ends[1]!.finishGate?.checks.find((c) => c.name === 'claims-observation')?.status).toBe('pass');
      expect(ends[1]!.finishGate?.closure[0]).toMatchObject({
        status: 'confirmed',
        valid: true,
        evidence: { kind: 'job', target: 'bg-research', verified: true },
      });
    } finally {
      await res.runtime.shutdown();
    }
  });
});

describe('TuiBackend finish gate 缺口摘要呈现', () => {
  function stripAnsi(raw: string): string {
    return raw.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
  }

  it('带 warn 或 error 的 finishGate 在 completed 渲染一行缺口摘要；纯 info 与禁用骨架零告警行', () => {
    const io = new MemoryTerminalIO(100, 20);
    const backend = new TuiBackend(io, {
      sessionId: 's-tui-fg',
    });
    backend.start();
    try {
      const feedEnd = (finishGate: FinishGateReport): string => {
        const before = io.frames.length;
        backend.onEnvelope({ sessionId: 's-tui-fg', event: { type: 'agent_start' } }, true);
        backend.onEnvelope(
          {
            sessionId: 's-tui-fg',
            event: { type: 'agent_end', status: 'completed', durationMs: 500, finishGate },
          },
          true,
        );
        return stripAnsi(io.frames.slice(before).join(''));
      };

      // 1. 禁用骨架报告：零告警行
      const outDisabled = feedEnd({
        enabled: false,
        instructionInjected: false,
        checks: [],
        inFlightJobs: [],
        undelivered: [],
        closure: [],
        gaps: [],
      });
      expect(outDisabled).not.toContain('收口核对');

      // 2. 纯 info（未注入指令缺收口词）：零告警行
      const outInfo = feedEnd({
        enabled: true,
        instructionInjected: false,
        checks: [{ name: 'closure-words', status: 'info', detail: '未注入收口指令' }],
        inFlightJobs: [],
        undelivered: [],
        closure: [],
        gaps: [{ check: 'closure-words', severity: 'info', message: '未注入收口指令，末条回复未含收口声明' }],
      });
      expect(outInfo).not.toContain('收口核对');

      // 3. 带 warn 缺口：呈现简洁告警摘要行
      const outWarn = feedEnd({
        enabled: true,
        instructionInjected: true,
        checks: [{ name: 'inflight-jobs', status: 'warn', detail: '仍有 1 个后台任务正在运行' }],
        inFlightJobs: [{ id: 'job-1', kind: 'subagent', name: 'worker', status: 'running' }],
        undelivered: [],
        closure: [],
        gaps: [{ check: 'inflight-jobs', severity: 'warn', message: '仍有 1 个后台任务正在运行：worker' }],
      });
      expect(outWarn).toContain('收口核对发现 1 项缺口');
      expect(outWarn).toContain('worker');

      // 4. 带 error 诊断（含换行）：折叠为单行再按视口折行呈现
      const outErr = feedEnd({
        enabled: true,
        instructionInjected: false,
        checks: [],
        inFlightJobs: [],
        undelivered: [],
        closure: [],
        gaps: [],
        error: '读表超时\n次行明细',
      });
      expect(outErr).toContain('收口核对执行异常');
      expect(outErr).toContain('读表超时 次行明细');

      // 5. 非聚焦会话的 warn 不得污染当前聚焦屏幕
      const beforeUnfocused = io.frames.length;
      backend.onEnvelope(
        {
          sessionId: 's-other-session',
          event: {
            type: 'agent_end',
            status: 'completed',
            durationMs: 200,
            finishGate: {
              enabled: true,
              instructionInjected: true,
              checks: [{ name: 'inflight-jobs', status: 'warn' }],
              inFlightJobs: [{ id: 'job-99', kind: 'subagent', name: 'other-bg', status: 'running' }],
              undelivered: [],
              closure: [],
              gaps: [{ check: 'inflight-jobs', severity: 'warn', message: '仍有 1 个后台任务正在运行：other-bg' }],
            },
          },
        },
        false,
      );
      expect(stripAnsi(io.frames.slice(beforeUnfocused).join(''))).not.toContain('other-bg');
    } finally {
      backend.stop();
    }
  });
});
