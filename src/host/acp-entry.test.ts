/**
 * acp/mcp 两入口的面亡执法 + ACP 面·真装配冒烟（「sdk 禁 ⇒ 面亡」族
 * 第四/五入口——03 §10.6 A3 条与 MCP 形同批批注的落码锁）。
 *
 * 修前红锚：mcp-entry 先行直调恒活（从不查装载态）——disabled 形必红；
 * acp-entry 为新件同判式同批落地。真装配冒烟走完整组合根（faux provider
 * 真跑一轮 turn——initialize/session/new/prompt→end_turn 全链）；多连接
 * 复用批补 socket 第二连接独立 face / 信封路由亲和 / 全连接退场才收进程 /
 * busy 撞锁代理整链四锁。
 */
import { Duplex, PassThrough } from 'node:stream';
import net from 'node:net';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';
import { fauxProvider } from '../llm/index.js';
import { Persistence, resolveDatabasePathIn } from '../persist/index.js';
import { SETTINGS_BASENAME } from './settings-store.js';

import { canonicalWorkspaceRoot } from '../context/index.js';
import { MODE_PAIR_APPROVAL_POLICY } from '../conversation/index.js';
import type { SubmitResult } from '../conversation/index.js';
import type { PromptSettled } from '../../plugins/sdk/index.js';
import { runAcpEntry, fanOutPromptSettled, fanOutSessionInterrupted } from './acp-entry.js';
import { runMcpEntry } from './mcp-entry.js';
import { acpSocketPath } from './acp-share.js';
import { createHostRuntime, HOST_MIGRATION_TAIL, type HostRuntime } from './runtime.js';

/** ACP 扩展反域名命名空间常量（测试夹具侧字面，对齐 03 §10.6 2026-12-04 彻底收官批甲） */
const EXT_PREFIX = 'io.github.miuiadmin.berry-agent';
const EXT_MODELS_KEY = `${EXT_PREFIX}/models`;
const EXT_CONFIG_OPTIONS_KEY = `${EXT_PREFIX}/configOptions`;
const EXT_SET_MODEL_CAP_KEY = `${EXT_PREFIX}/set_model`;
const EXT_SET_MODEL_METHOD = `_${EXT_PREFIX}/set_model`;

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function tmpDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/**
 * 造「审批策略显式 ask」的数据目录（缺省翻档连坐——2026-12-07 全自动审批策略值批：ACP 入口无 -a 旗标，
 * 等待 request_permission 的锁倚旧缺省「围禁面内照问」；乙路 §3.2 (B) 类改法 = 经 settings.json 显式注入 ask、
 * 不删断言——缺省已翻 on-request，faux 的 write / bash 调用在 (5′) 免问、等不到审批帧）
 */
function tmpDirWithAskPolicy(prefix: string, policy: 'ask' | 'on-request' | 'auto-approve' | 'never' = 'ask'): string {
  const dir = tmpDir(prefix);
  writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ approvalPolicy: policy }));
  return dir;
}

/** 造禁用 core:sdk 的数据目录（enabled.yaml 单层 overlay——03 §5.3） */
function dataDirWithSdkDisabled(): string {
  const dir = tmpDir('acp-seat-');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'enabled.yaml'), 'plugins:\n  - id: core:sdk\n    disabled: true\n');
  return dir;
}

/** 行账流（协议行收集——出站帧断言通道） */
class LineRig {
  readonly stream = new PassThrough();
  readonly lines: string[] = [];
  private pending = '';
  constructor() {
    this.stream.setEncoding('utf8');
    this.stream.on('data', (chunk: string) => {
      this.pending += chunk;
      const parts = this.pending.split('\n');
      this.pending = parts.pop() ?? '';
      for (const line of parts) if (line.length > 0) this.lines.push(line);
    });
  }
  json(i: number): Record<string, unknown> {
    return JSON.parse(this.lines[i]!) as Record<string, unknown>;
  }
}

describe('「sdk 禁 ⇒ 面亡」族第四/五入口执法（CLI/SDK 进化批 A3）', () => {
  it('acp：core:sdk 禁用 → 拒启退 2（daemon 同码——修前恒活形必红的对偶新件）', async () => {
    const code = await runAcpEntry({
      io: { input: new PassThrough(), output: new PassThrough() },
      dataDir: dataDirWithSdkDisabled(),
      version: 'test',
    });
    expect(code).toBe(2);
  });

  it('mcp：core:sdk 禁用 → 拒启退 2（第五入口补齐——修前恒活必红锚）', async () => {
    const code = await runMcpEntry({
      io: { input: new PassThrough(), output: new PassThrough() },
      dataDir: dataDirWithSdkDisabled(),
      version: 'test',
    });
    expect(code).toBe(2);
  });
});

