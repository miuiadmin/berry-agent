/**
 * 屏幕驱动子目录聚合出口（`src/channels/tui/drivers/`——tui-screen 设计稿 §2.7）。
 *
 * 期 1（B1）出 `ScreenDriver` 契约族与 `InlineDriver` 实装；B6 合流后同目录并列
 * 增出 `OwnedDriver` / `OwnedRoot` / `transcript-mode`。
 */
export type {
  DriverLifecycle,
  FixedLayout,
  FixedSegment,
  FixedSegmentId,
  FullOverlayHandle,
  InlineDriverOptions,
  ScreenDriver,
  ScreenGeometry,
  SurfaceOptions,
  SuspendReason,
  TranscriptInteraction,
  TranscriptRowSource,
} from './screen-driver.js';
export { ENTER_MAIN, ERASE_BELOW, InlineDriver, LEAVE_MAIN, SCROLL_REGION_RESET } from './inline-driver.js';
