/**
 * compaction 席位容器 + 接管缝归因铸造件（U4-3 装配批——05 §2.1 槽位化三层的
 * 装载面装配件；动词词面真源 03 §2.2 第十二面/§2.7 两动词行）。
 *
 * 三件产物：
 *  - **席位容器**（createCompactionSlots）：配置槽 + 摘要 provider 槽的单席位
 *    状态机（先到占 / 他插件后到拒 / 同席位者可更新 / 卸载回收）。host 装配根
 *    单真身：conversation-stack 消费 getConfig/getProvider（服务面三 seam 之
 *    二的容器位），plugin-boot 逐插件 fork 绑定 bindForPlugin 产物（经
 *    ctx.get("compaction") 消费）。本模块零 context 边——窗口真源由装配层注入
 *    （inLoadWindow 回调，绑本插件 handle）。
 *  - **归因箱 + 记名/铸造两律**（BEFORE_COMPACT_ATTRIB / mark / forge）：
 *    session_before_compact 值链的逐跳归因机制件——plugin-context 钩子包装层
 *    消费（值链改写者记名 + takeover.pluginId 强制覆写，冒名结构性不存在）；
 *    conversation-stack 派发包装层种子箱读末位。symbol 键经对象 spread 天然
 *    随值链传播（改写必新建对象——引用比较判改写的服务面约定同源）。
 */
import { BaseError } from '../contracts/index.js';
import type { CompactionConfig, SummarizerFn } from './types.js';
import { DEFAULT_COMPACTION_CONFIG } from './types.js';

/* ---------------- 接管缝归因机制件（值链逐跳归因） ---------------- */

/**
 * 归因箱（waterfall 值链共享可变匣）：lastAdjustedBy = 最后改写值的监听者
 * pluginId。宿主派发包装层种子（conversation-stack）、钩子包装层逐跳记名
 * （plugin-context）、派发出口读取（service 的 BeforeCompactResult 组装面）。
 */
export interface BeforeCompactAttribution {
  lastAdjustedBy?: string;
}

/**
 * 归因箱值链键（unique symbol——模块外不可字面伪造）：宿主种子在载荷对象上，
 * 插件改写值必经 spread/新建（「值链改写必新建对象」律），spread 复制 symbol
 * 键属性 → 箱引用沿链共享。非接管缝的 waterfall 值不携带本键——记名/铸造
 * 两律对其零接触（通用包装层的机制件消费位判据）。
 */
export const BEFORE_COMPACT_ATTRIB: unique symbol = Symbol('session-before-compact-attribution');

/**
 * 记名律：监听者改写值链时记末位改写者（plugin-context 钩子包装层逐跳调用）。
 * 箱缺席 = 非接管缝值链——no-op（通用 waterfall 不受影响）。残余面：插件在
 * handler 体内直改箱内容而不改值可伪记他名——末位真改写者必覆写之，且该
 * 归因仅 fallback 记账审计面（非权限面），残余可受。
 */
export function markBeforeCompactRewrite(value: unknown, pluginId: string): void {
  if (typeof value !== 'object' || value === null) return;
  const box = (value as Record<symbol, unknown>)[BEFORE_COMPACT_ATTRIB];
  if (typeof box === 'object' && box !== null) {
    (box as BeforeCompactAttribution).lastAdjustedBy = pluginId;
  }
}

/**
 * 铸造律：takeover.pluginId 由宿主钩子包装层强制覆写为本监听者（03 §2.4 行
 * 「归因铸造」/05 §2.1——e-4 caller 闭包同律，插件自填被覆写）。执法判据 =
 * **接管位引用换**（produced.takeover !== received.takeover——「值链改写必
 * 新建对象」律同源）：本监听者新置/重建接管位才覆写；原引用透传（含改写
 * 他位而保留接管对象引用的 spread 形）不覆写——防下游误夺上游接管归因。
 * 只在携带归因箱的值上执法（非接管缝值链零接触）；takeover 位缺席 = 纯改
 * 写/放行，原值直返不改引用。
 */
