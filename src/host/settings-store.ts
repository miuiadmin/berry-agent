/**
 * host/settings-store — 数据目录用户配置文件 `<dataDir>/settings.json` 读写件
 * （04 §9 定形块⑥·M3 兜缝——2026-09-11 审批分档批 ap-3）。
 *
 * 定位：sandbox 缺省档**持久用户配置层**——§8 三级解析挂第四层的载体：
 * 工具参数 > 会话策略 > CLI 旗标（逐次） > **本文件（持久缺省）** > 代码常量。
 * 持久位不覆盖逐次显式位（装配根做 gaps 填充，run-entry 只传显式胜者）。
 *
 * 键面（六键）：`sandboxMode?` / `approvalPolicy?`——预设展开的持久
 * 缺省位（`approvalPolicy` 值域四值 ask／on-request／auto-approve／never——2026-12-07 闭集四值；2026-12-03 TUI
 * 对标 Codex 批 3b 规范先行 R190：既有键加法扩值（2026-12-07 缺省翻 on-request、闭集四值）；读侧值域外
 * 忽略点名走缺省、写侧合并承既有律——04 篇 L354 键面清单与校验律）；**非敏感件**（两旋钮无秘密，不入 SENSITIVE_READ_DATA_PATHS——
 * 模型可读面不设防，恰四件敏感清单测试锁不动；2026-09-14 五役 CL-1 集员
 * 扩容 + 数组名自 BASENAMES 勘正后注笔随勘）。
 *
 * 第三键 `theme?`（批 10g——07 §4.1 R2 / 04 §9 ⑥ 注记；/themes 批值域扩）：
 * TUI 主题档 dark/light/auto 三内置 + **自定义主题名**（数据目录 themes/
 * `<名>.json` 文件名——07 §4.1 R2 挂账解挂批；合法形单源 isValidCustom
 * ThemeName），TUI 主入口装配消费（缺席 = auto 由 tui-entry 定缺省——本件
 * 零行为耦合，只存取与值域校验）。
 *
 * 第四键 `keybindings?`（批 10k——07 §4.1 R5；Wave 8 R152 ① 值形放宽）：TUI 键位
 * 用户覆盖（动作 id → 键串或键串数组）。本面只做形校验（对象 + 条目值形经
 * channels 公开面 keybindingValueProblem 单源判），语义校验（未知动作/不可覆盖/
 * 畸形键串/冲突）归 Keymap fail-loud 呈报——见 HostSettings 头注。
 *
 * 第五键 `customProviders?`（2026-09-28 模型渠道批 C-1——04 §9 ⑥ 键面扩容
 * ）：自定义模型渠道定义件（id → {name?, protocol, baseUrl, models,
 * headers?, …；条目键闭集 16——批 C·① 2026-12-05 增上下文窗口声明两键
 * `contextWindow` 渠道级 / `contextWindowByModel` 按模型覆盖表、2026-12-10
 * 输出上限批增同形两键 `maxTokens` / `maxTokensByModel`、2026-12-13 内置模型
 * 知识表批增输入模态声明两键 `input` / `inputByModel`；条目形真源 =
 * llm 域 CustomProviderDef）。**非敏感件**（key 不入
 * 此表、走凭证表绑定行单源；headers 不得含鉴权材料——定性条款归规范面）；
 * 条目级坏形 = 丢该条点名不殃及全键（keybindings 先例同形——04 §9 定形块⑥ 键面条款定形）；
 * 覆盖表子键坏形（清单外键 / 坏值）= 降子键丢弃点名、条目保留（批 C·①——键域依赖
 * models 清单的嵌套记录，整条丢过重）；
 * id 保留字执法（撞 pi-ai 内置目录 id 拒注）在装配注册腿，本面零 pi-ai 知识。
 *
 * 第六键 `animations?`（2026-10-14 挖掘 35 轮 B2+B4——04 §9 ⑥ 键面扩容
 * 5→6）：TUI 动效总门（boolean、缺省 true）。本面只存取与形校验（非
 * boolean 忽略点名——keybindings 律同形）；禁用形语义与逐次覆盖位 env
 * `BERRY_AGENT_TUI_ANIMATIONS` 的分层真源 = 07 §4.1 呈现面动效门控批注，
 * 消费位 = tui-entry 装配（零行为耦合，与 theme 键同姿）。非敏感件。
 *
 * 第七键 `notifyTriggers?`（2026-10-14 挖掘 37 轮 settings-notify-key
 * ——04 §9 ⑥ 键面扩容 6→7）：TUI 桌面通知触发档白名单（字符串数组，值域
 * 单源 = channels NOTIFY_TRIGGER_VALUES——ThemeSetting 同形跨域单源）。
 * 缺席 = 五档全集（装配缺席注入律；R73——2026-12-03 TUI 对标 Codex 批 3c 起值域
 * 扩 `question-waiting`）；空数组 = 合法显式全静默（两形分立，本面零行为耦合
 * 只存取）。档位-事件映射与载波门两维分立真源 = 04 §9 ⑥ notifyTriggers 批注；
 * 消费位 = tui-entry 装配铸集注入。非敏感件。
 *
 * 通知时机条件 `notifyCondition?`（R73——04 篇 L354 键名清单与校验律）：
 * `'unfocused'`（缺省——仅终端失焦时发）/ `'always'`（聚焦也发），值域单源 =
 * channels NOTIFY_CONDITION_VALUES；值域外 warn 退缺省（activityIndicator 律
 * 同形）；消费位 = tui-entry 装配铸值注入 TuiBackendOptions.notifyCondition。非敏感件。
 *
 * 第九键 `activityIndicator?`（2026-12-02 TUI 对标 Codex 批 R21——04 §9 ⑥ 键面
 * 扩容 8→9）：任务状态行活动指示样式（值域单源 = channels ACTIVITY_
 * INDICATOR_VALUES——bullet 缺省 / braille 可选转轮）。本面只存取与值域校验
 * （值域外忽略点名——sandboxMode 律同形）；消费位 = tui-entry 装配铸值注入
 * TuiBackendOptions.activityIndicator。非敏感件。
 *
 * 第十键 `sessionPickerView?`（2026-12-03 TUI 对标 Codex 批 3a 规范先行 R174
 * ——04 篇 L354 键名清单与校验律）：`/sessions` 切换器视图密度持久位（值域单源 =
 * contracts UI_SESSION_PICKER_DENSITY_VALUES——normal 缺省 / dense 紧凑）。读侧值域
 * 外忽略点名走缺省（activityIndicator 律同形）；写盘失败不炸会话、由切换器内联
 * 错误行呈报（消费位 = tui-entry 装配经 UiSessionPickerInit 读写位注入）。非敏感件。
 *
 * 读写纪律（与 tool-policy-store 同族——「文件即用户资产」律）：
 * - 读侧缺席 = {}（零负担首启）；文件级坏 JSON = warn 降级 {}（配置层坏形
 *   取缺省 = 现状常量，非 fail-stop 面）；键级坏值 = 忽略该键 + warn 点名
 *   （好键照常生效）；未知键 = warn 不动文件（人可手编他键，机器不覆写）。
 * - 写侧**合并保留未知键**（预设写盘只动两键，用户手编的其他键原样存活）；
 *   原子替换（tmp + rename——防撕裂）；坏形期拒写（'rejected'——与
 *   appendToolPolicyEntry 同律，机器不在坏文件上覆写扩大破坏）。
 * - customProviders 专设**原始面读位** readRawCustomProviders（#2——2026-09-29
 *   笔「写侧合并基 = 原始文件」）：写侧合并基不得取读侧投影（丢坏形条目后
 *   整键覆写会静默清除手编坏形兄弟条目），原始面零校验零 warn 供原文。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  ACTIVITY_INDICATOR_VALUES,
  NOTIFY_CONDITION_VALUES,
  NOTIFY_TRIGGER_VALUES,
  isValidCustomThemeName,
  keybindingValueProblem,
  type ActivityIndicatorStyle,
  type NotifyCondition,
  type NotifyTrigger,
  type ThemeSetting,
} from '../channels/index.js';
import { UI_SESSION_PICKER_DENSITY_VALUES, type UiSessionPickerDensity } from '../contracts/index.js';
import { DEFAULT_DATA_DIR_BASENAME } from '../persist/index.js';
import {
  CUSTOM_PROVIDER_PROTOCOLS,
  customCompatProblem,
  customCompatInertKeys,
  customContextWindowByModelShapeProblem,
  customContextWindowProblem,
  customInputByModelShapeProblem,
  customInputProblem,
  customMaxTokensByModelShapeProblem,
  customMaxTokensProblem,
  customSamplingParamsByThinkingLevelProblem,
  customSamplingParamsProblem,
  customThinkingBudgetsProblem,
  normalizeCustomInput,
  parseModelSpec,
  pruneContextWindowByModel,
  pruneInputByModel,
  pruneMaxTokensByModel,
} from '../llm/index.js';
import type { CustomProviderDef, CustomProviderProtocol, ModelResolutionContext } from '../llm/index.js';
// 审批策略值域表（值导入——四值闭集的运行期词法面单源；读侧值域校验与
// 坏值点名文案同取此表：Wave 3b 泳道 1 冷读 S4——文案原为硬编码字面量，表扩
// 值即漂移）。host → safety 属 DAG 合法边，本件消费位均在 host 装配链上。
import { APPROVAL_POLICY_MODES, type ApprovalPolicyMode, type SandboxMode } from '../safety/index.js';

/** 配置文件名（数据目录单段——04 §9 ⑥「本批定名」） */
export const SETTINGS_BASENAME = 'settings.json';

