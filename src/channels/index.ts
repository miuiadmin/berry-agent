/**
 * channels 模块公开面（L4 宿主固定件——02 篇席 10；机制真源 07 篇 §4.1/§4.3、
 * 03 篇 §2.2 命令面、04 篇 §4/§9）。
 *
 * 批 10a 落通道核（多会话信封分流 + 投影拉取注入 + 命令面 + ui 原语分发 +
 * 提问队列——零 pi-tui import）。TUI 实装：呈现面九件（07 §4.1 定稿——件 9
 * 非聚焦会话摘要行含内）与交互/补全族已落批 10e/10f；件 8 /history 副屏回看
 * 器已落批 10f-4（tui/history/——件内消费非本面出口位）；host 装配接线（bin
 * 入口/启动会话策略）已落批 12。
 */
export type {
  SessionEnvelope,
  UiCapabilities,
  UiBackend,
  UiAskOptions,
  UiSelectChoice,
  UiQuestionOption,
  UiQuestion,
  UiQuestionAnswer,
  UiQuestionsResult,
  UiInputOptions,
  NotifyLevel,
  AskKind,
  ApprovalAskAnswer,
  ApprovalAskRequest,
  TodoItem,
  CommandArgs,
  CommandHandler,
  CommandSpec,
  CommandRegisterOptions,
  ChannelsOptions,
  UiClipboardResult,
  AskSettledNotice,
  CompactionSurfaceMarker,
} from './types.js';
// ask 收场总线词（值导出——挖掘 36 轮 [2]：host 订阅腿只走公开面 import）
export { ASK_SETTLED_EVENT } from './types.js';
export { CommandRegistry, parseCommandArgs, tokenize } from './commands.js';
export type { CommandArgSpec, CommandArgsParse, CommandArgsRejectKind, ParsedCommandArgs } from './commands.js';
export { AskQueue } from './ask-queue.js';
export type { AskHooks } from './ask-queue.js';
export { UiCore } from './ui-core.js';
export { SessionChannels } from './registry.js';
export { createChannels, foldErrorText } from './service.js';
export type { ChannelsService } from './service.js';
// TUI 后端实装（批 10e 落呈现纵切、批 10e-2/10f 扩交互与撤销面——host 装配
// 批 12 addBackend 消费；件内组件族〔engine/tui〕仍走各自聚合面，本面只进
// 后端装配物）
export type { TuiBackendOptions } from './tui/index.js';
export { TuiBackend } from './tui/index.js';
// 真终端适配器 + 补全源族（批 12e host 装配消费——engine/·tui/ 组件族非公开
// 面纪律的件外出口位：「本面随真实件外消费扩」先例；余组件仍件内消费）
export { ProcessTerminalIO } from './engine/index.js';
export type { TerminalIO } from './engine/index.js';
// 启动动画件（07 §4.1 呈现面件 10 批D——tui-entry 装配位消费；先行件2
// 供数面 hooks 的呈现侧落点）
export { BootAnimation } from './tui/index.js';
export type { BootAnimationOptions } from './tui/index.js';
// 引导面帧动画段（39 池 P4——tui 面转发；tui-entry 装配位消费：onboarding
// wait 行 80ms 帧动画，动效门单值注入与主屏同一把门）
export { GuideFrameAnimation } from './tui/index.js';
export type { BootFrameFamily, GuideFrameAnimationOptions } from './tui/index.js';
// token 紧凑值形单源转发（R-10 退出收尾摘要 tui-entry 消费——真源 tui
// usage-viewer，注释见导出位）
export { formatTokensCompact } from './tui/index.js';
// 启动引导面板件（07 §4.1 呈现面件 11——onboarding ob-2；tui-entry 装配位
// boot 后凭证态检测消费：runOnboardingPanel 主循环 + normalizeOnboardingKey
// 产线单键读归一单源）
export type { OnboardingDecision, OnboardingPanelOptions } from './tui/index.js';
export { buildOnboardingLines, normalizeOnboardingKey, runOnboardingPanel } from './tui/index.js';
// 配置向导提问器契约（onboarding ob-3 /setup 向导交互接口；2026-09-28 模型
// 渠道批 C-3 v2：desc 位 + multiselect 法 + 录入明文翻裁；2026-12-03 TUI 对标
// Codex 批 R193 逐级返回 / R194 录入屏 / R195 八法 form）：host 流程件
// （runSetupWizard）与 TUI 副屏实装（tui/panels/setup-wizard 相态机）
// 两消费面同一契约——接口居本面（host → channels 既有边零新边）
export type {
  WizardBack,
  WizardSelectItem,
  WizardSelectRequest,
  WizardMultiselectRequest,
  WizardTextRequest,
  WizardConfirmRequest,
  WizardFormField,
  WizardFormRequest,
  WizardOutroTone,
  WizardPrompter,
} from './wizard-prompter.js';
// 逐级返回哨兵（R193——值导出：host 流程件按层路由 BACK 与中止分立判别）
export { WIZARD_BACK } from './wizard-prompter.js';
export { FileMentionSource } from './tui/index.js';
export type {
  FileMentionSourceOptions,
  AutocompleteSources,
  AutocompleteItem,
  AutocompleteItemKind,
  AutocompleteSource,
  DollarQueryKind,
  FuzzyScoreMatch,
  ToolScoreMatch,
  RepoFileIndex,
  RepoFileIndexOptions,
  RepoFileIndexSnapshot,
} from './tui/index.js';
export {
  dollarQueryKind,
  fileScore,
  fuzzyMatchScore,
  isCommonEnvVar,
  isMentionNameChar,
  toolScore,
} from './tui/index.js';
// git 头部读取（V-3 注⑦②——footer ⎇ 段退役，/status 会话段行承接受位）：
// tui-entry 装配位 openStatusPanel 现算注入——「本面随真实件外消费扩」先例；
// gitHeadCompactLabel = 紧凑单值拼形（2026-10-04 支名@短哈希双实现单源化批
// ——tui-entry /status 表格列值散拷贝收敛走本源）
export { readGitHead, gitHeadCompactLabel } from './tui/status/footer.js';
export type { GitHeadInfo } from './tui/status/footer.js';
// 工作区路径 ~ 相对化呈现形（挖掘 44 轮件 C）：tui-entry /status 装配位
// openStatusPanel 现算注入——readGitHead「本面随真实件外消费扩」先例同律
export { homeRelativePath, permissionsValue } from './tui/panels/status-viewer.js';
// ⎇ 槽统计腿真身工厂（挖掘 39 轮件 II——host 装配注入；纯函数族测试直测不经此）
export { createDefaultGitQuery } from './tui/status/branch-stats.js';
// 原生剪贴板腿真身工厂（挖掘 40 轮件 A——host 装配注入；计划纯函数/桩面测试直测不经此）
export { createDefaultNativeClipboardSpawn } from './tui/backend/native-clipboard.js';
// 剪贴板图片读器真身工厂（TUI 剪贴板图片直贴批——host 装配注入；计划纯函数/
// 占位剥除/路径变体面测试直测不经此——backend 两 seam 消费）
export { createClipboardImageReader } from './tui/backend/clipboard-image.js';
export type { ClipboardImagePayload, ClipboardImageReader } from './tui/backend/clipboard-image.js';
// 高度帽公式（R3 批 10j 引入；第六轮批 D2 起 host 装配注入已撤——backend 构造期/resize 现值单源；本转发位留 SDK 公开面）
export { editorHeightCap } from './tui/index.js';
// 键位覆盖值形判（Wave 8 R152 ①——host/settings-store 读侧与 keys/registry 解析预检共用单源：
// 两处不得各写一份校验；DAG 查 3 只许 host 走本公开面——`./tui/status/footer.js` 直出先例同形）
export { keybindingValueProblem } from './tui/keys/registry.js';
// fuzzy 子序列过滤（R6 批 10j——host 命令名补全源消费）
export { fuzzyFilter } from './tui/index.js';
// 主题档类型（批 10g——host settings theme 键值面消费位；/themes 批扩自定义
// 文件面——settings 值域校验与 tui-entry 装配下装消费）
export type { ColorEnv, PartialSemanticPalette, ThemeSetting } from './tui/index.js';
export { isValidCustomThemeName, listCustomThemeNames, loadCustomThemeColors } from './tui/index.js';
// 桌面通知触发档（挖掘 37 轮 settings-notify-key——settings 第七键值域单源：
// host settings-store 读侧校验 + tui-entry 装配铸集两消费位）
export type { NotifyTrigger } from './tui/index.js';
export { NOTIFY_TRIGGER_VALUES } from './tui/index.js';
// 通知时机条件（R73——settings notifyCondition 键值域单源：读侧校验 + tui-entry 装配）
export type { NotifyCondition } from './tui/index.js';
export { NOTIFY_CONDITION_VALUES } from './tui/index.js';
// 活动指示样式（R21——settings 第九键 activityIndicator 值域单源：读侧校验 +
// tui-entry 装配两消费位）
export type { ActivityIndicatorStyle } from './tui/index.js';
export { ACTIVITY_INDICATOR_VALUES } from './tui/index.js';
// 市场选装面板模型三类型（03 §9.6 mp-5——openMarketplace 签名面：host 侧
// 编舞 face 构造模型/动作面注入；面板件本体件内消费不出本面）
export type { MarketEntryRow, MarketPanelModel, MarketPanelActions } from './tui/index.js';
// 插件工具渲染器注册表（2026-09-17 TUI 余量收官批③——07 §4.1 渲染钩子钉位）：
// host 受理面（plugin-context 装配注入 ctx.ui.registerRenderer）与 TUI 消费面
// （三态卡卡体 / 工具面板行 lookupToolRenderer）同册两钉
export type {
  RendererSegment,
  RendererLine,
  ToolRenderer,
  ToolRendererFace,
  ToolRenderCallInput,
  ToolRenderResultInput,
} from './renderers.js';
export { registerToolRenderer, lookupToolRenderer } from './renderers.js';
// SDK 线协议（批 13a 契约先行——03 §10.6 件身份条：协议核心代码位与 channels
// 通道核同体，SDK 通道后端 = UiBackend 第三后端；本面出协议词汇/信封 + NDJSON
// 编解码 + admit/游标纯逻辑四件。后端实装（事件外推/请求受理/出站队列）随批
// 13b；stdio 传输归宿主 serve、HTTP+SSE/MCP 归 core:sdk 件〔plugins/sdk/ 13e——④批量迁移 D 腿迁位〕）
export * from './sdk/index.js';
// 链接呈现族进程级注入位（R105 ①——2026-12-03 07 篇 L274 3c 规范先行；tui/ 面转发——
// host tui-entry 装配位消费：终端分档探测 + 一次定格；纯转发）
export { detectHyperlinkCarrier, hyperlinkEnvOf, configureProcessLinkContext } from './tui/index.js';
export type { HyperlinkEnv, LinkDisplay, LinkRenderContext } from './tui/index.js';
// 转录模式消解、Apple Terminal over SSH 探测与 `/tui` 落盘回执单源（屏幕模型 B10——
// host tui-entry / dump-config 经 channels 公开面消费，不跨模块深挖 tui/drivers；
// 本面随真实件外消费扩——只出宿主实消费的符号）
export {
  APPLE_TERMINAL_SSH_DEGRADE_NOTICE,
  TRANSCRIPT_MODE_ENV,
  classifyTranscriptModeEnv,
  formatTuiModeSavedReceipt,
  probeAppleTerminalOverSsh,
  resolveTranscriptMode,
  resolveTranscriptModeDetail,
  shouldProbeAppleTerminalOverSsh,
  withReplayedInput,
} from './tui/index.js';
export type { TranscriptMode, TranscriptModeResolution } from './tui/index.js';
