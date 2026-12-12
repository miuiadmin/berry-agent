/**
 * host — 零报形回溯例外回归锁（批 C·②——05 §2.1「真值供笔定形注」2026-12-05 批注
 * 【批 C·②】+ 主控裁定注 + 冷读补充注；上下文自动压缩修复）。
 *
 * 锁面：末条 assistant/message 为 `stopReason ∈ {error, aborted}` 且在窗全和为 0
 * （零报形失败——「本轮没有测到」而非「上一形态的真值」）时回溯最近一条在窗全和
 * 大于 0 的真值笔；**不得越过最近一条 `compaction/surface`**（遮蔽生效的事实位——
 * 压前真值不再是下界）；界后无真值 = 无真值不猜；携真值的 length 终值不属回溯形。
 * 修前：末条零计量一律 `{}`——「报过一次超限、自救未成之后判阈跌入估算路并对中文
 * 低估约 2.3 倍而判 below」的静默形。
 *
 * 合成日志单元面（lastUsageFactOf 消费面只有 events()/sessionId 两成员）+ 真事件形
 * （ConversationDriver + scripted StreamFn——锁落账事件的真实形状）。
 */
import { describe, expect, it } from 'vitest';
import type {
  AssistantMessage,
  AssistantStream,
  AssistantStreamEvent,
  Message,
  StreamFn,
  Usage,
} from '../contracts/index.js';
import { isStandardMessage } from '../contracts/index.js';
import { EventDispatch, Scope } from '../context/index.js';
import { ConversationDriver } from '../conversation/index.js';
import type { ConversationDriverOptions } from '../conversation/types.js';
import { SessionLog } from '../session/index.js';
import { lastUsageFactOf } from './conversation-stack.js';

/** 合成日志（lastUsageFactOf 消费面只有 events()/sessionId 两成员——单元替身） */
function logOf(events: unknown[]): SessionLog {
  return { sessionId: 's-unit', events: () => events } as unknown as SessionLog;
}

/** 零用量（四桶全 0） */
const ZERO = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** 合成 assistant/message 事件（指定终值与用量；usage 缺席 = 不带键） */
function msg(stopReason: string, usage?: Record<string, number>): { type: string; data: unknown } {
  return { type: 'assistant/message', data: { content: [], stopReason, ...(usage !== undefined ? { usage } : {}) } };
}

/** 上一形态的真值笔（input 5K + cacheRead 90K——缓存命中形） */
const EARLIER = { input: 5_000, output: 1, cacheRead: 90_000, cacheWrite: 0 };

/** 遮蔽指令事件（compaction/surface——回溯界的事实位；data/surfaceOp 形状不在本面射程） */
const SURFACE = {
  type: 'compaction/surface',
  data: { summarySeq: 9 },
  surfaceOp: { op: 'replace', start: 2, end: 8 },
};

describe('lastUsageFactOf 零报形回溯例外（批 C·②——05 §2.1「真值供笔定形注」）', () => {
  it('末条 error 零计量 + 前条真值 → 回溯携带前条（四桶同笔）（修前红：{}）', () => {
    const fact = lastUsageFactOf(
      logOf([msg('stop', EARLIER), { type: 'user/message', data: { content: 'q' } }, msg('error', ZERO)]),
    );
    expect(fact.usage).toEqual(EARLIER); // 修前红锚：末条零计量一律 {}
  });

  it('末条 aborted 零计量同属「本轮没有测到」——同律回溯（冷读补充注 S3）', () => {
    expect(lastUsageFactOf(logOf([msg('stop', EARLIER), msg('aborted', ZERO)])).usage).toEqual(EARLIER);
    // aborted 携真值 = 本轮实测（非回溯形）——取自身
    expect(lastUsageFactOf(logOf([msg('stop', EARLIER), msg('aborted', { input: 7, output: 0 })])).usage).toEqual({
      input: 7,
      output: 0,
    });
  });

  it('连续零报形跳过——倒扫至最近一条全和大于 0（两条正值取近者）', () => {
    const newer = { input: 70_000, output: 0 };
    expect(
      lastUsageFactOf(logOf([msg('stop', EARLIER), msg('stop', newer), msg('error', ZERO), msg('aborted', ZERO)]))
        .usage,
    ).toEqual(newer);
  });

  it('界：不得越过最近一条 compaction/surface——界后只有零报形即无真值不猜（界前真值不取）', () => {
    // [真值 95K] → surface（压缩成功、上下文已缩小）→ [error 零计量]：压前 95K 不是下界
    const fact = lastUsageFactOf(
      logOf([msg('stop', EARLIER), SURFACE, { type: 'user/message', data: {} }, msg('error', ZERO)]),
    );
    expect(fact).toEqual({}); // 修前亦 {}——刻画锁（防回溯实现越过界）
    // 界后另有正值：取界后那条（界前的更新值不干扰「最近」语义）
    const afterSurface = { input: 12_000, output: 3 };
    expect(
      lastUsageFactOf(
        logOf([msg('stop', { input: 999_999, output: 0 }), SURFACE, msg('stop', afterSurface), msg('error', ZERO)]),
      ).usage,
    ).toEqual(afterSurface);
  });

  it('只有 compaction/surface 设界：compaction/end 四终因与 compaction/start、llm/retry 都不是界', () => {
    const others = [
      { type: 'compaction/start', data: { reason: 'threshold' } },
      { type: 'compaction/end', data: { reason: 'failed', error: '摘要通道失败' } },
      { type: 'compaction/end', data: { reason: 'aborted' } },
      { type: 'compaction/end', data: { reason: 'vetoed' } },
      { type: 'llm/retry', data: { attempt: 1, phase: 'exhausted', reason: 'overflow' } },
    ];
    for (const other of others) {
      expect(lastUsageFactOf(logOf([msg('stop', EARLIER), other, msg('error', ZERO)])).usage, other.type).toEqual(
        EARLIER,
      );
    }
  });

  it('携真值的 length 终值不属回溯形——它本身就是本轮实测（取自身）；携真值的 error 终值同取自身', () => {
    expect(lastUsageFactOf(logOf([msg('stop', EARLIER), msg('length', { input: 130_000, output: 0 })])).usage).toEqual({
      input: 130_000,
      output: 0,
    });
    expect(lastUsageFactOf(logOf([msg('stop', EARLIER), msg('error', { input: 3, output: 0 })])).usage).toEqual({
      input: 3,
      output: 0,
    });
  });

  it('零计量的非 error/aborted 终值仍不回溯（「末条不回溯律」维持——上一轮读数不是本轮真值；含 length：甲 F2）', () => {
    // length 同列（甲 F2——05 §2.1「末条零计量/坏形 = 无真值不猜」+ 冷读补充注 S3〔例外域 = {error, aborted}〕
    // +「携真值的 length 终值不属回溯形」三句合读：零计量的 length = {}，不入回溯例外）
    for (const stopReason of ['stop', 'toolUse', 'length']) {
      expect(lastUsageFactOf(logOf([msg('stop', EARLIER), msg(stopReason, ZERO)])).usage, stopReason).toBeUndefined();
    }
    // usage 缺席：error 终值 = 零报形（回溯）；stop 终值 = 坏形无真值不猜（维持）
    expect(lastUsageFactOf(logOf([msg('stop', EARLIER), msg('error')])).usage).toEqual(EARLIER);
    expect(lastUsageFactOf(logOf([msg('stop', EARLIER), msg('stop')])).usage).toBeUndefined();
  });

  it('回溯途中零报形笔自身的坏桶不入笔；全程无正值 / 空日志 / 只有零报形 → 无真值', () => {
    expect(lastUsageFactOf(logOf([]))).toEqual({});
    expect(lastUsageFactOf(logOf([msg('error', ZERO), msg('aborted', ZERO)])).usage).toBeUndefined();
    expect(lastUsageFactOf(logOf([{ type: 'user/message', data: {} }])).usage).toBeUndefined();
  });
});

