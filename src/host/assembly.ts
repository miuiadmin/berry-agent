/**
 * host/assembly — 宿主装配序公共段（批 12f-3；07 §5 dump-config `:memory:`
 * 同构纪律的码面承载件——纪律原文：「禁 fork 诊断侧门——不许为『只打印不
 * 落库』写第二条装配路径，必须复用同一运行时装配入口」）。
 *
 * 从 tui-entry 抽出装配序前段（TUI 入口与 dump-config / plugins list 诊断
 * 命令**同一合成代码路径**——本件是唯一装配序真源，诊断命令只换运行时形
 * 〔memory 同构诊断形：真数据目录读侧 + 主库 :memory: + 不占活跃标记〕，
 * 不换代码路径）：pluginCounts 披露匣 → 运行时组装（单活跃机 + 开库
 * fail-loud）→ logger（--debug 让位律）→ 共享根作用域/事件总线 →
 * conversation 栈五层 → 插件装载（enabled.yaml 读侧 + core: 注册表 +
 * 装载管线全跑）→ 披露匣回写。
 *
 * 失败三档归一 {ok:false}（不抛——呈报面归调用方）：
 *  - 运行时组装失败（单活跃机拒入/开库失败）= 干净退出档退 1（运行时未
 *    建成，无资源待收——不写 crash.log）；
 *  - 启用清单损坏 PLUGIN_ROW_INVALID = 用户可自修配置错退 1（同干净退出
 *    档——message 已含修复指引；运行时先收口再返回）；
 *  - 意外异常 = 崩溃取证档（crash.log 已在收口前写入——memory 形内建跳过；
 *    crashed: true 供调用方区分文案前缀，不再重复取证）。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';

import {
  BaseError,
  JOB_LEDGER_END_EVENT,
  JOB_LEDGER_START_EVENT,
  parseCommandArgs,
  parseEventSource,
} from '../contracts/index.js';
import type { JobEndEventData, JobEntry, SessionEvent } from '../contracts/index.js';
import type { SessionLog } from '../session/index.js';
import type { UiRewindActions, UiRewindEntry } from '../contracts/index.js';
import { EventDispatch, LogLevelState, Scope, canonicalWorkspaceRoot, createLogger } from '../context/index.js';
import type { Logger, Scope as ScopeType } from '../context/index.js';
import type { Provider } from '../llm/index.js';
import {
  createCustomChannelProvider,
  builtinProviderIds,
  SUBAGENT_RESERVE_THRESHOLD,
  unregisterCustomProviderDef,
} from '../llm/index.js';
import { llmTextOf } from '../../plugins/memory/index.js';
import type { MemoryLlmFace } from '../../plugins/memory/index.js';
import type { GoalSummarizerFace } from '../../plugins/goal/index.js';
import type { GoalService } from '../../plugins/goal/index.js';
import type { RewindForkFace, SessionContextFace } from '../../plugins/checkpoint/index.js';
import type { ObsNotifyFace } from '../../plugins/obs/index.js';
import { gitSummary } from '../../plugins/exec/index.js';
import type { GitSummary, SpawnPipeline } from '../../plugins/exec/index.js';
import type {
  ApprovalPolicyMode,
  SandboxMode,
  ToolPolicyDraft,
  ToolPolicyEntry,
  ToolPolicyPersistResult,
} from '../safety/index.js';
import { autoApproveStartupNoticeFor, DEFAULT_APPROVAL_POLICY } from '../safety/index.js';
import {
  DEFAULT_SUBAGENT_PROVIDER,
  createJobRegistry,
  createSubagentService,
  provideJobsService,
  reconcileJobLedger,
} from '../../plugins/subagent/index.js';
import type { JobLedgerAdapter } from '../../plugins/subagent/index.js';
import { createDirProvider, formatSkillInvocation, normalizeSkillPath } from '../../plugins/skills/index.js';
import type { SkillsRegistry } from '../../plugins/skills/index.js';
import { createSsrfGuardedFetch, pinnedFetch } from '../../plugins/web/index.js';

import { appendToolPolicyEntry, readToolPolicy, toolPolicyEntryOf } from './tool-policy-store.js';
// 会话内审批策略来源词表（/approval status 来源词——04 §9 L352 ①；两装配面同源）
import { APPROVAL_POLICY_SESSION_SOURCE_WORDS } from './session-tier-copy.js';
import { readHostSettings } from './settings-store.js';
import { APPROVAL_USAGE, parseApprovalArgv, runApprovalCommand, type ApprovalStatusFace } from './approval-cmd.js';
import { createCorePlugins, startSchedulerClock } from './core-plugins.js';
import type { GoalFace, SubagentLayerResyncHook } from './core-plugins.js';
// crash-loop 守卫判定件（04 §5 无人值守深化批——boot 史单键判序 + clean 退出标记）
import { judgeBootGuard, markCleanExit } from './boot-guard.js';
import type { BootGuardStore } from './boot-guard.js';
import { createSessionsFace } from './sessions-face.js';
import { createSandboxDisclosureSource } from './disclosure.js';
import type { ConversationStack } from './conversation-stack.js';
import { createConversationStack } from './conversation-stack.js';
// B3 联动腿装配 seam 工厂（04 §3.3 条 8——authFamily/refreshNow/notify 三注入单点）
import { createHostAuthRefreshSeam } from './auth-refresh-seam.js';
import type { RefreshChainHandle } from '../../plugins/credentials/index.js';
import type { CredentialChangedPayload, CredentialsCommandStore } from '../../plugins/credentials/index.js';
import { SESSION_LIFECYCLE_EVENT, APPROVAL_SETTLED_EVENT, appendForkLineageNotice } from '../conversation/index.js';
import type { AgentService, ControlCaller } from '../conversation/index.js';
import {
  AGENT_SERVICE_NAME,
  foldSessionApprovalPolicy,
  foldSessionSandboxMode,
  lastSessionApprovalPolicyEntry,
} from '../conversation/index.js';
// 工具渲染器注册表受理真源（收官批③——ctx.ui.registerRenderer 委派位；与
// TUI 消费位 lookupToolRenderer 同册两钉——channels 模块级单册）
import { foldErrorText, formatTokensCompact, registerToolRenderer } from '../channels/index.js';
import { createWorktreeService } from '../tools/index.js';
import type { CorePluginReference } from './loader.js';
import { hostPackageRoot } from './loader.js';
import { createHookDispatchGuard } from './hook-dispatch-guard.js';
import { enabledYamlPath, parseEnabledRows } from './manifest.js';
import type { PluginBootHandle, PluginUnloadReceipt } from './plugin-boot.js';
import { bootPlugins, defaultFs, readEnabledRows } from './plugin-boot.js';
import { createPluginReloader, emptyRollbackReceipt, rollbackFromReport } from './plugin-reload.js';
import type { PluginReloader } from './plugin-reload.js';
import { PLUGINS_CMD_USAGE, runPluginsCommand } from './plugins-command.js';
import { lastResponseMarkdownOf, runSessionExportCommand, SESSION_EXPORT_USAGE } from './session-export.js';
import { COMPACT_USAGE, runCompactCommand } from './compact-cmd.js';
import { PLAN_USAGE, runPlanCommand } from './plan-cmd.js';
import { runPluginConfigForm } from './plugins-config.js';
import { DOORS_USAGE, parseDoorsArgv, runDoorsCommand } from './doors-cmd.js';
import { createDefaultSpawnRunner, createPluginLifecycleTools } from './plugin-tools.js';
import { createPluginStoreFs } from './plugin-store.js';
import type { HostRuntime, HostRuntimeOptions } from './runtime.js';
import { createHostRuntime } from './runtime.js';
import { createIssueSessionFactory } from './issue-session.js';
import { createBudgetBroadcast } from './budget-broadcast.js';
import { createDelegationSessionTracker, createInProcessSubagentProvider } from './subagent-factory.js';
import { budgetAdvisoryMessage } from './budget-advisory.js';
import { TRIGGER_JOB_PARALLEL_LIMIT, TriggerRegistry, createTriggerStarterFactory } from './triggers.js';
// 批 19e HTTP 面族接线：sdk 面工厂（件承载真身）+ issue 并行帽常量 +
// webui 挂载闭包（assembly→webui-bridge→serve-entry→assembly 系声明式
// 函数引用环——顶层零副作用，boot 后才调值，ESM live binding 安全）
import { createSdkHttpFace } from '../../plugins/sdk/index.js';
import { createPluginRouteRegistry } from '../../plugins/sdk/index.js';
import {
  ISSUE_GITHUB_TOKEN_NAME,
  ISSUE_PARALLEL_LIMIT_DEFAULT,
  ISSUE_WEBHOOK_SECRET_NAME,
} from '../../plugins/issue/index.js';
import { HOST_NAMESPACE, createOAuthFlowRegistry } from '../../plugins/credentials/index.js';
// 进程级 durable 审计流面（05 §9 audit_events——U3 批 U3-5 载体真接线）
import { createAuditFace, createInputHistoryFace, createLoadHistoryFace } from '../persist/index.js';
import type { InputHistoryFace } from '../persist/index.js';
import { mountWebuiOnFace } from './webui-bridge.js';

/** 装配阶段词汇（TUI 启动动画「加载 XXX」的骨架刻度——装配序既有边界词汇化） */
export type HostBootStage = 'runtime' | 'stack' | 'plugins' | 'skills' | 'subagents' | 'ready';

/** 装配阶段事件（start/end 两相位 + 可选 detail——如 plugins 尾事件携计数） */
export interface HostBootStageEvent {
  readonly stage: HostBootStage;
  readonly phase: 'start' | 'end';
  readonly detail?: string;
}

/** 装配阶段监听器（启动动画消费面；回调异常由装配根隔离不反噬装配序） */
export type HostBootStageListener = (event: HostBootStageEvent) => void;

/** 装配选项（TUI 入口与诊断命令共用面——runtime 子面透传 createHostRuntime） */
export interface AssembleHostOptions {
  /** 运行时组装选项（dataDir/memory 组合形由此定形：memory+dataDir = 同构诊断形） */
  readonly runtime: Omit<HostRuntimeOptions, 'pluginsProvider'>;
  /** 安全模式（--no-plugins——装载面整跳） */
  readonly noPlugins: boolean;
  /**
   * 快速试件路径（--plugin-file——03 §7 生态启动批 eco-3a）：只管启动期注入
   * `_quick_test` 合成行；/reload 换代 reapply 恒单参调用（本旗标不随换代
   * ——不变式 4：全量重载后试件行不再合成）。与 noPlugins 同给 = 安全模式
   * 优先（bootPlugins 短路在前）。
   */
  readonly pluginFile?: string;
  /** 日志提级（--debug——env 已设时让位律在件内执法） */
  readonly debug: boolean;
  /** 宿主版本（HostFace 物化位） */
  readonly version: string;
  /**
   * 宿主 API 面版本（ag 批 DP2——03 §8.4 定形注④）：**测试注入面**——缺省
   * 恒从宿主 package.json 同文件补读 apiVersion（readHostApiVersion——与
   * readVersion 同文件同源；人工同步纪律消灭）。
   */
  readonly apiVersion?: string;
  /** 初始 provider 集（缺省真 provider 全家桶——与 TUI 入口同路） */
  readonly providers?: readonly Provider[];
  /** 模型标识（缺省 BERRY_AGENT_MODEL 覆盖律——栈内解析） */
  readonly model?: string;
  /** env 面（缺省 process.env——日志级解析与模型覆盖律同源） */
  readonly env?: Record<string, string | undefined>;
  /** 沙箱档位取值器（透传组合根） */
  readonly sandboxMode?: () => SandboxMode;
  /** 沙箱档来源标注（/approval status 呈现——CLI 层胜者由入口注入，如「CLI --read-only」/「CLI --preset open」） */
  readonly sandboxModeSource?: string;
  /**
   * 审批策略档（04 §9 两旋钮之二——四值闭集 ask／on-request／auto-approve／never；
   * CLI --preset/--旗标层胜者；缺省走 settings.json 持久层或代码常量
   * DEFAULT_APPROVAL_POLICY〔2026-12-07 缺省翻档 on-request〕）
   */
  readonly approvalPolicy?: ApprovalPolicyMode;
  /** 审批策略档来源标注（同 sandboxModeSource——/approval status 与 /permissions 审批策略行同源） */
  readonly approvalPolicySource?: string;
  /** 运行时组装后回调（信号/崩溃编舞切运行时本体——main attachRuntime） */
  readonly onRuntime?: (runtime: HostRuntime) => void;
  /** CLI 插件旗标解析值（B4——03 §1.2：入口 parseCli 产物穿线至 bootPlugins → ctx.flags.of） */
  readonly pluginFlags?: ReadonlyMap<string, string | boolean>;
  /** core: 官方件注册表（缺省 CORE_PLUGINS 单源——批 19a 起逐纵切笔入册；测试注入面/诊断覆盖经本位） */
  readonly corePlugins?: readonly CorePluginReference[];
  /**
   * goal 全环服务宿主捕获位透传（s 批——CorePluginHostDeps.goalServiceSink
   * 同形）：批 C-2 起装配根内部恒接 sink（onSettled 折叠腿消费）且与本位
   * 串联——「生产装配恒缺席」旧律随批 C-2 翻档（03 §10.5 U10 ⑥勘正声明；
   * 装配域例外通道律不变——消费经 sink 非插件道 tryGet）；e2e rig 经
   * assembleHostStack 全真链捕获全环 service（provide 投影律下 tryGet 只见
   * 七法——写动词 lifecycle 测试通道）。
   */
  readonly goalServiceSink?: (service: GoalService) => void;
  /** 警示面（缺省 stderr 直写） */
  readonly warn?: (message: string) => void;
  /**
   * 装配阶段回调（TUI 启动动画供数位——三反馈批 D 先行件2）：装配序既有边界
   * 发射六阶段（runtime/stack/plugins/skills/subagents/ready）start/end 两
   * 相位事件（ready 瞬时相位只发 end）。回调异常被装配根 try/catch 隔离降
   * warn（呈现面不反噬装配序——fail-open）。本面只覆盖 assembleHostStack
   * 内段——openStartupSession/backend.start 等装配后段归入口层续调同一
   * 回调（tui-entry 消费）。缺席 = 零行为变化。
   */
  readonly onBootStage?: HostBootStageListener;
  /**
   * 逐插件装载起步回调（loader onPluginStart 的装配根透传位——动画逐插件
   * 行供数：pluginId + 序号 1..N + 初始待装总数）。经 bootPlugins →
   * loadPlugins Kahn 轮每行装载前达；runBoot 每轮调用均供数（/reload 换代
   * 重跑同达——换代期动画呈现属入口层决策）。回调异常同被隔离降 warn。
   * 缺席 = 零行为变化。
   */
  readonly onPluginLoadStart?: (pluginId: string, index: number, total: number) => void;
}

/**
 * 装配失败档（crashed = 意外异常——crash.log 已写，调用方只呈报不取证）。
 * 可选 code = 干净退出档携带的注册码（HOST_DATA_DIR_BUSY/PLUGIN_ROW_INVALID
 * 等——ACP 多连接复用批：调用方按码分派，busy 撞锁者走 socket 代理路而非
 * 直接呈报）。
 */
export interface AssemblyFailure {
  readonly ok: false;
  readonly exitCode: number;
  readonly message: string;
  readonly crashed: boolean;
  readonly code?: string;
}

/** 装配产物（六柄一匣——TUI 段与诊断命令各取所需） */
export interface AssemblySuccess {
  readonly ok: true;
  readonly runtime: HostRuntime;
  readonly logger: Logger;
  readonly dispatch: EventDispatch;
  readonly scope: ScopeType;
  readonly stack: ConversationStack;
  readonly boot: PluginBootHandle;
  /** 披露匣（boot.counts 已回写——运行时披露段每请求重算即见） */
  readonly pluginCounts: { total: number; enabled: number; failed: number };
  /**
   * /reload 编舞器（03 §5.7——busy 排队/失败三档/reloadChain 串行）：TUI
   * 命令面已在本装配根注册（'reload' 词）；本柄外露 = 测试与入口层直驱。
   */
  readonly reloader: PluginReloader;
  /**
   * /rewind 无参选择器开面板槽回填柄（批3——2026-09-30 会话管理命令批）：
   * tui-entry 构造 TUI backend 后置 current（backend.openRewindPicker 绑定
   * 形）；不回填 = 槽恒空（serve/诊断形——件内 handler 无参落 usage 兜底）。
   */
  readonly rewindOpener: {
    current: ((entries: readonly UiRewindEntry[], actions: UiRewindActions) => boolean) | undefined;
  };
  /**
   * `auto-approve` 启动提示（2026-12-07 全自动审批策略值批——04 §9 L350 主控收尾注 ②：
   * boot 解析值 = auto-approve 且沙箱档 ≠ danger 时一行；两形按沙箱档）。装配根只算
   * 不发——**TUI 走既有启动诊断行**（首画后 backend.notify warn）、**无人值守入口写
   * stderr 一行**（run / serve / ACP / MCP——stdout 纯净律），入口各自消费本位；undefined = 不出形。
   */
  readonly approvalPolicyNotice: string | undefined;
  /**
   * 凭证人面写 seam（ob-3 /setup 向导 saveBinding 消费位）：store + 审计
   * 回调与 core:credentials 装配位（credentialsStore/credentialsOnChanged）
   * 同一定义（单源——credentials/changed 审计两写路径平权，03 §10.9 写入
   * 面；audit 单写者律不破——同一闭包表达式）。
   */
  readonly credentialsWrite: {
    readonly store: CredentialsCommandStore;
    readonly onCredentialChanged: (payload: CredentialChangedPayload) => void;
  };
  /**
   * 后台任务注册表只读拉取面（界面美化役批6——UX 批6 A/C 件）：tui-entry
   * 注入 backend.jobs（固定区段帧首拉取 running 快照 + /jobs 副屏开屏全量
   * 快照 + refreshJobs 推送锚重拉）。装配根单源接线——host→channels 经闭包
   * 传值（28 席 DAG 零新边：channels 不 import subagent，注册表真源只经
   * 装配闭包到达呈现面）。
   */
  readonly jobRows: {
    readonly running: () => readonly JobEntry[];
    readonly list: () => readonly JobEntry[];
  };
  /**
   * 分项目输入历史面（2026-10-05 ZCode TUI 对标批 B1——05 §9 input_history
   * / 07 §4.1 呈现面件 2 B1 定形注⑦）：tui-entry 注入 backend.history（种子
   * = recentTexts〔启动锚根〕构造期一次满灌 EditorOptions.historySeed + 写路
   * = record 闭包镜像直写）。装配根单源接线——host→channels 经闭包传值
   * （28 席 DAG 零新边：channels 不 import persist，face 真源只经装配到达）。
   */
  readonly inputHistory: InputHistoryFace;
}

/**
 * obs 通知面装配（03 篇 §10「告警只通知不执法」的唯一出口——经 `channels.notify` 的 obs 源）。
 * token 花销读数的格式化器由本位注入（07 篇 L278 token 计数一律紧凑形 ②(g)：
 * `ObsNotifyFace.formatTokens` 必填；格式化单源在 channels，obs 件 deps 不新增边——
 * 宿主装配位带到位；缺省回退字面量在 core-plugins 取恒等形）。
 */
export function obsNotifyFaceOf(channels: {
  notify(source: string, message: string, opts?: { level?: 'info' | 'warn' | 'error' }): void;
}): ObsNotifyFace {
  return {
    notify: (message, opts) => channels.notify('obs', message, opts),
    formatTokens: formatTokensCompact,
  };
}

