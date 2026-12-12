/**
 * host/webui-bridge 组合根测试——`--port` webui 一次性开面装配桥（批 12f-2c）。
 *
 * 组合根全栈惯例：真 conversation 栈（真盘真库 + faux provider 走真实
 * streamFn）+ 真 webui 服务端（node:http 真监听）+ fetch 真请求——18a 通报
 * 「compat 互证归 host 装配批」本件兑现（桥真身经服务端全链，词面独立律
 * 结构兼容双向互证）。mock 只停在模型层。
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';

import { canonicalWorkspaceRoot } from '../context/index.js';
import { BaseError, isStandardMessage } from '../contracts/index.js';
import { MODE_PAIR_APPROVAL_POLICY, THINKING_LEVELS } from '../conversation/index.js';
import { fauxProvider } from '../llm/index.js';
import type { Provider } from '../llm/index.js';
import { sessionDisplayTitleOf } from '../persist/index.js';
import { deriveMessages } from '../session/index.js';
import { SANDBOX_MODES } from '../safety/index.js';
import { createSdkHttpFace } from '../../plugins/sdk/index.js';
import type { WebuiMessageItem, WebuiRouteDescriptor, WebuiRouteRegistrar } from '../../plugins/webui/index.js';

import { createConversationStack } from './conversation-stack.js';
import type { ConversationStack, ConversationStackOptions } from './conversation-stack.js';
import { createServeBridge } from './serve-entry.js';
import { renderSessionMarkdown } from './session-export.js';
import {
  SANDBOX_MODE_DETAILS,
  THINKING_LEVEL_DETAILS,
  sandboxModeReceipt,
  thinkingLevelReceipt,
} from './session-tier-copy.js';
import { createHostRuntime } from './runtime.js';
import type { HostRuntime } from './runtime.js';
import { mountWebuiOnFace, openWebuiFace } from './webui-bridge.js';
import type { WebuiExportSource, WebuiFaceMount, WebuiMountKit } from './webui-bridge.js';

/* ---------------- 测试基建 ---------------- */

/** 零用量 */
const NO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

/** faux 响应脚本件（'ok' 文本终态） */
function messageOf(text = 'ok'): PiAssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text }],
    usage: NO_USAGE,
    stopReason: 'stop',
    timestamp: 1,
  } as unknown as PiAssistantMessage;
}

/** 临时目录族 */
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

function rigDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
}

/** 真栈 + faux provider 速记（真盘真库） */
function rigStack(rt: HostRuntime, overrides: Partial<ConversationStackOptions> = {}) {
  const faux = fauxProvider({ provider: 'faux-webui', models: [{ id: 'm1' }] });
  const stack = createConversationStack({
    runtime: rt,
    providers: [faux.provider] as readonly Provider[],
    model: 'faux-webui/m1',
    env: {},
    ...overrides,
  });
  return { faux, stack };
}

/**
 * 装配根同构 webui kit（批 19e——openWebuiFace 挂载改走 kit 分档；测试
 * 自组真身闭包 = assembly webuiFaceMount 同构，件在场形全覆盖）
 */
function mountKitOf(stack: ConversationStack, exportSource?: WebuiExportSource, cwd?: string): WebuiMountKit {
  return {
    mountOnFace: (face, opts) =>
      mountWebuiOnFace({
        stack,
        face,
        ...(opts?.staticDir !== undefined ? { staticDir: opts.staticDir } : {}),
        ...(exportSource !== undefined ? { exportSource } : {}),
        ...(cwd !== undefined ? { cwd } : {}),
      }),
  };
}

/** 微任务推进（write-behind 落账等待） */
function tick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * 占位 TCP 端口（C4 开面失败形公共手法）：node:http 真监听 127.0.0.1 内核
 * 指派口并保持占用——对被测开面即确定性 EADDRINUSE 拒形（sdk/http.ts tcp
 * 绑定失败直上抛，无重试面）；调用方 finally 内 close 释放。
 */
async function occupyTcpPort(): Promise<{ port: number; close(): Promise<void> }> {
  const server: Server = createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr === null || typeof addr === 'string') {
        server.close();
        reject(new Error('address 非 TCP 形（占位端口基建异常）'));
        return;
      }
      resolve({ port: addr.port, close: () => new Promise<void>((r) => server.close(() => r())) });
    });
  });
}

/** 轮询至谓词真（有界；支持异步谓词——投影/HTTP 轮询） */
async function until(predicate: () => boolean | Promise<boolean>, budgetMs = 2000): Promise<void> {
  const start = Date.now();
  while (!(await predicate())) {
    if (Date.now() - start > budgetMs) throw new Error('轮询超时（装配序未达预期态）');
    await tick();
  }
}

/** 带鉴权 fetch（Bearer 桥——18a 通报「Bearer 与 cookie 桥并行受理」） */
async function apiFetch(
  port: number,
  token: string,
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...(init?.headers ?? {}) },
  });
  const text = await res.text();
  return { status: res.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
}

/**
 * 自铸最小 PNG（1x1 IHDR——魔数+长度+IHDR；CRC 不进判据零填占位）。
 * 与 intake/serve-entry 专测的私有 fixture 同款本地复制体例——本腿只需
 * store.write 落盘字节恒等回放，不涉受理链魔数核验。
 */
function attachPng1x1(): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  const chunk = Buffer.concat([Buffer.alloc(4), Buffer.from('IHDR', 'ascii'), ihdr]);
  chunk.writeUInt32BE(13, 0);
  return Buffer.concat([signature, chunk]);
}

/** SSE 帧形（kind + payload 投影——判帧只看这两位；message_end 的 role 嵌 message 内） */
interface SseFrame {
  readonly kind: string;
  readonly payload?: {
    readonly type?: string;
    readonly role?: string;
    readonly message?: { readonly role?: string };
    readonly status?: string;
  };
}

/** /v1/events 帧形（SDK 线协议帧——判帧只看 kind/sessionId/event 三位） */
interface V1Frame {
  readonly kind: string;
  readonly sessionId?: string;
  readonly event?: { readonly type?: string };
}

/** SSE 后台泵读取腿（Bearer 开流；next 顺序取帧——ping 注释行天然跳过；abort 收线） */
async function openSse(
  port: number,
  sessionId: string,
  token: string,
): Promise<{ next(): Promise<SseFrame | undefined>; abort(): void }> {
  const controller = new AbortController();
  const res = await fetch(`http://127.0.0.1:${port}/api/sessions/${sessionId}/events`, {
    headers: { authorization: `Bearer ${token}` },
    signal: controller.signal,
  });
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const queue: SseFrame[] = [];
  let wake: (() => void) | undefined;
  let buffer = '';
  let done = false;
  // 唤醒一次性（取走即清）：同 chunk 帧簇内若对每帧都调已 resolve 的
  // poll，僵尸 poll 会再 shift 一帧塞进死 promise——帧被逐个吞光（假超时）
  const nudge = (): void => {
    const w = wake;
    wake = undefined;
    w?.();
  };
  void (async (): Promise<void> => {
    try {
      for (;;) {
        const { value, done: finished } = await reader.read();
        if (finished) break;
        buffer += decoder.decode(value, { stream: true });
        for (;;) {
          const idx = buffer.indexOf('\n\n');
          if (idx === -1) break;
          const block = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const dataLine = block.split('\n').find((line) => line.startsWith('data: '));
          if (dataLine === undefined) continue; // ping 注释行
          queue.push(JSON.parse(dataLine.slice(6)) as SseFrame);
          nudge();
        }
      }
    } catch {
      // abort 收线——泵终止
    }
    done = true;
    nudge();
  })();
  return {
    // 单挂起消费者语义：超时先撤 wake 再 resolve——迟到的帧留在队内不被
    // 「已超时无人观察」的 pending 消费吞掉
    next: (timeoutMs = 500) =>
      new Promise((resolve) => {
        const timer = setTimeout(() => {
          wake = undefined;
          resolve(undefined);
        }, timeoutMs);
        const poll = () => {
          if (queue.length > 0) {
            clearTimeout(timer);
            wake = undefined;
            resolve(queue.shift());
            return;
          }
          if (done) {
            clearTimeout(timer);
            resolve(undefined);
            return;
          }
          wake = poll;
        };
        poll();
      }),
    abort: () => controller.abort(),
  };
}

/** 取帧至谓词真（有界——单消费者逐帧判，超时归 next 内部不吞帧） */
async function untilFrame(
  sse: { next(timeoutMs?: number): Promise<SseFrame | undefined> },
  predicate: (frame: SseFrame) => boolean,
  budgetMs = 2000,
): Promise<SseFrame> {
  const start = Date.now();
  for (;;) {
    if (Date.now() - start > budgetMs) throw new Error('SSE 取帧超时（信封未达）');
    const frame = await sse.next();
    if (frame !== undefined && predicate(frame)) return frame;
  }
}

/** /v1/events 取帧至谓词真（untilFrame 的 V1Frame 同款——SDK 线面帧形） */
async function untilV1Frame(
  sse: { next(timeoutMs?: number): Promise<V1Frame | undefined> },
  predicate: (frame: V1Frame) => boolean,
  budgetMs = 2000,
): Promise<V1Frame> {
  const start = Date.now();
  for (;;) {
    if (Date.now() - start > budgetMs) throw new Error('/v1/events 取帧超时（信封未达）');
    const frame = await sse.next();
    if (frame !== undefined && predicate(frame)) return frame;
  }
}

/**
 * /v1/events 直播流泵（SDK 线面——Bearer + 协议版本头；hello → entries →
 * replay-end 后入直播段；单消费者 next 语义与 openSse 同款——ping 注释行
 * 天然跳过、超时帧留队不吞）。
 */
async function openV1Events(
  port: number,
  sessionId: string,
  token: string,
): Promise<{ next(timeoutMs?: number): Promise<V1Frame | undefined>; abort(): void }> {
  const controller = new AbortController();
  const res = await fetch(`http://127.0.0.1:${port}/v1/events?sessionId=${encodeURIComponent(sessionId)}`, {
    headers: { authorization: `Bearer ${token}`, 'x-sdk-protocol': '1' },
    signal: controller.signal,
  });
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const queue: V1Frame[] = [];
  let wake: (() => void) | undefined;
  let buffer = '';
  let done = false;
  // 唤醒一次性（取走即清）：同 chunk 帧簇内僵尸 poll 不逐帧吞光队列（openSse 同注）
  const nudge = (): void => {
    const w = wake;
    wake = undefined;
    w?.();
  };
  void (async (): Promise<void> => {
    try {
      for (;;) {
        const { value, done: finished } = await reader.read();
        if (finished) break;
        buffer += decoder.decode(value, { stream: true });
        for (;;) {
          const idx = buffer.indexOf('\n\n');
          if (idx === -1) break;
          const block = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const dataLine = block.split('\n').find((line) => line.startsWith('data: '));
          if (dataLine === undefined) continue; // ping 注释行
          queue.push(JSON.parse(dataLine.slice(6)) as V1Frame);
          nudge();
        }
      }
    } catch {
      // abort 收线——泵终止
    }
    done = true;
    nudge();
  })();
  return {
    next: (timeoutMs = 500) =>
      new Promise((resolve) => {
        const timer = setTimeout(() => {
          wake = undefined;
          resolve(undefined);
        }, timeoutMs);
        const poll = () => {
          if (queue.length > 0) {
            clearTimeout(timer);
            wake = undefined;
            resolve(queue.shift());
            return;
          }
          if (done) {
            clearTimeout(timer);
            resolve(undefined);
            return;
          }
          wake = poll;
        };
        poll();
      }),
    abort: () => controller.abort(),
  };
}

