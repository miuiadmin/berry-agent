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
import type { SessionLog } from '../session/index.js';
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
  it('conversation-stack 装配位：classifyError 注入 = classifyErrorWithWindowOf(失败消息, 会话当前模型, contextWindowOfModel, maxTokensOfModel)（修前红：`classifyError,` 直通行在场）', () => {
    const source = readFileSync(new URL('./conversation-stack.ts', import.meta.url), 'utf8');
    // 空白容忍（prettier 折行不破锁）：装配位恰一处携四实参的闭包调用（窗口 + 模型输出上限双供源）
    const injected = source.match(
      /classifyErrorWithWindowOf\(\s*message,\s*sessionModel \?\? resolveSessionModelOrBaseline\(session\),\s*contextWindowOfModel,\s*maxTokensOfModel,?\s*\)/g,
    );
    expect(injected).toHaveLength(1);
    // 直通行退役（独占一行的 `classifyError,` 注入形不再出现）
    expect(/\n {4,}classifyError,\n/.test(source)).toBe(false); //（import 成员行缩进 2 格不入判）
  });

  it('classifyErrorWithWindowOf 四参透传：按失败消息实录模型取 maxTokensOfModel 并经 25% 护栏区分上下文压力与宽松截断', () => {
    const msg = (input: number, output: number): AssistantMessage => ({
      role: 'assistant',
      content: [{ type: 'text', text: '半截' }],
      usage: { input, output, cacheRead: 0, cacheWrite: 0, totalTokens: input + output },
      stopReason: 'length',
      provider: 'p',
      model: 'm1',
      timestamp: 1,
    });
    const winOf = () => 128_000;
    const outOf = (spec: string) => (spec === 'p/m1' ? 32_768 : undefined);
    // 124K / 128K 逼近满载且输出 2K < effectiveFloor 32K → overflow
    expect(classifyErrorWithWindowOf(msg(124_000, 2_000), 'fallback/m', winOf, outOf)).toBe('overflow');
    // 40K / 128K 上下文尚宽松 → non-retryable（交由自动续写而非压缩）
    expect(classifyErrorWithWindowOf(msg(40_000, 2_000), 'fallback/m', winOf, outOf)).toBe('non-retryable');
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
    // 撑大探针提示使目录窗 n ≥ 12_000（过 ②1 窗口护栏且足以容纳 500+ 字合规摘要后正常续入）
    const PROMPT = `窗口探针 ${'context window overflow probe '.repeat(1_800)}`;
    const n = await probeInputTokens(PROMPT);
    expect(n).toBeGreaterThanOrEqual(12_000);
    const { faux, rt, stack } = rigReal(n);
    const face = stack.compactionSlots.bindForPlugin({ pluginId: 'sum-overflow', inLoadWindow: () => true });
    face.setConfig({ thresholdRatio: 2, tailKeep: 2, cooldownMs: 60_000 }); // 溢出落账推进冷却锚——终态结算不再重复触发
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
        (summary.content as Array<{ type: string; text: string }>)[0]!.text = [
          '1. 任务概述：溢出自救摘要——整理当前会话的任务背景、核心目标与上下文边界，便于续入轮次无缝承接并保持语义完整。',
          '2. 关键决策：维持 length 零输出判桶触发溢出自救并同步落账四件，随后由驱动重播种续入完成。',
          '3. 未竟事项：核对投影已换入溢出自救摘要、预热首轮保留且被遮中段已从模型可见面移除。',
          '4. 工具与文件痕迹：已检查会话日志、错误判桶闭包、溢出压缩通道与驱动续入重试编排路径。',
          '5. 下一步建议：继续执行后续断言与门禁检查，确保溢出自救全链回归锁完整通过且零漂移。',
          '附注：本测试摘要正文严格遵循五段结构与最小长度下限要求，逐字保留关键上下文要点、路径标识与验证目标，避免冗余复述历史原文，确保连续压缩后语义连贯且满足质量闸校验。补充核对记录：上下文触发双条件公式组、输出预留扣减、窗口护栏、摘要四拒质量闸、连续失败指数冷却及强制截断最旧轮次降级路均按既定规范保持一致性，本夹具正文满足五段结构与最小字符下限要求。扩展校验记录：上述五段结构覆盖任务背景、关键决策、未竟事项、工具与文件痕迹以及下一步行动建议，全文长度稳定高于过短拒阈值五百字符且远低于产物两倍预算防线，可用于全真装配链路稳定回归验证。',
        ].join('\n');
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
    // 撑大探针提示使目录窗 n ≥ 12_000（过 ②1 窗口护栏，使第 4 轮结算正常触发阈值压缩）
    const PROMPT = `窗口探针 ${'context window overflow probe '.repeat(1_800)}`;
    const n = await probeInputTokens(PROMPT);
    expect(n).toBeGreaterThanOrEqual(12_000);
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
      return { text: `暂存摘要：${'摘要正文细节记录。'.repeat(65)}` };
    });
    const session = stack.openStartupSession();
    const log = session.driver.session;
    for (let i = 1; i <= 3; i++) {
      faux.setResponses([() => fauxMessage('stop')]);
      expect(await stack.submitText(session.sessionId, `预热第${i}轮`)).toMatchObject({ status: 'completed' });
    }
    face.setConfig({ thresholdRatio: 0.000001, triggerFloorRatio: 0.000001, cooldownMs: 60_000, tailKeep: 2 }); // 第 4 轮结算触发阈值压缩（②1 批同放宽下限）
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