/** 宿主装配序主入口（async——装载管线内含 jiti ESM 求值） */
export async function assembleHostStack(options: AssembleHostOptions): Promise<AssemblySuccess | AssemblyFailure> {
  // —— 装载披露计数匣（pluginsProvider 先于运行时组装接线——披露段每请求重算读匣）——
  const pluginCounts = { total: 0, enabled: 0, failed: 0 };
  // —— 共享根作用域与事件总线（提前位——批 19b-2：session/event 活体镜像桥
  // 须在运行时组装期注入 Persistence.onDurableEvent，作用域/总线先于运行时建；
  // 对话栈与插件装载仍同根同源）——
  const scope = Scope.createRoot();
  // 监听器隔离腿异常上报接 loggerRef 晚绑槽（挖掘 33 轮 [P3]——events.ts
  // 契约注「host 装配时接 logger」兑现）：emit/serial 的隔离腿异常不再裸走
  // stderr console.error（绕过 BERRY_AGENT_LOG_LEVEL 过滤与统一落点；TUI
  // 全屏形下裸 stderr 行与备屏输出交叠）。logger 建前回退 options.warn
  //（emitBootStage 两段式同法——dispatch 先于 logger 创建的鸡序问题）
  const dispatch = new EventDispatch({
    onListenerError: (eventName, err) => {
      const message = `事件监听器异常（${eventName}，已隔离不反噬派发链）：${
        err instanceof Error ? err.message : String(err)
      }`;
      if (loggerRef !== undefined) loggerRef.warn(message);
      else options.warn?.(message);
    },
  });
  // 钩子派发段 guard（03 §3.4 执法载体）：全局单实例（窗的作用域 = 该次派发
  // 的异步语境——AsyncLocalStorage 语境存储随实例走，多实例互不可见）；两窄面
  // 分路注入——run 随 bootPlugins 透传插件 ctx（钩子派发两腿包 handler 全执行
  // 段）、只读面随 conversation-stack 注入 llm 双入口前置查（LLM_CALL_IN_HOOK）。
  // 同一真身保证「谁开窗谁可见」跨插件嵌套正确
  const hookDispatchGuard = createHookDispatchGuard();
  // 披露第六件晚绑定槽（F2——2026-09-17 会话档位切换面批）：沙箱行数据源
  // 依赖 stack（会话事件读面 driverOf）与 logger（warn 降级位）——两者均在
  // runtime 之后创建，故闭包经本槽晚绑定（bootTools 同法先例）；runtime 的
  // sandboxModeProvider 每请求重算现取槽内值，undefined = 行省略（boot 前请
  // 求形）。坏词 fold 抛在源内 warn 降级返 undefined——披露位不炸请求。
  let sandboxDisclosureSource: ((sessionId?: string) => string | undefined) | undefined;
  // git 摘要 SWR provider 状态（04 §11 批 C-1 定形注）：同步回调恒返缓存值
  // ——spawn 探测秒级不得进同步回调，「每请求重算」的 git 半边定形为每请求
  // 重取缓存。TTL 过期返旧值 + kick 后台刷新；null 也缓存（非 git 仓库防
  // 每请求重探测）；probing 集在飞去重（并发 kick 单飞）。锚 = 晚绑槽
  // （stack 建后回填：sessionId → workspaceRootOf 活体镜像 ?? canonical
  // WorkspaceRoot 进程域兜底；boot 前请求形锚缺席 = 行省略）。
  const gitSummaryCache = new Map<string, { at: number; value: string | null }>();
  const gitSummaryProbing = new Set<string>();
  const gitSummaryAnchor: { current: ((sessionId?: string) => string) | undefined } = { current: undefined };
  // 探测 kick（后台 fire-and-forget）：每次现取管线——scope 晚绑（boot 前/
  // noPlugins 形缺席即放弃本次且不缓存缺席：换代装载后下一请求可再探）
  const gitSummaryProbe = (root: string): void => {
    if (gitSummaryProbing.has(root)) return; // 在飞去重
    gitSummaryProbing.add(root);
    const pipeline = scope.tryGet<SpawnPipeline>('exec-pipeline');
    if (pipeline === undefined) {
      gitSummaryProbing.delete(root);
      return;
    }
    void gitSummary(root, pipeline)
      .then((summary) => {
        gitSummaryCache.set(root, {
          at: Date.now(),
          value: summary === null ? null : formatGitSummary(summary),
        });
      })
      .catch(() => {
        // 探测抛出（git 缺席/管道错误类）= 缺席值缓存——防失败风暴每请求重探
        gitSummaryCache.set(root, { at: Date.now(), value: null });
      })
      .finally(() => {
        gitSummaryProbing.delete(root);
      });
  };
  // 披露 git 行真源（第五件——04 §11 批 C-1）：无缓存/过期 → kick 后台刷新
  // 但同步返回不等待（stale-while-revalidate——首问可能缺席，预热后即在场）
  const gitSummaryProvider = (sessionId?: string): string | null => {
    const anchor = gitSummaryAnchor.current;
    if (anchor === undefined) return null; // stack 未建（boot 前请求形）——行省略
    const root = anchor(sessionId);
    const entry = gitSummaryCache.get(root);
    if (entry === undefined || Date.now() - entry.at >= GIT_SUMMARY_TTL_MS) {
      gitSummaryProbe(root);
    }
    return entry?.value ?? null;
  };
  // goal 全环服务晚绑槽（批 C-2——04 §11 定形注② onSettled 接线）：boot 件内
  // service 创建后经内部 sink 单发回填（与 options.goalServiceSink 外部捕获
  // 串联——生产/e2e 双通道不互斥）；subagents onSettled 折叠腿运行期消费。
  // 03 §10.5 U10 ⑥「生产恒缺席律」随本批翻档（装配域例外通道律不变——
  // 消费经 sink 非插件道 tryGet）。
  let goalServiceRef: GoalService | undefined;
  // /rewind 无参选择器开面板槽（批3——2026-09-30 会话管理命令批：late-bound
  // mutable）。TUI backend 在本函数返回后才构造（tui-entry），件装载期经
  // coreDeps 闭包读槽恒得 undefined；tui-entry 构造 backend 后回填 current。
  // serve/诊断形不回填 = 槽恒空 → handler 无参落 usage 兜底（件内已内置降级）
  const rewindOpener: {
    current: ((entries: readonly UiRewindEntry[], actions: UiRewindActions) => boolean) | undefined;
  } = { current: undefined };
  let runtime: HostRuntime | undefined;
  // logger 晚绑定槽（装配阶段回调隔离 warn 的落点）：const logger 在 'runtime'
  // 阶段之后才创建——闭包直引在初始化前调用 = TDZ ReferenceError，故经本槽
  // 间接（bootTools/sandboxDisclosureSource 晚绑同法先例）
  let loggerRef: Logger | undefined;
  // 装配阶段回调发射口（TUI 启动动画供数——三反馈批 D 先行件2）：异常
  // try/catch 隔离降 warn（动画是呈现面，挂了启动照走——fail-open）。warn
  // 落点先 loggerRef（已建期）回退 options.warn（logger 未建期）
  const emitBootStage = (stage: HostBootStage, phase: 'start' | 'end', detail?: string): void => {
    if (options.onBootStage === undefined) return;
    try {
      options.onBootStage({ stage, phase, ...(detail !== undefined ? { detail } : {}) });
    } catch (err) {
      const message = `装配阶段回调异常（${stage}/${phase}，已隔离不反噬装配序）：${
        err instanceof Error ? err.message : String(err)
      }`;
      if (loggerRef !== undefined) loggerRef.warn(message);
      else options.warn?.(message);
    }
  };
  try {
    // —— 运行时组装（单活跃机 + 开库 fail-loud——干净退出档，非崩溃取证档）——
    emitBootStage('runtime', 'start');
    try {
      runtime = createHostRuntime({
        ...options.runtime,
        pluginsProvider: () => ({ ...pluginCounts }),
        // git 摘要第五件真源（04 §11 批 C-1）：SWR provider（闭包体与晚绑锚
        // 见上方槽注区）——同步回调恒返缓存值，boot 预热 + TTL 60s 返旧 kick
        gitSummaryProvider,
        // 沙箱行第六件真源（F2）：晚绑定槽取面（见上方槽注）——每请求重算
        sandboxModeProvider: (sessionId?: string) => sandboxDisclosureSource?.(sessionId),
        // session/event 活体镜像桥（03 §2.4 钩子主表 session/event 行——批 19b-2）：durable append →
        // dispatch.emit。isRegistered 守卫 = 纯诊断形（noPlugins）词汇未注册
        // 零发射（41 词表在 bootPlugins 预注册——不装载即不注册）；观察者
        // 异常隔离双保险（Persistence 发射侧 try/catch + dispatch 监听器互
        // 隔离）。onDurableEvent 属装配根专属位——调用方旋钮透传不含此键
        persistence: {
          ...options.runtime.persistence,
          onDurableEvent: (payload) => {
            if (!dispatch.isRegistered('session/event')) return;
            void dispatch.emit('session/event', payload);
          },
        },
      });
    } catch (err) {
      return {
        ok: false,
        exitCode: 1,
        message: `启动失败：${err instanceof Error ? err.message : String(err)}`,
        crashed: false,
        // 注册码判别位（BaseError 携码透出——HOST_DATA_DIR_BUSY 等）
        ...(err instanceof BaseError ? { code: err.code } : {}),
      };
    }
    options.onRuntime?.(runtime);
    emitBootStage('runtime', 'end');

    // —— logger 装配：env 解析 + --debug 提级让位律（env 已设时让位）——
    const env = options.env ?? process.env;
    const logState = LogLevelState.fromEnv(env.BERRY_AGENT_LOG_LEVEL);
    if (options.debug && env.BERRY_AGENT_LOG_LEVEL === undefined) logState.setGlobalLevel('debug');
    const logger = createLogger('host', logState);
    loggerRef = logger; // 阶段回调隔离 warn 落点回填（上方晚绑槽）

    // —— 跨会话工具策略表装配期载入（04 §9 粘性第 3 款定形块读侧律——
    // dataDir 在场即真读〔含同构诊断形：报告真实装载会走到的路〕；纯 memory
    // 形 dataDir null 双缺〔无归属地〕。坏形 warn 降级 + 回写拒在 store 内执法；
    // 旧 allowlist.json 升格读入在 store 内执法——2026-09-11 审批分档批）——
    const dataDir = runtime.dataDir;
    const toolPolicyLoad = dataDir !== null ? readToolPolicy(dataDir, { warn: (m) => logger.warn(m) }) : null;

    // —— always 回写热载活策略表（2026-12-05 YOLO 模式对与会话级审批策略规范先行批
    // Stage 1——04 §9 L354 主控裁定注读法乙 + F6 ①②）：装配根持一张**只增不改**的
    // 活表（boot 载入行为初值；纯 memory 形 dataDir 缺席 = 空表、功能缺席同旧）。两条
    // 写路——审批 always 回写（persistToolPolicy 回调）与 /approval preset 建议条目展开
    // （onToolPolicyAppended 回调）——凡写侧正门 appendToolPolicyEntry 返回 `appended`
    // 即并入新条目（行形单源 toolPolicyEntryOf——与文件逐字同）：同进程内其后新建的
    // 会话与子代理会话即刻按新表执法（守门行每次调用现读 toolPolicy 引用——各会话
    // 装配共享同一数组引用）、已装配会话经同一活表取值。`duplicate`（条目已在文件
    // ——手编新增不在活表，维持「手编改动须重启生效」，不借此补读）/ `rejected`
    // （写盘被拒——活表与文件不脱钩）不并入。理由：读 / 执不同步是真缺陷——「总是
    // 批准」落表后同进程新会话仍按旧表问或拒，无人值守域里子代理会话会卡在审批上。
    const liveToolPolicy: ToolPolicyEntry[] = toolPolicyLoad !== null ? [...toolPolicyLoad.entries] : [];
    /** 入表并入（两条写路共用——回调携落表行形） */
    const mergeAppendedToolPolicyEntry = (entry: ToolPolicyEntry): void => {
      liveToolPolicy.push(entry);
    };

    // —— settings.json 持久缺省层（04 §9 ⑥ ap-3——§8 解析链第四层执法位：
    // 工具参数 > 会话策略 > CLI 旗标（逐次） > 本文件 > 代码常量。持久位
    // 只填 gaps：CLI 显式位在场即胜、本层不覆盖〔下方条件透传〕。dataDir
    // 在场即真读；坏形 warn 降级视同缺席〔配置层坏形取缺省非 fail-stop 面，
    // 与策略表坏形拒写分立——彼为用户资产写前校验、此为读侧降级〕）——
    const settingsLoad = dataDir !== null ? readHostSettings(dataDir, { warn: (m) => logger.warn(m) }) : null;
    const settingsMode = settingsLoad?.settings.sandboxMode;
    const settingsPolicy = settingsLoad?.settings.approvalPolicy;
    // 审批策略四层解析胜者 + 来源标注（2026-12-03 TUI 对标 Codex 批 3b 规范先行
    // R190 起自 /approval 命令注册段上提至此——两消费位同源：下方组合根 stack
    // 选项〔/permissions 审批策略行「列值域与来源」的来源读面——栈在命令注册
    // 之前构造，故须先算〕与 /approval status 快照。上提零语义变化：三输入
    // （CLI 位 / CLI 来源标注 / settings 位）此刻均已就绪）
    // 末位回落 = DEFAULT_APPROVAL_POLICY 单源常量（2026-12-07 缺省翻档——04 §9 L317 本日批注 ②；
    // 修前字面 'ask'）
    const effectivePolicy: ApprovalPolicyMode = options.approvalPolicy ?? settingsPolicy ?? DEFAULT_APPROVAL_POLICY;
    const policySource =
      options.approvalPolicySource ??
      (options.approvalPolicy !== undefined
        ? 'CLI --preset/参数（仅本次）'
        : settingsPolicy !== undefined
          ? 'settings.json（保存的默认值）'
          : '默认（代码内置）');
    // R50 用户侧禁用技能根路径集（内存活体集合——经宿主注入 core:skills 读面，
    // `/skills` 开关视图切换即同步写盘并更新此集，三消费位零重启即生效）
    const disabledSkillPaths = new Set<string>(
      (settingsLoad?.settings.skillsDisabled ?? []).map((p) => normalizeSkillPath(p)),
    );

    // —— 进程级 durable 审计流载体（05 §9 audit_events——U3 批 U3-5 真接线）：
    // 单写者 = 本装配根（boot plugin/opens 幂等 diff + 触发器/凭证/人面三
    // 受理 seam + 高危面动词 auditSink——插件面零写入位）；:memory: 诊断形
    // 同构接线（载体即内存库——durable 性诚实于载体）
    const audit = createAuditFace(runtime.persistence.store.connection);

    // —— 凭证人面写 seam 单源（ob-3 /setup）：store + credentials/changed
    // 审计回调一定义四消费——① runBoot secrets seam（core:credentials 插件
    // 面 oauth 腿）、② core-plugins credentials 人面命令两 seam、③
    // AssemblySuccess.credentialsWrite（TUI 向导 saveBinding 路由
    // runCredentialsCommand 同一审计面）、④ /plugins config 表单腿（secret
    // 写路径——2026-09-22 并入，此前内联旧式为 seam 建立前残留）——防双源
    // 漂移（凭证人面写路径平权）——
    const credentialsWrite = {
      store: runtime.persistence.store,
      // credentials/changed 审计 seam 失败隔离壳（63 轮件 D——05 §1.1 先行批
      // 注已就位）：audit 直写腿（better-sqlite3 同步 INSERT）磁盘满/IO 错
      // 同步抛时，裸 seam 会沿消费面同一 try 洞穿进失败结算 catch——凭证值
      // 已先成功落库（credentials/refresh 刷新链轮换写、/plugins config
      // 表单入盒等 credentialsWrite 四消费面），却因审计 append 抛被误结算
      // failed/未完整收口，且回读身份比对（新值已落库 ≠ 起飞前快照）伪报
      // 「窗内已换值（再授权）」。与下方 auditSink 生命周期壳同形同款
      // （:513-521——同款壳族 :1721-1728 等）：落账失败 warn 留痕——主流程
      // 不受影响（凭证值已生效不回滚）。capability/used 等其它 seam 本笔
      // 不动（宁缺毋滥——主会话裁量留档）。
      onCredentialChanged: (payload: CredentialChangedPayload) => {
        try {
          audit.append('credentials/changed', { ...payload });
        } catch (err) {
          logger.warn(
            `凭证审计落账失败（credentials/changed）：${err instanceof Error ? err.message : String(err)}——主流程不受影响`,
          );
        }
      },
    };

    // —— 装载史世代面（05 §9 load_generations——装载史批 h-3 写点接线）：
    // boot 完成尾落行、/reload reapply 尾换代（写点收在 bootPlugins 完成尾
    // ——双点单写点同源）；:memory: 诊断形同构接线（载体即内存库——durable
    // 性诚实于载体，audit 同律）
    const loadHistory = createLoadHistoryFace(runtime.persistence.store.connection);

    // —— 分项目输入历史面（05 §9 input_history——2026-10-05 ZCode TUI 对标
    // 批 B1 种写双路）：单写者 = 本装配根（tui-entry history 注入位唯一消费
    // ——种子路 recentTexts 启动播种 + 写路 onRecord 闭包镜像直写，写失败
    // best-effort warn 在 tui-entry 闭包内）；audit/loadHistory 同排同构
    //（:memory: 诊断形同构接线——载体即内存库，durable 性诚实于载体）
    const inputHistory = createInputHistoryFace(runtime.persistence.store.connection);

    // —— 插件道路由受理器（U5-2——03 §2.2 第十三面/§10.6 时序缝定形）：
    // host-owned 单真身（受理与挂载两时点解耦的账）；受理恰一笔审计落
    // capability/used（05 §1.1——method+path 全路径归因键，拒路径零审计）。
    // 消费两路：bootPlugins fork 绑定（装载序受理入账）+ 三入口开面
    // snapshot replay / attachFace 晚注册（kit 经 core:sdk 件透传——见
    // CorePluginHostDeps.sdkPluginRoutes）；:memory: 诊断形同构接线
    const pluginRoutes = createPluginRouteRegistry({
      onCapabilityUsed: (record) => audit.append('capability/used', { ...record }),
    });

    // —— 共享根作用域与事件总线已前移运行时组装之前（批 19b-2 活体镜像桥位）——
    // 装载柄前置声明（批 19a 消费腿闭包晚绑定：stack 先建、boot 后跑，会话
    // 首开/请求组装时闭包经此引用取已定型产物——boot.tools 全局层定义重放
    // 与 promptSections 物化两条消费腿同法）；/reload 换代 = 重新赋值本变量
    // （取值器每请求重取——热重载换入面结构性预埋，03 §5.7）
    let boot: PluginBootHandle | undefined;
    // 卸载换代槽（/reload 批——03 §5.7）：bootPlugins 每代改写槽内 current，
    // 下方一次性 closer 读槽——shutdown 恒跑最新代回卷，reload 换代不累积
    // 重复 closer（closer 数组无摘除面，间接层替代）
    const pluginUnloadRef: { current: (() => Promise<PluginUnloadReceipt>) | null } = {
      current: null,
    };
    // boot 重跑闭包（try 内定型——全部 seam 真身闭包捕获；/reload reapply 与
    // 首次 boot 同一函数 = 同一装载面，无第二装配序）
    // pluginFile 第二参（eco-3a——03 §7 不变式 4 单源保证）：reapply 恒单参
    // 调用即 pluginFile undefined = 试件行换代消失；类型可选 + 调用点唯一性
    let runBoot: ((noPluginsFlag: boolean, pluginFile?: string) => Promise<PluginBootHandle>) | undefined;
    // 最近真用户消息时刻（批 20c——scheduler GateFacts lastUserMessageAt 宿主
    // 源）：boot 后 session/event 监听器更新（user/channel 真人输入才计——
    // schedule/subagent-settled/compaction/plugin 注入不计数）；null = 无近期
    // 消息（recent_user_msg 门放行）
    let lastUserMessageAt: string | null = null;
    // —— 插件生命周期模型工具族（03 §5.6——task #89 笔三）：宿主固定八件
    // 恒挂载，boot 全局层并入（effect:'write' 五件经守门管道审批对自动执法）；
    // report 取值器 = 换代闭包（boot 后定型、/reload 后即新代投影）；审计
    // sink 与 TUI 命令面同一包装（进程内单写者 audit face——落账失败 warn
    // 不阻塞主流程，行编辑已生效不回滚）；spawn = execFile 真身（npm/git 装
    // 机走进程外——07 §5 用户显式动作族不进 exec 沙箱体系，与 CLI 同面）；
    // events_query 两窄面 = 同实例 persistence（flushFirst + queryEvents）；
    // db = store.sqlite()（卸载预检域面查询——宿主固定件正当消费）。memory
    // 形写动词防线 = 本族执行面门双条件化（77 轮件2——dataDir null ||
    // memory 即拒；03 §5.6 2026-10-19 批注 + 07 §5 第九写位）：75 轮读侧
    // 修真后 memory 同构诊断形 dataDir 真值在场，conversation-stack 会话
    // 工具块照常并入 bootTools——本族写类五件对模型可达（早期假设「dataDir
    // null 时本族自然缺席」已被该修真作废；会话工具块整块运行属修真预期，
    // 病只在块内数据目录写动词，由执行面门拦截——77 轮 lane O7 定谳）。
    // persistence 先收 const——下方闭包取值（let runtime 的流窄化不进闭包）
    const persistence = runtime.persistence;
    const pluginLifecycleTools = createPluginLifecycleTools({
      dataDir,
      // :memory: 形态位（77 轮件2——单源 HostRuntime.memory 透传，勿新造
      // 第二信号源）：写类五件执行面门双条件判据之一（memory 同构诊断形
      // dataDir 在场仍拒真盘写）
      memory: runtime.memory,
      fs: createPluginStoreFs(),
      auditSink: (type, payload) => {
        try {
          audit.append(type, payload);
        } catch (err) {
          logger.warn(
            `生命周期审计落账失败（${type}）：${err instanceof Error ? err.message : String(err)}——主流程不受影响`,
          );
        }
      },
      spawn: createDefaultSpawnRunner(),
      env,
      report: () => boot?.report,
      flush: () => persistence.flush(),
      queryEvents: (filter) => persistence.store.queryEvents(filter),
      db: persistence.store.sqlite(),
    });
    // 单会话收口订阅槽（2026-09-13 复盘发现 ⑯——memory 件简报冻结缓存收口
    // 摘除）：stack retire 观察 → 当前代 feed；core 件订阅 → 覆写槽。末位
    // 覆写语义：/reload 换代 boot 重跑、新 memory 件重订阅即顶替旧代 feed
    // （旧代缓存随旧件废弃，无累积无泄漏——槽消费懒取时点恒当前代）
    let sessionRetireFeed: ((sessionId: string) => void) | undefined;
    // B3 联动腿链句柄槽（04 §3.3 条 8）：core:credentials 受局面在场链创建后
    // 经 credentialsChainSink 填（装载期）；seam.refreshNow 运行期惰性取——
    // stack 创建（下方）先于 core 件装载，闭包捕获变量绑定零时序倒挂。
    // 换代重装载 = 末位胜出（新链覆写，旧链随件 dispose 停钟）
    let credentialsChain: RefreshChainHandle | undefined;
    // Job 注册表晚绑定引用（供 finish gate 只读核对消费——stack 先于 jobs 构造，调用必在装配完成后）
    let jobsRef: ReturnType<typeof createJobRegistry> | undefined;
    // worktree 服务装配根单真身（04 §7 补钉① + 03 §10.7 六役定形注）：
    // ConversationStack.worktree（会话内三工具挂载 + fence grantedRoots
    // live 并入）与 core 件 issue 编排授予共享同一实例——授予记账单源
    // （件侧 grant 与会话内 create 自动授予同台账）；仓根锚 canonical 单源
    const worktreeService = createWorktreeService({ repoRoot: canonicalWorkspaceRoot() });
    emitBootStage('stack', 'start');
    const stack = createConversationStack({
      runtime,
      scope,
      dispatch,
      // B3 宿主凭证刷新联动腿 seam 真值（04 §3.3 条 8——authFamily 真 import
      // llm / refreshNow 桥链句柄〔自定义渠道短路 + env-static 前判 + 链缺席
      // no-refresh-face〕/ notify 产品级指路 + per-provider×outcome 进程内一次
      // 去重〔M4〕）。isCustomProvider 晚绑定闭包（notifyChannel 同形——stack
      // 赋值后才有调用，#13 豁免同步：自定义渠道 env 不供血不谎报）
      authRefresh: createHostAuthRefreshSeam({
        getChain: () => credentialsChain,
        env,
        isCustomProvider: (id) => stack.isCustomProvider(id),
        // 供血胜者域探测（66 轮件 H——03 §10.6 B3 条 8 批注）：env-static 前判
        // 以实际供血胜者域为准——stack.bindingWinnerNamespaceOf 与供血面
        // liveBindingApiKey 扫描同源单源；晚绑定闭包（isCustomProvider 同形）
        winnerNamespaceOf: (providerId) => stack.bindingWinnerNamespaceOf(providerId),
        notifyChannel: (source, message) => stack.channels.notify(source, message),
      }),
      // 钩子派发段只读面（ca-3——llm 双入口 LLM_CALL_IN_HOOK 前置查）
      hookDispatchGuard,
      // worktree 消费接线（见上方单真身注——件/栈同源双注之一）
      worktree: worktreeService,
      // 自定义渠道 env 豁免集（2026-09-28 模型渠道批 C-3——07 §8.4 裁决：
      // env 不合成不供血、绑定行唯一源；boot 快照——向导路活注册同步扩集）。
      // R-1 评审修复役：快照**过滤撞内置目录 id 的条目**（boot 拒注的撞名条
      // 不得残留豁免集——否则撞名内置 provider 的 env 供血判据被错误灭活恒
      // unconfigured；04 §9 ⑥ 评审修复批注③——判据单源 = llm 域 builtinProviderIds）。
      // #34（第二腿）：撞运行时在册注入 provider id 的条目同滤——快照时点运行时
      // 全集 = options.providers 注入集（生产缺席 = 内置全集已由第一腿覆盖）；
      // 不滤双害：①豁免集在场使执法第二腿「自己人 upsert」放行、settings 撞名
      // 条顶掉注入本体；②注入本体 env 供血判据被错误灭活
      ...(settingsLoad?.settings.customProviders !== undefined
        ? {
            customProviderIds: Object.keys(settingsLoad.settings.customProviders).filter(
              (id) =>
                !builtinProviderIds().includes(id) && !(options.providers ?? []).some((provider) => provider.id === id),
            ),
          }
        : {}),
      ...(options.providers !== undefined ? { providers: options.providers } : {}),
      ...(options.model !== undefined ? { model: options.model } : {}),
      // 持久缺省穿线（2026-11-09 持久化批）：settings 第八键独立传位——不得
      // 折进 model 位（折进会令持久缺省越权压过 env BERRY_AGENT_MODEL，层序
      // 真源在 resolveDefaultModelSpec 单点，model 位只承逐次显式）。条件注入
      // 形与上/下行同族（缺席 = 零变化）
      ...(settingsLoad?.settings.defaultModel !== undefined
        ? { durableDefaultModel: settingsLoad.settings.defaultModel }
        : {}),
      // ③B 计划准入态 settings 穿线（04 §9 ⑥：planModeEntry / planSnapshotMaxTokens）
      ...(settingsLoad?.settings.planModeEntry !== undefined
        ? { planModeEntry: settingsLoad.settings.planModeEntry }
        : {}),
      ...(settingsLoad?.settings.planSnapshotMaxTokens !== undefined
        ? { planSnapshotMaxTokens: settingsLoad.settings.planSnapshotMaxTokens }
        : {}),
      ...(options.env !== undefined ? { env: options.env } : {}),
      ...(options.sandboxMode !== undefined ? { sandboxMode: options.sandboxMode } : {}),
      // 第四层 gaps 填充（ap-3）：CLI 显式位缺席时 settings.json 持久缺省
      // 补位——两旋钮同律；settings 亦缺席 = 组合根代码常量缺省
      ...(options.sandboxMode === undefined && settingsMode !== undefined
        ? { sandboxMode: (): SandboxMode => settingsMode }
        : {}),
      ...(options.approvalPolicy !== undefined ? { approvalPolicy: options.approvalPolicy } : {}),
      ...(options.approvalPolicy === undefined && settingsPolicy !== undefined
        ? { approvalPolicy: settingsPolicy }
        : {}),
      // 审批策略来源标注穿线（R190——/permissions 审批策略行的来源读面；与
      // /approval status 的 policySource 同一标注，装配段首单次解析）
      approvalPolicySource: policySource,
      // 装载工具定义重放取值器（会话装配时点 boot 已定型——noPlugins/装载
      // 失败形 boot.tools 为空注册表，取值器返回 [] 零打扰）；插件生命周期
      // 模型工具族八件恒并入宿主全局面（03 §5.6——先于插件注册面，插件侧
      // 撞名即装载失败 fail-loud）
      bootTools: () => [...(boot?.tools.definitions() ?? []), ...pluginLifecycleTools],
      // 插件提示词段物化取值器（每请求组装时重取——03 §2.5 注册即生效面；
      // sessionId 透传 materialize → builder〔cache 经济批 ca-2——每会话懒
      // 冻结类段消费〕）
      pluginSections: (sessionId: string) => boot?.promptSections.materialize(sessionId) ?? '',
      // 审批 always 回写透传（04 §9 定形块写侧律——闭包 dataDir 接 store
      // 文件写；坏形期拒写在 store 内执法，healthy 载入才接线）。写侧门控
      // （75 轮件2——run --ephemeral「零落盘单发」批注）：memory 同构诊断形
      // 下跳过——读侧修真后 dataDir 在场使本写位新可达，若不门控则 ephemeral
      // 单发的审批 always 会落真数据目录 tool-policy.json（违「会话不落库不
      // 留痕」）；判定信号 = 既有 memory 形位（HostRuntime.memory——勿新造
      // 第二信号源）
      // 活策略表引用穿线（热载——各会话守门行 / 披露段经同一数组取值；只增不改）
      ...(toolPolicyLoad !== null
        ? {
            toolPolicy: liveToolPolicy,
            // 写侧回调：入表成功（appended）即并入活表——duplicate / rejected 不并入
            ...(dataDir !== null && !runtime.memory && toolPolicyLoad.healthy
              ? {
                  persistToolPolicy: (draft: ToolPolicyDraft): ToolPolicyPersistResult => {
                    // 落表结果原样回传（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L354 行尾主控
                    // 裁定注「persistToolPolicy 回调返回结果位」）：审批服务 always 分支据此
                    // 决定 decided 落 `always`（appended / duplicate——条目在表）还是回落
                    // `approve`（rejected——文件坏形期写盘被拒，不虚落 `always`）
                    const result = appendToolPolicyEntry(dataDir, draft);
                    if (result === 'appended') {
                      mergeAppendedToolPolicyEntry(toolPolicyEntryOf(draft));
                    }
                    return result;
                  },
                }
              : {}),
          }
        : {}),
      // goal 段升格锚（批 19c-3——03 §10.5 组合根闭包）：lazy 共享根取面
      // （stack 先建 boot 后跑——goal 件未装载 = undefined，fold 退化
      // run-scoped 现行为；goalScopeFor 调用面 = 驱动每请求 fold）
      goalScopeFor: (sessionId) => scope.tryGet<GoalFace>('goal')?.service.goalScopeFor(sessionId),
      // goal 轮间沉淀取值器（批 #99——04 §3.7）：depositFor 同步返缓存/回退
      // （指纹缓存单发在 goal 件内——同指纹零 LLM），goal 未装载 = null 零注入
      goalDeposit: (sessionId) => scope.tryGet<GoalFace>('goal')?.service.depositFor(sessionId) ?? null,
      // finish gate 只读观察源接线（04 §10——①A 批）：晚绑定读取 Job 注册表本会话仍在运行及全量任务，
      // 活跃 goal 未完成项由 driver 复用上方 goalScopeFor 自动推导；零新模块 DAG 边。
      // 挂账：listUndeliveredJobs 需消费 JobEntry.deliveredAt（归属后续 ③A 子代理交付确认批，当前
      // JobEntry 尚无该戳），v1 缺省空数组、零 warn 噪声，随 ③A 落码批同步接入。
      finishGate: {
        listInFlightJobs: (sessionId) =>
          (jobsRef?.running() ?? [])
            .filter((entry) => entry.owner === sessionId)
            .map((entry) => ({
              id: entry.id,
              kind: entry.kind,
              name: entry.name,
              status: entry.status,
            })),
        listJobs: (sessionId) =>
          (jobsRef?.list() ?? [])
            .filter((entry) => entry.owner === sessionId)
            .map((entry) => ({
              id: entry.id,
              name: entry.name,
              status: entry.status,
            })),
      },
      // 预算预警取值器（批 H——04 §5 三档软着陆 + 2026-09-13 修复批 run 级
      // 后台性判据）：origin 会话级两判（'trigger' headless root / 'delegation'
      // 子代理）+ backgroundLane run 级声明位（tick 用户行/goal 挂钟行/run
      // --background 的 conversation 会话后台 run）——前台 run 恒 null 零注入，
      // 文案分族铸造在 host/budget-advisory 纯函数族（投影读面 =
      // stack.llm.backgroundUsage 与 canAfford 同账）
      budgetAdvisory: (sessionId, backgroundLane) => {
        const origin = stack.manager.listActive().find((row) => row.sessionId === sessionId)?.origin;
        return budgetAdvisoryMessage(stack.llm.backgroundUsage(), origin, backgroundLane);
      },
      // goal 前台记账腿（批 #99——04 §5 双轨 + 三入口统一）：run settled 链
      // 回执（窗扫 assistant/message 计数 + userInitiated 归因）→ recordTurn；
      // braked 即 warn 呈现；钩内异常驱动 noteRunSettled 自防炸兜底
      onRunSettled: (sessionId, receipt) => {
        const face = scope.tryGet<GoalFace>('goal');
        const goalScope = face?.service.goalScopeFor(sessionId);
        if (face === undefined || goalScope === undefined) return;
        const turn = face.service.recordTurn(goalScope.goalId, {
          userInitiated: receipt.userInitiated,
          messages: receipt.assistantMessages,
        });
        if (turn.braked) {
          logger.warn(
            `goal「${goalScope.goalId}」前台预算上限已到（已用 ${turn.used}/${turn.cap ?? '∞'} 轮）——recordTurn 刹停（后续 agent_pre_step 复验拒新请求）`,
          );
        }
      },
      // 单会话收口观察穿线（发现 ⑯）：manager retire 成功路 → 当前代订阅 feed
      onSessionRetired: (sessionId) => sessionRetireFeed?.(sessionId),
      // 会话关闭收口接线（六役 CL-C ④——04 §10 closeOwner 段消费位 + 07 §4.3
      // 锚时效活集真源批扩第二消费者）：owner = 会话 id 形的围栏由会话终态
      // 收口序收口——retire 成功路 + dispose 全量拆解路两路逐会话 →
      // closeOwner（与插件卸载 closer 宿主位两路同源）；同 seam 联动通道核
      // unregisterSession（触发面性质式——凡摘活集之路〔retire/dispose/
      // delete 经 retire 复用〕皆经本 seam 清提问队列余项 + widget 槽，
      // 幂等；goal 绑定会话不摘活集 = 不触本 seam，受理恒过与「活」自洽）。
      // jobs 在 stack 后建（晚绑定闭包——发射时点恒在装配完成后，调用时点
      // jobs 必已初始化；stack.channels 同晚绑定）；closeOwner 返回 Promise
      // ——同步收口序里 fire-and-forget（void 吞并：finalize 同步推进不留
      // 孤儿悬空，异步腿不阻塞会话收口）
      onSessionClosed: (sessionId) => {
        stack.channels.unregisterSession(sessionId);
        void jobs.closeOwner(sessionId);
      },
      // 会话恢复重放 Job 账本对账入口（05 §4 / 04 §10 六分支——①B 批）：
      // 恢复恒惰性（仅 open 既有会话时触发，幂等复开不重放，不做进程启动全量扫）。
      onSessionResumed: ({ sessionId, log, driver }) => {
        reconcileJobLedger({
          ownerLog: log,
          isRunningInMemory: (jobId) =>
            (jobsRef?.running() ?? []).some((entry) => entry.id === jobId && entry.owner === sessionId),
          loadChildEvents: (childSessionId) => {
            const liveChild = stack.driverOf(childSessionId);
            if (liveChild !== undefined) return liveChild.session.events();
            // 未开子会话走 persist 公开 queryEvents 只读翻页至尾（零副作用、不建驱动不触发 open 递归）
            const collected: SessionEvent[] = [];
            let cursor: string | null | undefined = undefined;
            while (true) {
              const res = runtimeNow.persistence.queryEvents({
                sessionId: childSessionId,
                limit: 1000,
                ...(cursor !== undefined && cursor !== null ? { cursor } : {}),
              });
              collected.push(...res.events);
              if (res.nextCursor === null || res.events.length === 0) break;
              cursor = res.nextCursor;
            }
            return collected.length > 0 ? collected : undefined;
          },
          deliverSettled: ({ dedupeKey, content }) => {
            // 恢复补投经三通道投递（steer / followUp / inject 同键），携同键 dedupeKey 防重
            const run = driver.submit(content, {
              source: 'subagent-settled',
              dedupeKey,
              backgroundWake: true,
              backgroundLane: true,
            });
            void run.catch((err: unknown) => {
              logger.warn(
                `恢复补投子代理结算通知运行异常（session=${sessionId}, key=${dedupeKey}）：${err instanceof Error ? err.message : String(err)}`,
              );
            });
            return run;
          },
          warn: (message) => logger.warn(message),
        });
      },
      // 跨树观测门检接线（e2-4——03 §4.6 第五枚 sessions.observe-cross 工具
      // 腿；开门制扩展批 2026-09-09 授予面接线）：模型道门检输入 = doors 段
      // 单独（活体读——受理时点现读现判，撤位即收回；插件道订阅走 plugin-context
      // 分立判定位不经本 seam）；onCapabilityUsed = 开门后逐次审计（05 §1.1
      // 键 = 动词名 + 目标会话 id——工具腿载荷原形透传）
      observeCross: {
        getOpens: () => readDoorsSegmentLive(dataDir),
        onCapabilityUsed: (record) => void audit.append('capability/used', { ...record }),
      },
      // 跨会话操控门检接线（e4-3——03 §4.6 第六枚 sessions.control-cross
      // 双面同门；开门制扩展批 2026-09-09 授予面接线）：getOpensFor = caller
      // 感知合成（03 §4.6 双源并集律——createControlOpensFor 单源；受理器门检
      // 位逐次现读现判）；onCapabilityUsed = 门开后逐次审计（05 §1.1
      // ControlUsedRecord——动词名 + 目标会话 id + 双道归因键原形透传）
      controlCross: {
        getOpensFor: createControlOpensFor(dataDir),
        onCapabilityUsed: (record) => void audit.append('capability/used', { ...record }),
      },
      warn: (message) => logger.warn(message),
    });
    emitBootStage('stack', 'end');

    // —— 自定义模型渠道装配注册（2026-09-28 模型渠道批 C-1——04 §9 ⑥ 第五键
    // 生效时点双路之手编腿：装配期单读、boot 注册一次；向导腿活注册另接
    // tui-entry deps）。R-1 评审修复役：保留字执法**单源化**——经
    // stack.registerCustomProvider 同口（撞运行时在册 id 且非豁免集自己人即
    // 拒注回执；装配/向导/编辑三腿同口，04 §9 ⑥ 评审修复批注①）；拒注 →
    // warn 点名 + 指路手编（撞名条目向导全域不可见〔分桶数据面判据排除〕，
    // 清除径唯一 = 手编 settings）。resolveKey 走 stack.bindingApiKeyOf 单源
    // （绑定行命中判据〔遮蔽/撞绑全判据〕与供血/向导同源——不自造第二套凭证
    // 读；无斜杠形即 provider 段查表，正合渠道 id）。boot 期同步执行无竞态
    // ——首次 resolveModel 只在首请求。
    const customProviderDefs = settingsLoad?.settings.customProviders;
    if (customProviderDefs !== undefined) {
      for (const [id, def] of Object.entries(customProviderDefs)) {
        const registration = stack.registerCustomProvider(
          createCustomChannelProvider(id, def, () => stack.bindingApiKeyOf(id)),
        );
        if (!registration.ok) {
          // 撞名防护第二道（宿主侧——04 §9 ⑥ 2026-12-13 批注）：注册被拒（含撞插件 provider id）
          // 时同步回撤工厂侧表 channelDefs 与溯源侧表，防残留陈值
          unregisterCustomProviderDef(id);
          logger.warn(`自定义渠道 ${id} 注册被拒：${registration.reason}——忽略该条；手编 settings.json 删该条即清`);
        }
      }
    }

    // —— 持久缺省就绪 boot warn（2026-11-09 持久化批——04 §5 同批注）：持久
    // 位指向未注册/未就绪渠道时提前指路（fail-loud 本体在首问解析位，此处只
    // 是维护性预警）。三处时序/判据约束：①须在上方渠道注册腿之后——settings
    // 自定义渠道在 stack 建后才注册，过早判就绪会假阳；②只在持久位**实际生效**
    // 时发——逐次显式 model 或 env BERRY_AGENT_MODEL 在场即解析不走持久位，
    // 照报「首问将失败」即失真；③双形判据（冷读闸 minor 清偿）——「未就绪」
    // 腿走 modelCredentialStatus（/model 面板同源单点，只查凭证绑定），「未注册」
    // 腿走 llm 目录在册查（撞保留字被拒注但凭证行已录 key 的形，单查凭证恒
    // 'ready' 会漏报——拒注 warn 另有点名在場，此腿补齐预警面）。
    const durableModelSpec = settingsLoad?.settings.defaultModel;
    if (durableModelSpec !== undefined && options.model === undefined && !env.BERRY_AGENT_MODEL) {
      // 读侧已滤语法形（首斜杠必在）——provider 段直取
      const durableProviderId = durableModelSpec.slice(0, durableModelSpec.indexOf('/'));
      const unready =
        stack.llmRuntime.models.getProvider(durableProviderId) === undefined ||
        stack.modelCredentialStatus(durableModelSpec) !== 'ready';
      if (unready) {
        logger.warn(
          `缺省模型 ${durableModelSpec} 的渠道未就绪或已不存在——新会话首问将失败；/model 重选或 /setup 检查渠道`,
        );
      }
    }

    // —— 披露第六件铸造（F2——2026-09-17 会话档位切换面批）：stack 既建、
    // logger/settingsMode 既得，晚绑定槽回填（runtime 侧 sandboxModeProvider
    // 此后每请求重算即见）。boot 解析 = CLI 旗标 > settings.json > 代码常量
    // workspace-write（M2：恒显式解析值传 fold fallback——settings 显式
    // danger 属用户显式授权，非「非 danger」缺省；与 /approval status 快照
    // 同序单源——effectiveMode 同法）。eventsOf = driverOf 活引用（未开会话
    // / 缺键 = 空数组 → fold 落 boot）；坏词 warn 降级在源内执法（披露位不
    // 炸请求——与工具位 fail-closed 分位）。
    const bootSandboxMode: SandboxMode =
      options.sandboxMode !== undefined
        ? options.sandboxMode()
        : settingsMode !== undefined
          ? settingsMode
          : 'workspace-write';
    sandboxDisclosureSource = createSandboxDisclosureSource({
      boot: bootSandboxMode,
      eventsOf: (sessionId?: string) =>
        sessionId !== undefined ? (stack.driverOf(sessionId)?.session.events() ?? []) : [],
      warn: (message) => logger.warn(message),
    });

    // —— git 摘要锚晚绑槽回填（批 C-1）：stack 既建——workspaceRootOf 活体
    // 镜像（undefined 入参直通 → canonicalWorkspaceRoot 进程域兜底；03 §10.7
    // 「锚不能走库读」律同先例）；此后 provider 每请求即见锚。
    gitSummaryAnchor.current = (sessionId?: string) =>
      stack.manager.workspaceRootOf(sessionId) ?? canonicalWorkspaceRoot();

    // —— 'sessions' 受理面基础面真身（ag 批 cs-D2——03 §4.5 定形注：共享根
    // provision 形态**废止**，本面改经 bootPlugins options.sessions 逐插件
    // fork 绑定〔bindSessionsForPlugin——caller 归因 plugin:<行id> 宿主单方
    // 拼装 + 行籍闸绑换代死域；共享根结构性无此名〕；cs-D1 sessions 完整
    // 受理面批 2026-09-15 扩面：只读四件 + storeStateFor 五件全接——currentSessionId
    // 判据 v1 = SessionManager 活体 Map 尾键〔listActive().at(-1)——最新首次
    // 入册、幂等复开不移尾〕；queryEvents/store_state 裸动词经 persistence
    // 透传〔帽/游标/LRU/ttl 治理单源在 persist〕；kv/written 审计面 = audit
    // 单写者〔05 §9〕）。活引用 driverOf（调用时点解析——/new 热切换安全）；
    // 无活体驱动 = undefined 降级（消费方 core:memory 差分落账腿捕获降级——
    // mirror 不锁步）；二道闸（核心词拒写 + 未注册词拒写）+ 归因盖章在绑定面
    // 闭包内执法。runtimeNow = let 联合型收窄入 const（闭包捕获用——原 :559
    // 位前移，本面 deps 闭包同为消费方）
    const runtimeNow = runtime;
    const sessionsFace = createSessionsFace({
      driverOf: (sessionId) => stack.driverOf(sessionId),
      currentSessionId: () => stack.manager.listActive().at(-1)?.sessionId,
      queryEvents: (filter) => runtimeNow.persistence.queryEvents(filter),
      storeState: {
        get: (key) => runtimeNow.persistence.store.getStoreState(key),
        set: (key, value, options) => runtimeNow.persistence.store.setStoreState(key, value, options),
        delete: (key) => runtimeNow.persistence.store.deleteStoreState(key),
      },
      onStateWritten: (payload) => audit.append('kv/written', { ...payload }),
    });

    // —— Job 注册表 + 触发器注册表（C 批 C-3——第十一动词宿主侧真源）：
    // job_settled 总线词先注册（活体事件发射前置——04 §10 内存直推不落库，
    // 幂等跳过已注册词；挖掘 33 轮 [P3] 兑现——修前唯一注册路径在 bootPlugins
    // 41 词表，noPlugins 形该词进程内永不注册，未来 boot 前/noPlugins 形结算
    // Job 即 emit 抛 EVENT_NOT_REGISTERED 且被 registry 静默吞；与
    // session/lifecycle、approval/settled 两枚同族词同式）→ Job 注册表
    //（trigger kind 自登 + 缺省并行帽 4）→ 服务面 provide（插件 tryGet('jobs')
    // 消费）→ 触发器注册表（starter 真身工厂注入——活体开门读取源：/reload
    // 撤位后 fire 复检现判现拒）——
    if (!dispatch.isRegistered('job_settled')) {
      dispatch.registerEventNames(['job_settled']);
    }
    // Job 账本活体日志引用缓存（key = `${owner}:${jobId}`）：保证 retire/dispose 收口窗口内
    // closeOwner 写 job/end{killed} 仍命中同一活体 SessionLog（单调 seq 计数器不双造），用毕即删
    const ledgerOwnerLogs = new Map<string, SessionLog>();
    const jobLedger: JobLedgerAdapter = {
      hasLedger: (kind, owner) => {
        // trigger 归插件 id 无会话日志载体；subagent 必属父会话；
        // issue 除预占位合成键 issue-job:*（待 headless 会话就绪后经 attachOwnerSession 延后绑定）外
        // 一律要求真实会话载体（已关闭/不存在的真实 sessionId 经 appendStart fail-closed 抛 JOB_LEDGER_UNAVAILABLE）
        if (kind === 'trigger') return false;
        if (kind === 'subagent') return true;
        if (kind === 'issue') return !owner.startsWith('issue-job:');
        return false;
      },
      appendStart: ({ kind, name, owner, startedAt }) => {
        if (stack.manager.isDisposed) {
          throw new BaseError('JOB_LEDGER_UNAVAILABLE', `会话管理器已关闭，拒绝起跑无账后台任务（owner ${owner}）`);
        }
        const driver = stack.driverOf(owner);
        if (driver === undefined || driver.dismantled) {
          throw new BaseError(
            'JOB_LEDGER_UNAVAILABLE',
            `拥有者会话 ${owner} 不可用或已停摆，无法写入 job/start 起跑账（拒绝起跑无账后台任务）`,
          );
        }
        const log = driver.session;
        // SessionLog 单线程同步 append 保持 seq === events().length 不变式，零 await 穿插
        const jobId = `job-${log.events().length}`;
        log.append(JOB_LEDGER_START_EVENT, { jobId, kind, name, owner, startedAt });
        ledgerOwnerLogs.set(`${owner}:${jobId}`, log);
        return jobId;
      },
      drainOwner: async (owner, timeoutMs) => {
        // persistence.drainSessionNow 为 better-sqlite3 同步事务排干：直接执行并按真实耗时/异常分流，
        // 精确区分 'ok' / 'timeout' / 'failed'（不把同步抛错误报为超时）
        const startedAt = Date.now();
        try {
          runtimeNow.persistence.drainSessionNow(owner);
          return Date.now() - startedAt >= timeoutMs ? 'timeout' : 'ok';
        } catch (err) {
          logger.warn(
            `后台任务账本排干失败（owner ${owner}，降级继续）：${err instanceof Error ? err.message : String(err)}`,
          );
          return 'failed';
        }
      },
      appendEnd: (owner, data: JobEndEventData) => {
        const key = `${owner}:${data.jobId}`;
        const log = stack.driverOf(owner)?.session ?? ledgerOwnerLogs.get(key);
        ledgerOwnerLogs.delete(key);
        if (log === undefined) {
          logger.warn(`后台任务 ${data.jobId} 无法定位 owner ${owner} 活体日志，job/end 由重启核对补形`);
          return;
        }
        log.append(JOB_LEDGER_END_EVENT, data);
      },
    };
    const jobs = createJobRegistry({
      parallelLimits: { trigger: TRIGGER_JOB_PARALLEL_LIMIT, issue: ISSUE_PARALLEL_LIMIT_DEFAULT },
      emit: (event) => dispatch.emit('job_settled', event),
      ledger: jobLedger,
      warn: (message) => logger.warn(message),
    });
    jobsRef = jobs;
    jobs.registerKind('trigger');
    provideJobsService(scope, jobs);
    const readOpens = (pluginId: string) => readTriggerOpensLive(dataDir, pluginId);
    const triggers = new TriggerRegistry({
      getOpens: readOpens,
      makeStarter: createTriggerStarterFactory({
        stack,
        jobs,
        getOpens: readOpens,
        workspaceRoot: () => canonicalWorkspaceRoot(),
        warn: (message) => logger.warn(message),
        // capability/used 逐次落账（triggers.start-run 腿——C 批挂账 U3-5 兑现；
        // core: 豁免门检照记——豁免免的是门不是账）
        onCapabilityUsed: (pluginId, triggerName) =>
          audit.append('capability/used', { pluginId, capability: 'triggers.start-run', triggerName }),
      }),
    });

    // —— 子代理委派机器（D 批 D-2——第十二动词宿主侧真源）：kind 'subagent'
    // 构造自登（与 trigger 同表分立——词汇注册表纪律）；程序化注册面
    // （ctx.agent.registerSubagentProvider 受局面）两闸执法在件内。通知面
    // 桥（批 19c-1 兑现——结算走 submitText source='subagent-settled'
    // backgroundWave 后台唤醒族〔唤醒预算防「父派子→子结算→父再派」自激励
    // 环〕；审批挂起走父驱动 notifySubagentApprovalPending 恰一条幂等面）；
    // 结算钩子 onSettled 兑现（批 C-2——04 §11 定形注② goal foldDelegation
    // 喂入；「挂 19c-3+ goal 笔」挂账随本笔销）
    const subagents = createSubagentService({
      registry: jobs,
      // 单父扇出帽旋钮面（RP2——04 §10 扇出帽段：env BERRY_AGENT_MAX_CONCURRENT_
      // SUBAGENTS > 缺省 8；坏形 fail-loud 启动当场红）
      env,
      notify: {
        notifySettled: ({ parentSessionId, dedupeKey, content }) => {
          // 车道随起跑方声明位单源（04 §5 机器注入轮枚举扩——第四役）+ ①B 首投携同键 dedupeKey：
          // 写前定向扫同键幂等保护（同键同内容跳过，同键异内容按 SDK_MESSAGE_CONFLICT 拒写记 warn 不覆盖既存）
          const parentDriver = stack.driverOf(parentSessionId);
          if (parentDriver === undefined) {
            logger.warn(`子代理结算通知无处投递（父会话 ${parentSessionId} 无活体驱动）——注册表条目仍终态`);
            return Promise.resolve();
          }
          if (dedupeKey !== undefined) {
            for (const ev of parentDriver.session.events()) {
              if (ev.type !== 'user/message') continue;
              const data = ev.data as { dedupeKey?: unknown; content?: unknown } | undefined;
              if (data?.dedupeKey === dedupeKey) {
                // 统一提取纯文本（string 或 text 块数组与 ledger.ts extractUserText 同口径，不误报冲突）
                const existing =
                  typeof data.content === 'string'
                    ? data.content
                    : Array.isArray(data.content)
                      ? data.content
                          .filter(
                            (b): b is { type: 'text'; text: string } =>
                              typeof b === 'object' &&
                              b !== null &&
                              (b as { type?: unknown }).type === 'text' &&
                              typeof (b as { text?: unknown }).text === 'string',
                          )
                          .map((b) => b.text)
                          .join('')
                      : '';
                if (existing !== content) {
                  // 现行错误码表冲突码为 SDK_MESSAGE_CONFLICT（对应 05 §3.5 / 08 目标名 PROTOCOL_MESSAGE_CONFLICT）
                  logger.warn(
                    `[SDK_MESSAGE_CONFLICT] 子代理结算通知同键异内容（parent=${parentSessionId}, dedupeKey=${dedupeKey}）——拒写不覆盖既存消息`,
                  );
                }
                return Promise.resolve({ status: 'injected', seq: ev.seq });
              }
            }
          }
          const run = stack.submitText(parentSessionId, content, {
            source: 'subagent-settled',
            ...(dedupeKey !== undefined ? { dedupeKey } : {}),
            backgroundWake: true,
            backgroundLane: true,
          });
          if (run === undefined) {
            logger.warn(`子代理结算通知无处投递（父会话 ${parentSessionId} 无活体驱动）——注册表条目仍终态`);
            return Promise.resolve();
          }
          return run;
        },
        notifyApprovalPending: ({ parentSessionId, jobName, approvalId, toolName, reason }) => {
          const driver = stack.driverOf(parentSessionId);
          if (driver === undefined) {
            logger.warn(
              `子代理审批挂起通知无处投递（父会话 ${parentSessionId} 无活体驱动；Job ${jobName}）——审批仍挂起待答`,
            );
            return Promise.resolve();
          }
          return driver.notifySubagentApprovalPending({
            jobName,
            approvalId,
            toolName,
            ...(reason !== undefined ? { reason } : {}),
          });
        },
      },
      warn: (message) => logger.warn(message),
      // 结算钩子（04 §11 批 C-2 定形注②三定值）：①goalId 经 activeFor(父会话)
      // 反查（一会话一 active 不变量；无 active goal = 静默 no-op 不 warn——
      // 结算非 goal 起跑是常态）；②换算率 structured?.messageCount ?? 1（缺席
      // 折 1 保底防绕预算——窄型守卫：第三方 provider 可铸自有 structured 形，
      // 非数形同折 1）；③goalService 晚绑槽消费 + foldDelegation 幽灵守卫由
      // 调用位既有 try/catch warn 隔离辖（subagent/service.ts 结算位——service
      // 层防御吞，钩子内不重复吞）。换算率偏保守注（冷读闸 minor 定谳照实注）：
      // messageCount 含 user/assistant 双侧而 budgetMessagesUsed 前台腿只计
      // assistant——折叠偏保守向（多折早刹），与预算 fail-closed 同向无害。
      onSettled: ({ parentSessionId, result }) => {
        const service = goalServiceRef;
        if (service === undefined) return; // goal 件未装载（noPlugins 形/前置窗）——no-op
        const active = service.activeFor(parentSessionId);
        if (active === undefined) return; // 无 active goal——静默 no-op
        const structured = result.structured as { messageCount?: unknown } | undefined;
        const units = typeof structured?.messageCount === 'number' ? structured.messageCount : 1;
        service.foldDelegation(active.id, units);
      },
    });

    // —— oauth 流注册表（c-6——03 §10.9 oauth 案）：host-owned 单真身
    // （createJobRegistry 同形先例——纯内存装载代内生命周期），三消费位共
    // 用同表：plugin-boot fork 绑定（ctx.secrets.registerOAuthFlow 注册面）+
    // core:credentials 人面动词（/credentials oauth 解析腿）+ 刷新链巡检面。
    // SSRF 守卫 fetch（2026-09-09 守卫批——挂账收口）：web 卫生单源包裹真身
    // fetch（协议白名单 + 字面/DNS 私网拒 + redirect 钉 manual 不跟随）——
    // credentials 件无 web 边（loop 只认 StreamFn 同律），守卫属宿主裁决权
    // 装配位注入；人面发起腿与刷新链腿共用同守卫实例。底层腿 = dns-pin
    // 同包 pinnedFetch（rb-2 勘正——fetch 与钉死 dispatcher 同包律；旧形
    // 全局 fetch × 包 Agent 在现役配对下确定性互斥必抛，跨包形禁区）
    const oauthFlows = createOAuthFlowRegistry();
    const oauthFetch = createSsrfGuardedFetch(pinnedFetch);
    // in-process 真工厂注册（批 19c-1 兑现）：委派深度登记表（boot 全局层
    // 工具执行时语境真源）+ DEFAULT_SUBAGENT_PROVIDER 位接线（声明式 def
    // bound provider late-binding 同位解析）
    const delegationSessions = createDelegationSessionTracker();
    subagents.registerProvider(
      DEFAULT_SUBAGENT_PROVIDER,
      createInProcessSubagentProvider({
        stack,
        tracker: delegationSessions,
        warn: (message) => logger.warn(message),
        // reserve 线判定（批 H——04 §5 非交互子代理 90% 线强停）：投影读面与
        // 预警三档同账（backgroundUsage 单源），阈值常量 SUBAGENT_RESERVE_THRESHOLD
        reserveBreached: () => stack.llm.backgroundUsage().ratio >= SUBAGENT_RESERVE_THRESHOLD,
        // skills 键解析位（⑤ 批——06 §11.6 skills 键存在性执法的装配位单
        // 真身）：scope 晚绑取用与 resyncPluginSkillLayers/closer 同形（换代
        // 自适——/reload 重挂 core:skills 即换新 registry 实例）；--no-plugins
        // 或 core:skills 缺席形 tryGet undefined → skills 键 spawn 拒
        //（fail-closed 同 requires 语义，不静默丢注入）
        resolveSkill: (name) => scope.tryGet<SkillsRegistry>('skills')?.get(name),
      }),
    );
    // boot 全局层工具执行时语境解析闭包（批 19c-1——深度登记表 ?? 根 1；
    // 父面枚举 = 活体驱动 toolNames 快照，纯对话形 undefined 不可枚举）：
    // 两消费位同源单闭包——core:subagent 件 deps 位与程序化腿物化 toolDeps
    // （遗漏审计批 G——注册即派生消费腿与声明式腿同语境同形）
    const subagentSessionContext = (sessionId: string) => {
      const depth = delegationSessions.depthOf(sessionId) ?? 1;
      const toolNames = stack.driverOf(sessionId)?.toolNames;
      return { depth, ...(toolNames !== undefined ? { availableTools: toolNames } : {}) };
    };
    // 插件层物化钩子槽（RP5 物化腿——runBoot 内 core:subagent apply 经 sink
    // 覆写本槽〔末位胜出——/reload 换代重挂〕；resyncPluginAgentLayers 于
    // 装载收口后经此取钩子喂 activated 行的 agentDirs 投影）
    let subagentLayerResyncHook: SubagentLayerResyncHook | undefined;

    // —— memory 件 LLM seam 适配器（批 19b-2——词面独立律：memory 席 DAG 无
    // llm 边，LlmService→MemoryLlmFace 的适配归装配根）。UserMessage.timestamp
    // 必填位适配器补（契约无时钟缺省）；priority 缺省 'background'（周期路属
    // 后台道——04 §5 预算闸门执法位）；result 结构超集直返（AssistantMessage
    // ⊇ {content}，文本面提取 llmTextOf 在件内）——
    const memoryLlm: MemoryLlmFace = {
      complete: (req) =>
        stack.llm.complete({
          ...(req.systemPrompt !== undefined ? { systemPrompt: req.systemPrompt } : {}),
          messages: req.messages.map((m) => ({ role: 'user' as const, content: m.content, timestamp: Date.now() })),
          priority: req.priority ?? 'background',
          // 单发计量归因（04 §5 mq）：sessionId 穿线 → metering 声明（真源在
          // review/consolidate 调用位——本适配器只透传）
          ...(req.sessionId !== undefined ? { metering: { sessionId: req.sessionId } } : {}),
        }),
      canAfford: (priority) => stack.llm.canAfford(priority),
    };

    // —— goal 件摘要 seam 适配器（批 #99——词面独立律同上：goal 席 DAG 无 llm
    // 边，LlmService→GoalSummarizerFace 适配归装配根）：04 §3.7 轮间沉淀
    // complete 单发；priority 恒 'background'（周期道预算闸门执法位——沉淀属
    // 后台道非用户可见请求）；结果文本面提取 llmTextOf（memory 件单源复用）
    // + maxChars 截断（超帽截断归实现侧——GoalSummarizerFace 契约）。
    const goalSummarizer: GoalSummarizerFace = {
      complete: async (req) => {
        const result = await stack.llm.complete({
          messages: [{ role: 'user', content: req.prompt, timestamp: Date.now() }],
          priority: 'background',
          // 单发计量归因（04 §5 mq）：goal 绑定会话穿线 → metering 声明
          ...(req.sessionId !== undefined ? { metering: { sessionId: req.sessionId } } : {}),
        });
        return { text: llmTextOf(result.message.content).slice(0, req.maxChars) };
      },
    };

    // —— issue 凭证迁移（c-5——03 §10.9「env 与库优先级」兑现）：插件凭证
    // 库优先（host 域两名 github-token / issue-webhook-secret——/credentials
    // add 录入即生效，词面收编入盒）、env 过渡载体回落（既有装机不破——
    // BERRY_AGENT_GITHUB_TOKEN / BERRY_AGENT_ISSUE_WEBHOOK_SECRET 19e 词面
    // 维持）；密钥腐坏 PERSIST_SECRET_UNREADABLE fail-loud 既有律维持（store
    // 读抛即装配失败档——不静默降级 env）
    const issueToken =
      runtimeNow.persistence.store.getCredential(HOST_NAMESPACE, ISSUE_GITHUB_TOKEN_NAME)?.apiKey ??
      (env.BERRY_AGENT_GITHUB_TOKEN !== '' ? env.BERRY_AGENT_GITHUB_TOKEN : undefined);
    const issueSecret =
      runtimeNow.persistence.store.getCredential(HOST_NAMESPACE, ISSUE_WEBHOOK_SECRET_NAME)?.apiKey ??
      (env.BERRY_AGENT_ISSUE_WEBHOOK_SECRET !== '' ? env.BERRY_AGENT_ISSUE_WEBHOOK_SECRET : undefined);

    // —— crash-loop 守卫判定（无人值守深化批——04 §5 supervisor 防环连续性
    // 定谳②⑥：durable boot 史单键 + 启动判序，装配序早期单点判——先于
    // createCorePlugins 装配，结果经 CorePluginHostDeps.bootRecoveryGuard 可选
    // 槽传 goal/issue 两件。store face = persistence.store getStoreState/
    // setStoreState 直传（与 issue 件 state 注入同源——better-sqlite3 同步
    // 直写面）；:memory: 诊断形照跑（写 :memory: 不触真键——定谳⑤f：双
    // daemon 同 dataDir 竞速由启动序单活跃机占标记先于开库封闭，memory 形
    // 主库在内存即无跨进程面）。判毕即写新值（cleanExit:false——启动先自我
    // 标记非正常，clean 位由尾位 closer 翻真）；读/写失败件内自吞降级
    // warn（active=false 本轮不守卫——防线缺席非恢复断裂）。
    const bootGuardStore: BootGuardStore = {
      getStoreState: (key) => runtimeNow.persistence.store.getStoreState(key),
      setStoreState: (key, value, options) => runtimeNow.persistence.store.setStoreState(key, value, options),
    };
    // 进程 boot 判一次全程不变——runBoot 闭包捕获冻结布尔（/reload 换代重跑
    // 两扫描腿读同一冻结判定，engaged 恒跳过，语义一致——定谳⑥）
    const bootGuard = judgeBootGuard(bootGuardStore, { warn: (message) => logger.warn(message) });

    // —— 宿主级 budget-extended 广播件（u-3——04 §5 定形注①：canAfford 恢复
    // watcher 自 issue 会话工厂私有升格宿主件，装配根单真身三停靠面同播
    // [issue 停靠项 / goal 停靠项 / 会话级停靠项]；电平判语义不变——有停靠
    // 项且 canAfford 恢复即触发，恢复判据覆盖日池翻转与提额两形）。
    // canAfford 窄面与 issue 工厂同源单点（stack.llm.canAfford('background')）
    const budgetBroadcast = createBudgetBroadcast({
      canAfford: () => stack.llm.canAfford('background'),
    });
    runtime.registerCloser({
      label: 'budget-broadcast',
      fn: () => Promise.resolve(budgetBroadcast.dispose()),
    });

    // —— exec 内建渲染器（07 §4.1 ⑥ 内建渲染器挂载位 + TUI 对标 Codex 批 R17
    // 之一/R28）：bash 卡体归**宿主 exec 输出窗**——renderResult 返回 null =
    // 显式让位（宿主缺省形接管 = exec 输出窗：折叠尾 3 屏行 DIM / 展开全量
    // 正常亮度 / SGR 保色——游程源是铸卡位 cardBodyStyledOf 的 bodyRuns 单源）。
    // 退出码行与分节标记的呈现层分诊随窗自持（channels tool-card 件
    // classifyExecBodyLine——退出状态由卡头标题 `Exited (status N)` 承载），数据
    // 面（exec/bash.ts 结果文本）不动。修前形 = 渲染器返回逐行行集 → 插件腿
    // 非 null → 插件行路剥色硬截，exec 输出窗在生产永不可达（exec-diff-005 P0）
    // ——渲染器行集是无色 plain 行，携入即与 bodyRuns 双源，故只让位不产行。
    // 注册位维持宿主装配处（注册表法「受理不拒」含内建名——插件对 bash 注册
    // 非 null 行集仍后写胜出，插件渲染钩子优先律与回落恒在律不破）。
    const execRendererDispose = registerToolRenderer('bash', {
      renderResult: () => null,
    });
    runtime.registerCloser({
      label: 'exec-tool-renderer',
      fn: () => Promise.resolve(execRendererDispose()),
    });

    // —— issue headless 会话真工厂（成熟度缺口 #5——04 §5 停靠/唤醒腿的
    // 生产承载；subagent-factory 同族 in-process 形）：canAfford 窄面注入
    // background 档日池判（词面独立律——工厂不自持预算知识）；warn 走宿主
    // logger；广播件注入（唤醒 watcher 升格宿主件后工厂只持登记面）。closer
    // 注册序即 drain 序（注册序串行）：conversation-manager closer 先拆全部
    // 驱动（在飞 run 协作中止 → runRound 自然收口 failed『run 被外部中止』），
    // 本 closer 后到——停靠项 resolve paused（retain 语义：worktree/授予全
    // 保留归 orphanScan 重入），dismantle 幂等双跑无害
    const issueSessionFactory = createIssueSessionFactory({
      stack,
      canAfford: () => stack.llm.canAfford('background'),
      warn: (message) => logger.warn(message),
      broadcast: budgetBroadcast,
      // 编排层时滞帽（04 §3.8.3——watchdog 第三判据）：装配根单次解析单源
      //（stack.watchdog——「编排 ≥ 流层」不变式已在此前交叉校验）
      stallTimeoutMs: stack.watchdog.sessionStallTimeoutMs,
    });
    runtime.registerCloser({ label: 'issue-session-face', fn: () => Promise.resolve(issueSessionFactory.dispose()) });

    // —— session/lifecycle 活体词预注册（e2-4——04 §6 会话活体广播）：插件
    // 装载期订阅（ctx.events.subscribeSessionLifecycle）先于首会话起跑——驱动
    // 构造器自举够不着 boot 时点，装配根预注册兜底（job_settled 同律；驱动
    // 自举幂等跳过已注册词，独立装配形双源不撞）
    if (!dispatch.isRegistered(SESSION_LIFECYCLE_EVENT)) {
      dispatch.registerEventNames([SESSION_LIFECYCLE_EVENT]);
    }

    // —— approval/settled 活体词预注册（挖掘 31 轮 [1]——审批决策落史行直播
    // 腿）：TUI 订阅位（tui-entry）先于首会话 wiring 构造——与 wiring 双保险
    // 同批落（单落任一侧：tui-entry 先订阅即抛 EVENT_NOT_REGISTERED 杀 TUI /
    // 独立装配 emit 抛；同词二次注册撞 EVENT_DUPLICATE，isRegistered 先查）
    if (!dispatch.isRegistered(APPROVAL_SETTLED_EVENT)) {
      dispatch.registerEventNames([APPROVAL_SETTLED_EVENT]);
    }

    // —— 插件装载：启用清单损坏 fail-loud 属启动失败档（用户可自修配置错——
    // 干净退出不写 crash.log）；余装载失败走行级隔离不入本档 ——
    try {
      // 卸载换代槽的一次性 closer（注册序位 = 原 plugin-boot 直注册位：
      // conversation 栈之后 = 插件卸载晚于对话栈拆解；fn 读槽恒跑最新代）
      runtime.registerCloser({
        label: 'plugin-unload',
        fn: async () => {
          await pluginUnloadRef.current?.();
        },
      });
      // boot 重跑闭包定型（seam 真身全闭包捕获——/reload reapply 与首次
      // boot 同一函数同一装配面）；noPlugins 经参传入：救援环律（07 §5
      // 「/reload 读盘不受旗标影响」）——reload 恒以 false 形调用（旗标
      // 只管启动期短路，人面显式 reload 即显式装载请求）。rt = narrowed
      // 承接（let runtime 在闭包内失窄化——直线位 const 固化）
      const rt = runtime;
      runBoot = (noPluginsFlag, pluginFile) =>
        bootPlugins({
          runtime: rt,
          scope,
          dispatch,
          // 钩子派发段 guard 开合面（全部插件 ctx 钩子派发两腿共用装配根同一
          // guard——窗的作用域 = 该次派发的异步语境；只读面已随 stack 注入
          // llm 双入口，ctx.ui 窗判消费同一真身只读位〔ix-2〕）
          hookDispatchGuard,
          // ctx.ui 消费腿通道核窄面（ix-2——07 §4.3 消费腿条款）：ChannelsService
          // 七原语结构适配闭包（notify 首参空位——核层 void 该位恒扇出语义；
          // 活集真源注入位——委派 SessionManager.isLive 单源〔07 §4.3
          // 锚时效活集真源批：通道核在册集是 TUI 呈现路由位、非活性判据——
          // serve/webui/SDK 活会话结构性不在册〕）。fork 级联共享单真身。
          channelsUi: {
            notify: (message, opts) => stack.channels.notify('', message, opts),
            confirm: (sid, message, opts) => stack.channels.confirm(sid, message, opts),
            select: (sid, message, choices, opts) => stack.channels.select(sid, message, choices, opts),
            input: (sid, message, opts) => stack.channels.input(sid, message, opts),
            questions: (sid, questions, opts) => stack.channels.questions(sid, questions, opts),
            setStatus: (sid, status) => stack.channels.setStatus(sid, status),
            setWidget: (sid, node) => stack.channels.setWidget(sid, node),
            hasAudience: () => stack.channels.hasAudience(),
            isSessionLive: (sid) => stack.manager.isLive(sid),
          },
          // ctx.ui 降档 warn 出口（setStatus/setWidget 无锚 no-op 一行的呈现位）
          uiWarn: (message) => logger.warn(message),
          // 渲染器注册面受局面（收官批③——ctx.ui.registerRenderer 受理委派
          // channels renderers 模块单册；后写胜出/受理不拒/disposer 现任守卫
          // 全在真源，装配只闭包注入——「装配根闭包注入」先例）
          renderers: { registerToolRenderer },
          commands: stack.channels.commands,
          llm: stack.llmRuntime,
          triggers, // ctx.triggers.register 受局面（C 批——缺席时该动词响亮缺位）
          subagents, // ctx.agent.registerSubagentProvider 受局面（D 批 D-2——同上）
          // 程序化子代理物化 toolDeps（消费腿——遗漏审计批 G：注册即派生的
          // 装配链接线；bootPlugins 内以 toolRegistry 铸造物化回调透传动词层）
          subagentToolDeps: { service: subagents, sessionContext: subagentSessionContext },
          // Job 归属围栏收口腿（Job 消费面批桥二——04 §10 定形）：卸载 closer 序
          // 对 activated 逐插件 closeOwner（owner = 插件 id 的收口执法位）
          jobs,
          // 界面后端注册面受局面（U3 批 U3-4——ctx.channels.registerUiBackend
          // 委派 ChannelsService 插件域腿；门检 channels.ui-backend 前置在动词内）
          uiBackends: stack.channels,
          // 会话血缘判定面（e2-4——ctx.events.subscribeSessionLifecycle tree 档
          // 过滤受局面）：真身 = 会话维视图 isSameTree（05 §9 parent_id 链单源）
          sessionLineage: { isSameTree: (a, b) => stack.sessionView.isSameTree(a, b) },
          // 跨会话操控受理器真身（e4-3——ctx.get("sessions-control") fork 绑定
          // 位）：plugin-boot 逐插件 bindControlForPlugin 铸 caller 闭包（插件
          // 道归因 plugin:<id>——传入面无 caller 位，伪造结构性不存在）
          sessionsControl: stack.sessionsControl,
          // 进程级 doors 段活体取值器（开门制扩展批 2026-09-09——observe-cross
          // 专属分立判定位消费：订阅 all 档门检行 opens ∥ doors 并判）
          crossDoors: () => readDoorsSegmentLive(dataDir),
          // 宿主项目上下文段（03 §2.5 A4——CLI/SDK 进化批）：workspaceRoot
          // 解析器 = manager 活体镜像（日志登记值单源）?? 库行（重启后续接
          // 会话在 manager 入册前的首物化形）；两源皆缺 = 段空串（materialize
          // 滤空不占位——零段诚实缺席）
          projectInstructions: {
            workspaceRootOf: (sessionId) =>
              stack.manager.workspaceRootOf(sessionId) ?? rt.persistence.store.getSessionRow(sessionId)?.workspaceRoot,
          },
          // session_start 补播腿活体会话册取值器（03 §2.4 主表行补播腿——
          // 2026-10-16 硬伤处置第三批·②落码笔）：真身 = manager 活体投影
          // listActive()（入册序单源——records Map 迭代序）；装载收口对在册
          // 既存会话补发 replay:true（boot 时点近零属常态、/reload 换代全册补）
          sessionStartReplay: () => stack.manager.listActive(),
          // B4 旗标值穿线（入口 parseCli 产物 → ctx.flags.of 只读值位）
          ...(options.pluginFlags !== undefined ? { pluginFlags: options.pluginFlags } : {}),
          // 压缩席位容器（U4-3——ctx.get("compaction") fork 绑定位）：真身 =
          // conversation-stack 装配的 createCompactionSlots 单真身（服务三 seam
          // 中 getConfig/getProvider 两容器位已在 stack 内接线；此处逐插件
          // bindForPlugin 绑窗真源 + fork.effect 卸载回收兜底）
          compaction: stack.compactionSlots,
          // 插件道路由受理器（U5-2——fork 绑定位：窗/门真源绑本插件 handle +
          // fork.effect 卸载回收兜底；席位判 core:sdk 行在场在 plugin-boot）
          sdkRoutes: pluginRoutes,
          // sessions 受理面基础面真身（ag 批 cs-D2——03 §4.5 定形注：fork 绑
          // 定位。真身上方共享根废止位铸；plugin-boot 逐插件
          // bindSessionsForPlugin 绑 caller 归因 + 行籍闸——core:memory 差分
          // 落账腿同批随动，归因键 plugin:core:memory 不匿名）
          sessions: sessionsFace,
          // 插件凭证面装配位（c-3——store = persistence.store 凭证投影真身直传
          // 〔词面独立律 compat 面，对拍测试互证〕；core:credentials 席在场判在
          // plugin-boot；oauthRegistry = c-6 流注册表真身——fork 绑定成
          // registerOAuthFlow 面；两审计 seam 真接线（c-3 挂账 U3-5 兑现——
          // 05 §1.1）：越域读命中 → capability/used〔seam 载荷原形——含
          // namespace/name 归因键〕、oauth 流写/轮换 → credentials/changed）
          secrets: {
            store: runtimeNow.persistence.store,
            oauthRegistry: oauthFlows,
            onCapabilityUsed: (payload) => audit.append('capability/used', { ...payload }),
            onCredentialChanged: credentialsWrite.onCredentialChanged, // 单源（audit 创建位一定义）
          },
          // 进程级审计流面（U3 批 U3-5——auditSink 透传 + boot plugin/opens 幂等 diff）
          audit,
          // 装载史世代面（装载史批 h-3——boot 完成尾落行 + reapply 尾换代同点）
          loadHistory,
          // grants 装载账 fence 快照（05 §1.1 行 80——2026-10-16 硬伤处置第三
          // 批·①段一）：workspace 锚根 canonical 单源（canonicalWorkspaceRoot）
          // + boot 解析档位（bootSandboxMode 一处解析——CLI > settings > 代码
          // 常量；/reload reapply 重跑 runBoot 同一闭包 = 快照随换代重算、
          // plugin/grants diff 幂等落）。快照语义不变（boot 定死 /reload 重算）
          // ——下方两槽是 live 侧接线（①段二 live 收尾——装配根接线批）：
          //  - sessionMode：fence 根 live 推导随调用时点会话档位 fold（04
          //    §7:263 编舞条款「档位动态面」）。活体真源 = stack.driverOf——
          //    工具调用只发生在活体 run 内、切档事件即时可见；sessionId 缺席
          //    或无活体 driver（未开/已 retire）= boot 档诚实 fallback（不落
          //    durable 回读——driverOf 活体单源定谳）；fold 真源
          //    foldSessionSandboxMode（tui-entry/webui-bridge 既有消费先例）。
          //  - grantedRoots：worktree 授予根 live 并入（04 §7:267 补钉①）——
          //    worktreeService 单真身（:539 件/栈同源双注），provider 内仅
          //    workspace-write 档并入（越档授予无效）。
          grantsFence: {
            workspace: canonicalWorkspaceRoot(),
            mode: bootSandboxMode,
            sessionMode: (sessionId) => {
              const driver = sessionId === undefined ? undefined : stack.driverOf(sessionId);
              return driver === undefined
                ? bootSandboxMode
                : foldSessionSandboxMode(driver.session.events(), bootSandboxMode);
            },
            // 缺席 = 无授予根（显式契约——不倚赖「空键自然 Miss」的 Map 巧合）
            grantedRoots: (sessionId) => (sessionId === undefined ? [] : worktreeService.grantedRoots(sessionId)),
          },
          noPlugins: noPluginsFlag,
          // 快速试件（eco-3a——启动期一次性注入；reapply 单参调用时 undefined）
          ...(pluginFile !== undefined ? { pluginFile } : {}),
          // 卸载换代槽（03 §5.7——本代卸载序改写槽，上方一次性 closer 读槽）
          unloadRef: pluginUnloadRef,
          version: options.version,
          // 宿主 API 面版本（ag 批 DP2——03 §8.4 定形注④）：运行时单源 =
          // 宿主 package.json 同文件补读 apiVersion（同文件双值 version +
          // apiVersion——人工同步纪律消灭）；options.apiVersion = 测试注入面
          apiVersion: options.apiVersion ?? readHostApiVersion(),
          // core: 官方件注册表缺省单源（批 19a——测试注入面/诊断覆盖经 options；
          // 工厂形升级批 19b-1：dataDir 等宿主真身经 CorePluginHostDeps 入件；
          // 16 件逐纵切笔入册，见 core-plugins.ts）
          corePlugins:
            options.corePlugins ??
            createCorePlugins({
              dataDir: rt.dataDir,
              // R141 内建模型工具 request_user_input 开关（settings.json 缺省 false）与能力探针
              requestUserInputEnabled: settingsLoad?.settings.requestUserInput === true,
              hasQuestionsBackend: () => stack.channels.hasQuestionsBackend(),
              // R50 用户侧禁用技能集读面（宿主装配注入——插件零 settings 知识）
              disabledSkillPaths: () => disabledSkillPaths,
              // :memory: 形态位（75 轮件2——单源 HostRuntime.memory 透传：
              // exec 件 children.json 写位门控，同构诊断形零落盘承诺）
              memory: rt.memory,
              // crash-loop 守卫判定冻结值（定谳②——boot 判一次全程不变：
              // /reload 换代 runBoot 重跑，两扫描腿读同一冻结布尔）
              bootRecoveryGuard: bootGuard.active,
              // R1 桥 confine 档位（沙箱立题批次 3——03 §10.1:915-918/
              // §10.2:935）：boot 一处解析值（CLI > settings > 代码常量——与
              // grantsFence 同源同值）→ MCP/LSP 两桥 spawn confine 的
              // policy.mode 单源传入
              bootSandboxMode,
              // worktree 服务共享位（件/栈同源双注之二——issue 编排授予与
              // 会话内工具消费同台账；见 stack 前单真身注）
              worktree: worktreeService,
              // memory 件数据面（批 19b-2——sqlite 主闸恒接线；fts 双 seam 同
              // Store 直传——词面独立律 compat 面，对拍测试互证）
              sqlite: () => runtimeNow.persistence.store.sqlite(),
              // 单会话收口订阅面（发现 ⑯）：memory 件简报冻结缓存收口摘除
              // ——末位覆写（/reload 换代新件重订阅即顶替旧代 feed）
              subscribeSessionRetire: (feed) => {
                sessionRetireFeed = feed;
              },
              // 活体日志优先（write-behind 在飞事件不落盘——driver 在场时读
              // 内存面零缺口）；驱动已收口的外部会话兜底落盘读
              fetchEvents: (sessionId) =>
                stack.driverOf(sessionId)?.session.events() ??
                runtimeNow.persistence.loadSession(sessionId).log.events(),
              ftsSearch: rt.persistence.store,
              ftsMaintenance: rt.persistence.store,
              llm: () => memoryLlm,
              // 命令输出面（source = 归因字面——调用件自报：memory-export/import
              // 归因 'memory'、/tick 归因 'tick'；sessionId 位呈现侧路由后端自决）
              notify: (source, message) => stack.channels.notify(source, message),
              // B3 联动腿链句柄外露（04 §3.3 条 8——受局面在场链创建后回填
              // 上方槽位；seam.refreshNow 运行期惰性取）
              credentialsChainSink: (handle) => {
                credentialsChain = handle;
              },
              // 子代理委派面两位（批 19c-1）：service 真身 + boot 全局层工具
              // 执行时语境解析闭包（上方提取位——程序化腿物化 toolDeps 同源）
              subagents,
              subagentSessionContext,
              // 插件层物化钩子接收位（RP5 物化腿——03 §6.3 兑现）：core:subagent
              // apply 换代重挂即覆写本槽（末位胜出——同 subscribeSessionRetire
              // 律）；resyncPluginAgentLayers 装载收口后经此取钩子喂 activated 行
              subagentLayerResyncSink: (hook) => {
                subagentLayerResyncHook = hook;
              },
              // goal 会话日志读面（批 19c-3——goal 件主闸二）：活体日志优先
              // （driver 在场读内存面），驱动已收口的外部会话兜底落盘读；
              // 长度经 events() 视图取长（O(1)——内部数组直视图非拷贝）
              goalSession: {
                events: (sessionId) =>
                  stack.driverOf(sessionId)?.session.events() ??
                  runtimeNow.persistence.loadSession(sessionId).log.events(),
                length: (sessionId) => {
                  const log = stack.driverOf(sessionId)?.session ?? runtimeNow.persistence.loadSession(sessionId).log;
                  return log.events().length;
                },
                // u-3 停靠词落笔真身（04 §5 定形注②③）：幂等开驱动（冷会话
                // 落词前置——goal 停靠可在无在飞驱动时发生〔scheduler 池检
                // 形〕）+ session/paused 词落账（word 已随本批入册核心词表）
                appendPaused: (sessionId) => {
                  const driver = stack.driverOf(sessionId) ?? stack.manager.open(sessionId).driver;
                  driver.session.append('session/paused', { reason: 'budget' });
                },
                // L4-1 boot 重挂腿两读透传（04 §5 停靠登记 daemon 重启恢复律）：
                // 装载期属冷读窗——恒走库读（persistence.queryEvents 尾窗窄读
                // + store.getSessionRow last_seq），**不走 driverOf 活体优先**
                // （boot 时点在飞驱动缺席是常态非兜底；库即 durable 真源）。
                // 结构兼容 goal 件 GoalSessionFace 可选两法（缺席 = 扫描跳过）
                queryEvents: (filter) => runtimeNow.persistence.queryEvents(filter),
                getSessionRow: (sessionId) => runtimeNow.persistence.store.getSessionRow(sessionId),
              },
              // goal 沉淀摘要窄面（批 #99——上方适配器真身；缺席律不适用：
              // 适配器零依赖构造恒在场，goal 件内 summarizer 缺席走确定性回退）
              goalSummarizer,
              // 全环捕获位（s 批）：批 C-2 起恒接（内部槽回填供 onSettled 折叠
              // 腿消费——03 §10.5 U10 ⑥「生产恒缺席律」翻档）+ 外部位串联
              // （e2e rig lifecycle 通道不互斥）
              goalServiceSink: (service) => {
                goalServiceRef = service;
                options.goalServiceSink?.(service);
              },
              // checkpoint 两 seam + 焦点会话位（批 19c-4——05 §5.3 词面独立律）：
              // 语境面 contextOf 活体双单源（lastClosedBoundary 取活体日志 +
              // workspaceRoot 取 manager 活体镜像 workspaceRootOf——03 §10.7
              // 「锚不能走库读」律）；活体缺席回退 loadSession 行值（undefined
              // 语义保真：hasSession 判在场，不走 listSessions limit=100 截断窗
              // 反查——行落窗外反查落空会误报「会话不存在」、gate 判据 2b 静默
              // 放行 pre-mutation 快照安全网）；fork 面 = SessionManager.fork
              // 直赋（05 §5.0 判别子集形；箭头包装保 this 绑定）；焦点会话 =
              // channels.focusedId（/rewind 发起会话真源）
              checkpointSession: {
                contextOf: (sessionId) => {
                  const liveLog = stack.driverOf(sessionId)?.session;
                  if (liveLog !== undefined) {
                    return {
                      lastClosedBoundary: liveLog.lastClosedBoundary(),
                      workspaceRoot: stack.manager.workspaceRootOf(sessionId) ?? '',
                    };
                  }
                  // 冷会话（无在飞驱动）：id 直读判在场（无截断窗）+ 行值回退
                  if (!runtimeNow.persistence.hasSession(sessionId)) return undefined;
                  const loaded = runtimeNow.persistence.loadSession(sessionId);
                  return {
                    lastClosedBoundary: loaded.log.lastClosedBoundary(),
                    workspaceRoot: loaded.row.workspaceRoot ?? '',
                  };
                },
              } satisfies SessionContextFace,
              checkpointFork: {
                // 分叉血缘 notice（07 L283 R187——主控裁「现行全部 fork 入口同接」：
                // /rewind restore 的分支会话经本闭包接 conversation 层单源 helper；
                // forked 才接、落点在消费位非 fork 体内〔05 §5.2 露头契约〕；父题取
                // manager 展示题读面——父无题只给短 id。恢复路自带显式题
                // rewind:<id>——缺省题不介入）
                fork: async (sourceSessionId, options) => {
                  const outcome = await stack.manager.fork(sourceSessionId, options);
                  if (outcome.status === 'forked') {
                    const parentTitle = stack.manager.displayTitleOf(sourceSessionId);
                    appendForkLineageNotice(outcome.driver.session, {
                      parentId: sourceSessionId,
                      ...(parentTitle !== undefined ? { parentTitle } : {}),
                    });
                  }
                  return outcome;
                },
              } satisfies RewindForkFace,
              // 拍摄前屏障 seam 真身（2026-10-07 D② 治本批——05 §5.3 定形注）：
              // persistence.drainSessionNow 透传——gate 拍（判据 4 后 capture 前）
              // 与 pre-rewind 保底拍前同步排干该会话 write-behind 在队事件，
              // boundarySeq 拍下即有 durable 承载（contextOf 活体边界读 +
              // write-behind 滞后 → 拍后崩溃/sever/毒丸致 durable 永久短于
              // boundarySeq 的崩溃窗根除）
              checkpointDrain: (sessionId) => runtimeNow.persistence.drainSessionNow(sessionId),
              focusSessionId: () => stack.channels.focusedId ?? undefined,
              // ——批3 三位（2026-09-30 会话管理命令批——05 §5.3 翻案笔①③）——
              // openRewindPicker 经上方 late-bound 槽间接（backend 晚于装载
              // 构造——回填前调即 false，件内落 usage 兜底）；adopt 切前台 =
              // /new 编舞同款权威路（registerSession + focus；ctx.channels 只露
              // registerCommand/registerUiBackend 不露 focus——切焦属宿主呈现
              // 域，ΔA⇏ΔC 故经 deps 注入）；focusRunning = busy 守卫判据
              //（driver running 真源在 conversation，经 DAG 从 checkpoint 域
              // 不可达——deps 注入位）
              openRewindPicker: (entries, actions) => rewindOpener.current?.(entries, actions) ?? false,
              adoptSession: async (sessionId) => {
                stack.channels.registerSession(sessionId);
                await stack.channels.focus(sessionId);
              },
              focusRunning: () => {
                const id = stack.channels.focusedId;
                return id === null ? false : (stack.driverOf(id)?.running ?? false);
              },
              // 宿主版本（批 19d——mcp 件 initialize 握手 clientInfo.version
              // 披露「对齐 package.json」单源位：装配选项 version 同源）
              version: options.version,
              // —— HTTP 面族十位（批 19e——sdk/webui/obs/issue 件装载态接线）——
              // sdk 面工厂真身（core:sdk 件承载位：daemon/serve/TUI 开面消费
              // 件在场 kit；stdio 不依赖件装载态——F16）
              sdkFaceFactory: createSdkHttpFace,
              // 插件道路由受理器（U5-2——kit 透传位：三入口经 core:sdk 件
              // kit 'sdk-http-face' 消费 snapshot/attachFace；件禁用 ⇒ kit
              // 缺席 ⇒ daemon 拒启/TUI·前台 warn 不开面 ⇒ 受理账无人 replay
              // ——「sdk 禁 ⇒ 面亡 ⇒ 路由全灭」语义族闭环）
              sdkPluginRoutes: pluginRoutes,
              // webui 挂载闭包（core:webui 件 kit——面级 handle + 可选
              // staticDir；开面晚于装载的晚绑形，件 apply 期只透传闭包）
              webuiFaceMount: (face, mountOptions) =>
                mountWebuiOnFace({
                  stack,
                  face,
                  ...(mountOptions?.staticDir !== undefined ? { staticDir: mountOptions.staticDir } : {}),
                  // /export 端点拼装源（2026-09-17 TUI 余量收官批②——第三
                  // 消费位注入）：事件双事实源（驱动活体优先〔write-behind 未
                  // flush 事件也在场〕→ 库行回退 loadSession——已闭会话近史
                  // 兜底照常返体）+ 行面元数据现读；与 /export TUI 命令面
                  // eventsOf 同式（:1312 域内既有先例——双事实源纪律单源同构）
                  exportSource: {
                    rowOf: (sessionId) => runtimeNow.persistence.store.getSessionRow(sessionId),
                    eventsOf: (sessionId) => {
                      const driver = stack.driverOf(sessionId);
                      if (driver !== undefined) return driver.session.events(); // 活体真源
                      try {
                        return runtimeNow.persistence.loadSession(sessionId).log.events(); // durable 回退（近史兜底）
                      } catch {
                        return undefined; // 行不在场——端点 404 not_found
                      }
                    },
                  },
                  // 最近回复取文真身（挖掘 37 轮件 5——/copy SPA 复制径腿 1）：
                  // 与 channels 核 /copy 命令的 lastResponse 注入同源同形
                  //（conversation-stack 闭包同构——双事实源纪律单源：driver
                  // 活体优先〔write-behind 未 flush 也在场〕、未开回库装载；
                  // 末条带正文 assistant 正文 = lastResponseMarkdownOf 单源
                  //〔/export textOf 同律消毒〕，缺席 null 端点诚实空）
                  lastResponseSource: async (sessionId) => {
                    const messages = await stack.projectionWithSeqOf(sessionId);
                    return lastResponseMarkdownOf(messages);
                  },
                }),
              // obs 三 seam：事件源 = Store 真身直传（结构兼容 ObsEventsFace——
              // 05 §3.4 宿主面消费位）；notify 走 channels 会话作用域（归因
              // 'obs'——呈现侧路由后端自决）；audience = channels 观众探针。
              // 事件源缺席形（75 轮件5②——诊断装配水位零推进）：memory 同构
              // 形（run --ephemeral / dump-config / plugins list）的事件源是
              // 本进程 :memory: 库（零事件），core:obs 装载首拍却对共享
              // rollup.db 推进水位 max(旧, now)——宿主刷新腿滞后超重叠窗时
              // [旧水位, now) 区间事件永久不入 rollup。rollup 水位是活宿主
              // 事件流的摄取前沿，非本进程扫描前沿——跨源污染零容忍；故
              // memory 形整键省略 obsEvents → 主闸 events===undefined 零装载
              // （core-plugins 诚实缺席律既有语义零新面；ephemeral 会话
              // obs_query 缺席随主闸语义；与件2 写侧门控同笔互引一致）
              ...(runtimeNow.memory ? {} : { obsEvents: runtimeNow.persistence.store }),
              obsNotify: obsNotifyFaceOf(stack.channels),
              obsAudience: { hasAudience: () => stack.channels.hasAudience() },
              // issue 五位：state = store_state 三法真身直传（不自建账本——
              // 宪章二）；budget = 04 §5 日池判适配（background 档——停靠不
              // 落终态语义归件内）；token/secret = 凭证库优先 env 回落（c-5
              // 迁移——03 §10.9 优先级律，上方闭包单源）；session = headless
              // 会话真工厂（成熟度缺口 #5——主闸三起会面接线，生产面件装载
              // 解锁）
              issueState: runtimeNow.persistence.store,
              issueBudget: {
                canAffordIssue: () =>
                  stack.llm.canAfford('background')
                    ? { ok: true }
                    : { ok: false, reason: '当日后台预算池尽（04 §5 停靠待唤醒——不落终态）' },
              },
              issueSession: issueSessionFactory,
              // issue 会话日志读面（issue 停靠恢复批——04 §5 停靠登记 daemon
              // 重启恢复律的 issue 侧判据读面）：装载期属冷读窗恒走库读（goal
              // L4-1 goalSession 同式——runtimeNow 活引用形），不走 driverOf
              // 活体优先（boot 扫描时停靠会话恒无活体）
              issueSessionReads: {
                queryEvents: (filter) => runtimeNow.persistence.queryEvents(filter),
                getSessionRow: (sessionId) => runtimeNow.persistence.store.getSessionRow(sessionId),
              },
              ...(issueToken !== undefined && issueToken !== '' ? { issueGithubToken: issueToken } : {}),
              ...(issueSecret !== undefined && issueSecret !== '' ? { issueWebhookSecret: issueSecret } : {}),
              // —— credentials 人面命令两 seam（c-5——03 §10.9 写入面）——
              // 单源消费 credentialsWrite（audit 创建位一定义——ob-3 /setup
              // 向导写路径同面平权）；词面独立律 compat 面直传
              credentialsStore: credentialsWrite.store,
              credentialsOnChanged: credentialsWrite.onCredentialChanged,
              // —— oauth 流受局面（c-6——03 §10.9 oauth 案）：注册表同真身 +
              // SSRF 守卫包裹 fetch（web 卫生单源——上方 oauthFetch 单源）+
              // 刷新链 60s 自驱缺省 + 单败 warn 走宿主 logger
              credentialsOAuth: {
                registry: oauthFlows,
                fetchFn: oauthFetch,
                warn: (message) => logger.warn(message),
              },
              // —— scheduler 编舞接线（批 20c 三位 + u-2 进程内推进一位）——
              // 宿主对话栈（u-2——04 §12 定形注①）：生产恒注入——引擎 runner
              // 换进程内实装（scheduler-tick：fire 不 spawn，经 stack 起
              // headless run + builtin 行程序化分派）；e2e 回归锁锁死此形
              conversationStack: stack,
              // 宿主级 budget-extended 广播件（u-3——04 §5 定形注①升格）：
              // goal 停靠项登记面（生产恒注入；与 issue 工厂共享同一真身——
              // 三停靠面同播单源）
              budgetBroadcast,
              // GateFacts 宿主三源收集闭包：行启停位 + 宿主在飞（anyRunning）+
              // 最近真用户消息（boot 后监听器维护）+ 行上次触发（JobRow 自带
              // lastFireAt 列）+ 当日后台预算（04 §5 canAfford）
              schedulerGateFacts: (row) => ({
                enabled: row.enabled,
                agentBusy: stack.manager.anyRunning(),
                lastUserMessageAt,
                lastFireAt: row.lastFireAt,
                canAfford: stack.llm.canAfford('background'),
              }),
              // 真 bin 出厂（BERRY_AGENT_BIN env 载体——缺席 'berry'
              // PATH 名解析归件内缺省）
              ...(env.BERRY_AGENT_BIN !== undefined && env.BERRY_AGENT_BIN !== ''
                ? { schedulerBinCommand: env.BERRY_AGENT_BIN }
                : {}),
              // cron 乙案开启位（BERRY_AGENT_CRON=1 显式置值 = 人面授权链的
              // env 形——授权凭据即显式置值本身）
              ...(env.BERRY_AGENT_CRON === '1' ? { schedulerCronEnabled: true } : {}),
            }),
          warn: (message) => logger.warn(message),
          // 逐插件装载起步回调透传（启动动画供数——三反馈批 D 先行件2）：装配
          // 根裹异常隔离（loader 层不隔离——onBootFailure/onApplySettled 同 seam
          // 惯例，调用方自裹）；runBoot 闭包定型晚于 logger 创建，直引无 TDZ
          ...(options.onPluginLoadStart !== undefined
            ? {
                onPluginStart: (pluginId: string, index: number, total: number) => {
                  try {
                    options.onPluginLoadStart?.(pluginId, index, total);
                  } catch (err) {
                    logger.warn(
                      `逐插件装载回调异常（${pluginId} ${index}/${total}，已隔离不反噬装载序）：${
                        err instanceof Error ? err.message : String(err)
                      }`,
                    );
                  }
                },
              }
            : {}),
        });
      emitBootStage('plugins', 'start');
      boot = await runBoot(options.noPlugins === true, options.pluginFile);
    } catch (err) {
      await runtime.shutdown(); // 已建资源先收口（幂等六步照走）
      if (err instanceof BaseError && err.code === 'PLUGIN_ROW_INVALID') {
        return {
          ok: false,
          exitCode: 1,
          message: `启动失败：${err.message}`,
          crashed: false,
          code: err.code,
        };
      }
      throw err; // 余异常走下方崩溃取证档
    }
    Object.assign(pluginCounts, boot.counts); // 披露匣回写（disclosure 后续请求即见）
    // plugins 尾事件携计数 detail（动画「N/M 插件」行供数——与披露匣同账）
    emitBootStage('plugins', 'end', `enabled=${boot.counts.enabled},total=${boot.counts.total}`);

    // —— git 摘要 boot 预热（批 C-1）：core:exec 装载后 exec-pipeline 在场，
    // 进程域根 fire-and-forget 探测（spawn 秒级不阻启动；首问 disclosure 前
    // 缓存多已就位——测试轮询窗口即此腿的消费面）。
    gitSummaryProbe(canonicalWorkspaceRoot());

    // —— plugin-load-report 服务面（07 §4.1 命令面增补批 C2——挂账解挂批
    // R6 前段 deferred 兑现）：装载报告取值器入 scope（owner 'host:assembly'
    // ——装配级服务面，与 'checkpoint' 等同律；scope 是插件共享根作用域，
    // tui-entry 装配段 tryGet 消费）。LoadReport 不出 scope 面的旧律维持
    // ——本面只出「取值器」，真身仍 boot 闭包单源；取值器晚绑 boot 槽
    // （/reload reapply 换代写回 boot 后即新代投影——与 /plugins list 读面
    // `report: () => boot?.report` 同一闭包形），boot 槽空窗（结构上此刻
    // 已 boot 完毕，防御位）返回 undefined = 诚实缺席。
    scope.provide('plugin-load-report', { report: () => boot?.report }, 'host:assembly');
    // R50 用户侧禁用技能集控制面（供 tui-entry /skills 开关视图读改同步）
    scope.provide(
      'skills-disabled',
      {
        list: (): readonly string[] => [...disabledSkillPaths],
        has: (skillDir: string): boolean => disabledSkillPaths.has(normalizeSkillPath(skillDir)),
        setEnabled: (skillDir: string, enabled: boolean): readonly string[] => {
          const key = normalizeSkillPath(skillDir);
          if (enabled) disabledSkillPaths.delete(key);
          else disabledSkillPaths.add(key);
          return [...disabledSkillPaths];
        },
      },
      'host:assembly',
    );

    // —— skills 桥 + 插件技能层重同步编舞（批 19 skills 销账 + /reload 批抽
    // 可重跑）：首次 boot 后与每轮 /reload 换入后同函数调用——桥挂接（ WeakSet
    // 防同 registry 重挂）+ 旧代 plugin: 层清场 + 新代层补注册。core:skills
    // 禁用档 tryGet 诚实缺席 → 零桥零层（缺席即未装载语义）。
    //
    // skills_change 事件桥（批 19b-1——03 §3.4 通知面汇流点）：registry
    // refresh 快照变化 → 全局词 skills_change 发射（41 钩子词已在 bootPlugins
    // 预注册——dispatch.emit 直用）。桥落宿主侧不落件内：ctx.emit 域名律强制
    // `core:skills/` 前缀——全局词对插件结构性不可达（域名律防插件伪造全局
    // 事件，官方件同受束——宿主侧 dispatch 才是正口）。
    //
    // 磁盘件技能目录载荷层补注册（批 19 skills 销账——06 §11.4 位 4 / 03
    // §6.1「mount 即注册」）：core:skills 先装（synthesizePlan core 行先入
    // plan）时磁盘件 manifest.skills 尚未激活——件内 apply 构造 pluginLayers
    // 结构性空缺，装载收口后于此补注册。序位执法（06 §11.3 注册序即优先序
    // ——插件层压出厂层）：摘 factory → 位 4 逐插件插入 → factory 原实例重挂
    // 末位。/reload 换代对称（03 §6.2 技能层摘除）：旧代 plugin: 前缀层先全
    // 摘再插新代（首跑零层清场幂等）。refresh 落新快照（披露段每请求物化
    // 即生效）+ 桥发射 skills_change（providers 变化可观测）。realpath 去重
    // 集 pass 域化（b288974 起）：registry 每 refresh 铸新集经 scan(passSeen)
    // 透传全部层（含 plugin: 层），层间同文件去重在 realpath 层静默完成；
    // 同名异文件才落 first-wins + collision 诊断（与 registry.ts/discovery.ts
    // 同源表述——2026-09-14 扫描三役 F19 勘正，修前注记系 b288974 前旧形态）。
    const wiredSkillRegistries = new WeakSet<object>();
    // R49 插件层技能命令 disposer 槽（/reload 换代与卸载时对称清理）
    const pluginSkillCmdDisposers: Array<() => void> = [];
    const skillCmdSegRe = /^[a-z0-9-]+$/;
    const resyncPluginSkillLayers = async (handle: PluginBootHandle): Promise<void> => {
      for (const disposeCmd of pluginSkillCmdDisposers.splice(0)) disposeCmd();
      const registry = scope.tryGet('skills') as SkillsRegistry | undefined;
      if (registry === undefined) return;
      if (!wiredSkillRegistries.has(registry)) {
        wiredSkillRegistries.add(registry);
        registry.onChange(() => {
          // 载荷 = 现行 provider id 清单（06 §11.3——消费面 = 渐进披露清单重物化）
          void dispatch.emit('skills_change', { providers: registry.providerIds() });
        });
      }
      // 旧代层清场（plugin: 前缀全摘——reload 换代对称；首跑零层幂等）
      for (const id of registry.providerIds()) {
        if (id.startsWith('plugin:')) registry.unregisterProvider(id);
      }
      const pluginRows = handle.report.activated.filter((row) => row.skillDirs.length > 0);
      if (pluginRows.length > 0) {
        const factory = registry.getProvider('factory');
        registry.unregisterProvider('factory'); // 位 4 让位（原实例重挂见下）
        for (const row of pluginRows) {
          // plugin: 前缀 = 与标准层 id 结构性不撞
          registry.registerProvider(createDirProvider({ id: `plugin:${row.id}`, roots: [...row.skillDirs] }));
        }
        if (factory !== undefined) registry.registerProvider(factory); // 出厂层重挂末位（序保真）
      }
      await registry.refresh();
      // R49 补注插件层技能的 `skill:<name>` 隐藏命令（与 core:skills mount 注册同形）
      for (const skill of registry.list()) {
        if (!skill.providerId.startsWith('plugin:') || !skillCmdSegRe.test(skill.name)) continue;
        const skillName = skill.name;
        pluginSkillCmdDisposers.push(
          stack.channels.registerCommand(
            `skill:${skillName}`,
            (args) => {
              const current = registry.get(skillName);
              if (current === undefined) {
                stack.channels.notify('skills', `技能「${skillName}」未注册——核对 /skills 清单`);
                return;
              }
              if (registry.isDisabled(current)) {
                stack.channels.notify('skills', `技能「${current.name}」已被用户禁用——可在 /skills 菜单重新启用`);
                return;
              }
              const invocation = formatSkillInvocation(current, args.raw.trim() !== '' ? args.raw : undefined);
              const target = args.sessionId ?? stack.channels.focusedId ?? null;
              if (target !== null) void stack.submitText(target, invocation);
            },
            skill.description,
            { hidden: true },
          ),
        );
      }
    };
    // 卸载对称 closer（一次性注册晚绑 tryGet——换代自适；序在 plugin-unload
    // 后 = 插件 disposer 先回卷；core:skills 禁用档 fn 内缺席零操作）
    runtime.registerCloser({
      label: 'skills-plugin-layers',
      fn: async () => {
        for (const disposeCmd of pluginSkillCmdDisposers.splice(0)) disposeCmd();
        const registry = scope.tryGet('skills') as SkillsRegistry | undefined;
        if (registry === undefined) return;
        for (const id of registry.providerIds()) {
          if (id.startsWith('plugin:')) registry.unregisterProvider(id);
        }
        await registry.refresh();
      },
    });

    // —— crash-loop 守卫 clean 退出标记（定谳②：退出序 closer **装配根注册集
    // 之尾位**——注册序串行即 drain 序，尾位最易因 drain 总帽尽被跳过，跳过即
    // 非正常归类正确：closer 未走完非正常退出）。fn = markCleanExit 写
    // {cleanExit: true, shortLiveStreak: 0}（同步直写、保留 lastBootAt——
    // store_state 系 better-sqlite3 同步直写非 write-behind 队列，本标记不
    // 依赖退出序 ③ flush 步）。披露句随注（定谳②）：入口层后位 closer
    // （tui/serve/webui/mcp 各面各自注册位）drain 于本标记之后、退出序
    // ③-⑥ 步（flush/hooks/dispose/close）期死亡 = clean 误判一次——streak
    // 归零、真环 K 轮重聚有界；SIGINT 硬退（process.exit 直达形不经
    // shutdown 柄）与 kill -9 天然不写 = 非正常归类正确。
    runtime.registerCloser({
      label: 'boot-guard-clean-exit',
      fn: () => Promise.resolve(markCleanExit(bootGuardStore, { warn: (message) => logger.warn(message) })),
    });
    emitBootStage('skills', 'start');
    await resyncPluginSkillLayers(boot);
    emitBootStage('skills', 'end');

    // —— 插件声明子代理层重同步（RP5 物化腿——03 §6.3 兑现注）：镜像 skills
    // resync 时序位（boot 装载收口后首调 + /reload reapply 内重调）。钩子真身
    // 在 core:subagent apply 闭包（物化/撤位/后窗注册全在彼——assembly 只编排
    // 时序与喂 activated 行）；行滤 agentDirs > 0 投影为 SubagentPluginLayerRow。
    // 无独立 closer：件级 disposer（apply 返）即卸载对称位——provider 位 +
    // 工具位两撤。
    const resyncPluginAgentLayers = async (handle: PluginBootHandle): Promise<void> => {
      const rows = handle.report.activated
        .filter((row) => row.agentDirs.length > 0)
        .map((row) => ({ id: row.id, agentDirs: [...row.agentDirs] }));
      await subagentLayerResyncHook?.(rows);
    };
    emitBootStage('subagents', 'start');
    await resyncPluginAgentLayers(boot);
    emitBootStage('subagents', 'end');

    // —— session/event 用户消息追踪（批 20c——GateFacts lastUserMessageAt 宿主
    // 源维护）：真用户输入（user/channel:*）才更新最近时刻——schedule（挂钟
    // 触发的 user/message 非人语）/subagent-settled/compaction/plugin 注入不
    // 计数（不打扰礼仪门只认真人）。词汇在 bootPlugins 注册（41 词表）——
    // noPlugins 纯诊断形不注册即不挂（此时 scheduler 件亦未装载无消费面）；
    // dispatch.on 词未注册 fail-loud，故 isRegistered 守卫前置（同 session/
    // event 桥律）。监听器随 dispatch 进程级生命周期——不设卸载 closer ——
    if (dispatch.isRegistered('session/event')) {
      dispatch.on('session/event', (payload) => {
        const { event } = payload as { sessionId: string; event: SessionEvent };
        if (event.type !== 'user/message') return;
        // source 归因解析（闭集读侧判据）：user/channel = 真人输入；余类注入不计
        const parsed = parseEventSource(String((event.data as { source?: unknown }).source ?? 'user'));
        if (parsed.kind !== 'user' && parsed.kind !== 'channel') return;
        // event.time = ms epoch（05 §1.1）→ ISO UTC（GateFacts 时基同构）
        lastUserMessageAt = new Date(event.time).toISOString();
      });
    }

    // —— /reload 编舞接线（03 §5.7——本批）：busy 判据 = manager 级任一 run
    // 在飞（anyRunning 读面）；run 收场 = ctx.agent onRunSettled 订阅（多会话
    // 信封位在回调外——reloader 只消费「settled 边界到了」事实）；回执走
    // channels.notify（归因 'reload'——与 'tick'/'credentials' 同律）。
    // reapply = runBoot(false) + 换代写回（boot 变量/pluginCounts 披露匣/
    // skills 层重同步——闭包晚绑取值器下一请求即见新代）；救援环律在
    // runBoot 参位已注（旗标只管启动期）。
    const reloadReport = (text: string): void => {
      void stack.channels.notify('reload', text);
    };
    // let runtime 流窄化不进 reapply 闭包（:483 persistence 同律）——直线位
    // const 固化（reapply 内接钟消费）
    const rtReload = runtime;
    const reloader = createPluginReloader({
      // 档①预检：与装载读侧同一函数（单源——预检过装载必过清单面）
      preflight: () => void readEnabledRows(dataDir, defaultFs()),
      // 回卷旧代：换代槽当前代（noPlugins 首启形槽空 = no-op）；对象面经
      // rollbackFromReport 适配（failed → id 清单——error 细节走 boot-failures）
      rollback: async () => {
        const unload = pluginUnloadRef.current;
        if (unload === null) return emptyRollbackReceipt();
        return rollbackFromReport(await unload());
      },
      // 换入新代：runBoot + 三处换代写回（boot 定位/披露匣/skills 层）。
      // 单参调用（pluginFile 不传）= 03 §7 不变式 4 的机器落点：全量重载后
      // --plugin-file 试件行不再合成（换代面恒真实装载形）。
      reapply: async () => {
        const previous = boot; // 换代前旧代（工具面 diff 基线——03 §2.8 通道真值）
        const handle = await runBoot!(false);
        boot = handle;
        // 调度钟换代交接（挖掘 20 轮）：旧代引擎已随回卷腿 disposer 停（只停
        // 不启 = reload 后调度静默死火——原行为靠旧代引擎带病永生续跑）；对新
        // 代引擎重执行起钟编舞。reapply 语境恒长驻形态（/reload 命令面只在
        // TUI 等长驻入口注册，诊断形 run/dump-config 无本面）；件缺席 no-op
        // false。每换代挂一条 'scheduler-engine' closer + abort 订阅（各停各
        // 代引擎、幂等无害——closer 随代缓慢累积是正确性优先的可接受上界）。
        // rtReload 直引（let runtime 流窄化不进闭包——直线位固化别名）：
        // runBoot 内层的 rt 别名（:1007）在本闭包不可见（试错实录：误引 rt
        // 即 ReferenceError，reapply 拒绝被 runOnce 吞进 reload 失败回执
        // ——钟死火且无栈可寻——scoped vitest 的 esbuild 只剥类型不查名）。
        startSchedulerClock(scope, rtReload);
        Object.assign(pluginCounts, handle.counts);
        await resyncPluginSkillLayers(handle);
        await resyncPluginAgentLayers(handle);
        // 新代工具面 diff（03 §2.8 定形——/reload 回执呈现新代 activated[].tools
        // 对前代 diff）：基线 = 旧代 activated 全体工具名并集；新代逐插件取
        // 差集、非空才呈现（不造噪声）。首启 noPlugins 短路形 previous 为空代
        // → 基线空集 = 新代工具全量呈新增（诚实形）。模型通道动作时点
        // addedToolNames 恒诚实空执法不变——真值只经本回执走人面。
        const previousTools = new Set<string>();
        if (previous !== undefined) {
          for (const a of previous.report.activated) for (const t of previous.toolsOf(a.id)) previousTools.add(t);
        }
        const currentToolNames = new Set<string>();
        for (const a of handle.report.activated) for (const t of handle.toolsOf(a.id)) currentToolNames.add(t);
        const addedTools = handle.report.activated
          .map((a) => ({ pluginId: a.id, tools: handle.toolsOf(a.id).filter((t) => !previousTools.has(t)) }))
          .filter((entry) => entry.tools.length > 0);
        // 移除翼（pi-3 件 B——add-only 差集扩双翼）：旧代有名新代无名（uninstall/
        // disable/换代移除形）
        const removedTools = [...previousTools].filter((name) => !currentToolNames.has(name));
        // 换装时点模型面换代代投（pi-3 件 B——03 §2.8「两代差集非空才投」代投闸）：
        // 世代号自增——各在飞会话下一请求组装位现算净差注入 mid-convo 瞬态通告
        // （净差空不注——消费闸在驱动侧；零请求会话不投不耗）。与回执（人面）、
        // 世代行（durable）三通道同源 = 本差集。
        if (addedTools.length > 0 || removedTools.length > 0) stack.notifyToolFaceChange();
        return {
          total: handle.counts.total,
          enabled: handle.counts.enabled,
          failed: handle.counts.failed,
          // 行级失败附错误文本（obs-a——03 §5.7② 呈现三面之③；report.failed
          // 三键结构满足即透传，与 plugins list 失败分区同源同形）
          failures: handle.report.failed.map((f) => ({ id: f.id, code: f.code, message: f.message })),
          addedTools,
          removedTools,
        };
      },
      isBusy: () => stack.manager.anyRunning(),
      onRunSettled: (handler) => {
        const agentService = scope.tryGet<AgentService>(AGENT_SERVICE_NAME);
        if (agentService === undefined) return () => undefined; // 结构性不可达（栈内先建）——防御位
        return agentService.onRunSettled(() => handler());
      },
      report: reloadReport,
      warn: (message) => logger.warn(message),
    });
    // TUI 命令面注册（03 §5.7 词面权威；fire-and-forget——回执走 notify，
    // handler 不 await 编舞〔他会话运行期排队等 run 收场，await 会卡输入流〕）。
    // 任务门位（2026-12-02 TUI 对标 Codex 批 R27——07 L288：/reload 无 Codex
    // 对位、主控裁取 false——安全面：在飞 run 期重载插件避开）：聚焦会话 run
    // 在飞时 TUI 提交路由报错留稿不派发；reloader 的排队编舞只剩「他会话
    // 运行中」一形（isBusy = anyRunning——多会话语义），说明句随之同步
    stack.channels.commands.register(
      'reload',
      async () => reloader.request(),
      '重载插件挂载态（聚焦会话回复中不可用；其他会话运行中自动排队、其回复结束后执行）',
      { availableDuringTask: false },
    );

    // —— /plugins TUI 命令面（03 §5.8 三面同源之 TUI 面——task #88 笔二）：
    // 宿主级命令直注册（与 /reload 同位——非插件自带命令，不随换代卸除）；
    // 纯逻辑件单源（plugins-command.ts——argv 解析/前置两查/回执文本），
    // 装配面只接线四 seam：行编辑 fs、进程内 audit face（落账失败 warn 不
    // 阻塞——行编辑已生效）、成功尾自动链 reloader（03 §5.2）、内存装载
    // 报告取值器（list 读面——换代取值器闭包，/reload 后即新代投影）。
    // 回执经 notify 归因 'plugins'（与 'reload'/'tick'/'credentials' 同律）。
    // config 表单腿（ix-3b/c）：问询走本会话 ask 通道（args.sessionId 绑定
    // ——表单需会话锚，缺席诚实拒）；secret 写凭证盒 + credentials/changed
    // 审计与 c-5 人面同律（值恒不入载荷）。
    stack.channels.commands.register(
      'plugins',
      async (args) => {
        const outcome = await runPluginsCommand(args.argv, {
          dataDir,
          fs: createPluginStoreFs(),
          auditSink: (type, payload) => {
            try {
              audit.append(type, payload);
            } catch (err) {
              logger.warn(
                `生命周期审计落账失败（${type}）：${err instanceof Error ? err.message : String(err)}——主流程不受影响（行编辑已生效）`,
              );
            }
          },
          requestReload: () => void reloader.request(),
          report: () => boot?.report,
          configForm:
            dataDir === null
              ? undefined // 纯 memory 形在命令层已拒（此位结构性不达——防御缺省）
              : (id) => {
                  if (args.sessionId === undefined) {
                    return Promise.resolve({
                      ok: false,
                      text: 'config 配置表单不可用（此入口无会话/问询界面）——TUI 会话内 /plugins config 或手编 enabled.yaml',
                    });
                  }
                  const sessionId = args.sessionId;
                  return runPluginConfigForm(id, {
                    dataDir,
                    fs: createPluginStoreFs(),
                    configFaceOf: (pluginId) => boot?.configFaceOf(pluginId),
                    ask: {
                      select: (message, choices, opts) => stack.channels.select(sessionId, message, choices, opts),
                      input: (message, opts) => stack.channels.input(sessionId, message, opts),
                    },
                    getCredential: (namespace, name) => credentialsWrite.store.getCredential(namespace, name),
                    setCredential: (namespace, name, entry) =>
                      credentialsWrite.store.setCredential(namespace, name, entry),
                    onCredentialChanged: credentialsWrite.onCredentialChanged, // seam 单源（audit 创建位一定义）
                    requestReload: () => void reloader.request(),
                  });
                },
        });
        void stack.channels.notify('plugins', outcome.text);
      },
      PLUGINS_CMD_USAGE,
    );

    // —— /doors TUI 命令面（03 §4.6 doors 段编辑腿的人面动词——g-2；07 §5
    // 定名：写动词 TUI 专属，CLI 面只读 list）：宿主级直注册（与 /reload、
    // /plugins 同位——机制宿主有，不随插件换代卸除）；纯逻辑件单源
    // （doors-cmd.ts——argv 解析/段编辑/回执文本）。写动词成功真变更尾落
    // doors/updated（origin 'tui-cmd'——recordDoorsDiff boot 序 'boot-diff'
    // 位的编辑道姊妹位；落账失败 warn 不阻塞——段编辑已生效）；不自动链
    // /reload（与 /plugins 成功尾自动链分立——g-1 门检输入 = 活体源，写回
    // 即门即时生效，reload 只刷新装载面快照/审计基线，回执已两时点诚实
    // 陈述）。回执经 notify 归因 'doors'（与 'plugins' 同律）。
    stack.channels.commands.register(
      'doors',
      async (args) => {
        const parsed = parseDoorsArgv(args.argv);
        if (!parsed.ok) {
          void stack.channels.notify('doors', parsed.message);
          return;
        }
        const outcome = runDoorsCommand(parsed.sub, {
          dataDir,
          fs: createPluginStoreFs(),
          onDoorsUpdated: (doors) => {
            try {
              audit.append('doors/updated', { doors: [...doors], origin: 'tui-cmd' });
            } catch (err) {
              logger.warn(
                `doors 审计落账失败：${err instanceof Error ? err.message : String(err)}——主流程不受影响（段编辑已生效）`,
              );
            }
          },
        });
        void stack.channels.notify('doors', outcome.text);
      },
      DOORS_USAGE,
    );

    // —— /approval TUI 命令面（04 §9 定形块⑤⑥——ap-3）：宿主级直注册
    // （与 /reload、/plugins、/doors 同位——机制宿主有，不随插件换代卸除）；
    // 纯逻辑件单源（approval-cmd.ts——四动词 status/entries/explain/preset）。
    // status 面 = 装配期四层解析胜者快照（来源标注由入口注入：CLI 层
    // sandboxModeSource/approvalPolicySource；settings/缺省层本装配根自证）；
    // preset 写盘成功尾落 preset/applied 审计恰一笔（05 §1.1——落账失败
    // warn 不阻塞，写盘已生效；CLI --preset 逐次形零审计——不经本面）。
    // 回执经 notify 归因 'approval'（与 'doors' 同律）。
    // boot 解析单源消费（F2）：与披露第六件 fallback 同 boot——上方
    // bootSandboxMode 一处解析（CLI > settings > 代码常量），status 快照免二次
    const effectiveMode: SandboxMode = bootSandboxMode;
    const modeSource =
      options.sandboxModeSource ??
      (options.sandboxMode !== undefined
        ? 'CLI 参数（仅本次）'
        : settingsMode !== undefined
          ? 'settings.json（保存的默认值）'
          : '默认（代码内置）');
    // 审批 policy 胜者与来源同上 boot 解析（R190 起在装配段首单次解析——
    // effectivePolicy / policySource 两常量亦经组合根穿线给 /permissions 审批
    // 策略行；本面 status 读面的回落值同源消费，免二次推导）。boot 四值自此是
    // **会话 fold 缺席时的回落值**（04 §9 L354 ④）——/approval 当前态每次调用现取
    // 会话现值（见 approvalStatusFaceOf）
    const approvalStatusFaceOf = (sessionId: string | undefined): ApprovalStatusFace => {
      const events = sessionId !== undefined ? stack.driverOf(sessionId)?.session.events() : undefined;
      const mode = events !== undefined ? foldSessionSandboxMode(events, effectiveMode) : effectiveMode;
      const policy = events !== undefined ? foldSessionApprovalPolicy(events, effectivePolicy) : effectivePolicy;
      const policyEntry = events !== undefined ? lastSessionApprovalPolicyEntry(events) : undefined;
      // 会话内切档判定 = 存在任何 sandbox/mode 事件（档位事件无 source 位——一律取「本会话内切换」）
      const modeSwitched = events?.some((event) => event.type === 'sandbox/mode') === true;
      return {
        mode,
        policy,
        modeSource: modeSwitched ? APPROVAL_POLICY_SESSION_SOURCE_WORDS.explicit : modeSource,
        policySource:
          policyEntry !== undefined ? APPROVAL_POLICY_SESSION_SOURCE_WORDS[policyEntry.source] : policySource,
      };
    };
    stack.channels.commands.register(
      'approval',
      async (args) => {
        const parsed = parseApprovalArgv(args.argv);
        if (!parsed.ok) {
          void stack.channels.notify('approval', parsed.message);
          return;
        }
        // 当前态读面（2026-12-05 YOLO 线 Stage 1——04 §9 L352 ① / F4）：每次命令调用现取
        // 聚焦会话两轴 fold 现值 ?? boot 解析值（命令锚会话 args.sessionId > focusedId 现取
        // ——/export 同序）；修前读装配期常量——同屏 /status 与 footer 已读会话现值而本面
        // 两行异源。来源词：无会话事件沿 boot 三来源词；会话内切换后 sandbox 行 =
        // 「本会话内切换」（sandbox/mode 事件无 source 位）、policy 行随策略事件 source
        //（explicit → 本会话内切换 / mode-pair → 随无沙箱模式切换）。读失败（fold 坏词
        // 抛）不在此吞——落点 = 命令腿通用「命令异常：」回执（05 §1.1 行主控补充注 ②）；
        // explain 干跑「按当前审批档 X 判」同读本面
        const outcome = runApprovalCommand(parsed.sub, {
          dataDir,
          status: approvalStatusFaceOf(args.sessionId ?? stack.channels.focusedId ?? undefined),
          workspace: () => canonicalWorkspaceRoot(),
          // 建议条目展开热载（04 §9 L354 F6 ①——两条写路同律）：每条 appended 并入活表
          onToolPolicyAppended: mergeAppendedToolPolicyEntry,
          onPresetApplied: (preset, sandboxMode, approvalPolicy, appended) => {
            try {
              audit.append('preset/applied', { preset, sandboxMode, approvalPolicy, appended });
            } catch (err) {
              logger.warn(
                `preset 审计落账失败：${err instanceof Error ? err.message : String(err)}——主流程不受影响（写盘已生效）`,
              );
            }
          },
        });
        void stack.channels.notify('approval', outcome.text);
      },
      APPROVAL_USAGE,
    );

    // —— /export TUI 命令面（07 §4.1 命令面增补批 C2——I/O 族一件）：宿主级
    // 直注册（与 /reload、/plugins、/doors、/approval 同位——03 篇 /plugins
    // 定形注同位先例，机制宿主有不随插件换代卸除）；拼装/落盘/回执文本单源
    // session-export.ts（CLI `sessions export` 同一命令腿两消费——05 §3.4
    // 点名 CLI 导出为 queryEvents 宿主面消费者）。事件双事实源取值器：
    // 驱动活体优先（write-behind 未 flush 事件也在场）→ 库行回退 loadSession
    //（loadSession 缺席 throw 折 undefined = 会话不在场）；行面元数据 =
    // sessions 行现读（零事件活体会话行缺席照导出——文档头元数据行缺席）。
    // 回执经 notify 归因 'export'（与 'plugins'/'doors' 同律——一行路径，
    // /memory-export 同形）。无参形会话解析序在命令腿内单源（显式 id 参 >
    // args.sessionId 命令锚 > focusedId 现取）。
    stack.channels.commands.register(
      'export',
      async (args) => {
        // R68 共享分词器接入（TUI `/export` 优先消费 args.raw 以在运行态激活 unclosed-quote
        // 中文拒载，支持 `--format markdown|jsonl`、`--format=jsonl`、裸 `--` 终结符与六类拒载；
        // args.raw 为空时回退 args.argv 兼容合成调用；CLI `sessions export` 仍走分立面）
        const parsed = parseCommandArgs(args.raw.trim() !== '' ? args.raw : args.argv, { value: ['format'] });
        if (!parsed.ok) {
          void stack.channels.notify('export', `${parsed.message}\n${SESSION_EXPORT_USAGE}`);
          return;
        }
        const rawFormat = parsed.args.values.format;
        if (rawFormat !== undefined && rawFormat !== 'markdown' && rawFormat !== 'jsonl') {
          void stack.channels.notify(
            'export',
            `--format 值域外：${rawFormat}（合法值：markdown|jsonl）\n${SESSION_EXPORT_USAGE}`,
          );
          return;
        }
        const outcome = await runSessionExportCommand(parsed.args.positionals, args.sessionId, {
          dataDir,
          rowOf: (sessionId) => runtimeNow.persistence.store.getSessionRow(sessionId),
          eventsOf: (sessionId) => {
            const driver = stack.driverOf(sessionId);
            if (driver !== undefined) return driver.session.events(); // 活体真源
            try {
              return runtimeNow.persistence.loadSession(sessionId).log.events(); // durable 回退
            } catch {
              return undefined; // 行不在场——SESSION_NOT_FOUND 归命令腿呈报
            }
          },
          focusedId: () => stack.channels.focusedId,
          format: rawFormat, // 无旗标 = undefined——命令腿缺省 markdown 零漂移
        });
        void stack.channels.notify('export', outcome.text);
      },
      SESSION_EXPORT_USAGE,
      // 任务门位（2026-12-02 TUI 对标 Codex 批 R27——07 L288 映射 /export ↔ Export
      // 取 false）：聚焦会话 run 在飞时 TUI 提交路由报错留稿不派发
      { availableDuringTask: false },
    );

    // —— /compact TUI 命令面（07 §4.1 ZCode TUI 对标批 B组 B2 批 2）：宿主级
    // 直注册（/export 同位族——机制宿主有不随插件换代卸除）；命令腿单源
    // host/compact-cmd.ts（回执五档 07 定形注一字不差；CLI 对等律豁免——
    // 零 CLI 动词、webui 挂账零改、键面无 ACTION_CATALOG 不动）。busy 判据
    // = TUI 提交路由任务门（2026-12-02 TUI 对标 Codex 批 R27——07 L288 映射
    // /compact ↔ Compact 取 false：聚焦会话 run 在飞时提交路由报错留稿不派发，
    // 原 handler 层「busy 自排队」让位——命令腿不再读驱动 running 位，DAG
    // 零新边；排队兑现腿 onManualQueuedSettled 仍服务服务层自排队形）；
    // 数字/原因 = 日志末条 compaction/end
    // 载荷同笔补读（compactNow 立即形只返枚举）。排队兑现回执不经本位——
    // conversation-stack onManualQueuedSettled 接线（排干时点在 run 终态）。
    // 完成尾强制重画（07 B2 定形注挂账销账——B2R）：'compacted' 档经
    // channels.refresh 公开位即时重画（聚焦者清屏重画 + 瞬时行缓冲补吐；
    // 非聚焦/空悬 no-op 守卫归核）。/help 投影自动进（description 位注册即收）。
    stack.channels.commands.register(
      'compact',
      async (args) => {
        const outcome = await runCompactCommand(args.argv, args.sessionId, {
          logOf: (sessionId) => stack.driverOf(sessionId)?.session,
          focusedId: () => stack.channels.focusedId,
          compactNow: (log, options) => stack.compaction.compactNow(log, options),
          // 重画 seam 真身（07 B2 定形注挂账销账——B2R）：呈现位
          // fire-and-forget + 拒绝折 error 回执（focus 同律——void 裸弃接
          // 会让拉投影 rejection 逃成 unhandledRejection 经崩溃编舞 exit(1)；
          // foldErrorText 保码——用户面折面禁裸 String）
          repaint: (sessionId) => {
            void stack.channels
              .refresh(sessionId)
              .catch((err: unknown) => void stack.channels.notify('compact', `压缩后重画失败：${foldErrorText(err)}`));
          },
        });
        void stack.channels.notify('compact', outcome.text);
      },
      COMPACT_USAGE,
      // 任务门位（R27——/compact ↔ Compact 取 false；handler 层 busy 自排队让位）
      { availableDuringTask: false },
    );

    // `/plan` 通道命令面注册（③B 批，07 §4.1 命令面登记 / 03 §10.5 ③B 批注④）：
    // 条件注册——仅在有数据目录且计划控制器就绪时注册；`/plan off` 与 `/plan status` 不吃问答后端门控
    if (stack.plan !== undefined) {
      const planCtrl = stack.plan;
      stack.channels.commands.register(
        'plan',
        async (args) => {
          runPlanCommand(args.raw, {
            dataDir: planCtrl.dataDir,
            getEntryMode: () => planCtrl.entryMode(),
            resolveFocusedLog: () => {
              const sid = args.sessionId ?? stack.channels.focusedId ?? undefined;
              return sid !== undefined ? stack.driverOf(sid)?.session : undefined;
            },
            notify: (message, level) => {
              void stack.channels.notify('plan', message, level !== undefined ? { level } : undefined);
            },
            cancelReview: (sessionId) => {
              planCtrl.cancelInFlightReview(sessionId);
            },
            replayExitPendingReview: (log) => {
              if (!planCtrl.hasInFlightReview(log.sessionId)) {
                void planCtrl.replayExitPendingReview(log).catch((err) => {
                  logger.warn(
                    `重开计划审阅问卷失败（session=${log.sessionId}）：${err instanceof Error ? err.message : String(err)}`,
                  );
                });
              }
            },
          });
        },
        PLAN_USAGE,
        { availableDuringTask: true },
      );
    }

    // ready 瞬时相位只发 end（start/end 成对落在耗时阶段——收尾行无起跑行）
    emitBootStage('ready', 'end');
    return {
      ok: true,
      runtime,
      logger,
      dispatch,
      scope,
      stack,
      boot,
      pluginCounts,
      reloader,
      rewindOpener,
      credentialsWrite,
      approvalPolicyNotice: autoApproveStartupNoticeFor(effectivePolicy, bootSandboxMode),
      // 后台任务拉取面（界面美化役批6）：闭包晚绑注册表（jobs 在装配序前段
      // 已建——调用时点恒在装配完成后）；与 todoFor 同形（呈现面零注册表触感）
      jobRows: {
        running: () => jobs.running(),
        list: () => jobs.list(),
      },
      // 分项目输入历史面（B1 种写双路——tui-entry history 注入位消费）
      inputHistory,
    };
  } catch (err) {
    // 意外异常 = 崩溃取证档：crash.log 先写（memory 形内建跳过）→ 资源收口 → 归一失败档
    runtime?.writeCrashLog(err);
    await runtime?.shutdown();
    return {
      ok: false,
      exitCode: 1,
      message: err instanceof Error ? err.message : String(err),
      crashed: true,
    };
  }
}

