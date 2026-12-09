/**
 * sdk/http 传输面集成测试（批 13e-2）。
 *
 * 全环真监听（sock + 127.0.0.1 实配 TCP 双面；port 0 由内核指派）——fetch/
 * node:http 真请求；桥注入面全桩（mock 只停在注入位）。锁七面——
 * ①POST 六动词受理与应答映射（ack/204/decide-result/entries/sessions）
 * ②闸门三道（鉴权 401 / 版本 400 SDK_PROTOCOL_MISMATCH / 体解码 400 SDK_DECODE）
 * ③TCP 三防线（Host/Origin 拒 403——sock 面免防线）
 * ④SSE 全语义（hello→重放→replay-end→直播 pushEvent；noDelta 剥 delta）
 * ⑤订阅生命周期与真观众同步（流撤即退订 / prompt-only 孤儿即清 / SSE 在场
 * 则保留）
 * ⑥体限幅 413 ⑦sock 面接入（Unix socket 真请求 + 陈旧死迹自动清）
 * ⑧受理段注册码收容（03 §10.6 67 轮批注——三传输同律）：受理腿经装配桥
 * 撞注册码族 BaseError 按请求折 error 帧码直出（POST 腿走 sendError 映射、
 * SSE 建流腿流内 reason 帧优雅收线）；非注册码裸 Error 维持 500 纯文本
 * 兜底（负向维持锁）。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { SdkDurableEntry, SdkWireFrame } from '../../src/channels/index.js';
import { BaseError } from '../../src/contracts/index.js';
import { createSdkHttpFace, PROMPT_BODY_LIMIT_BYTES, type SdkHttpFaceHandle, type SdkListenInfo } from './http.js';
import type { SdkHttpBridge } from './types.js';

/** durable 平铺样本（seq 直携——重放窗按 seq 切） */
function entry(seq: number): SdkDurableEntry {
  return { type: 'user/message', seq, time: 1_690_000_000_000 + seq, data: { seq } };
}

/** 桥桩台账（状态/高水位/日志/受理记账——装配桥 13c 的最小同构） */
interface BridgeStub {
  readonly bridge: SdkHttpBridge;
  readonly submitted: Array<{ sessionId?: string; messageId: string; content: string }>;
  readonly interrupted: string[];
  setSession(sessionId: string, state: 'open' | 'closed' | 'missing', log?: SdkDurableEntry[]): void;
}

function makeBridge(): BridgeStub {
  const sessions = new Map<string, { state: 'open' | 'closed'; log: SdkDurableEntry[] }>();
  const submitted: BridgeStub['submitted'] = [];
  const interrupted: string[] = [];
  const bridge: SdkHttpBridge = {
    submitPrompt: (input) => {
      submitted.push(input);
      if (input.sessionId === undefined) sessions.set('s-new', { state: 'open', log: [] });
      return { sessionId: input.sessionId ?? 's-new' };
    },
    lookupDedupeKey: () => undefined,
    interruptSession: (sessionId) => {
      interrupted.push(sessionId);
    },
    queryEntries: (sessionId, since) => ({
      entries: (sessions.get(sessionId)?.log ?? []).filter((e) => e.seq > since),
    }),
    listSessions: () => [],
    countSessions: () => 0,
    highWaterOf: (sessionId) => sessions.get(sessionId)?.log.length,
    sessionStateOf: (sessionId) => (sessions.get(sessionId)?.state ?? 'missing') as 'open' | 'closed' | 'missing',
    retryProbeOf: () => null,
  };
  return {
    bridge,
    submitted,
    interrupted,
    setSession: (sessionId, state, log = []) => {
      if (state === 'missing') sessions.delete(sessionId);
      else sessions.set(sessionId, { state, log });
    },
  };
}

/** SSE 读取腿（后台泵 + 顺序 next；ping 注释行天然跳过） */
interface SseReader {
  next(): Promise<SdkWireFrame | undefined>;
  /** 顺序取至指定 kind（跳过心跳等中间帧——超时/流尽返 undefined） */
  nextOf(kind: SdkWireFrame['kind']): Promise<SdkWireFrame | undefined>;
  /**
   * 服务端收线侦测：应答体 EOF 达读者（res.end——服务端主动收流）= true；
   * 读侧超时仍活 / 客户端 abort = false。区别于 next() 的超时 undefined 档
   * （next 超时与流尽不可分辨——收线语义测试须用本面）。
   */
  ended(): Promise<boolean>;
  abort(): void;
}

