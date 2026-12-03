/**
 * host/loader — 插件装载管线（03 §1.3/§1.4/§3/§5.7；批 12d）。
 *
 * 装载序 = 服务可用性驱动的 Kahn 轮次（§1.3「inject 求值后服务缺席即拒启」
 * 的排序真源）：逐行扫描，inject ⊆ 现行服务集者装载——apply 期间 ctx.provide
 * 落新服务，后续轮次自然解锁依赖方；不动点余行 = inject 不可达（用户行
 * 隔离降级 PLUGIN_INJECT_UNRESOLVED，core: 行 fail-loud 拒启——狗粮纪律）。
 *
 * 双轨装载（§1.4）：core: 官方引用形对象直调 apply（零 jiti 零门禁——同仓
 * 同版本）；用户插件磁盘装载——jiti 实例（virtualModules 宿主面直注〔防双
 * 实例〕+ import 门禁字面量腿〔transform throw 形 + fsCache 关——03 §3.3
 * 批 12d 勘正〕+ interop default）。入口解析序四态承 manifest 件（12a +
 * 03 §10.1 R2）：entry-file / server 形纯声明包（零码装载——server 块交
 * core:mcp 桥受理）/ 纯声明包（零码装载）/ default-export（包主入口）。
 *
 * 失败三档（§5.7）：① 清单校验失败拒换——归调用方（parseEnabledRows 先行）；
 * ② 用户行装载失败 = 行级隔离降级——onBootFailure 记账（boot-failures 件
 * 接线位）+ 其余行照常；③ disposer 回卷失败 = 降级存活（unload 聚合报告）。
 * core: 行装载失败 = fail-loud 抛（已活行 LIFO 回卷后不留半装配）。
 *
 * 时钟（§3.4）：apply 10s / 插件 disposer 回卷 1s——超时按失败处置不悬挂。
 * ctx 面归调用方（createContext 注入——泛型 TCtx；注册动词族/服务目录随
 * conversation/TUI 装配批定形）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';
import type { Jiti, TransformOptions, TransformResult } from 'jiti';

import { BaseError } from '../contracts/index.js';
import type { ApiBlock } from '../contracts/api.js';
import { providerApiFace } from '../llm/index.js';
import type { McpServerAttachFace, McpSpawnFace } from '../../plugins/mcp/index.js';

import { synthesizePluginConfig, type ConfigField } from './config-schema.js';
import { createGateTransform, createTreeBareResolver, prescanPluginOwnGraph } from './import-gate.js';
import type { PluginManifest } from './manifest.js';
import { withoutSessionAnchor } from './session-anchor.js';
import { withTimeout } from './runtime.js';

/** 官方引用形（03 §1.4——宿主函数引用注册表成员；apply 直调零 jiti） */
export interface CorePluginReference {
  /** 官方件名（core: 前缀身份标记） */
  readonly name: string;
  readonly inject?: readonly string[];
  readonly optionalInject?: readonly string[];
  /** 宿主侧默认 config（启用行 config 缺席时用） */
  readonly config?: unknown;
  /**
   * 配置字段声明面（ix-3——03 §1.2 configSchema）：core: 件类型化真身，
   * TS 保证形状；磁盘轨经 parseManifest 深校验同判据（03 §1.4 形状同轨）。
   */
  readonly configSchema?: readonly ConfigField[];
  readonly events?: readonly string[];
  readonly skills?: readonly string[];
  /** 声明式子代理目录清单（03 §6.3——与 skills 同形；core 行声明基 = 宿主包根） */
  readonly agents?: readonly string[];
  /**
   * 清单 api 块（ag 批 DP3——03 §8.4 定形注②）：core: 件官方清单载体（core
   * 件无磁盘 package.json——注册表即单源）。装载门逐行裁决消费（同仓同版本
   * 恒过——min '1.0' 即宿主地板自证「官方也声明」形态；齐备性由 check-api
   * 查 7 扫注册表执法）。可选位 = 测试替身/直测形零负担；16 件官方注册表
   * 全填（查 7 红 = 缺块或断裂）。
   */
  readonly api?: ApiBlock;
  /**
   * 宿主面第三参（2026-09-13 真模型四轮 C 组——03 §2.1 官方件异步续段通道
   * 定形）：core 行独有（磁盘行结构性不传 = 第三方插件无此通道——有意
   * 禁区）。开窗器经本插件 handle 铸（bootPlugins 闭包单源）；core 件 apply
   * 发起的宿主编排异步任务（MCP 发现续段等）完成时点属宿主回调时点，续段
   * 内注册动词经此开窗合法（窗语义与钩子/工具执行期同律——注册链全语义
   * 保留）。缺席 = 无通道（直调形照旧撞窗闸）。
   */
  readonly apply: (ctx: unknown, config?: unknown, host?: CorePluginHostChannel) => Promise<void | (() => void)>;
}

/**
 * 官方件宿主面（core 行 apply 第三参——03 §2.1 装载窗例外第三到达形）。
 * openHostCallback：开本插件回调窗、返回恢复闭包（重入计数形——与钩子
 * handler/工具执行期同一窗真源 hostCallbackDepth）。
 */
export interface CorePluginHostChannel {
  readonly openHostCallback?: () => () => void;
}

