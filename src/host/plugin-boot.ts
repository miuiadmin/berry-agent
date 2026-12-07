/**
 * host/plugin-boot — 插件装载装配序（03 §5.3/§5.4/§5.7/§2.4 生命周期组；批 12f-2b）。
 *
 * 职责链（11 步序——读侧三源 → 合成 → 装载 → 收口）：
 *  ① enabled.yaml 读侧（§5.3）：缺席 = 全 core: 内置态（首启零文件零负担）；
 *     损坏 = **fail-loud 拒启给修复指引**（yaml 解析错/行校验败 → PLUGIN_ROW_INVALID
 *     抛——与装机账本 warn 降级分立两律）；memory 形无数据目录同缺席语义。
 *  ② core: 内置全启 + 用户行覆盖（§5.3）：core 注册表成员全进计划；用户行
 *     core: 同名行字段级后写胜出（config/disabled——config 整值替换非合并）。
 *  ③ 装机账本读侧（§5.4）：损坏 = warn 点名 + 空账本降级（不 brick）；
 *     条目 `installPath` 解析磁盘行装机目录（绝对直用/相对 join 数据目录）。
 *  ④ 磁盘行合成（§5.4 boot 读侧消费）：package.json 过清单校验
 *     （parseManifest official:false）成装载计划行；账本缺席/目录不可读/
 *     清单坏形 = 行级隔离降级（§5.7 档②——失败面 + boot-failures 记账）。
 *  ⑤ 钩子词汇预注册（§2.4 主表 41 词镜像——已注册词过滤幂等；与 open 域
 *     工具词集无交叠，共存安全）。
 *  ⑥ ServiceBag 接共享根作用域（§2.2 provide 表行——跨插件可见面；get 走
 *     tryGet——Kahn 轮次可用性判定；'secrets' fork 级席位以标记位应答，c-3）。
 *  ⑦ 逐插件 ctx 装配（12f-2a 件）：per-plugin fork（effect 回卷隔离）+
 *     createPluginContext + secrets 面自域绑定（c-3——03 §2.2 第十面，
 *     core:credentials 席在场且 store 注入时 fork.provide）+ sessions-
 *     control（e4-3）/compaction（U4-3）/sessions（ag 批 cs-D2——03 §4.5
 *     受理面）三席位 fork 绑定 + 'jobs' 面
 *     fork 绑定（五役 d3-1——registerKind 携本插件 id 入 kind 归属记录）；
 *     onApplySettled → closeWindow（行收口即关窗）。
 *  ⑧ loadPlugins 接线：onBootFailure → recordBootFailure 记账、activated →
 *     clearBootFailure 清名（横幅只报仍坏行）；memory 形诊断面整跳。
 *  ⑨ closer 'plugin-unload'：report.unload()（apply disposer LIFO）后 fork
 *     作用域逆序 dispose（ctx.effect 回卷）——注册序在 conversation 栈之后 =
 *     插件卸载晚于对话栈拆解（drain 序即注册序）；Job 归属围栏收口腿（Job
 *     消费面批桥二）夹在两序间——activated 逐插件 closeOwner（04 §10 定形）。
 *  ⑩ --no-plugins 短路（07 §六/§5.7）：装载面整跳——core: 与用户行都不装，
 *     空报告/零计数/不注册 closer/不发生命周期事件；注册表仍交空形（消费面稳定）。
 *  ⑪ 生命周期事件（§2.4 生命周期组）：装载收口**批量补发**（report 迭代发
 *     plugin/activated·failed·skipped + composition/reloaded 三清单载荷）——
 *     逐行时点发射位装载器仍未开（/reload 批已飞未启——2026-09-13 勘正，
 *     维持收口批量补发形态）；合成失败行并入 failed 面。
 *  ⑫ grants 装载深校验+交集入账（05 §1.1 行 80——2026-10-16 硬伤处置第三批·
 *     ①段一，销 12a 欠账；R3 扩第二维 nodeBuiltins）：合成序对 writableRoots
 *     四拒（../段/绝对/空串/Windows 形——装机态行级隔离、试件态 fail-loud）+
 *     nodeBuiltins 三拒（非 node: 词形/不在册/重复——同两态）；装载收口对获
 *     装载磁盘行选锚（03 §4.2 双锚）求交（canonical 化 + 数据目录 carve-out
 *     恒优先 + fence 根 containment）成账 + nodeBuiltins 两方交集（声明 ∩
 *     opens 开门，试件行动作即授予——零 fence 参与）成账——audit 面在场 diff
 *     幂等落 plugin/grants（diff 键三元组 anchor+roots+nodeBuiltins；拒载行
 *     零审计、试件行零落盘）；handle.grantsOf 供段二执法/沙箱立题数据源单源。
 *     grantsFence 缺席 = fence 输入依赖腿静默（记账/段二执法/spawn confine
 *     ——诚实缺席律）；R3 门禁生效集无条件计算注入（两输入结构性恒在场）。
 *
 * 消费腿实况（2026-09-11 勘正——原「挂账」注记所指批次均已飞）：boot 级
 * 工具注册表经 assembly bootTools 取值器并入会话工具面（conversation-stack）；
 * promptSections 经 assembly pluginSections 取值器由 driver systemPrompt 装配位消费。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';

import { BaseError } from '../contracts/index.js';
import type { HostFace, ProgrammaticSubagentDef } from '../contracts/index.js';
// internal 桶机制符号深导（02 §4.3 #2 深挖面册首条——API 治理批 2 分桶：
// 机制符号非插件 API 不进公开根，内核消费全深导 contracts/api.js）
import { adjudicateApiGate, materializeHostFace } from '../contracts/api.js';
import { EventDispatch } from '../context/index.js';
import type { Disposer, Scope } from '../context/index.js';
import { createToolRegistry } from '../tools/index.js';
import type { ToolRegistry } from '../tools/index.js';
import type { LlmRuntime } from '../llm/index.js';
import { createEnvRefResolver, createSecretsFace, pluginNamespace } from '../../plugins/credentials/index.js';
import type { SecretsFaceOptions } from '../../plugins/credentials/index.js';
import type { OAuthFlowRegistry } from '../../plugins/credentials/index.js';
// 跨会话操控受理器（e4-3——sessions-control fork 绑定；host→conversation 边在册）
import { bindControlForPlugin, SESSIONS_CONTROL_SERVICE } from '../conversation/index.js';
import type { SessionsControlFace, SessionStartInput } from '../conversation/index.js';
// sessions 受理面 fork 绑定（ag 批 cs-D2——03 §4.5 定形注：共享根 provision 形态废止）
import { bindSessionsForPlugin } from './sessions-face.js';
import type { SessionsFace } from './sessions-face.js';
import { createProjectSectionBuilder } from './project-instructions.js';
// 压缩席位容器（U4-3——compaction fork 绑定；host→compaction 边在册）
import type { CompactionSlotsHandle } from '../compaction/index.js';
import { SDK_ROUTES_SERVICE } from '../../plugins/sdk/index.js';
import type { PluginRouteRegistry } from '../../plugins/sdk/index.js';
// 审计流面 + 装载史世代面类型（U3 批 U3-5 / 装载史批 h-3——05 §9 两宿主域表
// 载体真身；host→persist 边在册）
import type { AuditFace, LoadHistoryFace } from '../persist/index.js';
// canonical/求交单源（safety 公开面——①段一 grants 装载账：锚定解析 canonical
// 化 + fence 根推导 + containment 三面同源；①段二调用级执法 live 侧取值器
// 同源 createRootsProvider；host→safety 边在册）
import { canonicalPath, createRootsProvider, deriveWritableRoots, isInsideRoot } from '../safety/index.js';
import type { SandboxMode, SandboxPolicy, SandboxService } from '../safety/index.js';
// R2 server 形插件位 spawn 面装配（03 §10.1 R2——confine 产物喂 exec 管道真身）
import type { SpawnPipeline } from '../../plugins/exec/index.js';
import type { McpSpawnFace } from '../../plugins/mcp/index.js';
// Job 收口窄面类型（Job 消费面批桥二——插件卸载归属围栏收口；host→subagent 边在册）
// + jobs 窄面（JobsPluginFace——2026-09-15 ④ 笔 fork 绑面自报位除名后的插件可见形状）
import type { JobRegistry, JobsPluginFace } from '../../plugins/subagent/index.js';
// 'jobs' 服务词汇名（五役 d3-1 谱系执法腿——fork 绑定 provide 的键位）
import { JOBS_SERVICE_NAME } from '../../plugins/subagent/index.js';
// 程序化子代理物化消费腿（遗漏审计批 G——注册即派生）：物化真身 + toolDeps
// 类型（与 core:subagent 件声明式腿同源单物化函数）
import { createDeclarativeAgentTool } from '../../plugins/subagent/index.js';
import type { DelegationToolDeps } from '../../plugins/subagent/index.js';

import { clearBootFailure, createBootFailuresFs, formatPluginFailureText, recordBootFailure } from './boot-failures.js';
import type { BootFailuresFs } from './boot-failures.js';
// node: 内建裸名册（R3 grants 第二维深校验「不在册」拒的判据单源——import-gate 同源）
import { BARE_BUILTINS } from './builtins.js';
import type { ConfigField } from './config-schema.js';
import type {
  CorePluginReference,
  FailedPlugin,
  LoaderPlanRow,
  LoadPluginsOptions,
  LoadReport,
  ServiceBag,
} from './loader.js';
import { loadPlugins } from './loader.js';
import type { DiskPluginSpec } from './loader.js';
import { enabledYamlPath, parseEnabledRows, parseManifest } from './manifest.js';
import { HOST_FLAG_WORDS } from './cli.js';
import type { EnabledRow, PluginManifest } from './manifest.js';
import { PLUGIN_HOOK_VOCABULARY, createPluginContext } from './plugin-context.js';
import type { ChannelsUiFace, ToolRendererRegistryLike } from './plugin-context.js';
import type {
  CommandRegistryLike,
  PluginContextHandle,
  PluginToolLedger,
  SubagentRegistryLike,
  TriggerRegistryLike,
  UiBackendRegistryLike,
} from './plugin-context.js';
import { PromptSectionRegistry } from './prompt-sections.js';
import type { HostRuntime } from './runtime.js';

/**
 * fs 注入面（enabled.yaml/装机账本/package.json/boot-failures 四读侧 + 记账
 * 写侧统一注入——测试注内存 Map；缺省真盘）。
 */
export interface PluginBootFs {
  /** 读文本（缺席 = null——ENOENT 同义） */
  readonly read: (path: string) => string | null;
  readonly write: (path: string, text: string) => void;
  /**
   * 锁原语/原子写可选腿（75 轮件4——boot-failures 记账写面互斥透传位）：
   * 在场经 toBootFailuresFs 透传（内存测试桩的锁走内存——假路径可测）；
   * 缺席折真盘直连（生产 defaultFs 只供读写两位，真路径真盘锁同效）。
   */
  readonly openExclusive?: (path: string, text: string) => boolean;
  readonly unlink?: (path: string) => void;
  readonly mkdir?: (path: string, options: { readonly recursive: true }) => void;
  readonly rename?: (from: string, to: string) => void;
}

/**
 * 'secrets' 席位可满足标记（c-3）：ServiceBag Kahn 可满足判专用占位——
 * secrets 真身是 fork 级逐插件绑定（createContext 落绑定），共享根结构性
 * 无此名，标记位使 inject: ['secrets'] 声明可解。恒真值非 undefined 即可，
 * 结构性不出装载器（插件消费面只见 fork 绑定真身）。
 */
const SECRETS_SEAT_MARKER = { seat: 'secrets' } as const;

/**
 * 'sessions-control' 席位可满足标记（e4-3）：与 SECRETS_SEAT_MARKER 同构——
 * 受理器真身是 fork 级逐插件绑定（caller 闭包铸归因），共享根结构性无此名，
 * 标记位使 inject: ['sessions-control'] 声明可解。
 */
const SESSIONS_CONTROL_SEAT_MARKER = { seat: 'sessions-control' } as const;

/**
 * 'compaction' 席位可满足标记（U4-3——03 §2.2 第十二面）：与 SECRETS_SEAT_
 * MARKER 同构——压缩策略面真身是 fork 级逐插件绑定（席位执法/窗口真源绑本
 * 插件 handle），共享根结构性无此名，标记位使 inject: ['compaction'] 声明
 * 可解。
 */
const COMPACTION_SEAT_MARKER = { seat: 'compaction' } as const;

/**
 * 'sdk-routes' 席位可满足标记（U5-2——03 §2.2 第十三面）：与 SECRETS_SEAT_
 * MARKER 同构——路由受理面真身是 fork 级逐插件绑定（受理裁决/窗/门真源绑本
 * 插件 handle），共享根结构性无此名，标记位使 inject: ['sdk-routes'] 声明
 * 可解。
 */
const SDK_ROUTES_SEAT_MARKER = { seat: 'sdk-routes' } as const;

/**
 * 'sessions' 席位可满足标记（ag 批 cs-D2——03 §4.5 定形注）：与 SECRETS_SEAT_
 * MARKER 同构——sessions 受理面真身是 fork 级逐插件绑定（bindSessionsForPlugin
 * 铸 caller 归因 + 行籍闸），共享根结构性无此名（provision 形态废止），标记位
 * 使 inject: ['sessions'] 声明可解。
 */
const SESSIONS_SEAT_MARKER = { seat: 'sessions' } as const;

/**
 * 缺省真盘实现；导出 = /reload 预检装配位复用（单源）。
 *
 * 读侧错误码分档（点名纪律）：ENOENT = 文件缺席语义（首启零文件零负担——
 * 静默折 null 照旧）；其余错误码（EACCES/EMFILE/EISDIR 等）≠ 缺席——先点名
 * warn 再折 null 降级（不炸启动序，但「权限坏被当缺席、用户插件集静默清零
 * 零线索」的哑面不再）。warn 通道 = console.warn 最简形：本函数是独立导出
 * （bootPlugins 的 options.warn 在此不可达——/reload 预检位复用同源），装配
 * 根 logger 不在 leaf 位拉依赖（仓库「缺省 console.warn、装配根接 logger」
 * 既有惯例）。
 */
export function defaultFs(): PluginBootFs {
  return {
    read: (path) => {
      try {
        return readFileSync(path, 'utf8');
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== 'ENOENT') {
          // 点名后再降级——缺席与坏权限在启动叙事里必须可区分
          console.warn(
            `[host] 读取 ${path} 失败（${code ?? '未知错误'}）——按文件不存在继续启动；` +
              `若是权限问题，相关插件将不被装载，请检查该文件的访问权限`,
          );
        }
        return null;
      }
    },
    write: (path, text) => writeFileSync(path, text),
  };
}

/**
 * per-plugin 工具名账工厂（装载史批 h-3——05 §9 世代行 activated 成员
 * tools 列真值源）：bootPlugins 每周期新实例（/reload 换代即新账不串代）。
 * toolsOf = 收口时点在册集快照（世代行落笔即冻结——历史代不受后续回卷影响）。
 */
export function createPluginToolLedger(): PluginToolLedger & { toolsOf(pluginId: string): readonly string[] } {
  const account = new Map<string, Set<string>>();
  return {
    add: (pluginId, toolName) => {
      let names = account.get(pluginId);
      if (names === undefined) {
        names = new Set();
        account.set(pluginId, names);
      }
      names.add(toolName);
    },
    remove: (pluginId, toolName) => {
      account.get(pluginId)?.delete(toolName);
    },
    toolsOf: (pluginId) => [...(account.get(pluginId) ?? [])],
  };
}