/* ---------------- 桥单元（三窄面映射真身） ---------------- */

describe('openWebuiFace 桥单元', () => {
  it('createSession 开真驱动 + sessionStateOf 三档 + listSessions 映射形', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-bridge-data-') });
    const { stack } = rigStack(rt);
    const disclosed: string[] = [];
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0, // 实配端口
      mountKit: mountKitOf(stack),
      disclose: (line) => disclosed.push(line),
    });
    try {
      // createSession：真开驱动（零 I/O——行随首事件落库）
      const id = face.deps!.sessions.createSession();
      expect(stack.manager.isOpen(id)).toBe(true);
      // 三档：open（内存册）→ missing（未知 id）
      expect(face.deps!.sessions.sessionStateOf(id)).toBe('open');
      expect(face.deps!.sessions.sessionStateOf('不存在')).toBe('missing');
      // listSessions：新建未落库不在持久册（零 I/O 承诺）——驱动落一事件后可见
      expect(face.deps!.sessions.listSessions().some((s) => s.id === id)).toBe(false);
      stack.driverOf(id)!.session.append('turn/start', {});
      await rt.persistence.flush();
      const row = face.deps!.sessions.listSessions().find((s) => s.id === id);
      expect(row).toBeDefined();
      expect(row!.title).toBeNull(); // 无标题 null（不造占位串）
      expect(row!.lastActivityAt).toBeGreaterThan(0);
      // closed 档：拆解后持久册仍见（已闭只读兜底判据；dispose 幂等——rt.shutdown
      // 的 manager closer 再跑无害）
      stack.manager.dispose();
      expect(face.deps!.sessions.sessionStateOf(id)).toBe('closed');
    } finally {
      await rt.shutdown(); // closer 内含 webui stop
    }
    // 披露两行：URL + token 一次性
    expect(disclosed.some((l) => l.includes('http://127.0.0.1:'))).toBe(true);
    expect(disclosed.some((l) => l.includes('仅此一次显示'))).toBe(true);
  });

  it('sessionStateOf 窗外已闭会话判 closed——>100 行 listSessions 截断窗反查修前红锁', async () => {
    // 修前红：sessionStateOf 原走 manager.list()（listSessions 默认 limit=100
    // 截断窗反查）——updated_at 落窗外（最旧）的已闭会话误判 'missing'，/api
    // 会话族六门连锁错档（closed 误报 not_found / SSE 误 404）。56eb53e
    // 「listSessions 反查反模式族」webui-bridge 漏网位清剿锁。
    const rt = createHostRuntime({ dataDir: rigDir('webui-bridge-win-') });
    const { stack } = rigStack(rt);
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      disclose: () => {},
    });
    try {
      // 目标行恒最旧：先落一行（含一事件使行落库），垫 5ms 后再落 101 行——
      // 后续 updated_at 严格更大，默认 100 行窗（updated_at DESC）必不含目标
      const target = rt.persistence.createSession({ origin: 'conversation' });
      target.append('turn/start', {});
      await rt.persistence.flush();
      await new Promise((resolve) => setTimeout(resolve, 5));
      for (let i = 0; i < 101; i++) {
        const log = rt.persistence.createSession({ origin: 'conversation' });
        log.append('turn/start', {});
      }
      await rt.persistence.flush();
      // 窗外实证（前置自检——不成立则本用例失去判力）
      expect(stack.manager.list().some((row) => row.id === target.sessionId)).toBe(false);
      // 目标从未 open（不在内存册）+ durable 行在场 = 已闭——修前误判 'missing'
      expect(face.deps!.sessions.sessionStateOf(target.sessionId)).toBe('closed');
    } finally {
      await rt.shutdown();
    }
  });

  it('listSessions title 净化（第五役 G6 双保险读位）：存量脏 title 剥逃逸/控制字节外发、归空退 null', async () => {
    // 双保险腿锁（与 serve-entry JSON 面同谱）：写路物化已源头净化，webui 读位
    // sanitizeTitleText 兜旧码/异源写落库的脏 title——读位简化回 row.title ?? null
    // （修前形）即无红拦截。seam：updateSessionTitle 同步裸写不净化 + manager.list
    // 经 persistence.listSessions 活读无缓存
    const rt = createHostRuntime({ dataDir: rigDir('webui-title-data-') });
    const { stack } = rigStack(rt);
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      disclose: () => undefined,
    });
    try {
      const id = face.deps!.sessions.createSession();
      // 行随首事件落库（createSession 零 I/O 承诺——先落行再 plant）
      stack.driverOf(id)!.session.append('turn/start', {});
      await rt.persistence.flush();
      // plant 脏 title（模拟旧码/异源写）：OSC 逃逸段 + NUL + 可见题文混排
      expect(rt.persistence.updateSessionTitle(id, '\x1b]0;evil\x07题\x00')).toBe(true);
      const dirty = face.deps!.sessions.listSessions().find((s) => s.id === id);
      expect(dirty).toBeDefined();
      expect(dirty!.title).toBe('题'); // OSC 逃逸 + NUL 剥除外发——可见题文保留
      // 净化归空（纯不可见形态：CSI 清屏段 + 零宽空格）：诚实退 null 不造占位
      expect(rt.persistence.updateSessionTitle(id, '\x1b[2J\u200b')).toBe(true);
      const emptied = face.deps!.sessions.listSessions().find((s) => s.id === id);
      expect(emptied).toBeDefined();
      expect(emptied!.title).toBeNull();
    } finally {
      await rt.shutdown();
    }
  });

  it('submitPrompt 全链 + fetchMessages 投影 + todoOf 两态', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-bridge-data-') });
    const { faux, stack } = rigStack(rt);
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      disclose: () => undefined,
    });
    try {
      const id = face.deps!.sessions.createSession();
      faux.setResponses([() => messageOf()]);
      // submitPrompt：fire-and-forget 受理（回执经信封——投影轮询达终态）
      const outcome = face.deps!.sessions.submitPrompt({ sessionId: id, content: '你好', messageId: 'm-1' });
      expect(outcome).toEqual({ sessionId: id });
      const projection = await face.deps!.read.fetchMessages(id);
      // 中途投影已含 user 消息；应答终态轮询投影（faux 全链毫秒级，有界）
      expect(projection.some((m) => m.role === 'user' && m.content === '你好')).toBe(true);
      await until(async () => (await face.deps!.read.fetchMessages(id)).some((m) => m.role === 'assistant'));
      const settled = await face.deps!.read.fetchMessages(id);
      expect(settled.some((m) => m.role === 'assistant')).toBe(true); // 全链达 faux 模型
      // todoOf：无 todo 事件 = 空表（fold 空事件得 []）；无驱动 = undefined
      expect(face.deps!.read.todoOf?.(id)).toEqual([]);
      expect(face.deps!.read.todoOf?.('不存在')).toBeUndefined();
      // interrupt 幂等（未知 id 静默）
      face.deps!.sessions.interruptSession(id);
      face.deps!.sessions.interruptSession('不存在');
    } finally {
      await rt.shutdown();
    }
  });

  it('submitPrompt 前置复检（挖掘 20 轮竞窗）：删除先落后受理 SESSION_NOT_FOUND fail-loud——不假成功', async () => {
    // 修前红：先决门（sessionStateOf）判 open 与桥受理之间的删除竞窗——
    // submitText 对未开会话返 undefined 被弃接，桥假成功回 {sessionId}
    // （用户输入无声蒸发）。修后：入口 isOpen 复检 fail-loud（setThinkingLevel
    // 姊妹守卫同码同文——server 窄 catch 折 404 not_found）
    const rt = createHostRuntime({ dataDir: rigDir('webui-bridge-race-') });
    const { stack } = rigStack(rt);
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      disclose: () => undefined,
    });
    try {
      const id = face.deps!.sessions.createSession();
      stack.driverOf(id)!.session.append('turn/start', {});
      await rt.persistence.flush();
      // 竞窗模拟：先决门判时仍 open（真值前提钉死），删除发生在判后——
      // 同会话 DELETE（六步编排直达）先落
      expect(face.deps!.sessions.sessionStateOf(id)).toBe('open');
      await expect(face.deps!.sessions.deleteSession!(id)).resolves.toEqual({ status: 'deleted' });
      expect(() =>
        face.deps!.sessions.submitPrompt({ sessionId: id, content: '竞窗提交', messageId: undefined }),
      ).toThrowError(/会话已结束/); // 修前红：不抛——假成功回 {sessionId}
    } finally {
      await rt.shutdown();
    }
  });

  it('deleteSession 桥真身 = manager 六步编排直达（单源一行——回执三态透传 + 已闭可删）', async () => {
    // 2026-10-07 会话删除编排批 webui 第三载体：sessions face 增可选键
    // deleteSession，真身 = stack.manager.deleteSession 直达（05 §2.5 定形
    // 注②六步编排单源全复用——桥零第二编排位）。修前红：键缺席 undefined
    // 调用 TypeError。
    const rt = createHostRuntime({ dataDir: rigDir('webui-bridge-del-') });
    const { stack } = rigStack(rt);
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      disclose: () => undefined,
    });
    try {
      const deleteSession = face.deps!.sessions.deleteSession;
      expect(deleteSession).toBeDefined();
      // open 会话：受理即删（物理三删后持久册缺席——sessionStateOf missing）
      const id = face.deps!.sessions.createSession();
      stack.driverOf(id)!.session.append('turn/start', {});
      await rt.persistence.flush();
      await expect(deleteSession!(id)).resolves.toEqual({ status: 'deleted' });
      expect(face.deps!.sessions.sessionStateOf(id)).toBe('missing');
      expect(stack.manager.list().some((row) => row.id === id)).toBe(false);
      // 幂等二删：再删同 id 诚实 missing 拒
      await expect(deleteSession!(id)).resolves.toEqual({ status: 'missing' });
      // 已闭会话可删（库行在、内存册不在——存储编排面射界，与 tiers 已闭
      // 一律 404 分立）
      const closed = rt.persistence.createSession({ origin: 'conversation' });
      closed.append('turn/start', {});
      await rt.persistence.flush();
      await expect(deleteSession!(closed.sessionId)).resolves.toEqual({ status: 'deleted' });
      expect(face.deps!.sessions.sessionStateOf(closed.sessionId)).toBe('missing');
    } finally {
      await rt.shutdown();
    }
  });

  it('卡② 双腿桥接：fetchMessages 应答逐项含 seq + tailSeqOf 活体/无驱动两档', async () => {
    // 03 §10.4 卡② 定谳版：腿① GET 读面换腿 projectionWithSeqOf（应答逐条
    // 带 seq）+ 腿② 信封取值 seam tailSeqOf（emit 时刻内存日志视图尾 seq）。
    // 修前红：fetchMessages 走 projectionOf 产物无 seq 字段（断言逐位相等红）；
    // deps 无 tailSeqOf 键（调用 TypeError 红）。
    const rt = createHostRuntime({ dataDir: rigDir('webui-bridge-seq-') });
    const { faux, stack } = rigStack(rt);
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      disclose: () => undefined,
    });
    try {
      const id = face.deps!.sessions.createSession();
      faux.setResponses([() => messageOf()]);
      face.deps!.sessions.submitPrompt({ sessionId: id, content: '双腿', messageId: undefined });
      await until(async () => (await face.deps!.read.fetchMessages(id)).some((m) => m.role === 'assistant'));
      // 腿①：应答逐项含 seq（与投影源 deriveMessages 产物 seq 逐位相等）
      const items = await face.deps!.read.fetchMessages(id);
      const events = stack.driverOf(id)!.session.events();
      const expected = deriveMessages(events);
      expect(items).toHaveLength(expected.length);
      expect(items.map((m) => m.seq)).toEqual(expected.map((m) => m.seq));
      // 腿② 活体档：取值 = emit 时刻内存日志视图尾 seq（append 先于扇出——
      // 空闲期现拉即当前日志长度 - 1）
      expect(face.deps!.tailSeqOf!(id)).toBe(events.length - 1);
      // 腿② 无驱动档：无驱动诚实 undefined（活体视图位——boot 期库读不在此）
      expect(face.deps!.tailSeqOf!('不存在')).toBeUndefined();
    } finally {
      await rt.shutdown();
    }
  });

  it('批 D·⑤ 桥侧 enrich：fetchMessages（投影读面）生效载体带 compactionSurfaceApplied=true、孤儿载体不带——与 TUI 重建路同一投影拉取腿（修前红：位缺席）', async () => {
    // 07 篇 §4.1 分隔行词条行尾 2026-12-05 批注主控裁定注：webui 走桥侧 enrich——投影读面
    // （建流 / 重连时的投影拉取）在消息帧上为生效载体附一位派生标记（线协议加法扩展）；
    // 真身 = 桥 fetchMessages 所调的投影拉取腿 projectionWithSeqOf（宿主内取集经 session
    // 公开面 effectiveSummarySeqsOf——桥与通道核零 session 触感）
    const rt = createHostRuntime({ dataDir: rigDir('webui-bridge-surface-') });
    const { faux, stack } = rigStack(rt);
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      disclose: () => undefined,
    });
    try {
      const id = face.deps!.sessions.createSession();
      const log = stack.driverOf(id)!.session;
      // 八轮对话直写日志 + 真压缩块（宿主通道 = faux 走真实 llm.complete 单发）+ 崩溃窗孤儿块
      for (let i = 1; i <= 8; i++) {
        log.append('turn/start', {});
        log.append('user/message', { content: `任务 ${i}`, source: 'user' });
        log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${i}` }] });
        log.append('turn/end', { reason: 'completed' });
      }
      const validSummaryText = [
        '1. 任务概述：整理当前 WebUI 会话的背景与核心目标，验证压缩后生效摘要载体的投影标记位。',
        '2. 关键决策：维持投影拉取腿单一真相源，生效载体由 compaction/surface 的 summarySeq 集派生标注。',
        '3. 未竟事项：继续核对崩溃窗孤儿摘要载体与普通消息均不带 compactionSurfaceApplied 标记位。',
        '4. 工具与文件痕迹：已检查会话日志、桥侧 fetchMessages 读面与有效摘要集合派生逻辑，确认接口一致。',
        '5. 下一步建议：完成全部断言验证后推进全仓门禁检查，确保改动干净可追溯且符合工程纪律。',
        '附注：本测试摘要正文严格遵循五段结构与最小长度下限要求，逐字保留关键上下文要点、路径标识与验证目标，避免冗余复述历史原文，确保连续压缩后语义连贯且满足质量闸校验。补充核对记录：所有接口契约、事件落账顺序、遮蔽区间边界与回归验证目标均已同步确认，后续执行可直接基于本摘要承接推进。附加核查清单：上下文触发双条件公式组、输出预留扣减、窗口护栏、摘要四拒质量闸（空拒与截断拒与过短拒与模板拒）、连续失败指数冷却与强制截断最旧轮次降级路均按既定规范保持完整一致性，确保本测试夹具正文稳健满足五段结构与最小字符下限要求且远低于两倍预算上限。',
      ].join('\n');
      faux.setResponses([() => messageOf(validSummaryText)]);
      await expect(stack.compaction.compactNow(log)).resolves.toBe('compacted');
      const summarySeq = (log.eventsOfType('compaction/surface')[0]!.data as { summarySeq: number }).summarySeq;
      log.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' });
      const orphanSeq = log.append('user/message', {
        content: '[COMPACTION-SUMMARY] 孤儿摘要',
        source: 'compaction',
      }).seq;
      const items = await face.deps!.read.fetchMessages(id);
      const isCarrier = (m: WebuiMessageItem): boolean =>
        isStandardMessage(m) && m.role === 'user' && m.source === 'compaction';
      const carriers = items.filter(isCarrier);
      expect(carriers).toHaveLength(2);
      expect(carriers.filter((m) => m.compactionSurfaceApplied === true).map((m) => m.seq)).toEqual([summarySeq]);
      expect(items.find((m) => m.seq === orphanSeq)).not.toHaveProperty('compactionSurfaceApplied');
      expect(items.filter((m) => !isCarrier(m)).every((m) => m.compactionSurfaceApplied === undefined)).toBe(true);
    } finally {
      await rt.shutdown();
    }
  });

  it('submitPrompt 幂等位（第六役转交 webui-face#2）：同 messageId 双发恰落一条 user 消息', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-bridge-data-') });
    const { faux, stack } = rigStack(rt);
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      disclose: () => undefined,
    });
    try {
      const id = face.deps!.sessions.createSession();
      // 三跑应答：首发 + 缺席键 + 陈旧字面量（幂等重收执与冲突拒不耗应答）
      faux.setResponses([() => messageOf(), () => messageOf(), () => messageOf()]);
      // 首发受理（SPA 携 UUID 形幂等键——03 §10.4 批 18a 定形块⑤ submit 体 messageId 选填位）
      face.deps!.sessions.submitPrompt({ sessionId: id, content: '重试同文', messageId: 'spa-uuid-1' });
      // 轮询至首笔 durable 可见（真重试形：响应丢失后重发——重发时首笔已在账）
      await until(async () => (await face.deps!.read.fetchMessages(id)).some((m) => m.role === 'user'));
      // 同 messageId 同内容再发（SPA 重试形）：受理即幂等回执不重跑
      const receipt = face.deps!.sessions.submitPrompt({ sessionId: id, content: '重试同文', messageId: 'spa-uuid-1' });
      expect(receipt).toEqual({ sessionId: id });
      // 同 messageId 异内容（调用方 bug 形）：fail-loud 拒收（admit 冲突档——判据族与 SDK 线同源）
      expect(() =>
        face.deps!.sessions.submitPrompt({ sessionId: id, content: '异内容', messageId: 'spa-uuid-1' }),
      ).toThrow('同键异内容');
      // 终态断言：恰一条 user 消息（修前双发各落一条 = 2 条——幂等位断裂）
      const settled = await face.deps!.read.fetchMessages(id);
      expect(settled.filter((m) => m.role === 'user')).toHaveLength(1);
      // 落账透传：durable user/message 载荷带 dedupeKey + 具名通道归因（channel: 前缀投影同视 user）
      const firstUser = stack
        .driverOf(id)!
        .session.events()
        .find((e) => e.type === 'user/message')!;
      expect((firstUser.data as { dedupeKey?: string }).dedupeKey).toBe('spa-uuid-1');
      expect((firstUser.data as { source?: string }).source).toBe('channel:webui');
      // messageId 缺席（undefined 透传——8572ccd 拍板收敛落地：件侧不补生成）：
      // 无幂等不落账（SDK 线同律）——durable 载荷不带 dedupeKey
      face.deps!.sessions.submitPrompt({ sessionId: id, content: '缺席键形', messageId: undefined });
      await until(() => {
        const events = stack.driverOf(id)!.session.events();
        return events.filter((e) => e.type === 'user/message').length >= 2;
      });
      const secondUser = stack
        .driverOf(id)!
        .session.events()
        .filter((e) => e.type === 'user/message')[1]!;
      expect((secondUser.data as { dedupeKey?: string }).dedupeKey).toBeUndefined();
      // 陈旧字面量 'webui-N'（旧客户端形）：形判别已退役——任何非空 messageId
      // 都是客户端自选幂等键，照常落账（修前形判别旁路 = 不落账，本断言即红）
      face.deps!.sessions.submitPrompt({ sessionId: id, content: '陈旧字面量形', messageId: 'webui-5' });
      await until(() => {
        const events = stack.driverOf(id)!.session.events();
        return events.filter((e) => e.type === 'user/message').length >= 3;
      });
      const thirdUser = stack
        .driverOf(id)!
        .session.events()
        .filter((e) => e.type === 'user/message')[2]!;
      expect((thirdUser.data as { dedupeKey?: string }).dedupeKey).toBe('webui-5');
    } finally {
      await rt.shutdown();
    }
  });

  it('submitPrompt 在飞窗幂等（十六役补扫 N2）：busy/steer 队列窗同 messageId 重发不双发入模型', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-bridge-inflight-') });
    const { faux, stack } = rigStack(rt);
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      disclose: () => undefined,
    });
    try {
      const id = face.deps!.sessions.createSession();
      // 首响应挂起制造 busy 窗（异步响应工厂）；后续响应立即终值（steer 批
      // 消费跑用）——conversation-stack 装配级 lane 帽测试同手法
      let openGate!: () => void;
      const gate = new Promise<void>((resolve) => {
        openGate = resolve;
      });
      faux.setResponses([
        async () => {
          await gate;
          return messageOf();
        },
        () => messageOf(),
        () => messageOf(),
      ]);
      // 首发受理（run A 在飞——busy 窗开启）
      face.deps!.sessions.submitPrompt({ sessionId: id, content: '首条', messageId: 'm-1' });
      await until(() => faux.state.callCount === 1); // 请求已发出（busy 判据位）
      // M2 受理：busy 窗内先进 steer 队列、消费时才 append——窗存在性自证
      // （确定性：gate 未释放 run A 不终态、steer 批不消费，M2 必不 append——
      // 探针超时即前提成立，300ms 足盖 submitText 异步入队跳数）
      face.deps!.sessions.submitPrompt({ sessionId: id, content: '第二条', messageId: 'm-2' });
      await until(() => {
        const events = stack.driverOf(id)!.session.events();
        return events.some((e) => e.type === 'user/message' && (e.data as { dedupeKey?: string }).dedupeKey === 'm-2');
      }, 300).then(
        () => {
          throw new Error('M2 已 durable——busy/steer 窗未成立（测试前提崩）');
        },
        () => undefined, // until 超时 = M2 未 append = steer 窗在——前提成立
      );
      // 同 messageId 同内容重发（HTTP 编程调用方超时重试形——05 §3.5「误判
      // 超时重试零副作用」目标场景）：在飞窗幂等回执不重入队
      const receipt = face.deps!.sessions.submitPrompt({ sessionId: id, content: '第二条', messageId: 'm-2' });
      expect(receipt).toEqual({ sessionId: id });
      // 同 messageId 异内容：fail-loud 拒收（在飞窗冲突档——判据族与 durable 档同源）
      expect(() =>
        face.deps!.sessions.submitPrompt({ sessionId: id, content: '第二条异文', messageId: 'm-2' }),
      ).toThrow('同键异内容');
      // 释放 busy 窗：run A 终态 → steer 批消费（M2 恰一次）→ run B 起跑落账
      openGate();
      await until(
        () =>
          stack
            .driverOf(id)!
            .session.events()
            .filter((e) => e.type === 'turn/end').length >= 2,
        4000,
      );
      // 终态断言：M2 恰落一条 user 消息（修前在飞窗 miss durable = 重发双入
      // 队双 append → 2 条——本断言即修前红锁）
      const m2Events = stack
        .driverOf(id)!
        .session.events()
        .filter((e) => e.type === 'user/message' && (e.data as { dedupeKey?: string }).dedupeKey === 'm-2');
      expect(m2Events).toHaveLength(1);
    } finally {
      await rt.shutdown();
    }
  });
});

/* ---------------- HTTP e2e（compat 互证——桥真身经服务端全链） ---------------- */

describe('openWebuiFace HTTP e2e（18a compat 互证）', () => {
  it('鉴权受理：list → create → submit → messages 全链 + API-only 形 / 404', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-e2e-data-') });
    const { faux, stack } = rigStack(rt);
    let opened: { host: string; port: number; token: string } | undefined;
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      onOpen: (info) => {
        opened = info;
      },
    });
    try {
      expect(opened).toBeDefined();
      const { port, token } = opened!;
      // 无鉴权拒（监听 ⇒ 鉴权恒在场）
      const anon = await fetch(`http://127.0.0.1:${port}/api/sessions`);
      expect(anon.status).toBe(401);
      // list：空册 200
      const list = await apiFetch(port, token, '/api/sessions');
      expect(list.status).toBe(200);
      // create：POST 新会话（响应体 { sessionId }——服务端 sendJson 形状）
      const created = await apiFetch(port, token, '/api/sessions', { method: 'POST' });
      expect(created.status).toBe(200);
      const sessionId = (created.body as { sessionId: string }).sessionId;
      expect(stack.manager.isOpen(sessionId)).toBe(true); // 桥真身真开驱动
      // submit：POST 文本 → faux 全链
      faux.setResponses([() => messageOf()]);
      const submit = await apiFetch(port, token, `/api/sessions/${sessionId}/submit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'e2e 提交', messageId: 'e2e-1' }),
      });
      expect(submit.status).toBe(200);
      expect(submit.body).toEqual({ sessionId });
      // messages：投影兜底可拉——轮询至 user 文本在场（有界）
      await until(async () => {
        const res = await apiFetch(port, token, `/api/sessions/${sessionId}/messages`);
        if (res.status !== 200) return false;
        return ((res.body as { messages?: { role: string }[] }).messages ?? []).some((m) => m.role === 'user');
      });
      const messages = await apiFetch(port, token, `/api/sessions/${sessionId}/messages`);
      expect(messages.status).toBe(200);
      const items = (messages.body as { messages: { role: string; content: unknown }[] }).messages;
      expect(items.some((m) => m.role === 'user')).toBe(true);
      // API-only 形：测试态无 dist/plugins/webui 静态面——/ 与未知路径 404（诚实缺席）
      const root = await apiFetch(port, token, '/');
      expect(root.status).toBe(404);
      // stop 幂等收口（rt.shutdown 经 closer 已含 stop——二次直调幂等；改形后
      // 收口 = webui detach + 面 stop 两段，handle.stop 统一封装）
      await face.stop();
      const gone = await fetch(`http://127.0.0.1:${port}/api/sessions`, {
        headers: { authorization: `Bearer ${token}` },
      }).catch(() => undefined);
      expect(gone).toBeUndefined(); // 监听已关（连接拒绝）
    } finally {
      await rt.shutdown();
    }
  });

  it('附件读回端点接线（挖掘 14 轮 P0——修前红：真装配恒 501）：GET /api/attachments/:ref 字节恒等回放 + 判序 400/404', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-attach-data-') });
    const { stack } = rigStack(rt);
    let opened: { host: string; port: number; token: string } | undefined;
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      onOpen: (info) => {
        opened = info;
      },
    });
    try {
      expect(opened).toBeDefined();
      const { port, token } = opened!;
      // 直写附件库（store 与受理链同源在手；本腿只锁「桥注入 → 端点 200」
      // 接线面——受理链八环归 intake 专测，server 判序归 server 专测）
      const png = attachPng1x1();
      const { ref } = stack.attachments!.write(png, 'png');
      // 修前红锚：readAttachment 键未注入 = 真装配端点恒 501（spec ④ 读回
      // 端点全线死面——单测假注入绿掩盖装配缺口）；修后 200 字节恒等回放
      const res = await fetch(`http://127.0.0.1:${port}/api/attachments/${ref}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/png'); // mimeType 读回记录单源
      expect(Buffer.from(await res.arrayBuffer()).equals(png)).toBe(true);
      // 判序腿：坏形 ref 400（词法错先于状态错）+ 合形不在场 404（诚实空）
      const bad = await fetch(`http://127.0.0.1:${port}/api/attachments/not-a-ref`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(bad.status).toBe(400);
      const absent = await fetch(`http://127.0.0.1:${port}/api/attachments/sha256:${'0'.repeat(64)}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(absent.status).toBe(404);
      await face.stop();
    } finally {
      await rt.shutdown();
    }
  });

  it('submit 幂等位 HTTP 会合验（messageId 收敛批）：同键重试 200 回执 / 同键异内容 409 结构码', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-idem-data-') });
    const { faux, stack } = rigStack(rt);
    let opened: { port: number; token: string } | undefined;
    await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      onOpen: (info) => {
        opened = info;
      },
    });
    try {
      const { port, token } = opened!;
      const created = await apiFetch(port, token, '/api/sessions', { method: 'POST' });
      const sessionId = (created.body as { sessionId: string }).sessionId;
      faux.setResponses([() => messageOf()]);
      const submitOf = (text: string, messageId: string) =>
        apiFetch(port, token, `/api/sessions/${sessionId}/submit`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text, messageId }),
        });
      // 首发受理（messageId 携键——8572ccd 收敛后唯一形，件侧不补生成）
      const first = await submitOf('HTTP 幂等首文', 'e2e-idem-1');
      expect(first.status).toBe(200);
      await until(async () => {
        const res = await apiFetch(port, token, `/api/sessions/${sessionId}/messages`);
        if (res.status !== 200) return false;
        return ((res.body as { messages?: { role: string }[] }).messages ?? []).some((m) => m.role === 'user');
      });
      // 同键同内容重试（SPA 重发形）：幂等回执 200 不重跑（恰一条 user）
      const retry = await submitOf('HTTP 幂等首文', 'e2e-idem-1');
      expect(retry.status).toBe(200);
      expect(retry.body).toEqual({ sessionId });
      // 同键异内容（调用方 bug 形）：桥 admit 抛 SDK_MESSAGE_CONFLICT——
      // server 件窄 catch 折 409 结构码（error 位带码、message 位人读因；
      // 与 sdk 面 HTTP_STATUS_BY_CODE 码表跨面一致）
      const conflict = await submitOf('异内容', 'e2e-idem-1');
      expect(conflict.status).toBe(409);
      expect((conflict.body as { error?: string }).error).toBe('SDK_MESSAGE_CONFLICT');
      expect((conflict.body as { message?: string }).message).toContain('同键异内容');
      // 终态：durable 恰一条 user（重试与冲突拒均不落账）
      expect(
        stack
          .driverOf(sessionId)!
          .session.events()
          .filter((e) => e.type === 'user/message'),
      ).toHaveLength(1);
    } finally {
      await rt.shutdown();
    }
  });

  it('staticDir 注入：SPA 静态面 / 200 文本（探测位覆盖）', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-static-data-') });
    const { stack } = rigStack(rt);
    const staticDir = rigDir('webui-static-');
    writeFileSync(join(staticDir, 'index.html'), '<!doctype html><title>spa</title>');
    let opened: { port: number; token: string } | undefined;
    await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      staticDir,
      mountKit: mountKitOf(stack),
      onOpen: (info) => {
        opened = info;
      },
    });
    try {
      const res = await fetch(`http://127.0.0.1:${opened!.port}/`, {
        headers: { authorization: `Bearer ${opened!.token}` },
      });
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('<title>spa</title>');
    } finally {
      await rt.shutdown();
    }
  });

  it('mountKit 缺席（webui 件禁用形——批 19e 分档）：面开 /api/* 404 而 /v1/* 在场 + 披露诚实不虚报', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-bare-data-') });
    const { stack } = rigStack(rt);
    const disclosed: string[] = [];
    let opened: { port: number; token: string } | undefined;
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      disclose: (line) => disclosed.push(line),
      onOpen: (info) => {
        opened = info;
      },
    });
    try {
      expect(face.webui).toBeUndefined(); // 件缺席 = 无挂载产物（handle 诚实 undefined）
      expect(face.deps).toBeUndefined();
      // /api/* 全族 404（webui 路由未挂——件禁用语义族）
      const api = await fetch(`http://127.0.0.1:${opened!.port}/api/sessions`, {
        headers: { authorization: `Bearer ${opened!.token}` },
      });
      expect(api.status).toBe(404);
      // /v1/* 程序调用族在场（sdk 面本体——面开而 webui 路由缺席；协议版本头
      // 恒要求——x-sdk-protocol: 1，缺席即 400 属面本体行为）
      const sdk = await fetch(`http://127.0.0.1:${opened!.port}/v1/sessions`, {
        headers: { authorization: `Bearer ${opened!.token}`, 'x-sdk-protocol': '1' },
      });
      expect(sdk.status).toBe(200);
      // 披露分档：诚实报 SDK 面形（不虚报 Web 界面）+ token 行照旧
      expect(disclosed.some((l) => l.includes('webui 插件未安装'))).toBe(true);
      expect(disclosed.some((l) => l.includes('Web 界面已开启'))).toBe(false);
      expect(disclosed.some((l) => l.includes('仅此一次显示'))).toBe(true);
    } finally {
      await rt.shutdown();
    }
  });
});

