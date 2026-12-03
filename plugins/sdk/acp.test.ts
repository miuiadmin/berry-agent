/**
 * core:sdk/acp 面协议级测试（03 §10.6 第四形态·CLI/SDK 进化批 A3）。
 *
 * 协议级全注入（mcp.test.ts 同族纪律）：假装配桥（内存会话宇宙）+
 * PassThrough 传输对——受理/admit/先决门语义全走真协议核单源，桥面只兑现
 * 内存宇宙；直播腿经 backend.onEnvelope 注入（UiBackend 契约位——与生产
 * conversation-stack onEvent 同入口）。
 *
 * 词面锚定（官方 v1 schema 核验位）：session/request_permission 带前缀、
 * permission option kind = allow_always（非 always_allow）、stopReason 闭集
 * （end_turn/cancelled）——断言按官方词面锁，防映射层漂移。
 */
import { PassThrough, Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';

import type { SdkDurableEntry } from '../../src/channels/index.js';
import { BaseError, type AgentEvent } from '../../src/contracts/index.js';

import { runAcpFace, type AcpFaceHandle, type AcpFaceOptions, type PromptSettled } from './acp.js';
import type { SdkHttpBridge } from './types.js';

/** ACP 扩展反域名命名空间常量（测试夹具侧字面，对齐 03 §10.6 2026-12-04 彻底收官批甲） */
const EXT_PREFIX = 'io.github.miuiadmin.berry-agent';
const EXT_MODELS_KEY = `${EXT_PREFIX}/models`;
const EXT_CONFIG_OPTIONS_KEY = `${EXT_PREFIX}/configOptions`;
const EXT_SET_MODEL_CAP_KEY = `${EXT_PREFIX}/set_model`;
const EXT_SET_MODEL_METHOD = `_${EXT_PREFIX}/set_model`;

/** JSON-RPC 出站帧形（应答/通知/服务端请求三类断言面） */
interface RpcMessage {
  jsonrpc: string;
  id?: number | string | null;
  method?: string;
  params?: {
    sessionId?: string;
    update?: { sessionUpdate?: string; [key: string]: unknown };
    toolCall?: { toolCallId?: string; title?: string; kind?: string; rawInput?: unknown };
    options?: Array<{ optionId: string; kind: string }>;
    [key: string]: unknown;
  };
  result?: unknown;
  error?: { code: number; message: string; data?: { code?: string; sessionId?: string } };
}

/** 内存会话事件（假桥宇宙） */
interface MemEvent {
  type: string;
  seq: number;
  time: number;
  data: unknown;
}

let idSeq = 0;

/**
 * 背压受控 sink（写出背压测试——确定性注入面）：highWaterMark 1 + 写回调
 * 挂起 → 每次 write 恒返 false（塞写形）；块滞 `held` 账不入 `received`；
 * release() 冲出全部挂起块并放 drain 事件——drain 恢复冲刷的断言面。
 */
class GatedSink extends Writable {
  private readonly held: Array<{ chunk: string; cb: (error?: Error | null) => void }> = [];
  readonly received: string[] = [];
  /** 累计达 _write 的块数（含挂起——「死面零再写」断言面） */
  writeCount = 0;

  constructor() {
    super({ highWaterMark: 1 });
  }

  get heldCount(): number {
    return this.held.length;
  }

  override _write(chunk: Buffer, _encoding: BufferEncoding, cb: (error?: Error | null) => void): void {
    this.writeCount++;
    this.held.push({ chunk: chunk.toString('utf8'), cb });
  }

  /** 冲出挂起块（回调全放——缓冲清空）+ 放 drain（手工事件——Node 自动腿之外的双保险） */
  release(): void {
    const held = this.held.splice(0);
    for (const { chunk, cb } of held) {
      this.received.push(chunk);
      cb(null);
    }
    this.emit('drain');
  }
}

/** rig 选项（背压/多连接复用注入面——缺省全 PassThrough 直通形） */
interface RigOpts {
  /** 入站流替换位（同流 socket 形断言面——与 output 传同一流实例） */
  readonly input?: PassThrough;
  /** 出站流替换位（GatedSink 注入——背压确定性） */
  readonly output?: Writable;
  /** 后端 id 注入位（多连接复用形——唯一档断言面） */
  readonly backendId?: string;
  /** 写出背压 drain 超帽注入位（缺省 5s——测试确定性缩短） */
  readonly writeDrainTimeoutMs?: number;
  /** 聚合端契约模型轴三腿注入位（set_model / set_config_option 面测试——缺席即扩展面隐藏） */
  readonly modelLegs?: Pick<AcpFaceOptions, 'modelCatalog' | 'modelOf' | 'setModelSpec'>;
  /** 诊断日志捕获位（face 的 log 注入——拒收留痕断言面） */
  readonly log?: (message: string) => void;
  /** 聚合端扩展腿注入位（resume / list / set_mode 三腿——缺席即扩展面隐藏 -32601） */
  readonly sessionLegs?: Pick<AcpFaceOptions, 'resumeSession' | 'listSessions' | 'setSandboxMode'>;
  /** 会话铸造位注入位（createSession 抛出形的断言面——缺席用缺省铸造） */
  readonly createSession?: AcpFaceOptions['createSession'];
  /** prompt 受理拒收注入位（桥 submitPrompt 抛 status 400——协议核受理拒帧的断言面） */
  readonly rejectPrompt?: Error;
  /** getEntries 抛错注入位（桥 queryEntries 抛非 400——协议核上抛后由面收容折帧的断言面） */
  readonly rejectEntries?: Error;
  /**
   * 直播订阅挂接失败注入位（只作用在重放读面之后——恰在 session/load 的 hello 腿上）：
   * 'cursor' = 高水位报 0（hello 帧先出、随后的游标被拒错帧走直播路由——协议核的真实拒订序；
   * 生产序里 after 恒小于高水位、当前不触发，本形是防御面的锁）；
   * 'throw' = highWaterOf 抛（协议核在 hello 帧之前抛、被面收容为错误帧）
   */
  readonly breakLiveSubscribe?: 'cursor' | 'throw';
  /**
   * durable 查重强制命中位：对任何 messageId 都回该会话首条消息的内容键——协议核随即
   * 判 duplicate 并回 duplicate 回执（键每问唯一的生产码面到不了这一档；锁的是「面收
   * duplicate 回执即答、不入晚应答桶」这条防御位）
   */
  readonly duplicateFromDurable?: boolean;
  /** 附件库读腿注入位（session/load 重放带图消息——2026-12-03 挂账清零批甲；缺席 = 读腿缺席降级档） */
  readonly readAttachment?: AcpFaceOptions['readAttachment'];
  /**
   * 自动消费（缺省开——2026-12-03 挂账清零批乙）：r.emit(agent_end) 到达时若该会话尚有未消费的
   * 挂起 prompt，先补发驱动真会发的 message_end（种子入列——每次 run 起跑必经 pushAll）。合成
   * 直播夹具此前省了这一步；消费对账落地后，「未消费 ⇒ 不结算」成为面语义，旧行为锁须补上。
   * 消费时序类新锁置 false 自控。
   */
  readonly autoConsume?: boolean;
  /** 逐条提交回执注入位（乙——回执兜底锁；缺席 = 无兜底） */
  readonly subscribePromptSettled?: AcpFaceOptions['subscribePromptSettled'];
  /** 队列/等位撤回注入位（2026-12-04 彻底收官批乙①） */
  readonly withdrawQueuedPrompt?: AcpFaceOptions['withdrawQueuedPrompt'];
  /** 跨连接会话中断协同广播订阅位（2026-12-04 彻底收官批乙②） */
  readonly subscribeSessionInterrupted?: AcpFaceOptions['subscribeSessionInterrupted'];
}

/** 测试速记：假桥 + 传输对 + 出站帧账（应答/通知/服务端请求三分账） */
function rig(opts: RigOpts = {}) {
  const input = opts.input ?? new PassThrough();
  const output = opts.output ?? new PassThrough();
  const messages: RpcMessage[] = [];
  const waiters = new Map<number | string, (m: RpcMessage) => void>();
  let buf = '';
  if (output instanceof PassThrough && !Object.is(input, output)) {
    output.setEncoding('utf8');
    output.on('data', (chunk: string) => {
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (line.length === 0) continue;
        const msg = JSON.parse(line) as RpcMessage;
        messages.push(msg);
        if (msg.id !== undefined && msg.id !== null) {
          const waiter = waiters.get(msg.id);
          if (waiter !== undefined) {
            waiters.delete(msg.id);
            waiter(msg);
          }
        }
      }
    });
  }

  const sessions = new Map<string, MemEvent[]>();
  /** 进程内已收口会话集（sessionStateOf = 'closed' 的假桥宇宙位——dismantle 态钉位形） */
  const closedSessions = new Set<string>();
  const createdCWds = new Map<string, string>();
  const interrupted: string[] = [];
  let entriesServed = false; // getEntries 读面已服务位（直播订阅挂接失败注入的相位判据）

  const bridge: SdkHttpBridge = {
    submitPrompt: (submit) => {
      // 受理拒收注入（host 受理链 400 拒收形——协议核折 SDK_SUBMIT_REJECTED 错误帧）
      if (opts.rejectPrompt !== undefined) throw opts.rejectPrompt;
      let sid = submit.sessionId;
      if (sid === undefined) {
        sid = `s-${sessions.size + 1}`;
        sessions.set(sid, []);
      }
      const log = sessions.get(sid)!;
      log.push({
        type: 'user/message',
        seq: log.length,
        time: 1,
        data: { content: submit.content, dedupeKey: submit.messageId, source: 'channel:sdk' },
      });
      return { sessionId: sid, routedChannel: 'followUp' };
    },
    lookupDedupeKey: (sessionId, messageId) => {
      const stored = (sessions.get(sessionId) ?? []).filter((e) => e.type === 'user/message');
      const hit = opts.duplicateFromDurable
        ? stored[0]
        : stored.find((e) => (e.data as { dedupeKey?: string }).dedupeKey === messageId);
      if (hit === undefined) return undefined;
      const data = hit.data as { dedupeKey?: string; content?: unknown };
      return typeof data.content === 'string' ? data.content : '';
    },
    interruptSession: (sessionId) => interrupted.push(sessionId),
    queryEntries: (sessionId, since) => {
      if (opts.rejectEntries !== undefined) throw opts.rejectEntries;
      entriesServed = true;
      const log = sessions.get(sessionId) ?? [];
      const entries: SdkDurableEntry[] = log
        .filter((e) => e.seq > since && e.seq < log.length)
        .map((e) => ({ type: e.type, seq: e.seq, time: e.time, data: e.data }));
      return { entries };
    },
    listSessions: () => [],
    countSessions: () => 0,
    highWaterOf: (sessionId) => {
      // 重放读面已服务后再抛 = 恰在 session/load 的直播订阅挂接（hello）腿上失败
      if (entriesServed && opts.breakLiveSubscribe === 'throw') throw new Error('boom-hello');
      if (entriesServed && opts.breakLiveSubscribe === 'cursor') return 0;
      return sessions.get(sessionId)?.length;
    },
    sessionStateOf: (sessionId) =>
      closedSessions.has(sessionId) ? 'closed' : sessions.has(sessionId) ? 'open' : 'missing',
    retryProbeOf: () => null,
  };

  const face: AcpFaceHandle = runAcpFace({
    io: { input, output },
    bridge,
    createSession:
      opts.createSession ??
      ((cwd) => {
        const sid = `s-new-${sessions.size + 1}`;
        sessions.set(sid, []);
        createdCWds.set(sid, cwd);
        return sid;
      }),
    serverInfo: { name: 'berry-agent', version: 'test' },
    ...(opts.backendId !== undefined ? { backendId: opts.backendId } : {}),
    ...(opts.writeDrainTimeoutMs !== undefined ? { writeDrainTimeoutMs: opts.writeDrainTimeoutMs } : {}),
    ...(opts.modelLegs ?? {}),
    ...(opts.sessionLegs ?? {}),
    ...(opts.log !== undefined ? { log: opts.log } : {}),
    ...(opts.readAttachment !== undefined ? { readAttachment: opts.readAttachment } : {}),
    ...(opts.subscribePromptSettled !== undefined ? { subscribePromptSettled: opts.subscribePromptSettled } : {}),
    ...(opts.withdrawQueuedPrompt !== undefined ? { withdrawQueuedPrompt: opts.withdrawQueuedPrompt } : {}),
    ...(opts.subscribeSessionInterrupted !== undefined
      ? { subscribeSessionInterrupted: opts.subscribeSessionInterrupted }
      : {}),
  });

  return {
    face,
    input,
    output,
    messages,
    sessions,
    closed: closedSessions,
    createdCWds,
    interrupted,
    /** 发请求并等该 id 应答 */
    ask: (method: string, params?: unknown): Promise<RpcMessage> =>
      new Promise((resolve) => {
        const id = ++idSeq;
        waiters.set(id, resolve);
        input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      }),
    /** 应答服务端→客户端请求（request_permission 等） */
    respond: (id: string, result: unknown): void => {
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
    },
    /** 以 JSON-RPC error 拒答服务端→客户端请求（request_permission 等） */
    respondError: (id: string, code: number, message: string): void => {
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
    },
    notify: (method: string, params?: unknown): void => {
      input.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
    },
    sendRaw: (line: string): void => {
      input.write(`${line}\n`);
    },
    /** 直播事件注入（UiBackend.onEnvelope 生产入口同位——focused 位生产由核传） */
    emit: (sessionId: string, event: AgentEvent): void => {
      // 自动消费（RigOpts.autoConsume 注）：终态事件到达前把未消费挂起件补记为已消费——
      // 驱动真序是「message_end(种子) → … → agent_end」，合成夹具从 agent_start 起步省了首步
      if (opts.autoConsume !== false && (event.type === 'agent_end' || event.type === 'retry_wait_end')) {
        for (const entry of sessions.get(sessionId) ?? []) {
          if (entry.type !== 'user/message') continue;
          face.backend.onEnvelope?.(
            {
              sessionId,
              event: {
                type: 'message_end',
                message: {
                  role: 'user',
                  content: '',
                  timestamp: 0,
                  dedupeKey: (entry.data as { dedupeKey: string }).dedupeKey,
                },
              },
            },
            true,
          );
        }
      }
      face.backend.onEnvelope?.({ sessionId, event }, true);
    },
    tick: async (): Promise<void> => {
      await new Promise((resolve) => setImmediate(resolve));
    },
    end: (): void => {
      input.end();
    },
  };
}

/** 先 initialize + session/new 起手（多数用例公共序） */
async function bootSession(opts: RigOpts = {}): Promise<ReturnType<typeof rig> & { sessionId: string }> {
  const r = rig(opts);
  const init = await r.ask('initialize', { protocolVersion: 1, clientCapabilities: {} });
  expect(init.error).toBeUndefined();
  const created = await r.ask('session/new', { cwd: '/tmp/ws', mcpServers: [] });
  const sessionId = (created.result as { sessionId: string }).sessionId;
  return { ...r, sessionId };
}

