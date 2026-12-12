/**
 * llm — complete 单发受托管补全测试（04 §3.7 + §5 预算两维）。
 *
 * faux provider 零网络走真实 pi-ai streamSimple + retryAssistantCall 路径。
 * 钉死：预算拒发位（请求发出前）/ 错误终态上抛 LLM_COMPLETE_FAILED /
 * 计量 seam（onUsage + onUsageError 隔离）/ 达帽同拒 / 目录投影。
 */
import { describe, expect, it } from 'vitest';
import { fauxProvider } from './index.js';
// pi-ai 1.0 起 TranscriptContext 不再携带独立 systemPrompt 字段（normalizeContext
// 折叠进 messages 头部 system message）——提示词面改经包公开 helper 提取
import { createAssistantMessageEventStream, fauxAssistantMessage, getCurrentSystemPrompt } from '@earendil-works/pi-ai';
import type {
  AssistantMessage as PiAssistantMessage,
  AssistantMessageEvent,
  AssistantMessageEventStream,
  TranscriptContext,
  SimpleStreamOptions,
} from '@earendil-works/pi-ai';
import type { AssistantMessage, Message } from '../contracts/index.js';
import { BaseError } from '../contracts/index.js';
import { createLlmRuntime, type LlmRuntime } from './runtime.js';
import { createLlmService, type LlmServiceOptions } from './complete.js';
import { budgetAdvisoryLevel, BUDGET_ADVISORY_THRESHOLDS, SUBAGENT_RESERVE_THRESHOLD } from './complete.js';
import { InFlightTracker } from './inflight.js';
import { classifyError } from './recovery.js';

/* ---------------- 测试基建 ---------------- */

/** 零用量 */
const NO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

/** 用户消息工厂 */
const userMsg = (text: string): Message => ({ role: 'user', content: text, timestamp: 1 });

/** 组装指定终态的 assistant 消息（faux 响应脚本用——pi-ai 面形状） */
function messageOf(stopReason: 'stop' | 'error' | 'aborted', opts: { errorMessage?: string } = {}): PiAssistantMessage {
  return {
    role: 'assistant',
    content: stopReason === 'stop' ? [{ type: 'text', text: 'ok' }] : [],
    usage: NO_USAGE,
    stopReason,
    errorMessage: opts.errorMessage,
    timestamp: 1,
  } as unknown as PiAssistantMessage; // contracts 形状同构缺 pi-ai 元数据字段——faux 脚本面收口在此
}

/** 服务组装（faux 两模型 + 缺省模型 m1 + 可选覆盖项） */
function makeService(overrides: Partial<LlmServiceOptions> = {}, providerName = 'faux-test') {
  const faux = fauxProvider({ provider: providerName, models: [{ id: 'm1' }, { id: 'm2' }] });
  const runtime = createLlmRuntime({ providers: [faux.provider] });
  const service = createLlmService({
    runtime,
    defaultModel: () => `${providerName}/m1`,
    // 缺省关重试——单响应脚本的确定性断言不受退避时序干扰（重试语义单测在别处）
    retry: { enabled: false, maxRetries: 0, baseDelayMs: 1 },
    ...overrides,
  });
  return { faux, runtime, service };
}

/** 捕获型响应工厂：记录 pi-ai 请求面，恒回固定终态消息 */
function capturing(
  captures: Array<{ context: TranscriptContext; options: SimpleStreamOptions | undefined }>,
  message: PiAssistantMessage,
) {
  return (context: TranscriptContext, options: SimpleStreamOptions | undefined) => {
    captures.push({ context, options });
    return message;
  };
}

/* ---------------- 请求面组装与直通 ---------------- */