/** 等待谓词真（时间基轮询——真装配涉真 I/O，setImmediate 轮次不够） */
async function waitFor(predicate: () => boolean, timeoutMs = 15_000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor 超时');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('ACP 入口·真装配冒烟（faux provider 全链）', () => {
  it('initialize → session/new → session/prompt → end_turn（真组合根一轮 turn）', async () => {
    const faux = fauxProvider({ provider: 'faux-acp', models: [{ id: 'm1' }] });
    const reply = {
      role: 'assistant',
      content: [{ type: 'text', text: 'ok-from-faux' }],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
      stopReason: 'stop',
      timestamp: 1,
    } as unknown as PiAssistantMessage;
    faux.setResponses([() => reply]);

    const input = new PassThrough();
    const out = new LineRig();
    const ws = tmpDir('acp-ws-');
    const dataDir = tmpDir('acp-data-');
    const entry = runAcpEntry({
      io: { input, output: out.stream },
      cwd: ws,
      dataDir,
      providers: [faux.provider],
      model: 'faux-acp/m1',
      env: {},
      version: 'test',
    });

    // 握手 + 建会话（cwd = 真临时工作区）
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } })}\n`);
    input.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/new', params: { cwd: ws, mcpServers: [] } })}\n`,
    );
    await waitFor(() => out.lines.length >= 2);
    const created = out.json(1) as { result?: { sessionId?: string } };
    expect(typeof created.result?.sessionId).toBe('string');

    // 发一轮 prompt → 晚应答 end_turn
    const sessionId = created.result!.sessionId!;
    input.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'session/prompt', params: { sessionId, prompt: [{ type: 'text', text: '跑一下' }] } })}\n`,
    );
    let settled: Record<string, unknown> | undefined;
    await waitFor(() => {
      for (const line of out.lines) {
        const msg = JSON.parse(line) as { id?: number; result?: Record<string, unknown> };
        if (msg.id === 3 && msg.result !== undefined) settled = msg.result;
      }
      return settled !== undefined;
    });
    expect(settled).toEqual({ stopReason: 'end_turn' });
    // 直播通知在场（agent_message_chunk——faux 回文经 conversation 核真流）
    const updates = out.lines
      .map((line) => JSON.parse(line) as { method?: string; params?: { update?: { sessionUpdate?: string } } })
      .filter((m) => m.method === 'session/update')
      .map((m) => m.params?.update?.sessionUpdate);
    expect(updates).toContain('agent_message_chunk');
    input.end();
    await expect(entry).resolves.toBe(0);
  });
});

/* ---------------- 多连接复用（撞锁代理形）测试基建 ---------------- */

/** 零用量（faux 响应脚本件共用） */
const NO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

/** faux 响应脚本件（pi-ai 面形状——文本终态） */
function messageOf(text: string): PiAssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text }],
    usage: NO_USAGE,
    stopReason: 'stop',
    timestamp: 1,
  } as unknown as PiAssistantMessage;
}

/** 出站 JSON-RPC 帧行 → session/update 投影（亲和断言面——含 content 文本） */
function updateEntries(lines: readonly string[]): Array<{ sessionId: string; sessionUpdate: string; text: string }> {
  const out: Array<{ sessionId: string; sessionUpdate: string; text: string }> = [];
  for (const line of lines) {
    let msg: {
      method?: string;
      params?: { sessionId?: string; update?: { sessionUpdate?: string; content?: { text?: string } } };
    };
    try {
      msg = JSON.parse(line) as typeof msg;
    } catch {
      continue;
    }
    if (
      msg.method === 'session/update' &&
      msg.params?.sessionId !== undefined &&
      msg.params.update?.sessionUpdate !== undefined
    )
      out.push({
        sessionId: msg.params.sessionId,
        sessionUpdate: msg.params.update.sessionUpdate,
        text: msg.params.update.content?.text ?? '',
      });
  }
  return out;
}

let rpcSeq = 100; // 多连接测试请求 id 游标（与冒烟测试硬编码 id 空间不撞）

/** PassThrough 入线 + LineRig 出账的请求等待速记（真装配多步对话用） */
async function rpcAsk(
  input: PassThrough,
  out: LineRig,
  method: string,
  params: unknown,
): Promise<Record<string, unknown>> {
  const id = ++rpcSeq;
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  await waitFor(() =>
    out.lines.some((line) => {
      try {
        return (JSON.parse(line) as { id?: number }).id === id;
      } catch {
        return false;
      }
    }),
  );
  return JSON.parse(
    out.lines.find((line) => {
      try {
        return (JSON.parse(line) as { id?: number }).id === id;
      } catch {
        return false;
      }
    })!,
  ) as Record<string, unknown>;
}

/** socket 客户端 rig（行帧账 + id 关联请求等待——多连接复用测试） */
class SocketRig {
  readonly lines: string[] = [];
  private pending = '';
  private seq = 0;
  private readonly waiters = new Map<number, (frame: Record<string, unknown>) => void>();

  constructor(private readonly socket: net.Socket) {
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      this.pending += chunk;
      const parts = this.pending.split('\n');
      this.pending = parts.pop() ?? '';
      for (const line of parts) {
        if (line.length === 0) continue;
        this.lines.push(line);
        let frame: Record<string, unknown>;
        try {
          frame = JSON.parse(line) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (typeof frame.id === 'number') {
          const waiter = this.waiters.get(frame.id);
          if (waiter !== undefined) {
            this.waiters.delete(frame.id);
            waiter(frame);
          }
        }
      }
    });
  }

  ask(method: string, params?: unknown): Promise<Record<string, unknown>> {
    return new Promise((resolve) => {
      const id = ++this.seq;
      this.waiters.set(id, resolve);
      this.socket.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  /** 应答服务端→客户端请求（session/request_permission 等） */
  respond(id: string, result: unknown): void {
    this.socket.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
  }

  /** 以 JSON-RPC error 拒答服务端→客户端请求 */
  respondError(id: string, code: number, message: string): void {
    this.socket.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
  }

  end(): void {
    this.socket.end();
  }
}

/** socket 客户端接入（holder 听就绪竞窗——轮询重试 4s 帽） */
async function connectRig(path: string): Promise<SocketRig> {
  const t0 = Date.now();
  for (;;) {
    try {
      const socket = await new Promise<net.Socket>((resolve, reject) => {
        const s = net.connect(path);
        s.once('connect', () => resolve(s));
        s.once('error', reject);
      });
      return new SocketRig(socket);
    } catch {
      if (Date.now() - t0 > 4_000) throw new Error('socket 接入超时（holder 未就绪）');
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}

/** entry 早退探针（false = 仍活——全连接退场不变式的显影窗） */
async function settledEarly(entry: Promise<number>): Promise<boolean> {
  return Promise.race([entry.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 0))]);
}

describe('ACP 入口·多连接复用（撞锁代理形）', () => {
  it('乙：两真 face（stdio + socket）同会话各有挂起 prompt——逐条回执扇出按 messageId 各归各面，每条连接恰一次应答（落码冷读补钉）', async () => {
    // 宿主把每条 prompt 的回执扇出给全部活体 face 的监听——各 face 只按自身挂起桶内精确 messageId 命中。
    // 串台的可见形 = 某连接收到多余或错配的应答帧行（按会话而非 messageId 命中即会如此）
    const faux = fauxProvider({ provider: 'faux-fanout', models: [{ id: 'm1' }] });
    let firstEntered!: () => void;
    const entered = new Promise<void>((resolve) => {
      firstEntered = resolve;
    });
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    faux.setResponses([
      async () => {
        firstEntered();
        await firstGate;
        return messageOf('终答');
      },
      () => messageOf('续答'), // 第二问在同段 followUp 排空消费——同一次 run 的第二次模型调用
    ]);
    const input = new PassThrough();
    const out = new LineRig();
    const ws = tmpDir('acp-mux-fanout-ws-');
    const dataDir = tmpDir('acp-mux-fanout-data-');
    const entry = runAcpEntry({
      io: { input, output: out.stream },
      cwd: ws,
      dataDir,
      providers: [faux.provider],
      model: 'faux-fanout/m1',
      env: {},
      version: 'test',
    });
    const sockRig = await connectRig(acpSocketPath(dataDir));
    try {
      await rpcAsk(input, out, 'initialize', { protocolVersion: 1 });
      await sockRig.ask('initialize', { protocolVersion: 1 });
      const sessionId = (
        (await rpcAsk(input, out, 'session/new', { cwd: ws, mcpServers: [] })).result as { sessionId: string }
      ).sessionId;
      // socket face 续接同一会话（load——同进程同栈，会话在册）
      const loaded = await sockRig.ask('session/load', { sessionId, cwd: ws, mcpServers: [] });
      expect(loaded.error).toBeUndefined();
      const answersBefore = (lines: readonly string[]): number =>
        lines.filter((line) => line.includes('"stopReason"')).length;
      const stdioBefore = answersBefore(out.lines);
      const sockBefore = answersBefore(sockRig.lines);
      // stdio face 首问（在飞、门闸）；socket face 第二问（steer 入队——同会话）
      const promptStdio = rpcAsk(input, out, 'session/prompt', promptOf(sessionId, 'stdio 问'));
      await entered;
      const promptSock = sockRig.ask('session/prompt', {
        sessionId,
        prompt: [{ type: 'text', text: 'socket 问' }],
      });
      // 受理屏障（事件驱动，非时序）：同一连接的请求按序分派——紧随其后的一问得到应答，即证明 socket
      // 那条 prompt 已分派、其起跑微任务已排空（第二问确已在驱动队列、在首问门闸释放之前）
      const barrier = await sockRig.ask('session/list', {});
      expect(barrier.error).toBeUndefined();
      releaseFirst();
      const stdioResp = await within(promptStdio, 8000);
      const sockResp = await within(promptSock, 8000);
      expect(stdioResp, 'stdio 问须应答').not.toBeNull();
      expect(sockResp, 'socket 问须应答').not.toBeNull();
      expect(stdioResp!.result, JSON.stringify(stdioResp)).toEqual({ stopReason: 'end_turn' });
      expect(sockResp!.result, JSON.stringify(sockResp)).toEqual({ stopReason: 'end_turn' });
      // 每条连接恰一次应答——零多余 / 零错配应答帧
      expect(answersBefore(out.lines) - stdioBefore).toBe(1);
      expect(answersBefore(sockRig.lines) - sockBefore).toBe(1);
      input.end();
      sockRig.end();
      await expect(entry).resolves.toBe(0);
    } finally {
      releaseFirst();
      input.end();
      sockRig.end();
      await entry.catch(() => 1);
    }
  });

  it('holder 听 acp.sock：socket 第二连接独立 face；信封路由双亲和；全连接退场才收进程', async () => {
    const faux = fauxProvider({ provider: 'faux-mux', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf('answer-a'), () => messageOf('answer-b')]);
    const input = new PassThrough();
    const out = new LineRig();
    const ws = tmpDir('acp-mux-ws-');
    const dataDir = tmpDir('acp-mux-data-');
    const entry = runAcpEntry({
      io: { input, output: out.stream },
      cwd: ws,
      dataDir,
      providers: [faux.provider],
      model: 'faux-mux/m1',
      env: {},
      version: 'test',
    });

    // socket 第二客户端（真 unix socket——等 holder 听就绪后接入）
    const sockRig = await connectRig(acpSocketPath(dataDir));
    try {
      const init = await sockRig.ask('initialize', { protocolVersion: 1 });
      expect((init.result as { agentInfo: { name: string } }).agentInfo.name).toBe('berry-agent');
      const createdB = await sockRig.ask('session/new', { cwd: ws, mcpServers: [] });
      const sessionB = (createdB.result as { sessionId: string }).sessionId;

      const initA = await rpcAsk(input, out, 'initialize', { protocolVersion: 1 });
      expect(initA.error).toBeUndefined();
      const createdA = await rpcAsk(input, out, 'session/new', { cwd: ws, mcpServers: [] });
      const sessionA = (createdA.result as { sessionId: string }).sessionId;
      expect(sessionA).not.toBe(sessionB); // 独立 face 各自铸会话

      // 信封路由亲和：A 的直播只在 stdio 连接出现——socket 连接零外泄
      const promptA = await rpcAsk(input, out, 'session/prompt', {
        sessionId: sessionA,
        prompt: [{ type: 'text', text: '问A' }],
      });
      expect((promptA.result as { stopReason: string }).stopReason).toBe('end_turn');
      await waitFor(() =>
        updateEntries(out.lines).some((e) => e.sessionId === sessionA && e.sessionUpdate === 'agent_message_chunk'),
      );
      expect(updateEntries(sockRig.lines).some((e) => e.sessionId === sessionA)).toBe(false);

      // 反向亲和：B 的直播只在 socket 连接出现——stdio 连接零外泄
      const promptB = await sockRig.ask('session/prompt', {
        sessionId: sessionB,
        prompt: [{ type: 'text', text: '问B' }],
      });
      expect((promptB.result as { stopReason: string }).stopReason).toBe('end_turn');
      await waitFor(() =>
        updateEntries(sockRig.lines).some((e) => e.sessionId === sessionB && e.sessionUpdate === 'agent_message_chunk'),
      );
      expect(updateEntries(out.lines).some((e) => e.sessionId === sessionB)).toBe(false);

      // 退场条件 = 全部连接退场：stdio EOF 后进程仍活（socket face 在场——
      // 修前单 face 形 EOF 即退）
      input.end();
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(await settledEarly(entry)).toBe(false);

      // 末连接退场 → 进程收场退 0
      sockRig.end();
      await expect(entry).resolves.toBe(0);
    } finally {
      input.end();
      sockRig.end();
      await entry.catch(() => 1);
    }
  });

  it('busy 撞锁代理整链：第二入口撞 HOST_DATA_DIR_BUSY → socket 透明代理承载全会话', async () => {
    const faux = fauxProvider({ provider: 'faux-busy', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf('answer-via-proxy')]);
    const input = new PassThrough();
    const out = new LineRig();
    const ws = tmpDir('acp-busy-ws-');
    const dataDir = tmpDir('acp-busy-data-');
    const entry = runAcpEntry({
      io: { input, output: out.stream },
      cwd: ws,
      dataDir,
      providers: [faux.provider],
      model: 'faux-busy/m1',
      env: {},
      version: 'test',
    });

    // 第二入口：同 dataDir 同进程撞锁（pid 活判成立）→ busy 代理路接管注入 io
    const input2 = new PassThrough();
    const out2 = new LineRig();
    const entry2 = runAcpEntry({ io: { input: input2, output: out2.stream }, dataDir, version: 'test' });
    try {
      // initialize 经代理透传到 holder 新 face——字节链即证
      const init = await rpcAsk(input2, out2, 'initialize', { protocolVersion: 1 });
      expect((init.result as { agentInfo: { name: string } }).agentInfo.name).toBe('berry-agent');

      const created = await rpcAsk(input2, out2, 'session/new', { cwd: ws, mcpServers: [] });
      const sessionB = (created.result as { sessionId: string }).sessionId;

      // 代理路承载真对话轮（holder 侧第二 face 的订阅在账）
      const prompt = await rpcAsk(input2, out2, 'session/prompt', {
        sessionId: sessionB,
        prompt: [{ type: 'text', text: '经代理问' }],
      });
      expect((prompt.result as { stopReason: string }).stopReason).toBe('end_turn');
      await waitFor(() =>
        updateEntries(out2.lines).some((e) => e.sessionId === sessionB && e.sessionUpdate === 'agent_message_chunk'),
      );
      expect(
        updateEntries(out2.lines)
          .filter((e) => e.sessionId === sessionB && e.sessionUpdate === 'agent_message_chunk')
          .map((e) => e.text)
          .join(''),
      ).toBe('answer-via-proxy'); // 直播 chunk 是增量——拼接恰等于终文（修前每条是整段累计快照）

      // 代理退场（注入 io EOF → 半关写向 → holder face 收口）→ 第二入口退 0；
      // holder 不受涉（stdio face 在场——entry 仍活）
      input2.end();
      await expect(entry2).resolves.toBe(0);
      expect(await settledEarly(entry)).toBe(false);

      input.end();
      await expect(entry).resolves.toBe(0);
    } finally {
      input2.end();
      input.end();
      await Promise.allSettled([entry, entry2]);
    }
  });
});

/* ---------------- 续接与直播数据面（03 §10.6 2026-12-02「ACP 续接与直播数据面码面勘正批」——真组合根回归锁） ---------------- */

/** 起一个 ACP 入口（与生产同形的组合根——每调一次 = 一个独立进程语义的 face 集） */
function bootAcp(opts: {
  faux: ReturnType<typeof fauxProvider>;
  model: string;
  ws: string;
  dataDir: string;
  /** env 覆盖（缺省空——测试隔离；如 BERRY_AGENT_MAX_CONCURRENT_RUNS 收窄并发帽） */
  env?: Record<string, string | undefined>;
}): {
  input: PassThrough;
  out: LineRig;
  entry: Promise<number>;
} {
  const input = new PassThrough();
  const out = new LineRig();
  const entry = runAcpEntry({
    io: { input, output: out.stream },
    cwd: opts.ws,
    dataDir: opts.dataDir,
    providers: [opts.faux.provider],
    model: opts.model,
    env: opts.env ?? {},
    version: 'test',
  });
  return { input, out, entry };
}

/**
 * 带时限的应答等待（到时回 null——悬挂判据）。先结算即清定时器，不留悬挂句柄
 * （`Promise.race` 形的兜底定时器在应答先到时仍挂到时限——用例多时累积）
 */
const within = <T>(promise: Promise<T>, ms: number): Promise<T | null> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    void promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });

/** 应答的错误对象窄形（error 应答断言面） */
const errorShapeOf = (resp: Record<string, unknown>): { code?: number; message?: string } =>
  (resp.error ?? {}) as { code?: number; message?: string };

/** session/prompt 应答的 stopReason（错误应答 / 悬挂后超时皆 undefined） */
const stopReasonOf = (resp: Record<string, unknown>): string | undefined =>
  (resp.result as { stopReason?: string } | undefined)?.stopReason;
const promptOf = (sessionId: string, text: string): Record<string, unknown> => ({
  sessionId,
  prompt: [{ type: 'text', text }],
});

/** faux 响应脚本件（工具调用形——驱动真跑工具，durable 落 tool/call + tool/result） */
function toolCallMessage(id: string, name: string, args: Record<string, unknown>): PiAssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'toolCall', id, name, arguments: args }],
    usage: NO_USAGE,
    stopReason: 'toolUse',
    timestamp: 1,
  } as unknown as PiAssistantMessage;
}

describe('逐条提交回执扇出 fanOutPromptSettled（03 §10.6 2026-12-03 挂账清零批乙——宿主折算位三分支 + 监听隔离）', () => {
  const infoOf = (run: Promise<SubmitResult> | undefined) => ({
    sessionId: 's-fanout',
    messageId: 'acp-fanout',
    run,
  });
  /** 跨微任务边界（then 链结算后再断言） */
  const nextTick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

  it('乙·扇出：run 缺席（提交前会话已收口）→ 同步折 error 档「提交前会话已收口」，全监听齐收', () => {
    const first: PromptSettled[] = [];
    const second: PromptSettled[] = [];
    fanOutPromptSettled(
      [(settled) => first.push(settled), (settled) => second.push(settled)],
      infoOf(undefined),
      () => {
        throw new Error('run 缺席折算不应留诊断');
      },
    );
    expect(first).toEqual([
      { sessionId: 's-fanout', messageId: 'acp-fanout', status: 'error', message: '提交前会话已收口' },
    ]);
    expect(second).toEqual(first);
  });

  it('乙·扇出：run 结算 → 驱动 SubmitResult 的 status 五词原样转发（不另造归一词）', async () => {
    const results: SubmitResult[] = [
      { status: 'completed' },
      { status: 'failed' },
      { status: 'aborted' },
      { status: 'injected', seq: 3 },
      { status: 'wake-refused', reason: 'wake-budget' },
    ];
    for (const result of results) {
      const seen: PromptSettled[] = [];
      fanOutPromptSettled([(settled) => seen.push(settled)], infoOf(Promise.resolve(result)), () => undefined);
      expect(seen, result.status).toEqual([]); // then 链结算前零通知
      await nextTick();
      expect(seen, result.status).toEqual([{ sessionId: 's-fanout', messageId: 'acp-fanout', status: result.status }]);
    }
  });

  it('乙·扇出：run 拒绝 → error 档携原异常文案（Error 取 message、非 Error 取 String）', async () => {
    const cases: ReadonlyArray<readonly [unknown, string]> = [
      [new Error('run pipeline crashed'), 'run pipeline crashed'],
      ['raw-failure', 'raw-failure'],
    ];
    for (const [err, message] of cases) {
      const seen: PromptSettled[] = [];
      fanOutPromptSettled([(settled) => seen.push(settled)], infoOf(Promise.reject(err)), () => undefined);
      await nextTick();
      expect(seen, message).toEqual([{ sessionId: 's-fanout', messageId: 'acp-fanout', status: 'error', message }]);
    }
  });

  it('乙·扇出：监听器抛错隔离——其余监听照收、诊断留痕、then 链不产生未处理拒绝', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      const seen: PromptSettled[] = [];
      const warns: string[] = [];
      fanOutPromptSettled(
        [
          () => {
            throw new Error('面监听崩了');
          },
          (settled) => seen.push(settled),
        ],
        infoOf(Promise.resolve({ status: 'completed' })),
        (line) => warns.push(line),
      );
      await nextTick();
      expect(seen).toEqual([{ sessionId: 's-fanout', messageId: 'acp-fanout', status: 'completed' }]);
      expect(warns).toEqual(['逐条提交回执监听异常（已隔离）：面监听崩了']);
      expect(unhandled).toEqual([]); // 监听抛错被隔离——void 掉的 then 链不外泄未处理拒绝
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('乙（2026-12-04）·fanOutPromptSettled 同步 preSettled 分支与 fanOutSessionInterrupted 逐监听隔离', () => {
    const settledSeen: PromptSettled[] = [];
    const warns: string[] = [];
    // preSettled 同步扇出（无需 await nextTick）且单监听抛错隔离
    fanOutPromptSettled(
      [
        () => {
          throw new Error('sync boom');
        },
        (s) => settledSeen.push(s),
      ],
      { sessionId: 's-pre', messageId: 'acp-pre', run: undefined, preSettled: 'aborted' },
      (line) => warns.push(line),
    );
    expect(settledSeen).toEqual([{ sessionId: 's-pre', messageId: 'acp-pre', status: 'aborted' }]);
    expect(warns).toEqual(['逐条提交回执监听异常（已隔离）：sync boom']);

    const interruptedSeen: string[] = [];
    const intWarns: string[] = [];
    fanOutSessionInterrupted(
      [
        () => {
          throw new Error('int boom');
        },
        (sid) => interruptedSeen.push(sid),
      ],
      's-int',
      (line) => intWarns.push(line),
    );
    expect(interruptedSeen).toEqual(['s-int']);
    expect(intWarns).toEqual(['会话中断广播监听异常（已隔离）：int boom']);
  });
});

describe('ACP 入口·续接与直播数据面（真组合根——03 §10.6 2026-12-02 码面勘正批）', () => {
  const STREAM_TEXT = '流水不争先，争的是滔滔不绝。'.repeat(24);

  it('流式 chunk 为增量：faux 长回复多分片，agent_message_chunk 拼接恰等于终文（修前每条 chunk 是整段累计快照）', async () => {
    const faux = fauxProvider({ provider: 'faux-delta', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf(STREAM_TEXT)]);
    const rig = bootAcp({
      faux,
      model: 'faux-delta/m1',
      ws: tmpDir('acp-delta-ws-'),
      dataDir: tmpDir('acp-delta-data-'),
    });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const created = await rpcAsk(rig.input, rig.out, 'session/new', {
        cwd: tmpDir('acp-delta-cwd-'),
        mcpServers: [],
      });
      const sessionId = (created.result as { sessionId: string }).sessionId;
      expect(stopReasonOf(await rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '长一点')))).toBe(
        'end_turn',
      );
      const chunks = updateEntries(rig.out.lines).filter(
        (e) => e.sessionId === sessionId && e.sessionUpdate === 'agent_message_chunk',
      );
      expect(chunks.length).toBeGreaterThan(1); // 确是多分片流
      expect(chunks.map((c) => c.text).join('')).toBe(STREAM_TEXT);
    } finally {
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  /**
   * 换进程续接首问（真组合根）：入口 1 建会话并问出首条；入口 2（同数据目录的新入口 = 新进程语义）
   * 以 verb 续接后，**第一问**发 secondText——须受理并真跑出一轮（模型调用数 +1）。
   * 同文形必须作为新入口的第一问发出：放到第二问时旧码铸的是 acp-2，根本不撞旧进程的 acp-1。
   */
  const firstPromptAfterResume = async (verb: 'session/load' | 'session/resume', secondText: string): Promise<void> => {
    const tag = verb.slice('session/'.length);
    let modelCalls = 0;
    const faux = fauxProvider({ provider: `faux-${tag}`, models: [{ id: 'm1' }] });
    const reply = (): PiAssistantMessage => {
      modelCalls += 1;
      return messageOf(`r${modelCalls}`);
    };
    faux.setResponses([reply, reply]);
    const model = `faux-${tag}/m1`;
    const ws = tmpDir(`acp-${tag}-ws-`);
    const dataDir = tmpDir(`acp-${tag}-data-`);
    const first = bootAcp({ faux, model, ws, dataDir });
    await rpcAsk(first.input, first.out, 'initialize', { protocolVersion: 1 });
    const created = await rpcAsk(first.input, first.out, 'session/new', { cwd: ws, mcpServers: [] });
    const sessionId = (created.result as { sessionId: string }).sessionId;
    expect(
      stopReasonOf(await rpcAsk(first.input, first.out, 'session/prompt', promptOf(sessionId, '旧进程首问'))),
    ).toBe('end_turn');
    expect(modelCalls).toBe(1);
    first.input.end();
    await expect(first.entry).resolves.toBe(0);

    // 新入口 = 新进程语义（同数据目录、全新 face——修前幂等键计数器在此归零）
    const second = bootAcp({ faux, model, ws, dataDir });
    try {
      await rpcAsk(second.input, second.out, 'initialize', { protocolVersion: 1 });
      const resumed = await rpcAsk(second.input, second.out, verb, { sessionId, cwd: ws, mcpServers: [] });
      expect(resumed.error).toBeUndefined();
      const prompt = await rpcAsk(second.input, second.out, 'session/prompt', promptOf(sessionId, secondText));
      expect(prompt.error).toBeUndefined(); // 修前异文形：SDK_MESSAGE_CONFLICT
      expect(stopReasonOf(prompt)).toBe('end_turn');
      expect(modelCalls).toBe(2); // 模型真为新入口的首问跑了一轮（修前同文形收 duplicate 不跑模型、悬挂到别的 run 收口）
    } finally {
      second.input.end();
      await second.entry.catch(() => 1);
    }
  };

  it.each([
    ['session/load', '续接后的第一条'],
    ['session/load', '旧进程首问'],
    ['session/resume', '续接后的第一条'],
    ['session/resume', '旧进程首问'],
  ] as const)(
    '换进程续接：%s 后新入口的第一问（「%s」）受理并真跑——修前异文报 SDK_MESSAGE_CONFLICT、同文悬挂',
    async (verb, text) => {
      await firstPromptAfterResume(verb, text);
    },
  );

  it('同进程多连接复用形：第二条连接 load 既有会话后首问受理（修前第二 face 的计数器归零，撞第一 face 的 acp-1）', async () => {
    const faux = fauxProvider({ provider: 'faux-mux-resume', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf('first-conn'), () => messageOf('second-conn')]);
    const ws = tmpDir('acp-mux-r-ws-');
    const dataDir = tmpDir('acp-mux-r-data-');
    const holder = bootAcp({ faux, model: 'faux-mux-resume/m1', ws, dataDir });
    const sockRig = await connectRig(acpSocketPath(dataDir));
    try {
      await rpcAsk(holder.input, holder.out, 'initialize', { protocolVersion: 1 });
      const created = await rpcAsk(holder.input, holder.out, 'session/new', { cwd: ws, mcpServers: [] });
      const sessionId = (created.result as { sessionId: string }).sessionId;
      expect(
        stopReasonOf(await rpcAsk(holder.input, holder.out, 'session/prompt', promptOf(sessionId, 'first-conn'))),
      ).toBe('end_turn');
      // 第二条连接 = holder 内另一枚 face（修前各 face 的幂等键计数器彼此独立）
      await sockRig.ask('initialize', { protocolVersion: 1 });
      const loaded = await sockRig.ask('session/load', { sessionId, cwd: ws, mcpServers: [] });
      expect(loaded.error).toBeUndefined();
      expect(stopReasonOf(await sockRig.ask('session/prompt', promptOf(sessionId, 'second-conn')))).toBe('end_turn');
    } finally {
      holder.input.end();
      sockRig.end();
      await holder.entry.catch(() => 1);
    }
  });

  it('faux 真发工具调用后，新入口 session/load 重放含 tool_call + tool_call_update(completed)——修前读错 durable 字段名、工具族整段不重放', async () => {
    const faux = fauxProvider({ provider: 'faux-replay', models: [{ id: 'm1' }] });
    faux.setResponses([() => toolCallMessage('call-1', 'read', { path: 'note.txt' }), () => messageOf('读到了')]);
    const ws = tmpDir('acp-replay-ws-');
    writeFileSync(join(ws, 'note.txt'), 'hello note');
    const dataDir = tmpDir('acp-replay-data-');
    const first = bootAcp({ faux, model: 'faux-replay/m1', ws, dataDir });
    await rpcAsk(first.input, first.out, 'initialize', { protocolVersion: 1 });
    const created = await rpcAsk(first.input, first.out, 'session/new', { cwd: ws, mcpServers: [] });
    const sessionId = (created.result as { sessionId: string }).sessionId;
    expect(stopReasonOf(await rpcAsk(first.input, first.out, 'session/prompt', promptOf(sessionId, '读一下')))).toBe(
      'end_turn',
    );
    first.input.end();
    await expect(first.entry).resolves.toBe(0);

    const second = bootAcp({ faux, model: 'faux-replay/m1', ws, dataDir });
    try {
      await rpcAsk(second.input, second.out, 'initialize', { protocolVersion: 1 });
      const loaded = await rpcAsk(second.input, second.out, 'session/load', { sessionId, cwd: ws, mcpServers: [] });
      expect(loaded.error).toBeUndefined();
      const lines = second.out.lines
        .map((line) => JSON.parse(line) as { method?: string; params?: { update?: Record<string, unknown> } })
        .filter((m) => m.method === 'session/update')
        .map((m) => m.params!.update!);
      expect(lines.map((u) => u.sessionUpdate)).toEqual([
        'user_message_chunk',
        'tool_call',
        'tool_call_update',
        'agent_message_chunk',
      ]);
      expect(lines[1]).toMatchObject({
        sessionUpdate: 'tool_call',
        toolCallId: 'call-1',
        name: 'read',
        status: 'pending',
        rawInput: { path: 'note.txt' },
      });
      expect(lines[2]).toMatchObject({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'completed' });
      expect(JSON.stringify(lines[2])).toContain('hello note');
    } finally {
      second.input.end();
      await second.entry.catch(() => 1);
    }
  });
});

/* ---------------- 设置位凭证就绪闸（07 ux-4 批注② / 04 模型标识解析细则同批注） ---------------- */

/**
 * 就绪闸 rig 选项。凭证就绪判据 = env 键 ∨ 凭证绑定行（modelCredentialStatus
 * 单点）——测试走 env 键：faux-acp 由 FAUX_ACP_API_KEY 供血，faux-bare 恒零凭证
 * （临时数据目录无绑定行）= 「目录在册但未就绪」对照位。
 */
interface GateRigOpts {
  /** env 面（显式注入隔离 ambient 键——{} = 全渠道未就绪的空集态形） */
  readonly env: Record<string, string>;
  /** faux 回文注入位（在场即真跑一轮 turn——session/prompt → end_turn） */
  readonly reply?: PiAssistantMessage;
  /** 数据目录预写审批策略（缺省翻档 2026-12-07 后倚旧缺省 ask 的锁显式注入——乙路 §3.2 (B) 类） */
  readonly approvalPolicy?: 'ask' | 'on-request' | 'auto-approve' | 'never';
}

/** 就绪闸起手：真装配 + 握手 + 建会话，回 session/new 的 models 块 */
async function bootGateRig(opts: GateRigOpts): Promise<{
  input: PassThrough;
  out: LineRig;
  entry: Promise<number>;
  ws: string;
  dataDir: string;
  sessionId: string;
  blocks: {
    configOptions: Array<{ id: string; currentValue: string; options: Array<{ value: string; name: string }> }>;
    _meta: Record<string, unknown>;
    modelsMeta: { currentModelId: string; availableModels: Array<{ modelId: string }> };
  };
}> {
  const faux = fauxProvider({ provider: 'faux-acp', models: [{ id: 'm1' }, { id: 'm2' }] });
  const bare = fauxProvider({ provider: 'faux-bare', models: [{ id: 'x1' }] });
  if (opts.reply !== undefined) faux.setResponses([() => opts.reply!]);
  const input = new PassThrough();
  const out = new LineRig();
  const ws = tmpDir('acp-ws-');
  const dataDir =
    opts.approvalPolicy !== undefined ? tmpDirWithAskPolicy('acp-data-', opts.approvalPolicy) : tmpDir('acp-data-');
  const entry = runAcpEntry({
    io: { input, output: out.stream },
    cwd: ws,
    dataDir,
    providers: [faux.provider, bare.provider],
    model: 'faux-acp/m1',
    env: opts.env,
    version: 'test',
  });
  await rpcAsk(input, out, 'initialize', { protocolVersion: 1 });
  const created = await rpcAsk(input, out, 'session/new', { cwd: ws, mcpServers: [] });
  const raw = created.result as {
    sessionId: string;
    configOptions: Array<{ id: string; currentValue: string; options: Array<{ value: string; name: string }> }>;
    _meta: Record<string, unknown>;
  };
  expect(Object.hasOwn(raw, 'models')).toBe(false); // 根级无自定义 models（2026-12-04 彻底收官批甲①）
  const modelsMeta = raw._meta[EXT_MODELS_KEY] as {
    currentModelId: string;
    availableModels: Array<{ modelId: string }>;
  };
  return {
    input,
    out,
    entry,
    ws,
    dataDir,
    sessionId: raw.sessionId,
    blocks: { configOptions: raw.configOptions, _meta: raw._meta, modelsMeta },
  };
}

/** JSON-RPC 错误腿投影（应答帧 error 位——data.code 为客户端机器判定位） */
function errorOf(
  frame: Record<string, unknown>,
): { code: number; message: string; data?: { code?: string } } | undefined {
  return frame.error as { code: number; message: string; data?: { code?: string; sessionId?: string } } | undefined;
}

/** durable 实证（probe 读库——入口收线后调用，写后刷盘已尽）：该会话的模型切线落账序列 */
async function committedModelsOf(dataDir: string, sessionId: string): Promise<string[]> {
  const probe = Persistence.open({
    dbPath: resolveDatabasePathIn(dataDir),
    dataDir,
    migrations: HOST_MIGRATION_TAIL,
  });
  try {
    const events = [...probe.loadSession(sessionId).log.events()];
    return events
      .filter((event) => event.type === 'session/model')
      .map((event) => (event.data as { model: string }).model);
  } finally {
    await probe.close();
  }
}

describe('ACP 入口·设置位凭证就绪闸（真装配——faux provider 全链）', () => {
  it('无凭证 spec 拒收：-32602 + 注册码入消息与 data.code；拒收不落账；连接存活续设就绪档', async () => {
    const { input, out, entry, dataDir, sessionId, blocks } = await bootGateRig({ env: { FAUX_ACP_API_KEY: 'k' } });
    try {
      // 凭证就绪过滤宇宙第四消费位（configOptions 与 _meta 模型镜像）：faux-acp 两模型在列、
      // faux-bare 零凭证全滤除；currentModelId 不过滤照实回显
      const ids = blocks.modelsMeta.availableModels.map((row) => row.modelId);
      expect(ids).toContain('faux-acp/m1');
      expect(ids).toContain('faux-acp/m2');
      expect(ids.some((id) => id.startsWith('faux-bare/'))).toBe(false);
      expect(blocks.modelsMeta.currentModelId).toBe('faux-acp/m1');

      // 语法良形、渠道目录在册、凭证双缺席 → 注册码折 -32602（连接存活——非传输面坏死）
      const rejected = errorOf(await rpcAsk(input, out, EXT_SET_MODEL_METHOD, { sessionId, modelId: 'faux-bare/x1' }));
      expect(rejected?.code).toBe(-32602);
      expect(rejected?.message).toContain('LLM_CREDENTIAL_UNCONFIGURED');
      expect(rejected?.data?.code).toBe('LLM_CREDENTIAL_UNCONFIGURED');

      // 原型链 provider 名（toString/m1、constructor/m1）同样走未就绪 -32602（收官复审扫尾批①：
      // 修前 PROVIDER_API_KEY_ENV_SPECIALS[provider] 查出函数抛 TypeError，错报成 -32603 无 data.code）
      const protoModel = errorOf(await rpcAsk(input, out, EXT_SET_MODEL_METHOD, { sessionId, modelId: 'toString/m1' }));
      expect(protoModel?.code).toBe(-32602);
      expect(protoModel?.data?.code).toBe('LLM_CREDENTIAL_UNCONFIGURED');
      const protoConfig = errorOf(
        await rpcAsk(input, out, 'session/set_config_option', {
          sessionId,
          configId: 'model',
          value: 'constructor/m1',
        }),
      );
      expect(protoConfig?.code).toBe(-32602);
      expect(protoConfig?.data?.code).toBe('LLM_CREDENTIAL_UNCONFIGURED');

      // 拒收不落账：resume 读口回读 currentModelId 仍为原档（闸先于 setSessionModel）
      const reread = (await rpcAsk(input, out, 'session/resume', { sessionId })).result as {
        _meta: Record<string, { currentModelId: string }>;
      };
      expect(reread._meta[EXT_MODELS_KEY]?.currentModelId).toBe('faux-acp/m1');

      // 连接存活证：拒收后同连接续设就绪模型——回执换档成功
      const switched = (
        await rpcAsk(input, out, 'session/set_config_option', {
          sessionId,
          configId: 'model',
          value: 'faux-acp/m2',
        })
      ).result as { configOptions: Array<{ currentValue: string }> };
      expect(switched.configOptions[0]?.currentValue).toBe('faux-acp/m2');

      input.end();
      await expect(entry).resolves.toBe(0);
      // durable 实证：库内切线序列只有随后受理的那一笔——被拒的 faux-bare/x1 不在史
      expect(await committedModelsOf(dataDir, sessionId)).toEqual(['faux-acp/m2']);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('空集态：全渠道未就绪 → availableModels 照实为空、currentModelId 照实', async () => {
    const { input, entry, blocks } = await bootGateRig({ env: {} });
    try {
      // 空集态照实（不做兜底注入）：列表空 + 当前档仍诚实呈现（缺席于列合法）
      expect(blocks.modelsMeta.availableModels).toEqual([]);
      expect(blocks.modelsMeta.currentModelId).toBe('faux-acp/m1');

      input.end();
      await expect(entry).resolves.toBe(0);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('校验序：语法段先于就绪闸（坏形报语法码而非凭证码）', async () => {
    const { input, out, entry, sessionId } = await bootGateRig({ env: {} });
    try {
      // 全渠道未就绪下送坏形 spec——报语法码而非凭证码（07 ux-4 批注②校验序）
      const bad = errorOf(await rpcAsk(input, out, EXT_SET_MODEL_METHOD, { sessionId, modelId: 'no-slash' }));
      expect(bad?.code).toBe(-32602);
      expect(bad?.message).toContain('LLM_MODEL_SPEC_INVALID');
      expect(bad?.data?.code).toBe('LLM_MODEL_SPEC_INVALID');
      expect(bad?.message).not.toContain('LLM_CREDENTIAL_UNCONFIGURED');

      input.end();
      await expect(entry).resolves.toBe(0);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('目录层不在此路执法：provider 凭证就绪的目录外 spec 照收且落账（04 模型标识解析细则批注——ACP 设置位不查目录）', async () => {
    const { input, out, entry, dataDir, sessionId } = await bootGateRig({ env: { FAUX_ACP_API_KEY: 'k' } });
    try {
      // 就绪判据只认 provider 段凭证面——模型段不在目录不构成拒收（闸不查目录；
      // 生效面另有悬空回落栈基线的既有读侧律，不属本闸射程，此处锁「照收且落账」）
      const accepted = errorOf(
        await rpcAsk(input, out, EXT_SET_MODEL_METHOD, { sessionId, modelId: 'faux-acp/ghost' }),
      );
      expect(accepted).toBeUndefined();

      // 连接存活：续设目录内就绪档照常回执
      const switched = (
        await rpcAsk(input, out, 'session/set_config_option', {
          sessionId,
          configId: 'model',
          value: 'faux-acp/m2',
        })
      ).result as { configOptions: Array<{ currentValue: string }> };
      expect(switched.configOptions[0]?.currentValue).toBe('faux-acp/m2');

      input.end();
      await expect(entry).resolves.toBe(0);
      // durable 实证：目录外 spec 的切线事件确实入库（照收 ≠ 吞掉）
      expect(await committedModelsOf(dataDir, sessionId)).toEqual(['faux-acp/ghost', 'faux-acp/m2']);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('会话不存在：两形均 -32002 + data.sessionId + data.code SESSION_NOT_FOUND，连接存活（03 篇设置位专门律①）', async () => {
    const { input, out, entry } = await bootGateRig({ env: { FAUX_ACP_API_KEY: 'k' } });
    try {
      const viaSetModel = errorOf(
        await rpcAsk(input, out, EXT_SET_MODEL_METHOD, { sessionId: 'no-such', modelId: 'faux-acp/m2' }),
      );
      expect(viaSetModel?.code).toBe(-32002);
      expect(viaSetModel?.data).toEqual({ sessionId: 'no-such', code: 'SESSION_NOT_FOUND' });
      const viaConfig = errorOf(
        await rpcAsk(input, out, 'session/set_config_option', {
          sessionId: 'no-such',
          configId: 'model',
          value: 'faux-acp/m2',
        }),
      );
      expect(viaConfig?.code).toBe(-32002);
      expect(viaConfig?.data).toEqual({ sessionId: 'no-such', code: 'SESSION_NOT_FOUND' });

      // 连接存活：同连接对在场会话的请求照常应答
      const created = await rpcAsk(input, out, 'session/new', { cwd: tmpDir('acp-ws-'), mcpServers: [] });
      expect(errorOf(created)).toBeUndefined();

      input.end();
      await expect(entry).resolves.toBe(0);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });
});

/** durable 实证：该会话的沙箱档切换落账序列（sandbox/mode 事件——最后一条胜出的 fold 源） */
async function committedModesOf(dataDir: string, sessionId: string): Promise<string[]> {
  const probe = Persistence.open({
    dbPath: resolveDatabasePathIn(dataDir),
    dataDir,
    migrations: HOST_MIGRATION_TAIL,
  });
  try {
    const events = [...probe.loadSession(sessionId).log.events()];
    return events
      .filter((event) => event.type === 'sandbox/mode')
      .map((event) => (event.data as { mode: string }).mode);
  } finally {
    await probe.close();
  }
}

/** durable 实证：该会话两轴切换落账序列（sandbox/mode 与 session/approval-policy 按落账序——模式对锁的读面） */
async function committedTierTraceOf(dataDir: string, sessionId: string): Promise<string[]> {
  const probe = Persistence.open({
    dbPath: resolveDatabasePathIn(dataDir),
    dataDir,
    migrations: HOST_MIGRATION_TAIL,
  });
  try {
    const events = [...probe.loadSession(sessionId).log.events()];
    return events
      .filter((event) => event.type === 'sandbox/mode' || event.type === 'session/approval-policy')
      .map((event) => {
        const data = event.data as { mode?: string; policy?: string; source?: string };
        return event.type === 'sandbox/mode' ? `mode:${data.mode}` : `policy:${data.policy}:${data.source}`;
      });
  } finally {
    await probe.close();
  }
}

describe('ACP 入口·会话动词错误面（真装配——03 篇 2026-12-02 会话动词错误面专门律 + 错误码表）', () => {
  /** 同数据目录重开入口（新进程形——不新建会话，只验库面读路） */
  async function bootRelayRig(
    dataDir: string,
    ws: string,
  ): Promise<{
    input: PassThrough;
    out: LineRig;
    entry: Promise<number>;
  }> {
    const faux = fauxProvider({ provider: 'faux-acp', models: [{ id: 'm1' }, { id: 'm2' }] });
    const input = new PassThrough();
    const out = new LineRig();
    const entry = runAcpEntry({
      io: { input, output: out.stream },
      cwd: ws,
      dataDir,
      providers: [faux.provider],
      model: 'faux-acp/m1',
      env: { FAUX_ACP_API_KEY: 'k' },
      version: 'test',
    });
    await rpcAsk(input, out, 'initialize', { protocolVersion: 1 });
    return { input, out, entry };
  }

  it('session/set_mode：四词映射落 durable sandbox/mode、回执 {}；词表外 -32602 不落账', async () => {
    const { input, out, entry, dataDir, sessionId } = await bootGateRig({ env: { FAUX_ACP_API_KEY: 'k' } });
    try {
      const mapping = [
        ['default', 'workspace-write'],
        ['read_only', 'read-only'],
        ['accept_edits', 'workspace-write'],
        ['dont_ask', 'danger'],
      ] as const;
      for (const [modeId] of mapping) {
        const resp = await rpcAsk(input, out, 'session/set_mode', { sessionId, modeId });
        expect(errorOf(resp)).toBeUndefined();
        expect(resp.result).toEqual({});
      }
      const bad = errorOf(await rpcAsk(input, out, 'session/set_mode', { sessionId, modeId: 'yolo' }));
      expect(bad?.code).toBe(-32602);

      input.end();
      await expect(entry).resolves.toBe(0);
      // durable 实证：四笔切换入库、词表外那笔不在史
      expect(await committedModesOf(dataDir, sessionId)).toEqual(mapping.map(([, sandbox]) => sandbox));
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('【修前红】模式对一切写者同律（2026-12-07 YOLO 模式对 Stage 2b-②——05 §1.1 / 07 L322 ⑤）：session/set_mode 进 danger 不配对（零策略事件、无确认闸）；配对态会话经 ACP 切出 danger → 恢复事件先于档位事件（跨进程续接形）', async () => {
    const { input, out, entry, dataDir, sessionId, ws } = await bootGateRig({
      env: { FAUX_ACP_API_KEY: 'k' },
      approvalPolicy: 'ask',
    }); // 缺省翻档连坐——boot 策略显式 ask（与配对目标可辨）
    // ① 进 danger：ACP 只切沙箱轴——不配对（协议面配对位 08 L333 为占位、未落码）
    const enter = await rpcAsk(input, out, 'session/set_mode', { sessionId, modeId: 'dont_ask' });
    expect(errorOf(enter)).toBeUndefined();
    expect(enter.result).toEqual({});
    input.end();
    await expect(entry).resolves.toBe(0);
    expect(await committedTierTraceOf(dataDir, sessionId)).toEqual(['mode:danger']); // 零策略事件

    // ② 会话进入配对态——两轴事件按 TUI 经 R03 确认闸的成对写入形直落 durable（异源写入形：
    // 本锁只验 ACP 写者离开 danger 的恢复腿，配对写入本体归 conversation 件测试）
    const seed = Persistence.open({ dbPath: resolveDatabasePathIn(dataDir), dataDir, migrations: HOST_MIGRATION_TAIL });
    try {
      seed
        .loadSession(sessionId)
        .log.append('session/approval-policy', { policy: MODE_PAIR_APPROVAL_POLICY, source: 'mode-pair' });
      await seed.flush();
    } finally {
      await seed.close();
    }

    // ③ 新进程形冷态首调 session/set_mode（manager.open 回落装载）→ 切出 danger：恢复腿自带
    const relay = await bootRelayRig(dataDir, ws);
    try {
      const leave = await rpcAsk(relay.input, relay.out, 'session/set_mode', { sessionId, modeId: 'read_only' });
      expect(errorOf(leave)).toBeUndefined();
      expect(leave.result).toEqual({}); // 协议动词结果形沿旧（既有锁同形）——恢复写入不进回执
    } finally {
      relay.input.end();
      await relay.entry.catch(() => 1);
    }
    expect(await relay.entry).toBe(0);
    expect(await committedTierTraceOf(dataDir, sessionId)).toEqual([
      'mode:danger',
      `policy:${MODE_PAIR_APPROVAL_POLICY}:mode-pair`, // 配对态事件（期望按单源常量拼）
      'policy:ask:mode-pair', // 先策略恢复（最近 explicit 缺席 → boot 解析值 ask）
      'mode:read-only', // 后档位
    ]);
  });
  // 码面冷读甲路 F1（ACP 同形推断存活）——非缺省 boot 下锁基线活读：boot never 的会话在配对态切出 danger → 恢复为 never（变异硬编码 ask 即红）
  it('【修前红·变异】ACP 写者基线活读：boot approvalPolicy=never 的会话在配对态切出 danger → 恢复事件值 = never（跨进程续接形）', async () => {
    const { input, out, entry, dataDir, sessionId, ws } = await bootGateRig({
      env: { FAUX_ACP_API_KEY: 'k' },
      approvalPolicy: 'never',
    }); // boot 策略 never（非缺省——变异硬编码 ask 即红）
    // ① 进 danger：ACP 只切沙箱轴——不配对（协议面配对位 08 L333 为占位、未落码）
    const enter = await rpcAsk(input, out, 'session/set_mode', { sessionId, modeId: 'dont_ask' });
    expect(errorOf(enter)).toBeUndefined();
    expect(enter.result).toEqual({});
    input.end();
    await expect(entry).resolves.toBe(0);
    expect(await committedTierTraceOf(dataDir, sessionId)).toEqual(['mode:danger']); // 零策略事件

    // ② 会话进入配对态——两轴事件按 TUI 经 R03 确认闸的成对写入形直落 durable（异源写入形：
    // 本锁只验 ACP 写者离开 danger 的恢复腿，配对写入本体归 conversation 件测试）
    const seed = Persistence.open({ dbPath: resolveDatabasePathIn(dataDir), dataDir, migrations: HOST_MIGRATION_TAIL });
    try {
      seed
        .loadSession(sessionId)
        .log.append('session/approval-policy', { policy: MODE_PAIR_APPROVAL_POLICY, source: 'mode-pair' });
      await seed.flush();
    } finally {
      await seed.close();
    }

    // ③ 新进程形冷态首调 session/set_mode（manager.open 回落装载）→ 切出 danger：恢复腿自带
    const relay = await bootRelayRig(dataDir, ws);
    try {
      const leave = await rpcAsk(relay.input, relay.out, 'session/set_mode', { sessionId, modeId: 'read_only' });
      expect(errorOf(leave)).toBeUndefined();
      expect(leave.result).toEqual({}); // 协议动词结果形沿旧（既有锁同形）——恢复写入不进回执
    } finally {
      relay.input.end();
      await relay.entry.catch(() => 1);
    }
    expect(await relay.entry).toBe(0);
    expect(await committedTierTraceOf(dataDir, sessionId)).toEqual([
      'mode:danger',
      `policy:${MODE_PAIR_APPROVAL_POLICY}:mode-pair`, // 配对态事件（期望按单源常量拼）
      'policy:never:mode-pair', // 先策略恢复（最近 explicit 缺席 → boot 解析值 never——变异硬编码 ask 即红）
      'mode:read-only', // 后档位
    ]);
  });

  it('会话不存在：resume / set_mode / 设置位两形 / prompt / load 同码同形（-32002 + data.sessionId + data.code），连接存活', async () => {
    const { input, out, entry, ws } = await bootGateRig({ env: { FAUX_ACP_API_KEY: 'k' } });
    try {
      const expects = [
        ['session/resume', { sessionId: 'no-such' }],
        ['session/set_mode', { sessionId: 'no-such', modeId: 'read_only' }],
        [EXT_SET_MODEL_METHOD, { sessionId: 'no-such', modelId: 'faux-acp/m2' }],
        ['session/set_config_option', { sessionId: 'no-such', configId: 'model', value: 'faux-acp/m2' }],
        ['session/prompt', { sessionId: 'no-such', prompt: [{ type: 'text', text: 'q' }] }],
        ['session/load', { sessionId: 'no-such', cwd: ws, mcpServers: [] }],
      ] as const;
      for (const [method, params] of expects) {
        const resp = await rpcAsk(input, out, method, params);
        expect(errorOf(resp)?.code, method).toBe(-32002);
        expect(errorOf(resp)?.data, method).toEqual({ sessionId: 'no-such', code: 'SESSION_NOT_FOUND' });
        expect(resp.result, method).toBeUndefined();
      }

      // 连接存活：同连接新建会话照常回执
      const created = await rpcAsk(input, out, 'session/new', { cwd: tmpDir('acp-ws-'), mcpServers: [] });
      expect(errorOf(created)).toBeUndefined();

      input.end();
      await expect(entry).resolves.toBe(0);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('session/resume：mcpServers 非空与对象形 -32602（与 new·load 同拒收形）；在场会话回执携 models 块、不带根级 sessionId', async () => {
    const { input, out, entry, sessionId, blocks } = await bootGateRig({ env: { FAUX_ACP_API_KEY: 'k' } });
    try {
      for (const mcpServers of [[{ name: 'x', command: 'y' }], {}]) {
        const rejected = errorOf(await rpcAsk(input, out, 'session/resume', { sessionId, mcpServers }));
        expect(rejected?.code).toBe(-32602);
      }
      const resumed = (await rpcAsk(input, out, 'session/resume', { sessionId })).result as {
        sessionId?: string;
        configOptions: unknown;
        _meta: Record<string, unknown>;
      };
      expect(resumed.sessionId).toBeUndefined(); // 官方 ResumeSessionResponse 无此键（2026-12-03 批戊）
      expect(Object.hasOwn(resumed, 'models')).toBe(false); // 根级 models 撤除（2026-12-04 甲①）
      expect(resumed._meta[EXT_MODELS_KEY]).toEqual(blocks.modelsMeta);
      expect(resumed.configOptions).toEqual(blocks.configOptions);

      input.end();
      await expect(entry).resolves.toBe(0);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('session/list 标题走读路合并单源：首问快照兜底、显式题优先（05 §9 分家③——装配位不各自手写 ?? 链）', async () => {
    const reply = {
      role: 'assistant',
      content: [{ type: 'text', text: 'ok-from-faux' }],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
      stopReason: 'stop',
      timestamp: 1,
    } as unknown as PiAssistantMessage;
    const first = await bootGateRig({ env: { FAUX_ACP_API_KEY: 'k' }, reply });
    const { dataDir, ws, sessionId } = first;
    try {
      // 真跑一轮 turn：首问经 ACP 面落库 → 首问快照物化在专列（写路源头净化——控制字节不入列）
      const turn = await rpcAsk(first.input, first.out, 'session/prompt', {
        sessionId,
        prompt: [{ type: 'text', text: '首问快照题\u0007' }],
      });
      expect(turn.result).toEqual({ stopReason: 'end_turn' });
      first.input.end();
      await expect(first.entry).resolves.toBe(0);
    } finally {
      first.input.end();
      await first.entry.catch(() => 1);
    }

    // 无显式题：清单标题 = 首问快照（新进程形重开读库行）
    const summary = await bootRelayRig(dataDir, ws);
    try {
      const listed = (await rpcAsk(summary.input, summary.out, 'session/list', {})).result as {
        sessions: Array<{ sessionId: string; title?: string }>;
      };
      expect(listed.sessions.find((item) => item.sessionId === sessionId)?.title).toBe('首问快照题');
      summary.input.end();
      await expect(summary.entry).resolves.toBe(0);
    } finally {
      summary.input.end();
      await summary.entry.catch(() => 1);
    }

    // 显式题（/rename 面同列——probe 直写模拟）优先于首问快照
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    probe.updateSessionTitle(sessionId, '显式题');
    await probe.close();
    const explicit = await bootRelayRig(dataDir, ws);
    try {
      const listed = (await rpcAsk(explicit.input, explicit.out, 'session/list', {})).result as {
        sessions: Array<{ sessionId: string; title?: string }>;
      };
      expect(listed.sessions.find((item) => item.sessionId === sessionId)?.title).toBe('显式题');
      explicit.input.end();
      await expect(explicit.entry).resolves.toBe(0);
    } finally {
      explicit.input.end();
      await explicit.entry.catch(() => 1);
    }
  });

  it('session/list：零事件会话不在列；在列行 cwd = 会话工作区根、updatedAt = ISO 8601；title 经读路单源合并与净化（05 §9）', async () => {
    const first = await bootGateRig({ env: { FAUX_ACP_API_KEY: 'k' } });
    const { dataDir, ws, sessionId } = first;
    try {
      // 铸后尚无事件的空会话不在列——会话行随首事件落库（createSession 零 I/O 是
      // 既有设计：行未落库，库面清单自然读不到）
      const empty = (await rpcAsk(first.input, first.out, 'session/list', {})).result as {
        sessions: Array<{ sessionId: string }>;
      };
      expect(empty.sessions.some((item) => item.sessionId === sessionId)).toBe(false);

      // 首事件落库（set_mode 落 durable sandbox/mode）之后在列
      expect(
        errorOf(await rpcAsk(first.input, first.out, 'session/set_mode', { sessionId, modeId: 'read_only' })),
      ).toBeUndefined();
      const listed = (await rpcAsk(first.input, first.out, 'session/list', {})).result as {
        sessions: Array<{ sessionId: string; cwd?: string; title?: string; updatedAt?: string }>;
      };
      const row = listed.sessions.find((item) => item.sessionId === sessionId);
      expect(row?.cwd).toBe(canonicalWorkspaceRoot(ws)); // 官方 SessionInfo.cwd 必携位
      expect(row?.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/); // 官方类型 = ISO 8601
      expect(Date.parse(row!.updatedAt!)).toBeGreaterThan(0);
      expect(row?.title).toBeUndefined(); // 新会话无标题——诚实缺席（不回空串或 null）

      first.input.end();
      await expect(first.entry).resolves.toBe(0);

      // 异源写落库的脏题（旧码/导入形——读位净化兜底面）：控制字节 + ANSI 逃逸序列
      // 剥净后外发；显式题优先于首问快照（sessionDisplayTitleOf 合并单源）
      const probe = Persistence.open({
        dbPath: resolveDatabasePathIn(dataDir),
        dataDir,
        migrations: HOST_MIGRATION_TAIL,
      });
      probe.updateSessionTitle(sessionId, '\u0007脏题\u001b[31m');
      await probe.close();
    } finally {
      first.input.end();
      await first.entry.catch(() => 1);
    }

    // 新进程形重开（同数据目录）：读路走库行
    const dirty = await bootRelayRig(dataDir, ws);
    try {
      const listed = (await rpcAsk(dirty.input, dirty.out, 'session/list', {})).result as {
        sessions: Array<{ sessionId: string; title?: string }>;
      };
      expect(listed.sessions.find((item) => item.sessionId === sessionId)?.title).toBe('脏题');
      dirty.input.end();
      await expect(dirty.entry).resolves.toBe(0);
    } finally {
      dirty.input.end();
      await dirty.entry.catch(() => 1);
    }

    // 净化归空（零宽/控制-only 题——不可见形态）诚实缺席，不外发空串
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    probe.updateSessionTitle(sessionId, '\u001b[31m\u0007');
    await probe.close();
    const blank = await bootRelayRig(dataDir, ws);
    try {
      const resp = await rpcAsk(blank.input, blank.out, 'session/list', {});
      const row = (resp.result as { sessions: Array<{ sessionId: string; title?: string }> }).sessions.find(
        (item) => item.sessionId === sessionId,
      );
      expect(row).toBeDefined();
      expect(row?.title).toBeUndefined();
      blank.input.end();
      await expect(blank.entry).resolves.toBe(0);
    } finally {
      blank.input.end();
      await blank.entry.catch(() => 1);
    }
  });
});

describe('ACP 入口·session/list 官方契约形与能力位转报（真装配——03 篇 2026-12-02 能力位转报批注）', () => {
  type ListRow = { sessionId: string; cwd: string; title?: string; updatedAt: string };
  type ListResult = { sessions: ListRow[]; nextCursor?: string };

  /** 起一个入口并握手（不建会话——会话按用例需要以指定 cwd 铸造） */
  async function bootListRig(dataDir?: string): Promise<{
    input: PassThrough;
    out: LineRig;
    entry: Promise<number>;
    dataDir: string;
  }> {
    const faux = fauxProvider({ provider: 'faux-acp', models: [{ id: 'm1' }, { id: 'm2' }] });
    const input = new PassThrough();
    const out = new LineRig();
    const dir = dataDir ?? tmpDir('acp-list-data-');
    const entry = runAcpEntry({
      io: { input, output: out.stream },
      cwd: tmpDir('acp-list-ws-'),
      dataDir: dir,
      providers: [faux.provider],
      model: 'faux-acp/m1',
      env: {},
      version: 'test',
    });
    await rpcAsk(input, out, 'initialize', { protocolVersion: 1 });
    return { input, out, entry, dataDir: dir };
  }

  /** 在指定 cwd 铸会话并落首事件（set_mode 落 durable sandbox/mode——会话行随首事件落库） */
  async function mintRootedSession(input: PassThrough, out: LineRig, cwd: string): Promise<string> {
    const created = await rpcAsk(input, out, 'session/new', { cwd });
    expect(errorOf(created)).toBeUndefined();
    const sessionId = (created.result as { sessionId: string }).sessionId;
    expect(errorOf(await rpcAsk(input, out, 'session/set_mode', { sessionId, modeId: 'read_only' }))).toBeUndefined();
    return sessionId;
  }

  /** 入口收线后以 probe 直写会话行（预落行形——registerSessionRow，行在库、零事件） */
  async function registerRows(
    dataDir: string,
    rows: Array<{ id: string; workspaceRoot?: string; title?: string; origin?: 'conversation' | 'import' }>,
  ): Promise<void> {
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    for (const row of rows) {
      probe.store.registerSessionRow(row.id, {
        origin: row.origin ?? 'conversation',
        parentId: undefined,
        seedLength: 0,
        workspaceRoot: row.workspaceRoot,
        title: row.title,
      });
    }
    await probe.close();
  }

  it('initialize 声明 sessionCapabilities.resume·list（装配恒注入两腿——声明 ⇔ 受理）', async () => {
    const { input, out, entry } = await bootListRig();
    try {
      const again = await rpcAsk(input, out, 'initialize', { protocolVersion: 1 });
      const caps = (again.result as { agentCapabilities: { sessionCapabilities?: unknown } }).agentCapabilities
        .sessionCapabilities;
      expect(caps).toEqual({ resume: {}, list: {} });
      // 声明即可达：resume 与 list 在同一连接受理
      expect(errorOf(await rpcAsk(input, out, 'session/list', {}))).toBeUndefined();
      expect(errorOf(await rpcAsk(input, out, 'session/resume', { sessionId: 'no-such' }))?.code).toBe(-32002);
      input.end();
      await expect(entry).resolves.toBe(0);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('cwd 过滤：非 git 目录按字面精确匹配——父目录过滤看不到子目录会话、子目录过滤看不到父目录会话（后果④）', async () => {
    const wsA = tmpDir('acp-list-a-');
    const wsB = tmpDir('acp-list-b-');
    const { input, out, entry } = await bootListRig();
    try {
      const a = await mintRootedSession(input, out, wsA);
      const b = await mintRootedSession(input, out, wsB);
      const sub = await mintRootedSession(input, out, join(wsA, 'sub'));

      const viaA = (await rpcAsk(input, out, 'session/list', { cwd: wsA })).result as ListResult;
      expect(viaA.sessions.map((row) => row.sessionId)).toEqual([a]);
      expect(viaA.sessions[0]?.cwd).toBe(wsA);
      const viaSub = (await rpcAsk(input, out, 'session/list', { cwd: join(wsA, 'sub') })).result as ListResult;
      expect(viaSub.sessions.map((row) => row.sessionId)).toEqual([sub]);
      expect(viaSub.sessions[0]?.cwd).toBe(join(wsA, 'sub'));

      // 无过滤：三会在列（行 cwd = 各自的根）
      const all = (await rpcAsk(input, out, 'session/list', {})).result as ListResult;
      expect(all.sessions.map((row) => row.sessionId).sort()).toEqual([a, b, sub].sort());
      expect(all.nextCursor).toBeUndefined();
      input.end();
      await expect(entry).resolves.toBe(0);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('cwd 过滤：git 仓库内各子目录与各 worktree 归并到主仓库根——同根互见，行 cwd 报归一后的根（后果①②）', async () => {
    const base = tmpDir('acp-list-git-');
    const mainRoot = join(base, 'main');
    const mainGit = join(mainRoot, '.git');
    // worktree 夹具（git 结构手摆——workspace.test.ts 同式）：.git 文件指 gitdir，commondir 指主 .git
    mkdirSync(join(mainGit, 'worktrees', 'wt'), { recursive: true });
    writeFileSync(join(mainGit, 'worktrees', 'wt', 'commondir'), '../..');
    const wtRoot = join(base, 'wt');
    mkdirSync(wtRoot, { recursive: true });
    writeFileSync(join(wtRoot, '.git'), `gitdir: ${join(mainGit, 'worktrees', 'wt')}\n`);
    const expectedRoot = realpathSync(mainRoot);

    const { input, out, entry } = await bootListRig();
    try {
      const inMain = await mintRootedSession(input, out, mainRoot);
      const inSub = await mintRootedSession(input, out, join(mainRoot, 'pkg'));
      const inWorktree = await mintRootedSession(input, out, wtRoot);
      const every = [inMain, inSub, inWorktree].sort();

      // 以主仓根、主仓子目录（含不存在的深层）、worktree 任一为过滤位——三会皆可见、同根
      for (const filter of [mainRoot, join(mainRoot, 'pkg', 'deep'), wtRoot]) {
        const listed = (await rpcAsk(input, out, 'session/list', { cwd: filter })).result as ListResult;
        expect(listed.sessions.map((row) => row.sessionId).sort(), filter).toEqual(every);
        expect([...new Set(listed.sessions.map((row) => row.cwd))], filter).toEqual([expectedRoot]);
      }
      // 别处的非 git 目录为过滤位：三者皆不可见
      const elsewhere = (await rpcAsk(input, out, 'session/list', { cwd: tmpDir('acp-list-else-') }))
        .result as ListResult;
      expect(elsewhere).toEqual({ sessions: [] });
      input.end();
      await expect(entry).resolves.toBe(0);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('无根行：cwd 报本进程工作区锚（webui / 导入会话两源之一在此以导入形代表）；带 cwd 过滤时不出现', async () => {
    const first = await bootListRig();
    const wsX = tmpDir('acp-list-x-');
    const rooted = await mintRootedSession(first.input, first.out, wsX);
    first.input.end();
    await first.entry.catch(() => 1);
    await registerRows(first.dataDir, [{ id: 'rootless-import', origin: 'import', title: '导入会话' }]);

    const relay = await bootListRig(first.dataDir);
    try {
      const anchor = canonicalWorkspaceRoot(); // 本进程工作区锚（无自有根的会话在本进程的工具工作目录）
      const all = (await rpcAsk(relay.input, relay.out, 'session/list', {})).result as ListResult;
      const rootless = all.sessions.find((row) => row.sessionId === 'rootless-import');
      expect(rootless).toMatchObject({ sessionId: 'rootless-import', cwd: anchor, title: '导入会话' });
      expect(rootless?.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/); // ISO 8601
      expect(all.sessions.some((row) => row.sessionId === rooted)).toBe(true);

      // 以锚为过滤位：无根行不与过滤位比对——不出现（本数据目录内以锚为根的会话亦无）
      const viaAnchor = (await rpcAsk(relay.input, relay.out, 'session/list', { cwd: anchor })).result as ListResult;
      expect(viaAnchor.sessions.some((row) => row.sessionId === 'rootless-import')).toBe(false);
      // 以有根会话的根为过滤位：只见该会话
      const viaX = (await rpcAsk(relay.input, relay.out, 'session/list', { cwd: wsX })).result as ListResult;
      expect(viaX.sessions.map((row) => row.sessionId)).toEqual([rooted]);
      relay.input.end();
      await expect(relay.entry).resolves.toBe(0);
    } finally {
      relay.input.end();
      await relay.entry.catch(() => 1);
    }
  });

  it('cursor 分页：每页至多 100 行、nextCursor 续页、末页缺席、无重复无漏项；坏游标 -32602 不带 data', async () => {
    const first = await bootListRig();
    first.input.end();
    await first.entry.catch(() => 1);
    const pageRoot = tmpDir('acp-list-page-');
    const ids = Array.from({ length: 101 }, (_, i) => `page-${String(i).padStart(3, '0')}`);
    const otherRoot = tmpDir('acp-list-other-');
    const otherIds = ['other-a', 'other-b', 'other-c'];
    // 另一根的三行先登记——updated_at 不晚于本根各行，排序落在本根行之下（同刻按 id 倒序：
    // 'other-' < 'page-'），故在游标之后可见
    await registerRows(first.dataDir, [
      ...otherIds.map((id) => ({ id, workspaceRoot: otherRoot })),
      ...ids.map((id) => ({ id, workspaceRoot: pageRoot })),
    ]);

    const relay = await bootListRig(first.dataDir);
    try {
      const page1 = (await rpcAsk(relay.input, relay.out, 'session/list', { cwd: pageRoot })).result as ListResult;
      expect(page1.sessions).toHaveLength(100);
      expect(typeof page1.nextCursor).toBe('string');
      const page2 = (await rpcAsk(relay.input, relay.out, 'session/list', { cwd: pageRoot, cursor: page1.nextCursor }))
        .result as ListResult;
      expect(page2.sessions).toHaveLength(1);
      expect(page2.nextCursor).toBeUndefined(); // 末页缺席
      // 两页并集 = 本根全量 101、无重复（updated_at DESC, id DESC 键集分页）
      expect([...page1.sessions, ...page2.sessions].map((row) => row.sessionId).sort()).toEqual(ids);
      expect(page1.sessions.every((row) => row.cwd === pageRoot)).toBe(true);
      // cwd 与 cursor 并携 = AND：同一游标不带过滤续页，得本根余下的一行 + 另一根的三行
      const page2Unfiltered = (await rpcAsk(relay.input, relay.out, 'session/list', { cursor: page1.nextCursor }))
        .result as ListResult;
      expect(page2Unfiltered.sessions.map((row) => row.sessionId).sort()).toEqual(
        [...page2.sessions.map((row) => row.sessionId), ...otherIds].sort(),
      );

      // 坏游标：请求侧坏参 -32602 不带 data（不外泄库面的存储损坏码）——四种坏形
      for (const cursor of ['garbage', '5:', ':abc', '1:2:3']) {
        const bad = await rpcAsk(relay.input, relay.out, 'session/list', { cwd: pageRoot, cursor });
        expect(errorOf(bad)?.code, cursor).toBe(-32602);
        expect(errorOf(bad)?.data, cursor).toBeUndefined();
        expect(errorOf(bad)?.message, cursor).toContain('nextCursor');
      }
      // 连接存活
      expect(errorOf(await rpcAsk(relay.input, relay.out, 'session/list', { cursor: null }))).toBeUndefined();
      relay.input.end();
      await expect(relay.entry).resolves.toBe(0);
    } finally {
      relay.input.end();
      await relay.entry.catch(() => 1);
    }
  });

  it('cwd 过滤：submodule 会话的根是 gitdir 实身——经 submodule 工作目录可命中，以行 cwd 回作过滤位则落到父仓库根（后果③）', async () => {
    const base = tmpDir('acp-list-sub-');
    const parentRoot = join(base, 'parent');
    // submodule 夹具（git 实写形）：父仓 .git 目录 + modules gitdir（无 commondir），
    // submodule 工作目录的 .git 文件写相对 gitdir
    const subGitdir = join(parentRoot, '.git', 'modules', 'sub');
    mkdirSync(subGitdir, { recursive: true });
    const subRoot = join(parentRoot, 'sub');
    mkdirSync(subRoot, { recursive: true });
    writeFileSync(join(subRoot, '.git'), 'gitdir: ../.git/modules/sub\n');

    const { input, out, entry } = await bootListRig();
    try {
      const inParent = await mintRootedSession(input, out, parentRoot);
      const inSub = await mintRootedSession(input, out, subRoot);

      // 经 submodule 工作目录过滤：只见 submodule 会话；行 cwd = gitdir 实身
      const viaSub = (await rpcAsk(input, out, 'session/list', { cwd: subRoot })).result as ListResult;
      expect(viaSub.sessions.map((row) => row.sessionId)).toEqual([inSub]);
      const subCwd = viaSub.sessions[0]?.cwd;
      expect(subCwd).toBe(realpathSync(subGitdir));

      // 以行的 cwd（gitdir 实身）回作过滤位：再归一落到父仓库根——不见 submodule 会话、只见父仓会话
      const viaRowCwd = (await rpcAsk(input, out, 'session/list', { cwd: subCwd })).result as ListResult;
      expect(viaRowCwd.sessions.map((row) => row.sessionId)).toEqual([inParent]);
      // 无过滤：两者皆在列
      const all = (await rpcAsk(input, out, 'session/list', {})).result as ListResult;
      expect(all.sessions.map((row) => row.sessionId).sort()).toEqual([inParent, inSub].sort());
      input.end();
      await expect(entry).resolves.toBe(0);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('cwd 归一失败（悬空 gitdir）：-32602 不带 data——请求侧可修正，不报成服务端故障', async () => {
    const dangling = tmpDir('acp-list-dangling-');
    writeFileSync(join(dangling, '.git'), 'gitdir: ../nowhere/worktrees/x\n');
    const { input, out, entry } = await bootListRig();
    try {
      const resp = await rpcAsk(input, out, 'session/list', { cwd: dangling });
      expect(resp.result).toBeUndefined();
      expect(errorOf(resp)?.code).toBe(-32602);
      expect(errorOf(resp)?.data).toBeUndefined();
      expect(errorOf(resp)?.message).toContain('cwd 无法解析为工作区根');
      input.end();
      await expect(entry).resolves.toBe(0);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });
});

/* ---------------- 审批与受理边界勘正（03 §10.6 2026-12-03 批——真组合根回归锁） ---------------- */

/** 解析出站行里的 session/request_permission 请求列表 */
function permissionRequestsOf(lines: readonly string[]): Array<{
  id: string;
  sessionId?: string;
  toolCall?: { toolCallId?: string; title?: string; kind?: string; rawInput?: unknown };
  options?: Array<{ optionId: string; kind: string }>;
}> {
  const out: Array<{
    id: string;
    sessionId?: string;
    toolCall?: { toolCallId?: string; title?: string; kind?: string; rawInput?: unknown };
    options?: Array<{ optionId: string; kind: string }>;
  }> = [];
  for (const line of lines) {
    let msg: {
      id?: string;
      method?: string;
      params?: {
        sessionId?: string;
        toolCall?: { toolCallId?: string; title?: string; kind?: string; rawInput?: unknown };
        options?: Array<{ optionId: string; kind: string }>;
      };
    };
    try {
      msg = JSON.parse(line) as typeof msg;
    } catch {
      continue;
    }
    if (msg.method === 'session/request_permission' && typeof msg.id === 'string') {
      out.push({
        id: msg.id,
        sessionId: msg.params?.sessionId,
        toolCall: msg.params?.toolCall,
        options: msg.params?.options,
      });
    }
  }
  return out;
}

/** durable 实证（入口收线后读库）：会话全部事件快照 */
async function durableEventsOf(
  dataDir: string,
  sessionId: string,
): Promise<Array<{ type: string; data: Record<string, unknown> }>> {
  const probe = Persistence.open({
    dbPath: resolveDatabasePathIn(dataDir),
    dataDir,
    migrations: HOST_MIGRATION_TAIL,
  });
  try {
    return [...probe.loadSession(sessionId).log.events()].map((event) => ({
      type: event.type,
      data: (event.data ?? {}) as Record<string, unknown>,
    }));
  } finally {
    await probe.close();
  }
}

describe('ACP 入口·审批与受理边界勘正（真组合根——03 §10.6 2026-12-03 批）', () => {
  /** 出站 session/update 里某 toolCallId 的状态帧序（call:<status> | <status> | progress | terminal） */
  function toolStatusSeqOf(lines: readonly string[], toolCallId: string): string[] {
    return lines
      .map((line) => JSON.parse(line) as { method?: string; params?: { update?: Record<string, unknown> } })
      .filter((m) => m.method === 'session/update' && m.params?.update?.toolCallId === toolCallId)
      .map((m) => {
        const u = m.params!.update!;
        if (u.sessionUpdate === 'tool_call') return `call:${String(u.status)}`;
        if (u.status !== undefined) return String(u.status);
        return u.content !== undefined ? 'result' : 'progress';
      });
  }

  it('丁③：faux 工具调用 pending → in_progress → completed（守门放行才转执行中——修前 pending 与 in_progress 紧邻双发）', async () => {
    const faux = fauxProvider({ provider: 'faux-admit-seq', models: [{ id: 'm1' }] });
    faux.setResponses([() => toolCallMessage('call-seq', 'read', { path: 'note.txt' }), () => messageOf('读到了')]);
    const ws = tmpDir('acp-admit-seq-ws-');
    const dataDir = tmpDir('acp-admit-seq-data-');
    writeFileSync(join(ws, 'note.txt'), 'hello note'); // read 工具须命中真文件——缺席即 isError（终态 failed）
    const rig = bootAcp({ faux, model: 'faux-admit-seq/m1', ws, dataDir });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const created = await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] });
      const sessionId = (created.result as { sessionId: string }).sessionId;
      expect(stopReasonOf(await rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '读文件')))).toBe(
        'end_turn',
      );
      expect(toolStatusSeqOf(rig.out.lines, 'call-seq')).toEqual(['call:pending', 'in_progress', 'completed']);
      // 纯活体词不落 durable（04 §2 / 05 §7 分层不变式）
      expect((await durableEventsOf(dataDir, sessionId)).map((e) => e.type)).not.toContain('tool_execution_admitted');
    } finally {
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('丁③：审批等待期工具调用恒 pending（官方 pending = 等待审批）；客户端批准后才 in_progress → completed', async () => {
    const faux = fauxProvider({ provider: 'faux-admit-gate', models: [{ id: 'm1' }] });
    faux.setResponses([
      () => toolCallMessage('call-gated', 'write', { path: 'gated.txt', content: 'hi' }),
      () => messageOf('写入完成'),
    ]);
    const ws = tmpDir('acp-admit-gate-ws-');
    const dataDir = tmpDirWithAskPolicy('acp-admit-gate-data-');
    const rig = bootAcp({ faux, model: 'faux-admit-gate/m1', ws, dataDir });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const created = await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] });
      const sessionId = (created.result as { sessionId: string }).sessionId;
      const prompt = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '写文件'));
      await waitFor(() => permissionRequestsOf(rig.out.lines).length >= 1);
      // 审批挂起中：只有 pending——修前此刻已是 in_progress（审批等待被呈现为执行中）
      expect(toolStatusSeqOf(rig.out.lines, 'call-gated')).toEqual(['call:pending']);
      const req = permissionRequestsOf(rig.out.lines)[0]!;
      rig.input.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { outcome: { outcome: 'selected', optionId: 'allow-once' } } })}\n`,
      );
      expect(stopReasonOf(await prompt)).toBe('end_turn');
      expect(toolStatusSeqOf(rig.out.lines, 'call-gated')).toEqual(['call:pending', 'in_progress', 'completed']);
    } finally {
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('丁③：in_progress 先于执行完成到达——放行信号缺席时面上的「终态先于放行则补发」兜底不得掩盖（长时 bash 执行期间 in_progress 已到、completed 未到）', async () => {
    // 变异自证坐实：面上序列 [pending, in_progress, completed] 在「管道不发 admitted、由终态兜底补
    // in_progress」时逐字相同——须以「in_progress 到达时执行尚未完成」这一时序事实判别放行信号真发
    const faux = fauxProvider({ provider: 'faux-admit-timing', models: [{ id: 'm1' }] });
    faux.setResponses([() => toolCallMessage('call-slow', 'bash', { command: 'sleep 1.2' }), () => messageOf('跑完')]);
    const ws = tmpDir('acp-admit-timing-ws-');
    const dataDir = tmpDirWithAskPolicy('acp-admit-timing-data-');
    const rig = bootAcp({ faux, model: 'faux-admit-timing/m1', ws, dataDir });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const sessionId = (
        (await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] })).result as { sessionId: string }
      ).sessionId;
      const prompt = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '跑慢命令'));
      // bash 缺省档走审批——放行本次（装配策略若免问则零请求：两条件取先到者）
      await waitFor(
        () =>
          permissionRequestsOf(rig.out.lines).length >= 1 ||
          toolStatusSeqOf(rig.out.lines, 'call-slow').includes('in_progress'),
      );
      const req = permissionRequestsOf(rig.out.lines)[0];
      if (req !== undefined)
        rig.input.write(
          `${JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { outcome: { outcome: 'selected', optionId: 'allow-once' } } })}\n`,
        );
      // in_progress 到达的这一拍：命令还要跑约 1.2s——completed 尚未到达
      await waitFor(() => toolStatusSeqOf(rig.out.lines, 'call-slow').includes('in_progress'));
      expect(toolStatusSeqOf(rig.out.lines, 'call-slow')).toEqual(['call:pending', 'in_progress']);
      expect(stopReasonOf(await prompt)).toBe('end_turn');
      expect(toolStatusSeqOf(rig.out.lines, 'call-slow')).toEqual(['call:pending', 'in_progress', 'completed']); // 命令真跑完
    } finally {
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('丁③：审批被拒的工具调用全程 pending、直转 failed——零 in_progress（被拒的调用从未执行中）', async () => {
    const faux = fauxProvider({ provider: 'faux-admit-rej', models: [{ id: 'm1' }] });
    faux.setResponses([
      () => toolCallMessage('call-rejected', 'write', { path: 'rejected.txt', content: 'x' }),
      () => messageOf('收到拒绝结果'),
    ]);
    const ws = tmpDir('acp-admit-rej-ws-');
    const dataDir = tmpDirWithAskPolicy('acp-admit-rej-data-');
    const rig = bootAcp({ faux, model: 'faux-admit-rej/m1', ws, dataDir });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const created = await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] });
      const sessionId = (created.result as { sessionId: string }).sessionId;
      const prompt = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '写文件'));
      await waitFor(() => permissionRequestsOf(rig.out.lines).length >= 1);
      const req = permissionRequestsOf(rig.out.lines)[0]!;
      rig.input.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { outcome: { outcome: { outcome: 'rejected' } } } })}\n`,
      );
      expect(stopReasonOf(await prompt)).toBe('end_turn');
      expect(toolStatusSeqOf(rig.out.lines, 'call-rejected')).toEqual(['call:pending', 'failed']);
    } finally {
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('机制层同抑（2026-12-05 YOLO 线 Stage 2b-①——04 L344 主控补充注 ①）：有草案形危险命令（git stash drop）的 request_permission 无 allow_always 档', async () => {
    // `git stash drop` 剥得出词干（git stash）——修前 ask 携 suggestedEntry，ACP 面照出
    // 「始终允许」档，客户端选它即 always + 落表前缀规则绕过判据四；守门 ask 不携草案后
    // 全部应答者面同抑（不靠面板自觉）
    const faux = fauxProvider({ provider: 'faux-perm-danger', models: [{ id: 'm1' }] });
    faux.setResponses([
      () => toolCallMessage('call-danger', 'bash', { command: 'git stash drop' }),
      () => messageOf('已处理'),
    ]);
    const ws = tmpDir('acp-perm-danger-ws-');
    const dataDir = tmpDirWithAskPolicy('acp-perm-danger-data-');
    const rig = bootAcp({ faux, model: 'faux-perm-danger/m1', ws, dataDir });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const sessionId = (
        (await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] })).result as { sessionId: string }
      ).sessionId;
      const prompt = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '清理储藏'));
      await waitFor(() => permissionRequestsOf(rig.out.lines).length >= 1);
      const req = permissionRequestsOf(rig.out.lines)[0]!;
      expect(req.toolCall?.toolCallId).toBe('call-danger');
      expect(req.options?.map((o) => o.kind)).toEqual(['allow_once', 'reject_once']); // 修前红：首档 allow_always
      // 拒绝——不依赖本机沙箱后端真跑
      rig.input.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { outcome: { outcome: 'selected', optionId: 'reject-once' } } })}\n`,
      );
      expect(stopReasonOf(await prompt)).toBe('end_turn');
    } finally {
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('批甲：faux 工具调用 request_permission 的 toolCallId 与前序 tool_call 等值并携 kind / rawInput；升权 ask 携 toolCall 明细（2026-12-05 YOLO 线 Stage 2b-① 断言随改）', async () => {
    const faux = fauxProvider({ provider: 'faux-perm-id', models: [{ id: 'm1' }] });
    faux.setResponses([
      () => toolCallMessage('call-write-check', 'write', { path: 'perm-check.txt', content: 'hi' }),
      () => messageOf('写入完成'),
      () =>
        toolCallMessage('call-bash-esc', 'bash', {
          command: 'echo hi',
          sandbox_permissions: 'workspace-write',
          justification: '验证升权回落',
        }),
      () => messageOf('升权演示完成'),
    ]);
    const ws = tmpDir('acp-perm-id-ws-');
    const dataDir = tmpDirWithAskPolicy('acp-perm-id-data-');
    const rig = bootAcp({ faux, model: 'faux-perm-id/m1', ws, dataDir });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const created = await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] });
      const sessionId = (created.result as { sessionId: string }).sessionId;

      // 第一轮（缺省 workspace-write 档）：write 触发 gate.ts 工具级审批（携 toolCall 明细）
      const prompt1 = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '写文件'));
      await waitFor(() => permissionRequestsOf(rig.out.lines).length >= 1);
      const toolCallUpdates = rig.out.lines
        .map((line) => JSON.parse(line) as { method?: string; params?: { update?: Record<string, unknown> } })
        .filter((m) => m.method === 'session/update' && m.params?.update?.sessionUpdate === 'tool_call')
        .map((m) => m.params!.update!);
      expect(toolCallUpdates[0]?.toolCallId).toBe('call-write-check');

      const firstReq = permissionRequestsOf(rig.out.lines)[0]!;
      expect(firstReq.toolCall?.toolCallId).toBe('call-write-check'); // 与前序 tool_call 等值（修前为 approvalId）
      expect(firstReq.toolCall?.kind).toBe('edit');
      expect(firstReq.toolCall?.rawInput).toEqual({ path: 'perm-check.txt', content: 'hi' });
      rig.input.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: firstReq.id, result: { outcome: { outcome: 'selected', optionId: 'allow-once' } } })}\n`,
      );
      expect(stopReasonOf(await prompt1)).toBe('end_turn');

      // 第二轮：切到 read_only 档（gate 让棒），bash 带 sandbox_permissions 触发升权审批。
      // 2026-12-05 YOLO 线 Stage 2b-① 断言随改（04 §9 L350 本日批注 ③ 配套）：升权 ask 自此
      // 携 toolCall〔消毒后形〕——三条「回落 approvalId / 无 kind / 无 rawInput」断言全翻
      //（修前升权 ask 无工具级明细；ACP toolCallId 回落 approvalId）。
      expect(
        (await rpcAsk(rig.input, rig.out, 'session/set_mode', { sessionId, modeId: 'read_only' })).error,
      ).toBeUndefined();
      const prompt2 = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '运行升权命令'));
      await waitFor(() => permissionRequestsOf(rig.out.lines).length >= 2);
      const secondReq = permissionRequestsOf(rig.out.lines)[1]!;
      expect(secondReq.toolCall?.toolCallId).toBe('call-bash-esc'); // 与前序 tool_call 等值
      expect(secondReq.toolCall?.title).toContain('沙箱升权');
      expect(secondReq.toolCall?.kind).toBe('execute');
      expect(secondReq.toolCall?.rawInput).toEqual({
        command: 'echo hi',
        sandbox_permissions: 'workspace-write',
        justification: '验证升权回落',
      });
      // 拒绝升权（避免真 spawn 依赖本机沙箱后端），让模型收到拒绝结果后干净收口
      rig.input.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: secondReq.id, result: { outcome: { outcome: 'selected', optionId: 'reject-once' } } })}\n`,
      );
      expect(stopReasonOf(await prompt2)).toBe('end_turn');

      rig.input.end();
      await expect(rig.entry).resolves.toBe(0);

      // 与 durable approval/asked 核对：两枚 toolCallId 均为核内 call id、均 ≠ approvalId
      //（第二枚修前恰等于 approvalId——升权 ask 无工具级明细时的回落形；Stage 2b-① 起携明细）
      const asked = (await durableEventsOf(dataDir, sessionId)).filter((e) => e.type === 'approval/asked');
      expect(asked).toHaveLength(2);
      expect(firstReq.toolCall?.toolCallId).not.toBe(asked[0]!.data.approvalId);
      expect(secondReq.toolCall?.toolCallId).not.toBe(asked[1]!.data.approvalId);
      expect((asked[1]!.data as { toolCall?: { callId: string } }).toolCall?.callId).toBe('call-bash-esc');
    } finally {
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('批乙：客户端以 JSON-RPC error 拒答 request_permission → durable decided 落 unavailable / timeout、闸文案「无人应答」', async () => {
    const faux = fauxProvider({ provider: 'faux-perm-err', models: [{ id: 'm1' }] });
    faux.setResponses([
      () => toolCallMessage('call-write-err', 'write', { path: 'denied.txt', content: 'blocked' }),
      () => messageOf('收到拒绝结果'),
    ]);
    const ws = tmpDir('acp-perm-err-ws-');
    const dataDir = tmpDirWithAskPolicy('acp-perm-err-data-');
    const rig = bootAcp({ faux, model: 'faux-perm-err/m1', ws, dataDir });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const created = await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] });
      const sessionId = (created.result as { sessionId: string }).sessionId;

      const promptPromise = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '写文件'));
      await waitFor(() => permissionRequestsOf(rig.out.lines).length >= 1);
      const req = permissionRequestsOf(rig.out.lines)[0]!;

      // 客户端以 JSON-RPC error 拒答（修前折 cancel，审计记 cancel/user、闸文案写「审批已取消——run 已打断」）
      rig.input.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: req.id, error: { code: -32601, message: 'Method not found' } })}\n`,
      );
      expect(stopReasonOf(await promptPromise)).toBe('end_turn');
      expect(existsSync(join(ws, 'denied.txt'))).toBe(false);

      rig.input.end();
      await expect(rig.entry).resolves.toBe(0);

      const events = await durableEventsOf(dataDir, sessionId);
      const decided = events.filter((e) => e.type === 'approval/decided');
      expect(decided).toHaveLength(1);
      expect(decided[0]!.data).toMatchObject({ decision: 'unavailable', source: 'timeout' });

      const toolResults = events.filter((e) => e.type === 'tool/result');
      const resultText = JSON.stringify(toolResults);
      expect(resultText).toContain('无人应答，fail-closed 拒执行');
      expect(resultText).not.toContain('审批已取消');
    } finally {
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('批乙多 face 竞速：同会话 A error 拒答 + B approve → approve（修前 A 折 cancel 直接抢胜撤销 B）', async () => {
    const faux = fauxProvider({ provider: 'faux-perm-race', models: [{ id: 'm1' }] });
    faux.setResponses([
      () => toolCallMessage('call-race-1', 'write', { path: 'shared.txt', content: 'approved-by-b' }),
      () => messageOf('写入成功'),
    ]);
    const ws = tmpDir('acp-perm-race-ws-');
    const dataDir = tmpDirWithAskPolicy('acp-perm-race-data-');
    const holder = bootAcp({ faux, model: 'faux-perm-race/m1', ws, dataDir });
    const sockRig = await connectRig(acpSocketPath(dataDir));
    try {
      await rpcAsk(holder.input, holder.out, 'initialize', { protocolVersion: 1 });
      const created = await rpcAsk(holder.input, holder.out, 'session/new', { cwd: ws, mcpServers: [] });
      const sessionId = (created.result as { sessionId: string }).sessionId;

      // face B（socket 连接）经 session/load 挂同一会话订阅 → 两 face 并发收到审批请求
      await sockRig.ask('initialize', { protocolVersion: 1 });
      expect((await sockRig.ask('session/load', { sessionId, cwd: ws, mcpServers: [] })).error).toBeUndefined();

      const promptPromise = rpcAsk(holder.input, holder.out, 'session/prompt', promptOf(sessionId, '写共享文件'));
      await waitFor(
        () => permissionRequestsOf(holder.out.lines).length >= 1 && permissionRequestsOf(sockRig.lines).length >= 1,
      );
      const reqA = permissionRequestsOf(holder.out.lines)[0]!;
      const reqB = permissionRequestsOf(sockRig.lines)[0]!;

      // A 先以 error 拒答 → 按 unavailable 计票，UiCore 继续等 B（不提前结算）
      holder.input.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: reqA.id, error: { code: -32601, message: 'no prompt ui' } })}\n`,
      );
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(existsSync(join(ws, 'shared.txt'))).toBe(false);

      // B 再批准 → 胜出并真写盘
      sockRig.respond(reqB.id, { outcome: { outcome: 'selected', optionId: 'allow-once' } });
      expect(stopReasonOf(await promptPromise)).toBe('end_turn');
      expect(readFileSync(join(ws, 'shared.txt'), 'utf8')).toBe('approved-by-b');

      holder.input.end();
      sockRig.end();
      await expect(holder.entry).resolves.toBe(0);

      const events = await durableEventsOf(dataDir, sessionId);
      const decided = events.filter((e) => e.type === 'approval/decided');
      expect(decided).toHaveLength(1);
      expect(decided[0]!.data).toMatchObject({ decision: 'approve', source: 'user' });
    } finally {
      holder.input.end();
      sockRig.end();
      await holder.entry.catch(() => 1);
    }
  });

  it('批丁：faux stopReason=length 耗尽 3 次自动续写后 → stopReason: "max_tokens" 成功回执（非 -32603 错误）', async () => {
    const faux = fauxProvider({ provider: 'faux-maxlen', models: [{ id: 'm1' }] });
    const makeLength = (n: number) => () =>
      ({
        role: 'assistant',
        content: [{ type: 'text', text: `被上限截断-${n}` }],
        usage: NO_USAGE,
        stopReason: 'length',
        timestamp: n,
      }) as unknown as PiAssistantMessage;
    // 默认单 run 最多自动续写 3 次：连续 4 次 length 耗尽上限后仍按 max_tokens 诚实回执
    faux.setResponses([makeLength(1), makeLength(2), makeLength(3), makeLength(4)]);
    const ws = tmpDir('acp-maxlen-ws-');
    const dataDir = tmpDir('acp-maxlen-data-');
    const rig = bootAcp({ faux, model: 'faux-maxlen/m1', ws, dataDir });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const created = await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] });
      const sessionId = (created.result as { sessionId: string }).sessionId;

      const resp = await rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '说很长'));
      expect(resp.error).toBeUndefined();
      expect(resp.result).toEqual({ stopReason: 'max_tokens' });

      rig.input.end();
      await expect(rig.entry).resolves.toBe(0);
    } finally {
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('批壬：faux 首答 429 → prompt 不提前应答、重试成功后 update 先于应答', async () => {
    let promptId = 0;
    let answeredBeforeRetry = false;
    const faux = fauxProvider({ provider: 'faux-retry-ok', models: [{ id: 'm1' }] });
    faux.setResponses([
      () =>
        ({
          role: 'assistant',
          content: [],
          usage: NO_USAGE,
          stopReason: 'error',
          errorMessage: '429 Too Many Requests',
          timestamp: 1,
        }) as unknown as PiAssistantMessage,
      () => {
        // 第二次模型调用启动时，prompt 绝不能已提前收到首败的 -32603 应答
        answeredBeforeRetry = rig.out.lines.some((line) => (JSON.parse(line) as { id?: number }).id === promptId);
        return messageOf('重试后的回答');
      },
    ]);
    const ws = tmpDir('acp-retry-ok-ws-');
    const dataDir = tmpDir('acp-retry-ok-data-');
    const rig = bootAcp({ faux, model: 'faux-retry-ok/m1', ws, dataDir });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const created = await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] });
      const sessionId = (created.result as { sessionId: string }).sessionId;

      promptId = ++rpcSeq;
      rig.input.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: promptId, method: 'session/prompt', params: promptOf(sessionId, '试一次') })}\n`,
      );
      await waitFor(() => rig.out.lines.some((line) => (JSON.parse(line) as { id?: number }).id === promptId));
      const answerIdx = rig.out.lines.findIndex((line) => (JSON.parse(line) as { id?: number }).id === promptId);
      const resp = JSON.parse(rig.out.lines[answerIdx]!) as Record<string, unknown>;
      expect(answeredBeforeRetry).toBe(false); // 修前首败即答 -32603，此处必 true
      expect(resp.error).toBeUndefined();
      expect(resp.result).toEqual({ stopReason: 'end_turn' });

      // 官方 MUST：重试成功的 agent_message_chunk 全部先于 prompt 应答到达
      const chunkIndices: number[] = [];
      let combined = '';
      for (let i = 0; i < rig.out.lines.length; i++) {
        const msg = JSON.parse(rig.out.lines[i]!) as {
          method?: string;
          params?: { update?: { sessionUpdate?: string; content?: { text?: string } } };
        };
        if (msg.method === 'session/update' && msg.params?.update?.sessionUpdate === 'agent_message_chunk') {
          chunkIndices.push(i);
          combined += msg.params.update.content?.text ?? '';
        }
      }
      expect(chunkIndices.length).toBeGreaterThan(0);
      expect(chunkIndices.every((i) => i < answerIdx)).toBe(true);
      expect(combined).toBe('重试后的回答');

      rig.input.end();
      await expect(rig.entry).resolves.toBe(0);
    } finally {
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('批壬：退避窗内 session/cancel → stopReason: "cancelled"（不进入二次调用、durable 落 llm/retry aborted）', async () => {
    let modelCalls = 0;
    const faux = fauxProvider({ provider: 'faux-retry-cancel', models: [{ id: 'm1' }] });
    faux.setResponses([
      () => {
        modelCalls += 1;
        return {
          role: 'assistant',
          content: [],
          usage: NO_USAGE,
          stopReason: 'error',
          errorMessage: '429 Too Many Requests',
          timestamp: 1,
        } as unknown as PiAssistantMessage;
      },
      () => {
        modelCalls += 1;
        return messageOf('不应进入第二次调用');
      },
    ]);
    const ws = tmpDir('acp-retry-cancel-ws-');
    const dataDir = tmpDir('acp-retry-cancel-data-');
    const input = new PassThrough();
    const out = new LineRig();
    let capturedRuntime: HostRuntime | undefined;
    const entry = runAcpEntry({
      io: { input, output: out.stream },
      cwd: ws,
      dataDir,
      providers: [faux.provider],
      model: 'faux-retry-cancel/m1',
      env: {},
      version: 'test',
      onRuntime: (rt) => {
        capturedRuntime = rt;
      },
    });
    try {
      await rpcAsk(input, out, 'initialize', { protocolVersion: 1 });
      const created = await rpcAsk(input, out, 'session/new', { cwd: ws, mcpServers: [] });
      const sessionId = (created.result as { sessionId: string }).sessionId;

      const promptPromise = rpcAsk(input, out, 'session/prompt', promptOf(sessionId, '退避期取消'));
      // 等驱动把 llm/retry(scheduled) 落库——它与开窗在同一同步段内先后发生，查到即已在
      // 退避窗内（缺省策略 attempt=1 的窗长 ∈ [500ms, 1000ms)）。读面走排干屏障 + 只读
      // queryEvents——不在活体会话上 loadSession（那会覆写登记并另接一条写队列）。5ms 步进
      // 下 cancel 经进程内同步链路送达驱动，距窗口下界仍有两个量级余量（不 mock Math.random：
      // mock 只停在模型层）
      const backoffOpened = (): boolean => {
        if (capturedRuntime === undefined) return false;
        const persistence = capturedRuntime.persistence;
        persistence.drainSessionNow(sessionId);
        return persistence
          .queryEvents({ sessionId, types: ['llm/retry'] })
          .events.some((e) => (e.data as { phase?: string }).phase === 'scheduled');
      };
      const deadline = Date.now() + 15_000;
      while (!backoffOpened()) {
        if (Date.now() > deadline) throw new Error('waitFor 超时（退避窗未开）');
        await new Promise((resolve) => setTimeout(resolve, 5));
      }

      // 退避窗内发 session/cancel 通知 → 驱动走 abortableSleep 中断并只发 retry_wait_end(aborted)
      input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } })}\n`);
      const resp = await promptPromise;
      expect(resp.error).toBeUndefined();
      expect(resp.result).toEqual({ stopReason: 'cancelled' });
      expect(modelCalls).toBe(1);

      input.end();
      await expect(entry).resolves.toBe(0);

      const retries = (await durableEventsOf(dataDir, sessionId)).filter((e) => e.type === 'llm/retry');
      expect(retries.some((e) => e.data.phase === 'aborted')).toBe(true);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('批庚多连接：stdio face 输出流坏死（EPIPE）→ socket face 仍正常应答，全退后感染码 1 且无 crash.log', async () => {
    const faux = fauxProvider({ provider: 'faux-epipe-mux', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf('socket-still-alive')]);
    const ws = tmpDir('acp-epipe-mux-ws-');
    const dataDir = tmpDir('acp-epipe-mux-data-');
    const holder = bootAcp({ faux, model: 'faux-epipe-mux/m1', ws, dataDir });
    const sockRig = await connectRig(acpSocketPath(dataDir));
    try {
      await rpcAsk(holder.input, holder.out, 'initialize', { protocolVersion: 1 });
      await sockRig.ask('initialize', { protocolVersion: 1 });

      // 模拟 stdio 客户端突然崩溃、写向报 EPIPE：只收场 stdio face，holder 与 socket face 续活
      holder.out.stream.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(await settledEarly(holder.entry)).toBe(false);

      // socket face 仍可完整建会话与问答
      const created = await sockRig.ask('session/new', { cwd: ws, mcpServers: [] });
      const sessionId = (created.result as { sessionId: string }).sessionId;
      const prompted = await sockRig.ask('session/prompt', promptOf(sessionId, '还活着吗'));
      expect(stopReasonOf(prompted)).toBe('end_turn');
      expect(
        updateEntries(sockRig.lines)
          .filter((e) => e.sessionId === sessionId && e.sessionUpdate === 'agent_message_chunk')
          .map((e) => e.text)
          .join(''),
      ).toBe('socket-still-alive');

      // 末连接退场：进程按非零终值感染退 1，但不是崩溃路径——数据目录无 crash.log
      sockRig.end();
      await expect(holder.entry).resolves.toBe(1);
      expect(existsSync(join(dataDir, 'crash.log'))).toBe(false);
    } finally {
      holder.input.end();
      sockRig.end();
      await holder.entry.catch(() => 1);
    }
  });

  it('批庚代理形：撞锁代理的输出流坏死（EPIPE）→ 代理退 1 不崩，holder 续活且无 crash.log', async () => {
    const faux = fauxProvider({ provider: 'faux-epipe-proxy', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf('holder-healthy')]);
    const ws = tmpDir('acp-epipe-proxy-ws-');
    const dataDir = tmpDir('acp-epipe-proxy-data-');
    const holder = bootAcp({ faux, model: 'faux-epipe-proxy/m1', ws, dataDir });
    const input2 = new PassThrough();
    const out2 = new LineRig();
    const stderrChunks: string[] = [];
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      stderrChunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    }) as typeof process.stderr.write);
    const proxyEntry = runAcpEntry({ io: { input: input2, output: out2.stream }, dataDir, version: 'test' });
    try {
      await rpcAsk(input2, out2, 'initialize', { protocolVersion: 1 });
      // 代理输出流写向 EPIPE → 代理收场退 1（直返 proxied，不掉穿到 HOST_DATA_DIR_BUSY fail-loud 分支）
      out2.stream.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
      await expect(proxyEntry).resolves.toBe(1);
      expect(stderrChunks.join('')).not.toContain('数据目录已有活跃进程');

      // holder 完好无损，正常应答
      await rpcAsk(holder.input, holder.out, 'initialize', { protocolVersion: 1 });
      const created = await rpcAsk(holder.input, holder.out, 'session/new', { cwd: ws, mcpServers: [] });
      const sessionId = (created.result as { sessionId: string }).sessionId;
      expect(stopReasonOf(await rpcAsk(holder.input, holder.out, 'session/prompt', promptOf(sessionId, 'ok')))).toBe(
        'end_turn',
      );

      holder.input.end();
      await expect(holder.entry).resolves.toBe(0);
      expect(existsSync(join(dataDir, 'crash.log'))).toBe(false);
    } finally {
      stderrSpy.mockRestore();
      input2.end();
      holder.input.end();
      await Promise.allSettled([holder.entry, proxyEntry]);
    }
  });
});

