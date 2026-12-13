/**
 * 屏幕模型无关的呈现层出口面（tui-screen 总体设计 §2.1 / §2.7——B3 契约先行）。
 *
 * 本目录（`src/channels/tui/surface/`）为 TUI 内部非公开面（不进 API 快照），
 * 供驱动层、编排层与后续 B4–B9 呈现组件统一消费。
 */
export {
  createFixedLayout,
  viewFixedSlotOf,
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
  type ViewFixedSlot,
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
  isLiveSlotCell,
  leadingGapOfCell,
  type BlockCellOptions,
  type LeadingGapAwareCell,
  type LiveSlotAwareCell,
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
// B7 统一选择列表（R165–R171）与视口纯函数收编件（fitIndicatorViewport / stepCursorWrap 单源）
export {
  DEFAULT_MAX_VISIBLE_ROWS,
  ListSelectionView,
  MIN_LIST_WIDTH_FOR_SIDE,
  SIDE_CONTENT_GAP,
  fitDescColumn,
  normalizePastedQuery,
  renderTabBar,
  sideBySideLayoutWidths,
  // N-5：fitDescColumn 公开签名的参数类型随函数出口——外部可具名调用
  type ColumnConfig,
  type DisplayRow,
  type ListColumnWidthMode,
  type ListConfirmationOptions,
  type ListDescriptionLayout,
  type ListRowDisplay,
  type ListSearchMode,
  type ListSelectionViewOptions,
  type ListSurface,
  type SelectionItem,
  type SelectionSecondaryAction,
  type SelectionTab,
  type SideContentWidth,
} from './list-selection-view.js';
export { fitIndicatorViewport, stepCursorWrap, type IndicatorViewportFit } from './list-viewport.js';
// B9 `?` 速查覆盖层（R158——行集现算 / 三二一列排版 / 渲染件；编排层以 shortcuts 段承载）
export {
  SHORTCUTS_COLUMN_GAP,
  SHORTCUTS_HEADING,
  SHORTCUTS_INDENT_COLS,
  SHORTCUTS_RESIZE_HINT,
  ShortcutsOverlay,
  buildShortcutGroups,
  layoutShortcutGroups,
  type ShortcutChord,
  type ShortcutEntry,
  type ShortcutGroup,
  type ShortcutGroupsInput,
  type ShortcutLine,
  type ShortcutSpan,
  type ShortcutStyleEnv,
} from './shortcuts-overlay.js';
