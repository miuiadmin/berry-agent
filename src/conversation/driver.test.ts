/**
 * ConversationDriver 测试 — 11c/11d 纵切全景（durable 接线 / runTurns 重试 /
 * 溢出兜底 / 队列通道 / 三通道路由与取消模型 / 唤醒预算与工具面收窄 /
 * resume 冷启动续接）。
 *
 * 纪律：mock 只停 streamFn 注入位（scripted 终值序列 + 门控挂起）——金样
 * seam 同族；session/wiring/reseed/queue/loop 全走真实现（组合根口径）。
 * 禁断言 AI 生成文本——只断言结构与编舞行为。
 */
import { describe, it, expect, vi } from 'vitest';
import type {
  AgentTool,
  AssistantMessage,
  AssistantStream,
  AssistantStreamEvent,
  ErrorBucket,
  LlmContext,
  Message,
  StreamFn,
  StreamFnOptions,
  TextContent,
  ToolCallBlock,
  UserMessage,
} from '../contracts/index.js';
import { isStandardMessage } from '../contracts/index.js';
import { EventDispatch, Scope } from '../context/index.js';
import { SessionLog } from '../session/index.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PendingMessageQueue } from '../agent/index.js';
import type { AgentEvent } from '../agent/index.js';
import type { SessionEvent } from '../contracts/index.js';
import { createSandboxDisclosureSource, renderEnvironmentDisclosure } from '../host/disclosure.js';
import { ConversationDriver } from './driver.js';
import type { ConversationDriverOptions } from './types.js';
import {
  CONTEXT_TRANSFORM_EVENT,
  SESSION_LIFECYCLE_EVENT,
  AGENT_PRE_STEP_EVENT,
  AGENT_REQUEST_ERROR_EVENT,
} from './types.js';
import type {
  AuthRefreshNotice,
  AuthRefreshOutcome,
  AuthRefreshSeam,
  ContextTransformInput,
  SessionLifecycleEvent,
  PreStepInput,
  AgentRequestErrorInput,
  RunSettledReceipt,
} from './types.js';
import { provideAgentService } from './agent-service.js';
import { classifyError } from '../llm/recovery.js'; // 真判桶（批 C·③ length 进判桶——携窗单源表同形）
import { LENGTH_TRUNCATED_MESSAGE } from '../contracts/index.js'; // 宿主合成截断串（契约面单源——冷读清偿锁用）
import { createTodoTool } from './todo.js';

/* ---------------- 测试构造件 ---------------- */

/** assistant 终值构造（缺省 stop 空内容） */
function assistant(partial: Partial<AssistantMessage>): AssistantMessage {
  return {
    role: 'assistant',
    content: [],
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
    stopReason: 'stop',
    timestamp: 0,
    ...partial,
  };
}

/** toolCall 块构造 */
function call(id: string, name: string): ToolCallBlock {
  return { type: 'toolCall', id, name, arguments: {} };
}

/** 最小真工具（可覆写 execute） */
function makeTool(name: string, execute?: AgentTool['execute']): AgentTool {
  return {
    name,
    description: '测试工具',
    parameters: { type: 'object' },
    execute: execute ?? (async () => ({ content: [{ type: 'text', text: 'ok' } satisfies TextContent] })),
  };
}

/** 单次流（真协议形状：start → delta → done/error） */
function makeStream(final: AssistantMessage): AssistantStream {
  const partial = { ...final, content: [...final.content] };
  return {
    async *[Symbol.asyncIterator](): AsyncIterator<AssistantStreamEvent> {
      yield { type: 'start', partial };
      yield { type: 'text_delta', contentIndex: 0, delta: 'x', partial };
      if (final.stopReason === 'error' || final.stopReason === 'aborted') {
        yield { type: 'error', reason: final.stopReason, error: final };
      } else {
        yield { type: 'done', reason: final.stopReason as 'stop', message: final };
      }
    },
    result: async () => final,
  };
}

/**
 * scripted streamFn：第 i 次调用产 scripts[i] 终值；gates[i] 提供时先挂起
 * （busy 注入窗口的时序控制面）。seen 记录每次请求的 LlmContext（断言面）。
 */
function scriptedStreamFn(
  scripts: AssistantMessage[],
  options?: { gates?: Array<Promise<void> | undefined>; seen?: LlmContext[]; abortableGate?: boolean },
): StreamFn {
  const gates = options?.gates ?? [];
  const seen = options?.seen ?? [];
  const abortableGate = options?.abortableGate === true;
  let i = 0;
  return (context: LlmContext, _callOptions: StreamFnOptions, signal?: AbortSignal): AssistantStream => {
    seen.push(context);
    const final = scripts[i];
    const gate = gates[i];
    i += 1;
    if (!final) throw new Error(`脚本耗尽（第 ${i} 次调用无终值）`);
    if (!gate) return makeStream(final);
    if (!abortableGate) {
      return {
        async *[Symbol.asyncIterator](): AsyncIterator<AssistantStreamEvent> {
          await gate;
          yield* makeStream(final);
        },
        result: async () => final,
      };
    }
    let resolvedFinal = final;
    return {
      async *[Symbol.asyncIterator](): AsyncIterator<AssistantStreamEvent> {
        const outcome = await new Promise<'gate' | 'aborted'>((resolve) => {
          if (signal?.aborted) {
            resolve('aborted');
            return;
          }
          const onAbort = () => resolve('aborted');
          signal?.addEventListener('abort', onAbort, { once: true });
          void gate.then(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve('gate');
          });
        });
        if (outcome === 'aborted') {
          resolvedFinal = assistant({ stopReason: 'aborted', content: [] });
          yield { type: 'error', reason: 'aborted', error: resolvedFinal };
          return;
        }
        yield* makeStream(final);
      },
      result: async () => resolvedFinal,
    };
  };
}

/** 缺省 convertToLlm：标准直通、自定义剥离（null） */
const passthrough = (m: import('../contracts/index.js').AgentMessage): Message | null =>
  isStandardMessage(m) ? m : null;

/** 驱动测试台（每用例新建——真 session + 真 wiring + 外部事件收集） */
function makeDriver(
  overrides?: Partial<ConversationDriverOptions> & {
    scripts?: AssistantMessage[];
    gates?: Array<Promise<void> | undefined>;
    seen?: LlmContext[];
    abortableGate?: boolean;
  },
): { driver: ConversationDriver; live: AgentEvent[]; seen: LlmContext[] } {
  const seen: LlmContext[] = [];
  const live: AgentEvent[] = [];
  const { scripts, gates, abortableGate, ...rest } = overrides ?? {};
  const driver = new ConversationDriver({
    session: new SessionLog({ sessionId: 's-driver' }),
    scope: Scope.createRoot(),
    dispatch: new EventDispatch(),
    streamFn: scriptedStreamFn(scripts ?? [], { gates, seen, abortableGate }),
    convertToLlm: passthrough,
    model: 'test/model',
    systemPrompt: 'sys',
    onEvent: (event) => void live.push(event),
    ...rest,
  });
  return { driver, live, seen };
}

/** durable 事件类型序（断言简写） */
function types(driver: ConversationDriver): string[] {
  return driver.session.events().map((event) => event.type);
}

/** 按类型取 durable 事件 data（断言简写——重复型取全部） */
function dataOf(driver: ConversationDriver, type: string): unknown[] {
  return driver.session
    .events()
    .filter((event) => event.type === type)
    .map((event) => event.data);
}

/* ---------------- durable 接线（正路径族） ---------------- */

describe('ConversationDriver durable 接线', () => {
  it('toolNames 快照（批 19c-1——子代理派生面父面枚举读面）：在场 = 整形后实名快照；纯对话形 undefined', () => {
    const withTools = makeDriver({ tools: [makeTool('read'), makeTool('bash'), makeTool('todo')] });
    expect(withTools.driver.toolNames).toEqual(['read', 'bash', 'todo']); // 构造快照（后续 shape 整形后的面）
    const bare = makeDriver({});
    expect(bare.driver.toolNames).toBeUndefined(); // 纯对话形不可枚举（白名单透传 fail-closed 全列）
  });

  it('一问一答：durable 序 = user/message → turn/start → request/header(initial) → assistant/message → turn/end(completed)', async () => {
    const { driver } = makeDriver({ scripts: [assistant({ content: [{ type: 'text', text: '答' }] })] });
    const result = await driver.submit('问');
    expect(result.status).toBe('completed');
    expect(types(driver)).toEqual(['user/message', 'turn/start', 'request/header', 'assistant/message', 'turn/end']);
    // header 边界制：首请求 initial 形，快照含 model/systemPrompt/空工具面
    expect(dataOf(driver, 'request/header')).toEqual([
      { config: { model: 'test/model' }, systemPrompt: 'sys', toolSchemas: [], reason: 'initial' },
    ]);
    expect(dataOf(driver, 'turn/end')).toEqual([{ reason: 'completed' }]);
    // 投影形状：user + assistant 各一
    const projection = driver.session.projection();
    expect(projection.map((m) => m.type)).toEqual(['user', 'assistant']);
  });

  it('dedupeKey 透传落账：submit 选项带则 user/message data 携、不带则缺席（05 §3.5 幂等 admit 传位）', async () => {
    const { driver } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '答一' }] }),
        assistant({ content: [{ type: 'text', text: '答二' }] }),
      ],
    });
    await driver.submit('问一', { dedupeKey: 'msg-42' });
    await driver.submit('问二');
    const userData = dataOf(driver, 'user/message');
    expect(userData[0]).toMatchObject({ dedupeKey: 'msg-42' });
    expect(userData[1]).not.toHaveProperty('dedupeKey');
  });

  it('响应实录位透传落账：assistant 终值带 provider/model 则 data 携、不带则缺席（05 §1.1 FX-4 兑现）', async () => {
    // 在场形：pi-ai 终值报文自带 provider/model（网关改道实录）→ wiring 落账
    // 可选带出（修前红锚：写位只落 content/usage/stopReason/errorMessage 四键）
    const { driver } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '答一' }], provider: 'p-x', model: 'm-y' }),
        assistant({ content: [{ type: 'text', text: '答二' }] }),
      ],
    });
    await driver.submit('问一');
    await driver.submit('问二');
    const data = dataOf(driver, 'assistant/message');
    expect(data[0]).toMatchObject({ provider: 'p-x', model: 'm-y' });
    // 缺席锁（防「恒带空值」假阳）：脚本终值不带两字段 → data 不携（旧日志读侧同视零迁移）
    expect(data[1]).not.toHaveProperty('provider');
    expect(data[1]).not.toHaveProperty('model');
  });

  it('生效档实录位透传落账：assistant 终值带 thinkingLevel 则 data 携、不带则缺席（05 §1.1 pi-5 兑现）', async () => {
    // 在场形：llm 域 withEffectiveThinkingLevel 回带夹取后生效档 → wiring 落账
    // 可选带出（与 provider/model 响应实录位同式）
    const { driver } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '答一' }], thinkingLevel: 'high' }),
        assistant({ content: [{ type: 'text', text: '答二' }] }),
      ],
    });
    await driver.submit('问一');
    await driver.submit('问二');
    const data = dataOf(driver, 'assistant/message');
    expect(data[0]).toMatchObject({ thinkingLevel: 'high' });
    // 缺席锁（防「恒带空值」假阳）：前置拒绝合成流形终值不带键 → data 不携
    expect(data[1]).not.toHaveProperty('thinkingLevel');
  });

  it('工具批：一 durable turn 内 assistant/toolCall/toolResult/二 assistant（turn_end=toolUse 不闭）', async () => {
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ stopReason: 'toolUse', content: [call('t1', 'probe')] }),
        assistant({ content: [{ type: 'text', text: '收' }] }),
      ],
      tools: [makeTool('probe')],
    });
    const result = await driver.submit('跑工具');
    expect(result.status).toBe('completed');
    expect(types(driver)).toEqual([
      'user/message',
      'turn/start',
      'request/header',
      'assistant/message',
      'tool/call',
      'tool/result',
      'assistant/message',
      'turn/end',
    ]);
    // tool/call 分立落账（arguments 回写串；无 resolver 形不带 owner——05 §1.1 可选带出）
    expect(dataOf(driver, 'tool/call')).toEqual([{ toolCallId: 't1', name: 'probe', arguments: '{}' }]);
    // 工具面进 header 快照
    const headers = dataOf(driver, 'request/header') as Array<{ toolSchemas: Array<{ name: string }> }>;
    expect(headers[0]!.toolSchemas.map((t) => t.name)).toEqual(['probe']);
    // LLM 请求两次（工具批后第二轮），header 只一条（稳态不落——边界制）
    expect(seen).toHaveLength(2);
    expect(types(driver).filter((t) => t === 'request/header')).toHaveLength(1);
    expect(dataOf(driver, 'turn/end')).toEqual([{ reason: 'completed' }]);
  });

  it('tool/call 载荷 owner 位（T9 案一批 t-1——05 §1.1 写时带出可选形）：resolver 命中带出 / 未命中不带 / 缺席不带', async () => {
    // 命中形：resolver 返回插件 id → 载荷携 owner（读侧零 join 的归因直读）
    const hit = makeDriver({
      scripts: [
        assistant({ stopReason: 'toolUse', content: [call('t1', 'probe')] }),
        assistant({ content: [{ type: 'text', text: '收' }] }),
      ],
      tools: [makeTool('probe')],
      resolveToolOwner: (name) => (name === 'probe' ? 'demo:plug' : undefined),
    });
    await hit.driver.submit('跑工具');
    expect(dataOf(hit.driver, 'tool/call')).toEqual([
      { toolCallId: 't1', name: 'probe', arguments: '{}', owner: 'demo:plug' },
    ]);
    // 未命中形：模型调用的名不在 resolver 面（装配缺陷兜底）——不带 owner、
    // 不虚构归因
    const miss = makeDriver({
      scripts: [
        assistant({ stopReason: 'toolUse', content: [call('t2', 'probe')] }),
        assistant({ content: [{ type: 'text', text: '收' }] }),
      ],
      tools: [makeTool('probe')],
      resolveToolOwner: () => undefined,
    });
    await miss.driver.submit('跑工具');
    expect(dataOf(miss.driver, 'tool/call')).toEqual([{ toolCallId: 't2', name: 'probe', arguments: '{}' }]);
    // 缺席形：独立 stack 测试形（无 resolver 注入）——载荷零 owner 渐进增强
    const absent = makeDriver({
      scripts: [
        assistant({ stopReason: 'toolUse', content: [call('t3', 'probe')] }),
        assistant({ content: [{ type: 'text', text: '收' }] }),
      ],
      tools: [makeTool('probe')],
    });
    await absent.driver.submit('跑工具');
    expect(dataOf(absent.driver, 'tool/call')).toEqual([{ toolCallId: 't3', name: 'probe', arguments: '{}' }]);
  });

  it('length 路径（禁用续写形）：合成配对 toolResult 落 turn 内 + turn/end(max-tokens) 安全网 + failed 零 llm/retry', async () => {
    const { driver } = makeDriver({
      maxLengthContinuations: 0,
      scripts: [assistant({ stopReason: 'length', content: [call('t1', 'probe')] })],
      tools: [makeTool('probe')],
    });
    const result = await driver.submit('长输出');
    // run 终态判别收窄（11d 起 SubmitResult 含通道收执两形——toMatchObject 免收窄）
    expect(result).toMatchObject({ status: 'failed', stopReason: 'length' });
    expect(types(driver)).toEqual([
      'user/message',
      'turn/start',
      'request/header',
      'assistant/message',
      'tool/call',
      'tool/result',
      'turn/end',
    ]);
    // 配对结果 isError 落账（error: true）——合成文案是本仓常数，不锁字面只锁形状
    const results = dataOf(driver, 'tool/result') as Array<{ toolCallId: string; error?: boolean }>;
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ toolCallId: 't1', error: true });
    expect(dataOf(driver, 'turn/end')).toEqual([{ reason: 'max-tokens' }]);
    expect(types(driver)).not.toContain('llm/retry');
  });

  it('length 自动续写（驱动默认 3 次）：纯文本截断自动续写落 source=length-continuation 并完成，且不清空 run-scoped todo；overflow 桶则拦截续写转压缩自愈', async () => {
    // ① 普通单次输出上限截断 → 默认自动续写完成（且通过请求关口 assertTimelineReconstructable 对拍）
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'length', content: [{ type: 'text', text: '第一段' }] }),
        assistant({ stopReason: 'stop', content: [{ type: 'text', text: '第二段完结' }] }),
      ],
    });
    const res = await driver.submit('写长文');
    expect(res).toMatchObject({ status: 'completed', stopReason: 'stop' });
    const userEvents = dataOf(driver, 'user/message') as Array<{ source?: string; content: unknown }>;
    expect(userEvents.some((u) => u.source === 'length-continuation')).toBe(true);
    expect(dataOf(driver, 'turn/end')).toEqual([{ reason: 'completed' }]);

    // ② classifyError 判 overflow（如上下文逼近满载缩帽）→ shouldContinueOnLength 拦截自动续写，直走 §3.4 压缩自愈
    let compactCalls = 0;
    const { driver: ovDriver } = makeDriver({
      classifyError: (msg) => (msg.stopReason === 'length' ? 'overflow' : 'non-retryable'),
      compactForOverflow: async () => {
        compactCalls += 1;
        return 'compacted';
      },
      scripts: [
        assistant({ stopReason: 'length', content: [{ type: 'text', text: '压窄截断' }] }),
        assistant({ stopReason: 'stop', content: [{ type: 'text', text: '压缩后完成' }] }),
      ],
    });
    const ovRes = await ovDriver.submit('满窗提问');
    expect(ovRes).toMatchObject({ status: 'completed', stopReason: 'stop' });
    expect(compactCalls).toBe(1);
    const ovUserEvents = dataOf(ovDriver, 'user/message') as Array<{ source?: string }>;
    expect(ovUserEvents.some((u) => u.source === 'length-continuation')).toBe(false); // 溢出桶未误入续写
  });

  it('活体事件双腿：外部汇收到 10 型流（durable 只落消息级终值与轮边界）', async () => {
    const { driver, live } = makeDriver({
      scripts: [assistant({ stopReason: 'toolUse', content: [call('t1', 'probe')] }), assistant({})],
      tools: [makeTool('probe')],
    });
    await driver.submit('q');
    const liveTypes = live.map((e) => e.type);
    // 活体面有流式与执行事件（message_start/update、tool_execution_*、agent_*）
    for (const expected of [
      'agent_start',
      'turn_start',
      'message_start',
      'message_update',
      'message_end',
      'tool_execution_start',
      'tool_execution_end',
      'turn_end',
      'agent_end',
    ]) {
      expect(liveTypes).toContain(expected);
    }
    // durable 面恒小于活体面（分层不变式：delta 不落日志）
    expect(driver.session.events().length).toBeLessThan(live.length);
  });
});

/* ---------------- runTurns 重试（04 §3.3）与溢出兜底（04 §3.4） ---------------- */

describe('ConversationDriver turn 级 auto-retry', () => {
  /** transient 分桶器（errorMessage 带 #transient 标记即 transient 桶） */
  const transientBucket = (message: AssistantMessage): ErrorBucket =>
    message.errorMessage?.includes('#transient') ? 'transient' : 'non-retryable';

  it('transient 全链：遮蔽区间+surfaceOp+溯源 → 投影摘除 → header(resume) → completed', async () => {
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'net down #transient' }),
        assistant({ content: [{ type: 'text', text: '好了' }] }),
      ],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('completed');
    expect(types(driver)).toEqual([
      'user/message',
      'turn/start',
      'request/header',
      'assistant/message',
      'turn/end',
      'llm/retry',
      'turn/start',
      'request/header',
      'assistant/message',
      'turn/end',
    ]);
    // 遮蔽信封：区间 = [错误 assistant seq=3, 高水位=turn/end seq=4]；溯源全列
    const retryEvent = driver.session.events().find((event) => event.type === 'llm/retry')!;
    expect(retryEvent.data).toMatchObject({ attempt: 1, maxAttempts: 1, phase: 'scheduled' });
    expect(typeof (retryEvent.data as { delayMs: number }).delayMs).toBe('number');
    expect(retryEvent.surfaceOp).toEqual({ op: 'replace', start: 3, end: 4 });
    expect(retryEvent.sourceEventSeqs).toEqual([3, 4]);
    // 重开 turn 的 header 落 resume 形（timeline 重建后的首请求）
    expect(dataOf(driver, 'request/header').map((d) => (d as { reason: string }).reason)).toEqual([
      'initial',
      'resume',
    ]);
    // 投影摘除：错误 assistant 不在（只剩 user + 成功 assistant）
    const projection = driver.session.projection();
    expect(projection.map((m) => m.type)).toEqual(['user', 'assistant']);
    expect((projection[1] as { stopReason?: string }).stopReason).toBe('stop');
  });

  it('transient 达帽：exhausted 落账（attempt=已消费）+ 末次错误 assistant 留投影', async () => {
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'net down #transient' }),
        assistant({ stopReason: 'error', errorMessage: 'still down #transient' }),
      ],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    const retries = dataOf(driver, 'llm/retry');
    expect(retries).toHaveLength(2); // scheduled + exhausted
    expect(retries[1]).toMatchObject({
      attempt: 1,
      maxAttempts: 1,
      delayMs: 0,
      phase: 'exhausted',
      errorMessage: 'still down #transient',
    });
    // 末次错误 assistant 留投影（遮蔽只盖第一次失败）
    const projection = driver.session.projection();
    expect(projection[projection.length - 1]).toMatchObject({ type: 'assistant', stopReason: 'error' });
  });

  it('classifyError 缺席 = 一切 non-retryable：零 llm/retry 事件、错误 assistant 留投影', async () => {
    const { driver } = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'quota exceeded' })],
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    expect(types(driver)).not.toContain('llm/retry');
    expect(driver.session.projection().map((m) => m.type)).toEqual(['user', 'assistant']);
  });

  it('quota 桶：不可重试（零事件直接终态）', async () => {
    const { driver } = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'quota' })],
      classifyError: () => 'quota',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    expect(types(driver)).not.toContain('llm/retry');
  });

  it('退避中止：abort() → llm/retry(aborted) 落账 + run 终态 failed', async () => {
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'net down #transient' }),
        assistant({ content: [{ type: 'text', text: '不应到达' }] }),
      ],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 1, baseDelayMs: 60_000 }, // 退避窗口内 abort
    });
    const pending = driver.submit('q');
    // 等遮蔽落账（scheduled 已现 = 已进退避睡眠）
    await vi.waitFor(() => {
      expect(types(driver)).toContain('llm/retry');
    });
    driver.abort();
    const result = await pending;
    expect(result.status).toBe('failed');
    const retries = dataOf(driver, 'llm/retry');
    expect(retries).toHaveLength(2);
    expect(retries[1]).toMatchObject({ attempt: 1, maxAttempts: 1, phase: 'aborted' });
    // 续入未发生（第二条脚本未消费——streamFn 只被调一次）
    expect(types(driver).filter((t) => t === 'assistant/message')).toHaveLength(1);
  });

  it('重试探针 seam（04 §3.3 只读小面——SDK 心跳载荷唯一线面出口，批 13a）', async () => {
    // —— 闲态：无 run 即无探针 ——
    const idleDriver = makeDriver({ scripts: [] }).driver;
    expect(idleDriver.retryState).toBeNull();

    // —— 窗开：退避等待期可观测 attempt/maxAttempts/nextAt；run 收口即蒸发 ——
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'net down #transient' }),
        assistant({ content: [{ type: 'text', text: '好了' }] }),
      ],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 2, baseDelayMs: 60_000 }, // 长窗保证观测点落在退避期内
    });
    const before = Date.now();
    const pending = driver.submit('q');
    await vi.waitFor(() => {
      expect(driver.retryState).not.toBeNull();
    });
    const probe = driver.retryState!;
    // 单形断言（contracts RetryProbe）：attempt 计数 + 名额上限 + 下次续入时刻
    // 落抖动窗内（backoff.jitteredBackoff：attempt 1 延迟 ∈ [base·0.5, base)）
    expect(probe.attempt).toBe(1);
    expect(probe.maxAttempts).toBe(2);
    expect(probe.nextAt).toBeGreaterThanOrEqual(before + 30_000); // 抖动下界
    expect(probe.nextAt).toBeLessThan(before + 60_000); // 上开区间（恒 < 满额）
    driver.abort();
    const result = await pending;
    expect(result.status).toBe('failed');
    // aborted break 路探针不悬空——finally 防御位收口
    expect(driver.retryState).toBeNull();

    // —— 窗关：短窗续入成功后探针蒸发（375 行窗关清 + finally 兜底） ——
    const { driver: quickDriver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'net down #transient' }),
        assistant({ content: [{ type: 'text', text: '好了' }] }),
      ],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 },
    });
    const quick = await quickDriver.submit('q');
    expect(quick.status).toBe('completed');
    expect(quickDriver.retryState).toBeNull();
  });

  it('overflow 兜底成功：遮蔽(reason=overflow) → compacted → 重播种续入 → completed', async () => {
    const compactionCalls: number[] = [];
    const { driver, live } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'context length exceeded' }),
        assistant({ content: [{ type: 'text', text: '压缩后续入' }] }),
      ],
      classifyError: () => 'overflow',
      compactForOverflow: async (log) => {
        compactionCalls.push(log.events().length);
        return 'compacted';
      },
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const result = await driver.submit('长上下文');
    expect(result.status).toBe('completed');
    const retryEvent = driver.session.events().find((event) => event.type === 'llm/retry')!;
    expect(retryEvent.data).toMatchObject({ attempt: 1, phase: 'scheduled', reason: 'overflow' });
    expect(compactionCalls).toHaveLength(1); // 名额 1/1
    expect(dataOf(driver, 'request/header').map((d) => (d as { reason: string }).reason)).toEqual([
      'initial',
      'resume',
    ]);
    // 活体事件序（04 §3.4 尾注——第七轮深扫批修前红）：compacted 续入腿在
    // enterRun 前发孤儿 retry_wait_end(resumed)——首 agent_end(failed) 之后、
    // 续入 agent_start 之前（消费端据此置 retryContinuation，续入不走
    // fresh-run 分诊清 run 级账）
    const seq = live.map((e) => e.type);
    const firstEnd = seq.indexOf('agent_end');
    const resumedIdx = live.findIndex((e) => e.type === 'retry_wait_end' && e.outcome === 'resumed');
    const secondStart = seq.indexOf('agent_start', firstEnd + 1);
    expect(resumedIdx).toBeGreaterThan(firstEnd);
    expect(secondStart).toBeGreaterThan(resumedIdx);
    // 孤儿形：无配对 start（overflow 腿无退避窗）；裸形对齐 transient 腿续入
    // 发射位（缺省不带 attempt/maxAttempts——孤儿形信息更少是诚实形）
    expect(seq).not.toContain('retry_wait_start');
    expect(live[resumedIdx]).toEqual({ type: 'retry_wait_end', outcome: 'resumed' });
    // durable 零新词红线（两面同步非新语义）：live 补发不落日志
    expect(driver.session.events().map((e) => e.type)).not.toContain('retry_wait_end');
  });

  it('overflow nothing：区间不足压无可压 → exhausted(reason=overflow) + failed', async () => {
    const { driver } = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'context length exceeded' })],
      classifyError: () => 'overflow',
      compactForOverflow: async () => 'nothing',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    const retries = dataOf(driver, 'llm/retry');
    expect(retries).toHaveLength(2); // scheduled + exhausted
    expect(retries[1]).toMatchObject({ attempt: 1, delayMs: 0, phase: 'exhausted', reason: 'overflow' });
  });

  it('overflow 注入缺席：溢出直接终态（零 llm/retry 事件）', async () => {
    const { driver } = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'context length exceeded' })],
      classifyError: () => 'overflow',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    expect(types(driver)).not.toContain('llm/retry');
  });
});

