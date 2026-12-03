/**
 * sdk/mcp 件测试（批 13f——MCP server 包装面）。
 *
 * 协议级全注入：假装配桥（内存会话宇宙）+ PassThrough 传输对——受理/
 * admit/深校验/错误码全走真协议核（单源验证），只桥面为假。锁：五方法
 * 受理/两工具映射投影/幂等 admit 两档/业务错 isError 位/协议错码位/
 * 通知零应答/版本回显制/零直播面（事务外活体帧弃）/EOF 优雅收口/
 * prompt 幽灵订阅即撤 + headless ask 即时 unavailable（http 面同律反制）。
 *
 * 应答等待位：PassThrough 'data' 事件异步派发——ask() 以 id 关联 promise
 * 逐请求等待（发号器模块级自增），通知/坏行等无 id 面走 tick 刷帧后断言。
 *
 * 受理段注册码收容锁（03 §10.6 67 轮批注——三传输同律执法完形）：受理腿
 * （getEntries 重放腿/prompt 查重腿）经装配桥撞库面铸损（注册码族 BaseError）
 * 折 error 帧出工具结果 isError 位、连接存活续答；非注册码裸 Error 维持
 * 崩溃编排 fail-loud 不被收容（负向锁）。
 */
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';

import type { SdkDurableEntry } from '../../src/channels/index.js';
import { BaseError } from '../../src/contracts/index.js';

import { MCP_POLL_TOOL_NAME, MCP_PROMPT_TOOL_NAME, runMcpFace, type McpFaceHandle, type SdkMcpBridge } from './mcp.js';

/** JSON-RPC 应答帧形（测试断言面） */
interface RpcResponse {
  jsonrpc: string;
  id: number | string | null;
  result?: {
    protocolVersion?: string;
    capabilities?: { tools?: unknown };
    serverInfo?: { name: string; version: string };
    tools?: Array<{ name: string; inputSchema?: { required?: string[] } }>;
    content?: Array<{ type: string; text: string }>;
    isError?: boolean;
  };
  error?: { code: number; message: string };
}

/** 内存会话事件（假桥宇宙） */
interface MemEvent {
  type: string;
  seq: number;
  time: number;
  data: unknown;
}

/** id 发号器（ask 关联位——模块级自增；各 rig 间唯一即可） */
let seq = 0;

/**
 * 测试速记：假桥 + 传输对 + 应答账。
 *
 * @param bridgePatch 假桥方法浅覆写位（harness 注入位合法——受理/admit/深校验
 * 语义仍全走真协议核，只桥面铸损形〔抛注册码族 BaseError 等〕经此注入——
 * 67 轮批注收容锁消费位）
 */
