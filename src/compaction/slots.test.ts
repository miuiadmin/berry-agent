/**
 * compaction/slots 测试 — 席位容器状态机 + 值链归因两律（U4-3 装配批）。
 *
 * 覆盖面：单席位先到占/他插件后到拒两码/同席位者可更新/摘槽 disposer 幂等
 * 不误伤/releaseFor 只摘自己/装载窗 only 严于通律（回调窗真源注入——本模块
 * 零 context 边，窗由装配层注入测试直接控真源）/归因箱 mark/forge 两律的
 * 箱在场判与零接触律。纪律：纯逻辑单元——无 SessionLog/无通道/无模型层。
 */
import { describe, it, expect } from 'vitest';
import { BaseError } from '../contracts/index.js';
import {
  BEFORE_COMPACT_ATTRIB,
  createCompactionSlots,
  forgeBeforeCompactIdentity,
  markBeforeCompactRewrite,
  mergeDefinedConfig,
  resolveMaterialBudgetOverride,
} from './slots.js';
import { DEFAULT_COMPACTION_CONFIG, type CompactionConfig, type SummarizerFn } from './types.js';

/** 假摘要算法（provider 槽占位真身——产物可辨识） */
const fakeSummarizer: SummarizerFn = async () => ({ text: '插件摘要' });

/** 断言拒码形（BaseError code 断言——拒词单源在码注册表） */
function expectCode(fn: () => void, code: string): void {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(BaseError);
    expect((err as BaseError).code).toBe(code);
    return;
  }
  expect.unreachable(`期望抛 ${code} 但未抛`);
}

/* ---------------- 归因两律（mark / forge） ---------------- */

describe('markBeforeCompactRewrite 记名律', () => {
  it('箱在场：改写值上记末位名——后记覆前记（末位 = 最后改写者）', () => {
    const box = {};
    const value = { [BEFORE_COMPACT_ATTRIB]: box, plan: { start: 1 } };
    markBeforeCompactRewrite(value, 'p-first');
    markBeforeCompactRewrite(value, 'p-second');
    expect(box).toEqual({ lastAdjustedBy: 'p-second' });
  });

  it('箱缺席（非接管缝值链/非对象/null）：no-op 零接触——通用 waterfall 不受影响', () => {
    const plain = { plan: { start: 1 } };
    markBeforeCompactRewrite(plain, 'p-any'); // 无箱——不造箱不记名
    expect(plain).toEqual({ plan: { start: 1 } });
    expect('lastAdjustedBy' in (plain as Record<string, unknown>)).toBe(false);
    markBeforeCompactRewrite(null, 'p-any');
    markBeforeCompactRewrite('string', 'p-any'); // 不抛即过
  });
});