/** 配置面形状（九键均可选——缺席走代码常量层） */
export interface HostSettings {
  readonly sandboxMode?: SandboxMode;
  readonly approvalPolicy?: ApprovalPolicyMode;
  /** TUI 主题档（批 10g——dark/light/auto；消费位 = tui-entry 装配） */
  readonly theme?: ThemeSetting;
  /**
   * 键位用户覆盖（R5 批 10k——动作 id → 键串；Wave 8 R152 ① 值形放宽 string |
   * string[]：数组 = 多键备选〔首键主提示〕、`[]` = 显式解绑）：值域校验两分——
   * 本面只做**形校验**（对象形 + 条目值形经 channels 公开面 `keybindingValueProblem`
   * 单源判——与 registry 解析预检同一函数、不双写；坏形丢条点名含配置路径——R160），
   * 语义校验（未知动作 / 不可覆盖 / 畸形键串 / 可打印保留 / 冲突）归 Keymap
   * resolveKeybindings fail-loud（tui-entry 装配位呈报拒载清单）。非敏感件（键位无秘密）。
   */
  readonly keybindings?: Readonly<Record<string, string | readonly string[]>>;
  /**
   * 自定义模型渠道定义件（2026-09-28 模型渠道批 C-1——id → 渠道定义）：
   * 非敏感（key 走凭证表绑定行单源）；本面只做条目形校验（坏条目丢该条
   * 点名、好条目照常生效），保留字/装配注册在 host 装配腿（本面零 pi-ai
   * 依赖——类型从 llm 公开面 import type）。
   */
  readonly customProviders?: Readonly<Record<string, CustomProviderDef>>;
  /**
   * TUI 动效总门（挖掘 35 轮 B2+B4——缺省 true；false = 禁用形，语义真源
   * 07 §4.1 呈现面动效门控批注）。本面只做形校验（boolean——坏值忽略点名），
   * env 逐次覆盖位分层在装配腿（tui-entry）。
   */
  readonly animations?: boolean;
  /**
   * 桌面通知触发档白名单（挖掘 37 轮 settings-notify-key——值域单源 =
   * channels NOTIFY_TRIGGER_VALUES 四档；元素坏形丢该元素点名、好元素
   * 生效——keybindings 条目律同形；过滤后空数组合法〔显式全静默〕）。
   * 本面只存取与形校验（零行为耦合——档位语义真源 04 §9 ⑥ 批注）。
   */
  readonly notifyTriggers?: readonly NotifyTrigger[];
  /**
   * 桌面通知时机条件（R73）：unfocused（缺省——仅失焦时发）/ always（聚焦也发）；
   * 值域单源 = channels NOTIFY_CONDITION_VALUES。本面只存取与值域校验（值域外
   * 忽略点名——缺省 unfocused 由装配位回退），零行为耦合。
   */
  readonly notifyCondition?: NotifyCondition;
  /**
   * 缺省模型持久位（2026-11-09 缺省模型持久化批——第八键，键面真源 = 04
   * §9 ⑥ 同批注）：形如 "provider/model-id" 的完整标识；解析三层序/写径
   * 两位/fail-loud 语义的真源在 04 §5 模型层同批注（本面只存取与语法形
   * 校验，零解析行为）。非敏感件（渠道 key 走凭证表单源）。
   */
  readonly defaultModel?: string;
  /**
   * 任务状态行活动指示样式（R21——2026-12-02 TUI 对标 Codex 批 07 篇 L271：
   * 第九键）：值域单源 = channels ACTIVITY_INDICATOR_VALUES（bullet 缺省活动
   * 指示形 / braille 保留的可选转轮——NotifyTrigger 同形跨域单源）。本面只
   * 存取与值域校验（值域外忽略点名），装配消费位 = tui-entry（铸值注入
   * TuiBackendOptions.activityIndicator）。非敏感件。
   */
  readonly activityIndicator?: ActivityIndicatorStyle;
  /**
   * 用户侧禁用技能根路径规范化形数组（R50——2026-12-03 规范先行批 3a，04 篇 L354
   * 键名清单）：非数组忽略点名、非非空字符串元素丢条点名（keybindings 律同形）；
   * 好元素经 path.resolve 规范化并去重。由宿主装配注入 skills registry 读面，插件零
   * settings 知识；与作者侧 disable-model-invocation 分立。非敏感件。
   */
  readonly skillsDisabled?: readonly string[];
  /**
   * `/sessions` 切换器视图密度（R174——第十键）：normal 两行卡片〔缺省〕/ dense
   * 紧凑单行；值域单源 = contracts UI_SESSION_PICKER_DENSITY_VALUES。本面只存取
   * 与值域校验（零行为耦合——呈现语义真源 07 篇 §4.1 L220）。非敏感件。
   */
  readonly sessionPickerView?: UiSessionPickerDensity;
  /**
   * 内建模型工具 `request_user_input` 可用开关（R141——缺省 `false`：关闭时插件
   * 在位但零工具，开启后注册模型工具 `request_user_input`）。非 boolean 忽略点名
   * 警告（同 `animations` 键律）。非敏感件。
   */
  readonly requestUserInput?: boolean;
  /**
   * TUI 全屏转录模式持久开关（屏幕模型 B10——04 篇 L354 键名清单与校验律；对偶
   * codex `tui.fullscreen_transcript`）：期 1 缺省 `false`（驻主屏终端原生滚动）、
   * `true` = 全屏转录视图（仍受终端限制闸与 `--no-alt-screen` / env 覆盖约束）。
   * 本面只存取与形校验（非 boolean 忽略点名警告——承 `animations` 键律）。非敏感件。
   */
  readonly fullscreenTranscript?: boolean;
  /**
   * 计划准入态入口策略（③B 批，04 §9 ⑥ / 03 §10.5 ⑨）：`'manual' | 'agent' | 'off'`，
   * 缺省 `'manual'`；v1 生效值只认 `'manual'` 与 `'off'`（读侧遇 `'agent'` 按 `'manual'`
   * 生效并落一次 warn——模型自进挂账）。非敏感件，`scope: 'kernel'`。
   */
  readonly planModeEntry?: PlanModeEntry;
  /**
   * 退出冻结计划快照的 token 上限声明（③B 批，04 §9 ⑥ / 03 §10.5 ⑤⑨）：正整数、
   * 缺省 `12_000`、下限 `2_000`；生效帽 = `min(planSnapshotMaxTokens, floor(0.20 × effectiveWindow))`。
   * 坏值忽略点名回缺省。非敏感件，`scope: 'kernel'`。
   */
  readonly planSnapshotMaxTokens?: number;
}

/** 计划准入态入口策略声明闭集（04 §9 ⑥ ③B 批） */
export type PlanModeEntry = 'manual' | 'agent' | 'off';