describe('ACP 面：initialize（握手与能力位）', () => {
  it('protocolVersion 已知值回显 + 能力位诚实（loadSession/image 在场、未承载位缺席）', async () => {
    const r = rig();
    const resp = await r.ask('initialize', { protocolVersion: 1, clientCapabilities: {} });
    const result = resp.result as {
      protocolVersion: number;
      agentCapabilities: Record<string, unknown>;
      agentInfo: { name: string };
    };
    expect(result.protocolVersion).toBe(1);
    expect(result.agentCapabilities.loadSession).toBe(true);
    expect((result.agentCapabilities.promptCapabilities as { image: boolean }).image).toBe(true);
    expect(result.agentCapabilities.promptCapabilities).not.toHaveProperty('audio');
    expect(result.agentInfo.name).toBe('berry-agent'); // 对外声明值位
    // 会话能力位按注入腿在场如实声明（能力位转报批注丁）：无腿宿主整个键缺席
    expect(result.agentCapabilities).not.toHaveProperty('sessionCapabilities');
  });

  it('sessionCapabilities 按注入腿在场如实声明（resume ⇔ resumeSession、list ⇔ listSessions；声明 ⇔ 受理）', async () => {
    const both = rig({
      sessionLegs: {
        resumeSession: () => {},
        listSessions: () => ({ ok: true as const, sessions: [], nextCursor: null }),
        setSandboxMode: () => {},
      },
    });
    const bothResult = (await both.ask('initialize', { protocolVersion: 1 })).result as {
      agentCapabilities: Record<string, Record<string, unknown>>;
    };
    expect(bothResult.agentCapabilities.sessionCapabilities).toEqual({ resume: {}, list: {} });
    both.end();

    const listOnly = rig({
      sessionLegs: { listSessions: () => ({ ok: true as const, sessions: [], nextCursor: null }) },
    });
    const listOnlyResult = (await listOnly.ask('initialize', { protocolVersion: 1 })).result as {
      agentCapabilities: Record<string, Record<string, unknown>>;
    };
    expect(listOnlyResult.agentCapabilities.sessionCapabilities).toEqual({ list: {} }); // 只有 list：不虚报 resume
    // 未声明即不受理——声明 ⇔ 受理自本批同源同判
    expect((await listOnly.ask('session/resume', { sessionId: 's-1' })).error?.code).toBe(-32601);
    listOnly.end();

    const resumeOnly = rig({ sessionLegs: { resumeSession: () => {} } });
    const resumeOnlyResult = (await resumeOnly.ask('initialize', { protocolVersion: 1 })).result as {
      agentCapabilities: Record<string, Record<string, unknown>>;
    };
    expect(resumeOnlyResult.agentCapabilities.sessionCapabilities).toEqual({ resume: {} }); // 只有 resume：不虚报 list
    expect((await resumeOnly.ask('session/list', {})).error?.code).toBe(-32601);
    resumeOnly.end();
  });

  it('hapi berry 适配路的调用序不受能力位转报影响：loadSession 能力位恒在、session/load 续接在册会话、不在册即错（调用方回落新会话）', async () => {
    // hapi 0.36.5 的 berry 适配路（establishAcpSession）以 session/load 续接、失败回落 newSession，
    // 不读 resume·list 能力位——本序覆盖它对 berry 的续接相关依赖面（prompt / cancel 另有既有用例），
    // 能力位转报不得改变其结果。注：本用例先 new 后 load（会话在本进程内铸出）；hapi 实序是
    // 先 load、不在册再回落 new，且每次 load 都发生在新 spawn 的进程里
    const r = await bootSession();
    const init = (await r.ask('initialize', { protocolVersion: 1 })).result as {
      agentCapabilities: { loadSession: boolean; sessionCapabilities: Record<string, unknown> };
    };
    expect(init.agentCapabilities.loadSession).toBe(true);
    // hapi 的 load / new 实发形：携 cwd 与空 mcpServers
    expect((await r.ask('session/load', { sessionId: 'no-such', cwd: '/tmp/ws', mcpServers: [] })).error?.code).toBe(
      -32002,
    ); // 回落判据：出错即回落新会话
    // 零事件会话的同进程形：重放为空、应答成功（跨进程形恒 -32002——即上面的回落判据；dist 级冒烟覆盖）
    expect(
      (await r.ask('session/load', { sessionId: r.sessionId, cwd: '/tmp/ws', mcpServers: [] })).error,
    ).toBeUndefined();
    // 落一条历史后再载：重放外发（hapi 侧抑制显示）+ 直播订阅挂接
    r.sessions.get(r.sessionId)!.push({
      type: 'user/message',
      seq: 0,
      time: 1,
      data: { content: '史', dedupeKey: 'k-hapi', source: 'user' },
    });
    const before = r.messages.length;
    expect(
      (await r.ask('session/load', { sessionId: r.sessionId, cwd: '/tmp/ws', mcpServers: [] })).error,
    ).toBeUndefined();
    const replayed = r.messages
      .slice(before)
      .filter((m) => m.method === 'session/update')
      .map((m) => (m.params!.update as { sessionUpdate?: string }).sessionUpdate);
    expect(replayed).toContain('user_message_chunk');
    expect(r.face.core.isSubscribed(r.sessionId)).toBe(true);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('未知版本回服务端缺省（回显制——最新支持版 1）', async () => {
    const r = rig();
    const resp = await r.ask('initialize', { protocolVersion: 99 });
    expect((resp.result as { protocolVersion: number }).protocolVersion).toBe(1);
  });

  it('initialize 先行律：未初始化请求 -32600（官方「initialize 之前的请求」档——不带 data）', async () => {
    const r = rig();
    const resp = await r.ask('session/new', { cwd: '/tmp/ws' });
    expect(resp.error?.code).toBe(-32600);
    expect(resp.error?.data).toBeUndefined();
    // 通知形不出应答帧，只留诊断日志
    const logs: string[] = [];
    const quiet = rig({ log: (message) => logs.push(message) });
    quiet.notify('session/new', { cwd: '/tmp/ws' });
    await quiet.tick();
    expect(quiet.messages.length).toBe(0);
    expect(logs.some((line) => line.includes('未初始化拒收'))).toBe(true);
    quiet.end();
    r.end();
  });
});

describe('ACP 面：session/new（cwd 受理律 + mcpServers 拒收形）', () => {
  it('cwd 受理 → 会话铸造（createSession 收归一 cwd）', async () => {
    const r = rig();
    await r.ask('initialize', { protocolVersion: 1 });
    const resp = await r.ask('session/new', { cwd: '/tmp/project-x' });
    const sessionId = (resp.result as { sessionId: string }).sessionId;
    expect(typeof sessionId).toBe('string');
    expect(r.createdCWds.get(sessionId)).toBe('/tmp/project-x');
  });

  it('cwd 非绝对/缺席 = -32602（官方 MUST absolute）', async () => {
    const r = rig();
    await r.ask('initialize', { protocolVersion: 1 });
    expect((await r.ask('session/new', { cwd: 'relative/path' })).error?.code).toBe(-32602);
    expect((await r.ask('session/new', {})).error?.code).toBe(-32602);
  });

  it('mcpServers 非空 = -32602 拒收 + 指路（v1 有意边界）；缺席/空数组受理', async () => {
    const r = rig();
    await r.ask('initialize', { protocolVersion: 1 });
    const rejected = await r.ask('session/new', {
      cwd: '/tmp/ws',
      mcpServers: [{ name: 'fs', command: '/bin/mcp', args: [] }],
    });
    expect(rejected.error?.code).toBe(-32602);
    expect(rejected.error?.message).toContain('插件');
    expect((await r.ask('session/new', { cwd: '/tmp/ws', mcpServers: [] })).result).toBeDefined();
    expect((await r.ask('session/new', { cwd: '/tmp/ws-2' })).result).toBeDefined();
  });
});

describe('ACP 面：session/prompt（晚应答 + 直播映射）', () => {
  it('完整 turn：chunk 流 + 工具族投影 + agent_end(completed) → end_turn', async () => {
    const r = await bootSession();
    const promptPromise = r.ask('session/prompt', {
      sessionId: r.sessionId,
      prompt: [{ type: 'text', text: '分析一下' }],
    });
    await r.tick();
    // 直播序（onEnvelope 注入——message_update delta 形）
    r.emit(r.sessionId, { type: 'agent_start' });
    r.emit(r.sessionId, { type: 'message_start', role: 'assistant' });
    r.emit(r.sessionId, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [{ type: 'text', text: '开始分析' }],
        usage: undefined,
        stopReason: 'stop',
        timestamp: 1,
      } as never,
    });
    r.emit(r.sessionId, {
      type: 'tool_execution_start',
      toolCallId: 'call-1',
      name: 'read_file',
      arguments: { path: '/tmp/ws/a.ts' },
    });
    r.emit(r.sessionId, {
      type: 'tool_execution_end',
      toolCallId: 'call-1',
      result: { content: [{ type: 'text', text: '文件内容' }] },
    });
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed', stopReason: 'stop' });
    const resp = await promptPromise;
    // 晚应答：stopReason end_turn（completed 映射）
    expect(resp.result).toEqual({ stopReason: 'end_turn' });
    // 通知投影序锁
    const updates = r.messages
      .filter((m) => m.method === 'session/update' && m.params?.sessionId === r.sessionId)
      .map((m) => m.params!.update as { sessionUpdate: string; [k: string]: unknown });
    const kinds = updates.map((u) => u.sessionUpdate);
    expect(kinds).toContain('agent_message_chunk');
    expect(kinds).toContain('tool_call');
    expect(kinds).toContain('tool_call_update');
    // tool_call 形锁（官方词面：toolCallId/title/kind/status）
    const toolCall = updates.find((u) => u.sessionUpdate === 'tool_call') as unknown as {
      toolCallId: string;
      title: string;
      kind: string;
      status: string;
    };
    expect(toolCall).toMatchObject({ toolCallId: 'call-1', title: 'read_file', kind: 'read', status: 'pending' });
    // 工具收口：completed + content 投影
    const done = updates.filter((u) => u.sessionUpdate === 'tool_call_update').pop() as unknown as {
      status: string;
      content: Array<{ type: string; content: { text: string } }>;
    };
    expect(done.status).toBe('completed');
    expect(done.content[0]?.content.text).toBe('文件内容');
  });

  it('thinking 块 → agent_thought_chunk（分立词面）', async () => {
    const r = await bootSession();
    const p = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'q' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'message_start', role: 'assistant' });
    r.emit(r.sessionId, {
      type: 'message_update',
      role: 'assistant',
      partial: { role: 'assistant', content: [{ type: 'thinking', thinking: '先想一步' }] } as never,
    });
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    await p;
    const kinds = r.messages
      .filter((m) => m.method === 'session/update')
      .map((m) => (m.params!.update as { sessionUpdate: string }).sessionUpdate);
    expect(kinds).toContain('agent_thought_chunk');
  });

  it('agent_end(failed) 只是持有 → retry_wait_end(exhausted) 才错误应答（非 stopReason——错误面两分）', async () => {
    const r = await bootSession();
    const p = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'q' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', errorMessage: '上游 500' });
    // 持有档：failed 的 agent_end 不即答——驱动在可重试失败后先外推它（2026-12-03 批壬）
    await r.tick();
    await r.tick();
    const settledEarly = r.messages.some(
      (m) => m.method === undefined && m.id !== undefined && m.id !== null && m.error !== undefined,
    );
    expect(settledEarly).toBe(false); // 修前在此处已回 -32603
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' });
    const resp = await p;
    expect(resp.error?.code).toBe(-32603);
    expect(resp.error?.message).toContain('上游 500');
  });

  it('未知会话 = 会话资源错（-32002 + data.sessionId + data.code SESSION_NOT_FOUND）', async () => {
    const r = rig();
    await r.ask('initialize', { protocolVersion: 1 });
    const resp = await r.ask('session/prompt', {
      sessionId: 's-nope',
      prompt: [{ type: 'text', text: 'q' }],
    });
    expect(resp.error?.code).toBe(-32002);
    expect(resp.error?.data).toEqual({ sessionId: 's-nope', code: 'SESSION_NOT_FOUND' });
  });

  it('image 内容块受理（promptCapabilities.image 的兑现）+ 不支持类型拒 -32602', async () => {
    const r = await bootSession();
    const bad = await r.ask('session/prompt', {
      sessionId: r.sessionId,
      prompt: [{ type: 'audio', data: 'x', mimeType: 'audio/wav' }],
    });
    expect(bad.error?.code).toBe(-32602);
    // image 形受理（ack 后挂 pending——正常晚应答序）
    const p = r.ask('session/prompt', {
      sessionId: r.sessionId,
      prompt: [
        { type: 'text', text: '看图' },
        { type: 'image', data: 'aGk=', mimeType: 'image/png' },
      ],
    });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    expect((await p).result).toEqual({ stopReason: 'end_turn' });
    // 受理事实：durable 落 user/message（假桥宇宙账）
    const userEntry = r.sessions.get(r.sessionId)?.find((e) => e.type === 'user/message');
    expect(userEntry).toBeDefined();
  });

  // —— 03 §10.6 2026-12-03「ACP 挂账清零批」乙：prompt 应答时点 = 消费该输入的 run 段终态 + 逐条提交回执兜底 ——
  /** 发一条 prompt 并返回 { id, messageId, promise }（messageId 取自假桥宇宙的 durable dedupeKey） */
  async function askPrompt(
    r: Awaited<ReturnType<typeof bootSession>>,
  ): Promise<{ messageId: string; promise: Promise<RpcMessage> }> {
    const before = r.sessions.get(r.sessionId)?.length ?? 0;
    const promise = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '问' }] });
    await r.tick();
    const entry = r.sessions.get(r.sessionId)![before]!;
    return { messageId: (entry.data as { dedupeKey: string }).dedupeKey, promise };
  }
  /** 驱动消费该输入时真发的 message_end（user 消息原样携 dedupeKey） */
  const consumedEventOf = (messageId: string): AgentEvent => ({
    type: 'message_end',
    message: { role: 'user', content: '问', timestamp: 1, dedupeKey: messageId },
  });
  /** 结算是否已落定（不悬挂判据——不给悬挂用例 15s） */
  const settledWithin = (promise: Promise<unknown>, ms = 150): Promise<boolean> =>
    Promise.race([
      promise.then(
        () => true,
        () => true,
      ),
      new Promise<false>((resolve) => setTimeout(() => resolve(false), ms)),
    ]);

  it('乙·已消费结算：message_end(同键) → agent_end(completed) → end_turn', async () => {
    const r = await bootSession({ autoConsume: false });
    const { messageId, promise } = await askPrompt(r);
    r.emit(r.sessionId, consumedEventOf(messageId));
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    expect((await promise).result).toEqual({ stopReason: 'end_turn' });
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('乙·未消费留存：段内未消费的挂起件不在该段终态应答——后续段消费它之后才 end_turn（判别面锁——跨段留队形的面语义）', async () => {
    const r = await bootSession({ autoConsume: false });
    const first = await askPrompt(r);
    const second = await askPrompt(r);
    // 第一段：只消费第一问 → 第一段终态只结算第一问
    r.emit(r.sessionId, consumedEventOf(first.messageId));
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    expect((await first.promise).result).toEqual({ stopReason: 'end_turn' });
    // 第二问此刻仍未应答（消费对账律：未消费 ⇒ 不结算——面语义判别位；旧面此形齐答 end_turn）
    expect(await settledWithin(second.promise)).toBe(false);
    // 续跑段：驱动消费第二问（message_end）→ 该段终态结算
    r.emit(r.sessionId, { type: 'agent_start' });
    r.emit(r.sessionId, consumedEventOf(second.messageId));
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    expect((await second.promise).result).toEqual({ stopReason: 'end_turn' });
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('乙·他源 user 消息不误认：异键 / 非 user 角色的 message_end 不标记消费；未消费件随 aborted 答「输入未被处理」', async () => {
    const r = await bootSession({ autoConsume: false });
    const { messageId, promise } = await askPrompt(r);
    // 同会话他源输入（TUI 等送话——无同键）
    r.emit(r.sessionId, { type: 'message_end', message: { role: 'user', content: '别的话', timestamp: 1 } });
    r.emit(r.sessionId, {
      type: 'message_end',
      message: { role: 'user', content: '', timestamp: 1, dedupeKey: 'acp-other' },
    });
    // 非 user 角色携同键（防御形——消费标记只认 user 消息；助手消息类型无 dedupeKey 字段，故整体断言）
    r.emit(r.sessionId, {
      type: 'message_end',
      message: { role: 'assistant', content: [], timestamp: 1, dedupeKey: messageId },
    } as unknown as AgentEvent);
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    expect(await settledWithin(promise)).toBe(false); // 未被误认消费 → completed 不结算
    // aborted：叫停不续跑——未消费件仍在驱动待发队列，答「输入未被处理」（落码冷读清偿——修前答 cancelled）
    r.emit(r.sessionId, { type: 'agent_end', status: 'aborted' });
    const abortedResp = await promise;
    expect(abortedResp.error?.code).toBe(-32603);
    expect(abortedResp.error?.message).toContain('输入未被处理');
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  /** 回执 error 档未消费件的提示句（被测面的用户面文案——夹具侧字面） */
  const UNPROCESSED_HINT = '（本条未被处理——若仍留在会话队列，将随下一条输入一并处理；勿自动重发）';
  /** 起带回执注入位的会话（initialize + session/new 起手）；settle() 手工发回执 */
  async function bootWithSettlement(opts: Omit<RigOpts, 'autoConsume' | 'subscribePromptSettled'> = {}) {
    let listener: ((settled: PromptSettled) => void) | undefined;
    let unsubscribed = 0;
    const r = await bootSession({
      ...opts,
      autoConsume: false,
      subscribePromptSettled: (l) => {
        listener = l;
        return () => {
          unsubscribed += 1;
        };
      },
    });
    return {
      r,
      sessionId: r.sessionId,
      get unsubscribed() {
        return unsubscribed;
      },
      settle: (messageId: string, status: string, message?: string): void => {
        listener!({ sessionId: r.sessionId, messageId, status, ...(message !== undefined ? { message } : {}) });
      },
    };
  }

  it('乙·回执兜底八形', async () => {
    // ① 已结算幂等忽略：事件链已结算 A → A 的回执迟到到达零动作（不重复应答、
    //    **不动桶内其余挂起件**——早退失效时 splice(-1) 会切走别的挂起件并错答）
    {
      const { r, settle } = await bootWithSettlement();
      const first = await askPrompt(r);
      const second = await askPrompt(r);
      r.emit(r.sessionId, consumedEventOf(first.messageId));
      r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
      expect((await first.promise).result).toEqual({ stopReason: 'end_turn' });
      expect(await settledWithin(second.promise)).toBe(false); // 第二问仍挂起（未消费不结算）
      const before = r.messages.length;
      settle(first.messageId, 'completed'); // 第一问的回执迟到（其 run promise 在续跑段后才结算）
      await r.tick();
      expect(r.messages.length).toBe(before); // 零重复应答、第二问未被误答
      expect(await settledWithin(second.promise)).toBe(false);
      // 第二问由续跑段消费后正常结算
      r.emit(r.sessionId, consumedEventOf(second.messageId));
      r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
      expect((await second.promise).result).toEqual({ stopReason: 'end_turn' });
      // 桶已清空后的迟到回执（最常见形——正常完成的回执恒晚于事件链结算）同样零动作
      const settledCount = r.messages.length;
      expect(() => settle(second.messageId, 'completed')).not.toThrow();
      await r.tick();
      expect(r.messages.length).toBe(settledCount);
      r.end();
      await r.face.done;
    }
    // ② aborted（排队段停摆 / 中止重验——无 agent_end）→ cancelled
    {
      const { r, sessionId, settle } = await bootWithSettlement();
      const promise = r.ask('session/prompt', { sessionId, prompt: [{ type: 'text', text: '问' }] });
      await r.tick();
      const messageId = (r.sessions.get(sessionId)![0]!.data as { dedupeKey: string }).dedupeKey;
      settle(messageId, 'aborted');
      expect((await promise).result).toEqual({ stopReason: 'cancelled' });
      r.end();
      await r.face.done;
    }
    // ③ run 链终态（completed / failed）而未消费（队列满驱逐 / 留队自愈）→ -32603
    //    「输入未被处理（…勿自动重发）」
    for (const status of ['completed', 'failed']) {
      const { r, settle } = await bootWithSettlement();
      const { messageId, promise } = await askPrompt(r);
      settle(messageId, status);
      const resp = await promise;
      expect(resp.error?.code, status).toBe(-32603);
      expect(resp.error?.message, status).toContain('输入未被处理');
      expect(resp.error?.message, status).toContain('已被待发队列驱逐');
      expect(resp.error?.message, status).toContain('勿自动重发');
      r.end();
      await r.face.done;
    }
    // ④ 提交失败 / enterRun 前崩溃（error）→ -32603「run 异常终止：…」
    {
      const { r, sessionId, settle } = await bootWithSettlement();
      const promise = r.ask('session/prompt', { sessionId, prompt: [{ type: 'text', text: '问' }] });
      await r.tick();
      const messageId = (r.sessions.get(sessionId)![0]!.data as { dedupeKey: string }).dedupeKey;
      settle(messageId, 'error', 'disk full');
      const resp = await promise;
      expect(resp.error?.code).toBe(-32603);
      expect(resp.error?.message).toBe(`run 异常终止：disk full${UNPROCESSED_HINT}`); // 未消费件——附提示句
      r.end();
      await r.face.done;
    }
    // ⑤ injected / wake-refused（从未入 run）→ -32603「输入未被受理」
    for (const status of ['injected', 'wake-refused']) {
      const { r, sessionId, settle } = await bootWithSettlement();
      const promise = r.ask('session/prompt', { sessionId, prompt: [{ type: 'text', text: '问' }] });
      await r.tick();
      const messageId = (r.sessions.get(sessionId)![0]!.data as { dedupeKey: string }).dedupeKey;
      settle(messageId, status);
      const resp = await promise;
      expect(resp.error, status).toMatchObject({ code: -32603, message: '输入未被受理' });
      r.end();
      await r.face.done;
    }
    // ⑥ 集外状态词 → injected 同档 + 诊断日志
    {
      const logs: string[] = [];
      const { r, sessionId, settle } = await bootWithSettlement({ log: (line) => logs.push(line) });
      const promise = r.ask('session/prompt', { sessionId, prompt: [{ type: 'text', text: '问' }] });
      await r.tick();
      const messageId = (r.sessions.get(sessionId)![0]!.data as { dedupeKey: string }).dedupeKey;
      settle(messageId, 'some-future-status');
      expect((await promise).error).toMatchObject({ code: -32603, message: '输入未被受理' });
      expect(logs.some((line) => line.includes('集外状态词'))).toBe(true);
      r.end();
      await r.face.done;
    }
    // ⑦ 已消费仍留桶（不可达兜底）：completed → end_turn、failed → 燃尽式；留诊断
    for (const [held, receipt, expected] of [
      [undefined, 'completed', { result: { stopReason: 'end_turn' } }],
      [{ stopReason: 'error', errorMessage: 'boom' }, 'failed', { error: { code: -32603, message: 'run 失败：boom' } }],
      [undefined, 'failed', { error: { code: -32603, message: 'run 失败' } }],
    ] as const) {
      const logs: string[] = [];
      const { r, settle } = await bootWithSettlement({ log: (line) => logs.push(line) });
      const { messageId, promise } = await askPrompt(r);
      r.emit(r.sessionId, consumedEventOf(messageId));
      if (held !== undefined) r.emit(r.sessionId, { type: 'agent_end', status: 'failed', ...held });
      settle(messageId, receipt);
      const resp = await promise;
      expect('result' in expected ? resp.result : resp.error, `${receipt} ${JSON.stringify(held)}`).toEqual(
        'result' in expected ? expected.result : expected.error,
      );
      expect(logs.some((line) => line.includes('不变式破'))).toBe(true);
      r.end();
      await r.face.done;
    }
    // ⑧ 持有失败在场时的回执 error（收口信号未能送达面的崩溃路径）——同按消费分流（落码冷读二轮：
    //    首版对未消费件也取燃尽式——持有 length 时给从未处理的输入发了 max_tokens，且本锁曾以未消费件
    //    把该错锁死）。已消费件 → 燃尽同式（length → max_tokens 成功回执；其余 → run 失败：<原因>）；
    //    未消费件 → 恒「run 异常终止：<原因>」错误档（附「本条未被处理…勿自动重发」提示句——留队 / 未入队两形并写）
    for (const [consumed, held, expected] of [
      [true, { stopReason: 'length', errorMessage: '截断' }, { result: { stopReason: 'max_tokens' } }],
      [true, { stopReason: 'error', errorMessage: 'boom' }, { error: { code: -32603, message: 'run 失败：boom' } }],
      [
        false,
        { stopReason: 'length', errorMessage: '截断' },
        { error: { code: -32603, message: `run 异常终止：收口信号发射异常${UNPROCESSED_HINT}` } },
      ],
      [
        false,
        { stopReason: 'error', errorMessage: 'boom' },
        { error: { code: -32603, message: `run 异常终止：收口信号发射异常${UNPROCESSED_HINT}` } },
      ],
    ] as const) {
      const { r, settle } = await bootWithSettlement();
      const { messageId, promise } = await askPrompt(r);
      if (consumed) r.emit(r.sessionId, consumedEventOf(messageId));
      r.emit(r.sessionId, { type: 'agent_end', status: 'failed', ...held });
      expect(await settledWithin(promise)).toBe(false); // failed 只持有
      settle(messageId, 'error', '收口信号发射异常');
      const resp = await promise;
      expect({ consumed, held, got: 'result' in expected ? resp.result : resp.error }).toEqual({
        consumed,
        held,
        got: 'result' in expected ? expected.result : expected.error,
      });
      r.end();
      await r.face.done;
    }
  });

  it('乙·持有不跨结算：settle（含 end_turn）清持有——其后的回执 error 不取陈旧失败', async () => {
    const { r, settle } = await bootWithSettlement();
    const first = await askPrompt(r);
    r.emit(r.sessionId, consumedEventOf(first.messageId));
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'error', errorMessage: 'boom' }); // 只持有
    expect(await settledWithin(first.promise)).toBe(false);
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' }); // settle 清持有
    expect((await first.promise).result).toEqual({ stopReason: 'end_turn' });
    const second = await askPrompt(r);
    // 第二问须已消费：只有已消费件的回执 error 才取燃尽同式（读到陈旧持有）——未消费件走通用档，锁不住清持有
    r.emit(r.sessionId, consumedEventOf(second.messageId));
    settle(second.messageId, 'error', 'launch 同步抛');
    expect((await second.promise).error).toEqual({ code: -32603, message: 'run 异常终止：launch 同步抛' });
    r.end();
    await r.face.done;
  });

  it('乙·叫停结算按消费分流（落码冷读清偿——修前未消费件被答成 cancelled）：同桶两问仅第一问已消费 → aborted：第一问 cancelled、第二问 -32603「输入未被处理」', async () => {
    // 未消费件仍在驱动待发队列（abort 不清队）——随下一条输入合批消费；答 cancelled 会让客户端重发即双处理
    const r = await bootSession({ autoConsume: false });
    const first = await askPrompt(r);
    const second = await askPrompt(r);
    r.emit(r.sessionId, consumedEventOf(first.messageId));
    r.emit(r.sessionId, { type: 'agent_end', status: 'aborted' });
    expect((await first.promise).result).toEqual({ stopReason: 'cancelled' });
    const secondResp = await second.promise;
    expect(secondResp.error?.code).toBe(-32603);
    expect(secondResp.error?.message).toContain('输入未被处理');
    expect(secondResp.error?.message).toContain('勿自动重发');
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('乙·退避窗内叫停同分流：retry_wait_end(aborted)——已消费件 cancelled、未消费件「输入未被处理」', async () => {
    const r = await bootSession({ autoConsume: false });
    const first = await askPrompt(r);
    const second = await askPrompt(r);
    r.emit(r.sessionId, consumedEventOf(first.messageId));
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'error', errorMessage: 'boom' });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'aborted' });
    expect((await first.promise).result).toEqual({ stopReason: 'cancelled' });
    expect((await second.promise).error?.message).toContain('输入未被处理');
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('乙·持有失败为 length 时未消费件不得收 max_tokens 成功回执（落码冷读清偿）：exhausted 结算——已消费件 max_tokens、未消费件 -32603「输入未被处理」', async () => {
    const r = await bootSession({ autoConsume: false });
    const first = await askPrompt(r);
    const second = await askPrompt(r);
    r.emit(r.sessionId, consumedEventOf(first.messageId));
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'length', errorMessage: '截断' });
    expect(await settledWithin(first.promise)).toBe(false); // failed 只持有
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' });
    expect((await first.promise).result).toEqual({ stopReason: 'max_tokens' }); // 已消费件：截断不是故障
    const secondResp = await second.promise; // 未消费件：从未处理、无截断可言
    expect(secondResp.result).toBeUndefined();
    expect(secondResp.error?.code).toBe(-32603);
    expect(secondResp.error?.message).toContain('输入未被处理');
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('乙·回执③同理：持有失败为 length + 未消费 + 回执 completed → -32603「输入未被处理」（非 max_tokens）', async () => {
    const { r, settle } = await bootWithSettlement();
    const { messageId, promise } = await askPrompt(r);
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'length', errorMessage: '截断' });
    settle(messageId, 'completed');
    const resp = await promise;
    expect(resp.result).toBeUndefined();
    expect(resp.error?.code).toBe(-32603);
    expect(resp.error?.message).toContain('输入未被处理');
    r.end();
    await r.face.done;
  });

  it('乙·空桶收口仍清持有（落码冷读漏锁补钉）：持有失败后收口信号到达时桶空——其后的回执 error 不取陈旧失败', async () => {
    const { r, settle } = await bootWithSettlement();
    // 预热：先正常结算一问——面的自动订阅随首个 prompt 挂上（订阅前的活体事件被丢弃；不预热则本锁空转）
    const warm = await askPrompt(r);
    r.emit(r.sessionId, consumedEventOf(warm.messageId));
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    expect((await warm.promise).result).toEqual({ stopReason: 'end_turn' });
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'error', errorMessage: '陈旧失败' }); // 桶空——只持有
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' }); // 桶空结算：持有照清
    const { messageId, promise } = await askPrompt(r);
    r.emit(r.sessionId, consumedEventOf(messageId)); // 已消费件——其回执 error 才读持有（未消费走通用档，锁不住）
    settle(messageId, 'error', 'launch 同步抛');
    expect((await promise).error).toEqual({ code: -32603, message: 'run 异常终止：launch 同步抛' });
    r.end();
    await r.face.done;
  });

  it('乙·回执 error 无诊断文案时兜底词「提交失败」（落码冷读漏锁补钉）', async () => {
    const { r, settle } = await bootWithSettlement();
    const { messageId, promise } = await askPrompt(r);
    settle(messageId, 'error');
    expect((await promise).error).toEqual({ code: -32603, message: `run 异常终止：提交失败${UNPROCESSED_HINT}` });
    r.end();
    await r.face.done;
  });

  it('乙·面收口时退订回执监听与会话中断广播监听（死面不再被触达）', async () => {
    let interruptUnsubscribed = 0;
    const boot = await bootWithSettlement();
    expect(boot.unsubscribed).toBe(0);
    boot.r.end();
    await boot.r.face.done;
    expect(boot.unsubscribed).toBe(1);

    const r2 = await bootSession({
      subscribeSessionInterrupted: () => () => {
        interruptUnsubscribed += 1;
      },
    });
    expect(interruptUnsubscribed).toBe(0);
    r2.end();
    await r2.face.done;
    expect(interruptUnsubscribed).toBe(1);
  });

  it('乙（2026-12-04 彻底收官批）：撤回腿全量覆盖 session/cancel、跨连接中断广播、非 end_turn 结算、回执兜底与撤回异常隔离', async () => {
    // (1) session/cancel 撤回未消费件 → cancelled；已消费件留待 agent_end(aborted)；interrupt 拒收时绝不误撤
    {
      const withdrawn: Array<[string, string]> = [];
      const r = await bootSession({
        autoConsume: false,
        withdrawQueuedPrompt: (sid, mid) => {
          withdrawn.push([sid, mid]);
          return true;
        },
      });
      const p1 = await askPrompt(r);
      r.emit(r.sessionId, consumedEventOf(p1.messageId));
      const p2 = await askPrompt(r);
      // 缺席会话的 session/cancel 返 -32002 → 绝不触达 withdrawQueuedPrompt
      const badCancel = await r.ask('session/cancel', { sessionId: 'no-such' });
      expect(badCancel.error?.code).toBe(-32002);
      expect(withdrawn).toEqual([]);
      // 合法 session/cancel → 立即撤回未消费的 p2 答 cancelled；已消费的 p1 留待 agent_end(aborted)
      expect((await r.ask('session/cancel', { sessionId: r.sessionId })).result).toEqual({});
      expect(withdrawn).toEqual([[r.sessionId, p2.messageId]]);
      expect((await p2.promise).result).toEqual({ stopReason: 'cancelled' });
      expect(await settledWithin(p1.promise)).toBe(false);
      r.emit(r.sessionId, { type: 'agent_end', status: 'aborted' });
      expect((await p1.promise).result).toEqual({ stopReason: 'cancelled' });
      r.end();
      await r.face.done;
    }

    // (2) 跨连接中断广播 subscribeSessionInterrupted：仅撤回本面未消费件答 cancelled，幂等无双答
    {
      let fireInterrupted!: (sessionId: string) => void;
      const withdrawn: string[] = [];
      const r = await bootSession({
        autoConsume: false,
        withdrawQueuedPrompt: (_sid, mid) => {
          withdrawn.push(mid);
          return true;
        },
        subscribeSessionInterrupted: (listener) => {
          fireInterrupted = listener;
          return () => {};
        },
      });
      const p = await askPrompt(r);
      fireInterrupted(r.sessionId);
      expect(withdrawn).toEqual([p.messageId]);
      expect((await p.promise).result).toEqual({ stopReason: 'cancelled' });
      // 二次广播与后续 session/cancel 均幂等零动作
      const before = r.messages.length;
      fireInterrupted(r.sessionId);
      await r.tick();
      expect(r.messages.length).toBe(before);
      r.end();
      await r.face.done;
    }

    // (3) applyPromptSignal 非 end_turn 结算分流：aborted / length 截断 / error 失败下撤回成功 vs 失败；completed 绝不撤回
    {
      // (3a) agent_end(aborted) 撤回成功 → cancelled；撤回失败 → 防御文案 NOT_PROCESSED_ANSWER
      for (const hit of [true, false]) {
        const r = await bootSession({ autoConsume: false, withdrawQueuedPrompt: () => hit });
        const p1 = await askPrompt(r);
        r.emit(r.sessionId, consumedEventOf(p1.messageId));
        const p2 = await askPrompt(r);
        r.emit(r.sessionId, { type: 'agent_end', status: 'aborted' });
        expect((await p1.promise).result).toEqual({ stopReason: 'cancelled' });
        const r2 = await p2.promise;
        if (hit) expect(r2.result).toEqual({ stopReason: 'cancelled' });
        else {
          expect(r2.error?.code).toBe(-32603);
          expect(r2.error?.message).toContain('勿自动重发');
        }
        r.end();
        await r.face.done;
      }
      // (3b) retry_wait_end(exhausted) 含 length 截断（signal.answer = max_tokens 无 error 键！）与 error 两形
      for (const stopReason of ['length', 'error'] as const) {
        for (const hit of [true, false]) {
          const r = await bootSession({ autoConsume: false, withdrawQueuedPrompt: () => hit });
          const p1 = await askPrompt(r);
          r.emit(r.sessionId, consumedEventOf(p1.messageId));
          const p2 = await askPrompt(r);
          r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason, errorMessage: 'boom' });
          r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' });
          const r1 = await p1.promise;
          if (stopReason === 'length') expect(r1.result).toEqual({ stopReason: 'max_tokens' });
          else expect(r1.error?.code).toBe(-32603);
          const r2 = await p2.promise;
          expect(r2.result).toBeUndefined(); // 未消费件绝不收 max_tokens 成功回执
          expect(r2.error?.code).toBe(-32603);
          if (hit) expect(r2.error?.message).toBe('输入未被处理（前序 run 失败，本条已从会话队列撤回——可安全重发）');
          else expect(r2.error?.message).toContain('勿自动重发');
          r.end();
          await r.face.done;
        }
      }
      // (3c) agent_end(completed) 绝不调用 withdrawQueuedPrompt（留给续跑段）
      let withdrawCalls = 0;
      const rComp = await bootSession({
        autoConsume: false,
        withdrawQueuedPrompt: () => {
          withdrawCalls += 1;
          return true;
        },
      });
      const pc1 = await askPrompt(rComp);
      rComp.emit(rComp.sessionId, consumedEventOf(pc1.messageId));
      const pc2 = await askPrompt(rComp);
      rComp.emit(rComp.sessionId, { type: 'agent_end', status: 'completed' });
      expect((await pc1.promise).result).toEqual({ stopReason: 'end_turn' });
      expect(withdrawCalls).toBe(0);
      expect(await settledWithin(pc2.promise)).toBe(false);
      rComp.emit(rComp.sessionId, consumedEventOf(pc2.messageId));
      rComp.emit(rComp.sessionId, { type: 'agent_end', status: 'completed' });
      expect((await pc2.promise).result).toEqual({ stopReason: 'end_turn' });
      rComp.end();
      await rComp.face.done;
    }

    // (4) onPromptSettled 未消费件：error 与 completed/failed 在撤回成功时告知「已从会话队列撤回——可安全重发」；撤回抛错隔离
    {
      for (const status of ['error', 'completed', 'failed'] as const) {
        let settleListener!: (settled: PromptSettled) => void;
        const r = await bootSession({
          autoConsume: false,
          withdrawQueuedPrompt: () => true,
          subscribePromptSettled: (l) => {
            settleListener = l;
            return () => {};
          },
        });
        const p = await askPrompt(r);
        settleListener({ sessionId: r.sessionId, messageId: p.messageId, status, message: 'crash' });
        const resp = await p.promise;
        expect(resp.error?.code, status).toBe(-32603);
        if (status === 'error') {
          expect(resp.error?.message).toBe('run 异常终止：crash（本条未被处理，已从会话队列撤回——可安全重发）');
        } else {
          expect(resp.error?.message).toBe('输入未被处理（本条未进入该次 run，已从会话队列撤回——可安全重发）');
        }
        r.end();
        await r.face.done;
      }

      // 撤回腿抛出异常 → 隔离留日志、按未撤回防御文案应答、连接存活
      const logs: string[] = [];
      const rBoom = await bootSession({
        autoConsume: false,
        log: (m) => logs.push(m),
        withdrawQueuedPrompt: () => {
          throw new Error('withdraw-boom');
        },
      });
      const pb = await askPrompt(rBoom);
      rBoom.emit(rBoom.sessionId, { type: 'agent_end', status: 'aborted' });
      const resp = await pb.promise;
      expect(resp.error?.code).toBe(-32603);
      expect(resp.error?.message).toContain('勿自动重发');
      expect(logs.some((l) => l.includes('撤回排队输入异常（已隔离）') && l.includes('withdraw-boom'))).toBe(true);
      rBoom.end();
      await rBoom.face.done;

      // (5) onPromptSettled('aborted') 未消费件防御补撤（A-m1：channels.emit 丢 agent_end(aborted) 兜底）
      const abortedWithdrawals: string[] = [];
      let settleAborted!: (settled: PromptSettled) => void;
      const rAbt = await bootSession({
        autoConsume: false,
        withdrawQueuedPrompt: (_sid, mid) => {
          abortedWithdrawals.push(mid);
          return true;
        },
        subscribePromptSettled: (l) => {
          settleAborted = l;
          return () => {};
        },
      });
      const pa = await askPrompt(rAbt);
      settleAborted({ sessionId: rAbt.sessionId, messageId: pa.messageId, status: 'aborted' });
      expect((await pa.promise).result).toEqual({ stopReason: 'cancelled' });
      expect(abortedWithdrawals).toEqual([pa.messageId]);
      rAbt.end();
      await rAbt.face.done;
    }
  });

  // —— 03 §10.6 2026-12-03「ACP 挂账清零批」甲：session/load 重放带图用户消息 ——
  /** 1×1 PNG（6 字节签名 + IHDR 之外的合法最小头部——受理链只看魔数族，这里只做重放投影夹具） */
  const PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
  const REF_A = `sha256:${'a'.repeat(64)}`;
  const REF_B = `sha256:${'b'.repeat(64)}`;

  it('甲·再水化：user/message 的 image-ref 经 readAttachment 还原为 image 内容块（base64 + mimeType）——修前整块静默丢失', async () => {
    const r = await bootSession({
      readAttachment: (ref) => (ref === REF_A ? { bytes: PNG_BYTES, mimeType: 'image/png' } : null),
    });
    r.sessions.get(r.sessionId)!.push({
      type: 'user/message',
      seq: 0,
      time: 1,
      data: {
        content: [
          { type: 'text', text: '看图' },
          { type: 'image-ref', ref: REF_A, mimeType: 'image/png', bytes: 12 },
        ],
      },
    });
    const before = r.messages.length;
    expect((await r.ask('session/load', { sessionId: r.sessionId })).error).toBeUndefined();
    const chunks = r.messages
      .slice(before)
      .filter((m) => m.method === 'session/update')
      .map(
        (m) =>
          m.params!.update as {
            sessionUpdate: string;
            messageId: string;
            content: { type: string; text?: string; data?: string; mimeType?: string };
          },
      );
    expect(chunks.map((c) => `${c.messageId}:${c.content.type}`)).toEqual(['msg-0:text', 'msg-0:image']); // 同 messageId、按内容块序
    expect(chunks[0]!.content.text).toBe('看图');
    expect(chunks[1]!.content).toEqual({
      type: 'image',
      data: Buffer.from(PNG_BYTES).toString('base64'),
      mimeType: 'image/png',
    });
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('甲·读不回占位：读腿缺席 / 返回 null / 抛错三形均以文本块「[图片附件不可用]」占位，其余历史照常重放', async () => {
    const entry = (ref: string): MemEvent => ({
      type: 'user/message',
      seq: 0,
      time: 1,
      data: {
        content: [
          { type: 'text', text: '图呢' },
          { type: 'image-ref', ref, mimeType: 'image/png', bytes: 12 },
        ],
      },
    });
    const replayedOf = async (
      opts: RigOpts,
    ): Promise<Array<{ sessionUpdate: string; content: { type: string; text?: string } }>> => {
      const r = await bootSession(opts);
      r.sessions.get(r.sessionId)!.push(entry(REF_B));
      const before = r.messages.length;
      await r.ask('session/load', { sessionId: r.sessionId });
      const out = r.messages
        .slice(before)
        .filter((m) => m.method === 'session/update')
        .map((m) => m.params!.update as { sessionUpdate: string; content: { type: string; text?: string } });
      r.end();
      await r.face.done;
      return out;
    };
    const expected = ['图呢', '[图片附件不可用]'].map((text) => ({
      sessionUpdate: 'user_message_chunk',
      messageId: 'msg-0',
      content: { type: 'text', text },
    }));
    const logs: string[] = [];
    expect(await replayedOf({})).toEqual(expected); // 读腿缺席
    expect(await replayedOf({ readAttachment: () => null })).toEqual(expected); // 读不回
    expect(
      await replayedOf({
        readAttachment: () => {
          throw new Error('EIO');
        },
        log: (line) => logs.push(line),
      }),
    ).toEqual(expected); // 抛错降级——不中断重放
    expect(logs.some((line) => line.includes('重放附件读取失败'))).toBe(true); // 留诊断日志
  });

  it('甲·文本图混排保序：连续文本块合并、图片间文本各成一条；纯文本消息投影零漂移', async () => {
    const r = await bootSession({ readAttachment: () => ({ bytes: PNG_BYTES, mimeType: 'image/png' }) });
    r.sessions.get(r.sessionId)!.push(
      {
        type: 'user/message',
        seq: 0,
        time: 1,
        data: {
          content: [
            { type: 'text', text: 'A' },
            { type: 'text', text: 'B' },
            { type: 'image-ref', ref: REF_A, mimeType: 'image/png', bytes: 12 },
            { type: 'text', text: 'C' },
            { type: 'image-ref', ref: REF_B, mimeType: 'image/png', bytes: 12 },
          ],
        },
      },
      {
        type: 'user/message',
        seq: 1,
        time: 1,
        data: {
          content: [
            { type: 'text', text: '旧' },
            { type: 'text', text: '形' },
          ],
        },
      },
      { type: 'user/message', seq: 2, time: 1, data: { content: '纯字符串消息' } },
    );
    const before = r.messages.length;
    await r.ask('session/load', { sessionId: r.sessionId });
    const shape = r.messages
      .slice(before)
      .filter((m) => m.method === 'session/update')
      .map((m) => {
        const u = m.params!.update as { messageId: string; content: { type: string; text?: string } };
        return `${u.messageId}:${u.content.type}${u.content.text !== undefined ? `=${u.content.text}` : ''}`;
      });
    expect(shape).toEqual([
      'msg-0:text=AB',
      'msg-0:image',
      'msg-0:text=C',
      'msg-0:image',
      'msg-1:text=旧形', // 修前同形（连续文本块 join）
      'msg-2:text=纯字符串消息',
    ]);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  /** 重放 chunk 形状速记（messageId:类型[=文本]） */
  const replayShape = (r: Awaited<ReturnType<typeof bootSession>>, before: number): string[] =>
    r.messages
      .slice(before)
      .filter((m) => m.method === 'session/update')
      .map((m) => {
        const u = m.params!.update as { messageId: string; content: { type: string; text?: string } };
        return `${u.messageId}:${u.content.type}${u.content.text !== undefined ? `=${u.content.text}` : ''}`;
      });

  it('甲·读腿返回畸形记录走占位（落码冷读清偿——守卫须在 try 内：修前畸形记录从重放抛出，该请求兜底 -32603、半截历史）：bytes 缺席 / 非 Uint8Array / mimeType 缺席 / 空串四形', async () => {
    const malformed: unknown[] = [
      { mimeType: 'image/png' }, // bytes 缺席
      { bytes: 'not-bytes', mimeType: 'image/png' }, // bytes 类型不合
      { bytes: PNG_BYTES }, // mimeType 缺席
      { bytes: PNG_BYTES, mimeType: '' }, // mimeType 空串
    ];
    for (const record of malformed) {
      const r = await bootSession({ readAttachment: () => record as never });
      r.sessions.get(r.sessionId)!.push({
        type: 'user/message',
        seq: 0,
        time: 1,
        data: {
          content: [
            { type: 'text', text: '前' },
            { type: 'image-ref', ref: REF_B, mimeType: 'image/png', bytes: 12 },
            { type: 'text', text: '后' },
          ],
        },
      });
      const before = r.messages.length;
      const resp = await r.ask('session/load', { sessionId: r.sessionId });
      expect(resp.error, JSON.stringify(record)).toBeUndefined(); // 重放不被中断
      expect(replayShape(r, before), JSON.stringify(record)).toEqual([
        'msg-0:text=前',
        'msg-0:text=[图片附件不可用]',
        'msg-0:text=后',
      ]);
      r.end();
      await r.face.done;
    }
  });

  it('甲·字节编码抛错 → 占位不中断（落码冷读二轮：编码须与形状校验同在 try 内——形状校验过的记录在编码位抛错）', async () => {
    // Proxy 包着的 Uint8Array：instanceof 判真（原型链经代理），Buffer.from 读属性即抛
    const hostile = new Proxy(PNG_BYTES, {
      get() {
        throw new Error('encode boom');
      },
    });
    expect(hostile instanceof Uint8Array).toBe(true); // 夹具自检：形状校验确能通过
    const logs: string[] = [];
    const r = await bootSession({
      readAttachment: () => ({ bytes: hostile, mimeType: 'image/png' }),
      log: (line) => logs.push(line),
    });
    r.sessions.get(r.sessionId)!.push({
      type: 'user/message',
      seq: 0,
      time: 1,
      data: {
        content: [
          { type: 'text', text: '前' },
          { type: 'image-ref', ref: REF_A, mimeType: 'image/png', bytes: 12 },
          { type: 'text', text: '后' },
        ],
      },
    });
    const before = r.messages.length;
    expect((await r.ask('session/load', { sessionId: r.sessionId })).error).toBeUndefined(); // 重放不被中断
    expect(replayShape(r, before)).toEqual(['msg-0:text=前', 'msg-0:text=[图片附件不可用]', 'msg-0:text=后']);
    expect(logs.some((line) => line.includes('重放附件读取失败') && line.includes('encode boom'))).toBe(true);
    r.end();
    await r.face.done;
  });

  it('甲·内联 image 内容块原样透传（落码冷读漏锁补钉——修前该形静默丢失）；字段不全的内联 image 块跳过', async () => {
    const r = await bootSession();
    r.sessions.get(r.sessionId)!.push({
      type: 'user/message',
      seq: 0,
      time: 1,
      data: {
        content: [
          { type: 'text', text: '内联' },
          { type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' },
          { type: 'image', data: 42, mimeType: 'image/png' }, // data 非字符串——不透传
          { type: 'text', text: '尾' },
        ],
      },
    });
    const before = r.messages.length;
    await r.ask('session/load', { sessionId: r.sessionId });
    const chunks = r.messages
      .slice(before)
      .filter((m) => m.method === 'session/update')
      .map((m) => m.params!.update as { messageId: string; content: { type: string; text?: string; data?: string } });
    expect(chunks.map((c) => `${c.messageId}:${c.content.type}`)).toEqual(['msg-0:text', 'msg-0:image', 'msg-0:text']);
    expect(chunks[1]!.content).toEqual({ type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' });
    expect(chunks[0]!.content.text).toBe('内联');
    expect(chunks[2]!.content.text).toBe('尾');
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('甲·三图中位读腿抛错：占位不中断、块序保持（文 → 图 → 占位 → 文 → 图）', async () => {
    const REF_C = `sha256:${'c'.repeat(64)}`;
    const r = await bootSession({
      readAttachment: (ref) => {
        if (ref === REF_B) throw new Error('EIO');
        return { bytes: PNG_BYTES, mimeType: 'image/png' };
      },
    });
    r.sessions.get(r.sessionId)!.push({
      type: 'user/message',
      seq: 0,
      time: 1,
      data: {
        content: [
          { type: 'text', text: '一' },
          { type: 'image-ref', ref: REF_A, mimeType: 'image/png', bytes: 12 },
          { type: 'text', text: '二' },
          { type: 'image-ref', ref: REF_B, mimeType: 'image/png', bytes: 12 },
          { type: 'text', text: '三' },
          { type: 'image-ref', ref: REF_C, mimeType: 'image/png', bytes: 12 },
        ],
      },
    });
    const before = r.messages.length;
    expect((await r.ask('session/load', { sessionId: r.sessionId })).error).toBeUndefined();
    expect(replayShape(r, before)).toEqual([
      'msg-0:text=一',
      'msg-0:image',
      'msg-0:text=二',
      'msg-0:text=[图片附件不可用]',
      'msg-0:text=三',
      'msg-0:image',
    ]);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  // —— 03 §10.6 2026-12-02「ACP 续接与直播数据面码面勘正批」甲 / 乙 / 丁 ——
  it('缺省幂等键每问唯一：acp-<randomUUID>、两问不同（修前按连接计数 acp-N——换 face 续接必撞旧 face 同号键）', async () => {
    const r = await bootSession();
    const first = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '一' }] });
    await r.tick();
    const second = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '二' }] });
    await r.tick();
    const keys = r.sessions
      .get(r.sessionId)!
      .filter((e) => e.type === 'user/message')
      .map((e) => (e.data as { dedupeKey: string }).dedupeKey);
    expect(keys).toHaveLength(2);
    for (const key of keys) expect(key).toMatch(/^acp-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(new Set(keys).size).toBe(2);
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' }); // 同会话并发 prompt 共桶共终态
    expect((await first).result).toEqual({ stopReason: 'end_turn' });
    expect((await second).result).toEqual({ stopReason: 'end_turn' });
  });

  it('duplicate 回执即答 -32603 不带 data、不入晚应答桶（修前入桶无应答，被随后 run 的 agent_end 伪收口）', async () => {
    const r = await bootSession({ duplicateFromDurable: true });
    const first = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '同文' }] });
    await r.tick();
    const dup = await r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '同文' }] }); // 须立即应答
    expect(dup.error?.code).toBe(-32603);
    expect(dup.error?.data).toBeUndefined();
    expect(dup.result).toBeUndefined(); // 不是伪成功的 end_turn
    // 第一条仍在晚应答桶——agent_end 只收口它；重复那条未落账
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    expect((await first).result).toEqual({ stopReason: 'end_turn' });
    expect(r.sessions.get(r.sessionId)!.filter((e) => e.type === 'user/message')).toHaveLength(1);
  });

  it('流式 chunk 为增量：渐增快照注入 → agent_message_chunk / agent_thought_chunk 拼接等于终文（修前每条 chunk 是整段累计快照）', async () => {
    const r = await bootSession();
    const p = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'q' }] });
    await r.tick();
    const snap = (thinking: string, text: string): AgentEvent =>
      ({
        type: 'message_update',
        role: 'assistant',
        partial: {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking },
            { type: 'text', text },
          ],
        },
      }) as unknown as AgentEvent;
    r.emit(r.sessionId, { type: 'message_start', role: 'assistant' });
    r.emit(r.sessionId, snap('想', 'Hel'));
    r.emit(r.sessionId, snap('想一想', 'Hello wor'));
    r.emit(r.sessionId, snap('想一想', 'Hello world')); // thinking 无新增——不发空 chunk
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    await p;
    const updates = r.messages
      .filter((m) => m.method === 'session/update')
      .map((m) => m.params!.update as { sessionUpdate: string; messageId: string; content: { text: string } });
    // 修前形：每条 chunk 是整段累计快照——拼接成「想想一想 HelHello worHello world」
    expect(updates.map((u) => [u.sessionUpdate, u.content.text])).toEqual([
      ['agent_thought_chunk', '想'],
      ['agent_message_chunk', 'Hel'],
      ['agent_thought_chunk', '一想'],
      ['agent_message_chunk', 'lo wor'],
      ['agent_message_chunk', 'ld'],
    ]);
    expect(
      updates
        .filter((u) => u.sessionUpdate === 'agent_message_chunk')
        .map((u) => u.content.text)
        .join(''),
    ).toBe('Hello world');
    expect(new Set(updates.map((u) => u.messageId)).size).toBe(1); // 同一条消息的块续用同一 messageId
  });

  it('直播助手消息锚按会话分账：一连接两会同流交错不裂不串；缺 message_start 时后续块同锚；助手收口后新消息新号、user 收口不清锚', async () => {
    const r = await bootSession();
    const other = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };
    const a = r.sessionId;
    const b = other.sessionId;
    const pa = r.ask('session/prompt', { sessionId: a, prompt: [{ type: 'text', text: 'a' }] });
    const pb = r.ask('session/prompt', { sessionId: b, prompt: [{ type: 'text', text: 'b' }] });
    await r.tick();
    const text = (t: string): AgentEvent =>
      ({
        type: 'message_update',
        role: 'assistant',
        partial: { role: 'assistant', content: [{ type: 'text', text: t }] },
      }) as unknown as AgentEvent;
    const end = (role: string): AgentEvent =>
      ({ type: 'message_end', message: { role, content: [], timestamp: 1 } }) as unknown as AgentEvent;
    r.emit(a, { type: 'message_start', role: 'assistant' });
    r.emit(a, text('a1'));
    r.emit(b, text('b1')); // B 缺 message_start（订阅晚于起流）
    r.emit(a, text('a1a2'));
    r.emit(b, text('b1b2'));
    r.emit(a, end('assistant'));
    r.emit(a, text('a3')); // 新消息——messageId 须是新号（游标不归零）
    r.emit(b, end('user')); // user 消息的 end 不清助手锚
    r.emit(b, text('b1b2b3'));
    r.emit(a, { type: 'agent_end', status: 'completed' });
    r.emit(b, { type: 'agent_end', status: 'completed' });
    await Promise.all([pa, pb]);
    const idsOf = (sid: string): string[] =>
      r.messages
        .filter((m) => m.method === 'session/update' && m.params?.sessionId === sid)
        .map((m) => (m.params!.update as { messageId: string }).messageId);
    expect(idsOf(a)).toHaveLength(3);
    expect(idsOf(a)[0]).toBe(idsOf(a)[1]); // 同一条消息两块同锚
    expect(idsOf(a)[2]).not.toBe(idsOf(a)[0]); // 收口后的新消息新号
    expect(new Set(idsOf(b)).size).toBe(1); // 缺 start 铸一次并回写；user end 不清
    expect(idsOf(b)[0]).not.toBe(idsOf(a)[0]); // 两会话不串
  });
});

