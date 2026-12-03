/**
 * host/manifest 契约测试——插件清单与启用行拒绝式校验逐路（03 §1.2/§1.3/§5.3）。
 *
 * 校验器是纯函数零副作用：失败面 tagged union（不抛），本组逐路断言
 * ok=false + code + message 指路关键词；成功路断言缺省值与入口解析序三态。
 */
import { describe, expect, it } from 'vitest';

// internal 桶机制符号深导（opens 值域单源闭环锁——与宿主读侧同判据）
import { DOORS_SEGMENT_V1_DOMAIN, USER_GRANTABLE_CAPABILITIES } from '../contracts/api.js';
import { checkPluginId, parseEnabledRows, parseManifest, MANIFEST_KEY_CATALOG } from './manifest.js';

/** 合法最小包速记（每用例局部变异——不共享可变引用） */
function basePkg(): Record<string, unknown> {
  return {
    name: 'demo-plugin',
    version: '1.2.3',
    berryAgent: { id: 'demo' },
  };
}

describe('parseManifest 顶层形状', () => {
  it('非对象顶层拒（数组/字符串/null）', () => {
    for (const bad of [[], 'x', null]) {
      const r = parseManifest(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe('PLUGIN_SHAPE_INVALID');
    }
  });

  it('name 缺席或非非空字符串拒', () => {
    const r = parseManifest({ berryAgent: {} });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain('name');
  });

  it('berryAgent 块缺席 = 不是插件包（install 拒绝位）', () => {
    const r = parseManifest({ name: 'plain-lib' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain('berryAgent');
  });

  it('berryAgent 非对象拒', () => {
    const r = parseManifest({ name: 'x', berryAgent: 'yes' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain('对象');
  });
});

describe('parseManifest 未知键闭集', () => {
  it('清单未知键拒载（拒绝式——拼写错误当场红）', () => {
    const pkg = basePkg();
    (pkg['berryAgent'] as Record<string, unknown>)['entryPoint'] = './x.ts';
    const r = parseManifest(pkg);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain('entryPoint');
  });

  it('键目录（API 治理真相源⑤）与校验闭集同源——目录全键拼出的清单零未知键红', () => {
    const berryAgent: Record<string, unknown> = {};
    for (const k of MANIFEST_KEY_CATALOG) berryAgent[k.key] = undefined; // undefined 值键 = 视同缺席（合法最小形）
    const r = parseManifest({ name: 'demo', berryAgent });
    expect(r.ok).toBe(true); // 目录每键都被校验闭集认——两路漂移即此红
    // 目录值非 undefined 时坏形仍拒（值校验与闭集两关卡分立）
    expect(MANIFEST_KEY_CATALOG.length).toBeGreaterThanOrEqual(7);
  });

  it('api 块未知键拒', () => {
    const pkg = basePkg();
    (pkg['berryAgent'] as Record<string, unknown>)['api'] = { minApiVersion: '1.0', extra: 1 };
    const r = parseManifest(pkg);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain('extra');
  });
});

describe('parseManifest id 判据', () => {
  it('显式 id 合法过 + label/version 缺省链', () => {
    const r = parseManifest(basePkg());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.manifest.id).toBe('demo');
      expect(r.manifest.label).toBe('demo'); // label 缺省 = id
      expect(r.manifest.version).toBe('1.2.3'); // version 顶层透传
      expect(r.manifest.entryPlan).toEqual({ kind: 'default-export' }); // 入口解析序第③步
    }
  });

  it('显式 id 坏形拒（大写/连字符起头 → 字符集；空串 → 非空字符串）', () => {
    for (const id of ['Demo', '-x']) {
      const pkg = basePkg();
      (pkg['berryAgent'] as Record<string, unknown>)['id'] = id;
      const r = parseManifest(pkg);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toContain('字符集');
    }
    const empty = basePkg();
    (empty['berryAgent'] as Record<string, unknown>)['id'] = '';
    const er = parseManifest(empty);
    expect(er.ok).toBe(false);
    if (!er.ok) expect(er.message).toContain('非空字符串');
  });

  it('默认 id（= name）不合字符集拒 + 指路显式声明（无隐式映射变换）', () => {
    const r = parseManifest({ name: '@scope/Demo.Pkg', berryAgent: {} });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.message).toContain('默认 id');
      expect(r.message).toContain('显式声明');
    }
  });

  it('用户面含冒号即拒——core: 前缀为官方插件保留', () => {
    for (const id of ['core:exec', 'a:b']) {
      const pkg = basePkg();
      (pkg['berryAgent'] as Record<string, unknown>)['id'] = id;
      const r = parseManifest(pkg);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toContain('core:');
    }
  });

  it('official 面核校验 core:<name> 后段（前缀豁免句）', () => {
    const pkg = { name: 'core-exec', berryAgent: { id: 'core:exec' } };
    const ok = parseManifest(pkg, { official: true });
    expect(ok.ok).toBe(true);
    const bad = parseManifest({ name: 'x', berryAgent: { id: 'core:' } }, { official: true });
    expect(bad.ok).toBe(false);
  });

  it('checkPluginId 官方式亦收无前缀形（core: 引用形与磁盘插件同轨）', () => {
    expect(checkPluginId('demo', { official: true })).toBe(true);
    expect(checkPluginId('core:exec', { official: true })).toBe(true);
    expect(checkPluginId('core:', { official: true })).toBe(false);
    expect(checkPluginId('core:A', { official: true })).toBe(false);
    expect(checkPluginId('core:a:b', { official: true })).toBe(false);
    expect(checkPluginId('demo', { official: false })).toBe(true);
    expect(checkPluginId('core:a', { official: false })).toBe(false);
  });
});

describe('parseManifest 各键浅校验', () => {
  it('label 非字符串拒', () => {
    const pkg = basePkg();
    (pkg['berryAgent'] as Record<string, unknown>)['label'] = 3;
    expect(parseManifest(pkg).ok).toBe(false);
  });

  it('version 非字符串拒；git 源缺席合法', () => {
    const pkg = basePkg();
    pkg['version'] = 1;
    expect(parseManifest(pkg).ok).toBe(false);
    const noVer = basePkg();
    delete noVer['version'];
    expect(parseManifest(noVer).ok).toBe(true);
  });

  it('entry 非非空字符串拒；合法 entry → entry-file 态', () => {
    const pkg = basePkg();
    (pkg['berryAgent'] as Record<string, unknown>)['entry'] = '';
    expect(parseManifest(pkg).ok).toBe(false);
    const okPkg = basePkg();
    (okPkg['berryAgent'] as Record<string, unknown>)['entry'] = './src/plugin.ts';
    const r = parseManifest(okPkg);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.manifest.entryPlan).toEqual({ kind: 'entry-file', entry: './src/plugin.ts' });
      expect(r.manifest.entry).toBe('./src/plugin.ts');
    }
  });

  it('grants 非对象拒 / writableRoots 非字符串数组拒 / 合法形状过', () => {
    const bad1 = basePkg();
    (bad1['berryAgent'] as Record<string, unknown>)['grants'] = [];
    expect(parseManifest(bad1).ok).toBe(false);
    const bad2 = basePkg();
    (bad2['berryAgent'] as Record<string, unknown>)['grants'] = { writableRoots: ['a', 1] };
    expect(parseManifest(bad2).ok).toBe(false);
    const okPkg = basePkg();
    (okPkg['berryAgent'] as Record<string, unknown>)['grants'] = { writableRoots: ['~/.demo'] };
    expect(parseManifest(okPkg).ok).toBe(true);
  });

  it('config 非对象拒', () => {
    const pkg = basePkg();
    (pkg['berryAgent'] as Record<string, unknown>)['config'] = 'schema';
    expect(parseManifest(pkg).ok).toBe(false);
  });

  it('api minApiVersion 坏形拒（单源判据 contracts）', () => {
    for (const v of ['1', '1.0.0', 'a.b', '1.x']) {
      const pkg = basePkg();
      (pkg['berryAgent'] as Record<string, unknown>)['api'] = { minApiVersion: v };
      const r = parseManifest(pkg);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toContain('minApiVersion');
    }
  });

  it('api targetApiVersion 坏形拒 + target < min 拒（行为锚不低于硬地板）', () => {
    const pkg = basePkg();
    (pkg['berryAgent'] as Record<string, unknown>)['api'] = { minApiVersion: '1.2', targetApiVersion: '1.0' };
    const r = parseManifest(pkg);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain('targetApiVersion');
  });

  it('api 全键合法过（experimental 非空字符串数组）', () => {
    const pkg = basePkg();
    (pkg['berryAgent'] as Record<string, unknown>)['api'] = {
      minApiVersion: '1.0',
      targetApiVersion: '1.4',
      experimental: ['ctx.jobs'],
    };
    const r = parseManifest(pkg);
    expect(r.ok).toBe(true);
    if (r.ok)
      expect(r.manifest.api).toEqual({ minApiVersion: '1.0', targetApiVersion: '1.4', experimental: ['ctx.jobs'] });
  });

  it('skills 非字符串数组拒；非空 skills → declared-payload 态（纯声明包零码装载）', () => {
    const bad = basePkg();
    (bad['berryAgent'] as Record<string, unknown>)['skills'] = ['a', 2];
    expect(parseManifest(bad).ok).toBe(false);
    const okPkg = basePkg();
    (okPkg['berryAgent'] as Record<string, unknown>)['skills'] = ['demo/skill-a'];
    const r = parseManifest(okPkg);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.manifest.entryPlan).toEqual({ kind: 'declared-payload' });
  });

  it('skills 空数组 = 无声明载荷 → 仍走 default-export（非空才算在场）', () => {
    const pkg = basePkg();
    (pkg['berryAgent'] as Record<string, unknown>)['skills'] = [];
    const r = parseManifest(pkg);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.manifest.entryPlan).toEqual({ kind: 'default-export' });
  });

  // —— ix-3：configSchema 深校验接线（03 §1.2 configSchema 条款——parse 域
  // 单元面在 config-schema.test.ts，此处断言 manifest 侧包装码与交叉判）——
  it('configSchema 坏形拒 → PLUGIN_SHAPE_INVALID；合法面随清单返回', () => {
    const bad = basePkg();
    (bad['berryAgent'] as Record<string, unknown>)['configSchema'] = [{ key: 'A', type: 'text' }];
    const badResult = parseManifest(bad);
    expect(badResult.ok).toBe(false);
    if (!badResult.ok) expect(badResult.code).toBe('PLUGIN_SHAPE_INVALID');
    const okPkg = basePkg();
    (okPkg['berryAgent'] as Record<string, unknown>)['configSchema'] = [
      { key: 'endpoint', type: 'text', required: true },
      { key: 'token', type: 'secret', required: true },
    ];
    const r = parseManifest(okPkg);
    expect(r.ok).toBe(true);
    if (r.ok)
      expect(r.manifest.configSchema).toEqual([
        { key: 'endpoint', type: 'text', required: true },
        { key: 'token', type: 'secret', required: true },
      ]);
  });

  it('清单 config 键（宿主默认值位）撞 configSchema secret 型键明文 → PLUGIN_CONFIG_INVALID', () => {
    const pkg = basePkg();
    const block = pkg['berryAgent'] as Record<string, unknown>;
    block['config'] = { token: 'plain-in-pkg' };
    block['configSchema'] = [{ key: 'token', type: 'secret' }];
    const r = parseManifest(pkg);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('PLUGIN_CONFIG_INVALID'); // 非 shapeFail——语义面归 config 族
      expect(r.message).toContain('package.json');
    }
  });

  it('secret 明文拒只认自有键：secret 型键名 constructor + 清单 config 不含该键 → 放行（修前：`in` 走原型链对空对象亦真——无辜清单被拒 PLUGIN_CONFIG_INVALID）', () => {
    const pkg = basePkg();
    const block = pkg['berryAgent'] as Record<string, unknown>;
    block['config'] = { endpoint: 'https://x' };
    block['configSchema'] = [
      { key: 'endpoint', type: 'text' },
      { key: 'constructor', type: 'secret' },
    ];
    const r = parseManifest(pkg);
    expect(r.ok).toBe(true);
  });
});

