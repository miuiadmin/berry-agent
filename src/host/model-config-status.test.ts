/**
 * host/model-config-status 测试（2026-12-11 模型配置状态面批——批 1 落码，
 * 规范真源 04 §5 同批注 + plans/model-config 总设计 §6 验收矩阵）。
 *
 * 纯读锁面：单一状态读面 = 数据目录 + settings 态与读侧告警 + 渠道逐条
 * （协议/地址/模型数/凭证绑定态/注册态三值）+ 生效模型与三成因判定
 * （与失败指路同源）+ 官方渠道凭证就绪点名。零装配零写盘（凭证库缺席
 * 不开库）+ 凭证值零外泄（只有绑定态）+ 人读与 JSON 同一结构化形单源。
 *
 * 回归红锚（修前红）：本件先于实现落笔——readModelConfigStatus 未实装时
 * 模块缺席即红；分叉文案断言钉「状态面与失败指路同源」（改文案两处必同
 * 步，防两套口径漂移）。
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Persistence } from '../persist/index.js';
import { runCredentialsEntry } from './credentials-cmd.js';
import { HOST_MIGRATION_TAIL } from './runtime.js';
import {
  modelConfigStatusJson,
  readModelConfigStatus,
  renderModelConfigStatus,
  type ModelConfigStatus,
  type StatusStoreFace,
} from './model-config-status.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'berry-model-config-status-test-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** settings.json 落盘速记 */
function writeSettings(doc: Record<string, unknown>): void {
  writeFileSync(join(dir, 'settings.json'), JSON.stringify(doc, null, 2));
}

/** 好形渠道条目速记（含手编兄弟键——状态面逐条呈现的素材面） */
function channelEntry(models: readonly string[]): Record<string, unknown> {
  return {
    protocol: 'openai-completions',
    baseUrl: 'https://gw.example.test/v1',
    models: [...models],
    compat: { supportsStore: true },
  };
}

/** 开真库句柄（凭证绑定行扫描注入位——种子后另起只读句柄） */
async function openStore(): Promise<{ store: StatusStoreFace; close: () => Promise<void> }> {
  const persistence = Persistence.open({
    dataDir: dir,
    dbPath: join(dir, 'sessions.db'),
    migrations: HOST_MIGRATION_TAIL,
  });
  return { store: persistence.store, close: () => persistence.close().catch(() => {}) };
}