/* ---------------- 背压、退出码与回归锁补齐（03 §10.6 2026-12-03 批丁①·丁④） ---------------- */

describe('ACP 入口·跨进程续接族、多连接承诺与落盘失败退出码（真组合根——03 §10.6 2026-12-03 批）', () => {
  /**
   * 起一只携带 faux 渠道凭证与双模型（m1/m2）的冷入口（独立进程语义，无活体会话）。
   * onRuntime 透传位——跨进程续接族用例经它观测 persistence.loadSession 的回库读数。
   */
  function bootCrossProcEntry(opts: {
    faux: ReturnType<typeof fauxProvider>;
    ws: string;
    dataDir: string;
    model?: string;
    onRuntime?: (runtime: HostRuntime) => void;
  }) {
    const input = new PassThrough();
    const out = new LineRig();
    const entry = runAcpEntry({
      io: { input, output: out.stream },
      cwd: opts.ws,
      dataDir: opts.dataDir,
      providers: [opts.faux.provider],
      model: opts.model ?? 'faux-cross/m1',
      env: { FAUX_CROSS_API_KEY: 'k' },
      version: 'test',
      ...(opts.onRuntime !== undefined ? { onRuntime: opts.onRuntime } : {}),
    });
    return { input, out, entry };
  }

  it('丁①跨进程续接族：三枚冷会话各自首调 resume / set_mode / set_model（防 driverOf 短路假锁），入口 3 冷态 session/load 读回更新模型并全量重放', async () => {
    const faux = fauxProvider({ provider: 'faux-cross', models: [{ id: 'm1' }, { id: 'm2' }] });
    faux.setResponses([() => messageOf('答一'), () => messageOf('答二'), () => messageOf('答三')]);
    const ws = tmpDir('acp-cross-ws-');
    const dataDir = tmpDir('acp-cross-data-');

    // 入口 1：造三枚有事件落库的会话并优雅收线
    const e1 = bootCrossProcEntry({ faux, ws, dataDir });
    let sResume!: string;
    let sMode!: string;
    let sModel!: string;
    try {
      await rpcAsk(e1.input, e1.out, 'initialize', { protocolVersion: 1 });
      const mk = async (q: string): Promise<string> => {
        const created = await rpcAsk(e1.input, e1.out, 'session/new', { cwd: ws, mcpServers: [] });
        const sid = (created.result as { sessionId: string }).sessionId;
        expect(stopReasonOf(await rpcAsk(e1.input, e1.out, 'session/prompt', promptOf(sid, q)))).toBe('end_turn');
        return sid;
      };
      sResume = await mk('供 resume 测');
      sMode = await mk('供 set_mode 测');
      sModel = await mk('供 set_model 与 load 测');
      e1.input.end();
      await expect(e1.entry).resolves.toBe(0);
    } finally {
      e1.input.end();
      await e1.entry.catch(() => 1);
    }

    // 入口 2（全新进程语义，三枚会话 driverOf 均为 undefined）：分别首调 resume / set_mode / set_model
    // 回库读数观测位（观察 spy——包住真实现不替换）：resume 是否真把会话开进活体表只在这里可见
    let loadsOf = (_sessionId: string): number => 0;
    const e2 = bootCrossProcEntry({
      faux,
      ws,
      dataDir,
      onRuntime: (rt) => {
        const loadSessionSpy = vi.spyOn(rt.persistence, 'loadSession');
        loadsOf = (sessionId: string): number => loadSessionSpy.mock.calls.filter(([id]) => id === sessionId).length;
      },
    });
    try {
      await rpcAsk(e2.input, e2.out, 'initialize', { protocolVersion: 1 });

      // 1) sResume 首调 session/resume → 走 manager.open，携 models / configOptions、无根级 sessionId
      const resumed = await rpcAsk(e2.input, e2.out, 'session/resume', { sessionId: sResume });
      expect(resumed.error).toBeUndefined();
      const resumedBody = resumed.result as {
        sessionId?: string;
        configOptions?: Array<{ id: string; currentValue: string }>;
        _meta?: Record<string, { currentModelId: string; availableModels: Array<{ modelId: string }> }>;
      };
      expect(resumedBody.sessionId).toBeUndefined();
      expect(Object.hasOwn(resumedBody, 'models')).toBe(false);
      expect(resumedBody._meta?.[EXT_MODELS_KEY]?.currentModelId).toBe('faux-cross/m1');
      expect(resumedBody._meta?.[EXT_MODELS_KEY]?.availableModels.map((m) => m.modelId)).toEqual([
        'faux-cross/m1',
        'faux-cross/m2',
      ]);
      expect(resumedBody.configOptions?.[0]).toMatchObject({ id: 'model', currentValue: 'faux-cross/m1' });
      // resume 确把会话开进活体表（恢复句柄）：sResume 的回库装载恰 1 次、来自 manager.open。
      // 紧接着二调——manager.open 对在册会话幂等、sessionModelOf 读活体，合计仍 1 次；
      // resumeSession 失效成空操作时，两调的回执都靠 sessionModelOf 回库各读一次（计数 2）
      expect(loadsOf(sResume)).toBe(1);
      const resumedAgain = await rpcAsk(e2.input, e2.out, 'session/resume', { sessionId: sResume });
      expect(resumedAgain.error).toBeUndefined();
      expect(loadsOf(sResume)).toBe(1);

      // 2) sMode 冷态首调 session/set_mode → 直走 ?? manager.open 回落
      const modeResp = await rpcAsk(e2.input, e2.out, 'session/set_mode', { sessionId: sMode, modeId: 'read_only' });
      expect(modeResp.error).toBeUndefined();
      expect(modeResp.result).toEqual({});

      // 3) sModel 冷态首调反域名下划线 set_model → 直走 ?? manager.open 回落 + 凭证就绪闸放行
      const modelResp = await rpcAsk(e2.input, e2.out, EXT_SET_MODEL_METHOD, {
        sessionId: sModel,
        modelId: 'faux-cross/m2',
      });
      expect(modelResp.error).toBeUndefined();
      expect(modelResp.result).toEqual({});

      e2.input.end();
      await expect(e2.entry).resolves.toBe(0);
    } finally {
      e2.input.end();
      await e2.entry.catch(() => 1);
    }

    // durable 落账核实：sMode / sModel 均已跨进程落库
    expect(await committedModesOf(dataDir, sMode)).toEqual(['read-only']);
    expect(await committedModelsOf(dataDir, sModel)).toEqual(['faux-cross/m2']);

    // 入口 3（全新进程语义，缺省模型仍为 m1）：对冷会话 sModel 首调 session/load →
    // sessionModelOf 真走 persistence.loadSession 回库读回更新后的 m2，并全量重放历史
    const e3 = bootCrossProcEntry({ faux, ws, dataDir, model: 'faux-cross/m1' });
    try {
      await rpcAsk(e3.input, e3.out, 'initialize', { protocolVersion: 1 });
      const loaded = await rpcAsk(e3.input, e3.out, 'session/load', { sessionId: sModel, cwd: ws, mcpServers: [] });
      expect(loaded.error).toBeUndefined();
      const loadBody = loaded.result as {
        configOptions?: Array<{ id: string; currentValue: string }>;
        _meta?: Record<string, { currentModelId: string; availableModels: Array<{ modelId: string }> }>;
      };
      expect(Object.hasOwn(loadBody, 'models')).toBe(false);
      expect(loadBody._meta?.[EXT_MODELS_KEY]?.currentModelId).toBe('faux-cross/m2');
      expect(loadBody._meta?.[EXT_MODELS_KEY]?.availableModels.map((m) => m.modelId)).toEqual([
        'faux-cross/m1',
        'faux-cross/m2',
      ]);
      expect(loadBody.configOptions?.[0]).toMatchObject({ id: 'model', currentValue: 'faux-cross/m2' });

      const replayed = updateEntries(e3.out.lines).filter((u) => u.sessionId === sModel);
      expect(replayed.map((u) => u.sessionUpdate)).toEqual(['user_message_chunk', 'agent_message_chunk']);
      expect(replayed[0]!.text).toBe('供 set_model 与 load 测');
      expect(replayed[1]!.text).toBe('答三');

      e3.input.end();
      await expect(e3.entry).resolves.toBe(0);
    } finally {
      e3.input.end();
      await e3.entry.catch(() => 1);
    }
  });

  it('丁④多连接 fail-loud 回落：锁持有者非 ACP 形态（无 acp.sock）→ 探测窗耗尽退 1、stderr 呈报 BUSY、无 crash.log', async () => {
    const dataDir = tmpDir('acp-busy-nonacp-data-');
    // 真占单活跃机锁但不听 acp.sock（模拟 TUI / serve 正在运行）
    const holder = createHostRuntime({ dataDir });
    const chunks: string[] = [];
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    }) as typeof process.stderr.write);
    try {
      const code = await runAcpEntry({
        io: { input: new PassThrough(), output: new PassThrough() },
        dataDir,
        version: 'test',
      });
      expect(code).toBe(1);
      expect(chunks.join('')).toContain('数据目录已有活跃进程');
      expect(existsSync(join(dataDir, 'crash.log'))).toBe(false);
    } finally {
      stderrSpy.mockRestore();
      await holder.shutdown().catch(() => {});
    }
  });

  it('丁④集空关监听：末连接收线后 acp.sock 拒连（ECONNREFUSED / ENOENT）、不建新 face、entry 终值仍为 0', async () => {
    const faux = fauxProvider({ provider: 'faux-drain-close', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf('ok')]);
    const ws = tmpDir('acp-drain-ws-');
    const dataDir = tmpDir('acp-drain-data-');
    const holder = bootAcp({ faux, model: 'faux-drain-close/m1', ws, dataDir });
    try {
      // 先经 socket 短连一次证实 acp.sock 确已就绪在听，再优雅退场留 stdio 为末连接
      const probe = await connectRig(acpSocketPath(dataDir));
      await probe.ask('initialize', { protocolVersion: 1 });
      probe.end();
      await new Promise((resolve) => setTimeout(resolve, 40));

      // 末连接（stdio）收线 → liveFaces 清空瞬间 shareServer.close()（停 accept + 摘 socket 文件）
      holder.input.end();
      await expect(holder.entry).resolves.toBe(0);

      // 收线后尝试再连 acp.sock 必拒连（ENOENT 或 ECONNREFUSED），不复活进程
      const connectErr = await new Promise<NodeJS.ErrnoException | null>((resolve) => {
        const s = net.connect(acpSocketPath(dataDir));
        s.once('connect', () => {
          s.destroy();
          resolve(null);
        });
        s.once('error', (err) => resolve(err as NodeJS.ErrnoException));
      });
      expect(connectErr).not.toBeNull();
      expect(['ENOENT', 'ECONNREFUSED']).toContain(connectErr!.code);
    } finally {
      holder.input.end();
      await holder.entry.catch(() => 1);
    }
  });

  it('丙收尾竞窗分支一：集空置 draining 后迟到的 socket 连接被显式销毁、不建新 face（注入伪听者——确定性上锁）', async () => {
    const faux = fauxProvider({ provider: 'faux-drain-late', models: [{ id: 'm1' }] });
    const ws = tmpDir('acp-drain-late-ws-');
    const dataDir = tmpDir('acp-drain-late-data-');
    let onConnection: ((socket: net.Socket) => void) | undefined;
    const input = new PassThrough();
    const out = new LineRig();
    const entry = runAcpEntry({
      io: { input, output: out.stream },
      cwd: ws,
      dataDir,
      providers: [faux.provider],
      model: 'faux-drain-late/m1',
      env: {},
      version: 'test',
      listenShare: async (opts) => {
        onConnection = opts.onConnection;
        return { close: () => {} };
      },
    });
    try {
      await rpcAsk(input, out, 'initialize', { protocolVersion: 1 });
      // 末连接（stdio）收线 → 集空瞬间置 draining
      input.end();
      await expect(entry).resolves.toBe(0);
      // 迟到连接：face 集已空（draining 已置位）——显式销毁，不走 spawnFace
      expect(onConnection).toBeDefined();
      const late = { destroy: vi.fn() } as unknown as net.Socket;
      onConnection!(late);
      expect(late.destroy).toHaveBeenCalledTimes(1);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('丙收尾竞窗分支二：stdio face 在 listen 途中已退场 → listen 就绪即关监听（不残留监听器）', async () => {
    const faux = fauxProvider({ provider: 'faux-drain-listening', models: [{ id: 'm1' }] });
    const ws = tmpDir('acp-drain-listening-ws-');
    const dataDir = tmpDir('acp-drain-listening-data-');
    let releaseListen!: () => void;
    const listened = new Promise<void>((resolve) => {
      releaseListen = resolve;
    });
    let listenRequested!: () => void;
    const listenBegan = new Promise<void>((resolve) => {
      listenRequested = resolve;
    });
    const close = vi.fn();
    const input = new PassThrough();
    const out = new LineRig();
    const entry = runAcpEntry({
      io: { input, output: out.stream },
      cwd: ws,
      dataDir,
      providers: [faux.provider],
      model: 'faux-drain-listening/m1',
      env: {},
      version: 'test',
      listenShare: () => {
        listenRequested();
        // listen 悬着不就绪——等 stdio face 先退场
        return listened.then(() => ({ close }));
      },
    });
    try {
      await listenBegan;
      input.end(); // stdio face 在 listen 途中退场 → draining 置位、allDrained 落定
      await new Promise((resolve) => setImmediate(resolve));
      releaseListen(); // 此后才就绪 → 补收口：立即关监听
      await expect(entry).resolves.toBe(0);
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      releaseListen();
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('甲：跨进程带图 prompt → 新入口 session/load 重放含同 base64 的 image 内容块（修前带图消息只重放文本）', async () => {
    // 1×1 合法 PNG（完整 8 字节签名 + IHDR + IDAT + IEND——过受理链魔数与尺寸校验）
    const png = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0300050001ff5ac2ae0000000049454e44ae426082',
      'hex',
    );
    const ws = tmpDir('acp-img-replay-ws-');
    const dataDir = tmpDir('acp-img-replay-data-');
    const faux = fauxProvider({ provider: 'faux-img-replay', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf('看到了')]);
    // 该用例须凭证就绪（set_model 就绪闸 + models 块非空）——bootAcp 固定空 env，故就地起入口
    const bootWithCred = () => {
      const input = new PassThrough();
      const out = new LineRig();
      const entry = runAcpEntry({
        io: { input, output: out.stream },
        cwd: ws,
        dataDir,
        providers: [faux.provider],
        model: 'faux-img-replay/m1',
        env: { FAUX_IMG_REPLAY_API_KEY: 'k' },
        version: 'test',
      });
      return { input, out, entry };
    };
    const first = bootWithCred();
    let sessionId = '';
    try {
      await rpcAsk(first.input, first.out, 'initialize', { protocolVersion: 1 });
      sessionId = (
        (await rpcAsk(first.input, first.out, 'session/new', { cwd: ws, mcpServers: [] })).result as {
          sessionId: string;
        }
      ).sessionId;
      expect(
        stopReasonOf(
          await rpcAsk(first.input, first.out, 'session/prompt', {
            sessionId,
            prompt: [
              { type: 'text', text: '看图' },
              { type: 'image', data: png.toString('base64'), mimeType: 'image/png' },
            ],
          }),
        ),
      ).toBe('end_turn');
      first.input.end();
      await expect(first.entry).resolves.toBe(0);
    } finally {
      first.input.end();
      await first.entry.catch(() => 1);
    }
    // 新入口（独立装配——同数据目录）：重放须带图
    const second = bootWithCred();
    try {
      const initResult = (await rpcAsk(second.input, second.out, 'initialize', { protocolVersion: 1 })).result as {
        agentCapabilities: { _meta?: Record<string, unknown> };
      };
      const loadStart = second.out.lines.length;
      const load = await rpcAsk(second.input, second.out, 'session/load', { sessionId });
      expect(load.error).toBeUndefined();
      // 甲①：真装配的 load 回执无根级 models、携反域名 _meta 镜像（模型目录两注入位恒注入）
      const result = load.result as Record<string, unknown>;
      expect(Object.hasOwn(result, 'models')).toBe(false);
      const meta = result._meta as Record<string, unknown>;
      expect((meta[EXT_MODELS_KEY] as { availableModels: unknown[] }).availableModels).toEqual([
        { modelId: 'faux-img-replay/m1', name: expect.any(String) },
      ]);
      expect(meta[EXT_CONFIG_OPTIONS_KEY]).toEqual(result.configOptions);
      const userChunks = second.out.lines
        .slice(loadStart)
        .map((line) => JSON.parse(line) as { method?: string; params?: { update?: Record<string, unknown> } })
        .filter((m) => m.method === 'session/update')
        .map((m) => m.params!.update!)
        .filter((u) => u.sessionUpdate === 'user_message_chunk')
        .map((u) => u.content as { type: string; text?: string; data?: string; mimeType?: string });
      expect(userChunks).toEqual([
        { type: 'text', text: '看图' },
        { type: 'image', data: png.toString('base64'), mimeType: 'image/png' },
      ]);
      // 甲②③：反域名下划线方法在真装配受理并公告，旧名 session/set_model 退役回 -32601
      expect(initResult.agentCapabilities._meta).toEqual({ [EXT_SET_MODEL_CAP_KEY]: true });
      expect(
        (await rpcAsk(second.input, second.out, EXT_SET_MODEL_METHOD, { sessionId, modelId: 'faux-img-replay/m1' }))
          .result,
      ).toEqual({});
      expect(
        errorOf(
          await rpcAsk(second.input, second.out, 'session/set_model', { sessionId, modelId: 'faux-img-replay/m1' }),
        )?.code,
      ).toBe(-32601);
      second.input.end();
      await expect(second.entry).resolves.toBe(0);
    } finally {
      second.input.end();
      await second.entry.catch(() => 1);
    }
  });

  it('乙：在飞期入队的第二问与第一问同段消费、两问的回复 chunk 均先于任一应答（消费对账律的真组合根锚——序不变式，非修前红）', async () => {
    // 事实核对（2026-12-03 落码查明）：模型以无工具调用的终答收场时，loop 在同一 startRun 内
    // 经 getFollowUpMessages 把在队件并入下一轮（agent/loop.ts followUp 消费位），故在飞期入队的
    // 第二问与第一问同段消费——本形下新旧面帧序相同（dev 5038814 实测同为
    // A1 → A2 → 答#3 → 答#4），不存在「处理前被应答」。跨段形另有可达入口（终止型收场早于
    // 排空 break——见下一把锁）。本锁钉的是真组合根下「updates MUST 先于应答」的序不变式与
    // 两问确被真跑；消费对账的判别面由面级锁承担。
    const faux = fauxProvider({ provider: 'faux-strand', models: [{ id: 'm1' }] });
    let firstEntered!: () => void;
    const entered = new Promise<void>((resolve) => {
      firstEntered = resolve;
    });
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const calls: string[] = [];
    faux.setResponses([
      async () => {
        calls.push('first');
        firstEntered();
        await firstGate;
        return messageOf('第一答');
      },
      () => {
        calls.push('second');
        return messageOf('第二答');
      },
    ]);
    const ws = tmpDir('acp-strand-ws-');
    const dataDir = tmpDir('acp-strand-data-');
    const rig = bootAcp({ faux, model: 'faux-strand/m1', ws, dataDir });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const sessionId = (
        (await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] })).result as { sessionId: string }
      ).sessionId;
      const first = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '第一问'));
      // 事件驱动等待：首个模型调用已进入（第一问在飞）才发第二问
      await entered;
      const answerCount = (): number => rig.out.lines.filter((line) => line.includes('"stopReason"')).length;
      expect(answerCount()).toBe(0);
      const second = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '第二问'));
      // 在飞期两问均不受理即答（面挂桶待终态——ack 不外推）
      await new Promise((resolve) => setImmediate(resolve));
      expect(answerCount()).toBe(0);
      releaseFirst();
      expect(stopReasonOf(await first)).toBe('end_turn');
      expect(stopReasonOf(await second)).toBe('end_turn');
      expect(calls).toEqual(['first', 'second']); // 第二问确被真跑（模型第二次被调用）
      // 序不变式：两问的回复 chunk 全部先于任一应答
      const outline = rig.out.lines
        .map((line): string | null => {
          if (line.includes('第一答')) return 'chunk1';
          if (line.includes('第二答')) return 'chunk2';
          if (line.includes('"stopReason":"end_turn"')) return 'answer';
          return null;
        })
        .filter((mark): mark is string => mark !== null);
      expect(outline).toEqual(['chunk1', 'chunk2', 'answer', 'answer']);
      rig.input.end();
      await expect(rig.entry).resolves.toBe(0);
    } finally {
      releaseFirst();
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('乙：终止型收场早于 followUp 排空——流式期入队的第二问留队到第一段终态之后、由驱动续跑段消费，其回复 chunk 先于其应答（修前第一段终态即齐答 end_turn、chunk 晚于应答）', async () => {
    // 可达形（2026-12-03 落码查明）：loop 在工具批「批内一致 terminate」时 break（agent/loop.ts
    // ——早于 getFollowUpMessages 排空位）。零元素 toolUse 批按空真律恒 terminate（网关
    // finish_reason=tool_calls + 空 tool_calls 数组的协议翻译失形——任意兼容网关均可产此形）；
    // 插件 beforeToolCall 的 terminate / 工具结果 terminate 同腿。此形下流式期入队的 steer
    // 留在驱动队列越过第一段的 agent_end(completed)，由 runTurns 的搁浅件续跑腿
    // （continueConsumption → 新 enterRun）消费。修前面在第一段终态全桶齐答 end_turn——第二问在
    // 内容被处理前即收到成功应答、其回复 chunk 晚于应答（违官方「updates MUST 先于应答」）。
    const faux = fauxProvider({ provider: 'faux-terminate-strand', models: [{ id: 'm1' }] });
    let firstEntered!: () => void;
    const entered = new Promise<void>((resolve) => {
      firstEntered = resolve;
    });
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const calls: string[] = [];
    faux.setResponses([
      async () => {
        calls.push('first');
        firstEntered();
        await firstGate;
        // 零元素 toolUse 终态（content 空 + stopReason toolUse）
        return {
          role: 'assistant',
          content: [],
          usage: NO_USAGE,
          stopReason: 'toolUse',
          timestamp: 1,
        } as unknown as PiAssistantMessage;
      },
      () => {
        calls.push('second');
        return messageOf('第二答');
      },
    ]);
    const ws = tmpDir('acp-terminate-strand-ws-');
    const dataDir = tmpDir('acp-terminate-strand-data-');
    const rig = bootAcp({ faux, model: 'faux-terminate-strand/m1', ws, dataDir });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const sessionId = (
        (await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] })).result as { sessionId: string }
      ).sessionId;
      const first = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '第一问'));
      // 事件驱动等待：首个模型调用已进入（第一答流式在飞）才发第二问——第二问入 steer 队
      await entered;
      const second = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '第二问'));
      releaseFirst();
      const firstResp = await first;
      const secondResp = await second;
      expect(stopReasonOf(firstResp)).toBe('end_turn');
      expect(stopReasonOf(secondResp)).toBe('end_turn');
      expect(calls).toEqual(['first', 'second']); // 第二问确被续跑段真跑（模型第二次被调用）
      // 序不变式（按请求 id 精确对账）：第一问应答 → 第二问回复 chunk → 第二问应答。
      // 修前帧序 = 第一问应答 → 第二问应答 → 第二问回复 chunk
      type Wire = {
        id?: unknown;
        result?: { stopReason?: string };
        method?: string;
        params?: { update?: { sessionUpdate?: string; content?: { text?: string } } };
      };
      const outline = rig.out.lines
        .map((line): string | null => {
          const msg = JSON.parse(line) as Wire;
          if (msg.method === 'session/update' && (msg.params?.update?.content?.text ?? '').includes('第二答'))
            return 'chunk2';
          if (msg.id === firstResp.id && msg.result?.stopReason === 'end_turn') return 'answer1';
          if (msg.id === secondResp.id && msg.result?.stopReason === 'end_turn') return 'answer2';
          return null;
        })
        .filter((mark): mark is string => mark !== null);
      expect(outline).toEqual(['answer1', 'chunk2', 'answer2']);
      rig.input.end();
      await expect(rig.entry).resolves.toBe(0);
    } finally {
      releaseFirst();
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('乙：工具调用轮的 steer 顶注消费（turn 顶取件——message_end 携 channel steer 与同键）同样标记已消费：流式期入队的第二问随终段 end_turn 结算', async () => {
    // 第三条消费通道（种子 / followUp 排空 / steer 顶注）的消费标记覆盖锚：工具调用响应不触发
    // followUp 排空，在队 steer 在下一轮顶经 getSteeringMessages 取件（channel 'steer'）。若该
    // 通道的 message_end 不被消费标记认出，第二问会在终段仍留桶、被逐条回执兜底误答
    // -32603「输入未被处理」——本锁钉它照常 end_turn、回复 chunk 先于两问应答。
    const faux = fauxProvider({ provider: 'faux-steer-top', models: [{ id: 'm1' }] });
    let firstEntered!: () => void;
    const entered = new Promise<void>((resolve) => {
      firstEntered = resolve;
    });
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    faux.setResponses([
      async () => {
        firstEntered();
        await firstGate;
        return toolCallMessage('call-steer-top', 'read', { path: 'note.txt' });
      },
      () => messageOf('终答'),
    ]);
    const ws = tmpDir('acp-steer-top-ws-');
    writeFileSync(join(ws, 'note.txt'), 'hello note');
    const dataDir = tmpDir('acp-steer-top-data-');
    const rig = bootAcp({ faux, model: 'faux-steer-top/m1', ws, dataDir });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const sessionId = (
        (await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] })).result as { sessionId: string }
      ).sessionId;
      const first = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '读一下'));
      await entered; // 首个模型调用在飞（其响应 = 工具调用）才发第二问
      const second = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '第二问'));
      releaseFirst();
      const firstResp = await first;
      const secondResp = await second;
      expect(stopReasonOf(firstResp)).toBe('end_turn');
      expect(stopReasonOf(secondResp)).toBe('end_turn');
      type Wire = {
        id?: unknown;
        result?: { stopReason?: string };
        method?: string;
        params?: { update?: { sessionUpdate?: string; content?: { text?: string } } };
      };
      const outline = rig.out.lines
        .map((line): string | null => {
          const msg = JSON.parse(line) as Wire;
          if (msg.method === 'session/update' && (msg.params?.update?.content?.text ?? '').includes('终答'))
            return 'chunk';
          if (msg.id === firstResp.id && msg.result?.stopReason === 'end_turn') return 'answer1';
          if (msg.id === secondResp.id && msg.result?.stopReason === 'end_turn') return 'answer2';
          return null;
        })
        .filter((mark): mark is string => mark !== null);
      expect(outline).toEqual(['chunk', 'answer1', 'answer2']);
      rig.input.end();
      await expect(rig.entry).resolves.toBe(0);
    } finally {
      releaseFirst();
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('乙：在飞期叫停后在队未处理的 prompt 经撤回腿答 cancelled、零幽灵合批（2026-12-04 彻底收官批——StopReason 偏离清零）', async () => {
    // 2026-12-04 彻底收官批乙：session/cancel 经 withdrawByDedupeKey 从驱动待发队列精确移除第二问 →
    // 已消费第一问与未消费第二问均合标答 cancelled，第三问独立执行、模型上下文绝不含第二问（零幽灵）
    const faux = fauxProvider({ provider: 'faux-abort-strand', models: [{ id: 'm1' }] });
    let firstEntered!: () => void;
    const entered = new Promise<void>((resolve) => {
      firstEntered = resolve;
    });
    type Ctx = { messages: Array<{ role: string; content: unknown }> };
    const userTextsOf = (context: Ctx): string[] =>
      context.messages
        .filter((m) => m.role === 'user')
        .map((m) =>
          typeof m.content === 'string'
            ? m.content
            : Array.isArray(m.content)
              ? m.content.map((b) => ((b as { text?: unknown }).text ?? '') as string).join('')
              : '',
        )
        .filter((text) => text !== '');
    const contexts: string[][] = [];
    faux.setResponses([
      async (_context, options) => {
        // 首个模型调用进入后在飞——不自行返回，只认中止信号（协作式中止：叫停 → 以 aborted 终态收流）
        firstEntered();
        await new Promise<void>((resolve) => {
          const signal = (options as { signal?: AbortSignal } | undefined)?.signal;
          if (signal === undefined || signal.aborted) resolve();
          else signal.addEventListener('abort', () => resolve(), { once: true });
        });
        return {
          role: 'assistant',
          content: [],
          usage: NO_USAGE,
          stopReason: 'aborted',
          timestamp: 1,
        } as unknown as PiAssistantMessage;
      },
      (context) => {
        contexts.push(userTextsOf(context as unknown as Ctx));
        return messageOf('合批答');
      },
    ]);
    const ws = tmpDir('acp-abort-strand-ws-');
    const dataDir = tmpDir('acp-abort-strand-data-');
    const rig = bootAcp({ faux, model: 'faux-abort-strand/m1', ws, dataDir });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const sessionId = (
        (await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] })).result as { sessionId: string }
      ).sessionId;
      const first = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '第一问'));
      await entered;
      const second = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '第二问'));
      // 让位数拍——第二问入 steer 队（未消费）
      await new Promise((resolve) => setImmediate(resolve));
      rig.input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } })}\n`);
      const firstResp = await within(first, 8000);
      expect(firstResp, '第一问须在叫停后 8s 内应答').not.toBeNull();
      expect(firstResp!.result).toEqual({ stopReason: 'cancelled' }); // 已消费件：cancelled
      const secondResp = await within(second, 8000);
      expect(secondResp, '第二问须随叫停撤回并合标答 cancelled').not.toBeNull();
      // 2026-12-04 彻底收官批乙：在队未消费件经 withdrawByDedupeKey 从驱动队列精确移出 → 官方 cancelled
      expect(secondResp!.result).toEqual({ stopReason: 'cancelled' });
      // 第三问：第二问已撤回，绝不幽灵合批——模型只见到第一问（已落史）与第三问
      const third = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '第三问'));
      expect(stopReasonOf((await within(third, 8000))!)).toBe('end_turn');
      expect(contexts).toHaveLength(1);
      const seen = contexts[0]!;
      expect(seen, JSON.stringify(seen)).toContain('第一问');
      expect(seen, JSON.stringify(seen)).toContain('第三问');
      expect(seen, JSON.stringify(seen)).not.toContain('第二问'); // 零幽灵留队
      rig.input.end();
      await expect(rig.entry).resolves.toBe(0);
    } finally {
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('乙：并发帽排队期内取消——立即经 waitingKicks 撤回并答 cancelled（无需等持帽会话释放），槽位释放后零 LLM、零 durable 残留', async () => {
    // 2026-12-04 彻底收官批乙（B2 清偿）：等位 kick 经 withdrawByDedupeKey 从 waitingKicks 精确撤空 →
    // 即时答 cancelled（不等他会话还位），还位醒来走重验⓪直接 release、零 persistSeedsAsInjected、零 LLM。
    const faux = fauxProvider({ provider: 'faux-queue-cancel', models: [{ id: 'm1' }] });
    let releaseHolder!: () => void;
    const holderGate = new Promise<void>((resolve) => {
      releaseHolder = resolve;
    });
    let holderEntered!: () => void;
    const entered = new Promise<void>((resolve) => {
      holderEntered = resolve;
    });
    const calls: string[] = [];
    faux.setResponses([
      async () => {
        calls.push('holder');
        holderEntered();
        await holderGate;
        return messageOf('占位答');
      },
      () => {
        calls.push('queued');
        return messageOf('不应跑');
      },
    ]);
    const ws = tmpDir('acp-queue-cancel-ws-');
    const dataDir = tmpDir('acp-queue-cancel-data-');
    // 并发帽收窄到 1：占位会话的 run 持唯一一位，另一会话的 prompt 进 waitingKicks 等位段
    const rig = bootAcp({
      faux,
      model: 'faux-queue-cancel/m1',
      ws,
      dataDir,
      env: { BERRY_AGENT_MAX_CONCURRENT_RUNS: '1' },
    });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const newSession = async (): Promise<string> =>
        (
          (await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] })).result as {
            sessionId: string;
          }
        ).sessionId;
      const holder = await newSession();
      const holderPrompt = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(holder, '占位'));
      await entered; // 占位 run 已起跑并持位
      const queuedSession = await newSession();
      const queuedPrompt = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(queuedSession, '排队件'));
      // 让位数拍——微任务已跑、排队件已入 waitingKicks
      await new Promise((resolve) => setImmediate(resolve));
      rig.input.write(
        `${JSON.stringify({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: queuedSession } })}\n`,
      );
      // 关键（B2）：无需等 holder 释放槽位，立即撤空 waitingKicks 并答 cancelled
      const queuedResp = await within(queuedPrompt, 3000);
      expect(queuedResp, '等位件须在取消后立即答 cancelled（不等持帽会话释放）').not.toBeNull();
      expect(queuedResp!.result).toEqual({ stopReason: 'cancelled' });
      releaseHolder();
      expect(stopReasonOf(await holderPrompt)).toBe('end_turn'); // 还位
      await new Promise((resolve) => setImmediate(resolve));
      expect(calls).toEqual(['holder']); // 等位件醒来走重验⓪，零 LLM 收场
      rig.input.end();
      await expect(rig.entry).resolves.toBe(0);
      // durable 实证：被撤回的排队会话零 user/message 落库（零会话行——不会在下一问冒出幽灵输入）
      const probe = Persistence.open({
        dbPath: resolveDatabasePathIn(dataDir),
        dataDir,
        migrations: HOST_MIGRATION_TAIL,
      });
      try {
        expect(probe.store.getSessionRow(queuedSession)).toBeUndefined();
      } finally {
        await probe.close();
      }
    } finally {
      releaseHolder();
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('乙：run 起跑即抛（坏词思考档位 THINKING_LEVEL_INVALID——零 agent_end）→ 挂起 prompt 经逐条提交回执兜底答 -32603「run 异常终止」，不悬挂', async () => {
    const faux = fauxProvider({ provider: 'faux-launch-crash', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf('首答')]);
    const ws = tmpDir('acp-launch-crash-ws-');
    const dataDir = tmpDir('acp-launch-crash-data-');
    // 入口 1：建会话 + 首问正常收口（会话行与首事件落库——可跨进程续接）
    const first = bootAcp({ faux, model: 'faux-launch-crash/m1', ws, dataDir });
    let sessionId = '';
    try {
      await rpcAsk(first.input, first.out, 'initialize', { protocolVersion: 1 });
      sessionId = (
        (await rpcAsk(first.input, first.out, 'session/new', { cwd: ws, mcpServers: [] })).result as {
          sessionId: string;
        }
      ).sessionId;
      expect(stopReasonOf(await rpcAsk(first.input, first.out, 'session/prompt', promptOf(sessionId, '首问')))).toBe(
        'end_turn',
      );
      first.input.end();
      await expect(first.entry).resolves.toBe(0);
    } finally {
      first.input.end();
      await first.entry.catch(() => 1);
    }
    // 向已收线进程的会话日志追加坏词思考档位（手编 / 导入坏 durable 行的形——fold 全量正扫
    // 即抛）。走装载面的正规续写腿（loadSession().log.append——登记快照由装载面给全、
    // 写队列随 close 排干落库），不直捅 store 写面。
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    try {
      probe.loadSession(sessionId).log.append('session/thinking-level', { level: '__bad__' });
    } finally {
      await probe.close();
    }
    // 入口 2（独立装配——同数据目录）：续接后首问 run 起跑即抛
    const second = bootAcp({ faux, model: 'faux-launch-crash/m1', ws, dataDir });
    try {
      await rpcAsk(second.input, second.out, 'initialize', { protocolVersion: 1 });
      const load = await rpcAsk(second.input, second.out, 'session/load', { sessionId });
      expect(load.error).toBeUndefined();
      const prompt = rpcAsk(second.input, second.out, 'session/prompt', promptOf(sessionId, '再问'));
      const resp = await within(prompt, 8000);
      expect(resp, '挂起 prompt 8s 内须应答（修前悬至连接收口）').not.toBeNull();
      const error = (resp!.error ?? {}) as { code?: number; message?: string };
      expect(error.code).toBe(-32603);
      expect(error.message).toContain('run 异常终止');
      second.input.end();
      await expect(second.entry).resolves.toBe(0);
    } finally {
      second.input.end();
      await second.entry.catch(() => 1);
    }
  });

  it('乙与丁④退出序落盘失败折非零（05 §6.3#6）：persistence.flush 抛错 → EOF 收线折退 1（不再零码假绿）', async () => {
    const faux = fauxProvider({ provider: 'faux-flush-fail', models: [{ id: 'm1' }] });
    const ws = tmpDir('acp-flush-ws-');
    const dataDir = tmpDir('acp-flush-data-');
    const input = new PassThrough();
    const out = new LineRig();
    const entry = runAcpEntry({
      io: { input, output: out.stream },
      cwd: ws,
      dataDir,
      providers: [faux.provider],
      model: 'faux-flush-fail/m1',
      env: {},
      version: 'test',
      onRuntime: (rt) => {
        (rt.persistence as { flush: () => Promise<void> }).flush = async () => {
          throw new Error('disk full');
        };
      },
    });
    try {
      await rpcAsk(input, out, 'initialize', { protocolVersion: 1 });
      input.end();
      // 修前 acp-entry 未读 runtime.shutdownFlushFailure，EOF 恒退 0
      await expect(entry).resolves.toBe(1);
      expect(existsSync(join(dataDir, 'crash.log'))).toBe(false);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it(
    '丁④socket face 传输坏死感染退 1（零竞态背压逾 5s 实证）：对端停读不断连灌满缓冲 → 5s 背压逾帽仅收场该 socket face，stdio 续活，末连接退场感染码 1 且无 crash.log',
    { timeout: 20_000 },
    async () => {
      const faux = fauxProvider({ provider: 'faux-sock-stall', models: [{ id: 'm1' }] });
      faux.setResponses([() => messageOf('stdio-healthy')]);
      const ws = tmpDir('acp-sock-stall-ws-');
      const dataDir = tmpDir('acp-sock-stall-data-');
      // 事件驱动等待（不盲睡）：face 的背压逾帽日志经 logger.warn 落 process.stderr——
      // 观察到「写出背压超时」才确认服务端 socket face 确因逾帽收口
      const stderrChunks: string[] = [];
      const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
        stderrChunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
        return true;
      }) as typeof process.stderr.write);
      const holder = bootAcp({ faux, model: 'faux-sock-stall/m1', ws, dataDir });
      // 等待 holder 听好 acp.sock 后连上一枚裸 unix socket 客户端
      let sock: net.Socket | undefined;
      try {
        const sockPath = acpSocketPath(dataDir);
        const t0 = Date.now();
        for (;;) {
          try {
            sock = await new Promise<net.Socket>((resolve, reject) => {
              const s = net.connect(sockPath);
              s.once('connect', () => resolve(s));
              s.once('error', reject);
            });
            break;
          } catch {
            if (Date.now() - t0 > 4_000) throw new Error('socket 接入超时');
            await new Promise((resolve) => setTimeout(resolve, 25));
          }
        }
        const peerSocket = sock;
        peerSocket.on('error', () => {}); // 对端后续被服务端收线时吞本侧错
        let peerEnded = false;
        peerSocket.once('end', () => {
          peerEnded = true;
        });
        peerSocket.once('close', () => {
          peerEnded = true;
        });

        // 停读不断连（彻底消灭 EOF 竞态）：灌入 3 万条未初始化请求触发 ~3MB 出站错误应答，
        // 撑爆 macOS（8KB）与 Ubuntu Linux（~208KB+）双平台 AF_UNIX 缓冲使服务端 socket.write() 返 false
        peerSocket.pause();
        const batch = `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'noop' })}\n`.repeat(30_000);
        peerSocket.write(batch);

        // 等待服务端 socket face 5s 写出背压逾帽触发 shutdown(1) → socket.end()——以逾帽日志为
        // 事件锚（盲睡 5.4s 在慢机上有竞态：逾帽表自首次塞写起算，排空早于逾帽即前功尽弃）；
        // 对端恢复排空读取才能观察到半关 FIN（不读则 FIN 滞留在未读数据之后）
        await waitFor(() => stderrChunks.join('').includes('写出背压超时'), 15_000);
        peerSocket.resume();
        await waitFor(() => peerEnded, 5_000);

        // socket face 坏死不连坐 holder：stdio face 仍可完整握手与问答
        expect(await settledEarly(holder.entry)).toBe(false);
        await rpcAsk(holder.input, holder.out, 'initialize', { protocolVersion: 1 });
        const created = await rpcAsk(holder.input, holder.out, 'session/new', { cwd: ws, mcpServers: [] });
        const sessionId = (created.result as { sessionId: string }).sessionId;
        expect(stopReasonOf(await rpcAsk(holder.input, holder.out, 'session/prompt', promptOf(sessionId, 'ok')))).toBe(
          'end_turn',
        );

        // 末连接（stdio）正常 EOF 收线：受 socket face 非零终值感染退 1，且无 crash.log
        holder.input.end();
        await expect(holder.entry).resolves.toBe(1);
        expect(existsSync(join(dataDir, 'crash.log'))).toBe(false);
      } finally {
        sock?.destroy();
        holder.input.end();
        await holder.entry.catch(() => 1);
        stderrSpy.mockRestore();
      }
    },
  );
});

/* ---------------- 低级与残余遗漏清偿（03 §10.6 2026-12-03 批辛②） ---------------- */

describe('ACP 入口·低级与残余遗漏清偿（真组合根——03 §10.6 2026-12-03 批辛②）', () => {
  it('辛②（#35）：归档会话在 session/list 仍在列（缺省视图 all——归档隐匿仅属 TUI 视图语义）', async () => {
    const faux = fauxProvider({ provider: 'faux-archive', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf('答复')]);
    const ws = tmpDir('acp-archive-ws-');
    const dataDir = tmpDir('acp-archive-data-');
    const input = new PassThrough();
    const out = new LineRig();
    let capturedRuntime: HostRuntime | undefined;
    const entry = runAcpEntry({
      io: { input, output: out.stream },
      cwd: ws,
      dataDir,
      providers: [faux.provider],
      model: 'faux-archive/m1',
      env: {},
      version: 'test',
      onRuntime: (rt) => {
        capturedRuntime = rt;
      },
    });
    try {
      await rpcAsk(input, out, 'initialize', { protocolVersion: 1 });
      const created = await rpcAsk(input, out, 'session/new', { cwd: ws, mcpServers: [] });
      const sessionId = (created.result as { sessionId: string }).sessionId;
      expect(stopReasonOf(await rpcAsk(input, out, 'session/prompt', promptOf(sessionId, '建档')))).toBe('end_turn');
      // 排干写链确保 sessions 行已落库后翻归档位
      capturedRuntime!.persistence.drainSessionNow(sessionId);
      expect(capturedRuntime!.persistence.archiveSession(sessionId, true)).toBe('archived');

      // session/list 不按 active 过滤：归档会话在无过滤与按 cwd 过滤下均在列
      const listedAll = (await rpcAsk(input, out, 'session/list', {})).result as {
        sessions: Array<{ sessionId: string }>;
      };
      expect(listedAll.sessions.map((row) => row.sessionId)).toContain(sessionId);
      const listedCwd = (await rpcAsk(input, out, 'session/list', { cwd: ws })).result as {
        sessions: Array<{ sessionId: string }>;
      };
      expect(listedCwd.sessions.map((row) => row.sessionId)).toContain(sessionId);

      input.end();
      await expect(entry).resolves.toBe(0);
    } finally {
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('辛②（#41）：多连接④审批亲和端到端——stdio 会话触发工具审批时 request_permission 只达 stdio、socket 连接零外泄', async () => {
    const faux = fauxProvider({ provider: 'faux-perm-aff', models: [{ id: 'm1' }] });
    faux.setResponses([
      () => toolCallMessage('call-aff-1', 'write', { path: 'aff.txt', content: 'only-stdio' }),
      () => messageOf('写完了'),
    ]);
    const ws = tmpDir('acp-perm-aff-ws-');
    const dataDir = tmpDirWithAskPolicy('acp-perm-aff-data-');
    const holder = bootAcp({ faux, model: 'faux-perm-aff/m1', ws, dataDir });
    const sockRig = await connectRig(acpSocketPath(dataDir));
    try {
      await rpcAsk(holder.input, holder.out, 'initialize', { protocolVersion: 1 });
      await sockRig.ask('initialize', { protocolVersion: 1 });
      // socket 连接自建独立会话（未订阅 stdio 的会话）
      const sockCreated = await sockRig.ask('session/new', { cwd: ws, mcpServers: [] });
      expect((sockCreated.result as { sessionId?: string }).sessionId).toBeDefined();

      const stdioCreated = await rpcAsk(holder.input, holder.out, 'session/new', { cwd: ws, mcpServers: [] });
      const stdioSession = (stdioCreated.result as { sessionId: string }).sessionId;

      const promptPromise = rpcAsk(holder.input, holder.out, 'session/prompt', promptOf(stdioSession, '写文件'));
      await waitFor(() => permissionRequestsOf(holder.out.lines).length >= 1);
      // 稍等一拍确认 socket 连接零 request_permission 外泄（后端 isSubscribed 亲和闸）
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(permissionRequestsOf(sockRig.lines)).toEqual([]);

      const req = permissionRequestsOf(holder.out.lines)[0]!;
      holder.input.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { outcome: { outcome: 'selected', optionId: 'allow-once' } } })}\n`,
      );
      expect(stopReasonOf(await promptPromise)).toBe('end_turn');
      expect(permissionRequestsOf(sockRig.lines)).toEqual([]);
      expect(readFileSync(join(ws, 'aff.txt'), 'utf8')).toBe('only-stdio');

      holder.input.end();
      sockRig.end();
      await expect(holder.entry).resolves.toBe(0);
    } finally {
      holder.input.end();
      sockRig.end();
      await holder.entry.catch(() => 1);
    }
  });
});