/* ---------------- 重试窗口活体事件（04 §2 E-1——发射锁，修前红） ---------------- */

describe('ConversationDriver 重试窗口活体事件（E-1 落码批）', () => {
  /** transient 分桶器（errorMessage 带 #transient 标记即 transient 桶——同上文族） */
  const transientBucket = (message: AssistantMessage): ErrorBucket =>
    message.errorMessage?.includes('#transient') ? 'transient' : 'non-retryable';

  /** 活体类型序（断言简写） */
  const liveTypes = (live: AgentEvent[]): string[] => live.map((e) => e.type);

  it('transient 全链活体序：agent_end(failed) → retry_wait_start → retry_wait_end(resumed) → agent_start（修前红——扩型前词汇缺席）', async () => {
    const before = Date.now();
    const { driver, live } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'net down #transient' }),
        assistant({ content: [{ type: 'text', text: '好了' }] }),
      ],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('completed');
    const types = liveTypes(live);
    // 窗口对夹序：首 agent_end(failed) 之后开窗、resumed 之后才是续入 agent_start
    const firstEnd = types.indexOf('agent_end');
    const waitStart = types.indexOf('retry_wait_start');
    const waitEnd = types.indexOf('retry_wait_end');
    const secondStart = types.indexOf('agent_start', firstEnd + 1);
    expect(waitStart).toBeGreaterThan(firstEnd);
    expect(waitEnd).toBeGreaterThan(waitStart);
    expect(secondStart).toBeGreaterThan(waitEnd);
    // 字段形（04 §2 绝对时刻律）：attempt/maxAttempts 与策略同源、nextAt 绝对时刻
    const start = live[waitStart] as { type: 'retry_wait_start'; attempt: number; maxAttempts: number; nextAt: number };
    expect(start.attempt).toBe(1);
    expect(start.maxAttempts).toBe(1);
    expect(start.nextAt).toBeGreaterThanOrEqual(before);
    expect(start.nextAt).toBeLessThan(before + 5_000); // 1ms 退避 + 时钟余量
    expect(live[waitEnd]).toMatchObject({ type: 'retry_wait_end', outcome: 'resumed' });
    // durable 零新词红线：接线腿默认忽略活体窗口词（不落日志）
    expect(driver.session.events().map((e) => e.type)).not.toContain('retry_wait_start');
    expect(driver.session.events().map((e) => e.type)).not.toContain('retry_wait_end');
  });

  it('agent_end 载荷扩：runTurns 在飞期每个 agent_end 都带 durationMs（run 累计口径——重试续入不清零）', async () => {
    const { driver, live } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'net down #transient' }),
        assistant({ content: [{ type: 'text', text: '好了' }] }),
      ],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('completed');
    const ends = live.filter((e) => e.type === 'agent_end') as Array<{ durationMs?: number; status: string }>;
    expect(ends).toHaveLength(2); // 中间态 failed + 终态 completed
    for (const end of ends) {
      expect(typeof end.durationMs).toBe('number');
      expect(end.durationMs!).toBeGreaterThanOrEqual(0);
    }
    // 累计口径：终态 completed 的 durationMs ≥ 中间态 failed 的值（同一 runTurns 起点起算）
    expect(ends[1]!.durationMs!).toBeGreaterThanOrEqual(ends[0]!.durationMs!);
  });

  it('达帽燃尽：终态 agent_end(failed) 之后随发 retry_wait_end(exhausted)——恰一次', async () => {
    const { driver, live } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'net down #transient' }),
        assistant({ stopReason: 'error', errorMessage: 'still down #transient' }),
      ],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    const ends = live.filter((e) => e.type === 'agent_end');
    const exhausted = live.filter((e) => e.type === 'retry_wait_end' && e.outcome === 'exhausted');
    expect(ends).toHaveLength(2);
    expect(exhausted).toHaveLength(1);
    // 揭示信号在终态 end 之后（消费端据此翻 ⚠ 持有档）
    const lastEndIdx = liveTypes(live).lastIndexOf('agent_end');
    const exhaustedIdx = live.indexOf(exhausted[0]!);
    expect(exhaustedIdx).toBeGreaterThan(lastEndIdx);
  });

  it('退避窗内打断：retry_wait_start → retry_wait_end(aborted)（无 resumed——续入未发生）', async () => {
    const { driver, live } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'net down #transient' }),
        assistant({ content: [{ type: 'text', text: '不应到达' }] }),
      ],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 1, baseDelayMs: 60_000 }, // 长窗内 abort
    });
    const pending = driver.submit('q');
    await vi.waitFor(() => {
      expect(liveTypes(live)).toContain('retry_wait_start');
    });
    driver.abort();
    const result = await pending;
    expect(result.status).toBe('failed');
    const types = liveTypes(live);
    // aborted 收口在场、resumed 不在（续入未发生）
    expect(live.find((e) => e.type === 'retry_wait_end')).toMatchObject({ outcome: 'aborted' });
    expect(live.filter((e) => e.type === 'retry_wait_end' && e.outcome === 'resumed')).toHaveLength(0);
    expect(types.filter((t) => t === 'agent_start')).toHaveLength(1); // 续入未发生
  });

  it('不可重试首败：retry_wait_end(exhausted) 可无配对 start（零退避窗全程）', async () => {
    const { driver, live } = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'quota exceeded' })],
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    const types = liveTypes(live);
    expect(types).not.toContain('retry_wait_start');
    expect(types).toContain('retry_wait_end');
    expect(live.find((e) => e.type === 'retry_wait_end')).toMatchObject({ outcome: 'exhausted' });
    // 揭示信号在终态 end 之后
    expect(types.lastIndexOf('retry_wait_end')).toBeGreaterThan(types.lastIndexOf('agent_end'));
  });

  it('崩溃路径兜底收口（04 §3.3 条 3 2026-12-03 批注——修前红：failed 之后编排段抛错零收口信号，⚠ 持有档永悬）：钩子分派段抛错 → finally 补发 retry_wait_end(exhausted) 恰一次、原异常照抛', async () => {
    for (const [label, options] of [
      [
        'classifyError 抛错',
        {
          classifyError: () => {
            throw new Error('classify boom');
          },
        },
      ],
      [
        'overflow 压缩位抛错',
        {
          classifyError: () => 'overflow' as ErrorBucket,
          compactForOverflow: async () => {
            throw new Error('compact boom');
          },
        },
      ],
    ] as const) {
      const { driver, live } = makeDriver({
        scripts: [assistant({ stopReason: 'error', errorMessage: 'boom #transient' })],
        retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
        ...(options as Record<string, unknown>),
      });
      // 回执 promise 仍以原异常拒绝（崩溃投递形不变——补发只补活体信号）
      await expect(driver.submit('q'), label).rejects.toThrow(/boom/);
      const seq = liveTypes(live);
      const endIdx = seq.lastIndexOf('agent_end');
      expect(live[endIdx], label).toMatchObject({ type: 'agent_end', status: 'failed' });
      // 补发恰一次、在 agent_end(failed) 之后、为末枚活体事件
      const signals = live.filter((e) => e.type === 'retry_wait_end');
      expect(signals, label).toHaveLength(1);
      expect(signals[0], label).toEqual({ type: 'retry_wait_end', outcome: 'exhausted' });
      expect(seq.indexOf('retry_wait_end'), label).toBeGreaterThan(endIdx);
      expect(seq[seq.length - 1], label).toBe('retry_wait_end');
    }
  });

  it('崩溃路径兜底不重复发射：退避窗内打断腿（已发 aborted）与 completed 路径零补发', async () => {
    // ① aborted 退避腿：retry_wait_end(aborted) 已发——持有旗已清，不叠发 exhausted
    const abortedRig = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'net down #transient' })],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 60_000 },
    });
    const abortedRun = abortedRig.driver.submit('q');
    await vi.waitFor(() => abortedRig.live.some((e) => e.type === 'retry_wait_start'));
    abortedRig.driver.abort();
    // run 回执终态维持已结算的 failed（既有语义——退避中被取消不改写 run 终态，收口信号走 aborted）
    await expect(abortedRun).resolves.toMatchObject({ status: 'failed' });
    expect(abortedRig.live.filter((e) => e.type === 'retry_wait_end')).toEqual([
      { type: 'retry_wait_end', outcome: 'aborted' },
    ]);
    // ② completed 路径：全程无 failed，finally 零补发
    const done = makeDriver({ scripts: [assistant({ content: [{ type: 'text', text: '好' }] })] });
    await expect(done.driver.submit('q')).resolves.toMatchObject({ status: 'completed' });
    expect(done.live.filter((e) => e.type === 'retry_wait_end')).toHaveLength(0);
  });

  it('崩溃路径兜底先于 session/lifecycle 的 run-settled（消费端先见终态揭示再见收口拍）', async () => {
    const order: string[] = [];
    const dispatch = new EventDispatch();
    dispatch.registerEventNames([SESSION_LIFECYCLE_EVENT]);
    dispatch.on(SESSION_LIFECYCLE_EVENT, (event) => {
      if ((event as SessionLifecycleEvent).phase === 'run-settled') order.push('run-settled');
    });
    const { driver } = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'boom #transient' })],
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      classifyError: () => {
        throw new Error('classify boom');
      },
      // 覆盖 onEvent 即替换 rig 的 live 收集——此处自行观测补发信号（不动 rig 的 live 账）
      onEvent: (event) => {
        if (event.type === 'retry_wait_end' && event.outcome === 'exhausted') order.push('exhausted');
      },
      dispatch,
    });
    await expect(driver.submit('q')).rejects.toThrow(/boom/);
    expect(order).toEqual(['exhausted', 'run-settled']);
  });

  it('transient 救回成功后零叠发（落码冷读漏锁补钉）：失败 → 退避 → resumed → 续入成功——收口信号恰一条 resumed，finally 不得尾随 exhausted', async () => {
    const { driver, live } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'net down #transient' }),
        assistant({ content: [{ type: 'text', text: '好' }] }),
      ],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    await expect(driver.submit('q')).resolves.toMatchObject({ status: 'completed' });
    expect(live.filter((e) => e.type === 'retry_wait_end')).toEqual([{ type: 'retry_wait_end', outcome: 'resumed' }]);
    // agent_end 恰两枚（真实 failed + 真实 completed）——零合成补发
    expect(live.filter((e) => e.type === 'agent_end').map((e) => e.status)).toEqual(['failed', 'completed']);
  });

  it('崩溃路径补发的 sink 同步抛错隔离（落码冷读漏锁补钉）：补发信号发射时 sink 抛错 → 回执仍以原异常拒绝、留隔离告警', async () => {
    const warns: string[] = [];
    const { driver } = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'boom #transient' })],
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      classifyError: () => {
        throw new Error('classify boom');
      },
      // 覆盖 onEvent 即替换 rig 的 live 收集——补发信号一发射即炸
      onEvent: (event) => {
        if (event.type === 'retry_wait_end') throw new Error('sink 炸了');
      },
      warn: (message) => void warns.push(message),
    });
    await expect(driver.submit('q')).rejects.toThrow(/classify boom/); // 原异常——不被 sink 异常遮蔽
    expect(warns.some((line) => line.includes('事件推送：同步抛错（已隔离）') && line.includes('sink 炸了'))).toBe(
      true,
    );
  });

  it('补发不依赖审批收口不抛（落码冷读漏锁补钉）：settleApprovals 抛错时补发信号已先发出', async () => {
    const signals: string[] = [];
    const { driver } = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'boom #transient' })],
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      classifyError: () => {
        throw new Error('classify boom');
      },
      onEvent: (event) => {
        if (event.type === 'retry_wait_end') signals.push(event.outcome);
      },
      settleApprovals: () => {
        throw new Error('settle boom');
      },
    });
    await expect(driver.submit('q')).rejects.toThrow(/boom/);
    expect(signals).toEqual(['exhausted']);
  });

  it('崩溃逃逸通则·首段崩溃（04 §3.3 2026-12-03 通则化批注——修前红：agent_start 之后零 agent_end 零收口信号）：StreamFn 抛错 → 补发 agent_end(failed) 携崩溃原因 + retry_wait_end(exhausted) 各恰一次，悬开的 durable turn 当场闭合', async () => {
    const { driver, live } = makeDriver({
      streamFn: () => {
        throw new Error('崩溃注入');
      },
    });
    await expect(driver.submit('q')).rejects.toThrow('崩溃注入'); // 回执仍以原异常拒绝
    const seq = liveTypes(live);
    expect(seq.slice(-2)).toEqual(['agent_end', 'retry_wait_end']);
    expect(live.filter((e) => e.type === 'agent_end')).toEqual([
      { type: 'agent_end', status: 'failed', errorMessage: '对话意外中断：崩溃注入', durationMs: expect.any(Number) },
    ]);
    expect(live.filter((e) => e.type === 'retry_wait_end')).toEqual([{ type: 'retry_wait_end', outcome: 'exhausted' }]);
    // durable turn 安全网同蒙：崩溃时悬开的 turn 由合成 agent_end 当场闭合（不等下次装载的 closer 合成）
    expect(dataOf(driver, 'turn/end')).toEqual([{ reason: 'error' }]);
  });

  it('崩溃逃逸通则·续入段崩溃：transient 失败 → resumed 后第二流抛错 → 合成序列恰一次（真实 failed 一枚在前、不叠发）', async () => {
    // 只备一条脚本：重试续入的第二次调用脚本耗尽即抛——续入段在 agent_start 之后崩溃逃逸
    const { driver, live } = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'net down #transient' })],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    await expect(driver.submit('q')).rejects.toThrow(/脚本耗尽/);
    expect(live.filter((e) => e.type === 'agent_end')).toEqual([
      expect.objectContaining({ type: 'agent_end', status: 'failed' }), // 真实失败（可重试）
      expect.objectContaining({
        type: 'agent_end',
        status: 'failed',
        errorMessage: '对话意外中断：脚本耗尽（第 2 次调用无终值）',
      }),
    ]);
    expect(live.filter((e) => e.type === 'retry_wait_end').map((e) => e.outcome)).toEqual(['resumed', 'exhausted']);
  });

  it('崩溃逃逸通则·零误发：completed / aborted / 不可重试首败三路径零合成 agent_end（「对话意外中断：」前缀零命中、agent_end 恰一枚）', async () => {
    const completed = makeDriver({ scripts: [assistant({ content: [{ type: 'text', text: '好' }] })] });
    await expect(completed.driver.submit('q')).resolves.toMatchObject({ status: 'completed' });
    const aborted = makeDriver({ scripts: [assistant({ stopReason: 'aborted', content: [] })] });
    await expect(aborted.driver.submit('q')).resolves.toMatchObject({ status: 'aborted' });
    const nonRetryable = makeDriver({ scripts: [assistant({ stopReason: 'error', errorMessage: 'fatal' })] });
    await expect(nonRetryable.driver.submit('q')).resolves.toMatchObject({ status: 'failed' });
    for (const rig of [completed, aborted, nonRetryable]) {
      expect(
        rig.live.filter((e) => e.type === 'agent_end'),
        'agent_end 恰一枚',
      ).toHaveLength(1);
      expect(
        rig.live.some((e) => e.type === 'agent_end' && (e.errorMessage ?? '').startsWith('对话意外中断：')),
        '零合成补发',
      ).toBe(false);
    }
  });

  it('崩溃逃逸通则·合成 agent_end 发射位抛错隔离：sink 在 agent_end 上抛错 → 仍补发收口信号、回执仍以原异常拒绝、留隔离告警', async () => {
    const warns: string[] = [];
    const signals: string[] = [];
    const { driver } = makeDriver({
      streamFn: () => {
        throw new Error('崩溃注入');
      },
      onEvent: (event) => {
        if (event.type === 'agent_end') throw new Error('sink 在 agent_end 上炸了');
        if (event.type === 'retry_wait_end') signals.push(event.outcome);
      },
      warn: (message) => void warns.push(message),
    });
    await expect(driver.submit('q')).rejects.toThrow('崩溃注入');
    expect(signals).toEqual(['exhausted']);
    expect(warns.some((line) => line.includes('事件推送：同步抛错（已隔离）'))).toBe(true);
  });

  /**
   * 写链熔断夹具：落盘在首个 `tripOn` 类型上熔断，此后一切落账即抛（PERSIST_WRITE_EXHAUSTED——
   * enospc 真注入测试自证的「熔断后诚实拒写」形）。`makeDriver` 的 rest 展开在 session 之后——可覆写。
   */
  function circuitBrokenSession(tripOn: string): SessionLog {
    const session = new SessionLog({ sessionId: 's-driver' });
    const realAppend = session.append.bind(session);
    let tripped = false;
    session.append = (type: string, data: unknown): ReturnType<SessionLog['append']> => {
      if (tripped || type === tripOn) {
        tripped = true;
        throw new Error('PERSIST_WRITE_EXHAUSTED: 写链熔断');
      }
      return realAppend(type, data);
    };
    return session;
  }

  it('崩溃逃逸通则·写链熔断形（落码冷读二轮 Major——修前红：合成 agent_end 的 durable 腿再抛、活体腿被饿死）：活体腿仍收齐 agent_end(failed) → retry_wait_end(exhausted)，留 durable 腿隔离告警', async () => {
    // 崩溃因 = assistant/message 落账熔断（agent_start 已外推、turn 悬开）。合成 agent_end 的 durable
    // 腿（turn 安全网落 turn/end）必再抛——补偿位两腿解耦后活体腿照发（TUI 在飞计数 / 忙态靠它离场）
    const warns: string[] = [];
    const { driver, live } = makeDriver({
      session: circuitBrokenSession('assistant/message'),
      scripts: [assistant({ content: [{ type: 'text', text: '好' }] })],
      warn: (message) => void warns.push(message),
    });
    await expect(driver.submit('q')).rejects.toThrow('写链熔断'); // 回执仍以原异常拒绝
    expect(liveTypes(live).slice(-2)).toEqual(['agent_end', 'retry_wait_end']);
    const ends = live.filter((e) => e.type === 'agent_end');
    expect(ends).toHaveLength(1);
    expect(ends[0]).toMatchObject({ status: 'failed', errorMessage: expect.stringContaining('对话意外中断：') });
    expect(live.filter((e) => e.type === 'retry_wait_end')).toEqual([{ type: 'retry_wait_end', outcome: 'exhausted' }]);
    // 写链已断：悬开的 turn 无 turn/end 可落（诚实——不伪造 durable 终态）；隔离告警留痕
    expect(types(driver)).not.toContain('turn/end');
    expect(warns.some((line) => line.includes('崩溃路径补发的 durable 转译异常（已隔离——活体腿照发）'))).toBe(true);
  });

  it('写链熔断于 turn 的闭合：turn_end 落账熔断 → 合成失败揭示；真实 agent_end(failed) 的 durable 腿抛错（length 形——闭 turn 延到 agent_end）→ 活体腿仍收到该 agent_end 并补收口信号（观测式持有旗——enterRun 不返回亦置位）', async () => {
    // 形一：completed 轮——turn 在 turn_end 即闭（durable 落账点在 agent_end 之前）：熔断于 turn_end
    //   的落账 → agent_start 已外推而 agent_end 未外推 → 走合成路径（agent_end(failed) 携崩溃原因 +
    //   exhausted——崩溃按失败揭示，不把半截 run 报成 completed）
    const done = makeDriver({
      session: circuitBrokenSession('turn/end'),
      scripts: [assistant({ content: [{ type: 'text', text: '好' }] })],
    });
    await expect(done.driver.submit('q')).rejects.toThrow('写链熔断');
    expect(done.live.filter((e) => e.type === 'agent_end')).toEqual([
      expect.objectContaining({
        type: 'agent_end',
        status: 'failed',
        errorMessage: expect.stringContaining('对话意外中断：'),
      }),
    ]);
    expect(done.live.filter((e) => e.type === 'retry_wait_end')).toEqual([
      { type: 'retry_wait_end', outcome: 'exhausted' },
    ]);
    // 形二：length 收场（turn_end 不闭 turn——闭 turn 延到 agent_end）、agent_end(failed) 的 durable 腿
    //   抛错——活体腿收齐 agent_end(failed)，并补发 exhausted（⚠ 持有档翻终态）
    //   注：此形悬开的 turn 不再试落 turn/end（写链已断）——由下次装载的 closer 合成为 interrupted 而非
    //   max-tokens（durable 诚实：崩溃后的闭合时点确属中断）；落码冷读三轮登记。
    const held = makeDriver({
      session: circuitBrokenSession('turn/end'),
      scripts: [assistant({ stopReason: 'length', content: [] })],
    });
    await expect(held.driver.submit('q')).rejects.toThrow('写链熔断');
    expect(held.live.filter((e) => e.type === 'agent_end')).toEqual([
      expect.objectContaining({ type: 'agent_end', status: 'failed', stopReason: 'length' }),
    ]);
    expect(held.live.filter((e) => e.type === 'retry_wait_end')).toEqual([
      { type: 'retry_wait_end', outcome: 'exhausted' },
    ]);
  });

  it('种子落账先抛（user/message 写点——agent_start 未外推）→ 零合成 agent_end、零收口信号（无孤儿终态——以 enterRun 进入位置旗的旧形在此补发孤儿终态）', async () => {
    const { driver, live } = makeDriver({
      session: circuitBrokenSession('user/message'),
      scripts: [assistant({ content: [{ type: 'text', text: '好' }] })],
    });
    await expect(driver.submit('q')).rejects.toThrow('写链熔断');
    expect(live.some((e) => e.type === 'agent_start')).toBe(false);
    expect(live.filter((e) => e.type === 'agent_end')).toHaveLength(0);
    expect(live.filter((e) => e.type === 'retry_wait_end')).toHaveLength(0);
  });

  it('搁浅续跑段同蒙崩溃逃逸通则（零元素 toolUse 批终止 → 首段排空前 break → 续跑段第二流抛错 → 合成序列恰一次）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // 只备一条脚本：首流 = 零元素 toolUse（批内一致 terminate 空真——loop 早于 followUp 排空 break）；
    // 在飞期入队的第二问留队 → runTurns 的搁浅件续跑腿（continueConsumption）带入第二段 → 脚本耗尽即抛
    const { driver, live } = makeDriver({
      scripts: [assistant({ stopReason: 'toolUse', content: [] })],
      gates: [gate],
    });
    const first = driver.submit('一');
    driver.submit('二'); // busy steer——首流门闸未开，入列留队
    release();
    await expect(first).rejects.toThrow('脚本耗尽');
    expect(live.filter((e) => e.type === 'agent_end')).toEqual([
      expect.objectContaining({ type: 'agent_end', status: 'completed' }), // 首段真实终态
      expect.objectContaining({
        type: 'agent_end',
        status: 'failed',
        errorMessage: '对话意外中断：脚本耗尽（第 2 次调用无终值）',
      }),
    ]);
    expect(live.filter((e) => e.type === 'retry_wait_end')).toEqual([{ type: 'retry_wait_end', outcome: 'exhausted' }]);
  });

  it('结构性保证（落码冷读二轮）：runTurns 体内的段入口调用点全部经 enterRun——观测位内置其中，续入段无一能绕过（共五处：首段 + transient / overflow / 凭证刷新三续入 + 搁浅续跑）', () => {
    const source = readFileSync(fileURLToPath(new URL('./driver.ts', import.meta.url)), 'utf8');
    const runTurnsBody = source.slice(
      source.indexOf('private async runTurns('),
      source.indexOf('private async enterRun('),
    );
    expect(runTurnsBody.length).toBeGreaterThan(1000); // 切片自检锚
    const calls = [
      ...runTurnsBody.matchAll(/await this\.([A-Za-z]+)\((?:initialSeeds|\[\]|drained), controller\.signal\)/g),
    ];
    expect([...new Set(calls.map((m) => m[1]))]).toEqual(['enterRun']);
    expect(calls).toHaveLength(5);
    const enterRunStart = source.indexOf('private async enterRun(');
    const enterRunBody = source.slice(enterRunStart, source.indexOf('\n  private ', enterRunStart + 10));
    expect(enterRunBody.length).toBeGreaterThan(300); // 切片自检锚
    expect(enterRunBody).toMatch(
      /onEvent: \(event: AgentEvent\): void => \{\s*observer\(event\);\s*this\.onLiveEvent\(event\);\s*\},/,
    );
  });

  it('非 failed 终态的 durable 腿抛错 → 活体腿仍收到该 agent_end（落码冷读三轮锁缺口：补发条件收窄到 failed 即饿死 completed 形）', async () => {
    // 零元素 toolUse 批终止（turn_end(toolUse) 不闭 durable turn；批内一致 terminate 空真使 loop 随即 break）
    // → agent_end(completed) 时 turn 仍悬开 → durable 腿落 turn/end 撞熔断；活体腿须照收 completed，零收口信号（非失败）
    const { driver, live } = makeDriver({
      session: circuitBrokenSession('turn/end'),
      scripts: [assistant({ stopReason: 'toolUse', content: [] })],
    });
    await expect(driver.submit('q')).rejects.toThrow('写链熔断');
    expect(live.filter((e) => e.type === 'agent_end')).toEqual([
      expect.objectContaining({ type: 'agent_end', status: 'completed' }),
    ]);
    expect(live.filter((e) => e.type === 'retry_wait_end')).toHaveLength(0);
  });

  it('aborted 终态之后零叠发 exhausted（落码冷读三轮锁缺口：持有旗按「非 completed」置位即误发）', async () => {
    const { driver, live } = makeDriver({ scripts: [assistant({ stopReason: 'aborted', content: [] })] });
    await expect(driver.submit('q')).resolves.toMatchObject({ status: 'aborted' });
    expect(live.filter((e) => e.type === 'agent_end')).toEqual([
      expect.objectContaining({ type: 'agent_end', status: 'aborted' }),
    ]);
    expect(live.filter((e) => e.type === 'retry_wait_end')).toHaveLength(0);
  });

  it('隔离活体腿兜住异步拒绝（落码冷读三轮锁缺口：去 .catch 即 unhandledRejection——宿主崩溃编舞 exit(1) 连坐面）', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    const warns: string[] = [];
    try {
      // 首段崩溃（StreamFn 违约同步抛）→ 两枚补偿事件（合成 agent_end + exhausted）各发一次隔离活体腿；
      // 外部汇恒返拒绝的 promise（异步腿）
      const { driver } = makeDriver({
        streamFn: () => {
          throw new Error('崩溃注入');
        },
        onEvent: () => Promise.reject(new Error('async sink boom')),
        warn: (message) => void warns.push(message),
      });
      await expect(driver.submit('q')).rejects.toThrow('崩溃注入'); // 原异常不被遮蔽
      await new Promise((resolve) => setImmediate(resolve)); // 拒绝的回调排队一拍
      expect(unhandled).toEqual([]); // 异步拒绝全被兜住
      expect(
        warns.filter((line) => line.includes('异步腿异常（已隔离）') && line.includes('async sink boom')),
      ).toHaveLength(2);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});