async function openSse(port: number, query: string, headers: Record<string, string>): Promise<SseReader> {
  const controller = new AbortController();
  const res = await fetch(`http://127.0.0.1:${port}/v1/events${query}`, {
    headers,
    signal: controller.signal,
  });
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const pending: SdkWireFrame[] = [];
  const waiters: Array<(frame: SdkWireFrame | undefined) => void> = [];
  let buffer = '';
  let done = false;
  // 收线侦测位：泵正常读尽（服务端 EOF）resolve true；abort 异常路径 resolve false
  let settleEnded: (ended: boolean) => void = () => {};
  const endedPromise = new Promise<boolean>((resolve) => {
    settleEnded = resolve;
  });
  let serverEnded = false;
  // 后台泵（IIFE 即起）：块切分 → data 行解析 → 等待者/暂存队列分发
  (async (): Promise<void> => {
    try {
      for (;;) {
        const { value, done: finished } = await reader.read();
        if (finished) {
          serverEnded = true; // 正常读尽 = 服务端收线（非读侧异常）
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        for (;;) {
          const idx = buffer.indexOf('\n\n');
          if (idx === -1) break;
          const block = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const dataLine = block.split('\n').find((line) => line.startsWith('data: '));
          if (dataLine === undefined) continue; // ping 注释行
          const frame = JSON.parse(dataLine.slice(6)) as SdkWireFrame;
          const waiter = waiters.shift();
          if (waiter !== undefined) waiter(frame);
          else pending.push(frame);
        }
      }
    } catch {
      // abort 收线——泵终止
    }
    done = true;
    settleEnded(serverEnded);
    for (const waiter of waiters.splice(0)) waiter(undefined);
  })();
  const next = (): Promise<SdkWireFrame | undefined> =>
    new Promise((resolve) => {
      const frame = pending.shift();
      if (frame !== undefined || done) {
        resolve(frame);
        return;
      }
      waiters.push(resolve);
      setTimeout(() => {
        const at = waiters.indexOf(resolve);
        if (at !== -1) {
          waiters.splice(at, 1);
          resolve(undefined);
        }
      }, 2_000);
    });
  return {
    next,
    nextOf: async (kind) => {
      for (;;) {
        const frame = await next();
        if (frame === undefined) return undefined;
        if (frame.kind === kind) return frame;
      }
    },
    // EOF 已达 = true；2s 读侧超时仍活 = false（流被服务端保持着——收线缺席的证据位）
    ended: () =>
      Promise.race([
        endedPromise,
        new Promise<boolean>((resolve) => {
          setTimeout(() => resolve(false), 2_000);
        }),
      ]),
    abort: () => {
      controller.abort();
    },
  };
}

/**
 * node:http 裸请求（Host/Origin 防线测试位——fetch 禁改两头）。
 *
 * TCP 形连接 host 缺省钉 127.0.0.1 字面（flaky 真案修同根——routes.test ⑦
 * 真案锁详注）：node 缺省 host=localhost 在本机解析序 ::1 先行，测试面 port:0
 * 撞上 [::1] 同号占用者即被劫持；sock 形无 host 位，不受影响。
 */
function rawRequest(
  options: { socketPath?: string; port?: number; host?: string },
  path: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const pinned =
      options.port !== undefined && options.host === undefined
        ? ({ ...options, host: '127.0.0.1' } as typeof options)
        : options;
    const req = httpRequest({ ...pinned, path, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

/**
 * 裸 socket SSE 读腿（背压测试位——读侧可暂停再恢复；fetch 形的读节奏不可控）。
 * 建流即暂停读：服务端写缓冲随之积压，`res.write` 返 false 进入背压态。
 */
function openRawSse(
  port: number,
  path: string,
  headers: Record<string, string>,
): {
  frames: () => SdkWireFrame[];
  resume: () => void;
  /** 轮询至谓词命中的帧出现（超时 false） */
  until: (predicate: (frame: SdkWireFrame) => boolean, timeoutMs?: number) => Promise<boolean>;
  close: () => void;
} {
  const socket = connect({ host: '127.0.0.1', port });
  const frames: SdkWireFrame[] = [];
  let buffer = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk: string) => {
    buffer += chunk;
    for (;;) {
      const idx = buffer.indexOf('\n\n');
      if (idx === -1) break;
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const dataLine = block.split('\n').find((line) => line.startsWith('data: '));
      if (dataLine !== undefined) frames.push(JSON.parse(dataLine.slice(6)) as SdkWireFrame);
    }
  });
  socket.pause();
  socket.write(
    `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n${Object.entries(headers)
      .map(([key, value]) => `${key}: ${value}\r\n`)
      .join('')}\r\n`,
  );
  return {
    frames: () => frames,
    resume: () => socket.resume(),
    until: async (predicate, timeoutMs = 5_000) => {
      const t0 = Date.now();
      while (!frames.some(predicate)) {
        if (Date.now() - t0 > timeoutMs) return false;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      return true;
    },
    close: () => socket.destroy(),
  };
}

/** 助手累计快照 message_update 桩（面级——content 为数组才进投影器） */
type PushedEvent = Parameters<SdkHttpFaceHandle['core']['pushEvent']>[1];
const snapshot = (text: string): PushedEvent =>
  ({
    type: 'message_update',
    role: 'assistant',
    partial: { role: 'assistant', content: [{ type: 'text', text }], timestamp: 1 },
  }) as unknown as PushedEvent;
const eventTypeOf = (frame: SdkWireFrame | undefined): string | undefined =>
  frame?.kind === 'event' ? (frame.event as { type: string }).type : undefined;
const textOf = (frame: SdkWireFrame | undefined): string | undefined =>
  frame?.kind === 'event' && frame.event.type === 'message_update'
    ? ((frame.event as { partial: { content: Array<{ text?: string }> } }).partial.content[0]?.text ?? '')
    : undefined;

describe('sdk/http 传输面（一核多流）', () => {
  let face: SdkHttpFaceHandle;
  let stub: BridgeStub;
  let info: SdkListenInfo;
  let dir: string;

  beforeEach(async () => {
    stub = makeBridge();
    dir = await mkdtemp(join(tmpdir(), 'sdk-http-'));
    face = createSdkHttpFace({
      config: { socketPath: join(dir, 'test.sock'), tcp: { host: '127.0.0.1', port: 0 } },
      bridge: stub.bridge,
      coreOptions: { heartbeatIntervalMs: 60 }, // 提速（心跳测试 + 短测时长）
    });
    info = await face.start();
  });

  afterEach(async () => {
    await face.stop();
    await rm(dir, { recursive: true, force: true });
  });

  /** 公共头（版本 + 鉴权——恒在场两闸） */
  const baseHeaders = (extra: Record<string, string> = {}): Record<string, string> => ({
    'content-type': 'application/json',
    'x-sdk-protocol': '1',
    authorization: `Bearer ${face.token}`,
    ...extra,
  });

  const post = async (
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ): Promise<{ status: number; json: unknown }> => {
    const res = await fetch(`http://127.0.0.1:${info.tcp[0]!.port}${path}`, {
      method: 'POST',
      headers: baseHeaders(headers),
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, json: text === '' ? null : (JSON.parse(text) as unknown) };
  };

  it('prompt 受理 → 200 ack（受理入桥记账）', async () => {
    stub.setSession('s-1', 'open', [entry(0), entry(1)]);
    const r = await post('/v1/prompt', { messageId: 'm-1', content: '问', sessionId: 's-1' });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ kind: 'ack', sessionId: 's-1', messageId: 'm-1', duplicate: false });
    expect(stub.submitted).toEqual([{ sessionId: 's-1', messageId: 'm-1', content: '问' }]);
  });

  it('prompt sessionId 缺席新建（桥落句柄回示）', async () => {
    const r = await post('/v1/prompt', { messageId: 'm-2', content: '新开' });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ kind: 'ack', sessionId: 's-new', duplicate: false });
  });

  it('prompt 重复 messageId → duplicate 幂等重收执（不再入桥）', async () => {
    stub.setSession('s-1', 'open');
    await post('/v1/prompt', { messageId: 'm-1', content: '问', sessionId: 's-1' });
    const r = await post('/v1/prompt', { messageId: 'm-1', content: '问', sessionId: 's-1' });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ kind: 'ack', duplicate: true });
    expect(stub.submitted).toHaveLength(1);
  });

  it('prompt 未知会话 → 404 SESSION_NOT_FOUND', async () => {
    const r = await post('/v1/prompt', { messageId: 'm-1', content: '问', sessionId: 'nope' });
    expect(r.status).toBe(404);
    expect(r.json).toMatchObject({ kind: 'error', code: 'SESSION_NOT_FOUND' });
  });

  it('版本头缺席/不符 → 400 SDK_PROTOCOL_MISMATCH', async () => {
    const miss = await post('/v1/prompt', { messageId: 'm', content: 'c' }, { 'x-sdk-protocol': '' });
    expect(miss.status).toBe(400);
    expect(miss.json).toMatchObject({ code: 'SDK_PROTOCOL_MISMATCH' });
    const wrong = await post('/v1/prompt', { messageId: 'm', content: 'c' }, { 'x-sdk-protocol': '99' });
    expect(wrong.status).toBe(400);
    expect(wrong.json).toMatchObject({ code: 'SDK_PROTOCOL_MISMATCH' });
  });

  it('鉴权：缺席/错 token → 401 SDK_UNAUTHORIZED；实效 token 过', async () => {
    const none = await post('/v1/prompt', { messageId: 'm', content: 'c' }, { authorization: '' });
    expect(none.status).toBe(401);
    expect(none.json).toMatchObject({ code: 'SDK_UNAUTHORIZED' });
    const wrong = await post('/v1/prompt', { messageId: 'm', content: 'c' }, { authorization: 'Bearer deadbeef' });
    expect(wrong.status).toBe(401);
  });

  it('体解码三档拒：非 JSON / 非对象 / 深校验拒 → 400 SDK_DECODE', async () => {
    expect((await post('/v1/prompt', '{oops')).status).toBe(400);
    expect((await post('/v1/prompt', '[1,2]')).status).toBe(400);
    const deep = await post('/v1/prompt', { messageId: 'm', content: 'c', extra: 1 });
    expect(deep.status).toBe(400);
    expect(deep.json).toMatchObject({ kind: 'error', code: 'SDK_DECODE' });
  });

  it('interrupt open → 204 空体；missing → 404', async () => {
    stub.setSession('s-1', 'open');
    const ok = await post('/v1/interrupt', { sessionId: 's-1' });
    expect(ok.status).toBe(204);
    expect(ok.json).toBeNull();
    expect(stub.interrupted).toEqual(['s-1']);
    const miss = await post('/v1/interrupt', { sessionId: 'nope' });
    expect(miss.status).toBe(404);
    expect(miss.json).toMatchObject({ code: 'SESSION_NOT_FOUND' });
  });

  it('decide 未决账空 → 200 decide-result superseded', async () => {
    const r = await post('/v1/decide', { approvalId: 'a-1', answer: 'approve' });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ kind: 'decide-result', approvalId: 'a-1', outcome: 'superseded' });
  });

  it('entries → 200 (since, 高水位] 窗投影', async () => {
    stub.setSession('s-1', 'open', [entry(0), entry(1), entry(2)]);
    const r = await post('/v1/entries', { sessionId: 's-1', since: 0 });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ kind: 'entries', sessionId: 's-1' });
    expect((r.json as { entries: SdkDurableEntry[] }).entries.map((e) => e.seq)).toEqual([1, 2]);
  });

  it('sessions → 200 sessions 帧', async () => {
    const res = await fetch(`http://127.0.0.1:${info.tcp[0]!.port}/v1/sessions`, { headers: baseHeaders() });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ kind: 'sessions', sessions: [] });
  });

  it('路由不识别 → 404 纯文本', async () => {
    const res = await fetch(`http://127.0.0.1:${info.tcp[0]!.port}/v1/none`, { headers: baseHeaders() });
    expect(res.status).toBe(404);
  });

  it('SSE 全语义：hello → 重放 → replay-end → 直播 pushEvent', async () => {
    stub.setSession('s-1', 'open', [entry(0), entry(1)]);
    const sse = await openSse(info.tcp[0]!.port, '?sessionId=s-1&after=-1', baseHeaders());
    expect(await sse.next()).toMatchObject({ kind: 'hello', sessionId: 's-1', highWaterSeq: 2 });
    const replay = await sse.next();
    expect(replay).toMatchObject({ kind: 'entries', sessionId: 's-1' });
    expect((replay as { entries: SdkDurableEntry[] }).entries).toHaveLength(2);
    expect(await sse.next()).toMatchObject({ kind: 'replay-end', sessionId: 's-1', lastReplayedSeq: 1 });
    // 直播腿：核 pushEvent → 扇出至订阅流
    face.core.pushEvent('s-1', { type: 'agent_start' });
    expect(await sse.nextOf('event')).toMatchObject({ kind: 'event', sessionId: 's-1' });
    expect(face.core.isSubscribed('s-1')).toBe(true);
    sse.abort();
  });

  it('SSE noDelta=true 剥 message_update 直播（定稿帧照达）', async () => {
    stub.setSession('s-1', 'open');
    const sse = await openSse(info.tcp[0]!.port, '?sessionId=s-1&noDelta=true', baseHeaders());
    await sse.nextOf('replay-end');
    const partial = { role: 'test/partial', content: '', timestamp: 0 };
    face.core.pushEvent('s-1', { type: 'message_update', role: 'assistant', partial });
    face.core.pushEvent('s-1', { type: 'message_end', message: partial });
    const live = await sse.nextOf('event');
    expect(live?.kind).toBe('event');
    if (live?.kind === 'event') expect(live.event.type).toBe('message_end'); // delta 帧被剥——首达即定稿帧
    sse.abort();
  });

  // —— 流增量语义（05 §3.5 第三腿；03 §10.6 2026-12-02「ACP 续接与直播数据面码面勘正批」乙：
  //    本面一核多流——核内投影关闭，扇出位逐流投影）——
  it('SSE 增量语义：两条渐增快照 → event 帧的 partial 只携增量（拼接等于终文；修前为累计快照）', async () => {
    stub.setSession('s-1', 'open');
    const sse = await openSse(info.tcp[0]!.port, '?sessionId=s-1', baseHeaders());
    await sse.nextOf('replay-end');
    face.core.pushEvent('s-1', snapshot('Hello wor'));
    face.core.pushEvent('s-1', snapshot('Hello world'));
    expect([textOf(await sse.nextOf('event')), textOf(await sse.nextOf('event'))]).toEqual(['Hello wor', 'ld']);
    sse.abort();
  });

  it('一核多流：第二条流中途接入，首帧 = 到此为止的全文；两流各自拼接均等于终文（零双重投影）', async () => {
    stub.setSession('s-1', 'open');
    const port = info.tcp[0]!.port;
    const first = await openSse(port, '?sessionId=s-1', baseHeaders());
    await first.nextOf('replay-end');
    face.core.pushEvent('s-1', snapshot('Hello wor'));
    expect(textOf(await first.nextOf('event'))).toBe('Hello wor');
    const second = await openSse(port, '?sessionId=s-1', baseHeaders());
    await second.nextOf('replay-end');
    face.core.pushEvent('s-1', snapshot('Hello world, thi'));
    face.core.pushEvent('s-1', snapshot('Hello world, this is it'));
    // 核内若也投影：流 2 首帧只会拿到核内剥过的增量「ld, thi」——前半句永久缺席
    expect([textOf(await second.nextOf('event')), textOf(await second.nextOf('event'))]).toEqual([
      'Hello world, thi',
      's is it',
    ]);
    expect([textOf(await first.nextOf('event')), textOf(await first.nextOf('event'))]).toEqual(['ld, thi', 's is it']);
    first.abort();
    second.abort();
  });

  it('同会话双流 noDelta 各自生效；要增量的流先撤后核内订阅态同步回退（剩余流不收增量、心跳照拍）', async () => {
    stub.setSession('s-1', 'open');
    const port = info.tcp[0]!.port;
    const quiet = await openSse(port, '?sessionId=s-1&noDelta=true', baseHeaders());
    await quiet.nextOf('replay-end');
    const live = await openSse(port, '?sessionId=s-1&noDelta=false', baseHeaders());
    await live.nextOf('replay-end');
    face.core.pushEvent('s-1', snapshot('Hello'));
    expect(textOf(await live.nextOf('event'))).toBe('Hello');
    face.core.pushEvent('s-1', {
      type: 'message_end',
      message: { role: 'assistant', content: [], timestamp: 1 },
    } as unknown as PushedEvent);
    expect(eventTypeOf(await quiet.nextOf('event'))).toBe('message_end'); // quiet 流没收到上面那条增量——下一条即定稿帧
    live.abort();
    // 要增量的流撤后，持续推快照：核内订阅态须同步回「只剩不要增量的流」——否则核照推
    // message_update 一路刷新静默账，quiet 流既收不到增量（本流滤掉）也收不到心跳
    let heartbeatDuringPushes = false;
    void quiet.nextOf('heartbeat').then((frame) => {
      heartbeatDuringPushes = frame !== undefined;
    });
    for (let i = 0; i < 15; i++) {
      face.core.pushEvent('s-1', snapshot(`tick ${i}`));
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    // 持续推快照期间（450ms，远超心跳阈 60ms）心跳须照拍
    expect(heartbeatDuringPushes).toBe(true);
    face.core.pushEvent('s-1', {
      type: 'message_end',
      message: { role: 'assistant', content: [], timestamp: 1 },
    } as unknown as PushedEvent);
    expect(eventTypeOf(await quiet.nextOf('event'))).toBe('message_end');
    quiet.abort();
  });

  it('背压丢弃在投影之前：读侧暂停期间被丢的 message_update 不推进该流的账，恢复后下一帧补回累积增量', async () => {
    stub.setSession('s-1', 'open');
    const raw = openRawSse(info.tcp[0]!.port, '/v1/events?sessionId=s-1', baseHeaders());
    try {
      for (let i = 0; i < 200 && !face.core.isSubscribed('s-1'); i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      expect(face.core.isSubscribed('s-1')).toBe(true);
      // 读侧暂停：不可丢帧持续写满服务端缓冲 → 流进入背压态
      const pad = 'x'.repeat(1 << 20);
      for (let i = 0; i < 16; i++) {
        face.core.pushEvent('s-1', {
          type: 'tool_execution_start',
          toolCallId: `pad-${i}`,
          name: 'pad',
          arguments: { pad },
        } as unknown as PushedEvent);
      }
      face.core.pushEvent('s-1', snapshot('Hello wor')); // 背压期可丢帧——被丢，账不推进
      // 不可丢界标——选不清投影账的事件（agent_start / message_end 会清账，掩盖「丢弃前是否推进了账」）
      face.core.pushEvent('s-1', { type: 'turn_start' } as unknown as PushedEvent);
      raw.resume();
      expect(await raw.until((f) => eventTypeOf(f) === 'turn_start', 15_000)).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 300)); // 等服务端 drain 落定
      face.core.pushEvent('s-1', snapshot('Hello world'));
      face.core.pushEvent('s-1', snapshot('Hello world!'));
      const updates = (): string[] =>
        raw
          .frames()
          .filter((f) => eventTypeOf(f) === 'message_update')
          .map((f) => textOf(f) ?? '');
      expect(await raw.until(() => updates().length >= 2, 5_000)).toBe(true);
      // 投影若先于丢弃：「Hello wor」的账已推进，恢复后首帧只剩「ld」
      expect(updates()).toEqual(['Hello world', '!']);
    } finally {
      raw.close(); // 断言失败也不留裸 TCP socket
    }
  });

  it('背压让位按词判定（非首型可丢帧逐词）：读侧暂停期间 tool_execution_update / compaction_progress 帧被丢、不可丢界标照达；读侧恢复后同两型照达（直出正例——让位只在背压期）', async () => {
    // 扇出位注入的判据 = isDroppableFrame（可丢恰三型）。上例只用 message_update 把注入位锁到
    // 「首型可丢」——注入位若窄于谓词（漏列后两型）无人拦。本例在同一背压窗内连推两枚非首型
    // 可丢帧（变异锚——注入位漏列任一型即该帧照达而红）；界标后补恢复腿——同两型在非背压期
    // 照常到达（同类余量锁，修前修后恒绿：可丢档只在背压期让位，被改成无条件丢即缺帧而红）
    stub.setSession('s-1', 'open');
    const raw = openRawSse(info.tcp[0]!.port, '/v1/events?sessionId=s-1', baseHeaders());
    try {
      for (let i = 0; i < 200 && !face.core.isSubscribed('s-1'); i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      expect(face.core.isSubscribed('s-1')).toBe(true);
      // 读侧暂停：不可丢帧持续写满服务端缓冲 → 流进入背压态（同上例）
      const pad = 'x'.repeat(1 << 20);
      for (let i = 0; i < 16; i++) {
        face.core.pushEvent('s-1', {
          type: 'tool_execution_start',
          toolCallId: `pad-${i}`,
          name: 'pad',
          arguments: { pad },
        } as unknown as PushedEvent);
      }
      face.core.pushEvent('s-1', { type: 'tool_execution_update', toolCallId: 'tc-1', update: { done: 1 } }); // 背压期可丢——被丢
      face.core.pushEvent('s-1', { type: 'compaction_progress', stage: 'summarizing', startedAt: 1 }); // 同上
      face.core.pushEvent('s-1', { type: 'turn_start' } as unknown as PushedEvent); // 不可丢界标
      raw.resume();
      expect(await raw.until((f) => eventTypeOf(f) === 'turn_start', 15_000)).toBe(true);
      // 帧按到达序解析——界标已入账即其前各帧皆已入账
      const types = raw.frames().map(eventTypeOf);
      expect(types).toContain('turn_start');
      expect(types).not.toContain('tool_execution_update');
      expect(types).not.toContain('compaction_progress');
      const markerIndex = raw.frames().findIndex((f) => eventTypeOf(f) === 'turn_start');
      // 恢复腿：读侧已恢复、界标之后服务端缓冲排空即背压解除；此时连推同两型——照常到达。
      // 两帧各带区分位（tc-2 / writing），不与上方背压期被丢的 tc-1 / summarizing 相混
      await new Promise((resolve) => setTimeout(resolve, 300)); // 等服务端 drain 落定（同邻例）
      face.core.pushEvent('s-1', { type: 'tool_execution_update', toolCallId: 'tc-2', update: { done: 2 } });
      face.core.pushEvent('s-1', { type: 'compaction_progress', stage: 'writing', startedAt: 1 });
      const stageOf = (frame: SdkWireFrame | undefined): string | undefined =>
        frame?.kind === 'event' && frame.event.type === 'compaction_progress' ? frame.event.stage : undefined;
      const toolCallIdOf = (frame: SdkWireFrame | undefined): string | undefined =>
        frame?.kind === 'event' && frame.event.type === 'tool_execution_update' ? frame.event.toolCallId : undefined;
      expect(await raw.until((f) => stageOf(f) === 'writing', 5_000)).toBe(true);
      // writing 帧已入账即其前各帧皆已入账：界标之后的活体帧恰两枚、按推序到达
      // （面级心跳帧是线控帧非活体——按帧族滤出后再比）
      const recovered = raw
        .frames()
        .slice(markerIndex + 1)
        .filter((f) => f.kind === 'event');
      expect(recovered.map(eventTypeOf)).toEqual(['tool_execution_update', 'compaction_progress']);
      expect(toolCallIdOf(recovered[0])).toBe('tc-2');
      expect(stageOf(recovered[1])).toBe('writing');
    } finally {
      raw.close(); // 断言失败也不留裸 TCP socket
    }
  });

  it('扩展路由的 openSse 流不受扇出投影影响：核直播不外泄到它，路由自写的 message_update 快照原样到达', async () => {
    // 逐流投影只作用于 /v1/events 的订阅流账；扩展路由流（webui events 等）自管载荷。
    // 核须对 s-1 有真实订阅——否则 core.pushEvent 在核内早退，根本走不到扇出位（假锁形）
    stub.setSession('s-1', 'open');
    let routeStream: { write(data: unknown): void } | undefined;
    const detach = face.register({
      method: 'GET',
      path: '/api/pipe',
      auth: { mode: 'open', purpose: 'static-shell' },
      handler: (_req, res, ctx) => {
        routeStream = ctx.openSse(res);
      },
    });
    const events = await openSse(info.tcp[0]!.port, '?sessionId=s-1', baseHeaders()); // 核的真实订阅流
    await events.nextOf('replay-end');
    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${info.tcp[0]!.port}/api/pipe`, { signal: controller.signal });
    expect(res.status).toBe(200);
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    const routeFrames: SdkWireFrame[] = [];
    let buffer = '';
    const pump = (async (): Promise<void> => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        for (;;) {
          const idx = buffer.indexOf('\n\n');
          if (idx === -1) break;
          const block = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const dataLine = block.split('\n').find((line) => line.startsWith('data: '));
          if (dataLine !== undefined) routeFrames.push(JSON.parse(dataLine.slice(6)) as SdkWireFrame);
        }
      }
    })();
    try {
      for (let i = 0; i < 200 && routeStream === undefined; i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      // 核直播：订阅流收到增量，扩展路由流零收到（扇出位若把核帧外泄给全部 openStreams 即红）
      face.core.pushEvent('s-1', snapshot('Hello wor'));
      expect(textOf(await events.nextOf('event'))).toBe('Hello wor');
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(routeFrames).toEqual([]);
      // 路由自写：同形的 message_update 快照原样到达——不被剥成增量
      const frameOf = (text: string): SdkWireFrame =>
        ({ kind: 'event', sessionId: 's-1', seq: 0, event: snapshot(text) }) as unknown as SdkWireFrame;
      routeStream!.write(frameOf('Hello world, thi'));
      routeStream!.write(frameOf('Hello world, this is it'));
      for (let i = 0; i < 200 && routeFrames.length < 2; i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      expect(routeFrames.map(textOf)).toEqual(['Hello world, thi', 'Hello world, this is it']);
    } finally {
      controller.abort();
      await pump.catch(() => {});
      events.abort();
      detach();
    }
  });

  it('SSE sessionId 缺席 → 400（诚实拒——流未开）', async () => {
    const res = await fetch(`http://127.0.0.1:${info.tcp[0]!.port}/v1/events`, { headers: baseHeaders() });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'SDK_DECODE' });
  });

  it('SSE 未知会话 → 200 开流 + 流内 error 帧 + 流尽', async () => {
    const sse = await openSse(info.tcp[0]!.port, '?sessionId=nope', baseHeaders());
    expect(await sse.next()).toMatchObject({ kind: 'error', code: 'SESSION_NOT_FOUND' });
    expect(await sse.next()).toBeUndefined(); // 流收线
  });

  it('SSE hello 失败（游标非法）即收流：同会话他观众在场不误挂扇出', async () => {
    stub.setSession('s-1', 'open', [entry(0), entry(1)]);
    // 观众 A 先订阅成功——同会话多观众是支持形态（核内订阅态由 A 持有）
    const viewerA = await openSse(info.tcp[0]!.port, '?sessionId=s-1', baseHeaders());
    await viewerA.nextOf('replay-end');
    expect(face.core.isSubscribed('s-1')).toBe(true);
    // 观众 B 携越界 after（999 ≥ 高水位 2 → beyond-high-water）→ hello 失败
    const viewerB = await openSse(info.tcp[0]!.port, '?sessionId=s-1&after=999', baseHeaders());
    expect(await viewerB.next()).toMatchObject({ kind: 'hello', sessionId: 's-1' });
    expect(await viewerB.next()).toMatchObject({ kind: 'error', code: 'SDK_CURSOR_INVALID' });
    // B 的应答流应收线（服务端 res.end——EOF 达读者；核内全局订阅态因观众 A
    // 在场恒 true，不能作收流判据——否则 B 流被误挂扇出不收线，调用方
    // openLive 永久悬挂〔resolve 仅 replay-end、reject 仅流终结〕）
    expect(await viewerB.ended()).toBe(true);
    // B 不再收到 s-1 的直播事件帧（被拒订阅不得误收数据）
    face.core.pushEvent('s-1', { type: 'agent_start' });
    expect(await viewerB.nextOf('event')).toBeUndefined();
    // 观众 A 不受影响——既订阅者照常收直播
    expect(await viewerA.nextOf('event')).toMatchObject({ kind: 'event', sessionId: 's-1' });
    viewerA.abort();
  });

  it('流撤即退订：abort → 核订阅随撤（订阅生命周期与真观众同步）', async () => {
    stub.setSession('s-1', 'open');
    const sse = await openSse(info.tcp[0]!.port, '?sessionId=s-1', baseHeaders());
    await sse.nextOf('replay-end');
    expect(face.core.isSubscribed('s-1')).toBe(true);
    sse.abort();
    // 收线传播（服务端 close 事件异步达）——轮询至退订成立
    for (let i = 0; i < 50 && face.core.isSubscribed('s-1'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(face.core.isSubscribed('s-1')).toBe(false);
  });

  it('prompt-only 孤儿订阅即清（无 SSE 观众即撤——ask fail-closed 同步）', async () => {
    const r = await post('/v1/prompt', { messageId: 'm-1', content: '问' });
    expect(r.json).toMatchObject({ kind: 'ack', sessionId: 's-new' });
    expect(face.core.isSubscribed('s-new')).toBe(false); // 应答即撤（零观众）
  });

  it('prompt 时 SSE 在场则订阅保留', async () => {
    stub.setSession('s-1', 'open');
    const sse = await openSse(info.tcp[0]!.port, '?sessionId=s-1', baseHeaders());
    await sse.nextOf('replay-end');
    await post('/v1/prompt', { messageId: 'm-1', content: '问', sessionId: 's-1' });
    expect(face.core.isSubscribed('s-1')).toBe(true);
    sse.abort();
  });

  // sweep12 L1 竞态修的端到端回归锁（根因位 = wire-core handlePrompt fresh 路
  // ack emit 先于 onSubscribed）：SSE 末流撤订后同会话 POST prompt 时，自动
  // 订阅触发的未决 ask 重推发生在 POST 请求作用域内——ack 若晚于重推帧落
  // 收集器，200 体变 ask 帧（客户端丢 ack 回执）且观众同步守卫（首帧判 ack）
  // 被击穿：零观众空订阅残留 → 后续审批 ask fail-open 挂死（帧落空扇出腿、
  // promise 永悬）。修前实测：collected kinds = [ask, ack]、isSubscribed 残留
  // true、后续 askApproval 悬挂。
  it('SSE 末流撤订后同会话 prompt：200 体恒为 ack + 订阅即撤（未决 ask 重推不抢先）', async () => {
    stub.setSession('s-1', 'open');
    const sse = await openSse(info.tcp[0]!.port, '?sessionId=s-1', baseHeaders());
    await sse.nextOf('replay-end');
    // 在飞审批 ask：帧已达 SSE 流、未决账在册（重连重推语义的载体——promise
    // 不在本测试决，afterEach 的 stop→dispose 统一 unavailable 收场）
    void face.backend.askApproval!('s-1', { summary: '删文件' });
    expect(await sse.nextOf('ask')).toMatchObject({ kind: 'ask', sessionId: 's-1' });
    // 观众撤场：末流收线即撤核内订阅（未决 ask 保留在账——重连即重推）
    sse.abort();
    for (let i = 0; i < 50 && face.core.isSubscribed('s-1'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(face.core.isSubscribed('s-1')).toBe(false);
    // 交错形主体：同会话 POST prompt——ack 必须先于重推 ask 落收集器
    const r = await post('/v1/prompt', { messageId: 'm-1', content: '继续', sessionId: 's-1' });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ kind: 'ack', sessionId: 's-1', messageId: 'm-1', duplicate: false });
    // 零 SSE 观众即撤（守卫未被 ask 帧击穿——POST-only 孤儿订阅即清同律）
    expect(face.core.isSubscribed('s-1')).toBe(false);
    // 撤订后后续 ask fail-closed 即时收场（不挂死——空订阅残留的对照断言）
    await expect(face.backend.askApproval!('s-1', { summary: '后续' })).resolves.toBe('unavailable');
  });

  it('心跳静默填充：idle 超阈即 heartbeat 帧达流', async () => {
    stub.setSession('s-1', 'open');
    const sse = await openSse(info.tcp[0]!.port, '?sessionId=s-1', baseHeaders());
    await sse.nextOf('replay-end');
    const beat = await sse.nextOf('heartbeat'); // heartbeatIntervalMs=60——2s 窗内必达
    expect(beat).toMatchObject({ kind: 'heartbeat', sessionId: 's-1', runState: 'idle' });
    sse.abort();
  });

  it('TCP 三防线：非回环 Host → 403；跨源 Origin → 403（10.4 同律）', async () => {
    const host = await rawRequest({ port: info.tcp[0]!.port }, '/v1/sessions', {
      ...baseHeaders(),
      Host: 'evil.example.com:80',
    });
    expect(host.status).toBe(403);
    expect(JSON.parse(host.body)).toMatchObject({ code: 'SDK_FORBIDDEN' });
    const origin = await rawRequest({ port: info.tcp[0]!.port }, '/v1/sessions', {
      ...baseHeaders(),
      Origin: 'http://evil.example.com',
    });
    expect(origin.status).toBe(403);
  });

  it('sock 面接入：Unix socket 真请求过（免 Host/Origin 防线）；错 token 同拒 401', async () => {
    const ok = await rawRequest({ socketPath: info.socketPath }, '/v1/sessions', baseHeaders());
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body)).toMatchObject({ kind: 'sessions' });
    const bad = await rawRequest(
      { socketPath: info.socketPath },
      '/v1/sessions',
      baseHeaders({ authorization: 'Bearer x' }),
    );
    expect(bad.status).toBe(401);
  });

  it('陈旧 sock 死迹自动清再监听（活迹才上抛）', async () => {
    // beforeEach 已起 face（占住 sock）；再起第二枚撞活迹 → 启动失败上抛
    const face2 = createSdkHttpFace({
      config: { socketPath: info.socketPath },
      bridge: stub.bridge,
    });
    await expect(face2.start()).rejects.toThrow();
    await face2.stop().catch(() => {});
  });
});