/**
 * 触发器开门授予集活体读取（F10 定形——注册闸与 fire 复检共用源）：每次
 * 现读 enabled.yaml 现解析，/reload 撤位后下一次判即拒。
 *
 * **fail-closed 全失败档一律空集**（文件缺席/不可读/坏 yaml/行校验败/行被
 * 禁用/id 未装载）——与 boot 读侧 fail-loud（PLUGIN_ROW_INVALID 拒启）分立
 * 两律：boot 拦的是启动期配置错；此处拦的是运行期判面，**宁拒不误放**
 * （memory 形 dataDir null 亦空集——core: 官方件直开豁免不经本面）。
 */
export function readTriggerOpensLive(dataDir: string | null, pluginId: string): ReadonlySet<string> {
  if (dataDir === null) return new Set<string>();
  let text: string;
  try {
    text = readFileSync(enabledYamlPath(dataDir), 'utf8');
  } catch {
    return new Set<string>(); // 缺席/不可读 = 全默认关
  }
  let doc: unknown;
  try {
    doc = parseYaml(text);
  } catch {
    return new Set<string>(); // 坏 yaml 宁拒不误放（启动期已 fail-loud——此处防御运行期二次写坏）
  }
  const result = parseEnabledRows(doc);
  if (!result.ok) return new Set<string>();
  const row = result.rows.find((r) => r.id === pluginId);
  if (row === undefined || row.disabled === true) return new Set<string>();
  return new Set<string>(row.opens ?? []);
}

