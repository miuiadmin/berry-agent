/**
 * credentials 人面命令测试（c-5——03 §10.9 写入面复合案·静态凭证人面唯写）。
 *
 * 真库全环：临时目录库 + ephemeralSecretKey + CREDENTIALS_MIGRATION 链
 * （secrets.test.ts 同惯例）——CredentialsCommandStore 窄面接真 persist
 * store（compat 面即装配面：assembly/credentials-cmd 直传的就是这个投影）。
 *
 * 覆盖面（铁律逐条锁）：
 *  - add 缺省 host 全环：upsert 落行 + meta {source:'manual'} + 审计载荷
 *    逐字段 + **值不入结算文本**（模型可见性铁律回归锁）；
 *  - add 覆写整行（meta 整列换非合并）；
 *  - add plugin:<id> 域 + 坏形 namespace 折文本 CREDENTIALS_NAMESPACE_DENIED
 *    （同码分流律——读腿同码）；
 *  - list 全域列示 + expired 标注 + **值列直呈（全明文翻裁 2026-09-28——CLI 面同源翻；add 回执不回显维持 07 §7 CLI 表）** + 空表诚实空；
 *  - rm 命中（+审计 remove）与缺席（CREDENTIALS_NOT_FOUND 折文本 ok:false）；
 *  - parseCredentialsArgv 各失败形与成功形（TUI 面解析律）；
 *  - isSecretArgvSubmission 载密判别（61 轮件 C——/credentials add 形真、
 *    list/rm/oauth 与他命令不误伤）；
 *  - compat 互证：persist Store 结构可赋 CredentialsCommandStore（词面独立律）。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ephemeralSecretKey, openStore, type Store } from '../../src/persist/index.js';
import { CREDENTIALS_MIGRATION } from './migration.js';
import {
  CREDENTIALS_USAGE,
  isSecretArgvSubmission,
  parseCredentialsArgv,
  runCredentialsCommand,
  type CredentialsCommandStore,
} from './commands.js';
import type { CredentialChangedPayload } from './secrets.js';

let dir: string;
let stores: Store[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'berry-agent-cred-cmd-test-'));
  stores = [];
});

afterEach(() => {
  for (const store of stores) store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** 开真库（credentials v7 表在场） */
function openTestStore(): Store {
  const store = openStore({
    dbPath: join(dir, 'cmd.db'),
    dataDir: join(dir, 'data'),
    secretKey: ephemeralSecretKey(),
    migrations: [CREDENTIALS_MIGRATION],
  });
  stores.push(store);
  return store;
}

/** 装配速记（审计载荷收集器内置——store 与 seam 闭包注入，调用面只剩动词） */
function rig(store: Store): {
  run: (sub: Parameters<typeof runCredentialsCommand>[0]) => ReturnType<typeof runCredentialsCommand>;
  changed: CredentialChangedPayload[];
} {
  const changed: CredentialChangedPayload[] = [];
  return {
    run: (sub) => runCredentialsCommand(sub, { store, onCredentialChanged: (payload) => changed.push(payload) }),
    changed,
  };
}