/* ---------------- 三入口咬合（18a-3'）——共用挂载段 + 信封扇出 + compat 互证 ---------------- */

describe("18a-3' 三入口咬合：共用挂载段", () => {
  it('开面即挂 backend：submitPrompt 后 SSE 流收到信封（12f-2c 期挂接缺位 = SSE 死流真缺陷的回归锁）', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-fanout-data-') });
    const { faux, stack } = rigStack(rt);
    let opened: { port: number; token: string } | undefined;
    await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      disclose: () => undefined, // 测试态 stderr 静默（token 只进 onOpen 收账）
      onOpen: (info) => {
        opened = info;
      },
    });
    let sse: { next(timeoutMs?: number): Promise<SseFrame | undefined>; abort(): void } | undefined;
    try {
      const sessionId = stack.manager.create().sessionId; // 真开驱动（SSE 存在性先决）
      // SSE 开流在提交前——首帧不漏（连接即当下）
      sse = await openSse(opened!.port, sessionId, opened!.token);
      faux.setResponses([() => messageOf()]);
      stack.submitText(sessionId, '扇出接线'); // 桥真身同式（fire-and-forget——回执经信封回流）
      // 信封全链：driver 事件 → conversation-stack onEvent → channels emit →
      // webui backend 扇出 → SSE data 帧（user 侧活体 = display 族 message_start）
      const user = await untilFrame(
        sse,
        (f) => f.kind === 'display' && f.payload?.type === 'message_start' && f.payload?.role === 'user',
      );
      expect(user).toBeDefined();
      expect(user).toBeDefined();
      // 终结型换装 session 族（18a 定形注②：message_end 落 durable 镜像——
      // assistant 终结位在 payload.message.role）
      const settled = await untilFrame(
        sse,
        (f) => f.kind === 'session' && f.payload?.type === 'message_end' && f.payload?.message?.role === 'assistant',
      );
      expect(settled).toBeDefined();
    } finally {
      sse?.abort();
      await rt.shutdown(); // closer 内含 stop（detach + 面 stop）
    }
  });

  it('开面即挂 face.backend：/v1/events 直播腿出 event 帧（第八轮深扫 C1——12f-2c 同族姊妹位漏挂修前红锁）', async () => {
    // 修前红锚：openWebuiFace 只经 mountKit 挂 webui.backend（claim 桥），
    // face.backend（SDK 线信封回流 + 审批腿）从未 addBackend——对照四装配位
    // （daemon/mcp/serve-entry/tui）均显式挂，修前 serve/run 前台 --port 形
    // /v1/events SSE 只出 hello/replay-end、直播零帧、ask 不达、decide 恒
    // superseded。
    const rt = createHostRuntime({ dataDir: rigDir('webui-v1live-data-') });
    const { faux, stack } = rigStack(rt);
    let opened: { port: number; token: string } | undefined;
    await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      // mountKit 缺席（件禁用形）：face.backend 信封回流腿独立于 webui claim
      // 桥 backend——裸面形把锁面隔离到 /v1/* 族（sdk 面本体恒在场）
      disclose: () => undefined,
      onOpen: (info) => {
        opened = info;
      },
    });
    let sse: { next(timeoutMs?: number): Promise<V1Frame | undefined>; abort(): void } | undefined;
    try {
      const sessionId = stack.manager.create().sessionId; // 真开驱动（订阅存在性先决）
      // 直播流先开——hello → replay-end（订阅三步：快照→重放→界标）后入直播段
      sse = await openV1Events(opened!.port, sessionId, opened!.token);
      const mark = await untilV1Frame(sse, (f) => f.kind === 'replay-end');
      expect(mark).toBeDefined();
      faux.setResponses([() => messageOf()]);
      void stack.submitText(sessionId, 'v1 直播帧贯通');
      // 信封全链（SDK 线）：driver 事件 → conversation-stack onEvent →
      // channels emit → face.backend.onEnvelope → 线核 pushEvent → SSE event 帧
      //（修前 face.backend 不在 backends 册——emit 零观众，untilV1Frame 超时即红）
      const live = await untilV1Frame(sse, (f) => f.kind === 'event');
      expect(live.sessionId).toBe(sessionId);
    } finally {
      sse?.abort();
      await rt.shutdown(); // closer 内含 stop
    }
  });

  it('compat 互证归本批：描述符方向〔webui 形经注入位 routes 承载〕+ 注册器方向〔face.register 可作 WebuiRouteRegistrar〕真 TCP 全环', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-compat-data-') });
    const { stack } = rigStack(rt);
    try {
      // 描述符方向（协变位）：WebuiRouteDescriptor 值形可作面侧描述符消费——
      // 经 18a-1' 注入位（options.routes 构造期注册）承载（typecheck 门禁执法）
      const injected: WebuiRouteDescriptor = {
        method: 'GET',
        path: '/api/compat-injected',
        auth: { mode: 'open', purpose: 'liveness' },
        loopbackOnly: true,
        handler: (_req, res) => {
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ via: 'injected' }));
        },
      };
      const face = createSdkHttpFace({
        config: { tcp: { host: '127.0.0.1', port: 0 } },
        bridge: createServeBridge(stack, rt, { cwd: process.cwd() }),
        routes: [injected],
      });
      // 注册器方向（逆变位）：sdk 面注册器可作 WebuiRouteRegistrar 消费——
      // mountWebui 同款晚绑（词面独立律的结构性两方向全锁）
      const asWebuiRegistrar: WebuiRouteRegistrar = face.register;
      asWebuiRegistrar({
        method: 'GET',
        path: '/api/compat-late',
        auth: { mode: 'open', purpose: 'liveness' },
        loopbackOnly: true,
        handler: (_req, res) => {
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ via: 'late' }));
        },
      });
      const info = await face.start();
      const { port } = info.tcp[0]!;
      // 两方向真 TCP 全环（open/liveness 位无凭证可达）
      const a = await fetch(`http://127.0.0.1:${port}/api/compat-injected`);
      expect(a.status).toBe(200);
      expect(await a.json()).toEqual({ via: 'injected' });
      const b = await fetch(`http://127.0.0.1:${port}/api/compat-late`);
      expect(b.status).toBe(200);
      expect(await b.json()).toEqual({ via: 'late' });
      await face.stop();
    } finally {
      await rt.shutdown();
    }
  });

  it('mountWebuiOnFace 直挂 daemon 形 face：/api 族随挂即活 + detach 摘路由幂等（面仍在听）', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-mount-data-') });
    const { stack } = rigStack(rt);
    try {
      const face = createSdkHttpFace({
        config: { tcp: { host: '127.0.0.1', port: 0 } },
        bridge: createServeBridge(stack, rt, { cwd: process.cwd() }),
      });
      const mount = mountWebuiOnFace({ stack, face });
      const info = await face.start();
      const { port } = info.tcp[0]!;
      // 挂载即活：webui 探活位（open/liveness）无凭证可达
      const before = await fetch(`http://127.0.0.1:${port}/api/health`);
      expect(before.status).toBe(200);
      // detach = backend 摘除 + 全路由摘除——面仍在听（daemon 收口序：先摘挂再停面）
      mount.detach();
      mount.detach(); // 幂等二次 no-op
      const after = await fetch(`http://127.0.0.1:${port}/api/health`);
      expect(after.status).toBe(404);
      await face.stop();
    } finally {
      await rt.shutdown();
    }
  });
});