describe('complete：请求面组装与直通', () => {
  it('messages 逐项引用相等（零重建）、systemPrompt 折叠头（pi-ai 1.0 语义）、defaults 打底可被具名覆盖', async () => {
    const captures: Array<{ context: TranscriptContext; options: SimpleStreamOptions | undefined }> = [];
    const { faux, service } = makeService({ defaults: { timeoutMs: 11111 } });
    const messages = [userMsg('摘要这段')];
    faux.setResponses([capturing(captures, messageOf('stop'))]);
    const result = await service.complete({ systemPrompt: '你是分类器', messages, timeoutMs: 22222 });
    expect(result.message.stopReason).toBe('stop');
    const seen = captures[0]!;
    // pi-ai 1.0：normalizeContext 把 systemPrompt 折叠进 messages 头部 system
    // message（TranscriptContext 不再携带独立字段）——「零拷贝」锁随迁为
    // 「原 messages 逐项引用同体（零重建）+ 头部折叠一条 + 提取恒等」
    expect(seen.context.messages.length).toBe(messages.length + 1);
    expect(seen.context.messages[0]?.role).toBe('system');
    messages.forEach((m, i) => expect(seen.context.messages[i + 1]).toBe(m));
    expect(getCurrentSystemPrompt(seen.context.messages)).toBe('你是分类器');
    // 参数合并序：defaults.timeoutMs=11111 打底 → req.timeoutMs=22222 覆盖
    expect(seen.options?.timeoutMs).toBe(22222);
  });

  it('空串 systemPrompt 不折叠：数组本体透传（toBe 零重建锁）+ 形状断言（pi-ai 1.0 语义）', async () => {
    const captures: Array<{ context: TranscriptContext; options: SimpleStreamOptions | undefined }> = [];
    const { faux, service } = makeService();
    const messages = [userMsg('x')];
    faux.setResponses([capturing(captures, messageOf('stop'))]);
    const result = await service.complete({ systemPrompt: '', messages });
    expect(result.message.stopReason).toBe('stop');
    const seen = captures[0]!;
    // pi-ai 1.0：空串 + 无 tools 时 createInitialSystemMessage 返 undefined——
    // normalizeContext 原数组透传（不折叠头）。此非折叠路径是 llm 层
    // buildTranscriptContext「零拷贝直通」唯一可锁位（折叠路径的数组本体在
    // provider 边界恒新建、不可观测）——d5aba1e 随迁丢的数组本体锁在此
    // 恢复：buildTranscriptContext 若改 [...messages] 浅拷贝，逐项 toBe 族全绿、
    // 唯本断言红（sweep22 lock-1 反例实证）
    expect(seen.context.messages).toBe(messages);
    // 形状面：空串不产头部 system message（1.0 折叠的空串退化形——sweep22 lock-2）
    expect(seen.context.messages.length).toBe(1);
    expect(seen.context.messages[0]?.role).toBe('user');
  });

  it('defaults.idleTimeoutMs 不透传 provider 层（04 §3.8 自产键剥离——修前红锁）', async () => {
    // 修前红：piOptions 组装原样展开 defaults——idleTimeoutMs（llm 层自产
    // watchdog 键，stream-fn :173 剥离形同律）泄漏进 streamSimple options 面。
    // JSDoc 明写 defaults「与 createStreamFn 共用同一份」，而装配面
    // createStreamFn 的 defaults 恰携 { idleTimeoutMs }（conversation-stack
    // :478）——照文档接线即触发，非虚构形。
    const captures: Array<{ context: TranscriptContext; options: SimpleStreamOptions | undefined }> = [];
    const { faux, service } = makeService({ defaults: { idleTimeoutMs: 5000 } });
    faux.setResponses([capturing(captures, messageOf('stop'))]);
    const result = await service.complete({ systemPrompt: '', messages: [userMsg('x')] });
    expect(result.message.stopReason).toBe('stop');
    expect(captures.length).toBe(1);
    expect('idleTimeoutMs' in (captures[0]!.options ?? {})).toBe(false);
  });

  it('模型缺省继承 defaultModel()；req.model 显式覆盖优先', async () => {
    // defaultModel 指向不存在 m9；req.model 用 m2——成功即证明显式覆盖生效
    const { faux, service } = makeService({ defaultModel: () => 'faux-test/m9' });
    faux.setResponses([() => messageOf('stop')]);
    await expect(service.complete({ messages: [userMsg('x')], model: 'faux-test/m2' })).resolves.toBeTruthy();
    // 不传 model → 走 defaultModel() 的 m9 → fail-loud（可观察）
    faux.setResponses([() => messageOf('stop')]);
    await expect(service.complete({ messages: [userMsg('x')] })).rejects.toMatchObject({
      code: 'LLM_MODEL_NOT_FOUND',
    });
  });

  it('模型解析 fail-loud 在重试环外：解析错直抛 LLM_MODEL_NOT_FOUND（非 COMPLETE_FAILED 包装）', async () => {
    const { faux, service } = makeService({ retry: { enabled: true, maxRetries: 2, baseDelayMs: 1 } });
    faux.setResponses([() => messageOf('stop')]);
    const err = await service.complete({ messages: [userMsg('x')], model: 'faux-test/nope' }).catch((e) => e);
    expect(err).toBeInstanceOf(BaseError);
    expect((err as BaseError).code).toBe('LLM_MODEL_NOT_FOUND');
    expect(faux.state.callCount).toBe(0); // 解析失败未发出任何请求
  });
});

/* ---------------- 错误终态上抛（Promise 面回到异常形态） ---------------- */