describe('ACP 面：session/cancel（B-2 cancelled 收口律）', () => {
  it('通知受理 → interrupt 同蒙 → agent_end(aborted) → cancelled 终值', async () => {
    const r = await bootSession();
    const p = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '长任务' }] });
    await r.tick();
    r.notify('session/cancel', { sessionId: r.sessionId });
    await r.tick();
    expect(r.interrupted).toEqual([r.sessionId]); // interrupt 桥已触达
    r.emit(r.sessionId, { type: 'agent_end', status: 'aborted' });
    const resp = await p;
    expect(resp.result).toEqual({ stopReason: 'cancelled' }); // 官方 MUST 词面
  });
});

describe('ACP 面：session/load（全量重放 + 订阅挂接；B-13 定谳：loadSession 系 agent 自声明能力——官方语义客户端先验、agent 侧无检查义务，本面恒声明 true 故 load 恒可调）', () => {
  it('durable 全量投影为 session/update 序（user/assistant/thinking/工具族）→ 空应答 + 直播订阅', async () => {
    const r = rig();
    await r.ask('initialize', { protocolVersion: 1 });
    const created = await r.ask('session/new', { cwd: '/tmp/ws' });
    const sessionId = (created.result as { sessionId: string }).sessionId;
    // 假桥宇宙预落 durable 四族——工具两族用持久层真写者形（conversation/wiring：
    // tool/call 写 toolCallId / name / arguments〔JSON 串〕/ owner；tool/result 写
    // toolCallId / content + error + meta。修前面级夹具手写 callId / result 假形，
    // 读侧同错故全绿而真库重放丢整个工具族——03 §10.6 2026-12-02 码面勘正批丙）
    const log = r.sessions.get(sessionId)!;
    log.push({ type: 'user/message', seq: 0, time: 1, data: { content: '问个问题' } });
    log.push({
      type: 'assistant/message',
      seq: 1,
      time: 2,
      data: {
        content: [
          { type: 'thinking', thinking: '想一想' },
          { type: 'text', text: '答一句' },
        ],
      },
    });
    log.push({
      type: 'tool/call',
      seq: 2,
      time: 3,
      data: { toolCallId: 'c-1', name: 'search', arguments: '{"q":"x"}', owner: 'core:tools' },
    });
    log.push({
      type: 'tool/result',
      seq: 3,
      time: 4,
      data: { toolCallId: 'c-1', content: [{ type: 'text', text: '命中 3 条' }], meta: { lines: 3 } },
    });

    const before = r.messages.filter((m) => m.method === 'session/update').length;
    const resp = await r.ask('session/load', { sessionId, cwd: '/tmp/ws', mcpServers: [] });
    expect(resp.result).toEqual({});
    const updates = r.messages
      .filter((m) => m.method === 'session/update')
      .slice(before)
      .map((m) => m.params!.update as { sessionUpdate: string; [k: string]: unknown });
    // 全量重放序锁（官方 MUST replay 整段）
    expect(updates.map((u) => u.sessionUpdate)).toEqual([
      'user_message_chunk',
      'agent_thought_chunk',
      'agent_message_chunk',
      'tool_call',
      'tool_call_update',
    ]);
    expect((updates[0] as unknown as { content: { text: string } }).content.text).toBe('问个问题');
    // 工具族投影：rawInput = JSON 串解析后的对象；结果 content 照投影
    expect(updates[3]).toMatchObject({
      sessionUpdate: 'tool_call',
      toolCallId: 'c-1',
      title: 'search',
      name: 'search',
      status: 'pending',
      rawInput: { q: 'x' },
    });
    expect(updates[4]).toEqual({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'c-1',
      status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: '命中 3 条' } }],
    });
    // 重放毕挂直播订阅（hello after=尾 seq——后续 prompt 事件直达）
    expect(r.face.core.isSubscribed(sessionId)).toBe(true);
  });

  it('重放工具族真写者形的边界：坏 JSON 入参回落空对象 / 字符串形 content + error（崩溃恢复占位）/ 空结果 / 并行双调用', async () => {
    const r = rig();
    await r.ask('initialize', { protocolVersion: 1 });
    const created = await r.ask('session/new', { cwd: '/tmp/ws' });
    const sessionId = (created.result as { sessionId: string }).sessionId;
    const log = r.sessions.get(sessionId)!;
    let seq = 0;
    const put = (type: string, data: unknown): void => {
      log.push({ type, seq: seq++, time: seq, data } as (typeof log)[number]);
    };
    // c-1：入参被预算刀截断（坏 JSON）；结果 = 崩溃恢复为孤儿调用合成的字符串形占位（session/recover）
    put('tool/call', { toolCallId: 'c-1', name: 'read', arguments: '{"path":"/very/long/tru' });
    put('tool/result', {
      toolCallId: 'c-1',
      content: 'TOOL_NOT_STARTED: session recovered before completion',
      error: true,
    });
    // c-2 / c-3：并行双调用——空结果与带 meta 的结果
    put('tool/call', { toolCallId: 'c-2', name: 'read', arguments: '{"path":"a"}' });
    put('tool/call', { toolCallId: 'c-3', name: 'read', arguments: '{"path":"b"}' });
    put('tool/result', { toolCallId: 'c-2', content: [] });
    put('tool/result', { toolCallId: 'c-3', content: [{ type: 'text', text: 'ok' }], meta: { bytes: 1 } });

    const before = r.messages.filter((m) => m.method === 'session/update').length;
    await r.ask('session/load', { sessionId, cwd: '/tmp/ws', mcpServers: [] });
    const updates = r.messages
      .filter((m) => m.method === 'session/update')
      .slice(before)
      .map((m) => m.params!.update as { sessionUpdate: string; [k: string]: unknown });
    expect(updates.map((u) => [u.sessionUpdate, u.toolCallId])).toEqual([
      ['tool_call', 'c-1'],
      ['tool_call_update', 'c-1'],
      ['tool_call', 'c-2'],
      ['tool_call', 'c-3'],
      ['tool_call_update', 'c-2'],
      ['tool_call_update', 'c-3'],
    ]);
    expect(updates[0]).toMatchObject({ rawInput: {} }); // 坏 JSON 回落空对象
    expect(updates[1]).toEqual({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'c-1',
      status: 'failed',
      content: [
        {
          type: 'content',
          content: { type: 'text', text: '[工具报错]\nTOOL_NOT_STARTED: session recovered before completion' },
        },
      ],
    });
    expect(updates[4]).toEqual({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'c-2',
      status: 'completed',
      content: [],
    });
    expect(updates[5]).toEqual({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'c-3',
      status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: 'ok' } }],
    });
  });

  it('mcpServers 非空同拒；未知会话业务错', async () => {
    const r = rig();
    await r.ask('initialize', { protocolVersion: 1 });
    const bad = await r.ask('session/load', {
      sessionId: 's-x',
      cwd: '/tmp',
      mcpServers: [{ name: 'x', command: '/x', args: [] }],
    });
    expect(bad.error?.code).toBe(-32602);
    const missing = await r.ask('session/load', { sessionId: 's-none', cwd: '/tmp' });
    expect(missing.error?.data?.code).toBe('SESSION_NOT_FOUND');
  });
});

