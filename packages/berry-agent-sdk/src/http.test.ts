/**
 * http 传输测试（批 13f-3）——真实 node:http fake face：路由/鉴权头/体去 verb
 * 执法、204 无应答档、非 2xx 错误体还原错误帧、SSE 直播档（重放→界标→resolve→
 * 直播帧、ping 注释行跳过、建流失败投形拒绝）。
 *
 * 传输错误面回归锁四件（sweep-4 idx 17/20/21/24）：
 * - noDelta 布尔词面宿主对拍——face 镜像宿主解码位只认字面 true/false（idx 17）；
 * - 应答阶段连接夭折 → 限期 reject（res error 接线——不悬挂，idx 20）；
 * - replay-end 界标前断连/干净收流 → openLive reject（建立期守卫，idx 21）；
 * - liveClose 流账纪律——摘账先于销毁（模块缝单测，idx 24）。
 *
 * SDK 活体终局信号面回归锁四件（挖掘 74 轮件3）：
 * - end 终局——已建立后干净收流（FIN 形）补终局诊断 warn + ended settle；
 * - 收向静默看门狗——注入短界值、静默超界判流死（warn + 销毁 + ended）；
 * - handle.close 主动退订同触发 ended——流已终非错误（零终局诊断）；
 * - 终局恰 settle 一次——end 后续 close 事件/再退订不重复诊断、身份不变。
 *
 * SDK 建流期死判主窗补位回归锁两件 + s-rst 终局路补锁（挖掘 75 轮件1）：
 * - 头前窗——net 黑洞面收连永不写任何字节，看门狗（武装位在请求发起位）
 *   触发即 reject SDK_TRANSPORT_OPEN_SILENCE（修前武装在应答回调 200 路内
 *   ——回调永不进入即零死判，openLive 悬挂红）；
 * - 非 200 错误体读毕前窗——502 头后持线静默同法 reject（修前非 200 分支
 *   return 前零武装——悬挂红）；
 * - s-rst 终局路——74 轮 rig 四档中唯一零 it 消费档补锁（已建立活体斩
 *   socket → res error 路：warn 诊断 + ended settle）。
 */
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import { afterAll, describe, expect, it } from 'vitest';

import { createSdkClient } from './client.js';
import { httpSdkTransport } from './http.js';
import * as httpModule from './http.js';
import type { SdkTransport } from './types.js';

/** fake face 录账（服务端视角断言位） */
interface FaceLog {
  prompts: Array<{ headers: IncomingMessage['headers']; body: Record<string, unknown> }>;
  interrupts: number;
  entriesCalls: Array<Record<string, unknown>>;
  decideCalls: Array<Record<string, unknown>>;
  eventsQueries: string[];
}

const TOKEN = 't-test-1';