/** 装配选项（TUI/serve 入口逐项注入——全部走公开面类型） */
export interface PluginBootOptions {
  readonly runtime: HostRuntime;
  /** 共享根作用域（与对话栈同根——服务面跨插件可见，§2.2 provide 表行） */
  readonly scope: Scope;
  /** 事件总线（与对话栈同源——钩子词汇预注册 + 生命周期组发射） */
  readonly dispatch: EventDispatch;
  /** 命令注册表（受局面注入——缺省通道核 commands） */
  readonly commands: CommandRegistryLike;
  /** llm 运行时（provider 注册面——对话栈出口防双实例） */
  readonly llm: Pick<LlmRuntime, 'registerProvider'>;
  /**
   * 触发器注册表（受局面注入——C 批 C-2 接线；starter 真身随 C-3 装配批由
   * 入口创建注入。缺席 = ctx.triggers.register 抛 CONTEXT_SERVICE_MISSING）
   */
  readonly triggers?: TriggerRegistryLike;
  /**
   * 子代理注册面（受局面注入——D 批 D-2 接线：SubagentService 程序化腿。
   * 缺席 = ctx.agent.registerSubagentProvider 抛 CONTEXT_SERVICE_MISSING）
   */
  readonly subagents?: SubagentRegistryLike;
  /**
   * 程序化子代理物化 toolDeps（受局面注入——消费腿，遗漏审计批 G：03 §2.2
   * 行 109「注册即派生静态工具」）。在场时 bootPlugins 以本函数级 toolRegistry
   * 铸造物化回调（createDeclarativeAgentTool 单条派生 + owner 恒
   * 'core:subagent'——agent_ 派生族域归属）透传 pluginContextOptions；缺席 =
   * 动词只落 service 位（诊断形——与 subagents 位缺席分级）。
   */
  readonly subagentToolDeps?: DelegationToolDeps;
  /**
   * 界面后端注册面受局面（U3 批 U3-4——ChannelsService 插件域腿）：ctx.
   * channels.registerUiBackend 的委派目标（门检 channels.ui-backend 前置在
   * 动词内执法）。缺席 = 该动词响亮 CONTEXT_SERVICE_MISSING。
   */
  readonly uiBackends?: UiBackendRegistryLike;
  /**
   * 会话血缘判定面（e2-4——04 §6 订阅 tree 档过滤受局面）：真身 = 装配根
   * 注入 SessionView.isSameTree（05 §9 parent_id 链单源）。在场时透传
   * createPluginContext 的 sessionLineage 位；缺席 = tree 档订阅响亮
   * CONTEXT_SERVICE_MISSING（self/all 档不消费本面——诚实缺席律）。
   */
  readonly sessionLineage?: { isSameTree(a: string, b: string): boolean };
  /**
   * 进程级审计流面（U3 批 U3-5——05 §9 audit_events 载体真身，persist
   * AuditFace）：装载序两用——① 逐插件 auditSink 透传（append 窄面结构
   * 兼容——高危面动词 capability/used 落账）；② boot 序 plugin/opens 幂等
   * diff（读写两用）。单写者 = 宿主装配根（audit 流单写者律）。缺席 = 两腿
   * 静默缺席不阻拦（:memory: 诊断形/测试替身——诚实缺席律）。
   */
  readonly audit?: AuditFace;
  /**
   * 装载史世代面（装载史批 h-3——05 §9 load_generations 写点）：boot 完成
   * 尾落一行世代快照（三分区全录 + activated 成员携本代 tools 名账）；
   * /reload reapply 重跑本函数 = 同点覆盖（换代 = 前代 ended_at 回填同刻 +
   * 新行——boot 与 reload 双点单写点同源）。单写者 = 宿主装配根。缺席 =
   * 不落行不阻拦（:memory: 诊断形/测试替身——诚实缺席律，audit 同律）；
   * 装载失败（装载管线抛错）到不了写点 = 不落行不换代（05 §9 边沿定形）。
   */
  readonly loadHistory?: LoadHistoryFace;
  /**
   * 宿主项目上下文段装配位（03 §2.5 A4 条——CLI/SDK 进化批）：在场即在
   * registry 宿主位注册 `project` 段（AGENTS.md/CLAUDE.md 最近者胜装载）。
   * workspaceRootOf = 会话工作区根解析器（assembly 注入：manager 活体镜像
   * ?? 库行）；缺席 = 段不注册（诊断/测试替身形——诚实缺位律）。
   */
  readonly projectInstructions?: { readonly workspaceRootOf: (sessionId: string) => string | undefined };
  /**
   * CLI 旗标解析值注入（B4——03 §1.2）：main 分派层 parseCli 产物经入口
   * →assembly 穿线至此（键全命名空间）；缺席 = ctx.flags.of 恒 undefined。
   */
  readonly pluginFlags?: ReadonlyMap<string, string | boolean>;
  /**
   * Job 收口面（受局面注入——Job 消费面批桥二：04 §10 归属围栏 owner =
   * 插件 id 的卸载收口腿）。卸载 closer 序对 activated 逐插件 closeOwner
   * （先协作中止路由再兜底 killed——run 不留孤儿烧钱）。缺席 = 诚实缺位
   * 不收口（测试替身形/:memory: 诊断形——Job 注册表本进程内语义）。
   *
   * bindForPlugin（五役 d3-1 谱系执法腿——可选扩展位）：在场时装载序逐插件
   * fork 绑定 'jobs' 面（'secrets' 席同构先例——fork 对象委托真身、
   * registerKind 携本插件 id 入 kind 归属记录；宿主直调真身 = 宿主席归属）。
   * 绑定产物 = 窄面 JobsPluginFace（2026-09-15 ④ 笔自报位除名——
   * closeOwner/bindForPlugin 不入插件可见形状）。
   * 共享根 provideJobsService 真身不动（Kahn 可满足判与宿主消费面走真身），
   * 本绑定只改插件取用面的归属注入。缺席 = 替身/诊断形不绑定（插件取共享
   * 根真身——registerKind 落宿主席归属，starter 谱系闸照常执法）。
   */
  readonly jobs?: Pick<JobRegistry, 'closeOwner'> & {
    readonly bindForPlugin?: (pluginId: string) => JobsPluginFace;
  };
  /**
   * 插件凭证面装配位（c-3——03 §2.2 第十面/§10.9 读腿）：store 在场且
   * core:credentials 件席在场（计划行未禁用）时，装载序逐插件 fork 绑定
   * 'secrets' 自域版（ctx.get("secrets") 消费面——服务闭包携 pluginId 防
   * 冒名）。开门集/受理窗由本件接线 handle 真源（grantedOpens/
   * inHostCallback）；两审计 seam 缺省 no-op = 测试形（生产装配已接线
   * audit_events 真发射——assembly U3 批 U3-5，2026-09-13 勘正旧挂账注记）。
   * 缺席 = secrets 面整体不提供（ctx.get 响亮 CONTEXT_SERVICE_MISSING——
   * 诚实缺席律：测试替身形/:memory: 诊断形）。
   */
  readonly secrets?: Pick<SecretsFaceOptions, 'store' | 'onCapabilityUsed' | 'onCredentialChanged'> & {
    /**
     * oauth 流注册表（c-6——03 §10.9 oauth 案）：assembly 单真身（与人面
     * 动词/刷新链共用同表）。在场且 secrets 席在场时，装载序逐插件 fork 绑
     * 完整 oauth 受局面（开窗器/装载窗判定绑本插件 handle 真源——
     * enterHostCallback/inLoadWindow）。缺席 = registerOAuthFlow 响亮缺位拒。
     */
    readonly oauthRegistry?: OAuthFlowRegistry;
  };
  /**
   * 跨会话操控受理器真身（e4-3——03 §2.2 第十一面 sessions-control 服务
   * 面）：在场时装载序逐插件 fork 绑定（bindControlForPlugin 铸 caller
   * {kind:'plugin', pluginId} 闭包——归因单源，传入面无 caller 位）。缺席 =
   * ctx.get("sessions-control") 响亮 CONTEXT_SERVICE_MISSING（诚实缺席律：
   * 测试替身形/:memory: 诊断形）。
   */
  readonly sessionsControl?: SessionsControlFace;
  /**
   * 进程级 doors 段活体取值器（开门制扩展批 2026-09-09——03 §4.6 双源并集律
   * 第二源）：真源 = enabled.yaml 顶层 doors 段现读现解析（assembly 注入；
   * 受理时点现读现判——撤位即收回，triggers.start-run fire 复检同律）。
   * 在场时透传 createPluginContext 的 crossDoors 位（observe-cross 专属分立
   * 判定位消费——订阅 all 档门检 grantedOpens ∥ doors 并判）；缺席 = 插件道
   * 订阅只吃行 opens（分立判定位 doors 支路恒空——诊断形/测试替身）。
   */
  readonly crossDoors?: () => ReadonlySet<string>;
  /**
   * session_start 补播腿活体会话册取值器（03 §2.4 主表行补播腿——2026-10-16
   * 硬伤处置第三批·②落码笔）：真身 = conversation-stack 装配的
   * stack.manager.listActive()（assembly 注入；活体投影单源——入册序）。
   * 装载收口（composition/reloaded 之后）对在册既存会话逐笔补发
   * session_start 携 replay:true——晚装载/重装载行补偿（boot 时点在册近零
   * 属常态零补播；/reload 换代时点全册补发）。单行装载（install/mount）系
   * 盘态编辑非在程装载、生效需 /reload——装载收口两时点结构性覆盖全部在程
   * 装载面，无另立补发位（03 §2.4 清偿笔销账条件②定谳）。缺席 = 零补播
   * （诚实缺席律：测试替身形/:memory: 诊断形）。
   */
  readonly sessionStartReplay?: () => readonly SessionStartInput[];
  /**
   * 压缩席位容器（U4-3——03 §2.2 第十二面 compaction 服务面）：真身 =
   * conversation-stack 装配的 createCompactionSlots 单真身（stack.
   * compactionSlots）。在场时装载序逐插件 fork 绑定 bindForPlugin 产物
   * （ctx.get("compaction") 消费——两动词装载窗 only 严于通律，窗真源绑本
   * 插件 handle.inLoadWindow）；fork.effect 兜底卸载回收（动词 disposer 是
   * 手动面——双保险）。缺席 = ctx.get 响亮 CONTEXT_SERVICE_MISSING（诚实
   * 缺席律：测试替身形/:memory: 诊断形）。
   */
  readonly compaction?: CompactionSlotsHandle;
  /**
   * 插件道路由受理器真身（U5-2——03 §2.2 第十三面 sdk-routes 服务面）：
   * 真身 = assembly 单真身 createPluginRouteRegistry（受理与挂载两时点
   * 解耦的 host-owned 账——三入口开面 snapshot replay / 面开后 attachFace
   * 晚注册）。在场且 core:sdk 件席在场（计划行未禁用——core:sdk 禁用 ⇒
   * 面亡 ⇒ 插件道路由全灭的既有语义族）时，装载序逐插件 fork 绑定
   * bindForPlugin 产物（窗/门真源绑本插件 handle——inLoadWindow/
   * grantedOpens）；fork.effect 兜底卸载回收（releaseFor——compaction
   * 同律双保险）。缺席 = ctx.get("sdk-routes") 响亮 CONTEXT_SERVICE_MISSING
   * （诚实缺席律：测试替身形/:memory: 诊断形）。
   */
  readonly sdkRoutes?: PluginRouteRegistry;
  /**
   * sessions 受理面基础面真身（ag 批 cs-D2——03 §4.5 定形注）：真身 =
   * assembly 装配的 createSessionsFace 单真身（driverOf 绑 conversation
   * stack——活引用语义）。在场时装载序逐插件 fork 绑定 bindSessionsForPlugin
   * 产物（ctx.get("sessions") 消费——caller 归因 plugin:<行id> 宿主单方拼装
   * + 行籍闸绑 generationDead；共享根结构性无此名——provision 形态废止）。
   * 缺席 = ctx.get 响亮 CONTEXT_SERVICE_MISSING（诚实缺席律：测试替身形/
   * :memory: 诊断形）。
   */
  readonly sessions?: SessionsFace;
  /** core: 官方引用注册表（内置全启；缺省空——core 件随各件装配批入册） */
  readonly corePlugins?: readonly CorePluginReference[];
  /**
   * 钩子派发段 guard 开合面（03 §3.4 执法载体）：装配根全局单实例 guard 的
   * run 窄面，透传 createPluginContext——钩子派发两腿（waterfall/notify）以之
   * 包 handler 全执行段（窗的作用域 = 该次派发的异步语境，派发收口即闭窗）；
   * llm 双入口只读面由 conversation-stack 另路注入（同一 guard 两窄面）。
   * 缺席 = 不开窗（直测形）。
   */
  readonly hookDispatchGuard?: {
    readonly run: <T>(fn: () => T | Promise<T>) => Promise<T>;
    /** 窗内只读判定（ix-2——ctx.ui 钩子窗禁律消费；真身本有，窄面扩只读位） */
    readonly inHookDispatch?: () => boolean;
  };
  /**
   * ctx.ui 消费腿通道核窄面（ix-2——07 §4.3 消费腿条款）：真身 =
   * assembly 的 ChannelsService 适配闭包（notify 空位适配——核层 void 该
   * 位）；缺席 = 直测形/:memory: 诊断形（阻塞三件/notify/hasAudience 响亮
   * 缺位、单向原语降档 no-op warn——诚实缺席律）。
   */
  readonly channelsUi?: ChannelsUiFace;
  /**
   * 工具渲染器注册面受局面（收官批③——07 §4.1 渲染钩子钉位）：真身 =
   * channels renderers 模块单册函数对（assembly 注入）；缺席 = 直测/诊断形
   * （ctx.ui.registerRenderer 响亮缺位——诚实缺席律）。
   */
  readonly renderers?: ToolRendererRegistryLike;
  /** ctx.ui 降档 warn 出口（缺省 console.warn；装配接 logger.warn） */
  readonly uiWarn?: (message: string) => void;
  /** 安全模式（--no-plugins——装载面整跳，07 §六） */
  readonly noPlugins?: boolean;
  /**
   * 快速试件路径（--plugin-file——03 §7 生态启动批 eco-3a）：真实存在的插件
   * 目录（含 package.json）或单文件入口（.js/.mjs/.ts）两形。装载计划纯内存
   * 多一行 `_quick_test`（行 id = 装载计划保留字，非插件身份位）——同装载
   * 管线无旁路、零落盘退出即消失、/reload 换代不携（reapply 恒 runBoot(false)
   * 单参）。与 --no-plugins 同给 = 安全模式优先（短路在前，坏路径亦不炸）。
   */
  readonly pluginFile?: string;
  /**
   * grants 装载账 fence 快照输入（05 §1.1 行 80——2026-10-16 硬伤处置第三批·
   * ①段一）+ 调用级执法 live 侧真源（①段二——04 §7 编舞条款〔2026-10-17
   * 定谳注：boot 授予交集冻结档〕；live 侧收尾 = per-session 档位 fold +
   * worktree 授予根两槽，装配根接线批兑现）：workspace 锚根 + boot 解析档位
   * （fence 根推导真源 = 04 §7 fence 条款 + §8 deriveWritableRoots 表——与 fs
   * fence/沙箱 profile 同源；boot 时点无会话授予面，worktree 授予根随会话
   * 起收不入快照〔仅入 live 侧〕）。在场时装载序对 grants 磁盘行深校验+选锚
   * 求交入账（audit 面在场且落账有变才落；拒载行零审计）、供 handle.grantsOf
   * 在程视图、并对磁盘行注入调用级执法 fence（①段二——仅磁盘行，core 行结构
   * 性无 grants 申请面 = 03 §4.6 豁免先例）。缺席 = grants 腿整体静默
   * （不记账不供值器不执法、既有账面不坍缩——诚实缺席律：:memory: 诊断形/
   * 测试替身）。
   */
  readonly grantsFence?: {
    readonly workspace: string;
    readonly mode: SandboxMode;
    /**
     * per-session 档位 fold 取值器（①段二 live 侧——safety createRootsProvider
     * 消费形，WritableRootsInput.mode 同构；disclosure eventsOf 带参会话键
     * 先例）：live fence 根按调用时点会话档位求值（read-only 收窄恒拒 /
     * danger 放宽全盘）。装配根已注入（assembly 真身恒传——driverOf 活体
     * 单源 + foldSessionSandboxMode fold 真源）；缺席面收窄为测试替身/诊断
     * 形（boot 解析档位恒值 fallback——诚实缺席律，非过渡形）。
     */
    readonly sessionMode?: (sessionId?: string) => SandboxMode;
    /**
     * per-session worktree 授予根 live 取值器（①段二 live 侧收尾——04 §7
     * 补钉①；roots.ts 同律）：provider 内仅 workspace-write 档并入（越档
     * 授予无效——read-only 恒空根、danger 恒全盘不变形），按本调用
     * sessionId 分发 per-session 授予集。装配根已注入（assembly 真身恒传
     * ——worktree 服务单真身 grantedRoots 闭包）；缺席 = 无授予根并入
     * （测试替身/诊断形——诚实缺席律）。
     */
    readonly grantedRoots?: (sessionId?: string) => readonly string[];
  };
  /**
   * 卸载换代槽（/reload 批——03 §5.7 热重载换代执法位）：在场时本代卸载
   * 序不走 runtime closers 直注册，改写槽内 current（装配根一次性注册读
   * 槽 closer——shutdown 恒跑**最新代**回卷，reload 换代不累积重复
   * closer）。缺席 = 维持直注册现状（单次 boot 形——CLI/测试/诊断）。
   */
  readonly unloadRef?: { current: (() => Promise<PluginUnloadReceipt>) | null };
  /** 宿主版本（HostFace 物化位——main.readVersion 产物） */
  readonly version: string;
  /**
   * 宿主 API 面版本（装载门裁决坐标——ag 批 DP2）：运行时单源 = 装配根从
   * 宿主 package.json 同文件补读 apiVersion 传入（人工同步纪律消灭）；本
   * 缺省 '1.0' 仅系**测试注入面缺省**（直测形/诊断形不传恒走缺省——装配根
   * 生产链恒传真值）。
   */
  readonly apiVersion?: string;
  /** 警示面（缺省 stderr 直写） */
  readonly warn?: (message: string) => void;
  /**
   * 逐插件装载起步回调透传位（启动动画供数——loader onPluginStart 直通）：
   * 三参 = 行 id + 序号 1..N + 初始待装总数。loader 层不隔离回调异常
   * （onBootFailure/onApplySettled 同 seam 惯例）——动画呈现方经装配根裹
   * 隔离后注入。缺席 = 零行为变化（诊断形/测试替身不供动画）。
   */
  readonly onPluginStart?: LoadPluginsOptions['onPluginStart'];
  /** fs 注入（缺省真盘） */
  readonly fs?: PluginBootFs;
}