/* ---------------- 开面失败形（C4——端口占用先摘挂载不留半挂） ---------------- */

describe('openWebuiFace 开面失败（端口占用）——先摘挂载不留半挂', () => {
  it('EADDRINUSE 拒形：mount detach 恰一次 + 失败先于 closer 注册位（无半挂 backend 入退出序）', async () => {
    const occupied = await occupyTcpPort();
    const rt = createHostRuntime({ dataDir: rigDir('webui-busy-data-') });
    try {
      // registerCloser 计数包装（spread 委派真身——栈装配期的 closer 注册照走，
      // 断言只比 openWebuiFace 前后的增量：失败形应先于 :168 注册位零新增）
      let closerCount = 0;
      const guarded: HostRuntime = {
        ...rt,
        registerCloser: (closer) => {
          closerCount += 1;
          rt.registerCloser(closer);
        },
      };
      const { stack } = rigStack(guarded);
      const beforeClosers = closerCount; // 栈装配已完成——此后增量全归 openWebuiFace
      // detach 计数假挂载（批 19e 同构 mountKit——只数摘挂，不建真路由）
      let detachCount = 0;
      const kit: WebuiMountKit = {
        mountOnFace: () =>
          ({
            detach: () => {
              detachCount += 1;
            },
          }) as unknown as WebuiFaceMount,
      };
      await expect(
        openWebuiFace({ stack, runtime: guarded, port: occupied.port, mountKit: kit, disclose: () => undefined }),
      ).rejects.toMatchObject({ code: 'EADDRINUSE' }); // 确定性拒形（tcp 绑定失败直上抛——占位口非 flaky）
      expect(detachCount).toBe(1); // 主断言：监听未成先摘挂载——不留半挂 backend
      expect(closerCount).toBe(beforeClosers); // 失败先于注册位——半挂 stop 不入退出序
    } finally {
      await rt.shutdown(); // closer 内含（未注册的）stop 不在场——幂等收口
      await occupied.close();
    }
  });
});

