/**
 * host — 判桶携窗装配闭包回归锁（批 C·③——04 §3.5 批注【批 C·③】⑴「判桶位携窗」+
 * 主控补充注 ①；上下文自动压缩修复）。
 *
 * 锁面：驱动注入的 classifyError 自「直通」改闭包——携栈级目录点查闭包取到的窗口；
 * 取窗模型键 = 失败消息自带的 provider/model 实录位（run 内换档或钩子换档后同 run
 * 再失败时与会话当前模型取值器可分叉），任一缺席回落会话当前模型取值器；驱动侧
 * 注入签名不变（携窗在装配闭包内完成）。修前：装配位 `classifyError,` 直通——
 * 静默溢出 / length 零输出两路结构性关闭。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';
import type { AssistantMessage, ErrorBucket } from '../contracts/index.js';
import type { SessionEvent } from '../contracts/index.js';
import { fauxProvider } from '../llm/index.js';
import { classifyErrorWithWindowOf, createConversationStack, type ConversationStack } from './conversation-stack.js';
import { createHostRuntime } from './runtime.js';

/** 组装指定终值的 assistant 消息（携 provider/model 实录位可选） */
function messageOf(partial: Partial<AssistantMessage>): AssistantMessage {
  return {
    role: 'assistant',
    content: [],
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
    stopReason: 'stop',
    timestamp: 1,
    ...partial,
  } as AssistantMessage;
}

/** 记录型取窗闭包：按模型键回窗口并记录被问到的键 */
function windowProbe(windows: Record<string, number>): {
  of: (model: string) => number;
  asked: string[];
} {
  const asked: string[] = [];
  return {
    asked,
    of: (model) => {
      asked.push(model);
      return windows[model] ?? 1_000_000; // 未登记键回大窗（= 两路不触发）
    },
  };
}

describe('classifyErrorWithWindowOf（判桶携窗闭包本体——批 C·③）', () => {
  it('携窗后 length 零输出形判 overflow（修前红：闭包不存在 / 直通不携窗 → non-retryable）；窗大则不判', () => {
    const filled = messageOf({
      stopReason: 'length',
      provider: 'gw',
      model: 'm1',
      usage: { input: 126_720, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 126_720 }, // 128K × 0.99——截断填满形
    });
    const probe = windowProbe({ 'gw/m1': 128_000 });
    expect(classifyErrorWithWindowOf(filled, 'session/current', probe.of)).toBe('overflow');
    expect(probe.asked).toEqual(['gw/m1']); // 取窗键 = 失败消息实录位（非会话当前模型）
    const big = windowProbe({ 'gw/m1': 1_000_000 });
    expect(classifyErrorWithWindowOf(filled, 'session/current', big.of)).toBe('non-retryable');
  });

  it('静默溢出形同经闭包携窗判 overflow（stop + input+cacheRead 大于窗）', () => {
    const silent = messageOf({
      stopReason: 'stop',
      provider: 'gw',
      model: 'm1',
      usage: { input: 5, output: 0, cacheRead: 128_000, cacheWrite: 0, totalTokens: 128_005 },
    });
    expect(classifyErrorWithWindowOf(silent, 'session/current', windowProbe({ 'gw/m1': 128_000 }).of)).toBe('overflow');
  });

  it('实录位缺席回落会话当前模型：provider / model 任一缺席或空串 → 取窗键 = fallback（半形不拼）', () => {
    const filled = messageOf({
      stopReason: 'length',
      usage: { input: 99, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 99 }, // 100 窗 × 0.99 = 99——恰判
    });
    for (const partial of [
      { provider: undefined, model: undefined },
      { provider: 'gw', model: undefined },
      { provider: undefined, model: 'm1' },
      { provider: 'gw', model: '' },
      { provider: '', model: 'm1' },
    ]) {
      const probe = windowProbe({ 'session/current': 100, 'gw/m1': 1_000_000 });
      const bucket = classifyErrorWithWindowOf({ ...filled, ...partial }, 'session/current', probe.of);
      expect(bucket, JSON.stringify(partial)).toBe('overflow'); // 回落键的窗 100 → 判
      expect(probe.asked, JSON.stringify(partial)).toEqual(['session/current']);
    }
  });

  it('实录位半形不拼：只有 model 无 provider 时不以裸 model 查窗（裸键查不到会静默走大窗）', () => {
    const filled = messageOf({
      stopReason: 'length',
      model: 'm1',
      usage: { input: 99, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 99 },
    });
    const probe = windowProbe({ 'session/current': 100, m1: 1_000_000 });
    expect(classifyErrorWithWindowOf(filled, 'session/current', probe.of)).toBe('overflow');
    expect(probe.asked).toEqual(['session/current']);
  });

  it('文案正则路不依赖窗：显式报错在任意窗下判 overflow；宿主合成码仍码优先（闭包不改判定序）', () => {
    const explicit = messageOf({
      stopReason: 'error',
      errorMessage: 'prompt is too long: 213462 tokens > 200000 maximum',
    });
    expect(classifyErrorWithWindowOf(explicit, 'x/y', windowProbe({}).of)).toBe('overflow');
    const inflight = messageOf({
      stopReason: 'error',
      errorCode: 'LLM_INFLIGHT_LIMIT',
      errorMessage: 'prompt is too long',
    });
    const bucket: ErrorBucket = classifyErrorWithWindowOf(inflight, 'x/y', windowProbe({ 'x/y': 1 }).of);
    expect(bucket).toBe('transient'); // ① 码优先先于 ② 溢出位——判定序零改
  });
});