describe('parseManifest agents 键（生态启动批 eco-1——03 §6.3 键收下：修复前红=闭集拒键）', () => {
  it('agents 合法形收下：非空字符串数组 + agents-only 纯声明包判定（零码装载第②步）', () => {
    const r = parseManifest({ ...basePkg(), berryAgent: { id: 'demo', agents: ['./agents', 'extras'] } });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.manifest.agents).toEqual(['./agents', 'extras']);
      expect(r.manifest.skills).toBeUndefined();
      // 声明载荷 = skills/agents 任一非空即第②步（03 §6.3「agents 在场不改变
      // 纯声明包判定档位」——agents-only 同走零码装载）
      expect(r.manifest.entryPlan.kind).toBe('declared-payload');
    }
  });

  it('skills + agents 并陈同收（两清单独立、清单序保真）', () => {
    const r = parseManifest({
      ...basePkg(),
      berryAgent: { id: 'demo', skills: ['s-one'], agents: ['./agents', 'more'] },
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.manifest.skills).toEqual(['s-one']);
      expect(r.manifest.agents).toEqual(['./agents', 'more']);
      expect(r.manifest.entryPlan.kind).toBe('declared-payload');
    }
  });

  it('agents 坏形拒（非数组/空串元素）——PLUGIN_SHAPE_INVALID 指路', () => {
    for (const bad of ['x', ['a', ''], [1]]) {
      const r = parseManifest({ ...basePkg(), berryAgent: { id: 'demo', agents: bad } });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.code).toBe('PLUGIN_SHAPE_INVALID');
        expect(r.message).toContain('agents');
      }
    }
  });

  it('agents 空数组 = 无声明载荷 → 仍走 default-export（与 skills 空数组同律——非空才算在场）', () => {
    const r = parseManifest({ ...basePkg(), berryAgent: { id: 'demo', agents: [] } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.manifest.entryPlan.kind).toBe('default-export');
  });

  it('MANIFEST_KEY_CATALOG 收 agents 键（surface manifest-keys 域同源单列）', () => {
    expect(MANIFEST_KEY_CATALOG.map((k) => k.key)).toContain('agents');
  });
});