/* ---------------- /export 端点全链（2026-09-17 TUI 余量收官批②——拼装单源第三消费位） ---------------- */

describe('webui /export 端点（markdown 直出——host 装配桥真身）', () => {
  /** 测试钟（文档头「导出时间」确定性——拼装单源对拍锚） */
  const FIXED_NOW = 1_789_600_000_000;

  /** 装配根同构导出源（assembly webuiFaceMount 闭包同构——双事实源 + 行面元数据 + 测试钟） */
  function exportSourceOf(stack: ConversationStack, rt: HostRuntime, now?: () => number): WebuiExportSource {
    return {
      rowOf: (sessionId) => rt.persistence.store.getSessionRow(sessionId),
      eventsOf: (sessionId) => {
        const driver = stack.driverOf(sessionId);
        if (driver !== undefined) return driver.session.events(); // 活体真源
        try {
          return rt.persistence.loadSession(sessionId).log.events(); // durable 回退（近史兜底）
        } catch {
          return undefined; // 行不在场——端点 404 not_found
        }
      },
      ...(now !== undefined ? { now } : {}),
    };
  }

  it('桥真身拼装单源：exportMarkdown(id) === renderSessionMarkdown(同会话输入) 逐字节 + HTTP 直出同体同型', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-export-data-') });
    const { faux, stack } = rigStack(rt);
    faux.setResponses([() => messageOf()]);
    let opened: { port: number; token: string } | undefined;
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(
        stack,
        exportSourceOf(stack, rt, () => FIXED_NOW),
      ),
      disclose: () => undefined, // 测试态 stderr 静默（token 只进 onOpen 收账）
      onOpen: (info) => {
        opened = info;
      },
    });
    try {
      const id = face.deps!.sessions.createSession();
      stack.submitText(id, '导出对拍');
      await until(async () => (await face.deps!.read.fetchMessages(id)).some((m) => m.role === 'assistant'));
      await rt.persistence.flush(); // write-behind 排空——行面两读同一时点（对拍确定性）
      // 对拍输入单源：同一事件数组 + 同一行面元数据投影 + 同钟（桥真身读同一行）；
      // 展示题与桥真身同律（05 §9 v13——sessionDisplayTitleOf 合并：title 优先/首问快照专列兜底）
      const events = stack.driverOf(id)!.session.events();
      const row = rt.persistence.store.getSessionRow(id);
      const displayTitle = row !== undefined ? sessionDisplayTitleOf(row) : undefined;
      const expected = renderSessionMarkdown({
        events,
        meta: {
          sessionId: id,
          ...(displayTitle !== undefined && displayTitle !== '' ? { title: displayTitle } : {}),
          ...(row?.workspaceRoot !== undefined ? { workspaceRoot: row.workspaceRoot } : {}),
          ...(row?.createdAt !== undefined ? { createdAt: row.createdAt } : {}),
        },
        now: FIXED_NOW,
      });
      expect(face.deps!.read.exportMarkdown).toBeDefined();
      expect(face.deps!.read.exportMarkdown!(id)).toBe(expected); // 拼装单源——逐字节恒等
      // HTTP 直出：应答体 === 桥真身产物；Content-Type 精确值（03 §10.4 批注钉死）
      const res = await fetch(`http://127.0.0.1:${opened!.port}/api/sessions/${id}/export`, {
        headers: { authorization: `Bearer ${opened!.token}` },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
      expect(await res.text()).toBe(expected);
    } finally {
      await rt.shutdown();
    }
  });

  it('已闭近史兜底照返体 + 缺席 undefined（404 形判据）', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-export-closed-') });
    const { faux, stack } = rigStack(rt);
    faux.setResponses([() => messageOf()]);
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(
        stack,
        exportSourceOf(stack, rt, () => FIXED_NOW),
      ),
      disclose: () => undefined,
    });
    try {
      const id = face.deps!.sessions.createSession();
      stack.submitText(id, '已闭兜底');
      await until(async () => (await face.deps!.read.fetchMessages(id)).some((m) => m.role === 'assistant'));
      await rt.persistence.flush(); // 拆驱动前排空——兜底腿读库行必有全量事件
      const eventsBeforeClose = stack.driverOf(id)!.session.events(); // 关前活体快照（对拍锚）
      const row = rt.persistence.store.getSessionRow(id);
      stack.manager.dispose(); // 拆驱动 → 已闭（持久册可见）
      expect(face.deps!.sessions.sessionStateOf(id)).toBe('closed');
      // 近史兜底：closed 会话照常返体（读面语义同 GET messages——host 桥真身内兜底）；
      // 展示题合并单源同律（05 §9 v13——sessionDisplayTitleOf）
      const displayTitle = row !== undefined ? sessionDisplayTitleOf(row) : undefined;
      expect(face.deps!.read.exportMarkdown!(id)).toBe(
        renderSessionMarkdown({
          events: eventsBeforeClose,
          meta: {
            sessionId: id,
            ...(displayTitle !== undefined && displayTitle !== '' ? { title: displayTitle } : {}),
            ...(row?.workspaceRoot !== undefined ? { workspaceRoot: row.workspaceRoot } : {}),
            ...(row?.createdAt !== undefined ? { createdAt: row.createdAt } : {}),
          },
          now: FIXED_NOW,
        }),
      );
      // 缺席：未知 id → undefined（端点 404 not_found 同族判据）
      expect(face.deps!.read.exportMarkdown!('不存在')).toBeUndefined();
    } finally {
      await rt.shutdown();
    }
  });

  it('注入窄面缺席：exportSource 未注入 → exportMarkdown 键不在（端点 501 诚实缺席的桥侧形）', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-export-bare-') });
    const { stack } = rigStack(rt);
    const face = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack), // 无导出源——装配缺席形（WebuiCompletionFace? 同精神）
      disclose: () => undefined,
    });
    try {
      expect(face.deps!.read.exportMarkdown).toBeUndefined();
    } finally {
      await rt.shutdown();
    }
  });
});