/* ---------------- 队列通道（busy steer / followUp 搭车 / 搁浅件续跑） ---------------- */

describe('ConversationDriver 待发队列通道', () => {
  it('busy submit → 队列搭车：同 run 内 followUp 续跑（第二 turn 顶注消费）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '二答' }] }),
      ],
      gates: [gate],
    });
    const first = driver.submit('一问');
    // busy 窗口内注入（首流挂起）——入列 + 搭同一 run 结算
    const second = driver.submit('二问');
    expect(second).toBe(first);
    release();
    const result = await first;
    expect(result.status).toBe('completed');
    // 两条 user/message 都落账，两枚 durable turn
    expect(types(driver).filter((t) => t === 'user/message')).toHaveLength(2);
    expect(types(driver).filter((t) => t === 'turn/start')).toHaveLength(2);
    expect(dataOf(driver, 'turn/end')).toEqual([{ reason: 'completed' }, { reason: 'completed' }]);
    // 第二次 LLM 请求上下文含搭车消息（followUp 通道进本轮）
    expect(seen).toHaveLength(2);
    const secondMessages = seen[1]!.messages as Array<{ role: string; content: unknown }>;
    expect(secondMessages.some((m) => m.role === 'user' && m.content === '二问')).toBe(true);
  });

  it('搁浅件续跑：失败收场搁浅 → 下次 submit 作种子前置续跑（一 run 双种子）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'hard fail' }), // 不可重试 → failed 搁浅 B
        assistant({ content: [{ type: 'text', text: '续跑答' }] }),
      ],
      gates: [gate],
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const first = driver.submit('一问');
    const second = driver.submit('搁浅件'); // busy → 入列（failed 收场不消费 → 搁浅）
    expect(second).toBe(first);
    release();
    expect((await first).status).toBe('failed');
    expect(driver.running).toBe(false);
    // 搁浅件未落账（消息级终值未发生）
    expect(types(driver).filter((t) => t === 'user/message')).toHaveLength(1);
    // 下次 submit：搁浅件在前、新输入在后作种子（单次 runTurns 双种子）
    const result = await driver.submit('新输入');
    expect(result.status).toBe('completed');
    expect(types(driver).filter((t) => t === 'user/message')).toHaveLength(3);
    const lastMessages = seen[1]!.messages as Array<{ role: string; content: unknown }>;
    const userTexts = lastMessages.filter((m) => m.role === 'user').map((m) => m.content);
    expect(userTexts).toEqual(['一问', '搁浅件', '新输入']);
  });

  it('peekWaiting 只读队列观察：busy 入列预览可见 / 消费移除 / 清空退场 + 改写不渗队（07 §4.1 装配向接线——排队常驻面板数据源）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '二答' }] }),
        assistant({ content: [{ type: 'text', text: '三答' }] }),
      ],
      gates: [gate],
    });
    expect(driver.peekWaiting()).toEqual([]); // 空队基线（清空退场形 = 零在队）
    const first = driver.submit('一问');
    expect(driver.running).toBe(true);
    // busy 窗口两形入列同池：enter steer 顶注件 + alt+enter 候跑件——面板诚实
    // 呈现全部在队件（候跑件不排除）
    const second = driver.submit('二问');
    const third = driver.submit('三问', { queueFollowUp: true });
    expect(second).toBe(first); // steer 件搭同一在飞 run 结算
    expect(driver.peekWaiting()).toEqual(['二问', '三问']);
    // 只读性锁：返回新铸数组——调用方改写不渗队内真身（快照零副作用律）
    const snapshot = driver.peekWaiting() as string[];
    snapshot.push('伪造件');
    snapshot[0] = '篡改';
    expect(driver.peekWaiting()).toEqual(['二问', '三问']);
    release();
    await first; // steer 件随在飞 run 消费（第二 LLM 调用顶注）
    await third; // 候跑件 run 终态取件种子新起 run（第三 LLM 调用）——队列全清
    expect(driver.peekWaiting()).toEqual([]); // 清空退场（面板数据源归零）
  });

  it('peekWaiting 预览串折叠：图文块数组取文本块、图块占位、空白序列折单空格（单行呈现契约）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '二答' }] }),
      ],
      gates: [gate],
    });
    const first = driver.submit('一问');
    driver.submit([
      { type: 'text', text: '首行\n  次行' },
      { type: 'image', data: 'aGk=', mimeType: 'image/png' },
      { type: 'image', data: 'aGk=', mimeType: 'image/png' },
    ]);
    expect(driver.peekWaiting()).toEqual(['首行 次行 [图片 #1] [图片 #2]']);
    release();
    await first;
  });

  it('popWaitingLast 弹回末条可弹件：尾文本直取 / 操控件（id 位）与图片件跳过且留队 / 全不可弹 null（挖掘 47 轮件 A——收回编辑数据面）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '二答' }] }),
      ],
      gates: [gate],
    });
    const first = driver.submit('一问');
    expect(driver.running).toBe(true);
    // busy 窗入列四形：早文本件 + 图片件（块数组含 image 块）+ 末文本件 + 操控件（id 位）
    driver.submit('排队早件');
    driver.submit([
      { type: 'text', text: '图文件' },
      { type: 'image', data: 'aGk=', mimeType: 'image/png' },
    ]);
    driver.submit('排队末件');
    driver.deliverControl(
      { role: 'user', content: '跨会话指令', timestamp: 0, source: 'session:s-caller' },
      'ctl-1',
      1,
    );
    // 尾向首个可弹件 = 末文本件（操控件与图片件被跳过）
    expect(driver.popWaitingLast()).toBe('排队末件');
    // 再弹 = 更早文本件（跳过件仍在队且相对次序不变）
    expect(driver.popWaitingLast()).toBe('排队早件');
    // 全不可弹（只剩图片件 + 操控件）→ null 诚实缺席
    expect(driver.popWaitingLast()).toBeNull();
    expect(driver.peekWaiting()).toEqual(['图文件 [图片 #1]', '跨会话指令']); // 跳过件仍在队（预览面不动）
    release();
    await first;
  });

  it('popWaitingLast 块数组件全文投影：纯文本块按换行拼接（编辑稿非呈现行——不折叠空白，与 peekWaiting 预览分形）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '一答' }] })],
      gates: [gate],
    });
    const first = driver.submit('一问');
    driver.submit([
      { type: 'text', text: '首行\n  次行' },
      { type: 'text', text: '三行' },
    ]);
    // 全文投影：块间换行拼接、块内空白保全（预览形折单空格，弹回形是编辑稿）
    expect(driver.popWaitingLast()).toBe('首行\n  次行\n三行');
    release();
    await first;
  });

  it('busy 期队满 drop-oldest 驱逐报备：warn 携被丢件预览非静默（挖掘 33 轮 [C-1]——修前三入列腿弃置回执零痕迹）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const warns: string[] = [];
    const { driver } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '二答' }] }), // 丙顶注后的第二 turn 终值
      ],
      gates: [gate],
      warn: (m) => warns.push(m),
      queue: new PendingMessageQueue({ capacity: 2 }),
    });
    const first = driver.submit('一问'); // busy 窗（首流挂起）
    driver.submit('甲'); // 入列 1
    driver.submit('乙'); // 入列 2（满）
    driver.submit('丙'); // 驱逐队首「甲」——报备位唯一消费点
    expect(warns).toHaveLength(1);
    expect(warns[0]).toContain('待发队列已满');
    expect(warns[0]).toContain('「甲」'); // 被丢件预览（queuedPreviewOf 单源）
    // 队列终态：丙在队（甲被逐）——收场后 user/message 落账可见谁存活
    release();
    await first;
    const userTexts = (driver.session.events() ?? [])
      .filter((e) => e.type === 'user/message')
      .map((e) => (e.data as { content?: unknown }).content);
    expect(userTexts).toContain('丙');
    expect(userTexts).not.toContain('甲'); // 甲被驱逐——durable 零落账（诚实丢）
  });
});

/* ---------------- 三通道路由与取消模型（11d：inject / 唤醒预算 / 工具面收窄 / resume） ---------------- */

describe('ConversationDriver 三通道与取消模型', () => {
  it('inject 通道：dismantle 后 submit 只落 durable user/message（零 turn/header）+ injected 收执', async () => {
    const warns: string[] = [];
    const { driver } = makeDriver({ scripts: [assistant({})], warn: (m) => warns.push(m) });
    driver.dismantle();
    expect(driver.dismantled).toBe(true);
    const receipt = await driver.submit('停摆期投递');
    expect(receipt).toEqual({ status: 'injected', seq: expect.any(Number) });
    expect(driver.running).toBe(false);
    // durable 只落 user/message——零 turn/start、零 request/header（不触发任何模型调用）
    expect(types(driver)).toEqual(['user/message']);
    expect((dataOf(driver, 'user/message')[0] as { content: string }).content).toBe('停摆期投递');
    expect(warns).toHaveLength(0); // inject 非拒收
  });

  it('dismantle 打断在飞：协作流收 aborted + 队列清空 + 此后投递转 inject', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver } = makeDriver({
      // 协作中止面：流 honor signal（生产 llm 层行为）——门控与中止竞速
      streamFn: (_context, _options, signal): AssistantStream => {
        const final = assistant({ stopReason: 'aborted' });
        return {
          async *[Symbol.asyncIterator](): AsyncIterator<AssistantStreamEvent> {
            const aborted = new Promise<void>((resolve) => {
              if (signal?.aborted) resolve();
              else signal?.addEventListener('abort', () => resolve(), { once: true });
            });
            await Promise.race([gate, aborted]);
            yield { type: 'start', partial: final };
            yield { type: 'error', reason: 'aborted', error: final };
          },
          result: async () => final,
        };
      },
    });
    const first = driver.submit('在飞问');
    driver.submit('忙碌中件'); // busy → 入列（dismantle 时被清——内存态不承诺）
    driver.dismantle(); // 置位 + abort + 清队列
    const result = await first;
    expect(result).toMatchObject({ status: 'aborted' });
    // 被清件不落账（只有种子）；turn 收 aborted
    expect(types(driver).filter((t) => t === 'user/message')).toHaveLength(1);
    expect(dataOf(driver, 'turn/end')).toEqual([{ reason: 'aborted' }]);
    // 此后一切投递转 inject
    const receipt = await driver.submit('停摆期投递');
    expect(receipt).toEqual({ status: 'injected', seq: expect.any(Number) });
    const userTexts = dataOf(driver, 'user/message').map((d) => (d as { content: string }).content);
    expect(userTexts).toEqual(['在飞问', '停摆期投递']);
    void release; // 门永不放（中止腿独赢——防悬挂 promise）
  });

  it('backgroundWake idle 起跑：工具面收窄（backgroundTools 供应商）+ header 快照载窄面', async () => {
    const { driver, seen } = makeDriver({
      scripts: [assistant({})],
      tools: [makeTool('full')],
      backgroundTools: () => [makeTool('narrow')],
    });
    const result = await driver.submit('后台唤醒', { backgroundWake: true });
    expect(result.status).toBe('completed');
    expect(seen[0]!.tools?.map((t) => t.name)).toEqual(['narrow']);
    expect(dataOf(driver, 'request/header')[0]).toMatchObject({ toolSchemas: [{ name: 'narrow' }], reason: 'initial' });
  });

  it('backgroundTools 缺席 = 后台 run 零工具（最保守）', async () => {
    const { driver, seen } = makeDriver({ scripts: [assistant({})], tools: [makeTool('full')] });
    await driver.submit('后台唤醒', { backgroundWake: true });
    expect(seen[0]!.tools).toEqual([]);
    expect(dataOf(driver, 'request/header')[0]).toMatchObject({ toolSchemas: [] });
  });

  it('唤醒预算达帽：3 连唤醒后第 4 次唤醒 submit 拒收回执 + warn + 零新 durable 事件', async () => {
    const warns: string[] = [];
    const { driver } = makeDriver({
      scripts: [assistant({}), assistant({}), assistant({})],
      warn: (m) => warns.push(m),
    });
    for (let i = 0; i < 3; i += 1) {
      expect((await driver.submit(`唤醒${i}`, { backgroundWake: true })).status).toBe('completed');
    }
    const before = types(driver).length;
    const receipt = await driver.submit('唤醒3', { backgroundWake: true });
    expect(receipt).toEqual({ status: 'wake-refused', reason: 'wake-budget' });
    expect(warns).toHaveLength(1);
    expect(types(driver).length).toBe(before); // 拒收零落账
    expect(driver.running).toBe(false);
  });

  it('前台输入复位预算：3 连唤醒后前台 run 归零 → 唤醒重新受理', async () => {
    const { driver } = makeDriver({
      scripts: [assistant({}), assistant({}), assistant({}), assistant({}), assistant({}), assistant({})],
      warn: () => {
        throw new Error('复位后不应拒收');
      },
    });
    await driver.submit('唤醒1', { backgroundWake: true });
    await driver.submit('唤醒2', { backgroundWake: true });
    await driver.submit('唤醒3', { backgroundWake: true });
    expect((await driver.submit('前台')).status).toBe('completed'); // 复位点
    expect((await driver.submit('唤醒4', { backgroundWake: true })).status).toBe('completed');
    expect((await driver.submit('唤醒5', { backgroundWake: true })).status).toBe('completed');
  });

  it('busy 唤醒合批：busy 期 wake×2+前台×1 → followUp 一次消费全量（同请求 + 窄面 + 整批计 1）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver, seen } = makeDriver({
      // 脚本 0：gated 首 turn；1：合批续跑 turn；2/3：复位验证用两次唤醒探针
      scripts: [assistant({}), assistant({}), assistant({}), assistant({})],
      gates: [gate],
      tools: [makeTool('full')],
      backgroundTools: () => [makeTool('narrow')],
    });
    const first = driver.submit('前台一问');
    driver.submit('唤醒A', { backgroundWake: true }); // busy → 入列
    driver.submit('唤醒B', { backgroundWake: true }); // busy → 入列
    driver.submit('前台二问'); // busy → 入列（合批不辨——首件唤醒位触发取全量）
    release();
    expect((await first).status).toBe('completed');
    // 合批：三件全进第二请求（followUp 通道一次消费）
    const second = seen[1]!;
    const userTexts = (second.messages as Array<{ role: string; content: unknown }>)
      .filter((m) => m.role === 'user')
      .map((m) => m.content);
    expect(userTexts).toEqual(['前台一问', '唤醒A', '唤醒B', '前台二问']);
    expect(second.tools?.map((t) => t.name)).toEqual(['narrow']);
    // 整批计 1（合批 5 唤醒 = 1 run 计 1 的兑现锁）：本 run 后 streak=1，
    // 其后两次唤醒到 3、第 4 次才拒——若按件计 3 则唤醒 A 后立刻达帽拒收
    await driver.submit('唤醒C', { backgroundWake: true });
    await driver.submit('唤醒D', { backgroundWake: true });
    const receipt = await driver.submit('唤醒E', { backgroundWake: true });
    expect(receipt).toEqual({ status: 'wake-refused', reason: 'wake-budget' });
  });

  it('消费位拒收：达帽后 busy 入列的唤醒件在 followUp 消费被滤（warn + 不起空续跑）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const warns: string[] = [];
    const { driver, seen } = makeDriver({
      scripts: [assistant({}), assistant({}), assistant({})],
      gates: [undefined, undefined, gate],
      warn: (m) => warns.push(m),
    });
    await driver.submit('唤醒1', { backgroundWake: true });
    await driver.submit('唤醒2', { backgroundWake: true });
    const third = driver.submit('唤醒3', { backgroundWake: true }); // gated → 消费后 streak=3
    driver.submit('忙碌唤醒', { backgroundWake: true }); // busy 入列（预算在消费位执法）
    release();
    expect((await third).status).toBe('completed');
    expect(seen).toHaveLength(3); // 无第四请求（空消费防御——不起无新消息的 LLM 调用）
    expect(warns).toHaveLength(1);
    expect(types(driver).filter((t) => t === 'turn/start')).toHaveLength(3);
    expect(types(driver).filter((t) => t === 'user/message')).toHaveLength(3); // 被滤件不落账
  });

  it('resume 冷启动：同 session 新驱动 submit → header(resume) + timeline 含前史', async () => {
    const session = new SessionLog({ sessionId: 's-resume' });
    const run1 = makeDriver({ session, scripts: [assistant({})] });
    await run1.driver.submit('旧问');
    const run2 = makeDriver({ session, scripts: [assistant({})] });
    const result = await run2.driver.submit('新问');
    expect(result.status).toBe('completed');
    // header 边界制：冷启动（日志已有 header）首请求落 resume 形——不重落 initial
    const reasons = session
      .events()
      .filter((event) => event.type === 'request/header')
      .map((event) => (event.data as { reason: string }).reason);
    expect(reasons).toEqual(['initial', 'resume']);
    // timeline 续接：新请求上下文含前史 user
    const userTexts = (run2.seen[0]!.messages as Array<{ role: string; content: unknown }>)
      .filter((m) => m.role === 'user')
      .map((m) => m.content);
    expect(userTexts).toEqual(['旧问', '新问']);
  });

  it('open durable turn 冷启动合并：种子 turn 不重开、首 turn/end 闭合并承载', async () => {
    // 模拟进程崩溃于 turn 中（durable 落有未闭 turn/start——恢复合成 recoverClosers
    // 归 host 侧；本测只锁驱动行为：续接不重开 turn、旧 turn 合并承载新轮）
    const session = new SessionLog({ sessionId: 's-open-turn' });
    session.append('user/message', { content: '崩溃前问' });
    session.append('turn/start', {});
    session.append('request/header', {
      config: { model: 'test/model' },
      systemPrompt: 'sys',
      toolSchemas: [],
      reason: 'initial',
    });
    session.append('assistant/message', {
      content: [],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
      stopReason: 'stop',
    });
    const { driver } = makeDriver({ session, scripts: [assistant({})] });
    const result = await driver.submit('续问');
    expect(result.status).toBe('completed');
    // turn/start 不重开（种子那枚合并承载）；turn/end 一枚闭收
    expect(types(driver).filter((t) => t === 'turn/start')).toHaveLength(1);
    expect(dataOf(driver, 'turn/end')).toEqual([{ reason: 'completed' }]);
    const reasons = session
      .events()
      .filter((event) => event.type === 'request/header')
      .map((event) => (event.data as { reason: string }).reason);
    expect(reasons).toEqual(['initial', 'resume']);
  });
});

/* ---------------- todo 快照注入（05 §1.1 跨 turn 回看） ---------------- */

describe('ConversationDriver todo 快照注入', () => {
  /**
   * 注入生效窗（fold 推导规则的直接推论）：durable 写序 = 种子 user/message
   * 先于 request/header，故「用户出手即重置」⇒ 任一 run 的首请求恒零注入；
   * 模型轮内经 todo 工具写表后，同 run 后续请求每轮尾注回看（跨轮持续，
   * CC 式）。最小装配 = 真 createTodoTool + append 闭包直写 durable——
   * 11e-2 装配面的复刻，驱动面零特设。
   */
  function makeTodoAgentTool(session: SessionLog): AgentTool {
    const def = createTodoTool((data) => session.append('todo/write', data));
    return {
      name: def.name,
      description: def.description,
      parameters: def.parameters,
      execute: (toolCallId, args) => def.execute(args, { toolCallId }),
    };
  }

  function todoCall(): AssistantMessage {
    return assistant({
      stopReason: 'toolUse',
      content: [
        {
          type: 'toolCall',
          id: 't-todo',
          name: 'todo',
          arguments: { items: [{ status: 'in-progress', content: '任务甲', activeForm: '正在任务甲' }] },
        },
      ],
    });
  }

  it('轮内写表 → 同 run 后续请求尾注清单 UserMessage（瞬态：不落 durable）', async () => {
    const session = new SessionLog({ sessionId: 's-todo' });
    const { driver, seen } = makeDriver({
      session,
      tools: [makeTodoAgentTool(session)],
      scripts: [todoCall(), assistant({ content: [{ type: 'text', text: '收' }] })],
    });
    const result = await driver.submit('问');
    expect(result.status).toBe('completed');
    // 首请求零注入（种子出手即重置——fold 倒扫先遇种子 user/message）
    expect(seen[0]!.messages[seen[0]!.messages.length - 1]).toMatchObject({ role: 'user', content: '问' });
    // 第二请求尾注清单（轮内 todo/write 在种子之后——fold 命中注入）
    const tail = seen[1]!.messages[seen[1]!.messages.length - 1];
    expect(tail).toMatchObject({ role: 'user' });
    expect((tail as { content?: unknown }).content).toContain('当前任务清单');
    expect((tail as { content?: unknown }).content).toContain('正在任务甲');
    // 瞬态纪律：durable 唯一 user/message = 种子本体；清单恰一笔 todo/write
    expect(types(driver).filter((type) => type === 'user/message')).toHaveLength(1);
    expect(dataOf(driver, 'todo/write')).toHaveLength(1);
  });

  it('无 todo/write → 零注入（上下文尾即种子，不打扰）', async () => {
    const { driver, seen } = makeDriver({ scripts: [assistant({})] });
    await driver.submit('问');
    expect(seen[0]!.messages).toHaveLength(1); // 请求时点流未产——仅种子 user
    expect(seen[0]!.messages[0]).toMatchObject({ role: 'user', content: '问' });
  });

  it('重置语义：run 内建表后用户再度出手 → 新 run 首请求零注入（推导承载 run 重置）', async () => {
    const session = new SessionLog({ sessionId: 's-todo-reset' });
    const { driver, seen } = makeDriver({
      session,
      tools: [makeTodoAgentTool(session)],
      scripts: [todoCall(), assistant({ content: [{ type: 'text', text: '收' }] }), assistant({})],
    });
    await driver.submit('第一问'); // run1：轮内建表（第二请求注入）
    const result = await driver.submit('第二问'); // run2：新种子出手 → 重置
    expect(result.status).toBe('completed');
    const tail = seen[2]!.messages[seen[2]!.messages.length - 1];
    expect(tail).toMatchObject({ role: 'user', content: '第二问' });
    expect((tail as { content?: unknown }).content ?? '').not.toContain('当前任务清单');
  });
});

/* ---------------- context_transform 瀑布派发（批 19 销账笔——03 §2.4 最后关口） ---------------- */

describe('ConversationDriver context_transform 瀑布派发', () => {
  it('词汇自举注册（一词两册幂等）：裸总线构造后词在场；同总线二次构造不撞名', () => {
    const dispatch = new EventDispatch();
    expect(dispatch.isRegistered(CONTEXT_TRANSFORM_EVENT)).toBe(false); // 裸总线零词
    makeDriver({ dispatch, scripts: [assistant({})] });
    expect(dispatch.isRegistered(CONTEXT_TRANSFORM_EVENT)).toBe(true); // 驱动自举补位
    // bootPlugins 预注册在前 + 驱动自举在后 = 已注册词跳过（不抛 EVENT_DUPLICATE）
    expect(
      () =>
        new ConversationDriver({
          session: new SessionLog({ sessionId: 's-ct-twice' }),
          scope: Scope.createRoot(),
          dispatch, // 同总线二次自举
          streamFn: scriptedStreamFn([assistant({})]),
          convertToLlm: passthrough,
          model: 'test/model',
        }),
    ).not.toThrow();
  });

  it('零监听器直通：无 handler 管线原值原样（no-op 安全）', async () => {
    const { driver, seen } = makeDriver({ scripts: [assistant({})] });
    await driver.submit('问');
    expect(seen[0]!.messages).toHaveLength(1); // 仅种子 user——瀑布零打扰
    expect(seen[0]!.messages[0]).toMatchObject({ role: 'user', content: '问' });
  });

  it('handler 就地 push 注入进请求尾（载荷 {sessionId, messages}——LLM 形可变数组就地改写）', async () => {
    const dispatch = new EventDispatch();
    const seenPayloads: ContextTransformInput[] = [];
    const { driver, seen } = makeDriver({ dispatch, scripts: [assistant({})] });
    dispatch.onWaterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, async (payload, next) => {
      seenPayloads.push(payload);
      payload.messages.push({ role: 'user', content: '差分注入体', timestamp: 1 });
      return next(payload);
    });
    await driver.submit('问');
    expect(seenPayloads).toHaveLength(1);
    expect(seenPayloads[0]!.sessionId).toBe('s-driver'); // 载荷会话键
    // 注入体到达 LLM 请求尾；瞬态纪律——durable 唯一 user/message = 种子
    expect(seen[0]!.messages).toHaveLength(2);
    expect(seen[0]!.messages[1]).toMatchObject({ role: 'user', content: '差分注入体' });
    expect(types(driver).filter((type) => type === 'user/message')).toHaveLength(1);
  });

  it('注入序：瀑布注入先于 todo 快照（todo 恒最后——05 §1.1）', async () => {
    const session = new SessionLog({ sessionId: 's-ct-order' });
    const dispatch = new EventDispatch();
    const todoDef = createTodoTool((data) => session.append('todo/write', data));
    const todoTool: AgentTool = {
      name: todoDef.name,
      description: todoDef.description,
      parameters: todoDef.parameters,
      execute: (toolCallId, args) => todoDef.execute(args, { toolCallId }),
    };
    const { driver, seen } = makeDriver({
      session,
      dispatch,
      tools: [todoTool],
      scripts: [
        assistant({
          stopReason: 'toolUse',
          content: [
            {
              type: 'toolCall',
              id: 't-ct-todo',
              name: 'todo',
              arguments: { items: [{ status: 'in-progress', content: '任务甲' }] },
            },
          ],
        }),
        assistant({}),
      ],
    });
    dispatch.onWaterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, (payload, next) => {
      payload.messages.push({ role: 'user', content: '瀑布注入', timestamp: 1 });
      return next(payload);
    });
    await driver.submit('问');
    // 第二请求（toolCall 轮已建表）：序 = [种子, assistant, toolResult, 瀑布注入, todo 快照]
    const messages = seen[1]!.messages;
    expect(messages).toHaveLength(5);
    expect(messages[3]).toMatchObject({ role: 'user', content: '瀑布注入' });
    expect((messages[4] as { content?: unknown }).content).toContain('当前任务清单');
  });

  it('管线失败上抛：submit 拒绝携变换前原批（03 §2.4 审计保输入——LLM 请求未发出）', async () => {
    const dispatch = new EventDispatch();
    const { driver, seen } = makeDriver({ dispatch, scripts: [assistant({})] });
    dispatch.onWaterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, async () => {
      throw new Error('handler 炸');
    });
    let caught: unknown;
    try {
      await driver.submit('问');
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe('handler 炸'); // 管线失败语义沿链传播（驱动不加吞）
    // 审计保输入：错误对象携带变换前原批（驱动侧 catch 唯一加写的字段）
    const original = (caught as { originalMessages?: unknown }).originalMessages;
    expect(Array.isArray(original)).toBe(true);
    expect((original as { role: string }[]).at(-1)).toMatchObject({ role: 'user', content: '问' });
    expect(seen).toHaveLength(0); // LLM 请求未发出（组装关口失败先于 streamFn）
  });

  it('组装抛错提醒槽不残留：context_transform 抛错崩溃后，下请求不注入陈旧提醒（跨请求不残留契约——挖掘 19 轮 G-1）', async () => {
    const dispatch = new EventDispatch();
    // 双开关编舞：transformThrows 幕 1 抛错崩溃 / pushReminder 幕 2 停推（残留与新暂存分立——红锚只对残留敏感）
    let transformThrows = true;
    let pushReminder = true;
    const { driver, seen } = makeDriver({ dispatch, scripts: [assistant({})] });
    dispatch.onWaterfall<PreStepInput>(AGENT_PRE_STEP_EVENT, (payload, next) => {
      if (pushReminder) payload.reminders.push('预算提醒甲');
      return next(payload);
    });
    dispatch.onWaterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, async (_payload, next) => {
      if (transformThrows) throw new Error('handler 炸');
      return next(_payload);
    });
    // 幕 1：pre_step 暂存后组装关口抛错 → run 崩溃（submit 拒绝——管线失败沿链传播）
    let caught: unknown;
    try {
      await driver.submit('一问');
    } catch (err) {
      caught = err;
    }
    expect((caught as Error).message).toBe('handler 炸');
    expect(seen).toHaveLength(0); // LLM 请求未发出
    // 幕 2：抛错摘除 + pre_step 不再推送 → 下请求组装只含种子——暂存槽的
    // 陈旧提醒不得注入（一次 pre_step 暂存对应一次请求组装，组装失败即弃）
    transformThrows = false;
    pushReminder = false;
    await driver.submit('二问');
    expect(seen).toHaveLength(1);
    const contents = seen[0]!.messages.map((m) => (typeof m.content === 'string' ? m.content : ''));
    expect(contents.some((c) => c.includes('预算提醒甲'))).toBe(false); // 修前红锚：残留注入则炸
  });
});

