/**
 * `/tui` 下次启动屏幕模式选择器（屏幕模型 B10——tui-screen 设计稿 §7.4 L321 / §10 B10；
 * 对偶 codex `chatwidget/tui_mode_picker.rs:11-42` + `app/tui_mode_picker.rs:9-33`）。
 *
 * - **统一组件底座**：建在 `ListSelectionView` Panel 面之上（`presentation(): 'inline'` +
 *   `fixedSlot(): 'settings-panel'`——双转录模式统一入底部视图栈占编辑器槽位、草稿保留、
 *   零 1049、不抓鼠标）；描述列 `SelectedBelowWhenNarrow{24}` 窄窗落至列表底部说明位并与
 *   规范脚注上下并显；
 * - **两项与文案**：
 *   1. `scrollback`（`fullscreenTranscript = false`）：终端原生复制、粘贴与滚动回看
 *      （屏幕阅读器与终端原生查找用户的正式退路）；
 *   2. `fullscreen`（`fullscreenTranscript = true`）：在 berry 的全屏视图内滚动；
 * - **交互契约**：标当前项（`isCurrent` + `initialSelectedIndex` 落当前项）、两项均设
 *   `requireExplicitConfirmation: true`（数字键 `1`/`2` 只移光标不直达，须按 Enter 确认）、
 *   脚注「重启后生效；启动旗标仍优先」、选定先收层再回调 `onSelect(enabled)`；
 *   `q`/Esc/`ctrl+c` 保守取消不写盘、不打断运行中任务；`ctrl+d` 先收层再转 `onQuit`。
 */
import type { CellBuffer, InputEvent, Region } from '../../engine/index.js';
import type { HintSegment } from '../keys/hint.js';
import { ListSelectionView, type SelectionItem } from '../surface/list-selection-view.js';
import type { SurfaceView, ViewCompletion, ViewFixedSlot, ViewPresentation } from '../surface/types.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import { handlePickerWheel, isPlainSingleCharEvent, SETTINGS_PANEL_SLOT } from './picker-surface.js';

/** `/tui` 脚注文案单源（设计稿 §7.4 L321——对偶 codex "Restart to apply. Launch overrides still apply."） */
export const TUI_MODE_FOOTER_NOTE = '重启后生效；启动旗标仍优先';

/** `/tui` 两项配置定义（scrollback 排首、fullscreen 排次——与 codex 序一致） */
export interface TuiModeChoice {
  readonly enabled: boolean;
  readonly name: 'scrollback' | 'fullscreen';
  readonly description: string;
}

/** 两项单源表（scrollback 含屏幕阅读器与终端原生查找退路说明——设计稿 §7.4 L321） */
export const TUI_MODE_CHOICES: readonly TuiModeChoice[] = Object.freeze([
  {
    enabled: false,
    name: 'scrollback',
    description: '终端原生复制、粘贴与滚动回看（屏幕阅读器与终端原生查找用户的正式退路）',
  },
  {
    enabled: true,
    name: 'fullscreen',
    description: '在 berry 的全屏视图内滚动',
  },
]);

/** `/tui` 落盘回执文案单源（07 §4.4 话术律 + 设计稿 §7.4 L321「已保存 TUI 模式：…」） */
export function formatTuiModeSavedReceipt(fullscreenTranscript: boolean): string {
  const modeLabel = fullscreenTranscript ? '全屏视图（fullscreen）' : '终端滚动（scrollback）';
  return `已保存 TUI 模式：${modeLabel}——${TUI_MODE_FOOTER_NOTE}`;
}

/** 构造 `/tui` 选择器行集与初始预选下标（当前已保存项标 `isCurrent` 且预选） */
export function buildTuiModeSelectionItems(currentFullscreen: boolean): {
  readonly items: readonly SelectionItem[];
  readonly initialSelectedIndex: number;
} {
  const items: SelectionItem[] = TUI_MODE_CHOICES.map((choice) => ({
    name: choice.name,
    description: choice.description,
    isCurrent: choice.enabled === currentFullscreen,
    // 设计稿 §7.4 L321 / codex tui_mode_picker.rs:29：数字直达只移光标、须 Enter 显式确认
    requireExplicitConfirmation: true,
  }));
  const currentIndex = TUI_MODE_CHOICES.findIndex((choice) => choice.enabled === currentFullscreen);
  return {
    items,
    initialSelectedIndex: currentIndex >= 0 ? currentIndex : 0,
  };
}

