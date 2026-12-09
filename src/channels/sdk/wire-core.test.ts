/**
 * SDK 线协议核心测试（03 篇 §10.6 线协议七原则运转面——批 13b-2）。
 *
 * 锁九腿：①hello 版本握手/连接级/订阅三步（hello→重放→replay-end→挂直播）
 * ②游标三查执法（越界拒订阅）③prompt admit 三档（连接内快速档 + durable
 * 跨重启档 + 冲突拒收）④自动订阅（ack 携句柄事件即流）⑤interrupt/decide/
 * getEntries/sessions 四动词受理 ⑥心跳静默填充（三阶段推导 + retry probe
 * 优先 + 假钟推进）⑦noDelta 退订 ⑧背压 shedding（纯活体帧让位）/过载断连
 * （线控帧不可丢）/FIFO drain ⑨closed 后残行同码直写重申。
 *
 * 注入面全桩（mock 只停在注入位——组合根纪律）；时钟假钟注入确定性。
 */
import { describe, expect, it } from 'vitest';
import type { AgentEvent, RetryProbe } from '../../contracts/index.js';
import type { SdkCapabilities, SdkDurableEntry, SdkWireFrame } from './protocol.js';
import {
  createDeltaProjector,
  isDroppableFrame,
  SdkWireCore,
  type SdkSessionState,
  type SdkSubmitInput,
  type SdkSubmitOutcome,
  type SdkWireOptions,
} from './wire-core.js';

/** durable 平铺样本工厂（seq 直携——窗口切片按 seq 判） */
function entry(seq: number, type = 'user/message'): SdkDurableEntry {
  return { type, seq, time: 1_690_000_000_000 + seq, data: { seq } };
}

/** 流式消息最小合法桩（CustomMessage 域名两段式——形状纪律面最小形） */
function partialMsg(): { role: string; content: unknown; timestamp: number } {
  return { role: 'test/partial', content: '', timestamp: 0 };
}

/**
 * AgentEvent 联合成员名闭集（编译面即词汇锁——Record 键集 = AgentEvent['type']：联合加词而
 * 漏登本清单即 tsc 红；词汇清单的另一道同源锁在 contracts/agent-events.test.ts〔源码解析形〕）。
 * 消费位 = 下方「可丢闭集逐词锁」——遍历全词断言可丢谓词恰在 DROPPABLE_EVENT_TYPES 上为真。
 */
const ALL_AGENT_EVENT_TYPES: Record<AgentEvent['type'], true> = {
  agent_start: true,
  agent_end: true,
  turn_start: true,
  turn_end: true,
  message_start: true,
  message_update: true,
  message_end: true,
  tool_execution_start: true,
  tool_execution_update: true,
  tool_execution_admitted: true,
  tool_execution_end: true,
  retry_wait_start: true,
  retry_wait_end: true,
  context_usage: true,
  compaction_progress: true,
};

/** 可丢闭集（恰三型——与谓词逐词对拍的上界清单；清单外的词入集合 = tsc 红） */
const DROPPABLE_EVENT_TYPES: ReadonlySet<AgentEvent['type']> = new Set<AgentEvent['type']>([
  'message_update',
  'tool_execution_update',
  'compaction_progress',
]);

/** 按词造最小 event 帧（谓词只读 event.type——载荷位不参与判定，故不构造） */
const eventFrameOf = (type: AgentEvent['type']): SdkWireFrame =>
  ({ kind: 'event', sessionId: 's1', seq: 0, event: { type } }) as unknown as SdkWireFrame;

/** 会话台账桩（状态/高水位/日志/dedupe 索引——装配桥 13c 的最小同构） */
interface SessionStub {
  state: SdkSessionState;
  highWater: number;
  log: SdkDurableEntry[];
  dedupe: Map<string, string>;
}

interface Harness {
  core: SdkWireCore;
  /** sink 受纳帧账（write 返回 true 的帧） */
  frames: SdkWireFrame[];
  /** sink 尝试账（含被拒帧——过载直写/断连重申的观测位） */
  attempted: SdkWireFrame[];
  calls: {
    submit: SdkSubmitInput[];
    interrupt: string[];
    decide: Array<{ approvalId: string; answer: string; note?: string }>;
    subscribed: string[];
    overload: number[];
    /** durable 查面逐调账（[sessionId, messageId]——幂等账帽淘汰后兜底腿的观测位） */
    dedupeLookups: Array<[string, string]>;
  };
  sessions: Map<string, SessionStub>;
  retryProbes: Map<string, RetryProbe | null>;
  clock: { now: number };
  setSinkWritable: (writable: boolean) => void;
  /** decide 应答档序（逐次弹尽后恒 applied） */
  decideOutcomes: Array<'applied' | 'superseded'>;
  /** 会话全量计数桩值（countSessions deps 源——total 恒发断言的可变位） */
  sessionCount: number;
}

/** 装配桩 + 受检核（全注入面记账——断言只对行为不对内部态） */
function createHarness(
  options?: SdkWireOptions & {
    sinkWritable?: boolean;
    submitOutcome?: { sessionId: string; routedChannel?: 'steer' | 'followUp' };
    /** submitPrompt 行为覆写位（受理拒帧测试——抛错形桩注入） */
    submitImpl?: (input: SdkSubmitInput) => SdkSubmitOutcome;
  },
): Harness {
  const frames: SdkWireFrame[] = [];
  const attempted: SdkWireFrame[] = [];
  let sinkWritable = options?.sinkWritable ?? true;
  const h: Harness = {
    frames,
    attempted,
    calls: { submit: [], interrupt: [], decide: [], subscribed: [], overload: [], dedupeLookups: [] },
    sessions: new Map(),
    retryProbes: new Map(),
    clock: { now: 1_000_000 },
    setSinkWritable: (w) => {
      sinkWritable = w;
    },
    decideOutcomes: [],
    sessionCount: 0,
    core: undefined!,
  };
  h.core = new SdkWireCore(
    {
      sink: {
        write: (frame) => {
          attempted.push(frame);
          if (!sinkWritable) return false;
          frames.push(frame);
          return true;
        },
      },
      submitPrompt: (input) => {
        h.calls.submit.push(input);
        // 行为覆写位（受理拒测试）：覆写时记账后直转——错误形/会话簿记全由桩定义
        if (options?.submitImpl) return options.submitImpl(input);
        const sid = input.sessionId ?? 's-new';
        // 桩侧落账新会话（装配桥同构——fresh 受理后会话即在册，重发反查定位可过状态门）
        if (!h.sessions.has(sid)) {
          h.sessions.set(sid, { state: 'open', highWater: 0, log: [], dedupe: new Map() });
        }
        return options?.submitOutcome ?? { sessionId: sid };
      },
      lookupDedupeKey: (sessionId, messageId) => {
        h.calls.dedupeLookups.push([sessionId, messageId]);
        return h.sessions.get(sessionId)?.dedupe.get(messageId);
      },
      interruptSession: (sessionId) => {
        h.calls.interrupt.push(sessionId);
      },
      queryEntries: (sessionId, since) => {
        const s = h.sessions.get(sessionId);
        // 窗口 (since, 高水位)——高水位 = 下一将分配 seq，无事件占位（文件头约定）
        return { entries: (s?.log ?? []).filter((e) => e.seq > since && e.seq < s!.highWater) };
      },
      listSessions: () => [],
      countSessions: () => h.sessionCount,
      highWaterOf: (sessionId) => h.sessions.get(sessionId)?.highWater,
      sessionStateOf: (sessionId) => h.sessions.get(sessionId)?.state ?? 'missing',
      retryProbeOf: (sessionId) => h.retryProbes.get(sessionId) ?? null,
      decideApproval: (approvalId, answer, note) => {
        h.calls.decide.push({ approvalId, answer, note });
        return h.decideOutcomes.shift() ?? 'applied';
      },
      onSubscribed: (sessionId) => {
        h.calls.subscribed.push(sessionId);
      },
      onOverload: (retryAfterMs) => {
        h.calls.overload.push(retryAfterMs);
      },
    },
    { now: () => h.clock.now, heartbeatIntervalMs: 5_000, overloadRetryAfterMs: 777, ...options },
  );
  return h;
}

/** 标准会话 s1：durable 三条（seq 0..2）/高水位 3 */
function seedS1(h: Harness, overrides?: Partial<SessionStub>): void {
  h.sessions.set('s1', {
    state: 'open',
    highWater: 3,
    log: [entry(0), entry(1), entry(2)],
    dedupe: new Map(),
    ...overrides,
  });
}