describe('parseManifest server 声明块（沙箱立题批次 3·R2——03 §10.1 R2 装载位）', () => {
  it('合法块收下：entryPlan = server-declared + 归一配置随清单返回（字段集与 config servers 单源）', () => {
    const r = parseManifest({
      ...basePkg(),
      berryAgent: {
        id: 'srv-demo',
        server: { command: '/usr/local/bin/fake-mcp', args: ['--tools'], env: { LANG: 'C' } },
      },
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.manifest.entryPlan).toEqual({
        kind: 'server-declared',
        server: { command: '/usr/local/bin/fake-mcp', args: ['--tools'], env: { LANG: 'C' } },
      });
      // 声明块镜像位（消费面读 entryPlan.server——单源归一产物）
      expect(r.manifest.server).toEqual({ command: '/usr/local/bin/fake-mcp', args: ['--tools'], env: { LANG: 'C' } });
      expect(r.manifest.entry).toBeUndefined();
    }
  });

  it('server 与 entry 同给拒——单形状禁双载体（03 §10.1 R2 条款明文）', () => {
    const r = parseManifest({
      ...basePkg(),
      berryAgent: { id: 'srv-demo', entry: './src/plugin.ts', server: { command: '/usr/local/bin/fake-mcp' } },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('PLUGIN_SHAPE_INVALID');
      expect(r.message).toContain('不得同给');
      expect(r.message).toContain('srv-demo');
    }
  });

  it('server 与 skills/agents 声明载荷同给拒——能力子集 = 只供工具（拒绝式不留暗道）', () => {
    for (const payload of [{ skills: ['s-one'] }, { agents: ['./agents'] }, { skills: ['s'], agents: ['./a'] }]) {
      const r = parseManifest({
        ...basePkg(),
        berryAgent: { id: 'srv-demo', server: { command: '/bin/x' }, ...payload },
      });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.code).toBe('PLUGIN_SHAPE_INVALID');
        expect(r.message).toContain('skills/agents');
      }
    }
  });

  it('server 位词法闸：id 整串（含前缀）须合 [A-Za-z0-9-]+——core: 前缀含冒号结构性拒（官方件有意排除）', () => {
    // 官方式：core: 前缀含冒号——闸 P3 定谳的承重断言（官方件走 config 形入桥；
    // official 是解析选项位非 berryAgent 键）
    const official = parseManifest(
      { ...basePkg(), berryAgent: { id: 'core:mcp', server: { command: '/bin/x' } } },
      { official: true },
    );
    expect(official.ok).toBe(false);
    if (!official.ok) {
      expect(official.code).toBe('PLUGIN_SHAPE_INVALID');
      expect(official.message).toContain('服务器键词法');
      expect(official.message).toContain('core:mcp');
    }
    // 用户件 id 字符集系词法严格子集——结构性恒过（承重位在官方形）
    const user = parseManifest({
      ...basePkg(),
      berryAgent: { id: 'srv-demo-2', server: { command: '/bin/x' } },
    });
    expect(user.ok).toBe(true);
  });

  it('块内坏形经单源归一器拒：相对路径 command → PLUGIN_SHAPE_INVALID 指位 berryAgent.server.<id>.command', () => {
    const r = parseManifest({
      ...basePkg(),
      berryAgent: { id: 'srv-demo', server: { command: 'fake-mcp' } },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      // MCP_CONFIG_INVALID 在清单侧映射 shapeFail（同码分流）+ 指位词头 server
      expect(r.code).toBe('PLUGIN_SHAPE_INVALID');
      expect(r.message).toContain('server.srv-demo.command');
      expect(r.message).toContain('绝对路径');
    }
  });

  it('grants 与 server 并存合法——grants 正是 R2 confine 写根白名单数据源（治理键不互斥）', () => {
    const r = parseManifest({
      ...basePkg(),
      berryAgent: {
        id: 'srv-demo',
        server: { command: '/usr/local/bin/fake-mcp' },
        grants: { writableRoots: ['./cache'] },
      },
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.manifest.entryPlan.kind).toBe('server-declared');
      expect(r.manifest.grants).toEqual({ writableRoots: ['./cache'] });
    }
  });

  it('MANIFEST_KEY_CATALOG 收 server 键（surface manifest-keys 域同源单列）', () => {
    expect(MANIFEST_KEY_CATALOG.map((k) => k.key)).toContain('server');
  });
});