/* ---------------- ACP 彻底收官批组合级锁（03 §10.6 2026-12-04 丙②） ---------------- */

describe('ACP 入口·彻底收官批组合锁（真组合根——03 §10.6 2026-12-04 丙②）', () => {
  const userTextsOf = (context: { messages: Array<{ role: string; content: unknown }> }): string[] =>
    context.messages
      .filter((m) => m.role === 'user')
      .map((m) =>
        typeof m.content === 'string'
          ? m.content
          : Array.isArray(m.content)
            ? m.content.map((b) => ((b as { text?: unknown }).text ?? '') as string).join('')
            : '',
      )
      .filter((text) => text !== '');

  it('丙②·入口级 agent_start 后崩溃 → prompt 应答：真磁盘插件 agent_pre_step 抛错 → session/prompt 必得 -32603 含「对话意外中断：」不悬挂，连接存活', async () => {
    const ws = tmpDir('acp-prestep-crash-ws-');
    const dataDir = tmpDir('acp-prestep-crash-data-');
    // 真盘第三方插件：仅在首次 agent_pre_step 抛错（触发 agent_start 已外推而无 agent_end 的崩溃逃逸）
    const pluginDir = join(dataDir, 'plugins', 'node_modules', 'acp-prestep-boom');
    mkdirSync(pluginDir, { recursive: true });
    writeFileSync(
      join(pluginDir, 'package.json'),
      JSON.stringify({ name: 'acp-prestep-boom', version: '1.0.0', berryAgent: { entry: 'entry.js' } }),
    );
    writeFileSync(
      join(pluginDir, 'entry.js'),
      [
        'export const inject = [];',
        'let tripped = false;',
        'export default async (ctx) => {',
        '  ctx.on("agent_pre_step", (value) => {',
        '    if (!tripped) { tripped = true; throw new Error("pre-step boom"); }',
        '    return value;',
        '  });',
        '};',
      ].join('\n'),
    );
    writeFileSync(join(dataDir, 'enabled.yaml'), 'plugins:\n  - id: acp-prestep-boom\n');
    writeFileSync(
      join(dataDir, 'plugins', 'ledger.json'),
      JSON.stringify({ 'acp-prestep-boom': { installPath: 'plugins/node_modules/acp-prestep-boom' } }),
    );
    const faux = fauxProvider({ provider: 'faux-prestep-boom', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf('恢复后的答复')]);
    const rig = bootAcp({ faux, model: 'faux-prestep-boom/m1', ws, dataDir });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const sessionId = (
        (await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] })).result as { sessionId: string }
      ).sessionId;
      const crashed = await within(rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '触爆')), 8000);
      expect(crashed, 'agent_start 后崩溃须即时以错误应答，不得悬挂').not.toBeNull();
      expect(crashed!.result).toBeUndefined();
      expect(errorShapeOf(crashed!).code).toBe(-32603);
      expect(errorShapeOf(crashed!).message).toContain('对话意外中断：pre-step boom');
      // 连接与会话均存活：下一问不再抛错，正常 end_turn
      const recovered = await within(rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, '续问')), 8000);
      expect(recovered, '崩溃后同连接续问须正常收口').not.toBeNull();
      expect(stopReasonOf(recovered!)).toBe('end_turn');
      rig.input.end();
      await expect(rig.entry).resolves.toBe(0);
    } finally {
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('丙②·多 face 同会话叫停（在飞 + 在队）：stdio 发双问、socket 发 session/cancel → 两问均 cancelled，第三问零幽灵第二问', async () => {
    const faux = fauxProvider({ provider: 'faux-mux-cancel', models: [{ id: 'm1' }] });
    let enteredFirst!: () => void;
    const firstIn = new Promise<void>((resolve) => {
      enteredFirst = resolve;
    });
    const contexts: string[][] = [];
    faux.setResponses([
      async (_ctx, options) => {
        enteredFirst();
        await new Promise<void>((resolve) => {
          const signal = (options as { signal?: AbortSignal } | undefined)?.signal;
          if (signal === undefined || signal.aborted) resolve();
          else signal.addEventListener('abort', () => resolve(), { once: true });
        });
        return {
          role: 'assistant',
          content: [],
          usage: NO_USAGE,
          stopReason: 'aborted',
          timestamp: 1,
        } as unknown as PiAssistantMessage;
      },
      (context) => {
        contexts.push(userTextsOf(context as unknown as { messages: Array<{ role: string; content: unknown }> }));
        return messageOf('第三答');
      },
    ]);
    const ws = tmpDir('acp-mux-cancel-ws-');
    const dataDir = tmpDir('acp-mux-cancel-data-');
    const holder = bootAcp({ faux, model: 'faux-mux-cancel/m1', ws, dataDir });
    const sockRig = await connectRig(acpSocketPath(dataDir));
    try {
      await rpcAsk(holder.input, holder.out, 'initialize', { protocolVersion: 1 });
      await sockRig.ask('initialize', { protocolVersion: 1 });
      const sessionId = (
        (await rpcAsk(holder.input, holder.out, 'session/new', { cwd: ws, mcpServers: [] })).result as {
          sessionId: string;
        }
      ).sessionId;
      const first = rpcAsk(holder.input, holder.out, 'session/prompt', promptOf(sessionId, '跨面一'));
      await firstIn;
      const second = rpcAsk(holder.input, holder.out, 'session/prompt', promptOf(sessionId, '跨面二'));
      await new Promise((resolve) => setImmediate(resolve));
      // 由另一条连接（socket face）对同一会话叫停
      expect((await sockRig.ask('session/cancel', { sessionId })).result).toEqual({});
      expect((await within(first, 8000))!.result).toEqual({ stopReason: 'cancelled' });
      expect((await within(second, 8000))!.result).toEqual({ stopReason: 'cancelled' });
      // 第三问独立执行：上下文绝不含「跨面二」
      const third = await within(
        rpcAsk(holder.input, holder.out, 'session/prompt', promptOf(sessionId, '跨面三')),
        8000,
      );
      expect(stopReasonOf(third!)).toBe('end_turn');
      expect(contexts).toHaveLength(1);
      expect(contexts[0]).toContain('跨面三');
      expect(contexts[0]).not.toContain('跨面二');
      holder.input.end();
      sockRig.end();
      await expect(holder.entry).resolves.toBe(0);
    } finally {
      holder.input.end();
      sockRig.end();
      await holder.entry.catch(() => 1);
    }
  });

  it('丙②·多 face 同会话叫停（idle + 并发帽 waitingKicks 等位，Major-2 回归锁）：socket 叫停 → stdio 在持帽释放前即时答 cancelled、释放后零 LLM 零 durable 残留', async () => {
    const faux = fauxProvider({ provider: 'faux-mux-wait-cancel', models: [{ id: 'm1' }] });
    let releaseHolder!: () => void;
    const holderGate = new Promise<void>((resolve) => {
      releaseHolder = resolve;
    });
    let holderIn!: () => void;
    const entered = new Promise<void>((resolve) => {
      holderIn = resolve;
    });
    const calls: string[] = [];
    faux.setResponses([
      async () => {
        calls.push('holder');
        holderIn();
        await holderGate;
        return messageOf('占位答');
      },
      () => {
        calls.push('should-not-run');
        return messageOf('不应跑');
      },
    ]);
    const ws = tmpDir('acp-mux-wait-ws-');
    const dataDir = tmpDir('acp-mux-wait-data-');
    const holder = bootAcp({
      faux,
      model: 'faux-mux-wait-cancel/m1',
      ws,
      dataDir,
      env: { BERRY_AGENT_MAX_CONCURRENT_RUNS: '1' },
    });
    const sockRig = await connectRig(acpSocketPath(dataDir));
    try {
      await rpcAsk(holder.input, holder.out, 'initialize', { protocolVersion: 1 });
      await sockRig.ask('initialize', { protocolVersion: 1 });
      const sHold = (
        (await rpcAsk(holder.input, holder.out, 'session/new', { cwd: ws, mcpServers: [] })).result as {
          sessionId: string;
        }
      ).sessionId;
      const holdPrompt = rpcAsk(holder.input, holder.out, 'session/prompt', promptOf(sHold, '占位'));
      await entered;
      const sWait = (
        (await rpcAsk(holder.input, holder.out, 'session/new', { cwd: ws, mcpServers: [] })).result as {
          sessionId: string;
        }
      ).sessionId;
      const waitPrompt = rpcAsk(holder.input, holder.out, 'session/prompt', promptOf(sWait, '跨面等位'));
      await new Promise((resolve) => setImmediate(resolve));
      // socket 连接对 sWait 发 session/cancel → onSessionInterrupted 扇出给 stdio face 立即撤空 waitingKicks
      expect((await sockRig.ask('session/cancel', { sessionId: sWait })).result).toEqual({});
      // 关键：在 holder 尚未释放槽位时 stdio 就已收到 cancelled
      const waitResp = await within(waitPrompt, 3000);
      expect(waitResp, '跨连接对 idle 等位件叫停须即时答 cancelled').not.toBeNull();
      expect(waitResp!.result).toEqual({ stopReason: 'cancelled' });
      releaseHolder();
      expect(stopReasonOf(await holdPrompt)).toBe('end_turn');
      await new Promise((resolve) => setImmediate(resolve));
      expect(calls).toEqual(['holder']);
      holder.input.end();
      sockRig.end();
      await expect(holder.entry).resolves.toBe(0);
      // durable 实证：sWait 零落库残留（无会话行）
      const probe = Persistence.open({
        dbPath: resolveDatabasePathIn(dataDir),
        dataDir,
        migrations: HOST_MIGRATION_TAIL,
      });
      try {
        expect(probe.store.getSessionRow(sWait)).toBeUndefined();
      } finally {
        await probe.close();
      }
    } finally {
      releaseHolder();
      holder.input.end();
      sockRig.end();
      await holder.entry.catch(() => 1);
    }
  });

  it('丙②·多 face 跨连接 idle + 微任务窗叫停（B-M1 实证锁）：Face 1（stdio）发 prompt 后同 tick 由 Face 2（in-memory socket）发 session/cancel → Face 1 即时答 cancelled、零 LLM、零 durable', async () => {
    const faux = fauxProvider({ provider: 'faux-micro-cancel', models: [{ id: 'm1' }] });
    let llmCalls = 0;
    faux.setResponses([
      () => {
        llmCalls += 1;
        return messageOf('不应跑');
      },
    ]);
    const ws = tmpDir('acp-micro-cancel-ws-');
    const dataDir = tmpDir('acp-micro-cancel-data-');
    let onConnection: ((socket: net.Socket) => void) | undefined;
    const input = new PassThrough();
    const out = new LineRig();
    const entry = runAcpEntry({
      io: { input, output: out.stream },
      cwd: ws,
      dataDir,
      providers: [faux.provider],
      model: 'faux-micro-cancel/m1',
      env: {},
      version: 'test',
      listenShare: async (opts) => {
        onConnection = opts.onConnection;
        return { close: () => {} };
      },
    });
    const sockOut = new LineRig();
    const sockDup = new Duplex({
      read() {},
      write(chunk, _enc, cb) {
        sockOut.stream.write(chunk);
        cb();
      },
    });
    try {
      await rpcAsk(input, out, 'initialize', { protocolVersion: 1 });
      await waitFor(() => onConnection !== undefined);
      onConnection!(sockDup as unknown as net.Socket);
      // Face 2 握手
      const initId = 8001;
      sockDup.push(
        `${JSON.stringify({ jsonrpc: '2.0', id: initId, method: 'initialize', params: { protocolVersion: 1 } })}\n`,
      );
      await waitFor(() => sockOut.lines.some((l) => (JSON.parse(l) as { id?: number }).id === initId));
      const sessionId = (
        (await rpcAsk(input, out, 'session/new', { cwd: ws, mcpServers: [] })).result as { sessionId: string }
      ).sessionId;
      const beforeFace1 = out.lines.length;
      const beforeFace2 = sockOut.lines.length;
      const pId = 9001;
      const cId = 9002;
      // 关键（真跨 face 同 tick）：Face 1 同步提交入 pendingMicrotasks，紧接同一 tick 由 Face 2 发 session/cancel
      // （Face 2 自身挂起桶空——必须依赖 interruptSession 步骤 (2)/(4) 同步 preSettled:'aborted' 结清 Face 1）
      input.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: pId, method: 'session/prompt', params: promptOf(sessionId, '跨面微任务问') })}\n`,
      );
      sockDup.push(`${JSON.stringify({ jsonrpc: '2.0', id: cId, method: 'session/cancel', params: { sessionId } })}\n`);
      await waitFor(
        () =>
          out.lines.slice(beforeFace1).some((l) => (JSON.parse(l) as { id?: number }).id === pId) &&
          sockOut.lines.slice(beforeFace2).some((l) => (JSON.parse(l) as { id?: number }).id === cId),
      );
      await new Promise((resolve) => setImmediate(resolve));
      const f1Frames = out.lines.slice(beforeFace1).map((l) => JSON.parse(l) as { id?: number; result?: unknown });
      const f2Frames = sockOut.lines.slice(beforeFace2).map((l) => JSON.parse(l) as { id?: number; result?: unknown });
      expect(f1Frames.find((f) => f.id === pId)?.result).toEqual({ stopReason: 'cancelled' });
      expect(f2Frames.find((f) => f.id === cId)?.result).toEqual({});
      expect(llmCalls).toBe(0);
      sockDup.push(null);
      input.end();
      await expect(entry).resolves.toBe(0);
      const probe = Persistence.open({
        dbPath: resolveDatabasePathIn(dataDir),
        dataDir,
        migrations: HOST_MIGRATION_TAIL,
      });
      try {
        expect(probe.store.getSessionRow(sessionId)).toBeUndefined();
      } finally {
        await probe.close();
      }
    } finally {
      sockDup.push(null);
      input.end();
      await entry.catch(() => 1);
    }
  });

  it('丙②·并发帽满下同会话「在飞 #1 + 等位 #2」失败形（B2 端到端锁）：#1 失败（length / error）→ #2 立即撤回得可安全重发文案，槽位释放后零二次 LLM、零迟到 chunk、零 durable #2', async () => {
    for (const stopReason of ['length', 'error'] as const) {
      const faux = fauxProvider({ provider: `faux-cap-fail-${stopReason}`, models: [{ id: 'm1' }] });
      let releaseHolder!: () => void;
      const holderGate = new Promise<void>((resolve) => {
        releaseHolder = resolve;
      });
      let holderIn!: () => void;
      const holderEntered = new Promise<void>((resolve) => {
        holderIn = resolve;
      });
      let firstIn!: () => void;
      const firstEntered = new Promise<void>((resolve) => {
        firstIn = resolve;
      });
      let releaseFirst!: () => void;
      const firstGate = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      const calls: string[] = [];
      faux.setResponses([
        async () => {
          calls.push('holder');
          holderIn();
          await holderGate;
          return messageOf('占位答');
        },
        async () => {
          calls.push('m1');
          firstIn();
          await firstGate;
          return {
            role: 'assistant',
            content: [],
            usage: NO_USAGE,
            stopReason,
            ...(stopReason === 'error' ? { errorMessage: 'fatal non-retryable' } : {}),
            timestamp: 1,
          } as unknown as PiAssistantMessage;
        },
        () => {
          calls.push('m2-ghost');
          return messageOf('幽灵流式回复');
        },
      ]);
      const ws = tmpDir(`acp-cap-fail-${stopReason}-ws-`);
      const dataDir = tmpDir(`acp-cap-fail-${stopReason}-data-`);
      const rig = bootAcp({
        faux,
        model: `faux-cap-fail-${stopReason}/m1`,
        ws,
        dataDir,
        env: { BERRY_AGENT_MAX_CONCURRENT_RUNS: '1' },
      });
      try {
        await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
        const newSession = async (): Promise<string> =>
          (
            (await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] })).result as {
              sessionId: string;
            }
          ).sessionId;
        const sHold = await newSession();
        const holdP = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sHold, '占位'));
        await holderEntered;
        // 同一会话 sTarget 连续发 M1 与 M2：因帽满且 currentRun 未置，双双进入 waitingKicks
        const sTarget = await newSession();
        const m1P = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sTarget, '目标一'));
        const m2P = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sTarget, '目标二'));
        await new Promise((resolve) => setImmediate(resolve));
        // 释放占位 → M1 取位进在飞，M2 仍在 waitingKicks 等位
        releaseHolder();
        expect(stopReasonOf(await holdP)).toBe('end_turn');
        await firstEntered;
        // 放行 M1 以 length / error 失败收口
        releaseFirst();
        const r1 = await within(m1P, 8000);
        expect(r1).not.toBeNull();
        if (stopReason === 'length') expect(r1!.result).toEqual({ stopReason: 'max_tokens' });
        else expect(errorShapeOf(r1!).code).toBe(-32603);
        const r2 = await within(m2P, 8000);
        expect(r2).not.toBeNull();
        expect(r2!.result).toBeUndefined(); // 绝不给未消费的 M2 发 max_tokens
        expect(errorShapeOf(r2!).code).toBe(-32603);
        expect(errorShapeOf(r2!).message).toBe('输入未被处理（前序 run 失败，本条已从会话队列撤回——可安全重发）');
        // 等微任务与排空稳定：M2 醒来走重验⓪直接 release，零幽灵 LLM 与零幽灵 chunk
        await new Promise((resolve) => setTimeout(resolve, 40));
        expect(calls).toEqual(['holder', 'm1']);
        expect(rig.out.lines.some((l) => l.includes('幽灵流式回复'))).toBe(false);
        rig.input.end();
        await expect(rig.entry).resolves.toBe(0);
        const probe = Persistence.open({
          dbPath: resolveDatabasePathIn(dataDir),
          dataDir,
          migrations: HOST_MIGRATION_TAIL,
        });
        try {
          const users = probe
            .loadSession(sTarget)
            .log.events()
            .filter((e) => e.type === 'user/message')
            .map((e) => (e.data as { content?: unknown }).content);
          expect(users).toEqual(['目标一']); // 零「目标二」durable 残留
        } finally {
          await probe.close();
        }
      } finally {
        releaseHolder();
        releaseFirst();
        rig.input.end();
        await rig.entry.catch(() => 1);
      }
    }
  });

  it('丙②·并发帽满下同会话「在飞 #1 + 等位 #2」叫停形（B1 / B2 端到端锁）：session/cancel 同步撤空 #2 且打断 #1 → 两问均 cancelled、零二次 LLM、零 #2 durable 残留', async () => {
    const faux = fauxProvider({ provider: 'faux-cap-cancel', models: [{ id: 'm1' }] });
    let releaseHolder!: () => void;
    const holderGate = new Promise<void>((resolve) => {
      releaseHolder = resolve;
    });
    let holderIn!: () => void;
    const holderEntered = new Promise<void>((resolve) => {
      holderIn = resolve;
    });
    let firstIn!: () => void;
    const firstEntered = new Promise<void>((resolve) => {
      firstIn = resolve;
    });
    const calls: string[] = [];
    faux.setResponses([
      async () => {
        calls.push('holder');
        holderIn();
        await holderGate;
        return messageOf('占位答');
      },
      async (_ctx, options) => {
        calls.push('m1');
        firstIn();
        await new Promise<void>((resolve) => {
          const signal = (options as { signal?: AbortSignal } | undefined)?.signal;
          if (signal === undefined || signal.aborted) resolve();
          else signal.addEventListener('abort', () => resolve(), { once: true });
        });
        return {
          role: 'assistant',
          content: [],
          usage: NO_USAGE,
          stopReason: 'aborted',
          timestamp: 1,
        } as unknown as PiAssistantMessage;
      },
      () => {
        calls.push('m2-ghost');
        return messageOf('不应跑');
      },
    ]);
    const ws = tmpDir('acp-cap-cancel-ws-');
    const dataDir = tmpDir('acp-cap-cancel-data-');
    const rig = bootAcp({
      faux,
      model: 'faux-cap-cancel/m1',
      ws,
      dataDir,
      env: { BERRY_AGENT_MAX_CONCURRENT_RUNS: '1' },
    });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const newSession = async (): Promise<string> =>
        (
          (await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] })).result as {
            sessionId: string;
          }
        ).sessionId;
      const sHold = await newSession();
      const holdP = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sHold, '占位'));
      await holderEntered;
      const sTarget = await newSession();
      const m1P = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sTarget, '目标一'));
      const m2P = rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sTarget, '目标二'));
      await new Promise((resolve) => setImmediate(resolve));
      releaseHolder();
      expect(stopReasonOf(await holdP)).toBe('end_turn');
      await firstEntered; // M1 在飞，M2 仍在 waitingKicks 等位
      expect((await rpcAsk(rig.input, rig.out, 'session/cancel', { sessionId: sTarget })).result).toEqual({});
      expect((await within(m2P, 3000))!.result).toEqual({ stopReason: 'cancelled' });
      expect((await within(m1P, 8000))!.result).toEqual({ stopReason: 'cancelled' });
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(calls).toEqual(['holder', 'm1']);
      rig.input.end();
      await expect(rig.entry).resolves.toBe(0);
      const probe = Persistence.open({
        dbPath: resolveDatabasePathIn(dataDir),
        dataDir,
        migrations: HOST_MIGRATION_TAIL,
      });
      try {
        const users = probe
          .loadSession(sTarget)
          .log.events()
          .filter((e) => e.type === 'user/message')
          .map((e) => (e.data as { content?: unknown }).content);
        expect(users).toEqual(['目标一']); // 零「目标二」durable 残留
      } finally {
        await probe.close();
      }
    } finally {
      releaseHolder();
      rig.input.end();
      await rig.entry.catch(() => 1);
    }
  });

  it('丙②·acp-entry 宿主退订回调生效锁（B-Blocker 行为分岔锁）：两路监听各自可判别——死 face 收线后既不借 onSessionInterrupted 误撤队列，也不借 onPromptSettled 误撤或写错误日志', async () => {
    // 腿 1（判别 sessionInterruptedListeners.delete）：
    // Face 1 持在飞 M1，Face 2 入队 M2 后断线收口；随后 Face 1 发 session/cancel →
    // 若 Face 2 已退订，Face 2 不会撤回 M2，M2 留队并随 M3 一并进入模型上下文；
    // 若删掉 sessionInterruptedListeners.delete，僵尸 Face 2 会误撤 M2，M3 见不到 M2（必红）。
    {
      const faux = fauxProvider({ provider: 'faux-unsub-int', models: [{ id: 'm1' }] });
      let m1In!: () => void;
      const m1Entered = new Promise<void>((resolve) => {
        m1In = resolve;
      });
      const contexts: string[][] = [];
      faux.setResponses([
        async (_ctx, options) => {
          m1In();
          await new Promise<void>((resolve) => {
            const signal = (options as { signal?: AbortSignal } | undefined)?.signal;
            if (signal === undefined || signal.aborted) resolve();
            else signal.addEventListener('abort', () => resolve(), { once: true });
          });
          return {
            role: 'assistant',
            content: [],
            usage: NO_USAGE,
            stopReason: 'aborted',
            timestamp: 1,
          } as unknown as PiAssistantMessage;
        },
        (ctx) => {
          contexts.push(userTextsOf(ctx as unknown as { messages: Array<{ role: string; content: unknown }> }));
          return messageOf('续答');
        },
      ]);
      const ws = tmpDir('acp-unsub-int-ws-');
      const dataDir = tmpDir('acp-unsub-int-data-');
      let onConnection: ((socket: net.Socket) => void) | undefined;
      const input = new PassThrough();
      const out = new LineRig();
      const entry = runAcpEntry({
        io: { input, output: out.stream },
        cwd: ws,
        dataDir,
        providers: [faux.provider],
        model: 'faux-unsub-int/m1',
        env: {},
        version: 'test',
        listenShare: async (opts) => {
          onConnection = opts.onConnection;
          return { close: () => {} };
        },
      });
      const sockOut = new LineRig();
      const sockDup = new Duplex({
        read() {},
        write(chunk, _enc, cb) {
          sockOut.stream.write(chunk);
          cb();
        },
      });
      try {
        await rpcAsk(input, out, 'initialize', { protocolVersion: 1 });
        await waitFor(() => onConnection !== undefined);
        onConnection!(sockDup as unknown as net.Socket);
        sockDup.push(
          `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } })}\n`,
        );
        await waitFor(() => sockOut.lines.length >= 1);
        const sid = (
          (await rpcAsk(input, out, 'session/new', { cwd: ws, mcpServers: [] })).result as { sessionId: string }
        ).sessionId;
        const m1P = rpcAsk(input, out, 'session/prompt', promptOf(sid, '活面一'));
        await m1Entered;
        // Face 2 投递 M2 入 driver.queue 后直接 EOF 断线收口
        sockDup.push(
          `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/prompt', params: promptOf(sid, '断线面二') })}\n`,
        );
        await new Promise((resolve) => setImmediate(resolve));
        sockDup.push(null);
        await new Promise((resolve) => setTimeout(resolve, 40));
        // Face 1 叫停：若 Face 2 已退订，其不会撤回「断线面二」；若未退订，僵尸 Face 2 会误撤
        expect((await rpcAsk(input, out, 'session/cancel', { sessionId: sid })).result).toEqual({});
        expect((await within(m1P, 8000))!.result).toEqual({ stopReason: 'cancelled' });
        expect(stopReasonOf((await within(rpcAsk(input, out, 'session/prompt', promptOf(sid, '活面三')), 8000))!)).toBe(
          'end_turn',
        );
        expect(contexts).toHaveLength(1);
        expect(contexts[0]).toContain('断线面二'); // 证明僵尸 Face 2 确已退订、未误撤
        input.end();
        await expect(entry).resolves.toBe(0);
      } finally {
        sockDup.push(null);
        input.end();
        await entry.catch(() => 1);
      }
    }

    // 腿 2（判别 promptSettledListeners.delete）：
    // Face 1 持在飞 M1（将失败收口），Face 2 入队 M2（搭 M1 run promise）后断线收口；
    // 放行 M1 失败后，若 Face 2 已退订，其 onPromptSettled 绝不被触达（既不误撤 M2，也不在 stderr 打
    // 「输入未被处理（本条未进入该次 run，已从会话队列撤回——可安全重发）」）；若删掉退订则两项俱红。
    {
      const faux = fauxProvider({ provider: 'faux-unsub-settle', models: [{ id: 'm1' }] });
      let m1In!: () => void;
      const m1Entered = new Promise<void>((resolve) => {
        m1In = resolve;
      });
      let releaseM1!: () => void;
      const m1Gate = new Promise<void>((resolve) => {
        releaseM1 = resolve;
      });
      const contexts: string[][] = [];
      faux.setResponses([
        async () => {
          m1In();
          await m1Gate;
          return {
            role: 'assistant',
            content: [],
            usage: NO_USAGE,
            stopReason: 'error',
            errorMessage: 'non-retryable boom',
            timestamp: 1,
          } as unknown as PiAssistantMessage;
        },
        (ctx) => {
          contexts.push(userTextsOf(ctx as unknown as { messages: Array<{ role: string; content: unknown }> }));
          return messageOf('恢复答');
        },
      ]);
      const ws = tmpDir('acp-unsub-settle-ws-');
      const dataDir = tmpDir('acp-unsub-settle-data-');
      const stderrChunks: string[] = [];
      const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => {
        stderrChunks.push(String(chunk));
        return true;
      }) as typeof process.stderr.write);
      let onConnection: ((socket: net.Socket) => void) | undefined;
      const input = new PassThrough();
      const out = new LineRig();
      const entry = runAcpEntry({
        io: { input, output: out.stream },
        cwd: ws,
        dataDir,
        providers: [faux.provider],
        model: 'faux-unsub-settle/m1',
        env: {},
        version: 'test',
        listenShare: async (opts) => {
          onConnection = opts.onConnection;
          return { close: () => {} };
        },
      });
      const sockOut = new LineRig();
      const sockDup = new Duplex({
        read() {},
        write(chunk, _enc, cb) {
          sockOut.stream.write(chunk);
          cb();
        },
      });
      try {
        await rpcAsk(input, out, 'initialize', { protocolVersion: 1 });
        await waitFor(() => onConnection !== undefined);
        onConnection!(sockDup as unknown as net.Socket);
        sockDup.push(
          `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } })}\n`,
        );
        await waitFor(() => sockOut.lines.length >= 1);
        const sid = (
          (await rpcAsk(input, out, 'session/new', { cwd: ws, mcpServers: [] })).result as { sessionId: string }
        ).sessionId;
        const m1P = rpcAsk(input, out, 'session/prompt', promptOf(sid, '失败一'));
        await m1Entered;
        sockDup.push(
          `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/prompt', params: promptOf(sid, '断线回执二') })}\n`,
        );
        await new Promise((resolve) => setImmediate(resolve));
        sockDup.push(null);
        await new Promise((resolve) => setTimeout(resolve, 40));
        releaseM1();
        expect(errorShapeOf((await within(m1P, 8000))!).code).toBe(-32603);
        await new Promise((resolve) => setImmediate(resolve));
        // 若 Face 2 未退订，onPromptSettled 会给「断线回执二」打日志并撤回它
        expect(stderrChunks.join('')).not.toContain('本条未进入该次 run，已从会话队列撤回');
        expect(stopReasonOf((await within(rpcAsk(input, out, 'session/prompt', promptOf(sid, '续问三')), 8000))!)).toBe(
          'end_turn',
        );
        expect(contexts).toHaveLength(1);
        expect(contexts[0]).toContain('断线回执二');
        input.end();
        await expect(entry).resolves.toBe(0);
      } finally {
        releaseM1();
        stderrSpy.mockRestore();
        sockDup.push(null);
        input.end();
        await entry.catch(() => 1);
      }
    }
  });

  it('丙②·A-M1 回归锁：Face A 同时有在队 P2 与微任务 P1 且写流同步触发 EPIPE 时，Face B 发 session/cancel 仍先撤净 P2 再发微任务预结算，零幽灵 P2 污染后续问答', async () => {
    const faux = fauxProvider({ provider: 'faux-epipe-order', models: [{ id: 'm1' }] });
    let m0In!: () => void;
    const m0Entered = new Promise<void>((resolve) => {
      m0In = resolve;
    });
    const contexts: string[][] = [];
    faux.setResponses([
      async (_ctx, options) => {
        m0In();
        await new Promise<void>((resolve) => {
          const signal = (options as { signal?: AbortSignal } | undefined)?.signal;
          if (signal === undefined || signal.aborted) resolve();
          else signal.addEventListener('abort', () => resolve(), { once: true });
        });
        return {
          role: 'assistant',
          content: [],
          usage: NO_USAGE,
          stopReason: 'aborted',
          timestamp: 1,
        } as unknown as PiAssistantMessage;
      },
      (ctx) => {
        contexts.push(userTextsOf(ctx as unknown as { messages: Array<{ role: string; content: unknown }> }));
        return messageOf('净答');
      },
    ]);
    const ws = tmpDir('acp-epipe-order-ws-');
    const dataDir = tmpDir('acp-epipe-order-data-');
    let onConnection: ((socket: net.Socket) => void) | undefined;
    let armEpipe = false;
    const faceAIn = new PassThrough();
    const faceAOut = new LineRig();
    const origWrite = faceAOut.stream.write.bind(faceAOut.stream);
    // 武装后，Face A 下一次写出同步发 EPIPE（模拟对端管道已亡、触发 faceA.shutdown(1) 退订）
    faceAOut.stream.write = ((...args: Parameters<PassThrough['write']>) => {
      if (armEpipe) {
        armEpipe = false;
        faceAOut.stream.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
        return false;
      }
      return origWrite(...args);
    }) as PassThrough['write'];
    const entry = runAcpEntry({
      io: { input: faceAIn, output: faceAOut.stream },
      cwd: ws,
      dataDir,
      providers: [faux.provider],
      model: 'faux-epipe-order/m1',
      env: {},
      version: 'test',
      listenShare: async (opts) => {
        onConnection = opts.onConnection;
        return { close: () => {} };
      },
    });
    const faceBOut = new LineRig();
    const faceBDup = new Duplex({
      read() {},
      write(chunk, _enc, cb) {
        faceBOut.stream.write(chunk);
        cb();
      },
    });
    try {
      await rpcAsk(faceAIn, faceAOut, 'initialize', { protocolVersion: 1 });
      await waitFor(() => onConnection !== undefined);
      onConnection!(faceBDup as unknown as net.Socket);
      faceBDup.push(
        `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } })}\n`,
      );
      await waitFor(() => faceBOut.lines.length >= 1);
      const sid = (
        (await rpcAsk(faceAIn, faceAOut, 'session/new', { cwd: ws, mcpServers: [] })).result as { sessionId: string }
      ).sessionId;
      // M0 在飞
      faceAIn.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'session/prompt', params: promptOf(sid, '在飞零') })}\n`,
      );
      await m0Entered;
      // P2 入 driver.queue（微任务先跑完）
      faceAIn.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'session/prompt', params: promptOf(sid, '在队幽灵二') })}\n`,
      );
      await new Promise((resolve) => setImmediate(resolve));
      // 武装 EPIPE：此时同一 tick 内 Face A 发 P1（进 pendingMicrotasks），Face B 紧接发 session/cancel
      armEpipe = true;
      faceAIn.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: 12, method: 'session/prompt', params: promptOf(sid, '微任务一') })}\n`,
      );
      faceBDup.push(
        `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/cancel', params: { sessionId: sid } })}\n`,
      );
      await waitFor(() => faceBOut.lines.some((l) => (JSON.parse(l) as { id?: number }).id === 2));
      await new Promise((resolve) => setTimeout(resolve, 40));
      // 存活的 Face B 续问：绝不能见到「在队幽灵二」或「微任务一」
      faceBDup.push(
        `${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'session/prompt', params: promptOf(sid, '活面续三') })}\n`,
      );
      await waitFor(() => faceBOut.lines.some((l) => (JSON.parse(l) as { id?: number }).id === 3));
      expect(contexts).toHaveLength(1);
      expect(contexts[0]).toContain('活面续三');
      expect(contexts[0]).not.toContain('在队幽灵二');
      expect(contexts[0]).not.toContain('微任务一');
      faceBDup.push(null);
      faceAIn.end();
      await expect(entry).resolves.toBe(1); // Face A EPIPE 感染退出码 1
    } finally {
      faceBDup.push(null);
      faceAIn.end();
      await entry.catch(() => 1);
    }
  });
});

