/**
 * /permissions 统一权限弹层（B8 迁建 `ListSelectionView`——设计稿 §5.4 / §10 B8；
 * 契约真源 = 07 篇 L211 R165/R168 + L288 R39 + L322 R190/R149）：
 *
 * - **统一组件底座**：建在 `ListSelectionView` Panel 面之上——标题「更新模型权限」、
 *   `› ` 沟槽 + 整行底色选中形、自动编号 `1`–`3` 与数字直达、名称列 ` (current)` 后缀 +
 *   初始预选当前项、描述列 `SelectedBelowWhenNarrow{24}`、8 行帽与底行提示；
 * - **审批策略行与来源 / 预设行拆两行**（B8 承接 on-request 泳道自报 ⑨）：经
 *   `stackedSideContent` 落于条目清单之下、页脚之上（非条目、不可停光标），100 列宽下
 *   审批策略三值、来源与预设全清单完整可见不被截断；
 * - **R149 红线维持**：仅列注入的三档权限条目，无自动审批行；danger 档确认闸（R03）仍
 *   内聚于宿主 `selectSandbox` 闭包；
 * - **双模式贴底设置面板**：声明 `presentation(): 'inline'` + `fixedSlot(): 'settings-panel'`
 *   （双转录模式统一入底部视图栈占编辑器槽位、草稿保留、不切备用屏、不抓鼠标；进 `danger`
 *   仍先收贴底面板再开整屏 R03 确认闸）。
 */
import type { CellBuffer, InputEvent, Region, Renderable } from '../../engine/index.js';
import { DIM_STYLE, ellipsize } from '../../engine/index.js';
import type { HintSegment } from '../keys/hint.js';
import { ListSelectionView, type SelectionItem } from '../surface/list-selection-view.js';
import type { SurfaceView, ViewCompletion, ViewFixedSlot, ViewPresentation } from '../surface/types.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import { handlePickerWheel, isPlainSingleCharEvent, SETTINGS_PANEL_SLOT } from './picker-surface.js';

/** 标题式头行文案（07 §4.1 L288 R39 批注钉死句——host 测试断言同引） */
export const PERMISSIONS_PICKER_TITLE = '更新模型权限';
/** 当前项文本标记（保留既有导出供外部与测试同引） */
export const CURRENT_TIER_MARK = '（当前）';

/** 权限档条目（装配位从 SANDBOX_MODES 单源合成——本件不 import safety） */
export interface PermissionTierEntry {
  /** 档位词（三档之一——onSelect 原样回传；亦即 /permissions <档> 内联实参词） */
  readonly mode: string;
  /** 行说明（描述列——档位语义短注；danger 行警示语规范钉死） */
  readonly detail: string;
}

/** 统一权限弹层装配选项 */
export interface PermissionsPickerOptions {
  /** 条目快照（三档序由装配保证——本件原样呈现） */
  readonly entries: readonly PermissionTierEntry[];
  /** 当前档（` (current)` 标记与初始预选判据——会话 fold 现值；undefined = 诚实无锚） */
  readonly current: string | undefined;
  /**
   * 审批策略行与来源 / 预设文案（host 侧单源合成；空串 = 省行）。本件按「审批策略行」与
   * 「来源 / 预设行」拆两行呈现，避免 100 列宽下预设尾段被收口。
   */
  readonly approvalLine: string;
  /** 选定回调（档位词——先收层再回调；append + 回执 + danger 确认闸归装配闭包） */
  readonly onSelect: (mode: string) => void;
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
const PERMISSIONS_FOOTER_HINT: readonly HintSegment[] = Object.freeze([
  { keys: '↑↓', label: '移动' },
  { keys: 'enter', label: '选定', priority: 'essential' },
  { keys: 'q/esc', label: '返回', priority: 'essential' },
]);

/** 页脚键位提示（空表） */
const EMPTY_FOOTER_HINT: readonly HintSegment[] = Object.freeze([
  { keys: 'q/esc', label: '返回', priority: 'essential' },
]);

/** 页脚语义说明（宽屏常态呈现；窄屏与选中项描述上下并显不覆盖） */
const PERMISSIONS_FOOTER_NOTE = '即刻生效于后续工具调用';

/**
 * 将 host 注入的审批策略串拆为两行（审批策略行 + 来源/预设行——B8 承接 on-request 泳道自报 ⑨）：
 * - 已含显式换行 → 按行拆分并去空行；
 * - 含 ` · 来源：` 或 ` · 预设 ` → 在首个该分隔位拆成两行（100 列宽下全段无截断）；
 * - 其余单段形 → 原样单行；空串 → 空集。
 */
export function splitApprovalLines(approvalLine: string): readonly string[] {
  const trimmed = approvalLine.trim();
  if (trimmed === '') return [];
  if (trimmed.includes('\n')) {
    return trimmed
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  }
  const sourceIdx = trimmed.indexOf(' · 来源：');
  const presetIdx = trimmed.indexOf(' · 预设 ');
  const splitAt =
    sourceIdx >= 0 && presetIdx >= 0 ? Math.min(sourceIdx, presetIdx) : sourceIdx >= 0 ? sourceIdx : presetIdx;
  if (splitAt >= 0) {
    const first = trimmed.slice(0, splitAt).trim();
    const second = trimmed.slice(splitAt + ' · '.length).trim();
    return [first, second].filter((line) => line.length > 0);
  }
  return [trimmed];
}

/** 审批策略与来源/预设双行渲染件（非条目——经 `stackedSideContent` 落于清单之下、页脚之上） */
class ApprovalSummaryRenderable implements Renderable {
  constructor(private readonly lines: readonly string[]) {}