describe('sdk/http 体限幅注入位', () => {
  it('bodyLimitBytes 小值注入生效（64B 档——/v1/decide 载体）', async () => {
    // 载体注记（2026-10-08 剪贴板附件批 03 §10.4 ①）：/v1/prompt 体帽升位
    // 32MiB 专属定值（per-verb 显式帽）后，面级缺省帽注入腿改走 /v1/decide
    // 载体——prompt 专属帽腿另立 amplification 例锁（不真发大包）
    const stub = makeBridge();
    const dir = await mkdtemp(join(tmpdir(), 'sdk-http-limit-'));
    const face = createSdkHttpFace({
      config: { socketPath: join(dir, 'x.sock'), tcp: { host: '127.0.0.1', port: 0 } },
      bridge: stub.bridge,
      bodyLimitBytes: 64,
    });
    const info = await face.start();
    try {
      const res = await fetch(`http://127.0.0.1:${info.tcp[0]!.port}/v1/decide`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sdk-protocol': '1',
          authorization: `Bearer ${face.token}`,
        },
        body: JSON.stringify({ approvalId: 'a', answer: 'approve', note: 'x'.repeat(128) }),
      });
      expect(res.status).toBe(413);
    } finally {
      await face.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('/v1/prompt 体帽 32MiB 定值：面级小帽注入不外渗到 prompt 端点（amplification 形——不真发大包）', async () => {
    // 03 §10.4 ① SDK 线同批扩形：prompt 专属帽 PROMPT_BODY_LIMIT_BYTES =
    // 32MiB（4 件 × 5MiB × base64 4/3 膨胀 + 文本余量）。面级注入 2048B 档
    // 下 8KiB prompt 载荷仍过深校验即证 per-verb 帽覆写生效（若沿用面级帽
    // 则 413 本例红）；对照 /v1/decide 仍按面级帽执法（小帽不因 prompt 扩形
    // 全局放宽）。定值另以常量断言锁死（32*1024*1024）
    expect(PROMPT_BODY_LIMIT_BYTES).toBe(32 * 1024 * 1024);
    const stub = makeBridge();
    const dir = await mkdtemp(join(tmpdir(), 'sdk-http-prompt-limit-'));
    const face = createSdkHttpFace({
      config: { socketPath: join(dir, 'x.sock'), tcp: { host: '127.0.0.1', port: 0 } },
      bridge: stub.bridge,
      bodyLimitBytes: 2048,
    });
    const info = await face.start();
    try {
      const post = async (path: string, body: string): Promise<{ status: number; body: unknown }> => {
        const res = await fetch(`http://127.0.0.1:${info.tcp[0]!.port}${path}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-sdk-protocol': '1',
            authorization: `Bearer ${face.token}`,
          },
          body,
        });
        const text = await res.text();
        return { status: res.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
      };
      // prompt：8KiB 载荷（超面级 2048B 帽、远低于 32MiB 专属帽）→ 合法形
      // 深校验过、受理成功 200（体帽不拦——载荷已过帽到达受理；修前红：413）
      const prompt = await post('/v1/prompt', JSON.stringify({ messageId: 'm-cap', content: 'x'.repeat(8192) }));
      expect(prompt.status).toBe(200);
      // 对照：decide 同载荷 → 面级帽 413（per-verb 判定不串档）
      const decide = await post(
        '/v1/decide',
        JSON.stringify({ approvalId: 'a', answer: 'approve', note: 'x'.repeat(8192) }),
      );
      expect(decide.status).toBe(413);
    } finally {
      await face.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('sdk/http 受理段注册码收容（67 轮批注——三传输同律：stdio/MCP 面同律完形）', () => {
  /**
   * 自起面装具：桥面 queryEntries 铸损形（受理腿真触达库面读位——hello 重放
   * 腿与 POST /v1/entries 腿共用此桥位）。其余桥面原样（会话宇宙走内存桩——
   * sessionStateOf 过 open 才触达 queryEntries，非 SESSION_NOT_FOUND 早退）。
   */
  async function corruptFace(errFactory: () => never): Promise<{
    face: SdkHttpFaceHandle;
    stub: BridgeStub;
    dir: string;
    headers: Record<string, string>;
    port: number;
  }> {
    const stub = makeBridge();
    stub.setSession('s-1', 'open', [entry(0)]);
    const bridge: SdkHttpBridge = {
      ...stub.bridge,
      queryEntries: errFactory as unknown as SdkHttpBridge['queryEntries'],
    };
    const dir = await mkdtemp(join(tmpdir(), 'sdk-http-contain-'));
    const face = createSdkHttpFace({
      config: { socketPath: join(dir, 'x.sock'), tcp: { host: '127.0.0.1', port: 0 } },
      bridge,
    });
    const info = await face.start();
    return {
      face,
      stub,
      dir,
      port: info.tcp[0]!.port,
      headers: {
        'content-type': 'application/json',
        'x-sdk-protocol': '1',
        authorization: `Bearer ${face.token}`,
      },
    };
  }

  it('锁1 POST 腿撞注册码：sendError 映射位码直出（修前红：兜底腿 text/plain 500 码丢失）', async () => {
    const rig = await corruptFace(() => {
      throw new BaseError('PERSIST_DATA_CORRUPT', '[PERSIST_DATA_CORRUPT] 测试铸损');
    });
    try {
      const res = await fetch(`http://127.0.0.1:${rig.port}/v1/entries`, {
        method: 'POST',
        headers: rig.headers,
        body: JSON.stringify({ sessionId: 's-1', since: 0 }),
      });
      const text = await res.text();
      // 修前红：fallbackOnRequestError 未发头腿 writeHead(500) text/plain
      // 'internal error'——注册码与帧形全丢（content-type 断言即红）
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(res.status).toBe(500); // PERSIST_DATA_CORRUPT 未列映射表 → ?? 500
      expect(JSON.parse(text)).toMatchObject({ kind: 'error', code: 'PERSIST_DATA_CORRUPT' });
    } finally {
      await rig.face.stop();
      await rm(rig.dir, { recursive: true, force: true });
    }
  });

  it('锁2 SSE 建流腿撞注册码：流内 error 帧理由载荷 + 优雅收线（修前红：裸拆线零理由）', async () => {
    const rig = await corruptFace(() => {
      throw new BaseError('PERSIST_DATA_CORRUPT', '[PERSIST_DATA_CORRUPT] 测试铸损');
    });
    let sse: SseReader | undefined;
    try {
      // after=-1 触发重放腿 → queryEntries 同步抛（此时 hello 帧已入流、头已发）
      sse = await openSse(rig.port, '?sessionId=s-1&after=-1', rig.headers);
      expect(await sse.next()).toMatchObject({ kind: 'hello', sessionId: 's-1' }); // hello 先达（帧序锚）
      // 修前红：异常逃逸 → headersSent 腿裸 destroy——error 帧永不达（nextOf 超时 undefined）
      const errFrame = await sse.nextOf('error');
      expect(errFrame).toMatchObject({ kind: 'error', sessionId: 's-1', code: 'PERSIST_DATA_CORRUPT' });
      // reason 帧后优雅收线（EOF 达读者——对照修前 destroy 形 ended()=false）
      expect(await sse.ended()).toBe(true);
    } finally {
      sse?.abort();
      await rig.face.stop();
      await rm(rig.dir, { recursive: true, force: true });
    }
  });

  it('锁3 非注册码裸 Error 维持锁：500 纯文本兜底形不变（收容律不吞真 bug 面）', async () => {
    const rig = await corruptFace(() => {
      throw new Error('真 bug 面');
    });
    try {
      const res = await fetch(`http://127.0.0.1:${rig.port}/v1/entries`, {
        method: 'POST',
        headers: rig.headers,
        body: JSON.stringify({ sessionId: 's-1', since: 0 }),
      });
      const text = await res.text();
      expect(res.status).toBe(500);
      expect(res.headers.get('content-type')).toContain('text/plain'); // 兜底契约不变
      expect(text).toBe('internal error');
    } finally {
      await rig.face.stop();
      await rm(rig.dir, { recursive: true, force: true });
    }
  });

  it('锁4 原型链名错误码不把函数传给 res.writeHead：httpStatusOf 走自有键回落 500（收官复审扫尾批①）', async () => {
    const protoCode = 'toString';
    const rig = await corruptFace(() => {
      throw new BaseError(protoCode, '原型链码名测试');
    });
    try {
      const res = await fetch(`http://127.0.0.1:${rig.port}/v1/entries`, {
        method: 'POST',
        headers: rig.headers,
        body: JSON.stringify({ sessionId: 's-1', since: 0 }),
      });
      // 修前 HTTP_STATUS_BY_CODE['toString'] 查出函数对象传给 res.writeHead 抛 ERR_INVALID_ARG_TYPE
      expect(res.status).toBe(500);
      expect(await res.json()).toMatchObject({ kind: 'error', code: protoCode });
    } finally {
      await rig.face.stop();
      await rm(rig.dir, { recursive: true, force: true });
    }
  });
});