describe('forgeBeforeCompactIdentity 铸造律', () => {
  it('新置接管位（received 无 takeover）：pluginId 强制覆写为本监听者（自填被覆）', () => {
    const received = { [BEFORE_COMPACT_ATTRIB]: {}, plan: { start: 1 } };
    const produced = { ...received, takeover: { pluginId: 'p-forged', summarize: fakeSummarizer } };
    const forged = forgeBeforeCompactIdentity(produced, received, 'p-real') as { takeover: { pluginId: string } };
    expect(forged.takeover.pluginId).toBe('p-real');
    expect(forged).not.toBe(produced); // 新建对象（值链改写必新建律）
  });

  it('重建接管位（引用换）：覆写为本监听者——夺位/换装皆归重建者', () => {
    const received = { [BEFORE_COMPACT_ATTRIB]: {}, takeover: { pluginId: 'p-up', summarize: fakeSummarizer } };
    const produced = { ...received, takeover: { ...received.takeover } }; // 重建（新引用）
    const forged = forgeBeforeCompactIdentity(produced, received, 'p-down') as { takeover: { pluginId: string } };
    expect(forged.takeover.pluginId).toBe('p-down');
  });

  it('原引用透传（含改写他位保留接管引用的 spread 形）：不覆写——防下游误夺上游接管归因', () => {
    const takeover = { pluginId: 'p-up', summarize: fakeSummarizer };
    const received = { [BEFORE_COMPACT_ATTRIB]: {}, takeover, plan: { start: 1 } };
    const produced = { ...received, plan: { start: 5 } }; // 改写 plan、接管位原引用保留
    const out = forgeBeforeCompactIdentity(produced, received, 'p-down') as { takeover: { pluginId: string } };
    expect(out).toBe(produced); // 原值直返不改引用
    expect(out.takeover.pluginId).toBe('p-up'); // 上游归因不夺
  });

  it('takeover 位缺席：原值直返不改引用（纯改写/放行零接触）', () => {
    const value = { [BEFORE_COMPACT_ATTRIB]: {}, plan: { start: 1 } };
    expect(forgeBeforeCompactIdentity(value, value, 'p-real')).toBe(value);
  });

  it('箱缺席（非接管缝 waterfall 值）：零接触原值直返', () => {
    const plain = { takeover: { pluginId: 'p-any', summarize: fakeSummarizer } };
    expect(forgeBeforeCompactIdentity(plain, {}, 'p-real')).toBe(plain);
  });
});

/* ---------------- 席位容器状态机 ---------------- */