/** `/tui` 模式选择器构造选项 */
export interface TuiModePickerOptions {
  /** 当前已保存的 `fullscreenTranscript` 布尔值（用于 ` (current)` 标记与初始预选） */
  readonly currentFullscreen: boolean;
  /** 选定回调（先收层再回调；写盘与回执归宿主装配位） */
  readonly onSelect: (fullscreenTranscript: boolean) => void;
  /** 收层回调 */
  readonly onExit: () => void;
  /** ctrl+d 退出柄（先收层再转） */
  readonly onQuit?: () => void;
  /** 主题快照（缺省 DEFAULT_THEME） */
  readonly theme?: ResolvedTheme;
  /**
   * 开窗期提示（可选——宿主在 `settings.json` 格式异常期注入）：呈现在标题下副标题位
   * （按宽折行），双转录模式统一走面板帧内提示（不再分叉到转录通知），选择期内即可见；
   * 缺席时不占行、规范脚注位不受影响。
   */
  readonly notice?: string;
}

/** 页脚键位提示（enter / 取消标记 essential，窄窗先保住） */
const TUI_MODE_FOOTER_HINT: readonly HintSegment[] = Object.freeze([
  { keys: '↑↓', label: '移动' },
  { keys: 'enter', label: '确认', priority: 'essential' },
  { keys: 'q/esc', label: '取消', priority: 'essential' },
]);

/**
 * `/tui` 屏幕模式选择器（建在 `ListSelectionView` Panel 面之上；实现 `SurfaceView`）。
 */
export class TuiModePicker implements SurfaceView {
  private readonly onSelect: (fullscreenTranscript: boolean) => void;
  private readonly onExit: () => void;
  private readonly list: ListSelectionView;
  private exited = false;
  private completionOverride: ViewCompletion | null = null;
  onClosed?: () => void;

  constructor(options: TuiModePickerOptions) {
    this.onSelect = options.onSelect;
    this.onExit = options.onExit;
    const { items, initialSelectedIndex } = buildTuiModeSelectionItems(options.currentFullscreen);
    this.list = new ListSelectionView({
      title: '下次启动的 TUI 模式',
      ...(options.notice !== undefined ? { subtitle: options.notice } : {}),
      items,
      initialSelectedIndex,
      theme: options.theme ?? DEFAULT_THEME,
      surface: 'panel',
      searchMode: 'none',
      autoNumberShortcuts: true,
      hideNumberingOverNine: true,
      descriptionLayout: { selectedBelowWhenNarrow: 24 },
      footerNote: TUI_MODE_FOOTER_NOTE,
      footerHint: TUI_MODE_FOOTER_HINT,
      onSelect: (_item, index) => {
        if (this.exited) return;
        const chosen = TUI_MODE_CHOICES[index];
        this.exit(); // 先收层再回调（件族同序律）
        if (chosen !== undefined) this.onSelect(chosen.enabled);
      },
      onCancel: () => {
        this.exit();
      },
      onQuit: options.onQuit,
    });
  }

  presentation(): ViewPresentation {
    return 'inline';
  }

  fixedSlot(): ViewFixedSlot {
    return SETTINGS_PANEL_SLOT;
  }

  completion(): ViewCompletion {
    return this.completionOverride ?? this.list.completion();
  }

  setMaxHeight(maxHeight: number): void {
    this.list.setMaxHeight(maxHeight);
  }

  measure(width: number): number {
    return this.list.measure(width);
  }

  render(buffer: CellBuffer, region: Region): void {
    this.list.render(buffer, region);
  }

  onInterruptKey(): 'handled' | 'not-handled' {
    if (this.exited) return 'handled';
    return this.list.onInterruptKey();
  }

  handleEvent(event: InputEvent): boolean {
    if (this.exited || this.completion() !== 'active') return true;
    if (event.kind === 'mouse') {
      return handlePickerWheel(this.list, event);
    }
    if (isPlainSingleCharEvent(event, 'q')) {
      this.completionOverride = 'cancelled';
      this.exit();
      return true;
    }
    return this.list.handleEvent(event);
  }

  private exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.onExit();
  }
}