describe('装配位词法锁：驱动注入自直通改携窗闭包、驱动侧签名不变', () => {
  it('conversation-stack 装配位：classifyError 注入 = classifyErrorWithWindowOf(失败消息, 会话当前模型, contextWindowOfModel)（修前红：`classifyError,` 直通行在场）', () => {
    const source = readFileSync(new URL('./conversation-stack.ts', import.meta.url), 'utf8');
    // 空白容忍（prettier 折行不破锁）：装配位恰一处携三实参的闭包调用
    const injected = source.match(
      /classifyErrorWithWindowOf\(\s*message,\s*sessionModel \?\? resolveSessionModelOrBaseline\(session\),\s*contextWindowOfModel,?\s*\)/g,
    );
    expect(injected).toHaveLength(1);
    // 直通行退役（独占一行的 `classifyError,` 注入形不再出现）
    expect(/\n {4,}classifyError,\n/.test(source)).toBe(false); //（import 成员行缩进 2 格不入判）
  });

  it('驱动侧注入签名不变（04 §3.5 批注——「下消费通路段的驱动侧注入签名不变」）', () => {
    const source = readFileSync(new URL('../conversation/types.ts', import.meta.url), 'utf8');
    expect(source.split('readonly classifyError?: (message: AssistantMessage) => ErrorBucket;').length - 1).toBe(1);
  });
});

/* ---------------- 全链：目录窗口 → 装配闭包 → length 终值判桶 → 溢出腿（批 C·③ 判桶携窗 + length 进判桶两件合证） ---------------- */