describe('createCompactionSlots 席位容器', () => {
  /** 组装容器 + 窗真源开关（装配层注入位——测试直接控布尔） */
  function makeRig() {
    let inWindow = true; // 窗真源：bindForPlugin 注入后拨动即生效（晚绑律）
    const slots = createCompactionSlots();
    const bind = (pluginId: string) => slots.bindForPlugin({ pluginId, inLoadWindow: () => inWindow });
    return { slots, bind, setWindow: (open: boolean) => (inWindow = open) };
  }

  it('空容器：getConfig = 缺省基线原样；getProvider = undefined（空席回落宿主通道）', () => {
    const { slots } = makeRig();
    expect(slots.getConfig()).toEqual(DEFAULT_COMPACTION_CONFIG);
    expect(slots.getProvider()).toBeUndefined();
  });

  it('占 config 席：partial 合并基线（字段射程两路同生效）；同席位者重设 = 更新', () => {
    const { bind, slots } = makeRig();
    const face = bind('p-a');
    const dispose = face.setConfig({ thresholdRatio: 0.7, cooldownMs: 1000 });
    expect(slots.getConfig()).toEqual({ ...DEFAULT_COMPACTION_CONFIG, thresholdRatio: 0.7, cooldownMs: 1000 });
    // 同席位者更新（重设 = 换己方 partial——整值替换非合并）
    face.setConfig({ tailKeep: 8 });
    expect(slots.getConfig()).toEqual({ ...DEFAULT_COMPACTION_CONFIG, tailKeep: 8 });
    dispose();
    expect(slots.getConfig()).toEqual(DEFAULT_COMPACTION_CONFIG); // 摘槽回落基线
  });

  it('他插件后到拒：config 槽 COMPACTION_CONFIG_TAKEN（fail-loud 拒不静默 last-wins）', () => {
    const { bind } = makeRig();
    bind('p-first').setConfig({ thresholdRatio: 0.6 });
    expectCode(() => bind('p-second').setConfig({ tailKeep: 4 }), 'COMPACTION_CONFIG_TAKEN');
  });

  it('数值域校验 fail-loud：tailKeep 域外（0/负数/非整数/NaN）拒 COMPACTION_CONFIG_INVALID 且不落席（修前来者不拒——落席后 planSegment 越界崩溃）', () => {
    const { bind, slots } = makeRig();
    const face = bind('p-a');
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expectCode(() => face.setConfig({ tailKeep: bad }), 'COMPACTION_CONFIG_INVALID');
    }
    expect(slots.getConfig()).toEqual(DEFAULT_COMPACTION_CONFIG); // 坏值拒于落席前——基线原样
    face.setConfig({ tailKeep: 3 }); // 合法值照常占席
    expect(slots.getConfig().tailKeep).toBe(3);
  });

  it('数值域校验 fail-loud：正数域字段（thresholdRatio/summaryRatio/fallbackWindowTokens）与 ≥0 域字段（cooldownMs/summary 两帽）域外拒', () => {
    const { bind } = makeRig();
    const face = bind('p-a');
    // 正数域：0 与负数皆拒（thresholdRatio 0 = 永不触发——静默停用压缩的装配错误）
    expectCode(() => face.setConfig({ thresholdRatio: 0 }), 'COMPACTION_CONFIG_INVALID');
    expectCode(() => face.setConfig({ thresholdRatio: -0.5 }), 'COMPACTION_CONFIG_INVALID');
    expectCode(() => face.setConfig({ summaryRatio: 0 }), 'COMPACTION_CONFIG_INVALID');
    expectCode(() => face.setConfig({ fallbackWindowTokens: 0 }), 'COMPACTION_CONFIG_INVALID');
    // ≥0 域：负数拒（0 合法——cooldownMs 0 = 测试常用无冷却形）
    expectCode(() => face.setConfig({ cooldownMs: -1 }), 'COMPACTION_CONFIG_INVALID');
    expectCode(() => face.setConfig({ summaryMinChars: -5 }), 'COMPACTION_CONFIG_INVALID');
    expectCode(() => face.setConfig({ summaryMaxChars: -5 }), 'COMPACTION_CONFIG_INVALID');
    face.setConfig({ cooldownMs: 0, summaryRatio: 0.3, fallbackWindowTokens: 1000 }); // 全域内合法
  });

  it('数值域校验 fail-loud：非有限数（Infinity）拒——防阈值换算恒真/恒假面', () => {
    const { bind } = makeRig();
    const face = bind('p-a');
    expectCode(() => face.setConfig({ thresholdRatio: Number.POSITIVE_INFINITY }), 'COMPACTION_CONFIG_INVALID');
    expectCode(() => face.setConfig({ tailKeep: Number.POSITIVE_INFINITY }), 'COMPACTION_CONFIG_INVALID');
  });

  it('provider 槽同律四态：占席可读（pluginId + fn 原引用）/同席位者可换/他插件拒 SUMMARIZER_TAKEN/disposer 摘席', () => {
    const { bind, slots } = makeRig();
    const face = bind('p-a');
    const dispose = face.registerSummarizer(fakeSummarizer);
    expect(slots.getProvider()).toEqual({ pluginId: 'p-a', fn: fakeSummarizer });
    const replacement: SummarizerFn = async () => ({ text: '换装算法' });
    face.registerSummarizer(replacement); // 同席位者更新
    expect(slots.getProvider()?.fn).toBe(replacement);
    expectCode(() => bind('p-b').registerSummarizer(fakeSummarizer), 'COMPACTION_SUMMARIZER_TAKEN');
    dispose();
    expect(slots.getProvider()).toBeUndefined();
  });

  it('装载窗 only 严于通律：窗外两动词皆拒 PLUGIN_WINDOW_CLOSED', () => {
    const { bind, setWindow } = makeRig();
    const face = bind('p-a');
    setWindow(false); // 窗关（真源晚绑——bind 后拨动即生效）
    expectCode(() => face.setConfig({ tailKeep: 4 }), 'PLUGIN_WINDOW_CLOSED');
    expectCode(() => face.registerSummarizer(fakeSummarizer), 'PLUGIN_WINDOW_CLOSED');
    setWindow(true);
    face.setConfig({ tailKeep: 4 }); // 窗重开即恢复（无粘性拒）
  });

  it('disposer 幂等 + 不误伤后设者：重复调/他人已换席后调皆只摘自己的席', () => {
    const { bind, slots } = makeRig();
    const faceA = bind('p-a');
    const disposeA = faceA.setConfig({ tailKeep: 4 });
    disposeA();
    disposeA(); // 幂等：二次调用无副作用
    bind('p-b').setConfig({ tailKeep: 6 }); // 席已空——p-b 合法占
    disposeA(); // p-a 迟到 disposer 不误伤 p-b 席位
    expect(slots.getConfig()).toEqual({ ...DEFAULT_COMPACTION_CONFIG, tailKeep: 6 });
  });

  it('releaseFor 只摘自己：两插件各占异席互不误伤；空位 no-op', () => {
    const { bind, slots } = makeRig();
    bind('p-a').setConfig({ tailKeep: 4 }); // p-a 占 config 席
    bind('p-b').registerSummarizer(fakeSummarizer); // p-b 占 provider 席（异席合法）
    slots.releaseFor('p-b'); // 只摘 p-b 的 provider 席（p-a config 席不动）
    expect(slots.getProvider()).toBeUndefined();
    expect(slots.getConfig()).toEqual({ ...DEFAULT_COMPACTION_CONFIG, tailKeep: 4 });
    slots.releaseFor('p-a'); // 摘 p-a config 席
    expect(slots.getConfig()).toEqual(DEFAULT_COMPACTION_CONFIG);
    slots.releaseFor('p-ghost'); // 空位 no-op 不抛
  });

  it('baseConfig 装配基线：自定义基线原样回落（空席 = 基线原样）', () => {
    const base = { ...DEFAULT_COMPACTION_CONFIG, thresholdRatio: 0.9 };
    const slots = createCompactionSlots({ baseConfig: base });
    expect(slots.getConfig()).toEqual(base);
    slots.bindForPlugin({ pluginId: 'p-a', inLoadWindow: () => true }).setConfig({ cooldownMs: 5 });
    expect(slots.getConfig()).toEqual({ ...base, cooldownMs: 5 });
  });
});