/** 计划行公共面（id/config/disabled——自启用行与 core: 注册表合流） */
interface PlanRowBase {
  readonly id: string;
  readonly config?: unknown;
  readonly disabled?: boolean;
}

/** 磁盘插件计划行（用户插件——jiti 装载） */
export interface DiskPluginSpec extends PlanRowBase {
  readonly kind: 'disk';
  /** 12a 清单校验产物（ok:true 面） */
  readonly manifest: PluginManifest;
  /** 装机树内插件目录（entry 解析基 + 门禁树根） */
  readonly pluginDir: string;
  /**
   * 高危面开门授予位（03 §4.6 批 U2 读侧透传——启用行 opens 直通，值域已过
   * 行校验）：消费位 = 装载步构造 ctx 时的开门授予集（grantedOpens）。**只在
   * 磁盘插件计划行**——core: 行读侧已拒 opens（官方件窄面注入不走开门位），
   * PlanRowBase 不设此位即结构性保证。
   */
  readonly opens?: readonly string[];
  /**
   * inject 预收割位（可选）：磁盘插件的 inject 声明在入口模块（装载期才可
   * 求值）——排序位用此预收割面（install 期收割缓存，§5.4 同族）；缺席视
   * 零 inject 排序，模块内 inject 的真实执法在装载步（两段式：排序位尽力、
   * 装载位执法）。
   */
  readonly inject?: readonly string[];
}

/** core: 官方引用形计划行 */
export interface CorePluginSpec extends PlanRowBase {
  readonly kind: 'core';
  readonly reference: CorePluginReference;
}

export type LoaderPlanRow = DiskPluginSpec | CorePluginSpec;

/**
 * 服务袋（ctx.provide/get 的装载侧投影——Kahn 轮次的可用性真源）。
 * provide 可选 owner 位（同主刷新律——04 §6 定形注）：装载器包装层注入
 * 本插件 id（owner 真源 = 装载器非自报），同主重供 = 原位刷新。
 */
export interface ServiceBag {
  get(name: string): unknown | undefined;
  provide(name: string, value: unknown, owner?: string): void;
}

/** jiti 组装面（jitiFactory 注入参数——测试替身据此还原门禁件） */
export interface LoadPluginJitiOptions {
  readonly virtualModules: Readonly<Record<string, unknown>>;
  readonly transform: (opts: TransformOptions) => TransformResult;
}

/** 装载选项（ctx 面与 jiti 面全注入——泛型 TCtx 归调用方定形） */
export interface LoadPluginsOptions<TCtx = unknown> {
  readonly plan: readonly LoaderPlanRow[];
  readonly services: ServiceBag;
  /**
   * 逐插件 ctx 构造（apply 第一参——注册动词族面随装配批充实）。第二参 =
   * 高危面开门授予集（03 §4.6 批 U2——**磁盘行 opens 透传**，core: 行结构性
   * 缺席 = undefined；装配侧据此构造 handle 门检面）。缺省可忽略（不消费
   * 开门制的调用方照旧只取第一参）。
   */
  readonly createContext: (pluginId: string, opens?: readonly string[]) => TCtx;
  /**
   * jiti 虚拟面注入（防双实例直注）。缺省 = 宿主五键 lazy 直注：
   * berry-agent 主键（contracts 公开面）+ typebox 三键 + berry-agent/llm
   * （providerApiFace——eco-1 接线）；berry-agent/sqlite 随 persist SqliteFace
   * 落码批接入（缺席键的 import 落自然解析失败 = fail-closed）。
   */
  readonly virtualFaces?: Readonly<Record<string, unknown>>;
  /** apply 时钟帽（§3.4 钉 10s；测试位可调） */
  readonly applyBudgetMs?: number;
  /** 插件 disposer 回卷帽（§3.4 钉 1s；测试位可调） */
  readonly disposerBudgetMs?: number;
  /**
   * 档②记账接线位（boot-failures 件；缺席 = 不记账）。载荷三参
   * （03 §5.7② obs-a 扩形）：id + version + failure{code, message}——错误
   * 文本不再在装载器 seam 丢弃（修前只递 id/version，错误细节只进 failed 面）。
   */
  readonly onBootFailure?: (id: string, version: string, failure: { code: string; message: string }) => void;
  /**
   * 逐插件行收口回调（finally 语义——成功/失败/零码行皆达）。
   * 装载窗口关窗接线位（03 §2.1）：apply 收口即关窗，此后该插件注册动词仅
   * 回调窗内合法——装配批（12f-2b）以 ctx 面件 handle 表消费本回调。
   */
  readonly onApplySettled?: (pluginId: string) => void;
  /**
   * 逐插件装载起步回调（启动动画供数位——TUI 开机自检式逐行「加载 XXX」）：
   * Kahn 轮内每条可满足行装载（loadRow）前达；三参 = 行 id + 本次序号（从
   * 1 起递增）+ 初始待装行总数（disabled 过滤后——轮次推进不改分母）。只供
   * 呈现，装载器不依赖回执，回调异常不在本层隔离（调用方自裹——
   * onBootFailure/onApplySettled 同 seam 惯例）。缺席 = 零行为变化。
   */
  readonly onPluginStart?: (pluginId: string, index: number, total: number) => void;
  /**
   * 官方件宿主面铸造位（2026-09-13 真模型四轮 C 组——03 §2.1 官方件异步
   * 续段通道）：core 行 apply 第三参由此铸造（按 pluginId 查本插件 handle
   * 铸开窗器）；磁盘行结构性不传。缺席 = core 行也不带宿主面（直调形——
   * 测试替身/诊断形，异步续段注册照旧撞窗闸）。
   */
  readonly coreHostChannel?: (pluginId: string) => CorePluginHostChannel | undefined;
  /** 软依赖缺席 warn 落点（03 §1.3「缺席仅记 warn」；缺席 = 不记）——secret 诊断豁免提示行同落点 */
  readonly warn?: (message: string) => void;
  /**
   * 插件配置 secret 读面（ix-3——03 §1.2 合成序⑤）：装载合成时宿主从凭证盒
   * 直取 plugin:<id> 域 config:<key>；缺席 = secret 恒缺席，required secret
   * 拒载照常（:memory: 诊断形另走 allowMissingRequiredSecret 豁免）。
   */
  readonly getConfigSecret?: (pluginId: string, key: string) => string | undefined;
  /**
   * required-secret 诊断豁免（07 §5 dump-config :memory: 同构纪律——凭证盒
   * 结构性恒空，required secret 缺席降级 warn 提示行装载照走；真实装载形
   * 不传 = 缺席拒载照常）。
   */
  readonly allowMissingRequiredSecret?: boolean;
  /** jiti 工厂注入位（测试替身；缺省 = 真门禁真虚拟面 jiti） */
  readonly jitiFactory?: (pluginDir: string, opts: LoadPluginJitiOptions) => Jiti;
  /**
   * server 形插件逐位 spawn 面铸造位（03 §10.1 R2——grants 交集维 confine）：
   * 装载序把回执面注入 core:mcp 桥受理位（按 row id 查该插件 grants 装载账
   * 交集铸 confine 策略——writableRoots = 交集、mode/workspaceRoot = fence）。
   * 缺席 = 桥装配态缺省 spawn 面（core:mcp 装配 confine 档位维——R1 面）。
   * 试件行（--plugin-file）以 row id 查账同律。
   */
  readonly serverSpawnFace?: (pluginId: string) => McpSpawnFace | undefined;
  /**
   * 受门档 node: 内建生效集取值器（R3——03 §3.3 道②分级 / §4.2 第二维）：
   * 装载序按 row id 取「清单声明 ∩ opens 开门」两方交集快照铸 import 门禁
   * 受门档 Set（试件行 = 动作即授予——声明全量；放行档纯计算闭集在门禁核
   * 短路、不经本位）。缺席 = 分级腿未接线（诊断/替身形——道②历史行为全
   * 放行；生产装配根恒注入，非执法豁免口）。
   */
  readonly gatedNodeBuiltinsOf?: (pluginId: string) => readonly string[];
}