export function forgeBeforeCompactIdentity(produced: unknown, received: unknown, pluginId: string): unknown {
  if (typeof produced !== 'object' || produced === null) return produced;
  const record = produced as Record<PropertyKey, unknown>;
  if (record[BEFORE_COMPACT_ATTRIB] === undefined) return produced; // 非接管缝值链——零接触
  const takeover = record['takeover'];
  if (typeof takeover !== 'object' || takeover === null) return produced; // 无接管位——原值直返
  // 上游接管位原引用透传——非本监听者所置，不覆写
  const prev =
    typeof received === 'object' && received !== null
      ? (received as Record<PropertyKey, unknown>)['takeover']
      : undefined;
  if (takeover === prev) return produced;
  return { ...record, takeover: { ...(takeover as Record<string, unknown>), pluginId } };
}

/* ---------------- 素材预算字段归一（批 D·④——05 §2.1「摘要参数」行尾主控裁定注读法乙） ---------------- */

/** 素材预算覆盖源归一产物（resolveMaterialBudgetOverride 返回形） */
export interface MaterialBudgetResolution {
  /**
   * 归一后的覆盖源：别名键摘除、只设别名时补 `materialBudgetTokens`（原数值同值）——
   * 生效面恒以 token 制字段表达；其余字段原样透传。
   */
  readonly override: Partial<CompactionConfig>;
  /** 别名读入的原数值（只设旧字段 `materialBudgetChars` 时在场——warn 面供数；其余 undefined） */
  readonly aliasValue: number | undefined;
}

/**
 * 素材预算覆盖源归一（纯函数——席位 partial 与宿主装配覆盖 `options.config` 共调）：
 *  - 新字段 `materialBudgetTokens` 在场 = 新胜（别名丢弃、不告警）；
 *  - 只设退役别名 `materialBudgetChars` = 原数值直接读作 token 预算（新字段取同值），
 *    `aliasValue` 回携供调用方落一次 warn；
 *  - 两键皆缺 = 原样（显式 `materialBudgetChars: undefined` 键随原样透传——由合并位
 *    `mergeDefinedConfig` 略过，不入生效面）。
 * 不 mutate 入参（新建对象）。数值域校验不在此（落席前的 assertConfigDomain 两键同查）。
 */
export function resolveMaterialBudgetOverride(override: Partial<CompactionConfig>): MaterialBudgetResolution {
  if (override.materialBudgetTokens !== undefined) {
    const { materialBudgetChars: _dropped, ...rest } = override;
    return { override: rest, aliasValue: undefined };
  }
  if (override.materialBudgetChars !== undefined) {
    const { materialBudgetChars, ...rest } = override;
    return { override: { ...rest, materialBudgetTokens: materialBudgetChars }, aliasValue: materialBudgetChars };
  }
  return { override, aliasValue: undefined };
}

/**
 * 配置合并（席位 partial → 基线 / 装配覆盖 → 缺省——两处同调）：**显式 `undefined` 值的键
 * 视同未设**（Partial 语义——可选字段的 undefined 不得覆盖基线；合并只有「基线 ← 现席位
 * partial」一层——席位重设即整体替换，不跨次叠加）。批 D·① 码面冷读清偿（甲路 S2 /
 * 乙路 S5）：`setConfig({ materialBudgetChars: undefined })` 这类键在场、值缺席的形，值读法
 * = 未设而键读法（展开合并）会把 undefined 带进生效配置——预算位失值后素材恒判超预算。
 * 略过 undefined 值的键后两读法一致；退役别名键亦随之不入生效面。
 * 写入走自有数据属性定义（码面冷读甲路收尾须修 R1）：下标赋值遇 partial 的自有 `'__proto__'`
 * 键会命中 `Object.prototype` 的 setter——改写生效配置的原型并静默丢键；`defineProperty`
 * 与展开合并同语义（自有键按数据属性保留，本仓同类位惯例）。
 * 纯函数：不 mutate 入参（新建对象）。
 */
export function mergeDefinedConfig(
  base: CompactionConfig,
  partial: Partial<CompactionConfig> | undefined,
): CompactionConfig {
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(partial ?? {})) {
    if (value === undefined) continue;
    Object.defineProperty(merged, key, { value, enumerable: true, configurable: true, writable: true });
  }
  return merged as unknown as CompactionConfig;
}