/** 计划准入态入口策略合法值（读侧校验单源） */
export const PLAN_MODE_ENTRY_VALUES: readonly PlanModeEntry[] = ['manual', 'agent', 'off'];

/** 计划准入态入口策略缺省值（v1 仅 manual / off 生效） */
export const DEFAULT_PLAN_MODE_ENTRY: 'manual' | 'off' = 'manual';

/** 计划快照 token 上限缺省值与硬下限（04 §9 ⑥ / 03 §10.5 ⑤） */
export const DEFAULT_PLAN_SNAPSHOT_MAX_TOKENS = 12_000;
export const MIN_PLAN_SNAPSHOT_MAX_TOKENS = 2_000;

/** 读侧选项 */
export interface ReadHostSettingsOptions {
  /** 警示面（坏形 warn 落点——缺省 stderr；装配层接 logger.warn） */
  readonly warn?: (message: string) => void;
}

/** 读侧产物（healthy=false = 文件级坏形——写侧拒写依据） */
export interface HostSettingsLoad {
  readonly settings: HostSettings;
  /** false = 文件级坏形（已降级 {}；手改修复前回写拒）；true = 缺席或好形 */
  readonly healthy: boolean;
}

const SANDBOX_MODES: readonly string[] = ['read-only', 'workspace-write', 'danger'];
/**
 * 审批策略键集表（四值：ask／on-request／auto-approve／never——2026-12-07 闭集四值）——**不在本面另立**：
 * 值域与读侧校验、坏值点名文案三处同取 safety APPROVAL_POLICY_MODES（其
 * Record 形编译期双向锁在 approval.ts——类型增值而表缺键即红、表多未知键亦
 * 红；session-tier-copy 文案表同律）。原「配置件不拖入 safety 运行期模块图」
 * 的本地表自此作废：本面两消费位（值域校验／点名文案）若各持一份字面量，
 * 表扩值即漂移（Wave 3b 泳道 1 冷读 S4）；SANDBOX_MODES 本地表同姿问题留待
 * 后批（本批只动 approvalPolicy 一处）。
 */
const THEME_SETTINGS: readonly string[] = ['dark', 'light', 'auto'];

/**
 * 自定义渠道 id 形（R-2——04 §9 ⑥ 批注⑤ slug 读侧校验判据；与向导录入步
 * 同形〔D4 冷读闸裁决：host 域共享常量单源，向导与 settings 读侧双消费〕：
 * 小写字母开头 + 小写字母/数字/连字符——模型 spec 前缀段安全形，含斜杠
 * id 会使全形 spec 解析错位〔修前红主证〕；内置目录 id 同形族）。
 * 长度帽 64（#33——2026-09-29 笔：slug 正则无上界会使超长 id 直存
 * settings/凭证行；尾段 {0,63} 即总长恰 64 封顶，读侧与向导共用单源自收紧）。
 */
export const CUSTOM_CHANNEL_ID_RE = /^[a-z][a-z0-9-]{0,63}$/;

/**
 * customProviders 条目键闭集（pi-8 批 8 键 → pi-4 批 10 键 → 批 C·① 12 键 →
 * 2026-12-10 输出上限批 14 键 → 2026-12-13 内置模型知识表批 16 键：
 * `contextWindow`/`contextWindowByModel` 上下文窗口声明两键 +
 * `maxTokens`/`maxTokensByModel` 输出上限声明两键 + `input`/`inputByModel`
 * 输入模态声明两键——04 §9 ⑥ 批注；真源 = llm 域 CustomProviderDef 字段面）：
 * 未知键坏形丢条点名（镜像校验彻底化——原「放行幸存」系静默死键 bug 形收口）。
 * 点名文案的计数取本集合 size（单源——表扩键文案随走）。
 */
const CUSTOM_PROVIDER_ENTRY_KEYS: ReadonlySet<string> = new Set([
  'name',
  'protocol',
  'baseUrl',
  'models',
  'headers',
  'compat',
  'samplingParams',
  'samplingParamsByThinkingLevel',
  'reasoning',
  'thinkingBudgets',
  'contextWindow',
  'contextWindowByModel',
  'maxTokens',
  'maxTokensByModel',
  'input',
  'inputByModel',
]);

/**
 * customProviders 单条目形校验（读侧丢条点名的判据单源）：返回坏形原因
 * （undefined = 好形）。字段集 = llm 域 CustomProviderDef 逐字段镜像校验
 * ——models 空数组放行（先建渠道后补模型的合法中间态），元素坏丢整条。
 * baseUrl 除非空外补 URL 形三判据（#30——2026-09-29 笔：可解析 + 协议
 * http(s) + 主机名非空；无协议形〔如 'gw.test/v1'〕读侧放行会让首请求才抛
 * Invalid URL——注册即坏，读侧诚实丢条点名）。
 */