describe('parseEnabledRows 行校验', () => {
  it('合法行集过（含 core: 覆盖行——用户行覆盖官方行合法形态）', () => {
    const r = parseEnabledRows({
      plugins: [
        { id: 'demo', config: { k: 1 } },
        { id: 'core:exec', disabled: true },
      ],
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rows).toHaveLength(2);
      expect(r.rows[0]).toEqual({ id: 'demo', config: { k: 1 }, disabled: undefined });
      expect(r.rows[1]).toEqual({ id: 'core:exec', config: undefined, disabled: true });
    }
  });

  it('顶层非对象 / plugins 非数组拒', () => {
    expect(parseEnabledRows(null).ok).toBe(false);
    expect(parseEnabledRows({ plugins: 'x' }).ok).toBe(false);
  });

  it('行未知键拒 + message 点名行序', () => {
    const r = parseEnabledRows({ plugins: [{ id: 'demo', scope: 'user' }] });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('PLUGIN_ROW_INVALID');
      expect(r.message).toContain('第 1 行');
      expect(r.message).toContain('scope');
    }
  });

  it('id 缺席/坏形拒', () => {
    expect(parseEnabledRows({ plugins: [{ config: {} }] }).ok).toBe(false);
    expect(parseEnabledRows({ plugins: [{ id: 'Bad' }] }).ok).toBe(false);
    expect(parseEnabledRows({ plugins: [{ id: 'a:b' }] }).ok).toBe(false); // 非 core: 前缀含冒号拒
  });

  it('同 id 多行拒（单行 per id）', () => {
    const r = parseEnabledRows({ plugins: [{ id: 'demo' }, { id: 'demo', disabled: true }] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain('多行');
  });

  it('disabled 非布尔 / config 非对象拒', () => {
    expect(parseEnabledRows({ plugins: [{ id: 'demo', disabled: 'yes' }] }).ok).toBe(false);
    expect(parseEnabledRows({ plugins: [{ id: 'demo', config: 'x' }] }).ok).toBe(false);
  });

  it('空行集合法（用户文件可空——core: 全启不进用户文件）', () => {
    const r = parseEnabledRows({ plugins: [] });
    expect(r.ok).toBe(true);
  });
});

describe('parseEnabledRows opens 授予位（03 §4.6 批 U2 读侧）', () => {
  it('合法值过且透传（单枚/双枚；缺席 = 键不在场 = 全默认关）', () => {
    const r = parseEnabledRows({
      plugins: [
        { id: 'demo', opens: ['sdk.register-route'] },
        { id: 'other', opens: ['channels.ui-backend', 'sdk.register-route'] },
      ],
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rows[0]!.opens).toEqual(['sdk.register-route']);
      expect(r.rows[1]!.opens).toEqual(['channels.ui-backend', 'sdk.register-route']);
    }
    const absent = parseEnabledRows({ plugins: [{ id: 'bare' }] });
    expect(absent.ok).toBe(true);
    if (absent.ok) expect('opens' in absent.rows[0]!).toBe(false);
  });

  it('坏形状拒（非数组 / 元素非字符串 / 空串元素）', () => {
    expect(parseEnabledRows({ plugins: [{ id: 'demo', opens: 'channels.ui-backend' }] }).ok).toBe(false);
    expect(parseEnabledRows({ plugins: [{ id: 'demo', opens: [1] }] }).ok).toBe(false);
    expect(parseEnabledRows({ plugins: [{ id: 'demo', opens: [''] }] }).ok).toBe(false);
  });

  it('值域外拒——message 点名非法值并指路现役名单（单源值域闭环）', () => {
    const r = parseEnabledRows({ plugins: [{ id: 'demo', opens: ['channels.render'] }] });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('PLUGIN_ROW_INVALID');
      expect(r.message).toContain('channels.render');
      for (const name of USER_GRANTABLE_CAPABILITIES) expect(r.message).toContain(name);
    }
  });

  it('core: 行带 opens 拒——官方件窄面注入不走用户开门位（不可静默继承）', () => {
    const r = parseEnabledRows({ plugins: [{ id: 'core:sdk', opens: ['sdk.register-route'] }] });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('PLUGIN_ROW_INVALID');
      expect(r.message).toContain('core:sdk');
      expect(r.message).toContain('opens');
    }
  });

  it('值域 = USER_GRANTABLE_CAPABILITIES 单源消费（目录扩枚举校验面自动共变）', () => {
    // 每个现役高危面名都应可过；一个集合外专名都应拒——两向锁单源闭环
    const all = parseEnabledRows({ plugins: [{ id: 'demo', opens: [...USER_GRANTABLE_CAPABILITIES] }] });
    expect(all.ok).toBe(true);
    const beyond = parseEnabledRows({
      plugins: [{ id: 'demo', opens: [...USER_GRANTABLE_CAPABILITIES, 'made.up-door'] }],
    });
    expect(beyond.ok).toBe(false);
  });
});