/**
 * 别名提示迁移的 warn 行（诊断道标签循 COMPACTION_ 族——非错误码）：owner = 设置者
 * 归因（插件 id / 宿主装配覆盖）。
 */
export function materialBudgetAliasWarnLine(owner: string, aliasValue: number): string {
  return `[COMPACTION_CONFIG_ALIAS] 数值配置槽：${owner}只设了已退役的兼容别名 materialBudgetChars=${aliasValue}——本次按原数值直接读作素材预算 ${aliasValue} token；请改用 materialBudgetTokens（到期移除别名，另立题）`;
}

/* ---------------- 席位容器（配置槽 + provider 槽） ---------------- */

/**
 * 数值配置字段域表（setConfig fail-loud 判据单源）：十五字段三族（十四现役 + 一退役别名）——正数域
 * （0 亦拒：thresholdRatio 0 = 永不触发即静默停用压缩的装配错误；比率族
 * 同理；素材预算两键〔materialBudgetTokens / 退役别名 materialBudgetChars〕
 * 0 = 素材零预算即全折叠的装配错误）与 ≥0/≥1 域（0 合法位：cooldownMs 0 =
 * 无冷却、summary 两帽 0 = 常量零；tailKeep 0 = messages[length-0] 越界崩溃位
 * 故 ≥1 整数）。
 * 判据为结构域检查非策略调参——坏值拒于落席，防 planSegment 越界崩溃
 * 与机制面行为静默异化（数值系宿主机制参数非策略算法，域不由插件定）。
 */
const CONFIG_FIELD_DOMAINS: ReadonlyArray<{
  field: keyof CompactionConfig;
  valid: (value: number) => boolean;
  domain: string;
}> = [
  { field: 'thresholdRatio', valid: (v) => v > 0, domain: '正数' },
  { field: 'tailKeep', valid: (v) => Number.isInteger(v) && v >= 1, domain: '≥1 整数' },
  { field: 'cooldownMs', valid: (v) => v >= 0, domain: '≥0' },
  { field: 'summaryRatio', valid: (v) => v > 0, domain: '正数' },
  { field: 'summaryMinChars', valid: (v) => v >= 0, domain: '≥0' },
  { field: 'summaryMaxChars', valid: (v) => v >= 0, domain: '≥0' },
  { field: 'fallbackWindowTokens', valid: (v) => v > 0, domain: '正数' },
  { field: 'materialBudgetTokens', valid: (v) => v > 0, domain: '正数' },
  { field: 'materialBudgetChars', valid: (v) => v > 0, domain: '正数' },
  // ②1 批新增六键（05 §2.1 配置槽段：reserveMinTokens/safetyMarginTokens 0 合法，summaryOutputTokens 0 必拒，triggerFloorRatio 开区间 (0, 1)）
  { field: 'reserveRatio', valid: (v) => v > 0, domain: '正数' },
  { field: 'reserveMinTokens', valid: (v) => v >= 0, domain: '≥0' },
  { field: 'summaryOutputTokens', valid: (v) => v > 0, domain: '正数' },
  { field: 'estimateSafetyFactor', valid: (v) => v > 0, domain: '正数' },
  { field: 'safetyMarginTokens', valid: (v) => v >= 0, domain: '≥0' },
  { field: 'triggerFloorRatio', valid: (v) => v > 0 && v < 1, domain: '(0, 1) 开区间' },
];

/**
 * 数值域校验（setConfig 落席前置闸）：Partial 合并语义——未设字段不查
 * （已落席旧值不因后到 partial 缺席而复审）；非有限数（NaN/Infinity）
 * 一并拒。拒 = `COMPACTION_CONFIG_INVALID`（fail-loud 拒不落席）。
 */