describe('全链：模型目录窗口经装配闭包进判桶——length 零输出形走溢出腿（faux 实报输入 ≥ 窗 × 0.99）', () => {
  /** faux 脚本消息（pi-ai 面形状——faux 自算 usage 覆写；length 形空内容 = output 0） */
  function fauxMessage(stopReason: 'stop' | 'length'): PiAssistantMessage {
    return {
      role: 'assistant',
      content: stopReason === 'stop' ? [{ type: 'text', text: 'ok' }] : [],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
      stopReason,
      timestamp: 1,
    } as unknown as PiAssistantMessage;
  }

  /** 组栈（memory 运行时——纯对话 run；compaction 计量服务替身记录溢出腿调用） */
  function rigWindow(
    window: number,
    responses: PiAssistantMessage[],
  ): {
    stack: ConversationStack;
    overflowCalls: number[];
    shutdown: () => Promise<void>;
  } {
    const overflowCalls: number[] = [];
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1', contextWindow: window }] });
    const rt = createHostRuntime({ memory: true });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      compaction: {
        handleRunSettled: () => undefined,
        compactForOverflow: async () => {
          overflowCalls.push(1);
          return 'nothing';
        },
        compactNow: async () => 'failed' as const,
        drain: async () => undefined,
      },
    });
    faux.setResponses(responses.map((message) => () => message));
    return { stack, overflowCalls, shutdown: () => rt.shutdown() };
  }

  it('窗 = faux 实报输入（length 且 output 0）→ 判 overflow → 溢出腿被调恰一次 + llm/retry{exhausted, reason:overflow}；窗充足时同终值零溢出腿（对照）', async () => {
    const PROMPT = '窗口探针';
    // 探针 rig：大窗下跑一轮 stop，读 faux 实报的输入 token 数 N（估算是确定性的——同提示同值）
    const probe = rigWindow(128_000, [fauxMessage('stop')]);
    const probeSession = probe.stack.openStartupSession();
    await probe.stack.submitText(probeSession.sessionId, PROMPT);
    const probeEvents = probeSession.driver.session.events();
    const probeUsage = [...probeEvents].reverse().find((event) => event.type === 'assistant/message')!.data as {
      usage: { input: number };
    };
    const n = probeUsage.usage.input;
    expect(n).toBeGreaterThan(0);
    await probe.shutdown();

    // 窗恰 = N：length 零输出形 input(N) ≥ N × 0.99 → overflow（装配闭包按实录位取窗：faux 消息带 provider/model）
    const tight = rigWindow(n, [fauxMessage('length')]);
    const tightSession = tight.stack.openStartupSession();
    const receipt = await tight.stack.submitText(tightSession.sessionId, PROMPT);
    expect(receipt).toMatchObject({ status: 'failed', stopReason: 'length' });
    expect(tight.overflowCalls).toHaveLength(1); // 溢出腿被调（nothing → exhausted）
    const retries = tightSession.driver.session.events().filter((event) => event.type === 'llm/retry');
    expect(retries.map((event) => (event.data as { phase: string }).phase)).toEqual(['scheduled', 'exhausted']);
    expect(retries[1]!.data).toMatchObject({ phase: 'exhausted', reason: 'overflow' });
    await tight.shutdown();

    // 对照：窗充足（N + 100）时同一 length 终值不判溢出——零溢出腿、零 llm/retry
    const roomy = rigWindow(n + 100, [fauxMessage('length')]);
    const roomySession = roomy.stack.openStartupSession();
    const roomyReceipt = await roomy.stack.submitText(roomySession.sessionId, PROMPT);
    expect(roomyReceipt).toMatchObject({ status: 'failed', stopReason: 'length' });
    expect(roomy.overflowCalls).toEqual([]);
    expect(roomySession.driver.session.events().filter((event) => event.type === 'llm/retry')).toEqual([]);
    await roomy.shutdown();
  });
});

/* ---------------- 全链（真压缩服务 × 落账静默期律）：length 溢出腿的四件即时落账 + 入口先兑现暂存件（rebase 到 dd6f808 后补锁） ---------------- */

