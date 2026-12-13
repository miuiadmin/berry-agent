/**
 * host/models-cmd 测试（2026-12-10 模型解析指路与清单发现批——CLI 入口全环）。
 *
 * 真库全环（credentials-cmd 同形）：临时目录 + 真数据目录 + 注入输出面
 * 收集；HTTP 走注入 fetch 桩（SSRF 守卫包裹注入——mock 只停在模型层同律，
 * 零真网络）。凭证经 `--model-provider` 绑定行录入（真实凭证命令链路——
 * credentials add 后 models discover 凭绑定行闭包取 key）。
 *
 * 锁面：差异两列呈现 / 纯读不写盘 / --apply 写侧合并保留手编兄弟条目与
 * 条目内兄弟键（R-3 丢键族回归锁） / 渠道未定义·协议不支持·凭证缺席·
 * 网关失败四退 1 形 / CLI 顶层 help 收录 models 行。
 *
 * P1 复审加固锁（2026-12-10 同批）：完整候选列表呈现 / baseUrl 显示面剥
 * query + 密钥零泄面（全部输出不含 key 值） / SSRF 守卫保留（私网地址退 1
 * 固定文案——地址细节不透面） / 网络返回后重读三形（拉取窗内渠道移除·
 * 协议翻形·baseUrl 改动 → 退 1 指路重跑零写盘）。
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { AssistantMessage as PiAssistantMessage, Provider } from '@earendil-works/pi-ai';
import { fauxProvider, modelMetaSourceOf } from '../llm/index.js';
import { runCredentialsEntry } from './credentials-cmd.js';
import { runModelsEntry, type ModelsCommand } from './models-cmd.js';
import { HELP_TEXT } from './dispatch.js';
import { SETTINGS_BASENAME } from './settings-store.js';
import type { DnsResolver, FetchLike } from '../../plugins/web/index.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'berry-agent-models-cli-test-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** 公网 DNS 桩（channel-models-fetch.test 同形——假域走通字面+DNS 两查） */
const publicDns: DnsResolver = async () => ['93.184.216.34'];

/** 桩 fetch（可编程应答——URL/init 断言省略，回执面走真 Response；respond 可同步可异步） */
function fetchStub(
  respond: () => { status: number; body: string } | Promise<{ status: number; body: string }>,
): FetchLike {
  return async () => {
    const r = await respond();
    return new Response(r.body, { status: r.status });
  };
}

/** 入口速记（输出面收集 + 注入 fetch 桩） */
async function runDiscover(
  channel: string,
  apply: boolean,
  options: { fetchImpl?: FetchLike; settings?: Record<string, unknown> } = {},
): Promise<{ code: number; out: string[]; errLines: string[]; dataDir: string }> {
  const dataDir = join(dir, 'data');
  mkdirSync(dataDir, { recursive: true });
  if (options.settings !== undefined) {
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify(options.settings, null, 2));
  }
  const out: string[] = [];
  const errLines: string[] = [];
  const code = await runModelsEntry(
    { sub: 'discover', channel, apply },
    {
      dataDir,
      dbPath: join(dir, 'cli.db'),
      writeOut: (text) => out.push(text),
      writeErr: (text) => errLines.push(text),
      ...(options.fetchImpl !== undefined ? { fetchImpl: options.fetchImpl } : {}),
      resolveDns: publicDns,
    },
  );
  return { code, out, errLines, dataDir };
}

/** 录入渠道绑定行（真实凭证命令链路——meta.modelProvider 供血位） */
async function seedBinding(dataDir: string, channel: string, key: string): Promise<void> {
  const code = await runCredentialsEntry(
    { sub: 'add', name: `${channel}-key`, value: key, modelProvider: channel },
    { dataDir, dbPath: join(dir, 'cli.db'), writeOut: () => {}, writeErr: () => {} },
  );
  expect(code).toBe(0);
}

/** 网关桩体（17 个 id——真实故障批的网关形缩影：含 glm-5.4） */
const GATEWAY_BODY = JSON.stringify({
  object: 'list',
  data: Array.from({ length: 17 }, (_, i) => ({ id: `glm-5.${i}` })),
});

/** 渠道定义（含手编兄弟键——写侧合并律的保全断言面） */
function channelSettings(models: readonly string[]): Record<string, unknown> {
  return {
    customProviders: {
      newapi: {
        name: '自建网关',
        protocol: 'openai-completions',
        baseUrl: 'https://newapi.example.com/v1',
        models: [...models],
        // 手编兄弟键（R-3 丢键族回归锁面——--apply 逐键仍在）
        compat: { supportsStore: true },
        samplingParams: { temperature: 0.3 },
        reasoning: true,
        contextWindow: 131072,
        contextWindowByModel: { [models[0] ?? 'glm-5.0']: 65536 },
        maxTokens: 16384,
        maxTokensByModel: { [models[0] ?? 'glm-5.0']: 8192 },
        thinkingBudgets: { low: 2048 },
      },
    },
  };
}