describe('hello 腿（⑤ 版本握手 + ③ 订阅三步 + 游标执法）', () => {
  it('版本不符拒连：SDK_PROTOCOL_MISMATCH 错误帧，残行同码直写重申', () => {
    const h = createHarness();
    h.core.handleRequest({ verb: 'hello', protocolVersion: 9 });
    expect(h.frames[0]).toMatchObject({ kind: 'error', code: 'SDK_PROTOCOL_MISMATCH' });
    h.core.handleRequest({ verb: 'sessions' }); // 残行——同码直写重申（不经队列）
    expect(h.frames).toHaveLength(2);
    expect(h.frames[1]).toMatchObject({ kind: 'error', code: 'SDK_PROTOCOL_MISMATCH' });
    expect(h.frames.some((f) => f.kind === 'sessions')).toBe(false);
  });

  it('连接级握手（无会话订阅）：hello 帧 sessionId 空串、高水位 0', () => {
    const h = createHarness();
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, noDelta: true });
    expect(h.frames).toEqual([{ kind: 'hello', protocolVersion: 1, sessionId: '', highWaterSeq: 0 }]);
    expect(h.calls.subscribed).toEqual([]);
  });

  it('订阅三步：hello（高水位）→ entries 窗口投影 → replay-end（重放尾=末条 seq）→ onSubscribed', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1', after: 1 });
    expect(h.frames.map((f) => f.kind)).toEqual(['hello', 'entries', 'replay-end']);
    expect(h.frames[0]).toMatchObject({ sessionId: 's1', highWaterSeq: 3 });
    expect(h.frames[1]).toMatchObject({ entries: [entry(2)] });
    expect(h.frames[2]).toMatchObject({ lastReplayedSeq: 2 });
    expect(h.calls.subscribed).toEqual(['s1']);
  });

  it('完全追平档（after=末条 seq）：空窗不发 entries 帧，replay-end 尾=after 原值', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1', after: 2 });
    expect(h.frames.map((f) => f.kind)).toEqual(['hello', 'replay-end']);
    expect(h.frames[1]).toMatchObject({ lastReplayedSeq: 2 });
  });

  it('after 缺席 = 只直播：replay-end 尾 −1 仍发（订阅受理界标确定性）', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' });
    expect(h.frames.map((f) => f.kind)).toEqual(['hello', 'replay-end']);
    expect(h.frames[1]).toMatchObject({ lastReplayedSeq: -1 });
  });

  it('after ≥ 高水位：SDK_CURSOR_INVALID 拒订阅（不挂监听——push 无帧）', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1', after: 3 });
    expect(h.frames.at(-1)).toMatchObject({ kind: 'error', code: 'SDK_CURSOR_INVALID' });
    expect(h.calls.subscribed).toEqual([]);
    h.core.pushEvent('s1', { type: 'agent_start' });
    expect(h.frames).toHaveLength(2); // hello + error——未订阅 push 丢弃
  });

  it('missing 会话订阅：SESSION_NOT_FOUND', () => {
    const h = createHarness();
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 'nope' });
    expect(h.frames).toHaveLength(1);
    expect(h.frames[0]).toMatchObject({ kind: 'error', code: 'SESSION_NOT_FOUND', sessionId: 'nope' });
  });
});

describe('prompt 腿（④ admit 三档 + 自动订阅 + 会话受理门）', () => {
  it('fresh 新会话：桥受理 → ack 携桥落定句柄 → 自动订阅（push 即流）', () => {
    const h = createHarness();
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-1', content: '帮我看看' });
    expect(h.calls.submit).toEqual([{ sessionId: undefined, content: '帮我看看', messageId: 'm-1' }]);
    expect(h.frames).toEqual([
      { kind: 'ack', sessionId: 's-new', messageId: 'm-1', duplicate: false, highWaterSeq: 0 },
    ]);
    expect(h.calls.subscribed).toEqual(['s-new']);
    h.core.pushEvent('s-new', { type: 'agent_start' });
    expect(h.frames[1]).toMatchObject({ kind: 'event', sessionId: 's-new', seq: 0 }); // 桩高水位缺省 0
  });

  it('连接内快速档幂等：同键同内容重发 duplicate=true 且不再受理', () => {
    const h = createHarness();
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-1', content: 'a' });
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-1', content: 'a' });
    expect(h.calls.submit).toHaveLength(1);
    expect(h.frames.at(-1)).toMatchObject({ kind: 'ack', duplicate: true, messageId: 'm-1' });
  });

  it('durable 跨重启档：连接首见键经 lookupDedupeKey 命中同内容 = duplicate 不重跑', () => {
    const h = createHarness();
    seedS1(h, { dedupe: new Map([['m-x', '旧内容']]) });
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-x', content: '旧内容' });
    expect(h.calls.submit).toEqual([]);
    expect(h.frames.at(-1)).toMatchObject({
      kind: 'ack',
      sessionId: 's1',
      messageId: 'm-x',
      duplicate: true,
      highWaterSeq: 3,
    });
    // 种子入账后重发走连接内快速档（同一判定）
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-x', content: '旧内容' });
    expect(h.calls.submit).toEqual([]);
  });

  it('同键异内容 = SDK_MESSAGE_CONFLICT 拒收（durable 命中异内容）', () => {
    const h = createHarness();
    seedS1(h, { dedupe: new Map([['m-x', '旧内容']]) });
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-x', content: '新内容' });
    expect(h.calls.submit).toEqual([]);
    expect(h.frames.at(-1)).toMatchObject({ kind: 'error', code: 'SDK_MESSAGE_CONFLICT', sessionId: 's1' });
  });

  it('prompt 携图透传：images 原形入桥（受理执法在 host 受理链——线核只透传，03 §10.4 ①）', () => {
    const h = createHarness();
    h.core.handleRequest({
      verb: 'prompt',
      messageId: 'm-img',
      content: '看图',
      images: [
        { data: 'aGVsbG8=', mimeType: 'image/png' },
        { data: 'eW91', mimeType: 'image/webp' },
      ],
    });
    expect(h.calls.submit).toEqual([
      {
        sessionId: undefined,
        content: '看图',
        messageId: 'm-img',
        images: [
          { data: 'aGVsbG8=', mimeType: 'image/png' },
          { data: 'eW91', mimeType: 'image/webp' },
        ],
      },
    ]);
    expect(h.frames.at(-1)).toMatchObject({ kind: 'ack', messageId: 'm-img', duplicate: false });
  });

  it('同键同文同图同序重发 = duplicate（admit 幂等基准含图——逐件等比不重跑）', () => {
    const h = createHarness();
    const images = [
      { data: 'aGVsbG8=', mimeType: 'image/png' },
      { data: 'eW91', mimeType: 'image/webp' },
    ];
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-1', content: 'a', images });
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-1', content: 'a', images });
    expect(h.calls.submit).toHaveLength(1);
    expect(h.frames.at(-1)).toMatchObject({ kind: 'ack', duplicate: true, messageId: 'm-1' });
  });

  it('同键异图/异序重发 = SDK_MESSAGE_CONFLICT（data 或 mimeType 任一异/序变即非重复）', () => {
    const imgA = { data: 'aGVsbG8=', mimeType: 'image/png' };
    const imgB = { data: 'eW91', mimeType: 'image/webp' };
    // 异序：[A,B] 重发为 [B,A]
    const h = createHarness();
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-1', content: 'a', images: [imgA, imgB] });
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-1', content: 'a', images: [imgB, imgA] });
    expect(h.calls.submit).toHaveLength(1);
    expect(h.frames.at(-1)).toMatchObject({ kind: 'error', code: 'SDK_MESSAGE_CONFLICT' });
    // 异图：同 mime 异 data
    const h2 = createHarness();
    h2.core.handleRequest({ verb: 'prompt', messageId: 'm-1', content: 'a', images: [imgA] });
    h2.core.handleRequest({
      verb: 'prompt',
      messageId: 'm-1',
      content: 'a',
      images: [{ data: 'bmV3', mimeType: 'image/png' }],
    });
    expect(h2.frames.at(-1)).toMatchObject({ kind: 'error', code: 'SDK_MESSAGE_CONFLICT' });
    // 重发不带图（有无图互变）
    const h3 = createHarness();
    h3.core.handleRequest({ verb: 'prompt', messageId: 'm-1', content: 'a', images: [imgA] });
    h3.core.handleRequest({ verb: 'prompt', messageId: 'm-1', content: 'a' });
    expect(h3.frames.at(-1)).toMatchObject({ kind: 'error', code: 'SDK_MESSAGE_CONFLICT' });
  });

  it('受理拒（status 400）→ 错误帧 code=SDK_SUBMIT_REJECTED 文案透传 + 零 admit 记账（同键重发合法走 fresh 再受理）', () => {
    // 桩队列：首调抛 400（受理链拒——AttachmentIntakeRejectionError 鸭定形），
    // 次调复原受理——同键重发的「修正后重发」消费位
    const rejections: Error[] = [];
    const h = createHarness({
      submitImpl: (input) => {
        const err = rejections.shift();
        if (err !== undefined) throw err;
        return { sessionId: input.sessionId ?? 's-rej' };
      },
    });
    const rejectErr = new Error('图片数量超过上限（至多 4 张）');
    (rejectErr as { status?: number }).status = 400;
    rejections.push(rejectErr);
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-rej', content: '看图' });
    expect(h.frames.at(-1)).toMatchObject({
      kind: 'error',
      code: 'SDK_SUBMIT_REJECTED',
      message: '图片数量超过上限（至多 4 张）',
    });
    // 拒收零记账的行为证：同键同文重发（桩已复原）不得 conflict/duplicate——
    // 走 fresh 受理再触 submitPrompt 出 ack（拒收若误入 admit 账，此发必
    // conflict/duplicate 档红）
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-rej', content: '看图' });
    expect(h.calls.submit).toHaveLength(2);
    expect(h.frames.at(-1)).toMatchObject({ kind: 'ack', messageId: 'm-rej', duplicate: false });
  });

  it('非 400 受理异常原样上抛（不折错误帧——受理面系统错是连接级故障信号非用户面拒收）', () => {
    const h = createHarness({
      submitImpl: () => {
        throw new Error('ECONNREFUSED');
      },
    });
    expect(() => h.core.handleRequest({ verb: 'prompt', messageId: 'm-boom', content: 'x' })).toThrow('ECONNREFUSED');
    expect(h.frames.filter((f) => f.kind === 'error')).toHaveLength(0);
  });

  it('显式会话受理门：missing → SESSION_NOT_FOUND；closed → SESSION_CLOSED（均不受理）', () => {
    const h = createHarness();
    seedS1(h);
    h.sessions.set('s-closed', { state: 'closed', highWater: 1, log: [entry(0)], dedupe: new Map() });
    h.core.handleRequest({ verb: 'prompt', sessionId: 'nope', messageId: 'm', content: 'x' });
    expect(h.frames.at(-1)).toMatchObject({ code: 'SESSION_NOT_FOUND' });
    h.core.handleRequest({ verb: 'prompt', sessionId: 's-closed', messageId: 'm', content: 'x' });
    expect(h.frames.at(-1)).toMatchObject({ code: 'SESSION_CLOSED' });
    expect(h.calls.submit).toEqual([]);
  });

  it('routedChannel 观察字段透传（驱动侧单源路由——ack 回示非控制）', () => {
    const h = createHarness({ submitOutcome: { sessionId: 's1', routedChannel: 'steer' } });
    seedS1(h);
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-2', content: '并发注入' });
    expect(h.frames.at(-1)).toMatchObject({ kind: 'ack', sessionId: 's1', routedChannel: 'steer', duplicate: false });
  });

  it('prompt 不覆写既有 hello 订阅（hello 订阅 noDelta 保账——不被连接缺省冲掉）', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1', noDelta: true });
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-3', content: 'x' });
    expect(h.calls.subscribed).toEqual(['s1']); // 既有订阅不重挂
    h.core.pushEvent('s1', { type: 'message_update', role: 'assistant', partial: partialMsg() });
    expect(h.frames.filter((f) => f.kind === 'event')).toEqual([]); // hello 订阅的 noDelta 仍执法
    h.core.pushEvent('s1', { type: 'message_end', message: partialMsg() });
    expect(h.frames.filter((f) => f.kind === 'event')).toHaveLength(1); // 定稿锚定帧不受 noDelta 影响
  });

  it('initialConnectionNoDelta 宿主立场缺省（07 §5 --no-delta）：hello 缺席承缺省、显式 false 胜出', () => {
    // 旗标缺省 true：会话级 hello 不携 noDelta → 承连接缺省，message_update 剥
    const h = createHarness({ initialConnectionNoDelta: true });
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' });
    h.core.pushEvent('s1', { type: 'message_update', role: 'assistant', partial: partialMsg() });
    expect(h.frames.filter((f) => f.kind === 'event')).toEqual([]);
    // 调用方显式 noDelta: false 胜出（连接级再握手）——增量恢复
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, noDelta: false, sessionId: 's1' });
    h.core.pushEvent('s1', { type: 'message_update', role: 'assistant', partial: partialMsg() });
    expect(h.frames.filter((f) => f.kind === 'event')).toHaveLength(1);
  });
});