describe('全链（真压缩服务 + 落账静默期律）：length 零输出形走溢出腿——自救四件即时落账续入；入口先兑现暂存件（零摘要调用）', () => {
  /** faux 脚本消息（faux 自算 usage 覆写；length 形空内容 = output 0） */
  function fauxMessage(stopReason: 'stop' | 'length'): PiAssistantMessage {
    return {
      role: 'assistant',
      content: stopReason === 'stop' ? [{ type: 'text', text: 'ok' }] : [],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
      stopReason,
      timestamp: 1,
    } as unknown as PiAssistantMessage;
  }

  /** 轮询等待（5s 上限——失败即抛，不悬挂） */
  async function until(predicate: () => boolean, label: string): Promise<void> {
    const deadline = Date.now() + 5_000;
    while (!predicate()) {
      if (Date.now() > deadline) throw new Error(`等待超时：${label}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  /** 组栈（memory 运行时；**不注入 compaction 替身** = 真 createCompactionService——落账静默期律在效；摘要走插件席位） */
  function rigReal(window: number): {
    faux: ReturnType<typeof fauxProvider>;
    rt: ReturnType<typeof createHostRuntime>;
    stack: ConversationStack;
  } {
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1', contextWindow: window }] });
    const rt = createHostRuntime({ memory: true });
    const stack = createConversationStack({ runtime: rt, providers: [faux.provider], model: 'faux-stack/m1', env: {} });
    return { faux, rt, stack };
  }

  /** 探针：大窗跑一轮 stop，读 faux 实报的输入 token 数（估算是确定性的——同提示同值） */
  async function probeInputTokens(prompt: string): Promise<number> {
    const { faux, rt, stack } = rigReal(128_000);
    const session = stack.openStartupSession();
    faux.setResponses([() => fauxMessage('stop')]);
    await stack.submitText(session.sessionId, prompt);
    const data = [...session.driver.session.events()].reverse().find((event) => event.type === 'assistant/message')!
      .data as { usage: { input: number } };
    await rt.shutdown();
    return data.usage.input;
  }

  const dataOf = (event: { data: unknown }): Record<string, unknown> => event.data as Record<string, unknown>;
  const typesOf = (events: readonly { type: string }[]): string[] => events.map((event) => event.type);

  /** 溢出腿编舞断言（两形共用）：retry 载体 → 四件同步落账块 → 续入 resume 头；全程零 exhausted */
  function expectOverflowChoreography(
    events: readonly SessionEvent<unknown>[],
    startReason: 'overflow' | 'threshold',
  ): void {
    const carriers = events.filter((event) => event.type === 'llm/retry');
    expect(carriers.map((event) => dataOf(event).phase)).toEqual(['scheduled']);
    expect(dataOf(carriers[0]!)).toMatchObject({ phase: 'scheduled', reason: 'overflow' });
    const carrierSeq = carriers[0]!.seq;
    const starts = events.filter((event) => event.type === 'compaction/start');
    expect(starts).toHaveLength(1); // 恰一个压缩块（冷却锚随兑现 / 落账推进——终态结算不再触发）
    const startIdx = events.indexOf(starts[0]!);
    expect(starts[0]!.seq).toBeGreaterThan(carrierSeq); // 压缩块在 retry 载体之后
    expect(dataOf(starts[0]!)).toMatchObject({ reason: startReason, willRetry: startReason === 'threshold' });
    expect(typesOf(events.slice(startIdx, startIdx + 4))).toEqual([
      'compaction/start',
      'user/message',
      'compaction/surface',
      'compaction/end',
    ]);
    expect(dataOf(events[startIdx + 1]!)).toMatchObject({ source: 'compaction' });
    expect(dataOf(events[startIdx + 3]!)).toMatchObject({ reason: 'completed' });
    expect(events.filter((event) => event.type === 'compaction/end').map((event) => dataOf(event).reason)).toEqual([
      'completed',
    ]);
    // 续入请求在压缩块之后（resume 头）——重播种读到已落账的遮蔽
    const resume = events.slice(startIdx + 4).find((event) => event.type === 'request/header');
    expect(resume).toBeDefined();
    expect(dataOf(resume!)).toMatchObject({ reason: 'resume' });
  }

  it('无暂存件：length 终值判 overflow → 溢出腿自救四件同步落账（溢出不暂存——驱动在自身结算序内调用）→ 续入 completed；摘要恰一次', async () => {
    const PROMPT = '窗口探针';
    const n = await probeInputTokens(PROMPT);
    const { faux, rt, stack } = rigReal(n);
    const face = stack.compactionSlots.bindForPlugin({ pluginId: 'sum-overflow', inLoadWindow: () => true });
    face.setConfig({ thresholdRatio: 2, tailKeep: 2, cooldownMs: 0 }); // 阈值恒不触发——本例只走溢出腿
    // 溢出路的摘要 = 恒宿主缺省算法（LLM 通道——faux；两 seam「只作用阈值路」射程维持），故摘要调用经 faux 计数
    let summaryCalls = 0;
    const session = stack.openStartupSession();
    const log = session.driver.session;
    for (let i = 1; i <= 4; i++) {
      faux.setResponses([() => fauxMessage('stop')]);
      expect(await stack.submitText(session.sessionId, `预热第${i}轮`)).toMatchObject({ status: 'completed' });
    }
    // 请求序 = 溢出 run 首请求（length）→ 溢出腿摘要请求 → 续入请求
    faux.setResponses([
      () => fauxMessage('length'),
      () => {
        summaryCalls += 1;
        const summary = fauxMessage('stop');
        (summary.content as Array<{ type: string; text: string }>)[0]!.text = '溢出自救摘要';
        return summary;
      },
      () => fauxMessage('stop'),
    ]);
    const receipt = await stack.submitText(session.sessionId, PROMPT);
    expect(receipt).toMatchObject({ status: 'completed' }); // 自救成功续入
    await rt.shutdown(); // closer 序含 compaction-drain——排空后才断言
    expect(summaryCalls).toBe(1);
    expectOverflowChoreography(log.events(), 'overflow');
    // 投影：摘要入投影、被遮中段（预热第 2 轮）不在、head 保首个完整 turn
    const texts = JSON.stringify(log.projection());
    expect(texts).toContain('溢出自救摘要');
    expect(texts).not.toContain('预热第2轮');
    expect(texts).toContain('预热第1轮');
  });

  it('有暂存件：阈值压缩摘要期遇 length 溢出 run 在飞 → 暂存；溢出腿入口先兑现暂存件（零摘要调用）→ 续入 completed；兑现的压缩块（threshold）紧随 retry 载体', async () => {
    const PROMPT = '窗口探针';
    const n = await probeInputTokens(PROMPT);
    const { faux, rt, stack } = rigReal(n);
    const face = stack.compactionSlots.bindForPlugin({ pluginId: 'sum-parked', inLoadWindow: () => true });
    face.setConfig({ thresholdRatio: 2, tailKeep: 2, cooldownMs: 0 }); // 预热期不触发
    let release!: () => void;
    let summaryEntered = false; // 摘要已进入（有界等待的判据位——批 C 码面冷读首轮清偿：乙 N4）
    let summaryCalls = 0;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    face.registerSummarizer(async () => {
      summaryCalls += 1;
      summaryEntered = true;
      await gate;
      return { text: '暂存摘要' };
    });
    const session = stack.openStartupSession();
    const log = session.driver.session;
    for (let i = 1; i <= 3; i++) {
      faux.setResponses([() => fauxMessage('stop')]);
      expect(await stack.submitText(session.sessionId, `预热第${i}轮`)).toMatchObject({ status: 'completed' });
    }
    face.setConfig({ thresholdRatio: 0.000001, cooldownMs: 60_000, tailKeep: 2 }); // 第 4 轮结算触发阈值压缩（冷却长——只压这一次）
    faux.setResponses([() => fauxMessage('stop')]);
    expect(await stack.submitText(session.sessionId, '触发轮')).toMatchObject({ status: 'completed' });
    // 两处等待皆有界 + 闸门必释放（批 C 码面冷读首轮清偿：乙 N4）：修前形（length 不进判桶的
    // 半回退树）到不了 retry 载体——原写法把 release() 排在无界等待之后，闸门永不释放致 run
    // 悬挂、以 15s 用例超时收场；现等待失败即 until 的显式错误，catch 里放行闸门并让挂起
    // run 收场。（探针实证：driver + session 同回主线的半回退树里卡点更早——阈值路在
    // handleRunSettled 内即抛、摘要闸根本未被进入，故「摘要进入」的等待同样须有界）
    let pending: ReturnType<ConversationStack['submitText']> | undefined;
    try {
      await until(() => summaryEntered, '阈值压缩摘要进入（暂存前提：摘要期该会话有 run 在飞）');
      // 溢出 run 在摘要挂起期起跑：length 终值 → 判桶携窗判 overflow → 遮蔽失败尾（retry 载体）→ 溢出腿排队于摘要任务之后
      faux.setResponses([() => fauxMessage('length'), () => fauxMessage('stop')]);
      pending = stack.submitText(session.sessionId, PROMPT);
      await until(() => log.events().some((event) => event.type === 'llm/retry'), '溢出腿遮蔽载体落账');
    } catch (err) {
      release();
      await pending?.catch(() => undefined);
      throw err;
    }
    release(); // 摘要返回：该会话有在飞 run（溢出 run 在溢出腿内等待）→ 暂存；随后溢出任务入口 force 兑现
    expect(await pending).toMatchObject({ status: 'completed' }); // 兑现暂存件即达缩量——续入
    await rt.shutdown();
    expect(summaryCalls).toBe(1); // 仅暂存那一次——溢出腿入口兑现暂存件、零摘要调用
    expectOverflowChoreography(log.events(), 'threshold');
    const texts = JSON.stringify(log.projection());
    expect(texts).toContain('暂存摘要');
    expect(texts).not.toContain('预热第2轮');
  });
});
