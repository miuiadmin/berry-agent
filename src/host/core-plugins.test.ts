/**
 * host/core-plugins 注册表单源测试（批 19a/19b-1）——exec/web/skills 三件
 * 装载全环：createCorePlugins 产物经真 bootPlugins 装载（真 Kahn/真装载
 * 管线/零 jiti——core 行对象直调）→ scope 共享根服务面 → openTools 会话
 * 装配消费（会话装配期工厂求值——批 19a 契约形）→ bash 工具真执行（真
 * spawn echo，组合根全栈惯例）；enabled.yaml core:exec disabled 行 =
 * bash 静默缺席（诚实缺席律回归锁）。skills 件（19b-1）：标准六位层真扫
 * 描（project 层真落 SKILL.md）+ skill_manage 工具 bootTools 面 +
 * 'skills/manifest' 提示词段物化 + :memory: 形 dataDir null 跳 user 层。
 *
 * 纪律：mock 只停在装载 fs 注入位（内存 Map——读侧零真盘）；装载管线/
 * spawn 管道/bash 工具/守门/审批/技能扫描全走真实现。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { execPath } from 'node:process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';

import { EventDispatch, Scope } from '../context/index.js';
import { BaseError, CORE_EVENT_TYPE_NAMES, getEventTypeMeta, registerEventType } from '../contracts/index.js';
import type { GateInput, SessionEvent, UserMessage } from '../contracts/index.js';
import type { CommandHandler } from '../channels/index.js';
import { openCheckpointStore } from '../../plugins/checkpoint/index.js';
import type { RewindForkFace, SessionContextFace } from '../../plugins/checkpoint/index.js';
import { CREDENTIALS_MIGRATION, createOAuthFlowRegistry } from '../../plugins/credentials/index.js';
import type {
  CredentialChangedPayload,
  CredentialsCommandStore,
  OAuthFetchLike,
  OAuthFlowRegistry,
} from '../../plugins/credentials/index.js';
import { GOAL_MIGRATION, GOAL_APPROVAL_MIGRATION } from '../../plugins/goal/index.js';
import type { GoalService, GoalSessionFace, GoalSummarizerFace } from '../../plugins/goal/index.js';
import type { BrowserService } from '../../plugins/browser/index.js';
import type {
  IssueBudgetFace,
  IssueParkedRow,
  IssueService,
  IssueSessionFace,
  IssueStoreStateFace,
} from '../../plugins/issue/index.js';
import { ISSUE_PARKED_REGISTRY_KEY } from '../../plugins/issue/index.js';
import { MEMORY_MIGRATIONS } from '../../plugins/memory/index.js';
import type { MemoryCycle, MemoryDao, MemoryLlmFace } from '../../plugins/memory/index.js';
import type { ObsAudienceFace, ObsEventsFace, ObsNotifyFace } from '../../plugins/obs/index.js';
import {
  MEMORY_DB_PATH,
  Persistence,
  SESSION_ARCHIVE_MIGRATION,
  SESSION_ARCHIVED_AT_MIGRATION,
} from '../persist/index.js';
import { SCHEDULER_MIGRATION } from '../../plugins/scheduler/index.js';
import { createSdkHttpFace } from '../../plugins/sdk/index.js';
import type { SdkHttpFaceHandle } from '../../plugins/sdk/index.js';
import { SessionLog, isInterTurnEvent } from '../session/index.js';
import { createJobRegistry, provideJobsService } from '../../plugins/subagent/index.js';

import { createCorePlugins, dangerPushBranch } from './core-plugins.js';
import type { GoalFace, IssueSessionReadsFace, PushExecFile, SchedulerFace } from './core-plugins.js';
import type { BudgetBroadcastFace } from './budget-broadcast.js';
import { createBudgetBroadcast } from './budget-broadcast.js';
import type { ConversationStack } from './conversation-stack.js';
import { createConversationStack } from './conversation-stack.js';
import type { WebuiFaceMount } from './webui-bridge.js';
import type { WorktreeService } from '../tools/index.js';
import { bootPlugins } from './plugin-boot.js';
import type { PluginBootFs } from './plugin-boot.js';
import type { HostRuntime } from './runtime.js';
import { createHostRuntime } from './runtime.js';
import { assembleHostStack } from './assembly.js';
import { fauxProvider } from '../llm/index.js';
import { assembleOpenTools } from '../conversation/open-tools.js';
import type {
  AgentService,
  ContextTransformInput,
  ExecToolService,
  PreStepInput,
  RunSettledEvent,
} from '../conversation/index.js';
import { AGENT_PRE_STEP_EVENT, CONTEXT_TRANSFORM_EVENT, setSessionModel } from '../conversation/index.js';
import { createIssueSessionFactory } from './issue-session.js';
import type { SkillsRegistry } from '../../plugins/skills/index.js';
import { createSessionsFace, type SessionsFace, type SessionsDriverOf } from './sessions-face.js';

/**
 * 已注册自定义词（插件扩展词——registerEventType 唯一入口；进程级词汇注册表不可撤销，测试件内一次性
 * 注册）：boot 侧真值表的自定义词行走它——rig 走真持久会话，append 过词汇闸（isKnownEventType）、
 * write-behind 落库、queryEvents 读回；读面判中性（isInterTurnEvent——非 turn 体词自动入集）。obs 侧同表
 * 的对应行是合成词 custom/word（假读面不过词汇闸）。
 */
const PROBE_CUSTOM_EVENT_TYPE = 'plugin:probe-tailscan/custom-word';
if (getEventTypeMeta(PROBE_CUSTOM_EVENT_TYPE) === undefined) {
  registerEventType({
    type: PROBE_CUSTOM_EVENT_TYPE,
    category: 'log-only',
    owner: 'plugin:probe-tailscan',
    tier: 'stable',
    description: '测试——已注册自定义词（boot 重挂回扫真值表行）',
    ignorable: true,
  });
}

/** 临时目录族（统一清） */
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/**
 * 建面替身（cs-D1 批签名扩面后 memory 件注入位替身——appendEvent 域不触
 * 新成员，新四依赖以不触达桩注入）。
 */
function sessionsFaceFor(driverOf: SessionsDriverOf): SessionsFace {
  return createSessionsFace({
    driverOf,
    currentSessionId: () => undefined,
    queryEvents: () => ({ events: [], nextCursor: null }),
    storeState: { get: () => undefined, set: () => undefined, delete: () => false },
    onStateWritten: () => undefined,
  });
}

/** 内存 fs（装载读侧注入——enabled.yaml 缺席/禁用两形零真盘） */
function memoryFs(files: Record<string, string> = {}): PluginBootFs {
  const map = new Map(Object.entries(files));
  return { read: (path) => map.get(path) ?? null, write: (path, text) => void map.set(path, text) };
}

/** HostRuntime 结构化替身（装载序消费面 = dataDir + registerCloser + memory 位） */
function stubRuntime(dataDir: string | null): HostRuntime {
  const stub = {
    memory: dataDir === null,
    dataDir,
    persistence: {} as HostRuntime['persistence'], // 装载序不消费——占位
    abortSignal: new AbortController().signal,
    disclosure: () => null,
    registerCloser: () => undefined,
    registerShutdownHook: () => undefined,
    registerDisposer: () => undefined,
    shutdown: async () => undefined,
    writeCrashLog: () => undefined,
  };
  return stub as unknown as HostRuntime; // closers 等私有位不在公开类型——结构替身
}

/** 等条件真（有界轮询——广播 watcher 唤醒窗 5ms 档） */
async function until(cond: () => boolean, ms = 4000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > deadline) throw new Error('测试超时：条件未达成');
    await new Promise((resolve) => void setTimeout(resolve, 10));
  }
}

/**
 * 双 spy 观察窗（fx5 先例同形抽 helper——F1 收编批五处 sink 断言面单源）：
 * 包裹触发段，取影 console.error 调用数（主锁——修前 sink 即 console.error
 * 必红）+ stderr 写出全文（logger 腿收窄面）。mockRestore 清 mock.calls——
 * 计数在还原前取影。
 */
async function observeNoConsoleError<T>(drive: () => Promise<T>): Promise<{ errorCalls: number; stderrText: string }> {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  let stderrText = '';
  const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
    stderrText += String(chunk);
    return true;
  });
  try {
    await drive();
    return { errorCalls: errorSpy.mock.calls.length, stderrText };
  } finally {
    errorSpy.mockRestore();
    writeSpy.mockRestore();
  }
}

/** core 件 deps 注入面（批 19b-2 起——sqlite 主闸为 memory/scheduler/goal 共用；三 seam + 命令输出归 memory，scheduler 增闸事实位，goal 增会话读面主闸二；checkpoint 增语境/fork 两 seam + 焦点会话位——批 19c-4；19e 增 HTTP 面族十位——sdk/webui/obs/issue 四件） */
interface DepsForTest {
  sqlite?: () => ReturnType<Persistence['store']['sqlite']>;
  requestUserInputEnabled?: boolean;
  hasQuestionsBackend?: () => boolean;
  /** 单会话收口订阅面（发现 ⑯——CorePluginHostDeps.subscribeSessionRetire 同形） */
  subscribeSessionRetire?: (feed: (sessionId: string) => void) => void;
  fetchEvents?: (sessionId: string) => readonly SessionEvent[];
  llm?: () => MemoryLlmFace;
  notify?: (source: string, message: string) => void;
  /**
   * scheduler cron 乙案开启位 + 执行器注入面（CorePluginHostDeps 同形——
   * F1 收编测「cron 对账跳过」warn 触达用；开启位是唯一闸、exec 是测试接缝
   * 零真系统写）
   */
  schedulerCronEnabled?: boolean;
  schedulerCronExec?: (args: string[], input?: string) => { stdout: string; stderr: string; code: number };
  goalSession?: GoalSessionFace;
  /** goal 沉淀摘要窄面（批 #99——GoalSummarizerFace 注入面） */
  goalSummarizer?: GoalSummarizerFace;
  /** goal 全环服务捕获位（s 批——CorePluginHostDeps.goalServiceSink 同形；投影律下写动词测试通道） */
  goalServiceSink?: (service: GoalService) => void;
  /** u-3 停靠广播面（goal 停靠项登记——缺席 = 停靠无自动唤醒腿） */
  budgetBroadcast?: BudgetBroadcastFace;
  /** u-3 对话栈投影（parkIfBudgetExhausted 池检 + 唤醒提交面） */
  conversationStack?: ConversationStack;
  /**
   * 'agent' 席服务面注入（58 轮件②——onRunSettled 收口现判腿测试位）：
   * bootCore 装载前 scope.provide('agent')——core 件装载期 tryGet 即得
   * （生产 = assembly 装配根 provideAgentService 同位）；缺席 = 既有 rig 形
   * （goal 件 offSettlePark 订阅面不挂——goal3 例 2604 位注记）
   */
  agent?: AgentService;
  checkpointSession?: SessionContextFace;
  checkpointFork?: RewindForkFace;
  focusSessionId?: () => string | undefined;
  /** 批3——openRewindPicker 开面板槽（无参选择器测试位） */
  openRewindPicker?: (entries: readonly { id: string; line: string }[], actions: unknown) => boolean;
  /** 批3——adopt 切前台柄（restore 切焦测试位） */
  adoptSession?: (sessionId: string) => Promise<void>;
  /** 批3——焦点在飞判据（busy 守卫测试位） */
  focusRunning?: () => boolean;
  sdkFaceFactory?: typeof createSdkHttpFace;
  webuiFaceMount?: (face: SdkHttpFaceHandle, options?: { staticDir?: string }) => WebuiFaceMount;
  obsEvents?: ObsEventsFace;
  obsNotify?: ObsNotifyFace;
  obsAudience?: ObsAudienceFace;
  issueSession?: IssueSessionFace;
  issueState?: IssueStoreStateFace;
  issueBudget?: IssueBudgetFace;
  issueGithubToken?: string;
  issueWebhookSecret?: string;
  /** issue 会话日志读面（issue 停靠恢复批——CorePluginHostDeps.issueSessionReads 同形） */
  issueSessionReads?: IssueSessionReadsFace;
  /**
   * crash-loop 守卫判定冻结值（无人值守深化批——CorePluginHostDeps.bootRecoveryGuard
   * 同形）：true = boot 自动恢复面两腿（goal 重挂扫描 / issue 停靠扫描）跳过；
   * 缺席/false = 不拦截（现行行为）。
   */
  bootRecoveryGuard?: boolean;
  /** worktree 服务共享位（issue 件编排授予测试位——缺席 = 件内自建真身） */
  worktree?: WorktreeService;
  credentialsStore?: CredentialsCommandStore;
  credentialsOnChanged?: (payload: CredentialChangedPayload) => void;
  /** oauth 流受局面（c-6）：CorePluginHostDeps.credentialsOAuth 同形——intervalMs 0 = 刷新链不自驱 */
  credentialsOAuth?: {
    registry: OAuthFlowRegistry;
    fetchFn: OAuthFetchLike;
    intervalMs?: number;
    warn?: (message: string) => void;
  };
  /** sessions 服务面（ag 批 cs-D2——受局面注入 bootPlugins options.sessions：fork 级绑定面供 memory 差分落账腿消费，共享根 provide 形已废止） */
  sessionsFace?: SessionsFace;
  /**
   * :memory: 形态位（76 轮件2——CorePluginHostDeps.memory 同形）：memory 同构
   * 诊断形判据测试位（dataDir 真值 + memory:true——checkpoint/browser 两主闸
   * 写侧门控回归锁用）
   */
  memory?: boolean;
}

/** 真装载速记（createCorePlugins 工厂单源注入——缺省路径的等价形；boot 柄暴露供消费腿断言。cwd/homeDir 注入隔离面——skills 跨库层不扫真实 HOME） */
async function bootCore(
  dataDir: string | null,
  fs: PluginBootFs = memoryFs(),
  anchors: { cwd?: string; homeDir?: string } = {},
  coreDeps: DepsForTest = {},
): Promise<{
  scope: Scope;
  dispatch: EventDispatch;
  warnings: string[];
  commands: string[];
  commandSpecs: { name: string; handler: CommandHandler }[];
  /** 真形命令注册表（63 轮件 B——Map 双路径镜像：注册 set / disposer delete） */
  commandRegistry: Map<string, CommandHandler>;
  boot: Awaited<ReturnType<typeof bootPlugins>>;
}> {
  const warnings: string[] = [];
  const commands: string[] = [];
  const commandSpecs: { name: string; handler: CommandHandler }[] = [];
  // 63 轮件 B：commands/commandSpecs 捕获数组只进不出（既有在场断言面不变），
  // 本 Map 是「进程级注册表 + disposer 唯一注销路径」契约（03 §1.3）的真行为
  // 镜像——register 返回真 disposer（delete 腿），插件级回卷测试断言注销位
  const commandRegistry = new Map<string, CommandHandler>();
  const scope = Scope.createRoot();
  const dispatch = new EventDispatch();
  // issue 件前件（批 19e）：真 Job 注册表 provide（assembly 同构——件
  // tryGet 'jobs' 消费；emit 总线腿测试态省略）
  if (coreDeps.issueSession !== undefined) {
    provideJobsService(scope, createJobRegistry({ warn: () => undefined }));
  }
  // 'agent' 席测试注入（58 轮件②——DepsForTest.agent 注记同源）：provide 先于
  // 装载，core 件装载期 tryGet('agent') 即得（fork 链上溯见根）——goal 件
  // offSettlePark 收口现判订阅面由此真挂上
  if (coreDeps.agent !== undefined) scope.provide('agent', coreDeps.agent);
  // sessions 服务面（CL-E rig 改造批——03 §4.5 定形注 ag 批 cs-D2）：受局面
  // 注入形与生产装载同构（assembly.ts options.sessions 先例）——不再走已废止
  // 的共享根 scope.provide('sessions') 旧形；plugin-boot 装载序逐插件
  // fork.provide bindSessionsForPlugin 绑定面（归因闸 caller 宿主单方拼装 +
  // 行籍闸执法），memory 件 tryGet 消费到的恒为绑定面真身
  const boot = await bootPlugins({
    runtime: stubRuntime(dataDir),
    scope,
    dispatch,
    commands: {
      // 命令注册捕获桩（memory-export/import 与 /tick 注册面断言 + handler
      // 真调用用——通道行为面归 channels 域）；63 轮件 B 起返回真 disposer
      // （commandRegistry delete 腿）——插件级回卷（apply 返回函数调它）可观测
      register: (name: string, handler: CommandHandler) => {
        commands.push(name);
        commandSpecs.push({ name, handler });
        commandRegistry.set(name, handler);
        return () => {
          commandRegistry.delete(name); // 真注销腿——03 §1.3 disposer 唯一注销路径
        };
      },
    },
    llm: { registerProvider: () => () => undefined },
    corePlugins: createCorePlugins({
      dataDir,
      ...(anchors.cwd !== undefined ? { cwd: anchors.cwd } : {}),
      ...(anchors.homeDir !== undefined ? { homeDir: anchors.homeDir } : {}),
      ...(coreDeps.sqlite !== undefined ? { sqlite: coreDeps.sqlite } : {}),
      ...(coreDeps.subscribeSessionRetire !== undefined
        ? { subscribeSessionRetire: coreDeps.subscribeSessionRetire }
        : {}),
      ...(coreDeps.fetchEvents !== undefined ? { fetchEvents: coreDeps.fetchEvents } : {}),
      ...(coreDeps.llm !== undefined ? { llm: coreDeps.llm } : {}),
      ...(coreDeps.notify !== undefined ? { notify: coreDeps.notify } : {}),
      ...(coreDeps.schedulerCronEnabled !== undefined ? { schedulerCronEnabled: coreDeps.schedulerCronEnabled } : {}),
      ...(coreDeps.schedulerCronExec !== undefined ? { schedulerCronExec: coreDeps.schedulerCronExec } : {}),
      ...(coreDeps.goalSession !== undefined ? { goalSession: coreDeps.goalSession } : {}),
      ...(coreDeps.goalSummarizer !== undefined ? { goalSummarizer: coreDeps.goalSummarizer } : {}),
      ...(coreDeps.goalServiceSink !== undefined ? { goalServiceSink: coreDeps.goalServiceSink } : {}),
      ...(coreDeps.budgetBroadcast !== undefined ? { budgetBroadcast: coreDeps.budgetBroadcast } : {}),
      ...(coreDeps.conversationStack !== undefined ? { conversationStack: coreDeps.conversationStack } : {}),
      ...(coreDeps.checkpointSession !== undefined ? { checkpointSession: coreDeps.checkpointSession } : {}),
      ...(coreDeps.checkpointFork !== undefined ? { checkpointFork: coreDeps.checkpointFork } : {}),
      ...(coreDeps.focusSessionId !== undefined ? { focusSessionId: coreDeps.focusSessionId } : {}),
      ...(coreDeps.openRewindPicker !== undefined ? { openRewindPicker: coreDeps.openRewindPicker } : {}),
      ...(coreDeps.adoptSession !== undefined ? { adoptSession: coreDeps.adoptSession } : {}),
      ...(coreDeps.focusRunning !== undefined ? { focusRunning: coreDeps.focusRunning } : {}),
      ...(coreDeps.sdkFaceFactory !== undefined ? { sdkFaceFactory: coreDeps.sdkFaceFactory } : {}),
      ...(coreDeps.webuiFaceMount !== undefined ? { webuiFaceMount: coreDeps.webuiFaceMount } : {}),
      ...(coreDeps.obsEvents !== undefined ? { obsEvents: coreDeps.obsEvents } : {}),
      ...(coreDeps.obsNotify !== undefined ? { obsNotify: coreDeps.obsNotify } : {}),
      ...(coreDeps.obsAudience !== undefined ? { obsAudience: coreDeps.obsAudience } : {}),
      ...(coreDeps.issueSession !== undefined ? { issueSession: coreDeps.issueSession } : {}),
      ...(coreDeps.issueState !== undefined ? { issueState: coreDeps.issueState } : {}),
      ...(coreDeps.issueBudget !== undefined ? { issueBudget: coreDeps.issueBudget } : {}),
      ...(coreDeps.issueGithubToken !== undefined ? { issueGithubToken: coreDeps.issueGithubToken } : {}),
      ...(coreDeps.issueWebhookSecret !== undefined ? { issueWebhookSecret: coreDeps.issueWebhookSecret } : {}),
      ...(coreDeps.issueSessionReads !== undefined ? { issueSessionReads: coreDeps.issueSessionReads } : {}),
      ...(coreDeps.bootRecoveryGuard !== undefined ? { bootRecoveryGuard: coreDeps.bootRecoveryGuard } : {}),
      ...(coreDeps.worktree !== undefined ? { worktree: coreDeps.worktree } : {}),
      ...(coreDeps.credentialsStore !== undefined ? { credentialsStore: coreDeps.credentialsStore } : {}),
      ...(coreDeps.credentialsOnChanged !== undefined ? { credentialsOnChanged: coreDeps.credentialsOnChanged } : {}),
      ...(coreDeps.credentialsOAuth !== undefined ? { credentialsOAuth: coreDeps.credentialsOAuth } : {}),
      ...(coreDeps.memory !== undefined ? { memory: coreDeps.memory } : {}),
      ...(coreDeps.requestUserInputEnabled !== undefined
        ? { requestUserInputEnabled: coreDeps.requestUserInputEnabled }
        : {}),
      ...(coreDeps.hasQuestionsBackend !== undefined ? { hasQuestionsBackend: coreDeps.hasQuestionsBackend } : {}),
    }),
    // sessions 受理面基础面（受局面注入——生产同构形，见上方 rig 注记）
    ...(coreDeps.sessionsFace !== undefined ? { sessions: coreDeps.sessionsFace } : {}),
    version: '9.9.9-test',
    warn: (message) => warnings.push(message),
    fs,
  });
  return { scope, dispatch, warnings, commands, commandSpecs, commandRegistry, boot };
}

/** 恒答审批呈现面（write 类工具守门放行桩——审批装配测试同款，应答 = 'approve' 字面） */
const approveAll = async () => 'approve' as const;

/**
 * L4-1 boot 重挂腿 rig（04 §5 停靠登记 daemon 重启恢复律——goal3 停靠 rig
 * 的重启镜像形）：先预置「前进程已停靠」的 durable 事实——持久会话（尾词
 * append 后 flush 排干 write-behind——boot 扫描是同步库读）+ goals active 行
 * + jobs goal-<id> 挂钟行（enabled 位可配；不配 = 无行形）——再 bootCore 模拟
 * 重启后装载（进程内停靠 Set 天然空：goal service 随装载新建，正是要恢复的
 * 缺席面）。goalSession 挂 queryEvents/getSessionRow 两读透传（assembly
 * 生产真身同形——L4-1 装载期冷读窗恒走库读）。
 */
async function bootReparkRig(options: {
  goalId: string;
  /**
   * 会话事件词序（持久会话逐词 append 后 flush；undefined = 不建持久会话〔会话缺席形〕）；第三位 = 显式 time
   * （段内序锁用——任一词带显式 time 时其余词缺省 time = 1_000 + seq，回拨才是相对回拨）
   */
  events?: Array<[type: string, data: unknown, time?: number]>;
  /** 挂钟行 enabled 位；undefined = 不预置挂钟行（无行形——从未起拍/终态清账） */
  jobRowEnabled?: boolean;
  /** crash-loop 守卫判定冻结值（无人值守深化批——true = boot 重挂扫描跳过） */
  bootRecoveryGuard?: boolean;
  /**
   * 落库后、装载前的坏行注入位（坏行注锁用——boot 扫描在装载期同步读库，坏 data 行须在装载前造好）：
   * 收到 sqlite 面与持久会话 id，直改 events 行
   */
  corruptAfterFlush?: (db: ReturnType<Persistence['store']['sqlite']>, sessionId: string) => void;
  /**
   * 读面选形：缺省 'persist'（真 Persistence.queryEvents——`ORDER BY time, session_id, seq`）；
   * 'time-ordered-fake' = 真 store 同构夹具形读面（排序 / LIMIT 施于原始行同构，坏行面不在夹具内）
   */
  readFace?: 'persist' | 'time-ordered-fake';
}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-repark-'));
  dirs.push(dataDir);
  const persistence = Persistence.open({
    dbPath: MEMORY_DB_PATH,
    // SESSION_ARCHIVE_MIGRATION v13 + SESSION_ARCHIVED_AT_MIGRATION v15：
    // sessions writeTuple/archived_at 位翻硬依赖专列（rig 建持久会话必经
    // ——MEMORY_MIGRATIONS 族不含本两条）
    migrations: [
      SCHEDULER_MIGRATION,
      GOAL_MIGRATION,
      GOAL_APPROVAL_MIGRATION,
      SESSION_ARCHIVE_MIGRATION,
      SESSION_ARCHIVED_AT_MIGRATION,
      ...MEMORY_MIGRATIONS,
    ],
  });
  // 持久会话预置（词序落库 + flush——尾窗窄读与 last_seq 读的都是库）；词序带显式 time 时其余词
  // 缺省 time = 1_000 + seq（SessionLog 缺省 clock = Date.now——不覆写则显式回拨值恒远早于其余行）
  let sessionId: string | undefined;
  const timed = options.events?.some((word) => word[2] !== undefined) === true;
  if (options.events !== undefined) {
    const log = persistence.createSession({ origin: 'conversation' });
    sessionId = log.sessionId;
    options.events.forEach(([type, data, time], seq) =>
      log.append(type, data, timed ? { time: time ?? 1_000 + seq } : undefined),
    );
    await persistence.flush();
  }
  // 夹具形读面的行源（与持久会话同词序同 time；仅 readFace = 'time-ordered-fake' 时被读）
  const fakeRows = (options.events ?? []).map(([type, data, time], seq) => ({
    type,
    data,
    seq,
    time: time ?? 1_000 + seq,
  }));
  const sid = sessionId ?? 's-repark-ghost';
  const db = persistence.store.sqlite();
  options.corruptAfterFlush?.(db, sid); // 坏行注入（落库后、装载前）
  // goals active 行直插（jobs 直插 :1029 先例同律——重启后库中既存事实）
  db.prepare(
    `INSERT INTO goals (id, session_id, objective, status, activated_seq, schedule, prompt_snapshot, created_at, updated_at)
     VALUES (?, ?, '重启恢复目标', 'active', 0, 'every:60s', '续跑快照', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
  ).run(options.goalId, sid);
  // 挂钟行（enabled 位可配——停靠形 0 / 人工接管在途形 1 / 无行形不插）
  if (options.jobRowEnabled !== undefined) {
    db.prepare(
      `INSERT INTO jobs (name, prompt, cwd, schedule, enabled, builtin, created_at, updated_at, next_fire_at)
       VALUES (?, '续跑', NULL, '{"kind":"every","seconds":60}', ?, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', NULL)`,
    ).run(`goal-${options.goalId}`, options.jobRowEnabled ? 1 : 0);
  }
  // 活体 SessionLog 装载后零事件（events/length 不入扫描射程——扫描只走两透传读）
  const session = new SessionLog({ sessionId: sid });
  // boot 回扫读耗计数（段读行数锁用——只计库读次数与返回行数，不改语义）+ 段读区间核对（段外行 / 去重）
  const reads = { queries: 0, rows: 0 };
  const range = { outOfRange: 0, seqs: new Set<number>() };
  const goalSession: GoalSessionFace = {
    events: (s) => (s === sid ? session.events() : []),
    length: (s) => (s === sid ? session.events().length : 0),
    appendPaused: (s) => {
      if (s === sid) session.append('session/paused', { reason: 'budget' });
    },
    queryEvents:
      options.readFace === 'time-ordered-fake'
        ? (filter) => {
            // 真 store 同构夹具形读面（单会话——ORDER BY time, session_id, seq 退化为 time, seq；LIMIT 施于原始行）
            const rows = fakeRows
              .filter((row) => row.seq >= filter.fromSeq && (filter.toSeq === undefined || row.seq <= filter.toSeq))
              .sort((a, b) => a.time - b.time || a.seq - b.seq)
              .slice(0, Math.max(1, filter.limit))
              .map((row) => ({ type: row.type, seq: row.seq, time: row.time, data: row.data }));
            reads.queries += 1;
            reads.rows += rows.length;
            for (const row of rows) {
              range.seqs.add(row.seq);
              if (filter.toSeq !== undefined && (row.seq < filter.fromSeq || row.seq > filter.toSeq))
                range.outOfRange += 1;
            }
            return { events: rows, nextCursor: null };
          }
        : (filter) => {
            const page = persistence.queryEvents(filter);
            reads.queries += 1;
            reads.rows += page.events.length;
            for (const event of page.events) {
              range.seqs.add(event.seq);
              if (filter.toSeq !== undefined && (event.seq < filter.fromSeq || event.seq > filter.toSeq))
                range.outOfRange += 1;
            }
            return page;
          },
    getSessionRow: (s) =>
      options.readFace === 'time-ordered-fake'
        ? s === sid
          ? { lastSeq: fakeRows.length - 1 }
          : undefined
        : persistence.store.getSessionRow(s),
  };
  // 电平可控日池 + 假 stack（goal3 rig 同形——submit 受控 deferred）
  let affordOk = false;
  const submits: {
    sessionId: string;
    source?: string;
    backgroundWake?: boolean;
    backgroundLane?: boolean;
  }[] = [];
  const pending: Array<(value: unknown) => void> = [];
  const fakeConversationStack = {
    llm: { canAfford: (_tier: string) => affordOk },
    submitText: (
      sessionId: string,
      _text: string,
      opts?: { source?: string; backgroundWake?: boolean; backgroundLane?: boolean },
    ) => {
      submits.push({ sessionId, ...opts });
      return new Promise<unknown>((resolve) => pending.push(resolve));
    },
  } as unknown as ConversationStack;
  const broadcast = createBudgetBroadcast({ canAfford: () => affordOk, pollMs: 5 });
  const notified: string[] = [];
  let svc: GoalService | undefined;
  const { scope } = await bootCore(
    dataDir,
    memoryFs(),
    {},
    {
      sqlite: () => persistence.store.sqlite(),
      goalSession,
      budgetBroadcast: broadcast,
      conversationStack: fakeConversationStack,
      notify: (source, message) => {
        if (source === 'goal') notified.push(message);
      },
      goalServiceSink: (service) => {
        svc = service;
      },
      ...(options.bootRecoveryGuard !== undefined ? { bootRecoveryGuard: options.bootRecoveryGuard } : {}),
    },
  );
  return {
    scope,
    sessionId,
    broadcast,
    submits,
    pending,
    svc: svc!,
    persistence,
    notified,
    reads,
    range,
    afford: (ok: boolean) => {
      affordOk = ok;
    },
  };
}

/**
 * issue 停靠恢复批 boot 扫描 rig（goal L4-1 bootReparkRig 的 issue 侧镜像）：
 * 预置「前进程已停靠」的 durable 事实——持久会话（尾词 append 后 flush——
 * 装载期扫描是同步库读）+ store_state 停靠登记行（真实 persistence 承载，
 * assembly 生产同形）——再 bootCore 模拟重启后装载（唤醒登记面进程内态天然
 * 空）。全前件链真装载（goal/checkpoint 件经最小 fake 面装载——capabilities
 * 预检三名须在场，enqueue 正门才放行）；GitHub 外联经 vi.stubGlobal('fetch')
 * 注假（backend 构造期捕获全局引用——stub 须先于 bootCore）。
 */
async function issueParkRig(options: {
  /**
   * 停靠登记行（逐行建持久会话 + 预植 store_state；sessionId 's-ghost' 特殊值 = 不建会话〔会话缺席形〕）；
   * 词序第三位 = 显式 time（同 bootReparkRig 律：任一词带显式 time 时其余词缺省 1_000 + seq）
   */
  rows: Array<{
    repo: string;
    number: number;
    events: Array<[type: string, data: unknown, time?: number]> | 'ghost';
  }>;
  /** true = 不注入 issueSessionReads（读面缺席形——扫描诚实跳过行保留） */
  omitReads?: boolean;
  /** crash-loop 守卫判定冻结值（无人值守深化批——true = boot 停靠扫描跳过） */
  bootRecoveryGuard?: boolean;
}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-ipark-'));
  dirs.push(dataDir);
  const persistence = Persistence.open({
    dbPath: MEMORY_DB_PATH,
    migrations: [SCHEDULER_MIGRATION, SESSION_ARCHIVE_MIGRATION, SESSION_ARCHIVED_AT_MIGRATION, ...MEMORY_MIGRATIONS],
  });
  // 逐行建持久会话（尾词落库 + flush）+ 预植停靠登记行（store_state 真实承载）
  const parkedRows: IssueParkedRow[] = [];
  const sessionIds: string[] = [];
  for (const row of options.rows) {
    if (row.events === 'ghost') {
      parkedRows.push({ repo: row.repo, number: row.number, sessionId: 's-ipark-ghost' });
      continue;
    }
    const log = persistence.createSession({ origin: 'conversation' });
    const timed = row.events.some((word) => word[2] !== undefined);
    row.events.forEach(([type, data, time], seq) =>
      log.append(type, data, timed ? { time: time ?? 1_000 + seq } : undefined),
    );
    await persistence.flush();
    parkedRows.push({ repo: row.repo, number: row.number, sessionId: log.sessionId });
    sessionIds.push(log.sessionId);
  }
  persistence.store.setStoreState(ISSUE_PARKED_REGISTRY_KEY, parkedRows, { kind: 'issue-parked' });

  // GitHub 外联注假（backend 构造期捕获全局 fetch——stub 先于 bootCore 生效）：
  // owner/repo 单取逐号路由 + 评论投递 201；默认 404 =「issue 已删」形
  const fetchCalls: string[] = [];
  const ghIssue = (number: number, state: 'open' | 'closed') => ({
    number,
    title: `t-${number}`,
    body: `b-${number}`,
    labels: [],
    assignees: [],
    state,
    updated_at: '2026-01-01T00:00:00Z',
    html_url: `https://github.com/owner/repo/issues/${number}`,
  });
  const res = (status: number, body: unknown): Response =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;
  vi.stubGlobal('fetch', async (url: unknown, init?: { method?: string }) => {
    const path = String(url).replace('https://api.github.com', '');
    const method = init?.method ?? 'GET';
    fetchCalls.push(`${method} ${path}`);
    const single = /^\/repos\/owner\/repo\/issues\/(\d+)$/.exec(path);
    if (single !== null) {
      if (Number(single[1]) === 8) return res(404, {}); // #8 恒「已删」形
      return res(200, ghIssue(Number(single[1]), 'open'));
    }
    if (path.startsWith('/repos/owner/repo/issues/') && method === 'POST') return res(201, { id: 1 }); // 回执评论
    return res(404, {});
  });

  // headless 起跑假件（记录 starts + onParked 在场位——outcome 即 completed）
  const starts: Array<{ cwd: string; onParkedPresent: boolean }> = [];
  const session: IssueSessionFace = {
    startHeadless: async (req) => {
      starts.push({ cwd: req.cwd, onParkedPresent: req.onParked !== undefined });
      return {
        sessionId: `s-ipark-run-${starts.length}`,
        outcome: Promise.resolve({ status: 'completed', messagesUsed: 1, summary: 'done' }),
      };
    },
  };
  // worktree 假件（零真 git——编排腿 create/grant/clean/releaseSession 四消费位）
  const worktree = {
    create: async (req: { name: string }) => ({ name: req.name, path: `/tmp/wt/${req.name}`, branch: req.name }),
    clean: async (req: { name: string }) => ({ name: req.name, path: `/tmp/wt/${req.name}` }),
    list: async () => [],
    diffPatch: async () => '',
    grant: async () => undefined,
    grantedRoots: () => [],
    releaseSession: () => [],
  } as unknown as WorktreeService;
  // goal/checkpoint 最小 fake 面（前件件装载——capabilities 三名在场）
  const goalSession: GoalSessionFace = {
    events: () => [],
    length: () => 0,
    appendPaused: () => undefined,
  };
  const checkpointSession: SessionContextFace = { contextOf: () => undefined };
  const checkpointFork: RewindForkFace = { fork: async () => ({ status: 'forked', sessionId: 'f-ipark' }) };

  // 电平可控日池（预算窄面与广播 watcher 同旗——电平翻真即唤醒 + 入队放行）
  let affordOk = false;
  const budget: IssueBudgetFace = { canAffordIssue: () => (affordOk ? { ok: true } : { ok: false, reason: '日池尽' }) };
  const broadcast = createBudgetBroadcast({ canAfford: () => affordOk, pollMs: 5 });
  const notified: string[] = [];
  const issueSessionReads: IssueSessionReadsFace = {
    queryEvents: (filter) => persistence.queryEvents(filter),
    getSessionRow: (sid) => persistence.store.getSessionRow(sid),
  };
  const issueYaml = 'plugins:\n  - id: core:issue\n    config:\n      repos:\n        - owner/repo\n';
  const { scope } = await bootCore(
    dataDir,
    memoryFs({ [join(dataDir, 'enabled.yaml')]: issueYaml }),
    {},
    {
      sqlite: () => persistence.store.sqlite(),
      issueGithubToken: 'gh-token',
      issueState: persistence.store,
      issueBudget: budget,
      issueSession: session,
      worktree,
      goalSession,
      checkpointSession,
      checkpointFork,
      budgetBroadcast: broadcast,
      ...(options.omitReads === true ? {} : { issueSessionReads }),
      ...(options.bootRecoveryGuard !== undefined ? { bootRecoveryGuard: options.bootRecoveryGuard } : {}),
      notify: (source, message) => {
        if (source === 'issue') notified.push(message);
      },
    },
  );
  return {
    scope,
    persistence,
    broadcast,
    notified,
    starts,
    fetchCalls,
    sessionIds,
    registry: () =>
      (persistence.store.getStoreState(ISSUE_PARKED_REGISTRY_KEY)?.value as IssueParkedRow[] | undefined) ?? [],
    service: () => scope.tryGet<IssueService>('issue')!,
    afford: (ok: boolean) => {
      affordOk = ok;
    },
    restore: () => vi.unstubAllGlobals(),
  };
}