describe('ACP 面：session/request_permission（审批双向）', () => {
  async function pendingAsk(r: ReturnType<typeof rig> & { sessionId: string }) {
    // 先 prompt 挂订阅（askApproval 的 fail-closed 判据位）
    const p = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '写文件' }] });
    await r.tick();
    const askPromise = r.face.backend.askApproval!(r.sessionId, {
      summary: '写入 /tmp/ws/out.txt',
      suggestedEntry: 'write:out.txt',
    });
    await r.tick();
    return { askPromise, promptPromise: p };
  }

  it('ask → 服务端请求（官方词面 session/request_permission + allow_always kind）→ 应答映射 always', async () => {
    const r = await bootSession();
    const { askPromise } = await pendingAsk(r);
    // 服务端请求帧锁
    const req = r.messages.find((m) => m.method === 'session/request_permission');
    expect(req).toBeDefined();
    expect(req?.params?.sessionId).toBe(r.sessionId);
    expect(req?.params?.toolCall?.title).toBe('写入 /tmp/ws/out.txt');
    const options = req?.params?.options ?? [];
    expect(options.map((o) => o.kind)).toEqual(['allow_always', 'allow_once', 'reject_once']); // 官方 kind 词面
    // B1：optionId 携索引后缀（allow-always-0 = suggestions 索引 0——决定性映射供 suggestionIndex）
    expect((options[0] as { optionId: string }).optionId).toBe('allow-always-0');
    // 应答 allow-always-0 → ApprovalAnswer 结构形（B1：always + suggestionIndex 0 伴行）
    r.respond(req!.id as string, { outcome: { outcome: 'selected', optionId: 'allow-always-0' } });
    await expect(askPromise).resolves.toEqual({ answer: 'always', decision: { suggestionIndex: 0 } });
  });

  it('reject-once 拒 / cancelled 撤 / 未识选项保守拒（三应答映射）', async () => {
    const r = await bootSession();
    const latestRequestId = (): string =>
      r.messages.filter((m) => m.method === 'session/request_permission').pop()?.id as string;
    // reject
    let pending = await pendingAsk(r);
    r.respond(latestRequestId(), { outcome: { outcome: 'selected', optionId: 'reject-once' } });
    await expect(pending.askPromise).resolves.toBe('reject');
    // cancelled
    pending = await pendingAsk(r);
    r.respond(latestRequestId(), { outcome: { outcome: 'cancelled' } });
    await expect(pending.askPromise).resolves.toBe('cancel');
    // 未识选项：保守拒（官方安全条款——不视为批准）
    pending = await pendingAsk(r);
    r.respond(latestRequestId(), { outcome: { outcome: 'selected', optionId: 'mystery' } });
    await expect(pending.askPromise).resolves.toBe('reject');
  });

  it('无 suggestedEntry 的 ask：两档选项（always 档不虚设）', async () => {
    const r = await bootSession();
    const p = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'x' }] });
    await r.tick();
    const askPromise = r.face.backend.askApproval!(r.sessionId, { summary: '执行命令' });
    await r.tick();
    const req = r.messages.filter((m) => m.method === 'session/request_permission').pop();
    expect((req?.params?.options ?? []).map((o) => o.kind)).toEqual(['allow_once', 'reject_once']);
    r.respond(req!.id as string, { outcome: { outcome: 'selected', optionId: 'allow-once' } });
    await expect(askPromise).resolves.toBe('approve');
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    await p;
  });
});