describe('models discover CLI 入口全环（2026-12-10 批）', () => {
  it('纯读发现：差异两列呈现（新增/缺失）+ 未写盘 + 退 0', async () => {
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify(channelSettings(['glm-5.2', 'legacy-1'])));
    await seedBinding(dataDir, 'newapi', 'sk-gw-key');
    const before = readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8');

    const r = await runDiscover('newapi', false, {
      fetchImpl: fetchStub(async () => ({ status: 200, body: GATEWAY_BODY })),
    });
    expect(r.code).toBe(0);
    expect(r.out.join('\n')).toContain('网关返回 17 个模型');
    expect(r.out.join('\n')).toContain('新增 16 个'); // 17 - 1 已收录（glm-5.2 在网关清单内）
    expect(r.out.join('\n')).toContain('glm-5.4');
    expect(r.out.join('\n')).toContain('缺失 1 个（清单已收录、网关未返回——保留不删）：legacy-1');
    expect(r.out.join('\n')).toContain('纯读发现——未写 settings.json');
    // 纯读不写盘律：文件字节零变化
    expect(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')).toBe(before);
  });

  it('--apply：新增并入 + 手编兄弟条目与条目内兄弟键逐键保留（R-3 丢键族回归锁） + 坏形兄弟条目原样保留（raw 合并基证） + 完整候选呈现 + 缺失保留', async () => {
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir, { recursive: true });
    // 手编兄弟条目（另一渠道 + 坏形条目 null——读侧投影会丢条，写侧合并基
    // = 原始文件须原样保留：只保合法兄弟证不了 raw 基，null 形才是证体）
    const settings = channelSettings(['glm-5.2']);
    (settings['customProviders'] as Record<string, unknown>)['relay-gw'] = {
      protocol: 'openai-completions',
      baseUrl: 'https://relay.example.com/v1',
      models: ['r-1'],
    };
    (settings['customProviders'] as Record<string, unknown>)['broken-gw'] = null;
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify(settings, null, 2));
    await seedBinding(dataDir, 'newapi', 'sk-gw-key');

    const r = await runDiscover('newapi', true, {
      fetchImpl: fetchStub(async () => ({ status: 200, body: GATEWAY_BODY })),
    });
    expect(r.code).toBe(0);
    // --apply 路同样打印完整候选列表（17 个 id 全量点名——不止计数）
    const appliedText = r.out.join('\n');
    for (let i = 0; i < 17; i++) {
      expect(appliedText).toContain(`glm-5.${i}`);
    }
    expect(appliedText).toContain('已把 16 个新增模型并入');
    expect(appliedText).toContain('缺失 0 个');

    // 写侧合并：重读文件逐键断言（discover 产物直接喂给 confirm 写入的链路闭环）
    const doc = JSON.parse(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')) as {
      customProviders: Record<string, Record<string, unknown>>;
    };
    const entry = doc.customProviders['newapi']!;
    // 并入律：既有序在前 + 新增按发现序追加（glm-5.2 已收录 → 其余 16 个按网关序）
    expect(entry['models']).toEqual([
      'glm-5.2',
      ...Array.from({ length: 17 }, (_, i) => `glm-5.${i}`).filter((id) => id !== 'glm-5.2'),
    ]);
    // 兄弟键逐键保留（防 R-3 丢键族复发）
    expect(entry['compat']).toEqual({ supportsStore: true });
    expect(entry['samplingParams']).toEqual({ temperature: 0.3 });
    expect(entry['reasoning']).toBe(true);
    expect(entry['contextWindow']).toBe(131072);
    expect(entry['contextWindowByModel']).toEqual({ 'glm-5.2': 65536 });
    expect(entry['maxTokens']).toBe(16384);
    expect(entry['maxTokensByModel']).toEqual({ 'glm-5.2': 8192 });
    expect(entry['thinkingBudgets']).toEqual({ low: 2048 });
    expect(entry['name']).toBe('自建网关');
    // 手编兄弟条目原样保留（写侧合并基 = 原始文件）
    expect(doc.customProviders['relay-gw']).toEqual({
      protocol: 'openai-completions',
      baseUrl: 'https://relay.example.com/v1',
      models: ['r-1'],
    });
    // 坏形兄弟条目 null 原样保留（读侧投影丢条形——raw 合并基证：并入不清手编坏形）
    expect(doc.customProviders['broken-gw']).toBeNull();
  });

  it('零差异：--apply 幂等（文件 models 序零变化）退 0', async () => {
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify(channelSettings(['glm-5.0'])));
    await seedBinding(dataDir, 'newapi', 'sk-gw-key');
    // 网关只回 glm-5.0——零新增零缺失
    const r = await runDiscover('newapi', true, {
      fetchImpl: fetchStub(async () => ({ status: 200, body: JSON.stringify({ data: [{ id: 'glm-5.0' }] }) })),
    });
    expect(r.code).toBe(0);
    expect(r.out.join('\n')).toContain('新增 0 个');
    const doc = JSON.parse(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')) as {
      customProviders: Record<string, { models: string[] }>;
    };
    expect(doc.customProviders['newapi']!.models).toEqual(['glm-5.0']);
  });

  it('渠道未定义：退 1 点名现有渠道清单与 settings 路径', async () => {
    const r = await runDiscover('ghost-gw', false, {
      settings: channelSettings(['glm-5.0']),
    });
    expect(r.code).toBe(1);
    expect(r.errLines.join('\n')).toContain('未在 settings.json 定义');
    expect(r.errLines.join('\n')).toContain('newapi');
    expect(r.errLines.join('\n')).toContain('settings.json');
  });

  it('settings 缺席：退 1 指路数据目录无 settings.json（目录隔离成因同判据）', async () => {
    const r = await runDiscover('newapi', false, {});
    expect(r.code).toBe(1);
    expect(r.errLines.join('\n')).toContain('未在 settings.json 定义');
    expect(r.errLines.join('\n')).toContain('当前数据目录无 settings.json');
  });

  it('协议不支持：anthropic 兼容渠道退 1 指路向导拉取腿', async () => {
    const r = await runDiscover('anth-gw', false, {
      settings: {
        customProviders: {
          'anth-gw': { protocol: 'anthropic-messages', baseUrl: 'https://x.example', models: ['a-1'] },
        },
      },
    });
    expect(r.code).toBe(1);
    expect(r.errLines.join('\n')).toContain('只支持 openai 兼容渠道');
    expect(r.errLines.join('\n')).toContain('anthropic-messages');
  });

  it('凭证行缺席：退 1 指路 credentials add --model-provider（key 不写 settings）', async () => {
    const r = await runDiscover('newapi', false, {
      settings: channelSettings(['glm-5.0']),
      fetchImpl: fetchStub(async () => ({ status: 200, body: GATEWAY_BODY })),
    });
    expect(r.code).toBe(1);
    expect(r.errLines.join('\n')).toContain('没有可用的 API key');
    expect(r.errLines.join('\n')).toContain(`--model-provider newapi`);
    // key 不入 settings（鉴权走凭证表绑定行——settings 面零凭证值）
    expect(readFileSync(join(r.dataDir, SETTINGS_BASENAME), 'utf8')).not.toContain('sk-gw-key');
  });

  it('网关失败两形（非 2xx / 响应非 models 形）：退 1 结构化 reason', async () => {
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify(channelSettings(['glm-5.0'])));
    await seedBinding(dataDir, 'newapi', 'sk-gw-key');
    const unauthorized = await runDiscover('newapi', false, {
      fetchImpl: fetchStub(async () => ({ status: 401, body: 'nope' })),
    });
    expect(unauthorized.code).toBe(1);
    expect(unauthorized.errLines.join('\n')).toContain('发现失败');
    expect(unauthorized.errLines.join('\n')).toContain('401');

    const badShape = await runDiscover('newapi', false, {
      fetchImpl: fetchStub(async () => ({ status: 200, body: '<html>login page</html>' })),
    });
    expect(badShape.code).toBe(1);
    expect(badShape.errLines.join('\n')).toContain('清单格式异常');
  });

  it('HELP_TEXT 收录 models 行（07 §5 命令族呈现面）', () => {
    expect(HELP_TEXT).toContain('models <sub>');
    expect(HELP_TEXT).toContain('discover <channelId> [--apply]');
  });
});

describe('models status CLI 入口全环（2026-12-11 模型配置状态面批）', () => {
  it('人读档：四段全呈 + 目录隔离指路同源 + 退 0（坏态仍是报告成功）', async () => {
    const dataDir = join(dir, 'data');
    const out: string[] = [];
    const errLines: string[] = [];
    const code = await runModelsEntry(
      { sub: 'status', json: false },
      {
        dataDir,
        dbPath: join(dir, 'cli.db'),
        writeOut: (text) => out.push(text),
        writeErr: (text) => errLines.push(text),
        env: { BERRY_AGENT_DATA_DIR: dataDir, BERRY_AGENT_MODEL: 'newapi/glm-5.4' },
      },
    );
    expect(code).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('数据目录：');
    expect(text).toContain(dataDir);
    expect(text).toContain('BERRY_AGENT_DATA_DIR 覆盖');
    expect(text).toContain('settings.json 不存在');
    expect(text).toContain('当前模型：newapi/glm-5.4');
    // 三成因指路与失败面同源（目录隔离分叉全文在场）
    expect(text).toContain('无 settings.json');
    expect(text).toContain('下一步');
    // 零写盘：数据目录未被创建（status 不开库不落盘）
    expect(existsSync(dataDir)).toBe(false);
  });

  it('JSON 档：可解析 + 键集稳定 + 渠道/绑定行就绪点名（聚合端编程消费面）', async () => {
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        customProviders: {
          newapi: {
            protocol: 'openai-completions',
            baseUrl: 'https://gw.example.test/v1?apikey=q',
            models: ['glm-5.3'],
          },
        },
      }),
    );
    const seeded = await runCredentialsEntry(
      { sub: 'add', name: 'newapi-key', value: 'sk-status-cli-7f', modelProvider: 'newapi' },
      { dataDir, dbPath: join(dir, 'cli.db'), writeOut: () => {}, writeErr: () => {} },
    );
    expect(seeded).toBe(0);
    const out: string[] = [];
    const code = await runModelsEntry(
      { sub: 'status', json: true },
      {
        dataDir,
        dbPath: join(dir, 'cli.db'),
        writeOut: (text) => out.push(text),
        writeErr: () => {},
        env: { BERRY_AGENT_MODEL: 'newapi/glm-5.4' },
      },
    );
    expect(code).toBe(0);
    const parsed = JSON.parse(out.join('\n')) as {
      channels: Array<{ id: string; apiKeyBound: boolean; baseUrl: string }>;
      effectiveModel: { guidance?: string };
    };
    expect(parsed.channels).toContainEqual(
      expect.objectContaining({ id: 'newapi', apiKeyBound: true, baseUrl: 'https://gw.example.test/v1' }),
    );
    expect(parsed.effectiveModel.guidance).toContain('不在其 models 清单');
    // 凭证值零外泄（JSON 档）
    expect(out.join('\n')).not.toContain('sk-status-cli-7f');
  });
});