/* ---------------- 真事件形（ConversationDriver + scripted StreamFn——锁落账事件的真实形状） ---------------- */

/** assistant 终值构造 */
function assistant(partial: Partial<AssistantMessage>): AssistantMessage {
  return {
    role: 'assistant',
    content: [],
    usage: { ...ZERO, totalTokens: 0 } as Usage,
    stopReason: 'stop',
    timestamp: 0,
    ...partial,
  } as AssistantMessage;
}

/** 单次流（start → delta → done/error） */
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

/** scripted StreamFn：第 i 次调用产 scripts[i] 终值 */
function scriptedStreamFn(scripts: AssistantMessage[]): StreamFn {
  let i = 0;
  return (): AssistantStream => {
    const final = scripts[i];
    i += 1;
    if (!final) throw new Error('脚本耗尽');
    return makeStream(final);
  };
}

describe('真事件形：run 落账的 assistant/message 事件驱动 lastUsageFactOf（零报形回溯）', () => {
  function makeDriver(scripts: AssistantMessage[]): ConversationDriver {
    return new ConversationDriver({
      session: new SessionLog({ sessionId: 's-backtrack' }),
      scope: Scope.createRoot(),
      dispatch: new EventDispatch(),
      streamFn: scriptedStreamFn(scripts),
      convertToLlm: (m) => (isStandardMessage(m) ? (m as Message) : null),
      model: 'test/model',
      systemPrompt: 'sys',
      onEvent: () => undefined,
      retry: { enabled: true, maxRetries: 0, baseDelayMs: 1 },
    } as ConversationDriverOptions);
  }

  it('第一轮 stop（input 95K）→ 第二轮 error（零用量）→ 供笔回溯携 95K（修前红：{}）', async () => {
    const driver = makeDriver([
      assistant({ content: [{ type: 'text', text: 'ok' }], usage: { ...ZERO, input: 95_000, totalTokens: 95_000 } }),
      assistant({ stopReason: 'error', errorMessage: '上游拒绝' }),
    ]);
    await driver.submit('第一轮');
    await driver.submit('第二轮');
    const events = driver.session.events();
    // 形状自证：末条 assistant/message 是 error 终值（驱动落账的 stopReason 在 data 位）
    const last = [...events].reverse().find((event) => event.type === 'assistant/message')!;
    expect((last.data as { stopReason?: string }).stopReason).toBe('error');
    // 驱动落账的 usage 四桶全在位（零桶照带——缺桶才不落键）；②1 批同步携采用笔 seq（anchorSeq）供算锚后边际
    expect(lastUsageFactOf(driver.session).usage).toEqual({
      input: 95_000,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      anchorSeq: 3,
    });
  });

  it('对照：末轮 stop 携真值 → 取末轮自身（不回溯）', async () => {
    const driver = makeDriver([
      assistant({ content: [{ type: 'text', text: 'ok' }], usage: { ...ZERO, input: 95_000, totalTokens: 95_000 } }),
      assistant({ content: [{ type: 'text', text: 'ok' }], usage: { ...ZERO, input: 40_000, totalTokens: 40_000 } }),
    ]);
    await driver.submit('第一轮');
    await driver.submit('第二轮');
    expect(lastUsageFactOf(driver.session).usage).toEqual({
      input: 40_000,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      anchorSeq: 7,
    });
  });
});
