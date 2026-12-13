/**
 * TUI 后端（UiBackend 的终端实装——07 §4.3 通道后端面的 tui 腿）。
 *
 * 批 10e-1 呈现纵切落直播呈现/状态面/固定区静态形；批 10e-2 交互纵切接
 * 输入管线与交互件（本批）：
 * - **输入管线自持**（不经 Engine——Engine 是全屏帧管线〔清屏锤/帧差分〕，
 *   与主屏 append-only 编舞直接冲突；07「两形态进出场模式串分立」条款正合
 *   本件自定义主屏形模式串：粘贴开 + kitty 推栈/弹栈 + 探测哨兵——无光标
 *   藏、无 1049）：InputDecoder 喂入 + lone-ESC 判定窗 + raw 模式 + 硬退
 *   复原钩；
 * - **路由四层**（07 §4.3 拦截链序）：①全局键（ctrl+c 打断 / ctrl+d 空框
 *   退出——overlay 在场或框有文时 ctrl+d 让路）→ ②overlay 模态独占（未消费
 *   键不穿透）→ ③补全弹层（非模态——未消费穿透）→ ④编辑器（未消费键终局
 *   丢弃）；提交路由：编辑器提交前门（blockedSubmission——2026-12-02 TUI
 *   对标 Codex 批 R06 未识别命令 / R27 任务门：拒即草稿保留不入册不回调）
 *   → input-ask 应答优先 → 原稿空白起头（编辑器注入 leadingWhitespace 位——
 *   R06 裁定：行首空白起手一律不视为命令，命令形拦截族整段跳过、整稿送模型）
 *   → 退出词本地拦截（/exit + 隐藏别名 /quit——07 §4.1 /exit 批 + R06 批注②，
 *   先于通道命令分发）→ TUI 本地命令族 → `!` 直达 → '/' 起手命令柄（未注册词
 *   经提交前门即时提示不再兜底——03 §2.2 R06 命令面分发语义注；false 兜底腿
 *   仅查册注入缺席时可达）→ onSubmit；
 * - **固定区 v2 动态布局**（自上而下——V-4 注⑪① 笔3 定序 + 2026-10-08 TUI
 *   对标 Codex 五件批 D 件应答段底部迁移〔07 §4.3 呈现位翻档 + V-3 注⑦ ⑤
 *   底栈扩段对端注〕）：todo 面板（件 4）→ 任务状态行（件 12）→ 排队常驻
 *   面板 → 编辑器（动态量高 + 光标声明——setFixed 声明位落 cup）→ 补全弹层
 *   （2026-10-10 Codex 样式复刻批 R-6 弹出位翻档——自编辑器上方迁编辑器
 *   下方，段五.四；梯末位牺牲序不变）→ **应答段**（input-ask 提示行
 *   + overlay 面板栈常规组〔confirm/select 浮层——自屏顶迁编辑器下方；
 *   审批面板已随件 B〔2026-10-16 用户三反馈〕再迁底栈带〔段八之一.五〕；
 *   栈序叠放，锚定自由定位路已整域清退〔fx2-D +
 *   第五役 F3 一刀清〕；视口帽收口 fx2-B；占焦模态律与键路由不变——呈现
 *   位迁移非交互语义迁移〕，在场才占行）→ 状态行底栏三行栈（行1 仪表 +
 *   行2 环境，1-2 行）→ 审批组（件 B——ApprovalPanel 呈现带，与 JobPanel
 *   同带相邻）→ 后台任务面板（注⑪① 行3）→ 工具进度面板（件 5——2026-12-10
 *   用户令迁底栈带最底行，同在场为屏底末段；07 篇同日批注）；
 * - **渲染合并**：调度注入后 op 队列合并（连续 present 留末次、transient
 *   到达序保持、固定区脏位重建一帧一次）+ fps 帽 60 + tick 80ms 自重排
 *   驱动任务行转轮；**无注入调度 = 同步直出**（测试语义——合并与自驱 tick
 *   关闭，10e-1 同步断言原样成立；生产装配须注入宿主调度）；
 * - **件 7 终端外显**（本纵切）：OscDisplay 自持件——起屏基线 title、
 *   onEnvelope 按会话净计数忙态（OSC 9;4 + 1s 保活）、onRepaint title 点缀
 *   会话短 id、stop/硬退复原两写点；
 * - **阻塞原语撤销面**（批 10f-3）：ask 四路 signal abort 收口时曾在屏者
 *   正文流落 ⏹ 撤销说明行（07 §4.3 语义纪律「曾在屏者由通道上撤销说明行」
 *   ——保守值收口之外的可感知收场；迟到 abort 不误写）。
 * - **主屏挂起面**（批 10f-4）：suspendMain / resumeMain 自持挂起交出面
 *   （AltScreenPrimary 窄介面实装——件 8 副屏编舞消费）。挂起 = 出屏串 +
 *   卸监听 + 停流 + raw 复先验 + 渲染请求安全 no-op + 定时器全收（件 7 osc
 *   保活不停——终端级外显非主屏内容）；停屏期瞬时行入缓冲、durable 事件照
 *   常归约行集模型（账不丢）。复起 = 进屏串 + 重装 + 放流 + **全帧重画不走
 *   （通道）repaint**（主屏既有权威全量重建路 + 瞬时行缓冲补吐——repaint 按
 *   投影重建不含停屏期瞬时行，07 件 8 条款 + 2026-09-07 勘正笔）。
 * - **副屏装配面**（批 10f-4 特性腿）：AltScreenHost 自持（共享本件 io——
 *   副屏 Engine 重装输入与主屏换防）+ openHistory / collapseAltScreen
 *   （UiBackend 可选能力面两钩的实装——/history 命令到达即挂起主屏进 1049
 *   副屏 HistoryViewer；ask 到达先收副屏，件 8 注意力优先级条款）。副屏
 *   Engine 的调度半场与主屏同源注入（假钟直通；无注入调度 = 同步直出——
 *   首帧确定性与 lone-ESC 即决同测试语义）。
 *
 * 批内边界：setWidget 不支撑（报 false）；主屏滚动帽实测定值挂装配批 12
 * 实机；件 8 副屏内容件已随批 10f-4 特性腿落（history-viewer.ts——本件只
 * 装配不复刻呈现）；选区 OSC 52 复制已随 mu-2 批落（/history 与 /memory
 * 副屏 onCopy 同柄装配——挂账解挂批①对齐补齐 memory 面）。
 */
import type { AgentEvent } from '../../../agent/index.js';
import {
  detectHourCycle,
  formatClockHM,
  formatElapsedRecap,
  formatFinishGateGapSummary,
  isStandardMessage,
  runRecapLine,
  type AgentMessage,
  type ClockHourCycle,
  type SessionOrigin,
  type Usage,
} from '../../../contracts/index.js';
import type {
  ApprovalAskAnswer,
  ApprovalAskRequest,
  CommandSpec,
  NotifyLevel,
  SessionEnvelope,
  TodoItem,
  UiAskOptions,
  UiBackend,
  UiCallLedgerEntry,
  UiClipboardResult,
  UiForkEditAnchor,
  UiForkEditReceipt,
  UiInputOptions,
  UiQuestion,
  UiQuestionsResult,
  UiSelectChoice,
  UiSessionDeleteResult,
  UiSessionArchiveResult,
  UiSessionListView,
  UiSessionPreviewLine,
  UiSessionSummary,
  UiUsageSummary,
  UiRewindEntry,
  UiRewindActions,
  UiSessionListQuery,
  UiSessionPickerInit,
} from '../../types.js';
import type { UiSessionPickerDensity } from '../../../contracts/index.js';
import { foldErrorText } from '../../service.js';
// 命令名解析（03 §2.2 R06 批注——词法外的命令尝试判定面：行首 / 起手即命令
// 尝试，首空白前整段为名；行首空白 / 路径起手 / 空名不作命令）
import { parseSlashCommandName } from '../../commands.js';
import {
  ellipsize,
  sanitizeDisplayText,
  stringWidth,
  truncateToWidth,
  wrapText,
  type CellBuffer,
  type Region,
  type RgbChannels,
  type TerminalIO,
} from '../../engine/index.js';
import {
  InlineDriver,
  OwnedDriver,
  type FixedLayout,
  type FixedSegment,
  type FullOverlayHandle,
  type ScreenDriver,
  type ScreenDriverFactory,
  type SuspendReason,
  type TranscriptRowSource,
} from '../drivers/index.js';
import {
  buildShortcutGroups,
  centeredDialogWidth,
  createFixedLayout,
  physicalKeyOfEvent,
  type ShortcutChord,
  ShortcutsOverlay,
  type SurfaceView,
  type ViewFixedSlot,
  viewFixedSlotOf,
} from '../surface/index.js';
import {
  dialogueBlockCount,
  HISTORY_PAGE_MESSAGES,
  LiveTranscript,
  shortIdOf,
  sliceHistoryWindow,
  type ApprovalDecisionLineInput,
  type AskDecisionLineInput,
  type ModelChangeLineInput,
  type NoticeLineInput,
  type ReviewLineInput,
  type SessionLineageData,
  type TodoSnapshotLineInput,
  type TranscriptBlock,
} from './transcript.js';
import {
  type NotifyEnv,
  type NotifyRouteResolver,
  OscDisplay,
  buildOsc52Copy,
  buildOsc52CopyDcs,
  isGhosttyTerminal,
  isTmuxPresent,
  NOTIFY_PREVIEW_GRAPHEMES,
  resolveNotifyRoute,
  sanitizeNotifyText,
} from './osc.js';
import { allocateFixedBudget, EDITOR_MIN_HEIGHT, fixedBudgetRows, overlayCapRows } from './fixed-budget.js';
import { OverlaySampler, STREAM_PACING_PARAMS, StreamPacer, type PacerSnapshot } from './stream-pacer.js';
import { StatusLine } from '../status/status-line.js';
import {
  COMPACTION_SECONDS_TICK_MS,
  COMPACTION_SETTLE_MAX_MS,
  compactionTargetRatio,
  type CompactionProgressPhase,
  type CompactionProgressView,
} from '../status/compaction-progress.js';
import { TaskStatusLine, type ActivityIndicatorStyle } from '../status/task-status-line.js';
import { createStreamingTokenEstimator } from '../status/streaming-token-estimator.js';
import { TodoPanel } from '../panels/todo-panel.js';
import { ToolProgressPanel } from '../panels/tool-progress-panel.js';
import { JobPanel, type GoalPanelRow } from '../panels/job-panel.js';
import { JobsViewer } from '../panels/jobs-viewer.js';
import type { JobEntry } from '../../../contracts/index.js';
import {
  builtinPalette,
  detectColorDepth,
  overlayBoard,
  paletteForBackground,
  parseOsc10Reply,
  parseOsc11Reply,
  resolveTheme,
  statusStyle,
  type ColorDepth,
  type ColorEnv,
  type PartialSemanticPalette,
  type ResolvedTheme,
  type ThemeBoard,
  type ThemeSetting,
} from '../theme/index.js';
import { buildSgr, capAnsiLine, SGR_RESET } from './ansi-rows.js';
import { sanitizeLineText } from '../blocks/tool-card.js';
import { toolFaceZh } from '../../../contracts/index.js';
import {
  INPUT_CTX,
  chordDispatchableAction,
  keyEventToBinding,
  Keymap,
  leaderContextGate,
  type ActionView,
  type ChordTable,
  type InputContext,
  type KeybindingOverrides,
  type KeybindingRejection,
} from '../keys/registry.js';
import {
  REPRESS_CONFIRM_MS,
  chordWindowMs,
  leaderBranchOfAction,
  resolveLeaderIntent,
  type LeaderBranch,
  type LeaderIntent,
} from '../keys/leader.js';
import { Editor, type EditorSubmitOptions } from '../editor/editor.js';
import type { EditorDraftSnapshot, EditorState } from '../editor/editor-model.js';
import { parsePasteMarker } from '../editor/paste-marker.js';
import { editorHeightCapForMode, type EditorHeightCapMode } from '../editor/height-cap.js';
import { runExternalEditor, type ExternalEditorOutcome } from '../editor/external-editor.js';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { extname, isAbsolute, resolve } from 'node:path';
import { OverlayStack, type OverlayContent, type OverlayHandle } from '../overlay/overlay.js';
import type { AltScreenPrimary } from '../overlay/alt-screen.js';
import { HistoryViewer, SELECTION_CAP_BYTES } from '../history/history-viewer.js';
import { SessionPicker } from '../history/session-picker.js';
import { HelpViewer, type HelpCommandEntry } from '../panels/help-viewer.js';
import { CallsViewer } from '../panels/calls-viewer.js';
import {
  contextRemainingPercent,
  formatTokensCompact,
  formatTokensCompactFixed,
  formatTokensPerSecond,
  UsageViewer,
} from '../panels/usage-viewer.js';
import { gitHeadSuffix, readGitHead, type GitHeadInfo } from '../status/footer.js';
import { computeBranchStats, type GitQuery } from '../status/branch-stats.js';
import { planNativeClipboard, type NativeClipboardSpawn } from './native-clipboard.js';
import {
  clipboardImageReadUnsupportedReason,
  imagePlaceholderText,
  isImagePlaceholderLine,
  PASTE_IMAGE_MAX_STAGED,
  pastedImagePath,
  readImageFilePayload,
  renumberImageMarkerLines,
  splitImageMarkerLines,
  stripImageMarkerLinesUnfolded,
  type ClipboardImagePayload,
  type ClipboardImageReader,
} from './clipboard-image.js';
import type { ImageRefContent } from '../../../contracts/index.js';
import { StatusViewer, type StatusPanelData } from '../panels/status-viewer.js';
import { DebugViewer, type DebugPanelData } from '../panels/debug-viewer.js';
import { GuideViewer, type GuidePanelData } from '../panels/guide-viewer.js';
import {
  FeedbackViewer,
  renderFeedbackDiagnosticReport,
  scanFeedbackErrors,
  type FeedbackScreenSources,
} from '../panels/feedback-viewer.js';
import { SkillsViewer, type SkillListEntry } from '../panels/skills-viewer.js';
import {
  formatSkillsToggleSummary,
  isSkillsToggleWriteFailure,
  SkillsActionMenu,
  SkillsToggleView,
  type SkillToggleEntry,
  type SkillsMenuAction,
  type SkillsToggleSummary,
  type SkillsToggleWriteResult,
} from '../panels/skills-menu.js';
import { ThemePicker, type ThemePickEntry } from '../panels/theme-picker.js';
import { ThinkingPicker, type ThinkingPickEntry } from '../panels/thinking-picker.js';
import { ModelPicker, type ModelPickEntry } from '../panels/model-picker.js';
import { RewindPicker } from '../panels/rewind-picker.js';
import { PermissionsPicker, type PermissionTierEntry } from '../panels/permissions-picker.js';
import { TuiModePicker } from '../panels/tui-mode-picker.js';
import { DangerTierConfirm, type DangerConfirmPolicyInput } from '../panels/danger-tier-confirm.js';
import { DiffViewer, type DiffProjectionMessage } from '../panels/diff-viewer.js';
import { MarketPicker, type MarketPanelActions, type MarketPanelModel } from '../panels/market-picker.js';
import { SetupWizardPanel } from '../panels/setup-wizard.js';
import { ApprovalFullscreenViewer } from '../panels/approval-fullscreen.js';
import { buildApprovalOptions, classifyApprovalRequest, type ApprovalPanelRequest } from '../blocks/approval-rule.js';
import type { WizardPrompter } from '../../wizard-prompter.js';
import { MemoryViewer, type MemoryViewerDataDeps } from '../memory/memory-viewer.js';
import { ApprovalPanel, ConfirmPanel, SelectPanel } from '../overlay/select-confirm.js';
import { QuestionsPanel } from '../overlay/questions-panel.js';
import { AutocompletePopup } from '../autocomplete/popup.js';
import { CombinedAutocompleteProvider, type AutocompleteSources } from '../autocomplete/autocomplete.js';
import { AutocompleteCompleter } from '../autocomplete/async.js';
import type { AutocompleteResult } from '../autocomplete/provider.js';

/**
 * `$name` 技能提及提交前解析产物（R49——结构类型桥接，channels 不 import host /
 * plugins：真身在 host/skill-mentions）。
 */
export interface SkillMentionResolution {
  /** 送模型文本（命中技能已包装为具名块、`$name` 剥除） */
  readonly text: string;
  /** 本次解析注入的技能名 */
  readonly resolved: readonly string[];
  /** 命中但被用户禁用的技能名（R50——显式激活同拒） */
  readonly disabled: readonly string[];
}

/**
 * TUI 本地命令注入件（07 §4.1 命令面增补批——装配根到达 UiBackend 实装层）：
 * 一切边外面（skills registry / settings 读面 / daemon.log / 插件清单）经
 * run 闭包现取——本件只认词干命中与终局消费，不触任何边外面。
 *
 * 三新位（2026-12-02 TUI 对标 Codex 批——03 §2.2 registerCommand 条 R27 批注
 * 「TUI 本地拦截族同位」：与通道命令面同位同义）：aliases 第二查找键（词法
 * 同主名）/ hidden 隐藏位（只从命令册类消费面隐去——补全源与 /help 按位
 * 滤，装配位单源）/ availableDuringTask 任务门位（缺省 true——false = 聚焦
 * 会话 run 在飞时提交路由报错并保留草稿；受控清单真源 07 §4.1 R27 批注）。
 *
 * 内联实参位 inlineArgs（同批 R39——07 §4.1 L288 R39 批注 `/permissions <档>
 * [--approval-policy=<策略>]`）：缺省缺席 = 带参形用法 fail-loud 不变（/exit
 * 律）；在场 = 带参形走「前门校验、清稿后执行」两段——校验在提交前门
 * （清稿之前——R06/R27 同律「清稿后判则复原语义不成立」：不过即拦、草稿
 * 全量保留、反馈行即时发出；规范「校验失败…还原草稿」的机制真身），执行
 * 在清稿之后（argv 与校验位同源同值）。对标来源（只作注释引证——标识符
 * 零品牌词）：codex tui/src/chatwidget/permission_discovery.rs:63-85
 * （select_permission_profile 解析失败 → add_error_message +
 * retain_input_after_failed_permission_selection）。
 */
export interface TuiLocalCommand {
  /** 命令名词干（词法同通道核 COMMAND_NAME_RE——^[a-z][a-z0-9-]*$） */
  readonly name: string;
  /** 说明（补全条目与 /help 命令册两消费面同文——装配位单源） */
  readonly description: string;
  /** 恰零参命中执行体（开副屏等——终局消费；带参形不达此位） */
  readonly run: () => void;
  /** 别名键集（缺省空——键入即随本条目分发；不入命令册类消费面） */
  readonly aliases?: readonly string[];
  /** 隐藏位（缺省 false）：键入即生效，只从补全源与 /help 命令册隐去 */
  readonly hidden?: boolean;
  /** 任务门位（缺省 true）：false = 聚焦会话 run 在飞时不可用（提交路由执法） */
  readonly availableDuringTask?: boolean;
  /** 内联实参位（缺省缺席 = 带参形用法 fail-loud 律不变） */
  readonly inlineArgs?: TuiLocalInlineArgs;
}

/**
 * 本地命令内联实参位（TuiLocalCommand.inlineArgs——R39）：validate / run 两段
 * 分立，分别落在提交链的清稿前与清稿后两位。
 */
export interface TuiLocalInlineArgs {
  /**
   * 校验（纯函数——提交前门调用，入参 = 词干后的空白切分实参 + R68 原始参数串）：
   * 返 null = 合法放行；返文案 = 拦截本条提交（草稿全量保留）并把文案作 warn 反馈行
   * 即时发出（规范「校验失败回执带可用清单并还原草稿」）。
   */
  readonly validate: (argv: readonly string[], raw?: string) => string | null;
  /** 执行（清稿后调用——入参与 validate 同源同值；validate 已过） */
  readonly run: (argv: readonly string[], raw?: string) => void;
}

/** 进程信号 seam（挖掘 41 轮件 III——ctrl+z SIGTSTP 真挂起可测注入面） */
export interface ProcessSignalsSeam {
  /** 平台名（win32 守卫判据——SIGTSTP 非 Windows 语义，键消费不生效） */
  readonly platform: string;
  /** 本进程 pid（自发 SIGTSTP——self-pid 不轰进程组，exec 工具子进程续跑） */
  readonly pid: number;
  /** 发信号（自发合法——ISIG 只辖内核代产生；tmux 内 SIGTSTP 由 tmux 转发 leaf 同形） */
  kill(pid: number, signal: string): void;
  /** 订阅信号（返退订——SIGCONT 单次消费纪律的收柄面） */
  on(signal: string, cb: () => void): () => void;
}

/**
 * 进程信号 seam 缺省真身（真 process 最小面封装——41 轮件 III）：测试注入
 * MemorySignals 收账（MemoryTerminalIO 测试面零真进程纪律——externalEditor
 * seam 同例）。
 */
function makeProcessSignals(): ProcessSignalsSeam {
  return {
    platform: process.platform,
    pid: process.pid,
    kill: (pid, signal) => process.kill(pid, signal as NodeJS.Signals),
    on: (signal, cb) => {
      process.on(signal, cb);
      return () => process.removeListener(signal, cb);
    },
  };
}

/** 权限档位循环方向（R156 ③——1 前进 global.mode-cycle / -1 反向 global.mode-cycle-back） */
export type ModeCycleDirection = 1 | -1;

/** 后端构造选项 */
export interface TuiBackendOptions {
  /** 当前交互会话位（提交/打断柄的 sessionId 机器位——装配焦点联动可改） */
  readonly sessionId?: string;
  /**
   * 装配向接线柄（07 §4.3 两柄）：提交（非命令形文本——驱动 conversation）。
   * 第三参候跑标记（挂账解挂批 2026-09-15——R25 ① 起缺省键形 = Tab 入队判据命中 / 用户自绑 queue-followup 键）：随
   * SubmitOptions.queueFollowUp 同义透传（busy 期排队候 run 终态种子新 run）。
   * 第四参剪贴板图（TUI 剪贴板图片直贴批——ctrl+v 直贴/路径变体面两路共出）：
   * 受理链铸形的 image-ref 引用块族（image-only 合法——空文本不铸空块）；
   * 缺席/空数组 = 纯文本旧形零漂移。
   */
  readonly onSubmit?: (
    sessionId: string,
    text: string,
    opts?: EditorSubmitOptions,
    images?: readonly ImageRefContent[],
  ) => void;
  /**
   * 装配向接线柄：提交前预检三检（R60——07 §4.1 L253 批注）：在编辑器清稿与
   * 入史之前调用——返回非空拒因即阻断提交（草稿与暂存图原地保留、不入史、
   * notify error 指路）；返 null 放行。三检（模型不在目录 / 凭证未就绪 / 模型
   * 不支持图）归宿主装配位单源实现；缺席 = 无预检。应答车与命令形跳过预检。
   */
  readonly preflightSubmit?: (sessionId: string, text: string, images: readonly ImageRefContent[]) => string | null;
  /** 装配向接线柄：打断当前 run（ctrl+c / Esc——run 打断经装配侧折入 ask 链收口） */
  readonly onInterrupt?: (sessionId: string) => void;
  /**
   * 装配向接线柄：模型循环（挂账解挂批 2026-09-15——层③.5 应用动作路；3a 终裁
   * 30 ① 起无缺省键，用户 keybindings 自绑后可达）。缺席 = 键不劫持不炸（透传
   * 编辑器——无绑定归终局丢弃）。
   */
  readonly onModelCycle?: () => void;
  /**
   * 装配向接线柄：档位模式循环（2026-10-05 ZCode TUI 对标批——shift+tab 层③.5
   * 应用动作路；R156 ③ 增 direction 参：1 = 前进〔global.mode-cycle〕、-1 = 反向
   * 〔global.mode-cycle-back，缺省不绑〕——进 danger 档确认门对两向同门）。语义 =
   * 沙箱档位模式循环（数据源与 footer 行1 模式词同源单源——装配闭包现取 fold 现值）；
   * 缺席 = 键不劫持不炸（透传编辑器——无绑定归终局丢弃）。
   */
  readonly onModeCycle?: (direction: ModeCycleDirection) => void;
  /**
   * 装配向接线柄：推理力度步进（R156 ①——2026-12-03 TUI 对标 Codex 批 3a，07
   * §4.1 L253；codex chatwidget/reasoning_shortcuts.rs:33-41）：direction = -1 降 /
   * +1 升；动作体（THINKING_LEVELS 序步进、到边界 info 回执、会话内级别不写盘）
   * 归装配闭包——复用 /thinking 选择器同一 selectThinking 数据路。门 = 无弹层 /
   * 无浮层 / 无 input-ask（册 when 单源）；缺席 = 键不劫持不炸。
   */
  readonly onReasoningEffortStep?: (direction: -1 | 1) => void;
  /**
   * 装配向接线柄：`?` 速查底行的自定义命令名（R158——07 篇 L245 3d 规范先行，设计稿
   * B9；对偶 codex 速查底行 `/keymap customize`）。返回不带斜杠的**已注册**命令名
   * （如 `'keymap'`）；返回 null / 空串 / 柄缺席 = 不出底行（命令未注册时不指路——
   * `/keymap` 本体归 R153，落地后由装配位供给）。每次打开速查现取。
   * `?` 单键本体（V-3 注⑦④ 教学键；R161 ③ 真绑定可配）自 R158 起在本件内翻转
   * 速查覆盖层，不再经装配柄；全量命令册 = `/help` 副屏与 leader 分支 h（装配柄）。
   */
  readonly shortcutsFooterCommand?: () => string | null;
  /**
   * 装配向接线柄：leader 前缀键分支（B4——2026-10-05 ZCode TUI 对标批：leader
   * 前缀键〔缺省 ctrl+x——R09 ② 可配〕待续窗内 b/m/h 命令分支分发）。分支语义 =
   * 装配位命令 dispatch 单源（jobs/model 查 localCommands 表、help 与 `?` 教学键
   * 同一开屏本体——backend 不自持面板路由）；缺席 = leader 族不激活（ctrl+x 透传
   * 编辑器——无绑定归终局丢弃，不劫键不炸）。Wave 8 R09 ①：t/o 两分支与 c 的
   * 复制走本件应用动作分发表不经本柄（thinking / tools 开关与 /copy 派发）。
   */
  readonly onLeaderBranch?: (branch: LeaderBranch) => void;
  /** 装配向接线柄：退出（ctrl+d 空框） */
  readonly onQuit?: () => void;
  /**
   * 运行中任务退出确认计数柄（Wave 3b R91 ①——07 §4.1 L252）：接收聚焦会话 id，
   * 返回「非聚焦会话在飞 run 数（含重试退避窗）+ 后台 running / stopping Job 数」。
   * - 注入缺席 = 零确认直退（旧装配 / 存量测试零行为变化）；
   * - 返回 ≤ 0 = 零确认直退；
   * - 返回 ≥ 1 = 弹两值 `ConfirmPanel`「退出并停止 N 个运行中任务？」（「留下」排前 /
   *   「停止任务并退出」），确认后才走关闭期反馈与 `onQuit`。
   */
  readonly countRunningTasks?: (focusedSessionId: string) => number;
  /**
   * 命令柄（'/' 起手文本——03 §2.2 dispatch）。真装配下命中即 true；返 false
   * = 未命中（03 §2.2 R06 批注：TUI 通道未注册词**不再兜底送模型**——提交
   * 前门经 lookupCommand 同步查册先行拦截，本柄的 false 兜底腿只在
   * lookupCommand 注入缺席时可达——注入缺席律）。
   */
  readonly dispatchCommand?: (input: string) => Promise<boolean>;
  /**
   * 通道命令同步查册位（2026-12-02 TUI 对标 Codex 批——R06 未识别命令判定与
   * R27 任务门判据的数据源；装配位接 channels.getCommand：主名或别名可中）。
   * 缺席 = R06 门缺席（未注册词仍落 onSubmit 兜底——旧形零扰动）；在场时
   * 提交前门按「行首 / 起手即命令尝试」判：未注册即时提示并保留草稿，受控
   * 命令（availableDuringTask false）在聚焦会话 run 在飞时报错并保留草稿。
   */
  readonly lookupCommand?: (name: string) => CommandSpec | undefined;
  /**
   * TUI 本地命令族（07 §4.1 命令面增补批——副屏/瞬时交互族本地拦截，/exit
   * 批先例扩编）：词干恰零参命中即 run() 终局消费；带参形 = 用法 fail-loud
   * 提示后终局（不执行也不兜底进模型消息）；未命中落通道命令柄。不进通道
   * 核命令表（webui 零污染——六词在非 TUI 面未注册，落驱动侧普通消息路）；
   * 一切边外面经装配根注入到达（run 闭包现取数据开副屏）。三新位
   * （aliases / hidden / availableDuringTask——R27 批注「TUI 本地拦截族同位」）
   * 见 TuiLocalCommand。
   */
  readonly localCommands?: readonly TuiLocalCommand[];
  /** 补全三源注入（命令名源注入查询函数接 CommandRegistry.list()；@ 文件段源归装配批） */
  readonly autocomplete?: AutocompleteSources;
  /** todo 面板数据源（件 4——装配接 deps 同名面；注入缺席 = 面板缺席零变化） */
  readonly todoFor?: (sessionId: string) => readonly TodoItem[] | null | undefined;
  /**
   * 后台任务面板数据源（界面美化役批6——UX 批6 A 件）：running 闭包供固定
   * 区段快照（帧首拉取 + job_settled 推送锚）、list 闭包供 /jobs 副屏全量
   * 清单（运行中 + 近期终态）。注入缺席 = 面板缺席零变化（既有装配/测试零
   * 扰动）；backend 零 subagent/scheduler/goal 触感——数据面全经装配注入
   * （Job 注册表投影，28 席 DAG 零新边）。
   */
  readonly jobs?: {
    readonly running: () => readonly JobEntry[];
    readonly list: () => readonly JobEntry[];
  };
  /**
   * 排队常驻面板数据源（2026-10-05 ZCode TUI 对标批 + R58 两组形：steer 组 /
   * 候跑组；`queueGroupedFor` 缺席时生效）：聚焦会话在队件预览快照 pull 闭包
   * （真源 = driver 只读队列观察——数据面全经装配注入，backend 零 conversation
   * 触感）；帧首拉取（jobs 同路——run 边界与提交帧锚自然收敛即时刷新）。分组对象 =
   * R58 两组形（生产装配真身）；裸字符串数组 = 旧单组逐条清单形（兼容既有注入面）。
   * 注入缺席 = 段缺席零变化；null / undefined / 空同义 = 面板退场（队列清空即退场
   * 条款的供数形）。
   */
  readonly queueFor?: (sessionId: string) => readonly string[] | QueuePreviewGroups | null | undefined;
  /**
   * 分组排队数据源别名位（R58——两组形专用注入键；在场时优先于 queueFor）。
   */
  readonly queueGroupedFor?: (sessionId: string) => QueuePreviewGroups | null | undefined;
  /**
   * 装配向接线柄：中断即重提 steer（R58——Esc ∧ 队含 steer 件 ∧ 栈空 ∧ 非 vim
   * insert 态）：打断当前 run 并把在队 steer 件合批立即重提。同步返回 true = 重提
   * 已发起（转录落 info 行由 backend 承担）；返回 false 回落普通中断。缺席 = Esc
   * 一律走 onInterrupt 普通中断。
   */
  readonly onInterruptAndResubmit?: (sessionId: string) => boolean;
  /**
   * 弹回排队末条数据源（挖掘 47 轮件 A——07 §4.1 装配向接线收回半环）：
   * 聚焦会话弹回末条可弹件全文投影（真源 = driver popWaitingLast——纯
   * 文本 user 件尾出，操控件/图片件跳过）；数据面全经装配注入，backend
   * 零 conversation 触感。注入缺席 = 功能关（alt+↑ 落编辑器终局零扰动）。
   */
  readonly queuePopLast?: (sessionId: string) => string | null;
  /**
   * shell 直达执行柄（挖掘 47 轮件 B——07 §4.1 shell 直达条款）：`!` 起头
   * 提交的路由去向（剥 `!` 后的命令串）；执行与回执归 host 装配
   * （direct-shell 机制件——spawn/notify/cwd 全宿主域）。注入缺席 = 诚实拒
   * （「当前界面不支持」warn——不兜底进模型消息）。判态路由在 backend、
   * 执行面零 backend 触感（mechanism-policy 分离）。
   */
  readonly runDirectShell?: (command: string) => void;
  /**
   * 审批决策折面数据源（挖掘 31 轮 [1]——回看/投影重建路决策行）：聚焦会话
   * durable 审批对 fold 投影（载体 = backend 闭包注入——UiBackend 公开面
   * openHistory 签名零改）；呈现谓词滤除（isUserApprovalDecision）在装配
   * 注入位单源执行，backend 收到的已是呈现子集。注入缺席 = 重建路零决策
   * 行（直播腿总线追加不受影响）零变化。
   */
  readonly approvalDecisionsOf?: (sessionId: string) => readonly ApprovalDecisionLineInput[];
  /**
   * todo 快照读面（挖掘 35 轮 B8——todo/write 转录轨迹数据源）：[{seq,
   * items}] 升序全序列（collectTodoSnapshots 产物映射——收集位不做闸，闸
   * 单源在 transcript 消费位）；直播腿 tool_execution_end 拉取迭代过闸
   * （全序列幂等）+ 重建腿 onRepaint/openHistory 随投影传参两路共用。注入
   * 缺席 = 快照块零变化（兼容锁——旧装配/测试零扰动）。
   */
  readonly todoSnapshotsOf?: (sessionId: string) => readonly TodoSnapshotLineInput[];
  /**
   * 模型切线读面（挖掘 52 轮件 B——回看/投影重建路切线块数据源）：[{seq,
   * model}] 升序全序列（collectModelChanges 产物——坏形防御跳过已在收集位，
   * backend 收到干净子集）；重建腿 onRepaint/openHistory 随投影传参两路共用。
   * 注入缺席 = 切线块零变化（兼容锁——旧装配/测试零扰动；直播腿总线追加
   * 不受影响）。
   */
  readonly modelChangesOf?: (sessionId: string) => readonly ModelChangeLineInput[];
  /**
   * 宿主通知读面（挖掘 53 轮件 C——回看/投影重建路通知块数据源）：[{seq,
   * level, text}] 升序全序列（collectSessionNotices 产物——坏形防御跳过已在
   * 收集位，backend 收到干净子集）；重建腿 onRepaint/openHistory 随投影传参
   * 两路共用。注入缺席 = 通知块零变化（兼容锁——旧装配/测试零扰动；直播腿
   * 经 appendNoticeLine 直灌不受影响）。
   */
  readonly noticesOf?: (sessionId: string) => readonly NoticeLineInput[];
  /**
   * 评审 findings 读面（35 池件 9——回看/投影重建路评审卡数据源）：[{seq,
   * findings}] 升序全序列（collectSessionReviews 产物——坏形两级防御跳过已在
   * 收集位，backend 收到干净子集）；重建腿 onRepaint/openHistory 随投影传参
   * 两路共用。注入缺席 = 评审卡零变化（兼容锁——旧装配/测试零扰动；直播腿
   * 经 appendReviewLine 直灌不受影响）。
   */
  readonly reviewsOf?: (sessionId: string) => readonly ReviewLineInput[];
  /**
   * 会话来源读面（R36 受控子代理会话只读——2026-12-02 TUI 对标 Codex 批 07
   * §4.1 L340 批注）：聚焦会话 origin 的活体面查询（装配位真身 = manager.originOf
   * ——已开会话按登记值、未开 / 已 retire 诚实 undefined）。消费位 = 提交前门
   * （blockUnroutableCommand 顶部——R06 之前的模式级闸）：origin === 'delegation'
   * 且该子代理任务仍在运行（focusedTaskRunning 同口径）→ 提交类动作报「此子代理
   * 由父会话控制，直接输入已禁用」error 行、草稿保留；ctrl+c 打断 / 查看 / 切出
   * 不拦。注入缺席 = 门缺席（旧装配零扰动——不虚拦）。
   */
  readonly sessionOriginOf?: (sessionId: string) => SessionOrigin | undefined;
  /**
   * 外部编辑器执行器（挖掘 31 轮 [9]——ctrl+g 挂起交出形，codex
   * external_editor 对标）：seed = 当前草稿全文，返结局三态（edited /
   * missing-editor / failed）由 backend 分诊（edited 走 editor.setText 整替、
   * 余两态就地 notify 呈报）。缺席 = 生产缺省闭包
   * runExternalEditor(seed, process.env)（**调时取 env 现值**非 import 时
   * 绑定）；测试装配注入受控桩（MemoryTerminalIO 测试面零真进程纪律）。
   */
  readonly externalEditor?: (seed: string) => Promise<ExternalEditorOutcome>;
  /**
   * tmux 子进程执行器（挖掘 38 轮件 A——OSC 52 tmux 三层分诊）：args +
   * 可选 stdin 文本 → { status, stdout }。缺省真身封装 spawnSync（stdout
   * **trim 归一在封装内**——spawnSync 输出带尾随换行，分诊比较裸值
   * 'on'/'external'/'off'；**5s 帽 + SIGKILL**——59 轮件 D-2，死 socket
   * 悬挂不冻结整屏）；测试装配注入受控桩（MemoryTerminalIO 零真
   * 进程纪律——externalEditor seam 同例）。
   */
  readonly tmuxSpawn?: (args: readonly string[], input?: string) => { status: number; stdout: string };
  /**
   * git 只读查询注入（挖掘 39 轮件 II——⎇ 槽 +N/−M 异步统计腿）：args +
   * cwd → { status, stdout } | null（null = git 不在场/超时）。**缺席 = 统计
   * 腿整体缺席**——⎇ 槽维持支名@短哈希现状零行为变（测试基线零真进程纪
   * 律；生产装配显式传 createDefaultGitQuery() 真身——GIT_OPTIONAL_LOCKS=0
   * 只读档 + 10s 超时 kill + stdout trim 归一在封装内）。
   */
  readonly gitQuery?: GitQuery;
  /**
   * 进程信号 seam（挖掘 41 轮件 III——ctrl+z SIGTSTP 真挂起）：platform /
   * pid / kill / on 最小面，缺省真 process 封装（makeProcessSignals 工厂）；
   * 测试注入受控桩收账（MemoryTerminalIO 测试面零真进程纪律——externalEditor
   * seam 同例）。
   */
  readonly processSignals?: ProcessSignalsSeam;
  /**
   * 本地原生剪贴板执行器（挖掘 40 轮件 A——copyToClipboard 第⓪层原生腿）：
   * 平台矩阵计划 + 文本 → 'ok' | 'failed'。**缺席 = 原生腿整体缺席**——
   * 分诊直落三层终端介导原序零行为变（测试基线零真进程纪律；生产装配
   * 显式传 createDefaultNativeClipboardSpawn() 真身——wl-copy detach 形
   * 与确认形分派在封装内）。
   */
  readonly nativeClipboardSpawn?: NativeClipboardSpawn;
  /**
   * 剪贴板图片读器 seam（TUI 剪贴板图片直贴批——ctrl+v 直贴读链）：
   * () → base64 载荷或 null（null = 无图/无命令/读失败/超时四静默形合流——
   * 调用方零弹错零入稿）。**缺席 = ctrl+v 键不劫持零行为变**（测试基线零真
   * 子进程纪律；生产装配显式传 createClipboardImageReader() 真身——平台矩阵
   * 计划 + spawn 2s 超时帽 + 临时 PNG 用后即删，nativeClipboardSpawn 同形）。
   */
  readonly clipboardImageReader?: ClipboardImageReader;
  /**
   * 读链平台支持回执缝（56 轮件 1a——win32 空集显式化）：() → 回执词或
   * null（null = 走读链四静默形域）。缺省闭包 = clipboardImageReadUnsupported-
   * Reason(process.env, process.platform) **调时读现值**（planNativeClipboard
   * 同律）；非 null 时 ctrl+v 在 spawn 前即 notify info 呈报（「此平台暂不
   * 支持读剪贴板图」——07 §4.1 R5 读链面 56 轮件 1a 翻档补注）。测试注入
   * 受控桩（平台矩阵外环境可驱动 notify 路锁——processSignals.platform 同理）。
   */
  readonly clipboardImageUnsupportedReason?: () => string | null;
  /**
   * 图片受理缝（TUI 剪贴板图片直贴批——ctrl+v 直贴与路径变体面共消费）：
   * 载荷清单 → image-ref 引用块族。真身 = host 装配闭包 admitPasteImages
   * （受理链单源：能力门→数量帽→base64→字节帽→魔数→MIME→尺寸→内容寻址
   * 落盘——webui-bridge submitPrompt 同构）；**拒形上抛**（AttachmentIntake
   * RejectionError 用户面中文文案）由 backend 分诊：ctrl+v 路就地 notify 呈报
   * （显式图片意图）、路径变体面静默回退原文本粘贴。channels 不 import host
   * （28 席 DAG）——载荷/引用块均结构类型桥接。**缺席 = 两路整体关**。
   */
  readonly imageIntake?: (images: readonly ClipboardImagePayload[]) => readonly ImageRefContent[];
  /**
   * 聚焦会话工作区根取值器（R52——2026-12-03 TUI 对标 Codex 批 3a）：`@a.png`
   * 选中可读图片时 replacement 去 `@`／引号后按聚焦工作区根解析为绝对路径读图入暂存。
   * 缺席 = 相对路径图片不直贴（回退文本代换）；绝对路径与 `~/` 形不依赖本根。
   */
  readonly workspaceRoot?: () => string | undefined;
  /**
   * `$name` 技能提及提交前解析钩（R49——host 注入：把 `$name` 解析为技能具名块）。
   * 入参 = 提交净稿；返回 null = 无需解析（无 `$` / 无命中）；缺席 = 不解析原样送模型。
   */
  readonly resolveSkillMentions?: (text: string) => SkillMentionResolution | null;
  /**
   * 持久化史透传（B1——07 §4.1 呈现面件 2 定形注⑦种写双路）：seed = 启动
   * 种子（host 装配根构造期一次 recentTexts〔启动锚根〕满灌——编辑器内存
   * 史跨进程存活位）；onRecord = 写路镜像（编辑器真入册位触发、装配闭包
   * 直写库——ask 应答/退出词/本地命令三叉不达 onSubmit，镜像取编辑器级保
   * 普通形两集恒等；**sensitive 形双跳**（挖掘 37 轮件 3——07 §4.1 两集分
   * 立律）：内存册+持久镜像均不入（编辑器跳 addToHistory、onRecord 携
   * sensitive 位由装配回调自判跳写——第二参）。写失败 best-effort 归闭
   * 包）。缺席 = 纯内存旧形零扰动；数据面全经装配注入（backend/persist
   * 零触感——28 席 DAG 零新边）。
   */
  readonly history?: {
    readonly seed: readonly string[];
    readonly onRecord: (text: string, opts?: { sensitive?: boolean }) => void;
    /**
     * 载密 argv 提交判别（61 轮件 C——argv 载密命令输入史双闭锁）：谓词真 =
     * 该条提交编辑器双跳全跳（内存册 addToHistory + onRecord 镜像均不触发）
     * ——较 sensitive 携位形更严（sensitive 明文达 onRecord 由回调自判跳写，
     * 本类回调零到达）。判别真源由宿主装配注入（/credentials add 形——host
     * import 命令模块，channels 不 import plugins 零新 DAG 边）；缺席 = 无
     * 载密判别面旧行为。
     */
    readonly secretSubmission?: (text: string) => boolean;
  };
  /** 调度注入（启用渲染合并 + fps 帽 + tick 自驱——缺省同步直出测试语义） */
  readonly schedule?: (fn: () => void, ms: number) => unknown;
  /** 取消调度注入（与 schedule 配对——stop 时收在飞帧/tick/ESC 窗） */
  readonly cancelSchedule?: (handle: unknown) => void;
  /** 时钟注入（缺省 Date.now——fps 帽锚） */
  readonly now?: () => number;
  /** lone-ESC 判定窗（ms；缺省 30） */
  readonly escapeWindowMs?: number;
  /**
   * N4 崩溃诊断注入位（R75，07 篇 L210 / L247 / L349）：透传给 `ScreenDriver`
   * 两档硬退复原钩尾，在 `LEAVE_MAIN → ED 0` 之后写出折叠形一行诊断；
   * 无在身崩溃返 `null` 零写出、进程退出码不变。
   */
  readonly exitDiagnostic?: () => string | null;
  /** 崩溃诊断写出口（测试可注入——缺省 `fs.writeSync(2, line + '\n')`） */
  readonly writeDiagnostic?: (line: string) => void;
  /** 帧率帽 fps（缺省 60——与 Engine DEFAULT_FPS_CAP 对齐） */
  readonly fpsCap?: number;
  /**
   * 屏幕驱动工厂（B6——tui-screen 设计稿 §2.1 / §2.7）：缺席 = `InlineDriver`（缺省装配零回归的
   * 构造保证）；owned 装配（`fullscreenTranscript` 消解为 owned——宿主 `transcriptMode` 注入）
   * 传 `(io, options) => new OwnedDriver(io, options)`。编排层把接线回调面（`onEvent` →
   * `routeEvent`、`onOsc` / `onFocus` 透传、生命周期联动钩、N4 诊断位、视图栈）注入工厂——
   * 两驱动同一接线面、单一注入位（驱动私有能力经 `ScreenDriver` 可选成员表达）。
   */
  readonly driver?: ScreenDriverFactory;
  /**
   * 屏幕模型选型（B6——宿主装配位按 `transcriptMode` 消解结果注入；缺省 inline）：`'owned'` =
   * 编排层以 owned 驱动工厂装配（`OwnedDriver`——件内直连，host 不见驱动件）；与 `driver`
   * 工厂并存时工厂优先。
   */
  readonly screenModel?: 'inline' | 'owned';
  /**
   * 聚焦会话切换柄（R148(a)——07 §4.3 L415：审批面板带 origin 时按 `o` 键跳往来源线程，
   * 装配位接 `channels.focus(sessionId)`——与 /sessions 切焦同路、切焦不打断 run；缺席 = no-op）。
   */
  readonly onFocusSession?: (sessionId: string) => void;
  /**
   * 会话标题只读查源（R148(a)——直调后端跨会话 askApproval 时若 `opts.sourceLabel` 缺席，
   * 按此补派来源会话标题，缺席回落 8 位短 id）。
   */
  readonly sessionTitleOf?: (sessionId: string) => string | undefined;
  /** 编辑器最大可视行（装配按终端高 30% 注入；缺省 8） */
  readonly maxVisibleLines?: number;
  /** 宿主版本（件 7——title 基线 `berry-agent <版本>`；缺席或空串 = 无版本缀裸名。真值归批 12 host 装配传 HostFace.version） */
  readonly version?: string;
  /**
   * 主题档（批 10g——07 R2 扩 /themes 批）：dark / light / auto 三内置 +
   * 自定义主题名。auto = start 时 OSC 11 背景查询裁定（无应答自然维持缺省
   * dark 即超时语义）；显式内置档短路零探测；自定义名探测照开（键级回退
   * 基板明暗走探测——探测与文件选择正交）。缺省 dark（注入缺席的确定性
   * 测试基线——与批 10g 前 accent 字节同源）。
   */
  readonly theme?: ThemeSetting;
  /**
   * 动效门（挖掘 35 轮 B2+B4——07 §4.1 呈现面动效门控）：缺省 true；false =
   * 禁用形（转轮退 • dim 静态符 + 忙态 tick 定时器不摆——态变/供数变才触
   * 重绘）。真源 = settings.json `animations` 键 + env
   * `BERRY_AGENT_TUI_ANIMATIONS=0|1` 逐次覆盖（env 胜——tui-entry 装配铸
   * 单值注入本键）。
   */
  readonly animations?: boolean;
  /**
   * 任务状态行活动指示样式（R21——2026-12-02 TUI 对标 Codex 批 07 篇 L271）：
   * 缺省 bullet（活动指示形：truecolor 微光 • / 非真彩 600ms •◦ 交替 / 动效关
   * dim •）；braille = 保留的可选转轮（十帧 accent——帧序 loading-glyph 单源）。
   * 真源 = settings.json `activityIndicator` 键（host settings-store 读侧值域校验
   * ——tui-entry 装配铸单值注入本键）。
   */
  readonly activityIndicator?: ActivityIndicatorStyle;
  /**
   * `/sessions` 切换器初始视图密度（R174——04 篇 L354 / 07 篇 L220）：真源 =
   * settings.json `sessionPickerView` 键（缺省 'normal'；'dense' 紧凑单行）。
   */
  readonly sessionPickerView?: UiSessionPickerDensity;
  /**
   * `/sessions` 切换器视图密度持久化回调（R174——ctrl+o 切换时写盘 settings.json）：
   * 返 true 写盘成功 / false 或 reject 写盘失败（切换器在搜索行位呈内联错误行
   * 「无法切换视图」，不炸会话）。缺席 = 纯会话内切换不写盘。
   */
  readonly onSessionPickerViewChange?: (view: UiSessionPickerDensity) => boolean | Promise<boolean>;
  /**
   * 收尾行完成时刻段时制（R29/spec-95「时制随系统钟设置」）：缺席 = contracts
   * detectHourCycle() 系统探测（env LC_ALL/LC_TIME/LANG → Intl hourCycle；未知回
   * 退 24 小时制）——装配缺席注入律；测试面注入钉死与运行环境 locale 解耦。
   */
  readonly hourCycle?: ClockHourCycle;
  /**
   * 桌面通知门（挖掘 36 轮 notify-osc9——07 §4.1 件 7 第三写点）：缺席或
   * 'off' = 通道整体关闭（零通知字节零合并账——缺席注入律，旧测试/旧装配
   * 零扰动）；生产 tui-entry 恒传（对位——BERRY_AGENT_TUI_NOTIFY 解析值）。
   * 'auto' = 载波探测（detectNotifyCarrier——TMUX 在场先走二级探针〔R13〕无
   * 命中才 bel / TERM_PROGRAM 五家 osc9）；'osc9' / 'bel' 明示直用（明示 osc9
   * 且 TMUX 在场 → DCS 包裹透传）。**探测在发送时读环境**（R13——不缓存启动期
   * 快照，notifyEnv 引用每次发送现读）。
   */
  readonly desktopNotify?: 'auto' | 'osc9' | 'bel' | 'off';
  /**
   * 载波探测环境投影（探针册键集单源 = NotifyEnv——colorEnv 同例的注入面）。
   * 装配层传**环境引用非启动期快照**（tui-entry 直传 env 对象）：解析器形每次
   * 发送现读（R13）——运行中环境变化按发送时的值。
   */
  readonly notifyEnv?: NotifyEnv;
  /**
   * 触发档白名单（挖掘 37 轮 settings-notify-key——settings 第七键装配注入）：
   * 缺席 = 四档全集（缺席注入律，现行为零变化）；空数组 = 合法显式全静默。
   * 与载波门 desktopNotify 两维分立：载波定「经哪条道发」、本键定「哪些事
   * 值得发」，载波关先于档位短路。档位-事件映射：turn-failed 档辖
   * retry_wait_end 非 resumed 全 outcome 形（含 aborted——揭示延后律下的真
   * 失败终态）；turn-aborted 档仅辖 agent_end status=aborted（同为「中止」
   * 词跨两档）。档位判断单点收口 enqueueNotice（四处入账点前置传档位）。
   */
  readonly notifyTriggers?: readonly NotifyTrigger[];
  /**
   * 通知时机条件（R73——settings `notifyCondition` 键装配注入）：缺省 unfocused
   * = 仅失焦时发（既有聚焦弃律）；always = 聚焦也发。与载波门 / 档白名单三维分立。
   */
  readonly notifyCondition?: NotifyCondition;
  /**
   * 「该会话仍有后继工作」附加探针（R73 空闲才响铃——goal 相位 running 等非 run
   * 在飞形的供数位，R207 goal 相位供数落码后由装配注入）：返 true = 该会话不空闲
   * → 轮完成通知弃发不补发；缺席 = 只看在飞净计数（run 外后继工作零感知）。
   */
  readonly noticeBusyProbe?: (sessionId: string) => boolean;
  /**
   * 自定义主题覆盖表（/themes 批）：theme 值为自定义名时装配位载入注入
   * （loadCustomThemeColors 产物；坏文件装配位 warn 后回退内置档——本键缺席
   * 即内置形）。在场景 = 键级回退基板 OSC 重合成（handleOscReply）+ 探测
   * 编舞照开（「键级回退探测恒在」）。
   */
  readonly customThemeOverlay?: PartialSemanticPalette;
  /** 色域探测 env 投影（COLORTERM/TERM——批 10g 三档降采判据；缺省 {} = 16 色档） */
  readonly colorEnv?: ColorEnv;
  /**
   * 键位用户覆盖（R5 批 10k——settings.json `keybindings` 键透传）：形 = 动作
   * id → 键串或键串数组（Wave 8 R152 ① 值形放宽——`[]` 显式解绑、数组首键主
   * 提示、和弦串 'ctrl+x t' 合法）；五形拒载经 Keymap fail-loud（unknown-action /
   * not-overridable / malformed-binding / printable-reserved / conflict——拒载弃
   * 该条回退缺省键集），rejections 经 keybindingRejections 观测面呈报（装配位
   * notify warn 点名——R160 三段式）。改键即时生效面 = rebindKeybindings。
   */
  readonly keybindings?: KeybindingOverrides;
  /**
   * footer 底栏三行栈供数（V-4 注⑪ 笔3——行1 仪表栈 + 行2 环境栈；今日段
   * 退役迁 /status 副屏〔注⑪⑤〕）：低频值（档位 fold/git 读盘/cwd 查库）
   * 经闭包由本件低频锚缓存（rebuildFooter/refreshFooterGit），活值（累计/
   * 速度/上下文）经供数器渲染期 pull（流中随 tick/触帧直取现值——承
   * TaskStatusProviders 先例）。注入缺席 = 无 footer（状态行旧形零扰动——
   * 确定性测试基线）。
   */
  readonly footer?: {
    /**
     * 档位段 pull 闭包（批B→V-4 注⑪② 翻档三行栈）：mode = 模式词（MODE_
     * SHORT 装配侧换词——计划/Auto/YOLO，行1 首槽坍缩梯恒保位）；thinking/
     * sandbox = 短词/原词两表示（行1 思考槽 / 行2 沙箱原词槽）；子段 null =
     * 独立缩位（诚实缺席）；闭包抛错 fail-open 整段缩位（呈现面不反噬渲染
     * 路）。刷新锚拉取（构造期/切焦/resize/agent_end/档位切换点）。
     * sandboxDanger：沙箱 danger 档标记——行1 模式槽 error 警示色判据。
     */
    readonly tiers?: () => {
      mode: string | null;
      thinking: string | null;
      sandbox: string | null;
      sandboxDanger?: boolean;
    };
    /**
     * 会话累计段 pull 闭包（注⑪②——行1 `累计 N`）：数据面 = 会话全 run
     * token 耗（sessionSpentOf 聚合读面——⑥a）；渲染期活拉；零耗不显段
     * （冷启动零噪声）。
     */
    readonly sessionSpent?: () => number;
    /**
     * 模型初始全形（注⑪②——行1 模型槽）：行1 呈短名 = id 尾段（全形归
     * /status 副屏）；运行期换模经 setFooterModel 活写（ctrl+p 联动回迁）。
     */
    readonly modelLabel?: string;
    /**
     * 目录槽 pull 闭包（注⑪③——行2 首槽）：返回短名（canonicalWorkspaceRoot
     * 尾段）；切焦 cwd 漂移随 onRepaint 低频锚重拉缓存。
     */
    readonly cwdLabel?: () => string;
    /**
     * git 根 pull 闭包（注⑪③——行2 ⎇ 槽）：readGitHead 零子进程直读
     * refs（支名@短哈希）；git IO 只进构造期/onRepaint/会话复起 resumeMain
     * 低频锚三枚（07 注⑪③ 追注定形——复起重画路不触发 onRepaint；不进
     * setStatus 高频锚），结果缓存渲染期纯读。
     */
    readonly gitRoot?: () => string;
  };
  /**
   * goal 持续态数据源（件 G——挖掘 45 轮）：注入缺席 = 段缺席零变化（footer
   * 态词与 JobPanel goal 段两消费面同判此位）；在场时帧首拉取持续态行集
   * （供数器恒返数组，null/undefined 归一空）。
   */
  readonly goalStatus?: () => readonly GoalPanelRow[] | null | undefined;
  /**
   * 流式帧字节帽（批 10h R1 perf 护栏）：缺省 STREAM_FRAME_BYTE_CAP 定值
   * 256KB（只拦病理性整档重排——常态帧为视口量级）。注入面 = 测试语义
   * （生产帽量级下「超帽降档纯文本」触发路径结构性不可测——小帽注入使
   * 降档路可证；缺省行为不变）。
   */
  readonly streamFrameByteCap?: number;
  /**
   * 瞬时行保全账帽（挖掘 26 轮 [10]）：缺省 LANDED_TRANSIENT_CAP 定值
   * （同族帽量级）。注入面 = 测试语义（生产帽量级下裁旧腿结构性不可测——
   * 小帽注入使 FIFO 裁旧可证；缺省行为不变）。
   */
  readonly landedTransientCap?: number;
  /**
   * 会话头卡数据（07 §4.3 R-7 / R29/spec-1——07 §4.1 2026-10-10 durable 首块 →
   * 2026-12-02 去框平面形）：注入在场 = transcript 构造即带 durable 头卡块
   * （值一次定格——version/model/directory 会话装配快照；空串 = 对应行诚实
   * 缺席；directory 为呈现形〔$HOME 下 ~ 相对化归装配位〕；permissionWord =
   * danger 档权限提示值词——建卡时档位定格、切档不回改，缺席 = 无权限行）。
   * 注入缺席 = 无头卡旧形（footer 门控同律：既有测试基线零扰动，生产
   * tui-entry 恒传）。
   */
  readonly sessionHeader?: {
    readonly version: string;
    readonly model: string;
    readonly directory: string;
    readonly permissionWord?: string;
  };
  /**
   * 头卡血缘行动态取值位（R187 ②——07 L194「分叉自 <父题/短id> · 截止 seq N」）：
   * 按聚焦会话 id 现读（装配位闭包——切焦即变值）；返 undefined = 聚焦会话非
   * 分叉会话、无血缘行。注入缺席 = 头卡零血缘行（旧装配零行为变）。消费位 =
   * LiveTranscript lineageOf（每次重铸头卡取值——头卡四值定格、本行随焦）。
   */
  readonly sessionLineageOf?: (sessionId: string) => SessionLineageData | undefined;
}

/**
 * 回溯编辑回执编排柄（挖掘 36 轮件 8 回溯 fork 批——session-rewind-fork）：
 * 把通道核 wrapper 的异步回执链接到 backend 动作面（独立导出函数——单测可
 * 锚接缝，不依赖 TuiBackend 实例）。回执路由：
 * - **forked + 空稿** → seed 原文（setText 整替 + syncEmptyGuide 对账一体——
 *   外编回填先例同律）+ 成功 notify（含新会话短 id——fork 血缘呈现位）；
 * - **forked + 草稿非空** → 不覆盖（破坏性保守面——warn 指路保留草稿）；
 * - **failed**（vetoed/error 合并终态）→ 零动作（notify 已由通道核 wrapper
 *   发出——呈现层不重复报）。
 * 不自动提交（提交路归用户 enter——条款②）；图附件不回填（锚 text 纯文本
 * 直拼，诚实缺席）。
 */
export function wireForkEdit(
  core: (anchor: UiForkEditAnchor) => Promise<UiForkEditReceipt>,
  deps: {
    /** 草稿空判（forked 回执的门控位——非空不 seed） */
    readonly draftEmpty: () => boolean;
    /** 原文回填（setText + syncEmptyGuide 对账一体——单动作注入） */
    readonly seed: (text: string) => void;
    /** 呈现通知（成功/指路 warn） */
    readonly notify: (message: string, opts?: { level?: NotifyLevel }) => void;
    /** 会话短 id 单源（血缘注记） */
    readonly shortIdOf: (sessionId: string) => string;
  },
): (anchor: UiForkEditAnchor) => void {
  return (anchor) => {
    void core(anchor)
      .then((receipt) => {
        if (receipt.status !== 'forked') return; // failed——零动作（wrapper 已 notify）
        const shortId = deps.shortIdOf(receipt.sessionId);
        if (!deps.draftEmpty()) {
          deps.notify(`已回溯到新会话 ${shortId}——当前草稿非空，原文未回填（草稿已保留，清空后可重试）`, {
            level: 'warn',
          });
          return;
        }
        deps.seed(anchor.text);
        deps.notify(`已回溯到新会话 ${shortId}——原文已回填，编辑后发送`, { level: 'success' });
      })
      .catch(() => {
        // 回执 promise 自身异常兜底吞（通道核 wrapper 已全 catch——此为防御位：
        // 异步链异常不外溢杀主循环）
      });
  };
}

/**
 * OSC 10 前景色 + OSC 11 背景色合并查询（BEL 终结形——xterm 主流；探测档一次写出：
 * 10 码供 shimmer 基色、11 码供明暗裁定 / 动态键 / shimmer 高光，Wave 1b 冷读闸甲-1）。
 * 进出场模式串（ENTER_MAIN / LEAVE_MAIN）与 DECSTBM 复位串已随 B1 迁入屏幕驱动
 * （`drivers/inline-driver.ts`）——编排层只经 `ScreenDriver` 面进出场。
 */
const OSC_COLOR_QUERY = '\x1b]10;?\x07\x1b]11;?\x07';
/** 明暗变化通知订阅开/关（CSI ?2031——支持终端主题切换即时跟随、不支持无感） */
const THEME_CHANGE_ENABLE = '\x1b[?2031h';
const THEME_CHANGE_DISABLE = '\x1b[?2031l';

/** RGB 三通道逐项恒等（shimmer 深比原子） */
function rgbEqual(a: RgbChannels, b: RgbChannels): boolean {
  return a.r === b.r && a.g === b.g && a.b === b.b;
}

/** shimmer 混色对深比（同 undefined 恒等 / 仅一侧 undefined 异 / 两侧 base+highlight 逐通道比对） */
function shimmerEqual(a: ResolvedTheme['shimmer'], b: ResolvedTheme['shimmer']): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  return rgbEqual(a.base, b.base) && rgbEqual(a.highlight, b.highlight);
}

/**
 * 同板零换装比对单源（Wave 1b 冷读闸甲-1 / 甲-2；第三批补笔 R82 / R83 扩三位 +
 * R77 summaryShimmer——共十动态位）：十动态位全等即零变零重画
 * （背景混合三键 userMessageBg / toolCardBg / weakRule + accent 256 档对比取色 +
 * selectionBg 选中填充 + shimmer / summaryShimmer 前景与高光深比 + 第三批补笔三位
 * historyPromptBg 历史带 / userMessageText 带前景 / warning 警告前景）。
 */
function dynamicThemeEqual(a: ResolvedTheme, b: ResolvedTheme): boolean {
  return (
    a.userMessageBg === b.userMessageBg &&
    a.toolCardBg === b.toolCardBg &&
    a.weakRule === b.weakRule &&
    a.accent === b.accent &&
    a.selectionBg === b.selectionBg &&
    // R83 / R82 新动态键（第三批补笔）：历史带与带前景随探测底混合、warning 随探测底校正——
    // 自定义板缺 userMessageBg 时三者不再与 userMessageBg 同步变，各自入比对。承重如实（首轮
    // 冷读 F-1 / 二轮窄审 N-3）：historyPromptBg 位在「256 档 + 自定义板缺带键与 text + 同明暗
    // 换底」形下单独承重（shimmer 缺席、accent / selectionBg 落点不变、六旧位全等）——有独立
    // 红锚；warning 位罕见单独承重（256 档中灰底小步换底——ensureContrast 对比滤后最近邻
    // 跳档）、有独立红锚；userMessageText 位不单独承重（探针零单独对——防御性扩位）
    a.historyPromptBg === b.historyPromptBg &&
    a.userMessageText === b.userMessageText &&
    a.warning === b.warning &&
    shimmerEqual(a.shimmer, b.shimmer) &&
    // R77 summaryShimmer：真彩下若 OSC 11 先到、后到 OSC 10 恰为 (128,128,128)，通用 shimmer
    // 与其余八位均不变，唯有 summaryShimmer 自 undefined 变为定值——必须纳入比对以免卡死静态 dim
    shimmerEqual(a.summaryShimmer, b.summaryShimmer)
  );
}

/** 渲染合并帧率帽缺省（对齐 Engine DEFAULT_FPS_CAP——批 10f-3 性能回归锁校准定值 60，实机校准后收紧留批 12） */
const DEFAULT_FPS_CAP = 60;

/**
 * resize 尾随防抖窗（41 轮件 I——codex TRANSCRIPT_REFLOW_DEBOUNCE 同值 75ms）：
 * SIGWINCH 风暴（拖拽期连发）窗内只认末次事件——纯尾随重置（窗内新事件重开
 * 窗，已到期未执行的也顺延）。R19 之一（TUI 对标 Codex 批 Wave 1b）起**辖面收窄
 * 为 scrollback 权威重建**（清屏 + 行集重排全量重画——成本高，逐事件同步重画即
 * 旧宽/新宽双卷交错的成因之一）；固定区按事件几何**即刻**重画不经此窗。
 */
const RESIZE_DEBOUNCE_MS = 75;

/**
 * tmux 子进程帽（59 轮件 D-2）：defaultTmuxSpawn 的 spawnSync 同步阻塞事件
 * 循环——tmux 常态毫秒级快返，但死 socket 形可挂（server 停摆/套接字残废），
 * 无帽即 TUI 整屏冻结（帧/输入/信号全停）。帽在原生层点火（JS 线程同步阻塞
 * 不影响其计时——tools/spawn-sync-cap.mjs 头注同源谱）；killSignal=SIGKILL
 * 非 SIGTERM（悬挂子进程可忽略 SIGTERM）。
 */
const TMUX_SPAWN_TIMEOUT_MS = 5_000;

/**
 * tmux 子进程缺省真身（件 A 分诊 seam）：spawnSync 阻塞形（复制是用户显式
 * 动作、tmux 子进程毫秒级——codex 同阻塞形）；**stdout trim 归一在此**
 * （spawnSync 输出带尾随换行——'external\n'/'off\n'，分诊比较裸值）。
 * spawn 失败（无 tmux 可执行）/ 帽点被杀 → status -1（分诊落 DCS 降级腿
 * ——死 socket 悬挂 5s 帽强杀后诚实降级，不冻结整屏）。
 */
function defaultTmuxSpawn(args: readonly string[], input?: string): { status: number; stdout: string } {
  const r = spawnSync('tmux', args, {
    input,
    encoding: 'utf8',
    // 5s 帽 + SIGKILL 强杀（59 轮件 D-2）：死 socket 悬挂不冻结整屏；
    // 帽点 r.status=null → 下方 ?? -1 → 分诊落 DCS 降级腿（诚实失败不静默吞）
    timeout: TMUX_SPAWN_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  return { status: r.status ?? -1, stdout: (r.stdout ?? '').trim() };
}
/**
 * 流式帧字节帽（批 10h——R1 perf 护栏落码定值）：冻结编舞下常态帧 ≈ 视口
 * 行 × 转义开销（24×80 档 < 10KB）；256KB 帽只拦病理性整档重排。超标降档
 * 纯文本（旧路径为降档开关——R1 分句原文），下条 message_start 复位重试。
 */
const STREAM_FRAME_BYTE_CAP = 256 * 1024;
/**
 * 瞬时行保全账帽缺省（挖掘 26 轮 [10]）：账的使命是单次权威重建竞窗不丢
 * （repaint/resize/复起补吐源——bac1320），非历史全保——无帽则长会话随
 * 通知量单调增长且每次重画全账 O(N) 重放渐卡。定值 200 对齐同族帽量级
 * （转录块帽 500/卡体行帽 200/编辑器史帽 100）；FIFO 裁旧（最旧让位）。
 */
const LANDED_TRANSIENT_CAP = 200;
/** lone-ESC 判定窗缺省（对齐 Engine DEFAULT_ESCAPE_WINDOW_MS——随 B1 迁驱动构造选项透传） */
const DEFAULT_ESCAPE_WINDOW_MS = 30;
/**
 * TUI 本地退出词正名（07 §4.1 斜杠退出词条——单正名 /exit）与隐藏别名
 * （2026-12-02 TUI 对标 Codex 批 R06 批注②：/quit 恢复为 /exit 的隐藏别名
 * ——键入即生效、不入补全源与 /help 命令册；翻了 2026-09-21 批A「/quit 别名
 * 退役」，用户「只留 exit」的可见面意图不变、肌肉记忆可达）。拦截位 =
 * 提交路由在命令序内、通道核命令分发之前（前端生命周期词不进通道核命令表）。
 */
const EXIT_WORD = 'exit';
const EXIT_WORD_ALIASES: readonly string[] = ['quit'];
/**
 * 提交前门两拒形文案（07 §4.1 R06 批注 / R27 批注措辞真源；§4.4 话术律——
 * 律二错误回执三段式：事实句 + 出路句；用户面禁内部机制词）。
 */
const UNKNOWN_COMMAND_TEXT = (name: string): string => `未识别命令 '/${name}'——输入 / 查看命令列表`;
const COMMAND_GATED_TEXT = (name: string): string => `'/${name}' 在任务进行中不可用——等本轮回复结束后再试`;
/**
 * 受控子代理会话只读门文案（R36——07 §4.1 L340 批注措辞真源；codex
 * tui/src/chatwidget.rs:182-183 PARENT_OWNED_INPUT_MESSAGE 同义）。
 */
const PARENT_OWNED_INPUT_TEXT = '此子代理由父会话控制，直接输入已禁用';
/**
 * 关闭期编辑器只读占位文案（Wave 3b R91 ②——07 §4.1 L252；07 §4.4 白话律；
 * 对标 codex bottom_pane/chat_composer.rs:4526 "Shutting down..."）。
 */
const SHUTDOWN_PLACEHOLDER_TEXT = '正在关闭…';
/**
 * 受控子代理只读态放行的查看 / 切出 / 退出类命令白名单（R36——07 §4.1 L340 落码注；
 * Wave 2 二轮冷读 #1 正向封闭版）：逐项实核本仓命令注册面与动作后仅保留已注册、
 * `availableDuringTask !== false`、且无写盘 / 写配置 / 重载 / 发问 / 写会话 / 触发 run 能力
 * 的 16 枚只读 / 切出 / 退出命令（`tui-entry.test.ts` 结构锁硬验零幽灵词与零任务门 false）。
 * 剔除具写盘 / 重载 / 发问能力的 `/plugins`、任务门 false 的 `/themes` 与 `/memory`、含写
 * settings 开关视图的 `/skills`（按 07 L340 本意取保守解）及全部未注册幽灵词；其余写会话 /
 * 写配置 / 触发 run 命令、未注册词、`!` 直达与普通消息全部由只读门拦截并保留草稿。
 */
export const PARENT_OWNED_ALLOWED_COMMANDS: ReadonlySet<string> = new Set([
  'exit',
  'quit',
  'sessions',
  'resume',
  'history',
  'status',
  'help',
  'guide',
  'diff',
  'jobs',
  'calls',
  'usage',
  'copy',
  'new',
  'debug',
  'feedback',
]);
/**
 * 桌面通知同窗合并窗（挖掘 36 轮 notify-osc9 拍板④）：首入起窗、窗内后续
 * 入账只改账不重挂，到点整条裁决（聚焦弃 / 未聚焦发最高优先级）——轮完成
 * 与审批近邻到达时只扰铃一次（codex pending_notification 同窗合并同参）。
 */
const NOTICE_COALESCE_MS = 250;
/** 排队清单可见预览条数帽（首条计入——挖掘 31 轮 [7]：逐条清单形；超帽折叠尾行） */
const QUEUE_PREVIEW_LIMIT = 3;
/**
 * footer 教学提示忙态文案（07 §4.1 教学位扩双态注 2026-10-05）：忙态空稿
 * （应答进行中输入仍可用）——Enter 追加本轮 / Tab 排队后继 run（R25 ① ③
 * ——2026-12-02 TUI 对标 Codex 批：排队缺省键自 Alt+Enter 让位 Tab，codex
 * footer.rs:327「tab to queue message」同义）/ Alt+↑ 弹回的键位教学，与闲态
 * 文案同位（footer 行 2 教学位）分态呈现。`?` 教学键仍闲态专属（忙态 `?`
 * 落编辑器是字符——提示面与键位实况对齐，键位门控不随本批扩忙态）。
 */
const FOOTER_HINT_BUSY_TEXT =
  // 宽度预算（行2 hint 槽与 env 短 id 共存 ≤80 列）：三键教学位全保——
  // 「进行/后继」省 8 列（键名教学为主、语义细节由实操验证；全保形 79 列
  // 在 80 列标准宽与 env 槽共存必被坍缩梯⑧整槽挤丢——教学位先丢律）
  '回复中——输入仍可用：Enter 追加 / Tab 排队 / Alt+↑ 弹回';
/**
 * footer 教学提示待续态文案（B4——2026-10-05 ZCode TUI 对标批 07 §4.1 定形
 * 注）：leader 前缀键入待续态期间示分支菜单（leader 持久待续——07 篇 L253 R09 ①：至完成 /
 * Esc 取消 / 非匹配键解除才退场，无定时退场；原「随窗定时退场」随 R09 ① 翻档退席）。Wave 8 R09 ①/R154 翻档：前缀键名与分支字母取注册表和弦表单源
 * （`<前缀显示名> 已按 · <完成键> <短词> …`）——leader 可配、分支增删（t 思考 /
 * o 工具卡）与用户改键后提示自动随动；短词表是 UI 文案面（动作语义真源在册）。
 */
const LEADER_HINT_WORDS: Readonly<Record<string, string>> = Object.freeze({
  'global.jobs': '任务',
  'global.copy-response': '复制',
  'global.model-picker': '模型',
  'global.help': '帮助',
  'thinking.toggle': '思考',
  'tools.toggle-expand': '工具卡',
});

/** 教学行分支呈现序（既有 b/c/m/h 四支原序 + R154 增 t/o 居末；其余用户自绑和弦按表序殿后） */
const LEADER_HINT_ORDER: readonly string[] = Object.freeze(['b', 'c', 'm', 'h', 't', 'o']);

/** 教学行完成键显示名（单字符字母小写原样——既有 b/c/m/h 提示形；带修饰或具名键走 displayKeyName） */
function hintKeyName(key: string): string {
  return key.length === 1 ? key : displayKeyName(key);
}

/**
 * leader 待续提示行（无 leader 前缀或零分支返空串——教学位省行）。前缀名取**已武装的
 * 前缀**（armedPrefix——首轮冷读甲 d：多前缀 leader〔数组〕下按 f5 武装不得显首键
 * 「Ctrl+X 已按」）；未携（非待续态的重建帧）回退首前缀键。table 取可派发过滤形
 * （backend chordTable——甲 c / 乙 S10：柄缺席的分支不入教学行，与路由消费表同源）。
 */
function leaderFooterHint(table: ChordTable, armedPrefix?: string): string {
  const leader = armedPrefix ?? table.leaderKeys[0];
  if (leader === undefined) return '';
  const under = table.completions.get(leader);
  if (under === undefined || under.size === 0) return '';
  const ordered = [
    ...LEADER_HINT_ORDER.filter((completion) => under.has(completion)),
    ...[...under.keys()].filter((completion) => !LEADER_HINT_ORDER.includes(completion)),
  ];
  const segments: string[] = [];
  for (const completion of ordered) {
    const word = LEADER_HINT_WORDS[under.get(completion)!];
    if (word === undefined) continue; // 非菜单类和弦（用户自绑）不入教学行
    segments.push(`${hintKeyName(completion)} ${word}`);
  }
  if (segments.length === 0) return '';
  return [`${displayKeyName(leader)} 已按`, ...segments].join(' · ');
}

/**
 * 和弦表按可派发性过滤（路由 chord 小层的消费形——Wave 8 R09 ①）：只留本件能
 * 派发的和弦（应用动作分发表有处理器 / 命令分支有装配柄）；leader 前缀键被占
 * 时 leader 和弦整体剔除（B4 族禁用律——arm 键被占则前缀语义不成立）。零完成键的
 * 前缀随之剔除（前缀无分支即不武装——「柄缺席不劫键」按各动作自己的柄判）。
 */
function filterChordTable(
  table: ChordTable,
  dispatchable: (actionId: string) => boolean,
  leaderBlocked: boolean,
): ChordTable {
  const prefixes = new Map<string, boolean>();
  const completions = new Map<string, ReadonlyMap<string, string>>();
  for (const [prefix, isLeader] of table.prefixes) {
    if (isLeader && leaderBlocked) continue;
    const under = table.completions.get(prefix);
    if (under === undefined) continue;
    const kept = new Map<string, string>();
    for (const [completion, actionId] of under) {
      if (dispatchable(actionId)) kept.set(completion, actionId);
    }
    if (kept.size === 0) continue;
    prefixes.set(prefix, isLeader);
    completions.set(prefix, kept);
  }
  return { prefixes, completions, leaderKeys: table.leaderKeys };
}

/**
 * 应用动作键分发表（层③.5 单键路与层⓪ 和弦完成路共用——Wave 8 R09 ①/R154）：
 * 本件自持处理器的动作按册序列举（external-edit / paste-image / 教学键 / jobs 段
 * 键各有在飞位与 seam 判据，留在路由层原位不入本表）。每键至多一个主面动作命中
 * （冲突校验保）——表序即派发序。未列动作（如 global.open-warnings——处理器归
 * 警告面泳道）按「无处理器」现行兜底走：主面无匹配归编辑器终局丢弃。
 */
const SHORTCUT_ACTION_IDS: readonly string[] = Object.freeze([
  'thinking.toggle',
  'tools.toggle-expand',
  'global.copy-response',
  'global.open-transcript',
  'global.model-cycle',
  'global.mode-cycle',
  'global.mode-cycle-back',
  'chat.decrease-reasoning-effort',
  'chat.increase-reasoning-effort',
]);
/**
 * 用户输入意图事件判（`?` 速查收起律——R158）：按键（非 release 相）/ 文本 / 粘贴 / IME 提交；
 * 鼠标与按键释放相不是新意图（速查不因之收起——与 leader 分诊的透明事件同口径）。
 */
function isUserIntentEvent(ev: import('../../engine/types.js').InputEvent): boolean {
  switch (ev.kind) {
    case 'key':
      return ev.phase !== 'release';
    case 'text':
    case 'paste':
      return true;
    case 'ime':
      return ev.committed === true;
    default:
      return false;
  }
}

/** esc esc 回溯 prime 态教学位文案（R10——07 §4.1 L245 翻档注明句） */
const FOOTER_HINT_BACKTRACK = '再按 esc 编辑上一条消息';
/**
 * 应答期教学槽文案（R62——07 §4.1 L219 / L252 批注）：律三键帽形，同步单问
 * `input-ask` 在场期（空稿与键入半截回答期间均在场）替代原先空串。
 */
const FOOTER_HINT_ASK_TEXT = '<enter> 提交 · <esc> 取消';
/**
 * 打字中审批弹层延后阈值（R146——07 §4.3 L417；对标 codex `APPROVAL_PROMPT_TYPING_IDLE_DELAY`）：
 * askApproval 到达时若最近 1s 内有主编辑器活动则入本地 `delayedApprovals` 队列，与流式延后
 * 合为同一队列（流停 ∧ 打字空闲 ≥ 1s 才按 FIFO 开层）；阻塞四件与 elicitation 不延后。
 */
export const APPROVAL_PROMPT_TYPING_IDLE_DELAY = 1000;

/**
 * 分组排队面板每组可见条数帽（R58——07 §4.1 L253 批注：上注「可见预览条数帽 = 3」
 * 读作每组各帽 3；对标 codex tui/src/bottom_pane/pending_input_preview.rs:38
 * PREVIEW_LINE_LIMIT = 3）。
 */
const QUEUE_GROUP_ITEM_LIMIT = 3;
/** 分组排队面板每条可见行数帽（R58：每条 ≤ 3 行超出 `…`） */
const QUEUE_ITEM_LINE_LIMIT = 3;
/** steer 组头词（R58 定值） */
const QUEUE_STEER_HEADER = '• 下次工具调用后提交';
/** 候跑组头词（R58 定值——codex 三组形的 rejected steer 组词不采） */
const QUEUE_FOLLOW_UP_HEADER = '• 排队的后续输入';
/**
 * 候跑命令件出队后继续出队的命令名集（R65——codex slash_dispatch.rs:1327-1356
 * QueueDrain::Continue 信息类映射；berry 侧同名信息类命令）。不在集内的命令
 * （改会话 / 开面板 / 触发 run 类）一律 Stop——余件留队待下次输入或下轮终态。
 */
const QUEUED_COMMAND_CONTINUE = new Set(['status', 'usage', 'debug', 'copy', 'vim', 'diff', 'rename', 'calls']);

/** 分组排队快照（R58 两组形——channels 侧结构类型，与 conversation 分组预览结构兼容） */
export interface QueuePreviewGroups {
  /** steer 组（下次工具调用后提交）预览原文 */
  readonly steer: readonly string[];
  /** 候跑组（排队的后续输入——候跑消息件 + R65 命令件原文）预览原文 */
  readonly queued: readonly string[];
}

/** 中断回填条目（R59——文本 + 待回挂图引用块；与 conversation 侧 RestoredQueueItem 结构兼容） */
export interface RestoredQueueItemInput {
  readonly text: string;
  readonly images: readonly ImageRefContent[];
}

/**
 * 分组排队面板行集（R58——07 §4.1 L253 批注；纯函数：renderFixed 帧首拉取后
 * 单次排版）：steer 组头 + 条目（`  ↳ ` 首行 / `    ` 续行）→ 候跑组头 + 条目，
 * 组间空一行；每组帽 QUEUE_GROUP_ITEM_LIMIT 条、超出 `  + N 条更多`；每条帽
 * QUEUE_ITEM_LINE_LIMIT 行、超出 `  …`；每行 ellipsize 收口。全 dim（待命性质
 * = 次要信息）。空两组返空数组（面板退场）。
 */
export function layoutQueuePreviewGroups(groups: QueuePreviewGroups, columns: number): string[] {
  const lines: string[] = [];
  const renderGroup = (header: string, items: readonly string[]): void => {
    if (items.length === 0) return;
    if (lines.length > 0) lines.push(''); // 组间空行
    lines.push(header);
    const visible = items.slice(0, QUEUE_GROUP_ITEM_LIMIT);
    for (const item of visible) {
      const wrapped = wrapQueueItemLines(item, columns);
      wrapped.lines.forEach((line, index) => lines.push(index === 0 ? `  ↳ ${line}` : `    ${line}`));
      if (wrapped.overflow) lines.push('    …');
    }
    const hidden = items.length - visible.length;
    if (hidden > 0) lines.push(`  + ${hidden} 条更多`);
  };
  const steerHeader = groups.steer.length > 0 ? `${QUEUE_STEER_HEADER}（按 esc 中断并立即发送）` : QUEUE_STEER_HEADER;
  renderGroup(steerHeader, groups.steer);
  renderGroup(QUEUE_FOLLOW_UP_HEADER, groups.queued);
  return lines.map((line) => ellipsize(line, columns));
}

/** 单条排队件折行（每条 ≤ QUEUE_ITEM_LINE_LIMIT 行；返回 overflow 位标记是否被截） */
function wrapQueueItemLines(item: string, columns: number): { readonly lines: string[]; readonly overflow: boolean } {
  const indent = 4; // `  ↳ ` / `    ` 续行缩进
  const width = Math.max(1, columns - indent);
  const wrapped: string[] = [];
  for (const rawLine of item.split('\n')) {
    for (const wrappedLine of wrapText(rawLine, width, { startColumn: indent })) {
      if (wrapped.length >= QUEUE_ITEM_LINE_LIMIT + 1) break;
      wrapped.push(wrappedLine);
    }
    if (wrapped.length >= QUEUE_ITEM_LINE_LIMIT + 1) break;
  }
  if (wrapped.length <= QUEUE_ITEM_LINE_LIMIT) return { lines: wrapped, overflow: false };
  return { lines: wrapped.slice(0, QUEUE_ITEM_LINE_LIMIT), overflow: true };
}
/**
 * 主屏空态引导行集（07 §4.1 空转写态注 2026-10-05）：零块空稿态转录区引
 * 导——logo 字形随启动动画字形语系（纯文本零 CSI）+ 提示行。与 ob-2 启动
 * 引导面板分职（彼系零凭证 boot 期一次性 cooked 窗，此系就绪后空会话常
 * 态）；呈现归 MainScreen E' 段编舞（本件只持文案与门控）。
 */
const EMPTY_GUIDE_LINES: readonly string[] = ['   _', '  (_)', ' berry-agent', '', ' 输入消息开始对话——? 查看快捷键'];
/**
 * 模型全形 → 短名（V-4 注⑪②——行1 模型槽）：id 尾段（`zai/glm-4.7` →
 * `glm-4.7`；裸 id 自返）。全形呈现归 /status 副屏——footer 只持短名。
 */
function modelShortOf(spec: string): string {
  return spec.split('/').pop() ?? '';
}
/**
 * 任务行微光自驱间隔（ms——注入调度后自重排；状态行转轮已随 V-3 笔1 退役）。
 * 界面美化役批 4：100ms → 80ms（07 §4.1 件 12——帧距定值；一处常量、
 * 件内零自驱时钟纪律不破）；R77（2026-12-03 TUI 对标 Codex 批 3c 规范先行
 * ——07 篇 L271「忙指示扫光」翻档批注）：80ms → 32ms（对标来源
 * status_indicator_widget.rs:296-306 interval_ms 32）——summary_shimmer 节拍
 * 下逐帧重画；braille 转轮帧按墙钟推导（elapsed ÷ 100ms 取帧，tick 不推帧）
 * ——帧距不变，帧预算由 fpsCap 合并路承接。
 */
const TICK_INTERVAL_MS = 32;

/**
 * 行1 速度槽显示节流窗（ms——TUI 对标 Codex 五件批 E 件）：500ms 内速度值
 * 变而显示持旧。**节流位 = 呈现层显示缓存，供数层零降频**（tick 80ms 维持
 * 转轮/耗时现算现拉——只冻结速度槽文本，不冻帧率）；相位切换（流中↔
 * settled）即失效——语义边界不吞首帧。
 */
const SPEED_SLOT_REFRESH_MS = 500;

/**
 * 桌面通知触发档闭集（挖掘 37 轮 settings-notify-key——04 §9 定形块⑥ 第七键
 * 值域单源）：档名对齐规范文案四词语域（轮完成/已中止/失败/等待审批）非事件
 * 名语域。channels 侧单源定义、两级公开面 re-export（tui/index → channels/
 * index），host settings-store 反向 import 消费（ThemeSetting 同形先例）——
 * 禁 host/channels 双源。
 */
export const NOTIFY_TRIGGER_VALUES = [
  'turn-completed',
  'turn-aborted',
  'turn-failed',
  'approval-waiting',
  // 第五档（R73——2026-12-03 TUI 对标 Codex 批 3c 规范先行，07 篇 L282 件 7 第五档批注；
  // 主控终裁 14 取甲）：同步提问到达（input 应答车开窗 / select·confirm 浮层入栈）
  // 与异步提问（R142——落码后同档）——优先级 1 与审批同级、后到覆盖先到；应答提交或
  // 取消即撤账。缺席 = 五档全集。
  'question-waiting',
] as const;
/** 触发档类型（NOTIFY_TRIGGER_VALUES 值域推导——settings 第七键值域） */
export type NotifyTrigger = (typeof NOTIFY_TRIGGER_VALUES)[number];

/**
 * 桌面通知时机条件闭集（R73——04 篇 L354 `notifyCondition` 键值域单源）：
 * unfocused = 仅终端失焦时发（缺省——既有「聚焦弃」律）；always = 聚焦也发
 * （聚焦弃律的显式退路）。channels 侧单源定义、公开面 re-export，host
 * settings-store 反向 import 消费（NOTIFY_TRIGGER_VALUES 同形先例）。
 */
export const NOTIFY_CONDITION_VALUES = ['unfocused', 'always'] as const;
/** 通知时机条件类型（NOTIFY_CONDITION_VALUES 值域推导） */
export type NotifyCondition = (typeof NOTIFY_CONDITION_VALUES)[number];

/** 测试通知排程延迟（ms——R73 测试入口「5 秒后发」；对标来源 config_panel.rs:157） */
export const NOTIFY_TEST_DELAY_MS = 5_000;
/** 提问档标题帽（字素——对标来源 questions.rs:47 truncate_text(title, 30)） */
const QUESTION_NOTICE_TITLE_GRAPHEMES = 30;

/** notify 档位符号（正文着色纪律——纯符号不配色，与摘要行会话色分立；注⑩：info • 列点位/error ✗ 形） */
const NOTIFY_SYMBOLS: Readonly<Record<NotifyLevel, string>> = Object.freeze({
  info: '•',
  success: '✓',
  warn: '⚠',
  error: '✗',
});

/** 渲染合并 op 两形（repaint/resize 权威重建不走队列——同步直出） */
type PendingOp =
  | {
      readonly kind: 'present';
      readonly blocks: readonly TranscriptBlock[];
      /** 入队时的裁块累计（绝对位对账——enqueue 与 flush 间 trim 可再进，帧内自洽） */
      readonly offset: number;
      /** 入队时的主题修订号（B6——owned 块级缓存键维度；inline 忽略） */
      readonly themeRevision: number;
    }
  | {
      readonly kind: 'transient';
      readonly lines: readonly string[];
      /**
       * 跨权威重建立位（/resume 竞窗根因修——瞬时行两档语义）：true = 保全档
       * （notify 回执 / ask 撤销行 / 取消回执——用户动作回执族，07「曾在屏」
       * 律 + 挂起转账律对称面，repaint/resize 后补吐重放）；false = 当场档
       * （turn 收尾行 / Job 收口行——run 级结算线，切焦重画零复现即消散，
       * 「repaint 不重建」既有测试锁语义）。
       */
      readonly persist: boolean;
    };

/** input-ask 在飞体（提示行呈现 + 提交应答路） */
/** input-ask 应答车缺省占位文（挖掘 29 轮件 4——R-6 占位文族第四位：应答窗
 *  enter 是收窗非提交，composer 缺省「输入消息…」在该窗误导为新消息；值位
 *  白话律（07 §4.4 查四——「应答」工程语不入用户面）） */
const INPUT_ASK_PLACEHOLDER_TEXT = '输入回复…';

interface InputAsk {
  readonly message: string;
  /** 应答车占位文（UiInputOptions.placeholder 透传——挖掘 29 轮件 4 契约死位激活；缺席 = 应答缺省「输入应答…」） */
  readonly placeholder?: string;
  /**
   * 敏感形旗（UiInputOptions.sensitive 透传——挖掘 37 轮件 3）：true = 应答
   * 车点符回显（editor.setSensitive——呈现面等宽掩码）+ 提交路双跳豁免位。
   */
  readonly sensitive?: boolean;
  /**
   * 预填文本（UiInputOptions.initialText 透传——R181 `/rename` 预填现名）：在场
   * = 激活时应答车换稿为该文本（光标落尾、续打接在预填后）；缺席 = 空稿既有律。
   * 取消路的回收量按 `recoverableAnswerOf` 只计用户敲过的字（07 篇 L304 预填 ×
   * 回收注）。
   */
  readonly initialText?: string;
  /** 来源会话标签（R148(a)——异会话 input ask 在问句之下呈现「会话：<label>」bold + 空行） */
  readonly sourceLabel?: string;
  readonly resolve: (text: string) => void;
}

/**
 * 审批延后队列条目（R146 + R41 合流单队）：流式期到达或最近 1s 内有主编辑器活动时入队，
 * 释放条件 = 流停 ∧ 打字空闲 ≥ 1s，按 FIFO 逐件开层；延后期间 signal abort / 会话关闭 /
 * 受限态清队走「从未在屏」静默撤销路（零撤销说明行）。
 */
interface DelayedApprovalEntry {
  readonly sessionId: string;
  readonly request: ApprovalAskRequest;
  readonly opts: UiAskOptions | undefined;
  readonly resolve: (answer: ApprovalAskAnswer) => void;
  settled: boolean;
  readonly cleanupAbort: () => void;
}

/**
 * ask 浮层呈现等待体（07 §4.3 提问队列条「异会话 overlay 呈现串行化」定形注
 * ——2026-10-04）：TUI overlay 呈现位全局单槽（跨会话亦单——「用户同一时刻
 * 只答一个问题」的跨会话推广）被占时的候呈记录。confirm/select/askApproval
 * 三路共用；「首次呈现到达序」= 入队序——先呈者占槽至落定（应答/保守值
 * 收场），后到者进呈现等待位、先呈者落定即顶上。
 */
interface AskLayerWaiter {
  /** 浮层内容件（面板——ask 到达即构造，开层延迟到槽获取后） */
  readonly content: OverlayContent;
  /** 保守值收口回调（调用方 promise 的保守 resolve） */
  readonly abort: () => void;
  /**
   * 撤销说明行文案（曾在屏的 abort 收场才写——07 §4.3 撤销面；审批 ask 专属词面，undefined = 阻塞三件形不落瞬时行——挖掘 36 轮 [2] ⏹ 退役）
   */
  readonly cancelLine: string | undefined;
  /**
   * ask 类别（R26 ③——2026-12-02 TUI 对标 Codex 批）：'approval' = 审批 ask
   * （ctrl+c 结算后**不中断** run——只取消当前审批 + 清审批类等待位）；
   * 'question' = select / confirm 阻塞件（问题卡语义——ctrl+c 取消后发中断）。
   */
  readonly kind: 'approval' | 'question';
  /** R143 ④：审批条目所属会话 id（按会话隔离清队；阻塞三件缺席） */
  readonly sessionId?: string;
  /** 本件已落定（应答/撤销收场）——槽释放扫队的败腿锁判据（07 §4.3） */
  settled: boolean;
  /** 已开层的真句柄（null = 尚在等待位——从未在屏） */
  handle: OverlayHandle | null;
}

/**
 * run 级用量累计（件 6——agent_start/repaint 归零、turn_end 累加、agent_end
 * 落行；观测面供装配/宿主侧二次消费，`/usage` 全量面板分职不互替）。
 */
export interface UsageAccumulation {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly totalTokens: number;
  /** 累计货币额（cost 在场才累——spec 条款） */
  readonly cost: number;
  /** 币种（首见 cost.currency 定着） */
  readonly currency: string | null;
}

/** 零账（归零基线） */
const ZERO_USAGE: UsageAccumulation = Object.freeze({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: 0,
  currency: null,
});

/**
 * dim 前缀 SGR（turn 收尾行专用——appendTransientLine 纯文本路的样式面：
 * 正文瞬时行不带 cell 网格样式，dim 经 SGR 直拼、行尾 SGR_RESET 复原）。
 */
const DIM_SGR = buildSgr({ dim: true });

/**
 * 思考活状态头提取（流式节拍律批①——07 §4.1 L220 ① 活头判定；翻档 R29/spec-97
 * latest_summary_line 律〔2026-12-02 批，L352 翻档注〕的「该行以 `**` 起头则取
 * 粗体 + 闭合 `**` 之后的尾文」与「非粗体行整行当头（纯文本推理行亦出头）」两句）：
 * 纯散文门控优先——普通非粗体换行行一律不出头（调用侧兜底「思考中」恒定，不拆句
 * 律维持），仅标题行进驻留窗。自末思考块文本按行倒扫，取末条合法粗体标题行：
 * 跳过空行与 `<!--` 起头行 → 剥行首连续 `#` 与空白 → 以 `***` 起头须同行存在
 * 闭合 `***`、仅取首个闭合 `***...***` 内文（未闭合跳过续扫、**不回落** `**` 规则
 * ——防 `***标题**` 拆帧闪出残 `*`）；否则以 `**` 起头且同行存在闭合 `**` 时仅取
 * 首个闭合 `**...**` 内文（均忽略闭合后尾文；行中内联粗体不触发）→ 经消毒与空白
 * 折叠单行化后非空（`**   **` 空粗体跳过续扫）。四枚及以上 `*` 起头不视为标题行
 * （自决项——`****标题****` 是闭合粗体套字面星形，非标题记法）。全块无命中返 null
 * （调用侧沿用上一活头——不硬造不闪回）。纯函数导出（测试直锁）。
 */
export function extractThinkingHead(text: string): string | null {
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const trimmed = lines[i]!.trim();
    if (trimmed === '' || trimmed.startsWith('<!--')) continue;
    const stripped = trimmed.replace(/^#+/, '').trim();
    if (!stripped.startsWith('**')) continue; // 非粗体行 / 行中内联粗体 / 单 `*`——一律不出头
    let run = 2;
    while (stripped[run] === '*') run++;
    let inner: string;
    if (run === 3) {
      const close = stripped.indexOf('***', 3);
      if (close < 0) continue; // 未闭合——跳过续扫，不回落 `**` 规则
      inner = stripped.slice(3, close);
    } else if (run === 2) {
      const close = stripped.indexOf('**', 2);
      if (close < 0) continue; // 无闭合——该行不可用，回退更早行
      inner = stripped.slice(2, close);
    } else {
      continue; // ≥ 4 枚 `*` 起头——非标题记法
    }
    const header = singleLineHeader(inner); // 仅取首个闭合内文——闭合后尾文忽略
    if (header !== '') return header; // 空粗体 / 空粗斜体剥后为空——跳过续扫
  }
  return null;
}

/**
 * 活头呈现消毒：engine sanitize 单源（ESC 序列/C0 剥除——tool-card 同源）+
 * 空白折叠单空格（任务行单行几何律——段内换行不落行；codex trim-only 的必要
 * 偏离）。超宽由文案段 ellipsize 既有帽收口（零新机制）。
 */
function singleLineHeader(text: string): string {
  return sanitizeDisplayText(text).replace(/\s+/g, ' ').trim();
}

/**
 * 计数显示缓存项（轨道 A——流式节拍律批①）：本轮 N 段文本（任务行尾段与 R80 隐藏期
 * footer 尾注同源）+ 行 1 上下文槽文本（已用值与剩余百分比同源）——两呈现读数同窗
 * 同冲出（冲出帧两者同帧更新）。
 */
interface CountDisplayText {
  readonly turn: string;
  readonly context: string;
}

/**
 * 折叠思考标签采样项（轨道 A——流式节拍律批①）：携带生成该预览的列宽——resize 防抖
 * 窗内列宽即时收敛时，tick 冲出位据列宽拒写旧宽截尾文本。
 */
interface LabelPreviewEntry {
  readonly text: string;
  readonly columns: number;
}

/**
 * 键位串 → 显示名（任务行中断提示段消费）：escape → ESC、ctrl+c → Ctrl+C
 * （首段大写 + 单字符大写——global.interrupt 系不可覆盖位恒缺省键集，此处
 * 仅呈现面规范化不涉解析语义）。
 */
function displayKeyName(binding: string): string {
  if (binding === 'escape') return 'ESC';
  return binding
    .split('+')
    .map((part) => (part.length === 1 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)))
    .join('+');
}

/**
 * 占位行对账纯函数（57 轮件③修B）：prev/next 两帧全文按行差分——公共前缀 +
 * 公共后缀锚定（单步编辑的行变更必落两锚之间的中段，锚外行恒等免疫索引
 * 平移）→ prev 中段被删除的占位行按其在 prev 占位全序中的位次从 staged 弹除
 * （从大到小 splice 免前移偏移）。占位判据与 splitImageMarkerLines 同形（行
 * trim 后恰等于占位词面——真源在 clipboard-image.ts，此处同形实现不扩彼
 * 导出面）。只对删除动作弹除；新增占位（贴图/手敲/撤销恢复）零动作。
 *
 * 设计边界（对拍不可分辨形）：R67 编号后占位词面可分辨，但**对账仍按序位**（07 §4.1
 * L253 R67 翻档注——承诺「删一条占位即弹一张图、序保持」不变、手敲他号占位不误挂）：
 * 差分只按被删占位在 prev 占位全序中的位次弹除，幸存占位与幸存图按序对位；手敲
 * 占位与直贴占位混排时 prev 占位全序可长于 staged，超界 splice 落空即天然无害
 * （弹除数恒 ≤ 被删占位数）。占位判据 = isImagePlaceholderLine 单源（R67 有号形；
 * 手敲无号 `[图片]` 不是占位）。
 */
function dropStagedImagesForDeletedMarkers(
  prev: string,
  next: string,
  staged: readonly ImageRefContent[],
): ImageRefContent[] {
  const prevLines = prev.split('\n');
  const nextLines = next.split('\n');
  // 公共前缀（行级恒等）
  let prefix = 0;
  while (prefix < prevLines.length && prefix < nextLines.length && prevLines[prefix] === nextLines[prefix]) {
    prefix += 1;
  }
  // 公共后缀（不与前缀重叠——中段在 prev/next 各留至少零行的对齐界）
  let suffix = 0;
  while (
    suffix < prevLines.length - prefix &&
    suffix < nextLines.length - prefix &&
    prevLines[prevLines.length - 1 - suffix] === nextLines[nextLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  // 中段 = prev 侧删除区 [prefix, len - suffix)；其中的占位行即被删占位
  const isMarkerLine = isImagePlaceholderLine;
  const deletedLineNos = new Set<number>();
  for (let i = prefix; i < prevLines.length - suffix; i += 1) {
    if (isMarkerLine(prevLines[i]!)) deletedLineNos.add(i);
  }
  if (deletedLineNos.size === 0) return [...staged];
  // prev 占位全序（行号升序）一遍扫描——被删占位的序位即 staged 弹除下标
  const dropOrders: number[] = [];
  let order = 0;
  for (let i = 0; i < prevLines.length; i += 1) {
    if (!isMarkerLine(prevLines[i]!)) continue;
    if (deletedLineNos.has(i)) dropOrders.push(order);
    order += 1;
  }
  // 从大到小 splice（后位先弹免前移偏移）
  const out = [...staged];
  for (let k = dropOrders.length - 1; k >= 0; k -= 1) out.splice(dropOrders[k]!, 1);
  return out;
}

/** 回收问句引用帽（UTF-8 字节——codex MAX_RECOVERED_QUESTION_TITLE_BYTES 同值；超帽尾加 …） */
const RECOVERED_QUESTION_BYTE_CAP = 512;

/**
 * 应答窗半截回答回收的纯函数（R37——07 §4.1 L252 批注与落码注；对标 codex
 * async_questions/state.rs:262-278 recovered_draft〔`> 问句` + 两换行 + 回答〕与
 * chat_composer/inline_input.rs:21-64 append_recovered_drafts〔命令前缀转义 + 空稿
 * 免两换行否则 `\n\n` 分隔追加〕）：问句逐行 `> ` 引用（行内 C0 控制符剥成空格、
 * 512 字节帽超帽尾加 …）；草稿非空时以两换行分隔追加；命令形判定单源复用
 * `parseSlashCommandName(line) !== null`（裸 `/`、`/ foo`、路径起手如 `/usr/bin/env`、
 * 行首空白稿皆不视为命令，不误加 `\`）或行首直接 `!` 起头。当 `hasStagedImages` 为真时
 * 定位跳过前导独占 `[图片 #N]` 占位行后的首个有效内容行（isImagePlaceholderLine 单源
 * ——R67 有号形），在**该行首**前置反斜杠（保留前面占位行，避免 `[图片 #1]\n!ls` 或
 * `[图片 #1]\n/vim` 回收后提交被误路由进 shell 直达或命令拦截）。路由层自此认 `\/` 与
 * `\!` 为字面文本（提交时反斜杠原样保留送模型）。
 */
export function appendRecoveredAnswer(
  draftLines: readonly string[],
  question: string,
  answer: string,
  hasStagedImages = false,
): string[] {
  const quoted = question
    .split('\n')
    .map((line) => `> ${line.replace(/[\u0000-\u001f\u007f]/g, ' ')}`)
    .join('\n');
  const capped = truncateUtf8Bytes(quoted, RECOVERED_QUESTION_BYTE_CAP);
  const recoveredLines = `${capped}\n\n${answer}`.split('\n');
  if (draftLines.length === 1 && draftLines[0] === '') return recoveredLines;
  const escapedLines = [...draftLines];
  // 定位首个有效内容行：带暂存图时跳过前导独占 `[图片 #N]` 占位行（与 unfoldedNetDraft 同源）
  let targetIndex = 0;
  if (hasStagedImages) {
    while (targetIndex < escapedLines.length && isImagePlaceholderLine(escapedLines[targetIndex]!)) {
      targetIndex += 1;
    }
  }
  if (targetIndex < escapedLines.length) {
    const firstContentLine = escapedLines[targetIndex]!;
    // 命令形判据单源：parseSlashCommandName（排除裸 `/`、`/ foo`、路径起手、行首空白）或行首 `!`
    const slashCommandDraft = parseSlashCommandName(firstContentLine) !== null;
    const bangDraft = firstContentLine.startsWith('!');
    if (slashCommandDraft || bangDraft) {
      escapedLines[targetIndex] = `\\${firstContentLine}`;
    }
  }
  return [...escapedLines, '', ...recoveredLines];
}

/**
 * 预填 × 回收量（07 篇 L304「预填 × 回收注」——R181 `/rename` 预填现名 × R37
 * 半截回答回收合流；Wave 7 会话命令族落码首轮独立冷读 F1 带出）：应答车带预填
 * （`UiInputOptions.initialText`）时按 Esc 取消，编辑器现文里未被用户触碰的预填
 * 不是「已敲的回答」——回收量只计用户敲过的字：
 * - 无预填（缺席 / 空串）→ 既有 R37 形：现文 trim 全文；
 * - 现文 === 预填（未动）→ 零回收；
 * - 现文以预填为前缀（预填后续打）→ 只回收其后增量（trim）；
 * - 现文是预填的真子串（纯删除；空串同归——「空稿零动作」既有律）→ 零回收；
 * - 其余（预填被改写）→ 回收现文全文（trim）。
 * 比对取编辑器展开投影原文（不先 trim——预填自带首尾空白时「现文 === 预填」
 * 仍成立），trim 只落在回收量上（R37 既有「稿取展开投影 trim」律）。返回空串 =
 * 零回收——调用位不追加问句引用块、草稿回到开窗前形。
 */
export function recoverableAnswerOf(initialText: string | undefined, currentText: string): string {
  const initial = initialText ?? '';
  if (initial === '') return currentText.trim();
  if (currentText === initial) return '';
  if (currentText.startsWith(initial)) return currentText.slice(initial.length).trim();
  if (initial.includes(currentText)) return '';
  return currentText.trim();
}

/** UTF-8 字节帽截断（字符边界——超帽尾加 …） */
function truncateUtf8Bytes(text: string, cap: number): string {
  if (Buffer.byteLength(text, 'utf8') <= cap) return text;
  let out = '';
  let bytes = 0;
  for (const ch of text) {
    const width = Buffer.byteLength(ch, 'utf8');
    if (bytes + width > cap - 3) break; // 预留 …（3 字节）
    out += ch;
    bytes += width;
  }
  return `${out}…`;
}

/**
 * 压缩进度帧类型窄化（契约 `compaction_progress`——07 篇 L271 2026-12-09 批注 ⑤⑥
 * 的 live 供数面；只读、可丢、不持久）。
 */
type CompactionProgressFrame = Extract<AgentEvent, { type: 'compaction_progress' }>;

/**
 * 压缩在场记录（07 篇 L271 2026-12-09 批注 ③——每会话至多一条、唯一真源）。
 * 身份键 = 本次压缩 `startedAt`（协议帧携带；同键 = 同一压缩，异键 = 换装）。
 */
interface CompactionRecord {
  /** 记录身份键与计时起点（`compaction_progress.startedAt`） */
  readonly startedAt: number;
  /** 相位（active 生成期 / closing 已收 `end{completed}` 待终帧 / easing 终帧已到缓动收满） */
  phase: CompactionProgressPhase;
  /** 是否已到达过携已产出且预算为正的增量帧（确定形判据——读数段与确定条形只在真时出） */
  determinate: boolean;
  /** 已达显示比率（迄今目标比率最大值；`done` 的 1 不计入——单调律的回退下限） */
  reachedRatio: number;
  /** 读数（定格末枚增量帧——单调取最大，目标回落不回退） */
  generatedChars: number | null;
  targetChars: number | null;
  /** `done` 到达字段时间（easing 曲线起点；其余相位 null） */
  doneArrivedAt: number | null;
  /** easing 缓动起点比率（done 拍采样 / 重建路供数；其余相位 null） */
  r0: number | null;
  /** 收尾旗快照（`closing` 建立拍自手动暂存位采样一次——`done` 拍手动判据） */
  closingManual: boolean;
  /**
   * 被盖④快照（记录建立拍任务行呈④时存入）：null = 无快照；`{ reason }` = 在场
   * （reason null = 裸形 `✗ 失败`）。收态复原律的呈④源；`agent_start` / 换装承接
   * / 删记录三处为唯一流转面。
   */
  coveredError: { readonly reason: string | null } | null;
}

/**
 * TUI 后端：单终端 inline 主屏 + 自持输入管线。构造后须 start()（模式串 +
 * 清屏 + 滚动区确立）再接核事件；stop() 对称出屏（模式串反序 + raw 复原）。
 */
export class TuiBackend implements UiBackend<AgentMessage>, AltScreenPrimary {
  readonly id = 'tui';
  readonly capabilities = Object.freeze({
    notify: true,
    confirm: true, // 浮层面板呈现（批 10e-2 交互纵切实装）
    select: true,
    input: true,
    questions: true, // 多问题提问面板（R141——07 §4.3 第 10 原语位）
    approval: true,
    setStatus: true,
    setWidget: false,
  });

  /** 当前交互会话位（装配焦点联动可改——提交/打断柄的机器位） */
  sessionId: string;

  private readonly io: TerminalIO;
  /** 直播行集（构造晚于主题解析——主题注入构造位，applyPalette 换装传导） */
  private readonly transcript: LiveTranscript;
  private readonly statusLine = new StatusLine();
  /**
   * 任务状态行（界面美化役批 4——件 12：编辑器正上方固定段，忙态在场闲态
   * 离场；构造须晚于 keymap/now 赋值〔供数器闭包消费〕、早于 injectTheme）。
   */
  private readonly taskLine: TaskStatusLine;
  /**
   * 态⑤ 压缩在场记录（每会话至多一条——07 篇 L271 2026-12-09 批注 ③ 唯一真源）：
   * 键 = 会话 id；写入在聚焦过滤之前（非聚焦会话的压缩也建档——切焦重建与完成行
   * 待吐账皆以此为源）。只由进度帧消费 / 两条镜像 / 收尾定时器回调写。
   */
  private readonly compactionRecords = new Map<string, CompactionRecord>();
  /**
   * 压缩手动旗暂存位（per-session——`compaction/start` 镜像整值覆写、独立于记录；
   * 记录建立时不拷贝：`done` 拍 active 读现值、`closing` 读建立拍快照）。
   */
  private readonly compactionManualStaging = new Map<string, boolean>();
  /**
   * 非聚焦会话完成行待吐账（per-session 队列——切到该会话的 onRepaint 重建、
   * 既有瞬时行救助重放之后按到达序各吐一次、吐即清；不持久化不设帽）。
   */
  private readonly compactionPendingLines = new Map<string, string[]>();
  /** 压缩收尾定时器句柄（per-session 一次性——closing 挂起 / easing 到点；删记录即撤） */
  private readonly compactionTimerHandles = new Map<string, unknown>();
  /** 态⑤ 秒针拍定时器句柄（动效关下态⑤在场期周期 1000ms——回调只请帧） */
  private compactionSecondsHandle: unknown = null;
  /**
   * 已放行块序列末块类别（thinking / text / 空）——复原律重建态① 时重算 R80
   * 隐藏位的留存输入（07 篇 L272 ②）；新消息起跑复位。
   */
  private lastTailKind: 'thinking' | 'text' | null = null;
  /**
   * R80 隐藏态槽内单调锁（07 §4.1 L220 ⑦ & L272 ②）：
   * 同一流式消息槽内首次满足 `hasTextTail ∧ 已放行尾非思考` 触发隐藏后置 true，
   * 至本消息 message_end 摘槽前交错重入思考不再将任务行恢复为量高 1；
   * 硬例外（retry_wait_start / agent_end failed）与切焦 onRepaint 重置优先于本锁。
   */
  private slotStreamTailHiddenLocked = false;
  /**
   * 活动指示样式（R21／R77——settings activityIndicator 键装配铸值；任务状态行与
   * 回看器历史加载行同源消费：缺省 bullet〔微光〕/ braille〔可选转轮〕）
   */
  private readonly activityIndicatorStyle: ActivityIndicatorStyle;
  private readonly editor: Editor;
  private readonly popup: AutocompletePopup;
  /**
   * 弹层本帧实占行数（渲染门缓存——挖掘 29 轮件 5）：键路门吃键判据与
   * renderFixed 渲染门（budget.popup > 0）同源——极矮屏梯末位牺牲（渲染
   * 缺席）时键透传编辑器，幽灵层不吃键。初值 0（首帧前不吃键——弹层
   * 首现必经渲染帧，窄窗行为退化面为零键透传非误吃）。
   */
  private popupFrameRows = 0;
  /** 三源合一补全器（token 路由 + union 收口——R6 批 10j 调度器查询位） */
  private readonly autocompleteProvider: CombinedAutocompleteProvider;
  /** 补全防抖调度器（R6 批 10j：尾沿 20ms / AbortSignal / 错序丢弃三律） */
  private readonly autocompleteCompleter: AutocompleteCompleter;
  private readonly stack = new OverlayStack(); // 激活键守卫钟在构造体接 this.now（R94）
  /** 装配柄（07 §4.3 两柄 + 命令柄 + 模型循环柄〔挂账解挂批 2026-09-15〕+ 档位模式循环柄〔2026-10-05 ZCode 对标批〕） */
  private readonly onSubmit:
    | ((sessionId: string, text: string, opts?: EditorSubmitOptions, images?: readonly ImageRefContent[]) => void)
    | undefined;
  private readonly onInterrupt: ((sessionId: string) => void) | undefined;
  /** 提交预检柄（R60——缺席 = 无预检；返非空即阻断不入史保留原稿与暂存图） */
  private readonly preflightSubmit:
    ((sessionId: string, text: string, images: readonly ImageRefContent[]) => string | null) | undefined;
  private readonly onQuit: (() => void) | undefined;
  /** 运行中任务退出确认计数柄（R91 ①——缺席即零确认直退） */
  private readonly countRunningTasks: ((focusedSessionId: string) => number) | undefined;
  /** 关闭期反馈幂等旗（R91 ②——置位后路由层按键全吞、防双击与二次 onQuit） */
  private shuttingDown = false;
  /** 关屏收口批内渲染抑制旗（避免 showShutdownFeedback 收层步骤各写中间帧） */
  private suppressRender = false;
  /** 退出确认面板句柄（R91 ①——防重复弹层，关层 / 退出统一清位） */
  private exitConfirmHandle: OverlayHandle | null = null;
  private readonly onModelCycle: (() => void) | undefined;
  private readonly onModeCycle: ((direction: ModeCycleDirection) => void) | undefined;
  /** 推理力度步进柄（R156 ①——层③.5 chat 域动作路） */
  private readonly onReasoningEffortStep: ((direction: -1 | 1) => void) | undefined;
  /** 外部编辑器执行器（挖掘 31 轮 [9]——构造缺省闭包 runExternalEditor：调时取 process.env 现值） */
  private readonly externalEditor: (seed: string) => Promise<ExternalEditorOutcome>;
  /** tmux 子进程执行器（件 A 分诊 seam——缺省真身 defaultTmuxSpawn） */
  private readonly tmuxSpawn: (args: readonly string[], input?: string) => { status: number; stdout: string };
  /** 速查底行自定义命令名供给（R158——每次打开现取；缺席不出底行） */
  private readonly shortcutsFooterCommand: (() => string | null) | undefined;
  /** `?` 速查覆盖层开关位（R158——空稿 ∧ 无模态面时 `?` 翻转；输入活动即收） */
  private shortcutsOpen = false;
  /** 速查覆盖层件（每次打开现建——行集现算：键位册生效键集 + 忙态 + leader 和弦） */
  private shortcutsOverlay: ShortcutsOverlay | null = null;
  /** 速查行集现算时所取的忙闲态（在场期忙闲对账基准——见 syncShortcutsBusy） */
  private shortcutsBusy = false;
  /** leader 前缀键分支柄（B4——层⓪ 待续分诊消费；缺席族不激活） */
  private readonly onLeaderBranch: ((branch: LeaderBranch) => void) | undefined;
  /**
   * leader 前缀键占用者（B4 装配期判定——Wave 8 R152 ③ 起 rebindKeybindings 随动
   * 重算）：用户覆盖把某动作挪上生效 leader 前缀键即非 null——leader 族整体禁用
   * （arm 键被占则前缀语义不成立，fail-loud 呈报归装配位 leaderArmBlockedNotice）。
   */
  private leaderArmOccupant!: ActionView | null;
  /**
   * 路由 chord 小层消费的和弦表（R09 ①——注册表解析产物；构造期与 rebindKeybindings
   * 重算）：leader 族激活时取全表，否则剔除 leader 前缀和弦（普通和弦不依赖装配柄）。
   */
  private chordTable!: ChordTable;
  private readonly dispatchCommand: ((input: string) => Promise<boolean>) | undefined;
  /** 通道命令同步查册位（R06/R27 提交前门判据源——缺席 = R06 门缺席旧形） */
  private readonly lookupCommand: ((name: string) => CommandSpec | undefined) | undefined;

  /**
   * 屏幕驱动（B1——tui-screen 设计稿 §2.3 `ScreenDriver` 接缝）：`MainScreen` /
   * 自持输入管线 / 进出场编舞 / 两档硬退钩 / 副屏宿主五类底层终端拥有权自本件
   * 迁出，编排层只认 `ScreenDriver` 一个面（设计稿 §14 六族触点 rg 归零执法）。
   */
  private readonly driver: ScreenDriver;

  /* ---- 编排层生命周期位（与驱动同刻同步——渲染闸 / 提交续链闸消费） ---- */
  private running = false;
  /** 挂起位（suspendMain 置位：瞬时行入缓冲闸——与驱动 suspended 同刻同步） */
  private suspendedMain = false;
  /**
   * shell 真挂起位（挖掘 41 轮件 III）：suspendToShell 置位——suspendedMain
   * 的「因」注记位（副屏换防与 shell 交出两「因」分立），SIGCONT 路由判据
   * （单次消费——resumeFromShell 首行清位 + 退订）。
   */
  private shellSuspended = false;
  /** SIGCONT 订阅退订柄（懒注册首挂时挂、复起/终退单次收） */
  private unsubSigcont: (() => void) | null = null;
  /**
   * leader 待续窗到期锚（B4——2026-10-05 ZCode TUI 对标批）：null = 未待续；
   * 窗判恒惰性（nowMs <= armedUntilMs）无自愈定时器位，陈锚不碍事（下次
   * arm 覆写；解除/stop/挂起随手清——stop/suspend 全收面）。leader 前缀武装时取
   * 持久哨兵 `PERSISTENT_WINDOW_MS`（R09 ①——07 篇 L253：无定时退场；普通和弦取
   * 装排时刻 + 1 秒）。
   */
  private leaderArmedUntilMs: number | null = null;
  /** 已武装的和弦前缀键（R09 ①——完成键按此前缀查表；null = 未待续；与 leaderArmedUntilMs 同刻置清） */
  private leaderArmedPrefix: string | null = null;
  /**
   * 待续提示退场定时器柄（B4）：**仅普通和弦 1 秒窗装**——窗到点重建 footer 收提示
   * （armEscapeWindow 自愈形——不搬 ZCode 提示滞留 wart）；leader 前缀持久待续不装
   * （R09 ①——恒 null）。同步直出档（schedule 无注入）无定时器——提示位由后续
   * syncFooterHint 对账收敛（lone-ESC 先例同律）。
   */
  private leaderHintHandle: unknown = null;
  /**
   * D6 重按取消——已武装 leader 前缀键最近一次再按的时刻（ms；null = 武装后尚无再按）：
   * 连发节拍识别的节拍窗基准（`REPRESS_CONFIRM_MS`——按住前缀键的自动重复不算重按，
   * 07 篇 L253 D6 落码补充注）。随待续位收口清（disarmLeaderWindow 单一出口）。
   */
  private leaderRepressAtMs: number | null = null;
  /**
   * D6 重按取消——「取消待确认」在位：最近一记同键再按是孤立的，等节拍窗内有无同键后继
   * （有 = 自动重复流、待续维持；无 = 取消成立）。true 期间提交定时器 `leaderRepressHandle` 在装。
   */
  private leaderRepressPending = false;
  /** 取消待确认的提交定时器柄（孤立再按后 REPRESS_CONFIRM_MS 到点提交取消；流识别 / 解除 / stop 即收） */
  private leaderRepressHandle: unknown = null;
  /**
   * resize 防抖定时器柄（41 轮件 I；R19 之一辖面收窄）：只辖 scrollback 权威
   * 重建——onResize 回调先即刻重画固定区（redrawFixedOnResize），再经
   * scheduleResizeRepaint 尾随防抖（75ms 窗内只认末次）排 handleResize；走
   * scheduleFn seam（注入钟 rig 以 clock.advance 自然驱动）。挂起期 timer 到点
   * → handleResize 挂起闸早退零写出（几何真值由复起重取吸收——无害悬挂）。
   */
  private resizeDebounceHandle: unknown = null;
  /**
   * 外编编舞在飞位（挖掘 31 轮 [9]）：ctrl+g 异步挂起期同键再按零响应
   * （防重入——resumeMain 复起前第二击会叠挂起编舞）；编舞收口 finally
   * 复位（执行器 reject 一切归 failed 分诊不破闸）。
   */
  private externalEditorInFlight = false;
  /** 停屏期到达的瞬时行缓冲（notify / 件 9 摘要行 / 撤销说明行——复起补显射界，2026-09-07 勘正笔） */
  private suspendedTransients: string[] = [];
  /**
   * 自上次权威重建起已落屏的瞬时行账（/resume e2e 竞窗根因修——瞬时行账
   * 不丢不变式的「已落帧」半边）：瞬时行「不进行集不记 writtenBlocks，
   * repaint 不重建」（main-screen 件自述），屏面即其唯一载体——repaint/
   * resize/复起重画三路 CLEAR_SCREEN 按投影行集重建即抹屏，已落屏行无账
   * 可补（不入 scrollback 不复显）。修前 collectPendingTransients 只收
   * pendingOps（未落帧）半边，与 suspendMain 挂起转账律不对称——本账补
   * 「flush 已达成 / appendTransientCapped 已直写」的落屏行，权威清点时
   * 与 pending 合并（到达序：先落屏在前）重放。重放产物经同路再入账
   * （下次重建再补吐），循环自洽不双记。账帽 FIFO 裁旧（挖掘 26 轮 [10]——
   * 入账单源 landTransientLines 执法，最旧让位）。
   */
  private landedTransients: string[] = [];

  /* ---- 副屏装配态（批 10f-4 特性腿——件 8 /history；mm 批 /memory 并席） ---- */
  /**
   * 在场副屏句柄（单值承载 /history /memory /help /sessions /usage 等全部 1049
   * 面板——无嵌套备屏律；开、q/Esc/Ctrl+D/ask 收四路共闭）。B1 起经 `driver.openFull`
   * 取得（句柄带 `requestRepaint` 重画位）；副屏宿主本体归驱动持有。
   */
  private altHandle: FullOverlayHandle | null = null;
  /**
   * 底部视图栈在场贴底设置面板句柄（B8/B10 起五枚 picker 声明 inline 入底部区，与 altHandle
   * 双向互斥；2026-12-13 设置选择器贴底化批起双转录模式统一入栈——终端滚动转录模式不再走
   * 1049 备用屏，两模式同持本句柄）
   */
  private pickerHandle: OverlayHandle | null = null;
  /**
   * 当前用户主动打开的贴底设置面板视图身份（乙 F1：`stack.open` 前置位，供 `syncAttentionTitle`
   * 排除注意态——双转录模式同路）
   */
  private pickerView: SurfaceView | null = null;
  /**
   * 上帧固定区的贴底设置面板态（2026-12-13 冷读第 2 轮清偿）：是否在场 + 在场时固定区
   * 总高。`renderFixed` 据此判定「面板过渡」帧（开层 / 收层 / 在场期固定区总高变化）——
   * 终端滚动转录模式下 `MainScreen` 随几何落定自回填环重写转录可见窗，本层紧随补一次
   * present 重画可变槽尾窗与空态引导（见 `renderFixed` inline 尾段）。
   */
  private settingsPanelOpen = false;
  private settingsPanelRows = -1;
  /** 面板过渡帧待补的收口 present（由 flush 尾步在 ops 排完后按需执行，不抢跑队列到达序） */
  private pendingPanelPresent = false;
  /** 副屏加载位帧请求待发柄（R21——单待发合并；closeAlt 收口） */
  private altFrameHandle: unknown = null;
  /**
   * 记忆管理面材料位（mm 批——后置注入）：构造期不可达（memory 件的 dao
   * 生命周期在插件 apply 内、且 channels 不可 import memory——边表），装配
   * 根 boot 完成后经 setMemoryScreen 注入真身；null = 材料缺席（openMemory
   * 返 false——/memory 命令核侧 notify 降级提示）。
   */
  private memoryScreen: MemoryViewerDataDeps | null = null;

  /* ---- 渲染合并态（schedule 注入后活——否则同步直出） ---- */
  private readonly scheduleFn: ((fn: () => void, ms: number) => unknown) | null;
  private readonly cancelFn: (handle: unknown) => void;
  private readonly now: () => number;
  private readonly minFrameMs: number;
  /**
   * 显式注入的编辑器高度帽（批 10k 遗漏修）：null = 帽公式按几何动态解析
   * （resize 随动——handleResize 重算；R69 起 inline 取 `editorHeightCapForMode`
   * = `Infinity` 无显式帽，钳制承载面归固定区牺牲梯末位硬夹）；非 null = 测试 /
   * 装配注入帽恒尊注入值。
   */
  private readonly fixedEditorCap: number | null;
  /**
   * 上帧编辑器夹高（R69 夹高迟滞的跨帧态——编排层持有，`allocateFixedBudget` /
   * `layoutFixed` 保持纯函数）：null = 上帧非夹态；非 null = 上帧实得高且上帧夹态
   * （实得高 < 内容行数）。每帧 renderFixed 以本值作 `layoutFixed` 输入、以其产物
   * 回存——退出夹态即清（下帧无迟滞让位）；**稿整替即清**（七勘②——见世代变即清账）。
   */
  private editorClampHeight: number | null = null;
  /**
   * 上次 renderFixed 所见的稿整替世代（R69 七勘②／八勘③／九勘③／十勘——稿整替即清夹高账）：
   * `Editor.replaceGeneration()` 只在 `setText` 与快照恢复类（undo／redo、草稿快照恢复
   * `restoreDraft`——切焦 `swapFocusDraft` 与应答窗关闭 `restoreAskDraft` 两路直调 model）
   * 递增（增量路与提交清稿 / 历史召回 / 回搜预览还原不计）；每帧 renderFixed 比对——变即清
   * `editorClampHeight`、按新稿与新余量重算（迟滞只在预算的连续帧间生效，稿变换不是
   * 预算抖动）。null = 尚未见过（首帧账本自空，无账可清）。
   */
  private editorReplaceGeneration: number | null = null;
  /**
   * 流式槽在场期的瞬时行缓冲（批 10k 遗漏修）：槽在场时 appendTransient 直
   * 写会落槽首行位（gotoRow(durableEndRow) 起笔——嵌入槽内破槽形），缓冲至
   * 关槽帧（present 无槽）后补吐——与 suspendedTransients 同形互补。
   */
  private slotTransients: string[] = [];
  private pendingOps: PendingOp[] = [];
  private needFixed = false;
  private frameHandle: unknown = null;
  private tickHandle: unknown = null;
  private lastFlushAt = Number.NEGATIVE_INFINITY;

  /** input-ask 在飞体（null = 常态——提交落 onSubmit） */
  private inputAsk: InputAsk | null = null;
  /**
   * 应答窗草稿快照（R37——2026-12-02 TUI 对标 Codex 批，07 §4.1 L252 批注：开窗不
   * 清在敲的草稿与暂存图、应答完原样恢复）：null = 无在持快照（常态）。开窗位
   * （activateInputAsk）首问取快照——编辑器态 {行集, 光标, 粘贴标记登记} + 暂存图
   * （自主账面移出、由快照持有——应答期 stagedImages 恒空）；FIFO 接续窗不重取
   * （沿用首问快照——中途 abort 的半截回答折入快照文本）；空队退役位
   * （continueInputQueue else 支）恢复并清槽。对标 codex 问题编辑器独立于主
   * composer（tui/src/bottom_pane/questions.rs:21-35——主草稿全程不动）：berry
   * 应答车复用主编辑器，以「快照—换稿—恢复」兑现同义。
   */
  private askDraftSnapshot: {
    readonly sessionId: string;
    readonly draft: EditorDraftSnapshot;
    readonly stagedImages: readonly ImageRefContent[];
  } | null = null;
  /**
   * 换稿帧守卫位（R37——规范「快照与恢复换稿帧不得被帧式对账误判」）：快照清稿
   * 与恢复两处 setText / restoreDraft 的 change 帧在飞期间为 true，
   * reconcileClearedDraftImages 据此让位（占位行对账仍滚帧——帧连续是差分前提）。
   * 既有 inputAsk 守卫已覆盖开窗帧；本位补恢复帧（彼时 inputAsk 已 null）并
   * 把两换稿帧的让位显式化——不依赖调用序的隐式不变式。
   */
  private askDraftSwap = false;
  /** ask 生命周期悬置的模态编辑旗（冷读闸 P1：开窗悬置、空队退役恢复——接续窗续悬置） */
  private modalSuspendedByAsk = false;
  /** 排队问（异会话 FIFO——07 §4.1 路由序条 input() 异会话 FIFO 定形注〔节号勘正 2026-10-04：原引 §4.3 系错引，该定形注真源在 §4.1〕：在飞问未收场时新问入队不抢占） */
  private inputQueue: InputAsk[] = [];
  /**
   * ask 浮层槽持槽者（null = 槽空闲）——overlay 呈现位全局单槽（07 §4.3
   * 异会话 overlay 呈现串行化定形注：跨会话亦单；input 族 FIFO 与 overlay
   * 族单槽两律并存不悖——07 §4.1 路由序条恢复注）。
   */
  private askLayerOwner: AskLayerWaiter | null = null;
  /** ask 浮层呈现等待队列（首次呈现到达序 FIFO——槽释放按序激活） */
  private askLayerQueue: AskLayerWaiter[] = [];
  /** R146 + R41 合流审批延后队列（流式期 / 打字 1s 窗内暂存，FIFO 释放） */
  private delayedApprovals: DelayedApprovalEntry[] = [];
  /** R146 主编辑器最近一次编辑活动时间戳（now() 毫秒；null = 尚未有活动） */
  private lastComposerActivityAt: number | null = null;
  /** R146 打字空闲延后重检定时器柄 */
  private delayedApprovalHandle: unknown = null;
  /** 当前打开的审批全屏查看器归属令牌（仅归属审批自身收场/abort 时联动关闭，防排队审批 B abort 误关 A 全屏） */
  private approvalAltOwner: symbol | null = null;
  /** R148(a) 审批请求来源线程名与呈现会话簿记（approvalId → { jobName, presentedSessionId }） */
  private readonly approvalOriginNames = new Map<
    string,
    { readonly jobName: string; readonly presentedSessionId: string }
  >();
  /** R148(a) `o` 键跳转来源线程的装配柄 */
  private readonly onFocusSession: ((sessionId: string) => void) | undefined;
  /** R148(a) 会话标题只读查源（直调后端跨会话 ask 时补派 sourceLabel） */
  private readonly sessionTitleOf: ((sessionId: string) => string | undefined) | undefined;

  /* ---- 呈现面件 4/5/6 态 ---- */
  private readonly todoFor: ((sessionId: string) => readonly TodoItem[] | null | undefined) | undefined;
  private readonly todoPanel = new TodoPanel();
  private readonly toolPanel = new ToolProgressPanel();
  /**
   * 后台任务面板（界面美化役批6——UX 批6 A 件：running 快照固定区段）。
   * 构造须晚于 now 赋值〔时长计算基准闭包消费〕、早于 injectTheme
   * 〔主题注入位消费 jobPanel.setTheme〕。
   */
  private readonly jobPanel: JobPanel;
  /**
   * 后台任务数据源（批6）：注入缺席 = 段缺席零变化（键路由/渲染两消费面
   * 同判此位）；在场时帧首拉取 running 快照 + refreshJobs 推送锚。
   */
  private readonly jobsSource:
    { readonly running: () => readonly JobEntry[]; readonly list: () => readonly JobEntry[] } | undefined;
  /**
   * 排队常驻面板数据源（2026-10-05 ZCode TUI 对标批 + R58 两组形；`queueGroupedFor`
   * 缺席时生效）：注入缺席 = 段缺席零变化（与 jobsSource 同判位形）；在场时帧首拉取
   * 聚焦会话在队分组快照（裸字符串数组 = 旧单组形，全计入 steer 组）。
   */
  private readonly queueFor:
    ((sessionId: string) => readonly string[] | QueuePreviewGroups | null | undefined) | undefined;
  /** 分组排队数据源别名位（R58——两组形专用注入键，在场时优先于 queueFor） */
  private readonly queueGroupedFor: ((sessionId: string) => QueuePreviewGroups | null | undefined) | undefined;
  /** 中断即重提柄（R58——同步返 boolean；缺席 = Esc 一律普通中断） */
  private readonly onInterruptAndResubmit: ((sessionId: string) => boolean) | undefined;
  /** 弹回排队末条数据源（47 轮件 A；缺席 = 功能关） */
  private readonly queuePopLast: ((sessionId: string) => string | null) | undefined;
  /** shell 直达执行柄（47 轮件 B；缺席 = 诚实拒） */
  private readonly runDirectShell: ((command: string) => void) | undefined;
  /** 审批决策折面数据源（挖掘 31 轮 [1]——onRepaint/openHistory 重建路共用） */
  private readonly approvalDecisionsSource: ((sessionId: string) => readonly ApprovalDecisionLineInput[]) | undefined;
  /** todo 快照读面（挖掘 35 轮 B8——直播腿/重建路共用） */
  private readonly todoSnapshotsSource: ((sessionId: string) => readonly TodoSnapshotLineInput[]) | undefined;
  /** 模型切线读面（挖掘 52 轮件 B——重建路共用；直播腿经 appendModelChangeLine 直灌） */
  private readonly modelChangesSource: ((sessionId: string) => readonly ModelChangeLineInput[]) | undefined;
  /** 宿主通知读面（挖掘 53 轮件 C——重建路共用；直播腿经 appendNoticeLine 直灌） */
  private readonly noticesSource: ((sessionId: string) => readonly NoticeLineInput[]) | undefined;
  /** 评审 findings 读面（35 池件 9——重建路共用；直播腿经 appendReviewLine 直灌） */
  private readonly reviewsSource: ((sessionId: string) => readonly ReviewLineInput[]) | undefined;
  /** 会话来源读面（R36——只读门「核会话来源」位；缺席 = 门缺席） */
  private readonly sessionOriginOf: ((sessionId: string) => SessionOrigin | undefined) | undefined;
  /**
   * goal 持续态数据源（件 G）：注入缺席 = 段缺席零变化（footer 态词与
   * JobPanel goal 段两消费面同判此位）；在场时帧首拉取持续态行集。
   */
  private readonly goalStatus: (() => readonly GoalPanelRow[]) | undefined;
  /** goal 持续段最新行集（帧首拉取缓存——footer 供数器与 JobPanel 单次读源） */
  private goalRowsCache: readonly GoalPanelRow[] = [];
  /**
   * 排队面板最新分组快照（帧首拉取缓存——renderFixed 单次读源；R58 两组形）
   */
  private queueGroups: QueuePreviewGroups = { steer: [], queued: [] };
  /** 兼容旧单数组 queueFor 的最新在队预览串（仅当 queueGroupedFor 缺席且 queueFor 返数组时消费） */
  private queuePreviews: readonly string[] = [];
  /** R58 Esc 中断即重提进行中提示位（agent_start / agent_end 复位） */
  private resubmitHintActive = false;
  /** 当前 turn 的 assistant 消息用量暂存（turn_end 累加——件 6 等价性条款） */
  private pendingUsage: Usage | null = null;
  /**
   * 流中 token 估值器（V-4 注⑪⑥c——本轮 N 供数）：message_update 快照差分
   * 累计、message_end 真值收口（onSettled）；reset 时点 = message_start（每
   * turn 起跑）+ resetUsage 单源（新 run/切焦清账连清——中途附着本轮诚实缺席）。
   */
  private readonly turnEstimator = createStreamingTokenEstimator();
  private usageTotal: UsageAccumulation = ZERO_USAGE;
  /** 当前 run 起点时戳（agent_start 落——三反馈批C 速度段分母；repaint/切焦清账连清，中途附着即无起点） */
  private runStartedAt: number | null = null;
  /** 当前 run 终点时戳（agent_end 落——分母冻结，终态后 speedView 保持终值不随墙钟漂移；resetUsage 清） */
  private runEndedAt: number | null = null;
  /** 阻塞浮层/应答窗占用深度（挖掘 31 轮 [8]——审批等待计时暂停）：overlay 族
   * 与应答车两族独立单槽，并存时深度化不覆锚；0 = 计时走表 */
  private askPauseDepth = 0;
  /** 暂停锚（深度 0→1 时刻落——null = 计时走表；run 终态折段清锚、fresh
   * agent_start 重锚） */
  private elapsedPauseAt: number | null = null;
  /** 本 run 累计暂停墙钟（供数分母扣除项——resetUsage 单源清；开窗深度与锚
   * 保留：窗在场跨切焦/run 界存活） */
  private elapsedPausedMs = 0;
  /**
   * 本轮流式起点时戳（message_start 落——行1 速度槽流中相位分母〔注⑪⑥c
   * 「一机制喂两槽」速度腿：本轮估值 token ÷ 本轮流式已历时〕）；下一
   * message_start 重开新账、resetUsage 连清（repaint/切焦中途附着本轮无起点）。
   */
  private turnStreamStartedAt: number | null = null;
  /**
   * 重试续入标记（界面美化役批 4——retry_wait_end(resumed) 置位、下一
   * agent_start 消费即复位：续入是同一 run 的断点续跑非新 run——run 级账
   * （usageTotal/起止时戳/工具计数/种子时戳）不清零，整 run 口径律）。
   */
  private retryContinuation = false;
  /** 本 run 工具执行计数（tool_execution_start 递增；重试续入不清——收尾行工具段供数 + 双零缺席判据半边） */
  private runToolCount = 0;
  /** 本 run 重试计数（retry_wait_start 递增；重试续入不清——收尾行重试段供数 + 双零缺席判据半边——V-0 注⑥） */
  private runRetryCount = 0;
  /**
   * run 级计数部分观察旗（收尾行中途附着计数段加注形——webui frames
   * runCountsPartial 跨通道同律）：工具/重试计数在未见 agent_start 的窗
   * （runStartedAt === null——repaint/切焦中途附着）内累加即置位——计数是
   * 接入点起算的部分观察值标记；fresh agent_start 清位（resetUsage 单源）、
   * repaint/切焦清账连清（新观察窗完整口径）、retry 续入 agent_start 不清
   * （续入不清 run 级账——旗跨续入存活）。收尾行计数段加注判据 =
   * runStartedAt === null || 本旗（旗形判据两形皆盖——加注词面收 contracts
   * runRecapLine partialObserved 位单源）。
   *
   * 诚实化注（2026-10-06 复盘件3——07 定值注已裁「纯防御维持」，不删旗）：
   * TUI 侧本旗置位仅在 runStartedAt === null 窗内（置位锚两处皆带此前置
   * 条件），而清位唯一路 fresh agent_start 恰同拍置 runStartedAt——续入
   * agent_start 又不重开观察窗（runStartedAt 维持 null，webui frames 侧
   * 续入重开观察窗属异构实现）。故本旗为真时 runStartedAt 恒 null：判据
   * 第二析取支（|| 本旗）在 TUI 结构性不可独立生效，删旗全测试仍绿——旗
   * 位系跨通道同名防御冗余（判据真源 = runStartedAt === null 支）。
   */
  private runCountsPartial = false;
  /**
   * 工具累计时长（R99——收尾行工具段括号 `工具 N 次（<累计时长>）` 的供数）：
   * tool_execution_start 记起点（注入钟）、tool_execution_end 结差入账——
   * 本地观察账（活体 AgentEvent 不携 durationMs；durable 账归 /calls 面取用）；
   * resetUsage 连清。未收口的在飞工具不计（诚实不虚报）。
   */
  private runToolDurationMs = 0;
  /** 在飞工具起点账（toolCallId → 注入钟起点；end 消费即删） */
  private readonly toolStartedAt = new Map<string, number>();
  /**
   * 模型调用计数与累计时长（R99——收尾行模型调用段 `模型 N 次（<累计时长>）` 的
   * 供数）：assistant message_start 记起点、message_end（assistant）计一次并结差
   * 入账——本地观察账（durable `llm/usage` elapsedMs 不入活体事件面）；resetUsage 连清。
   */
  private runModelCallCount = 0;
  private runModelDurationMs = 0;
  /** 在飞模型调用起点（assistant message_start 注入钟；null = 无在飞） */
  private modelCallStartedAt: number | null = null;
  /**
   * 思考活头的末块身份账（R29/spec-97 块界判据）：当前活头所属 thinking 块在
   * partial.content 的下标——下标变即换块（清头重建）；message_start 重开。
   * pi-ai 逐 delta 产新块对象（引用不稳定），故以位置为身份。
   */
  private thinkingHeaderBlockIndex: number | null = null;
  /**
   * 流式直通旗（07 §4.1 L220「全链路零延迟直通条件」）：
   * 同步单测模式（无调度器）∨ 动效关 = 轨道 A 不节流不缓存、轨道 B 不缓冲不短收尾、
   * 全链路零延迟直出（构造期一次定格——readonly）。
   */
  private readonly trackADirect: boolean;
  /** 轨道 B 流式节拍件（07 §4.1 L220 ②③④：正文与展开思考体匀速放行 + 200 ms 短收尾） */
  private readonly pacer: StreamPacer;
  /**
   * message_end ≤ 200 ms 短收尾挂起槽（07 §4.1 L220 ④）：
   * 仅挂起转录槽定稿换装（transcript.applyEvent / R107 / taskLine.endStream /
   * maybePromoteDelayedApprovals），用量与统计账已在到达当拍立即落账。
   */
  private pendingMessageEnd: {
    readonly env: SessionEnvelope;
    readonly hasToolCall: boolean;
  } | null = null;
  /**
   * 短收尾窗内到达的 agent_end(completed) 终态可见呈现挂起槽（07 §4.1 L220 ④）：
   * 静默先行突变与内部记账已在到达当拍立即落账；全部终态可见呈现连同 runSeedAt 清账
   * 统一挂起至短收尾终拍与 pendingMessageEnd 同帧落位。
   */
  private pendingAgentEndCompleted: {
    readonly env: SessionEnvelope;
    readonly event: Extract<AgentEvent, { type: 'agent_end' }>;
  } | null = null;
  /**
   * 任务行活头覆盖采样位（轨道 A——L220 ①「活头判定与最小驻留窗」）：合法粗体活头
   * 领沿生效并起窗，窗内新头入覆盖暂存、窗满由 tick 冲出（每窗至多换一次、右侧括号段
   * 与计时起点零横跳）；换块清头 / 相位切换 / 终态同律复位（见各调用位注释）。
   */
  private readonly headSampler: OverlaySampler<string>;
  /**
   * 折叠思考标签覆盖采样位（轨道 A——L220 ①「折叠思考标签」）：复用最小驻留窗（同值）——
   * 首个非空预览领沿生效并起窗、窗内新预览入覆盖暂存、窗满由 tick 冲出后写回流式槽
   * 采样预览位（transcript.setSlotThinkingPreview——与 slot.thinking 原文解耦，窗内其他
   * 重绘读不到最新原文）；首行占满预算后候选等值零变更零推帧。settled 翻真帧与
   * message_end / agent_end 先清暂存（防短思考把窗内陈旧标签冻进 inline scrollback）。
   */
  private readonly labelSampler: OverlaySampler<LabelPreviewEntry>;
  /**
   * 失败原因**持有档**（失败直呈律 V-0 注②）：agent_end failed 的 errorMessage
   * 存账（终态揭示延后——批 4 持有档），retry_wait_end {aborted|exhausted} 揭示
   * 时消费（任务行态④单源承载〔V-3 注⑧：footer 尾注腿已退役〕）；消费即清、
   * agent_start 新 run 起清账（陈原因不残留）。
   */
  private pendingFailReason: string | null = null;
  /**
   * 本 run 种子用户消息时戳（收尾行时刻源——message_end 首条 channel 缺席的
   * user 消息；null = 中途附着无种子，回退 runEndedAt 诚实呈现）。
   */
  private runSeedAt: number | null = null;
  /**
   * 种子时戳**暂存位**（界面美化役批 5）：种子 message_end 先于 agent_start
   * 到达（loop.pushAll → runLoop 发射序），而 fresh agent_start 走 resetUsage
   * 清 runSeedAt——直存会被自家清账抹掉。暂存位在 fresh agent_start 晋升
   * （staging → runSeedAt），repaint/终态连清防跨 run/跨会话泄漏。
   */
  private pendingSeedAt: number | null = null;

  /* ---- 呈现面件 7 态（终端外显） ---- */
  /** title 基线（`berry-agent` 或 `berry-agent <版本>`——起屏与复原落点） */
  private readonly titleBaseline: string;
  private readonly osc: OscDisplay;
  /**
   * 各会话在飞净计数（agent_start +1 / agent_end -1——按信封 sessionId 归
   * 账，clamp ≥ 0；归零删条目防会话退出残键）。聚焦位不参账：run 跨切焦时
   * start/end 恒落同一会话账——按事件时刻聚焦位分两路会跨路不对称（末路
   * end 被 clamp 吞致忙态永残留，07 件 7 判据勘正）。
   */
  private readonly inFlightBySession = new Map<string, number>();
  /**
   * 各会话「run 未终态而代理轮不在飞」的事件账——重试退避窗及其两翼（Wave 1a
   * 冷读闸清偿；与在飞净计数同族：按信封 sessionId 归账、聚焦位不参账）。在飞
   * 净计数只覆盖「代理轮在飞」段（agent_end failed 即减一），而 failed 之后 run
   * 并未终态——驱动侧保证 failed 后必随发收口信号（retry_wait_start 退避窗开
   * → retry_wait_end 全 outcome 收口，见 conversation/driver 重试腿）。账目形：
   * - failed 待收口：agent_end failed 置 null（持有至窗开或收口——窗开前一帧不翻闲）；
   * - 退避窗开：retry_wait_start 置 { attempt, maxAttempts, nextAt }（态③ 复原供数）；
   * - 续入待起跑：retry_wait_end resumed 置 null（孤儿 resumed——溢出续入无窗——
   *   同形；保持至下一 agent_start）；
   * - 清位：retry_wait_end aborted / exhausted（终态揭示）、agent_start、agent_end
   *   非 failed（防御位）。
   * 三处消费：① 件 7 进度态判据（trackProgress——退避窗在账的会话亦忙：进度
   * 序列、footer 教学提示门控、空态引导第四门同律不翻闲）；② 任务门判据
   * （focusedTaskRunning——R27「任务进行中」= run 未终态，读事件账不读呈现态）；
   * ③ 切焦往返时任务行态③ 复原（onRepaint 重建任务行——只读在飞计数会把退避窗
   * 内的会话重建成闲态，退避窗随切焦丢失）。
   */
  private readonly retryWaitBySession = new Map<
    string,
    { attempt: number; maxAttempts: number; nextAt: number } | null
  >();
  /** 进度态上次写出（忙闲迁移门——同态静默，周期重发归保活自持） */
  private progressBusy = false;

  /* ---- 桌面通知态（挖掘 36 轮 notify-osc9——07 §4.1 件 7 第三写点） ---- */
  /**
   * 终端焦点位（DECSET 1004 应答 CSI I/O 维护）：缺省聚焦（乐观律——
   * codex 同参：应答未到前不发伪通知）。主/副屏两解码器共指本位（换防
   * 无盲窗）。
   */
  private terminalFocused = true;
  /**
   * 通知路由解析器（构造期由 desktopNotify/notifyEnv 铸闭包；**每次发送现调**
   * ——R13 发送时读环境不缓存启动期快照）：null = 通道关闭（enqueueNotice 恒零
   * 账、osc.notify 恒零写——缺席注入律）。
   */
  private readonly notifyConf: NotifyRouteResolver | null;
  /**
   * 触发档白名单集（构造期由 notifyTriggers 铸）：null = 缺席档 = 四档全集
   * （不滤——缺席注入律）；Set 形按档滤（空集 = 显式全静默）。档位判断单点
   * 在 enqueueNotice（载波关短路优先级先于档位判断——两维分立）。
   */
  private readonly notifyTriggersSet: ReadonlySet<NotifyTrigger> | null;
  /** 通知时机条件（R73——缺省 unfocused；always 短路聚焦弃律） */
  private readonly notifyCondition: NotifyCondition;
  /** 「该会话仍有后继工作」附加探针（R73 空闲才响铃——goal 相位等；缺席 = 只看在飞净计数） */
  private readonly noticeBusyProbe: ((sessionId: string) => boolean) | undefined;
  /**
   * 同窗合并账（250ms 窗）：审批／提问（优先级 1）压过轮完成（0）——低不覆盖高、
   * 同级后到覆盖先到（codex pending_notification 同律）；窗到点整条裁决（聚焦则弃
   * ——notifyCondition always 档例外）。trigger 位供「应答即撤账」定位提问档；
   * sessionId 位供「空闲才响铃」判同会话后继 run 在飞。
   */
  private pendingNotice: {
    readonly text: string;
    readonly priority: 0 | 1;
    readonly trigger: NotifyTrigger;
    readonly sessionId: string | null;
  } | null = null;
  /** 合并窗定时器句柄（null = 无在飞——首入起窗、窗内后续只改账不重挂） */
  private noticeHandle: unknown = null;
  /** 测试通知单调代号（R73——只增不复位，防旧排程回调串代；对标 config_panel.rs generation） */
  private notifyTestSeq = 0;
  /** 测试通知在飞代号（R73——单例门：非 null 即有排程在飞，重复触发不再排程；null = 空闲） */
  private notifyTestInFlight: number | null = null;
  /** 测试通知排程定时器句柄（stop 收口——与 notice 窗针分立） */
  private notifyTestHandle: unknown = null;
  /** 载波探测环境引用（R73 测试入口 Ghostty 聚焦提示——发送时读 TERM_PROGRAM 现值） */
  private readonly notifyEnvRef: NotifyEnv | undefined;
  /**
   * 轮完成预览单源（按 sessionId 归账）：message_end assistant 正文**整文**
   * （R73 起不预取首行——多行并入归 sanitizeNotifyText 整文归一 + 字素帽 200）；
   * agent_start 清 + 终态消费即清（「本轮」语义——陈摘要不跨 run）。
   */
  private readonly lastAssistantText = new Map<string, string>();
  /**
   * 失败原因预存账（按 sessionId 归账——与任务行持有档 pendingFailReason
   * 分立两账）：agent_end failed 时 errorMessage 预存（retry_wait_end 契约
   * 无原因字段）、retry_wait_end {aborted|exhausted} 消费即清、agent_start 清。
   */
  private readonly noticeFailReason = new Map<string, string>();

  /* ---- 主题态（批 10g——07 R2 三档色域 + 语义键 + OSC 11 自动明暗；/themes 批运行时切档扩） ---- */
  /** 主题档（auto = start 时 OSC 11 探测裁定；显式内置档短路；自定义名探测照开）——/themes 选定可运行时改 */
  private themeSetting: ThemeSetting;
  /** 动效门单值（挖掘 35 轮 B2+B4——false = tick 定时器不摆 + taskLine 禁用形） */
  private readonly animationsEnabled: boolean;
  /** `/sessions` 切换器视图密度持久态镜像（R174——ctrl+o 切换成功同步更新供同进程重开） */
  private sessionPickerView: UiSessionPickerDensity;
  /** `/sessions` 切换器视图密度写盘回调（R174——settings.json sessionPickerView 写盘） */
  private readonly onSessionPickerViewChange:
    ((view: UiSessionPickerDensity) => boolean | Promise<boolean>) | undefined;
  /** 收尾行时刻段时制（R29/spec-95——选项注入 ?? 系统探测，构造期定格） */
  private readonly hourCycle: ClockHourCycle;
  /**
   * 自定义主题覆盖表（/themes 批）：theme 值为自定义名时在场——OSC 回执按
   * 探测基板重合成（overlayBoard 单源）；null = 内置形。运行时切档可改。
   */
  private customOverlay: PartialSemanticPalette | null;
  /** 色域档（构造期一次探测——env 注入面，渲染路径零探测） */
  private readonly colorDepth: ColorDepth;
  /**
   * OSC 11 探测背景（界面美化役批⑦ R2 扩键注 + Wave 1b 冷读闸甲-2）：null = 探测
   * 未应答/缺席。背景混合键族经 terminalBgForTheme 门控，accent 256 档对比取色 /
   * selectionBg / shimmer 高光端直读本真值；切档与 terminalFg 同清。
   */
  private terminalBg: RgbChannels | null = null;
  /**
   * OSC 10 探测前景（Wave 1b 冷读闸甲-1——shimmer 族基色第二源）：null = 探测未
   * 应答/缺席（真彩档回退中性常量 (128,128,128)）。切档与 terminalBg 同清。
   */
  private terminalFg: RgbChannels | null = null;
  /** 当前主题（构造期解析 auto 先 dark；probe 回执换装走整体换引用） */
  private theme: ResolvedTheme;
  /**
   * 键位注册表（批 10i R5 基座 + 10k 用户覆盖接线）：Keymap 构造受理覆盖 +
   * 四形拒载（rejections 观测面呈报——拒载键不生效但点名可见）；
   * keyText 单源下装 transcript（思考标签提示等显示面随册取键名）
   */
  private readonly keymap: Keymap;
  /**
   * TUI 本地命令族（07 §4.1 命令面增补批——/exit 批退出词扩编为通用族）：
   * 提交路由在通道命令分发前按词干拦截（注入缺席 = 空表零扰动）。
   */
  private readonly localCommands: readonly TuiLocalCommand[];
  /**
   * 档位段 pull 闭包（批B→V-4 注⑪② 三行栈）：null 子段独立缩位（诚实
   * 缺席）；低频锚（rebuildFooter）现拉缓存——fold 不进渲染期；sandboxDanger
   * 标记供行1 模式槽 error 警示色判据。
   */
  private readonly footerTiers:
    | (() => { mode: string | null; thinking: string | null; sandbox: string | null; sandboxDanger?: boolean })
    | undefined;
  /**
   * 会话累计段 pull 闭包（注⑪②——行1 `累计 N` 供数）：渲染期活拉
   * （sessionSpentOf 聚合读面——O(1) 频拉无害）；零耗缩位。
   */
  private readonly footerSessionSpent: (() => number) | undefined;
  /** 目录槽 pull 闭包（注⑪③——行2 首槽）：低频锚缓存（切焦 cwd 漂移随 onRepaint 重拉） */
  private readonly footerCwdLabel: (() => string) | undefined;
  /** git 根 pull 闭包（注⑪③——行2 ⎇ 槽）：git IO 只进 refreshFooterGit 低频锚 */
  private readonly footerGitRoot: (() => string) | undefined;
  /** 行1 模型短名缓存（注⑪②——id 尾段；setFooterModel 活写，ctrl+p 联动回迁） */
  private footerModelShort = '';
  /** 行1 模式词缓存（rebuildFooter 低频锚拉 tiers.mode——modeShortWord 装配侧换词〔按档 × 策略对取〕） */
  private footerMode: string | null = null;
  /** 行1 思考短词缓存（rebuildFooter 低频锚拉） */
  private footerThinking: string | null = null;
  /** 行2 沙箱原词缓存（rebuildFooter 低频锚拉——原词表示，SANDBOX_MODE_SHORT） */
  private footerSandbox: string | null = null;
  /** 行1 模式槽警示档缓存（tiers.sandboxDanger——danger 档 error 色，按档取、不看审批策略） */
  private footerModeDanger = false;
  /**
   * shell 直达态缓存（47 轮件 B——syncShellMode 翻转守卫）：modeDanger 是
   * setFooter 快照值非供数器，态翻转必须触发 rebuildFooter（不能只活算
   * instrumentSlots 词——色档位在 seg 快照）。
   */
  private shellModeOn = false;
  /**
   * 模态编辑指示词缓存（39 池 P4·L——syncModalCursor 对账位）：null = 关
   * （零占位）；'-- 普通 --' / '-- 插入 --' / '-- 操作 --' 三词。态去抖单源
   * 在模态层（同指示态零发），此处再对账（同词零重建零字节）。
   */
  private modalIndicatorCache: string | null = null;
  /** 行2 目录短名缓存（rebuildFooter 低频锚拉 cwdLabel 闭包） */
  private footerCwd = '';
  /** 行2 ⎇ 支名@短哈希缓存（refreshFooterGit 低频锚——'⎇ dev @a1b2c3d' 单源 buildFooterGitSuffix 拼形：⎇ 支名两侧空格 + @ 记形随单源 + 统计段命中追加） */
  private footerGitSuffix = '';
  /**
   * ⎇ 槽统计段缓存（挖掘 39 轮件 II——` +N −M` 追加段）：键 = `${cwd} ${shortHash}`
   * → 统计文本（null = 缺席负缓存——失败/双零同键不重试直到键变）；**回执只写
   * 缓存永不动 suffix**（呈现走 buildFooterGitSuffix 当前键查缓存——同 cwd
   * checkout 竞窗下旧 HEAD 回执结构性不虚报）。
   */
  private readonly branchStatsCache = new Map<string, string | null>();
  /** 统计腿单飞旗（在途不叠发；回执 finally 清位后 refreshFooterGit 重检收敛） */
  private branchStatsInFlight = false;
  /**
   * 上下文三件套供数（注⑪②——E-4 context_usage turn 收口随发）：used/
   * max 双可选（缺席 = 未知不显示）；切焦清位（首轮前整段缺席律 per
   * focus）；流中平滑 = settled + 估值器（contextStreamLive 门控——见其注）。
   */
  private contextUsedTokens: number | null = null;
  private contextMaxTokens: number | null = null;
  /**
   * 上下文流中平滑门控（注⑪②）：assistant 流式窗内开（message_start/update
   * 置）、message_end 真值收口关——关位显示 settled 纯值，防 context_usage
   * 落账后估值器残值叠加双计（turn 间工具相位的长窗 overshoot）。
   */
  private contextStreamLive = false;
  /**
   * 速度段呈现抑制标记（注⑪②——批C 诚实缺席律**呈现面**专属）：aborted/
   * failed 终态置真（行1 速度段缩位），completed/新 run/切焦清账复位；观
   * 测面 speedView 保持 raw（G5-#10 契约——呈现缺席 ≠ 数据缺席）。
   */
  private speedSuppressed = false;
  /**
   * 速度槽显示缓存（E 件——SPEED_SLOT_REFRESH_MS 节流）：500ms 窗内速度
   * 供数值变而显示持旧（供数层照常现算——getter 每帧现拉零降频）。相位键
   * （流中 stream / settled）随缓存存——相位切换即判失效强制刷新；速度
   * 缺席（null——亚秒/零 token 诚实缺席）就地清缓存（再现在场即刷新）；
   * resetUsage 连清（新 run 首帧刷新）。
   */
  private speedDisplayCache: { text: string; phase: 'stream' | 'settled' } | null = null;
  /** 速度槽显示缓存落账时刻（节流窗判定——注入钟） */
  private speedDisplayAt = 0;
  /**
   * 轨道 A 计数显示缓存（流式节拍律批①——L220 ①「计数显示缓存」；L279 对端注）：
   * 本轮 token 计数（任务行尾段 + R80 隐藏期 footer 尾注）与底栏行 1 上下文槽呈现读数
   * （已用值与剩余百分比同源）的显示缓存项——两呈现读数改读本缓存；供数层
   * （turnEstimator.onUpdate / contextUsedNow）不降频，/usage 与阈值告警直读现算值。
   * 采样模式（动效开 + 注入调度）走「窗内覆写暂存、窗满由 tick 冲出」；相位切换与终态
   * 立即失效（置 null——读位现算）。null = 未缓存（读位首读现算并落缓存）。
   */
  private countDisplay: CountDisplayText | null = null;
  /** 计数显示缓存采样位（轨道 A——窗长取参数表；等值判 = 两段文本全等） */
  private readonly countSampler: OverlaySampler<CountDisplayText>;
  /**
   * 教学提示门控三态位（V-3 注⑦② + 07 §4.1 教学位扩双态注 2026-10-05）：
   * 'off' 非空稿或应答窗；'idle' 空稿闲态（`? 快捷键`）；'busy' 空稿忙态
   * （「输入仍可用」教学——忙态恰是空稿可输入的教学窗）。syncFooterHint
   * 翻转才重建（缓存短路——编辑器每键消费后/agent 起停锚对账，未翻转零重画）。
   */
  private footerHint: 'off' | 'idle' | 'busy' | 'leader' | 'backtrack' | 'ask' | 'transcript' | 'shortcuts' = 'off';
  /**
   * 离底提示文案（B6 协调者补充项 (k)——owned 离底浏览态由 footer 行 2 教学位承载
   * `driver.transcriptInteraction.footerText`；底随态零变化）。`'transcript'` 态在场时取本值。
   */
  private transcriptFooterText = '';
  /**
   * 主题修订号（R111——07 篇 L211 / L219 / L368 翻档前移）：每次换装递增，随 `TranscriptRowSource`
   * 下发；owned 块级布局缓存键含修订号——递增即逐出重排（inline durable 已交 scrollback 不回改）。
   */
  private themeRevision = 0;
  /**
   * esc esc 回溯 prime 位（R10——2026-12-02 TUI 对标 Codex 批 07 §4.1 L245 翻档注；
   * codex tui/src/app_backtrack.rs:65 `primed` 布尔同形）：闲态空稿首 Esc 置位 +
   * footer 教学位提示；**无时限**——由任何非 Esc 键 / 稿件变更 / 切焦 / 浮层 /
   * 应答窗 / 忙态解除（codex app/input.rs:779「任何非 Esc 键取消 prime」同律；
   * 规范「复用 escapeWindowMs 窗」措辞在裸 ESC 需判定窗的终端上人手不可达——
   * 取 Codex 实况形，歧义已报）；窗内二击 = 派发 /history 且下次 openHistory 开屏
   * 即进 fork 选择态（forkSelectOnNextHistory 旗）。
   */
  private backtrackPrimed = false;
  /** 下次 openHistory 开屏即进 fork 选择态（esc esc 二击 → 核侧 /history 扇出回本件） */
  private forkSelectOnNextHistory = false;
  /**
   * 空态引导门控位（07 §4.1 空转写态注 2026-10-05）：零块（快照空 + 无裁块
   * 前史）× 空稿 × 闲态 × 非等回声窗 → 主屏转录区呈引导；syncEmptyGuide
   * 翻转才推屏（缓存短路零重画——与 footerHint 同形单源对账模式）。
   */
  private emptyGuideOn = false;
  /**
   * 等回声抑制位（空态引导闪现防线——07 §4.1 空转写态注落码定值）：提交清
   * 稿瞬间块集仍零，用户块回声信封（host 契约必达）到达前引导会闪现一帧；
   * 提交键在编辑器清稿**前**置位（routeEvent 层④尾——清稿 change 先于
   * onSubmit 到达，事后置位拦不住），回声落地（块集非零）或再键入（非空
   * 稿）复位。'/' 起草稿走命令族（无用户块回声）不置位——命令清稿后引导
   * 复现是正确终态。切焦即新观察窗（2026-10-06 修）：onRepaint 的 sessionId
   * 与前次不同 = 切焦——本位无条件清账（旧焦在途稿件不携带，新焦空会话引
   * 导即时在场）；同焦 refresh 重画维持条件复位（见 onRepaint 分治注）。
   */
  private awaitingEcho = false;
  /**
   * 瞬时行落地门（空态引导第四门——07 §4.1 空转写态注落码定值）：任何瞬时行
   * （notify / 任务收条 / 摘要行——当场档与保全档同律）在零块态落屏即收引导
   * 不沉底追画——瞬时行推进 durable 末，引导逐次随底重画即逐次下潜、触区底
   * 即滚（durable 账漂移族——多行 notify 回执不漂账锁抓获形）。权威清点
   * （onRepaint/handleResize）重置为清点量：rescued 空 = 重建后转录区纯净，
   * 引导按门复现。置位锚 = flush 瞬时 op 直写位 + appendTransientCapped
   * （重放/排空共通收口路——replayTransients 全系经此）。
   */
  private transientLanded = false;
  /**
   * footer 门控位（挂载解挂批 2026-09-15 显式化）：footer 选项注入在场才开
   * 常驻段——注入缺席 = 状态行旧形零扰动。
   */
  private readonly footerEnabled: boolean;
  /** 流式帧字节帽（选项注入面——缺省 STREAM_FRAME_BYTE_CAP 生产定值 256KB） */
  private readonly streamFrameByteCap: number;
  /** 瞬时行保全账帽（选项注入面——缺省 LANDED_TRANSIENT_CAP 生产定值） */
  private readonly landedTransientCap: number;
  /** git 只读查询注入（挖掘 39 轮件 II——⎇ 槽统计腿；undefined = 腿缺席零行为变） */
  private readonly gitQuery: GitQuery | undefined;
  /** 原生剪贴板执行器注入（挖掘 40 轮件 A——第⓪层腿；undefined = 腿缺席零行为变） */
  private readonly nativeClipboardSpawn: NativeClipboardSpawn | undefined;
  /** 剪贴板图片读器注入（TUI 剪贴板图片直贴批；undefined = ctrl+v 键不劫持零行为变） */
  private readonly clipboardImageReader: ClipboardImageReader | undefined;
  /** 读链平台支持回执查询（56 轮件 1a；缺省闭包调时读 process 现值） */
  private readonly clipboardImageUnsupportedReason: () => string | null;
  /** 图片受理缝注入（TUI 剪贴板图片直贴批；undefined = ctrl+v/路径变体面两路整体关） */
  private readonly imageIntake: ((images: readonly ClipboardImagePayload[]) => readonly ImageRefContent[]) | undefined;
  /** `@` 提及图片直贴根（R52——聚焦工作区根取值器；缺席 = 相对路径图片不直贴） */
  private readonly mentionImageRoot: (() => string | undefined) | undefined;
  /** `$name` 技能提及提交前解析钩（R49；缺席 = 原样送模型） */
  private readonly resolveSkillMentions: ((text: string) => SkillMentionResolution | null) | undefined;
  /**
   * 已应用提及身份集（R63——补全应用位登记：插件类 `@<label>` / 技能类 `$<name>`；
   * 渲染时经 editor.setMentionTokens 注入视图着 accent，文件提及不入集）
   */
  private readonly appliedMentions = new Set<string>();
  /**
   * 暂存图清单（读得图受理铸形后、提交消费前的驻留位）：稿面 `[图片]` 占位行
   * 是其可见代理——提交期占位行计数 × 本清单长度取小定附图数（占位行删除/撤销
   * 即解除挂附）；每提交清账不跨提交滞留。归属（Wave 1 整分支冷读闸第二轮
   * ——暂存图归属律）：图属于「真实草稿」而非「稿面上正显示的东西」，离开
   * 历史浏览 / 回搜态而未回到进入前的草稿即清账（reconcileYieldExitStagedImages）。
   */
  private stagedImages: ImageRefContent[] = [];
  /**
   * 清稿暂存图单槽（Wave 1a 冷读闸清偿——R26 ⑤「清稿是可撤销的编辑事务」×
   * 暂存图账）：稿被**可逆清空**（ctrl+c 清稿 / redo 回空——非提交清）时暂存图
   * 随稿入槽、账面清零；撤销帧（前帧空 → 新稿非空且 canRedo——见
   * reconcileClearedDraftImages）把槽回填账面，使「清稿 → undo → 提交」与原稿
   * 提交同义（图随行、占位被剥）。单槽：只在清空帧与紧随其后的撤销帧之间有
   * 效——期间任何其他编辑帧即弃（手敲 `[图片]` 字面不回填：新编辑步弃 redo
   * 域、canRedo 为假）。null = 槽空。
   */
  private clearedDraftStagedImages: ImageRefContent[] | null = null;
  /**
   * 清稿单槽随槽记录的被清稿全文（Wave 1a 冷读闸第二轮）：撤销帧回填须
   * 「现帧全文 === 被清稿」——历史浏览态下清稿时被清的是史目稿而非带图原稿
   * （见 reconcileClearedDraftImages 清空帧判据），撤销复原出的稿若不是记录
   * 稿即不得回填。null = 槽空。
   */
  private clearedDraftText: string | null = null;

  /**
   * 按会话分账的草稿账（R35 切焦草稿分账——2026-12-02 TUI 对标 Codex 批 07
   * §4.1 L253 批注；codex tui/src/app/session_picker.rs:1-21 capture_session_inputs
   * 按线程存输入态）：onRepaint 检出 focusSwitched 先存旧焦（真实草稿快照〔文本
   * + 光标 + 粘贴登记——model.captureDraft〕+ 暂存图）再还原新焦（无则清稿；空
   * 态引导对账随后）。清账位 = 清稿动作（ctrl+c）/ 会话删除（openSessions onDelete
   * 包装位 + 墓碑）；`/new` 新会话无账自然空稿、旧会话稿经切焦入账；fork 种子稿
   * 落在新焦（切焦先于 seed——registry.focus 内 repaint 同步到达）。应答窗草稿
   * 不属本车道（inputAsk 在场切焦不动稿——R37 独立快照）。
   */
  private readonly sessionDrafts = new Map<
    string,
    { readonly draft: EditorState; readonly stagedImages: readonly ImageRefContent[] }
  >();
  /**
   * 已删会话墓碑（R35——经本面删除回调落定的会话 id）：其后焦点清空触发的切焦
   * 不再为其存账（删除聚焦会话 → openStartupSessionFor 切焦的 repaint 会把空稿
   * 之外的残留状态当草稿存——墓碑拦截）。
   */
  private readonly deletedSessionIds = new Set<string>();
  /**
   * 换稿守卫位（R35 × 清稿暂存图单槽——Wave 1a 冷读清偿引入的帧式对账
   * reconcileClearedDraftImages / reconcileStagedImageMarkers 在换稿帧让位：
   * 「A 有稿带图 → B 空稿」的换稿若被判成「可逆清稿帧」会把 A 的图移入单槽
   * 并清账，随后按会话存账即读到空账——图静默丢失。守卫期内换稿帧既不入槽
   * 也不回填、不重发补全；imageMarkerFrameText 随换稿重同步）。
   */
  private draftSwitching = false;
  /**
   * 正在清除历史浏览态史目稿的一次性旗（Wave 1b 冷读闸乙-3）：handleInterruptKey
   * ⑤ 在 clearDraftToHistory() 之前捕获 `model.isBrowsingHistory()`（setText('')
   * 会先退浏览态再发 change，回调内再读已恒假）；为真时 reconcileClearedDraftImages
   * 一律不入清稿单槽只清账（即便史目正文含手敲 `[图片]` 独立行亦不回填原稿陈图）。
   * Wave 1 整分支冷读闸第二轮起同一 change 帧先经暂存图归属律离场清账（见
   * reconcileYieldExitStagedImages——浏览态离场且现文为空稿 ≠ 让位前草稿），本旗
   * 维持为镜像防御位（对账不达时账面仍不入槽）。
   */
  private clearingBrowsingHistory = false;
  /**
   * 占位行对账上一帧全文（57 轮件③修B）：编辑器每变必经 onChange 单源滚帧
   * ——与现帧差分定位「被删除的占位行」位次，从暂存清单弹除对应图（占位行
   * 是图的可见代理，删占位即解除挂附）。构造期空稿起帧（首帧零 diff）。
   */
  private imageMarkerFrameText = '';
  /**
   * 让位前草稿留底（暂存图归属律——Wave 1 整分支冷读闸第二轮）：编辑器进入
   * 历史浏览态 / 回搜态之前最后一份**真实草稿**的全文。离场帧（上一帧在让位
   * 态、本帧不在）以「现文 === 本留底」判是否回到了进入前的草稿——相等保留
   * 暂存图，不等即原稿已弃、清账。每个非让位帧滚为现文；构造期空稿。
   */
  private draftTextBeforeYield = '';
  /** 上一帧是否处于让位态（历史浏览态 / 回搜态）——离场帧判据的前件 */
  private prevFrameYielded = false;
  /**
   * 让位前草稿所属暂存图的**身份集**（归属律清账射界）：首入让位态那一帧账面
   * 全体的浅拷贝——离场清账只清这一集，按对象身份比对。让位期间新贴的图不在
   * 集内（浏览史目时 ctrl+v 贴图：占位入稿帧即离场帧，新图若被连坐清掉则提交
   * 只剩字面占位——清偿自检探针实红）；贴图入口对齐账面时原稿旧图已被修裁掉
   * 的形，身份比对亦不误伤新图。
   */
  private yieldOwnedImages: readonly ImageRefContent[] = [];
  /** ctrl+v 读链在飞位（防重入——异步读期同键再按零响应） */
  private pasteImageInFlight = false;
  /** 进程信号 seam（挖掘 41 轮件 III——真挂起 SIGTSTP/SIGCONT；缺省真 process 封装） */
  private readonly processSignals: ProcessSignalsSeam;

  constructor(io: TerminalIO, options: TuiBackendOptions = {}) {
    this.io = io;
    this.sessionId = options.sessionId ?? 'main';
    this.onSubmit = options.onSubmit;
    this.preflightSubmit = options.preflightSubmit;
    this.onInterrupt = options.onInterrupt;
    this.onFocusSession = options.onFocusSession;
    this.sessionTitleOf = options.sessionTitleOf;
    this.onQuit = options.onQuit;
    this.countRunningTasks = options.countRunningTasks;
    this.onModelCycle = options.onModelCycle;
    this.onModeCycle = options.onModeCycle;
    this.onReasoningEffortStep = options.onReasoningEffortStep;
    // 缺省闭包调时读 process.env（用户中途 export 新编辑器即时生效——import 时绑定会钉死启动快照）
    this.externalEditor = options.externalEditor ?? ((seed) => runExternalEditor(seed, process.env));
    this.tmuxSpawn = options.tmuxSpawn ?? defaultTmuxSpawn;
    // 统计腿 seam（39 轮件 II）：缺席不造真身——测试基线零真进程；生产装配显式传
    this.gitQuery = options.gitQuery;
    // 原生剪贴板腿 seam（40 轮件 A）：同律缺席不造真身——生产装配显式传真身
    this.nativeClipboardSpawn = options.nativeClipboardSpawn;
    // 剪贴板图片两 seam（TUI 剪贴板图片直贴批）：同律缺席不造真身——生产装配
    // 显式传真身（createClipboardImageReader / admitPasteImages 闭包）
    this.clipboardImageReader = options.clipboardImageReader;
    // 读链支持回执缝（56 轮件 1a）：缺省闭包调时读 process 现值——SSH 判先、
    // win32 返显式回执词（processSignals.platform 注桩面同理可测）
    this.clipboardImageUnsupportedReason =
      options.clipboardImageUnsupportedReason ??
      (() => clipboardImageReadUnsupportedReason(process.env, process.platform));
    this.imageIntake = options.imageIntake;
    this.mentionImageRoot = options.workspaceRoot;
    this.resolveSkillMentions = options.resolveSkillMentions;
    // 进程信号 seam（41 轮件 III）：缺省真 process 封装（真挂起生产路——
    // 自发 SIGTSTP + SIGCONT 订阅）；测试注入受控桩
    this.processSignals = options.processSignals ?? makeProcessSignals();
    this.shortcutsFooterCommand = options.shortcutsFooterCommand;
    this.onLeaderBranch = options.onLeaderBranch;
    this.dispatchCommand = options.dispatchCommand;
    this.lookupCommand = options.lookupCommand;
    this.localCommands = options.localCommands ?? [];
    this.todoFor = options.todoFor;
    this.scheduleFn = options.schedule ?? null;
    this.cancelFn = options.cancelSchedule ?? ((h) => clearTimeout(h as NodeJS.Timeout));
    this.now = options.now ?? Date.now;
    this.minFrameMs = 1000 / (options.fpsCap ?? DEFAULT_FPS_CAP);
    const escapeWindowMs = options.escapeWindowMs ?? DEFAULT_ESCAPE_WINDOW_MS;
    // 流式帧字节帽：注入面（测试小帽证降档路）缺席 = 生产定值 256KB
    this.streamFrameByteCap = options.streamFrameByteCap ?? STREAM_FRAME_BYTE_CAP;
    // 瞬时行保全账帽：注入面（测试小帽证 FIFO 裁旧）缺席 = 生产定值
    this.landedTransientCap = options.landedTransientCap ?? LANDED_TRANSIENT_CAP;
    // 件 7：title 基线（version 注入缺席 = 裸名）；外显件复用本件调度注入
    // （schedule 缺席 = 保活缺位——同步测试语义，与渲染合并同构）
    this.titleBaseline = options.version ? `berry-agent ${options.version}` : 'berry-agent'; // 空串同缺席归裸名（无尾随空格脏基线）
    // 桌面通知路由解析器（挖掘 36 轮 notify-osc9）：门缺席/'off' = 通道关（null）；
    // auto = 探测（TMUX 在场先走二级探针、无命中才 bel〔R13〕/ TERM_PROGRAM 五家
    // osc9）；明示 osc9/bel 直用——osc9 且 TMUX 在场 → DCS 包裹。探测**在发送时**
    // 读 notifyEnv 引用（不缓存启动期快照——R13）：闭包只捕获门与引用，路由每次
    // 发送现解析；tmux 位随 TMUX 在场性如实投影（明示 osc9 的包裹位同按发送时值）
    const notifyGate = options.desktopNotify ?? 'off';
    if (notifyGate === 'off') {
      this.notifyConf = null;
    } else {
      const notifyEnv = options.notifyEnv ?? {};
      this.notifyConf = () => {
        const route = resolveNotifyRoute(notifyEnv);
        return notifyGate === 'auto' ? route : { carrier: notifyGate, tmux: route.tmux };
      };
    }
    // 触发档白名单铸集（挖掘 37 轮）：缺席 = null = 四档全集不滤（旧装配零
    // 扰动）；在场铸 Set（空数组 = 空集 = 显式全静默——合法形非坏值）
    this.notifyTriggersSet = options.notifyTriggers === undefined ? null : new Set(options.notifyTriggers);
    // 通知时机条件下装（R73）：缺省 unfocused（settings notifyCondition 值域外已在读侧
    // 退缺省——装配注入恒合法值）；空闲探针可选注入
    this.notifyCondition = options.notifyCondition ?? 'unfocused';
    this.noticeBusyProbe = options.noticeBusyProbe;
    this.notifyEnvRef = options.notifyEnv;
    // 动效门（挖掘 35 轮 B2+B4）：单值注入（缺省 true）——osc 注意拍门（件 C）
    // 在构造位消费，须先于 osc 构造赋值；tick 定时器摆/不摆与 taskLine 禁用
    // 形两消费位在 start/装配尾
    this.animationsEnabled = options.animations ?? true;
    // 轨道 A 直通旗 + 活头覆盖采样位装配（流式节拍律批①）：节拍数值取参数表单源
    // （设计初值——真终端标定后回填），窗长经采样位构造参注入
    this.trackADirect = this.scheduleFn === null || !this.animationsEnabled;
    this.pacer = new StreamPacer({
      passthrough: this.trackADirect,
      params: STREAM_PACING_PARAMS,
    });
    this.headSampler = new OverlaySampler<string>({
      windowMs: STREAM_PACING_PARAMS.headMinDwellMs,
      passthrough: this.trackADirect,
    });
    this.labelSampler = new OverlaySampler<LabelPreviewEntry>({
      windowMs: STREAM_PACING_PARAMS.labelMinDwellMs,
      passthrough: this.trackADirect,
      equals: (a, b) => a.text === b.text && a.columns === b.columns,
    });
    this.countSampler = new OverlaySampler<CountDisplayText>({
      windowMs: STREAM_PACING_PARAMS.countDisplayWindowMs,
      passthrough: this.trackADirect,
      equals: (a, b) => a.turn === b.turn && a.context === b.context,
    });
    // 收尾行时制（R29/spec-95）：注入优先、缺席系统探测——构造期定格（同屏一致）
    this.hourCycle = options.hourCycle ?? detectHourCycle();
    this.osc = new OscDisplay(io, {
      baseline: this.titleBaseline,
      schedule: this.scheduleFn ?? undefined,
      cancel: this.cancelFn,
      // 注意拍动效门同源透传（件 C——挖掘 46 轮）：禁用形显形帧静态常驻
      animations: this.animationsEnabled,
      notify: this.notifyConf ?? undefined, // 通道关 = 定值缺席（osc.notify 恒零写）；在场 = 解析器形（每次发送现解析——R13）
    });
    // 主题基座（批 10g + /themes 批）：档位 + 色域构造期一次解析（显式内置档
    // 零探测；auto 先 dark 缺省、probe 回执换装；自定义名 = dark 基板 + 覆盖
    // 表合成、探测回执重合成换基板——「键级回退探测恒在」）；注入缺席缺省 =
    // dark@16 与批 10g 前 accent 字节同源——既有确定性测试零扰动
    this.themeSetting = options.theme ?? 'dark';
    this.customOverlay = options.customThemeOverlay ?? null;
    this.colorDepth = detectColorDepth(options.colorEnv ?? {});
    this.theme = resolveTheme(this.currentBoard(), this.colorDepth);
    // 浮层栈激活键守卫接注入钟（R94——1s 回退窗测试可控；缺省系统钟）
    this.stack.now = this.now;
    // 键位注册表（批 10i R5 基座 + 10k 用户覆盖）：settings keybindings 键
    // 透传——五形拒载 fail-loud（R161 ④ 增 printable-reserved；拒载弃该键回退缺省，
    // rejections 观测面呈报）
    this.keymap = new Keymap(options.keybindings);
    // 注：refreshChordTable() 延后至 this.driver 装配就位后调用（shortcutActionHandler('global.open-transcript')
    // 须读 this.driver.geometry.ownsScreen，否则构造期给该动作绑和弦即解引用 undefined 崩溃——PR-B F1-R3）
    // footer 三行栈供数闭包（批B→V-4 注⑪ 笔3）：注入缺席缩位（老形选项零
    // 扰动——既有测试不传新键常驻段不变）；模型短名自全形取尾段（modelShortOf）
    this.footerTiers = options.footer?.tiers;
    this.footerSessionSpent = options.footer?.sessionSpent;
    this.footerCwdLabel = options.footer?.cwdLabel;
    this.footerGitRoot = options.footer?.gitRoot;
    this.footerModelShort = modelShortOf(options.footer?.modelLabel ?? '');
    // footer 门控（R6 批 10k 承袭）：footer 选项注入在场才开常驻段；注入
    // 缺席 = 无 footer 状态行旧形（确定性测试基线零扰动）。git IO 低频锚
    // 首跑先于段集组装（⎇ 槽缓存入场）
    this.footerEnabled = options.footer !== undefined;
    if (this.footerEnabled) {
      this.refreshFooterGit();
      this.refreshFooter();
    }
    // 直播行集（批 10h/10i）：主题随构造定着——流式 markdown 直推档与定稿块同源；
    // 头卡随 sessionHeader 注入（R-7——缺席 = 无头卡旧形，构造期即定格首块）
    this.transcript =
      options.sessionHeader === undefined
        ? new LiveTranscript({ theme: this.theme, keyText: (id) => this.keymap.keyText(id) })
        : new LiveTranscript({
            theme: this.theme,
            keyText: (id) => this.keymap.keyText(id),
            header: options.sessionHeader,
            // 头卡血缘行取值位（R187）：闭包按调用时聚焦会话现读（切焦后重画即换行）
            ...(options.sessionLineageOf !== undefined
              ? { lineageOf: () => options.sessionLineageOf?.(this.sessionId) }
              : {}),
          });
    // 编辑器高度帽单点解析（批 10k 遗漏修）：显式注入帽（测试语义）恒尊注入
    // 值；缺席 = 帽公式单源按构造期几何解析（resize 随动见 handleResize；R69 起
    // inline 支 = Infinity 无显式帽——钳制承载面为固定区牺牲梯末位硬夹）
    this.fixedEditorCap = options.maxVisibleLines ?? null;
    this.editor = new Editor({
      onSubmit: (text, opts) => this.handleSubmit(text, opts),
      onChange: () => this.handleEditorChange(),
      // 提交帽拒绝反馈（件 B——挖掘 46 轮）：瞬时提示行 = 输入错误单源面
      //（「命令异常」error 同位先例）——三段式含出路句（07 §4.4 律二）
      onSubmitRejected: ({ cap, actual }) =>
        this.notify(`输入超长：当前 ${actual.toLocaleString()} 字符，上限 ${cap.toLocaleString()} 字符——删短后再发送`, {
          level: 'error',
        }),
      // 提交前门（2026-12-02 TUI 对标 Codex 批 R06 未识别命令 / R27 任务门）：
      // 入参 = 未 trim 展开原稿；拒 = 草稿全量保留不入册不回调（编辑器帽判
      // 同位同序——清稿后判则复原语义不成立）；判据与反馈行全归本闭包
      blockedSubmission: (draft, opts) => this.blockUnroutableCommand(draft, opts),
      // 提交预检三检（R60——07 §4.1 L253 批注）：在入史前判模型/凭证/图能力；
      // 拒形不入史、草稿与暂存图原地保留、notify error 指路（命令形与应答车放行）
      preflight: (expanded, images) => this.runSubmitPreflight(expanded, images),
      stagedImages: () => this.peekStagedImagesFor(this.editor.model.getExpandedText()).images,
      onPreflightRejected: (reason) => this.notify(reason, { level: 'error' }),
      // 呈现帽（R69 落码批）：inline 无显式帽 = Infinity——实得高归固定区牺牲梯末位
      // 硬夹；显式注入帽（测试语义）恒尊注入值
      // 帽模式（B6 冷读乙路 S6）：驱动装配前的构造期按装配决策同源判定——缺省装配看 screenModel
      //（owned 首帧即取 owned 帽，不瞬时置 Infinity）；注入工厂形待驱动就位后由 owned 首帧前的
      // renderFixed 重注收敛（start 的 owned 分支先量高后启动——零帧落在收敛前）
      maxVisibleLines:
        this.fixedEditorCap ??
        editorHeightCapForMode(this.io.size().rows, options.screenModel === 'owned' ? 'owned' : 'inline'),
      // 键位注册表注入（批 10k 遗漏修——此前缺注 = 用户覆盖对编辑器不生效，
      // Editor 自建缺省册与 backend 册两册分叉）；子编辑器（副屏搜索/导出行）
      // 经 viewer options 同册注入
      keymap: this.keymap,
      // 持久化史透传（B1）：缺席 = undefined 直落编辑器缺省（纯内存旧形）
      historySeed: options.history?.seed,
      onHistoryAdd: options.history?.onRecord,
      // 载密 argv 判别透传（61 轮件 C）：谓词经 options 位进（channels 不
      // import plugins——真源 isSecretArgvSubmission 由 host 装配注入）
      secretSubmission: options.history?.secretSubmission,
      // 入史净稿缝（56 轮件 1e——重发即真值律）：暂存在场的提交入史剥 `[图片]`
      // 占位行后净稿（图不随史重建——召回重发不携幻影占位词面；内存册 + B1
      // 持久镜像同源单值）；暂存空恒等（手敲 `[图片]` 词面零误伤）；编辑器在
      // 历史浏览态 / 回搜态恒等（Wave 1 整分支冷读闸第二轮——暂存图归属律：
      // 入史的是史目稿，原稿的暂存图不剥史目里的字面 `[图片]`；判据面见
      // netHistoryText）。onSubmit 不经本缝——提交流剥除单源仍在 consumeStagedImages。
      historyText: (text) => this.netHistoryText(text),
      // 弹回排队末条（47 轮件 A）：门序判据全归本闭包（编辑器只司键分发）
      onQueueEditLast: () => this.handleQueueEditLast(),
      // Tab 提交键（R25 ① Tab 分职）：入队判据与 `!` 直达稿例外全归本闭包
      // （编辑器只司键分发——提交本体经 editor.submit 回调单源）
      onQueueKey: () => this.handleQueueKey(),
      // 模态态翻转（39 池 P4·L）：footer 指示词重建 + DECSCUSR 光标形写出
      onModalChange: () => this.syncModalCursor(),
    });
    // 教学提示首画锚（V-3 注⑦②）：构造期空稿闲态即期翻转 footerHint
    //（refreshFooter 先行走 hint-off 基线——editor 就位后此处收敛真态）
    this.syncFooterHint();
    // shell 直达态首画锚（47 轮件 B——同位收敛：种子稿起头 `!` 构造期即态）
    this.syncShellMode();
    // 补全三件（R6 批 10j 异步形）：provider 路由单源 → 弹层纯落位面 → 防抖
    // 调度器居中编舞。query 闭包 fire 时自取编辑器现态（防抖窗内连打取最新
    // 态）；schedule 注入缺席 = 立即发（同步测试语义——既有确定性测试零扰动）
    this.autocompleteProvider = new CombinedAutocompleteProvider(options.autocomplete ?? {});
    this.popup = new AutocompletePopup(this.editor.model);
    // escape 关层联动（组 2 修「闪回」）：弹层消费 escape 关本轮时撤防抖窗 +
    // 作废在途——否则 kitty 轨 escape 即达即决后，20ms 窗内已武装的查询迟到
    // fire 会重开刚关的弹层
    this.popup.onDismiss = () => this.autocompleteCompleter.cancel();
    // Tab 即派发回调（R25 ① 例外——选中项携 dispatchOnTab 位〔/skills〕）：
    // 弹层已整 token 代换成命令全文并收层——此处走 editor.submit 既有提交路
    // （入史 / 帽 / onSubmit → 本地命令族拦截单源；codex slash_input.rs:289-308
    // 选中项即派发 + stage_selected_slash_command_history 同律）。
    // Enter 即派发回调（R38——2026-12-02 TUI 对标 Codex 批，07 §4.1 L211 键面定形
    // 批注「命令弹层有选中项时 Enter = 补全并执行」）同一闭包：与手敲命令同一条
    // 路由——提交帽 → blockedSubmission（R06 未识别 / R27 任务门 / R36 只读闸）→
    // 本地命令拦截 → dispatchCommand；受控命令被拒即草稿保留（berry 有意取舍——
    // codex 该路径先清稿再派发、被拒不保留）。弹层侧不另写门逻辑
    const dispatchCompletedCommand = (): void => {
      this.presetAwaitingEcho();
      this.editor.submit();
    };
    this.popup.onTabDispatch = dispatchCompletedCommand;
    this.popup.onEnterDispatch = dispatchCompletedCommand;
    // `@` 选中图片文件直贴钩（R52——2026-12-03 规范先行批 3a）：命中可读图片 → 清原
    // `@token` + 入暂存图 + 插占位行并跳过文本代换；读失败 / 非图片 / 帽满 / 受理缝
    // 缺席回退文本代换
    this.popup.onApply = (item, result) => this.tryApplyMentionImage(item.replacement, result);
    // 已应用提及登记（R63——插件类 `@<label>` 与技能类 `$<name>` 着 accent、文件提及不着）
    this.popup.onApplied = (item, result) => {
      const token = item.replacement.replace(/[ \t]+$/, '');
      if (token === '' || token.startsWith('"')) return;
      if ((result.route === 'mention' && item.kind === 'plugin') || result.route === 'skill' || item.kind === 'skill') {
        this.appliedMentions.add(token);
        this.editor.setMentionTokens(this.appliedMentions);
      }
    };
    this.autocompleteCompleter = new AutocompleteCompleter({
      query: (signal) => {
        const cursor = this.editor.model.getCursor();
        return this.autocompleteProvider.getCompletions(
          {
            lines: this.editor.model.getLines(),
            cursorLine: cursor.line,
            cursorCol: cursor.col,
          },
          signal,
        );
      },
      // 等待态供数（R51）：异步源在途先交付 pending 占位（应答窗 / 模态浮层 / 回搜态让位）
      pendingResult: () => {
        if (this.inputAsk !== null || this.stack.size > 0 || this.editor.isSearchingHistory()) return null;
        const cursor = this.editor.model.getCursor();
        return this.autocompleteProvider.describePending({
          lines: this.editor.model.getLines(),
          cursorLine: cursor.line,
          cursorCol: cursor.col,
        });
      },
      onResult: (result) => {
        if (this.inputAsk !== null) return; // 应答接管窗——迟到在途结果不落层
        if (this.stack.size > 0) return; // 模态浮层占焦窗——迟到在途结果不落层（死显残留防线）
        if (this.editor.isSearchingHistory()) return; // 回搜态（挖掘 31 轮 [3]）——稿件被预览占据、锚失效，迟到结果不落层
        this.popup.applyResult(result);
        this.touchFixed();
      },
      schedule: this.scheduleFn ?? undefined,
      cancelSchedule: this.scheduleFn !== null ? this.cancelFn : undefined,
    });
    // 任务状态行（界面美化役批 4——件 12 装配位；V-4 注⑪⑦ 翻档）：供数器
    // 全注入——run 级账（elapsed 整 run 口径：runStartedAt 起、重试续入不清
    // 零、终态才冻结 runEndedAt）/本轮 N（流中估值器 ⑥c 供数——零 token 形
    // 缺席缩位）/keyText 单源中断提示（escape 居首 → ESC 显示名）/注入钟。
    // 速度段退役（注⑪⑦——速度面归行1 笔3 speedView 消费）。状态变更即触
    // 固定区重画。（须早于 injectTheme——主题注入位消费 taskLine.setTheme）
    this.taskLine = new TaskStatusLine({
      // 浮层等待期不计（挖掘 31 轮 [8]——审批等待计时暂停批）：终点取值序
      // runEndedAt（终态冻结）→ elapsedPauseAt（浮层暂停锚）→ 墙钟；分母扣
      // 累计暂停墙钟 elapsedPausedMs
      elapsedMs: () => {
        if (this.runStartedAt === null) return null;
        const end = this.runEndedAt ?? this.elapsedPauseAt ?? this.now();
        return end - this.runStartedAt - this.elapsedPausedMs;
      },
      turnTokensText: () => this.turnTokensText(),
      interruptHint: () => {
        if (this.resubmitHintActive) return '正在中断并立即发送';
        if (this.queueGroups.steer.length > 0) return '按 esc 中断并立即发送';
        const key = this.keymap.keyText('global.interrupt');
        return key === '' ? '' : `按 ${displayKeyName(key)} 取消对话`;
      },
      now: () => this.now(),
    });
    this.taskLine.onChange = () => this.touchFixed();
    // R80（终裁 3 乙案两全）：任务状态行因流式尾在场隐藏期，「本轮 N」实时读数
    // 临时挪到 footer 行 1 尾注位（streamingTurnUsage——footer 缺席旧形同承接）
    this.statusLine.setStreamingTurnUsage(() => this.streamingTurnUsageText());
    // 动效门下装（挖掘 35 轮 B2+B4——禁用形转轮退静态符；早于首 render）
    this.taskLine.setAnimations(this.animationsEnabled);
    // 活动指示样式下装（R21——settings activityIndicator 键铸值；缺省 bullet；早于首 render）
    this.activityIndicatorStyle = options.activityIndicator ?? 'bullet';
    this.taskLine.setActivityIndicatorStyle(this.activityIndicatorStyle);
    // `/sessions` 切换器视图密度（R174——settings sessionPickerView 键铸值与写盘回调）
    this.sessionPickerView = options.sessionPickerView ?? 'normal';
    this.onSessionPickerViewChange = options.onSessionPickerViewChange;
    // 后台任务面板（界面美化役批6）：jobs 注入缺席 = 段缺席零变化；本地钟
    // 注入（时长基准——测试确定性）；须早于 injectTheme（主题注入位消费）
    this.jobsSource = options.jobs;
    // 排队常驻面板（2026-10-05 ZCode TUI 对标批）：queueFor 注入缺席 = 段缺席零变化
    this.queueFor = options.queueFor;
    this.queueGroupedFor = options.queueGroupedFor;
    this.onInterruptAndResubmit = options.onInterruptAndResubmit;
    // 弹回排队末条（47 轮件 A）：注入缺席 = 功能关
    this.queuePopLast = options.queuePopLast;
    // shell 直达（47 轮件 B）：注入缺席 = 诚实拒（/exit onQuit 缺席形同律）
    this.runDirectShell = options.runDirectShell;
    // goal 持续态数据源（件 G）：缺席 = 两呈现位零扰动；归一 null/undefined
    // 返值为空数组（供数器恒返数组——类字段契约收窄，帧首拉取零再判）
    const goalSource = options.goalStatus;
    this.goalStatus = goalSource !== undefined ? () => goalSource() ?? [] : undefined;
    // 审批决策折面数据源（挖掘 31 轮 [1]）：缺席 = 重建路零决策行（直播腿不受影响）
    this.approvalDecisionsSource = options.approvalDecisionsOf;
    // todo 快照读面（挖掘 35 轮 B8）：缺席 = 快照块零变化（两路同判此位）
    this.todoSnapshotsSource = options.todoSnapshotsOf;
    // 模型切线读面（挖掘 52 轮件 B）：缺席 = 重建路切线块零变化（直播腿不受影响）
    this.modelChangesSource = options.modelChangesOf;
    this.noticesSource = options.noticesOf;
    this.reviewsSource = options.reviewsOf;
    this.sessionOriginOf = options.sessionOriginOf;
    this.jobPanel = new JobPanel({ now: () => this.now() });
    this.injectTheme(); // 构造期注入（accent 派生样式定值；重画归 start 首帧）
    // 浮层开/关两触点：重绘请求 + 注意态对账（件 C——stack 尺寸迁移即 sync；
    // 开层单源 = activateAskLayer 的 stack.open，关层经句柄 close）
    this.stack.onChange = () => {
      this.touchFixed();
      this.syncAttentionTitle();
    };
    // 屏幕驱动装配（B1——tui-screen 设计稿 §2.3 `ScreenDriver` 接缝）：
    // MainScreen + 自持输入管线 + 进出场模式串 + 两档硬退钩（含 R74 ED 0 +
    // N4 R75 exitDiagnostic）+ AltScreenHost 统一由 InlineDriver 持有。
    // 节律门 = 注入调度在场 && 动画开（43 轮件 B——同步直出 / 关动画档零节拍）。
    // B4：注入视图栈读面——驱动内 `BottomArea` blitter 据 R-b / R-c / R-d 三态分诊落位
    // （inline 折算下视图仍走编排层承载段，弹层在栈非空时按 R-f 强制 hidden）。
    // 驱动工厂（B6）：缺席 = InlineDriver（B1 装配形原样——固定区初始高 4 + 节律门同原）；
    // owned 装配经 options.driver 注入——同一接线回调面（视图栈读面 + readOnlyView 两位两驱动同吃）
    const assembleDriver: ScreenDriverFactory =
      options.driver ??
      (options.screenModel === 'owned'
        ? (driverIo, driverOptions) => new OwnedDriver(driverIo, driverOptions)
        : (driverIo, driverOptions) =>
            new InlineDriver(driverIo, {
              ...driverOptions,
              fixedHeight: 4,
            }));
    this.driver = assembleDriver(io, {
      viewStack: this.stack,
      readOnlyView: () => this.focusedSessionParentOwned(),
      // B6 冷读乙路 S7：起屏聚焦会话 id 随装配注入——owned 首帧记录直接挂该会话（不落占位孤儿记录）；
      // inline 驱动不消费本位（零行为变化）
      initialSessionId: this.sessionId,
      schedule: this.scheduleFn,
      cancelSchedule: this.cancelFn,
      now: this.now,
      fpsCap: options.fpsCap,
      escapeWindowMs,
      exitDiagnostic: options.exitDiagnostic,
      writeDiagnostic: options.writeDiagnostic,
      onEvent: (ev) => this.routeEvent(ev),
      onOsc: (data) => this.handleOscReply(data), // OSC 10/11 应答上抛（批 10g——显式档回调内短路）
      onFocus: (focused) => {
        this.terminalFocused = focused; // 通知门控焦点位（notify-osc9——主屏与副屏解码器同指同位）
        // B6：owned 下失焦 → 弹层 hidden / 占位符降档（R-f / R70 的 `unfocused` 声明位）须落帧；
        // inline 的 SurfaceOptions 折算不消费 unfocused（零行为变化——不请帧）
        if (this.driver.geometry.ownsScreen) this.touchFixed();
      },
      onResize: () => this.handleResizeEvent(),
      onStartEnter: () => {
        this.osc.setTitle(this.titleBaseline); // 件 7：起屏基线 title（OSC 0——值缓存首写）
        if (this.probeActive) {
          this.io.write(OSC_COLOR_QUERY + THEME_CHANGE_ENABLE);
        }
      },
      onResumeEnter: () => {
        // OSC 10 + 11 重查（七役扫描批 A3 + 甲-1）：挂起窗通知丢弃的复起补偿
        if (this.probeActive) this.io.write(OSC_COLOR_QUERY);
      },
      onStopLeave: () => {
        if (this.probeActive) this.io.write(THEME_CHANGE_DISABLE);
      },
      onStopRestore: () => {
        this.osc.restore(); // 件 7：复原两写点（title 基线 + 进度清零）+ 保活停针（落在 pause/raw 之前）
      },
      onExitProbeClose: () => {
        if (this.probeActive) this.io.write(THEME_CHANGE_DISABLE);
      },
      onExitOscRestore: () => {
        this.osc.restore(); // 件 7：硬退复原两写点（title 基线 + 进度清零）
      },
      onBeforeHardExit: () => {
        this.running = false;
        this.altHandle = null;
        this.pickerHandle = null;
        this.pickerView = null;
      },
      onFullSuspend: () => this.onDriverSuspended(),
      onFullResume: () => this.onDriverResumed(),
    });
    // 路由 chord 小层和弦表（B4 + Wave 8 R09 ①；F1-R3 移至 driver 装配就位后）：
    // leader 前缀键占用者与可派发和弦过滤形在 refreshChordTable 单源重算（构造期一次；rebindKeybindings 随动）
    this.refreshChordTable();
    // 空态引导置态锚（07 §4.1 空转写态注 2026-10-05）：构造期零块空稿即置
    // 态入队（driver 就位后——起屏首画随 start 驱达；requestRender 未启
    // no-op，op 在队候 flush）
    this.syncEmptyGuide();
  }

  /** TUI 恒有观众（07 §4.3 观众探针定值） */
  hasAudience(): boolean {
    return true;
  }

  /** 生命周期判定位（AltScreenPrimary 窄介面面：idle 未启 / running 持屏 / suspended 挂起 / disposed 终退） */
  get lifecycle(): 'idle' | 'running' | 'suspended' | 'disposed' {
    return this.driver.lifecycle;
  }

  /** 启动：驱动进屏（模式串 + raw + 硬退钩 + 输入订阅 + 清屏滚动区）+ 固定区首画 + 空态引导 */
  start(): void {
    if (this.running) return;
    this.running = true;
    // B6 owned：首帧就绪才进屏（设计稿 §2.5「首帧」）——行集与固定区先于 `driver.start()` 就位，
    // 驱动在 `engine.start` 后立即 `renderNow()` 出完整首帧（进屏到首帧之间零空白 tick）；
    // inline 维持原序（驱动先起屏清屏、固定区后落位）
    const ownsScreen = this.driver.geometry.ownsScreen;
    if (ownsScreen) {
      this.driver.present(this.rowsSource(), { now: this.now() });
      this.renderFixed();
    }
    this.driver.start();
    // 固定区首画**先于**空态引导首画（sweep23-件3）：构造期主屏预置 fixedHeight 4，
    // 真几何由 renderFixed 首次 setFixedLayout 落位——几何先定，引导缺席守卫按真几何裁决
    this.renderFixed();
    // 空态引导首画锚（07 §4.1 空转写态注 2026-10-05）：构造期已置态（syncEmptyGuide
    // 入队 present op），起屏清屏后驱动 flush 落画
    if (this.emptyGuideOn) {
      this.enqueuePresent();
      this.requestRender();
    }
    // 动效门（挖掘 35 轮 B2+B4）：禁用形 tick 定时器不摆——忙态零 80ms 自重排
    if (this.scheduleFn !== null && this.animationsEnabled) this.armTick();
  }

  /** 对称出屏：先置停再交驱动终退（在场副屏先收 + 模式串反序 + DECSTBM 复位 + raw 复原）+ 定时器与外显全收 */
  stop(): void {
    if (!this.running) return;
    // 贴底设置面板在场时终退（2026-12-13 冷读第 2 轮清偿 + 第 4 轮挂起闸补齐）：先收层并按常态
    // 几何落固定区——终端滚动转录模式下面板遮住的已定稿末段只在回填环里，须随收层重写回屏；
    // 否则随后的置停令已排帧作废，这段对话随 LEAVE_MAIN 后的 ED 0 清固定区一并消失在终端。
    // 挂起态（副屏 / 外编 / ctrl+z 交出 shell）只置态收层，绝不向已交还终端写出内容帧
    if (this.pickerHandle !== null) {
      this.closePicker();
      if (!this.suspendedMain) this.runInFrame(() => this.renderFixed());
      this.pendingPanelPresent = false;
    }
    // 先置停再收副屏（挖掘 27 轮 [8]）：驱动 closeFull → resume 守卫即 skip，避免终退发出探测
    this.running = false;
    this.pacer.reset();
    this.pendingMessageEnd = null;
    this.pendingAgentEndCompleted = null;
    this.slotStreamTailHiddenLocked = false;
    this.lastTailKind = null;
    this.thinkingHeaderBlockIndex = null;
    this.altHandle = null;
    this.closePicker();
    this.approvalAltOwner = null;
    this.clearDelayedApprovals(); // R146：会话关闭清延后队列（从未在屏零撤销行）
    this.approvalOriginNames.clear(); // R148(a)：停机清来源簿记防残留
    if (this.resizeDebounceHandle !== null) {
      // resize 防抖柄收口（41 轮件 I）：终退后 timer 到点不再触发 handleResize
      this.cancelFn(this.resizeDebounceHandle);
      this.resizeDebounceHandle = null;
    }
    this.cancelTimer('frame');
    this.cancelTimer('tick');
    this.cancelTimer('notice'); // 通知合并窗收口（notify-osc9——窗内未 flush 零写出）
    this.cancelTimer('compaction'); // 态⑤ 秒针拍收口（动效关）
    this.cancelAllCompactionTimers(); // 压缩收尾定时器全清（终退零迟到写）
    // 测试通知排程收口（R73——在飞排程随 stop 摘针，到点零写出）
    if (this.notifyTestHandle !== null) {
      this.cancelFn(this.notifyTestHandle);
      this.notifyTestHandle = null;
    }
    this.notifyTestInFlight = null;
    this.cancelAltFrame(); // 副屏加载位待发帧收口（R21——停机后零迟到请帧）
    this.disarmLeaderWindow(); // leader 待续窗收口（B4——提示定时器同收、复起陈窗不续）
    this.closeShortcuts(); // R158：速查同收
    this.autocompleteCompleter.cancel(); // 补全在途全收（停机后零迟到交付）
    // SIGCONT 订阅收柄（41 轮件 III——挂起态直接终退的双杀险兜底）
    this.unsubSigcont?.();
    this.unsubSigcont = null;
    this.driver.stop();
  }

  /**
   * 排空 stdin 缓冲（终退回 shell 前——07 §4.1 件5「终退排空已裁做」）：
   * 随 B1 经 `ScreenDriver.drainInput` 委托驱动自持输入管线执行。
   */
  async drainInput(maxMs?: number, idleMs?: number): Promise<void> {
    await this.driver.drainInput(maxMs, idleMs);
  }

  /**
   * 主屏挂起（AltScreenPrimary 交出半场——批 10f-4；B1 经 `ScreenDriver.suspend` 委托驱动）：
   * 驱动执行出屏串 + 卸输入 + 全量弃在途态 + 停流 + 挂起档硬退钩，联动回调
   * `onDriverSuspended` 收口编排层瞬时行转账 / 帧与 tick 定时器 / 编辑器陈态。
   */
  suspendMain(reason: SuspendReason = 'handoff'): void {
    this.flushPacerAndCompletePending(); // 通用排空（07 §4.1 L220 ④）：挂起前排空在途队列与挂起定稿
    this.driver.suspend(reason);
  }

  /** 驱动挂起时的编排层联动收口（瞬时行转账 + 定时器收口 + 编辑器待靶/预编辑清位） */
  private onDriverSuspended(): void {
    this.suspendedMain = true;
    this.suspendedTransients.push(...this.collectAllTransients());
    this.pendingOps = [];
    this.cancelTimer('frame'); // 在飞帧收口（挂起期零写出的调度半边）
    this.cancelTimer('tick'); // 任务行转轮停摆（防后台空转——复起重摆）
    this.cancelTimer('compaction'); // 态⑤ 秒针拍停摆（挂起期零请帧——复起随记录重摆）
    // R146：主屏挂起期取消延后审批定时器，防副屏/外编/shell 挂起期间到点误开层（复起 onDriverResumed 复醒）
    if (this.delayedApprovalHandle !== null) {
      this.cancelFn(this.delayedApprovalHandle);
      this.delayedApprovalHandle = null;
    }
    this.disarmLeaderWindow(); // leader 待续窗收口（B4——复起后陈窗不续）
    this.closeShortcuts(); // R158：速查同收
    // 待靶臂 / 组字呈现同收（56 轮闸 P2——副屏期主编辑器输入流已断流）
    this.editor.cancelPendingJump();
    this.editor.clearPendingPreedit();
  }

  /**
   * 主屏复起（AltScreenPrimary 交出半场的对称复位——B1 经 `ScreenDriver.resume` 委托驱动）：
   * 驱动执行 raw 先行 + 进屏串 + 重武装硬退钩 + 补发重查 + 重装输入并放流，联动回调
   * `onDriverResumed` 执行全帧重画（不走通道 repaint）+ 瞬时行缓冲补吐 + footer 与固定区重建。
   */
  resumeMain(): void {
    this.driver.resume();
  }

  /**
   * 编辑器呈现帽模式（R69 双模式帽——B6 冷读乙路 S6）：随驱动 `ownsScreen` 分模式——owned 取
   * `composer_height_limit` 对偶帽、inline 无显式帽（Infinity，仅受牺牲梯末位硬夹）。复起 / resize
   * 事件帧 / resize 权威重建三处运行期调用位经本单源取帽（修前恒喂 `'inline'`——owned 下瞬时置
   * Infinity、靠随后 renderFixed 重注掩盖：同步直出档下复起帧会按 Infinity 帽量高后再收敛）。
   */
  private editorCapMode(): EditorHeightCapMode {
    return this.driver.geometry.ownsScreen ? 'owned' : 'inline';
  }

  /** 驱动复起时的编排层联动重建（编辑器呈现帽收敛 + 全帧重画 + footer + 瞬时行补吐 + 固定区） */
  private onDriverResumed(): void {
    this.suspendedMain = false;
    this.pendingOps = [];
    this.needFixed = false;
    this.editor.setMaxVisibleLines(
      this.fixedEditorCap ?? editorHeightCapForMode(this.driver.geometry.rows, this.editorCapMode()),
    );
    // 全帧重画：几何真值重取（吸收停屏期 resize）+ 清屏 + 行集全量重写（含停屏期 durable 事件）；
    // 外层经 runInFrame 合为单次原子写出，消除重画与 renderFixed 之间的撕裂中间帧
    this.runInFrame(() => {
      // 先在 suppressRender 下收敛 footer 与到点延后审批（两模式共通，同步直出档下不触发中途
      // flush），再零写出预置 inline 固定区几何（2026-12-13 冷读第 3 轮清偿），令紧随的权威重建
      // 直接按终态 `fixedHeight` / `suppressGap` 落滚动区与行集
      const wasSuppress = this.suppressRender;
      this.suppressRender = true;
      try {
        this.refreshFooterGit();
        this.refreshFooter();
        // R146：复起后检查挂起期积压或已到点的延后审批，先入栈纳入终态几何预收敛再同帧落屏
        this.maybePromoteDelayedApprovals();
      } finally {
        this.suppressRender = wasSuppress;
        this.needFixed = false;
      }
      this.convergeInlineGeometryForRebuild();
      this.driver.handleResize(this.rowsSource());
      const transients = this.suspendedTransients;
      this.suspendedTransients = [];
      this.replayTransients(transients);
      this.renderFixed();
    });
    if (this.scheduleFn !== null && this.animationsEnabled && !this.shuttingDown) this.armTick();
    // 态⑤ 秒针拍复醒（动效关下挂起期停摆——记录仍呈⑤则重摆；回调自重排）
    this.armCompactionSecondsTick();
  }

  /**
   * 列出当前非聚焦在飞会话 id（含重试退避窗——Wave 3b R91 ① 数据面读面）：
   * 合并 `inFlightBySession`（净计数 > 0）与 `retryWaitBySession` 并排除 `focusedSessionId`
   * （聚焦会话自身在飞不触发退出确认），供宿主 `tui-entry` 与单测统一读取。
   */
  otherRunningSessionIds(focusedSessionId: string = this.sessionId): readonly string[] {
    const ids = new Set<string>();
    for (const [sid, count] of this.inFlightBySession) {
      if (count > 0 && sid !== focusedSessionId) ids.add(sid);
    }
    for (const sid of this.retryWaitBySession.keys()) {
      if (sid !== focusedSessionId) ids.add(sid);
    }
    return [...ids];
  }

  /** 当前非聚焦在飞会话数（含重试退避窗——`otherRunningSessionIds` 计数快捷面） */
  otherRunningSessionCount(focusedSessionId: string = this.sessionId): number {
    return this.otherRunningSessionIds(focusedSessionId).length;
  }

  /**
   * 关闭期反馈（Wave 3b R91 ②——07 §4.1 L252；对标 codex `show_shutdown_feedback` /
   * `show_shutdown_in_progress`）：退出请求成立后、调 `onQuit` 之前同步绘一帧
   * 「正在关闭…」——编辑器置只读占位、补全弹层 / ask / 浮层 / 副屏收、footer 教学
   * 提示清；期间按键全吞（含 ctrl+c / ctrl+d 再击），幂等旗防双击二次写出。
   */
  showShutdownFeedback(): void {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    if (!this.running) return;
    const hadAlt = this.altHandle !== null && !this.altHandle.closed;
    if (this.altHandle !== null && this.altHandle.closed) this.altHandle = null;
    const ownsScreen = this.driver.geometry.ownsScreen;
    this.suppressRender = true;
    try {
      this.cancelTimer('frame');
      this.cancelTimer('tick');
      // 1. 退出确认层、延后审批队列、排队 / 在身 ask 浮层全收（先清队列防关层顶上新层或到点弹层覆写关闭帧）
      this.clearDelayedApprovals();
      this.approvalOriginNames.clear();
      if (this.exitConfirmHandle !== null) {
        const handle = this.exitConfirmHandle;
        this.exitConfirmHandle = null;
        handle.close();
      }
      const queuedAsks = this.askLayerQueue.splice(0);
      for (const waiter of queuedAsks) {
        if (!waiter.settled) {
          waiter.settled = true;
          waiter.abort();
        }
      }
      const owner = this.askLayerOwner;
      if (owner !== null && !owner.settled) {
        owner.settled = true;
        owner.handle?.close();
        owner.abort();
      }
      // 2. owned 下副屏 full 包装器同居视图栈且 closeFull() 不回调 onDriverResumed()，
      //    先 closeAlt() 换根回 OwnedRoot 并弹出 full 包装器，再经 stack.closeAll() 强收全部残留层；
      //    inline 下副屏不入栈且 closeAlt() 会触发 onDriverResumed() → renderFixed()，
      //    故须等栈与编辑器清口完毕后再收副屏，确保复起帧直接呈现干净关闭态。
      if (hadAlt && ownsScreen) {
        this.closeAlt();
      }
      this.stack.closeAll();
      // 3. 自由文本提问（inputAsk）与排队提问收口（先清队列与快照防恢复旧稿遮蔽占位）
      const queuedInputs = this.inputQueue.splice(0);
      for (const ask of queuedInputs) ask.resolve('');
      this.askDraftSnapshot = null;
      if (this.inputAsk !== null) this.cancelActiveInputAsk();
      // 4. 补全弹层 / 回搜 / leader / backtrack / 编辑器残态收口
      this.autocompleteCompleter.cancel();
      this.popup.applyResult(null);
      this.disarmLeaderWindow();
      this.closeShortcuts(); // R158：关闭期反馈帧的残态收口（R91 ②——07 篇 L252「`?` 速查关」）
      this.disarmBacktrack();
      if (this.editor.isSearchingHistory()) this.editor.model.cancelHistorySearch();
      if (this.editor.model.isBashMode()) this.editor.model.exitBashMode();
      this.editor.cancelPendingJump();
      this.editor.clearPendingPreedit();
      this.stagedImages = [];
      if (!this.editor.model.isEmpty()) this.editor.setText('');
      this.editor.setShellMode(false);
      this.shellModeOn = false;
      // 5. footer 教学提示清空（shuttingDown → footerHint = 'off'，hint = ''）
      this.footerHint = 'off';
      if (this.footerEnabled) this.rebuildFooter();
      this.needFixed = false;
    } finally {
      this.suppressRender = false;
    }
    // 6. inline 副屏收口（触发 onDriverResumed → renderFixed 同步落帧）；
    //    owned 模式（无论 hadAlt 与否，closeFull 不回调 onDriverResumed）或无副屏且主屏未挂起时
    //    同步 renderFixed，并统一调 driver.flushNow() 绕过异步调度器立即落字节（不经 scheduleFn 延迟）
    if (hadAlt && !ownsScreen) {
      this.closeAlt();
    } else if (!this.suspendedMain) {
      this.renderFixed();
    }
    this.driver.flushNow?.();
  }

  /**
   * 开外部编辑器（挖掘 31 轮 [9]——ctrl+g 挂起交出形）：经 `suspendMain('external-editor')`
   * 挂起主屏并交还 raw 先验 → 执行器 → `resumeMain()` 复起 → 三态分诊。
   */
  private async openExternalEditor(): Promise<void> {
    this.externalEditorInFlight = true;
    const seed = this.editor.getEffectiveExpandedText();
    try {
      this.suspendMain('external-editor');
      let outcome: ExternalEditorOutcome;
      try {
        outcome = await this.externalEditor(seed);
      } catch (err) {
        outcome = { status: 'failed', message: err instanceof Error ? err.message : String(err) };
      }
      this.resumeMain();
      if (outcome.status === 'edited') {
        this.editor.setText(outcome.text); // 整替单源路（jumpPending 连清在 setText 内）
        this.syncEmptyGuide(); // 空稿引导对账（外编清空草稿 → 引导复现）
      } else if (outcome.status === 'missing-editor') {
        this.notify(
          `未打开外部编辑器：还没设置 $VISUAL 或 $EDITOR——设置后重按 ${displayKeyName(this.keymap.keyText('editor.external-edit'))}`,
        );
      } else {
        this.notify(`外部编辑器异常：${outcome.message}。草稿未改动——可重试`, { level: 'warn' });
      }
    } finally {
      this.externalEditorInFlight = false;
    }
  }

  /* ---------------- 副屏装配面（批 10f-4 特性腿——件 8 /history；mm 批 /memory 并席） ---------------- */

  /**
   * 真挂起回 shell（挖掘 41 轮件 III——ctrl+z SIGTSTP 交终端给 shell）：
   * 经 `suspendMain('shell')` 执行换防底座 + DECSTBM 复位 → 异步排空 raw 期在途字节 →
   * `driver.restoreRaw()` 交还 cooked 终端 → 先注 SIGCONT 再自发 SIGTSTP。
   * async：须等待排空尾停流落地（不 await 会留 swallow 双监听窗）；win32 早退。
   */
  async suspendToShell(): Promise<void> {
    if (this.processSignals.platform === 'win32') return;
    if (!this.running || this.suspendedMain || this.shellSuspended) return; // 幂等 + 非运行/副屏态防御
    this.suspendMain('shell'); // 换防底座 + DECSTBM 复位落底
    await this.drainInput(); // raw 期在途字节排空（挂起交出前排——终退 closer 同源舞）
    this.driver.restoreRaw?.(); // 交终端给 shell（例外射程——排空后再复 cooked）
    this.shellSuspended = true;
    // SIGCONT 先注册后自杀（复起路由——单次消费旗 + 退订柄双保险）
    this.unsubSigcont = this.processSignals.on('SIGCONT', () => void this.resumeFromShell());
    this.processSignals.kill(this.processSignals.pid, 'SIGTSTP');
  }

  /**
   * shell 复起（SIGCONT handler 入口——fg 作业恢复；codex resume 对标）：旗
   * 守卫单次消费（shellSuspended 清 + SIGCONT 退订——codex resume_pending
   * take 同义）→ drainInput 复排（挂起期 shell 回显/误击字节——tcflush 同
   * 义）→ resumeMain 整复用（raw 先于 ENTER_MAIN 进屏序律 + 全帧重画几何真
   * 值重取〔挂起期零 resize 事件、shell 全屏程序改过尺寸也吸收〕+ 瞬时行
   * 补吐）。**无 CPR 探测**（codex 分立点）：codex 保 inline 视口需 ESC[6n
   * 对位，berry 重画首写清屏+归位绝对锚（CLEAR_SCREEN 含归位），挂起期
   * shell 输出滚入 scrollback、复起重画绝对重锚——探测零必要（decoder
   * CSI R 显式吞现状保持）。async：drainInput pause 尾落（同 suspend 侧）。
   */
  private async resumeFromShell(): Promise<void> {
    if (!this.shellSuspended) return; // 单次消费旗（迟到/双发防御）
    this.shellSuspended = false;
    this.unsubSigcont?.();
    this.unsubSigcont = null;
    await this.drainInput(); // 挂起期误击字节排空（不回灌 handleInput）
    this.resumeMain(); // 换防底座对称复位（全帧重画含清屏——件 I purge 语义辖 repaint 一致）
  }

  /**
   * 开副屏回看器（UiBackend 可选能力面实装——通道核 /history 命令到达扇出）：
   * 挂起主屏 → 1049 副屏 HistoryViewer（同一渲染管线——件 8 数据源条款）。
   * 已在副屏 no-op（无嵌套备屏）；主屏不在 running 态 open 被拒（句柄
   * null——保持无副屏态）。Ctrl+C / Ctrl+D 副屏键面经 viewer 装配柄透传本件
   * 两柄（与主屏同键面）。
   *
   * 分页加载（挖掘 52 轮件 A）：messages 全带 seq（生产装配投影恒带）时只装
   * 尾窗 + 续页复切（内装合成见体内注）；免 seq 形 = 全量单发静态档。
   *
   * 第三参 onForkEdit（挖掘 36 轮件 8 回溯 fork 批）：注入在场才铸回溯回调
   * （缺席注入律——viewer 不见键行为）；回执编排经 wireForkEdit（seed 对账
   * + 血缘 notify）。第四参 onCloseReopen（挖掘 50 轮件 C）：退出时复原钩
   * ——onExit 双步（closeAlt 后触发；键面退出路专属，ask/stop 外部收屏路
   * 不经 viewer onExit 不触发〔承认丢失——ask 优先级高于复原〕）；缺席
   * onExit 单步现行为零变。
   */
  openHistory(
    sessionId: string,
    messages: readonly AgentMessage[],
    onForkEdit?: (anchor: UiForkEditAnchor) => Promise<UiForkEditReceipt>,
    onCloseReopen?: () => void,
  ): void {
    if (this.hasOpenPanel()) return;
    // 回看器分页（挖掘 52 轮件 A——backend 内装合成，零新增注入位：三族源已
    // 在本件、切窗函数与页帽在 transcript 同域，合成闭包不需 host 材料）：
    // 投影恒带 seq（createChannels 泛型钉形——契约面 AgentMessage 上界宽形，
    // 运行时窄化判据）→ sliceHistoryWindow 只装尾窗（beforeSeq = Infinity 免
    // 过滤直取尾帽窗）+ 续页按 viewer 游标复切同一投影快照（同步零 I/O——
    // 快照档语义：续页与首窗同源零漂移）；五族随窗同 seq 域切片（deps 键在场
    // 镜像注入在场——缺席族页产物无键，兼容锁逐族成立，不叠加全量族防窗外
    // seq 错位；notices 增员 = 挖掘 53 轮件 C、reviews 增员 = 35 池件 9）。免 seq 形（旧装配/测试直呼 openHistory）= 全量单发静态档
    // 现行为零变（兼容锁）。
    const seqMessages = messages.filter(
      (m): m is AgentMessage & { readonly seq: number } => typeof (m as { readonly seq?: number }).seq === 'number',
    );
    const paged = seqMessages.length === messages.length;
    const page = paged
      ? (beforeSeq: number) =>
          sliceHistoryWindow(seqMessages, beforeSeq, {
            cap: HISTORY_PAGE_MESSAGES,
            ...(this.approvalDecisionsSource !== undefined
              ? { decisions: this.approvalDecisionsSource(sessionId) }
              : {}),
            ...(this.todoSnapshotsSource !== undefined ? { todoSnapshots: this.todoSnapshotsSource(sessionId) } : {}),
            ...(this.modelChangesSource !== undefined ? { modelChanges: this.modelChangesSource(sessionId) } : {}),
            ...(this.noticesSource !== undefined ? { notices: this.noticesSource(sessionId) } : {}),
            ...(this.reviewsSource !== undefined ? { reviews: this.reviewsSource(sessionId) } : {}),
          })
      : undefined;
    const firstPage = page?.(Number.POSITIVE_INFINITY);
    // R10 esc esc 二击：开屏即进 fork 选择态（旗一次性消费——核侧 /history 扇出回本件）
    const initialForkSelect = this.forkSelectOnNextHistory && onForkEdit !== undefined;
    this.forkSelectOnNextHistory = false;
    const handle = this.openFullView(
      new HistoryViewer({
        sessionId,
        messages: firstPage !== undefined ? firstPage.messages : messages,
        ...(initialForkSelect ? { initialForkSelect: true } : {}),
        // 审批决策行随回看重建（挖掘 31 轮 [1]——openHistory 签名零改：数据
        // 经 backend 闭包数据源注入，缺席零变化）；todo 快照块同路（挖掘 35
        // 轮 B8——todoSnapshotsOf 同源，缺席零变化）。分页在场时三族改走页产物
        // （切窗已随窗切片）；缺席 = 全量注入现行为
        decisions: firstPage !== undefined ? firstPage.decisions : this.approvalDecisionsSource?.(sessionId),
        todoSnapshots: firstPage !== undefined ? firstPage.todoSnapshots : this.todoSnapshotsSource?.(sessionId),
        // 模型切线块同路（挖掘 52 轮件 B——modelChangesOf 同源，缺席零变化）
        modelChanges: firstPage !== undefined ? firstPage.modelChanges : this.modelChangesSource?.(sessionId),
        // 宿主通知块同路（挖掘 53 轮件 C——noticesOf 同源，缺席零变化）
        notices: firstPage !== undefined ? firstPage.notices : this.noticesSource?.(sessionId),
        // 评审卡同路（35 池件 9——reviewsOf 同源，缺席零变化）
        reviews: firstPage !== undefined ? firstPage.reviews : this.reviewsSource?.(sessionId),
        columns: this.io.size().columns,
        theme: this.theme, // 会话主题快照（批 10i——回看器行集与主屏同板，含思考块/工具卡烙印）
        // 历史加载行指示样式（R77——与任务状态行同源 settings activityIndicator 键：
        // 缺省 bullet 微光文案，braille 可选转轮）
        activityIndicator: this.activityIndicatorStyle,
        onExit: () => {
          // 键面退出双步（挖掘 50 轮件 C）：先收副屏（现行为），再复原钩——
          // 'o' 开史路的切换器光标复原（reopen 重发 openSessions 带 initialCursor）
          this.closeAlt();
          onCloseReopen?.();
        },
        onInterrupt: this.onInterrupt,
        onQuit: this.quitFromOverlay(),
        // R183：锚空按 e / Esc 进回溯时 info「没有可编辑的早先消息」
        onNotice: (message) => this.notify(message, { level: 'info' }),
        // OSC 52 复制写出柄（mu-2）：release 选区行间拼 LF 到达 → 分诊单源
        //（件 A——tmux 三层分诊，件 8 细则；与 openMemory 同柄同律）
        onCopy: (text) => this.copyToClipboard(text),
        // 键位册同源注入（批 10k 遗漏修——搜索行子编辑器同册，用户覆盖通效）
        keymap: this.keymap,
        // 回溯编辑回调（挖掘 36 轮件 8）：注入在场才铸——wireForkEdit 编排
        // 空稿 seed + 血缘 notify（draftEmpty 门控在内）；缺席 undefined
        //（viewer e 键无效零行为变）
        onForkEdit:
          onForkEdit === undefined
            ? undefined
            : wireForkEdit(onForkEdit, {
                draftEmpty: () => this.editor.model.isEmpty(),
                seed: (text) => {
                  this.editor.setText(text); // 整替单源路（斜杠回填对账律位——setText 旁路必随 syncEmptyGuide）
                  this.syncEmptyGuide();
                },
                notify: (message, opts) => this.notify(message, opts),
                shortIdOf,
              }),
        // 分页三件套（挖掘 52 轮件 A——两参同现形同 openSessions 51 轮件 A 先例：
        // 注入缺席零分页零占位）；onLoadOlder 复切同一投影快照（真身同步——
        // Promise.resolve 包装，viewer 异步签名面向未来异步源）
        ...(page !== undefined
          ? {
              onLoadOlder: (beforeSeq: number) => Promise.resolve(page(beforeSeq)),
              nextBeforeSeq: firstPage !== undefined ? firstPage.nextBeforeSeq : null,
              requestRepaint: () => this.requestAltRepaint(),
              // 加载位转轮三注入（R21）：活钟 / 动效门 / 帧请求柄（更早页拉在飞）
              now: () => this.now(),
              animationsEnabled: this.animationsEnabled,
              scheduleFrame: (delayMs: number) => this.scheduleAltFrame(delayMs),
            }
          : {}),
      }),
    );
    this.altHandle = handle; // null = 主屏未 running 被拒——如实保持无副屏
  }

  /**
   * 记忆管理面材料注入（mm 批——后置 init 位）：装配根 boot 完成后从
   * core:memory 服务面取材料注入（ownerKeys/DAO 窄面/消毒函数/导出闭包——
   * 真身经装配传真）。null = 撤材料（件卸载形——后续 openMemory 返 false）。
   */
  setMemoryScreen(deps: MemoryViewerDataDeps | null): void {
    this.memoryScreen = deps;
  }

  /**
   * 开副屏记忆管理面（UiBackend 可选能力面实装——通道核 /memory 命令到达
   * 扇出；06 §7 形态定形注）：材料缺席或已在副屏返 false（核侧 notify 降级
   * 提示）；退出三柄本件自持（打断 = 当前交互会话位——与提交柄同锚）。
   */
  openMemory(): boolean {
    if (this.memoryScreen === null || this.hasOpenPanel()) return false;
    const deps = this.memoryScreen;
    const handle = this.openFullView(
      new MemoryViewer({
        ...deps,
        theme: this.theme, // 头行 accent 着色 + 光标行选中形（界面美化役 + Wave 1b 冷读闸甲-4——主会话接线）
        onExit: () => this.closeAlt(),
        onInterrupt: () => this.onInterrupt?.(this.sessionId), // 零参形——装配闭包已知目标会话
        onQuit: this.quitFromOverlay(),
        // OSC 52 复制写出柄（挂账解挂批①）：release 选区行间拼 LF 到达 → 分
        // 诊单源（件 A——与 openHistory 同柄同律，件 8 细则）
        onCopy: (text) => this.copyToClipboard(text),
        // 键位册同源注入（批 10k 遗漏修——导出行子编辑器同册，用户覆盖通效）
        keymap: this.keymap,
      }),
    );
    if (handle === null) return false; // 主屏未 running 被拒——如实报 false
    this.altHandle = handle;
    return true;
  }

  /**
   * 开副屏会话切换器（UiBackend 可选能力面实装——R7 批 10k /sessions）：清单
   * 载荷经通道核流转（openHistory 同律）；选定回调核闭包透传（registry.focus
   * 既有权威路——本件呈现不触焦点态）。totalCount = 全量总数（B2 截断披露
   * ——通道核 sessionsTotal 注入缺席时回退清单长度；超清单长时切换器头行
   * 注记「N/M（仅显示最近）」）。onDelete = 删除回调（05 §2.5 会话删除编排
   * 定形注①——通道核 wrapper 透传，注入缺席 undefined 键无效；回执异步落位
   * 经 requestRepaint 请帧）。onOpenHistory = 'o' 开史回调（挖掘 50 轮件 C
   * ——透传前包装即收形：先同步 closeAlt 收切换器再入回调链，竞窗结构性
   * 消解）。initialCursor = 光标复原位（'o' 开史退出复原时重开传入）。
   * 已在副屏 / 主屏不在 running 返 false（核侧 notify 降级）。打断柄锚当前
   * 交互会话位（切焦前语义）。onArchive = 归档回调（53 轮件 B 归档键〔R10 起 ctrl+a〕——通道
   * 核 wrapper 透传，注入缺席 undefined 键无效）；onSwitchView = 视图切换
   * 闭包（53 轮件 B——R34 起 Status 控件在 onReload 缺席时的回落路；sessions 注入自合成同源，回执带视图域 total）。
   * confirmTargetId = 删除确认预置目标位（2026-12-02 TUI 对标 Codex 批 R11
   * 批注——`/delete` 薄壳直达确认：呈现件开屏即确认视图锚该会话，复用 'd'
   * 键同一确认视图；/sessions 路恒缺席 = 清单态零变）。
   */
  openSessions(
    sessions: readonly UiSessionSummary[],
    onSelect: (sessionId: string) => void,
    totalCount?: number,
    onDelete?: (sessionId: string) => Promise<UiSessionDeleteResult>,
    onPreview?: (sessionId: string) => Promise<readonly UiSessionPreviewLine[]>,
    onOpenHistory?: (sessionId: string, cursorAt: number) => void,
    initialCursor?: number,
    onLoadMore?: (cursor: string) => Promise<{
      rows: readonly UiSessionSummary[];
      nextCursor: string | null;
    }>,
    moreCursor?: string | null,
    onArchive?: (sessionId: string, archive: boolean) => Promise<UiSessionArchiveResult>,
    onSwitchView?: (view: UiSessionListView) => Promise<{
      rows: readonly UiSessionSummary[];
      nextCursor: string | null;
      total: number;
    }>,
    confirmTargetId?: string,
    onReload?: (query: UiSessionListQuery) => Promise<{
      rows: readonly UiSessionSummary[];
      nextCursor: string | null;
      total: number;
    }>,
    init?: UiSessionPickerInit,
  ): boolean {
    if (this.hasOpenPanel()) return false;
    const handle = this.openFullView(
      new SessionPicker({
        sessions,
        totalCount,
        onSelect,
        onExit: () => this.closeAlt(),
        onInterrupt: () => this.onInterrupt?.(this.sessionId),
        onQuit: this.quitFromOverlay(),
        // R35 会话删除同步清账：onDelete 包装——回执 deleted 即删该会话草稿账 +
        // 立墓碑（删除聚焦会话随后的焦点清空切焦不再为其存账）；其余回执透传
        ...(onDelete !== undefined
          ? {
              onDelete: async (sessionId: string): Promise<UiSessionDeleteResult> => {
                const result = await onDelete(sessionId);
                if (result.status === 'deleted') {
                  this.sessionDrafts.delete(sessionId);
                  this.deletedSessionIds.add(sessionId);
                }
                return result;
              },
            }
          : {}),
        ...(confirmTargetId !== undefined ? { confirmTargetId } : {}), // R11 /delete 预置确认位（呈现件自守卫）
        ...(onReload !== undefined ? { onReload } : {}), // R34 工具栏整表重载（注入在场四控件齐现）
        ...(init?.repoFilterAvailable !== undefined ? { repoFilterAvailable: init.repoFilterAvailable } : {}),
        ...(init?.initialQuery !== undefined ? { initialQuery: init.initialQuery } : {}),
        ...(init?.filterWorkspaceRoot !== undefined ? { filterWorkspaceRoot: init.filterWorkspaceRoot } : {}),
        // R174 视图密度（丙 N9 勘正）：优先消费 init?.initialDensity / init?.onDensityChange，
        // 缺省回退构造注入的 sessionPickerView / onSessionPickerViewChange；无写盘回调时
        // 同步更新内存缓存 this.sessionPickerView，使本次会话重开切换器保态
        density: init?.initialDensity ?? this.sessionPickerView,
        onDensityChange: async (next) => {
          const handler = init?.onDensityChange ?? this.onSessionPickerViewChange;
          if (handler === undefined) {
            this.sessionPickerView = next;
            return true;
          }
          const ok = await handler(next);
          if (ok !== false) this.sessionPickerView = next;
          return ok !== false;
        },
        ...(onPreview !== undefined ? { onPreview } : {}),
        ...(onOpenHistory !== undefined
          ? {
              // 即收形（挖掘 50 轮件 C 竞窗终案）：透传前包装先同步收切换器
              // 再入回调链——连续 'o' 结构性不可能（picker 已收无键源）、
              // 回调链开回看器时 altHandle 恒 null 可开；拉取失败 = error
              // notify 诚实（用户重开 /sessions）；免 in-flight 旗 /
              // instanceof 判定 / 标签位三件
              onOpenHistory: (id: string, cursorAt: number) => {
                this.closeAlt();
                onOpenHistory(id, cursorAt);
              },
            }
          : {}),
        ...(initialCursor !== undefined ? { initialCursor } : {}),
        // 续页拉对（挖掘 51 轮件 A——两参同现形：注入缺席零分页零占位）
        ...(onLoadMore !== undefined ? { onLoadMore, moreCursor: moreCursor ?? null } : {}),
        // 归档/视图切换（53 轮件 B——注入缺席键无效零行为变，onDelete 同律）
        ...(onArchive !== undefined ? { onArchive } : {}),
        ...(onSwitchView !== undefined ? { onSwitchView } : {}),
        requestRepaint: () => this.requestAltRepaint(),
        // 加载位转轮三注入（R21）：活钟 / 动效门 / 帧请求柄（续页拉 / 预览拉在飞）
        now: () => this.now(),
        animationsEnabled: this.animationsEnabled,
        scheduleFrame: (delayMs: number) => this.scheduleAltFrame(delayMs),
        theme: this.theme,
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /**
   * 开副屏用量面板（UiBackend 可选能力面实装——R7 批 10k /usage）：会话全
   * run 累计分表（装配独立聚合——非件 6 清账态）。返 boolean 同 openSessions 律。
   */
  openUsage(sessionId: string, summary: UiUsageSummary): boolean {
    if (this.hasOpenPanel()) return false;
    // 上下文余量快照（挖掘 31 轮 [6]）：开屏单源现算——contextUsedNow 与 footer
    // 三件套同链（settled + 流中估值）。批 D·③ 分形：used 可空——仅当两值皆
    // 缺席才整段缺席（行集免空行）；used 缺席而窗在场 = 面板行落 `用量未知 / <窗>`
    // 形（D·③ 三消费位同形）。快照档静态律（HelpViewer 同族）——开屏后不活跟
    const contextUsed = this.contextUsedNow();
    const contextMax = this.contextMaxTokens;
    const handle = this.openFullView(
      new UsageViewer({
        sessionId,
        summary,
        context: contextUsed === null && contextMax === null ? null : { used: contextUsed, max: contextMax },
        theme: this.theme, // 头行 accent 着色（界面美化役——主会话接线）
        onExit: () => this.closeAlt(),
        onInterrupt: this.onInterrupt,
        onQuit: this.quitFromOverlay(),
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /**
   * 开副屏调用台账（UiBackend 可选能力面实装——07 §4.1 ZCode TUI 对标批 B3
   * `/calls`）：模型调用明细（最近 50 条 + 全量计数截断披露——装配位
   * foldCallLedger 快照档现读）。返 boolean 同 openUsage 律：true = 已开；
   * false = 不支持或已在副屏（核侧 notify 降级）。键面三件套面板自持
   * （q/Esc/Ctrl+C/Ctrl+D——本件只挂载零键位接线）；entries 同形直传
   * （UiCallLedgerEntry 结构兼容 CallsViewerEntry——零映射层）。打断柄锚
   * 台账会话位（onInterrupt 面板自携 sessionId——聚焦会话即目标）。
   */
  openCalls(sessionId: string, entries: readonly UiCallLedgerEntry[], totalCount?: number): boolean {
    if (this.hasOpenPanel()) return false;
    const handle = this.openFullView(
      new CallsViewer({
        sessionId,
        entries,
        totalCount,
        theme: this.theme, // 头行 accent 着色（rewind-picker 同形——装配位接线）
        onExit: () => this.closeAlt(),
        onInterrupt: this.onInterrupt,
        onQuit: this.quitFromOverlay(),
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /**
   * 写系统剪贴板（UiBackend 可选能力面实装——挖掘 36 轮批 [2] `/copy`）：
   * OSC 52 复用（件 8 选区复制同族——buildOsc52Copy io.write 直出尽力无反馈）；
   * 64 KiB 帽单源 SELECTION_CAP_BYTES（选区帽同值——零重抄条款；按 utf-8
   * 字节计〔Buffer.byteLength——多字节字符按字节非字符数〕，超帽拒写返
   * too-large 由核指路 /export）。OSC 52 尽力语义：终端支持不可探测（iTerm2
   * 默认禁 / tmux 需 set-clipboard on 属用户面已知边界——件 8 同族）——
   * written 是尽力声明非确定成功。
   */
  writeClipboard(_sessionId: string, text: string): UiClipboardResult {
    // _sessionId：后端面签名携带会话归属——TUI 单终端单剪贴板不消费（setStatus 同律）
    if (Buffer.byteLength(text, 'utf8') > SELECTION_CAP_BYTES) return { status: 'too-large' };
    this.copyToClipboard(text); // 分诊单源（件 A——消费位同柄单源，计数随批增删不写死）
    return { status: 'written' };
  }

  /**
   * 剪贴板写出分诊单源（挖掘 38 轮件 A——tmux 三层分诊，07 §4.1 件 8 细则；
   * 挖掘 40 轮件 A 增第⓪层原生腿）：
   * ⓪ 非 SSH 本地会话且平台矩阵命中（darwin→pbcopy / linux+WAYLAND→
   *    wl-copy / linux+X11→xclip / win32→clip.exe）且 seam 在场 → 原生
   *    子进程腿首选、'ok' 即早退（SSH 会话原生剪贴板属本地机不可达——
   *    判定先于平台；缺席/失败落穿下述三层，三层原序不动作终腿）；
   * ① tmux 不在场（**调时读现值**——externalEditor 同律，中途进/出 tmux
   *    即时生效；在场性 = TMUX 或 TMUX_PANE 任一非空，osc isTmuxPresent 单源
   *    ——与通知路由同判，空串不算在场）→ 裸 OSC 52 直写（现行为不变）；
   * ② tmux 在场 → 预检 set-clipboard（on/external）→ `tmux load-buffer -w -`
   *    子进程首选举荐（stdin 喂文本——转发由 tmux 承担；off 时 load-buffer
   *    同样 exit 0 但不转发，故必预检防静默吞）；
   * ③ off/预检失败/load-buffer 失败 → DCS 包裹形 OSC 52 直穿 tmux 至外层
   *    终端（外层支持 OSC 52 即成）。
   * 终端介导三层皆尽力写出无反馈（外层终端支持性不可探测——件 8 语义）；
   * 第⓪层子进程面有确认（'ok'/'failed'）但失败亦只落穿不报——writeClipboard
   * 回执语义两腿归一。消费位（/history 选区、openMemory 选区、writeClipboard、
   * /themes 复制名——计数随批增删不写死）单源。
   */
  private copyToClipboard(text: string): void {
    // 第⓪层（40 轮件 A）——原生腿首选：SSH 判定与平台矩阵在计划函数内
    // （env 调时读现值）；seam 缺席 = 腿缺席（计划可算不执行——测试基线
    // 零真进程），任一不中落穿三层终端介导原序
    const nativePlan = planNativeClipboard(process.env);
    if (
      nativePlan !== null &&
      this.nativeClipboardSpawn !== undefined &&
      this.nativeClipboardSpawn(nativePlan, text) === 'ok'
    ) {
      return; // 原生子进程面已写出——不再终端介导
    }
    // 第①层 tmux 在场性单源（Wave 1 整分支冷读闸第二轮）：原 `TMUX === undefined`
    // 独判——空串形误走 tmux 腿、仅 TMUX_PANE 在场形误走裸序列；归一 osc 判
    if (!isTmuxPresent(process.env)) {
      this.io.write(buildOsc52Copy(text));
      return;
    }
    const probe = this.tmuxSpawn(['show-options', '-gv', 'set-clipboard']);
    if (probe.status === 0 && (probe.stdout === 'on' || probe.stdout === 'external')) {
      const load = this.tmuxSpawn(['load-buffer', '-w', '-'], text);
      if (load.status === 0) return; // tmux 面转发成功——不再直写序列
    }
    this.io.write(buildOsc52CopyDcs(text));
  }

  /**
   * 开副屏回退点选择器（UiBackend 可选能力面实装——2026-09-30 会话管理命令
   * 批批3 `/rewind` 无参形；机制真源 05 §5.3 该批翻案笔）：manifest 成品行 +
   * 两步确认回调组经 host deps 注入流转（openSessions 同律——本件呈现零
   * checkpoint 依赖）；确认回退选定先收副屏再回调（SessionPicker 同序律——
   * busy 守卫→restore→adopt 编舞全闭包在插件域）。已在副屏 / 主屏不在
   * running 返 false（核侧 usage 文本兜底）。打断柄锚当前交互会话位。
   */
  openRewindPicker(entries: readonly UiRewindEntry[], actions: UiRewindActions): boolean {
    if (this.hasOpenPanel()) return false;
    const handle = this.openFullView(
      new RewindPicker({
        entries,
        actions,
        sessionId: this.sessionId,
        theme: this.theme, // 头行 accent 着色（界面美化役——主会话接线）
        // onPreview 异步落位后的重画柄（openMarketplace/openSetupWizard 同形
        // ——面板不自驱重画，异步账目就位经此请帧）
        requestRepaint: () => this.requestAltRepaint(),
        onExit: () => this.closeAlt(),
        onInterrupt: () => this.onInterrupt?.(this.sessionId),
        onQuit: this.quitFromOverlay(),
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /**
   * 开副屏帮助面（R7 批 10k /help——命令册装配注入、键位册 = 本件 keymap
   * 投影，双源在装配位合流）：不经通道核流转（键位册 TUI 侧持有——/help 命令
   * 注册在装配位 tui-entry，与 openHistory 的核内注册分立）。已在副屏返
   * false（装配位 notify 降级）。
   */
  openHelp(commands: readonly HelpCommandEntry[]): boolean {
    if (this.hasOpenPanel()) return false;
    const handle = this.openFullView(
      new HelpViewer({
        commands,
        actions: this.keymap.actions, // 键位册投影——解析后生效键集（覆盖随动）
        sessionId: this.sessionId,
        theme: this.theme, // 头行 accent 着色（界面美化役——主会话接线）
        onExit: () => this.closeAlt(),
        onInterrupt: this.onInterrupt,
        onQuit: this.quitFromOverlay(),
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /**
   * 开副屏状态汇总（07 §4.1 命令面增补批 /status——TUI 本地拦截族，不经
   * 通道核流转）：数据快照装配位现取注入（开屏一次快照档）。返 boolean 同
   * openHelp 律（副屏占用 false——装配位 notify 降级）。
   */
  openStatus(data: StatusPanelData): boolean {
    if (this.hasOpenPanel()) return false;
    // 上下文占用（R87「上下文」行供数——backend 自持的 context_usage 落账现值；装配位
    // 显式注入优先）：批 D·③ 分形——used 可空直传（面板按三面同形落 `用量未知` 值位
    // 与 ` · <窗>` 注文，不省行）；`?? 0` 会把未知虚报成 0
    const context =
      data.context === undefined ? { used: this.contextUsedTokens, max: this.contextMaxTokens } : data.context;
    const handle = this.openFullView(
      new StatusViewer({
        data: { ...data, context },
        // 行集截宽锚（挖掘 44 轮件 C——openHistory 先例同律；R87 起工作区行不截断——兼容位）
        columns: this.io.size().columns,
        theme: this.theme, // 头行 accent 着色（界面美化役——主会话接线；data.theme 档位串另键不撞）
        onExit: () => this.closeAlt(),
        onInterrupt: this.onInterrupt,
        onQuit: this.quitFromOverlay(),
        // `c` 键复制（R87——/copy 同柄 writeClipboard；回执三态 /copy 同律）
        onCopy: (text) => {
          const result = this.writeClipboard(this.sessionId, text);
          if (result.status === 'written') this.notify('已复制状态文本');
          else if (result.status === 'too-large')
            this.notify('状态文本过长未复制——可用 /export 导出', { level: 'warn' });
          else this.notify('当前界面不支持剪贴板复制', { level: 'warn' });
        },
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /**
   * 开副屏调试信息（07 §4.1 命令面增补批 /debug——TUI 本地拦截族）：日志
   * 尾快照（掩码在 viewer 行集构造执法）+ 生效配置 + 插件清单。返 boolean
   * 同 openHelp 律。
   */
  openDebug(data: DebugPanelData): boolean {
    if (this.hasOpenPanel()) return false;
    const handle = this.openFullView(
      new DebugViewer({
        data,
        sessionId: this.sessionId, // 打断柄锚当前交互会话位（调试面 host 级、不呈会话段）
        theme: this.theme, // 头行 accent 着色（界面美化役——主会话接线）
        onExit: () => this.closeAlt(),
        onInterrupt: this.onInterrupt,
        onQuit: this.quitFromOverlay(),
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /**
   * 开副屏技能清单（07 §4.1 L297 /skills 词条；R49 翻档）：enter = 插入 `$name `
   * （invokeAt 缺席时——R49 默认形；invokeAt 在场时仍兼容既有单测定制回填）。
   * 返 boolean 同 openHelp 律。
   */
  openSkills(entries: readonly SkillListEntry[], invokeAt?: (index: number) => string): boolean {
    if (this.hasOpenPanel()) return false;
    const handle = this.openFullView(
      new SkillsViewer({
        entries,
        onSelect: (index) => {
          if (invokeAt !== undefined) {
            const text = invokeAt(index);
            this.editor.setText(text);
            this.syncEmptyGuide();
            this.touchFixed();
            return;
          }
          const name = entries[index]?.name;
          if (name === undefined) return;
          this.insertSkillMention(name); // R49：插 `$name `
        },
        sessionId: this.sessionId,
        theme: this.theme, // 头行 accent 着色（界面美化役——主会话接线）
        onExit: () => this.closeAlt(),
        onInterrupt: this.onInterrupt,
        onQuit: this.quitFromOverlay(),
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /**
   * 稿内插入技能提及（R49）：name 非空插 `$name `（`/skills` 完整清单 enter 形）；
   * name 为空插裸 `$`（`/skills` 菜单「技能清单」项——立即触发 `$` 技能提及弹层）。
   */
  private insertSkillMention(name: string): void {
    const text = name === '' ? '$' : `$${name} `;
    this.editor.handleEvent({ kind: 'paste', text });
    if (name !== '') {
      this.appliedMentions.add(`$${name}`);
      this.editor.setMentionTokens(this.appliedMentions);
    }
    this.syncEmptyGuide();
    this.touchFixed();
  }

  /**
   * 开副屏 `/skills` 三项动作菜单（R50——2026-12-03 规范先行批 3a，07 §4.1 L297
   * 批注；终裁 34 取甲：菜单三项含完整清单）：
   * - 「技能清单」→ 收屏后向稿内插入 `$`（打开技能提及弹层——codex open_skills_list 同形）；
   * - 「启用·禁用技能」→ 无技能 notify info「无可用技能」，有则开开关视图；
   * - 「完整清单」→ 回调宿主开既有 SkillsViewer（onFull）。
   * 开关视图 space/enter 切换即回调 onToggle 写盘（返回写盘回执——见 openSkillsToggle）、
   * 关闭对比初始态回调 onClose。返 boolean 同 openHelp 律。
   */
  openSkillsMenu(
    options: {
      /** 开关视图条目（registry.list() 投影——恒全列含作者侧隐藏件） */
      readonly toggles: readonly SkillToggleEntry[];
      /** 「完整清单」动作（宿主开 SkillsViewer） */
      readonly onFull?: () => void;
      /** space/enter 切换即回调写盘——返回写盘回执（'failed' 形由本层收层后发 error） */
      readonly onToggle: (baseDir: string, enabled: boolean) => SkillsToggleWriteResult | void;
      readonly onCloseToggle?: (summary: SkillsToggleSummary) => void;
    },
    onAction?: (action: SkillsMenuAction) => void,
  ): boolean {
    if (this.hasOpenPanel()) return false;
    const openToggle = (): void => {
      if (options.toggles.length === 0) {
        this.notify('无可用技能', { level: 'info' });
        return;
      }
      this.openSkillsToggle(options.toggles, options.onToggle, options.onCloseToggle);
    };
    const handle = this.openFullView(
      new SkillsActionMenu({
        onAction: (action) => {
          onAction?.(action);
          if (action === 'list')
            this.insertSkillMention(''); // 插裸 `$`——补全重查弹技能弹层
          else if (action === 'toggle') openToggle();
          else options.onFull?.();
          this.touchFixed();
        },
        onExit: () => this.closeAlt(),
        onQuit: this.quitFromOverlay(),
        theme: this.theme,
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /**
   * 开副屏技能级启停开关视图（R50）：`› [x] 名称 + 描述` 行、space/enter 切换即
   * 回调写盘（settings `skillsDisabled`——宿主持久位）、关闭对比初始态回调摘要。
   *
   * 写盘折面编排层包装层（2026-12-09 宿主写盘 I/O 异常收敛律——07 篇 L322 行尾批注）：
   * 宿主 onToggle 返 `'failed'` 形（写盘 I/O 异常已被宿主不抛包装折面——开关本次运行内
   * 已生效、未保存）时，本层走面板自身收层路 `closeWithSummary()`（摘要行照出——onClose
   * 编舞不变）**后**发 `level: 'error'` 回执带映射因：开层期（inline 1049 / owned 同屏
   * 换根）回执不可见，收层之后才可见，故次序定死先收层后发。`'rejected'`（坏形拒写）
   * 面板留层、warn 由宿主自发——不对称登记；`'written'` / void 零动作。
   */
  private openSkillsToggle(
    entries: readonly SkillToggleEntry[],
    onToggle: (baseDir: string, enabled: boolean) => SkillsToggleWriteResult | void,
    onClose?: (summary: SkillsToggleSummary) => void,
  ): void {
    const view = new SkillsToggleView({
      entries,
      onToggle: (baseDir, enabled) => {
        const result = onToggle(baseDir, enabled);
        if (isSkillsToggleWriteFailure(result)) {
          // 先收层（摘要行照出）后发 error——回执在收层之后可见
          view.closeWithSummary();
          this.notify(`技能开关本次运行内已生效，但未保存：settings.json 写入失败（${result.reason}）`, {
            level: 'error',
          });
        }
        return result;
      },
      onClose: (summary) => {
        onClose?.(summary);
        const msg = formatSkillsToggleSummary(summary);
        if (msg !== null) this.notify(msg, { level: 'info' });
      },
      onExit: () => this.closeAlt(),
      onQuit: this.quitFromOverlay(),
      theme: this.theme,
    });
    const handle = this.openFullView(view);
    if (handle === null) return;
    this.altHandle = handle;
  }

  /**
   * 开副屏快速上手参考（07 §8.5 第 2 条 /guide——TUI 本地拦截族，2026-09-19
   * 启动版本检查批）：版本 + 核心命令清单 + 文档地图 + 升级/卸载一句——段
   * 集装配位单源注入（本件收纯数据行，静态快照档）。返 boolean 同 openHelp 律。
   */
  openGuide(data: GuidePanelData): boolean {
    if (this.hasOpenPanel()) return false;
    const handle = this.openFullView(
      new GuideViewer({
        data,
        sessionId: this.sessionId,
        theme: this.theme, // 头行 accent 着色（界面美化役——主会话接线）
        onExit: () => this.closeAlt(),
        onInterrupt: this.onInterrupt,
        onQuit: this.quitFromOverlay(),
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /**
   * 开副屏反馈页（UX 五问题批 ④拍板 /feedback——TUI 本地拦截族，界面美化役
   * 2026-10-01 落码）：数据源集装配位单源注入——开屏扫一次错误史（快照档，
   * e 导出复用同快照），导出柄回传装配闭包本地落盘（零上报腿）。返 boolean
   * 同 openHelp 律（副屏占用 false——装配位 notify 降级）。
   */
  openFeedback(sources: FeedbackScreenSources): boolean {
    if (this.hasOpenPanel()) return false;
    // 开屏单次扫描（快照档律——副屏静态行集，重开重扫）
    const { errors, truncated } = scanFeedbackErrors(sources);
    const data = {
      windowDays: sources.windowDays,
      sessionsTotal: sources.sessionsTotal,
      scannedSessions: sources.sessions.length,
      errors,
      truncated,
      // daemon.log 段随导出件出（V-0 注⑤）——装配位快照直传（掩码执法在 viewer 件内）
      daemonLogPath: sources.daemonLogPath,
      daemonLogTail: sources.daemonLogTail,
    };
    const handle = this.openFullView(
      new FeedbackViewer({
        data,
        sessionId: this.sessionId,
        theme: this.theme,
        // e 导出：诊断包全文经装配闭包落盘，回执串回填行集（件内已单行消毒）
        onExport: () =>
          sources.writeFile(
            renderFeedbackDiagnosticReport({
              exportedAt: Date.now(),
              data,
              env: sources.env,
              pageLimit: sources.pageLimit,
              maxEntries: sources.maxEntries,
            }),
          ),
        onExit: () => this.closeAlt(),
        onInterrupt: this.onInterrupt,
        onQuit: this.quitFromOverlay(),
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /** 是否已有在场全屏面板或贴底设置面板（双向互斥单源——乙 F2） */
  private hasOpenPanel(): boolean {
    return this.altHandle !== null || this.pickerHandle !== null;
  }

  /**
   * 设置面板可开判据（2026-12-13 设置选择器贴底化批——07 篇 L220 ② 双向互斥单源）：
   * 既有全屏面板 / 贴底设置面板 / 视图栈待答浮层（审批·多问问答·选择确认）或自由文本应答窗
   * `inputAsk` 在场时两模式均拒开返 false（确保设置面板在场期 `askRows` 恒为 0）；下线备用屏
   * 分支后两模式统一要求驱动处于 `running` 态。
   */
  private canOpenPicker(): boolean {
    if (this.hasOpenPanel() || this.stack.size > 0 || this.inputAsk !== null) return false;
    return this.driver.lifecycle === 'running';
  }

  /**
   * 五枚设置选择器（`/model` `/thinking` `/permissions` `/theme` `/tui`）双模式统一入栈
   * （2026-12-13 设置选择器贴底化批——07 篇 L220 ①②⑤）：
   * 两种转录模式走同一条底部视图栈入栈路径（占编辑器槽位、草稿保留、状态行留屏底、
   * 按内容定高、零 1049 备用屏切换、不挂起主屏、关闭零清屏且不清终端滚动缓冲、不抓鼠标）。
   */
  private openPicker(createView: (onExit: () => void) => SurfaceView): boolean {
    if (!this.canOpenPicker()) return false;
    this.flushPacerAndCompletePending(); // 通用排空（07 §4.1 L220 ④）：开面板前排空在途队列与挂起定稿
    this.driver.discardPendingInput('escape+preedit');
    this.disarmBacktrack();
    this.disarmLeaderWindow();
    this.closeShortcuts(); // R158：开面板前收速查（面板拥有完整键面）
    this.editor.cancelPendingJump();
    this.editor.clearPendingPreedit();
    this.autocompleteCompleter.cancel();
    this.popup.applyResult(null);
    const view = createView(() => this.closePicker());
    const prevOnClosed = view.onClosed?.bind(view);
    let handle: OverlayHandle | null = null;
    // 在 stack.open(view) 之前包好 onClosed 并记录 pickerView（乙 F1 / S1）：
    // 1) stack.onChange 同步回调 syncAttentionTitle 时即可豁免双模式贴底设置面板、不误触 `[ ! ] 待处置`；
    // 2) stack.open 内部 onChange 已同步触发 touchFixed，此处免冗余二次调用；
    // 3) 若 onChange 同步关层，!handle.closed 守卫不将已闭句柄赋回 pickerHandle
    view.onClosed = () => {
      if (this.pickerView === view) this.pickerView = null;
      if (handle !== null && this.pickerHandle === handle) {
        this.pickerHandle = null;
        this.touchFixed();
      }
      prevOnClosed?.();
    };
    this.pickerView = view;
    handle = this.stack.open(view);
    if (!handle.closed) {
      this.pickerHandle = handle;
    } else if (this.pickerView === view) {
      this.pickerView = null;
    }
    return true;
  }

  /** 关闭底部视图栈在场贴底设置面板（幂等——onExit / collapseAltScreen / 待答到达 / stop 共用） */
  private closePicker(): void {
    const handle = this.pickerHandle;
    if (handle === null) return;
    this.pickerHandle = null;
    this.pickerView = null;
    handle.close();
    this.touchFixed();
  }

  /**
   * 开主题切换选择器（B8 迁建 `ListSelectionView` + `sideContent` diff 预览；主名 `/theme`、
   * 隐藏别名 `/themes`——双转录模式统一贴底设置面板入栈，见 `openPicker`）。
   */
  openThemes(
    entries: readonly ThemePickEntry[],
    current: string,
    onSelect: (name: string) => void,
    themesDir?: string,
  ): boolean {
    return this.openPicker(
      (onExit) =>
        new ThemePicker({
          entries,
          current,
          onSelect,
          themesDir,
          sessionId: this.sessionId,
          theme: this.theme,
          onCopy: (name) => {
            this.copyToClipboard(name);
            this.notify(`已复制主题名：${name}`);
          },
          onExit,
          onInterrupt: this.onInterrupt,
          onQuit: this.quitFromOverlay(),
        }),
    );
  }

  /**
   * 开思考档位选择器（B8 迁建 `ListSelectionView`——双转录模式统一贴底设置面板入栈，见 `openPicker`）。
   */
  openThinking(
    entries: readonly ThinkingPickEntry[],
    current: string | undefined,
    onSelect: (level: string) => void,
  ): boolean {
    return this.openPicker(
      (onExit) =>
        new ThinkingPicker({
          entries,
          current,
          onSelect,
          sessionId: this.sessionId,
          theme: this.theme,
          onExit,
          onInterrupt: this.onInterrupt,
          onQuit: this.quitFromOverlay(),
        }),
    );
  }

  /**
   * 开模型选择器（B8 迁建 `ListSelectionView` + `OnDemand('/')` + `s` 仅本会话次要动作——
   * 双转录模式统一贴底设置面板入栈，见 `openPicker`）。
   */
  openModelPicker(
    entries: readonly ModelPickEntry[],
    current: string | undefined,
    onSelect: (spec: string) => void,
    notice?: string,
    onSelectSession?: (spec: string) => void,
  ): boolean {
    return this.openPicker(
      (onExit) =>
        new ModelPicker({
          entries,
          current,
          onSelect,
          onSelectSession,
          notice,
          viewportRows: this.driver.geometry.rows,
          sessionId: this.sessionId,
          theme: this.theme,
          onExit,
          onInterrupt: this.onInterrupt,
          onQuit: this.quitFromOverlay(),
        }),
    );
  }

  /**
   * 开统一权限选择器（B8 迁建 `ListSelectionView` + 审批策略/来源预设拆两行——
   * 双转录模式统一贴底设置面板入栈，见 `openPicker`）。
   */
  openPermissions(
    entries: readonly PermissionTierEntry[],
    current: string | undefined,
    approvalLine: string,
    onSelect: (mode: string) => void,
  ): boolean {
    return this.openPicker(
      (onExit) =>
        new PermissionsPicker({
          entries,
          current,
          approvalLine,
          onSelect,
          sessionId: this.sessionId,
          theme: this.theme,
          onExit,
          onInterrupt: this.onInterrupt,
          onQuit: this.quitFromOverlay(),
        }),
    );
  }

  /**
   * 开 `/tui` 屏幕模式选择器（屏幕模型 B10 第二笔 + 2026-12-13 设置选择器贴底化批——
   * 07 篇 L220 ⑥ / L289 ②）：双转录模式同走贴底设置面板入栈路径（零 1049 往返）；
   * 可选 `notice`（宿主在 `settings.json` 格式异常期注入的「本次选定不会保存」提示）
   * 双模式统一落面板帧内副标题位，不再在全屏转录模式下分叉发往转录通知。
   */
  openTuiModePicker(
    currentFullscreen: boolean,
    onSelect: (fullscreenTranscript: boolean) => void,
    notice?: string,
  ): boolean {
    return this.openPicker(
      (onExit) =>
        new TuiModePicker({
          currentFullscreen,
          onSelect,
          theme: this.theme,
          onExit,
          onQuit: this.quitFromOverlay(),
          ...(notice !== undefined ? { notice } : {}),
        }),
    );
  }

  /**
   * 开副屏 danger 档确认闸（2026-12-02 TUI 对标 Codex 批 R03——07 §4.1 L322 翻档注）：
   * 进 danger 的两路（弹层选定 / shift+tab 循环——含内联形）都先经本屏，确认才
   * 切档、取消留原档；回调二择一恰一次（先收副屏再回调——picker 族同序律）。
   * 副屏占用返 false——调用位据此**保守不切档**（fail-closed：闸开不出来就不进
   * 档，无任何绕过路）。返 boolean 同 openPermissions 律。
   *
   * `policy` = 陈述段取形入参（2026-12-07 YOLO 模式对 Stage 2b-②——07 §4.1 L322 本日
   * 批注 ①「装配位入参增现策略词」+ 主控补充注〔承 S2〕② 第三形）：现策略词（开闸前读
   * 的会话 fold 现值——读失败不开闸，归装配位）/ 本次命令的显式策略词 / 配对目标策略词；
   * 本层只透传给面板件取形（channels 不 import conversation / host——策略词由宿主注入）。
   */
  openDangerTierConfirm(
    onConfirm: () => void,
    onCancel: () => void,
    policy: DangerConfirmPolicyInput,
    onClosed?: () => void,
  ): boolean {
    if (this.hasOpenPanel()) return false;
    const handle = this.openFullView(
      new DangerTierConfirm({
        onConfirm,
        onCancel,
        policy,
        sessionId: this.sessionId,
        theme: this.theme, // 头行 accent / 警示段 error 色 / 在选行样式派生
        onExit: () => this.closeAlt(),
        onQuit: this.quitFromOverlay(),
        // 外部收屏单源钩（07 §4.1 L322 收尾注〔F-B2〕）：经 AltScreenHost / ViewStack onClosed 通知宿主结算
        ...(onClosed !== undefined ? { onClosed } : {}),
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /**
   * 开副屏改动总览（07 §4.1 命令面增补批 /diff——TUI 本地拦截族）：投影
   * 快照装配位现取注入（foldSessionDiff 在 viewer 构造期一次聚合——快照档）；
   * 词级高亮复用 R4 单源（viewer 内消费本件当前 theme——换装后开屏随新板）。
   * 返 boolean 同 openHelp 律。
   */
  openDiff(messages: readonly DiffProjectionMessage[]): boolean {
    if (this.hasOpenPanel()) return false;
    const handle = this.openFullView(
      new DiffViewer({
        messages,
        theme: this.theme,
        sessionId: this.sessionId,
        onExit: () => this.closeAlt(),
        onInterrupt: this.onInterrupt,
        onQuit: this.quitFromOverlay(),
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /**
   * 开副屏后台任务清单（界面美化役批6 /jobs——TUI 本地拦截族）：清单快照
   * 装配位现取注入（JobsViewer 构造期一次聚合——快照档）；initialJobId
   * 定位在选任务（JobPanel 光标态 enter 消费——进屏光标直落该行）。返
   * boolean 同 openDiff 律（副屏已占如实 false）。
   */
  openJobs(initialJobId?: string): boolean {
    if (this.jobsSource === undefined) return false; // 段缺席 = 命令面缺席（装配未接即无此屏）
    if (this.hasOpenPanel()) return false;
    const handle = this.openFullView(
      new JobsViewer({
        entries: this.jobsSource.list(),
        now: () => this.now(),
        theme: this.theme,
        initialJobId,
        sessionId: this.sessionId,
        onExit: () => this.closeAlt(),
        onInterrupt: this.onInterrupt,
        onQuit: this.quitFromOverlay(),
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /**
   * 模态编辑开关（39 池 P4·L——07 §4.1 R5 mode 域；/vim 命令面消费位）：
   * 会话内开关、跨进程不持久（默认关拍板句——关时零呈现零拦截零字节）。
   * 翻转后指示词与 DECSCUSR 光标形即时收敛（syncModalCursor）。
   */
  setModalEditing(on: boolean): void {
    this.editor.setModalEditing(on);
    this.syncModalCursor();
  }

  /** 模态编辑开关态观测面（/vim 回执词判据位——host 装配消费） */
  isModalEditing(): boolean {
    return this.editor.isModalEditing();
  }

  /**
   * 模态指示词 + 光标形对账（onModalChange 态翻转 / setModalEditing 开关
   * 翻转两消费点）：指示词（null = 关零占位）变才重建 footer + DECSCUSR
   * 写出（insert = SteadyBar / normal·pending = SteadyBlock / 关 = 复位
   * 缺省——osc 件值去重同形零字节）。态去抖单源在模态层（同指示态零发），
   * 此处缓存对账再去抖（开关翻转/态翻转收敛单点）。
   */
  private syncModalCursor(): void {
    const mode = this.editor.modalMode;
    const indicator =
      mode === null ? null : mode === 'insert' ? '-- 插入 --' : mode === 'pending' ? '-- 操作 --' : '-- 普通 --';
    if (indicator === this.modalIndicatorCache) return;
    this.modalIndicatorCache = indicator;
    this.rebuildFooter();
    this.osc.setCursorShape(mode === null ? 'default' : mode === 'insert' ? 'bar' : 'block');
  }

  /**
   * 开副屏插件市场选装面（03 §9.6 mp-5 TUI 选装面——/marketplace 本地拦截
   * 族第七件）：可变模型（rows/tail/results/busyLabel）与动作面由 host 侧
   * face 注入（本件零市场触感——装配位单源）；锁键/指路 warn 走 notify warn
   * 位；程序化重画两路合一——面板自持态（光标/视口）经注入的 requestRepaint
   * 自请、host 侧模型变更经 requestAltRepaint 公开面（同到驱动副屏宿主）。返
   * boolean 同 openThemes 律（副屏已占/主屏非 running 如实 false）。
   */
  openMarketplace(model: MarketPanelModel, actions: MarketPanelActions): boolean {
    if (this.hasOpenPanel()) return false;
    const handle = this.openFullView(
      new MarketPicker({
        model,
        actions,
        notifyWarn: (text) => this.notify(text, { level: 'warn' }),
        requestRepaint: () => this.requestAltRepaint(),
        sessionId: this.sessionId,
        theme: this.theme, // 头行 accent 着色（界面美化役——主会话接线）
        onExit: () => this.closeAlt(),
        onInterrupt: this.onInterrupt,
        onQuit: this.quitFromOverlay(),
      }),
    );
    if (handle === null) return false;
    this.altHandle = handle;
    return true;
  }

  /**
   * 开副屏配置向导（onboarding ob-3 /setup——TUI 本地拦截族第十件）：面板
   * 本体实现 WizardPrompter（host 侧 runSetupWizard 流程件持本回值驱动八法
   * 相态机——multiselect/busy 两法后续增补已实装；交互契约居 channels 公开
   * 面）。返回 prompter 面；副屏占用返 null（调用位 notify 诚实降级——
   * open* 族同律）。
   */
  openSetupWizard(): WizardPrompter | null {
    if (this.hasOpenPanel()) return null;
    const panel = new SetupWizardPanel({
      sessionId: this.sessionId,
      requestRepaint: () => this.requestAltRepaint(),
      onExit: () => this.closeAlt(),
      onInterrupt: this.onInterrupt,
      onQuit: this.quitFromOverlay(),
      theme: this.theme,
      now: this.now, // R94 激活键守卫 1s 窗接注入钟
    });
    const handle = this.openFullView(panel);
    if (handle === null) return null;
    this.altHandle = handle;
    return panel;
  }

  /**
   * 副屏程序化重画公开面（mp-5）：host 侧 face 在模型变更（busy 置位/结算
   * 块回填/刷新换行集）后请帧——面板只现读模型，host 变更须经此路才可见
   * （面板自持态〔光标/视口〕已由副屏输入监听统一补帧——mp-5 家族修）。
   * 副屏缺席 no-op（调用面无须自查开屏态）。
   */
  requestAltRepaint(): void {
    this.altHandle?.requestRepaint();
  }

  /**
   * 键位拒载观测面（R5 批 10k）：Keymap 解析期五形拒载清单——装配位逐条
   * notify warn 呈报（拒载键不生效但点名可见——fail-loud；缺省恒空；rebind 随动）。
   */
  get keybindingRejections(): readonly KeybindingRejection[] {
    return this.keymap.rejections;
  }

  /**
   * 改键即时生效（Wave 8 R152 ③——07 §4.1 L253 R152 翻档批注）：`Keymap.rebind`
   * 原地重算键集 / 拒载清单 / 和弦表，共享本 Keymap 实例的消费面（编辑器 dispatch、
   * 转录键名提示、/help 投影）随之跟动；本件联动重算 leader 前缀键占用者 + 待续
   * 位收口（旧前缀下的陈待续不跨改键续）+ 和弦表 + footer 重建 + 教学提示对账 +
   * 权威重画。拒载清单经 keybindingRejections 观测面呈报归调用位（/keymap 提交
   * 触发位——R153 本体未落，本面是它的装配接口）。无参 = 回缺省册。
   *
   * L253 落码注⑤「即时生效的屏面」（首轮冷读甲路须修 1）：权威重画须以固定区重建
   * 收尾——authoritativeRepaint 清 needFixed 且 `repaint()` 只重发既有固定区快照，
   * 上方 rebuildFooter 排的重建帧被取消、屏上 footer / leader 教学行停留重绑前
   * （直到下次敲字才变）。补置脏位使重建帧随重绑落地（同步直出档即刻 flush；注入
   * 调度档下一帧）——running / suspendedMain 守卫沿 requestRender 内置闸：停屏期
   * 零写出，复起 onDriverResumed 全帧重建携带新键名。
   */
  rebindKeybindings(overrides?: KeybindingOverrides): void {
    this.disarmLeaderWindow(); // 待续位先收（旧前缀陈态不跨改键续）
    this.closeShortcuts(); // R158：速查行集须按新键集重算——先收（重开即现算）
    this.keymap.rebind(overrides);
    this.refreshChordTable();
    this.rebuildFooter();
    this.syncFooterHint();
    this.authoritativeRepaint();
    this.touchFixed(); // 权威重画清了 needFixed——重置脏位，固定区重建帧随重绑落地
  }

  /**
   * 和弦待派发柄缺席观测面（07 §4.1 L253 落码注①「受理面 = 派发面」的 backend 半边
   * ——首轮冷读乙路 F1）：用户覆盖受理的在域和弦（Keymap.stagedChordActions——册内
   * 缺省和弦不入列）若本装配无派发柄（如 global.open-warnings——处理器随警告面批次
   * 落地），filterChordTable 已按「柄缺席不劫键」剔除——剔除不得静默：本面逐条点名
   * 「待派发柄缺席、未生效」供装配位 warn 呈报（leaderArmBlockedNotice 同形的装配期
   * 提示；非五形拒载闭集成员——注册表按域受理、柄在场性归装配形态）。零缺席返空
   * （零呈现不落噪音行）。
   */
  get chordHandleAbsentNotices(): readonly string[] {
    const notices: string[] = [];
    for (const actionId of this.keymap.stagedChordActions()) {
      if (this.chordDispatchable(actionId)) continue;
      const view = this.keymap.actions.find((v) => v.id === actionId);
      for (const [prefix, under] of this.keymap.chords.completions) {
        for (const [completion, owner] of under) {
          if (owner !== actionId) continue;
          notices.push(
            `和弦 ${prefix} ${completion} 绑到 ${view?.label ?? actionId}（${actionId}）待派发柄缺席、未生效——本装配下该动作无和弦派发处理器；请改绑单键`,
          );
        }
      }
    }
    return notices;
  }

  /**
   * leader arm 键占用观测面（B4——2026-10-05 ZCode TUI 对标批）：生效 leader
   * 前缀键（缺省 ctrl+x——R09 ② 可配）被用户覆盖占用某动作时非 null（占用者点名
   * ——装配位 warn 呈报「前缀键族不可用」；族已整体禁用——占用者保其既有语义）。
   * null = leader 族可用。占用不是键位拒载形（覆盖本身合法生效）——呈报位独立
   * 于五形闭集。
   */
  get leaderArmBlockedNotice(): string | null {
    const occupant = this.leaderArmOccupant;
    if (occupant === null) return null;
    return `${displayKeyName(this.keymap.keyText('global.leader'))} 已被 ${occupant.label}（${occupant.id}）占用——前缀键族不可用`;
  }

  /**
   * 收副屏（UiBackend 可选能力面实装——UiCore ask 入口扇出「先收副屏再入
   * 提问队列」，07 §4.1 件 8 注意力优先级 ask > 回看条款；viewer 退出键
   * 同路收口；/history 与 /memory 两件共口——在场者谁收谁）。幂等：无副屏 no-op。
   */
  collapseAltScreen(): void {
    this.closeAlt();
    this.closePicker();
  }

  /** 副屏统一收口：句柄 close（驱动编舞：出副屏 + 主屏复起全帧重画） */
  private closeAlt(): void {
    const handle = this.altHandle;
    if (handle === null) return;
    this.altHandle = null; // 先置空防重入（viewer onExit 与 ask 收起竞发）
    this.approvalAltOwner = null;
    this.cancelAltFrame(); // 加载位待发帧随副屏收（R21——迟到帧零写出）
    handle.close(); // 幂等（句柄 closed 位自守）
  }

  /**
   * 审批全屏查看器开屏（R41 ③ / R145 ③——四族全屏：`E X E C` / `P A T C H` /
   * `P E R M I S S I O N S` / `E L I C I T A T I O N`）：走 `driver.openFull` 单源
   * （owned 同屏换根入 ViewStack、inline AltScreenHost 1049 往返恰一次）；q / esc /
   * ctrl+c 关闭后审批弹层仍在场。绑定 `owner` 令牌防排队他件 abort 误关。
   */
  private openApprovalFullscreen(request: ApprovalPanelRequest, owner: symbol): void {
    if (this.altHandle !== null) return;
    const viewer = new ApprovalFullscreenViewer({
      request,
      theme: this.theme,
      onExit: () => this.closeAlt(),
    });
    const handle = this.openFullView(viewer);
    if (handle === null) return;
    this.altHandle = handle;
    this.approvalAltOwner = owner;
  }

  /** 加载位待发帧收口（R21——closeAlt 调用位单源；无待发零动作） */
  private cancelAltFrame(): void {
    if (this.altFrameHandle === null) return;
    this.cancelFn(this.altFrameHandle);
    this.altFrameHandle = null;
  }

  /**
   * 副屏加载位帧请求（R21——picker / viewer 渲染期经 scheduleFrame 柄请求下一
   * 帧）：单待发合并（在飞待发柄不重摆——帧界对齐延迟由面板按 elapsed 现算，
   * 首摆即最近帧界）；到点经句柄请副屏重画（FPS 帽合并），副屏已收静默；
   * 调度器缺席（测试缺省形）no-op。closeAlt 收待发。
   */
  private scheduleAltFrame(delayMs: number): void {
    if (this.altFrameHandle !== null || this.scheduleFn === null) return;
    this.altFrameHandle = this.scheduleFn(() => {
      this.altFrameHandle = null;
      this.altHandle?.requestRepaint();
    }, delayMs);
  }

  /**
   * 一次性通知：正文瞬时行直写（级别符号前缀——不进行集）。
   *
   * 三档着色（R72——2026-12-03 TUI 对标 Codex 批 3c 规范先行，07 篇 L196 符号册
   * R72 批注 + L342 回执 dim 化翻档；Codex `history_cell/notices.rs:337-345, :363-369`）：
   * - error 档**整行 theme.error**；warn 档**整行 `warning` 键**（R82——07 篇 L282 ⑤
   *   「notify warn 档在 warning 键落地后取 ⚠ + warning 色且 not dim」+ L196 R72 批注
   *   「R82 warning 键落地后换引 warning 色且 not dim」；主题 × 状态合流批迁入——
   *   修前借 error 键同色）。16 档 `warning` 为 undefined 时回退 `error` 键（resolve
   *   件 warning 键注「消费位回退 error 键」——不另造回退链，16 档帧字节不变）。
   *   符号位维持 `✗`／`⚠`（九符闭集——不采 Codex `■`，登记有意分歧）；
   * - info／success 档**头符 dim + 正文默认色**（V-0 注③ 整行 dim 回执弱化自此翻档
   *   ——斜杠命令回执走本形）；续行 2 空格缩进维持；
   * - `hint?` 位（07 §4.3 notify 契约加法）：同行尾段 dim（`• 消息 hint`——空格串接）；
   *   窄宽装不下 / 消息已折多行时 hint 整段下行（续行 dim），超宽随折行。
   * 多行/超宽回执折行后逐行入流（2026-09-20 TUI 混流修复）：单串整塞会让
   * 内嵌 LF / 终端 autowrap 产超出 appendTransient 记账的物理行——后续
   * durable 块从回执中段起笔覆写正文（doors 帮助形 tmux 实红）。notify 面恒纯文本
   * （样式面归 summaryToAnsi），wrapText 直用安全；样式经 SGR 直拼、行尾
   * SGR_RESET 复原（turn 收尾行 DIM_SGR 同律）。
   */
  notify(message: string, opts?: { level?: NotifyLevel; hint?: string }): void {
    const level = opts?.level ?? 'info';
    const symbol = NOTIFY_SYMBOLS[level];
    const alert = level === 'error' || level === 'warn';
    const width = Math.max(1, this.io.size().columns - 2);
    const bodyLines = wrapText(message, width, { startColumn: 2 });
    // hint 折行（内容宽 = 续行缩进后）：消息单行且 hint 自身亦为单行且同行可容 → 同行尾段；
    // 否则 hint 整段下行（不劈裂半行放消息尾——续行统一 dim）
    const hint = opts?.hint !== undefined && opts.hint.trim() !== '' ? opts.hint.trim() : '';
    const hintLines = hint === '' ? [] : wrapText(hint, Math.max(1, width - 2), { startColumn: 2 });
    const inlineHint =
      hintLines.length === 1 &&
      bodyLines.length === 1 &&
      stringWidth(bodyLines[0]!) + 1 + stringWidth(hintLines[0]!) <= width;
    // 行集：首行 `symbol 消息`、续行 2 空格缩进（user/error 块续行同律）；样式落位：
    // alert 档正文着警示色（error → error 键 / warn → warning 键，16 档回退 error 键）；
    // info/success 头符 dim、正文默认色；全档 hint 统一着 dim（07 篇 L403「同行尾段 dim 提示」）
    const out: string[] = [];
    if (alert) {
      const alertSgr = buildSgr({ fg: level === 'warn' ? (this.theme.warning ?? this.theme.error) : this.theme.error });
      bodyLines.forEach((line, i) => {
        const body = i === 0 ? `${symbol} ${line}` : `  ${line}`;
        out.push(`${alertSgr}${body}${SGR_RESET}`);
      });
      if (inlineHint) out[out.length - 1] += ` ${DIM_SGR}${hintLines.shift()}${SGR_RESET}`;
      for (const line of hintLines) out.push(`${DIM_SGR}  ${line}${SGR_RESET}`);
    } else {
      bodyLines.forEach((line, i) => {
        out.push(i === 0 ? `${DIM_SGR}${symbol} ${SGR_RESET}${line}` : `  ${line}`);
      });
      if (inlineHint) out[out.length - 1] += ` ${DIM_SGR}${hintLines.shift()}${SGR_RESET}`;
      for (const line of hintLines) out.push(`${DIM_SGR}  ${line}${SGR_RESET}`);
    }
    this.appendTransientLines(out, { persist: true });
  }

  /**
   * 压缩开始镜像（`compaction/start` durable 词经宿主订阅桥——07 篇 L271
   * 2026-12-09 批注 ③）：手动旗暂存位整值覆写，独立于记录、不触发入态、不作
   * 计时起点（身份键与计时起点取进度帧 `startedAt`）；聚焦与否皆记账（非聚焦
   * 会话照常走完记录机）。手动路（reason=manual）成功回执由 /compact 命令腿
   * 携耗时——收尾完成行不双出（L302 B2 定形注）。
   */
  applyCompactionStartMirror(sessionId: string, manual: boolean): void {
    this.compactionManualStaging.set(sessionId, manual === true);
  }

  /**
   * 压缩结束镜像（`compaction/end`——批注 ③ 处置表）：
   * - `completed`：记录在 `active` → 转 `closing`（采样暂存位入收尾旗快照、
   *   起挂起定时器、不出完成行——等终帧）；记录已在 `closing`/`easing`（迟到/
   *   重复镜像）忽略；记录不在场 → 即出回放形完成行（`上下文已压缩`，收尾旗
   *   真则不出）、任务行不动。聚焦会话须清已用值（批 D·②——下一次
   *   `context_usage` 真值到达前按「用量未知 / <窗>」缺席形呈现）。
   * - `failed`：记录（任一相位，连同④快照）删除；聚焦会话任务行落④携因
   *   （失败直呈律——④ 覆盖⑤，守恒律的另一半）。
   * - `vetoed` / `aborted`：删记录 + 任务行按复原律归位（在飞重建态①/③、
   *   携带④快照复原④、否则归闲——**不**无条件 `goIdle`）。
   * 记录层先于聚焦门消费（非聚焦会话照常流转——完成行入待吐账）。
   */
  applyCompactionEndMirror(
    sessionId: string,
    outcome: 'completed' | 'failed' | 'aborted' | 'vetoed',
    error?: string,
  ): void {
    const focused = sessionId === this.sessionId;
    const record = this.compactionRecords.get(sessionId);
    if (outcome === 'failed') {
      this.deleteCompactionRecord(sessionId, record, false); // 记录先行删（含挂起/缓动定时器）
      if (focused) {
        // 终态④覆盖压缩头（enterError 覆盖态⑤——放行栏；裸形 reason 缺席）
        this.taskLine.enterError(error !== undefined && error !== '' ? singleLineHeader(error) : undefined);
        this.touchFixed();
      }
      return;
    }
    if (outcome === 'completed') {
      if (record !== undefined && record.phase === 'active') {
        record.phase = 'closing';
        // 收尾旗快照恰采样一次（此后暂存位变化不改本次判定）
        record.closingManual = this.compactionManualStaging.get(sessionId) ?? false;
        this.armCompactionTimer(sessionId, COMPACTION_SETTLE_MAX_MS, () => {
          const current = this.compactionRecords.get(sessionId);
          if (current === undefined || current.phase !== 'closing') return;
          // 挂起超时 = 回放形完成行（收尾旗真则不出）+ 删记录 + 复原律
          this.finishCompactionRecord(sessionId, current, true);
        });
        // active → closing 迁移拍只走供数位（显示比率自现值继续缓动、计时起点不动）
        if (focused && this.taskLine.taskState === 'compacting') {
          this.taskLine.setCompactionProgress(this.recordView(record));
          this.touchFixed();
        }
      } else if (record === undefined) {
        // 回放形（镜像先于任何进度帧 / 兑现后迟到）：回放形完成行、任务行不动
        const manual = this.compactionManualStaging.get(sessionId) ?? false;
        if (!manual) this.emitCompactionLine(sessionId, '上下文已压缩', focused);
      }
      // 记录已在 closing / easing：重复 / 迟到镜像忽略（终帧处置归 done）
      if (focused) {
        // 批 D·②：压缩后读数清位——已用值清空、窗保留（清位只挂聚焦会话）；
        // 下一次 context_usage 真值到达前按「用量未知 / <窗>」缺席形呈现
        this.contextUsedTokens = null;
        this.invalidateCountDisplay(); // 显示缓存连清（读位现算——用量未知形当帧可见）
        this.refreshFooter();
        this.touchFixed();
      }
      return;
    }
    // vetoed / aborted：删记录 + 复原律（记录不在场 = 零任务行写入）
    this.finishCompactionRecord(sessionId, record, false);
  }

  /**
   * 压缩进度帧消费（live 路——07 篇 L271 批注 ③⑤⑥）。写入在聚焦过滤之前：
   * 非聚焦会话照常建档流转（完成行入待吐账），聚焦会话才写任务行。
   * - `planning` / `summarizing`（含增量帧）：无记录 / 异键 → 建 active（异键 =
   *   换装）；同键 active → 更新（目标比率单调、读数定格）；同键 `closing` /
   *   `easing` → 陈旧增量帧忽略（收态后不回退相位）。
   * - `done`：记录不在场 / 异键 / 已 `easing` → 零呈现；同键 active/closing →
   *   终帧处置（完成行 + 缓动收满 / 动效关删记录复原）；非聚焦删记录 + 行入账。
   * - `deferred`：同键 active → 删记录 + 复原律；其余零呈现。
   * - `writing`：协议阶段帧无专属呈现形、不作入态触发——零动作。
   */
  private applyCompactionProgress(sessionId: string, frame: CompactionProgressFrame, focused: boolean): void {
    const stage = frame.stage;
    if (stage === 'planning' || stage === 'summarizing') {
      const record = this.compactionRecords.get(sessionId);
      if (record === undefined || record.startedAt !== frame.startedAt) {
        this.createCompactionRecord(sessionId, frame, focused, record);
      } else if (record.phase === 'active') {
        this.updateCompactionRecord(record, frame);
        if (focused) this.reconcileCompaction();
      }
      return;
    }
    if (stage === 'done') {
      this.applyCompactionDone(sessionId, frame, focused);
      return;
    }
    if (stage === 'deferred') {
      const record = this.compactionRecords.get(sessionId);
      if (record === undefined || record.startedAt !== frame.startedAt || record.phase !== 'active') return;
      this.finishCompactionRecord(sessionId, record, false); // 产出停止待落账——复原律归位
      return;
    }
    // writing：零动作（见方法注）
  }

  /** 记录建立（入态帧 / 换装）：④快照承接 + 旧件结清 + 聚焦会话入态（记录建立拍例外——盖④） */
  private createCompactionRecord(
    sessionId: string,
    frame: CompactionProgressFrame,
    focused: boolean,
    stale: CompactionRecord | undefined,
  ): void {
    // ④ 快照：聚焦会话任务行呈④取任务行（裸形 reason = null）；否则承接旧件
    // （换装拍④的逻辑在场不随换装消失）。非聚焦换装一律承接旧件。
    const coveredError =
      focused && this.taskLine.taskState === 'error'
        ? { reason: this.taskLine.errorReason }
        : (stale?.coveredError ?? null);
    if (stale !== undefined) this.abandonCompactionRecord(sessionId, stale, focused);
    const determinate = frame.generatedChars !== undefined && frame.targetChars !== undefined && frame.targetChars > 0;
    const ratio = determinate ? (compactionTargetRatio(frame.generatedChars, frame.targetChars) ?? 0) : 0;
    const record: CompactionRecord = {
      startedAt: frame.startedAt,
      phase: 'active',
      determinate,
      reachedRatio: ratio,
      generatedChars: frame.generatedChars ?? null,
      targetChars: frame.targetChars ?? null,
      doneArrivedAt: null,
      r0: null,
      closingManual: false,
      coveredError,
    };
    this.compactionRecords.set(sessionId, record);
    if (focused) this.enterCompactionPresentation(record);
  }

  /**
   * 换装旧件结清：`closing` 相位先按回放形结清（收尾旗快照真则不出），`easing` /
   * `active` 直接作废；随后删记录与定时器（新件承接由调用方完成）。
   */
  private abandonCompactionRecord(sessionId: string, record: CompactionRecord, focused: boolean): void {
    if (record.phase === 'closing' && !record.closingManual) {
      this.emitCompactionLine(sessionId, '上下文已压缩', focused);
    }
    this.cancelCompactionTimer(sessionId);
    this.compactionRecords.delete(sessionId);
  }

  /** 同键 active 增量帧：目标比率取 max（单调律）；读数定格末枚正值帧（预算回落不回退已达比率） */
  private updateCompactionRecord(record: CompactionRecord, frame: CompactionProgressFrame): void {
    if (frame.targetChars !== undefined) record.targetChars = frame.targetChars;
    if (frame.generatedChars !== undefined) {
      record.generatedChars = Math.max(record.generatedChars ?? 0, frame.generatedChars);
    }
    const ratio = compactionTargetRatio(record.generatedChars, record.targetChars);
    if (ratio !== null) {
      record.determinate = true;
      record.reachedRatio = Math.max(record.reachedRatio, ratio);
    }
  }

  /** `done` 到达拍（终帧处置）：完成行 + 相位迁移（缓动 / 动效关 / 非聚焦删记录） */
  private applyCompactionDone(sessionId: string, frame: CompactionProgressFrame, focused: boolean): void {
    const record = this.compactionRecords.get(sessionId);
    if (record === undefined || record.startedAt !== frame.startedAt || record.phase === 'easing') return;
    // 到达拍时间只取一次（完成行耗时与缓动起点同源——⑥ 严格式 doneArrivedAt − startedAt）
    const arrivedAt = this.now();
    // 手动判据：closing 读收尾旗快照、active 读暂存位现值（start 镜像未达 = 自动路）
    const manual =
      record.phase === 'closing' ? record.closingManual : (this.compactionManualStaging.get(sessionId) ?? false);
    if (!manual) {
      // live 完成行：令牌两读数（任一侧缺席则整段省）+ 耗时（doneArrivedAt − startedAt）
      const elapsedMs = Math.max(0, arrivedAt - record.startedAt);
      const tokens =
        frame.tokensBefore !== undefined && frame.tokensAfter !== undefined
          ? ` · ${formatTokensCompact(frame.tokensBefore)} → ${formatTokensCompact(frame.tokensAfter)}`
          : '';
      this.emitCompactionLine(sessionId, `上下文已压缩${tokens} · ${formatElapsedRecap(elapsedMs)}`, focused);
    }
    this.cancelCompactionTimer(sessionId); // closing 挂起定时器撤（终帧已到）
    if (!this.animationsEnabled) {
      // 动效关：done 即时扫满由复原律归位兑现——删记录 + 复原律（无缓动帧、完成行已出）
      this.finishCompactionRecord(sessionId, record, false);
      return;
    }
    if (!focused) {
      // 非聚焦：随终帧删记录、不起定时器（任务行零写入——完成行已入待吐账）
      this.compactionRecords.delete(sessionId);
      return;
    }
    // 转 easing：done 到达拍仍不定形的转确定形（自空格扫满、读数段缺席）
    let r0: number;
    if (this.taskLine.taskState === 'compacting') {
      // 采样面 = 同一供数调用的返回值（组件按迁移前事件态现算显示比率）；r0 由组件
      // 随入口视图取 preDisplay，此处把采样值回填记录供重建路复算
      r0 = this.taskLine.setCompactionProgress({
        startedAt: record.startedAt,
        phase: 'easing',
        determinate: true,
        reachedRatio: record.reachedRatio,
        doneArrivedAt: arrivedAt,
        r0: null,
        generatedChars: record.generatedChars,
        targetChars: record.targetChars,
      });
    } else {
      // 任务行④盖⑤ / 无呈现史：r0 = 已达比率（不定形 r0 = 0）——done 拍无上跳
      r0 = record.determinate ? record.reachedRatio : 0;
    }
    record.phase = 'easing';
    record.doneArrivedAt = arrivedAt;
    record.r0 = r0;
    record.determinate = true; // done 转确定形（读数段按定格值——不定形转定形时读数缺席）
    // 采样调用即供数收口（③ 定源句：done 拍采样取其一、不另立调用位）——组件按入口
    // 视图完成 active/closing → easing 换装，easing 曲线自 r0/doneArrivedAt 续算；
    // 重绘由组件 onChange → touchFixed 承接。
    this.armCompactionTimer(sessionId, COMPACTION_SETTLE_MAX_MS, () => {
      const current = this.compactionRecords.get(sessionId);
      if (current === undefined || current.phase !== 'easing' || current.startedAt !== record.startedAt) return;
      this.finishCompactionRecord(sessionId, current, false); // 缓动到点 = 删记录 + 复原律
    });
  }

  /**
   * 记录收态：`emitReplayLine` 为真先按回放形结清（完成行——收尾旗快照真则不出），
   * 随后删记录并按复原律归位；`false` = 零行结清（vetoed/aborted / deferred /
   * failed / done）。
   */
  private finishCompactionRecord(
    sessionId: string,
    record: CompactionRecord | undefined,
    emitReplayLine: boolean,
  ): void {
    if (record !== undefined && emitReplayLine && !record.closingManual) {
      this.emitCompactionLine(sessionId, '上下文已压缩', sessionId === this.sessionId);
    }
    this.deleteCompactionRecord(sessionId, record, true);
  }

  /** 删记录（含定时器 / 秒针）；`restore` = 按复原律归位任务行（非聚焦零写入） */
  private deleteCompactionRecord(sessionId: string, record: CompactionRecord | undefined, restore: boolean): void {
    this.cancelCompactionTimer(sessionId);
    this.compactionRecords.delete(sessionId);
    if (sessionId === this.sessionId) this.stopCompactionSecondsTick();
    if (restore) this.settleCompactionPresentation(sessionId, record);
  }

  /**
   * 任务行复原律（批注 ③）：记录收态后按四路复原——④在屏（`taskState ===
   * 'error'`）任务行不动；驱动在飞（在飞净计数 > 0 或退避窗在账）重建态①/③
   * （重建态① 重算 R80 隐藏位）；记录携④快照 → 复原④；否则归闲。非聚焦零写。
   * 组件态⑤ 守卫拦下 enterWorking / enterRetry——故先 `goIdle()` 离场再归位。
   */
  private settleCompactionPresentation(sessionId: string, record: CompactionRecord | undefined): void {
    if (sessionId !== this.sessionId) return; // 非聚焦——零任务行写入
    if (record === undefined && this.taskLine.taskState !== 'compacting') return; // 无记录且未呈⑤——无任务行义
    if (this.taskLine.taskState === 'error') return; // ④在屏——任务行不动（收态不改写最新态）
    this.taskLine.goIdle(); // 先离场（态⑤ 守卫下的态①②③写入须在离场后）
    this.headSampler.reset(); // 记录在场期拦下的活头不承接——采样位随离场复位（下一活头重新领沿）
    this.labelSampler.reset(); // 折叠标签暂存同清（不跨收态冲出）
    if (record === undefined) {
      this.touchFixed();
      return;
    }
    const inFlight = (this.inFlightBySession.get(sessionId) ?? 0) > 0;
    const retryWait = this.retryWaitBySession.get(sessionId);
    if (inFlight) {
      this.taskLine.enterWorking();
      // 重建态① 的 R80 隐藏位重算：槽开 ∧ 文本尾窗行数 > 0 ∧ 末枚 delta 尾类非思考
      if (this.compactionStreamTailHidden()) this.taskLine.setStreamTailHidden(true);
    } else if (retryWait !== undefined) {
      if (retryWait === null)
        this.taskLine.enterWorking(); // 续入待起跑占位态①
      else this.taskLine.enterRetry(retryWait.attempt, retryWait.maxAttempts, retryWait.nextAt);
    } else if (record.coveredError !== null) {
      this.taskLine.enterError(record.coveredError.reason ?? undefined); // 复原④（裸形 reason = null）
    }
    this.touchFixed();
  }

  /**
   * 重建态① 的 R80 隐藏位（07 篇 L272 ② 压缩复原律统一判据）：
   * 流式槽开 ∧ 文本尾窗行数 > 0 ∧（本槽已触发 R80 隐藏单调锁 ∨ 当前已放行尾非思考）。
   * 有锁分支（压缩在场期文本尾落屏置锁后交错重入思考）复原隐藏（2→0）；无锁分支
   * （onRepaint 重置单调锁后 R134 首条整包或单包 [text, thinking]）维持 ⑩(k) 思考尾子例（2→1）。
   */
  private compactionStreamTailHidden(): boolean {
    if (this.transcript.snapshot.at(-1)?.kind !== 'streaming') return false;
    if (this.transcript.streamingTextLineCount(this.io.size().columns) <= 0) return false;
    return this.slotStreamTailHiddenLocked || this.lastTailKind !== 'thinking';
  }

  /** 记录 → 组件供数视图（只读快照） */
  private recordView(record: CompactionRecord): CompactionProgressView {
    return {
      startedAt: record.startedAt,
      phase: record.phase,
      determinate: record.determinate,
      reachedRatio: record.reachedRatio,
      doneArrivedAt: record.doneArrivedAt,
      r0: record.r0,
      generatedChars: record.generatedChars,
      targetChars: record.targetChars,
    };
  }

  /** 态⑤ 入态 / 换装 / 重建（记录为准——任务行前后皆呈⑤亦重取锚点）；动效关起秒针拍 */
  private enterCompactionPresentation(record: CompactionRecord): void {
    this.taskLine.enterCompacting(record.startedAt);
    this.taskLine.setCompactionProgress(this.recordView(record));
    if (!this.animationsEnabled) this.armCompactionSecondsTick();
    this.touchFixed();
  }

  /**
   * 态⑤ 呈现对账（幂等）：聚焦会话记录在场 ∧ 任务行未呈④（或 `force` = ④ 逻辑
   * 离场拍）→ 入态 / 供数；已呈⑤ = 只走供数位（增量帧与 active→closing 迁移拍
   * 零重置）；任务行呈④ = 进度帧只写记录、不改任务行。
   */
  private reconcileCompaction(force = false): void {
    const record = this.compactionRecords.get(this.sessionId);
    if (record === undefined) return;
    if (this.taskLine.taskState === 'error' && !force) return; // ④在屏——不盖④
    if (this.taskLine.taskState !== 'compacting') {
      this.enterCompactionPresentation(record); // 记录建立拍例外 / ④ 离场拍重入
      return;
    }
    this.taskLine.setCompactionProgress(this.recordView(record)); // 供数位
    this.touchFixed();
  }

  /** 完成行吐字：聚焦会话即时 notify（瞬时 info 行）；非聚焦入待吐账（切焦后补吐一次） */
  private emitCompactionLine(sessionId: string, message: string, focused: boolean): void {
    if (focused) {
      this.notify(message, { level: 'info' });
      return;
    }
    const pending = this.compactionPendingLines.get(sessionId);
    if (pending === undefined) this.compactionPendingLines.set(sessionId, [message]);
    else pending.push(message);
  }

  /** 切焦 onRepaint：既有瞬时行救助重放之后按到达序补吐完成行、吐即清 */
  private replayPendingCompactionLines(sessionId: string): void {
    const pending = this.compactionPendingLines.get(sessionId);
    if (pending === undefined) return;
    this.compactionPendingLines.delete(sessionId);
    for (const line of pending) this.notify(line, { level: 'info' });
  }

  /** per-session 收尾定时器（一次性）：先撤旧柄再摆新柄；schedule 缺席 = 零摆（测试直驱） */
  private armCompactionTimer(sessionId: string, delayMs: number, onFire: () => void): void {
    this.cancelCompactionTimer(sessionId);
    if (this.scheduleFn === null) return;
    const token: { handle: unknown } = { handle: null };
    const run = (): void => {
      if (this.compactionTimerHandles.get(sessionId) !== token.handle) return; // 已撤/已换柄——陈旧拍忽略
      this.compactionTimerHandles.delete(sessionId);
      onFire();
    };
    token.handle = this.scheduleFn(run, delayMs);
    this.compactionTimerHandles.set(sessionId, token.handle);
  }

  /** 撤 per-session 收尾定时器（幂等） */
  private cancelCompactionTimer(sessionId: string): void {
    const handle = this.compactionTimerHandles.get(sessionId);
    if (handle === undefined) return;
    this.compactionTimerHandles.delete(sessionId);
    this.cancelFn(handle);
  }

  /** 停机全清 per-session 收尾定时器（终退零迟到写） */
  private cancelAllCompactionTimers(): void {
    for (const sessionId of [...this.compactionTimerHandles.keys()]) this.cancelCompactionTimer(sessionId);
  }

  /** 态⑤ 在屏判据（聚焦会话记录在场 ∧ 任务行呈⑤——④盖⑤期不走秒针） */
  private compactionPresented(): boolean {
    return this.compactionRecords.has(this.sessionId) && this.taskLine.taskState === 'compacting';
  }

  /**
   * 任务行守恒闸（07 篇 L271 批注 ③ ⑧——结构闸）：闸谓词 = **聚焦会话记录在场**
   * （任一相位），不按任务行呈⑤判、不按事件名点名。为真期任务行的态①②③ /
   * R80 隐藏位 / 详情 / 活头写入一律拦下（呈现留给态⑤ 供数位）；事件账照常记
   * （trackProgress / 工具账 / 用量），收态按事件账与④快照复原。
   * 放行栏：`enterError`（④ > ⑤）、对账位（帧到达 / agent_start ④离场拍 /
   * onRepaint 重建）、态⑤ 自身供数位；`agent_end{completed|aborted}` 的
   * `goIdle` 归延后栏（记录在场不归闲——态⑤ 维持至收态）。
   */
  private get compactionHoldsTaskLine(): boolean {
    return this.compactionRecords.has(this.sessionId);
  }

  /** 秒针拍（动效关、态⑤在屏期）：周期只请帧（耗时括号段与详情随渲染现算） */
  private armCompactionSecondsTick(): void {
    if (this.scheduleFn === null || this.animationsEnabled || this.compactionSecondsHandle !== null) return;
    if (!this.compactionPresented()) return;
    const tick = (): void => {
      this.compactionSecondsHandle = null;
      if (!this.running || this.suspendedMain || this.shuttingDown) return;
      if (!this.compactionPresented()) return; // 离场即停摆
      this.touchFixed(); // 只请帧——组件渲染期按注入钟现算读数
      this.armCompactionSecondsTick();
    };
    this.compactionSecondsHandle = this.scheduleFn(tick, COMPACTION_SECONDS_TICK_MS);
  }

  /** 停秒针拍（幂等） */
  private stopCompactionSecondsTick(): void {
    if (this.compactionSecondsHandle === null) return;
    this.cancelFn(this.compactionSecondsHandle);
    this.compactionSecondsHandle = null;
  }

  /**
   * Job 终态收口单行（07 §4.1 V-0 注①聚合律——TUI 视觉重设计批 V-1 笔2）：
   * 子代理 Job 结算的正文流收口呈现。成功 `✓ 名 · 完成`（✓ 段 status 单源工厂
   * Success 档——恒 bold）/ 失败 `✗ 名 · 一句话原因`〔terminal.detail 截断〕
   * （✗ 段 Failure 档——恒 bold）/停止 `⏹ 名 · 已停止〔 · detail〕`。✓／✗ 段
   * 取终端 ANSI 色板位 2／1 且恒 bold（07 篇 L196 R72 批注 ②「exec 收尾行」+
   * L207 R82 批注「status 消费位恒 bold」；主题 × 状态合流批迁入——修前两段
   * 无 bold）。瞬时行同 notify 律（追加即定稿、不占帽不回收——「让位」= JobPanel
   * 运行行移除，非本行回收）；未终态防御位零呈现。调用判据（kind/owner 焦点滤）
   * 归 tui-entry 订阅位。
   */
  appendJobSettledLine(entry: JobEntry): void {
    const terminal = entry.terminal;
    if (terminal === undefined) return;
    const columns = this.io.size().columns;
    // 名段与原因段各吃行宽半（一句话帽——整行可见宽不超屏宽，防漂账物理行）
    const nameBudget = Math.max(4, Math.floor((columns - 6) / 2));
    const name = truncateToWidth(sanitizeLineText(entry.name), nameBudget);
    if (terminal.status === 'completed') {
      this.appendTransientLine(`${buildSgr(statusStyle('success', this.theme))}✓${SGR_RESET} ${name} · 完成`);
      return;
    }
    if (terminal.status === 'failed') {
      const reason = truncateToWidth(
        sanitizeLineText(terminal.detail ?? '未知原因'),
        Math.max(0, columns - stringWidth(name) - 6),
      );
      this.appendTransientLine(`${buildSgr(statusStyle('failure', this.theme))}✗${SGR_RESET} ${name} · ${reason}`);
      return;
    }
    // killed：已停止（detail 在场附归因——收口/打断的归因语）
    // detail 预算收口算式（防再漂——2026-10-04 亲算定谳）：固定前缀 = 停止符(1)
    // + 空格(1) + nameW + " · "(3) + 已停止(6) = nameW+11，detail 段再自带
    // " · "(3) 合计 nameW+14——预算须减 14；只减 10 时 detail 填满预算整行
    // 超宽（appendTransientLine 瞬时路无帽直写，终端 autowrap 产未入账物理行
    // ——cursorRow 漂账族）。对照 failed 腿核算形：固定 nameW+5、减 6 → 整行
    // 恒 columns-1。
    const detail =
      terminal.detail !== undefined
        ? ` · ${truncateToWidth(sanitizeLineText(terminal.detail), Math.max(0, columns - stringWidth(name) - 14))}`
        : '';
    this.appendTransientLine(`${buildSgr({ fg: this.theme.secondary })}⏹${SGR_RESET} ${name} · 已停止${detail}`);
  }

  /**
   * R148(a)：判某审批是否以子代理来源在指定会话屏幕呈现。
   * 供 `tui-entry.ts` 的 `APPROVAL_SETTLED_EVENT` 订阅对子会话 durable 落账的决议放行呈现
   * （`notice.sessionId === childSessionId !== focusedId` 时仍能在父屏落地「· 线程：{jobName}」）。
   */
  wasApprovalPresentedIn(approvalId: string, sessionId: string): boolean {
    const rec = this.approvalOriginNames.get(approvalId);
    return rec !== undefined && rec.presentedSessionId === sessionId;
  }

  /** R148(a)：清理某审批的来源簿记（未落决策行路径调用，防 Map 无界泄漏） */
  clearApprovalOrigin(approvalId: string): void {
    this.approvalOriginNames.delete(approvalId);
  }

  /**
   * 直播腿审批决策行追加（挖掘 31 轮 [1]——approval/settled 总线消费位）：
   * **块账路**非瞬时行（appendJobSettledLine 那一路）——入 transcript 块集
   * 计 dialogueBlockCount、占 blockCap 帽，repaint 投影重建自愈（fold 按
   * seq 归位同构）。调用判据（焦点滤 + isUserApprovalDecision 谓词滤）归
   * tui-entry 订阅位。
   */
  appendApprovalDecisionLine(input: {
    decision: 'approve' | 'always' | 'reject';
    summary: string;
    approvalId?: string;
    threadName?: string;
  }): void {
    const originRecord = input.approvalId !== undefined ? this.approvalOriginNames.get(input.approvalId) : undefined;
    const originThread = input.threadName ?? originRecord?.jobName;
    if (input.approvalId !== undefined) this.approvalOriginNames.delete(input.approvalId);
    const summaryWithThread =
      originThread !== undefined && originThread.trim() !== ''
        ? input.summary !== ''
          ? `${input.summary} · 线程：${originThread}`
          : `线程：${originThread}`
        : input.summary;
    this.transcript.appendApprovalDecision({ decision: input.decision, summary: summaryWithThread, theme: this.theme });
    // 块账入 present 链（onEnvelope 同形三步——apply/present/render；present
    // 携块集快照驱动主屏增量对账，缺此步新块不入帧）
    this.enqueuePresent();
    this.requestRender();
  }

  /**
   * 直播腿问答落史行追加（挖掘 36 轮 [2]——ask/settled 总线消费位）：ask
   * 收场落史经宿主订阅腿回灌（**非后端自主记录**——后端面 confirm/select/
   * input 无会话语境，跨会话错挂 + 竞速败腿误记两害使记录位定谳归 UiCore
   * 收场单汇点）；appendApprovalDecisionLine 同形（块账入 present 链）。
   * live-only 块——onRepaint 重建后诚实消失（transcript 块型律）。调用位
   * 过滤（聚焦限定）归 tui-entry 订阅位。
   */
  appendAskDecisionLine(input: AskDecisionLineInput): void {
    this.transcript.appendAskDecision(input);
    // 块账入 present 链（appendApprovalDecisionLine 同律——缺此步新块不入帧）
    this.enqueuePresent();
    this.requestRender();
  }

  /**
   * 直播腿模型切线块追加（挖掘 52 轮件 B——选择器/循环柄单源闭包消费位）：
   * appendApprovalDecisionLine 同形三步（块账入 present 链——缺 enqueue
   * 新块不入帧）。**槽感知归位**在 transcript.appendModelChange 单源（mid-run
   * 切线让槽居尾）；调用位过滤（聚焦限定）归 tui-entry 闭包位。
   */
  appendModelChangeLine(input: ModelChangeLineInput): void {
    this.transcript.appendModelChange(input);
    this.enqueuePresent();
    this.requestRender();
  }

  /**
   * 直播腿宿主通知块追加（挖掘 53 轮件 C——tui-entry 升级腿闭包消费位）：
   * appendApprovalDecisionLine 同形三步（块账入 present 链——缺 enqueue 新块
   * 不入帧）。**槽感知归位**在 transcript.appendNotice 单源（mid-run 通知让槽
   * 居尾）；调用位过滤（聚焦限定）归 tui-entry 闭包位。
   */
  appendNoticeLine(input: NoticeLineInput): void {
    this.transcript.appendNotice(input);
    this.enqueuePresent();
    this.requestRender();
  }

  /**
   * 直播腿评审卡追加（35 池件 9——渠道/插件侧经装配位闭包消费）：
   * appendNoticeLine 同形三步（块账入 present 链——缺 enqueue 新块不入帧）。
   * **槽感知归位**在 transcript.appendReview 单源（mid-run 评审卡让槽居尾）；
   * 调用位过滤（聚焦限定）归装配闭包位。
   */
  appendReviewLine(input: ReviewLineInput): void {
    this.transcript.appendReview(input);
    this.enqueuePresent();
    this.requestRender();
  }

  /**
   * 直播腿回合收尾块追加（挖掘 43 轮件 A——agent_end completed 腿消费位）：
   * recap 行从瞬时行迁 turn-recap 块载体（词面单源 runRecapLine 不动——只迁
   * 载体）；appendApprovalDecisionLine 同形三步（块账入 present 链——缺
   * enqueue 新块不入帧）。live-only 块——onRepaint 重建后诚实消失（transcript
   * 块型律）。aborted 形不走本路（瞬时回执维持——回执非记账线，V-0 注⑥）。
   */
  private appendTurnRecapLine(label: string): void {
    this.transcript.appendTurnRecap({ label });
    this.enqueuePresent();
    this.requestRender();
  }

  /**
   * 瞬时说明行入正文流（notify 与 ask 撤销说明行共用路——07 §4.3「曾在屏
   * 者由通道上撤销说明行」）：槽判定按**到达时刻**真相分流（2026-09-22 修复）
   * ——槽在场直推 slotTransients 让位（关槽帧排空，到达序保持），无槽入
   * 合并队列 + 渲染请求（同步直出模式立即落地；注入调度随帧合并——transient
   * 到达序保持）。挂起期入缓冲账不丢（复起补显射界含瞬时行——批 10f-4）。
   */
  private appendTransientLine(line: string, opts?: { persist?: boolean }): void {
    this.appendTransientLines([line], opts);
  }

  /**
   * 多行瞬时行入流（notify 折行产物——逐元素一行契约由 wrapText 保证）。
   * opts.persist = 保全档位（两档语义见 PendingOp transient 形注释——
   * 缺省当场档）。
   */
  private appendTransientLines(lines: readonly string[], opts?: { persist?: boolean }): void {
    if (this.suspendedMain) {
      this.suspendedTransients.push(...lines); // 停屏期瞬时行缓冲（不入 op 队列——复起不走合并直补吐）
      return;
    }
    // 槽判定用到达时刻 snapshot（非 flush 期回看）：入队与 flush 之间 snapshot
    // 可被同帧后续事件推进（[transient, present] 交错序两方向）——flush 期回看
    // 未来态会双向判错（① 关槽 present 已定稿 → 误判无槽直写嵌槽首行位破槽形；
    // ② 开槽 present 已起流 → 误判有槽入缓冲延迟到关槽帧、排到整条流式消息
    // 之后）。槽在场（末块 streaming）直推 slotTransients 让位（与
    // replayTransients 同判定形——既有编舞保序：关槽帧 flush 的 present 落地后
    // drainSlotTransients 排空），不入 pendingOps；此路零屏面变化故不请帧
    if (this.transcript.snapshot.at(-1)?.kind === 'streaming') {
      if (lines.length > 0) this.slotTransients.push(...lines);
      return;
    }
    this.pendingOps.push({ kind: 'transient', lines: [...lines], persist: opts?.persist === true });
    this.requestRender();
  }

  /**
   * 帧合并窗内瞬时行抢救收集（权威清点共通件——第五役 S1-a）：按入队序收集
   * pendingOps 中 transient op 的行。present op 不收——权威重建（repaint/
   * resize 全量重画）按行集重建覆盖，丢弃无害（同 suspendMain 转账律）。
   * 修前 onRepaint/handleResize 裸清 pendingOps：合并窗内已入队未落帧的
   * notify 行既不入 scrollback（screen.appendTransient 未达）也不复显即
   * 永失——与瞬时行账不丢不变式破口（suspendMain 挂起转账律的不对称面）。
   */
  private collectPendingTransients(): string[] {
    const lines: string[] = [];
    for (const op of this.pendingOps) {
      if (op.kind === 'transient' && op.persist) lines.push(...op.lines);
    }
    return lines;
  }

  /**
   * 瞬时行权威清点全收（竞窗根因修——onRepaint/handleResize/suspendMain 三路
   * 共用）：已落屏账（landedTransients）与未落帧队列（pendingOps 半边——
   * collectPendingTransients）合并收取，两账同刻清空（单次收取单次重放，防
   * 再收双转——第六役 S1「转账即清队」律同源）。到达序 = 先落屏在前、后入队
   * 在后；重放产物经 appendTransientCapped/flush 再入账，循环自洽。
   */
  private collectAllTransients(): string[] {
    const all = [...this.landedTransients, ...this.collectPendingTransients()];
    this.landedTransients = [];
    return all;
  }

  /**
   * 瞬时行补吐共通编舞（resumeMain 复起 / 权威清点抢救共用）：槽在场（末块
   * streaming）让位 slotTransients（嵌入槽首行位破槽形——关槽帧排空），无槽
   * 先排空既有槽期缓冲（到达序保持——早到的先吐）再现宽收口直写（抢救行
   * 可能是清点前旧宽折行产物——appendTransientCapped 逐行重截保账）。
   */
  private replayTransients(lines: readonly string[]): void {
    if (this.transcript.snapshot.at(-1)?.kind === 'streaming') {
      if (lines.length > 0) this.slotTransients.push(...lines);
      return;
    }
    this.drainSlotTransients();
    if (lines.length > 0) this.appendTransientCapped(lines, { persist: true });
  }

  /** 状态行文案（last-writer-wins——StatusLine 件语义；footer 在场 = 行1 尾注⑨） */
  setStatus(_sessionId: string, status: string): void {
    this.statusLine.setStatus(status);
    // 全域清扫 G1-#3 扇出锚：状态扇出面统一重拉 footer 低频缓存（档位段随
    // 闭包现值收敛——webui 双开切档的远端 setStatus 扇出修前只写尾注不刷段；
    // 本地 /thinking、/sandbox 切档点的显式 refreshFooter 并入本锚单源。活值
    // 段〔累计/速度/上下文〕供数器渲染期自拉；git IO 不进此高频锚）
    this.refreshFooter();
    this.touchFixed();
  }

  /**
   * footer 底栏三行栈重算（V-4 注⑪ 笔3——低频锚全量重算路：构造期/切焦联动
   * onRepaint / agent_end / 档位切换 setStatus / resize）：低频值缓存刷新
   * （tiers fold / cwdLabel 闭包——git 归 refreshFooterGit 独立锚不在此路）
   * + 段集组装（活值供数器注入）。**公开面**：档位切换点（装配侧选定闭包）
   * 经本面即时收敛。
   */
  refreshFooter(): void {
    if (!this.footerEnabled) return;
    this.rebuildFooter();
  }

  /**
   * footer 段集组装（缓存变体——resize 高频路同走零读盘〔git〕）：低频值
   * （mode/thinking/sandbox/cwd）低频锚拉闭包入缓存字段，活值（累计/速度/
   * 上下文）经供数器闭包渲染期 pull（流中随 tick/触帧直取现值——承
   * TaskStatusProviders 先例）。fail-open：闭包抛错缩位不虚报（渲染路不因
   * 数据面异常断流——装配侧闭包已自裹，此处兜底防御层）。
   */
  private rebuildFooter(): void {
    if (!this.footerEnabled) return;
    if (this.footerTiers !== undefined) {
      try {
        const pulled = this.footerTiers();
        this.footerMode = pulled.mode;
        this.footerThinking = pulled.thinking;
        this.footerSandbox = pulled.sandbox;
        this.footerModeDanger = pulled.sandboxDanger === true;
      } catch {
        // fail-open：三段缩位不虚报
        this.footerMode = null;
        this.footerThinking = null;
        this.footerSandbox = null;
        this.footerModeDanger = false;
      }
    }
    // shell 直达态覆写（47 轮件 B——行1 模式槽换词 + danger 档）：`!` 命令绕过
    // 模型与沙箱直达用户 shell——沙箱档词在 shell 直达态本不适用，换词是诚实
    // 呈现非遮蔽（YOLO 警示色基建复用 footerModeDanger）
    if (this.shellModeOn) {
      this.footerMode = 'shell';
      this.footerModeDanger = true;
    }
    try {
      this.footerCwd = this.footerCwdLabel !== undefined ? this.footerCwdLabel() : '';
    } catch {
      // fail-open：目录槽缩位
      this.footerCwd = '';
    }
    const helpKey = this.keymap.keyText('global.help');
    this.statusLine.setFooter({
      instruments: () => this.instrumentSlots(),
      env: () => this.envSlots(),
      // 教学位多态文案（07 §4.1 教学位扩双态注 2026-10-05 + B4 待续态 + R161 ③
      // global.help 可配随动 + L253 落码注⑥勘正）：闲态取 keyText('global.help')
      // 单源（缺省 `? 快捷键`、改绑如 f1 后随动 `F1 快捷键`；`[]` 显式解绑后空串
      // 置 '' 整段不出，不得回退硬编码 `?`——键已不工作）
      hint:
        this.footerHint === 'transcript'
          ? this.transcriptFooterText // B6：离底提示（驱动供给——`pgup/pgdn 翻页 · esc/enter 回到底部`）
          : this.footerHint === 'ask'
            ? FOOTER_HINT_ASK_TEXT
            : this.footerHint === 'leader'
              ? // R09 ①/R154：前缀键名与分支取和弦表单源（可配随动）——表取可派发过滤形
                // chordTable（与路由消费同源，柄缺席分支不入教学行）、前缀名取已武装前缀
                leaderFooterHint(this.chordTable, this.leaderArmedPrefix ?? undefined)
              : this.footerHint === 'shortcuts'
                ? `${displayKeyName(helpKey)} / esc 关闭` // R158：速查关闭提示（对偶 codex close_hint；键名取 keyText 单源）
                : this.footerHint === 'idle'
                  ? helpKey !== ''
                    ? `${displayKeyName(helpKey)} 快捷键`
                    : ''
                  : this.footerHint === 'busy'
                    ? FOOTER_HINT_BUSY_TEXT
                    : this.footerHint === 'backtrack'
                      ? FOOTER_HINT_BACKTRACK
                      : '',
      modeDanger: this.footerModeDanger,
      // goal 态词供数器（件 G——行2 首槽）：读帧首缓存（goalRowsCache——SQL
      // 不进渲染帧同律），goalStatus 注入缺席 = 恒 null 零占位旧槽序
      goalState: () => this.goalFooterWord(this.goalRowsCache),
      // R80（终裁 3 乙案两全）：流式尾隐藏期行 1 尾注位承载「本轮 N」实时读数
      streamingTurnUsage: () => this.streamingTurnUsageText(),
    });
    this.touchFixed();
  }

  /**
   * 本轮 token 实时读数单源（taskLine 非隐藏忙态与 footer R80 streamingTurnUsage 共用）。
   * 取紧凑形 + 定宽形（07 篇 L278 token 计数一律紧凑形 ①′ 活读数位定宽律）——逐 delta
   * 重供数的读数若宽度随值变（去尾零：`1.09K` → `1.1K` → `1.11K`），任务行括号段起点
   * 与 R80 尾注其后的在屏位会逐帧横移；档内左补空格后起点恒定。
   * 轨道 A（流式节拍律批①）：读显示缓存（countDisplayText——采样窗内持旧、窗满冲出；
   * 失效后首读现算）；供数层 turnEstimator 零降频。
   */
  private turnTokensText(): string {
    return this.countDisplayText().turn;
  }

  /** R80 流式隐藏期 footer 行 1 尾注读数（任务行量高 0 时承载「本轮 N」，其余缺席） */
  private streamingTurnUsageText(): string {
    return this.taskLine.isStreamTailHidden ? this.turnTokensText() : '';
  }

  /** 本轮 token 读数现算（显示缓存的供数腿——估值器 ⑥c 逐事件入账后的最新值） */
  private turnTokensTextNow(): string {
    const tokens = this.turnEstimator.estimate();
    return tokens > 0 ? `本轮 ${formatTokensCompactFixed(tokens)}` : '';
  }

  /**
   * 计数显示缓存读位（轨道 A）：缓存缺席（失效后 / 起步）首读现算并落缓存；在场即返
   * 缓存值——窗内其他重绘读不到最新读数。
   */
  private countDisplayText(): CountDisplayText {
    if (this.countDisplay === null) {
      this.countDisplay = { turn: this.turnTokensTextNow(), context: this.contextSlotTextNow() };
    }
    return this.countDisplay;
  }

  /** 计数显示缓存失效（相位切换 / 终态 / 权威重建——读位回到现算；暂存槽与窗同清） */
  private invalidateCountDisplay(): void {
    this.countSampler.reset();
    this.countDisplay = null;
  }

  /** 计数显示缓存落账（领沿 / 直通 / 窗满冲出的统一写口）——返回是否有可见变化（等值零变更零触帧） */
  private applyCountDisplay(value: CountDisplayText): boolean {
    const current = this.countDisplay;
    this.countDisplay = value;
    return current === null || current.turn !== value.turn || current.context !== value.context;
  }

  /**
   * 行 1 仪表槽列（注⑪② 定序——模式/思考/模型/累计/速度/上下文；'' 槽
   * 缺席过滤）：模式/思考/模型读低频缓存；累计活值现拉；速度经 500ms 显示
   * 节流窗；上下文走轨道 A 计数显示缓存。抛错由 StatusLine pullSafe 兜底
   * 整段缩位（防御层——此处逐段自裹优先）。
   */
  private instrumentSlots(): string[] {
    const slots: string[] = [];
    if (this.footerMode !== null) slots.push(this.footerMode);
    // 模态编辑指示词（39 池 P4·L——第 2 位：模式词后。null = 关零占位；
    // 坍缩梯保位——右起丢非模式槽，本槽居首段坍缩最后失位）
    if (this.modalIndicatorCache !== null) slots.push(this.modalIndicatorCache);
    if (this.footerThinking !== null) slots.push(this.footerThinking);
    if (this.footerModelShort !== '') slots.push(this.footerModelShort);
    if (this.footerSessionSpent !== undefined) {
      try {
        const spent = this.footerSessionSpent();
        // 紧凑形 + 定宽形（07 篇 L278 ①′）：累计读数逐落账更新，其后依次是速度与上下文两槽——
        // 读数变窄会让后两槽横移再回位，档内左补空格后速度槽起点恒定
        if (spent > 0) slots.push(`累计 ${formatTokensCompactFixed(spent)}`);
      } catch {
        // fail-open：累计段缩位不虚报
      }
    }
    if (!this.speedSuppressed) {
      // 速度槽双相位供数（注⑪⑥c「一机制喂两槽」）：流中相位（assistant
      // 流式窗内）读估值平滑（本轮估值 ÷ 本轮流式已历时——settled 账在首个
      // turn_end 落账前恒零，纯认 settled 则流中整段缺席）；流中窗外（turn
      // 间工具相位/终态）读 settled 真值（speedView——run 级平均）
      const speed = this.contextStreamLive ? this.streamSpeedView : this.speedView;
      if (speed !== null) {
        // 显示节流 500ms（E 件）：窗内显示持旧、供数层零降频（speed 照常
        // 现算——缺省相位值恒可再算）；相位切换即刷新（语义边界不吞首帧）
        const now = this.now();
        if (this.speedDisplayExpired(now)) {
          this.speedDisplayCache = {
            text: formatTokensPerSecond(speed),
            phase: this.contextStreamLive ? 'stream' : 'settled',
          };
          this.speedDisplayAt = now;
        }
        // 到期判对缓存缺席恒真——上支已落账，此处必非空（`?? ''` 仅过类型关的防御位）
        slots.push(`${this.speedDisplayCache?.text ?? ''} tok/s`);
      } else {
        this.speedDisplayCache = null; // 速度缺席即缓存失效（再现在场即刷新——缺席窗不承旧值）
      }
    }
    const context = this.contextSlotText();
    if (context !== '') slots.push(context);
    return slots;
  }

  /**
   * 速度槽显示缓存到期判（E 件节流窗 + 相位键单源——渲染期刷新与 R80 隐藏期事件驱动
   * 触帧两处消费）：缓存缺席 / 相位翻转 / 窗满（SPEED_SLOT_REFRESH_MS）皆到期。
   */
  private speedDisplayExpired(now: number): boolean {
    return (
      this.speedDisplayCache === null ||
      this.speedDisplayCache.phase !== (this.contextStreamLive ? 'stream' : 'settled') ||
      now - this.speedDisplayAt >= SPEED_SLOT_REFRESH_MS
    );
  }

  /**
   * 速度槽显示是否到期（R80 隐藏期事件驱动触帧的判据——流式节拍律批①）：隐藏期
   * taskLine.tick 零重绘，message_update 无条件 touchFixed 退役后行 1 速度槽仍须保持
   * 事件驱动节律——显示缓存到期（500 ms 窗满 / 缺席再现 / 相位翻转）即由本 delta 触帧。
   * 读既有缓存与相位键（单源 speedDisplayExpired），零新账；速度缺席 / 抑制期恒 false。
   */
  private speedDisplayDue(): boolean {
    if (this.speedSuppressed) return false;
    const speed = this.contextStreamLive ? this.streamSpeedView : this.speedView;
    return speed !== null && this.speedDisplayExpired(this.now());
  }

  /**
   * 行 1 上下文槽文案（注⑪② 三件套）——读轨道 A 计数显示缓存（窗内持旧、窗满冲出；
   * 失效后现算）：max 在场 = `上下文 384K / 1M · 剩 62%`（K/M 单源 formatTokensCompact；
   * 百分比 = 剩余口径带向标词——挖掘 44 轮件 B 与 /usage 余量行同式同值，单源
   * contextRemainingPercent，已用率裸形退役）；缺席 = 二件套（无帽无百分比）；
   * 双缺席整段缩位。
   */
  private contextSlotText(): string {
    return this.countDisplayText().context;
  }

  /**
   * 上下文槽文案现算（显示缓存的供数腿）：max 在场 = `上下文 384K / 1M · 剩 62%`；
   * 缺席 = 二件套（无帽无百分比）；双缺席整段缩位。流中平滑 = settled + 估值器
   * （contextStreamLive 门控——流式窗内开、真值收口关，防 turn 间双计）。已用值取
   * 定宽形 formatTokensCompactFixed（07 篇 L278 ①′——定宽后 ` / <max> · 剩 N%`
   * 起点恒定）；`<max>` 静态、维持不补位。
   */
  private contextSlotTextNow(): string {
    const used = this.contextUsedNow();
    const max = this.contextMaxTokens;
    const hasMax = max !== null && max > 0;
    if (used === null) {
      // 批 D·③ 分形：已用缺席而窗在场 = 「用量未知 / <窗>」（压缩后清位 /
      // provider 未报 usage）；窗亦缺席 = 整段缺席（不虚报 0）
      return hasMax ? `上下文 用量未知 / ${formatTokensCompact(max)}` : '';
    }
    if (!hasMax) return `上下文 ${formatTokensCompactFixed(used)}`;
    return `上下文 ${formatTokensCompactFixed(used)} / ${formatTokensCompact(max)} · 剩 ${contextRemainingPercent(used, max)}%`;
  }

  /**
   * 上下文已用单源（挖掘 31 轮 [6] 上提——footer 槽与 /usage 余量条形行共
   * 消费）：settled 真值缺席返 null；在场 = settled + 流中估值
   * （contextStreamLive 门控——流式窗内开、真值收口关，防 turn 间双计）。
   * 算式自 contextSlotText 逐字搬移（既有 footer 字面锚护体）。
   */
  private contextUsedNow(): number | null {
    const settled = this.contextUsedTokens;
    if (settled === null) return null;
    return settled + (this.contextStreamLive ? this.turnEstimator.estimate() : 0);
  }

  /**
   * 行2 环境槽列（注⑪③ 定序——目录/短 id/⎇ 支名@短哈希/沙箱原词；'' 槽
   * 缺席过滤）：全读低频缓存字段（fold/git IO/查库不进渲染期）；短 id 恒
   * 在场（会话锚——注入 footer 即开）。
   */
  private envSlots(): string[] {
    const slots: string[] = [];
    if (this.footerCwd !== '') slots.push(this.footerCwd);
    slots.push(shortIdOf(this.sessionId));
    if (this.footerGitSuffix !== '') slots.push(this.footerGitSuffix);
    if (this.footerSandbox !== null) slots.push(this.footerSandbox);
    return slots;
  }

  /**
   * footer goal 态词聚合（件 G——§3.10 词面拍板表单源）：空行集 null（零
   * 占位旧槽序）；相位优先序 budget-paused > stalled > running（任一暂停
   * 即警示——整组 footer 只担相位不含账，账在面板行尾任务分职）；多目标
   * 缀 ` · N 项`。attention = 暂停两相 true（首槽警示色——承行1 模式词
   * danger 色律）。
   */
  private goalFooterWord(rows: readonly GoalPanelRow[]): { word: string; attention: boolean } | null {
    if (rows.length === 0) return null;
    let paused = false;
    let stalled = false;
    for (const row of rows) {
      if (row.phase === 'budget-paused') paused = true;
      else if (row.phase === 'stalled') stalled = true;
    }
    // 相位词（优先序 budget-paused > stalled > running）+ 多目标项数缀
    const base = paused ? '目标暂停 · 预算到上限' : stalled ? '目标暂停 · 连续无进展' : '目标运行中';
    const word = rows.length > 1 ? `${base} · ${rows.length} 项` : base;
    return { word, attention: paused || stalled };
  }

  /**
   * ⎇ 槽 git 读盘低频锚（注⑪③——refreshFooterGit；07 注⑪③ 追注定形
   * 三枚）：构造期 + onRepaint（切焦 cwd 漂移）+ 会话复起 resumeMain
   * （复起重画路不触发 onRepaint——挂起期 checkout 换支须此锚收敛）；
   * 支名@短哈希腿 readGitHead 零子进程直读 refs（gitHeadSuffix 单源拼形
   * 去 lead 空格）；**+N/−M 统计段异步腿**（挖掘 39 轮件 II——经 gitQuery
   * seam 子进程只读查询，拼形走 buildFooterGitSuffix 当前键查缓存——缓存
   * 命中锚保形不丢段、旧键回执结构性不虚报；seam 缺席/非库/初生支零行为
   * 变）。**不进 setStatus/resize 高频锚**（07 定值「避 resize 高频读盘」
   * 承 V-3 前律）；闭包缺席/非库/抛错 = 槽缩位不虚报。
   */
  private refreshFooterGit(): void {
    if (!this.footerEnabled || this.footerGitRoot === undefined) {
      this.footerGitSuffix = '';
      return;
    }
    try {
      const head = readGitHead(this.footerGitRoot());
      this.footerGitSuffix = this.buildFooterGitSuffix(head);
      this.ensureBranchStats(head);
    } catch {
      // fail-open：⎇ 槽缩位
      this.footerGitSuffix = '';
    }
  }

  /**
   * ⎇ 槽拼形单源（39 轮件 II）：支名@短哈希（gitHeadSuffix）+ 当前键缓存
   * 命中统计段（` +N −M`——缓存消费的是 stats 值非「跳过一切」，锚上缓存
   * 命中保形不丢段）。detached（branch null、shortHash 在场）不属缺席族
   * ——统计段照常可贴。
   */
  private buildFooterGitSuffix(head: GitHeadInfo): string {
    const base = gitHeadSuffix(head).trim();
    if (base === '') return ''; // 非库/双缺席——槽整体缩位（不虚报）
    const stats = this.cachedBranchStatsText(head);
    return stats === null ? base : base + stats;
  }

  /** 统计缓存键（cwd + shortHash；shortHash null〔初生支/畸形〕退化键——统计腿不 fire） */
  private branchStatsKey(cwd: string, shortHash: string | null): string {
    return `${cwd} ${shortHash ?? 'null'}`;
  }

  /** 当前键查缓存（未命中 undefined 与 null 负缓存分立——null 是缺席值非未算） */
  private cachedBranchStatsText(head: GitHeadInfo): string | null {
    if (this.footerGitRoot === undefined) return null;
    const cached = this.branchStatsCache.get(this.branchStatsKey(this.footerGitRoot(), head.shortHash));
    return cached === undefined ? null : cached;
  }

  /**
   * 统计腿编排（39 轮件 II）：seam 缺席/非库/初生支（shortHash null）no-op；
   * 键命中（含负缓存）零重算；单飞旗在途不叠发（窗内新键 miss 由回执
   * finally 的 refreshFooterGit 重检收敛——有界缺席缩一窗）。**回执只写缓存
   * 永不动 suffix**；回执落地后经 refreshFooterGit 重拼（当前键=回执键才贴
   * 段）+ touchFixed 落帧。失败/双零写 null 负缓存（同键不重试直到键变——
   * 防失败无限重 fire）。
   */
  private ensureBranchStats(head: GitHeadInfo): void {
    if (this.gitQuery === undefined || this.footerGitRoot === undefined) return;
    if (head.shortHash === null) return; // 初生支/畸形——失败缺席（键退化注记）
    const cwd = this.footerGitRoot();
    const key = this.branchStatsKey(cwd, head.shortHash);
    if (this.branchStatsCache.has(key)) return; // 命中（含负缓存）零重算
    if (this.branchStatsInFlight) return; // 单飞——回执 finally 重检收敛
    if (this.branchStatsCache.size > 64) this.branchStatsCache.clear(); // checkout 换支积键防胀（低频量级粗帽）
    this.branchStatsInFlight = true;
    void computeBranchStats(this.gitQuery, cwd)
      .then((stats) => {
        // 双零（在默认支无累计差）= 缺席形；− 为 U+2212（diffCountRuns 计数词汇同源）
        this.branchStatsCache.set(
          key,
          stats === null || (stats.added === 0 && stats.removed === 0) ? null : ` +${stats.added} −${stats.removed}`,
        );
      })
      .catch(() => {
        this.branchStatsCache.set(key, null); // 异常负缓存
      })
      .finally(() => {
        this.branchStatsInFlight = false;
        // 清位即重检（单飞窗内新键被挡的补偿）+ 回执键若为当前键经重拼贴段；
        // refreshFooterGit 内部 catch 兜底（fail-open 槽缩位）
        this.refreshFooterGit();
        this.touchFixed();
      });
  }

  /**
   * 行1 模型短名活写（注⑪② 回迁——ctrl+p 联动）：spec 全形取 id 尾段即写
   * 即触重画；注入缺席（footer 无）no-op 零扰动。全形呈现归 /status 副屏。
   */
  setFooterModel(spec: string): void {
    if (!this.footerEnabled) return;
    this.footerModelShort = modelShortOf(spec);
    this.touchFixed();
  }

  /**
   * 教学提示门控对账（V-3 注⑦② + 07 §4.1 教学位扩双态注 2026-10-05 + B4
   * leader 待续态同批扩四态）：期望态翻转才重建（缓存短路——编辑器每键
   * 消费后/agent 起停锚高频对账零重画）。四态收敛：非空稿或应答窗
   * （inputAsk）恒 off——应答窗 Enter 是收窗非提交，两态文案皆示假键位
   * （overlay 在场性不入判——浮层收屏后随下一键对账）；待续态（B4——
   * ctrl+x 窗内）leader 优先于忙闲（窗内恰是分支菜单呈现窗——arm 后转忙
   * 仍示分支）；余按忙闲分态：闲态 `? 快捷键`（`?` 键教学投影）、忙态
   * 「输入仍可用」（忙态恰是空稿可输入的教学窗——Enter 追加/Tab 排队
   * 排队键位实况）。
   */
  private syncFooterHint(): void {
    // R158：稿件非空即收速查（速查门含空稿——应答 / 弹回 / 粘贴等一切换稿路同拍收起；先于
    // footerEnabled 闸——收速查是布局面不只教学位）
    if (this.shortcutsOpen && !this.editor.model.isEmpty()) {
      this.shortcutsOpen = false;
      this.shortcutsOverlay = null;
      this.touchFixed();
    }
    if (!this.footerEnabled) return;
    let next: 'off' | 'idle' | 'busy' | 'leader' | 'backtrack' | 'ask' | 'transcript' | 'shortcuts';
    // R91 ②：关闭期教学提示强制清空（hint = ''）
    if (this.shuttingDown) next = 'off';
    // R158：速查在场期教学槽承载关闭提示（对偶 codex close_hint 钉 footer 末行——先于忙闲
    // 与待续态：速查场内任何键先收速查，各态不并存）
    else if (this.shortcutsOpen) next = 'shortcuts';
    // R62：同步单问应答窗（inputAsk）在场期恒示 `<enter> 提交 · <esc> 取消`（敲字中亦保持）；
    // R159 ③：leader 上下文门去空稿闸与忙态闸——非空稿/忙态待续期仍示 leader 提示
    //（Wave 8 R09 ①：只有 leader 前缀武装示菜单——普通和弦待续不占教学位）
    else if (this.inputAsk !== null) next = 'ask';
    else if (this.leaderPending()) next = 'leader';
    //（构造期 syncFooterHint 先于驱动装配——`this.driver` 尚未就位，`?.` 短路归零变化）
    else if (this.driver?.transcriptInteraction?.footerText !== undefined) {
      // B6 协调者补充项 (k)：owned 离底浏览态——footer 行 2 教学位承载「回最新」提示
      //（含回底键 enter / esc；全量可见的离底态驱动不给 footerText——补充项 (l)，无提示）；
      // 底随态 `transcriptInteraction` 恒 null 零变化。优先于忙闲分态（上滚后即示指引）
      next = 'transcript';
      this.transcriptFooterText = this.driver.transcriptInteraction!.footerText!;
    } else if (!this.editor.model.isEmpty()) next = 'off';
    else if (this.progressBusy) next = 'busy';
    else if (this.backtrackPrimed)
      next = 'backtrack'; // R10 esc esc prime 态教学位
    else next = 'idle';
    if (next === this.footerHint) return;
    this.footerHint = next;
    this.rebuildFooter();
  }

  /**
   * shell 直达态门控对账（47 轮件 B——07 §4.1 shell 直达条款呈现面）：
   * 期望态翻转才 rebuildFooter（同 syncFooterHint 谱——编辑器每键零重画；
   * 态消费位 rebuildFooter 覆写读 shellModeOn）。判据派生态非存储态：
   * 打 `!` 即进、删 `!` 即退（稿件文本判据无模式机）；应答窗/回搜态排除
   *（应答非编辑、预览稿不闪词）。单锚 = handleEditorChange（syncFooterHint
   * 邻位）——setText 全调用位经 editor-model 尾部无条件 notify() 收敛进
   * onChange 对账路，稿件位翻转全覆盖（设计档单锚定谳）。
   *
   * 判据 = **裸 startsWith('!')**（07 §4.1 L362 R18 翻档——2026-12-02 TUI 对标
   * Codex 批）：行首直接 `!` 才进态，前导空白后的 `!` 不进（用户显式逃逸路——
   * 该稿提交按普通文本送模型，见 handleSubmit 的 literalBang 旗消费位）；原
   * trimStart 判据下前导空格稿仍进态直达 shell、`!` 起头文本无路送模型。
   * 对标来源 codex chat_composer.rs:28-29（shell 模式只在输入插入前导 `!` 时起、
   * 字面前导 bang 作普通消息）、:3680-3697（空稿键入 `!` 进 bash 模式）。
   */
  /**
   * shell 直达态门控对账（R64 输入层状态机——07 §4.1 L362 翻档注）：
   * 判据取编辑器 `isBashMode()`（输入层 `!` 吸收状态机，替代旧派生态 `startsWith('!')`）；
   * 暂存图混合稿（`[图片 #1]\n!cmd`）同读未折叠净稿 `netDraftText().startsWith('!')`
   * 保 footer / Tab / Enter 三位同源；应答窗 / 回搜态排除（应答非编辑、预览稿不闪词）；
   * 翻转才 rebuildFooter。提示符 `!` 经 `editor.setShellMode(next)` 同源同步。
   */
  private syncShellMode(): void {
    const next =
      this.inputAsk === null &&
      !this.editor.isSearchingHistory() &&
      (this.editor.isBashMode() ||
        (!this.editor.model.isEmpty() && this.stagedImages.length > 0 && this.netDraftText().startsWith('!')));
    this.editor.setShellMode(next);
    if (!this.footerEnabled) return;
    if (next === this.shellModeOn) return;
    this.shellModeOn = next;
    this.rebuildFooter();
  }

  /**
   * 空态引导门控对账（07 §4.1 空转写态注 2026-10-05）：零块（快照空且无
   * 裁块前史——trimmed 计数非零即曾有块，非「空会话」语义）× 空稿 × 闲态
   * × 非等回声窗 × 无瞬时行落地 → 主屏转录区空态引导；任一破即收。翻转才
   * 推屏（缓存短路）：状态置 MainScreen.setEmptyGuide（纯状态零写出）+
   * present 入队（E' 段编舞收敛——首块到达 D 段并账 EL 清零滞退场）。锚位 =
   * 构造期/ start 首画 / onEnvelope（块集与忙闲翻转源之后）/ onRepaint 与
   * handleResize（权威清点——瞬时行清点量重置第四门后、全量重画前）/
   * handleEditorChange（稿件翻转）/ ctrl+c 清稿与 /skills 回填两 setText
   * 旁路位。瞬时行落地路的收引导不走本对账（retireEmptyGuideAtLanding
   * ——appendTransient 自身以旧 guideRows 并账清尾，零额外帧）。
   */
  private syncEmptyGuide(): void {
    // R-7 零块判据收窄：头卡不计对话块——头卡在场零对话仍示引导（与空态引导
    // 并存条款）；trimmed 计数维持块位账（头卡在场零对话恒无裁块——判据不交叉）
    const on =
      this.editor.model.isEmpty() &&
      dialogueBlockCount(this.transcript.snapshot) === 0 &&
      this.transcript.trimmedBlockCount === 0 &&
      !this.awaitingEcho &&
      !this.progressBusy &&
      !this.transientLanded;
    if (on === this.emptyGuideOn) return;
    this.emptyGuideOn = on;
    this.driver.setEmptyGuide(on ? EMPTY_GUIDE_LINES : null);
    this.enqueuePresent();
    this.requestRender();
  }

  /**
   * 瞬时行落地即收空态引导（第四门置位 + 无帧翻转——flush 直写位与
   * appendTransientCapped 收口路的前置调用）：先置 MainScreen 状态 null 再
   * 进 appendTransient——其余行清除上界仍以旧 guideRows 并账（引导尾行随
   * 瞬时行 EL 清），随后走「无引导」支清账；不 enqueue present（清尾由
   * appendTransient 本帧完成，追加帧只产空转重画噪声）。
   */
  private retireEmptyGuideAtLanding(): void {
    this.transientLanded = true;
    if (!this.emptyGuideOn) return;
    this.emptyGuideOn = false;
    this.driver.setEmptyGuide(null);
  }

  /**
   * 等回声复位（对话块非零 = 用户块回声已落——onEnvelope/onRepaint 两锚共用；
   * R-7 头卡不计对话块：头卡在场不得误判「块已落」即刻复位——等回声抑制位
   * 须待真用户块回声落地才收）
   */
  private settleAwaitingEcho(): void {
    if (this.awaitingEcho && dialogueBlockCount(this.transcript.snapshot) > 0) this.awaitingEcho = false;
  }

  /**
   * 后台任务面板刷新（界面美化役批6——job_settled 推送锚）：settle 瞬间
   * 即时收敛 running 快照（否则闲态零帧源面板滞留至下一次交互）。公开面
   * 留装配侧订阅位（dispatch.on('job_settled')）；jobs 注入缺席 = no-op。
   */
  refreshJobs(): void {
    if (this.jobsSource === undefined) return;
    this.jobPanel.update(this.jobsSource.running());
    this.touchFixed();
  }

  /**
   * 清后台任务段光标（escape 让路族——界面美化役批6）：在场才触重画并返
   * true（路由层分诊消费）；不在场/段缺席返 false 零扰动（分诊续走）。
   */
  private clearJobsCursor(): boolean {
    if (this.jobsSource === undefined) return false;
    const cleared = this.jobPanel.clearCursor();
    if (cleared) this.touchFixed();
    return cleared;
  }

  /** 活体信封呈现：渲染归约 + 轨道 B 节拍分诊 + 聚焦态状态面消费（非聚焦摘要行瀑布已退役——07 §4.1 V-0 注①） */
  onEnvelope(env: SessionEnvelope, focused: boolean): void {
    if (focused) {
      const event = env.event;
      // 前置强排空（07 §4.1 L220 ④ & 义务 #7）：新阶段事件、agent_end(aborted | failed)、
      // 非助手 message_end（user / toolResult）与重试事件到达前，无论正常流式期还是短收尾挂起态，
      // 一律先同步全排并完成挂起定稿换装，严格守住块序与事件因果序。
      const isNonAssistantEnd =
        event.type === 'message_end' && (!isStandardMessage(event.message) || event.message.role !== 'assistant');
      const needsPreFlush =
        event.type === 'agent_start' ||
        event.type === 'message_start' ||
        event.type === 'tool_execution_start' ||
        event.type === 'retry_wait_start' ||
        event.type === 'retry_wait_end' ||
        (event.type === 'agent_end' && event.status !== 'completed') ||
        isNonAssistantEnd;
      if (needsPreFlush) this.flushPacerAndCompletePending();

      if (event.type === 'message_start' && event.role === 'assistant') {
        this.pacer.reset();
        this.slotStreamTailHiddenLocked = false;
      }

      // 分支一：聚焦 assistant message_update —— 走 StreamPacer 轨道 B（供数层零降频，呈现面按拍放行）
      if (event.type === 'message_update' && event.role === 'assistant') {
        if (this.pendingMessageEnd !== null || this.pendingAgentEndCompleted !== null) {
          this.flushPacerAndCompletePending();
        }
        const now = this.now();
        if (!this.contextStreamLive) {
          this.contextStreamLive = true;
          if (this.turnStreamStartedAt === null) this.turnStreamStartedAt = now;
        }
        this.turnEstimator.onUpdate(event.partial);
        const isR134Adopt = !this.transcript.isSlotOpen;
        const expanded = this.effectiveThinkingExpanded();
        const snap = isR134Adopt
          ? this.pacer.ingestWhole(event.partial, expanded, now)
          : this.pacer.ingest(event.partial, expanded, now);
        if (isR134Adopt || snap.releasedChanged) {
          this.syncReleasedStream(snap, now);
        } else {
          // 轨道 B 入队未放行帧：活头仍自已放行末思考块镜像实时提取（不经轨道 B FIFO），
          // 计数显示缓存照常按驻留窗采样最新估值
          if (
            snap.tailKind === 'thinking' &&
            snap.lastThinkingBlockIndex !== null &&
            !this.slotStreamTailHiddenLocked &&
            !this.compactionHoldsTaskLine &&
            this.taskLine.taskState === 'thinking'
          ) {
            const mirror = this.pacer.mirroredThinkingOf(snap.lastThinkingBlockIndex);
            const header = mirror !== null ? extractThinkingHead(mirror) : null;
            if (header !== null) {
              const emitted = this.headSampler.offer(header, now);
              if (emitted !== null) this.applyThinkingHead(emitted.value);
            }
          }
          this.offerCountDisplay(now, this.taskLine.isStreamTailHidden, null);
        }
        this.settleAwaitingEcho();
        this.trackProgress(env);
        this.trackDesktopNotice(env);
        this.syncEmptyGuide();
        return;
      }

      // 分支二：聚焦 assistant message_end —— 用量与统计账立即落账；队列非空则挂起定稿进入 ≤ 200 ms 短收尾
      if (event.type === 'message_end' && isStandardMessage(event.message) && event.message.role === 'assistant') {
        // 防挂起短收尾被直达的下一条 assistant message_end 覆写或乱序定稿（与 message_update 对称）
        if (this.pendingMessageEnd !== null || this.pendingAgentEndCompleted !== null) {
          this.flushPacerAndCompletePending();
        }
        const now = this.now();
        this.pendingUsage = event.message.usage;
        this.turnEstimator.onSettled(event.message.usage);
        this.contextStreamLive = false;
        this.invalidateCountDisplay();
        this.headSampler.reset();
        this.labelSampler.reset();
        this.runModelCallCount += 1;
        if (this.modelCallStartedAt !== null) {
          this.runModelDurationMs += Math.max(0, now - this.modelCallStartedAt);
          this.modelCallStartedAt = null;
        }
        const hasToolCall = event.message.content.some((block) => block.type === 'toolCall');
        this.trackProgress(env);
        this.trackDesktopNotice(env);

        // 纯非流式直达 message_end（无流式槽且无在途队列）：直接同步落定稿，不虚造思考钟戳
        if (!this.transcript.isSlotOpen && !this.pacer.hasPendingWork) {
          this.completeMessageEndNow(env, hasToolCall);
          return;
        }
        const tailRes = this.pacer.beginTailDrain(event.message, this.effectiveThinkingExpanded(), now);
        if (tailRes.drained) {
          if (this.transcript.isSlotOpen && tailRes.snapshot.releasedChanged) {
            this.transcript.applyPacedStreamingUpdate({
              text: tailRes.snapshot.text,
              thinking: tailRes.snapshot.thinking,
              thinkingSettled: tailRes.snapshot.thinkingSettled,
              thinkingStartAt: tailRes.snapshot.thinkingStartAt,
              thinkingSettledAt: tailRes.snapshot.thinkingSettledAt,
            });
          }
          this.completeMessageEndNow(env, hasToolCall);
        } else {
          this.pendingMessageEnd = { env, hasToolCall };
          if (tailRes.snapshot.releasedChanged) {
            this.syncReleasedStream(tailRes.snapshot, now, { skipCountOffer: true });
          }
          this.touchFixed(); // 刚落账的真值计数读数立即上屏（任务行维持流式态不提前 endStream）
          this.syncEmptyGuide();
        }
        return;
      }

      // 分支三：聚焦 agent_end(completed) —— 短收尾窗内静默先行落账、可见终态统一挂起至终拍同帧落位
      if (event.type === 'agent_end' && event.status === 'completed') {
        this.trackProgress(env);
        this.trackDesktopNotice(env);
        this.applyAgentEndCompletedAccounting();
        if (this.pendingMessageEnd !== null) {
          this.pendingAgentEndCompleted = { env, event };
          return;
        }
        if (this.pacer.hasPendingWork) this.flushPacerAndCompletePending();
        this.completeAgentEndCompletedNow(env, event);
        return;
      }
    }

    this.transcript.applyEvent(env, focused);
    // R107（07 篇 L196 R31 批注尾）：后到引用定义的定稿权威重建
    let repainted = false;
    if (this.transcript.consumeAuthoritativeRepaintRequest() && !this.suspendedMain) {
      this.authoritativeRepaint();
      repainted = true;
    }
    this.settleAwaitingEcho(); // 等回声复位（用户块回声落地——空态引导闪现防线解锁）
    // Phase 0 P0-C：R107 权威重建已将最新投影与终态块全量落盘，同轮跳过冗余 enqueuePresent()
    if (!repainted) {
      this.enqueuePresent();
      this.requestRender();
    }
    this.trackProgress(env); // 件 7：按会话净计数（终端级注意力——任一会话在飞即忙）
    this.trackDesktopNotice(env); // 件 7 第三写点：桌面通知触发路由（notify-osc9——不问聚焦位，后台终态可达）
    // 态⑤ 进度帧记录机：写入在聚焦过滤之前（非聚焦会话照常建档流转；任务行写入由 focused 参数门控）
    if (env.event.type === 'compaction_progress') this.applyCompactionProgress(env.sessionId, env.event, focused);
    if (focused) {
      this.applyFocusedEvent(env.event);
      // ④ 离场拍：agent_start 的态① 写入被守恒闸拦下（记录在场），此位重入态⑤ 盖掉④
      if (env.event.type === 'agent_start') this.reconcileCompaction(true);
    }
    this.syncEmptyGuide(); // 空态引导对账（块集/忙闲两翻转源之后——本帧驱动收敛）
  }

  /** 重画呈现：投影重建行集 + 清屏全量重写（widget 槽值不支撑——忽略） */
  onRepaint(sessionId: string, projection: readonly AgentMessage[], _widget: { node: unknown } | null): void {
    // 投影是新真相：直接复位节拍件、短收尾挂起态、R80 槽内单调锁与跨包流式尾类 / 思考块身份账（不跨焦点/重画残留）
    this.pacer.reset();
    this.pendingMessageEnd = null;
    this.pendingAgentEndCompleted = null;
    this.slotStreamTailHiddenLocked = false;
    this.lastTailKind = null;
    this.thinkingHeaderBlockIndex = null;
    // repaint 是焦点切换的权威信号（focus() 未注册视同注册——首次注册同路）：
    // 交互会话位跟随（提交/打断柄机器位锚新焦——/sessions 选定切焦路）。
    // 切焦判定须在位覆盖**前**比对（等回声分治支消费）
    const focusSwitched = sessionId !== this.sessionId;
    const previousSessionId = this.sessionId; // R35：旧焦 id 先取（位覆盖前——存账键）
    this.sessionId = sessionId;
    // 切焦草稿分账（R35——07 §4.1 L253 批注）：先存旧焦稿再还原新焦稿。本位在
    // 投影重建之前——换稿帧经 handleEditorChange 对账链时陈账让位（守卫位），
    // 空态引导对账由本方法尾部 syncEmptyGuide 收敛；整段重建前态更新在 suppressRender 下
    // 执行（2026-12-13 冷读第 3 轮清偿），防止同步直出档（scheduleFn === null）中 closePicker /
    // refreshFooter / syncEmptyGuide 抢先触发中途 flush 或在 2J+3J 前写出旧会话回填字节
    let rescued: readonly string[] = [];
    const wasSuppressPre = this.suppressRender;
    this.suppressRender = true;
    try {
      if (focusSwitched) {
        this.disarmBacktrack(); // R10：切焦解除 prime（新焦新观察窗）
        this.disarmLeaderWindow(); // D6 连带：切焦收 leader 待续位——持久待续下不收即无界残留（新焦按分支字母会被旧焦的待续位吞键派发）
        this.closeShortcuts(); // R158：切焦收速查（行集属旧焦的忙态与键位语境）
        // 贴底设置面板随切焦收层（2026-12-13 冷读第 1 轮清偿——两模式同路）：面板呈现的是
        // 旧焦的 (current) 标注与审批策略快照，而宿主选定回调读 `focusedId`（已是新焦）
        // ——不收即按过期快照误改新焦会话（含只读受控子代理会话的设置禁用约束）。
        // 终端滚动转录模式自本批起打开面板不再挂起主屏，切焦路径对该模式同样可达
        this.closePicker();
        this.swapFocusDraft(previousSessionId, sessionId);
        // 态⑤ 记录按会话分账（compactionRecords）——切焦不清账；新焦记录存在时
        // 由下方「按聚焦会话记录重建态⑤」入态（07 篇 L271 2026-12-09 批注 ③）
        // R146：进入受限只读子代理会话清延后队列（从未在屏零撤销行）
        if (this.focusedSessionParentOwned()) this.clearDelayedApprovals();
      }
      this.refreshTodo(); // 件 4：todo 源锚新焦（refreshTodo 三时点之外的本位）
      // 模型半场照常（repaint 是新真相——挂起期也不丢投影：复起全帧重画携带）；
      // 审批决策行随投影重建（挖掘 31 轮 [1]——数据源装配注入闭包，缺席零变化）；
      // todo 快照块随投影重建（挖掘 35 轮 B8——同数据源两路共用，缺席零变化）
      this.transcript.loadProjection(
        projection,
        this.approvalDecisionsSource?.(sessionId),
        this.todoSnapshotsSource?.(sessionId),
        this.modelChangesSource?.(sessionId), // 模型切线块随投影重建（52 轮件 B——缺席零变化）
        this.noticesSource?.(sessionId), // 宿主通知块随投影重建（53 轮件 C——缺席零变化）
        this.reviewsSource?.(sessionId), // 评审卡随投影重建（35 池件 9——缺席零变化）
      );
      // 等回声复位分治（切焦 vs 同焦 refresh——2026-10-06 切焦清账修）：切焦即
      // 新观察窗——旧焦提交流的抑制位无条件清账（新焦零块空会话时条件 settle
      // 恒不触发，引导被旧焦瞬态抑制到「编辑器再键入」才解锁）；同焦 refresh
      // seam 重画维持条件 settle（submissions 的 user 块 write-behind 窗内投影
      // 回写未含在途稿件——无条件清会在重画帧闪引导一帧）
      if (focusSwitched) this.awaitingEcho = false;
      else this.settleAwaitingEcho();
      this.resetUsage(); // 件 6：清行并归零（切焦清账重计——尾注射界）
      // 全域清扫 G2：repaint 清账面连清转轮与工具名——旧焦 run 的 agent_end 以
      // 非聚焦态到达不触 applyFocusedEvent 的停帧（修前转轮/旧工具名跨会话永久
      // 残留）；新焦在飞（trackProgress 按会话净计数——聚焦位不参账）重建忙态
      // （界面美化役批 4：忙态呈现归任务行——中途附着 elapsed 无起点诚实缺席）
      this.taskLine.goIdle();
      this.headSampler.reset(); // 重画清账——活头采样位随任务行归闲复位（切焦不承接他会话暂存）
      this.labelSampler.reset(); // 折叠标签采样位同清（投影重建无在飞槽——R134 首条 update 重新领沿）
      if ((this.inFlightBySession.get(sessionId) ?? 0) > 0) {
        this.taskLine.enterWorking();
      } else {
        // run 未终态而代理轮不在飞（retryWaitBySession 在账）：退避窗开着的会话复原
        // 态③（转轮与倒计时随行——nextAt 绝对时刻律下余时本地钟现算）；failed 待
        // 收口 / 续入待起跑占位复原态①。Wave 1a 冷读闸清偿：只读在飞计数会把这类
        // 会话重建成闲态——退避窗随切焦丢失、任务门同根敞开（门另读本账兜底）
        const retryWait = this.retryWaitBySession.get(sessionId);
        if (retryWait !== undefined) {
          if (retryWait === null) this.taskLine.enterWorking();
          else this.taskLine.enterRetry(retryWait.attempt, retryWait.maxAttempts, retryWait.nextAt);
        }
      }
      // 态⑤ 按聚焦会话记录重建（批注 ③ 复原律——切焦与同焦重画同路）：既有清账
      // 面照旧（含清④——④ 不在重建路，记录的④快照随记录留存、收态复原）；记录
      // 在场 = 任务行最后写呈⑤（active 已达比率与连续计时 / closing 读数定格 /
      // easing 读数定格、目标 1、自 doneArrivedAt 续算缓动——手动路命令尾重画后
      // 条形照常缓动收尾）；无记录 = 不入态。秒针拍先停后随入态重摆（动效关）。
      this.stopCompactionSecondsTick();
      const compactionRecord = this.compactionRecords.get(sessionId);
      if (compactionRecord !== undefined) this.enterCompactionPresentation(compactionRecord);
      this.toolPanel.clear(); // 件 5：瞬时面不跨 repaint 保存
      // 切焦低频锚族（注⑪②③）：⎇ 槽 git 重读（cwd 漂移——git IO 三锚之一：
      // 构造期/本位 onRepaint/会话复起 resumeMain）
      // + 上下文清位（首轮前整段缺席律 per focus——新焦首轮 context_usage 落
      // 账前不虚承旧焦窗口占用；resetUsage 不清此对——上下文是会话级量，跨
      // run 边界幸存供下一 run 平滑基线）。批 D·② 收窄：同焦重画只清 used
      // （压缩后读数刷新经 channels.refresh 同焦路必经）、切焦才双清（max 是
      // 会话级量，同焦重画无「虚承旧焦窗口」问题——手动 /compact 收尾同焦清
      // max 会使 D·③ 分形不可达）
      this.refreshFooterGit();
      this.contextUsedTokens = null;
      if (focusSwitched) this.contextMaxTokens = null;
      this.invalidateCountDisplay(); // 上下文清位后显示缓存连清（resetUsage 之后再到本位——读位现算）
      this.refreshFooter(); // footer 低频缓存随切焦重拉（tiers fold/cwd 现值）
      this.osc.setTitle(`${this.titleBaseline} · ${shortIdOf(sessionId)}`); // 件 7：title 点缀会话短 id（终端级外显——挂起期照常，批 10f-4 裁）
      // 权威全量重建——排队旧帧作废（repaint 是新真相，合并无意义）；清点前先
      // 抢救合并窗内未落帧瞬时行（第五役 S1-a——suspendMain 挂起转账律的对称
      // 面：裸清会永失竞窗内 notify 行，不入 scrollback 不复显）
      rescued = this.collectAllTransients();
      // 空态引导第四门随权威清点重置（07 §4.1 空转写态注）：rescued 全量即将
      // 重放落地——清点空 = 重建后转录区纯净（引导按门复现）；对账随后、
      // repaint 全量重画前（present 编舞按态落画/清账；挂起闸支翻转的
      // present op 入队即弃——suspendMain/resumeMain/复起 handleResize 前恒清队）
      this.transientLanded = rescued.length > 0;
      this.syncEmptyGuide();
    } finally {
      this.suppressRender = wasSuppressPre;
    }
    this.pendingOps = [];
    this.needFixed = false;
    this.pendingPanelPresent = false;
    if (this.suspendedMain) {
      // 挂起闸：屏上零写出（复起全帧重画携带新投影）——抢救行转账复起补吐
      //（防御位：挂起期瞬时行恒直入 suspendedTransients，队列理论空）
      this.suspendedTransients.push(...rescued);
      return;
    }
    // B6：owned 每会话一份 TranscriptView——切焦先取用该会话视图（阅读位与缓存按会话分账；
    // inline 无此成员——`?.` 短路零行为变化）；多步编舞合入单帧原子写出
    this.runInFrame(() => {
      this.driver.selectSession?.(sessionId);
      // R146：投影重画 / 切焦可能脱流（isStreamingActive() 翻 false），先在 suppressRender 下
      // 唤醒待释延后审批，再零写出预置 inline 固定区几何（2026-12-13 冷读第 2/3 轮清偿）：
      // 先按收层后 / 切焦后终态几何落定固定区几何账（不经回填、紧随权威重建直接按新几何重写），
      // 既避免重建落在旧面板几何上留空洞，也省去同帧被 `2J+3J` 立即擦除的旧会话回填字节
      const wasSuppress = this.suppressRender;
      this.suppressRender = true;
      try {
        this.maybePromoteDelayedApprovals();
      } finally {
        this.suppressRender = wasSuppress;
        this.needFixed = false;
      }
      this.convergeInlineGeometryForRebuild();
      this.driver.repaint(this.rowsSource());
      this.replayTransients(rescued); // 重建后按到达序补吐（槽让位/现宽收口编舞单源）
      // 非聚焦会话完成行待吐账：救助重放之后按到达序各吐一次、吐即清（批注 ③⑦）
      this.replayPendingCompactionLines(sessionId);
      this.renderFixed();
    });
  }

  /**
   * 有效思考展开态唯一真源（07 §4.1 L220 ②）：
   * 会话级展开位与 owned `detailed` 呈现的布尔并集（屏幕实际是否以展开体渲染思考块）。
   */
  private effectiveThinkingExpanded(): boolean {
    return this.transcript.isThinkingExpanded || this.isDetailedPresentation();
  }

  /**
   * 折叠思考标签取样（轨道 A——L220 ①；义务 #1 / #2 / #3 / #12）：
   * 仅当已进入已放行面的思考发生变动或 slotSettleFlipped 翻真时调用——未轮到显现的
   * 后继折叠思考块绝不喂入 labelSampler。settled 翻真帧与起手缺席形转首条非空预览
   * 先复位采样位令最新值当帧领沿。
   */
  private sampleThinkingLabelFromSlot(now: number): void {
    const columns = this.driver.geometry.columns;
    const candidate = this.transcript.slotThinkingPreviewCandidate(columns);
    if (candidate === undefined) return;
    if (
      this.transcript.slotSettleFlipped ||
      (candidate !== '' && this.transcript.slotThinkingPreviewText(columns) === '')
    ) {
      this.labelSampler.reset();
    }
    const emitted = this.labelSampler.offer({ text: candidate, columns }, now);
    if (emitted !== null) this.transcript.setSlotThinkingPreview(emitted.value.text, emitted.value.columns);
  }

  /**
   * 计数显示缓存采样单源（轨道 A——L220 ①）：
   * 本轮读数由缺席转在场先复位采样位令首枚非空读数领沿；产出变更触固定区帧；
   * R80 隐藏期速度槽到期维持事件驱动触帧节律。
   */
  private offerCountDisplay(now: number, hideForStreamTail: boolean, countBeforePhase: CountDisplayText | null): void {
    const countsNow = { turn: this.turnTokensTextNow(), context: this.contextSlotTextNow() };
    if (this.countDisplay !== null && this.countDisplay.turn === '' && countsNow.turn !== '') {
      this.countSampler.reset();
    }
    const countDue = this.countSampler.offer(countsNow, now);
    if (countDue !== null) {
      const changed =
        this.applyCountDisplay(countDue.value) &&
        (countBeforePhase === null ||
          countBeforePhase.turn !== countDue.value.turn ||
          countBeforePhase.context !== countDue.value.context);
      if (changed) this.touchFixed();
    } else if (hideForStreamTail && this.speedDisplayDue()) {
      this.touchFixed();
    }
  }

  /**
   * 轨道 B 已放行面同步到 LiveTranscript、折叠标签采样与任务行相位 / R80 槽内单调锁（L220 ①②⑦ & L272 ②）：
   * 写口均带态⑤ 守恒闸（!holdsTaskLine）；tick() 放行正文且相位未切换时跳过计数 offer 守住 P0-3 零固定区触帧契约。
   */
  private syncReleasedStream(
    snap: PacerSnapshot,
    now: number,
    opts?: { readonly skipCountOffer?: boolean; readonly fromTick?: boolean; readonly skipRender?: boolean },
  ): void {
    this.transcript.applyPacedStreamingUpdate({
      text: snap.text,
      thinking: snap.thinking,
      thinkingSettled: snap.thinkingSettled,
      thinkingStartAt: snap.thinkingStartAt,
      thinkingSettledAt: snap.thinkingSettledAt,
    });
    if (snap.enteredThinkingChanged || this.transcript.slotSettleFlipped) {
      this.sampleThinkingLabelFromSlot(now);
    }
    if (!opts?.skipRender) {
      this.enqueuePresent();
      this.requestRender();
    }

    const hasTextTail = this.transcript.streamingTextLineCount(this.io.size().columns) > 0;
    const prevTail = this.lastTailKind;
    const tail = snap.tailKind;
    this.lastTailKind = tail;

    // R80 槽内单调锁（压缩守恒闸在场期亦照常更新内部位与 lastTailKind——L272 ②）
    if (hasTextTail && tail !== 'thinking') {
      this.slotStreamTailHiddenLocked = true;
    }
    const hideForStreamTail = hasTextTail && (this.slotStreamTailHiddenLocked || tail !== 'thinking');

    const phaseSwitched = prevTail !== null && tail !== null && tail !== prevTail;
    const countBeforePhase = phaseSwitched ? this.countDisplay : null;
    if (phaseSwitched) this.invalidateCountDisplay();

    const holdsTaskLine = this.compactionHoldsTaskLine;
    // 短收尾期或并发压缩已把任务行置闲（idle）后，tick 排空不再将已离场的任务行重新拉回忙态
    const taskState = this.taskLine.taskState;
    const suppressTaskLineWake = opts?.fromTick === true && taskState === 'idle';
    if (tail === 'thinking') {
      if (!holdsTaskLine && !suppressTaskLineWake && taskState !== 'thinking') {
        // 交错重入思考且 R80 单调锁已生效时原子承接隐藏位，同步直出模式亦零 0↔1 中间帧翻转；
        // enterThinking 会清零组件 thinkingHeader，对称复位 headSampler 防在屏缓存失步卡死兜底词
        this.taskLine.enterThinking(hideForStreamTail);
        this.headSampler.reset();
      }
      const blockIndex = snap.lastThinkingBlockIndex;
      if (blockIndex !== this.thinkingHeaderBlockIndex) {
        this.thinkingHeaderBlockIndex = blockIndex;
        if (!holdsTaskLine && !suppressTaskLineWake && !hideForStreamTail) this.taskLine.setThinkingHeader(null);
        this.headSampler.reset();
      }
      if (!holdsTaskLine && !suppressTaskLineWake && !hideForStreamTail && blockIndex !== null) {
        const mirror = this.pacer.mirroredThinkingOf(blockIndex);
        const header = mirror !== null ? extractThinkingHead(mirror) : null;
        if (header !== null) {
          const emitted = this.headSampler.offer(header, now);
          if (emitted !== null) this.applyThinkingHead(emitted.value);
        }
      }
    } else if (tail === 'text') {
      this.headSampler.reset();
      if (!holdsTaskLine && !suppressTaskLineWake && taskState !== 'generating') {
        this.taskLine.enterGenerating(hideForStreamTail);
      }
    } else if (prevTail === 'thinking') {
      this.headSampler.reset();
    }
    if (!holdsTaskLine && !suppressTaskLineWake && this.taskLine.isStreamTailHidden !== hideForStreamTail) {
      this.taskLine.setStreamTailHidden(hideForStreamTail);
    }

    if (!opts?.skipCountOffer && (!opts?.fromTick || phaseSwitched)) {
      this.offerCountDisplay(now, hideForStreamTail, countBeforePhase);
    }
  }

  /** 同步完成 assistant message_end 摘槽定稿换装（含 R107 权威重建、endStream 与延后审批释放） */
  private completeMessageEndNow(env: SessionEnvelope, hasToolCall: boolean): void {
    this.transcript.applyEvent(env, true);
    let repainted = false;
    if (this.transcript.consumeAuthoritativeRepaintRequest() && !this.suspendedMain) {
      this.authoritativeRepaint();
      repainted = true;
    }
    this.settleAwaitingEcho();
    if (!repainted) {
      this.enqueuePresent();
      this.requestRender();
    }
    this.slotStreamTailHiddenLocked = false;
    this.pacer.reset();
    // 短收尾期间 syncReleasedStream 可能重起活头 / 折叠标签采样窗：摘槽终拍对称复位，杜绝终拍后幽灵冲出
    this.headSampler.reset();
    this.labelSampler.reset();
    const liveGroups = this.readQueueGroups();
    const hasQueued =
      liveGroups !== null
        ? liveGroups.steer.length > 0 || liveGroups.queued.length > 0
        : (this.readLegacyQueuePreviews()?.length ?? 0) > 0;
    if (!this.compactionHoldsTaskLine) this.taskLine.endStream(hasToolCall || hasQueued);
    this.maybePromoteDelayedApprovals();
    this.syncEmptyGuide();
  }

  /** agent_end(completed) 静默先行突变与内部记账（L220 ④：短收尾窗内立即落账、不自行触帧、保留 runSeedAt） */
  private applyAgentEndCompletedAccounting(): void {
    this.resubmitHintActive = false;
    this.markRunEnded();
    this.toolPanel.clear();
    this.refreshTodo();
    this.speedSuppressed = false;
    this.headSampler.reset();
    this.labelSampler.reset();
    this.invalidateCountDisplay();
    this.speedDisplayCache = null;
  }

  /** agent_end(completed) 全部终态可见呈现与 runSeedAt 清账（L220 ④：与短收尾终拍同帧落位） */
  private completeAgentEndCompletedNow(env: SessionEnvelope, event: Extract<AgentEvent, { type: 'agent_end' }>): void {
    this.transcript.applyEvent(env, true);
    this.enqueuePresent();
    this.requestRender();
    this.slotStreamTailHiddenLocked = false;
    if (!this.compactionHoldsTaskLine) this.taskLine.goIdle();
    this.statusLine.setStatus(`✓ 用量 ${formatTokensCompact(this.usageTotal.totalTokens)}`);
    this.appendClosingLine('completed', event.durationMs);
    const finishGapLine = formatFinishGateGapSummary(event.finishGate);
    if (finishGapLine !== null) {
      const attentionSgr = buildSgr(statusStyle('attention', this.theme));
      const wrapped = wrapText(finishGapLine, Math.max(20, this.io.size().columns));
      this.appendTransientLines(
        wrapped.map((line) => `${attentionSgr}${line}${SGR_RESET}`),
        { persist: true },
      );
    }
    this.runSeedAt = null;
    this.refreshFooter();
    this.maybePromoteDelayedApprovals();
    this.touchFixed();
    this.syncEmptyGuide();
  }

  /** 统一收口所有已挂起的终态定稿与 agent_end(completed)（栈上取出防 R107 重入竞态） */
  private completeAllPendingEndings(): void {
    const pendingEnd = this.pendingMessageEnd;
    const pendingAgentEnd = this.pendingAgentEndCompleted;
    this.pendingMessageEnd = null;
    this.pendingAgentEndCompleted = null;
    if (pendingEnd !== null) {
      this.completeMessageEndNow(pendingEnd.env, pendingEnd.hasToolCall);
    }
    if (pendingAgentEnd !== null) {
      this.completeAgentEndCompletedNow(pendingAgentEnd.env, pendingAgentEnd.event);
    }
  }

  /**
   * 通用即刻排空（07 §4.1 L220 ④）：
   * 无论正常流式期还是短收尾挂起态，全量排空轨道 B 队列并同步完成所有挂起定稿换装与终态落位。
   */
  private flushPacerAndCompletePending(): void {
    if (!this.pacer.hasPendingWork && this.pendingMessageEnd === null && this.pendingAgentEndCompleted === null) {
      return;
    }
    const now = this.now();
    const pendingEnd = this.pendingMessageEnd;
    const pendingAgentEnd = this.pendingAgentEndCompleted;
    this.pendingMessageEnd = null;
    this.pendingAgentEndCompleted = null;
    if (this.pacer.hasPendingWork) {
      const snap = this.pacer.flushAll(this.effectiveThinkingExpanded());
      if (snap.releasedChanged) {
        this.syncReleasedStream(snap, now, { skipCountOffer: pendingEnd !== null });
      }
    }
    if (pendingEnd !== null) {
      this.completeMessageEndNow(pendingEnd.env, pendingEnd.hasToolCall);
    }
    if (pendingAgentEnd !== null) {
      this.completeAgentEndCompletedNow(pendingAgentEnd.env, pendingAgentEnd.event);
    }
  }

  /**
   * 活头写口（轨道 A 领沿与窗满冲出的统一落位——07 篇 L220 ①；写位闭集登记在
   * compaction-write-register「拦下」栏）：同值零通知由组件自带（setThinkingHeader 等值
   * 短路——在屏值全等的冲出不触 touchFixed）。态⑤ 守恒闸在此一处拦下（记录在场期任务行
   * 零写入——内部账照常）。
   */
  private applyThinkingHead(text: string): void {
    if (!this.compactionHoldsTaskLine) this.taskLine.setThinkingHeader(text);
  }

  /**
   * 任务行动画推帧与双轨节拍驱动（07 §4.1 L220 ①②④）：
   * - 硬门控：`if (!this.animationsEnabled) return`；
   * - 门控解耦律：`this.taskLine.isBusy` 仅门控 `this.taskLine.tick()`，不拦断轨道 A 三路
   *   窗满冲出与轨道 B 队列 / ≤ 200 ms 短收尾排空（彻底消除并发压缩置闲导致的短收尾死锁）；
   * - 无在途任务且无待冲出时零渲染早退（P0-3 零固定区写出契约维持）。
   */
  tick(): void {
    if (!this.animationsEnabled) return; // 禁用形零推帧零重绘（挖掘 35 轮 B2+B4）
    const now = this.now();
    if (this.taskLine.isBusy) this.taskLine.tick(); // 忙态仅门控本句（门控解耦律）
    // 轨道 A 活头窗满冲出（R80 隐藏单调锁生效期与非 thinking 态跳过写入，保零固定区触帧）
    const headDue = this.headSampler.due(now);
    if (headDue !== null && !this.slotStreamTailHiddenLocked && this.taskLine.taskState === 'thinking') {
      this.applyThinkingHead(headDue.value);
    }
    // 轨道 A 折叠标签窗满冲出（列宽一致时写回并仅推转录区帧）
    const labelDue = this.labelSampler.due(now);
    if (
      labelDue !== null &&
      labelDue.value.columns === this.driver.geometry.columns &&
      this.transcript.setSlotThinkingPreview(labelDue.value.text, labelDue.value.columns)
    ) {
      this.enqueuePresent();
      this.requestRender();
    }
    // 轨道 A 计数显示缓存窗满冲出
    const countDue = this.countSampler.due(now);
    if (countDue !== null && this.applyCountDisplay(countDue.value)) this.touchFixed();
    // 轨道 B 匀速放行与 ≤ 200 ms 短收尾排空（取代退役的下游 MainScreen 释放账）
    if (this.pacer.hasPendingWork || this.pendingMessageEnd !== null || this.pendingAgentEndCompleted !== null) {
      if (this.pacer.hasPendingWork) {
        const snap = this.pacer.tick(this.effectiveThinkingExpanded(), now);
        if (snap.releasedChanged) {
          this.syncReleasedStream(snap, now, {
            fromTick: true,
            skipCountOffer: this.pendingMessageEnd !== null,
          });
        }
        if (snap.tailDrainCompleted) {
          this.completeAllPendingEndings();
        }
      } else {
        this.completeAllPendingEndings();
      }
    }
  }

  /** run 级用量累计观测面（件 6——装配/宿主侧二次消费） */
  get usageView(): UsageAccumulation {
    return { ...this.usageTotal };
  }

  /**
   * run 级平均速度观测面（tok/s——三反馈批C；V-4 注⑪⑦ 任务行/尾注双消费位
   * 退役后为宿主侧二次消费位：行1 速度段〔笔3〕）：run 中 = 刷新锚时刻现算
   * running average；终态后保持终值（终点时戳冻结分母）至下次清账；无起点/
   * 亚秒/零 token 返 null（诚实缺席——消费面自行省段）。流中相位的速度呈现
   * 走 streamSpeedView（估值平滑腿——本面仍 settled 口径不动）。
   */
  get speedView(): number | null {
    return this.runSpeedTokensPerSecond();
  }

  /**
   * 流中速度（行1 速度槽流中相位——注⑪⑥c「一机制喂两槽」速度腿）：本轮
   * 估值 token ÷ 本轮流式已历时（turnStreamStartedAt 起注入钟）。诚实缺席
   * 三形返 null：无流式起点（repaint/切焦中途附着）、零估值 token、亚秒窗
   * （与 settled 速度同律——亚秒平均速度无意义）。终态与流中窗外不走本路
   * （speedView settled 真值）；终态呈现抑制归 speedSuppressed 既有律。
   */
  private get streamSpeedView(): number | null {
    if (this.turnStreamStartedAt === null) return null;
    const tokens = this.turnEstimator.estimate();
    if (tokens <= 0) return null;
    const elapsedMs = this.now() - this.turnStreamStartedAt;
    if (elapsedMs < 1000) return null;
    return (tokens * 1000) / elapsedMs;
  }

  /**
   * resize 事件路（R19 之一——即刻重画固定区；TUI 对标 Codex 批 Wave 1b，07 §4.1
   * 主屏条 2026-12-02 批注）：事件到达**即刻**按事件携带几何重取尺寸并重画底部
   * 固定区（去 75ms 零写出等待——拖拽期输入框随拖随新、无空白帧），再排 75ms
   * 尾随防抖只辖 scrollback 权威重建。对标来源同分工：tui/src/app.rs
   * TuiEvent::Resize 即帧 + tui/src/tui/screen_size.rs:21-30（事件尺寸即用、
   * 另排 TRANSCRIPT_REFLOW_DEBOUNCE 后一次后端复查）。
   */
  private handleResizeEvent(): void {
    this.flushPacerAndCompletePending(); // 通用排空（07 §4.1 L220 ④）：resize 先排空队列与挂起定稿
    this.redrawFixedOnResize();
    this.scheduleResizeRepaint();
  }

  /**
   * 即刻固定区重画（R19 之一）：几何收敛（MainScreen.retakeGeometry——不重建
   * 行集不清屏、差分基准置空）+ 编辑器高度帽随新几何重算（handleResize 同款
   * 附件）+ footer 段集重算（resize 收敛锚同款——零 git 读盘）+ 固定区按新几何
   * 全量落位（renderFixed 直呼——handleResize/resumeMain 同形，不走请求合并队列：
   * 事件帧即首帧）。流式槽宽随 screen.columns 即时收敛（下帧 present 按新宽
   * 重算）；行集权威重建（清屏 + 重排 + 瞬时行补吐）归防抖后的 handleResize。
   * 挂起闸同 handleResize：停屏期零写出（副屏在场——几何真值由复起全帧重画
   * 重取吸收；resumeMain 直呼 screen.handleResize 属「复起与外部程序返回后
   * 立即复查」的既有路）。
   */
  private redrawFixedOnResize(): void {
    if (this.suspendedMain) return;
    this.runInFrame(() => {
      const prevCols = this.driver.geometry.columns;
      this.driver.retakeGeometry();
      if (this.driver.geometry.columns !== prevCols) {
        // 列宽即时收敛（防抖 75ms 之前）：旧宽截尾的折叠标签采样与暂存即刻失效，避免 tick 误写旧宽文本
        this.labelSampler.reset();
        this.transcript.clearSlotThinkingPreview();
      }
      this.editor.setMaxVisibleLines(
        this.fixedEditorCap ?? editorHeightCapForMode(this.io.size().rows, this.editorCapMode()),
      );
      this.rebuildFooter();
      this.renderFixed();
    });
  }

  /**
   * resize 权威重建尾随防抖（41 轮件 I；R19 之一辖面收窄为 scrollback 重建）：
   * 经 75ms 尾随重置窗汇流——SIGWINCH 风暴（拖拽期连发）只认末次事件后执行
   * handleResize 一次（窗内新事件重开窗）。走 scheduleFn seam（照 drainInput
   * :1606 先例——注入钟 rig 以 clock.advance(75) 自然驱动，缺省真 setTimeout）；
   * handleResize 非事件路（resumeMain 直呼 screen.handleResize）不受辖。
   */
  private scheduleResizeRepaint(): void {
    const schedule = this.scheduleFn ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
    if (this.resizeDebounceHandle !== null) this.cancelFn(this.resizeDebounceHandle);
    this.resizeDebounceHandle = schedule(() => {
      this.resizeDebounceHandle = null;
      this.handleResize();
    }, RESIZE_DEBOUNCE_MS);
  }

  /**
   * resize 权威重建（scrollback 侧——防抖后一次源重建，R19 之一）：几何重取 +
   * 主屏全量重画 + 固定区按新几何重建（不走队列）。固定区的即时呈现已由
   * redrawFixedOnResize 在事件帧落位，本路是末次事件后 75ms 的收敛重画（清屏
   * 连 scrollback——旧宽残卷交错消除）。
   */
  handleResize(): void {
    if (this.suspendedMain) return; // 挂起闸：停屏期零写出（此刻写出污染在场副屏）——几何真值由复起全帧重画重取吸收
    this.flushPacerAndCompletePending(); // 通用排空：防抖窗内新到流式队列于权威重建前全排
    // 编辑器呈现帽随几何重设（批 10k 遗漏修——此前构造期一算永不随动：缩窗后
    // 帽仍按初始行数，固定区总高可超屏行）；R69 起 inline 无显式帽（Infinity——
    // 同值早退，实得高归 renderFixed 末位硬夹随几何收敛）；显式注入帽恒尊注入值
    this.editor.setMaxVisibleLines(
      this.fixedEditorCap ?? editorHeightCapForMode(this.io.size().rows, this.editorCapMode()),
    );
    // 清点前抢救合并窗内未落帧瞬时行（第五役 S1-a——onRepaint 同律注）；重建
    // 后补吐走 replayTransients 现宽收口（抢救行可能是 resize 前旧宽折行产物
    //——新几何逐行重截，保账优先截宽非丢行）
    const rescued = this.collectAllTransients();
    // 空态引导第四门随权威清点重置 + 对账（07 §4.1 空转写态注——序同
    // onRepaint）：清点后、几何重取全量重画前（引导按新态新几何落画；同步直出档下
    // 置 suppressRender 防 syncEmptyGuide 抢先在几何收敛前 flush）
    this.transientLanded = rescued.length > 0;
    const wasSuppressPre = this.suppressRender;
    this.suppressRender = true;
    try {
      this.syncEmptyGuide();
    } finally {
      this.suppressRender = wasSuppressPre;
    }
    // 轨道 A 折叠标签采样位随几何权威重建失效（流式节拍律批①）：采样文按旧宽截尾——
    // 清位后重建帧按新宽自原文现算；采样位复位，下一 delta 重新领沿
    this.labelSampler.reset();
    this.transcript.clearSlotThinkingPreview();
    this.pendingOps = [];
    this.needFixed = false;
    this.pendingPanelPresent = false;
    this.runInFrame(() => {
      // footer 段集（V-4 注⑪ 笔3——resize 高频路只刷低频缓存零 git 读盘〔⎇ 槽归
      // refreshFooterGit 独立低频锚〕；坍缩几何随渲染期现宽自适应）。在 suppressRender 下
      // 先刷新 footer 并零写出预置 inline 固定区几何（2026-12-13 冷读第 3 轮清偿）：同步直出档
      // 下拼段的 touchFixed 不会在几何收敛前触发中途 flush（挂账解挂批 C② 越屏定位形结构性
      // 不可达），且紧随的 driver.handleResize 直接按新几何的 fixedHeight / suppressGap 落定
      const wasSuppress = this.suppressRender;
      this.suppressRender = true;
      try {
        this.rebuildFooter();
      } finally {
        this.suppressRender = wasSuppress;
        this.needFixed = false;
      }
      this.convergeInlineGeometryForRebuild();
      this.driver.handleResize(this.rowsSource());
      this.replayTransients(rescued); // 重建后按到达序补吐（槽让位/现宽收口编舞单源）
      this.renderFixed();
    });
  }

  /**
   * 权威重建前 inline 固定区几何预收敛（2026-12-13 冷读第 3 轮清偿——复起 / resize 权威重建 /
   * 切焦重建三路同序，**零写出**）：`driver.handleResize` / `driver.repaint`（`2J+3J` + 行集全量
   * 重写）落在 `MainScreen` 当下的 `fixedHeight` / `suppressGap` 几何上，而停屏期缩窗
   * （`retakeGeometry` 只收敛 `rows` / `columns`）与「同步收层未落帧即挂起」（`closePicker`
   * 只置脏位、挂起期零写出）两条路都会让重建落在陈旧几何上。修前形态（隔离真 tmux 3.7c
   * 实拍复现）：
   * ① 贴底设置面板在场 `ctrl+z` 挂起、shell 内缩窗后复起——全量重写按旧面板高落滚动区，随后
   *    `renderFixed` 的收缩擦除直接抹空 row 0（违反 07 篇 L220 ①「保转录区至少 1 行」），且
   *    重写在 rows 1.. 的对话行被面板覆写未入 scrollback；
   * ② `/permissions` 选 danger 同步收层后开确认闸（1049 挂起）、取消复起——重建按面板在场的
   *    窄区几何推滚并置 `pushedDuringSuppressGap`，同帧 `renderFixed` 收层触发非清屏回填，在
   *    `3J` 刚清净的 scrollback 上凭空复制一份尾段。
   * 本位在重建**之前**按当前视图栈与现几何量一次固定区布局（`renderFixed({ settleOnly })`），
   * 把固定区总高与间隔让出态经 `driver.presetFixedGeometry` 预置到主屏几何账——只置几何、
   * 不画固定区、不重设滚动区、不触发收层回填（这些写出随即会被权威重建的清屏覆盖，省去同帧
   * 被立即擦除的旧会话回填字节）。调用位已先完成 footer 刷新；全程在 `suppressRender` 下
   * 执行不触发中途 flush，并同步清零 `pendingPanelPresent`（权威重建的 present 已按新几何
   * 重评可变尾窗与空态引导）。owned（全屏转录）驱动无 `MainScreen` 几何账
   * （`presetFixedGeometry` 缺席）——零动作。
   */
  private convergeInlineGeometryForRebuild(): void {
    this.pendingPanelPresent = false;
    if (this.driver.geometry.ownsScreen || this.driver.presetFixedGeometry === undefined) return;
    const wasSuppress = this.suppressRender;
    this.suppressRender = true;
    try {
      this.renderFixed({ settleOnly: true });
    } finally {
      this.suppressRender = wasSuppress;
    }
    // 预收敛只置几何不落屏——拼段置的脏位随清；固定区由调用方重建后的 renderFixed 落位
    this.needFixed = false;
  }

  /**
   * 贴底设置面板过渡待落定判据（视图栈现状 ≠ 上次固定区落位时的面板在场态）：收层 / 开层已
   * 发生而固定区尚未按其几何落位（同帧未落帧即被权威重建抢先的形）——`MainScreen` 仍持面板
   * 在场期的 `suppressGap` / 面板高几何。
   */
  private settingsPanelTransitionPending(): boolean {
    const hasPanel = this.stack.contents.some((view) => viewFixedSlotOf(view) === 'settings-panel');
    return hasPanel !== this.settingsPanelOpen;
  }

  /* ---------------- 阻塞四件（浮层面板呈现——07 §4.3） ---------------- */

  /**
   * 是/否确认：ConfirmPanel 浮层（Enter → true / Esc → false；signal abort
   * 保守值 + 关层——撤销呈现归 ask-decision 落史行，挖掘 36 轮 [2] ⏹ 瞬时行
   * 退役：不传撤销词面即不落瞬时行）
   */
  confirm(message: string, opts?: UiAskOptions): Promise<boolean> {
    // 预中止 signal 早退：不开层、不入 question-waiting 通知账（B-F1——与 input() 对称兜底）
    if (opts?.signal?.aborted) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      // onQuit 透传（ctrl+d 浮层期退出——先收层再过退出确认与关闭期反馈）；R148(a) sourceLabel 透传
      const panel = new ConfirmPanel({
        message,
        ...(opts?.sourceLabel !== undefined ? { sourceLabel: opts.sourceLabel } : {}),
        onQuit: this.quitFromOverlay(),
      });
      const handle = this.openAskLayer(
        panel,
        () => {
          this.cancelQuestionNotice(); // signal abort 收场即撤账（R73——窗内不误发）
          resolve(false);
        },
        opts?.signal,
      );
      // 第五档（R73）：同步提问真正开窗/入队后入账「问题：{标题}」（优先级 1 与审批同级）
      this.enqueueQuestionNotice(message);
      panel.onFinish = (confirmed) => {
        this.cancelQuestionNotice(); // 应答即撤账（R73——窗内不误发）
        handle.close();
        resolve(confirmed);
      };
    });
  }

  /** 单选：SelectPanel 浮层（Enter → value / Esc → ''；ui-core 校验不在集保守值同收 ''——撤销呈现归 ask-decision 落史行同 confirm 律） */
  select(message: string, choices: readonly UiSelectChoice[], opts?: UiAskOptions): Promise<string> {
    // 预中止 signal 早退：不开层、不入 question-waiting 通知账（B-F1——与 input() 对称兜底）
    if (opts?.signal?.aborted) return Promise.resolve('');
    return new Promise<string>((resolve) => {
      const panel = new SelectPanel({
        title: message,
        ...(opts?.sourceLabel !== undefined ? { sourceLabel: opts.sourceLabel } : {}),
        options: choices.map((c) => ({
          value: c.value,
          label: c.label,
          ...(c.description !== undefined ? { hint: c.description } : {}),
        })),
        theme: this.theme, // 一次性面板构造期定值（当前主题快照）
        onQuit: this.quitFromOverlay(), // ctrl+d 浮层期退出（先收层再走退出确认与关闭期反馈）
      });
      const handle = this.openAskLayer(
        panel,
        () => {
          this.cancelQuestionNotice(); // signal abort 收场即撤账（R73——窗内不误发）
          resolve('');
        },
        opts?.signal,
      );
      this.enqueueQuestionNotice(message); // 第五档（R73）：同步提问真正开窗/入队后入账
      panel.onFinish = (value) => {
        this.cancelQuestionNotice(); // 应答即撤账（R73——窗内不误发）
        handle.close();
        resolve(value);
      };
    });
  }

  /**
   * 多问题提问面板（R141 / R143——07 §4.3 第 10 原语）：经 `openAskLayer` 入
   * `ViewStack` 承载（inline = 主屏固定区 overlay 段零 1049 往返、owned = 底部区
   * Inline 视图替换 composer；主草稿全程不动）；signal abort 整组保守收 `{}`，
   * 撤销呈现归 `ask-decision` 落史行（同 confirm / select 律）。
   */
  questions(questions: readonly UiQuestion[], opts?: UiAskOptions): Promise<UiQuestionsResult> {
    if (opts?.signal?.aborted) return Promise.resolve({});
    return new Promise<UiQuestionsResult>((resolve) => {
      const terminalColors =
        this.terminalFg !== null || this.terminalBg !== null
          ? {
              ...(this.terminalFg !== null ? { fg: this.terminalFg } : {}),
              ...(this.terminalBg !== null ? { bg: this.terminalBg } : {}),
            }
          : undefined;
      const panel = new QuestionsPanel({
        questions,
        theme: this.theme,
        keymap: this.keymap,
        ...(terminalColors !== undefined ? { terminalColors } : {}),
        onQuit: this.quitFromOverlay(),
      });
      const firstTitle = questions[0]?.question || questions[0]?.header || '请回答问题';
      const handle = this.openAskLayer(
        panel,
        () => {
          this.cancelQuestionNotice();
          resolve({});
        },
        opts?.signal,
      );
      this.enqueueQuestionNotice(firstTitle);
      panel.onFinish = (result) => {
        this.cancelQuestionNotice();
        handle.close();
        resolve(result);
      };
    });
  }

  /**
   * 自由文本：input-ask 形——提示行入固定区 + 编辑器转应答车（提交即应答，
   * 弹层抑制）；开窗快照在敲的草稿与暂存图、空队退役位原样恢复（R37——07
   * §4.1 L252 批注）；signal abort → '' 保守值 + 半截回答回收入稿（撤销呈现
   * 归 ask-decision 落史行——挖掘 36 轮 [2] ⏹ 瞬时行退役，07 §4.3 撤销面句
   * 翻档为审批 ask 专属）。
   *
   * 异会话 FIFO 队列化（07 §4.1 路由序条 input() 异会话 FIFO 定形注——十六役
   * 扫 #2；节号勘正 2026-10-04：原引 §4.3 系错引，该定形注真源在 §4.1）：
   * 在飞问未收场时新问入队候接（不抢占队首——修前直覆使先问 promise 永悬）；
   * 应答/取消收场后队首自动晋升接续。排队问 abort = 静默出队保守值 ''（提示
   * 行从未上屏——零撤销痕迹：落史路单汇点侧同判「从未问出」零记录）。
   */
  input(message: string, opts?: UiInputOptions): Promise<string> {
    return new Promise<string>((resolve) => {
      // 入参 signal 已中止早检（openAskLayer 同族对称兜底）：abort 事件是
      // 一次性广播——已发毕的 signal 再挂监听永不再触发（Node 实证），激活
      // 即占应答车成僵尸问（无人能收、promise 永悬）。ui-core 侧 ask 入口
      // 已有早退护栏，UiBackend 是公开面——其他装配方直传时由此兜底：零
      // 呈现直收保守值（从未上屏——零撤销痕迹、不清框）
      if (opts?.signal?.aborted) {
        resolve('');
        return;
      }
      const normalizedSourceLabel =
        opts?.sourceLabel !== undefined && opts.sourceLabel.trim() !== '' ? opts.sourceLabel : undefined;
      const ask: InputAsk = {
        message,
        placeholder: opts?.placeholder,
        sensitive: opts?.sensitive,
        ...(opts?.initialText !== undefined ? { initialText: opts?.initialText } : {}),
        ...(normalizedSourceLabel !== undefined ? { sourceLabel: normalizedSourceLabel } : {}),
        resolve,
      };
      // abort 分派按收场时态判（排队→激活两态同一监听——入队后才 abort 的
      // 排队问仍走激活态撤销面，不因注册时态漏接）
      opts?.signal?.addEventListener(
        'abort',
        () => {
          if (this.inputAsk === ask) {
            // 激活态 abort：半截回答回收（R37）+ 清框 + 保守值收口（撤销呈现归
            // ask-decision 落史行——挖掘 36 轮 [2] ⏹ 瞬时行退役，此处不再落瞬时
            // 行）——收口单源 cancelActiveInputAsk（R26 ② ctrl+c 取消提问同路）
            this.cancelActiveInputAsk(); // 内含 cancelQuestionNotice（R73 撤账）
          } else {
            // 排队态 abort：静默出队（从未上屏——不落撤销说明行）
            const idx = this.inputQueue.indexOf(ask);
            if (idx === -1) return; // 已应答收场——迟到 abort no-op
            this.inputQueue.splice(idx, 1);
            resolve('');
          }
          this.touchFixed(); // 提示行排队数缀标随帧刷新
        },
        { once: true },
      );
      if (this.inputAsk !== null) {
        this.inputQueue.push(ask); // 在飞问在场：入队候接（FIFO）
        this.touchFixed(); // 提示行排队数缀标随帧刷新
      } else {
        this.activateInputAsk(ask);
      }
    });
  }

  /**
   * 激活态提问取消收口单源（R26 ②——2026-12-02 TUI 对标 Codex 批：ctrl+c 取消
   * 提问与 signal abort 激活态路同体）：残稿回收（R37）+ 清框 + 保守值 '' 收口 +
   * FIFO 接续。无在身问 no-op。
   *
   * R37 中止回收（07 §4.1 L252 批注；对标 codex tui/src/bottom_pane/
   * async_questions/state.rs:217-278 take_pending_drafts + chat_composer/
   * inline_input.rs:21-64 append_recovered_drafts）：应答车里已敲的半截回答
   * 不丢——折入草稿快照（`> 问句` 引用块 + 两换行 + 回答，追加到草稿尾；草稿
   * 以 `/` / `!` 起头时前置反斜杠转义），空队退役位随稿恢复。敏感形（sensitive）
   * 不回收——掩码应答稿不得回灌进送模型的主稿。ctrl+c 首击已清备注稿的形
   * 到此稿空、零回收（R26 ② 语义不变）。
   */
  private cancelActiveInputAsk(): void {
    const ask = this.inputAsk;
    if (ask === null) return;
    this.cancelQuestionNotice(); // 取消即撤账（R73）
    this.recoverPartialAnswer(ask);
    this.inputAsk = null;
    this.resumeElapsedClock(); // 应答窗关——耗时恢复走表（挖掘 31 轮 [8]；比对位=单汇点盖四值收口）
    this.editor.setText('');
    this.autocompleteCompleter.cancel();
    this.popup.applyResult(null);
    ask.resolve('');
    this.continueInputQueue();
    // 注意态对账在接续之后（件 C）：接续激活会话开新窗——先 sync 会写
    // 一次假收态帧（接续窗即刻又开），置后则接续的 activateInputAsk
    // sync 直开真态，零中间帧
    this.syncAttentionTitle();
    this.syncFooterHint(); // R62：取消应答窗收场后教学槽对账（队列接续时 activateInputAsk 已翻 ask）
  }

  /**
   * 半截回答回收（R37——cancelActiveInputAsk 收口位）：应答车稿非空且非敏感形
   * 且快照在持 → 折入快照文本。回收量取 `recoverableAnswerOf`（预填 × 回收注
   * ——07 篇 L304 追注：应答车带预填时只计用户敲过的字，预填未动 / 纯删除零
   * 回收；无预填 = 既有律：稿取展开投影〔粘贴标记展开〕trim 全文）；空回收量
   * 零动作——快照不动、草稿回开窗前形、不追加问句引用块。
   */
  private recoverPartialAnswer(ask: InputAsk): void {
    const snapshot = this.askDraftSnapshot;
    if (snapshot === null || ask.sensitive === true) return;
    const answer = recoverableAnswerOf(ask.initialText, this.editor.model.getExpandedText());
    if (answer === '') return;
    // R64 × R37：若原稿处于 bashMode（前导 `!` 被吸收），先拼回 `!` 再经
    // appendRecoveredAnswer 转义为 `\!...` 并退 bashMode（codex inline_input.rs:39-40）
    const canonicalLines =
      snapshot.draft.bashMode === true
        ? [`!${snapshot.draft.lines[0] ?? ''}`, ...snapshot.draft.lines.slice(1)]
        : snapshot.draft.lines;
    const lines = appendRecoveredAnswer(canonicalLines, ask.message, answer, snapshot.stagedImages.length > 0);
    const last = lines[lines.length - 1] ?? '';
    // 光标落回收文尾（codex append_recovered_drafts move_cursor_to_end 同义）——
    // 用户续打接在半截回答之后（原稿光标位自此作废：稿尾已被追加新段）
    this.askDraftSnapshot = {
      ...snapshot,
      draft: {
        ...snapshot.draft,
        lines,
        cursorLine: lines.length - 1,
        cursorCol: last.length,
        bashMode: undefined,
      },
    };
  }

  /**
   * 提问档入账单源（R73 第五档 `question-waiting`——文案「问题：{标题}」单问形，
   * 标题帽 30 字素；多问形「N questions requested」归 R142 异步提问落码后入）：
   * 三处同步开窗位（input 应答车 / select / confirm）前置调本方法；档位判断与
   * 同窗合并在 enqueueNotice 单点。
   */
  private enqueueQuestionNotice(title: string): void {
    this.enqueueNotice(`问题：${sanitizeNotifyText(title, QUESTION_NOTICE_TITLE_GRAPHEMES)}`, 1, 'question-waiting');
  }

  /**
   * 队首问激活（首问直入与队列出队接续共用——快照 + 清框 + 弹层抑制 + 请帧）。
   * R37：开窗不清稿——首问取草稿快照（编辑器态 + 暂存图移出账面），接续窗沿用
   * 首问快照不重取（彼时编辑器恒空、暂存恒空；中途 abort 的半截已折入快照）；
   * 编辑器仍换稿为空给应答（应答车复用主编辑器），恢复归空队退役位。
   */
  private activateInputAsk(ask: InputAsk): void {
    // 双向互斥（2026-12-13 设置选择器贴底化批——07 篇 L220 ②）：设置面板在场时待答
    // 交互（含自由文本应答窗 `inputAsk`）到达一律先自动收设置面板再呈应答窗
    this.closePicker();
    // 开窗位 lone-ESC 挂起隔离（39 池 P4 typeahead 竞窗批）：开窗前按下的
    // ESC 判定窗（30ms）定时器尚在飞——不隔离则窗到点 settle 成键落入新开
    // 窗的键面（应答车无层栈可让路，busy 时直落打断腿——陈键改写为打断意
    // 图）。弃置与换防吞在途同律（suspendMain 先例）；粘贴/预编辑态不动——
    // 应答车续用主编辑器，续收语境须保全。取消定时器与弃置经驱动 scope 面
    //（'escape'——只弃 lone-ESC 挂起，不弃预编辑）。
    this.driver.discardPendingInput('escape');
    this.disarmBacktrack(); // R10：应答窗接管编辑器，开窗前武装的 esc esc prime 须解除（防 abort 后单按 Esc 误跳 /history）
    this.inputAsk = ask;
    // 第五档（R73）：input 应答车开窗入账「问题：{标题 ≤ 30 字素}」——优先级 1 与审批
    // 同级、后到覆盖先到；接续窗（队列出队晋升）同位覆盖；应答提交 / 取消即撤账
    this.enqueueQuestionNotice(ask.message);
    // 模态编辑悬置（冷读闸 P1）：应答车复用主编辑器（路由层④无条件落
    // editor.handleEvent）——模态 normal 态会把应答文本吃成命令（字母静默丢、
    // 'x' 删应答字符、审批/提问生命线失能）。开窗即卸模态层（态随卸装重置
    // 可接受——恢复位归 continueInputQueue 空队退役；接续窗在悬置态续开）。
    // 对照纪律：粘贴图路径对 inputAsk 显式让位同形（模态是另一层输入语义，
    // 应答车道一票让位）。
    if (this.editor.isModalEditing()) {
      this.modalSuspendedByAsk = true;
      this.editor.setModalEditing(false);
    }
    this.pauseElapsedClock(); // 应答车开窗——耗时暂停（挖掘 31 轮 [8]：浮层等待期不计）
    // 草稿快照（R37）：首问取快照——暂存图移出账面由快照持有（应答期 stagedImages
    // 恒空：应答提交走 ask 早退支不经 consumeStagedImages——留在账面即陈账孤儿化；
    // 56 轮闸 P2「陈图不劫后续提交」在新序下由移出兑现）；清稿单槽同笔让位
    //（应答车窗内 undo 不回填陈图——草稿车道一票让位同律；被清稿记录同清）
    if (this.askDraftSnapshot === null) {
      // 拍快照前先结清采编离场陈账（Wave 1 暂存图归属律与 R37 应答窗合流——
      // 回搜采编不发 change 帧，不结清会把已弃原稿的图带进快照并在关窗后回填）
      this.reconcileYieldExitStagedImages();
      this.askDraftSnapshot = {
        sessionId: this.sessionId,
        draft: this.editor.model.snapshotDraft(),
        stagedImages: this.stagedImages,
      };
      this.stagedImages = [];
    }
    this.clearedDraftStagedImages = null;
    this.clearedDraftText = null;
    this.disarmLeaderWindow(); // leader 待续窗同收（56 轮闸 P3）：开窗前武装的待续位跨窗滞留——分支字母虽有 inputAsk 闸挡（leaderBranchGatesOpen），闲态 ESC 被⓪ cancel 消费吞一击 + 提示位陈显待续态；开窗即拥有完整键面（陈窗不跨窗续）
    this.closeShortcuts(); // R158：应答窗接管稿位——速查同收
    // 换稿帧（R37）：编辑器清空给应答——守卫位置起，清稿暂存图单槽对账让位
    this.askDraftSwap = true;
    // R64：应答窗期关闭 bashMode 吸收（应答是普通文本——`!` 开头应答是应答非命令）
    this.editor.setBashModeEnabled(false);
    try {
      // 预填位（R181——UiInputOptions.initialText 透传）：在场 = 应答车换稿为预填
      // 文本（/rename 现名——改尾即改名、清空回车 = 空应答取消）；缺席 = 清稿既有律
      this.editor.setText(ask.initialText ?? '');
    } finally {
      this.askDraftSwap = false;
    }
    // 应答车占位文换装（挖掘 29 轮件 4）：enter 是收窗非提交——composer 缺省
    // 「输入消息…」在应答窗误导；opts.placeholder 透传优先、缺席用应答缺省
    this.editor.setPlaceholder(ask.placeholder ?? INPUT_ASK_PLACEHOLDER_TEXT);
    // 敏感形点符回显换装（挖掘 37 轮件 3）：sensitive 旗开 → editor 等宽
    // '*' 掩码 + 提交路自动携位；复位在 continueInputQueue（每窗重设）
    this.editor.setSensitive(ask.sensitive === true);
    this.autocompleteCompleter.cancel(); // 应答期弹层抑制：撤窗 + 在途作废
    this.popup.applyResult(null); // 在层即刻收层
    this.clearJobsCursor(); // jobs 光标让位（挖掘 26 轮 [5]——应答窗 enter 属应答车道，劫持面随激活拆除）
    this.syncAttentionTitle(); // 注意态开（件 C——应答车在场判据位）
    this.syncFooterHint(); // R62：应答期教学槽切 `<enter> 提交 · <esc> 取消`
    this.touchFixed();
  }

  /**
   * 出队接续（应答/取消收场后队首晋升——FIFO 串行链不断；空队退役占位文回 composer 缺省）。
   * R37：空队退役位同时是草稿恢复位——暂存图回账 + 编辑器态回填（换稿帧守卫位置起）。
   */
  private continueInputQueue(): void {
    const next = this.inputQueue.shift();
    if (next !== undefined) this.activateInputAsk(next);
    else {
      // 收场对称位 lone-ESC 挂起同收（56 轮件 ④——54B 补两开窗位漏收本位）：
      // 应答窗期按下、判定窗（30ms）定时器在飞的 ESC 在收场后到点 settle 成
      // 键落回主屏键面（busy 时直落打断腿）——用户已答完问，陈键改写为打断
      // 意图。与开窗位同律（activateInputAsk）；接续位（next !== undefined）
      // 不走本位——接续的 activateInputAsk 开窗位已同收。收场三汇点（submit / 激活态
      // abort / 停机后迟到 abort）同走本位——单一收口覆盖三路。
      this.driver.discardPendingInput('escape');
      this.editor.setPlaceholder(undefined); // 应答车退役——占位文回 composer 缺省（队列接续时 activate 再换装）
      this.editor.setSensitive(false); // 敏感模式复位（挖掘 37 轮件 3——队列空退役位；接续窗 activate 按新 ask 重设）
      // 模态编辑恢复（冷读闸 P1 对称位——与占位文/敏感位同「空队退役」时序）：
      // ask 窗悬置的模态在队列真空时复装（fresh normal 态——态随装卸重置）。
      // 接续窗不走此位（activateInputAsk 续悬置）；abort 收口两路（激活/排队）
      // 与 submit 收口同汇本位，单一恢复点覆盖三收场。
      if (this.modalSuspendedByAsk) {
        this.modalSuspendedByAsk = false;
        this.editor.setModalEditing(true);
      }
      // 草稿恢复（R37）：置末——占位文 / 敏感位 / 模态复位先行，恢复帧的
      // onChange 对账（教学提示 / shell 模式 / 补全重查）读到的是终态
      this.editor.setBashModeEnabled(true); // R64：空队退役回主 composer——恢复吸收
      this.restoreAskDraft();
    }
  }

  /**
   * 草稿恢复（R37 × R35——07 §4.1 L253 落码注，空队退役位）：
   * - 快照归属会话 === 当前聚焦会话：回填编辑器与暂存图账；
   * - 快照归属会话 !== 当前聚焦会话（应答期切焦）：若归属会话未被删（无墓碑），
   *   把快照（含已回收的半截回答）归还 `sessionDrafts.set(snapshot.sessionId, ...)`，
   *   再从 `sessionDrafts` 取出当前聚焦会话自己的草稿恢复进编辑器（单源：取后即删）。
   * 全过程置 `draftSwitching = true` + `askDraftSwap = true` 双守卫，并同步重置
   * `imageMarkerFrameText` / `clearedDraft*` / 让位态，防止帧式对账误判或陈态残留。
   * 无快照 no-op（防御位）。
   */
  private restoreAskDraft(): void {
    const snapshot = this.askDraftSnapshot;
    if (snapshot === null) return;
    this.askDraftSnapshot = null;
    let targetDraft: EditorDraftSnapshot | undefined;
    let targetImages: readonly ImageRefContent[];
    if (snapshot.sessionId === this.sessionId) {
      targetDraft = snapshot.draft;
      targetImages = snapshot.stagedImages;
    } else {
      // 异会话归还：快照（含已回收的半截回答）写回归属会话草稿账（墓碑已删会话不存）
      if (!this.deletedSessionIds.has(snapshot.sessionId)) {
        // 甲 N2：空 bashMode（仅 `!` 提示符在场）视为非空草稿，归还异会话账不丢态
        const empty =
          snapshot.draft.lines.length === 1 &&
          snapshot.draft.lines[0] === '' &&
          snapshot.stagedImages.length === 0 &&
          snapshot.draft.bashMode !== true;
        if (empty) this.sessionDrafts.delete(snapshot.sessionId);
        else {
          // 归还账的是独立深拷贝（账面型 EditorState 与快照只读型仅静态型别——运行时同形，
          // 断言同 restoreDraft 先例）
          this.sessionDrafts.set(snapshot.sessionId, {
            draft: structuredClone(snapshot.draft) as EditorState,
            stagedImages: [...snapshot.stagedImages],
          });
        }
      }
      const saved = this.sessionDrafts.get(this.sessionId);
      this.sessionDrafts.delete(this.sessionId); // 单源：稿要么在编辑器、要么在账
      targetDraft = saved?.draft;
      targetImages = saved?.stagedImages ?? [];
    }
    this.draftSwitching = true;
    this.askDraftSwap = true;
    try {
      this.stagedImages = [...targetImages];
      this.editor.model.restoreDraft(targetDraft);
      const nextText = this.editor.model.getText();
      this.imageMarkerFrameText = nextText;
      this.clearedDraftStagedImages = null;
      this.clearedDraftText = null;
      this.prevFrameYielded = false;
      this.yieldOwnedImages = [];
      this.draftTextBeforeYield = nextText;
    } finally {
      this.askDraftSwap = false;
      this.draftSwitching = false;
    }
  }

  /**
   * 审批：SelectPanel 浮层三/四值条件呈现（64 轮件 F）：草案（suggestedEntry）
   * 在场 = 四值（批准/拒绝/总是批准/取消）；缺席 = 恰三值（批准/拒绝/取消）——
   * 契约（safety/types.ts ApprovalAnswer 注 + contracts/approval.ts
   * suggestedEntry 条款）明言无草案载荷不呈现 always 选项（防御收口视同
   * approve），修前无条件呈现致用户选中后被静默折为一次性 approve（意图与
   * 效果分歧）。Esc 面板保守值 '' 映射 cancel，与 07 §4.3 收口律对齐；
   * always 草案经 hint 段呈现（回写
   * 归通道核 settleApprovalAlways——本件只呈现与回值）。signal abort 收口
   * 'cancel' 保守值 + 撤销说明行（文案「审批」区分于 input/confirm/select
   * 三件——07 §4.3 撤销面）。
   *
   * 件 B（2026-10-16 用户三反馈）：构造位用 ApprovalPanel 呈现带标记
   * （SelectPanel 零逻辑子类）——renderFixed 据此把审批面板分组迁底栈带
   * （footer 之后、JobPanel 之前）；confirm/select 不随标维持应答段现位。
   */
  /**
   * 审批（Wave 3b——R41 头形与单键直选 / R145 头部折叠与四族全屏 / R146 打字与流式合流延后队列 /
   * R147 他端答走静默关层 / R148(a) 面板来源行与 `o` 键跳转 / R143 ④ esc 与 ctrl+c 同路清排队）：
   * - 桌面通知 `approval-waiting` 立即入账不延后（R146）；
   * - 流式期或最近 1s 内有主编辑器活动 → 入本地 `delayedApprovals` 队列（FIFO），待流停 ∧ 打字空闲 ≥ 1s
   *   后释放开层；延后期间 signal abort / 会话关闭 / 受限态清队走「从未在屏」静默撤销路（零撤销行）；
   * - 呈现载荷经 `classifyApprovalRequest` 与 `buildApprovalOptions` 单源构建（源头全文不截、
   *   无草案不现 always 选项、单键 y/n/a/p/d 按族取子集）。
   */
  askApproval(sessionId: string, request: ApprovalAskRequest, opts?: UiAskOptions): Promise<ApprovalAskAnswer> {
    // 桌面通知（notify-osc9 + R146 不延后）：审批到达即入账（优先级 1——同窗压过轮完成 0）
    this.enqueueNotice(
      `等待审批：${sanitizeNotifyText(request.toolName !== undefined ? toolFaceZh(request.toolName) : request.summary, 40)}`,
      1,
      'approval-waiting',
    );
    // 入参 signal 已中止早退：零延后零入队零呈现
    if (opts?.signal?.aborted) {
      return Promise.resolve('cancel');
    }
    // 记录来源线程名与呈现会话，供后续 approval/settled 决策行缀「· 线程：{jobName}」并放行跨会话子代理落行（R148(a)）
    if (request.approvalId !== undefined && request.origin !== undefined) {
      const originName =
        request.origin.jobName !== undefined && request.origin.jobName.trim() !== ''
          ? request.origin.jobName.trim()
          : shortIdOf(request.origin.sessionId);
      this.approvalOriginNames.set(request.approvalId, {
        jobName: originName,
        presentedSessionId: this.sessionId,
      });
    }
    return new Promise<ApprovalAskAnswer>((resolve) => {
      // R146 + R41 合流延后队列：已有延后件（保 FIFO）/ 正在流式输出 / 最近 1s 内有主编辑器活动 → 入延后队
      const delayRemaining = this.approvalPromptDelayRemaining(this.now());
      const shouldDelay = this.delayedApprovals.length > 0 || this.isStreamingActive() || delayRemaining > 0;
      if (shouldDelay) {
        const entry: DelayedApprovalEntry = {
          sessionId,
          request,
          opts,
          resolve,
          settled: false,
          cleanupAbort: () => {},
        };
        const onAbort = (): void => {
          if (entry.settled) return;
          entry.settled = true;
          const idx = this.delayedApprovals.indexOf(entry);
          if (idx !== -1) this.delayedApprovals.splice(idx, 1);
          // R147 × R148(a)：他端已答走（outcome === 'answered'）保留 origin 簿记供随后
          // APPROVAL_SETTLED_EVENT 在父屏落「 · 线程：{jobName}」并清理，仅取消才立即删除
          const answeredElsewhere =
            (opts?.signal?.reason as { readonly outcome?: unknown } | undefined)?.outcome === 'answered';
          if (request.approvalId !== undefined && !answeredElsewhere) {
            this.approvalOriginNames.delete(request.approvalId);
          }
          this.syncAttentionTitle();
          resolve('cancel'); // 从未在屏——静默撤销零撤销说明行（07 §4.3 L413）
        };
        opts?.signal?.addEventListener('abort', onAbort, { once: true });
        (entry as { cleanupAbort: () => void }).cleanupAbort = () => {
          opts?.signal?.removeEventListener('abort', onAbort);
        };
        this.delayedApprovals.push(entry);
        this.syncAttentionTitle(); // 延后首件仍计待处置 / blocked 态（R146）
        if (!this.isStreamingActive() && delayRemaining > 0) {
          this.scheduleDelayedApprovalCheck(delayRemaining);
        }
        return;
      }
      this.presentApprovalRequest(sessionId, request, opts, resolve);
    });
  }

  /** 将一枚审批请求真正构建为 `ApprovalPanel` 并送入 `openAskLayer` 占槽/等待队列 */
  private presentApprovalRequest(
    sessionId: string,
    request: ApprovalAskRequest,
    opts: UiAskOptions | undefined,
    resolve: (answer: ApprovalAskAnswer) => void,
  ): void {
    if (opts?.signal?.aborted) {
      const answeredElsewhere =
        (opts.signal.reason as { readonly outcome?: unknown } | undefined)?.outcome === 'answered';
      if (request.approvalId !== undefined && !answeredElsewhere) {
        this.approvalOriginNames.delete(request.approvalId);
      }
      resolve('cancel');
      return;
    }
    // 晋升前先收在场 full 视图 / picker（2026-12-09 宿主写盘 I/O 异常收敛律连带⑤——07 篇 L322
    // 行尾批注）：到达路（UiCore.ask 入口）早已扇出 collapseAltScreen，但延后队列的晋升路
    // （maybePromoteDelayedApprovals）不经过该入口——owned 下在场的 full 视图〔回看器 / 帮助 /
    // 状态 / 技能开关等〕是同屏换根的引擎根，审批层入栈后叠在其下不可见却独占键面，在场
    // 按键会结算一条从未看见的审批。与到达路扇出位同一入口（closeAlt + closePicker——幂等），
    // 两支共用；延后队不分来源会话（任一会话的审批不得叠在开着的 picker 或 full 视图之上）；
    // 2026-12-13 设置选择器贴底化批起终端滚动转录模式开设置面板不再挂起主屏（下线 1049 备用屏
    // 分支），晋升路对该模式同样可达——贴底设置面板随晋升自动收层（07 篇 L220 ②；
    // `activateAskLayer` 入场前另有一道同律幂等收层）。位置定死：signal 已中止早退之后
    //（零呈现 = 零呈现面副作用，不误收在场视图）、openAskLayer 之前。
    this.collapseAltScreen();
    // 真正上屏时以当前聚焦会话更新 presentedSessionId（延后期间可能发生过切焦）
    if (request.approvalId !== undefined) {
      const existing = this.approvalOriginNames.get(request.approvalId);
      if (existing !== undefined) {
        this.approvalOriginNames.set(request.approvalId, {
          jobName: existing.jobName,
          presentedSessionId: this.sessionId,
        });
      }
    }
    // R148(a) 面板来源行：仅请求来源 ≠ 聚焦会话（或调用方显式传子代理 sourceLabel）时显示
    const sourceLabel =
      opts?.sourceLabel !== undefined
        ? opts.sourceLabel
        : sessionId !== this.sessionId
          ? this.sessionTitleOf?.(sessionId)?.trim() || shortIdOf(sessionId)
          : undefined;
    const panelRequest = classifyApprovalRequest(request, {
      ...(sourceLabel !== undefined ? { sourceLabel } : {}),
    });
    const alwaysHint = request.suggestions?.[0] ?? request.suggestedEntry;
    const options = buildApprovalOptions(panelRequest, alwaysHint);
    // 全屏查看器归属令牌：仅本审批自身收场/abort 时才关闭归属全屏，防排队他件 abort 误关
    const altOwner = Symbol('approval-alt');
    let settled = false;
    const settleOnce = (answer: ApprovalAskAnswer, preserveOrigin = false): void => {
      if (settled) return;
      settled = true;
      if (request.approvalId !== undefined) {
        if (answer === 'cancel') {
          // cancel 收场且非他端答走（R147）：立即清理 origin 簿记防 Map 无界泄漏
          if (!preserveOrigin) this.approvalOriginNames.delete(request.approvalId);
        } else {
          // 批准/拒绝时以实际交互会话刷新 presentedSessionId（消除排队期间切焦滞后——F2）
          const existing = this.approvalOriginNames.get(request.approvalId);
          if (existing !== undefined) {
            this.approvalOriginNames.set(request.approvalId, {
              jobName: existing.jobName,
              presentedSessionId: this.sessionId,
            });
          }
        }
      }
      resolve(answer);
    };
    let handle!: OverlayHandle;
    const panel = new ApprovalPanel({
      request: panelRequest,
      options,
      theme: this.theme,
      keymap: this.keymap,
      onQuit: this.quitFromOverlay(),
      onOpenFullscreen: () => this.openApprovalFullscreen(panelRequest, altOwner),
      onOpenThread: (targetSessionId) => {
        if (this.approvalAltOwner === altOwner) this.closeAlt();
        handle.close();
        settleOnce('cancel'); // 关闭面板并释放阻塞 ask（run 不打断——切焦查看来源线程）
        this.onFocusSession?.(targetSessionId);
      },
      // R143 ④：审批面板按 esc 与 ctrl+c 同路清空本会话排队审批并写「含排队 N 件」瞬时行，run 不中断
      onCancelQueue: () => {
        const cleared = this.cancelQueuedApprovals(sessionId);
        if (cleared > 0) {
          this.appendTransientLine(`⏹ 已取消审批（含排队 ${cleared} 件）`, { persist: true });
        }
      },
    });
    handle = this.openAskLayer(
      panel,
      () => {
        if (this.approvalAltOwner === altOwner) this.closeAlt();
        const answeredElsewhere =
          (opts?.signal?.reason as { readonly outcome?: unknown } | undefined)?.outcome === 'answered';
        settleOnce('cancel', answeredElsewhere);
      },
      opts?.signal,
      '⏹ 已取消审批',
      'approval',
      sessionId,
    );
    panel.onFinish = (value) => {
      if (this.approvalAltOwner === altOwner) this.closeAlt();
      handle.close();
      settleOnce(value === '' ? 'cancel' : (value as ApprovalAskAnswer));
    };
  }

  /** 当前聚焦会话是否处于流式输出期（R41 / R146 延后释放判据之一） */
  private isStreamingActive(): boolean {
    return this.transcript.snapshot.at(-1)?.kind === 'streaming';
  }

  /** 距主编辑器最近一次编辑活动尚余的打字空闲延后毫秒数（0 = 已空闲 ≥ 1s 或无活动） */
  private approvalPromptDelayRemaining(nowMs: number): number {
    if (this.lastComposerActivityAt === null) return 0;
    const remaining = this.lastComposerActivityAt + APPROVAL_PROMPT_TYPING_IDLE_DELAY - nowMs;
    return remaining > 0 ? remaining : 0;
  }

  /** 排程打字空闲延后重检定时器（重排清旧针——挂起或未运行时不排，复起由 onDriverResumed 复醒） */
  private scheduleDelayedApprovalCheck(delayMs: number): void {
    if (this.scheduleFn === null || !this.running || this.suspendedMain || this.shuttingDown) return;
    if (this.delayedApprovalHandle !== null) {
      this.cancelFn(this.delayedApprovalHandle);
      this.delayedApprovalHandle = null;
    }
    this.delayedApprovalHandle = this.scheduleFn(
      () => {
        this.delayedApprovalHandle = null;
        this.maybePromoteDelayedApprovals();
      },
      Math.max(1, delayMs),
    );
  }

  /**
   * 尝试释放审批延后队列队首（R146 + R41 合流释放点——`flush()` 每帧前 tick / 流停锚 /
   * `onRepaint` 脱流 / `onDriverResumed` 复起 / 槽释放 / 打字空闲定时到点六处同调）：
   * 释放条件 = 主屏运行且未挂起 ∧ 槽空闲 ∧ 流停 ∧ 打字空闲 ≥ 1s；满足即按 FIFO 晋升队首一件开层。
   */
  private maybePromoteDelayedApprovals(): void {
    if (!this.running || this.suspendedMain || this.shuttingDown) return;
    if (this.delayedApprovals.length === 0) return;
    if (this.askLayerOwner !== null || this.isStreamingActive()) return;
    const remaining = this.approvalPromptDelayRemaining(this.now());
    if (remaining > 0) {
      this.scheduleDelayedApprovalCheck(remaining);
      return;
    }
    while (this.askLayerOwner === null && this.delayedApprovals.length > 0) {
      const next = this.delayedApprovals.shift()!;
      next.cleanupAbort();
      if (next.settled) continue;
      next.settled = true;
      this.presentApprovalRequest(next.sessionId, next.request, next.opts, next.resolve);
    }
    this.syncAttentionTitle();
  }

  /** 清空全部未上屏延后审批（R146 会话关闭 / 受限态——从未在屏静默取消、零撤销行） */
  private clearDelayedApprovals(): void {
    if (this.delayedApprovalHandle !== null) {
      this.cancelFn(this.delayedApprovalHandle);
      this.delayedApprovalHandle = null;
    }
    if (this.delayedApprovals.length === 0) return;
    const items = this.delayedApprovals;
    this.delayedApprovals = [];
    for (const entry of items) {
      entry.cleanupAbort();
      if (entry.request.approvalId !== undefined) this.approvalOriginNames.delete(entry.request.approvalId);
      if (entry.settled) continue;
      entry.settled = true;
      entry.resolve('cancel');
    }
    this.syncAttentionTitle();
  }

  /**
   * 主编辑器编辑活动键判据（R146——对标 codex `is_composer_activity_key`）：
   * 无 ctrl / alt / meta 的可打印字符（含 text / paste 轨）、named space / Backspace / Delete / Enter / Tab +
   * undo / redo 命中即记为打字活动并重置 1s 延后计时；escape / 方向键 / ctrl+c / ime 等不计。
   */
  private isComposerActivityEvent(ev: import('../../engine/types.js').InputEvent): boolean {
    if (ev.kind === 'text' || ev.kind === 'paste') return true;
    if (ev.kind !== 'key' || ev.phase === 'release') return false;
    if (this.keymap.actionMatches(ev, 'editor.undo') || this.keymap.actionMatches(ev, 'editor.redo')) {
      return true;
    }
    if (ev.ctrl || ev.alt || ev.meta) return false;
    return (
      ev.key.length === 1 ||
      ev.key === 'space' ||
      ev.key === 'backspace' ||
      ev.key === 'delete' ||
      ev.key === 'enter' ||
      ev.key === 'tab'
    );
  }

  /* ---------------- 内部：输入路由 ---------------- */

  /**
   * 和弦可派发判（Wave 8 R09 ①——「柄缺席不劫键」按各动作自己的柄判）：应用动作
   * 看本件分发表有无处理器（thinking / tools 开关恒有；copy / open-transcript 看
   * 通道命令派发柄；model-cycle / mode-cycle / chat 步进看各自装配柄——与
   * dispatchShortcutAction 的在场条件同源 shortcutActionHandler）；命令分支（jobs /
   * model / help）看 leader 分支柄。
   *
   * L253 落码注①（受理面 = 派发面）：先读册内可和弦派发域单源判据
   * （chordDispatchableAction——与 resolveKeybindings 预检同一处、不另写一份）——
   * 该行属**防御位**（执法在前端预检与 registry 判据不变式锁：经 resolveKeybindings
   * 解析的合规键集结构性不含域外和弦）；域内再看柄。用户受理而柄缺席的和弦经
   * chordHandleAbsentNotices 呈报（不静默）。
   */
  private chordDispatchable(actionId: string): boolean {
    // 防御位——执法在前端预检（resolveKeybindings 域外拒载）与判据不变式锁
    if (!chordDispatchableAction(actionId)) return false;
    if (this.shortcutActionHandler(actionId) !== null) return true;
    return this.onLeaderBranch !== undefined && leaderBranchOfAction(actionId) !== null;
  }

  /**
   * 路由 chord 小层和弦表重算（构造期 + rebindKeybindings）：leader 前缀键占用者
   * （生效前缀键列逐键查占用者——global.leader 自身不算，registry 单源；非 null =
   * 族禁用 + 装配位 fail-loud 呈报 leaderArmBlockedNotice）与可派发过滤形和弦表。
   * B4 既有律：前缀键被占则 leader 和弦整体不武装（占用者保其单键语义）；普通
   * 和弦不受占用影响。
   */
  private refreshChordTable(): void {
    this.leaderArmOccupant = this.keymap.leaderArmOccupant();
    this.chordTable = filterChordTable(
      this.keymap.chords,
      (actionId) => this.chordDispatchable(actionId),
      this.leaderArmOccupant !== null,
    );
  }

  /** leader 待续在场判（leader 前缀武装中——教学提示位与占用语义只认 leader 前缀；普通和弦不示菜单） */
  private leaderPending(): boolean {
    return this.leaderArmedUntilMs !== null && this.chordTable.prefixes.get(this.leaderArmedPrefix ?? '') === true;
  }

  /**
   * 输入上下文位集现算（R159——2026-12-03 TUI 对标 Codex 批 3a，07 §4.1 L253 翻档
   * 批注；对标 codex tui/src/keymap/chords.rs:46-60 KeymapContextSet）：routeEvent
   * 头每事件现算一次，供 ActionDef.when 可用性门（keymap.actionMatchesWhen）与
   * leader 上下文门消费——教学键七闸 / ctrl+g / ctrl+v 门 / leader 五闸自此单源
   * 收编（位名见 registry INPUT_CTX）。层⓪ 解除 leader 待续在位集现算之后发生
   * （LEADER_ARMED 位供门判——分支/arm 位本身读 leaderArmedUntilMs 锚）。
   */
  private inputContext(): InputContext {
    let ctx = INPUT_CTX.EDITOR | (this.editor.model.isEmpty() ? INPUT_CTX.DRAFT_EMPTY : 0);
    if (this.editor.isSearchingHistory()) ctx |= INPUT_CTX.SEARCHING_HISTORY;
    if (this.inputAsk !== null) ctx |= INPUT_CTX.INPUT_ASK;
    if (this.stack.size > 0) ctx |= INPUT_CTX.OVERLAY;
    if (this.popup.visible) ctx |= INPUT_CTX.POPUP;
    if (this.jobPanel.cursorActive) ctx |= INPUT_CTX.JOBS_CURSOR;
    if (this.leaderArmedUntilMs !== null) ctx |= INPUT_CTX.LEADER_ARMED;
    const modal = this.editor.modalMode;
    if (modal === 'normal') ctx |= INPUT_CTX.MODAL_NORMAL;
    else if (modal === 'insert') ctx |= INPUT_CTX.MODAL_INSERT;
    else if (modal === 'pending') ctx |= INPUT_CTX.MODAL_PENDING;
    if (this.progressBusy) ctx |= INPUT_CTX.BUSY;
    if (this.editor.hasPendingJump()) ctx |= INPUT_CTX.JUMP_PENDING;
    return ctx;
  }

  /**
   * leader 事件分诊单源（B4 + R159 ③ 翻档；Wave 8 R09 ① 和弦表入参）：头部
   * （层⓪——armed 分诊）与层③.4（arm 位）两调用位共用同一纯函数（keys/leader.ts
   * resolveLeaderIntent）。arm 门与分支门同为上下文门 leaderContextGate（无
   * overlay / 弹层 / input-ask / 回搜 / jump 待靶即可——去空稿闸与忙态闸，保留
   * 模态闸；`?` 速查门自此与 leader 分门）。
   */
  private leaderIntentFor(ev: import('../../engine/types.js').InputEvent, ctx: InputContext): LeaderIntent {
    const gatesOpen = leaderContextGate(ctx);
    return resolveLeaderIntent(
      {
        armedUntilMs: this.leaderArmedUntilMs,
        armedPrefix: this.leaderArmedPrefix,
        repressAtMs: this.leaderRepressAtMs,
        repressPending: this.leaderRepressPending,
      },
      ev,
      this.now(),
      { armGatesOpen: gatesOpen, branchGatesOpen: gatesOpen },
      this.chordTable,
    );
  }

  /**
   * leader 待续窗装排（B4）：锚 + 提示位翻待续态。Wave 8 R09 ①：窗时长按前缀分立——
   * **leader 前缀持久待续**（07 篇 L253「leader 前缀持久待续至完成或取消」；2026-12-04 随
   * 屏幕模型 B9 翻档：原 2 秒窗与窗到点退场定时器退役——锚取持久哨兵 `PERSISTENT_WINDOW_MS`、
   * 不装定时器，完成 / Esc 取消 / 非匹配键解除才收）；普通和弦 = `CHORD_WINDOW_MS`（1 秒）
   * 仍装窗到点退场定时器（armEscapeWindow 自愈形——不搬 ZCode 提示滞留 wart；重按重排——
   * 旧提示定时器先收再装，无重叠定时器；同步直出档无定时器——提示位由后续 syncFooterHint
   * 对账收敛）。已武装前缀随锚记入 leaderArmedPrefix。重按取消的连发识别位不在本处清
   * ——到得此处的武装恒为未待续态（层⓪ 对已武装态的处置要么消费返回、要么经
   * disarmLeaderWindow 清账后才透传下来），无陈位可清。
   */
  private armLeaderWindow(prefix: string): void {
    const windowMs = chordWindowMs(prefix, this.chordTable);
    const persistent = !Number.isFinite(windowMs); // leader 前缀持久哨兵
    this.leaderArmedPrefix = prefix;
    this.leaderArmedUntilMs = persistent ? windowMs : this.now() + windowMs;
    this.syncFooterHint(); // 提示位升待续态（缓存守——翻转才重建）
    if (persistent || this.scheduleFn === null) return;
    if (this.leaderHintHandle !== null) this.cancelFn(this.leaderHintHandle);
    // 窗界口径（冷读甲 g）：本定时器**到点即收**（now == armedUntilMs 恰点清锚，且帧内
    // 定时器先于输入处理）——resolveLeaderIntent 纯函数则是含端点判（nowMs <=
    // armedUntilMs 仍在窗内）。两处相差 1ms、用户不可感：定时器司提示退场 + 主动清账，
    // 纯函数司数学窗（陈锚惰性判的兜底半边）
    this.leaderHintHandle = this.scheduleFn(() => {
      this.leaderHintHandle = null;
      this.leaderArmedUntilMs = null; // 窗到点收锚（惰性窗判的主动清账半边）
      this.leaderArmedPrefix = null;
      this.syncFooterHint(); // 提示随窗退场（重建 footer 收分支菜单）
    }, windowMs);
  }

  /**
   * leader 待续窗收口（锚 + 提示定时器双清 + 提示位对账）：分支命中/取消/
   * 非匹配解除随手清账 / stop 定时器全收面 / suspend 复起陈窗不续。幂等
   * ——未装窗调用零副作用（syncFooterHint 缓存短路）。
   */
  private disarmLeaderWindow(): void {
    this.leaderArmedUntilMs = null;
    this.leaderArmedPrefix = null;
    this.clearLeaderRepress(); // D6：重按取消的节拍基准 / 待确认位 / 提交定时器同收
    if (this.leaderHintHandle !== null) {
      this.cancelFn(this.leaderHintHandle);
      this.leaderHintHandle = null;
    }
    this.syncFooterHint();
  }

  /**
   * D6 重按取消的连发识别位清账（节拍基准 + 待确认位 + 提交定时器）——待续位收口的
   * 单一出口 disarmLeaderWindow 调用（武装位不清：到得武装的恒为未待续态）；幂等。
   */
  private clearLeaderRepress(): void {
    this.leaderRepressAtMs = null;
    this.leaderRepressPending = false;
    if (this.leaderRepressHandle !== null) {
      this.cancelFn(this.leaderRepressHandle);
      this.leaderRepressHandle = null;
    }
  }

  /**
   * leader 待续中同键再按的落账（D6——层⓪ 消费该键后调用；07 篇 L253 D6 落码补充注）：
   * - `stream === false` 孤立再按：入「取消待确认」——待续与提示维持，装提交定时器
   *   （`REPRESS_CONFIRM_MS` 到点仍待确认 → 取消成立，收提示与锚）；窗内他键先到由
   *   纯函数结算（disarm——取消先成立、该键按未待续照常处理）；
   * - `stream === true` 节拍窗内再现同键 = 按住前缀键的自动重复流：待确认位撤、提交
   *   定时器收，待续维持（按住前缀键不改变待续态）；节拍基准随每击顺延。
   * 同步直出档（schedule 未注入）无定时器——孤立再按即时提交取消（无连发识别）。
   */
  private noteLeaderRepress(stream: boolean): void {
    this.leaderRepressAtMs = this.now();
    if (stream) {
      if (this.leaderRepressHandle !== null) {
        this.cancelFn(this.leaderRepressHandle);
        this.leaderRepressHandle = null;
      }
      this.leaderRepressPending = false;
      return;
    }
    this.leaderRepressPending = true;
    if (this.scheduleFn === null) {
      this.disarmLeaderWindow();
      return;
    }
    if (this.leaderRepressHandle !== null) this.cancelFn(this.leaderRepressHandle);
    this.leaderRepressHandle = this.scheduleFn(() => {
      this.leaderRepressHandle = null;
      // 节拍窗内无同键后继——孤立再按的取消成立（陈定时器防御：位已撤即零动作）
      if (this.leaderRepressPending) this.disarmLeaderWindow();
    }, REPRESS_CONFIRM_MS);
  }

  /**
   * 副屏 / 全屏覆盖层开层单源（R158——首轮冷读乙路 F4；07 篇 L245 落码勘正注 ④）：编排层
   * 先收 `?` 速查再交驱动。inline 的 `openFull` 挂起主屏、经挂起钩（onDriverSuspended）收速查；
   * owned 的 `openFull` 是同屏换根、不挂起主屏、不经挂起钩——直开路须在编排侧前置收口，
   * 两模式同形（副屏期均收速查——视图拥有完整键面，速查不得压在其下残留）。全部
   * `driver.openFull` 调用位经此（整屏页面族——五枚设置选择器自 2026-12-13 设置选择器贴底化批
   * 起不再经此，统一走 `openPicker` 底部视图栈入栈；closeShortcuts 幂等——重复调用零副作用）。
   */
  private openFullView(view: OverlayContent): FullOverlayHandle | null {
    this.flushPacerAndCompletePending(); // 通用排空（07 §4.1 L220 ④）：切换视图 / 开面板前排空
    this.closeShortcuts();
    return this.driver.openFull(view);
  }

  /* ---------------- `?` 速查覆盖层（R158——07 篇 L245 3d 规范先行，设计稿 §4 条目 3 / §10 B9） ---------------- */

  /** 速查覆盖层在场判（渲染量高门——renderFixed 每帧读；件缺席即不在场） */
  private shortcutsVisible(): boolean {
    return this.shortcutsOpen && this.shortcutsOverlay !== null;
  }

  /** 速查覆盖层在场观测面（测试与装配诊断——只读） */
  get isShortcutsOpen(): boolean {
    return this.shortcutsVisible();
  }

  /** 速查想占行数（renderFixed 量高输入——不在场恒 0） */
  private shortcutsWanted(columns: number): number {
    const overlay = this.shortcutsOpen ? this.shortcutsOverlay : null;
    return overlay === null ? 0 : overlay.measure(columns);
  }

  /**
   * 开速查（R158 ② 行集每次打开现算）：键位册生效键集（R152 改键后重开自动跟随）+ 忙态
   * （「发送／追加输入」「中断／退出」双态标签）+ leader 和弦（可派发过滤形 `chordTable`——
   * 柄缺席的分支不入行集，与路由消费同源）；底行命令每次现取（装配柄——命令未注册不出）。
   */
  private openShortcuts(): void {
    this.flushPacerAndCompletePending(); // 通用排空（07 §4.1 L220 ④）：开速查面板前排空
    this.shortcutsOverlay = this.buildShortcutsOverlay();
    this.shortcutsOpen = true;
    this.syncFooterHint(); // 教学槽换关闭提示
    this.touchFixed(); // 固定区重建（shortcuts 段入布局）
  }

  /**
   * 速查覆盖层现算（R158 ②——行集每次现算：键位册生效键集 + 忙态 + 可派发过滤形和弦表的
   * leader 和弦 + 底行命令）。开速查与在场期忙闲重算两处调用；同时记下所取忙闲态
   * （`shortcutsBusy`——syncShortcutsBusy 的对账基准）。
   */
  private buildShortcutsOverlay(): ShortcutsOverlay {
    const isBusy = this.taskLine.isBusy;
    this.shortcutsBusy = isBusy;
    const chords: ShortcutChord[] = [];
    for (const leader of this.keymap.leaderKeys()) {
      const under = this.chordTable.completions.get(leader);
      if (under === undefined) continue;
      for (const [completion, actionId] of under) chords.push({ binding: `${leader} ${completion}`, actionId });
    }
    const footerCommand = this.shortcutsFooterCommand?.() ?? null;
    return new ShortcutsOverlay({
      groups: buildShortcutGroups({ actions: this.keymap.actions, chords, isBusy }),
      theme: this.theme,
      // 底行只在命令已注册时出（不指路未落地命令）
      ...(footerCommand ? { footer: { command: `/${footerCommand}`, tail: ' 自定义' } } : {}),
    });
  }

  /**
   * 速查在场期忙闲对账（首轮冷读甲路 F1；07 篇 L245 落码勘正注 ①）：任务起停后双态标签
   * （发送／追加输入、退出／中断、排队）须如实——忙闲态较行集现算时有变即按新态重建
   * 行集（速查不收、开关位不变；对偶 codex `shortcut_overlay.rs` `bindings(props)` 每帧读
   * `is_task_running`）。renderFixed 帧首先调一次——同一帧内量高与直渲取同一行集。
   */
  private syncShortcutsBusy(): void {
    if (!this.shortcutsVisible() || this.shortcutsBusy === this.taskLine.isBusy) return;
    this.shortcutsOverlay = this.buildShortcutsOverlay();
  }

  /** 收速查（幂等——未开零副作用；教学槽与固定区同拍对账） */
  private closeShortcuts(): void {
    if (!this.shortcutsOpen) return;
    this.shortcutsOpen = false;
    this.shortcutsOverlay = null;
    this.syncFooterHint();
    this.touchFixed();
  }

  /** `?` 翻转（已开即收、未开即开——对偶 codex toggle_shortcut_mode） */
  private toggleShortcuts(): void {
    if (this.shortcutsOpen) this.closeShortcuts();
    else this.openShortcuts();
  }

  /**
   * 速查翻转键命中判（R161 ③ 真绑定可配——`global.help` 单键两轨：key 路 actionMatches
   * 〔kitty 轨 shift+/ 形与非单字符改绑如 f1〕、text 路按 keyText 首键比对〔覆盖后随动〕；
   * 和弦串 ctrl+x h 恒不命中——归 leader 分支 h 开 /help 副屏）。门 = 册 when
   * （helpShortcutGate——空稿 + 无模态面；R158 ① 起不看任务运行态）：两轨同门——速查是
   * composer 上方的空稿参考面（对偶 codex `is_empty()`），改绑为功能键同样守空稿门
   * （可带稿开的全量 /help 副屏另有入口：/help 命令与 leader h）。
   */
  private shortcutsToggleIntent(ev: import('../../engine/types.js').InputEvent, ctx: InputContext): boolean {
    const helpKey = this.keymap.keyText('global.help');
    if (helpKey === '') return false;
    if (ev.kind === 'key' && ev.phase === 'press' && this.keymap.actionMatches(ev, 'global.help')) {
      return this.keymap.actionAvailable('global.help', ctx);
    }
    return (
      ev.kind === 'text' &&
      helpKey.length === 1 &&
      ev.text === helpKey &&
      this.keymap.actionAvailable('global.help', ctx)
    );
  }

  /**
   * 事件路由四层（07 §4.3 拦截链序）。
   * 层⓪ leader 待续态分诊（B4——2026-10-05 ZCode TUI 对标批）：armed 态对
   * 每输入事件先判——分支字母命中即消费（字母不入稿）、escape 取消即消费、
   * 其余任意事件解除 + 透传（吞零键——层①②③先消费的键也在此解除，待续
   * 态不滞留成陈态）；arm 意图在此不消费（归层③.4——模态期间不 arm 的
   * 结构位）；
   * 层① 全局键先于 overlay：ctrl+c 六步分诊序（R26——2026-12-02 TUI 对标
   * Codex 批，07 §4.1 L252 翻档注，见 handleInterruptKey）；ctrl+d 两态
   * （R26——07 §4.1 L253 翻档注：浮层在场让路、非空稿透传编辑器删后一字、
   * 空稿且无浮层直退；2026-10-05 ZCode 对标批「防误退两步序」自此退役）；
   * 层② overlay 模态独占（未消费键不穿透）；层③ 补全弹层非模态穿透；
   * 层③.4 leader arm 位（B4——ctrl+x 五闸入待续态，见下点位注）；
   * 层④ 编辑器（未消费键终局丢弃——escape 等无全局绑定）。
   */
  private routeEvent(ev: import('../../engine/types.js').InputEvent): void {
    // R91 ② 关闭期反馈：退出已成立（run 已在 abort 路上），期间按键全吞（含 ctrl+c / ctrl+d 再击）
    if (this.shuttingDown) return;
    // R159：上下文位集头部现算一次（when 门与 leader 上下文门的输入——层③.5 消费）
    const ctx = this.inputContext();
    // `?` 速查收起律（R158——对偶 codex reset_mode_after_activity：composer 活动即收）：速查在场时
    // 任何用户输入意图（按键 / 文本 / 粘贴 / IME 提交——release 相与鼠标非新意图、不计）都收起
    // 速查，翻转键除外（层③.7 toggle——已开即收）。裸 escape 与 ctrl+c（global.interrupt 键集）
    // 只收速查并消费：对偶 close_hint「esc 关闭」；ctrl+c 同律——闲态空稿的 ctrl+c 是直接退出
    // （R26 ⑥ 无二次确认），「收速查后照常走」会令想关速查的一击退出应用；打断归收起后的下一击
    // （与 R159 ④「待续中 Esc 取消、打断归下一击」同构）。其余键收速查后照常下传（输入不丢
    // ——首字入稿、动作键照常派发）。
    if (this.shortcutsVisible() && isUserIntentEvent(ev)) {
      if (ev.kind === 'key' && this.keymap.actionMatches(ev, 'global.interrupt')) {
        this.closeShortcuts();
        return;
      }
      if (!this.shortcutsToggleIntent(ev, ctx)) this.closeShortcuts();
    }
    // R10 esc esc prime 解除（codex app/input.rs:779「任何非 Esc 键取消 prime」同律）：
    // 非 Esc 键按下 / 文本 / 鼠标事件即解除——Esc 本键归 escape 三分诊内的
    // handleBacktrackEscape（prime / 二击）；release 相不解除（键松开非新意图）
    if (this.backtrackPrimed && !(ev.kind === 'key' && keyEventToBinding(ev) === 'escape')) this.disarmBacktrack();
    // 层⓪ leader 待续态分诊（B4；Wave 8 R09 ① 和弦完成路）：leader 族激活
    //（柄在场 + leader 前缀键未被占用）或普通和弦在册才参与（chordTable 消费形）。
    // followup 完成派发走本件分发表（thinking / tools / copy / open-transcript /
    // model-cycle 等与单键路同一表——dispatchShortcutAction）；命令分支（jobs / model /
    // help）复用装配柄（命令 dispatch 单源——backend 不自持面板路由）；合并游程
    // 余字素补入稿（jump 待靶态同律——不随完成键丢字）
    if (this.chordTable.prefixes.size > 0) {
      const intent = this.leaderIntentFor(ev, ctx);
      if (intent.kind === 'followup') {
        this.disarmLeaderWindow(); // 完成键命中随手收窗
        if (intent.rest !== '') {
          this.editor.model.insertText(intent.rest); // 余字素入稿（'bm' 合并形）
          this.touchFixed();
        }
        this.dispatchChordCompletion(intent.actionId, ctx);
        return;
      }
      if (intent.kind === 'cancel') {
        this.disarmLeaderWindow(); // escape 取消 / 重按另一 leader 键取消——消费
        return;
      }
      if (intent.kind === 'repress') {
        // D6 重按取消：同键再按——消费；孤立再按入取消待确认（节拍窗内无后继即取消），
        // 节拍窗内再现同键判按住自动重复流（待续维持）
        this.noteLeaderRepress(intent.stream);
        return;
      }
      if (intent.kind === 'disarm') this.disarmLeaderWindow(); // 解除 + 透传（吞零键——含取消待确认位先结算）
      // 'arm' / 'none' 透传——arm 归层③.4（模态期间不 arm 结构位）
    }
    // R94 空栈期视图过渡激活键守卫（07 §4.1 L252；丙 B1 a/c + 二轮甲 #2 勘正）：提至层①
    // Esc 分诊之前，确保 select/confirm/input-ask 按 Esc/Enter 结算后 1s 内连发既不误取消紧接
    // 的 input-ask、也不在忙态误触发 onInterrupt；ctrl+c 永不受守卫影响（ActivationKeyGuard
    // 内置放行）。空栈期无论主聊天编辑器还是 input-ask 均属文本输入态，恒启 controlKeysOnly
    // （仅护 enter/escape 控制键），避免 confirm('y') / approval('y') / select('q') 后 1s 内
    // 主输入框或应答框吞合法可打印首字（连续压入模态面板时 stack.size > 0，仍由层②完整护单字符键）。
    if (this.stack.size === 0 && this.stack.consumeTransitionGuard(ev, { controlKeysOnly: true })) {
      this.touchFixed();
      return;
    }
    // 层① 全局键经键位注册表解析（批 10i R5——册单源取代硬编码判键；浮层
    // 让路/草稿分诊留在路由层：册只管键匹配、分层消解归层序——不可覆盖动作
    // 无用户改键面）。
    if (ev.kind === 'key' && ev.phase === 'press') {
      if (this.keymap.actionMatches(ev, 'global.interrupt')) {
        const isEscape = keyEventToBinding(ev) === 'escape';
        // B6 首轮冷读甲路 B-1（阻断）——取等价于 inline 的所有权模型：inline 下 `AltScreenHost.open`
        // 后副屏输入直达 `content.handleEvent`（面板自处理 ctrl+c——R157 只读 viewer 族「收屏不打断」），
        // owned 下输入经本路由、层① 先于层②：ctrl+c 若不在此让路即被 handleInterruptKey ③「模态不处理」
        // 直通落成 onQuit / onInterrupt（闲态退应用、忙态打断在飞 run，面板留在屏上）。栈顶为 full 视图
        // （R-d——owned 同屏换根的入栈形）时层① 让路：ctrl+c 与 escape 先交栈顶面板 handleEvent 自决
        // （关层或忽略；忽略亦止于层② 模态独占——栈非空恒返 true，不穿透、不得落成退出 / 中断）。
        // inline 下 full 视图不入栈，本判恒 false——逐字节等价。落点取 (a) 路由层让路而非 (b) 包装层
        // onInterruptKey 转喂：(b) 的钩无事件入参、且 handleInterruptKey ③ 对非审批面板返 'handled'
        // 即「取消后中断」——忙态仍会 onInterrupt，与裁定相悖；escape 亦到不了 ③（非空栈已让路）
        if (this.stack.topPresentation() === 'full') {
          // 让路——ctrl+c / escape 落层② 栈顶面板（R94 守卫对 ctrl+c 永放行）
        } else if (isEscape) {
          // escape 三分诊（界面美化役批 2 接线让路 + 批6 光标收场位——本批
          // 不动）：浮层在场 → 让路收屏（不穿透打断）；任务段光标态在场 →
          // 收光标（导航模式退出优先于打断——收场非打断意图）；回搜态 → 收搜
          // 还原草稿（挖掘 31 轮 [3]——含忙态，忙期回搜备稿是正态）；闲态 →
          // 丢弃（透传编辑器终局丢弃）；忙态 → 打断。退避窗内 escape 同走打断
          if (this.stack.size > 0 || this.popup.visible) {
            // 让路（落层② overlay / 层③ 弹层收屏——不吃中断）
          } else if (this.inputAsk !== null) {
            // R62 同步单问 Esc 两全定案（07 §4.1 L219 / L253）：取消应答回保守值 ''
            // 并触发 R37 半截输入回收（不中断回合、不设开关，与 R143 同律）；
            // R94（丙 B1 b）：Esc 结算应答窗时武装 1s 过渡守卫，防连发 Esc 误取消紧接
            // input-ask 或在忙态误触发 onInterrupt
            this.stack.armViewTransitionGuard('escape');
            this.cancelActiveInputAsk();
            this.touchFixed();
            return;
          } else if (this.editor.model.isBashMode() && this.editor.model.isBodyEmpty()) {
            // R64：bash 态空稿 Esc 退出态（07 §4.1 L362——排在 escape 分诊之前，
            // R26 ctrl+c 序不涉；codex chat_composer.rs:3664-3671）
            this.editor.model.exitBashMode();
            this.touchFixed();
            return;
          } else if (this.editor.modalMode === 'insert' || this.editor.modalMode === 'pending') {
            // R58：vim insert / pending 态让路给层④编辑器（Esc 先退回 normal，不触发中断或重提）
          } else if (this.clearJobsCursor()) {
            // 后台任务段光标态在场——escape 收光标即消费（清后态——丁 N-1 补 return 防止穿透）
            return;
          } else if (
            !this.editor.isSearchingHistory() &&
            (this.taskLine.isBusy || this.pendingMessageEnd !== null || this.pendingAgentEndCompleted !== null)
          ) {
            this.flushPacerAndCompletePending(); // 通用排空（07 §4.1 L220 ④）：Esc 忙态打断先全排
            this.disarmBacktrack(); // 忙态 Esc = 打断（或重提）——prime 态解除
            // 排空后若挂起的 agent_end(completed) 已将本轮自然落位归闲且无在场压缩，
            // 仅消费本次按键，不再向已完成 run 误发中断或触发转向重提假提示（与 Ctrl+C 同律）
            if (!this.taskLine.isBusy && !this.compactionRecords.has(this.sessionId)) return;
            const liveGroups = this.readQueueGroups();
            const hasSteer = liveGroups !== null && liveGroups.steer.length > 0;
            if (hasSteer && this.onInterruptAndResubmit !== undefined) {
              const started = this.onInterruptAndResubmit(this.sessionId);
              if (started !== false) {
                this.resubmitHintActive = true;
                this.notify('已中断当前回复，将立即发送在队转向消息', { level: 'info' });
                this.touchFixed();
                return;
              }
            }
            this.onInterrupt?.(this.sessionId);
            return;
          } else if (this.handleBacktrackEscape()) {
            return; // 闲态空稿 Esc：R10 esc esc 回溯 prime / 二击（已收口）
          }
        } else {
          // ctrl+c 六步分诊序（R26）——返回 true = 本键已收口（不再下行）
          if (this.handleInterruptKey()) return;
        }
      }
      // ctrl+d 两态（R26——2026-12-02 TUI 对标 Codex 批，07 §4.1 L253 翻档注；
      // 对标 codex tui/src/chatwidget/interaction.rs:756-766 + bottom_pane/
      // chat_composer.rs:3724-3733）：①浮层在场 = 让路（不变——透传浮层，
      // 面板族自持「先收屏再转 onQuit」）；②非空稿 = 层① 不消费透传编辑器
      // editor.delete-forward 键路（删后一字——ctrl+d 缺省双绑的另一腿自此
      // 真可达）；③空稿 + 无浮层 = 直退。清稿职能归 ctrl+c（见上）。
      // global.quit 不可覆盖位语义不变（册面零动）。
      if (this.keymap.actionMatches(ev, 'global.quit')) {
        if (this.stack.size > 0) {
          // ① 让路：浮层模态先消费（ctrl+d 归面板——不在此退）
        } else if (this.editor.model.isEmpty()) {
          // ③ 空稿退出腿（R91 ①②：先排空再过运行中任务退出确认）
          this.flushPacerAndCompletePending();
          this.requestQuit(physicalKeyOfEvent(ev) ?? undefined);
          return;
        }
        // ② 非空稿——透传（落层④ 编辑器 delete-forward）
      }
      // 真挂起（挖掘 41 轮件 III）：ctrl+z SIGTSTP 交终端给 shell——SIGCONT
      // 复起（fire-and-forget 异步链，handler 内 resumeFromShell）。win32
      // 键消费不生效（suspendToShell 平台守卫早退）；浮层在场不拦——挂起
      // 编舞先出屏，复起重画浮层按行集重建（与 resize 同形）
      if (this.keymap.actionMatches(ev, 'global.suspend')) {
        void this.suspendToShell();
        return;
      }
    }
    // 转录交互层（B6——设计稿 §5.1 插层之二，owned 全屏独有；横幅层〔B9〕之后、层②之前）：
    // 流式节拍律批②专属分诊（07 §4.1 L220 ④）：正常流式期翻页锁定锚位、不触发 flushAll()；
    // 仅在 message_end 挂起短收尾态下先排空定稿再翻页。
    if (
      this.driver.geometry.ownsScreen &&
      this.stack.size === 0 &&
      this.driver.handleTranscriptKey !== undefined &&
      this.transcriptLayerTakesKey(ev)
    ) {
      if (this.pacer.inTailDrain || this.pendingMessageEnd !== null) {
        this.flushPacerAndCompletePending();
        // 同步落帧将定稿行集与固定区布局送入 OwnedDriver，避免 handleTranscriptKey 读旧流式槽快照致翻页失效或跳锚
        this.flush();
      }
      if (this.driver.handleTranscriptKey(ev)) {
        this.syncFooterHint();
        this.touchFixed();
        return;
      }
    }
    // 主屏 overlay 栈吃键即返——补帧对齐副屏路（mp-5 家族修同形）：SelectPanel
    // 光标/滚动窗随键变更，不补帧则闲态零帧源（tick 有 busy 闸）光标纹丝不动、
    // busy 态迟滞 ≤100ms；与弹层路 touchFixed/副屏路无条件请帧对称
    if (this.stack.routeEvent(ev)) {
      this.touchFixed(); // 面板态变更（光标/勾选/翻页）——固定区重建
      return;
    }
    // 弹层键路门（挖掘 29 轮件 5——与渲染门同源）：popupFrameRows 是上帧
    // budget.popup 的缓存——极矮屏梯牺牲位（渲染缺席）不吃键，透传编辑器
    if (this.popupFrameRows > 0 && this.popup.visible && this.popup.handleEvent(ev)) {
      this.touchFixed(); // 弹层高亮/隐层——固定区重建
      return;
    }
    // 层③.4 leader arm 位（B4 + R159 ③ 上下文门翻档；Wave 8 R09 ① 前缀键取和弦表）：
    // leader 前缀键（缺省 ctrl+x——可配）或普通和弦前缀键经上下文门（无 overlay /
    // 弹层 / input-ask / 回搜 / 待靶即可 arm——不看草稿空否与任务运行态）入待续态。
    // 插入位结构性保「模态期间不 arm」：overlay/弹层先消费的键到不了此（门判与
    // 层序各执一半——双保险）；门不开透传编辑器（无绑定终局丢弃——零打扰）。待续中
    // 再按前缀键已在层⓪ 处置（leader 重按 = 取消——D6；普通和弦重按 / 换装前缀 = 解除）
    // ——此处恒为未待续，全新装窗。leader 族未激活
    //（柄缺席 / 前缀键被占）时 chordTable 已剔除 leader 和弦——leader 前缀不武装
    const armIntent = this.chordTable.prefixes.size > 0 ? this.leaderIntentFor(ev, ctx) : null;
    if (armIntent?.kind === 'arm') {
      this.armLeaderWindow(armIntent.prefix);
      return;
    }
    // 层③.5 应用动作键（批 10i——思考块/工具卡会话级折叠展开；overlay 模态
    // 已在上层独占、补全弹层未消费才达此）。Wave 8 R154/R09：单键路与和弦完成路
    // 共用 dispatchShortcutAction 分发表（键命中 ∧ 门开 ∧ 处理柄在场才消费——返 false =
    // 柄缺席 / 门闭 → 透传编辑器〔无绑定归终局丢弃〕不劫键不炸）；新席 ctrl+o =
    // global.copy-response（复制最近一条回复）、ctrl+t = global.open-transcript
    //（转录回看器——沿 /history 开合入口）。模型循环（3a 起无缺省键）与档位模式循环
    // 两向同层入册；带 when 门的动作经 actionAvailable（R159 单源收编，ctx 头部现算）
    if (ev.kind === 'key' && ev.phase === 'press') {
      for (const actionId of SHORTCUT_ACTION_IDS) {
        if (this.keymap.actionMatches(ev, actionId) && this.dispatchShortcutAction(actionId, ctx)) return;
      }
      // 外部编辑器（挖掘 31 轮 [9]——ctrl+g 挂起交出形）：应答窗 / 回搜态让位归册
      // when 门（R159 单源——noModalSurface：input-ask 应答车期稿位属应答车道、
      // 回搜态稿位被预览占据，挖掘 31 轮 [3] / 32 轮修）；在飞位防重入（异步编舞期
      // 同键再按零响应）；编舞与三态分诊在 openExternalEditor（suspendMain + raw
      // 复先验交子进程 + resumeMain）
      if (!this.externalEditorInFlight && this.keymap.actionMatchesWhen(ev, 'editor.external-edit', ctx)) {
        void this.openExternalEditor();
        return;
      }
      // 剪贴板图片直贴（TUI 剪贴板图片直贴批——ctrl+v / ctrl+alt+v）：读链+受理缝双在
      // 场才劫键（缺席透传编辑器——无绑定归终局丢弃，seam 关 = 功能关）；应答窗 /
      // 回搜态让位归册 when 门（R159 单源）；在飞位防重入（异步读期同键再按零响应）。
      // 异步读不阻塞编辑器——回执期入稿（四静默形零弹错零入稿）
      if (
        !this.externalEditorInFlight &&
        !this.pasteImageInFlight &&
        this.clipboardImageReader !== undefined &&
        this.imageIntake !== undefined &&
        this.keymap.actionMatchesWhen(ev, 'editor.paste-image', ctx)
      ) {
        this.handlePasteImageKey();
        return;
      }
      // 后台任务段光标翻页态（界面美化役批6——UX 批6 B 件）：alt+↑/↓ 段内
      // 移动光标（直达判形）；jobs 段在场且有行才劫（空段/注入缺席透传——
      // 既有键语义零扰动）；enter 光标激活期开 /jobs 副屏定位在选任务（未激活
      // 不劫——提交语义零扰动；开屏失败〔副屏已占〕清光标消费不透传）。
      // alt+↑ 双语义窗分割（挖掘 47 轮件 A 键位裁决）：光标未激活时让位编辑器
      // （弹回排队末条 editor.queue-edit-last 在册——弹回可用窗 = jobs 无行 ||
      // 光标未激活）；alt+↓ 恒劫持（首按激活光标现状保留）。input-ask
      // 应答窗闸（挖掘 26 轮 [5]——「?」教学键 teachingGatesOpen 同款门）：
      // 应答期编辑器作应答车接管提交首序，enter 属应答车道——alt+↑/↓ 与
      // enter 两劫持腿皆让位
      if (this.jobsSource !== undefined && this.jobPanel.hasRows && this.inputAsk === null) {
        const isAltUp = ev.alt && !ev.ctrl && !ev.shift && !ev.meta && ev.key === 'up';
        const isAltDown = ev.alt && !ev.ctrl && !ev.shift && !ev.meta && ev.key === 'down';
        if (isAltDown || (isAltUp && this.jobPanel.cursorActive)) {
          this.jobPanel.moveCursor(isAltUp ? -1 : 1);
          this.touchFixed();
          return;
        }
        if (
          !ev.alt &&
          !ev.ctrl &&
          !ev.shift &&
          !ev.meta &&
          ev.key === 'enter' &&
          this.jobPanel.cursorActive &&
          !this.editor.isSearchingHistory() // 回搜期 enter 归编辑器采编（挖掘 32 轮——搜索态让位守卫族）
        ) {
          const selectedId = this.jobPanel.selectedId;
          const opened = selectedId !== null && this.openJobs(selectedId);
          if (!opened) this.clearJobsCursor();
          return;
        }
      }
    }
    // 层③.7 `?` 速查翻转键（V-3 注⑦④ 教学键；R161 ③ 真绑定可配；R158 起单键翻转速查
    // 覆盖层——全量命令册归 /help 副屏与 leader 分支 h）：可打印键走 text 事件（引擎地面态恒产
    // text——key 路不命中），text 路按 keyText('global.help') 首键比对（覆盖后随动——改绑 f1
    // 等非单字符键后此路不命中，走 key 路 actionMatches〔kitty 轨 shift+/ 形同〕）。门 = 册 when
    // （helpShortcutGate——空稿 + 无模态面，不看任务运行态；R159 起与 leader 上下文门分门）
    // ——任一不满足透传编辑器（'?' 作普通字符入稿）。
    if (this.shortcutsToggleIntent(ev, ctx)) {
      this.toggleShortcuts();
      return;
    }
    // 空态引导等回声预置（07 §4.1 空转写态注落码定值）：非 '/' 起草稿的提交
    // 键在编辑器清稿**前**置位——清稿的 change 事件先于 onSubmit 到达，事后
    // 置位拦不住零块空稿瞬间的引导闪现帧。此处只辖裸 enter（R25 ③ 起修饰形
    // Enter 属换行键集不提交——alt 不再放行）；Tab 提交键的预置在
    // handleQueueKey 闭包内（键序分派归闭包、预置随提交同拍）；应答窗
    //（inputAsk）的 enter 是收窗非提交，回搜态（挖掘 31 轮 [3]）enter 是采编
    // 预览非提交——两窗由 presetAwaitingEcho 内闸排除
    if (
      ev.kind === 'key' &&
      ev.phase === 'press' &&
      ev.key === 'enter' &&
      !ev.ctrl &&
      !ev.alt &&
      !ev.shift &&
      !ev.meta
    ) {
      this.presetAwaitingEcho();
    }
    // 粘贴路径变体面（39 轮 normalize_pasted_path——TUI 剪贴板图片直贴批）：
    // bracketed paste 文本恰为图片绝对路径/file:// URL 且文件在场（四族扩展名
    // + 5MiB 帽预检 + 受理链铸形）→ 转附件占位（与 ctrl+v 路同受理链同入稿形
    // 单源）；一切拒形（非路径/非四族/文件缺席/超帽/受理拒）静默回退原文本
    // 粘贴——旧粘贴行为零漂移。ask 应答窗让位（应答可能是路径文本本体——劫走
    // 即污染应答稿）；回搜态让位（query 输入面——搜索态守卫族）
    if (
      ev.kind === 'paste' &&
      this.inputAsk === null &&
      !this.editor.isSearchingHistory() &&
      this.imageIntake !== undefined &&
      this.tryPasteImagePath(ev.text)
    ) {
      return;
    }
    // 开搜转移检测（挖掘 31 轮 [3]）：层④调用前后搜态对照——开搜瞬间撤补全
    // 防抖窗与弹层（弹层锚在草稿前缀，搜索态稿件被预览占据锚即失效）
    const wasSearching = this.editor.isSearchingHistory();
    // R146 打字活动追踪：主编辑器期（无 inputAsk 且无 overlay）收到活动键即刷新时间戳并重排延后定时器
    if (this.inputAsk === null && this.stack.size === 0 && this.isComposerActivityEvent(ev)) {
      this.lastComposerActivityAt = this.now();
      if (this.delayedApprovals.length > 0 && !this.isStreamingActive()) {
        this.scheduleDelayedApprovalCheck(APPROVAL_PROMPT_TYPING_IDLE_DELAY);
      }
    }
    if (this.editor.handleEvent(ev)) {
      if (!wasSearching && this.editor.isSearchingHistory()) {
        this.autocompleteCompleter.cancel();
        this.popup.applyResult(null);
      } else if (wasSearching && !this.editor.isSearchingHistory()) {
        // R64 + 暂存图归属律：回搜采编不发 change 帧——在此同步离场清账与 footer shell 态
        this.reconcileYieldExitStagedImages();
        this.syncShellMode();
      }
      this.touchFixed();
    } // 稿件变更对账走 handleEditorChange 单源锚
  }

  /**
   * ctrl+c 六步分诊序（R26——2026-12-02 TUI 对标 Codex 批，07 §4.1 L252 翻档注；
   * 对标 codex tui/src/bottom_pane/mod.rs:1059-1096 on_ctrl_c + chatwidget/
   * interaction.rs:674-738：bottom_pane 返 Handled 即 return 不 Interrupt）。
   * ① 警告视图先收——berry 无对位（瞬时行非视图、无收面）——空转；
   * ② 问题卡（input-ask 应答车——规范「ask 队列三件」之 input；select/confirm
   *    挂栈归③同语义）：备注稿非空时首击先清备注稿（Handled、问仍在身——
   *    codex request_user_input/mod.rs:1459-1478 / async_questions/input.rs:266-277
   *    焦点备注稿位）；稿空 = 取消提问（保守值 '' 收场）后发 interrupt；仅在
   *    视图栈为空时先于模态（codex view_stack.is_empty 门——栈上有面板时面板先）；
   * ③ 视图栈顶模态先消费（OverlayContent.onInterruptKey 结算钩——消费即结算
   *    在身 ask，04 §9「审批在身挂死」禁区不破）：审批面板 = 当前 ask 以
   *    cancelled 收场 + 清审批类等待位（问题卡条目不动）+ 关面板、**不发中断**
   *    （run 不中断——codex approval_overlay.rs:618-622）；select / confirm
   *    面板 = 保守值收场 + 发中断（问题卡语义）；钩返 not-handled / 缺席 =
   *    模态不处理 → 直通 ⑥（不清稿不弹）；
   * ④ 取消历史回搜态（还原草稿——codex cancel_history_search；vim 搜索 berry
   *    无对位）；
   * ⑤ 稿非空 = 清稿并入输入史（↑ 可召回、可撤销；无可见回执）——任务运行中
   *    亦同、不中断（codex clear_composer_for_ctrl_c + interaction.rs Handled 即
   *    return）；
   * ⑥ 稿空：忙态 = 打断在飞 run；闲态 = 直接请求退出（无二次确认——codex
   *    DOUBLE_PRESS_QUIT_SHORTCUT_ENABLED = false）。
   * 「打断永可达」兑现形 = 草稿非空时首击清稿、次击必达中断。返回 true = 本键
   * 已收口（不再下行）。编辑器在应答车稿窗态时 ctrl+c 的射程随此序。
   */
  private handleInterruptKey(): boolean {
    // ② 问题卡：input-ask 应答车（视图栈为空时先于模态）
    if (this.inputAsk !== null && this.stack.size === 0) {
      if (!this.editor.model.isEmpty()) {
        // 备注稿非空：首击先清备注稿（不走入史——应答稿非提交；setText 路
        // undo 一步可回）；弹层在应答期本就抑制，撤窗是对称防御位
        this.editor.setText('');
        this.stagedImages = []; // 暂存图同笔让位（应答车贴图路让位位对称——56 轮闸 P2）
        this.autocompleteCompleter.cancel();
        this.popup.applyResult(null);
        this.touchFixed();
        return true;
      }
      // 稿空：取消提问（激活态 abort 同路——保守值 '' + FIFO 接续）后先排空再发中断
      this.flushPacerAndCompletePending();
      this.cancelActiveInputAsk();
      this.onInterrupt?.(this.sessionId);
      this.touchFixed();
      return true;
    }
    // ③ 视图栈顶模态先消费
    if (this.stack.size > 0) {
      const top = this.stack.contents[this.stack.size - 1]!;
      // 按栈顶实体精准比对 ask 归属（PR-B 甲路 N1）：仅栈顶恰为 ask 问题卡（select / confirm）
      // 时取消后才发中断；审批面板与普通选择器 / 居中确认框（非 ask 族）ctrl+c 只退回原会话（R26）
      const topAskOwner = this.askLayerOwner?.content === top ? this.askLayerOwner : null;
      const isApproval = topAskOwner?.kind === 'approval';
      const isQuestionAsk = topAskOwner?.kind === 'question';
      // 审批件：先清本会话等待位与延后队列中的审批类条目——关层扫队不把本会话排队审批顶上屏；
      // R143 ④：有排队件被清空时写「⏹ 已取消审批（含排队 N 件）」瞬时行（与 esc 同路）
      if (isApproval) {
        const cleared = this.cancelQueuedApprovals(topAskOwner.sessionId ?? this.sessionId);
        if (cleared > 0) {
          this.appendTransientLine(`⏹ 已取消审批（含排队 ${cleared} 件）`, { persist: true });
        }
      }
      const outcome = top.onInterruptKey?.() ?? 'not-handled';
      // 非 ask 视图（如 `ListSelectionView.confirmation()` / 普通选择器）的 `onInterruptKey()`
      // 只置完成态、不经 `ViewStack.routeEvent()` 的自动弹栈——结算钩之后同步补弹
      //（`ViewStack.settleTop()` 单源 closeEntry：`onChange` / `onClosed` 恰一次；未结算零动作）。
      // 不借合成事件走 `routeEvent`：那会先向栈顶 `handleEvent` 再投一枚合成 release
      this.stack.settleTop();
      if (outcome === 'handled') {
        // 仅当 question ask（select / confirm / questions）实际收场（非备注首击仅清稿仍留屏）时发中断；
        // 审批与非 ask 视图不中断（R26 ②：备注非空首击清备注不发中断、二次取消才发中断）
        const panelStillActive = this.stack.contents[this.stack.size - 1] === top && top.completion?.() === 'active';
        if (isQuestionAsk && !panelStillActive) {
          this.flushPacerAndCompletePending();
          this.onInterrupt?.(this.sessionId);
        }
        this.touchFixed();
        return true;
      }
      // 模态不处理——直通中断或统一退出路（不清稿不弹；短收尾挂起态先排空收口不误退）
      this.interruptOrQuitAfterFlush();
      return true;
    }
    // ④ 回搜态收搜（还原草稿）
    if (this.editor.isSearchingHistory()) {
      this.editor.model.cancelHistorySearch();
      this.touchFixed();
      return true;
    }
    // ⑤ 稿非空 = 清稿入史（不中断——忙态亦同）
    if (!this.editor.model.isEmpty()) {
      // 浏览态旗须在 clearDraftToHistory() 前捕获（Wave 1b 冷读闸乙-3：setText('')
      // 先退出历史浏览态再发 change，reconcileClearedDraftImages 内再读已恒假）
      this.clearingBrowsingHistory = this.editor.model.isBrowsingHistory();
      try {
        this.editor.clearDraftToHistory();
      } finally {
        this.clearingBrowsingHistory = false;
      }
      // 暂存图随稿入清稿单槽（reconcileClearedDraftImages——清稿 setText('') 的
      // change 帧内已结：可逆清稿帧把暂存图移入槽、账面清零；undo 复原时回填，
      // 使「清稿 → undo → 提交」与原稿提交同义——Wave 1a 冷读闸清偿）。历史
      // 浏览态下清的是史目稿：同一 change 帧先经暂存图归属律离场清账（现文空稿
      // ≠ 让位前的带图草稿——Wave 1 整分支冷读闸第二轮），原稿的图既不入槽也
      // 不滞留；入史词面经 netHistoryText 保留史目原文。本位显式清账是对账位
      // 的镜像防御位（对账不达时账面仍不滞留——57 轮件③修A 陈图不劫后续提交
      // 之律不破）
      this.stagedImages = [];
      this.sessionDrafts.delete(this.sessionId); // R35 清稿动作同步清账（规范明句；空稿切焦本就不立账——双保险）
      this.autocompleteCompleter.cancel(); // 补全弹层锚在草稿前缀——清稿即撤层
      this.popup.applyResult(null);
      this.syncFooterHint(); // 教学提示门控对账
      this.syncEmptyGuide(); // 空态引导对账（零块态清稿即复现）
      this.touchFixed();
      return true;
    }
    // ⑥ 稿空：忙态打断 / 闲态走统一退出路（短收尾挂起态先排空收口不误退）
    this.interruptOrQuitAfterFlush();
    return true;
  }

  /**
   * 中断或退出收口（handleInterruptKey 分支 ③ 模态不处理穿透与分支 ⑥ 稿空共用）：
   * 先捕获排空前的忙态 / 短收尾挂起态，再执行通用排空：
   * - 排空后仍处于忙态或压缩在场：发会话中断；
   * - 原先处于忙态或短收尾、且排空已将挂起的 agent_end(completed) 同步落位至闲态：
   *   仅消费本次按键、不畸变为退出终端进程；
   * - 原先即纯闲态：走统一退出路（R91 ①② 过运行中任务确认 + 关闭期反馈）。
   */
  private interruptOrQuitAfterFlush(): void {
    const wasBusyOrDraining =
      this.taskLine.isBusy ||
      this.pacer.hasPendingWork ||
      this.pendingMessageEnd !== null ||
      this.pendingAgentEndCompleted !== null ||
      this.compactionRecords.has(this.sessionId);
    this.flushPacerAndCompletePending();
    if (this.taskLine.isBusy || this.compactionRecords.has(this.sessionId)) {
      this.onInterrupt?.(this.sessionId);
    } else if (!wasBusyOrDraining) {
      this.requestQuit();
    }
  }

  /**
   * 转录交互层门控（B6）：离底态恒转；底随态只在无修饰键非 release 相的翻页键（pageup / pagedown）
   * 且编辑器翻页为空操作（稿件单视觉行——`editor.page-up` 恒返 true，多行稿下翻页是真移动）
   * 时转——home / end 在底随态恒归编辑器行首 / 行尾（冷读接线对端 i）。
   */
  private transcriptLayerTakesKey(ev: import('../../engine/types.js').InputEvent): boolean {
    if (this.driver.transcriptInteraction !== null) {
      // 离底态恒转——唯 Plain Enter 取 Codex 口径（`app/owned_transcript.rs` 头注「Plain Enter returns
      // an **empty** composer to latest」）：空稿 enter 回最新；非空稿 enter 归提交（含 input-ask 应答车
      // 的应答提交），不吞用户已敲的稿
      const plainEnter =
        ev.kind === 'key' &&
        ev.phase !== 'release' &&
        !ev.ctrl &&
        !ev.alt &&
        !ev.shift &&
        !ev.meta &&
        ev.key === 'enter';
      return !(plainEnter && !this.editor.model.isEmpty());
    }
    const plainPageKey =
      ev.kind === 'key' &&
      ev.phase !== 'release' &&
      !ev.ctrl &&
      !ev.alt &&
      !ev.shift &&
      !ev.meta &&
      (ev.key === 'pageup' || ev.key === 'pagedown');
    // 门按内容行数 ≤ 1（九勘①起 `contentRows()` = 帽内视觉行数 + 回搜行）：回搜行在场即视为多行
    // 形态——pageup / pagedown 归编辑器与回搜、不转转录层（回搜是输入态；R69 二轮窄审 N6 (d) 裁定）
    return plainPageKey && this.editor.contentRows() <= 1;
  }

  /**
   * esc esc 回溯（R10——07 §4.1 L245 翻档注；codex tui/src/app_backtrack.rs:143-154
   * handle_backtrack_esc_key + app/input.rs:758-783）：闲态空稿首 Esc 置 prime +
   * footer 教学位提示「再按 esc 编辑上一条消息」；prime 态再 Esc = 派发 /history
   * 且下次 openHistory 开屏即进 fork 选择态（高亮最近用户消息——←/→ 选提问、
   * enter 回溯至该提问前并还原其稿，既有 fork 路承接）。资格 = 无浮层 / 无应答
   * 窗 / 非回搜 / 非 vim 模态 / 空稿 / 闲态 / /history 可路由（lookupCommand 查册缺席按可在册
   * ——注入缺席律；在册查无则不 prime 不虚报）。返回 true = 本键已收口。
   * （B6 冷读乙路 S5：本 JSDoc 曾被转录交互层门控方法的 JSDoc 顶开成双 JSDoc、本尊无注——修注）
   */
  private handleBacktrackEscape(): boolean {
    const eligible =
      this.inputAsk === null &&
      // B6：owned 离底态的 esc 先回最新（转录交互层——层① 之后的插层）；此处让位不 prime
      this.driver.transcriptInteraction === null &&
      !this.editor.isSearchingHistory() &&
      this.editor.modalMode === null && // vim 模态在场：Esc 归模态层（insert → normal）非回溯
      this.editor.model.isEmpty() &&
      !this.taskLine.isBusy &&
      this.stack.size === 0 &&
      !this.popup.visible &&
      (this.lookupCommand === undefined || this.lookupCommand('history') !== undefined);
    if (!eligible) {
      this.disarmBacktrack();
      return false;
    }
    if (this.backtrackPrimed) {
      this.disarmBacktrack();
      if (this.dispatchCommand === undefined) return true; // 无派发柄——二击零动作（诚实不虚报）
      this.forkSelectOnNextHistory = true;
      try {
        void Promise.resolve(this.dispatchCommand('/history'))
          .catch(() => undefined)
          .finally(() => {
            this.forkSelectOnNextHistory = false; // 同步/异步未开回看器或派发失败——旗恒复位（下次 /history 常态开屏）
          });
      } catch {
        this.forkSelectOnNextHistory = false;
      }
      return true;
    }
    this.backtrackPrimed = true;
    this.syncFooterHint();
    return true;
  }

  /** esc esc prime 解除（幂等）：位翻才推屏（footerHint 对账——零翻转零重画） */
  private disarmBacktrack(): void {
    if (!this.backtrackPrimed) return;
    this.backtrackPrimed = false;
    this.syncFooterHint();
  }

  /**
   * 清本会话审批类等待位与延后队列（R26 ③ / R143 ④——审批面板 ctrl+c / esc 同路：只清同会话审批件，
   * 他会话审批与问题卡条目均不动；返回清空的排队件数供「含排队 N 件」瞬时行呈现）：等待位与延后队
   * 从未在屏——静默撤销（保守值收口、零单件撤销说明行）。
   */
  private cancelQueuedApprovals(sessionId: string): number {
    let cleared = 0;
    for (let i = 0; i < this.askLayerQueue.length;) {
      const waiter = this.askLayerQueue[i]!;
      if (waiter.kind !== 'approval' || waiter.settled || waiter.sessionId !== sessionId) {
        i += 1; // 已落定残位、问题卡与他会话审批不动
        continue;
      }
      waiter.settled = true;
      this.askLayerQueue.splice(i, 1);
      cleared += 1;
      waiter.abort(); // 保守值 'cancel' 收口（同时清理 approvalOriginNames）
    }
    if (this.delayedApprovals.length > 0) {
      const kept: DelayedApprovalEntry[] = [];
      for (const entry of this.delayedApprovals) {
        if (entry.sessionId !== sessionId) {
          kept.push(entry);
          continue;
        }
        entry.cleanupAbort();
        if (entry.request.approvalId !== undefined) this.approvalOriginNames.delete(entry.request.approvalId);
        if (entry.settled) continue;
        entry.settled = true;
        cleared += 1;
        entry.resolve('cancel');
      }
      this.delayedApprovals = kept;
      if (kept.length === 0 && this.delayedApprovalHandle !== null) {
        this.cancelFn(this.delayedApprovalHandle);
        this.delayedApprovalHandle = null;
      }
      this.syncAttentionTitle();
    }
    return cleared;
  }

  /**
   * 思考块会话级开关（批 10i / 流式节拍律批②专属分诊——07 §4.1 L220 ②④ & 义务 #6）：
   * - 短收尾挂起态：先完成定稿换装再切态重画；
   * - 正常流式期编舞序：先算有效思考展开态翻转沿并走 pacer 翻转（false→true 回灌 /
   *   true→false 先清弃缓冲并把已进入块镜像归回 slot.thinking / true→true 零清弃）→
   *   先翻会话级展开位（transcript.toggleThinking，true→false 路跳过冗余 thinkingDoc.update）→
   *   若 snap.releasedChanged 走统一同步口（更新 LiveTranscript、sampleThinkingLabelFromSlot
   *   守 300 ms 驻留窗并把最新完整预览送入暂存槽、同步 lastTailKind 与活头）→
   *   authoritativeRepaint()（repaint 分支自然 flushAll 余队并同帧刷新固定区脏位）→
   *   后续增量继续走轨道 B。
   */
  private toggleThinking(): void {
    if (this.pacer.inTailDrain || this.pendingMessageEnd !== null) {
      this.flushPacerAndCompletePending();
      this.transcript.toggleThinking();
      this.authoritativeRepaint();
      return;
    }
    const wasEffective = this.effectiveThinkingExpanded();
    const nextTranscriptExpanded = !this.transcript.isThinkingExpanded;
    const nextEffective = nextTranscriptExpanded || this.isDetailedPresentation();
    const now = this.now();
    const snap =
      this.transcript.isSlotOpen && nextEffective !== wasEffective
        ? this.pacer.onEffectiveThinkingExpandedChange(nextEffective, now)
        : null;
    this.transcript.toggleThinking();
    if (snap !== null && snap.releasedChanged) {
      this.syncReleasedStream(snap, now, { skipRender: true });
    }
    this.authoritativeRepaint();
  }

  /**
   * 判 owned 驱动当前是否处于 `detailed` 转录呈现态（PR-B 乙路 N1）：
   * inline 驱动恒 false；owned 驱动读只读观测位 `presentation`（每会话单源）。
   */
  private isDetailedPresentation(): boolean {
    if (!this.driver.geometry.ownsScreen) return false;
    return (
      (this.driver as ScreenDriver & { readonly presentation?: 'compact' | 'detailed' }).presentation === 'detailed'
    );
  }

  /** 工具卡会话级开关（批 10i——Wave 8 R154 起缺省键 leader 和弦 ctrl+x o）——同律：改写 + repaint */
  private toggleToolCards(): void {
    this.transcript.toggleToolCards();
    this.authoritativeRepaint();
  }

  /**
   * 应用动作处理器查表（dispatchShortcutAction 的执行体——在场条件单源：缺席返 null；
   * 不判可用性门）。- ctrl+o / ctrl+x c = global.copy-response：dispatch '/copy' 单源
   * （与手打命令同动作体——R154 ⑥；命令异常落 error 回执不吞）；- ctrl+t =
   * global.open-transcript：owned 切转录呈现（`toggleTranscriptPresentation` compact ↔
   * detailed，零 1049/3J），inline 沿 /history 回看器开合入口（设计稿 §5.1 L209）。
   */
  private shortcutActionHandler(actionId: string): (() => void) | null {
    switch (actionId) {
      case 'thinking.toggle':
        return () => this.toggleThinking();
      case 'tools.toggle-expand':
        // PR-B 乙路 N1（07 篇 L211 射程批注——裁读法乙）：owned detailed 态下整体 detailed
        // 优先于会话级 `tools.toggle-expand`，展开 / 折叠控件在路由层静默惰性（不翻会话位、
        // 不跑权威重画、不穿透编辑器）；退回 compact 后恢复会话位原值并照常可用
        return () => {
          if (!this.isDetailedPresentation()) this.toggleToolCards();
        };
      case 'global.copy-response':
        return this.dispatchCommand === undefined ? null : () => void this.dispatchCommandShortcut('/copy', true);
      case 'global.open-transcript':
        if (this.driver.geometry.ownsScreen && this.driver.toggleTranscriptPresentation !== undefined) {
          return () => {
            // 流式节拍律批②专属分诊（07 §4.1 L220 ②④ & 义务 #11）：
            // 短收尾态先完成定稿再切呈现；正常流式期仅走有效思考展开态翻转沿（绝不 flushAll / repaint，
            // 在途正文维持节拍，后继思考按源序挂于正文之后不越队）
            if (this.pacer.inTailDrain || this.pendingMessageEnd !== null) {
              this.flushPacerAndCompletePending();
              this.driver.toggleTranscriptPresentation?.();
              this.syncFooterHint();
              return;
            }
            const wasEffective = this.effectiveThinkingExpanded();
            this.driver.toggleTranscriptPresentation?.();
            const nextEffective = this.effectiveThinkingExpanded();
            if (this.transcript.isSlotOpen && nextEffective !== wasEffective) {
              const snap = this.pacer.onEffectiveThinkingExpandedChange(nextEffective, this.now());
              if (snap.releasedChanged) {
                this.syncReleasedStream(snap, this.now());
              } else {
                this.enqueuePresent();
                this.requestRender();
              }
            }
            // F2-R3：compact / detailed 各存独立阅读位，切呈现后同步对账 footer 离底提示（退场 / 复现）
            this.syncFooterHint();
          };
        }
        return this.dispatchCommand === undefined ? null : () => void this.dispatchCommandShortcut('/history', false);
      case 'global.model-cycle': {
        const cycle = this.onModelCycle;
        return cycle === undefined ? null : () => cycle();
      }
      case 'global.mode-cycle':
      case 'global.mode-cycle-back': {
        // 档位模式循环两向（shift+tab 前进 / 自绑反向键；R156 ③ direction 参）：动作体
        // 在装配闭包（单源消费 fold 现值 + 走 selectSandbox 写面——两入口一动作；
        // 循环至 danger 先经 R03 确认闸——闸内聚在 selectSandbox 对两向同门，路由层
        // 不持闸）；路由层只判键分发
        const modeCycle = this.onModeCycle;
        return modeCycle === undefined ? null : () => modeCycle(actionId === 'global.mode-cycle' ? 1 : -1);
      }
      case 'chat.decrease-reasoning-effort':
      case 'chat.increase-reasoning-effort': {
        // 推理力度步进（R156 ①——chat 域两席）：动作体归装配闭包（THINKING_LEVELS
        // 序步进、边界 info 回执、会话内级别不写盘）
        const step = this.onReasoningEffortStep;
        return step === undefined ? null : () => step(actionId === 'chat.decrease-reasoning-effort' ? -1 : 1);
      }
      default:
        return null; // 本件无处理器（如 open-warnings——归警告面泳道）
    }
  }

  /**
   * 应用动作派发（Wave 8 R09 ①/R154——层③.5 单键路与层⓪ 和弦完成路同一分发表）：
   * 键命中由调用位判（actionMatches / 和弦表完成键），本面判可用性门（册 when——
   * R159 单源：弹层 / 浮层 / 应答窗 / 回搜在场让位）与处理柄在场；返 false =
   * 未消费（透传编辑器——无绑定归终局丢弃，不劫键不炸）。
   */
  private dispatchShortcutAction(actionId: string, ctx: InputContext): boolean {
    const handler = this.shortcutActionHandler(actionId);
    if (handler === null || !this.keymap.actionAvailable(actionId, ctx)) return false;
    handler();
    return true;
  }

  /**
   * 和弦完成派发（层⓪ followup——R09 ①）：先走应用动作分发表（thinking / tools /
   * copy / open-transcript / model-cycle 等与单键路同表）；命令分支（jobs /
   * model / help——leaderBranchOfAction 单源）复用装配柄（命令 dispatch 单源——
   * backend 不自持面板路由；柄缺席零动作——和弦已消费诚实关门）。合并游程余字素
   * 已由调用位补入稿。
   */
  private dispatchChordCompletion(actionId: string, ctx: InputContext): void {
    if (this.dispatchShortcutAction(actionId, ctx)) return;
    const branch = leaderBranchOfAction(actionId);
    if (branch !== null) this.onLeaderBranch?.(branch);
  }

  /**
   * 键位捷径命令派发（ctrl+o → /copy、ctrl+t → /history）：走通道命令派发柄
   * （装配位 dispatchAnchored 同柄——与手打 / 命令同动作体）。柄缺席返 false
   * （透传不劫键）；同步抛 / 异步拒：reportErrors 时落「命令异常：」error 回执
   * （/copy——承 leader c 分支既有呈报形），否则静默（/history——承 esc esc
   * 二击派发路既有姿态）。
   */
  private dispatchCommandShortcut(input: string, reportErrors: boolean): boolean {
    if (this.dispatchCommand === undefined) return false;
    try {
      void Promise.resolve(this.dispatchCommand(input)).catch((err: unknown) => {
        if (reportErrors) this.notify(`命令异常：${foldErrorText(err)}`, { level: 'error' });
      });
    } catch (err) {
      if (reportErrors) this.notify(`命令异常：${foldErrorText(err)}`, { level: 'error' });
    }
    return true;
  }

  /**
   * 权威全量重画收口（挖掘 26 轮 [6]——toggle 两路抽单源）：翻转前入队的
   * present op 持翻转前块对象（rewriteExpandedFlags 换新块非原地改），迟到
   * 的帧回调会按旧 expanded 态重渲在飞流式槽尾窗——刚达成的翻转在屏面翻回。
   * 同 onRepaint/handleResize/suspendMain/resumeMain 四路权威重建律：清点前
   * 抢救合并窗内未落帧瞬时行（S1-a——裸清永失竞窗 notify 行）→ 清队
   * （pendingOps/needFixed）→ repaint → 补吐。
   */
  private authoritativeRepaint(): void {
    // 浮层挂起期不可达定谳（56 轮件 ③——本收口无 suspendedMain 闸非疏漏）：
    // 触发路 = 路由层③.5 的 ctrl+t / ctrl+o 两键（toggleThinking /
    // toggleToolCards 单源）+ onEnvelope 的 R107 后到引用定义定稿收口（2026-12-03
    // ——该调用位自持 suspendedMain 闸，读清在闸前：挂起期请求不重画、复起全帧
    // 重画吸收）。两键在两类浮层挂起期的命运——
    // - suspendedMain 态（副屏 / 外编 / 挂壳）：suspendMain 已解订输入——stdin
    //   事件零到达，键面整体不存在；
    // - ask 浮层态（askApproval / SelectPanel 族）：面板不置 suspendedMain
    //   （主屏固定区组成、editor 仍渲染），但路由层② overlay 栈模态独占先吃
    //   （栈非空恒返 true）——ctrl+t/o 到不了层③.5。
    // 故「repaint 位在浮层挂起期恒不达」，无须闸。对照 onRepaint / handleResize
    // 两路保留 suspendedMain 闸：其触发源不全是键（present 流式重渲 / 终端
    // resize 信号），浮层期外部可达、须闸。inputAsk 应答车期两键可达——但
    // 应答车非挂起态（主屏全活：editor 渲染 + 提交键面照常），重画合法。
    // 通用排空（07 §4.1 L220 ④ & 义务 #6）：repaint 分支排空余队再权威重建（若由
    // completeMessageEndNow 的 R107 触发，pending 与队列均已先排空此处自然早退）
    this.flushPacerAndCompletePending();
    // 排空或调用前（如 toggleThinking 同步口、短收尾 agent_end 落位、面板过滤脏位、R107 路径）
    // 可能已置 needFixed：driver.repaint() 只重发既有固定区快照、不重绘固定区，须单源保留 fixedDirty
    const fixedDirty = this.needFixed;
    const rescued = this.collectAllTransients();
    this.transientLanded = rescued.length > 0;
    const wasSuppress = this.suppressRender;
    this.suppressRender = true;
    try {
      this.syncEmptyGuide();
    } finally {
      this.suppressRender = wasSuppress;
    }
    this.pendingOps = [];
    this.needFixed = false;
    // 面板过渡收口 present 由本次权威重建的 present 取代（2026-12-13 冷读第 3 轮清偿）；
    // 面板开合过渡尚未落定，或面板在场期有未落帧的脏更新（如过滤缩高尚未 flush 即被 R107
    // 权威重建抢先）时，先预收敛几何并在重建后补落位，避免重建落在陈旧几何上或静默丢弃
    // 待落屏的面板变化。常路（无面板在场且无面板过渡）零额外动作，维持既有快照重发契约
    this.pendingPanelPresent = false;
    const panelConvergeNeeded = this.settingsPanelTransitionPending() || (this.settingsPanelOpen && fixedDirty);
    this.runInFrame(() => {
      if (panelConvergeNeeded) this.convergeInlineGeometryForRebuild();
      this.driver.repaint(this.rowsSource());
      this.replayTransients(rescued); // 重建后按到达序补吐（槽让位/现宽收口编舞单源）
      if (panelConvergeNeeded) this.renderFixed();
    });
    if (fixedDirty && !panelConvergeNeeded) this.touchFixed();
  }

  /**
   * 编辑器提交路由：input-ask 应答优先 → 退出词本地拦截 → TUI 本地命令族
   * 拦截 → '/' 命令柄（false 兜底）→ onSubmit。候跑标记随两落点透传（挂账
   * 解挂批 2026-09-15——R25 起 Tab 入队判据命中形 / 自绑候跑键第三参）。编辑器侧提交前门
   * （blockUnroutableCommand——R06/R27）在本位之前已放行：到此的 '/词' 必
   * 是已注册且可用的命令（或查册注入缺席的旧兜底形）。原稿空白起头
   * （opts.leadingWhitespace——R06 裁定）= 命令形资格缺席：四路拦截整段跳过。
   *
  /**
   * 空态引导等回声预置（裸 enter 与 Tab 提交键共用——07 §4.1 空转写态注落码
   * 定值）：非 '/' 起草稿的提交在编辑器清稿前置位——清稿的 change 事件先于
   * onSubmit 到达，事后置位拦不住零块空稿瞬间的引导闪现帧。'/' 起草稿走命令
   * 族（exit/本地/通道命令——无用户块回声）不置位：命令清稿后引导复现是正确
   * 终态；未注册 '/' 词兜底进消息（03 §2.2 驱动侧语义）形接受一次瞬现（回声
   * 到达即收——罕见形注记）。应答窗（inputAsk）的提交是收窗非提交，不入本
   * 预置；回搜态（挖掘 31 轮 [3]）enter 是采编预览非提交（无清稿无回声——
   * 预置会成永锁残留），亦不入。
   */
  private presetAwaitingEcho(): void {
    if (this.inputAsk !== null || this.editor.isSearchingHistory() || this.editor.model.isEmpty()) return;
    // 斜杠判据净稿化（63 轮件 G——判据位与执法消费位同源〔61 轮件 C 谱〕）：
    // 提交位 handleSubmit 先 consumeStagedImages 剥 `[图片]` 占位再按净稿分
    // 发命令族——「占位 + 换行 + /命令」混合稿原始 line0 是占位词面非斜杠，
    // 直判会误置 awaitingEcho（命令族零用户块回声——抑制位永锁、空态引导
    // 压到次键）。暂存在场按剥占位净稿首行判（echoGateFirstLine——与
    // historyText 同源 splitImageMarkerLines 变换）；暂存空保持原 line0 直
    // 判（手敲 `[图片]` 文本零误伤）
    if (this.editor.isBashMode()) return; // R64 shell 直达无用户块回声——不置等回声抑制位
    if (this.echoGateFirstLine().startsWith('/')) return;
    this.awaitingEcho = true;
  }

  /**
   * Tab 提交键分诊（R25 ① Tab 分职——editor.queue 册位；onQueueKey 闭包体；
   * 对标 codex tui/src/bottom_pane/chat_composer.rs:3714-3722）：
   * - 入队判据 = 任务运行中（聚焦会话 taskLine 忙态）或已有排队提交（queueFor
   *   现取——与排队常驻面板同源）→ 候跑提交（等同 queue-followup 动作：
   *   onSubmit 携 queueFollowUp——busy 期候 run 终态种子新 run、idle 期退化普通
   *   提交）；否则立即普通提交；
   * - 例外：闲态且无排队的 `!` 直达稿——Tab 无效（消费不动作；codex 外层条件
   *   `!is_bang_shell_command()` 排除位）；判据 = 原稿**裸 startsWith('!')**
   *   （R18——与 syncShellMode / maybeHandleBangCommand 的 shell 直达判据同源；
   *   前导空白后的 `!` 是逃逸稿、非直达稿，Tab 对其是普通提交键——Wave 1a
   *   冷读闸清偿：原 trimStart 判据把逃逸稿误当直达稿致 Tab 静默无效）；
   * - 忙态 `!` 直达稿：入队判据命中走候跑形，但提交路经 maybeHandleBangCommand
   *   （候跑旗忽略、即时直跑——47 轮件 B 既有律：驱动队列无 `!` 直达消费位，
   *   候跑件出队会直送模型）；
   * - 弹层在场 Tab 归层③ 弹层（应用补全 / dispatchOnTab 即派发）——不到本闭包。
   * 返回是否消费（终局消费——等回声预置随提交同拍）。
   */
  private handleQueueKey(): boolean {
    const groups = this.readQueueGroups();
    const legacyCount = this.readLegacyQueuePreviews()?.length ?? 0;
    const queued = (groups !== null && (groups.steer.length > 0 || groups.queued.length > 0)) || legacyCount > 0;
    const shouldQueue = this.taskLine.isBusy || queued;
    // 无效（稿保留）——R64 bashMode 稿或占位行后裸 `!` 起头稿均为直达稿（与 Enter 路同判据）
    if (!shouldQueue && (this.editor.isBashMode() || this.netDraftText().startsWith('!'))) return true;
    this.presetAwaitingEcho();
    return this.editor.submit(shouldQueue ? { queueFollowUp: true } : undefined);
  }

  /**
   * 弹回排队末条（挖掘 47 轮件 A——alt+↑ 收回编辑，onQueueEditLast 闭包体）：
   * 门序判据全归本闭包（编辑器只司键分发）。返回是否消费——应答窗/seam
   * 缺席返 false 键落终局无害；其余终局消费（保守拒/空弹诚实呈报/成功弹回）。
   * 回搜态不需守卫（editor.handleEvent 搜索态先拦吃尽一切键——结构性不可达）。
   */
  private handleQueueEditLast(): boolean {
    // ① 应答窗是应答车非编辑——弹回污染应答稿（「?」教学键同款门）
    if (this.inputAsk !== null) return false;
    // ② seam 缺席 = 功能关（键落终局无害——queueFor 同族注入律）
    if (this.queuePopLast === undefined) return false;
    // ③ 弹回：无可弹件（空队/仅图片或操控件）诚实呈报——专用键静默无反应
    // 是困惑面；终局消费。先于入史判——空弹不动现稿
    const text = this.queuePopLast(this.sessionId);
    if (text === null) {
      this.notify('没有可弹回的排队文本件（空队或仅图片/操控件）', { level: 'info' });
      return true;
    }
    // ④ 非空稿无损弹回（R156 终裁 35 ③——2026-12-03 TUI 对标 Codex 批 3a 翻档：
    // 原「草稿非空保守拒」 berry 自加保护退役）：现稿先经入史单源入册（↑ 可召回）
    // 再整替——setText 只压一步 undo 快照（撤销图随稿）；codex 非空稿直接
    // restore 覆盖在敲稿（interaction.rs:303-317 不要求空稿），入史一步是 berry
    // 的无损增项
    this.editor.recordCurrentDraftToHistory();
    // ⑤ 成功：整替编辑稿（setText 旁路对账——ctrl+c 清稿双对账同形：syncFooterHint
    // + syncEmptyGuide）；成功不 notify（草稿可见填充即反馈）；touchFixed 帧首
    // 重拉 queueFor 面板自然缩容（renderFixed 帧首锚——手动重拉冗余）
    this.editor.setText(text);
    this.stagedImages = []; // 镜像防御位：弹回的纯文本稿不继承原稿暂存图（ctrl+c 清稿同律）
    this.syncFooterHint(); // 教学提示门控对账（setText 绕 handleEvent 单源锚）
    this.syncEmptyGuide(); // 空态引导对账（零块态弹回填稿即退引导）
    this.touchFixed();
    return true;
  }

  /**
   * lifecycle 闸（迟到续链防——2026-09-23 B5）：onSubmit 两触达位（dispatch
   * 兜底 .then 续链位 + '/' 外直落位）前置 this.running 闸。真实窄窗 = 同
   * stdin chunk 粘贴形 quit 先行 + '/' 命令后随（如 '/exit\n/unknown\n' 单
   * chunk）：事件队列同批已取走、路由不受 stop 卸订影响，'/exit' 提交同步
   * onQuit → quitResolve 的 shutdown 级联（closer 内 backend.stop）是先排
   * 微任务、先于后随 dispatch .then 续链落地——续链在停机态（running=false、
   * 装配侧 manager 已 dispose）触达 onSubmit 可启新 LLM run。闸形 = 停机后
   * 提交静默丢弃（终退不可复用语义：退出即停一切续链）。
   */
  private handleSubmit(text: string, opts?: EditorSubmitOptions): void {
    this.flushPacerAndCompletePending(); // 通用排空（07 §4.1 L220 ④）：提交交互前先全排
    const ask = this.inputAsk;
    if (ask !== null) {
      this.inputAsk = null;
      // R94（丙 B1 b）：input-ask 按 Enter 结算时武装 1s 过渡守卫，防连发 Enter
      // 误结算紧接的第二个 input-ask 或 confirm 面板
      this.stack.armViewTransitionGuard('enter');
      this.resumeElapsedClock(); // 应答窗关——耗时恢复走表（挖掘 31 轮 [8]；同拍 FIFO 接续若开新窗则同拍再暂停，零段折叠无害）
      ask.resolve(text);
      this.cancelQuestionNotice(); // 应答即撤账（R73——窗内不误发；接续窗由 continueInputQueue 同位覆盖入账）
      this.autocompleteCompleter.cancel(); // 应答收场：撤窗 + 在途作废（下轮 ask 重开）
      this.popup.applyResult(null); // 应答期抑制的补全层即刻收层
      this.continueInputQueue(); // 队首晋升接续（FIFO——十六役扫 #2）
      // 注意态对账在接续之后（件 C——与 abort 清位同律）：接续开新窗直开真态
      this.syncAttentionTitle();
      // 收窗后门控对账（B2 对称面）：模型清稿的 change 先于本分支到达（editor
      // 侧先 model.submit 后 onSubmit），彼时 inputAsk 仍在场——教学提示未随清稿
      // 复现；此处补对账（队列接续时 activateInputAsk 的 setText 会再翻回，
      // 缓存短路零重画）
      this.syncFooterHint();
      this.touchFixed();
      return;
    }
    // —— 暂存图消费（TUI 剪贴板图片直贴批）：占位行计数 × 暂存数取小定附图数
    // + 占位行剥除（暂存空不剥——手敲 `[图片]` 文本零误伤）。本位在 ask 收窗
    // 后、退出词/本地命令/`!` 直达前——剥除形单文本流贯通下游全分支（占位随
    // 草稿属提交语义，命令形吞稿路径图一并弃——「[图片]+/cmd」极端混合稿的可
    // 接受形）。暂存每提交清账（未附图一并弃——不跨提交滞留：防陈图错挂后续
    // 提交）。史目稿的提交到此恒空账：浏览态直接 Enter / 回搜采编后提交的提交
    // 清稿帧即让位离场帧，归属律先清（Wave 1 整分支冷读闸第二轮——
    // reconcileYieldExitStagedImages），原稿的图不挂到史目上、史目字面 `[图片]` 不剥；
    // 未折叠净稿首空白判据须在 consumeStagedImages 清账前取（Wave 1b 冷读闸乙-2）：
    // `[图片]\n\n/vim` 与 `[图片]\n\n!echo hi` 剥占位后首个非占位行为空行（未折叠
    // 净稿以 `\n` 起头），与无图稿 `\n/vim` 同判逃逸；提交文仍走下方折叠后的 trimStart 形
    const netLeadingWhitespace = /^\s/.test(this.unfoldedNetDraft(text));
    const staged = this.consumeStagedImages(text);
    let submitText = staged.text; // 净稿逃逸形在下方去首空白（见 netLeadingWhitespace）
    // 命令形资格（2026-12-02 R06 裁定——主控：「行首空白起手不视为命令」对本地
    // 命令族与通道命令族一律成立；codex validate_submission 的 input_starts_with_space
    // 为真直接放行、不做任何命令解析——slash_input.rs:74-93）：原稿（未 trim 的
    // 展开全文）以空白起头 → 下列四路命令形拦截（退出词 / 本地命令族 / `!` 直达 /
    // 通道命令分派）整段跳过，整稿按现行提交语义送模型（提交文本自身已 trim——
    // 尾随空白照旧；粘贴标记等非空白首字符仍按现行判据）。判据位 = 编辑器注入
    // 的 leadingWhitespace 位（submitText 已 trim 不可判原稿首字符——不在判定前
    // trimStart 的同律落法）；行首即命令字符的稿零变
    // 净稿首空白（Wave 1a 冷读闸第二轮 + Wave 1b 乙-2）：未折叠净稿以空白起手
    // （`[图片]\n /vim`、`[图片]\n\n/vim`、`[图片]\n !x`、`[图片]\n\n!x`）与原稿旗同义
    const commandForm = opts?.leadingWhitespace !== true && !netLeadingWhitespace;
    const literalBang = opts?.literalBang === true || netLeadingWhitespace; // 逃逸稿：`!` 作字面文本送模型
    // 净稿逃逸形与原稿逃逸形同归——提交文本去首空白（原稿形经 model.submit 已 trim）
    if (netLeadingWhitespace) submitText = submitText.trimStart();
    // R65 排队的斜杠命令件（07 §4.1 L253 / 04 §4）：任务中 Tab（候跑提交）的
    // `/词` 稿不立即执行，以命令件入队（原文留存不经模型），出队时经
    // dispatchQueuedCommand 路由解析分流 continue / stop（R27/R06 不在此拦）。
    if (
      opts?.queueFollowUp === true &&
      this.focusedDriverInFlight() &&
      commandForm &&
      parseSlashCommandName(submitText) !== null
    ) {
      if (this.running) {
        this.onSubmit?.(
          this.sessionId,
          submitText,
          { ...opts, queueFollowUp: true, slashCommand: true },
          staged.images,
        );
      }
      return;
    }
    // 退出词先于通道命令分发（前端生命周期词不进通道核命令表——07 §4.1
    // 2026-09-15 /exit 批定形注：本地终局消费，永不兜底进模型消息）
    if (commandForm && this.maybeHandleExitWord(submitText)) {
      return;
    }
    // TUI 本地命令族拦截（07 §4.1 命令面增补批——副屏/瞬时交互族同律：
    // 通道命令分发前本地终局消费，webui 面零污染）
    if (commandForm && this.maybeHandleLocalCommand(submitText)) {
      return;
    }
    // shell 直达拦截（47 轮件 B——`!` 起头本地终局消费族：/exit 同律不穿透
    // 不兜底进模型消息；分支序 = '!' 判先、停机闸后——与 onSubmit 闸同构，
    // 闸在判据后只兜最终落点不前置吞后续 '/' 路由）。literalBang 旗（R18 翻档）
    // = 原稿前导空白逃逸——提交文已 trim 成 `!` 起头，凭旗跳过拦截落 onSubmit
    // （送模型）；判据面在原稿，编辑器侧携出（submit 文已 trim 此处无法自判）
    if (commandForm && !literalBang && this.maybeHandleBangCommand(submitText)) {
      return;
    }
    if (commandForm && submitText.startsWith('/') && this.dispatchCommand !== undefined) {
      this.dispatchCommand(submitText)
        .then((handled) => {
          // lifecycle 闸（迟到续链防——头注窄窗形）：续链后到时已停机则不触
          // 达 onSubmit（false 兜底与闸合判——两条件皆真才落）。R06 翻档
          // （2026-12-02）：未注册词已在提交前门即时提示并保留草稿、不到本
          // 位；本兜底腿只在 lookupCommand 注入缺席（门缺席）时可达——旧形
          if (!handled && this.running) this.onSubmit?.(this.sessionId, submitText, opts, staged.images);
        })
        .catch((err: unknown) => {
          // 命令处理器异常不静默不崩进程——呈现面兜底（命令面纪律归命令面）；
          // foldErrorText 单源折面（wf_3c8b00b8 组α）：BaseError 码直呈（裸
          // String 丢码）+ Error 腿免「Error: 」前缀噪音
          this.notify(`命令异常：${foldErrorText(err)}`, { level: 'error' });
        });
      return;
    }
    // lifecycle 闸（同上——同步停机形防：onQuit 直停装配下第二命直落位同闸）
    if (this.running) {
      // R49 `$name` 技能提及提交前解析（仅用户普通消息路，命令与 ask 不涉）：
      // 命中用户禁用件（R50）notify 拒载指路 /skills 且不送模型；启用技能包装为具名块
      if (this.resolveSkillMentions !== undefined && submitText.includes('$')) {
        const resolved = this.resolveSkillMentions(submitText);
        if (resolved !== null) {
          if (resolved.disabled.length > 0 && resolved.resolved.length === 0) {
            this.notify(`技能「${resolved.disabled.join('、')}」已被用户禁用——可在 /skills 菜单重新启用`, {
              level: 'warn',
            });
            return;
          }
          if (resolved.disabled.length > 0) {
            this.notify(`技能「${resolved.disabled.join('、')}」已被用户禁用（已跳过）——可在 /skills 菜单重新启用`, {
              level: 'warn',
            });
          }
          submitText = resolved.text;
        }
      }
      this.onSubmit?.(this.sessionId, submitText, opts, staged.images);
    }
  }

  /* ---------------- 剪贴板图片直贴（ctrl+v 读链 + 路径变体面 + 提交消费） ---------------- */

  /**
   * ctrl+v 键路（TUI 剪贴板图片直贴批）：异步读剪贴板不阻塞编辑器 → 有图受理
   * 入稿占位。四静默形（无图/无命令/读失败/超时）零弹错零入稿——缝契约 null
   * 合流 + 异常面兜底同静默。在飞位由路由层门控 + finally 复位双保险。
   * win32 矩阵外先判（56 轮件 1a）：spawn 前即知不支持——notify info 显式回执
   * 非静默空集（ctrl+v 是显式图片意图，静默丢键反成暗亏——受理拒同姿态分职）。
   */
  private handlePasteImageKey(): void {
    const reader = this.clipboardImageReader;
    if (reader === undefined || this.pasteImageInFlight) return; // 路由层双 seam 门后的防御位
    const unsupported = this.clipboardImageUnsupportedReason();
    if (unsupported !== null) {
      this.notify(unsupported, { level: 'info' }); // 平台不支持——显式呈报（不设在飞位：零异步编舞）
      return;
    }
    this.pasteImageInFlight = true;
    void Promise.resolve(reader())
      .then((payload) => {
        if (payload === null) return; // 四静默形——零弹错零入稿
        if (this.inputAsk !== null || this.editor.isSearchingHistory() || this.externalEditorInFlight) {
          return;
        }
        // 回执期状态复查（冷读闸 P3①——ask 竞窗）：读链在飞最长 2s，期间
        // input-ask 开窗（应答车 setText('') 清稿复用主编辑器）后回执落地
        // 会把占位插进应答稿、且 ask 分支先返不消费暂存——应答原文带字面
        // 占位上行 + 真图静默孤儿化。复查路由层同判（ask 窗/回搜态/外编
        // 在飞任一在场 = 意图已让位）——静默弃，与四静默形同姿态。
        this.stageClipboardImage(payload);
      })
      .catch(() => undefined) // 读器异常面同静默（缝契约四静默形的兜底位）
      .finally(() => {
        this.pasteImageInFlight = false;
      });
  }

  /**
   * 受理入稿（ctrl+v 路）：受理缝铸引用块 → 暂存清单 + 稿面插占位行。
   * 拒形就地 notify 呈报——ctrl+v 是显式图片意图，静默丢图反成暗亏（路径变体
   * 面保守静默分立——两路姿态分职）；foldErrorText 折面（AttachmentIntake
   * RejectionError 用户面中文文案单源）。
   */
  private stageClipboardImage(payload: ClipboardImagePayload): void {
    const intake = this.imageIntake;
    if (intake === undefined) return;
    // 贴图前对齐账面（Wave 1a 冷读闸第二轮 + Wave 1 整分支二/三轮归属律）：
    // ① 采编离场（exitHistoryBrowsing 不发 change 帧）先经归属律结清；
    // ② 让位态下贴图本步必然离场弃原稿（不论史目字面是否恰等原稿），原稿所属图
    //    （yieldOwnedImages）不计入每消息累积帽；受理成功后再就地弃（abandonYieldOwnedImages
    //    ——避免新占位入稿后现文恰等带图原稿被误判「归稿」反挂旧图，且 intake 失败不伤原稿）；
    // ③ 非让位态按现稿占位数修裁残账。
    this.reconcileYieldExitStagedImages();
    const pastingInYield = this.editor.isSearchingHistory() || this.editor.model.isBrowsingHistory();
    if (!pastingInYield) this.trimStaleStagedImages(this.editor.model.getText());
    const stagedCountForCap = pastingInYield
      ? this.stagedImages.filter((ref) => !this.yieldOwnedImages.includes(ref)).length
      : this.stagedImages.length;
    // 每消息累积帽（冷读闸 P3②）：超帽在受理前拒——先受理后弃会孤儿化已
    // 落盘附件。ctrl+v 显式图片意图 → notify 呈报（与受理拒同姿态分职）。
    if (stagedCountForCap >= PASTE_IMAGE_MAX_STAGED) {
      this.notify(`图片未附加：一条消息最多带 ${PASTE_IMAGE_MAX_STAGED} 张图片`, { level: 'error' });
      return;
    }
    let refs: readonly ImageRefContent[];
    try {
      refs = intake([payload]);
    } catch (err: unknown) {
      this.notify(`图片未附加：${foldErrorText(err)}`, { level: 'error' });
      return;
    }
    if (refs.length === 0) return; // 空回执防御位（受理缝契约：非空即铸或抛）
    if (pastingInYield) this.abandonYieldOwnedImages(); // 受理成功即弃原稿旧图（Wave 1 三轮阻断 #1）
    this.stagedImages.push(...refs);
    this.insertImagePlaceholder();
  }

  /**
   * 稿面插 `[图片 #N]` 独占占位行（R67 S 档——N = 本稿暂存序 1 起连续编号，
   * 中位插入同帧重编）：insertPaste 标记支路同款省侧劈行形（行首免前导 /
   * 行尾免尾随换行——不留空行残骸），经模型原子入稿路 insertImagePlaceholderLine
   * 入模——undo 单步可撤 + onChange 记账 + 标记行守卫族全量复用，且不经 R57
   * 引用块续写（防 `> ` 行贴图把占位行染成 `> [图片 #N]` 破独占形）。
   */
  private insertImagePlaceholder(): void {
    const cursor = this.editor.model.getCursor();
    const line = this.editor.model.getLines()[cursor.line] ?? '';
    const atStart = cursor.col === 0;
    const atEnd = cursor.col >= line.length;
    const placeholder = imagePlaceholderText(this.stagedImages.length);
    this.editor.cancelPendingJump(); // 与 paste 事件路同清待靶态
    this.editor.model.insertImagePlaceholderLine(
      `${atStart ? '' : '\n'}${placeholder}${atEnd ? '' : '\n'}`,
      renumberImageMarkerLines,
    );
    this.touchFixed();
  }

  /**
   * `@` 提及图片文件直贴（R52——2026-12-03 规范先行批 3a；对标 codex
   * chat_composer.rs:2652-2668 is_image_path → attach_image）：弹层应用前钩
   * 调用。replacement 去 `@` 与引号后按聚焦工作区根（workspaceRoot）解析为
   * 绝对路径；命中图片扩展名且可读 → 走 stageImageFilePath 同链（先清原
   * `@token`、入暂存图、经既有 insertImagePlaceholder 原语插占位行）返 true；
   * 任一门不过返 false 回退文本代换。
   */
  private tryApplyMentionImage(replacement: string, result: AutocompleteResult): boolean {
    if (result.route !== 'mention' || this.imageIntake === undefined) return false;
    let rel = replacement.startsWith('@') ? replacement.slice(1) : replacement;
    if (rel.length >= 2 && (rel[0] === '"' || rel[0] === "'") && rel[rel.length - 1] === rel[0]) {
      rel = rel.slice(1, -1); // 引号形剥壳
    }
    if (rel === '' || /\n/.test(rel)) return false;
    const ext = extname(rel).toLowerCase();
    if (ext !== '.png' && ext !== '.jpg' && ext !== '.jpeg' && ext !== '.gif' && ext !== '.webp') return false;
    let absolute: string;
    if (isAbsolute(rel)) absolute = rel;
    else if (rel === '~' || rel.startsWith('~/')) absolute = resolve(homedir(), rel.slice(2));
    else {
      const root = this.mentionImageRoot?.();
      if (root === undefined) return false; // 相对路径无根——回退文本代换
      absolute = resolve(root, rel);
    }
    return this.stageImageFilePath(absolute, { start: result.replaceStart, end: result.replaceEnd });
  }

  /**
   * 路径变体面（39 轮 normalize_pasted_path）：粘贴文本恰为在场图片路径 →
   * 受理入稿返 true（消费不透传）；一切拒形返 false（静默回退原文本粘贴——
   * 旧行为零漂移）。受理拒也回退（变体面无显式图片意图——保守姿态与 ctrl+v
   * 路分职）。
   */
  private tryPasteImagePath(text: string): boolean {
    if (this.imageIntake === undefined) return false;
    const path = pastedImagePath(text);
    if (path === null) return false;
    return this.stageImageFilePath(path);
  }

  /**
   * 图片文件路径受理入稿单源（路径变体面与 R52 `@` 提及直贴共用）：
   * 读载荷 → 对账与帽检 → 受理铸引用块 → （可选清原 `@token`）→ 入暂存 + 经
   * 既有 `insertImagePlaceholder()` 插占位行。任一门不过零副作用返 false。
   */
  private stageImageFilePath(
    absolutePath: string,
    clearToken?: { readonly start: number; readonly end: number },
  ): boolean {
    const intake = this.imageIntake;
    if (intake === undefined) return false;
    const payload = readImageFilePayload(absolutePath);
    if (payload === null) return false;
    // 贴图前对齐账面（与 ctrl+v 路同律——见 stageClipboardImage）
    this.reconcileYieldExitStagedImages();
    const pastingInYield = this.editor.isSearchingHistory() || this.editor.model.isBrowsingHistory();
    if (!pastingInYield) this.trimStaleStagedImages(this.editor.model.getText());
    const stagedCountForCap = pastingInYield
      ? this.stagedImages.filter((ref) => !this.yieldOwnedImages.includes(ref)).length
      : this.stagedImages.length;
    // 每消息累积帽（冷读闸 P3②）：变体面保守姿态——超帽静默回退原文本
    if (stagedCountForCap >= PASTE_IMAGE_MAX_STAGED) return false;
    let refs: readonly ImageRefContent[];
    try {
      refs = intake([payload]);
    } catch {
      return false; // 受理拒静默回退原文本
    }
    if (refs.length === 0) return false;
    if (pastingInYield) this.abandonYieldOwnedImages(); // 受理成功即弃原稿旧图（Wave 1 三轮阻断 #1）
    if (clearToken !== undefined) {
      // R52：受理成功后才清原 `@...` token（失败路保留原 token 供文本代换）
      const cursor = this.editor.model.getCursor();
      this.editor.model.replaceToken(cursor.line, clearToken.start, clearToken.end, '');
    }
    this.stagedImages.push(...refs);
    this.insertImagePlaceholder();
    return true;
  }

  /**
   * 暂存图归属律对账（Wave 1 整分支冷读闸第二轮——根因修，替掉逐路径打旗）：
   * 暂存图属于「真实草稿」，不属于「稿面上正显示的东西」。编辑器每变一帧必经
   * 本位（onChange 单源），按前后两帧让位态判形：
   * - **让位帧**（历史浏览态 / 回搜态——↑↓ 浏览换稿、回搜预览 / 还原帧）：只
   *   记态，账面不动（让位不伤图账既有承诺——reconcileStagedImageMarkers 让位形②）；
   * - **离场帧**（上一帧在让位态、本帧不在）：现文与让位前草稿（draftTextBeforeYield）
   *   全文相等 = 回到了进入前的那份真实草稿（↑ 后 ↓ 还原、Esc 取消回搜）→ 保留；
   *   不等 = 没有回到原稿（直接提交史目的提交清稿帧、在史目上打字、ctrl+r 采编
   *   后的提交）→ 原稿已弃，原稿所属的暂存图清账 + 清稿单槽一并作废。判据取全文
   *   相等不取占位计数——史目稿里的字面 `[图片]` 独立行与真占位同形，计数分不开；
   *   清账射界取**身份集**（yieldOwnedImages——首入让位态帧的账面全体），不整账
   *   清空：让位期间新贴的图不属原稿（见该字段注）。
   * - **其余非让位帧**：让位前草稿留底滚为现文。
   * 调用位在 reconcileStagedImageMarkers / reconcileClearedDraftImages 之前——离场
   * 清账先结，后两路见空账即零动作，三路不互相回填。**读前对账**：采编
   * （acceptHistorySearch）只清回搜账、不发 change 帧——离场在两帧之间不可见，
   * 账面读位（未折叠净稿 unfoldedNetDraft、入史缝 netHistoryText）读前先过本位
   * 结清（幂等：已结清即零动作）。返回值 = 本帧是否**离场帧**（上一帧在让位态、
   * 本帧不在）——离场帧的前帧全文是史目稿，占位行差分不得以它为前帧（Wave 1
   * 整分支冷读闸第三轮阻断项：归稿帧 prev = 含字面 `[图片]` 的史目，差分把字面
   * 当被删占位、弹掉原稿真图），调用位据此让 reconcileStagedImageMarkers 只滚帧。
   */
  private reconcileYieldExitStagedImages(): boolean {
    const text = this.editor.model.getText();
    // R35 切焦换稿 / R37 应答窗借窗换稿属程序设值帧——不是离场弃稿，重置让位态并滚留底
    if (this.draftSwitching || this.askDraftSwap) {
      this.prevFrameYielded = false;
      this.yieldOwnedImages = [];
      this.draftTextBeforeYield = text;
      return false;
    }
    if (this.editor.isSearchingHistory() || this.editor.model.isBrowsingHistory()) {
      if (!this.prevFrameYielded) this.yieldOwnedImages = [...this.stagedImages]; // 首入让位态：记下原稿所属图的身份集
      this.prevFrameYielded = true; // 让位帧：只记态（账面不动）
      return false;
    }
    const leftYield = this.prevFrameYielded;
    if (leftYield && text !== this.draftTextBeforeYield) this.abandonYieldOwnedImages(); // 离场未归稿：原稿已弃
    this.prevFrameYielded = false;
    this.yieldOwnedImages = [];
    this.draftTextBeforeYield = text;
    return leftYield;
  }

  /**
   * 弃原稿所属暂存图（暂存图归属律清账单源——离场未归稿帧与让位态贴图受理成功位
   * 共用）：按身份集（yieldOwnedImages）从账面剔除原稿的图，清稿单槽一并作废
   * （单槽的被清稿亦随原稿弃）。**让位态贴图就地弃**（Wave 1 整分支冷读闸第三轮
   * 阻断项）：历史浏览态下贴图——占位入稿帧即离场帧、原稿必然被弃，不等离场帧的
   * 全文比对判：新占位入稿后的现文可能恰与带图原稿全文相等（原稿 `[图片]` + 换行
   * + 史目、史目恰为上次带图提交剥占位后的入史词面——日常高频形），全文比对会误判
   * 「归稿」而连坐新图、反挂旧图。受理成功后才弃——受理失败（拒 / 抛）不伤原稿账。
   */
  private abandonYieldOwnedImages(): void {
    if (this.yieldOwnedImages.length > 0) {
      this.stagedImages = this.stagedImages.filter((ref) => !this.yieldOwnedImages.includes(ref));
    }
    this.yieldOwnedImages = [];
    this.clearedDraftStagedImages = null;
    this.clearedDraftText = null;
  }

  /**
   * 占位行对账滚帧（57 轮件③修B）：编辑器每变必经（onChange 单源——model
   * notify() 契约），prev/next 两帧占位行差分 → 被删占位从暂存清单弹除
   * （FIFO 取首在「多图部分删占位」形错挂——被删的图上行、留下的图被弃）。
   * 三让位形（让位也滚帧——帧连续是差分前提）：
   * ① 暂存空：纯记账零对账（对账只服务在账图）；
   * ② 回搜态 + 历史浏览态：预览/还原与 ↑↓ 浏览换稿均非用户删稿（57 轮
   *   闸 P1——browse 换稿帧 prev 占位「消失」会被判删弹空账、↓ 还原不可
   *   不可逆，让位保「浏览不伤图账」零漂移）；让位结束后的首个非让位帧先经
   *   暂存图归属律（reconcileYieldExitStagedImages——未回到让位前草稿即清账，
   *   调用位在本位之前），贴图入口另按 trimStaleStagedImages 修裁陈账；
   * ③ 空稿帧（next === ''）：终态清稿两义位不辖——提交清（editor 先
   *   model.submit 清稿后 onSubmit，彼时暂存待 consumeStagedImages 消费，
   *   此帧弹除即全灭）/ 程序清稿（ctrl+d 与 ask 窗两腿自持显式清账）/ 用户
   *   删空（提交期 markerCount=0 兜底不附图）；
   * ④ 离场帧（leaveFrame——上一帧在让位态、本帧不在；Wave 1 整分支冷读闸第三
   *   轮阻断项）：只滚帧不差分不修裁——离场帧的前帧全文是史目稿而非真实草稿的
   *   前一帧：归稿帧（↑ 后 ↓ 还原、Esc 取消回搜、浏览态 undo）prev = 含字面
   *   `[图片]` 独立行的史目、next = 带真占位的原稿，差分会把史目字面当被删占位
   *   弹掉原稿真图；离场弃稿帧的原稿图已由归属律按身份集清账，亦无差分可做。
   */
  private reconcileStagedImageMarkers(leaveFrame = false): void {
    const next = this.editor.model.getText();
    const prev = this.imageMarkerFrameText;
    this.imageMarkerFrameText = next;
    if (this.draftSwitching || this.askDraftSwap) return; // R35 / R37 换稿帧：让位也滚帧（帧连续是差分前提）——换稿既不入槽也不弹账
    if (leaveFrame) return; // ④ 离场帧：只滚帧（前帧是史目稿——差分无意义且有害）
    if (this.stagedImages.length === 0 || prev === next) return;
    if (this.editor.isSearchingHistory() || this.editor.model.isBrowsingHistory() || next === '') return;
    const beforeLen = this.stagedImages.length;
    this.stagedImages = dropStagedImagesForDeletedMarkers(prev, next, this.stagedImages);
    this.trimStaleStagedImages(next); // 陈账修裁（让位帧期间占位「消失」不经差分——见该位头注）
    // R67 删一条后重编：确有暂存图被弹除且仍有暂存图在场时，就地重标余下占位行 1..N，
    // 同步帧缓冲与让位留底（无暂存或无删除不触碰用户手敲文本）
    if (
      this.stagedImages.length > 0 &&
      this.stagedImages.length < beforeLen &&
      this.editor.model.renumberImagePlaceholderLines(renumberImageMarkerLines)
    ) {
      const renumbered = this.editor.model.getText();
      this.imageMarkerFrameText = renumbered;
      this.draftTextBeforeYield = renumbered;
    }
  }

  /**
   * 暂存图陈账修裁（Wave 1a 冷读闸第二轮）：维持不变量「暂存图数 ≤ 现稿占位
   * 行数」。差分对账只认「看得见的删除」——回搜预览帧、历史浏览换稿帧让位
   * 期间占位的消失不经差分；让位离场的陈图自 Wave 1 整分支冷读闸第二轮起归
   * 暂存图归属律清账（reconcileYieldExitStagedImages——离场帧先于本位结账），
   * 本位维持为差分尾的残帽兜底与贴图入口对齐位。两处消费：
   * ① 对账滚帧尾（非让位、非空帧）按现帧占位数修裁；② 贴图入口 push 前
   * （占位尚未入稿——账面须先对齐现稿，否则占位帧上「取首」会留陈图弃新图）。
   * 让位帧与空稿帧不修裁（空稿帧 = 提交清 / 可逆清稿——暂存待
   * consumeStagedImages 消费或入清稿单槽，见 reconcileClearedDraftImages）。
   */
  private trimStaleStagedImages(text: string): void {
    if (this.stagedImages.length === 0) return;
    const keep = splitImageMarkerLines(text).markerCount;
    if (this.stagedImages.length > keep) this.stagedImages = this.stagedImages.slice(0, keep);
  }

  /**
   * 清稿暂存图单槽对账（Wave 1a 冷读闸清偿——R26 ⑤「清稿是可撤销的编辑事务」
   * 与暂存图账对读；prev = 前帧全文、现帧取编辑器现值）。两帧形：
   * - **清空帧**（现帧空）：可逆清稿——ctrl+c 清稿走 setText('')（pushUndo，
   *   canUndo 真）与 undo 复原后的 redo 回空同形；提交清（model.submit 先清
   *   undo 栈——canUndo 恒假）不在内、应答车两清稿位（inputAsk 在场——暂存图已
   *   移入 R37 草稿快照、账面恒空）不在内。
   *   被清稿须含占位行且暂存图非空——取 min(占位数, 暂存数) 随稿入槽、账面清零
   *   （原 ctrl+c 显式清账位与本位同义——单源）；被清稿全文随槽记录。被清稿
   *   无占位（历史浏览态下清稿——被清的是史目稿，原稿的图属让位帧遗留陈账）
   *   不入槽只清账（Wave 1a 冷读闸第二轮：修前入槽，撤销帧把原稿的图回填进
   *   无占位的史目稿，再贴新图即错挂旧图）；
   * - **撤销帧**（前帧空 → 现帧非空且 canRedo——undo() 把现态推 redo 栈，只有
   *   undo 能在空稿后产出该形；手敲 / ↑ 召回 / setText 回填 / ctrl+v 贴图皆
   *   新编辑步或非 undo 路，redo 域已弃或从未开）且**现帧全文 === 槽记录的被清
   *   稿**：槽回填账面（撤销复原的稿 = 被清的原稿，图随行）；
   * - **换稿帧**（R37——askDraftSwap 守卫位）：应答窗开窗清稿与空队退役恢复两处
   *   程序换稿的 change 帧整段让位（不入槽不回填——恢复帧与撤销帧同貌，靠
   *   canRedo 判据本不误判，显式让位不依赖调用序的隐式不变式）；
   * - 其余任何帧：槽即弃（单槽只在清空帧与紧随其后的撤销帧之间有效）。
   * 调用位在 reconcileStagedImageMarkers 之后（占位行差分先结——撤销帧回填时
   * 前帧为空、差分零动作，回填后下一帧以前帧=复原稿继续差分，账目连续）；
   * 暂存图归属律离场清账（reconcileYieldExitStagedImages）在本位之前——历史
   * 浏览态下清稿的 change 帧先清空账面，本位的清空帧判据即不达（两路不互相
   * 回填；乙-3 旗维持为镜像防御位）。
   */
  private reconcileClearedDraftImages(prev: string): void {
    if (this.draftSwitching) return; // R35 换稿帧：显式让位——换稿非清稿（单槽由 swapFocusDraft 随会话清）
    const next = this.editor.model.getText();
    if (prev === next) return;
    const model = this.editor.model;
    // 换稿帧守卫（R37）：应答窗开窗清稿 / 空队退役恢复两处程序换稿的 change 帧——
    // 非用户清稿亦非 undo，不入槽不回填（恢复帧「prev 空 → 现帧非空」与撤销帧同貌，
    // 靠 canRedo 判据本不误判——此处显式让位，不依赖调用序的隐式不变式）
    if (this.askDraftSwap) return;
    if (next === '') {
      // 可逆清稿帧（应答车两清稿位 inputAsk 在场——草稿车道一票让位，不入槽）
      if (this.inputAsk === null && this.stagedImages.length > 0 && model.canUndo()) {
        // 历史浏览态下被清的是史目稿（乙-3——哪怕史目含手敲 `[图片]` 独立行）一律不入槽只清账；
        // 否则被清稿含占位才入槽，入槽数 = min(占位数, 暂存数)——被清稿全文随槽记录
        if (!this.clearingBrowsingHistory) {
          const markers = splitImageMarkerLines(prev).markerCount;
          if (markers > 0) {
            this.clearedDraftStagedImages = this.stagedImages.slice(0, markers);
            this.clearedDraftText = prev;
          }
        }
        this.stagedImages = [];
      }
      return;
    }
    if (this.clearedDraftStagedImages === null) return;
    // 撤销帧：前帧空 + 可重做 + 现帧即槽记录的被清稿（全文相等）
    const undoFrame =
      prev === '' && this.inputAsk === null && model.canRedo() && model.getText() === this.clearedDraftText;
    if (undoFrame) this.stagedImages = this.clearedDraftStagedImages; // 槽回填（撤销复原稿 = 被清的原稿，图随行）
    this.clearedDraftStagedImages = null;
    this.clearedDraftText = null;
  }

  /**
   * 未折叠净稿单源（Wave 1b 冷读闸乙-2）：暂存图在场时只剥独占 `[图片]` 占位行、
   * **不折叠前导空行**（首个非占位行为空行或以空白起手即 `/^\s/` 为真），令提交路
   * `handleSubmit`、提交前门 `blockUnroutableCommand`、`netDraftText`（footer
   * shell 态与 Tab 排除位）及 `echoGateFirstLine` 四处首空白/直达/命令判据同源；
   * 暂存空恒返原稿（手敲 `[图片]` 字面零误伤）。暂存图归属律两条（Wave 1 整分支
   * 冷读闸第二轮）：① 读前先过让位离场对账（采编 exitHistoryBrowsing 不发 change
   * 帧——离场在两帧之间不可见，不结清则读位仍按原稿暂存图剥史目字面）；② 让位态
   * （历史浏览 / 回搜）恒不剥——暂存图属于真实草稿，不属于稿面上正显示的史目稿：
   * 浏览 `[图片]\n!ls`、`[图片]\n/xxx` 史目时 footer 不闪 shell 态、提交前门不把
   * 史目剥成命令误拦（与随后的提交清稿帧归属律清账同判）。
   */
  private unfoldedNetDraft(draft: string): string {
    if (this.stagedImages.length === 0) return draft;
    this.reconcileYieldExitStagedImages(); // 读前对账（幂等）
    if (this.stagedImages.length === 0) return draft; // 离场清账已结——原稿的图不再剥现稿
    if (this.editor.isSearchingHistory() || this.editor.model.isBrowsingHistory()) return draft; // 让位态恒不剥
    return stripImageMarkerLinesUnfolded(draft);
  }

  /**
   * 净稿全文（Wave 1a 冷读闸第二轮 + Wave 1b 乙-2 收口）：经 unfoldedNetDraft 单源
   * 供 footer shell 态与 Tab 直达稿排除位——`[图片]\n!x` 为直达稿、`[图片]\n !x` 与
   * `[图片]\n\n!x` 均判逃逸非直达，与提交路终点一致。
   */
  private netDraftText(): string {
    return this.unfoldedNetDraft(this.editor.model.getText());
  }

  /**
   * 等回声预置门的斜杠判据首行（63 轮件 G + 乙-2 同源）：经 unfoldedNetDraft 取
   * 首行——`[图片]\n/cmd` 判命令不置 awaitingEcho、`[图片]\n\n/cmd` 判逃逸送模型
   * 照置 awaitingEcho；暂存空恒原始首行。
   */
  private echoGateFirstLine(): string {
    return this.unfoldedNetDraft(this.editor.model.getText()).split('\n')[0] ?? '';
  }

  /**
   * 提交期暂存图消费：占位行计数 × 暂存数取小定附图数 + 占位行剥除 + 清账。
   * 多图部分删占位的**身份化解挂**发生在编辑期（reconcileStagedImageMarkers
   * 按被删占位序位弹对应暂存图——57 轮件③修B）；本方法的计数 × 取小只是
   * 提交期残帽（对账后两数恒等的兜底——手敲占位混排形防幽灵挂附）。「删占
   * 位即解除挂附」的交互承诺由编辑期对账兑现；撤销恢复占位不复挂（新增占位
   * 零动作）。暂存空不剥（手敲 `[图片]` 文本零误伤——剥除只在真有暂存图的
   * 提交发生）；占位多于暂存时剥全部占位（手敲+直贴混合稿归直贴数——保守
   * 防幽灵占位）。史目稿的提交（浏览态直接 Enter / 回搜采编后提交）到此恒
   * 空账——提交清稿帧已是让位离场帧，归属律先清（reconcileYieldExitStagedImages），
   * 史目里的字面 `[图片]` 不被剥、原稿的图不挂。
   */
  /**
   * 暂存图只读预览（R60 预检消费位——与 consumeStagedImages 同判据但不清账）：
   * 浏览态 / 回搜态不把原稿暂存图挂到史目上（暂存图归属律），非让位态按占位行数
   * 取待附图切片与剥占位后的净稿。
   */
  private peekStagedImagesFor(draft: string): { text: string; images: readonly ImageRefContent[] } {
    if (this.stagedImages.length === 0) return { text: draft, images: [] };
    this.reconcileYieldExitStagedImages();
    if (this.stagedImages.length === 0) return { text: draft, images: [] };
    if (this.editor.isSearchingHistory() || this.editor.model.isBrowsingHistory()) {
      return { text: draft, images: [] };
    }
    const split = splitImageMarkerLines(draft);
    const attachCount = Math.min(split.markerCount, this.stagedImages.length);
    if (attachCount === 0) return { text: draft, images: [] };
    return { text: split.text, images: this.stagedImages.slice(0, attachCount) };
  }

  /**
   * 提交预检宿主路由（R60——07 §4.1 L253 批注）：应答车与命令形（退出词 /
   * 本地命令 / `!` 直达 / 通道命令）不走模型故跳过预检，其余普通消息走装配注入
   * `preflightSubmit` 三检（模型不在目录 / 凭证未就绪 / 模型不支持图）。
   */
  private runSubmitPreflight(_expanded: string, images: readonly ImageRefContent[]): string | null {
    if (this.inputAsk !== null || this.preflightSubmit === undefined) return null;
    // R64：bash 态稿面正文不含 `!` 前缀，直达本地 shell 不走模型——跳过模型预检
    if (this.editor.model.isBashMode()) return null;
    const rawExpanded = this.editor.model.getExpandedText();
    const netLeadingWhitespace = /^\s/.test(this.unfoldedNetDraft(rawExpanded));
    const peeked = this.peekStagedImagesFor(rawExpanded);
    const submitText = peeked.text.trim();
    const commandForm = !/^\s/.test(rawExpanded) && !netLeadingWhitespace;
    if (commandForm) {
      const stem = submitText.split(/\s+/)[0] ?? '';
      // 退出词 / 本地命令 / `!` 直达 / `/` 命令尝试不走模型（已注册命令直达处理器；
      // Enter 路未知命令归 R06 拦；忙态 Tab 候跑命令归 R65 命令件入队），一律跳过模型预检。
      // 甲 M2：纯文本 bashMode 已在上方 isBashMode() 跳过，此处仅当暂存图占位剥除后露出 `!`
      // 才跳过模型预检——字面 `!`（如 seedDraft('!hello') 非 bashMode）须正常过模型预检
      if (stem === `/${EXIT_WORD}` || EXIT_WORD_ALIASES.some((alias) => stem === `/${alias}`)) return null;
      if (stem.startsWith('/') && this.findLocalCommand(stem.slice(1)) !== undefined) return null;
      if (this.stagedImages.length > 0 && peeked.images.length > 0 && submitText.startsWith('!')) return null;
      if (parseSlashCommandName(submitText) !== null) return null;
    }
    if (submitText === '' && images.length === 0) return null;
    return this.preflightSubmit(this.sessionId, submitText, images);
  }

  /**
   * 提交后落账前同步拒绝的原稿回填（R60——07 §4.1 L253 批注）：
   * - 被拒原稿置前、与当前现稿按换行合并（含图则放前重建占位行并回挂 `stagedImages`）；
   * - 不重入输入史；一次 `setText` 推入 undo 栈一步可撤；
   * - R37 应答窗开窗期被拒回填进 `askDraftSnapshot`（不扰当前应答框，收窗后自然带出）。
   */
  restoreRejectedSubmission(text: string, images?: readonly ImageRefContent[]): void {
    const imgs = images ?? [];
    const markerLines = imgs.map((_, i) => imagePlaceholderText(i + 1));
    const restoredParts = [...markerLines, ...(text !== '' ? [text] : [])];
    const restoredText = restoredParts.join('\n');
    if (restoredText === '' && imgs.length === 0) return;

    // R37 应答窗开窗期：合入快照稿（被拒在前、原快照稿在后），不扰当前应答输入；
    // R67：两段合并后占位统一按 1..N 重编号；
    // 甲 B1（R64 × R60 × R37）：原快照处于 bashMode 时先展开粘贴标记并还原前导 `!`，
    // 合入普通被拒消息后显式退出 bashMode 并清理失效 markers，绝不误走 runDirectShell
    if (this.inputAsk !== null && this.askDraftSnapshot !== null) {
      const snap = this.askDraftSnapshot;
      const wasBash = snap.draft.bashMode === true;
      const keepBashMode = wasBash && restoredText === '';
      let existing: string;
      if (wasBash) {
        const expanded = snap.draft.lines
          .map((line) => {
            const parsed = parsePasteMarker(line);
            return parsed === null ? line : (snap.draft.markers.get(parsed.id) ?? line);
          })
          .join('\n');
        existing = keepBashMode ? expanded : `!${expanded}`;
      } else {
        existing = snap.draft.lines.join('\n');
      }
      const combined = existing === '' ? restoredText : `${restoredText}\n${existing}`;
      const rawLines = combined.split('\n');
      const lines = renumberImageMarkerLines(rawLines) ?? rawLines;
      const last = lines[lines.length - 1] ?? '';
      this.askDraftSnapshot = {
        ...snap,
        draft: {
          ...snap.draft,
          lines,
          cursorLine: lines.length - 1,
          cursorCol: last.length,
          bashMode: keepBashMode ? true : undefined,
          markers: wasBash && !keepBashMode ? new Map() : snap.draft.markers,
        },
        stagedImages: [...imgs, ...snap.stagedImages],
      };
      return;
    }

    // 浏览态 / 回搜态先收场回到真实草稿再合并
    if (this.editor.isSearchingHistory()) this.editor.model.cancelHistorySearch();
    if (this.editor.model.isBrowsingHistory()) {
      while (this.editor.model.isBrowsingHistory()) {
        this.editor.model.navigateHistory(1);
      }
    }
    this.reconcileYieldExitStagedImages();
    // 甲 M3：合并前取规范展开全文（保留 bashMode 前导 `!` 与粘贴标记原文），写回时临时
    // 关闭 bashMode 吸收避免普通被拒消息被误吸为 shell 命令
    const current = this.editor.model.getEffectiveExpandedText();
    const mergedRaw = current === '' ? restoredText : `${restoredText}\n${current}`;
    const mergedRawLines = mergedRaw.split('\n');
    const merged = (renumberImageMarkerLines(mergedRawLines) ?? mergedRawLines).join('\n');
    this.stagedImages = [...imgs, ...this.stagedImages];
    this.askDraftSwap = true;
    const prevBashEnabled = this.editor.model.isBashModeEnabled();
    this.editor.setBashModeEnabled(false);
    try {
      this.editor.setText(merged);
      this.imageMarkerFrameText = this.editor.model.getText();
      this.draftTextBeforeYield = this.imageMarkerFrameText;
    } finally {
      this.editor.setBashModeEnabled(prevBashEnabled);
      this.askDraftSwap = false;
    }
    this.syncFooterHint();
    this.syncEmptyGuide();
    this.touchFixed();
  }

  /**
   * 编程种草稿（R61 CLI 初始 prompt——07 §4.1 L807 执法律⑥）：起屏时先将
   * 初始 prompt 种入 composer 草稿（可见可编辑——与 R05 首帧草稿态同构），
   * 同步教学提示与空态引导。丁 D-2：写稿期间临时关闭 bashMode 吸收，确保
   * `berry "!hello"` 初始 prompt 按普通消息提交、绝不误吸为本地 shell 执行。
   */
  seedDraft(text: string): void {
    const prevBashEnabled = this.editor.model.isBashModeEnabled();
    this.editor.setBashModeEnabled(false);
    try {
      this.editor.setText(text);
    } finally {
      this.editor.setBashModeEnabled(prevBashEnabled);
    }
    this.syncFooterHint();
    this.syncEmptyGuide();
    this.touchFixed();
  }

  /**
   * 受保护态判据（R61 CLI 初始 prompt 自动提交门）：副屏（如 `/setup` 向导）、
   * 浮层面板（如审批/选择）或应答窗任一在场即视为受保护态——初始 prompt 仅保留
   * 草稿不自动提交。
   */
  hasProtectedUiState(): boolean {
    return this.stack.size > 0 || this.inputAsk !== null || this.driver.fullOpen;
  }

  /**
   * 编程触发提交当前编辑器草稿（R61 自动提交消费位）：走 `editor.submit()` 单源
   * （帽判 / 提交前门 / R60 预检 / 入史双跳 / onSubmit 全链路照走）。
   */
  submitDraft(): boolean {
    this.presetAwaitingEcho();
    return this.editor.submit();
  }

  /**
   * 中断后排队件合并回填编辑器（R59——07 §4.1 L253 / 04 §4 L172 用户中断例外）：
   * - 浏览态 / 回搜态先收场（与 R37 同律），避免写到史目上或误清原稿图；
   * - 与当前草稿换行连接（当前草稿在前，回填件按原序跟后），含图件回挂 `stagedImages`
   *   并经 `imagePlaceholderText` + `renumberImageMarkerLines`（R67）单源重建编号占位行；
   * - `editor.setText` 推入 undo 栈一步可撤 + info 通知行。
   */
  restoreInterruptedQueue(items: readonly RestoredQueueItemInput[]): void {
    if (items.length === 0) return;
    if (this.editor.isSearchingHistory()) this.editor.model.cancelHistorySearch();
    if (this.editor.model.isBrowsingHistory()) {
      // 退出历史浏览态回到用户原草稿
      while (this.editor.model.isBrowsingHistory()) {
        this.editor.model.navigateHistory(1);
      }
    }
    this.reconcileYieldExitStagedImages();
    // 甲 M3：合并前取规范展开全文（保留 bashMode 前导 `!` 与粘贴标记原文）；
    // 若现稿原在 bashMode 且后续拼入排队普通消息，写回时临时关闭 bashMode 吸收，
    // 保留 `!` 字符不丢用户输入同时避免把排队消息误当本地 shell 执行
    const current = this.editor.model.getEffectiveExpandedText();
    const parts: string[] = [];
    if (current !== '') parts.push(current);
    const restoredImages: ImageRefContent[] = [];
    let nextImgIdx = this.stagedImages.length + 1;
    for (const item of items) {
      for (const img of item.images) {
        parts.push(imagePlaceholderText(nextImgIdx));
        nextImgIdx += 1;
        restoredImages.push(img);
      }
      if (item.text !== '') parts.push(item.text);
    }
    const mergedRawLines = parts.join('\n').split('\n');
    const merged = (renumberImageMarkerLines(mergedRawLines) ?? mergedRawLines).join('\n');
    this.stagedImages = [...this.stagedImages, ...restoredImages];
    this.askDraftSwap = true;
    const prevBashEnabled = this.editor.model.isBashModeEnabled();
    this.editor.setBashModeEnabled(false);
    try {
      this.editor.setText(merged);
      this.imageMarkerFrameText = this.editor.model.getText();
      this.draftTextBeforeYield = this.imageMarkerFrameText;
    } finally {
      this.editor.setBashModeEnabled(prevBashEnabled);
      this.askDraftSwap = false;
    }
    this.syncFooterHint();
    this.syncEmptyGuide();
    this.touchFixed();
    this.notify(`已将排队中的 ${items.length} 条消息放回输入框`, { level: 'info' });
  }

  /**
   * 候跑斜杠命令件出队路由（R65——07 §4.1 L253 / 04 §4 候跑件两型）：
   * 供驱动出队回调 `onQueuedCommand` 经宿主装配注入调用（conversation 零 channels 边）：
   * - 路径起手或非法命令形 → 转普通消息提交并返 `'stop'`；
   * - 未注册命令 → info 行「未识别命令」并返 `'continue'`（不挡后续候跑件）；
   * - 退出词 → 零参执行退出返 `'stop'`，带参转消息返 `'stop'`；
   * - 本地命令 → 非内联带参转消息返 `'stop'`，否则执行并按信息类/模态类分流；
   * - 通道命令 → 执行（异常经 notify 兜底）并按 `QUEUED_COMMAND_CONTINUE` 与副屏/浮层
   *   在场态分流 `'continue'` / `'stop'`。
   */
  dispatchQueuedCommand(text: string): 'continue' | 'stop' {
    const trimmed = text.trim();
    const parsed = parseSlashCommandName(trimmed);
    if (parsed === null) {
      if (this.running) this.onSubmit?.(this.sessionId, trimmed);
      return 'stop';
    }
    const { name } = parsed;
    if (!this.isCommandRegistered(name)) {
      this.notify(UNKNOWN_COMMAND_TEXT(name), { level: 'info' });
      return 'continue';
    }
    const rest = trimmed.slice(1 + name.length).trim();
    // 退出词
    if (name === EXIT_WORD || EXIT_WORD_ALIASES.includes(name)) {
      if (rest !== '') {
        if (this.running) this.onSubmit?.(this.sessionId, trimmed);
        return 'stop';
      }
      this.maybeHandleExitWord(trimmed);
      return 'stop';
    }
    // 本地命令族
    const local = this.findLocalCommand(name);
    if (local !== undefined) {
      if (rest !== '' && local.inlineArgs === undefined) {
        if (this.running) this.onSubmit?.(this.sessionId, trimmed);
        return 'stop';
      }
      this.maybeHandleLocalCommand(trimmed);
      if (this.driver.fullOpen || this.stack.size > 0 || this.inputAsk !== null) return 'stop';
      return QUEUED_COMMAND_CONTINUE.has(local.name) ? 'continue' : 'stop';
    }
    // 通道命令
    if (this.dispatchCommand !== undefined) {
      void this.dispatchCommand(trimmed).catch((err: unknown) => {
        this.notify(`命令异常：${foldErrorText(err)}`, { level: 'error' });
      });
      if (this.driver.fullOpen || this.stack.size > 0 || this.inputAsk !== null) return 'stop';
      const canonical = this.lookupCommand?.(name)?.name ?? name;
      return QUEUED_COMMAND_CONTINUE.has(canonical) ? 'continue' : 'stop';
    }
    return 'continue';
  }

  /** 读取当前聚焦会话的分组排队快照（R58：queueGroupedFor 优先，其次 queueFor 返分组对象） */
  private readQueueGroups(): QueuePreviewGroups | null {
    if (this.queueGroupedFor !== undefined) {
      const grouped = this.queueGroupedFor(this.sessionId);
      return grouped ?? null;
    }
    if (this.queueFor !== undefined) {
      const raw = this.queueFor(this.sessionId);
      if (raw !== null && raw !== undefined && !Array.isArray(raw)) {
        return raw as QueuePreviewGroups;
      }
    }
    return null;
  }

  /** 读取旧单数组形 queueFor 快照（仅当未启用分组形时消费——兼容既有单测） */
  private readLegacyQueuePreviews(): readonly string[] | null {
    if (this.queueGroupedFor !== undefined || this.queueFor === undefined) return null;
    const raw = this.queueFor(this.sessionId);
    if (Array.isArray(raw)) return raw;
    return null;
  }

  private consumeStagedImages(text: string): { text: string; images: readonly ImageRefContent[] } {
    const staged = this.stagedImages;
    if (staged.length === 0) return { text, images: [] };
    this.stagedImages = []; // 每提交清账（未附图一并弃——不跨提交滞留）
    const split = splitImageMarkerLines(text);
    const attachCount = Math.min(split.markerCount, staged.length);
    if (attachCount === 0) return { text, images: [] };
    return { text: split.text, images: staged.slice(0, attachCount) };
  }

  /**
   * 入史词面变换（historyText 缝宿主侧——56 轮件 1e「重发即真值」× 暂存图归属律，
   * Wave 1 整分支冷读闸第二轮）：暂存在场且编辑器**不在**历史浏览态 / 回搜态 →
   * 剥 `[图片]` 占位行后净稿入史；暂存空恒等（手敲 `[图片]` 词面零误伤）；
   * 浏览 / 回搜态恒等——此时入史的是史目稿，原稿的暂存图不得去剥史目里的字面
   * `[图片]`（ctrl+c 清稿入史走 clearDraftToHistory：入史先于清稿，离场帧尚未
   * 发生、暂存仍在账上；不设本判即把史目改写成净稿再多录一条）。读前先过让位
   * 离场对账：回搜采编（Enter）只清回搜账、不发 change 帧——采编后紧接 ctrl+c
   * 时账面仍挂着原稿的图，不结清即把采编稿剥成净稿（清偿自检探针实红）。
   */
  private netHistoryText(text: string): string {
    if (this.stagedImages.length === 0) return text;
    this.reconcileYieldExitStagedImages(); // 读前对账（幂等）——采编离场未归稿即清账
    if (this.stagedImages.length === 0) return text;
    if (this.editor.isSearchingHistory() || this.editor.model.isBrowsingHistory()) return text;
    return splitImageMarkerLines(text).text;
  }

  /**
   * 退出词拦截：`/exit` 恰零参命中即走 onQuit——与 Ctrl+D 空框同一优雅
   * 退出路（07 §4.1 /exit 批定形注）。带参形 = 用法 fail-loud 提示不退出；
   * onQuit 柄缺席 = 诚实拒（不虚报律）。返回 true = 已终局消费（调用位不再
   * 下渗）。ask 接管窗由调用序天然排除（应答优先——'/' 开头文本是应答非
   * 命令，既有裁决）。隐藏别名 /quit（2026-12-02 TUI 对标 Codex 批 R06 批注②
   * ——翻了 2026-09-21 批A 退役注）：键入即生效、与正名同路，只从补全源与
   * /help 命令册隐去。
   */
  private maybeHandleExitWord(text: string): boolean {
    const trimmed = text.trim();
    const [stem, ...rest] = trimmed.split(/\s+/);
    const isExitWord = stem !== undefined && (stem === `/${EXIT_WORD}` || EXIT_WORD_ALIASES.includes(stem.slice(1)));
    if (!isExitWord) return false;
    if (rest.length === 0) {
      if (this.onQuit === undefined) {
        this.notify(`当前界面不支持 /${EXIT_WORD}——可按 Ctrl+D 退出`, { level: 'warn' });
        return true;
      }
      // R91 ①②：与 ctrl+d 空稿腿同一优雅退出路（先过运行中任务退出确认再出关闭帧调 onQuit）
      this.requestQuit('enter');
      return true;
    }
    // 带参形（/exit xxx / /quit xxx）——用法提示后终局消费，不退不出也不兜底进消息
    // （用法错误统一 error 档——R72，07 篇 L196「用法错误与任务门拒绝统一 error 档」）
    this.notify(`/${EXIT_WORD} 不带参数（退出 TUI——效果同 Ctrl+D）`, { level: 'error' });
    return true;
  }

  /**
   * 读运行中任务数（R91 ①——柄缺席或抛错 fail-open 归 0，旧装配零行为变化）。
   */
  private readRunningTaskCount(): number {
    if (this.countRunningTasks === undefined) return 0;
    try {
      const count = this.countRunningTasks(this.sessionId);
      return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
    } catch {
      return 0;
    }
  }

  /**
   * 浮层 / 副屏 ctrl+d 退出柄单源（Wave 3b R91 ①②）：先由面板自身收层 / 收副屏，
   * 再统一转 `requestQuit('d')` 过运行中任务退出确认与关闭期反馈。
   */
  private quitFromOverlay(): (() => void) | undefined {
    return this.onQuit === undefined ? undefined : () => this.requestQuit('d');
  }

  /**
   * 退出请求统一收口（R91 ①②——ctrl+d 空稿腿、ctrl+c 闲态空稿/模态不处理腿、`/exit` / `/quit`、
   * 浮层与副屏收层后转退出共用）：
   * - `onQuit` 缺席或已进入关闭期 → 静默早退；
   * - 存在非聚焦在飞会话或 running / stopping Job（N ≥ 1）→ 弹两值退出确认面板；
   * - N === 0 → 直接出关闭期反馈帧并调 `onQuit`。
   */
  private requestQuit(activationKey?: string): void {
    if (this.onQuit === undefined || this.shuttingDown) return;
    const runningCount = this.readRunningTaskCount();
    if (runningCount >= 1) {
      this.openExitConfirm(runningCount, activationKey);
      return;
    }
    this.commitQuit();
  }

  /**
   * 弹运行中任务退出确认面板（R91 ①——07 §4.1 L252）：
   * 安全项「留下」排前预选、确认项「停止任务并退出」排后；Esc / ctrl+c = 留下且不发中断
   * （非 ask 层——`handleInterruptKey` ③ 仅对 `question` ask 发中断）；激活键武装 R94
   * 1s 过渡守卫防连发误触。
   */
  private openExitConfirm(count: number, activationKey?: string): void {
    if (this.exitConfirmHandle !== null && !this.exitConfirmHandle.closed) return;
    this.closePicker();
    this.driver.discardPendingInput('escape+preedit');
    this.disarmBacktrack();
    this.disarmLeaderWindow();
    this.closeShortcuts(); // R158：退出确认面板拥有完整键面——速查同收
    this.editor.cancelPendingJump();
    this.editor.clearPendingPreedit();
    this.autocompleteCompleter.cancel();
    this.popup.applyResult(null);
    const panel = new ConfirmPanel({
      message: `退出并停止 ${count} 个运行中任务？`,
      subtitle: '退出后这些任务会停止。',
      choices: {
        cancelLabel: '留下',
        confirmLabel: '停止任务并退出',
      },
      theme: this.theme,
    });
    const handle = this.stack.open(panel);
    this.exitConfirmHandle = handle;
    if (activationKey !== undefined) {
      this.stack.armViewTransitionGuard(activationKey);
    }
    panel.onFinish = (confirmed) => {
      if (this.exitConfirmHandle === handle) this.exitConfirmHandle = null;
      handle.close();
      if (confirmed) {
        this.commitQuit();
      } else {
        this.touchFixed();
      }
    };
    this.touchFixed();
  }

  /** 退出请求成立后的终局执行：同步绘一帧关闭期反馈 → 调装配退出柄恰一次 */
  private commitQuit(): void {
    if (this.shuttingDown) return;
    this.showShutdownFeedback();
    this.onQuit?.();
  }

  /**
   * TUI 本地命令族拦截（07 §4.1 命令面增补批——/exit 同律不穿透）：`/name`
   * 恰零参命中 → run() 终局；带参形 = 用法 fail-loud 提示后终局（不执行也
   * 不兜底进模型消息）；未命中返 false 落通道命令柄。ask 应答窗由调用序
   * 天然排除（退出词先行同判——'/' 开头文本是应答非命令）。别名
   * （TuiLocalCommand.aliases——R27 批注「TUI 本地拦截族同位」）随主名条目
   * 分发；带参提示词面用正名（别名带参亦指路正名语义）。
   *
   * 内联实参位（R39——TuiLocalCommand.inlineArgs 在场）：带参形走 run(argv)
   * 终局；argv = 词干后的空白切分（与提交前门校验位同源同值——前门已放行，
   * 此处为清稿后的执行位）。防御位：前门缺席 / 判据面错位形下再校验一次，
   * 不过则**还原草稿**（整替单源路 setText + 空稿引导对账——「清稿后判则
   * 复原语义不成立」的补救腿，生产链不可达）+ warn 提示；两段异常面同
   * 零参 run()（命令异常 error 兜底不崩）。
   */
  private maybeHandleLocalCommand(text: string): boolean {
    const trimmed = text.trim();
    if (this.localCommands.length === 0 || !trimmed.startsWith('/')) return false;
    const stem = (trimmed.split(/\s+/, 1)[0] ?? '').slice(1); // 首 token 去斜杠（词干）
    const spec = this.findLocalCommand(stem);
    if (spec === undefined) return false;
    if (trimmed !== `/${stem}`) {
      const inline = spec.inlineArgs;
      if (inline !== undefined) {
        const argv = trimmed.split(/\s+/).slice(1);
        const raw = trimmed.slice(stem.length + 1).trim();
        const problem = inline.validate(argv, raw);
        if (problem !== null) {
          // 防御位（前门已拦——仅 blockedSubmission 缺席 / 混合稿判据面错位可达）：
          // 还原草稿 + 提示（整替单源路旁路必随 syncEmptyGuide——斜杠回填对账律位同形；
          // 用法错误统一 error 档——R72）
          this.editor.setText(trimmed);
          this.syncEmptyGuide();
          this.notify(problem, { level: 'error' });
          return true;
        }
        try {
          inline.run(argv, raw);
        } catch (err: unknown) {
          // 执行体异常不静默不崩进程——零参 run() 同句单源（dispatchCommand 路同形）
          this.notify(`命令异常：${foldErrorText(err)}`, { level: 'error' });
        }
        return true;
      }
      // 带参形——用法提示后终局消费，不执行也不兜底进消息（用法错误统一 error 档——
      // R72：`/vim xxx` 等带参形回执 level=error，修前 warn）
      this.notify(`/${spec.name} 不带参数（${spec.description}）`, { level: 'error' });
      return true;
    }
    try {
      spec.run();
    } catch (err: unknown) {
      // 执行体异常不静默不崩进程——呈现面兜底（dispatchCommand 路同句单源：
      // 同为提交路由的命令执行体，错误面处理不分叉；真装配下无此包会升格
      // uncaughtException 走崩溃编舞 exit(1)）；foldErrorText 同源（组α）
      this.notify(`命令异常：${foldErrorText(err)}`, { level: 'error' });
    }
    return true;
  }

  /** 本地命令族按词干查条目（主名或别名可中——R27 批注别名第二查找键） */
  private findLocalCommand(stem: string): TuiLocalCommand | undefined {
    return this.localCommands.find((command) => command.name === stem || command.aliases?.includes(stem) === true);
  }

  /**
   * 聚焦会话任务进行中判据（R27 任务门射程）= 在飞净计数 > 0 **或** 任务行忙态
   * （working / thinking / generating / retrying——与 Tab 入队判据（taskLine.isBusy）
   * 同源）**或** 聚焦会话退避窗在账（retryWaitBySession——呈现态读不到的窗：
   * repaint 只读在飞计数时退避窗内的会话被重建成闲态，事件账兜底门不敞）。
   * 件 7 各会话在飞净计数（agent_start +1 / agent_end −1）只覆盖「代理轮
   * 在飞」段；`agent_end{failed}` 即减一、随后 `retry_wait_start` 把任务行置
   * retrying 等退避后续跑——该退避窗 run 并未终态（终态揭示在 retry_wait_end
   * {aborted|exhausted}），在飞净计数却已归零。Wave 1a 冷读闸清偿：原单读在飞
   * 计数致退避窗内 /vim、/reload、/danger、/update 等 false 组命令直接放行（规范
   * 取 false 是安全面——在飞 run 期重载插件/自更新/越档避开）。多会话「切焦不
   * 打断——in-flight run 跨切焦继续」成文语义下门只辖聚焦会话（任务行随
   * applyFocusedEvent 只记聚焦会话态；他会话在飞不拦）。
   */
  private focusedTaskRunning(): boolean {
    // 三读并立：在飞净计数（代理轮在飞）/ 任务行忙态（呈现态——与 Tab 入队判据同
    // 源）/ 退避窗事件账（呈现态读不到的窗——repaint 重建后由本账兜底，见 onRepaint）
    const inFlight = (this.inFlightBySession.get(this.sessionId) ?? 0) > 0;
    return inFlight || this.taskLine.isBusy || this.retryWaitBySession.has(this.sessionId);
  }

  /**
   * 聚焦会话驱动在飞判据（R65 命令稿电容位——07 篇 L271 2026-12-09 批注 ⑧ ⑩(h)）：
   * 在飞净计数 > 0 或退避窗在账。与 `focusedTaskRunning` 的差 = **不读任务行忙态**
   * ——态⑤ 呈现期驱动可闲（手动 /compact 在轮间跑），Tab 候跑的 `/词` 稿按驱动态
   * 分流：驱动在飞才入队、否则即时执行（队列无压缩消费位，入队会滞到下一 run）。
   * 任务门（R27）仍读 `focusedTaskRunning`（含⑤ 忙态——压缩期命令照堵）。
   */
  private focusedDriverInFlight(): boolean {
    return (this.inFlightBySession.get(this.sessionId) ?? 0) > 0 || this.retryWaitBySession.has(this.sessionId);
  }

  /**
   * 聚焦会话是否「受父会话控制」（R36——07 §4.1 L340 批注：委派来源 + 该子代理
   * 任务仍在运行两条件并存）。来源 = sessionOriginOf 活体面（已开子会话在册；
   * 已 retire 的完成子会话不在册 → 条件即破，门开可续写）；运行态 = focusedTaskRunning
   * 同口径（run 未终态含重试退避窗——勿只读在飞净计数，Wave 1a 冷读清偿同律）。
   * 子会话事件经 channels.emit 全量到达本面（trackProgress 按会话 id 记账），
   * 切到子会话后三账即其运行态。
   */
  private focusedSessionParentOwned(): boolean {
    return this.sessionOriginOf?.(this.sessionId) === 'delegation' && this.focusedTaskRunning();
  }

  /**
   * 提交前门（2026-12-02 TUI 对标 Codex 批——07 §4.1 拦截链条 R06 批注「未知
   * 斜杠命令」+ 命令面归属律条 R27 批注「斜杠命令任务门」；03 §2.2 命令面
   * 分发语义注）。编辑器 handleSubmit 在清稿前调用（提交帽之后）；返 true =
   * 阻断本条提交——草稿全量保留（文本 / 附件 / 光标位皆未动——非事后回填）、
   * 不入召回史、不派发、onSubmit 不触发；反馈行在本闭包即时发出。
   *
   * 判据序：
   * ① 应答车窗（input-ask 在场）恒放行——'/' 开头文本是应答非命令（既有裁决）；
   * ①' 受控子代理只读门（R36——07 §4.1 L340 批注；置于 R06 之前的**模式级闸**：
   *    受控会话内任何提交类动作先报只读——普通消息提交与触发 run 的斜杠命令同门、
   *    Tab 候跑提交与命令弹层 Enter 走 editor.submit() 同路自动过门）：聚焦会话
   *    origin === 'delegation' **且**该子代理任务仍在运行（focusedTaskRunning 同口径
   *    ——在飞净计数 / 任务行忙态 / 退避窗事件账三读）→ error 级「此子代理由父会话
   *    控制，直接输入已禁用」阻断、草稿保留；空稿（无提交意图）不报；ctrl+c 打断 /
   *    查看 / 切出不经本门（「打断永可达」零复议维持项）；来源读面缺席 = 门缺席；
   * ② 命令尝试判定 = 净稿首行（剥图片占位——与提交流同源变换）经
   *    parseSlashCommandName：行首空白起手 / 路径起手（名含 /）/ 裸 / 不作
   *    命令 → 放行照常送模型（codex slash_input.rs:82-87 同形）；
   * ③ 未注册（本地族主名与别名 / 退出词正名与别名 / 通道命令查册三面皆
   *    未中）→ info 级「未识别命令 + 指路」阻断（带空格实参同处置——不设
   *    「带实参仍进模型」豁免）；通道查册注入缺席时该面按「可能在册」放行
   *    （注入缺席律——旧兜底形零扰动）；
   * ④ 任务门：聚焦会话任务进行中（在飞或重试退避窗——见 focusedTaskRunning）
   *    且命中条目 availableDuringTask 为 false → error 级「在任务进行中不可用」
   *    阻断；受控清单 = 装配位按 07 L288 批注逐名映射置位（本件只承载执法、
   *    不持清单）；
   * ⑤ 内联实参校验（R39——TuiLocalCommand.inlineArgs 在场且带参形）：validate
   *    返文案 → warn 级回执（带可用清单）阻断、草稿全量保留——规范「校验失败
   *    回执带可用清单并还原草稿」的清稿前机制真身（codex
   *    permission_discovery.rs:63-67 同位）。argv 源 = 净稿（暂存图在场时剥
   *    占位——与提交流 consumeStagedImages 同变换）整稿空白切分去词干，与清稿
   *    后执行位 maybeHandleLocalCommand 同源同值；门序在任务门之后（受控命令
   *    忙态先报任务门）。
   */
  private blockUnroutableCommand(draft: string, opts?: EditorSubmitOptions): boolean {
    if (this.inputAsk !== null) return false; // 应答车：应答非命令
    // 未折叠净稿（乙-2 单源）：`[图片]\n\n/cmd` 首行为空串 → parseSlashCommandName
    // 返 null 放行送模型，与提交路逃逸判据一致；暂存空恒原稿
    const net = this.unfoldedNetDraft(draft);
    const firstLine = net.split('\n')[0] ?? '';
    const attempt = parseSlashCommandName(firstLine);
    // 受控子代理只读门（R36——07 §4.1 L340 落码注）：
    // 先判是否已注册的只读 / 切出 / 查看 / 退出类斜杠命令——命中且已注册放行（仍过下方任务门 / 参数校验）；
    // 其余非空提交（普通文本、未注册词、`!` 直达、以及写会话 / 触发 run 类命令如 /compact 等）全拦。
    if (draft.trim() !== '' && this.focusedSessionParentOwned()) {
      if (attempt === null || !this.isParentOwnedReadonlyAllowedCommand(attempt.name)) {
        this.notify(PARENT_OWNED_INPUT_TEXT, { level: 'error' });
        return true;
      }
    }
    if (attempt === null) return false; // 不作命令的形——照常送模型
    // R65 排队的斜杠命令件（07 §4.1 L253）：任务中 Tab（候跑提交）的 `/` 命令稿
    // 延迟到出队时再判未识别与执行——R06 即时提示与 R27 任务门只辖即时 Enter 路。
    // 电容判据 = 驱动态（不读任务行忙态——态⑤ 呈现期驱动可闲，入队会滞到下一 run）
    if (opts?.queueFollowUp === true && this.focusedDriverInFlight()) return false;
    const { name } = attempt;
    if (!this.isCommandRegistered(name)) {
      this.notify(UNKNOWN_COMMAND_TEXT(name), { level: 'info' });
      return true;
    }
    if (this.focusedTaskRunning() && !this.commandAvailableDuringTask(name)) {
      this.notify(COMMAND_GATED_TEXT(name), { level: 'error' });
      return true;
    }
    // ⑤ 内联实参校验（R39）：缺省缺席 = 零动作（带参形维持清稿后 fail-loud 律）
    const local = this.findLocalCommand(name);
    if (local?.inlineArgs !== undefined) {
      const trimmedNet = net.trim();
      const argv = trimmedNet.split(/\s+/).slice(1);
      if (argv.length > 0) {
        const raw = trimmedNet.slice(name.length + 1).trim();
        const problem = local.inlineArgs.validate(argv, raw);
        if (problem !== null) {
          this.notify(problem, { level: 'error' }); // 用法错误统一 error 档（R72）
          return true; // 阻断——草稿全量保留（清稿前判）
        }
      }
    }
    return false;
  }

  /**
   * 受控子代理只读门放行判据（R36——07 §4.1 L340 落码注；Wave 2 二轮冷读 #1）：
   * 仅放行**已注册**、非任务门关闭（`availableDuringTask !== false`）且在只读 / 切出 / 查看 /
   * 退出正向白名单内的命令（退出词正名与别名 / 本地命令族 / 通道已注册命令三面按主名查白名单；
   * `dispatchCommand` 缺席时通道命令无路由承载、会穿透至 `onSubmit`，故不放行）。
   */
  private isParentOwnedReadonlyAllowedCommand(name: string): boolean {
    if (name === EXIT_WORD || EXIT_WORD_ALIASES.includes(name)) return true;
    const local = this.findLocalCommand(name);
    if (local !== undefined) {
      return local.availableDuringTask !== false && PARENT_OWNED_ALLOWED_COMMANDS.has(local.name);
    }
    if (this.dispatchCommand === undefined) return false;
    if (this.lookupCommand !== undefined) {
      const spec = this.lookupCommand(name);
      return spec !== undefined && spec.availableDuringTask !== false && PARENT_OWNED_ALLOWED_COMMANDS.has(spec.name);
    }
    return PARENT_OWNED_ALLOWED_COMMANDS.has(name);
  }

  /**
   * 三面注册查册（本地族主名/别名 → 退出词正名/别名 → 通道命令查册注入）。
   * 通道查册缺席 = 该面按可能在册放行（R06 门缺席——未注册词落旧兜底）。
   */
  private isCommandRegistered(name: string): boolean {
    if (this.findLocalCommand(name) !== undefined) return true;
    if (name === EXIT_WORD || EXIT_WORD_ALIASES.includes(name)) return true;
    if (this.lookupCommand === undefined) return true;
    return this.lookupCommand(name) !== undefined;
  }

  /**
   * 任务门位读取（R27）：本地族条目位 → 退出词恒可用（codex Exit/Quit 在
   * true 组）→ 通道命令条目位；查册缺席面恒 true（未注册名不达本位）。
   */
  private commandAvailableDuringTask(name: string): boolean {
    const local = this.findLocalCommand(name);
    if (local !== undefined) return local.availableDuringTask !== false;
    if (name === EXIT_WORD || EXIT_WORD_ALIASES.includes(name)) return true;
    return this.lookupCommand?.(name)?.availableDuringTask !== false;
  }

  /**
   * shell 直达拦截（挖掘 47 轮件 B——07 §4.1 shell 直达条款）：`!` 起头提交
   * 剥前缀净命令走 runDirectShell seam（执行与回执归 host 装配——direct-shell
   * 机制件）。判据 = 原稿**裸 startsWith('!')**（R18 翻档——前导空白逃逸路）：
   * 入参 text 是 model.submit() 的 trim 产物，原稿面的判由调用序前位的
   * literalBang 旗承担（旗真即不达本位）；本位的 startsWith 判只剩行首直接
   * `!` 一形。分支序：①非 `!` 起头 → false 落后续路（'/' dispatch / onSubmit）；
   * ②停机闸 → true 静默丢弃（onSubmit 同闸语义——终退不可复用）；③剥后空 →
   * 用法 fail-loud（/exit 带参同律）；④seam 缺席 → 诚实拒（不虚报律——不兜底
   * 进模型消息）；⑤执行。queueFollowUp 旗忽略（直跑无排队义——'!' 态
   * Tab 忙态候跑形同走本路由——R25 ①）；`!` 文不入 timeline、编辑器历史册照入（↑ 可回灌）。
   * ask 应答窗由调用序天然排除（ask 分支先行——'!' 开头应答是应答）。
   */
  private maybeHandleBangCommand(text: string): boolean {
    const trimmed = text.trim();
    if (!trimmed.startsWith('!')) return false;
    // 停机闸（在判据后——与 onSubmit 闸同构：闸只兜最终落点）
    if (!this.running) return true;
    const command = trimmed.slice(1).trim();
    if (command === '') {
      this.notify('! 后接命令——如 !git status', { level: 'error' }); // 用法错误统一 error 档（R72）
      return true;
    }
    if (this.runDirectShell === undefined) {
      this.notify('当前界面不支持 shell 直达（! 前缀）', { level: 'warn' });
      return true;
    }
    this.runDirectShell(command);
    return true;
  }

  /**
   * 切焦草稿换账（R35——07 §4.1 L253 批注；onRepaint 检出 focusSwitched 时调用）：
   * ① 存旧焦——真实草稿快照（model.captureDraft：浏览 / 回搜态读底稿非预览）+
   * 暂存图账；全空稿不立账（删条目——账面只持「有稿」会话）；已删会话（墓碑）
   * 不存；
   * ② 还原新焦——有账整替（model.restoreDraft：行集 / 光标 / 粘贴登记 + undo 两栈
   * 清）、无账清稿；暂存图随账；清稿单槽随会话清（他会话 undo 不得回填旧焦图）；
   * ③ 换稿帧守卫：期间 reconcileStagedImageMarkers / reconcileClearedDraftImages /
   * 补全重发让位（换稿非用户编辑——帧式对账误判「可逆清稿帧」即图静默丢失）；
   * imageMarkerFrameText 随换稿重同步（下一帧差分自新稿起）；旧焦补全弹层撤。
   * 应答车窗在场（inputAsk ≠ null）整段让位——应答窗草稿归 R37 独立车道。
   */
  private swapFocusDraft(previousId: string, nextId: string): void {
    if (this.inputAsk !== null) return;
    // 存旧焦前先结清采编离场陈账（Wave 1 暂存图归属律与 R35 切焦合流）
    this.reconcileYieldExitStagedImages();
    if (!this.deletedSessionIds.has(previousId)) {
      const draft = this.editor.model.captureDraft();
      const staged = this.stagedImages;
      const empty = draft.lines.length === 1 && draft.lines[0] === '' && draft.bashMode !== true && staged.length === 0;
      if (empty) this.sessionDrafts.delete(previousId);
      else this.sessionDrafts.set(previousId, { draft, stagedImages: [...staged] });
    }
    const saved = this.sessionDrafts.get(nextId);
    this.sessionDrafts.delete(nextId); // 单源：稿要么在编辑器、要么在账——不在两处
    this.draftSwitching = true;
    try {
      this.stagedImages = saved === undefined ? [] : [...saved.stagedImages];
      this.editor.model.restoreDraft(saved?.draft);
      this.imageMarkerFrameText = this.editor.model.getText(); // 显式重同步（守卫让位帧已滚帧——双保险）
      this.clearedDraftStagedImages = null;
      this.clearedDraftText = null;
    } finally {
      this.draftSwitching = false;
    }
    this.autocompleteCompleter.cancel();
    this.popup.applyResult(null);
  }

  /**
   * 编辑器内容变更（每帧单源锚——model.notify 契约）：暂存图三路对账 + 补全层
   * 重发查询（尾沿防抖——R6 批 10j）+ 固定区脏位。对账序定形：
   * ① 暂存图归属律（reconcileYieldExitStagedImages——让位态离场帧先清账；
   *    Wave 1 整分支冷读闸第二轮）；② 占位行差分滚帧（reconcileStagedImageMarkers
   *    ——前帧全文须先取，滚帧会覆写）；③ 清稿暂存图单槽（reconcileClearedDraftImages
   *    ——要前/现两帧判「清空帧 / 撤销帧」）。① 在前——离场清账先结，②③ 见空账
   * 即零动作，三路不互相回填。R35 换稿帧（draftSwitching）与 R37 应答窗换稿帧
   * （askDraftSwap）是程序设值帧——不在让位态、不留离场帧：① 只滚让位前草稿留底，
   * ②③ 由守卫位显式让位。
   */
  private handleEditorChange(): void {
    const leftYield = this.reconcileYieldExitStagedImages(); // ① 暂存图归属律（让位态离场对账）
    const prevText = this.imageMarkerFrameText; // 前帧全文先取（② 滚帧会覆写——③ 要用）
    this.reconcileStagedImageMarkers(leftYield); // ② 占位行差分滚帧（离场帧只滚帧不差分——Wave 1 三轮阻断 #2）
    this.reconcileClearedDraftImages(prevText); // ③ 清稿暂存图单槽
    // 补全门（挖掘 31 轮 [3]）：回搜态的 change 是预览/还原翻转（applySearchPreview
    // 换稿、cancel 还原草稿）非用户编辑——不重发补全（弹层已随开搜撤，锚也失效）；
    // R35 换稿帧同门（切焦还原的 `/` 起头稿不自动弹命令层——续敲再发）
    if (!this.draftSwitching && this.inputAsk === null && !this.editor.isSearchingHistory())
      this.autocompleteCompleter.request();
    if (!this.editor.model.isEmpty())
      this.disarmBacktrack(); // R10：稿件变更（非空）解除 prime——首字素入稿即新意图
    else if (this.appliedMentions.size > 0) {
      // R63：草稿清空时清空已登记提及集合（不跨稿残留）
      this.appliedMentions.clear();
      this.editor.setMentionTokens(this.appliedMentions);
    }
    // 门控对账先于触脏（2026-10-04 B2 序修正）：翻转自带 rebuildFooter+touchFixed
    // ——若 touchFixed 在前，同步直出档会先落一帧旧 hint 态再落新态（应答窗
    // 开窗帧混入假键位残影）；注入调度档两请求虽合并无害，序仍以对账先行定形
    this.syncFooterHint(); // 教学提示门控对账（空稿翻转单源锚——一切稿件变更经此）
    this.syncShellMode(); // shell 直达态对账（47 轮件 B——同谱单锚：一切稿件变更经此）
    // 等回声复位（非空稿 = 新键入意图）：提交流的抑制位不复位会永锁空态引导
    if (!this.editor.model.isEmpty()) this.awaitingEcho = false;
    this.syncEmptyGuide(); // 空态引导对账（稿件翻转锚——同 B2 序：对账先于触脏）
    this.touchFixed();
  }

  /* ---------------- 内部：ask 浮层 ---------------- */

  /**
   * 开 ask 浮层：内联回退锚（fx2-D）+ signal abort 保守值收口 + 撤销说明行
   * （审批 ask 专属）+ 重绘请求。confirm / select / askApproval 三路共用本层。
   *
   * 「曾在屏者」判据（07 §4.3 语义纪律撤销面——三路统一处理；2026-10-14 挖掘
   * 36 轮 [2] 翻档：撤销说明行语义此后**审批 ask 专属**——阻塞三件〔confirm/
   * select/input〕的撤销呈现改记 ask-decision 落史行，本层 cancelLine 缺席形
   * 即不落瞬时行）：abort 传播到后端呈现时层仍未关（在 overlay 栈中）= 曾在
   * 屏 → cancelLine 在场才写撤销说明行入正文流 + 关层；面板已 done（onFinish
   * 先关层）后迟到的 abort 是 no-op，不误写。说明行只标撤销收场本身——保守
   * 值收口（与提问队列收口三则「保守值同撤销面」同源条款：审批项收 'cancel'、
   * 阻塞件各收保守值）由 promise 回值承载，行文不重复。
   *
   * 异会话 overlay 呈现串行化（07 §4.3 提问队列条 2026-10-04 定形注）：TUI
   * overlay 呈现位全局单槽——槽获取守卫在后端呈现层（present() 仍在 start 时
   * 即调，per-session 队列律在通道核不动——「通道核通道无关」纪律不破）。槽
   * 被占即入呈现等待队列（首次呈现到达序），先呈者占槽至落定（应答/保守值
   * 收场）即顶上；等待位收场（abort 传播/他后端先应答经信号折入）= 从未在屏
   * → 静默撤销——不开层、不落撤销说明行（「曾在屏者」判据的等待态推广）。
   */
  private openAskLayer(
    content: OverlayContent,
    abort: () => void,
    signal: AbortSignal | undefined,
    cancelLine?: string,
    kind: 'approval' | 'question' = 'question',
    sessionId?: string,
  ): OverlayHandle {
    // 入参 signal 已中止早检（纵深防御——十六役 N1 同族在 ask 浮层位的兜底）：
    // abort 事件是一次性广播，已发毕的 signal 再挂监听永不再触发——开层即成
    // 僵尸浮层（无人能答也无人能收）。ui-core 侧已有两道早检（入参已中止早退
    // + 排队件 abort 不晋升），但 UiBackend 是公开面——其他装配方直传已中止
    // signal 时由此兜底：零呈现直收保守值（从未在屏——不落撤销说明行）。
    if (signal?.aborted) {
      abort();
      return { close: () => {}, closed: true }; // 预关死句柄：调用方 onFinish 迟到 close 幂等 no-op
    }
    const waiter: AskLayerWaiter = {
      content,
      abort,
      cancelLine,
      kind,
      ...(sessionId !== undefined ? { sessionId } : {}),
      settled: false,
      handle: null,
    };
    // abort 收场编舞（等待/激活两态分治——同一监听按触发时态走面）：
    // - 激活态（已开层）：曾在屏 → 撤销说明行 + 关层（关层内含槽释放扫队）；
    // - 等待态（未开层）：从未在屏 → 静默撤销——出等待队列，零呈现零撤销行。
    signal?.addEventListener(
      'abort',
      () => {
        if (waiter.settled) return; // 已落定——迟到 abort no-op（面板 done 后不误写）
        waiter.settled = true;
        // R147（07 §4.3 撤销面 / §4.1 L360 翻档）：读 Signal.reason.outcome——
        // 'answered'（他端竞速先答走）只关层、零撤销说明行；'cancelled' 或 reason 缺席维持「⏹ 已取消审批」
        const abortReason = signal.reason;
        const answeredElsewhere =
          typeof abortReason === 'object' &&
          abortReason !== null &&
          (abortReason as { outcome?: unknown }).outcome === 'answered';
        if (waiter.handle !== null) {
          // 激活态 abort：层仍在屏、非他端答走且 cancelLine 在场才写（审批 ask 专属）
          if (!answeredElsewhere && waiter.cancelLine !== undefined && !waiter.handle.closed)
            this.appendTransientLine(waiter.cancelLine, { persist: true });
          waiter.handle.close();
        } else {
          // 等待态 abort：静默撤销——出等待队列（从未在屏——不落撤销说明行）
          const idx = this.askLayerQueue.indexOf(waiter);
          if (idx !== -1) this.askLayerQueue.splice(idx, 1);
        }
        abort(); // 保守值收口（面板 done 锁下迟到 abort 是 no-op）
        this.touchFixed();
      },
      { once: true },
    );
    if (this.askLayerOwner !== null) {
      // 槽被占：入呈现等待队列（首次呈现到达序 FIFO）。「等待位可观测」匿名
      // 提示——阻塞三件后端面无 sessionId 位（规范注：匿名提示形可无签名变更
      // 落地），措辞取规范原句「他会话有待答问题」
      this.askLayerQueue.push(waiter);
      this.appendTransientLine('⏳ 他会话有待答问题（待当前问收场后呈现）', { persist: true });
      this.touchFixed();
    } else {
      this.activateAskLayer(waiter);
    }
    // 返预约句柄：closed 以落定为准（等待期收场即闭）；close 在等待期 = 静默
    // 撤销（调用方应答路 onFinish 不达等待位——防御位），激活后透传真句柄
    //（幂等 + 内含槽释放扫队）
    return {
      close: () => {
        if (waiter.settled) return;
        waiter.settled = true;
        if (waiter.handle !== null) {
          waiter.handle.close(); // 真句柄 close（含槽释放 + 等待队列接续）
          return;
        }
        const idx = this.askLayerQueue.indexOf(waiter);
        if (idx !== -1) this.askLayerQueue.splice(idx, 1);
      },
      get closed() {
        return waiter.settled;
      },
    };
  }

  /**
   * 占槽开层（槽空闲首呈 / 释放扫队激活两路共用）：真句柄包一层槽释放编舞
   * ——close 即释放单槽并按首次呈现到达序接续等待队列（「先呈者占槽至落定」
   * 的落定执法位；持槽者比对守卫使释放幂等）。
   */
  private activateAskLayer(waiter: AskLayerWaiter): void {
    // 双向互斥（2026-12-13 设置选择器贴底化批——07 篇 L220 ②）：任意运行期待答浮层到达
    // 一律先自动收在场设置面板再入栈（幂等——若上游 collapseAltScreen 已收则零动作）
    this.closePicker();
    // 开层位 lone-ESC 挂起隔离 + IME 组字同收（39 池 P4 typeahead 竞窗批 +
    // 56 轮件 ②）：经驱动 scope 面 `'escape+preedit'`——开层前按下的 ESC 判定
    // 窗定时器尚在飞，不隔离则窗到点 settle 成键经层②占焦面板裁决（SelectPanel
    // escape → 保守值 '' → cancel）：用户从未见过面板即被陈键收场；组字态跨层
    // 存活则面板期事件被吃尽后 model 悬空预编辑残呈。粘贴蓄积仍不动——跨层粘贴体
    // 整段原子交付归层面板吃（56 轮件 ① 定谳，非劈叉残臂）。
    this.driver.discardPendingInput('escape+preedit');
    this.disarmBacktrack(); // R10：ask 浮层开层解除 prime（防面板 abort 后单按 Esc 误跳 /history）
    this.disarmLeaderWindow(); // leader 待续窗同收（56 轮闸 P3）：层⓪ 先于层② 分诊——闲态窗内 ESC 被⓪ cancel 消费吞一击（面板 ESC 失灵）；分支字母虽有 stack 闸挡，开层即拥有完整键面（陈窗不跨层续——suspendMain/stop 收口同律）
    this.closeShortcuts(); // R158：ask 层面板拥有完整键面——速查同收
    // 引臂窗残位同收（56 轮件 ②）：ctrl+] 待靶臂跨层存活是陈态泄漏——面板期事件
    // 先经路由层⓪/①再入层②模态吃尽，对编辑器态「续收」结构性不可达（对照
    // inputAsk 位：应答车续用主编辑器，续收真可达、不动）。陈臂泄漏面 = 收场后
    // 首字素被劫为跳靶（静默吞字）。收场位（真句柄 close）无对称收集需求。
    this.editor.cancelPendingJump();
    this.editor.clearPendingPreedit();
    this.askLayerOwner = waiter;
    this.pauseElapsedClock(); // 模态浮层开层——耗时暂停（挖掘 31 轮 [8]：浮层等待期不计）
    // 模态浮层开层即收补全弹层（与 input() 路「应答期弹层抑制」同形——组 2
    // 修死显残留）：overlay 占焦后弹层键面不可达（模态独占），不收层则建议
    // 列表死显在浮层段下、且 20ms 窗内已武装的在途查询迟到还会刷新死显列表
    this.autocompleteCompleter.cancel(); // 撤防抖窗 + 在途作废
    this.popup.applyResult(null); // 在场弹层即刻收层
    // 开层（位形归装配层栈序叠放——锚定签名已随 OverlayAnchor 一刀清，第五役 F3）
    const real = this.stack.open(waiter.content);
    waiter.handle = {
      close: () => {
        real.close();
        // 槽释放（持槽者比对——幂等）：释放即接续等待队列（后继顶上）
        if (this.askLayerOwner === waiter) {
          this.askLayerOwner = null;
          this.resumeElapsedClock(); // 浮层落定关层——耗时恢复走表（挖掘 31 轮 [8]；比对位=单汇点盖 approve/deny/abort 四值收口）
          this.continueAskLayerQueue();
        }
      },
      get closed() {
        return real.closed;
      },
    };
    this.touchFixed();
  }

  /**
   * 等待队列接续（槽释放扫队——先呈者落定即顶上）：跳过已落定件后激活队首。
   * 败腿锁（07 §4.3 定形注落码批承载锚）：「槽释放时本件已落定 → 不开层不落
   * 撤销行」——ui-core start 钩子 done 早检零呈现让位的同构位（等待件收场
   * 即时出队是常态清理，此处守卫是同判据的兜底：任何落定残位不阻后继顶上）。
   */
  private continueAskLayerQueue(): void {
    while (this.askLayerOwner === null && this.askLayerQueue.length > 0) {
      const next = this.askLayerQueue.shift()!;
      if (next.settled) continue; // 败腿锁：已落定残位——不开层不落撤销行，扫向后继
      this.activateAskLayer(next);
    }
    // R146：常规等待队列排空后若槽仍空闲，推进延后审批队列（流停 ∧ 打字空闲 ≥ 1s 才晋升）
    if (this.askLayerOwner === null) this.maybePromoteDelayedApprovals();
  }

  /* ---------------- 内部：渲染合并 ---------------- */

  /**
   * 转录行源快照单源（B6）：`present` / `repaint` / `handleResize` 三面统一入参——携带主题修订号
   * （R111：换装递增，owned 块级缓存键维度）；inline 驱动只读 `blocks` / `offset`（零行为变化）。
   */
  private rowsSource(): TranscriptRowSource {
    return {
      blocks: this.transcript.snapshot,
      offset: this.transcript.trimmedBlockCount,
      themeRevision: this.themeRevision,
    };
  }

  /** present op 入队（连续 present 合并留末次——到达序相对 transient 保持） */
  private enqueuePresent(): void {
    const last = this.pendingOps[this.pendingOps.length - 1];
    if (last !== undefined && last.kind === 'present') this.pendingOps.pop();
    this.pendingOps.push({
      kind: 'present',
      blocks: [...this.transcript.snapshot],
      offset: this.transcript.trimmedBlockCount,
      themeRevision: this.themeRevision,
    });
  }

  /** 固定区脏位 + 渲染请求（touch 固定区的统一入口） */
  private touchFixed(): void {
    this.needFixed = true;
    this.requestRender();
  }

  /** 渲染请求（合并位）：同步直出立即 flush；注入调度则 fps 帽下排帧 */
  private requestRender(): void {
    if (!this.running || this.suspendedMain || this.suppressRender) return; // 挂起 / 批收口闸：渲染请求安全 no-op
    if (this.scheduleFn === null) {
      this.flush();
      return;
    }
    if (this.frameHandle === null) {
      const due = Math.max(0, this.lastFlushAt + this.minFrameMs - this.now());
      this.frameHandle = this.scheduleFn(() => {
        this.frameHandle = null;
        this.flush();
      }, due);
    }
  }

  /** 若驱动提供单帧批钩（inline）则合为单次原子写出，否则直跑 */
  private runInFrame(fn: () => void): void {
    if (this.driver.withFrame !== undefined) this.driver.withFrame(fn);
    else fn();
  }

  /** 帧落地：外层经 driver.withFrame 合帧，先定固定区几何再执行 op 队列，尾步复查固定区脏位 */
  private flush(): void {
    if (!this.running || this.suspendedMain) return; // 挂起闸（防御位——suspendMain 已收在飞帧回调）
    this.maybePromoteDelayedApprovals(); // R146 每帧前 tick：流停 ∧ 打字空闲 ≥ 1s 释放延后审批队列
    this.lastFlushAt = this.now();
    const ops = this.pendingOps;
    this.pendingOps = [];
    this.runInFrame(() => {
      // Phase 0 P0-B：先消费 needFixed 确立本帧 fixedHeight / regionBottom，再跑正文 ops，
      // 消除非满屏增高后覆写刚写尾行及单帧双重 redrawFixed
      if (this.needFixed) {
        this.needFixed = false;
        this.renderFixed();
      }
      // 帧序真源：present op 的行集是入队时的真相（transcript.snapshot 可能已前进
      // ——本循环只按 op 自带快照判定，不回看 flush 时刻 snapshot）
      let ranPresent = false;
      for (const op of ops) {
        if (op.kind === 'present') {
          ranPresent = true;
          this.driver.present(
            { blocks: op.blocks, offset: op.offset, themeRevision: op.themeRevision },
            { now: this.now() },
          );
          // 流式帧字节帽（批 10h R1 perf 护栏）：冻结编舞下常态帧为视口量级，
          // 超帽即病理性重排（巨表/超长开栏）——降档纯文本直推，下条消息重试
          //（帽值经选项注入面可测——缺省生产定值，见 streamFrameByteCap）
          if (this.driver.lastFrameBytes > this.streamFrameByteCap) this.transcript.setStreamingPlain();
          // 关槽帧（入队时真相末块非 streaming）补吐槽期缓冲瞬时行（到达序保持——定稿块之后）
          if (op.blocks.at(-1)?.kind !== 'streaming') this.drainSlotTransients();
        } else {
          // transient op 的槽判定已在入队时刻完成（appendTransientLines——到达时刻
          // 真相）：op 在队即到达时无槽，此处无条件直写（到达序呈现位——同帧后续
          // 开槽 present 在其下起笔）；drainSlotTransients 防御序保留（snapshot 现
          // 判无槽时排空陈缓冲——replayTransients 同形）
          if (op.persist) this.landTransientLines(op.lines); // 保全档落屏入账（权威重建补吐源——竞窗根因修）
          // 空态引导第四门：瞬时行落地即收引导（先置态 null——appendTransient
          // 余行清除仍以旧 guideRows 并账清引导尾，随后走无引导支清账）
          this.retireEmptyGuideAtLanding();
          this.driver.appendTransient(op.lines);
          this.drainSlotTransients();
        }
      }
      // 尾步复查：吸收循环内（drainSlotTransients / retireEmptyGuideAtLanding 等）新置的固定区脏位
      if (this.needFixed) {
        this.needFixed = false;
        this.renderFixed();
      }
      // 贴底设置面板过渡收口 present：放在 ops 之后避免抢跑同帧已入队的 transient 到达序；
      // 同帧已有 present op 时不重复画（已按最新快照收敛）
      if (this.pendingPanelPresent) {
        this.pendingPanelPresent = false;
        if (!ranPresent) this.driver.present(this.rowsSource(), { now: this.now() });
      }
    });
  }

  /** 槽期瞬时行缓冲补吐（无槽在场才吐——调用位已判；防御再判一次） */
  private drainSlotTransients(): void {
    if (this.slotTransients.length === 0) return;
    if (this.transcript.snapshot.at(-1)?.kind === 'streaming') return; // 槽又开（新消息起流）——续缓冲
    const lines = this.slotTransients;
    this.slotTransients = [];
    // 补吐位按当前列宽收口（fx2-A）：槽期缓冲行按缓冲时刻宽度折行序列化，
    // 缩窗复起后直写超宽行会 autowrap 漂账——逐行截宽（保账优先，截宽非丢行）；
    // 槽缓冲本身跨 repaint/挂起存活（既有语义），重放恒保全档同律
    this.appendTransientCapped(lines, { persist: true });
  }

  /**
   * 瞬时行按当前列宽截宽后直写（fx2-A——M2 残宽面）：补吐缓冲行（notify
   * 折行产物 / 摘要行）是**旧宽**（挂起/槽缓冲时刻）折行序列化产物，复起/
   * 排空时几何可能已缩——超宽行直写交终端 autowrap 产未记账物理行
   * （cursorRow 漂移 → 后续 durable 从中段起笔覆写正文）。逐行 capAnsiLine
   * （ANSI 感知——合法 SGR 配色零宽透传不丢色）按当前列截宽。活跃路
   * （flush 瞬时 op 直写位）不走此收口：live 行构造位即按当前宽折行。权威
   * 清点（repaint/resize）的抢救行是清点前旧宽产物，经 replayTransients
   * 走此收口重截（第五役 S1-a 起清点不再裸丢瞬时行）。
   */
  /**
   * 保全档入账单源（挖掘 26 轮 [10]）：flush 直写位与 appendTransientCapped
   * 收口位共用——入账 + FIFO 裁旧（超帽最旧让位）。帽执法只在此一处，两路
   * 入账同律不分叉。
   */
  private landTransientLines(lines: readonly string[]): void {
    this.landedTransients.push(...lines);
    if (this.landedTransients.length > this.landedTransientCap) {
      this.landedTransients.splice(0, this.landedTransients.length - this.landedTransientCap);
    }
  }

  private appendTransientCapped(lines: readonly string[], opts?: { persist?: boolean }): void {
    const columns = this.io.size().columns;
    // 保全档入账取原始行（非截宽产物）——重放走本路按重建时刻新宽收口（与
    // 第五役「抢救行是清点前旧宽产物、重放逐行重截」同语义——账面恒存原文）
    if (opts?.persist === true) this.landTransientLines(lines); // 落屏入账（权威重建补吐源——竞窗根因修）
    // 空态引导第四门（重放/排空共通收口路——replayTransients 全系经此）：瞬时
    // 行落地即收引导，同 flush 直写位前置形
    this.retireEmptyGuideAtLanding();
    this.driver.appendTransient(lines.map((line) => capAnsiLine(line, columns)));
  }

  /** 任务行转轮自驱定时器（注入调度后自重排；忙态外 tick 零开销） */
  private armTick(): void {
    this.tickHandle = this.scheduleFn!(() => {
      this.tickHandle = null;
      this.tick();
      this.armTick();
    }, TICK_INTERVAL_MS);
  }

  /** 定时器收口（frame/tick/notice/compaction 四名——lone-ESC 窗随自持输入管线归驱动） */
  private cancelTimer(which: 'frame' | 'tick' | 'notice' | 'compaction'): void {
    if (which === 'compaction') {
      this.stopCompactionSecondsTick(); // 态⑤ 秒针拍单源收口
      return;
    }
    const handle = which === 'frame' ? this.frameHandle : which === 'tick' ? this.tickHandle : this.noticeHandle;
    if (handle !== null) this.cancelFn(handle);
    if (which === 'frame') this.frameHandle = null;
    else if (which === 'tick') this.tickHandle = null;
    else this.noticeHandle = null;
  }

  /* ---------------- 内部：主题面（批 10g + /themes 批） ---------------- */

  /**
   * 探测档判（auto ∪ 自定义名——「键级回退探测恒在」）：探测 = OSC 10 + 11 查询
   * + 2031 订阅两编舞的开关位。显式内置档（dark/light）恒 false 零写出。
   */
  private get probeActive(): boolean {
    return this.themeSetting === 'auto' || this.customOverlay !== null;
  }

  /**
   * 当前档基板解析（构造/切档三消费单源）：内置档 = builtinPalette 按档名
   * （light 显指、auto 缺省 dark）；自定义名 = dark 基板 + 覆盖表合成
   * （overlayBoard——缺键回退基板同位键；基板明暗交 OSC 11 回执重合成裁定）。
   */
  private currentBoard(): ThemeBoard {
    if (this.customOverlay !== null) return overlayBoard(builtinPalette('dark'), this.customOverlay);
    return builtinPalette(this.themeSetting === 'light' ? 'light' : 'dark');
  }

  /** 现板解析单源（applyPalette 与 handleOscReply 零换装比对共用——传五参：第三参经背景混合传值门、第四参真探测底、第五参探测前景） */
  private resolveForBoard(board: ThemeBoard): ResolvedTheme {
    return resolveTheme(
      board,
      this.colorDepth,
      this.terminalBgForTheme(),
      this.terminalBg ?? undefined,
      this.terminalFg ?? undefined,
    );
  }

  /** 主题注入长存组件（editor 视图 / 状态行 / 任务行 / 补全弹层 / 工具面板 / 后台任务面板——accent 派生样式重建） */
  private injectTheme(): void {
    this.editor.view.setTheme(this.theme);
    this.statusLine.setTheme(this.theme);
    this.taskLine.setTheme(this.theme);
    this.popup.setTheme(this.theme);
    this.toolPanel.setTheme(this.theme); // 插件面板行 tone 语义键直取——渲染时现取
    this.jobPanel.setTheme(this.theme); // 在选行 accent 派生（界面美化役批6）
  }

  /**
   * 换板换装（applyPalette 单入口换装单源路——07 §4.1 /themes 条款）：整体换
   * theme 引用 + 组件重注入 + 固定区重画（transcript / popup / editor / 状态
   * 行四面全集；accent 载体全在固定区/浮层；durable 正文已交 scrollback 物理
   * 不可回改——零重排义务）。
   */
  private applyPalette(board: ThemeBoard): void {
    this.theme = this.resolveForBoard(board);
    this.transcript.setTheme(this.theme); // 行集换装——后续新建 doc 生效（durable 已交 scrollback 不回改）
    this.themeRevision += 1; // R111 修订号递增（B6——owned 块级缓存键维度：换装即逐出重排）
    this.injectTheme();
    this.touchFixed();
    // owned：行集按新修订号重同步（缓存逐出 → 下帧重排；尾随单元随 present 保留）——inline 不重写
    // scrollback（durable 物理不可回改，零行为变化）
    if (this.driver.geometry.ownsScreen) this.driver.present(this.rowsSource(), { now: this.now() });
  }

  /**
   * 探测背景传值门（界面美化役批⑦ R2 扩键注 + V-3 注⑨②——**射程仅限背景混合
   * 键族**：userMessageBg / toolCardBg / weakRule；accent 256 档对比取色、
   * selectionBg 选中填充与 shimmer 高光端直读第四参真探测底，**不受本门统辖**
   * 〔Wave 1b 冷读闸甲-1 / 甲-2〕）：内置探测档照传；自定义板缺 userMessageBg
   * 键 = 背景混合键族无探测 bg 供血（旧主题文件缺新键非破坏性——不倒退内置板
   * 混合值），显式带键则板值优先；探测缺席恒 undefined（16 档降采归解析位）。
   */
  private terminalBgForTheme(): RgbChannels | undefined {
    if (this.terminalBg === null) return undefined;
    if (this.customOverlay !== null && this.customOverlay.userMessageBg === undefined) return undefined;
    return this.terminalBg;
  }

  /**
   * 运行时切档（/themes 批——装配闭包单入口，选定即换装）：换档值 + 换覆盖
   * 表 + applyPalette 单入口换装一步。**运行时切档 = 重走下装同律**（07 §4.1
   * /themes 条款）：切档作废 terminalBg 与 terminalFg 两缓存；入探测档（auto
   * 或自定义名）补发 OSC 10 + 11 查询 + 订 2031 通知、出探测档复原对称（2031
   * disable——显式内置档从未订）；探测档内再切档（含 auto 重选 / 切自定义名）
   * 补发 OSC 10 + 11 重查（2031 已在无须重订）。坏文件选定不达此位。
   */
  setThemeChoice(setting: ThemeSetting, overlay: PartialSemanticPalette | null): void {
    const priorProbe = this.probeActive;
    this.themeSetting = setting;
    this.customOverlay = overlay;
    // 切档即作废旧探测应答（「探测即重跑不沿用缓存」——terminalBg 与 terminalFg 两缓存同清）
    this.terminalBg = null;
    this.terminalFg = null;
    this.applyPalette(this.currentBoard());
    if (!this.running) return; // 未启动零 OSC 编舞（start 下装路自带）
    const probe = this.probeActive;
    if (probe && !priorProbe) this.io.write(OSC_COLOR_QUERY + THEME_CHANGE_ENABLE);
    else if (!probe && priorProbe) this.io.write(THEME_CHANGE_DISABLE);
    else if (probe) this.io.write(OSC_COLOR_QUERY); // 探测档内切档 / auto 重选——重查（2031 已在无须重订）
  }

  /** 当前主题档观测面（/theme 贴底设置面板 ● 当前档标记的装配注入源） */
  get themeChoice(): ThemeSetting {
    return this.themeSetting;
  }

  /**
   * OSC 串上抛消费（decoder onOsc 接线——Wave 1b 冷读闸甲-1 / 甲-2 分流 OSC 10 与 11）：
   * - **OSC 10 前景色应答**：入账 `terminalFg` 后按现板重解析（保留已由 OSC 11
   *   裁定的基板明暗——10 与 11 任一先到终态一致），十动态位有变（shimmer /
   *   summaryShimmer 基色变）即换装重画固定区，同值零重画；
   * - **OSC 11 背景色应答**：入账 `terminalBg` 并明暗裁定换板（内置 auto 档 =
   *   探测基板切换；自定义名档 = 探测基板 + 覆盖表重合成）；同明暗且十动态位
   *   （userMessageBg / toolCardBg / weakRule / accent / selectionBg / shimmer /
   *   summaryShimmer / historyPromptBg / userMessageText / warning）全等 = 零换装
   *   零重画；
   * - 显式内置档短路（查询未发——防御位）；畸形与非 10 / 11 码诚实忽略。
   */
  private handleOscReply(data: string): void {
    if (!this.probeActive) return;
    const fg = parseOsc10Reply(data);
    if (fg !== null) {
      this.terminalFg = fg; // OSC 10 探测前景入账（shimmer 基色数据位）
      // 按现板重解析（保留已由 OSC 11 裁定的明暗基板——乱序到达终态一致）
      const baseBoard =
        this.terminalBg !== null
          ? paletteForBackground(this.terminalBg)
          : builtinPalette(this.theme.dark ? 'dark' : 'light');
      const board = this.customOverlay !== null ? overlayBoard(baseBoard, this.customOverlay) : baseBoard;
      const next = this.resolveForBoard(board);
      if (dynamicThemeEqual(this.theme, next)) return; // 十动态位全等零重画
      this.applyPalette(board);
      return;
    }
    const bg = parseOsc11Reply(data);
    if (bg === null) return;
    this.terminalBg = bg; // OSC 11 探测背景入账（混合键族 / 对比取色 / selectionBg / shimmer 高光）
    const baseBoard = paletteForBackground(bg); // 探测基板（明暗裁定）
    const board = this.customOverlay !== null ? overlayBoard(baseBoard, this.customOverlay) : baseBoard;
    if (board.dark === this.theme.dark) {
      // 同明暗：十动态位呈现值有变才换装（解析单源现算 + 零换装比对单源）
      const next = this.resolveForBoard(board);
      if (dynamicThemeEqual(this.theme, next)) return;
    }
    this.applyPalette(board);
  }

  /* ---------------- 内部：状态面与固定区 ---------------- */

  /**
   * 聚焦事件的固定区消费面：run 启停驱动忙态与 usage 累计（件 6）、工具
   * 执行驱动状态行工具名与进度面板（件 3/5）、tool_execution_end/agent_end
   * 驱动 todo 刷新（件 4）。（执行层事件正文零渲染——07 §4.1 直播路渲染
   * 单源的刻意分立。）
   */
  private applyFocusedEvent(event: AgentEvent): void {
    switch (event.type) {
      case 'agent_start':
        this.disarmBacktrack(); // R10：聚焦会话入忙态解除 prime（防 run 结束后单按 Esc 误跳 /history）
        this.resubmitHintActive = false; // R58：新 run（含重提新 run）已起跑，复位重提括号提示位
        if (this.retryContinuation) {
          // 重试续入（界面美化役批 4——整 run 口径律）：同一 run 的断点续跑
          // 非新 run——run 级账（用量/起止时戳/工具计数/种子时戳）零清零，
          // 速度分母与耗时连续累计
          this.retryContinuation = false;
        } else {
          // 种子暂存位先取（resetUsage 连清暂存位——同调用内先读后清防自噬）
          const seedAt = this.pendingSeedAt;
          this.resetUsage(); // 件 6：归零清行（上一 run 尾注不跨 run；速度时戳连清）
          this.runStartedAt = this.now(); // 批C：run 起点时戳（注入钟——速度段分母起点）
          // 暂停锚重钉（挖掘 31 轮 [8]）：跨 run 边界浮层窗仍开（切焦/迟到事件
          // 形）时锚随 run 起点重锚——新 run 计时从零走表、开窗段归新 run 扣除
          if (this.askPauseDepth > 0) this.elapsedPauseAt = this.now();
          // 种子时戳晋升（界面美化役批 5）：种子 message_end 先于 agent_start
          // 到达、resetUsage 已清 runSeedAt——暂存位在此转正（无种子置 null：
          // 搁浅件续跑/中途重放形回退 runEndedAt 诚实呈现）
          this.runSeedAt = seedAt;
        }
        this.pendingFailReason = null; // 失败原因持有档清账（V-0 注②——新 run 起陈原因不残留）
        this.toolPanel.clear(); // 件 5：瞬时面清板（静默先行——enterWorking 即帧，序倒中间帧重绘陈旧行）
        // 守恒闸拦下：记录在场期态① 不进场；④ 的逻辑离场由 onEnvelope 的
        // agent_start 对账位重入态⑤ 盖掉（批注 ③——同一事件位的两处写分归两栏）
        if (!this.compactionHoldsTaskLine) this.taskLine.enterWorking(); // 态① 正在对话中（工具段让位律——见 tool_execution_start）
        this.touchFixed();
        break;
      case 'agent_end':
        this.resubmitHintActive = false; // R58：run 收口复位重提括号提示位
        if (event.status === 'failed') {
          // ⚠ 持有档（界面美化役批 4）：failed 终态揭示延后——驱动侧保证
          // failed 后必随发 retry_wait_start（退避窗开）、retry_wait_end
          // {aborted|exhausted}（终态收口）或孤儿 retry_wait_end{resumed}
          // （overflow compacted 续入——07 件 12 扩第三形〔第七轮深扫批〕，
          // 04 §3.4 尾注真源）。揭示前账不冻结（run 仍在跑——
          // 退避窗计时计入 run 时长）、任务行保持忙态转轮不停（不闪「✗」）、
          // footer 尾注不落（防翻档前一帧伪终态）
          this.pendingFailReason = event.errorMessage ?? null; // 失败直呈律（V-0 注②）：原因存账随揭示同句供位
          this.slotStreamTailHiddenLocked = false; // R80 硬例外：failed 强制可见优先于槽内单调锁
          this.headSampler.reset(); // 轨道 A 终态失效（07 §4.1 L220 ①/④）——活头暂存槽清
          this.labelSampler.reset(); // 轨道 A 终态失效——折叠标签暂存槽清
          this.invalidateCountDisplay(); // 轨道 A 终态失效——计数显示缓存清，当帧读实时估值
          if (!this.compactionHoldsTaskLine) {
            this.taskLine.setStreamTailHidden(false); // R80：failed 持有档期强制可见（不因流式尾隐藏静默黑屏；守恒闸拦下）
          }
          this.toolPanel.clear();
          this.refreshTodo(); // 件 4：刷新（失败收场 todo 状态可能推进）
          this.refreshFooter(); // 低频锚：累计段随 run 落账拉现值（⑥a 刷新锚）
          this.touchFixed();
          break;
        }
        // aborted 终态（completed 已在 onEnvelope 走单源 applyAgentEndCompletedAccounting + completeAgentEndCompletedNow）：
        this.slotStreamTailHiddenLocked = false;
        this.markRunEnded(); // 批C：终点时戳冻结分母
        this.toolPanel.clear(); // 件 5：瞬时面清板
        this.refreshTodo(); // 件 4：刷新三时点之三
        this.speedSuppressed = true;
        this.headSampler.reset(); // 终态失效——活头暂存槽清
        this.labelSampler.reset(); // 终态失效——折叠标签暂存槽清
        this.invalidateCountDisplay(); // 终态失效——计数显示缓存清
        this.speedDisplayCache = null;
        if (!this.compactionHoldsTaskLine) this.taskLine.goIdle(); // 忙态离场（零高度缺席；onChange → 首帧）
        this.statusLine.setStatus('⏹ 已中止');
        this.appendClosingLine('aborted', event.durationMs);
        this.runSeedAt = null; // 种子消费即清（防无后继 fresh start 的残值复用）
        this.refreshFooter(); // 低频锚：累计段随 run 落账拉现值
        this.maybePromoteDelayedApprovals(); // R146：轮终态流停锚，尝试释放审批延后队列
        this.touchFixed();
        break;
      case 'retry_wait_start':
        this.disarmBacktrack(); // R10：入重试退避忙态解除 prime
        this.slotStreamTailHiddenLocked = false; // R80 硬例外：retry_wait_start 强制可见优先于槽内单调锁
        // 态③ 重试中（E-1）：转轮不停 + 倒计时本地钟现算（nextAt 绝对时刻律）
        this.runRetryCount += 1; // 收尾行重试段计数（整 run 口径——resetUsage 才清）
        if (this.runStartedAt === null) this.runCountsPartial = true; // 部分观察旗：未见 agent_start 窗内累加即置位（计数=接入点起算的部分值）
        // R81 携因（07 篇 L271 态③ 批注）：原因取 agent_end failed 持有档 pendingFailReason
        // （04 篇 L115 实测 failed 先于 retry_wait_start 到达——原因已在手），
        // 经 singleLineHeader 消毒 + ellipsize 帽；缺席兜底现行形；resumed 续入
        // 走 enterWorking 连清原因。守恒闸：记录在场期态③ 不进场（事件账照常记）
        if (!this.compactionHoldsTaskLine) {
          this.taskLine.enterRetry(
            event.attempt,
            event.maxAttempts,
            event.nextAt,
            this.pendingFailReason !== null ? singleLineHeader(this.pendingFailReason) : undefined,
          );
        }
        this.touchFixed();
        break;
      case 'retry_wait_end':
        if (event.outcome === 'resumed') {
          this.disarmBacktrack(); // R10：续入忙态解除 prime
          // 续入：下一 agent_start 消费标记（run 账不清）+ 任务行归态①
          this.retryContinuation = true;
          if (!this.compactionHoldsTaskLine) this.taskLine.enterWorking(); // 守恒闸拦下（记录在场）
        } else {
          // aborted / exhausted：终态揭示——红 ✗ 驻留 + 账冻结（V-3 注⑧：
          // footer 尾注腿退役——件 12 态④ 输入框上方位为失败唯一主呈位，
          // 「输入框上方 + footer 尾」双位收敛为单位）；失败直呈律（V-0 注②）
          // 携因由任务行态④单源承载——pendingFailReason 缺席兜底裸形
          // （诚实缺席非陈因）；failed 无收尾行（错误块与任务行已足，不叠装饰行）
          this.markRunEnded(); // 挖掘 31 轮 [8]：终点落账共用（failed 形窗内浮层在途段同样折入）
          this.speedSuppressed = true; // 行1 速度段呈现抑制（注⑪②——失败终态同 aborted 律）
          this.taskLine.enterError(this.pendingFailReason ?? undefined);
          this.pendingFailReason = null; // 消费即清（终态后账不复用）
          this.runSeedAt = null; // 种子账收口（failed 无收尾行——种子不复用）
          this.refreshFooter(); // 低频锚：累计段随 run 落账拉现值（失败腿同样落账）
        }
        this.touchFixed();
        break;
      case 'message_start':
        // 态② 思考中（V-4 注⑪⑦ 细分起跑缺省——首 update 尾块分诊纠正，零空窗；
        // assistant 流式窗口开，message_end 归态①）
        if (event.role === 'assistant') {
          this.disarmBacktrack(); // R10：入思考忙态解除 prime
          this.turnEstimator.reset(); // 本轮重置（每 turn 起跑——基线重建，重试续入同律新账）
          this.turnStreamStartedAt = this.now(); // 流中相位分母起跑（注⑪⑥c 速度腿——行1 速度槽流中读数）
          this.contextStreamLive = true; // 上下文流中平滑开窗（注⑪②——settled + 估值器）
          this.invalidateCountDisplay(); // 新消息——计数显示缓存失效（相位切换立即失效：读位现算，须早于下方同步直出帧）
          // 守恒闸：记录在场期态② 不进场（事件账照常记）；新消息起跑——留存的
          // 末枚 delta 尾类复位（复原律重建态① 的三真输入之一）
          this.lastTailKind = null;
          if (!this.compactionHoldsTaskLine) this.taskLine.enterThinking();
          this.thinkingHeaderBlockIndex = null; // 新消息——块身份账重开（R29/spec-97 块界判据）
          this.headSampler.reset(); // 新消息——活头采样位复位（暂存槽 / 窗 / 在屏值账同清）
          this.labelSampler.reset(); // 新消息——折叠标签采样位复位
          this.modelCallStartedAt = this.now(); // R99 模型调用起点
        }
        break; // 正文流式归直播路——固定区零扰动（任务行 onChange 自触重画）
      case 'message_update':
        // 聚焦 assistant message_update 已在 onEnvelope 经 StreamPacer → syncReleasedStream 收口
        break;
      case 'tool_execution_start':
        this.runToolCount += 1; // 收尾行纯对话轮判据（重试续入不清——整 run 口径）
        if (this.runStartedAt === null) this.runCountsPartial = true; // 部分观察旗：未见 agent_start 窗内累加即置位（计数=接入点起算的部分值）
        // 守恒闸：记录在场期工具段写入拦下（事件账 / 工具面板照常）
        if (!this.compactionHoldsTaskLine) this.taskLine.setTool(toolFaceZh(event.name)); // 态① 工具段 `⚙ 动词 …` 优先（V-0 注⑤用户面动词）
        this.toolPanel.begin(event.toolCallId, event.name, event.arguments); // 件 5：建档不建行（原始名建档——插件腿查表依赖；行呈现位转写）
        this.toolStartedAt.set(event.toolCallId, this.now()); // R99 工具累计时长起点
        this.touchFixed();
        break;
      case 'tool_execution_end':
        if (!this.compactionHoldsTaskLine) this.taskLine.setTool(null); // 守恒闸拦下
        this.toolPanel.end(event.toolCallId); // 件 5：end 即摘行
        // R99 工具累计时长结差（注入钟起止差——本地观察账；倒钟防御 max 0）
        const toolStartedAt = this.toolStartedAt.get(event.toolCallId);
        if (toolStartedAt !== undefined) {
          this.runToolDurationMs += Math.max(0, this.now() - toolStartedAt);
          this.toolStartedAt.delete(event.toolCallId);
        }
        this.refreshTodo(); // 件 4：刷新三时点之二（写后即显）
        this.appendTodoSnapshotsLive(); // 件 B8：todo 快照落史直播腿（写后即落块）
        this.touchFixed();
        break;
      case 'tool_execution_update':
        this.toolPanel.applyUpdate(event.toolCallId, event.update); // 件 5：首 update 建行
        // R78 详情行供数律（07 篇 L271「工具末行输出——进度面板已为该工具建行时
        // 跳过，面板保留为 berry 特色」）：applyUpdate 首 update 即建行——面板已在
        // 呈现该工具尾行，详情行不双显；详情位清空（防御位——现码思考相位不受理
        // 详情供数，此处置空恒为幂等；供数位语义留给组件单测锁）；守恒闸拦下
        if (!this.compactionHoldsTaskLine) this.taskLine.setDetailsText(null);
        this.touchFixed();
        break;
      case 'message_end':
        // 聚焦 assistant message_end 已在 onEnvelope 经短收尾与 completeMessageEndNow 单源收口；
        // 本位承接非助手消息（种子 user 消息时戳入暂存位 + 审批延后队列流停锚检查）
        if (isStandardMessage(event.message) && event.message.role === 'user' && event.channel === undefined) {
          this.pendingSeedAt = event.message.timestamp;
        }
        this.maybePromoteDelayedApprovals();
        break;
      case 'turn_end':
        this.invalidateCountDisplay(); // turn 收口——计数显示缓存失效（紧随的 context_usage 落账同帧读真值）
        this.accumulateUsage(); // 件 6：累加时点（非呈现时点）
        break;
      case 'context_usage':
        // 行1 上下文三件套供数（E-4——turn 收口随发，turn_end 前）：字段缺席
        // = 未知不显示（codex 语义——双可选）；供数器渲染期活拉，本位落账
        // + 触帧收敛（单发事件即帧——供数链测试面直锁）
        this.contextUsedTokens = event.usedTokens ?? null;
        this.contextMaxTokens = event.maxTokens ?? null;
        this.invalidateCountDisplay(); // 真值落账——显示缓存失效（本帧即读真值，不吃窗内陈值）
        this.touchFixed();
        break;
      default:
        break; // 消息族其余/turn 族其余不触固定区
    }
  }

  /**
   * usage 归零清行（agent_start 全新 run / repaint——件 6 清账重计条款；速度时戳
   * 连清）。界面美化役批 4/5：run 账面连革新位随本单源清——工具计数（收尾行
   * 纯对话轮判据）、种子时戳（收尾行时刻源）、重试续入标记（防跨 run 泄漏）。
   * 重试续入的 agent_start **不走本路**（applyFocusedEvent 分诊——整 run 口径律）。
   */
  private resetUsage(): void {
    this.pendingUsage = null;
    this.usageTotal = ZERO_USAGE;
    this.turnEstimator.reset(); // V-4 注⑪⑦：本轮账连清（新 run/切焦清账——中途附着本轮诚实缺席）
    this.invalidateCountDisplay(); // 计数显示缓存连清（轨道 A——切焦 / 新 run 读位现算）
    this.runStartedAt = null; // 批C：清账连清起点（repaint/切焦中途附着即无起点——速度段诚实缺席）
    this.runEndedAt = null;
    this.elapsedPausedMs = 0; // 累计暂停墙钟连清（挖掘 31 轮 [8]）——开窗深度与锚
    // 保留：窗在场跨切焦存活（切焦不清他人窗），fresh agent_start 侧重锚
    this.turnStreamStartedAt = null; // 流中相位分母连清（注⑪⑥c——中途附着本轮无起点，与估值器 reset 同刻）
    this.contextStreamLive = false; // 丙 M6（R134）：流中相位窗连清——切离再切回流式会话时首条 update 正常重锚 turnStreamStartedAt
    this.runToolCount = 0;
    this.runRetryCount = 0;
    this.runCountsPartial = false; // 部分观察旗连清（fresh agent_start / repaint 切焦——新观察窗完整口径）
    this.runToolDurationMs = 0; // R99 工具累计时长连清
    this.toolStartedAt.clear();
    this.runModelCallCount = 0; // R99 模型调用计数/累计时长连清
    this.runModelDurationMs = 0;
    this.modelCallStartedAt = null;
    this.runSeedAt = null;
    this.pendingSeedAt = null; // 暂存位连清（切焦防上一焦种子泄漏到新焦收尾行）
    this.retryContinuation = false;
    this.speedSuppressed = false; // 行1 速度段呈现抑制复位（新 run 成功形重开——切焦同清）
    this.speedDisplayCache = null; // 速度槽显示缓存连清（E 件——新 run 首帧刷新，不承上一 run 终值）
    this.statusLine.setStatus('');
    // 注⑪② 上下文对**不入本清账族**：used/max 是会话级量（窗口占用跨 run
    // 边界连续），新 run 流中平滑以其为基线；清位归切焦锚 onRepaint（per
    // focus 首轮前整段缺席律）
  }

  /**
   * turn 收尾行（界面美化役批 5 件 9 + V-0 注⑥ → R29/spec-95 翻档——2026-12-02
   * TUI 对标 Codex 批 07 篇 L302 真源段 + L345）：成功形取对标来源形 = **2 列
   * 缩进的 dim 文本行** `  用时 1m 2s · 14:32 · 工具 3 次 · 重试 1`
   * （separators.rs:11-18、:102-158）——①加回完成时刻段（当日只显时刻、非当日
   * 带月日、跨年带年；时制随系统钟设置——TuiBackendOptions.hourCycle 缺省走
   * contracts detectHourCycle 探测，测试面注入钉死；时刻真源 = runEndedAt 终点
   * 时戳，中途附着无终点回退 now）；②时长取 Codex 形（秒不补零、亚秒 <1s——
   * contracts formatElapsedRecap；耗时真源仍 = agent_end 载荷 durationMs 整秒档
   * 〔A-3 唯一真源〕?? 本地观察账）；③文案标签门 >60s 两级制退役（已知时长恒
   * 显标签——≤60s 无标签纯线形废）；④全宽 ── 补齐形退役（缩进折行与 dim 归
   * 渲染位 transcript turnRecapLines——resize 后按新宽重算，weakRule 弱线双档随
   * 之退役）；⑤四律维持：段缺席形（工具 / 重试零省段）、纯对话轮双零整行缺席
   * （行呈现门 = 作业判据与时长无关）、取消形 `⏹ 对话已取消——14:32`（取消回执
   * 非记账行——时刻段保留、恒 24 小时制 formatClockHM；时刻源 = 本 run 种子
   * user 消息时戳，中途附着无种子回退 runEndedAt）、failed 终态无收尾行（错误
   * 块本体呈现——调用面分档）。段集/整行构造走 contracts runRecapLine 单源
   * （2026-10-04 双站收编——webui frames runCloseLine 同源）。**部分观察加注**
   * （收尾行中途附着计数段加注形——webui frames 跨通道同律）：本屏未亲见 run
   * 开头（runStartedAt === null 中途附着）或部分观察旗在场（中途接入窗内累加
   * 过计数——retry 续入重开观察窗而 run 级账不清）→ 计数段逐段尾注「（自本次
   * 接入起算）」；耗时与时刻段恒不加注（口径分立）。取消形 dim 经 SGR 直拼
   * （瞬时行纯文本路——appendTransientCapped 的 ANSI 感知收口保样式存活）。
   */
  private appendClosingLine(status: 'completed' | 'aborted', durationMs?: number): void {
    if (status === 'aborted') {
      const clockAt = this.runSeedAt ?? this.runEndedAt ?? this.now();
      this.appendTransientLine(`${DIM_SGR}⏹ 对话已取消——${formatClockHM(clockAt)}${SGR_RESET}`, { persist: true });
      return;
    }
    if (this.runToolCount === 0 && this.runRetryCount === 0) return; // 纯对话轮：整行缺席（双零判据——行呈现门）
    const elapsedMs =
      durationMs ??
      (this.runStartedAt !== null && this.runEndedAt !== null ? this.runEndedAt - this.runStartedAt : null);
    // 段集/整行构造走 contracts runRecapLine 单源（四段序/段缺席形/重试段
    // 无「次」字等段形知识归单源头注；双零整行缺席判据留调用侧上一行）；
    // 完成时刻 = run 终点时戳（markRunEnded 落账——中途附着无起点亦有终点）；
    // 部分观察判据 = runStartedAt === null || runCountsPartial（TUI 侧第二支
    // 结构性冗余——见字段诚实化注；词面归 contracts 单源）
    const recap = runRecapLine({
      durationMs: elapsedMs,
      toolCount: this.runToolCount,
      retryCount: this.runRetryCount,
      partialObserved: this.runStartedAt === null || this.runCountsPartial,
      completedAt: this.runEndedAt ?? this.now(),
      nowMs: this.now(),
      hourCycle: this.hourCycle,
      // R99 指标段供数（本地观察账——工具 start/end 与 assistant message 起止的注入钟差；
      // 零值不出括号段）
      toolDurationMs: this.runToolDurationMs,
      modelCallCount: this.runModelCallCount,
      modelDurationMs: this.runModelDurationMs,
    });
    // 载体迁块（挖掘 43 轮件 A）：成功形 recap 走 turn-recap 块（live-only——
    // 占帽、repaint 重建后诚实消失）；2 列缩进折行与 dim 归渲染位单源
    // turnRecapLines（R29/spec-95——resize 后按新宽重算；空词面零行）
    this.appendTurnRecapLine(recap);
  }

  /**
   * run 级平均速度（tok/s）——三反馈批C：run 累计 totalTokens ÷ run 时长（终点
   * 缺席按当下墙钟现算 = run 中刷新锚的 running average）。诚实缺席四形返
   * null：无起点时戳（repaint/切焦中途附着）、时长 <1s（亚秒 run 平均速度无
   * 意义）、零 token、（呈现面专属）failed/aborted 终态不显段。
   */
  private runSpeedTokensPerSecond(): number | null {
    if (this.runStartedAt === null) return null;
    const elapsedMs = (this.runEndedAt ?? this.now()) - this.runStartedAt;
    if (elapsedMs < 1000) return null;
    if (this.usageTotal.totalTokens <= 0) return null;
    return (this.usageTotal.totalTokens * 1000) / elapsedMs;
  }

  /**
   * 暂停耗时计时（挖掘 31 轮 [8]——审批等待计时暂停批）：深度 +1——overlay
   * 族与应答车两族独立单槽，并存时深度化（0→1 才落锚——嵌套不覆锚，避免
   * 内层先关把外层仍在途的暂停段折断漏计）。
   */
  private pauseElapsedClock(): void {
    if (this.askPauseDepth === 0) this.elapsedPauseAt = this.now();
    this.askPauseDepth += 1;
  }

  /**
   * 恢复耗时计时（挖掘 31 轮 [8]）：深度 -1，归零且锚在场才折入累计暂停墙钟
   * （now-锚 取 max(0,·) 防倒钟）；未归零保持暂停（外层窗仍开）。任一落定
   * 路径（approve/deny/abort/应答收口）都过此单汇点——比对位持有者防迟到
   * 路径误收他人槽。
   */
  private resumeElapsedClock(): void {
    if (this.askPauseDepth === 0) return;
    this.askPauseDepth -= 1;
    if (this.askPauseDepth === 0 && this.elapsedPauseAt !== null) {
      this.elapsedPausedMs += Math.max(0, this.now() - this.elapsedPauseAt);
      this.elapsedPauseAt = null;
    }
  }

  /**
   * run 终点落账（挖掘 31 轮 [8] 起 agent_end/retry_wait_end 共用）：终态时戳
   * 冻结 + 在途暂停段折入累计（run 落窗内收口——终态后再无浮层占用语义）。
   */
  private markRunEnded(): void {
    if (this.elapsedPauseAt !== null) {
      this.elapsedPausedMs += Math.max(0, this.now() - this.elapsedPauseAt);
      this.elapsedPauseAt = null;
    }
    this.runEndedAt = this.now();
  }

  /** turn_end 累加（暂存的 assistant 用量并入 run 级账本；cost 在场累货币额） */
  private accumulateUsage(): void {
    const pending = this.pendingUsage;
    if (pending === null) return;
    this.pendingUsage = null;
    const prev = this.usageTotal;
    this.usageTotal = {
      input: prev.input + pending.input,
      output: prev.output + pending.output,
      cacheRead: prev.cacheRead + pending.cacheRead,
      cacheWrite: prev.cacheWrite + pending.cacheWrite,
      totalTokens: prev.totalTokens + pending.totalTokens,
      cost: prev.cost + (pending.cost?.total ?? 0),
      currency: prev.currency ?? pending.cost?.currency ?? null,
    };
  }

  /** todo 面板刷新（todoFor 注入缺席 = 面板缺席零变化——件 4 条款） */
  private refreshTodo(): void {
    if (this.todoFor === undefined) return;
    this.todoPanel.update(this.todoFor(this.sessionId));
  }

  /**
   * todo 快照落史直播腿（挖掘 35 轮 B8——tool_execution_end 锚，refreshTodo
   * 邻位）：拉读面全序列逐条过闸（闸在 transcript——seq 已录位/同签均跳过，
   * 故全量迭代幂等；批内多次 todo 调用中间态不丢）。落块才入 present 链：
   * onEnvelope 的 present 快照先于 applyFocusedEvent（2611 序），本位须自补
   * present + render 两步（appendApprovalDecisionLine 同律）——缺此步新块
   * 不入帧。注入缺席 = no-op 零变化。
   */
  private appendTodoSnapshotsLive(): void {
    if (this.todoSnapshotsSource === undefined) return;
    const before = this.transcript.blockCount;
    for (const entry of this.todoSnapshotsSource(this.sessionId)) {
      this.transcript.appendTodoSnapshot(entry);
    }
    if (this.transcript.blockCount === before) return; // 闸全跳过——零帧源不扰动
    this.enqueuePresent();
    this.requestRender();
  }

  /**
   * 件 7 进度态按会话事件账（任一会话 run 未终态即忙——终端标签页注意力模型）：
   * 在飞净计数 agent_start +1 / agent_end -1，均按信封 sessionId 归账、clamp ≥ 0
   * （进程内事件无错过窗——clamp 只防重复 end 不穿底；归零删条目）。聚焦位不参
   * 账（07 件 7 判据勘正——事件时刻聚焦位分两路在切焦场景与主句背离）。
   * 退避窗族（retry_wait_start / end 与 failed 待收口）同位记入
   * retryWaitBySession 事件账——在账会话亦忙（Wave 1a 冷读闸清偿：修前 failed
   * 即按净计数归零翻闲——退避窗内进度清零、教学提示与空态引导闪现、续入再翻忙）。
   * 忙闲迁移才写 progress 序列（同态静默——周期重发归 osc 保活自持）。
   * stop 后静默短路（终退不再写字节）。
   */
  private trackProgress(env: SessionEnvelope): void {
    if (!this.running) return; // 停后残事件防御——与 requestRender 同闸
    const { event } = env;
    if (event.type === 'agent_start') {
      this.inFlightBySession.set(env.sessionId, (this.inFlightBySession.get(env.sessionId) ?? 0) + 1);
      this.retryWaitBySession.delete(env.sessionId); // 代理轮起跑——退避窗 / 续入待起跑占位清位
      // ④ 快照随新 run 离场（批注 ③）：记录保留、其④快照丢弃（新 run 的 agent_start
      // 即④的逻辑离场——任务行④ 由 onEnvelope 对账位重入态⑤ 盖掉）
      const record = this.compactionRecords.get(env.sessionId);
      if (record !== undefined) record.coveredError = null;
    } else if (event.type === 'agent_end') {
      // clamp ≥ 0：净计数不越零（重复 end 不累积负账）；归零删条目
      const next = Math.max(0, (this.inFlightBySession.get(env.sessionId) ?? 0) - 1);
      if (next > 0) this.inFlightBySession.set(env.sessionId, next);
      else this.inFlightBySession.delete(env.sessionId);
      if (event.status === 'failed') {
        // failed 待收口：run 未终态——持有忙态至窗开（retry_wait_start）或收口
        // （retry_wait_end 各 outcome；驱动侧保证必随发其一）
        this.retryWaitBySession.set(env.sessionId, null);
      } else {
        this.retryWaitBySession.delete(env.sessionId); // 真终态（completed / aborted）防御清位
      }
    } else if (event.type === 'retry_wait_start') {
      // 退避窗开（与聚焦位任务行态③ 同刻置位——attempt / maxAttempts / nextAt 供
      // 切焦往返复原态③；nextAt 绝对时刻律：倒计时消费端本地钟现算）
      this.retryWaitBySession.set(env.sessionId, {
        attempt: event.attempt,
        maxAttempts: event.maxAttempts,
        nextAt: event.nextAt,
      });
    } else if (event.type === 'retry_wait_end') {
      if (event.outcome === 'resumed') {
        // 续入待起跑：保持忙态至下一 agent_start（孤儿 resumed——溢出续入无窗——同形）
        this.retryWaitBySession.set(env.sessionId, null);
      } else {
        this.retryWaitBySession.delete(env.sessionId); // aborted 取消 / exhausted 燃尽：终态揭示——窗关
      }
    } else {
      return; // run 启停与退避窗族之外零扰动
    }
    // 忙态判据 = 在飞净计数 > 0 或退避窗在账（同会话两账不同时在账——起跑即清位）
    let busy = this.retryWaitBySession.size > 0;
    for (const count of this.inFlightBySession.values()) {
      if (count > 0) {
        busy = true;
        break;
      }
    }
    if (busy !== this.progressBusy) {
      this.progressBusy = busy;
      this.osc.setProgress(busy);
      this.syncFooterHint(); // 教学提示门控对账（忙闲翻转锚——缓存短路零重画）
    }
  }

  /**
   * 终端 title 待处置态对账（件 C——挖掘 46 轮）：应答车在场或模态浮层在场
   * 即开注意态（1s 交替拍 `[ ! ] 待处置`——终端标签页外显面：挂起/切走期
   * 屏内提示不可见，title 是唯一外显位），否则收。判据单源现取（inputAsk /
   * 栈内非 full 视图两账——B6 冷读甲路 F-1：full 视图只供路由与门控不计），四调用位：
   * activateInputAsk / input abort 清位〔sync 恒在
   * continueInputQueue 接续之后〕 / handleSubmit ask 收场〔同律〕 /
   * stack.onChange〔浮层开/关两触点〕。首行停机闸：stop 后迟到 abort/接续
   * 事件不得重启注意针（终退后零写出——trackProgress 同闸）。
   */
  /** 栈内是否存在非 full 且非贴底设置面板的待处置视图（乙 F1 + 2026-12-13 双模式注意态豁免） */
  private hasPendingBottomView(): boolean {
    for (const view of this.stack.contents) {
      const pres = view.presentation?.() ?? 'inline';
      if (pres !== 'full' && view !== this.pickerView && viewFixedSlotOf(view) !== 'settings-panel') return true;
    }
    return false;
  }

  private syncAttentionTitle(): void {
    if (!this.running) return; // 停机闸——迟到事件不重启针不写字节
    // B6 首轮冷读甲路 F-1 + B8 首轮冷读乙路 F1 + R146：注意态按非 full 且非用户主动 picker 的待处置视图
    // 或延后审批队列非空或 inputAsk 计
    this.osc.setAttention(this.inputAsk !== null || this.hasPendingBottomView() || this.delayedApprovals.length > 0);
  }

  /**
   * 触发入账（挖掘 36 轮 notify-osc9）：通道关（notifyConf null）恒零账；
   * 同窗合并——在账优先级高于新入则弃（审批／提问 1 压过轮完成 0，低不覆盖高；
   * 同级后到覆盖先到——R73 第五档与审批并存只发一条且文案为后到者）。
   * scheduleFn 缺席 = 同步直出（测试语义——零窗即发，armEscapeWindow 同构）。
   * 文案消毒归调用方（动态段帽前置），本方法只承合并与排程。
   * 档位收口（挖掘 37 轮 settings-notify-key）：单点档位判断——白名单不含
   * 该档即零账（缺席白名单 = 全集不滤；载波关短路优先级先于档位判断——两
   * 维分立）。入账点（trackDesktopNotice 三腿 + askApproval 审批档 + 提问档
   * 三处同步开窗位）前置传档位，散点漏判结构性消除；两记账腿（lastAssistantText／
   * noticeFailReason）不辖档位（零行为耦合——预览/原因账照记）。
   * sessionId（可选）= 入账归属会话——「空闲才响铃」与 agent_start 清账的判据位
   * （提问／审批档后端面无会话位——null，不参与空闲判）。
   */
  private enqueueNotice(text: string, priority: 0 | 1, trigger: NotifyTrigger, sessionId: string | null = null): void {
    if (this.notifyConf === null) return; // 通道关——零账零排程（缺席注入律；先于档位判断）
    if (this.notifyTriggersSet !== null && !this.notifyTriggersSet.has(trigger)) return; // 档白名单不含——零账
    if (this.pendingNotice !== null && this.pendingNotice.priority > priority) return; // 低不覆盖高
    if (this.pendingNotice === null && this.scheduleFn !== null) {
      // 首入起窗（窗内后续只改账不重挂）
      this.noticeHandle = this.scheduleFn(() => {
        this.noticeHandle = null;
        this.flushNotice();
      }, NOTICE_COALESCE_MS);
    }
    this.pendingNotice = { text, priority, trigger, sessionId };
    if (this.scheduleFn === null) this.flushNotice(); // 同步直出档（无注入调度）——零窗即发（armEscapeWindow 同构）
  }

  /**
   * 提问档撤账（R73「应答即撤账」——对标来源 questions.rs:24-33 take_question_drafts）：
   * 在账为提问档时整条撤（窗内不误发——应答提交 / 取消 / signal abort 收场同调）；
   * 窗针随撤；非提问档（审批／轮终态）不动。
   */
  private cancelQuestionNotice(): void {
    if (this.pendingNotice === null || this.pendingNotice.trigger !== 'question-waiting') return;
    this.pendingNotice = null;
    if (this.noticeHandle !== null) {
      this.cancelFn(this.noticeHandle);
      this.noticeHandle = null;
    }
  }

  /** 在账清除（agent_start 清账位——R73「agent_start 到达时同时清 pendingNotice」） */
  private clearPendingNotice(): void {
    this.pendingNotice = null;
    if (this.noticeHandle !== null) {
      this.cancelFn(this.noticeHandle);
      this.noticeHandle = null;
    }
  }

  /**
   * 窗到点裁决：聚焦则整条弃（不补发不重挂——用户在场即零扰铃，codex 弃律
   * 同参；notifyCondition always 档短路本律——R73）；未聚焦 → osc.notify 发最高
   * 优先级文案（写失败闩死归 osc 自持）。
   *
   * 空闲才响铃（R73——对标来源 turn_runtime.rs:219-241 on_task_complete 仅
   * follow_up 未起跑 ∧ goal 非 active 才通知）：到点时该会话仍有后继工作（在飞
   * 净计数 > 0 ∨ 空闲探针命中〔goal 相位 running 等——R207 供数〕）→ 弃发不补发；
   * 他会话在飞不弃；提问／审批档（sessionId null）不参与本判。
   */
  private flushNotice(): void {
    const notice = this.pendingNotice;
    this.pendingNotice = null;
    if (notice === null) return;
    if (this.notifyCondition === 'unfocused' && this.terminalFocused) return; // 聚焦弃——整条不补发
    if (notice.sessionId !== null) {
      const stillBusy =
        (this.inFlightBySession.get(notice.sessionId) ?? 0) > 0 || this.noticeBusyProbe?.(notice.sessionId) === true;
      if (stillBusy) return; // 同会话后继工作在飞——弃发不补发
    }
    this.osc.notify(notice.text);
  }

  /**
   * 桌面通知触发路由（挖掘 36 轮 notify-osc9——onEnvelope 新腿，trackProgress
   * 旁挂；不问聚焦位——后台会话终态可达同语义）：触发四档——
   * - message_end（assistant 正文）→ 记正文预览账（轮完成预览单源——R73 起记
   *   **整文**不预取首行：消毒纯函数整文归一、字素帽 200）；
   * - agent_start → 清两账 + 清在账通知（「本轮」语义——陈摘要/陈原因不跨 run；
   *   R73 空闲才响铃的「候跑链已起跑」形：同会话 agent_start 到达即在账整条清）；
   * - agent_end completed → 「本轮完成：{预览}」（预览缺席裸词）；aborted →
   *   「本轮已中止」；failed → 只记原因账不通知（V-0 注② 揭示延后——重试
   *   路上不响假警报）；
   * - retry_wait_end {aborted|exhausted} → 「本轮失败：{原因}」（原因缺席
   *   裸词——两账分立）；resumed → 零通知。
   * 通道关时首行短路（三账全零——缺席注入律专项锁锚）。
   */
  private trackDesktopNotice(env: SessionEnvelope): void {
    if (this.notifyConf === null) return; // 通道关——零账零通知
    const { event } = env;
    if (event.type === 'agent_start') {
      this.lastAssistantText.delete(env.sessionId);
      this.noticeFailReason.delete(env.sessionId);
      if (this.pendingNotice?.sessionId === env.sessionId) this.clearPendingNotice(); // 同会话后继 run 起跑——在账清
      return;
    }
    if (event.type === 'message_end' && isStandardMessage(event.message) && event.message.role === 'assistant') {
      // 正文 text 块整文记账（多行并入归消毒——R73「两行 preview 并入单行」）
      const parts: string[] = [];
      for (const block of event.message.content) {
        if (block.type === 'text' && block.text.trim() !== '') parts.push(block.text);
      }
      if (parts.length > 0) this.lastAssistantText.set(env.sessionId, parts.join('\n'));
      return;
    }
    if (event.type === 'agent_end') {
      if (event.status === 'failed') {
        // 原因预存（retry_wait_end 契约无原因字段）——不通知（揭示延后）
        this.noticeFailReason.set(env.sessionId, event.errorMessage ?? '');
        return;
      }
      if (event.status === 'aborted') {
        this.lastAssistantText.delete(env.sessionId); // 消费即清（陈摘要不跨 run）
        this.enqueueNotice('本轮已中止', 0, 'turn-aborted', env.sessionId);
        return;
      }
      // completed：预览缺席 → 裸词（诚实缺席非陈摘要）
      const preview = this.lastAssistantText.get(env.sessionId);
      this.lastAssistantText.delete(env.sessionId); // 消费即清
      this.enqueueNotice(
        preview === undefined ? '本轮完成' : `本轮完成：${sanitizeNotifyText(preview, NOTIFY_PREVIEW_GRAPHEMES)}`,
        0,
        'turn-completed',
        env.sessionId,
      );
      return;
    }
    if (event.type === 'retry_wait_end') {
      if (event.outcome === 'resumed') return; // 续入——真终态未达，零通知
      // aborted / exhausted：真失败终态——原因消费即清（缺席裸词诚实形）
      const reason = this.noticeFailReason.get(env.sessionId) ?? '';
      this.noticeFailReason.delete(env.sessionId);
      this.lastAssistantText.delete(env.sessionId);
      // 档位 turn-failed（非 turn-aborted）：retry_wait_end 非 resumed 全 outcome 形
      // （含 aborted）皆「揭示延后后的真失败终态」——档位-事件映射见 TuiBackendOptions
      this.enqueueNotice(
        reason === '' ? '本轮失败' : `本轮失败：${sanitizeNotifyText(reason, NOTIFY_PREVIEW_GRAPHEMES)}`,
        0,
        'turn-failed',
        env.sessionId,
      );
    }
  }

  /**
   * 测试通知入口（R73——07 篇 L282 件 7「测试入口」句；对标来源 config_panel.rs:140-185
   * schedule_config_notification_test / send_config_notification_test）：5 秒后发一条
   * 测试通知——不经合并窗、临时绕焦点门与档白名单、不动失败闩。排程态单例 +
   * generation（在场时重复触发不再排程——回执「已在排程」）；载波关返 false
   * （回执「未能发出」）。回执三形经本方法 notify info 落屏：已排程（含 Ghostty
   * 聚焦提示——Ghostty 在聚焦时不显示横幅）/ 未能发出 / 已发出。返回 boolean =
   * 是否已排程（载波关 / 已在排程 → false）。scheduleFn 缺席 = 同步直出（测试语义）。
   */
  notifyTest(): boolean {
    if (this.notifyConf === null) {
      this.notify('测试通知未能发出——桌面通知已关闭，请检查终端连接与通知设置', { level: 'warn' });
      return false;
    }
    if (this.notifyTestInFlight !== null) {
      this.notify('已有测试通知在排程——请切换到其他窗口等待', { level: 'info' });
      return false;
    }
    this.notifyTestSeq += 1;
    const generation = this.notifyTestSeq;
    this.notifyTestInFlight = generation;
    const scheduleGhosttyFocused = this.terminalFocused && isGhosttyTerminal(this.notifyEnvRef?.TERM_PROGRAM);
    this.notify('测试通知已排程：5 秒后发出——请切换到其他窗口', {
      level: 'info',
      hint: scheduleGhosttyFocused ? 'Ghostty 在聚焦时不显示横幅' : undefined,
    });
    const send = (): void => {
      if (this.notifyTestInFlight !== generation) return; // 过期代——已撤销或被重触发
      this.notifyTestInFlight = null;
      // 发送时刻现读 Ghostty 焦点态（B-F4——用户在 5 秒窗内可能切离或切回；对标 config_panel.rs:169-175）
      const sendGhosttyFocused = this.terminalFocused && isGhosttyTerminal(this.notifyEnvRef?.TERM_PROGRAM);
      const sent = this.osc.notify('berry-agent 测试通知');
      this.notify(
        sent
          ? sendGhosttyFocused
            ? '测试通知已发出——Ghostty 在聚焦时不显示横幅，请查看系统通知设置'
            : '测试通知已发出——请查看系统通知'
          : '测试通知未能发出——请检查终端连接与通知设置',
        { level: sent ? 'info' : 'warn' },
      );
      this.touchFixed();
    };
    if (this.scheduleFn === null) {
      send();
      return true;
    }
    this.notifyTestHandle = this.scheduleFn(() => {
      this.notifyTestHandle = null;
      send();
    }, NOTIFY_TEST_DELAY_MS);
    return true;
  }

  /**
   * 固定区 v2 重建（自上而下段序——V-4 注⑪① 笔3 定序 + 2026-10-08 TUI 对标
   * Codex 五件批 D 件应答段底部迁移〔07 §4.3 呈现位翻档 + V-3 注⑦ ⑤ 底栈
   * 扩段对端注〕）：todo 面板（件 4——todoFor 缺席/空表即零行）→ 任务状态行
   * （件 12——编辑器正上方）→ 排队常驻面板 → 编辑器（动态量高；聚焦态 = 无
   * overlay 占焦）→ 补全弹层（R-6 弹出位翻档——自编辑器上方迁编辑器下方，
   * 段五.四；fixed-budget 梯不动〔popup 仍梯末位——牺牲序不变〕）→
   * **应答段**（input-ask 提示行 + overlay 面板栈常规组——confirm/select
   * 浮层自固定区顶部段迁编辑器下方；件 B〔2026-10-16 用户三反馈〕审批面板
   * 再迁底栈带〔段八之一.五〕、应答段收缩为常规组；在场才占行、
   * 入恒保底族〔段内超帽走 fx2-B 滚动窗——不整段隐没〕；占焦模态律与键
   * 路由不变——呈现位迁移非交互语义迁移，键路由按 stack.size 判定与渲染
   * 位零耦合）→ 状态行底栏三行栈（行1 仪表 + 行2 环境——1-2 行，注⑪①）→
   * **审批组**（件 B——ApprovalPanel 呈现带：footer 之后、JobPanel 之前钉位，
   * 用户令「跟子代理是一个区域的」）→ 后台任务面板（注⑪① 行3）→ 工具进度
   * 面板（件 5——2026-12-10 用户令迁底栈带最底行，同在场为屏底末段；07 篇
   * 同日批注）。编辑光标经 EditorView setCursor 声明 →
   * MainScreen.setFixed 声明位落 cup。
   *
   * 段量高经固定区段优先级截断（07 §4.1 挂账解挂批 C②）：极小终端固定区
   * 总高 > 视口时依牺牲步序截断（2026-10-03 三轮深扫批注释翻档：原粗排序
   * 「行2 让位 > 输入框收窄」与实装相抵——实装行2 先于输入框让位）——
   * 低段 todo/工具进度先缩后隐 → 状态行行2 隐〔注⑪⑧ 垂直牺牲梯，行1
   * 仪表恒保底〕→ 输入框收缩至内容高〔五件批 A+B 语义收窄——弃垫与最小
   * 高铺垫不噬内容行，下限 1 不变；内容行数 = 帽内视觉行数 + 回搜行——九勘①〕
   * → 补全弹层按编辑器保底槽取余量缩 / 隐〔七勘①——保底槽之外的内容行先于弹层
   * 缩让〕→ **编辑器末位硬夹**〔R69 inline 钳制承载面——各段让位落定后仍越预算即
   * 夹至剩余预算行（只下不上、下限 1——回搜行在场取 2，九勘②），被夹即进内部
   * 滚动与右内衬 `↑`／`↓`〕——分配律单源 fixed-budget.ts；生效锚即本件段高重算
   * 既有路（touchFixed/requestRender 收敛 + repaint/resize 全量重画同收敛）。夹高
   * 迟滞的跨帧态由本件持有（`editorClampHeight`——上帧夹高作输入、本帧是否夹态作
   * 输出；稿整替即清——`editorReplaceGeneration` 见世代变即清账，七勘②）。
   *
   * `options.settleOnly`（2026-12-13 冷读第 3 轮清偿——权威重建前预收敛专用）：量高与状态
   * 同步照常，但只把本帧固定区总高与间隔让出态经 `driver.presetFixedGeometry` 预置到主屏
   * 几何账、**不落屏**（不画固定区、不置面板过渡收口位）——调用位随即执行权威重建并以常规
   * `renderFixed()` 收尾。
   */
  private renderFixed(options?: { readonly settleOnly?: boolean }): void {
    const { columns, rows } = this.driver.geometry;
    // B6 owned：帽同值注入（冷读接线对端 d）——`editor.setMaxHeight(cap)` 与 `allocateFixedBudget(…,
    // maxTotalRows)` 同一个 cap，且量高**前**注入（editorMeasure / editorContentRows 即夹帽后的值）；
    // 几何重算随每帧重注（resize / 复起后的首个 renderFixed 即收敛）。离底提示同帧对账
    //（内容 / 视口变化可令交互态翻转——非键路，协调者补充项 k / l）
    const ownsScreen = this.driver.geometry.ownsScreen;
    const ownedCap = this.fixedEditorCap ?? editorHeightCapForMode(rows, 'owned');
    if (ownsScreen) {
      this.editor.setMaxVisibleLines(ownedCap); // 呈现帽 + 翻页步幅同源（editor/** 不改——经既有公开面）
      this.editor.view.setMaxHeight(ownedCap); // 声明帽（右内衬列滚动指示形——R69 编辑器侧消费位）
      this.syncFooterHint();
    }
    // 后台任务快照帧首拉取（界面美化役批6——UX 批6 A 件）：jobs 注入在场才
    // 拉（注入缺席零扰动）；帧频 O(n) 滤除终态——注册表帽 256 量级无害。
    // settle 推送锚另在 refreshJobs 公开面（闲态零帧源的即时收敛路）
    if (this.jobsSource !== undefined) this.jobPanel.update(this.jobsSource.running());
    // goal 持续态帧首拉取（件 G——单点单读，footer 供数器与 JobPanel 两消费
    // 面共帧缓存；闭包抛错 fail-open 空数组——pullSafe 同律不反噬渲染路）
    if (this.goalStatus !== undefined) {
      try {
        this.goalRowsCache = this.goalStatus() ?? [];
      } catch {
        this.goalRowsCache = [];
      }
      this.jobPanel.updateGoals(this.goalRowsCache);
    }
    // 排队面板帧首拉取（2026-10-05 ZCode TUI 对标批 + R58 两组形）：
    // queueGroupedFor（或 queueFor 返回分组对象）走 R58 两组分组面板；
    // 旧 queueFor 返回裸数组时维持既有单组逐条清单形兼容存量单测。
    const fetchedGroups = this.readQueueGroups();
    this.queueGroups = fetchedGroups ?? { steer: [], queued: [] };
    this.queuePreviews = this.readLegacyQueuePreviews() ?? [];
    const groupedQueueLines =
      fetchedGroups !== null && (fetchedGroups.steer.length > 0 || fetchedGroups.queued.length > 0)
        ? layoutQueuePreviewGroups(fetchedGroups, columns)
        : [];
    const contents = this.stack.contents;
    // B6 / 2026-12-13 设置选择器贴底化批：非 full 底部视图栈（与承载段按序拉链）先同步终端总行数
    // 给支持动态行帽的视图（如 /model 随 resize 重算 clamp(floor(rows × 0.4), 8, 16)）
    const bottomViews = contents.filter((view) => (view.presentation?.() ?? 'inline') !== 'full');
    for (const view of bottomViews) view.setViewportRows?.(rows);
    // 槽位分诊单源 = `viewFixedSlotOf`（surface 层声明位——`settings-panel` 贴底设置面板 /
    // `approval` 审批底栈带 / `overlay` 常规模态；零反向依赖 `panels/`）
    const settingsPanelContents = bottomViews.filter((c) => viewFixedSlotOf(c) === 'settings-panel');
    const approvalContents = bottomViews.filter((c) => viewFixedSlotOf(c) === 'approval');
    const regularContents = bottomViews.filter((c) => viewFixedSlotOf(c) === 'overlay');
    const hasSettingsPanel = settingsPanelContents.length > 0;
    // B6 owned：composer 是否被 Inline 视图替换（栈顶 Inline，或 Centered 对话框之下的前序 Inline——R-b / R-c）决定编辑器出流
    const topPresentation =
      bottomViews.length > 0 ? (bottomViews[bottomViews.length - 1]!.presentation?.() ?? 'inline') : null;
    const belowPresentation =
      bottomViews.length >= 2 ? (bottomViews[bottomViews.length - 2]!.presentation?.() ?? 'inline') : null;
    const ownedEditorReplaced =
      topPresentation === 'inline' || (topPresentation === 'centered' && belowPresentation === 'inline');
    const ownedViews = bottomViews.map((view) => ({
      content: view,
      slot: viewFixedSlotOf(view),
    }));
    // 编辑器聚焦 / 只读态在量高落位前同步（R70 失焦整块降档 + 失焦不画占位符；
    // R36 受控子代理只读态禁用占位同组）——量高先于态同步（measure 幂等无帧账
    // 副作用，与修前序一致）
    const editorMeasure = this.editor.measure(columns);
    // 内容行数单源（九勘①——帽内视觉行数 + 回搜行）：制度位下界 / 夹态判据 / 保底槽三处
    // 经 layoutFixed 同取；回搜行数另透传作末位硬夹下界取 2 的判据位（九勘②）
    const editorContentRows = this.editor.contentRows();
    const editorSearchRows = this.editor.searchRows();
    this.editor.setFocused(this.stack.size === 0);
    // 设计稿 v0.1.4 §5.2 R-c ③ / §10 B8：编排层每帧直调 EditorView.setDialogBackdrop（期 1 warningsActive 恒 false）
    this.editor.view.setDialogBackdrop(this.stack.topPresentation() === 'centered');
    if (this.shuttingDown) {
      this.editor.setDisabled(true, SHUTDOWN_PLACEHOLDER_TEXT);
    } else {
      this.editor.setDisabled(this.inputAsk === null && this.focusedSessionParentOwned(), PARENT_OWNED_INPUT_TEXT);
    }
    // 稿整替即清夹高账（R69 七勘②——整替世代变即清）：草稿被整体替换（排队弹回 / 命令回填 /
    // 外编回写 / seedDraft / 清稿入史……经 setText；undo／redo 快照恢复与草稿快照恢复
    // restoreDraft〔切焦 swapFocusDraft / 应答窗关闭 restoreAskDraft——十勘〕在模型本体递增）
    // 是离散事件、不是预算抖动——夹高迟滞不跨整替生效，见世代变即清账、按新稿与新余量重算
    //（否则 20 行稿夹 9、余量回 10 后整替 15 行稿仍显 9；应答窗内长答稿夹态、关窗恢复长主稿
    // 后迟滞按答稿夹高少显 1 行同形）；增量路（逐字 / 粘贴 / 删改键）与提交清稿 / 历史召回 /
    // 回搜预览还原世代不动，迟滞照常
    const replaceGeneration = this.editor.replaceGeneration();
    if (replaceGeneration !== this.editorReplaceGeneration) {
      this.editorReplaceGeneration = replaceGeneration;
      this.editorClampHeight = null;
    }

    // `?` 速查在场期忙闲对账（量高之前——同一帧内量高与直渲取同一行集；不在场零动作）
    this.syncShortcutsBusy();

    const { layout, popupFrameRows, editorClampHeight } = layoutFixed({
      columns,
      rows,
      editorMeasure,
      editorContentRows,
      editorSearchRows,
      // 上帧夹高（跨帧态输入——R69 夹高迟滞；null = 上帧非夹态）
      prevClampHeight: this.editorClampHeight ?? undefined,
      // owned 接线（B6 + 2026-12-13 设置选择器贴底化批）：仅五枚贴底设置面板在场时解除
      // ownedCap（终端高三分之二）二次夹紧（总高上限同 inline 取 rows − 1）；编辑器与运行期模态维持 ownedCap
      ...(ownsScreen
        ? {
            owned: {
              views: ownedViews,
              editorReplaced: ownedEditorReplaced,
              ...(hasSettingsPanel ? {} : { maxTotalRows: ownedCap }),
            },
          }
        : {}),
      todo: this.todoPanel.measure(columns),
      // 任务行想占行数（R78 详情行起 measure 可为 2..4 = header + 内联溢出行 / 详情行；
      // 0 = 离场）。R78 × 屏幕 B4 合流（07 篇 L271 落码注让位律）：layoutFixed 按
      // 「header 恒先保 + 详情行最低优先让位」给行——详情行只在 overlay / ask 行 /
      // 编辑器必保下限 / 排队预览 / 后台任务行 / 状态行占位后的余量内取行
      taskWanted: this.taskLine.measure(columns),
      groupedQueueLines,
      queuePreviews: this.queuePreviews,
      queueLegacyEnabled: this.queueFor !== undefined,
      // 弹层量高门按「栈空」判（B4 冷读甲 ③——R-e 视图栈非空时弹层强制 hidden；现行
      // activateAskLayer 开层即收弹层，本门把该不变量下沉到布局层：栈非空时弹层段
      // 恒零高，BottomArea 无「残留弹层段出流致后续段上移、grid 高仍含弹层行」的留白退化形）
      // `?` 速查覆盖层（R158）：在场才量高——只吃梯后余量（fixed-budget shortcuts 位）
      shortcuts: this.shortcutsWanted(columns),
      popup: this.popup.visible && this.stack.size === 0 ? this.popup.measure(columns) : 0,
      overlayRegular: regularContents,
      overlayApproval: approvalContents,
      settingsPanels: settingsPanelContents,
      askRows:
        this.inputAsk === null
          ? 0
          : this.inputAsk.sourceLabel !== undefined && this.inputAsk.sourceLabel.trim() !== ''
            ? 3
            : 1,
      tool: this.toolPanel.measure(columns),
      statusWanted: this.statusLine.measure(columns),
      jobsWanted: this.jobsSource !== undefined ? this.jobPanel.measure(columns) : 0,
      renderSegments: {
        todo: (buffer, region) => this.todoPanel.render(buffer, region),
        task: (buffer, region) => this.taskLine.render(buffer, region),
        shortcuts: (buffer, region) => this.shortcutsOverlay?.render(buffer, region),
        popup: (buffer, region) => this.popup.render(buffer, region),
        editor: (buffer, region) => this.editor.render(buffer, region),
        ask: (buffer, region) => this.renderAskHint(buffer, region),
        tool: (buffer, region) => this.toolPanel.render(buffer, region),
        status: (buffer, region) => this.statusLine.render(buffer, region),
        jobs: (buffer, region) => this.jobPanel.render(buffer, region),
      },
    });
    // 占位账同步键路门缓存（挖掘 29 轮件 5——两门单源：牺牲位键不吃）
    this.popupFrameRows = popupFrameRows;
    // 夹高迟滞跨帧态回存（R69）：本帧夹态 → 存实得高为下帧输入；非夹态 → 清
    this.editorClampHeight = editorClampHeight;
    // 贴底设置面板过渡判定（开层 / 收层 / 在场期固定区总高变化——见本方法 inline 尾段）
    const settingsPanelTransition =
      hasSettingsPanel !== this.settingsPanelOpen || (hasSettingsPanel && layout.total !== this.settingsPanelRows);
    this.settingsPanelOpen = hasSettingsPanel;
    this.settingsPanelRows = hasSettingsPanel ? layout.total : -1;
    // SurfaceOptions 下发（B4）：inline 折算常量（弹层 above-composer / 三行栈不分立）由驱动补全。
    // 权威重建前零写出预收敛（settleOnly）：只预置几何账、恒不落屏（owned 驱动无几何预置面——
    // 调用位 convergeInlineGeometryForRebuild 已按 ownsScreen 守卫，此处缺席即零动作）
    if (options?.settleOnly === true) {
      this.driver.presetFixedGeometry?.({ fixedHeight: layout.total, suppressGap: hasSettingsPanel });
      return;
    }
    if (ownsScreen) {
      // owned 声明值（设计稿 §6.1）：弹层 overlay 缺省（交互态 / 失焦 / 栈非空的强制 hidden 与
      // R-f 降级映射由 BottomArea 折算）、帽同值、失焦位（R70）
      this.driver.setFixedLayout(layout, {
        popupPlacement: 'overlay',
        separateStatusLine: false,
        maxHeight: ownedCap,
        unfocused: !this.terminalFocused,
      });
      return;
    }
    this.driver.setFixedLayout(layout, {
      popupPlacement: 'above-composer',
      separateStatusLine: false,
    });
    if (!settingsPanelTransition) return;
    // 贴底设置面板过渡（2026-12-13 冷读第 2 轮清偿）：MainScreen 已随几何落定让出 / 恢复
    // 间隔行并在收层时非清屏回填已定稿末段；标待补 present 由 flush 尾步（ops 之后）执行，
    // 既让可变槽尾窗与空态引导按新几何重评，又不打乱同帧已入队 transient 的到达序
    this.pendingPanelPresent = true;
  }

  /**
   * input-ask 提示行直渲（段七——3a R62 inline 例外：维持编辑器下方、不占 above
   * 槽位〔07 篇 L416 翻档注标「待用户确认」〕；`? ` 前缀维持 dim，问句正文加粗；
   * overlay 占焦期明示「待收场」；异会话 FIFO 排队数缀标——07 §4.1 路由序条）。
   */
  private renderAskHint(buffer: CellBuffer, region: Region): void {
    const ask = this.inputAsk;
    if (ask === null) return;
    const waiting = this.stack.size > 0 ? '（等面板关闭后作答）' : '';
    const queued = this.inputQueue.length > 0 ? `（后面还有 ${this.inputQueue.length} 个提问在排队）` : '';
    if (region.width <= 2) {
      buffer.writeText(region.row, region.col, ellipsize('? ', region.width), { dim: true });
    } else {
      buffer.writeText(region.row, region.col, '? ', { dim: true });
      buffer.writeText(region.row, region.col + 2, ellipsize(`${ask.message}${waiting}${queued}`, region.width - 2), {
        bold: true,
      });
    }
    // R148(a)：异会话 input ask 在问句之下呈现「会话：<label>」bold + 空行
    if (ask.sourceLabel !== undefined && ask.sourceLabel.trim() !== '' && region.height >= 2) {
      const labelRow = region.row + 1;
      const prefix = '会话：';
      const prefixW = stringWidth(prefix);
      if (region.width <= prefixW) {
        buffer.writeText(labelRow, region.col, ellipsize(prefix, region.width));
      } else {
        buffer.writeText(labelRow, region.col, prefix);
        buffer.writeText(labelRow, region.col + prefixW, ellipsize(ask.sourceLabel, region.width - prefixW), {
          bold: true,
        });
      }
    }
  }
}

/**
 * `layoutFixed()` 量高输入（编排层各段一次量高原值——设计稿 §2.2 / §2.5-1：
 * 编排层量高一次并完成 `allocateFixedBudget` 截断分配与 R29 段序编排，产出
 * `FixedLayout` 段列表交由 `ScreenDriver.setFixedLayout` 执行 blitter 落位，
 * 驱动不再自量）。
 */
export interface FixedLayoutMeasure {
  readonly columns: number;
  readonly rows: number;
  /** 编辑器量高原值（含帽钳呈现高 + 上下空行垫 2〔+ 回搜行 1〕） */
  readonly editorMeasure: number;
  /**
   * 帽内内容行数（**帽内视觉行数 + 回搜行**——九勘①单源 `Editor.contentRows()`）：
   * 让位腿占行判定式的内容地板、恒满高族帽式的编辑器保底槽、分配梯制度位下界与
   * 夹态判据四处同取。
   */
  readonly editorContentRows: number;
  /**
   * 回搜行数（0 / 1——九勘②）：回搜行在场时末位硬夹下界取 2（恒保段占满预算的极端形
   * 下也保内容视口至少 1 行）；透传 `allocateFixedBudget.editorSearchRows`，不参与
   * 帽式与余量算术（内容行数已经 `editorContentRows` 单源）。
   */
  readonly editorSearchRows: number;
  readonly todo: number;
  /**
   * 任务行想占行数（`TaskStatusLine.measure`——0 = 闲态离场 / 流式尾隐藏；1 = 仅
   * header；2..4 = header + 内联溢出行 / 详情行〔R78〕）。R78 × 屏幕 B4 合流（07 篇
   * L271 落码注让位律）：header 行沿「最小必保段超截断预算时整段隐」律，详情行是
   * 最低优先让位腿——只在余量内取行（原 `taskPresent: boolean` 布尔位退役）。
   */
  readonly taskWanted: number;
  /** R58 两组分组排版行集（空 = 非分组形） */
  readonly groupedQueueLines: readonly string[];
  /** 旧单组逐条清单预览（兼容存量形） */
  readonly queuePreviews: readonly string[];
  /** queueFor 注入在场（旧单组形开关） */
  readonly queueLegacyEnabled: boolean;
  /** 补全弹层想占行数（不可见 0） */
  readonly popup: number;
  /**
   * `?` 速查覆盖层想占行数（R158——设计稿 §5.2 R-e above 槽位 `shortcuts` 段；不可见 0）：
   * 只吃梯后余量（`allocateFixedBudget` shortcuts 位——不挤任何既有段，无余量整段隐去）。
   */
  readonly shortcuts?: number;
  /** overlay 常规组（confirm / select——R29 编辑器上方段）与审批组（R29 底栈带） */
  readonly overlayRegular: readonly OverlayContent[];
  readonly overlayApproval: readonly OverlayContent[];
  /** 贴底设置面板组（2026-12-13 设置选择器贴底化批——inline 占编辑器槽位替换编辑器；缺席视为空） */
  readonly settingsPanels?: readonly SurfaceView[];
  /** ask 提示行想占行数（1 / 0） */
  readonly askRows: number;
  readonly tool: number;
  /** 状态行想占行数（1-2） */
  readonly statusWanted: number;
  /** JobPanel 想占行数（注入缺席 0） */
  readonly jobsWanted: number;
  /**
   * 上帧编辑器夹高（R69 夹高迟滞——跨帧态由编排层 renderFixed 持有）：缺席 =
   * 上帧非夹态；在场 = 上帧实得高且上帧夹态。透传 `allocateFixedBudget.prevClampHeight`。
   * 稿整替即清账（七勘②）在编排层上游：整替世代变即不传本键。
   */
  readonly prevClampHeight?: number;
  /**
   * owned 接线（B6——tui-screen 设计稿 §5.2 R-e owned 口径 / §2.5-1 / §5.3）：在场即走 owned 段序
   * 与预算上限——ask 提示行按 R29 Codex 序迁编辑器上方；视图承载段（非 full 视图，按栈序——
   * 上层替换 composer、前序紧邻其上）落在 composer 位；`maxTotalRows` = R69 owned 帽（与
   * `editor.setMaxHeight` 同值）。缺席 = inline 段序（逐字节等价）。
   */
  readonly owned?: {
    /** 视图栈承载段（栈序；槽位 overlay / approval / settings-panel） */
    readonly views: readonly { readonly content: SurfaceView; readonly slot: ViewFixedSlot }[];
    /** 编辑器是否被 Inline 视图替换（出流——草稿不销毁只不呈现） */
    readonly editorReplaced: boolean;
    /** 底部区预算上限（`composer_height_limit` 对偶；贴底设置面板在场时缺席即解除三分之二二次夹紧） */
    readonly maxTotalRows?: number;
  };
  /** 各段直渲回调（纯函数不自持组件——由编排层注入闭包） */
  readonly renderSegments: {
    readonly todo: (buffer: CellBuffer, region: Region) => void;
    readonly task: (buffer: CellBuffer, region: Region) => void;
    readonly popup: (buffer: CellBuffer, region: Region) => void;
    /** `?` 速查覆盖层直渲（R158——想占 > 0 时必在场） */
    readonly shortcuts?: (buffer: CellBuffer, region: Region) => void;
    readonly editor: (buffer: CellBuffer, region: Region) => void;
    readonly ask: (buffer: CellBuffer, region: Region) => void;
    readonly tool: (buffer: CellBuffer, region: Region) => void;
    readonly status: (buffer: CellBuffer, region: Region) => void;
    readonly jobs: (buffer: CellBuffer, region: Region) => void;
  };
}

/**
 * `layoutFixed()` 产物：段列表载体 + 弹层本帧实占行数（供键路门缓存）+ 编辑器
 * 本帧夹高（null = 非夹态；编排层原样回存为下帧输入——纯函数零跨帧态）
 */
export interface FixedLayoutResult {
  readonly layout: FixedLayout;
  readonly popupFrameRows: number;
  /** 本帧编辑器夹高（实得高 < 内容行数时为实得高；否则 null） */
  readonly editorClampHeight: number | null;
}

/**
 * overlay 各层量高 + 视口帽注入（fx2-B）：栈低到高逐层先注入「剩余帽」再量高——
 * 支持 `setMaxHeight` 的层（`SurfaceView` 契约位——B7 起取代 `ViewportCapAware`
 * 旧协议，按名同在）在帽内自适收缩，未实现协议的层不受扰恒满高；
 * 逐层以剩余帽硬截且先扣上方 unaware 层自然高，保证总高恒 ≤ 预算且多层并陈
 * 不盲层（盲层只退化为极小终端形）。
 */
function measureOverlayStack(contents: readonly OverlayContent[], columns: number, cap: number): number[] {
  const unawareAbove: number[] = new Array<number>(contents.length).fill(0);
  let reserve = 0;
  for (let i = contents.length - 1; i >= 0; i--) {
    unawareAbove[i] = reserve;
    const upper = contents[i] as Partial<SurfaceView>;
    if (typeof upper.setMaxHeight !== 'function') reserve += contents[i]!.measure(columns);
  }
  const heights: number[] = [];
  let remaining = cap;
  for (let i = 0; i < contents.length; i++) {
    const content = contents[i]!;
    const aware = content as Partial<SurfaceView>;
    if (typeof aware.setMaxHeight === 'function') {
      aware.setMaxHeight(Math.max(0, remaining - unawareAbove[i]!)); // 剩余帽扣上方保留（层内窗口化自适）
    }
    const capped = Math.min(content.measure(columns), remaining); // 剩余帽硬截（不变量）
    heights.push(capped);
    remaining = Math.max(0, remaining - capped);
  }
  return heights;
}

/**
 * 贴底设置面板外硬帽（2026-12-13 设置选择器贴底化批——07 篇 L220 ①，双模式同式）：
 * `max(1, 预算行 − 状态行保底 1 行)`——低段 `jobs` / `tool` 与 `todo` / `task` / `queue` 同属
 * 让位腿不入外硬帽预扣（消除先算帽后算实占高的循环依赖、防低段反噬设置面板）；面板量高
 * 得出后计入 `overlaySum`，余段按既有余量式与牺牲梯分行或让位。
 */
function settingsPanelCap(budgetRows: number): number {
  return Math.max(1, budgetRows - 1);
}

/** 可见排队段渲染（R58 两组形 + 旧单组兼容形——按预算钳幅逐行写出，部分呈现退化） */
function renderQueueSegment(
  buffer: CellBuffer,
  region: Region,
  columns: number,
  usingGroupedQueue: boolean,
  groupedLines: readonly string[],
  legacyPreviews: readonly string[],
  queueRows: number,
  queueWantedRows: number,
): void {
  if (usingGroupedQueue) {
    // R58 分组排队面板：按预算钳幅逐行写出（余量不足部分呈现，末行省略）
    const truncated = queueRows < groupedLines.length;
    for (let i = 0; i < queueRows; i++) {
      const isLastTruncated = truncated && i === queueRows - 1;
      const text = isLastTruncated ? ellipsize(`${groupedLines[i] ?? ''} …`, columns) : (groupedLines[i] ?? '');
      if (text !== '') buffer.writeText(region.row + i, region.col, text, { dim: true });
    }
    return;
  }
  const n = legacyPreviews.length;
  const full = queueRows === queueWantedRows; // 满高判定（钳幅形 = 部分呈现）
  // 可见次条数：满高取帽内余额、部分呈现按实得行数收窄
  const itemRows = full ? Math.min(n - 1, QUEUE_PREVIEW_LIMIT - 1) : Math.min(n - 1, queueRows - 1);
  const hidden = n - 1 - itemRows; // 首条外不可见数（部分形回缀首行、满高形折行尾注）
  const headFold = !full && hidden > 0 ? ` +${hidden}` : ''; // 退化单行形折叠尾巴（回缀首行）
  buffer.writeText(region.row, region.col, ellipsize(`已排队 ${n}：${legacyPreviews[0] ?? ''}${headFold}`, columns), {
    dim: true,
  });
  for (let i = 1; i <= itemRows; i++) {
    buffer.writeText(region.row + i, region.col, ellipsize(`  ↳ ${legacyPreviews[i]}`, columns), { dim: true });
  }
  if (full && hidden > 0) {
    buffer.writeText(region.row + 1 + itemRows, region.col, `  + ${hidden} 条更多`, { dim: true }); // 超帽折叠尾行
  }
}

/**
 * 固定区量高 + 优先级截断 + R29 popups-029 inline 段序纯函数（设计稿 §5.2 R-e /
 * §5.3 + 07 篇 L416 R29 & R62 翻档注；R69 帽式——07 篇 L211 落码勘正 / 勘正 /
 * 再勘正 / 四勘合读）：
 *
 * 自上而下段序：
 * 1. todo 面板 → 2. 任务状态行 → 3. 排队预览 → 4. 补全弹层（R29 回迁编辑器上方）→
 * 5. select / confirm 面板（R29 回迁编辑器上方）→ 6. 编辑器 →
 * 7. ask 提示行（3a R62 inline 例外维持编辑器下方、不占 above 槽位）→
 * 8. 状态行三行栈 → 9. 审批面板（R29 inline 底栈带）→ 10. JobPanel →
 * 11. 工具进度面板（2026-12-10 用户令迁底栈带最底行——与 JobPanel 同在场时为
 * 屏底末段；07 篇同日批注）。
 *
 * **序（R69）= 恒满高族按帽式取满高 → 让位腿按余量让位 → 编辑器末位再夹**：
 * - 恒满高族（select / confirm / 审批 overlay 与 ask 行）视口帽 =
 *   `max(0, 预算行 − 状态行想占高 − 其余恒保段 − 编辑器保底槽)`——预算行 = 视口 − 1
 *   （腿不预扣）；其余恒保段 = ask 行与同栈其余 overlay 层（审批组先量占帽、常规组
 *   以残余帽再量——两组序不变）；编辑器保底槽 = `min(内容行数, EDITOR_RESERVE_ROWS)`
 *   （稿区 `Min(3)` 同义；内容行数 = 帽内视觉行数 + 回搜行——九勘①单源
 *   `Editor.contentRows()`，回搜态下保底槽的 3 含回搜行 1、与呈现最小高（Phase 0 P0-G 后为 1）非两面
 *   一数〔九勘④〕）。任务状态行 / 排队预览 / JobPanel 是让位腿、**不入帽式预留**；
 * - 任务行让位律（R78 × 屏幕 B4 合流——07 篇 L271 落码注）：任务行是让位腿——header 行
 *   沿「最小必保段超截断预算时整段隐」律；详情行（含内联消息溢出行）是**最低优先让位腿**：
 *   只在 overlay、ask 行、编辑器必保下限、排队预览、后台任务行与状态行占位后的余量内取行
 *   （余量不足按行数截，header 恒先保），让出的行回归编辑器帽内余量（viewportRows 随之
 *   减）；段高 = header + 实得详情行数；R-e 横幅门「任务运行态」推断沿段高 > 0。无详情
 *   形（想占 1）与修前逐字节等价；
 * - 编辑器末位硬夹归 `allocateFixedBudget`（纯函数——上帧夹高作输入、本帧夹高作输出；
 *   回搜行在场时下界取 2——九勘②，`editorSearchRows` 透传）；补全弹层余量按编辑器
 *   保底槽取式（七勘①）同归该件。
 *
 * 量高 / 截断分配算术与修前 `renderFixed` 逐式同源（fixed-budget 梯键集不变——只动
 * 帽式预留口径与「量高落位分离」）；量高在编排层做一次，驱动只按段列表落位。
 */
export function layoutFixed(m: FixedLayoutMeasure): FixedLayoutResult {
  if (m.owned !== undefined) return layoutOwnedFixed(m);
  const { columns, rows } = m;
  const settingsPanels = m.settingsPanels ?? [];
  const hasSettingsPanel = settingsPanels.length > 0;
  const usingGroupedQueue = m.groupedQueueLines.length > 0;
  // 贴底设置面板在场时编辑器隐藏、占高与内容地板归 0（07 篇 L220 ①——草稿保留在编辑器模型）
  const editorFloor = hasSettingsPanel
    ? 0
    : Math.min(m.editorMeasure, Math.max(EDITOR_MIN_HEIGHT, m.editorContentRows));
  const queuePresent = usingGroupedQueue || (m.queueLegacyEnabled && m.queuePreviews.length > 0);
  // 排队清单想占行数：分组形取分组排版总行数，旧单组形取帽内条数 + 超帽折行 1
  const queueWantedRows = usingGroupedQueue
    ? m.groupedQueueLines.length
    : queuePresent
      ? Math.min(m.queuePreviews.length, QUEUE_PREVIEW_LIMIT) + (m.queuePreviews.length > QUEUE_PREVIEW_LIMIT ? 1 : 0)
      : 0;
  const budgetRows = fixedBudgetRows(rows);
  // 任务行 header 占位（在场 = 想占行数 > 0——详情行最低优先让位腿不参与帽与三外挂腿先占，R78 × B4）
  const taskHeaderRows = m.taskWanted > 0 ? 1 : 0;
  // 视图帽：贴底设置面板外硬帽 = max(1, 预算行 − 状态行保底 1 行)（低段 jobs/tool 不入预扣，
  // 矮屏空间紧时 tool → todo → 状态行行 2 先于设置面板收缩）；运行期模态沿用 overlayCapRows
  let settingsHeights: number[] = [];
  let approvalHeights: number[];
  let overlayHeights: number[];
  let overlaySum: number;
  if (hasSettingsPanel) {
    const cap = settingsPanelCap(budgetRows);
    settingsHeights = measureOverlayStack(settingsPanels, columns, cap);
    const settingsSum = settingsHeights.reduce((sum, h) => sum + h, 0);
    const remain = Math.max(0, cap - settingsSum);
    approvalHeights = measureOverlayStack(m.overlayApproval, columns, remain);
    const approvalSum = approvalHeights.reduce((sum, h) => sum + h, 0);
    overlayHeights = measureOverlayStack(m.overlayRegular, columns, Math.max(0, remain - approvalSum));
    overlaySum = settingsSum + approvalSum + overlayHeights.reduce((sum, h) => sum + h, 0);
  } else {
    const overlayCap = overlayCapRows({
      budgetRows,
      statusWanted: m.statusWanted,
      askRows: m.askRows,
      editorContentRows: m.editorContentRows,
    });
    approvalHeights = measureOverlayStack(m.overlayApproval, columns, overlayCap);
    const approvalSum = approvalHeights.reduce((sum, h) => sum + h, 0);
    overlayHeights = measureOverlayStack(m.overlayRegular, columns, Math.max(0, overlayCap - approvalSum));
    overlaySum = approvalSum + overlayHeights.reduce((sum, h) => sum + h, 0);
  }
  // 任务行 / 排队行 / 后台任务行三外挂腿占行裁决（最小必保段超截断预算时整段隐——
  // 「先缩后隐」梯末位语义；任务行优先于排队行）。任务行 header 行沿本律恒先保
  // （R78 × B4 让位律：header 行沿既有「最小必保段超截断预算时整段隐」律）
  const taskHeaderKept = taskHeaderRows > 0 && overlaySum + m.askRows + editorFloor + 1 + m.statusWanted <= budgetRows;
  const taskBase = taskHeaderKept ? 1 : 0;
  const queueRows = queuePresent
    ? Math.max(
        0,
        Math.min(queueWantedRows, budgetRows - (overlaySum + m.askRows + editorFloor + taskBase + m.statusWanted)),
      )
    : 0;
  const jobRows =
    m.jobsWanted > 0
      ? Math.max(
          0,
          Math.min(
            m.jobsWanted,
            budgetRows - (overlaySum + m.askRows + editorFloor + taskBase + queueRows + m.statusWanted),
          ),
        )
      : 0;
  // 任务行详情行（R78 × 屏幕 B4 合流——07 篇 L271 落码注让位律）：**最低优先让位腿**——
  // 只在 overlay、ask 行、编辑器必保下限、排队预览、后台任务行与状态行占位后的余量内
  // 取行，余量不足按行数截（header 行恒先保——上裁决位）；header 隐则详情全让。让出的
  // 行回归编辑器帽内余量（下方 viewportRows 按 taskRows 实得减——让出的行不再预扣）
  const taskDetailRows = taskHeaderKept
    ? Math.max(
        0,
        Math.min(
          m.taskWanted - 1,
          budgetRows - (overlaySum + m.askRows + editorFloor + taskBase + queueRows + jobRows + m.statusWanted),
        ),
      )
    : 0;
  const taskRows = taskBase + taskDetailRows;
  // 量高原值 → 优先级截断分配（预算 = 视口 - 1：正文滚动区至少 1 行；外挂腿从梯预算外扣
  // ——梯总额 + 三外挂腿恒 ≤ 截断预算不变式保持）；上帧夹高透传（夹高迟滞——稿整替
  // 即清账在 renderFixed 上游）；回搜行数透传（九勘②下界取 2 的判据位）
  const budget = allocateFixedBudget({
    viewportRows: rows - taskRows - queueRows - jobRows,
    overlay: overlaySum,
    ask: m.askRows,
    popup: m.popup,
    editor: hasSettingsPanel ? 0 : m.editorMeasure,
    editorContent: hasSettingsPanel ? 0 : m.editorContentRows,
    editorSearchRows: hasSettingsPanel ? 0 : m.editorSearchRows,
    todo: m.todo,
    tool: m.tool,
    statusWanted: m.statusWanted,
    prevClampHeight: hasSettingsPanel ? undefined : m.prevClampHeight,
    // 速查只在直渲闭包在场时入预算（段不出则高不占——预算与段列表同账）
    shortcuts: m.renderSegments.shortcuts !== undefined ? m.shortcuts : undefined,
  });
  const r = m.renderSegments;
  const segments: FixedSegment[] = [];
  // 段一：todo 面板（件 4——输入框上方紧凑面板；清板即零行；截断隐 = 零高度）
  if (budget.todo > 0) segments.push({ id: 'todo', height: budget.todo, render: r.todo });
  // 段二：任务状态行（件 12——忙态在场闲态离场；段高 = header + 实得详情行数——R78 × B4 让位律；
  // R-e 横幅门「任务运行态」缺省由本段在场推断——沿段高 > 0）
  if (taskRows > 0) segments.push({ id: 'task', height: taskRows, render: r.task });
  // 段三：排队常驻面板（R58 两组形 + 旧单组兼容形）
  if (queueRows > 0) {
    const groupedLines = m.groupedQueueLines;
    const legacyPreviews = m.queuePreviews;
    segments.push({
      id: 'queue',
      height: queueRows,
      render: (buffer, region) =>
        renderQueueSegment(
          buffer,
          region,
          columns,
          usingGroupedQueue,
          groupedLines,
          legacyPreviews,
          queueRows,
          queueWantedRows,
        ),
    });
  }
  // 段四：补全弹层（R29 popups-029 inline 段序回迁——编辑器上方；fixed-budget 梯
  // 末位牺牲序不变；弹层展开吃转录区、footer/状态行不随让位）
  // 段三点五：`?` 速查覆盖层（R158——设计稿 §5.2 R-e：与补全弹层 / inline 和弦 HUD 互斥占同一
  // above 槽位；只吃梯后余量，无余量不出段）
  if (budget.shortcuts > 0 && r.shortcuts !== undefined) {
    segments.push({ id: 'shortcuts', height: budget.shortcuts, render: r.shortcuts });
  }
  if (budget.popup > 0) segments.push({ id: 'popup', height: budget.popup, render: r.popup });
  // 段五：select / confirm 面板（R29 popups-029 inline 段序回迁——编辑器上方，栈序叠放、
  // 量高已按视口帽收口——fx2-B/D 注；占焦模态律与键路由不变〔按 stack.size 判定〕）
  for (let i = 0; i < m.overlayRegular.length; i++) {
    const content = m.overlayRegular[i]!;
    const height = overlayHeights[i]!;
    if (height > 0)
      segments.push({ id: 'overlay', height, render: (buffer, region) => content.render(buffer, region) });
  }
  // 段六：贴底设置面板（设置选择器在场时占编辑器槽位、编辑器隐藏但草稿保留——07 篇 L220 ① / L279）
  // 或常规编辑器（光标声明经 EditorView setCursor → 驱动 setFixedLayout 声明位落 cup）
  if (hasSettingsPanel) {
    for (let i = 0; i < settingsPanels.length; i++) {
      const content = settingsPanels[i]!;
      const height = settingsHeights[i]!;
      if (height > 0) {
        segments.push({ id: 'settings-panel', height, render: (buffer, region) => content.render(buffer, region) });
      }
    }
  } else {
    segments.push({ id: 'editor', height: budget.editor, render: r.editor, cursorOwner: true });
  }
  // 段七：input-ask 提示行（3a R62 inline 例外——维持编辑器下方、不占 above 槽位；恒保不截；R148(a) 异会话 sourceLabel 占 3 行）
  if (m.askRows > 0) segments.push({ id: 'ask', height: m.askRows, render: r.ask });
  // 段八：状态行底栏三行栈（V-4 注⑪① 笔3——行1 仪表 + 行2 环境；极小终端行2 让位可 1）
  segments.push({ id: 'status', height: budget.status, render: r.status });
  // 段九：审批组（件 B / R29 inline 底栈带——状态行之后、JobPanel 之前；恒保底族）
  for (let i = 0; i < m.overlayApproval.length; i++) {
    const content = m.overlayApproval[i]!;
    const height = approvalHeights[i]!;
    if (height > 0)
      segments.push({ id: 'approval', height, render: (buffer, region) => content.render(buffer, region) });
  }
  // 段十：后台任务面板（注⑪① 行3——状态行之下；段内低段高容量收口在 JobPanel.render 容量自洽）
  if (jobRows > 0) segments.push({ id: 'jobs', height: jobRows, render: r.jobs });
  // 段十一：工具进度面板（件 5——正在流 partial 的工具各占一行；清板即零行）
  // 〔2026-12-10 用户令：自「编辑器与状态行之间」迁底栈带最底行（07 篇 L278 同日批注）——
  // 与 JobPanel 同在场时为屏底末段；牺牲梯等级不变（LOW_YIELD 族、先缩后隐）〕
  if (budget.tool > 0) segments.push({ id: 'tool', height: budget.tool, render: r.tool });
  return {
    layout: createFixedLayout(columns, segments),
    popupFrameRows: budget.popup,
    // 本帧夹高透出（夹态 = 实得高 < 内容行数 → 存实得高；否则 null——编排层据此回存 / 清）
    editorClampHeight: budget.editorClamped ? budget.editor : null,
  };
}

/**
 * owned 视图量高（冷读接线对端 b / d）：Inline 视图按全宽量高；Centered 视图按对话框宽
 * `centeredDialogWidth(columns)` 量高（BottomArea 落位即按该宽居中——量高与落位不同宽会漂）；
 * 视口帽注入与 `measureOverlayStack` 同律（栈低到高先注入剩余帽再量高；逐层硬截）。
 */
function measureOwnedViews(
  views: ReadonlyArray<{ readonly content: SurfaceView }>,
  columns: number,
  cap: number,
): number[] {
  const widths = views.map((view) =>
    (view.content.presentation?.() ?? 'inline') === 'centered' ? centeredDialogWidth(columns) : columns,
  );
  const unawareAbove: number[] = new Array(views.length).fill(0);
  let reserve = 0;
  for (let i = views.length - 1; i >= 0; i--) {
    unawareAbove[i] = reserve;
    const upper = views[i]!.content as Partial<SurfaceView>;
    if (typeof upper.setMaxHeight !== 'function') reserve += views[i]!.content.measure(widths[i]!);
  }
  const heights: number[] = [];
  let remaining = cap;
  for (let i = 0; i < views.length; i++) {
    const content = views[i]!.content;
    const aware = content as Partial<SurfaceView>;
    if (typeof aware.setMaxHeight === 'function') aware.setMaxHeight(Math.max(0, remaining - unawareAbove[i]!));
    const capped = Math.min(content.measure(widths[i]!), remaining);
    heights.push(capped);
    remaining = Math.max(0, remaining - capped);
  }
  return heights;
}

/**
 * owned 段序（B6——设计稿 §5.2 R-e owned 口径 + §2.5-1 + §5.3 + 冷读接线对端 a / c / d）：
 * 自上而下 = todo → 任务状态行 → 排队预览 → 补全弹层 → ask 提示行（R29 Codex 序：编辑器上方）
 * → **视图承载段（按栈序落在 composer 位：上层替换 composer、前序紧邻其上——不沿用 inline 的
 * 「常规组在编辑器上方、审批组在状态行之后」两处分离序）** → 编辑器（被 Inline 视图替换时出流）
 * → 状态行三行栈 → JobPanel → 工具进度面板（2026-12-10 用户令迁底栈带最底行——与 inline 腿同形，
 * 同在场为屏底末段；07 篇同日批注）。
 *
 * 预算 = `fixedBudgetRows(rows, maxTotalRows)`（R69 owned 帽同值——与 `editor.setMaxHeight` 同一
 * cap）；量高 / 截断算术与 inline 分支同式（编辑器出流时 editor / editorContent 供 0——不让幽灵
 * 编辑器高挤占视图帽与低段）。inline 分支（`m.owned` 缺席）原样不动——逐字节等价的构造保证。
 */
function layoutOwnedFixed(m: FixedLayoutMeasure): FixedLayoutResult {
  const owned = m.owned!;
  const { columns, rows } = m;
  const hasSettingsPanel = owned.views.some((view) => view.slot === 'settings-panel');
  const usingGroupedQueue = m.groupedQueueLines.length > 0;
  const editorFloor = owned.editorReplaced
    ? 0
    : Math.min(m.editorMeasure, Math.max(EDITOR_MIN_HEIGHT, m.editorContentRows));
  const queuePresent = usingGroupedQueue || (m.queueLegacyEnabled && m.queuePreviews.length > 0);
  const queueWantedRows = usingGroupedQueue
    ? m.groupedQueueLines.length
    : queuePresent
      ? Math.min(m.queuePreviews.length, QUEUE_PREVIEW_LIMIT) + (m.queuePreviews.length > QUEUE_PREVIEW_LIMIT ? 1 : 0)
      : 0;
  // 贴底设置面板在场时解除 ownedCap 二次夹紧，总高上限取 rows − 1（与 inline 同式——07 篇 L220 ①）；
  // 编辑器与运行期模态维持 owned.maxTotalRows 既有夹紧
  const budgetRows = hasSettingsPanel ? fixedBudgetRows(rows) : fixedBudgetRows(rows, owned.maxTotalRows);
  // 贴底设置面板外硬帽 = max(1, 预算行 − 状态行保底 1 行)（低段让位腿不入预扣，tool → todo → 状态行行 2
  // 先于设置面板收缩）；运行期模态沿用 R69 四勘 overlayCapRows
  const overlayCap = hasSettingsPanel
    ? settingsPanelCap(budgetRows)
    : overlayCapRows({
        budgetRows,
        statusWanted: m.statusWanted,
        askRows: m.askRows,
        editorContentRows: owned.editorReplaced ? 0 : m.editorContentRows,
      });
  const viewHeights = measureOwnedViews(owned.views, columns, overlayCap);
  const overlaySum = viewHeights.reduce((sum, h) => sum + h, 0);
  const taskHeaderRows = m.taskWanted > 0 ? 1 : 0;
  const taskHeaderKept = taskHeaderRows > 0 && overlaySum + m.askRows + editorFloor + 1 + m.statusWanted <= budgetRows;
  const taskBase = taskHeaderKept ? 1 : 0;
  const queueRows = queuePresent
    ? Math.max(
        0,
        Math.min(queueWantedRows, budgetRows - (overlaySum + m.askRows + editorFloor + taskBase + m.statusWanted)),
      )
    : 0;
  const jobRows =
    m.jobsWanted > 0
      ? Math.max(
          0,
          Math.min(
            m.jobsWanted,
            budgetRows - (overlaySum + m.askRows + editorFloor + taskBase + queueRows + m.statusWanted),
          ),
        )
      : 0;
  // 任务行详情行（R78 × B4 / B6 同律——最低优先让位腿在余量内取行，header 恒先保）
  const taskDetailRows = taskHeaderKept
    ? Math.max(
        0,
        Math.min(
          m.taskWanted - 1,
          budgetRows - (overlaySum + m.askRows + editorFloor + taskBase + queueRows + jobRows + m.statusWanted),
        ),
      )
    : 0;
  const taskRows = taskBase + taskDetailRows;
  const externalRows = taskRows + queueRows + jobRows;
  // PR-B 甲 F3 = 乙 F1：传给 allocateFixedBudget 的 maxTotalRows 须扣除三外挂腿高度（下界安全至少 1），
  // 守「梯总额 + 三外挂腿 ≤ owned.maxTotalRows」不变式（修前传未扣减的 owned.maxTotalRows 致总高越帽）
  const ownedBudgetCap =
    hasSettingsPanel || owned.maxTotalRows === undefined ? undefined : Math.max(1, owned.maxTotalRows - externalRows);
  const budget = allocateFixedBudget(
    {
      viewportRows: rows - externalRows,
      overlay: overlaySum,
      ask: m.askRows,
      popup: m.popup,
      editor: owned.editorReplaced ? 0 : m.editorMeasure,
      editorContent: owned.editorReplaced ? 0 : m.editorContentRows,
      // 回搜行透传（R69 二轮窄审 N6——07 篇 L211 九勘② / 十一勘）：owned 同取末位硬夹下界
      // `1 + 回搜行数`（修前不透传：owned 3 行屏 + 回搜 → 编辑器 1 行、内容视口 0 行）；编辑器被
      // Inline 视图替换时出流——供 0
      editorSearchRows: owned.editorReplaced ? 0 : m.editorSearchRows,
      todo: m.todo,
      tool: m.tool,
      statusWanted: m.statusWanted,
      // 夹高迟滞跨帧态透传（N6——帽式单源后两分支同口径）：上帧夹高作输入、本帧夹高回传
      //（`editorClampHeight`），迟滞律与保持值地板（十一勘：max(上帧夹高, 制度位地板)）由
      // `allocateFixedBudget` 本体统一供给——owned 分支不另写；稿整替清账在编排层 renderFixed 上游
      prevClampHeight: owned.editorReplaced ? undefined : m.prevClampHeight,
      shortcuts: m.renderSegments.shortcuts !== undefined ? m.shortcuts : undefined,
    },
    ownedBudgetCap,
  );
  const r = m.renderSegments;
  const segments: FixedSegment[] = [];
  if (budget.todo > 0) segments.push({ id: 'todo', height: budget.todo, render: r.todo });
  if (taskRows > 0) segments.push({ id: 'task', height: taskRows, render: r.task });
  if (queueRows > 0) {
    const groupedLines = m.groupedQueueLines;
    const legacyPreviews = m.queuePreviews;
    segments.push({
      id: 'queue',
      height: queueRows,
      render: (buffer, region) =>
        renderQueueSegment(
          buffer,
          region,
          columns,
          usingGroupedQueue,
          groupedLines,
          legacyPreviews,
          queueRows,
          queueWantedRows,
        ),
    });
  }
  if (budget.shortcuts > 0 && r.shortcuts !== undefined) {
    // `?` 速查覆盖层（R158——两模式同件：owned 占转录下部；只吃梯后余量）
    segments.push({ id: 'shortcuts', height: budget.shortcuts, render: r.shortcuts });
  }
  if (budget.popup > 0) segments.push({ id: 'popup', height: budget.popup, render: r.popup });
  if (m.askRows > 0) segments.push({ id: 'ask', height: m.askRows, render: r.ask }); // R29 Codex 序：编辑器上方；R148(a) 异会话 3 行
  for (let i = 0; i < owned.views.length; i++) {
    const view = owned.views[i]!;
    const height = viewHeights[i]!;
    if (height > 0) {
      const content = view.content;
      segments.push({ id: view.slot, height, render: (buffer, region) => content.render(buffer, region) });
    }
  }
  if (!owned.editorReplaced) {
    segments.push({ id: 'editor', height: budget.editor, render: r.editor, cursorOwner: true });
  }
  // 2026-12-10 用户令：工具进度面板迁底栈带最底行（owned 与 inline `layoutFixed` 同形——
  // 同在场时为屏底末段；07 篇 L278 同日批注）
  segments.push({ id: 'status', height: budget.status, render: r.status });
  if (jobRows > 0) segments.push({ id: 'jobs', height: jobRows, render: r.jobs });
  if (budget.tool > 0) segments.push({ id: 'tool', height: budget.tool, render: r.tool });
  // 夹高回传与 inline 分支同形（N6——修前恒 null：owned 长稿夹帽形下夹高账永不入账、迟滞不生效）：
  // 夹态 = 实得高 < 内容行数 → 存实得高为下帧输入；否则 null——编排层据此回存 / 清
  return {
    layout: createFixedLayout(columns, segments),
    popupFrameRows: budget.popup,
    editorClampHeight: budget.editorClamped ? budget.editor : null,
  };
}

/**
 * 摘要行 ANSI 序列化（已退役——07 §4.1 V-0 注①聚合律：非聚焦摘要行瀑布
 * 通道整体拆除，非聚焦呈现归 JobPanel 固定区与终态收口行）。
 */