describe('幂等账帽（sdk-wire#2——03 §10.6 ④ 定形注：两账 FIFO 淘汰 + durable 兜底零损失 + 反查账降级边界）', () => {
  it('admit 账 FIFO 淘汰后 durable 档兜底：同键携 sessionId 重发仍 duplicate 不重跑（修前红——修前快速档无界不淘汰、durable 不被咨询）', () => {
    const h = createHarness({ admitAccountCap: 2 });
    seedS1(h);
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-1', content: 'a' });
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-2', content: 'b' });
    // 第三条插满：m-1 自 admit 账 FIFO 出账（内层最旧键让位）
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-3', content: 'c' });
    expect(h.calls.submit).toHaveLength(3);
    // durable 侧同账（真桥 fresh 受理即落账 dedupeKey——桩手工同步等价形）
    h.sessions.get('s1')!.dedupe.set('m-1', 'a');
    // m-1 携 sessionId 重发：快速档缓存 miss → durable 档直查命中 → duplicate 收执不重跑
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-1', content: 'a' });
    expect(h.calls.submit).toHaveLength(3); // 重发不重跑
    // 修前红锚：修前 m-1 仍在快速档（duplicate 直收）、durable 查面不被咨询——
    // 末次咨询恒为 m-3 首发档；修后 m-1 缓存 miss 落 durable 档（末次咨询翻为 m-1）
    expect(h.calls.dedupeLookups.at(-1)).toEqual(['s1', 'm-1']);
    expect(h.frames.at(-1)).toMatchObject({ kind: 'ack', sessionId: 's1', messageId: 'm-1', duplicate: true });
  });

  it('反查账 FIFO 淘汰：sessionId 缺席重发退 fresh 新建（修前红——修前反查账无界恒命中 duplicate）', () => {
    const h = createHarness({ admitAccountCap: 2 });
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-1', content: 'a' });
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-2', content: 'b' });
    // 第三条插满：m-1 自反查账 FIFO 出账
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-3', content: 'c' });
    // m-1 sessionId 缺席重发：反查账已淘汰 → 无定位面 → 退 fresh 新建
    //（连接级索引边界如实——与跨连接重发同形；durable 查面不触发〔sessionId 缺席〕）
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-1', content: 'a' });
    expect(h.calls.submit).toHaveLength(4); // 三首发 + 退 fresh 重发各一笔（修前：3——duplicate 不受理）
    expect(h.frames.at(-1)).toMatchObject({ kind: 'ack', messageId: 'm-1', duplicate: false });
    // durable 查面全程未被咨询（sessionId 缺席档不触发——降级路径如实）
    expect(h.calls.dedupeLookups).toEqual([]);
  });

  it('插满不淘汰边界：恰满帽时全员在账，重发仍 duplicate（护栏——溢出才淘汰）', () => {
    const h = createHarness({ admitAccountCap: 2 });
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-1', content: 'a' });
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-2', content: 'b' }); // 恰满帽零淘汰
    h.core.handleRequest({ verb: 'prompt', messageId: 'm-1', content: 'a' });
    expect(h.calls.submit).toHaveLength(2); // 两首发各一笔、重发 duplicate 零受理
    expect(h.frames.at(-1)).toMatchObject({ kind: 'ack', messageId: 'm-1', duplicate: true });
  });

  it('conflict 档经 durable 兜底不降级：淘汰后同键异内容重发仍 SDK_MESSAGE_CONFLICT（护栏）', () => {
    const h = createHarness({ admitAccountCap: 1 });
    seedS1(h, { dedupe: new Map([['m-1', '旧内容']]) });
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-1', content: '旧内容' }); // durable 命中 duplicate 入快速账
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-2', content: 'x' }); // fresh——m-1 出账（帽 1）
    // 同键异内容重发：快速档 miss → durable 命中旧内容 → conflict 执法不降级（零损失腿另一半）
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-1', content: '异内容' });
    expect(h.frames.at(-1)).toMatchObject({ kind: 'error', code: 'SDK_MESSAGE_CONFLICT', sessionId: 's1' });
    expect(h.calls.submit.map((c) => c.messageId)).toEqual(['m-2']); // m-1 两态均未重跑
  });
});

describe('interrupt / decide / getEntries / sessions 四动词', () => {
  it('interrupt：受理无应答帧（经事件流可观察）；missing 拒', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'interrupt', sessionId: 's1' });
    expect(h.calls.interrupt).toEqual(['s1']);
    expect(h.frames).toEqual([]);
    h.core.handleRequest({ verb: 'interrupt', sessionId: 'nope' });
    expect(h.frames.at(-1)).toMatchObject({ code: 'SESSION_NOT_FOUND' });
  });

  it('decide：decide-result 回执（applied / superseded 两档透传 + note 过桥）', () => {
    const h = createHarness();
    h.decideOutcomes.push('superseded');
    h.core.handleRequest({ verb: 'decide', approvalId: 'a-1', answer: 'always', note: '信任此工具' });
    expect(h.calls.decide).toEqual([{ approvalId: 'a-1', answer: 'always', note: '信任此工具' }]);
    expect(h.frames).toEqual([{ kind: 'decide-result', approvalId: 'a-1', outcome: 'superseded' }]);
    h.core.handleRequest({ verb: 'decide', approvalId: 'a-2', answer: 'reject' });
    expect(h.frames.at(-1)).toMatchObject({ approvalId: 'a-2', outcome: 'applied' }); // 档序尽回缺省
  });

  it('getEntries：窗口投影 + 游标执法（since 越高水位 = SDK_CURSOR_INVALID）', () => {
    const h = createHarness();
    seedS1(h);
    // after/since = 已收末 seq（0 基）：since 0 = 已收 seq 0 → 窗口 {1,2}；−1 = 全量
    h.core.handleRequest({ verb: 'getEntries', sessionId: 's1', since: 0 });
    expect(h.frames.at(-1)).toMatchObject({
      kind: 'entries',
      sessionId: 's1',
      entries: [entry(1), entry(2)],
    });
    h.core.handleRequest({ verb: 'getEntries', sessionId: 's1', since: -1 });
    expect(h.frames.at(-1)).toMatchObject({ entries: [entry(0), entry(1), entry(2)] });
    h.core.handleRequest({ verb: 'getEntries', sessionId: 's1', since: 3 });
    expect(h.frames.at(-1)).toMatchObject({ kind: 'error', code: 'SDK_CURSOR_INVALID' });
    h.core.handleRequest({ verb: 'getEntries', sessionId: 'nope', since: 0 });
    expect(h.frames.at(-1)).toMatchObject({ code: 'SESSION_NOT_FOUND' });
  });

  it('sessions：清单帧直出 + total 恒发（B2 截断披露——countSessions 单源与清单窗分立）', () => {
    const h = createHarness();
    h.core.handleRequest({ verb: 'sessions' });
    expect(h.frames).toEqual([{ kind: 'sessions', sessions: [], total: 0 }]);
    // total 是独立单源非清单长派生：计数 3、清单空——若派生自清单长即 0（红）
    h.sessionCount = 3;
    h.frames.length = 0;
    h.core.handleRequest({ verb: 'sessions' });
    expect(h.frames).toEqual([{ kind: 'sessions', sessions: [], total: 3 }]);
  });
});