/* ---------------- 11f 纵切：披露段注入 / 审批挂起通知 / onRunSettled ---------------- */

describe('ConversationDriver 环境披露段注入（04 §11——cache 经济批 RP1 迁层后形）', () => {
  it('披露段注入消息尾瞬态族首位（不进 systemPrompt）；header 快照钉死原始值（披露永不入账）', async () => {
    const { driver, seen } = makeDriver({
      scripts: [assistant({})],
      environmentDisclosure: () => '【环境披露】工作区块',
    });
    await driver.submit('问');
    // 迁层定形（04 §11——cache 经济批 RP1）：systemPrompt 会话内恒定，披露段
    // 改注入消息尾瞬态 UserMessage（git/插件计数/日期三 volatile 件 churn 不再
    // 杀前缀缓存）；瞬态族首位（先于 reminders/预算预警/goal 沉淀/todo）
    expect(seen[0]!.systemPrompt).toBe('sys');
    const messages = seen[0]!.messages;
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatchObject({ role: 'user', content: '【环境披露】工作区块' });
    // 快照序钉死：request/header 落的是装配面原始 systemPrompt
    expect((dataOf(driver, 'request/header')[0] as { systemPrompt: string }).systemPrompt).toBe('sys');
  });

  it('无原始 systemPrompt：披露段仍独立注入消息尾（systemPrompt 维持缺席）', async () => {
    const { driver, seen } = makeDriver({
      scripts: [assistant({})],
      systemPrompt: undefined,
      environmentDisclosure: () => '只有披露',
    });
    await driver.submit('问');
    expect(seen[0]!.systemPrompt).toBeUndefined();
    expect((seen[0]!.messages[1] as { content?: unknown }).content).toBe('只有披露');
  });

  it('披露段返回 null = 零注入（systemPrompt 维持原始值、消息尾无瞬态追写）', async () => {
    const { driver, seen } = makeDriver({
      scripts: [assistant({})],
      environmentDisclosure: () => null,
    });
    await driver.submit('问');
    expect(seen[0]!.systemPrompt).toBe('sys');
    expect(seen[0]!.messages).toHaveLength(1);
  });

  it('沙箱行第六件双态（F2——host 真源接通）：切档下一请求披露行变（请求尾重算）+ 坏词 warn 降级省行不炸请求', async () => {
    // host 真源直通（createSandboxDisclosureSource + renderEnvironmentDisclosure
    // ——测试件豁免 topology 两账分离）：锁「seam 每请求携 sessionId 重取 +
    // fold 现值随切档事件变」的 driver 级编舞（runtime 装配同构表达式）。
    const warnings: string[] = [];
    let eventsOf: () => readonly SessionEvent[] = () => [];
    const source = createSandboxDisclosureSource({
      boot: 'workspace-write',
      eventsOf: (sessionId) => (sessionId === undefined ? [] : eventsOf()),
      warn: (message) => warnings.push(message),
    });
    const { driver, seen } = makeDriver({
      scripts: [assistant({}), assistant({}), assistant({})],
      environmentDisclosure: (sessionId) => renderEnvironmentDisclosure({ sandbox: source(sessionId) }),
    });
    eventsOf = () => driver.session.events();
    // ① 基线：boot 解析值进第六件（M2——无切档事件恒 boot）
    await driver.submit('一');
    expect(String((seen[0]!.messages.at(-1) as { content?: unknown }).content)).toContain('- 沙箱: workspace-write');
    // ② 切档：append 即改 fold 现值——下一请求披露行变（请求尾派生重算语义；
    //    与执法面同 fold 单源，回显与执法不漂移）
    driver.session.append('sandbox/mode', { mode: 'read-only' });
    await driver.submit('二');
    expect(String((seen[1]!.messages.at(-1) as { content?: unknown }).content)).toContain('- 沙箱: read-only');
    // ③ 坏词：披露位 warn 降级——第六件省略、请求照发不炸（m2 分位——
    //    与工具位 fail-closed 分职：披露是回显、执行是执法）。最小台只喂
    //    sandbox 一件 → 降级即整段 null 零注入（消息尾无披露追写）。
    driver.session.append('sandbox/mode', { mode: 'ULTRA' });
    await driver.submit('三');
    expect(seen).toHaveLength(3); // 第三请求照发照答（降级不炸请求）
    expect(
      seen[2]!.messages.some((message) => String((message as { content?: unknown }).content).includes('沙箱')),
    ).toBe(false); // 第六件省略（无沙箱行呈现）
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('SANDBOX_MODE_INVALID');
  });
});

/* ---------------- 19a 消费腿：插件提示词段注入（03 §2.5 注册即生效面） ---------------- */

describe('ConversationDriver 插件提示词段注入（批 19a 消费腿）', () => {
  it('sections 拼入 systemPrompt 尾、披露段独立注入消息尾（迁层后两区分离）；快照钉死原始值', async () => {
    // 回归锁：披露段拼接曾基于 context.systemPrompt 丢 sections——迁层后
    // sections 独占 systemPrompt 尾（会话内恒定面主体）、披露段走消息尾
    const { driver, seen } = makeDriver({
      scripts: [assistant({})],
      pluginSections: () => '【插件段】skills 清单',
      environmentDisclosure: () => '【环境披露】工作区块',
    });
    await driver.submit('问');
    expect(seen[0]!.systemPrompt).toBe('sys\n\n【插件段】skills 清单');
    expect((seen[0]!.messages[1] as { content?: unknown }).content).toBe('【环境披露】工作区块');
    // 快照序钉死：request/header 落装配面原始 systemPrompt（瞬态段不入账）
    expect((dataOf(driver, 'request/header')[0] as { systemPrompt: string }).systemPrompt).toBe('sys');
  });

  it('每请求重取（注册即生效面）：两次调用取值器各见各的段——段集动态不冻结', async () => {
    let current = '段一';
    const { driver, seen } = makeDriver({
      scripts: [assistant({}), assistant({})],
      pluginSections: () => current,
    });
    await driver.submit('一问');
    current = '段二'; // 模拟运行期新注册（boot.promptSections 物化随注册面增长）
    await driver.submit('二问');
    expect(seen[0]!.systemPrompt).toBe('sys\n\n段一');
    expect(seen[1]!.systemPrompt).toBe('sys\n\n段二');
  });

  it('空串 = 零拼接（与披露段同判空律）；无原始 systemPrompt 时段独立成体', async () => {
    const { driver, seen } = makeDriver({ scripts: [assistant({})], pluginSections: () => '' });
    await driver.submit('问');
    expect(seen[0]!.systemPrompt).toBe('sys'); // 空段跳过
    const { driver: bare, seen: bareSeen } = makeDriver({
      scripts: [assistant({})],
      systemPrompt: undefined,
      pluginSections: () => '只有段',
    });
    await bare.submit('问');
    expect(bareSeen[0]!.systemPrompt).toBe('只有段'); // 无前导换行
  });
});

describe('ConversationDriver 子代理审批挂起通知（04 §10）', () => {
  it('idle：followUp 起跑——通知消息进 timeline 与 durable（source + dedupeKey 原样落账）', async () => {
    const { driver, seen } = makeDriver({ scripts: [assistant({})] });
    const receipt = await driver.notifySubagentApprovalPending({
      approvalId: 'ap1',
      jobName: '检索任务',
      toolName: 'bash',
    });
    expect(receipt.status).toBe('completed'); // 通知即种子——run 起跑收答
    // durable：恰一条通知 user/message，source 归因 + 幂等键随行
    const users = dataOf(driver, 'user/message');
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ source: 'subagent-approval-pending', dedupeKey: 'subagent-approval:ap1' });
    expect((users[0] as { content: string }).content).toContain('检索任务');
    expect((users[0] as { content: string }).content).toContain('bash');
    expect((users[0] as { content: string }).content).toContain('请勿代答'); // 纯信息位文案
    // 通知进了模型请求上下文（timeline 种子）
    const seeded = seen[0]!.messages as Array<{ role: string; content: unknown }>;
    expect(seeded.some((m) => m.role === 'user' && String(m.content).includes('检索任务'))).toBe(true);
  });

  it('busy：steer 通道——在飞 run 搭车消费（同 run 续跑，通知不丢）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver, seen } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '一答' }] }), assistant({})],
      gates: [gate],
    });
    const first = driver.submit('一问');
    const notified = driver.notifySubagentApprovalPending({ approvalId: 'ap2', jobName: '任务', toolName: 'write' });
    expect(notified).toBe(first); // busy → 同一 run 收执
    release();
    expect((await first).status).toBe('completed');
    expect(dataOf(driver, 'user/message')).toHaveLength(2); // 种子 + 通知
    const secondMessages = seen[1]!.messages as Array<{ role: string; content: unknown }>;
    expect(secondMessages.some((m) => m.role === 'user' && String(m.content).includes('任务'))).toBe(true);
  });

  it('恰一条幂等：同 approvalId 二投 → injected 回执复用原 seq、零新落账；异 id 新通知', async () => {
    const { driver } = makeDriver({ scripts: [assistant({}), assistant({})] });
    await driver.notifySubagentApprovalPending({ approvalId: 'ap3', jobName: '甲', toolName: 'bash' });
    const seqBefore = driver.session.events().filter((e) => e.type === 'user/message').length;
    const dup = await driver.notifySubagentApprovalPending({ approvalId: 'ap3', jobName: '甲', toolName: 'bash' });
    expect(dup).toMatchObject({ status: 'injected' }); // 已在日志——幂等零动作
    expect(driver.session.events().filter((e) => e.type === 'user/message')).toHaveLength(seqBefore);
    // 不同审批 = 不同键 → 新通知照常注入
    const fresh = await driver.notifySubagentApprovalPending({ approvalId: 'ap4', jobName: '乙', toolName: 'bash' });
    expect(fresh.status).toBe('completed');
    expect(driver.session.events().filter((e) => e.type === 'user/message')).toHaveLength(seqBefore + 1);
  });

  it('dismantled：inject 通道——只落 durable 不起 run（dedupeKey 随行可幂等）', async () => {
    const { driver } = makeDriver({ scripts: [assistant({})] });
    driver.dismantle();
    const receipt = await driver.notifySubagentApprovalPending({ approvalId: 'ap5', jobName: '丙', toolName: 'read' });
    expect(receipt).toMatchObject({ status: 'injected' });
    expect(types(driver)).toEqual(['user/message']);
    const dup = await driver.notifySubagentApprovalPending({ approvalId: 'ap5', jobName: '丙', toolName: 'read' });
    expect(dup).toMatchObject({ status: 'injected' });
    expect(types(driver)).toEqual(['user/message']); // 幂等：不叠第二条
  });
});

describe('ConversationDriver run 终态回调（ctx.agent onRunSettled）', () => {
  it('每次 run 结算恰一回调：{result, sessionId} 信封；连续两 run 两回调', async () => {
    const scope = Scope.createRoot();
    const events: Array<{ result: string; sessionId: string }> = [];
    const agent = provideAgentService(scope);
    agent.onRunSettled((event) => void events.push({ result: event.result.status, sessionId: event.sessionId }));
    const { driver } = makeDriver({
      scope,
      scripts: [assistant({}), assistant({ stopReason: 'error', errorMessage: 'x' })],
    });
    await driver.submit('一问');
    expect(events).toEqual([{ result: 'completed', sessionId: 's-driver' }]);
    await driver.submit('二问');
    expect(events.map((e) => e.result)).toEqual(['completed', 'failed']);
  });

  it('订阅者异常隔离：单订阅者故障不反噬 run 结算与回执', async () => {
    const scope = Scope.createRoot();
    const service = provideAgentService(scope);
    const recorded: string[] = [];
    service.onRunSettled(() => {
      throw new Error('订阅者故障');
    });
    service.onRunSettled((event) => void recorded.push(event.result.status));
    const { driver } = makeDriver({ scope, scripts: [assistant({})] });
    const result = await driver.submit('问');
    expect(result.status).toBe('completed');
    expect(recorded).toEqual(['completed']);
  });
});

/* ---------------- goal 驱动侧接线（批 #99——agent_pre_step 发射 + goalDeposit 注入 + onRunSettled 回执） ---------------- */

describe('ConversationDriver goal 驱动侧接线（批 #99）', () => {
  it('agent_pre_step 词汇自举：裸总线构造后词在场（同 context_transform 律）', () => {
    const dispatch = new EventDispatch();
    expect(dispatch.isRegistered(AGENT_PRE_STEP_EVENT)).toBe(false); // 裸总线零词
    makeDriver({ dispatch, scripts: [assistant({})] });
    expect(dispatch.isRegistered(AGENT_PRE_STEP_EVENT)).toBe(true); // 驱动自举补位
  });

  it('agent_pre_step 刹停：监听器置 stop → 零 LLM 请求 + warn + completed/stop（载荷 {sessionId, reminders}——stop 后置）', async () => {
    const dispatch = new EventDispatch();
    const warns: string[] = [];
    const payloads: PreStepInput[] = [];
    const { driver, seen } = makeDriver({
      dispatch,
      scripts: [], // 脚本空——任何模型请求即耗尽抛红
      warn: (message) => void warns.push(message),
    });
    dispatch.onWaterfall<PreStepInput>(AGENT_PRE_STEP_EVENT, (payload, next) => {
      payloads.push(payload);
      payload.stop = { reason: 'goal 前台预算上限已到（预算复验停止）' };
      return next(payload);
    });
    const result = await driver.submit('问');
    // 载荷形（toMatchObject——监听器置 stop 是入参同引用直改，快照晚于置位）
    expect(payloads).toMatchObject([{ sessionId: 's-driver', reminders: [] }]);
    expect(seen).toHaveLength(0); // LLM 请求零发出（刹车先于 turn_start——零 dangling turn）
    expect(result).toMatchObject({ status: 'completed', stopReason: 'stop' });
    expect(warns.join('\n')).toContain('agent_pre_step 刹停');
  });

  it('agent_pre_step reminders：经瀑布注入请求尾单条拼合（瞬态纪律——durable 零落账）', async () => {
    const dispatch = new EventDispatch();
    const { driver, seen } = makeDriver({ dispatch, scripts: [assistant({})] });
    dispatch.onWaterfall<PreStepInput>(AGENT_PRE_STEP_EVENT, (payload, next) => {
      payload.reminders.push('提醒甲', '提醒乙');
      return next(payload);
    });
    await driver.submit('问');
    expect(seen[0]!.messages).toHaveLength(2); // 种子 + reminders 单条
    expect(seen[0]!.messages[1]).toMatchObject({ role: 'user', content: '提醒甲\n提醒乙' });
    expect(types(driver).filter((type) => type === 'user/message')).toHaveLength(1); // durable 唯一 user = 种子
  });

  it('goalDeposit 注入：供给位注入请求尾（04 §3.7 轮间沉淀）+ null 零注入', async () => {
    let supply: string | null = '目标：写周报\n计划态：open 2 项 / completed 0 项';
    const { driver, seen } = makeDriver({
      scripts: [assistant({}), assistant({})],
      goalDeposit: () => supply,
    });
    await driver.submit('一问');
    expect(seen[0]!.messages[seen[0]!.messages.length - 1]).toMatchObject({
      role: 'user',
      content: '目标：写周报\n计划态：open 2 项 / completed 0 项',
    });
    expect(types(driver).filter((type) => type === 'user/message')).toHaveLength(1); // 瞬态纪律
    supply = null; // 次请求零注入（goal 未装载/无 active 形）
    await driver.submit('二问');
    expect(seen[1]!.messages[seen[1]!.messages.length - 1]).toMatchObject({ role: 'user', content: '二问' });
  });

  it('onRunSettled 回执：窗扫 assistant/message 计数 + seeds 归因（user 源 true / schedule 源 false）+ 窗锚/后台性扩形', async () => {
    const receipts: RunSettledReceipt[] = [];
    const { driver } = makeDriver({
      scripts: [assistant({}), assistant({}), assistant({})], // 三 run 各一轮
      onRunSettled: (receipt) => void receipts.push(receipt),
    });
    await driver.submit('一问'); // 缺省 source 'user' → 真人入口 true
    await driver.submit('挂钟问', { source: 'schedule' }); // tick 源机器轮 → false（唤醒预算不复位）
    expect(receipts).toHaveLength(2);
    // 批 #41/#44 扩形：seqFromLaunch（窗锚——组合根桥接扫 (seqFromLaunch, settle]）
    // + backgroundLane（priority 声明位）。首 run 空盘起跑锚 0。
    expect(receipts[0]).toMatchObject({
      sessionId: 's-driver',
      assistantMessages: 1,
      userInitiated: true,
      status: 'completed',
      seqFromLaunch: 0,
      backgroundLane: false,
    });
    // 窗锚推进律：次 run 锚 > 首 run 锚（两 run 窗不交叠——桥接恰一笔/assistant
    // 的机制前提；桥接双计防线在组合根 e2e 另锁）
    expect(receipts[1]!.seqFromLaunch).toBeGreaterThan(receipts[0]!.seqFromLaunch);
    expect(receipts[1]).toMatchObject({ userInitiated: false, status: 'completed', backgroundLane: false });
    // 后台道声明位：submit 携 backgroundLane → 回执如实携带（priority 源）
    await driver.submit('后台问', { source: 'schedule', backgroundLane: true });
    expect(receipts[2]).toMatchObject({ backgroundLane: true, status: 'completed' });
  });

  it('onRunSettled 崩溃形：StreamFn 违约 = 计数 0 + status 键缺席（不虚构——crashed run 记账不漏账）', async () => {
    const receipts: RunSettledReceipt[] = [];
    const { driver } = makeDriver({
      // 违「StreamFn 永不抛」契约的注入——settled 拒绝分支 noteRunSettled
      // 无 status 实参（launch 崩溃路径）；若该分支漏调 noteRunSettled，崩溃
      // run 的 assistant 计数停止进窗——goal 日帽/预算对 crashed run 全漏账且
      // 无测试变红（2026-09-11 遗漏扫描批 test-gap-4 补锁——正常完成形之外
      // 的第二形）。
      streamFn: () => {
        throw new Error('崩溃注入');
      },
      onRunSettled: (receipt) => void receipts.push(receipt),
    });
    await expect(driver.submit('问')).rejects.toThrow('崩溃注入');
    // toStrictEqual 严查键集：status 键必须缺席（undefined 值键也算在场——
    // 「不虚构终值」半面）；扩形键 seqFromLaunch/backgroundLane 照落（crashed
    // run 的记账窗锚不缺席——桥接窗扫照常可用）。
    expect(receipts).toStrictEqual([
      { sessionId: 's-driver', assistantMessages: 0, userInitiated: true, seqFromLaunch: 0, backgroundLane: false },
    ]);
  });

  it('onRunSettled 自防炸：钩异常不反噬 run 终态（warn 落面）', async () => {
    const warns: string[] = [];
    const { driver } = makeDriver({
      scripts: [assistant({})],
      warn: (message) => void warns.push(message),
      onRunSettled: () => {
        throw new Error('记账炸');
      },
    });
    const result = await driver.submit('问');
    expect(result.status).toBe('completed');
    expect(warns.join('\n')).toContain('run 结算记账失败');
  });
});

/* ---------------- 预算预警注入（04 §5 软着陆层——遗漏审计批 H） ---------------- */

describe('ConversationDriver 预算预警注入（批 H）', () => {
  it('budgetAdvisory 注入：非空文案进请求尾单条（瞬态纪律——durable 零落账）+ null 零注入', async () => {
    let supply: string | null = '[预算预警 URGENT] 当日后台预算已用约 85%。请停止开启新的工作腿。';
    const { driver, seen } = makeDriver({
      scripts: [assistant({}), assistant({})],
      budgetAdvisory: () => supply,
    });
    await driver.submit('一问');
    expect(seen[0]!.messages[seen[0]!.messages.length - 1]).toMatchObject({ role: 'user', content: supply });
    expect(types(driver).filter((type) => type === 'user/message')).toHaveLength(1); // durable 唯一 user = 种子
    supply = null; // 次请求零注入（前台会话/未达档位形）
    await driver.submit('二问');
    expect(seen[1]!.messages[seen[1]!.messages.length - 1]).toMatchObject({ role: 'user', content: '二问' });
  });

  it('注入序定律：reminders → 预算预警 → goal 沉淀 → todo 恒最后（05 §1.1）', async () => {
    const dispatch = new EventDispatch();
    const { driver, seen } = makeDriver({
      dispatch,
      scripts: [assistant({})],
      budgetAdvisory: () => '[预算提示 NOTICE] 当日后台预算已用约 70%。',
      goalDeposit: () => 'goal 沉淀文案',
    });
    dispatch.onWaterfall<PreStepInput>(AGENT_PRE_STEP_EVENT, (payload, next) => {
      payload.reminders.push('提醒甲');
      return next(payload);
    });
    await driver.submit('问');
    // 预期消息序：种子 user → reminders（提醒甲）→ 预算预警 → goal 沉淀 → todo
    //（todo 快照 null 时缺席——本例未建 todo 表，断言前四层序）
    const contents = seen[0]!.messages.map((m) => (m.role === 'user' ? String(m.content) : `(${m.role})`));
    expect(contents.indexOf('提醒甲')).toBeLessThan(contents.findIndex((c) => c.includes('预算提示 NOTICE')));
    expect(contents.findIndex((c) => c.includes('预算提示 NOTICE'))).toBeLessThan(contents.indexOf('goal 沉淀文案'));
    expect(contents[contents.length - 1]).toBe('goal 沉淀文案'); // todo 缺席时 goal 沉淀收尾
  });

  it('注入位缺席 = 零注入（缺省形零破口）', async () => {
    const { driver, seen } = makeDriver({ scripts: [assistant({})] });
    await driver.submit('问');
    expect(seen[0]!.messages).toHaveLength(1); // 仅种子
  });

  it('run 车道透传（2026-09-13 修复批——修前红）：backgroundLane 声明随 run 起跑达取值器；结算后回落 false', async () => {
    // 取值器实参账：每次调用记录当前 run 车道（修复前零参调用恒 undefined）
    const lanes: boolean[] = [];
    const { driver, seen } = makeDriver({
      scripts: [assistant({}), assistant({})],
      budgetAdvisory: (backgroundLane) => {
        lanes.push(backgroundLane);
        return backgroundLane ? '[预算提示 NOTICE] 后台道。' : null;
      },
    });
    await driver.submit('后台问', { backgroundLane: true });
    expect(lanes).toEqual([true]); // 声明位随起跑透传（busy 搭车前的首请求）
    expect(seen[0]!.messages[seen[0]!.messages.length - 1]).toMatchObject({
      role: 'user',
      content: '[预算提示 NOTICE] 后台道。',
    });
    // 前台 submit：车道 false + 零注入（同会话次 run——车道随起跑 submit 覆写）
    await driver.submit('前台问');
    expect(lanes).toEqual([true, false]);
    expect(seen[1]!.messages[seen[1]!.messages.length - 1]).toMatchObject({
      role: 'user',
      content: '前台问',
    });
  });
});

/* ---------------- session/lifecycle 活体广播（04 §6 e-2 观测腿） ---------------- */

describe('ConversationDriver session/lifecycle 活体广播', () => {
  it('构造器自举注册词汇（幂等）：同总线二次构造不撞 EVENT_DUPLICATE', () => {
    const dispatch = new EventDispatch();
    makeDriver({ dispatch, scripts: [] });
    makeDriver({ dispatch, scripts: [] }); // 幂等跳过已注册词——独立装配形双源
    expect(dispatch.isRegistered(SESSION_LIFECYCLE_EVENT)).toBe(true);
  });

  it('一 run 两拍：run-started（无 wake 位）→ run-settled（status=completed）', async () => {
    const dispatch = new EventDispatch();
    const { driver } = makeDriver({
      dispatch,
      scripts: [assistant({ content: [{ type: 'text', text: '答' }] })],
    });
    const events: SessionLifecycleEvent[] = [];
    dispatch.on(SESSION_LIFECYCLE_EVENT, (event) => void events.push(event as SessionLifecycleEvent));
    await driver.submit('问');
    expect(events).toEqual([
      { sessionId: 's-driver', phase: 'run-started' },
      { sessionId: 's-driver', phase: 'run-settled', status: 'completed' },
    ]);
  });

  it('唤醒起跑携 wake 位：backgroundWave 提交的 run-started 带 wake:true', async () => {
    const dispatch = new EventDispatch();
    const { driver } = makeDriver({
      dispatch,
      scripts: [assistant({ content: [{ type: 'text', text: '答' }] })],
    });
    const events: SessionLifecycleEvent[] = [];
    dispatch.on(SESSION_LIFECYCLE_EVENT, (event) => void events.push(event as SessionLifecycleEvent));
    await driver.submit('唤醒', { backgroundWake: true });
    expect(events[0]).toEqual({ sessionId: 's-driver', phase: 'run-started', wake: true });
    expect(events[1]).toMatchObject({ phase: 'run-settled', status: 'completed' });
  });

  it('崩溃路径收口：StreamFn 违约抛出 = run-settled 无 status（只报收口不虚构终值）', async () => {
    const dispatch = new EventDispatch();
    const { driver } = makeDriver({
      dispatch,
      // 违「StreamFn 永不抛」契约的注入——loop 零 try/catch 直传 runTurns，
      // settled 停留 undefined（finally 面的崩溃档）
      streamFn: () => {
        throw new Error('崩溃注入');
      },
    });
    const events: SessionLifecycleEvent[] = [];
    dispatch.on(SESSION_LIFECYCLE_EVENT, (event) => void events.push(event as SessionLifecycleEvent));
    await expect(driver.submit('问')).rejects.toThrow('崩溃注入');
    expect(events).toEqual([
      { sessionId: 's-driver', phase: 'run-started' },
      { sessionId: 's-driver', phase: 'run-settled' }, // status 缺席——无 RunResult 不编造
    ]);
  });
});

