/**
 * /model 模型选择器（B8 迁建 `ListSelectionView`——设计稿 §5.4 / §10 B8；
 * 契约真源 = 07 篇 L211 R165–R169 + L336 R166/R167）：
 *
 * - **统一组件底座**：建在 `ListSelectionView` Panel 面之上——标题「切换模型」+ 副标题「N 个模型」、
 *   `› ` 沟槽 + 整行底色选中形、provider 分组头行（`── <provider> ──`，不占号、不可停光标）、
 *   名称列 ` (current)` 当前项后缀 + 初始预选当前模型、描述列 `SelectedBelowWhenNarrow{24}`
 *   （窄窗所选描述落页脚说明位并与 `footerNote` 上下并显）、可见行帽随终端高度取
 *   `clamp(floor(行数 × 0.4), 8, 16)` 且在场期随 `resize` 重算（`setViewportRows`——网关渠道
 *   动辄数十个模型，相对固定 8 行的有意偏离）、上下指示位恒预留、整表超 9 项去编号；
 * - **按需搜索 `OnDemand('/')`（R166 / R167）**：未开搜时编号 `1`–`9` 在场可数字直达；按 `/`
 *   激活搜索行并去编号，子串不区分大小写匹配、保留原选中、粘贴走 `normalizePastedQuery`、空结果
 *   Enter 取消、Esc 首次仅退搜索、再按 Esc 关闭面板；
 * - **`s` 仅本会话次要动作（R167 / R169）**：注入 `onSelectSession` 时每条模型行挂次要动作 `s`
 *   （页脚自动拼 `s 仅本会话`），只走 `session/model` 事件、不写 `settings.json` `defaultModel`；
 *   Enter 主动作照常写入默认模型；
 * - **一级选定过渡期口径（07 篇 L336）**：模型 → 思考级别二级子层待 llm 契约扩位「模型支持的
 *   思考档位集」后接入，本批维持一级选定；
 * - **凭证过滤指路（R168）**：可选 `notice` 与 `BERRY_AGENT_MODEL` 逃生口迁入页脚 `footerNote` 位；
 * - **双模式贴底设置面板**：声明 `presentation(): 'inline'` + `fixedSlot(): 'settings-panel'`
 *   （双转录模式统一入底部视图栈占编辑器槽位、草稿保留、不切备用屏、不抓鼠标）。
 */
import type { CellBuffer, InputEvent, Region } from '../../engine/index.js';
import type { HintSegment } from '../keys/hint.js';
import { ListSelectionView, type SelectionItem } from '../surface/list-selection-view.js';
import type { SurfaceView, ViewCompletion, ViewFixedSlot, ViewPresentation } from '../surface/types.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import { handlePickerWheel, isPlainSingleCharEvent, SETTINGS_PANEL_SLOT } from './picker-surface.js';

/** `/model` 可见行帽下限（矮终端兜底——`clamp` 下界） */
export const MODEL_ROWS_CAP_MIN = 8;
/** `/model` 可见行帽上限（高终端封顶——`clamp` 上界） */
export const MODEL_ROWS_CAP_MAX = 16;

/**
 * `/model` 列表可见行帽（2026-12-13 设置选择器贴底化批——07 篇 L337 同日批注）：
 * `clamp(floor(终端行数 × 0.4), 8, 16)`；非有限 / 非正行数视同下限。面板在场期由编排层
 * 经 `setViewportRows` 随 `resize` 重算（纯函数——单测直锁）。
 */
export function modelPickerRowCap(viewportRows: number): number {
  if (!Number.isFinite(viewportRows) || viewportRows <= 0) return MODEL_ROWS_CAP_MIN;
  return Math.min(MODEL_ROWS_CAP_MAX, Math.max(MODEL_ROWS_CAP_MIN, Math.floor(viewportRows * 0.4)));
}

