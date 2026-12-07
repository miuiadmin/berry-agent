/**
 * host — 钩子派发段 guard 测试（03 §3.4 钩子同步段禁模型调用的执法载体）。
 *
 * 钉死四面：
 * 1. guard `run` 形单元（初值窗外 / 嵌套：内层收口只闭内层窗 / fn 同步抛与非
 *    Promise 返回同闭）；
 * 2. 钩子 handler 执行段内 llm 双入口拒（LLM_CALL_IN_HOOK——waterfall/notify
 *    两腿各证：guard 经 createPluginContext 注入，withCallbackWindow 以 run 包
 *    handler 全执行段，handler 内 await 单发即命中）；
 * 3. fire-and-forget 窗外合法（handler 内 setTimeout 起异步任务、派发收口后跑
 *    ——「起异步任务不等结果合法、await 耦合违法」条款的合法面；直接 void /
 *    微任务两对照形照拒）；
 * 4. 工具执行体分界（enterHostCallback 下 guard 不开窗——只禁钩子段）。
 */
import { describe, expect, it } from 'vitest';
import { BaseError } from '../contracts/index.js';
import type { AssistantStream, LlmContext, Message } from '../contracts/index.js';
import { EventDispatch, Scope } from '../context/index.js';
import { CommandRegistry, createChannels } from '../channels/index.js';
import { createToolRegistry } from '../tools/index.js';
import { createJobRegistry, createSubagentService } from '../../plugins/subagent/index.js';
import { fauxProvider } from '../llm/index.js';
import { createLlmRuntime } from '../llm/runtime.js';
import { createLlmService } from '../llm/complete.js';
import { createStreamFn } from '../llm/stream-fn.js';
import { createPluginContext, PLUGIN_HOOK_VOCABULARY } from './plugin-context.js';
import type { PluginContextHandle } from './plugin-context.js';
import { PromptSectionRegistry } from './prompt-sections.js';
import { TriggerRegistry } from './triggers.js';
import { createHookDispatchGuard } from './hook-dispatch-guard.js';
// 错误码册注册腿（import 发生才注册——拒码断言的前置副作用）
import './codes.js';

/** 宿主自省面测试替身（plugin-context.test 同形） */
const HOST_FACE = {
  version: '0.1.0-alpha.1',
  apiVersion: '1.0',
  capabilities: { has: () => false, list: () => [] as string[] },
  experimental: { enabled: () => false },
} as const;

/**
 * 装配（plugin-context.test 精简形 + guard 注入）：返回真派发面与插件 ctx，
 * 与 faux llm 服务（真 createLlmService——mock 只停模型层）。
 */
function assembleWithGuard() {
  const guard = createHookDispatchGuard();
  const scope = Scope.createRoot();
  const dispatch = new EventDispatch();
  dispatch.registerEventNames(PLUGIN_HOOK_VOCABULARY.map((h) => h.name));
  const handle: PluginContextHandle = createPluginContext({
    pluginId: 'acme-guard',
    scope,
    dispatch,
    tools: createToolRegistry(dispatch),
    commands: new CommandRegistry(),
    uiBackends: createChannels(),
    llm: { registerProvider: () => () => undefined },
    promptSections: new PromptSectionRegistry(),
    triggers: new TriggerRegistry({ getOpens: () => new Set(), makeStarter: () => () => undefined }),
    subagents: createSubagentService({ registry: createJobRegistry() }),
    hostFace: HOST_FACE,
    hookDispatchGuard: guard,
  });
  // llm 双入口（与生产同形：同一 guard 只读面注入 complete + streamFn）
  const faux = fauxProvider({ provider: 'faux-guard', models: [{ id: 'm1' }] });
  const runtime = createLlmRuntime({ providers: [faux.provider] });
  const complete = createLlmService({
    runtime,
    defaultModel: () => 'faux-guard/m1',
    retry: { enabled: false, maxRetries: 0, baseDelayMs: 1 },
    hookDispatch: guard,
  });
  const streamFn = createStreamFn(runtime, {}, undefined, guard);
  return { guard, handle, dispatch, faux, complete, streamFn };
}

/* ---------------- guard 单元：run 形开合 ---------------- */