describe('心跳腿（② 静默填充 + 三阶段推导 + retry probe 优先）', () => {
  function subscribe(h: Harness): void {
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' });
    h.frames.length = 0; // 清握手帧——只观测心跳/事件
  }

  it('running + thinking：静默超阈即拍，elapsedMs 假钟推进', () => {
    const h = createHarness();
    seedS1(h);
    subscribe(h);
    h.core.pushEvent('s1', { type: 'agent_start' }); // t=1_000_000 起跑
    h.core.pushEvent('s1', { type: 'message_start', role: 'assistant' });
    h.frames.length = 0; // 清事件帧账——只观测心跳
    h.clock.now += 4_999;
    h.core.heartbeatTick();
    expect(h.frames).toEqual([]); // 未超阈不补拍（事件帧已刷静默账）
    h.clock.now += 1;
    h.core.heartbeatTick();
    expect(h.frames).toEqual([
      { kind: 'heartbeat', sessionId: 's1', runState: 'running', stage: { type: 'thinking' }, elapsedMs: 5_000 },
    ]);
  });

  it('tool 阶段：工具名 + 阶段耗时（stageElapsedMs = now − since）', () => {
    const h = createHarness();
    seedS1(h);
    subscribe(h);
    h.core.pushEvent('s1', { type: 'agent_start' });
    h.core.pushEvent('s1', { type: 'tool_execution_start', toolCallId: 'tc-1', name: 'write', arguments: {} });
    h.frames.length = 0;
    h.clock.now += 5_000;
    h.core.heartbeatTick();
    expect(h.frames[0]).toMatchObject({
      kind: 'heartbeat',
      runState: 'running',
      stage: { type: 'tool', name: 'write', stageElapsedMs: 5_000 },
      elapsedMs: 5_000,
    });
  });

  it('retry probe 优先于事件推导阶段（退避等待期——非事件型源的唯一线面出口）', () => {
    const h = createHarness();
    seedS1(h);
    subscribe(h);
    h.core.pushEvent('s1', { type: 'agent_start' });
    h.core.pushEvent('s1', { type: 'message_start', role: 'assistant' }); // 事件推导 = thinking
    h.frames.length = 0;
    const probe: RetryProbe = { attempt: 1, maxAttempts: 2, nextAt: h.clock.now + 30_000 };
    h.retryProbes.set('s1', probe);
    h.clock.now += 5_000;
    h.core.heartbeatTick();
    expect(h.frames[0]).toMatchObject({ kind: 'heartbeat', stage: { type: 'retry', probe } });
  });

  it('idle：agent_end 落定尾值 elapsed、stage null；nextAt=null 的 probe 不占阶段', () => {
    const h = createHarness();
    seedS1(h);
    subscribe(h);
    h.core.pushEvent('s1', { type: 'agent_start' });
    h.clock.now += 2_000;
    h.core.pushEvent('s1', { type: 'agent_end', status: 'completed' }); // 尾值 2_000
    h.frames.length = 0;
    h.retryProbes.set('s1', { attempt: 2, maxAttempts: 2, nextAt: null }); // 不在退避等待
    h.clock.now += 5_000;
    h.core.heartbeatTick();
    expect(h.frames).toEqual([
      {
        kind: 'heartbeat',
        sessionId: 's1',
        runState: 'idle',
        stage: null,
        elapsedMs: 2_000,
      },
    ]);
  });

  it('未订阅会话不拍心跳（连接级握手零订阅——tick 无帧）', () => {
    const h = createHarness();
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1 });
    h.frames.length = 0;
    h.clock.now += 10_000;
    h.core.heartbeatTick();
    expect(h.frames).toEqual([]);
  });
});