/**
 * 激活行（skillDirs/agentDirs 随行——mount 即收集的装载侧面，03 §6.1/§6.3）：
 * 声明是相对包根的目录路径（磁盘行 manifest / core 行 reference 同形），装载位
 * 在此解析为绝对路径并过包根包含执法——磁盘行基 = pluginDir（装机树内插件
 * 目录）、core 行基 = 宿主包根（本模块包根上探——与 skills 件
 * resolveFactorySkillsDir 同法双形态同构）。消费位：skills = 装配根补注册
 * 编舞（06 §11.4 位 4）；agents = 装配根滤行（agentDirs > 0）投影喂
 * core:subagent 插件层物化（子代理消费腿批 ⑥-3 兑现——eco-1 收集先行的
 * 降档消费腿已收口）。
 */
export interface ActivatedPlugin {
  readonly id: string;
  readonly skillDirs: readonly string[];
  readonly agentDirs: readonly string[];
  /**
   * 展示名（R48——manifest `label`；core 行取 name；缺席回落 id）：
   * `@` 统一提及弹层插件条目显示名供数。
   */
  readonly label?: string;
  /** MCP 服务器声明计数（R48——server 形插件 1、其余 0）：能力摘要「N MCP」供数 */
  readonly mcpServers?: number;
}

/**
 * 声明载荷目录解析 + 包根包含执法（生态启动批 eco-1——pi 反面实证：pi-lens
 * 声明 `"skills": ["../../skills"]` 裸 resolve 逃逸包根仍被装载）。resolve
 * 归一后须等于基或以 `<base>/` 开头（同 isWithinRoots 谓词形——port.ts/
 * skills manage 同律）；违例抛 PLUGIN_SHAPE_INVALID（磁盘行折失败行隔离降级）。
 */
function resolveDeclaredDirs(dirs: readonly string[] | undefined, base: string, pluginId: string): readonly string[] {
  return (dirs ?? []).map((dir) => {
    const abs = resolve(base, dir);
    if (abs !== base && !abs.startsWith(base + sep)) {
      throw new BaseError(
        'PLUGIN_SHAPE_INVALID',
        `声明目录越出插件包根（插件 ${pluginId}：${dir} 解析为 ${abs}、包根为 ${base}——须为包根内的相对路径）`,
      );
    }
    return abs;
  });
}