describe('HookDispatchGuard run 形单元', () => {
  it('初值窗外；嵌套 run：内层收口后外层续体仍在窗内、全收口后窗外', async () => {
    const guard = createHookDispatchGuard();
    expect(guard.inHookDispatch()).toBe(false); // 派发前：初值窗外
    await guard.run(async () => {
      expect(guard.inHookDispatch()).toBe(true); // 外层派发段内
      await guard.run(async () => {
        expect(guard.inHookDispatch()).toBe(true); // 内层派发段内（语境嵌套——内层起新窗）
      });
      expect(guard.inHookDispatch()).toBe(true); // 内层收口只闭内层窗——外层续体仍在外层窗内
    });
    expect(guard.inHookDispatch()).toBe(false); // 全收口后窗外
  });

  it('run 收口三路同闭：fn 同步抛 / 返非 Promise / 异步拒——其后窗外，返回值与 rejection 透传', async () => {
    const guard = createHookDispatchGuard();
    // fn 同步抛：语言级 try / finally 翻旗（链式 .finally 形不翻旗——抛前起的
    // 宏任务资源会永久读窗内）
    await expect(
      guard.run(() => {
        expect(guard.inHookDispatch()).toBe(true);
        throw new Error('sync throw');
      }),
    ).rejects.toThrow('sync throw');
    expect(guard.inHookDispatch()).toBe(false);
    // fn 返非 Promise：同闭、值透传（链式 .finally 形此处抛 TypeError）
    await expect(
      guard.run(() => {
        expect(guard.inHookDispatch()).toBe(true);
        return 'value';
      }),
    ).resolves.toBe('value');
    expect(guard.inHookDispatch()).toBe(false);
    // fn 异步拒：同闭
    await expect(
      guard.run(async () => {
        expect(guard.inHookDispatch()).toBe(true);
        throw new Error('async reject');
      }),
    ).rejects.toThrow('async reject');
    expect(guard.inHookDispatch()).toBe(false);
  });
});

/* ---------------- 集成：钩子段内双入口拒 ---------------- */

describe('钩子派发段内 llm 双入口拒（LLM_CALL_IN_HOOK）', () => {
  it('notify 腿（session_start）：handler 内 await complete → BaseError 携码；派发收口后窗外归 false', async () => {
    const { guard, handle, dispatch, complete } = assembleWithGuard();
    let caught: unknown;
    handle.ctx.on('session_start', async () => {
      caught = await complete.complete({ messages: [{ role: 'user', content: 'x', timestamp: 1 }] }).catch((e) => e);
    });
    await dispatch.emit('session_start', {});
    expect(caught).toBeInstanceOf(BaseError);
    expect((caught as BaseError).code).toBe('LLM_CALL_IN_HOOK');
    expect(guard.inHookDispatch()).toBe(false); // 派发收口即闭窗
  });

  it('waterfall 腿（context_transform）：handler 内 await 流式 → 错误流携码', async () => {
    const { handle, dispatch, streamFn } = assembleWithGuard();
    let errorCode: string | undefined;
    handle.ctx.on('context_transform', async (messages, next) => {
      // ctx.on 宽型签名——此处 messages 即投影消息（waterfall 值链原样透传）
      const stream = await streamFn(
        { systemPrompt: 'sys', messages: messages as Message[] },
        { model: 'faux-guard/m1' },
      );
      errorCode = (await stream.result()).errorCode;
      return next(messages);
    });
    const out = await dispatch.waterfall('context_transform', [{ role: 'user', content: 'x', timestamp: 1 }]);
    expect(out).toHaveLength(1); // waterfall 语义不受执法影响——拒的是模型调用不是钩子结果
    expect(errorCode).toBe('LLM_CALL_IN_HOOK');
  });

  it('handler 抛异常路径守恒：finally 收口深度归零（开窗不因异常漏收）', async () => {
    const { guard, handle, dispatch } = assembleWithGuard();
    handle.ctx.on('session_start', () => {
      throw new Error('handler 炸了');
    });
    await dispatch.emit('session_start', {}).catch(() => undefined); // 钩子异常被派发面收口
    expect(guard.inHookDispatch()).toBe(false); // withCallbackWindow finally 兜底——异常路径 enter/exit 守恒
  });
});

/* ---------------- fire-and-forget：窗外合法面 ---------------- */