describe('背压腿（⑦ 有界队列：shedding / 过载断连 / FIFO drain）', () => {
  it('sink 背压期入队，writable 后 drain 按序冲刷', () => {
    const h = createHarness({ sinkWritable: false });
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1', after: 1 });
    expect(h.frames).toEqual([]); // 全入队
    h.setSinkWritable(true);
    expect(h.core.drain()).toBe(3);
    expect(h.frames.map((f) => f.kind)).toEqual(['hello', 'entries', 'replay-end']);
    expect(h.core.drain()).toBe(0); // 队清
  });

  it('溢出 shedding：纯活体帧（delta/工具进度）让位，dropped 计数、无断连', () => {
    const h = createHarness({ sinkWritable: false, queueCap: 4 });
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' }); // 队 2（hello+replay-end）
    h.core.pushEvent('s1', { type: 'message_update', role: 'assistant', partial: partialMsg() });
    h.core.pushEvent('s1', { type: 'message_update', role: 'assistant', partial: partialMsg() }); // 队满 4
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-1', content: 'x' }); // ack 不可丢
    expect(h.calls.overload).toEqual([]);
    expect(h.core.droppedFrameCount).toBe(1); // 最旧 delta 被让位（较新 delta 存活）
    h.setSinkWritable(true);
    h.core.drain();
    expect(h.frames.map((f) => f.kind)).toEqual(['hello', 'replay-end', 'event', 'ack']);
  });

  it('队满无可丢可让：线控帧不可丢 ⇒ SDK_OVERLOADED 直写 + onOverload 断连档', () => {
    const h = createHarness({ sinkWritable: false, queueCap: 2 });
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' }); // 队 2（hello+replay-end——均不可丢）
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-1', content: 'x' }); // ack 入队触发过载
    expect(h.calls.overload).toEqual([777]);
    const overloadFrame = h.attempted.find((f) => f.kind === 'error' && f.code === 'SDK_OVERLOADED');
    expect(overloadFrame).toMatchObject({ code: 'SDK_OVERLOADED', willRetry: true, retryAfterMs: 777 });
    // 断连档：后续 push 静默、残行同码直写重申（宿主即将关传输）
    h.core.pushEvent('s1', { type: 'agent_start' });
    h.core.handleRequest({ verb: 'sessions' });
    expect(h.attempted.at(-1)).toMatchObject({ code: 'SDK_OVERLOADED' });
  });

  it('tool_execution_update 进度帧同属纯活体可丢档（入站自弃——最廉 shedding）', () => {
    const h = createHarness({ sinkWritable: false, queueCap: 2 });
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' }); // 队 2 满
    h.core.pushEvent('s1', { type: 'tool_execution_update', toolCallId: 'tc', update: { done: 3 } });
    expect(h.core.droppedFrameCount).toBe(1); // 队满即弃入站可丢帧
    expect(h.calls.overload).toEqual([]); // 可丢不触发过载
  });

  it('compaction_progress 进度帧同属纯活体可丢档：满队下让位给线控帧（队内最旧进度帧被 shed、无断连——修前红锚：满队下该帧不让位即过载）', () => {
    const h = createHarness({ sinkWritable: false, queueCap: 3 });
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' }); // 队 2（hello+replay-end）
    h.core.pushEvent('s1', { type: 'compaction_progress', stage: 'summarizing', startedAt: 1 }); // 队 3 满
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-1', content: 'x' }); // ack 不可丢
    expect(h.calls.overload).toEqual([]); // 有可丢可让——不过载
    expect(h.core.droppedFrameCount).toBe(1); // 进度帧被让位
    h.setSinkWritable(true);
    h.core.drain();
    expect(h.frames.map((f) => f.kind)).toEqual(['hello', 'replay-end', 'ack']);
  });

  // 直出正例（同类余量锁——修前修后恒绿；04 §2 同日批注 ⑥「出站队列满队解除后照常出队」）：
  // 上例只钉满队期让位——可丢档被误当恒丢档（非队满期也丢）对后两型无人拦（首型另有正例类）。
  // 满队解除后（sink 可写 + 队空）连推同两型：让位只在队满期，非背压期照常出队到达 sink
  it('满队解除后进度帧照常出队（直出正例）：tool_execution_update / compaction_progress 在非队满期直达 sink、零让位零过载', () => {
    const h = createHarness({ sinkWritable: false, queueCap: 3 });
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' }); // 队 2（hello+replay-end）
    h.core.pushEvent('s1', { type: 'compaction_progress', stage: 'summarizing', startedAt: 1 }); // 队 3 满
    h.core.handleRequest({ verb: 'prompt', sessionId: 's1', messageId: 'm-1', content: 'x' }); // 进度帧被让位
    expect(h.core.droppedFrameCount).toBe(1);
    h.setSinkWritable(true);
    expect(h.core.drain()).toBe(3); // 队清——背压解除
    h.frames.length = 0; // 只看解除后的帧
    h.core.pushEvent('s1', { type: 'tool_execution_update', toolCallId: 'tc', update: { done: 1 } });
    h.core.pushEvent('s1', { type: 'compaction_progress', stage: 'done', startedAt: 1 });
    expect(h.frames).toMatchObject([
      { kind: 'event', sessionId: 's1', event: { type: 'tool_execution_update', toolCallId: 'tc' } },
      { kind: 'event', sessionId: 's1', event: { type: 'compaction_progress', stage: 'done' } },
    ]); // 按到达序恰两帧——变异锚：任一型被改成无条件丢即缺帧而红
    expect(h.core.droppedFrameCount).toBe(1); // 非队满期零让位（计数停在上例让位的那一枚）
    expect(h.calls.overload).toEqual([]);
  });

  // 直出正例补位（同类余量锁——修前修后恒绿）：上例只证「队空（drain 后）不丢」——「队非空
  // 未满」的背压中间窗口无锁，可丢档实现成「队非空即弃」即漏。本例在队 2/4 且 sink 不可写时
  // 连推同两型：照常入队、零让位
  it('队非空未满期的可丢帧照常入队（直出正例补位）：非队满期让位不发生——「让位只在队满期」的中间窗口', () => {
    const h = createHarness({ sinkWritable: false, queueCap: 4 });
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' }); // 队 2（hello+replay-end）
    h.core.pushEvent('s1', { type: 'tool_execution_update', toolCallId: 'tc', update: { done: 1 } });
    h.core.pushEvent('s1', { type: 'compaction_progress', stage: 'summarizing', startedAt: 1 });
    expect(h.core.droppedFrameCount).toBe(0); // 变异锚——队非空即弃（未满也丢）的实现即红
    h.setSinkWritable(true);
    expect(h.core.drain()).toBe(4); // hello + replay-end + 两活体帧全数按序冲刷
    expect(h.frames.map((f) => f.kind)).toEqual(['hello', 'replay-end', 'event', 'event']);
    expect(h.frames.slice(2)).toMatchObject([
      { kind: 'event', sessionId: 's1', event: { type: 'tool_execution_update', toolCallId: 'tc' } },
      { kind: 'event', sessionId: 's1', event: { type: 'compaction_progress', stage: 'summarizing' } },
    ]);
    expect(h.calls.overload).toEqual([]);
  });

  it('可丢闭集恰三型（判据面直锁）：update 两型与压缩进度型可丢；锚定 / 放行 / 等待 event 帧与线控 / 审批外推帧不可丢', () => {
    const eventFrame = (event: AgentEvent): SdkWireFrame => ({ kind: 'event', sessionId: 's1', seq: 0, event });
    // 恰三型可丢（message_update / tool_execution_update / compaction_progress）
    expect(isDroppableFrame(eventFrame({ type: 'message_update', role: 'assistant', partial: partialMsg() }))).toBe(
      true,
    );
    expect(isDroppableFrame(eventFrame({ type: 'tool_execution_update', toolCallId: 'tc', update: null }))).toBe(true);
    expect(isDroppableFrame(eventFrame({ type: 'compaction_progress', stage: 'summarizing', startedAt: 1 }))).toBe(
      true,
    );
    // 其余 event 帧不可丢（谓词按事件词判定——退化成「凡 event 帧皆可丢」即红）
    expect(
      isDroppableFrame(eventFrame({ type: 'tool_execution_start', toolCallId: 'tc', name: 'read', arguments: {} })),
    ).toBe(false);
    expect(isDroppableFrame(eventFrame({ type: 'tool_execution_admitted', toolCallId: 'tc' }))).toBe(false);
    expect(isDroppableFrame(eventFrame({ type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: 0 }))).toBe(
      false,
    );
    // 线控 / 审批外推帧不可丢
    expect(isDroppableFrame({ kind: 'replay-end', sessionId: 's1', lastReplayedSeq: -1 })).toBe(false);
    expect(isDroppableFrame({ kind: 'ask', sessionId: 's1', approvalId: 'ap-1', summary: '审批' })).toBe(false);
  });

  // 可丢闭集上界锁（逐词）：上例只钉三正例 + 三枚反例，联合其余九型未钉——谓词多纳任一第四型
  // （如 context_usage）即与「恰三型」名实不符而无人拦。本例遍历联合全词（ALL_AGENT_EVENT_TYPES——
  // 编译面词汇锁）逐词断言「谓词结果 = 是否在恰三型清单内」：多纳即红、漏列即红、加词漏登即 tsc 红
  it.each(Object.keys(ALL_AGENT_EVENT_TYPES) as AgentEvent['type'][])(
    '可丢闭集逐词锁：%s——谓词结果 = 是否在恰三型清单内',
    (type) => {
      expect(isDroppableFrame(eventFrameOf(type))).toBe(DROPPABLE_EVENT_TYPES.has(type));
    },
  );
});

describe('close 生命周期间隙', () => {
  it('宿主 close 后：push 静默、请求静默、订阅已摘除（C-13 直接断言——无因收口不重申）', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' });
    expect(h.core.isSubscribed('s1')).toBe(true);
    h.frames.length = 0;
    h.attempted.length = 0; // 清订阅期账——只观测 close 后行为
    h.core.close();
    expect(h.core.isSubscribed('s1')).toBe(false); // C-13 直接断言：删 this.subs.clear() 即红
    h.core.pushEvent('s1', { type: 'agent_start' });
    h.core.heartbeatTick();
    h.core.handleRequest({ verb: 'sessions' });
    expect(h.frames).toEqual([]);
    expect(h.attempted).toHaveLength(0); // 无因收口：直写重申也不发
  });

  it('isClosed 观测面：缺省 false、close 后 true（HTTP 传输位 503 先决）', () => {
    const h = createHarness();
    expect(h.core.isClosed).toBe(false);
    h.core.close();
    expect(h.core.isClosed).toBe(true);
  });
});

describe('中途入订与一核多流订阅保账（lens5 处置批——03 §10.6 ① 2026-10-04 定形注：noDelta 系「本连接」位非会话覆写位）', () => {
  it('迟到入订活体自证：订阅晚于 agent_start——message 族事件自证 running、elapsedMs 下界诚实、agent_end 尾值零 epoch 幻影（修前红）', () => {
    const h = createHarness();
    seedS1(h);
    // run 先于订阅起跑（HTTP 形 prompt 后开 SSE / 断线重连中途入订）——本核未见 agent_start
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' }); // 中途入订（新鲜订阅态）
    h.frames.length = 0;
    // 在飞活体事件迟到入订自证：running=true、起点取首见活体时刻（近似——elapsedMs 恒为下界）
    h.core.pushEvent('s1', { type: 'message_update', role: 'assistant', partial: partialMsg() }); // t=1_000_000
    h.clock.now += 5_000;
    h.frames.length = 0; // 清事件帧账——只观测心跳
    h.core.heartbeatTick();
    // 修前红锚①：修前 runState=idle + stage=thinking 矛盾帧、elapsedMs=0（lastElapsedMs 哨兵值）
    expect(h.frames[0]).toMatchObject({
      kind: 'heartbeat',
      sessionId: 's1',
      runState: 'running',
      stage: { type: 'thinking' },
      elapsedMs: 5_000,
    });
    // agent_end 尾值 = now − 近似起点（下界诚实——修前红锚②：修前 now − 0 ≈ epoch 尺度幻影）
    h.clock.now += 2_000;
    h.core.pushEvent('s1', { type: 'agent_end', status: 'completed' }); // 尾值 7_000
    h.frames.length = 0;
    h.clock.now += 5_000;
    h.core.heartbeatTick();
    expect(h.frames[0]).toMatchObject({ kind: 'heartbeat', runState: 'idle', elapsedMs: 7_000 });
  });

  it('agent_end 哨兵形不记账：迟到入订零见活体即收 run 尾——lastElapsedMs 保原值（修前红——修前 now−0 落 epoch 尺度幻影）', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' }); // 中途入订（run 在飞但活体零见）
    h.frames.length = 0;
    h.clock.now += 10_000;
    h.core.pushEvent('s1', { type: 'agent_end', status: 'completed' }); // runStartAt=0 哨兵形（未见任何活体）
    h.frames.length = 0;
    h.clock.now += 5_000;
    h.core.heartbeatTick();
    // 修前红锚：修前 lastElapsedMs = now − 0 ≈ 1.0e6（假钟尺度即幻影形——生产 Date.now 为 epoch 尺度）；
    // 修后保 0 原值（起点缺席不虚构耗时）
    expect(h.frames[0]).toMatchObject({ kind: 'heartbeat', runState: 'idle', stage: null, elapsedMs: 0 });
  });

  it('一核多流 hello 保账：B 流 noDelta 入订不覆写既有订阅——run 态账保账 + noDelta 并集执法（修前红）', () => {
    const h = createHarness();
    seedS1(h);
    // A 流入订（delta 开）+ run 起跑
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' });
    h.core.pushEvent('s1', { type: 'agent_start' }); // t=1_000_000 起跑
    // B 流同会话 noDelta:true 入订（一核多流——daemon HTTP 扇出/同会话多观众）
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1', noDelta: true });
    h.frames.length = 0;
    // run 态账保账：run 在飞不因后入流重置（修前红锚①：修前覆写回 idle/elapsedMs=0 矛盾帧）
    h.clock.now += 5_000;
    h.core.heartbeatTick();
    expect(h.frames[0]).toMatchObject({ kind: 'heartbeat', runState: 'running', elapsedMs: 5_000 });
    // noDelta 并集执法：任一流要 delta 即推 delta——B 流 noDelta 不掐 A 流（修前红锚②：修前会话级覆写断流）
    h.core.pushEvent('s1', { type: 'message_update', role: 'assistant', partial: partialMsg() });
    expect(h.frames.filter((f) => f.kind === 'event')).toHaveLength(1);
    // 受理钩照发（重连补推语义——保账不等于拒受理）
    expect(h.calls.subscribed).toEqual(['s1', 's1']);
  });

  it('hello 保账：run 尾值 lastElapsedMs 不因后入流重置（idle 回显原值）（修前红）', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' });
    h.core.pushEvent('s1', { type: 'agent_start' });
    h.clock.now += 2_000;
    h.core.pushEvent('s1', { type: 'agent_end', status: 'completed' }); // 尾值 2_000
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' }); // B 流入订（run 已收尾）
    h.frames.length = 0;
    h.clock.now += 5_000;
    h.core.heartbeatTick();
    // 修前红锚：修前覆写 lastElapsedMs=0；修后保账回显尾值 2_000
    expect(h.frames[0]).toMatchObject({ kind: 'heartbeat', runState: 'idle', elapsedMs: 2_000 });
  });

  it('noDelta 并集对称护栏：A 流 noDelta 入订后 B 流显式要 delta——增量恢复（任一流要 delta 即推 delta，双向执法）', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1', noDelta: true });
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1', noDelta: false });
    h.frames.length = 0;
    h.core.pushEvent('s1', { type: 'message_update', role: 'assistant', partial: partialMsg() });
    expect(h.frames.filter((f) => f.kind === 'event')).toHaveLength(1); // 并集开闸——delta 恢复外推
  });
});