describe('parseEnabledRows doors 段（03 §4.6 双源并集律第二源——开门制扩展批读侧）', () => {
  it('合法值过且透传（两门枚举；缺席 = 空数组）', () => {
    const r = parseEnabledRows({ plugins: [], doors: ['sessions.observe-cross', 'sessions.control-cross'] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.doors).toEqual(['sessions.observe-cross', 'sessions.control-cross']);
    }
    const empty = parseEnabledRows({ plugins: [] });
    expect(empty.ok).toBe(true);
    if (empty.ok) expect(empty.doors).toEqual([]);
    // 显式空段合法（撤位收口形）
    const explicit = parseEnabledRows({ plugins: [], doors: [] });
    expect(explicit.ok).toBe(true);
  });

  it('坏形状拒（非数组 / 元素非字符串 / 空串元素）——PLUGIN_ROW_INVALID 同门', () => {
    for (const bad of ['sessions.observe-cross', [1], [''], { a: 1 }]) {
      const r = parseEnabledRows({ plugins: [], doors: bad });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe('PLUGIN_ROW_INVALID');
    }
  });

  it('值域外拒——两门枚举即值域（射程即值域；四枚插件道高危面不进门）', () => {
    // 插件道四枚 + 专名都不在 doors 段值域内（模型道射程 = 观测/操控两门）
    for (const illegal of [
      'channels.ui-backend',
      'sdk.register-route',
      'triggers.start-run',
      'credentials.read-cross',
      'made.up-door',
    ]) {
      const r = parseEnabledRows({ plugins: [], doors: [illegal] });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.code).toBe('PLUGIN_ROW_INVALID');
        expect(r.message).toContain(illegal);
        expect(r.message).toContain('sessions.observe-cross');
        expect(r.message).toContain('sessions.control-cross');
      }
    }
  });

  it('值域 = DOORS_SEGMENT_V1_DOMAIN 单源消费（§8.2 名单系上界非值域）', () => {
    const all = parseEnabledRows({ plugins: [], doors: [...DOORS_SEGMENT_V1_DOMAIN] });
    expect(all.ok).toBe(true);
    const beyond = parseEnabledRows({ plugins: [], doors: [...DOORS_SEGMENT_V1_DOMAIN, 'channels.ui-backend'] });
    expect(beyond.ok).toBe(false);
  });

  it('顶层未知键拒——闭集 plugins/doors（段名手误不静默忽略 = 不静默不授予）', () => {
    const r = parseEnabledRows({ plugins: [], door: ['sessions.observe-cross'] });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('PLUGIN_ROW_INVALID');
      expect(r.message).toContain('door');
      expect(r.message).toContain('plugins/doors');
    }
  });

  it('行集校验与 doors 段校验同过同拒（坏行优先报行——先段后行读序无隐序依赖）', () => {
    const both = parseEnabledRows({ plugins: [{ id: 'demo', opens: ['made.up'] }], doors: ['made.up'] });
    expect(both.ok).toBe(false);
  });
});