/** git 摘要缓存 TTL（04 §11 批 C-1 定形注钉值：60s——spawn 秒级探测，过期返旧值 kick 后台刷新） */
const GIT_SUMMARY_TTL_MS = 60_000;

/**
 * git 摘要格式化（04 §11 批 C-1 定形注④ 串格式）：`branch[ · 领先 N][ · 落后 N]
 * [ · 脏 N]`——非零段才拼；detached 形 branch 已是 'HEAD (detached)'（exec 件
 * environment.ts 归一）。纯函数（测试直调零装配）。
 */
function formatGitSummary(summary: GitSummary): string {
  const segments: string[] = [summary.branch];
  if (summary.ahead > 0) segments.push(`领先 ${summary.ahead}`);
  if (summary.behind > 0) segments.push(`落后 ${summary.behind}`);
  if (summary.dirtyCount > 0) segments.push(`脏 ${summary.dirtyCount}`);
  return segments.join(' · ');
}

/**
 * 宿主 API 面版本补读（ag 批 DP2——03 §8.4 定形注④）：宿主 package.json
 * 同文件双值（version + apiVersion）的 apiVersion 腿，装配根消费位补读
 * （与 plugins-cmd readHostApiVersion 同文件同源同式；本件不 import
 * main.ts〔宿主入口归他件域〕）。缺席兜 '1.0'（package.json 常位恒在——
 * 兜底仅防御非常规装载形）。装载门裁决坐标的真源。包根定位 = loader 件
 * hostPackageRoot 单源〔2026-10-17 ④试点件迁移落码批 rootDir 仓根化后
 * 产物形 dist/src/host/** 三级上探——旧 '../../package.json' 算术位在
 * 产物形失效，同批改上探〕。
 */