describe('心跳自证扩面（sweep9 laneG——迟到入订 run 态推断证据面 + 工具进度自证阶段）', () => {
  it('迟到入订 turn 自证：agent_start 已过、message/tool 首事件未至——turn_start 自证 running、elapsedMs 下界、agent_end 尾值诚实（修前红——修前 idle 谎报、elapsedMs 回显哨兵 0）', () => {
    const h = createHarness();
    seedS1(h);
    // 模型长思考窗：run 起跑未被本订阅观察、首 message/tool 事件数十秒未至——
    // turn_start 是该窗内唯一「run 活着」证据（迟到入订 run 态推断证据面）
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' }); // 中途入订（新鲜订阅态）
    h.frames.length = 0;
    h.core.pushEvent('s1', { type: 'turn_start', turn: 3 }); // t=1_000_000
    h.clock.now += 5_000;
    h.frames.length = 0; // 清事件帧账——只观测心跳
    h.core.heartbeatTick();
    // 修前红锚：修前 turn_start 不在自证集——runState=idle、elapsedMs=0（旧 run 尾值缺位回显哨兵）
    expect(h.frames[0]).toMatchObject({
      kind: 'heartbeat',
      sessionId: 's1',
      runState: 'running',
      stage: null, // turn_* 不改阶段账——只自证 run 态不虚构阶段
      elapsedMs: 5_000,
    });
    // runStartAt 取首见证据时刻（迟到入订近似——agent_end 尾值 = now − 近似起点，下界诚实）
    h.clock.now += 2_000;
    h.core.pushEvent('s1', { type: 'agent_end', status: 'completed' }); // 尾值 7_000
    h.frames.length = 0;
    h.clock.now += 5_000;
    h.core.heartbeatTick();
    expect(h.frames[0]).toMatchObject({ kind: 'heartbeat', runState: 'idle', elapsedMs: 7_000 });
  });

  it('迟到入订 retry_wait_start / context_usage 同证 running：退避窗开着与 turn 收口快照皆「run 活着」证据（修前红）', () => {
    const h = createHarness();
    seedS1(h);
    h.sessions.set('s2', { state: 'open', highWater: 0, log: [], dedupe: new Map() });
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' });
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's2' });
    h.frames.length = 0;
    // s1：模型侧限流退避窗开着——run 未收口（首 message 遥遥无期的重试等待窗）
    h.core.pushEvent('s1', { type: 'retry_wait_start', attempt: 2, maxAttempts: 5, nextAt: h.clock.now + 8_000 });
    // s2：turn 收口随发的占用快照——agent_end 未至即 run 仍在飞
    h.core.pushEvent('s2', { type: 'context_usage', usedTokens: 1_000, maxTokens: 200_000 });
    h.clock.now += 5_000;
    h.core.heartbeatTick();
    // 修前红锚：修前两型皆不在自证集——runState=idle 谎报
    expect(h.frames.find((f) => f.kind === 'heartbeat' && f.sessionId === 's1')).toMatchObject({
      runState: 'running',
      elapsedMs: 5_000,
    });
    expect(h.frames.find((f) => f.kind === 'heartbeat' && f.sessionId === 's2')).toMatchObject({
      runState: 'running',
      elapsedMs: 5_000,
    });
  });

  it('非自证形护栏：turn_end / retry_wait_end 孤儿形不入自证集——runState 维持 idle（将亡 run 不误证在飞）', () => {
    const h = createHarness();
    seedS1(h);
    h.sessions.set('s2', { state: 'open', highWater: 0, log: [], dedupe: new Map() });
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' });
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's2' });
    h.frames.length = 0;
    // turn_end(stop) 直连 agent_end（收口邻接形）；retry_wait_end(exhausted) 可无
    // 配对 start（孤儿终态揭示形）——两形皆可属将亡 run，不构成「活着」自证
    h.core.pushEvent('s1', { type: 'turn_end', turn: 1, stopReason: 'stop' });
    h.core.pushEvent('s2', { type: 'retry_wait_end', outcome: 'exhausted' });
    h.clock.now += 5_000;
    h.core.heartbeatTick();
    expect(h.frames.find((f) => f.kind === 'heartbeat' && f.sessionId === 's1')).toMatchObject({
      runState: 'idle',
      elapsedMs: 0,
    });
    expect(h.frames.find((f) => f.kind === 'heartbeat' && f.sessionId === 's2')).toMatchObject({
      runState: 'idle',
      elapsedMs: 0,
    });
  });

  it('工具进度自证阶段：并行段首件收口后余件进度流就地立阶段——名自 start 台账回查、起点取首见进度时刻（修前红——修前 stage=null 谎报「无阶段」直到下一 start）', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' });
    // read 段内并发形（03 §2.3 批语义）：A/X 两件并行——start 先后落、end 乱序收
    h.core.pushEvent('s1', { type: 'agent_start' });
    h.core.pushEvent('s1', { type: 'tool_execution_start', toolCallId: 'tc-a', name: 'readA', arguments: {} });
    h.core.pushEvent('s1', { type: 'tool_execution_start', toolCallId: 'tc-x', name: 'X', arguments: {} });
    h.core.pushEvent('s1', { type: 'tool_execution_end', toolCallId: 'tc-a', result: { content: [], isError: false } }); // A 先收口——X 仍在推进度
    h.frames.length = 0;
    h.clock.now += 3_000;
    h.core.pushEvent('s1', { type: 'tool_execution_update', toolCallId: 'tc-x', update: { done: 1 } }); // t+3_000 立阶段
    h.clock.now += 5_000;
    h.frames.length = 0; // 清事件帧账——只观测心跳
    h.core.heartbeatTick();
    // 修前红锚：修前 update 无 case 落 default——stage=null 谎报「无阶段」；修后名回查
    // start 台账（tc-x → X）、起点 = 首见进度时刻（下界——start 真起点已随 end(tc-a) 清阶段丢失）
    expect(h.frames[0]).toMatchObject({
      kind: 'heartbeat',
      runState: 'running',
      stage: { type: 'tool', name: 'X', stageElapsedMs: 5_000 },
      elapsedMs: 8_000,
    });
  });

  it('迟到入订于工具执行中途：进度流自证阶段——名台账缺席以 toolCallId 兜底（修前红——修前 running=true 但 stage=null）', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' }); // 中途入订（start 未被观察）
    h.frames.length = 0;
    h.core.pushEvent('s1', { type: 'tool_execution_update', toolCallId: 'tc-x', update: { done: 2 } }); // t=1_000_000
    h.clock.now += 5_000;
    h.frames.length = 0; // 清事件帧账——只观测心跳
    h.core.heartbeatTick();
    // 修前红锚：修前六型自证命中 running 但 update 无 case——stage=null；修后以
    // toolCallId 兜底名（名真源 start 未被本订阅观察——诚实标识符优于「无阶段」谎报）
    expect(h.frames[0]).toMatchObject({
      kind: 'heartbeat',
      runState: 'running',
      stage: { type: 'tool', name: 'tc-x', stageElapsedMs: 5_000 },
      elapsedMs: 5_000,
    });
  });

  it('同阶段进度保账：start 已立阶段后进度帧不重置起点（护栏——stageElapsedMs 不因进度帧归零谎报短耗时）', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' });
    h.core.pushEvent('s1', { type: 'agent_start' });
    h.core.pushEvent('s1', { type: 'tool_execution_start', toolCallId: 'tc-1', name: 'write', arguments: {} }); // t=1_000_000 立阶段
    h.frames.length = 0;
    h.clock.now += 4_000;
    h.core.pushEvent('s1', { type: 'tool_execution_update', toolCallId: 'tc-1', update: { done: 1 } }); // 同阶段进度——起点保账
    h.clock.now += 5_000;
    h.frames.length = 0; // 清事件帧账——只观测心跳
    h.core.heartbeatTick();
    expect(h.frames[0]).toMatchObject({
      kind: 'heartbeat',
      stage: { type: 'tool', name: 'write', stageElapsedMs: 9_000 }, // 若重置起点则 5_000
    });
  });
});