describe('complete：钩子派发段前置查（LLM_CALL_IN_HOOK，ca-3）', () => {
  it('窗内命中 → BaseError(LLM_CALL_IN_HOOK)，先于预算闸/模型解析（无响应脚本也不触达 provider）', async () => {
    // 不设 faux 响应脚本——前置查若漏位将落到 provider 面报错而非本码
    const { service } = makeService({ hookDispatch: { inHookDispatch: () => true } });
    const err = await service.complete({ messages: [userMsg('x')] }).catch((e) => e);
    expect(err).toBeInstanceOf(BaseError);
    expect((err as BaseError).code).toBe('LLM_CALL_IN_HOOK');
    expect((err as BaseError).message).toContain('钩子执行段禁模型调用');
  });

  it('窗外放行（inHookDispatch false）与执法缺席（不传 hookDispatch）均正常路', async () => {
    const a = makeService({ hookDispatch: { inHookDispatch: () => false } });
    a.faux.setResponses([() => messageOf('stop')]);
    const okA = await a.service.complete({ messages: [userMsg('x')] });
    expect(okA.message.stopReason).toBe('stop');
    const b = makeService(); // 缺席形
    b.faux.setResponses([() => messageOf('stop')]);
    const okB = await b.service.complete({ messages: [userMsg('x')] });
    expect(okB.message.stopReason).toBe('stop');
  });
});

describe('complete：错误终态上抛 LLM_COMPLETE_FAILED', () => {
  it('stopReason=error → BaseError(LLM_COMPLETE_FAILED)，errorMessage 透传', async () => {
    const { faux, service } = makeService();
    faux.setResponses([() => messageOf('error', { errorMessage: 'provider 500' })]);
    const err = await service.complete({ messages: [userMsg('x')] }).catch((e) => e);
    expect(err).toBeInstanceOf(BaseError);
    expect((err as BaseError).code).toBe('LLM_COMPLETE_FAILED');
    expect((err as BaseError).message).toContain('provider 500');
  });

  it('stopReason=aborted 同上抛（取消也是终态错误）', async () => {
    const { faux, service } = makeService();
    faux.setResponses([() => messageOf('aborted', { errorMessage: 'cancelled' })]);
    await expect(service.complete({ messages: [userMsg('x')] })).rejects.toMatchObject({
      code: 'LLM_COMPLETE_FAILED',
    });
  });

  it('transient 错误按 retry 策略有界重试后成功', async () => {
    const { faux, service } = makeService({ retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 } });
    faux.setResponses([() => messageOf('error', { errorMessage: 'rate limit exceeded' }), () => messageOf('stop')]);
    const result = await service.complete({ messages: [userMsg('x')] });
    expect(result.message.stopReason).toBe('stop');
    expect(faux.state.callCount).toBe(2);
  });
});

/* ---------------- 预算两维（04 §5） ---------------- */

describe('complete：预算两维（foreground 恒放行 / background 软闸门）', () => {
  const spent = (n: number) => () => n;

  it('canAfford：foreground 恒 true；background = 当日已耗 < 限额', () => {
    const { service } = makeService({ backgroundBudgetTokens: 1000, backgroundSpentToday: spent(999) });
    expect(service.canAfford('foreground')).toBe(true);
    expect(service.canAfford('background')).toBe(true); // 999 < 1000
    const { service: drained } = makeService({ backgroundBudgetTokens: 1000, backgroundSpentToday: spent(1000) });
    expect(drained.canAfford('background')).toBe(false); // 恰达限额即拒
  });

  it('后台拒发在请求发出前（callCount 0——不是花完才发现超）', async () => {
    const { faux, service } = makeService({ backgroundBudgetTokens: 1000, backgroundSpentToday: spent(1000) });
    const err = await service.complete({ messages: [userMsg('x')], priority: 'background' }).catch((e) => e);
    expect((err as BaseError).code).toBe('LLM_BUDGET_EXCEEDED');
    expect(faux.state.callCount).toBe(0);
  });

  it('foreground 在已耗尽时仍放行（用户可见请求永远优先）', async () => {
    const { faux, service } = makeService({ backgroundBudgetTokens: 1000, backgroundSpentToday: spent(1000) });
    faux.setResponses([() => messageOf('stop')]);
    const result = await service.complete({ messages: [userMsg('x')], priority: 'foreground' });
    expect(result.message.stopReason).toBe('stop');
  });

  it('缺省无已耗接线 = background 可用（lib 形态零装配零闸）', async () => {
    const { faux, service } = makeService();
    faux.setResponses([() => messageOf('stop')]);
    const result = await service.complete({ messages: [userMsg('x')], priority: 'background' });
    expect(result.message.stopReason).toBe('stop');
  });

  it('backgroundUsage 投影：spent/limit 与 canAfford 同源同账（数值面）', () => {
    const { service } = makeService({ backgroundBudgetTokens: 4_000_000, backgroundSpentToday: spent(3_000_000) });
    expect(service.backgroundUsage()).toEqual({ spent: 3_000_000, limit: 4_000_000, ratio: 0.75 });
    // 缺省无装配 = 零已耗零比值（lib 形态投影零异常）
    const { service: bare } = makeService();
    expect(bare.backgroundUsage()).toEqual({ spent: 0, limit: 4_000_000, ratio: 0 });
  });

  it('allLanesSpentToday 全道呈现读面：缺省零值 + 注入透传 + 不进闸门（与预算口径分立）', () => {
    const { service: bare } = makeService();
    expect(bare.allLanesSpentToday()).toBe(0); // lib 形零注入零值（呈现面无装配不炸）
    const { service } = makeService({ allLanesSpentToday: () => 4242 });
    expect(service.allLanesSpentToday()).toBe(4242); // 注入透传（host 聚合闭包供数）
    // 全道读面不进预算闸门：全道已耗 4242 超小额预算，background 仍可跑
    // （闸门口径只认 backgroundSpentToday——呈现口径扩张不反噬执法面）
    const { service: mixed } = makeService({
      backgroundBudgetTokens: 1000,
      backgroundSpentToday: spent(0),
      allLanesSpentToday: () => 4242,
    });
    expect(mixed.canAfford('background')).toBe(true);
  });
});