/**
 * core: 行声明基（宿主包根）——逐级上探至含 package.json 的目录定根
 * 〔2026-10-17 ④试点件迁移落码批：tsconfig.build rootDir 仓根化后产物布局
 * dist/src/host/**，旧「上推两级」算术位在产物形上推到 dist/（非包根）失效，
 * 改形态无关的包根上探；src 形二级/产物形三级皆中——与 skills 件
 * resolveFactorySkillsDir 同法双形态同构。上探至文件系统根未中（异常嵌装
 * 位形）回退上推两级（历史算术位兜底）〕。导出面 = 宿主包根单源：main
 * readVersion / plugins-cmd+assembly readHostApiVersion 三读位同源消费
 * （host 件内同目录——各文件自算与经此同值，单源防三处算术位漂移）。
 */
export function climbToPackageRoot(fromDir: string): string {
  let dir = fromDir;
  for (;;) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return resolve(fromDir, '..', '..');
    dir = parent;
  }
}
export const hostPackageRoot = climbToPackageRoot(dirname(fileURLToPath(import.meta.url)));

/** 失败行（码身份 + 报文——启动横幅/boot-failures 的载荷） */
export interface FailedPlugin {
  readonly id: string;
  readonly code: string;
  readonly message: string;
}

/** 装载报告（档②聚合面 + unload 回卷柄〔档③降级存活〕） */
export interface LoadReport {
  readonly activated: readonly ActivatedPlugin[];
  readonly failed: readonly FailedPlugin[];
  readonly skipped: readonly { id: string; reason: string }[];
  /** LIFO 回卷全部已活行（幂等；单 disposer 帽 1s；失败聚合不炸——档③） */
  readonly unload: () => Promise<{
    disposed: readonly string[];
    failed: readonly { id: string; error: unknown }[];
  }>;
}

/** core: 行 fail-loud 抛形（已活行已 LIFO 回卷——不留半装配） */
export class CorePluginBootError extends BaseError {
  constructor(
    readonly failure: FailedPlugin,
    options?: { cause?: unknown },
  ) {
    super(failure.code, `core: 官方插件挂载失败拒启（${failure.id}）：${failure.message}`, options);
  }
}

/** 磁盘模块装载产物（入口 named exports——§1.3 契约形） */
interface PluginModule {
  readonly default: unknown;
  readonly inject?: readonly string[];
  readonly optionalInject?: readonly string[];
  readonly events?: readonly string[];
}

/**
 * 装载管线主入口（async——jiti ESM 求值 + 虚拟面 lazy 直注）。
 */
export async function loadPlugins<TCtx = unknown>(options: LoadPluginsOptions<TCtx>): Promise<LoadReport> {
  const applyBudgetMs = options.applyBudgetMs ?? 10_000;
  const disposerBudgetMs = options.disposerBudgetMs ?? 1_000;
  const virtualFaces = options.virtualFaces ?? (await loadDefaultVirtualFaces());
  const activated: ActivatedPlugin[] = [];
  const failed: FailedPlugin[] = [];
  const skipped: { id: string; reason: string }[] = [];
  // 回卷栈：依激活序入栈——unload LIFO 全序（§5.7 档③）
  const disposeStack: Array<{ id: string; fn: () => void | Promise<void> }> = [];
  let unloaded = false;

  const pending: LoaderPlanRow[] = [];
  for (const row of options.plan) {
    if (row.disabled) skipped.push({ id: row.id, reason: 'disabled（启用行禁用位）' });
    else pending.push(row);
  }
  // 动画供数刻度（onPluginStart 供数）：total = 初始待装行数（disabled 行不
  // 进动画）；startedCount 随装载序递增——Kahn 轮次推进不改分母
  const totalToLoad = pending.length;
  let startedCount = 0;

  // Kahn 轮次：每轮取首条 inject 可满足行装载（apply 落新服务解锁后续轮）
  while (pending.length > 0) {
    const index = pending.findIndex((row) => injectOf(row).every((name) => options.services.get(name) !== undefined));
    if (index === -1) break; // 不动点——余行 inject 不可达
    const [row] = pending.splice(index, 1) as [LoaderPlanRow];
    // 装载前达（动画序 = 装载序）；异常不隔离——调用方自裹（seam 惯例）
    options.onPluginStart?.(row.id, ++startedCount, totalToLoad);
    try {
      await loadRow(row, { options, virtualFaces, applyBudgetMs, disposeStack, activated });
    } catch (err) {
      const failure = toFailure(row.id, err);
      if (row.kind === 'core') {
        // core: fail-loud 拒启——已活行 LIFO 回卷后抛（不留半装配）
        await rollback(disposeStack, disposerBudgetMs);
        throw new CorePluginBootError(failure, { cause: err });
      }
      failed.push(failure); // 用户行隔离降级——其余行照常（档②）
      options.onBootFailure?.(row.id, row.manifest?.version ?? '', failure);
    }
  }
  // 不动点余行：inject 不可达（含环——环成员互等永不满足）
  for (const row of pending.splice(0)) {
    const missing = injectOf(row).filter((name) => options.services.get(name) === undefined);
    const failure: FailedPlugin = {
      id: row.id,
      code: 'PLUGIN_INJECT_UNRESOLVED',
      message: `硬依赖服务不可达：${missing.length > 0 ? missing.join('、') : '（环依赖）'}`,
    };
    if (row.kind === 'core') {
      await rollback(disposeStack, disposerBudgetMs);
      throw new CorePluginBootError(failure);
    }
    failed.push(failure);
    options.onBootFailure?.(row.id, row.manifest.version ?? '', failure);
  }

  return {
    activated,
    failed,
    skipped,
    unload: async () => {
      if (unloaded) return { disposed: [], failed: [] }; // 幂等
      unloaded = true;
      const disposed: string[] = [];
      const unloadFailed: { id: string; error: unknown }[] = [];
      while (disposeStack.length > 0) {
        const item = disposeStack.pop() as { id: string; fn: () => void | Promise<void> };
        try {
          await withTimeout(Promise.resolve(item.fn()), disposerBudgetMs, `disposer ${item.id}`);
          disposed.push(item.id);
        } catch (err) {
          // 档③降级存活——聚合报告不炸
          unloadFailed.push({ id: item.id, error: err });
        }
      }
      return { disposed, failed: unloadFailed };
    },
  };
}