/**
 * grants 锚形两态（03 §4.2 双锚定形注——2026-10-16 硬伤处置第三批·①段一）：
 * 开发态装载（--plugin-file 试件行）锚**插件目录**；装机态装载（boot 读侧磁盘
 * 行）锚 **workspace**。装机态插件目录落数据目录族——维持插件目录锚则交集
 * 结构性恒空，故改锚 workspace（定形注根因）；开发态试件常驻工作区内独立仓
 * （fence 根外 = 交集恒空——布局事实非缺陷）。
 */
export type PluginGrantsAnchor = 'plugin-dir' | 'workspace';

/**
 * grants 装载账条目（05 §1.1 行 80——写根交集族 + R3 nodeBuiltins 维）：roots =
 * boot 解析档下交集快照（canonical 绝对路径、排序去重；清单原文不入载荷；
 * 空数组 = 写面全关收口形）。nodeBuiltins = 受门档内建生效集快照（R3——
 * 两方交集〔清单声明 ∩ opens 开门〕，`node:<bare>` 全形、排序去重；缺席 =
 * 无声明零参与、空数组 = 撤声明/开门缺席收口形——与 roots 同律）。审计归因
 * 面非执法面——段二调用级执法交集 = 调用时与 live fence 根求交（04 §7 编舞
 * 条款）；nodeBuiltins 维零 fence 参与（03 §4.2——两方交集无 live fence
 * 第三方，本维无段二执法闭包）。
 */
export interface PluginGrantsAccount {
  /** 插件行 id（装载身份位） */
  readonly pluginId: string;
  /** 锚形两态（见 PluginGrantsAnchor） */
  readonly anchor: PluginGrantsAnchor;
  /** canonical 化交集（boot 解析档下快照——排序去重稳定形） */
  readonly roots: readonly string[];
  /**
   * 受门档内建生效集快照（R3——两方交集；缺席 = 无声明，空数组 = 收口形；
   * 写式区分三态见 recordPluginGrantsDiff 注）
   */
  readonly nodeBuiltins?: readonly string[];
}

/**
 * 卸载回执形（LoadReport.unload 产物直通——disposed/failed 清单；/reload
 * 档③聚合报告数据源。failed 带 error 未知形——呈现层自截取 id 呈报）。
 */
export type PluginUnloadReceipt = {
  readonly disposed: readonly string[];
  readonly failed: readonly { id: string; error: unknown }[];
};

/** 披露段计数（pluginsProvider 接线位——runtime 装配时持有可变匣） */
export interface PluginBootCounts {
  readonly total: number;
  readonly enabled: number;
  readonly failed: number;
}

/** 装载装配产物（TUI 入口消费面） */
export interface PluginBootHandle {
  /** 装载报告（合成失败行已并入 failed 面；unload 含 fork 逆序 dispose） */
  readonly report: LoadReport;
  /** 披露段计数（counts 口径见 bootPlugins 注释） */
  readonly counts: PluginBootCounts;
  /** boot 级工具注册表（注册语义全执法；消费腿 = assembly bootTools 取值器 → 会话工具面） */
  readonly tools: ToolRegistry;
  /**
   * 本代某插件在册工具名只读面（装载史批 h-4——/reload 回执新代工具面
   * diff 的取值源；名账口径 = 收口时点在册集，与世代行 tools 列同源）。
   */
  readonly toolsOf: (pluginId: string) => readonly string[];
  /**
   * 配置声明面取值器（ix-3——03 §1.2 表单腿消费源）：configSchema 在场
   * 插件返回 { fields, hostDefaults }（禁用行照答——表单可预编待启用行）；
   * 无声明配置面（fields 缺席）或 id 不在计划面 = undefined。
   */
  readonly configFaceOf: (
    pluginId: string,
  ) => { readonly fields: readonly ConfigField[]; readonly hostDefaults?: unknown } | undefined;
  /**
   * grants 装载账取值器（①段一——段二调用级执法与沙箱立题 R1/R2 的数据源
   * 单源）：durable 审计流（装机行——audit 面在场时落）+ 本在程视图（含试件
   * 行——零落盘律下唯一视图）同函数同值。id 不在账面 = undefined（core 行
   * 结构性无 grants 申请面、拒载/禁用行不记账——拒载零审计律）。
   */
  readonly grantsOf: (pluginId: string) => PluginGrantsAccount | undefined;
  /** 提示词段注册表（消费腿 = assembly pluginSections 取值器 → driver systemPrompt 装配位） */
  readonly promptSections: PromptSectionRegistry;
}

/**
 * 插件装载主入口（async——装载管线内含 jiti ESM 求值）。
 *
 * counts 口径：total = 计划行数（含禁用行——plan 全量保留的同一口径）+
 * 合成失败行数；enabled = report.activated 行数；failed = 合成失败 + 装载
 * 门红行 + report.failed 行数（skipped 行只入 total 不入 enabled/failed——
 * 禁用非失败非启用，披露段不虚报）。
 */
