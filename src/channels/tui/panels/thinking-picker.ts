/**
 * /thinking 思考档位选择器（B8 迁建 `ListSelectionView`——设计稿 §5.4 / §10 B8；
 * 契约真源 = 07 篇 L211 R165/R168 + L322 R167）：
 *
 * - **统一组件底座**：建在 `ListSelectionView` Panel 面之上——`› ` 沟槽 + 整行底色选中形、
 *   自动编号 `1`–`7` 与数字直达（整表超 9 项自动去编号）、名称列 ` (current)` 当前项后缀 +
 *   初始预选当前项、描述列 `SelectedBelowWhenNarrow{24}`（窄屏所选描述落页脚说明位并与
 *   `footerNote` 上下并显）、8 行帽与优先级整段让位页脚；
 * - **双模式贴底设置面板**：声明 `presentation(): 'inline'` + `fixedSlot(): 'settings-panel'`
 *   （双转录模式统一入底部视图栈占编辑器槽位、草稿保留、不切备用屏、不抓鼠标）；
 * - **行集来源单源**：导出 `buildThinkingSelectionItems`，同时供本选择器与未来 `/model`
 *   模型→档位二级子层复用（期 1 落行集来源件，子层待 llm 契约扩位接入）；
 * - **行为面零回退**：选定先收层再回调（`onExit` → `onSelect`）、`q`/Esc/`ctrl+c` 保守取消
 *   不打断在飞 run、`ctrl+d` 先收层再转 `onQuit`、闭锁单次。
 */
import type { CellBuffer, InputEvent, Region } from '../../engine/index.js';
import type { HintSegment } from '../keys/hint.js';
import { ListSelectionView, type SelectionItem } from '../surface/list-selection-view.js';
import type { SurfaceView, ViewCompletion, ViewFixedSlot, ViewPresentation } from '../surface/types.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import { handlePickerWheel, isPlainSingleCharEvent, SETTINGS_PANEL_SLOT } from './picker-surface.js';

/** 档位条目（装配位从 THINKING_LEVELS 单源合成——本件不 import conversation） */
export interface ThinkingPickEntry {
  /** 档位词（七档之一——onSelect 原样回传） */
  readonly level: string;
  /** 行说明（描述列——档位语义短注） */
  readonly detail: string;
}

/** 思考档位选择器装配选项 */
export interface ThinkingPickerOptions {
  /** 条目快照（七档序由装配保证——本件原样呈现） */
  readonly entries: readonly ThinkingPickEntry[];
  /** 当前档（` (current)` 标记与初始预选判据——fold 现值 ?? 栈基线；undefined = 诚实无锚） */
  readonly current: string | undefined;
  /** 选定回调（档位词——先收层再回调；append + 回执归装配闭包） */
  readonly onSelect: (level: string) => void;
  readonly sessionId: string;
  readonly onExit: () => void;
  /**
   * 打断柄——R26 选择器族 ctrl+c 改退出选择器后本键面不再消费（保留供装配面零改接线）。
   */
  readonly onInterrupt?: (sessionId: string) => void;
  readonly onQuit?: () => void;
  /** 主题（缺省 DEFAULT_THEME；主会话装配位注入 `this.theme`） */
  readonly theme?: ResolvedTheme;
}

/** 页脚键位提示（非空表——enter / 返回标记 essential，窄窗先保住） */
const THINKING_FOOTER_HINT: readonly HintSegment[] = Object.freeze([
  { keys: '↑↓', label: '移动' },
  { keys: 'enter', label: '选定', priority: 'essential' },
  { keys: 'q/esc', label: '返回', priority: 'essential' },
]);

/** 页脚键位提示（空表） */
const EMPTY_FOOTER_HINT: readonly HintSegment[] = Object.freeze([
  { keys: 'q/esc', label: '返回', priority: 'essential' },
]);

/** 页脚语义说明（宽屏常态呈现；窄屏与选中项描述上下并显不覆盖） */
const THINKING_FOOTER_NOTE = '下一轮对话起生效；部分模型不支持调思考级别';

/**
 * 思考档位行集构造器（R167 / 07 篇 L322 单源）：
 * 供 `/thinking` 独立选择器与未来 `/model` 模型 → 档位二级子层共同消费。
 */
export function buildThinkingSelectionItems(
  entries: readonly ThinkingPickEntry[],
  current: string | undefined,
): { readonly items: readonly SelectionItem[]; readonly initialSelectedIndex: number } {
  const items: SelectionItem[] = entries.map((entry) => ({
    name: entry.level,
    description: entry.detail,
    isCurrent: current !== undefined && entry.level === current,
  }));
  const currentIdx = current !== undefined ? entries.findIndex((entry) => entry.level === current) : -1;
  return {
    items,
    initialSelectedIndex: currentIdx >= 0 ? currentIdx : 0,
  };
}

/**
 * 思考档位选择器（建在 `ListSelectionView` Panel 面之上；实现 `SurfaceView`）。
 */
export class ThinkingPicker implements SurfaceView {
  private readonly entries: readonly ThinkingPickEntry[];
  private readonly onSelect: (level: string) => void;
  private readonly onExit: () => void;
  private readonly list: ListSelectionView;
  /** 退出闭锁（选定与取消两路共闭——竞发防御位） */
  private exited = false;
  /** `q` 退出键覆写完成态（同步 `ViewStack` 自动弹栈状态） */
  private completionOverride: ViewCompletion | null = null;
  onClosed?: () => void;

  constructor(options: ThinkingPickerOptions) {
    this.entries = options.entries;
    this.onSelect = options.onSelect;
    this.onExit = options.onExit;
    const { items, initialSelectedIndex } = buildThinkingSelectionItems(options.entries, options.current);
    this.list = new ListSelectionView({
      title: '深度思考',
      subtitle: options.entries.length === 0 ? '无条目' : `${options.entries.length} 级`,
      items,
      initialSelectedIndex,
      theme: options.theme ?? DEFAULT_THEME,
      surface: 'panel',
      searchMode: 'none',
      autoNumberShortcuts: true,
      hideNumberingOverNine: true,
      descriptionLayout: { selectedBelowWhenNarrow: 24 },
      footerNote: options.entries.length > 0 ? THINKING_FOOTER_NOTE : undefined,
      footerHint: options.entries.length > 0 ? THINKING_FOOTER_HINT : EMPTY_FOOTER_HINT,
      emptyMessage: '（无条目）',
      onSelect: (_item, index) => {
        if (this.exited) return;
        const chosen = this.entries[index]?.level;
        this.exit(); // 先收层再回调（件族同序律）
        if (chosen !== undefined) this.onSelect(chosen);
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

  /** 退出（闭锁——选定与取消单次收口） */
  private exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.onExit();
  }
}