describe('models test/set/list CLI 入口全环（2026-12-11 命令族对等批）', () => {
  /** faux 回文速记（探针测试桩——pi-ai 面形状，mock 停在模型层） */
  const NO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
  function messageOf(stopReason: 'stop' | 'error' | 'aborted'): PiAssistantMessage {
    return {
      role: 'assistant',
      content: stopReason === 'stop' ? [{ type: 'text', text: 'ok' }] : [],
      usage: NO_USAGE,
      stopReason,
      timestamp: 1,
    } as unknown as PiAssistantMessage;
  }

  /** 入口速记（三动词共用） */
  async function runVerb(
    sub: ModelsCommand,
    options: {
      dataDir: string;
      env?: Record<string, string | undefined>;
      providers?: readonly Provider[];
      dbPath?: string;
    },
  ): Promise<{ code: number; out: string[]; errLines: string[] }> {
    const out: string[] = [];
    const errLines: string[] = [];
    const code = await runModelsEntry(sub, {
      dataDir: options.dataDir,
      dbPath: options.dbPath ?? join(dir, 'cli.db'),
      writeOut: (text) => out.push(text),
      writeErr: (text) => errLines.push(text),
      ...(options.env !== undefined ? { env: options.env } : {}),
      ...(options.providers !== undefined ? { providers: options.providers } : {}),
      ...(sub.sub === 'test' ? { probeTimeoutMs: 2_000 } : {}),
    });
    return { code, out, errLines };
  }

  it('test（探针对等）：通过形回执含模型标识与 token 数；失败形带归因退 1', async () => {
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({}));
    const ok = fauxProvider({ provider: 'faux-probe', models: [{ id: 'm1' }] });
    const usageMessage = messageOf('stop') as unknown as Record<string, unknown>;
    usageMessage['usage'] = { ...NO_USAGE, input: 3, output: 1, totalTokens: 4 };
    ok.setResponses([() => usageMessage as unknown as PiAssistantMessage]);
    const passed = await runVerb(
      { sub: 'test', target: 'faux-probe/m1' },
      { dataDir, providers: [ok.provider], env: { FAUX_PROBE_API_KEY: 'faux-key' } },
    );
    expect(passed.code).toBe(0);
    expect(passed.out.join('\n')).toContain('连通验证通过');
    expect(passed.out.join('\n')).toContain('faux-probe/m1');
    expect(passed.out.join('\n')).toContain('4 tokens');

    const failing = fauxProvider({ provider: 'faux-probe', models: [{ id: 'm1' }] });
    failing.setResponses([() => messageOf('error')]);
    const failed = await runVerb(
      { sub: 'test', target: 'faux-probe/m1' },
      { dataDir, providers: [failing.provider], env: { FAUX_PROBE_API_KEY: 'faux-key' } },
    );
    expect(failed.code).toBe(1);
    expect(failed.errLines.join('\n')).toContain('连通验证失败');
  });

  it('test：自定义渠道绑定行供血 + 裸 id 取目录首模型；无 key 退 1 指路', async () => {
    const dataDir = join(dir, 'data-key');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        customProviders: {
          newapi: {
            protocol: 'openai-completions',
            baseUrl: 'https://gw.example.test/v1',
            models: ['glm-5.3', 'glm-5.4'],
          },
        },
      }),
    );
    const seeded = await runCredentialsEntry(
      { sub: 'add', name: 'newapi-key', value: 'sk-probe-31', modelProvider: 'newapi' },
      { dataDir, dbPath: join(dir, 'cli.db'), writeOut: () => {}, writeErr: () => {} },
    );
    expect(seeded).toBe(0);
    // 裸 id 形：取目录首模型 glm-5.3——探针真发（faux provider 借 providers 注入顶目录）
    const faux = fauxProvider({ provider: 'newapi', models: [{ id: 'glm-5.3' }, { id: 'glm-5.4' }] });
    faux.setResponses([() => messageOf('stop')]);
    const r = await runVerb({ sub: 'test', target: 'newapi' }, { dataDir, providers: [faux.provider], env: {} });
    expect(r.code).toBe(0);
    expect(r.out.join('\n')).toContain('newapi/glm-5.3');
    // 输出零 key 值
    expect(r.out.join('\n')).not.toContain('sk-probe-31');
    expect(r.errLines.join('\n')).not.toContain('sk-probe-31');

    // 无 key 形：不注入绑定行的干净目录退 1 指路
    const bare = join(dir, 'data-bare');
    mkdirSync(bare, { recursive: true });
    writeFileSync(
      join(bare, 'settings.json'),
      JSON.stringify({
        customProviders: {
          newapi: { protocol: 'openai-completions', baseUrl: 'https://gw.example.test/v1', models: ['glm-5.3'] },
        },
      }),
    );
    const noKey = await runVerb(
      { sub: 'test', target: 'newapi' },
      { dataDir: bare, dbPath: join(bare, 'no.db'), env: {} },
    );
    expect(noKey.code).toBe(1);
    expect(noKey.errLines.join('\n')).toContain('没有可用的 API key');
    expect(noKey.errLines.join('\n')).toContain('--model-provider newapi');
  });

  it('set（写径对等）：可解析才写 + 原始面合并保留未知键与手编条目；同值幂等', async () => {
    const dataDir = join(dir, 'data-set');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        customProviders: {
          newapi: { protocol: 'openai-completions', baseUrl: 'https://gw.example.test/v1', models: ['glm-5.4'] },
        },
        handWrittenKey: 'keep-me',
      }),
    );
    const r = await runVerb({ sub: 'set', model: 'newapi/glm-5.4' }, { dataDir, env: {} });
    expect(r.code).toBe(0);
    expect(r.out.join('\n')).toContain('已把默认模型设为 newapi/glm-5.4');
    expect(r.out.join('\n')).toContain('新会话');
    const doc = JSON.parse(readFileSync(join(dataDir, 'settings.json'), 'utf8')) as {
      defaultModel: string;
      handWrittenKey: string;
      customProviders: Record<string, unknown>;
    };
    expect(doc.defaultModel).toBe('newapi/glm-5.4');
    expect(doc.handWrittenKey).toBe('keep-me'); // 未知键保留
    expect(doc.customProviders['newapi']).toBeDefined(); // 手编条目保留

    // 同值幂等：文件不再变化（mtime 内容一致即零写）
    const before = readFileSync(join(dataDir, 'settings.json'), 'utf8');
    const again = await runVerb({ sub: 'set', model: 'newapi/glm-5.4' }, { dataDir, env: {} });
    expect(again.code).toBe(0);
    expect(again.out.join('\n')).toContain('默认模型已是 newapi/glm-5.4');
    expect(readFileSync(join(dataDir, 'settings.json'), 'utf8')).toBe(before);
  });

  it('set：不可解析退 1 附三成因指路且 settings 零变化；坏形 spec 拒', async () => {
    const dataDir = join(dir, 'data-set-bad');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        customProviders: {
          newapi: { protocol: 'openai-completions', baseUrl: 'https://gw.example.test/v1', models: ['glm-5.3'] },
        },
      }),
    );
    const before = readFileSync(join(dataDir, 'settings.json'), 'utf8');
    const r = await runVerb({ sub: 'set', model: 'newapi/glm-5.4' }, { dataDir, env: {} });
    expect(r.code).toBe(1);
    expect(r.errLines.join('\n')).toContain('不在其 models 清单');
    expect(r.errLines.join('\n')).toContain('glm-5.3');
    expect(readFileSync(join(dataDir, 'settings.json'), 'utf8')).toBe(before); // 零变化

    const shape = await runVerb({ sub: 'set', model: 'no-slash' }, { dataDir, env: {} });
    expect(shape.code).toBe(1);
    expect(shape.errLines.join('\n')).toContain('须为 <渠道id>/<模型id>');
  });

  it('list（列示对等）：自定义渠道分组 + 官方就绪点名 + 当前标注 + provider 过滤 + JSON 档', async () => {
    const dataDir = join(dir, 'data-list');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        defaultModel: 'newapi/glm-5.4',
        customProviders: {
          newapi: {
            protocol: 'openai-completions',
            baseUrl: 'https://gw.example.test/v1',
            models: ['glm-5.3', 'glm-5.4'],
          },
          relay: { protocol: 'anthropic-messages', baseUrl: 'https://relay.example.test', models: ['r-1'] },
        },
      }),
    );
    const seeded = await runCredentialsEntry(
      { sub: 'add', name: 'newapi-key', value: 'sk-list-17', modelProvider: 'newapi' },
      { dataDir, dbPath: join(dir, 'cli.db'), writeOut: () => {}, writeErr: () => {} },
    );
    expect(seeded).toBe(0);
    const env = { BERRY_AGENT_MODEL: 'newapi/glm-5.4', FAUX_LIST_API_KEY: 'ready' };
    const faux = fauxProvider({ provider: 'faux-list', models: [{ id: 'm1' }, { id: 'm2' }] });
    const r = await runVerb(
      { sub: 'list', provider: undefined, json: false },
      { dataDir, env, providers: [faux.provider] },
    );
    expect(r.code).toBe(0);
    const text = r.out.join('\n');
    expect(text).toContain('当前模型：newapi/glm-5.4');
    expect(text).toContain('newapi');
    expect(text).toContain('glm-5.4 (current)');
    expect(text).toContain('relay');
    expect(text).toContain('无 API key'); // 未就绪渠道如实点名
    expect(text).toContain('faux-list');
    // 值零外泄
    expect(text).not.toContain('sk-list-17');

    const filtered = await runVerb(
      { sub: 'list', provider: 'newapi', json: false },
      { dataDir, env, providers: [faux.provider] },
    );
    expect(filtered.code).toBe(0);
    expect(filtered.out.join('\n')).toContain('newapi');
    expect(filtered.out.join('\n')).not.toContain('relay');

    const json = await runVerb(
      { sub: 'list', provider: undefined, json: true },
      { dataDir, env, providers: [faux.provider] },
    );
    expect(json.code).toBe(0);
    const parsed = JSON.parse(json.out.join('\n')) as {
      effectiveModel: { spec: string };
      providers: Array<{ provider: string; models: string[] }>;
    };
    expect(parsed.effectiveModel.spec).toBe('newapi/glm-5.4');
    expect(parsed.providers.find((row) => row.provider === 'newapi')?.models).toEqual(['glm-5.3', 'glm-5.4']);
  });
});