/** 单行装载（行内失败上抛——由调用侧分档处置） */
async function loadRow<TCtx>(
  row: LoaderPlanRow,
  state: {
    options: LoadPluginsOptions<TCtx>;
    virtualFaces: Readonly<Record<string, unknown>>;
    applyBudgetMs: number;
    disposeStack: Array<{ id: string; fn: () => void | Promise<void> }>;
    activated: ActivatedPlugin[];
  },
): Promise<void> {
  const { options, applyBudgetMs } = state;
  try {
    // server 形分支（03 §10.1 R2 装载位）——置于 ctx 装配之先：零 ctx 注入即
    // 能力子集（无钩子/渲染/UI/ctx 注册动词面——「只供工具」）的结构性执法；
    // 零 jiti、零 apply、零 config 合成（入口不求值——不可信代码作者的强隔离
    // 分发正道）。装载 = server 声明块铸为服务器描述符交 core:mcp 桥受理，
    // spawn/连接/发现/注册/降级全复用桥内 §10.1 既有管道（本装载器零独立
    // spawn 路径）。
    if (row.kind === 'disk' && row.manifest.entryPlan.kind === 'server-declared') {
      // 受理面结构性校验：'mcp' 服务经 injectOf 结构性桥依赖在此轮已可达；
      // 此处再验 attachServer 位形（防非 core:mcp 桥占名）——面缺席/形坏 =
      // 行级装载失败 PLUGIN_INJECT_UNRESOLVED（core:mcp 禁用或 spawn 主闸红
      // 时 server 形行随之隔离降级，不静默丢）
      const attach = options.services.get('mcp') as McpServerAttachFace | undefined;
      if (attach === undefined || typeof attach.attachServer !== 'function') {
        throw new BaseError(
          'PLUGIN_INJECT_UNRESOLVED',
          `core:mcp 桥受理面不可达（插件 ${row.id}）——server 形装载位经本桥受理，桥缺席（core:mcp 禁用或 spawn 主闸红）即不可装载`,
        );
      }
      // server 位 = manifest 声明 id：复合名 <server>__<tool> 天然归因（一插件
      // 一服务器），词法已在清单校验闸整串过 [A-Za-z0-9-]+。试件行 row id
      // 含 '_'（_quick_test 保留字）不合服务器键词法，故恒用 manifest.id——
      // 两 id 装机形恒同值，试件形以声明 id 入桥。spawn 面按 row id 查 grants
      // 账（R2 confine 数据源——铸造位在装配根 serverSpawnFace）。
      attach.attachServer(row.manifest.id, row.manifest.entryPlan.server, options.serverSpawnFace?.(row.id));
      // 声明载荷恒空（清单互斥闸已拒 server+skills/agents 混载）——激活行
      // 记账身份与 R48 能力摘要（label / mcpServers=1）；审计词由装配根落笔
      state.activated.push({
        id: row.id,
        skillDirs: [],
        agentDirs: [],
        ...(row.manifest.label !== row.id ? { label: row.manifest.label } : {}),
        mcpServers: 1,
      });
      return;
    }
    // 开门授予集只随磁盘行透传（core: 行无 opens 位——读侧已拒，结构性保证）
    const ctx = options.createContext(row.id, row.kind === 'disk' ? row.opens : undefined);
    // 装载位配置合成（ix-3——03 §1.2 合成序）：configSchema 缺席 = 行为零变化
    // （原值直传零校验——双轨同判）；在场 = 行 config 整值覆盖宿主默认 → 字段级
    // 校验 → default 兜底 → secret 凭证直取 → 未声明键透传。磁盘轨宿主默认
    // 回落 = 清单 config 键（schema/值分键后值单源；旧「config 当 typebox
    // schema 消费」路径已拆）；core 轨 = 引用形 config 位（既有回落不变）。
    const defaultConfig = row.kind === 'core' ? row.reference.config : row.manifest.config;
    const config = synthesizePluginConfig({
      pluginId: row.id,
      ...(row.kind === 'core'
        ? row.reference.configSchema !== undefined && { fields: row.reference.configSchema }
        : row.manifest.configSchema !== undefined && { fields: row.manifest.configSchema }),
      ...(row.config !== undefined && { rowConfig: row.config }),
      ...(defaultConfig !== undefined && { defaultConfig }),
      ...(options.getConfigSecret !== undefined && {
        getSecret: (key: string) => options.getConfigSecret?.(row.id, key),
      }),
      ...(options.allowMissingRequiredSecret === true && { allowMissingRequiredSecret: true }),
      ...(options.warn !== undefined && { warn: options.warn }),
    });

    if (row.kind === 'core') {
      // §1.4 直调轨：零 jiti 零门禁；其余契约（时钟/回卷）与磁盘插件同轨
      warnMissingOptional(row.id, row.reference.optionalInject, state);
      await invokeApply(
        row.id,
        row.reference.apply,
        ctx,
        config,
        applyBudgetMs,
        state.disposeStack,
        // 官方件宿主面（core 行独有——03 §2.1 官方件异步续段通道；缺席位
        // undefined = 直调形）
        state.options.coreHostChannel?.(row.id),
      );
      // core 行声明基 = 宿主包根（06 §11.6 位 6 注记：core: 件出厂内容经位 4
      // 声明即达——官方件技能/agents 从属资源与磁盘件同形同律）
      state.activated.push({
        id: row.id,
        skillDirs: resolveDeclaredDirs(row.reference.skills, hostPackageRoot, row.id),
        agentDirs: resolveDeclaredDirs(row.reference.agents, hostPackageRoot, row.id),
      });
      return;
    }

    // 磁盘轨：行 config 形状执法已随 typebox 旧路径拆除（ix-3——行 config
    // 须对象在 readEnabledRows 行校验层；字段级校验/secret 明文拒在上方
    // 合成步统一执法——configSchema 缺席时零变化原值直传）

    // 纯声明包（entryPlan 三态之一）：零码装载——声明载荷清单随行激活（相对
    // pluginDir 解析 + 包根包含执法；skills/agents 任一缺席 = 该清单空数组）
    if (row.manifest.entryPlan.kind === 'declared-payload') {
      // 纯声明包（entryPlan 三态之一）：零码装载——声明载荷清单随行激活
      state.activated.push({
        id: row.id,
        skillDirs: resolveDeclaredDirs(row.manifest.skills, row.pluginDir, row.id),
        agentDirs: resolveDeclaredDirs(row.manifest.agents, row.pluginDir, row.id),
        ...(row.manifest.label !== row.id ? { label: row.manifest.label } : {}),
      });
      return;
    }

    const module = await loadDiskModule(
      row,
      state.options.jitiFactory,
      state.virtualFaces,
      state.options.gatedNodeBuiltinsOf,
    );
    const apply = module.default;
    if (typeof apply !== 'function') {
      throw new BaseError('PLUGIN_SHAPE_INVALID', `入口 default export 缺席或非函数（插件 ${row.id}）`);
    }
    // 模块内 inject 执法（装载位——两段式的执法腿）：硬依赖缺席拒启
    const missing = (module.inject ?? []).filter((name) => options.services.get(name) === undefined);
    if (missing.length > 0) {
      throw new BaseError('PLUGIN_INJECT_UNRESOLVED', `硬依赖服务不可达（模块声明）：${missing.join('、')}`);
    }
    warnMissingOptional(row.id, module.optionalInject, state);
    await invokeApply(
      row.id,
      apply as (ctx: unknown, config?: unknown) => Promise<void | (() => void)>,
      ctx,
      config,
      applyBudgetMs,
      state.disposeStack,
    );
    state.activated.push({
      id: row.id,
      skillDirs: resolveDeclaredDirs(row.manifest.skills, row.pluginDir, row.id),
      agentDirs: resolveDeclaredDirs(row.manifest.agents, row.pluginDir, row.id),
      ...(row.manifest.label !== row.id ? { label: row.manifest.label } : {}),
    });
  } finally {
    // 行收口即关窗（finally 语义——成功/失败/零码行皆达；03 §2.1 装载窗口）
    options.onApplySettled?.(row.id);
  }
}

