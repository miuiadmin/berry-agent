/**
 * ConversationDriver × finish gate 驱动层集成回归锁（①A 批落码——04 §10 / §2）。
 *
 * 覆盖：
 * 1. completed 终态产出 agent_end.finishGate 且不落 durable 日志；
 * 2. aborted / failed 终态不运行 finish gate 且 agent_end 严格不含 finishGate 字段；
 * 3. enabled=false 仍产出骨架报告（checks=[]、无 warn、不注入指令）；
 * 4. injectInstruction=true 走 preModelRequest 提醒槽进入消息尾瞬态层（不改 systemPrompt、不落 durable）；
 * 5. injectInstruction=false 缺失收口词仅记 info（零 warn 噪声）；
 * 6. 观察源异常只写 finishGate.error，绝不改判 failed；
 * 7. warn 不改判 runResult.status / agent_end.status；
 * 8. 真实工具执行 + 合规 tool 证据锚全通；goalScopeFor 自动推导活跃 goal open 项；
 * 9. context_transform 抛错时未送达请求不误置 instructionInjected。
 */
import { Type } from 'typebox';
import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '../agent/index.js';
import { EventDispatch, Scope } from '../context/index.js';
import type {
  AgentMessage,
  AgentTool,
  AssistantMessage,
  AssistantStream,
  AssistantStreamEvent,
  LlmContext,
  Message,
  StreamFn,
} from '../contracts/index.js';
import { isStandardMessage } from '../contracts/index.js';
import { SessionLog } from '../session/index.js';
import { ConversationDriver } from './driver.js';
import { FINISH_GATE_CLOSURE_INSTRUCTION } from './finish-gate.js';
import { CONTEXT_TRANSFORM_EVENT, type ConversationDriverOptions } from './types.js';

const ZERO_USAGE = { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 15 };

function assistant(overrides: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text: '答复完成' }],
    usage: ZERO_USAGE,
    stopReason: 'stop',
    timestamp: Date.now(),
    ...overrides,
  };
}

function makeStream(final: AssistantMessage): AssistantStream {
  return {
    async *[Symbol.asyncIterator](): AsyncIterator<AssistantStreamEvent> {
      yield { type: 'start', partial: { ...final, content: [] } };
      if (final.stopReason === 'error' || final.stopReason === 'aborted') {
        yield { type: 'error', reason: final.stopReason, error: final };
      } else {
        yield { type: 'done', reason: final.stopReason === 'toolUse' ? 'toolUse' : 'stop', message: final };
      }
    },
    result: async () => final,
  };
}

function scriptedStreamFn(scripts: AssistantMessage[], seen: LlmContext[]): StreamFn {
  let idx = 0;
  return (ctx) => {
    seen.push(ctx);
    const next = scripts[idx++];
    if (next === undefined) throw new Error(`脚本耗尽（第 ${idx} 次调用）`);
    return makeStream(next);
  };
}

const passthrough = (m: AgentMessage): Message | null => (isStandardMessage(m) ? m : null);

function makeReadTool(): AgentTool {
  return {
    name: 'read',
    description: '读取文件',
    parameters: Type.Object({ path: Type.String() }),
    execute: async () => ({ content: [{ type: 'text', text: 'file-content' }] }),
  };
}

function makeDriver(overrides: Partial<ConversationDriverOptions> & { scripts: AssistantMessage[] }): {
  driver: ConversationDriver;
  live: AgentEvent[];
  seen: LlmContext[];
  dispatch: EventDispatch;
  session: SessionLog;
} {
  const seen: LlmContext[] = [];
  const live: AgentEvent[] = [];
  const dispatch = new EventDispatch();
  const session = new SessionLog({ sessionId: 's-fg-driver' });
  const { scripts, ...rest } = overrides;
  const driver = new ConversationDriver({
    session,
    scope: Scope.createRoot(),
    dispatch,
    streamFn: scriptedStreamFn(scripts, seen),
    convertToLlm: passthrough,
    model: 'test/model',
    systemPrompt: 'SYSTEM-PREFIX-FIXED',
    onEvent: (event) => void live.push(event),
    retry: { enabled: false, maxRetries: 0, baseDelayMs: 0 },
    ...rest,
  });
  return { driver, live, seen, dispatch, session };
}

function lastAgentEnd(live: readonly AgentEvent[]): Extract<AgentEvent, { type: 'agent_end' }> {
  const ends = live.filter((e): e is Extract<AgentEvent, { type: 'agent_end' }> => e.type === 'agent_end');
  expect(ends.length).toBeGreaterThan(0);
  return ends[ends.length - 1]!;
}