export async function bootPlugins(options: PluginBootOptions): Promise<PluginBootHandle> {
  const warn = options.warn ?? ((message) => process.stderr.write(`${message}\n`));
  const fs = options.fs ?? defaultFs();
  // boot 级注册表：两消费面（ctx 注册动词 + TUI 披露）同实例
  const tools = createToolRegistry(options.dispatch);
  // 程序化子代理物化回调（消费腿——遗漏审计批 G，03 §2.2 行 109「注册即
  // 派生」）：registry 本体闭包铸造；owner 恒 'core:subagent'（agent_ 派生
  // 族域归属——03 §2.7 前缀闸豁免域；注册者归因由 service providers 册
  // owner 分域键承载）；声明式腿同函数单条物化（createDeclarativeAgentTool
  // 单源）。缺席 = 诊断形（动词只落 service 位）
  const subagentToolMaterializer =
    options.subagentToolDeps !== undefined
      ? (def: ProgrammaticSubagentDef): Disposer =>
          tools.register({ ...createDeclarativeAgentTool(def, options.subagentToolDeps!), owner: 'core:subagent' })
      : undefined;
  // 漂移观测接线（03 §2.5 节区稳定性纪律——cache 经济批 ca-2）：承诺稳定段
  // 内容漂移经 warn 落日志（性能事件 fail-open——不拒不炸请求）；注册集变更
  // 清基线重立在 registry 内执法（装载面真变更不落 warn）
  const promptSections = new PromptSectionRegistry({
    onDrift: ({ slot, owner }) =>
      warn(
        `提示词段 ${slot}（${owner}）物化内容漂移——注册面缺省承诺会话内稳定，builder 输出跨请求变化即前缀缓存失效；若属可变内容请声明 volatile:{reason}`,
      ),
    // prompts_change 观测事件接线（03 §2.4 生命周期组——2026-09-17 sweep 清账）：
    // 注册集变更 → 全局词发射（词已在 bootPlugins 下文预注册——dispatch.emit 直用）；
    // 桥落宿主侧不落件内，同 skills_change 域名律（全局词对插件 ctx.emit 结构性
    // 不可达——宿主侧 dispatch 才是正口）；载荷 = 现行段 id 清单（§2.4）
    onSectionsChange: () => {
      void options.dispatch.emit('prompts_change', { slots: promptSections.slotList() });
    },
  });
  // 宿主项目上下文段（03 §2.5 A4 条——CLI/SDK 进化批 2026-11-09：宿主自留
  // 地段首个实占实例，slot `project`）。注册位在 ⑩ 安全模式短路**之前**——
  // 宿主段非插件装载面，--no-plugins 照常装载注入（A4 笔边界④）；workspaceRoot
  // 解析器由 assembly 注入（manager 活体镜像 ?? 库行）；每会话懒冻结 + volatile
  // 声明（归类基线② 两律合用——多工作区会话交替物化免锚噪声）在 builder 内。
  // 词汇前置：prompts_change 观测词先登记（⑤ 全表预注册在本注册位之后
  // ——noPlugins 短路形更在其前；registry onSectionsChange 同步 emit 撞
  // assertRegistered 即崩溃——真装配冒烟测出的时序坑）。登记幂等在调用方
  // 过滤（⑤ 同款——registerEventNames 双注册抛 EVENT_DUPLICATE，reapply
  // 重跑本函数时已注册词必须滤除，否则换代必炸〔scheduler-clock 换代接钟
  // 回归锁红锚〕）
  if (options.projectInstructions !== undefined && !options.dispatch.isRegistered('prompts_change')) {
    options.dispatch.registerEventNames(['prompts_change']);
  }
  if (options.projectInstructions !== undefined) {
    promptSections.registerHost(
      'project',
      createProjectSectionBuilder(options.projectInstructions.workspaceRootOf, (message) => warn(message)),
      { volatile: { reason: '项目上下文按会话懒冻结——盘上文件换代（/reload）重发现重冻结' } },
    );
  }
  // 宿主 API 面版本单源（测试注入面缺省 '1.0'——装配根恒传真值，见 options
  // 注记）：hostFace 物化位与装载门裁决坐标位共用（原两处字面量散拷——改
  // 其一漏其一即静默漂移）
  const hostApiVersion = options.apiVersion ?? '1.0';
  const hostFace: HostFace = materializeHostFace({
    version: options.version,
    apiVersion: hostApiVersion,
    capabilities: [],
    experimentalKeys: [],
  });

  // ⑩ 安全模式短路：装载面整跳；注册表仍交空形（消费面形态统一）
  if (options.noPlugins === true) {
    const emptyReport: LoadReport = {
      activated: [],
      failed: [],
      skipped: [],
      unload: async () => ({ disposed: [], failed: [] }),
    };
    // 世代快照照落（05 §9 边沿定形——世代存在且为空：--no-plugins 安全模式
    // 也是一次真实装载形态）；face 缺席 = 诊断形不落行（诚实缺席律）
    options.loadHistory?.recordLoadGeneration({ activated: [], skipped: [], failed: [] });
    return {
      report: emptyReport,
      counts: { total: 0, enabled: 0, failed: 0 },
      tools,
      toolsOf: () => [],
      configFaceOf: () => undefined,
      // grants 账取值器空形（装载面整跳 = 零账面——消费面形态统一）
      grantsOf: () => undefined,
      promptSections,
    };
  }

  // ⑤ 钩子词汇预注册（03 §2.4 主表镜像——一词两册装配序律：预注册在前，
  // 各装配面〔open-tools/sessions〕自举注册幂等跳过已注册词；已注册词过滤幂等）
  const hookWords = PLUGIN_HOOK_VOCABULARY.map((h) => h.name).filter((name) => !options.dispatch.isRegistered(name));
  options.dispatch.registerEventNames(hookWords);

  // ① enabled.yaml 读侧（损坏 fail-loud——两律分立在件头注释）；行集 + 顶层
  // doors 段（开门制扩展批——doors 段经 boot 读侧解析即装载期 fail-loud 执法）
  const { rows, doors } = readEnabledRows(options.runtime.dataDir, fs);

  // ③ 装机账本读侧（损坏 warn 降级——与启用清单 fail-loud 分立）
  const ledger = readLedger(options.runtime.dataDir, fs, warn);

  // ②④ 计划合成（core 内置全启 + overlay + 磁盘行账本解析）
  const synthesized = synthesizePlan({
    rows,
    corePlugins: options.corePlugins ?? [],
    dataDir: options.runtime.dataDir,
    ledger,
    fs,
  });
  const synthesisFailures = synthesized.synthesisFailures;
  // ⑫ 快速试件合成行（--plugin-file——03 §7 八不变式，生态启动批 eco-3a）：
  // 纯内存注入装载计划多一行（行 id = 保留字 QUICK_TEST_ROW_ID），同装载
  // 管线（合成 DiskPluginSpec——jiti/门禁/Kahn/时钟帽全真）无专用旁路；零
  // 落盘退出即消失（enabled.yaml/ledger.json 不沾；boot-failures 记账过滤见
  // onBootFailure——防幽灵残账在下次 boot 横幅误报）。路径/清单/撞名失败
  // fail-loud 拒启（PLUGIN_ROW_INVALID——试件行违例同族码）。/reload 换代
  // reapply 恒 runBoot(false) 单参 = 行自然消失（不变式 4——assembly 参形
  // 单源保证，本函数零额外状态）。
  const plan: LoaderPlanRow[] = [...synthesized.plan];
  if (options.pluginFile !== undefined) {
    plan.push(resolveQuickTestRow(options.pluginFile, plan, fs));
  }

  // ⑧ 记账路径（memory 形整跳——75 轮件2「零落盘单发不留痕」批注：memory
  // 同构诊断形〔run --ephemeral 等〕即使携 dataDir 也不落 boot-failures——
  // 诊断进程的失败行会以横幅误报污染用户下次真宿主 boot；纯 memory 形无
  // 数据目录同跳。判定信号 = 既有 memory 形位（:1076 required-secret 豁免
  // 同源——勿新造第二信号源）；真宿主形（非 memory）记账照常）
  const bookkeepingPath =
    options.runtime.dataDir === null || options.runtime.memory
      ? null
      : join(options.runtime.dataDir, 'boot-failures.json');
  const bookkeepingFs = toBootFailuresFs(fs);
  // 合成失败行：档②语义记账（装载未达——warn 横幅与 boot-failures 皆见；
  // obs-a——failure 细节随账落 lastError/lastFailedAt）
  for (const failure of synthesisFailures) {
    warn(`插件装载失败（${failure.id}）：${formatPluginFailureText(failure)}`);
    if (bookkeepingPath !== null) recordBootFailure(bookkeepingPath, failure.id, '', failure, bookkeepingFs);
  }

  // —— 装载门逐行裁决（ag 批——03 §8.4 定形注①：adjudicateApiGate 装载序
  // 接线。四腿同公式：磁盘行 manifest.api / core 行 reference.api / 合成行
  // / 试件行（试件腿同律——不变式 8 无分叉）。红出口（API_VERSION_MISMATCH
  // 三段 message）→ failed 分区**行级隔离**（「一个旧插件挡全部装载」过重
  // ——与装载态三分区既有语义同构）；出口 4（api 块缺席·未点火）= legacy
  // 容忍态照常装载，per boot 恰一条聚合 warn（03 §8.4 定形注③：N 缺块聚一
  // 条点名、不进 durable 账——容忍态非失败）。禁用行零裁决（禁用非装载——
  // skipped 分区语义不变）。（hostApiVersion 已上提至 hostFace 物化位单源）
  const admissiblePlan: LoaderPlanRow[] = [];
  const gateFailures: Array<{ failure: FailedPlugin; version: string }> = [];
  const legacyNoApiIds: string[] = [];
  for (const row of plan) {
    if (row.disabled === true) {
      admissiblePlan.push(row); // 禁用行走 skipped——装载门零裁决
      continue;
    }
    // api 块取值：core 行 = 注册表引用清单（CorePluginReference.api——官方
    // 清单载体）；磁盘/合成/试件行 = package.json 清单解析产物
    const api = row.kind === 'core' ? row.reference.api : row.manifest.api;
    // core 行直调不 try/catch——官方件裁决红 = fail-loud 拒启（§5.7 core 行
    // 纪律在裁决位的延伸：官方件失败不隔离降级；同仓同版本结构性恒过，红
    // 只可能来自注册表误填——查 7 前置拦截 + 此处兜底拒启诚实）
    if (row.kind === 'core') {
      const verdict = adjudicateApiGate(api, hostApiVersion, row.id);
      if (verdict.status === 'legacy') legacyNoApiIds.push(row.id);
      admissiblePlan.push(row);
      continue;
    }
    try {
      const verdict = adjudicateApiGate(api, hostApiVersion, row.id);
      if (verdict.status === 'legacy') legacyNoApiIds.push(row.id);
      admissiblePlan.push(row);
    } catch (err) {
      // 红出口行级隔离（业务码 API_VERSION_MISMATCH）；非业务码异常原样上抛
      // （防御式格式复验炸 = 宿主侧数据问题——fail-loud 诚实）
      if (err instanceof BaseError && err.code === 'API_VERSION_MISMATCH') {
        gateFailures.push({
          failure: { id: row.id, code: err.code, message: err.message },
          version: row.kind === 'disk' ? (row.manifest.version ?? '') : '',
        });
      } else {
        throw err;
      }
    }
  }
  // legacy 聚合 warn（per boot 恰一条——点火日〔API_ENFORCEMENT_IGNITED 翻
  // true〕缺块即拒载，本 warn 形态随之消灭）
  if (legacyNoApiIds.length > 0) {
    warn(
      `装载门 legacy 容忍态：${legacyNoApiIds.length} 行清单缺 api 块（${legacyNoApiIds.join('、')}）` +
        `——兼容执法点火前照常装载；建议补 "api": { "minApiVersion": "1.0" } 声明（点火日缺块即拒载）`,
    );
  }
  // 红行档②语义记账（与合成失败行同形：warn 横幅 + boot-failures 账——试件
  // 行不进持久账〔QUICK_TEST_ROW_ID 过滤——不变式 1 零落盘面〕）
  for (const { failure, version } of gateFailures) {
    warn(`插件装载失败（${failure.id}）：${formatPluginFailureText(failure)}`);
    if (bookkeepingPath !== null && failure.id !== QUICK_TEST_ROW_ID) {
      recordBootFailure(bookkeepingPath, failure.id, version, failure, bookkeepingFs);
    }
  }

  // ⑥⑦ ctx 装配族：ServiceBag 接共享根 + 逐插件 fork + 行收口关窗
  const handles = new Map<string, PluginContextHandle>();
  const pluginScopes: Scope[] = []; // 激活序入栈——closer 逆序 dispose
  // 世代死域旗（03 §10.1 异步续段开窗批连带定形——开窗器 fail-closed）：本代
  // 卸载/换代即翻 true；本代铸的全部开窗器（coreHostChannel 闭包常驻物——
  // /reload 换代后旧代续段仍可持旧开窗器）此后开窗即拒，防 owner 归已死代
  // 的幽灵注册行。置位真源 = 下方 unloadAll 顶部（/reload rollback 腿与
  // shutdown 同一回卷口——回卷最前即封窗，拆除期零新开窗）
  let generationDead = false;
  // core:credentials 件席在场判（c-3——03 §10.9 禁用语义：enabled.yaml 禁
  // core:credentials ⇒ plan 行 disabled ⇒ secrets 面整体缺席诚实缺席律；
  // plan 含禁用行〔loadPlugins 前置过滤〕，判 !row.disabled）
  const secretsWiring = options.secrets;
  const secretsSeatActive =
    secretsWiring !== undefined && plan.some((row) => row.id === 'core:credentials' && !row.disabled);
  // 注入腿席位接线（c-4——03 §10.9 注入腿）：与 ctx.secrets 席位门**同一双
  // 条件**（secrets 注入在场 × plan 行 core:credentials 未禁）⇒ 共享根供
  // 'credentials-env-ref' 展开器——exec 件 apply 期拾取进 spawn 管道（本
  // provide 先于 loadPlugins 全程，装载序无关）。缺席 ⇒ 服务缺席 ⇒ env
  // 引用形 fail-loud（exec 侧拒以字面值注入——单一名册语义：件在 = 凭证
  // 代管全腿在场，件去 = 全腿缺席，无半开态）
  if (secretsWiring !== undefined && secretsSeatActive) {
    // owner 位 = 装配位标识（同主刷新律——04 §6 定形注）：/reload 换代重跑本
    // 装配位 = 同主重供原位刷新，不再结构性撞名自炸
    options.scope.provide('credentials-env-ref', createEnvRefResolver(secretsWiring.store), 'host:plugin-boot');
  }
  // 操控受理器席位判（e4-3——host 内建机制非 core 件，无件席门：在场即绑）
  const controlSeatActive = options.sessionsControl !== undefined;
  // 压缩席位容器判（U4-3——host 内建机制非 core 件，无件席门：在场即绑）
  const compactionSeatActive = options.compaction !== undefined;
  // 插件道路由受理器席位判（U5-2——03 §10.6 core:sdk 禁用降级：件禁用 ⇒
  // sdk HTTP 面整体缺席 ⇒ 插件道路由随之全灭。判 plan 行 core:sdk 未禁用
  // ——secrets 席同构双条件〔受理器在场 × 件席在场〕）
  const sdkRoutesSeatActive =
    options.sdkRoutes !== undefined && plan.some((row) => row.id === 'core:sdk' && !row.disabled);
  // sessions 受理面席位判（ag 批 cs-D2——03 §4.5 定形注）：host 内建机制面
  // 非单 core 件，无件席门：基础面在场即绑（各 core 件/磁盘行 fork 独见）
  const sessionsSeatActive = options.sessions !== undefined;
  const services: ServiceBag = {
    get: (name) =>
      // 'secrets' 是 fork 级逐插件绑定面（本插件独见——createContext 落真身
      // 绑定），共享根结构性无此名。Kahn 可满足判以标记位应答：声明
      // inject: ['secrets'] 的磁盘行合法可解（服务自装载前即在场）。
      // 标记不外泄——ServiceBag 装载器私有，插件消费面走 fork 绑定真身。
      name === 'secrets' && secretsSeatActive
        ? SECRETS_SEAT_MARKER
        : name === SESSIONS_CONTROL_SERVICE && controlSeatActive
          ? SESSIONS_CONTROL_SEAT_MARKER
          : name === 'compaction' && compactionSeatActive
            ? COMPACTION_SEAT_MARKER
            : name === SDK_ROUTES_SERVICE && sdkRoutesSeatActive
              ? SDK_ROUTES_SEAT_MARKER
              : name === 'sessions' && sessionsSeatActive
                ? SESSIONS_SEAT_MARKER
                : options.scope.tryGet(name),
    // owner 位透传（同主刷新律——04 §6 定形注）：委派面带主直达共享根
    provide: (name, value, owner) => options.scope.provide(name, value, owner),
  };
  // per-plugin 工具名账（装载史批 h-3——05 §9 世代行 tools 列真值源）：本
  // boot 周期单实例，createContext 逐插件透传（ctx.tools.register 包壳层记
  // 账——注册成功入账、disposer 出账）；/reload reapply 重跑本函数 = 换代
  // 即新账，旧代 disposer 回卷只动旧代账（世代行已快照落笔，无害）
  const toolLedger = createPluginToolLedger();
  // —— grants 逐行 boot 授予交集预算（①段一账面与①段二执法冻结值的单源
  //    计算——〔2026-10-17 定谳注：boot 授予交集冻结档〕「与装载账 roots
  //    同值、两用非同一物」的结构保证）：装载前对计划面磁盘行一次算就
  //    （拒绝式深校验已在合成序先行——此处只见获准入计划的行；装载成败不
  //    影响预算——失败行 ctx 未建成零消费）；createContext 逐行取值注 fence
  //    （段二执法基线——受理壳注册时点冻结副本）、收口按 activatedIds 过滤
  //    成账（段一审计归因面）——同 Map 两取，值恒同源。core 行结构性无
  //    grants 申请面（非豁免分支——段一无豁免面；段二豁免 = 装配面不注入
  //    fence，03 §4.6 先例）。grantsFence 缺席 = grants 腿整体静默（同段一
  //    ——诚实缺席律）
  const grantsFenceInput = options.grantsFence;
  const grantsRowRoots =
    grantsFenceInput === undefined
      ? null
      : computeGrantRowRoots({ plan, fence: grantsFenceInput, dataDir: options.runtime.dataDir });
  // live fence 根取值器（①段二 live 侧——safety createRootsProvider 单源：
  // 会话档位 sandbox/mode fold 与 canonical 化都在 provider 内；sessionMode
  // 缺席 = boot 解析档位恒值 fallback、grantedRoots 缺席 = 无授予根并入
  // （两缺席面 = 测试替身/诊断形——见 grantsFence 两槽注；grantsFenceInput
  // 整体在场时逐槽透传，槽缺席 undefined 自然短路）
  let grantsLiveRoots: ((sessionId?: string) => readonly string[]) | null = null;
  if (grantsFenceInput !== undefined) {
    const bootMode = grantsFenceInput.mode;
    grantsLiveRoots = createRootsProvider({
      workspace: grantsFenceInput.workspace,
      mode: grantsFenceInput.sessionMode ?? (() => bootMode),
      grantedRoots: grantsFenceInput.grantedRoots,
    });
  }
  // —— R3 grants 第二维（nodeBuiltins）逐行生效集：**无条件计算**（两方交集
  //    零 fence 参与——grantsFence 缺席不静默本维：与写根维 fence 输入依赖
  //    腿分立，03 §4.2；生产装配恒传 fence，缺席仅诊断/替身形而门禁面仍执法）
  const grantsRowNodeBuiltins = computeGrantRowNodeBuiltins(plan);
  // 门禁生效集供值器（装载序消费——无条目 = 声明缺席，空集受门档全拒默认关）
  const gatedNodeBuiltinsOf = (pluginId: string): readonly string[] => grantsRowNodeBuiltins.get(pluginId) ?? [];
  // 磁盘行 fence 装配窄面：Map 有条目（= 磁盘行，含试件行）才供值；core 行
  // 无条目 = undefined = 不注入 = 03 §4.6 官方件豁免先例的落码形
  const grantsFenceOf = (pluginId: string) => {
    const rowGrants = grantsRowRoots?.get(pluginId);
    return rowGrants !== undefined && grantsLiveRoots !== null
      ? { bootRoots: rowGrants.roots, liveRoots: grantsLiveRoots }
      : undefined;
  };
  // —— R2 server 形插件位 spawn 面（03 §10.1 R2——写根白名单数据源 = 本插件
  //    ①段一 grants 装载账交集，每装载形态恰一数据源：config 形 = 档位维
  //    〔core:mcp 装配面 R1〕、server 形 = grants 维〔本面〕）：装载序受理时
  //    按 row id 现铸，confine 策略 = fence 档位 + workspaceRoot + 显式
  //    writableRoots = 账面交集（无账/交集空 = 空数组显式覆盖——「交集空 =
  //    白名单空，写面全关仍可只读供工具」的落码形；显式空覆盖档位推导 =
  //    SandboxPolicy resolvePolicyRoots 语义单源）。pipeline/sandbox 从共享根
  //    活取（core:exec/core:mcp 装配序先于 server 行装载——Kahn inject ['mcp']
  //    结构性保证在场）；缺席（spawn 主闸红/沙箱席未装）= spawnInteractive
  //    即抛 SANDBOX_UNAVAILABLE fail-closed——不静默裸起（R1 同律）。
  //    grantsFence 缺席 = 不铸本面（受理走桥装配缺省档位维 spawn 面）——
  //    grants 腿整体静默律（段一/段二同缺席；生产装配恒传 fence——assembly
  //    无条件注入，缺席仅诊断/替身形）
  const serverSpawnFace: ((pluginId: string) => McpSpawnFace) | undefined =
    grantsFenceInput === undefined
      ? undefined
      : (pluginId) => ({
          spawnInteractive: (request) => {
            const pipeline = options.scope.tryGet<SpawnPipeline>('exec-pipeline');
            const sandbox = options.scope.tryGet<SandboxService>('exec-sandbox');
            if (pipeline === undefined || sandbox === undefined) {
              throw new BaseError(
                'SANDBOX_UNAVAILABLE',
                `server 形插件 ${pluginId} spawn 管道/沙箱服务缺席，拒绝裸起（fail-closed——不静默无沙箱 spawn）`,
              );
            }
            const policy: SandboxPolicy = {
              mode: grantsFenceInput.mode,
              workspaceRoot: grantsFenceInput.workspace,
              // 交集空/无账 = 空数组显式覆盖（写面全关；只读供工具照常）
              writableRoots: grantsRowRoots?.get(pluginId)?.roots ?? [],
            };
            const confined = sandbox.confine(request.argv, policy);
            return pipeline.spawnInteractive({ ...request, argv: confined.argv });
          },
        });
  const createContext = (pluginId: string, opens?: readonly string[]) => {
    const fork = options.scope.fork();
    pluginScopes.push(fork);
    // grants 调用级执法 fence（①段二——04 §7 编舞条款〔2026-10-17 定谳注：
    // boot 授予交集冻结档〕）：仅磁盘行（含试件行）注入——未声明 grants 的
    // 第三方件冻结交集空 = 写面全关 fail-closed；core 行无 Map 条目 = 不注
    // 入 = 03 §4.6 官方件豁免先例。bootRoots 传共享数组、冻结副本在受理壳
    // 注册时点复制（两用非同一物）
    const grantsFence = grantsFenceOf(pluginId);
    const handle = createPluginContext({
      pluginId,
      scope: fork,
      dispatch: options.dispatch,
      tools,
      // B4 旗标值注入（缺席 = 每值 undefined——诊断/测试替身形诚实缺位律）
      ...(options.pluginFlags !== undefined ? { pluginFlags: options.pluginFlags } : {}),
      // 工具名账透传（h-3——register 包壳层记账；缺席（本面不存在缺位）只
      // 发生在 createPluginContext 直测形，bootPlugins 恒注）
      toolLedger,
      // grants 调用级执法 fence 透传（①段二——见上方 grantsFenceOf 注；
      // 受理壳 executeWithWindow 同位再包，frozen ∩ live 空且 write/exec
      // 效果面即拒跑）
      ...(grantsFence !== undefined ? { grantsFence } : {}),
      commands: options.commands,
      llm: options.llm,
      promptSections,
      // 钩子派发段 guard 开合面透传（全部插件 ctx 共享装配根同一 guard——窗的
      // 作用域 = 该次派发的异步语境，llm 只读面须经同一实例才读得到本窗）
      ...(options.hookDispatchGuard !== undefined ? { hookDispatchGuard: options.hookDispatchGuard } : {}),
      // ctx.ui 消费腿通道核窄面 + 降档 warn 出口透传（ix-2——fork 级联共享
      // 单真身；缺席时阻塞三件/notify/hasAudience 响亮缺位、单向原语降档）
      ...(options.channelsUi !== undefined ? { channelsUi: options.channelsUi } : {}),
      // 渲染器注册面受局面透传（收官批③——受理委派真源 channels 注册表；缺席时响亮缺位）
      ...(options.renderers !== undefined ? { renderers: options.renderers } : {}),
      ...(options.uiWarn !== undefined ? { uiWarn: options.uiWarn } : {}),
      // ctx.provide 委派共享根（§2.2 表行——跨插件可见）。owner 恒 = 本插件 id
      // 由本包装闭包注入（owner 真源 = 装载器非自报——插件面签名不变仍两参；
      // /reload 换代重跑 = 同插件 id 同主重供原位刷新，04 §6 同主刷新律）
      provide: (name, value) => services.provide(name, value, pluginId),
      hostFace,
      // 触发器注册表受局面透传（C 批 C-2——缺席时 ctx.triggers.register 响亮缺位）
      ...(options.triggers !== undefined ? { triggers: options.triggers } : {}),
      // 子代理注册面受局面透传（D 批 D-2——缺席时 ctx.agent.registerSubagentProvider 响亮缺位）
      ...(options.subagents !== undefined ? { subagents: options.subagents } : {}),
      // 程序化子代理物化回调透传（消费腿——遗漏审计批 G；缺席 = 动词只落 service 位）
      ...(subagentToolMaterializer !== undefined ? { subagentToolMaterializer } : {}),
      // 界面后端注册面受局面透传（U3 批 U3-4——缺席时 ctx.channels.registerUiBackend 响亮缺位）
      ...(options.uiBackends !== undefined ? { uiBackends: options.uiBackends } : {}),
      // 会话血缘判定面透传（e2-4——缺席时 ctx.events.subscribeSessionLifecycle
      // tree 档响亮缺位；self/all 档不消费）
      ...(options.sessionLineage !== undefined ? { sessionLineage: options.sessionLineage } : {}),
      // 审计流写入位透传（U3 批 U3-5——AuditFace append 窄面结构兼容 auditSink）
      ...(options.audit !== undefined ? { auditSink: options.audit } : {}),
      // 高危面开门授予集（03 §4.6 批 U2——磁盘行 opens 经 loader 透传至此）
      ...(opens !== undefined ? { opens } : {}),
      // 进程级 doors 段活体取值器（开门制扩展批——observe-cross 专属分立判定位）
      ...(options.crossDoors !== undefined ? { crossDoors: options.crossDoors } : {}),
      onHookTimeout: (id, hookName, err) =>
        warn(`插件 ${id} 钩子 ${hookName} 超时：${err instanceof Error ? err.message : String(err)}`),
    });
    // secrets 面绑定（c-3——03 §2.2 第十面）：fork 级提供 = 本插件独见（共享
    // 根单槽容不下逐插件身份绑定——fork 遮蔽合法）。getOpens/inWriteWindow
    // 晚绑 handle 真源（装载代内授予面快照 / 回调窗深度计数）
    if (secretsSeatActive) {
      // oauth 受局面合流（c-6）：注册表来自 assembly（共享单真身），窗两源
      // 绑本插件 handle（enterHostCallback 开窗器 + inLoadWindow 装载窗判定）
      // ——registerOAuthFlow 的装载窗执法与 invoke 的回调窗包裹由此成完整形
      const { oauthRegistry, ...restWiring } = secretsWiring;
      fork.provide(
        'secrets',
        createSecretsFace({
          ...restWiring,
          pluginId,
          getOpens: () => handle.grantedOpens,
          inWriteWindow: () => handle.inHostCallback,
          ...(oauthRegistry !== undefined
            ? {
                oauth: {
                  registry: oauthRegistry,
                  // 世代死域 fail-closed（03 §10.9 oauth 死域批 + §10.1 同律
                  // 第二实例）：开窗器系闭包常驻物，换代/卸载后死代流 invoke
                  // 即拒——防 owner 归已死代的幽灵注册行；与 unloadAll 流摘除
                  // 清理面两道闸并存（纵深位，非替代）
                  openWriteWindow: () => {
                    if (generationDead) {
                      throw new BaseError(
                        'PLUGIN_WINDOW_CLOSED',
                        `oauth 流开窗被拒：插件 ${pluginId} 所属加载代已卸载/已换代（03 §10.9——域已死即窗恒闭）`,
                      );
                    }
                    return handle.enterHostCallback();
                  },
                  inLoadWindow: () => handle.inLoadWindow,
                },
              }
            : {}),
        }),
      );
    }
    // sessions-control 面绑定（e4-3——03 §2.2 第十一面）：fork 级提供 =
    // 本插件独见（caller 归因闭包铸造防冒名——传入面无 caller 位，覆写
    // 单源）。缺席 = ctx.get 响亮 CONTEXT_SERVICE_MISSING（诚实缺席律）
    if (controlSeatActive) {
      fork.provide(SESSIONS_CONTROL_SERVICE, bindControlForPlugin(pluginId, options.sessionsControl));
    }
    // compaction 面绑定（U4-3——03 §2.2 第十二面）：fork 级提供 = 本插件
    // 独见（席位执法在 slots 容器——两动词装载窗 only 严于通律，窗真源绑
    // 本插件 handle.inLoadWindow 晚绑真源）；fork.effect 兜底卸载回收
    // （动词 disposer 是手动面——双保险；effect 回卷随 fork dispose 序，
    // 晚于插件 apply disposer 的 LIFO 回卷）
    if (compactionSeatActive) {
      fork.provide(
        'compaction',
        options.compaction.bindForPlugin({ pluginId, inLoadWindow: () => handle.inLoadWindow }),
      );
      const slots = options.compaction;
      fork.effect(() => () => slots.releaseFor(pluginId));
    }
    // sdk-routes 面绑定（U5-2——03 §2.2 第十三面）：fork 级提供 = 本插件
    // 独见（受理序窗/门真源绑本插件 handle——inLoadWindow/grantedOpens
    // 晚绑真源；/reload 换代重跑本函数 = 新 handle 新授予面，门复检自然成
    // ——撤授予位后旧路由经下方 effect 回收不残留）；fork.effect 兜底卸载
    // 回收（register 摘除 fn 是手动面——双保险，compaction 同律）
    if (sdkRoutesSeatActive) {
      const registry = options.sdkRoutes!;
      fork.provide(
        SDK_ROUTES_SERVICE,
        registry.bindForPlugin({
          pluginId,
          getOpens: () => handle.grantedOpens,
          inLoadWindow: () => handle.inLoadWindow,
        }),
      );
      fork.effect(() => () => registry.releaseFor(pluginId));
    }
    // sessions 受理面绑定（ag 批 cs-D2——03 §4.5 定形注）：fork 级提供 =
    // 本插件独见（共享根 provision 形态废止——归因闸/行籍闸在绑定面执法：
    // caller 归因 plugin:<行id> 宿主单方拼装、行籍探针绑 generationDead
    // 〔行不在活装载代即残句柄拒写〕）。缺席 = ctx.get 响亮 CONTEXT_SERVICE_
    // MISSING（诚实缺席律——与 compaction/sdkRoutes 席同形）
    if (sessionsSeatActive) {
      fork.provide(
        'sessions',
        bindSessionsForPlugin(pluginId, options.sessions!, () => !generationDead),
      );
    }
    // 'jobs' 面 fork 绑定（五役 d3-1——'secrets' 席同构先例）：fork 对象委托
    // 真身、registerKind 携本插件 id（kind 归属记录——trigger starter 谱系闸
    // 的判籍面；宿主直调真身 = 宿主席归属）。共享根 provideJobsService 真身
    // 不动（Kahn 可满足判与非插件消费面走真身），本绑定只改插件取用面的归属
    // 注入。bindForPlugin 缺席 = 替身/诊断形不绑定（插件取共享根真身）。
    // host 内建机制非 core 件，无件席门：绑定面在场即绑
    if (options.jobs?.bindForPlugin !== undefined) {
      fork.provide(JOBS_SERVICE_NAME, options.jobs.bindForPlugin(pluginId));
    }
    handles.set(pluginId, handle);
    return handle.ctx;
  };

  const loaded = await loadPlugins({
    // 装载门放行计划（装载门红行已行级隔离进 failed 面——ag 批；原 plan 全量
    // 保留供 opens/lifecycle diff、counts.total 与 configFaceOf 消费）
    plan: admissiblePlan,
    services,
    createContext,
    warn,
    // 逐插件装载起步回调透传（启动动画供数——loader Kahn 轮每行装载前达）；
    // 缺席 = 零行为变化（条件透传形与 secrets/cron 位同惯例）
    ...(options.onPluginStart !== undefined ? { onPluginStart: options.onPluginStart } : {}),
    // 插件配置 secret 读面（ix-3——03 §1.2 合成序⑤）：宿主装载序从凭证盒直取
    // plugin:<id> 域 config:<key> 注回合成 config（secrets 面缺席 = 诊断/替身形
    // secret 恒缺席，required secret 拒载照常——诚实缺席律）
    ...(options.secrets !== undefined
      ? {
          getConfigSecret: (pluginId: string, key: string) =>
            options.secrets?.store.getCredential(pluginNamespace(pluginId), `config:${key}`)?.apiKey,
        }
      : {}),
    // required-secret 诊断豁免（07 §5 :memory: 同构纪律）：诊断形凭证盒结构性
    // 恒空——缺席拒降级 warn 提示行装载照走（真实装载形不豁免，拒载照常）
    ...(options.runtime.memory ? { allowMissingRequiredSecret: true } : {}),
    // server 形插件位 spawn 面（03 §10.1 R2——grants 交集维 confine）：受理时
    // 按 row id 现铸；缺席（grantsFence 缺席 = grants 腿整体静默律）= 桥走
    // core:mcp 装配缺省 spawn 面（R1 档位维）
    ...(serverSpawnFace !== undefined ? { serverSpawnFace } : {}),
    // R3 受门档 node: 内建生效集（03 §3.3 道②分级——import 门禁 jiti transform
    // 注入；无条件透传：两方交集零 fence 参与，grantsFence 缺席不静默本维）
    gatedNodeBuiltinsOf,
    onApplySettled: (pluginId) => handles.get(pluginId)?.closeWindow(), // 行收口即关窗（finally 语义）
    // 官方件宿主面铸造（2026-09-13 真模型四轮 C 组——03 §2.1 官方件异步续段
    // 通道）：core 行 apply 第三参 = 按本插件 handle 铸开窗器（enterHostCallback
    // 重入计数——与钩子派发/工具执行期同一窗真源）；core 件 apply 发起的宿主
    // 编排异步任务（MCP 发现续段等）完成时点属宿主回调时点，续段内注册经此
    // 开窗合法。磁盘行结构性不传（第三方插件无此通道——有意禁区）
    coreHostChannel: (pluginId) => {
      const handle = handles.get(pluginId);
      return handle === undefined
        ? undefined
        : {
            // 开窗时查活（03 §10.1——铸造发生在 apply 期必活，铸造时单查无
            // 意义）：世代死域开窗即抛 PLUGIN_WINDOW_CLOSED——与窗闸同码
            // 同语义（域已死即窗恒闭），报文区分域死成因（core 件捕获后降
            // warn 收口，与发现腿失败收口同律）
            openHostCallback: () => {
              if (generationDead) {
                throw new BaseError(
                  'PLUGIN_WINDOW_CLOSED',
                  `官方件宿主面开窗被拒：插件 ${pluginId} 所属加载代已卸载/已换代（03 §10.1——域已死即窗恒闭，防 owner 归已死代的幽灵注册行）`,
                );
              }
              return handle.enterHostCallback();
            },
          };
    },
    ...(bookkeepingPath === null
      ? {}
      : {
          onBootFailure: (id: string, version: string, failure: { code: string; message: string }) => {
            // 试件行不进持久诊断账（不变式 1 零落盘面）：残账无清名时机（下次
            // boot 无此行）→ 横幅会误报已消失的幽灵行——这里过滤而非事后清
            if (id === QUICK_TEST_ROW_ID) return;
            recordBootFailure(bookkeepingPath, id, version, failure, bookkeepingFs);
          },
        }),
  });
  // 装载成功行清名（横幅只报仍坏行——报捷即抹账）
  if (bookkeepingPath !== null) {
    for (const a of loaded.activated) clearBootFailure(bookkeepingPath, a.id, bookkeepingFs);
  }

  // —— grants 装载账计算（05 §1.1 行 80——2026-10-16 硬伤处置第三批·①段一；
  //    R3 扩 nodeBuiltins 维）：boot 解析档下快照（深校验已在合成序拒载——
  //    此处账面只记获装载行：拒载/禁用/装载门红/loader 失败零记账 = 拒载零
  //    审计律；04 §7 编舞条款「审计归因面非执法面」——段二执法交集 = 调用时
  //    与 live fence 根求交〔写根维〕；nodeBuiltins 维零段二执法闭包——生效集
  //    即执法面快照同值〕。与段二执法冻结值同 Map 单算（createContext 已逐行
  //    取值注 fence——两用同值非同一物）。grantsFence 缺席 = grants 腿整体
  //    静默（不记账——诚实缺席律；门禁面不受此闸：gatedNodeBuiltinsOf 无条件
  //    透传，见上注）
  const activatedIds = new Set(loaded.activated.map((a) => a.id));
  const grantsAccounts: readonly PluginGrantsAccount[] =
    grantsRowRoots === null
      ? []
      : [...grantsRowRoots.entries()]
          .filter(([id]) => activatedIds.has(id))
          .map(([id, row]) => ({
            pluginId: id,
            anchor: row.anchor,
            roots: row.roots,
            // nodeBuiltins 维写式三态（R3）：Map 有条目（= 有声明）→ 值或空
            // 数组（空 = 已声明未开门收口形）；无条目（= 无声明）→ 键缺席
            ...(grantsRowNodeBuiltins.get(id) !== undefined ? { nodeBuiltins: grantsRowNodeBuiltins.get(id) } : {}),
          }));

  // —— 启动横幅聚合 warn（03 §5.7② obs-a 兑现）：装载序尾对本 boot loader
  //    行失败（jiti 装载/apply/模块 inject 执法——合成失败行已在上方点名）
  //    逐行 warn，与合成失败行同形 `插件装载失败（id）：[码] 报文`。修前本
  //    横幅仅存于注释与规范文本、从未落码：loader 行失败只静默进 failed 面，
  //    人面零错误呈现。memory 形照 warn（warn 面自身诊断安全）。
  for (const f of loaded.failed) {
    warn(`插件装载失败（${f.id}）：${formatPluginFailureText(f)}`);
  }

  // —— plugin/opens 幂等落（05 §1.1 开门/关门审计腿——U3 批 U3-5）：boot
  // 装载序以计划面磁盘行授予面 diff 审计流尾条，有变才落（撤位空数组形收
  // 口——开门/关门全链可对账）；audit 面缺席 = 诊断形不落账（诚实缺席律）
  if (options.audit !== undefined) {
    recordPluginOpensDiff(
      options.audit,
      plan.flatMap((row) => (row.kind === 'disk' ? [{ id: row.id, opens: row.opens ?? [] }] : [])),
    );
    // —— doors/updated 幂等落（开门制扩展批 2026-09-09——05 §1.1 行 72 进程级
    // 开门位授予面切换事实）：boot 装载序以 doors 段现值与审计流尾最近一条本词
    // diff，有变才落（幂等同 plugin/opens 律；撤位空数组形收口；空面首记不落）
    recordDoorsDiff(options.audit, doors);
    // —— 生命周期五词 boot diff 补播（05 §1.1 生命周期归因面行——audit 落账
    // 批写点②）：手编 enabled.yaml 漂移检测——「用户手改文件」与「用户按
    // 命令」同链可审计；对审计流尾最近态 diff、有变才落（幂等同律）。本账
    // 含 core: 行（mount/unmount/toggle 对 core: 是合法 overlay 动作——与
    // opens diff 排除 core: 分立）。试件行滤除（不变式 1 零落盘面——与
    // gateFailures 记账/onBootFailure 两处 QUICK_TEST_ROW_ID 过滤同律）：
    // 审计残账无清名时机（下次 boot 无此行）→ mounted/unmounted 幽灵笔
    // 永久驻留 durable 审计流
    recordPluginLifecycleDiff(
      options.audit,
      plan.flatMap((row) => (row.id === QUICK_TEST_ROW_ID ? [] : [{ id: row.id, disabled: row.disabled === true }])),
    );
    // —— plugin/grants 幂等落（①段一——05 §1.1 行 80 写根交集族）：canonical
    //    化交集与审计流尾最近一条本词 diff——有变才落（diff 键 = anchor+roots
    //    二元组，锚形切换亦是授予面变迁如实入账）；试件行滤除（不变式 1 零落
    //    盘面——opens/lifecycle 同律）；grantsFence 缺席恒不落（缺席 = 零账面
    //    非空账面——既有账不坍缩为撤位形）
    if (options.grantsFence !== undefined) {
      recordPluginGrantsDiff(
        options.audit,
        grantsAccounts.filter((account) => account.pluginId !== QUICK_TEST_ROW_ID),
      );
    }
    // —— plugin/server-loaded 恰一笔落（⑤C 兑现——05 §1.1：MCP-server 形插件
    //    装载 provenance，发射位随 R2 落码批）：server 形磁盘行装载成功尾
    //    逐行恰一笔。非 diff 幂等——plugin/grants「有变才落」系授予面 fold
    //    语义，本词系装载 provenance 行为流（每次装载 = 一次事实，
    //    marketplace/sources「成功尾恰一笔」同族）；失败路径零落账（清单坏形
    //    拒载在合成序即拒、MCP_CONNECT_FAILED 连接失败系受理后异步序不阻
    //    装载账——两路都不进本词，拒路径零审计律）；试件行滤除（不变式 1
    //    零落盘面——opens/lifecycle/grants 三滤同律）。confine? 恒缺席
    //    〔v1 定谳——05 §1.1「填值时点与异步发现序的时序差随 R2 落码批定形」
    //    的本批定谳：恰一笔写点定死在装载成功尾，而 confine 执行在受理后
    //    异步 spawn 序（fire-and-forget 发现）——写点时点执法档结构性未知，
    //    如实缺席优于猜测回填；骨架位保留，改「spawn 后补写」须先改
    //    05 §1.1 写点条款（文档先行）〕
    for (const row of plan) {
      if (row.kind !== 'disk' || row.manifest.entryPlan.kind !== 'server-declared') continue;
      if (row.id === QUICK_TEST_ROW_ID || !activatedIds.has(row.id)) continue;
      options.audit.append('plugin/server-loaded', {
        pluginId: row.id,
        command: row.manifest.entryPlan.server.command,
      });
    }
  }

  // ⑪ 生命周期事件批量补发（合成失败行 + 装载门红行 + loader 行失败行并
  // failed 面——收口一致真相；ag 批装载门红行并入）
  const failedAll: readonly FailedPlugin[] = [
    ...synthesisFailures,
    ...gateFailures.map((g) => g.failure),
    ...loaded.failed,
  ];
  for (const a of loaded.activated) await options.dispatch.emit('plugin/activated', { id: a.id });
  for (const f of failedAll) await options.dispatch.emit('plugin/failed', { id: f.id, code: f.code });
  for (const s of loaded.skipped) await options.dispatch.emit('plugin/skipped', { id: s.id, reason: s.reason });
  await options.dispatch.emit('composition/reloaded', {
    activated: loaded.activated.map((a) => a.id),
    failed: failedAll.map((f) => f.id),
    skipped: loaded.skipped.map((s) => s.id),
  });
  // session_start 补播腿（03 §2.4 主表行——2026-10-16 硬伤处置第三批·②落码笔）：
  // 装载收口对在册既存会话逐笔补发，恒居 composition/reloaded 之后（04 §6 补笔①
  // 钉序——插件先见全装载收口账、再见会话补播）。origin 原值直传（SessionOrigin
  // 五值——主表行闭集，补播不新造值）；replay:true 恒携（消费方幂等区分首发）。
  // 单会话监听腿异常经 emit 隔离不阻断余会话（03 §2.4 补笔②失败面）；取值器
  // 缺席/册空 = 零补播（诚实缺席律）。逐笔 await：补播面入册序全序送达
  for (const session of options.sessionStartReplay?.() ?? []) {
    await options.dispatch.emit('session_start', {
      sessionId: session.sessionId,
      origin: session.origin,
      replay: true,
    });
  }

  // ⑨ closer：apply disposer LIFO 后 fork 逆序 dispose（drain 序 = 注册序）；
  //    Job 归属围栏收口腿（Job 消费面批桥二）在 disposer 回卷后对 activated
  //    逐插件 closeOwner——插件侧事件源先停（不再新 fire），余在飞 Job 两拍
  //    收口（协作中止路由 + 兜底 killed——04 §10 定形）。
  //    换代槽双形态（/reload 批）：unloadRef 在场改写槽（shutdown 恒跑最新代，
  //    reload 换代不累积重复 closer）；缺席维持直注册（单次 boot 形）。
  const unloadAll = async (): Promise<PluginUnloadReceipt> => {
    generationDead = true; // 世代死域置位（03 §10.1——回卷最前即封窗，拆除期零新开窗）
    const receipt = await loaded.unload();
    if (options.jobs !== undefined) {
      for (const a of loaded.activated) await options.jobs.closeOwner(a.id);
    }
    for (const fork of pluginScopes.reverse()) await fork.dispose(); // ctx.effect 回卷
    // oauth 流条目随代摘除（03 §10.9 oauth 死域批——流注册随代生死）：防死代
    // 开窗器幽灵窗 / 刷新链为已禁用已卸载插件续轮换 / 人面解析到死代流。
    // 库条目不随代删——token 数据是用户资产，流注册是插件运行时面（两分立）。
    // 成功换代重注册走「后写胜出」自然覆盖；本腿兜住缺席重注册的残留面
    const oauthRegistry = options.secrets?.oauthRegistry;
    if (oauthRegistry !== undefined) {
      for (const a of loaded.activated) oauthRegistry.unregisterForPlugin(a.id);
    }
    return receipt; // 回卷回执（/reload 档③聚合报告数据源——换代槽消费）
  };
  if (options.unloadRef !== undefined) {
    options.unloadRef.current = unloadAll;
  } else {
    // 直注册形回执丢弃（HostCloser 契约 void 形——单次 boot 无消费面）
    options.runtime.registerCloser({ label: 'plugin-unload', fn: async () => void (await unloadAll()) });
  }

  // failed 面合并后交付（单真相——消费方不见两源）
  const report: LoadReport = { ...loaded, failed: failedAll };

  // —— 世代快照落账（装载史批 h-3——05 §9 写点）：boot 完成点 = 世代生效
  // 点（/reload reapply 重跑本函数 = 同点双覆盖——boot 与 reload 换代单写
  // 点同源）；三分区全录、判据恒 activated；tools 名账 = 本代 register
  // 包壳层收口时点在册集（disposer 出账不留残影）。写失败 fail-loud 拒启
  // （世代账静默缺失比 boot 失败更糟——与开库失败同档）；装载失败到不了
  // 本点 = 不落行不换代（05 §9 边沿定形）。face 缺席 = 诊断形不落行
  if (options.loadHistory !== undefined) {
    options.loadHistory.recordLoadGeneration({
      activated: report.activated.map((a) => ({ id: a.id, tools: toolLedger.toolsOf(a.id) })),
      skipped: report.skipped.map((s) => ({ id: s.id, reason: s.reason })),
      failed: report.failed.map((f) => ({ id: f.id, code: f.code })),
    });
  }
  return {
    report,
    counts: {
      total: plan.length + synthesisFailures.length,
      enabled: loaded.activated.length,
      failed: failedAll.length,
    },
    tools,
    toolsOf: toolLedger.toolsOf,
    // 配置声明面取值器（ix-3）：plan 行直取双轨——core: 引用形 / 磁盘 manifest；
    // 换代取值器闭包（/reload 后即新代声明面）
    configFaceOf: (pluginId) => {
      const row = plan.find((r) => r.id === pluginId);
      if (row === undefined) return undefined;
      const fields = row.kind === 'core' ? row.reference.configSchema : row.manifest.configSchema;
      if (fields === undefined) return undefined;
      return { fields, hostDefaults: row.kind === 'core' ? row.reference.config : row.manifest.config };
    },
    // grants 装载账取值器（①段一——在程视图含试件行：durable 审计流滤试件行
    // 后，试件授予面在此唯一可见——账面两视图同源同值）
    grantsOf: (pluginId) => grantsAccounts.find((account) => account.pluginId === pluginId),
    promptSections,
  };
}