/* ---------------- 档位面桥真身（2026-09-18 webui 档位面受理批——tiers 注入） ---------------- */

describe('webui 档位面桥真身（tiers 注入——/thinking //sandbox webui 受路）', () => {
  /** 抓错误码（conversation 档位件测试同款——BaseError 码位断言形，不断言文案细节） */
  function catchCode(fn: () => unknown): string | undefined {
    try {
      fn();
    } catch (e) {
      return e instanceof BaseError ? e.code : `非 BaseError：${String(e)}`;
    }
    return undefined;
  }

  /**
   * setStatus 扇出 spy 后端（CR-TIER-3 裁决①观测位）：只声明 setStatus 能力，
   * 其余能力全关——notify 静默。宿主域 addBackend 直挂（测试观测形）。
   */
  function tierSpyBackend(sink: Array<{ sessionId: string; status: string }>) {
    return {
      id: 'tier-fanout-spy',
      capabilities: {
        notify: true,
        confirm: false,
        select: false,
        input: false,
        approval: false,
        setStatus: true,
        setWidget: false,
      },
      hasAudience: () => false,
      notify: () => undefined,
      setStatus: (sessionId: string, status: string) => {
        sink.push({ sessionId, status });
      },
    };
  }

  it('tiersOf 形状：行集两表单源（词表 × host 文案表）+ 新会话现值（thinking 无锚 null / sandbox 恒锚）+ 切档后 fold 现值 + 驱动缺席退栈基线', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-tiers-shape-') });
    const { stack } = rigStack(rt);
    // 面不起监听——桥真身 deps 直消费（completion 面同测试形）
    const face = createSdkHttpFace({
      config: { tcp: { host: '127.0.0.1', port: 0 } },
      bridge: createServeBridge(stack, rt, { cwd: process.cwd() }),
    });
    const mount = mountWebuiOnFace({ stack, face });
    try {
      const tiers = mount.deps.tiers;
      expect(tiers).toBeDefined(); // 桥真身恒注入（stack 在场——非 seam 缺席形）
      const id = stack.manager.create().sessionId; // 真开驱动
      const shape = tiers!.tiersOf(id);
      // 新会话零档位事件：thinking 无锚（fold 与栈基线均缺席）= null（行集照常全量）
      expect(shape.thinkingLevel).toBeNull();
      // sandbox 恒有锚——boot 解析值（rigStack 缺省 workspace-write）
      expect(shape.sandboxMode).toBe('workspace-write');
      // 行集 = 词表单源（conversation THINKING_LEVELS / safety SANDBOX_MODES）× host 文案表
      expect(shape.thinkingLevels).toEqual(
        THINKING_LEVELS.map((level) => ({ level, detail: THINKING_LEVEL_DETAILS[level] })),
      );
      expect(shape.thinkingLevels).toHaveLength(7);
      expect(shape.thinkingLevels[0]).toEqual({ level: 'off', detail: '关闭思考' });
      expect(shape.sandboxModes).toEqual(SANDBOX_MODES.map((mode) => ({ mode, detail: SANDBOX_MODE_DETAILS[mode] })));
      // danger 行警示语 07 §4.1 钉死句（第三档语义不粉饰）
      expect(shape.sandboxModes).toContainEqual({ mode: 'danger', detail: '无沙箱——任何命令直跑宿主' });
      // 切档后现值 = fold 现值（append 即入账——tiersOf 每次现取）
      tiers!.setThinkingLevel(id, 'high');
      tiers!.setSandboxMode(id, 'read-only');
      const after = tiers!.tiersOf(id);
      expect(after.thinkingLevel).toBe('high');
      expect(after.sandboxMode).toBe('read-only');
      // 驱动缺席防御：现值退栈基线（thinking null / sandbox boot 值）——行集照常全量
      const absent = tiers!.tiersOf('不存在');
      expect(absent.thinkingLevel).toBeNull();
      expect(absent.sandboxMode).toBe('workspace-write');
      expect(absent.thinkingLevels).toHaveLength(7);
      expect(absent.sandboxModes).toHaveLength(3);
    } finally {
      mount.detach();
      await rt.shutdown();
    }
  });

  it('setXxx 消费：append 落账 + setStatus 恒一笔（CR-TIER-3 扇出）+ 回执与单源函数同文（字面锁）', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-tiers-set-') });
    const { stack } = rigStack(rt);
    const face = createSdkHttpFace({
      config: { tcp: { host: '127.0.0.1', port: 0 } },
      bridge: createServeBridge(stack, rt, { cwd: process.cwd() }),
    });
    const mount = mountWebuiOnFace({ stack, face });
    const statuses: Array<{ sessionId: string; status: string }> = [];
    try {
      stack.channels.addBackend(tierSpyBackend(statuses));
      const tiers = mount.deps.tiers!;
      const id = stack.manager.create().sessionId;
      // thinking 半边：回执 = 单源 helper 逐字符一致 + 字面锁（单元级快速位——
      // tmux e2e 之外的第二道回执文案锁）
      const receipt = tiers.setThinkingLevel(id, 'max');
      expect(receipt).toBe(thinkingLevelReceipt('max'));
      expect(receipt).toBe('思考级别：max（下一轮对话起生效；该级别是否生效随模型能力）');
      // append 落账（conversation 单写者面——durable 事件恰一条）
      const thinkingEvents = stack
        .driverOf(id)!
        .session.events()
        .filter((e) => e.type === 'session/thinking-level');
      expect(thinkingEvents).toHaveLength(1);
      expect((thinkingEvents[0]!.data as { level: string }).level).toBe('max');
      // setStatus 恒一笔（成功尾扇出——session-scoped，他通道观众可见）
      expect(statuses).toEqual([{ sessionId: id, status: receipt }]);
      // sandbox 半边同律（A4 分拆形另一半：即刻生效于后续工具调用）
      const receipt2 = tiers.setSandboxMode(id, 'danger');
      expect(receipt2).toBe(sandboxModeReceipt('danger'));
      expect(receipt2).toBe('沙箱模式：danger（即刻生效于后续工具调用）');
      const modeEvents = stack
        .driverOf(id)!
        .session.events()
        .filter((e) => e.type === 'sandbox/mode');
      expect(modeEvents).toHaveLength(1);
      expect((modeEvents[0]!.data as { mode: string }).mode).toBe('danger');
      expect(statuses).toEqual([
        { sessionId: id, status: receipt },
        { sessionId: id, status: receipt2 },
      ]);
    } finally {
      mount.detach();
      await rt.shutdown();
    }
  });

  // 码面冷读甲路 F1（变异 V-A10b：webui 基线硬编码 6/6 存活）——非缺省 boot 下锁基线活读
  it('【修前红·变异】webui 写者基线活读：boot danger（栈 sandboxMode 取值器回 danger）切出 → 零恢复事件；boot never 配对态切出 → 恢复为 never', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-tiers-baseline-') });
    const { stack } = rigStack(rt, { sandboxMode: () => 'danger', approvalPolicy: 'never' });
    const face = createSdkHttpFace({
      config: { tcp: { host: '127.0.0.1', port: 0 } },
      bridge: createServeBridge(stack, rt, { cwd: process.cwd() }),
    });
    const mount = mountWebuiOnFace({ stack, face });
    const traceOf = (sessionId: string): string[] =>
      stack
        .driverOf(sessionId)!
        .session.events()
        .filter((event) => event.type === 'sandbox/mode' || event.type === 'session/approval-policy')
        .map((event) =>
          event.type === 'sandbox/mode'
            ? `mode:${(event.data as { mode: string }).mode}`
            : `policy:${(event.data as { policy: string; source: string }).policy}:${
                (event.data as { source: string }).source
              }`,
        );
    try {
      const tiers = mount.deps.tiers!;
      const id = stack.manager.create().sessionId;
      const a = tiers.setSandboxMode(id, 'workspace-write'); // boot danger 切出——恢复值 never = 现值 → 零恢复事件
      expect(a).toBe(sandboxModeReceipt('workspace-write'));
      expect(traceOf(id)).toEqual(['mode:workspace-write']);
      stack.driverOf(id)!.session.append('sandbox/mode', { mode: 'danger' });
      stack
        .driverOf(id)!
        .session.append('session/approval-policy', { policy: MODE_PAIR_APPROVAL_POLICY, source: 'mode-pair' });
      const b = tiers.setSandboxMode(id, 'read-only'); // 恢复值 = boot never（变异硬编码 ask → 恢复成 ask 即红）
      expect(b).toBe(sandboxModeReceipt('read-only', { policy: 'never', restored: true }));
      expect(traceOf(id).slice(-2)).toEqual(['policy:never:mode-pair', 'mode:read-only']);
    } finally {
      mount.detach();
      await rt.shutdown();
    }
  });

  it('【修前红】模式对一切写者同律（2026-12-07 YOLO 模式对 Stage 2b-②——07 L322 ⑤ / 05 §1.1）：webui 档位切换进 danger 不配对（零策略事件、无确认闸）；离开 danger 由同一入口恢复——恢复事件先于档位事件、值 = 最近 explicit ?? boot', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-tiers-pair-') });
    // 缺省翻档连坐（2026-12-07）：boot 策略显式 ask——与配对目标 / 恢复值可辨（不依赖缺省；乙路 §3.2 (B) 同法）
    const { stack } = rigStack(rt, { approvalPolicy: 'ask' });
    const face = createSdkHttpFace({
      config: { tcp: { host: '127.0.0.1', port: 0 } },
      bridge: createServeBridge(stack, rt, { cwd: process.cwd() }),
    });
    const mount = mountWebuiOnFace({ stack, face });
    const statuses: Array<{ sessionId: string; status: string }> = [];
    /** 两轴事件序快照（sandbox/mode 与 session/approval-policy 按落账序） */
    const tierTraceOf = (sessionId: string): string[] =>
      stack
        .driverOf(sessionId)!
        .session.events()
        .filter((event) => event.type === 'sandbox/mode' || event.type === 'session/approval-policy')
        .map((event) => {
          const data = event.data as { mode?: string; policy?: string; source?: string };
          return event.type === 'sandbox/mode' ? `mode:${data.mode}` : `policy:${data.policy}:${data.source}`;
        });
    /** 配对态策略事件的轨迹形（期望按单源常量拼——配对目标若改策略值，期望随常量走） */
    const pairTrace = `policy:${MODE_PAIR_APPROVAL_POLICY}:mode-pair`;
    try {
      stack.channels.addBackend(tierSpyBackend(statuses));
      const tiers = mount.deps.tiers!;
      const id = stack.manager.create().sessionId;
      // ① 进 danger：webui 只切沙箱轴——不配对（无确认闸的入口不得静默放宽审批）
      const enterReceipt = tiers.setSandboxMode(id, 'danger');
      expect(tierTraceOf(id)).toEqual(['mode:danger']);
      expect(enterReceipt).toBe(sandboxModeReceipt('danger')); // 策略未变不出策略半边
      // ② 切回 workspace-write：无配对事件在场 → 恢复值 = boot = 现值 → 零恢复事件
      tiers.setSandboxMode(id, 'workspace-write');
      expect(tierTraceOf(id)).toEqual(['mode:danger', 'mode:workspace-write']);
      // ③ 会话进入配对态——两轴事件按 TUI 经 R03 确认闸的成对写入形直落（异源写入形：
      // 本锁只验 webui 写者离开 danger 的恢复腿，配对写入本体归 conversation 件测试）
      const log = stack.driverOf(id)!.session;
      log.append('sandbox/mode', { mode: 'danger' });
      log.append('session/approval-policy', { policy: MODE_PAIR_APPROVAL_POLICY, source: 'mode-pair' });
      // ④ 离开 danger 经 webui（恢复腿不以配对位为前提——凡写者同律）：先策略恢复、后档位
      const leaveReceipt = tiers.setSandboxMode(id, 'read-only');
      expect(tierTraceOf(id)).toEqual([
        'mode:danger',
        'mode:workspace-write',
        'mode:danger',
        pairTrace,
        'policy:ask:mode-pair', // 先策略恢复（最近 explicit 缺席 → boot 解析值 ask）
        'mode:read-only', // 后档位
      ]);
      // 【修前红】离开 danger 且策略实际变化 → 回执带恢复半边（07 L322 本日批注 ②「切档回执」——两装配面同文单源）
      expect(leaveReceipt).toBe(sandboxModeReceipt('read-only', { policy: 'ask', restored: true }));
      expect(leaveReceipt).toBe('沙箱模式：read-only（即刻生效于后续工具调用）；审批策略恢复为 ask（同时生效）');
      expect(statuses.slice(-2).map((entry) => entry.status)).toEqual([
        sandboxModeReceipt('workspace-write'),
        leaveReceipt,
      ]);
    } finally {
      mount.detach();
      await rt.shutdown();
    }
  });

  it('坏词与缺席 fail-loud：THINKING_LEVEL_INVALID/SANDBOX_MODE_INVALID 上抛（不扇出不入账）+ SESSION_NOT_FOUND（驱动缺席）+ fold 坏词上抛', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-tiers-bad-') });
    const { stack } = rigStack(rt);
    const face = createSdkHttpFace({
      config: { tcp: { host: '127.0.0.1', port: 0 } },
      bridge: createServeBridge(stack, rt, { cwd: process.cwd() }),
    });
    const mount = mountWebuiOnFace({ stack, face });
    const statuses: Array<{ sessionId: string; status: string }> = [];
    try {
      stack.channels.addBackend(tierSpyBackend(statuses));
      const tiers = mount.deps.tiers!;
      const id = stack.manager.create().sessionId;
      // 坏词上抛：append 面词法校验自然传播（BaseError 码族——服务端 400 呈现）
      expect(() => tiers.setThinkingLevel(id, 'ultra')).toThrowError(BaseError);
      expect(catchCode(() => tiers.setThinkingLevel(id, 'ultra'))).toBe('THINKING_LEVEL_INVALID');
      expect(catchCode(() => tiers.setSandboxMode(id, 'full-access'))).toBe('SANDBOX_MODE_INVALID');
      // 坏词不入账不扇出（校验在 append 之前；setStatus 只在成功尾）
      expect(
        stack
          .driverOf(id)!
          .session.events()
          .filter((e) => e.type === 'session/thinking-level'),
      ).toHaveLength(0);
      expect(statuses).toHaveLength(0);
      // 驱动缺席：BaseError（会话不在场——服务端前置 404 分账之外的桥侧防御位）
      expect(catchCode(() => tiers.setThinkingLevel('不存在', 'high'))).toBe('SESSION_NOT_FOUND');
      expect(catchCode(() => tiers.setSandboxMode('不存在', 'danger'))).toBe('SESSION_NOT_FOUND');
      // fold 坏词上抛：tiersOf 不 catch（CR-TIER-2——GET 走面级 500，TUI 开屏
      // notify 降级形分立如实）；坏行 = 直落事件模拟持久层异源写入形
      stack.driverOf(id)!.session.append('session/thinking-level', { level: '幽灵档' });
      expect(catchCode(() => tiers.tiersOf(id))).toBe('THINKING_LEVEL_INVALID');
    } finally {
      mount.detach();
      await rt.shutdown();
    }
  });

  it('PUT 切档成功尾 → SSE status 帧达 webui 观众（通道核扇出×webui backend setStatus 能力位组合锁——第九役 C5；变异烟测锚：backend capabilities.setStatus 翻 false 本测必红）', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-tiers-sse-') });
    const { stack } = rigStack(rt);
    let opened: { port: number; token: string } | undefined;
    await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      disclose: () => undefined, // 测试态 stderr 静默
      onOpen: (info) => {
        opened = info;
      },
    });
    let sse: { next(timeoutMs?: number): Promise<SseFrame | undefined>; abort(): void } | undefined;
    try {
      const sessionId = stack.manager.create().sessionId; // 真开驱动（SSE 存在性先决）
      // SSE 开流在 PUT 之前——status 帧不漏（连接即当下）
      sse = await openSse(opened!.port, sessionId, opened!.token);
      // webui 受路真身：PUT 切档 → 桥 tiers.setThinkingLevel（append 落账 +
      // 成功尾通道核 setStatus 扇出）→ webui backend（能力位放行）→ SSE 帧体
      const put = await apiFetch(opened!.port, opened!.token, `/api/sessions/${sessionId}/thinking-level`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ level: 'high' }),
      });
      expect(put.status).toBe(200);
      expect(put.body).toEqual({ receipt: thinkingLevelReceipt('high') });
      // 观众半边：status 帧经通道核扇出达 SSE（回执单源——payload.status 与
      // PUT 应答 receipt 同文；capabilities.setStatus 缺位即此帧不达）
      const statusFrame = await untilFrame(sse, (f) => f.kind === 'status');
      expect(statusFrame.payload?.status).toBe(thinkingLevelReceipt('high'));
    } finally {
      sse?.abort();
      await rt.shutdown();
    }
  });

  it('异会话 setStatus 不互覆 + 开流回放键控随会话：两会话均活而不在呈现册（webui 形常态——#14 锚时效活集真源批）', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-status-isol-') });
    const { stack } = rigStack(rt);
    let opened: { port: number; token: string } | undefined;
    await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack),
      disclose: () => undefined, // 测试态 stderr 静默
      onOpen: (info) => {
        opened = info;
      },
    });
    let sseA: { next(timeoutMs?: number): Promise<SseFrame | undefined>; abort(): void } | undefined;
    let sseB: { next(timeoutMs?: number): Promise<SseFrame | undefined>; abort(): void } | undefined;
    try {
      const a = stack.manager.create().sessionId;
      const b = stack.manager.create().sessionId;
      // 前置自证：两会话均活而不在呈现册（webui 形常态——manager.create 即
      // 活；registerSession 生产位全 TUI 路径；setStatus 扇出不查呈现册）
      expect(stack.manager.isLive(a)).toBe(true);
      expect(stack.manager.isLive(b)).toBe(true);
      expect(stack.channels.hasSession(a)).toBe(false);
      expect(stack.channels.hasSession(b)).toBe(false);
      sseA = await openSse(opened!.port, a, opened!.token);
      sseB = await openSse(opened!.port, b, opened!.token);
      // 写入序刻意 b 先 a 后（挖掘 30 轮 ⑤）：单槽退化形最后写者 = 状态甲，
      // b 的回放若取槽值必见『状态甲』——写入序对调后本断言在单槽形真红
      //（修前 a 先 b 后：最后写者恰 = 状态乙，回放断言对单槽形也绿 = 假锁）
      stack.channels.setStatus(b, '状态乙');
      stack.channels.setStatus(a, '状态甲');
      // 直播腿：各 SSE 各见己帧（status 帧按会话订阅索引路由——不串流；
      // 写入序不影响直播腿）
      const fa = await untilFrame(sseA, (f) => f.kind === 'status');
      expect(fa.payload?.status).toBe('状态甲');
      const fb = await untilFrame(sseB, (f) => f.kind === 'status');
      expect(fb.payload?.status).toBe('状态乙');
      // 回放腿（真断缝）：迟连第三观众对 b 开流——开流快照取 b 自己的末帧
      //（键控 Map 形：b → 状态乙；单槽退化形：槽内最后写者『状态甲』——
      // 断言红即互覆检出；活会话经 sessionStateOf='open' 门放行回放——
      // #14 三腿等值改写的消费端在证）
      const sseB2 = await openSse(opened!.port, b, opened!.token);
      try {
        const replay = await untilFrame(sseB2, (f) => f.kind === 'status');
        expect(replay.payload?.status).toBe('状态乙');
      } finally {
        sseB2.abort();
      }
    } finally {
      sseA?.abort();
      sseB?.abort();
      await rt.shutdown();
    }
  });
});

