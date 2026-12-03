/**
 * 屏幕模型无关的呈现层出口面（tui-screen 总体设计 §2.1 / §2.7——B3 契约先行）。
 *
 * 本目录（`src/channels/tui/surface/`）为 TUI 内部非公开面（不进 API 快照），
 * 供驱动层、编排层与后续 B4–B9 呈现组件统一消费。
 */
export {
  createFixedLayout,
  type FixedLayout,
  type FixedSegment,
  type FixedSegmentId,
  type OverlayContent,
  type OverlayHandle,
  type PopupPlacement,
  type SurfaceOptions,
  type SurfaceView,
  type TranscriptInteraction,
  type TranscriptInteractionKind,
  type TranscriptPresentation,
  type TranscriptRowSource,
  type ViewCompletion,
  type ViewPresentation,
} from './types.js';
export {
  ACTIVATION_INITIAL_GUARD_MS,
  ACTIVATION_LEGACY_REPEAT_GUARD_MS,
  ActivationKeyGuard,
  ViewStack,
  physicalKeyOfEvent,
  type TransitionGuardConsumeOptions,
  type ViewStackOptions,
  type ViewStackPushOptions,
  type ViewTransitionKeyGuardState,
} from './view-stack.js';
export {
  ABOVE_SLOT_SEGMENTS,
  BELOW_SLOT_SEGMENTS,
  BottomArea,
  EMPTY_BOTTOM_STACK,
  LOW_YIELD_SEGMENT_IDS,
  POPUP_DOWNGRADE_TRIGGER_SEGMENTS,
  RESERVED_BELOW_SEGMENTS,
  VIEW_SEGMENT_IDS,
  bottomFlowHeight,
  centeredDialogWidth,
  resolvePopupPlacement,
  type BottomAreaInput,
  type BottomAreaStackFace,
  type BottomCursorHost,
  type BottomLayout,
  type BottomSegmentPlacement,
  type PopupPlacementGates,
} from './bottom-area.js';
export {
  BlockCell,
  RenderedBlockCell,
  detailedBlockOf,
  identityOfBlock,
  leadingGapOfCell,
  type BlockCellOptions,
  type LeadingGapAwareCell,
  type RenderedBlockCellOptions,
  type TranscriptCell,
} from './transcript-cell.js';
export {
  DEFAULT_LAYOUT_CACHE_MAX_BYTES,
  DEFAULT_LAYOUT_CACHE_MAX_ENTRIES,
  TranscriptView,
  type LayoutCacheStats,
  type StickyPromptHeaderState,
  type SyncCellsOptions,
  type TranscriptContentAnchor,
  type TranscriptViewOptions,
} from './transcript-view.js';
