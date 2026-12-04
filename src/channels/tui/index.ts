/**
 * TUI 实装出口面（07 篇 §4.1 引擎节件 6（组件与呈现装配件）——UiBackend 实装的件外可见位）。
 *
 * 唯一件外消费方 = channels 公开面（index.ts 再出 TuiBackend 供批 12 host
 * 装配消费）；组件族（theme/editor/scroll/overlay/autocomplete/
 * markdown/status/panels）件内消费走 sibling 直连（TuiBackend 实装侧），不
 * 预聚合。件外（其他模块）只准走 channels 公开面三名（02 §4.3 契约面执法
 * ——tui/ 同 engine/ 一样是非公开面，api 快照不进本面）。本面随真实件外
 * 消费扩。
 */
export type { TuiBackendOptions } from './backend/tui-backend.js';
export { TuiBackend } from './backend/tui-backend.js';
// 触发档白名单（挖掘 37 轮 settings-notify-key——settings 第七键值域单源）：
// host settings-store 反向消费（ThemeSetting 同形先例）+ tui-entry 装配铸集
export type { NotifyTrigger } from './backend/tui-backend.js';
export { NOTIFY_TRIGGER_VALUES } from './backend/tui-backend.js';
// 通知时机条件值域（R73——settings notifyCondition 键值域单源：host settings-store
// 反向消费 + tui-entry 装配铸值，NOTIFY_TRIGGER_VALUES 同形先例）
export type { NotifyCondition } from './backend/tui-backend.js';
export { NOTIFY_CONDITION_VALUES } from './backend/tui-backend.js';
// 活动指示样式值域（R21——settings 第九键 activityIndicator 值域单源）：host
// settings-store 反向消费 + tui-entry 装配铸值（NOTIFY_TRIGGER_VALUES 同形先例）
export type { ActivityIndicatorStyle } from './status/task-status-line.js';
export { ACTIVITY_INDICATOR_VALUES } from './status/task-status-line.js';

// 启动动画件（07 §4.1 呈现面件 10 批D——tui-entry 装配位消费；host 经
// channels 公开面取件）
export type { BootAnimationOptions } from './boot/boot-animation.js';
export { BootAnimation } from './boot/boot-animation.js';
// 启动引导面板件（07 §4.1 呈现面件 11——onboarding 立题批 ob-2；tui-entry
// 装配位消费：boot 后现算模型凭证态，unconfigured 进 cooked 窗面板）
export type { OnboardingDecision, OnboardingPanelOptions } from './boot/onboarding-panel.js';
export { buildOnboardingLines, normalizeOnboardingKey, runOnboardingPanel } from './boot/onboarding-panel.js';
// 引导面帧动画段（39 池 P4 · M——boot-animation 件内帧表单源 + 80ms 节拍；
// onboarding-panel 同表消费，tui-entry 装配位铸动效门单值注入）
export type { BootFrameFamily, GuideFrameAnimationOptions } from './boot/boot-animation.js';
export { GuideFrameAnimation } from './boot/boot-animation.js';
// 主题面（批 10g——host tui-entry 消费：settings.theme → TuiBackendOptions.theme；
// /themes 批扩自定义文件面——tui-entry 装配下装与副屏条目两消费位）
export type { ColorEnv, PartialSemanticPalette, ThemeSetting } from './theme/index.js';
export { isValidCustomThemeName, listCustomThemeNames, loadCustomThemeColors } from './theme/index.js';
// 补全源族（批 12e host 装配消费——@ 文件段源与注入面类型；组件族余者仍件内；
// 全库索引器 @ 文件全库模糊腿批——host 测试注入与 SDK 公开面转发）
export { FileMentionSource } from './autocomplete/file-mentions.js';
export type { FileMentionSourceOptions } from './autocomplete/file-mentions.js';
export { RepoFileIndex, sharedRepoFileIndex } from './autocomplete/repo-file-index.js';
export type { RepoFileIndexOptions, RepoFileIndexSnapshot } from './autocomplete/repo-file-index.js';
export type { AutocompleteSources } from './autocomplete/autocomplete.js';
export type { AutocompleteItem, AutocompleteItemKind, AutocompleteSource } from './autocomplete/provider.js';
export { dollarQueryKind, isCommonEnvVar, isMentionNameChar } from './autocomplete/token.js';
export type { DollarQueryKind } from './autocomplete/token.js';
// 高度帽公式（R3 批 10j 引入；第六轮批 D2 起 host 装配注入已撤——backend 构造期/resize 现值单源，真源注 height-cap.ts；导出维持 SDK 公开面转发）
export { editorHeightCap } from './editor/height-cap.js';
// fuzzy 子序列过滤与跨度评分（R6 批 10j + R47 规范先行批 3a——命令源 / @ 源 / $ 源装配消费）
export { fileScore, fuzzyFilter, fuzzyMatchScore, toolScore } from './autocomplete/fuzzy.js';
export type { FuzzyScoreMatch, ToolScoreMatch } from './autocomplete/fuzzy.js';
// token 紧凑值形单源（V-4 注⑪② 真源 usage-viewer；R-10 退出收尾摘要
// host 消费位——「随真实件外消费扩」先例）
export { formatTokensCompact } from './panels/usage-viewer.js';
// 市场选装面板模型三类型（03 §9.6 mp-5——openMarketplace 签名面：host 侧
// 编舞 face（marketplace-tui-face）持模型/动作面构造注入；面板件本体仍件内
// 消费不出面——本面只出类型三名）
export type { MarketEntryRow, MarketPanelModel, MarketPanelActions } from './panels/market-picker.js';
// 链接呈现族进程级注入位（R105 ①——2026-12-03 07 篇 L274 3c 规范先行；host tui-entry
// 装配位消费：detectHyperlinkCarrier 终端分档探测纯函数〔判据与 detectNotifyCarrier
// 分表〕+ hyperlinkEnvOf 环境投影 + configureProcessLinkContext 一次定格；纯转发）
export { detectHyperlinkCarrier, hyperlinkEnvOf } from './backend/terminal-detection.js';
export type { HyperlinkEnv } from './backend/terminal-detection.js';
export { configureProcessLinkContext } from './markdown/link-display.js';
export type { LinkDisplay, LinkRenderContext } from './markdown/link-display.js';
// 转录模式消解与 Apple Terminal over SSH 探测（B10——tui-entry / dump-config 装配消费；
// 本面只出宿主实消费的符号——驱动子桶全量出处在 drivers/index.ts）
export type { TranscriptMode, TranscriptModeResolution } from './drivers/transcript-mode.js';
export {
  APPLE_TERMINAL_SSH_DEGRADE_NOTICE,
  TRANSCRIPT_MODE_ENV,
  classifyTranscriptModeEnv,
  probeAppleTerminalOverSsh,
  resolveTranscriptMode,
  resolveTranscriptModeDetail,
  shouldProbeAppleTerminalOverSsh,
  withReplayedInput,
} from './drivers/transcript-mode.js';
// `/tui` 落盘回执与脚注文案单源（B10——选择器件本体件内消费不出面；`/tui` 命令注册与编排层
// 开窗位归 B10 第二笔）
export { formatTuiModeSavedReceipt, TUI_MODE_FOOTER_NOTE } from './panels/tui-mode-picker.js';
