/**
 * host/tui-entry — TUI 主入口装配（批 12e；07 §5 无参启动 = TUI 主入口）。
 *
 * 装配序（channels/service.ts 头注真源；公共段批 12f-3 抽 assembly.ts——与
 * dump-config/plugins list 诊断命令同一合成代码路径）：assembleHostStack
 * （运行时→logger→根作用域/总线→conversation 栈→插件装载，:memory: 同构
 * 纪律防侧门件）→ [本件 TUI 段] --port webui 开面（装载后/挂接前）→
 * openStartupSession（07 §5 启动会话策略：cwd 归一根取最新续接、无则新建；
 * resumeSessionId 在场 = 按 id 续接——sessions resume <id> 的 CLI 载体〔批 20d〕）
 * → TuiBackend 组装（提交/打断/退出/命令分发/todo 回看/补全三源/version
 * 基线/生产定时器/主题档）→ 启动引导面板（ob-2——凭证态 unconfigured 才
 * 进，cooked 窗一次性质询）→ addBackend → start → registerSession → focus 首画 →
 * setup 决策兑现（/setup 向导——ob-3，与命令行同一本体）→
 * 主循环 await 退出 → runtime.shutdown 六步退出序（closer 内含 backend.stop
 * 出屏复原）。
 *
 * 退出码：0 = ctrl+d 空框优雅退出；1 = 运行时组装失败（单活跃机拒入/开库
 * 失败——干净退出不写 crash.log，非崩溃）、启用清单损坏（同干净退出档）、
 * --port 开面失败（EADDRINUSE 等预期内环境态——同干净退出档，run-entry
 * :437 同律）或运行期异常（先 writeCrashLog 再退）。
 * 信号路径独立：SIGINT①/SIGTERM → onGraceful → runtime.shutdown → exit(0)
 * （main.ts 编舞；本件 closer 注册保证出屏复原在该路径同样执行）。
 */
import { basename, join, relative, resolve as resolvePath } from 'node:path';
import { homedir } from 'node:os';
import { constants, accessSync } from 'node:fs';
import { clampTitleText } from '../persist/index.js';
import {
  appendFileSync,
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readSync,
  statSync,
  writeFileSync,
} from 'node:fs';

import {
  BootAnimation,
  FileMentionSource,
  foldErrorText,
  formatTokensCompact,
  GuideFrameAnimation,
  listCustomThemeNames,
  loadCustomThemeColors,
  normalizeOnboardingKey,
  ProcessTerminalIO,
  runOnboardingPanel,
  TuiBackend,
} from '../channels/index.js';
import type { AskSettledNotice, TerminalIO } from '../channels/index.js';
import { configureProcessLinkContext, detectHyperlinkCarrier, hyperlinkEnvOf } from '../channels/index.js';
import {
  APPLE_TERMINAL_SSH_DEGRADE_NOTICE,
  ASK_SETTLED_EVENT,
  TRANSCRIPT_MODE_ENV,
  classifyTranscriptModeEnv,
  createClipboardImageReader,
  createDefaultGitQuery,
  createDefaultNativeClipboardSpawn,
  formatTuiModeSavedReceipt,
  gitHeadCompactLabel,
  homeRelativePath,
  permissionsValue,
  probeAppleTerminalOverSsh,
  readGitHead,
  resolveTranscriptModeDetail,
  shouldProbeAppleTerminalOverSsh,
  withReplayedInput,
} from '../channels/index.js';
import type { TranscriptMode, TranscriptModeResolution } from '../channels/index.js';
import { discoverProjectInstructions } from './project-instructions.js';
import { sessionDisplayTitleOf } from '../persist/index.js';
import { admitPasteImages } from './attachment-intake.js';
import { BaseError } from '../contracts/index.js';
import type { ImageRefContent, TextContent, UserMessage } from '../contracts/index.js';
import { canonicalWorkspaceRoot } from '../context/index.js';
import {
  APPROVAL_SETTLED_EVENT,
  foldSessionApprovalPolicy,
  MODE_PAIR_APPROVAL_POLICY,
  foldSessionSandboxMode,
  foldSessionThinkingLevel,
  foldSessionUsage,
  foldTodoTable,
  isUserApprovalDecision,
  lastSessionApprovalPolicyEntry,
  setSessionApprovalPolicy,
  setSessionMode,
  appendSessionNotice,
  appendForkLineageNotice,
  setSessionModel,
  setSessionThinkingLevel,
  THINKING_LEVELS,
} from '../conversation/index.js';
import type {
  ApprovalSettledNotice,
  FoldedApprovalDecision,
  ForkLineageMark,
  SessionModeBaseline,
  SessionModeChange,
} from '../conversation/index.js';
import type { ThinkingLevel } from '../contracts/index.js';
import type { SessionLog } from '../session/index.js';
import { sanitizeEntryForReadout, shortIdOf, type MemoryDao } from '../../plugins/memory/index.js';
import type { SkillsRegistry } from '../../plugins/skills/index.js';
import type { Provider } from '../llm/index.js';
import {
  APPROVAL_POLICY_MODES,
  APPROVAL_PRESETS,
  SANDBOX_MODES,
  approvalPresetOf,
  type ApprovalPolicyMode,
  type SandboxMode,
} from '../safety/index.js';
import type { CheckpointStore } from '../../plugins/checkpoint/index.js';
import type { JobEntry, SessionOrigin } from '../contracts/index.js';
import type { SessionEvent } from '../contracts/index.js';
import { recoverClosers } from '../session/index.js';

import type { TuiFlags } from './cli.js';
import { assembleHostStack } from './assembly.js';
import type { AssemblySuccess } from './assembly.js';
import { startSchedulerClock } from './core-plugins.js';
import type { GoalFace } from './core-plugins.js';
import type { CorePluginReference } from './loader.js';
import { runWithSessionAnchor } from './session-anchor.js';
import { mergeCommandItems, sortCommandsByPresentationOrder, type CommandPresentationEntry } from './command-order.js';
import { liveCommandArgumentItems, type LiveCompletionDeps } from './live-completions.js';
import {
  mentionCatalogItems,
  mergeMentionItems,
  skillDisplayName,
  type MentionCatalogDeps,
} from './mention-completions.js';
import { resolveSkillMentionsInText, skillPopupItems } from './skill-mentions.js';
import { commandArgumentItems, EXIT_DESCRIPTIONS, EXIT_WORDS } from './static-completions.js';
import {
  readHostSettings,
  readRawCustomProviders,
  SETTINGS_BASENAME,
  tryWriteHostSettings,
  type HostSettingsWriteFailure,
  type HostSettingsWriteResult,
  type ReadHostSettingsOptions,
} from './settings-store.js';
import {
  builtinProviderIds,
  createCustomChannelProvider,
  modelMetaSourceOf,
  modelResolutionHint,
  unregisterCustomProviderDef,
  type CustomProviderDef,
} from '../llm/index.js';
import { fetchChannelModels } from './channel-models-fetch.js';
import { daemonPaths } from './serve-daemon.js';
import { writeDiagnosticsFile } from './session-export.js';
import {
  compareSemverFull,
  createNodeUpdateCheckFs,
  recordNotifiedVersion,
  REGISTRY_FALLBACK_NOTE,
  runManualUpdateCheck,
  runStartupUpdateCheck,
  TARGET_RE,
  type ManualCheckResult,
  type StartupCheckDecision,
  type UpdateCheckDeps,
} from './upgrade.js';
import { createDefaultSpawnRunner } from './plugin-install.js';
import { runDirectShellCommand } from './direct-shell.js';
import { installStderrGuard, STDERR_GUARD_CAP } from './stderr-guard.js';
import type { HostRuntime } from './runtime.js';
import { runMarketplaceEntry } from './marketplace-cmd.js';
import { MarketplaceTuiFace } from './marketplace-tui-face.js';
import type { UninstallChoice } from './marketplace-tui-face.js';
import { panelBusyNotice } from './tui-panel-copy.js';
import {
  APPROVAL_POLICY_SESSION_SOURCE_WORDS,
  autoApproveSeatedReceiptNote,
  DANGER_CONFIRM_CANCELLED_RECEIPT,
  withSeatedReceiptNote,
  SANDBOX_MODE_DETAILS,
  SANDBOX_MODE_SHORT,
  THINKING_LEVEL_DETAILS,
  THINKING_LEVEL_SHORT,
  modeShortWord,
  permissionsApprovalLine,
  sandboxModeReceipt,
  thinkingLevelReceipt,
} from './session-tier-copy.js';
import { parsePermissionsArgs, planApprovalPolicySettingsWrite } from './permissions-args.js';
import type { ApprovalPolicySettingsWritePlan } from './permissions-args.js';
import { createMarketFs } from './plugin-market/index.js';
import { createPluginStoreFs, readLedger } from './plugin-store.js';
import { openWebuiFace } from './webui-bridge.js';
import type { WebuiMountKit } from './webui-bridge.js';
import type { PluginRouteRegistry } from '../../plugins/sdk/index.js';
import type { ConversationStack, StartupSession } from './conversation-stack.js';
import { providerApiKeyEnvNames } from './conversation-stack.js';
import { runSetupWizard } from './setup-wizard.js';
import { isSecretArgvSubmission, runCredentialsCommand } from '../../plugins/credentials/index.js';

/**
 * 档位文案与回执单源已迁 host/session-tier-copy.ts（2026-09-18 webui 档位面
 * 受理批——两装配面同源消费律：TUI picker 装配与 webui 桥共用 THINKING_LEVEL_
 * DETAILS / SANDBOX_MODE_DETAILS 两表与两回执拼装函数；07 §4.1 danger 档
 * 行说明位文案钉死句以规范面为唯一引证源）。
 */
/**
 * 静态补全源已迁 host/static-completions.ts（2026-09-23 host 编舞批——本件
 * 尾部原纯补全源块三函数〔commandItems / exitCommandItems /
 * commandArgumentItems〕+ 退出词表两枚整体外迁，与 live-completions.ts
 * 活体值源对称分立；本件装配位经 import 消费——消费处零改动，EXIT_WORDS /
 * EXIT_DESCRIPTIONS 供 /help 命令册同源并流）。当年随迁的 modelShortName
 * 已随 V-4 扫描处置批笔3（2026-10-03）全仓退役——短名推导现源 = channels
 * 侧 modelShortOf（tui-backend 模块私有），static-completions 不再持短名面。
 */

/** TUI 入口选项（main 分派接线 + 测试注入面） */
export interface TuiEntryOptions {
  readonly flags: TuiFlags;
  /** 终端适配器（缺省 ProcessTerminalIO——process stdin/stdout 直连） */
  readonly io?: TerminalIO;
  /** 启动会话策略锚点（缺省 process.cwd()） */
  readonly cwd?: string;
  /** 版本串（OSC title 基线——批 12 真值挂账兑现位；缺席 = 裸名基线） */
  readonly version?: string;
  /** 数据目录（HostRuntimeOptions 透传；缺省 resolveDataDir()（env > 缺省两级）） */
  readonly dataDir?: string;
  /** :memory: 同构形态（诊断测试） */
  readonly memory?: boolean;
  /** 初始 provider 集（测试注入 faux provider） */
  readonly providers?: readonly Provider[];
  /** 模型标识（组合根透传；缺省 BERRY_AGENT_MODEL 覆盖律） */
  readonly model?: string;
  /**
   * 沙箱档位取值器（透传组合根；缺省 workspace-write）。注入位在场即胜过 `-s` /
   * `--preset` 旗标解析值（测试注入面保留控制权——生产路只经旗标）。
   */
  readonly sandboxMode?: () => SandboxMode;
  /**
   * 沙箱档来源标注（透传组合根——/approval status 来源词；测试注入面。缺席时
   * `-s` / `--preset` 旗标解析位注入「CLI --sandbox <档>」/「CLI --preset <名>」）
   */
  readonly sandboxModeSource?: string;
  /**
   * 审批策略档（透传组合根——04 §9 四值闭集；2026-12-05 YOLO 线 Stage 1 增位：
   * R177 `-a/--approval` 与 `--preset` 的解析值经本位下行装配根四层解析的 CLI 层
   * 胜者——会话无策略事件时的回落值）。注入位在场即胜过旗标解析值。
   */
  readonly approvalPolicy?: ApprovalPolicyMode;
  /** 审批策略来源标注（透传组合根——同 sandboxModeSource） */
  readonly approvalPolicySource?: string;
  /** env 面（缺省 process.env；测试隔离 BERRY_AGENT_MODEL） */
  readonly env?: Record<string, string | undefined>;
  /** core: 官方件注册表（缺省 createCorePlugins 单源——批 19a/19b-1 工厂形；测试注入面） */
  readonly corePlugins?: readonly CorePluginReference[];
  /** 指定续接会话 id（sessions resume <id> 的 CLI 载体——在场即按 id 续接，
   * 取代「按 cwd 取最新」缺省策略；07 §5 两选取键互补条） */
  readonly resumeSessionId?: string;
  /** 运行时组装后回调（main.ts attachRuntime——信号/崩溃编舞切运行时本体） */
  readonly onRuntime?: (runtime: HostRuntime) => void;
  /** 装配栈回调（注入面——测试拿真装配栈：跨入口结算通知 e2e 位；与
   * onRuntime/onWebuiOpen 注入面同族先例） */
  readonly onStack?: (stack: ConversationStack) => void;
  /** webui 开面回执（`--port` 在场时开面后回调——测试拿实配端口与 token） */
  readonly onWebuiOpen?: (info: { host: string; port: number; token: string }) => void;
  /** 启动版本检查腿注入面（07 §8.5 第 6 条——缺省产线真身 runStartupUpdateCheck；
   * 测试注桩零网络 + 接线锁。回执消费律单点在装配位：hasUpdate 且该版未提示过
   * → notify + 落 notifiedVersion，其余结局零提示零噪音） */
  readonly startupUpdateCheck?: (
    deps: UpdateCheckDeps & { readonly env: { readonly [key: string]: string | undefined } },
  ) => Promise<StartupCheckDecision>;
  /** /upgrade 薄壳检查腿注入面（07 §8.5 第 2 条——缺省产线真身
   * runManualUpdateCheck；测试注桩零网络 + 回执消费锁，同 startupUpdateCheck
   * 注入面先例。回执消费律单点在装配位：ok 三态呈现 + registryFallback
   * 注记不静默吞） */
  readonly manualUpdateCheck?: (deps: UpdateCheckDeps) => Promise<ManualCheckResult>;
  /** 启动打点件 stderr 落点注入面（07 §4.1 呈现面件 10 批D——缺省
   * process.stderr.write，测试收账零 stderr 污染；门开关 = env
   * BERRY_AGENT_TIMING=1 与注入面正交——sink 在场门关零写出） */
  readonly bootTimingSink?: (text: string) => void;
  /** 启动引导面板单键读注入面（onboarding ob-2——缺省产线真身 = 产线 io
   * raw 窗一键；注入 io 的既有测试与 CI 管道形不注入 = 面板缺席直进主屏
   * ——键源在场律防注入测试死锁；注入键序列 = 面板行为锁测试面） */
  readonly onboardingKey?: () => Promise<string>;
  /**
   * 屏幕模型显式注入位（B6 / B10——tui-screen 设计稿 §7.1 / §7.4）：
   * `'owned'` = 全屏转录驱动（1049 备屏 + 应用自管转录）；`'inline'` = 驻主屏（终端原生
   * scrollback）。显式传入时直接压倒启动消解（供 pty / tmux owned 腿与单测直注）；缺席时
   * 走 B10 启动期一次性模式消解（CLI `--no-alt-screen` > env > settings > 缺省 → 终端限制闸）。
   * 运行时不切换。
   */
  readonly transcriptMode?: TranscriptMode;
  /** 平台覆写位（缺省 `process.platform`——win32 终端限制闸测试注入面） */
  readonly platform?: string;
  /**
   * Apple Terminal over SSH 探针注入面（B10——仅当配置偏好解为 `owned` 且命中 SSH + 无复用器
   * 环境门时调用；缺省真 TTY 走 `probeAppleTerminalOverSsh(io)`，注入 IO 测试缺席时不探）。
   */
  readonly probeAppleTerminalOverSsh?: () => Promise<boolean>;
}

/**
 * TUI 入口四旗标 → 装配根位（R177 先行四枚——2026-12-05 YOLO 线 Stage 1：07 §5
 * L490 / L807 本日批注 ②「`-a` 解析值经 `runTuiEntry` 透传装配根既有
 * `options.approvalPolicy` / `options.sandboxMode` / 模型位」）。纯函数：旗标
 * 解析值 → 两旋钮位（携来源标注——/approval status 来源词，与 run 入口
 * `--read-only` / `--preset` 标注同形）+ 模型位。
 *
 * - `--preset <名>`：两旋钮取预设打包（只动两旋钮不写盘——逐次生效；与 -s / -a
 *   互斥已由解析面执法，故预设在场时两单轴旗标必缺席）。**`-m` 与预设正交**
 *   ——07 L807 主控补充注 ④ 互斥表只有 `-s × --preset` / `-a × --preset`：预设选
 *   的是权限预设、`-m` 选的是模型，预设在场时模型位照并入（2026-12-05 码面冷读
 *   闸须修 F-1 / N1 清偿：修前预设支提前 return 不带 `model`，`berry --preset <名>
 *   -m <模型>` 的 `-m` 被静默吞、装配根模型位回落代码缺省模型）；
 * - `-s` / `-a` 单轴：各取解析值；`-s danger -a auto-approve` 即 YOLO 的全自动启动期显式
 *   达成形——显式启动旗标不弹 R03、不写会话事件、不配对（07 L322 R177 括注
 *   既有裁决；配对只在 R03 确认闸这一个入口）；
 * - `-m`：模型位（与 BERRY_AGENT_MODEL 同位且旗标胜——装配根 `model` 位承逐次
 *   显式、不折持久缺省）。
 */
export interface TuiTierFlagResolution {
  readonly model?: string;
  readonly sandboxMode?: () => SandboxMode;
  readonly sandboxModeSource?: string;
  readonly approvalPolicy?: ApprovalPolicyMode;
  readonly approvalPolicySource?: string;
}

/** 四旗标 → 装配根位（见 TuiTierFlagResolution 注——值域已由解析面执法，本函数只收面） */
export function resolveTuiTierFlags(flags: TuiFlags): TuiTierFlagResolution {
  // 模型位：预设支与单轴支共用同一并入式（两支都要带——`-m` 与 `--preset` 不互斥）
  const modelBit = flags.model !== undefined ? { model: flags.model } : {};
  const presetName = flags.preset;
  if (presetName !== undefined) {
    const preset = approvalPresetOf(presetName);
    if (preset !== undefined) {
      return {
        ...modelBit,
        sandboxMode: () => preset.sandboxMode,
        sandboxModeSource: `CLI --preset ${presetName}`,
        approvalPolicy: preset.approvalPolicy,
        approvalPolicySource: `CLI --preset ${presetName}`,
      };
    }
  }
  return {
    ...modelBit,
    ...(flags.sandbox !== undefined
      ? { sandboxMode: (): SandboxMode => flags.sandbox!, sandboxModeSource: `CLI --sandbox ${flags.sandbox}` }
      : {}),
    ...(flags.approval !== undefined
      ? { approvalPolicy: flags.approval, approvalPolicySource: `CLI --approval ${flags.approval}` }
      : {}),
  };
}

/** footer 档位段取数入参（三轴 boot 基线 + 聚焦会话事件流） */
export interface FooterTiersInput {
  /** 聚焦会话事件流（undefined = 焦点会话未开驱动——三轴全取 boot 基线） */
  readonly events: readonly SessionEvent[] | undefined;
  readonly bootThinking: ThinkingLevel | undefined;
  readonly bootSandbox: SandboxMode;
  readonly bootPolicy: ApprovalPolicyMode;
}

/** footer 档位段取数产出（backend footer.tiers 闭包契约形） */
export interface FooterTiersValue {
  readonly mode: string | null;
  readonly thinking: string | null;
  readonly sandbox: string | null;
  readonly sandboxDanger: boolean;
}

/** 审批决策折面 → 呈现窄形（backend `ApprovalDecisionLineInput` 的结构同形——本层零深面 import） */
export interface ApprovalDecisionLinesValue {
  readonly seq: number;
  readonly decision: 'approve' | 'always' | 'reject';
  readonly summary: string;
  /** 会话级范围（`always` 的会话级形——落史行词面「✓ 本会话不再询问此命令」） */
  readonly scope?: 'session';
}

/**
 * 审批决策折面窄形映射（纯函数——挖掘 31 轮 [1] 两路共用）：呈现谓词滤除（人批三决议档
 * × source=user——isUserApprovalDecision 单源）后剥 fold 专属位（approvalId/source——
 * 呈现载荷零携带）。2026-12-05 YOLO 线 Stage 2b-①：`scope` 位随账（07 §4.1 L417 主控补充注
 * ②——回看 / 投影重建路同判：会话级 always 的决策行呈「✓ 本会话不再询问此命令」）。
 */
export function approvalDecisionLinesOf(
  decisions: readonly FoldedApprovalDecision[],
): readonly ApprovalDecisionLinesValue[] {
  return decisions.filter(isUserApprovalDecision).map(({ seq, decision, summary, scope }) => ({
    seq,
    decision,
    summary,
    ...(scope !== undefined ? { scope } : {}),
  }));
}

/**
 * footer 档位段取数（纯函数——三轴各读聚焦会话 fold 现值 ?? 栈基线；与
 * openThinkingPanel / openPermissionsPanel / `/status` 取数同律）。读失败降级分位
 * （05 §1.1 `session/approval-policy` 行主控补充注 ② + 收尾 R2 勘正）：
 *  - **策略 fold 抛 → 只缩模式词**（思考词与 danger 警示词照取——两轴独立读位）；
 *  - **档位 / 思考 fold 抛 → 维持既有整段缩位**（档位未知时行 2 原词与警示位
 *    无从取值——修前同 try 整段缩位的既有律零变）。
 */
export function footerTiersOf(input: FooterTiersInput): FooterTiersValue {
  // 档位与思考：既有律——任一 fold 抛整段缩位
  let thinking: ThinkingLevel | undefined;
  let sandbox: SandboxMode;
  try {
    thinking =
      input.events !== undefined ? (foldSessionThinkingLevel(input.events) ?? input.bootThinking) : input.bootThinking;
    sandbox = input.events !== undefined ? foldSessionSandboxMode(input.events, input.bootSandbox) : input.bootSandbox;
  } catch {
    return { mode: null, thinking: null, sandbox: null, sandboxDanger: false }; // fail-open 整段缩位（既有律）
  }
  // 策略：独立读位——抛只缩模式词（不连带思考词与 danger 警示词）
  let mode: string | null;
  try {
    const policy =
      input.events !== undefined ? foldSessionApprovalPolicy(input.events, input.bootPolicy) : input.bootPolicy;
    mode = modeShortWord(sandbox, policy); // 模式词按「档 × 策略」对取（session-tier-copy 单源）
  } catch {
    mode = null; // 策略 fold 抛只缩模式词
  }
  return {
    mode,
    thinking: thinking !== undefined ? (THINKING_LEVEL_SHORT[thinking] ?? null) : null,
    sandbox: SANDBOX_MODE_SHORT[sandbox] ?? null,
    sandboxDanger: sandbox === 'danger',
  };
}

/**
 * 会话头卡权限行判据的取数（纯函数——07 篇 L194 本日批注：建卡时取聚焦会话两轴
 * fold 现值 ?? 栈基线，策略轴同取 `session/approval-policy` fold 现值 ?? boot）。
 * 读失败 **fail-open 落栈基线**（头卡是出生快照——判据失败不反噬装配；05 §1.1
 * 行主控补充注 ②「头卡位维持既有 fail-open 落栈基线」）。值词按「档 × 策略」对取
 * （modeShortWord 单源——danger + 配对目标 → 「YOLO」、danger + ask / never → 原词「无沙箱」）。
 */
export function headerTierOf(input: {
  readonly events: readonly SessionEvent[] | undefined;
  readonly bootSandbox: SandboxMode;
  readonly bootPolicy: ApprovalPolicyMode;
}): { readonly sandbox: SandboxMode; readonly policy: ApprovalPolicyMode } {
  try {
    const sandbox =
      input.events !== undefined ? foldSessionSandboxMode(input.events, input.bootSandbox) : input.bootSandbox;
    let policy: ApprovalPolicyMode = input.bootPolicy;
    if (input.events !== undefined) {
      try {
        policy = foldSessionApprovalPolicy(input.events, input.bootPolicy);
      } catch {
        /* 策略读失败 fail-open 落栈基线（档位值照取——两轴独立） */
      }
    }
    return { sandbox, policy };
  } catch {
    return { sandbox: input.bootSandbox, policy: input.bootPolicy }; // 档位读失败 fail-open 落栈基线（既有律）
  }
}

/**
 * 会话头卡权限行值词（07 篇 L194 本日批注——值词随「档 × 策略」对取：非 danger 无此行；
 * danger 档取 modeShortWord 单源：danger + 配对目标 → 「YOLO」、danger + ask / never → 原词
 * 「无沙箱」如实不称 YOLO）。
 */
function headerPermissionWordOf(sandbox: SandboxMode, policy: ApprovalPolicyMode): string | undefined {
  return sandbox === 'danger' ? modeShortWord(sandbox, policy) : undefined;
}

/** lone-ESC 判定窗时长（对齐主屏管线 DEFAULT_ESCAPE_WINDOW_MS = 30ms——
 * tui-backend.ts / engine.ts 两处模块私有不可导入〔通道公开面三名纪律〕，
 * 本地常量同值指源；主屏 lone-ESC 消歧同窗防线） */
const ONBOARDING_ESCAPE_WINDOW_MS = 30;

/**
 * 产线单键读真身（onboarding ob-2 面板装配位消费）：cooked 窗面板行写出后
 * raw 窗收一键（echo 关——键不入回显流），读后复先后验 raw 态（面板期恒
 * cooked 进 cooked 还——backend 起屏自会再进 raw）。原始字节经
 * normalizeOnboardingKey 归一（判据单源在面板件——转义序列不冒充 esc）。
 *
 * lone-ESC 判定窗（主屏 30ms 窗同律）：恰单字符 '\x1b' 的首 chunk 可能是
 * 转义序列被传输拆片的首片（SSH 高延迟/tmux passthrough——方向键 \x1b[A
 * 分两 chunk 到达）——窗内收得续字节则并归整段按转义序列处 unknown（面板
 * 对未知键忽略、循环再读下一键——normalizeOnboardingKey 判据面）；窗尽
 * 无续才返回 'escape'（真单发 Esc，面板退出键）。非 ESC 形零等待直归一。
 */
async function readSingleKeyFromIo(io: TerminalIO): Promise<string> {
  const wasRaw = io.isRaw();
  io.setRawMode(true);
  try {
    let data = await new Promise<string>((resolve) => {
      const unsubscribe = io.onInput((chunk) => {
        unsubscribe();
        resolve(chunk);
      });
    });
    // 判定窗只对恰单字符 ESC 的 chunk 开（预读首片窗——raw 态保持窗全程）
    if (data === '\x1b') {
      const continuation = await new Promise<string | undefined>((resolve) => {
        let settled = false;
        let timer: NodeJS.Timeout | undefined;
        const finish = (value: string | undefined): void => {
          if (settled) return; // 先到者胜（续片/窗尽竞速——恰一笔结算）
          settled = true;
          if (timer !== undefined) clearTimeout(timer); // 定时器恒清（零泄漏）
          unsubscribe();
          resolve(value);
        };
        const unsubscribe = io.onInput((chunk) => finish(chunk));
        timer = setTimeout(() => finish(undefined), ONBOARDING_ESCAPE_WINDOW_MS);
      });
      if (continuation !== undefined) {
        data += continuation; // '\x1b[A' 整段并归——normalize 判 unknown（转义序列）
      }
    }
    return normalizeOnboardingKey(data);
  } finally {
    io.setRawMode(wasRaw);
  }
}
export { readSingleKeyFromIo }; // 测试消费面（exitCommandItems 同先例——单键读真身行为锁）

/** `/tui` 落盘结果（单源供宿主命令与测试共享——运行时不切换，仅持久到下次启动） */
export type TuiModeSaveOutcome =
  | { readonly ok: true; readonly receipt: string }
  | { readonly ok: false; readonly level: 'warn' | 'error'; readonly message: string };

/**
 * `/tui` 开窗期坏文件提示（文案单源——交 `TuiBackend.openTuiModePicker` 按承载模式单落位：
 * owned 发转录区 notify warn 行、inline 落选择器帧内提示行，两处同文）：
 * `settings.json` 格式异常期 `(current)` 观测位可能已过期且本次选定不会保存，
 * 措辞与既有坏文件拒写回执同口径（07 §4.4 话术律——单源件 + 载体间零漂移）。
 */
const TUI_MODE_UNHEALTHY_SETTINGS_NOTICE =
  'settings.json 格式异常——当前标注可能已过期，本次选定不会保存（修复该文件后重试）';

/**
 * `/tui` 模式持久化写盘（屏幕模型 B10——设计稿 §7.4 L321 / L322）：
 * 单键增量写 `settings.json` `fullscreenTranscript`，不改当前会话已定格的屏幕模式；
 * 无数据目录返回 warn，文件损坏期拒绝写入或写盘 I/O 异常返回 error（绝不抛出砸死 TUI），
 * 成功返回单源回执文案；可选 `options` 透传写盘腿（路由警告至 logger）。
 * 写盘腿经不抛包装 `tryWriteHostSettings`（2026-12-09 宿主写盘 I/O 异常收敛律——本位原持
 * 的 try/catch 与 errno 映射函数更名上提为 settings-store 模块级单源后迁经包装；
 * 回执定句不变）。
 */
export function saveTuiModePreference(
  dataDir: string | null,
  fullscreenTranscript: boolean,
  options?: ReadHostSettingsOptions,
): TuiModeSaveOutcome {
  if (dataDir === null) {
    return { ok: false, level: 'warn', message: '无数据目录——TUI 模式无处可写（纯内存诊断模式）' };
  }
  // 写被拒之外的 I/O 异常（权限 / 磁盘 / 临时位冲突）由包装折面：同步输入链不得逃逸砸死 TUI
  const written = tryWriteHostSettings(dataDir, { fullscreenTranscript }, options);
  if (typeof written === 'object') {
    return {
      ok: false,
      level: 'error',
      message: `settings.json 写入失败（${written.reason}）——TUI 模式未保存`,
    };
  }
  if (written === 'rejected') {
    return {
      ok: false,
      level: 'error',
      message: 'settings.json 格式异常期间拒绝写入——TUI 模式未保存（修复该文件后重试）',
    };
  }
  return { ok: true, receipt: formatTuiModeSavedReceipt(fullscreenTranscript) };
}

/**
 * 向导渠道存删腿的 settings 写盘失败回执文本（存删两腿单源——2026-12-09 宿主写盘
 * I/O 异常收敛律：07 篇 L322 行尾批注）：'failed'（I/O 异常折面）取 errno 映射因——
 * 不带原始 errno 串与绝对路径；'rejected'（坏形拒写）维持原句。outro 标题与分档
 * 由流程件按 ok 位定（本函数只供首行文本）。
 */
