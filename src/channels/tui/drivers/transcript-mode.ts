/**
 * 模式消解内核（屏幕模型 B6——tui-screen 设计稿 §2.2「模式消解」行 / §7.4 消解律；
 * 对偶 codex `tui/src/transcript_mode.rs:7-23`）。
 *
 * 纯函数零副作用：启动期一次性解析 `CLI > env > settings > 缺省`，再过终端限制闸
 * （终端限制优先于配置偏好——codex `resolve(owned_enabled, alternate_screen_enabled)`
 * 同义：win32 期 3 前恒 inline，Windows 挂账零复议维持）。运行时不切换
 * （「The launch-time mode survives session changes」——避免 scrollback 与行缓冲间
 * 的运行时迁移），本件只管启动期消解。
 *
 * 本批（B6）只落内核与表驱动单测：settings 键 / env / CLI 旗的接线、`dump-config`
 * 行、`/tui` 选择器与 auto 降级 + notify 归 B10 落码批——宿主装配位以
 * `options.env ?? process.env` 显式传入 env 面（内核不隐式读 process.env）。
 */

/** 转录模式两分（inline 驻主屏 / owned 全屏转录） */
export type TranscriptMode = 'inline' | 'owned';

/** env 键名（07 篇 L194 R02 口径——`BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT=0|1`，沿 berry 惯例 `BERRY_AGENT_*` 前缀） */
export const TRANSCRIPT_MODE_ENV = 'BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT';

/** settings 持久键名（对偶 codex `tui.fullscreen_transcript`——Codex 键为布尔，对偶取布尔） */
export const TRANSCRIPT_MODE_SETTING_KEY = 'fullscreenTranscript';

/** 消解输入（全可选——缺席即该级不参与） */
export interface TranscriptModeInputs {
  /** CLI 旗：`--no-alt-screen` 布尔旗显式给出即强制 inline（与 Codex 同名——期 3 后成为逃生口） */
  readonly cli?: { readonly noAltScreen?: boolean };
  /** env 面（宿主装配位显式传入 `options.env ?? process.env`——内核零隐式读） */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** settings 持久键（只存取与形校验：非 boolean 忽略点名——`animations` 律同形） */
  readonly settings?: { readonly fullscreenTranscript?: unknown };
  /** 平台（`process.platform`——终端限制闸判据；win32 期 3 前恒 inline） */
  readonly platform?: string;
}

/** env 原值三分类（无效值点名 warn 的判定位——B10 接线消费；`animations` env 同律「无效值 warn 点名走持久」） */
export type TranscriptModeEnvClass = 'owned' | 'inline' | 'unset' | 'invalid';

/**
 * env 原值分类：`'1'` → owned、`'0'` → inline、缺席 / 空串 → unset（视同未设走下一级）、
 * 其余 → invalid（不消费、落 settings——点名 warn 归装配位）。
 */
export function classifyTranscriptModeEnv(raw: string | undefined): TranscriptModeEnvClass {
  if (raw === undefined || raw === '') return 'unset';
  if (raw === '1') return 'owned';
  if (raw === '0') return 'inline';
  return 'invalid';
}

/**
 * 模式消解（优先级：终端限制闸 > CLI > env > settings > 缺省 inline）。
 *
 * 消解序：
 * 1. **终端限制闸**——`platform === 'win32'` 恒 inline（终端限制优先于配置偏好；
 *    Terminal.app over SSH 的运行时降级 + notify 归 B10 落码批，本批不探测）；
 * 2. **CLI**——`--no-alt-screen` 显式给出即强制 inline（胜 env 与 settings；不增
 *    `--alt-screen` 正旗——强制 owned 由 settings 键或 env 承担，裁定 9）；
 * 3. **env**——`BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT`：`'1'` → owned、`'0'` → inline，
 *    无效值不消费落 settings（点名 warn 归装配位）；
 * 4. **settings**——`fullscreenTranscript` 为 boolean 才消费（非 boolean 忽略点名）；
 * 5. 缺省 `inline`（07 篇 L194 R02：期 1 加法、缺省维持 inline；期 3 翻档归 D2）。
 */
export function resolveTranscriptMode(input: TranscriptModeInputs = {}): TranscriptMode {
  if (input.platform === 'win32') return 'inline';
  if (input.cli?.noAltScreen === true) return 'inline';
  const envClass = classifyTranscriptModeEnv(input.env?.[TRANSCRIPT_MODE_ENV]);
  if (envClass === 'owned') return 'owned';
  if (envClass === 'inline') return 'inline';
  const setting = input.settings?.fullscreenTranscript;
  if (typeof setting === 'boolean') return setting ? 'owned' : 'inline';
  return 'inline';
}
