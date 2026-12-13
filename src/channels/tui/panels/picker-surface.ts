/**
 * 五枚设置选择器的共享声明与交互辅助件（B8/B10——设计稿 §5.4 / §6.1 / §7.4 / §10 B8·B10；
 * 2026-12-13 设置选择器贴底化批改归贴底设置面板）：
 *
 * - **贴底设置面板槽常量**：五枚选择器经 `fixedSlot()` 同声明 `'settings-panel'`——双转录
 *   模式统一入底部视图栈、占编辑器槽位贴底渲染（`BottomArea` / 编排层按声明位分诊）；
 * - **公共键助手**：五枚选择器共用的 `q` 退出键识别（双模式主屏均不抓鼠标，故不设滚轮
 *   分支）。
 *
 * 下线件（2026-12-13 设置选择器贴底化批及冷读第 2 轮清偿）：终端滚动模式下承载顶部小卡片
 * 的 1049 备用屏包装层（`PickerOverlayHost`）与仅用于该备用屏承载形的滚轮助手
 * （`PICKER_WHEEL_LINES` / `handlePickerWheel`）随备用屏分支整体下线。
 */
import type { InputEvent } from '../../engine/index.js';
import type { ViewFixedSlot } from '../surface/types.js';

/** 贴底设置面板固定区槽位（五枚选择器 `fixedSlot()` 声明值——与 `FixedSegmentId` 同词） */
export const SETTINGS_PANEL_SLOT = 'settings-panel' as const satisfies ViewFixedSlot;

/**
 * 判是否为无修饰单字符键（key 轨 + kitty text 轨双轨同判）：
 * 用于 `q` 退出捷键（仅在允许裸键消费时调用）。
 */
export function isPlainSingleCharEvent(event: InputEvent, ch: string): boolean {
  if (event.kind === 'text') return event.text === ch;
  if (event.kind === 'key') {
    return event.phase !== 'release' && !event.ctrl && !event.alt && !event.shift && !event.meta && event.key === ch;
  }
  return false;
}
