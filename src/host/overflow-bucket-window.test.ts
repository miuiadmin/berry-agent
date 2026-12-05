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
import type { AssistantMessage, ErrorBucket } from '../contracts/index.js';
import { classifyErrorWithWindowOf } from './conversation-stack.js';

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
