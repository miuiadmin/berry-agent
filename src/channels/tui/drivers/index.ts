/**
 * 屏幕驱动子目录聚合出口（`src/channels/tui/drivers/`——tui-screen 设计稿 §2.7）。
 *
 * 期 1（B1）出 `ScreenDriver` 契约族与 `InlineDriver` 实装；B4 增 `InlineDriverBottomAreaOptions`
 * 与 inline 折算 `inlineSurfaceOptions`（§6.2 降级表单源）；B6 同目录并列增出
 * `OwnedDriver` / `OwnedRoot` / `transcript-mode`（owned 折算 `ownedSurfaceOptions` 与
 * 驱动工厂 `ScreenDriverFactory` 一并再出）。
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
export type { InlineDriverBottomAreaOptions } from './inline-driver.js';
export {
  ENTER_MAIN,
  ERASE_BELOW,
  InlineDriver,
  LEAVE_MAIN,
  SCROLL_REGION_RESET,
  inlineSurfaceOptions,
} from './inline-driver.js';
export type {
  OwnedDriverOptions,
  OwnedDriverStackFace,
  ScreenDriverAssemblyOptions,
  ScreenDriverFactory,
} from './owned-driver.js';
export { OwnedDriver } from './owned-driver.js';
export type { OwnedFramePlan, OwnedRootDeps } from './owned-root.js';
export { OwnedRoot, ownedSurfaceOptions } from './owned-root.js';
export type { TranscriptMode, TranscriptModeEnvClass, TranscriptModeInputs } from './transcript-mode.js';
export {
  TRANSCRIPT_MODE_ENV,
  TRANSCRIPT_MODE_SETTING_KEY,
  classifyTranscriptModeEnv,
  resolveTranscriptMode,
} from './transcript-mode.js';