function customProviderEntryProblem(raw: unknown, protocols: readonly string[]): string | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return '值须为对象';
  const def = raw as Record<string, unknown>;
  if (def.protocol === undefined || typeof def.protocol !== 'string' || !protocols.includes(def.protocol)) {
    return 'protocol 须为 anthropic-messages|openai-completions';
  }
  if (typeof def.baseUrl !== 'string' || def.baseUrl === '') return 'baseUrl 须为非空字符串';
  // #30：URL 形三判据——解析失败（无协议相对形）即坏；可解析但协议越域
  // （ftp: 等）或主机名空（'http:///path' 折叠形）同坏（warn 文案统一点名）
  let parsedBaseUrl: URL;
  try {
    parsedBaseUrl = new URL(def.baseUrl);
  } catch {
    return 'baseUrl 须为 http(s) 完整 URL（含协议与主机名）';
  }
  if ((parsedBaseUrl.protocol !== 'http:' && parsedBaseUrl.protocol !== 'https:') || parsedBaseUrl.hostname === '') {
    return 'baseUrl 须为 http(s) 完整 URL（含协议与主机名）';
  }
  if (def.models === undefined || !Array.isArray(def.models) || def.models.some((m) => typeof m !== 'string')) {
    return 'models 须为字符串数组';
  }
  // #32：元素级校验（2026-09-29 笔——全形 spec 分割律）：空串元素使全形
  // spec 尾斜杠非法（'gw/'——ctrl+p 循环/首模型探针路径 fail-loud）；含斜杠
  // 元素使 '渠道/模型' 解析错位（模型 id 裸形不含斜杠）——任一即整条坏形
  if (def.models.some((m) => m === '' || m.includes('/'))) {
    return 'models 元素须为非空字符串且不含斜杠';
  }
  if (def.name !== undefined && typeof def.name !== 'string') return 'name 须为字符串';
  if (
    def.headers !== undefined &&
    (typeof def.headers !== 'object' ||
      def.headers === null ||
      Array.isArray(def.headers) ||
      Object.values(def.headers).some((v) => typeof v !== 'string'))
  ) {
    return 'headers 须为 string→string 对象';
  }
  // —— pi-8 批闭集执法（04 §9 ⑥ pi-8 批注「条目级闭集执法」：镜像校验彻底化
  // ——未知键从「放行幸存」改坏形丢条点名；三键判据单源在 llm 域三函数，
  // pi-ai 知识不出 llm 域；破坏性收紧有意为之——boot warn 指路手编修复） ——
  // 未知键闭集：手编额外键原「读侧过校验+工厂不消费 = 纯静默死键」，pi-8 批收口
  // （计数取闭集 size——批 C·① 扩键与 2026-12-10 输出上限两键随表走）
  for (const key of Object.keys(def)) {
    if (!CUSTOM_PROVIDER_ENTRY_KEYS.has(key)) {
      return `未知键「${key}」（customProviders 条目仅认 ${CUSTOM_PROVIDER_ENTRY_KEYS.size} 个键）——丢该条`;
    }
  }
  // —— pi-4 批两键（04 §9 ⑥ pi-4 批注）：reasoning 布尔走原生类型面；thinkingBudgets
  // 判据单源 = llm 域 customThinkingBudgetsProblem（四键闭集+正整数）——
  if (def.reasoning !== undefined && typeof def.reasoning !== 'boolean') {
    return 'reasoning 须为 boolean';
  }
  if (def.thinkingBudgets !== undefined) {
    const problem = customThinkingBudgetsProblem(def.thinkingBudgets);
    if (problem !== undefined) return problem;
  }
  // —— 批 C·① 上下文窗口声明两键（04 §9 ⑥ 2026-12-05 批注）——
  // 渠道级 contextWindow：值域坏 = 条目级坏形丢条点名（判据单源 = llm 域
  // customContextWindowProblem：正整数且不小于 8,192）
  if (def.contextWindow !== undefined) {
    const problem = customContextWindowProblem(def.contextWindow);
    if (problem !== undefined) return problem;
  }
  // 覆盖表 contextWindowByModel：整体形坏（非对象 / 数组）= 条目级坏形；逐键的
  // 清单外键 / 坏值走「降子键」律（不在此处——见 readHostSettings 条目循环内的
  // 修剪段：条目保留 + 子键丢弃点名）
  if (def.contextWindowByModel !== undefined) {
    const problem = customContextWindowByModelShapeProblem(def.contextWindowByModel);
    if (problem !== undefined) return problem;
  }
  // —— 2026-12-10 输出上限声明两键（04 §9 ⑥ 同日批注；与上下文窗口两键同形）——
  // 渠道级 maxTokens：值域坏 = 条目级坏形丢条点名（判据单源 = llm 域
  // customMaxTokensProblem：正整数且不小于 1,024）
  if (def.maxTokens !== undefined) {
    const problem = customMaxTokensProblem(def.maxTokens);
    if (problem !== undefined) return problem;
  }
  // 覆盖表 maxTokensByModel：整体形坏（非对象 / 数组）= 条目级坏形；逐键的
  // 清单外键 / 坏值走「降子键」律（见 readHostSettings 条目循环内的修剪段）
  if (def.maxTokensByModel !== undefined) {
    const problem = customMaxTokensByModelShapeProblem(def.maxTokensByModel);
    if (problem !== undefined) return problem;
  }
  // —— 2026-12-13 内置模型知识表批输入模态声明两键（04 §9 ⑥ 同日批注；与窗口 / 输出
  // 上限两族同形）—— 渠道级 input：值域坏（非数组 / 空数组 / 元素越闭集 / 缺 text /
  // 重复元素）= 条目级坏形丢条点名（判据单源 = llm 域 customInputProblem）
  if (def.input !== undefined) {
    const problem = customInputProblem(def.input);
    if (problem !== undefined) return problem;
  }
  // 覆盖表 inputByModel：整体形坏（非对象 / 数组）= 条目级坏形；逐键的清单外键 /
  // 坏值 / `__proto__` 键走「降子键」律（见 readHostSettings 条目循环内的修剪段）
  if (def.inputByModel !== undefined) {
    const problem = customInputByModelShapeProblem(def.inputByModel);
    if (problem !== undefined) return problem;
  }
  if (def.compat !== undefined) {
    // protocol 运行时已由上方 protocols.includes 校验背书——as 收口仅类型面
    const problem = customCompatProblem(def.protocol as CustomProviderProtocol, def.compat);
    if (problem !== undefined) return problem;
  }
  if (def.samplingParams !== undefined || def.samplingParamsByThinkingLevel !== undefined) {
    // anthropic 腿上游忽略采样参（pi-ai 明言 Only applied by OpenAI-compatible
    // adapters）——声明零效果，诚实律拒（防用户误解「已生效」）
    if (def.protocol === 'anthropic-messages') {
      if (def.samplingParams !== undefined) {
        return 'samplingParams 不被 anthropic-messages 协议支持（上游忽略——设置无效）';
      }
      return 'samplingParamsByThinkingLevel 不被 anthropic-messages 协议支持（上游忽略——设置无效）';
    }
    if (def.samplingParams !== undefined) {
      const problem = customSamplingParamsProblem(def.samplingParams);
      if (problem !== undefined) return problem;
    }
    if (def.samplingParamsByThinkingLevel !== undefined) {
      const problem = customSamplingParamsByThinkingLevelProblem(def.samplingParamsByThinkingLevel);
      if (problem !== undefined) return problem;
    }
  }
  return undefined;
}

/**
 * 覆盖表降子键（批 C·①——04 §9 ⑥ 2026-12-05 主控补充注 ②(b)）：contextWindowByModel
 * 的键域依赖同条目的 models 清单（条目形里第一个键域依赖另一可编辑字段的嵌套
 * 记录）——清单外键 / 坏值子键**丢弃点名、条目保留**（整条丢渠道过重；渠道级
 * contextWindow 坏值仍走条目级律，两者严重度分立是明写取舍）。判据单源 = llm 域
 * pruneContextWindowByModel（调用前提：条目已过 customProviderEntryProblem，即
 * 覆盖表整体形已是对象）。
 *
 * 产物 = **净化后副本**（原 raw 不动——读路径不改写文件；写侧兄弟条目的合并基另取
 * 原始面 readRawCustomProviders）。**被编辑条目例外**（批 C 码面冷读首轮清偿：乙 N3 /
 * 甲 S6——如实述）：向导编辑保存以本读侧投影为 `existing`（tui-entry 的
 * `settingsNow` 重读），被编辑条目的清单外键 / 坏值子键随保存按透传律修剪后写回
 * 文件（规范令的「保存修剪」——04 §9 ⑥ 主控补充注 ②(c) 保洁；boot 读侧已逐键
 * 点名），兄弟条目走原始面保留。全表被修剪 → 键不落（显式空表 `{}` 无子键可丢 =
 * 无操作，键原样保留——两形对消费方等价）。
 */
function applyContextWindowByModelPrune(def: CustomProviderDef): {
  readonly def: CustomProviderDef;
  readonly dropped: ReturnType<typeof pruneContextWindowByModel>['dropped'];
} {
  if (def.contextWindowByModel === undefined) return { def, dropped: [] };
  const pruned = pruneContextWindowByModel(def.contextWindowByModel, def.models);
  if (pruned.dropped.length === 0) return { def, dropped: [] };
  const { contextWindowByModel: _droppedTable, ...rest } = def;
  const kept = Object.keys(pruned.kept).length > 0 ? { ...rest, contextWindowByModel: pruned.kept } : rest;
  return { def: kept, dropped: pruned.dropped };
}

/**
 * 覆盖表降子键（2026-12-10——04 §9 ⑥ 同日批注）：maxTokensByModel 与
 * contextWindowByModel 同律（键域依赖同条目 models 清单）——清单外键 / 坏值
 * 子键**丢弃点名、条目保留**；渠道级 maxTokens 坏值仍走条目级律。判据单源 =
 * llm 域 pruneMaxTokensByModel（调用前提：条目已过 customProviderEntryProblem，
 * 即覆盖表整体形已是对象）。产物 = 净化后副本（显式空表 `{}` 无子键可丢 =
 * 无操作、键原样保留；全部子键被修剪 → 键不落——两形对消费方等价）。
 */
function applyMaxTokensByModelPrune(def: CustomProviderDef): {
  readonly def: CustomProviderDef;
  readonly dropped: ReturnType<typeof pruneMaxTokensByModel>['dropped'];
} {
  if (def.maxTokensByModel === undefined) return { def, dropped: [] };
  const pruned = pruneMaxTokensByModel(def.maxTokensByModel, def.models);
  if (pruned.dropped.length === 0) return { def, dropped: [] };
  const { maxTokensByModel: _droppedTable, ...rest } = def;
  const kept = Object.keys(pruned.kept).length > 0 ? { ...rest, maxTokensByModel: pruned.kept } : rest;
  return { def: kept, dropped: pruned.dropped };
}

/**
 * 输入模态覆盖表降子键与顺序归一（2026-12-13 内置模型知识表批——04 §9 ⑥ 同日批注）：
 * inputByModel 的键域依赖同条目 models 清单——清单外键 / 坏值 / `__proto__` 子键
 * **丢弃点名、条目保留**；渠道级 input 坏值仍走条目级律。判据单源 = llm 域
 * pruneInputByModel（纯函数只回 `{ kept, dropped }`，键保留或移除由本包裹件承载）。
 *
 * 与窗口 / 输出上限两张覆盖表的一处有意差异：本表保留子键须**一律产出规范序副本**
 * （`['image', 'text']` → `['text', 'image']`），即便 `dropped.length === 0` 也不得短路
 * 返回未归一原对象——故零丢弃时同样以 `pruned.kept` 重挂该键；显式空表 `{}` 维持
 * 「无操作」键存留语义（空表 kept 亦为 `{}`，重挂后对消费方等价）。全部子键被修剪或
 * 丢弃时投影移除该键。
 */