/**
 * boot 序 plugin/opens 幂等落（05 §1.1 开门/关门审计腿——U3 批 U3-5）：
 * 以计划面磁盘行 opens 为当前授予面，与审计流尾最近一条本词（per 插件——
 * fold = 尾条 = 该插件当前有效授予面）diff，**有变才落**（幂等不重复记账）；
 * 曾记账而今不在计划面（行删除/换装新 id）= 撤位，落 `opens: []` 空数组形
 * 收口。core: 行结构性无 opens（03 §5.3），不进本账。单写者 = 装配根装载
 * 序（audit 流单写者律——插件面零写入位）。
 *
 * 集合语义比对（排序后逐位）——enabled.yaml 行序漂移不触发假记账。空面
 * 首记不落：无记录 ≡ 空面（fold 语义一致），`[]` 笔恒为撤位收口形而非首记
 * 基线（零授予零事实——不为从未开门的插件造基线噪声）。历史尾条只扫近期窗
 * （listRecent 帽 100）：审计流里本词只增不删且每变才落，稳态下在册插件数
 * << 帽；超帽的极端态 = 最旧撤位事实滑出窗口（收口笔不重放，尾条语义不受
 * 损——非 durable 损失面）。
 * @param audit 审计流面（读写两用——尾读建 per 插件最新态，diff 后落账）
 * @param rows 计划面磁盘行（含禁用行——授予面真源是 enabled.yaml 行本身）
 */
