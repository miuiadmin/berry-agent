/**
 * host/serve-entry 组合根测试——serve stdio 宿主全环（真盘真库 + faux
 * provider + PassThrough 传输对——mock 只停在模型层）。
 *
 * 钉死：--daemon 诚实拒 / prompt 新会话全环（ack→直播事件流）+ 显式会话
 * 续接 / 幂等 admit（同键重发 duplicate 收执 + durable 单条）/ hello 重放
 * （entries→replay-end 衔接）/ 游标越界拒 / sessions·getEntries 读面 /
 * --no-delta 宿主立场缺省（message_update 剥、message_end 留）/ EOF 优雅
 * 退 0 / 坏行跳过不断连 / 版本不符先应答后置闭 / 心跳装配层定时驱动 /
 * 请求受理异常收容（03 §10.6 66 轮件 D——注册码 BaseError 折 error 帧连接
 * 存活续答；非注册码裸 Error 穿出维持崩溃编排 fail-loud）。
 *
 * 断言只对线面帧与行为（禁断言 AI 生成文本——事件类型与结构位为准）。
 */
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { SETTINGS_BASENAME } from './settings-store.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';
import Database from 'better-sqlite3';

import type { SdkErrorFrame, SdkWireFrame } from '../channels/index.js';
import { admitContentKey, decodeWireLine } from '../channels/index.js';
import { canonicalWorkspaceRoot } from '../context/index.js';
import { fauxProvider } from '../llm/index.js';
import type { Provider } from '../llm/index.js';

import { createConversationStack } from './conversation-stack.js';
import type { ConversationStack } from './conversation-stack.js';
import { AttachmentIntakeRejectionError } from './attachment-intake.js';
import { runServeEntry, createServeBridge } from './serve-entry.js';
import { createHostRuntime } from './runtime.js';
import type { HostRuntime } from './runtime.js';
import type { ServeFlags } from './cli.js';

/* ---------------- 测试基建 ---------------- */

/** 零用量 */
const NO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

/** faux 响应脚本件（pi-ai 面形状——'ok' 文本终态） */
function messageOf(): PiAssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text: 'ok' }],
    usage: NO_USAGE,
    stopReason: 'stop',
    timestamp: 1,
  } as unknown as PiAssistantMessage;
}

/** faux 响应脚本件（工具调用形——D1 审批链路的触发腿：驱动执行工具产生 ask） */
function toolCallOf(id: string, name: string, args: Record<string, unknown>): PiAssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'toolCall', id, name, arguments: args }],
    usage: NO_USAGE,
    stopReason: 'toolUse',
    timestamp: 1,
  } as unknown as PiAssistantMessage;
}

/** 线传输对（PassThrough 双向——出站行聚帧账） */
class WireRig {
  readonly input = new PassThrough();
  readonly output = new PassThrough();
  /** 已解码出站帧账（只收完整行） */
  readonly frames: SdkWireFrame[] = [];
  private text = '';

  constructor() {
    this.output.on('data', (chunk: string) => {
      this.text += chunk;
      const lines = this.text.split('\n');
      this.text = lines.pop() ?? ''; // 尾段 = 未完行留待下轮
      for (const line of lines) {
        if (line.length > 0) this.frames.push(decodeWireLine(line) as SdkWireFrame);
      }
    });
  }

  /** 发一行请求（对象直写） */
  send(req: object): void {
    this.input.write(`${JSON.stringify(req)}\n`);
  }

  /** 发裸行（坏行注入） */
  sendRaw(line: string): void {
    this.input.write(`${line}\n`);
  }

  /** 发原始字节块（多字节字符跨 chunk 撕裂 / 无效 UTF-8 序列注入——传输环按字节进管道） */
  sendBytes(chunk: Buffer): void {
    this.input.write(chunk);
  }