/* ---------------- 宿主装配位：压缩服务装配选项 contextWindowOf 的栈级注入（生效窗口取源三路；码面冷读清偿乙 R3） ---------------- */

describe('宿主装配位：生效窗口取值器 contextWindowOf 的栈级注入——溢出路取末条响应实录模型的窗、缺席回落会话现模型；手动路与供笔缺席的阈值路取会话现模型的窗；供笔携窗优先于缝', () => {
  /**
   * 锁面（05 §2.1 装配四件行尾批注〔批 E 对端〕——装配缝增生效窗口取源
   * `contextWindowOf(log, path)`，宿主注入栈级 `contextWindowOfModel`）：
   *  - 溢出路 = 末条响应实录模型（assistant/message 的 provider / model 实录位）的窗口；
   *    实录位缺席回落会话现模型；
   *  - 阈值路供笔缺席 / 手动路 = 会话现模型的窗口（与实录位无关）；
   *  - 供笔携窗（handleRunSettled 入参 usage.contextWindow / 顶层 contextWindow）优先于缝。
   * 观测面 = 真压缩服务（不注入替身）的行为读数：阈值路读 `compaction/start` 的
   * `effectiveWindow`；手动路 / 溢出路读降级序判据预算随窗的可观测位——warn
   * `[COMPACTION_MATERIAL_DEGRADED]` 的有无（预算 = min(配置 materialBudgetTokens，
   * UNION_BUDGET_RATIO × 生效窗口)）：64K 窗 → 38.4K < 可压并集 → 级①降级、
   * 200K 窗 → 取配置 64K ≥ 可压并集 → 零降级。修前（宿主不注入取值器）：服务侧
   * 回落配置槽静态窗 200K——阈值路读 200K、64K 窗下的降级全部消失。
   */
  const WINDOW_A = 64_000; // 会话现模型 m1 的目录窗
  const WINDOW_B = 200_000; // 模型 m2 的目录窗（末条响应实录模型）
  const MODEL_A = 'faux-win/m1';
  /** 末条响应实录位（模型 m2——目录窗 WINDOW_B） */
  const RECORD_B = { provider: 'faux-win', model: 'm2' } as const;
  const DEGRADE_TAG = '[COMPACTION_MATERIAL_DEGRADED]';
  const GIANT_RESULT_HAN = 18_000; // 单条工具结果汉字数（≈ 54KB——低于 60KiB 事件帽，预算刀不裁）

  function fauxMessage(text: string): PiAssistantMessage {
    return {
      role: 'assistant',
      content: [{ type: 'text', text }],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
      stopReason: 'stop',
      timestamp: 1,
    } as unknown as PiAssistantMessage;
  }

  /** 组栈（memory 运行时；真压缩服务；目录声明双模型窗；warn 行入列表） */
  function rig(): {
    faux: ReturnType<typeof fauxProvider>;
    stack: ConversationStack;
    warns: string[];
    shutdown: () => Promise<void>;
  } {
    const warns: string[] = [];
    const faux = fauxProvider({
      provider: 'faux-win',
      models: [
        { id: 'm1', contextWindow: WINDOW_A },
        { id: 'm2', contextWindow: WINDOW_B },
      ],
    });
    const rt = createHostRuntime({ memory: true });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: MODEL_A,
      env: {},
      warn: (message) => warns.push(message),
    });
    // tailKeep 4：末两轮小问答留区；冷却 0——多会话各自独立，本例只放宽冷却
    stack.compactionSlots
      .bindForPlugin({ pluginId: 'win-probe', inLoadWindow: () => true })
      .setConfig({ tailKeep: 4, cooldownMs: 0 });
    return { faux, stack, warns, shutdown: () => rt.shutdown() };
  }

  /** 小问答一轮（真驱动布局：user/message → turn/start → assistant/message → turn/end → llm/usage；末位 assistant 可携 provider / model 实录位） */
  function qaTurn(log: SessionLog, label: string, record?: { provider: string; model: string }): void {
    log.append('user/message', { content: `任务 ${label}`, source: 'user' });
    log.append('turn/start', {});
    log.append('assistant/message', {
      content: [{ type: 'text', text: `回答 ${label}` }],
      stopReason: 'stop',
      ...(record !== undefined ? record : {}),
    });
    log.append('turn/end', { reason: 'completed' });
    log.append('llm/usage', {
      callId: `usage:${log.events().length}`,
      model: 'seed/m1',
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      priority: 'foreground',
    });
  }

  /** 巨轮（单 turn 单元）：tool/call ×4 → tool/result ×4 各 GIANT_RESULT_HAN 汉字——并集 ≈ 43K token（真不可切：首单元自身超 38.4K 预算 → 照入） */
  function giantToolTurn(log: SessionLog): void {
    log.append('user/message', { content: '请读取四份长文件', source: 'user' });
    log.append('turn/start', {});
    log.append('assistant/message', { content: [{ type: 'text', text: '开始读取' }], stopReason: 'toolUse' });
    for (let k = 1; k <= 4; k++) {
      log.append('tool/call', {
        toolCallId: `call-giant-${k}`,
        name: 'read',
        arguments: JSON.stringify({ path: `/tmp/giant-${k}.ts` }),
      });
    }
    for (let k = 1; k <= 4; k++) {
      log.append('tool/result', {
        toolCallId: `call-giant-${k}`,
        content: `结果 ${k}。${'果'.repeat(GIANT_RESULT_HAN)}`,
      });
    }
    log.append('assistant/message', { content: [{ type: 'text', text: '读取完毕' }], stopReason: 'stop' });
    log.append('turn/end', { reason: 'completed' });
    log.append('llm/usage', {
      callId: `usage:${log.events().length}`,
      model: 'seed/m1',
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      priority: 'foreground',
    });
  }

  /**
   * 夹具：小问答 t1（head 保护首个完整 turn）→ 巨轮 → 小问答 t2..t5（tailKeep 4 兜末两轮）；
   * 可压并集 = 巨轮 + t2 + t3 ≈ 43.5K token，落在 (0.6 × 64K, 64K]——64K 窗下必超降级序判据
   * 预算 38.4K、200K 窗下预算取配置 64K 必不超（两读可辨）。lastRecord 在场 = 末位 assistant
   * 携实录位（末条响应实录模型）；缺席 = 末位 assistant 无 provider / model。
   */
  function fixtureLog(stack: ConversationStack, lastRecord?: { provider: string; model: string }): SessionLog {
    const session = stack.openStartupSession();
    const log = session.driver.session;
    qaTurn(log, 't1');
    giantToolTurn(log);
    qaTurn(log, 't2');
    qaTurn(log, 't3');
    qaTurn(log, 't4');
    qaTurn(log, 't5', lastRecord);
    return log;
  }

  /** 降级序 warn 行（按调用路过滤——行形 `stage=<档位> reason=<调用路>（…`） */
  const degradesOf = (warns: readonly string[], reason: string): string[] =>
    warns.filter((message) => message.startsWith(DEGRADE_TAG) && message.includes(`reason=${reason}（`));

  /** 事件载荷读笔（宽形） */
  const dataOf = (event: { data: unknown }): Record<string, unknown> => event.data as Record<string, unknown>;

  /** 摘要脚本法（通道走 faux——每次压缩前排一条；满足 ②1 五段标题 + ≥500 字质量闸） */
  const scriptSummary = (faux: ReturnType<typeof fauxProvider>): void => {
    const validSummaryText = [
      '1. 任务概述：摘要——整理当前会话的任务背景、核心目标与边界条件，便于验证窗口取值器注入行为。',
      '2. 关键决策：维持 contextWindowOf 三路取源规则，阈值路供笔优先、溢出路取实录模型、手动路取现模型。',
      '3. 未竟事项：核对 64K 窗与 200K 窗下的素材降级告警差异及 compaction/start 生效窗口落账值。',
      '4. 工具与文件痕迹：已检查会话日志、模型目录点查闭包与压缩服务装配选项，确认单向依赖不变。',
      '5. 下一步建议：继续执行余下分支断言并复核全仓门禁检查，确保改动干净可追溯且符合工程纪律。',
      '附注：本测试摘要正文严格遵循五段结构与最小长度下限要求，逐字保留关键上下文要点、路径标识与验证目标，避免冗余复述历史原文，确保连续压缩后语义连贯且满足质量闸校验。补充核对记录：上下文触发双条件公式组、输出预留扣减、窗口护栏、摘要四拒质量闸、连续失败指数冷却及强制截断最旧轮次降级路均按既定规范保持一致性，本夹具正文满足五段结构与最小字符下限要求。扩展校验记录：上述五段结构覆盖任务背景、关键决策、未竟事项、工具与文件痕迹以及下一步行动建议，全文长度稳定高于过短拒阈值五百字符且远低于产物两倍预算防线，可用于全真装配链路稳定回归验证。',
    ].join('\n');
    faux.setResponses([() => fauxMessage(validSummaryText)]);
  };

  /**
   * 一例一栈（开机会话策略 = cwd 归一根取最新会话续接——同栈二次 openStartupSession
   * 复用同一日志；各子形须各占独立日志，故每例自组一栈、收场 shutdown）
   */
  async function withRig(body: (r: ReturnType<typeof rig>) => Promise<void>): Promise<void> {
    const r = rig();
    try {
      await body(r);
    } finally {
      await r.shutdown();
    }
  }

  it('阈值路供笔缺席（handleRunSettled 不携真值 / 窗）→ 缝被咨询 → 取会话现模型 m1 的窗 64K（start.effectiveWindow；判据预算 38.4K < 并集 → 级①降级）', () =>
    withRig(async (r) => {
      const log = fixtureLog(r.stack);
      scriptSummary(r.faux);
      r.stack.compaction.handleRunSettled({ log });
      await r.stack.compaction.drain();
      const start = log.events().find((event) => event.type === 'compaction/start');
      expect(start?.data).toMatchObject({ reason: 'threshold', basis: 'estimate', effectiveWindow: WINDOW_A });
      expect(degradesOf(r.warns, 'threshold')).toHaveLength(1);
    }));

  it('阈值路供笔携窗 128K → 取供笔值（供笔优先于缝——异于目录窗 64K 与配置槽静态窗 200K）', () =>
    withRig(async (r) => {
      const log = fixtureLog(r.stack);
      scriptSummary(r.faux);
      r.stack.compaction.handleRunSettled({ log, usage: { input: 100_000, contextWindow: 128_000 } });
      await r.stack.compaction.drain();
      const start = log.events().find((event) => event.type === 'compaction/start');
      expect(start?.data).toMatchObject({
        reason: 'threshold',
        basis: 'usage',
        estTokens: 100_000,
        effectiveWindow: 128_000,
      });
    }));

  it('手动路 compactNow → 取会话现模型 m1 的窗 64K（末条响应实录位 = m2 亦不取）：并集预算 38.4K 下巨轮照入、超判据预算 → 级①降级', () =>
    withRig(async (r) => {
      const log = fixtureLog(r.stack, RECORD_B);
      scriptSummary(r.faux);
      expect(await r.stack.compaction.compactNow(log)).toBe('compacted');
      const start = log.events().find((event) => event.type === 'compaction/start');
      expect(start?.data).toMatchObject({ reason: 'manual' });
      expect(degradesOf(r.warns, 'manual')).toHaveLength(1);
    }));

  it('溢出路 compactForOverflow → 末条响应实录位 = m2 取 m2 的窗 200K（判据预算取配置 64K ≥ 并集 → 零降级）', () =>
    withRig(async (r) => {
      const log = fixtureLog(r.stack, RECORD_B);
      scriptSummary(r.faux);
      expect(await r.stack.compaction.compactForOverflow(log)).toBe('compacted');
      expect(
        log.events().some((event) => event.type === 'compaction/start' && dataOf(event).reason === 'overflow'),
      ).toBe(true);
      expect(degradesOf(r.warns, 'overflow')).toHaveLength(0);
    }));

  it('溢出路 compactForOverflow → 实录位缺席回落会话现模型 m1 的窗 64K（判据预算 38.4K < 并集 → 级①降级）', () =>
    withRig(async (r) => {
      const log = fixtureLog(r.stack);
      scriptSummary(r.faux);
      expect(await r.stack.compaction.compactForOverflow(log)).toBe('compacted');
      expect(degradesOf(r.warns, 'overflow')).toHaveLength(1);
    }));
});