/** 起 fake face（127.0.0.1:0 随机口）——路由语义与 13e HTTP face 一一对应 */
async function startFace(): Promise<{ transport: SdkTransport; log: FaceLog; close: () => Promise<void> }> {
  const log: FaceLog = { prompts: [], interrupts: 0, entriesCalls: [], decideCalls: [], eventsQueries: [] };
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://face.test');
    const readJson = async (): Promise<Record<string, unknown>> => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
    };
    const sendJson = (r: ServerResponse, status: number, payload: unknown): void => {
      r.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      r.end(JSON.stringify(payload));
    };

    if (req.method === 'POST' && url.pathname === '/v1/prompt') {
      void readJson().then((body) => {
        log.prompts.push({ headers: { ...req.headers }, body });
        if (body.sessionId === 's-sever') {
          // 应答中断谱（idx 20）：写部分体后斩 socket——错误只发在客户端 res
          // （ECONNRESET），req error 不触发——不挂 res.on('error') 即悬挂
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
          res.write('{"kind":"ack","sessionI');
          setTimeout(() => res.socket?.destroy(), 20);
          return;
        }
        if (body.sessionId === 's-none') {
          sendJson(res, 404, { kind: 'error', code: 'SESSION_NOT_FOUND', message: '无此会话' });
          return;
        }
        sendJson(res, 200, {
          kind: 'ack',
          sessionId: body.sessionId ?? 's-1',
          messageId: body.messageId,
          duplicate: false,
          highWaterSeq: 5,
        });
      });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/v1/interrupt') {
      log.interrupts += 1;
      // 镜像宿主 face（plugins/sdk/http.ts respondCollected）：interrupt 失败形错误帧
      // 经非 2xx + 线面错误体回达（SESSION_NOT_FOUND → 404）；成功形 204 空体
      void readJson().then((body) => {
        if (body.sessionId === 's-missing') {
          sendJson(res, 404, { kind: 'error', code: 'SESSION_NOT_FOUND', message: '无此会话' });
          return;
        }
        if (body.sessionId === 's-plain') {
          // 非帧形错误体（还原失败回退锁——落 SDK_TRANSPORT）
          res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('boom');
          return;
        }
        res.writeHead(204);
        res.end();
      });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/v1/entries') {
      void readJson().then((body) => {
        log.entriesCalls.push(body);
        sendJson(res, 200, { kind: 'entries', sessionId: body.sessionId, entries: [] });
      });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/v1/decide') {
      void readJson().then((body) => {
        log.decideCalls.push(body);
        sendJson(res, 200, { kind: 'decide-result', approvalId: body.approvalId, outcome: 'applied' });
      });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/v1/sessions') {
      // total 与清单长分立（2 > 1）——HTTP 面透传 + 客户端非派生锁
      sendJson(res, 200, {
        kind: 'sessions',
        sessions: [{ id: 's-1', title: 't', lastActivityAt: 1 }],
        total: 2,
      });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/v1/events') {
      log.eventsQueries.push(url.search);
      // 宿主对拍锚（idx 17）：镜像宿主解码位（plugins/sdk/http.ts 的 noDelta
      // 解析）——只认字面 true/false，其余一律 400 SDK_DECODE。'1'/'0' 形
      // 在宿主真面恒被拒，face 不执法即把编码漂移放行成「绿」。
      const noDeltaRaw = url.searchParams.get('noDelta');
      if (noDeltaRaw !== null && noDeltaRaw !== 'true' && noDeltaRaw !== 'false') {
        sendJson(res, 400, {
          kind: 'error',
          code: 'SDK_DECODE',
          message: `noDelta 查询参非布尔（true/false）：${noDeltaRaw}`,
        });
        return;
      }
      const sessionId = url.searchParams.get('sessionId');
      if (sessionId === 's-missing') {
        // 真实形对拍（宿主 plugins/sdk/http.ts getEvents）：核级订阅失败（会话不
        // 存在/游标非法）SSE 开流即 200（状态码位已用尽——错误只能走帧）、
        // 错误帧入流后 EOF 收线
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
        res.write(
          `data: ${JSON.stringify({ kind: 'error', code: 'SESSION_NOT_FOUND', message: '无此会话', sessionId })}\n\n`,
        );
        res.end();
        return;
      }
      if (sessionId === 's-missing-404') {
        // gate 层参数档对照形：非 2xx + 线面错误体直答（不开流）——两形都要锁
        sendJson(res, 404, { kind: 'error', code: 'SESSION_NOT_FOUND', message: '无此会话' });
        return;
      }
      if (sessionId === 's-gateway') {
        // 非帧形错误体（件2）：代理/网关 HTML 错误页——非 200 路回退文案须携
        // 错误体前 200 字符截段（诊断信息不丢——与 request/send 档并源）
        res.writeHead(502, { 'content-type': 'text/html; charset=utf-8' });
        res.end('<html><body>bad gateway upstream</body></html>');
        return;
      }
      if (sessionId === 's-gateway-cut') {
        // 错误体读取中途连接中断谱（sweep10 件1）：代理/网关回 502 状态行 +
        // 部分错误体后斩 socket——'end' 永不至；修前非 200 分支只挂 data/end
        // 两监听 → reject 永不发生（openLive 悬挂——本件头注「不留悬挂
        // Promise」的违背位；200 路 terminate 有 end/close/error 三监听对照）
        res.writeHead(502, { 'content-type': 'text/html; charset=utf-8' });
        res.write('<html><body>bad g');
        setTimeout(() => res.socket?.destroy(), 20);
        return;
      }
      if (sessionId === 's-cut-live') {
        // 建立期断连谱（idx 21）：200 + hello 后斩 socket，replay-end 永不至
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
        res.write(`data: ${JSON.stringify({ kind: 'hello', protocolVersion: 1, sessionId, highWaterSeq: 3 })}\n\n`);
        setTimeout(() => res.socket?.destroy(), 20);
        return;
      }
      if (sessionId === 's-end-live') {
        // 建立期干净收流谱（idx 21）：200 + hello 后 res.end()，replay-end 永不至
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
        res.write(`data: ${JSON.stringify({ kind: 'hello', protocolVersion: 1, sessionId, highWaterSeq: 3 })}\n\n`);
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
      const data = (frame: unknown): void => {
        res.write(`data: ${JSON.stringify(frame)}\n\n`);
      };
      res.write(': ping\n\n'); // 注释行——客户端须跳过
      data({ kind: 'hello', protocolVersion: 1, sessionId, highWaterSeq: 9 });
      data({ kind: 'entries', sessionId, entries: [] });
      data({ kind: 'replay-end', sessionId, lastReplayedSeq: 8 });
      setTimeout(() => {
        // stopReason 真值 'stop'（七值闭集真源 = src/contracts/llm.ts——sweep11 L7-3a）
        data({
          kind: 'event',
          seq: 9,
          sessionId,
          event: { type: 'turn_end', turn: 1, stopReason: 'stop' },
        });
      }, 30);
      return;
    }
    sendJson(res, 404, { kind: 'error', code: 'SDK_DECODE', message: '未知路由' });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const transport = httpSdkTransport({ host: '127.0.0.1', port, token: TOKEN });
  return {
    transport,
    log,
    close: () =>
      new Promise<void>((resolve) => {
        transport.close().finally(() => server.close(() => resolve()));
      }),
  };
}