function applyInputByModelPrune(def: CustomProviderDef): {
  readonly def: CustomProviderDef;
  readonly dropped: ReturnType<typeof pruneInputByModel>['dropped'];
} {
  // 渠道级 input 一律产出规范序副本（['image', 'text'] → ['text', 'image']），
  // 无论 inputByModel 缺席、显式空表 {} 或零丢弃均不得跳过顺序归一
  const baseDef: CustomProviderDef = def.input !== undefined ? { ...def, input: normalizeCustomInput(def.input) } : def;
  if (baseDef.inputByModel === undefined) return { def: baseDef, dropped: [] };
  const pruned = pruneInputByModel(baseDef.inputByModel, baseDef.models);
  // 显式空表 {} 维持「无操作」键存留语义（新空对象副本）
  if (Object.keys(pruned.kept).length === 0 && pruned.dropped.length === 0) {
    return { def: { ...baseDef, inputByModel: {} }, dropped: [] };
  }
  const { inputByModel: _droppedTable, ...rest } = baseDef;
  const kept: CustomProviderDef = Object.keys(pruned.kept).length > 0 ? { ...rest, inputByModel: pruned.kept } : rest;
  return { def: kept, dropped: pruned.dropped };
}

/**
 * 装配期读用户配置（缺席 {} 零负担；坏 JSON 降级 {} + unhealthy；键级坏值
 * 忽略点名、未知键 warn 不动文件）。
 */
