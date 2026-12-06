/**
 * host — 静默溢出观测位回归锁（04 §2「run 终态恰三值」2026-12-05 主控裁定注 ① +
 * 主控补充注；上下文自动压缩修复批 C）。
 *
 * 锁面：宿主侧在 onRunSettled 供笔位判一次——末条 assistant `stopReason = 'stop'` 且
 * `usage.input + cacheRead` 大于生效窗口（与判桶携窗同一取窗位：失败消息实录位 ??
 * 会话当前模型，经栈级目录点查闭包）→ 落一条 warn，**每会话一次**；只观测、不进
 * 溢出腿、终态语义零动（修前：该形落在 stop → completed 映射上，码面从未触发过
 * 自救也无任何痕迹——「只挂账不追」的观测先行件）。
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';
import { describe, expect, it } from 'vitest';
import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';
import { fauxProvider } from '../llm/index.js';
import type { SessionLog } from '../session/index.js';
import {
  createConversationStack,
  isSilentOverflow,
  lastAssistantRecordOf,
  SILENT_OVERFLOW_WARN_TAG,
  type ConversationStack,
} from './conversation-stack.js';
import { createHostRuntime } from './runtime.js';

/** 合成日志（读笔消费面只有 events()/sessionId 两成员——单元替身） */
function logOf(events: unknown[]): SessionLog {
  return { sessionId: 's-unit', events: () => events } as unknown as SessionLog;
}

const msg = (data: Record<string, unknown>): { type: string; data: unknown } => ({
  type: 'assistant/message',
  data: { content: [], ...data },
});

/** 临时目录族（统一清） */
const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('isSilentOverflow（静默溢出判据——上游 Case 2 同式：stop 且 input + cacheRead 大于窗）', () => {
  it('stop + input+cacheRead 大于窗 → true；等于窗不判（严格大于）；length / error / aborted 终值不判', () => {
    expect(isSilentOverflow({ stopReason: 'stop', usage: { input: 5_000, cacheRead: 123_001 } }, 128_000)).toBe(true);
    expect(isSilentOverflow({ stopReason: 'stop', usage: { input: 128_000, cacheRead: 0 } }, 128_000)).toBe(false);
    for (const stopReason of ['length', 'error', 'aborted']) {
      expect(isSilentOverflow({ stopReason, usage: { input: 200_000, cacheRead: 0 } }, 128_000), stopReason).toBe(
        false,
      );
    }
  });

  it('坏形不判不炸：usage 缺席 / 桶非数 / 坏窗（0 / 负 / 非有限）→ false', () => {
    expect(isSilentOverflow({ stopReason: 'stop' }, 128_000)).toBe(false);
    expect(isSilentOverflow({ stopReason: 'stop', usage: { input: 'x', cacheRead: null } }, 128_000)).toBe(false);
    expect(isSilentOverflow({ stopReason: 'stop', usage: { input: Number.NaN, cacheRead: 1 } }, 128_000)).toBe(false);
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(isSilentOverflow({ stopReason: 'stop', usage: { input: 999_999, cacheRead: 0 } }, bad), String(bad)).toBe(
        false,
      );
    }
  });
});

describe('lastAssistantRecordOf（观测位读笔——日志末条 assistant/message 事件的实录）', () => {
  it('取末条 assistant/message 的 stopReason / usage / provider / model；无 assistant 事件 → undefined（回溯前的「末条」本体——零报形回溯例外不涉）', () => {
    const record = lastAssistantRecordOf(
      logOf([
        msg({ stopReason: 'stop', usage: { input: 1 }, provider: 'p', model: 'm-a' }),
        { type: 'user/message', data: {} },
        msg({ stopReason: 'error', usage: { input: 0 }, provider: 'p', model: 'm-b' }),
        { type: 'turn/end', data: { reason: 'error' } },
      ]),
    );
    expect(record).toEqual({ stopReason: 'error', usage: { input: 0 }, provider: 'p', model: 'm-b' });
    expect(lastAssistantRecordOf(logOf([{ type: 'user/message', data: {} }]))).toBeUndefined();
  });
});

/* ---------------- 全链：经真栈（faux 实报输入探针定窗） ---------------- */

