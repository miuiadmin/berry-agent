/**
 * 主屏浮层基建向后兼容桥接（07 §4.1 引擎节件 6 + tui-screen 总体设计 §2.2 / §2.7 B3）：
 *
 * 实装已泛化收口至 `../surface/view-stack.ts`（`ViewStack`）与 `../surface/types.ts`
 * （`OverlayContent` / `OverlayHandle` / `SurfaceView`）。本文件保持既有全部导出名与
 * 语义 100% 不变，并将 `OverlayStack` 与 `ViewStack` 设为单源同体别名，保证全仓既有
 * 调用方与单测零破坏。
 */
export type { OverlayContent, OverlayHandle, SurfaceView, ViewCompletion, ViewPresentation } from '../surface/types.js';
export {
  ACTIVATION_INITIAL_GUARD_MS,
  ACTIVATION_LEGACY_REPEAT_GUARD_MS,
  ActivationKeyGuard,
  ViewStack,
  ViewStack as OverlayStack,
  physicalKeyOfEvent,
  type TransitionGuardConsumeOptions,
  type ViewStackOptions,
  type ViewStackOptions as OverlayStackOptions,
  type ViewStackPushOptions,
  type ViewTransitionKeyGuardState,
} from '../surface/view-stack.js';