/* ---------------- 素材预算配置槽字段（批 D·④——05 §2.1「摘要参数」行尾主控裁定注读法乙） ---------------- */

describe('素材预算字段：materialBudgetTokens 新字段 + materialBudgetChars 退役别名（批 D·④ 读法乙）', () => {
  /** 组装容器 + warn 捕获（别名提示迁移面） */
  function makeRig() {
    const warns: string[] = [];
    const slots = createCompactionSlots({ warn: (m) => warns.push(m) });
    const face = slots.bindForPlugin({ pluginId: 'p-a', inLoadWindow: () => true });
    return { slots, face, warns };
  }

  it('缺省常量：materialBudgetTokens = 64_000（实测定缺省）、不带退役别名键', () => {
    expect(DEFAULT_COMPACTION_CONFIG.materialBudgetTokens).toBe(64_000);
    expect('materialBudgetChars' in DEFAULT_COMPACTION_CONFIG).toBe(false);
  });

  it('只设新字段 materialBudgetTokens → 生效配置同值、别名键不入生效配置、零 warn', () => {
    const { slots, face, warns } = makeRig();
    face.setConfig({ materialBudgetTokens: 5_000 });
    expect(slots.getConfig()).toEqual({ ...DEFAULT_COMPACTION_CONFIG, materialBudgetTokens: 5_000 });
    expect('materialBudgetChars' in slots.getConfig()).toBe(false);
    expect(warns).toEqual([]);
  });

  it('只设退役别名 materialBudgetChars → 原数值直接读作 token 预算（新字段同值、别名键不入生效配置）+ warn 恰一次（修前红：新字段缺席、零 warn）', () => {
    const { slots, face, warns } = makeRig();
    face.setConfig({ materialBudgetChars: 8_000 });
    expect(slots.getConfig()).toEqual({ ...DEFAULT_COMPACTION_CONFIG, materialBudgetTokens: 8_000 });
    expect('materialBudgetChars' in slots.getConfig()).toBe(false);
    expect(warns).toHaveLength(1);
    expect(warns[0]).toContain('COMPACTION_CONFIG_ALIAS');
    expect(warns[0]).toContain('materialBudgetChars');
    expect(warns[0]).toContain('materialBudgetTokens');
    // 进程内一次：同席位者重设（仍是别名形）不重复告警
    face.setConfig({ materialBudgetChars: 9_000 });
    expect(slots.getConfig().materialBudgetTokens).toBe(9_000);
    expect(warns).toHaveLength(1);
  });

  it('同设两键 → 新字段胜（别名忽略）、不落别名 warn', () => {
    const { slots, face, warns } = makeRig();
    face.setConfig({ materialBudgetTokens: 3_000, materialBudgetChars: 99_000 });
    expect(slots.getConfig()).toEqual({ ...DEFAULT_COMPACTION_CONFIG, materialBudgetTokens: 3_000 });
    expect('materialBudgetChars' in slots.getConfig()).toBe(false);
    expect(warns).toEqual([]);
  });

  it('数值域：两键域外值（0 / 负数 / NaN / Infinity / 非数）拒 COMPACTION_CONFIG_INVALID 且不落席', () => {
    const { slots, face } = makeRig();
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, '64000' as unknown as number]) {
      expectCode(() => face.setConfig({ materialBudgetTokens: bad }), 'COMPACTION_CONFIG_INVALID');
      expectCode(() => face.setConfig({ materialBudgetChars: bad }), 'COMPACTION_CONFIG_INVALID');
    }
    expect(slots.getConfig()).toEqual(DEFAULT_COMPACTION_CONFIG);
  });

  it('显式 undefined 值的键视同未设（Partial 语义——可选字段的 undefined 不覆盖基线）：别名键与新键两形（修前红：别名键 `in` 在场；新键 undefined 落席 → 预算位失值）', () => {
    const { slots, face, warns } = makeRig();
    face.setConfig({ tailKeep: 3, materialBudgetChars: undefined });
    expect(slots.getConfig()).toEqual({ ...DEFAULT_COMPACTION_CONFIG, tailKeep: 3 });
    expect('materialBudgetChars' in slots.getConfig()).toBe(false); // 键读法同真——生效面恒不带旧键
    expect(warns).toEqual([]); // undefined 别名 = 未设，不触发迁移告警
    face.setConfig({ tailKeep: 4, materialBudgetTokens: undefined });
    expect(slots.getConfig()).toEqual({ ...DEFAULT_COMPACTION_CONFIG, tailKeep: 4 });
    expect(slots.getConfig().materialBudgetTokens).toBe(DEFAULT_COMPACTION_CONFIG.materialBudgetTokens);
  });

  it('配置合并不触原型 setter：partial 携自有 `__proto__` 键（JSON.parse 形）→ 生效配置原型不动、外来成员不可见，自有键按数据属性保留（修前红：下标赋值撞 Object.prototype 的 setter——原型被改写、键静默丢失）', () => {
    const { slots, face } = makeRig();
    face.setConfig(JSON.parse('{"__proto__":{"injected":1},"cooldownMs":5}') as Partial<CompactionConfig>);
    const config = slots.getConfig() as unknown as Record<string, unknown>;
    expect(Object.getPrototypeOf(config)).toBe(Object.prototype);
    expect('injected' in config).toBe(false); // 外来成员经原型链不可见
    expect(config.cooldownMs).toBe(5); // 已知字段不受扰
    expect(Object.hasOwn(config, '__proto__')).toBe(true); // 自有键按数据属性保留（与展开合并同语义——未知键照旧透传）
  });

  it('mergeDefinedConfig 纯函数：略过 undefined 值的键 / `__proto__` 自有键不触 setter / 不 mutate 入参（席位容器与服务直装形两处同调的合并位）', () => {
    const base = { ...DEFAULT_COMPACTION_CONFIG };
    const partial = {
      tailKeep: 3,
      cooldownMs: undefined,
      ...JSON.parse('{"__proto__":{"injected":1}}'),
    } as Partial<CompactionConfig>;
    const merged = mergeDefinedConfig(base, partial) as unknown as Record<string, unknown>;
    expect(merged.tailKeep).toBe(3);
    expect(merged.cooldownMs).toBe(base.cooldownMs); // undefined 视同未设
    expect(Object.getPrototypeOf(merged)).toBe(Object.prototype);
    expect('injected' in merged).toBe(false);
    expect(Object.hasOwn(merged, '__proto__')).toBe(true);
    // 写入的自有数据属性三属性与展开合并同（可枚举 / 可写 / 可配置）——断言对象取不在基线里的键 `__proto__`：
    // 已存在的键被重定义时，描述符里省略的属性位沿用原值（基线键三属性本就为真——锁不住）
    expect(Object.getOwnPropertyDescriptor(merged, '__proto__')).toEqual({
      value: { injected: 1 },
      enumerable: true,
      writable: true,
      configurable: true,
    });
    expect(base.tailKeep).toBe(DEFAULT_COMPACTION_CONFIG.tailKeep); // 基线不动
    expect(Object.hasOwn(partial, 'cooldownMs')).toBe(true); // 入参不动
  });

  it('基线携退役别名键（旧形装配残留）→ 摘除：生效面恒不带别名（基线必携 token 制字段——同设新胜在基线位的体现）', () => {
    const base = { ...DEFAULT_COMPACTION_CONFIG, materialBudgetChars: 123 } as CompactionConfig;
    const slots = createCompactionSlots({ baseConfig: base });
    expect(slots.getConfig()).toEqual(DEFAULT_COMPACTION_CONFIG);
    expect(slots.getConfig().materialBudgetTokens).toBe(DEFAULT_COMPACTION_CONFIG.materialBudgetTokens);
  });

  it('warn 注入缺席：缺省走 stderr 直写不抛（别名归一照常生效）', () => {
    const slots = createCompactionSlots();
    const face = slots.bindForPlugin({ pluginId: 'p-a', inLoadWindow: () => true });
    const written: string[] = [];
    const original = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((chunk: string | Uint8Array) => {
      written.push(String(chunk));
      return true;
    }) as typeof process.stderr.write;
    try {
      face.setConfig({ materialBudgetChars: 7_000 });
    } finally {
      process.stderr.write = original;
    }
    expect(slots.getConfig().materialBudgetTokens).toBe(7_000);
    expect(written.join('')).toContain('COMPACTION_CONFIG_ALIAS');
  });

  it('resolveMaterialBudgetOverride 纯函数三形：只设新键 / 只设别名 / 同设新胜；皆不 mutate 入参', () => {
    const fresh = { tailKeep: 3 };
    expect(resolveMaterialBudgetOverride({ ...fresh, materialBudgetTokens: 5 })).toEqual({
      override: { tailKeep: 3, materialBudgetTokens: 5 },
      aliasValue: undefined,
    });
    const aliasInput = { ...fresh, materialBudgetChars: 8 };
    expect(resolveMaterialBudgetOverride(aliasInput)).toEqual({
      override: { tailKeep: 3, materialBudgetTokens: 8 },
      aliasValue: 8,
    });
    expect(aliasInput).toEqual({ tailKeep: 3, materialBudgetChars: 8 }); // 入参不动
    expect(resolveMaterialBudgetOverride({ materialBudgetTokens: 5, materialBudgetChars: 8 })).toEqual({
      override: { materialBudgetTokens: 5 },
      aliasValue: undefined,
    });
    expect(resolveMaterialBudgetOverride(fresh)).toEqual({ override: { tailKeep: 3 }, aliasValue: undefined });
  });
});