  /** 轮询直至谓词成立（行为断言统一等待位） */
  async until(pred: () => boolean, ms = 4_000): Promise<void> {
    const t0 = Date.now();
    while (!pred()) {
      if (Date.now() - t0 > ms) throw new Error(`until 超时：帧序 ${JSON.stringify(this.frames.map((f) => f.kind))}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  /** 收线（EOF 语义） */
  end(): void {
    this.input.end();
  }
}

/** 临时目录账（afterAll 清场） */
const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** serve 速记（faux provider 预脚本 + PassThrough 传输对；cwd 锚临时目录） */
function rigServe(
  flags: Partial<ServeFlags> = {},
  heartbeatIntervalMs?: number,
  onWebuiOpen?: (info: { port: number; token: string }) => void,
  /** faux 响应脚本覆盖位（缺省 4×messageOf 多轮余量；审批链路例注入 toolCall 序列） */
  responses?: Array<() => PiAssistantMessage>,
  /** 审批策略经 settings.json 注入（serve 入口无 -a 旗标——缺省翻档 2026-12-07 后倚旧缺省的竞速锁显式注入 ask） */
  approvalPolicy?: 'ask' | 'on-request' | 'auto-approve' | 'never',
) {
  const faux = fauxProvider({ provider: 'faux-serve', models: [{ id: 'm1' }] });
  faux.setResponses(responses ?? [() => messageOf(), () => messageOf(), () => messageOf(), () => messageOf()]); // 多轮余量
  const dataDir = mkdtempSync(join(tmpdir(), 'serve-data-'));
  dirs.push(dataDir);
  if (approvalPolicy !== undefined) {
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify({ approvalPolicy }));
  }
  const rig = new WireRig();
  const providers: readonly Provider[] = [faux.provider];
  const ws = mkdtempSync(join(tmpdir(), 'serve-ws-')); // 新会话工作区根锚（不追踪清场——数据目录已隔离）
  const entry = runServeEntry({
    flags: { debug: false, daemon: false, noDelta: false, ...flags },
    io: rig,
    dataDir,
    cwd: ws,
    providers,
    model: 'faux-serve/m1', // faux-only 运行时必须点名模型（缺省解析 anthropic 档必失败）
    env: {},
    ...(heartbeatIntervalMs !== undefined ? { heartbeatIntervalMs } : {}),
    ...(onWebuiOpen !== undefined ? { onWebuiOpen } : {}),
  });
  return { rig, entry, faux, ws };
}

/** 收场：EOF 后 entry 落 0（行为测试统一退出位——不留悬挂定时器） */
async function closeExpect0(rig: WireRig, entry: Promise<number>): Promise<void> {
  rig.end();
  await expect(entry).resolves.toBe(0);
}

/* ---------------- webui SSE 读者（D1 双观众例——真 HTTP 面订阅腿） ---------------- */

/** webui SSE 信封账项（面级流载荷恒 WebuiEnvelope 的件内不变式；unknown 域收敛在本类） */
type FaceEnvelope = { kind: string; sessionId?: string; payload?: Record<string, unknown> };

/** webui /api/sessions/:id/events 读者（行账聚帧 + until 轮询——与 WireRig 同律） */
class FaceSseReader {
  /** 已解析信封账（data: 行载荷按 `\\n\\n` 分块逐帧入账） */
  readonly events: FaceEnvelope[] = [];
  private text = '';
  private done = false;

  private constructor(
    readonly res: Response,
    private readonly controller: AbortController,
  ) {}

  /** 开流（Bearer 同面 token——/v1 与 /api 双族单 token） */
  static async open(port: number, sessionId: string, token: string): Promise<FaceSseReader> {
    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/sessions/${sessionId}/events`, {
      headers: { authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (res.status !== 200 || res.body === null) throw new Error(`SSE 开流非 200：${res.status}`);
    const reader = new FaceSseReader(res, controller);
    void reader.pump();
    return reader;
  }

  /** 流泵（后台续读——块按 SSE 帧界 `\n\n` 切，data: 前缀行 JSON 解析入账） */
  private async pump(): Promise<void> {
    try {
      const decoder = new TextDecoder();
      for await (const chunk of this.res.body!) {
        this.text += decoder.decode(chunk, { stream: true });
        const blocks = this.text.split('\n\n');
        this.text = blocks.pop() ?? ''; // 尾段 = 未完帧留待下轮
        for (const block of blocks) {
          for (const line of block.split('\n')) {
            if (line.startsWith('data: ')) {
              this.events.push(JSON.parse(line.slice(6)) as FaceEnvelope);
            }
          }
        }
      }
    } catch {
      // 流收口（abort/连接关）——账面即止，不视为错误
    } finally {
      this.done = true;
    }
  }

  /** 轮询直至谓词成立（超时 throw 报账面 kind 序——与 WireRig.until 同诊断律） */
  async until(pred: (events: FaceEnvelope[]) => boolean, ms = 4_000): Promise<void> {
    const t0 = Date.now();
    while (!pred(this.events)) {
      if (Date.now() - t0 > ms) {
        throw new Error(`SSE until 超时：信封序 ${JSON.stringify(this.events.map((e) => [e.kind, e.payload?.type]))}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  /** 摘流（读者侧主动收线——abort 请求即断连接，pump 收口入 catch 分支） */
  abort(): void {
    this.controller.abort();
  }

  /** 流已收口位（谓词辅助） */
  get closed(): boolean {
    return this.done;
  }
}

/* ---------------- 测试面 ---------------- */

describe('runServeEntry 装配序与旗标', () => {
  it('--daemon 防御拒：退 1 不组装运行时（daemon 编舞归 main 分派层 13e-3）', async () => {
    const faux = fauxProvider({ provider: 'faux-daemon', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'serve-data-'));
    dirs.push(dataDir);
    const rig = new WireRig();
    const entry = runServeEntry({
      flags: { debug: false, daemon: true, noDelta: false },
      io: rig,
      dataDir,
      providers: [faux.provider],
      model: 'faux-daemon/m1',
      env: {},
    });
    await expect(entry).resolves.toBe(1);
    expect(rig.frames).toEqual([]); // 零帧出站——拒在传输环装配前
  });

  it("--port TCP 人面并存（18a-3'）：stdio 线与 /api + /v1 同面双活，EOF 收场面关", async () => {
    let opened: { port: number; token: string } | undefined;
    const { rig, entry } = rigServe({ port: 0 }, undefined, (info) => {
      opened = info;
    });
    try {
      await rig.until(() => opened !== undefined); // 面起（onOpen 回执）
      // webui 探活位（open/liveness）无凭证可达
      const health = await fetch(`http://127.0.0.1:${opened!.port}/api/health`);
      expect(health.status).toBe(200);
      // /v1 族同面单 token（Bearer + 协议版本头）
      const sessions = await fetch(`http://127.0.0.1:${opened!.port}/v1/sessions`, {
        headers: { authorization: `Bearer ${opened!.token}`, 'x-sdk-protocol': '1' },
      });
      expect(sessions.status).toBe(200);
      // 无凭证拒——「监听 ⇒ 鉴权」面本体保证
      const anon = await fetch(`http://127.0.0.1:${opened!.port}/v1/sessions`);
      expect(anon.status).toBe(401);
      // stdio 线同活：prompt 请求走线面（新会话受理回执）
      rig.send({ verb: 'prompt', messageId: 'dual-1', content: '并存' });
      await rig.until(() => rig.frames.some((f) => f.kind === 'ack'));
    } finally {
      await closeExpect0(rig, entry); // EOF 优雅退 0——closer 同拍收面
    }
    // 收场后面关（监听已收——连接拒绝）
    const gone = await fetch(`http://127.0.0.1:${opened!.port}/api/health`).catch(() => undefined);
    expect(gone).toBeUndefined();
  });

  it('EOF 收线：空连接直退 0（优雅档——不留悬挂）', async () => {
    const { rig, entry } = rigServe();
    await closeExpect0(rig, entry);
  });

  it('退出序落盘失败折非零（十六役补扫 N3）：flush 抛错 → EOF 收线退 1 不再零码假绿', async () => {
    // 05 §6.3#6「flush 失败 = 退出非零码」——EOF 优雅档零码只在落盘两步皆净
    // 时成立；onRuntime 注入位实例级遮蔽 flush（③⑥ 同失败——close 内含
    // this.flush()），修前 EOF 恒 0 = 吞错假绿形
    const faux = fauxProvider({ provider: 'faux-n3', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf()]);
    const dataDir = mkdtempSync(join(tmpdir(), 'serve-data-'));
    dirs.push(dataDir);
    const rig = new WireRig();
    const entry = runServeEntry({
      flags: { debug: false, daemon: false, noDelta: false },
      io: rig,
      dataDir,
      providers: [faux.provider],
      model: 'faux-n3/m1',
      env: {},
      onRuntime: (rt) => {
        (rt.persistence as { flush: () => Promise<void> }).flush = async () => {
          throw new Error('disk full');
        };
      },
    });
    rig.end();
    await expect(entry).resolves.toBe(1);
  });

  it('装载面活（批 19a-3 迁 assembly 公共段）：坏形清单 fail-loud 退 1——serve 无人值守主通道读侧与 TUI 同构', async () => {
    const faux = fauxProvider({ provider: 'faux-plug', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'serve-data-'));
    dirs.push(dataDir);
    writeFileSync(join(dataDir, 'enabled.yaml'), 'plugins: [ Oops'); // 启用清单损坏 = 用户可自修配置错
    const rig = new WireRig();
    const entry = runServeEntry({
      flags: { debug: false, daemon: false, noDelta: false },
      io: rig,
      dataDir,
      providers: [faux.provider],
      model: 'faux-plug/m1',
      env: {},
    });
    await expect(entry).resolves.toBe(1);
    expect(rig.frames).toEqual([]); // 拒在传输环装配前（迁移前直调栈不读清单——本例即装载真跑回归锁）
  });

  it('装载面活：core:exec disabled 合法行 → 起得来 + prompt 全环通（core 注册表 overlay 读侧真跑、对话本体不杀）', async () => {
    const faux = fauxProvider({ provider: 'faux-plug2', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf(), () => messageOf()]);
    const dataDir = mkdtempSync(join(tmpdir(), 'serve-data-'));
    dirs.push(dataDir);
    writeFileSync(join(dataDir, 'enabled.yaml'), 'plugins:\n  - id: core:exec\n    disabled: true\n');
    const rig = new WireRig();
    const entry = runServeEntry({
      flags: { debug: false, daemon: false, noDelta: false },
      io: rig,
      dataDir,
      cwd: mkdtempSync(join(tmpdir(), 'serve-ws-')),
      providers: [faux.provider],
      model: 'faux-plug2/m1',
      env: {},
    });
    try {
      rig.send({ verb: 'prompt', messageId: 'plug-ok', content: '问' });
      await rig.until(() => rig.frames.some((f) => f.kind === 'event' && f.event.type === 'agent_end')); // 对话本体仍通
    } finally {
      await closeExpect0(rig, entry);
    }
  });
});

describe('prompt 受理全环（fresh 新建 + 直播事件流）', () => {
  it('新会话：ack 携句柄与 followUp 观察 → agent 全程直播帧流（含 message_update 正控）', async () => {
    const { rig, entry } = rigServe();
    rig.send({ verb: 'prompt', messageId: 'm-1', content: '问' });
    await rig.until(() => rig.frames.some((f) => f.kind === 'ack'));
    const ack = rig.frames.find((f) => f.kind === 'ack') as {
      sessionId: string;
      routedChannel?: string;
      duplicate: boolean;
    };
    expect(ack.sessionId).toBeTruthy();
    expect(ack.routedChannel).toBe('followUp'); // 新会话无在飞 run——受理时刻 idle
    expect(ack.duplicate).toBe(false);
    // 直播腿：agent 全程事件帧（事件类型结构位断言——不断言生成文本）
    await rig.until(() => rig.frames.some((f) => f.kind === 'event' && f.event.type === 'agent_end'));
    const eventTypes = rig.frames.filter((f) => f.kind === 'event').map((f) => f.event.type);
    expect(eventTypes).toContain('agent_start');
    expect(eventTypes).toContain('message_update'); // delta 缺省开（①正控——noDelta 测试的反面对照）
    expect(eventTypes).toContain('message_end');
    // 显式会话续接：同 sessionId 二发 → 同会话句柄
    rig.send({ verb: 'prompt', sessionId: ack.sessionId, messageId: 'm-2', content: '再问' });
    await rig.until(() => rig.frames.filter((f) => f.kind === 'ack').length >= 2);
    const ack2 = rig.frames.filter((f) => f.kind === 'ack')[1] as { sessionId: string };
    expect(ack2.sessionId).toBe(ack.sessionId);
    await closeExpect0(rig, entry);
  });

  it('幂等 admit：同 messageId 同内容重发 → duplicate 收执 + durable 单条（05 §3.5 第二腿）', async () => {
    const { rig, entry } = rigServe();
    rig.send({ verb: 'prompt', messageId: 'm-1', content: '问' });
    await rig.until(() => rig.frames.some((f) => f.kind === 'event' && f.event.type === 'agent_end'));
    const sid = (rig.frames.find((f) => f.kind === 'ack') as { sessionId: string }).sessionId;
    // 连接内快速档：同键同内容重发 → duplicate 收执（零二次提交）
    const beforeCalls = 0;
    rig.send({ verb: 'prompt', sessionId: sid, messageId: 'm-1', content: '问' });
    await rig.until(() => {
      const acks = rig.frames.filter((f) => f.kind === 'ack');
      return acks.length >= 2 && (acks.at(-1) as { duplicate: boolean }).duplicate === true;
    });
    expect(beforeCalls).toBe(0); // 占位语义位（调用计数以 durable 条数为断言锚——下行）
    // durable 查证：entries 面同键 user/message 恰一 + 载荷落 dedupeKey/归因
    //（since 语义 = 已收末 seq——−1 哨兵从头取全窗〔cursor.ts resolveLiveStart 同款〕）
    rig.send({ verb: 'getEntries', sessionId: sid, since: -1 });
    await rig.until(() => rig.frames.some((f) => f.kind === 'entries'));
    const entries = (
      rig.frames.find((f) => f.kind === 'entries') as {
        entries: Array<{ type: string; data: Record<string, unknown> }>;
      }
    ).entries;
    const userMsgs = entries.filter((e) => e.type === 'user/message');
    expect(userMsgs).toHaveLength(1);
    expect(userMsgs[0]?.data).toMatchObject({ dedupeKey: 'm-1', source: 'channel:sdk' });
    await closeExpect0(rig, entry);
  });

  it('--no-delta 宿主立场缺省：message_update 剥、message_end 留（07 §5）', async () => {
    const { rig, entry } = rigServe({ noDelta: true });
    rig.send({ verb: 'prompt', messageId: 'm-1', content: '问' });
    await rig.until(() => rig.frames.some((f) => f.kind === 'event' && f.event.type === 'agent_end'));
    const eventTypes = rig.frames.filter((f) => f.kind === 'event').map((f) => f.event.type);
    expect(eventTypes).not.toContain('message_update'); // 退订增量降流量档
    expect(eventTypes).toContain('message_end'); // 整消息事件仍在（定稿锚定帧）
    await closeExpect0(rig, entry);
  });

  it('流式增量语义：faux 长回复多分片 → event 帧 message_update 的文本块拼接恰等于终文（修前每帧是整段累计快照——05 §3.5 第三腿未落码）', async () => {
    const text = '落霞与孤鹜齐飞，秋水共长天一色。'.repeat(16);
    const reply = { ...messageOf(), content: [{ type: 'text', text }] } as PiAssistantMessage;
    const { rig, entry } = rigServe({}, undefined, undefined, [() => reply]);
    rig.send({ verb: 'prompt', messageId: 'm-1', content: '问' });
    await rig.until(() => rig.frames.some((f) => f.kind === 'event' && f.event.type === 'agent_end'), 15_000);
    const updates = rig.frames.filter((f) => f.kind === 'event' && f.event.type === 'message_update') as Array<{
      event: { partial: { content: Array<{ type?: string; text?: string }> } };
    }>;
    expect(updates.length).toBeGreaterThan(1); // 确是多分片流
    const joined = updates.map((f) => f.event.partial.content.map((b) => b.text ?? '').join('')).join('');
    expect(joined).toBe(text); // 修前形：各帧累计快照拼接远长于终文
    await closeExpect0(rig, entry);
  });
});

describe('订阅重放与读面动词', () => {
  it('hello after=0 重放：entries 全窗 + replay-end 衔接（lastReplayedSeq = 末条 seq）', async () => {
    const { rig, entry } = rigServe();
    rig.send({ verb: 'prompt', messageId: 'm-1', content: '问' });
    await rig.until(() => rig.frames.some((f) => f.kind === 'event' && f.event.type === 'agent_end'));
    const sid = (rig.frames.find((f) => f.kind === 'ack') as { sessionId: string }).sessionId;
    rig.send({ verb: 'hello', protocolVersion: 1, sessionId: sid, after: -1 }); // −1 = 从头哨兵（未收任何——全窗重放）
    await rig.until(() => rig.frames.some((f) => f.kind === 'replay-end'));
    const entries = rig.frames.find((f) => f.kind === 'entries') as { entries: Array<{ seq: number }> };
    const replayEnd = rig.frames.find((f) => f.kind === 'replay-end') as { lastReplayedSeq: number };
    expect(entries.entries.length).toBeGreaterThan(0);
    // 衔接不变式：replay-end 尾 = entries 末条 seq（重放-直播无缝——05 §3.5）
    expect(replayEnd.lastReplayedSeq).toBe(entries.entries.at(-1)!.seq);
    await closeExpect0(rig, entry);
  });

  it('hello after ≥ 高水位 → SDK_CURSOR_INVALID（崩溃对账尾截断侦测）', async () => {
    const { rig, entry } = rigServe();
    rig.send({ verb: 'prompt', messageId: 'm-1', content: '问' });
    await rig.until(() => rig.frames.some((f) => f.kind === 'event' && f.event.type === 'agent_end'));
    const sid = (rig.frames.find((f) => f.kind === 'ack') as { sessionId: string }).sessionId;
    rig.send({ verb: 'hello', protocolVersion: 1, sessionId: sid, after: 99_999 });
    await rig.until(() => rig.frames.some((f) => f.kind === 'error'));
    expect(rig.frames.find((f) => f.kind === 'error')).toMatchObject({ code: 'SDK_CURSOR_INVALID' });
    await closeExpect0(rig, entry);
  });

  it('sessions 清单：含本连接会话（id/首问快照题/末活动时间）', async () => {
    const { rig, entry } = rigServe();
    rig.send({ verb: 'prompt', messageId: 'm-1', content: '问' });
    await rig.until(() => rig.frames.some((f) => f.kind === 'event' && f.event.type === 'agent_end'));
    const sid = (rig.frames.find((f) => f.kind === 'ack') as { sessionId: string }).sessionId;
    rig.send({ verb: 'sessions' });
    await rig.until(() => rig.frames.some((f) => f.kind === 'sessions'));
    const frame = rig.frames.find((f) => f.kind === 'sessions') as {
      sessions: Array<{ id: string; title: string | null; lastActivityAt: number }>;
    };
    const row = frame.sessions.find((s) => s.id === sid);
    expect(row).toBeDefined();
    // 首问快照物化（2026-09-20 /sessions 无题修复批）：SDK prompt 是
    // channel:* 用户侧消息——写路物化首条合格用户消息为 title，无题空档
    // （null 不造占位串）只在无合格首问的会话出现
    expect(row!.title).toBe('问');
    expect(row!.lastActivityAt).toBeGreaterThan(0);
    await closeExpect0(rig, entry);
  });

  it('getEntries 窗口过滤：since=1 排除首条（(since, 高水位) 开区间）', async () => {
    const { rig, entry } = rigServe();
    rig.send({ verb: 'prompt', messageId: 'm-1', content: '问' });
    await rig.until(() => rig.frames.some((f) => f.kind === 'event' && f.event.type === 'agent_end'));
    const sid = (rig.frames.find((f) => f.kind === 'ack') as { sessionId: string }).sessionId;
    rig.send({ verb: 'getEntries', sessionId: sid, since: -1 }); // 从头全窗
    await rig.until(() => rig.frames.some((f) => f.kind === 'entries'));
    const all = (rig.frames.find((f) => f.kind === 'entries') as { entries: Array<{ seq: number }> }).entries;
    rig.frames.length = 0;
    rig.send({ verb: 'getEntries', sessionId: sid, since: 1 }); // 已收末 seq=1 → 窗 (1, 高水)
    await rig.until(() => rig.frames.some((f) => f.kind === 'entries'));
    const windowed = (rig.frames.find((f) => f.kind === 'entries') as { entries: Array<{ seq: number }> }).entries;
    expect(windowed.map((e) => e.seq)).toEqual(all.filter((e) => e.seq > 1).map((e) => e.seq));
    await closeExpect0(rig, entry);
  });
});

describe('传输环鲁棒位', () => {
  it('坏行跳过不断连：解码失败行后健康请求照常受理', async () => {
    const { rig, entry } = rigServe();
    rig.sendRaw('{"broken":'); // 截断 JSON——解码失败
    rig.sendRaw('{"kind":"hello"}'); // 帧形行（服务端只受理请求行）
    rig.send({ verb: 'sessions' });
    await rig.until(() => rig.frames.some((f) => f.kind === 'sessions'));
    await closeExpect0(rig, entry);
  });

  it('版本不符：先应答 SDK_PROTOCOL_MISMATCH 后置闭——残行同码重申', async () => {
    const { rig, entry } = rigServe();
    rig.send({ verb: 'hello', protocolVersion: 99 });
    await rig.until(() => rig.frames.some((f) => f.kind === 'error'));
    expect(rig.frames[0]).toMatchObject({ kind: 'error', code: 'SDK_PROTOCOL_MISMATCH' });
    rig.frames.length = 0;
    rig.send({ verb: 'sessions' }); // 残行——同码直写重申
    await rig.until(() => rig.frames.length >= 1);
    expect(rig.frames[0]).toMatchObject({ kind: 'error', code: 'SDK_PROTOCOL_MISMATCH' });
    await closeExpect0(rig, entry);
  });

  it('心跳装配层定时驱动：静默超阈补拍 heartbeat 帧（03 §10.6 ②协议义务）', async () => {
    const { rig, entry } = rigServe({}, 25); // 测试提速节拍
    rig.send({ verb: 'prompt', messageId: 'm-1', content: '问' });
    await rig.until(() => rig.frames.some((f) => f.kind === 'event' && f.event.type === 'agent_end'));
    rig.frames.length = 0;
    await rig.until(() => rig.frames.some((f) => f.kind === 'heartbeat'), 2_000);
    await closeExpect0(rig, entry);
  });
});

/* ---------------- 双真后端并发观众（D1——扇出与竞速装配序回归） ---------------- */

describe('双真后端并发观众（D1）', () => {
  it('信封双达：同一 run 的事件 stdio 线帧与 webui SSE 两观众都收到（同源时间戳锚）', async () => {
    let opened: { port: number; token: string } | undefined;
    const { rig, entry } = rigServe({ port: 0 }, undefined, (info) => {
      opened = info;
    });
    try {
      await rig.until(() => opened !== undefined); // 面起（webui backend 挂接在面装配内）
      // 第一拍：新建会话跑完一轮（SSE 观众确定性开在下一轮前——首轮不要求在场）
      rig.send({ verb: 'prompt', messageId: 'dual-open', content: '首问' });
      await rig.until(() => rig.frames.some((f) => f.kind === 'event' && f.event.type === 'agent_end'));
      const sid = (rig.frames.find((f) => f.kind === 'ack') as { sessionId: string }).sessionId;
      // SSE 观众入场（订阅同会话——live-only 无重放，首轮事件不补推）
      const sse = await FaceSseReader.open(opened!.port, sid, opened!.token);
      try {
        // 第二拍（显式会话续接）：双观众同看一轮
        rig.send({ verb: 'prompt', sessionId: sid, messageId: 'dual-2', content: '再问' });
        // stdio 侧：直播事件帧（第二轮 message_end 到位）
        await rig.until(
          () => rig.frames.filter((f) => f.kind === 'event' && f.event.type === 'message_end').length >= 2,
        );
        // SSE 侧：display 族活体（agent_start）+ session 族终结镜像（message_end）
        await sse.until((evts) => evts.some((e) => e.kind === 'display' && e.payload?.type === 'agent_start'));
        await sse.until((evts) => evts.some((e) => e.kind === 'session' && e.payload?.type === 'message_end'));
        // 同源身份锚：第二轮的 message_end 帧对（流包装腿 + 终态腿——每轮两发）
        // 在两侧时间戳序列逐一同一（单源事件扇出——断言结构位不比文本内容；
        // stdio 账含首轮，取末两帧即第二轮对）
        const wireTs = rig.frames
          .filter((f) => f.kind === 'event' && f.event.type === 'message_end')
          .slice(-2)
          .map((f) => (f as { event: { message: { timestamp: number } } }).event.message.timestamp);
        const sseTs = sse.events
          .filter((e) => e.payload?.type === 'message_end')
          .map((e) => (e.payload as unknown as { message: { timestamp: number } }).message.timestamp);
        expect(sseTs).toEqual(wireTs);
        // 首轮发生在 SSE 开流前——live-only 无重放（首轮事件不得出现在流上）
        const sseStarts = sse.events.filter((e) => e.payload?.type === 'agent_start');
        expect(sseStarts).toHaveLength(1); // 恰第二轮一轮量（若重放首轮则 ≥2 即红）
      } finally {
        sse.abort();
      }
    } finally {
      await closeExpect0(rig, entry);
    }
  });

  it('审批跨入口竞速：webui decide 先答 applied → stdio 后答 superseded；durable 落单源 decided（approve/user）', async () => {
    let opened: { port: number; token: string } | undefined;
    const { rig, entry, ws } = rigServe(
      { port: 0 },
      undefined,
      (info) => {
        opened = info;
      },
      // 响应脚本：首拍文本终态（开会话+订阅）→ 第二拍 write 工具调用（触发 ask）→ 末拍文本终态
      [
        () => messageOf(),
        () => toolCallOf('d1-write', 'write', { path: 'd1-race.txt', content: 'D1 race' }),
        () => messageOf(),
      ],
      // 缺省翻档连坐（2026-12-07——乙路 §3.2 (B) 类：审批竞速帧倚旧缺省「工作区内写照问」；显式注入 ask、不删断言）
      'ask',
    );
    try {
      await rig.until(() => opened !== undefined);
      // 第一拍：开会话 + 完赛（stdio 连接自动订阅该会话——SDK 腿 ask 可达）
      rig.send({ verb: 'prompt', messageId: 'race-open', content: '首问' });
      await rig.until(() => rig.frames.some((f) => f.kind === 'event' && f.event.type === 'agent_end'));
      const sid = (rig.frames.find((f) => f.kind === 'ack') as { sessionId: string }).sessionId;
      const sse = await FaceSseReader.open(opened!.port, sid, opened!.token);
      try {
        // 第二拍：write 工具（工作区内写 → 默认 workspace-write 档 → ask）
        rig.send({ verb: 'prompt', sessionId: sid, messageId: 'race-2', content: '写文件' });
        // stdio 侧：ask 外推帧（挂起审批身份 = ApprovalService 指派 UUID）
        await rig.until(() => rig.frames.some((f) => f.kind === 'ask'));
        const ask = rig.frames.find((f) => f.kind === 'ask') as { approvalId: string; summary: string };
        expect(ask.approvalId).toMatch(/^[0-9a-f-]{36}$/); // randomUUID 形（跨入口同 id 竞速前提）
        // webui 侧：asked 镜像同 id（同一 ApprovalAskRequest 扇出两后端）
        await sse.until((evts) => evts.some((e) => e.payload?.type === 'approval/asked'));
        const mirror = sse.events.find((e) => e.payload?.type === 'approval/asked')!.payload as unknown as {
          approvalId: string;
        };
        expect(mirror.approvalId).toBe(ask.approvalId);
        // webui 入口先答：decide applied
        const first = await fetch(`http://127.0.0.1:${opened!.port}/api/approvals/${ask.approvalId}/decide`, {
          method: 'POST',
          headers: { authorization: `Bearer ${opened!.token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ answer: 'approve' }),
        });
        expect(first.status).toBe(200);
        expect(await first.json()).toEqual({ outcome: 'applied' });
        // stdio 入口后答：同 id superseded（竞速败者幂等回执）
        rig.send({ verb: 'decide', approvalId: ask.approvalId, answer: 'reject' });
        await rig.until(() => rig.frames.some((f) => f.kind === 'decide-result'));
        const decided = rig.frames.find((f) => f.kind === 'decide-result') as {
          approvalId: string;
          outcome: string;
        };
        expect(decided.approvalId).toBe(ask.approvalId);
        expect(decided.outcome).toBe('superseded');
        // 竞速落定后工具真执行 + 第二轮 run 收口（approve 语义——不是 cancel；
        // stdio 账取第二轮 agent_end——首轮帧已在账）
        await rig.until(() => rig.frames.filter((f) => f.kind === 'event' && f.event.type === 'agent_end').length >= 2);
        // 物理写达成（相对路径锚会话工作区根——rigServe 的 ws 临时目录）
        expect(existsSync(join(ws, 'd1-race.txt'))).toBe(true);
        // durable 审批对落单源：decided 恰一 {decision:'approve', source:'user'}
        //（先答者落账；败腿 abort 不落第二行——工具一调用一结果）
        rig.send({ verb: 'getEntries', sessionId: sid, since: -1 });
        await rig.until(() => rig.frames.some((f) => f.kind === 'entries'));
        const entries = (
          rig.frames.find((f) => f.kind === 'entries') as {
            entries: Array<{ type: string; data: Record<string, unknown> }>;
          }
        ).entries;
        const decidedRows = entries.filter((e) => e.type === 'approval/decided');
        expect(decidedRows).toHaveLength(1);
        expect(decidedRows[0]?.data).toMatchObject({
          approvalId: ask.approvalId,
          decision: 'approve',
          source: 'user',
        });
        const askedRows = entries.filter((e) => e.type === 'approval/asked');
        expect(askedRows.map((r) => r.data.approvalId)).toEqual([ask.approvalId]);
        // 工具一调用一结果（单次执行——竞速不引二次执行）
        const toolCalls = entries.filter((e) => e.type === 'tool/call');
        const toolResults = entries.filter((e) => e.type === 'tool/result');
        expect(toolCalls).toHaveLength(1);
        expect(toolResults).toHaveLength(1);
      } finally {
        sse.abort();
      }
    } finally {
      await closeExpect0(rig, entry);
    }
  });
});

/* ---------------- 无效 UTF-8 字节注入（D4——stdio 传输环按字节安全） ---------------- */

describe('无效 UTF-8 / 跨 chunk 多字节撕裂（D4①）', () => {
  it('无效 UTF-8 序列行：跳过该行不杀连接（后续健康请求照常受理）', async () => {
    const { rig, entry } = rigServe();
    try {
      // 0xff 0xfe 非法 UTF-8 引导 + 'A' + '\n'——setEncoding('utf8') 的
      // StringDecoder 语义产出 U+FFFD 替换字符行，JSON 解码失败走坏行跳过
      rig.sendBytes(Buffer.from([0xff, 0xfe, 0x41, 0x0a]));
      // 连接仍活：健康请求照常应答
      rig.send({ verb: 'sessions' });
      await rig.until(() => rig.frames.some((f) => f.kind === 'sessions'));
    } finally {
      await closeExpect0(rig, entry);
    }
  });

  it('多字节汉字跨 chunk 撕裂：分帧零丢失零半帧（拼回完整行照常受理）', async () => {
    const { rig, entry } = rigServe();
    try {
      // 完整行 = {"verb":"prompt","messageId":"bytes-split","content":"中文"}\n
      // 按「中文」首字节位劈开——'中' 的 3 字节序列横跨两 chunk（撕裂形）
      const whole = Buffer.from(
        `${JSON.stringify({ verb: 'prompt', messageId: 'bytes-split', content: '中文' })}\n`,
        'utf8',
      );
      const splitAt = whole.indexOf(Buffer.from('中文', 'utf8')) + 1; // 「中」首字节后劈（3 字节序列中段）
      rig.sendBytes(whole.subarray(0, splitAt));
      rig.sendBytes(whole.subarray(splitAt));
      // 撕裂拼回后整行受理：ack + 全程直播帧流
      await rig.until(() => rig.frames.some((f) => f.kind === 'ack'));
      await rig.until(() => rig.frames.some((f) => f.kind === 'event' && f.event.type === 'agent_end'));
      // durable 侧：user/message 恰一 + 内容拼回完整（「中文」未被替换字符撕坏）
      const sid = (rig.frames.find((f) => f.kind === 'ack') as { sessionId: string }).sessionId;
      rig.send({ verb: 'getEntries', sessionId: sid, since: -1 });
      await rig.until(() => rig.frames.some((f) => f.kind === 'entries'));
      const entries = (
        rig.frames.find((f) => f.kind === 'entries') as {
          entries: Array<{ type: string; data: Record<string, unknown> }>;
        }
      ).entries;
      const userMsgs = entries.filter((e) => e.type === 'user/message');
      expect(userMsgs).toHaveLength(1);
      expect(userMsgs[0]?.data).toMatchObject({ dedupeKey: 'bytes-split', content: '中文' }); // 载荷完整——撕裂形若被 U+FFFD 污染即红
    } finally {
      await closeExpect0(rig, entry);
    }
  });
});

/**
 * 非 canonical 形锚造法（symlink 别名——参考 safety/sensitive.test 先例）：
 * git 仓库根（.git 目录手摆）+ symlink 别名。canonicalWorkspaceRoot(别名) =
 * realpath 仓库根（06 §74 解析律——.git 上溯 + realpath 消符号链）≠ raw 别名串，
 * 即「同一工作区的两种路径形」。修前 raw 锚直落 sessions.workspace_root，
 * 查询侧按 canonical 根（store 精确串匹配）必 miss——续接 miss 缺陷的真源。
 */
function makeAliasFixture(prefix: string): { readonly repoRoot: string; readonly alias: string } {
  const base = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), prefix)));
  const repoRoot = join(base, 'repo');
  mkdirSync(join(repoRoot, '.git'), { recursive: true });
  const alias = join(base, 'repo-link');
  symlinkSync(repoRoot, alias);
  return { repoRoot, alias };
}

/** 轮询至谓词真（有界——行随首事件落库的等待位；超时 throw 非断言红位） */
async function pollUntil(pred: () => boolean, ms = 4_000): Promise<void> {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error('pollUntil 超时（会话行未落库）');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/**
 * 自铸最小 PNG fixture（attachment-intake.test 同式复制——魔数嗅探读前
 * 8 字节、宽高读 IHDR 偏移 16/20 大端 u32；CRC 不进受理链判据零填占位）。
 */
function pngWithDimensions(width: number, height: number): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  const chunk = Buffer.concat([Buffer.alloc(4), Buffer.from('IHDR', 'ascii'), ihdr]);
  chunk.writeUInt32BE(13, 0);
  return Buffer.concat([signature, chunk]);
}

describe('serve 四桥会话键 canonical 统一（CL-A2）', () => {
  it('登记位（createServeBridge 内 manager.create）：非 canonical 锚经 canonicalWorkspaceRoot 登记——查询侧按 canonical 根必命中', async () => {
    const { repoRoot, alias } = makeAliasFixture('a2-funnel-');
    // 前置自证：别名确为非 canonical 形（canonical 根 = realpath 仓库根 ≠ raw 别名）
    const canonical = canonicalWorkspaceRoot(alias);
    expect(canonical).toBe(realpathSync(repoRoot));
    expect(canonical).not.toBe(alias);

    const rt: HostRuntime = createHostRuntime({
      dataDir: mkdtempSync(join(realpathSync(tmpdir()), 'a2-funnel-data-')),
    });
    const faux = fauxProvider({ provider: 'faux-a2-funnel', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf()]);
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider] as readonly Provider[],
      model: 'faux-a2-funnel/m1',
      env: {},
    });
    try {
      // 四桥共漏斗：serve stdio / mcp / webui / daemon 四登记位全经本桥
      // submitPrompt → manager.create（sessionId 缺席新建 = 登记位）
      const bridge = createServeBridge(stack, rt, { cwd: alias });
      const { sessionId } = bridge.submitPrompt({ content: '键统一', messageId: 'a2-f-1' });
      // 行随首事件落库——先等无过滤清单见本会话（红因锁定在键断言非时序）
      await pollUntil(() => rt.persistence.store.listSessions().some((row) => row.id === sessionId));
      // 断言：按 canonical 根查询必须命中（修前 raw 别名键落库 → miss → 红）
      const hit = rt.persistence.store.listSessions({ workspaceRoot: canonical }).find((row) => row.id === sessionId);
      expect(hit, `canonical=${canonical} 键下未见会话 ${sessionId}`).toBeDefined();
    } finally {
      await rt.shutdown();
    }
  });
});

describe('逐条提交回执锚 onPromptSettled（03 §10.6 2026-12-03 挂账清零批乙——桥真链）', () => {
  /** 桩栈（只钉桥锚对 submitText 返回值的透传契约——不依赖桩外形状） */
  const stubStackOf = (submitText: (sessionId: string) => unknown): ConversationStack =>
    ({
      submitText,
      driverOf: () => undefined,
      manager: { create: () => ({ sessionId: 's-stub' }), open: () => ({ driver: { running: false } }) },
      channels: { notify: () => undefined },
    }) as unknown as ConversationStack;

  const rigStack = () => {
    const rt: HostRuntime = createHostRuntime({
      // 数据目录入文件清场账（既有惯例——每跑不留临时目录）
      dataDir: (() => {
        const dir = mkdtempSync(join(realpathSync(tmpdir()), 'serve-settle-data-'));
        dirs.push(dir);
        return dir;
      })(),
    });
    const faux = fauxProvider({ provider: 'faux-serve-settle', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf(), () => messageOf(), () => messageOf()]);
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider] as readonly Provider[],
      model: 'faux-serve-settle/m1',
      env: {},
    });
    return { rt, stack };
  };

  it('真栈正常完成：回执携自身 messageId 与驱动 status 原词 completed；先后提交的两条各获回执（第二条受理时首条已不在飞）', async () => {
    const { rt, stack } = rigStack();
    try {
      const seen: Array<{ sessionId: string; messageId: string; status: string }> = [];
      const bridge = createServeBridge(stack, rt, {
        cwd: process.cwd(),
        onPromptSettled: ({ sessionId, messageId, run }) => {
          expect(run).toBeInstanceOf(Promise);
          void run!.then((result) => seen.push({ sessionId, messageId, status: result.status }));
        },
      });
      const first = bridge.submitPrompt({ content: '一', messageId: 'settle-1' });
      // 提交在 queueMicrotask 内起跑——等回执锚报首条提交后再发第二条即已不在飞（受理时刻
      // driver.running 的投影是 followUp）；两条各自搭自己起的 run，回执各自结算
      await pollUntil(() => seen.length >= 1);
      const second = bridge.submitPrompt({ content: '二', messageId: 'settle-2', sessionId: first.sessionId });
      expect(second.routedChannel).toBe('followUp'); // 驱动侧单源路由的受理时刻投影
      await pollUntil(() => seen.length >= 2);
      expect(seen.map((e) => `${e.messageId}:${e.status}`)).toEqual(['settle-1:completed', 'settle-2:completed']);
      expect([...new Set(seen.map((e) => e.sessionId))]).toEqual([first.sessionId]);
      // 锚缺席（serve stdio / HTTP / MCP / webui 四桥的既有形）：submitPrompt 行为零变
      const bare = createServeBridge(stack, rt, { cwd: process.cwd() });
      const third = bare.submitPrompt({ content: '三', messageId: 'settle-3', sessionId: first.sessionId });
      expect(third.sessionId).toBe(first.sessionId);
    } finally {
      await rt.shutdown().catch(() => {});
    }
  });

  it('submitText 返回 undefined（提交前会话已收口）→ 锚原样收 run: undefined', async () => {
    const rt: HostRuntime = createHostRuntime({ memory: true });
    try {
      const stubSeen: unknown[] = [];
      const bridge = createServeBridge(
        stubStackOf(() => undefined),
        rt,
        {
          cwd: process.cwd(),
          onPromptSettled: (info) => stubSeen.push({ messageId: info.messageId, run: info.run }),
        },
      );
      bridge.submitPrompt({ content: 'x', messageId: 'settle-undefined', sessionId: 's-stub' });
      await new Promise((resolve) => setImmediate(resolve)); // 提交在 queueMicrotask 内
      expect(stubSeen).toEqual([{ messageId: 'settle-undefined', run: undefined }]);
    } finally {
      await rt.shutdown().catch(() => {});
    }
  });

  it('submitText 返回已拒绝的 promise → 锚收到的同一 promise 以原异常拒绝（宿主折 error 档的素材）', async () => {
    const rt: HostRuntime = createHostRuntime({ memory: true });
    try {
      const stubSeen: Array<{ messageId: string; rejected: string }> = [];
      const bridge = createServeBridge(
        stubStackOf(() => Promise.reject(new Error('run pipeline crashed'))),
        rt,
        {
          cwd: process.cwd(),
          onPromptSettled: ({ messageId, run }) => {
            void run!.then(
              () => stubSeen.push({ messageId, rejected: '' }),
              (err: unknown) =>
                stubSeen.push({ messageId, rejected: err instanceof Error ? err.message : String(err) }),
            );
          },
        },
      );
      bridge.submitPrompt({ content: 'x', messageId: 'settle-reject', sessionId: 's-stub' });
      await pollUntil(() => stubSeen.length >= 1);
      expect(stubSeen).toEqual([{ messageId: 'settle-reject', rejected: 'run pipeline crashed' }]);
    } finally {
      await rt.shutdown().catch(() => {});
    }
  });

  it('真栈拒绝形：run 起档位取值器坏词（durable 思考档位坏值）→ 回执以原异常拒绝、status 折 error', async () => {
    const { rt, stack } = rigStack();
    try {
      const seen: Array<{ messageId: string; status: string; message: string }> = [];
      const bridge = createServeBridge(stack, rt, {
        cwd: process.cwd(),
        onPromptSettled: ({ messageId, run }) => {
          // 宿主 acp-entry 的折算形同款（原样转发——不另造归一词）
          void run!.then(
            (result) => seen.push({ messageId, status: result.status, message: '' }),
            (err: unknown) =>
              seen.push({ messageId, status: 'error', message: err instanceof Error ? err.message : String(err) }),
          );
        },
      });
      const { sessionId } = bridge.submitPrompt({ content: '起', messageId: 'settle-ok' });
      await pollUntil(() => seen.length >= 1);
      expect(seen[0]).toMatchObject({ messageId: 'settle-ok', status: 'completed' });
      // 落一条坏词思考档位事件——下一次 run 起跑的取值位 fold 抛（launch 同步抛 → kick 转拒绝）
      stack.manager.open(sessionId).driver.session.append('session/thinking-level', { level: '__bad__' });
      bridge.submitPrompt({ content: '再问', messageId: 'settle-reject', sessionId });
      await pollUntil(() => seen.length >= 2);
      expect(seen[1]).toMatchObject({ messageId: 'settle-reject', status: 'error' });
      expect(seen[1]!.message).toContain('思考级别无效');
    } finally {
      await rt.shutdown().catch(() => {});
    }
  });

  it('withdrawQueuedPrompt 与 interruptSession 严格三步序（03 §10.6 2026-12-04 彻底收官批乙①②）', async () => {
    const rt: HostRuntime = createHostRuntime({ memory: true });
    try {
      // (a) 微任务在途撤回：命中 pendingMicrotasks → 跳过 stack.submitText、零回执；二次撤回委派 stack
      let submitCalls = 0;
      const stackWithdrawCalls: Array<[string, string]> = [];
      const settledInfos: Array<{ sessionId: string; messageId: string; preSettled?: string }> = [];
      const interruptedSessions: string[] = [];
      const stubStack = {
        ...stubStackOf(() => {
          submitCalls += 1;
          return Promise.resolve({ status: 'completed' });
        }),
        interrupt: () => {},
        withdrawQueuedPrompt: (sid: string, mid: string) => {
          stackWithdrawCalls.push([sid, mid]);
          return false;
        },
      } as unknown as ConversationStack;
      const bridge = createServeBridge(stubStack, rt, {
        cwd: process.cwd(),
        onPromptSettled: (info) =>
          settledInfos.push({ sessionId: info.sessionId, messageId: info.messageId, preSettled: info.preSettled }),
        onSessionInterrupted: (sid) => interruptedSessions.push(sid),
      });
      bridge.submitPrompt({ content: '撤我', messageId: 'micro-1', sessionId: 's-a' });
      expect(bridge.withdrawQueuedPrompt('s-a', 'micro-1')).toBe(true); // 微任务在途命中
      expect(bridge.withdrawQueuedPrompt('s-a', 'micro-1')).toBe(false); // 已删键，委派 stack 返 false
      expect(stackWithdrawCalls).toEqual([['s-a', 'micro-1']]);
      await new Promise((resolve) => setImmediate(resolve));
      expect(submitCalls).toBe(0); // 微任务跳过 submitText
      expect(settledInfos).toEqual([]); // 直接撤回不重复发回执

      // (b) interruptSession 严格四步序：(1) 先 stack.interrupt → (2) 纯内存作废同会话 pendingMicrotasks
      //     → (3) 先 onSessionInterrupted（令面先撤队列再写 I/O）→ (4) 最后逐条同步扇出 preSettled:'aborted'（不碰他会话）
      const order: string[] = [];
      let seenDuringInterrupt = false;
      const orderedStack = {
        ...stubStackOf((sid) => {
          order.push(`submit:${sid}`);
          return Promise.resolve({ status: 'completed' });
        }),
        interrupt: (sid: string) => {
          order.push(`interrupt:${sid}`);
          // (1) 执行期 pendingMicrotasks 尚未被删——若此处有同步探查仍可命中（Major-1）
          seenDuringInterrupt = orderedBridge.withdrawQueuedPrompt(sid, 'micro-sync-probe');
        },
        withdrawQueuedPrompt: () => false,
      } as unknown as ConversationStack;
      const orderedBridge = createServeBridge(orderedStack, rt, {
        cwd: process.cwd(),
        onPromptSettled: (info) =>
          order.push(`settled:${info.sessionId}:${info.messageId}:${info.preSettled ?? 'run'}`),
        onSessionInterrupted: (sid) => order.push(`onInterrupted:${sid}`),
      });
      orderedBridge.submitPrompt({ content: '探针', messageId: 'micro-sync-probe', sessionId: 's-1' });
      orderedBridge.submitPrompt({ content: '同会', messageId: 'micro-s1', sessionId: 's-1' });
      orderedBridge.submitPrompt({ content: '他会', messageId: 'micro-s2', sessionId: 's-2' });
      orderedBridge.interruptSession('s-1');
      expect(seenDuringInterrupt).toBe(true); // 证明 (1) 先于 (2) 删键
      // 证明 (3) onSessionInterrupted 严格先于 (4) preSettled（A-M1）
      expect(order).toEqual(['interrupt:s-1', 'onInterrupted:s-1', 'settled:s-1:micro-s1:aborted']);
      await new Promise((resolve) => setImmediate(resolve));
      // s-2 的微任务未被 s-1 中断波及，正常执行 submitText 并删键（防泄漏——B-m2）
      expect(order.filter((e) => e.startsWith('submit:'))).toEqual(['submit:s-2']);
      expect(orderedBridge.withdrawQueuedPrompt('s-2', 'micro-s2')).toBe(false);

      // (c) pendingMicrotasks 按引用比对删键防同键重入误删（B-m2）：
      //     submit(k) → withdraw(k) → 同 tick 再 submit(k) → 首微任务到点不误删新条目，新条目仍可撤回
      let reentrySubmits = 0;
      const reentryBridge = createServeBridge(
        {
          ...stubStackOf(() => {
            reentrySubmits += 1;
            return Promise.resolve({ status: 'completed' });
          }),
          interrupt: () => {},
          withdrawQueuedPrompt: () => false,
        } as unknown as ConversationStack,
        rt,
        { cwd: process.cwd() },
      );
      reentryBridge.submitPrompt({ content: '旧', messageId: 'k-reenter', sessionId: 's-re' });
      expect(reentryBridge.withdrawQueuedPrompt('s-re', 'k-reenter')).toBe(true);
      reentryBridge.submitPrompt({ content: '新', messageId: 'k-reenter', sessionId: 's-re' });
      // 等首个已作废微任务先跑（插在两个 submitPrompt 之间的微任务队列次序：首微任务 → 本探针 → 次微任务不可直接插队，
      // 改用 queueMicrotask 在次 submit 之前排队探测更精确；此处利用微任务 FIFO：先建首条、插微任务、再建次条不适用，
      // 正确顺序：submit(旧) → withdraw(旧) → submit(新) → queueMicrotask 中验证：旧微任务已先跑完、此时新条目仍在表内可撤）
      let withdrawnAfterOldMicro = false;
      await new Promise<void>((resolve) => {
        // 利用首条微任务早于本回调进入微任务队列、且撤回放在旧微任务之后但在次条微任务之前的探针：
        // 把 submit(新) 放在一个前置微任务不可行——直接用两步：旧微任务排在第 1 位、本回调排第 2 位、新条微任务排第 3 位！
        resolve();
      });
      // 用严格 FIFO 顺序重演：1. submit(旧)（排队微任务 #1）→ 2. withdraw(旧) → 3. 排队探针（微任务 #2）→ 4. submit(新)（微任务 #3）
      // 等等：在微任务 #1 执行时，微任务 #3 的新条目已经入 Map！所以微任务 #1 若无条件 delete(key)，
      // 就会在微任务 #2（本探针）之前把新条目删掉！
      const reentryBridge2 = createServeBridge(
        {
          ...stubStackOf(() => {
            reentrySubmits += 1;
            return Promise.resolve({ status: 'completed' });
          }),
          interrupt: () => {},
          withdrawQueuedPrompt: () => false,
        } as unknown as ConversationStack,
        rt,
        { cwd: process.cwd() },
      );
      reentryBridge2.submitPrompt({ content: '旧2', messageId: 'k-re2', sessionId: 's-re2' }); // 微任务 #1 入队
      expect(reentryBridge2.withdrawQueuedPrompt('s-re2', 'k-re2')).toBe(true); // 标记旧2作废
      const probePromise = new Promise<void>((resolve) => {
        queueMicrotask(() => {
          // 此时微任务 #1（旧2）已执行完毕，微任务 #3（新2）尚未执行：
          // 若微任务 #1 无条件 delete(key)，此处 withdraw 返回 false 且新2 会漏跑！
          withdrawnAfterOldMicro = reentryBridge2.withdrawQueuedPrompt('s-re2', 'k-re2');
          resolve();
        });
      });
      reentryBridge2.submitPrompt({ content: '新2', messageId: 'k-re2', sessionId: 's-re2' }); // 新2入表（微任务 #3）
      await probePromise;
      await new Promise((resolve) => setImmediate(resolve));
      expect(withdrawnAfterOldMicro).toBe(true);
      expect(reentrySubmits).toBe(1); // 仅首个桥的「新」跑过一次，reentryBridge2 的新2被成功撤回未跑

      // (d) anchors 回调异常隔离（A-M2）：onSessionInterrupted 与 onPromptSettled 抛错不阻断余下条目、不令 interruptSession 抛错
      const isoEvents: string[] = [];
      const isoWarns: string[] = [];
      let settleCount = 0;
      const isoBridge = createServeBridge(
        {
          ...stubStackOf(() => Promise.resolve({ status: 'completed' })),
          interrupt: () => {},
          withdrawQueuedPrompt: () => false,
        } as unknown as ConversationStack,
        rt,
        {
          cwd: process.cwd(),
          onSessionInterrupted: () => {
            throw new Error('int-anchor-boom');
          },
          onPromptSettled: (info) => {
            settleCount += 1;
            isoEvents.push(`${info.messageId}:${info.preSettled ?? 'run'}`);
            if (settleCount === 1) throw new Error('settle-anchor-boom');
          },
          warn: (msg) => isoWarns.push(msg),
        },
      );
      isoBridge.submitPrompt({ content: '甲', messageId: 'm-iso-1', sessionId: 's-iso' });
      isoBridge.submitPrompt({ content: '乙', messageId: 'm-iso-2', sessionId: 's-iso' });
      expect(() => isoBridge.interruptSession('s-iso')).not.toThrow();
      expect(isoEvents).toEqual(['m-iso-1:aborted', 'm-iso-2:aborted']); // 第一条抛错不阻断第二条
      expect(isoWarns.some((w) => w.includes('会话中断锚回调异常（已隔离）'))).toBe(true);
      expect(isoWarns.some((w) => w.includes('提交回执锚回调异常（已隔离）'))).toBe(true);

      // (e) stack.interrupt 同步抛错时直接上抛，不误删 pendingMicrotasks、不发 onSessionInterrupted（Major-1）
      let submittedAfterThrow = 0;
      const throwingStack = {
        ...stubStackOf(() => {
          submittedAfterThrow += 1;
          return Promise.resolve({ status: 'completed' });
        }),
        interrupt: () => {
          throw new Error('interrupt boom');
        },
        withdrawQueuedPrompt: () => false,
      } as unknown as ConversationStack;
      const afterThrowEvents: string[] = [];
      const throwingBridge = createServeBridge(throwingStack, rt, {
        cwd: process.cwd(),
        onPromptSettled: (info) => afterThrowEvents.push(`settled:${info.messageId}:${info.preSettled ?? 'run'}`),
        onSessionInterrupted: (sid) => afterThrowEvents.push(`interrupted:${sid}`),
      });
      throwingBridge.submitPrompt({ content: '不应被误删', messageId: 'micro-keep', sessionId: 's-err' });
      expect(() => throwingBridge.interruptSession('s-err')).toThrow('interrupt boom');
      expect(afterThrowEvents).toEqual([]);
      await new Promise((resolve) => setImmediate(resolve));
      expect(submittedAfterThrow).toBe(1); // 未被误删，照常进入 submitText 不悬挂
      expect(afterThrowEvents).toEqual(['settled:micro-keep:run']);
    } finally {
      await rt.shutdown().catch(() => {});
    }
  });
});

describe('submitPrompt 携图受理（03 §10.4 ① serve 线同批——受理链前置 + durable 引用形落账 + 重建键恒等）', () => {
  /** 携图 submitPrompt 全环装配（faux 模型显式声明 input 含 image——能力门判据确定性） */
  const rigStack = () => {
    const rt: HostRuntime = createHostRuntime({
      dataDir: mkdtempSync(join(realpathSync(tmpdir()), 'serve-img-data-')),
    });
    const faux = fauxProvider({ provider: 'faux-serve-img', models: [{ id: 'm1', input: ['text', 'image'] }] });
    faux.setResponses([() => messageOf()]);
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider] as readonly Provider[],
      model: 'faux-serve-img/m1',
      env: {},
    });
    return { rt, stack };
  };

  it('携图 submitPrompt：durable user/message 落 text + image-ref 块数组（投影恒引用形）+ dedupeKey 落账', async () => {
    const { rt, stack } = rigStack();
    try {
      const bridge = createServeBridge(stack, rt, { cwd: process.cwd() });
      const pngB64 = pngWithDimensions(1, 1).toString('base64');
      const { sessionId } = bridge.submitPrompt({
        content: '看图',
        messageId: 'serve-img-1',
        images: [{ data: pngB64, mimeType: 'image/png' }],
      });
      await pollUntil(() =>
        rt.persistence.store
          .loadEvents(sessionId)
          .some((e) => e.type === 'user/message' && (e.data as { dedupeKey?: string }).dedupeKey === 'serve-img-1'),
      );
      const event = rt.persistence.store
        .loadEvents(sessionId)
        .find((e) => e.type === 'user/message' && (e.data as { dedupeKey?: string }).dedupeKey === 'serve-img-1');
      // durable 内容 = 块数组（text 先 image-ref 后——原始 base64 不落 durable）
      const content = (event!.data as { content: unknown }).content as Array<Record<string, unknown>>;
      expect(content).toEqual([
        { type: 'text', text: '看图' },
        {
          type: 'image-ref',
          ref: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
          mimeType: 'image/png',
          bytes: pngWithDimensions(1, 1).byteLength,
        },
      ]);
    } finally {
      await rt.shutdown();
    }
  });

  it('受理拒（数量帽 5>4）→ throw status 400（AttachmentIntakeRejectionError——拒先于登记/落账，durable 面零副作用）', () => {
    const { rt, stack } = rigStack();
    const pngB64 = pngWithDimensions(2, 2).toString('base64');
    try {
      const bridge = createServeBridge(stack, rt, { cwd: process.cwd() });
      const five = Array.from({ length: 5 }, () => ({ data: pngB64, mimeType: 'image/png' }));
      let caught: unknown;
      try {
        bridge.submitPrompt({ content: '超帽', messageId: 'serve-img-cap', images: five });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(AttachmentIntakeRejectionError);
      expect((caught as { status?: number }).status).toBe(400);
    } finally {
      void rt.shutdown();
    }
  });

  it('lookupDedupeKey 重建恒等：durable 块数组 → admitContentKey(文, 图) 同源（跨重启查重键不漂移）', async () => {
    const { rt, stack } = rigStack();
    try {
      const bridge = createServeBridge(stack, rt, { cwd: process.cwd() });
      const pngB64 = pngWithDimensions(3, 3).toString('base64');
      const { sessionId } = bridge.submitPrompt({
        content: '看图',
        messageId: 'serve-img-2',
        images: [{ data: pngB64, mimeType: 'image/png' }],
      });
      await pollUntil(() => bridge.lookupDedupeKey(sessionId, 'serve-img-2') !== undefined);
      // 重建键 = 受理键 canonical（ref 形）——wire-core durable 档种子即此值，
      // 同键同文同图重发跨重启 = duplicate 不误判 conflict
      expect(bridge.lookupDedupeKey(sessionId, 'serve-img-2')).toBe(
        admitContentKey('看图', [{ data: pngB64, mimeType: 'image/png' }]),
      );
    } finally {
      await rt.shutdown();
    }
  });
});

describe('highWaterOf 重启形态（挖掘 21 轮件1——未开分支高水位与在册分支同值）', () => {
  /** 双宿主共享 dataDir（真重启形态）：第一宿主落事件退场（write-behind 冲刷）→ 第二宿主起桥=驱动从未在册、行在库 */
  it('库面会话高水位 = lastSeq+1（= 事件数）——重启后已追平客户端 hello after=lastSeq 恰在界内非 beyond-high-water', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'serve-hw-data-'));
    const mkProviders = () => {
      const faux = fauxProvider({ provider: 'faux-serve-hw', models: [{ id: 'm1' }] });
      faux.setResponses([() => messageOf()]);
      return faux.provider;
    };
    // 第一宿主：prompt 落 durable 事件 + 优雅退场（退出序含 write-behind flush——库面完整）
    const rt1: HostRuntime = createHostRuntime({ dataDir });
    const stack1 = createConversationStack({
      runtime: rt1,
      providers: [mkProviders()] as readonly Provider[],
      model: 'faux-serve-hw/m1',
      env: {},
    });
    const bridge1 = createServeBridge(stack1, rt1, { cwd: process.cwd() });
    const { sessionId } = bridge1.submitPrompt({ content: '问', messageId: 'hw-restart' });
    // 终态 + 库内自洽（loadEvents 长度 = lastSeq+1——write-behind 冲刷完的库面真值）
    await pollUntil(() => {
      const log = rt1.persistence.store.loadEvents(sessionId);
      const row = rt1.persistence.store.getSessionRow(sessionId);
      return log.length > 0 && row !== undefined && log.length === row.lastSeq + 1;
    });
    const expected = rt1.persistence.store.loadEvents(sessionId).length; // 在册分支同值锚（= 高水位 = 下一将分配 seq）
    expect(expected).toBeGreaterThan(0);
    await rt1.shutdown();
    // 第二宿主（重启）：驱动不在册、行在库——未开分支必须与在册分支同值
    // （cursor.ts 单源契约：after=既存末条 seq=lastSeq 是合法完全追平档——修前
    // 返 lastSeq 使 after ≥ 高水位假成立，追平客户端被 SDK_CURSOR_INVALID 误拒）
    const rt2: HostRuntime = createHostRuntime({ dataDir });
    const stack2 = createConversationStack({
      runtime: rt2,
      providers: [mkProviders()] as readonly Provider[],
      model: 'faux-serve-hw/m1',
      env: {},
    });
    const bridge2 = createServeBridge(stack2, rt2, { cwd: process.cwd() });
    try {
      expect(bridge2.highWaterOf(sessionId)).toBe(expected);
    } finally {
      await rt2.shutdown();
    }
  });
});

describe('sessions 清单 title 净化（第五役 G6 双保险读位）', () => {
  it('存量脏 title 剥逃逸/控制字节后外发 JSON 面、净化归空诚实退 null', async () => {
    // 双保险腿锁：写路物化已源头净化，读位 sanitizeTitleText 兜旧码/异源写落库
    // 的脏 title——若后世以「写路已净化」为由把读位简化回 row.title ?? null（即
    // 修前形），存量脏行经 SDK JSON 面直印终端的逃逸序列复发且本测无红拦截。
    // 读位 seam：updateSessionTitle 是同步裸写（store 层不净化——「人面显式
    // 改名」独立面），manager.list 经 persistence.listSessions 活读无缓存。
    const rt: HostRuntime = createHostRuntime({
      dataDir: mkdtempSync(join(realpathSync(tmpdir()), 'g6-title-data-')),
    });
    const faux = fauxProvider({ provider: 'faux-g6-title', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf()]);
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider] as readonly Provider[],
      model: 'faux-g6-title/m1',
      env: {},
    });
    try {
      const bridge = createServeBridge(stack, rt, { cwd: process.cwd() });
      const { sessionId } = bridge.submitPrompt({ content: '标题净化', messageId: 'g6-t-1' });
      // 行随首事件落库——先等清单见本会话（红因锁定在净化断言非时序；此后
      // planted title 非空恒胜出——写路 COALESCE(sessions.title, ?) 零覆盖）
      await pollUntil(() => rt.persistence.store.listSessions().some((row) => row.id === sessionId));
      // plant 脏 title（模拟旧码/异源写）：OSC 逃逸段 + NUL + 可见题文混排
      expect(rt.persistence.updateSessionTitle(sessionId, '\x1b]0;evil\x07题\x00')).toBe(true);
      const dirty = bridge.listSessions().find((s) => s.id === sessionId);
      expect(dirty).toBeDefined();
      expect(dirty!.title).toBe('题'); // OSC 逃逸 + NUL 剥除外发——可见题文保留
      // 净化归空（纯不可见形态：CSI 清屏段 + 零宽空格）：诚实退 null 不造占位
      expect(rt.persistence.updateSessionTitle(sessionId, '\x1b[2J\u200b')).toBe(true);
      const emptied = bridge.listSessions().find((s) => s.id === sessionId);
      expect(emptied).toBeDefined();
      expect(emptied!.title).toBeNull();
    } finally {
      await rt.shutdown();
    }
  });
});

/* ---------------- stdio 面请求受理异常收容（03 §10.6 66 轮件 D——已识故障态按请求收容） ---------------- */

describe('stdio 面请求受理异常收容（03 §10.6 66 轮件 D 批注——与 HTTP 面逐请求收容〔64 轮件 C〕对称）', () => {
  /** 双宿主共库装具：dataDir 外注（阶段一铸会话 / 阶段三重启形两宿主共享同库） */
  const rigServeOn = (dataDir: string, providerId: string) => {
    const faux = fauxProvider({ provider: providerId, models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf(), () => messageOf()]); // 多轮余量
    const rig = new WireRig();
    const ws = mkdtempSync(join(tmpdir(), 'serve-cap-ws-')); // 工作区锚（数据目录已隔离清场）
    const entry = runServeEntry({
      flags: { debug: false, daemon: false, noDelta: false },
      io: rig,
      dataDir,
      cwd: ws,
      providers: [faux.provider],
      model: `${providerId}/m1`, // faux-only 运行时必须点名模型
      env: {},
    });
    return { rig, entry };
  };

  /**
   * process 级 uncaught 捕获面（装具——两例共用）：监听窗内异常逃逸入账。
   * vitest 自有 uncaughtException 听众在多听众形下按「用户已处理」不接管
   * （见其 listenForErrors catchError 的 listenerCount>1 早退）——捕获账即
   * 修前红锚（收容后恒空），且不污染套件级 unhandled 报面。
   */
  const captureUncaught = () => {
    const uncaught: unknown[] = [];
    const listener = (err: unknown) => {
      uncaught.push(err);
    };
    process.on('uncaughtException', listener);
    return {
      /** 捕获账（收容律下应恒空——非空即异常逃逸 data 处理器成 uncaughtException） */
      uncaught,
      /** 摘除听众（finally 复位——不留跨例残留） */
      detach: () => {
        process.off('uncaughtException', listener);
      },
    };
  };

  it('hello 重放腿撞库面中段损坏：PERSIST_DATA_CORRUPT 折 error 帧且连接存活续答（宁拒勿删 = 单会话拒非宿主自杀）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'serve-cap-data-'));
    dirs.push(dataDir);
    // 阶段一：第一宿主真件全环铸会话（多事件 durable）+ EOF 优雅退场——退出序
    // 含 write-behind 冲刷，收场后库面即全量真值
    const first = rigServeOn(dataDir, 'faux-serve-cap1');
    first.rig.send({ verb: 'prompt', messageId: 'cap-1', content: '问' });
    await first.rig.until(() => first.rig.frames.some((f) => f.kind === 'event' && f.event.type === 'agent_end'));
    const sid = (first.rig.frames.find((f) => f.kind === 'ack') as { sessionId: string }).sessionId;
    first.rig.end();
    await expect(first.entry).resolves.toBe(0); // 优雅档零码 = 落盘两步皆净

    // 阶段二：外因损坏中段行（坏行后仍有好行——store.test 中段损坏同例）。
    // 测试面直开库（run-entry probeJobColumn 同例——src 侧 better-sqlite3 只准
    // persist 的纪律不辖测试诊断读写）
    const raw = new Database(join(dataDir, 'sessions.db'));
    try {
      raw.prepare(`UPDATE events SET data = '{bad' WHERE session_id = ? AND seq = 0`).run(sid);
      // 中段前提自检：坏位之后仍有好行（撕裂尾形走 heal 截断不抛——测形崩塌早红）
      const after = raw.prepare(`SELECT COUNT(*) AS n FROM events WHERE session_id = ? AND seq > 0`).get(sid) as {
        n: number;
      };
      expect(after.n).toBeGreaterThan(0);
    } finally {
      raw.close();
    }

    // 阶段三：第二宿主（重启形——驱动不在册，hello 重放腿纯走库面 loadEvents）
    // 撞中段损坏。修前：BaseError 穿出 data 处理器成 uncaughtException（崩溃
    // 编排杀整宿主——其余健康会话连坐、在飞连接全断）；修后：按请求收容折
    // error 帧直出注册码 + 连接存活续答后续动词
    const second = rigServeOn(dataDir, 'faux-serve-cap2');
    const capture = captureUncaught();
    try {
      second.rig.send({ verb: 'hello', protocolVersion: 1, sessionId: sid, after: -1 }); // −1 = 从头哨兵全窗重放
      // 收容锚：error 帧直出注册码（修前此帧永不出现 → until 超时红）
      await second.rig.until(() =>
        second.rig.frames.some((f) => f.kind === 'error' && (f as SdkErrorFrame).code === 'PERSIST_DATA_CORRUPT'),
      );
      // 异常未逃逸事件处理器（宿主未自杀——uncaught 账恒空）
      expect(capture.uncaught).toEqual([]);
      // 连接存活：后续 sessions 动词照常应答（收容非断连——单会话拒不连坐他动词）
      second.rig.send({ verb: 'sessions' });
      await second.rig.until(() => second.rig.frames.some((f) => f.kind === 'sessions'));
      await closeExpect0(second.rig, second.entry);
    } finally {
      capture.detach();
    }
  });

  it('非注册码裸 Error 穿出 data 处理器维持崩溃编排（收容辖注册码族不辖未知 bug——fail-loud 不折帧）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'serve-cap-raw-'));
    dirs.push(dataDir);
    const faux = fauxProvider({ provider: 'faux-serve-cap-raw', models: [{ id: 'm1' }] });
    const rig = new WireRig();
    const entry = runServeEntry({
      flags: { debug: false, daemon: false, noDelta: false },
      io: rig,
      dataDir,
      providers: [faux.provider],
      model: 'faux-serve-cap-raw/m1',
      env: {},
      // 注入位（onRuntime 实例级遮蔽——N3 flush 遮蔽同例）：hello 的
      // sessionStateOf 库面腿（getSessionRow）对幽灵会话抛裸 Error——非注册
      // 码族的真 bug 形注入；其余会话委托真件
      onRuntime: (rt) => {
        const store = rt.persistence.store as unknown as {
          getSessionRow: (sessionId: string) => unknown;
        };
        const real = store.getSessionRow.bind(store);
        store.getSessionRow = (sessionId: string) => {
          if (sessionId === 'ghost-raw') throw new Error('raw-boom');
          return real(sessionId);
        };
      },
    });
    const capture = captureUncaught();
    try {
      rig.send({ verb: 'hello', protocolVersion: 1, sessionId: 'ghost-raw', after: -1 });
      // 裸 Error 原样穿出 data 处理器（崩溃编排腿——未被收容吞掉）
      await rig.until(() => capture.uncaught.length > 0);
      expect((capture.uncaught[0] as Error).message).toBe('raw-boom');
      // 无 error 帧折出（fail-loud 非收容——未知 bug 不降级为线面错误）
      expect(rig.frames.filter((f) => f.kind === 'error')).toEqual([]);
    } finally {
      capture.detach();
      rig.end(); // EOF 收场（异常已逃逸不改变宿主收口——退出码不在此锁）
      await entry;
    }
  });
});

describe('hello 能力公告位（B2——03 §10.6）', () => {
  it('stdio hello 携 capabilities：models 真值（faux 在册）+ features 闭集 + 每 hello 携带', async () => {
    const { rig, entry } = rigServe();
    // 连接级握手即携（无会话订阅形）
    rig.send({ verb: 'hello', protocolVersion: 1 });
    await rig.until(() => rig.frames.some((f) => f.kind === 'hello'));
    const hello = rig.frames.find((f) => f.kind === 'hello') as {
      capabilities?: { models: string[]; tools: string[]; features: string[] };
    };
    expect(hello.capabilities).toBeDefined();
    expect(hello.capabilities!.models.length).toBeGreaterThan(0); // llm 目录面真值（faux-run/m1 在册）
    expect(hello.capabilities!.models).toContain('faux-serve/m1');
    expect(hello.capabilities!.features).toEqual(expect.arrayContaining(['acp', 'mcp-server', 'images']));
    // B-16 收口锁：tools 非空（B-3 装配后 stdio 桥有真锚——修前 webui 面恒空风险邻位）
    expect(hello.capabilities!.tools.length).toBeGreaterThan(0);
    expect(hello.capabilities!.tools).toContain('skill_manage'); // 宿主全局面真工具（清单里在场的件级工具）
    // 第二次 hello（重连形）同携——每 hello 现取
    rig.frames.length = 0;
    rig.send({ verb: 'hello', protocolVersion: 1 });
    await rig.until(() => rig.frames.some((f) => f.kind === 'hello'));
    const second = rig.frames.find((f) => f.kind === 'hello') as { capabilities?: unknown };
    expect(second.capabilities).toBeDefined();
    await closeExpect0(rig, entry);
  });
});

/* ---------------- stdio 入站环收口守卫（03 §10.6 2026-12-03 存量同类位清偿） ---------------- */

describe('stdio 入站环：过载断连后同 chunk 余行不再分派', () => {
  it('对端恒不读 → 有界队列灌满触发 SDK_OVERLOADED 过载断连（onOverload → shutdown(1) 同步置 settled）→ 余行零再写、entry 退 1', async () => {
    const faux = fauxProvider({ provider: 'faux-overload', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'serve-overload-data-'));
    dirs.push(dataDir);
    const input = new PassThrough();
    /** 对端恒不读的输出流：首写即返 false（highWaterMark 1 + 回调永不调用——恒背压）；
     *  计的是 output.write 入口调用次数（_write 在未调 cb 时 Node 会把后续写入缓冲在内部，
     *  只调一次 _write，无法反映 sink.write 尝试次数） */
    let writeCalls = 0;
    const output = new Writable({
      highWaterMark: 1,
      write() {},
    });
    const origWrite = output.write.bind(output);
    output.write = ((...args: Parameters<Writable['write']>) => {
      writeCalls += 1;
      return origWrite(...args);
    }) as Writable['write'];
    const entry = runServeEntry({
      flags: { debug: false, daemon: false, noDelta: false },
      io: { input, output },
      dataDir,
      providers: [faux.provider],
      model: 'faux-overload/m1',
      env: {},
    });
    try {
      // 单 chunk 灌 600 条 sessions 请求（每条产一枚线控帧）：512 容量队列溢出处同步断连，
      // 其后余行修前仍逐条 handleRequest——closedReason 在场即逐条再写一枚「残行不受理」错误帧
      const chunk = `${JSON.stringify({ verb: 'sessions' })}\n`.repeat(600);
      input.write(chunk);
      await expect(entry).resolves.toBe(1); // 过载断连档
      // 首帧直写 + 过载错误帧直写 = 恰两次触达输出流（余行零再写；修前飙至 80+ 次）
      expect(writeCalls).toBe(2);
    } finally {
      input.end();
      output.destroy();
      await entry.catch(() => 1);
    }
  });

  it('收口后迟到的 stdin error 不再留痕（读侧 error 监听 settled 前置守卫——修前：entry 收线后再 emit error 仍 warn「stdin 异常」）', async () => {
    const faux = fauxProvider({ provider: 'faux-late-stdin', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'serve-late-stdin-'));
    dirs.push(dataDir);
    const input = new PassThrough();
    const output = new PassThrough();
    const stderrLines: string[] = [];
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => {
      stderrLines.push(String(chunk));
      return true;
    }) as typeof process.stderr.write);
    const entry = runServeEntry({
      flags: { debug: false, daemon: false, noDelta: false },
      io: { input, output },
      dataDir,
      providers: [faux.provider],
      model: 'faux-late-stdin/m1',
      env: {},
    });
    try {
      input.end();
      await expect(entry).resolves.toBe(0);
      // 收线后迟到的读侧 error（对端管道断裂形）——settled 已置，零留痕
      input.emit('error', new Error('late stdin failure'));
      expect(stderrLines.filter((line) => line.includes('stdin 异常'))).toHaveLength(0);
    } finally {
      stderrSpy.mockRestore();
      output.destroy();
      await entry.catch(() => 1);
    }
  });
});

/* ---------------- auto-approve 启动提示（锁 (k)——码面冷读甲路 S4：serve 入口 stderr 写入位补锁） ---------------- */

describe('auto-approve 启动提示 serve 入口 stderr 位（锁 (k)——2026-12-07 全自动审批策略值批）', () => {
  const NOTICE_WW =
    '审批策略 auto-approve：沙箱在座（工作区写）——沙箱内动作免问直跑，沙箱之外的动作直接拒绝；要完全允许请切换到无沙箱模式。';
  it('【修前红·变异】settings approvalPolicy=auto-approve → stderr 出提示行（stdout = 协议线零污染——WireRig 逐帧解析不炸）；缺省策略不出', async () => {
    const loud = rigServe({ port: 0 }, undefined, undefined, undefined, 'auto-approve');
    const errSpy: string[] = [];
    const original = process.stderr.write.bind(process.stderr);
    (process.stderr as unknown as { write: (chunk: string) => boolean }).write = (chunk: string): boolean => {
      errSpy.push(chunk);
      return true;
    };
    try {
      // 任一合法帧往返即证协议线未被污染（WireRig 逐帧解析）
      loud.rig.send({ verb: 'prompt', messageId: 'notice-1', content: '首问' });
      await loud.rig.until(() => loud.rig.frames.some((f) => f.kind === 'ack'));
      expect(errSpy.join('')).toContain(NOTICE_WW);
      await closeExpect0(loud.rig, loud.entry);
    } finally {
      (process.stderr as unknown as { write: unknown }).write = original;
    }
    const quiet = rigServe({ port: 0 });
    const quietSpy: string[] = [];
    const original2 = process.stderr.write.bind(process.stderr);
    (process.stderr as unknown as { write: (chunk: string) => boolean }).write = (chunk: string): boolean => {
      quietSpy.push(chunk);
      return true;
    };
    try {
      quiet.rig.send({ verb: 'prompt', messageId: 'notice-2', content: '首问' });
      await quiet.rig.until(() => quiet.rig.frames.some((f) => f.kind === 'ack'));
      expect(quietSpy.join('')).not.toContain('审批策略 auto-approve');
      await closeExpect0(quiet.rig, quiet.entry);
    } finally {
      (process.stderr as unknown as { write: unknown }).write = original2;
    }
  });
});