/**
 * 软依赖缺席 warn（03 §1.3「缺席仅记 warn、注入值 undefined」——诚实降级
 * 不拒启）。逐名点名：present 名不记、全 present 不记、warn 落点缺席不记。
 */
function warnMissingOptional(
  pluginId: string,
  names: readonly string[] | undefined,
  state: { options: LoadPluginsOptions<unknown> },
): void {
  if (names === undefined || names.length === 0 || state.options.warn === undefined) return;
  const missing = names.filter((name) => state.options.services.get(name) === undefined);
  if (missing.length > 0) {
    state.options.warn(`插件 ${pluginId} 软依赖缺席（注入值 undefined——诚实降级）：${missing.join('、')}`);
  }
}

/** 磁盘模块装载（jiti 轨——入口解析三态的文件级落点） */
async function loadDiskModule(
  row: DiskPluginSpec,
  jitiFactory: LoadPluginsOptions['jitiFactory'],
  virtualFaces: Readonly<Record<string, unknown>>,
  gatedNodeBuiltinsOf: LoadPluginsOptions['gatedNodeBuiltinsOf'],
): Promise<PluginModule> {
  const faces = { ...virtualFaces }; // 面快照（本插件 jiti 实例的直注集）
  // 受门档生效集快照（R3——缺席 = 分级腿未接线，道②静默；空集 = 受门档全拒）
  const gatedNodeBuiltins = gatedNodeBuiltinsOf?.(row.id);
  // 裸说明符树内解析位（道③自带 node_modules——缺此位裸说明符恒 fail-closed 拒）
  const resolveBare = createTreeBareResolver(row.pluginDir);
  // 门禁上下文单源：transform 腿与前置源扫腿共用（两腿同一裁决核——03 §3.3 勘正）
  const gateContext = {
    resolveBare,
    ...(gatedNodeBuiltins !== undefined ? { gatedNodeBuiltins: new Set(gatedNodeBuiltins) } : {}),
  };
  const entryId =
    row.manifest.entryPlan.kind === 'entry-file'
      ? join(row.pluginDir, row.manifest.entryPlan.entry)
      : join(row.pluginDir, resolvePkgMain(row.pluginDir));
  // 前置源扫腿（2026-10-18 勘正）：jiti 对原生 ESM 求值路径（type:module 入口）
  // 零调 transform——本腿在 jiti 求值前从入口扫插件自有码图，越界即拒（同核
  // 同码同律；转译路径文件 transform 腿照扫，双扫幂等）
  const prescan = prescanPluginOwnGraph({
    pluginId: row.id,
    pluginDir: row.pluginDir,
    entryPath: entryId,
    ...gateContext,
  });
  if (prescan !== true) throw prescan; // BaseError 直抛——行级隔离 catch 位按码受理（mapJitiError 透传 BaseError 同形）
  const opts: LoadPluginJitiOptions = {
    virtualModules: faces,
    transform: createGateTransform({ pluginId: row.id, pluginDir: row.pluginDir, ...gateContext }),
  };
  const jiti =
    jitiFactory?.(row.pluginDir, opts) ??
    createJiti(join(row.pluginDir, 'package.json'), {
      virtualModules: faces,
      transform: opts.transform,
      interopDefault: true,
      // 陈旧模块复用防线（03 §3.3 执法腿批注 2026-10-19 挖掘 68 轮件 H）：
      // moduleCache:true 借道 Node require.cache（进程级、跨 jiti 实例共享）——
      // 本装载器每行新建 jiti 实例也挡不住进程级命中，in-process upgrade 同径
      // 换树（update 后同 installPath 落新树）+ requestReload 链下重载命中旧代
      // 缓存：词表账本记旧码、旧码续跑、升级静默 no-op 直至进程重启——「重载
      // 即生效」承诺破（local 直引同律）。false 与 fsCache:false 同「缓存命中
      // 即穿门/穿新」防线族：转译/CJS 腿每次求值即弃 require.cache 复用（同次
      // 求值图内单例与 node_modules 依赖单例不受影响——链内局部缓存去重、原生
      // 腿走 require/ESM loader 缓存）。残差注记：type:module 原生 ESM 腿走
      // Node ESM loader 缓存（URL 键、进程级），该 flag 不破——完整收口需装载
      // 代时间戳击穿后缀，挂账随真实换代案例再裁
      moduleCache: false,
      fsCache: false, // 门禁身份不入缓存键——缓存命中即跳过 transform 穿门（03 §3.3 勘正）
    });
  let namespace: Record<string, unknown>;
  try {
    namespace = (await jiti.import(entryId)) as Record<string, unknown>;
  } catch (err) {
    throw mapJitiError(row.id, err);
  }
  return {
    default: namespace.default,
    inject: asStringArray(namespace.inject, row.id, 'inject'),
    optionalInject: asStringArray(namespace.optionalInject, row.id, 'optionalInject'),
    events: asStringArray(namespace.events, row.id, 'events'),
  };
}