/* ---------------- serve 四桥会话键 canonical 统一（CL-A2） ---------------- */

describe('serve 四桥会话键 canonical 统一（CL-A2）', () => {
  it('登记位（webui 桥 cwd 锚）：非 canonical 锚（symlink 别名）经 canonical 化登记——查询侧按 canonical 根必命中', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('a2-webui-data-') });
    const { faux, stack } = rigStack(rt);
    faux.setResponses([() => messageOf()]);
    // 非 canonical 形造法：git 仓库根 + symlink 别名（canonicalWorkspaceRoot
    // (别名) = realpath 仓库根 ≠ raw 别名串——06 §74 解析律）
    const base = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 'a2-webui-')));
    const repoRoot = join(base, 'repo');
    mkdirSync(join(repoRoot, '.git'), { recursive: true });
    const alias = join(base, 'repo-link');
    symlinkSync(repoRoot, alias);
    const canonical = canonicalWorkspaceRoot(alias);
    expect(canonical).toBe(realpathSync(repoRoot)); // 前置自证：别名确非 canonical 形
    expect(canonical).not.toBe(alias);

    let opened: { port: number; token: string } | undefined;
    // webui 登记位：openWebuiFace 内 createServeBridge cwd 锚（CL-A2 补注入位）
    const handle = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      cwd: alias, // raw 别名锚注入（修前直落 raw 键）
      disclose: () => undefined, // 测试态 stderr 静默
      onOpen: (info) => {
        opened = info;
      },
    });
    try {
      // /v1/prompt 无 sessionId → 桥 submitPrompt 走 manager.create（登记位）
      const res = await fetch(`http://127.0.0.1:${opened!.port}/v1/prompt`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sdk-protocol': '1',
          authorization: `Bearer ${opened!.token}`,
        },
        body: JSON.stringify({ messageId: 'a2-w-1', content: '键统一' }),
      });
      expect(res.status).toBe(200);
      const ack = (await res.json()) as { sessionId: string };
      // 行随首事件落库——等无过滤清单见本会话（红因锁定在键断言非时序）
      await until(() => rt.persistence.store.listSessions().some((row) => row.id === ack.sessionId));
      // 断言：按 canonical 根查询必须命中（修前 raw 别名键落库 → miss → 红）
      const hit = rt.persistence.store
        .listSessions({ workspaceRoot: canonical })
        .find((row) => row.id === ack.sessionId);
      expect(hit, `canonical=${canonical} 键下未见会话 ${ack.sessionId}`).toBeDefined();
    } finally {
      await handle.stop(); // closer 幂等——rt.shutdown 内二次 stop 无害
      await rt.shutdown();
    }
  });

  it('分立律：WebuiBridgeOptions.cwd 只透传 createServeBridge（会话登记键）——不流向 mountKit.mountOnFace（@ 补全锚恒挂载缺省全局态）', async () => {
    // 锁「有意分立」为机器执法（f-2 验收批）：两锚各键各源——会话登记锚
    // （本键，CL-A2）与补全列举锚（WebuiFaceMountOptions.cwd）互不串流。
    // spy kit 捕 mountOnFace 实收 options：staticDir 在场形实参恰
    // { staticDir } 单键——cwd 键不在（若未来统一两锚〔透传形〕本锁先红，
    // 红即提醒同步更新两处 JSDoc/注释与本锁——有意/意外分立由此可区分）。
    const rt = createHostRuntime({ dataDir: rigDir('a2-webui-split-') });
    const { stack } = rigStack(rt);
    const received: Array<{ staticDir?: string } | undefined> = [];
    const mountKit: WebuiMountKit = {
      mountOnFace: (face, opts) => {
        received.push(opts);
        // 真身照常挂（面 start/stop 全链不因 spy 而缺挂载）
        return mountWebuiOnFace({
          stack,
          face,
          ...(opts?.staticDir !== undefined ? { staticDir: opts.staticDir } : {}),
        });
      },
    };
    const handle = await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      cwd: '/nondefault/registration/anchor', // 非缺省登记锚注入——若串流必现于 mountOnFace 实参
      staticDir: '/tmp/webui-static-override', // 在场形：mountOnFace 实参当为恰 { staticDir } 单键
      mountKit,
      disclose: () => undefined, // 测试态 stderr 静默
    });
    try {
      expect(received).toHaveLength(1);
      // toEqual 精确键集匹配：实参多出 cwd 键即红（分立律核心断言）
      expect(received[0]).toEqual({ staticDir: '/tmp/webui-static-override' });
    } finally {
      await handle.stop(); // closer 幂等——rt.shutdown 内二次 stop 无害
      await rt.shutdown();
    }
  });
});