describe('unsubscribe 订阅退订（批 13e-2 HTTP 传输位——流撤即退）', () => {
  it('退订后：pushEvent 剥、心跳不拍、isSubscribed false；admit 账不动', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' });
    h.frames.length = 0;
    expect(h.core.isSubscribed('s1')).toBe(true);
    h.core.unsubscribe('s1');
    expect(h.core.isSubscribed('s1')).toBe(false);
    h.core.pushEvent('s1', { type: 'agent_start' }); // 无订阅即弃
    h.clock.now += 10_000;
    h.core.heartbeatTick(); // 无 live 订阅不拍
    expect(h.frames).toEqual([]);
    // admit 连接级账不随退订清：同 messageId 重发仍 duplicate 快速档
    h.core.handleRequest({ verb: 'prompt', messageId: 'm1', content: '问', sessionId: 's1' });
    h.frames.length = 0;
    h.core.handleRequest({ verb: 'prompt', messageId: 'm1', content: '问', sessionId: 's1' });
    expect(h.frames.at(-1)).toMatchObject({ kind: 'ack', duplicate: true });
  });

  it('退订幂等；同会话再 hello 即重挂新订阅态（直播恢复）', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1', after: -1 });
    h.core.unsubscribe('s1');
    h.core.unsubscribe('s1'); // 幂等
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1', after: -1 }); // 重挂
    expect(h.core.isSubscribed('s1')).toBe(true);
    h.frames.length = 0;
    h.core.pushEvent('s1', { type: 'agent_start' });
    expect(h.frames.at(-1)).toMatchObject({ kind: 'event', sessionId: 's1' });
  });

  it('退订不触发 onSubscribed（受理钩只在挂订阅位发）', () => {
    const h = createHarness();
    seedS1(h);
    h.core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's1' });
    h.calls.subscribed.length = 0;
    h.core.unsubscribe('s1');
    expect(h.calls.subscribed).toEqual([]);
  });
});

describe('hello 能力公告位（B2——03 §10.6）', () => {
  /** 造带 capabilitiesOf 桩的核（其余 deps 桩复用 createHarness 的会话宇宙不可行——独立小桩） */
  function capabilitiesHarness(capabilitiesOf: (() => SdkCapabilities) | undefined): {
    core: SdkWireCore;
    frames: SdkWireFrame[];
  } {
    const frames: SdkWireFrame[] = [];
    const core = new SdkWireCore({
      sink: {
        write: (frame) => {
          frames.push(frame);
          return true;
        },
      },
      submitPrompt: () => ({ sessionId: 's-x' }),
      lookupDedupeKey: () => undefined,
      interruptSession: () => undefined,
      queryEntries: () => ({ entries: [] }),
      listSessions: () => [],
      countSessions: () => 0,
      highWaterOf: () => 0,
      sessionStateOf: () => 'open',
      retryProbeOf: () => null,
      decideApproval: () => 'superseded',
      ...(capabilitiesOf !== undefined ? { capabilitiesOf } : {}),
    });
    return { core, frames };
  }

  it('seam 在场：连接级与订阅级 hello 均携 capabilities 快照（每 hello 携带——重连即重取）', () => {
    let calls = 0;
    const { core, frames } = capabilitiesHarness(() => {
      calls += 1;
      return { models: ['faux-run/m1'], tools: ['write', 'read'], features: ['acp', 'images'] };
    });
    core.handleRequest({ verb: 'hello', protocolVersion: 1 });
    core.handleRequest({ verb: 'hello', protocolVersion: 1, sessionId: 's-x' });
    const hellos = frames.filter((frame) => frame.kind === 'hello');
    expect(hellos).toHaveLength(2);
    for (const frame of hellos) {
      expect((frame as { capabilities?: SdkCapabilities }).capabilities).toEqual({
        models: ['faux-run/m1'],
        tools: ['write', 'read'],
        features: ['acp', 'images'],
      });
    }
    expect(calls).toBe(2); // 每 hello 现取（断线重连即重取的机制面）
  });

  it('seam 缺席：hello 帧不携位（旧形零漂移——C-4 加法不 bump 的落码面）', () => {
    const { core, frames } = capabilitiesHarness(undefined);
    core.handleRequest({ verb: 'hello', protocolVersion: 1 });
    const hello = frames[0] as { capabilities?: unknown };
    expect(hello.capabilities).toBeUndefined();
  });

  it('seam 异常：fail-open 帧不携位（公告是增强面非正确性面）', () => {
    const { core, frames } = capabilitiesHarness(() => {
      throw new Error('目录面暂不可用');
    });
    core.handleRequest({ verb: 'hello', protocolVersion: 1 });
    expect((frames[0] as { capabilities?: unknown }).capabilities).toBeUndefined();
  });
});

/* ---------------- 流增量投影（05 §3.5 第三腿；03 §10.6 2026-12-02 码面勘正批乙） ---------------- */

/** 助手累计快照 message_update 桩（块序即 content 下标——与活体层同形） */
function updateOf(...blocks: Array<Record<string, unknown>>): AgentEvent {
  return {
    type: 'message_update',
    role: 'assistant',
    partial: { role: 'assistant', content: blocks, usage: undefined, stopReason: 'stop', timestamp: 1 },
  } as unknown as AgentEvent;
}
const textBlock = (text: string): Record<string, unknown> => ({ type: 'text', text });
const thinkBlock = (thinking: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  type: 'thinking',
  thinking,
  ...extra,
});
/** 取 message_update 各文本块（text 或 thinking——拼接断言面；toolCall 等非文本块不入） */
function textsOf(event: AgentEvent): string[] {
  const blocks = (event as { partial: { content: Array<{ type?: string; text?: string; thinking?: string }> } }).partial
    .content;
  return blocks.filter((b) => b.type === 'text' || b.type === 'thinking').map((b) => b.text ?? b.thinking ?? '');
}
const eventsOf = (frames: SdkWireFrame[]): AgentEvent[] =>
  frames.filter((f) => f.kind === 'event').map((f) => (f as { event: AgentEvent }).event);
const messageEnd = (role: string): AgentEvent =>
  ({ type: 'message_end', message: { role, content: [], timestamp: 1 } }) as unknown as AgentEvent;