describe('add 动词', () => {
  it('缺省 host 域全环：落行 + meta manual + 审计 add/human 逐字段 + 值不入结算文本', () => {
    const store = openTestStore();
    const { run, changed } = rig(store);
    const result = run({ sub: 'add', name: 'anthropic', value: 'sk-super-secret-9f2a' });
    expect(result.ok).toBe(true);
    expect(result.text).toContain('host/anthropic');
    expect(result.text).toContain('manual');
    // 模型可见性铁律：值永不呈现（含指路注入引用形——引用形是名不是值）
    expect(result.text).not.toContain('sk-super-secret-9f2a');
    // 落行往返（解密后明文 == 录入值）+ meta 整列
    const row = store.getCredential('host', 'anthropic');
    expect(row?.apiKey).toBe('sk-super-secret-9f2a');
    expect(row?.meta).toEqual({ source: 'manual' });
    // 审计 seam 载荷逐字段（05 §1.1 值域：人面 = action 'add' / origin 'human'）
    expect(changed).toEqual([{ namespace: 'host', name: 'anthropic', action: 'add', origin: 'human' }]);
  });

  it('覆写 = 整行换（meta 整列换非合并——oauth 历史行被人面覆写后归 manual）', () => {
    const store = openTestStore();
    const { run } = rig(store);
    // 预置 oauth 来源行（c-6 流将产出的形态）
    store.setCredential('host', 'github', { apiKey: 'ghu_old', meta: { source: 'oauth', expired: true } });
    const result = run({ sub: 'add', name: 'github', value: 'gh-token-new' });
    expect(result.ok).toBe(true);
    const row = store.getCredential('host', 'github');
    expect(row?.apiKey).toBe('gh-token-new');
    expect(row?.meta).toEqual({ source: 'manual' }); // expired 位随整列换消失
  });

  it('plugin:<id> 域显式可写 + 坏形 namespace 折文本同码分流', () => {
    const store = openTestStore();
    const { run, changed } = rig(store);
    const okResult = run({ sub: 'add', name: 'deploy-key', value: 'v-1', namespace: 'plugin:demo' });
    expect(okResult.ok).toBe(true);
    expect(okResult.text).toContain('plugin:demo/deploy-key');
    expect(store.getCredential('plugin:demo', 'deploy-key')?.apiKey).toBe('v-1');
    expect(changed).toEqual([{ namespace: 'plugin:demo', name: 'deploy-key', action: 'add', origin: 'human' }]);

    const bad = run({ sub: 'add', name: 'x', value: 'v', namespace: 'team' });
    expect(bad.ok).toBe(false);
    expect(bad.text).toContain('CREDENTIALS_NAMESPACE_DENIED'); // BaseError 码直呈（折文本不炸）
    expect(bad.text).toContain('team');
  });

  it('空值兜底拒（TUI tokenize 可产空段——CLI 解析律已拦后的第二道闸）', () => {
    const store = openTestStore();
    const { run } = rig(store);
    const result = run({ sub: 'add', name: 'x', value: '' });
    expect(result.ok).toBe(false);
    expect(result.text).toContain('值不得为空');
  });

  it('--model-provider 绑定（ob-1）：写 meta.modelProvider + 斜杠形取首段 + 回执点名（值仍不回显）', () => {
    const store = openTestStore();
    const { run } = rig(store);
    // 斜杠形整透模型标识——归一取首段（与模型 spec 解析同律，绑定名是 provider id）
    const result = run({
      sub: 'add',
      name: 'anthropic',
      value: 'sk-secret-1a',
      modelProvider: 'anthropic/claude-sonnet-5',
    });
    expect(result.ok).toBe(true);
    expect(result.text).toContain('模型绑定 anthropic');
    expect(result.text).not.toContain('sk-secret-1a'); // 值永不呈现（铁律随绑定位扩面不改）
    expect(store.getCredential('host', 'anthropic')?.meta).toEqual({ source: 'manual', modelProvider: 'anthropic' });
  });

  it('--model-provider 好形执法：纯空白/斜杠首段空折用法文本不落行（trim 后非空串判据）', () => {
    const store = openTestStore();
    const { run } = rig(store);
    for (const bad of ['  ', '/anthropic']) {
      const result = run({ sub: 'add', name: 'x', value: 'v', modelProvider: bad });
      expect(result.ok).toBe(false);
      expect(result.text).toContain('--model-provider 的值无效');
      expect(store.getCredential('host', 'x')).toBeUndefined(); // 拒形不落行（好形先于写库）
    }
  });

  it('改绑/解绑 = upsert 整行换律：re-add 带新旗标改绑、不带旗标解绑', () => {
    const store = openTestStore();
    const { run } = rig(store);
    run({ sub: 'add', name: 'k', value: 'v1', modelProvider: 'anthropic' });
    // 改绑（整行换——新绑定名覆写旧绑定名）
    run({ sub: 'add', name: 'k', value: 'v2', modelProvider: 'openai' });
    expect(store.getCredential('host', 'k')?.meta).toEqual({ source: 'manual', modelProvider: 'openai' });
    // 解绑（不带旗标重录——meta 整列换后 modelProvider 位消失）
    const unbound = run({ sub: 'add', name: 'k', value: 'v3' });
    expect(unbound.ok).toBe(true);
    expect(unbound.text).not.toContain('模型绑定');
    expect(store.getCredential('host', 'k')?.meta).toEqual({ source: 'manual' });
  });
});