export function recordPluginOpensDiff(
  audit: AuditFace,
  rows: readonly { id: string; opens: readonly string[] }[],
): void {
  // 尾读 → per 插件最新授予面（listRecent id 降序——首见即最新）
  const latest = new Map<string, readonly string[]>();
  for (const row of audit.listRecent()) {
    if (row.type !== 'plugin/opens') continue;
    const pluginId = row.data['pluginId'];
    const opens = row.data['opens'];
    // 词形防御（值域已过 parseEnabledRows 行校验——此处只防库被手编）
    if (typeof pluginId !== 'string' || !Array.isArray(opens)) continue;
    if (!latest.has(pluginId)) {
      latest.set(pluginId, opens.filter((o): o is string => typeof o === 'string').sort());
    }
  }
  // 有变才落：当前面（去重排序——尾条形稳定）vs 尾条
  const current = new Map(rows.map((r) => [r.id, [...new Set(r.opens)].sort()]));
  for (const [pluginId, opens] of current) {
    const prev = latest.get(pluginId) ?? [];
    if (prev.length !== opens.length || opens.some((o, i) => prev[i] !== o)) {
      audit.append('plugin/opens', { pluginId, opens });
    }
  }
  // 撤位收口：曾记账而今不在计划面，且尾条非空（已空则幂等不再落）
  for (const [pluginId, prev] of latest) {
    if (!current.has(pluginId) && prev.length > 0) {
      audit.append('plugin/opens', { pluginId, opens: [] });
    }
  }
}

/**
 * boot 序 doors/updated 幂等落（开门制扩展批 2026-09-09——05 §1.1 行 72）：
 * 以 enabled.yaml 顶层 doors 段现值为当前开门面，与审计流尾最近一条本词
 * diff，**有变才落**（幂等不重复记账——recordPluginOpensDiff 同律）；撤位
 * （尾条非空 → 现空）落 `doors: []` 空数组形收口；空面首记不落（无记录 ≡
 * 空面——不为从未开门的进程造基线噪声）。载荷 = 全量清单快照 + 编辑道归因
 * 键 origin（boot 序恒 'boot-diff'——'tui-cmd' 位 /doors 人面命令执行尾，
 * 落位于 assembly doors 注册块包装内、g-2 已收口）。单写者 = 装配根装载
 * 序（audit 流单写者律）。
 *
 * 尾读走 lastOf（单键 fold——doors 段进程级单键，无 per 插件多键面）。
 * @param audit 审计流面（读写两用——尾读建现值，diff 后落账）
 * @param doors boot 读侧 doors 段现值（已过 parseEnabledRows 值域校验）
 */
export function recordDoorsDiff(audit: AuditFace, doors: readonly string[]): void {
  const priorRow = audit.lastOf('doors/updated');
  const prior = priorRow === undefined ? [] : priorRow.data['doors'];
  // 词形防御（值域已过 parseEnabledRows 段校验——此处只防库被手编）
  const prev = Array.isArray(prior) ? [...new Set(prior.filter((d): d is string => typeof d === 'string'))].sort() : [];
  const current = [...new Set(doors)].sort();
  if (prev.length === current.length && current.every((d, i) => prev[i] === d)) return; // 有变才落
  audit.append('doors/updated', { doors: current, origin: 'boot-diff' });
}

/**
 * manifest.grants.writableRoots 取值（防御式——形状浅校验在 parseManifest，
 * 深校验四拒在装载序；此处只滤出 string 面供两处消费）。
 */
function writableRootsOf(manifest: PluginManifest): readonly string[] {
  const raw = (manifest.grants as { writableRoots?: unknown } | undefined)?.writableRoots;
  return Array.isArray(raw) ? raw.filter((r): r is string => typeof r === 'string') : [];
}

/**
 * grants 申请面深校验四拒（03 §4.2——清单校验拒绝式同门；①段一落装载序；
 * 修前浅校验只覆 string[] 形状）：
 *  ① ".." 段——申请面不得越出锚根（相对锚解析才有交集语义）；
 *  ② 绝对路径——锚定解析被绕过、交集语义失效；
 *  ③ 空串——非路径形态；
 *  ④ Windows 形（\ 分隔或盘符前缀）——路径分隔符须为 /。
 * 逐条先拒先报（首违即止）；返回 null = 全过。
 * @param entries 申请面清单原文（已过浅校验 string[]）
 * @param pluginId 行 id（报文点名——装载身份位）
 */
function validateWritableRootsDeep(entries: readonly string[], pluginId: string): string | null {
  for (const entry of entries) {
    if (entry.split('/').includes('..')) {
      return `grants.writableRoots 含 ".." 段（"${entry}"，插件 ${pluginId}）——申请面不得越出锚根`;
    }
    if (isAbsolute(entry)) {
      return `grants.writableRoots 含绝对路径（"${entry}"，插件 ${pluginId}）——须为相对锚根的路径（03 §4.2 双锚）`;
    }
    if (entry.length === 0) {
      return `grants.writableRoots 含空串（插件 ${pluginId}）——申请面须为非空路径段`;
    }
    if (entry.includes('\\') || /^[A-Za-z]:/.test(entry)) {
      return `grants.writableRoots 含 Windows 形路径（"${entry}"，插件 ${pluginId}）——路径分隔符须为 /`;
    }
  }
  return null;
}

/**
 * grants.nodeBuiltins 申请面防御性滤出（R3——与 writableRootsOf 同律：形状
 * 浅校验在 manifest，深校验三拒在装载序；此处只滤出 string 面供两处消费）。
 */
function nodeBuiltinsOf(manifest: PluginManifest): readonly string[] {
  const raw = (manifest.grants as { nodeBuiltins?: unknown } | undefined)?.nodeBuiltins;
  return Array.isArray(raw) ? raw.filter((n): n is string => typeof n === 'string') : [];
}

/**
 * grants.nodeBuiltins 深校验三拒（03 §4.2——R3 落装载序；与 writableRoots
 * 四拒同门：装机态行级隔离、试件态 fail-loud）：
 *  ① 非 `node:` 前缀词形——声明面词形即生效集比对形（import 门禁判
 *     `node:<bare>` 全形），裸名形结构性失配；
 *  ② 裸名不在 BARE_BUILTINS 册——拼错名/虚构名即拒（fail-closed：不静默
 *     出集），与 import 门禁裸名册同源单物；
 *  ③ 重复项——排序去重前的原面须无重复（声明面规范形）。
 * 逐条先拒先报（首违即止）；返回 null = 全过。
 * @param entries 申请面清单原文（已过浅校验 string[]）
 * @param pluginId 行 id（报文点名——装载身份位）
 */
function validateNodeBuiltinsDeep(entries: readonly string[], pluginId: string): string | null {
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry.startsWith('node:')) {
      return `grants.nodeBuiltins 含非 node: 前缀词形（"${entry}"，插件 ${pluginId}）——须为 node:<裸名> 形（03 §4.2）`;
    }
    const bare = entry.slice('node:'.length);
    if (!BARE_BUILTINS.has(bare)) {
      return `grants.nodeBuiltins 含未知内建名（"${entry}"，插件 ${pluginId}）——名字面须在 Node 内建名单（拼错名/虚构名不静默出集）`;
    }
    if (seen.has(entry)) {
      return `grants.nodeBuiltins 含重复项（"${entry}"，插件 ${pluginId}）——申请面须无重复`;
    }
    seen.add(entry);
  }
  return null;
}

/**
 * grants 逐行 boot 授予交集计算（05 §1.1 行 80——①段一装载序深校验+选锚
 * 求交；①段二起升为段一账面与段二执法冻结值的单源计算——〔2026-10-17
 * 定谳注：boot 授予交集冻结档〕两用同值非同一物：本函数装载前对计划面
 * 磁盘行一次算就成 Map，段一收口按 activatedIds 过滤成账（拒载/禁用/装载
 * 门红/loader 失败零记账 = 拒载零审计律）、段二 createContext 逐行取值注
 * fence（受理壳注册时点冻结副本））。core 引用行结构性无 grants 申请面
 * （CorePluginReference 无此键——非豁免分支：段一无豁免面，§4.6 官方件
 * 豁免是段二执法闸事＝装配面不注入 fence）。选锚 = 装载形态（03 §4.2 双
 * 锚定形注）：试件行（--plugin-file）锚插件目录、装机态磁盘行锚 workspace。
 * 求交三步：申请面逐条锚定解析 canonical 化（最近既有祖先解析——与 fence
 * 判据同律可对账；./x ≡ x ≡ ./x/ 同 canonical）→ 数据目录 carve-out 恒优先
 * 出交集（04 §7 fence 条款——任何档恒不可写族；memory 形无数据目录即无
 * 此面）→ 与 fence 可写根 containment 求交（不在任何根内 = 出交集——锚定
 * 根在 fence 根外即交集恒空，开发态独立仓布局的「布局事实非缺陷」律）。
 * fence 根单源 = deriveWritableRoots（04 §8 表——boot 快照不含授予根：boot
 * 时点无会话授予面，worktree 授予随会话起收）。
 */