export function readHostSettings(dataDir: string, options: ReadHostSettingsOptions = {}): HostSettingsLoad {
  const warn = options.warn ?? ((message) => process.stderr.write(`${message}\n`));
  const path = join(dataDir, SETTINGS_BASENAME);
  if (!existsSync(path)) return { settings: {}, healthy: true };
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (err) {
    warn(`配置读取失败（${path}）：${err instanceof Error ? err.message : String(err)}——视同缺席`);
    return { settings: {}, healthy: false };
  }
  let doc: unknown;
  try {
    doc = JSON.parse(raw);
  } catch (err) {
    warn(
      `配置坏形（${path}，JSON 解析失败：${err instanceof Error ? err.message : String(err)}）——视同缺席；手改修复前回写拒（防机器覆写扩大破坏）`,
    );
    return { settings: {}, healthy: false };
  }
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) {
    warn(`配置坏形（${path}，顶层须为对象）——视同缺席；手改修复前回写拒`);
    return { settings: {}, healthy: false };
  }
  // 键级校验：九键值域/形校验外忽略点名；未知键 warn 保留不动（读侧不区分
  // 「保留在内存」与否——本面只产九键，未知键经写侧合并律存活）
  const record = doc as Record<string, unknown>;
  const {
    sandboxMode,
    approvalPolicy,
    theme,
    keybindings,
    customProviders,
    animations,
    notifyTriggers,
    notifyCondition,
    defaultModel,
    activityIndicator,
    skillsDisabled,
    sessionPickerView,
    requestUserInput,
    fullscreenTranscript,
    planModeEntry,
    planSnapshotMaxTokens,
    ...rest
  } = record;
  const unknownKeys = Object.keys(rest);
  if (unknownKeys.length > 0) {
    warn(`配置含未知键 ${unknownKeys.join('、')}（${path}）——本面不消费、保留不动`);
  }
  const settings: {
    sandboxMode?: SandboxMode;
    approvalPolicy?: ApprovalPolicyMode;
    theme?: ThemeSetting;
    keybindings?: Readonly<Record<string, string | readonly string[]>>;
    customProviders?: Readonly<Record<string, CustomProviderDef>>;
    animations?: boolean;
    notifyTriggers?: readonly NotifyTrigger[];
    notifyCondition?: NotifyCondition;
    defaultModel?: string;
    activityIndicator?: ActivityIndicatorStyle;
    skillsDisabled?: readonly string[];
    sessionPickerView?: UiSessionPickerDensity;
    requestUserInput?: boolean;
    fullscreenTranscript?: boolean;
    planModeEntry?: PlanModeEntry;
    planSnapshotMaxTokens?: number;
  } = {};
  if (sandboxMode !== undefined) {
    if (typeof sandboxMode === 'string' && SANDBOX_MODES.includes(sandboxMode)) {
      settings.sandboxMode = sandboxMode as SandboxMode;
    } else {
      warn(`配置键 sandboxMode 值域外（read-only|workspace-write|danger）——忽略该键`);
    }
  }
  if (approvalPolicy !== undefined) {
    // 值域四值（R190 三值 + 2026-12-07 auto-approve）：读侧值域外忽略点名走缺省（缺省 on-request 由装配根单源常量
    // 承载）。值域校验与点名文案同取 safety APPROVAL_POLICY_MODES——表驱动，
    // 下次扩值文案随表走（冷读 S4：原文案为硬编码字面量）
    if (typeof approvalPolicy === 'string' && APPROVAL_POLICY_MODES.includes(approvalPolicy as ApprovalPolicyMode)) {
      settings.approvalPolicy = approvalPolicy as ApprovalPolicyMode;
    } else {
      warn(`配置键 approvalPolicy 值域外（${APPROVAL_POLICY_MODES.join('|')}）——忽略该键`);
    }
  }
  if (theme !== undefined) {
    // 值域 = 三内置 + 自定义主题名（/themes 批——07 §4.1 R2 挂账解挂批：文件名
    // 即主题名，合法形单源 isValidCustomThemeName；内置三值为保留词同合法）
    if (typeof theme === 'string' && (THEME_SETTINGS.includes(theme) || isValidCustomThemeName(theme))) {
      settings.theme = theme;
    } else {
      warn(`配置键 theme 值域外（dark|light|auto|<自定义主题名>）——忽略该键`);
    }
  }
  // keybindings 形校验（本面只做形——语义归 Keymap fail-loud）：非对象忽略整键；
  // 条目值形放宽 string | string[]（Wave 8 R152 ①——数组 = 多键备选、[] = 显式解绑），
  // 坏值形丢该条点名；坏值 warn 一律携配置路径（R160 三段式的「配置路径」段——
  // 事实句在此、下一步指路在装配位 keybindingRejectionNote）。值形判单源 =
  // channels 公开面 keybindingValueProblem（与 registry 解析预检同一函数——不双写）
  if (keybindings !== undefined) {
    if (typeof keybindings === 'object' && keybindings !== null && !Array.isArray(keybindings)) {
      const pairs: Array<[string, string | readonly string[]]> = [];
      for (const [action, keys] of Object.entries(keybindings)) {
        const problem = keybindingValueProblem(keys);
        if (problem === undefined) {
          pairs.push([action, keys as string | readonly string[]]);
        } else {
          warn(`配置键 keybindings.${action} 值非字符串或键串数组（${problem}）——丢该条（${path}）`);
        }
      }
      // 经 Object.fromEntries 建自有键（收官复审扫尾批冷读第 4 轮清偿）：保留自有键 '__proto__' 交给 Keymap 统一 fail-loud
      settings.keybindings = Object.fromEntries(pairs);
    } else {
      warn(`配置键 keybindings 须为对象（动作 id → 键串或键串数组）——忽略该键（${path}）`);
    }
  }
  // customProviders 条目级校验（keybindings 先例同形——丢条点名不殃及全键）：
  // 渠道定义不完整即不可注册，诚实丢整条（models 元素坏同丢——半渠道无意义）；
  // R-2 键 slug 形校验前置（04 §9 ⑥ 批注⑤——坏形键同丢条点名：含斜杠 id
  // 会使全形 spec 解析错位，大写/数字开头/下划线同拒）
  if (customProviders !== undefined) {
    if (typeof customProviders === 'object' && customProviders !== null && !Array.isArray(customProviders)) {
      const defs: Record<string, CustomProviderDef> = {};
      for (const [id, raw] of Object.entries(customProviders)) {
        if (!CUSTOM_CHANNEL_ID_RE.test(id)) {
          warn(`配置键 customProviders.${id} 渠道 id 坏形（slug 形 ^[a-z][a-z0-9-]{0,63}$，长度 ≤64）——丢该条`);
          continue;
        }
        const reason = customProviderEntryProblem(raw, CUSTOM_PROVIDER_PROTOCOLS);
        if (reason === undefined) {
          // 批 C·① 覆盖表降子键：清单外键 / 坏值子键丢弃点名、条目保留——入投影
          // 的是净化后副本（工厂 / 向导重入读到的即此面）；原 raw 不动
          const pruned = applyContextWindowByModelPrune(raw as CustomProviderDef);
          // 输出上限覆盖表同律（2026-12-10——maxTokensByModel 与 contextWindowByModel
          // 同门：清单外键 / 坏值子键丢弃点名、条目保留）
          const maxPruned = applyMaxTokensByModelPrune(pruned.def);
          // 输入模态覆盖表同律（2026-12-13 内置模型知识表批——inputByModel 清单外键 /
          // 坏值子键丢弃点名、条目保留；保留子键与渠道级 input 一并归一为规范序）
          const inputPruned = applyInputByModelPrune(maxPruned.def);
          defs[id] = inputPruned.def;
          // 在册不生效键告知面（04 §9 ⑥ 2026-12-01 随扩注）：请求级 sessionId 依赖
          // 的 compat 键在本宿主声明不生效（流路不传 sessionId）——受理照旧、键保留
          // 不动，warn 点名（诚实律的告知面而非拒收面；判据单源 = llm 域
          // customCompatInertKeys，本面不自查键名）。只走显式接警示面的读路径
          // （装配层 boot / 向导）——写侧重校验经 writeHostSettings 复用本函数且走
          // 缺省 stderr 汇，逐次模型切换/预设写入都重读一遍，点名在那里只是刷屏
          // （覆盖表降子键点名同门——判据已生效于投影，点名只走显式警示面）
          if (options.warn !== undefined) {
            for (const dropped of pruned.dropped) {
              warn(
                `配置键 customProviders.${id} 的 contextWindowByModel「${dropped.model}」${dropped.problem}——已忽略该键`,
              );
            }
            for (const dropped of maxPruned.dropped) {
              warn(
                `配置键 customProviders.${id} 的 maxTokensByModel「${dropped.model}」${dropped.problem}——已忽略该键`,
              );
            }
            for (const dropped of inputPruned.dropped) {
              warn(`配置键 customProviders.${id} 的 inputByModel「${dropped.model}」${dropped.problem}——已忽略该键`);
            }
            const inert = customCompatInertKeys(raw as CustomProviderDef);
            if (inert.length > 0) {
              warn(
                `配置键 customProviders.${id} 的 compat 键 ${inert.join('、')} 在当前宿主不生效（效果取决于请求级 sessionId，本宿主流路不传）——键保留不动`,
              );
            }
          }
        } else {
          warn(`配置键 customProviders.${id} 坏形（${reason}）——丢该条`);
        }
      }
      settings.customProviders = defs;
    } else {
      warn('配置键 customProviders 须为对象（渠道 id → 渠道定义）——忽略该键');
    }
  }
  // animations 形校验（挖掘 35 轮 B2+B4——boolean 单形，坏值忽略点名）
  if (animations !== undefined) {
    if (typeof animations === 'boolean') {
      settings.animations = animations;
    } else {
      warn('配置键 animations 须为 boolean（true|false）——忽略该键');
    }
  }
  // notifyTriggers 形校验（挖掘 37 轮 settings-notify-key）：值域单源 =
  // NOTIFY_TRIGGER_VALUES 四档（跨域单源——本面零副本判断）；元素坏形丢该
  // 元素点名（keybindings 条目律同形——好元素照常生效）；过滤后空数组合法
  // 存 []（显式全静默形——与缺席〔= 全集〕两形分立，不得折叠为 undefined）
  if (notifyTriggers !== undefined) {
    if (Array.isArray(notifyTriggers)) {
      const triggers: NotifyTrigger[] = [];
      for (const raw of notifyTriggers) {
        if (typeof raw === 'string' && (NOTIFY_TRIGGER_VALUES as readonly string[]).includes(raw)) {
          triggers.push(raw as NotifyTrigger);
        } else {
          warn(`配置键 notifyTriggers 元素 ${String(raw)} 值域外（${NOTIFY_TRIGGER_VALUES.join('|')}）——丢该元素`);
        }
      }
      settings.notifyTriggers = triggers;
    } else {
      warn('配置键 notifyTriggers 须为字符串数组——忽略该键');
    }
  }
  // notifyCondition 值域校验（R73——04 篇 L354 键名清单与校验律）：值域单源 =
  // NOTIFY_CONDITION_VALUES；值域外 / 非字符串 warn 退缺省（activityIndicator 律同形）
  if (notifyCondition !== undefined) {
    if (
      typeof notifyCondition === 'string' &&
      (NOTIFY_CONDITION_VALUES as readonly string[]).includes(notifyCondition)
    ) {
      settings.notifyCondition = notifyCondition as NotifyCondition;
    } else {
      warn(`配置键 notifyCondition 值域外（${NOTIFY_CONDITION_VALUES.join('|')}）——忽略该键`);
    }
  }
  // defaultModel 语法形校验（2026-11-09 持久化批——keybindings 律同形：坏值
  // 忽略点名不殃及其余键）：判据与 llm 域 parseModelSpec 同源（首斜杠分割
  // 两段非空）——只查形不查目录（provider 是否注册/就绪归解析位 fail-loud，
  // 04 §5 同批注「不静默回落」律）
  if (defaultModel !== undefined) {
    if (typeof defaultModel === 'string') {
      try {
        parseModelSpec(defaultModel);
        settings.defaultModel = defaultModel;
      } catch {
        warn(`配置键 defaultModel 形如 provider/model（首斜杠分割两段非空）——已忽略该键`);
      }
    } else {
      warn('配置键 defaultModel 须为字符串（provider/model 形）——已忽略该键');
    }
  }
  // activityIndicator 值域校验（R21——settings 第九键）：值域单源 = channels
  // ACTIVITY_INDICATOR_VALUES（跨域单源——本面零副本判断）；值域外/非字符串
  // 忽略点名不殃及其余键（sandboxMode 律同形）
  if (activityIndicator !== undefined) {
    if (
      typeof activityIndicator === 'string' &&
      (ACTIVITY_INDICATOR_VALUES as readonly string[]).includes(activityIndicator)
    ) {
      settings.activityIndicator = activityIndicator as ActivityIndicatorStyle;
    } else {
      warn(`配置键 activityIndicator 值域外（${ACTIVITY_INDICATOR_VALUES.join('|')}）——忽略该键`);
    }
  }
  // skillsDisabled 校验（R50——04 篇 L354 键名清单）：字符串数组，非数组忽略整键，
  // 坏元素（非字符串或空串）丢条点名同 keybindings 律；好元素规范化去重保序
  if (skillsDisabled !== undefined) {
    if (Array.isArray(skillsDisabled)) {
      const normalized: string[] = [];
      const seen = new Set<string>();
      for (const raw of skillsDisabled) {
        if (typeof raw === 'string' && raw.trim() !== '') {
          const canonical = resolve(raw.trim());
          if (!seen.has(canonical)) {
            seen.add(canonical);
            normalized.push(canonical);
          }
        } else {
          warn(`配置键 skillsDisabled 元素 ${String(raw)} 须为非空路径字符串——丢该元素`);
        }
      }
      settings.skillsDisabled = normalized;
    } else {
      warn('配置键 skillsDisabled 须为字符串数组——忽略该键');
    }
  }
  // sessionPickerView 值域校验（R174 第十键——04 篇 L354 校验律：非 'normal' / 'dense'
  // 忽略点名走缺省；值域单源 = contracts UI_SESSION_PICKER_DENSITY_VALUES）
  if (sessionPickerView !== undefined) {
    if (
      typeof sessionPickerView === 'string' &&
      (UI_SESSION_PICKER_DENSITY_VALUES as readonly string[]).includes(sessionPickerView)
    ) {
      settings.sessionPickerView = sessionPickerView as UiSessionPickerDensity;
    } else {
      warn(`配置键 sessionPickerView 值域外（${UI_SESSION_PICKER_DENSITY_VALUES.join('|')}）——忽略该键`);
    }
  }
  // requestUserInput 布尔校验（R141——缺省 false，非 boolean 忽略点名警告）
  if (requestUserInput !== undefined) {
    if (typeof requestUserInput === 'boolean') {
      settings.requestUserInput = requestUserInput;
    } else {
      warn('配置键 requestUserInput 须为布尔值（true|false）——忽略该键');
    }
  }
  // fullscreenTranscript 布尔校验（屏幕模型 B10——04 篇 L354：期 1 缺省 false，
  // 非 boolean 忽略点名警告，承 animations 键律）
  if (fullscreenTranscript !== undefined) {
    if (typeof fullscreenTranscript === 'boolean') {
      settings.fullscreenTranscript = fullscreenTranscript;
    } else {
      warn('配置键 fullscreenTranscript 须为布尔值（true|false）——忽略该键');
    }
  }
  // planModeEntry 值域校验（③B 批，04 §9 ⑥ / 03 §10.5 ⑨）：v1 生效值仅认 manual 与 off，
  // 读侧遇 agent 按 manual 生效并点名告警（模型自进挂账）
  if (planModeEntry !== undefined) {
    if (typeof planModeEntry === 'string' && (PLAN_MODE_ENTRY_VALUES as readonly string[]).includes(planModeEntry)) {
      if (planModeEntry === 'agent') {
        warn('配置键 planModeEntry="agent" 当前版本尚未开放模型自进计划模式——已按 manual 生效');
        settings.planModeEntry = 'manual';
      } else {
        settings.planModeEntry = planModeEntry as PlanModeEntry;
      }
    } else {
      warn(`配置键 planModeEntry 值域外（${PLAN_MODE_ENTRY_VALUES.join('|')}）——忽略该键`);
    }
  }
  // planSnapshotMaxTokens 校验（③B 批，04 §9 ⑥）：正整数且 ≥ 2_000，坏值忽略回缺省 12_000
  if (planSnapshotMaxTokens !== undefined) {
    if (
      typeof planSnapshotMaxTokens === 'number' &&
      Number.isInteger(planSnapshotMaxTokens) &&
      planSnapshotMaxTokens >= MIN_PLAN_SNAPSHOT_MAX_TOKENS
    ) {
      settings.planSnapshotMaxTokens = planSnapshotMaxTokens;
    } else {
      warn(`配置键 planSnapshotMaxTokens 须为不小于 ${MIN_PLAN_SNAPSHOT_MAX_TOKENS} 的正整数——忽略该键`);
    }
  }
  return { settings, healthy: true };
}