describe('readModelConfigStatus（状态读面单源——零装配纯读）', () => {
  it('目录隔离形（验收矩阵①）：env 覆盖目录 + 无 settings → 点名目录/来源/默认目录 + 三成因指路同源', () => {
    const status = readModelConfigStatus(
      dir,
      { BERRY_AGENT_DATA_DIR: dir, BERRY_AGENT_MODEL: 'newapi/glm-5.4' },
      'env',
    );
    expect(status.dataDir).toBe(dir);
    expect(status.dataDirSource).toBe('env');
    expect(status.settingsExists).toBe(false);
    expect(status.channels).toEqual([]);
    expect(status.effectiveModel.source).toBe('env');
    expect(status.effectiveModel.resolvable).toBe(false);
    // 指路与失败面同源（modelResolutionHint 同函数——含目录隔离分叉全文）
    expect(status.effectiveModel.guidance).toContain('无 settings.json');
    expect(status.effectiveModel.guidance).toContain(dir);
    expect(status.effectiveModel.guidance).toContain(join(homedir(), '.berry-agent'));
    // 默认目录形：来源位如实
    expect(readModelConfigStatus(dir, {}, 'default').dataDirSource).toBe('default');
  });

  it('生效模型解析序（验收矩阵③）：env > settings defaultModel > 随包常量；随包常量形可解析', () => {
    writeSettings({ defaultModel: 'newapi/glm-5.3', customProviders: { newapi: channelEntry(['glm-5.3']) } });
    expect(readModelConfigStatus(dir, {}, 'default').effectiveModel).toMatchObject({
      spec: 'newapi/glm-5.3',
      source: 'settings',
      resolvable: true,
    });
    expect(readModelConfigStatus(dir, { BERRY_AGENT_MODEL: 'newapi/glm-5.4' }, 'env').effectiveModel).toMatchObject({
      spec: 'newapi/glm-5.4',
      source: 'env',
    });
    // env 缺席 + defaultModel 缺席 = 随包常量（内置渠道恒可解析）——独立空目录（settings 无 defaultModel）
    const bareDir = mkdtempSync(join(tmpdir(), 'berry-model-config-status-bare-'));
    try {
      const bare = readModelConfigStatus(bareDir, {}, 'default');
      expect(bare.effectiveModel.source).toBe('default');
      expect(bare.effectiveModel.resolvable).toBe(true);
      expect(bare.effectiveModel.guidance).toBeUndefined();
    } finally {
      rmSync(bareDir, { recursive: true, force: true });
    }
  });

  it('模型 id 缺席形：判定指路与失败面同源（点名清单内容——照抄可修形）', () => {
    writeSettings({ customProviders: { newapi: channelEntry(['glm-5.3', 'glm-5.2']) } });
    const status = readModelConfigStatus(dir, { BERRY_AGENT_MODEL: 'newapi/glm-5.4' }, 'env');
    expect(status.effectiveModel.resolvable).toBe(false);
    expect(status.effectiveModel.guidance).toContain('不在其 models 清单');
    expect(status.effectiveModel.guidance).toContain('glm-5.3');
  });

  it('渠道逐条（验收矩阵②）：注册态三值 + 地址 query 剥除 + 模型数', () => {
    writeSettings({
      customProviders: {
        newapi: channelEntry(['glm-5.3']),
        'relay-gw': {
          protocol: 'anthropic-messages',
          baseUrl: 'https://relay.example.test/v1?apikey=secret-in-query',
          models: ['r-1'],
        },
        'bad-sib': { baseUrl: 'https://half.example.test/v1', models: ['m1'] }, // 条目异常：缺 protocol → 读侧丢条
      },
    });
    const status = readModelConfigStatus(dir, {}, 'default');
    const byId = new Map(status.channels.map((row) => [row.id, row]));
    expect(byId.get('newapi')).toMatchObject({ state: 'registered', modelCount: 1 });
    expect(byId.get('relay-gw')).toMatchObject({ state: 'registered', protocol: 'anthropic-messages' });
    // query 剥除（泄密面锁——query 内嵌凭证形不进状态面）
    expect(byId.get('relay-gw')!.baseUrl).toBe('https://relay.example.test/v1');
    expect(byId.get('bad-sib')).toMatchObject({ state: 'dropped' });
    // 读侧告警如实入状态（丢条点名原文）
    expect(status.settingsWarnings.join('\n')).toContain('bad-sib');
  });

  it('撞名拒注形：customProviders 键撞内置 id → 状态「撞名」如实呈报', () => {
    writeSettings({ customProviders: { anthropic: channelEntry(['claude-x']) } });
    const status = readModelConfigStatus(dir, {}, 'default');
    expect(status.channels.find((row) => row.id === 'anthropic')).toMatchObject({ state: 'builtin-collision' });
  });

  it('凭证绑定面（验收矩阵⑤）：绑定行胜出态 + 官方渠道就绪（env ∨ 绑定行）+ 值零外泄', async () => {
    writeSettings({ customProviders: { newapi: channelEntry(['glm-5.3']) } });
    const seed = await runCredentialsEntry(
      { sub: 'add', name: 'newapi-key', value: 'sk-status-secret-99e', modelProvider: 'newapi' },
      { dataDir: dir, dbPath: join(dir, 'sessions.db'), writeOut: () => {}, writeErr: () => {} },
    );
    expect(seed).toBe(0);
    const { store, close } = await openStore();
    try {
      const status = readModelConfigStatus(dir, { ANTHROPIC_API_KEY: 'sk-env-not-shown' }, 'default', store);
      expect(status.dbAvailable).toBe(true);
      expect(status.channels.find((row) => row.id === 'newapi')?.apiKeyBound).toBe(true);
      expect(status.credentialBindingRows).toBe(1);
      expect(status.builtinCredentialReady).toContainEqual({ provider: 'anthropic', via: 'env' });
      // 值零外泄（人读 + JSON 两面——只有绑定态与键名）
      const rendered = renderModelConfigStatus(status).join('\n');
      const json = modelConfigStatusJson(status);
      expect(rendered).not.toContain('sk-status-secret-99e');
      expect(rendered).not.toContain('sk-env-not-shown');
      expect(json).not.toContain('sk-status-secret-99e');
      expect(json).not.toContain('sk-env-not-shown');
    } finally {
      await close();
    }
  });

  it('库缺席形（验收矩阵⑥）：不开库零创建副作用 + 绑定态恒 false', () => {
    writeSettings({ customProviders: { newapi: channelEntry(['glm-5.3']) } });
    const before = readdirSync(dir).sort();
    const status = readModelConfigStatus(dir, {}, 'default');
    expect(status.dbAvailable).toBe(false);
    expect(status.channels.find((row) => row.id === 'newapi')?.apiKeyBound).toBe(false);
    expect(readdirSync(dir).sort()).toEqual(before); // 零写盘律
  });

  it('settings 整文件坏形（验收矩阵④）：healthy false + 告警原文 + 渠道空不炸', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'settings.json'), '{not json');
    const status = readModelConfigStatus(dir, {}, 'default');
    expect(status.settingsExists).toBe(true);
    expect(status.settingsHealthy).toBe(false);
    expect(status.settingsWarnings.join('\n')).toContain('JSON');
    expect(status.channels).toEqual([]);
  });

  it('JSON 档（验收矩阵⑦）：与人读档同一结构化形单源（深等往返）', () => {
    writeSettings({ defaultModel: 'newapi/glm-5.4', customProviders: { newapi: channelEntry(['glm-5.3']) } });
    const status = readModelConfigStatus(dir, { BERRY_AGENT_MODEL: 'newapi/glm-5.4' }, 'env');
    expect(JSON.parse(modelConfigStatusJson(status))).toEqual(status);
  });

  it('官方渠道就绪绑绑定行腿（对抗审查清偿——env 腿之外的另一腿）', async () => {
    writeSettings({ customProviders: { newapi: channelEntry(['glm-5.3']) } });
    const seed = await runCredentialsEntry(
      { sub: 'add', name: 'anthropic-key', value: 'sk-binding-leg-3d', modelProvider: 'anthropic' },
      { dataDir: dir, dbPath: join(dir, 'sessions.db'), writeOut: () => {}, writeErr: () => {} },
    );
    expect(seed).toBe(0);
    const { store, close } = await openStore();
    try {
      const status = readModelConfigStatus(dir, {}, 'default', store);
      expect(status.builtinCredentialReady).toContainEqual({ provider: 'anthropic', via: 'binding' });
      expect(renderModelConfigStatus(status).join('\n')).not.toContain('sk-binding-leg-3d');
    } finally {
      await close();
    }
  });

  it('读侧告警原文精确锁（对抗审查清偿——丢条点名全文入状态）', () => {
    writeSettings({
      customProviders: {
        newapi: channelEntry(['glm-5.3']),
        'bad-sib': { baseUrl: 'https://half.example.test/v1', models: ['m1'] },
      },
    });
    const status = readModelConfigStatus(dir, {}, 'default');
    // 告警原文（非仅 id 命中）：settings-store 丢条点名句式整句在场
    const warningText = status.settingsWarnings.find((w) => w.includes('bad-sib'));
    expect(warningText).toBeDefined();
    expect(warningText).toContain('customProviders.bad-sib');
    expect(warningText).toContain('protocol');
    expect(renderModelConfigStatus(status).join('\n')).toContain(warningText ?? '');
  });

  it('URL 显示面三形剥除（userinfo/query/fragment——凭证禁泄）', () => {
    writeSettings({
      customProviders: {
        leak: {
          ...channelEntry(['m1']),
          baseUrl: 'https://user:secret%40pass@gw.example.test/v1?apikey=q1#frag',
        },
      },
    });
    const status = readModelConfigStatus(dir, {}, 'default');
    expect(status.channels.find((row) => row.id === 'leak')?.baseUrl).toBe('https://gw.example.test/v1');
    const json = modelConfigStatusJson(status);
    expect(json).not.toContain('secret%40pass');
    expect(json).not.toContain('apikey=');
    expect(json).not.toContain('#frag');
  });

  it('渲染行文：四段全呈 + 下一步指路在场', () => {
    writeSettings({ customProviders: { newapi: channelEntry(['glm-5.3']) } });
    const status = readModelConfigStatus(dir, { BERRY_AGENT_MODEL: 'newapi/glm-5.4' }, 'env');
    const text = renderModelConfigStatus(status).join('\n');
    expect(text).toContain('数据目录：');
    expect(text).toContain('当前模型：newapi/glm-5.4');
    expect(text).toContain('自定义渠道');
    expect(text).toContain('newapi');
    expect(text).toContain('下一步');
    // 渠道行键面：协议 + 地址 + 模型数 + 绑定态
    expect(text).toContain('openai-completions');
    expect(text).toContain('https://gw.example.test/v1');
    expect(text).toContain('1 个模型');
    expect(text).toContain('无 API key');
  });
});

describe('model-config-status 类型面（契约先行——结构化形稳定）', () => {
  it('ModelConfigStatus 键集稳定（聚合端编程消费面）', () => {
    const status: ModelConfigStatus = readModelConfigStatus(dir, {}, 'default');
    expect(Object.keys(status).sort()).toEqual([
      'builtinCredentialReady',
      'channels',
      'credentialBindingRows',
      'dataDir',
      'dataDirSource',
      'dbAvailable',
      'effectiveModel',
      'nextSteps',
      'settingsExists',
      'settingsHealthy',
      'settingsPath',
      'settingsWarnings',
    ]);
    expect(existsSync(join(dir, 'settings.json'))).toBe(false);
  });
});