describe('list 动词', () => {
  it('全域列示（host + plugin 域同行）+ expired 标注 + 值列直呈（全明文翻裁 2026-09-28——人面所见即所存）', () => {
    const store = openTestStore();
    const { run } = rig(store);
    run({ sub: 'add', name: 'anthropic', value: 'sk-live-777c' });
    run({ sub: 'add', name: 'deploy-key', value: 'v-2', namespace: 'plugin:demo' });
    // oauth 三振形态（c-6 将产出——保留上次有效值 + expired 告示位）
    store.setCredential('host', 'github', { apiKey: 'ghu_stale', meta: { source: 'oauth', expired: true } });

    const result = run({ sub: 'list' });
    expect(result.ok).toBe(true);
    expect(result.text).toContain('共 3 条凭证');
    expect(result.text).toContain('host  anthropic  来源 manual');
    expect(result.text).toContain('plugin:demo  deploy-key  来源 manual');
    expect(result.text).toContain('github  来源 oauth（已过期——保留上次有效值）');
    expect(result.text).toMatch(/更新 \d{4}-\d{2}-\d{2}T/); // ISO 时间列在场
    // 值列完整值锁（修前红：v1「永不呈值」铁律相）——三条明文值全入文本
    expect(result.text).toContain('值 sk-live-777c');
    expect(result.text).toContain('值 v-2');
    expect(result.text).toContain('值 ghu_stale');
  });

  it('meta 缺席行来源列「未记」（历史行/迁移回填行容错）', () => {
    const store = openTestStore();
    store.setCredential('host', 'legacy', { apiKey: 'v-old' }); // 无 meta
    const result = runCredentialsCommand({ sub: 'list' }, { store });
    expect(result.ok).toBe(true);
    expect(result.text).toContain('legacy  来源 未记');
  });

  it('绑定列呈现（ob-1）：绑定行点名 + 缺席「—」+ 值列随行（绑定名与值同入面——全明文同笔）', () => {
    const store = openTestStore();
    const { run } = rig(store);
    run({ sub: 'add', name: 'bound', value: 'v-9c', modelProvider: 'anthropic' });
    run({ sub: 'add', name: 'plain', value: 'v-2d' });
    const result = run({ sub: 'list' });
    expect(result.ok).toBe(true);
    expect(result.text).toContain('bound  来源 manual  绑定 anthropic');
    expect(result.text).toContain('plain  来源 manual  绑定 —');
    expect(result.text).toContain('值 v-9c'); // 值列直呈（翻裁锁）
    expect(result.text).toContain('值 v-2d');
  });

  it('空表诚实空', () => {
    const store = openTestStore();
    const result = runCredentialsCommand({ sub: 'list' }, { store });
    expect(result.ok).toBe(true); // 空表非失败
    expect(result.text).toContain('无凭证');
  });
});