/* ---------------- e-4 操控腿驱动面（03 §2.2 第十一面） ---------------- */

describe('ConversationDriver 跨会话操控驱动面（e-4——deliverControl/链深位/source 专属受理）', () => {
  /** 操控注入消息构造（source 由受理面铸——测试直取铸形） */
  const controlMessage = (source: UserMessage['source']): UserMessage => ({
    role: 'user',
    content: '跨会话指令',
    timestamp: 0,
    source,
  });

  it('submit 对 session: 前缀 source fail-loud 拒（provenance 盖章单源——05 §3.1：前缀专属受理面铸，结构性防伪造）', async () => {
    const { driver } = makeDriver({});
    expect(() => driver.submit('问', { source: 'session:s-other' })).toThrowError(/session: 前缀/);
    // 既有合法面不受影响：channel: 前缀与字面量照常受理
    const ok = makeDriver({ scripts: [assistant({})] });
    await ok.driver.submit('问', { source: 'channel:webui' });
    expect(dataOf(ok.driver, 'user/message')[0]).toMatchObject({ source: 'channel:webui' });
  });

  it('a2a 链深更新律：人面输入归 0 / plugin: 源归 1 / deliverControl 专径递推（03 §2.2 回合护栏计数位）', () => {
    // 停摆形：零 run 零脚本——深度位更新在 routeMessage/deliverControl 入口，
    // inject 腿照置位（停摆落账的 session: 注入恢复后续跑，链深应保留）
    const { driver } = makeDriver({});
    driver.dismantle();
    // 专径递推：depthHint 直写（受理面算好传入）
    driver.deliverControl(controlMessage('session:s-caller'), 'msg-1', 3);
    expect(driver.a2aDepth).toBe(3);
    // 插件道注入（plugin: 源经 routeMessage）归 1
    void driver.submit('插件注入', { source: 'plugin:core:memory' });
    expect(driver.a2aDepth).toBe(1);
    // 专径再递推
    driver.deliverControl(controlMessage('session:s-caller'), 'msg-2', 2);
    expect(driver.a2aDepth).toBe(2);
    // 人面输入（treatedAsUser 源）归 0——用户在场即重置链深
    void driver.submit('人面输入');
    expect(driver.a2aDepth).toBe(0);
  });

  it('deliverControl 停摆腿：inject 落账携 seq、不唤醒（durable 承载——随下次启动带入）', () => {
    const { driver } = makeDriver({});
    driver.dismantle();
    const receipt = driver.deliverControl(controlMessage('session:s-caller'), 'msg-1', 1);
    expect(receipt).toEqual({ status: 'delivered', messageId: 'msg-1', seq: 0 });
    // durable 落账在场（source 盖章形）且零 run（停摆不唤醒）
    expect(dataOf(driver, 'user/message')).toEqual([{ content: '跨会话指令', source: 'session:s-caller' }]);
    expect(driver.running).toBe(false);
  });

  it('deliverControl busy 腿：steer 入列即席回执 queued（不搭车 run 结算）+ 撤回读面闭环', async () => {
    // gate 挂住第一次流调用 → run 在飞窗口
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver } = makeDriver({ scripts: [assistant({}), assistant({})], gates: [gate] });
    const runPromise = driver.submit('首问');
    await vi.waitFor(() => expect(driver.running).toBe(true));
    const receipt = driver.deliverControl(controlMessage('session:s-caller'), 'msg-9', 1);
    // 即席 queued 回执（submit busy 腿搭车 currentRun——deliverControl 不搭）
    expect(receipt).toEqual({ status: 'queued', messageId: 'msg-9' });
    // 在队可撤回（withdraw 读面闭环——true 撤到 / 再撤 false 已出队）
    expect(driver.withdrawQueued('msg-9')).toBe(true);
    expect(driver.withdrawQueued('msg-9')).toBe(false);
    release();
    const result = await runPromise;
    expect(result.status).toBe('completed');
    // 撤回件未进 durable（user/message 只有首问——submit 缺省 source='user' 落账）
    expect(dataOf(driver, 'user/message')).toEqual([{ content: '首问', source: 'user' }]);
  });

  it('deliverControl idle 腿：搁浅件合批 + 新件起跑 fire-and-forget（回执即时返、run 异常走 warn 不静默）', async () => {
    const { driver } = makeDriver({ scripts: [assistant({})] });
    const receipt = driver.deliverControl(controlMessage('session:s-caller'), 'msg-1', 1);
    expect(receipt).toEqual({ status: 'delivered', messageId: 'msg-1' });
    // fire-and-forget 起跑：回执先返，run 在后台结算（waitFor 收口防泄漏）
    await vi.waitFor(() => expect(driver.running).toBe(false));
    // durable 形：操控注入作种子起跑（user/message → turn/start → …）
    expect(types(driver)).toEqual(['user/message', 'turn/start', 'request/header', 'assistant/message', 'turn/end']);
    expect(dataOf(driver, 'user/message')).toEqual([{ content: '跨会话指令', source: 'session:s-caller' }]);
  });

  it('deliverControl idle 腿起跑异常走 warn 面不静默（无人 await 的 promise 不吞错）', async () => {
    const warnings: string[] = [];
    const { driver } = makeDriver({
      scripts: [], // 脚本耗尽 → 起跑即抛
      warn: (message) => warnings.push(message),
    });
    const receipt = driver.deliverControl(controlMessage('plugin:core:x'), 'msg-1', 1);
    expect(receipt.status).toBe('delivered');
    await vi.waitFor(() => expect(warnings.join('\n')).toContain('操控投递起跑异常'));
  });
});

/* ---------------- lane 帽 seam（04 §4 宿主级 run 并发帽——channels 消息语义批 m-2） ---------------- */

/**
 * 测试闸（seam 时序控制面——真闸件单测归 host/conversation-stack）：手动形
 * （manual=true）tryAcquire 恒 undefined、acquire 全挂起直到 flush 依序放行
 * ——排队窗口控制；自动形同步放行 + 计数（取位/释放恰一次断言面）。
 */
function testRunGate(manual = false) {
  const waiting: Array<(release: () => void) => void> = [];
  let acquired = 0;
  let released = 0;
  const countedRelease = (): void => {
    released += 1;
  };
  return {
    tryAcquire(): (() => void) | undefined {
      if (manual) return undefined; // 手动形恒满——强制走排队段
      acquired += 1;
      return countedRelease;
    },
    acquire: (): Promise<() => void> => {
      acquired += 1;
      return new Promise((resolve) => {
        if (manual) waiting.push(resolve);
        else resolve(countedRelease);
      });
    },
    /** 放行一条排队取位（手动形专用——真闸件在释放位无缝移交，此处手动续放） */
    flush() {
      const next = waiting.shift();
      if (next !== undefined) next(countedRelease);
    },
    get acquired(): number {
      return acquired;
    },
    get released(): number {
      return released;
    },
    get queued(): number {
      return waiting.length;
    },
  };
}

describe('ConversationDriver lane 帽 seam（04 §4——m-2）', () => {
  it('同步试位直通：起跑取位、run 终态释放各恰一次（零排队路径）', async () => {
    const gate = testRunGate();
    const { driver } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '答' }] })],
      acquireRunSlot: gate,
    });
    const result = await driver.submit('go');
    expect(result.status).toBe('completed');
    expect(gate.acquired).toBe(1); // tryAcquire 成功——同步直通恰一次
    expect(gate.released).toBe(1); // 终态释放恰一次（settled 两路挂——completed 路）
  });

  it('快路同步抛守卫：launch 同步段抛（run 起思考档位坏词）还位 + 转拒绝——帽不泄漏后续提交不死锁（A2 回归锁）', async () => {
    // 帽 1 真形闸：tryAcquire 满位返 undefined、acquire 满位真挂起等还位
    // ——泄漏形（守卫缺席）下第二次 submit 进排队腿永等，2s 竞速判死锁。
    let inFlight = 0;
    const waiters: Array<() => void> = [];
    const release = (): void => {
      inFlight -= 1;
      const next = waiters.shift();
      if (next !== undefined) next();
    };
    const gate = {
      tryAcquire(): (() => void) | undefined {
        if (inFlight >= 1) return undefined;
        inFlight += 1;
        return release;
      },
      acquire(): Promise<() => void> {
        return new Promise((resolve) => {
          const attempt = (): void => {
            if (inFlight < 1) {
              inFlight += 1;
              resolve(release);
            } else waiters.push(attempt);
          };
          attempt();
        });
      },
      get inFlight(): number {
        return inFlight;
      },
    };
    // 坏词取值器：fold 坏词 fail-loud 的最小模拟（launch :855 首个同步抛点）
    const badWord = (): never => {
      throw new Error('THINKING_LEVEL_INVALID 坏词模拟');
    };
    const { driver } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '答' }] })],
      acquireRunSlot: gate,
      thinkingLevel: badWord,
    });
    // 第一次提交：坏词同步抛 → 回执拒绝路（非同步上抛——回流面只接 rejection）
    // + 位即刻归还
    await expect(driver.submit('一')).rejects.toThrow('坏词模拟');
    expect(gate.inFlight).toBe(0); // 位已还——不泄漏
    // 第二次提交：帽内仍有位（守卫缺席形此处排队腿永等 = 全宿主 run 死锁形）
    const secondOutcome = await Promise.race([
      driver.submit('二').then(
        () => 'settled' as const,
        () => 'rejected' as const,
      ),
      new Promise<'timeout'>((resolve) => {
        setTimeout(() => resolve('timeout'), 2_000);
      }),
    ]);
    expect(secondOutcome).toBe('rejected'); // 防帽耗尽死锁——修复前此处 timeout
    expect(gate.inFlight).toBe(0);
  });

  it('受理即已落账（同步段保持）：试位直通形 submit 调用同步返回时种子已进 durable 事件流', () => {
    const gate = testRunGate();
    const { driver } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '答' }] })],
      acquireRunSlot: gate, // seam 在场——试位直通不得引入微任务边界
    });
    void driver.submit('go'); // 不 await——锁同步段落账（webui submitPrompt fire-and-forget 投影一致性回归锁）
    expect(driver.session.events().some((event) => event.type === 'user/message')).toBe(true);
  });

  it('seam 缺席 = 无帽直通（渐进增强零破口——既有行为回归锁）', async () => {
    const { driver } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '答' }] })],
    });
    const result = await driver.submit('go');
    expect(result.status).toBe('completed'); // 无 acquireRunSlot 场景不排队不起异常
  });

  it('排队不计在飞三性：running=false / 后续消息独立 run 不合批 / 排队件不经 PendingMessageQueue（withdraw 不可达）', async () => {
    const gate = testRunGate(true); // 手动形——取位挂起制造排队窗口
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '二答' }] }),
      ],
      acquireRunSlot: gate,
    });
    const first = driver.submit('一');
    const second = driver.submit('二'); // 排队期 currentRun 未置 → 判 idle 独立起跑（再排队）
    // 性一：排队不计在飞（busy 判据读已起跑形——interrupt 回执同判据源）
    expect(driver.running).toBe(false);
    expect(gate.queued).toBe(2); // 两 run 各自排队（同会话排队期新消息不合批）
    // 性三：排队件不经 PendingMessageQueue——撤回键无门（e-4 withdraw 射程仍限在队件）
    expect(driver.queuedItems()).toHaveLength(0);
    gate.flush(); // 放 run 一
    const firstResult = await first;
    expect(firstResult.status).toBe('completed');
    gate.flush(); // 放 run 二（真闸件在 run 一释放位无缝移交——手动形手动续放）
    const secondResult = await second;
    expect(secondResult.status).toBe('completed');
    // 性二：独立 run 不合批——run 一种子只含「一」（seen[0] 单条 user）
    expect(seen).toHaveLength(2);
    expect(seen[0]!.messages.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(seen[1]!.messages.filter((m) => m.role === 'user')).toHaveLength(2); // run 二含 durable 历史的「一」+ 自己的「二」
    // 两 run 各自起跑：durable 双份 turn/start
    const starts = driver.session.events().filter((event) => event.type === 'turn/start');
    expect(starts).toHaveLength(2);
    expect(gate.released).toBe(2); // 两 run 终态各释放一次
  });

  it('steer 腿不经闸：busy 期入列零新取位（闸只拦「新 run 诞生」形）', async () => {
    const gate = testRunGate();
    let openGate!: () => void;
    const gatePromise = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '答' }] }),
        assistant({ content: [{ type: 'text', text: '答二' }] }),
      ],
      gates: [gatePromise, undefined], // 第一次 LLM 调用挂起——制造 busy 窗口
      acquireRunSlot: gate,
    });
    const first = driver.submit('一');
    await vi.waitFor(() => expect(seen).toHaveLength(1)); // run 一已起跑且 LLM 调用在飞
    // busy：'二' 入列 steer——搭车在飞 run，不产生新 acquire
    const second = driver.submit('二');
    expect(gate.acquired).toBe(1); // 零新取位
    expect(driver.running).toBe(true); // 对照——已起跑形 busy 判据成立
    expect(driver.queuedItems()).toHaveLength(1); // steer 件在 PendingMessageQueue
    openGate();
    await first; // run 一 turn 边界消费 steer 件 → 第二次 LLM 调用 → 终态
    await second; // busy 腿回执 = 在飞 run 同一 promise
    expect(gate.acquired).toBe(1); // 全程恰一次取位
    expect(gate.released).toBe(1);
    expect(seen).toHaveLength(2); // 同一 run 内两次调用（steer 消费证据）
  });

  it('inject 腿不经闸：停摆期投递只落账零取位', async () => {
    const gate = testRunGate();
    const { driver } = makeDriver({ acquireRunSlot: gate });
    driver.dismantle();
    const receipt = await driver.submit('停摆后');
    expect(receipt).toMatchObject({ status: 'injected' }); // durable 落账随下次启动带入
    expect(gate.acquired).toBe(0); // 落账不跑——零取位
  });

  /* ---- 排队段取位后重验三查（2026-09-10 全面复盘真缺口修复——红先回归锁） ---- */

  it('双放行不并发（单 run 不变量重验）：同会话双排队 run 连续取位时后者转 steer 搭车——不双起跑不覆写 currentRun', async () => {
    const gate = testRunGate(true); // 手动形——双排队制造等位窗
    let releaseFirst!: () => void;
    const holdFirst = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '二答' }] }),
      ],
      gates: [holdFirst, undefined], // 第一次 LLM 调用挂起——制造在飞窗口
      acquireRunSlot: gate,
    });
    const first = driver.submit('一');
    const second = driver.submit('二'); // 排队期 currentRun 未置 → 判 idle 独立再排队
    expect(gate.queued).toBe(2);
    gate.flush(); // 放 run 一（取位起跑、currentRun 置位、第一次 LLM 调用在飞）
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    gate.flush(); // 关键：run 一在飞时放 run 二——模拟真闸件 FIFO 连续移交两位
    // 修复前：run 二取位后无条件 launch——第二次 LLM 调用并发到达（双 run 在飞、
    // currentRun 被覆写、abort 只达其一）；修复后：重验 currentRun 已置 →
    // 种子转 steer 入列搭车（04 §4「帽下串行不合批」执法位）。
    await vi.waitFor(() => expect(driver.queuedItems()).toHaveLength(1)); // 「二」在 PendingMessageQueue
    expect(seen).toHaveLength(1); // 零并发起跑——run 二未发起自己的 LLM 调用
    releaseFirst(); // 放第一次 LLM 调用 → run 一 turn 边界消费 steer「二」→ 第二次调用 → 终态
    const firstResult = await first;
    const secondResult = await second; // 搭车回执 = 在飞 run 同一终态
    expect(firstResult.status).toBe('completed');
    expect(secondResult.status).toBe('completed');
    expect(seen).toHaveLength(2); // 同一 run 内两次调用（steer 消费证据）
    expect(
      seen[1]!.messages.filter((m) => m.role === 'user').map((m) => (m as { content: unknown }).content),
    ).toContain('二');
    // 单 run 证据：turn 边界严格配对交替（start/end/start/end——steer 续轮第二
    // 个 turn 属单 run 内正常形态；修复前双 run 并发时 wiring turnOpen 跨 run
    // 交错会破坏配对）
    expect(
      driver.session
        .events()
        .filter((event) => event.type === 'turn/start' || event.type === 'turn/end')
        .map((event) => event.type),
    ).toEqual(['turn/start', 'turn/end', 'turn/start', 'turn/end']);
    expect(gate.released).toBe(2); // run 一终态释放 + run 二转搭车立即还位
  });

  it('排队期 dismantle：取位后零 LLM 收场——种子转 inject 落账 + aborted 终态回执', async () => {
    const gate = testRunGate(true);
    const { driver, seen } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '不应跑' }] })],
      acquireRunSlot: gate,
    });
    const pending = driver.submit('排队件');
    expect(gate.queued).toBe(1);
    driver.dismantle(); // 排队期停摆（finish/dispose/subagent 终态停摆同律）
    gate.flush(); // 取位放行——修复前照常起跑烧 LLM；修复后重验停摆零起跑
    const result = await pending;
    expect(result.status).toBe('aborted'); // run 未起跑的诚实终态
    expect(seen).toHaveLength(0); // 零 LLM 调用
    // 种子转 inject 落账（durable 真相在——随下次启动 timeline 重播种带入）
    expect(
      driver.session
        .events()
        .some((event) => event.type === 'user/message' && (event.data as { content?: unknown }).content === '排队件'),
    ).toBe(true);
    expect(gate.released).toBe(1); // 取到的位已还（零占位泄漏）
  });

  it('排队期 abort()：无在飞时记忆请求——取位后零 LLM 收场（issue watchdog 预算执法不因排队窗丢失）', async () => {
    const gate = testRunGate(true);
    const { driver, seen } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '不应跑' }] })],
      acquireRunSlot: gate,
    });
    const pending = driver.submit('排队件');
    expect(gate.queued).toBe(1);
    driver.abort(); // 排队期无在飞 run——修复前 no-op（起跑后超额跑完）；修复后记忆请求
    gate.flush();
    const result = await pending;
    expect(result.status).toBe('aborted');
    expect(seen).toHaveLength(0); // 零 LLM——预算帽/日池执法在排队窗内仍生效
    // 种子同样转 inject 落账（durable 真相不丢）
    expect(driver.session.events().some((event) => event.type === 'user/message')).toBe(true);
  });

  it('abort 排队中止纪元化（04 §4 L172 2026-12-04 改裁）：早于 abort() 入等位的双排队均中止；晚于 abort() 的新排队照常起跑', async () => {
    const gate = testRunGate(true);
    const { driver, seen } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '新问答' }] })],
      acquireRunSlot: gate,
    });
    const first = driver.submit('一');
    const second = driver.submit('二'); // 双排队（帽满等位——均捕获 enteredAbortEpoch = 0）
    expect(gate.queued).toBe(2);
    driver.abort(); // waitingKicks 非空 → queuedAbortEpoch 增至 1
    const third = driver.submit('三'); // 晚于 abort() 入等位 → 捕获 enteredAbortEpoch = 1
    expect(gate.queued).toBe(3);
    gate.flush(); // 首位取位——1 > 0 → 还位 + 种子转 inject + aborted
    await expect(first).resolves.toMatchObject({ status: 'aborted' });
    gate.flush(); // 次位取位——1 > 0 → 同样零 LLM 收场（旧单发清位形会放跑此条）
    await expect(second).resolves.toMatchObject({ status: 'aborted' });
    expect(seen).toHaveLength(0);
    const injectedContents = driver.session
      .events()
      .filter((event) => event.type === 'user/message')
      .map((event) => (event.data as { content?: unknown }).content);
    expect(injectedContents).toEqual(['一', '二']); // 两条早于 abort 的种子均按原律转 inject 落账
    gate.flush(); // 三位取位——1 > 1 为假：照常起跑（不被早前的 abort 误杀）
    await expect(third).resolves.toMatchObject({ status: 'completed' });
    expect(seen).toHaveLength(1);
    expect(gate.released).toBe(3); // 零占位泄漏
  });

  it('在飞 run + 同会话另有排队 kick：abort() 同时打断在飞并递增纪元，次位醒来零 LLM 收场（B1 回归锁）', async () => {
    const gate = testRunGate(true);
    let releaseFirst!: () => void;
    const holdFirst = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ stopReason: 'aborted', content: [] }),
        assistant({ content: [{ type: 'text', text: '不应执行' }] }),
      ],
      gates: [holdFirst, undefined],
      acquireRunSlot: gate,
    });
    const first = driver.submit('一');
    const second = driver.submit('二'); // 均进 waitingKicks（enteredAbortEpoch = 0）
    expect(gate.queued).toBe(2);
    gate.flush(); // 放首条进入 launch（在飞，移出 waitingKicks；次条仍在 waitingKicks）
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    // 关键：此时 activeController !== undefined 且 waitingKicks.size === 1
    // 旧版 abort() 在 activeController 分支早退 return，不递增 queuedAbortEpoch → 次条醒来幽灵起跑
    driver.abort();
    releaseFirst();
    await expect(first).resolves.toMatchObject({ status: 'aborted' });
    gate.flush(); // 放次条醒来——须命中 queuedAbortEpoch > enteredAbortEpoch，零 LLM 收场
    await expect(second).resolves.toMatchObject({ status: 'aborted' });
    expect(seen).toHaveLength(1); // 绝无第二次 LLM 调用
    expect(gate.released).toBe(2);
  });

  it('withdrawByDedupeKey（04 §4 L174）：覆盖在队 steer / queueFollowUp / kick②转列与 waitingKicks 全撤空·部分撤回，且与操控件分轴隔离', async () => {
    // (a) 空串早退 + busy steer + queueFollowUp + 操控件分轴隔离
    let releaseInFlight!: () => void;
    const holdInFlight = new Promise<void>((resolve) => {
      releaseInFlight = resolve;
    });
    const r1 = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '续答' }] }),
      ],
      gates: [holdInFlight, undefined],
    });
    expect(r1.driver.withdrawByDedupeKey('')).toBe(false);
    const run1 = r1.driver.submit('一', { dedupeKey: 'k-1' });
    await vi.waitFor(() => expect(r1.seen).toHaveLength(1));
    const steer2 = r1.driver.submit('二', { dedupeKey: 'k-2' });
    const follow3 = r1.driver.submit('三', { dedupeKey: 'k-3', queueFollowUp: true });
    // 操控件（携 PendingItem.id）即便消息也挂同 dedupeKey 也不得被 withdrawByDedupeKey 误撤
    r1.driver.deliverControl(
      { role: 'user', content: '操控', timestamp: 1, source: 'session:peer', dedupeKey: 'k-ctrl' },
      'ctrl-1',
      1,
    );
    expect(r1.driver.withdrawByDedupeKey('k-ctrl')).toBe(false); // item.id !== undefined 分轴隔离
    expect(r1.driver.withdrawByDedupeKey('k-2')).toBe(true); // busy steer 精确撤回
    expect(r1.driver.withdrawByDedupeKey('k-2')).toBe(false); // 幂等——二次撤回返 false
    expect(r1.driver.withdrawByDedupeKey('k-3')).toBe(true); // queueFollowUp 候跑件精确撤回
    expect(r1.driver.withdrawByDedupeKey('k-no-such')).toBe(false);
    expect(r1.driver.withdrawQueued('ctrl-1')).toBe(true); // 操控件仍归 withdrawQueued 管
    releaseInFlight();
    await expect(run1).resolves.toMatchObject({ status: 'completed' });
    await expect(steer2).resolves.toMatchObject({ status: 'completed' });
    await expect(follow3).resolves.toMatchObject({ status: 'completed' });
    expect(r1.seen).toHaveLength(1); // k-2 / k-3 / ctrl-1 全被撤出，零二次模型调用

    // (b) waitingKicks 等位段全撤空（重验⓪）：零 persistSeedsAsInjected、零 LLM、返 aborted
    const gate2 = testRunGate(true);
    const r2 = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '不应执行' }] })],
      acquireRunSlot: gate2,
    });
    const waitRun = r2.driver.submit('等位问', { dedupeKey: 'k-wait' });
    expect(gate2.queued).toBe(1);
    expect(r2.driver.withdrawByDedupeKey('k-wait')).toBe(true);
    expect(r2.driver.withdrawByDedupeKey('k-wait')).toBe(false);
    gate2.flush();
    await expect(waitRun).resolves.toMatchObject({ status: 'aborted' });
    expect(r2.seen).toHaveLength(0);
    expect(r2.driver.session.events().filter((e) => e.type === 'user/message')).toHaveLength(0); // 零 durable 残留
    expect(gate2.released).toBe(1);

    // (c) waitingKicks 部分撤回（含既有搁浅件 + 新 ACP 件）→ 剩余搁浅件照常运行且无 ACP 件
    const gate3 = testRunGate(true);
    let releaseFirst3!: () => void;
    const holdFirst3 = new Promise<void>((resolve) => {
      releaseFirst3 = resolve;
    });
    const r3 = makeDriver({
      scripts: [
        assistant({ stopReason: 'aborted', content: [] }),
        assistant({ content: [{ type: 'text', text: '仅搁浅' }] }),
      ],
      gates: [holdFirst3, undefined],
      acquireRunSlot: gate3,
    });
    // 先制造一条搁浅件：段一进在飞、在队放一条无 dedupeKey 的普通件、中止段一让它留队
    const prep = r3.driver.submit('准备');
    gate3.flush();
    await vi.waitFor(() => expect(r3.seen).toHaveLength(1));
    void r3.driver.submit('搁浅件');
    r3.driver.abort();
    releaseFirst3();
    await expect(prep).resolves.toMatchObject({ status: 'aborted' });
    // 此时队列有「搁浅件」，再提 ACP 新件（帽满进 waitingKicks，seeds = ['搁浅件', '新ACP件']）
    const combined = r3.driver.submit('新ACP件', { dedupeKey: 'k-acp-partial' });
    expect(r3.driver.withdrawByDedupeKey('k-acp-partial')).toBe(true); // 只撤 ACP 件，留搁浅件
    gate3.flush();
    await expect(combined).resolves.toMatchObject({ status: 'completed' });
    expect(r3.seen).toHaveLength(2);
    const secondUsers = r3.seen[1]!.messages.filter((m) => m.role === 'user').map(
      (m) => (m as { content: unknown }).content,
    );
    expect(secondUsers).toContain('搁浅件');
    expect(secondUsers).not.toContain('新ACP件');

    // (d) kick 重验②转列（双排队连续放行 → 次条转入 PendingMessageQueue）后由 withdrawByDedupeKey 精确撤回
    const gate4 = testRunGate(true);
    let releaseFirst4!: () => void;
    const holdFirst4 = new Promise<void>((resolve) => {
      releaseFirst4 = resolve;
    });
    const r4 = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '不应执行' }] }),
      ],
      gates: [holdFirst4, undefined],
      acquireRunSlot: gate4,
    });
    const f4 = r4.driver.submit('一', { dedupeKey: 'k-4a' });
    const s4 = r4.driver.submit('二', { dedupeKey: 'k-4b' });
    gate4.flush();
    await vi.waitFor(() => expect(r4.seen).toHaveLength(1));
    // f4 已取位离开 waitingKicks 进入 launch 在飞——waitingKicks.delete(waitingEntry) 必已执行（B-M2 锁）
    expect(r4.driver.withdrawByDedupeKey('k-4a')).toBe(false);
    gate4.flush(); // 重验②：s4 转入 PendingMessageQueue 搭车
    await vi.waitFor(() => expect(r4.driver.queuedItems()).toHaveLength(1));
    expect(r4.driver.withdrawByDedupeKey('k-4b')).toBe(true); // 从转列后的队列精确撤出
    expect(r4.driver.queuedItems()).toHaveLength(0);
    releaseFirst4();
    await expect(f4).resolves.toMatchObject({ status: 'completed' });
    await expect(s4).resolves.toMatchObject({ status: 'completed' });
    expect(r4.driver.withdrawByDedupeKey('k-4a')).toBe(false); // 完成后同样不在 waitingKicks
    expect(r4.seen).toHaveLength(1); // k-4b 已被撤出，绝无第二次模型调用
  });
});