describe('全链：静默溢出观测位——末条 stop 且 input+cacheRead 大于生效窗口 → warn 每会话一次；只观测不动终态', () => {
  /** faux 脚本消息（faux 自算 usage 覆写） */
  const okMessage = (): PiAssistantMessage =>
    ({
      role: 'assistant',
      content: [{ type: 'text', text: 'ok' }],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
      stopReason: 'stop',
      timestamp: 1,
    }) as unknown as PiAssistantMessage;

  /** 组栈（memory 运行时；warn 收集面注入） */
  function rig(
    window: number,
    turns: number,
  ): {
    stack: ConversationStack;
    warns: string[];
    shutdown: () => Promise<void>;
  } {
    const warns: string[] = [];
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1', contextWindow: window }] });
    const rt = createHostRuntime({ memory: true });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      warn: (message) => warns.push(message),
      compaction: {
        handleRunSettled: () => undefined,
        compactForOverflow: async () => 'nothing',
        compactNow: async () => 'failed' as const,
        drain: async () => undefined,
      },
    });
    faux.setResponses(Array.from({ length: turns }, () => okMessage));
    return { stack, warns, shutdown: () => rt.shutdown() };
  }

  it('窗小于 faux 实报输入：同会话两 run 恰一条 warn（每会话一次——点名会话、标签、模型与计量）；另一会话各一条；run 终态 completed、零 llm/retry；窗充足零 warn', async () => {
    const PROMPT = '窗口探针';
    // 探针 rig：大窗跑一轮读 faux 实报输入 N
    const probe = rig(128_000, 1);
    const probeSession = probe.stack.openStartupSession();
    await probe.stack.submitText(probeSession.sessionId, PROMPT);
    const probeData = [...probeSession.driver.session.events()]
      .reverse()
      .find((event) => event.type === 'assistant/message')!.data as { usage: { input: number } };
    const n = probeData.usage.input;
    expect(n).toBeGreaterThan(1);
    expect(probe.warns.filter((line) => line.includes(SILENT_OVERFLOW_WARN_TAG))).toEqual([]); // 大窗零命中
    await probe.shutdown();

    // 窗明显低于实报输入（取 N 的一半）：input > 窗 → 静默溢出；同会话两 run 只一条。
    // （不取 N − 1：第二会话用异 cwd——环境披露段随工作区路径长短变化，两 cwd 的实报输入
    // 不等，N − 1 对其中一方可能不再构成超窗）
    const tightWindow = Math.max(1, Math.floor(n / 2));
    const tight = rig(tightWindow, 3); // 会话 A 两 run + 会话 B 一 run（响应数须齐——耗尽即 error 终值、不属观测形）
    const sessionA = tight.stack.openStartupSession();
    const first = await tight.stack.submitText(sessionA.sessionId, PROMPT);
    const second = await tight.stack.submitText(sessionA.sessionId, PROMPT);
    expect(first).toMatchObject({ status: 'completed' }); // 终态语义零动（stop → completed 映射维持）
    expect(second).toMatchObject({ status: 'completed' });
    expect(sessionA.driver.session.events().filter((event) => event.type === 'llm/retry')).toEqual([]); // 不进溢出腿
    const hitsA = tight.warns.filter((line) => line.includes(SILENT_OVERFLOW_WARN_TAG));
    expect(hitsA).toHaveLength(1); // 每会话一次
    expect(hitsA[0]).toContain(sessionA.sessionId);
    expect(hitsA[0]).toContain('faux-stack/m1'); // 取窗模型键 = 实录位全形
    expect(hitsA[0]).toContain(String(tightWindow)); // 生效窗口
    // 另一会话：各一条——须是**真第二会话**（乙 F1：同 cwd 二次调用被 openStartupSessionFor
    // 「按 cwd 归一根取最新人面会话，有则 open」复用成同一会话，原断言数的是同一行）：
    // 异 cwd 的临时目录打开，并断言会话 id 不同
    const otherWs = mkdtempSync(join(tmpdir(), 'silent-overflow-ws-'));
    dirs.push(otherWs);
    const sessionB = tight.stack.openStartupSession(otherWs);
    expect(sessionB.sessionId).not.toBe(sessionA.sessionId);
    const receiptB = await tight.stack.submitText(sessionB.sessionId, PROMPT);
    expect(receiptB).toMatchObject({ status: 'completed' }); // 真 run 且 stop 终值（非队列耗尽的 error 形）
    const hitsB = tight.warns.filter(
      (line) => line.includes(SILENT_OVERFLOW_WARN_TAG) && line.includes(sessionB.sessionId),
    );
    expect(hitsB).toHaveLength(1);
    await tight.shutdown();
  });

  it('词法锁：观测位挂在 onRunSettled 供笔位、与 lastUsageFactOf 同一钩子；每会话一次的标册随 retire 清账', () => {
    const source = readFileSync(new URL('./conversation-stack.ts', import.meta.url), 'utf8');
    expect(source.split('observeSilentOverflow(event.sessionId, driver.session);').length - 1).toBe(1);
    expect(source.split('silentOverflowWarned.delete(sessionId);').length - 1).toBe(1);
    // 标签字面量守 07 §4.4 查四机器面（warn 串避开禁替裸词——check-vocab 实扫）
    expect(SILENT_OVERFLOW_WARN_TAG).toMatch(/^\[[A-Z_]+\]$/);
  });
});