describe('ConversationDriver finish gate 驱动层集成', () => {
  it('completed 产出 agent_end.finishGate 且不落 durable 日志；injectInstruction=false 缺失收口词仅记 info', async () => {
    const { driver, live, seen, session } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '普通回答，无收口词。' }] })],
      finishGate: { enabled: true, injectInstruction: false },
    });
    const res = await driver.submit('帮我看一下');
    expect(res.status).toBe('completed');
    const end = lastAgentEnd(live);
    expect(end.finishGate).toBeDefined();
    expect(end.finishGate!.enabled).toBe(true);
    expect(end.finishGate!.instructionInjected).toBe(false);
    expect(end.finishGate!.checks.find((c) => c.name === 'closure-words')?.status).toBe('info');
    expect(end.finishGate!.gaps.filter((g) => g.severity === 'warn')).toEqual([]);
    // systemPrompt 不被污染、请求消息尾未注入收口指令
    expect(seen[0]!.systemPrompt).toBe('SYSTEM-PREFIX-FIXED');
    expect(JSON.stringify(seen[0]!.messages)).not.toContain(FINISH_GATE_CLOSURE_INSTRUCTION);
    // durable 零新词：报告不落事件流
    expect(session.events().some((e) => e.type.includes('finish'))).toBe(false);
  });

  it('aborted 与 failed 终态严格不运行 finish gate 且 agent_end 不带 finishGate 字段', async () => {
    const abortedRig = makeDriver({
      scripts: [assistant({ stopReason: 'aborted', content: [] })],
      finishGate: { enabled: true, injectInstruction: true },
    });
    const abortedRes = await abortedRig.driver.submit('中止测试');
    expect(abortedRes.status).toBe('aborted');
    expect(Object.hasOwn(lastAgentEnd(abortedRig.live), 'finishGate')).toBe(false);

    const failedRig = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'boom', content: [] })],
      finishGate: { enabled: true, injectInstruction: true },
    });
    const failedRes = await failedRig.driver.submit('失败测试');
    expect(failedRes.status).toBe('failed');
    expect(Object.hasOwn(lastAgentEnd(failedRig.live), 'finishGate')).toBe(false);
  });

  it('enabled=false 仍产出骨架报告（checks 为空、零 warn、不注入收口指令、无 error）', async () => {
    const { driver, live, seen } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '已答复' }] })],
      finishGate: { enabled: false, injectInstruction: true },
    });
    await driver.submit('测试禁用骨架');
    const end = lastAgentEnd(live);
    expect(end.finishGate).toEqual({
      enabled: false,
      instructionInjected: false,
      checks: [],
      inFlightJobs: [],
      undelivered: [],
      closure: [],
      gaps: [],
    });
    expect(Object.hasOwn(end.finishGate!, 'error')).toBe(false);
    expect(JSON.stringify(seen[0]!.messages)).not.toContain(FINISH_GATE_CLOSURE_INSTRUCTION);
  });

  it('injectInstruction=true 经瞬态尾注入（不改 systemPrompt、不落 durable）；无收口词记 warn、合规 tool 锚全 pass', async () => {
    // 场景 A：无收口词 → warn，但不改判 status
    const missingRig = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '没有写收口声明' }] })],
      finishGate: { enabled: true, injectInstruction: true },
    });
    const missingRes = await missingRig.driver.submit('请收尾');
    expect(missingRes.status).toBe('completed');
    expect(missingRig.seen[0]!.systemPrompt).toBe('SYSTEM-PREFIX-FIXED');
    expect(JSON.stringify(missingRig.seen[0]!.messages)).toContain(FINISH_GATE_CLOSURE_INSTRUCTION);
    // 收口指令属瞬态层，绝不落 durable user/message
    expect(
      missingRig.session
        .events()
        .filter((e) => e.type === 'user/message')
        .some((e) => JSON.stringify(e.data).includes(FINISH_GATE_CLOSURE_INSTRUCTION)),
    ).toBe(false);
    const missingEnd = lastAgentEnd(missingRig.live);
    expect(missingEnd.finishGate!.instructionInjected).toBe(true);
    expect(missingEnd.finishGate!.checks.find((c) => c.name === 'closure-words')?.status).toBe('warn');

    // 场景 B：真实工具执行 + 合法独立行 tool 锚 → 五项全 pass
    const okRig = makeDriver({
      tools: [makeReadTool()],
      scripts: [
        assistant({
          stopReason: 'toolUse',
          content: [{ type: 'toolCall', id: 'call_read_1', name: 'read', arguments: { path: 'index.ts' } }],
        }),
        assistant({
          stopReason: 'stop',
          content: [
            { type: 'text', text: '核查完毕。\n收口：confirmed — 已核对入口代码 [evidence: tool:call_read_1]' },
          ],
        }),
      ],
      finishGate: { enabled: true, injectInstruction: true },
    });
    const okRes = await okRig.driver.submit('读一下入口');
    expect(okRes.status).toBe('completed');
    const okEnd = lastAgentEnd(okRig.live);
    expect(okEnd.finishGate!.instructionInjected).toBe(true);
    expect(okEnd.finishGate!.checks.every((c) => c.status === 'pass')).toBe(true);
    expect(okEnd.finishGate!.gaps).toEqual([]);
  });

  it('观察源回调抛错时不改判 failed，只写 finishGate.error 字段', async () => {
    const { driver, live } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '正常完成' }] })],
      finishGate: {
        enabled: true,
        injectInstruction: false,
        listInFlightJobs: () => {
          throw new Error('后端任务表不可用');
        },
      },
    });
    const res = await driver.submit('运行');
    expect(res.status).toBe('completed');
    const end = lastAgentEnd(live);
    expect(end.status).toBe('completed');
    expect(end.finishGate?.error).toBe('后端任务表不可用');
    expect(end.finishGate?.checks).toEqual([]);
  });

  it('goalScopeFor 联动：自动经 foldTodoTable 检出活跃目标未完成项并记 goal-open warn（不改 status）', async () => {
    const { driver, live, session } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '阶段完成' }] })],
      goalScopeFor: () => ({ goalId: 'g-1', activatedSeq: 0 }),
      finishGate: { enabled: true, injectInstruction: false },
    });
    session.append('todo/write', {
      items: [
        { status: 'completed', content: '已完成项' },
        { status: 'in-progress', content: '待收尾项' },
      ],
    });
    const res = await driver.submit('继续');
    expect(res.status).toBe('completed');
    const end = lastAgentEnd(live);
    expect(end.finishGate!.checks.find((c) => c.name === 'goal-open')?.status).toBe('warn');
    expect(end.finishGate!.gaps.some((g) => g.check === 'goal-open' && g.severity === 'warn')).toBe(true);
  });

  it('context_transform 瀑布抛错导致未送达模型后，后续新 run 不会残留脏 instructionInjected 态', async () => {
    const { driver, live, dispatch } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '第二次成功' }] })],
      finishGate: {
        enabled: true,
        injectInstruction: () => injectOn,
      },
    });
    let injectOn = true;
    let shouldFail = true;
    dispatch.onWaterfall(CONTEXT_TRANSFORM_EVENT, async (payload, next) => {
      if (shouldFail) throw new Error('transform 注入失败');
      return next(payload);
    });
    await expect(driver.submit('首次失败')).rejects.toThrow('transform 注入失败');
    // 崩溃路径补发的 agent_end 为 failed，绝不带 finishGate
    expect(Object.hasOwn(lastAgentEnd(live), 'finishGate')).toBe(false);

    shouldFail = false;
    injectOn = false;
    const res2 = await driver.submit('二次成功');
    expect(res2.status).toBe('completed');
    const end2 = lastAgentEnd(live);
    expect(end2.finishGate?.instructionInjected).toBe(false);
    expect(end2.finishGate?.gaps.filter((g) => g.severity === 'warn')).toEqual([]);
  });

  it('MF-6 锁：首轮工具请求注入后次轮关闭注入时按末次请求实情记 instructionInjected=false，且不向模型残留旧收口提醒', async () => {
    let injectOn = true;
    const { driver, live, seen } = makeDriver({
      tools: [makeReadTool()],
      scripts: [
        assistant({
          stopReason: 'toolUse',
          content: [{ type: 'toolCall', id: 'c_turn1', name: 'read', arguments: { path: 'a.ts' } }],
        }),
        assistant({
          stopReason: 'stop',
          content: [{ type: 'text', text: '第二轮无收口指令，正常回复。' }],
        }),
      ],
      finishGate: {
        enabled: true,
        injectInstruction: () => {
          const cur = injectOn;
          injectOn = false; // 第 1 次请求注入，第 2 次产出最终回复时关闭注入
          return cur;
        },
      },
    });
    const res = await driver.submit('两轮测试');
    expect(res.status).toBe('completed');
    expect(seen).toHaveLength(2);
    expect(JSON.stringify(seen[0]!.messages)).toContain(FINISH_GATE_CLOSURE_INSTRUCTION);
    expect(JSON.stringify(seen[1]!.messages)).not.toContain(FINISH_GATE_CLOSURE_INSTRUCTION);
    const end = lastAgentEnd(live);
    expect(end.finishGate?.instructionInjected).toBe(false);
    expect(end.finishGate?.gaps.filter((g) => g.severity === 'warn')).toEqual([]);
  });
});