/* ---------------- 预警三档（04 §5 软着陆层——遗漏审计批 H） ---------------- */

describe('complete：预算预警三档（budgetAdvisoryLevel 单源判定）', () => {
  it('档位边界：70/85/95% 三档闭开区间（达线即档、档内不跃档）', () => {
    expect(budgetAdvisoryLevel(0)).toBeNull();
    expect(budgetAdvisoryLevel(0.699)).toBeNull(); // 未达 notice 线零预警
    expect(budgetAdvisoryLevel(0.7)).toBe('notice'); // 达线即档
    expect(budgetAdvisoryLevel(0.849)).toBe('notice');
    expect(budgetAdvisoryLevel(0.85)).toBe('urgent');
    expect(budgetAdvisoryLevel(0.949)).toBe('urgent');
    expect(budgetAdvisoryLevel(0.95)).toBe('critical');
    expect(budgetAdvisoryLevel(1)).toBe('critical'); // 池尽仍 critical（exhausted 不设档——硬拒归 canAfford）
  });

  it('三档线常量：70/85/95 与 reserve 线 90（常量可配置不入库——04 §5）', () => {
    expect(BUDGET_ADVISORY_THRESHOLDS).toEqual({ notice: 0.7, urgent: 0.85, critical: 0.95 });
    expect(SUBAGENT_RESERVE_THRESHOLD).toBe(0.9);
  });
});

/* ---------------- 在飞帽同拒（04 §3.6 两出口同源） ---------------- */

describe('complete：在飞帽同拒', () => {
  it('达帽 → LLM_COMPLETE_FAILED（文案含 LLM_INFLIGHT_LIMIT）、不发请求、不占名额', async () => {
    const tracker = new InFlightTracker(1);
    const { faux, service } = makeService({ tracker });
    // 预占满帽：主对话路持有的形态
    const held = tracker.tryAcquire('faux-test');
    expect(held).not.toBeNull();
    const err = await service.complete({ messages: [userMsg('x')] }).catch((e) => e);
    expect((err as BaseError).code).toBe('LLM_COMPLETE_FAILED');
    expect((err as BaseError).message).toContain('LLM_INFLIGHT_LIMIT');
    expect(faux.state.callCount).toBe(0);
    expect(tracker.inFlight('faux-test')).toBe(1); // 我方名额不动
    held!.release();
  });

  it('成功路名额取还（finally 必达）', async () => {
    const tracker = new InFlightTracker(1);
    const { faux, service } = makeService({ tracker });
    faux.setResponses([() => messageOf('stop'), () => messageOf('stop')]);
    await expect(service.complete({ messages: [userMsg('x')] })).resolves.toBeTruthy();
    expect(tracker.inFlight('faux-test')).toBe(0);
    // 帽 1 下第二次成功 = 第一次确已释放
    await expect(service.complete({ messages: [userMsg('y')] })).resolves.toBeTruthy();
  });
});

/* ---------------- 计量 seam（onUsage / onUsageError） ---------------- */

describe('complete：计量 seam', () => {
  it('onUsage 收到完整结果（callId/priority/elapsedMs/message 同源）', async () => {
    const seen: Array<{ callId: string; priority: string; elapsedMs: number; message: AssistantMessage }> = [];
    const { faux, service } = makeService({
      onUsage: (result) => seen.push({ ...result, message: result.message }),
    });
    faux.setResponses([() => messageOf('stop')]);
    const result = await service.complete({ messages: [userMsg('x')] });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.callId).toBe(result.callId); // settlement 幂等身份
    expect(seen[0]!.priority).toBe('foreground'); // 缺省前台道
    expect(seen[0]!.message).toBe(result.message); // 同一终值对象
    expect(seen[0]!.elapsedMs).toBeGreaterThanOrEqual(0);
  });

  it('priority 分道：background 调用入 background 道', async () => {
    const seen: Array<string> = [];
    const { faux, service } = makeService({ onUsage: (result) => seen.push(result.priority) });
    faux.setResponses([() => messageOf('stop')]);
    await service.complete({ messages: [userMsg('x')], priority: 'background' });
    expect(seen).toEqual(['background']);
  });

  it('onUsage 抛错被隔离（不拖垮补全结果）且 onUsageError 可观测（丢账不静默）', async () => {
    const usageErrors: Array<{ callId: string; model: string }> = [];
    const { faux, service } = makeService({
      onUsage: () => {
        throw new Error('账本写入失败');
      },
      onUsageError: (err, info) => {
        expect(err).toBeInstanceOf(Error);
        usageErrors.push(info);
      },
    });
    faux.setResponses([() => messageOf('stop')]);
    const result = await service.complete({ messages: [userMsg('x')] });
    expect(result.message.stopReason).toBe('stop'); // 补全照常成功
    expect(usageErrors).toHaveLength(1);
    expect(usageErrors[0]!.model).toBe('faux-test/m1');
    expect(usageErrors[0]!.callId).toBe(result.callId);
  });
});