/**
 * 读 `<dataDir>/settings.json` 的 customProviders 键**原始面**（#2 前半
 * ——04 §9 ⑥ 2026-09-29 笔「写侧合并基 = 原始文件」）。
 *
 * 用途：tui-entry saveCustomChannel/removeCustomChannel 的**写侧合并基
 * 单源**——写侧不得以 readHostSettings 投影（丢坏形条目后）为合并基整键
 * 覆写，否则用户手编的坏形兄弟条目会被静默清除。写侧需要的是原文不是
 * 判断，故本函数零校验零 warn：
 * - 文件缺失/读失败/JSON 坏形/顶层非对象/键缺席 = undefined（无原始面可用）；
 * - 键在场即**原样返回**——含非对象形（数组/字符串等照返；好坏形判断归
 *   readHostSettings 投影面，两读位各司其职）。
 */
export function readRawCustomProviders(dataDir: string): Record<string, unknown> | undefined {
  const path = join(dataDir, SETTINGS_BASENAME);
  if (!existsSync(path)) return undefined;
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    // 读失败 = 原始面不可信——同文件缺失面（写侧自会走健康闸拒写）
    return undefined;
  }
  let doc: unknown;
  try {
    doc = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return undefined;
  const value = (doc as Record<string, unknown>).customProviders;
  // 键缺席 = undefined；在场即原样返回（非对象形也照返——合并基要原文不要判断）
  return value === undefined ? undefined : (value as Record<string, unknown>);
}

/**
 * 读模型解析诊断上下文（2026-12-10 模型解析指路批——04 §5 批注）：
 * LLM_MODEL_NOT_FOUND 的 hint 分叉用事实位单源读面（run 入口 stderr / 通道
 * 信封 enrich / 启动期模型目录探测 warn 三消费位共用）。
 *
 * 读侧纪律：customProviders 走**原始面**（readRawCustomProviders 同源）——
 * 诊断要说「用户文件里实际有什么」，不是「投影后剩什么」（坏形条目照样
 * 点名，用户才知道去修）；条目 models 取原始串数组（非数组成员静默过滤，
 * 诊断面不校验不 warn——校验归 readHostSettings 投影面两读位各司其职）。
 * dataDir 归绝对路径（hint 点名位——相对注入形可读）；默认目录 =
 * `~/.berry-agent` 不随 BERRY_AGENT_DATA_DIR env 走（对照位要的是「没注入
 * 时会在哪」）。零凭证值入上下文（hint 面禁泄值）。
 * @param dataDir 当前数据目录
 * @param modelSpec 出错模型标识（provider 前段定 providerModels 取位）
 */
export function readModelResolutionContext(dataDir: string, modelSpec: string): ModelResolutionContext {
  const absolute = resolve(dataDir);
  const settingsPath = join(absolute, SETTINGS_BASENAME);
  const raw = readRawCustomProviders(absolute);
  // 原始面健形防御：非对象形（数组/字符串）键集不参与点名（readRawCustomProviders
  // 原样返回——此处折空清单，与投影面「整键坏形」分立）
  const entries = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : undefined;
  const customProviderIds = entries !== undefined ? Object.keys(entries) : [];
  // provider 前段宽松提取（与 llm 域 providerNameOf 同形——非法形整串透传，
  // hint 分叉函数对不可提取形不接管，本读面不放大不拒收）
  const slash = modelSpec.indexOf('/');
  const providerId = slash > 0 ? modelSpec.slice(0, slash) : modelSpec;
  const entry = entries?.[providerId];
  const rawModels =
    typeof entry === 'object' && entry !== null && !Array.isArray(entry)
      ? (entry as { models?: unknown }).models
      : undefined;
  const providerModels =
    Array.isArray(rawModels) && rawModels.every((id) => typeof id === 'string')
      ? (rawModels as readonly string[])
      : undefined;
  const providerProtocol =
    typeof entry === 'object' && entry !== null && !Array.isArray(entry)
      ? (entry as { protocol?: unknown }).protocol
      : undefined;
  return {
    dataDir: absolute,
    settingsPath,
    settingsExists: existsSync(settingsPath),
    customProviderIds,
    ...(providerModels !== undefined ? { providerModels } : {}),
    ...(typeof providerProtocol === 'string' ? { providerProtocol } : {}),
    defaultDataDir: join(homedir(), DEFAULT_DATA_DIR_BASENAME),
  };
}

/** 写侧回执（与 appendToolPolicyEntry 同族三态） */
export type HostSettingsWriteResult = 'written' | 'rejected';

/**
 * 写侧 I/O 异常折面（2026-12-09 宿主写盘 I/O 异常收敛律——07 篇 L322 行尾批注）：
 * 不抛包装 `tryWriteHostSettings` 的 `'failed'` 形——`reason` 为 errno 映射的
 * 用户面因（单源 settingsWriteFailureReason），不带路径与原始 errno 串；
 * 调用位零接触原始错（原始错只经 `options.warn` 留痕）。
 */
export interface HostSettingsWriteFailure {
  readonly status: 'failed';
  readonly reason: string;
}

/** 不抛包装面回执三态：写盘成功 / 坏形拒写（writeHostSettings 原契约两态）/ I/O 异常折面 */
export type TryHostSettingsWriteResult = HostSettingsWriteResult | HostSettingsWriteFailure;

/** 错误件 errno 码读取（仅 Error 实例的字符串 `code`——映射与留痕共用的判据面） */
function errnoCodeOf(err: unknown): string | undefined {
  return err instanceof Error && 'code' in err && typeof err.code === 'string' ? err.code : undefined;
}