describe('models 对抗审查清偿锁（2026-12-11 批——双路红队 findings 的回归面）', () => {
  /** faux 回文速记（本块局部——同外层块形） */
  const NO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
  function messageOf(stopReason: 'stop' | 'error' | 'aborted'): PiAssistantMessage {
    return {
      role: 'assistant',
      content: stopReason === 'stop' ? [{ type: 'text', text: 'ok' }] : [],
      usage: NO_USAGE,
      stopReason,
      timestamp: 1,
    } as unknown as PiAssistantMessage;
  }

  /** 入口速记（本块局部） */
  async function runVerb(
    sub: ModelsCommand,
    options: { dataDir: string; env?: Record<string, string | undefined> },
  ): Promise<{ code: number; out: string[]; errLines: string[] }> {
    const out: string[] = [];
    const errLines: string[] = [];
    const code = await runModelsEntry(sub, {
      dataDir: options.dataDir,
      dbPath: join(dir, 'cli.db'),
      writeOut: (t) => out.push(t),
      writeErr: (t) => errLines.push(t),
      ...(options.env !== undefined ? { env: options.env } : {}),
    });
    return { code, out, errLines };
  }

  /** 只读开库铁证断言位：库与密钥字节哈希 */
  const sha256Of = (path: string): string => {
    const { createHash } = require('node:crypto') as typeof import('node:crypto');
    return createHash('sha256').update(readFileSync(path)).digest('hex');
  };

  it('status 库在场亦零写（只读开库面——库与密钥字节不变）', async () => {
    const dataDir = join(dir, 'ro-data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        customProviders: {
          newapi: { protocol: 'openai-completions', baseUrl: 'https://gw.example.test/v1', models: ['glm-5.3'] },
        },
      }),
    );
    const seeded = await runCredentialsEntry(
      { sub: 'add', name: 'newapi-key', value: 'sk-ro-batch-5a', modelProvider: 'newapi' },
      { dataDir, dbPath: join(dataDir, 'sessions.db'), writeOut: () => {}, writeErr: () => {} },
    );
    expect(seeded).toBe(0);
    const dbPath = join(dataDir, 'sessions.db');
    const keyPath = join(dataDir, 'secret.key');
    const dbHash = sha256Of(dbPath);
    const keyHash = sha256Of(keyPath);
    const out: string[] = [];
    const code = await runModelsEntry(
      { sub: 'status', json: false },
      { dataDir, dbPath, writeOut: (t) => out.push(t), writeErr: () => {}, env: {} },
    );
    expect(code).toBe(0);
    expect(out.join('\n')).toContain('API key 已绑定'); // 只读面绑定判定可用
    expect(sha256Of(dbPath)).toBe(dbHash); // 库零写
    expect(sha256Of(keyPath)).toBe(keyHash); // 密钥零写
  });

  it('status 输出面 URL 三形剥除（userinfo/query/fragment——凭证禁泄）', async () => {
    const dataDir = join(dir, 'url-data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        customProviders: {
          newapi: {
            protocol: 'openai-completions',
            baseUrl: 'https://user:secret%40pass@gw.example.test/v1?apikey=q1#frag',
            models: ['glm-5.3'],
          },
        },
      }),
    );
    const out: string[] = [];
    const jsonOut: string[] = [];
    const code = await runModelsEntry(
      { sub: 'status', json: false },
      { dataDir, dbPath: join(dataDir, 'no.db'), writeOut: (t) => out.push(t), writeErr: () => {}, env: {} },
    );
    const jsonCode = await runModelsEntry(
      { sub: 'status', json: true },
      { dataDir, dbPath: join(dataDir, 'no.db'), writeOut: (t) => jsonOut.push(t), writeErr: () => {}, env: {} },
    );
    expect(code).toBe(0);
    expect(jsonCode).toBe(0);
    for (const text of [out.join('\n'), jsonOut.join('\n')]) {
      expect(text).toContain('https://gw.example.test/v1');
      expect(text).not.toContain('secret%40pass');
      expect(text).not.toContain('apikey=');
      expect(text).not.toContain('#frag');
    }
  });

  it('env 注入一致性：仅注入 env（无 options.dataDir）→ 目录与来源同源解析', async () => {
    const dataDir = join(dir, 'env-only');
    mkdirSync(dataDir, { recursive: true });
    const out: string[] = [];
    const code = await runModelsEntry(
      { sub: 'status', json: true },
      { writeOut: (t) => out.push(t), writeErr: () => {}, env: { BERRY_AGENT_DATA_DIR: dataDir } },
    );
    expect(code).toBe(0);
    const parsed = JSON.parse(out.join('\n')) as { dataDir: string; dataDirSource: string };
    expect(parsed.dataDir).toBe(dataDir);
    expect(parsed.dataDirSource).toBe('env');
  });

  it('--data-dir 显式位 → 来源标 flag（修前谎标「默认目录」）', async () => {
    const dataDir = join(dir, 'flag-dir');
    mkdirSync(dataDir, { recursive: true });
    const out: string[] = [];
    const code = await runModelsEntry(
      { sub: 'status', json: true },
      {
        dataDir,
        dataDirSource: 'flag',
        writeOut: (t) => out.push(t),
        writeErr: () => {},
        // env 未设——修前该形会被判成 'default'（显式位与默认位混为一谈）
        env: {},
      },
    );
    expect(code).toBe(0);
    const parsed = JSON.parse(out.join('\n')) as { dataDirSource: string };
    expect(parsed.dataDirSource).toBe('flag');

    const human: string[] = [];
    await runModelsEntry(
      { sub: 'status', json: false },
      { dataDir, dataDirSource: 'flag', writeOut: (t) => human.push(t), writeErr: () => {}, env: {} },
    );
    expect(human.join('\n')).toContain('--data-dir 指定');
    expect(human.join('\n')).not.toContain('（默认目录）');
  });

  it('test 失败折面固定文案（模型层原始报文零透面——含 key 形不外泄）', async () => {
    const dataDir = join(dir, 'fold-data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({}));
    const failing = fauxProvider({ provider: 'faux-probe', models: [{ id: 'm1' }] });
    const leaky = messageOf('error') as unknown as Record<string, unknown>;
    leaky['errorMessage'] = '401 Unauthorized: Authorization Bearer sk-leaky-77f rejected by https://gw/v1?apikey=zz';
    failing.setResponses([() => leaky as unknown as PiAssistantMessage]);
    const errLines: string[] = [];
    const out: string[] = [];
    const code = await runModelsEntry(
      { sub: 'test', target: 'faux-probe/m1' },
      {
        dataDir,
        dbPath: join(dir, 'fold.db'),
        writeOut: (t) => out.push(t),
        writeErr: (t) => errLines.push(t),
        providers: [failing.provider],
        env: { FAUX_PROBE_API_KEY: 'faux-key' },
        probeTimeoutMs: 2_000,
      },
    );
    expect(code).toBe(1);
    const text = errLines.join('\n');
    expect(text).toContain('连通验证失败');
    expect(text).toContain('网关拒绝鉴权'); // 鉴权族折面
    expect(text).not.toContain('sk-leaky-77f'); // 原始报文零透面
    expect(text).not.toContain('apikey=');
  });

  it('list 当前模型恒在列：未就绪官方渠道行被滤 → 强制并入（凭证态如实）', async () => {
    const dataDir = join(dir, 'force-data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({}));
    // 当前模型 = faux-official/m1（env 只给了 FAUX_LIST_API_KEY——faux-official 未就绪）
    const faux = fauxProvider({ provider: 'faux-official', models: [{ id: 'm1' }, { id: 'm2' }] });
    const ready = fauxProvider({ provider: 'faux-list', models: [{ id: 'r1' }] });
    const out: string[] = [];
    const code = await runModelsEntry(
      { sub: 'list', json: false },
      {
        dataDir,
        dbPath: join(dir, 'no.db'),
        writeOut: (t) => out.push(t),
        writeErr: () => {},
        providers: [faux.provider, ready.provider],
        env: { BERRY_AGENT_MODEL: 'faux-official/m1', FAUX_LIST_API_KEY: 'ready' },
      },
    );
    expect(code).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('faux-official');
    expect(text).toContain('m1 (current)');
    expect(text).not.toContain('m2 (current)');
    // 未就绪行如实点名（不虚标就绪）
    expect(text.match(/faux-official（[^）]*）/)?.[0]).toContain('无 API key');
  });

  it('折面优先序：鉴权先于超时（「401 + token timeout」形不误折）+ aborted 归超时', async () => {
    const dataDir = join(dir, 'fold-prio');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({}));
    const make = (errorMessage: string) => {
      const faux = fauxProvider({ provider: 'faux-probe', models: [{ id: 'm1' }] });
      const msg = messageOf('error') as unknown as Record<string, unknown>;
      msg['errorMessage'] = errorMessage;
      faux.setResponses([() => msg as unknown as PiAssistantMessage]);
      return faux;
    };
    const runOnce = async (faux: ReturnType<typeof fauxProvider>): Promise<string> => {
      const errLines: string[] = [];
      await runModelsEntry(
        { sub: 'test', target: 'faux-probe/m1' },
        {
          dataDir,
          dbPath: join(dir, 'prio.db'),
          writeOut: () => {},
          writeErr: (t) => errLines.push(t),
          providers: [faux.provider],
          env: { FAUX_PROBE_API_KEY: 'k' },
          probeTimeoutMs: 2_000,
        },
      );
      return errLines.join('\n');
    };
    expect(await runOnce(make('401 Unauthorized: token timeout'))).toContain('网关拒绝鉴权');
    expect(await runOnce(make('fetch failed: ETIMEDOUT'))).toContain('超时未返回');
    expect(await runOnce(make('Request timed out'))).toContain('超时未返回');
    expect(await runOnce(make('Incorrect API key provided'))).toContain('网关拒绝鉴权');
    // aborted 无报文形归超时（终审 M5——探针帽 signal 归宿分支，修前零覆盖）
    const aborted = fauxProvider({ provider: 'faux-probe', models: [{ id: 'm1' }] });
    aborted.setResponses([() => messageOf('aborted')]);
    expect(await runOnce(aborted)).toContain('超时未返回');
  });

  it('跨目录串用封死：注入 env 目录与进程 env 目录分立时双腿同目录', async () => {
    // 进程 env 指向目录 A（旧值），注入 env 指向目录 B——渠道定义与绑定行都须取 B
    const dirA = join(dir, 'cross-a');
    const dirB = join(dir, 'cross-b');
    for (const d of [dirA, dirB]) {
      mkdirSync(d, { recursive: true });
      writeFileSync(
        join(d, 'settings.json'),
        JSON.stringify({
          customProviders: {
            newapi: {
              protocol: 'openai-completions',
              baseUrl: `https://gw-${d.slice(-1)}.example.com/v1`,
              models: ['glm-5.3'],
            },
          },
        }),
      );
    }
    const seeded = await runCredentialsEntry(
      { sub: 'add', name: 'newapi-key', value: 'sk-cross-b-9', modelProvider: 'newapi' },
      { dataDir: dirB, dbPath: join(dirB, 'sessions.db'), writeOut: () => {}, writeErr: () => {} },
    );
    expect(seeded).toBe(0);
    const out: string[] = [];
    const errLines: string[] = [];
    let requests = 0;
    const fetchImpl = (async (url: string | URL | Request) => {
      requests += 1;
      // 断言位：请求须打向 B 目录的网关（A 的网关名含 'gw-a'）
      expect(String(url)).toContain('gw-b');
      return new Response(JSON.stringify({ data: [{ id: 'glm-5.3' }, { id: 'glm-9.9' }] }), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    const prev = process.env.BERRY_AGENT_DATA_DIR;
    process.env.BERRY_AGENT_DATA_DIR = dirA; // 进程面故意指 A
    try {
      const code = await runModelsEntry(
        { sub: 'discover', channel: 'newapi', apply: false },
        {
          writeOut: (t) => out.push(t),
          writeErr: (t) => errLines.push(t),
          fetchImpl: fetchImpl as unknown as never,
          resolveDns: publicDns,
          env: { BERRY_AGENT_DATA_DIR: dirB },
        },
      );
      expect(code).toBe(0);
      expect(requests).toBe(1);
      expect(errLines.join('\n')).not.toContain('cross-a');
    } finally {
      if (prev === undefined) delete process.env.BERRY_AGENT_DATA_DIR;
      else process.env.BERRY_AGENT_DATA_DIR = prev;
    }
  });

  it('坏形 URL 占位：query 凭证不借解析失败回流（增量审查 MAJOR 1）', async () => {
    const dataDir = join(dir, 'badurl');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        customProviders: {
          broken: { protocol: 'openai-completions', baseUrl: 'https://[bad-host]/v1?q=leak-77c', models: ['m1'] },
        },
      }),
    );
    const out: string[] = [];
    const jsonOut: string[] = [];
    await runModelsEntry(
      { sub: 'status', json: false },
      { dataDir, dbPath: join(dataDir, 'no.db'), writeOut: (t) => out.push(t), writeErr: () => {}, env: {} },
    );
    await runModelsEntry(
      { sub: 'status', json: true },
      { dataDir, dbPath: join(dataDir, 'no.db'), writeOut: (t) => jsonOut.push(t), writeErr: () => {}, env: {} },
    );
    for (const text of [out.join('\n'), jsonOut.join('\n')]) {
      expect(text).toContain('（地址格式异常）');
      expect(text).not.toContain('leak-77c');
      expect(text).not.toContain('[bad-host]');
    }
  });

  it('discover anthropic 协议拒文含 headless 手编出路（冷读 M3——修前只指 /setup 死指路）', async () => {
    const dataDir = join(dir, 'anproto');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        customProviders: {
          an: { protocol: 'anthropic-messages', baseUrl: 'https://an.example.com', models: ['claude-x'] },
        },
      }),
    );
    const errLines: string[] = [];
    const code = await runModelsEntry(
      { sub: 'discover', channel: 'an', apply: false },
      { dataDir, dbPath: join(dir, 'an.db'), writeOut: () => {}, writeErr: (t) => errLines.push(t), env: {} },
    );
    expect(code).toBe(1);
    const text = errLines.join('\n');
    expect(text).toContain('只支持 openai 兼容渠道');
    expect(text).toContain('/setup 向导');
    expect(text).toContain('手编 settings.json 的 customProviders.an.models'); // headless 可达出路（修前缺）
  });

  it('test 动词目录梯子同族统一（终审 M3——修前独留 process env 梯子，settings 腿与库腿可跨目录）', async () => {
    const dirA = join(dir, 'test-ladder-a');
    const dirB = join(dir, 'test-ladder-b');
    for (const d of [dirA, dirB]) {
      mkdirSync(d, { recursive: true });
      writeFileSync(
        join(d, 'settings.json'),
        JSON.stringify({
          customProviders: {
            newapi: { protocol: 'openai-completions', baseUrl: 'https://gw.example.com/v1', models: ['glm-5.3'] },
          },
        }),
      );
    }
    // 绑定行种在 B（process env 指向 A——修前 test 独留 process 梯子：settings
    // 腿与密钥/绑定腿都落到 A、A 无 secret.key → 只读库不可用 → 「没有可用
    // API key」退 1；新梯子两腿同 B、探针可达〔微审 N4：失效机理在绑定腿
    // 非渠道缺席——A/B 两目录都定义了渠道〕）
    const seeded = await runCredentialsEntry(
      { sub: 'add', name: 'newapi-key', value: 'sk-ladder-b-4', modelProvider: 'newapi' },
      { dataDir: dirB, dbPath: join(dirB, 'sessions.db'), writeOut: () => {}, writeErr: () => {} },
    );
    expect(seeded).toBe(0);
    const faux = fauxProvider({ provider: 'newapi', models: [{ id: 'glm-5.3' }] });
    faux.setResponses([() => messageOf('stop')]);
    const out: string[] = [];
    const errLines: string[] = [];
    const prev = process.env.BERRY_AGENT_DATA_DIR;
    process.env.BERRY_AGENT_DATA_DIR = dirA; // 进程面故意指 A
    try {
      const code = await runModelsEntry(
        { sub: 'test', target: 'newapi' },
        {
          dbPath: join(dirB, 'sessions.db'),
          writeOut: (t) => out.push(t),
          writeErr: (t) => errLines.push(t),
          providers: [faux.provider],
          probeTimeoutMs: 2_000,
          env: { BERRY_AGENT_DATA_DIR: dirB },
        },
      );
      expect(code).toBe(0); // 修前：settings 腿读 A 目录 → 渠道缺席退 1
      expect(out.join('\n')).toContain('newapi/glm-5.3');
    } finally {
      if (prev === undefined) delete process.env.BERRY_AGENT_DATA_DIR;
      else process.env.BERRY_AGENT_DATA_DIR = prev;
    }
  });

  it('":memory:" 哨兵：不按当前目录撞名探测且 warn 如实（终审 M4 加固——密钥在场才构成修前红锚）', async () => {
    const dataDir = join(dir, 'memguard');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({}));
    // 密钥在场（修前形：openStoreReadonly 会开出幻影内存库——dbAvailable 误报 true）
    writeFileSync(join(dataDir, 'secret.key'), randomBytes(32));
    // 当前目录放一个名为 :memory: 的普通文件——哨兵形须先于 existsSync 判
    writeFileSync(join(process.cwd(), ':memory:'), 'x');
    try {
      const errLines: string[] = [];
      const out: string[] = [];
      const jsonOut: string[] = [];
      const code = await runModelsEntry(
        { sub: 'status', json: false },
        {
          dataDir,
          writeOut: (t) => out.push(t),
          writeErr: (t) => errLines.push(t),
          env: { BERRY_AGENT_DB_PATH: ':memory:' },
        },
      );
      const jsonCode = await runModelsEntry(
        { sub: 'status', json: true },
        {
          dataDir,
          writeOut: (t) => jsonOut.push(t),
          writeErr: () => {},
          env: { BERRY_AGENT_DB_PATH: ':memory:' },
        },
      );
      expect(code).toBe(0);
      expect(jsonCode).toBe(0);
      const errText = errLines.join('\n');
      expect(errText).toContain('（内存库）——无持久绑定可读'); // 如实 warn（终审 M2——修前静默；N3 归因去 env 钉死）
      expect(errText).not.toContain('只读打开失败'); // 不误报内存库「打开失败」
      expect(out.join('\n')).toContain('凭证库不在场'); // 修前：撞名文件 + 密钥在场 → 幻影库 dbAvailable:true
      expect((JSON.parse(jsonOut.join('\n')) as { dbAvailable: boolean }).dbAvailable).toBe(false);
      expect(errText).not.toContain('只读开库不可用'); // 双口径矛盾封死（终审 M2）
    } finally {
      rmSync(join(process.cwd(), ':memory:'), { force: true });
    }
  });

  it('set 同值幂等零写盘（mtime 不变铁证）', async () => {
    const dataDir = join(dir, 'mtime-data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        customProviders: {
          newapi: { protocol: 'openai-completions', baseUrl: 'https://gw.example.test/v1', models: ['glm-5.4'] },
        },
      }),
    );
    const first = await runVerb({ sub: 'set', model: 'newapi/glm-5.4' }, { dataDir, env: {} });
    expect(first.code).toBe(0);
    // 主动写一次（改内容）确保 mtime 变化可观测后，再跑同值 set——mtime 不动
    const settingsPath = join(dataDir, 'settings.json');
    const before = statSync(settingsPath).mtimeMs;
    await new Promise((resolve) => setTimeout(resolve, 12)); // 文件系统 mtime 粒度让位
    const again = await runVerb({ sub: 'set', model: 'newapi/glm-5.4' }, { dataDir, env: {} });
    expect(again.code).toBe(0);
    expect(statSync(settingsPath).mtimeMs).toBe(before); // 零写盘铁证（早退不落盘）
  });
});