/* ---------------- 目录投影与判定服务面 ---------------- */

describe('listModels / getModel / classifyError（窗口携带——批 C·③）', () => {
  /** 带元数据的模型目录（contextWindow 已知——静默溢出判定的窗口源） */
  function makeCatalogService() {
    const faux = fauxProvider({
      provider: 'faux-cat',
      models: [
        { id: 'm1', name: 'Model One', reasoning: true, input: ['text', 'image'], contextWindow: 1000, maxTokens: 500 },
        { id: 'm2' },
      ],
    });
    const runtime = createLlmRuntime({ providers: [faux.provider] });
    const service = createLlmService({
      runtime,
      defaultModel: () => 'faux-cat/m1',
      retry: { enabled: false, maxRetries: 0, baseDelayMs: 1 },
    });
    return { service };
  }

  it('投影形：id 全形 + 元数据直通；可选按 provider 过滤', () => {
    const { service } = makeCatalogService();
    const all = service.listModels();
    expect(all.map((m) => m.id).sort()).toEqual(['faux-cat/m1', 'faux-cat/m2']);
    const m1 = service.getModel('faux-cat/m1');
    expect(m1?.name).toBe('Model One');
    expect(m1?.provider).toBe('faux-cat');
    expect(m1?.reasoning).toBe(true);
    expect(m1?.contextWindow).toBe(1000);
    expect(m1?.maxTokens).toBe(500);
    expect(m1?.input).toContain('image');
    expect(service.listModels('faux-cat')).toHaveLength(2);
    expect(service.listModels('other')).toHaveLength(0);
  });

  it('getModel 点查缺席 = undefined（点查语义非 fail-loud）', () => {
    const { service } = makeCatalogService();
    expect(service.getModel('faux-cat/m9')).toBeUndefined();
  });

  it('classifyError 服务面携窗（批 C·③）：窗口经 getModel 点查携入——静默溢出 / length 零输出可判；缺模型不携窗即两路关闭（修前红：服务面无窗口位）', () => {
    const { service } = makeCatalogService();
    const silentOverflow: AssistantMessage = {
      role: 'assistant',
      content: [],
      usage: { ...NO_USAGE, input: 1500 },
      stopReason: 'stop',
      timestamp: 1,
    };
    const m1Window = service.getModel('faux-cat/m1')?.contextWindow; // 窗口 1000
    expect(m1Window).toBe(1000);
    expect(service.classifyError(silentOverflow, m1Window)).toBe('overflow'); // 修前红：non-retryable
    // length 零输出形（1000 × 0.99 = 990——填满窗即判）
    expect(
      service.classifyError({ ...silentOverflow, stopReason: 'length', usage: { ...NO_USAGE, input: 990 } }, m1Window),
    ).toBe('overflow');
    // 缺模型 → 无窗口可携 → 静默溢出 / length 两路关闭（诚实退化仅错误正则一路）
    const missingWindow = service.getModel('faux-cat/m9')?.contextWindow;
    expect(missingWindow).toBeUndefined();
    expect(service.classifyError(silentOverflow, missingWindow)).toBe('non-retryable');
    // 错误文案路不依赖窗口
    const explicit: AssistantMessage = {
      ...silentOverflow,
      stopReason: 'error',
      errorMessage: 'prompt is too long: 213462 tokens > 200000 maximum',
    };
    expect(service.classifyError(explicit)).toBe('overflow');
    // 单一判定源：服务面与 recovery.classifyError 同值（不留第二套式）
    expect(service.classifyError(explicit, m1Window)).toBe(classifyError(explicit, m1Window));
  });

  it('isContextOverflowFor 同义位退役（批 C·③ 二选一）：服务面不再挂该成员（修前红：在场）', () => {
    const { service } = makeCatalogService();
    expect(Object.hasOwn(service, 'isContextOverflowFor')).toBe(false);
    expect((service as unknown as Record<string, unknown>)['isContextOverflowFor']).toBeUndefined();
  });
});

/* ---------------- 增量回调 onProgress（04 §3.7 2026-12-09 上下文压缩进度呈现批注） ---------------- */