describe('createCorePlugins 注册表单源（批 19a/19b-1）', () => {
  it('exec 件装载全环：真装载 → 共享根服务面 → 工厂产出 bash → openTools 拾取 → 真执行', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-'));
    dirs.push(dataDir);
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-home-'));
    dirs.push(workspace, home);
    const { scope, dispatch } = await bootCore(dataDir, memoryFs(), { cwd: workspace, homeDir: home }); // enabled.yaml 缺席 = 全 core 内置态

    // 装载报告面（core:exec 单件入册——缺省单源回归锁）
    const service = scope.tryGet<ExecToolService>('exec');
    expect(service).toBeDefined();

    // 工厂真值：会话装配期求值（会话级 deps 注入——workspace-write 档）
    const bash = service!.createBashTool({
      workspaceRoot: () => dataDir,
      currentMode: () => 'workspace-write',
    });
    expect(bash.name).toBe('bash');

    // openTools 会话装配拾取（同共享根——tryGet 诚实缺席律的正例腿）
    const session = new SessionLog({ sessionId: 's-coreplug' });
    const assembly = assembleOpenTools({
      sessionId: 's-coreplug',
      dispatch,
      session,
      scope, // 装载共享根同根同源
      mode: () => 'workspace-write',
      dataDir,
      workspace: () => workspace,
      askApproval: approveAll, // bash effect=write——守门走审批恒答放行
    });
    expect(assembly.tools.map((tool) => tool.name)).toContain('bash');
    expect(assembly.tools).toHaveLength(8); // fs 四 + 检索两 + bash + todo

    // 真执行（真 spawn——echo 走真三段管道；断言输出不含 AI 生成文本面）
    const bashTool = assembly.tools.find((tool) => tool.name === 'bash');
    if (bashTool === undefined) throw new Error('bash 工具不在装配面');
    const result = await bashTool.execute('c-echo', { command: 'echo core-plugs-ok' });
    const text = JSON.stringify(result);
    expect(text).toContain('core-plugs-ok');
    assembly.dispose();
  });

  it(
    'exec 件孤儿清扫接线（挖掘 21 轮件6）：装载期扫残留 children.json——上代遗产出册重写',
    { timeout: 15_000 },
    async () => {
      const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-sweep-'));
      dirs.push(dataDir);
      const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-sweep-ws-'));
      const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-sweep-home-'));
      dirs.push(workspace, home);
      // 预置上代残留条目：hostPid 与 pid 都取已死真 pid（spawnSync 短命进程
      // 退后即死——两 pid 均死 → 纯出册腿，零真杀面）；hostPid 死 = 上代宿主
      // 遗产判定成立
      const dead = spawnSync(execPath, ['-e', '']);
      const deadPid = dead.pid ?? 0;
      expect(deadPid).toBeGreaterThan(0);
      const childrenFile = join(dataDir, 'children.json');
      writeFileSync(
        childrenFile,
        JSON.stringify([
          { pid: deadPid, argv: [execPath, '-e', ''], owner: 'test:legacy', hostPid: deadPid, startedAt: 1 },
        ]),
      );
      const { scope } = await bootCore(dataDir, memoryFs(), { cwd: workspace, homeDir: home });
      expect(scope.tryGet('exec')).toBeDefined();
      // 修前红：装配缺口——exec 件从未接孤儿清扫（filePath 未传 pipeline、
      // sweepOrphans 无人调），残留 children.json 原样躺着无人消费（04 §11
      // 「宿主启动期孤儿清扫」条款空转）。修后：装载期清扫跑——条目回填→
      // 裁（hostPid 已死 + pid 已死 = 纯出册）→ 持久化重写空册
      const deadline = Date.now() + 5_000;
      let entries: unknown[] = JSON.parse(readFileSync(childrenFile, 'utf8'));
      while (entries.length > 0 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 50));
        entries = JSON.parse(readFileSync(childrenFile, 'utf8'));
      }
      expect(entries).toHaveLength(0);
    },
  );

  it(
    'exec 件清扫 logger 走 fromEnv（挖掘 26 轮 [8]）：silent 下登记簿缺失 warn 不落 stderr',
    { timeout: 15_000 },
    async () => {
      const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-swlog-'));
      dirs.push(dataDir);
      const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-swlog-ws-'));
      const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-swlog-home-'));
      dirs.push(workspace, home);
      // children.json 不预置——装载期清扫 readFile ENOENT → warn
      // 『登记簿文件缺失/坏形——空册起步』（恢复面 warn，非门槛）
      const prevLevel = process.env.BERRY_AGENT_LOG_LEVEL;
      process.env.BERRY_AGENT_LOG_LEVEL = 'silent';
      // spy 先立（清扫在 boot 内 fire-and-forget 发起——罩晚即竞速漏截）；
      // 缺省 sink 动态调 process.stderr.write——spyOn 可截（context/logger.ts）
      let stderrText = '';
      const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
        stderrText += String(chunk);
        return true;
      });
      try {
        const { scope } = await bootCore(dataDir, memoryFs(), { cwd: workspace, homeDir: home });
        expect(scope.tryGet('exec')).toBeDefined();
        // 落定窗（负断言唯一可依形状）：ENOENT 读已在装载内发起——修前形
        // （缺省 info 盒）warn 窗内必现（正条件轮询快路径）；窗尽即定谳
        const deadline = Date.now() + 500;
        while (!stderrText.includes('登记簿文件缺失') && Date.now() < deadline) {
          await new Promise((r) => void setTimeout(r, 10));
        }
      } finally {
        writeSpy.mockRestore();
        if (prevLevel === undefined) delete process.env.BERRY_AGENT_LOG_LEVEL;
        else process.env.BERRY_AGENT_LOG_LEVEL = prevLevel;
      }
      // 修前红：sweepOrphans 无 logger 实参 → 缺省 createLogger('exec') 缺省
      // 盒 new LogLevelState() 不解 BERRY_AGENT_LOG_LEVEL——silent 形 warn 照
      // 写 stderr（PTY 实证注入 raw 模式 TUI 屏；/plugins 装卸成功尾自动链
      // /reload 重跑 apply 即触发面）。修后：fromEnv 盒 silent 辖 warn
      expect(stderrText).not.toContain('登记簿文件缺失');
    },
  );

  it('core:exec disabled 行 → bash 静默缺席（诚实缺席律——对话本体仍通）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-off-'));
    dirs.push(dataDir);
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-off-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-off-home-'));
    dirs.push(workspace, home);
    const { scope, dispatch } = await bootCore(
      dataDir,
      memoryFs({ [join(dataDir, 'enabled.yaml')]: 'plugins:\n  - id: core:exec\n    disabled: true\n' }),
      { cwd: workspace, homeDir: home },
    );
    expect(scope.tryGet('exec')).toBeUndefined(); // 服务面缺席

    const session = new SessionLog({ sessionId: 's-coreplug-off' });
    const assembly = assembleOpenTools({
      sessionId: 's-coreplug-off',
      dispatch,
      session,
      scope,
      mode: () => 'workspace-write',
      dataDir,
      workspace: () => workspace,
    });
    expect(assembly.tools.map((tool) => tool.name)).not.toContain('bash');
    expect(assembly.tools).toHaveLength(7); // fs 四 + 检索两 + todo——对话本体仍通
    assembly.dispose();
  });

  it('web 件装载全环：工具走 bootTools 消费腿重放 + web-fetch 服务面（gate 经服务闭包共享）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-web-'));
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-web-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-web-home-'));
    dirs.push(dataDir, workspace, home);
    const { scope, dispatch, boot } = await bootCore(dataDir, memoryFs(), { cwd: workspace, homeDir: home });

    // 服务面：fetch 服务供给（gate 经 createWebFetchService 闭包内嵌——browser 件同源共享，无独立 gate 供给位）
    const service = scope.tryGet<{ fetch(url: string): Promise<unknown> }>('web-fetch');
    expect(service).toBeDefined();
    expect(scope.tryGet('web-gate')).toBeUndefined(); // 无零消费的独立 gate 供给位

    // 工具消费腿：boot 全局层定义快照含 fetch（effect 'read'）
    const defs = boot.tools.definitions();
    expect(defs.map((d) => d.name)).toContain('fetch');

    // openTools 会话装配重放（extraTools 取值器——与装载定义同一实例面）
    const session = new SessionLog({ sessionId: 's-web' });
    const assembly = assembleOpenTools({
      sessionId: 's-web',
      dispatch,
      session,
      scope,
      mode: () => 'workspace-write',
      dataDir,
      workspace: () => workspace,
      extraTools: () => boot.tools.definitions(),
    });
    expect(assembly.tools.map((tool) => tool.name)).toContain('fetch');
    expect(assembly.tools).toHaveLength(25); // fs 四 + 检索两 + bash + todo + fetch + skill_manage + load_skill + lsp 静态四 + browser 十（⑤ 批 load_skill 入册）
    assembly.dispose();
  });

  it('skills 件装载全环（批 19b-1）：六位层真扫描 → registry 服务面 → skill_manage 工具 → 提示词段物化', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-sk-'));
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-sk-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-sk-home-'));
    dirs.push(dataDir, workspace, home);
    // project 层真落一枚技能（canonical 根 = workspace——无 .git 即自身）
    const skillDir = join(workspace, '.agents', 'skills', 'hello-skill');
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(
      join(skillDir, 'SKILL.md'),
      '---\nname: hello-skill\ndescription: 测试技能——core 装载全环\n---\n\n正文。\n',
      'utf8',
    );
    const { scope, dispatch, boot } = await bootCore(dataDir, memoryFs(), { cwd: workspace, homeDir: home });

    // 服务面：registry 真身 + project 层技能入快照（装载期 refresh 已落）
    const registry = scope.tryGet<SkillsRegistry>('skills');
    expect(registry).toBeDefined();
    expect(registry!.list().map((s) => s.name)).toContain('hello-skill');
    expect(registry!.providerIds()).toEqual(['project', 'user', 'cross-repo', 'factory']); // 六位层缺位 4（挂账磁盘件）

    // 工具消费腿：skill_manage 在 boot 全局层（会话装配重放同 fetch 形）
    expect(boot.tools.definitions().map((d) => d.name)).toContain('skill_manage');

    // 提示词段：'skills/manifest' 物化含技能名（渐进披露清单半边）
    expect(boot.promptSections.materialize()).toContain('hello-skill');

    // openTools 会话装配重放（skill_manage 在装配面）
    const session = new SessionLog({ sessionId: 's-skills' });
    const assembly = assembleOpenTools({
      sessionId: 's-skills',
      dispatch,
      session,
      scope,
      mode: () => 'workspace-write',
      dataDir,
      workspace: () => workspace,
      extraTools: () => boot.tools.definitions(),
    });
    expect(assembly.tools.map((tool) => tool.name)).toContain('skill_manage');
    assembly.dispose();
  });

  it('skills :memory: 形（dataDir null）：user 层跳过不炸——providerIds 无 user 席', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-mem-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-mem-home-'));
    dirs.push(workspace, home);
    const { scope } = await bootCore(null, memoryFs(), { cwd: workspace, homeDir: home });
    const registry = scope.tryGet<SkillsRegistry>('skills');
    expect(registry!.providerIds()).toEqual(['project', 'cross-repo', 'factory']);
  });

  it('memory/core 归类基线②：volatile 声明 + 每会话懒冻结（cache 经济批 ca-2——批 19 简报冻结挂账兑销）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-frz-'));
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-frz-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-frz-home-'));
    dirs.push(dataDir, workspace, home);
    const persistence = Persistence.open({ dbPath: MEMORY_DB_PATH, migrations: MEMORY_MIGRATIONS });
    const { scope, boot } = await bootCore(
      dataDir,
      memoryFs(),
      { cwd: workspace, homeDir: home },
      {
        sqlite: () => persistence.store.sqlite(),
        fetchEvents: () => [],
        llm: () => ({ complete: async () => ({ message: { content: '' } }), canAfford: () => false }),
      },
    );
    const memoryService = scope.tryGet<{ dao: MemoryDao }>('memory')!;

    // ① volatile 声明在册（03 §2.5 既有宿主段归类基线②——免漂移 warn + 物化位恒段区尾）
    const entry = boot.promptSections.list().find((e) => e.slot === 'memory/core');
    expect(entry?.volatileReason).toBeDefined();

    // ② 每会话懒冻结：首物化即冻结该会话简报；库变更后会话内再物化零漂移
    //    （时效词面取冻结时点值——会话内前缀缓存兑现）
    memoryService.dao.ingest({
      ownerKey: 'global',
      kind: 'convention',
      summary: '冻结前',
      content: '冻结前行内容',
      confidence: 0.8,
      sourceRefs: [{ sessionId: 's-frz', seq: 0 }],
    });
    const frozen = boot.promptSections.materialize('s-frz');
    expect(frozen).toContain('冻结前');
    memoryService.dao.ingest({
      ownerKey: 'global',
      kind: 'convention',
      summary: '冻结后',
      content: '冻结后行内容',
      confidence: 0.8,
      sourceRefs: [{ sessionId: 's-frz', seq: 1 }],
    });
    expect(boot.promptSections.materialize('s-frz')).toBe(frozen); // 同会话恒冻结文本
    // ③ 异会话各自冻结（新会话首物化见新行）；④ 诊断形（sessionId 缺席）活体物化
    expect(boot.promptSections.materialize('s-other')).toContain('冻结后');
    expect(boot.promptSections.materialize()).toContain('冻结后');
  });

  it('冻结缓存收口摘除（2026-09-13 复盘发现 ⑯）：订阅 feed 摘条目——复续物化重冻结取新值；他会话条目不受波及', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-retire-'));
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-retire-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-retire-home-'));
    dirs.push(dataDir, workspace, home);
    const persistence = Persistence.open({ dbPath: MEMORY_DB_PATH, migrations: MEMORY_MIGRATIONS });
    // 订阅位捕获（装配根穿线形——末位覆写语义的测试替身形：只记末位 feed）
    let retireFeed: ((sessionId: string) => void) | undefined;
    const { scope, boot } = await bootCore(
      dataDir,
      memoryFs(),
      { cwd: workspace, homeDir: home },
      {
        sqlite: () => persistence.store.sqlite(),
        fetchEvents: () => [],
        llm: () => ({ complete: async () => ({ message: { content: '' } }), canAfford: () => false }),
        subscribeSessionRetire: (feed) => {
          retireFeed = feed;
        },
      },
    );
    const memoryService = scope.tryGet<{ dao: MemoryDao }>('memory')!;
    expect(retireFeed).toBeTypeOf('function'); // 件 apply 期已订阅（sqlite 主闸开路下）

    // 冻结基线：首物化即冻结（含「冻结前」行）
    memoryService.dao.ingest({
      ownerKey: 'global',
      kind: 'convention',
      summary: '冻结前',
      content: '冻结前行内容',
      confidence: 0.8,
      sourceRefs: [{ sessionId: 's-rt', seq: 0 }],
    });
    const frozen = boot.promptSections.materialize('s-rt');
    expect(frozen).toContain('冻结前');
    const neighbor = boot.promptSections.materialize('s-neighbor'); // 邻位先冻结（不波及位）

    // 未收口恒冻结：库变更后会话内再物化零漂移
    memoryService.dao.ingest({
      ownerKey: 'global',
      kind: 'convention',
      summary: '收口后',
      content: '收口后行内容',
      confidence: 0.8,
      sourceRefs: [{ sessionId: 's-rt', seq: 1 }],
    });
    expect(boot.promptSections.materialize('s-rt')).toBe(frozen);

    // 收口摘除：retire feed 发射 → 条目摘除 → 复续首物化重冻结见新行
    retireFeed!('s-rt');
    const refrozen = boot.promptSections.materialize('s-rt');
    expect(refrozen).not.toBe(frozen);
    expect(refrozen).toContain('收口后');
    // 邻位条目不受波及（仍冻结旧面）；重复 feed（条目已无）幂等无害
    expect(boot.promptSections.materialize('s-neighbor')).toBe(neighbor);
    retireFeed!('s-rt');
    expect(boot.promptSections.materialize('s-rt')).toBe(refrozen);
  });

  it('memory 件装载全环（批 19b-2）：真 :memory: 座 → 服务面/十工具/简报段/三消费腿/命令注册', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-mem2-'));
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-mem2-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-mem2-home-'));
    dirs.push(dataDir, workspace, home);
    // 真 :memory: 座 + 聚合迁移链（宿主库同构——DAO 建表走 MEMORY_MIGRATIONS）
    const persistence = Persistence.open({ dbPath: MEMORY_DB_PATH, migrations: MEMORY_MIGRATIONS });
    const notified: string[] = [];
    const { scope, dispatch, boot, commands } = await bootCore(
      dataDir,
      memoryFs(),
      { cwd: workspace, homeDir: home },
      {
        sqlite: () => persistence.store.sqlite(),
        fetchEvents: () => [],
        llm: () => ({
          // 周期路 LLM 桩（due→fire 拍点需 agent 服务——替身形无 run 终态，恒不触发）
          complete: async () => ({ message: { content: '' } }),
          canAfford: () => false,
        }),
        notify: (_source, message) => notified.push(message),
      },
    );

    // 服务面：'memory' 在场（dao + cycle 双柄——llm+fetchEvents 双在场 = 周期腿在）
    const memoryService = scope.tryGet<{ dao: MemoryDao; cycle: MemoryCycle | null }>('memory');
    expect(memoryService).toBeDefined();
    expect(memoryService!.cycle).not.toBeNull();

    // 十工具注册（boot 全局层——bootTools 重放消费腿同 fetch 形）
    const names = boot.tools.definitions().map((d) => d.name);
    for (const tool of [
      'memory_write',
      'memory_forget',
      'memory_restore',
      'memory_read',
      'memory_search',
      'memory_freeze',
      'memory_unfreeze',
      'memory_ttl',
      'memory_access_log',
    ]) {
      expect(names).toContain(tool);
    }

    // 简报段物化挂接位（条目在库后断言——空库渲染空串属件内拍板「空段跳过」，
    // 见下方 ingest 后断言）

    // 命令注册两件（经 ctx.channels.registerCommand——桩捕获名单）
    expect(commands).toContain('memory-export');
    expect(commands).toContain('memory-import');

    // —— 三消费腿（dispatch 直发——发射位物理腿在 Persistence 桥，assembly 域测）——
    // ① 引用记录腿先行落一行（cite 归责要唯一短 id 命中）
    const ingested = memoryService!.dao.ingest({
      ownerKey: 'global',
      kind: 'convention',
      summary: '构建走 vitest',
      content: '构建走 npm test（vitest run）',
      confidence: 0.8,
      sourceRefs: [{ sessionId: 's-mem', seq: 0 }],
    });
    expect(ingested.action).toBe('inserted');
    // 简报段物化（条目在库 = 标记 + 摘要行——06 §6 路 1 常驻；空库渲染空串
    // 属件内拍板「空段跳过」，故断言置 ingest 后）
    expect(boot.promptSections.materialize()).toContain('<!-- memory:core -->');
    expect(boot.promptSections.materialize()).toContain('构建走 vitest');
    const cited = memoryService!.dao.listVisible()[0]!;

    // ② 引用记录腿（先于提取腿发——库内单行 = 短 id 前缀唯一无歧义；同毫秒
    // 双 uuidv7 共享 8-hex 时间戳前缀会触发「歧义全部忽略」归责三态）：
    // assistant/message 携 [m:短id] → usageCount 回写
    await dispatch.emit('session/event', {
      sessionId: 's-mem',
      event: {
        type: 'assistant/message',
        seq: 2,
        ts: 2,
        data: { content: [{ type: 'text', text: `测试命令引用见 [m:${cited.id.slice(0, 8)}]` }] },
      },
    });
    expect(memoryService!.dao.get(cited.id)!.usageCount).toBe(1);

    // ③ 即时提取腿：纠正触发词 → dao 落行（纯函数提取零 LLM）
    await dispatch.emit('session/event', {
      sessionId: 's-mem',
      event: {
        type: 'user/message',
        seq: 1,
        ts: 1,
        data: { content: '不对，构建命令是 npm test，下次记住', source: 'user' },
      },
    });
    expect(memoryService!.dao.listVisible().length).toBe(2); // 纠正提取行入册

    // ④ 周期计数腿：10× turn/end（缺省阈值）→ due 含会话
    for (let i = 0; i < 10; i++) {
      await dispatch.emit('session/event', {
        sessionId: 's-mem',
        event: { type: 'turn/end', seq: 3 + i, ts: 3 + i, data: {} },
      });
    }
    expect(memoryService!.cycle!.dueSessions()).toContain('s-mem');

    await persistence.close();
  });

  it('memory 主闸（sqlite 缺席）：件零装载——服务面缺席 + 零工具注册 + 计数不变', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-gate-'));
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-gate-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-gate-home-'));
    dirs.push(dataDir, workspace, home);
    const { scope, boot } = await bootCore(dataDir, memoryFs(), { cwd: workspace, homeDir: home }); // 无 memoryDeps = sqlite 缺席
    expect(scope.tryGet('memory')).toBeUndefined(); // 诚实缺席律
    expect(boot.tools.definitions().map((d) => d.name)).not.toContain('memory_write'); // 零工具
    expect(boot.promptSections.materialize()).not.toContain('<!-- memory:core -->'); // 零简报段
  });

  // 77 轮件3（stale-proxy 潜伏位随谱同修——07 §5 批注）：memory-export
  // writableRoots 双位（命令 handler + 'memory' 服务面 runExport 同一装配闭包
  // 表达式）修前判据只查 dataDir !== null——memory 同构形（dataDir 真值 +
  // memory:true）真数据目录入可写根，/memory-export 落 <dataDir>/ 即违「零落盘
  // 单发」承诺（生产消费位仅 TUI 命令面、run 形不可达——潜伏位，随谱双条件化
  // 防未来写路接入）。
  it('memory-export 可写根 memory 形回落单工作区根（77 轮件3）：dataDir 不入可写根（命令面+runExport 双拒）；workspace 照常；对照组 memory:false dataDir 照常可写', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-mexpm-'));
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-mexpm-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-mexpm-home-'));
    dirs.push(dataDir, workspace, home);
    const persistence = Persistence.open({ dbPath: MEMORY_DB_PATH, migrations: MEMORY_MIGRATIONS });
    const notified: string[] = [];
    const { scope, commandSpecs } = await bootCore(
      dataDir,
      memoryFs(),
      { cwd: workspace, homeDir: home },
      {
        sqlite: () => persistence.store.sqlite(),
        notify: (_source, message) => notified.push(message),
        memory: true, // memory 同构诊断形（dataDir 真值 + memory 位——75 轮起在册形态）
      },
    );
    // 位①命令面：/memory-export 落 dataDir 内 → 越界拒（修前真数据目录在可写
    // 根内 → 「已导出」+ 文件落盘，两断言必红）
    const exportCmd = commandSpecs.find((c) => c.name === 'memory-export');
    expect(exportCmd).toBeDefined();
    const inDataDir = join(dataDir, 'memory-export.jsonl');
    await exportCmd!.handler({ raw: `/memory-export ${inDataDir}`, argv: [inDataDir] });
    expect(notified.at(-1)).toContain('MEMORY_EXPORT_ROOT_DENIED');
    expect(existsSync(inDataDir)).toBe(false); // dataDir 零落盘（修前文件已写必红）
    // 位②服务面：'memory' 服务面 runExport（同一表达式第二位）同拒
    const service = scope.tryGet<{ runExport: (argv: readonly string[]) => Promise<string> }>('memory');
    expect(service).toBeDefined();
    const serviceOut = await service!.runExport([join(dataDir, 'via-runExport.jsonl')]);
    expect(serviceOut).toContain('MEMORY_EXPORT_ROOT_DENIED');
    expect(existsSync(join(dataDir, 'via-runExport.jsonl'))).toBe(false);
    // 回落单根语义：memory 形回落 [workspaceRoot()]——工作区根内照常可写（命令
    // 面可用性不因诊断形归零）
    const inWorkspace = join(workspace, 'memory-export.jsonl');
    await exportCmd!.handler({ raw: `/memory-export ${inWorkspace}`, argv: [inWorkspace] });
    expect(notified.at(-1)).toContain('已导出');
    expect(existsSync(inWorkspace)).toBe(true);
    await persistence.close();
    // 对照组：memory:false（真宿主形）dataDir 照常入可写根（备份/迁移运维动词
    // 落数据目录是既有语义——修真不波及）
    const controlDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-mexpc-'));
    const controlWs = mkdtempSync(join(tmpdir(), 'berry-coreplug-mexpc-ws-'));
    dirs.push(controlDir, controlWs);
    const controlPersistence = Persistence.open({ dbPath: MEMORY_DB_PATH, migrations: MEMORY_MIGRATIONS });
    const control = await bootCore(
      controlDir,
      memoryFs(),
      { cwd: controlWs },
      {
        sqlite: () => controlPersistence.store.sqlite(),
        notify: (_source, message) => notified.push(message),
      },
    );
    const controlCmd = control.commandSpecs.find((c) => c.name === 'memory-export');
    expect(controlCmd).toBeDefined();
    const controlTarget = join(controlDir, 'memory-export.jsonl');
    await controlCmd!.handler({ raw: `/memory-export ${controlTarget}`, argv: [controlTarget] });
    expect(notified.at(-1)).toContain('已导出');
    expect(existsSync(controlTarget)).toBe(true);
    await controlPersistence.close();
  });

  // —— TUI 第四役 finding A（major）：memory 周期路 warn 走 console.error 裸文本
  // 直落 TUI 屏（与渲染共端子同 tty——光标账漂移腐蚀 durable 块）。修复 = 件内
  // warn 出口改 leveled logger（BERRY_AGENT_LOG_LEVEL 辖内）+ 通道 notify 双发
  // （transient 呈现）。主锁①：零 console.error（修前 sink 即 console.error 必红）。
  it('memory 周期路 warn 出口零 console.error（finding A）：review 拍失败 → logger 结构化行 + notify 双发', async () => {
    // apply 期建 logger 阈值盒读 env——本测辖 BERRY_AGENT_LOG_LEVEL（缺省档）
    const prevLevel = process.env.BERRY_AGENT_LOG_LEVEL;
    delete process.env.BERRY_AGENT_LOG_LEVEL;
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-warn-'));
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-warn-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-warn-home-'));
    dirs.push(dataDir, workspace, home);
    const persistence = Persistence.open({ dbPath: MEMORY_DB_PATH, migrations: MEMORY_MIGRATIONS });
    const notified: Array<[string, string]> = [];
    try {
      const { scope, dispatch } = await bootCore(
        dataDir,
        memoryFs(),
        { cwd: workspace, homeDir: home },
        {
          sqlite: () => persistence.store.sqlite(),
          // 审阅窗非空（user/message 机器源外文本行）——transcribeForReview 有料
          fetchEvents: () => [
            { type: 'user/message', seq: 0, time: 0, data: { content: '构建走 npm test', source: 'user' } },
            { type: 'turn/end', seq: 1, time: 1, data: {} },
          ],
          // complete 恒抛错族（provider 未注册等——finding 触发枚举的主形）；
          // canAfford 放行（预算不足是另路静默早退不发 warn）
          llm: () => ({
            complete: async () => {
              throw new Error('provider 未注册：dummy');
            },
            canAfford: () => true,
          }),
          notify: (source, message) => notified.push([source, message]),
        },
      );
      // 喂足阈值事件（10× turn/end 缺省阈值 → due 在册——run settle 拍点的替身直触形）
      for (let i = 0; i < 10; i++) {
        await dispatch.emit('session/event', {
          sessionId: 's-warn',
          event: { type: 'turn/end', seq: 2 + i, ts: 2 + i, data: {} },
        });
      }
      const memoryService = scope.tryGet<{ dao: MemoryDao; cycle: MemoryCycle }>('memory')!;
      // 观察面双 spy：console.error（主锁——修前 sink 必红）+ stderr 写出（logger 腿收窄）。
      // mockRestore 清 mock.calls——先取影再还原，断言落在取影上
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      let stderrText = '';
      const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
        stderrText += String(chunk);
        return true;
      });
      let fireOutcome: string | undefined;
      let errorCalls = 0; // try 内取影（初始化防 TS2454——异常路径未赋值用）
      try {
        const result = await memoryService.cycle.fire('s-warn');
        fireOutcome = result.outcome;
        errorCalls = errorSpy.mock.calls.length;
      } finally {
        errorSpy.mockRestore();
        writeSpy.mockRestore();
      }
      // 主锁①：零 console.error（裸文本直落 TUI 屏的写出路根除）
      expect(errorCalls).toBe(0);
      // review 拍失败如实达岸（complete 抛错 → skipped-error；fire 永不抛）
      expect(fireOutcome).toBe('reviewed');
      expect(stderrText).toContain('review 拍失败');
      // logger 腿：结构化 JSON warn 行（module=core:memory——leveled 可辖）
      expect(stderrText).toContain('"level":"warn"');
      expect(stderrText).toContain('"module":"core:memory"');
      // notify 腿（transient 呈现）：归因 'memory' 的同文投递
      expect(notified.some(([source, message]) => source === 'memory' && message.includes('review 拍失败'))).toBe(true);
      await persistence.close();
    } finally {
      if (prevLevel === undefined) delete process.env.BERRY_AGENT_LOG_LEVEL;
      else process.env.BERRY_AGENT_LOG_LEVEL = prevLevel;
    }
  });

  // 主锁②（辖内律）：BERRY_AGENT_LOG_LEVEL=silent 辖 logger 腿全静默（修复前
  // console.error 绕过 silent 直落屏——finding 的第二诉求面）；notify 腿是
  // 呈现面非日志面，不随日志级静默。
  it('memory warn 出口 silent 辖内（finding A）：logger 腿零 stderr 写出 + notify 腿照常呈现', async () => {
    const prevLevel = process.env.BERRY_AGENT_LOG_LEVEL;
    process.env.BERRY_AGENT_LOG_LEVEL = 'silent';
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-warn-s-'));
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-warn-s-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-warn-s-home-'));
    dirs.push(dataDir, workspace, home);
    const persistence = Persistence.open({ dbPath: MEMORY_DB_PATH, migrations: MEMORY_MIGRATIONS });
    const notified: Array<[string, string]> = [];
    try {
      const { scope } = await bootCore(
        dataDir,
        memoryFs(),
        { cwd: workspace, homeDir: home },
        {
          sqlite: () => persistence.store.sqlite(),
          fetchEvents: () => [
            { type: 'user/message', seq: 0, time: 0, data: { content: '构建走 npm test', source: 'user' } },
          ],
          llm: () => ({
            complete: async () => {
              throw new Error('provider 未注册：dummy');
            },
            canAfford: () => true,
          }),
          notify: (source, message) => notified.push([source, message]),
        },
      );
      const memoryService = scope.tryGet<{ dao: MemoryDao; cycle: MemoryCycle }>('memory')!;
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      let stderrText = '';
      const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
        stderrText += String(chunk);
        return true;
      });
      let errorCalls = 0; // try 内取影（初始化防 TS2454——异常路径未赋值用）
      try {
        await memoryService.cycle.fire('s-warn-s');
        errorCalls = errorSpy.mock.calls.length; // mockRestore 前取影
      } finally {
        errorSpy.mockRestore();
        writeSpy.mockRestore();
      }
      expect(errorCalls).toBe(0); // 主锁同律（silent 下更不容裸写）
      expect(stderrText).not.toContain('review 拍失败'); // logger 腿静默
      expect(stderrText).not.toContain('"module":"core:memory"'); // 结构化行也零写出
      // notify 腿照常（transient 呈现不随日志级消音——呈现面与日志面分立）
      expect(notified.some(([source, message]) => source === 'memory' && message.includes('review 拍失败'))).toBe(true);
      await persistence.close();
    } finally {
      if (prevLevel === undefined) delete process.env.BERRY_AGENT_LOG_LEVEL;
      else process.env.BERRY_AGENT_LOG_LEVEL = prevLevel;
    }
  });

  /* ---------------- F1 console.error sink 收编（第四役挂账① 扫尾） ----------------
   * 五件八处活 sink（scheduler/goal×3/checkpoint/obs/issue）全迁 fx5 先例形
   * （core:memory/subagent 同律）：leveled logger（BERRY_AGENT_LOG_LEVEL 辖内
   * ——缺省 info 下 warn 可见）+ 通道 notify 双发（transient 呈现；缺席纯
   * logger）。主锁一律 = 触发窗内零 console.error（修前 sink 即 console.error
   * 必红）+ stderr 结构化 JSON 行 + notify 归因同文投递。 */

  it('obs warn 出口零 console.error（F1 收编）：坏条告警降级 → logger 结构化行 + notify 双发', async () => {
    const prevLevel = process.env.BERRY_AGENT_LOG_LEVEL;
    delete process.env.BERRY_AGENT_LOG_LEVEL;
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-f1-obs-'));
    dirs.push(dataDir);
    const events: ObsEventsFace = { queryEvents: () => ({ events: [], nextCursor: null }) };
    const notified: Array<[string, string]> = [];
    try {
      // 坏形告警条（kind 非 token_spend_hourly）→ apply 期 normalizeObsAlerts
      // warn 跳过（03 §10.8 坏规则降级律）——修前该 warn 即 console.error 直写
      const { errorCalls, stderrText } = await observeNoConsoleError(() =>
        bootCore(
          dataDir,
          memoryFs({
            [join(dataDir, 'enabled.yaml')]:
              'plugins:\n  - id: core:obs\n    config:\n      alerts:\n        - kind: bad_kind\n          thresholdTokens: -1\n',
          }),
          {},
          { obsEvents: events, notify: (source, message) => notified.push([source, message]) },
        ),
      );
      expect(errorCalls).toBe(0); // 主锁：零 console.error（修前 sink 必红）
      expect(stderrText).toContain('config.alerts[0] 格式异常，已跳过'); // 达岸核验（红因核验）
      expect(stderrText).toContain('"level":"warn"'); // logger 腿：结构化 JSON 行
      expect(stderrText).toContain('"module":"core:obs"');
      // notify 腿（transient 呈现）：归因 'obs' 的同文投递
      expect(notified.some(([source, message]) => source === 'obs' && message.includes('格式异常，已跳过'))).toBe(true);
    } finally {
      if (prevLevel === undefined) delete process.env.BERRY_AGENT_LOG_LEVEL;
      else process.env.BERRY_AGENT_LOG_LEVEL = prevLevel;
    }
  });

  it('goal warn 出口 + 广播唤醒直写零 console.error（F1 收编）：停靠 warn → 唤醒提交失败/超帽收口 → logger 行 + notify 双发', async () => {
    const prevLevel = process.env.BERRY_AGENT_LOG_LEVEL;
    delete process.env.BERRY_AGENT_LOG_LEVEL;
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-f1-goal-'));
    dirs.push(dataDir);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, GOAL_MIGRATION, GOAL_APPROVAL_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const session = new SessionLog({ sessionId: 's-f1-goal' });
    const goalSession: GoalSessionFace = {
      events: (sid) => (sid === 's-f1-goal' ? session.events() : []),
      length: (sid) => (sid === 's-f1-goal' ? session.events().length : 0),
      appendPaused: (sid) => {
        if (sid === 's-f1-goal') session.append('session/paused', { reason: 'budget' });
      },
    };
    // 可控假 stack：submitMode 'undefined' = submitText 返 undefined（无驱动在册
    // 形——广播唤醒直写①触达）；'refused' = 返 wake-refused 回执（三帽兜底——
    // 广播唤醒直写②触达）
    let affordOk = true;
    let submitMode: 'undefined' | 'refused' = 'undefined';
    const submits: { sessionId: string; source?: string }[] = [];
    const fakeConversationStack = {
      llm: { canAfford: (_tier: string) => affordOk },
      submitText: (sessionId: string, _text: string, opts?: { source?: string }) => {
        submits.push({ sessionId, source: opts?.source });
        if (submitMode === 'undefined') {
          // sweep12 L3 自愈形适配：undefined 分支现已重落停靠登记（广播复挂）——
          // 电平仍真会在下轮再触发唤醒形成第二笔 submit，本例 until(==1/==2) 的
          // 精确笔数锁必被击穿。首笔同步落闸锁单笔观测面（自愈收敛行为 goal6
          // 专例锁），后续再停靠/拒收腿不受扰
          affordOk = false;
          return undefined;
        }
        return Promise.resolve({ status: 'wake-refused' });
      },
    } as unknown as ConversationStack;
    const broadcast = createBudgetBroadcast({ canAfford: () => affordOk, pollMs: 5 });
    const notified: Array<[string, string]> = [];
    let svc: GoalService | undefined;
    try {
      const { scope } = await bootCore(
        dataDir,
        memoryFs(),
        {},
        {
          sqlite: () => persistence.store.sqlite(),
          goalSession,
          budgetBroadcast: broadcast,
          conversationStack: fakeConversationStack,
          goalServiceSink: (service) => {
            svc = service;
          },
          notify: (source, message) => notified.push([source, message]),
        },
      );
      const face = scope.tryGet<GoalFace>('goal')!;
      const row = await svc!.activate({ sessionId: 's-f1-goal', objective: 'F1 收编停靠目标', schedule: 'every:60s' });

      // 触发窗（双 spy 包裹）：停靠 warn（sink 位 ×2）→ 唤醒 submit 无驱动
      // （直写①）→ 再停靠 → 唤醒 wake-refused 收口（直写②）——修前四笔
      // console.error 全在窗内
      const { errorCalls, stderrText } = await observeNoConsoleError(async () => {
        affordOk = false;
        if (!(await face.parkIfBudgetExhausted(row.id))) throw new Error('停靠未落地');
        affordOk = true;
        await until(() => submits.length === 1); // 广播唤醒 → submitText undefined → 直写①
        affordOk = false;
        if (!(await face.parkIfBudgetExhausted(row.id))) throw new Error('再停靠未落地');
        submitMode = 'refused';
        affordOk = true;
        await until(() => submits.length === 2);
        await new Promise((resolve) => void setTimeout(resolve, 20)); // refused 收口微任务窗
      });
      expect(submits).toHaveLength(2); // 两段唤醒真实达岸（红因核验）
      expect(errorCalls).toBe(0); // 主锁：零 console.error（修前 4 笔必红）
      expect(stderrText).toContain('"module":"core:goal"'); // logger 腿（leveled 可辖）
      expect(stderrText).toContain('预算停靠'); // warn sink 位（停靠三动作尾 warn ×2）
      expect(stderrText).toContain('自动唤醒提交失败'); // 直写①
      expect(stderrText).toContain('连续后台唤醒达上限'); // 直写②
      // notify 腿：归因 'goal' 的三文各自投递
      expect(notified.some(([source, message]) => source === 'goal' && message.includes('预算停靠'))).toBe(true);
      expect(notified.some(([source, message]) => source === 'goal' && message.includes('自动唤醒提交失败'))).toBe(
        true,
      );
      expect(notified.some(([source, message]) => source === 'goal' && message.includes('连续后台唤醒达上限'))).toBe(
        true,
      );
    } finally {
      broadcast.dispose();
      await persistence.close();
      if (prevLevel === undefined) delete process.env.BERRY_AGENT_LOG_LEVEL;
      else process.env.BERRY_AGENT_LOG_LEVEL = prevLevel;
    }
  });

  it('goal 唤醒链拒绝面（第六役转交 cross-cutting#2）：run 拒绝不逃逸 unhandledRejection——派生链尾 warn 出口接住', async () => {
    // 修前红源：wakeGoalFromPark 的 void run.then(...) 派生 promise 无拒绝面
    // ——栈内 catch 只兜原 run promise，.then 派生 rejection 无人接 →
    // unhandledRejection → 崩溃编舞 exit(1) 杀整个 daemon（在飞会话连坐；
    // 坏词形 launch 同步抛转 Promise.reject 等每次预算唤醒都崩）
    const prevLevel = process.env.BERRY_AGENT_LOG_LEVEL;
    delete process.env.BERRY_AGENT_LOG_LEVEL;
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-wake-reject-'));
    dirs.push(dataDir);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, GOAL_MIGRATION, GOAL_APPROVAL_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const session = new SessionLog({ sessionId: 's-wake-reject' });
    const goalSession: GoalSessionFace = {
      events: (sid) => (sid === 's-wake-reject' ? session.events() : []),
      length: (sid) => (sid === 's-wake-reject' ? session.events().length : 0),
      appendPaused: (sid) => {
        if (sid === 's-wake-reject') session.append('session/paused', { reason: 'budget' });
      },
    };
    // 假 stack：submitText 返 rejected promise（run 拒绝形——launch 同步抛折
    // Promise.reject / 异步错 re-throw / busy 腿在飞 run 可拒三源同面）
    let affordOk = true;
    const submits: { sessionId: string; source?: string }[] = [];
    const fakeConversationStack = {
      llm: { canAfford: (_tier: string) => affordOk },
      submitText: (sessionId: string, _text: string, opts?: { source?: string }) => {
        submits.push({ sessionId, source: opts?.source });
        return Promise.reject(new Error('唤醒轮炸了（run 拒绝形）'));
      },
    } as unknown as ConversationStack;
    const broadcast = createBudgetBroadcast({ canAfford: () => affordOk, pollMs: 5 });
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    let svc: GoalService | undefined;
    try {
      const { scope } = await bootCore(
        dataDir,
        memoryFs(),
        {},
        {
          sqlite: () => persistence.store.sqlite(),
          goalSession,
          budgetBroadcast: broadcast,
          conversationStack: fakeConversationStack,
          goalServiceSink: (service) => {
            svc = service;
          },
        },
      );
      const face = scope.tryGet<GoalFace>('goal')!;
      const row = await svc!.activate({
        sessionId: 's-wake-reject',
        objective: '唤醒拒绝面目标',
        schedule: 'every:60s',
      });
      affordOk = false;
      if (!(await face.parkIfBudgetExhausted(row.id))) throw new Error('停靠未落地');
      affordOk = true;
      await until(() => submits.length === 1); // 广播唤醒 → submitText 返 rejected run
      // 派生链微任务窗（reject 传播 + unhandledRejection 判定窗）
      await new Promise((resolve) => void setTimeout(resolve, 25));
      expect(submits).toHaveLength(1); // 唤醒真实达岸（红因核验）
      expect(unhandled).toHaveLength(0); // 主锁：零 unhandledRejection（修前必红）
    } finally {
      process.removeListener('unhandledRejection', onUnhandled); // 先解绑防污染其它例
      broadcast.dispose();
      await persistence.close();
      if (prevLevel === undefined) delete process.env.BERRY_AGENT_LOG_LEVEL;
      else process.env.BERRY_AGENT_LOG_LEVEL = prevLevel;
    }
  });

  it('scheduler warn 出口零 console.error（F1 收编）：cron 对账坏形行跳过 → logger 行 + notify 双发', async () => {
    const prevLevel = process.env.BERRY_AGENT_LOG_LEVEL;
    delete process.env.BERRY_AGENT_LOG_LEVEL;
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-f1-sched-'));
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-f1-sched-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-f1-sched-home-'));
    dirs.push(dataDir, workspace, home);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const db = persistence.store.sqlite();
    // 预置启用行：every:90s 非 60 整除秒——cron 不可表达形（scheduleToCron 抛
    // SCHEDULER_CRON_UNSUPPORTED，先于授权/exec——对账 catch warn 即 sink 触达）
    db.prepare(
      `INSERT INTO jobs (name, prompt, cwd, schedule, enabled, builtin, created_at, updated_at, next_fire_at)
       VALUES ('seed-f1-cron', '巡检', NULL, '{"kind":"every","seconds":90}', 1, 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', NULL)`,
    ).run();
    const cronCalls: { args: string[]; input?: string }[] = [];
    const exec = (args: string[], input?: string) => {
      cronCalls.push({ args, input });
      return { stdout: '', stderr: '', code: 0 };
    };
    const notified: Array<[string, string]> = [];
    try {
      const { errorCalls, stderrText } = await observeNoConsoleError(() =>
        bootCore(
          dataDir,
          memoryFs(),
          { cwd: workspace, homeDir: home },
          {
            sqlite: () => db,
            schedulerCronEnabled: true,
            schedulerCronExec: exec,
            notify: (source, message) => notified.push([source, message]),
          },
        ),
      );
      expect(cronCalls).toHaveLength(0); // 可表达性判先于 exec——零 OS 面触碰（触达位核验）
      expect(errorCalls).toBe(0); // 主锁：零 console.error（修前 sink 必红）
      expect(stderrText).toContain('cron 核对跳过'); // 达岸核验（红因核验）
      expect(stderrText).toContain('"level":"warn"'); // logger 腿：结构化 JSON 行
      expect(stderrText).toContain('"module":"core:scheduler"');
      // notify 腿：归因 'scheduler' 的同文投递
      expect(notified.some(([source, message]) => source === 'scheduler' && message.includes('cron 核对跳过'))).toBe(
        true,
      );
    } finally {
      await persistence.close();
      if (prevLevel === undefined) delete process.env.BERRY_AGENT_LOG_LEVEL;
      else process.env.BERRY_AGENT_LOG_LEVEL = prevLevel;
    }
  });

  it('checkpoint warn 出口零 console.error（F1 收编）：无工作区锚放行 warn → logger 行 + notify 双发', async () => {
    const prevLevel = process.env.BERRY_AGENT_LOG_LEVEL;
    delete process.env.BERRY_AGENT_LOG_LEVEL;
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-f1-cp-'));
    dirs.push(dataDir);
    // 语境面：空工作区锚（gate 判据 3 配置缺口形）——write 效果过 gate 即 warn
    // 放行（不拍快照不拦执行）
    const checkpointSession: SessionContextFace = {
      contextOf: (sid) => (sid === 's-f1-cp' ? { lastClosedBoundary: 3, workspaceRoot: '' } : undefined),
    };
    const checkpointFork: RewindForkFace = {
      fork: async () => ({ status: 'forked', sessionId: 'fork-f1' }),
    };
    const notified: Array<[string, string]> = [];
    try {
      const { dispatch } = await bootCore(
        dataDir,
        memoryFs(),
        {},
        {
          checkpointSession,
          checkpointFork,
          notify: (source, message) => notified.push([source, message]),
        },
      );
      const { errorCalls, stderrText } = await observeNoConsoleError(async () => {
        await dispatch.waterfall<GateInput>('tools_pre_execute', {
          tool: { name: 'probe', effect: 'write' } as GateInput['tool'],
          args: {},
          toolCallId: 'c-f1-cp',
          mutated: false,
          sessionId: 's-f1-cp',
        });
      });
      expect(errorCalls).toBe(0); // 主锁：零 console.error（修前 sink 必红）
      expect(stderrText).toContain('无工作区锚'); // 达岸核验（红因核验）
      expect(stderrText).toContain('"level":"warn"'); // logger 腿：结构化 JSON 行
      expect(stderrText).toContain('"module":"core:checkpoint"');
      // notify 腿：归因 'checkpoint' 的同文投递
      expect(notified.some(([source, message]) => source === 'checkpoint' && message.includes('无工作区锚'))).toBe(
        true,
      );
    } finally {
      if (prevLevel === undefined) delete process.env.BERRY_AGENT_LOG_LEVEL;
      else process.env.BERRY_AGENT_LOG_LEVEL = prevLevel;
    }
  });

  it('issue warn 出口零 console.error（F1 收编）：双 boot 轮询行重复登记 warn → logger 行 + notify 双发', async () => {
    const prevLevel = process.env.BERRY_AGENT_LOG_LEVEL;
    delete process.env.BERRY_AGENT_LOG_LEVEL;
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-f1-issue-'));
    dirs.push(dataDir);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const session: IssueSessionFace = {
      startHeadless: async () => ({
        sessionId: 's-f1-issue',
        outcome: Promise.resolve({ status: 'completed', messagesUsed: 1, summary: 'ok' }),
      }),
    };
    const state: IssueStoreStateFace = {
      getStoreState: () => undefined,
      setStoreState: () => undefined,
      deleteStoreState: () => false,
    };
    const budget: IssueBudgetFace = { canAffordIssue: () => ({ ok: true }) };
    const issueYaml = 'plugins:\n  - id: core:issue\n    config:\n      repos:\n        - owner/repo\n';
    const fs = memoryFs({ [join(dataDir, 'enabled.yaml')]: issueYaml });
    const baseDeps = {
      sqlite: () => persistence.store.sqlite(),
      issueGithubToken: 'gh-token',
      issueState: state,
      issueBudget: budget,
      issueSession: session,
    };
    const notified: Array<[string, string]> = [];
    try {
      await bootCore(dataDir, fs, {}, baseDeps); // 首 boot——轮询行落册（spy 窗外）
      // 再 boot（同库）——issue 件 start() 撞 SCHEDULER_NAME_EXISTS 重复登记
      // → 幂等 warn（不炸装配）——修前该 warn 即 console.error 直写
      const { errorCalls, stderrText } = await observeNoConsoleError(() =>
        bootCore(dataDir, fs, {}, { ...baseDeps, notify: (source, message) => notified.push([source, message]) }),
      );
      expect(errorCalls).toBe(0); // 主锁：零 console.error（修前 sink 必红）
      expect(stderrText).toContain('轮询行登记失败'); // 达岸核验（红因核验）
      expect(stderrText).toContain('"level":"warn"'); // logger 腿：结构化 JSON 行
      expect(stderrText).toContain('"module":"core:issue"');
      // notify 腿：归因 'issue' 的同文投递
      expect(notified.some(([source, message]) => source === 'issue' && message.includes('轮询行登记失败'))).toBe(true);
    } finally {
      await persistence.close();
      if (prevLevel === undefined) delete process.env.BERRY_AGENT_LOG_LEVEL;
      else process.env.BERRY_AGENT_LOG_LEVEL = prevLevel;
    }
  });

  it('memory 两注入腿全环（批 19 销账笔）：context_transform 瀑布 → 差分懒立基线 → 变更拍绑会话落账 + 注入序 diff 先 recall 后 + 幂等零追写', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-inj-'));
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-inj-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-inj-home-'));
    dirs.push(dataDir, workspace, home);
    const persistence = Persistence.open({ dbPath: MEMORY_DB_PATH, migrations: MEMORY_MIGRATIONS });
    // 会话附件：真 SessionLog 纯内存形（appendEventFor 过闸后的 durable 落点）
    const log = new SessionLog({ sessionId: 's-inj' });
    const { scope, dispatch, warnings, boot } = await bootCore(
      dataDir,
      memoryFs(),
      { cwd: workspace, homeDir: home },
      {
        sqlite: () => persistence.store.sqlite(),
        // durable 读脸：recall query 尾扫形——尾条为 source='length-continuation' 自动续写引导时
        // 须跳过它、继续命中前一条真用户消息 'npm test'（04 §2 L86 ④ 2026-12-14 批）
        fetchEvents: (sid) =>
          sid === 's-inj'
            ? [
                { type: 'user/message', seq: 0, time: 0, data: { content: 'npm test', source: 'user' } },
                {
                  type: 'user/message',
                  seq: 1,
                  time: 1,
                  data: { content: '[自动续写] 请紧接截断处继续', source: 'length-continuation' },
                },
              ]
            : [],
        llm: () => ({ complete: async () => ({ message: { content: '' } }), canAfford: () => false }),
        sessionsFace: sessionsFaceFor((sid) => (sid === 's-inj' ? { session: log } : undefined)),
      },
    );
    const dao = scope.tryGet<{ dao: MemoryDao }>('memory')!.dao;
    // 库内一行（recall 命中源——FTS ASCII 词稳命中）
    dao.ingest({
      ownerKey: 'global',
      kind: 'fact',
      summary: 'build runs npm test vitest',
      content: 'build runs npm test (vitest run)',
      confidence: 0.8,
      sourceRefs: [{ sessionId: 's-inj', seq: 0 }],
    });

    // 拍 1：懒立基线——差分恒零（零落账 + 零 diff 注入）；recall 按需注入在
    const out1 = await dispatch.waterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, {
      sessionId: 's-inj',
      messages: [],
    });
    expect(out1.messages).toHaveLength(1); // 仅 recall 注入
    expect(out1.messages[0]).toMatchObject({ role: 'user' });
    expect(out1.messages[0]!.content).toContain('以下来自历史记忆'); // 防注入框架句
    expect(log.events().filter((e) => e.type === 'memory/diff')).toHaveLength(0);

    // 变更库：新行入册 → 相对基线差分非零
    dao.ingest({
      ownerKey: 'global',
      kind: 'insight',
      summary: 'diff lane probe row',
      content: 'diff lane probe row',
      confidence: 0.7,
      sourceRefs: [{ sessionId: 's-inj', seq: 1 }],
    });

    // 拍 2：差分落账（绑会话发射位经 sessions 服务面过闸）+ 注入两条（06 §6「注入面」条注入序）
    const out2 = await dispatch.waterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, {
      sessionId: 's-inj',
      messages: [],
    });
    expect(out2.messages).toHaveLength(2);
    expect(out2.messages[0]!.content).toContain('记忆简报自本会话基线以来的变化'); // DIFF_FRAME（diff 先）
    expect(out2.messages[1]!.content).toContain('以下来自历史记忆'); // recall 后
    const diffEvents = log.events().filter((e) => e.type === 'memory/diff');
    expect(diffEvents).toHaveLength(1);
    const payload = diffEvents[0]!.data as {
      entries?: { op?: string; summary?: string }[];
      fingerprint?: string;
      source?: string;
    };
    expect(payload.entries).toHaveLength(1); // 基线后单行 = 单 '+' 条目
    expect(payload.entries![0]).toMatchObject({ op: '+', summary: 'diff lane probe row' });
    expect(typeof payload.fingerprint).toBe('string'); // 重启自愈判据位在场
    // —— 归因键真实消费位锁（CL-E rig 改造批——03 §4.5 归因闸 ag 批 cs-D2）：
    // rig 与生产装载同构（受局面注入 bootPlugins options.sessions → 装载序
    // fork 级 bindSessionsForPlugin 绑定面）后，memory/diff 落账 data 必携
    // source 归因键（宿主单方拼装 caller——落账不匿名；共享根 provide 旧形
    // 无 caller，本断言对旧形必红）。同源断言律：期望值不手拼全串——行 id
    // 取本 boot 激活报告真值（装载器记账的 core:<件名> 组合真身），前缀按
    // sessions-face stampSourceKey 的 `plugin:${行id}` 组合形与行 id 组合对拍
    const memoryRowId = boot.report.activated.map((a) => a.id).find((id) => id.endsWith(':memory'));
    expect(memoryRowId).toBeDefined(); // 选择器命中（件改名时此处先响亮失败）
    expect(payload.source).toBe(`plugin:${memoryRowId}`);

    // 拍 3（库无变更）：mirror 已锁步——幂等零追写（注入仍渲染，落账不重复）
    const out3 = await dispatch.waterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, {
      sessionId: 's-inj',
      messages: [],
    });
    expect(out3.messages).toHaveLength(2);
    expect(log.events().filter((e) => e.type === 'memory/diff')).toHaveLength(1);

    // 两腿零失败（warn 面无 '[memory]' 止步行）
    expect(warnings.filter((w) => w.includes('[memory]'))).toHaveLength(0);
    await persistence.close();
  });

  it('recall query 块数组腿（挖掘 15 轮 CLIP-SEAM-1——修前红：粘图消息检索静默缺席）：text 块拼接入检、image-ref 块不入', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-imgq-'));
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-imgq-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-imgq-home-'));
    dirs.push(dataDir, workspace, home);
    const persistence = Persistence.open({ dbPath: MEMORY_DB_PATH, migrations: MEMORY_MIGRATIONS });
    const log = new SessionLog({ sessionId: 's-imgq' });
    const { scope, dispatch } = await bootCore(
      dataDir,
      memoryFs(),
      { cwd: workspace, homeDir: home },
      {
        sqlite: () => persistence.store.sqlite(),
        // durable 读脸：最后一条 user/message 为块数组形（粘图消息——text
        // 块 = 查询词 + image-ref 块 = 图）；06 §6「当轮最后一条 user 消息
        // 为 query」不排除带图消息——text 半边即查询语义
        fetchEvents: (sid) =>
          sid === 's-imgq'
            ? [
                {
                  type: 'user/message',
                  seq: 0,
                  time: 0,
                  data: {
                    content: [
                      { type: 'text', text: 'npm test' },
                      { type: 'image-ref', ref: `sha256:${'0'.repeat(64)}`, mimeType: 'image/png' },
                    ],
                  },
                },
              ]
            : [],
        llm: () => ({ complete: async () => ({ message: { content: '' } }), canAfford: () => false }),
        sessionsFace: sessionsFaceFor((sid) => (sid === 's-imgq' ? { session: log } : undefined)),
      },
    );
    const dao = scope.tryGet<{ dao: MemoryDao }>('memory')!.dao;
    dao.ingest({
      ownerKey: 'global',
      kind: 'fact',
      summary: 'build runs npm test vitest',
      content: 'build runs npm test (vitest run)',
      confidence: 0.8,
      sourceRefs: [{ sessionId: 's-imgq', seq: 0 }],
    });
    const out = await dispatch.waterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, {
      sessionId: 's-imgq',
      messages: [],
    });
    // 修前红：块数组形 → query null → 零注入（messages 空）；修后 text 块
    // 拼接入检 → recall 注入在场（带图消息与同文纯文本消息行为对齐）
    expect(out.messages).toHaveLength(1);
    expect(out.messages[0]!.content).toContain('以下来自历史记忆');
    await persistence.close();
  });

  it('用户主权零干涉反向测试（P2 收口批）：两腿在场尽力注入——种子用户消息 byte-identical + durable 用户输入零篡改', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-sov-'));
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-sov-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-sov-home-'));
    dirs.push(dataDir, workspace, home);
    const persistence = Persistence.open({ dbPath: MEMORY_DB_PATH, migrations: MEMORY_MIGRATIONS });
    // durable 侧真 SessionLog：宿主位预置一条用户输入（注入腿只读不写的受护对象）
    const log = new SessionLog({ sessionId: 's-sov' });
    log.append('user/message', { content: '用户原话一字不改' });
    const durableBefore = JSON.stringify(log.events());
    const { scope, dispatch } = await bootCore(
      dataDir,
      memoryFs(),
      { cwd: workspace, homeDir: home },
      {
        sqlite: () => persistence.store.sqlite(),
        // durable 读脸：尾扫面供 recall query（与真实装配同形）
        fetchEvents: (sid) =>
          sid === 's-sov' ? [{ type: 'user/message', seq: 0, time: 0, data: { content: 'npm test' } }] : [],
        llm: () => ({ complete: async () => ({ message: { content: '' } }), canAfford: () => false }),
        sessionsFace: sessionsFaceFor((sid) => (sid === 's-sov' ? { session: log } : undefined)),
      },
    );
    const dao = scope.tryGet<{ dao: MemoryDao }>('memory')!.dao;
    dao.ingest({
      ownerKey: 'global',
      kind: 'fact',
      summary: 'build runs npm test vitest',
      content: 'build runs npm test (vitest run)',
      confidence: 0.8,
      sourceRefs: [{ sessionId: 's-sov', seq: 0 }],
    });

    // 尽力注入形态：种子用户消息在批内 + recall 命中注入追加批尾（显式 UserMessage 注解锁 role 字面量）
    const seed: UserMessage = { role: 'user', content: 'npm test', timestamp: 1 };
    const out = await dispatch.waterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, {
      sessionId: 's-sov',
      messages: [seed],
    });
    // ① 注入确实发生（recall 追加在批尾——「尽力注入」前提成立，反向断言才有载荷）
    expect(out.messages).toHaveLength(2);
    expect(out.messages[1]!.content).toContain('以下来自历史记忆');
    // ② 种子用户消息原条目零触碰（对象同一 + 字段不变——注入只追加不改写既有条目）
    expect(out.messages[0]).toBe(seed);
    expect(out.messages[0]).toMatchObject({ role: 'user', content: 'npm test' });
    // ③ durable 用户输入零篡改：事件序列字节不变（无新词、无改写——瞬态纪律的件级反向锁）
    expect(JSON.stringify(log.events())).toBe(durableBefore);
    expect(log.events()).toHaveLength(1);
    expect((log.events()[0]!.data as { content: string }).content).toBe('用户原话一字不改');
    await persistence.close();
  });

  it('memory 差分降级两形（批 19 销账笔）：sessions 服务缺席 = 只渲染不落账（mirror 不锁步）；无活体驱动拍 = 落账降级 warn + 恢复拍自续', async () => {
    // 件内 warn 走 leveled logger（finding A 修复）——拍 2 断言依赖 warn 可见
    // 档：辖 BERRY_AGENT_LOG_LEVEL 定缺省（apply 期建盒读 env，全测程辖内）
    const prevLevel = process.env.BERRY_AGENT_LOG_LEVEL;
    delete process.env.BERRY_AGENT_LOG_LEVEL;
    try {
      const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-deg-'));
      const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-deg-ws-'));
      const home = mkdtempSync(join(tmpdir(), 'berry-coreplug-deg-home-'));
      dirs.push(dataDir, workspace, home);
      const persistence = Persistence.open({ dbPath: MEMORY_DB_PATH, migrations: MEMORY_MIGRATIONS });
      const { scope, dispatch } = await bootCore(
        dataDir,
        memoryFs(),
        { cwd: workspace, homeDir: home },
        {
          sqlite: () => persistence.store.sqlite(),
          fetchEvents: () => [],
          llm: () => ({ complete: async () => ({ message: { content: '' } }), canAfford: () => false }),
          // sessions 服务缺席（assembly 不 provide 形）——差分只渲染不落账
        },
      );
      const dao = scope.tryGet<{ dao: MemoryDao }>('memory')!.dao;
      dao.ingest({
        ownerKey: 'global',
        kind: 'fact',
        summary: 'baseline row',
        content: 'baseline row',
        confidence: 0.8,
        sourceRefs: [],
      });
      // 拍 1 懒立基线 + 变更库
      await dispatch.waterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, { sessionId: 's-deg', messages: [] });
      dao.ingest({
        ownerKey: 'global',
        kind: 'fact',
        summary: 'second row',
        content: 'second row',
        confidence: 0.7,
        sourceRefs: [],
      });
      // 拍 2：appendEvent seam 缺席——commit 返回 false 不锁步；注入随 mirror 旧值（零差分视角）缺席
      const out2 = await dispatch.waterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, {
        sessionId: 's-deg',
        messages: [],
      });
      expect(out2.messages).toHaveLength(0); // recall 零命中 + diff 降级（mirror 未锁步回零）= 零注入
      await persistence.close();

      // —— 无活体驱动拍（sessions 在场但 driverOf 缺席）——
      const persistence2 = Persistence.open({ dbPath: MEMORY_DB_PATH, migrations: MEMORY_MIGRATIONS });
      const log2 = new SessionLog({ sessionId: 's-deg2' });
      const { scope: scope2, dispatch: dispatch2 } = await bootCore(
        dataDir,
        memoryFs(),
        { cwd: workspace, homeDir: home },
        {
          sqlite: () => persistence2.store.sqlite(),
          fetchEvents: () => [],
          llm: () => ({ complete: async () => ({ message: { content: '' } }), canAfford: () => false }),
          // 会话表热切换形：拍 2 前「无活体驱动」、拍 3 前恢复在场
          sessionsFace: sessionsFaceFor((sid) =>
            sid === 's-deg2' && driverTable.has(sid) ? { session: log2 } : undefined,
          ),
        },
      );
      const driverTable = new Map<string, true>();
      const dao2 = scope2.tryGet<{ dao: MemoryDao }>('memory')!.dao;
      dao2.ingest({
        ownerKey: 'global',
        kind: 'fact',
        summary: 'baseline row 2',
        content: 'baseline row 2',
        confidence: 0.8,
        sourceRefs: [],
      });
      // 拍 1 懒立基线（sessions 无该会话——零差分拍不触发射位）+ 变更库
      await dispatch2.waterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, { sessionId: 's-deg2', messages: [] });
      dao2.ingest({
        ownerKey: 'global',
        kind: 'fact',
        summary: 'late row',
        content: 'late row',
        confidence: 0.7,
        sourceRefs: [],
      });
      // 拍 2：差分非零但 appendEventFor undefined（无活体驱动）→ commit 降级 warn、mirror 不锁步
      // （件内 warn 走 leveled logger——finding A 修复后断言面翻档：stderr 写出
      //   spy 收窄结构化 JSON 行「降级不静默」；本测 bootCore 无 notify 位 = 纯 logger 形）
      let stderrText = '';
      const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
        stderrText += String(chunk);
        return true;
      });
      const outLate = await dispatch2.waterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, {
        sessionId: 's-deg2',
        messages: [],
      });
      stderrSpy.mockRestore();
      expect(outLate.messages).toHaveLength(0); // 降级拍零注入（mirror 未锁步）
      expect(log2.events().filter((e) => e.type === 'memory/diff')).toHaveLength(0);
      expect(stderrText).toContain('差分落账'); // 降级 warn 不静默（logger JSON 行）
      expect(stderrText).toContain('"module":"core:memory"'); // 结构化行（leveled 可辖）
      // 拍 3：会话恢复在场——差分仍非零（不锁步语义），落账自续 + 注入在场
      driverTable.set('s-deg2', true);
      const out3 = await dispatch2.waterfall<ContextTransformInput>(CONTEXT_TRANSFORM_EVENT, {
        sessionId: 's-deg2',
        messages: [],
      });
      expect(out3.messages).toHaveLength(1); // diff 注入补上（recall 零命中）
      expect(out3.messages[0]!.content).toContain('记忆简报自本会话基线以来的变化');
      expect(log2.events().filter((e) => e.type === 'memory/diff')).toHaveLength(1);
      await persistence2.close();
    } finally {
      if (prevLevel === undefined) delete process.env.BERRY_AGENT_LOG_LEVEL;
      else process.env.BERRY_AGENT_LOG_LEVEL = prevLevel;
    }
  });

  it('scheduler 件装载全环（批 19c-2）：sqlite 在场 → 服务面三柄 + /tick 注册 + goalJobs 第五槽委派真行', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-sched-'));
    dirs.push(dataDir);
    // 真 :memory: 座 + 聚合迁移链（宿主库同构——jobs 表建行走 SCHEDULER_MIGRATION）
    // 迁移链 = 宿主聚合同构（sqlite seam 共用主闸——memory 件随 scheduler 同装载，
    // 两族表全在链：scheduler v2 + memory v4-6，runtime.ts 聚合形镜像）
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const { scope, commands } = await bootCore(dataDir, memoryFs(), {}, { sqlite: () => persistence.store.sqlite() });

    // 服务面三柄（service 六动词 + goalJobs 第五槽 + engine 起停编舞位）
    const face = scope.tryGet<SchedulerFace>('scheduler');
    expect(face).toBeDefined();
    expect(typeof face!.service.addJob).toBe('function');
    expect(typeof face!.goalJobs.register).toBe('function');
    expect(typeof face!.engine.start).toBe('function');
    expect(face!.engine.inFlightCount).toBe(0); // 构造不自启——装载态零在飞（起钟编舞归宿主入口）

    // goalJobs 委派真行：register → goal-<goalId> builtin 行落 jobs 表
    const registered = await face!.goalJobs.register({
      goalId: 'g1',
      sessionId: 's-g',
      schedule: 'every:60s',
      promptSnapshot: '推进目标 g1',
    });
    expect(registered.ok).toBe(true);
    const goalRow = face!.service.getJob('goal-g1');
    expect(goalRow?.builtin).toBe(true);
    expect(goalRow?.enabled).toBe(true); // goal 挂钟行建行即启（区别于 add 缺省停用）

    // /tick 命令注册（桩捕获名单）
    expect(commands).toContain('tick');
    await persistence.close();
  });

  it('scheduler dao 让位窄面类型锁（2026-09-13 复盘发现 ⑩）：provide 域 dao 只裸三动词——回宽即编译红', () => {
    // 类型级锁：窄面外动词（insert/remove/setEnabled/advanceNextFire/get/list
    // /due/earliestNextFire）在 SchedulerFace['dao'] 上不可达——@ts-expect-error
    // 抑制的是真错误（green）；若 dao 回宽为全量 JobsDao，下述访问不再报错、
    // 指令变 unused → tsc 门禁红。运行时真身 = JobsDao 实例（结构满足窄面，
    // 件装载全环例 :859 已对拍）——本例类型面独占（dao 恒 undefined，?. 零解引用）
    const dao = undefined as unknown as SchedulerFace['dao'];
    // @ts-expect-error 窄面无 insert
    dao?.insert;
    // @ts-expect-error 窄面无 remove
    dao?.remove;
    // @ts-expect-error 窄面无 setEnabled
    dao?.setEnabled;
    // @ts-expect-error 窄面无 advanceNextFire
    dao?.advanceNextFire;
  });

  it('scheduler dao 窄面动词收窄类型锁（71 轮批注）：裸 setActive 除名——回穿即编译红', () => {
    // 类型级锁（04 §12 律 3 71 轮批注——窄面动词面收窄）：生产调用位已归零
    //（起跑/覆写全走 claimActive 条件形、清账全走 clearActiveIf——69 轮补笔
    // 条件形全辖后裸 setActive 无合法消费位），窄面保留即邀未来无条件覆写回穿
    //（清账对偶律 bypass 面）。修前该动词在场 → 引用合法无错、@ts-expect-error
    // 悬空 TS2578 红（tsc 门禁执法——修复前必红锚）；修后窄面无该动词 → 真错
    // 误被指令消费绿。DAO 层动词保留不删（plugins/scheduler 内部/诊断位非
    // 消费面）——运行时真身仍结构满足窄面，本例类型面独占（dao 恒 undefined，
    // ?. 零解引用）。
    const dao = undefined as unknown as SchedulerFace['dao'];
    // @ts-expect-error 窄面无 setActive（裸覆写动词已除名——四动词面不回漂）
    dao?.setActive;
  });

  it('/tick handler 真调（批 19c-2）：add → 行在场（缺省停用）+ list → 输出面归因 tick 的结算文本', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-tick-'));
    dirs.push(dataDir);
    // 迁移链 = 宿主聚合同构（sqlite seam 共用主闸——memory 件随 scheduler 同装载，
    // 两族表全在链：scheduler v2 + memory v4-6，runtime.ts 聚合形镜像）
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const notified: string[] = [];
    const { scope, commandSpecs } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        sqlite: () => persistence.store.sqlite(),
        notify: (source, message) => {
          if (source === 'tick') notified.push(message); // 归因位可辨（notify 双参化的装载面回归锁）
        },
      },
    );
    const tick = commandSpecs.find((spec) => spec.name === 'tick');
    if (tick === undefined) throw new Error('/tick 命令不在捕获面');

    // add：全守卫真走（schedule 词法 + prompt 非空）→ 建行缺省停用（存在 ≠ 启用）
    await tick.handler({ raw: '', argv: ['add', 'demo', 'every:120s', '构建巡查'] });
    expect(notified[notified.length - 1]!).toContain('demo');
    const face = scope.tryGet<SchedulerFace>('scheduler')!;
    expect(face.service.getJob('demo')?.enabled).toBe(false);

    // list：行名进渲染文本
    await tick.handler({ raw: '', argv: ['list'] });
    expect(notified[notified.length - 1]!).toContain('demo');

    // 守卫执法透传：坏 schedule 串折文本不抛（runTickCommand 错误面）
    await tick.handler({ raw: '', argv: ['add', 'bad', 'not-a-schedule', 'x'] });
    expect(notified[notified.length - 1]!).toContain('✗');

    // R68 激活 args.raw（D-4 修前红：原只传 args.argv 使 unclosed-quote 生产不可达）
    await tick.handler({
      raw: 'add unclosed-job every:120s --cwd "/tmp',
      argv: ['add', 'unclosed-job', 'every:120s', '--cwd', '/tmp'],
    });
    expect(notified[notified.length - 1]!).toContain('引号不闭合');
    expect(face.service.getJob('unclosed-job')).toBeUndefined();
    await persistence.close();
  });

  it('credentials 件装载全环（c-5）：store 注入 → /credentials 注册 + handler 真调 add/rm/用法错 → 归因 credentials + 值不入文本；store 缺席 → 零注册（主闸）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-cred-'));
    dirs.push(dataDir);
    // 真库（credentials v7 表在场——:memory: 形自动 ephemeral 密钥）
    const persistence = Persistence.open({ dbPath: MEMORY_DB_PATH, migrations: [CREDENTIALS_MIGRATION] });
    const notified: string[] = [];
    const changed: CredentialChangedPayload[] = [];
    const { commands, commandSpecs } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        credentialsStore: persistence.store,
        credentialsOnChanged: (payload) => changed.push(payload),
        notify: (source, message) => {
          if (source === 'credentials') notified.push(message); // 归因位可辨
        },
      },
    );
    expect(commands).toContain('credentials');
    const cred = commandSpecs.find((spec) => spec.name === 'credentials');
    if (cred === undefined) throw new Error('/credentials 命令不在捕获面');

    // add 全环：真写库 + 结算文本归因投递 + 值不入文本（铁律）+ 审计载荷
    await cred.handler({ raw: '', argv: ['add', 'anthropic', 'sk-tui-secret-77e'] });
    expect(notified[notified.length - 1]).toContain('host/anthropic');
    expect(notified.join('\n')).not.toContain('sk-tui-secret-77e');
    expect(persistence.store.getCredential('host', 'anthropic')?.apiKey).toBe('sk-tui-secret-77e');
    expect(changed).toEqual([{ namespace: 'host', name: 'anthropic', action: 'add', origin: 'human' }]);

    // rm 命中 + 审计 remove
    await cred.handler({ raw: '', argv: ['rm', 'anthropic'] });
    expect(notified[notified.length - 1]).toContain('已撤销凭证 host/anthropic');
    expect(changed[changed.length - 1]).toEqual({
      namespace: 'host',
      name: 'anthropic',
      action: 'remove',
      origin: 'human',
    });

    // 用法错与执行错折文本（命令面是用户面——守卫错不炸通道）
    await cred.handler({ raw: '', argv: ['bogus'] });
    expect(notified[notified.length - 1]).toContain('未知子命令');
    await cred.handler({ raw: '', argv: ['rm', 'ghost'] });
    expect(notified[notified.length - 1]).toContain('CREDENTIALS_NOT_FOUND');

    // R68 激活 args.raw（D-4 修前红：原只传 args.argv 使引号不闭合宽容入库）
    await cred.handler({ raw: 'add broken-key "unclosed-secret', argv: ['add', 'broken-key', 'unclosed-secret'] });
    expect(notified[notified.length - 1]).toContain('引号不闭合');
    expect(persistence.store.getCredential('host', 'broken-key')).toBeUndefined();

    // 主闸：store seam 缺席 = 零注册（空闲占席——装载计数/禁用位语义不受影响）
    const bare = await bootCore(dataDir, memoryFs());
    expect(bare.commands).not.toContain('credentials');
    await persistence.close();
  });

  it('credentials oauth 全环（c-6）：人面动词 → 流解析 → invoke 宿主回调窗 → device-code 舞步（假 fetch）→ 插件窗内写自域 + present 含 user_code + 值不入文本 + 完成回执；未装配 → 诚实文本', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-oauth-'));
    dirs.push(dataDir);
    // 真库（:memory: 形自动 ephemeral 密钥）+ 流注册表真身（与 bootCore 注入
    // 同一实例——assembly 单真身等价形）
    const persistence = Persistence.open({ dbPath: MEMORY_DB_PATH, migrations: [CREDENTIALS_MIGRATION] });
    const registry = createOAuthFlowRegistry();
    const notified: string[] = [];
    // 脚本化 fetch：发起 → pending（interval 0 = sleep 0 即返）→ 成功
    const script = [
      {
        json: {
          device_code: 'dev-77',
          user_code: 'WDJB-MJHT',
          verification_uri: 'https://github.example/device',
          expires_in: 600,
          interval: 0,
        },
      },
      { json: { error: 'authorization_pending' }, ok: false, status: 400 },
      { json: { access_token: 'gho dance-secret-a1', refresh_token: 'ghr dance-refresh-b2', expires_in: 3600 } },
    ];
    let scriptIndex = 0;
    const fetchFn = (async (_url: string) => {
      const s = script[scriptIndex++]!;
      return { ok: s.ok ?? true, status: s.status ?? 200, text: async () => JSON.stringify(s.json) };
    }) as OAuthFetchLike;

    // 开窗器替身：invoke 期间旗标开（宿主回调窗语义——handler 体内断言用）
    let inWindow = false;
    let seenInHandler = false;
    // 预注册流（形式 (b)：手工入册共享 registry + handler 直写 store 模拟窗内
    // ctx.secrets.set——face→窗集成归 secrets.test；bootCore 无 secrets 装配）
    registry.register(
      'demo',
      {
        def: {
          name: 'github',
          deviceAuthUrl: 'https://github.example/login/device/code',
          tokenUrl: 'https://github.example/login/oauth/access_token',
          clientId: 'client-abc',
        },
        handler: async (io) => {
          seenInHandler = inWindow; // handler 体内 = 宿主回调窗内
          const grant = await io.runDeviceCode();
          // 窗内写自域（token 经 io 返回值内存过手——主行 + 独立加密刷新行，
          // meta 永不持值铁律）
          persistence.store.setCredential('plugin:demo', 'github', {
            apiKey: grant.accessToken,
            meta: { source: 'oauth', refreshName: 'github.refresh', expiresAt: grant.expiresAt },
          });
          if (grant.refreshToken !== undefined) {
            persistence.store.setCredential('plugin:demo', 'github.refresh', {
              apiKey: grant.refreshToken,
              meta: { source: 'oauth' },
            });
          }
        },
      },
      () => ((inWindow = true), () => (inWindow = false)),
    );

    const { commandSpecs } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        credentialsStore: persistence.store,
        credentialsOAuth: { registry, fetchFn, intervalMs: 0 }, // 0 = 刷新链不自驱（行为面归 refresh.test）
        notify: (source, message) => {
          if (source === 'credentials') notified.push(message);
        },
      },
    );
    const cred = commandSpecs.find((spec) => spec.name === 'credentials');
    if (cred === undefined) throw new Error('/credentials 命令不在捕获面');

    // 缺省名解析（demo 单流自动选中）→ dance 全环 → 完成回执
    await cred.handler({ raw: '', argv: ['oauth', 'demo'] });
    const joined = notified.join('\n');
    expect(joined).toContain('WDJB-MJHT'); // present 用户码直达
    expect(joined).toContain('https://github.example/device');
    expect(joined).toContain('oauth 授权流完成');
    expect(joined).toContain('plugin:demo/github'); // 回执指路（名不是值）
    expect(joined).not.toContain('gho dance-secret-a1'); // 值不入文本（铁律）
    expect(joined).not.toContain('ghr dance-refresh-b2');
    expect(seenInHandler).toBe(true); // handler 体内窗开
    expect(inWindow).toBe(false); // 收口即合窗
    // 落行断言：主行 + 刷新行分立（meta 永不持值——refreshName 是名不是值）
    const main = persistence.store.getCredential('plugin:demo', 'github');
    expect(main?.apiKey).toBe('gho dance-secret-a1');
    expect((main?.meta as { source: string; refreshName: string }).refreshName).toBe('github.refresh');
    expect(persistence.store.getCredential('plugin:demo', 'github.refresh')?.apiKey).toBe('ghr dance-refresh-b2');

    // 指名未命中 → 指路在册流
    await cred.handler({ raw: '', argv: ['oauth', 'demo', 'gitlab'] });
    expect(notified[notified.length - 1]).toContain('不在插件 demo 名下');

    // 受局面缺席（store 在、oauth 槽不在）→ 诚实文本不炸
    const noOauthNotified: string[] = [];
    const noOauthDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-oauth2-'));
    dirs.push(noOauthDir);
    const noOauth = await bootCore(
      noOauthDir,
      memoryFs(),
      {},
      {
        credentialsStore: persistence.store,
        notify: (source, message) => {
          if (source === 'credentials') noOauthNotified.push(message);
        },
      },
    );
    const credBare = noOauth.commandSpecs.find((spec) => spec.name === 'credentials');
    if (credBare === undefined) throw new Error('/credentials 命令不在捕获面（noOauth）');
    await credBare.handler({ raw: '', argv: ['oauth', 'demo'] });
    expect(noOauthNotified[noOauthNotified.length - 1]).toContain('oauth 授权当前不可用');
    await persistence.close();
  });

  it('scheduler 主闸（sqlite 缺席）：件零装载——服务面缺席 + /tick 不注册', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-sgate-'));
    dirs.push(dataDir);
    const { scope, commands } = await bootCore(dataDir); // 无 coreDeps = sqlite 缺席
    expect(scope.tryGet('scheduler')).toBeUndefined(); // 诚实缺席律
    expect(commands).not.toContain('tick');
  });

  it('goal 件装载全环（批 19c-3）：主闸双位在场 → 服务面 + goal_update + /goal 注册 + 挂钟委派真行 + todoFactory 换装 + 完成否决律', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-goal-'));
    dirs.push(dataDir);
    // 迁移链 = 宿主聚合同构（v2 scheduler + v3 goal + v12 goal 批准位 + v4-6
    // memory 全在链，runtime.ts 聚合形镜像）
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, GOAL_MIGRATION, GOAL_APPROVAL_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const notified: string[] = [];
    // goalSession 面：内存 SessionLog 单会话真身（events 视图 + 长度真值）
    const session = new SessionLog({ sessionId: 's-goal' });
    const goalSession: GoalSessionFace = {
      events: (sid) => (sid === 's-goal' ? session.events() : []),
      length: (sid) => (sid === 's-goal' ? session.events().length : 0),
      appendPaused: (sid) => {
        if (sid === 's-goal') session.append('session/paused', { reason: 'budget' });
      },
    };
    // 全环捕获位（s 批——投影律下 write 动词测试通道；生产恒缺席）
    let svc: GoalService | undefined;
    const { scope, boot, commands, commandSpecs } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        sqlite: () => persistence.store.sqlite(),
        goalSession,
        goalServiceSink: (service) => {
          svc = service;
        },
        notify: (source, message) => {
          if (source === 'goal') notified.push(message); // 归因位可辨（notify 双参化回归锁）
        },
      },
    );

    // 服务面：'goal' 在场（service 七法投影〔s 批补注② + 组γ list 入列〕+ todoFactory 换装工厂）
    const face = scope.tryGet<GoalFace>('goal');
    expect(face).toBeDefined();
    // goal_update 在 boot 全局层（执行时会话解析包装 def）+ /goal 命令注册
    expect(boot.tools.definitions().map((d) => d.name)).toContain('goal_update');
    expect(commands).toContain('goal');

    // s 批投影律回归锁：tryGet 面 service = 七法白名单运行时投影——写动词
    // 与非宿主消费读面全不在场（插件道写可连性闭合——ΔA⇏ΔC 执法形）。
    // list 是读动词且宿主消费位在册（组γ /goal id 活体补全——tui-entry
    // goalRows 注入），随 Pick 扩列入 kept（读动词进投影不破写动词执法）。
    const projected = face!.service as unknown as Record<string, unknown>;
    for (const absent of [
      'activate',
      'resume',
      'complete',
      'abandon',
      'approve',
      'commandGateStatus',
      'get',
      'activeFor',
      'wakes',
      'foldDelegation',
      'budgetExceeded',
      'parkForBudget',
      'isParkedForBudget',
      'unparkForBudget',
      'reparkForBoot',
      'reviveClock',
    ]) {
      expect(projected[absent]).toBeUndefined();
    }
    for (const kept of [
      'wake',
      'goalScopeFor',
      'depositFor',
      'recordTurn',
      'attachGoalJobsFace',
      'detachGoalJobsFace',
      'list',
    ]) {
      expect(typeof projected[kept]).toBe('function');
    }

    // U10 生产创建入口真值链：/goal create 人面命令 → CommandArgs.sessionId
    // 透传 → activate → jobs 表 goal-<id> builtin 建行即启（挂钟委派真行
    // ——迟到注入先行腿：注册表序 scheduler 先装载即挂即用）
    const goalCmd = commandSpecs.find((spec) => spec.name === 'goal');
    if (goalCmd === undefined) throw new Error('/goal 命令不在捕获面');
    // R68 激活 args.raw（D-4 修前红：原只传 args.argv 使 /goal create 引号不闭合生产不可达）
    await goalCmd.handler({
      raw: 'create every:60s "未闭合目标',
      argv: ['create', 'every:60s', '未闭合目标'],
      sessionId: 's-goal-unclosed',
    });
    expect(notified[notified.length - 1]!).toContain('引号不闭合');
    expect(svc!.activeFor('s-goal-unclosed')).toBeUndefined();
    await goalCmd.handler({ raw: '', argv: ['create', 'every:60s', '测试目标——装载全环'], sessionId: 's-goal' });
    const createdText = notified[notified.length - 1]!;
    expect(createdText).toContain('已建 goal「');
    expect(createdText).toContain('定时已排');
    const row = svc!.activeFor('s-goal')!;
    const schedFace = scope.tryGet<SchedulerFace>('scheduler')!;
    expect(schedFace.service.getJob(`goal-${row.id}`)?.builtin).toBe(true);
    expect(schedFace.service.getJob(`goal-${row.id}`)?.enabled).toBe(true); // 建行即启

    // goalScopeFor 锚：active goal 会话取 {goalId, activatedSeq}（锚 = 激活时
    // 会话日志长度——空会话 0）
    expect(face!.service.goalScopeFor('s-goal')).toEqual({ goalId: row.id, activatedSeq: 0 });

    // todoFactory 换装产物：同名 'todo' + 段内扩展字段过闸 + durable 同词承载
    const todo = face!.todoFactory({
      append: (data) => session.append('todo/write', data),
      getScope: () => ({ goalId: row.id, activatedSeq: 0 }),
    });
    expect(todo.name).toBe('todo');
    await todo.execute(
      { items: [{ status: 'in-progress', content: '推进装载批', resume_when: 'after@+5m' }] },
      { toolCallId: 'c-goal-todo' },
    );
    const todoWrite = session.events().find((event) => event.type === 'todo/write');
    expect(JSON.stringify(todoWrite?.data)).toContain('推进装载批');

    // 完成否决律（03 §10.5 open 项 = 一切非 completed，deferred 含内）：
    // goal_update 经 toolCtx.sessionId 解析会话 → activeFor → 机器否决
    const updateDef = boot.tools.definitions().find((d) => d.name === 'goal_update')!;
    const veto = await updateDef
      .execute({ status: 'completed', evidence: '自报完成' }, { toolCallId: 'c-goal-upd', sessionId: 's-goal' })
      .catch((err: unknown) => err);
    expect(veto).toBeInstanceOf(BaseError);
    expect((veto as BaseError).code).toBe('GOAL_TRANSITION_INVALID');

    // 清表后真完成（全绿：空 open 项 + 无 gate 声明）→ 终态同笔停摆 + 锚失活
    await todo.execute(
      { items: [{ status: 'completed', content: '推进装载批', no_follow_up: true }] },
      { toolCallId: 'c-goal-todo2' },
    );
    const done = await updateDef.execute(
      { status: 'completed', evidence: '全绿完成' },
      { toolCallId: 'c-goal-upd2', sessionId: 's-goal' },
    );
    expect(JSON.stringify(done)).toContain('已完成');
    expect(schedFace.service.getJob(`goal-${row.id}`)?.enabled).toBe(false); // 终态停摆
    expect(face!.service.goalScopeFor('s-goal')).toBeUndefined(); // 锚失活

    // /goal handler 真调：list → 输出面归因 goal 的结算文本（goalCmd 已在上文捕获）
    await goalCmd.handler({ raw: '', argv: ['list'] });
    expect(notified[notified.length - 1]!).toContain('共 1 个 goal');

    // f-1 装配层活查回归锁 + ex 批真接线后双位分档 e2e（03 §10.5 ex 定形注
    // ——s 批「组合根零绑定」时代断言随真接线勘正：bootCore 全内置态 exec 件
    // 在场，hasCommandExec 翻真——申报位不再走「exec 执行面缺席」档；缺席档
    // e2e 由 goal-gate-exec.test.ts 例 D〔enabled.yaml 禁 core:exec 生产真实
    // 形〕承载）：新 goal 申报 needsWrite → 未批准申报拒 **not-approved 档**
    // （文案指路 /goal approve——f-1 双位分档锁）→ 人面 /goal approve 真通道
    // 批准（双位合取翻绿——全环位可证）→ 同工具实例重报**过申报位**（真接线
    // 兑现——件级轻锁；评测真跑全链归 goal-gate-exec.test.ts）+ durable 落账
    const row2 = await svc!.activate({
      sessionId: 's-goal',
      objective: '申报写权的目标',
      schedule: 'every:60s',
      needsWrite: true,
    });
    const todo2 = face!.todoFactory({
      append: (data) => session.append('todo/write', data),
      getScope: () => ({ goalId: row2.id, activatedSeq: 0 }),
    });
    const gated = [{ status: 'pending', content: '跑构建', gate: { kind: 'command', command: 'make build' } }];
    const writesBefore = session.events().filter((e) => e.type === 'todo/write').length;
    const refused = await todo2
      .execute({ items: gated }, { toolCallId: 'c-goal-todo-gate' })
      .catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(BaseError);
    expect((refused as BaseError).code).toBe('GOAL_TODO_SCOPE');
    expect((refused as BaseError).message).toContain('/goal approve'); // not-approved 档指路（exec 在场——缺席档不可达）
    expect((refused as BaseError).message).not.toContain('exec 执行面缺席');
    // 人面批准真通道（/goal approve——f-1 批准唯一写面）
    await goalCmd.handler({ raw: '', argv: ['approve', row2.id] });
    expect(svc!.commandGateStatus(row2.id)).toEqual({ allowed: true, reason: 'ok' }); // 双位合取翻绿（全环位可证）
    // 重报过申报位（ex 批真接线——seam 在场 + 双位绿 → 申报放行落账）
    const accepted = await todo2.execute({ items: gated }, { toolCallId: 'c-goal-todo-gate2' });
    expect(JSON.stringify(accepted)).toContain('判据门 1 项'); // 回执汇总形（gate 声明计入）
    expect(session.events().filter((e) => e.type === 'todo/write').length).toBe(writesBefore + 1); // 申报落账恰一笔
    await persistence.close();
  });

  it('goal 终态即拍周期 review（五篇研究批 A——06 §4 第三腿）：memory-cycle-fire 服务面 + goal complete → fire → 审阅窗真入 review；周期腿缺席 = 诚实缺席', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-goal-cycle-'));
    dirs.push(dataDir);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, GOAL_MIGRATION, GOAL_APPROVAL_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const session = new SessionLog({ sessionId: 's-goal-cycle' });
    const goalSession: GoalSessionFace = {
      events: (sid) => (sid === 's-goal-cycle' ? session.events() : []),
      length: (sid) => (sid === 's-goal-cycle' ? session.events().length : 0),
      appendPaused: (sid) => {
        if (sid === 's-goal-cycle') session.append('session/paused', { reason: 'budget' });
      },
    };
    let svc: GoalService | undefined;
    /** llm.complete 桩调用面（user 消息 content 全记——review/consolidation 双腿混记不断腿数） */
    const llmUserContents: string[] = [];
    let fetchCalls = 0;
    const { scope } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        sqlite: () => persistence.store.sqlite(),
        goalSession,
        goalServiceSink: (service) => {
          svc = service;
        },
        fetchEvents: (sid: string) => {
          fetchCalls++;
          return sid === 's-goal-cycle'
            ? [
                {
                  type: 'user/message',
                  seq: 0,
                  time: 0,
                  data: { source: 'user', content: '把发布文档写完并核对六语 README' },
                },
              ]
            : [];
        },
        llm: () => ({
          complete: async (req: { messages: readonly { role: 'user'; content: string }[] }) => {
            for (const message of req.messages) llmUserContents.push(message.content);
            return { message: { content: '' } };
          },
          canAfford: () => true,
        }),
      },
    );

    // 第三腿接线在位：memory 件周期腿在场（llm+fetchEvents 双注入）→
    // 'memory-cycle-fire' 窄面服务面在场
    expect(typeof scope.tryGet<(sessionId: string) => void>('memory-cycle-fire')).toBe('function');

    // goal 建行即完成（空 open 项 + 无 gate 声明 = 全绿）→ onTerminal →
    // fire-and-forget fire → 微任务排空后 review 真跑
    const goal = await svc!.activate({ sessionId: 's-goal-cycle', objective: '写发布文档', schedule: 'every:60s' });
    await svc!.complete(goal.id, '发布文档已产出');
    await new Promise((resolve) => setTimeout(resolve, 20)); // void 吞的 promise 排空
    expect(fetchCalls).toBeGreaterThan(0); // 审阅窗切片真读了 goal 会话事件
    expect(llmUserContents.length).toBeGreaterThan(0); // 周期拍真把转录交了模型
    expect(llmUserContents.join('\n')).toContain('把发布文档写完并核对六语 README'); // goal 会话转录进审阅窗（任务边界提交）
    await persistence.close();
  });

  it('goal 终态即拍周期 review——周期腿缺席形：llm 缺席 → 服务面缺席 + goal 环照常完整', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-goal-cycle2-'));
    dirs.push(dataDir);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, GOAL_MIGRATION, GOAL_APPROVAL_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const session = new SessionLog({ sessionId: 's-goal-cycle2' });
    const goalSession: GoalSessionFace = {
      events: (sid) => (sid === 's-goal-cycle2' ? session.events() : []),
      length: (sid) => (sid === 's-goal-cycle2' ? session.events().length : 0),
      appendPaused: (sid) => {
        if (sid === 's-goal-cycle2') session.append('session/paused', { reason: 'budget' });
      },
    };
    let svc: GoalService | undefined;
    const { scope } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        sqlite: () => persistence.store.sqlite(),
        goalSession,
        goalServiceSink: (service) => {
          svc = service;
        },
        // llm 缺席 → 周期腿整体缺席（在场判双位缺一）
      },
    );
    // 诚实缺席：服务面不在 + goal complete 照常成功（零回调不炸）
    expect(scope.tryGet('memory-cycle-fire')).toBeUndefined();
    const goal = await svc!.activate({ sessionId: 's-goal-cycle2', objective: 'o', schedule: 'every:60s' });
    const done = await svc!.complete(goal.id, '空表全绿');
    expect(done.status).toBe('completed');
    await persistence.close();
  });

  it('goal agent_pre_step 复验监听 + 沉淀摘要注入面（批 #99）：超帽置 stop、未超帽/无 goal/卸载后直通；goalSummarizer 透传单发', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-goal2-'));
    dirs.push(dataDir);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, GOAL_MIGRATION, GOAL_APPROVAL_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const session = new SessionLog({ sessionId: 's-goal2' });
    const goalSession: GoalSessionFace = {
      events: (sid) => (sid === 's-goal2' ? session.events() : []),
      length: (sid) => (sid === 's-goal2' ? session.events().length : 0),
      appendPaused: (sid) => {
        if (sid === 's-goal2') session.append('session/paused', { reason: 'budget' });
      },
    };
    const prompts: string[] = [];
    let svc: GoalService | undefined;
    const { scope, dispatch, boot } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        sqlite: () => persistence.store.sqlite(),
        goalSession,
        goalServiceSink: (service) => {
          svc = service;
        },
        goalSummarizer: {
          complete: async (req) => {
            prompts.push(req.prompt);
            return { text: '沉淀摘要体' };
          },
        },
      },
    );
    expect(dispatch.isRegistered(AGENT_PRE_STEP_EVENT)).toBe(true); // boot 预注册词表（词自举律前置位）

    const face = scope.tryGet<GoalFace>('goal')!;
    const row = await svc!.activate({
      sessionId: 's-goal2',
      objective: '复验目标',
      schedule: 'every:60s',
      budgetMessagesCap: 1,
    });

    // 未超帽直通：stop 缺席
    const pass = await dispatch.waterfall<PreStepInput>(AGENT_PRE_STEP_EVENT, { sessionId: 's-goal2', reminders: [] });
    expect(pass.stop).toBeUndefined();
    // 无 goal 会话直通（他域零打扰——goalScopeFor undefined）
    const other = await dispatch.waterfall<PreStepInput>(AGENT_PRE_STEP_EVENT, { sessionId: 's-other', reminders: [] });
    expect(other.stop).toBeUndefined();

    // 超帽刹停：recordTurn 到帽 → budgetExceeded 复验置 stop（waterfall 值直改）
    face.service.recordTurn(row.id);
    const braked = await dispatch.waterfall<PreStepInput>(AGENT_PRE_STEP_EVENT, {
      sessionId: 's-goal2',
      reminders: [],
    });
    expect(braked.stop).toMatchObject({ reason: expect.stringContaining('预算上限已到') });

    // 沉淀摘要注入面：deps.goalSummarizer 透传 depositFor（回退先承载 → 后台单发落地缓存）
    expect(face.service.depositFor('s-goal2')).toContain('目标：复验目标');
    await new Promise((resolve) => void setTimeout(resolve, 0));
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('复验目标');
    expect(face.service.depositFor('s-goal2')).toBe('沉淀摘要体');

    // disposer 回卷：卸载后监听器离场（budget 事实仍在而 waterfall 直通——stop 不再置）
    await boot.report.unload();
    const after = await dispatch.waterfall<PreStepInput>(AGENT_PRE_STEP_EVENT, { sessionId: 's-goal2', reminders: [] });
    expect(after.stop).toBeUndefined();
    await persistence.close();
  });

  it('goal u-3 停靠编舞（04 §5 定形注③）：池检停靠三动作 + 广播登记 → 唤醒 submit → 收口三分诊（正常复活/wake-refused 摘登记/再停靠不复活）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-goal3-'));
    dirs.push(dataDir);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, GOAL_MIGRATION, GOAL_APPROVAL_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const session = new SessionLog({ sessionId: 's-goal3' });
    const goalSession: GoalSessionFace = {
      events: (sid) => (sid === 's-goal3' ? session.events() : []),
      length: (sid) => (sid === 's-goal3' ? session.events().length : 0),
      appendPaused: (sid) => {
        if (sid === 's-goal3') session.append('session/paused', { reason: 'budget' });
      },
    };
    // 可翻旗日池（stack 池检与 broadcast 电平同源）+ 假 stack（submit 受控 deferred）
    let affordOk = true;
    // 记录形含 backgroundLane（04 §5 机器注入轮枚举扩——goal 挂钟唤醒轮窄锁位）
    const submits: {
      sessionId: string;
      text: string;
      source?: string;
      backgroundWake?: boolean;
      backgroundLane?: boolean;
    }[] = [];
    const pending: Array<(value: unknown) => void> = [];
    const fakeConversationStack = {
      llm: { canAfford: (_tier: string) => affordOk },
      submitText: (
        sessionId: string,
        text: string,
        opts?: { source?: string; backgroundWake?: boolean; backgroundLane?: boolean },
      ) => {
        submits.push({ sessionId, text, ...opts });
        return new Promise<unknown>((resolve) => pending.push(resolve));
      },
    } as unknown as ConversationStack;
    const broadcast = createBudgetBroadcast({ canAfford: () => affordOk, pollMs: 5 });
    let svc: GoalService | undefined;
    const { scope } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        sqlite: () => persistence.store.sqlite(),
        goalSession,
        budgetBroadcast: broadcast,
        conversationStack: fakeConversationStack,
        goalServiceSink: (service) => {
          svc = service;
        },
      },
    );

    const face = scope.tryGet<GoalFace>('goal')!;
    const schedFace = scope.tryGet<SchedulerFace>('scheduler')!;
    const row = await svc!.activate({ sessionId: 's-goal3', objective: '停靠目标', schedule: 'every:60s' });
    const jobName = `goal-${row.id}`;

    // 池检可负担：不停车（false——正常起跑语义）
    expect(await face.parkIfBudgetExhausted(row.id)).toBe(false);

    // 池尽停靠：挂钟行 disable + 会话落词 + 广播登记（三动作齐落）
    affordOk = false;
    expect(await face.parkIfBudgetExhausted(row.id)).toBe(true);
    expect(schedFace.service.getJob(jobName)?.enabled).toBe(false); // 挂钟停摆
    expect(session.events().some((e) => e.type === 'session/paused')).toBe(true); // 落词
    expect(broadcast.size()).toBe(1); // 广播登记（宿主件同播三面之一）

    // —— 分诊一（正常收口）：电平翻真 → watcher 唤醒 → submit（backgroundWake
    // 吃三帽防环 + backgroundLane 记账车道）→ receipt completed → 挂钟复活 +
    // 双侧摘登记 ——
    affordOk = true;
    await until(() => submits.length === 1);
    expect(submits[0]).toMatchObject({
      sessionId: 's-goal3',
      source: 'budget-extended', // durable 唤醒消息（05 §3.1 第六字面量同律）
      backgroundWake: true, // driver 三帽辖——防环
      // 车道字面锁（04 §5 机器注入轮枚举扩——第四役：goal 挂钟唤醒轮是机器
      // 注入轮，submit 恒置 backgroundLane:true——修前红锚：该键缺席（undefined）
      // 与期望不符；桥接记账随之恒 foreground，后台日池对 goal 唤醒轮 token 失明
      backgroundLane: true,
    });
    expect(broadcast.size()).toBe(0); // wake 编舞先行摘登记（再停靠复登记净面）
    pending.shift()!({ status: 'completed' });
    await until(() => schedFace.service.getJob(jobName)?.enabled === true); // reviveClock
    expect(svc!.isParkedForBudget(row.id)).toBe(false);

    // —— 分诊二（wake-refused 收口——三帽兜底）：再停靠 → 再唤醒 → refused →
    // 摘登记 warn 人工，挂钟保持停摆 ——
    affordOk = false;
    expect(await face.parkIfBudgetExhausted(row.id)).toBe(true);
    affordOk = true;
    await until(() => submits.length === 2);
    pending.shift()!({ status: 'wake-refused' });
    await until(() => broadcast.size() === 0);
    expect(schedFace.service.getJob(jobName)?.enabled).toBe(false); // 不复活——自动唤醒路尽

    // —— 分诊三（再停靠先查）：收口现判若已复停靠（又超帽），receipt 处理
    // 不复活挂钟（disable 保持——复登记由收口位完成）——
    affordOk = false;
    expect(await face.parkIfBudgetExhausted(row.id)).toBe(true);
    affordOk = true;
    await until(() => submits.length === 3);
    svc!.parkForBudget(row.id); // 模拟 onRunSettled 收口现判先复停靠（agent 面在装配根——本 rig 缺席）
    pending.shift()!({ status: 'completed' });
    await new Promise((resolve) => void setTimeout(resolve, 20)); // receipt 链微任务窗
    expect(schedFace.service.getJob(jobName)?.enabled).toBe(false); // isParked 先查 → 不 reviveClock
    expect(svc!.isParkedForBudget(row.id)).toBe(true); // 停靠保持

    broadcast.dispose();
    await persistence.close();
  });

  it('goal 收口现判停靠浮动 promise 拒面接驳（58 轮 L1-1）：parkForBudget 落词位抛错经 catch 落 warn 双发——无 unhandledRejection 外漏 + 人工道 /goal wake 指引在场', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-goal6-'));
    dirs.push(dataDir);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, GOAL_MIGRATION, GOAL_APPROVAL_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const session = new SessionLog({ sessionId: 's-goal6' });
    // 落词位注入抛错腿（mock 停在注入缝——GoalSessionFace.appendPaused 是
    // service deps 注入位，非内部模块 mock）：parkForBudget 三动作中 disable
    // 已防御吞（service 846 位），落词位抛即 parkGoalForBudget 拒——修前
    // 收口位纯 void 无接驳 = unhandledRejection（崩溃编舞 exit(1) 触发面）
    const goalSession: GoalSessionFace = {
      events: (sid) => (sid === 's-goal6' ? session.events() : []),
      length: (sid) => (sid === 's-goal6' ? session.events().length : 0),
      appendPaused: () => {
        throw new Error('落词通道炸了（测试注入）');
      },
    };
    // agent 服务面替身（'agent' 席注入——捕获订阅供测试直接回调，模拟
    // notifyRunSettled 逐订阅者触发形；registerMessageRole 空实现非本例射程）
    const settleHandlers: Array<(event: RunSettledEvent) => void> = [];
    const fakeAgent: AgentService = {
      registerMessageRole: () => () => undefined,
      onRunSettled: (handler) => {
        settleHandlers.push(handler);
        return () => undefined;
      },
    };
    const notified: Array<[string, string]> = [];
    let svc: GoalService | undefined;
    // unhandledRejection 观测位（修前红锚之二：浮动 promise 拒面外漏即捕获）
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      await bootCore(
        dataDir,
        memoryFs(),
        {},
        {
          sqlite: () => persistence.store.sqlite(),
          goalSession,
          agent: fakeAgent,
          notify: (source, message) => notified.push([source, message]),
          goalServiceSink: (service) => {
            svc = service;
          },
        },
      );

      // goal 域会话 + 记账跨帽（cap=1 一笔即超）——收口现判两前置全真
      const row = await svc!.activate({
        sessionId: 's-goal6',
        objective: '浮动 promise 接驳锁目标',
        schedule: 'every:60s',
        budgetMessagesCap: 1,
      });
      svc!.recordTurn(row.id);
      expect(svc!.budgetExceeded(row.id)).toBe(true);

      // 模拟 run 终态（notifyRunSettled 同形——快照遍历逐订阅者回调）：
      // goal 件收口现判腿起跑 parkGoalForBudget——disable 防御吞后落词位抛
      const settled: RunSettledEvent = { result: { status: 'completed' }, sessionId: 's-goal6' };
      for (const handler of [...settleHandlers]) handler(settled);

      // 修后绿锚：拒面经 catch 落 warn——notify 缝（'goal' 归因）双发可断
      await until(() => notified.some(([source, message]) => source === 'goal' && message.includes('自动停靠失败')));
      const warnMessage = notified
        .filter(([source, message]) => source === 'goal' && message.includes('自动停靠失败'))
        .map(([, message]) => message)[0]!;
      expect(warnMessage).toContain('/goal wake'); // 人工复位道指引（1866 位镜像先例同律）
      expect(warnMessage).toContain('落词通道炸了'); // 拒因如实透传（Error.message 形）
      // 修前红锚之二：无 unhandledRejection 外漏（daemon exit(1) 的触发面清零）
      await new Promise((resolve) => void setTimeout(resolve, 50)); // 微任务 + 事件循环窗
      expect(unhandled).toEqual([]);
    } finally {
      process.removeListener('unhandledRejection', onUnhandled);
      await persistence.close();
    }
  });

  it('goal 停靠唤醒触发时失效门（sweep12 L2 场景 A）：manual /goal wake 人工接管后陈旧广播 entry 只摘双侧登记零 submit——已复活 goal 不双跑', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-goal4-'));
    dirs.push(dataDir);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, GOAL_MIGRATION, GOAL_APPROVAL_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const session = new SessionLog({ sessionId: 's-goal4' });
    const goalSession: GoalSessionFace = {
      events: (sid) => (sid === 's-goal4' ? session.events() : []),
      length: (sid) => (sid === 's-goal4' ? session.events().length : 0),
      appendPaused: (sid) => {
        if (sid === 's-goal4') session.append('session/paused', { reason: 'budget' });
      },
    };
    // 电平可控 + 假 stack：submit 达岸即红锚——回执永悬不介入（本例只锁 submit 笔数）
    let affordOk = false;
    const submits: { sessionId: string; source?: string }[] = [];
    const fakeConversationStack = {
      llm: { canAfford: (_tier: string) => affordOk },
      submitText: (sessionId: string, _text: string, opts?: { source?: string }) => {
        submits.push({ sessionId, source: opts?.source });
        return new Promise<unknown>(() => {}); // 永悬（不 settle——收口分诊不在本例射程）
      },
    } as unknown as ConversationStack;
    const broadcast = createBudgetBroadcast({ canAfford: () => affordOk, pollMs: 5 });
    let svc: GoalService | undefined;
    try {
      const { scope } = await bootCore(
        dataDir,
        memoryFs(),
        {},
        {
          sqlite: () => persistence.store.sqlite(),
          goalSession,
          budgetBroadcast: broadcast,
          conversationStack: fakeConversationStack,
          goalServiceSink: (service) => {
            svc = service;
          },
        },
      );
      const face = scope.tryGet<GoalFace>('goal')!;
      const schedFace = scope.tryGet<SchedulerFace>('scheduler')!;
      const row = await svc!.activate({ sessionId: 's-goal4', objective: '人工接管目标', schedule: 'every:60s' });
      const jobName = `goal-${row.id}`;

      // 池尽停靠：挂钟停摆 + 广播登记（service 侧 parkedForBudget + 插件侧 entry）
      expect(await face.parkIfBudgetExhausted(row.id)).toBe(true);
      expect(broadcast.size()).toBe(1);
      expect(schedFace.service.getJob(jobName)?.enabled).toBe(false);

      // 人工接管：manual /goal wake（service 763 停靠 warn 指的人工复位正道）——
      // service 侧摘停靠登记 + 挂钟复活；插件侧 wakeEntries/广播 entry 残存正是
      // 失效门要收的缝（service.wake 不通知件侧——触发时失效单点兜住）
      const manual = await svc!.wake(row.id, { trigger: 'manual', attribution: '/goal wake' });
      expect(manual.landed).toBe(true);
      expect(svc!.isParkedForBudget(row.id)).toBe(false);
      expect(schedFace.service.getJob(jobName)?.enabled).toBe(true); // 已复活（人工道）

      // 电平翻真：陈旧 entry 触发 wakeGoalFromPark——失效门收口（不满足停靠
      // 态即只摘双侧登记直接 return）。修前红锚：无门无条件 submitText——对已
      // 复活 goal 注入第二条 GOAL_WAKE_MESSAGE 唤醒轮（与挂钟轮双跑多烧 token）
      affordOk = true;
      await until(() => broadcast.size() === 0); // 陈旧 entry 被消费（门内/编舞内摘除）
      expect(submits).toHaveLength(0); // 主锁：零 submit（修前 1 必红——双跑面）
      expect(schedFace.service.getJob(jobName)?.enabled).toBe(true); // 挂钟保持复活态（无幽灵动作）
      expect(svc!.isParkedForBudget(row.id)).toBe(false); // service 侧不复发停靠
    } finally {
      broadcast.dispose();
      await persistence.close();
    }
  });

  it('goal 停靠唤醒触发时失效门（sweep12 L2 场景 B）：终态 goal 陈旧 entry 零 submit 零 enable——幽灵唤醒轮不注入 + 挂钟行留史不复活', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-goal5-'));
    dirs.push(dataDir);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, GOAL_MIGRATION, GOAL_APPROVAL_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const session = new SessionLog({ sessionId: 's-goal5' });
    const goalSession: GoalSessionFace = {
      events: (sid) => (sid === 's-goal5' ? session.events() : []),
      length: (sid) => (sid === 's-goal5' ? session.events().length : 0),
      appendPaused: (sid) => {
        if (sid === 's-goal5') session.append('session/paused', { reason: 'budget' });
      },
    };
    let affordOk = false;
    const submits: { sessionId: string; source?: string }[] = [];
    const fakeConversationStack = {
      llm: { canAfford: (_tier: string) => affordOk },
      submitText: (sessionId: string, _text: string, opts?: { source?: string }) => {
        submits.push({ sessionId, source: opts?.source });
        return new Promise<unknown>(() => {}); // 永悬——零回执零 enable（本例锁触发面）
      },
    } as unknown as ConversationStack;
    const broadcast = createBudgetBroadcast({ canAfford: () => affordOk, pollMs: 5 });
    let svc: GoalService | undefined;
    try {
      const { scope } = await bootCore(
        dataDir,
        memoryFs(),
        {},
        {
          sqlite: () => persistence.store.sqlite(),
          goalSession,
          budgetBroadcast: broadcast,
          conversationStack: fakeConversationStack,
          goalServiceSink: (service) => {
            svc = service;
          },
        },
      );
      const face = scope.tryGet<GoalFace>('goal')!;
      const schedFace = scope.tryGet<SchedulerFace>('scheduler')!;
      const row = await svc!.activate({ sessionId: 's-goal5', objective: '终态目标', schedule: 'every:60s' });
      const jobName = `goal-${row.id}`;

      // 池尽停靠 → 前台收工：complete 摘 service 侧登记 + 挂钟 disable 行留史；
      // 插件侧广播 entry 残存（complete 不通知件侧——正是幽灵轮源）
      expect(await face.parkIfBudgetExhausted(row.id)).toBe(true);
      expect(broadcast.size()).toBe(1);
      const done = await svc!.complete(row.id, '前台已收工');
      expect(done.status).toBe('completed');
      expect(svc!.isParkedForBudget(row.id)).toBe(false);
      expect(schedFace.service.getJob(jobName)?.enabled).toBe(false);

      // 电平翻真：陈旧 entry 触发——失效门收口。修前红锚：无门对终态 goal 会话
      // 注入「请继续推进当前目标」幽灵轮（goalScopeFor 已 undefined 纯后台空转）
      affordOk = true;
      await until(() => broadcast.size() === 0);
      expect(submits).toHaveLength(0); // 主锁：零幽灵 submit（修前 1 必红）
      expect(schedFace.service.getJob(jobName)?.enabled).toBe(false); // 挂钟行留史不复活（僵尸钟防御）
      expect(svc!.isParkedForBudget(row.id)).toBe(false);
    } finally {
      broadcast.dispose();
      await persistence.close();
    }
  });

  it('goal 唤醒 undefined 自愈重落（sweep12 L3）：submitText 无驱动防御位返回 undefined 后停靠三面重落——isParkedForBudget 复真 + 广播复挂 + 挂钟保持停摆', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-goal6-'));
    dirs.push(dataDir);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, GOAL_MIGRATION, GOAL_APPROVAL_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const session = new SessionLog({ sessionId: 's-goal6' });
    const goalSession: GoalSessionFace = {
      events: (sid) => (sid === 's-goal6' ? session.events() : []),
      length: (sid) => (sid === 's-goal6' ? session.events().length : 0),
      appendPaused: (sid) => {
        if (sid === 's-goal6') session.append('session/paused', { reason: 'budget' });
      },
    };
    // 假 stack 恒返 undefined（无驱动防御位）；首笔 submit 同步落闸电平——锁单笔
    // 观测面（自愈重登记后电平仍真会再触发唤醒续自愈，属收敛行为非本例断言面）
    let affordOk = false;
    const submits: { sessionId: string; source?: string }[] = [];
    const fakeConversationStack = {
      llm: { canAfford: (_tier: string) => affordOk },
      submitText: (sessionId: string, _text: string, opts?: { source?: string }) => {
        submits.push({ sessionId, source: opts?.source });
        affordOk = false; // 同步落闸（电平判防第二笔——确定性收死）
        return undefined;
      },
    } as unknown as ConversationStack;
    const broadcast = createBudgetBroadcast({ canAfford: () => affordOk, pollMs: 5 });
    let svc: GoalService | undefined;
    try {
      const { scope } = await bootCore(
        dataDir,
        memoryFs(),
        {},
        {
          sqlite: () => persistence.store.sqlite(),
          goalSession,
          budgetBroadcast: broadcast,
          conversationStack: fakeConversationStack,
          goalServiceSink: (service) => {
            svc = service;
          },
        },
      );
      const face = scope.tryGet<GoalFace>('goal')!;
      const schedFace = scope.tryGet<SchedulerFace>('scheduler')!;
      const row = await svc!.activate({ sessionId: 's-goal6', objective: '自愈目标', schedule: 'every:60s' });
      const jobName = `goal-${row.id}`;

      // 池尽停靠：三面齐落
      expect(await face.parkIfBudgetExhausted(row.id)).toBe(true);
      expect(broadcast.size()).toBe(1);
      expect(schedFace.service.getJob(jobName)?.enabled).toBe(false);

      // 电平翻真 → 唤醒 → submitText undefined：修前三处登记已摘光即终点（「保持
      // 暂停」名不副实——自动恢复链全灭）；修后自愈重落登记（fire-and-forget）
      affordOk = true;
      await until(() => submits.length === 1);

      // 自愈重落（有界轮询等落——修前红锚：无自愈恒 false 超时红）
      await until(() => svc!.isParkedForBudget(row.id) === true, 1500);
      expect(broadcast.size()).toBe(1); // 广播登记复挂（下一电平翻真可再唤醒——链未灭）
      expect(schedFace.service.getJob(jobName)?.enabled).toBe(false); // 挂钟保持停摆（durable 面不虚复活）
      expect(submits).toHaveLength(1); // 落闸后零第二笔 submit
    } finally {
      broadcast.dispose();
      await persistence.close();
    }
  });

  // ── L4-1 boot 重挂腿（04 §5 停靠登记 daemon 重启恢复律——2026-10-07 定谳）──
  it('goal L4-1 boot 重挂主径：active 行 + 尾词 session/paused(budget) + 挂钟 disabled → 装载即重建三处登记；boot 只登记不 submit，电平翻真才唤醒', async () => {
    const rig = await bootReparkRig({
      goalId: 'g-repark-main',
      events: [
        ['turn/start', {}],
        ['user/message', '推进目标'],
        ['llm/usage', {}], // 审计词（回扫跳过集——压在 paused 之前）
        ['session/paused', { reason: 'budget' }], // 尾词 = durable 停靠真源
      ],
      jobRowEnabled: false, // 挂钟行 disabled（前进程停靠时落的）
    });
    try {
      const schedFace = rig.scope.tryGet<SchedulerFace>('scheduler')!;
      const jobName = 'goal-g-repark-main';
      // 修前红锚：无扫描代码 broadcast.register 零调用——size 恒 0（主锁）
      expect(rig.broadcast.size()).toBe(1);
      expect(rig.svc.isParkedForBudget('g-repark-main')).toBe(true); // service 侧 Set 重建
      expect(schedFace.service.getJob(jobName)?.enabled).toBe(false); // 挂钟不虚复活（保持前进程停靠态）
      expect(rig.notified.some((m) => m.includes('重启恢复') && m.includes('已重新登记为预算暂停'))).toBe(true); // 恢复留痕（人工可见）
      // boot 只登记不 submit（唤醒经新事件——05 §4 对端注）：装载完成零提交
      expect(rig.submits).toHaveLength(0);
      // 幂等不重复落词：库中 session/paused 仍恰一笔（纯登记——不复落 durable 词）
      const persisted = rig.persistence.queryEvents({ sessionId: rig.sessionId!, fromSeq: 0, limit: 100 });
      expect(persisted.events.filter((e) => e.type === 'session/paused')).toHaveLength(1);

      // 唤醒 entry 真身核验：电平翻真 → watcher 唤醒 → submit（budget-extended
      // 唤醒轮车道位齐）→ 收口复活挂钟 + 双侧摘登记
      rig.afford(true);
      await until(() => rig.submits.length === 1);
      expect(rig.submits[0]).toMatchObject({
        sessionId: rig.sessionId,
        source: 'budget-extended',
        backgroundWake: true,
        backgroundLane: true,
      });
      rig.pending.shift()!({ status: 'completed' });
      await until(() => schedFace.service.getJob(jobName)?.enabled === true); // reviveClock
      expect(rig.svc.isParkedForBudget('g-repark-main')).toBe(false);
    } finally {
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('goal L4-1 反例三连：enabled=1（人工接管在途）/ 无挂钟行（从未起拍）/ 尾词 turn/end（run 进行中重启翻尾）——皆不重挂零登记', async () => {
    // 反例①：挂钟行 enabled=1——manual wake 人工接管在途/活钟自愈，boot 不夺驾
    const rigA = await bootReparkRig({
      goalId: 'g-repark-a',
      events: [['session/paused', { reason: 'budget' }]],
      jobRowEnabled: true,
    });
    // 反例②：无挂钟行——从未起拍 / abandon 终态清账删行，无 durable 停靠事实
    const rigB = await bootReparkRig({
      goalId: 'g-repark-b',
      events: [['session/paused', { reason: 'budget' }]],
    });
    // 反例③：尾词非 paused（诚实边界①——run 进行中重启，翻尾漏挂不误恢复）
    const rigC = await bootReparkRig({
      goalId: 'g-repark-c',
      events: [
        ['session/paused', { reason: 'budget' }],
        ['turn/start', {}],
        ['user/message', '唤醒轮进行中'],
        ['turn/end', { reason: 'completed' }], // 尾词 = turn/end
      ],
      jobRowEnabled: false,
    });
    try {
      for (const rig of [rigA, rigB, rigC]) {
        expect(rig.broadcast.size()).toBe(0); // 零登记
        expect(rig.submits).toHaveLength(0); // 零提交
      }
      expect(rigA.svc.isParkedForBudget('g-repark-a')).toBe(false);
      expect(rigB.svc.isParkedForBudget('g-repark-b')).toBe(false);
      expect(rigC.svc.isParkedForBudget('g-repark-c')).toBe(false);
      // 反例①挂钟位不被触碰（保持 enabled=1 人工接管态）
      const schedA = rigA.scope.tryGet<SchedulerFace>('scheduler')!;
      expect(schedA.service.getJob('goal-g-repark-a')?.enabled).toBe(true);
    } finally {
      for (const rig of [rigA, rigB, rigC]) {
        rig.broadcast.dispose();
        await rig.persistence.close();
      }
    }
  });

  it('goal L4-1 审计词压尾仍命中：paused 后跟 llm/usage + compaction 词——回扫跳过审计词封闭集后命中 paused（与 obs-b 射界分立的本处判据）', async () => {
    const rig = await bootReparkRig({
      goalId: 'g-repark-audit',
      events: [
        ['turn/start', {}],
        ['session/paused', { reason: 'budget' }],
        ['llm/usage', {}], // 审计词（跳过）
        ['compaction/skip', {}], // 审计词（跳过——压缩族词落账不改停靠事实）
      ],
      jobRowEnabled: false,
    });
    try {
      expect(rig.broadcast.size()).toBe(1); // 命中——三处登记重建
      expect(rig.svc.isParkedForBudget('g-repark-audit')).toBe(true);
      expect(rig.submits).toHaveLength(0); // 只登记不提交
    } finally {
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  // ── 中性词行 / 决定行（03 §10.8 obs-b 例外注行尾批注④ + 04 §5 L4-1 行尾批注——boot 侧按「状态由状态决定词
  //    定档」同一补集规则取中性事件；goal 侧与 issue 侧两表共用行源）：与 obs 侧 plugins/obs/session-view.test.ts
  //    「粗状态一般形」中性事件行逐字同表（前 16 行；自定义词行两侧各取测试件内可达形——本侧是已注册词、obs 侧
  //    是合成词；obs 上下文行——llm/retry{scheduled} 与审批对两腿——在 boot 侧皆中性〔停靠态不受重试与审批对
  //    影响〕，故入本表中性行，共 19 行）。两侧不共享谓词（boot 侧 = isReparkNeutralWord 事件级判据；obs 侧 =
  //    scanBackForState 内判档），各立同表锁——任一侧改集即红、逼两侧对表。每行 c：会话词序
  //    〔turn/start, session/paused(budget), c〕→ 中性 → 回扫越过命中 paused；非中性 → 首个非中性词定档
  //    （user/message = issue 第二形判 source；turn 体词 = 非停靠形）。──
  const REPARK_NEUTRAL_ROWS: ReadonlyArray<readonly [string, unknown]> = [
    ['llm/usage', {}],
    ['llm/usage', { callId: 'probe:x' }],
    ['compaction/start', { reason: 'threshold' }],
    ['compaction/surface', { summarySeq: 1 }],
    ['compaction/end', { reason: 'completed' }],
    ['compaction/skip', { gate: 'cooldown' }],
    ['compaction/fallback', { source: 'host', stage: 'rejected', error: 'x' }],
    ['user/message', { content: '摘要', source: 'compaction' }],
    // 重试各相（scheduled 相在 boot 侧亦中性——与 obs 侧上下文行不同）
    ['llm/retry', { phase: 'aborted' }],
    ['llm/retry', { phase: 'exhausted' }],
    ['llm/retry', { phase: 'scheduled' }],
    // 审批对两腿中性
    ['approval/asked', { approvalId: 'ap-1', summary: '写 x' }],
    ['approval/decided', { approvalId: 'ap-1', decision: 'unavailable', source: 'timeout' }],
    // 闲态宿主词（非 turn 体核心词——按「非 turn 体事件 − 状态词」取）
    ['sandbox/mode', { mode: 'read-only' }],
    ['session/thinking-level', { level: 'high' }],
    ['session/model', { model: 'p/m' }],
    ['session/notice', { level: 'info', text: 'n' }],
    ['session/review', { findings: [] }],
    // 已注册自定义词（插件扩展词——非 turn 体词自动入中性集；obs 侧同表对应行是合成词 custom/word）
    [PROBE_CUSTOM_EVENT_TYPE, { probe: true }],
  ];
  /** 非中性行（首词即定档——user/message 在 goal 侧无第二形、issue 侧按 source 判；回合体词 = 非停靠形） */
  const REPARK_DECIDED_ROWS: ReadonlyArray<readonly [string, unknown]> = [
    ['user/message', { content: '唤醒', source: 'budget-extended' }],
    ['user/message', { content: '问', source: 'user' }],
    ['user/message', { content: '修 issue', source: 'plugin:core:issue' }],
    ['user/message', { content: '问' }],
    ['user/message', { content: '问', source: 'Compaction' }],
    ['turn/start', {}],
    ['turn/end', { reason: 'completed' }],
    ['request/header', { config: { model: 'm' } }],
    ['assistant/message', { content: [{ type: 'text', text: 'a' }], stopReason: 'stop' }],
    ['tool/call', { toolCallId: 't1', name: 'read' }],
    ['tool/result', { toolCallId: 't1', content: 'ok' }],
    ['todo/write', { items: [] }],
    ['gate/decision', { toolCallId: 't1', decision: 'allow', reason: 'ok' }],
    // 分叉种子边界非中性——分叉子会话不继承父会话的停靠登记，扫描遇之即止（03 §10.8 obs-b 例外注行尾批注④）
    ['session/end-seed', {}],
  ];
  describe('中性词同集真值表（boot 侧——与 obs 侧中性行逐字同表）', () => {
    // session/paused(budget) 行在 boot 侧是停靠形本身 → 命中（不回扫）——单列一锁，不入决定行循环
    const rigOf = (goalId: string, events: Array<[string, unknown]>) =>
      bootReparkRig({
        goalId,
        events: [['turn/start', {}], ['session/paused', { reason: 'budget' }], ...events],
        jobRowEnabled: false,
      });
    it.each(REPARK_NEUTRAL_ROWS.map((c) => [c[0], JSON.stringify(c[1])] as const))(
      '中性：%s %s → 回扫越过命中 paused → 三处登记重建（闲态宿主词修前红：零登记）',
      async (type, data) => {
        const goalId = `g-repark-tt-a-${type.replace(/\//g, '-')}`;
        const rig = await rigOf(goalId, [[type, JSON.parse(data)]]);
        try {
          expect(rig.broadcast.size()).toBe(1);
          expect(rig.svc.isParkedForBudget(goalId)).toBe(true);
          expect(rig.reads).toEqual({ queries: 1, rows: 3 }); // 3 词会话：一段读全（segmentTop + 1 = 3）、不超读
        } finally {
          rig.broadcast.dispose();
          await rig.persistence.close();
        }
      },
    );
    it.each(REPARK_DECIDED_ROWS.map((c) => [c[0], JSON.stringify(c[1])] as const))(
      '非中性：%s %s → 首个非中性词非停靠形 → 零登记',
      async (type, data) => {
        const goalId = `g-repark-tt-n-${type.replace(/\//g, '-')}`;
        const rig = await rigOf(goalId, [[type, JSON.parse(data)]]);
        try {
          expect(rig.broadcast.size()).toBe(0);
          expect(rig.svc.isParkedForBudget(goalId)).toBe(false);
          expect(rig.reads).toEqual({ queries: 1, rows: 3 });
        } finally {
          rig.broadcast.dispose();
          await rig.persistence.close();
        }
      },
    );
    it('尾词即停靠词 session/paused(budget)（非中性、不入回扫）→ 命中', async () => {
      const rig = await rigOf('g-repark-tt-paused-tail', [['session/paused', { reason: 'budget' }]]);
      try {
        expect(rig.broadcast.size()).toBe(1);
        expect(rig.svc.isParkedForBudget('g-repark-tt-paused-tail')).toBe(true);
      } finally {
        rig.broadcast.dispose();
        await rig.persistence.close();
      }
    });
  });

  it('goal L4-1 boot 重挂（中性事件）：停靠 → 审计词与闲态宿主词混排压尾（llm/usage → session/model → compaction/skip）→ 回扫越过命中 paused（修前红：止于 session/model 零登记）', async () => {
    const rig = await bootReparkRig({
      goalId: 'g-repark-neutral-mixed',
      events: [
        ['turn/start', {}],
        ['assistant/message', { content: [], stopReason: 'stop' }],
        ['turn/end', { reason: 'completed' }],
        ['session/paused', { reason: 'budget' }],
        ['llm/usage', {}],
        ['session/model', { model: 'p/m2' }],
        ['compaction/skip', { gate: 'cooldown' }],
      ],
      jobRowEnabled: false,
    });
    try {
      expect(rig.broadcast.size()).toBe(1);
      expect(rig.svc.isParkedForBudget('g-repark-neutral-mixed')).toBe(true);
      expect(rig.submits).toHaveLength(0); // 只登记不提交
    } finally {
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('goal L4-1 boot 重挂（中性事件）：停靠 → 唤醒消息（budget-extended）→ 块 → 闲态词 → 不命中（唤醒已消费、非停靠形——不变锁）', async () => {
    const rig = await bootReparkRig({
      goalId: 'g-repark-neutral-woken',
      events: [
        ['turn/start', {}],
        ['session/paused', { reason: 'budget' }],
        ['user/message', { content: '预算恢复续跑', source: 'budget-extended' }],
        ['compaction/start', { reason: 'threshold' }],
        ['compaction/end', { reason: 'completed' }],
        ['session/model', { model: 'p/m2' }],
      ],
      jobRowEnabled: false,
    });
    try {
      expect(rig.broadcast.size()).toBe(0);
      expect(rig.svc.isParkedForBudget('g-repark-neutral-woken')).toBe(false);
    } finally {
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('goal L4-1 boot 重挂（中性事件）：停靠 → 新 run 的 turn 体事件 → 其后闲态词 → 不命中（不变锁）', async () => {
    const rig = await bootReparkRig({
      goalId: 'g-repark-neutral-newrun',
      events: [
        ['turn/start', {}],
        ['session/paused', { reason: 'budget' }],
        ['turn/start', {}],
        ['assistant/message', { content: [], stopReason: 'stop' }],
        ['turn/end', { reason: 'completed' }],
        ['session/model', { model: 'p/m2' }],
      ],
      jobRowEnabled: false,
    });
    try {
      expect(rig.broadcast.size()).toBe(0);
      expect(rig.svc.isParkedForBudget('g-repark-neutral-newrun')).toBe(false);
    } finally {
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('goal L4-1 回扫边界（中性词混排：llm/usage 与 session/model 交替）：距尾 95 / 2,047 命中、2,048 出帽不命中', async () => {
    const neutralWords = (count: number): Array<[string, unknown]> => {
      const words: Array<[string, unknown]> = [];
      for (let i = 0; i < count; i += 1)
        words.push(i % 2 === 0 ? ['llm/usage', {}] : ['session/model', { model: `p/m${i}` }]);
      return words;
    };
    const rigWith = (auditCount: number, goalId: string) =>
      bootReparkRig({
        goalId,
        events: [['session/paused', { reason: 'budget' }], ...neutralWords(auditCount)],
        jobRowEnabled: false,
      });
    const rig95 = await rigWith(95, 'g-repark-neutral-seg-95');
    const rigCap = await rigWith(2_047, 'g-repark-neutral-cap-hit');
    const rigMiss = await rigWith(2_048, 'g-repark-neutral-cap-miss');
    try {
      for (const [rig, goalId] of [
        [rig95, 'g-repark-neutral-seg-95'],
        [rigCap, 'g-repark-neutral-cap-hit'],
      ] as const) {
        expect(rig.broadcast.size(), goalId).toBe(1);
        expect(rig.svc.isParkedForBudget(goalId), goalId).toBe(true);
      }
      expect(rigMiss.broadcast.size()).toBe(0);
      expect(rigMiss.svc.isParkedForBudget('g-repark-neutral-cap-miss')).toBe(false);
    } finally {
      for (const rig of [rig95, rigCap, rigMiss]) {
        rig.broadcast.dispose();
        await rig.persistence.close();
      }
    }
  });

  it('goal L4-1 boot 回扫读耗与段读行数（段读对 seq 区间精确、帽 = 精确的累计中性事件数、末段按实际行数取）：审计词混排与中性词混排同读——3 词 1 读 3 行 / 200 词 3 读 200 行 / 300 词 4 读 300 行；距尾 300 的形 4 读 302 行；帽尽形 22 读 2,048 行；段外行恒 0、读行数去重后 = 应读', async () => {
    const mixOf =
      (kind: 'audit' | 'neutral') =>
      (count: number): Array<[string, unknown]> => {
        const words: Array<[string, unknown]> = [];
        for (let i = 0; i < count; i += 1)
          words.push(
            i % 2 === 0
              ? ['llm/usage', {}]
              : kind === 'audit'
                ? ['compaction/skip', { gate: 'cooldown' }]
                : ['session/model', { model: `p/m${i}` }],
          );
        return words;
      };
    const auditWords = mixOf('audit');
    const neutralWords = mixOf('neutral');
    const parked = ['session/paused', { reason: 'budget' }] as [string, unknown];
    const forms: Array<{
      name: string;
      words: Array<[string, unknown]>;
      expect: { queries: number; rows: number };
      hit: boolean;
    }> = [
      {
        name: '审计词混排 3 词',
        words: [['turn/start', {}], parked, ['llm/usage', {}]],
        expect: { queries: 1, rows: 3 },
        hit: true,
      },
      // 200 词（turn/start@0, paused@1, 审计 2..199）：首段〔104..199〕96 行皆中性 → 第二段〔8..103〕96 行皆中性
      // → 第三段 size = min(96, 帽余, 8) = 8 →〔0..7〕命中 paused@1 → 3 读 200 行（恰读全、不超读）
      {
        name: '审计词混排 200 词',
        words: [['turn/start', {}], parked, ...auditWords(198)],
        expect: { queries: 3, rows: 200 },
        hit: true,
      },
      // 300 词（paused@1 + 审计 2..299）：段长 96 → 96 + 96 + 96 + 12（segmentTop + 1 = 12）= 300 行 4 读
      {
        name: '审计词混排 300 词',
        words: [['turn/start', {}], parked, ...auditWords(298)],
        expect: { queries: 4, rows: 300 },
        hit: true,
      },
      {
        name: '中性词混排 3 词',
        words: [['turn/start', {}], parked, ['session/model', { model: 'p/m' }]],
        expect: { queries: 1, rows: 3 },
        hit: true,
      },
      {
        name: '中性词混排 200 词',
        words: [['turn/start', {}], parked, ...neutralWords(198)],
        expect: { queries: 3, rows: 200 },
        hit: true,
      },
      {
        name: '中性词混排 300 词',
        words: [['turn/start', {}], parked, ...neutralWords(298)],
        expect: { queries: 4, rows: 300 },
        hit: true,
      },
      // 距尾 300 的形（paused@1 + 中性词 ×300 = 302 事件）：96 × 3 + 14 = 302 行 4 读——恰读全
      {
        name: '距尾 300 的形（302 事件）',
        words: [['turn/start', {}], parked, ...neutralWords(300)],
        expect: { queries: 4, rows: 302 },
        hit: true,
      },
      // 帽尽形（paused@1 + 中性词 ×2,048）：21 段 × 96 + 末段 32 = 2,048 行 22 读——恰读满帽、零重读 → 窗尽放过
      {
        name: '帽尽形（paused@1 + 2,048 条中性词）',
        words: [['turn/start', {}], parked, ...neutralWords(2_048)],
        expect: { queries: 22, rows: 2_048 },
        hit: false,
      },
    ];
    for (const [index, form] of forms.entries()) {
      const rig = await bootReparkRig({
        goalId: `g-repark-readcost-${index}`,
        events: form.words,
        jobRowEnabled: false,
      });
      try {
        expect(rig.broadcast.size(), form.name).toBe(form.hit ? 1 : 0);
        expect(rig.svc.isParkedForBudget(`g-repark-readcost-${index}`), form.name).toBe(form.hit);
        expect(rig.reads, form.name).toEqual(form.expect);
        expect(rig.range.outOfRange, `${form.name} 段外行`).toBe(0);
        expect(rig.range.seqs.size, `${form.name} 去重行数`).toBe(form.expect.rows); // 读行数去重后 = 应读
      } finally {
        rig.broadcast.dispose();
        await rig.persistence.close();
      }
    }
  });

  it('goal L4-1 会话缺席：warn 指路 /goal wake 与 /goal abandon 两人工道——不炸装配零登记', async () => {
    const rig = await bootReparkRig({
      goalId: 'g-repark-ghost-sess',
      // events 缺席——绑定会话在库中无行（会话缺席形）
      jobRowEnabled: false,
    });
    try {
      expect(rig.broadcast.size()).toBe(0);
      expect(rig.svc.isParkedForBudget('g-repark-ghost-sess')).toBe(false);
      expect(rig.notified.some((m) => m.includes('/goal wake') && m.includes('/goal abandon'))).toBe(true); // warn 双指路（定谳版原文）
    } finally {
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('goal L4-1 回扫边界（分段回扫：不设固定窗——段长 96 逐段向前、防御帽 2,048 条）：paused 距尾 95 / 96 / 2,047 皆命中；距尾 2,048（出帽）不命中——帽尽放过', async () => {
    const wordsWith = (auditCount: number, goalId: string) => {
      const words: Array<[string, unknown]> = [['session/paused', { reason: 'budget' }]];
      for (let i = 0; i < auditCount; i += 1) words.push(['llm/usage', {}]);
      return bootReparkRig({ goalId, events: words, jobRowEnabled: false });
    };
    // 命中三形：距尾 95（首段最后一位）/ 96（第二段首位——定窗 96 头出窗）/ 2,047（帽内最后一位）
    const rigHit95 = await wordsWith(95, 'g-repark-seg-95');
    const rigHit96 = await wordsWith(96, 'g-repark-seg-96');
    const rigHitCap = await wordsWith(2_047, 'g-repark-cap-hit');
    // 不命中形：paused 后 2,048 条 llm/usage——累计审计事件数达防御帽仍无态词 → 放过
    const rigMiss = await wordsWith(2_048, 'g-repark-cap-miss');
    const rigs = [rigHit95, rigHit96, rigHitCap, rigMiss];
    try {
      const hits: Array<[typeof rigHit95, string]> = [
        [rigHit95, 'g-repark-seg-95'],
        [rigHit96, 'g-repark-seg-96'],
        [rigHitCap, 'g-repark-cap-hit'],
      ];
      for (const [rig, goalId] of hits) {
        expect(rig.broadcast.size(), goalId).toBe(1); // 分段回扫接到 paused
        expect(rig.svc.isParkedForBudget(goalId), goalId).toBe(true);
      }
      // 段长 96 钉死：距尾 95 的形 = 停靠词 + 95 条中性词 = 96 事件——恰一段（1 读 96 行）；距尾 96 → 两段（2 读 97 行）
      expect(rigHit95.reads).toEqual({ queries: 1, rows: 96 });
      expect(rigHit96.reads).toEqual({ queries: 2, rows: 97 });
      expect(rigMiss.svc.isParkedForBudget('g-repark-cap-miss')).toBe(false);
      expect(rigMiss.broadcast.size()).toBe(0); // 出帽——放过（帽尽不无限回扫）
    } finally {
      for (const rig of rigs) {
        rig.broadcast.dispose();
        await rig.persistence.close();
      }
    }
  });

  // ── crash-loop 守卫锁（无人值守深化批——04 §5 supervisor 防环连续性定谳③：
  //    bootRecoveryGuard=true（第 K 次短命猝死后第 K+1 轮）= goal 重挂腿整体
  //    诚实跳过——零登记 + warn 指路 /goal wake；守卫判置于全部既有前置 return
  //    之前〔定谳⑥〕，测试替身形亦恒可达）──
  it('goal boot 重挂守卫锁：bootRecoveryGuard=true + 停靠态 goal（尾词 session/paused(budget) + 挂钟 disabled）——零重挂零登记零提交 + warn 固定子串指路 /goal wake；goal 行/挂钟行/尾词全不动', async () => {
    const rig = await bootReparkRig({
      goalId: 'g-guard-main',
      events: [
        ['turn/start', {}],
        ['session/paused', { reason: 'budget' }], // 尾词 = durable 停靠真源（停靠态齐备——守卫外的既有判据全命中形）
      ],
      jobRowEnabled: false,
      bootRecoveryGuard: true, // crash-loop 守卫生效（判后 streak ≥ K 的第 K+1 轮）
    });
    try {
      const schedFace = rig.scope.tryGet<SchedulerFace>('scheduler')!;
      // 修前红锚：无守卫代码三处登记照常重建——broadcast.size() 恒 1（主锁）
      expect(rig.broadcast.size()).toBe(0); // 广播 entry 零登记
      expect(rig.svc.isParkedForBudget('g-guard-main')).toBe(false); // service 侧登记不出现
      expect(rig.submits).toHaveLength(0); // 零提交（本轮不自动恢复）
      // goal 行/挂钟行/尾词全不动（零登记非清账——durable 停靠事实保留）
      expect(schedFace.service.getJob('goal-g-guard-main')?.enabled).toBe(false);
      const persisted = rig.persistence.queryEvents({ sessionId: rig.sessionId!, fromSeq: 0, limit: 100 });
      expect(persisted.events.filter((e) => e.type === 'session/paused')).toHaveLength(1);
      // warn 固定子串（生效留痕 + 人工道指路——守卫非永久态）
      expect(
        rig.notified.some((m) => m.includes('[goal] 重启恢复：连续短命异常退出守卫生效——本轮不自动恢复预算暂停登记')),
      ).toBe(true);
    } finally {
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('goal boot 重挂守卫反例：bootRecoveryGuard=false（槽在场不拦截）——既有扫描照常恢复（零行为回归）', async () => {
    const rig = await bootReparkRig({
      goalId: 'g-guard-off',
      events: [['session/paused', { reason: 'budget' }]],
      jobRowEnabled: false,
      bootRecoveryGuard: false, // 槽在场 false = 不拦截（与缺席同现行行为）
    });
    try {
      expect(rig.broadcast.size()).toBe(1); // 照常重建三处登记
      expect(rig.svc.isParkedForBudget('g-guard-off')).toBe(true);
      expect(rig.notified.some((m) => m.includes('[goal] 重启恢复：连续短命异常退出守卫生效'))).toBe(false); // 守卫 warn 不发射
    } finally {
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  // ── issue 停靠恢复批 boot 扫描（04 §5 停靠登记 daemon 重启恢复律——goal
  //    L4-1 的 issue 侧对偶：durable 登记行 + 尾词两形判据 + 单发唤醒 entry）──
  it('issue 重启恢复主径：登记行 + 尾词 session/paused(budget) → 装载即清痕重登记单发 entry；电平翻真唤醒重入全管线（外联 getIssue → enqueue 正门 → 新 run 持 onParked 写位）', async () => {
    const rig = await issueParkRig({
      rows: [
        {
          repo: 'owner/repo',
          number: 7,
          events: [
            ['turn/start', {}],
            ['user/message', { content: '修 issue', source: 'plugin:core:issue' }],
            ['llm/usage', {}], // 审计词（回扫跳过集——压在 paused 之前）
            ['session/paused', { reason: 'budget' }], // 尾词 = durable 停靠真源
          ],
        },
      ],
    });
    try {
      // 修前红锚：无扫描代码 broadcast.register 零调用——size 恒 0（主锁）
      expect(rig.broadcast.size()).toBe(1);
      expect(
        rig.notified.some((m) => m.includes('重启恢复') && m.includes('已重新登记') && m.includes('自动重入')),
      ).toBe(true); // 恢复留痕
      expect(rig.starts).toHaveLength(0); // 装载只登记不重入（外联零触发）
      expect(rig.fetchCalls).toHaveLength(0);
      expect(rig.registry()).toHaveLength(1); // 存活行保留

      // 电平翻真 → watcher 唤醒单发 entry（自摘 + 单程重入）→ 全管线
      rig.afford(true);
      await until(() => rig.starts.length === 1);
      expect(rig.broadcast.size()).toBe(0); // 单发自摘（不随电平重复触发）
      expect(rig.fetchCalls.some((c) => c === 'GET /repos/owner/repo/issues/7')).toBe(true); // 重入判据外联单取
      expect(rig.starts[0]!.onParkedPresent).toBe(true); // service 注入 onParked 写位（新 run 持未来）
      // started 即清行（新 run 持有未来）+ 终态后登记面恒空
      await until(() => rig.registry().length === 0);
      expect(rig.service().listParked()).toEqual([]);
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('issue 重启恢复第二形尾词：user/message(source=budget-extended)〔shutdown 窗内唤醒注入指纹〕——审计词压尾仍命中', async () => {
    const rig = await issueParkRig({
      rows: [
        {
          repo: 'owner/repo',
          number: 7,
          events: [
            ['session/paused', { reason: 'budget' }],
            ['user/message', { content: '预算恢复续跑', source: 'budget-extended' }], // 前进程唤醒注入落账（进程随后猝死）
            ['llm/usage', {}], // 审计词（跳过）
            ['compaction/skip', {}], // 审计词（跳过）
          ],
        },
      ],
    });
    try {
      expect(rig.broadcast.size()).toBe(1); // 两形指纹皆认——单发 entry 重建
      expect(rig.starts).toHaveLength(0);
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('issue 重启恢复中性词同集真值表（boot 侧——与 goal 侧 / obs 侧中性行逐字同表）：〔turn/start, paused, c〕每行 → 存活（行保留 + 登记）⟺ c 属中性事件或首个非中性词即两形停靠指纹（paused / budget-extended 第二形）；其余非中性尾词 = 清行零登记', async () => {
    // 中性行号 1..19、决定行号 101..114（含 session/end-seed）、paused 尾词行 115——一次装载 34 行同扫（行号即判据键）
    const rowOf = (number: number, c: readonly [string, unknown]) => ({
      repo: 'owner/repo',
      number,
      events: [
        ['turn/start', {}],
        ['session/paused', { reason: 'budget' }],
        [c[0], c[1]],
      ] as Array<[string, unknown]>,
    });
    const pausedRowNumber = 101 + REPARK_DECIDED_ROWS.length;
    const rig = await issueParkRig({
      rows: [
        ...REPARK_NEUTRAL_ROWS.map((c, i) => rowOf(i + 1, c)),
        ...REPARK_DECIDED_ROWS.map((c, i) => rowOf(101 + i, c)),
        rowOf(pausedRowNumber, ['session/paused', { reason: 'budget' }]),
      ],
    });
    try {
      const survivors = rig
        .registry()
        .map((r) => r.number)
        .sort((x, y) => x - y);
      // 存活 = 中性行（1..19）+ 两行「非中性但 boot 侧即停靠指纹」：101 = user/message(source=budget-extended)
      // 〔issue 侧第二形——04 §5 定形注③ shutdown 窗内唤醒注入指纹；goal 侧无此形，同词在 goal 侧零登记〕、
      // 115 = session/paused(budget)〔尾词即停靠形〕；其余非中性行清理（闲态宿主词行修前在清理列）
      expect(survivors).toEqual([...REPARK_NEUTRAL_ROWS.map((_, i) => i + 1), 101, pausedRowNumber]);
      expect(rig.broadcast.size()).toBe(1); // 存活行共用一枚 entry（多行单发律——见「issue 重启恢复多行单发」锁）
      expect(rig.starts).toHaveLength(0);
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('issue 重启恢复（中性事件）：停靠行 + 审计词与闲态宿主词混排压尾（llm/usage → session/model）→ 修前行清理零登记 → 修后存活并重新登记', async () => {
    const rig = await issueParkRig({
      rows: [
        {
          repo: 'owner/repo',
          number: 21,
          events: [
            ['turn/start', {}],
            ['assistant/message', { content: [], stopReason: 'stop' }],
            ['turn/end', { reason: 'completed' }],
            ['session/paused', { reason: 'budget' }],
            ['llm/usage', {}],
            ['session/model', { model: 'p/m2' }],
          ],
        },
      ],
    });
    try {
      expect(rig.registry().map((r) => r.number)).toEqual([21]); // 存活（修前：清行）
      expect(rig.broadcast.size()).toBe(1);
      expect(rig.notified.some((m) => m.includes('重启恢复') && m.includes('已重新登记'))).toBe(true);
      expect(rig.notified.some((m) => m.includes('尾词非停靠形'))).toBe(false);
      expect(rig.starts).toHaveLength(0);
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('issue 重启恢复（中性事件）：停靠 → 唤醒消息 → 块 → 闲态词 → 存活（第二形指纹 budget-extended——goal 侧同词序不命中）', async () => {
    const rig = await issueParkRig({
      rows: [
        {
          repo: 'owner/repo',
          number: 22,
          events: [
            ['session/paused', { reason: 'budget' }],
            ['user/message', { content: '预算恢复续跑', source: 'budget-extended' }],
            ['compaction/start', { reason: 'threshold' }],
            ['compaction/end', { reason: 'completed' }],
            ['session/model', { model: 'p/m2' }],
          ],
        },
      ],
    });
    try {
      expect(rig.registry().map((r) => r.number)).toEqual([22]);
      expect(rig.broadcast.size()).toBe(1);
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('issue 重启恢复（中性事件）：停靠 → 新 run 的 turn 体事件 → 闲态词 → 清行零登记（不变锁）', async () => {
    const rig = await issueParkRig({
      rows: [
        {
          repo: 'owner/repo',
          number: 23,
          events: [
            ['session/paused', { reason: 'budget' }],
            ['turn/start', {}],
            ['assistant/message', { content: [], stopReason: 'stop' }],
            ['turn/end', { reason: 'completed' }],
            ['session/model', { model: 'p/m2' }],
          ],
        },
      ],
    });
    try {
      expect(rig.registry()).toEqual([]);
      expect(rig.broadcast.size()).toBe(0);
      expect(rig.notified.some((m) => m.includes('尾词非停靠形') && m.includes('登记行清理'))).toBe(true);
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  // ── 段内 time 序无关（03 §10.8 obs-b 例外注行尾批注④ + 04 §5 L4-1 行尾批注——每段读出后先按 seq 升序排序
  //    再自尾回溯）。store 段内 `ORDER BY time, session_id, seq`（src/persist/store.ts queryEvents）——时钟
  //    回拨落在停靠词↔唤醒词 / 回合体之间时，回扫自返回数组尾端回溯会先撞见回拨词。真 persist
  //    （append(type, data, { time })）与真 store 同构夹具形读面各一把；回拨落在停靠词↔其前回合体之间
  //    （应命中——修前被回拨词挤出）。──
  describe('boot 回扫段内序无关（时钟回拨落在停靠词两侧）', () => {
    /** 词序（第三位 = 显式 time；任一词带 time 则其余词缺省 1_000 + seq——回拨是相对回拨） */
    type TimedWord = [type: string, data: unknown, time?: number];
    /** 停靠后被唤醒——唤醒词是首个非中性词（goal 无第二形 → 不命中；issue 第二形 → 存活） */
    const wokenAfterPark = (skew: boolean): TimedWord[] => [
      ['turn/start', {}],
      ['session/paused', { reason: 'budget' }, skew ? 9_000 : undefined],
      ['user/message', { content: '预算恢复续跑', source: 'budget-extended' }, skew ? 8_000 : undefined],
      ['llm/usage', {}, skew ? 10_000 : undefined],
    ];
    /** 停靠后新 run 已收场——回合体词是首个非中性词（不命中 / 清行） */
    const newRunAfterPark = (skew: boolean): TimedWord[] => [
      ['turn/start', {}],
      ['session/paused', { reason: 'budget' }, skew ? 9_900 : undefined],
      ['turn/start', {}, skew ? 8_000 : undefined],
      ['assistant/message', { content: [], stopReason: 'stop' }, skew ? 8_500 : undefined],
      ['turn/end', { reason: 'completed' }, skew ? 9_000 : undefined],
      ['llm/usage', {}, skew ? 10_000 : undefined],
    ];
    /** 回拨落在停靠词↔其前回合体之间——停靠词是首个非中性词（命中 / 存活） */
    const skewAroundPark = (skew: boolean): TimedWord[] => [
      ['turn/start', {}, skew ? 8_000 : undefined],
      ['session/paused', { reason: 'budget' }, skew ? 5_000 : undefined],
      ['llm/usage', {}, skew ? 9_000 : undefined],
    ];
    /**
     * 多段形（段读精确区间——04 §5 L4-1 / issue 行尾批注②）：seq 0..96 计量笔（time 缺省 1_000 + seq）· 停靠词@97 ·
     * seq 98..193 计量笔（回拨：time 500——后段时间更早）。fromSeq + limit 形读第二段〔2..97〕时候选集含后段 96 行，
     * 按 time 排序它们占满 LIMIT——停靠词被挤出、重读后段 → 至起点 / 帽仍无态词（goal 不命中 / issue 清行）。
     */
    const laterRowsEarlier: TimedWord[] = Array.from({ length: 97 }, (_, seq): TimedWord => [
      'llm/usage',
      {},
      1_000 + seq,
    ]);
    laterRowsEarlier.push(['session/paused', { reason: 'budget' }, 1_097]);
    for (let seq = 98; seq <= 193; seq += 1) laterRowsEarlier.push(['llm/usage', {}, 500]);
    const forms: Array<{ name: string; words: (skew: boolean) => TimedWord[]; hit: boolean }> = [
      { name: '停靠后被唤醒', words: wokenAfterPark, hit: false },
      { name: '停靠后新 run 已收场', words: newRunAfterPark, hit: false },
      { name: '回拨落在停靠词↔其前回合体之间', words: skewAroundPark, hit: true },
    ];
    for (const readFace of ['persist', 'time-ordered-fake'] as const) {
      it(`goal L4-1 段内序无关（读面 = ${readFace}）：回拨形读数与无回拨对照逐形相同（修前红：回拨形先撞见停靠词）`, async () => {
        // 先收全部读数再断言（修前红证据：一次运行给出逐形读数，不因首形失配截断）
        const readings: Array<{ form: string; skew: boolean; parked: boolean; registrations: number }> = [];
        for (const [index, form] of forms.entries()) {
          for (const skew of [false, true]) {
            const goalId = `g-repark-skew-${index}-${skew ? 'skew' : 'plain'}`;
            const rig = await bootReparkRig({ goalId, events: form.words(skew), jobRowEnabled: false, readFace });
            try {
              readings.push({
                form: form.name,
                skew,
                parked: rig.svc.isParkedForBudget(goalId),
                registrations: rig.broadcast.size(),
              });
            } finally {
              rig.broadcast.dispose();
              await rig.persistence.close();
            }
          }
        }
        expect(
          readings.map((reading) => [reading.form, reading.skew, reading.parked, reading.registrations] as const),
        ).toEqual(
          forms.flatMap((form) => [
            [form.name, false, form.hit, form.hit ? 1 : 0] as const,
            [form.name, true, form.hit, form.hit ? 1 : 0] as const,
          ]),
        );
      });
    }
    it('issue 重启恢复 段内序无关（真 persist）：回拨落在停靠词↔唤醒词 / 回合体之间 → 按 seq 序定档（存活 / 清行）；落在停靠词↔其前回合体之间 → 存活（修前红：清行）', async () => {
      const rig = await issueParkRig({
        rows: [
          { repo: 'owner/repo', number: 31, events: wokenAfterPark(true) }, // seq 序：唤醒词 = 第二形指纹 → 存活（回拨与否同读）
          { repo: 'owner/repo', number: 32, events: newRunAfterPark(true) }, // seq 序：新 run 回合体 → 清行（修前：回拨先撞见停靠词 → 存活）
          { repo: 'owner/repo', number: 33, events: skewAroundPark(true) }, // seq 序：停靠词居首 → 存活（修前：回拨把停靠词挤到后位 → 清行）
          { repo: 'owner/repo', number: 34, events: laterRowsEarlier }, // 多段形：停靠词在第二段首位 → 存活（段读不精确则清行）
        ],
      });
      try {
        expect(rig.registry().map((r) => r.number)).toEqual([31, 33, 34]); // 新 run 回合体行清行；唤醒词行 / 停靠词居首行 / 多段形存活
      } finally {
        rig.restore();
        rig.broadcast.dispose();
        await rig.persistence.close();
      }
    });

    it('goal L4-1 段读精确区间（时钟回拨形·多段）：后段时间更早的行不得把段首行挤出 LIMIT——停靠词在第二段首位仍命中、2 读 192 行、零重读（fromSeq + limit 形重读后段、错过停靠词 → 不命中）', async () => {
      const rig = await bootReparkRig({
        goalId: 'g-repark-skew-segment',
        events: laterRowsEarlier,
        jobRowEnabled: false,
      });
      try {
        expect(rig.svc.isParkedForBudget('g-repark-skew-segment')).toBe(true);
        expect(rig.broadcast.size()).toBe(1);
        expect(rig.reads).toEqual({ queries: 2, rows: 192 }); // 两段各 96 行——无重读
        expect(rig.range.outOfRange).toBe(0);
        expect(rig.range.seqs.size).toBe(192);
      } finally {
        rig.broadcast.dispose();
        await rig.persistence.close();
      }
    });
  });

  // ── 核心词表行为对拍（与 obs 侧 session-view.test.ts「核心词表行为对拍」同形的机械锁）：中性集 =
  //    非 turn 体事件 − 状态词（isInterTurnEvent 单源）——新非 turn 体核心词自动中性；turn 体词（含非载体
  //    user/message）的停靠词后读法逐词列于表，词表新增 turn 体词而读法未补即红。──
  it('boot 核心词表行为对拍：CORE_EVENT_TYPE_NAMES 逐词 × isInterTurnEvent——非 turn 体非状态词自动中性（命中）；turn 体词按表（审批对两腿中性、其余非停靠形）', async () => {
    const dataOf = (type: string): unknown => (type === 'user/message' ? { content: '问' } : {});
    // turn 体词（session.ts TURN_BODY_EVENT_TYPES + 非载体 user/message）居停靠词之后 → 是否重挂命中
    const turnUnitHit: Readonly<Record<string, boolean>> = {
      'user/message': false,
      'turn/start': false,
      'turn/end': false,
      'request/header': false,
      'assistant/message': false,
      'tool/call': false,
      'tool/result': false,
      'todo/write': false,
      'approval/asked': true,
      'approval/decided': true,
      'gate/decision': false,
    };
    const neutralTypes: string[] = [];
    for (const type of CORE_EVENT_TYPE_NAMES) {
      if (type === 'session/paused') continue; // 状态词——尾词即停靠形另有专锁
      // session/end-seed 是非 turn 体的状态词（分叉种子边界）——非中性、非停靠形 → 不命中
      const expected = type === 'session/end-seed' ? false : null;
      const goalId = `g-repark-vocab-${type.replace(/[^a-z]/g, '-')}`;
      const rig = await bootReparkRig({
        goalId,
        events: [
          ['turn/start', {}],
          ['session/paused', { reason: 'budget' }],
          [type, dataOf(type)],
        ],
        jobRowEnabled: false,
      });
      try {
        const parked = rig.svc.isParkedForBudget(goalId);
        if (expected !== null) {
          expect(parked, type).toBe(expected);
        } else if (isInterTurnEvent({ type, data: dataOf(type) })) {
          expect(parked, type).toBe(true); // 非 turn 体非状态词 = 中性 → 回扫越过命中停靠词
          neutralTypes.push(type);
        } else {
          expect(parked, type).toBe(turnUnitHit[type]);
        }
      } finally {
        rig.broadcast.dispose();
        await rig.persistence.close();
      }
    }
    // 词表演进：晚于真值表成表入册的核心非 turn 体词（档位族第四员 session/approval-policy 等）不在表内、
    // 须由本锁逐词覆盖——显式点名，防「行为对拍只跑旧词」的空转
    expect(neutralTypes).toContain('session/approval-policy');
    expect(neutralTypes).toContain('sandbox/mode');
    expect(neutralTypes.length).toBeGreaterThanOrEqual(16); // 核心词表过半是非 turn 体中性词（词表演进的哨兵下界）
  });

  // ── 分叉子会话（03 §10.8 obs-b 例外注行尾批注④——boot 侧重挂回扫 session/end-seed 非中性）：分叉子会话的
  //    durable 日志 = 种子前缀 + end-seed，不继承父会话的停靠登记——边界落在父会话停靠词位（回看器锚在唤醒
  //    消息 / 显式 upToSeq）时扫描遇 end-seed 即止：goal 不命中 / issue 清行；子会话自身其后落
  //    session/paused{budget}（它自己的停靠）照常命中 / 存活。夹具 = 持久会话逐词 append（分叉子会话日志形的
  //    合成替身——真 fork 形的 obs 读数见 session-view.test.ts）。──
  describe('分叉子会话（session/end-seed 非中性）', () => {
    /** 父会话停靠词位边界的子会话词序：前缀末态 = 停靠词，尾 = 分叉种子边界 */
    const CHILD_OF_PARKED: Array<[string, unknown]> = [
      ['turn/start', {}],
      ['assistant/message', { content: [], stopReason: 'stop' }],
      ['turn/end', { reason: 'completed' }],
      ['session/paused', { reason: 'budget' }],
      ['session/end-seed', {}],
    ];
    it('goal L4-1：父会话停靠词位边界的子会话 → 不命中零登记（不变锁——dev 基同读，守 session/end-seed 回中性）；子会话自身其后停靠 → 命中（不变锁）', async () => {
      const childRig = await bootReparkRig({
        goalId: 'g-repark-fork-child',
        events: CHILD_OF_PARKED,
        jobRowEnabled: false,
      });
      const selfParkedRig = await bootReparkRig({
        goalId: 'g-repark-fork-self',
        events: [...CHILD_OF_PARKED, ['session/paused', { reason: 'budget' }]],
        jobRowEnabled: false,
      });
      try {
        expect(childRig.broadcast.size()).toBe(0);
        expect(childRig.svc.isParkedForBudget('g-repark-fork-child')).toBe(false);
        expect(selfParkedRig.broadcast.size()).toBe(1);
        expect(selfParkedRig.svc.isParkedForBudget('g-repark-fork-self')).toBe(true);
      } finally {
        childRig.broadcast.dispose();
        await childRig.persistence.close();
        selfParkedRig.broadcast.dispose();
        await selfParkedRig.persistence.close();
      }
    });
    it('issue 重启恢复：父会话停靠词位边界的子会话 → 清行（不变锁——dev 基同读，守 session/end-seed 回中性）；子会话自身其后停靠 → 存活（不变锁）', async () => {
      const rig = await issueParkRig({
        rows: [
          { repo: 'owner/repo', number: 51, events: CHILD_OF_PARKED },
          { repo: 'owner/repo', number: 52, events: [...CHILD_OF_PARKED, ['session/paused', { reason: 'budget' }]] },
        ],
      });
      try {
        expect(rig.registry().map((r) => r.number)).toEqual([52]); // 51 清行；52 存活
        expect(rig.broadcast.size()).toBe(1);
      } finally {
        rig.restore();
        rig.broadcast.dispose();
        await rig.persistence.close();
      }
    });
  });

  // ── 停靠词后落恢复合成 tool/result（登记锁——两侧读数分歧的登记形；合成形的生产不可达性见 03 §10.8
  //    obs-b 例外注行尾批注④：依赖崩溃逃逸不可达三因 + 停靠词只经 onRunSettled〔run 已结算〕落笔——
  //    孤儿 call 的崩溃路径不触发）。boot 侧 tool/result 非中性（回合体词）→ goal 不重挂 / issue 清行；
  //    obs 侧同形读 paused。──
  it('停靠词后落恢复合成 tool/result（合成形——登记锁）：goal 不重挂 / issue 清行（与 obs 侧读 paused 分歧）', async () => {
    const synth: [string, unknown] = [
      'tool/result',
      { toolCallId: 'a', content: 'TOOL_NOT_STARTED: session recovered before completion', error: true },
    ];
    const goalRig = await bootReparkRig({
      goalId: 'g-repark-synth',
      events: [['turn/start', {}], ['turn/end', { reason: 'error' }], ['session/paused', { reason: 'budget' }], synth],
      jobRowEnabled: false,
    });
    const issueRig = await issueParkRig({
      rows: [
        {
          repo: 'owner/repo',
          number: 41,
          events: [
            ['turn/start', {}],
            ['turn/end', { reason: 'error' }],
            ['session/paused', { reason: 'budget' }],
            synth,
          ],
        },
      ],
    });
    try {
      expect(goalRig.broadcast.size()).toBe(0);
      expect(issueRig.registry()).toEqual([]);
    } finally {
      goalRig.broadcast.dispose();
      await goalRig.persistence.close();
      issueRig.restore();
      issueRig.broadcast.dispose();
      await issueRig.persistence.close();
    }
  });

  // ── 压缩块形（04 §5 L4-1 行尾批注回归锁口径）：停靠词之后落块——定窗 20 / 定窗 96 的漏挂形，分段回扫越过段界 ──
  describe('goal L4-1 停靠词后落压缩块（分段回扫越过段界）', () => {
    /** 真块词序（start → 摘要载体 → surface ×N → end）——写位序同压缩件 writeCompaction */
    const blockWords = (surfaces: number): Array<[string, unknown]> => [
      ['compaction/start', { reason: 'threshold' }],
      ['user/message', { content: '摘要', source: 'compaction' }],
      ...Array.from({ length: surfaces }, (): [string, unknown] => [
        'compaction/surface',
        { summarySeq: 1, occludedMessages: 1 },
      ]),
      ['compaction/end', { reason: 'completed' }],
    ];
    /** run 桥接计量笔扇出（每条带计量的 assistant/message 结算后转抄一笔——委派折叠中途越线停靠形 N 大） */
    const bridgingWords = (count: number): Array<[string, unknown]> =>
      Array.from({ length: count }, (_, i): [string, unknown] => ['llm/usage', { callId: `run:s1:${i}`, model: 'm' }]);

    it('停靠 → 手动压缩块（载体 + surface ×3）→ 命中；停靠 → 64 条 surface 的块 → 命中；停靠 → compaction/skip 对照命中（修前红：止于载体 / 定窗 20 零登记）', async () => {
      const forms: Array<{ name: string; events: Array<[string, unknown]> }> = [
        {
          name: '手动压缩块',
          events: [
            ['turn/start', {}],
            ['assistant/message', { content: [], stopReason: 'stop' }],
            ['turn/end', { reason: 'completed' }],
            ['session/paused', { reason: 'budget' }],
            ...blockWords(3),
          ],
        },
        {
          name: '64 条 surface 的块',
          events: [['turn/start', {}], ['session/paused', { reason: 'budget' }], ...blockWords(64)],
        },
        {
          name: 'compaction/skip 对照',
          events: [
            ['turn/start', {}],
            ['session/paused', { reason: 'budget' }],
            ['compaction/skip', { gate: 'cooldown' }],
          ],
        },
      ];
      for (const [index, form] of forms.entries()) {
        const rig = await bootReparkRig({
          goalId: `g-repark-block-${index}`,
          events: form.events,
          jobRowEnabled: false,
        });
        try {
          expect(rig.broadcast.size(), form.name).toBe(1);
          expect(rig.svc.isParkedForBudget(`g-repark-block-${index}`), form.name).toBe(true);
          expect(rig.submits, form.name).toHaveLength(0); // 只登记不提交
        } finally {
          rig.broadcast.dispose();
          await rig.persistence.close();
        }
      }
    });

    it('停靠 → 桥接扇出 ×28 + 摘要计量笔 + 64 条 surface 的块（96 事件）→ 命中（分段回扫越过段界——修前红：零登记）', async () => {
      const events: Array<[string, unknown]> = [
        ['turn/start', {}],
        ['session/paused', { reason: 'budget' }],
        ...bridgingWords(28),
        ['llm/usage', { callId: 'summary:s1', model: 'm' }],
        ...blockWords(64),
      ];
      expect(events.length - 2).toBe(96); // 停靠词之后恰 96 条中性事件
      const rig = await bootReparkRig({ goalId: 'g-repark-block-bridging', events, jobRowEnabled: false });
      try {
        expect(rig.broadcast.size()).toBe(1);
        expect(rig.svc.isParkedForBudget('g-repark-block-bridging')).toBe(true);
      } finally {
        rig.broadcast.dispose();
        await rig.persistence.close();
      }
    });

    it('停靠 → 块 → 新 run 的 turn 体事件 → 不命中；停靠 → 块 → 唤醒消息 → 块 → 不命中（唤醒词是状态词——不变锁）', async () => {
      const newRun = await bootReparkRig({
        goalId: 'g-repark-block-newrun',
        events: [
          ['turn/start', {}],
          ['session/paused', { reason: 'budget' }],
          ...blockWords(3),
          ['turn/start', {}],
          ['turn/end', { reason: 'completed' }],
        ],
        jobRowEnabled: false,
      });
      const woken = await bootReparkRig({
        goalId: 'g-repark-block-woken',
        events: [
          ['turn/start', {}],
          ['session/paused', { reason: 'budget' }],
          ['compaction/skip', { gate: 'cooldown' }],
          ['user/message', { content: '预算恢复续跑', source: 'budget-extended' }],
          ...blockWords(64),
        ],
        jobRowEnabled: false,
      });
      try {
        for (const [rig, goalId] of [
          [newRun, 'g-repark-block-newrun'],
          [woken, 'g-repark-block-woken'],
        ] as const) {
          expect(rig.broadcast.size(), goalId).toBe(0);
          expect(rig.svc.isParkedForBudget(goalId), goalId).toBe(false);
        }
      } finally {
        newRun.broadcast.dispose();
        await newRun.persistence.close();
        woken.broadcast.dispose();
        await woken.persistence.close();
      }
    });
  });

  // ── issue 侧：第二形与载体混排一例 + 载体不得被误认成唤醒消息（04 §5 issue 行尾批注回归锁口径）──
  it('issue 重启恢复：停靠 → 唤醒消息（第二形）→ 含载体与 64 条 surface 的块 → 闲态词 → 存活（载体越过、budget-extended 命中）', async () => {
    const rig = await issueParkRig({
      rows: [
        {
          repo: 'owner/repo',
          number: 24,
          events: [
            ['turn/start', {}],
            ['turn/end', { reason: 'completed' }],
            ['session/paused', { reason: 'budget' }],
            ['user/message', { content: '预算恢复续跑', source: 'budget-extended' }],
            ['compaction/start', { reason: 'threshold' }],
            ['user/message', { content: '摘要', source: 'compaction' }],
            ...Array.from({ length: 64 }, (): [string, unknown] => [
              'compaction/surface',
              { summarySeq: 5, occludedMessages: 1 },
            ]),
            ['compaction/end', { reason: 'completed' }],
            ['session/model', { model: 'p/m2' }],
          ],
        },
      ],
    });
    try {
      expect(rig.registry().map((r) => r.number)).toEqual([24]);
      expect(rig.broadcast.size()).toBe(1);
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('issue 重启恢复：无停靠词、块居尾（摘要载体在块内）→ 清行零登记——载体不得被误认成唤醒消息（不变锁）', async () => {
    const rig = await issueParkRig({
      rows: [
        {
          repo: 'owner/repo',
          number: 25,
          events: [
            ['turn/start', {}],
            ['turn/end', { reason: 'completed' }],
            ['compaction/start', { reason: 'threshold' }],
            ['user/message', { content: '摘要', source: 'compaction' }],
            ['compaction/surface', { summarySeq: 3, occludedMessages: 1 }],
            ['compaction/end', { reason: 'completed' }],
          ],
        },
      ],
    });
    try {
      expect(rig.registry()).toEqual([]);
      expect(rig.broadcast.size()).toBe(0);
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('issue 重启恢复帽边界（中性词混排）：停靠行距尾 2,047 → 存活；2,048 → 出帽窗尽清行', async () => {
    const neutralWords = (count: number): Array<[string, unknown]> => {
      const words: Array<[string, unknown]> = [];
      for (let i = 0; i < count; i += 1)
        words.push(i % 2 === 0 ? ['llm/usage', {}] : ['session/model', { model: `p/m${i}` }]);
      return words;
    };
    const rig = await issueParkRig({
      rows: [
        {
          repo: 'owner/repo',
          number: 26,
          events: [['session/paused', { reason: 'budget' }], ...neutralWords(2_047)],
        },
        {
          repo: 'owner/repo',
          number: 27,
          events: [['session/paused', { reason: 'budget' }], ...neutralWords(2_048)],
        },
      ],
    });
    try {
      expect(rig.registry().map((r) => r.number)).toEqual([26]); // 27 出帽——窗尽按非停靠形清行
      expect(rig.broadcast.size()).toBe(1);
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  // ── 坏行注（03 §10.8 obs-b 例外注行尾批注②——坏 data 行被读面跳过〔warn 留痕〕：不影响段衔接〔衔接位由 seq
  //    定、不由返回行数定〕，坏行恰为态词时读到更早态词）：真 persist + 落库后装载前直改 events 行制造坏 data 行 ──
  describe('boot 回扫坏行注（真 persist）', () => {
    type Db = ReturnType<Persistence['store']['sqlite']>;
    /** 把指定 seq 区间的 data 改成坏 JSON（读面 queryEvents 跳过 + warn） */
    const corruptRanges =
      (ranges: ReadonlyArray<readonly [number, number]>) =>
      (db: Db, sessionId: string): void => {
        for (const [from, to] of ranges) {
          db.prepare('UPDATE events SET data = ? WHERE session_id = ? AND seq BETWEEN ? AND ?').run(
            '{bad',
            sessionId,
            from,
            to,
          );
        }
      };
    const neutralWords = (count: number): Array<[string, unknown]> =>
      Array.from({ length: count }, (_, i): [string, unknown] => ['llm/usage', { callId: `c${i}` }]);

    it('停靠词后一整段（96 行）皆坏行 → 读面给空不致窗尽——续接前段命中停靠词（修前红：零登记）', async () => {
      // seq 0 turn/start · 1 paused · 2..194 中性词（193 行）；坏行 = seq 3..98（恰是第二段——段界〔99..194〕/〔3..98〕/〔0..2〕）
      // 与 seq 100（首段内单行）：第二段读面给空 → 续接第三段〔0..2〕命中停靠词
      const rig = await bootReparkRig({
        goalId: 'g-repark-badrow-segment',
        events: [['turn/start', {}], ['session/paused', { reason: 'budget' }], ...neutralWords(193)],
        jobRowEnabled: false,
        corruptAfterFlush: corruptRanges([
          [3, 98],
          [100, 100],
        ]),
      });
      try {
        expect(rig.svc.isParkedForBudget('g-repark-badrow-segment')).toBe(true);
        expect(rig.broadcast.size()).toBe(1);
        expect(rig.range.outOfRange).toBe(0);
      } finally {
        rig.broadcast.dispose();
        await rig.persistence.close();
      }
    });

    it('帽计已读行数——坏行不耗帽：2,000 条中性行 + 一整段坏行之后的停靠词仍在帽内 → 命中、23 读 2,002 行（帽按段宽计则 2,048 达帽、误放过）', async () => {
      // seq 0 turn/start · 1 paused · 2..97 中性词〔整段改坏〕· 98..2097 中性词（2,000 行）
      const events: Array<[string, unknown]> = [
        ['turn/start', {}],
        ['session/paused', { reason: 'budget' }],
      ];
      for (let i = 0; i < 2_096; i += 1) events.push(['llm/usage', { callId: `c${i}` }]);
      const rig = await bootReparkRig({
        goalId: 'g-repark-badrow-cap',
        events,
        jobRowEnabled: false,
        corruptAfterFlush: corruptRanges([[2, 97]]),
      });
      try {
        expect(rig.svc.isParkedForBudget('g-repark-badrow-cap')).toBe(true);
        expect(rig.broadcast.size()).toBe(1);
        expect(rig.reads).toEqual({ queries: 23, rows: 2_002 }); // 20 段 × 96 + 80 + 0（坏段）+ 2
        expect(rig.range.seqs.size).toBe(2_002);
      } finally {
        rig.broadcast.dispose();
        await rig.persistence.close();
      }
    });

    it('停靠词自身坏行（坏行恰为态词）→ 读到更早态词（回合体词）→ 不命中 / 零登记（数据损坏面——一切读面既有；不变锁）', async () => {
      const rig = await bootReparkRig({
        goalId: 'g-repark-badrow-parked',
        events: [['turn/start', {}], ['session/paused', { reason: 'budget' }], ...neutralWords(5)],
        jobRowEnabled: false,
        corruptAfterFlush: corruptRanges([[1, 1]]),
      });
      try {
        expect(rig.svc.isParkedForBudget('g-repark-badrow-parked')).toBe(false);
        expect(rig.broadcast.size()).toBe(0);
      } finally {
        rig.broadcast.dispose();
        await rig.persistence.close();
      }
    });
  });

  // ── 装配根真栈（03 §10.8 obs-b 例外注行尾批注④ + 04 §5 L4-1 / issue 行尾批注回归锁口径「真栈一例」）：
  //    goal 侧 = 全真装配（assembleHostStack——core 件真装载、真 driver、真压缩件；mock 只停模型层）；
  //    issue 侧 = 真停靠写位 + 真管线 + 真装载扫描（真 createIssueSessionFactory·parkNow 落词、真 IssueService
  //    enqueue → runOne → onParked 落登记行、真 bootCore 装载扫描；GitHub 外联 / worktree / 预算电平走替身）。──
  describe('装配根真栈（重启后重挂）', () => {
    /** 带计量的 faux 终态消息（run 桥接 / 摘要调用经宿主 onUsage 落 llm/usage） */
    const withUsage = (text: string): PiAssistantMessage =>
      ({
        role: 'assistant',
        content: [{ type: 'text', text }],
        usage: { input: 2, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 3 },
        stopReason: 'stop',
        timestamp: 1,
      }) as unknown as PiAssistantMessage;
    const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
    /** 等条件真（有界轮询——停靠链 / 广播 watcher 为异步落账） */
    async function until(cond: () => boolean, ms: number, label: string): Promise<void> {
      const deadline = Date.now() + ms;
      while (!cond()) {
        if (Date.now() > deadline) throw new Error(`测试超时：${label}`);
        await sleep(10);
      }
    }

    it('goal 侧（全真装配）：停靠 → 手动压缩真块 → /model 闲态词 → 重启后重挂命中、广播在册（修前红：boot 后 isParkedForBudget=false、obs 同形读 running）', async () => {
      const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-repark-stack-'));
      const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-repark-stack-ws-'));
      dirs.push(dataDir, workspace);
      /** 全真装配（faux provider；goal 全环服务捕获位；env 控后台日池电平） */
      const assemble = async (env: Record<string, string>) => {
        const faux = fauxProvider({ provider: 'faux-repark-stack', models: [{ id: 'm1' }] });
        const validReparkText = [
          '1. 任务概述：推进了一步——整理当前 goal 会话的任务背景、停靠原因与边界条件，便于重启后重挂。',
          '2. 关键决策：维持停靠会话在手动压缩与闲态词落账后重启重挂仍命中，obs 尾条回扫判定保持一致。',
          '3. 未竟事项：核对 session/paused 之后的 llm/usage、压缩四件块与 session/model 事件序列完整。',
          '4. 工具与文件痕迹：已检查 goal 服务停靠登记、压缩服务手动路与持久化重开恢复路径。',
          '5. 下一步建议：继续验证重启后广播与重挂命中断言并复核全仓门禁，确保改动干净可追溯。',
          '附注：本测试正文严格遵循五段结构与最小长度下限要求，逐字保留关键上下文要点、路径标识与验证目标，避免冗余复述历史原文，确保连续压缩后语义连贯且满足质量闸校验。补充核对记录：上下文触发双条件公式组、输出预留扣减、窗口护栏、摘要四拒质量闸、连续失败指数冷却及强制截断最旧轮次降级路均按既定规范保持一致性，本夹具正文满足五段结构与最小字符下限要求。扩展校验记录：上述五段结构覆盖任务背景、关键决策、未竟事项、工具与文件痕迹以及下一步行动建议，全文长度稳定高于过短拒阈值五百字符且远低于产物两倍预算防线，可用于全真装配链路稳定回归验证。',
        ].join('\n');
        faux.setResponses(Array.from({ length: 80 }, () => () => withUsage(validReparkText)));
        let serviceRef: GoalService | undefined;
        const assembly = await assembleHostStack({
          runtime: { dataDir },
          noPlugins: false,
          debug: false,
          version: 'test',
          providers: [faux.provider],
          model: 'faux-repark-stack/m1',
          goalServiceSink: (service) => {
            serviceRef = service;
          },
          env,
        });
        if (!assembly.ok) throw new Error(`装配失败：${assembly.message}`);
        if (serviceRef === undefined) throw new Error('goal 全环服务未捕获');
        return { assembly, service: serviceRef, shutdown: () => assembly.runtime.shutdown() };
      };
      // ── 首进程：关后台日池（canAfford 恒 false——停靠后广播不唤醒，尾形不被唤醒轮扰动）──
      const first = await assemble({ BERRY_AGENT_BACKGROUND_BUDGET_TOKENS: '0' });
      let sessionId = '';
      let goalId = '';
      let obsLive = '';
      try {
        ({ sessionId } = first.assembly.stack.manager.create({ workspaceRoot: workspace }));
        const row = await first.service.activate({
          sessionId,
          objective: '真栈锁目标',
          schedule: 'every:30m',
          budgetMessagesCap: 5,
        });
        goalId = row.id;
        // 压缩配置（装载窗口内经插件席位面）：阈值路全程不触发、tail 保留 2 条、零冷却
        const face = first.assembly.stack.compactionSlots.bindForPlugin({
          pluginId: 'test-repark-stack',
          inLoadWindow: () => true,
        });
        face.setConfig({ thresholdRatio: 10, cooldownMs: 0, tailKeep: 2 });
        for (const text of ['推进一', '推进二', '推进三', '推进四', '推进五']) {
          expect((await first.assembly.stack.submitText(sessionId, text, { source: 'user' }))?.status).toBe(
            'completed',
          );
        }
        // run₆：复验刹停（零模型请求）收口 → 现判停靠（parkGoalForBudget 全链——生产写位 appendPaused）
        expect((await first.assembly.stack.submitText(sessionId, '继续推进', { source: 'user' }))?.status).toBe(
          'completed',
        );
        await until(() => first.service.isParkedForBudget(goalId), 6_000, 'goal 停靠登记');
        const log = first.assembly.stack.driverOf(sessionId)!.session;
        await until(() => log.events().some((e) => e.type === 'session/paused'), 6_000, '停靠词落账');
        await sleep(80); // 结算链（钩子派发段）收尾——手动压缩在干净的调用上下文起跑
        const pauseSeq = log.events().findIndex((e) => e.type === 'session/paused');
        // 手动压缩（生产写位 compactNow——真块：摘要计量笔 + start / 载体 / surface / end）
        expect(await first.assembly.stack.compaction.compactNow(log)).toBe('compacted');
        setSessionModel(log, 'faux-repark-stack/m1'); // /model 生产写位（session-model.ts setSessionModel）
        const tailTypes = log
          .events()
          .slice(pauseSeq)
          .map((e) => e.type);
        expect(tailTypes.slice(0, 2)).toEqual(['session/paused', 'llm/usage']);
        expect(tailTypes.slice(2, -1)).toEqual([
          'compaction/start',
          'user/message',
          'compaction/surface',
          'compaction/end',
        ]);
        expect(tailTypes.at(-1)).toBe('session/model');
        await first.assembly.runtime.persistence.flush();
        // 尾形的 obs 读面（同一真栈的生产读面——TUI / webui 消费的同一实例）：修前 running → 修后 paused
        obsLive = first.assembly.stack.sessionView.trace(sessionId).live;
      } finally {
        await first.shutdown();
      }
      // ── 重启：同 dataDir 重装配、开池（电平翻真——重挂登记后广播可唤醒）──
      const second = await assemble({});
      try {
        const parkedAtBoot = second.service.isParkedForBudget(goalId); // 装载期同步读数——广播 watcher 首拍之前
        const persistence = second.assembly.runtime.persistence;
        const durableTail = persistence.queryEvents({ sessionId, fromSeq: 0, limit: 500 }).events;
        const tailSeq = durableTail.at(-1)?.seq ?? -1;
        let woke = false;
        for (const deadline = Date.now() + 8_000; Date.now() <= deadline && !woke;) {
          woke = persistence
            .queryEvents({ sessionId, fromSeq: tailSeq + 1, limit: 50 })
            .events.some((e) => e.type === 'user/message');
          if (!woke) await sleep(20);
        }
        expect(parkedAtBoot, '重启后重挂命中').toBe(true);
        expect(woke, '广播在册——预算恢复后唤醒消息落账').toBe(true);
        expect(obsLive, '尾形的 obs 读面').toBe('paused');
      } finally {
        await second.shutdown();
      }
    }, 90_000);

    it('issue 侧（真停靠写位 + 真管线 + 真装载扫描）：起跑前池尽停靠 → 块 → /model 闲态词 → 重启后存活并重新登记、预算恢复后重入（修前红：登记行当「尾词非停靠形」清掉）', async () => {
      const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-ipark-stack-'));
      const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-ipark-stack-ws-'));
      dirs.push(dataDir, workspace);
      const runtime = createHostRuntime({ dataDir });
      const faux = fauxProvider({ provider: 'faux-ipark-stack', models: [{ id: 'm1' }] });
      faux.setResponses(Array.from({ length: 20 }, () => () => withUsage('ok')));
      const stack = createConversationStack({
        runtime,
        providers: [faux.provider],
        model: 'faux-ipark-stack/m1',
        env: {},
        workspace: () => workspace,
      });
      let affordOk = true; // 预算电平（日池判窄面——可翻旗）
      const goalSession: GoalSessionFace = { events: () => [], length: () => 0, appendPaused: () => undefined };
      const checkpointSession: SessionContextFace = { contextOf: () => undefined };
      const checkpointFork: RewindForkFace = { fork: async () => ({ status: 'forked', sessionId: 'f-ipark-stack' }) };
      const worktree = {
        create: async (req: { name: string }) => ({ name: req.name, path: `/tmp/wt/${req.name}`, branch: req.name }),
        clean: async (req: { name: string }) => ({ name: req.name, path: `/tmp/wt/${req.name}` }),
        list: async () => [],
        diffPatch: async () => '',
        grant: async () => undefined,
        grantedRoots: () => [],
        releaseSession: () => [],
      } as unknown as WorktreeService;
      // GitHub 外联注假（backend 构造期捕获全局 fetch——stub 须先于装载）：单 issue 现取 200、其余 404
      const fetchCalls: string[] = [];
      vi.stubGlobal('fetch', async (url: unknown, init?: { method?: string }) => {
        const path = String(url).replace('https://api.github.com', '');
        fetchCalls.push(`${init?.method ?? 'GET'} ${path}`);
        const single = /^\/repos\/owner\/repo\/issues\/(\d+)$/.exec(path);
        const ok = single !== null;
        const body = ok
          ? {
              number: Number(single![1]),
              title: 't',
              body: 'b',
              labels: [],
              assignees: [],
              state: 'open',
              updated_at: '2026-01-01T00:00:00Z',
              html_url: 'https://github.com/owner/repo/issues/61',
            }
          : {};
        return {
          status: ok ? 200 : 404,
          ok,
          headers: { get: () => null },
          json: async () => body,
        } as unknown as Response;
      });
      const notified: string[] = [];
      const notify = (source: string, message: string): void => {
        if (source === 'issue') notified.push(message);
      };
      /** issue 会话日志读面（装载期冷读窗恒走库读——生产装配同形） */
      const readsOf = (): IssueSessionReadsFace => ({
        queryEvents: (filter) => runtime.persistence.queryEvents(filter),
        getSessionRow: (sid) => runtime.persistence.store.getSessionRow(sid),
      });
      const registry = (): IssueParkedRow[] =>
        (runtime.persistence.store.getStoreState(ISSUE_PARKED_REGISTRY_KEY)?.value as IssueParkedRow[] | undefined) ??
        [];
      const issueYaml = 'plugins:\n  - id: core:issue\n    config:\n      repos:\n        - owner/repo\n';
      let obsLive = '';
      const canAffordIssue = (): { ok: true } | { ok: false; reason: string } =>
        affordOk ? { ok: true } : { ok: false, reason: '日池尽' };
      try {
        // ── 前进程：真停靠写位（createIssueSessionFactory.parkNow）+ 真管线（enqueue → runOne → onParked 落登记行）──
        const broadcast1 = createBudgetBroadcast({ canAfford: () => affordOk, pollMs: 5 });
        const factory = createIssueSessionFactory({
          stack,
          canAfford: () => affordOk,
          warn: () => undefined,
          broadcast: broadcast1,
          pollMs: 5,
        });
        const first = await bootCore(
          dataDir,
          memoryFs({ [join(dataDir, 'enabled.yaml')]: issueYaml }),
          {},
          {
            sqlite: () => runtime.persistence.store.sqlite(),
            issueGithubToken: 'gh-token',
            issueState: runtime.persistence.store,
            issueBudget: { canAffordIssue },
            issueSession: { startHeadless: factory.startHeadless },
            worktree,
            goalSession,
            checkpointSession,
            checkpointFork,
            budgetBroadcast: broadcast1,
            issueSessionReads: readsOf(),
            notify,
          },
        );
        let parkedSessionId = '';
        try {
          const enqueued = first.scope.tryGet<IssueService>('issue')!.enqueue({
            repo: 'owner/repo',
            number: 61,
            title: 't',
            body: 'b',
            labels: [],
            assignees: [],
            state: 'open',
            updatedAt: '2026-01-01T00:00:00Z',
            htmlUrl: 'https://github.com/owner/repo/issues/61',
          });
          expect(enqueued).toMatchObject({ status: 'started' });
          affordOk = false; // 入队后、起跑前日池翻尽——runRound 起跑前池检停靠（parkNow 落词 → onParked 落登记行）
          await until(() => registry().some((r) => r.number === 61), 6_000, '停靠登记行');
          parkedSessionId = registry().find((r) => r.number === 61)!.sessionId;
          const log = stack.manager.open(parkedSessionId).driver.session;
          expect(log.events().map((e) => e.type)).toEqual(['session/paused']); // 起跑前停靠——零模型事件
          // 压缩块（真块对单 run 会话不可达——压缩规划 head 保首个完整 turn；词形与压缩件 writeCompaction 四件
          // 同序经 SessionLog.append 落账）+ 闲态词（/model 生产写位）
          const blockWords: Array<[string, unknown]> = [
            ['compaction/start', { reason: 'threshold' }],
            ['user/message', { content: '摘要', source: 'compaction' }],
            ['compaction/surface', { summarySeq: 1, occludedMessages: 1 }],
            ['compaction/end', { reason: 'completed' }],
          ];
          for (const [type, data] of blockWords) log.append(type, data);
          setSessionModel(log, 'faux-ipark-stack/m1');
          await runtime.persistence.flush();
          const tailTypes = runtime.persistence
            .queryEvents({ sessionId: parkedSessionId, fromSeq: 0, limit: 200 })
            .events.map((e) => e.type);
          expect(tailTypes).toEqual([
            'session/paused',
            'compaction/start',
            'user/message',
            'compaction/surface',
            'compaction/end',
            'session/model',
          ]);
          obsLive = stack.sessionView.trace(parkedSessionId).live; // 尾形的 obs 读面（断言在重启断言之后）
        } finally {
          // 前进程停机：工厂收口（停靠项 resolve paused——retain：登记行保留）→ 件作用域回卷（服务停摆）→ 广播件收口
          factory.dispose();
          await first.scope.dispose();
          broadcast1.dispose();
        }
        // ── 重启：同一库上新装载（唤醒登记面进程内态天然空）——boot 停靠扫描 → 存活并重新登记；预算恢复 → 重入 ──
        const broadcast2 = createBudgetBroadcast({ canAfford: () => affordOk, pollMs: 5 });
        const starts: unknown[] = [];
        const second = await bootCore(
          dataDir,
          memoryFs({ [join(dataDir, 'enabled.yaml')]: issueYaml }),
          {},
          {
            sqlite: () => runtime.persistence.store.sqlite(),
            issueGithubToken: 'gh-token',
            issueState: runtime.persistence.store,
            issueBudget: { canAffordIssue },
            issueSession: {
              startHeadless: async (req) => {
                starts.push(req);
                return {
                  sessionId: `s-ipark-reenter-${starts.length}`,
                  outcome: Promise.resolve({ status: 'completed' as const, messagesUsed: 1, summary: 'done' }),
                };
              },
            },
            worktree,
            goalSession,
            checkpointSession,
            checkpointFork,
            budgetBroadcast: broadcast2,
            issueSessionReads: readsOf(),
            notify,
          },
        );
        try {
          expect(
            registry().map((r) => r.number),
            '停靠行存活',
          ).toEqual([61]);
          expect(broadcast2.size(), '存活行重新登记——单枚预算广播 entry').toBe(1);
          expect(notified.some((m) => m.includes('重启恢复') && m.includes('已重新登记'))).toBe(true);
          expect(notified.some((m) => m.includes('尾词非停靠形'))).toBe(false);
          affordOk = true; // 预算恢复 → 广播唤醒 → reenterParked 单程重入（getIssue 现取 → 入队 → 起 run → 清行）
          await until(() => registry().length === 0 && starts.length === 1, 8_000, '重入起跑');
          expect(fetchCalls).toContain('GET /repos/owner/repo/issues/61');
          expect(obsLive, '尾形的 obs 读面').toBe('paused');
        } finally {
          await second.scope.dispose();
          broadcast2.dispose();
        }
      } finally {
        await runtime.shutdown().catch(() => undefined);
        vi.unstubAllGlobals();
      }
    }, 60_000);
  });

  it('issue 重启恢复反例：尾词 turn/end（run 进行中重启翻尾）——行清理零登记（stale 行防重复投递）', async () => {
    const rig = await issueParkRig({
      rows: [
        {
          repo: 'owner/repo',
          number: 7,
          events: [
            ['session/paused', { reason: 'budget' }],
            ['turn/start', {}],
            ['turn/end', { reason: 'completed' }], // 尾词 = 终态词（前进程唤醒续跑已完成——行是残留）
          ],
        },
      ],
    });
    try {
      expect(rig.broadcast.size()).toBe(0); // 零登记
      expect(rig.registry()).toEqual([]); // 行清理（load-bearing——不清理则每次电平翻真重复投递）
      expect(rig.notified.some((m) => m.includes('尾词非停靠形') && m.includes('登记行清理'))).toBe(true); // 清理留痕
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('issue 重启恢复反例：绑定会话记录不在（已删/归档）——行清理零登记不炸装配', async () => {
    const rig = await issueParkRig({
      rows: [{ repo: 'owner/repo', number: 7, events: 'ghost' }], // sessionId 无会话行
    });
    try {
      expect(rig.broadcast.size()).toBe(0);
      expect(rig.registry()).toEqual([]);
      expect(rig.notified.some((m) => m.includes('会话记录不在') && m.includes('登记行清理'))).toBe(true);
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('issue 重启恢复读面缺席：issueSessionReads 未注入——扫描诚实跳过（行保留零登记），不清不炸', async () => {
    const rig = await issueParkRig({
      omitReads: true,
      rows: [{ repo: 'owner/repo', number: 7, events: [['session/paused', { reason: 'budget' }]] }],
    });
    try {
      expect(rig.broadcast.size()).toBe(0);
      expect(rig.registry()).toHaveLength(1); // 行保留（清理判据唯三径不添第四径）
      expect(rig.notified.some((m) => m.includes('停靠扫描跳过') && m.includes('登记行保留'))).toBe(true); // 诚实缺席留痕
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('issue 重启恢复多行单发：两行共用一枚 entry——唤醒单程全量迭代（存活行重入 + 已删行清理）', async () => {
    const rig = await issueParkRig({
      rows: [
        {
          repo: 'owner/repo',
          number: 7,
          events: [['session/paused', { reason: 'budget' }]],
        },
        {
          repo: 'owner/repo',
          number: 8,
          events: [['session/paused', { reason: 'budget' }]], // #8 外联恒 404（已删形）
        },
      ],
    });
    try {
      expect(rig.broadcast.size()).toBe(1); // 多行恰一枚 entry（单发触发器）
      rig.afford(true);
      await until(() => rig.registry().length === 0); // 单程排干（started 清 + 已删清）
      expect(rig.fetchCalls).toContain('GET /repos/owner/repo/issues/7');
      expect(rig.fetchCalls).toContain('GET /repos/owner/repo/issues/8'); // 两行都被迭代
      expect(rig.starts).toHaveLength(1); // 仅 #7 存活重入（#8 已删清行）
      expect(rig.broadcast.size()).toBe(0); // 自摘
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  // ── crash-loop 守卫锁（无人值守深化批——04 §5 定谳③ issue 面：boot 停靠扫描
  //    跳过 + **登记行保留不清**——清理判据唯三径不添第四径；warn 指路外部活动
  //    重触发；守卫判置于 issueSessionReads 判之前〔定谳⑥〕）──
  it('issue boot 停靠扫描守卫锁：bootRecoveryGuard=true——扫描跳过（登记行原样保留 + bootWakeEntry 零登记 + 外联零触发）+ warn 固定子串', async () => {
    const rig = await issueParkRig({
      rows: [
        {
          repo: 'owner/repo',
          number: 7,
          events: [['session/paused', { reason: 'budget' }]], // 停靠态齐备（守卫外的既有判据全命中形）
        },
      ],
      bootRecoveryGuard: true, // crash-loop 守卫生效
    });
    try {
      // 修前红锚：无守卫代码单发 entry 照常重建——broadcast.size() 恒 1（主锁）
      expect(rig.broadcast.size()).toBe(0); // bootWakeEntry 零登记
      expect(rig.registry()).toHaveLength(1); // dropParked 不调——登记行原样保留（清理判据唯三径不添第四径）
      expect(rig.service().listParked()).toHaveLength(1); // service 侧行面同保
      expect(rig.fetchCalls).toHaveLength(0); // 外联零触发（扫描跳过连带零重入判据）
      expect(rig.starts).toHaveLength(0);
      // warn 固定子串（生效留痕 + 指路轮询/webhook 重触发）
      expect(rig.notified.some((m) => m.includes('[issue] 重启恢复：连续短命异常退出守卫生效——本轮停靠扫描跳过'))).toBe(
        true,
      );
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('issue boot 停靠扫描守卫反例：bootRecoveryGuard=false（槽在场不拦截）——既有扫描照常（零行为回归）', async () => {
    const rig = await issueParkRig({
      rows: [{ repo: 'owner/repo', number: 7, events: [['session/paused', { reason: 'budget' }]] }],
      bootRecoveryGuard: false,
    });
    try {
      expect(rig.broadcast.size()).toBe(1); // 照常登记单发 entry
      expect(rig.notified.some((m) => m.includes('[issue] 重启恢复：连续短命异常退出守卫生效'))).toBe(false);
    } finally {
      rig.restore();
      rig.broadcast.dispose();
      await rig.persistence.close();
    }
  });

  it('goal 主闸二缺席（goalSession 缺席）：件零装载——服务面缺席 + 零工具 + /goal 不注册（scheduler 不连坐）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-ggate-'));
    dirs.push(dataDir);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, GOAL_MIGRATION, GOAL_APPROVAL_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    // sqlite 在场、goalSession 缺席——主闸二独立执法（goalSession 是会话
    // 读面缺席即无 fold 重放源，件整体不装）
    const { scope, boot, commands } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        sqlite: () => persistence.store.sqlite(),
      },
    );
    expect(scope.tryGet('goal')).toBeUndefined();
    expect(boot.tools.definitions().map((d) => d.name)).not.toContain('goal_update');
    expect(commands).not.toContain('goal');
    expect(scope.tryGet('scheduler')).toBeDefined(); // 主闸二不连坐主闸一
    await persistence.close();
  });

  it('checkpoint 件装载全环：gate 捕获（per-run 一 manifest）→ /rewind list/preview/restore 三动词真调（fork 面 + 焦点会话 + 保底拍）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-cpgate-'));
    dirs.push(dataDir);
    // 独立工作区（capture 真 walk/真哈希/真落仓——restore 真恢复）
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-ws-'));
    dirs.push(workspace);
    writeFileSync(join(workspace, 'a.txt'), 'v1');

    const notified: string[] = [];
    // 语境面：可变边界格（closure 内推进——模拟 turn 闭合）+ 工作区锚
    let boundary = 3;
    const checkpointSession: SessionContextFace = {
      contextOf: (sid) => (sid === 's-rew' ? { lastClosedBoundary: boundary, workspaceRoot: workspace } : undefined),
    };
    // fork 面：调用记录桩（restore 第③腿——回执 forked 会话 id）
    const forkCalls: { source: string; upToSeq: number }[] = [];
    const checkpointFork: RewindForkFace = {
      fork: async (source, options) => {
        forkCalls.push({ source, upToSeq: options.upToSeq });
        return { status: 'forked', sessionId: 'fork-1' };
      },
    };
    const { dispatch, commands, commandSpecs } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        checkpointSession,
        checkpointFork,
        focusSessionId: () => 's-rew',
        notify: (source, message) => {
          if (source === 'checkpoint') notified.push(message); // 归因位可辨
        },
      },
    );
    expect(commands).toContain('rewind');

    // gate 真捕获：write 效果 + 会话可解 + 边界推进 → manifest 落仓（真 walk/哈希/blob）
    const fireGate = (effect: 'read' | 'write', sessionId?: string) =>
      dispatch.waterfall<GateInput>('tools_pre_execute', {
        tool: { name: 'probe', effect } as GateInput['tool'],
        args: {},
        toolCallId: `c-${effect}`,
        mutated: false,
        ...(sessionId !== undefined ? { sessionId } : {}),
      });
    await fireGate('write', 's-rew');
    const store = openCheckpointStore(dataDir);
    let manifests = await store.listManifests();
    expect(manifests).toHaveLength(1);
    expect(manifests[0]!.trigger).toBe('mutation');
    expect(manifests[0]!.boundarySeq).toBe(3);
    expect(manifests[0]!.workspaceRoot).toBe(workspace);
    expect(manifests[0]!.files.map((f) => f.path)).toContain('a.txt');

    // per-run 判据：同边界再写不重拍；read 效果不拍；他会话/无会话不拍
    await fireGate('write', 's-rew');
    await fireGate('read', 's-rew');
    await fireGate('write', 's-other');
    await fireGate('write');
    expect(await store.listManifests()).toHaveLength(1);

    // 新 run（turn 闭合边界推进）+ 文件已变异 → 新拍
    boundary = 6;
    writeFileSync(join(workspace, 'a.txt'), 'v2');
    await fireGate('write', 's-rew');
    manifests = await store.listManifests();
    expect(manifests).toHaveLength(2);
    const first = manifests.find((m) => m.boundarySeq === 3)!;

    // /rewind handler 真调：list 按焦点会话工作区锚列点
    const rewindCmd = commandSpecs.find((spec) => spec.name === 'rewind');
    if (rewindCmd === undefined) throw new Error('/rewind 命令不在捕获面');
    await rewindCmd.handler({ raw: 'list', argv: ['list'] });
    expect(notified[notified.length - 1]!).toContain('本工作区共 2 个回退点');

    // preview：零改动对账（当前 v2 vs 快照 v1 → 恢复 1）
    await rewindCmd.handler({ raw: `preview ${first.id}`, argv: ['preview', first.id] });
    expect(notified[notified.length - 1]!).toContain('预览结果（不改动文件）：恢复 1');

    // restore：保底拍 + 文件真恢复 v1 + fork 面（upToSeq = 回退点 seq）
    await rewindCmd.handler({ raw: `restore ${first.id}`, argv: ['restore', first.id] });
    const restoreText = notified[notified.length - 1]!;
    expect(restoreText).toContain('已回退至');
    expect(restoreText).toContain('已新建分支会话 fork-1');
    expect(readFileSync(join(workspace, 'a.txt'), 'utf8')).toBe('v1');
    expect(forkCalls).toEqual([{ source: 's-rew', upToSeq: 3 }]);
    // 保底拍在场（trigger 'pre-rewind'——rewind 自身可回退）+ 计 3 份
    const after = await store.listManifests();
    expect(after.some((m) => m.trigger === 'pre-rewind')).toBe(true);
    expect(after).toHaveLength(3);
  });

  it('checkpoint /rewind 无参（批3）：openRewindPicker 在场 = 开面板——entries 含 manifest 成品行且 actions 闭包真调（修前：无参恒 usage 文本）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-rwpick-'));
    dirs.push(dataDir);
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-rwpick-ws-'));
    dirs.push(workspace);
    writeFileSync(join(workspace, 'a.txt'), 'v1');
    const checkpointSession: SessionContextFace = {
      contextOf: (sid) => (sid === 's-rw3' ? { lastClosedBoundary: 3, workspaceRoot: workspace } : undefined),
    };
    const checkpointFork: RewindForkFace = {
      fork: async () => ({ status: 'forked', sessionId: 'fork-rw3' }),
    };
    // 开面板假件捕获位（修前：DepsForTest/bootCore 无此透传位——cast 保 tsc 干净）
    const opens: Array<{ entries: readonly { id: string; line: string }[]; actions: unknown }> = [];
    const extra = {
      openRewindPicker: (entries: readonly { id: string; line: string }[], actions: unknown): boolean => {
        opens.push({ entries, actions });
        return true;
      },
    };
    const notified: string[] = [];
    const { dispatch, commandSpecs } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        checkpointSession,
        checkpointFork,
        focusSessionId: () => 's-rw3',
        notify: (source, message) => {
          if (source === 'checkpoint') notified.push(message);
        },
        ...extra, // spread 进 coreDeps（excess 不触发——修前不透传即红）
      },
    );
    // gate 真拍一个 manifest（fireGate 同上形——write 效果 + 工作区锚）
    await dispatch.waterfall<GateInput>('tools_pre_execute', {
      tool: { name: 'probe', effect: 'write' } as GateInput['tool'],
      args: {},
      toolCallId: 'c-rw3',
      mutated: false,
      sessionId: 's-rw3',
    });
    const rewindCmd = commandSpecs.find((spec) => spec.name === 'rewind');
    if (rewindCmd === undefined) throw new Error('/rewind 命令不在捕获面');
    await rewindCmd.handler({ raw: '', argv: [] }); // 无参形
    // 主锁：开面板恰一次（修前红：无参恒 usage 文本 → opens 空）
    expect(opens).toHaveLength(1);
    // entries = manifestLine 成品行（id + 触发形中文 + 规模——渲染单源）
    expect(opens[0]!.entries.some((e) => e.id.length > 0 && e.line.includes('修改前快照'))).toBe(true);
    expect(notified.some((m) => m.includes('用法：/rewind'))).toBe(false); // 不落 usage 兜底
    // actions 闭包真调：onPreview 回预演数据（插件域 store 真源）
    const actions = opens[0]!.actions as {
      onPreview: (id: string) => Promise<{ restoreCount: number; deleteCount: number; untouchedCount: number }>;
    };
    const manifestId = opens[0]!.entries[0]!.id;
    const preview = await actions.onPreview(manifestId);
    expect(preview.restoreCount + preview.deleteCount + preview.untouchedCount).toBeGreaterThan(0);
  });

  it('checkpoint /rewind 无参（批3）：onRestore 非 BaseError 逃逸折 notify 回执不弃接（修前：面板 void 位成 unhandledRejection）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-rwfail-'));
    dirs.push(dataDir);
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-rwfail-ws-'));
    dirs.push(workspace);
    writeFileSync(join(workspace, 'a.txt'), 'v1');
    const checkpointSession: SessionContextFace = {
      contextOf: (sid) => (sid === 's-rwf' ? { lastClosedBoundary: 3, workspaceRoot: workspace } : undefined),
    };
    const checkpointFork: RewindForkFace = {
      fork: async () => ({ status: 'forked', sessionId: 'fork-rwf' }),
    };
    const opens: Array<{ entries: readonly { id: string; line: string }[]; actions: unknown }> = [];
    const extra = {
      openRewindPicker: (entries: readonly { id: string; line: string }[], actions: unknown): boolean => {
        opens.push({ entries, actions });
        return true;
      },
      // busy 判据闭包同步抛非 BaseError → 穿 runRewindCommand 的 BaseError 折叠
      // （catch 只折 BaseError 其余 rethrow）——onRestore 若无兜底即弃接逃逸
      focusRunning: (): boolean => {
        throw new Error('焦点态读取炸了');
      },
    };
    const notified: string[] = [];
    const { dispatch, commandSpecs } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        checkpointSession,
        checkpointFork,
        focusSessionId: () => 's-rwf',
        notify: (source, message) => {
          if (source === 'checkpoint') notified.push(message);
        },
        ...extra,
      },
    );
    await dispatch.waterfall<GateInput>('tools_pre_execute', {
      tool: { name: 'probe', effect: 'write' } as GateInput['tool'],
      args: {},
      toolCallId: 'c-rwf',
      mutated: false,
      sessionId: 's-rwf',
    });
    const rewindCmd = commandSpecs.find((spec) => spec.name === 'rewind');
    if (rewindCmd === undefined) throw new Error('/rewind 命令不在捕获面');
    await rewindCmd.handler({ raw: '', argv: [] }); // 无参形开面板
    const actions = opens[0]!.actions as { onRestore: (id: string) => Promise<void> };
    // 修前红位：rethrow → rejects（面板 void 弃接位 = unhandledRejection 杀进程）
    await expect(actions.onRestore(opens[0]!.entries[0]!.id)).resolves.toBeUndefined();
    expect(notified.some((m) => m.includes('回退失败'))).toBe(true); // 兜底回执走 notify（用户面）
    // foldErrorText 形（wf_3c8b00b8 组α）：Error 折 message——修前裸 String 得
    // 「回退失败：Error: 焦点态读取炸了」（Error: 前缀噪音），单源折叠后精确形
    expect(notified.some((m) => m === '回退失败：焦点态读取炸了')).toBe(true);
  });

  it('checkpoint /rewind 无参（批3）：无锚/空清单两降级路 notify（不开屏不虚报）', async () => {
    const run = async (sessionFace: SessionContextFace) => {
      const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-rwdeg-'));
      dirs.push(dataDir);
      let opened = 0;
      const extra = {
        openRewindPicker: (): boolean => {
          opened++;
          return true;
        },
      };
      const notified: string[] = [];
      const { commandSpecs } = await bootCore(
        dataDir,
        memoryFs(),
        {},
        {
          checkpointSession: sessionFace,
          checkpointFork: { fork: async () => ({ status: 'forked', sessionId: 'f-deg' }) },
          focusSessionId: () => 's-deg',
          notify: (source, message) => {
            if (source === 'checkpoint') notified.push(message);
          },
          ...extra,
        },
      );
      const rewindCmd = commandSpecs.find((spec) => spec.name === 'rewind');
      if (rewindCmd === undefined) throw new Error('/rewind 命令不在捕获面');
      await rewindCmd.handler({ raw: '', argv: [] }); // 无参形
      return { opened, notified };
    };
    // 路①：会话无 context（无锚）——「无从列点」notify + 零开屏
    const noAnchor = await run({ contextOf: () => undefined });
    expect(noAnchor.notified.some((m) => m.includes('未绑定工作区'))).toBe(true);
    expect(noAnchor.opened).toBe(0);
    // 路②：有锚但零 manifest——「暂无回退点」notify + 零开屏
    const empty = await run({ contextOf: () => ({ lastClosedBoundary: 3, workspaceRoot: '/tmp/ws-deg-empty' }) });
    expect(empty.notified.some((m) => m.includes('暂无回退点'))).toBe(true);
    expect(empty.opened).toBe(0);
  });

  it('checkpoint /rewind 无参（批3）：副屏占用（open 返 false）= usage 文本兜底（不虚报）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-rwbusy-'));
    dirs.push(dataDir);
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-rwbusy-ws-'));
    dirs.push(workspace);
    writeFileSync(join(workspace, 'a.txt'), 'v1');
    const checkpointSession: SessionContextFace = {
      contextOf: (sid) => (sid === 's-rwb' ? { lastClosedBoundary: 3, workspaceRoot: workspace } : undefined),
    };
    const checkpointFork: RewindForkFace = {
      fork: async () => ({ status: 'forked', sessionId: 'fork-rwb' }),
    };
    // 副屏占用形：open 槽返 false（alt-screen 被其他面板占住）
    const extra = { openRewindPicker: (): boolean => false };
    const notified: string[] = [];
    const { dispatch, commandSpecs } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        checkpointSession,
        checkpointFork,
        focusSessionId: () => 's-rwb',
        notify: (source, message) => {
          if (source === 'checkpoint') notified.push(message);
        },
        ...extra,
      },
    );
    await dispatch.waterfall<GateInput>('tools_pre_execute', {
      tool: { name: 'probe', effect: 'write' } as GateInput['tool'],
      args: {},
      toolCallId: 'c-rwb',
      mutated: false,
      sessionId: 's-rwb',
    });
    const rewindCmd = commandSpecs.find((spec) => spec.name === 'rewind');
    if (rewindCmd === undefined) throw new Error('/rewind 命令不在捕获面');
    await rewindCmd.handler({ raw: '', argv: [] }); // 无参形——清单在场但副屏占用
    expect(notified.some((m) => m.includes('用法：/rewind'))).toBe(true); // usage 兜底（不虚报已开）
  });

  it('checkpoint 主闸三位：dataDir null 或任一 seam 缺席 = 件零装载（/rewind 不注册 + gate 零捕获）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-cpoff-'));
    dirs.push(dataDir);
    const sessionFace: SessionContextFace = { contextOf: () => undefined };
    const forkFace: RewindForkFace = { fork: async () => ({ status: 'vetoed', reason: '桩' }) };
    // 主闸一（dataDir null——纯 :memory: 诊断形，两 seam 在场仍不装）
    const bootedNull = await bootCore(
      null,
      memoryFs(),
      {},
      { checkpointSession: sessionFace, checkpointFork: forkFace },
    );
    expect(bootedNull.commands).not.toContain('rewind');
    // 主闸二/三（seam 缺席——dataDir 在场仍不装）
    const bootedSeamless = await bootCore(dataDir, memoryFs(), {});
    expect(bootedSeamless.commands).not.toContain('rewind');
    // gate 零捕获：write 瀑布直通无 manifest（仓目录未建零副作用）
    const out = await bootedSeamless.dispatch.waterfall<GateInput>('tools_pre_execute', {
      tool: { name: 'probe', effect: 'write' } as GateInput['tool'],
      args: {},
      toolCallId: 'c-off',
      mutated: false,
      sessionId: 's-any',
    });
    expect(out.outcome).toBeUndefined(); // 放行直通（无本件行）
    expect(await openCheckpointStore(dataDir).listManifests()).toHaveLength(0);
  });

  it('/rewind 无焦点会话：focusSessionId 缺席 = 诚实拒（输出面含指引非静默）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-cpfocus-'));
    dirs.push(dataDir);
    const workspace = mkdtempSync(join(tmpdir(), 'berry-coreplug-wsf-'));
    dirs.push(workspace);
    const notified: string[] = [];
    const checkpointSession: SessionContextFace = {
      contextOf: () => ({ lastClosedBoundary: 1, workspaceRoot: workspace }),
    };
    const { commands, commandSpecs } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        checkpointSession,
        checkpointFork: { fork: async () => ({ status: 'vetoed', reason: '桩' }) },
        notify: (source, message) => {
          if (source === 'checkpoint') notified.push(message);
        },
      },
    );
    expect(commands).toContain('rewind'); // gate/命令照装——焦点位缺席只拒本动词
    const rewindCmd = commandSpecs.find((spec) => spec.name === 'rewind')!;
    await rewindCmd.handler({ raw: 'list', argv: ['list'] });
    // 用户面直白词锁（07 §4.4 律七②机制词零入面——「焦点会话」不落用户可见文案）
    expect(notified[notified.length - 1]!).toContain('没有可操作的会话');
    expect(notified[notified.length - 1]!).not.toContain('焦点会话');
  });

  it('三桥零 config 惰性装载全环（批 19d）：三服务面 + LSP 静态四件 + browser 十件 + /browser 命令 + 零 spawn 零网络', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-bridges-'));
    dirs.push(dataDir);
    const { scope, boot, commands } = await bootCore(dataDir);

    // 三服务面 provide（mcp 观测面 / browser 编排件 / lsp 诊断面）
    expect(scope.tryGet('mcp')).toBeDefined();
    expect(scope.tryGet('browser')).toBeDefined();
    expect(scope.tryGet('lsp')).toBeDefined();

    // LSP 静态四件（注册不依赖服务器在线——与 MCP「装配后异步发现」的结构性差异）
    const names = boot.tools.definitions().map((d) => d.name);
    for (const tool of ['diagnostics', 'symbols', 'definitions', 'references']) {
      expect(names).toContain(tool);
    }
    // browser 工具面十件（惰性首用——apply 零 spawn 零连接即注册）
    for (const tool of ['navigate', 'snapshot', 'click', 'type', 'press', 'screenshot']) {
      expect(names).toContain(tool);
    }
    // /browser 命令注册（下载原语不进模型工具面——人面显式命令）
    expect(commands).toContain('browser');

    // 惰性执法全环：零 config = 零子进程（mcp servers 空 + lsp servers 空 +
    // browser 零引擎发现）——装载期间无真 spawn/真网络（测试零网络纪律）；
    // counts 口径 = activated 数：19e 四件（sdk/webui/obs/issue）在零 seam
    // 测试形下主闸早退仍计 activated——17 件齐册全计（R141 request-user-input 增席）
    expect(boot.counts).toEqual({ total: 17, enabled: 17, failed: 0 });
  });

  it('exec 禁用 = 三桥连坐零装载（spawn 单源不自建——04 §11）：三服务面缺席 + LSP 静态四件不注册 + /browser 不注册', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-broff-'));
    dirs.push(dataDir);
    const { scope, boot, commands } = await bootCore(
      dataDir,
      memoryFs({ [join(dataDir, 'enabled.yaml')]: 'plugins:\n  - id: core:exec\n    disabled: true\n' }),
    );
    // 三桥主闸 = 'exec-pipeline' 供给缺席——诚实缺席律（单册单源不旁路自建）
    expect(scope.tryGet('mcp')).toBeUndefined();
    expect(scope.tryGet('browser')).toBeUndefined();
    expect(scope.tryGet('lsp')).toBeUndefined();
    const names = boot.tools.definitions().map((d) => d.name);
    expect(names).not.toContain('diagnostics'); // LSP 静态四件连坐
    expect(names).not.toContain('navigate'); // browser 十件连坐
    expect(commands).not.toContain('browser');
    // 其余件不连坐（counts 口径 = activated 数：三桥 apply 早退无操作仍计
    // activated——诚实缺席在服务面/工具面，不在行计；exec 1 行 skipped）
    expect(boot.counts).toEqual({ total: 17, enabled: 16, failed: 0 });
  });

  it('browser 主闸 dataDir 位：纯 :memory: 形零装载（mcp/lsp 不连坐——两桥无 dataDir 闸）', async () => {
    const { scope, boot } = await bootCore(null);
    expect(scope.tryGet('browser')).toBeUndefined(); // 引擎目录/截图落点/安装账本皆无归属地
    expect(boot.tools.definitions().map((d) => d.name)).not.toContain('navigate');
    expect(scope.tryGet('mcp')).toBeDefined(); // mcp/lsp 只闸 exec 管道——不连坐
    expect(scope.tryGet('lsp')).toBeDefined();
    expect(boot.tools.definitions().map((d) => d.name)).toContain('diagnostics');
  });

  it('browser 主闸 memory 位（76 轮件2）：memory 同构形 + dataDir 真值零装载——引擎档目录不建（修前主闸恒过 + 发现序 mkdir 必红）', async () => {
    // 75 轮 ephemeral 修真作废「纯 :memory: 诊断形零装载」假设：memory 形
    // （ephemeral 单发与 dump-config 同构诊断形）dataDir 非 null——修前主闸
    // 恒通过，截图/引擎档案落 <dataDir>/browser/ 违「零落盘」承诺。本锁走
    // 引擎启动真路径红锚：env 腿发现命中（假引擎文件）后 launch 序 mkdir
    // <dataDir>/browser/profile 先于 spawn（spawn 必败折 BROWSER_CONNECT_
    // FAILED 无妨——mkdir 已发生）；修后主闸双条件早退零装载，服务面缺席
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-brmem-'));
    dirs.push(dataDir);
    const fakeEngine = join(tmpdir(), 'berry-coreplug-brmem-engine-'); // dataDir 外假引擎文件（不污染落点断言）
    writeFileSync(fakeEngine, '#!/bin/sh\n');
    dirs.push(fakeEngine);
    const prevPath = process.env.BERRY_AGENT_BROWSER_PATH;
    process.env.BERRY_AGENT_BROWSER_PATH = fakeEngine; // 发现序① env 腿显式覆盖
    try {
      const { scope } = await bootCore(dataDir, memoryFs(), {}, { memory: true });
      const service = scope.tryGet<BrowserService>('browser');
      if (service !== undefined) {
        // 修前装载形：真调一次 pageFor（会话路由入口）——发现命中即 mkdir
        // 引擎档目录，随后假路径 spawn 失败折 BROWSER_CONNECT_FAILED（reject
        // 如实收——红锚只看落盘）
        await expect(service.pageFor('s-brmem')).rejects.toThrow();
      }
      expect(existsSync(join(dataDir, 'browser'))).toBe(false); // 引擎/截图档案目录不建（修前 mkdir 必红）
      expect(scope.tryGet('browser')).toBeUndefined(); // memory 形零装载（修前服务面在场必红）
    } finally {
      if (prevPath === undefined) delete process.env.BERRY_AGENT_BROWSER_PATH;
      else process.env.BERRY_AGENT_BROWSER_PATH = prevPath;
    }
  });

  it('browser 件卸载回卷（63 轮件 B）：apply 尾返回 disposer 调 registerCommand 注销——unload 后 /browser 命令面随代消失', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-brdisp-'));
    dirs.push(dataDir);
    const { commandRegistry, boot } = await bootCore(dataDir);

    // 装载面：/browser 命令入册（commands 注册表进程级 Map——03 §1.3）
    expect(commandRegistry.has('browser')).toBe(true);

    // 卸载/换代路径 = report.unload LIFO 调 apply 返回的插件级 disposer（03
    // §1.3）；disposer 内调 registerCommand 返回的 Disposer → 命令面消失。
    // 修前 apply 丢弃返回值（undefined）——loader invokeApply 形判不入回卷栈，
    // 命令永不消失（生命周期半态：卸载/换代后 /browser 残留）
    const receipt = await boot.report.unload();
    expect(receipt.disposed).toContain('core:browser'); // apply 返回函数在册（回卷栈有本件行）
    expect(commandRegistry.has('browser')).toBe(false); // 注册表查无 browser——命令面真消失
  });

  it('MCP 坏形 config（core:mcp 行 servers 非对象）→ core 行 fail-loud 拒启（MCP_CONFIG_INVALID）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-mcpcfg-'));
    dirs.push(dataDir);
    // enabled.yaml core:mcp 行 config 整值替换——servers 坏形（字符串）
    const fs = memoryFs({
      [join(dataDir, 'enabled.yaml')]: 'plugins:\n  - id: core:mcp\n    config:\n      servers: oops\n',
    });
    const err = await bootCore(dataDir, fs).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BaseError);
    // invokeApply 三态包装律：apply 抛错归一 PLUGIN_APPLY_FAILED（cause 保真
    // MCP_CONFIG_INVALID）；core 行 fail-loud 再包 CorePluginBootError（报文含件 id）
    expect((err as BaseError).code).toBe('PLUGIN_APPLY_FAILED');
    expect((err as BaseError).message).toContain('core:mcp'); // core 行 fail-loud 拒启（已活行 LIFO 回卷不留半装配）
    expect((err as BaseError).message).toContain('config.servers 须为对象'); // 归一器响亮拒文本透出
    const cause = (err as BaseError).cause;
    expect(cause).toBeInstanceOf(BaseError);
    // cause 链双层：CorePluginBootError.cause = invokeApply 包装层（同码
    // PLUGIN_APPLY_FAILED），其 cause = 归一器真因 MCP_CONFIG_INVALID
    expect((cause as BaseError).code).toBe('PLUGIN_APPLY_FAILED');
    const rootCause = (cause as BaseError).cause;
    expect(rootCause).toBeInstanceOf(BaseError);
    expect((rootCause as BaseError).code).toBe('MCP_CONFIG_INVALID'); // 坏形真因可溯
  });

  it('LSP 坏形 config（core:lsp 行 command 相对路径）→ core 行 fail-loud 拒启（LSP_CONFIG_INVALID——f-2 归一器）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-lspcfg-'));
    dirs.push(dataDir);
    // enabled.yaml core:lsp 行 config——servers.ts.command 坏形（相对路径）
    const fs = memoryFs({
      [join(dataDir, 'enabled.yaml')]:
        'plugins:\n  - id: core:lsp\n    config:\n      servers:\n        ts:\n          command: tsserver\n          languages: [ts]\n',
    });
    const err = await bootCore(dataDir, fs).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BaseError);
    // 与 MCP 坏形例同律：PLUGIN_APPLY_FAILED 包装 + core 行 fail-loud + cause
    // 链可溯归一器真因 LSP_CONFIG_INVALID（/reload 时刻可修）
    expect((err as BaseError).code).toBe('PLUGIN_APPLY_FAILED');
    expect((err as BaseError).message).toContain('core:lsp');
    expect((err as BaseError).message).toContain('须为绝对路径'); // 归一器响亮拒文本透出
    const cause = (err as BaseError).cause;
    expect(cause).toBeInstanceOf(BaseError);
    expect((cause as BaseError).code).toBe('PLUGIN_APPLY_FAILED');
    const rootCause = (cause as BaseError).cause;
    expect(rootCause).toBeInstanceOf(BaseError);
    expect((rootCause as BaseError).code).toBe('LSP_CONFIG_INVALID'); // 坏形真因可溯
  });

  it('goal hasLsp 回补（批 19d）：lsp 序内前件在场 → diagnostics 判据门申报过闸；core:lsp 禁用 → 申报即拒（fail-closed）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-lspgoal-'));
    dirs.push(dataDir);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, GOAL_MIGRATION, GOAL_APPROVAL_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const session = new SessionLog({ sessionId: 's-lg' });
    const goalSession: GoalSessionFace = {
      events: (sid) => (sid === 's-lg' ? session.events() : []),
      length: (sid) => (sid === 's-lg' ? session.events().length : 0),
      appendPaused: (sid) => {
        if (sid === 's-lg') session.append('session/paused', { reason: 'budget' });
      },
    };

    // 形 A：全 core 装载（lsp 序内前件在场）——diagnostics 门申报过闸 + durable 承载
    let svcA: GoalService | undefined;
    const booted = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        sqlite: () => persistence.store.sqlite(),
        goalSession,
        goalServiceSink: (service) => {
          svcA = service;
        },
      },
    );
    const face = booted.scope.tryGet<GoalFace>('goal')!;
    expect(face).toBeDefined();
    const row = await svcA!.activate({
      sessionId: 's-lg',
      objective: 'hasLsp 回补回归锁',
      schedule: 'every:60s',
    });
    const todo = face.todoFactory({
      append: (data) => session.append('todo/write', data),
      getScope: () => ({ goalId: row.id, activatedSeq: 0 }),
    });
    // diagnostics 门在场 = 申报过闸（hasLsp true——lsp provide 面真接线）
    await todo.execute(
      {
        items: [{ status: 'in-progress', content: '诊断门条目', gate: { kind: 'diagnostics', files: ['src/a.ts'] } }],
      },
      { toolCallId: 'c-lg-todo' },
    );
    expect(JSON.stringify(session.events().find((event) => event.type === 'todo/write')?.data)).toContain('诊断门条目');

    // 形 B：core:lsp 禁用（exec 在场 = mcp 照装）——hasLsp false = 申报即拒
    const sessionB = new SessionLog({ sessionId: 's-lg2' });
    const bootedB = await bootCore(
      dataDir,
      memoryFs({ [join(dataDir, 'enabled.yaml')]: 'plugins:\n  - id: core:lsp\n    disabled: true\n' }),
      {},
      {
        sqlite: () => persistence.store.sqlite(),
        goalSession: {
          events: (sid) => (sid === 's-lg2' ? sessionB.events() : []),
          length: (sid) => (sid === 's-lg2' ? sessionB.events().length : 0),
          appendPaused: (sid) => {
            if (sid === 's-lg2') sessionB.append('session/paused', { reason: 'budget' });
          },
        },
      },
    );
    expect(bootedB.scope.tryGet('lsp')).toBeUndefined(); // 禁用行生效
    expect(bootedB.scope.tryGet('mcp')).toBeDefined(); // exec 在场 = mcp 不连坐
    const faceB = bootedB.scope.tryGet<GoalFace>('goal')!;
    const todoB = faceB.todoFactory({
      append: (data) => sessionB.append('todo/write', data),
      getScope: () => ({ goalId: 'g-any', activatedSeq: 0 }),
    });
    const rejected = await todoB
      .execute(
        {
          items: [{ status: 'in-progress', content: '诊断门条目', gate: { kind: 'diagnostics', files: ['src/a.ts'] } }],
        },
        { toolCallId: 'c-lg-todo2' },
      )
      .catch((e: unknown) => e);
    expect(rejected).toBeInstanceOf(BaseError);
    expect((rejected as BaseError).code).toBe('GOAL_TODO_SCOPE');
    expect((rejected as BaseError).message).toContain('lsp 诊断查询不可用'); // fail-closed 非静默跳过
    await persistence.close();
  });

  it('/browser 未知动词：usage 拒（人面文案含指引非静默）——install 动词不真调（零网络）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-brcmd-'));
    dirs.push(dataDir);
    const notified: string[] = [];
    const { commands, commandSpecs } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        notify: (source, message) => {
          if (source === 'browser') notified.push(message);
        },
      },
    );
    expect(commands).toContain('browser');
    const browserCmd = commandSpecs.find((spec) => spec.name === 'browser')!;
    await browserCmd.handler({ raw: 'foo', argv: ['foo'] });
    expect(notified[notified.length - 1]!).toContain('/browser install'); // usage 指引
  });

  it('sdk/webui 两件 kit 供给（批 19e）：seam 在场 → 双 kit provide 透传真身；缺席 → 零装载（诚实缺席律）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-kit-'));
    dirs.push(dataDir);
    let mountCalls = 0;
    const fakeMount: WebuiFaceMount = {
      webui: {} as unknown as WebuiFaceMount['webui'], // kit 供给例不真挂载——结构占位
      deps: {} as unknown as WebuiFaceMount['deps'],
      detach: () => undefined,
    };
    const { scope } = await bootCore(
      dataDir,
      memoryFs(),
      {},
      {
        sdkFaceFactory: createSdkHttpFace,
        webuiFaceMount: () => {
          mountCalls += 1;
          return fakeMount;
        },
      },
    );
    // 双 kit provide：sdk 面工厂同引用透传（装配闭包直传——零第二套包装）
    const sdkKit = scope.tryGet<{ createFace: typeof createSdkHttpFace }>('sdk-http-face');
    expect(sdkKit).toBeDefined();
    expect(sdkKit!.createFace).toBe(createSdkHttpFace);
    expect(scope.tryGet('webui-face-mount')).toBeDefined();
    expect(mountCalls).toBe(0); // kit 晚绑——apply 期零触面（装载 ≠ 开面）

    // seam 缺席形：两件零装载——kit 缺席 = daemon 拒启/前台不开面的执法源
    const bare = await bootCore(dataDir);
    expect(bare.scope.tryGet('sdk-http-face')).toBeUndefined();
    expect(bare.scope.tryGet('webui-face-mount')).toBeUndefined();
  });

  it('obs 件装载全环（批 19e）：双主闸在场 → 服务面 + obs_query 工具 + 首拍摄取 + rollup.db 落盘 + 坏条告警降级不炸件', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-obs-'));
    dirs.push(dataDir);
    let queryCount = 0;
    const events: ObsEventsFace = {
      queryEvents: () => {
        queryCount += 1;
        return { events: [], nextCursor: null };
      },
    };
    // enabled.yaml core:obs 行 config：一好一坏两条告警——坏条降级律（03 §10.8：
    // warn 跳过该条、不整件失败——与 mcp/browser 坏形响亮拒分立两律）
    const { scope, boot } = await bootCore(
      dataDir,
      memoryFs({
        [join(dataDir, 'enabled.yaml')]:
          'plugins:\n  - id: core:obs\n    config:\n      alerts:\n        - kind: token_spend_hourly\n          thresholdTokens: 1000\n        - kind: bad_kind\n          thresholdTokens: -1\n',
      }),
      {},
      { obsEvents: events },
    );
    expect(scope.tryGet('obs')).toBeDefined(); // 坏条未炸件——摄取/查询面照装
    expect(boot.tools.definitions().map((d) => d.name)).toContain('obs_query');
    expect(queryCount).toBeGreaterThan(0); // 装载即首拍 refresh（连接即当下——不等挂钟）
    expect(existsSync(join(dataDir, 'data', 'obs', 'rollup.db'))).toBe(true); // 自管库落盘（03 §10.8 容忍条款——data/obs/ 子目录）
    expect(boot.counts).toEqual({ total: 17, enabled: 17, failed: 0 });

    // 主闸缺席形：dataDir null（:memory: 诊断形）→ 零装载
    const bare = await bootCore(null, memoryFs(), {}, { obsEvents: events });
    expect(bare.scope.tryGet('obs')).toBeUndefined();
  });

  it('issue 件双形（批 19e）：session seam 缺席主闸三早退零装载；全环形 = 服务面 + webhook kit（config 经 enabled.yaml 注入 + 真前件链）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-issue-'));
    dirs.push(dataDir);
    // 真 :memory: 座 + 聚合迁移链（scheduler 件装载 → tryGet 'scheduler' 前件在场）
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const session: IssueSessionFace = {
      startHeadless: async () => ({
        sessionId: 's-issue-1',
        outcome: Promise.resolve({ status: 'completed', messagesUsed: 1, summary: 'ok' }),
      }),
    };
    const state: IssueStoreStateFace = {
      getStoreState: () => undefined,
      setStoreState: () => undefined,
      deleteStoreState: () => false,
    };
    const budget: IssueBudgetFace = { canAffordIssue: () => ({ ok: true }) };
    const issueYaml = 'plugins:\n  - id: core:issue\n    config:\n      repos:\n        - owner/repo\n';

    // 形 A：session seam 缺席（挂账形——assembly 不传 issueSession）→ 主闸三早退
    const bare = await bootCore(
      dataDir,
      memoryFs({ [join(dataDir, 'enabled.yaml')]: issueYaml }),
      {},
      {
        sqlite: () => persistence.store.sqlite(),
        issueGithubToken: 'gh-token',
        issueState: state,
        issueBudget: budget,
      },
    );
    expect(bare.scope.tryGet('issue')).toBeUndefined();
    expect(bare.scope.tryGet('issue-webhook-mount')).toBeUndefined();
    expect(bare.boot.counts).toEqual({ total: 17, enabled: 17, failed: 0 }); // 早退仍计 activated（counts 口径）

    // 形 B：全环（config + token + session seam + scheduler 件〔sqlite〕+ jobs〔bootCore 内建〕）
    const full = await bootCore(
      dataDir,
      memoryFs({ [join(dataDir, 'enabled.yaml')]: issueYaml }),
      {},
      {
        sqlite: () => persistence.store.sqlite(),
        issueGithubToken: 'gh-token',
        issueState: state,
        issueBudget: budget,
        issueSession: session,
      },
    );
    expect(full.scope.tryGet('issue')).toBeDefined(); // 服务面（含 enqueue 公开位——19e）
    expect(full.scope.tryGet('issue-webhook-mount')).toBeDefined(); // webhook 挂点 kit（daemon 消费位）
  });

  it('issue 件危险闸人面（04 §13）：dataDir 在场 → /danger 注册 + approve/status 两动词真跑（consent 落 dataDir）+ 未知动词指路', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-danger-'));
    dirs.push(dataDir);
    const persistence = Persistence.open({
      dbPath: MEMORY_DB_PATH,
      migrations: [SCHEDULER_MIGRATION, ...MEMORY_MIGRATIONS],
    });
    const session: IssueSessionFace = {
      startHeadless: async () => ({
        sessionId: 's-danger-1',
        outcome: Promise.resolve({ status: 'completed', messagesUsed: 1, summary: 'ok' }),
      }),
    };
    const state: IssueStoreStateFace = {
      getStoreState: () => undefined,
      setStoreState: () => undefined,
      deleteStoreState: () => false,
    };
    const budget: IssueBudgetFace = { canAffordIssue: () => ({ ok: true }) };
    const notifyLog: { source: string; message: string }[] = [];
    const issueYaml =
      'plugins:\n  - id: core:issue\n    config:\n      repos:\n        - owner/repo\n      mode: auto\n      maxDeliveriesPerDay: 3\n';
    const booted = await bootCore(
      dataDir,
      memoryFs({ [join(dataDir, 'enabled.yaml')]: issueYaml }),
      {},
      {
        sqlite: () => persistence.store.sqlite(),
        issueGithubToken: 'gh-token',
        issueState: state,
        issueBudget: budget,
        issueSession: session,
        notify: (source, message) => notifyLog.push({ source, message }),
      },
    );
    // /danger 注册在场（危险闸人面——dataDir 双条件在场即组机制件）
    expect(booted.commands).toContain('danger');
    const dangerCmd = booted.commandSpecs.find((c) => c.name === 'danger');
    expect(dangerCmd).toBeDefined();

    // approve 7：consent 签发——notify 投递 + 文件落 dataDir（consumer 'core:issue'）
    await dangerCmd!.handler({ raw: '/danger approve 7', argv: ['approve', '7'] });
    expect(notifyLog.at(-1)!.source).toBe('issue');
    expect(notifyLog.at(-1)!.message).toContain('已签发');
    const consentFile = JSON.parse(readFileSync(join(dataDir, 'danger-consent.json'), 'utf8')) as {
      consumers: Record<string, { mandateHash: string; expiresAt: number }>;
    };
    expect(Object.keys(consentFile.consumers)).toEqual(['core:issue']);
    expect(consentFile.consumers['core:issue']!.mandateHash).toMatch(/^[0-9a-f]{64}$/);

    // status：五呈文案（mandate 值域 + consent 有效 + 账本健康）
    await dangerCmd!.handler({ raw: '/danger status', argv: ['status'] });
    const statusText = notifyLog.at(-1)!.message;
    expect(statusText).toContain('危险闸状态');
    expect(statusText).toContain('owner/repo');
    expect(statusText).toContain('有效');
    expect(statusText).toContain('账本：0 笔');

    // 坏 ttlDays 与未知动词：指路文案不炸
    await dangerCmd!.handler({ raw: '/danger approve 0', argv: ['approve', '0'] });
    expect(notifyLog.at(-1)!.message).toContain('1..3650');
    await dangerCmd!.handler({ raw: '/danger nuke', argv: ['nuke'] });
    expect(notifyLog.at(-1)!.message).toContain('未知动词');

    // dispose 收口：件卸载后命令摘除（disposer 进 apply 返回值——bootCore 桩不验，此处结构已证）
  });

  // 77 轮件3（stale-proxy 潜伏位随谱同修——07 §5 批注）：issue 件 dangerDataDir
  // 修前无 memory 判——memory 同构形（dataDir 真值 + memory:true）危险闸机制件
  // 照组：consent/HALT/latch 三哨兵 + hash-chain 账本全落 <dataDir>/，auto 档
  // 交付腿经 /danger approve 即对真数据目录落盘违「零落盘单发」承诺（issue 引
  // 擎随 TUI/serve 形、run 形零起动——潜伏位，随谱双条件化防未来写路接入；
  // memory 形回落 null = 既有缺席语义〔闸缺席转人审 fail-closed——04 §13〕）。
  it('issue 危险闸 memory 形缺席（77 轮件3）：memory:true + dataDir 真值 → /danger 不注册（闸缺席转人审）；对照组 memory:false 照常注册', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'berry-coreplug-dngm-'));
    dirs.push(dataDir);
    const session: IssueSessionFace = {
      startHeadless: async () => ({
        sessionId: 's-dngm-1',
        outcome: Promise.resolve({ status: 'completed', messagesUsed: 1, summary: 'ok' }),
      }),
    };
    const state: IssueStoreStateFace = {
      getStoreState: () => undefined,
      setStoreState: () => undefined,
      deleteStoreState: () => false,
    };
    const budget: IssueBudgetFace = { canAffordIssue: () => ({ ok: true }) };
    const issueYaml =
      'plugins:\n  - id: core:issue\n    config:\n      repos:\n        - owner/repo\n      mode: auto\n      maxDeliveriesPerDay: 3\n';
    const rig = (memory: boolean) => {
      // 每 boot 独立 :memory: 座（jobs 表 builtin 行名 issue-poll——两 boot 共座
      // 会撞「任务名已被占用」warn，独立座保对照两组互不串扰）
      const bootPersistence = Persistence.open({
        dbPath: MEMORY_DB_PATH,
        migrations: [SCHEDULER_MIGRATION, ...MEMORY_MIGRATIONS],
      });
      return bootCore(
        dataDir,
        memoryFs({ [join(dataDir, 'enabled.yaml')]: issueYaml }),
        {},
        {
          sqlite: () => bootPersistence.store.sqlite(),
          issueGithubToken: 'gh-token',
          issueState: state,
          issueBudget: budget,
          issueSession: session,
          memory, // 77 轮件3 测试位：memory 同构形判据（dataDir 真值 + memory:true）
        },
      );
    };
    // memory 形：危险闸 dataDir 位缺席——/danger 不注册（修前 dataDir 真值即组
    // 机制件 → 注册在场，断言必红）；danger 三哨兵零落盘
    const memForm = await rig(true);
    expect(memForm.scope.tryGet('issue')).toBeDefined(); // 件装载不受波及（danger 位独立闸）
    expect(memForm.commands).not.toContain('danger');
    expect(memForm.commandSpecs.find((c) => c.name === 'danger')).toBeUndefined();
    expect(existsSync(join(dataDir, 'danger-consent.json'))).toBe(false);
    expect(existsSync(join(dataDir, 'danger-ledger.jsonl'))).toBe(false);
    // 对照组：memory:false（真宿主形）危险闸照常组装——/danger 注册在场
    const hostForm = await rig(false);
    expect(hostForm.commands).toContain('danger');
  });

  it('danger push 腿帽锁：execFile options 带 timeout+SIGKILL 击杀通道（修前红：无 timeout/killSignal——token 在 env 的网络推送腿悬挂即 token 载程永悬）', async () => {
    // 注入位单点桩（PushExecFile 缺省真身——生产装配零变化）：记账 cmd/args/
    // options 后按成功形回调——真断言到参数非空锁
    const calls: Array<{ cmd: string; args: string[]; options: Record<string, unknown> }> = [];
    const stub = ((cmd: string, args: readonly string[], options: Record<string, unknown>, callback: unknown) => {
      calls.push({ cmd, args: [...args], options });
      (callback as (err: Error | null, stdout: string, stderr: string) => void)(null, '', '');
    }) as unknown as PushExecFile;
    await dangerPushBranch({ token: 'gh-token', worktreePath: join(tmpdir(), 'berry-wt'), branch: 'feat-x' }, stub);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.cmd).toBe('git');
    expect(calls[0]!.args).toEqual(['push', 'origin', 'feat-x']); // token 不进 argv（env 注入律）
    // 击杀通道：300s 帽镜像同族网络腿 git 帽（plugin-install GIT_CLONE_TIMEOUT_MS
    // 300s 同值）；SIGKILL 镜像 tools/spawn-sync-cap.mjs 头注理由（SIGTERM 可被
    // 僵死子进程忽略）。超时形态 err 非 null → 既有 reject 路诚实收口。
    expect(calls[0]!.options.timeout).toBe(300_000);
    expect(calls[0]!.options.killSignal).toBe('SIGKILL');
  });

  it('注册表单源形：件名清单（逐纵切笔入册——批 19a—19e 十五件 + c-3 credentials 增席：exec/web/skills/memory/subagent/scheduler/mcp/browser/lsp/goal/checkpoint/sdk/webui/obs/issue/credentials 十六件齐册）', () => {
    expect(createCorePlugins({ dataDir: null }).map((ref) => ref.name)).toEqual([
      'exec',
      'web',
      'skills',
      'memory',
      'subagent',
      'scheduler',
      'mcp',
      'browser',
      'lsp',
      'goal',
      'checkpoint',
      'sdk',
      'webui',
      'obs',
      'issue',
      'credentials',
      'request-user-input',
    ]);
  });
});