/** 模型条目（装配位从 llmRuntime 目录合成——本件不 import llm） */
export interface ModelPickEntry {
  /** 全形 spec（`provider/model`——onSelect 原样回传；ctrl+p 宇宙同一串） */
  readonly spec: string;
  /** provider id（分组头判据——条目按装配序已排，同 provider 连续） */
  readonly provider: string;
  /** model 裸 id */
  readonly model: string;
  /** 条目描述（可选——R165/R167：上下文窗 / 思考支持 / 自定义渠道 baseUrl 短形，装配位合成） */
  readonly description?: string;
}

/** 模型选择器装配选项 */
export interface ModelPickerOptions {
  /** 条目快照（装配序——本件原样呈现） */
  readonly entries: readonly ModelPickEntry[];
  /** 当前模型 spec（` (current)` 标记与初始预选判据；undefined = 诚实无锚） */
  readonly current: string | undefined;
  /** 主选定回调（spec 全形——先收层再回调；写会话事件 + 持久化 defaultModel 归装配闭包） */
  readonly onSelect: (spec: string) => void;
  /** 次要选定回调（`s` 键——仅本会话，只写 `session/model` 事件、不写 settings `defaultModel`） */
  readonly onSelectSession?: (spec: string) => void;
  readonly sessionId: string;
  readonly onExit: () => void;
  /**
   * 打断柄——R26 选择器族 ctrl+c 改退出选择器后本键面不再消费（保留供装配面零改接线）。
   */
  readonly onInterrupt?: (sessionId: string) => void;
  readonly onQuit?: () => void;
  /** 主题（缺省 DEFAULT_THEME；主会话装配位注入 `this.theme`） */
  readonly theme?: ResolvedTheme;
  /**
   * 过滤宇宙指路（可选——ux-4 翻档，R168 迁入页脚 note 位）：在场时拼入逃生口提示
   * `BERRY_AGENT_MODEL 可设全量` 呈现于页脚 note 位；缺席时不占 note 行。
   */
  readonly notice?: string;
  /**
   * 终端总行数（可选——可见行帽 `modelPickerRowCap` 的输入；缺席时沿组件缺省 8 行帽）。
   * 面板在场期由编排层经 `setViewportRows` 随 `resize` 重算。
   */
  readonly viewportRows?: number;
}

/** 含次要动作 `s` 时的基座页脚（选中行自动拼接 `s 仅本会话`；enter / esc 标记 essential——窄窗优先级整段让位先保住） */
const MODEL_FOOTER_WITH_SESSION: readonly HintSegment[] = Object.freeze([
  { keys: '↑↓', label: '移动' },
  { keys: 'enter', label: '选定（记为默认）', priority: 'essential' },
  { keys: '/', label: '搜索' },
  { keys: 'esc', label: '返回', priority: 'essential' },
]);

/** 仅主选定时的页脚（未注入 `onSelectSession`——键面诚实不含 `s`） */
const MODEL_FOOTER_PRIMARY_ONLY: readonly HintSegment[] = Object.freeze([
  { keys: '↑↓', label: '移动' },
  { keys: 'enter', label: '选定', priority: 'essential' },
  { keys: '/', label: '搜索' },
  { keys: 'q/esc', label: '返回', priority: 'essential' },
]);

/** 按需搜索态页脚 */
const MODEL_SEARCH_FOOTER: readonly HintSegment[] = Object.freeze([
  { keys: '↑↓', label: '移动' },
  { keys: 'enter', label: '选定', priority: 'essential' },
  { keys: 'esc', label: '退出搜索', priority: 'essential' },
]);

/** 次要动作 `s` 定义（R167——仅本会话；提示段 essential——窄窗不吞关键次要动作） */
const SESSION_ONLY_ACTION = Object.freeze({
  key: 's',
  hint: Object.freeze([{ keys: 's', label: '仅本会话', priority: 'essential' as const }]),
});

/**
 * 模型选择器（建在 `ListSelectionView` Panel 面之上；实现 `SurfaceView`）。
 */
export class ModelPicker implements SurfaceView {
  private readonly onSelect: (spec: string) => void;
  private readonly onSelectSession: ((spec: string) => void) | undefined;
  private readonly onExit: () => void;
  /** 展开行下标 → 原模型条目映射（组头行对应 undefined） */
  private readonly rowEntries: readonly (ModelPickEntry | undefined)[];
  private readonly list: ListSelectionView;
  /** 退出闭锁（选定与取消两路共闭——竞发防御位） */
  private exited = false;
  /** `q` 退出键覆写完成态（同步 `ViewStack` 自动弹栈状态） */
  private completionOverride: ViewCompletion | null = null;
  onClosed?: () => void;