describe('fire-and-forget 窗外合法（起异步任务不等结果）', () => {
  it('handler 内 setTimeout 起 complete——宏任务在派发收口后窗外跑，正常完成（非 LLM_CALL_IN_HOOK）', async () => {
    const { handle, dispatch, faux, complete } = assembleWithGuard();
    faux.setResponses([
      () =>
        ({
          role: 'assistant',
          content: [{ type: 'text', text: 'ok' }],
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
          stopReason: 'stop',
          timestamp: 1,
        }) as never,
    ]);
    let settled: { ok: boolean; code?: string } | undefined;
    handle.ctx.on('session_start', () => {
      // 条款合法形（03 §3.4「Job / 子代理 / 定时器自理活」）：**宏任务**形——
      // 微任务形（queueMicrotask）不保证窗外：派发面内部任何 await 让出点
      // 都会先清微任务队列（派发 Promise 未收口、窗仍开）；宏任务必在微任务
      // 链清空后跑 = 派发已收口 = 窗外。
      setTimeout(() => {
        void complete
          .complete({ messages: [{ role: 'user', content: 'x', timestamp: 1 }] })
          .then(() => {
            settled = { ok: true };
          })
          .catch((e: unknown) => {
            settled = { ok: false, code: e instanceof BaseError ? e.code : 'unknown' };
          });
      }, 0);
    });
    await dispatch.emit('session_start', {});
    expect(settled).toBeUndefined(); // 宏任务未跑——handler 返回时确实没起没等
    // 排干宏任务（派发已收口 = 窗外）：调用正常完成证明执法未误伤合法面
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 0));
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 0));
    expect(settled).toEqual({ ok: true });
  });

  it('对照锁：handler 内直接 void complete（不等结果）仍拒——调用本身在 handler 同步段即窗内', async () => {
    const { handle, dispatch, complete } = assembleWithGuard();
    let settled: { ok: boolean; code?: string } | undefined;
    handle.ctx.on('session_start', () => {
      // 违例形：不等结果 ≠ 窗外——async 函数被调用的瞬间同步执行前置查，
      // 此刻仍在 withCallbackWindow 窗内 → 拒；「起」必须整体推迟（上例宏任务形）
      void complete
        .complete({ messages: [{ role: 'user', content: 'x', timestamp: 1 }] })
        .then(() => {
          settled = { ok: true };
        })
        .catch((e: unknown) => {
          settled = { ok: false, code: e instanceof BaseError ? e.code : 'unknown' };
        });
    });
    await dispatch.emit('session_start', {});
    expect(settled).toEqual({ ok: false, code: 'LLM_CALL_IN_HOOK' });
  });

  it('对照锁二：微任务形（queueMicrotask）不保证窗外——派发面 await 让出点即清微任务队列，窗仍开照拒', async () => {
    const { handle, dispatch, complete } = assembleWithGuard();
    let settled: { ok: boolean; code?: string } | undefined;
    handle.ctx.on('session_start', () => {
      // 窗界 = 派发 Promise 收口（03 §3.4 执法定形注）：queueMicrotask 排的
      // 微任务在派发面内部首个 await 让出点就跑——彼时派发未收口、深度 > 0，
      // 调用照拒。窗外的判据是「派发收口后」不是「handler 返回后」。
      queueMicrotask(() => {
        void complete
          .complete({ messages: [{ role: 'user', content: 'x', timestamp: 1 }] })
          .then(() => {
            settled = { ok: true };
          })
          .catch((e: unknown) => {
            settled = { ok: false, code: e instanceof BaseError ? e.code : 'unknown' };
          });
      });
    });
    await dispatch.emit('session_start', {});
    expect(settled).toEqual({ ok: false, code: 'LLM_CALL_IN_HOOK' });
  });
});

/* ---------------- 工具执行体分界 ---------------- */

describe('工具执行体不在执法面（enterHostCallback ≠ 钩子派发段）', () => {
  it('enterHostCallback 下 guard 不开窗——工具执行期模型调用不受限', () => {
    const { guard, handle } = assembleWithGuard();
    const restore = handle.enterHostCallback(); // 工具执行体走 loader 侧回调窗——不经 guard
    expect(guard.inHookDispatch()).toBe(false); // 只禁钩子段（03 §3.4）；工具段模型调用合法
    restore();
    expect(guard.inHookDispatch()).toBe(false);
  });
});

