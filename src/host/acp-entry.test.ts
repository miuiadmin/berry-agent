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
import { PassThrough } from 'node:stream';
import net from 'node:net';
import { afterAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';
import { fauxProvider } from '../llm/index.js';
import { Persistence, resolveDatabasePathIn } from '../persist/index.js';

import { canonicalWorkspaceRoot } from '../context/index.js';
import { runAcpEntry } from './acp-entry.js';
import { runMcpEntry } from './mcp-entry.js';
import { acpSocketPath } from './acp-share.js';
import { HOST_MIGRATION_TAIL } from './runtime.js';

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function tmpDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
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
      ).toContain('answer-via-proxy'); // faux 直播多帧照透(累计 partial)——内容到位即证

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
}

/** 就绪闸起手：真装配 + 握手 + 建会话，回 session/new 的 models 块 */
async function bootGateRig(opts: GateRigOpts): Promise<{
  input: PassThrough;
  out: LineRig;
  entry: Promise<number>;
  ws: string;
  dataDir: string;
  sessionId: string;
  blocks: { models: { currentModelId: string; availableModels: Array<{ modelId: string }> } };
}> {
  const faux = fauxProvider({ provider: 'faux-acp', models: [{ id: 'm1' }, { id: 'm2' }] });
  const bare = fauxProvider({ provider: 'faux-bare', models: [{ id: 'x1' }] });
  if (opts.reply !== undefined) faux.setResponses([() => opts.reply!]);
  const input = new PassThrough();
  const out = new LineRig();
  const ws = tmpDir('acp-ws-');
  const dataDir = tmpDir('acp-data-');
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
  const blocks = created.result as {
    sessionId: string;
    models: { currentModelId: string; availableModels: Array<{ modelId: string }> };
  };
  return { input, out, entry, ws, dataDir, sessionId: blocks.sessionId, blocks };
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
      // 凭证就绪过滤宇宙第四消费位（models 块）：faux-acp 两模型在列、faux-bare
      // 零凭证全滤除；currentModelId 不过滤照实回显
      const ids = blocks.models.availableModels.map((row) => row.modelId);
      expect(ids).toContain('faux-acp/m1');
      expect(ids).toContain('faux-acp/m2');
      expect(ids.some((id) => id.startsWith('faux-bare/'))).toBe(false);
      expect(blocks.models.currentModelId).toBe('faux-acp/m1');

      // 语法良形、渠道目录在册、凭证双缺席 → 注册码折 -32602（连接存活——非传输面坏死）
      const rejected = errorOf(await rpcAsk(input, out, 'session/set_model', { sessionId, modelId: 'faux-bare/x1' }));
      expect(rejected?.code).toBe(-32602);
      expect(rejected?.message).toContain('LLM_CREDENTIAL_UNCONFIGURED');
      expect(rejected?.data?.code).toBe('LLM_CREDENTIAL_UNCONFIGURED');

      // 拒收不落账：resume 读口回读 currentModelId 仍为原档（闸先于 setSessionModel）
      const reread = (await rpcAsk(input, out, 'session/resume', { sessionId })).result as {
        models: { currentModelId: string };
      };
      expect(reread.models.currentModelId).toBe('faux-acp/m1');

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
      expect(blocks.models.availableModels).toEqual([]);
      expect(blocks.models.currentModelId).toBe('faux-acp/m1');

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
      const bad = errorOf(await rpcAsk(input, out, 'session/set_model', { sessionId, modelId: 'no-slash' }));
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
      const accepted = errorOf(await rpcAsk(input, out, 'session/set_model', { sessionId, modelId: 'faux-acp/ghost' }));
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
        await rpcAsk(input, out, 'session/set_model', { sessionId: 'no-such', modelId: 'faux-acp/m2' }),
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

  it('会话不存在：resume / set_mode / 设置位两形 / prompt / load 同码同形（-32002 + data.sessionId + data.code），连接存活', async () => {
    const { input, out, entry, ws } = await bootGateRig({ env: { FAUX_ACP_API_KEY: 'k' } });
    try {
      const expects = [
        ['session/resume', { sessionId: 'no-such' }],
        ['session/set_mode', { sessionId: 'no-such', modeId: 'read_only' }],
        ['session/set_model', { sessionId: 'no-such', modelId: 'faux-acp/m2' }],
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

  it('session/resume：mcpServers 非空与对象形 -32602（与 new·load 同拒收形）；在场会话回执携 sessionId 与 models 块', async () => {
    const { input, out, entry, sessionId, blocks } = await bootGateRig({ env: { FAUX_ACP_API_KEY: 'k' } });
    try {
      for (const mcpServers of [[{ name: 'x', command: 'y' }], {}]) {
        const rejected = errorOf(await rpcAsk(input, out, 'session/resume', { sessionId, mcpServers }));
        expect(rejected?.code).toBe(-32602);
      }
      const resumed = (await rpcAsk(input, out, 'session/resume', { sessionId })).result as {
        sessionId: string;
        models: unknown;
      };
      expect(resumed.sessionId).toBe(sessionId);
      expect(resumed.models).toEqual(blocks.models);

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