function readHostApiVersion(): string {
  const pkg = JSON.parse(readFileSync(join(hostPackageRoot, 'package.json'), 'utf8')) as {
    apiVersion?: string;
  };
  return pkg.apiVersion ?? '1.0';
}

/**
 * 进程级 doors 段活体读取（开门制扩展批 2026-09-09——03 §4.6 双源并集律第二
 * 源的运行期取值面）：每次现读 enabled.yaml 现解析顶层 doors 段，受理时点
 * 现读现判（撤位即收回——readTriggerOpensLive 同律同位）。消费位两路：模型
 * 道两工具族门检输入（observeCross seam）+ 操控受理器 caller 感知合成的
 * doors 支路（controlCross seam 插件道并集项/模型道单独项）。
 *
 * **fail-closed 全失败档一律空集**（文件缺席/不可读/坏 yaml/段校验败——与
 * readTriggerOpensLive 同律：boot 读侧 fail-loud 拦启动期配置错，此处拦运行
 * 期判面宁拒不误放；memory 形 dataDir null 亦空集）。
 */
export function readDoorsSegmentLive(dataDir: string | null): ReadonlySet<string> {
  if (dataDir === null) return new Set<string>();
  let text: string;
  try {
    text = readFileSync(enabledYamlPath(dataDir), 'utf8');
  } catch {
    return new Set<string>(); // 缺席/不可读 = 段缺席 = 该源空集
  }
  let doc: unknown;
  try {
    doc = parseYaml(text);
  } catch {
    return new Set<string>(); // 坏 yaml 宁拒不误放
  }
  const result = parseEnabledRows(doc);
  if (!result.ok) return new Set<string>();
  return new Set<string>(result.doors);
}

/** 双源并集（caller 感知合成的插件道支路——纯局部集，不改写两源只读集） */
function unionOpens(a: ReadonlySet<string>, b: ReadonlySet<string>): ReadonlySet<string> {
  const out = new Set<string>(a);
  for (const value of b) out.add(value);
  return out;
}

/**
 * caller 感知合成取值器工厂（开门制扩展批 2026-09-09——03 §4.6 双源并集律的
 * 装配单源）：插件道 caller = doors 段活体 ∪ 该插件行 opens 活体并集
 * （readTriggerOpensLive 同源——源①无插件 id 锚的结构性缺位由此补齐）、模型
 * 道 caller = doors 段单独。逐次现读现判（撤位即收回）。
 */
export function createControlOpensFor(dataDir: string | null): (caller: ControlCaller) => ReadonlySet<string> {
  return (caller) =>
    caller.kind === 'plugin'
      ? unionOpens(readDoorsSegmentLive(dataDir), readTriggerOpensLive(dataDir, caller.pluginId))
      : readDoorsSegmentLive(dataDir);
}
