/**
 * client 件测试（批 13f-3）——fake 传输零 I/O：方法面 → 三档动词映射、
 * messageId 计数器形、错误帧投形 SdkError、缺省填充（since -1）。
 */
import { describe, expect, it } from 'vitest';

import { createSdkClient } from './client.js';
import { SdkError } from './types.js';
import type { SdkRequest, SdkTransport, SdkWireFrame } from './types.js';

/** fake 传输：录请求/记录写、按脚本应答 */
function fakeTransport() {
  const requests: SdkRequest[] = [];
  const sends: SdkRequest[] = [];
  let closed = 0;
  let respond: (req: SdkRequest) => SdkWireFrame = () => {
    throw new Error('fake 传输未设应答脚本');
  };
  const transport: SdkTransport = {
    request: async (req) => {
      requests.push(req);
      return respond(req);
    },
    send: async (req) => {
      sends.push(req);
    },
    openLive: async (params, onFrame) => {
      liveParams = params;
      liveListener = onFrame;
      // 终局面（74 轮件3）：fake 恒已终——本件测试面不触及 ended（真实两形见 http/stdio 件）
      return { sessionId: params.sessionId, highWaterSeq: 7, ended: Promise.resolve(), close: async () => {} };
    },
    close: async () => {
      closed += 1;
    },
  };
  let liveParams: Parameters<SdkTransport['openLive']>[0] | undefined;
  let liveListener: Parameters<SdkTransport['openLive']>[1] | undefined;
  return {
    transport,
    requests,
    sends,
    get closedCount() {
      return closed;
    },
    setResponder(fn: (req: SdkRequest) => SdkWireFrame): void {
      respond = fn;
    },
    get liveParams() {
      return liveParams;
    },
    get liveListener() {
      return liveListener;
    },
  };
}

const ackFrame: SdkWireFrame = {
  kind: 'ack',
  sessionId: 's-1',
  messageId: 'm-1',
  duplicate: false,
  highWaterSeq: 3,
};