/* ---------------- auto-approve 启动提示（锁 (k)——码面冷读甲路 S4：ACP 入口 stderr 写入位补锁） ---------------- */

describe('auto-approve 启动提示 ACP 入口 stderr 位（锁 (k)——2026-12-07 全自动审批策略值批）', () => {
  const NOTICE_WW =
    '审批策略 auto-approve：沙箱在座（工作区写）——沙箱内动作免问直跑，沙箱之外的动作直接拒绝；要完全允许请切换到无沙箱模式。';
  it('【修前红·变异】settings approvalPolicy=auto-approve → stderr 出提示行（stdout = ACP 线协议通道零污染——握手与建会话照常）；缺省策略不出', async () => {
    // 提示行在装配后立即写（bootGateRig 返回前）——spy 须在起 rig 之前装
    const errSpy: string[] = [];
    const original = process.stderr.write.bind(process.stderr);
    (process.stderr as unknown as { write: (chunk: string) => boolean }).write = (chunk: string): boolean => {
      errSpy.push(chunk);
      return true;
    };
    let loud: Awaited<ReturnType<typeof bootGateRig>> | undefined;
    let quiet: Awaited<ReturnType<typeof bootGateRig>> | undefined;
    try {
      loud = await bootGateRig({ env: { FAUX_ACP_API_KEY: 'k' }, approvalPolicy: 'auto-approve' });
      // bootGateRig 已完成 initialize + session/new（协议线往返正常 = stdout 未污染）
      expect(loud.out.lines.length).toBeGreaterThan(0);
      expect(errSpy.join('')).toContain(NOTICE_WW);
      errSpy.length = 0;
      quiet = await bootGateRig({ env: { FAUX_ACP_API_KEY: 'k' } });
      expect(errSpy.join('')).not.toContain('审批策略 auto-approve');
    } finally {
      (process.stderr as unknown as { write: unknown }).write = original;
      loud?.input.end();
      quiet?.input.end();
      await Promise.allSettled([loud?.entry, quiet?.entry]);
    }
    await expect(loud!.entry).resolves.toBe(0);
    await expect(quiet!.entry).resolves.toBe(0);
  });
});

describe('ACP 模型解析失败指路', () => {
  it('隔离目录缺配置时，session/prompt 的 JSON-RPC 错误直接指出有效数据目录', async () => {
    const dataDir = tmpDir('acp-model-guidance-');
    const ws = tmpDir('acp-model-guidance-ws-');
    const faux = fauxProvider({ provider: 'faux-model-guidance', models: [{ id: 'm1' }] });
    const rig = bootAcp({ faux, dataDir, ws, model: 'newapi/glm-5.4' });
    try {
      await rpcAsk(rig.input, rig.out, 'initialize', { protocolVersion: 1 });
      const created = await rpcAsk(rig.input, rig.out, 'session/new', { cwd: ws, mcpServers: [] });
      const { sessionId } = created.result as { sessionId: string };
      const reply = await rpcAsk(rig.input, rig.out, 'session/prompt', promptOf(sessionId, 'ping'));
      expect(reply.error).toMatchObject({ code: -32603, message: expect.stringContaining('无 settings.json') });
      expect(reply.error).toMatchObject({ message: expect.stringContaining(dataDir) });
    } finally {
      rig.input.end();
      await rig.entry;
    }
  });
});