  constructor(options: ModelPickerOptions) {
    this.onSelect = options.onSelect;
    this.onSelectSession = options.onSelectSession;
    this.onExit = options.onExit;

    const items: SelectionItem[] = [];
    const rowEntries: (ModelPickEntry | undefined)[] = [];
    let lastProvider: string | undefined;
    let currentIdx = -1;
    let firstItemIdx = -1;

    for (const entry of options.entries) {
      if (entry.provider !== lastProvider) {
        items.push({ name: `── ${entry.provider} ──`, sectionHeader: true });
        rowEntries.push(undefined);
        lastProvider = entry.provider;
      }
      const idx = items.length;
      if (firstItemIdx < 0) firstItemIdx = idx;
      const isCurrent = options.current !== undefined && entry.spec === options.current;
      if (isCurrent && currentIdx < 0) currentIdx = idx;
      items.push({
        name: entry.spec,
        description: entry.description ?? entry.model,
        isCurrent,
        searchValue: entry.spec,
        secondaryAction: options.onSelectSession !== undefined ? SESSION_ONLY_ACTION : undefined,
        searchFooterHint: MODEL_SEARCH_FOOTER,
      });
      rowEntries.push(entry);
    }

    this.rowEntries = rowEntries;
    const footerNote = options.notice !== undefined ? `${options.notice}（BERRY_AGENT_MODEL 可设全量）` : undefined;

    this.list = new ListSelectionView({
      title: '切换模型',
      subtitle: `${options.entries.length} 个模型`,
      items,
      initialSelectedIndex: currentIdx >= 0 ? currentIdx : firstItemIdx >= 0 ? firstItemIdx : 0,
      theme: options.theme ?? DEFAULT_THEME,
      surface: 'panel',
      searchMode: { onDemand: '/' },
      searchPlaceholder: '输入以筛选模型',
      autoNumberShortcuts: true,
      hideNumberingOverNine: true,
      descriptionLayout: { selectedBelowWhenNarrow: 24 },
      ...(options.viewportRows !== undefined ? { maxVisibleRows: modelPickerRowCap(options.viewportRows) } : {}),
      footerNote,
      footerHint: options.onSelectSession !== undefined ? MODEL_FOOTER_WITH_SESSION : MODEL_FOOTER_PRIMARY_ONLY,
      emptyMessage: '无匹配模型',
      onSelect: (_item, index, kind) => {
        if (this.exited) return;
        const entry = this.rowEntries[index];
        if (entry === undefined) return;
        this.exit(); // 先收层再回调（件族同序律）
        if (kind === 'secondary' && this.onSelectSession !== undefined) {
          this.onSelectSession(entry.spec);
        } else {
          this.onSelect(entry.spec);
        }
      },
      onCancel: () => {
        this.exit();
      },
      onQuit: options.onQuit,
      // ListSelectionView 跨行查重会把全表共享的 `s` 次要动作判为重复绑定；此处仅抑制共享 `s` 的同键提示，其余冲突仍照报
      onConfigError: (message) => {
        if (message.includes('次要动作键 s 重复绑定')) return;
        console.warn(message);
      },
    });
  }

  presentation(): ViewPresentation {
    return 'inline';
  }

  fixedSlot(): ViewFixedSlot {
    return SETTINGS_PANEL_SLOT;
  }

  /** 终端行数同步（编排层每帧量高前注入——行帽随新几何即时收敛，`resize` 在场期动态重算） */
  setViewportRows(rows: number): void {
    this.list.setMaxVisibleRows(modelPickerRowCap(rows));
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
    // 非搜索激活态下 `q` 为退出捷键；进入 `/` 按需搜索态后 `q` 归查询输入
    if (!this.list.searchFieldVisible && isPlainSingleCharEvent(event, 'q')) {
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