describe('createSdkClient 方法面', () => {
  it('prompt：线形 verb/messageId/content、sessionId 缺席即省略', async () => {
    const fake = fakeTransport();
    fake.setResponder(() => ackFrame);
    const client = createSdkClient(fake.transport);
    const ack = await client.prompt({ messageId: 'm-1', content: '你好' });
    expect(ack.kind).toBe('ack');
    expect(fake.requests[0]).toEqual({ verb: 'prompt', messageId: 'm-1', content: '你好' });
  });

  it('prompt：images 携图在场透传、缺席即省略（挖掘 14 轮 P1-c——线侧零实现、受理在 host）', async () => {
    const fake = fakeTransport();
    fake.setResponder(() => ackFrame);
    const client = createSdkClient(fake.transport);
    const image = { data: 'aSBUZW5rYQ==', mimeType: 'image/png' };
    await client.prompt({ messageId: 'm-img', content: '看这张图', images: [image] });
    expect(fake.requests[0]).toEqual({
      verb: 'prompt',
      messageId: 'm-img',
      content: '看这张图',
      images: [image],
    });
    // 缺席形与纯文本帧恒等（不造 images 空数组噪音键）
    await client.prompt({ messageId: 'm-plain', content: '纯文本' });
    expect(fake.requests[1]).toEqual({ verb: 'prompt', messageId: 'm-plain', content: '纯文本' });
  });

  it('prompt：messageId 缺省随机唯一键 sdk-<randomUUID>——同实例与跨实例都不复用（修前每实例计数器形 sdk-N：新实例续接旧会话必撞旧实例同号键）', async () => {
    const fake = fakeTransport();
    fake.setResponder(() => ackFrame);
    const client = createSdkClient(fake.transport);
    await client.prompt({ content: '一' });
    await client.prompt({ content: '二' });
    const uuidForm = /^sdk-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    const keyOf = (request: unknown): string => (request as { messageId: string }).messageId;
    expect(keyOf(fake.requests[0])).toMatch(uuidForm);
    expect(keyOf(fake.requests[1])).toMatch(uuidForm);
    expect(keyOf(fake.requests[1])).not.toBe(keyOf(fake.requests[0]));
    // 续接形：显式 sessionId 透传
    await client.prompt({ sessionId: 's-9', content: '三' });
    expect(fake.requests[2]).toMatchObject({ sessionId: 's-9' });
    // 新实例（如进程重启后）续接同一会话——键不与旧实例相撞
    const client2 = createSdkClient(fake.transport);
    await client2.prompt({ sessionId: 's-9', content: '续接首问' });
    expect(keyOf(fake.requests[3])).toMatch(uuidForm);
    const keys = fake.requests.map(keyOf);
    expect(new Set(keys).size).toBe(4);
  });

  it('错误帧 → 投形 SdkError（code/message/sessionId/name）', async () => {
    const fake = fakeTransport();
    fake.setResponder(() => ({ kind: 'error', code: 'SESSION_NOT_FOUND', message: '无此会话', sessionId: 's-x' }));
    const client = createSdkClient(fake.transport);
    await expect(client.prompt({ content: 'x' })).rejects.toMatchObject({
      name: 'SdkError',
      code: 'SESSION_NOT_FOUND',
      sessionId: 's-x',
      message: expect.stringContaining('无此会话') as unknown,
    });
    await expect(client.prompt({ content: 'x' })).rejects.toBeInstanceOf(SdkError);
  });

  it('getEntries：since 缺省 -1、显式值透传、cursor 续读位透传', async () => {
    const fake = fakeTransport();
    const entriesFrame: SdkWireFrame = { kind: 'entries', sessionId: 's-1', entries: [] };
    fake.setResponder(() => entriesFrame);
    const client = createSdkClient(fake.transport);
    await client.getEntries({ sessionId: 's-1' });
    await client.getEntries({ sessionId: 's-1', since: 41 });
    // cursor = 分页续读游标回送位（上一页 nextCursor 在场即携之续读——缺席即省略）
    await client.getEntries({ sessionId: 's-1', cursor: 'c-1' });
    expect(fake.requests[0]).toEqual({ verb: 'getEntries', sessionId: 's-1', since: -1 });
    expect(fake.requests[1]).toEqual({ verb: 'getEntries', sessionId: 's-1', since: 41 });
    expect(fake.requests[2]).toEqual({ verb: 'getEntries', sessionId: 's-1', since: -1, cursor: 'c-1' });
  });

  it('sessions：应答帧取 {sessions, total}（total 透传——缺席回退清单长〔旧服务端过渡窗〕）', async () => {
    const fake = fakeTransport();
    fake.setResponder(() => ({
      kind: 'sessions',
      sessions: [{ id: 's-1', title: 't', lastActivityAt: 1 }],
      total: 3,
    }));
    const client = createSdkClient(fake.transport);
    const result = await client.sessions();
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0]).toMatchObject({ id: 's-1', title: 't' });
    expect(result.total).toBe(3); // 全量计数与窗分立（3 > 1 = 截断披露判据）
    // 旧服务端缺席 total：回退清单长（全量已呈现形下与真值合同——诚实降级）
    fake.setResponder(() => ({
      kind: 'sessions',
      sessions: [{ id: 's-1', title: 't', lastActivityAt: 1 }],
    }));
    const fallback = await client.sessions();
    expect(fallback.total).toBe(1);
  });

  it('interrupt：走无应答档 send（不走 request 档）', async () => {
    const fake = fakeTransport();
    const client = createSdkClient(fake.transport);
    await client.interrupt('s-1');
    expect(fake.sends).toEqual([{ verb: 'interrupt', sessionId: 's-1' }]);
    expect(fake.requests).toHaveLength(0);
  });

  it('decide：线形 approvalId/answer、note 缺席即省略、outcome 直出', async () => {
    const fake = fakeTransport();
    fake.setResponder(() => ({ kind: 'decide-result', approvalId: 'a-1', outcome: 'applied' }));
    const client = createSdkClient(fake.transport);
    const outcome = await client.decide('a-1', 'approve');
    expect(outcome).toBe('applied');
    expect(fake.requests[0]).toEqual({ verb: 'decide', approvalId: 'a-1', answer: 'approve' });
    fake.setResponder(() => ({ kind: 'decide-result', approvalId: 'a-1', outcome: 'superseded' }));
    const outcome2 = await client.decide('a-1', 'reject', '不需要');
    expect(outcome2).toBe('superseded');
    expect(fake.requests[1]).toEqual({ verb: 'decide', approvalId: 'a-1', answer: 'reject', note: '不需要' });
  });

  it('decide B1 决策袋（第四参）：updatedInput/suggestionIndex 条件落线、缺席省略零漂移', async () => {
    const fake = fakeTransport();
    fake.setResponder(() => ({ kind: 'decide-result', approvalId: 'a-2', outcome: 'applied' }));
    const client = createSdkClient(fake.transport);
    // approve 伴改写值
    await client.decide('a-2', 'approve', undefined, { updatedInput: { path: '/ws/x.txt' } });
    expect(fake.requests[0]).toEqual({
      verb: 'decide',
      approvalId: 'a-2',
      answer: 'approve',
      updatedInput: { path: '/ws/x.txt' },
    });
    // always 伴选定索引
    await client.decide('a-2', 'always', undefined, { suggestionIndex: 0 });
    expect(fake.requests[1]).toEqual({ verb: 'decide', approvalId: 'a-2', answer: 'always', suggestionIndex: 0 });
    // 空袋对象 = 两键皆省（与缺席同线形）
    await client.decide('a-2', 'approve', undefined, {});
    expect(fake.requests[2]).toEqual({ verb: 'decide', approvalId: 'a-2', answer: 'approve' });
  });

  it('decide 应答值域锚（L6-2）：unavailable 编译期即拒——与运行时四值闭集校验同值域', async () => {
    // 修前：decide 签名仍绑五值 ApprovalAskAnswer——该行无类型错误可抑制，tsc
    // 报「Unused '@ts-expect-error' directive」红（红锚）；修后：收窄为
    // ApprovalDecideAnswer 四值闭集，真实实参错误被本指令抑制——绿。运行时
    // fake 传输照常应答（本锁是编译期值域锁，线形原样透传不作值断言）。
    const fake = fakeTransport();
    fake.setResponder(() => ({ kind: 'decide-result', approvalId: 'a-1', outcome: 'applied' }));
    const client = createSdkClient(fake.transport);
    // @ts-expect-error L6-2 红锚：'unavailable' 是 answerer 产出面结构性自报值，非 decide 可传应答
    const outcome = await client.decide('a-1', 'unavailable');
    expect(outcome).toBe('applied');
    expect(fake.requests[0]?.verb).toBe('decide');
  });

  it('subscribe/close：传输档透传', async () => {
    const fake = fakeTransport();
    const client = createSdkClient(fake.transport);
    const seen: string[] = [];
    const handle = await client.subscribe({ sessionId: 's-5', after: 2 }, (frame) => seen.push(frame.kind));
    expect(handle).toMatchObject({ sessionId: 's-5', highWaterSeq: 7 });
    expect(fake.liveParams).toEqual({ sessionId: 's-5', after: 2 });
    fake.liveListener?.({ kind: 'heartbeat', sessionId: 's-5', runState: 'idle', stage: null, elapsedMs: 0 });
    expect(seen).toEqual(['heartbeat']);
    await client.close();
    expect(fake.closedCount).toBe(1);
  });
});