/** 让出一拍宏任务（受控流的事件消费全在微任务序——推入后让微任务排空再断言） */
const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** pi-ai 面流中消息（content 块数组——受控流事件载荷用；stopReason 位不被消费面读取） */
function partialOf(content: PiAssistantMessage['content']): PiAssistantMessage {
  return {
    role: 'assistant',
    content,
    usage: NO_USAGE,
    stopReason: 'stop',
    timestamp: 1,
  } as unknown as PiAssistantMessage;
}

/** thinking / text 内容块工厂（受控流脚本用——类型收口在此单点） */
const th = (value: string): PiAssistantMessage['content'][number] => ({ type: 'thinking', thinking: value });
const tx = (value: string): PiAssistantMessage['content'][number] => ({ type: 'text', text: value });

/** 终态消息（受控流 done 事件载荷：thinking 块 + 两段文本块） */
function finalOf(): PiAssistantMessage {
  return partialOf([th('让我想想'), tx('摘要'), tx('后段')]);
}

/**
 * 受控流脚本（start → thinking 期 → text_start｜pause「首 token 前」→ 文本增量与第二文本块
 * 逐枚｜每枚后 pause → done）。pause 回调被 await——测试在其间断言回调账（逐事件到达形）。
 */
async function runScript(
  stream: AssistantMessageEventStream,
  pause: (phase: 'before-first-token' | 'after-delta') => Promise<void>,
): Promise<void> {
  const thinkingDone = [th('让我想想')];
  const lead: AssistantMessageEvent[] = [
    { type: 'start', partial: partialOf([]) },
    { type: 'thinking_start', contentIndex: 0, partial: partialOf([th('')]) },
    { type: 'thinking_delta', contentIndex: 0, delta: '让我想想', partial: partialOf(thinkingDone) },
    { type: 'thinking_end', contentIndex: 0, content: '让我想想', partial: partialOf(thinkingDone) },
    { type: 'text_start', contentIndex: 1, partial: partialOf([...thinkingDone, tx('')]) },
  ];
  for (const event of lead) {
    stream.push(event);
    await tick();
  }
  await pause('before-first-token');
  const deltas: AssistantMessageEvent[] = [
    { type: 'text_delta', contentIndex: 1, delta: '摘要', partial: partialOf([...thinkingDone, tx('摘要')]) },
    { type: 'text_end', contentIndex: 1, content: '摘要', partial: partialOf([...thinkingDone, tx('摘要')]) },
    { type: 'text_start', contentIndex: 2, partial: partialOf([...thinkingDone, tx('摘要'), tx('')]) },
    {
      type: 'text_delta',
      contentIndex: 2,
      delta: '后段',
      partial: partialOf([...thinkingDone, tx('摘要'), tx('后段')]),
    },
  ];
  for (const event of deltas) {
    stream.push(event);
    await tick();
    await pause('after-delta');
  }
  stream.push({ type: 'done', reason: 'stop', message: finalOf() });
}

/**
 * 探针流（迭代器被取用即记账——「complete 是否走流式事件消费」的直接观测位）+ 模型层
 * 替身服务：`runtime.models.streamSimple` 恒回 `current` 指向的流（测试逐例换装）。
 * 替身停在模型层（mock 只停模型层纪律）且直达 complete 的消费面——不经 pi-ai lazyStream
 * 转发层（转发层自身会迭代 provider 流，provider 位探针会失真）。
 */
function makeProbeService(overrides: Partial<LlmServiceOptions> = {}) {
  let current: AssistantMessageEventStream = createAssistantMessageEventStream();
  const model = fauxProvider({ provider: 'faux-probe', models: [{ id: 'm1' }] }).models[0]!;
  const runtime = {
    models: { streamSimple: () => current },
    resolveModel: () => model,
    listModels: () => [model],
  } as unknown as LlmRuntime;
  const service = createLlmService({
    runtime,
    defaultModel: () => 'faux-probe/m1',
    retry: { enabled: false, maxRetries: 0, baseDelayMs: 1 },
    ...overrides,
  });
  /** 换装探针流：零事件、迭代即记账、result() 直回指定终值 */
  const probe = (final: PiAssistantMessage): { iterations: () => number } => {
    let count = 0;
    current = {
      [Symbol.asyncIterator]() {
        count += 1;
        return (async function* () {})();
      },
      result: () => Promise.resolve(final),
    } as unknown as AssistantMessageEventStream;
    return { iterations: () => count };
  };
  /** 换装官方受控流（测试逐事件推入） */
  const controlled = (): AssistantMessageEventStream => {
    current = createAssistantMessageEventStream();
    return current;
  };
  /** 换装自定义流（合成形——终值可取时刻与事件排空时刻分立的锁用） */
  const install = (stream: AssistantMessageEventStream): void => {
    current = stream;
  };
  return { service, probe, controlled, install };
}