/* ---------------- 候跑通道 + 模型活读（挂账解挂批 2026-09-15——alt+enter / ctrl+p） ---------------- */

describe('ConversationDriver 候跑通道（queueFollowUp——07 §4.1 R5 增册 alt+enter 排队）', () => {
  it('busy 候跑分叉：候跑件不入本 run 取件集（首请求无候跑文）+ run 终态种子新起 run（第二请求才见）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '候跑答' }] }),
      ],
      gates: [gate],
    });
    const first = driver.submit('一问');
    // busy 窗口内 alt+enter 形提交（queueFollowUp 标记）
    const second = driver.submit('候跑问', { queueFollowUp: true });
    // 语义分叉可观测：候跑回执 ≠ 在飞 run promise（enter 形 busy 搭车恒等——见上「队列通道」既有锁）
    expect(second).not.toBe(first);
    release();
    const firstResult = await first;
    expect(firstResult.status).toBe('completed');
    const secondResult = await second;
    expect(secondResult.status).toBe('completed');
    // 键序可区分：首 run 请求不含候跑文（不顶注在飞 run）
    const firstMessages = seen[0]!.messages as Array<{ role: string; content: unknown }>;
    expect(firstMessages.some((m) => m.role === 'user' && m.content === '候跑问')).toBe(false);
    // 候跑件种子新起 run——第二请求才含候跑文
    expect(seen).toHaveLength(2);
    const secondMessages = seen[1]!.messages as Array<{ role: string; content: unknown }>;
    expect(secondMessages.some((m) => m.role === 'user' && m.content === '候跑问')).toBe(true);
    // 两 run 各一枚 durable turn
    expect(types(driver).filter((t) => t === 'turn/start')).toHaveLength(2);
  });

  it('多件候跑同批：run 终态一次取尽种子单 run（两候跑文同请求）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '候跑答' }] }),
      ],
      gates: [gate],
    });
    const first = driver.submit('一问');
    const q1 = driver.submit('候跑甲', { queueFollowUp: true });
    const q2 = driver.submit('候跑乙', { queueFollowUp: true });
    release();
    await first;
    await Promise.all([q1, q2]);
    // 两次 LLM 调用：首 run 一问、种子 run 两候跑文同批
    expect(seen).toHaveLength(2);
    const seedMessages = seen[1]!.messages as Array<{ role: string; content: unknown }>;
    const seedTexts = seedMessages.filter((m) => m.role === 'user').map((m) => m.content);
    // 新 run 请求 = durable 全史重播种 + 候跑种子（同块「失败收场候跑搁浅」用例
    // 同律：'一问' 是 run 1 落账的既有史）——断言核心 = 两候跑文同请求同批
    expect(seedTexts).toEqual(['一问', '候跑甲', '候跑乙']);
  });

  it('idle 期候跑标记同形：直接起跑单 run（04 §4 idle 期与无标记同形）', async () => {
    const { driver, seen } = makeDriver({ scripts: [assistant({ content: [{ type: 'text', text: '答' }] })] });
    const result = await driver.submit('idle 候跑问', { queueFollowUp: true });
    expect(result.status).toBe('completed');
    expect(seen).toHaveLength(1); // 单请求单 run（不排队不等待）
    expect(types(driver).filter((t) => t === 'turn/start')).toHaveLength(1);
  });

  it('配置类失败收场候跑搁浅（R59 翻档：配置类 failed 熔断留队，由下次 idle 消费带入）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'auth fail', errorCode: 'LLM_AUTH_INVALID' }), // 配置类失败 → 熔断留队
        assistant({ content: [{ type: 'text', text: '续答' }] }),
      ],
      gates: [gate],
    });
    const first = driver.submit('一问');
    const queued = driver.submit('候跑问', { queueFollowUp: true });
    release();
    await expect(first).resolves.toMatchObject({ status: 'failed' });
    // 候跑件未随失败 run 消费——回执搭失败 run（候跑不续败局）
    await expect(queued).resolves.toMatchObject({ status: 'failed' });
    expect(types(driver).filter((t) => t === 'user/message')).toHaveLength(1); // 候跑件未落账
    // 下次 idle submit 带入候跑件（搁浅件同形）
    const result = await driver.submit('新输入');
    expect(result.status).toBe('completed');
    const lastMessages = seen[1]!.messages as Array<{ role: string; content: unknown }>;
    const userTexts = lastMessages.filter((m) => m.role === 'user').map((m) => m.content);
    expect(userTexts).toEqual(['一问', '候跑问', '新输入']);
  });
});

describe('ConversationDriver 模型活读（ctrl+p 模型循环数据路——07 §4.1 R5 增册）', () => {
  it('模型取值器形：每 run 起跑现取（run 间换模型生效）+ run 内钉定（在飞 run 不中途换模型）', async () => {
    let current = 'faux/m1';
    let releaseSecond!: () => void;
    const gateSecond = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });
    const { driver } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '二答' }] }),
        assistant({ content: [{ type: 'text', text: 'steer 答' }] }),
      ],
      gates: [undefined, gateSecond], // run 2 首 turn 门控在飞——busy 窗内换档 + steer 续 turn 的观测位
      model: () => current, // 活体取值器形（stack.setModel 消费面）
    });
    // run 1：起跑钉定 faux/m1
    await driver.submit('一问');
    current = 'faux/m2';
    // run 2：首 turn 门控在飞——起跑已钉定 faux/m2；busy 窗内换档 faux/m3 +
    // steer 插话强制第二 turn（同 run）。若 run 内不钉定（每请求现取取值器），
    // 第二 turn 请求模型 = faux/m3 → 落第三枚 change header（红判据）；
    // 钉定正确则第二 turn 同键稳态零新 header。
    const second = driver.submit('二问');
    current = 'faux/m3'; // 在飞期换档——本 run 不受影响（消费 = 下一 run 起跑）
    const steered = driver.submit('插话'); // busy steer → run 2 第二 turn
    releaseSecond();
    await Promise.all([second, steered]);
    // headers 断言（终值一次取——dataOf 返回全史，分批 push 会重复计数）：
    // initial(m1) + change(m2) 两枚恰尽；无 m3 第三枚 = run 内钉定实证
    const headers = (dataOf(driver, 'request/header') as Array<{ config: { model: string } }>).map(
      (h) => h.config.model,
    );
    expect(headers).toEqual(['faux/m1', 'faux/m2']); // 每 run 起跑现取新值 + run 内恒钉定
  });

  it('重试续入窗同钉定：transient 退避后再入仍用起跑钉定值（enterRun 级再取形红判据）', async () => {
    let current = 'faux/m1';
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ stopReason: 'error', errorMessage: 'net down #transient' }), // run 2 首 turn 瞬时失败
        assistant({ content: [{ type: 'text', text: '好了' }] }), // 重试续入成功
      ],
      gates: [undefined, gate],
      model: () => current,
      classifyError: (message) => (message.errorMessage?.includes('#transient') ? 'transient' : 'non-retryable'),
      retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 },
    });
    await driver.submit('一问'); // run 1 钉定 faux/m1
    current = 'faux/m2';
    const second = driver.submit('二问'); // run 2 起跑钉定 faux/m2；首 turn 门控在飞
    current = 'faux/m3'; // 在飞期（含退避窗）换档——重试续入若 enterRun 级再取即此处漏档
    release();
    await expect(second).resolves.toMatchObject({ status: 'completed' });
    // 三枚 header：initial(m1) + change(run2 起跑 m2) + resume(退避遮蔽重播种后
    // 重入)——resume 枚的 model 须仍是 m2（launch 钉定值），漏档形会读成 m3
    const headers = dataOf(driver, 'request/header') as Array<{ config: { model: string }; reason: string }>;
    expect(headers.map((h) => `${h.config.model}:${h.reason}`)).toEqual([
      'faux/m1:initial',
      'faux/m2:change',
      'faux/m2:resume',
    ]);
  });
});

/* ---------------- agent_request_error 钩子（批 E——03 §2.5 兑现 / 04 §3.3 条 7） ---------------- */

describe('ConversationDriver agent_request_error 钩子', () => {
  /** transient 分桶器（errorMessage 带 #transient 标记即 transient 桶） */
  const transientBucket = (message: AssistantMessage): ErrorBucket =>
    message.errorMessage?.includes('#transient') ? 'transient' : 'non-retryable';

  /**
   * 挂钩 dispatch 构造（装配根同形：预注册词汇 + waterfall 监听——ctx.on 的
   * mode 路由在宿主层，此处直挂 onWaterfall 等价）。handler 兼任载荷观察面
   * （received 收集每次 error settle 的输入——断言 attempt 递增与桶值）。
   */
  function hookedDispatch(decide: (input: AgentRequestErrorInput) => Partial<AgentRequestErrorInput> | undefined): {
    dispatch: EventDispatch;
    received: AgentRequestErrorInput[];
  } {
    const dispatch = new EventDispatch();
    const received: AgentRequestErrorInput[] = [];
    dispatch.registerEventNames([AGENT_REQUEST_ERROR_EVENT]);
    dispatch.onWaterfall<AgentRequestErrorInput>(AGENT_REQUEST_ERROR_EVENT, (payload, next) => {
      received.push(payload);
      return next({ ...payload, ...decide(payload) });
    });
    return { dispatch, received };
  }

  it('钩子 retry 救回 non-retryable 桶：续入 completed + llm/retry 落 decidedBy hook + reason hook + 载荷 attempt 递增', async () => {
    const { dispatch, received } = hookedDispatch(() => ({ decision: 'retry' }));
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'quota hard down', errorCode: 'LLM_QUOTA' }),
        assistant({ stopReason: 'error', errorMessage: 'quota still down', errorCode: 'LLM_QUOTA' }),
        assistant({ content: [{ type: 'text', text: '救回' }] }),
      ],
      // 分桶器恒 non-retryable（errorMessage 无 #transient）——缺省分层零重试
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      dispatch,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('completed');
    // 载荷观察面：两次 error settle 各一发，attempt 0→1 递增；桶/错误体三键随行
    expect(received).toHaveLength(2);
    expect(received[0]).toMatchObject({
      sessionId: 's-driver',
      errorMessage: 'quota hard down',
      errorCode: 'LLM_QUOTA',
      bucket: 'non-retryable',
      attempt: 0,
      maxAttempts: 3,
    });
    expect(received[1]).toMatchObject({ attempt: 1 });
    // 落账面：两次 scheduled 均 hook 腿（decidedBy hook + reason hook——非 transient 缺省形）
    const scheduled = dataOf(driver, 'llm/retry').filter((d) => (d as { phase: string }).phase === 'scheduled');
    expect(scheduled).toHaveLength(2);
    expect(scheduled[0]).toMatchObject({ attempt: 1, decidedBy: 'hook', reason: 'hook' });
    expect(scheduled[1]).toMatchObject({ attempt: 2, decidedBy: 'hook', reason: 'hook' });
    expect(scheduled.every((d) => (d as { decidedBy?: string }).decidedBy === 'hook')).toBe(true);
  });

  it('钩子 retry 带 model：重试起新流换模型（header config.model 断言）', async () => {
    const { dispatch } = hookedDispatch(() => ({ decision: 'retry', model: 'backup/model' }));
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'down' }),
        assistant({ content: [{ type: 'text', text: '好了' }] }),
      ],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 2, baseDelayMs: 1 },
      dispatch,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('completed');
    const headers = dataOf(driver, 'request/header');
    expect(headers).toHaveLength(2);
    expect((headers[0] as { config: { model: string } }).config.model).toBe('test/model');
    // 钩子换档：续入流的 header 实录 backup/model（runModelValue 改写生效）
    expect((headers[1] as { config: { model: string } }).config.model).toBe('backup/model');
  });

  it('钩子 stop 拦截 transient 桶：phase exhausted + reason hook-stop + attempt 0（首错即止非达帽）', async () => {
    const { dispatch } = hookedDispatch(() => ({ decision: 'stop' }));
    const { driver } = makeDriver({
      // 单错误脚本：缺省会重试续入（脚本耗尽抛）——stop 决策下恒一次流即止
      scripts: [assistant({ stopReason: 'error', errorMessage: 'net down #transient' })],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      dispatch,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    const retries = dataOf(driver, 'llm/retry');
    expect(retries).toHaveLength(1);
    expect(retries[0]).toMatchObject({
      attempt: 0,
      maxAttempts: 3,
      phase: 'exhausted',
      reason: 'hook-stop',
      errorMessage: 'net down #transient',
    });
  });

  it('零监听放行（回归锁）：既有 transient 全链不变 + scheduled 落 decidedBy host', async () => {
    // 预注册词汇零监听（装配根预注册 + 无插件消费的生产缺席形）
    const dispatch = new EventDispatch();
    dispatch.registerEventNames([AGENT_REQUEST_ERROR_EVENT]);
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'net down #transient' }),
        assistant({ content: [{ type: 'text', text: '好了' }] }),
      ],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 },
      dispatch,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('completed'); // 缺省分层照旧执法（无 handler 落缺省）
    const scheduled = dataOf(driver, 'llm/retry').find((d) => (d as { phase: string }).phase === 'scheduled');
    expect(scheduled).toMatchObject({ attempt: 1, decidedBy: 'host' });
    expect((scheduled as { reason?: string }).reason).toBeUndefined(); // host 腿 transient 缺省形不落 reason
  });

  it('钩子管线失败异常隔离：warn 留痕 + 缺省腿放行（non-retryable 直接终态零 llm/retry）', async () => {
    const dispatch = new EventDispatch();
    dispatch.registerEventNames([AGENT_REQUEST_ERROR_EVENT]);
    dispatch.onWaterfall<AgentRequestErrorInput>(AGENT_REQUEST_ERROR_EVENT, async () => {
      throw new Error('bad plugin handler');
    });
    const warns: string[] = [];
    const { driver } = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'hard down' })],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      dispatch,
      warn: (message) => void warns.push(message),
    });
    const result = await driver.submit('q');
    // 咨询非关卡：钩子故障不夺宿主裁决权——non-retryable 缺省腿直接终态
    expect(result.status).toBe('failed');
    expect(types(driver)).not.toContain('llm/retry');
    expect(warns.some((w) => w.includes('agent_request_error'))).toBe(true);
  });

  it('attempt 帽执法：钩子恒 retry → 帽满落 exhausted reason hook（防插件无限重试 + 达帽落账判据扩形）', async () => {
    const { dispatch, received } = hookedDispatch(() => ({ decision: 'retry' }));
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'down 1' }),
        assistant({ stopReason: 'error', errorMessage: 'down 2' }),
        assistant({ stopReason: 'error', errorMessage: 'down 3' }),
      ],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 2, baseDelayMs: 1 },
      dispatch,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    // 钩子三次表态（attempt 0/1/2）——第三次帽满不续入
    expect(received).toHaveLength(3);
    const retries = dataOf(driver, 'llm/retry');
    expect(retries).toHaveLength(3); // scheduled ×2 + exhausted ×1
    const exhausted = retries.find((d) => (d as { phase: string }).phase === 'exhausted');
    // 裁决七扩形：钩子救回 non-retryable 桶达帽也落 exhausted（reason hook 非旧 transient 判据漏账）
    expect(exhausted).toMatchObject({ attempt: 2, maxAttempts: 2, phase: 'exhausted', reason: 'hook' });
  });

  it('overflow 桶 decision 不消费：钩子照发可读载荷、溢出腿自走 compact 续入（零 decidedBy hook 落账）', async () => {
    const { dispatch, received } = hookedDispatch(() => ({ decision: 'retry' })); // 决策应被忽略
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'context overflow', errorCode: 'LLM_CONTEXT_OVERFLOW' }),
        assistant({ content: [{ type: 'text', text: '压后好了' }] }),
      ],
      classifyError: () => 'overflow',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      dispatch,
      compactForOverflow: async () => 'compacted',
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('completed');
    // 钩子照发（观测面可读载荷——bucket overflow 在场）
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ bucket: 'overflow', attempt: 0 });
    // 决策不消费：溢出腿自走（reason overflow 落账、无 decidedBy——1/1 分账非重试决策）
    const scheduled = dataOf(driver, 'llm/retry').filter((d) => (d as { phase: string }).phase === 'scheduled');
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]).toMatchObject({ reason: 'overflow' });
    expect((scheduled[0] as { decidedBy?: string }).decidedBy).toBeUndefined();
  });
});