/**
 * 写盘失败因的用户面词（errno 码映射单源——纯函数；2026-12-09 自 tui-entry
 * `tuiModeWriteFailureReason` 更名上提，旧名退役）：
 * 回执只带映射后的短因，不带原始 errno 串与文件路径（屏面不外泄用户主目录绝对路径，
 * 录屏 / 共享屏不带出用户名；回执保持单行）；无 `code` 的 Error、`code` 非串、
 * 非 Error 抛出值、非 Error 实例却带 `code` 的对象与表外 errno 码一律落「读写异常」。
 */
export function settingsWriteFailureReason(err: unknown): string {
  switch (errnoCodeOf(err)) {
    case 'EACCES':
    case 'EPERM':
      return '权限不足';
    case 'EISDIR':
      return '临时文件被占用';
    case 'ENOSPC':
      return '磁盘空间不足';
    case 'EROFS':
      return '文件系统只读';
    default:
      return '读写异常';
  }
}

/**
 * 留痕文本去路径（用户主目录绝对路径不进留痕——共享日志 / 诊断包不带出用户名）：
 * - 引号包裹段内含路径特征（段首为 `/`、`~/`、win32 盘符形，或 `://` 后的路径段）
 *   → 整段内容折省略号（引号保留）；非路径引号段（错误码 / 系统调用名）原样保留；
 * - 裸 POSIX 绝对路径段（前一字符非字母数字 / 冒号 / 点 / 斜杠——不误吞 URL 的
 *   `//host/path`）→ 省略号；
 * - win32 盘符路径段（`C:\…`）→ 省略号。
 */
export function scrubPathsInMessage(message: string): string {
  return message
    .replace(/'[^']*'/g, (quoted) =>
      /^'(?:\/|~\/|[A-Za-z]:[\\/])/.test(quoted) || /:\/\/./.test(quoted) ? "'…'" : quoted,
    )
    .replace(/(?<![\w:.\\/])\/[^\s'"]*/g, '…')
    .replace(/\b[A-Za-z]:[\\/][^\s'"]*/g, '…');
}

/**
 * 写侧合并面：**只动 patch 携带键**（在场键落值、缺席键不动现状——预设展开
 * 只写该预设携带的旋钮），未知键原样保留（用户手编面不因预设切换损毁）；原子
 * 替换落盘（tmp + rename）；文件级坏形期拒写。
 */
export function writeHostSettings(
  dataDir: string,
  patch: HostSettings,
  options: ReadHostSettingsOptions = {},
): HostSettingsWriteResult {
  // 坏形拒写第一闸：复用读侧全套校验（在坏文件上合并 = 覆写扩大破坏）
  const load = readHostSettings(dataDir, options);
  if (!load.healthy) return 'rejected';
  // 合并基 = 原文件解析出的全键形（含未知键——保留律）。重读一次拿未剥离
  // 的原始对象（readHostSettings 产物只含九键，未知键需原始面承载）
  const path = join(dataDir, SETTINGS_BASENAME);
  let base: Record<string, unknown> = {};
  if (existsSync(path)) {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) base = parsed;
  }
  const next: Record<string, unknown> = { ...base };
  if (patch.sandboxMode !== undefined) next.sandboxMode = patch.sandboxMode;
  if (patch.approvalPolicy !== undefined) next.approvalPolicy = patch.approvalPolicy;
  if (patch.theme !== undefined) next.theme = patch.theme;
  if (patch.keybindings !== undefined) next.keybindings = patch.keybindings;
  if (patch.customProviders !== undefined) next.customProviders = patch.customProviders;
  if (patch.animations !== undefined) next.animations = patch.animations;
  if (patch.notifyTriggers !== undefined) next.notifyTriggers = patch.notifyTriggers;
  if (patch.notifyCondition !== undefined) next.notifyCondition = patch.notifyCondition; // R73 通知时机条件同律
  // defaultModel 单键增量同形（2026-11-09 持久化批——写径两位均为单键落值，
  // 不携带其余键、不触键清除）
  if (patch.defaultModel !== undefined) next.defaultModel = patch.defaultModel;
  if (patch.activityIndicator !== undefined) next.activityIndicator = patch.activityIndicator; // R21 第九键同律
  if (patch.skillsDisabled !== undefined) next.skillsDisabled = patch.skillsDisabled; // R50 用户侧禁用技能集
  if (patch.sessionPickerView !== undefined) next.sessionPickerView = patch.sessionPickerView; // R174 第十键同律
  if (patch.requestUserInput !== undefined) next.requestUserInput = patch.requestUserInput; // R141 多问题提问工具开关
  if (patch.fullscreenTranscript !== undefined) next.fullscreenTranscript = patch.fullscreenTranscript; // B10 全屏转录开关
  if (patch.planModeEntry !== undefined) next.planModeEntry = patch.planModeEntry; // ③B 计划准入态入口策略
  if (patch.planSnapshotMaxTokens !== undefined) next.planSnapshotMaxTokens = patch.planSnapshotMaxTokens; // ③B 计划快照 token 上限
  mkdirSync(dataDir, { recursive: true });
  const tmp = `${path}.tmp`;
  // 敏感产物落盘 0600 纵深档（05 §6.6——2026-10-18 59 轮 L3 批扩列）：mode 落
  // temp 写位、随 rename 承袭终名（58 轮件④ attachment temp 写位同形先例）。
  // 纵深档定性（05 §6.6 原句）：「headers 不得含鉴权材料」定性条款单源不破，
  // 0600 非许可只作纵深——settings.json 非敏感件定性不动（不入敏感件集、模型
  // 可读面不设防）；「建即」辖建时点，在场旧文件不追溯。
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, path);
  return 'written';
}

/**
 * 写盘异常留痕文本（诊断道单源——不进用户面）：`settings.json 写入异常（{错误码}：{去路径消息}）`；
 * 无错误码 = `settings.json 写入异常（{去路径消息}）`。Node fs 错误消息自带 `{code}: ` 前缀
 * （如 `EISDIR: illegal operation…`）——有码且消息以同码前缀起头时剥去，防同码重出。
 */
export function settingsWriteFailureTrace(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  const code = errnoCodeOf(err);
  const detail = scrubPathsInMessage(message);
  if (code === undefined) return `settings.json 写入异常（${detail}）`;
  const prefix = `${code}: `;
  return `settings.json 写入异常（${code}：${detail.startsWith(prefix) ? detail.slice(prefix.length) : detail}）`;
}

/**
 * 不抛包装（2026-12-09 宿主写盘 I/O 异常收敛律——07 篇 L322 行尾批注）：内部调
 * `writeHostSettings` 并捕获**一切**抛出，以 errno 映射单源 `settingsWriteFailureReason`
 * 折 `{ status: 'failed', reason }`——TUI 宿主内用户动作写盘位一律经本包装调用，
 * I/O 异常不得逃逸输入链砸死 TUI（只读目录 / 临时文件占位即从同步按键链回抛的
 * 真机 tmux exit 1 形）。`writeHostSettings` 正门契约不动（'written' | 'rejected'；
 * 抛形留给非输入链调用位自决——`/approval preset` 命令腿不辖）。
 *
 * 原始错只经 `options.warn` 留痕（本件为纯 fs 件不持 logger；留痕文本单源
 * `settingsWriteFailureTrace` = 错误码 + 去路径后的消息——路径段折省略号，用户主目录
 * 绝对路径不进日志）；未传 `options.warn` 时沿 `writeHostSettings` / `readHostSettings`
 * 既有缺省落 `process.stderr.write`（TUI 持屏期经 stderr 抑制面落 `tui-stderr.log`，
 * 不上屏）。调用位零接触原始错。
 */
export function tryWriteHostSettings(
  dataDir: string,
  patch: HostSettings,
  options: ReadHostSettingsOptions = {},
): TryHostSettingsWriteResult {
  try {
    return writeHostSettings(dataDir, patch, options);
  } catch (err) {
    const warn = options.warn ?? ((message) => process.stderr.write(`${message}\n`));
    warn(settingsWriteFailureTrace(err));
    return { status: 'failed', reason: settingsWriteFailureReason(err) };
  }
}