describe('complete：增量回调 onProgress（04 §3.7 2026-12-09 上下文压缩进度呈现批注 ②③⑤）', () => {
  it('(b) 在场 onProgress：受控流逐事件到达——回调序列为迄今全文的单调增长形（文本块拼接、thinking 块不计；thinking 期与首 token 前零回调、首枚回调全文非空）；终值与无回调形同值', async () => {
    const seen: string[] = [];
    // 受控流先换装再起补全（streamSimple 在 complete 调用的同步段被调——晚换装即错流）
    const a = makeProbeService();
    const streamA = a.controlled();
    const pending = a.service.complete({ messages: [userMsg('摘要这段')], onProgress: (text) => seen.push(text) });
    const seenAtPause: string[][] = [];
    await runScript(streamA, async () => {
      seenAtPause.push([...seen]);
    });
    const withCallback = await pending;
    // 首 token 前（thinking 期 + text_start）零回调；其后逐增量到达——text_end / 次 text_start
    // 不是文本增量（零回调），两枚 text_delta 各到一枚
    expect(seenAtPause[0]).toEqual([]);
    expect(seenAtPause.slice(1)).toEqual([['摘要'], ['摘要'], ['摘要'], ['摘要', '摘要后段']]);
    // 单调增长形：文本块拼接串、thinking 块不计、首枚回调全文非空
    expect(seen).toEqual(['摘要', '摘要后段']);
    expect(seen.every((text, i) => text.length > 0 && (i === 0 || text.startsWith(seen[i - 1]!)))).toBe(true);
    // 终值仍取终态消息——与无回调形同值
    const b = makeProbeService();
    const streamB = b.controlled();
    const bare = b.service.complete({ messages: [userMsg('摘要这段')] });
    await runScript(streamB, async () => {});
    expect((await bare).message).toEqual(withCallback.message);
    expect(withCallback.message.stopReason).toBe('stop');
  });

  it('(b′) 空增量不是文本增量：空 delta 的 text_delta 零回调（首枚回调全文非空——odd provider 形防御位）', async () => {
    const seen: string[] = [];
    const rig = makeProbeService();
    const stream = rig.controlled();
    const pending = rig.service.complete({ messages: [userMsg('x')], onProgress: (text) => seen.push(text) });
    stream.push({ type: 'start', partial: partialOf([]) });
    stream.push({ type: 'text_start', contentIndex: 0, partial: partialOf([tx('')]) });
    stream.push({ type: 'text_delta', contentIndex: 0, delta: '', partial: partialOf([tx('')]) });
    await tick();
    expect(seen).toEqual([]); // 空增量——零回调
    stream.push({ type: 'text_delta', contentIndex: 0, delta: 'a', partial: partialOf([tx('a')]) });
    await tick();
    expect(seen).toEqual(['a']);
    stream.push({ type: 'done', reason: 'stop', message: partialOf([tx('a')]) });
    expect((await pending).message.stopReason).toBe('stop');
  });

  it('(b″) 消费是补全路径的一部分：终值先于事件流排空可取时，补全仍等增量全部上报后才 resolve（终值返回后无迟到回调）', async () => {
    const rig = makeProbeService();
    let openGate!: () => void;
    const gate = new Promise<void>((resolve) => (openGate = resolve));
    const reported: string[] = [];
    let resolved = false;
    // 合成流：result() 即回终值，事件流在第二枚增量前挂起（事件排空晚于终值可取的形）
    const stream = {
      [Symbol.asyncIterator]() {
        return (async function* () {
          yield { type: 'text_delta', contentIndex: 0, delta: 'a', partial: partialOf([tx('a')]) };
          await gate;
          yield { type: 'text_delta', contentIndex: 0, delta: 'b', partial: partialOf([tx('ab')]) };
        })();
      },
      result: () => Promise.resolve(partialOf([tx('ab')])),
    } as unknown as AssistantMessageEventStream;
    rig.install(stream);
    const pending = rig.service
      .complete({
        messages: [userMsg('x')],
        onProgress: (text) => {
          reported.push(text);
        },
      })
      .then((result) => {
        resolved = true;
        return result;
      });
    await tick();
    expect(resolved).toBe(false); // 增量未全部上报——补全未 resolve
    expect(reported).toEqual(['a']);
    openGate();
    const result = await pending;
    expect(resolved).toBe(true);
    expect(reported).toEqual(['a', 'ab']);
    expect(result.message.stopReason).toBe('stop');
  });

  it('(c) 缺席 = 零回调、结果不变；现行消费形态零变（流不被迭代——result() 直取；在场形对照迭代恰一次）', async () => {
    const callbacks: string[] = [];
    // 在场形：探针流被迭代恰一次（修前红锚——修前 onProgress 被忽略、零迭代）
    const present = makeProbeService();
    const presentProbe = present.probe(messageOf('stop'));
    const withCallback = await present.service.complete({
      messages: [userMsg('x')],
      onProgress: (text) => callbacks.push(text),
    });
    expect(presentProbe.iterations()).toBe(1);
    expect(callbacks).toEqual([]); // 探针流零事件——零回调
    // 缺席形：零回调、结果不变、流不被迭代（现行消费形态零变）
    const absent = makeProbeService();
    const absentProbe = absent.probe(messageOf('stop'));
    const bare = await absent.service.complete({ messages: [userMsg('x')] });
    expect(absentProbe.iterations()).toBe(0);
    expect(bare.message).toEqual(withCallback.message);
    expect(bare.message.stopReason).toBe('stop');
  });

  it('(d) transient 重试续发——回调自空重起、如实上报（全文短于前值照报）；终值 = 续发那次', async () => {
    const seen: string[] = [];
    const { faux, service } = makeService({ retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 } });
    faux.setResponses([
      () => fauxAssistantMessage('abcdefghij', { stopReason: 'error', errorMessage: 'rate limit exceeded' }),
      () => fauxAssistantMessage('xy', { stopReason: 'stop' }),
    ]);
    const result = await service.complete({ messages: [userMsg('x')], onProgress: (text) => seen.push(text) });
    expect(result.message.stopReason).toBe('stop');
    expect(faux.state.callCount).toBe(2);
    // 两次尝试各一枚文本增量（短串单块）：首次 'abcdefghij' 即 transient 败；续发自空重起报 'xy'
    // （如实——不因短于前值被吞）
    expect(seen).toEqual(['abcdefghij', 'xy']);
  });

  it('(e) 回调抛错——补全结果不受影响、onProgressError 收到异常（info 键无 callId、sessionId 取 metering 归因）；LLM_COMPLETE_FAILED 失败路径不变；交接位缺席 = 静默隔离', async () => {
    const seen: Array<{ err: unknown; info: Record<string, unknown> }> = [];
    const { faux, service } = makeService({ onProgressError: (err, info) => seen.push({ err, info: { ...info } }) });
    faux.setResponses([() => fauxAssistantMessage('摘要全文')]);
    const boom = (): never => {
      throw new Error('进度消费者故障（预期）');
    };
    const result = await service.complete({
      messages: [userMsg('x')],
      metering: { sessionId: 's-progress' },
      onProgress: boom,
    });
    expect(result.message.stopReason).toBe('stop'); // 补全照常成功
    expect(seen.length).toBeGreaterThan(0);
    for (const { err, info } of seen) {
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toBe('进度消费者故障（预期）');
      expect(info['model']).toBe('faux-test/m1');
      expect(info['sessionId']).toBe('s-progress');
      expect(Object.hasOwn(info, 'callId')).toBe(false); // callId 补全成功后才铸——回调期不可用
    }
    // 归因缺席形：info 不携 sessionId 键
    seen.length = 0;
    faux.setResponses([() => fauxAssistantMessage('再来一段摘要')]);
    await service.complete({ messages: [userMsg('x')], onProgress: boom });
    expect(seen.length).toBeGreaterThan(0);
    expect(Object.hasOwn(seen[0]!.info, 'sessionId')).toBe(false);
    // 失败路径不变：在场 onProgress 下错误终态照抛 LLM_COMPLETE_FAILED
    faux.setResponses([() => fauxAssistantMessage('先出一点', { stopReason: 'error', errorMessage: 'provider 500' })]);
    await expect(service.complete({ messages: [userMsg('x')], onProgress: () => {} })).rejects.toMatchObject({
      code: 'LLM_COMPLETE_FAILED',
    });
    // 交接位缺席 = 静默隔离（结果不受影响、零抛错）
    const bare = makeService();
    bare.faux.setResponses([() => fauxAssistantMessage('静默隔离')]);
    await expect(bare.service.complete({ messages: [userMsg('x')], onProgress: boom })).resolves.toMatchObject({
      message: { stopReason: 'stop' },
    });
  });

  it('(f) 非流式替身零回调、结果不变（流不产增量事件——终值直接落定）', async () => {
    const seen: string[] = [];
    const a = makeProbeService();
    a.controlled().end(messageOf('stop')); // 非流式形：零 text_delta、终值直接 settle
    const result = await a.service.complete({ messages: [userMsg('x')], onProgress: (text) => seen.push(text) });
    expect(seen).toEqual([]);
    const b = makeProbeService();
    b.controlled().end(messageOf('stop'));
    const bare = await b.service.complete({ messages: [userMsg('x')] });
    expect(result.message).toEqual(bare.message);
    expect(result.message.stopReason).toBe('stop');
  });

  it('②1 批覆盖例外（04 §3.7 / §5）：CompleteRequest.maxTokens 透传至 piOptions 并覆盖 defaults.maxTokens，缺席维持 defaults', async () => {
    const captures: Array<{ context: TranscriptContext; options: SimpleStreamOptions | undefined }> = [];
    const { faux, service } = makeService({ defaults: { maxTokens: 16_000 } });
    faux.setResponses([capturing(captures, messageOf('stop')), capturing(captures, messageOf('stop'))]);
    await service.complete({ messages: [userMsg('x')], maxTokens: 2_457 });
    await service.complete({ messages: [userMsg('x')] });
    expect(captures.map((c) => c.options?.maxTokens)).toEqual([2_457, 16_000]);
  });
});