function assertConfigDomain(pluginId: string, partial: Partial<CompactionConfig>): void {
  for (const { field, valid, domain } of CONFIG_FIELD_DOMAINS) {
    const value = partial[field];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || !valid(value)) {
      throw new BaseError(
        'COMPACTION_CONFIG_INVALID',
        `数值配置槽字段 ${field} 域外值 ${String(value)}（插件 ${pluginId}——须为${domain}；坏值 fail-loud 拒不落席，防 planSegment 越界崩溃与机制面行为异化）`,
      );
    }
  }
}

/**
 * 插件面（ctx.get("compaction") 消费形——03 §2.2 第十二面两动词）：两动词
 * 皆装载窗 only **严于通律**（回调窗延伸不适用——装配期配置/注册动作非回调
 * 场景动作，c-6 registerOAuthFlow 同形）+ 单席位先到占 + 返回摘槽 disposer。
 */
export interface CompactionPluginFace {
  /**
   * 数值配置槽（Partial<CompactionConfig> 合并——字段射程 = 十四现役字段〔含 ②1 新增
   * 六键〕+ 退役别名 materialBudgetChars，两路同生效：数值是宿主机制参数非策略算法）。
   * 席位者重设 = 更新己方 partial；他插件后到拒 `COMPACTION_CONFIG_TAKEN`；
   * 数值域外值拒 `COMPACTION_CONFIG_INVALID`（判据单源 CONFIG_FIELD_DOMAINS——
   * tailKeep ≥1 整数、比率族正数、毫秒/字符帽 ≥0、素材预算两键正数）。素材
   * 预算别名归一（批 D·④ 读法乙）：只设旧字段 materialBudgetChars = 原数值直接
   * 读作 token 预算 + 一次 warn 提示迁移；同设两键 = 新字段 materialBudgetTokens 胜。
   * 返回摘槽 disposer（幂等——只摘自己的席位）。
   */
  setConfig(partial: Partial<CompactionConfig>): () => void;
  /**
   * 摘要 provider 槽（常设算法位——签名 05 §2.1 SummarizerFn；只作用阈值路，
   * 溢出兜底恒宿主缺省算法）。席位法同 setConfig；他插件后到拒
   * `COMPACTION_SUMMARIZER_TAKEN`。
   */
  registerSummarizer(fn: SummarizerFn): () => void;
}

/** 席位容器装配面（conversation-stack 服务消费 + plugin-boot 绑定消费） */
export interface CompactionSlotsHandle {
  /** 现行生效配置（装配基线 ← 席位 partial 合并；空席 = 基线原样） */
  getConfig(): CompactionConfig;
  /** 现行 provider 槽占用（空席 = undefined——服务面回落宿主通道） */
  getProvider(): { pluginId: string; fn: SummarizerFn } | undefined;
  /**
   * 逐插件绑定（plugin-boot fork 绑定位）：窗口真源注入本插件 handle 的
   * inLoadWindow——装载窗外两动词皆拒（严于通律）。
   */
  bindForPlugin(input: { pluginId: string; inLoadWindow: () => boolean }): CompactionPluginFace;
  /**
   * 摘本插件席位（卸载回收腿——plugin-boot fork dispose 兜底调用）：只摘
   * 自己占的席（他人席位不误伤）；幂等。空位不阻断宿主（回落缺省）。
   */
  releaseFor(pluginId: string): void;
}

/** 组装选项（装配根注入面） */
export interface CompactionSlotsOptions {
  /** 配置基线（缺省 DEFAULT_COMPACTION_CONFIG——服务面 options.config 装配时常量的容器位对应物） */
  readonly baseConfig?: CompactionConfig;
  /**
   * 别名提示迁移的可观测面（批 D·④——只设退役字段 materialBudgetChars 时落一次
   * warn）：缺省 stderr 直写；装配根接 logger.warn（与 compaction 服务面 warn 注入同律）。
   */
  readonly warn?: (message: string) => void;
}

/**
 * 组装席位容器（host 装配根单真身）。状态进程级内存态：/reload 卸载序经
 * releaseFor 回收、重启清零——压缩配置非 durable 语义（缺省恒在场兜底）。
 */