describe('parseManifest flags 键（B4——03 §1.2 声明面：单清单形状执法）', () => {
  it('合法形受理：name/type/description 三位 + 缺席 = 空数组', () => {
    const pkg = basePkg();
    (pkg.berryAgent as Record<string, unknown>)['flags'] = [
      { name: 'plan', type: 'boolean', description: '规划模式' },
      { name: 'target-dir', type: 'string' },
    ];
    const result = parseManifest(pkg);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.flags).toEqual([
        { name: 'plan', type: 'boolean', description: '规划模式' },
        { name: 'target-dir', type: 'string' },
      ]);
    }
    const bare = parseManifest(basePkg());
    expect(bare.ok && bare.manifest.flags).toEqual([]);
  });

  it('词法/型域/未知键/重复四拒（PLUGIN_SHAPE_INVALID）', () => {
    const cases: Array<[string, unknown, string]> = [
      ['name 大写', [{ name: 'Plan', type: 'boolean' }], '词法'],
      ['型域外', [{ name: 'plan', type: 'number' }], 'boolean|string'],
      ['条目未知键', [{ name: 'plan', type: 'boolean', default: true }], '未知键'],
      [
        '单清单重复',
        [
          { name: 'plan', type: 'boolean' },
          { name: 'plan', type: 'string' },
        ],
        '重复',
      ],
    ];
    for (const [label, flags, keyword] of cases) {
      const pkg = basePkg();
      (pkg.berryAgent as Record<string, unknown>)['flags'] = flags;
      const result = parseManifest(pkg);
      expect(!result.ok, label).toBe(true);
      if (!result.ok) {
        expect(result.code).toBe('PLUGIN_SHAPE_INVALID');
        expect(result.message).toContain(keyword);
      }
    }
  });
});