function channelSettingsWriteFailedText(write: HostSettingsWriteFailure | 'rejected'): string {
  return typeof write === 'object'
    ? `settings.json 写入失败（${write.reason}）——修好后重试`
    : 'settings.json 写入失败（文件格式有误？）——修好后重试';
}

/** /debug 尾窗读初始窗字节（64KiB——开面板读成本钉 O(初始窗 + 扩窗)，不随日志总长增长） */
const LOG_TAIL_INITIAL_WINDOW_BYTES = 64 * 1024;

/**
 * 日志尾行尾窗读（/debug 开面板数据源——E2 尾窗读批）：stat 定 size 后从文件
 * 尾按窗偏移读（openSync + readSync(position)——结构上不触窗前字节），首窗
 * 64KiB；窗内行数不足 maxLines 时窗翻倍扩读，直至盖全文件。
 *
 * **等价性**（与全读 split 形逐行相等——测试 fullReadTail 对照锁）：窗口起点
 * 在文件头之后时首行可能是残行（起点落在行中间；多字节 UTF-8 跨窗边界同理
 * ——替换符行），整行丢弃；丢后行集恒为全读行集的真后缀，行数足够时
 * slice(-maxLines) 与全读尾 maxLines 逐行相同、不足时扩窗到文件头（start=0
 * 首行完整不丢）。尾换行伪行去一与全读形同律。
 *
 * @param logPath 日志路径（open 失败〔未生成/权限〕→ null——开屏同缺席形呈现）
 * @param maxLines 尾行帽（/debug 呈现帽 50）
 * @param initialWindowBytes 初始窗字节（测试注入小窗逼扩窗重读形）
 */
export function readLogTailLines(
  logPath: string,
  maxLines = 50,
  initialWindowBytes = LOG_TAIL_INITIAL_WINDOW_BYTES,
): readonly string[] | null {
  let fd: number | undefined;
  try {
    fd = openSync(logPath, 'r');
    const size = fstatSync(fd).size;
    let window = Math.max(1, initialWindowBytes);
    for (;;) {
      const length = Math.min(window, size);
      const start = size - length; // 窗口起点（length === size 时 = 0 文件头）
      const buf = Buffer.alloc(length);
      // position 形偏移读——只触窗内字节（读中追加的尾部不影响既定窗完整性）
      const bytesRead = readSync(fd, buf, 0, length, start);
      const lines = buf.toString('utf8', 0, bytesRead).split('\n');
      if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop(); // 尾换行伪行去一
      if (start > 0) {
        // 窗口起点在文件头之后——首行可能残（行中起点/UTF-8 跨界），整行丢弃；
        // 丢后行集是全读行集的真后缀（等价性论证见头注），行数不足走扩窗
        lines.shift();
      }
      if (lines.length >= maxLines || length === size) {
        return lines.slice(-maxLines); // 盖全仍不足 = 文件本身行少（诚实全量）
      }
      window *= 2; // 窗内行数不足帽——翻倍扩窗重读
    }
  } catch {
    return null; // 读失败（未生成/权限）——同缺席形诚实呈现
  } finally {
    if (fd !== undefined) closeSync(fd); // 描述符恒还（零泄漏）
  }
}

/**
 * customProviders 写侧合并基（#2）：原始文件键集（readRawCustomProviders 单源）
 * ——不得取 readHostSettings 投影（丢坏形条目后整键覆写会静默清除手编坏形
 * 兄弟条目）。非对象形（数组/字符串——手编深坏形）不展开为合并基：数字键
 * 展开会铸出垃圾条目；此形下读侧已整键忽略，写侧以空基处理。
 */
function rawCustomMergeBase(dataDir: string): Record<string, unknown> {
  const raw = readRawCustomProviders(dataDir);
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : {};
}

/**
 * 键位拒载报文单源（R5 批 10k——双消费位同引，词面漂移即词法锁红；R160 三段式
 * ——07 §4.4 律二 / L253 R160 翻档批注）：①事实句（拒载点名 + detail 自带该拒载形
 * 的出路——registry 单源）；②配置路径（真实 settings.json 路径——
 * `BERRY_AGENT_DATA_DIR` 覆盖后随动，非写死 `~/.berry-agent`）；③下一步「`/help`
 * 查看键位册，或改为未占用的键」（`/keymap` 本体 R153 未落——不指路未落地命令，
 * 落地后改「`/keymap` 查看与改键」）。参数取结构子集（只消费 detail
 * ——KeybindingRejection 类型不在 channels 公开面，本件不深引；同
 * webui/client 结构视界律）。
 */
function keybindingRejectionNote(rejection: { readonly detail: string }, settingsPath: string): string {
  // 乙 N5：和弦域外拒载 detail 已自带出路句（「请改为单键（如 ctrl+q）」），通用尾
  // 「或改为未占用的键」对本形不成立（域外动作换任何和弦皆拒）——此形只缀「/help 查看键位册」
  // 半句（三段式事实 / 位置 / 下一步仍齐）；其余四形回执零变
  const tail = rejection.detail.includes('请改为单键') ? '' : '，或改为未占用的键';
  return `键位覆盖未生效：${rejection.detail}——请检查 ${settingsPath} 的 keybindings 键；/help 查看键位册${tail}`;
}

/**
 * 推理力度步进（R156 ①——纯函数）：沿 THINKING_LEVELS 序向低（-1）或向高（+1）
 * 移动一档；已在端点返 null（由调用位呈报 info 边界文案，不环绕——对标 codex
 * tui/src/chatwidget/reasoning_shortcuts.rs:175-192 next_reasoning_effort）。
 */
function stepThinkingLevel(current: string, direction: -1 | 1): (typeof THINKING_LEVELS)[number] | null {
  const index = (THINKING_LEVELS as readonly string[]).indexOf(current);
  if (index < 0) return null;
  const next = index + direction;
  if (next < 0 || next >= THINKING_LEVELS.length) return null;
  return THINKING_LEVELS[next] ?? null;
}

/**
 * 上次会话未收尾检出（07 §4.1 可续提示注 2026-10-05——boot 完成后一次性）：
 * 候选 = rows 按 updated_at 序（manager.list 同序）首个**人面**会话（origin ∈
 * conversation/fork/import——delegation 子会话与 trigger 无头会话不入「上次
 * 会话」语感）且 ≠ 当前启动会话；判据 = 终态位缺席——05 §4 恢复协议同一把尺
 * （recoverClosers 有合成物 = 存在未闭合结构〔未闭合 turn/压缩对/孤儿 call〕，
 * 正常收尾与用户主动打断皆落真实 closer 不入此列）。当前启动会话排除律：
 * 07 §5 无参启动已自动续接最新会话——续接即恢复收形，再指 /resume 是假动
 * 作；本提示覆盖残余缺口 = 指定 id 续接启动（resumeSessionId 形）时最新
 * 人面会话另有其人且未收尾。会话索引无终位列（05 §9 sessions 表）——「未
 * 正常收尾」从事件日志可推形，本函数即推形。检出返提示文案，零检出返
 * null（零检出零呈现）；纯提示零自动恢复（用户主权——/resume 与否归用户）。
 */
function unclosedSessionNotice(deps: {
  readonly rows: readonly { readonly id: string; readonly origin: string }[];
  readonly currentSessionId: string;
  readonly loadEvents: (sessionId: string) => readonly SessionEvent[];
}): string | null {
  const HUMAN_ORIGINS: ReadonlySet<string> = new Set(['conversation', 'fork', 'import']);
  let candidate: { readonly id: string } | null = null;
  for (const row of deps.rows) {
    if (row.id === deps.currentSessionId) continue; // 当前启动会话排除（头注定形注）
    if (!HUMAN_ORIGINS.has(row.origin)) continue; // 人面会话才入「上次会话」语感
    candidate = row;
    break; // rows 按 updated_at 序——首个命中即最新人面会话
  }
  if (candidate === null) return null;
  const events = deps.loadEvents(candidate.id);
  return recoverClosers(events).length > 0 ? '上次会话未正常收尾——/resume 可继续' : null;
}

/** 运行中任务退出确认计数输入面（R91 ①） */
export interface CountRunningTasksInput {
  readonly focusedSessionId: string;
  readonly otherRunningSessionIds: readonly string[];
  readonly activeSessions: readonly { readonly sessionId: string; readonly origin: SessionOrigin }[];
  readonly isSessionRunning: (sessionId: string) => boolean;
  readonly runningJobs: readonly JobEntry[];
}

/**
 * 运行中任务退出确认计数口径单源（Wave 3b R91 ①——07 §4.1 L252）：
 * 汇聚非聚焦在飞会话（`otherRunningSessionIds` ∪ `activeSessions` 中 `running === true`）与
 * 后台 Job 表中 `running` / `stopping` 条目；对同时落活体会话与 Job 表的后台任务按配对上限扣重，
 * 避免 1 个后台 subagent / trigger / issue 任务被双倍计为 2：
 * - 后台 `subagent` 同时登记 `JobEntry(kind='subagent')` 与 `Session(origin='delegation')`
 *   → 扣减 `min(delegationSessions, subagentJobs)`；无 Job 的同步 one-shot delegation 保留计 1，
 *   排队未建会话的 `subagent` Job 亦保留计 1；
 * - `trigger` / `issue` 同时登记 `JobEntry(kind='trigger' | 'issue')` 与 `Session(origin='trigger')`
 *   → 扣减 `min(triggerSessions, triggerJobs)`；无会话的纯后台 Job（如自定义/非触发器 Job）保留计 1；
 * - 普通用户会话（`conversation` / `fork` / `import`）不进 Job 表，精确累加。
 */
export function countRunningTasksForQuit(input: CountRunningTasksInput): number {
  const originBySession = new Map<string, SessionOrigin>();
  const runningSessions = new Set<string>();
  for (const sid of input.otherRunningSessionIds) {
    if (sid !== input.focusedSessionId) runningSessions.add(sid);
  }
  for (const active of input.activeSessions) {
    originBySession.set(active.sessionId, active.origin);
    if (active.sessionId === input.focusedSessionId) continue;
    if (input.isSessionRunning(active.sessionId)) {
      runningSessions.add(active.sessionId);
    }
  }
  let delegationSessions = 0;
  let triggerSessions = 0;
  for (const sid of runningSessions) {
    const origin = originBySession.get(sid);
    if (origin === 'delegation') delegationSessions += 1;
    else if (origin === 'trigger') triggerSessions += 1;
  }
  const liveJobs = input.runningJobs.filter((entry) => entry.status === 'running' || entry.status === 'stopping');
  let subagentJobs = 0;
  let triggerJobs = 0;
  for (const entry of liveJobs) {
    if (entry.kind === 'subagent') subagentJobs += 1;
    else if (entry.kind === 'trigger' || entry.kind === 'issue') triggerJobs += 1;
  }
  const duplicated = Math.min(delegationSessions, subagentJobs) + Math.min(triggerSessions, triggerJobs);
  return runningSessions.size + liveJobs.length - duplicated;
}

/**
 * 退出收尾摘要用量行（R-10——出屏后 stdout 直写；纯函数供直锁）：
 * `用量：<入> 入 · <出> 出 · <缓存读> 缓存读 · <轮> 轮[ · <费用> <币种>]`
 * token 值取**不补位**的紧凑形（07 篇 L278 token 计数一律紧凑形 ⑤(d)——退出摘要是一次性
 * 快照、非活读数位，不在 ①′ 活读数位定宽律射程）；费用段无上报缺席（/usage 费用行同形）。
 */
export function formatExitUsageLine(usage: ReturnType<typeof foldSessionUsage>): string {
  const costSeg = usage.currency !== null ? ` · ${usage.cost.toFixed(4)} ${usage.currency}` : '';
  return `用量：${formatTokensCompact(usage.input)} 入 · ${formatTokensCompact(usage.output)} 出 · ${formatTokensCompact(usage.cacheRead)} 缓存读 · ${usage.turns} 轮${costSeg}`;
}

/**
 * TUI 主入口。阻塞至用户退出（ctrl+d 空框）或异常；返回进程退出码。
 */