export function createCompactionSlots(options: CompactionSlotsOptions = {}): CompactionSlotsHandle {
  // 基线若携退役别名键（旧形装配残留）：摘除——基线必携 token 制字段（类型必填），
  // 生效面恒以 materialBudgetTokens 表达（同设新胜律在基线位的体现）
  const { materialBudgetChars: _baselineAlias, ...baseline } = options.baseConfig ?? DEFAULT_COMPACTION_CONFIG;
  const baseConfig: CompactionConfig = baseline;
  const warn = options.warn ?? ((message: string) => process.stderr.write(`${message}\n`));
  let configSeat: { pluginId: string; partial: Partial<CompactionConfig> } | undefined;
  let providerSeat: { pluginId: string; fn: SummarizerFn } | undefined;
  /** 别名提示迁移旗（容器级一次——装配根单真身即进程内一次；缺配迁移是装配事件非运行抖动） */
  let warnedMaterialBudgetAlias = false;

  return {
    getConfig(): CompactionConfig {
      // 合并略过显式 undefined 值的键（mergeDefinedConfig——Partial 语义）
      return mergeDefinedConfig(baseConfig, configSeat?.partial);
    },
    getProvider() {
      return providerSeat;
    },
    bindForPlugin({ pluginId, inLoadWindow }) {
      /** 装载窗闸（严于通律——回调窗延伸不适用；窗真源 = 本插件 handle） */
      const assertLoadWindow = (verb: string): void => {
        if (inLoadWindow()) return;
        throw new BaseError(
          'PLUGIN_WINDOW_CLOSED',
          `注册动词 ${verb} 在装载窗口外被拒（插件 ${pluginId}——03 §2.2 第十二面：压缩策略面两动词装载窗 only 严于通律，回调窗延伸不适用〔装配期配置/注册动作非回调场景动作〕）`,
        );
      };
      return {
        setConfig(partial: Partial<CompactionConfig>): () => void {
          assertLoadWindow('ctx.compaction.setConfig');
          // 域校验先于席位检查：域外值连己方席位都不给（坏值落席后 planSegment
          // 越界崩溃/机制面静默异化——防线前移到装配面，策略面防御只作双保险）
          assertConfigDomain(pluginId, partial);
          if (configSeat !== undefined && configSeat.pluginId !== pluginId) {
            throw new BaseError(
              'COMPACTION_CONFIG_TAKEN',
              `数值配置槽已被插件 ${configSeat.pluginId} 占据（插件 ${pluginId} 后到拒——单席位先到占；配置主权单源，两插件各设阈值 = 用户侧配置冲突，fail-loud 拒不静默 last-wins）`,
            );
          }
          // 素材预算别名归一（批 D·④ 读法乙）：落席的是归一后的 partial——生效面
          // 恒以 materialBudgetTokens 表达；只设别名 → 一次 warn 提示迁移
          const resolved = resolveMaterialBudgetOverride(partial);
          if (resolved.aliasValue !== undefined && !warnedMaterialBudgetAlias) {
            warnedMaterialBudgetAlias = true;
            warn(materialBudgetAliasWarnLine(`插件 ${pluginId} `, resolved.aliasValue));
          }
          configSeat = { pluginId, partial: resolved.override };
          return () => {
            if (configSeat?.pluginId === pluginId) configSeat = undefined; // 幂等：只摘自己（后设者不误伤）
          };
        },
        registerSummarizer(fn: SummarizerFn): () => void {
          assertLoadWindow('ctx.compaction.registerSummarizer');
          if (providerSeat !== undefined && providerSeat.pluginId !== pluginId) {
            throw new BaseError(
              'COMPACTION_SUMMARIZER_TAKEN',
              `摘要 provider 槽已被插件 ${providerSeat.pluginId} 占据（插件 ${pluginId} 后到拒——单席位先到占；溢出兜底恒宿主默认算法，槽不可及）`,
            );
          }
          providerSeat = { pluginId, fn };
          return () => {
            if (providerSeat?.pluginId === pluginId) providerSeat = undefined;
          };
        },
      };
    },
    releaseFor(pluginId: string): void {
      if (configSeat?.pluginId === pluginId) configSeat = undefined;
      if (providerSeat?.pluginId === pluginId) providerSeat = undefined;
    },
  };
}