/**
 * 缺省虚拟面五键（宿主模块对象直注——防双实例）。
 *
 * typebox 三键 = 宿主进程同一份（插件经虚拟键拿到的 Type/Value/Compile 与
 * 宿主共用模块实例——Kind 符号失配结构性不可能）；berry-agent 主键 =
 * contracts 公开面；berry-agent/llm 键 = llm/provider-face 的 providerApiFace
 * （生态启动批 eco-1 接线——face 件/API 注册表/surface 三处早已在册而装载
 * 注入缺席，provider 插件装载必炸于模块解析的三读分叉收口）。
 * `berry-agent/sqlite` 键仍随 persist SqliteFace 落码批接入（无真身不进表）。
 *
 * export（装机面落码批 #10——install 收割腿与装载器同源共用：虚拟面单源，
 * 不散拷）。
 */
export async function loadDefaultVirtualFaces(): Promise<Record<string, unknown>> {
  const [contracts, typebox, typeboxValue, typeboxCompile] = await Promise.all([
    import('../contracts/index.js'),
    import('typebox'),
    import('typebox/value'),
    import('typebox/compile'),
  ]);
  return {
    'berry-agent': contracts,
    typebox,
    'typebox/value': typeboxValue,
    'typebox/compile': typeboxCompile,
    // 顶层导出形直注（非命名空间整包）——与 surface.json 收割的 4 符号面同源
    'berry-agent/llm': providerApiFace,
  };
}