describe('rm 动词', () => {
  it('命中：删行 + 审计 remove/human + 回执只含域与名', () => {
    const store = openTestStore();
    const { run, changed } = rig(store);
    run({ sub: 'add', name: 'anthropic', value: 'sk-x' });
    const result = run({ sub: 'rm', name: 'anthropic' });
    expect(result.ok).toBe(true);
    expect(result.text).toContain('host/anthropic');
    expect(result.text).not.toContain('sk-x');
    expect(store.getCredential('host', 'anthropic')).toBeUndefined();
    // collector 含前序 add 载荷——断言末位（remove 是最后动作）
    expect(changed[changed.length - 1]).toEqual({
      namespace: 'host',
      name: 'anthropic',
      action: 'remove',
      origin: 'human',
    });
  });

  it('缺席：CREDENTIALS_NOT_FOUND 折文本 ok:false（退出码 1 档）', () => {
    const store = openTestStore();
    const result = runCredentialsCommand({ sub: 'rm', name: 'ghost' }, { store });
    expect(result.ok).toBe(false);
    expect(result.text).toContain('CREDENTIALS_NOT_FOUND');
    expect(result.text).toContain('ghost');
    expect(result.text).toContain('host'); // 指路在册域
  });
});

describe('parseCredentialsArgv（TUI 面解析律）', () => {
  it('成功形：add 全形（含 namespace 旗标）/ list / rm', () => {
    expect(parseCredentialsArgv(['add', 'name-a', 'value-a'])).toEqual({
      ok: true,
      sub: { sub: 'add', name: 'name-a', value: 'value-a' },
    });
    expect(parseCredentialsArgv(['add', 'n', 'v', '--namespace', 'plugin:demo'])).toEqual({
      ok: true,
      sub: { sub: 'add', name: 'n', value: 'v', namespace: 'plugin:demo' },
    });
    // 旗标与位置参数可交错（宽容形——动词后任意序；旗标起头 = 缺子命令拒）
    expect(parseCredentialsArgv(['rm', '--namespace', 'plugin:x', 'n'])).toEqual({
      ok: true,
      sub: { sub: 'rm', name: 'n', namespace: 'plugin:x' },
    });
    expect(parseCredentialsArgv(['list'])).toEqual({ ok: true, sub: { sub: 'list' } });
  });

  it('oauth 形（c-6）：成功两形（缺省名/指名）+ 失败形（--namespace 拒 / arity）', () => {
    // 成功形一：pluginId 单参（name 缺省 = 该插件唯一流自动选中）
    expect(parseCredentialsArgv(['oauth', 'demo'])).toEqual({ ok: true, sub: { sub: 'oauth', pluginId: 'demo' } });
    // 成功形二：pluginId + name 指名
    expect(parseCredentialsArgv(['oauth', 'demo', 'github'])).toEqual({
      ok: true,
      sub: { sub: 'oauth', pluginId: 'demo', name: 'github' },
    });
    // 失败形：--namespace 拒（域随流主人——token 落插件自域）+ arity 0/3
    const cases: readonly [readonly string[], string][] = [
      [['oauth', 'demo', '--namespace', 'host'], 'oauth 不收 --namespace'],
      [['oauth'], 'oauth 须带 <pluginId>'],
      [['oauth', 'a', 'b', 'c'], 'oauth 须带 <pluginId>'],
    ];
    for (const [argv, keyword] of cases) {
      const parsed = parseCredentialsArgv(argv);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.message).toContain(keyword);
    }
  });

  it('--model-provider 旗标（ob-1）：add 成功形 + 须带值 + list/rm/oauth 拒（两面同律——CLI 面白名单制天然拒）', () => {
    // 成功形：值原样透传（解析层零值域执法——归一单源在命令件 runAdd）
    expect(parseCredentialsArgv(['add', 'n', 'v', '--model-provider', 'anthropic'])).toEqual({
      ok: true,
      sub: { sub: 'add', name: 'n', value: 'v', modelProvider: 'anthropic' },
    });
    // 与 --namespace 并存且可交错（宽容形随既有旗标同律）
    expect(parseCredentialsArgv(['add', 'n', 'v', '--namespace', 'plugin:demo', '--model-provider', 'acme'])).toEqual({
      ok: true,
      sub: { sub: 'add', name: 'n', value: 'v', namespace: 'plugin:demo', modelProvider: 'acme' },
    });
    // R68 共享分词器接入：= 形与裸 -- 终结符（支持 -- 开头的凭据值）
    expect(
      parseCredentialsArgv(['add', '--namespace=plugin:demo', '--model-provider=acme', '--', 'n', '--secret']),
    ).toEqual({
      ok: true,
      sub: { sub: 'add', name: 'n', value: '--secret', namespace: 'plugin:demo', modelProvider: 'acme' },
    });
    const cases: readonly [readonly string[], string][] = [
      [['add', 'n', 'v', '--model-provider'], '--model-provider 须带值'],
      [['list', '--model-provider', 'anthropic'], 'list 不收 --model-provider'],
      [['rm', 'n', '--model-provider', 'anthropic'], 'rm 不收 --model-provider'],
      [['oauth', 'demo', '--model-provider', 'anthropic'], 'oauth 不收 --model-provider'],
    ];
    for (const [argv, keyword] of cases) {
      const parsed = parseCredentialsArgv(argv);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.message).toContain(keyword);
    }
  });

  it('失败形：缺子命令 / 未知动词 / arity 错 / --namespace 无值', () => {
    const cases: readonly [readonly string[], string][] = [
      [[], '缺子命令'],
      [['--namespace', 'host'], '缺子命令'], // 旗标起头不算动词
      [['bogus'], '未知子命令'],
      [['list', 'extra'], 'list 不收位置参数'],
      [['add', 'only-name'], 'add 须带 <name> <value>'],
      [['add', 'a', 'b', 'c'], 'add 须带 <name> <value>'],
      [['rm'], 'rm 须带 <name>'],
      [['rm', 'a', 'b'], 'rm 须带 <name>'],
      [['add', 'n', 'v', '--namespace'], '--namespace 须带值'],
    ];
    for (const [argv, keyword] of cases) {
      const parsed = parseCredentialsArgv(argv);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.message).toContain(keyword);
    }
  });

  it('R68 优先消费 args.raw：剥子动词保留原始引号，未闭合引号命中 unclosed-quote 中文拒载（D-4）', () => {
    // 合法含空格引号原文：剥首词 add 后保留余串引号结构
    expect(
      parseCredentialsArgv(['add', 'my-key', 'val with space'], 'add my-key "val with space" --namespace="plugin:a"'),
    ).toEqual({
      ok: true,
      sub: { sub: 'add', name: 'my-key', value: 'val with space', namespace: 'plugin:a' },
    });
    // 引号不闭合：raw 优先时命中严格切词 unclosed-quote
    const unclosed = parseCredentialsArgv(['add', 'my-key', 'val'], 'add my-key "val');
    expect(unclosed.ok).toBe(false);
    if (!unclosed.ok) {
      expect(unclosed.message).toContain('引号不闭合');
      expect(unclosed.message).toContain(CREDENTIALS_USAGE);
    }
    // raw 为空串时回退 argv.slice(1) 兼容旧调用方
    expect(parseCredentialsArgv(['add', 'k', 'v'], '')).toEqual({
      ok: true,
      sub: { sub: 'add', name: 'k', value: 'v' },
    });
  });
});