/* ---------------- 作用域 = 该次派发的异步语境（无调用链关系的续体窗外） ---------------- */

/** 宏任务级让出（定时器） */
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** 可释放闸——派发跨 await 在飞的形（handler 等闸；测试方择时放行） */
function gated(): { promise: Promise<void>; release: () => void } {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/** faux 正常应答（断言不落在生成文本上——只看拒与不拒） */
const okResponse = () => (): never =>
  ({
    role: 'assistant',
    content: [{ type: 'text', text: 'ok' }],
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
    stopReason: 'stop',
    timestamp: 1,
  }) as never;

const REQ: { messages: Message[] } = { messages: [{ role: 'user', content: 'x', timestamp: 1 }] };
const CTX: LlmContext = { systemPrompt: 'sys', messages: REQ.messages };
const MODEL = 'faux-guard/m1';

/** 模型调用结算（ok / 拒码） */
type Settled = { ok: true } | { ok: false; code: string };
const settle = (p: Promise<unknown>): Promise<Settled> =>
  p.then(
    () => ({ ok: true }) as const,
    (e: unknown) => ({ ok: false, code: e instanceof BaseError ? e.code : 'unknown' }) as const,
  );
const settleStream = (stream: AssistantStream): Promise<Settled> =>
  stream
    .result()
    .then((final) =>
      final.stopReason === 'error'
        ? ({ ok: false, code: final.errorCode ?? 'unknown' } as const)
        : ({ ok: true } as const),
    );

describe('作用域 = 该次派发的异步语境（窗不随进程开）', () => {
  it('(a) 派发 A 跨 await 在飞时，派发调用方帧上其后的无调用链续体调 complete 与 StreamFn 均不被拒', async () => {
    const { guard, handle, dispatch, faux, complete, streamFn } = assembleWithGuard();
    faux.setResponses([okResponse(), okResponse()]);
    const gate = gated();
    let aDone = false;
    handle.ctx.on('session_start', async () => {
      await gate.promise; // 派发 A 跨 await 在飞
      aDone = true;
    });
    expect(guard.inHookDispatch()).toBe(false); // 派发前：初值窗外
    const dispatchA = dispatch.emit('session_start', {}); // 不 await——A 已起跑、在飞
    // 无调用链续体须在派发起跑**之后**、从派发调用方帧上起（同时钉住形禁二的
    // 两种形——enterWith 把窗开在调用方帧上，此处即读窗内、调用即拒；形禁一
    // 〔省「在窗」旗〕由既有对照锁三与 (b) / (c) / (g) 钉——(b′) 不杀此形，
    // 收口前起跑的尾链两形同拒）：本帧与 A 的调用链没有关系
    expect(aDone).toBe(false);
    // complete 单发：不被拒
    expect(await settle(complete.complete(REQ))).toEqual({ ok: true });
    // StreamFn 流式：不被拒
    expect(await settleStream(await streamFn(CTX, { model: MODEL }))).toEqual({ ok: true });
    // 两次调用全程 A 仍在飞；调用方帧只读面直读窗外
    expect(aDone).toBe(false);
    expect(guard.inHookDispatch()).toBe(false);
    await Promise.resolve(); // 让出一拍微任务——A 仍在飞
    expect(aDone).toBe(false);
    expect(guard.inHookDispatch()).toBe(false);
    gate.release();
    await dispatchA;
    expect(aDone).toBe(true);
    expect(guard.inHookDispatch()).toBe(false);
  });

  it('(b) handler 内起 fire-and-forget 异步任务（首个 await 为宏任务），派发收口后其内模型调用合法', async () => {
    const { handle, dispatch, faux, complete, streamFn } = assembleWithGuard();
    faux.setResponses([okResponse(), okResponse()]);
    const settled: Array<{ leg: string } & Settled> = [];
    handle.ctx.on('session_start', () => {
      // 条款合法形：起异步任务不等结果——任务体首个 await 为宏任务（定时器），
      // 其后的模型调用落在派发收口后（「Job / 定时器自理活」的成立条件）
      void (async () => {
        await sleep(0);
        settled.push({ leg: 'complete', ...(await settle(complete.complete(REQ))) });
        settled.push({ leg: 'stream', ...(await settleStream(await streamFn(CTX, { model: MODEL }))) });
      })();
    });
    await dispatch.emit('session_start', {});
    expect(settled).toEqual([]); // handler 返回即收口——任务此刻未起跑
    await sleep(20);
    expect(settled).toEqual([
      { leg: 'complete', ok: true },
      { leg: 'stream', ok: true },
    ]);
  });

  it('(b′) handler 内起宏任务后仍 await I/O → 收口前起跑的尾链内模型调用仍拒', async () => {
    const { handle, dispatch, complete, streamFn } = assembleWithGuard();
    const gate = gated();
    const settled: Array<{ leg: string } & Settled> = [];
    handle.ctx.on('session_start', () => {
      void (async () => {
        await sleep(0);
        settled.push({ leg: 'complete', ...(await settle(complete.complete(REQ))) });
        settled.push({ leg: 'stream', ...(await settleStream(await streamFn(CTX, { model: MODEL }))) });
      })();
      return gate.promise; // 起宏任务后仍 await：派发跨 await 未收口
    });
    const dispatchA = dispatch.emit('session_start', {});
    await sleep(20); // 尾链在派发收口前起跑
    // 调用链判据不以任务类型分：handler 调用链上起的宏任务在收口前起跑仍读窗内
    expect(settled).toEqual([
      { leg: 'complete', ok: false, code: 'LLM_CALL_IN_HOOK' },
      { leg: 'stream', ok: false, code: 'LLM_CALL_IN_HOOK' },
    ]);
    gate.release();
    await dispatchA;
  });

  it('(c) 嵌套派发强形：内层收口后外层仍在飞——外层调用链续体窗内（拒）、内层调用链尾链窗外（放）', async () => {
    const { handle, dispatch, faux, complete } = assembleWithGuard();
    faux.setResponses([okResponse()]);
    const gate = gated();
    const seen: string[] = [];
    // 内层派发（turn_start）：handler 起宏任务尾链——在内层收口后、外层仍在飞时起跑
    handle.ctx.on('turn_start', () => {
      setTimeout(async () => {
        const r = await settle(complete.complete(REQ));
        seen.push(`inner-tail:${r.ok ? 'ok' : r.code}`);
      }, 0);
    });
    // 外层派发（session_start）：handler 内嵌套发起内层派发并 await 其收口
    handle.ctx.on('session_start', async () => {
      await dispatch.emit('turn_start', {}); // 内层派发已收口
      const r = await settle(complete.complete(REQ));
      seen.push(`outer-after-inner:${r.ok ? 'ok' : r.code}`);
      await gate.promise; // 外层仍在飞——内层尾链此刻起跑
    });
    const outer = dispatch.emit('session_start', {});
    await sleep(20);
    // 嵌套时按最近一层未收口派发计：内层收口只闭内层窗——外层续体仍在外层窗内；
    // 内层调用链上的续体收口后窗外（不因外层未收口而读窗内）
    expect(seen).toEqual(['outer-after-inner:LLM_CALL_IN_HOOK', 'inner-tail:ok']);
    gate.release();
    await outer;
  });

  it('(g) handler 先起宏任务资源再同步抛 → 该资源内模型调用合法（旗已翻）', async () => {
    const { handle, dispatch, faux, complete, streamFn } = assembleWithGuard();
    faux.setResponses([okResponse(), okResponse()]);
    const settled: Array<{ leg: string } & Settled> = [];
    handle.ctx.on('session_start', () => {
      void (async () => {
        await sleep(0); // 先起的宏任务资源（语境随定时器继承）
        settled.push({ leg: 'complete', ...(await settle(complete.complete(REQ))) });
        settled.push({ leg: 'stream', ...(await settleStream(await streamFn(CTX, { model: MODEL }))) });
      })();
      throw new Error('handler 炸了'); // 再同步抛——run 的 fn 同步抛路径
    });
    await dispatch.emit('session_start', {}); // 钩子异常被派发面收口
    await sleep(20);
    // 语言级 try / finally 形：同步抛同样翻旗；链式 .finally 形此处旗不翻、尾链永久读窗内
    expect(settled).toEqual([
      { leg: 'complete', ok: true },
      { leg: 'stream', ok: true },
    ]);
  });
});