let rigPromise: ReturnType<typeof startFace> | undefined;
const face = (): ReturnType<typeof startFace> => {
  rigPromise ??= startFace();
  return rigPromise;
};
afterAll(async () => {
  const rig = await rigPromise;
  await rig?.close();
});

/** 等直播帧到齐（SSE 异步面） */
async function waitFor(ready: () => boolean, budgetMs = 4000): Promise<void> {
  const start = Date.now();
  while (!ready()) {
    if (Date.now() - start > budgetMs) throw new Error('waitFor 超时');
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** 限期落定锚：传输错误路径必须 fail-loud——悬挂 Promise 以超时错红出（非 SdkError 即不匹配断言） */
function withDeadline<T>(pending: Promise<T>, budgetMs = 1500): Promise<T> {
  return Promise.race([
    pending,
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error(`限期 ${budgetMs}ms 未落定——Promise 悬挂`)), budgetMs);
    }),
  ]);
}

describe('httpSdkTransport 直连 HTTP 传输', () => {
  it('prompt：POST /v1/prompt、Bearer/x-sdk-protocol 头执法、体无 verb 字段', async () => {
    const { transport, log } = await face();
    const client = createSdkClient(transport);
    const ack = await client.prompt({ messageId: 'm-1', content: '你好' });
    expect(ack).toMatchObject({ kind: 'ack', sessionId: 's-1', messageId: 'm-1' });
    expect(log.prompts).toHaveLength(1);
    expect(log.prompts[0]?.headers['authorization']).toBe(`Bearer ${TOKEN}`);
    expect(log.prompts[0]?.headers['x-sdk-protocol']).toBe('1');
    expect(log.prompts[0]?.body).toEqual({ messageId: 'm-1', content: '你好' }); // 无 verb
  });

  it('非 2xx 错误体还原错误帧 → client 投形 SdkError', async () => {
    const { transport } = await face();
    const client = createSdkClient(transport);
    await expect(client.prompt({ sessionId: 's-none', messageId: 'm-x', content: 'x' })).rejects.toMatchObject({
      name: 'SdkError',
      code: 'SESSION_NOT_FOUND',
    });
  });

  it('请求档动词闭集执法：原型链名 verb（constructor）即拒 SDK_TRANSPORT（修前：ROUTES 下标查出 Object 函数穿透闭集判——route.method 位 TypeError）', async () => {
    const { transport } = await face();
    await expect(
      withDeadline(
        transport.request({ verb: 'constructor', messageId: 'm-1', content: 'x' } as unknown as Parameters<
          SdkTransport['request']
        >[0]),
      ),
    ).rejects.toMatchObject({
      name: 'SdkError',
      code: 'SDK_TRANSPORT',
      message: expect.stringContaining('不走请求档'),
    });
  });

  it('interrupt：POST /v1/interrupt → 204 写后即决', async () => {
    const { transport, log } = await face();
    const client = createSdkClient(transport);
    await client.interrupt('s-1');
    expect(log.interrupts).toBe(1);
  });

  it('interrupt 非 2xx：线面错误体结构化码还原（SESSION_NOT_FOUND——修前沦为 SDK_TRANSPORT 红）', async () => {
    const { transport, log } = await face();
    const client = createSdkClient(transport);
    const before = log.interrupts;
    // 宿主 face 把 interrupt 失败的错误帧原样作响应体（码→状态映射）——传输
    // 档须与 request 档同款还原，结构化码原码透传（对照 toFrame 正确还原位）
    await expect(withDeadline(client.interrupt('s-missing'))).rejects.toMatchObject({
      name: 'SdkError',
      code: 'SESSION_NOT_FOUND',
    });
    expect(log.interrupts).toBe(before + 1); // 请求确达（非传输层拒）
  });

  it('interrupt 非 2xx 非帧错误体：还原失败落 SDK_TRANSPORT（回退锁）', async () => {
    const { transport } = await face();
    const client = createSdkClient(transport);
    await expect(withDeadline(client.interrupt('s-plain'))).rejects.toMatchObject({
      name: 'SdkError',
      code: 'SDK_TRANSPORT',
      message: expect.stringContaining('HTTP 500') as unknown,
    });
  });

  it('getEntries：POST /v1/entries 体去 verb（since 透传）', async () => {
    const { transport, log } = await face();
    const client = createSdkClient(transport);
    const frame = await client.getEntries({ sessionId: 's-1', since: 7 });
    expect(frame.kind).toBe('entries');
    expect(log.entriesCalls[0]).toEqual({ sessionId: 's-1', since: 7 });
  });

  it('decide：POST /v1/decide outcome 直出', async () => {
    const { transport, log } = await face();
    const client = createSdkClient(transport);
    await expect(client.decide('a-1', 'approve')).resolves.toBe('applied');
    expect(log.decideCalls[0]).toEqual({ approvalId: 'a-1', answer: 'approve' });
  });

  it('sessions：GET /v1/sessions 无体（total 经 HTTP 面透传）', async () => {
    const { transport } = await face();
    const client = createSdkClient(transport);
    const { sessions, total } = await client.sessions();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ id: 's-1', title: 't' });
    expect(total).toBe(2); // 非清单长派生（清单长 1）
  });

  it('SSE 直播档：查询参承载 hello 载荷、ping 行跳过、replay-end 后 resolve、直播帧续入', async () => {
    const { transport, log } = await face();
    const seen: string[] = [];
    const handle = await transport.openLive({ sessionId: 's-1', after: 4, noDelta: true }, (frame) =>
      seen.push(frame.kind),
    );
    expect(handle).toMatchObject({ sessionId: 's-1', highWaterSeq: 9 });
    expect(log.eventsQueries[0]).toContain('sessionId=s-1');
    expect(log.eventsQueries[0]).toContain('after=4');
    // 布尔词面 = 宿主解码位字面（true/false）——'1'/'0' 形在宿主恒 400 SDK_DECODE
    expect(log.eventsQueries[0]).toContain('noDelta=true');
    // resolve 位 = replay-end 落定后：重放段已入监听面、直播 event 未至（时序承诺）
    expect(seen).toEqual(['entries', 'replay-end']);
    await waitFor(() => seen.includes('event'));
    expect(seen).toEqual(['entries', 'replay-end', 'event']);
    await handle.close();
  });

  it('SSE 建流失败（真实形——开流即 200、错误帧入流后 EOF）：界标前 error 帧保码拒绝、不入监听面（与 stdio 同语义）', async () => {
    const { transport } = await face();
    const seen: string[] = [];
    // 宿主 face 对核级订阅失败开流即 200、错误帧入流后 EOF——修前错误帧泄漏进
    // onFrame 且流终结折 SDK_TRANSPORT 泛码（丢结构化码——与 stdio 形双漂移）
    await expect(
      transport.openLive({ sessionId: 's-missing' }, (frame) => seen.push(frame.kind)),
    ).rejects.toMatchObject({
      name: 'SdkError',
      code: 'SESSION_NOT_FOUND',
    });
    expect(seen).toEqual([]); // 错误帧不投监听面（建流失败即整档失败）
  });

  it('SSE 建流失败（gate 层非 2xx 形）：错误体还原错误帧投形拒绝', async () => {
    const { transport } = await face();
    // 宿主 gate 层参数档（查询参坏形等）不开流、非 2xx + 线面错误体直答——
    // 非 200 路帧还原保码仍须锁（与流内 error 帧形两形并存）
    await expect(transport.openLive({ sessionId: 's-missing-404' }, () => {})).rejects.toMatchObject({
      name: 'SdkError',
      code: 'SESSION_NOT_FOUND',
    });
  });

  it('SSE 建流失败非帧错误体（代理 HTML）：SDK_TRANSPORT 回退文案携错误体截段（诊断不丢）', async () => {
    const { transport } = await face();
    // 修前回退文案只有状态码（`SSE 建流 → HTTP 502`）——非帧形错误体（代理
    // HTML）诊断信息丢失；并源后与 request/send 档同款携错误体前 200 字符
    await expect(withDeadline(transport.openLive({ sessionId: 's-gateway' }, () => {}))).rejects.toMatchObject({
      name: 'SdkError',
      code: 'SDK_TRANSPORT',
      message: expect.stringContaining('bad gateway upstream') as unknown,
    });
  });

  it('SSE 建流失败错误体读取中途断连：502 头+部分体后斩 socket → 限期 reject SDK_TRANSPORT（不悬挂）（sweep10 件1）', async () => {
    const { transport } = await face();
    // 修前：非 200 分支只挂 data/end——'end' 永不至即 reject 永不发生（悬挂）；
    // withDeadline 超期以裸 Error 落定 → 不匹配 SdkError 断言即红
    const pending = transport.openLive({ sessionId: 's-gateway-cut' }, () => {});
    await expect(withDeadline(pending)).rejects.toMatchObject({
      name: 'SdkError',
      code: 'SDK_TRANSPORT',
    });
  });

  it('noDelta 布尔词面宿主对拍：true/false 双字面皆被 face（镜像宿主解码位）受理建流（idx 17）', async () => {
    const { transport, log } = await face();
    const before = log.eventsQueries.length;
    // 显式 true / false 两形都要能建流——face 已镜像宿主字面门，'1'/'0' 即 400
    const hTrue = await transport.openLive({ sessionId: 's-1', noDelta: true }, () => {});
    await hTrue.close();
    const hFalse = await transport.openLive({ sessionId: 's-1', noDelta: false }, () => {});
    await hFalse.close();
    expect(log.eventsQueries[before]).toContain('noDelta=true');
    expect(log.eventsQueries[before + 1]).toContain('noDelta=false');
  });

  it('应答阶段连接夭折：部分体后 socket 被斩 → 限期 reject SDK_TRANSPORT（res error 接线，不悬挂）（idx 20）', async () => {
    const { transport } = await face();
    const client = createSdkClient(transport);
    // face 写部分体后斩 socket——错误只发在 res 上，req.on('error') 不救；
    // 限期锚：悬挂 Promise 以裸超时错落定 → 不匹配 SdkError 断言即红
    const pending = client.prompt({ sessionId: 's-sever', messageId: 'm-cut', content: 'x' });
    await expect(withDeadline(pending)).rejects.toMatchObject({
      name: 'SdkError',
      code: 'SDK_TRANSPORT',
    });
  });

  it('replay-end 界标前断连 → openLive reject SDK_TRANSPORT（SSE 流在 replay-end 前终止）（idx 21）', async () => {
    const { transport } = await face();
    // face 发 hello 后斩 socket，replay-end 永不至——建流 Promise 必须 fail-loud
    const pending = transport.openLive({ sessionId: 's-cut-live' }, () => {});
    await expect(withDeadline(pending)).rejects.toMatchObject({
      name: 'SdkError',
      code: 'SDK_TRANSPORT',
      message: expect.stringContaining('replay-end 前终止'),
    });
  });

  it('replay-end 界标前对端干净收流（res end）→ openLive reject SDK_TRANSPORT（idx 21）', async () => {
    const { transport } = await face();
    // face 发 hello 后 res.end()（干净终局，无 error 事件）——end/close 亦须拒绝
    const pending = transport.openLive({ sessionId: 's-end-live' }, () => {});
    await expect(withDeadline(pending)).rejects.toMatchObject({
      name: 'SdkError',
      code: 'SDK_TRANSPORT',
      message: expect.stringContaining('replay-end 前终止'),
    });
  });

  it('close 幂等（无长连可收——在场 SSE 流销毁）', async () => {
    const { transport } = await face();
    await transport.close();
    await transport.close();
  });

  it('close 在飞请求 fail-loud：挂死 daemon 形（收连接永不应答）close 即拒 SDK_TRANSPORT 连接收口（sweep11 L2-1）', async () => {
    // 挂死 daemon 形：server 接受连接、收下请求、永不应答——建流前期
    // （httpRequest 已发出、应答未达）修前 req 句柄不保存不入账：close() 只
    // 销毁 liveStreams（SSE 200 应答后入册），结构性够不到本窗——openLive/
    // roundTrip 双档 Promise 悬挂（无 abort 无 timeout，调用方无兜底可依）。
    // 修形对齐 stdio 形终局纪律（stdio close 兜底拒一切在飞）：close() 逐一
    // 销毁在飞句柄并 SDK_TRANSPORT「连接已收口」拒绝。限期锚：修前悬挂以
    // 裸超时错落定 → 不匹配 SdkError 断言即红。
    const server = createServer(() => {
      /* 收下连接但永不应答（挂死形） */
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const transport = httpSdkTransport({ host: '127.0.0.1', port, token: TOKEN });
    try {
      // 双档同时在飞：直播档（openLive 建流前期）+ 请求档（roundTrip 应答未达）。
      // 限期锚先行建立（两档 Promise 恒有观测面——红跑形迟到拒绝不炸测程）
      const pendingLive = transport.openLive({ sessionId: 's-1' }, () => {});
      const client = createSdkClient(transport);
      const pendingPrompt = client.prompt({ messageId: 'm-1', content: 'x' });
      const settledLive = withDeadline(pendingLive, 200);
      const settledPrompt = withDeadline(pendingPrompt, 200);
      // 红跑卫生锚：首断言失败即早退——次档限期锚的迟到落定须有观测面（不炸测程）
      settledPrompt.catch(() => {});
      await transport.close(); // 收口——在飞双档必须落定（不悬挂）
      await expect(settledLive).rejects.toMatchObject({
        name: 'SdkError',
        code: 'SDK_TRANSPORT',
        message: expect.stringContaining('连接已收口') as unknown,
      });
      await expect(settledPrompt).rejects.toMatchObject({
        name: 'SdkError',
        code: 'SDK_TRANSPORT',
        message: expect.stringContaining('连接已收口') as unknown,
      });
    } finally {
      // 收口测试自有 server：连接或残留（修前形 close 不销毁在飞句柄）——
      // 主动斩尽防 server.close 回调悬挂拖死测程
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('close 后门检：roundTrip/openLive 再入即拒 SDK_TRANSPORT 连接已收口（修前真发请求成功落定即红）', async () => {
    // 自有 face（prompt 应答 ack / events 应答 SSE 建立流）：修前 close() 无
    // closed 位——只收口在场资源（在飞账/liveStreams），收口后新请求照真发且
    // 成功落定（resolve 而非 reject）→ rejects 断言即红。修形对齐 stdio 形
    // （closed 位 + 终局后新事务同律即拒）：门检先行于 httpRequest——不真发
    // 请求、词面与 close 在飞拒绝位同源（「连接已收口」）。
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://face.test');
      if (req.method === 'POST' && url.pathname === '/v1/prompt') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            kind: 'ack',
            sessionId: 's-1',
            messageId: 'm-1',
            duplicate: false,
            highWaterSeq: 5,
          }),
        );
        return;
      }
      if (req.method === 'GET' && url.pathname === '/v1/events') {
        // 正常建流形：hello + replay-end 后续持流——修前 close 后 openLive 成功
        // 落定（resolved）→ rejects 断言红
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
        res.write(
          `data: ${JSON.stringify({ kind: 'hello', protocolVersion: 1, sessionId: 's-1', highWaterSeq: 9 })}\n\n`,
        );
        res.write(`data: ${JSON.stringify({ kind: 'replay-end', sessionId: 's-1', lastReplayedSeq: 8 })}\n\n`);
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const transport = httpSdkTransport({ host: '127.0.0.1', port, token: TOKEN });
    const client = createSdkClient(transport);
    try {
      // close 前正常路径不破（同 server 正常应答——门检只拦收口后再入）
      const ack = await client.prompt({ messageId: 'm-0', content: 'x' });
      expect(ack.kind).toBe('ack');
      await transport.close();
      // 请求档门检：修前真发请求 → 200 ack 落定（resolved）→ rejects 断言红
      await expect(withDeadline(client.prompt({ messageId: 'm-1', content: 'x' }))).rejects.toMatchObject({
        name: 'SdkError',
        code: 'SDK_TRANSPORT',
        message: expect.stringContaining('连接已收口') as unknown,
      });
      // 直播档门检（一切新请求入口之一——openLive 自有 httpRequest 位）：修前
      // 建流成功落定（handle）→ rejects 断言红
      await expect(withDeadline(transport.openLive({ sessionId: 's-1' }, () => {}))).rejects.toMatchObject({
        name: 'SdkError',
        code: 'SDK_TRANSPORT',
        message: expect.stringContaining('连接已收口') as unknown,
      });
      // close 幂等二调不炸（置位后重入即 no-op）
      await transport.close();
    } finally {
      // 修前红跑形下 openLive 可能已成功建流（SSE 连接在场）——斩尽防
      // server.close 回调悬挂拖死测程
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

/**
 * 终局面专用 rig（74 轮件3）：事件档四形——s-fin（建立后干净收流：宿主重启
 * FIN 形）/ s-rst（建立后斩 socket：终局第二触发源）/ s-silent（建立后静默：
 * 看门狗判死形）/ s-open（建立后持流：主动 close 形）。warn 采集 + 服务侧
 * 收线观测（客户端 res.destroy 的回声面——销毁判据）。
 */
async function startLiveFace(
  idleWatchdogMs?: number,
): Promise<{ transport: SdkTransport; warns: string[]; serverClosed: string[]; close: () => Promise<void> }> {
  const warns: string[] = [];
  const serverClosed: string[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://face.test');
    if (req.method === 'GET' && url.pathname === '/v1/events') {
      const sessionId = url.searchParams.get('sessionId') ?? '';
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
      const data = (frame: unknown): void => {
        res.write(`data: ${JSON.stringify(frame)}\n\n`);
      };
      data({ kind: 'hello', protocolVersion: 1, sessionId, highWaterSeq: 9 });
      data({ kind: 'entries', sessionId, entries: [] });
      data({ kind: 'replay-end', sessionId, lastReplayedSeq: 8 });
      // 服务侧收线观测：客户端 destroy socket → 本侧 res close 即回声（销毁判据）
      res.on('close', () => serverClosed.push(sessionId));
      if (sessionId === 's-fin') {
        res.end(); // 建立后干净收流（FIN 形——end 事件路、无 error 事件）
        return;
      }
      if (sessionId === 's-rst') {
        setTimeout(() => res.socket?.destroy(), 20); // 建立后斩 socket（终局第二触发源）
        return;
      }
      // s-silent / s-open：持流静默（s-silent 供看门狗判死；s-open 供主动 close）
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const transport = httpSdkTransport({
    host: '127.0.0.1',
    port,
    token: TOKEN,
    onWarn: (m) => warns.push(m),
    ...(idleWatchdogMs !== undefined ? { liveIdleWatchdogMs: idleWatchdogMs } : {}),
  });
  return {
    transport,
    warns,
    serverClosed,
    close: async () => {
      // 先收口传输（清看门狗计时器 + 销毁在场流）再斩尽服务侧连接——不留悬挂 timer
      await transport.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

describe('SDK 活体终局信号面（挖掘 74 轮件3——修前：ended 缺席/end-close 终局零诊断/无收向看门狗）', () => {
  it('end 终局：建立后干净收流（FIN 形）→ ended 短窗 settle + 终局诊断 warn（修前 ended undefined / 终局零诊断——红）', async () => {
    const rig = await startLiveFace();
    try {
      const handle = await rig.transport.openLive({ sessionId: 's-fin' }, () => {});
      expect(handle.ended).toBeInstanceOf(Promise); // 修前红锚：终局面缺席
      await withDeadline(handle.ended);
      // 「已建立后的直播期流错误维持诊断 warn」承诺兑现到 end/close 全终局路
      //（修前 terminate settled 形只摘账零诊断——干净 FIN 连「只诊断」都无）
      expect(rig.warns.join('\n')).toContain('SSE 流终止');
      expect(rig.warns.join('\n')).toContain('返回流结束');
    } finally {
      await rig.close();
    }
  });

  it('收向静默看门狗：注入短界值、建流后静默超界 → 判流死（warn + 销毁流 + ended settle）（修前无看门狗——红）', async () => {
    const rig = await startLiveFace(60);
    try {
      const handle = await rig.transport.openLive({ sessionId: 's-silent' }, () => {});
      expect(handle.ended).toBeInstanceOf(Promise); // 修前红锚：终局面缺席
      await withDeadline(handle.ended, 2000);
      expect(rig.warns.join('\n')).toContain('静默超界'); // 判流死诊断（只诊断不打回）
      // res.destroy 被调的回声面：客户端销毁 socket → 服务侧连接收线
      await waitFor(() => rig.serverClosed.includes('s-silent'));
    } finally {
      await rig.close();
    }
  });

  it('handle.close 主动退订同触发 ended：流已终非错误——零终局诊断 warn（裁量：主动终局先置位，后续 close 事件路不重复诊断）', async () => {
    const rig = await startLiveFace();
    try {
      const handle = await rig.transport.openLive({ sessionId: 's-open' }, () => {});
      expect(handle.ended).toBeInstanceOf(Promise); // 修前红锚：终局面缺席
      await handle.close();
      await withDeadline(handle.ended);
      // 主动退订 = 流已终非错误：「只诊断」承诺的对象是被动终局（end/close/
      // error/看门狗），主动收口不落终局诊断（否则每次正常退订都产噪声）
      expect(rig.warns.join('\n')).not.toContain('SSE 流终止');
      expect(rig.warns.join('\n')).not.toContain('静默超界');
      // 退订销毁流的服务侧回声（连接收线）
      await waitFor(() => rig.serverClosed.includes('s-open'));
    } finally {
      await rig.close();
    }
  });

  it('error 终局（s-rst）：已建立活体斩 socket → 流错误只诊断 warn + ended settle（74 轮 rig 四档唯一零 it 消费档——75 轮件1 补锁）', async () => {
    const rig = await startLiveFace();
    try {
      const handle = await rig.transport.openLive({ sessionId: 's-rst' }, () => {});
      expect(handle.ended).toBeInstanceOf(Promise);
      // 已建立后的流中断只诊断不打回（res 'error' 路——RST 形）：四终局路
      //（end/close/error/看门狗）中 74 轮零 it 消费者——本件纯测试笔补锁
      await withDeadline(handle.ended, 2000);
      expect(rig.warns.join('\n')).toContain('SSE 流错误');
      // 服务侧斩线的回声面（连接收线）
      await waitFor(() => rig.serverClosed.includes('s-rst'));
    } finally {
      await rig.close();
    }
  });

  it('终局恰 settle 一次：end 后续发 close 事件/再主动退订不重复诊断、ended 身份不变（幂等守卫）', async () => {
    const rig = await startLiveFace();
    try {
      const handle = await rig.transport.openLive({ sessionId: 's-fin' }, () => {});
      expect(handle.ended).toBeInstanceOf(Promise);
      const ended0 = handle.ended;
      await withDeadline(handle.ended);
      // end 后 Node 必续发 res close（终局第二事件）——观测窗内到达后再数诊断笔数
      await waitFor(() => rig.serverClosed.includes('s-fin'));
      await new Promise((r) => setTimeout(r, 50)); // 再让一拍事件循环（迟到终局事件的观测窗）
      await handle.close(); // 终局后再主动退订（第三触发源）——同为 no-op
      expect(rig.warns.filter((m) => m.includes('SSE 流终止')).length).toBe(1); // 恰一笔
      expect(handle.ended).toBe(ended0); // 同一 Promise（身份不变——非重铸）
      await expect(handle.ended).resolves.toBeUndefined();
    } finally {
      await rig.close();
    }
  });
});

/**
 * 建流期死判主窗补位专用 rig（75 轮件1）：两主窗零武装对拍——头前窗用
 * net 黑洞面（收连永不写任何字节——sock 形 daemon 建连黑洞/代理单向分区
 * 形：连接建连成功故 req 无 error、应答回调永不进入）；非 200 持线窗用
 * http 面写 502 头后永不写体（代理回错误头后持线静默）。同款手法 = 74 轮
 * 件3 看门狗测试同款：注入短界值 liveIdleWatchdogMs 推进看门狗 + withDeadline
 * 限期锚（修前零 timer 武装 → 推进无效果 → openLive 悬挂 → 裸超时错红出）。
 */
describe('SDK 建流期死判主窗补位（挖掘 75 轮件1——修前：头前/非 200 错误体两窗零武装，openLive 悬挂零事件零超时）', () => {
  it('头前窗：收连永不写头的黑洞面 → 建流看门狗触发 reject SDK_TRANSPORT_OPEN_SILENCE（修前武装在应答回调内——回调永不进入即红）', async () => {
    // net 服务端收连、永不写任何字节：修前看门狗只在应答回调 200 路武装
    //（kickWatchdog 在 (res) => 体内、200 判定之后），本窗回调永不进入 →
    // 零死判：openLive 悬挂（node 无缺省超时，修前实测收连不应答零事件），
    // 限期锚以裸超时错落定 → 不匹配 SdkError 断言即红。
    const sockets = new Set<Socket>();
    const server = createNetServer((sock) => {
      sockets.add(sock);
      sock.on('close', () => sockets.delete(sock));
      /* 收连永不写任何字节（建连黑洞形——单向分区同族） */
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const transport = httpSdkTransport({ host: '127.0.0.1', port, token: TOKEN, liveIdleWatchdogMs: 80 });
    try {
      await expect(
        withDeadline(
          transport.openLive({ sessionId: 's-1' }, () => {}),
          2000,
        ),
      ).rejects.toMatchObject({
        name: 'SdkError',
        code: 'SDK_TRANSPORT_OPEN_SILENCE',
        message: expect.stringContaining('建流响应超界静默') as unknown,
      });
    } finally {
      // 红跑卫生锚：修前形 openLive 悬挂在飞——close 收口销毁在飞句柄 + 斩尽
      // 服务侧连接，防 server.close 回调悬挂拖死测程
      await transport.close();
      for (const sock of sockets) sock.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('非 200 错误体读毕前窗：502 头后持线静默（代理形）→ 建流看门狗触发 reject SDK_TRANSPORT_OPEN_SILENCE（修前非 200 路 return 前零武装——红）', async () => {
    // 代理回 502 头后持线静默（永不写体、永不收线）：应答回调已进入（应答头
    // 本身 = 活性证据 kick 一次）但错误体读毕前零字节——修前非 200 分支只挂
    // close/error、return 前零武装：'end' 永不至即 reject 永不发生（悬挂），
    // 限期锚以裸超时错落定 → 不匹配 SdkError 断言即红（对照 s-gateway-cut
    // 斩线形：本形连接活而零字节——两形都不得悬挂）。
    const server = createServer((_req, res) => {
      // 502 头后持线静默——永不写体、永不收线
      res.writeHead(502, { 'content-type': 'text/html; charset=utf-8' });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const transport = httpSdkTransport({ host: '127.0.0.1', port, token: TOKEN, liveIdleWatchdogMs: 80 });
    try {
      await expect(
        withDeadline(
          transport.openLive({ sessionId: 's-1' }, () => {}),
          2000,
        ),
      ).rejects.toMatchObject({
        name: 'SdkError',
        code: 'SDK_TRANSPORT_OPEN_SILENCE',
        message: expect.stringContaining('建流响应超界静默') as unknown,
      });
    } finally {
      // 红跑卫生锚：同款先收口传输再斩尽服务侧连接
      await transport.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('liveClose 流账纪律（单订阅收口工厂——idx 24）', () => {
  it('摘账先于销毁：streams.delete(res) 在 res.destroy() 之前、账内无残留', async () => {
    // 命名空间访问而非具名导入：修前工厂未导出时本例以「非函数」红出，
    // 不因缺导出名炸整件模块装载（包公开面 index.ts 不转发——仅模块缝）
    const factory = (httpModule as unknown as Record<string, unknown>).liveClose as
      ((res: IncomingMessage, streams: Set<IncomingMessage>) => () => Promise<void>) | undefined;
    expect(typeof factory).toBe('function');
    if (typeof factory !== 'function') throw new Error('liveClose 未导出（测试缝缺位）');
    // 记序 Set：delete 调用先于 destroy 即「摘账先于销毁」
    const ops: string[] = [];
    class RecordingSet extends Set<IncomingMessage> {
      override delete(value: IncomingMessage): boolean {
        ops.push('delete');
        return super.delete(value);
      }
    }
    const streams = new RecordingSet();
    const res = { destroy: () => ops.push('destroy') } as unknown as IncomingMessage;
    streams.add(res);
    await factory(res, streams)();
    expect(ops).toEqual(['delete', 'destroy']);
    expect(streams.has(res)).toBe(false);
  });
});