function computeGrantRowRoots(input: {
  readonly plan: readonly LoaderPlanRow[];
  readonly fence: { readonly workspace: string; readonly mode: SandboxMode };
  readonly dataDir: string | null;
}): ReadonlyMap<string, { readonly anchor: PluginGrantsAnchor; readonly roots: readonly string[] }> {
  const fenceRoots = deriveWritableRoots(input.fence.workspace, input.fence.mode);
  // 数据目录 carve-out 判据（canonical 化——与锚定根同律比对）
  const dataCarve = input.dataDir === null ? null : canonicalPath(input.dataDir);
  const rows = new Map<string, { anchor: PluginGrantsAnchor; roots: readonly string[] }>();
  for (const row of input.plan) {
    // core 行结构性无 grants 申请面（非豁免分支——段一无豁免面）
    if (row.kind !== 'disk') continue;
    // 装载形态选锚（03 §4.2 双锚）：试件行锚插件目录（试件常驻工作区内
    // 独立仓——workspace 锚则结构性恒空）；装机态锚 workspace（插件目录在
    // 数据目录族——维持插件目录锚则交集结构性恒空，定形注改锚根因）
    const anchor: PluginGrantsAnchor = row.id === QUICK_TEST_ROW_ID ? 'plugin-dir' : 'workspace';
    const anchorRoot = anchor === 'plugin-dir' ? row.pluginDir : input.fence.workspace;
    const roots = new Set<string>();
    for (const entry of writableRootsOf(row.manifest)) {
      // 锚定解析 canonical 化（清单原文不入载荷——值律）
      const anchored = canonicalPath(resolve(anchorRoot, entry));
      // 数据目录族恒排除——fence 根内亦出交集（carve-out 恒优先于档位）
      if (dataCarve !== null && isInsideRoot(anchored, dataCarve)) continue;
      // 与 fence 可写根求交（containment 单源 isInsideRoot）
      if (!fenceRoots.some((root) => isInsideRoot(anchored, root))) continue;
      roots.add(anchored);
    }
    rows.set(row.id, { anchor, roots: [...roots].sort() });
  }
  return rows;
}

/**
 * grants 第二维（nodeBuiltins）逐行 boot 生效集计算（R3——03 §3.3 道②
 * 分级/§4.2 第二维）：受门档生效集 = 清单声明 grants.nodeBuiltins ∩ 用户
 * 开门 opens `grants.node-builtins`（**两方交集**——无 live fence 第三方，
 * 与写根维三方总式分立）；试件行（--plugin-file）= 动作即授予（用户亲手
 * 指定文件装载，opens 位结构性缺席——生效集 = 声明全量）。
 *
 * 值形 = `node:<bare>` 全形、排序去重（深校验已保证词形/在册/无重复——
 * 此处稳定形防上游手编账本）；门禁消费比对按首段裸名形（node:fs 授予即覆
 * node:fs/promises 族）。core 行结构性无 grants 申请面（同 computeGrantRowRoots
 * 非豁免分支）。**本维零 fence 参与**——grantsFence 缺席不静默本维（两输入
 * 〔manifest/opens〕结构性恒在场；fence 缺席静默律系 fence 输入依赖腿——
 * 段一账面/段二执法/spawn confine）。
 */
function computeGrantRowNodeBuiltins(plan: readonly LoaderPlanRow[]): ReadonlyMap<string, readonly string[]> {
  const rows = new Map<string, readonly string[]>();
  for (const row of plan) {
    if (row.kind !== 'disk') continue; // core 行结构性无 grants 申请面
    const declared = [...new Set(nodeBuiltinsOf(row.manifest))].sort();
    if (declared.length === 0) continue; // 无声明零参与——不建空账位
    // 授予载体两维分立（03 §4.2）：写根维启用行在场即授予；本维 opens 位
    // 显式开门才授予（维整域单枚粒度）——试件行动作即授予（见上注）
    const opened = row.id === QUICK_TEST_ROW_ID || (row.opens?.includes('grants.node-builtins') ?? false);
    rows.set(row.id, opened ? declared : []);
  }
  return rows;
}

/**
 * boot 序 plugin/grants 幂等落（05 §1.1 行 80 写根交集族——①段一；R3 扩
 * nodeBuiltins 维；律同 recordPluginOpensDiff）：以装载账为当前授予面，与
 * 审计流尾最近一条本词（per 插件——fold = 尾条 = 该插件当前有效授予面）
 * diff，**有变才落**。diff 键 = anchor+roots+nodeBuiltins **三元组**（锚形
 * 切换/写根变迁/内建生效集变迁皆是授予面变迁——如实入账；nodeBuiltins
 * 比对归一缺席 ≡ []，写式区分三态见下）。
 * nodeBuiltins 写式三态（R3——值语义：缺席 = 无声明、[] = 收口形、非空 =
 * 生效集）：①现声明 → 恒写键（值 = 生效集快照，空数组 = 已声明未开门）；
 * ②现无声明 + 尾条非空 → 写 `[]`（撤声明/撤开门收口形）；③现无声明 +
 * 尾条空 → 键缺席（无声明零参与——不为未声明维造键）。
 * 撤位（行删除/换装/拒载/禁用——计划面缺席）且尾条任一维非空 → 落收口形
 * （roots 恒 `[]`；nodeBuiltins 按三态②③——尾条非空才写 `[]`）；已空幂等
 * 不重放。空面首记不落：无记录 ≡ 空面（两维同判——roots 与 nodeBuiltins
 * 皆空不落），`[]` 笔恒为收口形而非首记基线（不为从未获交集的插件造基线
 * 噪声）。锚形沿用尾条记入撤位笔（插件已不在场无现锚可记——账读作「其
 * 最后锚形下的授予面已清零」）。集合语义比对（排序后逐位）。历史尾条只扫
 * 近期窗（listRecent 帽 100——opens 同律）。单写者 = 装配根装载序（audit
 * 流单写者律——插件面零写入位）。
 * @param audit 审计流面（读写两用——尾读建 per 插件最新账，diff 后落账）
 * @param accounts 装载账（调用方已滤试件行——不变式 1 零落盘面）
 */
export function recordPluginGrantsDiff(audit: AuditFace, accounts: readonly PluginGrantsAccount[]): void {
  // 尾读 → per 插件最新账面（listRecent id 降序——首见即最新；词形防御只防库被手编）
  const latest = new Map<
    string,
    { anchor: PluginGrantsAnchor; roots: readonly string[]; nodeBuiltins: readonly string[] }
  >();
  for (const row of audit.listRecent()) {
    if (row.type !== 'plugin/grants') continue;
    const pluginId = row.data['pluginId'];
    const anchor = row.data['anchor'];
    const roots = row.data['roots'];
    if (typeof pluginId !== 'string' || (anchor !== 'plugin-dir' && anchor !== 'workspace') || !Array.isArray(roots)) {
      continue;
    }
    if (!latest.has(pluginId)) {
      // nodeBuiltins 维坏形条目滤 string 面（缺席 ≡ []——归一比对形）
      const rawNode = row.data['nodeBuiltins'];
      const nodeBuiltins = Array.isArray(rawNode)
        ? rawNode.filter((n): n is string => typeof n === 'string').sort()
        : [];
      latest.set(pluginId, {
        anchor,
        roots: roots.filter((r): r is string => typeof r === 'string').sort(),
        nodeBuiltins,
      });
    }
  }
  // 有变才落：当前面（去重排序——尾条形稳定）vs 尾条（anchor+roots+nodeBuiltins 三元组）
  const current = new Map(
    accounts.map((a) => {
      const effective = a.nodeBuiltins ?? [];
      return [
        a.pluginId,
        {
          anchor: a.anchor,
          roots: [...new Set(a.roots)].sort(),
          nodeBuiltins: [...new Set(effective)].sort(),
          declared: a.nodeBuiltins !== undefined, // 账面键在场 = 有声明（写式三态判别位）
        },
      ] as const;
    }),
  );
  for (const [pluginId, cur] of current) {
    const prev = latest.get(pluginId);
    if (prev === undefined) {
      // 空面首记不落（两维同判——无记录 ≡ 空面，[] 笔恒为收口形非首记基线）
      if (cur.roots.length > 0 || cur.nodeBuiltins.length > 0) {
        audit.append('plugin/grants', {
          pluginId,
          anchor: cur.anchor,
          roots: cur.roots,
          // 写式三态：首记形——现声明恒写键（值 = 生效集），现无声明键缺席
          ...(cur.declared ? { nodeBuiltins: cur.nodeBuiltins } : {}),
        });
      }
      continue;
    }
    const same =
      prev.anchor === cur.anchor &&
      prev.roots.length === cur.roots.length &&
      cur.roots.every((r, i) => prev.roots[i] === r) &&
      prev.nodeBuiltins.length === cur.nodeBuiltins.length &&
      cur.nodeBuiltins.every((n, i) => prev.nodeBuiltins[i] === n);
    if (!same) {
      audit.append('plugin/grants', {
        pluginId,
        anchor: cur.anchor,
        roots: cur.roots,
        // 写式三态：现声明恒写键；现无声明 + 尾条非空 = 撤声明收口形显式 [];
        // 现无声明 + 尾条空 = 键缺席（未声明维不造键）
        ...(cur.declared
          ? { nodeBuiltins: cur.nodeBuiltins }
          : prev.nodeBuiltins.length > 0
            ? { nodeBuiltins: [] }
            : {}),
      });
    }
  }
  // 撤位收口：曾记账而今不在账面，且尾条任一维非空（已空则幂等不再落）
  for (const [pluginId, prev] of latest) {
    if (!current.has(pluginId) && (prev.roots.length > 0 || prev.nodeBuiltins.length > 0)) {
      audit.append('plugin/grants', {
        pluginId,
        anchor: prev.anchor,
        roots: [],
        // 尾条 nodeBuiltins 非空才写收口形（尾条空则键缺席——未声明维不造键）
        ...(prev.nodeBuiltins.length > 0 ? { nodeBuiltins: [] } : {}),
      });
    }
  }
}

/**
 * 生命周期五词 boot diff 补播（05 §1.1 生命周期归因面行——audit 落账批
 * 写点②）：对计划面全行（含 core: 行）以审计流尾最近态 diff，有变才落。
 *
 * 「用户手改 enabled.yaml」与「用户按 CLI 命令」同链可审计——CLI 人面
 * 成功尾已落账（写点①），本补播只兜文件面漂移（手编/外部工具改行）；
 * 与 plugin/opens diff 同幂等律：稳态零落，重启不重放。
 *
 * 态域三值：enabled / disabled / absent——
 *  - 审计尾态 fold：listRecent（id 降序）per id 三词（mounted/unmounted/
 *    toggled）首见即最新：mounted→enabled、unmounted→absent、toggled→
 *    disabled 位判别（true|false 双态——审计词形独立于行形）；
 *  - 计划面现态：行在场按 disabled === true 判、行缺席 = absent；
 *  - **core: 基线态**：无记录的 id——core: 前缀按 enabled 算（内置全启，
 *    防首启全 core: 件落 mounted 噪声——与 opens diff「不为从未开门的
 *    插件造基线噪声」同哲学）；非 core 按未上场算。
 *
 * diff 五形（动作序列还原）：
 *  absent→enabled 落 mounted；absent→disabled 落 mounted + toggled{true}
 *  （手编一步到位 = 命令两步的序列等价）；enabled↔disabled 落 toggled
 *  双态；在场→absent 落 unmounted；一致零落。core: 件计划面缺席（宿主
 *  侧官件裁撤——结构性恒在计划面，缺席非用户动作）不落账防噪声。
 * @param audit 审计流面（读写两用——尾读建 per id 最近态，diff 后落账）
 * @param rows 计划面全行（含 core: 行——本账与 opens diff 排除 core: 分立）
 */
export function recordPluginLifecycleDiff(audit: AuditFace, rows: readonly { id: string; disabled: boolean }[]): void {
  // 尾读 → per id 三词最近态（首见即最新；坏形条目无视——同 opens diff 词形防御律）
  const latest = new Map<string, 'enabled' | 'disabled' | 'absent'>();
  for (const row of audit.listRecent()) {
    if (row.type !== 'plugin/mounted' && row.type !== 'plugin/unmounted' && row.type !== 'plugin/toggled') {
      continue;
    }
    const id = row.data['id'];
    if (typeof id !== 'string' || latest.has(id)) continue;
    if (row.type === 'plugin/unmounted') latest.set(id, 'absent');
    else if (row.type === 'plugin/mounted') latest.set(id, 'enabled');
    else {
      const disabled = row.data['disabled'];
      if (disabled !== true && disabled !== false) continue; // 坏形跳过（不建态）
      latest.set(id, disabled ? 'disabled' : 'enabled');
    }
  }
  // 计划面现态 + diff 落账（循环域 = 计划面 ∪ 尾态 id 集——两侧单边差都覆盖）
  const planState = new Map(rows.map((r) => [r.id, r.disabled ? ('disabled' as const) : ('enabled' as const)]));
  for (const id of new Set([...planState.keys(), ...latest.keys()])) {
    const auditState = latest.get(id) ?? (id.startsWith('core:') ? 'enabled' : 'absent');
    const current = planState.get(id);
    if (current === undefined) {
      if (!id.startsWith('core:') && auditState !== 'absent') {
        audit.append('plugin/unmounted', { id });
      }
      continue;
    }
    if (auditState === current) continue; // 一致零落（幂等）
    if (auditState === 'absent') {
      audit.append('plugin/mounted', { id });
      if (current === 'disabled') audit.append('plugin/toggled', { id, disabled: true });
    } else {
      audit.append('plugin/toggled', { id, disabled: current === 'disabled' });
    }
  }
}

/**
 * enabled.yaml 读侧（§5.3）。缺席 = 全 core: 内置态（含 memory 形——无数据
 * 目录同缺席语义）；损坏 = fail-loud 拒启给修复指引（删除文件即回内置态）。
 *
 * 返回行集 + 顶层 doors 段（开门制扩展批 2026-09-09——模型道高危面授予段；
 * 缺席 = 空数组）。导出消费位 = /reload 预检（03 §5.7 档①——plugin-reload
 * preflight 真源）：同一函数先于回卷跑一遍，校验失败即拒换——预检与装载读侧
 * 恒一致（单源，结构性不存在「预检过装载拒」的第二判据）。
 */
export function readEnabledRows(
  dataDir: string | null,
  fs: PluginBootFs,
): { readonly rows: readonly EnabledRow[]; readonly doors: readonly string[] } {
  if (dataDir === null) return { rows: [], doors: [] };
  const path = enabledYamlPath(dataDir);
  const text = fs.read(path);
  if (text === null) return { rows: [], doors: [] }; // 缺席 = 全 core: 内置态
  let doc: unknown;
  try {
    doc = parseYaml(text);
  } catch (err) {
    throw new BaseError(
      'PLUGIN_ROW_INVALID',
      `启用清单损坏（${path}）：${err instanceof Error ? err.message : String(err)}——修复或删除该文件后重启（删除即回全 core: 内置态）`,
      { cause: err },
    );
  }
  const result = parseEnabledRows(doc);
  if (!result.ok) {
    throw new BaseError(
      'PLUGIN_ROW_INVALID',
      `启用清单校验失败（${path}）：${result.message}——修复指引：顶层 { plugins: [{ id, config?, disabled?, opens? }], doors?: [...] }；删除文件即回全 core: 内置态`,
    );
  }
  return { rows: result.rows, doors: result.doors };
}

/**
 * 装机账本条目（读侧最小面——installPath + inject 预收割位；完整条目形归
 * §5.4 install 批）。inject 位消费：resolveDiskRow 透传入计划行（66 轮件G
 * ——磁盘插件行 Kahn 排序的 inject 信号唯一来自账本预收割位）。
 */
interface LedgerEntryLike {
  readonly installPath?: unknown;
  readonly inject?: unknown;
}

/**
 * 装机账本读侧（§5.4 尾：损坏 = warn 点名 + 空账本降级——账本是装机面非
 * 真相源，残缺不拦启动）。容器形宽容两式：条目数组形〔示例形——条目自带
 * id 字段〕/ id 键映射形；写侧定形归 install 批。
 */
function readLedger(
  dataDir: string | null,
  fs: PluginBootFs,
  warn: (message: string) => void,
): Readonly<Record<string, LedgerEntryLike>> {
  if (dataDir === null) return {};
  const path = join(dataDir, 'plugins', 'ledger.json');
  const text = fs.read(path);
  if (text === null) return {};
  const degrade = (reason: string): Readonly<Record<string, LedgerEntryLike>> => {
    warn(`装机账本损坏（${path}）：${reason}——空账本降级（仅告警不阻断装机面）`);
    return {};
  };
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch (err) {
    return degrade(`坏 JSON（${err instanceof Error ? err.message : String(err)}）`);
  }
  const out: Record<string, LedgerEntryLike> = {};
  if (Array.isArray(doc)) {
    for (const entry of doc) {
      if (typeof entry !== 'object' || entry === null || typeof (entry as { id?: unknown }).id !== 'string') {
        return degrade('数组条目形含非带 id 对象');
      }
      out[(entry as { id: string }).id] = entry as LedgerEntryLike;
    }
    return out;
  }
  if (typeof doc === 'object' && doc !== null) {
    for (const [id, entry] of Object.entries(doc as Record<string, unknown>)) {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        return degrade(`条目 ${id} 非对象`);
      }
      out[id] = entry as LedgerEntryLike;
    }
    return out;
  }
  return degrade('顶层非数组/对象');
}