describe('ConversationDriver 宿主凭证刷新联动腿（04 §3.3 条 8——B3 批）', () => {
  /**
   * seam 结构桩（注入位即被测层——任务面明示合法）：三面全可观察
   * （refreshCalls 记 provider 归因、notices 记告警载荷）；authFamily 判据
   * 默认取「401 词面或 LLM_AUTH_INVALID 码」的判中面（authFamily 纯函数的
   * 单元真身在 recovery.test.ts——此处不 import llm，保持 conversation 件界）。
   */
  function refreshSeam(options?: { outcome?: AuthRefreshOutcome; authFamily?: AuthRefreshSeam['authFamily'] }): {
    seam: AuthRefreshSeam;
    refreshCalls: string[];
    notices: AuthRefreshNotice[];
  } {
    const refreshCalls: string[] = [];
    const notices: AuthRefreshNotice[] = [];
    const seam: AuthRefreshSeam = {
      authFamily:
        options?.authFamily ??
        ((message: string, errorCode?: string) => errorCode === 'LLM_AUTH_INVALID' || message.includes('401')),
      refreshNow: async (provider: string) => {
        refreshCalls.push(provider);
        return options?.outcome ?? { status: 'refreshed' };
      },
      notify: (notice: AuthRefreshNotice) => {
        notices.push(notice);
      },
    };
    return { seam, refreshCalls, notices };
  }

  /** 401 错误终值（实录位携 provider/model——联动腿归因与钩子预填的判据位） */
  function authError(): AssistantMessage {
    return assistant({
      stopReason: 'error',
      errorMessage: 'Request failed with status 401 Unauthorized',
      errorCode: 'LLM_AUTH_INVALID',
      provider: 'live',
      model: 'probe-1',
    });
  }

  /** 挂钩 dispatch 构造（agent_request_error describe 同形——此处 B3 块内自持） */
  function hookedDispatch(decide: (input: AgentRequestErrorInput) => Partial<AgentRequestErrorInput> | undefined): {
    dispatch: EventDispatch;
    received: AgentRequestErrorInput[];
  } {
    const dispatch = new EventDispatch();
    const received: AgentRequestErrorInput[] = [];
    dispatch.registerEventNames([AGENT_REQUEST_ERROR_EVENT]);
    dispatch.onWaterfall<AgentRequestErrorInput>(AGENT_REQUEST_ERROR_EVENT, (payload, next) => {
      received.push(payload);
      return next({ ...payload, ...decide(payload) });
    });
    return { dispatch, received };
  }

  it('全链（§五.2）：首流 401 → authFamily 判中 → refreshNow 成功 → 续入重试 → llm/retry reason auth-refresh + decidedBy host', async () => {
    const { seam, refreshCalls, notices } = refreshSeam({ outcome: { status: 'refreshed' } });
    const { driver } = makeDriver({
      scripts: [authError(), assistant({ content: [{ type: 'text', text: '刷新后好了' }] })],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      authRefresh: seam,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('completed');
    // provider 归因携带（AssistantMessage.provider 实录位 → refreshNow 同参）
    expect(refreshCalls).toEqual(['live']);
    // 落账面：scheduled 随 occlusion 信封——reason 'auth-refresh' + decidedBy 'host'
    const scheduled = dataOf(driver, 'llm/retry').find((d) => (d as { phase: string }).phase === 'scheduled');
    expect(scheduled).toMatchObject({
      attempt: 1,
      maxAttempts: 3,
      phase: 'scheduled',
      reason: 'auth-refresh',
      decidedBy: 'host',
    });
    // 成功不告警 + 续入即新流（两代 header；首错误流被遮蔽——投影只剩成功 assistant）
    expect(notices).toHaveLength(0);
    expect(dataOf(driver, 'request/header')).toHaveLength(2);
    expect(driver.session.projection().map((m) => m.type)).toEqual(['user', 'assistant']);
  });

  it('1/1 独立分账（§五.3）：刷新重试后再 401 → 不再刷新、终态 failed（exhausted reason auth-refresh attempt=1）', async () => {
    const { seam, refreshCalls } = refreshSeam({ outcome: { status: 'refreshed' } });
    const { driver } = makeDriver({
      scripts: [authError(), authError()],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      authRefresh: seam,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    // 每 runTurns 恰一次刷新重试：第二回 401 不再 refreshNow（1/1 封死）
    expect(refreshCalls).toEqual(['live']);
    const retries = dataOf(driver, 'llm/retry');
    expect(retries).toHaveLength(2); // scheduled ×1 + exhausted ×1——零 transient 分账混入
    const exhausted = retries.find((d) => (d as { phase: string }).phase === 'exhausted');
    // M3 定形：exhausted reason 显式 'auth-refresh'（attempt=1 照实、maxAttempts 报
    // retry.maxRetries——overflow 腿报值先例）
    expect(exhausted).toMatchObject({
      attempt: 1,
      maxAttempts: 3,
      phase: 'exhausted',
      reason: 'auth-refresh',
    });
  });

  it('跨 runTurns 重获 1/1（§五.3 附面）：第二 run 再 401 → 再刷新再续入（token 可再被撤销）', async () => {
    const { seam, refreshCalls } = refreshSeam({ outcome: { status: 'refreshed' } });
    const { driver } = makeDriver({
      scripts: [authError(), authError(), authError(), assistant({ content: [{ type: 'text', text: '好了' }] })],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      authRefresh: seam,
    });
    const first = await driver.submit('q1');
    expect(first.status).toBe('failed'); // 首 run：刷新重试后再 401 达 1/1 帽
    const second = await driver.submit('q2');
    expect(second.status).toBe('completed'); // 次 run：1/1 重获、刷新后成功
    expect(refreshCalls).toEqual(['live', 'live']);
  });

  it('fail-closed 不可行四形（§五.4）：seam 表达 unavailable → 不刷新不重试零 llm/retry + notify 恰一次携归因与结局', async () => {
    const reasons = ['env-static', 'binding-absent', 'no-refresh-face', 'expired'] as const;
    for (const reason of reasons) {
      const { seam, refreshCalls, notices } = refreshSeam({ outcome: { status: 'unavailable', reason } });
      const { driver } = makeDriver({
        scripts: [authError()],
        classifyError: () => 'non-retryable',
        retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
        authRefresh: seam,
      });
      const result = await driver.submit('q');
      // 维持 non-retryable 终态 + 「quota/auth 零重试零事件」律维持
      expect(result.status).toBe('failed');
      expect(types(driver)).not.toContain('llm/retry');
      // seam 被咨询（不可行由返回形表达——判据②供血面可行性单源在装配位）
      expect(refreshCalls).toEqual(['live']);
      // notify 恰一次（转换位去重归装配位闭包——驱动只在非 refreshed 结局调用）
      expect(notices).toHaveLength(1);
      expect(notices[0]).toMatchObject({ provider: 'live', outcome: { status: 'unavailable', reason } });
    }
  });

  it('fail-closed 刷新失败形（§五.4）：refreshNow 返回 failed → 不落 llm/retry + notify 恰一次 + 终态 failed', async () => {
    const { seam, refreshCalls, notices } = refreshSeam({
      outcome: { status: 'failed', errorMessage: 'refresh POST failed upstream' },
    });
    const { driver } = makeDriver({
      scripts: [authError()],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      authRefresh: seam,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    // 无重试行为发生 → 不落 llm/retry（durable 痕 = 链侧 failures 计数 + 三振 notify）
    expect(types(driver)).not.toContain('llm/retry');
    expect(refreshCalls).toEqual(['live']);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ provider: 'live', outcome: { status: 'failed' } });
  });

  it('判据③ retry.enabled 总闸（条 7 F5 同律）：enabled=false → 联动腿整体不动作零 notify（可见性由错误文本 durable 承载）', async () => {
    const { seam, refreshCalls, notices } = refreshSeam({ outcome: { status: 'refreshed' } });
    const { driver } = makeDriver({
      scripts: [authError()],
      classifyError: () => 'non-retryable',
      retry: { enabled: false, maxRetries: 3, baseDelayMs: 1 },
      authRefresh: seam,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    expect(refreshCalls).toHaveLength(0); // 总闸拦在 refreshNow 之前（判据③）
    expect(notices).toHaveLength(0); // N3：enabled 形不发 notify
    expect(types(driver)).not.toContain('llm/retry');
  });

  it('钩子优先序 retry 形（§五.6）：钩子 decision retry 在场 → 宿主腿不叠动作（零 refreshNow）+ attempt 并 transient 分账回归', async () => {
    const { dispatch, received } = hookedDispatch(() => ({ decision: 'retry' }));
    const { seam, refreshCalls } = refreshSeam({ outcome: { status: 'refreshed' } });
    const { driver } = makeDriver({
      scripts: [authError(), assistant({ content: [{ type: 'text', text: '钩子救回' }] })],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      dispatch,
      authRefresh: seam,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('completed');
    // 宿主腿不叠动作：钩子已表态即插件表达域优先
    expect(refreshCalls).toHaveLength(0);
    // 既有律回归：钩子腿落 hook（attempt 并 transient 分账）
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ attempt: 0 });
    const scheduled = dataOf(driver, 'llm/retry').find((d) => (d as { phase: string }).phase === 'scheduled');
    expect(scheduled).toMatchObject({ attempt: 1, reason: 'hook', decidedBy: 'hook' });
  });

  it('钩子优先序 stop 形（N6 回归完整性）：钩子 stop → 不刷新不重试 + exhausted hook-stop 既有收口', async () => {
    const { dispatch } = hookedDispatch(() => ({ decision: 'stop' }));
    const { seam, refreshCalls, notices } = refreshSeam({ outcome: { status: 'refreshed' } });
    const { driver } = makeDriver({
      scripts: [authError()],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      dispatch,
      authRefresh: seam,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    expect(refreshCalls).toHaveLength(0);
    expect(notices).toHaveLength(0);
    const retries = dataOf(driver, 'llm/retry');
    expect(retries).toHaveLength(1);
    expect(retries[0]).toMatchObject({ phase: 'exhausted', reason: 'hook-stop', attempt: 0 });
  });

  it('钩子表态落空形（M2 定形）：钩子恒 retry 而 transient 帽满 → 落空视同已表态、宿主腿仍不叠动作（exhausted hook 既有收口）', async () => {
    const { dispatch } = hookedDispatch(() => ({ decision: 'retry' }));
    const { seam, refreshCalls } = refreshSeam({ outcome: { status: 'refreshed' } });
    const { driver } = makeDriver({
      scripts: [authError(), authError(), authError()],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 2, baseDelayMs: 1 },
      dispatch,
      authRefresh: seam,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    // 落空形不越帽接管刷新续入（钩子语境已达重试帽）
    expect(refreshCalls).toHaveLength(0);
    const exhausted = dataOf(driver, 'llm/retry').find((d) => (d as { phase: string }).phase === 'exhausted');
    expect(exhausted).toMatchObject({ attempt: 2, maxAttempts: 2, reason: 'hook', decidedBy: 'hook' });
  });

  it('authFamily 不判中（判据①）：非 auth 错误 seam 在场也不触发（分面判据先于供血咨询）', async () => {
    const { seam, refreshCalls, notices } = refreshSeam({ outcome: { status: 'refreshed' } });
    const { driver } = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'hard param rejected', provider: 'live' })],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      authRefresh: seam,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    expect(refreshCalls).toHaveLength(0); // 判据①先于 refreshNow——非 auth 族零咨询零告警
    expect(notices).toHaveLength(0);
    expect(types(driver)).not.toContain('llm/retry');
  });

  it('归因缺席形：assistant 实录 provider 缺席 → 无归因不可强刷（fail-closed 跳过——终态照旧零事件）', async () => {
    const { seam, refreshCalls, notices } = refreshSeam({ outcome: { status: 'refreshed' } });
    const { driver } = makeDriver({
      // 401 语义在场但实录 provider 缺席（FX-4 缺席不带同形——无归因即无刷新对象）
      scripts: [assistant({ stopReason: 'error', errorMessage: '401 unauthorized', errorCode: 'LLM_AUTH_INVALID' })],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      authRefresh: seam,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    expect(refreshCalls).toHaveLength(0);
    expect(notices).toHaveLength(0); // 无归因连 notify 载荷都铸不出——不告警不重试
    expect(types(driver)).not.toContain('llm/retry');
  });

  it('零监听回归锁（§五.8）：authRefresh 缺席 → 既有 non-retryable 终态逐字节不变（对拍既有 quota/auth 落账形状）', async () => {
    // 不注入 authRefresh（生产缺席形）——与 quota 桶测试同形状断言面
    const { driver } = makeDriver({
      scripts: [authError()],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    expect(types(driver)).not.toContain('llm/retry');
    expect(driver.session.projection().map((m) => m.type)).toEqual(['user', 'assistant']);
  });

  it('钩子载荷归因预填（裁决六）：assistant 实录 provider/model 在场才带（FX-4「缺席不带」同形）', async () => {
    // 在场形：实录位随载荷（插件可自行 map 自家凭证走钩子腿救回）
    const withAttribution = hookedDispatch(() => undefined);
    const { driver: d1 } = makeDriver({
      scripts: [authError()],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      dispatch: withAttribution.dispatch,
    });
    await d1.submit('q');
    expect(withAttribution.received).toHaveLength(1);
    expect(withAttribution.received[0]).toMatchObject({ provider: 'live', model: 'probe-1' });
    // 缺席形：实录位不带（键缺席非空串）
    const bare = hookedDispatch(() => undefined);
    const { driver: d2 } = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: '401 unauthorized' })],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      dispatch: bare.dispatch,
    });
    await d2.submit('q');
    expect(bare.received).toHaveLength(1);
    expect(bare.received[0]!.provider).toBeUndefined();
    expect(bare.received[0]!.model).toBeUndefined();
  });

  it('同键双职判别律（M1）：handler 未覆写 model（值===预填快照）→ 按无 model 决策消费、重试沿用原模型', async () => {
    // 钩子只表态 retry 不触 model——载荷回传值逐字等于预填裸 id 'probe-1'
    // （provider 内模型 id，与 runModelValue 全形 'provider/model' 不同域）
    const { dispatch } = hookedDispatch(() => ({ decision: 'retry' }));
    const { driver } = makeDriver({
      scripts: [authError(), assistant({ content: [{ type: 'text', text: '救回' }] })],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      dispatch,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('completed');
    const headers = dataOf(driver, 'request/header');
    expect(headers).toHaveLength(2);
    // 修前红锚：预填裸 id 被误消费为换模型决策 → 续入流 header.model='probe-1'
    // （裸 id 进 resolveModel fail-loud 白烧 attempt）；修后判别律按无 model 消费
    expect((headers[1] as { config: { model: string } }).config.model).toBe('test/model');
  });
});

/* ---------------- 外部事件汇异步腿隔离（59 轮件 A-2——浮动 promise 收口） ---------------- */

describe('ConversationDriver 外部事件汇异步腿隔离（59 轮件 A-2）', () => {
  it('onEvent 返 rejected promise 经 catch 落 warnFace（已隔离）——零 unhandledRejection 外漏（修前必红）', async () => {
    // AgentEventSink 契约容 Promise 返值（contracts/agent-events——void/Promise
    // 双形兼容）：修前 `void this.options.onEvent(enriched)` 裸弃置 = 异步拒面
    // 无人接 → unhandledRejection → 崩溃编舞 exit(1) 连坐 daemon 在飞会话
    //（conversation-stack 外部汇位 Promise.resolve(...).catch 同族守卫的驱动
    // 侧缺口位——本例补锁）。unhandledRejection 探针镜像 58 轮件② goal 停靠
    // catch 测试形（core-plugins.test.ts 同款）
    const warns: string[] = [];
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      const { driver } = makeDriver({
        scripts: [assistant({ content: [{ type: 'text', text: '答' }] })],
        warn: (message) => warns.push(message), // warnFace 注入位（护栏落点收账）
        // 汇注入位（options.onEvent 契约面）：每事件返 rejected promise——异步腿炸形
        onEvent: () => Promise.reject(new Error('外部汇异步炸了（测试注入）')),
      });
      const result = await driver.submit('问');
      expect(result.status).toBe('completed'); // 隔离不连坐 run 收口（durable 腿照旧）
      await new Promise((resolve) => void setTimeout(resolve, 50)); // 微任务 + unhandledRejection 判定窗
      // 修前红锚（主锁）：浮动 promise 拒面外漏即 daemon 崩溃编舞触发面——零外漏
      expect(unhandled).toEqual([]);
      // 修后绿锚：拒面经 catch 落 warnFace（「已隔离」报备 + 拒因如实透传）
      const isolated = warns.filter((message) => message.includes('外部事件汇异步抛错（已隔离）'));
      expect(isolated.length).toBeGreaterThanOrEqual(1);
      expect(isolated[0]).toContain('外部汇异步炸了（测试注入）'); // Error.message 形如实透传
    } finally {
      process.removeListener('unhandledRejection', onUnhandled); // 先解绑防污染其它例
    }
  });

  it('onEvent 同步抛仍真传播：错误照旧穿透到 submit 拒面 + 零「已隔离」报备（同步腿不进 catch——不变式锁）', async () => {
    // 产码不变式（driver.ts onLiveEvent 59 轮件 A-2 收口形）：`void Promise
    // .resolve(this.options.onEvent(enriched)).catch(...)` 刻意只兜异步腿——
    // 调用求值在 Promise.resolve 入参位，同步抛**不进 catch**、沿 durable 腿
    // 语义原样上抛（emit 同步调用无守卫 → runTurns 无 catch → launch 结算链
    // 拒面 rethrow → submit 拒面）。被 `.then().catch()` 化等价重构穿透时
    // 零红——本例补锁该不变式（锁强度补全非修 bug：守护形 = 重构穿透时红）
    const warns: string[] = [];
    const { driver } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '答' }] })], // 恒不达——首事件即炸（脚本仅在位防「脚本耗尽」噪音）
      warn: (message) => warns.push(message), // warnFace 注入位（「已隔离」报备收账面）
      // 汇注入位（options.onEvent 契约面）：同步 throw 形——首事件（种子
      // message_start 经 onLiveEvent）求值即抛
      onEvent: () => {
        throw new Error('同步炸（测试注入）');
      },
    });
    // 同步抛穿透观测位 = submit 拒面（kick 缺闸直通腿：launch 同步段抛转拒绝
    // promise——崩溃投递三路径统一注的既有语义；若 catch 化吞掉同步抛，此
    // 断言红——错误被隔离成 warn 时 submit 不再拒）
    await expect(driver.submit('问')).rejects.toThrow('同步炸（测试注入）');
    // 同步腿不进 catch：零「已隔离」报备（进 catch = 不变式破——同步抛被吞
    // 成 warn 报备，拒面随之消失）
    expect(warns.filter((message) => message.includes('外部事件汇异步抛错（已隔离）'))).toEqual([]);
  });
});

/* ---------------- mid-convo 工具面通告（pi-3 件 B——03 §2.8 换装时点通告通道） ---------------- */

describe('ConversationDriver mid-convo 工具面通告（pi-3 件 B）', () => {
  it('首请求立位不注 + 换代净差注入（added/removed 双翼）', async () => {
    let generation = 0; // 栈级世代号（测试可变持有——模拟 /reload reapply 自增）
    let face: AgentTool[] = [makeTool('read'), makeTool('bash')]; // 面持有（可变——模拟 boot 册换代）
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一' }] }),
        assistant({ content: [{ type: 'text', text: '二' }] }),
      ],
      tools: face,
      refreshToolFace: () => face, // 面换新供应（件 A 路径——引用判等，face 重赋即换新）
      toolFaceGeneration: () => generation,
    });
    await driver.submit('一');
    // 首请求：初见全量不注（tools 参数直效即知）
    expect(seen[0]!.toolFaceChange).toBeUndefined();
    // 换代：面变（+grep、-bash）+ 世代号自增 → 下一请求净差注入（件 A 面换新 + 件 B 叙事同请求兑现）
    generation = 1;
    face = [makeTool('read'), makeTool('grep')];
    await driver.submit('二');
    expect(seen[1]!.toolFaceChange).toMatchObject({
      addedTools: [expect.objectContaining({ name: 'grep' })],
      removedToolNames: ['bash'],
    });
  });

  it('消费闸：换代信号在、净差空不注（防重复通告）', async () => {
    let generation = 0;
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一' }] }),
        assistant({ content: [{ type: 'text', text: '二' }] }),
      ],
      toolFaceGeneration: () => generation,
    });
    await driver.submit('一');
    generation = 1; // 换代但面未变（同代等价重载）
    await driver.submit('二');
    expect(seen[1]!.toolFaceChange).toBeUndefined();
  });

  it('静默面变不叙事（件 A 到达形——无换代信号零注入，送达记录仍推进）', async () => {
    let generation = 0;
    let face: AgentTool[] = [makeTool('read')];
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一' }] }),
        assistant({ content: [{ type: 'text', text: '二' }] }),
        assistant({ content: [{ type: 'text', text: '三' }] }),
      ],
      tools: face,
      refreshToolFace: () => face,
      toolFaceGeneration: () => generation,
    });
    await driver.submit('一');
    // 件 A 到达：面换新无换代信号（agent_pre_step 携带注册形）——静默送达
    face = [makeTool('read'), makeTool('hook_spawned')];
    await driver.submit('二');
    expect(seen[1]!.toolFaceChange).toBeUndefined();
    expect(seen[1]!.tools?.map((t) => t.name)).toContain('hook_spawned'); // 面已换新（件 A 域）
    // 换代后通告只报换代差（hook_spawned 已静默送达——不谎报为新增）
    generation = 1;
    face = [makeTool('read'), makeTool('hook_spawned'), makeTool('reload_added')];
    await driver.submit('三');
    expect(seen[2]!.toolFaceChange).toMatchObject({
      addedTools: [expect.objectContaining({ name: 'reload_added' })],
      removedToolNames: [],
    });
  });

  it('缺席取值器零通告（无换装编舞装配形——既有行为）', async () => {
    const { driver, seen } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '一' }] })],
    });
    await driver.submit('一');
    expect(seen[0]!.toolFaceChange).toBeUndefined();
  });
});

describe('达帽燃尽归因分档（挖掘 33 轮 [P3]——最后生效续入腿单源）', () => {
  /** transient 分桶器（#transient 标记判桶——auto-retry describe 同形） */
  const transientBucket = (message: AssistantMessage): ErrorBucket =>
    message.errorMessage?.includes('#transient') ? 'transient' : 'non-retryable';

  it('宿主腿燃尽+终错异桶：落 transient/host 不误归钩子（修前兜底腿落 hook/hook——宿主账面误归）', async () => {
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'net down #transient' }), // 宿主 transient 腿续入
        assistant({ stopReason: 'error', errorMessage: 'quota exhausted' }), // 终错翻 non-retryable 桶
      ],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    const exhausted = dataOf(driver, 'llm/retry').find((d) => (d as { phase: string }).phase === 'exhausted');
    // 归因分档〔d〕：transient 分账归宿主语境——decidedBy host + reason 缺省
    // 省略形（appendExhausted F8 定形：'transient' 是缺省 reason 不落字段——
    // 修前红实录该形落 reason 'hook' + decidedBy 'hook' 双误归）
    expect(exhausted).toMatchObject({ attempt: 1, maxAttempts: 1, phase: 'exhausted', decidedBy: 'host' });
    expect((exhausted as { reason?: string }).reason).toBeUndefined();
  });

  it('钩子腿→刷新腿续入→再 401 燃尽：落 auth-refresh/host 不被 transient 账面遮蔽（条 8 M3 兑现——修前兜底腿落 hook/hook）', async () => {
    // 钩子只在首错（网络错）表态 retry；其后 401 形不表态——轮到刷新腿
    const dispatch = new EventDispatch();
    dispatch.registerEventNames([AGENT_REQUEST_ERROR_EVENT]);
    let hookCalls = 0;
    dispatch.onWaterfall<AgentRequestErrorInput>(AGENT_REQUEST_ERROR_EVENT, (payload, next) => {
      hookCalls += 1;
      return hookCalls === 1 ? next({ ...payload, decision: 'retry' }) : next(payload);
    });
    const refreshCalls: string[] = [];
    const seam: AuthRefreshSeam = {
      authFamily: (_message, errorCode) => errorCode === 'LLM_AUTH_INVALID',
      refreshNow: async (provider: string) => {
        refreshCalls.push(provider);
        return { status: 'refreshed' };
      },
      notify: () => undefined,
    };
    const authFail = (): AssistantMessage =>
      assistant({
        stopReason: 'error',
        errorMessage: 'Request failed with status 401 Unauthorized',
        errorCode: 'LLM_AUTH_INVALID',
        provider: 'live',
        model: 'm',
      });
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'net down #transient' }), // 错1：钩子 retry 腿
        authFail(), // 错2：钩子不表态 → 刷新腿 refreshed 续入
        authFail(), // 错3：1/1 已耗 → 燃尽（修前落 hook/hook——transient 账面遮蔽）
      ],
      classifyError: transientBucket,
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      authRefresh: seam,
      dispatch,
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    expect(refreshCalls).toEqual(['live']); // 刷新恰一次（1/1 分账）
    const exhausted = dataOf(driver, 'llm/retry').find((d) => (d as { phase: string }).phase === 'exhausted');
    // 归因分档〔b〕：最后生效续入腿是刷新腿——reason auth-refresh + decidedBy host
    expect(exhausted).toMatchObject({
      attempt: 1,
      maxAttempts: 3,
      phase: 'exhausted',
      reason: 'auth-refresh',
      decidedBy: 'host',
    });
  });

  it('compacted 续入后终错异桶：overflow 分账兜底落 exhausted（修前零落账——F6 防零落账精神覆盖）', async () => {
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'context length exceeded' }), // 溢出 → compacted 续入
        assistant({ stopReason: 'error', errorMessage: 'hard non-retryable failure' }), // 续入后终败异桶
      ],
      classifyError: (message) => (message.errorMessage?.includes('context length') ? 'overflow' : 'non-retryable'),
      compactForOverflow: async () => 'compacted',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    const exhausted = dataOf(driver, 'llm/retry').find((d) => (d as { phase: string }).phase === 'exhausted');
    // 归因分档〔e〕：有重试账面必有 exhausted 落账——overflow 分账兜底
    expect(exhausted).toMatchObject({ attempt: 1, phase: 'exhausted', reason: 'overflow' });
  });
});

