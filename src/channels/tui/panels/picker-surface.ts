/**
 * 四枚选择器的共享承载与交互辅助件（B8——设计稿 §5.4 / §6.1 / §10 B8）：
 *
 * - **`PickerOverlayHost`**：inline 模式（1049 `openFull`）的 overlay 呈现壳——把
 *   `ListSelectionView` Panel 面按实测高度 `min(region.height, inner.measure(width))`
 *   锚顶呈现在 1049 备屏上，不再把 `userMessageBg` 拉伸填满整屏，也不再使用旧全屏
 *   `HEAD_MARKS` 面板铬件；owned 模式直将选择器推入底部区 `ViewStack`（`presentation(): 'inline'`），
 *   不经本壳；
 * - **公共键/滚轮/初始下标助手**：四枚选择器共用的 `q` 退出键识别、滚轮 ±3 行夹取步进
 *   （inline 1049 鼠标可用；owned 期 1 鼠标抑制下不触发）、以及 `isCurrent` 初始预选下标计算。
 */
import type { CellBuffer, InputEvent, KeyEvent, Region } from '../../engine/index.js';
import type { ListSelectionView } from '../surface/list-selection-view.js';
import type { OverlayContent, SurfaceView } from '../surface/types.js';

/** 滚轮单步行数（件族同值：ScrollView WHEEL_LINES = 3） */
export const PICKER_WHEEL_LINES = 3;

/** 合成方向键事件（供滚轮步进驱动 ListSelectionView） */
function navKey(key: 'up' | 'down'): KeyEvent {
  return { kind: 'key', key, ctrl: false, alt: false, shift: false, meta: false, phase: 'press' };
}

/**
 * 判是否为无修饰单字符键（key 轨 + kitty text 轨双轨同判）：
 * 用于 `q` 退出捷键或 `c` 复制捷键（仅在允许裸键消费时调用）。
 */
export function isPlainSingleCharEvent(event: InputEvent, ch: string): boolean {
  if (event.kind === 'text') return event.text === ch;
  if (event.kind === 'key') {
    return event.phase !== 'release' && !event.ctrl && !event.alt && !event.shift && !event.meta && event.key === ch;
  }
  return false;
}

/**
 * 选择器滚轮步进（夹取不环绕——大步夹取律，挖掘 35 轮 B6）：
 * 在 `ListSelectionView` 上向目标方向最多步进 `lines` 行，触达首/末启用行即止（不绕回另一端）。
 * 仅在 inline 1049 鼠标开启时可达；owned 期 1 主屏鼠标抑制下不触发。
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
  const dir = event.button === 'wheel-up' ? 'up' : 'down';
  const items = list.activeItems();
  if (items.length === 0) return true;
  for (let step = 0; step < lines; step++) {
    const before = list.selectedIndex;
    if (before === null) break;
    // 预检目标方向是否仍有可选启用项——无则夹止不环绕
    const hasNext =
      dir === 'down'
        ? items.some(
            (item, idx) =>
              idx > before &&
              item.disabled !== true &&
              item.disabledReason === undefined &&
              item.sectionHeader !== true,
          )
        : items.some(
            (item, idx) =>
              idx < before &&
              item.disabled !== true &&
              item.disabledReason === undefined &&
              item.sectionHeader !== true,
          );
    if (!hasNext) break;
    list.handleEvent(navKey(dir));
    const after = list.selectedIndex;
    if (after === null || after === before) break;
    if (dir === 'down' && after < before) break;
    if (dir === 'up' && after > before) break;
  }
  return true;
}

/**
 * 1049 副屏上的 Panel Overlay 呈现壳（仅 inline 模式 `driver.openFull` 使用）：
 * 维持 1049 承载与单次往返契约，将内层 `SurfaceView` 按 `min(region.height, measure(width))`
 * 落位在 1049 视口顶部，保持 Codex overlay Panel 形（不把面板背景拉伸覆盖无内容行）。
 */
export class PickerOverlayHost implements OverlayContent {
  constructor(private readonly inner: SurfaceView) {}

  measure(width: number): number {
    return this.inner.measure(width);
  }

  render(buffer: CellBuffer, region: Region): void {
    if (region.width <= 0 || region.height <= 0) return;
    const desired = Math.max(1, this.inner.measure(region.width));
    const panelHeight = Math.min(region.height, desired);
    this.inner.render(buffer, {
      row: region.row,
      col: region.col,
      width: region.width,
      height: panelHeight,
    });
  }

  handleEvent(event: InputEvent): boolean {
    return this.inner.handleEvent(event);
  }

  onClosed(): void {
    this.inner.onClosed?.();
  }

  onInterruptKey(): 'handled' | 'not-handled' {
    return this.inner.onInterruptKey?.() ?? 'not-handled';
  }
}