describe('isSecretArgvSubmission（argv 载密判别——61 轮件 C 输入史双闭锁）', () => {
  it('add 形全族真：值含引号空格 / 旗标随行 / 多空白 / 缺参 add（值未进场也判真——add 意图即载密面）', () => {
    // 词面族：命令名 + add 子动词即真——值段任意形不判（引号空格值、旗标
    // 交错都在第三词起）；缺参 add（用户敲到一半提交）同样跳史——宁可多跳
    // 不可漏跳（漏跳 = 明文落 durable 恰是本件修的缺陷）
    expect(isSecretArgvSubmission('/credentials add anthropic sk-live-secret-9f2a')).toBe(true);
    expect(isSecretArgvSubmission('/credentials add my-name "值 含 空 格"')).toBe(true);
    expect(isSecretArgvSubmission('/credentials add n v --namespace plugin:demo')).toBe(true);
    expect(isSecretArgvSubmission('/credentials add n v --model-provider anthropic/model-x')).toBe(true);
    expect(isSecretArgvSubmission('/credentials   add   n   v')).toBe(true); // 多空白归一
    expect(isSecretArgvSubmission('  /credentials add n v  ')).toBe(true); // 首尾空白容错
    expect(isSecretArgvSubmission('/credentials add')).toBe(true); // 缺参 add 意图形
    expect(isSecretArgvSubmission('/credentials add only-name')).toBe(true);
  });

  it('动词位 tokenize 段语义对拍：段内引号只开关不入字（61 轮闸 P3 清偿——空引号段/段中引号形不漏判）', () => {
    // tokenize（channels/commands.ts）段语义：引号字符只开关引用态、永不入
    // 字——'""add' 与 'a"dd' 都切出 'add'，命令真执行 add；谓词动词位剥全部
    // 引号字符同语义对拍（修前只剥首尾单枚——'""add' 剥成 '"add' 漏判即明文
    // 入两册）
    expect(isSecretArgvSubmission('/credentials ""add n v')).toBe(true); // 空引号段 + add
    expect(isSecretArgvSubmission('/credentials a"dd n v')).toBe(true); // 段中引号（开闭同段）
    expect(isSecretArgvSubmission("/credentials 'add' n v")).toBe(true); // 单引号包裹
    expect(isSecretArgvSubmission('/credentials "add" n v')).toBe(true); // 双引号包裹（既有形）
    // 非动词形不虚张：动词位引号剥净后非 add 即假（tokenize 同切 'list'）
    expect(isSecretArgvSubmission('/credentials "li"st n v')).toBe(false);
  });

  it('非 add 动词不误伤：list / rm / oauth / 裸命令 / 用法错形（argv 无值——照常入史）', () => {
    expect(isSecretArgvSubmission('/credentials list')).toBe(false);
    expect(isSecretArgvSubmission('/credentials rm anthropic')).toBe(false);
    expect(isSecretArgvSubmission('/credentials rm anthropic --namespace plugin:x')).toBe(false);
    expect(isSecretArgvSubmission('/credentials oauth demo')).toBe(false);
    expect(isSecretArgvSubmission('/credentials')).toBe(false); // 裸命令 = 用法错面，无值可泄
    expect(isSecretArgvSubmission('/credentials bogus n v')).toBe(false); // 未知子命令
  });

  it('非本命令形不误伤：他命令 / 普通消息 / 前缀撞名（命令名整词比对）', () => {
    expect(isSecretArgvSubmission('/help')).toBe(false);
    expect(isSecretArgvSubmission('/memory-export')).toBe(false);
    expect(isSecretArgvSubmission('/credentialsX add n v')).toBe(false); // 前缀撞名非整词
    expect(isSecretArgvSubmission('普通消息 add n v')).toBe(false); // 非 / 起头
    expect(isSecretArgvSubmission('')).toBe(false);
  });
});

describe('compat 互证（词面独立律）', () => {
  it('persist Store 结构可赋 CredentialsCommandStore 四法投影', () => {
    const store = openTestStore();
    const face: CredentialsCommandStore = store; // 结构兼容——assembly 直传真身
    face.setCredential('host', 'compat-check', { apiKey: 'v', meta: { source: 'manual' } });
    expect(face.getCredential('host', 'compat-check')?.apiKey).toBe('v');
    expect(face.deleteCredential('host', 'compat-check')).toBe(true);
    expect(face.listCredentialProviders()).toEqual([]);
  });
});