/** jiti 错误映射（四码分流：门禁拒两码 / 入口不可达 / 装载失败） */
function mapJitiError(pluginId: string, err: unknown): BaseError {
  const message = err instanceof Error ? err.message : String(err);
  // 门禁拒两码原样透传（三道白名单越界 + 受门档内建未授——R3 分码分归因：
  // 码身份即归因面，泛化装载失败码会抹掉分码语义）
  if (
    err instanceof BaseError &&
    (err.code === 'PLUGIN_IMPORT_FORBIDDEN' || err.code === 'PLUGIN_NODE_BUILTIN_FORBIDDEN')
  ) {
    return err;
  }
  if (message.includes('PLUGIN_IMPORT_FORBIDDEN')) {
    // 兜底腿毒丸（裸 Error 码前缀形——毒丸经 jiti eval 不得 import 宿主面）
    return new BaseError('PLUGIN_IMPORT_FORBIDDEN', `[${pluginId}] ${message}`, { cause: err });
  }
  if (message.includes('Cannot find module') || (err as { code?: string }).code === 'MODULE_NOT_FOUND') {
    return new BaseError('PLUGIN_ENTRY_UNRESOLVED', `入口模块解析失败（插件 ${pluginId}）：${message}`, {
      cause: err,
    });
  }
  return new BaseError('PLUGIN_LOAD_FAILED', `jiti 挂载失败（插件 ${pluginId}）：${message}`, { cause: err });
}

/** apply 三态包装：时钟帽 + disposer 收栈 + 错误归一 PLUGIN_APPLY_FAILED */
async function invokeApply(
  id: string,
  apply: (ctx: unknown, config?: unknown, host?: CorePluginHostChannel) => Promise<void | (() => void)>,
  ctx: unknown,
  config: unknown,
  applyBudgetMs: number,
  disposeStack: Array<{ id: string; fn: () => void | Promise<void> }>,
  host?: CorePluginHostChannel, // 官方件宿主面（core 行独有——缺席 = 直调形）
): Promise<void> {
  let returned: unknown;
  try {
    // 时钟帽包裹（返回值经闭包捕获——withTimeout 面 Promise<void>）+
    // 装载期语境遮蔽（ix-2——07 §4.3 档位 2 两处遮蔽之二）：apply 即使处
    // 命令异步链内（/reload、/plugins install 等命令触发的装载流）亦按无锚
    // 判——装载期结构性无自动锚（apply 内 ctx.ui 阻塞三件拒、单向原语
    // no-op warn）。ALS.exit 语境跟随 async：apply 全执行段均在遮蔽内。
    await withTimeout(
      withoutSessionAnchor(() =>
        Promise.resolve(apply(ctx, config, host)).then((r) => {
          returned = r;
        }),
      ),
      applyBudgetMs,
      `apply ${id}`,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new BaseError('PLUGIN_APPLY_FAILED', `apply 抛错/超时（插件 ${id}，上限 ${applyBudgetMs}ms）：${message}`, {
      cause: err,
    });
  }
  if (typeof returned === 'function') {
    disposeStack.push({ id, fn: returned as () => void | Promise<void> }); // 激活序入栈——unload LIFO
  }
}

/**
 * 包主入口解析（default-export 态：package.json main；缺省 index.js）。
 * export（装机面落码批 #10——install 收割腿与装载器同源共用：入口解析序
 * 单源，不散拷）。
 */
export function resolvePkgMain(pluginDir: string): string {
  try {
    const pkg = JSON.parse(readFileSync(join(pluginDir, 'package.json'), 'utf8')) as { main?: string };
    return pkg.main !== undefined && pkg.main.length > 0 ? pkg.main : 'index.js';
  } catch {
    return 'index.js'; // package.json 不可读——入口解析交给 jiti 失败红（ENTRY_UNRESOLVED）
  }
}

/** named export 字符串数组形执法（坏形 = 形状违例） */
function asStringArray(value: unknown, id: string, field: string): readonly string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
    throw new BaseError('PLUGIN_SHAPE_INVALID', `入口 named export ${field} 须字符串数组（插件 ${id}）`);
  }
  return value as readonly string[];
}

/** 行 inject 面（排序位）：core: 注册表声明 / 磁盘行预收割位（两段式——装载位另执法） */
function injectOf(row: LoaderPlanRow): readonly string[] {
  if (row.kind === 'core') return row.reference.inject ?? [];
  // server 形结构性桥依赖（03 §10.1 R2）：装载受理位在 core:mcp 服务面——
  // inject 恒 ['mcp']（磁盘行 manifest.inject 载荷不适用：零入口不求值，
  // 无 named exports inject 可言）。core:mcp 禁用/spawn 主闸红 → 'mcp' 服务
  // 缺席 → 本行 PLUGIN_INJECT_UNRESOLVED 行级隔离
  if (row.manifest.entryPlan.kind === 'server-declared') return ['mcp'];
  return row.inject ?? [];
}

/** 不动点回卷（core: fail-loud 前置清场——已活行 LIFO） */
async function rollback(
  disposeStack: Array<{ id: string; fn: () => void | Promise<void> }>,
  disposerBudgetMs: number,
): Promise<void> {
  while (disposeStack.length > 0) {
    const item = disposeStack.pop() as { id: string; fn: () => void | Promise<void> };
    try {
      await withTimeout(Promise.resolve(item.fn()), disposerBudgetMs, `disposer ${item.id}`);
    } catch {
      // 清场路径静默——主错误（拒启因由）才是呈报面
    }
  }
}

/** 失败归一（BaseError 直取码身份；裸错误归 PLUGIN_LOAD_FAILED 位） */
function toFailure(id: string, err: unknown): FailedPlugin {
  if (err instanceof BaseError) return { id, code: err.code, message: err.message };
  return { id, code: 'PLUGIN_LOAD_FAILED', message: err instanceof Error ? err.message : String(err) };
}