/** 计划合成产物（plan 交装载管线；synthesisFailures = 档②行——装载未达） */
interface PlanSynthesis {
  readonly plan: readonly LoaderPlanRow[];
  readonly synthesisFailures: readonly FailedPlugin[];
}

/**
 * 计划合成（§5.3 合成纪律）：core 注册表全进计划（内置全启不占用户行）；
 * 用户行 core: 同名行字段级后写胜出；用户磁盘行走账本解析。core: 行无注册
 * 表成员 = 合成失败（引用了未编入件——版本不符提示）。
 */
function synthesizePlan(input: {
  readonly rows: readonly EnabledRow[];
  readonly corePlugins: readonly CorePluginReference[];
  readonly dataDir: string | null;
  readonly ledger: Readonly<Record<string, LedgerEntryLike>>;
  readonly fs: PluginBootFs;
}): PlanSynthesis {
  const plan: LoaderPlanRow[] = [];
  const synthesisFailures: FailedPlugin[] = [];
  const coreByName = new Map<string, CorePluginReference>();
  for (const ref of input.corePlugins) coreByName.set(`core:${ref.name}`, ref);
  const overlaid = new Set<string>(); // 用户行已覆盖的 core: 行 id

  // core: 内置全启（注册序即计划序）+ 用户行字段级 overlay
  for (const [id, ref] of coreByName) {
    const overlay = input.rows.find((row) => row.id === id);
    if (overlay === undefined) {
      plan.push({ kind: 'core', id, reference: ref });
      continue;
    }
    overlaid.add(id);
    // 字段级后写胜出（§5.3）：用户行省略的字段沿用内置值；config 整值替换非合并
    plan.push({
      kind: 'core',
      id,
      reference: ref,
      ...(overlay.config !== undefined ? { config: overlay.config } : {}),
      ...(overlay.disabled !== undefined ? { disabled: overlay.disabled } : {}),
    });
  }

  // 用户行：core: 未注册名拒；磁盘行走账本解析
  // B4：磁盘行旗标撞名账（装载序单册——跨插件执法位）
  const diskFlagOwners = new Map<string, string>();
  for (const row of input.rows) {
    if (overlaid.has(row.id)) continue; // 已并入 core overlay 腿
    if (row.id.startsWith('core:')) {
      synthesisFailures.push({
        id: row.id,
        code: 'PLUGIN_LOAD_FAILED',
        message: `官方插件 ${row.id} 不在本版本内置清单（版本不符或未编入）——请移除该行或核对插件名`,
      });
      continue;
    }
    // B4：磁盘行旗标撞名账共享单册（装载序聚合——先装者占位、后装者拒）
    const resolved = resolveDiskRow(row, input.dataDir, input.ledger, input.fs, diskFlagOwners);
    if ('failure' in resolved) synthesisFailures.push(resolved.failure);
    else plan.push(resolved.spec);
  }
  return { plan, synthesisFailures };
}

/**
 * 快速试件合成行 id（--plugin-file——03 §7）：装载计划**保留字**、非插件
 * 身份位——合法插件 id 字符集（小写字母起头）结构性不含下划线起头形，恒
 * 不与任何已装/内置插件撞名（单文件形的隐式清单 id 即此值，结构性免检）。
 */
export const QUICK_TEST_ROW_ID = '_quick_test';

/**
 * 快速试件行解析（03 §7 八不变式之 3/6 的机器落点——两形路径 + 撞名拒启）。
 *
 * 目录形 = 路径下有 package.json：真清单过 parseManifest（official:false——
 * 与磁盘行同判据同律，坏形 fail-loud 拒启不静默隔离；试件是显式指定物，
 * 坏形当场红比行级隔离更指向根因）。撞名检查对象 = 试件清单声明 id vs
 * 计划面全体行 id ∪ 磁盘行清单 id（装载身份位与呈现位两锚都护——冒名
 * 顶替拒启）。单文件形 = 路径本身可读的裸入口：宿主合成隐式清单（entry
 * 定死该文件、id = 保留字——合法插件结构性不可能持此名）。两形皆不中 =
 * fail-loud（message 指路两形）。
 */
function resolveQuickTestRow(pluginFile: string, plan: readonly LoaderPlanRow[], fs: PluginBootFs): DiskPluginSpec {
  const abs = resolve(pluginFile);
  const pkgText = fs.read(join(abs, 'package.json'));
  if (pkgText !== null) {
    // 目录形：真清单判据（未知键/坏形/secret 明文拒同磁盘行全套执法）
    let pkg: unknown;
    try {
      pkg = JSON.parse(pkgText);
    } catch (err) {
      throw new BaseError(
        'PLUGIN_ROW_INVALID',
        `--plugin-file 试件 package.json 非合法 JSON（${abs}）：${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const parsed = parseManifest(pkg, { official: false });
    if (!parsed.ok) {
      throw new BaseError('PLUGIN_ROW_INVALID', `--plugin-file 插件清单格式不对（${abs}）：${parsed.message}`);
    }
    const manifest = parsed.manifest;
    // grants 深校验（①段一四拒 + R3 第二维三拒——试件行同磁盘行执法面全套，坏形 fail-loud 拒启）
    const grantsReject = validateWritableRootsDeep(writableRootsOf(manifest), manifest.id);
    if (grantsReject !== null) {
      throw new BaseError('PLUGIN_ROW_INVALID', `--plugin-file 插件清单格式不对（${abs}）：${grantsReject}`);
    }
    const nodeReject = validateNodeBuiltinsDeep(nodeBuiltinsOf(manifest), manifest.id);
    if (nodeReject !== null) {
      throw new BaseError('PLUGIN_ROW_INVALID', `--plugin-file 插件清单格式不对（${abs}）：${nodeReject}`);
    }
    const takenIds = new Set<string>([
      ...plan.map((row) => row.id),
      ...plan.flatMap((row) => (row.kind === 'disk' ? [row.manifest.id] : [])),
    ]);
    if (takenIds.has(manifest.id)) {
      throw new BaseError(
        'PLUGIN_ROW_INVALID',
        `--plugin-file 插件重名：清单声明 id "${manifest.id}" 与已安装或内置插件重名（加载计划中已有同 id）——请修改 package.json 的 name/berryAgent.id 后重试`,
      );
    }
    return { kind: 'disk', id: QUICK_TEST_ROW_ID, manifest, pluginDir: abs };
  }
  // 单文件形：路径本身可读 = 裸入口文件（宿主合成隐式清单——装载全程身份
  // 仍 row.id 保留字，manifest.id 仅合成件内位）
  if (fs.read(abs) !== null) {
    const entry = basename(abs);
    const manifest: PluginManifest = {
      id: QUICK_TEST_ROW_ID,
      label: QUICK_TEST_ROW_ID,
      entry,
      entryPlan: { kind: 'entry-file', entry },
    };
    return { kind: 'disk', id: QUICK_TEST_ROW_ID, manifest, pluginDir: dirname(abs) };
  }
  throw new BaseError(
    'PLUGIN_ROW_INVALID',
    `--plugin-file 路径不存在（${abs}）：应为真实存在的插件目录（含 package.json）或单文件入口（.js/.mjs/.ts）`,
  );
}

/** 磁盘行解析产物（两态——成功入计划/失败进档②面） */
type DiskResolution = { readonly spec: DiskPluginSpec } | { readonly failure: FailedPlugin };

/**
 * 磁盘行账本解析（§5.4 boot 读侧消费）：installPath（绝对直用/相对 join
 * 数据目录）→ 装机目录 package.json 过清单校验（official:false）。三失败态
 * （账本缺席/目录不可读/清单坏形）皆行级隔离降级——v1 有意沿用两码分流
 * （PLUGIN_LOAD_FAILED/PLUGIN_SHAPE_INVALID——行级隔离语义已足，新码
 * 无消费面）。
 */
function resolveDiskRow(
  row: EnabledRow,
  dataDir: string | null,
  ledger: Readonly<Record<string, LedgerEntryLike>>,
  fs: PluginBootFs,
  /** B4 旗标撞名账（跨插件聚合位——装载序单册；core 引用无 flags 不入账） */
  flagOwners: Map<string, string> = new Map(),
): DiskResolution {
  if (dataDir === null) {
    return {
      failure: {
        id: row.id,
        code: 'PLUGIN_LOAD_FAILED',
        message: 'memory 形无安装记录——用户磁盘行不可解析（:memory: 诊断同构只装 core:）',
      },
    };
  }
  // 只认自有键（收官复审扫尾批冷读清偿）：插件 id 词法允许 constructor——普通对象下标查出原型链成员
  // 会绕过「无此 id」判、错报「记录格式异常」
  const entry = Object.hasOwn(ledger, row.id) ? ledger[row.id] : undefined;
  if (entry === undefined) {
    return {
      failure: {
        id: row.id,
        code: 'PLUGIN_LOAD_FAILED',
        message: '安装记录无此 id——先 install 再启用，或从启用清单移除该行',
      },
    };
  }
  const rawPath = entry.installPath;
  if (typeof rawPath !== 'string' || rawPath.length === 0) {
    return {
      failure: {
        id: row.id,
        code: 'PLUGIN_LOAD_FAILED',
        message: '安装记录缺少路径 installPath——记录格式异常，重新安装可修复',
      },
    };
  }
  // 解析序：绝对直用（local 源表示）；相对 join 数据目录（npm/git 源表示）
  const pluginDir = isAbsolute(rawPath) ? rawPath : join(dataDir, rawPath);
  const pkgText = fs.read(join(pluginDir, 'package.json'));
  if (pkgText === null) {
    return {
      failure: {
        id: row.id,
        code: 'PLUGIN_LOAD_FAILED',
        message: `安装目录不可读（${pluginDir} 无 package.json）——重装可修复`,
      },
    };
  }
  let pkg: unknown;
  try {
    pkg = JSON.parse(pkgText);
  } catch (err) {
    return {
      failure: {
        id: row.id,
        code: 'PLUGIN_LOAD_FAILED',
        message: `安装目录 package.json 格式异常（${pluginDir}）：${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }
  const manifestResult = parseManifest(pkg); // 用户插件缺省 official:false
  if (!manifestResult.ok) {
    return {
      failure: {
        id: row.id,
        code: manifestResult.code,
        message: `清单校验失败（${pluginDir}）：${manifestResult.message}`,
      },
    };
  }
  // grants 深校验（03 §4.2——①段一四拒 + R3 第二维三拒；浅校验只覆 string[] 形状）：
  // 拒载行级隔离（03 §5.4/§5.7 两码分流沿用 PLUGIN_SHAPE_INVALID）+ 拒载零审计
  const grantsReject = validateWritableRootsDeep(writableRootsOf(manifestResult.manifest), row.id);
  if (grantsReject !== null) {
    return {
      failure: {
        id: row.id,
        code: 'PLUGIN_SHAPE_INVALID',
        message: `清单校验失败（${pluginDir}）：${grantsReject}`,
      },
    };
  }
  const nodeReject = validateNodeBuiltinsDeep(nodeBuiltinsOf(manifestResult.manifest), row.id);
  if (nodeReject !== null) {
    return {
      failure: {
        id: row.id,
        code: 'PLUGIN_SHAPE_INVALID',
        message: `清单校验失败（${pluginDir}）：${nodeReject}`,
      },
    };
  }
  // —— B4 旗标执法①②（03 §1.2 执法四钉的装载期半边）：宿主词保留 +
  // 跨插件撞名（后装载者拒 + 报文点名既有者〔N-4〕；执法位在装载序而非
  // parseManifest——单清单形状归 manifest 纯函数、跨件聚合归此处）
  if (manifestResult.manifest.flags !== undefined) {
    const hostWords = new Set(HOST_FLAG_WORDS);
    for (const flag of manifestResult.manifest.flags) {
      if (hostWords.has(flag.name)) {
        return {
          failure: {
            id: row.id,
            code: 'PLUGIN_SHAPE_INVALID',
            message: `清单校验失败（${pluginDir}）：旗标 --${flag.name} 与宿主旗标重名（宿主词保留——防插件劫持宿主词位）`,
          },
        };
      }
      const existingOwner = flagOwners.get(flag.name);
      if (existingOwner !== undefined) {
        return {
          failure: {
            id: row.id,
            code: 'PLUGIN_SHAPE_INVALID',
            message: `清单校验失败（${pluginDir}）：旗标 --${flag.name} 与插件 ${existingOwner} 声明重名（命名律族——后装载者拒，改名或协调）`,
          },
        };
      }
      flagOwners.set(flag.name, row.id);
    }
  }
  const spec: DiskPluginSpec = {
    kind: 'disk',
    id: row.id,
    manifest: manifestResult.manifest,
    pluginDir,
    ...(row.config !== undefined ? { config: row.config } : {}),
    ...(row.disabled !== undefined ? { disabled: row.disabled } : {}),
    // 开门授予位透传（批 U2 读侧——值域已过 parseEnabledRows 行校验，此处零复验）
    ...(row.opens !== undefined ? { opens: row.opens } : {}),
    // inject 预收割位透传（66 轮件G——§5.4 照 opens 现形条件展开）：排序位
    // （Kahn）信号唯一来自账本；读侧消毒照 declaredEvents 宽容形——账本是
    // 手编面，数组滤逐项 string 才透传，缺席/坏形视零 inject 排序（两段式
    // 不变：排序位尽力、装载位执法——模块内 inject 真实执法在装载步）
    ...(Array.isArray(entry.inject) ? { inject: entry.inject.filter((v): v is string => typeof v === 'string') } : {}),
  };
  return { spec };
}

/**
 * fs 面适配（PluginBootFs → BootFailuresFs）：read/write 同构直转；锁原语/
 * 原子写四腿透传注入位、缺席折真盘直连（75 轮件4——生产真路径真盘锁同效；
 * 内存测试桩供位后假路径锁走内存）。真盘四腿单源 = createBootFailuresFs。
 */
function toBootFailuresFs(fs: PluginBootFs): BootFailuresFs {
  const disk = createBootFailuresFs();
  return {
    read: fs.read,
    write: fs.write,
    openExclusive: fs.openExclusive ?? disk.openExclusive,
    unlink: fs.unlink ?? disk.unlink,
    mkdir: fs.mkdir ?? disk.mkdir,
    rename: fs.rename ?? disk.rename,
  };
}

/**
 * 插件旗标声明集零 boot 读侧（B4——03 §1.2「注入形」：main 分派层在
 * parseCli 前同步读取，喂受理集参数〔S-11：parseCli 纯函数性不破〕）。
 *
 * 判定源（S-12）：装机账本 manifest（installPath → package.json
 * berryAgent.flags）× 启用清单行未禁用——core: 件 v1 无清单声明位结构性
 * 无 flags（不在此面；装载计划同源语义）。撞名/宿主词保留的**装载期执法**
 * 在 bootPlugins（本读侧 first-wins 不拒——CLI 受理集只取先到者，装载期
 * 才是 fail-loud 正口）。坏形行静默跳过（装载期自会响亮拒——此处是受理
 * 面非执法面）。
 */
export function readDeclaredPluginFlags(
  dataDir: string | null,
  fs: PluginBootFs,
): ReadonlyMap<string, 'boolean' | 'string'> {
  const types = new Map<string, 'boolean' | 'string'>();
  if (dataDir === null) return types;
  const { rows } = readEnabledRows(dataDir, fs);
  const ledger = readLedger(dataDir, fs, () => undefined); // 受理面静默——执法在装载期
  for (const row of rows) {
    if (row.disabled === true) continue; // 禁用行旗标不在受理集（S-12 判定源）
    // 只认自有键（收官复审扫尾批冷读清偿，与 resolveDiskRow 对称——读面同一张账本一律自有键）
    const entry = Object.hasOwn(ledger, row.id) ? ledger[row.id] : undefined;
    const rawPath = entry?.installPath;
    if (typeof rawPath !== 'string' || rawPath.length === 0) continue;
    const pluginDir = isAbsolute(rawPath) ? rawPath : join(dataDir, rawPath);
    const pkgText = fs.read(join(pluginDir, 'package.json'));
    if (pkgText === null) continue;
    let pkg: unknown;
    try {
      pkg = JSON.parse(pkgText);
    } catch {
      continue; // 坏形——装载期响亮拒，受理面跳过
    }
    const parsed = parseManifest(pkg, { official: false });
    if (!parsed.ok) continue;
    for (const flag of parsed.manifest.flags ?? []) {
      if (!types.has(flag.name)) types.set(flag.name, flag.type); // first-wins
    }
  }
  return types;
}