describe('ACP 面：_io.github.miuiadmin.berry-agent/set_model · set_config_option（模型轴——错误三档与回执形）', () => {
  /**
   * 模型轴在场 rig：目录三档（就绪两档 + 无凭证一档）+ 生效档回执 + 落账账本。
   * 落账语义与宿主一致——setModelSpec 正常返回才算落账（抛出即不落账）。
   */
  function rigWithModelLegs(
    setModelSpec: NonNullable<AcpFaceOptions['setModelSpec']>,
    log?: (message: string) => void,
  ) {
    let current = 'ready/m1';
    const committed: Array<{ sessionId: string; spec: string }> = [];
    const r = rig({
      modelLegs: {
        modelCatalog: () => [
          { id: 'ready/m1', name: 'M1' },
          { id: 'ready/m2', name: 'M2' },
          { id: 'bare/x1', name: 'X1' },
        ],
        modelOf: () => current,
        setModelSpec: (sessionId, spec) => {
          setModelSpec(sessionId, spec);
          current = spec;
          committed.push({ sessionId, spec });
        },
      },
      ...(log !== undefined ? { log } : {}),
    });
    return { r, committed, currentOf: () => current };
  }

  it('注册码族折 -32602：码入消息与 data.code；拒收不落账；连接存活续答（07 ux-4 批注②设置位就绪闸的传输面）', async () => {
    const { r, committed, currentOf } = rigWithModelLegs((_sessionId, spec) => {
      // 宿主设置位就绪闸的同形注入：无凭证 spec 抛注册码（真闸在 host/acp-entry——
      // 此处只锁「注册码族折 -32602、连接存活」的映射律）
      if (spec.startsWith('bare/')) {
        throw new BaseError('LLM_CREDENTIAL_UNCONFIGURED', `模型 ${spec} 凭证未就绪`);
      }
    });
    await r.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await r.ask('session/new', { cwd: '/tmp/ws', mcpServers: [] })).result as {
      sessionId: string;
    };

    const rejected = await r.ask(EXT_SET_MODEL_METHOD, { sessionId, modelId: 'bare/x1' });
    expect(rejected.error?.code).toBe(-32602);
    expect(rejected.error?.message).toContain('LLM_CREDENTIAL_UNCONFIGURED');
    // 码入 data.code——客户端机器判定位不靠解析 message（03 篇设置位专门律②）
    expect(rejected.error?.data?.code).toBe('LLM_CREDENTIAL_UNCONFIGURED');
    expect(rejected.result).toBeUndefined();
    // 拒收不落账：生效档与落账账本均未动
    expect(currentOf()).toBe('ready/m1');
    expect(committed).toEqual([]);

    // 连接存活证：拒收后同连接续设就绪档——回执换档成功
    const switched = await r.ask('session/set_config_option', {
      sessionId,
      configId: 'model',
      value: 'ready/m2',
    });
    expect(switched.error).toBeUndefined();
    const options = (switched.result as { configOptions: Array<{ id: string; currentValue: string }> }).configOptions;
    expect(options[0]?.id).toBe('model');
    expect(options[0]?.currentValue).toBe('ready/m2');
    expect(committed).toEqual([{ sessionId, spec: 'ready/m2' }]);

    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('成功两形的回执：set_model 空应答、set_config_option 回 configOptions（currentValue 随落账换档）', async () => {
    const seen: string[] = [];
    const { r } = rigWithModelLegs((_sessionId, spec) => {
      seen.push(spec);
    });
    await r.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };

    const viaSetModel = await r.ask(EXT_SET_MODEL_METHOD, { sessionId, modelId: 'ready/m2' });
    expect(viaSetModel.result).toEqual({});
    expect(seen).toEqual(['ready/m2']);

    const viaConfig = await r.ask('session/set_config_option', {
      sessionId,
      configId: 'model',
      value: 'ready/m1',
    });
    const options = (viaConfig.result as { configOptions: Array<{ id: string; currentValue: string }> }).configOptions;
    expect(options[0]?.currentValue).toBe('ready/m1');
    expect(seen).toEqual(['ready/m2', 'ready/m1']);

    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('受理层校验先于落账：缺参 / 未知 configId = -32602；模型轴腿缺席 = -32601（消息携官方词面 Method not found）', async () => {
    const { r, committed } = rigWithModelLegs(() => {});
    await r.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };
    expect((await r.ask(EXT_SET_MODEL_METHOD, { sessionId })).error?.code).toBe(-32602);
    expect((await r.ask('session/set_config_option', { sessionId, configId: 'sandbox', value: 'x' })).error?.code).toBe(
      -32602,
    );
    expect(committed).toEqual([]);
    r.end();

    const bare = rig();
    await bare.ask('initialize', { protocolVersion: 1 });
    const absent = await bare.ask(EXT_SET_MODEL_METHOD, { sessionId: 's-1', modelId: 'a/b' });
    expect(absent.error?.code).toBe(-32601);
    expect(absent.error?.message).toMatch(/method not found/i);
    bare.end();
  });

  it('非注册码异常折 agent 侧失败档 -32603 不带码（真 bug 面不冒充注册码族）；抛出即不落账', async () => {
    const { r, committed, currentOf } = rigWithModelLegs(() => {
      throw new Error('boom');
    });
    await r.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };
    const failed = await r.ask(EXT_SET_MODEL_METHOD, { sessionId, modelId: 'ready/m2' });
    expect(failed.error?.code).toBe(-32603);
    expect(failed.error?.message).toContain('模型切换失败');
    // 真 bug 面不携码（不冒充注册码族）
    expect(failed.error?.data).toBeUndefined();
    expect(committed).toEqual([]);
    expect(currentOf()).toBe('ready/m1');
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('请求侧两码之外的注册码（服务端故障类）走 agent 侧失败档 -32603 + data.code（不按坏参档报——03 篇专门律③）', async () => {
    const { r, committed } = rigWithModelLegs(() => {
      // 落账位回库装载遇损坏存储的同形注入（存储类注册码——非 modelId 之过）
      throw new BaseError('PERSIST_DATA_CORRUPT', '会话日志损坏');
    });
    await r.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };
    const failed = await r.ask(EXT_SET_MODEL_METHOD, { sessionId, modelId: 'ready/m2' });
    expect(failed.error?.code).toBe(-32603);
    expect(failed.error?.data?.code).toBe('PERSIST_DATA_CORRUPT');
    expect(committed).toEqual([]);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('会话不存在：两形均 -32002 + data.sessionId + data.code SESSION_NOT_FOUND，落账位不被触达（03 篇设置位专门律①）', async () => {
    const { r, committed } = rigWithModelLegs(() => {});
    await r.ask('initialize', { protocolVersion: 1 });
    for (const params of [
      { sessionId: 's-nope', modelId: 'ready/m2' },
      { sessionId: 's-nope', configId: 'model', value: 'ready/m2' },
    ]) {
      const method = 'modelId' in params ? EXT_SET_MODEL_METHOD : 'session/set_config_option';
      const resp = await r.ask(method, params);
      expect(resp.error?.code).toBe(-32002);
      expect(resp.error?.data).toEqual({ sessionId: 's-nope', code: 'SESSION_NOT_FOUND' });
      expect(resp.result).toBeUndefined();
    }
    expect(committed).toEqual([]);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('通知形（无 id）：拒收不出应答帧但留诊断日志，连接存活', async () => {
    const logs: string[] = [];
    const { r, committed, currentOf } = rigWithModelLegs(
      (_sessionId, spec) => {
        if (spec.startsWith('bare/')) {
          throw new BaseError('LLM_CREDENTIAL_UNCONFIGURED', `模型 ${spec} 凭证未就绪`);
        }
      },
      (message) => logs.push(message),
    );
    await r.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };

    const before = r.messages.length;
    r.sendRaw(
      `${JSON.stringify({
        jsonrpc: '2.0',
        method: EXT_SET_MODEL_METHOD,
        params: { sessionId, modelId: 'bare/x1' },
      })}\n`,
    );
    await r.tick();
    // 无 id 的通知不应答（JSON-RPC 通知语义）；拒收留痕走诊断日志；不落账
    expect(r.messages.length).toBe(before);
    expect(logs.some((line) => line.includes('LLM_CREDENTIAL_UNCONFIGURED'))).toBe(true);
    expect(committed).toEqual([]);
    expect(currentOf()).toBe('ready/m1');

    // 连接存活：后续请求照常应答
    const switched = await r.ask('session/set_config_option', {
      sessionId,
      configId: 'model',
      value: 'ready/m2',
    });
    expect(switched.error).toBeUndefined();
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });
});

describe('ACP 面：session/new·resume·set_mode·list（聚合端扩展腿——会话动词错误面与回执形）', () => {
  type LegFailure = { resume?: unknown; mode?: unknown; list?: unknown };
  /** 三腿在场 rig：各腿按需抛出（undefined = 正常返回），落账账本记录触达 */
  function rigWithSessionLegs(fail: LegFailure, log?: (message: string) => void) {
    const touched = { resume: [] as string[], mode: [] as Array<[string, string]>, list: 0 };
    const r = rig({
      sessionLegs: {
        resumeSession: (sessionId) => {
          touched.resume.push(sessionId);
          if (fail.resume !== undefined) throw fail.resume;
        },
        setSandboxMode: (sessionId, mode) => {
          touched.mode.push([sessionId, mode]);
          if (fail.mode !== undefined) throw fail.mode;
        },
        listSessions: () => {
          touched.list += 1;
          if (fail.list !== undefined) throw fail.list;
          return { ok: true as const, sessions: [], nextCursor: null };
        },
      },
      ...(log !== undefined ? { log } : {}),
    });
    return { r, touched };
  }

  it('session/new 铸造位异常：注册码 -32603 + data.code（消息以码为前缀）；非注册码 -32603 不带码（消息携「会话创建失败」）', async () => {
    let failure: unknown = new BaseError('PERSIST_DATA_CORRUPT', '会话日志损坏');
    const r = rig({
      createSession: () => {
        if (failure !== undefined) throw failure;
        return 's-recovered';
      },
    });
    await r.ask('initialize', { protocolVersion: 1 });
    const registered = await r.ask('session/new', { cwd: '/tmp/ws' });
    expect(registered.result).toBeUndefined();
    expect(registered.error?.code).toBe(-32603);
    expect(registered.error?.data?.code).toBe('PERSIST_DATA_CORRUPT');
    expect(registered.error?.message).toBe('PERSIST_DATA_CORRUPT: 会话日志损坏');

    failure = new Error('boom');
    const plain = await r.ask('session/new', { cwd: '/tmp/ws' });
    expect(plain.error?.code).toBe(-32603);
    expect(plain.error?.data).toBeUndefined(); // 面 bug 不携码（不冒充注册码族）
    expect(plain.error?.message).toBe('会话创建失败：boom');

    // 连接存活：铸造位恢复后照常回执
    failure = undefined;
    expect((await r.ask('session/new', { cwd: '/tmp/ws' })).result).toBeDefined();
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('session/resume：腿缺席 -32601（消息携官方词面）；缺 sessionId / mcpServers 非空（含对象形）-32602 且不触续接位；会话不存在 -32002 且不触续接位', async () => {
    const bare = rig();
    await bare.ask('initialize', { protocolVersion: 1 });
    const absent = await bare.ask('session/resume', { sessionId: 's-1' });
    expect(absent.error?.code).toBe(-32601);
    expect(absent.error?.message).toMatch(/^Method not found: session\/resume/);
    bare.end();

    const { r, touched } = rigWithSessionLegs({});
    await r.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };
    expect((await r.ask('session/resume', {})).error?.code).toBe(-32602);
    // mcpServers 与 session/new·load 同拒收形（修前为静默忽略——如实拒优于静默吞）：
    // 受理形 = 缺席/null/空数组；非空数组与任何对象形（含空对象）一律拒
    expect((await r.ask('session/resume', { sessionId, mcpServers: [{ name: 'x', command: 'y' }] })).error?.code).toBe(
      -32602,
    );
    expect((await r.ask('session/resume', { sessionId, mcpServers: {} })).error?.code).toBe(-32602);
    expect((await r.ask('session/resume', { sessionId, mcpServers: null, cwd: '/tmp/ws' })).error).toBeUndefined();
    expect(touched.resume).toEqual([sessionId]);

    const missing = await r.ask('session/resume', { sessionId: 's-nope' });
    expect(missing.result).toBeUndefined();
    expect(missing.error?.code).toBe(-32002);
    expect(missing.error?.data).toEqual({ sessionId: 's-nope', code: 'SESSION_NOT_FOUND' });
    expect(touched.resume).toEqual([sessionId]); // 拒收均未触达续接位

    // 在场会话：续接位恰再触达一次，回执不带根级 sessionId（官方 ResumeSessionResponse
    // 无此键——2026-12-03 批戊收窄；客户端以自己请求里的会话 id 为准）
    const ok = await r.ask('session/resume', { sessionId });
    expect(ok.error).toBeUndefined();
    expect(ok.result).not.toHaveProperty('sessionId');
    expect(touched.resume).toEqual([sessionId, sessionId]);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('session/resume 续接位异常：注册码 -32603 携 data.code；非注册码不带码（「会话续接失败」前缀）；在场会话回执携 models 块', async () => {
    const fail: LegFailure = { resume: new BaseError('PERSIST_DATA_CORRUPT', '续接装载遇库损坏') };
    const r = rig({
      sessionLegs: {
        resumeSession: () => {
          if (fail.resume !== undefined) throw fail.resume;
        },
      },
      modelLegs: {
        modelCatalog: () => [{ id: 'ready/m1', name: 'M1' }],
        modelOf: () => 'ready/m1',
        setModelSpec: () => {},
      },
    });
    await r.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };

    const registered = await r.ask('session/resume', { sessionId });
    expect(registered.error?.code).toBe(-32603);
    expect(registered.error?.data?.code).toBe('PERSIST_DATA_CORRUPT');
    expect(registered.error?.message).toBe('PERSIST_DATA_CORRUPT: 续接装载遇库损坏');

    fail.resume = new Error('boom');
    const plain = await r.ask('session/resume', { sessionId });
    expect(plain.error?.code).toBe(-32603);
    expect(plain.error?.data).toBeUndefined();
    expect(plain.error?.message).toBe('会话续接失败：boom');

    fail.resume = undefined;
    const ok = (await r.ask('session/resume', { sessionId })).result as {
      configOptions: Array<{ id: string; currentValue: string }>;
      _meta: Record<string, { currentModelId: string }>;
    };
    expect(ok).not.toHaveProperty('sessionId'); // 根级无 sessionId（官方类型形）
    expect(ok).not.toHaveProperty('models'); // 根级无自定义 models（2026-12-04 彻底收官批甲①）
    expect(ok._meta[EXT_MODELS_KEY]?.currentModelId).toBe('ready/m1');
    expect(ok.configOptions[0]?.id).toBe('model');
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('session/list：腿缺席 -32601；回执投影（cwd 恒携、title 空值缺席、updatedAt = ISO 8601）；入参 cwd·cursor 透传腿（缺席 / null 即不传）', async () => {
    const bare = rig();
    await bare.ask('initialize', { protocolVersion: 1 });
    expect((await bare.ask('session/list', {})).error?.code).toBe(-32601);
    bare.end();

    const queries: Array<{ cwd?: string; cursor?: string }> = [];
    const rows = [
      { id: 'a', title: 'T', lastActivityAt: Date.UTC(2026, 10, 30, 12, 0, 0), cwd: '/ws/a' },
      // 无根行：装配位给本进程工作区锚——面不补值、恒外发（官方 SessionInfo.cwd 必携）
      { id: 'b', title: null, lastActivityAt: 7, cwd: '/ws/anchor' },
    ];
    const r = rig({
      sessionLegs: {
        listSessions: (query) => {
          queries.push(query);
          return { ok: true as const, sessions: rows, nextCursor: null };
        },
      },
    });
    await r.ask('initialize', { protocolVersion: 1 });
    const expected = {
      sessions: [
        { sessionId: 'a', cwd: '/ws/a', title: 'T', updatedAt: '2026-11-30T12:00:00.000Z' },
        { sessionId: 'b', cwd: '/ws/anchor', updatedAt: '1970-01-01T00:00:00.007Z' },
      ],
    };
    expect((await r.ask('session/list', { cwd: '/ws/a', cursor: 'c-2' })).result).toEqual(expected);
    // 官方两键皆可缺席或 null：null 与缺席同义（不传给腿）
    expect((await r.ask('session/list', { cwd: null, cursor: null })).result).toEqual(expected);
    expect(queries).toEqual([{ cwd: '/ws/a', cursor: 'c-2' }, {}]);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('session/list 形状档：cwd 须为绝对路径、cursor 须为非空字符串——-32602 不带 data 且不触腿', async () => {
    let calls = 0;
    const r = rig({
      sessionLegs: {
        listSessions: () => {
          calls += 1;
          return { ok: true as const, sessions: [], nextCursor: null };
        },
      },
    });
    await r.ask('initialize', { protocolVersion: 1 });
    for (const params of [
      { cwd: 'relative/x' },
      { cwd: '' },
      { cwd: 42 },
      { cursor: '' },
      { cursor: 7 },
      { cwd: '/ok', cursor: false },
    ]) {
      const resp = await r.ask('session/list', params);
      expect(resp.result, JSON.stringify(params)).toBeUndefined();
      expect(resp.error?.code, JSON.stringify(params)).toBe(-32602);
      expect(resp.error?.data, JSON.stringify(params)).toBeUndefined();
    }
    expect(calls).toBe(0); // 形状档先于调腿
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('session/list 分页：尚有后页携 nextCursor、末页缺席；过滤后零行 = sessions: [] 且无 nextCursor', async () => {
    let page = 0;
    const r = rig({
      sessionLegs: {
        listSessions: (query) => {
          page += 1;
          if (page === 1)
            return {
              ok: true as const,
              sessions: [
                { id: 'a', title: null, lastActivityAt: 1, cwd: '/ws' },
                { id: 'b', title: null, lastActivityAt: 2, cwd: '/ws' },
              ],
              nextCursor: 'opaque-2',
            };
          if (page === 2) {
            expect(query).toEqual({ cursor: 'opaque-2' }); // 游标原样回传
            return {
              ok: true as const,
              sessions: [{ id: 'c', title: null, lastActivityAt: 3, cwd: '/ws' }],
              nextCursor: null,
            };
          }
          return { ok: true as const, sessions: [], nextCursor: null };
        },
      },
    });
    await r.ask('initialize', { protocolVersion: 1 });
    const first = (await r.ask('session/list', {})).result as { sessions: unknown[]; nextCursor?: string };
    expect(first.sessions).toHaveLength(2);
    expect(first.nextCursor).toBe('opaque-2');
    // 末页：nextCursor 缺席（官方：缺席即无更多结果）
    expect((await r.ask('session/list', { cursor: 'opaque-2' })).result).toEqual({
      sessions: [{ sessionId: 'c', cwd: '/ws', updatedAt: '1970-01-01T00:00:00.003Z' }],
    });
    // 过滤后零行（官方 MUST 空数组）
    expect((await r.ask('session/list', { cwd: '/ws/none' })).result).toEqual({ sessions: [] });
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('session/list 腿报请求侧坏形（cwd 归一失败 / 游标不可解码）：-32602 不带 data、消息取腿的；通知形只留诊断日志', async () => {
    const logs: string[] = [];
    let verdict: 'cwd' | 'cursor' = 'cwd';
    const r = rig({
      log: (message) => logs.push(message),
      sessionLegs: {
        listSessions: () =>
          verdict === 'cwd'
            ? { ok: false as const, reason: 'cwd', message: 'cwd 无法解析为工作区根：ENOENT …' }
            : { ok: false as const, reason: 'cursor', message: '会话清单游标不可解码——须原样回传上一页的 nextCursor' },
      },
    });
    await r.ask('initialize', { protocolVersion: 1 });
    const viaCwd = await r.ask('session/list', { cwd: '/ws/dangling' });
    expect(viaCwd.error?.code).toBe(-32602);
    expect(viaCwd.error?.data).toBeUndefined(); // 请求侧坏参不携注册码
    expect(viaCwd.error?.message).toContain('cwd 无法解析为工作区根');
    verdict = 'cursor';
    const viaCursor = await r.ask('session/list', { cursor: 'garbage' });
    expect(viaCursor.error?.code).toBe(-32602);
    expect(viaCursor.error?.data).toBeUndefined();
    expect(viaCursor.error?.message).toContain('nextCursor');

    const before = r.messages.length;
    r.notify('session/list', { cursor: 'garbage' });
    await r.tick();
    expect(r.messages.length).toBe(before); // 通知不应答
    expect(logs.some((line) => line.includes('坏参拒收') && line.includes('nextCursor'))).toBe(true);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('session/list 腿抛出：注册码 -32603 携 data.code；非注册码不带码（「会话清单读取失败」前缀）', async () => {
    const fail: LegFailure = {};
    const r = rig({
      sessionLegs: {
        listSessions: () => {
          if (fail.list !== undefined) throw fail.list;
          return { ok: true as const, sessions: [], nextCursor: null };
        },
      },
    });
    await r.ask('initialize', { protocolVersion: 1 });

    fail.list = new BaseError('PERSIST_DATA_CORRUPT', '库损坏');
    const registered = await r.ask('session/list', {});
    expect(registered.error?.code).toBe(-32603);
    expect(registered.error?.data?.code).toBe('PERSIST_DATA_CORRUPT');
    expect(registered.error?.message).toBe('PERSIST_DATA_CORRUPT: 库损坏');

    fail.list = new Error('boom');
    const plain = await r.ask('session/list', {});
    expect(plain.error?.code).toBe(-32603);
    expect(plain.error?.data).toBeUndefined();
    expect(plain.error?.message).toBe('会话清单读取失败：boom');

    fail.list = undefined;
    expect((await r.ask('session/list', {})).error).toBeUndefined(); // 连接存活
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('session/set_mode：腿缺席 -32601；缺参 / 词表外 -32602 且不触落账位；会话不存在 -32002 且不触落账位', async () => {
    const bare = rig();
    await bare.ask('initialize', { protocolVersion: 1 });
    expect((await bare.ask('session/set_mode', { sessionId: 's-1', modeId: 'read_only' })).error?.code).toBe(-32601);
    bare.end();

    const { r, touched } = rigWithSessionLegs({});
    await r.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };
    expect((await r.ask('session/set_mode', { sessionId })).error?.code).toBe(-32602);
    expect((await r.ask('session/set_mode', { modeId: 'read_only' })).error?.code).toBe(-32602);
    expect((await r.ask('session/set_mode', { sessionId, modeId: 'yolo' })).error?.code).toBe(-32602);
    const missing = await r.ask('session/set_mode', { sessionId: 's-nope', modeId: 'read_only' });
    expect(missing.result).toBeUndefined();
    expect(missing.error?.code).toBe(-32002);
    expect(missing.error?.data).toEqual({ sessionId: 's-nope', code: 'SESSION_NOT_FOUND' });
    expect(touched.mode).toEqual([]); // 四次拒收均未触达落账位
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('session/set_mode 四词映射与回执：default/accept_edits→workspace-write、read_only→read-only、dont_ask→danger，回执 {}', async () => {
    const { r, touched } = rigWithSessionLegs({});
    await r.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };
    for (const modeId of ['default', 'read_only', 'accept_edits', 'dont_ask']) {
      const resp = await r.ask('session/set_mode', { sessionId, modeId });
      expect(resp.error).toBeUndefined();
      expect(resp.result).toEqual({});
    }
    expect(touched.mode).toEqual([
      [sessionId, 'workspace-write'],
      [sessionId, 'read-only'],
      [sessionId, 'workspace-write'],
      [sessionId, 'danger'],
    ]);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('session/set_mode 落账位异常：注册码 -32603 携 data.code；非注册码不带码（「沙箱档切换失败」前缀）', async () => {
    const fail: LegFailure = { mode: new BaseError('PERSIST_DATA_CORRUPT', '落账遇库损坏') };
    const { r } = rigWithSessionLegs(fail);
    await r.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };

    const registered = await r.ask('session/set_mode', { sessionId, modeId: 'read_only' });
    expect(registered.error?.code).toBe(-32603);
    expect(registered.error?.data?.code).toBe('PERSIST_DATA_CORRUPT');
    expect(registered.error?.message).toBe('PERSIST_DATA_CORRUPT: 落账遇库损坏');

    fail.mode = new Error('boom');
    const plain = await r.ask('session/set_mode', { sessionId, modeId: 'read_only' });
    expect(plain.error?.code).toBe(-32603);
    expect(plain.error?.data).toBeUndefined();
    expect(plain.error?.message).toBe('沙箱档切换失败：boom');
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('会话已收口（closed）：resume / set_mode / set_model / set_config_option 均 -32002 + SESSION_CLOSED，四腿不被触达', async () => {
    const touched = { resume: [] as string[], mode: [] as string[], model: [] as string[] };
    const r = rig({
      sessionLegs: {
        resumeSession: (sessionId) => touched.resume.push(sessionId),
        setSandboxMode: (sessionId) => touched.mode.push(sessionId),
      },
      modelLegs: {
        modelCatalog: () => [{ id: 'ready/m1', name: 'M1' }],
        modelOf: () => 'ready/m1',
        setModelSpec: (sessionId) => touched.model.push(sessionId),
      },
    });
    await r.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };
    // 进程内已收口形（dismantle 态钉位——库面在册但驱动终态停摆）
    r.closed.add(sessionId);
    for (const [method, params] of [
      ['session/resume', { sessionId }],
      ['session/set_mode', { sessionId, modeId: 'read_only' }],
      [EXT_SET_MODEL_METHOD, { sessionId, modelId: 'ready/m2' }],
      ['session/set_config_option', { sessionId, configId: 'model', value: 'ready/m2' }],
    ] as const) {
      const resp = await r.ask(method, params);
      expect(resp.result).toBeUndefined();
      expect(resp.error?.code).toBe(-32002);
      expect(resp.error?.data).toEqual({ sessionId, code: 'SESSION_CLOSED' });
    }
    expect(touched).toEqual({ resume: [], mode: [], model: [] }); // 四腿均未被触达
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('通知形（无 id）：动词位抛出、会话不存在、坏参、腿缺席均不出应答帧，各留诊断日志，连接存活', async () => {
    const logs: string[] = [];
    const { r } = rigWithSessionLegs(
      {
        resume: new BaseError('PERSIST_DATA_CORRUPT', '续接遇库损坏'),
        mode: new Error('mode-boom'),
        list: new Error('list-boom'),
      },
      (message) => logs.push(message),
    );
    await r.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };

    const before = r.messages.length;
    const notify = (method: string, params: unknown): void =>
      r.sendRaw(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
    notify('session/resume', { sessionId });
    notify('session/set_mode', { sessionId, modeId: 'read_only' });
    notify('session/list', {});
    notify('session/set_mode', { sessionId: 's-nope', modeId: 'read_only' });
    notify('session/set_mode', { sessionId, modeId: 'yolo' });
    notify('session/set_model', { sessionId, modelId: 'ready/m1' }); // 模型轴腿缺席
    await r.tick();
    expect(r.messages.length).toBe(before); // 通知不应答（JSON-RPC 通知语义）
    // 各档留痕一律走诊断日志（通知形拒收的唯一可见位）
    expect(logs.some((line) => line.includes('会话续接失败') && line.includes('PERSIST_DATA_CORRUPT'))).toBe(true);
    expect(logs.some((line) => line.includes('沙箱档切换失败') && line.includes('mode-boom'))).toBe(true);
    expect(logs.some((line) => line.includes('会话清单读取失败') && line.includes('list-boom'))).toBe(true);
    expect(logs.some((line) => line.includes('SESSION_NOT_FOUND') && line.includes('s-nope'))).toBe(true);
    expect(logs.some((line) => line.includes('坏参拒收') && line.includes('modeId'))).toBe(true);
    expect(logs.some((line) => line.includes('方法未受理') && line.includes('session/set_model'))).toBe(true);

    // 连接存活：后续请求照常应答
    expect((await r.ask('session/list', {})).error?.code).toBe(-32603); // 清单位仍抛——有应答即连接存活
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('动词位之外的未预期异常（面自身 bug）：请求形 -32603 不带码、连接存活；id 为 null 的请求形照答（与其余各档同形）', async () => {
    const logs: string[] = [];
    const r = rig({
      log: (message) => logs.push(message),
      modelLegs: {
        modelCatalog: () => [{ id: 'ready/m1', name: 'M1' }],
        // 生效模型读数抛出——回执组装位的面自身 bug（动词位之外）
        modelOf: () => {
          throw new Error('catalog-expired');
        },
        setModelSpec: () => {},
      },
    });
    await r.ask('initialize', { protocolVersion: 1 });
    // session/new：铸造位成功、回执组装抛出——不按「会话创建失败」报（那不是铸造位异常）
    const viaNew = await r.ask('session/new', { cwd: '/tmp/ws' });
    expect(viaNew.error?.code).toBe(-32603);
    expect(viaNew.error?.data).toBeUndefined();
    expect(viaNew.error?.message).toBe('内部错误：catalog-expired');
    expect(viaNew.result).toBeUndefined();

    // session/set_config_option：落账位正常返回、回执组装（configOptions 读生效模型）抛出
    const sid = [...r.sessions.keys()][0]!;
    const viaConfig = await r.ask('session/set_config_option', {
      sessionId: sid,
      configId: 'model',
      value: 'ready/m1',
    });
    expect(viaConfig.error?.code).toBe(-32603);
    expect(viaConfig.result).toBeUndefined();

    // id 为 null 的请求形：回执组装同样抛出——照答 id null 的 -32603（JSON-RPC 允许 null id、
    // 仅不鼓励；形状坏参档对 id null 请求本就照答，兜底档不设第二套规则）
    const before = r.messages.length;
    r.sendRaw(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        method: 'session/set_config_option',
        params: { sessionId: sid, configId: 'model', value: 'ready/m1' },
      })}\n`,
    );
    await r.tick();
    expect(r.messages.length).toBe(before + 1);
    const nullId = r.messages[r.messages.length - 1]!;
    expect(nullId.id).toBeNull();
    expect(nullId.error?.code).toBe(-32603);
    expect(nullId.error?.message).toBe('内部错误：catalog-expired');
    expect(logs.filter((line) => line.includes('分派异常') && line.includes('catalog-expired')).length).toBe(3);

    // 连接存活：不读模型的脸面照常应答
    expect((await r.ask('session/list', {})).error?.code).toBe(-32601);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });
});

describe('ACP 面：错误码表（03 篇 2026-12-02 对齐官方 v1 Errors 页）', () => {
  it('session/prompt：会话已收口 = -32002 + SESSION_CLOSED（协议核错误帧同码透传）；受理拒帧 = -32603 + data.code', async () => {
    // 已收口形：协议核对新发拒收（SESSION_CLOSED）——面折会话资源错档
    const closedRig = await bootSession();
    closedRig.closed.add(closedRig.sessionId);
    const closedResp = await closedRig.ask('session/prompt', {
      sessionId: closedRig.sessionId,
      prompt: [{ type: 'text', text: 'q' }],
    });
    expect(closedResp.error?.code).toBe(-32002);
    expect(closedResp.error?.data).toEqual({ sessionId: closedRig.sessionId, code: 'SESSION_CLOSED' });
    closedRig.end();

    // 受理拒帧（host 受理链 400 拒收 → 协议核折 SDK_SUBMIT_REJECTED）：非会话资源错的
    // 注册码走 agent 侧失败档，码入 data.code
    const rejected = rig({ rejectPrompt: Object.assign(new Error('附件超帽'), { status: 400 }) });
    await rejected.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await rejected.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };
    const resp = await rejected.ask('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'q' }] });
    expect(resp.result).toBeUndefined();
    expect(resp.error?.code).toBe(-32603);
    expect(resp.error?.data?.code).toBe('SDK_SUBMIT_REJECTED');
    rejected.end();
  });

  it('session/load：会话不存在 = -32002 + data.sessionId + data.code', async () => {
    const r = rig();
    await r.ask('initialize', { protocolVersion: 1 });
    const resp = await r.ask('session/load', { sessionId: 's-nope', cwd: '/tmp/ws', mcpServers: [] });
    expect(resp.error?.code).toBe(-32002);
    expect(resp.error?.data).toEqual({ sessionId: 's-nope', code: 'SESSION_NOT_FOUND' });
    // mcpServers 受理形三处同律（new / load / resume）：对象形（含空对象）一律 -32602
    for (const method of ['session/new', 'session/load'] as const) {
      const bad = await r.ask(method, { sessionId: 's-nope', cwd: '/tmp/ws', mcpServers: {} });
      expect(bad.error?.code).toBe(-32602);
    }
    r.end();
  });

  it('③ 形状坏参一律 -32602 且不带 data（各方法的代表性坏参形）', async () => {
    const r = rig({
      sessionLegs: {
        resumeSession: () => {},
        setSandboxMode: () => {},
        listSessions: () => ({ ok: true as const, sessions: [], nextCursor: null }),
      },
      modelLegs: { modelCatalog: () => [], modelOf: () => 'ready/m1', setModelSpec: () => {} },
    });
    await r.ask('initialize', { protocolVersion: 1 });
    const { sessionId } = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string };
    const badRequests: Array<[string, Record<string, unknown>]> = [
      ['session/new', { cwd: 'relative/path' }],
      ['session/new', { cwd: '/tmp/ws', mcpServers: {} }],
      ['session/new', { cwd: '/tmp/ws', mcpServers: [{ name: 'x', command: 'y' }] }],
      ['session/prompt', { prompt: [{ type: 'text', text: 'q' }] }],
      ['session/prompt', { sessionId, prompt: [{ type: 'audio', data: 'a' }] }],
      ['session/load', {}],
      ['session/load', { sessionId, mcpServers: {} }],
      ['session/resume', {}],
      ['session/resume', { sessionId, mcpServers: [{ name: 'x', command: 'y' }] }],
      ['session/set_mode', { sessionId }],
      ['session/set_mode', { sessionId, modeId: 'yolo' }],
      [EXT_SET_MODEL_METHOD, { sessionId }],
      [EXT_SET_MODEL_METHOD, { sessionId, modelId: '' }],
      ['session/set_config_option', { sessionId, configId: 'sandbox', value: 'x' }],
      ['session/set_config_option', { sessionId, configId: 'model' }],
    ];
    for (const [method, params] of badRequests) {
      const resp = await r.ask(method, params);
      expect(resp.result, method).toBeUndefined();
      expect(resp.error?.code, `${method} ${JSON.stringify(params)}`).toBe(-32602);
      expect(resp.error?.data, `${method} ${JSON.stringify(params)}`).toBeUndefined();
    }
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('session/load 对已收口会话读史放行（SESSION_CLOSED 只拒新发与四扩展方法）；重放读面抛错折 -32603 + data.code', async () => {
    const logs: string[] = [];
    const closed = await bootSession({ log: (message) => logs.push(message) });
    closed.sessions.get(closed.sessionId)!.push({
      type: 'user/message',
      seq: 0,
      time: 1,
      data: { content: '史', dedupeKey: 'k1', source: 'user' },
    });
    closed.closed.add(closed.sessionId); // 进程内已收口形
    const resp = await closed.ask('session/load', { sessionId: closed.sessionId, cwd: '/tmp/ws', mcpServers: [] });
    expect(resp.error).toBeUndefined();
    const chunk = closed.messages.find(
      (m) => (m.params?.update as { sessionUpdate?: string } | undefined)?.sessionUpdate === 'user_message_chunk',
    );
    expect(chunk).toBeDefined(); // 历史照常重放外发
    expect(logs.some((line) => line.includes('SESSION_CLOSED'))).toBe(false);
    closed.end();
    await expect(closed.face.done).resolves.toBe(0);

    // 协议核重放读面上抛（非 400）→ 面收容折帧 → agent 侧失败档携码
    const broken = await bootSession({ rejectEntries: new Error('库读失败') });
    const rejected = await broken.ask('session/load', {
      sessionId: broken.sessionId,
      cwd: '/tmp/ws',
      mcpServers: [],
    });
    expect(rejected.result).toBeUndefined();
    expect(rejected.error?.code).toBe(-32603);
    expect(rejected.error?.data?.code).toBe('SDK_SUBMIT_REJECTED');
    broken.end();
  });

  it('session/load 重放后的直播订阅挂接失败：只留诊断日志、结果不变（重放已外发——不以回错误让其被丢弃）', async () => {
    // 游标被拒形（协议核的真实拒订序——生产序里当前不触发，锁的是防御面）：协议核先出 hello 帧、
    // 随后的错帧走直播路由——roundTrip 取不到，面以订阅账复核判失败
    const cursorLogs: string[] = [];
    const cursor = await bootSession({ breakLiveSubscribe: 'cursor', log: (message) => cursorLogs.push(message) });
    cursor.sessions.get(cursor.sessionId)!.push({
      type: 'user/message',
      seq: 0,
      time: 1,
      data: { content: '史', dedupeKey: 'k1', source: 'user' },
    });
    const viaCursor = await cursor.ask('session/load', { sessionId: cursor.sessionId, cwd: '/tmp/ws', mcpServers: [] });
    expect(viaCursor.error).toBeUndefined();
    expect(viaCursor.result).toBeDefined();
    expect(cursorLogs.some((line) => line.includes('直播订阅未挂接'))).toBe(true);
    cursor.end();
    await expect(cursor.face.done).resolves.toBe(0);

    // 协议核抛出形：roundTrip 收容为错误帧
    const throwLogs: string[] = [];
    const thrown = await bootSession({ breakLiveSubscribe: 'throw', log: (message) => throwLogs.push(message) });
    const viaThrow = await thrown.ask('session/load', { sessionId: thrown.sessionId, cwd: '/tmp/ws', mcpServers: [] });
    expect(viaThrow.error).toBeUndefined();
    expect(throwLogs.some((line) => line.includes('直播订阅挂接失败'))).toBe(true);
    thrown.end();
    await expect(thrown.face.done).resolves.toBe(0);

    // 对照：订阅正常挂接时无留痕
    const quietLogs: string[] = [];
    const fine = await bootSession({ log: (message) => quietLogs.push(message) });
    expect(
      (await fine.ask('session/load', { sessionId: fine.sessionId, cwd: '/tmp/ws', mcpServers: [] })).error,
    ).toBeUndefined();
    expect(fine.face.core.isSubscribed(fine.sessionId)).toBe(true);
    expect(quietLogs.some((line) => line.includes('直播订阅'))).toBe(false);
    fine.end();
    await expect(fine.face.done).resolves.toBe(0);
  });

  it('session/cancel：通知形不出应答帧、缺参与未知会话留诊断日志；带 id 的请求形按请求律应答（缺参 -32602 / 会话不存在 -32002 / 受理 {}）', async () => {
    const logs: string[] = [];
    const r = await bootSession({ log: (message) => logs.push(message) });
    const before = r.messages.length;
    r.notify('session/cancel', {});
    r.notify('session/cancel', { sessionId: 's-nope' });
    r.notify('session/cancel', { sessionId: r.sessionId });
    await r.tick();
    expect(r.messages.length).toBe(before); // 通知位无应答通道
    expect(r.interrupted).toEqual([r.sessionId]); // 受理经事件流可观察
    expect(logs.some((line) => line.includes('坏参拒收') && line.includes('session/cancel'))).toBe(true);
    expect(logs.some((line) => line.includes('协议核错误帧') && line.includes('SESSION_NOT_FOUND'))).toBe(true);

    // 带 id 的请求形（非官方 SDK 形）：JSON-RPC 带 id 即请求——不以静默悬死代替应答
    expect((await r.ask('session/cancel', {})).error?.code).toBe(-32602);
    const missing = await r.ask('session/cancel', { sessionId: 's-nope' });
    expect(missing.error?.code).toBe(-32002);
    expect(missing.error?.data).toEqual({ sessionId: 's-nope', code: 'SESSION_NOT_FOUND' });
    expect((await r.ask('session/cancel', { sessionId: r.sessionId })).result).toEqual({});
    expect(r.interrupted).toEqual([r.sessionId, r.sessionId]);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('通知形的协议核错误帧只留诊断日志（不应答——通知形拒收一律留痕律覆盖协议核帧）', async () => {
    const logs: string[] = [];
    const r = rig({ log: (message) => logs.push(message) });
    await r.ask('initialize', { protocolVersion: 1 });
    const before = r.messages.length;
    r.notify('session/prompt', { sessionId: 's-nope', prompt: [{ type: 'text', text: 'q' }] });
    await r.tick();
    expect(r.messages.length).toBe(before);
    expect(logs.some((line) => line.includes('协议核错误帧') && line.includes('SESSION_NOT_FOUND'))).toBe(true);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('全表码位闭集：一次全档巡礼后，面内出现的错误码恰为官方表内六档', async () => {
    const r = rig({
      sessionLegs: {
        resumeSession: () => {
          throw new Error('x');
        },
        setSandboxMode: () => {},
        listSessions: () => {
          throw new Error('y');
        },
      },
    });
    await r.ask('session/new', { cwd: '/tmp/ws' }); // 未初始化档
    await r.ask('initialize', { protocolVersion: 1 });
    r.sendRaw('{bad'); // 坏行档
    await r.ask('fs/read_text_file', { sessionId: 's', path: '/x' }); // 方法未承载档
    await r.ask('session/new', { cwd: 'relative' }); // 形状坏参档
    await r.ask('session/resume', { sessionId: 's-nope' }); // 会话资源错档
    await r.ask('session/list', {}); // agent 侧失败档（清单位抛出）
    r.end();
    await r.face.done;
    // 官方 v1 Errors 表全量（-32000 Authentication required 与 -32800 Request cancelled
    // 本面不发——闭集断言里不出现）
    const OFFICIAL_TABLE = new Set([-32700, -32600, -32601, -32602, -32603, -32800, -32000, -32002]);
    const seen = r.messages.map((m) => m.error?.code).filter((code) => code !== undefined);
    expect([...new Set(seen)].sort((a, b) => a - b)).toEqual([-32700, -32603, -32602, -32601, -32600, -32002]);
    for (const code of seen) expect(OFFICIAL_TABLE.has(code)).toBe(true);
  });
});

describe('ACP 面：行帧与错误面', () => {
  it('坏行 -32700（id null 形）；未知方法 -32601（v1 声明集外——消息携官方词面 Method not found）', async () => {
    const r = rig();
    await r.ask('initialize', { protocolVersion: 1 });
    r.sendRaw('{bad json');
    await r.tick();
    const parseError = r.messages.find((m) => m.error?.code === -32700);
    expect(parseError).toBeDefined();
    expect(parseError?.id).toBeNull();
    const resp = await r.ask('session/resume', { sessionId: 's-1', cwd: '/tmp' });
    expect(resp.error?.code).toBe(-32601); // 不声明即不受理（挂账族）
    expect(resp.error?.message).toBe('Method not found: session/resume（扩展腿缺席——宿主未注入）');
    const unknown = await r.ask('fs/read_text_file', { sessionId: 's-1', path: '/x' });
    expect(unknown.error?.code).toBe(-32601);
    expect(unknown.error?.message).toMatch(/^Method not found: fs\/read_text_file/);
  });

  it('EOF 收口 → done 0；dispose 幂等', async () => {
    const r = rig();
    r.end();
    await expect(r.face.done).resolves.toBe(0);
    r.face.dispose(); // 幂等——不炸
  });

  it('dispose：在飞 ask 保守 unavailable（客户端消失语义）；pending prompt 随连接消亡', async () => {
    const r = await bootSession();
    const p = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'x' }] });
    await r.tick();
    const askPromise = r.face.backend.askApproval!(r.sessionId, { summary: '某审批' });
    await r.tick();
    r.face.dispose();
    await expect(askPromise).resolves.toBe('unavailable');
    // pending prompt 无应答面（连接已亡）——终态事件在核关闭后静默，p 永悬
    // 属预期（客户端断线语义）；不 await p（防悬挂），只证不炸
    r.emit(r.sessionId, { type: 'agent_end', status: 'aborted' });
    expect(r.messages.filter((m) => m.id !== undefined && m.result !== undefined)).toHaveLength(2); // initialize + session/new 应答恒在、prompt 应答缺席
    void p;
  });
});

describe('ACP 面：写出背压（write 返 false → 入队等 drain——多连接复用批）', () => {
  it('塞写即停直写：后续帧入队；drain 恢复按序冲刷', async () => {
    const sink = new GatedSink();
    const r = rig({ output: sink });
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } }));
    await r.tick();
    // 首帧已塞（write 返 false——回调挂起）背压位起
    expect(sink.heldCount).toBe(1);
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/new', params: { cwd: '/tmp/ws' } }));
    await r.tick();
    // 第二帧入队等 drain——未达 sink（直写停摆）
    expect(sink.heldCount).toBe(1);
    expect(sink.writeCount).toBe(1);
    sink.release();
    await r.tick();
    // 首轮 drain 冲出队首帧——GatedSink 恒塞形下该帧再度挂起（返 false）
    expect(sink.received.length).toBe(1);
    sink.release();
    await r.tick();
    // drain 恢复：两帧按序落账（FIFO 保序）
    expect(sink.received.length).toBe(2);
    expect((JSON.parse(sink.received[0]!) as { id: number }).id).toBe(1);
    expect((JSON.parse(sink.received[1]!) as { id: number }).id).toBe(2);
    r.end();
    await r.face.done;
  });

  it('drain 缺席逾帽：判传输面坏死退 1（死面零再写）', async () => {
    const sink = new GatedSink();
    const r = rig({ output: sink, writeDrainTimeoutMs: 60 });
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } }));
    await r.tick();
    expect(sink.heldCount).toBe(1); // 塞写位起——帽开始计时
    await expect(r.face.done).resolves.toBe(1); // 逾帽收口（传输面坏死档）
    // 收口后零再写：后续请求不再产出帧（死面不复活）
    const before = sink.writeCount;
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/new', params: { cwd: '/tmp/ws' } }));
    await r.tick();
    expect(sink.writeCount).toBe(before);
  });

  it('收口清队列：dispose 后余队零冲出（drain 迟到不复活死面）', async () => {
    const sink = new GatedSink();
    const r = rig({ output: sink });
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } }));
    await r.tick(); // 塞写背压位起（1 帧挂起）
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/new', params: { cwd: '/tmp/ws' } }));
    await r.tick(); // 第二帧入队
    r.face.dispose();
    await expect(r.face.done).resolves.toBe(0);
    sink.release(); // 迟到 drain——监听已撤、队列已清
    await r.tick();
    // 仅首帧（塞写时已达 sink 者）冲出；入队帧被清零冲出
    expect(sink.received.length).toBe(1);
    expect(sink.writeCount).toBe(1);
  });
});

describe('ACP 面：backendId 唯一档（多连接复用形——净除义务素材）', () => {
  it('缺省 acp；宿主赋值透传（socket 连接 acp-sock-<n> 档）', () => {
    const r = rig();
    expect(r.face.backend.id).toBe('acp');
    const r2 = rig({ backendId: 'acp-sock-1' });
    expect(r2.face.backend.id).toBe('acp-sock-1');
    r.end();
    r2.end();
  });
});

describe('ACP 面：审批与受理边界勘正（03 §10.6 2026-12-03 批）', () => {
  it('批甲：request_permission 的 toolCallId 与前序 tool_call 等值并携 kind / rawInput；非工具审批回落 approvalId', async () => {
    const r = await bootSession();
    const p = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '写文件' }] });
    await r.tick();

    // 先流一条 tool_execution_start → 客户端收到 tool_call（toolCallId = call-write-7）
    r.emit(r.sessionId, {
      type: 'tool_execution_start',
      toolCallId: 'call-write-7',
      name: 'write',
      arguments: { path: '/tmp/ws/a.txt', content: 'secret' },
    });
    // 再外推带 toolCall 工具级明细（已呈现消毒）的 ask
    const toolAsk = r.face.backend.askApproval!(r.sessionId, {
      summary: '写入 /tmp/ws/a.txt',
      toolName: 'write',
      toolCall: {
        callId: 'call-write-7',
        toolName: 'write',
        arguments: { path: '/tmp/ws/a.txt', content: '[REDACTED]' },
      },
    });
    await r.tick();

    const toolUpdate = r.messages.find(
      (m) => m.method === 'session/update' && m.params?.update?.sessionUpdate === 'tool_call',
    );
    const req1 = r.messages.find((m) => m.method === 'session/request_permission');
    expect(toolUpdate?.params?.update?.toolCallId).toBe('call-write-7');
    expect(req1?.params?.toolCall).toEqual({
      toolCallId: 'call-write-7', // 与前序 tool_call 等值（修前为 approvalId，两者永不相等）
      title: '写入 /tmp/ws/a.txt',
      kind: 'edit',
      rawInput: { path: '/tmp/ws/a.txt', content: '[REDACTED]' },
    });
    r.respond(req1!.id as string, { outcome: { outcome: 'selected', optionId: 'allow-once' } });
    await expect(toolAsk).resolves.toBe('approve');

    // 非工具类审批（升权等——ask 未携 toolCall 明细）：回落 approvalId，不虚造 kind / rawInput
    const nonToolAsk = r.face.backend.askApproval!(r.sessionId, {
      approvalId: 'esc-99',
      summary: '沙箱升权 read-only → workspace-write',
    });
    await r.tick();
    const req2 = r.messages.filter((m) => m.method === 'session/request_permission').pop();
    expect(req2?.params?.toolCall).toEqual({
      toolCallId: 'esc-99',
      title: '沙箱升权 read-only → workspace-write',
    });
    r.respond(req2!.id as string, { outcome: { outcome: 'selected', optionId: 'reject-once' } });
    await expect(nonToolAsk).resolves.toBe('reject');

    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    await expect(p).resolves.toMatchObject({ result: { stopReason: 'end_turn' } });
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('批乙：客户端以 JSON-RPC error 拒答 request_permission → unavailable（非 cancel），迟到合法应答无效、重订阅不重推', async () => {
    const r = await bootSession();
    const p = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '写文件' }] });
    await r.tick();

    const askPromise = r.face.backend.askApproval!(r.sessionId, {
      summary: '写入 /tmp/ws/a.txt',
      suggestedEntry: 'write:/tmp/ws/a.txt',
    });
    await r.tick();
    const req = r.messages.find((m) => m.method === 'session/request_permission')!;
    expect(req).toBeDefined();

    // 客户端以 JSON-RPC error 拒答（例如未实现 request_permission 报 -32601）
    r.respondError(req.id as string, -32601, 'Method not found');
    await expect(askPromise).resolves.toBe('unavailable'); // 修前折 'cancel'（用户取消）

    // 同 req.id 迟到一条合法选中应答 → 已被出账忽略，不炸也不改结果
    r.respond(req.id as string, { outcome: { outcome: 'selected', optionId: 'allow-once' } });
    await r.tick();

    // 对照：成功应答里恒出 "error": null 的序列化器形不是拒答——合法 result 照常生效
    const nullErrorAsk = r.face.backend.askApproval!(r.sessionId, { summary: '写入 /tmp/ws/b.txt' });
    await r.tick();
    const reqNull = r.messages.filter((m) => m.method === 'session/request_permission').pop()!;
    r.sendRaw(
      JSON.stringify({
        jsonrpc: '2.0',
        id: reqNull.id,
        result: { outcome: { outcome: 'selected', optionId: 'allow-once' } },
        error: null,
      }),
    );
    await expect(nullErrorAsk).resolves.toBe('approve'); // 修前按 error 档弃答（unavailable）

    // 同会话重新 session/load（内部触发 hello 重订阅）→ 已弃答的 ask 绝不再重推
    const beforePerms = r.messages.filter((m) => m.method === 'session/request_permission').length;
    const loaded = await r.ask('session/load', { sessionId: r.sessionId, cwd: '/tmp/ws' });
    expect(loaded.error).toBeUndefined();
    const afterPerms = r.messages.filter((m) => m.method === 'session/request_permission').length;
    expect(afterPerms).toBe(beforePerms);

    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    await expect(p).resolves.toMatchObject({ result: { stopReason: 'end_turn' } });
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('批丙：systemPrompt / additionalDirectories 两参数 × 三方法各 -32602（不带 data），null/[]/缺席仍受理，load 拒收先于重放零 update', async () => {
    let createdCount = 0;
    let resumedCount = 0;
    const r = rig({
      createSession: () => {
        createdCount += 1;
        const sid = `s-setup-${createdCount}`;
        return sid;
      },
      sessionLegs: {
        resumeSession: () => {
          resumedCount += 1;
        },
      },
    });
    await r.ask('initialize', { protocolVersion: 1 });
    // 预造一条带 durable 记录的会话（验证 load 拒收时零 session/update 外推）
    const sid = 's-existing';
    r.sessions.set(sid, [{ type: 'user/message', seq: 0, time: 1, data: { content: '历史消息' } }]);

    const badPayloads: Array<Record<string, unknown>> = [
      { systemPrompt: '你是资深工程师' },
      { systemPrompt: '' }, // 空串仍非 null——拒收
      { systemPrompt: { append: '追加一句' } },
      { additionalDirectories: ['/tmp/other'] },
      { additionalDirectories: '/tmp/other' }, // 非数组字符串形——拒收
      { additionalDirectories: {} }, // 非数组对象形——拒收
      { additionalDirectories: true }, // 非数组布尔形——拒收
    ];

    for (const extra of badPayloads) {
      const n = await r.ask('session/new', { cwd: '/tmp/ws', ...extra });
      expect(n.error?.code).toBe(-32602);
      expect(n.error?.data).toBeUndefined();

      const beforeUpdates = r.messages.filter((m) => m.method === 'session/update').length;
      const l = await r.ask('session/load', { sessionId: sid, cwd: '/tmp/ws', ...extra });
      expect(l.error?.code).toBe(-32602);
      expect(l.error?.data).toBeUndefined();
      // load 的拒收先于重放：一条 session/update 都不得外发
      expect(r.messages.filter((m) => m.method === 'session/update')).toHaveLength(beforeUpdates);

      const res = await r.ask('session/resume', { sessionId: sid, cwd: '/tmp/ws', ...extra });
      expect(res.error?.code).toBe(-32602);
      expect(res.error?.data).toBeUndefined();
    }
    // 全部拒收都未触达铸造与续接位
    expect(createdCount).toBe(0);
    expect(resumedCount).toBe(0);

    // 受理对照：缺席 / null / additionalDirectories 空数组在三方法均放行
    const okPayloads: Array<Record<string, unknown>> = [
      {},
      { systemPrompt: null, additionalDirectories: null },
      { systemPrompt: null, additionalDirectories: [] },
    ];
    for (const extra of okPayloads) {
      const n = await r.ask('session/new', { cwd: '/tmp/ws', ...extra });
      expect(n.error).toBeUndefined();
      const l = await r.ask('session/load', { sessionId: sid, cwd: '/tmp/ws', ...extra });
      expect(l.error).toBeUndefined();
      const res = await r.ask('session/resume', { sessionId: sid, cwd: '/tmp/ws', ...extra });
      expect(res.error).toBeUndefined();
    }
    expect(createdCount).toBe(okPayloads.length);
    expect(resumedCount).toBe(okPayloads.length);

    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('批丁与批壬：agent_end(failed) 持有不停、length → max_tokens、其余 failed → -32603、resumed 撤销与多次失败取末错、退避窗 aborted → cancelled', async () => {
    const r = await bootSession();
    const isSettled = async (promise: Promise<RpcMessage>): Promise<boolean> =>
      Promise.race([promise.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 15))]);

    // 1) failed(length) 持有不停 → retry_wait_end(exhausted) 才结算为 max_tokens 成功回执
    const p1 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '长输出' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'length', errorMessage: '截断' });
    expect(await isSettled(p1)).toBe(false); // 持有不停（修前即答 -32603）
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' });
    const r1 = await p1;
    expect(r1.error).toBeUndefined();
    expect(r1.result).toEqual({ stopReason: 'max_tokens' });

    // 2) 首败(429) 持有 → retry_wait_start 不结算 → resumed 撤销持有 → 续入新流 chunk + completed → end_turn
    const p2 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '重试救回' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'error', errorMessage: '429' });
    r.emit(r.sessionId, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: Date.now() + 500 });
    expect(await isSettled(p2)).toBe(false);
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'resumed' });
    expect(await isSettled(p2)).toBe(false);
    r.emit(r.sessionId, { type: 'agent_start' });
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed', stopReason: 'stop' });
    expect((await p2).result).toEqual({ stopReason: 'end_turn' });

    // 3) 钩子重试救回 length 后，续入再败为普通错 → 以续入的普通错 -32603 结算（不残留陈旧的 length / max_tokens）
    const p3 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '救回后异错' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'length', errorMessage: '首败截断' });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'resumed' });
    r.emit(r.sessionId, { type: 'agent_start' });
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'error', errorMessage: '续入 503' });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' });
    const r3 = await p3;
    expect(r3.result).toBeUndefined();
    expect(r3.error?.code).toBe(-32603);
    expect(r3.error?.message).toContain('续入 503');

    // 4) 多次失败燃尽 → 携带最后一次失败的 errorMessage（含无中间 resumed 的连续 failed 重持有覆写）
    const p4 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '连错燃尽' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'error', errorMessage: '第一次错' });
    r.emit(r.sessionId, { type: 'retry_wait_start', attempt: 1, maxAttempts: 2, nextAt: Date.now() + 100 });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'resumed' });
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'length', errorMessage: '中间截断' });
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'error', errorMessage: '最后一次错' });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' });
    const r4 = await p4;
    expect(r4.error?.code).toBe(-32603);
    expect(r4.error?.message).toContain('最后一次错');
    expect(r4.error?.message).not.toContain('第一次错');
    expect(r4.error?.message).not.toContain('中间截断');

    // 5) 退避窗内被打断：retry_wait_end(aborted) → cancelled（非错误应答）并撤销持有
    const p5 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '退避打断' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'error', errorMessage: '429' });
    r.emit(r.sessionId, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: Date.now() + 5000 });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'aborted' });
    const r5 = await p5;
    expect(r5.error).toBeUndefined();
    expect(r5.result).toEqual({ stopReason: 'cancelled' });

    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('批壬边界：持有期共桶齐结算 / 无持有桶非空两结局 / 桶空无动作 / agent_start 清陈持有', async () => {
    const r = await bootSession();

    // 1) 持有期共桶：第一问进入 failed 持有后，同会话第二问入同一桶，exhausted 两问齐收 max_tokens
    const a1 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '一' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'length' });
    const a2 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '二' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' });
    expect((await a1).result).toEqual({ stopReason: 'max_tokens' });
    expect((await a2).result).toEqual({ stopReason: 'max_tokens' });

    // 2) 桶空时 retry_wait_end 无动作（不出多余帧）
    const countBefore = r.messages.length;
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'aborted' });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'resumed' });
    await r.tick();
    expect(r.messages.length).toBe(countBefore);

    // 3) 无持有而桶非空：aborted → cancelled；exhausted → 通用失败 -32603
    const b1 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '无持有aborted' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'aborted' });
    expect((await b1).result).toEqual({ stopReason: 'cancelled' });

    const b2 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '无持有exhausted' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' });
    const rb2 = await b2;
    expect(rb2.error?.code).toBe(-32603);
    expect(rb2.error?.message).toContain('无失败详情');

    // 4) agent_start 清陈持有（防御崩溃路径留下的陈持有跨 run 污染）：
    //    先留下一枚孤立 failed(length) 持有，随后新 prompt + agent_start 清除它，
    //    再直接来 retry_wait_end(exhausted) 必须落无持有的通用失败 -32603（而非陈旧的 max_tokens）
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'length', errorMessage: '陈旧截断' });
    const c1 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '新run' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_start' });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' });
    const rc1 = await c1;
    expect(rc1.result).toBeUndefined();
    expect(rc1.error?.code).toBe(-32603);
    expect(rc1.error?.message).toContain('无失败详情');

    // 5) retry_wait_end(resumed) 自身清持有（不靠后续 agent_start 或新 failed 覆写）：
    //    failed(length) → resumed → 直接 exhausted（无 agent_start）须落通用失败，非陈旧 max_tokens
    const d1 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'resumed清持有' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'length', errorMessage: '被resumed清' });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'resumed' });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' });
    const rd1 = await d1;
    expect(rd1.result).toBeUndefined();
    expect(rd1.error?.code).toBe(-32603);
    expect(rd1.error?.message).toContain('无失败详情');

    // 6) retry_wait_end(aborted) 结算并清持有（不靠后续 agent_start）：
    //    failed(length) → aborted（回 cancelled）→ 新 prompt 直接 exhausted 须落通用失败，非陈旧 max_tokens
    const e1 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'aborted清持有1' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'length', errorMessage: '被aborted清' });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'aborted' });
    expect((await e1).result).toEqual({ stopReason: 'cancelled' });
    const e2 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'aborted清持有2' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' });
    const re2 = await e2;
    expect(re2.result).toBeUndefined();
    expect(re2.error?.code).toBe(-32603);
    expect(re2.error?.message).toContain('无失败详情');

    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('批庚：输出流 error → face 退 1、零再写；收口后再来输入 / 输出 error 零逃逸且不二次记日志', async () => {
    const logs: string[] = [];
    const sink = new GatedSink();
    const r = rig({ output: sink, log: (m) => logs.push(m) });
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } }));
    await r.tick();
    const writesBefore = sink.writeCount;

    // 写侧 EPIPE：修前未挂 output error，此 emit 直接作未捕获异常抛崩进程
    sink.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
    await expect(r.face.done).resolves.toBe(1);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('写侧');
    expect(logs[0]).toContain('EPIPE');

    // 死面零再写
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/new', params: { cwd: '/tmp/ws' } }));
    await r.tick();
    expect(sink.writeCount).toBe(writesBefore);

    // 收口后迟到的输入 / 输出 error 均零逃逸（监听保留作 no-op，不摘光）、不二次打日志
    expect(() => sink.emit('error', new Error('late write EPIPE'))).not.toThrow();
    expect(() => r.input.emit('error', new Error('late read ECONNRESET'))).not.toThrow();
    expect(logs).toHaveLength(1);

    // EOF 优雅收口后再来输入 / 输出 error 同零逃逸
    const r2 = rig();
    r2.end();
    await expect(r2.face.done).resolves.toBe(0);
    expect(() => r2.output.emit('error', new Error('after EOF output'))).not.toThrow();
    expect(() => r2.input.emit('error', new Error('after EOF input'))).not.toThrow();
  });

  it('批庚并发：背压逾帽与输出 error 并发只收口一次；冲刷途中同步坏死不重挂 drainWatch、死面零再写', async () => {
    const logs: string[] = [];
    const sink = new GatedSink();
    const r = rig({ output: sink, writeDrainTimeoutMs: 40, log: (m) => logs.push(m) });
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } }));
    await r.tick();
    expect(sink.heldCount).toBe(1); // 背压逾帽表已起

    // 逾帽前输出流坏死 → 立即收口退 1 并撤销 drainWatch
    sink.emit('error', new Error('EPIPE race'));
    await expect(r.face.done).resolves.toBe(1);
    expect(logs).toHaveLength(1);

    // 等超过 drainTimeoutMs：被撤销的逾帽表不再触发，日志仍唯有一条
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(logs).toHaveLength(1);

    // 同步写错形（注入面 io 是公开注入位——自定义 Writable 可在 _write 内同步 emit('error')）：
    // drain 恢复冲刷途中坏死 → shutdown(1) 在 write() 返回前已收口：
    const frameOf = (id: number): string =>
      JSON.stringify({ jsonrpc: '2.0', id, method: 'initialize', params: { protocolVersion: 1 } });
    const pumpThree = async (r: ReturnType<typeof rig>): Promise<void> => {
      r.sendRaw(frameOf(1));
      await r.tick(); // 首帧塞写（write 返 false）——背压位起
      r.sendRaw(frameOf(2));
      r.sendRaw(frameOf(3));
      await r.tick(); // 余两帧入队
    };
    // 变体 a：坏死写不调 cb → write() 返 false → write 后守卫挡住「closed 后重挂 drainWatch」
    const logsA: string[] = [];
    let writesA = 0;
    let heldCbA: ((error?: Error | null) => void) | undefined;
    const sinkA = new Writable({
      highWaterMark: 1,
      write(_chunk, _enc, cb) {
        writesA += 1;
        if (writesA === 1) {
          heldCbA = cb; // 首写挂起
          return;
        }
        this.emit('error', new Error('sync EPIPE')); // 续写同步坏死，cb 不调
      },
    });
    const rA = rig({ output: sinkA, writeDrainTimeoutMs: 30, log: (m) => logsA.push(m) });
    await pumpThree(rA);
    heldCbA?.(null);
    sinkA.emit('drain');
    await expect(rA.face.done).resolves.toBe(1);
    expect(writesA).toBe(2); // 第 2 帧触达 sink 即坏死；第 3 帧属死面零再写
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(logsA).toHaveLength(1); // 仅写侧坏死一条；drainWatch 未被重挂（否则 30ms 后多一条背压超时）

    // 变体 b（端到端不变量，非单守卫锁）：坏死写同步调 cb → write() 返 true（write 后守卫
    // 不可达）——第 3 帧仍不写出：shutdown 清队 + writeMessage 的 closed 守卫两道既有防线
    let writesB = 0;
    let heldCbB: ((error?: Error | null) => void) | undefined;
    const sinkB = new Writable({
      highWaterMark: 1,
      write(_chunk, _enc, cb) {
        writesB += 1;
        if (writesB === 1) {
          heldCbB = cb;
          return;
        }
        this.emit('error', new Error('sync EPIPE'));
        cb(); // 同步完成 → 缓冲清空 → write() 返 true
      },
    });
    const rB = rig({ output: sinkB, writeDrainTimeoutMs: 30 });
    await pumpThree(rB);
    heldCbB?.(null);
    sinkB.emit('drain');
    await expect(rB.face.done).resolves.toBe(1);
    expect(writesB).toBe(2); // 死面零再写——第 3 帧不再写出
  });

  it('批庚行解码环：同 chunk 多行、首行应答写出即同步坏死 → 收口后余行不再分派（零持久副作用）', async () => {
    let created = 0;
    const sink = new Writable({
      write(_chunk, _enc, cb) {
        this.emit('error', new Error('sync EPIPE on first write'));
        cb();
      },
    });
    const r = rig({
      output: sink,
      createSession: () => {
        created += 1;
        return 's-should-not-exist';
      },
    });
    // 一个 chunk 携两行：initialize 的应答写出即坏死 → session/new 不得再分派
    r.sendRaw(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } })}\n${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/new', params: { cwd: '/tmp/ws' } })}`,
    );
    await expect(r.face.done).resolves.toBe(1);
    await r.tick();
    expect(created).toBe(0);
  });

  it('畸形审批应答不悬死：optionId 为 null / 非字符串 → 保守拒（fail-closed，不抛 TypeError）', async () => {
    const r = await bootSession();
    const p = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: '写文件' }] });
    await r.tick();
    for (const [index, optionId] of [null, 7, { id: 'allow-once' }, true].entries()) {
      const askPromise = r.face.backend.askApproval!(r.sessionId, { summary: `第 ${index + 1} 次写入` });
      await r.tick();
      const req = r.messages.filter((m) => m.method === 'session/request_permission').pop()!;
      r.respond(req.id as string, { outcome: { outcome: 'selected', optionId } });
      // 修前：null / 非字符串上调 startsWith 抛 TypeError——面账已出、ask 永悬至断连
      await expect(askPromise).resolves.toBe('reject');
    }
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    await p;
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('批庚 session/load：重放写出途中同步坏死 → 收口即早退，不再挂订阅、不造「不变式破」伪告警', async () => {
    const logs: string[] = [];
    let writes = 0;
    const sink = new Writable({
      write(_chunk, _enc, cb) {
        writes += 1;
        // 第 1 次写是 initialize 应答（放行）；第 2 次写是 session/load 首条重放 update（同步坏死）
        if (writes === 2) this.emit('error', new Error('sync EPIPE during replay'));
        cb();
      },
    });
    const r = rig({ output: sink, log: (m) => logs.push(m) });
    r.sessions.set('s-hist', [
      { type: 'user/message', seq: 0, time: 1, data: { content: '第一条' } },
      { type: 'user/message', seq: 1, time: 2, data: { content: '第二条' } },
    ]);
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } }));
    await r.tick();
    r.sendRaw(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'session/load',
        params: { sessionId: 's-hist', cwd: '/tmp/ws' },
      }),
    );
    await expect(r.face.done).resolves.toBe(1);
    await r.tick();
    expect(writes).toBe(2); // 首条重放坏死即早退——不再写出第二条或结果帧
    expect(logs).toHaveLength(1); // 仅写侧坏死一条；无「直播订阅挂接无回帧（协议核不变式破）」伪告警
    expect(logs[0]).toContain('写侧');
  });

  it('批庚同流形（socket 读写同流 sameStream === true）：单监听不重复挂、error → face 退 1、收口后迟到 error 零逃逸不重记日志', async () => {
    const logs: string[] = [];
    const duplex = new PassThrough();
    const r = rig({ input: duplex, output: duplex, log: (m) => logs.push(m) });
    // 同流形只挂一枚 error 监听（不按双流重复挂 onOutputError）
    expect(duplex.listenerCount('error')).toBe(1);
    duplex.emit('error', new Error('read ECONNRESET'));
    await expect(r.face.done).resolves.toBe(1);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toBe('传输面坏死：read ECONNRESET');
    // 收口后迟到 error 零逃逸、不二次记日志
    expect(() => duplex.emit('error', new Error('late EPIPE'))).not.toThrow();
    expect(logs).toHaveLength(1);
  });
});

describe('ACP 面：session/update 投影细节与共桶（03 §10.6 2026-12-03 背压与退出码批丁②·丁③）', () => {
  /** 该会话自 fromIndex 起的 session/update 列表 */
  const updatesSince = (
    r: ReturnType<typeof rig>,
    sessionId: string,
    fromIndex: number,
  ): Array<Record<string, unknown>> =>
    r.messages
      .slice(fromIndex)
      .filter((m) => m.method === 'session/update' && m.params?.sessionId === sessionId)
      .map((m) => m.params!.update as Record<string, unknown>);

  /** 建会话并挂直播订阅（session/load 挂 hello 订阅——不留悬置 prompt） */
  const subscribedSession = async (): Promise<ReturnType<typeof rig> & { sessionId: string }> => {
    const r = await bootSession();
    const loaded = await r.ask('session/load', { sessionId: r.sessionId, cwd: '/tmp/ws' });
    expect(loaded.error).toBeUndefined();
    return r;
  };

  it('tool_execution_start → tool_call(pending)；守门放行 → in_progress；end isError → failed + [工具报错]（官方 ToolCallStatus 时机）', async () => {
    const r = await subscribedSession();
    const before = r.messages.length;
    r.emit(r.sessionId, {
      type: 'tool_execution_start',
      toolCallId: 'call-1',
      name: 'write_file',
      arguments: { path: 'a.ts', content: 'x' },
    });
    r.emit(r.sessionId, { type: 'tool_execution_admitted', toolCallId: 'call-1' });
    r.emit(r.sessionId, {
      type: 'tool_execution_end',
      toolCallId: 'call-1',
      result: { content: [{ type: 'text', text: 'EACCES: permission denied' }], isError: true },
    });
    await r.tick();
    expect(updatesSince(r, r.sessionId, before)).toEqual([
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'call-1',
        title: 'write_file',
        name: 'write_file',
        kind: 'edit',
        status: 'pending',
        rawInput: { path: 'a.ts', content: 'x' },
      },
      { sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'in_progress' },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        status: 'failed',
        content: [{ type: 'content', content: { type: 'text', text: '[工具报错]\nEACCES: permission denied' } }],
      },
    ]);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('tool_call 状态时机四形（03 §10.6 挂账清零批丁③——修前 start 即紧邻双发 in_progress）', async () => {
    const r = await subscribedSession();
    const before = r.messages.length;
    // 形一：守门与审批拒绝——全程 pending，直转 failed，零 in_progress
    r.emit(r.sessionId, { type: 'tool_execution_start', toolCallId: 'c-rej', name: 'bash', arguments: { cmd: 'rm' } });
    r.emit(r.sessionId, {
      type: 'tool_execution_end',
      toolCallId: 'c-rej',
      result: { content: [{ type: 'text', text: '审批已拒绝' }], isError: true },
    });
    // 形二：工具不在集 / 坏形实参（未放行即终局的 isError）——同形直转 failed
    r.emit(r.sessionId, { type: 'tool_execution_start', toolCallId: 'c-missing', name: 'nope', arguments: {} });
    r.emit(r.sessionId, {
      type: 'tool_execution_end',
      toolCallId: 'c-missing',
      result: { content: [{ type: 'text', text: '工具 nope 不在本 run 工具集' }], isError: true },
    });
    // 形三：放行 → 进度 → 正常终局
    r.emit(r.sessionId, {
      type: 'tool_execution_start',
      toolCallId: 'c-ok',
      name: 'read_file',
      arguments: { path: 'a' },
    });
    r.emit(r.sessionId, { type: 'tool_execution_admitted', toolCallId: 'c-ok' });
    r.emit(r.sessionId, { type: 'tool_execution_update', toolCallId: 'c-ok', update: { n: 1 } });
    r.emit(r.sessionId, {
      type: 'tool_execution_end',
      toolCallId: 'c-ok',
      result: { content: [{ type: 'text', text: 'ok' }] },
    });
    await r.tick();
    type U = { sessionUpdate: string; toolCallId: string; status?: string };
    const seq = updatesSince(r, r.sessionId, before) as U[];
    const statusesOf = (id: string): string[] =>
      seq
        .filter((u) => u.toolCallId === id)
        .map((u) => (u.sessionUpdate === 'tool_call' ? 'call:' : '') + (u.status ?? 'update'));
    expect(statusesOf('c-rej')).toEqual(['call:pending', 'failed']);
    expect(statusesOf('c-missing')).toEqual(['call:pending', 'failed']);
    expect(statusesOf('c-ok')).toEqual(['call:pending', 'in_progress', 'update', 'completed']);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('放行信号缺席而进度先到 → 补发 in_progress 保状态机单调；未见 start 的迟到放行零外推', async () => {
    const r = await subscribedSession();
    const before = r.messages.length;
    // 兜底：嵌入宿主未上抛 admitted——首枚进度前补 in_progress
    r.emit(r.sessionId, { type: 'tool_execution_start', toolCallId: 'c-fb', name: 'bash', arguments: {} });
    r.emit(r.sessionId, { type: 'tool_execution_update', toolCallId: 'c-fb', update: 'x' });
    r.emit(r.sessionId, { type: 'tool_execution_end', toolCallId: 'c-fb', result: { content: [] } });
    // 迟到放行（订阅挂接晚于 start）：不凭空外推状态帧
    r.emit(r.sessionId, { type: 'tool_execution_admitted', toolCallId: 'c-late' });
    await r.tick();
    const seq = updatesSince(r, r.sessionId, before) as Array<{
      sessionUpdate: string;
      toolCallId: string;
      status?: string;
    }>;
    expect(seq.map((u) => `${u.toolCallId}:${u.sessionUpdate}:${u.status ?? ''}`)).toEqual([
      'c-fb:tool_call:pending',
      'c-fb:tool_call_update:in_progress',
      'c-fb:tool_call_update:',
      'c-fb:tool_call_update:completed',
    ]);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('丁③·终态先于放行信号而结果非错误 → 先补 in_progress 再 completed（状态机单调——落码冷读清偿；错误结果仍由 pending 直转 failed）', async () => {
    // 放行信号缺席的三个真实形：嵌入宿主未接上抛位 / toolExecution 替换缝 / session/load 重放在途调用后的续播
    const r = await subscribedSession();
    const before = r.messages.length;
    r.emit(r.sessionId, { type: 'tool_execution_start', toolCallId: 'c-nosig', name: 'read_file', arguments: {} });
    r.emit(r.sessionId, {
      type: 'tool_execution_end',
      toolCallId: 'c-nosig',
      result: { content: [{ type: 'text', text: 'ok' }] },
    });
    r.emit(r.sessionId, { type: 'tool_execution_start', toolCallId: 'c-err-nosig', name: 'bash', arguments: {} });
    r.emit(r.sessionId, {
      type: 'tool_execution_end',
      toolCallId: 'c-err-nosig',
      result: { content: [{ type: 'text', text: '炸了' }], isError: true },
    });
    await r.tick();
    type U = { sessionUpdate: string; toolCallId: string; status?: string };
    const seq = updatesSince(r, r.sessionId, before) as U[];
    const statusesOf = (id: string): string[] =>
      seq
        .filter((u) => u.toolCallId === id)
        .map((u) => (u.sessionUpdate === 'tool_call' ? 'call:' : '') + (u.status ?? 'update'));
    expect(statusesOf('c-nosig')).toEqual(['call:pending', 'in_progress', 'completed']);
    expect(statusesOf('c-err-nosig')).toEqual(['call:pending', 'failed']); // 未获放行的失败：从未「执行中」
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('丁③·run 边界清待放行集（防御位——落码冷读漏锁补钉）：agent_end 之后同 call id 的迟到进度不补 in_progress', async () => {
    const r = await subscribedSession();
    const before = r.messages.length;
    r.emit(r.sessionId, { type: 'tool_execution_start', toolCallId: 'c-old', name: 'bash', arguments: {} });
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' }); // run 边界——待放行集清账
    r.emit(r.sessionId, { type: 'tool_execution_update', toolCallId: 'c-old', update: '迟到进度' });
    await r.tick();
    const seq = updatesSince(r, r.sessionId, before) as Array<{
      sessionUpdate: string;
      status?: string;
    }>;
    expect(seq.map((u) => (u.sessionUpdate === 'tool_call' ? 'call:' : '') + (u.status ?? 'update'))).toEqual([
      'call:pending',
      'update', // 迟到进度原样外推，但其前无 in_progress
    ]);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('session/load 重放在途调用入待放行集：续播的放行 / 终局可转状态；已有结果的历史调用不占集', async () => {
    const r = await bootSession();
    // 历史调用（有 call 有 result）+ 在途调用（有 call 无 result）
    r.sessions.get(r.sessionId)!.push(
      {
        type: 'tool/call',
        seq: 0,
        time: 1,
        data: { toolCallId: 'h-1', name: 'read_file', arguments: '{"path":"a"}' },
      },
      {
        type: 'tool/result',
        seq: 1,
        time: 1,
        data: { toolCallId: 'h-1', content: [{ type: 'text', text: 'done' }] },
      },
      {
        type: 'tool/call',
        seq: 2,
        time: 1,
        data: { toolCallId: 'live-1', name: 'write_file', arguments: '{"path":"b"}' },
      },
    );
    const loadStart = r.messages.length;
    const resp = await r.ask('session/load', { sessionId: r.sessionId });
    expect(resp.error).toBeUndefined();
    const replayed = r.messages
      .slice(loadStart)
      .filter((m) => m.method === 'session/update')
      .map((m) => m.params!.update as { sessionUpdate: string; toolCallId: string; status?: string });
    expect(replayed.map((u) => `${u.toolCallId}:${u.sessionUpdate}:${u.status ?? ''}`)).toEqual([
      'h-1:tool_call:pending',
      'h-1:tool_call_update:completed',
      'live-1:tool_call:pending',
    ]);
    // 续播：在途调用守门放行 → in_progress；历史调用迟到的放行零外推
    const liveStart = r.messages.length;
    r.emit(r.sessionId, { type: 'tool_execution_admitted', toolCallId: 'live-1' });
    r.emit(r.sessionId, { type: 'tool_execution_admitted', toolCallId: 'h-1' });
    await r.tick();
    const live = r.messages
      .slice(liveStart)
      .filter((m) => m.method === 'session/update')
      .map((m) => m.params!.update as { toolCallId: string; status?: string });
    expect(live).toEqual([{ sessionUpdate: 'tool_call_update', toolCallId: 'live-1', status: 'in_progress' }]);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('tool_execution_update → tool_call_update：exec 真形 {content:[...]} 投影可读块（含 4096 截断），空 content 外推空数组，非数组形回落 JSON 串', async () => {
    const r = await subscribedSession();
    const before = r.messages.length;
    // 1) 非数组 content 形（普通对象）：回落 JSON 串
    r.emit(r.sessionId, { type: 'tool_execution_update', toolCallId: 'call-9', update: { percent: 50 } });
    // 2) exec 件真形（2026-12-03 低级遗漏批丙① #38）：复用 toolResultContentOf 投影可读文本块
    r.emit(r.sessionId, {
      type: 'tool_execution_update',
      toolCallId: 'call-9',
      update: { content: [{ type: 'text', text: '$ ls\nfile1' }] },
    });
    // 3) exec 真形超 4096 字符：同受 4096 帽并附 \n[超长截断]
    r.emit(r.sessionId, {
      type: 'tool_execution_update',
      toolCallId: 'call-9',
      update: { content: [{ type: 'text', text: 'p'.repeat(5000) }] },
    });
    // 4) 空 content 数组（含附带 isError: true）：不隐式注入 [工具报错]，仍外推空 content: [] 保帧序
    r.emit(r.sessionId, {
      type: 'tool_execution_update',
      toolCallId: 'call-9',
      update: { content: [], isError: true },
    });
    // 5) 非数组形超长载荷：JSON 串截 4096 字符；string 摘要行（fs.ts summarizePatch 形）回落 JSON 串
    r.emit(r.sessionId, { type: 'tool_execution_update', toolCallId: 'call-9', update: { blob: 'x'.repeat(5000) } });
    r.emit(r.sessionId, { type: 'tool_execution_update', toolCallId: 'call-9', update: '1 文件：a.ts' });
    // 6) undefined 与循环引用对象（ToolUpdateCallback 载荷为 unknown）：安全兜底不抛 TypeError
    r.emit(r.sessionId, { type: 'tool_execution_update', toolCallId: 'call-9', update: undefined });
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    r.emit(r.sessionId, { type: 'tool_execution_update', toolCallId: 'call-9', update: cyclic });
    await r.tick();
    const updates = updatesSince(r, r.sessionId, before);
    expect(updates).toHaveLength(8);
    for (const update of updates) {
      expect(update.sessionUpdate).toBe('tool_call_update');
      expect(update.toolCallId).toBe('call-9');
    }
    expect(updates[0]).toEqual({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-9',
      content: [{ type: 'content', content: { type: 'text', text: '{"percent":50}' } }],
    });
    expect(updates[1]).toEqual({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-9',
      content: [{ type: 'content', content: { type: 'text', text: '$ ls\nfile1' } }],
    });
    expect((updates[2]!.content as Array<{ content: { text: string } }>)[0]!.content.text).toBe(
      `${'p'.repeat(4096)}\n[超长截断]`,
    );
    expect(updates[3]).toEqual({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-9',
      content: [],
    });
    const capped = (updates[4]!.content as Array<{ content: { text: string } }>)[0]!.content.text;
    expect(capped).toHaveLength(4096);
    expect(capped.startsWith('{"blob":"xxxx')).toBe(true);
    expect((updates[5]!.content as Array<{ content: { text: string } }>)[0]!.content.text).toBe('"1 文件：a.ts"');
    expect(updates[6]).toEqual({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-9',
      content: [{ type: 'content', content: { type: 'text', text: 'undefined' } }],
    });
    expect(updates[7]).toEqual({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-9',
      content: [{ type: 'content', content: { type: 'text', text: '[object Object]' } }],
    });
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('工具输出超 4096 字符截断并附「\\n[超长截断]」；image 块直传 image content', async () => {
    const r = await subscribedSession();
    const before = r.messages.length;
    r.emit(r.sessionId, {
      type: 'tool_execution_end',
      toolCallId: 'call-big',
      result: {
        content: [
          { type: 'text', text: 'y'.repeat(5000) },
          { type: 'text', text: 'z' },
        ],
        isError: false,
      },
    });
    r.emit(r.sessionId, {
      type: 'tool_execution_end',
      toolCallId: 'call-exact',
      result: { content: [{ type: 'text', text: 'e'.repeat(4096) }], isError: false },
    });
    r.emit(r.sessionId, {
      type: 'tool_execution_end',
      toolCallId: 'call-img',
      result: {
        content: [
          { type: 'text', text: '截图如下' },
          { type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' },
          { type: 'image', data: 'd29ybGQ=' } as never,
        ],
        isError: false,
      },
    });
    await r.tick();
    const updates = updatesSince(r, r.sessionId, before);
    expect(updates[0]).toMatchObject({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-big',
      status: 'completed',
    });
    // text 块以换行拼接后整体截断：前 4096 字符 + 截断标注
    const bigText = (updates[0]!.content as Array<{ content: { text: string } }>)[0]!.content.text;
    expect(bigText).toBe(`${'y'.repeat(4096)}\n[超长截断]`);
    // 恰 4096 字符边界不截断、不附标注
    const exactText = (updates[1]!.content as Array<{ content: { text: string } }>)[0]!.content.text;
    expect(exactText).toBe('e'.repeat(4096));
    expect(updates[2]).toEqual({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-img',
      status: 'completed',
      content: [
        { type: 'content', content: { type: 'text', text: '截图如下' } },
        { type: 'content', content: { type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' } },
        { type: 'content', content: { type: 'image', data: 'd29ybGQ=', mimeType: 'application/octet-stream' } },
      ],
    });
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('user 角色 message_update 零外推（客户端自有——不回声）；助手增量 chunk 照推', async () => {
    const r = await subscribedSession();
    const before = r.messages.length;
    r.emit(r.sessionId, {
      type: 'message_update',
      role: 'user',
      partial: { role: 'user', content: [{ type: 'text', text: '用户自己发的' }] } as never,
    });
    r.emit(r.sessionId, {
      type: 'message_start',
      role: 'user',
    });
    await r.tick();
    expect(updatesSince(r, r.sessionId, before)).toEqual([]);
    r.emit(r.sessionId, { type: 'message_start', role: 'assistant' });
    r.emit(r.sessionId, {
      type: 'message_update',
      role: 'assistant',
      partial: { role: 'assistant', content: [{ type: 'text', text: '助手回的' }] } as never,
    });
    await r.tick();
    expect(updatesSince(r, r.sessionId, before).map((u) => u.sessionUpdate)).toEqual(['agent_message_chunk']);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('kind 前缀启发八档：代表工具名各归其档', async () => {
    const r = await subscribedSession();
    const before = r.messages.length;
    const cases: Array<[string, string]> = [
      ['read_file', 'read'],
      ['write_file', 'edit'],
      ['delete_file', 'delete'],
      ['move_file', 'move'],
      ['bash', 'execute'],
      ['fetch_url', 'fetch'],
      ['think', 'think'],
      ['todo', 'other'],
    ];
    for (const [name] of cases) {
      r.emit(r.sessionId, { type: 'tool_execution_start', toolCallId: `call-${name}`, name, arguments: {} });
    }
    await r.tick();
    expect(
      updatesSince(r, r.sessionId, before)
        .filter((u) => u.sessionUpdate === 'tool_call')
        .map((u) => [u.name, u.kind]),
    ).toEqual(cases);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('同会话并发 prompt 共桶共终态：completed / aborted / failed+exhausted 三终态两 id 齐收同一应答；结算清桶后新 prompt 独立结算', async () => {
    const r = await bootSession();
    /** 该会话全部 prompt 应答帧（无 method、带 id 的出站帧） */
    const answers = (): Array<{ id: number | string | null; result?: unknown; error?: { message?: string } }> =>
      r.messages.filter((m) => m.method === undefined && m.id !== undefined && m.id !== null) as never;

    // 1) completed：两问齐收 end_turn
    const a1 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'a1' }] });
    const a2 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'a2' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    expect((await a1).result).toEqual({ stopReason: 'end_turn' });
    expect((await a2).result).toEqual({ stopReason: 'end_turn' });

    // 2) aborted：两问齐收 cancelled
    const b1 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'b1' }] });
    const b2 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'b2' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'aborted' });
    expect((await b1).result).toEqual({ stopReason: 'cancelled' });
    expect((await b2).result).toEqual({ stopReason: 'cancelled' });

    // 3) failed + exhausted：两次 failed 重持有——两问齐收最后一次失败的错误应答
    const c1 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'c1' }] });
    const c2 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'c2' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'error', errorMessage: '第一次错' });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'resumed' });
    r.emit(r.sessionId, { type: 'agent_start' });
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'error', errorMessage: '最后一次错' });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' });
    const rc1 = await c1;
    const rc2 = await c2;
    expect(rc1.error?.code).toBe(-32603);
    expect(rc2.error?.code).toBe(-32603);
    expect(rc1.error?.message).toContain('最后一次错');
    expect(rc2.error?.message).toContain('最后一次错');
    expect(rc1.error?.message).not.toContain('第一次错');
    expect(rc2.error?.message).not.toContain('第一次错');

    // 4) 结算清桶：此后新 prompt 独立结算——一次 agent_end 只应答它自己（恰一帧）
    const answeredBefore = answers().length;
    const d1 = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'd1' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'completed' });
    expect((await d1).result).toEqual({ stopReason: 'end_turn' });
    expect(answers().length).toBe(answeredBefore + 1);

    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });
});

describe('ACP 面：低级与残余遗漏清偿（03 §10.6 2026-12-03 批辛①）', () => {
  it('批甲（#28）：JSON-RPC 坏请求对象三分界——带合法 id 回原 id、无 id / 非对象 / 非标量 id 回 id null，残缺审批应答保守拒，迟到 Response 与合法通知零出站', async () => {
    // 未初始化前：坏请求对象校验先于 !initialized 闸（{} / null / [] 照回 id: null, -32600，不按无 id 通知吞掉）
    const uninit = rig();
    for (const raw of ['{}', 'null', '[]']) {
      const before = uninit.messages.length;
      uninit.sendRaw(raw);
      await uninit.tick();
      const added = uninit.messages.slice(before);
      expect(added, `uninit raw=${raw}`).toHaveLength(1);
      expect(added[0]!.id, `uninit raw=${raw}`).toBeNull();
      expect(added[0]!.error?.code, `uninit raw=${raw}`).toBe(-32600);
      expect(added[0]!.error?.message, `uninit raw=${raw}`).toContain('坏请求对象');
    }
    uninit.end();
    await expect(uninit.face.done).resolves.toBe(0);

    const logs: string[] = [];
    const r = await bootSession({ log: (m) => logs.push(m) });
    await r.ask('session/load', { sessionId: r.sessionId, cwd: '/tmp/ws' });

    const invalidCases: Array<[string, number | string | null]> = [
      ['null', null],
      ['[]', null],
      ['123', null],
      ['"bare-string"', null],
      ['{}', null],
      ['{"method":123}', null],
      ['{"method":""}', null],
      ['{"id":1}', 1],
      ['{"id":"str-1","method":123}', 'str-1'],
      ['{"id":2,"method":""}', 2],
      ['{"id":null,"method":123}', null],
      ['{"id":{},"method":123}', null],
      ['{"id":true,"method":123}', null],
      ['{"id":{}}', null],
      ['{"id":{},"method":"initialize","params":{}}', null],
      ['{"id":true,"method":"initialize","params":{}}', null],
      // params 在场非对象（字符串 / 数组 / 数字 / 布尔）：坏请求对象（修前 ?? {} 静默折成空参数受理）
      ['{"id":3,"method":"initialize","params":"bad"}', 3],
      ['{"id":4,"method":"session/list","params":[]}', 4],
      ['{"id":5,"method":"initialize","params":7}', 5],
      ['{"method":"session/list","params":true}', null],
    ];
    for (const [raw, expectedId] of invalidCases) {
      const before = r.messages.length;
      r.sendRaw(raw);
      await r.tick();
      const added = r.messages.slice(before);
      expect(added, `raw=${raw}`).toHaveLength(1);
      expect(added[0]!.id, `raw=${raw}`).toBe(expectedId);
      expect(added[0]!.error?.code, `raw=${raw}`).toBe(-32600);
      expect(added[0]!.error?.data, `raw=${raw}`).toBeUndefined();
    }

    // 命中在飞审批：数组形 ["acp-perm-1"] 不得靠 String() 强转误命中——回 -32600 且审批仍悬；
    // 残缺应答 {"id": req.id}（无 result / error 键）即时保守拒（fail-closed 不悬置）并留日志
    const ask1 = r.face.backend.askApproval!(r.sessionId, { summary: '残缺应答验证' });
    await r.tick();
    const req1 = r.messages.filter((m) => m.method === 'session/request_permission').pop()!;
    const beforeArr = r.messages.length;
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', id: [req1.id] }));
    await r.tick();
    expect(r.messages.slice(beforeArr)).toHaveLength(1);
    expect(r.messages.slice(beforeArr)[0]!.error?.code).toBe(-32600);
    expect(r.messages.slice(beforeArr)[0]!.id).toBeNull();
    // 审批仍在飞，紧接着发残缺应答 {"id": req1.id} → 保守拒 + 留诊断日志
    const logsBeforeIncomplete = logs.length;
    const beforeIncomplete = r.messages.length;
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', id: req1.id }));
    await expect(ask1).resolves.toBe('reject');
    expect(r.messages.slice(beforeIncomplete)).toHaveLength(0); // 绝不对 Response 回 Error
    expect(logs.slice(logsBeforeIncomplete).some((m) => m.includes('未识回复'))).toBe(true);

    // 迟到 Response（已决 req1.id 携 result）与未知 Response（携 error）均静默忽略、零出站帧；
    // 合法通知（无 id + 非空字符串 method）维持通知形零应答律
    const beforeResp = r.messages.length;
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', id: req1.id, result: { outcome: { outcome: 'cancelled' } } }));
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', id: 'ghost-req', error: { code: -1, message: 'late' } }));
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: r.sessionId } }));
    r.sendRaw(JSON.stringify({ jsonrpc: '2.0', method: 'unknown/notification' }));
    await r.tick();
    expect(r.messages.slice(beforeResp)).toHaveLength(0);

    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('批乙（#30）：session/load 与 session/resume 在场 cwd 须为非空绝对路径（-32602 先于会话状态与重放），缺席与 null 受理', async () => {
    let resumeCalls = 0;
    const r = rig({
      sessionLegs: {
        resumeSession: () => {
          resumeCalls += 1;
        },
      },
    });
    await r.ask('initialize', { protocolVersion: 1 });
    const created = await r.ask('session/new', { cwd: '/tmp/ws' });
    const sessionId = (created.result as { sessionId: string }).sessionId;
    r.sessions.get(sessionId)!.push({ type: 'user/message', seq: 0, time: 1, data: { content: '历史' } });

    for (const badCwd of ['relative/dir', '', 123, {}]) {
      const beforeUpdates = r.messages.filter((m) => m.method === 'session/update').length;
      const l = await r.ask('session/load', { sessionId, cwd: badCwd });
      expect(l.error?.code, `load cwd=${JSON.stringify(badCwd)}`).toBe(-32602);
      expect(l.error?.data).toBeUndefined();
      // load 拒收先于重放：零 session/update 外推
      expect(r.messages.filter((m) => m.method === 'session/update')).toHaveLength(beforeUpdates);

      const res = await r.ask('session/resume', { sessionId, cwd: badCwd });
      expect(res.error?.code, `resume cwd=${JSON.stringify(badCwd)}`).toBe(-32602);
      expect(res.error?.data).toBeUndefined();
    }
    // 判定序：不存在会话 + 相对 cwd → 形状档先于会话状态前置查（-32602 非 -32002）
    expect((await r.ask('session/load', { sessionId: 's-absent', cwd: 'rel/path' })).error?.code).toBe(-32602);
    expect((await r.ask('session/resume', { sessionId: 's-absent', cwd: 'rel/path' })).error?.code).toBe(-32602);
    expect(resumeCalls).toBe(0);

    // 缺席与 null 的 cwd 均受理
    expect((await r.ask('session/load', { sessionId })).error).toBeUndefined();
    expect((await r.ask('session/load', { sessionId, cwd: null })).error).toBeUndefined();
    expect((await r.ask('session/resume', { sessionId })).error).toBeUndefined();
    expect((await r.ask('session/resume', { sessionId, cwd: null })).error).toBeUndefined();
    expect(resumeCalls).toBe(2);

    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('批丁①与辛①（#31 / #32）：run 失败与 rejectInternal（无回帧 / 意外帧形）均回 -32603 不带 data 并留诊断日志', async () => {
    const logs: string[] = [];
    const r = await bootSession({ log: (m) => logs.push(m) });

    // 1) run 失败应答留诊断日志（修前只 writeError 不 log）
    const p = r.ask('session/prompt', { sessionId: r.sessionId, prompt: [{ type: 'text', text: 'fail' }] });
    await r.tick();
    r.emit(r.sessionId, { type: 'agent_end', status: 'failed', stopReason: 'error', errorMessage: '上游 502' });
    r.emit(r.sessionId, { type: 'retry_wait_end', outcome: 'exhausted' });
    const runResp = await p;
    expect(runResp.error?.code).toBe(-32603);
    expect(runResp.error?.data).toBeUndefined();
    expect(logs.some((m) => m.includes('run 失败') && m.includes('上游 502'))).toBe(true);

    // 2) rejectInternal 两形：协议核无回复 / 回意外帧形 → -32603 不带 data + 留诊断日志
    //    （生产序不可达的防御面——在协议核边界注入故障：prompt 动词无回帧 / 回 sessions 帧）
    const origHandle = r.face.core.handleRequest.bind(r.face.core);
    let mode: 'silent' | 'wrong-kind' = 'silent';
    r.face.core.handleRequest = ((req: { verb: string }) => {
      if (req.verb === 'prompt') {
        if (mode === 'silent') return; // 无任何回帧 → frame === undefined
        origHandle({ verb: 'sessions' }); // prompt 期待 ack → 意外帧形 sessions
        return;
      }
      origHandle(req as never);
    }) as typeof r.face.core.handleRequest;

    const logsBeforeSilent = logs.length;
    const silentResp = await r.ask('session/prompt', {
      sessionId: r.sessionId,
      prompt: [{ type: 'text', text: 'x' }],
    });
    expect(silentResp.error?.code).toBe(-32603);
    expect(silentResp.error?.data).toBeUndefined();
    expect(logs.slice(logsBeforeSilent).some((m) => m.includes('面内部错误') && m.includes('无回复'))).toBe(true);

    mode = 'wrong-kind';
    const logsBeforeWrong = logs.length;
    const wrongResp = await r.ask('session/prompt', {
      sessionId: r.sessionId,
      prompt: [{ type: 'text', text: 'y' }],
    });
    expect(wrongResp.error?.code).toBe(-32603);
    expect(wrongResp.error?.data).toBeUndefined();
    expect(logs.slice(logsBeforeWrong).some((m) => m.includes('面内部错误') && m.includes('sessions'))).toBe(true);

    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('辛①（#18）：扩展方法判定序交叉锁——腿缺席 + 坏参 → -32601；不存在会话 + 坏参 → -32602', async () => {
    // 1) 腿缺席 + 坏参 → 腿在场先于形状（一律 -32601）
    const bare = rig();
    await bare.ask('initialize', { protocolVersion: 1 });
    expect((await bare.ask('session/resume', { sessionId: '', cwd: 'rel' })).error?.code).toBe(-32601);
    expect((await bare.ask('session/list', { cwd: 'rel', cursor: '' })).error?.code).toBe(-32601);
    expect((await bare.ask('session/set_mode', { sessionId: '', modeId: 'bogus' })).error?.code).toBe(-32601);
    expect((await bare.ask(EXT_SET_MODEL_METHOD, { sessionId: '', modelId: '' })).error?.code).toBe(-32601);
    expect(
      (await bare.ask('session/set_config_option', { sessionId: '', configId: 'nope', value: '' })).error?.code,
    ).toBe(-32601);
    bare.end();
    await expect(bare.face.done).resolves.toBe(0);

    // 2) 腿在场 + 不存在会话 + 坏参 → 形状先于会话状态（一律 -32602 不带 data）
    const full = rig({
      sessionLegs: {
        resumeSession: () => {},
        setSandboxMode: () => {},
        listSessions: () => ({ ok: true, sessions: [], nextCursor: null }),
      },
      modelLegs: {
        modelCatalog: () => [{ id: 'p/m1', name: 'M1' }],
        modelOf: () => 'p/m1',
        setModelSpec: () => {},
      },
    });
    await full.ask('initialize', { protocolVersion: 1 });
    for (const [method, resp] of [
      ['resume', await full.ask('session/resume', { sessionId: 's-missing', cwd: 'rel' })],
      ['set_mode', await full.ask('session/set_mode', { sessionId: 's-missing', modeId: 'bogus' })],
      ['set_model', await full.ask(EXT_SET_MODEL_METHOD, { sessionId: 's-missing', modelId: '' })],
      [
        'set_config_option',
        await full.ask('session/set_config_option', { sessionId: 's-missing', configId: 'other', value: 'p/m1' }),
      ],
    ] as const) {
      expect(resp.error?.code, method).toBe(-32602);
      expect(resp.error?.data, method).toBeUndefined();
    }
    full.end();
    await expect(full.face.done).resolves.toBe(0);
  });

  it('辛①（#24）：request_permission 多条 suggestions 数组分支（allow-always-0 / 1 → suggestionIndex 精确映射）', async () => {
    const r = await bootSession();
    await r.ask('session/load', { sessionId: r.sessionId, cwd: '/tmp/ws' });
    const askPromise = r.face.backend.askApproval!(r.sessionId, {
      summary: '写入两文件',
      suggestions: ['write /a.txt', 'write /b.txt'],
    });
    await r.tick();
    const req = r.messages.filter((m) => m.method === 'session/request_permission').pop()!;
    expect(req.params?.options).toEqual([
      { optionId: 'allow-always-0', name: '始终允许（write /a.txt）', kind: 'allow_always' },
      { optionId: 'allow-always-1', name: '始终允许（write /b.txt）', kind: 'allow_always' },
      { optionId: 'allow-once', name: '允许本次', kind: 'allow_once' },
      { optionId: 'reject-once', name: '拒绝', kind: 'reject_once' },
    ]);
    r.respond(req.id as string, { outcome: { outcome: 'selected', optionId: 'allow-always-1' } });
    await expect(askPromise).resolves.toEqual({ answer: 'always', decision: { suggestionIndex: 1 } });
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('辛①（#26 / C-13）：EOF 收口直接摘除全会话订阅（isSubscribed 翻 false）', async () => {
    const r = await bootSession();
    await r.ask('session/load', { sessionId: r.sessionId, cwd: '/tmp/ws' });
    expect(r.face.core.isSubscribed(r.sessionId)).toBe(true);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
    expect(r.face.core.isSubscribed(r.sessionId)).toBe(false);
  });

  it('辛①（#33 / #35 / #36）：initialize authMethods 与 agentInfo 全形；三回执全形无 modes 键且 set_mode 零 update；缺模型目录时 set_config_option 回空数组', async () => {
    const r = rig({
      sessionLegs: {
        resumeSession: () => {},
        setSandboxMode: () => {},
      },
      modelLegs: {
        modelCatalog: () => [{ id: 'p/m1', name: 'M1' }],
        modelOf: () => 'p/m1',
        setModelSpec: () => {},
      },
    });
    const init = await r.ask('initialize', { protocolVersion: 1 });
    const initRes = init.result as {
      authMethods: unknown;
      agentInfo: unknown;
      agentCapabilities: Record<string, unknown>;
    };
    expect(initRes.authMethods).toEqual([]);
    expect(initRes.agentInfo).toEqual({ name: 'berry-agent', title: 'berry-agent', version: 'test' });
    // 模型腿在场 → agentCapabilities._meta 以反域名键公告官方下划线方法（2026-12-04 彻底收官批甲③）
    expect(initRes.agentCapabilities._meta).toEqual({ [EXT_SET_MODEL_CAP_KEY]: true });

    const expectedBlocks = {
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          type: 'select',
          category: 'model',
          currentValue: 'p/m1',
          options: [{ value: 'p/m1', name: 'M1' }],
        },
      ],
      // 官方扩展位反域名 _meta 镜像（2026-12-04 彻底收官批甲①③——撤除根级 models，MUST + SHOULD 偏离双清零）
      _meta: {
        [EXT_MODELS_KEY]: { availableModels: [{ modelId: 'p/m1', name: 'M1' }], currentModelId: 'p/m1' },
        [EXT_CONFIG_OPTIONS_KEY]: [
          {
            id: 'model',
            name: 'Model',
            type: 'select',
            category: 'model',
            currentValue: 'p/m1',
            options: [{ value: 'p/m1', name: 'M1' }],
          },
        ],
      },
    };
    const created = await r.ask('session/new', { cwd: '/tmp/ws' });
    const sessionId = (created.result as { sessionId: string }).sessionId;
    expect(created.result).toEqual({ sessionId, ...expectedBlocks }); // 全形锁：多出 modes 键即红
    expect((await r.ask('session/load', { sessionId })).result).toEqual(expectedBlocks);
    expect((await r.ask('session/resume', { sessionId })).result).toEqual(expectedBlocks);

    const beforeUpdates = r.messages.filter((m) => m.method === 'session/update').length;
    expect((await r.ask('session/set_mode', { sessionId, modeId: 'read_only' })).result).toEqual({});
    await r.tick();
    expect(r.messages.filter((m) => m.method === 'session/update')).toHaveLength(beforeUpdates); // 无 current_mode_update
    r.end();
    await expect(r.face.done).resolves.toBe(0);

    // 模型目录缺席但 setModelSpec 在场：new/load/resume 缺 models 与 configOptions，set_config_option 回 { configOptions: [] }
    const partial = rig({
      sessionLegs: { resumeSession: () => {} },
      modelLegs: { setModelSpec: () => {} },
    });
    await partial.ask('initialize', { protocolVersion: 1 });
    const pNew = await partial.ask('session/new', { cwd: '/tmp/ws' });
    const pSid = (pNew.result as { sessionId: string }).sessionId;
    expect(pNew.result).toEqual({ sessionId: pSid });
    expect((await partial.ask('session/load', { sessionId: pSid })).result).toEqual({});
    expect((await partial.ask('session/resume', { sessionId: pSid })).result).toEqual({});
    expect(
      (await partial.ask('session/set_config_option', { sessionId: pSid, configId: 'model', value: 'p/m1' })).result,
    ).toEqual({ configOptions: [] });
    partial.end();
    await expect(partial.face.done).resolves.toBe(0);
  });

  it('甲②·甲③（2026-12-04 彻底收官批）：反域名 _io.github.miuiadmin.berry-agent/set_model 受理与错误面；旧名 session/set_model 与 _berry-agent/set_model 均退役回 -32601；模型腿缺席不公告且 -32601', async () => {
    const calls: Array<[string, string]> = [];
    const r = rig({ modelLegs: { setModelSpec: (sid, spec) => void calls.push([sid, spec]) } });
    await r.ask('initialize', { protocolVersion: 1 });
    const created = await r.ask('session/new', { cwd: '/tmp/ws' });
    const sessionId = (created.result as { sessionId: string }).sessionId;
    // 官方反域名下划线形
    expect((await r.ask(EXT_SET_MODEL_METHOD, { sessionId, modelId: 'p/m2' })).result).toEqual({});
    expect(calls).toEqual([[sessionId, 'p/m2']]);
    // 占坑旧名 session/set_model 与旧无点段 _berry-agent/set_model 均已退役 → -32601（消息以 Method not found 起头）
    for (const retired of ['session/set_model', '_berry-agent/set_model']) {
      const resp = await r.ask(retired, { sessionId, modelId: 'p/m3' });
      expect(resp.error?.code, retired).toBe(-32601);
      expect(resp.error?.message, retired).toMatch(new RegExp(`^Method not found: ${retired.replace('/', '\\/')}`));
    }
    expect(calls).toEqual([[sessionId, 'p/m2']]); // 退役旧名不触达落账位
    // 同错误面：会话不存在 -32002 + data.sessionId；缺参 -32602
    const missing = await r.ask(EXT_SET_MODEL_METHOD, { sessionId: 's-nope', modelId: 'p/m2' });
    expect(missing.error).toMatchObject({ code: -32002, data: { sessionId: 's-nope' } });
    expect((await r.ask(EXT_SET_MODEL_METHOD, { sessionId })).error?.code).toBe(-32602);
    // 未识别的下划线方法仍 -32601（官方 Extensibility：SHOULD respond with Method not found）
    const unknown = await r.ask(`_${EXT_PREFIX}/no_such`, { sessionId });
    expect(unknown.error?.code).toBe(-32601);
    expect(unknown.error?.message).toContain('Method not found');
    r.end();
    await expect(r.face.done).resolves.toBe(0);

    // 模型腿缺席：不公告、反域名方法回 -32601
    const bare = rig({ sessionLegs: { setSandboxMode: () => {} } });
    const bareInit = (await bare.ask('initialize', { protocolVersion: 1 })).result as {
      agentCapabilities: Record<string, unknown>;
    };
    expect(Object.hasOwn(bareInit.agentCapabilities, '_meta')).toBe(false); // 不虚报
    const bareSid = ((await bare.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string }).sessionId;
    expect((await bare.ask(EXT_SET_MODEL_METHOD, { sessionId: bareSid, modelId: 'x' })).error?.code).toBe(-32601);
    bare.end();
    await expect(bare.face.done).resolves.toBe(0);
  });

  it('甲①（2026-12-04 彻底收官批）：三回执无根级 models（零 MUST 偏离）、反域名 _meta 镜像齐备；模型目录缺席时零 _meta', async () => {
    const r = rig({
      sessionLegs: { resumeSession: () => {} },
      modelLegs: { modelCatalog: () => [{ id: 'p/m1', name: 'M1' }], modelOf: () => 'p/m1', setModelSpec: () => {} },
    });
    await r.ask('initialize', { protocolVersion: 1 });
    const created = (await r.ask('session/new', { cwd: '/tmp/ws' })).result as Record<string, unknown>;
    const sessionId = created.sessionId as string;
    for (const res of [
      created,
      (await r.ask('session/load', { sessionId })).result as Record<string, unknown>,
      (await r.ask('session/resume', { sessionId })).result as Record<string, unknown>,
    ]) {
      expect(Object.hasOwn(res, 'models')).toBe(false); // 根级 models 彻底撤除
      const meta = res._meta as Record<string, unknown>;
      expect(meta[EXT_MODELS_KEY]).toEqual({
        availableModels: [{ modelId: 'p/m1', name: 'M1' }],
        currentModelId: 'p/m1',
      });
      expect(meta[EXT_CONFIG_OPTIONS_KEY]).toEqual(res.configOptions);
    }
    r.end();
    await expect(r.face.done).resolves.toBe(0);

    const partial = rig({ modelLegs: { setModelSpec: () => {} } });
    await partial.ask('initialize', { protocolVersion: 1 });
    const pSid = ((await partial.ask('session/new', { cwd: '/tmp/ws' })).result as { sessionId: string }).sessionId;
    expect((await partial.ask('session/load', { sessionId: pSid })).result).toEqual({});
    partial.end();
    await expect(partial.face.done).resolves.toBe(0);
  });

  it('批丁②·丁③（#39 / #40）：parsePrompt 错文写实本面承载集；$/cancel_request 日志标协议级可选通知', async () => {
    const logs: string[] = [];
    const r = await bootSession({ log: (m) => logs.push(m) });

    const badBlock = await r.ask('session/prompt', {
      sessionId: r.sessionId,
      prompt: [{ type: 'audio', data: 'x', mimeType: 'audio/wav' }],
    });
    expect(badBlock.error?.code).toBe(-32602);
    expect(badBlock.error?.message).toContain('本面仅承载 text/image/resource_link');
    expect(badBlock.error?.message).not.toContain('v1 声明集 =');

    r.notify('$/cancel_request', { requestId: 99 });
    r.notify('fs/read_text_file', { sessionId: r.sessionId, path: '/x' });
    await r.tick();
    expect(logs.some((m) => m.includes('$/cancel_request') && m.includes('协议级可选通知·本面未承载'))).toBe(true);
    expect(logs.some((m) => m.includes('$/cancel_request') && m.includes('v1 声明集外'))).toBe(false);
    expect(logs.some((m) => m.includes('fs/read_text_file') && m.includes('v1 声明集外'))).toBe(true);

    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });

  it('收官复审扫尾（set_mode 原型链键防护）：toString / constructor / __proto__ / hasOwnProperty / valueOf 在不存在会话与活跃会话上均回 -32602 不带 data', async () => {
    const modes: Array<[string, string]> = [];
    const r = rig({
      sessionLegs: {
        setSandboxMode: (sid, mode) => modes.push([sid, mode]),
      },
    });
    await r.ask('initialize', { protocolVersion: 1 });
    const created = await r.ask('session/new', { cwd: '/tmp/ws' });
    const sessionId = (created.result as { sessionId: string }).sessionId;

    // 修前 SANDBOX_BY_ACP_MODE[modeId] 查出 Object.prototype 函数/对象，绕过 -32602 形状校验：
    // 不存在会话错回 -32002 SESSION_NOT_FOUND，活跃会话穿透到 setSandboxMode
    for (const protoKey of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
      for (const sid of ['s-missing', sessionId]) {
        const resp = await r.ask('session/set_mode', { sessionId: sid, modeId: protoKey });
        expect(resp.error?.code, `sid=${sid} modeId=${protoKey}`).toBe(-32602);
        expect(resp.error?.data, `sid=${sid} modeId=${protoKey}`).toBeUndefined();
      }
    }
    expect(modes).toEqual([]);
    r.end();
    await expect(r.face.done).resolves.toBe(0);
  });
});