export async function runTuiEntry(options: TuiEntryOptions): Promise<number> {
  // —— 启动动画件（三反馈批D——07 §4.1 呈现面件 10）：io 先于装配构造
  // （构造态零副作用），动画行在 cooked 窗直写 io（零 CSI/OSC 纯文本——
  // ONLCR 交驱动）；raw 窗（io.ready）在装配后才进——进屏序两窗分立
  // （07 §4.1 批D 定形注射程分立：本件非探测类写出）。打点门 = BERRY_AGENT_TIMING=1。
  const io = options.io ?? new ProcessTerminalIO();
  const bootAnimation = new BootAnimation((text) => io.write(text), {
    version: options.version ?? '0.0.0',
    timingEnabled: (options.env ?? process.env).BERRY_AGENT_TIMING === '1',
    ...(options.bootTimingSink !== undefined ? { stderr: options.bootTimingSink } : {}),
  });
  // —— 装配序公共段（12f-3 抽件）：与 dump-config/plugins list 诊断命令同一
  // 合成代码路径（07 §5 :memory: 同构纪律——防侧门件 assembly.ts 唯一真源）；
  // TUI 形 = 真数据目录 + 真库（memory 组合形归诊断命令）——
  // R177 四旗标透传（2026-12-05 YOLO 线 Stage 1——07 §5 L490 / L807）：-s / -a /
  // --preset / -m 的解析值经本入口下行装配根既有两旋钮位与模型位（四旗标互斥
  // 已由解析面执法）。注入位在场即胜（测试注入面保留控制权——来源标注随值同源：
  // 注入位自携来源，旗标解析值的来源标注只在旗标值被取用时注入）
  const tierFlags = resolveTuiTierFlags(options.flags);
  const assembly = await assembleHostStack({
    runtime: {
      ...(options.dataDir !== undefined ? { dataDir: options.dataDir } : {}),
      ...(options.memory === true ? { memory: true } : {}),
    },
    noPlugins: options.flags.noPlugins === true,
    // 快速试件透传（--plugin-file——03 §7 生态启动批 eco-3a；缺席形省键）
    ...(options.flags.pluginFile !== undefined ? { pluginFile: options.flags.pluginFile } : {}),
    ...(options.flags.pluginFlags !== undefined ? { pluginFlags: options.flags.pluginFlags } : {}), // B4 旗标值穿线
    debug: options.flags.debug === true,
    version: options.version ?? '0.0.0',
    ...(options.providers !== undefined ? { providers: options.providers } : {}),
    // 模型位：注入位在场即胜，否则取 -m 旗标解析值
    ...(options.model !== undefined
      ? { model: options.model }
      : tierFlags.model !== undefined
        ? { model: tierFlags.model }
        : {}),
    ...(options.env !== undefined ? { env: options.env } : {}),
    // 沙箱档位 + 来源 / 审批策略 + 来源：注入位在场即胜（来源标注随值同源）
    ...(options.sandboxMode !== undefined
      ? {
          sandboxMode: options.sandboxMode,
          ...(options.sandboxModeSource !== undefined ? { sandboxModeSource: options.sandboxModeSource } : {}),
        }
      : {
          ...(tierFlags.sandboxMode !== undefined
            ? { sandboxMode: tierFlags.sandboxMode, sandboxModeSource: tierFlags.sandboxModeSource }
            : {}),
        }),
    ...(options.approvalPolicy !== undefined
      ? {
          approvalPolicy: options.approvalPolicy,
          ...(options.approvalPolicySource !== undefined ? { approvalPolicySource: options.approvalPolicySource } : {}),
        }
      : tierFlags.approvalPolicy !== undefined
        ? { approvalPolicy: tierFlags.approvalPolicy, approvalPolicySource: tierFlags.approvalPolicySource }
        : {}),
    ...(options.corePlugins !== undefined ? { corePlugins: options.corePlugins } : {}),
    ...(options.onRuntime !== undefined ? { onRuntime: options.onRuntime } : {}),
    // 启动动画供数面（先行件2 83cd378——批D 消费位）：阶段事件 + 插件装载
    // 前达钩子（诊断命令不注两柄 = 零动画零打点——同一装配真源正交于注入）
    onBootStage: (event) => bootAnimation.stage(event.stage, event.phase, event.detail),
    onPluginLoadStart: (pluginId, index, total) => bootAnimation.pluginLoad(pluginId, index, total),
  });
  // 装配返回点收尾（成功/!ok 早退两路共经此点——失败路部分阶段行留存；
  // 幂等 + 悬段入账 + 门开时 stderr 段计时汇总）
  bootAnimation.finish();
  if (!assembly.ok) {
    // 两档呈报：crashed = 意外异常（crash.log 已在装配件内写——memory 形跳过）；
    // 干净退出档 = 启动失败（单活跃机/开库/启用清单损坏——不写 crash.log）
    process.stderr.write(`${assembly.crashed ? `TUI 运行失败：${assembly.message}` : assembly.message}\n`);
    return assembly.exitCode;
  }
  const { runtime, stack, scope, logger, boot, reloader, dispatch, jobRows, inputHistory }: AssemblySuccess = assembly;

  // 装配栈回调（注入面——见 TuiEntryOptions.onStack 注）
  options.onStack?.(stack);

  let exitCode = 0;
  // —— R-10 退出收尾摘要提升位（session 声明在 try 块内——catch/finally 腿
  // 经本两变量桥接）：exitCrashSid = session 已建即记（catch 腿 stderr 会话行
  // 判据——组装期失败未建恰缺席）；exitSummary = quitDone 后聚焦会话用量快照
  //（shutdown 前取——driver 事件面 shutdown 后不可靠）
  let exitCrashSid: string | undefined;
  let exitSummary: { sid: string; usage: ReturnType<typeof foldSessionUsage> } | undefined;
  // —— 持屏期 stderr 抑制释放柄（挖掘 47 轮件 C——装位在 try 内 backend 构造
  // 后，catch 腿可达故 try 外声明先行；缺省 no-op——装桩条件不满足形零副作用）
  let releaseStderrGuard: () => void = () => {};
  try {
    // —— scheduler 挂钟起钟（批 20c——长驻形编舞）：件在场即起（重启补推进
    // + 排首轮轮询），停钟挂 closer（engine 真身定时器非 unref——不挂停钟
    // 会把进程拖活到 60s belt 定时器）；件缺席 = no-op（件禁用语义族）——
    startSchedulerClock(scope, runtime);

    // —— --port webui 统一 HTTP 面开面（批 12f-2c 落、18a-3' 三入口咬合；
    // 03 §10.4 host 接线）：装载后开面（插件注册面先就位）、TUI 挂接前开
    // 网络面（closer 注册序先于 tui-backend——drain 时网络面先收口再出屏）；
    // backend 挂接在桥共用挂载段内完成（与 TuiBackend 并存扇出——多 backend
    // 信封路由按 sessionId 各投各）；横幅在 TUI 起屏后补发（开面时 backends
    // 尚空 notify 扇出无人接帧——见下方 focus 后发）。批 19e 件在场执法：
    // sdk 件缺席 = 面本体件禁用语义族——warn 一行不开面（TUI 屏本体不受
    // 累）；webui 件缺席 = 面开而 /api/* 404（mountKit 缺席形——openWebuiFace
    // 内分档披露，横幅同步分档）——
    let webuiOpen: { host: string; port: number; token: string } | undefined;
    let webuiMounted = false;
    if (options.flags.port !== undefined) {
      const sdkKit = scope.tryGet<{ readonly createFace: unknown; readonly pluginRoutes?: PluginRouteRegistry }>(
        'sdk-http-face',
      );
      if (sdkKit === undefined) {
        process.stderr.write('warn：Web 界面组件未安装——--port 不生效（不影响 TUI 本身）\n');
      } else {
        const mountKit = scope.tryGet<WebuiMountKit>('webui-face-mount');
        webuiMounted = mountKit !== undefined;
        try {
          await openWebuiFace({
            stack,
            runtime,
            port: options.flags.port,
            // B-3（A-4/B2 收口）：toolsOf = boot 全局面工具名锚（hello
            // capabilities.tools 真值——修前 webui 面恒空表）
            toolsOf: () => boot.tools.definitions().map((definition) => definition.name),
            ...(mountKit !== undefined ? { mountKit } : {}),
            // U5-2：插件道路由受理器经 core:sdk kit 透传（snapshot/attachFace）
            ...(sdkKit.pluginRoutes !== undefined ? { pluginRoutes: sdkKit.pluginRoutes } : {}),
            onOpen: (info) => {
              webuiOpen = info;
              options.onWebuiOpen?.(info);
            },
          });
        } catch (error) {
          // 开面失败（如端口占用 EADDRINUSE）= 预期内环境态——干净呈报退 1
          // 不写 crash.log（run-entry :437-442 同档同文；此点尚未起 TUI 屏，
          // finally 仍走 shutdown 六步收口——closer 出屏复原无害）
          process.stderr.write(`--port 开启失败：${error instanceof Error ? error.message : String(error)}\n`);
          return 1;
        }
      }
    }

    // 启动会话策略（07 §5）：无参启动按 cwd 取最新会话——有则续接无则新建；
    // resumeSessionId 在场（sessions resume <id> 的 CLI 载体）= 按 id 续接
    // （与「按 cwd 取最新」互补）——id 缺席干净退 1（打错 id 不造新会话、不
    // 写 crash.log；finally 仍走 shutdown 六步收口，此点尚未起 TUI 屏）
    let session: StartupSession;
    if (options.resumeSessionId !== undefined) {
      let opened;
      try {
        opened = stack.manager.open(options.resumeSessionId);
      } catch {
        process.stderr.write(
          `sessions resume 失败：会话不存在（${options.resumeSessionId}）——用 sessions list 查看现有 id\n`,
        );
        return 1;
      }
      // @ 文件补全锚 = 会话自身工作区根（行面现读；缺席回退启动 cwd）
      const row = runtime.persistence.store.getSessionRow(options.resumeSessionId);
      session = {
        sessionId: opened.sessionId,
        driver: opened.driver,
        resumed: true,
        workspaceRoot: canonicalWorkspaceRoot(row?.workspaceRoot ?? options.cwd ?? process.cwd()),
      };
    } else {
      session = stack.openStartupSession(options.cwd ?? process.cwd());
    }
    // R-10：session 已建即记（catch 腿 stderr 会话行判据——resume 两分支同汇）
    exitCrashSid = session.sessionId;

    // io 已于装配前构造（批D 启动动画直写窗——cooked 窗先于 raw 窗复用同件）
    let quitResolve: () => void = () => {};
    const quitDone = new Promise<void>((resolve) => {
      quitResolve = resolve;
    });

    // —— 聚焦会话工作区锚（三消费位单源：@ 补全 / /rewind 尾参 / /new）：
    // 活体镜像优先（manager.workspaceRootOf——03 §10.7「锚不能走库读」律，
    // /rewind list 与 checkpoint gate 判据真源同面）→ 库行回退（聚焦未补开
    // 驱动窗——冷会话行值）→ 启动会话根兜底。零事件会话（/new 建后首事件
    // 落库前）无库行、真锚只在活体镜像——库读直取会与真源分叉。
    const focusedWorkspaceRoot = (): string => {
      const focused = stack.channels.focusedId;
      if (focused === null) return session.workspaceRoot;
      return canonicalWorkspaceRoot(
        stack.manager.workspaceRootOf(focused) ??
          runtime.persistence.store.getSessionRow(focused)?.workspaceRoot ??
          session.workspaceRoot,
      );
    };

    // 补全命令源：通道核命令表 → '/' 前缀条目；@ 文件段源动态锚（R7 批
    // 10k）——切焦后锚随聚焦会话工作区根（锚取当下真值；FileMentionSource
    // per-query 新铸——全库索引缓存不随源实例换代：repoIndex 缺省走
    // sharedRepoFileIndex 模块级单例，per-root 缓存在途共享跨源稳定）
    const mentionSourceFor = (): FileMentionSource => {
      return new FileMentionSource({ basePath: focusedWorkspaceRoot() });
    };
    // —— 活体值补全依赖（挂账解挂批 2026-09-15——07 §4.1 R6）：/rewind 尾参位
    // 经 core:checkpoint 服务面现取 manifest 清单（scope.tryGet——core-plugins
    // provide 'checkpoint' { store }），按聚焦会话工作区根过滤（与 /rewind list
    // 列点同判据——锚 = manager 活体镜像优先〔focusedWorkspaceRoot〕，聚焦
    // 空悬回退启动会话根）；件缺席 = 该活体位诚实缺席。/plugins 尾参位的
    // pluginReport 经 assembly 装配根 provide 的
    // 'plugin-load-report' 服务面取值（命令面增补批 C2 前段 deferred 兑现——
    // LoadReport 真源 = bootPlugins 回执闭包，/reload 换代即新代投影）；
    // 装配序保序（本件后于 assembleHostStack 执行）在场恒真，tryGet 缺席 =
    // 防御位诚实归静态面。
    const checkpointStore = scope.tryGet<{ readonly store: CheckpointStore }>('checkpoint')?.store;
    const pluginLoadReport = scope.tryGet<{
      readonly report: () =>
        | {
            readonly activated: readonly {
              readonly id: string;
              readonly label?: string;
              readonly mcpServers?: number;
            }[];
            readonly skipped: readonly { readonly id: string; reason?: string }[];
          }
        | undefined;
    }>('plugin-load-report');
    // 统一提及弹层目录源依赖（R38 + R48 + R50）：技能清单取 registry.listEnabled()
    // （滤除用户侧 skillsDisabled 禁用件、保留作者侧 disableModelInvocation 件）；
    // 插件集取 'plugin-load-report'（R48 只消费 activated）
    const mentionCatalogDeps: MentionCatalogDeps = {
      skills: () => scope.tryGet<SkillsRegistry>('skills')?.listEnabled(),
      ...(pluginLoadReport !== undefined ? { pluginReport: () => pluginLoadReport.report() } : {}),
    };
    // goal 服务面（'goal' 窄面 GoalFace——core 件注册；件缺席 = 诚实缺席）
    const goalFace = scope.tryGet<GoalFace>('goal');
    const liveCompletionDeps: LiveCompletionDeps = {
      ...(checkpointStore !== undefined
        ? {
            rewindManifests: async (): Promise<readonly { readonly id: string }[]> => {
              const root = focusedWorkspaceRoot(); // 活体镜像优先（/rewind list 判据真源同面）
              const manifests = await checkpointStore.listManifests();
              return manifests.filter((manifest) => manifest.workspaceRoot === root);
            },
          }
        : {}),
      // /plugins 尾参位活体源（activated ∪ skipped——failed 不入可操作面；
      // 结构子集形直赋——取值器每查询现取，与 rewind 位同族）
      ...(pluginLoadReport !== undefined ? { pluginReport: () => pluginLoadReport.report() } : {}),
      // /goal show|wake|approve|abandon 尾参 goal id 位活体源（service.list()
      // 全量行——/goal list 同一读面；A-6 组γ + abandon 开面批；goal 件缺席 =
      // 该活体位诚实缺席）
      ...(goalFace !== undefined
        ? { goalRows: () => goalFace.service.list().map((row) => ({ id: row.id, objective: row.objective })) }
        : {}),
      // /export|/resume 首参会话 id 位活体源（manager 全量行——/sessions 清单
      // 同一读面；2026-10-01 位逻辑迁 live-completions 第三活体位，本位只注数）
      sessionRows: () => stack.manager.list({}),
    };
    // —— TUI 主题档装配（批 10g——07 §4.1 R2 主题载体条 / 04 §9 ⑥ 注记）：
    // settings.json `theme` 键（dark/light/auto）经 TuiBackendOptions.theme
    // 下装；缺席 = auto（OSC 11 背景探测 + 明暗变化通知——后端内执法）。
    // assembly 装配段已读 settings 策略两键（gaps 填充）但不出面——本件重读
    // （读侧幂等廉价；AssemblySuccess 不为单键扩面）。色域探测材料 = env 面
    // COLORTERM/TERM 两键投影（缺省 process.env——测试注入面同源）。
    const themeLoad =
      runtime.dataDir !== null ? readHostSettings(runtime.dataDir, { warn: (m) => logger.warn(m) }) : null;
    const env = options.env ?? process.env;
    // —— 自定义主题启动下装（/themes 批——07 §4.1 R2 挂账解挂批）：theme 值
    // 域经 settings 校验 = 三内置或合法自定义名；自定义名 = themes/<名>.json
    // 覆盖表现载（载入 null〔坏文件/缺席〕= 回退 auto 探测档——坏文件 warn 已
    // 落 logger，诚实降级不炸启动）；内置三值/缺席 = 无覆盖直落。
    const themeSetting = themeLoad?.settings.theme ?? 'auto';
    // —— TUI 动效门控铸值（挖掘 35 轮 B2+B4——07 §4.1 呈现面动效门控）：
    // settings.json `animations` 键（缺省 true）+ env BERRY_AGENT_TUI_ANIMATIONS
    // =0|1 逐次覆盖（env 胜持久键；无效值 warn 点名走持久键）——单值下装
    // TuiBackendOptions.animations（禁用形 = 转轮退 • dim 静态符 + 忙态 tick
    // 定时器不摆）。
    const animationsEnv = env.BERRY_AGENT_TUI_ANIMATIONS;
    if (animationsEnv !== undefined && animationsEnv !== '0' && animationsEnv !== '1') {
      logger.warn(
        `环境变量 BERRY_AGENT_TUI_ANIMATIONS 值无效（${animationsEnv}——须 0|1），忽略走 settings.json animations 键`,
      );
    }
    const animationsEnabled =
      animationsEnv === '0' ? false : animationsEnv === '1' ? true : (themeLoad?.settings.animations ?? true);
    // —— 屏幕转录模式启动期一次性消解（屏幕模型 B10——设计稿 §7.4 消解律与运行时降级追注）：
    // 优先级：CLI `--no-alt-screen` > env `BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT=0|1` >
    // settings `fullscreenTranscript` > 缺省 inline → 终端限制闸（win32 期 3 前恒 inline；
    // Apple Terminal over SSH 自动降级回 inline 并于首画后发一次性告知）。
    // `options.transcriptMode` 显式注入位保留给 pty/单测直注；运行时永不切换。
    // `backendIo`：探针跑过之后 = 输入回放适配器（窗内字节与持有期字节回放给后端首订阅——
    // 引导面板单键读同样经它，防持有监听重复收账）；未探则与 `io` 同一对象。
    let backendIo: TerminalIO = io;
    let resolvedTranscriptMode: TranscriptModeResolution;
    if (options.transcriptMode !== undefined) {
      resolvedTranscriptMode = { mode: options.transcriptMode };
    } else {
      const transcriptModeEnvRaw = env[TRANSCRIPT_MODE_ENV];
      if (classifyTranscriptModeEnv(transcriptModeEnvRaw) === 'invalid') {
        logger.warn(
          `环境变量 ${TRANSCRIPT_MODE_ENV} 值无效（${transcriptModeEnvRaw}——须 0|1），忽略走 settings.json fullscreenTranscript 键`,
        );
      }
      const modeInputs = {
        cli: { noAltScreen: options.flags.noAltScreen },
        env,
        settings: themeLoad?.settings,
        platform: options.platform ?? process.platform,
      };
      let appleTerminalOverSsh = false;
      if (resolveTranscriptModeDetail(modeInputs).mode === 'owned' && shouldProbeAppleTerminalOverSsh(env)) {
        if (options.probeAppleTerminalOverSsh !== undefined) {
          try {
            appleTerminalOverSsh = await options.probeAppleTerminalOverSsh();
          } catch (err) {
            logger.warn(
              `Apple Terminal SSH 探测失败（保守维持原模式）：${err instanceof Error ? err.message : String(err)}`,
            );
          }
        } else if (options.io === undefined && process.stdin.isTTY === true && process.stdout.isTTY === true) {
          // 产线真身：仅真 TTY 进程探（注入 IO 的测试与管道形态不触达）；探针各失败形态自带保守判否
          const outcome = await probeAppleTerminalOverSsh(io);
          appleTerminalOverSsh = outcome.appleTerminal;
          backendIo = withReplayedInput(io, outcome.replay);
        }
      }
      resolvedTranscriptMode = resolveTranscriptModeDetail({ ...modeInputs, appleTerminalOverSsh });
    }
    // —— 活动指示样式铸值（R21——settings.json `activityIndicator` 键，缺省
    // bullet；读侧值域校验已拦坏值——装配缺席注入律同 animations；无 env 覆盖位）
    const activityIndicator = themeLoad?.settings.activityIndicator ?? 'bullet';
    // —— `/sessions` 切换器视图密度铸值（R174——04 篇 L354 settings `sessionPickerView` 键，缺省 normal）
    const sessionPickerView = themeLoad?.settings.sessionPickerView ?? 'normal';
    // —— 桌面通知门铸值（挖掘 36 轮 notify-osc9——07 §4.1 件 7 第三写点）：
    // env BERRY_AGENT_TUI_NOTIFY = auto|osc9|bel|off（缺省 auto；坏值 warn 点名
    // 忽略走缺省——animations 律同构）。载波探测材料 = env **引用**直传
    // （backend 内 detectNotifyCarrier 每次发送现读——R13：TMUX 在场先走二级探针
    // KITTY_WINDOW_ID / WEZTERM_VERSION / GHOSTTY_RESOURCES_DIR / ITERM_*；原
    // TERM_PROGRAM/TMUX 两键启动期投影快照不再适用——投影既漏探针键又定格）。
    const notifyEnvRaw = env.BERRY_AGENT_TUI_NOTIFY;
    if (
      notifyEnvRaw !== undefined &&
      notifyEnvRaw !== 'auto' &&
      notifyEnvRaw !== 'osc9' &&
      notifyEnvRaw !== 'bel' &&
      notifyEnvRaw !== 'off'
    ) {
      logger.warn(`环境变量 BERRY_AGENT_TUI_NOTIFY 值无效（${notifyEnvRaw}——须 auto|osc9|bel|off），忽略走缺省 auto`);
    }
    const desktopNotify =
      notifyEnvRaw === 'osc9' || notifyEnvRaw === 'bel' || notifyEnvRaw === 'off' ? notifyEnvRaw : 'auto';
    // —— 链接呈现档进程级一次解析（R105 ①——2026-12-03 07 篇 L274 3c 规范先行「终端
    // 分档是探测非开关——门律维持不增 settings 键」）：detectHyperlinkCarrier 纯函数
    //（支持终端 LabelOnly / Apple Terminal·Warp·dumb·未知·multiplexer·TERM screen 起头·
    // tmux 起头·STY·非 tty 取 WithDestination——判据与通知载波探测分表）启动期定格后不翻（span
    // 文本随档变 → 行集几何变，流式判稳须恒在同一进程级常量下）；cwd 闭包 = 聚焦会话
    // 工作区根（本地链接目标相对化之本——doc 构造时现读）。流式 / 定稿 / 回看器三路经
    // doc 构造读本槽同注。tty 位 = 真终端 IO（注入 IO 形〔测试〕按非 tty 论）；同进程
    // 再起跑沿首次档位（首写定格——拒写即 warn 点名，不绕）。
    const linkPinned = configureProcessLinkContext(
      detectHyperlinkCarrier(hyperlinkEnvOf(env, options.io === undefined && process.stdout.isTTY === true)),
      focusedWorkspaceRoot,
    );
    if (!linkPinned) {
      logger.warn('链接呈现档已按首次起跑定格，本次环境探测结果未采用（同进程不中途翻——R105）');
    }
    // —— 触发档白名单下装（挖掘 37 轮 settings-notify-key——挂账解挂：settings
    // 第七键 notifyTriggers 直通 TuiBackendOptions.notifyTriggers，backend 构造
    // 期铸集单点消费；缺席 = 四档全集〔缺席注入律——旧装配零扰动〕，空数组 =
    // 显式全静默。载波门 desktopNotify 与本键两维分立——载波定「经哪条道发」、
    // 本键定「哪些事值得发」，载波关先于档位短路。无 env 逐次覆盖位（档集合
    // 无单值 env 语义形——animations 单值键先例不随迁）。
    const notifyTriggers = themeLoad?.settings.notifyTriggers;
    // 通知时机条件（R73——settings notifyCondition 键：unfocused 缺省 / always 聚焦也发；
    // 值域校验在读侧——此处透传合法值，缺席 = backend 缺省 unfocused）
    const notifyCondition = themeLoad?.settings.notifyCondition;
    const isCustomTheme = themeSetting !== 'dark' && themeSetting !== 'light' && themeSetting !== 'auto';
    const customThemeOverlay =
      isCustomTheme && runtime.dataDir !== null
        ? loadCustomThemeColors(runtime.dataDir, themeSetting, { warn: (m) => logger.warn(m) })
        : null;
    // 坏自定义文件回退档（auto）——backend 下装位单值消费
    const startupThemeSetting = isCustomTheme && customThemeOverlay === null ? 'auto' : themeSetting;

    // —— TUI 本地命令族（07 §4.1 命令面增补批——/status /debug /skills 副屏
    // 三件）：副屏/瞬时交互族 = UiBackend 实装层本地拦截（/exit 批先例——恰
    // 零参命中 run() 终局、带参形用法 fail-loud、不进通道核命令表：webui
    // 零污染）。一切边外面（skills registry / settings 读面 / daemon.log /
    // 插件清单）经本装配根注入到达——run 闭包开面板时现取（新鲜数据快照
    // 档；副屏占用时 open* false → notify 诚实降级，与 /help 同律）。闭包
    // 捕获构造后 backend 柄——仅输入期触发无 TDZ（onSubmit 同先例）。
    const openStatusPanel = (): void => {
      // 聚焦会话（空悬回退启动会话）——短 id / cwd 短名 / 轮次行数据源
      const sid = stack.channels.focusedId ?? session.sessionId;
      // 工作区根单源收编（活体镜像统一批第四消费位）：@ 补全 / /rewind 尾参 /
      // /new 三位既走 focusedWorkspaceRoot，本位同律——活体镜像优先（零事件
      // 会话无库行，库读回退启动根会与 footer 活体根同会话两面分叉）
      const root = focusedWorkspaceRoot();
      const driver = stack.driverOf(sid);
      // 轮次 null = driver 缺席（焦点会话未开驱动——registry.focus 纯投影路
      // 可达）不可知不虚报：/status 面板轮次行缺席不推行（与 git/今日同律；
      // /usage 从持久日志折恒有数——两读面口径分立）
      const turns = driver === undefined ? null : foldSessionUsage(driver.session.events()).turns;
      // 模型可用档计数（ux-4 翻档——凭证就绪过滤宇宙三处一句第三位：/status
      // 计数//model 面板/ctrl+p 循环同 configuredModelEntries 单源；词面「可用
      // N 档」与 status-viewer 单源）
      const modelCount = configuredModelEntries().length;
      // env 白名单三键（04 §7 白名单制——凭证与 token 恒不入面；空串同未设）
      const envValue = (key: string): string | null => {
        const value = env[key];
        return value !== undefined && value !== '' ? value : null;
      };
      // git 支名@短哈希（V-3 注⑦②——footer ⎇ 段退役迁此）：值形四态 =
      // 支名@短哈希 / 支名@（哈希读失败）/ @短哈希（detached）/ null（非库
      // ——不推行不虚报）；开屏一次现算（footer 期逐帧读盘退役）。
      // 折取单源 channels/tui/status/footer.ts 双拼形并排——本位走
      // gitHeadCompactLabel（紧凑列值形；footer 行2 是 gitHeadSuffix 后缀
      // 形——双实现散拷贝已随 2026-10-04 单源化批收敛，翻档义务解除）
      const git = readGitHead(root);
      const gitHead = gitHeadCompactLabel(git);
      // R87 行集增六行供数（07 篇 L293 批注——开屏一次现取快照档）：
      // ① 思考档位裸词（THINKING_LEVEL_SHORT 单源去「思考」前缀——模型行括号段「思考 高」）；
      // ② 凭证来源位（供血胜者：绑定行胜出 → 「绑定行」，否则 env 供血 → 「环境变量」）；
      // ③ 权限行（SANDBOX_MODE_SHORT + 审批策略原值——恒取通式「原词（策略原值）」；
      //    「完全访问」特判已随 2026-12-05 YOLO 线 Stage 0 勘正删除——never = 直接拒）；
      // ④ 指令文件（project-instructions 发现器同源——只取路径不读文；相对 cwd；缺席 <无>）；
      // ⑤ 会话题 / 派生自（sessions 行——零事件会话无行即缺席）；⑥ Token 用量（fold 同源）。
      // 取数改会话现值（2026-12-05 YOLO 线 Stage 0——07 篇 L293 本日批注 ③）：权限行
      // 档位半边与模型行思考级别读**聚焦会话 fold 现值 ?? 栈基线**（与 footer 行 1
      // 取数同源；修前取 stack.sandboxMode / stack.thinkingLevel 两 boot 值——
      // conversation-stack 两 getter 自注「只回 boot，不是执法面」，同屏 footer 显 YOLO
      // 而 /status 显「工作区写（ask）」即此病）。driver 缺席（焦点会话未开驱动）=
      // 回落栈基线；开屏一次现取、快照档 resize 不重算（开屏快照档律维持）。读失败
      // （fold 坏词 fail-loud 抛）不在此吞——落点是命令腿通用「命令异常：」回执
      // （05 §1.1 session/approval-policy 行主控补充注 ②：/status 呈现位读失败不炸
      // 请求、由后端 maybeHandleLocalCommand 兜底呈报）。
      const tierEvents = driver?.session.events();
      const thinking =
        tierEvents !== undefined ? (foldSessionThinkingLevel(tierEvents) ?? stack.thinkingLevel) : stack.thinkingLevel;
      const sandboxMode =
        tierEvents !== undefined ? foldSessionSandboxMode(tierEvents, stack.sandboxMode) : stack.sandboxMode;
      // 策略半边（2026-12-05 YOLO 线 Stage 1——07 篇 L293 本日批注 ③「策略半边随 Stage 1
      // 补齐」）：聚焦会话 session/approval-policy fold 现值 ?? 栈基线；行值恒取通式
      // 「原词（策略原值）」不显 YOLO 换词（④）
      const approvalPolicy =
        tierEvents !== undefined ? foldSessionApprovalPolicy(tierEvents, stack.approvalPolicy) : stack.approvalPolicy;
      const credentialSource =
        stack.modelCredentialStatus() === 'ready'
          ? stack.bindingApiKeyOf(stack.model) !== undefined
            ? '绑定行'
            : '环境变量'
          : undefined;
      const instructionsPath = discoverProjectInstructions(root, { readBytes: () => Buffer.alloc(0) }).found?.path;
      const sessionRow = runtime.persistence.store.getSessionRow(sid);
      const usage = driver === undefined ? null : foldSessionUsage(driver.session.events());
      if (
        !backend.openStatus({
          version: options.version ?? '0.0.0',
          model: stack.model,
          modelCount,
          thinkingLevel:
            thinking !== undefined ? (THINKING_LEVEL_SHORT[thinking] ?? thinking).replace(/^思考/, '') : undefined,
          // 模型凭证态 + 完整值（ob-2 态 + C-4 全明文翻裁值）：开屏现算注入
          // ——人面所见即供血（env 供血值/绑定行胜出原值）；env 三键白名单
          // 行集维持（04 §7——值只进凭证行不扩 env 键面）
          modelCredential: stack.modelCredentialStatus(),
          modelCredentialKey: stack.modelCredentialKeyOf() ?? null,
          modelCredentialSource: credentialSource,
          permissions: permissionsValue(SANDBOX_MODE_SHORT[sandboxMode] ?? sandboxMode, approvalPolicy),
          instructionsFile: instructionsPath !== undefined ? relative(root, instructionsPath) : null,
          sessionTitle: sessionRow !== undefined ? (sessionDisplayTitleOf(sessionRow) ?? null) : null,
          forkedFrom: sessionRow?.origin === 'fork' ? (sessionRow.parentId ?? null) : null,
          tokenUsage: usage === null ? null : { input: usage.input, output: usage.output },
          sessionId: sid,
          cwdLabel: basename(root),
          // 工作区全路径（挖掘 44 轮件 C——codex /status Directory 行同形）：
          // $HOME 下 ~ 相对形（homeRelativePath 纯函数注入 home——面板不见
          // env 边外面律维持）；footer 仍走 cwdLabel 短名零动
          cwdFull: homeRelativePath(root, homedir()),
          gitHead,
          turns,
          // 今日全道耗（V-4 注⑪⑤——footer 今日段退役迁此）：快照档开屏现读
          // （allLanesSpentToday 呈现口径读面——与闸门口径分立）；零耗不推行
          todaySpent: stack.llm.allLanesSpentToday(),
          dataDir: runtime.dataDir,
          theme: backend.themeChoice,
          env: [
            { key: 'BERRY_AGENT_MODEL', value: envValue('BERRY_AGENT_MODEL') },
            { key: 'BERRY_AGENT_DATA_DIR', value: envValue('BERRY_AGENT_DATA_DIR') },
            { key: 'BERRY_AGENT_LOG_LEVEL', value: envValue('BERRY_AGENT_LOG_LEVEL') },
          ],
        })
      ) {
        backend.notify(panelBusyNotice('状态页'), { level: 'warn' });
      }
    };

    const openDebugPanel = (): void => {
      const dataDir = runtime.dataDir;
      // daemon.log 尾行快照——帽 50 行、开屏一次只读（活体跟随挂账——/history
      // 快照档同律）；尾窗偏移读（E2——读成本钉 O(64KiB+扩窗)，不随日志总长
      // 无界）；:memory: 无数据目录 = 路径缺席，文件不在 = 快照缺席
      const logPath = dataDir !== null ? daemonPaths(dataDir).logPath : null;
      const tail = logPath !== null ? readLogTailLines(logPath) : null;
      // settings 解析态——开面板时收集 warn sink 重读（读侧幂等廉价；坏值/
      // 拒载与键位拒载在此集中面呈现，不搅装配期 logger 流）
      const settingsWarns: string[] = [];
      const settingsLoad = dataDir !== null ? readHostSettings(dataDir, { warn: (m) => settingsWarns.push(m) }) : null;
      // R160 三段式的配置路径段（dataDir 缺席 = 装配早期降级形——退缺省位写法）
      const settingsJsonPath = dataDir !== null ? join(dataDir, SETTINGS_BASENAME) : '~/.berry-agent/settings.json';
      if (
        !backend.openDebug({
          daemonLogPath: logPath,
          daemonLogTail: tail,
          logLevel:
            env.BERRY_AGENT_LOG_LEVEL !== undefined && env.BERRY_AGENT_LOG_LEVEL !== ''
              ? env.BERRY_AGENT_LOG_LEVEL
              : options.flags.debug === true
                ? 'debug（--debug 旗标）'
                : 'info（默认）',
          settingsKeys: settingsLoad !== null ? Object.keys(settingsLoad.settings) : [],
          settingsWarnings: [
            ...settingsWarns,
            ...backend.keybindingRejections.map((rejection) => keybindingRejectionNote(rejection, settingsJsonPath)),
          ],
          sqlitePath: runtime.persistence.store.dbPath,
          pluginIds: boot.report.activated.map((activated) => activated.id),
        })
      ) {
        backend.notify(panelBusyNotice('调试页'), { level: 'warn' });
      }
    };

    const openSkillsPanel = (): void => {
      // skills 服务面（core:skills provide 'skills'）——件缺席 = 诚实拒不开屏
      const registry = scope.tryGet<SkillsRegistry>('skills');
      if (registry === undefined) {
        backend.notify('skills 插件未安装——暂无技能清单', { level: 'warn' });
        return;
      }
      const skillsDisabledCtl = scope.tryGet<{
        readonly list: () => readonly string[];
        readonly setEnabled: (skillDir: string, enabled: boolean) => readonly string[];
      }>('skills-disabled');
      // R50 `/skills` 三项动作菜单（技能清单 / 启用·禁用技能 / 完整清单）：
      // 开关视图恒全列（含作者侧 disableModelInvocation 件）；完整清单滤除用户禁用件，
      // enter 翻档插入 `$name `（R49）
      const allSkills = registry.list();
      const opened = backend.openSkillsMenu({
        toggles: allSkills.map((skill) => ({
          name: skill.name,
          displayName: skillDisplayName(skill),
          description: skill.description,
          baseDir: skill.baseDir,
          enabled: !registry.isDisabled(skill),
          authorHidden: skill.disableModelInvocation,
        })),
        onToggle: (baseDir, enabled) => {
          // setEnabled 先于写盘不回滚（2026-12-09 宿主写盘 I/O 异常收敛律——07 篇 L322 行尾批注）：
          // 开关本次运行内已生效；写盘经不抛包装——'failed' 回传编排层包装层（面板走自身
          // 收层路后发 error 带映射因）；'rejected'（坏形拒写）留层发 warn——不对称登记
          const nextDisabled = skillsDisabledCtl?.setEnabled(baseDir, enabled);
          if (nextDisabled === undefined || runtime.dataDir === null) return;
          const write = tryWriteHostSettings(
            runtime.dataDir,
            { skillsDisabled: nextDisabled },
            { warn: (m) => logger.warn(m) },
          );
          if (write === 'rejected') {
            backend.notify('settings.json 坏形，技能开关仅本次生效未落盘', { level: 'warn' });
          }
          return write;
        },
        onFull: () => {
          const enabledSkills = registry.listEnabled();
          if (
            !backend.openSkills(
              enabledSkills.map((skill) => ({
                name: skill.name,
                description: skill.description,
                layer: skill.providerId,
                hidden: skill.disableModelInvocation,
              })),
            )
          ) {
            backend.notify(panelBusyNotice('技能清单'), { level: 'warn' });
          }
        },
      });
      if (!opened) {
        backend.notify(panelBusyNotice('技能菜单'), { level: 'warn' });
      }
    };

    // —— 主题选定闭包（/themes 批——选定即换装 + 持久化单点）：三内置 = 直落
    // 档无覆盖；自定义名 = 现载覆盖表（null = 坏文件——warn 呈报保持既有档，
    // 坏文件拒载律）；换装走 backend.setThemeChoice 单入口（OSC 11 探测开闭
    // 编舞后端内执法）。持久化 = settings.json 只写 theme 键（写侧合并面保
    // 留未知键）；坏形期拒写 'rejected' = 换装照做 + 诚实呈报暂离（运行态不
    // 回滚——重启回落盘态）。写盘 I/O 异常（2026-12-09 宿主写盘 I/O 异常收敛律
    // ——07 篇 L322 行尾批注）：换装先于写盘不回滚，写盘经不抛包装——'failed' 出
    // level error 带映射因（成功态维持零回执）；I/O 异常不得从同步输入链逃逸。
    const selectTheme = (name: string): void => {
      if (name === 'dark' || name === 'light' || name === 'auto') {
        backend.setThemeChoice(name, null);
      } else {
        const overlay =
          runtime.dataDir !== null
            ? loadCustomThemeColors(runtime.dataDir, name, { warn: (m) => logger.warn(m) })
            : null;
        if (overlay === null) {
          backend.notify(`主题 ${name} 加载失败——保持当前主题（详见日志）`, { level: 'warn' });
          return;
        }
        backend.setThemeChoice(name, overlay);
      }
      if (runtime.dataDir !== null) {
        const write = tryWriteHostSettings(runtime.dataDir, { theme: name }, { warn: (m) => logger.warn(m) });
        if (typeof write === 'object') {
          backend.notify(`主题已切换，但未保存：settings.json 写入失败（${write.reason}）`, { level: 'error' });
        } else if (write === 'rejected') {
          backend.notify('主题已切换，但保存失败：settings.json 格式有误——修好后可再保存', { level: 'warn' });
        }
      }
    };

    // —— 模型选定与面板装配闭包（UX 对标批 ux-4 /model——TUI 本地拦截族；
    // 挖掘 52 轮件 B durable 化翻档）：动作与模型循环键（global.model-cycle——
    // 缺省键自 R55 撤下、可自绑）委派同源——两入口一动作
    //（onModelCycle 算档后即委派本闭包——动作体单源，不持第二拷贝）；清单
    // 单源 = llmRuntime 目录现取（循环键宇宙同一读面不造第二清单）。落账走
    // conversation 公开面单写者 setSessionModel（05 §1.1 单写者律——宿主装配
    // 独占；append 即切换、resume 重放即恢复，重启不再回落装配基线）；目标
    // 会话 = 聚焦位（selectSandbox 同位律），生效时机 = 下一 run 起（driver
    // 取值器 run 起钉定 fold 现值——mid-run 切换下一 run 生效）。直播腿切线
    // 块随落账入 transcript（transcript 恒显聚焦会话——切焦经 onRepaint
    // 同步，选择期 sid 即屏上会话）；footer 行1 模型槽（V-4 注⑪②
    // ——setFooterModel 回迁）：切换即活写短名（id 尾段）
    // 持久缺省落键单点（2026-11-09 持久化批——写径两位共脚）：/model 面板
    // （含循环键委派）与 /setup 向导切模型两入口一动作族，落键同走本
    // 闭包（settings 第八键单键增量——writeHostSettings 只动携带键、不触键
    // 清除）。dataDir 缺席（无数据目录运行形）= 无持久位可落，回 'absent'
    // 静默（theme 律同形）；'rejected' = 文件坏形拒写，调用方指路不阻断切换；
    // 'failed' 形 = 写盘 I/O 异常（2026-12-09 宿主写盘 I/O 异常收敛律——07 篇 L322
    // 行尾批注：写盘经不抛包装 tryWriteHostSettings，原「writeHostSettings 无 try
    // 同步上抛砸死 TUI」形退役），携 errno 映射的用户面因，调用位零接触原始错。
    // 记缺省即刷新进程内基线（2026-12-07 规范先行批注——04 篇 L178 行尾）：记缺
    // 省的主动作（面板 Enter / 循环委派）在落会话事件与写第八键的同一步换栈基线
    // 档（stack.setModel——与向导腿同口；刷新先于写键、不依赖写键结果）——见
    // applySessionModel 主动作支注。
    const persistDefaultModel = (spec: string): HostSettingsWriteResult | 'absent' | HostSettingsWriteFailure => {
      if (runtime.dataDir === null) return 'absent';
      return tryWriteHostSettings(runtime.dataDir, { defaultModel: spec }, { warn: (m) => logger.warn(m) });
    };

    const applySessionModel = (spec: string, persistDefault: boolean): void => {
      const sid = stack.channels.focusedId ?? session.sessionId;
      const driver = stack.driverOf(sid);
      if (driver === undefined) {
        backend.notify('先进入一个会话，再切换模型', { level: 'warn' });
        return;
      }
      setSessionModel(driver.session, spec);
      // 直播腿切线块：seq = 刚落 durable 事件位（append 后日志末位——append
      // 即数组尾推，length-1 尾锚单源）
      backend.appendModelChangeLine({ seq: driver.session.events().length - 1, model: spec });
      backend.setFooterModel(spec);
      let detail: string;
      let level: 'info' | 'error' = 'info';
      if (!persistDefault) {
        // R167 / 07 篇 L336：`s` 会话级次要动作只写 session/model 事件、不写 settings
        // 第八键、不刷栈基线（仅本会话——其后新开的会话仍取基线）
        detail = '仅本会话，下一轮起生效';
      } else {
        // 记缺省即刷新进程内基线（2026-12-07 规范先行批注——04 篇 L178 行尾）：修前
        // 本支只做「落会话事件 + 写第八键」两件、不调栈基线换档——进程内基线停在
        // 启动时解析出的旧缺省，同进程新开的会话（/new、会话切换器新建）与
        // defaultModel() 消费位（memory review / consolidate 等不带逐次 model 的单发）
        // 仍用旧模型。定形 = 凡写第八键的用户显式选定在同一步刷新栈基线（与 /setup
        // 向导腿同口 setModel）；消费位三处既有结构随动、零新面——新开会话起始模型
        //（fold 缺席回落位）、后台单发 defaultModel()、配置面；带 session/model 事件
        // 的既有会话读自身事件、不受影响。三层解析序（-m > env > 第八键）只辖启动
        // 期——显式位 / env 在场时本支同样刷新、不回写显式位与 env，重启后仍由显式
        // 位 / env 胜出。
        // 刷新不依赖写键结果、置于写键之前（主控补充注 ②）：written / rejected /
        // absent / failed 四形都照刷——第八键被拒（settings.json 坏形）或写盘 I/O 异常
        // 时本次运行内新会话与后台任务仍跟随用户选定（跨启动的持久位未落——回执沿用
        // 「默认未记」如实呈报）；写键的 I/O 异常经不抛包装折面、不连坐刷新。
        stack.setModel(spec);
        // 写径两位之一（2026-11-09 持久化批——用户显式选定即记缺省）：notify
        // 附落键回执——已记点名、拒写指路、dataDir 缺席静默（三态单句不叠报）。
        // 词面遵 07 §4.4 禁替表：用户面「缺省」替「默认」。
        // 写盘 I/O 异常形（2026-12-09 宿主写盘 I/O 异常收敛律——07 篇 L322 行尾批注）：
        // 整句升级 level error「…；默认未记——settings.json 写入失败（{映射因}）」——沿
        // L336 定句前半与生效时点半边；过渡期登记：R202 settingsWriteReceipt 落地前
        // 无 §4.4 律二第三段（出路句）。
        const persist = persistDefaultModel(spec);
        const failed = typeof persist === 'object' ? persist : undefined;
        const suffix =
          persist === 'written'
            ? '，已记为默认'
            : persist === 'rejected'
              ? '；默认未记——settings.json 写入失败'
              : failed !== undefined
                ? `；默认未记——settings.json 写入失败（${failed.reason}）`
                : '';
        detail = `下一轮对话起生效${suffix}`;
        if (failed !== undefined) level = 'error';
      }
      backend.notify(`模型已切换：${spec}（${detail}）`, { level });
    };
    const selectModel = (spec: string): void => applySessionModel(spec, true);
    const selectModelSessionOnly = (spec: string): void => applySessionModel(spec, false);
    // 已配置渠道模型清单单源（2026-10-16 ux-4 翻档落码——凭证就绪过滤宇宙）：
    // 判据 = modelCredentialStatus === 'ready'（向导 credentialReadyOf 同锚——
    // env 键 ∨ 绑定行现算，自定义渠道天然走绑定行）；/model 面板、ctrl+p 循环、
    // /status 计数三处一句闭环同源（修前三处独立全列展开）。过滤快照档——开
    // 面板/击键时现取，不加凭证变更事件（07 ux-4 明裁：向导录完 key 不重开
    // 面板不见新条目属预期——向导收尾回执指路既有）。
    // /model 描述列（07 §4.1 2026-12-03 R168 描述列 + 2026-12-13 内置模型知识表批扩充——
    // 四段固定序 `{compactCtx} 上下文[（估算）]` · `支持思考` · `支持图片` · `{host}`，
    // 有则显、以 ` · ` 连接）：① 自定义渠道模型 contextWindow 溯源为 'placeholder'
    // （未命中知识表而落 128K 兜底）时上下文段附「（估算）」——溯源侧表单源
    // modelMetaSourceOf，不另立第二套判断；② 模型 input 含 'image' 追加「支持图片」
    // （对齐「支持思考」口径——内置一方模型与自定义渠道模型同律显示）。
    const formatModelDescription = (
      model: {
        readonly id: string;
        readonly provider: string;
        readonly contextWindow?: number;
        readonly reasoning?: boolean;
        readonly input?: readonly string[];
        readonly baseUrl?: string;
      },
      customChannel: boolean,
    ): string | undefined => {
      const parts: string[] = [];
      if (typeof model.contextWindow === 'number' && model.contextWindow > 0) {
        // 窗口数取紧凑形单源（07 篇 L278 token 计数一律紧凑形 ②(h)）——与行 1 上下文槽的
        // 窗读数同式（8,192 → 8.19K、1,048,576 → 1.05M）；此前本地散拷格式器取整（8K / 1M）
        const estimated = customChannel && modelMetaSourceOf(model.provider, model.id)?.contextWindow === 'placeholder';
        parts.push(`${formatTokensCompact(model.contextWindow)} 上下文${estimated ? '（估算）' : ''}`);
      }
      if (model.reasoning === true) parts.push('支持思考');
      if (model.input !== undefined && model.input.includes('image')) parts.push('支持图片');
      if (customChannel && typeof model.baseUrl === 'string' && model.baseUrl.length > 0) {
        try {
          parts.push(new URL(model.baseUrl).host);
        } catch {
          parts.push(model.baseUrl);
        }
      }
      return parts.length > 0 ? parts.join(' · ') : undefined;
    };
    const configuredModelEntries = (): {
      spec: string;
      provider: string;
      model: string;
      description?: string;
    }[] => {
      const entries: { spec: string; provider: string; model: string; description?: string }[] = [];
      const customChannelIds = new Set(
        Object.keys(runtime.dataDir !== null ? (readHostSettings(runtime.dataDir).settings.customProviders ?? {}) : {}),
      );
      for (const provider of stack.llmRuntime.models.getProviders()) {
        if (stack.modelCredentialStatus(provider.id) !== 'ready') continue;
        const isCustom = customChannelIds.has(provider.id);
        for (const model of provider.getModels()) {
          const description = formatModelDescription(model, isCustom);
          entries.push({
            spec: `${provider.id}/${model.id}`,
            provider: provider.id,
            model: model.id,
            ...(description !== undefined ? { description } : {}),
          });
        }
      }
      return entries;
    };
    const openModelPanel = (): void => {
      // 条目 = 已配置渠道模型（ux-4 翻档——configuredModelEntries 单源）+ 当前
      // 模型恒在列（● 锚不丢、误切可回——claude code 先例：当前模型 provider
      // 未就绪也保留该条；ModelPicker 连续 provider 折组头，追加条天然尾自成组
      // ——空集兜底同路：零就绪渠道面板不空转、恒有当前模型一条）
      const entries = configuredModelEntries();
      // 预选 = 会话现值档（sessionModelOf 三级序——显式覆盖 ?? fold 现值 ??
      // 栈基线；修前 stack.model 是栈基线旋钮，会话已切档后面板预选错档）
      const sid = stack.channels.focusedId ?? session.sessionId;
      const current = stack.sessionModelOf(sid);
      const slash = current.indexOf('/');
      if (slash !== -1 && !entries.some((entry) => entry.spec === current)) {
        entries.push({
          spec: current,
          provider: current.slice(0, slash),
          model: current.slice(slash + 1),
        });
      }
      if (
        !backend.openModelPicker(
          entries,
          current,
          selectModel,
          '仅显示已配置渠道的模型——/setup 添加渠道',
          selectModelSessionOnly,
        )
      ) {
        backend.notify(panelBusyNotice('模型选择面板'), { level: 'warn' });
      }
    };

    const openThemesPanel = (): void => {
      // 条目 = 内置三档在前 + themes/ 目录清单字典序（装配拼接律——面板原样
      // 呈现）；自定义条目现探坏文件标 ⚠（静默探测——选定路的 warn 呈报另在
      // selectTheme）。当前档 = backend 活值（选定即时更新——观测位单源）。
      // B8：自定义条目显式 `isCustom: true`（R172「 (自定义)」后缀判据）；
      // themesDir 展示路径注入面板副标题（宽屏档「自定义主题文件可放入 <目录>」）。
      const dataDir = runtime.dataDir;
      const entries = [
        { name: 'auto', detail: '跟随终端明暗（自动检测）', broken: false, isCustom: false },
        { name: 'dark', detail: '内置暗色', broken: false, isCustom: false },
        { name: 'light', detail: '内置亮色', broken: false, isCustom: false },
        ...(dataDir !== null
          ? listCustomThemeNames(dataDir).map((name) => {
              // 坏检查与色样共用一次加载（overlay 注入面板——swatchOf 现算腿）
              const overlay = loadCustomThemeColors(dataDir, name, { warn: () => {} });
              return {
                name,
                detail: '自定义（themes/<名>.json）',
                broken: overlay === null,
                isCustom: true,
                ...(overlay !== null ? { overlay } : {}),
              };
            })
          : []),
      ];
      const themesDir = dataDir !== null ? `${homeRelativePath(dataDir, homedir())}/themes/` : undefined;
      if (!backend.openThemes(entries, backend.themeChoice, selectTheme, themesDir)) {
        backend.notify(panelBusyNotice('主题选择面板'), { level: 'warn' });
      }
    };

    // —— `/tui` 下次启动屏幕模式选择（屏幕模型 B10 第二笔——设计稿 §7.4 L321 / §10 B10）：
    // 只写盘不改当前已定格的屏幕模式；`savedTuiModeFullscreen` 记最近一次已知健康盘值，
    // 开窗前重读 `settings.json`（仅 `healthy` 时同步，防外部编辑或修好启动坏文件后
    // `(current)` 漂移；仍坏时保守沿用原观测位），写盘失败不翻位。
    let savedTuiModeFullscreen = themeLoad?.settings.fullscreenTranscript ?? false;
    const selectTuiMode = (fullscreenTranscript: boolean): void => {
      const outcome = saveTuiModePreference(runtime.dataDir, fullscreenTranscript, { warn: (m) => logger.warn(m) });
      if (outcome.ok) {
        savedTuiModeFullscreen = fullscreenTranscript;
        backend.notify(outcome.receipt, { level: 'info' });
      } else {
        backend.notify(outcome.message, { level: outcome.level });
      }
    };
    const openTuiModePanel = (): void => {
      // 坏文件期不静默（cr2 MINOR-2）：把提示文案交给编排层——落位在 `openTuiModePicker` 内
      // 单选为面板帧内提示行（标题下、行集之前），两种转录模式同形，宿主不感知模式。
      let notice: string | undefined;
      if (runtime.dataDir !== null) {
        const live = readHostSettings(runtime.dataDir, { warn: () => {} });
        if (live.healthy) {
          savedTuiModeFullscreen = live.settings.fullscreenTranscript ?? false;
        } else {
          notice = TUI_MODE_UNHEALTHY_SETTINGS_NOTICE;
        }
      }
      if (!backend.openTuiModePicker(savedTuiModeFullscreen, selectTuiMode, notice)) {
        backend.notify(panelBusyNotice('TUI 模式选择'), { level: 'warn' });
      }
    };

    // —— 思考档位选定闭包（2026-09-17 会话档位切换面批 F1 /thinking）：append
    // 走 conversation 公开面单写者（宿主装配独占——不注册 ctx.get，插件结构
    // 性不可达）；回执 = setStatus「<档>（下一 run 起生效；档位是否生效随
    // 模型能力）」形（07 §4.1 该批批注）。目标会话 = 聚焦位（/sessions 切焦
    // 后随焦生效——openDiffPanel 同位律）。
    const selectThinking = (level: string): void => {
      const sid = stack.channels.focusedId ?? session.sessionId;
      const driver = stack.driverOf(sid);
      if (driver === undefined) {
        backend.notify('先进入一个会话，再设置思考级别', { level: 'warn' });
        return;
      }
      setSessionThinkingLevel(driver.session, level);
      // 回执单源（session-tier-copy——webui 桥 PUT 应答体同文消费）+ 通道核
      // 扇出（CR-TIER-3 裁决①两向对称——TUI 切档 webui SSE 观众同收；通道
      // 核扇出含 TuiBackend 自身，TUI 状态行照常更新，第九役 C2 自单通道
      // backend.setStatus 改道）
      stack.channels.setStatus(sid, thinkingLevelReceipt(level));
      // 批B：档位切换点刷新锚——footer 档位段即时收敛（回执保留：时限定语
      // 「下一 run 起」是回执独有信息，footer 段无此位——两载体各司其职）
      backend.refreshFooter();
    };

    const openThinkingPanel = (): void => {
      // 行集七档单源（THINKING_LEVELS——词序即面板行序；词表与 detail 在此
      // 拼纯数据行，picker 不 import conversation——DAG 边表 channels 不入
      // conversation）。当前档 = fold 现值 ?? 栈基线（undefined = 诚实无锚）
      // ；fold 坏词 fail-loud（run 起钉定位的炸）在开屏面收为错误回执——
      // 不让选择器开口即崩。
      const sid = stack.channels.focusedId ?? session.sessionId;
      const driver = stack.driverOf(sid);
      let current: string | undefined;
      if (driver !== undefined) {
        try {
          current = foldSessionThinkingLevel(driver.session.events()) ?? stack.thinkingLevel;
        } catch (err) {
          // 错误折面单源（组α 收口残漏——BaseError 码直呈，非 Error 免前缀噪音）
          backend.notify(`思考级别读取失败：${foldErrorText(err)}`, { level: 'error' });
          return;
        }
      } else {
        current = stack.thinkingLevel;
      }
      const entries = THINKING_LEVELS.map((level) => ({ level, detail: THINKING_LEVEL_DETAILS[level] }));
      if (!backend.openThinking(entries, current, selectThinking)) {
        backend.notify(panelBusyNotice('思考级别面板'), { level: 'warn' });
      }
    };

    // —— 权限档位选定闭包（2026-09-17 会话档位切换面批 F2；2026-12-02 TUI 对标
    // Codex 批 R03 danger 档确认——07 §4.1 L322 翻档注）：append 走 conversation
    // 公开面单写者 setSessionMode（宿主装配独占——不注册 ctx.get，插件结构性
    // 不可达；05 §1.1 单写者律）；回执 = setStatus「当前档 +（即刻生效于后续
    // 工具调用）」——与 thinking「下一 run 起」分拆两形（07 §4.1 A4 勘正注：
    // 执法闭包 per 工具调用现取 fold 现值，在飞 run 内下一工具调用起生效——
    // 收紧向提前生效无害，回执与生效粒度一致）。目标会话 = 聚焦位（/sessions
    // 切焦后随焦生效——selectThinking 同位律）。
    //
    // R03 确认闸（安全固定件——进 danger 的 TUI 路皆经此一闸，无绕过）：目标档
    // = danger 且会话现值 ≠ danger → 先开 DangerTierConfirm 副屏（标题「启用无
    // 沙箱模式？」+ 红字后果句 + 否定项排前、缺省光标落取消——对标 codex
    // tui/src/chatwidget/permission_popups.rs:425-503 open_full_access_confirmation
    // 同构；有意加强两处：否定项排前且为缺省落点〔对标肯定项在前且为缺省〕、
    // 循环键亦设闸〔对标 shift+tab 循环只含 read-only 与 auto——
    // permission_shortcuts.rs:56-59；berry 循环宇宙含 danger〕——强于对标、与
    // 「判据面属宿主裁决权」同向）；确认 → applySandboxMode 切档；取消 → 零切档
    // + 取消回执（留原档）。三条进档路（/permissions 弹层选定 danger 行、
    // shift+tab 循环至 danger、/permissions <档> 内联形——含 /sandbox 别名）全归
    // 本闭包单一动作体，闸内聚于此。**fail-closed**：现值 fold 坏词抛 → 错误
    // 回执不切档；确认闸副屏开不出（占用）→ 错误回执不切档——闸开不出来就不
    // 进档。已在 danger 再选 danger = 非进档，直走切档回执（无状态变化）；从
    // danger 切回其他档不设闸。**进 danger 前读一次会话审批策略现值**（2026-12-05
    // 码面冷读五轮——07 §4.1 L322 主控补充注〔收尾确认·增量轮〕①）：经 R03 闸进
    // danger 的那一条路（三条进档路全归本闭包）在读失败即不开闸、不切档，回执取
    // 读失败形（级别 error）——进 danger 档撤掉沙箱而审批策略无法读取，用户得到的
    // 是「没有沙箱、工具又全被拒」的最差组合，且确认面板的陈述不成立；如实回执并
    // 指路 /new 优于放行。读位单源 readSessionApprovalPolicyOrNotify（与内联形两半边
    // 共用——fold 调用零复制）；非 danger 档的切换不涉审批放宽、不经此读。
    //
    // **R03 确认 = 两轴会话事件的写入点**（2026-12-07 YOLO 模式对 Stage 2b-②——07 §4.1 L322
    // 本日批注 ② / 04 §9 L315 ①③ / 08 篇 L333）：三条进档路的确认回调**成对写两条会话
    // 事件**——sandbox/mode {danger} + session/approval-policy {配对目标, source: mode-pair}
    //（配对目标单源 MODE_PAIR_APPROVAL_POLICY——落账在 conversation 件 setSessionMode 的配对位，
    // 本闭包只传位）。**配对只发生在 R03 确认闸这一个入口**：弹层选定与循环键两路恒携配对位；
    // 内联形携 `--approval-policy=<策略>` 时**显式位优先**——显式策略事件先落（执行序先策略后
    // 档位），本命令内的档位切换不配对（permissionsInline 传 explicitPolicy，配对位由 selectSandbox 导出）；
    // **非进档不配对**（已在 danger 再选 danger 无闸、只切沙箱轴——判定在 setSessionMode）。
    // 离开 danger 的恢复腿内聚于同一入口（任何写者同律——本闭包零恢复逻辑）。
    //
    // 会话基线（2026-12-07 YOLO 模式对 Stage 2b-②——setSessionMode 第三参必填：两轴
    // boot 解析值 = 会话无对应事件时的回落值；离开 danger 的恢复腿「最近一条 explicit
    // ?? boot」的回落位）。活读栈基线 getter（与执法位同一读面——每次切档现取，不缓存）。
    const sessionModeBaseline = (): SessionModeBaseline => ({
      sandboxMode: stack.sandboxMode,
      approvalPolicy: stack.approvalPolicy,
    });
    const applySandboxMode = (
      sid: string,
      driver: NonNullable<ReturnType<typeof stack.driverOf>>,
      mode: string,
      pairApprovalPolicy: boolean,
    ): void => {
      // 写位读失败（2026-12-07 YOLO 模式对 Stage 2b-②——07 §4.1 L322 本日批注 ②「恢复值先于任何
      // append 算出」「坏词 fail-loud 在 append 之前」）：setSessionMode 自此先读两轴现值（离开
      // danger 的判定与恢复值都取自会话 fold）再落账——坏词会话（档位 fold 抛 SANDBOX_MODE_INVALID /
      // 离开 danger 时策略 fold 抛 APPROVAL_POLICY_INVALID）在写位 fail-loud、零入账。此处收为
      // 错误回执不切档（与 R03 闸判据位「沙箱模式读取失败」、内联形「审批策略读取失败」两形同文
      // 同级——三条进档 / 出档路全归本闭包单一动作体）；修前非 danger 档的内联形在坏档位词会话
      // 照常落账并回执「即刻生效」——该回执失实（会话档位读不出、工具全被拒）。
      let change: SessionModeChange;
      try {
        change = setSessionMode(driver.session, mode, sessionModeBaseline(), { pairApprovalPolicy });
      } catch (err) {
        const detail = foldErrorText(err);
        backend.notify(
          err instanceof BaseError && err.code === 'APPROVAL_POLICY_INVALID'
            ? approvalPolicyReadFailureReceipt(detail)
            : `沙箱模式读取失败：${detail}`,
          { level: 'error' },
        );
        return;
      }
      // 回执单源 + 通道核扇出同 thinking 律（CR-TIER-3 两向对称——第九役 C2）。切档回执扩策略半边
      //（2026-12-07 YOLO 模式对 Stage 2b-②——07 §4.1 L322 本日批注 ②「切档回执」）：本次随档位实际写入的
      // 策略事件在场才出——进 danger 配对形「；审批策略：{配对目标}（同时生效）」、离开 danger 恢复形
      //「；审批策略恢复为 {策略词}（同时生效）」；策略未变不出（律六无变化不出——sandboxModeReceipt 单源拼装）
      stack.channels.setStatus(sid, sandboxModeReceipt(mode, change.approvalPolicy));
      // 批B：档位切换点刷新锚（selectThinking 同律——回执保留双载体各司其职）
      backend.refreshFooter();
    };
    const selectSandbox = (
      mode: string,
      options?: {
        readonly explicitPolicy?: string;
        /** 档位半边结算回调（并给形的策略回执延后到此发射——确认 / 取消 / 闸开不出 / 直切 / 会话已不在 / 外部收屏全收场路恰一次） */ readonly onSettled?: () => void;
      },
    ): void => {
      // 配对位规则（显式位优先——07 §4.1 L322 本日批注 ②）：本次命令携显式策略（内联形
      // --approval-policy=，explicitPolicy 在场）时档位半边不配对——显式策略事件已先落、显式位
      // 在场即胜；其余调用（弹层选定 / 循环键 / 内联纯档位形）恒携配对位
      const explicitPolicy = options?.explicitPolicy;
      const pairApprovalPolicy = explicitPolicy === undefined;
      const sid = stack.channels.focusedId ?? session.sessionId;
      const driver = stack.driverOf(sid);
      const settled = (): void => options?.onSettled?.();
      if (driver === undefined) {
        backend.notify('先进入一个会话，再设置沙箱模式', { level: 'warn' });
        settled();
        return;
      }
      if (mode === 'danger') {
        // 现值读取（R03 闸判据）：fold 坏词 fail-loud 收为错误回执——不切档
        let current: SandboxMode;
        try {
          current = foldSessionSandboxMode(driver.session.events(), stack.sandboxMode);
        } catch (err) {
          backend.notify(`沙箱模式读取失败：${foldErrorText(err)}`, { level: 'error' });
          settled();
          return;
        }
        if (current !== 'danger') {
          // 进 danger 前读一次会话审批策略现值（增量轮 ①）：读失败即出读失败形回执（error）、
          // 不开闸、不切档——复用内联形的读位单源（与执法位同一读面与回落值）。读到的现值
          // 同时是 R03 陈述段的取形入参（有变化形的「由 X 切到」起点——07 L322 本日批注 ①）
          const currentPolicy = readSessionApprovalPolicyOrNotify();
          if (currentPolicy === undefined) {
            settled();
            return;
          }
          // 确认回调：按确认时点的聚焦位重取（模态期切焦结构性不可达——防御位
          // 仍重取，不为陈旧 driver 落事件）
          const confirmDanger = (): void => {
            const confirmSid = stack.channels.focusedId ?? session.sessionId;
            const confirmDriver = stack.driverOf(confirmSid);
            if (confirmDriver === undefined) {
              backend.notify('会话已不在——未切换沙箱模式', { level: 'warn' });
              settled(); // 防御位亦结算（码面冷读甲路 S1——并给形的策略回执在此路不发射则漏尾注）
              return;
            }
            // R03 确认回调 = 成对写入点（携配对位——进 danger 且现值非 danger 时落策略事件）
            applySandboxMode(confirmSid, confirmDriver, 'danger', pairApprovalPolicy);
            settled(); // 确认路：切完是 danger——策略回执尾注按发射时点档位判（不出）
          };
          // 陈述段取形入参（四行三形——判据先按「本命令是否携显式策略」二分、再按现值二分；
          // 配对目标取单源常量——本闭包零字面量）
          if (
            !backend.openDangerTierConfirm(
              confirmDanger,
              // 取消 = 留原档零切档（回执措辞避开切档回执前缀族——不冒充切档）；策略半边已写不回滚——
              // 其回执在此结算后发射（发射时点沙箱仍在座 → 尾注出）
              () => {
                backend.notify(DANGER_CONFIRM_CANCELLED_RECEIPT, { level: 'info' });
                settled();
              },
              {
                currentPolicy,
                ...(explicitPolicy !== undefined ? { explicitPolicy } : {}),
                pairPolicy: MODE_PAIR_APPROVAL_POLICY,
              },
              // 外部收屏路（ask 扇出 / collapseAltScreen / stop / ctrl+d——07 §4.1 L322 收尾注〔F-B2〕）：
              // 闸既未确认也未取消时仍经 AltScreenHost / ViewStack onClosed 单源位触发 settled → emitPolicyReceipt
              settled,
            )
          ) {
            // 副屏占用——闸开不出来就不进档（无绕过）
            backend.notify('无法打开无沙箱确认——未切换（关闭已打开的面板后重试）', { level: 'error' });
            settled();
          }
          return;
        }
      }
      applySandboxMode(sid, driver, mode, pairApprovalPolicy);
      settled(); // 直切路（非 danger 或已在 danger）：切完即结算——尾注按发射时点档位判
    };

    // —— /permissions 统一权限弹层开屏体（2026-12-02 TUI 对标 Codex 批 R39——07
    // §4.1 L288 R39 批注 + L322 R39 翻档注）：行集三档单源（SANDBOX_MODES——词序
    // 即面板行序；词表与 detail 在此拼纯数据行，picker 不 import safety——DAG
    // 边表 channels 不入 safety）；审批策略行与预设 = session-tier-copy 单源拼装
    // （策略值取聚焦会话 fold 现值 ?? stack boot 解析读面、预设名取 APPROVAL_PRESETS
    // 序——取数细节见下方审批策略行注）。当前档 =
    // fold 现值（fallback 恒 boot 解析值 stack.sandboxMode——本面恒有锚，与
    // /thinking 的可无锚分立）；fold 坏词 fail-loud 在开屏面收为错误回执——不让
    // 选择器开口即崩（selectThinking 同律）。/sandbox 为隐藏别名（localCommands
    // aliases 位——同一开屏体，旧「三档副屏选择器」形由本弹层承载）。
    const openPermissionsPanel = (): void => {
      const sid = stack.channels.focusedId ?? session.sessionId;
      const driver = stack.driverOf(sid);
      let current: string;
      if (driver !== undefined) {
        try {
          current = foldSessionSandboxMode(driver.session.events(), stack.sandboxMode);
        } catch (err) {
          // 错误折面单源（同 openThinkingPanel——BaseError 码直呈）
          backend.notify(`沙箱模式读取失败：${foldErrorText(err)}`, { level: 'error' });
          return;
        }
      } else {
        current = stack.sandboxMode;
      }
      const entries = SANDBOX_MODES.map((mode) => ({ mode, detail: SANDBOX_MODE_DETAILS[mode] }));
      // 审批策略行（R190——07 §4.1 L322 R190 注「审批策略行列值域」+ 04 §9 审批档位值集条「列值域与来源」
      //——2026-12-07 闭集四值）：值域表单源 safety
      // APPROVAL_POLICY_MODES。当前值与来源读**会话现值**（2026-12-05 YOLO 线 Stage 1
      // ——05 §1.1 session/approval-policy 行呈现消费位「/permissions 当前值与来源」+
      // 04 §9 L352 ① 来源词两值：explicit → 「本会话内切换」、mode-pair → 「随无沙箱
      // 模式切换」；无策略事件时沿 boot 三来源词——stack.approvalPolicySource，与
      // /approval status 同源；修前取 stack boot 读面——内联形切策略后本行仍显 boot
      // 值）。策略 fold 坏词 fail-loud 收为错误回执不开屏（呈现位读失败降级——
      // 05 §1.1 行主控补充注 ②「面板错误回执」；selectSandbox 同律）。
      // 本行维持「非条目」形（光标不停留、enter 不选定）——R149：不设「替我批准」
      // 行（守 04 §9「无静默审批」红线，主控终裁 2 取甲）；审批策略条目化随
      // tui-backend.ts 编排层另批
      let approvalPolicy: ApprovalPolicyMode = stack.approvalPolicy;
      let approvalPolicySource: string | undefined = stack.approvalPolicySource;
      if (driver !== undefined) {
        try {
          const entry = lastSessionApprovalPolicyEntry(driver.session.events());
          approvalPolicy = entry?.policy ?? stack.approvalPolicy;
          approvalPolicySource =
            entry !== undefined ? APPROVAL_POLICY_SESSION_SOURCE_WORDS[entry.source] : stack.approvalPolicySource;
        } catch (err) {
          backend.notify(`审批策略读取失败：${foldErrorText(err)}`, { level: 'error' });
          return;
        }
      }
      const approvalLine = permissionsApprovalLine(
        approvalPolicy,
        APPROVAL_PRESETS.map((preset) => preset.name),
        { values: APPROVAL_POLICY_MODES, source: approvalPolicySource },
      );
      if (!backend.openPermissions(entries, current, approvalLine, selectSandbox)) {
        backend.notify(panelBusyNotice('权限设置面板'), { level: 'warn' });
      }
    };

    // —— /permissions 内联形（R39——`/permissions <档> [--approval-policy=<策略>]`）：
    // 解析单源 permissions-args（纯函数）；validate 接提交前门（不过即拦、草稿
    // 保留——机制真身在 backend），run 在清稿后。两旋钮分立（04 §9 两闸独立）：
    // 档位 → selectSandbox（即刻生效于后续工具调用，danger 经 R03 闸）；策略 →
    // **两路并写**（2026-12-05 YOLO 模式对与会话级审批策略规范先行批 Stage 1——07
    // §4.1 L322 本日批注 ③ + 主控补充注 ①③，04 §9 L317 ① / L354 ② 生效时点翻档）：
    // 先写会话事件 `session/approval-policy {policy, source: explicit}`（conversation
    // 公开面单写者——即刻生效于后续工具调用：守门行 / 审批服务每次工具调用现取
    // 本会话 fold 现值），再写 settings.json（writeHostSettings——/approval preset 的
    // policy 键同一正门；以后启动的默认值）。修前「写盘、下次装配生效」退役。
    // 回执四形单源 planApprovalPolicySettingsWrite（成功 / 写盘被拒〔重试句档位段随
    // 本次命令〕/ 写盘抛错 / 无数据目录——恒以会话半边起首如实说）。
    // 执行序维持先策略后档位（策略半边内部先会话事件后 settings.json）——两旋钮
    // 互不回滚沿旧：档位经闸取消不影响已写的策略事件与默认值、策略写盘被拒不挡
    // 档位切换。焦点会话未开驱动 = 会话半边无处可写——保守不写（同 selectSandbox
    // 「先进入一个会话」律：两路并写不拆半）。
    // 读失败形（2026-12-05 码面冷读闸说明级 O4 清偿——07 §4.1 L322 主控裁定注 ④「坏词
    // 会话的内联形回执」，回执五形之外增一形）：会话日志含非法 `policy` 值的策略事件时
    // fold 全量正扫 fail-loud、执法面 fail-closed——再选任何合法值都无从「即刻生效」
    //（修前回执照称「即刻生效」失实）。携 `--approval-policy=` 的命令（纯策略形与并给形）
    // 写前先读会话现值（审批策略 fold 取值器——与守门行 / 审批服务执法位同一读面、同一
    // 回落值），读失败即出读失败形回执「审批策略读取失败：{折因}——本会话的审批策略记录
    // 含非法值，无法切换；可用 /new 新建会话后重试」（折因经 foldErrorText 取单行——与
    // /permissions 摘要行读失败降级同源措辞；级别 error 同级）。**辖域 = 整条命令不执行**
    //（2026-12-05 码面冷读四轮——07 §4.1 L322 主控补充注〔收尾确认轮〕①）：不写会话事件、
    // 不写盘，并给形的档位半边亦不切（含不开 R03 确认闸）——并给形是一条意图，执行序本就
    //「先策略后档位」，前置读失败时尚无任何写入、无回滚可言（与「档位经闸取消不影响已写
    // 策略、策略写盘被拒不挡档位」的互不回滚律不冲突——那条律管策略**写入之后**的失败）；
    // 只拦半边会造出「无沙箱 + 策略读取失败（工具全拒）」这个用户没要的状态，且读失败回执
    // 会被随后打开的 R03 副屏盖住。纯档位形 `/permissions <档>`（不携策略参数）不经本读、
    // 原行为。坏词会话的不可恢复性本身维持（fail-loud + 可诊断——与同族会话档位 fold 同律）。
    // 读位单源 readSessionApprovalPolicyOrNotify——策略半边与档位半边共用一次读（读位在内联
    // 形入口，不在 applyApprovalPolicy 之内——档位半边在其后才走）。
    /** 审批策略读失败形回执（07 §4.1 L322 主控裁定注 ④ 定句——诚实律：不得称「即刻生效」；
     *  折因经 foldErrorText 取单行；内联形写前读与切档写位两处同文单源） */
    const approvalPolicyReadFailureReceipt = (detail: string): string =>
      `审批策略读取失败：${detail}——本会话的审批策略记录含非法值，无法切换；可用 /new 新建会话后重试`;
    /**
     * 读会话审批策略现值（与执法位同一读面、同一回落值——fold 现值 ?? boot 解析值）：
     * fold 坏词 fail-loud 收为读失败形回执（error）并返 undefined（调用位据此止步）；
     * 未开驱动不读、回 boot 值（第五形回执归两半边各自的守卫——原行为）。返回值同时是
     * R03 陈述段的取形入参（现策略词）。
     */
    const readSessionApprovalPolicyOrNotify = (): ApprovalPolicyMode | undefined => {
      const sid = stack.channels.focusedId ?? session.sessionId;
      const driver = stack.driverOf(sid);
      if (driver === undefined) return stack.approvalPolicy;
      try {
        return foldSessionApprovalPolicy(driver.session.events(), stack.approvalPolicy);
      } catch (err) {
        backend.notify(approvalPolicyReadFailureReceipt(foldErrorText(err)), { level: 'error' });
        return undefined;
      }
    };
    /** 待发的策略回执（并给形下延后到档位半边结算后发射——两旋钮互不回滚律：写入已落，回执如实描述发射时点态） */
    let pendingPolicyReceipt:
      | {
          readonly policy: string;
          readonly plan: ApprovalPolicySettingsWritePlan;
        }
      | undefined;
    /**
     * 策略回执发射器（07 §9 L322 主控补充注〔承乙路 S12〕④ + 主控承落码增补报告 §9.2 定读）：尾注判据 =
     * **回执发射时点的实际档位**（会话 fold 现值 ?? boot）≠ danger 即出「；沙箱在座——沙箱之外的动作将直接拒绝」
     * （并给形：R03 闸取消 → 沙箱仍在座、策略已写 → 出；确认切 danger → 不出；切非 danger 档 → 出）。档位 fold
     * 抛（坏词会话）不拦回执——按「沙箱在座」读（保守：档位未知 ≠ danger——与两旋钮互不回滚律同向）。
     * 判据与文案单源 session-tier-copy autoApproveSeatedReceiptNote；settings 半边文案取规划函数四形。
     */
    const emitPolicyReceipt = (): void => {
      const pending = pendingPolicyReceipt;
      pendingPolicyReceipt = undefined;
      if (pending === undefined) return;
      const sid = stack.channels.focusedId ?? session.sessionId;
      const driver = stack.driverOf(sid);
      let seatedSandbox: SandboxMode = 'workspace-write';
      try {
        seatedSandbox = foldSessionSandboxMode(driver?.session.events() ?? [], stack.sandboxMode);
      } catch {
        /* 坏档位词——按沙箱在座读（出尾注） */
      }
      const note = autoApproveSeatedReceiptNote(pending.policy as ApprovalPolicyMode, seatedSandbox);
      backend.notify(withSeatedReceiptNote(pending.plan.text, note), { level: pending.plan.level });
    };
    const applyApprovalPolicy = (
      policy: string,
      tier: SandboxMode | undefined,
      // 回执发射时机（主控承落码增补报告 §9.2 定读 + F-B2 收尾注）：纯策略形立即发；并给形由档位半边全收场路
      // 结算触发（确认 / 取消 / 闸开不出 / 直切 / 会话已不在 / 外部收屏——任一路恰一次、结算即清）
      emitReceipt: () => void = emitPolicyReceipt,
    ): void => {
      const sid = stack.channels.focusedId ?? session.sessionId;
      const driver = stack.driverOf(sid);
      if (driver === undefined) {
        backend.notify('先进入一个会话，再设置审批策略', { level: 'warn' });
        return;
      }
      // 会话半边：词法校验先于 append（解析面已校验闭集——此处防御位零可达）
      setSessionApprovalPolicy(driver.session, policy, 'explicit');
      // 档位切换点刷新锚同律（selectThinking / applySandboxMode）——策略事件改写
      // footer 取数位（模式词按对取——取数位读策略 fold）
      backend.refreshFooter();
      // settings 半边：数据目录缺席（纯 memory 诊断形）由规划函数收为第四形。
      // 注入腿经不抛包装（2026-12-09 宿主写盘 I/O 异常收敛律——07 篇 L322 行尾批注）：
      // 'failed' 折面由规划函数收为第三形回执（定句维持）；原始错经 logger 留痕
      const dataDir = runtime.dataDir;
      const plan = planApprovalPolicySettingsWrite({
        policy: policy as ApprovalPolicyMode,
        ...(tier !== undefined ? { tier } : {}),
        dataDir,
        writeSettings:
          dataDir === null
            ? () => 'rejected' // 不可达（规划函数无数据目录形不调写盘腿）——类型闭合位
            : (next) => tryWriteHostSettings(dataDir, { approvalPolicy: next }, { warn: (m) => logger.warn(m) }),
      });
      pendingPolicyReceipt = { policy, plan };
      emitReceipt();
    };
    const permissionsInline = {
      validate: (argv: readonly string[], raw?: string): string | null => {
        const parsed = parsePermissionsArgs(raw !== undefined && raw.trim() !== '' ? raw : argv);
        return parsed.ok ? null : parsed.message;
      },
      run: (argv: readonly string[], raw?: string): void => {
        const parsed = parsePermissionsArgs(raw !== undefined && raw.trim() !== '' ? raw : argv);
        if (!parsed.ok) return; // 前门已拦——防御位静默（清稿后位不可达）
        // 写前读（读失败形——辖域 = 整条命令不执行，见 readSessionApprovalPolicyOrNotify 注）：
        // 命令携策略参数时先读会话现值，读失败即止——策略半边与档位半边皆不执行（含不开 R03 闸）；
        // 纯档位形不携策略参数、不经本读（原行为）
        if (parsed.value.policy !== undefined && readSessionApprovalPolicyOrNotify() === undefined) return;
        // 执行序维持先策略后档位（07 §4.1 L322 主控补充注 ①）。并给形下策略回执延后到档位半边结算后发射
        //（主控承落码增补报告 §9.2 定读：尾注判据 = 发射时点实际档位——取消形出、确认切 danger 不出）；
        // 纯策略形立即发（判据读此刻现值）
        if (parsed.value.policy !== undefined) {
          const tierGiven = parsed.value.tier !== undefined;
          applyApprovalPolicy(parsed.value.policy, parsed.value.tier, tierGiven ? () => undefined : emitPolicyReceipt);
        }
        // 显式位优先（模式对——07 §4.1 L322 本日批注 ②）：本命令携 --approval-policy= 时把显式策略词
        // 交给档位半边——档位切换不配对（显式策略事件已先落，显式位在场即胜——同「持久位不覆盖逐次
        // 显式位」精神），R03 陈述段取第三形
        if (parsed.value.tier !== undefined) {
          selectSandbox(parsed.value.tier, {
            ...(parsed.value.policy !== undefined ? { explicitPolicy: parsed.value.policy } : {}),
            ...(parsed.value.policy !== undefined ? { onSettled: emitPolicyReceipt } : {}),
          });
        }
      },
    };

    const openDiffPanel = (): void => {
      // 数据源 = 聚焦会话投影快照（开屏一次现取——快照档；ProjectedMessage
      // 结构兼容 DiffProjectionMessage 最小面，channels↛session 零新 DAG 边）
      const sid = stack.channels.focusedId ?? session.sessionId;
      const driver = stack.driverOf(sid);
      if (driver === undefined) {
        backend.notify('当前没有活动会话——没有可展示的改动', { level: 'warn' });
        return;
      }
      if (!backend.openDiff(driver.session.projection())) {
        backend.notify(panelBusyNotice('改动总览'), { level: 'warn' });
      }
    };

    // —— /marketplace（03 §9.6 mp-5 TUI 选装面——本地拦截族第七件）：编舞全
    // 归 MarketplaceTuiFace（host 侧纯逻辑件——行集快照/四动作长编舞/busy 单槽
    // /双相 uninstall），本闭包只做装配与依赖注入。面实例进程内单例（模型
    // busy/results 跨开屏持久——enter 收屏后动作在飞，重开 /marketplace 可见
    // busy 行与结算回执）；装机面变更成功尾自动链 /reload（reloader.request
    // ——会话运行中自动排队，run 收场后执行）。
    let marketFace: MarketplaceTuiFace | null = null;
    const openMarketplacePanel = (): void => {
      if (marketFace === null) {
        marketFace = new MarketplaceTuiFace({
          dataDir: runtime.dataDir,
          fs: createMarketFs(),
          now: () => new Date(),
          // CLI 服务面单源直装（消费服务面零绕过——装机/卸载/换装/刷新八动词
          // 不在此重实现）；回执经 writeOut/writeErr 注入捕获（不经 stdout）。
          // dataDir null 形面 open 即诚实拒——runEntry 实际不可达，缺席形走
          // runMarketplaceEntry 内部缺省（env 梯子）防御位
          runEntry: (sub, capture) =>
            runMarketplaceEntry(sub, {
              ...(runtime.dataDir !== null ? { dataDir: runtime.dataDir } : {}),
              env: options.env ?? process.env,
              writeOut: capture.writeOut,
              writeErr: capture.writeErr,
            }),
          notify: (message, opts) => backend.notify(message, opts),
          // 双相第二相裁决：inspect 回执先呈主屏正文流（所见即所裁），再开
          // 三选浮层（首项 = 取消——保守位缺省；Esc/收层保守值 '' 同归取消）
          confirmUninstall: async (inspectText): Promise<UninstallChoice> => {
            for (const line of inspectText.split('\n')) {
              if (line.trim() !== '') backend.notify(line, { level: 'info' });
            }
            const answer = await backend.select('卸载时如何处理插件数据？', [
              { value: 'cancel', label: '取消（什么都不动）' },
              { value: 'keep', label: '卸载并保留数据（--data keep，默认）' },
              { value: 'purge', label: '卸载并删除数据（--data purge——不可恢复）' },
            ]);
            return answer === '' ? 'cancel' : (answer as UninstallChoice);
          },
          requestReload: () => reloader.request(),
          repaint: () => backend.requestAltRepaint(),
          // 已装徽标判据 = 真账本 market 注记键集现读（`entry@market` 与条目
          // id 同形）；账本缺席/损坏 = 空集（无徽标呈现——动作寻址归服务面）
          ledgerMarketKeys: () => {
            if (runtime.dataDir === null) return new Set<string>();
            const ledger = readLedger(runtime.dataDir, createPluginStoreFs());
            if (!ledger.ok) return new Set<string>();
            return new Set(
              ledger.entries
                .filter((entry) => entry.market !== undefined)
                .map((entry) => `${entry.market!.entry}@${entry.market!.name}`),
            );
          },
          openPanel: (model, actions) => backend.openMarketplace(model, actions),
        });
      }
      // open 不抛（面内自吞）：异常形 = 源清单损坏等 discover 层拒——回执归
      // tail/results；此处 catch 仅防御位（保持 fire-and-forget 零 unhandled，
      // 错误折面单源——BaseError 码直呈）
      void marketFace.open().catch((err: unknown) => {
        backend.notify(`插件市场异常：${foldErrorText(err)}`, { level: 'error' });
      });
    };

    // —— /new（07 §4.1 命令面增补批 C2——逐件语义 1）：同 cwd 建新会话即切焦。
    // cwd 真源 = 聚焦会话工作区根（活体镜像优先——focusedWorkspaceRoot 三消费
    // 位之一；空悬回退启动会话根）；createSession 走 manager（零 I/O——行随首
    // 事件落库）；切焦 = registry.focus() 既有权威路（/sessions 选定同路——
    // 多会话信封分流/repaint 全链既有，本件零新编舞）。旧会话不动（/sessions
    // 可回切）。notify 一行回执（新会话短 id）。已知边界（非缺陷——清单真源
    // 律）：零事件新会话不在 /sessions 清单，footer 短 id 即其可见位。
    // R179（07 L292 批注）：可选名参 `/new <名>`——「恰零参」律对本地族的可选参
    // 例外；create 后经 stageSessionTitle 落名（净化 + 200 帽与 /rename 同一
    // clampTitleText 单源——零事件会话无库行、updateSessionTitle 必 miss，
    // stageSessionTitle 活体挂题 + 行即预落）；名净化归空 = 校验位拒
    // （inlineArgs.validate——提交前门还原草稿，R39 同律）
    const startNewSession = (rawName?: string): void => {
      const root = focusedWorkspaceRoot();
      const created = stack.manager.create({ workspaceRoot: root });
      if (rawName !== undefined) runtime.persistence.stageSessionTitle(created.sessionId, clampTitleText(rawName));
      stack.channels.registerSession(created.sessionId);
      // notify 必须排在 focus 落画之后：onRepaint 会作废全部 pendingOps（切焦
      // 权威重建「旧帧作废」——先 notify 的瞬时行会被随后 repaint 清队丢行），
      // 故链在 focus promise 尾——回执行随新焦 transcript 存活可见。focus 拒
      // 绝（投影真源故障 fail-loud）诚实呈报不吞。
      void stack.channels
        .focus(created.sessionId)
        .then(() =>
          backend.notify(`新会话：${shortIdOf(created.sessionId)}（旧会话不动——/sessions 可切回）`, {
            level: 'info',
          }),
        )
        .catch(
          (err: unknown) => backend.notify(`切换到新会话失败：${foldErrorText(err)}`, { level: 'error' }), // 单源折面（组α——BaseError 码直呈/Error 免前缀噪音）
        );
    };

    /** 带名校验（/new <名>、/fork <名> 共用——R39 inlineArgs.validate 位）：净化归空 → 拒（提交前门 warn + 还原草稿） */
    const titleArgValidate = (_argv: readonly string[], raw?: string): string | null =>
      clampTitleText(raw ?? '') === '' ? '名字只含不可见字符（空格/零宽字符等看不见的内容）——换一个再试' : null;
    /** 血缘 notice 父题取值（R187——manager 展示题读面；父无题只携 parentId） */
    const forkLineageOf = (parentId: string): ForkLineageMark => {
      const parentTitle = stack.manager.displayTitleOf(parentId);
      return { parentId, ...(parentTitle !== undefined ? { parentTitle } : {}) };
    };
    /** 聚焦会话取活体日志（未补开驱动即幂等 open——单事实源纪律：不在 fork 外另附着 loadSession）；open 失败 / 无聚焦 → undefined 并已回执 */
    const focusedLiveLogOrReport = (verb: string): SessionLog | undefined => {
      const focusedId = stack.channels.focusedId;
      if (focusedId === null) {
        backend.notify(`无聚焦会话——先选定会话再${verb}`, { level: 'warn' });
        return undefined;
      }
      if (stack.manager.driverOf(focusedId) === undefined) {
        try {
          stack.manager.open(focusedId);
        } catch (err) {
          backend.notify(`${verb}失败：${foldErrorText(err)}`, { level: 'error' });
          return undefined;
        }
      }
      return stack.manager.driverOf(focusedId)?.session;
    };

    // —— /fork（R179——07 L288 本地族扩词「/fork [名]（空会话拒）」；任务门 false
    // 终裁 18 取甲）：分叉当前聚焦会话为新会话并切焦——复用 manager.fork 同路
    // （05 §5.0/§5.1 钩子 / 洪水闸 / 封印位全律承接；R176 fork 语境同源）；血缘
    // notice 同接 conversation 层单源 helper（R187 ①——落点在消费位非 fork 体内
    // 〔05 §5.2 露头契约〕）。旧会话完整保留（fork 保源——/sessions 可回切）。
    // 名参 = 显式题（净化 + 200 帽与 /rename 同源；缺席 = manager 缺省题
    // <父题>（分叉））。空会话（无闭合边界）拒：错误行、零落库（空前缀 fork 会
    // 铸空会话——非用户所愿）。回执路由：forked → focus + info；vetoed → warn；
    // throw → error（foldErrorText 单源折面）
    const startForkSession = (rawName?: string): void => {
      const sourceId = stack.channels.focusedId;
      const sourceLog = focusedLiveLogOrReport('分叉');
      if (sourceLog === undefined || sourceId === null) return;
      if (sourceLog.lastClosedBoundary() < 0) {
        backend.notify('空会话无可分叉的对话——先发一条消息', { level: 'error' });
        return;
      }
      const title = rawName !== undefined ? clampTitleText(rawName) : undefined;
      void stack.manager
        .fork(sourceId, title !== undefined ? { title } : {})
        .then(async (outcome) => {
          if (outcome.status === 'vetoed') {
            backend.notify(`分叉被钩子否决：${outcome.reason}`, { level: 'warn' });
            return;
          }
          appendForkLineageNotice(outcome.driver.session, forkLineageOf(sourceId));
          stack.channels.registerSession(outcome.sessionId);
          await stack.channels.focus(outcome.sessionId);
          backend.notify(`已分叉：${shortIdOf(outcome.sessionId)}（旧会话不动——/sessions 可切回）`, { level: 'info' });
        })
        .catch((err: unknown) => backend.notify(`分叉失败：${foldErrorText(err)}`, { level: 'error' }));
    };

    // —— /cd（R186——07 L288 R30 批注 + 3d 翻档「新目录起新会话或 fork」；任务门
    // false + idle 判据）：目标目录起新会话（有可恢复历史〔lastClosedBoundary 非空〕
    // 走 manager.fork(id, { workspaceRoot })〔05 L423 覆盖位〕，否则 manager.create
    // ({ workspaceRoot })）+ registry.focus 切焦；旧会话保留可切回（会话锚不可变
    // 不翻）。裸参 = 回主目录（codex SlashCommand::Cd → "~" 同义）；相对路径以聚焦
    // 工作区根为基。闸门（拒绝走 notify error 档、原会话零触碰）：目标非目录 /
    // 不可读 → 「无法切换：<原因>」；有在飞提问或面板在场、有排队候跑 → 「无法
    // 切换」（在飞 run 期由任务门在提交前门拦）；fork 抛错 / 否决 → 「切换失败：
    // <foldErrorText>」。成功回执 info「工作目录已切换：<全路径>」。重载面锚 =
    // 聚焦会话工作区根（focusedWorkspaceRoot——@ 补全 / /new 根随动；project 层
    // skills / agents 动态锚另立小批，06 L511 对端——本批不落）
    const changeWorkingDirectory = (rawDir?: string): void => {
      const raw = (rawDir ?? homedir()).trim();
      const expanded = raw === '~' ? homedir() : raw.startsWith('~/') ? join(homedir(), raw.slice(2)) : raw;
      const target = resolvePath(focusedWorkspaceRoot(), expanded);
      let reason: string | undefined;
      try {
        if (!statSync(target).isDirectory()) reason = '不是目录';
        else accessSync(target, constants.R_OK | constants.X_OK);
      } catch (err) {
        reason = (err as NodeJS.ErrnoException).code === 'ENOENT' ? '目录不存在' : foldErrorText(err);
      }
      if (reason !== undefined) {
        backend.notify(`无法切换：${target}（${reason}）`, { level: 'error' });
        return;
      }
      const focusedId = stack.channels.focusedId;
      if (focusedId !== null) {
        const waiting = stack.driverOf(focusedId)?.peekWaitingGrouped();
        if (waiting !== null && waiting !== undefined && (waiting.steer.length > 0 || waiting.queued.length > 0)) {
          backend.notify('无法切换：有排队中的输入——先清空排队（esc 弹回后删稿）再切换', { level: 'error' });
          return;
        }
      }
      if (backend.hasProtectedUiState()) {
        backend.notify('无法切换：有待回答的提问或打开的面板——先收起再切换', { level: 'error' });
        return;
      }
      const workspaceRoot = canonicalWorkspaceRoot(target);
      // 历史判据：聚焦会话有闭合边界 → fork；否则 create（未补开驱动的聚焦会话先幂等 open）
      const sourceLog = focusedId !== null ? focusedLiveLogOrReport('切换') : undefined;
      if (focusedId !== null && sourceLog === undefined) return;
      const hasHistory = sourceLog !== undefined && sourceLog.lastClosedBoundary() >= 0;
      const forkTarget = focusedId ?? session.sessionId;
      const outcome =
        hasHistory && sourceLog !== undefined
          ? stack.manager.fork(forkTarget, { workspaceRoot })
          : Promise.resolve({
              status: 'created' as const,
              sessionId: stack.manager.create({ workspaceRoot }).sessionId,
            });
      void outcome
        .then(async (result) => {
          if (result.status === 'vetoed') {
            backend.notify(`切换失败：分叉被钩子否决：${result.reason}`, { level: 'error' });
            return;
          }
          if (result.status === 'forked') appendForkLineageNotice(result.driver.session, forkLineageOf(forkTarget));
          stack.channels.registerSession(result.sessionId);
          await stack.channels.focus(result.sessionId);
          backend.notify(`工作目录已切换：${workspaceRoot}`, { level: 'info' });
        })
        .catch((err: unknown) => backend.notify(`切换失败：${foldErrorText(err)}`, { level: 'error' }));
    };

    // —— /pwd（R186 ③——07 L288 批注增 /pwd、隐藏别名 /cwd；任务门 true）：裸参 info
    // 报聚焦会话工作区根（focusedWorkspaceRoot——/cd 与跨工作区切焦两路同门的
    // 动态锚）；带参 = 用法行（恰零参族 fail-loud 既有形，不设 inlineArgs）
    const printWorkingDirectory = (): void => {
      backend.notify(`当前工作目录：${focusedWorkspaceRoot()}`, { level: 'info' });
    };

    // —— /upgrade 薄壳（07 §8.5 第 2 条 + 第 6 条手动通道）：跑同一只读检查
    // （强制刷新缓存——恒走网络，不受 24h 节流辖）→ notify 呈报本地/远端版本
    // → 指引退出后执行 berry update——**TUI 内不自动执行**（永不热换运行中
    // 进程）。失败诚实呈报（手动通道非启动腿——用户敲了命令，静默反欺）。
    // 检查腿经注入面（manualUpdateCheck——测试注桩零网络，缺省产线真身）；
    // registryFallback 注记单源在 upgrade.ts（CLI 腿同句——两腿同源律呈报位）。
    const manualCheck = options.manualUpdateCheck ?? runManualUpdateCheck;
    const runUpgradeShell = (): void => {
      if (runtime.dataDir === null) {
        backend.notify('版本检查不可用（当前为内存模式，没有数据目录）', { level: 'warn' });
        return;
      }
      void manualCheck({
        dataDir: runtime.dataDir,
        currentVersion: options.version ?? '0.0.0',
        spawn: createDefaultSpawnRunner(),
        fs: createNodeUpdateCheckFs(),
        now: () => Date.now(),
      })
        .then((result) => {
          if (result.kind === 'ok') {
            // 白名单门先于判序（第十一役 D——与启动腿 upgrade.ts 同律）：非
            // semver latest 是坏应答不是「无更新」，cmp null 落「已是最新」
            // 是诚实谎；诚实拒走 warn 支
            if (!TARGET_RE.test(result.latest)) {
              backend.notify(`版本检查失败：远端版本号「${result.latest}」格式不对（registry 数据异常）`, {
                level: 'warn',
              });
              return;
            }
            const cmp = compareSemverFull(result.latest, options.version ?? '0.0.0');
            if (cmp !== null && cmp > 0) {
              backend.notify(
                `新版本 ${result.latest} 可用（本地 ${options.version ?? '0.0.0'}）——退出后执行 berry update（TUI 内不自动执行）`,
                { level: 'info' },
              );
            } else {
              backend.notify(`已是最新：${options.version ?? '0.0.0'}（远端 latest ${result.latest}）`, {
                level: 'info',
              });
            }
            // registry 解析失败回退官方源注记（不静默吞——CLI 腿同句单源）
            if (result.registryFallback) {
              backend.notify(REGISTRY_FALLBACK_NOTE, { level: 'info' });
            }
          } else if (result.kind === 'not-found') {
            backend.notify('版本检查失败：registry 返回 404（npm 源上找不到包——可能未发布或源配错）', {
              level: 'warn',
            });
          } else {
            backend.notify(`版本检查失败：${result.message}——稍后再试或退出后执行 berry update`, { level: 'warn' });
          }
        })
        .catch((err: unknown) => backend.notify(`版本检查异常：${foldErrorText(err)}`, { level: 'error' }));
    };

    // —— /guide 常驻快速上手参考（07 §8.5 第 2 条）：版本 + 核心命令清单 +
    // 模型配置 + 文档地图 + 升级/卸载一句——段集文案单源在本闭包（面板收纯数据行），
    // 副屏占用时 notify 降级（openStatus 同律）。
    const openGuidePanel = (): void => {
      const ok = backend.openGuide({
        version: options.version ?? '0.0.0',
        sections: [
          {
            title: '快速上手',
            lines: [
              '直接说需求即对话（编码 / 问答 / 执行——能力可通过安装插件扩展）',
              '/help 命令与键位帮助 · /guide 本参考',
            ],
          },
          {
            // 模型配置段（2026-09-19 P0 静默链修复批——07 §8.5 第 2 条补段；
            // 2026-09-28 模型渠道批 C-4 v2 文案）：首跑未配凭证用户的产品级
            // 指路（报错要诚实之外的「错了知道怎么改」面）——/setup 向导是
            // 主路（官方/自定义网关同场、当场生效），env 供血与换模型键为
            // 手编路。换模型键指路（2026-12-07 勘正——07 篇 L253 / L336 R155 让位
            // 翻档）：global.model-cycle 缺省键 ctrl+p 已撤下（现映射编辑器历史
            // 位），模型切换正门 = ctrl+x m 与 /model——与 docs/usage.md 键位表同口径
            title: '模型配置',
            lines: [
              '/setup 向导：选渠道（官方/自定义网关）→ 录 API key（明文）→ 立即生效',
              '换模型：输入 /model 打开贴底设置面板（不超过 9 项时数字直达 / 按需 / 搜索），或按 ctrl+x m 直达；更多方式见 docs/usage.md「模型配置」',
            ],
          },
          {
            title: '核心命令',
            lines: [
              '/sessions 切会话 · /new 新建会话 · /usage 会话用量',
              '/status 状态汇总 · /model 切模型 · /theme 主题 · /marketplace 插件市场',
              '/update 检查更新 · /exit 退出（效果同 Ctrl+D）',
            ],
          },
          {
            title: '文档地图',
            lines: [
              'docs/usage.md 用法全册 · docs/architecture.md 架构',
              'docs/plugin-development.md 插件开发 · docs/operations.md 运维 · docs/development.md 参与开发',
              // 聚合器接入册（CLI/SDK 进化批 A3 随迁——acp 形落地后编排器/编辑器
              // 接入位入图；docs/development.md 文档面已计六册）
              'docs/aggregators.md 聚合器接入',
            ],
          },
          {
            title: '升级与卸载',
            lines: [
              '升级：退出后执行 berry update（或 npm i -g berry-agent）——升级不热替换，重启生效',
              '卸载：npm rm -g berry-agent + 清理数据目录 ~/.berry-agent（先导出记忆）',
            ],
          },
        ],
      });
      if (!ok) {
        backend.notify(panelBusyNotice('引导页'), { level: 'warn' });
      }
    };

    // —— /feedback 反馈页（UX ④拍板——2026-09-30 UX 五问题批 + 2026-10-01
    // 界面美化役批）：run 错误史查看 + 本地诊断包导出（**零上报腿**——README
    // 六语零遥测承诺红线，材料只写本机文件，面板与导出包内均明示「不会上
    // 传」）。数据面全走装配注入闭包（channels 不直 import persist——/sessions
    // 清单注入同律）：错误史 = durable events 既有读面 queryEvents 逐会话扫
    // 近 7 天（assistant/message 的 errorMessage 腿 + turn/end reason=error
    // 腿——agent_end failed 的持久化形，同轮去重；扫描纯函数单源在
    // feedback-viewer 件）；会话清单 = stack.manager.list({})（/sessions 同窗
    // 语义）；诊断包落盘 = 数据目录 diagnostics/ 下 md 文件（session-export
    // 的 exports/ 落盘同律）。
    const FEEDBACK_WINDOW_DAYS = 7; // 扫描时间范围（天——呈现与导出包同值披露）
    const FEEDBACK_SCAN_PAGE_LIMIT = 10000; // 单会话事件单页帽（queryEvents 硬帽同值——溢出即截断诚实披露）
    const FEEDBACK_MAX_ENTRIES = 50; // 错误条目帽（呈现与导出包共用——重错误机诚实截断）
    /**
     * 反馈副屏数据源集槽形（结构形——与 channels 件 feedback-viewer 的
     * FeedbackScreenSources 恒等；host 不深挖 channels 内件〔模块公开面纪律〕，
     * 经 backend 方法签名结构校验同 openGuide 数据字面量先例）。接线已清账
     * （b2fd4bc——backend.openFeedback 落 tui-backend 件 + 下方装配尾段
     * feedbackScreenOpenerRef 回填行；早期「方法落位前槽位先行」的挂账已销）。
     */
    type FeedbackScreenSourcesSlot = {
      sessions: readonly { id: string }[];
      queryEvents: (filter: { sessionId: string; types: readonly string[]; sinceMs: number; limit: number }) => {
        events: readonly { type: string; time: number; data: unknown }[];
        nextCursor: unknown;
      };
      sinceMs: number;
      windowDays: number;
      pageLimit: number;
      maxEntries: number;
      sessionsTotal: number;
      env: readonly string[];
      daemonLogPath: string | null;
      daemonLogTail: readonly string[] | null;
      writeFile: (content: string) => string;
    };
    // 反馈副屏开面板槽（backend.openFeedback 方法归 tui-backend 件〔openGuide
    // 同律〕——可变 ref 形同 rewindOpener 槽先例；装配尾段回填真身，装载期
    // 空窗 notify 降级「暂不可用」）
    const feedbackScreenOpenerRef: { current: ((sources: FeedbackScreenSourcesSlot) => boolean) | null } = {
      current: null,
    };
    const openFeedbackPanel = (): void => {
      const opener = feedbackScreenOpenerRef.current;
      if (opener === null) {
        backend.notify('反馈页暂不可用——稍后再试', { level: 'warn' });
        return;
      }
      // daemon.log 尾行快照（V-0 注⑤「daemon.log 随导出件出」——/debug 同源：
      // readLogTailLines 单源帽 50 + 开屏一次只读快照档律；:memory: 无数据目录
      // = 路径缺席，文件不在 = 快照缺席——诚实缺席两形在 viewer 件内呈现）
      const fbLogPath = runtime.dataDir !== null ? daemonPaths(runtime.dataDir).logPath : null;
      const ok = opener({
        // 会话清单（/sessions 同窗——manager.list 近 100 行；总数独立单源）
        sessions: stack.manager.list({}).map((row) => ({ id: row.id })),
        // durable events 既有读面（箭头包装——结构形恒等透传，channels 侧零 persist 依赖）
        queryEvents: (filter) => runtime.persistence.store.queryEvents(filter),
        sinceMs: Date.now() - FEEDBACK_WINDOW_DAYS * 24 * 60 * 60 * 1000,
        windowDays: FEEDBACK_WINDOW_DAYS,
        pageLimit: FEEDBACK_SCAN_PAGE_LIMIT,
        maxEntries: FEEDBACK_MAX_ENTRIES,
        sessionsTotal: stack.manager.countSessions(),
        // 环境摘要行集（导出包头段专用——「标签 值」拼好形；凭证/token 恒不入面〔04 §7〕）
        env: [
          `版本    ${options.version ?? '0.0.0'}`,
          `模型    ${stack.model}`,
          `数据目录 ${runtime.dataDir ?? '（:memory: 内存模式——未使用数据目录）'}`,
          `平台    ${process.platform}/${process.arch}（node ${process.version}）`,
        ],
        // daemon.log 尾快照（开屏一次只读——Bearer 掩码执法在 viewer 件内）
        daemonLogPath: fbLogPath,
        daemonLogTail: fbLogPath !== null ? readLogTailLines(fbLogPath) : null,
        // 诊断包落盘闭包（回执串直回面板——含路径与「不会上传」明示）
        writeFile: (content) => {
          const dataDir = runtime.dataDir;
          if (dataDir === null) {
            return '导出失败：当前为内存模式，没有数据目录可保存诊断包';
          }
          // 落盘单源收口（58 轮 L3-1）：writeDiagnosticsFile（session-export——
          // 05 §6.6 敏感产物 0600 律 + fileStampOf 压形单源；本处原内联 mkdir +
          // writeFileSync 同形拷贝收口，fileStampOf 既有单源先例延伸）
          const path = writeDiagnosticsFile(dataDir, content, Date.now());
          return `已导出诊断包 → ${path}（只保存在本机，不会上传）`;
        },
      });
      if (!ok) {
        backend.notify(panelBusyNotice('反馈页'), { level: 'warn' });
      }
    };

    // —— /setup 配置向导编舞（onboarding ob-3 + 2026-09-28 模型渠道批 C-3 v2
    // 分桶重做）：副屏 SetupWizardPanel 即 WizardPrompter 实装（backend
    // .openSetupWizard——副屏占用返 null → notify 诚实降级与 /help 同律）；
    // 流程件 runSetupWizard 纯逻辑零 TUI 依赖，deps 在此装配——saveBinding/
    // removeBinding 走 runCredentialsCommand 公开路由（与 /credentials 人面
    // 动词同一单源；credentialsWrite seam 单源消费——credentials/changed
    // 审计两写路径平权）；探针 = stack.probeModelConnectivity 真供血路
    // 1-token 微探活（metering 归因聚焦会话——落 llm/usage probe: 形账）。
    // v2 新接线：customProviders 读写（settings 单源）/ 拉取（C-2 件直包）/
    // 活注册（stack.registerCustomProvider——透传 + env 豁免集同步扩，向导路
    // 当场生效）/ 切模型（stack.setModel 内存旋钮）。
    // onboarding setup 决策兑现（ob-2 起屏 pending）= 同一 openSetupWizard——
    // 重入非二形。
    const openSetupWizard = (): void => {
      const prompter = backend.openSetupWizard();
      if (prompter === null) {
        backend.notify(panelBusyNotice('配置向导'), { level: 'warn' });
        return;
      }
      // 重入默认值：当前模型首斜杠段（官方桶在册时预选）
      const modelSpec = stack.model;
      const slash = modelSpec.indexOf('/');
      const currentProvider = slash === -1 ? modelSpec : modelSpec.slice(0, slash);
      // 探针目标解析：provider 首模型（ModelInfo.id 全形；空目录 → undefined
      // 流程侧跳过注记）
      const firstModelSpecOf = (providerId: string): string | undefined => stack.llm.listModels(providerId)[0]?.id;
      // 开向导即读 settings 快照（分桶/保留字/env 豁免判据基线——保存腿内
      // 各自重读防陈化）
      const dataDir = runtime.dataDir;
      const settingsNow = dataDir !== null ? readHostSettings(dataDir, { warn: (m) => logger.warn(m) }) : null;
      const customChannels = settingsNow?.settings.customProviders ?? {};
      // R-1 分桶数据面判据：customIds = settings 键 − 内置目录 id（04 §9 ⑥
      // 评审修复批注④——非运行时表差集〔展示集混源〕：撞内置 id 的撞名条不
      // 入集〔官方桶内置本体胜出不消失 + 不误判 env 豁免〕；半保存渠道仍在
      // 集归自定义桶）。判据单源 = llm 域 builtinProviderIds。
      const customIds = new Set(Object.keys(customChannels).filter((id) => !builtinProviderIds().includes(id)));
      const settingsWarn = (message: string): void => {
        logger.warn(message);
      };
      void runSetupWizard({
        prompter,
        // 官方桶 = 内置目录 ∩ 运行时在册（#3——修前只滤 customIds：settings 已删
        // 仍在册的自定义渠道 id、注入的非内置 id 会以官方渠道身份呈现）。判据
        // 单源 = llm 域 builtinProviderIds（boot 装配注册 + 向导活注册的自定义
        // 渠道也在运行时表——归自定义桶不重复呈现；孤儿渠道两桶皆不入）
        providers: [...stack.llmRuntime.models.getProviders()]
          .filter((provider) => !customIds.has(provider.id) && builtinProviderIds().includes(provider.id))
          .map((provider) => ({
            id: provider.id,
            name: provider.name,
            ...(provider.baseUrl !== undefined ? { baseUrl: provider.baseUrl } : {}),
          })),
        // 自定义桶数据面 = customChannels 滤撞名条（两桶皆不入——重入/删除
        // 面随呈现面同滤〔清除径唯一 = 手编〕；写侧 existing 合并保留原文
        // 不静默清除，见 saveCustomChannel）
        customChannels: Object.fromEntries(
          Object.entries(customChannels).filter(([id]) => !builtinProviderIds().includes(id)),
        ),
        // 保留字判据单源（#14——修前第三形态「运行时全集差集」与 boot 执法分叉：
        // 注入/插件 id 被谎报「内置渠道」拒录）。id 步判据与执法同源 = llm 域
        // builtinProviderIds 目录
        builtinProviderIds: builtinProviderIds(),
        currentProvider,
        // R-3 ✓ 判据同锚：分桶 configured 标记与 /status 同一 modelCredentialStatus
        // 判据（env ∨ 绑定行——裸 providerId 即该判据的 provider 级入口）
        credentialReadyOf: (providerId) => stack.modelCredentialStatus(providerId) === 'ready',
        // 值只经流程「空录入沿用」位（bindingApiKeyOf 胜出行原值——遮蔽回
        // undefined）；薄包 providerId 形——流程件按**所选** provider 现取，
        // 换 provider 改选不沿用当前模型 provider 的 key（跨 provider 沿用
        // 错 key 防线在流程件，本位只供真源；全明文翻裁后预览即全值）
        currentApiKeyOf: (providerId) => stack.bindingApiKeyOf(providerId),
        // 自定义渠道豁免（07 §8.4 裁决——env 不合成不供血）；官方腿判据原样
        envShadowed: (providerId) =>
          customIds.has(providerId)
            ? false
            : providerApiKeyEnvNames(providerId).some((name) => (env[name] ?? '') !== ''),
        // R194 录入屏 env 提示：只呈**实际在场**的 env 名（多候选键 provider 不硬取首键——
        // anthropic 首键 ANTHROPIC_AUTH_TOKEN 未设而次键 ANTHROPIC_API_KEY 在场时呈次键）；
        // 值不经本面（面板只读名不回显值）
        apiKeyEnvNameOf: (providerId) =>
          customIds.has(providerId)
            ? undefined
            : providerApiKeyEnvNames(providerId).find((name) => (env[name] ?? '') !== ''),
        saveBinding: (providerId, apiKey) =>
          runCredentialsCommand(
            { sub: 'add', name: providerId, value: apiKey, modelProvider: providerId },
            {
              store: assembly.credentialsWrite.store,
              onCredentialChanged: assembly.credentialsWrite.onCredentialChanged,
            },
          ),
        // 删除腿凭证行（写序第一步）：缺席 = 无需删（渠道建了没录 key 的合法
        // 中间态）——runCredentialsCommand 内部已把 BaseError 折 {ok:false}
        // 回执（:213——本位 try/catch 是死代码，R-1 改判回执文本码前缀折 ok
        // 档；`CREDENTIALS_NOT_FOUND：` 前缀词法形 = credentials/commands 折
        // 档产出 `${code}：${message}` 的锁面，测试锁两侧）
        removeBinding: (providerId) => {
          const receipt = runCredentialsCommand(
            { sub: 'rm', name: providerId },
            {
              store: assembly.credentialsWrite.store,
              onCredentialChanged: assembly.credentialsWrite.onCredentialChanged,
            },
          );
          if (!receipt.ok && receipt.text.startsWith('CREDENTIALS_NOT_FOUND：')) {
            return { ok: true, text: `未找到 ${providerId} 保存的 API key（无需删除）` };
          }
          return receipt;
        },
        probeModelOf: firstModelSpecOf,
        probe: (providerId, apiKey) => {
          const spec = firstModelSpecOf(providerId);
          // 流程侧已保 probeModelOf 非 undefined 才达此位——spec 缺席属并发
          // 换代窗防御（折失败数据不炸向导）
          if (spec === undefined) {
            return Promise.resolve({ ok: false, detail: '模型列表已更新（当前无可用模型）' });
          }
          return stack.probeModelConnectivity(spec, apiKey, {
            sessionId: stack.channels.focusedId ?? session.sessionId,
          });
        },
        // 模型清单拉取（C-2 件——SSRF 守卫必经 + 协议分叉拼接单源）
        fetchModels: (req) => fetchChannelModels(req),
        // settings customProviders 合并写（保存腿内重读现值——同窗多写不陈化）。
        // R-1 写侧拒撞名（纵深——执法单源在 stack 注册口，本位保 settings 数据
        // 面同判据：撞名条装配即拒注 + 向导全域不可见，落了即死条）。
        // #2 写侧合并基 = **原始文件**（readRawCustomProviders 单源）——不得取
        // readHostSettings 投影（丢坏形条目后整键覆写会静默清除手编坏形兄弟
        // 条目）；删除腿同律。
        // 向导渠道存删写盘经不抛包装（2026-12-09 宿主写盘 I/O 异常收敛律——07 篇
        // L322 行尾批注）：现状已不逃逸（流程件 safeCall 折同步抛）但回执带原始
        // errno 串与绝对路径——改 {ok:false, text} 取 errno 映射因（不带路径与原始
        // 串），outro 标题与分档不变。存删两腿回执文本单源 channelSettingsWriteFailedText。
        saveCustomChannel: (id, def) => {
          if (dataDir === null) return { ok: false, text: '数据目录不可用——无法保存渠道配置' };
          if (builtinProviderIds().includes(id)) {
            return { ok: false, text: `渠道 id ${id} 与内置渠道重名——换一个` };
          }
          const existing = rawCustomMergeBase(dataDir);
          const written = tryWriteHostSettings(
            dataDir,
            { customProviders: { ...existing, [id]: def } as Record<string, CustomProviderDef> },
            { warn: settingsWarn },
          );
          return written === 'written'
            ? { ok: true, text: `渠道配置已保存（settings.json customProviders.${id}——重启后仍可用）` }
            : { ok: false, text: channelSettingsWriteFailedText(written) };
        },
        removeCustomChannel: (id) => {
          if (dataDir === null) return { ok: false, text: '数据目录不可用——无法修改渠道配置' };
          const next: Record<string, unknown> = { ...rawCustomMergeBase(dataDir) };
          delete next[id];
          const written = tryWriteHostSettings(
            dataDir,
            { customProviders: next as Record<string, CustomProviderDef> },
            { warn: settingsWarn },
          );
          return written === 'written'
            ? { ok: true, text: `渠道配置已移除（customProviders.${id}）` }
            : { ok: false, text: channelSettingsWriteFailedText(written) };
        },
        // 活注册（向导路当场生效）：透传 stack 注册口（R-1 执法单源——拒注
        // 回执原样透传，流程件折注册注记分档；resolveKey 供血真源 = 绑定行
        // 胜出行，与装配腿同律）
        registerCustomProvider: (id, def) => {
          const registration = stack.registerCustomProvider(
            createCustomChannelProvider(id, def, () => stack.bindingApiKeyOf(id)),
          );
          // 撞名防护第二道（宿主侧——04 §9 ⑥ 2026-12-13 批注）：注册被拒时同步回撤工厂侧表与溯源侧表
          if (!registration.ok) unregisterCustomProviderDef(id);
          return registration;
        },
        // 活除名 + 模型复位（R-1 删除腿三联动第三步）：运行时除名（env 豁免
        // 集同步收缩——stack 口）；当前模型停在被删渠道 = 复位运行时目录首条
        // （「可用」= 目录首条即算〔含未配置——诚实死错优于静默〕；目录空 =
        // 不复位仅流程侧点名——R-1 D2 定形）
        unregisterCustomProvider: (id) => {
          stack.unregisterCustomProvider(id);
          // pi-4 def 注册表同批回撤（工厂侧承载面——运行时除名与声明面除名
          // 同步，防除名渠道残留思考预算声明）
          unregisterCustomProviderDef(id);
          const spec = stack.model;
          if (spec.startsWith(`${id}/`)) {
            const fallback = stack.llm.listModels()[0]?.id;
            if (fallback !== undefined) {
              stack.setModel(fallback);
              return { modelReset: fallback };
            }
          }
          return {};
        },
        switchModel: (spec) => {
          stack.setModel(spec);
          // 写径两位之二（2026-11-09 持久化批——04 §5 同批注）：向导切模型即
          // 记缺省，与 /model 面板同律（用户显式选定即记）；setModel 先于写键不
          // 回滚；拒写 warn 指路不阻断向导收尾（'absent' 静默——面板位同律）。
          // 写盘 I/O 异常形（2026-12-09 宿主写盘 I/O 异常收敛律——07 篇 L322 行尾
          // 批注）：原裸调不逃逸只靠流程 async 链落 .catch——回执带路径且异常中止
          // 向导流（无 outro）；改经不抛包装——'failed' 出 level error 带因 notify、
          // 向导照常收尾。词面遵 07 §4.4 禁替表：用户面「缺省」替「默认」
          const persist = persistDefaultModel(spec);
          if (persist === 'rejected') {
            backend.notify('默认模型未记——settings.json 写入失败（文件格式有误？修好后可再保存）', {
              level: 'warn',
            });
          } else if (typeof persist === 'object') {
            backend.notify(`默认模型未记——settings.json 写入失败（${persist.reason}）`, { level: 'error' });
          }
        },
      }).catch((err: unknown) => {
        // fire-and-forget 零 unhandled（openMarketplacePanel 同律防御位）：兜
        // 流程件 saveBinding 折档之外的腿（如 probe reject）——异常 notify 呈
        // 报不杀整个 TUI（installCrashChoreography 的 unhandledRejection exit(1)）；
        // 错误折面单源（BaseError 码直呈）
        backend.notify(`配置向导异常：${foldErrorText(err)}`, { level: 'error' });
      });
    };

    // 本地命令族单源（拦截表 / 补全源 / /help 命令册三消费面同文）
    /**
     * Tab 即派发命令名单源（R25 ① 例外位——/skills：技能清单副屏是「选定回填」
     * 面而非补全续打位，Tab 补成 `/skills ` 再 enter 是双击形；codex 同采）。
     */
    const DISPATCH_ON_TAB_COMMANDS: ReadonlySet<string> = new Set(['skills']);

    // 任务门位（2026-12-02 TUI 对标 Codex 批 R27——07 §4.1 L288 逐名映射：
    // TUI 本地拦截族 false 组 = /theme（Theme，原 /themes 主名——R172）/ /tui（Tui——B10 第二笔）/
    // /vim（Vim）/ /update（无 Codex 对位、主控裁取 false——安全面：在飞 run 期自更新避开）/
    // /delete（Delete）；/new 属切焦类例外维持可用——多会话「切焦不打断——in-flight run 跨切焦
    // 继续」成文语义优先，记有意偏离）；其余缺省 true。
    const localCommands = [
      {
        // R179（07 L292 批注）：可选名参 /new <名>——本地族带可选参例外（带参形经
        // inlineArgs 执行、校验失败提交前门拒并还原草稿）；任务门维持 true（切焦类
        // 有意偏离不动——多会话「切焦不打断」语义优先）
        name: 'new',
        description: '新建会话并切换（可选 /new <名> 命名——同 cwd；旧会话不动，/sessions 可切回）',
        run: () => startNewSession(),
        inlineArgs: {
          validate: titleArgValidate,
          run: (_argv: readonly string[], raw?: string) => startNewSession(raw),
        },
      },
      {
        // R179（07 L288 本地族扩词「/fork [名]（空会话拒）」）：分叉当前会话并切焦；
        // 任务门 false（终裁 18 取甲——codex Fork false 组）；/fork <名> 显式题
        name: 'fork',
        description: '分叉当前会话为新会话并切换（可选 /fork <名> 命名；旧会话不动——/sessions 可切回）',
        availableDuringTask: false,
        run: () => startForkSession(),
        inlineArgs: {
          validate: titleArgValidate,
          run: (_argv: readonly string[], raw?: string) => startForkSession(raw),
        },
      },
      {
        // R186（07 L288 R30 批注 + 3d 翻档）：新目录起新会话或分叉并切换；任务门
        // false + idle 判据（在飞 / 排队 / 在飞提问拒绝）；裸参回主目录
        name: 'cd',
        description:
          '切换工作目录：在目标目录起新会话或分叉（/cd <dir>，不带参数回主目录；旧会话不动——/sessions 可切回）',
        availableDuringTask: false,
        run: () => changeWorkingDirectory(),
        inlineArgs: {
          validate: (_argv: readonly string[], raw?: string): string | null =>
            (raw ?? '').trim() === '' ? '/cd 后接目录路径（不带参数 = 回主目录）' : null,
          run: (_argv: readonly string[], raw?: string) => changeWorkingDirectory(raw),
        },
      },
      {
        // R186（07 L288 批注增 /pwd、别名 /cwd）：裸参报聚焦会话工作区根；带参用法行
        name: 'pwd',
        description: '显示当前工作目录（聚焦会话的工作区根）',
        aliases: ['cwd'],
        run: () => printWorkingDirectory(),
      },
      { name: 'status', description: '状态汇总页（版本/模型/会话/环境变量）', run: () => openStatusPanel() },
      {
        name: 'model',
        description:
          '模型选择面板（贴底展开；不超过 9 项时数字直达 / ↑↓ 选定记为默认 · s 仅本会话 · / 按需搜索——下一轮对话起生效）',
        run: () => openModelPanel(),
      },
      {
        name: 'setup',
        description: '模型配置向导（选渠道/自定义网关 → 录 key → 立即生效，可选连通验证）',
        run: () => openSetupWizard(),
      },
      { name: 'debug', description: '调试信息页（日志尾快照/生效配置/插件清单）', run: () => openDebugPanel() },
      { name: 'skills', description: '技能清单页（enter 填入输入框）', run: () => openSkillsPanel() },
      {
        // B8（07 L295 R172 批注）：主名改 `/theme`（Codex 对位），`/themes` 降为隐藏别名
        // （R39 `/sandbox` 同律——键入即生效、不进补全与 /help）；任务门 false 维持
        name: 'theme',
        description: '选择主题（打字即筛；宽屏右侧 / 窄屏下方即时预览代码 diff 与角色样例——enter 选定立即生效并保存）',
        aliases: ['themes'],
        run: () => openThemesPanel(),
        availableDuringTask: false,
      },
      {
        // B10 第二笔（07 §4.1 L288 R27 / 设计稿 §7.4 L321）：任务门 false 对齐 Codex Tui
        // （与 `/theme`、`/vim` 同律——聚焦会话 run 在飞时拒绝并保留草稿）；不入 R36 只读白名单
        name: 'tui',
        description: '选择下次启动的 TUI 模式（终端滚动 / 全屏视图——enter 确认后保存，重启生效；启动旗标仍优先）',
        run: () => openTuiModePanel(),
        availableDuringTask: false,
      },
      {
        name: 'thinking',
        description: '选择思考级别（七级可选——下一轮对话起生效，随模型能力）',
        run: () => openThinkingPanel(),
      },
      {
        // /permissions 统一权限弹层（2026-12-02 TUI 对标 Codex 批 R39——07 §4.1
        // L288 R39 批注 + L322 R39 翻档注）：TUI 本地拦截族第十七枚（16 → 17）；
        // /sandbox 降为其隐藏别名（aliases 位——键入即生效、补全源与 /help 不列；
        // R27 映射表 /sandbox 行随改指 /permissions）；availableDuringTask 取
        // codex Permissions 值 true（缺省位不写）；内联形 /permissions <档>
        // [--approval-policy=<策略>] 走 inlineArgs 位（提交前门校验失败回执带
        // 可用清单并还原草稿）；进 danger 必经 R03 确认闸（内聚在 selectSandbox
        // ——弹层 / 内联 / 循环键三路一闸）。描述不提 /sandbox（命令册类消费面
        // 与描述同文——提即泄露隐藏别名）。/approval 既有子动词不动（另一命令）。
        name: 'permissions',
        description:
          '权限设置面板（贴底展开；权限档 read-only / workspace-write / danger + 审批策略与预设；/permissions <档> [--approval-policy=<ask|on-request|auto-approve|never>] 内联切换，进无沙箱须确认）',
        aliases: ['sandbox'],
        run: () => openPermissionsPanel(),
        inlineArgs: permissionsInline,
      },
      { name: 'diff', description: '会话改动总览页（edit 聚合按文件分组）', run: () => openDiffPanel() },
      // 测试通知入口（R73——07 篇 L282 件 7「测试入口」句：「5 秒后发」测试项，临时绕焦点门与
      // 档白名单、不动失败闩，回执三形经 backend.notifyTest 落屏）。命令面已核定（07 篇 L282
      // 落码注 + L288 R27 映射——主题 × 状态合流批）：R201 `/config` 通知组挂点落地前的过渡期
      // 命令面 = 本地命令 `/notify-test`（零参——同调 notifyTest；本地拦截、不入任务门映射表的
      // 「写会话 / 触发 run 类」故 availableDuringTask 取缺省 true；受控子会话只读态下不入 R36
      // 正向封闭白名单即照拦）；R201 落地后保留为命令面入口、`/config` 挂点同调。
      {
        name: 'notify-test',
        description: '发一条测试桌面通知（5 秒后——请切换到其他窗口等待）',
        run: () => {
          backend.notifyTest();
        },
      },
      {
        name: 'marketplace',
        description: '插件市场（enter 安装/卸载 · u 更新 · r 刷新）',
        run: () => openMarketplacePanel(),
      },
      {
        name: 'update',
        description: '检查更新（本地/远端版本——退出后执行 berry update）',
        run: () => runUpgradeShell(),
        availableDuringTask: false,
      },
      {
        name: 'guide',
        description: '快速上手参考页（版本/模型配置/核心命令/文档地图/升级与卸载）',
        run: () => openGuidePanel(),
      },
      {
        name: 'feedback',
        description: '反馈页（近 7 天运行错误查看 + 导出本地诊断包——不上传）',
        run: () => openFeedbackPanel(),
      },
      {
        name: 'jobs',
        description: '后台任务清单页（运行中 + 近期结束——主屏清单外的全量记录）',
        run: () => {
          // openJobs false = 副屏被占（jobs 源恒注入——rig/产线同形，false 必为
          // 占用态）：降级回执一行（openStatus 族同律——此前 void 弃接布尔为
          // 本地命令族唯一缺角；副屏模态独占下命令提交路实际不可达，此行为
          // 防御位族内对齐）
          if (!backend.openJobs()) backend.notify(panelBusyNotice('后台任务页'), { level: 'warn' });
        },
      },
      {
        // 模态编辑开关（39 池 P4·L——07 §4.1 R5 mode 域默认关拍板句的开关
        // 落点）：会话内翻转、跨进程不持久。命令名是 UI 值位词（用户对该
        // 编辑范式的通称——代码标识符域去品牌化由 backend.setModalEditing
        // 承担）。回执词随新态（开 = 普通/插入/操作三态 + /help 模态编辑组
        // 指路；关 = 零呈现零拦截）
        name: 'vim',
        description: '模态编辑开关（普通/插入/操作三态——会话内生效，默认关）',
        run: () => {
          const next = !backend.isModalEditing();
          backend.setModalEditing(next);
          backend.notify(
            next
              ? '模态编辑已开：普通态命令面（移动 h/l/w/b、dd 删行、yy 复制、p 贴、i 进插入、esc 归普通）——键位详见 /help'
              : '模态编辑已关',
            { level: 'info' },
          );
        },
        availableDuringTask: false,
      },
      {
        // /delete 薄壳（2026-12-02 TUI 对标 Codex 批 R11——07 §4.1 L308 翻档注）：
        // 直达删除确认并锚当前聚焦会话——编排复用位 = 通道核
        // confirmDeleteFocusedSession（/sessions 同一闭包族：确认视图 / 删除回调
        // wrapper / 六步编排 05 §2.5——零第二套确认 UI、不新造删除路径）；/sessions
        // d 键保留。busy 守卫沿 05 §2.5 既有律 + 任务门先行（Delete ↔ codex
        // false 组）。命令面归属 = TUI 本地拦截族（带参形 fail-loud 律同族）
        name: 'delete',
        description: '删除当前会话（确认后不可恢复——已切到下一会话时给回执）',
        run: () => {
          // 开屏体异步（首拉清单）——fire-and-forget；拉取/后端异常折 error 不
          // 直穿（直穿成 unhandledRejection 杀 TUI——openMarketplacePanel 同律）
          void stack.channels.confirmDeleteFocusedSession().catch((err: unknown) => {
            backend.notify(`删除会话失败：${foldErrorText(err)}`, { level: 'error' });
          });
        },
        availableDuringTask: false,
      },
    ] as const;
    // 三源合流命令清单（R47 单源：命令弹层与 `/help` 命令册同取 PRESENTATION_ORDER，`/model` 恒首位）
    const allCommandPresentationEntries = (): CommandPresentationEntry[] => [
      ...stack.channels.listCommands().map((spec) => ({
        name: spec.name,
        ...(spec.description !== undefined ? { description: spec.description } : {}),
        ...(spec.hidden === true ? { hidden: true } : {}),
      })),
      ...localCommands.map((command) => ({
        name: command.name,
        description: command.description,
        ...('hidden' in command && command.hidden === true ? { hidden: true } : {}),
        ...(DISPATCH_ON_TAB_COMMANDS.has(command.name) ? { dispatchOnTab: true } : {}),
      })),
      ...EXIT_WORDS.map((name) => ({ name, description: EXIT_DESCRIPTIONS[name] })),
    ];

    // —— /help 帮助副屏开屏体（R7 批 10k + R47 呈现序表单源）：命令册序与命令弹层
    // 空查询序逐项相等（PRESENTATION_ORDER，`/model` 首位），hidden 位按位过滤。
    const openHelpPanel = (): void => {
      const entries = sortCommandsByPresentationOrder(
        allCommandPresentationEntries().filter((entry) => entry.hidden !== true),
      );
      if (!backend.openHelp(entries)) {
        backend.notify(panelBusyNotice('帮助页'), { level: 'warn' });
      }
    };

    // #10 todoFor 折叠 memo（O(N) 折叠每帧重算收口——宁可 miss 不可错缓存）：
    // SessionLog.events() 恒返回同数组引用且只在尾追加（05 §1.2 单写者律）——
    // 命中键 = {事件数组引用, 长度} 双因子：引用换代（fork/reopen 换 SessionLog
    // 实例）或长度增长（尾追加新事件）即判陈旧重折；引用同且长度同 = 内容必
    // 同（append-only 结构保证——引用单因子永不失效即错缓存，双因子规避）。
    // 条目按会话 id 保有（todoFor 消费位恒为聚焦会话——refreshTodo 四锚；
    // 被切走会话的残条不增长，进程内会话数有界）
    const todoFoldCache = new Map<
      string,
      { eventsRef: Parameters<typeof foldTodoTable>[0]; length: number; folded: ReturnType<typeof foldTodoTable> }
    >();
    // 命令执行窗自动锚 seam（ix-2——07 §4.3 档位 2）：发起会话 = 聚焦会话
    //（兜底启动会话——焦点空悬时命令仍属 TUI 主会话）；ALS 语境继承语义
    //——命令 handler 及其 fire-and-forget 尾链零自觉锚定（显式 opts
    // .sessionId 优先）。sessionId 实参同笔透传（CommandArgs 显式位）。
    // 两消费位共体（挖掘 36 轮批 [2]）：backend 构造选项 dispatchCommand 字段
    // + onLeaderBranch copy 分支（对象字面量内字段不可互引用——提外层定义）
    const dispatchAnchored = (input: string): Promise<boolean> => {
      const sid = stack.channels.focusedId ?? session.sessionId;
      return runWithSessionAnchor(sid, () => stack.channels.dispatchCommand(input, sid));
    };
    // 会话头卡权限行判据（R29/spec-1——建卡时沙箱模式定格、切档不回改）：与
    // footer tiers 同律取聚焦会话 fold 现值 ?? 栈基线；读失败 fail-open 落栈
    // 基线（头卡是出生快照——判据失败不反噬装配）
    // 策略轴同取 session/approval-policy fold 现值 ?? boot（2026-12-05 YOLO 线 Stage 1
    // 取数位——07 篇 L194 本日批注；值词对判属 Stage 2）
    const headerTier = headerTierOf({
      events: stack.driverOf(stack.channels.focusedId ?? session.sessionId)?.session.events(),
      bootSandbox: stack.sandboxMode,
      bootPolicy: stack.approvalPolicy,
    });
    const headerSandboxMode = headerTier.sandbox;
    // 值词（按「档 × 策略」对取——非 danger 无权限行；定格律维持：切档不回改、实时词归 footer 模式槽）
    const headerPermissionWord = headerPermissionWordOf(headerSandboxMode, headerTier.policy);
    // 提交前预检三检单源（R60——07 §4.1 L253 批注）：
    // ① 模型在当前目录（llm.getModel 同源）；
    // ② 凭证就绪（modelCredentialStatus 与 /model 面板同源，不新增第二真相）；
    // ③ 含图提交时模型声明视觉能力（attachment-intake 能力门同判据）。
    // 三检拒形皆走三段式（事实 + 原因 + 出路命令），不落错误块、不入史、草稿与暂存图原地保留。
    const preflightSubmit = (sessionId: string, _text: string, images: readonly ImageRefContent[]): string | null => {
      let modelSpec: string;
      try {
        modelSpec = stack.sessionModelOf(sessionId);
      } catch (err) {
        return `模型配置无效：${foldErrorText(err)}。请运行 /model 选择可用模型或 /setup 配置渠道。`;
      }
      const modelInfo = stack.llm.getModel(modelSpec);
      if (modelInfo === undefined) {
        return `模型 ${modelSpec} 不在当前可用目录中。可能该渠道未注册或模型名已变更。请运行 /model 选择可用模型，或用 /setup 配置渠道。`;
      }
      if (stack.modelCredentialStatus(modelSpec) !== 'ready') {
        return `模型 ${modelSpec} 凭证未就绪。当前未配置该渠道的 API 密钥或绑定凭证。请运行 /setup 配置渠道凭证，或用 /model 切换到已就绪模型。`;
      }
      if (images.length > 0 && !modelInfo.input.includes('image')) {
        return `模型 ${modelSpec} 不支持图片输入。所选模型未声明视觉能力。请用 /model 切换到支持图片的模型，或删除图片占位后再发。`;
      }
      return null;
    };
    const backend: TuiBackend = new TuiBackend(backendIo, {
      sessionId: session.sessionId,
      preflightSubmit,
      onSubmit: (sessionId, text, opts, images) => {
        // 焦点纯投影面补开（R7 批 10k 陈化翻档 2026-10-04）：focus 只投影
        // 不开驱动，投影面选定旧会话直接提交前补开；R60：open 失败不再静默
        // 吞错——回填原稿并 notify 三段式错误行
        if (stack.driverOf(sessionId) === undefined) {
          try {
            stack.manager.open(sessionId);
          } catch (err) {
            backend.restoreRejectedSubmission(text, images);
            backend.notify(`无法打开会话：${foldErrorText(err)}。原稿已放回输入框，修正后重试`, { level: 'error' });
            return;
          }
        }
        const driverBefore = stack.driverOf(sessionId);
        const eventsBefore = driverBefore?.session.events();
        const seqBefore =
          eventsBefore !== undefined && eventsBefore.length > 0 ? eventsBefore[eventsBefore.length - 1]!.seq : 0;
        const content: UserMessage['content'] =
          images !== undefined && images.length > 0
            ? [...(text.length > 0 ? [{ type: 'text', text } as TextContent] : []), ...images]
            : text;
        let run: ReturnType<typeof stack.submitText>;
        try {
          run =
            opts?.queueFollowUp === true
              ? stack.submitText(sessionId, content, {
                  queueFollowUp: true,
                  ...(opts.slashCommand === true ? { slashCommand: true as const } : {}),
                })
              : stack.submitText(sessionId, content); // fire-and-forget——回执经信封回流
        } catch (err) {
          // 同步抛出：必在落账前被拒 → 回填原稿 + 三段式出路
          backend.restoreRejectedSubmission(text, images);
          backend.notify(`提交被拒绝：${foldErrorText(err)}。原稿已放回输入框，修正后重试`, { level: 'error' });
          return;
        }
        if (run === undefined) {
          backend.restoreRejectedSubmission(text, images);
          backend.notify('提交被拒绝：会话驱动未就绪。原稿已放回输入框，修正后重试', { level: 'error' });
          return;
        }
        // R60 落账前同步拒回填：reject 且该会话日志尾 seq 未增 → 原稿回填编辑器
        // （被拒在前合入现稿、不重入史）+ 三段式出路；落账后失败维持错误块不回填。
        void run.then(
          () => backend.refreshFooter(),
          (err: unknown) => {
            const eventsAfter = stack.driverOf(sessionId)?.session.events();
            const seqAfter =
              eventsAfter !== undefined && eventsAfter.length > 0 ? eventsAfter[eventsAfter.length - 1]!.seq : 0;
            if (seqAfter === seqBefore) {
              backend.restoreRejectedSubmission(text, images);
              backend.notify(`提交被拒绝：${foldErrorText(err)}。原稿已放回输入框，修正后重试`, { level: 'error' });
            }
            backend.refreshFooter();
          },
        );
      },
      // 中断柄（ctrl+c / 无 steer 件的 Esc）：R59 用户中断例外——在飞 run 经
      // interruptForRestore 协作中止，终态 aborted 后在队文本件（含图）弹出并
      // 合并回填编辑器（操控件留队、非用户中断不走此路）；无在飞 run 时走既有 abort。
      onInterrupt: (sessionId) => {
        const driver = stack.driverOf(sessionId);
        if (driver === undefined || !driver.running) {
          stack.interrupt(sessionId);
          return;
        }
        void driver
          .interruptForRestore()
          .then((items) => {
            if (items.length > 0) backend.restoreInterruptedQueue(items);
          })
          .catch(() => stack.interrupt(sessionId));
      },
      // R148(a) 审批面板 `o` 键跳转来源线程（/sessions 切焦同路、切焦不打断 run）
      onFocusSession: (targetSessionId) => {
        void stack.channels.focus(targetSessionId).catch((err: unknown) => {
          backend.notify(`切换会话失败：${foldErrorText(err)}`, { level: 'error' });
        });
      },
      // R148(a) 异会话审批来源行标题查源（显式题 ?? 首问快照单源合并）
      sessionTitleOf: (targetSessionId) => {
        const row = runtime.persistence?.store.getSessionRow(targetSessionId);
        if (row === undefined) return undefined;
        return sessionDisplayTitleOf(row);
      },
      // 中断即重提柄（R58——Esc ∧ 队含 steer 件 ∧ 栈空 ∧ 非 vim insert 态）：
      // 打断当前 run 并把在队 steer 件合批立即重提（转录 info 行与状态行括号段
      // 提示由 backend 承担）；无在飞 run 或无 steer 件返 false（回落普通中断）
      onInterruptAndResubmit: (sessionId) => {
        const driver = stack.driverOf(sessionId);
        if (driver === undefined) return false;
        const resubmitted = driver.interruptAndResubmit();
        if (resubmitted === null) return false;
        void resubmitted.then(
          () => backend.refreshFooter(),
          () => backend.refreshFooter(),
        );
        return true;
      },
      // 模型循环柄（挂账解挂批 2026-09-15——层③.5 应用动作路；原缺省键 ctrl+p
      // 自 R55 让位、现无缺省键可自绑）：循环
      // 宇宙 = 凭证就绪过滤集 + 当前模型恒在列（2026-10-16 ux-4 翻档——
      // configuredModelEntries 单源，/model 面板//status 计数三处一句闭环）；
      // 空集退化形 = 仅当前模型一条（循环恒返同项、notify 照发——零集合不虚
      // 报空转，R5 退化形句随迁）。换档 durable 落账 session/model 事件（挖掘
      // 52 轮件 B 翻档——重启随 resume 重放恢复，不再回落装配基线），消费 =
      // 下一 run 起跑现取（在飞 run 不中途换）。回执 notify 一行；footer 行1
      // 模型槽（V-4 注⑪②——setFooterModel 回迁）：切换即活写短名（id 尾段）
      onModelCycle: () => {
        const specs = configuredModelEntries().map((entry) => entry.spec);
        // 当前档 = 会话现值（sessionModelOf 三级序——openModelPanel 预选同源；
        // 修前 stack.model 是栈基线旋钮，会话已切档后循环起点错档）。恒在列：
        // 当前档不在过滤集则尾追加（当前 provider 未就绪也可循环回——首击落到
        // 过滤集首位不跳未配置渠道）
        const sid = stack.channels.focusedId ?? session.sessionId;
        const current = stack.sessionModelOf(sid);
        if (!specs.includes(current)) specs.push(current);
        const index = specs.indexOf(current);
        const next = specs[(index + 1) % specs.length]!; // 恒在列后 ≥1 条——零空集早退
        // 动作体单源（selectModel——「两入口一动作」注兑现：本闭包只算下一档，
        // 落账/直播块/活写 footer/回执不再持第二拷贝）
        selectModel(next);
      },
      // 档位模式循环柄（2026-10-05 ZCode TUI 对标批——shift+tab 层③.5 应用
      // 动作路，ctrl+p onModelCycle 同构接法）：循环宇宙 = SANDBOX_MODES 三档
      // 单源（词序即循环序）；当前档 = fold 现值（fallback stack.sandboxMode——
      // 与 footer 行1 模式词同源取数，V-4 注⑪①；无第二真相源）。循环即时
      // 改会话内档位词（footer 刷新随 selectSandbox）——durable 会话事件 append
      // 是档位面单写者正门（05 §1.1），非设置面写盘；写盘正门（设置面）仍是
      // /approval preset 等命令族（/permissions --approval-policy= 亦走
      // settings.json）。本闭包只算下一档，动作体单源走 selectSandbox（两入口
      // 一动作——setSessionMode 单写者 + 回执 + footer 刷新零第二拷贝）；循环
      // 至 danger 先经 R03 确认闸（2026-12-02 TUI 对标 Codex 批——闸内聚在
      // selectSandbox，本闭包零闸逻辑；对标 codex 循环不含 Full Access，berry
      // 循环含 danger 故设闸——强于对标）
      // R156 ③（2026-12-03 TUI 对标 Codex 批 3a）：direction 参——1 前进（shift+tab
      // global.mode-cycle）/ -1 反向（global.mode-cycle-back 缺省不绑、供覆盖；codex
      // keymap.rs:1951-1952 previous / next_permission_mode）——进 danger 档 R03 确认闸
      // 对两向同门（闸内聚在 selectSandbox，本闭包零闸逻辑）
      onModeCycle: (direction = 1) => {
        const sid = stack.channels.focusedId ?? session.sessionId;
        const driver = stack.driverOf(sid);
        let current: SandboxMode;
        if (driver !== undefined) {
          try {
            current = foldSessionSandboxMode(driver.session.events(), stack.sandboxMode);
          } catch (err) {
            // fold 坏词 fail-loud 收为错误回执——循环不裸炸（openPermissionsPanel 同律）
            backend.notify(`沙箱模式读取失败：${foldErrorText(err)}`, { level: 'error' });
            return;
          }
        } else {
          // 无驱动会话：selectSandbox 自持 warn 回执（「先进入一个会话」）——
          // 缺席不静默，两入口同回执面
          selectSandbox(stack.sandboxMode);
          return;
        }
        const len = SANDBOX_MODES.length;
        const index = SANDBOX_MODES.indexOf(current);
        // 不在册（-1）：前进归首位（既有律）；反向归末位——取模落在 [0, len)
        const next = SANDBOX_MODES[(((index + direction) % len) + len) % len]!;
        selectSandbox(next);
      },
      // 推理力度步进（R156 ①——2026-12-03 TUI 对标 Codex 批 3a，07 §4.1 L253；对标
      // codex tui/src/chatwidget/reasoning_shortcuts.rs:33-41 边界文案、:57-70 仅无
      // modal / popup 时处理、:74-76 不持久化）：只走 THINKING_LEVELS 序（/thinking
      // 选择器同源词表），未设时锚到栈基线（当前模型预设缺省位——berry 档位是
      // 会话级词非模型宣告序，取 ?? stack.thinkingLevel）；到边界 notify info；
      // 切档经 selectThinking 同一动作体（append + 回执 + footer 刷新——会话内级别
      // 不写盘，与 /thinking 选择器同数据路）
      onReasoningEffortStep: (direction) => {
        const sid = stack.channels.focusedId ?? session.sessionId;
        const driver = stack.driverOf(sid);
        if (driver === undefined) {
          backend.notify('先进入一个会话，再调整思考级别', { level: 'warn' });
          return;
        }
        let current: (typeof THINKING_LEVELS)[number];
        try {
          current = foldSessionThinkingLevel(driver.session.events()) ?? stack.thinkingLevel ?? THINKING_LEVELS[0]!;
        } catch (err) {
          // fold 坏词 fail-loud 收为错误回执——步进不裸炸（openThinkingPanel 同律）
          backend.notify(`思考级别读取失败：${foldErrorText(err)}`, { level: 'error' });
          return;
        }
        const label = THINKING_LEVEL_DETAILS[current];
        const next = stepThinkingLevel(current, direction);
        if (next === null) {
          backend.notify(direction < 0 ? `推理力度已是最低档（${label}）` : `推理力度已是最高档（${label}）`, {
            level: 'info',
          });
          return;
        }
        selectThinking(next);
      },
      onQuit: () => quitResolve(),
      // 运行中任务退出确认计数柄（Wave 3b R91 ①——07 §4.1 L252）：汇聚非聚焦会话在飞 run
      //（含重试退避窗——backend 事件账 otherRunningSessionIds 与 stack.manager 活体驱动
      // driver.running 按 sessionId 去重）+ 后台 Job 表 running / stopping 条目数；聚焦会话
      // 自身在飞排除（用户看着它在跑仍选退出即明示）；N ≥ 1 时先弹两值确认面板再退
      countRunningTasks: (focusedSessionId) =>
        countRunningTasksForQuit({
          focusedSessionId,
          otherRunningSessionIds: backend.otherRunningSessionIds(focusedSessionId),
          activeSessions: stack.manager.listActive(),
          isSessionRunning: (sessionId) => stack.driverOf(sessionId)?.running === true,
          runningJobs: jobRows.running(),
        }),
      // 命令执行窗自动锚（ix-2——07 §4.3 档位 2）：发起会话 = 聚焦会话
      //（兜底启动会话——焦点空悬时命令仍属 TUI 主会话）；ALS 语境继承语义
      //——命令 handler 及其 fire-and-forget 尾链零自觉锚定（显式 opts
      // .sessionId 优先）。sessionId 实参同笔透传（CommandArgs 显式位）。
      dispatchCommand: dispatchAnchored,
      // 通道命令同步查册位（2026-12-02 TUI 对标 Codex 批 R06/R27——TUI 提交前门
      // 的未识别判定与任务门判据源：主名或别名可中；接通道核 getCommand 公开面）
      lookupCommand: (name) => stack.channels.getCommand(name),
      // TUI 本地命令族（07 §4.1 命令面增补批——本地拦截词注入；三新位见
      // localCommands 头注）
      localCommands,
      todoFor: (sessionId) => {
        const driver = stack.driverOf(sessionId);
        if (driver === undefined) return null;
        const events = driver.session.events();
        // 双因子命中（引用同且长度同）→ 返回缓存折叠（todoFor 消费位只读
        // 呈现——todo 面板行集，缓存对象零共享可变面）
        const hit = todoFoldCache.get(sessionId);
        if (hit !== undefined && hit.eventsRef === events && hit.length === events.length) return hit.folded;
        const folded = foldTodoTable(events);
        todoFoldCache.set(sessionId, { eventsRef: events, length: events.length, folded });
        return folded;
      },
      // 后台任务段数据面（界面美化役批6——UX 批6 A 件）：Job 注册表只读拉取
      // 闭包（assembly jobRows 单源）——固定区段帧首拉取 running 快照 + /jobs
      // 副屏开屏全量快照同源；refreshJobs 推送锚订阅在下（job_settled）
      jobs: {
        running: () => jobRows.running(),
        list: () => jobRows.list(),
      },
      // goal 持续态供数（件 G——footer 态词 + JobPanel goal 段同源单闭包；
      // runtimeStatuses 读面 = goal list 同一投影第八法；goal 件缺席 = 诚实
      // 缺席，两呈现位零扰动——jobsSource 同判位形）
      ...(goalFace !== undefined ? { goalStatus: () => goalFace.service.runtimeStatuses() } : {}),
      // 排队常驻面板数据源（2026-10-05 ZCode TUI 对标批——07 §4.1 装配向接
      // 线排队常驻面板翻档注）：driver 只读队列观察 peekWaiting 直投（预览
      // 串折叠在驱动侧单源——本层零折叠知识）；会话未开 = null（面板退场，
      // 与注入缺席同义）。busy 判据不在接线层——面板帧首拉取在队快照即真源
      //（steer 顶注件与候跑件同池全量呈现）。
      // R58 两组形：driver 分组只读观察直投（steer 组 / 候跑组——预览原文折叠在
      // 驱动侧单源，本层零折叠知识）；会话未开 = null（面板退场，与注入缺席同义）。
      queueFor: (sessionId) => stack.driverOf(sessionId)?.peekWaitingGrouped() ?? null,
      // 弹回排队末条数据源（挖掘 47 轮件 A——收回半环）：driver 尾出谓词原语
      // 直投（纯文本 user 件尾出全文投影——操控件/图片件跳过在驱动侧单源）；
      // 会话未开 = null（空弹诚实呈报同义）
      queuePopLast: (sessionId) => stack.driverOf(sessionId)?.popWaitingLast() ?? null,
      // shell 直达执行柄（挖掘 47 轮件 B——`!` 前缀）：direct-shell 机制件闭包
      //（spawn 无状态就地新建——update 检查腿同 :2058 形）；cwd = 聚焦工作区
      // 锚（focusedWorkspaceRoot 第四消费位——现读非冻结）；notify 闭包前向
      // 引 backend（调用时已初始化——startNewSession 同形）
      runDirectShell: runDirectShellCommand({
        spawn: createDefaultSpawnRunner(),
        cwd: () => focusedWorkspaceRoot(),
        notify: (text, opts) => backend.notify(text, opts),
      }),
      // 审批决策折面数据源（挖掘 31 轮 [1]——onRepaint/openHistory 重建路）：
      // 谓词单源两路共用（直播腿订阅位同一 isUserApprovalDecision——过滤只此
      // 一处下筛，backend 收到的已是呈现子集）；窄形映射剥 fold 专属位
      //（approvalId/source——呈现载荷零携带）。
      approvalDecisionsOf: (sessionId) => approvalDecisionLinesOf(stack.approvalDecisionsOf(sessionId)),
      // todo 快照全序列数据源（挖掘 35 轮 B8——直播/投影/回看三路）：条目窄
      // 形映射（TodoItemData→TodoItem 同形直展——非消息源块零载荷过滤，签名
      // 闸在 transcript 消费位单源，本层零闸知识）。
      todoSnapshotsOf: (sessionId) =>
        stack.todoSnapshotsOf(sessionId).map(({ seq, items }) => ({ seq, items: items.map((item) => ({ ...item })) })),
      // 模型切线全序列数据源（挖掘 52 轮件 B——投影/回看重建路）：窄形映射
      //（seq+model 直展——collectModelChanges 收集位已坏形防御跳过，本层
      // 零过滤零闸知识，backend 收到干净子集）
      modelChangesOf: (sessionId) => stack.modelChangesOf(sessionId).map(({ seq, model }) => ({ seq, model })),
      // 宿主通知全序列数据源（挖掘 53 轮件 C——投影/回看重建路）：窄形映射
      //（seq+level+text 直展——collectSessionNotices 收集位已坏形防御跳过，
      // 本层零过滤零闸知识，backend 收到干净子集）
      noticesOf: (sessionId) =>
        stack.noticesOf(sessionId).map(({ seq, level, text, lineage }) => ({
          seq,
          level,
          text,
          // 血缘结构位透传（R187——血缘 notice 独有；普通通知缺席不带键）
          ...(lineage !== undefined ? { lineage } : {}),
        })),
      // 评审 findings 全序列数据源（35 池件 9——投影/回看重建路）：窄形映射
      //（seq+findings 深拷贝直展——collectSessionReviews 收集位已坏形两级防御
      // 跳过，本层零过滤零闸知识，backend 收到干净子集）
      reviewsOf: (sessionId) =>
        stack.reviewsOf(sessionId).map(({ seq, findings }) => ({ seq, findings: findings.map((f) => ({ ...f })) })),
      // 会话来源读面（R36 受控子代理会话只读——07 §4.1 L340 批注）：manager.originOf
      // 活体面（workspaceRootOf 同律——已开会话按登记值、已 retire / 未开诚实
      // undefined；只读门两条件〔委派来源 + 任务仍在运行〕的来源位）
      sessionOriginOf: (sessionId) => stack.manager.originOf(sessionId),
      // 持久化分项目输入历史（B1——07 §4.1 呈现面件 2 定形注③种写双路）：
      // 域键 = 启动锚工作区根（session.workspaceRoot——resume/--session 续接
      // 会话根与 openStartupSession 缺省 cwd 归一两路均已 canonical 归一形；
      // 进程内恒定不随切焦漂移）。种子路 = 构造期一次 recentTexts 满灌（缺省
      // 帽 100 与编辑器 HISTORY_LIMIT 同值镜像）；写路 = 编辑器入册位镜像直写
      //（ask 应答/退出词/本地命令三叉不达 onSubmit——镜像取编辑器级保普通形
      // 两集恒等；sensitive 形双跳第二跳〔挖掘 37 轮件 3——07 §4.1 两集分立
      // 律〕：编辑器已跳内存册、镜像钩携 sensitive 位仍达此——本回调判位跳
      // SQLite persist，防跨进程回灌明文）；载密 argv 第三分诊类〔61 轮件 C
      //——03 §10.9「argv 传值不落 durable」铁律编辑器执法面〕：谓词注入
      // （channels 不 import plugins——判别真源 isSecretArgvSubmission 在
      // 此装配位 import 注入，/credentials add 形内存册+镜像两跳全跳——较
      // sensitive 更严：明文根本不出编辑器组件）；写失败 best-effort：warn
      // 不阻塞提交不呈用户面。
      history: {
        seed: inputHistory.recentTexts(session.workspaceRoot),
        onRecord: (text, opts) => {
          // 双跳第二跳：sensitive 位跳持久写（与第一跳〔editor 内存册〕
          // 同笔闭环——两级缺一即泄：只跳内存册跨进程回灌泄、只跳持久册
          // 进程内 ↑ 回灌泄）
          if (opts?.sensitive === true) return;
          try {
            inputHistory.record({
              workspaceRoot: session.workspaceRoot,
              sessionId: stack.channels.focusedId ?? session.sessionId,
              text,
            });
          } catch (err) {
            // best-effort 写失败（库锁死/磁盘满等）：不阻塞提交、不呈用户面
            //（输入史是读模型物化——丢失可容忍，warn 留诊断面）
            logger.warn(`输入历史写入失败：${err instanceof Error ? err.message : String(err)}`);
          }
        },
        // 载密 argv 判别（61 轮件 C 双闭锁）：命令自身域知识单源——本件
        // import 注入（host→plugins 既有边，core-plugins credentials 同源）
        secretSubmission: isSecretArgvSubmission,
      },
      autocomplete: {
        // R47 呈现序表单源（PRESENTATION_ORDER，`/model` 首位）+ Exact > 前缀 > 子序列三档排序；
        // hidden 位（含 R49 `skill:*` 与隐藏别名）按位过滤；`/help` 同表同序
        commands: (query) => mergeCommandItems(allCommandPresentationEntries(), query),
        // 参数段源（R6 批 10j 装配接线）：活体位先行、null 回退静态面
        commandArguments: (command, query, priorArgs) => {
          const live = liveCommandArgumentItems(command, query, priorArgs, liveCompletionDeps);
          if (live !== null) return live;
          return commandArgumentItems(command, query, priorArgs);
        },
        // 统一提及弹层（R38 + R47 + R48）：目录与文件源经 mergeMentionItems 合流排序；
        // 空查询仅列技能与插件目录；文件源腿透传 signal
        mentions: (query, signal) =>
          mergeMentionItems(
            mentionSourceFor().get(query, signal),
            mentionCatalogItems(query, mentionCatalogDeps),
            query,
          ),
        // `$` 技能提及第四源（R49 + R50 滤除用户禁用集、保留作者侧隐藏件）
        skills: (query) => {
          const registry = scope.tryGet<SkillsRegistry>('skills');
          return registry === undefined ? [] : skillPopupItems(registry.listEnabled(), query);
        },
      },
      // R52 `@` 选中图片文件直贴的相对路径锚（聚焦会话工作区根）
      workspaceRoot: focusedWorkspaceRoot,
      // R49 `$name` 技能提及提交前解析钩（R50 禁用件同拒）
      resolveSkillMentions: (text) => {
        const registry = scope.tryGet<SkillsRegistry>('skills');
        return registry === undefined ? null : resolveSkillMentionsInText(text, registry);
      },
      // 高度帽生产路零注入（07 §4.1 R3 批 10j 帽公式单源在 backend）：显式帽
      // 键省略 = backend 构造期按当值几何解析初帽、resize/复起两路随新几何
      // 自适应（fixedEditorCap null——现值重算腿活）；该选项保留给测试注入
      // 固定帽。此前装配期注入启动快照把帽钉死终身（小终端启动后放大窗口帽
      // 偏小），backend 三处重算腿被结构性短路——撤注入即自适应。
      // 主题档（批 10g + /themes 批）：settings 缺席 = auto 探测路；自定义名 =
      // 覆盖表随装（坏文件已回退 auto——见 startupThemeSetting；色域档由 env
      // 两键裁定）
      theme: startupThemeSetting,
      // 动效门单值（挖掘 35 轮 B2+B4——settings animations 键 + env 覆盖铸值）
      animations: animationsEnabled,
      // 活动指示样式（R21——settings activityIndicator 键铸值；读侧值域校验已拦坏值）
      activityIndicator,
      // `/sessions` 切换器视图密度（R174——settings sessionPickerView 键铸值 + 持久化写盘位）
      sessionPickerView,
      onSessionPickerViewChange: (next) => {
        // :memory: 运行态（dataDir 缺席）= 无持久位可落，静默返 true 免落盘——与同文件
        // theme / defaultModel / skillsDisabled 的「无数据目录零写」口径一致；修前返
        // false 会让切换器红字「无法切换视图」（并非失败，只是没有盘可写）。
        // 写盘腿经不抛包装（2026-12-09 宿主写盘 I/O 异常收敛律——07 篇 L322 行尾批注）：
        // 维持 07 篇 L220——'rejected' 与 'failed' 同折 false、走内联错误行「无法切换视图」、
        // 后端内存缓存写盘成功才翻；本位无「写盘门控的即时生效」动作，只换写盘腿行为零变化
        if (runtime.dataDir === null) return true;
        return (
          tryWriteHostSettings(runtime.dataDir, { sessionPickerView: next }, { warn: (m) => logger.warn(m) }) ===
          'written'
        );
      },
      // 桌面通知门（挖掘 36 轮 notify-osc9）：生产恒传（对位——缺席注入律的
      // 生产半边）；载波探测 env **引用**直传（R13——每次发送现读，非启动期快照；
      // 探针册键集归 NotifyEnv 类型单源约束）
      desktopNotify,
      notifyEnv: env,
      // 触发档白名单（挖掘 37 轮 settings-notify-key）：缺席不传 = backend 四档
      // 全集不滤（缺席注入律）；在场〔含空数组〕铸集档位过滤
      ...(notifyTriggers !== undefined ? { notifyTriggers } : {}),
      ...(notifyCondition !== undefined ? { notifyCondition } : {}), // R73 通知时机条件下装
      ...(customThemeOverlay !== null ? { customThemeOverlay } : {}),
      colorEnv: { COLORTERM: env.COLORTERM, TERM: env.TERM },
      // 键位用户覆盖（R5 批 10k）：settings.json keybindings 键——形校验在读
      // 侧、语义校验归 Keymap fail-loud（拒载清单 start 后逐条呈报，见下）
      ...(themeLoad !== null && themeLoad.settings.keybindings !== undefined
        ? { keybindings: themeLoad.settings.keybindings }
        : {}),
      // footer 底栏三行栈供数（V-4 注⑪②③——笔3 装配面）：tiers = 档位段低频
      // 锚拉取（档位 = 聚焦会话 fold 现值 ?? 栈基线，与 openThinkingPanel/
      // openPermissionsPanel 同律：thinking 可无锚诚实缩位、sandbox 恒有锚）；mode
      // = modeShortWord 换词（计划/Auto/YOLO——按档 × 策略对取；行1 首槽坍缩梯恒保位）、sandbox =
      // 原词（行2）两表示分职 session-tier-copy；sandboxDanger = danger 档标记
      // ——行1 模式槽 error 警示色判据。sessionSpent = 会话全 run token 耗聚合
      // 读面（渲染期活拉——行1 `累计 N`）；modelLabel = 初始全形（行1 呈短名
      // id 尾段；运行期换模经 setFooterModel 活写——ctrl+p//model 双入口）；
      // cwdLabel/gitRoot = 聚焦会话工作区（低频锚缓存——git IO 不进高频锚）。
      // 今日段退役（注⑪⑤——迁 /status 副屏快照档）
      footer: {
        tiers: () => {
          const sid = stack.channels.focusedId ?? session.sessionId;
          // 三轴取聚焦会话 fold 现值 ?? 栈基线（纯函数 footerTiersOf——降级分位：策略
          // fold 抛只缩模式词 / 档位·思考 fold 抛整段缩位；2026-12-05 YOLO 线 Stage 1
          // 取数位扩策略半边——模式词按「档 × 策略」对取属 Stage 2）
          return footerTiersOf({
            events: stack.driverOf(sid)?.session.events(),
            bootThinking: stack.thinkingLevel,
            bootSandbox: stack.sandboxMode,
            bootPolicy: stack.approvalPolicy,
          });
        },
        sessionSpent: () => stack.sessionSpentOf(stack.channels.focusedId ?? session.sessionId),
        modelLabel: stack.model,
        cwdLabel: () => basename(focusedWorkspaceRoot()),
        gitRoot: () => focusedWorkspaceRoot(),
      },
      // ⎇ 槽统计腿真身（挖掘 39 轮件 II——+N/−M 异步只读查询；生产显式
      // 开——backend seam 缺省缺席保测试基线零真进程）
      gitQuery: createDefaultGitQuery(),
      // 原生剪贴板腿真身（挖掘 40 轮件 A——非 SSH 本地会话 pbcopy/wl-copy/
      // xclip/clip.exe 首选；生产显式开——backend seam 缺省缺席保测试基线
      // 零真进程，失败落穿 OSC 52 三层终端介导原序）
      nativeClipboardSpawn: createDefaultNativeClipboardSpawn(),
      // 剪贴板图片读器真身（TUI 剪贴板图片直贴批——ctrl+v 读链）：平台矩阵计划
      // （SSH 跳过 / darwin osascript 临时 PNG / linux wl-paste→xclip 回落）+
      // spawn 2s 超时帽 + 临时文件用后即删；生产显式开——backend seam 缺省缺席
      // 保测试基线零真子进程（nativeClipboardSpawn 同形）
      clipboardImageReader: createClipboardImageReader(),
      // 图片受理缝真身（TUI 剪贴板图片直贴批——ctrl+v 与路径变体面共消费）：
      // admitPasteImages 受理链单源闭包（webui-bridge submitPrompt 同构——能力
      // 门→数量帽→base64→字节帽→魔数→MIME→尺寸→内容寻址落盘铸 image-ref
      // 引用块）；拒形上抛由 backend 分诊（ctrl+v 路 notify / 变体面静默回退）。
      // sessionId 现取焦点位（受理时点会话——onModelCycle 取数同律）
      imageIntake: (images) =>
        admitPasteImages({
          sessionId: stack.channels.focusedId ?? session.sessionId,
          images,
          store: stack.attachments,
          capability: {
            modelOf: (sid) => stack.sessionModelOf(sid),
            modelInfoOf: (modelId) => stack.llm.getModel(modelId),
          },
        }),
      // `?` 速查底行自定义命令名（R158——07 篇 L245 3d 规范先行 / 设计稿 B9；对偶 codex
      // 速查底行 `/keymap customize`）：只在命令已注册时供给——`/keymap` 本体归 R153，落地前
      // 不出底行（不指路未落地命令，与 keybindingRejectionNote 的 /help 指路同律）。`?` 单键
      // 自 R158 起在 backend 内翻转速查覆盖层（空稿 ∧ 无模态面——不看任务运行态，层③.7）；
      // 全量命令册 = /help 命令与 leader h 分支（下 onLeaderBranch——两入口一动作）。
      shortcutsFooterCommand: () => (stack.channels.getCommand('keymap') !== undefined ? 'keymap' : null),
      // Ctrl+X leader 前缀键分支柄（B4——2026-10-05 ZCode TUI 对标批 07
      // §4.1 定形注；挖掘 36 轮批 [2] 扩 c 分支）：分支复用命令 dispatch 单源
      // 非新开面板路——b/m 分支名与 localCommands 表名严格同文（查表 run，与
      // /jobs、/model 命令同一动作体）；h 分支与 /help 命令同一 openHelpPanel
      // 本体（两入口一动作——`?` 单键自 R158 起开速查覆盖层，不再与之同柄）；
      // c 分支 = 通道核命令 /copy
      //（lastResponse 注入注册面——非本地命令族）走 dispatchAnchored seam
      //（自动锚同律）；dispatch false（注入缺席命令不在册）静默 no-op
      //（b/m 查表 find() 空转同族语义）。backend 五闸/四闸门控后回调（层⓪/层③.4）
      onLeaderBranch: (branch) => {
        if (branch === 'help') {
          openHelpPanel();
          return;
        }
        if (branch === 'copy') {
          // 浮动 promise 拒面接驳（59 轮件 A-1——58 轮件② 同族）：dispatchAnchored
          // → dispatchCommand → 命令处理器可抛（后写胜出换装面/命令面异常），裸
          // void 弃置 = unhandledRejection → 崩溃编舞 exit(1) 杀整个 daemon。
          // 镜像同库 typed 路既有形（tui-backend submitText 命令腿 .catch →
          // notify + foldErrorText）：「命令异常：」前缀单源，拒面落错误回执
          // 不静默不崩进程。
          void dispatchAnchored('/copy').catch((err: unknown) => {
            backend.notify(`命令异常：${foldErrorText(err)}`, { level: 'error' });
          });
          return;
        }
        localCommands.find((command) => command.name === branch)?.run();
      },
      // 会话头卡（07 §4.3 R-7 / R29/spec-1——07 §4.1 2026-12-02 去框平面形）：
      // 构造期一次定格（值随会话装配快照、repaint 投影同源重铸不换头）。
      // version 与 openStatus 值源同律（缺席兜底 '0.0.0'——BERRY_AGENT_PACKAGE
      // 桌装形外直跑无版本可读）；model = 初始模型全形（stack.model——运行期
      // 换模不回写头卡：头卡是会话出生快照非活值面板）；directory =
      // session.workspaceRoot 的呈现形（canonical 归一形、进程内恒定不随切焦
      // 漂移——与输入史域键同源；$HOME 下 ~ 相对化与 /status cwdFull 同源同形
      // 〔homeRelativePath 纯函数注入 home——面板不见 env 边外面律维持〕，超宽
      // 中段截断归渲染位）；permissionWord = 建卡时沙箱模式 danger 才注入档位
      // 短词「无沙箱」（session-tier-copy 单源——非 danger 零权限行）
      sessionHeader: {
        version: options.version ?? '0.0.0',
        model: stack.model,
        directory: homeRelativePath(session.workspaceRoot, homedir()),
        ...(headerPermissionWord !== undefined ? { permissionWord: headerPermissionWord } : {}),
      },
      // 头卡血缘行动态取值位（R187 ②——07 L194「分叉自 <父题/短id> · 截止 seq N」）：
      // 头卡四值是进程级出生快照、不随切焦漂移；血缘行则随聚焦会话——按聚焦 id
      // 现读库行（origin fork 且 parent 在场才出行；N = seed_length）；父行已删 →
      // 只给短 id（parentTitle 缺席）。每次重画重铸头卡时取值（transcript 侧消费）
      sessionLineageOf: (
        sessionId: string | null,
      ): { parentId: string; seedLength: number; parentTitle?: string } | undefined => {
        if (sessionId === null) return undefined;
        const row = runtime.persistence.store.getSessionRow(sessionId);
        if (row === undefined || row.origin !== 'fork' || row.parentId === undefined) return undefined;
        const parentTitle = stack.manager.displayTitleOf(row.parentId);
        return {
          parentId: row.parentId,
          seedLength: row.seedLength,
          ...(parentTitle !== undefined ? { parentTitle } : {}),
        };
      },
      ...(options.version !== undefined ? { version: options.version } : {}),
      // 生产定时器注入（保活/帧帽真定时——缺省同步直出仅测试语义）
      schedule: (fn, ms) => setTimeout(fn, ms),
      cancelSchedule: (handle) => clearTimeout(handle as NodeJS.Timeout),
      // B6 / B10：屏幕模型装配注入点（owned 驱动由编排层件内装配——宿主只传一次性消解结果）
      ...(resolvedTranscriptMode.mode === 'owned' ? { screenModel: 'owned' as const } : {}),
    });

    // 出屏复原进退出序 closer——quit 路径与信号路径（onGraceful→shutdown）同享。
    // 终退排空先行（07 §4.1 件5「终退排空已裁做」——装配侧显式调用位，挖掘
    // 26 轮 [9] 接线）：排空 → 出屏 → 进程退出——raw 期连打字节交回 shell 会被
    // 误执行（berry desktop 线实证同款）。drainInput 总帽 1000ms 内嵌 closer
    // 共享 5s 帽（排空吞不进强杀继续出屏——恢复面非启动门槛）
    runtime.registerCloser({
      label: 'tui-backend',
      fn: async () => {
        await backend.drainInput();
        backend.stop();
      },
    });

    // —— 持屏期 stderr 抑制（挖掘 47 轮件 C——07 §4.1）：TUI 持屏期（含
    // onboarding 面板期——装位前移覆盖之）stderr 写点装桩拦截——logger 缺省
    // sink 即 stderr（TUI 期 warn/info 直写脏屏是现实面）、console.error 同
    // 经写点。装位判别 = 注入形或非 TTY 不装（onboardingKeySource 同构——
    // vitest worker 恒非 TTY 结构性不装，rigEntry 运行窗 stderr 诊断面保
    // 全）。不经 logger 通道（logger 缺省 sink 即 stderr——回灌成环，07 §4.1
    // 定谳注）。
    if (options.io === undefined && process.stdin.isTTY === true) {
      const STDERR_LOG_TRUNCATE_BYTES = 1024 * 1024; // 安装期截断帽（跨会话无界增长上限）
      const guardDataDir = runtime.dataDir;
      const stderrLogPath = guardDataDir !== null ? join(guardDataDir, 'tui-stderr.log') : null;
      // 安装期准备（install 原子性律——sink 产线先建后 patch）：目录确保 +
      // 超 1 MiB 清空重开；失败不阻装（兜底失效非功能失效——追加面照开）
      if (stderrLogPath !== null && guardDataDir !== null) {
        try {
          mkdirSync(guardDataDir, { recursive: true });
          if (existsSync(stderrLogPath) && statSync(stderrLogPath).size > STDERR_LOG_TRUNCATE_BYTES) {
            writeFileSync(stderrLogPath, '');
          }
        } catch {
          /* 准备失败不阻装（抑制面非故障面） */
        }
      }
      const stderrSink: (chunk: string) => void =
        stderrLogPath !== null
          ? (chunk) => {
              try {
                appendFileSync(stderrLogPath, chunk);
              } catch {
                /* 吞——抑制面非故障面 */
              }
            }
          : () => {}; // memory 形：丢弃仅计数（释放柄直写「未落档」摘要如实报）
      const stderrGuard = installStderrGuard({ sink: stderrSink, cap: STDERR_GUARD_CAP });
      let stderrGuardReleased = false; // 释放幂等旗（closer 与 crash 腿双路可达）
      releaseStderrGuard = () => {
        if (stderrGuardReleased) return;
        stderrGuardReleased = true;
        const capturedCount = stderrGuard.capturedCount();
        const droppedCount = stderrGuard.droppedCount();
        stderrGuard.dispose(); // 还原写点 + 摘要行经 sink（文件形落档；memory 形经 noop 吞）
        // memory 形补直写摘要（dispose 已还原写点——此写直达终端如实报「未落档」）
        if (stderrLogPath === null && capturedCount > 0) {
          process.stderr.write(
            `持屏期 stderr 抑制 ${capturedCount} 段（未落档——内存模式${droppedCount > 0 ? `，超限丢弃 ${droppedCount} 段` : ''}）\n`,
          );
        }
      };
      // 卸位一（正常路）：挂 tui-backend closer 之后注册——runtime closer FIFO
      // 序 backend.stop 出屏后还原直写（退出摘要/flush 告警落终端正果；drain
      // 循环内先序诊断落桩窗内文件——可辩护诚实降级，07 §4.1 卸序条款定谳注）
      runtime.registerCloser({
        label: 'tui-stderr-guard',
        fn: () => {
          releaseStderrGuard();
        },
      });
    }

    // —— 会话用量结算总线呈现订阅（V-4 注⑪②——footer 行1 累计段即时刷新锚）：
    // run 结算落账即通知（通知时点后于缓存推进，现拉必含本笔——sessionSpentOf
    // 聚合读面）。提交路 settled promise 锚（onSubmit run?.then 刷新）仍盖本入口
    // run——两锚叠加幂等刷新（refreshFooter 无害）；今日段已退役迁 /status
    // （注⑪⑤——快照档开屏现读，无逐帧刷新需求）。跨午夜日键翻转不在射程
    // （07 §4.1 G1 ④有界陈旧律——下次刷新锚自愈）。
    stack.onSessionUsageLedgered(() => backend.refreshFooter());

    // —— job_settled 推送锚（界面美化役批6——UX 批6 A 件）：任务结算即时
    // 收敛固定区 running 快照（闲态零帧源下不滞留至下一次交互）；总线词装配
    // 根已预注册（isRegistered 恒真——session/event 桥律同形防御位：缺席零
    // 订阅不炸）。在飞起跑无事件——新任务行随下一帧/下一交互拉取可见（挂账：
    // 起跑推送锚待后续批）。终态收口单行（07 §4.1 V-0 注①聚合律——批 V-1
    // 笔2）：焦点会话归属的 subagent Job 结算 → 正文流瞬时行收口（✓/✗/⏹
    // 携因单行）；非焦点/他 kind 零呈现（非聚焦瀑布已退役——呈现归固定区）。
    if (dispatch.isRegistered('job_settled')) {
      dispatch.on('job_settled', (data) => {
        backend.refreshJobs();
        // 载荷窄化（NotifyListener unknown 面——JobSettledEvent { entry } 单源形）
        const entry = (data as { entry: JobEntry }).entry;
        if (entry.kind === 'subagent' && entry.owner === stack.channels.focusedId) {
          backend.appendJobSettledLine(entry);
        }
      });
    }

    // —— approval/settled 决策行直播腿订阅（挖掘 31 轮 [1]——07 §4.1 审批
    // 决策落史行词条）：焦点会话 + 人批决议（isUserApprovalDecision 谓词单源
    // ——两路〔直播追加/回看注入〕共用，过滤只此一处下筛）→ 块账路追加
    // （dialogueBlockCount 计入、repaint 投影重建自愈）。非焦点会话决议零
    // 直播呈现（切焦回看路自 fold 重建）；cancel/unavailable 与非人决策档
    // 不落行（谓词闭集）。总线词装配根预注册 + wiring 双保险两笔同批在册
    //（isRegistered 恒真——防御位同 job_settled 律）。
    if (dispatch.isRegistered(APPROVAL_SETTLED_EVENT)) {
      dispatch.on(APPROVAL_SETTLED_EVENT, (data) => {
        const notice = data as ApprovalSettledNotice;
        const focusedId = stack.channels.focusedId;
        // R148(a)：子代理审批的 durable 落账与 APPROVAL_SETTLED_EVENT 归属子会话（notice.sessionId === childSessionId），
        // 但在父会话聚焦屏呈现与作答；按 wasApprovalPresentedIn 放行渲染，非落行路径同步清理来源簿记防 Map 泄漏
        const presentedOnFocused = focusedId !== null && backend.wasApprovalPresentedIn(notice.approvalId, focusedId);
        if (notice.sessionId !== focusedId && !presentedOnFocused) {
          backend.clearApprovalOrigin(notice.approvalId);
          return;
        }
        if (!isUserApprovalDecision(notice)) {
          backend.clearApprovalOrigin(notice.approvalId);
          return;
        }
        backend.appendApprovalDecisionLine({
          decision: notice.decision,
          summary: notice.summary,
          approvalId: notice.approvalId,
        });
      });
    }

    // —— ask/settled 问答落史行直播腿订阅（挖掘 36 轮 [2]——07 §4.1 问答落史行
    // 词条）：阻塞三件（confirm/select/input）收场 → UiCore 收场单汇点通知经
    // 总线广播 → 本腿聚焦过滤后块账路追加（appendAskDecisionLine——live-only
    // 块：无 seq 归位锚、onRepaint 投影重建后诚实消失 = 语义）。非聚焦会话
    // 收场零本屏呈现（与审批腿同构的聚焦过滤；⏳ 提示行标记问题在队是另一面
    // ——openAskLayer 等待位既有呈现）；词注册在 conversation-stack 幂等单点
    //（isRegistered 恒真——防御位同 job_settled 律）。
    if (dispatch.isRegistered(ASK_SETTLED_EVENT)) {
      dispatch.on(ASK_SETTLED_EVENT, (data) => {
        const notice = data as AskSettledNotice;
        if (notice.sessionId !== stack.channels.focusedId) return; // 聚焦限定
        backend.appendAskDecisionLine({
          outcome: notice.outcome,
          question: notice.question,
          answer: notice.answer,
          ...(notice.note !== undefined ? { note: notice.note } : {}),
        });
      });
    }

    // —— 态⑤ 压缩中驱动（R79——2026-12-03 TUI 对标 Codex 批 3c 规范先行，07 篇 L271
    // 态⑤ 批注；2026-12-09 批 2 界面侧重定形：复用既有 durable 词 compaction/start／
    // compaction/end 经 session/event 活体镜像桥消费——零新事件词）：本腿只做**记录
    // 机镜像投递、不做聚焦过滤**——后端按会话持记录（每会话至多一条）、呈现只在
    // 聚焦会话落任务行，非聚焦会话的完成行按会话暂存账在切焦回看时补播（跨会话
    // 压缩不再丢账）。start → 暂存 manual 旗（磨坊/手动处置面，不是入态触发器）；
    // end completed → 记录转 closing 等终帧（悬停有上界）或记录缺席的即时重放形行、
    // failed → 态④携因、vetoed／aborted → 删记录走复原律。词汇在 bootPlugins 预注册
    //（noPlugins 纯诊断形不注册——isRegistered 守卫前置同 session/event 桥律）。
    if (dispatch.isRegistered('session/event')) {
      dispatch.on('session/event', (payload) => {
        const { sessionId, event } = payload as { sessionId: string; event: SessionEvent };
        if (event.type === 'compaction/start') {
          // 手动路（reason=manual）成功回执由 /compact 命令腿携耗时——收尾 info 不双出（L302 B2 定形注）
          const manual = (event.data as { reason?: unknown } | undefined)?.reason === 'manual';
          backend.applyCompactionStartMirror(sessionId, manual);
          return;
        }
        if (event.type === 'compaction/end') {
          const data = event.data as { reason?: unknown; error?: unknown };
          const reason = data.reason;
          backend.applyCompactionEndMirror(
            sessionId,
            reason === 'completed' || reason === 'failed' || reason === 'aborted' ? reason : 'vetoed',
            typeof data.error === 'string' ? data.error : undefined,
          );
        }
      });
    }

    // —— /memory 管理面材料注入（mm 批——06 §7 形态定形注）：boot 已完成
    //（assembleHostStack 内插件装载），core:memory 服务面在场（库座在位且件
    // 装载）→ 后置注入 TuiBackend 后置位：ownerKeys/runExport 经服务面传真
    // 身（导出闭包 = /memory 命令注册同一形），消毒函数直取 §8.2 统一函数
    // 本尊（「同一函数」由装配保证——channels 侧窄面结构兼容 MemoryDao）。
    // 件缺席 = 不注入（openMemory 返 false——/memory 命令核侧 notify 降级）
    const memoryFace = scope.tryGet<{
      readonly dao: MemoryDao;
      readonly ownerKeys: readonly string[];
      readonly runExport: (argv: readonly string[]) => Promise<string>;
    }>('memory');
    if (memoryFace !== undefined) {
      backend.setMemoryScreen({
        ownerKeys: memoryFace.ownerKeys,
        dao: memoryFace.dao,
        sanitize: sanitizeEntryForReadout,
        exportCommand: memoryFace.runExport,
      });
    }

    // —— 启动引导面板（onboarding ob-2 双层制第一层——07 §4.1 呈现面件 11）：
    // boot ready 后、主屏起屏前 cooked 窗一次性引导。键源在场律：注入面
    // onboardingKey 在场，或产线路径（io 未注入 + stdin 真 TTY——main.ts 非
    // TTY 卫兵已保）才起面板；注入 io 的既有测试/CI 管道形 = 面板缺席直进
    // 主屏（防注入测试死锁）。检测腿现算（modelCredentialStatus——派生态零
    // 哨兵），unconfigured 才进；quit = 不起 TUI 干净退 0（finally shutdown
    // 六步照走）；setup = 起屏后即开向导（ob-3 /setup 已入册 localCommands
    // ——hasSetupWizard 恒真全形）。面板带引导面帧动画段（39 池 P4 · M）：
    // wait 行 80ms 帧动画（boot 帧表单源），动效门 animationsEnabled 单值
    // 注入（与主屏动效同一把门——settings animations 键 + env 逐次覆盖），
    // 面板决策收口 finally 停摆（引导面独占期外零在飞定时器——帧预算零主屏边）。
    const onboardingKeySource =
      options.onboardingKey !== undefined
        ? options.onboardingKey
        : options.io === undefined && process.stdin.isTTY === true
          ? // 经 `backendIo`（探针跑过即为回放适配器）读键：引导面板单键读成为适配器首个订阅者——
            // 持有监听随之撤除；若绕过适配器直读内层 io，面板期按键会被持有监听重复收账，
            // 面板收场后再回放给主输入路（按键重影）
            () => readSingleKeyFromIo(backendIo)
          : undefined;
    let onboardingSetupPending = false;
    if (onboardingKeySource !== undefined && stack.modelCredentialStatus() === 'unconfigured') {
      const modelSpec = stack.model;
      const slash = modelSpec.indexOf('/');
      const providerId = slash === -1 ? modelSpec : modelSpec.slice(0, slash);
      // env 例键合成（07 §8.4 豁免同步——#12）：自定义渠道 env 不合成不供血
      //（绑定行唯一源），对自定义渠道呈「export <ID>_API_KEY=」例键永不生效
      // ——豁免集成员判据走 stack.isCustomProvider（同集单源），仅对非自定义
      // 渠道合成例键
      const envNames = stack.isCustomProvider(providerId) ? [] : providerApiKeyEnvNames(providerId);
      const decision = await runOnboardingPanel({
        write: (text) => io.write(text),
        readKey: onboardingKeySource,
        hasSetupWizard: localCommands.some((command) => command.name === 'setup'),
        modelSpec,
        providerId,
        ...(envNames.length > 0 ? { envExample: envNames[0] } : {}),
        // R192 欢迎头门控注入位：logo 字形三行只在 ≥ 41 行 × 64 列时呈（面板件判据）
        size: io.size(),
        // 引导面帧动画段（39 池 P4）：门开 = wait 行 `\r` 整行重写 80ms 帧动画；
        // 门禁形（animations=false）= 帧指针停首帧静态呈现零定时器
        frameAnimation: new GuideFrameAnimation({ animationsEnabled }),
      });
      if (decision === 'quit') {
        return 0; // 面板期退出 = 不起 TUI 干净退（closer 内出屏复原 + shutdown 六步照走）
      }
      onboardingSetupPending = decision === 'setup';
    }

    // —— /rewind 无参选择器开面板槽回填（批3——2026-09-30 会话管理命令批）：
    // backend 构造完成即回填（coreDeps 闭包读槽自此得真身——件装载期空窗
    // 已过，/rewind 命令注册面在后无竞速）；副屏占用时 backend.openRewindPicker
    // 返 false，件内 handler 落 usage 兜底（同 /help 降级律）
    assembly.rewindOpener.current = (entries, actions) => backend.openRewindPicker(entries, actions);

    // —— /feedback 反馈页开面板槽回填（UX ④拍板——界面美化役 2026-10-01 主会话
    // 接线位：backend.openFeedback 已落 tui-backend 件，ref 槽自此得真身——
    // 空窗期 notify 降级「暂不可用」形自此退场）
    feedbackScreenOpenerRef.current = (sources) => backend.openFeedback(sources);

    // R65 候跑命令件出队路由槽回填（driver onQueuedCommand → backend.dispatchQueuedCommand：
    // 未识别 → info 行 continue；零参即执行按 continue/stop 分流；非内联带参当消息 stop）
    stack.setQueuedCommandHandler((_sessionId, text) => backend.dispatchQueuedCommand(text));
    // R59 失败续发前预检槽回填：复用 R60 三检单源（模型在目录 / 凭证就绪 / 图能力）
    stack.setFollowUpPreflight((sid, message) => {
      const images = Array.isArray(message.content)
        ? message.content.filter((block): block is ImageRefContent => block.type === 'image-ref')
        : [];
      return preflightSubmit(sid, typeof message.content === 'string' ? message.content : '', images);
    });
    // R59 熔断留队 warn 槽回填：TUI notify warn（队列余量呈报句由 driver 单源铸造）
    stack.setFollowUpWarn((_sid, message) => backend.notify(message, { level: 'warn' }));

    stack.channels.addBackend(backend);
    backend.start();
    stack.channels.registerSession(session.sessionId);
    // R61 CLI 初始 prompt（07 §4.1 L807 执法律⑥）：先种入 composer 草稿（首帧可见可编辑）
    const initialPrompt = options.flags.initialPrompt;
    if (initialPrompt !== undefined) {
      backend.seedDraft(initialPrompt);
    }
    await stack.channels.focus(session.sessionId); // 启动投影首画（含 resume 历史回读）
    // setup 决策兑现（onboarding ob-2 → ob-3）：起屏首画后即开 /setup 向导
    //（与命令行 /setup 同一 openSetupWizard——重入非二形）
    if (onboardingSetupPending) {
      localCommands.find((command) => command.name === 'setup')?.run();
    }
    // R61 自动提交：会话开启后若未处于受保护态（引导向导 / 审批 / 浮层），经
    // editor.submit() 自动提交一次（入史双跳与 R60 预检照走）；受保护态保持草稿不提交
    if (initialPrompt !== undefined && !onboardingSetupPending && !backend.hasProtectedUiState()) {
      backend.submitDraft();
    }

    // —— 键位覆盖拒载呈报（R5 批 10k——Keymap fail-loud 装配位；R160 三段式回执：
    // 事实 + 配置路径 + 下一步 /help）：settings 坏覆盖逐条 warn（不炸启动——坏项
    // 忽略、好项照常生效；首画后落屏可见）
    const startupSettingsPath =
      runtime.dataDir !== null ? join(runtime.dataDir, SETTINGS_BASENAME) : '~/.berry-agent/settings.json';
    for (const rejection of backend.keybindingRejections) {
      backend.notify(keybindingRejectionNote(rejection, startupSettingsPath), { level: 'warn' });
    }

    // —— leader arm 键占用呈报（B4——2026-10-05 ZCode TUI 对标批）：用户
    // 覆盖把某动作挪上 ctrl+x → 前缀键族整体禁用点名 warn（占用非拒载——
    // 四形拒载闭集外的独立呈报位；零占用零呈现不落噪音行）
    const leaderBlockedNotice = backend.leaderArmBlockedNotice;
    if (leaderBlockedNotice !== null) {
      backend.notify(leaderBlockedNotice, { level: 'warn' });
    }

    // —— 和弦待派发柄缺席呈报（07 篇 L253 落码注①「受理面 = 派发面」——Wave 8 键位
    // 契约泳道 1 首轮冷读清偿）：用户把和弦绑到本装配无处理器的在域动作（如
    // global.open-warnings——处理器随警告面批次落地）→ 注册表按域受理、路由侧按
    // 「柄缺席不劫键」剔除——剔除不得静默：逐条 warn 点名「待派发柄缺席、未生效」
    //（leaderArmBlockedNotice 同形的装配期提示；非五形拒载闭集成员；零缺席零呈现）
    for (const notice of backend.chordHandleAbsentNotices) {
      backend.notify(notice, { level: 'warn' });
    }

    // —— 上次会话未收尾提示（07 §4.1 可续提示注 2026-10-05）：boot 完成 + 首
    // 画后一次性检出（判据/排除律见 unclosedSessionNotice 头注——05 §4 恢复
    // 协议同一把尺 + 当前启动会话排除）；工作区作用域与 07 §5 启动选取键同
    // 锚（会话自身工作区根）。纯提示零自动恢复；零检出零呈现（notify 只在
    // 检出时触达——不落「无异常」噪音行）
    const unclosedNotice = unclosedSessionNotice({
      rows: stack.manager.list({ workspaceRoot: session.workspaceRoot, limit: 50 }),
      currentSessionId: session.sessionId,
      loadEvents: (id) => runtime.persistence.store.loadEvents(id),
    });
    if (unclosedNotice !== null) backend.notify(unclosedNotice, { level: 'warn' });

    // —— 启动期模型目录探测 warn（R175 sessions-076——07 §4.1 L276/L811 批注）：
    // 首画后探测当前生效模型（会话档 ?? 缺省档）是否在目录——不在目录发瞬时 warn
    // 告知（不落 durable——codex session_lifecycle.rs:1294-1307 同形，去掉账号门）。
    // 文案同源（2026-12-10 模型解析指路批——04 §5 批注）：诊断上下文经
    // modelResolutionHint 同一分叉函数指路（与 run 失败 stderr 同判据同一套
    // 指路）；不接管形维持「用 /model 选择」旧文案
    const missingModel = stack.checkModelInCatalog(session.sessionId);
    if (missingModel !== null) {
      const context = stack.modelResolutionContext(missingModel);
      const guidance = modelResolutionHint(missingModel, context);
      backend.notify(
        guidance !== undefined
          ? `当前模型 ${missingModel} 不在目录——${guidance}`
          : `当前模型 ${missingModel} 不在目录——用 /model 选择`,
        { level: 'warn' },
      );
    }
    // —— auto-approve 启动提示（2026-12-07 全自动审批策略值批——04 §9 L350 主控收尾注 ②）：boot 策略 =
    // auto-approve 且沙箱档 ≠ danger 时一行（文案单源 safety/sandbox.ts——与无人值守入口 stderr 行同文）；
    // 走既有启动诊断行（模型目录 warn 同位——首画后一次性；沙箱档 = danger 或策略 ≠ auto-approve 不出）
    if (assembly.approvalPolicyNotice !== undefined) {
      backend.notify(assembly.approvalPolicyNotice, { level: 'warn' });
    }
    // —— Apple Terminal over SSH 自动降级告知（屏幕模型 B10——设计稿 §7.4 L322）：
    // 仅在配置偏好解为 owned 但探针判定经 SSH 连入 Apple Terminal 并压回 inline 时发一次性 warn
    if (resolvedTranscriptMode.degradedReason === 'apple-terminal-over-ssh') {
      backend.notify(APPLE_TERMINAL_SSH_DEGRADE_NOTICE, { level: 'warn' });
    }

    // —— /help 命令注册（R7 批 10k——host 装配侧直挂）：开屏体 = 上
    // openHelpPanel 闭包（全量命令册——`?` 单键自 R158 起开速查覆盖层，leader h 分支同开本屏）
    stack.channels.registerCommand(
      'help',
      async () => {
        openHelpPanel();
      },
      '命令与键位帮助',
    );

    // webui 开面横幅（18a-3'）：TuiBackend 起屏后经 channels.notify 扇出——
    // notify 恒扇出（webui backend 同帧收到，浏览器通知位随活）；横幅走屏
    // 留痕面只带 URL，token 不入屏（令牌仅 stderr 一次性——屏流可回滚/截屏，
    // 非披露通道）；批 19e 分档：webui 件缺席形面仍开（SDK 面）——横幅诚实
    // 报 HTTP 面形不虚报 Web 界面
    if (webuiOpen !== undefined && webuiMounted) {
      stack.channels.notify(
        session.sessionId,
        `Web 界面已开启：http://${webuiOpen.host}:${webuiOpen.port}/（访问令牌在启动时的输出里——只显示这一次）`,
        { level: 'info' },
      );
    } else if (webuiOpen !== undefined) {
      stack.channels.notify(
        session.sessionId,
        `HTTP 服务已开启：http://${webuiOpen.host}:${webuiOpen.port}/（webui 插件未安装：/v1/* 接口可用，/api/* 返回 404）`,
        { level: 'info' },
      );
    }

    // —— 启动版本检查（07 §8.5 第 6 条——2026-09-19 启动版本检查批）：TUI
    // 交互启动异步后台一次——boot 完成（主循环起跑前）fire，不阻塞启动面；
    // 有新版且该版未提示过 → notify 一行 + 落 notifiedVersion（按版本去重）；
    // 其余一切结局**零提示零噪音**（失败静默律——更新检查自身永不打扰）。
    // env BERRY_AGENT_SKIP_UPDATE_CHECK 置值即零网络；:memory: 诊断形（数据
    // 目录缺席）无处落账——跳过。headless 形不达此位（装配位零调用）。
    // 注入面（贴 dispatchServe runners 先例）：缺省与产线接线逐字同形——测试
    // 注桩零网络，行为零变更；env 关断键由编排器自身消费（skipped 早退）。
    const startupCheck = options.startupUpdateCheck ?? runStartupUpdateCheck;
    // quit 后守卫（挖掘 53 轮件 C）：异步腿可能在主循环收口后才 resolve——
    // quit 后整腿跳过（会话已收口，提示无处落 = 诚实缺席非错误）
    let quitReached = false;
    if (runtime.dataDir !== null) {
      void startupCheck({
        dataDir: runtime.dataDir,
        currentVersion: options.version ?? '0.0.0',
        spawn: createDefaultSpawnRunner(),
        fs: createNodeUpdateCheckFs(),
        now: () => Date.now(),
        env,
      })
        .then((decision) => {
          if (
            (decision.kind === 'checked' || decision.kind === 'cache-fresh') &&
            decision.hasUpdate &&
            !decision.alreadyNotified
          ) {
            if (quitReached) return; // quit 后零提示零落账（守卫整腿）
            // 提示形双动作（§8.5 第 6 条改述——挖掘 53 轮件 C durable 化）：
            // 提示语单源（durable 块与瞬时降级腿同文）+ 指引退出后执行——
            // 用户不看 /update 也知道下一步动作
            const text = `新版本 ${decision.latest} 可用——/update 查看详情；退出后执行 berry update`;
            // 落位仲裁（boot 异步腿聚焦分裂防线——selectModel/ask-settled
            // 聚焦仲裁双先例同构）：target = 聚焦 ?? 启动会话，经 driverOf
            // 落 durable；driver 在场且**日志非空**才落账+直播腿（零事件会话
            // 落首事件会造无标题空会话行 + 「按 cwd 取最新」续接抢占——空会话
            // 降级维持瞬时 notify 不落史）
            const target = stack.channels.focusedId ?? session.sessionId;
            const driver = stack.driverOf(target);
            if (driver !== undefined && driver.session.events().length > 0) {
              // 次序倒置（07:347）：append 成功后才 record——append 可抛，
              // 标记先落则该版提示永失不可重试（失败下版重报诚实）
              const seq = appendSessionNotice(driver.session, 'info', text);
              recordNotifiedVersion(createNodeUpdateCheckFs(), runtime.dataDir as string, decision.latest, Date.now());
              // 直播腿：仅 target ≡ 屏上会话（聚焦在场）时调——分裂形跳过
              // 直播腿（durable 块留待回该会话经投影呈现）
              if (stack.channels.focusedId !== undefined) {
                backend.appendNoticeLine({ seq, level: 'info', text });
              }
              return;
            }
            // 空会话/驱动缺席降级：瞬时 notify（不落史——旧形）
            recordNotifiedVersion(createNodeUpdateCheckFs(), runtime.dataDir as string, decision.latest, Date.now());
            backend.notify(text, { level: 'info' });
          }
        })
        .catch(() => {
          /* 失败静默律（防御位——编排器自身已内吞网络错，此处只防意外形） */
        });
    }

    await quitDone; // 主循环——输入事件驱动，直至 ctrl+d 空框退出
    quitReached = true; // 退出后守卫置位（异步腿 quit 后跳过）

    // —— R-10 退出收尾快照（shutdown 前取——driver 事件面 shutdown 后不可
    // 靠）：聚焦会话（空悬回退启动会话——/status 供数同源形）；driver 缺席
    //（焦点未开驱动窗）= 无用量快照，finally 腿缺席不推两行
    const summarySid = stack.channels.focusedId ?? session.sessionId;
    const summaryDriver = stack.driverOf(summarySid);
    if (summaryDriver !== undefined) {
      exitSummary = { sid: summarySid, usage: foldSessionUsage(summaryDriver.session.events()) };
    }
  } catch (err) {
    runtime.writeCrashLog(err); // 崩溃取证先行（memory 形跳过——件内语义）
    // 件 C——先卸抑制桩再写崩溃行（桩未卸则下两行落 tui-stderr.log、终端
    // 静默——崩溃诊断面丢失；closer 路与 crash 路双卸由幂等旗收口）
    releaseStderrGuard();
    // 错误折面单源（BaseError 码直呈——stderr 诊断面同 notify 面同源）
    process.stderr.write(`TUI 运行失败：${foldErrorText(err)}\n`);
    // R-10 catch 腿会话行（session 已建才推——组装期失败未建恰缺席；引导
    // crash.log 取证面——codex fatal 腿 Session ID 行同义）
    if (exitCrashSid !== undefined) {
      process.stderr.write(`会话：${shortIdOf(exitCrashSid)}（异常详情 crash.log）\n`);
    }
    exitCode = 1;
  } finally {
    await runtime.shutdown(); // 幂等六步：abort → closer（backend.stop 出屏）→ flush → …
    // 落盘失败折非零退出码（05 §6.3#6「flush 失败 = 退出非零码」；十六役补扫
    // N3——③ flush / ⑥ close 吞错续行后由此位如实上报，不再零码假绿）
    if (exitCode === 0 && runtime.shutdownFlushFailure?.() !== undefined) exitCode = 1;
    // —— R-10 退出收尾摘要（出屏后 stdout 直写——副屏已收终端回主屏缓冲；
    // 只属优雅退出路〔exitCode 0〕——异常腿走 stderr 错误面不推摘要）：双零
    // 缺席守卫（turns ∧ totalTokens 双零 = 空壳会话）两行皆不推（零轮会话
    // 续接无意义不导流——诚实缺席）；费用段无上报缺席（/usage 费用行同形）
    if (exitCode === 0 && exitSummary !== undefined && exitSummary.usage.totalTokens > 0) {
      // 用量行词面单源 = formatExitUsageLine（纯函数——07 篇 L278 ⑤(d) 不变位直锁）
      process.stdout.write(`${formatExitUsageLine(exitSummary.usage)}\n`);
      // 续接行 cyan 高亮（退出后无主题面——固定色码不引 TUI 主题键）。官形
      //（2026-12-07 规范先行批注——07 篇 L349 行尾「续接行官形勘正」）：「继续会话：
      // berry sessions resume <聚焦会话完整 id>」——整行照抄即用（sessions resume 按
      // id 续接后进 TUI，与用户刚离开的界面同形）；id 位 = 完整 UUID——寻址层 ≥8 位
      // 前缀可多名即 ambiguous，完整 id 为确定性所必需。原官形 berry run --session
      // <id> 截掉了必填消息位、照抄必败（位置参数数目不符）；带消息位的命令行续跑
      // 形不进本行（TUI 用户续接的正门是 TUI）
      process.stdout.write(`\x1b[36m继续会话：berry sessions resume ${exitSummary.sid}\x1b[0m\n`);
    }
  }
  return exitCode;
}