function rig(bridgePatch?: Partial<SdkMcpBridge>) {
  const input = new PassThrough();
  const output = new PassThrough();
  output.setEncoding('utf8');
  const responses: RpcResponse[] = [];
  /** id → 应答等待者（ask 逐请求等待位） */
  const waiters = new Map<number, (r: RpcResponse) => void>();
  let buf = '';
  output.on('data', (chunk: string) => {
    buf += chunk;
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length === 0) continue;
      const resp = JSON.parse(line) as RpcResponse;
      responses.push(resp);
      const waiter = typeof resp.id === 'number' ? waiters.get(resp.id) : undefined;
      if (waiter !== undefined) {
        waiters.delete(resp.id as number);
        waiter(resp);
      }
    }
  });

  const sessions = new Map<string, MemEvent[]>();

  // 假装配桥：受理语义（admit/先决门/深校验/错误码）全在真协议核单源——
  // 桥面只兑现内存会话宇宙（submit 建会话落事件/查面窗口投影同语义）
  const bridge: SdkMcpBridge = {
    submitPrompt: (submit) => {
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
      for (const event of sessions.get(sessionId) ?? []) {
        if (event.type !== 'user/message') continue;
        const data = event.data as { dedupeKey?: string; content?: unknown };
        if (data.dedupeKey === messageId) return typeof data.content === 'string' ? data.content : '';
      }
      return undefined;
    },
    interruptSession: () => {},
    queryEntries: (sessionId, since) => {
      const log = sessions.get(sessionId) ?? [];
      const entries: SdkDurableEntry[] = log
        .filter((e) => e.seq > since && e.seq < log.length)
        .map((e) => ({ type: e.type, seq: e.seq, time: e.time, data: e.data }));
      return { entries };
    },
    listSessions: () => [],
    countSessions: () => 0,
    highWaterOf: (sessionId) => sessions.get(sessionId)?.length,
    sessionStateOf: (sessionId) => (sessions.has(sessionId) ? 'open' : 'missing'),
    retryProbeOf: () => null,
    // 注入位浅覆写（尾展开胜出——铸损形替换对应桥方法，其余桥面原样）
    ...(bridgePatch ?? {}),
  };

  const logs: string[] = [];
  const face: McpFaceHandle = runMcpFace({
    io: { input, output },
    bridge,
    serverInfo: { name: 'berry-agent', version: 'test' },
    log: (message) => logs.push(message),
  });

  return {
    responses,
    logs,
    face,
    sessions,
    /** 传输对流（传输面坏死 / 迟到 error 注入的断言面——2026-12-03 存量同类位清偿锁） */
    input,
    output,
    /** 发一条 JSON-RPC 请求并等待该 id 应答（'data' 异步派发的等待位） */
    ask: (method: string, params?: unknown): Promise<RpcResponse> =>
      new Promise((resolve) => {
        const id = ++seq;
        waiters.set(id, resolve);
        input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      }),
    /** 发通知（id 缺席——零应答面） */
    notify: (method: string): void => {
      input.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`);
    },
    /** 发裸行（坏行注入） */
    sendRaw: (line: string): void => {
      input.write(`${line}\n`);
    },
    /** 刷一拍（无 id 面的等待位：让 'data' 事件落地） */
    tick: async (): Promise<void> => {
      await new Promise((resolve) => setImmediate(resolve));
    },
    end: (): void => {
      input.end();
    },
  };
}

/** 工具结果文本解析（content[0].text → JSON） */
function toolJson(resp: RpcResponse): Record<string, unknown> {
  expect(resp.result?.content?.[0]?.type).toBe('text');
  return JSON.parse(resp.result!.content![0]!.text!) as Record<string, unknown>;
}

describe('MCP 五方法协议面（10.1 反向位同集）', () => {
  it('initialize：已知集回显 + capabilities/serverInfo', async () => {
    const r = rig();
    const resp = await r.ask('initialize', { protocolVersion: '2024-11-05' });
    expect(resp.result?.protocolVersion).toBe('2024-11-05'); // 已知集内回显
    expect(resp.result?.capabilities?.tools).toEqual({}); // 工具面在场
    expect(resp.result?.serverInfo).toEqual({ name: 'berry-agent', version: 'test' });
    r.end();
  });

  it('initialize：未知/缺席版本 → 服务端缺省', async () => {
    const r = rig();
    expect((await r.ask('initialize', { protocolVersion: '1999-01-01' })).result?.protocolVersion).toBe('2025-06-18');
    expect((await r.ask('initialize', {})).result?.protocolVersion).toBe('2025-06-18');
    r.end();
  });

  it('notifications/initialized：通知零应答（id 缺席不回）', async () => {
    const r = rig();
    r.notify('notifications/initialized');
    await r.tick();
    expect(r.responses).toHaveLength(0);
    r.end();
  });

  it('ping → 空结果；未知方法 -32601；坏行 -32700 id null', async () => {
    const r = rig();
    expect((await r.ask('ping')).result).toEqual({});
    expect((await r.ask('resources/list')).error?.code).toBe(-32601);
    r.sendRaw('{broken');
    await r.tick();
    expect(r.responses.find((resp) => resp.id === null)?.error?.code).toBe(-32700);
    r.end();
  });

  it('tools/list：两件收窄面 + required 位', async () => {
    const r = rig();
    const tools = (await r.ask('tools/list')).result?.tools;
    expect(tools?.map((t) => t.name)).toEqual([MCP_PROMPT_TOOL_NAME, MCP_POLL_TOOL_NAME]);
    expect(tools?.[0]?.inputSchema?.required).toEqual(['message']);
    expect(tools?.[1]?.inputSchema?.required).toEqual(['sessionId']);
    r.end();
  });
});

describe('berry-agent 工具（→ prompt 动词——受理即回执）', () => {
  it('受理回执投影：sessionId/messageId/duplicate/routedChannel/highWaterSeq', async () => {
    const r = rig();
    const resp = await r.ask('tools/call', {
      name: MCP_PROMPT_TOOL_NAME,
      arguments: { message: '问', messageId: 'm-1' },
    });
    const payload = toolJson(resp);
    expect(payload.sessionId).toBe('s-1');
    expect(payload.messageId).toBe('m-1');
    expect(payload.duplicate).toBe(false);
    expect(payload.routedChannel).toBe('followUp');
    expect(typeof payload.highWaterSeq).toBe('number');
    r.end();
  });

  it('messageId 缺省随机唯一键 mcp-<randomUUID>（幂等语义未申请即不虚构——键不复用；修前按连接计数 mcp-N，进程重启后续接会话的首个不带键调用必撞旧进程同号键）', async () => {
    const r = rig();
    const first = toolJson(await r.ask('tools/call', { name: MCP_PROMPT_TOOL_NAME, arguments: { message: 'a' } }));
    const second = toolJson(
      await r.ask('tools/call', {
        name: MCP_PROMPT_TOOL_NAME,
        arguments: { message: 'b', sessionId: String(first.sessionId) },
      }),
    );
    const uuidForm = /^mcp-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    expect(String(first.messageId)).toMatch(uuidForm);
    expect(String(second.messageId)).toMatch(uuidForm);
    expect(second.messageId).not.toBe(first.messageId);
    expect(second.duplicate).toBe(false);
    r.end();
  });

  it('幂等 admit：同键同内容重发 → duplicate 收执', async () => {
    const r = rig();
    const first = toolJson(
      await r.ask('tools/call', { name: MCP_PROMPT_TOOL_NAME, arguments: { message: '问', messageId: 'k' } }),
    );
    const again = toolJson(
      await r.ask('tools/call', { name: MCP_PROMPT_TOOL_NAME, arguments: { message: '问', messageId: 'k' } }),
    );
    expect(first.duplicate).toBe(false);
    expect(again.duplicate).toBe(true);
    expect(again.sessionId).toBe(first.sessionId); // 重发走原会话（messageIndex 反查）
    r.end();
  });

  it('同键异内容 → SDK_MESSAGE_CONFLICT（isError 位——业务错非协议错）', async () => {
    const r = rig();
    await r.ask('tools/call', { name: MCP_PROMPT_TOOL_NAME, arguments: { message: '问', messageId: 'k' } });
    const resp = await r.ask('tools/call', {
      name: MCP_PROMPT_TOOL_NAME,
      arguments: { message: '别的', messageId: 'k' },
    });
    expect(resp.result?.isError).toBe(true);
    expect(resp.result?.content?.[0]?.text).toContain('SDK_MESSAGE_CONFLICT');
    r.end();
  });

  it('missing 会话续接 → SESSION_NOT_FOUND（isError 位）', async () => {
    const r = rig();
    const resp = await r.ask('tools/call', {
      name: MCP_PROMPT_TOOL_NAME,
      arguments: { message: '问', sessionId: 'ghost', messageId: 'm' },
    });
    expect(resp.result?.isError).toBe(true);
    expect(resp.result?.content?.[0]?.text).toContain('SESSION_NOT_FOUND');
    r.end();
  });

  it('参数形不符（message 非 string）→ 同源深校验拒（参数不符文案）', async () => {
    const r = rig();
    const resp = await r.ask('tools/call', { name: MCP_PROMPT_TOOL_NAME, arguments: { message: 42 } });
    expect(resp.result?.isError).toBe(true);
    expect(resp.result?.content?.[0]?.text).toContain('参数不符');
    r.end();
  });
});

describe('berry-agent-reply 工具（→ getEntries 投影）', () => {
  /** 预置会话 s1 事件 seq 0..3 */
  function seeded() {
    const r = rig();
    r.sessions.set(
      's1',
      Array.from({ length: 4 }, (_, i) => ({ type: 'assistant/message', seq: i, time: 1, data: { n: i } })),
    );
    return r;
  }

  it('窗口投影：since=1 → (1,4) 窗 + lastSeq = 末条', async () => {
    const r = seeded();
    const payload = toolJson(
      await r.ask('tools/call', { name: MCP_POLL_TOOL_NAME, arguments: { sessionId: 's1', since: 1 } }),
    );
    expect((payload.entries as Array<{ seq: number }>).map((e) => e.seq)).toEqual([2, 3]);
    expect(payload.lastSeq).toBe(3);
    r.end();
  });

  it('since 缺省 -1 从头全窗', async () => {
    const r = seeded();
    const payload = toolJson(await r.ask('tools/call', { name: MCP_POLL_TOOL_NAME, arguments: { sessionId: 's1' } }));
    expect((payload.entries as Array<{ seq: number }>).map((e) => e.seq)).toEqual([0, 1, 2, 3]);
    r.end();
  });

  it('空窗：entries 空 + lastSeq = 续读位原样回显', async () => {
    const r = seeded();
    const payload = toolJson(
      await r.ask('tools/call', { name: MCP_POLL_TOOL_NAME, arguments: { sessionId: 's1', since: 3 } }),
    );
    expect(payload.entries).toEqual([]);
    expect(payload.lastSeq).toBe(3); // 无进展不虚报
    r.end();
  });

  it('missing 会话 → SESSION_NOT_FOUND（isError 位）', async () => {
    const r = rig();
    const resp = await r.ask('tools/call', { name: MCP_POLL_TOOL_NAME, arguments: { sessionId: 'ghost' } });
    expect(resp.result?.isError).toBe(true);
    expect(resp.result?.content?.[0]?.text).toContain('SESSION_NOT_FOUND');
    r.end();
  });
});

describe('幽灵订阅反制（http 面同律——MCP 面结构性零直播线）', () => {
  it('prompt fresh 受理后自动订阅即撤：isSubscribed(sessionId) === false', async () => {
    const r = rig();
    const payload = toolJson(
      await r.ask('tools/call', { name: MCP_PROMPT_TOOL_NAME, arguments: { message: '问', messageId: 'm-1' } }),
    );
    expect(payload.sessionId).toBe('s-1');
    // 修前：核内自动订阅（13b 定形）受理后滞留 → true——幽灵订阅击穿
    // headless fail-closed 判据（askApproval 误判有观众）；受理即撤后判据
    // 与真观众同步（MCP 面永无直播线——撤面恒正确）
    expect(r.face.core.isSubscribed('s-1')).toBe(false);
    r.end();
  });

  it('headless ask（无订阅者）即时 unavailable 不悬挂（Promise.race 超时锚）', async () => {
    const r = rig();
    const payload = toolJson(
      await r.ask('tools/call', { name: MCP_PROMPT_TOOL_NAME, arguments: { message: '问', messageId: 'm-ask' } }),
    );
    const sessionId = String(payload.sessionId);
    // 超时锚：修前幽灵订阅骗过 fail-closed 判据 → ask 帧入 sink（事务外
    // 弃帧）→ 应答 Promise 悬挂 → 锚胜出落 'hang'；修后 isSubscribed=false
    // → 同步路立即 resolve('unavailable')（04 §9 headless 律——结构性无人
    // 可答，非用户主动取消）
    const anchor = new Promise<'hang'>((resolve) => setTimeout(() => resolve('hang'), 500));
    const answer = await Promise.race([r.face.backend.askApproval!(sessionId, { summary: '测试审批' }), anchor]);
    expect(answer).toBe('unavailable');
    r.end();
  });
});

describe('受理段注册码收容（67 轮批注——三传输同律：stdio 面件D 同律完形）', () => {
  /** 预置会话 s1（sessionStateOf 过——受理腿真触达库面读位非 SESSION_NOT_FOUND 早退） */
  const seeded = (r: ReturnType<typeof rig>): ReturnType<typeof rig> => {
    r.sessions.set('s1', [{ type: 'user/message', seq: 0, time: 1, data: {} }]);
    return r;
  };

  it('锁1 getEntries 腿撞注册码：折 error 帧出工具结果 isError 位 + 码直出（修前：异常穿出 onData 击杀进程）', async () => {
    const r = seeded(
      rig({
        queryEntries: () => {
          throw new BaseError('PERSIST_DATA_CORRUPT', '[PERSIST_DATA_CORRUPT] 测试铸损');
        },
      }),
    );
    // 修前红：roundTrip 无 catch，注册码族 BaseError 沿 callTool→handleMessage→
    // onData 穿出 data 监听器（首写派发走流缓冲异步路——异常归因本测试体即
    // uncaughtException 击杀整 berry mcp 进程的缺陷形）；修后按请求收容折
    // error 帧，translate 投影出工具结果 isError 位 + 注册码直出
    const resp = await r.ask('tools/call', { name: MCP_POLL_TOOL_NAME, arguments: { sessionId: 's1', since: 0 } });
    expect(resp.result?.isError).toBe(true);
    expect(JSON.parse(resp.result!.content![0]!.text!)).toMatchObject({ code: 'PERSIST_DATA_CORRUPT' });
    r.end();
  });

  it('锁2 续答锁：收容后同 rig ping 正常应答（连接存活——单请求拒不连坐进程）', async () => {
    const r = seeded(
      rig({
        queryEntries: () => {
          throw new BaseError('PERSIST_DATA_CORRUPT', '[PERSIST_DATA_CORRUPT] 测试铸损');
        },
      }),
    );
    const contained = await r.ask('tools/call', { name: MCP_POLL_TOOL_NAME, arguments: { sessionId: 's1' } });
    expect(contained.result?.isError).toBe(true); // 先证收容位已触发
    expect((await r.ask('ping')).result).toEqual({}); // 修前红：首 ask 异常已穿杀——此行不可达
    r.end();
  });

  it('锁3 崩溃编排维持锁（负向）：非注册码裸 Error 不被收容——异常逃逸维持 fail-loud', async () => {
    const r = seeded(
      rig({
        queryEntries: () => {
          throw new Error('真 bug 面');
        },
      }),
    );
    // 双路径逃逸账（serve-entry.test captureUncaught 同款装具）：流写派发时序
    // （首写缓冲异步路/稳态同步路）不 影响 断言——同步形落 try 捕、异步形落
    // process 级 uncaughtException 捕获账（多听众形下 vitest 按「用户已处理」
    // 不接管——不污染套件报面）；收容形则两账皆空 + 应答 isError 帧（负向锁
    // 断言面 = 收容律不得吞真 bug 面）
    let thrownSync: unknown;
    try {
      r.ask('tools/call', { name: MCP_POLL_TOOL_NAME, arguments: { sessionId: 's1' } }); // 不 await——应答永不达
    } catch (err) {
      thrownSync = err; // 同步穿出形
    }
    const escaped: unknown[] = [];
    const onUncaught = (err: unknown): void => {
      escaped.push(err);
    };
    const onRejection = (err: unknown): void => {
      escaped.push(err);
    };
    // 双通道监听（多听众形下 vitest 按「用户已处理」不接管——不污染套件报面）：
    // 逃逸面随派发时序落 uncaughtException（同步 flush 形）或
    // unhandledRejection（promise 链 flush 形——实测 rig 上下文首写走此路）
    process.on('uncaughtException', onUncaught);
    process.on('unhandledRejection', onRejection);
    try {
      // 异步派发拍落地（流缓冲 flush 走 nextTick/microtask 链——循环拍守候，
      // 拍数上限防挂死）
      for (let i = 0; i < 50 && thrownSync === undefined && escaped.length === 0; i += 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    } finally {
      process.off('uncaughtException', onUncaught);
      process.off('unhandledRejection', onRejection);
    }
    const surface = thrownSync !== undefined ? [thrownSync] : escaped;
    expect(surface).toHaveLength(1); // 恰一枚真 bug 面（两路互斥——不双计）
    expect((surface[0] as Error).message).toMatch(/真 bug 面/);
    // 对照：无收容帧（真 bug 面不折 isError 应答）
    expect(r.responses).toHaveLength(0);
    r.end();
  });

  it('锁4 prompt 查重腿同律锁：lookupDedupeKey 撞注册码 → isError 位 + 码直出', async () => {
    const r = seeded(
      rig({
        lookupDedupeKey: () => {
          throw new BaseError('PERSIST_DATA_CORRUPT', '[PERSIST_DATA_CORRUPT] 测试铸损');
        },
      }),
    );
    const resp = await r.ask('tools/call', {
      name: MCP_PROMPT_TOOL_NAME,
      arguments: { message: '问', sessionId: 's1', messageId: 'm-corrupt' },
    });
    expect(resp.result?.isError).toBe(true);
    expect(JSON.parse(resp.result!.content![0]!.text!)).toMatchObject({ code: 'PERSIST_DATA_CORRUPT' });
    r.end();
  });
});

describe('未知工具与收口', () => {
  it('未知工具 → -32602（协议参数错——两件闭集外）', async () => {
    const r = rig();
    const resp = await r.ask('tools/call', { name: 'codex', arguments: {} });
    expect(resp.error?.code).toBe(-32602);
    r.end();
  });

  it('EOF → done 优雅 0；dispose 幂等双调不抛', async () => {
    const r = rig();
    await r.ask('ping');
    r.end();
    await expect(r.face.done).resolves.toBe(0);
    r.face.dispose(); // 幂等（宿主 closer 双保险位）
    r.face.dispose();
  });
});

describe('传输面收口守卫（2026-12-03 存量同类位清偿——03 §10.6 MCP 条同日补注）', () => {
  it('收口后迟到的 stdin / stdout error 零逃逸且零重复留痕（监听保留作 no-op——删 if(settled) 守卫即红）', async () => {
    const r = rig();
    await r.ask('ping');
    r.end();
    await expect(r.face.done).resolves.toBe(0);
    const beforeLogs = r.logs.length;
    expect(() => r.input.emit('error', new Error('late stdin error'))).not.toThrow();
    expect(() => r.output.emit('error', Object.assign(new Error('late write EPIPE'), { code: 'EPIPE' }))).not.toThrow();
    // 删 onInputError / onOutputError 首行 if (settled) return 守卫时，两路都会再写 log
    expect(r.logs).toHaveLength(beforeLogs);
  });

  it('同 chunk 首行应答写出即同步坏死 → face 退 1，余行不再分派（协议核 handleRequest 与桥 submitPrompt 零触达、死面零再写）', async () => {
    let prompts = 0;
    let writeCalls = 0;
    let coreCalls = 0;
    const r = rig({
      submitPrompt: () => {
        prompts += 1;
        return { sessionId: 's-x', routedChannel: 'followUp' as const };
      },
    });
    const origHandle = r.face.core.handleRequest.bind(r.face.core);
    r.face.core.handleRequest = ((req: Parameters<typeof origHandle>[0]) => {
      coreCalls += 1;
      origHandle(req);
    }) as typeof r.face.core.handleRequest;
    // 输出流写向同步坏死（EPIPE）
    r.output.write = (() => {
      writeCalls += 1;
      r.output.emit('error', new Error('sync EPIPE'));
      return false;
    }) as typeof r.output.write;
    r.input.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })}\n${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: MCP_PROMPT_TOOL_NAME, arguments: { message: '不得受理' } } })}\n`,
    );
    await expect(r.face.done).resolves.toBe(1);
    expect(writeCalls).toBe(1); // 仅首行 ping 写出一次，死面零再写
    expect(coreCalls).toBe(0); // 首行收口即停环——第二行 tools/call 绝不再触达协议核（删 onData break 即红）
    expect(prompts).toBe(0);
    expect(() => r.output.emit('error', new Error('late EPIPE'))).not.toThrow();
  });
});