describe('ConversationDriver R58 / R59 / R65 排队分组、中断重提、中断回填、失败续发熔断与候跑命令件', () => {
  it('R58 peekWaitingGrouped：按 steer / 候跑分组且保留多行原文、余件序保持', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '二答' }] }),
        assistant({ content: [{ type: 'text', text: '三答' }] }),
      ],
      gates: [gate],
    });
    const first = driver.submit('一问');
    driver.submit('转向一\n第二行');
    const q1 = driver.submit('候跑一', { queueFollowUp: true });
    driver.submit('转向二');
    const q2 = driver.submit('/status', { queueFollowUp: true, slashCommand: true });
    expect(driver.peekWaitingGrouped()).toEqual({
      steer: ['转向一\n第二行', '转向二'],
      queued: ['候跑一', '/status'],
    });
    release();
    await first;
    await Promise.all([q1, q2]);
  });

  it('R58 interruptAndResubmit：busy 期入 2 条 steer → 旧 run aborted、新 run 种子 = 两条合批、队空、候跑件留队待新 run 终态', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '被中断' }] }),
        assistant({ content: [{ type: 'text', text: '重提答' }] }),
        assistant({ content: [{ type: 'text', text: '候跑答' }] }),
      ],
      gates: [gate],
      abortableGate: true,
    });
    const first = driver.submit('一问');
    driver.submit('转向甲');
    driver.submit('转向乙');
    const q = driver.submit('候跑丙', { queueFollowUp: true });
    const resubmitted = driver.interruptAndResubmit();
    expect(resubmitted).not.toBeNull();
    expect((await first).status).toBe('aborted');
    expect((await resubmitted!).status).toBe('completed');
    await q;
    // 第 2 次 LLM 请求含两条 steer 合批（不含候跑丙），第 3 次 LLM 请求才含候跑丙
    expect(seen).toHaveLength(3);
    const secondUserTexts = (seen[1]!.messages as Array<{ role: string; content: unknown }>)
      .filter((m) => m.role === 'user')
      .map((m) => m.content);
    expect(secondUserTexts).toContain('转向甲');
    expect(secondUserTexts).toContain('转向乙');
    expect(secondUserTexts).not.toContain('候跑丙');
    expect(driver.peekWaiting()).toEqual([]);
    release();
  });

  it('R59 interruptForRestore / popWaitingAllText：用户中断取出全部文本与含图件、操控件留队；普通 abort 维持搁浅留队', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver } = makeDriver({
      scripts: [assistant({ content: [{ type: 'text', text: '被中断' }] })],
      gates: [gate],
      abortableGate: true,
    });
    const first = driver.submit('一问');
    driver.submit('转向文本');
    driver.submit(
      [
        { type: 'text', text: '带图件' },
        { type: 'image-ref', ref: 'sha256:' + 'b'.repeat(64), mimeType: 'image/png', bytes: 12 },
      ],
      { queueFollowUp: true },
    );
    driver.deliverControl(
      { role: 'user', content: '跨会话操控件', timestamp: 0, source: 'session:s-other' },
      'ctl-keep',
      1,
    );
    const restored = await driver.interruptForRestore();
    expect((await first).status).toBe('aborted');
    expect(restored).toEqual([
      { text: '转向文本', images: [] },
      {
        text: '带图件',
        images: [{ type: 'image-ref', ref: 'sha256:' + 'b'.repeat(64), mimeType: 'image/png', bytes: 12 }],
      },
    ]);
    // 操控件留队、用户文本与含图件已清空
    expect(driver.peekWaiting()).toEqual(['跨会话操控件']);
    release();
  });

  it('R59 失败续发与熔断 1 次：非配置类 failed 续发队首一条；链内第二次 failed 熔断留队并 warn；配置类失败直接熔断', async () => {
    const warns: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'server hiccup' }), // run 1 非配置类失败
        assistant({ stopReason: 'error', errorMessage: 'server hiccup 2' }), // run 2（续发队首）再次失败 → 熔断
      ],
      gates: [gate],
      onFollowUpWarn: (msg) => warns.push(msg),
    });
    const first = driver.submit('首问');
    const q1 = driver.submit('候跑一', { queueFollowUp: true });
    const q2 = driver.submit('候跑二', { queueFollowUp: true });
    release();
    expect((await first).status).toBe('failed');
    await Promise.all([q1, q2]);
    // 非配置类首次 failed 续发队首一条（seen === 2）；第二次 failed 熔断留队「候跑二」并 warn
    expect(seen).toHaveLength(2);
    expect(driver.peekWaiting()).toEqual(['候跑二']);
    expect(warns).toEqual(['本轮失败——队列尚有 1 条：alt+↑ 编辑末条 / 下次输入时一并发出']);

    // 配置类失败（预检返非空）直接熔断不续发
    const configWarns: string[] = [];
    let rel2!: () => void;
    const gate2 = new Promise<void>((resolve) => {
      rel2 = resolve;
    });
    const cfg = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'bad cred', errorCode: 'LLM_AUTH_INVALID' })],
      gates: [gate2],
      preflightBeforeFollowUp: () => '凭证未就绪',
      onFollowUpWarn: (msg) => configWarns.push(msg),
    });
    const r1 = cfg.driver.submit('首问');
    const rq = cfg.driver.submit('待发一', { queueFollowUp: true });
    rel2();
    await r1;
    await rq;
    expect(cfg.seen).toHaveLength(1); // 未续发
    expect(cfg.driver.peekWaiting()).toEqual(['待发一']);
    expect(configWarns).toEqual(['本轮失败——队列尚有 1 条：alt+↑ 编辑末条 / 下次输入时一并发出']);
  });

  it('R65 候跑命令件：入队不送模型、出队回调 onQueuedCommand 按 continue / stop 分流', async () => {
    const dispatched: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '后继答' }] }),
      ],
      gates: [gate],
      onQueuedCommand: (text) => {
        dispatched.push(text);
        return text === '/status' ? 'continue' : 'stop';
      },
    });
    const first = driver.submit('一问');
    const c1 = driver.submit('/status', { queueFollowUp: true, slashCommand: true });
    const m1 = driver.submit('紧随消息', { queueFollowUp: true });
    const c2 = driver.submit('/compact', { queueFollowUp: true, slashCommand: true });
    const m2 = driver.submit('被stop挡住的消息', { queueFollowUp: true });
    release();
    await first;
    await Promise.all([c1, m1, c2, m2]);
    // /status (continue) → 紧随消息起 run 2 → run 2 终态后 /compact (stop) → 停在 m2 前
    expect(dispatched).toEqual(['/status', '/compact']);
    expect(seen).toHaveLength(2); // 命令原文未送模型
    const allUserTexts = seen.flatMap((req) =>
      (req.messages as Array<{ role: string; content: unknown }>)
        .filter((m) => m.role === 'user')
        .map((m) => m.content),
    );
    expect(allUserTexts).not.toContain('/status');
    expect(allUserTexts).not.toContain('/compact');
    expect(driver.peekWaiting()).toEqual(['被stop挡住的消息']);
  });

  it('R58 × R65 interruptAndResubmit：重提后队列含 stop 命令件 + 后续消息时不再越过 stop 偷跑（D-1 场景 1A）', async () => {
    const dispatched: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答被中断' }] }),
        assistant({ content: [{ type: 'text', text: '重提答' }] }),
        assistant({ content: [{ type: 'text', text: '绝不应偷跑的第三答' }] }),
      ],
      gates: [gate],
      abortableGate: true,
      onQueuedCommand: (text) => {
        dispatched.push(text);
        return text === '/compact' ? 'stop' : 'continue';
      },
    });
    const first = driver.submit('一问');
    driver.submit('转向甲');
    const c1 = driver.submit('/compact', { queueFollowUp: true, slashCommand: true });
    const m1 = driver.submit('should-stay-queued', { queueFollowUp: true });
    const resubmitted = driver.interruptAndResubmit();
    expect(resubmitted).not.toBeNull();
    expect((await first).status).toBe('aborted');
    expect((await resubmitted!).status).toBe('completed');
    await Promise.all([c1, m1]);
    // 仅起跑 run 1（被中断）与 run 2（重提 steer），/compact 返 stop 后绝不偷跑 should-stay-queued
    expect(dispatched).toEqual(['/compact']);
    expect(seen).toHaveLength(2);
    expect(driver.peekWaiting()).toEqual(['should-stay-queued']);
    release();
  });

  it('R58 × R59 interruptAndResubmit：重提新 run 以配置类错误失败时仅发 1 次熔断 warn（D-1 场景 1B）', async () => {
    const warns: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答被中断' }] }),
        assistant({ stopReason: 'error', errorMessage: 'bad cred', errorCode: 'LLM_AUTH_INVALID' }),
      ],
      gates: [gate],
      abortableGate: true,
      onFollowUpWarn: (msg) => warns.push(msg),
    });
    const first = driver.submit('一问');
    driver.submit('转向甲');
    const q1 = driver.submit('候跑一', { queueFollowUp: true });
    const resubmitted = driver.interruptAndResubmit();
    expect(resubmitted).not.toBeNull();
    expect((await first).status).toBe('aborted');
    expect((await resubmitted!).status).toBe('failed');
    await q1;
    // 只发一次熔断 warn，不因多余外层 .then 重入 seedQueuedFollowUps 重复报两次
    expect(seen).toHaveLength(2);
    expect(driver.peekWaiting()).toEqual(['候跑一']);
    expect(warns).toEqual(['本轮失败——队列尚有 1 条：alt+↑ 编辑末条 / 下次输入时一并发出']);
    release();
  });

  it('R59 失败续发熔断：LLM_QUOTA_EXCEEDED 码与 classifyError quota 桶直接熔断留队（D-3 场景 4A）', async () => {
    // 场景 4A-1：errorCode === 'LLM_QUOTA_EXCEEDED'（无 preflightBeforeFollowUp）直接熔断
    const quotaCodeWarns: string[] = [];
    let rel1!: () => void;
    const gate1 = new Promise<void>((resolve) => {
      rel1 = resolve;
    });
    const byCode = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'quota exceeded', errorCode: 'LLM_QUOTA_EXCEEDED' }),
        assistant({ content: [{ type: 'text', text: '不应续发' }] }),
      ],
      gates: [gate1],
      onFollowUpWarn: (msg) => quotaCodeWarns.push(msg),
    });
    const r1 = byCode.driver.submit('首问');
    const q1 = byCode.driver.submit('候跑一', { queueFollowUp: true });
    rel1();
    expect((await r1).status).toBe('failed');
    await q1;
    expect(byCode.seen).toHaveLength(1);
    expect(byCode.driver.peekWaiting()).toEqual(['候跑一']);
    expect(quotaCodeWarns).toEqual(['本轮失败——队列尚有 1 条：alt+↑ 编辑末条 / 下次输入时一并发出']);

    // 场景 4A-2：无 errorCode，由 classifyError 判入 'quota' 桶直接熔断
    const quotaBucketWarns: string[] = [];
    let rel2!: () => void;
    const gate2 = new Promise<void>((resolve) => {
      rel2 = resolve;
    });
    const byBucket = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'insufficient balance' }),
        assistant({ content: [{ type: 'text', text: '不应续发' }] }),
      ],
      gates: [gate2],
      classifyError: () => 'quota',
      onFollowUpWarn: (msg) => quotaBucketWarns.push(msg),
    });
    const r2 = byBucket.driver.submit('首问');
    const q2 = byBucket.driver.submit('候跑二', { queueFollowUp: true });
    rel2();
    expect((await r2).status).toBe('failed');
    await q2;
    expect(byBucket.seen).toHaveLength(1);
    expect(byBucket.driver.peekWaiting()).toEqual(['候跑二']);
    expect(quotaBucketWarns).toEqual(['本轮失败——队列尚有 1 条：alt+↑ 编辑末条 / 下次输入时一并发出']);
  });

  it('R59 失败续发熔断：上游无 errorCode 的 401 Unauthorized 经 authRefresh.authFamily 命中直接熔断（D-3 场景 4B）', async () => {
    const warns: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const authRefresh: AuthRefreshSeam = {
      authFamily: (message) => /401|unauthorized/i.test(message),
      refreshNow: async () => ({ status: 'unavailable', reason: 'binding-absent' }),
      notify: () => undefined,
    };
    const { driver, seen } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'Request failed with status 401 Unauthorized' }),
        assistant({ content: [{ type: 'text', text: '不应续发' }] }),
      ],
      gates: [gate],
      authRefresh,
      retry: { enabled: false, maxRetries: 0, baseDelayMs: 1 },
      onFollowUpWarn: (msg) => warns.push(msg),
    });
    const r1 = driver.submit('首问');
    const q1 = driver.submit('候跑一', { queueFollowUp: true });
    release();
    expect((await r1).status).toBe('failed');
    await q1;
    expect(seen).toHaveLength(1);
    expect(driver.peekWaiting()).toEqual(['候跑一']);
    expect(warns).toEqual(['本轮失败——队列尚有 1 条：alt+↑ 编辑末条 / 下次输入时一并发出']);
  });

  it('R59 × R65 popWaitingAllText：普通消息与候跑命令件混排时用户中断只弹出普通消息、命令件留队由下次提交兑现（D-5）', async () => {
    const dispatched: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { driver } = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答被中断' }] }),
        assistant({ content: [{ type: 'text', text: '新提交答' }] }),
      ],
      gates: [gate],
      abortableGate: true,
      onQueuedCommand: (text) => {
        dispatched.push(text);
        return 'continue';
      },
    });
    const first = driver.submit('一问');
    driver.submit('转向正文');
    driver.submit('/compact', { queueFollowUp: true, slashCommand: true });
    driver.submit('候跑正文', { queueFollowUp: true });
    const restored = await driver.interruptForRestore();
    expect((await first).status).toBe('aborted');
    // 仅普通消息弹出回填，候跑命令件不拼入正文、留在队中
    expect(restored).toEqual([
      { text: '转向正文', images: [] },
      { text: '候跑正文', images: [] },
    ]);
    expect(driver.peekWaiting()).toEqual(['/compact']);
    // 下次提交经 flushStrandedCommands 兑现留队命令件
    await driver.submit('再次提问');
    expect(dispatched).toEqual(['/compact']);
    expect(driver.peekWaiting()).toEqual([]);
    release();
  });

  it('R65 seedQueuedFollowUps completed 分支 onQueuedCommand 抛错经 warnFace 隔离并续出后续消息（N-2 支 1）', async () => {
    const completedWarns: string[] = [];
    let relComp!: () => void;
    const gateComp = new Promise<void>((resolve) => {
      relComp = resolve;
    });
    const comp = makeDriver({
      scripts: [
        assistant({ content: [{ type: 'text', text: '一答' }] }),
        assistant({ content: [{ type: 'text', text: '二答' }] }),
      ],
      gates: [gateComp],
      warn: (msg) => completedWarns.push(msg),
      onQueuedCommand: () => {
        throw new Error('命令炸了');
      },
    });
    const cr1 = comp.driver.submit('一问');
    const cc1 = comp.driver.submit('/boom', { queueFollowUp: true, slashCommand: true });
    const cm1 = comp.driver.submit('继续消息', { queueFollowUp: true });
    relComp();
    await cr1;
    await Promise.all([cc1, cm1]);
    expect(completedWarns.some((w) => w.includes('候跑命令件执行异常') && w.includes('命令炸了'))).toBe(true);
    expect(comp.seen).toHaveLength(2);
  });

  it('R59 × R65 seedQueuedFollowUps failed 分支队首命令件返 continue 或抛错：隔离异常、不虚增连击并续发下一条消息（N-2 支 2/4）', async () => {
    // 支 2：failed 分支队首命令件返 'continue' → 不递增 failedFollowUpStreak，续发下一条消息；
    // 该续发消息若再失败才计为第 1→熔断，挡住其后消息
    const contDispatched: string[] = [];
    const contWarns: string[] = [];
    let relCont!: () => void;
    const gateCont = new Promise<void>((resolve) => {
      relCont = resolve;
    });
    const cont = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'transient 1' }),
        assistant({ stopReason: 'error', errorMessage: 'transient 2' }),
        assistant({ content: [{ type: 'text', text: '不应运行' }] }),
      ],
      gates: [gateCont],
      onFollowUpWarn: (msg) => contWarns.push(msg),
      onQueuedCommand: (text) => {
        contDispatched.push(text);
        return 'continue';
      },
    });
    const f1 = cont.driver.submit('首问');
    const fc1 = cont.driver.submit('/status', { queueFollowUp: true, slashCommand: true });
    const fm1 = cont.driver.submit('续发消息一', { queueFollowUp: true });
    const fm2 = cont.driver.submit('留队消息二', { queueFollowUp: true });
    relCont();
    await f1;
    await Promise.all([fc1, fm1, fm2]);
    expect(contDispatched).toEqual(['/status']);
    expect(cont.seen).toHaveLength(2); // 首问 + 续发消息一（命令件 continue 后真续发）
    expect(cont.driver.peekWaiting()).toEqual(['留队消息二']);
    expect(contWarns).toEqual(['本轮失败——队列尚有 1 条：alt+↑ 编辑末条 / 下次输入时一并发出']);

    // 支 4：failed 分支队首命令件抛错 → warnFace 隔离、不虚增连击、续出下一条消息
    const throwWarns: string[] = [];
    let relThrow!: () => void;
    const gateThrow = new Promise<void>((resolve) => {
      relThrow = resolve;
    });
    const thr = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'hiccup' }),
        assistant({ content: [{ type: 'text', text: '续发成功' }] }),
      ],
      gates: [gateThrow],
      warn: (msg) => throwWarns.push(msg),
      onQueuedCommand: () => {
        throw new Error('失败链命令异常');
      },
    });
    const tr1 = thr.driver.submit('首问');
    const tc1 = thr.driver.submit('/err', { queueFollowUp: true, slashCommand: true });
    const tm1 = thr.driver.submit('异常后继续续发', { queueFollowUp: true });
    relThrow();
    await tr1;
    await Promise.all([tc1, tm1]);
    expect(throwWarns.some((w) => w.includes('候跑命令件执行异常') && w.includes('失败链命令异常'))).toBe(true);
    expect(thr.seen).toHaveLength(2);
  });

  it('R59 × R65 seedQueuedFollowUps failed 分支队首命令件返 stop：止步留队且不虚增 failedFollowUpStreak（N-2 支 3）', async () => {
    const stopDispatched: string[] = [];
    const stopWarns: string[] = [];
    let relStop1!: () => void;
    const gateStop1 = new Promise<void>((resolve) => {
      relStop1 = resolve;
    });
    let relStop2!: () => void;
    const gateStop2 = new Promise<void>((resolve) => {
      relStop2 = resolve;
    });
    const stp = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'hiccup 1' }), // run 1 failed → /compact stop
        assistant({ stopReason: 'error', errorMessage: 'hiccup 2' }), // run 2 (bgWake) failed → 仍可续发 1 条
        assistant({ content: [{ type: 'text', text: '续发成功' }] }), // run 3 证明 streak 未被 stop 虚增
      ],
      gates: [gateStop1, gateStop2],
      onFollowUpWarn: (msg) => stopWarns.push(msg),
      onQueuedCommand: (text) => {
        stopDispatched.push(text);
        return 'stop';
      },
    });
    const sr1 = stp.driver.submit('首问');
    const sc1 = stp.driver.submit('/compact', { queueFollowUp: true, slashCommand: true });
    const sm1 = stp.driver.submit('留队消息', { queueFollowUp: true });
    relStop1();
    await sr1;
    await Promise.all([sc1, sm1]);
    expect(stopDispatched).toEqual(['/compact']);
    expect(stp.seen).toHaveLength(1);
    expect(stp.driver.peekWaiting()).toEqual(['留队消息']);
    expect(stopWarns).toEqual([]);
    // 以 backgroundWake: true 起跑（不复位 failedFollowUpStreak），消费搁浅的「留队消息」合批起 run 2；
    // run 2 失败后若 streak 未被 /compact stop 虚增，则「续发探针」会获得 1 次自动续发
    const sr2 = stp.driver.submit('后台唤醒', { backgroundWake: true });
    const sq2 = stp.driver.submit('续发探针', { queueFollowUp: true });
    relStop2();
    await sr2;
    await sq2;
    expect(stp.seen).toHaveLength(3); // run 3 真跑起来 → 证明 /compact stop 未虚增 failedFollowUpStreak
    expect(stopWarns).toEqual([]);
  });
});

/* ---------------- 批 C·③ length 终值进判桶（04 §3.5 批注【批 C·③】⑵ + 主控裁定注读法甲——上下文自动压缩修复） ---------------- */

describe('批 C·③ length 终值进判桶：判 overflow 即走溢出腿；非 overflow 的 length 维持现行收场（只开溢出腿）', () => {
  /** 截断填满形终值：output 0、input = 128K × 0.99（上游 length 零输出路门槛——恰判） */
  const filledLength = (): AssistantMessage =>
    assistant({
      stopReason: 'length',
      errorMessage: '输出被上下文窗口截断（stopReason=length）',
      usage: { input: 126_720, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 126_720 },
    });
  /** 真判桶携 128K 窗（llm 域单源表——与宿主装配闭包同形） */
  const windowedClassify = (message: AssistantMessage): ErrorBucket => classifyError(message, 128_000);

  it('length 终值（output 0、input ≥ 0.99 窗）经真判桶携窗判 overflow → 走溢出腿 compactForOverflow → compacted 续入 completed（修前红：直接 failed、零 llm/retry）', async () => {
    const compactionCalls: number[] = [];
    const { driver, seen } = makeDriver({
      scripts: [filledLength(), assistant({ content: [{ type: 'text', text: '压缩后续入' }] })],
      classifyError: windowedClassify,
      compactForOverflow: async (log) => {
        compactionCalls.push(log.events().length);
        return 'compacted';
      },
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const result = await driver.submit('长上下文');
    expect(result.status).toBe('completed');
    expect(compactionCalls).toHaveLength(1); // 名额 1/1
    expect(seen).toHaveLength(2); // 续入即新流
    // 失败尾遮蔽：起点 = length 终值 assistant 的 seq（正门 retry 形起点判据扩认 length 的消费位）
    const retryEvent = driver.session.events().find((event) => event.type === 'llm/retry')!;
    expect(retryEvent.data).toMatchObject({ attempt: 1, phase: 'scheduled', reason: 'overflow' });
    // seq3 = assistant/message（length 终值）→ seq4 = 垫底的 turn/end(max-tokens)——失败尾整段盖住
    expect(retryEvent.surfaceOp).toEqual({ op: 'replace', start: 3, end: 4 });
    expect(
      driver.session
        .events()
        .filter((event) => event.type === 'request/header')
        .map((event) => (event.data as { reason: string }).reason),
    ).toEqual(['initial', 'resume']);
  });

  it('length 溢出腿压无可压（nothing）→ exhausted(reason=overflow) + failed；agent_request_error 钩子零派发（条 7 射界维持「assistant error 在场」）', async () => {
    const dispatch = new EventDispatch();
    const received: AgentRequestErrorInput[] = [];
    dispatch.registerEventNames([AGENT_REQUEST_ERROR_EVENT]);
    dispatch.onWaterfall<AgentRequestErrorInput>(AGENT_REQUEST_ERROR_EVENT, (payload, next) => {
      received.push(payload);
      return next(payload);
    });
    const { driver } = makeDriver({
      scripts: [filledLength()],
      classifyError: windowedClassify,
      compactForOverflow: async () => 'nothing',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      dispatch,
    });
    const result = await driver.submit('q');
    expect(result).toMatchObject({ status: 'failed', stopReason: 'length' });
    const retries = driver.session.events().filter((event) => event.type === 'llm/retry');
    expect(retries.map((event) => (event.data as { phase: string }).phase)).toEqual(['scheduled', 'exhausted']);
    expect(retries[1]!.data).toMatchObject({ attempt: 1, delayMs: 0, phase: 'exhausted', reason: 'overflow' });
    expect(received).toEqual([]); // length 终值不派钩子（即便判 overflow）
  });

  it('非 overflow 的 length 终值收场不变（读法甲）：真判桶不携窗 / 未填满窗 → failed、零 llm/retry、零钩子派发、turn/end(max-tokens)', async () => {
    for (const [label, terminal, classify] of [
      ['不携窗（length 零输出路关闭）', filledLength(), (m: AssistantMessage): ErrorBucket => classifyError(m)],
      [
        '未填满窗（普通 max_tokens 截断）',
        assistant({
          stopReason: 'length',
          usage: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 100 },
        }),
        windowedClassify,
      ],
    ] as const) {
      const dispatch = new EventDispatch();
      const received: AgentRequestErrorInput[] = [];
      dispatch.registerEventNames([AGENT_REQUEST_ERROR_EVENT]);
      dispatch.onWaterfall<AgentRequestErrorInput>(AGENT_REQUEST_ERROR_EVENT, (payload, next) => {
        received.push(payload);
        return next(payload);
      });
      const { driver } = makeDriver({
        scripts: [terminal],
        classifyError: classify as (message: AssistantMessage) => ErrorBucket,
        compactForOverflow: async () => 'compacted',
        retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
        dispatch,
      });
      const result = await driver.submit('q');
      expect(result, label).toMatchObject({ status: 'failed', stopReason: 'length' });
      expect(types(driver), label).not.toContain('llm/retry');
      expect(dataOf(driver, 'turn/end'), label).toEqual([{ reason: 'max-tokens' }]);
      expect(received, label).toEqual([]);
    }
  });

  it('length 终值不入 transient 腿：判桶桩回 transient 也不重试、钩子不问（判桶仅问 overflow——只开溢出腿）', async () => {
    const { driver } = makeDriver({
      scripts: [filledLength(), assistant({ content: [{ type: 'text', text: '不该到这' }] })],
      classifyError: () => 'transient',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result).toMatchObject({ status: 'failed', stopReason: 'length' });
    expect(types(driver)).not.toContain('llm/retry');
    expect(driver.session.events().filter((event) => event.type === 'assistant/message')).toHaveLength(1);
  });

  it('R59 续发预检第二消费位零变（04 §3.5 主控补充注 ②）：length 终值失败的 run 之后队列候牌照常续发（configFailed 仍 false——不入配置类熔断）', async () => {
    const { driver, seen } = makeDriver({
      scripts: [filledLength(), assistant({ content: [{ type: 'text', text: '续上的回答' }] })],
      classifyError: windowedClassify,
      compactForOverflow: async () => 'nothing', // 自救未成 → run 以 length failed 收场
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const first = driver.submit('首问');
    const queued = driver.submit('候跑一', { queueFollowUp: true });
    expect((await first).status).toBe('failed');
    await queued;
    expect(seen).toHaveLength(2); // 候跑续发（修前修后同——零变锁）
    expect(driver.peekWaiting()).toEqual([]);
  });
});

/* ---------------- 批 C·⑤ rescue 结构位（05 §1.1 llm/retry 词行 2026-12-05 批注 + 主控补充注——上下文自动压缩修复；呈现半边不在本批） ---------------- */

describe('批 C·⑤ llm/retry{exhausted, reason:overflow} 的 rescue 结构位：nothing / failed / insufficient 三形；归因形〔e〕与其余组合不携', () => {
  /** 取 exhausted 形的 llm/retry 载荷（恰一条断言由调用方按需补） */
  const exhaustedOf = (driver: ConversationDriver): Record<string, unknown>[] =>
    driver.session
      .events()
      .filter((event) => event.type === 'llm/retry' && (event.data as { phase: string }).phase === 'exhausted')
      .map((event) => event.data as Record<string, unknown>);

  it('nothing → rescue:nothing；failed → rescue:failed（errorMessage「retry 放弃：<outcome>」前缀维持向后兼容——不再作契约）', async () => {
    for (const outcome of ['nothing', 'failed'] as const) {
      const { driver } = makeDriver({
        scripts: [assistant({ stopReason: 'error', errorMessage: 'context length exceeded' })],
        classifyError: () => 'overflow',
        compactForOverflow: async () => outcome,
        retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      });
      const result = await driver.submit('q');
      expect(result.status, outcome).toBe('failed');
      const exhausted = exhaustedOf(driver);
      expect(exhausted, outcome).toEqual([
        {
          attempt: 1,
          maxAttempts: 3,
          delayMs: 0,
          phase: 'exhausted',
          errorMessage: `retry 放弃：${outcome}`,
          reason: 'overflow',
          rescue: outcome,
        },
      ]);
    }
  });

  it('压缩成功续入后再次溢出 → rescue:insufficient（errorMessage = provider 原文——第三终态形）', async () => {
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'input too large #1' }),
        assistant({ stopReason: 'error', errorMessage: 'input too large #2' }),
      ],
      classifyError: () => 'overflow',
      compactForOverflow: async () => 'compacted',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    expect(exhaustedOf(driver)).toEqual([
      {
        attempt: 1,
        maxAttempts: 3,
        delayMs: 0,
        phase: 'exhausted',
        errorMessage: 'input too large #2', // 再溢出的 provider 原文（态④原因句供数位）
        reason: 'overflow',
        rescue: 'insufficient',
      },
    ]);
  });

  it('归因形〔e〕：压缩成功续入后以异桶终错 → exhausted(reason=overflow) 不携 rescue（读侧缺位即「非三形」）', async () => {
    const { driver } = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'context length exceeded' }),
        assistant({ stopReason: 'error', errorMessage: 'server hiccup' }), // 续入后异桶（non-retryable）
      ],
      classifyError: (message) => (message.errorMessage?.includes('context length') ? 'overflow' : 'non-retryable'),
      compactForOverflow: async () => 'compacted',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result.status).toBe('failed');
    const exhausted = exhaustedOf(driver);
    expect(exhausted).toHaveLength(1);
    expect(exhausted[0]).toMatchObject({ phase: 'exhausted', reason: 'overflow', errorMessage: 'server hiccup' });
    expect(exhausted[0]).not.toHaveProperty('rescue');
  });

  it('其余 phase / reason 组合不携本位：transient 达帽 / 钩子 stop / 不可重试首败（零事件）', async () => {
    const transient = makeDriver({
      scripts: [
        assistant({ stopReason: 'error', errorMessage: 'rate limit #1' }),
        assistant({ stopReason: 'error', errorMessage: 'rate limit #2' }),
      ],
      classifyError: () => 'transient',
      retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 },
    });
    await transient.driver.submit('q');
    for (const data of exhaustedOf(transient.driver)) expect(data).not.toHaveProperty('rescue');
    // scheduled / aborted 相位恒不携（相位限定——只有 exhausted 表终态自救结果）
    const scheduled = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'context length exceeded' })],
      classifyError: () => 'overflow',
      compactForOverflow: async () => 'nothing',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    await scheduled.driver.submit('q');
    const phases = scheduled.driver.session
      .events()
      .filter((event) => event.type === 'llm/retry')
      .map((event) => (event.data as { phase: string; rescue?: string }).phase);
    expect(phases).toEqual(['scheduled', 'exhausted']);
    const scheduledData = scheduled.driver.session.events().find((event) => event.type === 'llm/retry')!.data as Record<
      string,
      unknown
    >;
    expect(scheduledData).not.toHaveProperty('rescue');
  });
});

/* ---------------- 批 C 码面冷读首轮清偿（甲 F1 = 乙 N1 读法甲 / 甲 F3）——非 overflow 的 length 终值在复合形下同样不进 error settle 的任何落账 ---------------- */

describe('批 C 冷读清偿：非 overflow 的 length 终值「维持修前收场」在复合形下成立（读法甲）+ 凭证刷新腿短路锁', () => {
  /** 有输出、未填满窗的 length 终值（普通 max_tokens 截断——非 overflow） */
  const plainLength = (): AssistantMessage =>
    assistant({
      stopReason: 'length',
      provider: 'gw',
      model: 'm1',
      errorMessage: LENGTH_TRUNCATED_MESSAGE,
      usage: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, totalTokens: 150 },
    });
  const retriesOf = (driver: ConversationDriver): Array<Record<string, unknown>> =>
    driver.session
      .events()
      .filter((event) => event.type === 'llm/retry')
      .map((event) => event.data as Record<string, unknown>);

  it('甲 F1 形一：transient 续入段以非 overflow 的 length 收场 → durable 只留 scheduled、不追加 exhausted（修前红：多一条 exhausted）；live 收口序与修前同', async () => {
    const { driver, live } = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'rate limit exceeded' }), plainLength()],
      classifyError: (message) =>
        message.stopReason === 'error' && message.errorMessage?.includes('rate limit') ? 'transient' : 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result).toMatchObject({ status: 'failed', stopReason: 'length' });
    const retries = retriesOf(driver);
    expect(retries).toHaveLength(1); // 修前红锚：续入前的 transient scheduled 之外零增
    expect(retries[0]).toMatchObject({ phase: 'scheduled', decidedBy: 'host' });
    expect(retries[0]).not.toHaveProperty('reason');
    // live 收口序：续入 resumed → 续入段 failed → 终态 exhausted（修前同）
    expect(live.filter((event) => event.type === 'retry_wait_end').map((event) => event.outcome)).toEqual([
      'resumed',
      'exhausted',
    ]);
  });

  it('甲 F1 形二：溢出自救续入后以非 overflow 的 length 收场 → durable 只留 overflow scheduled、不落 exhausted(reason:overflow)、不携 rescue（修前红：多一条归因形 exhausted）', async () => {
    const { driver } = makeDriver({
      scripts: [assistant({ stopReason: 'error', errorMessage: 'context length exceeded' }), plainLength()],
      classifyError: (message) =>
        message.stopReason === 'error' && message.errorMessage?.includes('context length')
          ? 'overflow'
          : 'non-retryable',
      compactForOverflow: async () => 'compacted',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
    });
    const result = await driver.submit('q');
    expect(result).toMatchObject({ status: 'failed', stopReason: 'length' });
    const retries = retriesOf(driver);
    expect(retries).toHaveLength(1); // 修前红锚：归因块曾给 overflow 账面追加 exhausted
    expect(retries[0]).toMatchObject({ phase: 'scheduled', reason: 'overflow' });
    expect(retries.every((data) => !('rescue' in data))).toBe(true);
  });

  it('甲 F3：length 终值短路凭证刷新腿——authRefresh seam 桩 authFamily 恒真 + 携 provider 的非 overflow length → refreshNow 零调用、零 llm/retry、终态 failed/length', async () => {
    const refreshCalls: string[] = [];
    const seam: AuthRefreshSeam = {
      authFamily: () => true,
      refreshNow: async (provider) => {
        refreshCalls.push(provider);
        return { status: 'refreshed' };
      },
      notify: () => undefined,
    };
    const { driver } = makeDriver({
      scripts: [plainLength()],
      classifyError: () => 'non-retryable',
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      authRefresh: seam,
    });
    const result = await driver.submit('q');
    expect(result).toMatchObject({ status: 'failed', stopReason: 'length' });
    expect(refreshCalls).toEqual([]); // 刷新腿不因 length 终值起跑（只开溢出腿的推论）
    expect(retriesOf(driver)).toEqual([]);
    // 形二：判 overflow 的 length（截断填满形）但未注入 compactForOverflow（溢出直接终态）——
    // 该形会走到刷新腿判定位（非 overflow 的 length 在 settle 入段即被挡，到不了这里）：
    // 段内 `!lengthTerminal` 门是本形唯一的闸，摘除即 authFamily 恒真的 seam 起刷新
    const overflowCalls: string[] = [];
    const overflowSeam: AuthRefreshSeam = {
      authFamily: () => true,
      refreshNow: async (provider) => {
        overflowCalls.push(provider);
        return { status: 'refreshed' };
      },
      notify: () => undefined,
    };
    const filled = makeDriver({
      scripts: [
        assistant({
          stopReason: 'length',
          provider: 'gw',
          model: 'm1',
          errorMessage: LENGTH_TRUNCATED_MESSAGE,
          usage: { input: 126_720, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 126_720 },
        }),
      ],
      classifyError: (message) => classifyError(message, 128_000), // 真判桶携窗 → overflow
      retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 },
      authRefresh: overflowSeam,
    });
    const filledResult = await filled.driver.submit('q');
    expect(filledResult).toMatchObject({ status: 'failed', stopReason: 'length' });
    expect(retriesOf(filled.driver)).toEqual([]); // 溢出直接终态（未注入自救）
    expect(overflowCalls).toEqual([]); // 刷新腿对判 overflow 的 length 同短路
  });
});