describe('models discover P1 复审加固锁（2026-12-10 同批）', () => {
  /** 手动装配速记（并发改动测试须在网络窗内改文件——fetchImpl 闭包持 dataDir） */
  async function discoverRaw(
    channel: string,
    apply: boolean,
    setup: { settings: Record<string, unknown>; fetchImpl?: FetchLike; resolveDns?: DnsResolver },
  ): Promise<{ code: number; out: string[]; errLines: string[]; dataDir: string }> {
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify(setup.settings, null, 2));
    await seedBinding(dataDir, 'newapi', 'sk-gw-key');
    const out: string[] = [];
    const errLines: string[] = [];
    const code = await runModelsEntry(
      { sub: 'discover', channel, apply },
      {
        dataDir,
        dbPath: join(dir, 'cli.db'),
        writeOut: (text) => out.push(text),
        writeErr: (text) => errLines.push(text),
        ...(setup.fetchImpl !== undefined ? { fetchImpl: setup.fetchImpl } : {}),
        resolveDns: setup.resolveDns ?? publicDns,
      },
    );
    return { code, out, errLines, dataDir };
  }

  it('完整候选呈现：网关返回的全部 id 逐一点名（不止计数）', async () => {
    const r = await discoverRaw('newapi', false, {
      settings: channelSettings(['glm-5.2', 'legacy-1']),
      fetchImpl: fetchStub(async () => ({ status: 200, body: GATEWAY_BODY })),
    });
    expect(r.code).toBe(0);
    const text = r.out.join('\n');
    // 完整候选列表（17 条全量点名——首行即清单非计数）
    for (let i = 0; i < 17; i++) {
      expect(text).toContain(`glm-5.${i}`);
    }
    // 差异两列完整点名（新增 16 + 缺失 1——缺失形在零差异外的对照）
    expect(text).toContain('新增 16 个');
    expect(text).toContain('legacy-1');
  });

  it('URL 零输出：渠道名即锚——userinfo/query 凭证形不进任何输出（密钥零泄面）', async () => {
    const settings = channelSettings(['glm-5.0']);
    (settings['customProviders'] as Record<string, unknown>)['newapi'] = {
      ...((settings['customProviders'] as Record<string, unknown>)['newapi'] as Record<string, unknown>),
      baseUrl: 'https://user:pass@newapi.example.com/v1?token=sk-query-secret#frag',
    };
    const r = await discoverRaw('newapi', false, {
      settings,
      fetchImpl: fetchStub(async () => ({ status: 200, body: GATEWAY_BODY })),
    });
    expect(r.code).toBe(0);
    const text = [...r.out, ...r.errLines].join('\n');
    // 渠道行零 URL（渠道名即锚——无 userinfo/query/片段可泄）
    expect(text).toContain('渠道 "newapi" 网关返回 17 个模型');
    expect(text).not.toContain('newapi.example.com');
    expect(text).not.toContain('sk-query-secret');
    expect(text).not.toContain('user:pass');
    // 凭证行 key 同零泄面（绑定行供血值不出现在任何输出）
    expect(text).not.toContain('sk-gw-key');
  });

  it('customProviders 键 null 形：不炸（Object.hasOwn(null) 修前红）折「未定义」退 1', async () => {
    const r = await discoverRaw('newapi', false, {
      settings: { customProviders: null },
      fetchImpl: fetchStub(async () => ({ status: 200, body: GATEWAY_BODY })),
    });
    expect(r.code).toBe(1);
    expect(r.errLines.join('\n')).toContain('未在 settings.json 定义');
    expect(r.errLines.join('\n')).toContain('现有渠道：无');
  });

  it('可写 id 分流：含 "/" 的组织式 id 跳过点名不进候选/差异/并入（写入即坏渠道条目）', async () => {
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify(channelSettings(['glm-5.2']), null, 2));
    await seedBinding(dataDir, 'newapi', 'sk-gw-key');
    // 网关返回 3 id：1 已收录 + 1 裸 id + 1 组织式 id（含 "/"）
    const body = JSON.stringify({ data: [{ id: 'glm-5.2' }, { id: 'glm-5.4' }, { id: 'org/glm-9' }] });
    const out: string[] = [];
    const errLines: string[] = [];
    const code = await runModelsEntry(
      { sub: 'discover', channel: 'newapi', apply: true },
      {
        dataDir,
        dbPath: join(dir, 'cli.db'),
        writeOut: (text) => out.push(text),
        writeErr: (text) => errLines.push(text),
        fetchImpl: fetchStub(async () => ({ status: 200, body })),
        resolveDns: publicDns,
      },
    );
    expect(code).toBe(0);
    const text = out.join('\n');
    // 跳过行如实点名（不静默吞）
    expect(text).toContain('跳过 1 个含 "/" 的 id');
    expect(text).toContain('org/glm-9');
    // 候选/差异两列均不含组织式 id
    expect(text).toContain('新增 1 个（网关有、清单未收录）：glm-5.4');
    const doc = JSON.parse(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')) as {
      customProviders: Record<string, { models: string[] }>;
    };
    // 并入零斜杠 id（写入即坏渠道条目——settings 读侧拒绝 models 含 "/"）
    expect(doc.customProviders['newapi']!.models).toEqual(['glm-5.2', 'glm-5.4']);
  });

  it('网关失败（401）零密钥泄面：reason 结构化不带 key 值', async () => {
    const r = await discoverRaw('newapi', false, {
      settings: channelSettings(['glm-5.0']),
      fetchImpl: fetchStub(async () => ({ status: 401, body: 'nope' })),
    });
    expect(r.code).toBe(1);
    expect(r.errLines.join('\n')).toContain('401');
    expect([...r.out, ...r.errLines].join('\n')).not.toContain('sk-gw-key');
  });

  it('SSRF 守卫保留：私网 baseUrl 退 1 折固定文案（地址细节不透面）', async () => {
    const settings = channelSettings(['glm-5.0']);
    (settings['customProviders'] as Record<string, unknown>)['newapi'] = {
      ...((settings['customProviders'] as Record<string, unknown>)['newapi'] as Record<string, unknown>),
      baseUrl: 'http://127.0.0.1:8080/v1',
    };
    let fetchCalled = false;
    const r = await discoverRaw('newapi', false, {
      settings,
      fetchImpl: async () => {
        fetchCalled = true;
        return new Response(GATEWAY_BODY, { status: 200 });
      },
    });
    expect(r.code).toBe(1);
    // 守卫先拒（字面私网 IP 在 DNS 前拦截——fetch 不被调）
    expect(fetchCalled).toBe(false);
    const text = r.errLines.join('\n');
    expect(text).toContain('发现失败');
    expect(text).toContain('私网/保留段');
    // 固定文案锁：原始守卫 message 携地址细节不透面
    expect(text).not.toContain('127.0.0.1');
    expect(text).not.toContain('8080');
  });

  it('网络返回后重读三形：拉取窗内渠道移除/协议翻形/baseUrl 改动 → 退 1 指路重跑 + 零写盘', async () => {
    const cases: Array<{ label: string; next: Record<string, unknown>; match: string }> = [
      {
        label: '渠道移除',
        next: { customProviders: {} },
        match: '已不在 customProviders',
      },
      {
        label: '协议翻形',
        next: {
          customProviders: {
            newapi: { protocol: 'anthropic-messages', baseUrl: 'https://newapi.example.com/v1', models: ['glm-5.0'] },
          },
        },
        match: '协议已改为 anthropic-messages',
      },
      {
        label: 'baseUrl 改动',
        next: {
          customProviders: {
            newapi: {
              ...((channelSettings(['glm-5.0'])['customProviders'] as Record<string, unknown>)['newapi'] as Record<
                string,
                unknown
              >),
              baseUrl: 'https://other.example.com/v1',
            },
          },
        },
        match: 'Base URL 已改动',
      },
    ];
    for (const testCase of cases) {
      const dataDir = join(dir, 'data');
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify(channelSettings(['glm-5.0']), null, 2));
      await seedBinding(dataDir, 'newapi', 'sk-gw-key');
      const concurrentBytes = `${JSON.stringify(testCase.next, null, 2)}\n`;
      const out: string[] = [];
      const errLines: string[] = [];
      const code = await runModelsEntry(
        { sub: 'discover', channel: 'newapi', apply: true },
        {
          dataDir,
          dbPath: join(dir, 'cli.db'),
          writeOut: (text) => out.push(text),
          writeErr: (text) => errLines.push(text),
          // 拉取窗内并发改动：网络返回前另一进程落盘新 settings
          fetchImpl: async () => {
            writeFileSync(join(dataDir, SETTINGS_BASENAME), concurrentBytes);
            return new Response(GATEWAY_BODY, { status: 200 });
          },
          resolveDns: publicDns,
        },
      );
      expect(code, testCase.label).toBe(1);
      const text = errLines.join('\n');
      expect(text, testCase.label).toContain('发现期间 settings.json 发生变化');
      expect(text, testCase.label).toContain(testCase.match);
      expect(text, testCase.label).toContain('请重跑');
      // 零写盘：文件保持并发改动后的原文（陈化合并基不覆写并发改动）
      expect(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8'), testCase.label).toBe(concurrentBytes);
    }
  });

  it('网络返回后重读：清单本身被并发补录 → 差异按重读基算（不按陈化基）', async () => {
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify(channelSettings(['glm-5.2']), null, 2));
    await seedBinding(dataDir, 'newapi', 'sk-gw-key');
    const out: string[] = [];
    const errLines: string[] = [];
    const code = await runModelsEntry(
      { sub: 'discover', channel: 'newapi', apply: true },
      {
        dataDir,
        dbPath: join(dir, 'cli.db'),
        writeOut: (text) => out.push(text),
        writeErr: (text) => errLines.push(text),
        // 拉取窗内另一进程已把 glm-5.4 并入清单（并发 --apply 形）
        fetchImpl: async () => {
          const settings = channelSettings(['glm-5.2', 'glm-5.4']);
          writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify(settings, null, 2));
          return new Response(GATEWAY_BODY, { status: 200 });
        },
        resolveDns: publicDns,
      },
    );
    expect(code).toBe(0);
    // 差异按重读基：glm-5.4 已在清单 → 新增计数 15 非 16（陈化基会误报 16）
    expect(out.join('\n')).toContain('新增 15 个');
    const doc = JSON.parse(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')) as {
      customProviders: Record<string, { models: string[] }>;
    };
    // 写侧并入基于重读基：glm-5.4 不重复（幂等并入）
    expect(doc.customProviders['newapi']!.models.filter((id) => id === 'glm-5.4')).toHaveLength(1);
  });

  it('2026-12-13 短命诊断清理：models list 完成后同步回撤工厂侧表与溯源侧表，不残留进程全局槽', async () => {
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      join(dataDir, SETTINGS_BASENAME),
      JSON.stringify(
        {
          customProviders: {
            'diag-clean-gw': {
              protocol: 'openai-completions',
              baseUrl: 'https://gw.example.test/v1',
              models: ['glm-5.4'],
            },
          },
        },
        null,
        2,
      ),
    );
    const out: string[] = [];
    const code = await runModelsEntry(
      { sub: 'list', json: true },
      {
        dataDir,
        dbPath: join(dir, 'cli.db'),
        env: {},
        writeOut: (text) => out.push(text),
        writeErr: () => {},
      },
    );
    expect(code).toBe(0);
    // 诊断退出后不得残留溯源侧表条目
    expect(modelMetaSourceOf('diag-clean-gw', 'glm-5.4')).toBeUndefined();
  });

  it('2026-12-13 短命诊断清理：models test 缺凭证早退同样在 finally 回撤侧表，撞内置 id 保持基线可探针且零污染全局侧表', async () => {
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir, { recursive: true });
    let hitCount = 0;
    const server = createServer((_req, res) => {
      hitCount++;
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid api key' } }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as AddressInfo;
    try {
      writeFileSync(
        join(dataDir, SETTINGS_BASENAME),
        JSON.stringify(
          {
            customProviders: {
              'diag-test-gw': {
                protocol: 'openai-completions',
                baseUrl: `http://127.0.0.1:${port}/v1`,
                models: ['glm-5.4'],
              },
              anthropic: {
                protocol: 'anthropic-messages',
                baseUrl: `http://127.0.0.1:${port}`,
                models: ['my-custom-claude'],
              },
            },
          },
          null,
          2,
        ),
      );
      const errLines: string[] = [];
      // 普通自定义渠道无凭证退 1：finally 须同步清侧表
      const codeCustom = await runModelsEntry(
        { sub: 'test', target: 'diag-test-gw/glm-5.4' },
        {
          dataDir,
          dbPath: join(dir, 'cli.db'),
          env: {},
          writeOut: () => {},
          writeErr: (text) => errLines.push(text),
        },
      );
      expect(codeCustom).toBe(1);
      expect(modelMetaSourceOf('diag-test-gw', 'glm-5.4')).toBeUndefined();

      // 撞内置保留字（anthropic）带绑定行：维持基线照常临时注册（探针实达自定义渠道本地回环而非走内置目录报缺模型），
      // 同时工厂侧表零污染、收尾清理干净
      await seedBinding(dataDir, 'anthropic', 'sk-collision-probe');
      const collisionErr: string[] = [];
      const codeCollision = await runModelsEntry(
        { sub: 'test', target: 'anthropic/my-custom-claude' },
        {
          dataDir,
          dbPath: join(dir, 'cli.db'),
          env: {},
          writeOut: () => {},
          writeErr: (text) => collisionErr.push(text),
        },
      );
      expect(codeCollision).toBe(1);
      expect(hitCount).toBe(1); // 若静默跳过注册则走内置 anthropic 报模型缺席，hitCount 为 0
      expect(collisionErr.join('\n')).toContain('网关拒绝鉴权');
      expect(modelMetaSourceOf('anthropic', 'my-custom-claude')).toBeUndefined();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

// 独立 describe：主题为 models test / list 两动词的原型链键名防护（与上方「models discover P1 复审加固锁」块分立）
describe('models 动词原型链键名防护（2026-12-13 内置模型知识表批——冷读第 2 轮同类顺修）', () => {
  it('原型链键名防护（冷读第 2 轮同类顺修）：裸 id 撞原型链键名（constructor / toString）且无该渠道时退 1 指路不抛 TypeError', async () => {
    const dataDir = join(dir, 'data-proto-key');
    mkdirSync(dataDir, { recursive: true });
    // 必须手写原始 JSON 文本（JSON.stringify({ __proto__: ... }) 不会写出 "__proto__" 自有键）；
    // constructor 条目协议坏形 → 读侧丢条（投影无自有键）；toString 条目 id 坏形（大写）同丢
    writeFileSync(
      join(dataDir, SETTINGS_BASENAME),
      `{
        "customProviders": {
          "constructor": {
            "protocol": "bad-proto",
            "baseUrl": "https://gw.example.test/v1",
            "models": ["m1"]
          },
          "toString": {
            "protocol": "openai-completions",
            "baseUrl": "https://gw.example.test/v1",
            "models": ["m1"]
          }
        }
      }`,
    );
    for (const target of ['constructor', 'toString', '__proto__', 'valueOf']) {
      const errLines: string[] = [];
      const out: string[] = [];
      // 修前红：projected[providerId] 命中 Object.prototype → 把 Object 函数当渠道定义读 models[0] 抛 TypeError
      const code = await runModelsEntry(
        { sub: 'test', target },
        {
          dataDir,
          dbPath: join(dir, 'proto.db'),
          env: {},
          probeTimeoutMs: 2_000,
          writeOut: (text) => out.push(text),
          writeErr: (text) => errLines.push(text),
        },
      );
      expect(code, `target=${target}`).toBe(1);
      expect(errLines.join('\n'), `target=${target}`).toContain('该渠道不在当前配置内');
      expect(out.join('\n'), `target=${target}`).not.toContain('连通验证通过');
    }
    // list 动词同防：生效模型指原型链键名时不得误判为自定义行（不崩、不虚列）
    const listed: string[] = [];
    const listCode = await runModelsEntry(
      { sub: 'list', json: true },
      {
        dataDir,
        dbPath: join(dir, 'proto.db'),
        env: { BERRY_AGENT_MODEL: 'constructor/x' },
        writeOut: (text) => listed.push(text),
        writeErr: () => {},
      },
    );
    expect(listCode).toBe(0);
    const parsed = JSON.parse(listed.join('')) as { effectiveModel: { spec: string }; providers: unknown[] };
    expect(parsed.effectiveModel.spec).toBe('constructor/x');
    expect(parsed.providers.some((row) => (row as { provider: string }).provider === 'constructor')).toBe(false);
  });
});
