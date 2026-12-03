/**
 * 状态着色单源工厂（07 §4.1——2026-12-03 TUI 对标 Codex 批 3c 规范先行 R82：
 * 「新增 `theme/status-style.ts` 三档单源工厂（Success／Attention／Failure）」；
 * 对标来源 codex tui/src/style.rs:53-80 StatusTone / status_style_for）。
 *
 * 为什么要单源：状态语义（成功 / 提醒 / 失败）的着色此前散在多消费位各写各的
 * （工具卡 ✓／✗、exec 收尾行、footer 模式词 danger、goal 暂停相、diff 增删前景……）
 * ——键位取法与 bold 律不一。本件把「档位 → 语义键 + 属性位」收口为一处定义，
 * 消费位改引同一来源（2026-12-03 主题 × 状态合流批起消费位逐位迁入：工具卡
 * ✓／✗、exec 收尾行、审批决策行、footer danger、任务行态④、JobPanel 失败行、
 * danger 档确认面板、编辑器提示符走 statusStyle；diff 位走 diffColor）。
 *
 * 三档定值（07 篇 L207 批注「四键改终端 ANSI 色板位；status 消费位恒 bold，diff
 * 增删前景无 bold」）：
 * - **Success** → `theme.success`（内置板 = 终端 ANSI 2 绿，全档同值）；
 * - **Failure** → `theme.error`（内置板 = 终端 ANSI 1 红）；
 * - **Attention** → 终端 ANSI 3 黄，**仅已知暗底**（亮底或底色未知 → undefined =
 *   Reset——codex「Yellow can disappear on light themes」同裁；底色经探测背景
 *   `bg` 入参判定，消费位无探测底即传 undefined）。
 * Success / Failure 取主题键而非写死色板位——自定义主题文件对两键的显式覆盖
 * 对迁移后的消费位仍生效（「自定义主题显式 rgb 值仍生效」）。
 *
 * 两个出口：`statusStyle` 恒 bold（status 消费位——工具卡 ✓／✗、exec 收尾行、
 * footer danger、goal 暂停相）；`statusColor` 只取色（status 语义色的无属性位形
 * ——Attention 档亮底缺席判定等只取色场景）。
 *
 * diff 增删前景（07 篇 L207 批注「diff 增删前景无 bold」）另有出口 `diffColor`
 * （2026-12-03 主题 × 状态合流批——消费位迁单源工厂）：键位 = `diffAdded` /
 * `diffRemoved` 两语义键而非 success / error——四键在内置板同值（终端 ANSI 2 / 1），
 * 但自定义主题文件可分别覆写（R82「自定义主题显式 rgb 仍生效」四键同律），diff
 * 位若改读 success / error 即丢自定义 diff 键覆写。无 bold 律由本出口不产属性位
 * 承载——不并入 StatusTone（三档是恒 bold 出口的档位面，收 diff 档即给 diff 位
 * 开了 bold 入口）。
 */
import type { CellStyle, ColorValue, RgbChannels } from '../../engine/index.js';
import { ansiColor } from '../../engine/index.js';
import { isDarkBackground } from './detect.js';
import type { ResolvedTheme } from './resolve.js';

/** 状态三档（codex StatusTone 同名同序） */
export type StatusTone = 'success' | 'attention' | 'failure';

/** 工厂入参主题面（success / error 两键位——ResolvedTheme 的子集，测试与消费位窄化注入） */
export type StatusTheme = Pick<ResolvedTheme, 'success' | 'error'>;

/** diff 增删两档（diff 增删前景——无 bold） */
export type DiffTone = 'added' | 'removed';

/** 工厂入参主题面（diffAdded / diffRemoved 两键位——ResolvedTheme 的子集） */
export type DiffTheme = Pick<ResolvedTheme, 'diffAdded' | 'diffRemoved'>;

/** Attention 档暗底色板位（终端 ANSI 3 黄——随终端用户色板） */
const ATTENTION_ANSI = 3;

/**
 * 状态语义色（三档单源取色——无属性位）：Success → theme.success / Failure →
 * theme.error / Attention → 已知暗底 ANSI 3，亮底或底色未知 → undefined（Reset）。
 */
export function statusColor(
  tone: StatusTone,
  theme: StatusTheme,
  bg: RgbChannels | undefined = undefined,
): ColorValue | undefined {
  switch (tone) {
    case 'success':
      return theme.success;
    case 'failure':
      return theme.error;
    case 'attention':
      return bg !== undefined && isDarkBackground(bg) ? ansiColor(ATTENTION_ANSI) : undefined;
  }
}

/**
 * 状态消费位样式（三档单源——**恒 bold**，codex `Style::default().fg(color).bold()`
 * 同构）：fg 缺席（Attention 亮底 / 底色未知）时仍 bold——「Reset + bold」可辨形。
 * 产物冻结（样式恒等比较零抖动）。
 */
export function statusStyle(
  tone: StatusTone,
  theme: StatusTheme,
  bg: RgbChannels | undefined = undefined,
): Readonly<CellStyle> {
  const fg = statusColor(tone, theme, bg);
  return Object.freeze(fg === undefined ? { bold: true } : { fg, bold: true });
}

/**
 * diff 增删前景取色单源（07 篇 L207 批注「diff 增删前景无 bold」——消费位 =
 * 工具卡 diff 档段几何体与 diff-viewer 副屏）：added → theme.diffAdded /
 * removed → theme.diffRemoved。只取色不产属性位——消费位自行决定 bg 合成
 * （行级色带键分立），恒不叠 bold。
 */
export function diffColor(tone: DiffTone, theme: DiffTheme): ColorValue {
  return tone === 'added' ? theme.diffAdded : theme.diffRemoved;
}