  measure(): number {
    return this.lines.length;
  }

  render(buffer: CellBuffer, region: Region): void {
    if (region.width <= 0 || region.height <= 0) return;
    for (let i = 0; i < this.lines.length && i < region.height; i++) {
      buffer.writeText(region.row + i, region.col, ellipsize(this.lines[i]!, region.width), DIM_STYLE);
    }
  }
}

/**
 * 统一权限弹层（建在 `ListSelectionView` Panel 面之上；实现 `SurfaceView`）。
 */
export class PermissionsPicker implements SurfaceView {
  private readonly entries: readonly PermissionTierEntry[];
  private readonly onSelect: (mode: string) => void;
  private readonly onExit: () => void;
  private readonly list: ListSelectionView;
  /** 退出闭锁（选定与取消两路共闭——竞发防御位） */
  private exited = false;
  /** `q` 退出键覆写完成态（同步 `ViewStack` 自动弹栈状态） */
  private completionOverride: ViewCompletion | null = null;
  onClosed?: () => void;

  constructor(options: PermissionsPickerOptions) {
    this.entries = options.entries;
    this.onSelect = options.onSelect;
    this.onExit = options.onExit;
    const items: SelectionItem[] = options.entries.map((entry) => ({
      name: entry.mode,
      description: entry.detail,
      isCurrent: options.current !== undefined && entry.mode === options.current,
    }));
    const currentIdx =
      options.current !== undefined ? options.entries.findIndex((e) => e.mode === options.current) : -1;
    const approvalLines = splitApprovalLines(options.approvalLine);
    this.list = new ListSelectionView({
      title: PERMISSIONS_PICKER_TITLE,
      subtitle: options.entries.length === 0 ? '无条目' : undefined,
      items,
      initialSelectedIndex: currentIdx >= 0 ? currentIdx : 0,
      theme: options.theme ?? DEFAULT_THEME,
      surface: 'panel',
      searchMode: 'none',
      autoNumberShortcuts: true,
      hideNumberingOverNine: true,
      descriptionLayout: { selectedBelowWhenNarrow: 24 },
      stackedSideContent: approvalLines.length > 0 ? new ApprovalSummaryRenderable(approvalLines) : undefined,
      footerNote: options.entries.length > 0 ? PERMISSIONS_FOOTER_NOTE : undefined,
      footerHint: options.entries.length > 0 ? PERMISSIONS_FOOTER_HINT : EMPTY_FOOTER_HINT,
      emptyMessage: '（无条目）',
      onSelect: (_item, index) => {
        if (this.exited) return;
        const chosen = this.entries[index]?.mode;
        this.exit(); // 先收层再回调（append + 回执 + danger 确认闸归装配闭包）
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