/* ---------------- completion 面接线（@ 文件段补全——TUI 同源源真身注入） ---------------- */

describe('completion 面接线：workspaceFiles = FileMentionSource replacement 直出', () => {
  /**
   * 隔离工作区造法（真目录真文件）：sub/ 目录（目录优先锚）+ 空白路径文件
   * （引号形锚）+ .git/ 内脏（含一文件——跳过锚：内脏非空仍不可见）+ 两常
   * 规文件（字典序锚）。realpath 起底——canonical 锚与真身同址（macOS
   * /var → /private/var 符号链消歧）。
   */
  function filesRig(): string {
    const root = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 'webui-files-')));
    dirs.push(root);
    mkdirSync(join(root, 'sub'));
    mkdirSync(join(root, '.git'));
    writeFileSync(join(root, 'alpha.ts'), 'export {};\n');
    writeFileSync(join(root, 'beta.md'), '# beta\n');
    writeFileSync(join(root, 'my file.txt'), '空白路径文件\n');
    writeFileSync(join(root, '.git', 'config'), '[core]\n');
    return root;
  }

  it('e2e：GET /api/workspace/files 回 replacement 形条目（目录优先 + 引号形 + .git 跳过）；q=sub 前缀过滤', async () => {
    const wsRoot = filesRig();
    const rt = createHostRuntime({ dataDir: rigDir('webui-files-data-') });
    const { stack } = rigStack(rt);
    let opened: { port: number; token: string } | undefined;
    await openWebuiFace({
      stack,
      runtime: rt,
      port: 0,
      mountKit: mountKitOf(stack, undefined, wsRoot), // kit 透传补全锚——隔离工作区形
      disclose: () => undefined, // 测试态 stderr 静默
      onOpen: (info) => {
        opened = info;
      },
    });
    try {
      // 空查询（q=''——裸 '@' 触发形）：列工作区根——唯一目录置顶 + 尾斜杠
      const root = await apiFetch(opened!.port, opened!.token, '/api/workspace/files?q=');
      expect(root.status).toBe(200);
      const items = (root.body as { items: string[] }).items;
      expect(items[0]).toBe('@sub/'); // 目录优先置顶 + 尾斜杠（续深语义）
      expect(items).toContain('@"my file.txt"'); // 空白路径引号形——整 token 直插单位
      expect(items.some((it) => it.startsWith('@.git'))).toBe(false); // 版本库内脏跳过
      // 前缀过滤（确定性全等）：q=alpha 裸段经全库异步腿 → 恰 ['@alpha.ts']；
      // q=my 空白路径文件引号形同腿直出（客户端零引号知识）
      const alpha = await apiFetch(opened!.port, opened!.token, '/api/workspace/files?q=alpha');
      expect(alpha.status).toBe(200);
      expect((alpha.body as { items: string[] }).items).toEqual(['@alpha.ts']);
      const spaced = await apiFetch(opened!.port, opened!.token, '/api/workspace/files?q=my');
      expect(spaced.status).toBe(200);
      expect((spaced.body as { items: string[] }).items).toEqual(['@"my file.txt"']);
    } finally {
      await rt.shutdown();
    }
  });

  it('deps 直锁：completion.workspaceFiles 函数形 + replacement 条目；workspaceSymbols 键级缺席', async () => {
    const wsRoot = filesRig();
    const rt = createHostRuntime({ dataDir: rigDir('webui-files-deps-') });
    const { stack } = rigStack(rt);
    // 面不起监听——路由注册与桥真身不依赖 start（deps 消费位直取）
    const face = createSdkHttpFace({
      config: { tcp: { host: '127.0.0.1', port: 0 } },
      bridge: createServeBridge(stack, rt, { cwd: process.cwd() }),
    });
    const mount = mountWebuiOnFace({ stack, face, cwd: wsRoot });
    try {
      // workspaceFiles 函数形（面在场）——真询回 replacement 形条目（裸段经全库异步腿）
      expect(typeof mount.deps.completion!.workspaceFiles).toBe('function');
      await expect(mount.deps.completion!.workspaceFiles!('alpha')).resolves.toEqual(['@alpha.ts']);
      // 键级诚实缺席（与整面缺席分立——全仓零实现零消费，不造符号索引）
      expect(mount.deps.completion!.workspaceSymbols).toBeUndefined();
    } finally {
      mount.detach();
      await rt.shutdown();
    }
  });

  it('daemon 直挂形（无 cwd）：workspaceFiles 仍在场（process.cwd canonical 兜底恒接线）', async () => {
    const rt = createHostRuntime({ dataDir: rigDir('webui-files-daemon-') });
    const { stack } = rigStack(rt);
    const face = createSdkHttpFace({
      config: { tcp: { host: '127.0.0.1', port: 0 } },
      bridge: createServeBridge(stack, rt, { cwd: process.cwd() }),
    });
    const mount = mountWebuiOnFace({ stack, face }); // daemon 形零参——缺省全局态锚
    try {
      expect(typeof mount.deps.completion!.workspaceFiles).toBe('function');
      // 真询不炸即可（锚 = 宿主树 canonical 根——内容随树面，不锚具体条目；
      // 空 query 走段导航同步腿、桥 async 化后统一 Promise 出——await 化断言）
      expect(Array.isArray(await mount.deps.completion!.workspaceFiles!(''))).toBe(true);
      expect(mount.deps.completion!.workspaceSymbols).toBeUndefined();
    } finally {
      mount.detach();
      await rt.shutdown();
    }
  });

  it('deps 直锁（全库腿）：workspaceFiles 深层文件异步直出——union 异步形【修前红：现行段导航根列举深查返 []】', async () => {
    const wsRoot = filesRig();
    // 深层文件（段导航腿根列举不可达——全库腿专属锚）
    mkdirSync(join(wsRoot, 'sub', 'deep'), { recursive: true });
    writeFileSync(join(wsRoot, 'sub', 'deep', 'target-file.ts'), 'export {};\n');
    const rt = createHostRuntime({ dataDir: rigDir('webui-files-deep-') });
    const { stack } = rigStack(rt);
    const face = createSdkHttpFace({
      config: { tcp: { host: '127.0.0.1', port: 0 } },
      bridge: createServeBridge(stack, rt, { cwd: process.cwd() }),
    });
    const mount = mountWebuiOnFace({ stack, face, cwd: wsRoot });
    try {
      // 裸段 'tgfile' → 全库异步腿：union 异步形（thenable）+ 深层文件 replacement
      // 直出（TUI 同源承诺——@ 前缀直出、客户端零路径知识）
      const outcome = mount.deps.completion!.workspaceFiles!('tgfile');
      expect(typeof (outcome as Promise<readonly string[]>).then).toBe('function');
      await expect(outcome).resolves.toEqual(['@sub/deep/target-file.ts']);
    } finally {
      mount.detach();
      await rt.shutdown();
    }
  });

  it('SDK 面传输级 warn 两真开面装配位恒注入（挖掘 15 轮 ASM-2——修前红：缺省静默生产全哑）', () => {
    // 词法锁：serve-daemon faceFactory 位（writeErr 道→daemon.log）与
    // webui-bridge openWebuiFace 位（disclose 道）各恰一次注入——face 级
    // 缺省静默与 routes.test 断言只锁 face 本体，装配层腿归本锁（07 §4.4
    // 明许断言产码固定串）
    const daemonSource = readFileSync(join(__dirname, 'serve-daemon.ts'), 'utf8');
    const bridgeSource = readFileSync(join(__dirname, 'webui-bridge.ts'), 'utf8');
    expect(daemonSource.split('warn: (message) => writeErr(message)').length - 1).toBe(1);
    expect(bridgeSource.split('warn: (message) => disclose(message)').length - 1).toBe(1);
  });
});
