/**
 * 五枚设置选择器的共享声明与交互辅助件（B8/B10——设计稿 §5.4 / §6.1 / §7.4 / §10 B8·B10；
 * 2026-12-13 设置选择器贴底化批改归贴底设置面板）：
 *
 * - **贴底设置面板槽常量**：五枚选择器经 `fixedSlot()` 同声明 `'settings-panel'`——双转录
 *   模式统一入底部视图栈、占编辑器槽位贴底渲染（`BottomArea` / 编排层按声明位分诊）；
 * - **公共键/滚轮助手**：五枚选择器共用的 `q` 退出键识别、滚轮 ±3 行夹取步进（两种转录
 *   模式主屏均不抓鼠标——现状不变，保留供副屏承载形复用）。
 *
 * 下线件（2026-12-13 设置选择器贴底化批）：终端滚动模式下承载顶部小卡片的 1049 备用屏
 * 包装层（`PickerOverlayHost`）随选择器备用屏分支整体下线。
 */
import type { InputEvent } from '../../engine/index.js';
import type { ListSelectionView } from '../surface/list-selection-view.js';
import type { ViewFixedSlot } from '../surface/types.js';

/** 贴底设置面板固定区槽位（五枚选择器 `fixedSlot()` 声明值——与 `FixedSegmentId` 同词） */
export const SETTINGS_PANEL_SLOT = 'settings-panel' as const satisfies ViewFixedSlot;

/** 滚轮单步行数（件族同值：ScrollView WHEEL_LINES = 3） */
export const PICKER_WHEEL_LINES = 3;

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

/**
 * 选择器滚轮步进（夹取不环绕——大步夹取律，挖掘 35 轮 B6 + 甲 F3）：
 * 直接委托 `ListSelectionView.stepSelectionClamped` 按当前过滤后可见启用项集合夹取步进，
 * 触达首/末可见启用行即止（过滤态亦不环绕跳端）。
 * 两种转录模式主屏均不抓鼠标（贴底设置面板不抓鼠标——现状不变），保留供副屏承载形复用。
 */
export function handlePickerWheel(
  list: ListSelectionView,
  event: InputEvent,
  lines: number = PICKER_WHEEL_LINES,
): boolean {
  if (event.kind !== 'mouse') return false;
  if (event.phase !== 'press' || (event.button !== 'wheel-up' && event.button !== 'wheel-down')) {
    return true; // 非滚轮鼠标相层内吞（模态独占）
  }
  list.stepSelectionClamped(event.button === 'wheel-up' ? -lines : lines);
  return true;
}