describe('configFaceOf 配置声明面取值器（ix-3b/c——03 §1.2 表单腿消费源）', () => {
  it('core 引用形 configSchema 在场 → { fields, hostDefaults }；无 schema / id 不在计划面 = undefined', async () => {
    const boot = await bootPlugins({
      runtime: stubRuntime(null),
      version: 'test',
      scope: Scope.createRoot(),
      dispatch: new EventDispatch(),
      commands: { register: () => () => undefined },
      llm: { registerProvider: () => () => undefined },
      corePlugins: [
        {
          name: 'cfg-demo',
          apply: async () => undefined,
          config: { mode: 'fast' },
          configSchema: [
            { key: 'mode', type: 'select', options: [{ value: 'fast', label: '快' }] },
            { key: 'token', type: 'secret', required: true },
          ],
        },
        { name: 'bare-demo', apply: async () => undefined },
      ],
    });
    expect(boot.configFaceOf('core:cfg-demo')).toEqual({
      fields: [
        { key: 'mode', type: 'select', options: [{ value: 'fast', label: '快' }] },
        { key: 'token', type: 'secret', required: true },
      ],
      hostDefaults: { mode: 'fast' },
    });
    expect(boot.configFaceOf('core:bare-demo')).toBeUndefined(); // 无声明配置面
    expect(boot.configFaceOf('core:nope')).toBeUndefined(); // 不在计划面
    expect(boot.configFaceOf('user-x')).toBeUndefined();
  });

  it('R141 core:request-user-input：缺省关零工具、开启后在册且 owner=core:request-user-input、撞名律拒绝同名后注', async () => {
    // 缺省关（requestUserInputEnabled 缺席）：插件在 activated 但工具面零 request_user_input
    const off = await bootCore(null);
    expect(off.boot.report.activated.map((a) => a.id)).toContain('core:request-user-input');
    expect(off.boot.tools.definitions().map((d) => d.name)).not.toContain('request_user_input');

    // 开启（requestUserInputEnabled: true）：工具在册，owner 归插件 id 不占 core:host
    const on = await bootCore(
      null,
      memoryFs(),
      {},
      { requestUserInputEnabled: true, hasQuestionsBackend: () => false },
    );
    const def = on.boot.tools.definitions().find((d) => d.name === 'request_user_input');
    expect(def).toBeDefined();
    expect(def!.owner).toBe('core:request-user-input');

    // 撞名律锁（03 §2.2 L120 / §2.7）：同名二次注册必拒 TOOL_NAME_CONFLICT
    let conflictErr: unknown;
    try {
      on.boot.tools.register({
        name: 'request_user_input',
        description: 'dup',
        parameters: def!.parameters,
        execute: async () => ({ content: [{ type: 'text', text: 'dup' }] }),
      });
    } catch (err) {
      conflictErr = err;
    }
    expect(conflictErr).toMatchObject({ code: 'TOOL_NAME_CONFLICT' });
  });
});