describe('流增量投影器（投影器级——剥快照转 delta；产出新对象不原地修改入参）', () => {
  it('两条渐增快照 → 只外推增量，拼接等于终文', () => {
    const project = createDeltaProjector();
    expect(textsOf(project(updateOf(textBlock('Hello wor'))))).toEqual(['Hello wor']);
    expect(textsOf(project(updateOf(textBlock('Hello world, thi'))))).toEqual(['ld, thi']);
    expect(textsOf(project(updateOf(textBlock('Hello world, this is it'))))).toEqual(['s is it']);
  });

  it('重复快照 → 零增量', () => {
    const project = createDeltaProjector();
    project(updateOf(textBlock('abc')));
    expect(textsOf(project(updateOf(textBlock('abc'))))).toEqual(['']);
  });

  it('非前缀延伸 / 尾裁剪 → 零增量静默、不重发；账移到新快照后延伸照常外推', () => {
    // openai-responses 腿收尾重赋整块（'Step 1\n\n' → 'Step 1'）：修前形若整块重发即再造重复前缀
    const project = createDeltaProjector();
    project(updateOf(textBlock('Step 1\n\nStep 2')));
    expect(textsOf(project(updateOf(textBlock('Step 1\n\n'))))).toEqual(['']); // 尾裁剪——静默
    expect(textsOf(project(updateOf(textBlock('Rewritten whole'))))).toEqual(['']); // 中段改写——静默
    expect(textsOf(project(updateOf(textBlock('Rewritten whole + tail'))))).toEqual([' + tail']); // 账已移到新快照
  });

  it('同下标换块型 → 视同新块全量外推（不因前缀比对被误吞）', () => {
    const project = createDeltaProjector();
    project(updateOf(thinkBlock('abc')));
    expect(textsOf(project(updateOf(textBlock('xyz'))))).toEqual(['xyz']);
  });

  it('跨消息清账：助手 message_start / message_end 与 agent 边界清；user / toolResult 的消息边界不清', () => {
    const project = createDeltaProjector();
    project(updateOf(textBlock('first')));
    project({ type: 'message_start', role: 'assistant' } as AgentEvent);
    expect(textsOf(project(updateOf(textBlock('second'))))).toEqual(['second']); // 新消息首块全量

    project(messageEnd('toolResult'));
    expect(textsOf(project(updateOf(textBlock('second!'))))).toEqual(['!']); // 非助手 end 不清账
    project(messageEnd('assistant'));
    expect(textsOf(project(updateOf(textBlock('third'))))).toEqual(['third']); // 助手 end 清账

    project({ type: 'agent_start' } as AgentEvent);
    expect(textsOf(project(updateOf(textBlock('fourth'))))).toEqual(['fourth']); // run 边界兜底
    project({ type: 'agent_end', status: 'completed' } as unknown as AgentEvent);
    expect(textsOf(project(updateOf(textBlock('fifth'))))).toEqual(['fifth']);
  });

  it('thinking 块增量保留签名位等非文本字段', () => {
    const project = createDeltaProjector();
    project(updateOf(thinkBlock('Let me', { thinkingSignature: 'sig-1' })));
    const out = project(updateOf(thinkBlock('Let me think', { thinkingSignature: 'sig-2' })));
    const block = (out as { partial: { content: Array<Record<string, unknown>> } }).partial.content[0]!;
    expect(block).toMatchObject({ type: 'thinking', thinking: ' think', thinkingSignature: 'sig-2' }); // 其余字段随新快照
  });

  it('多块逐块记账；toolCall 等非文本块原样（同一引用）', () => {
    const project = createDeltaProjector();
    const call = { type: 'toolCall', id: 'c1', name: 'read', arguments: {} };
    project(updateOf(thinkBlock('t1'), textBlock('a1'), call));
    const out = project(updateOf(thinkBlock('t1t2'), textBlock('a1a2'), call));
    expect(textsOf(out)).toEqual(['t2', 'a2']);
    expect((out as { partial: { content: unknown[] } }).partial.content[2]).toBe(call);
  });

  it('非数组 content / 非助手 message_update / 其它事件原样透传（同一引用）', () => {
    const project = createDeltaProjector();
    const legacy = {
      type: 'message_update',
      role: 'test/partial',
      partial: { role: 'test/partial', content: '' },
    } as AgentEvent;
    expect(project(legacy)).toBe(legacy);
    const userUpdate = {
      type: 'message_update',
      role: 'user',
      partial: { role: 'user', content: 'x' },
    } as unknown as AgentEvent;
    expect(project(userUpdate)).toBe(userUpdate);
    const other = { type: 'tool_execution_start', toolCallId: 'c', name: 'n', arguments: {} } as unknown as AgentEvent;
    expect(project(other)).toBe(other);
  });

  it('可变入参零原地修改：同一 partial 对象被累加器复用，每帧产出自己的新对象——首帧不交出原引用', () => {
    const project = createDeltaProjector();
    const block = textBlock('Hello');
    const partial = { role: 'assistant', content: [block], timestamp: 1 };
    const event = { type: 'message_update', role: 'assistant', partial } as unknown as AgentEvent;
    const first = project(event);
    expect(textsOf(first)).toEqual(['Hello']);
    expect(first).not.toBe(event); // 首帧全量也须是新对象——原引用会在背压入队期被累加器连带改写
    block.text = 'Hello world'; // 累加器原地扩写（pi-ai 形）
    expect(textsOf(first)).toEqual(['Hello']); // 已外推的首帧不受后续扩写影响
    const second = project(event);
    expect(textsOf(second)).toEqual([' world']);
    expect(second).not.toBe(event);
    expect(block.text).toBe('Hello world'); // 入参未被投影改写
    expect(partial.content[0]).toBe(block);
  });
});

describe('通道核级增量投影（pushEvent 按会话订阅态投影——迟到入订 / 退订再订 / noDelta 翻转 / 核内开关）', () => {
  const subscribe = (h: Harness, noDelta?: boolean): void => {
    h.core.handleRequest({
      verb: 'hello',
      protocolVersion: 1,
      sessionId: 's1',
      ...(noDelta !== undefined ? { noDelta } : {}),
    });
  };

  it('两条渐增快照经核外推即增量（修前原样透传累计快照）', () => {
    const h = createHarness();
    seedS1(h);
    subscribe(h);
    h.core.pushEvent('s1', updateOf(textBlock('Hello wor')));
    h.core.pushEvent('s1', updateOf(textBlock('Hello world')));
    expect(eventsOf(h.frames).map(textsOf)).toEqual([['Hello wor'], ['ld']]);
  });

  it('迟到入订（订阅晚于 message_start 与首帧）首帧 = 到此为止的全文', () => {
    const h = createHarness();
    seedS1(h);
    h.core.pushEvent('s1', { type: 'message_start', role: 'assistant' } as AgentEvent); // 未订阅——丢
    subscribe(h);
    h.core.pushEvent('s1', updateOf(textBlock('Hello wor')));
    h.core.pushEvent('s1', updateOf(textBlock('Hello world')));
    expect(eventsOf(h.frames).map(textsOf)).toEqual([['Hello wor'], ['ld']]);
  });

  it('退订再订首帧 = 全量（旧订阅账不滞留）', () => {
    const h = createHarness();
    seedS1(h);
    subscribe(h);
    h.core.pushEvent('s1', updateOf(textBlock('Hello wor')));
    h.core.unsubscribe('s1');
    subscribe(h);
    h.core.pushEvent('s1', updateOf(textBlock('Hello world')));
    expect(eventsOf(h.frames).map(textsOf)).toEqual([['Hello wor'], ['Hello world']]);
  });

  it('noDelta 期间不投影不记账；翻回 delta 后首帧 = 到此为止的全文', () => {
    const h = createHarness();
    seedS1(h);
    subscribe(h, true);
    h.core.pushEvent('s1', updateOf(textBlock('Hello wor')));
    expect(eventsOf(h.frames)).toEqual([]);
    subscribe(h, false); // 并集开闸
    h.core.pushEvent('s1', updateOf(textBlock('Hello world')));
    h.core.pushEvent('s1', updateOf(textBlock('Hello world!')));
    expect(eventsOf(h.frames).map(textsOf)).toEqual([['Hello world'], ['!']]);
  });

  it('空增量帧照发并刷新静默账（重复快照不致心跳误拍）', () => {
    const h = createHarness();
    seedS1(h);
    subscribe(h);
    h.core.pushEvent('s1', updateOf(textBlock('same')));
    h.clock.now += 4_000;
    h.core.pushEvent('s1', updateOf(textBlock('same'))); // 零增量
    expect(eventsOf(h.frames).map(textsOf)).toEqual([['same'], ['']]);
    h.clock.now += 4_000;
    h.core.heartbeatTick(); // 距最近一帧 4s < 5s 阈——静默账被空增量帧刷新
    expect(h.frames.filter((f) => f.kind === 'heartbeat')).toEqual([]);
  });

  it('setSubscriptionNoDelta：false → true → false 翻回 delta 即清账（翻回后首帧 = 到此为止的全文）；无 live 订阅即无动作', () => {
    const h = createHarness();
    seedS1(h);
    subscribe(h);
    h.core.pushEvent('s1', updateOf(textBlock('Hello wor'))); // 账推进到「Hello wor」
    h.core.setSubscriptionNoDelta('s1', true);
    h.core.pushEvent('s1', updateOf(textBlock('Hello world, thi'))); // 退订期不外推
    h.core.setSubscriptionNoDelta('s1', false); // 翻回——须清账，否则下一帧只吐「ld, thi」
    h.core.pushEvent('s1', updateOf(textBlock('Hello world, thi')));
    expect(eventsOf(h.frames).map(textsOf)).toEqual([['Hello wor'], ['Hello world, thi']]);
    h.core.setSubscriptionNoDelta('s-none', true); // 不抛
  });

  it('背压入队不沾活体别名：sink 不可写期入队的三帧在原地扩写后 drain，拼接仍等于终文（修前首帧交出原引用——队内旧帧被连带改写成后续全文）', () => {
    const h = createHarness({ sinkWritable: false });
    seedS1(h);
    subscribe(h);
    const block = textBlock(''); // pi-ai text_start 形：空块起步，随后原地扩写
    const partial = { role: 'assistant', content: [block], timestamp: 1 };
    const event = { type: 'message_update', role: 'assistant', partial } as unknown as AgentEvent;
    h.core.pushEvent('s1', event); // ''——入队
    block.text = 'Hello';
    h.core.pushEvent('s1', event); // 'Hello'——入队
    block.text = 'Hello world';
    h.core.pushEvent('s1', event); // ' world'——入队
    h.setSinkWritable(true);
    h.core.drain();
    expect(eventsOf(h.frames).map(textsOf)).toEqual([[''], ['Hello'], [' world']]);
    expect(eventsOf(h.frames).map(textsOf).flat().join('')).toBe('Hello world');
  });

  it('关核内投影（projectDelta: false——一核多流的 HTTP 面）→ 原样透传累计快照（同一引用）', () => {
    const h = createHarness({ projectDelta: false });
    seedS1(h);
    subscribe(h);
    const snapshot = updateOf(textBlock('Hello world'));
    h.core.pushEvent('s1', snapshot);
    h.core.pushEvent('s1', snapshot);
    expect(eventsOf(h.frames)).toEqual([snapshot, snapshot]);
  });
});
