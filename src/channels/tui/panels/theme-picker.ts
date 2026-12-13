/**
 * /theme 主题选择器（B8 迁建 `ListSelectionView` + `sideContent` diff 预览——设计稿 §5.4 / §10 B8；
 * 契约真源 = 07 篇 L211 R165/R166/R168/R169/R171 + L295 R172 + L368 R171）：
 *
 * - **统一组件底座**：建在 `ListSelectionView` Panel 面之上——标题「选择主题」+ 两档宽度自适应
 *   副标题（宽时示 `自定义主题文件可放入 <目录>`、放不下退 `上下移动即时预览`）、`› ` 沟槽 +
 *   整行底色选中形、名称列 ` (current)` 当前项后缀 + 初始预选当前项、自定义条目 ` (自定义)` 后缀、
 *   坏文件条目 `⚠ 坏文件` 诚实标注、`Immediate` 即时搜索（占位 `输入以筛选主题`）、8 行帽与底行提示；
 * - **`sideContent` diff + 角色样例即时预览（R171 / 07 篇 L368）**：
 *   - 宽屏（侧栏 ≥ 44 ∧ 列表 ≥ 40，`sideContentWidth: 'half'`）：右侧并排 8 行代码 diff（行号槽 +
 *     删/增行 + 复用 `markdown/highlight` 与 diff 配色链）+ 5 行角色样例；
 *   - 窄屏（不满足并排守卫）：清单下方堆叠 4 行紧凑 diff（恒含 1 删 1 增）+ 5 行角色样例；
 *   - 高度不足时角色样例先让，diff 样例仍在；光标移动即时随在选条目现算换色；auto / 坏文件诚实
 *     缺席明示；取消路零动作天然恢复；
 * - **独立语法色板维度不立（R172 有意分歧）**：语法着色由 UI 主题色板 `code*` 键派生；
 * - **复制主题名（`ctrl+y`，`secondaryAction`——07 篇 L295 2026-12-04 落码注 / 甲 F1）**：
 *   `onCopy` 在场时条目挂 `secondaryAction: { key: 'ctrl+y' }`（页脚自动拼 `ctrl+y 复制名`），
 *   经 `ListSelectionView` 原生次要动作在空查询与非空查询两态均直达、不退屏面板驻留；`Immediate`
 *   搜索下不拦截任何裸字符（`q` / `c` 均完整入查询），退出走 `esc` / `ctrl+c`；
 * - **双模式贴底设置面板**：声明 `presentation(): 'inline'` + `fixedSlot(): 'settings-panel'`
 *   （双转录模式统一入底部视图栈占编辑器槽位、草稿保留、不切备用屏、不抓鼠标；窄窗描述
 *   采用 `SelectedBelowWhenNarrow{24}` 落至列表底部说明位，页脚优先级让位保住 `enter` /
 *   `ctrl+y` / `esc`）。
 */
import type { CellBuffer, CellStyle, ColorValue, InputEvent, Region, Renderable } from '../../engine/index.js';
import { DIM_STYLE, ellipsize, stringWidth, truncateToWidth } from '../../engine/index.js';
import type { HintSegment } from '../keys/hint.js';
import { highlight, tokenStyle } from '../markdown/highlight/index.js';
import { ListSelectionView, sideBySideLayoutWidths, type SelectionItem } from '../surface/list-selection-view.js';
import type { SurfaceView, ViewCompletion, ViewFixedSlot, ViewPresentation } from '../surface/types.js';
import { overlayBoard } from '../theme/custom.js';
import { builtinPalette, DEFAULT_THEME, resolveTheme, type ResolvedTheme } from '../theme/index.js';
import type { PartialSemanticPalette } from '../theme/semantic.js';
import { headStyleOf } from './panel-chrome.js';
import { handlePickerWheel, SETTINGS_PANEL_SLOT } from './picker-surface.js';

/** 主题条目（装配位合成：内置三档 + themes/ 目录文件名） */
export interface ThemePickEntry {
  /** 主题名（'auto' | 'dark' | 'light' | 自定义名——settings `theme` 键值） */
  readonly name: string;
  /** 行说明（描述列——auto 探测语义 / 内置板名 / 自定义文件形） */
  readonly detail: string;
  /** 坏文件标注（自定义板解析失败——⚠ 呈现；选定走装配位 warn 回退） */
  readonly broken: boolean;
  /** 是否来自 themes/ 目录的自定义主题（可选——true 时名称后缀 ` (自定义)`） */
  readonly isCustom?: boolean;
  /** 语义色样段（纯函数 `swatchOf` 透传位） */
  readonly swatch?: readonly ColorValue[];
  /** 自定义板覆盖表（装配位注入——`previewThemeOf` / `swatchOf` 现算单源） */
  readonly overlay?: PartialSemanticPalette;
}

/** 主题选择器装配选项 */
export interface ThemePickerOptions {
  /** 条目快照（字典序由装配保证——本件原样呈现） */
  readonly entries: readonly ThemePickEntry[];
  /** 当前档名（` (current)` 标记与初始预选判据——backend 观测位现取注入） */
  readonly current: string;
  /** 选定回调（主题名——先收层再回调） */
  readonly onSelect: (name: string) => void;
  readonly sessionId: string;
  readonly onExit: () => void;
  /**
   * 打断柄——R26 选择器族 ctrl+c 改退出选择器后本键面不再消费（保留供装配面零改接线）。
   */
  readonly onInterrupt?: (sessionId: string) => void;
  readonly onQuit?: () => void;
  /**
   * 复制主题名（56 轮件 3 + 07 篇 L295 2026-12-04 落码注——`ctrl+y` 复制在选主题名）：
   * 不退屏面板驻留；缺席时 `ctrl+y` 不作复制、底行提示不含复制段。
   */
  readonly onCopy?: (name: string) => void;
  /** 自定义主题目录展示路径（可选——副标题两档帧宽屏档文案源，如 `~/.berry-agent/themes/`） */
  readonly themesDir?: string;
  /** 主题（缺省 DEFAULT_THEME；主会话装配位注入 `this.theme`） */
  readonly theme?: ResolvedTheme;
}

/** 坏文件标记（⚠ + 短语——描述前缀） */
const BROKEN_MARK = '⚠ 坏文件';
/** 宽屏并排侧栏最小宽（R171 / Codex `WIDE_PREVIEW_MIN_WIDTH`） */
const WIDE_PREVIEW_MIN_WIDTH = 44;
/** 副标题窄屏回退短文（R172） */
const FALLBACK_SUBTITLE = '上下移动即时预览';
/** 自定义主题后缀（R172 / 07 篇 L295） */
const CUSTOM_SUFFIX = ' (自定义)';
/** 标题样式（bold） */
const TITLE_STYLE: Readonly<CellStyle> = Object.freeze({ bold: true });

/** 代码 diff 样例行 */
interface PreviewDiffRow {
  readonly lineNo: number;
  readonly kind: 'context' | 'removed' | 'added';
  readonly code: string;
}

/** 宽屏 8 行代码 diff 样例（R171——混合上下文、删行与增行） */
const WIDE_DIFF_ROWS: readonly PreviewDiffRow[] = Object.freeze([
  { lineNo: 31, kind: 'context', code: 'function summarize(users: User[]): string {' },
  { lineNo: 32, kind: 'removed', code: '  const active = users.filter((u) => u.active).length;' },
  { lineNo: 32, kind: 'added', code: '  const active = users.filter((u) => u.isActive()).length;' },
  { lineNo: 33, kind: 'context', code: '  const names = users.map((u) => u.name).slice(0, 3);' },
  { lineNo: 34, kind: 'removed', code: '  return `${active}: ${names.join(", ")}`;' },
  { lineNo: 34, kind: 'added', code: '  return `${active} active: ${names.join(", ")}`;' },
  { lineNo: 35, kind: 'added', code: '  // keep output compact' },
  { lineNo: 36, kind: 'context', code: '}' },
]);

/** 窄屏 4 行紧凑 diff 样例（R171——恒含 1 删 1 增） */
const NARROW_DIFF_ROWS: readonly PreviewDiffRow[] = Object.freeze([
  { lineNo: 12, kind: 'context', code: 'function greet(name: string): string {' },
  { lineNo: 13, kind: 'removed', code: '  return "Hello, " + name;' },
  { lineNo: 13, kind: 'added', code: '  return `Hello, ${name}!`;' },
  { lineNo: 14, kind: 'context', code: '}' },
]);

/** 角色样例固定行数（5 行——保留 berry 特色角色样例段） */
const ROLE_SAMPLE_COUNT = 5;

/** 页脚键位提示（非空表——Immediate 搜索下退出走 esc / ctrl+c，不抢裸 q；enter / esc 标记 essential） */
const THEME_FOOTER_HINT: readonly HintSegment[] = Object.freeze([
  { keys: '↑↓', label: '移动' },
  { keys: 'enter', label: '选定（立即生效并保存）', priority: 'essential' },
  { keys: 'esc', label: '返回', priority: 'essential' },
]);

/** 页脚键位提示（空表） */
const EMPTY_FOOTER_HINT: readonly HintSegment[] = Object.freeze([
  { keys: 'esc', label: '返回', priority: 'essential' },
]);

/** 复制名次要动作定义（R169 / 07 篇 L295 2026-12-04 落码注：ctrl+y 在 Immediate 搜索两态均直达；窄窗先保住） */
const COPY_NAME_ACTION = Object.freeze({
  key: 'ctrl+y',
  hint: Object.freeze([{ keys: 'ctrl+y', label: '复制名', priority: 'essential' as const }]),
});

/** 内置主题名集 */
const BUILTIN_THEME_NAMES = new Set(['auto', 'dark', 'light']);

/** 判自定义条目（优先显式 `isCustom`，兼容未传该位的既有夹具） */
function isCustomEntry(entry: ThemePickEntry): boolean {
  if (entry.isCustom !== undefined) return entry.isCustom;
  return !BUILTIN_THEME_NAMES.has(entry.name) && (entry.overlay !== undefined || entry.detail.includes('自定义'));
}

/**
 * 条目预览主题取值（48 轮件 C 样例区即时预览——纯函数，测试直锁）：dark/
 * light 内置板 resolve 管线现算；自定义完好档 overlay 在场时 dark 基板合成
 * 后同管线现算；auto（探测依赖）/ 坏文件 / 未注入自定义板 → null 诚实缺席。
 */
export function previewThemeOf(
  entry: ThemePickEntry,
  depth: ResolvedTheme['depth'] = DEFAULT_THEME.depth,
): ResolvedTheme | null {
  if (entry.broken) return null;
  if (entry.name === 'dark' || entry.name === 'light') {
    return resolveTheme(builtinPalette(entry.name), depth);
  }
  if (entry.overlay !== undefined) {
    return resolveTheme(overlayBoard(builtinPalette('dark'), entry.overlay), depth);
  }
  return null;
}

/**
 * 条目色样段取值（纯函数——保留既有公开导出与单测锁）：装配位注入值优先；
 * resolve 腿单源经 previewThemeOf。
 */
export function swatchOf(
  entry: ThemePickEntry,
  depth: ResolvedTheme['depth'] = DEFAULT_THEME.depth,
): readonly ColorValue[] | null {
  if (entry.broken) return null;
  if (entry.swatch !== undefined) return entry.swatch;
  const resolved = previewThemeOf(entry, depth);
  return resolved !== null
    ? [resolved.accent, resolved.success, resolved.error, resolved.warning, resolved.secondary].filter(
        (color): color is ColorValue => color !== undefined,
      )
    : null;
}

/** 历史 user 块底色带色样（R83——单格：带色为底、回退前景为字） */
export interface BandSwatch {
  readonly bg: ColorValue;
  readonly fg: ColorValue | undefined;
}

/**
 * 条目历史 user 块底色带色样（R83——纯函数，保留既有公开导出与单测锁）。
 */
export function bandSwatchOf(
  entry: ThemePickEntry,
  depth: ResolvedTheme['depth'] = DEFAULT_THEME.depth,
): BandSwatch | null {
  if (entry.broken) return null;
  const resolved = previewThemeOf(entry, depth);
  if (resolved === null || resolved.historyPromptBg === undefined) return null;
  return { bg: resolved.historyPromptBg, fg: resolved.userMessageText };
}

/** 渲染单行代码 diff（行号槽 + 符号 + 语法高亮 + diff 背景带——复用 R08 词法器与 R115 diff 色键） */
function renderDiffLine(
  buffer: CellBuffer,
  row: number,
  col: number,
  width: number,
  entry: PreviewDiffRow,
  lineNoWidth: number,
  theme: ResolvedTheme,
): void {
  if (width <= 0) return;
  const bg = entry.kind === 'added' ? theme.diffAddedBg : entry.kind === 'removed' ? theme.diffRemovedBg : undefined;
  if (bg !== undefined) {
    buffer.writeText(row, col, ' '.repeat(width), { bg });
  }
  let c = col;
  const rightEdge = col + width;
  const writeSeg = (text: string, style: CellStyle | undefined): void => {
    const remain = rightEdge - c;
    if (remain <= 0 || text === '') return;
    const clipped = stringWidth(text) <= remain ? text : remain <= 1 ? '…' : `${truncateToWidth(text, remain - 1)}…`;
    const merged: CellStyle | undefined = bg !== undefined ? { ...(style ?? {}), bg } : style;
    buffer.writeText(row, c, clipped, merged);
    c += stringWidth(clipped);
  };

  // 行号槽 + 删/增/上下文符号
  const noStr = String(entry.lineNo).padStart(lineNoWidth, ' ');
  writeSeg(`${noStr} `, DIM_STYLE);
  const sign = entry.kind === 'added' ? '+' : entry.kind === 'removed' ? '-' : ' ';
  const signStyle: CellStyle | undefined =
    entry.kind === 'added' ? { fg: theme.diffAdded } : entry.kind === 'removed' ? { fg: theme.diffRemoved } : DIM_STYLE;
  writeSeg(`${sign} `, signStyle);

  // 代码正文（词法高亮，缺省走 diff 语义前景或正文色）
  const fallbackFg =
    entry.kind === 'added'
      ? bg === undefined
        ? theme.diffAdded
        : theme.text
      : entry.kind === 'removed'
        ? bg === undefined
          ? theme.diffRemoved
          : theme.text
        : theme.text;
  const tokens = highlight(entry.code, 'ts');
  if (tokens === null) {
    writeSeg(entry.code, fallbackFg !== undefined ? { fg: fallbackFg } : undefined);
    return;
  }
  for (const token of tokens) {
    if (token.text === '') continue;
    const fg = token.type === 'plain' ? fallbackFg : (tokenStyle(token.type, theme).fg ?? fallbackFg);
    writeSeg(token.text, fg !== undefined ? { fg } : undefined);
  }
}

/** 渲染 5 行静态角色样例（berry 特色保留——逐段按剩余宽度 … 收口） */
function renderRoleSamples(
  buffer: CellBuffer,
  startRow: number,
  col: number,
  width: number,
  maxRows: number,
  theme: ResolvedTheme,
): void {
  const sampleLines: readonly (readonly (readonly [string, ColorValue | undefined])[])[] = [
    [
      ['› ', theme.accent],
      ['帮我把这段代码重构一下', theme.text],
    ],
    [['已重构完成，改动 3 处', theme.text]],
    [
      ['const ', theme.codeKeyword],
      ['name = ', theme.text],
      ['"berry-agent"', theme.codeString],
    ],
    [
      ['✓ 已完成', theme.success],
      ['  ', undefined],
      ['✗ 已失败', theme.error],
    ],
    [['⋯ 次要信息示例', theme.secondary]],
  ];
  for (let i = 0; i < sampleLines.length && i < maxRows; i++) {
    let c = col;
    for (const [text, fg] of sampleLines[i]!) {
      const remain = width - (c - col);
      if (remain <= 0) break;
      const seg = stringWidth(text) <= remain ? text : remain <= 1 ? '…' : `${truncateToWidth(text, remain - 1)}…`;
      buffer.writeText(startRow + i, c, seg, fg !== undefined ? { fg } : undefined);
      c += stringWidth(seg);
    }
  }
}

/** 主题预览渲染件（宽屏并排 8 行 diff + 5 行角色样例 / 窄屏堆叠 4 行 diff + 5 行角色样例；矮窗先让角色样例） */
class ThemePreviewRenderable implements Renderable {
  constructor(
    private readonly getEntry: () => ThemePickEntry | undefined,
    private readonly baseTheme: ResolvedTheme,
    private readonly mode: 'wide' | 'narrow',
  ) {}

  private get diffRows(): readonly PreviewDiffRow[] {
    return this.mode === 'wide' ? WIDE_DIFF_ROWS : NARROW_DIFF_ROWS;
  }

  measure(): number {
    if (this.getEntry() === undefined) return 0;
    // 标签 1 + diff 行（宽 8 / 窄 4）+ 角色样例 5
    return 1 + this.diffRows.length + ROLE_SAMPLE_COUNT;
  }

  render(buffer: CellBuffer, region: Region): void {
    if (region.width <= 0 || region.height <= 0) return;
    const entry = this.getEntry();
    if (entry === undefined) return;

    const preview = previewThemeOf(entry, this.baseTheme.depth);
    const theme = preview ?? this.baseTheme;
    const diffRows = this.diffRows;
    const lineNoWidth = String(diffRows[diffRows.length - 1]!.lineNo).length;

    let y = region.row;
    const endRow = region.row + region.height;

    // 高度不足优先保 diff 样例（角色样例先让，极矮时标签也让位以保 1 删 1 增可见）
    const showLabel = region.height >= diffRows.length + 1;
    if (showLabel && y < endRow) {
      const absentReason = entry.broken ? '坏文件' : entry.detail;
      const label = preview !== null ? `预览 · ${entry.name}` : `预览缺席 · ${absentReason}`;
      buffer.writeText(
        y,
        region.col,
        ellipsize(label, region.width),
        preview !== null ? headStyleOf(preview) : DIM_STYLE,
      );
      y += 1;
    }

    // diff 行：极矮（放不下完整 diff 集）时优先取含 1 删 1 增的片段，保证 - 与 + 在场
    const availForDiff = endRow - y;
    const chosenDiff =
      availForDiff >= diffRows.length
        ? diffRows
        : availForDiff >= 2
          ? diffRows.slice(1, 1 + availForDiff) // 下标 1=removed, 2=added，恒含 1 删 1 增
          : diffRows.slice(1, 1 + Math.max(0, availForDiff));

    for (const row of chosenDiff) {
      if (y >= endRow) break;
      renderDiffLine(buffer, y, region.col, region.width, row, lineNoWidth, theme);
      y += 1;
    }

    // 角色样例 5 行：仅在完整放下或尚有余高（且完整 diff 已落位）时绘制——高 10 矮窗先让角色样例
    const remainForRole = endRow - y;
    if (remainForRole >= ROLE_SAMPLE_COUNT) {
      renderRoleSamples(buffer, y, region.col, region.width, ROLE_SAMPLE_COUNT, theme);
    }
  }
}

/** 主题选择器两档宽度自适应头（R172：宽时示目录路径，放不下退 `上下移动即时预览`） */
class ThemePickerHeader implements Renderable {
  constructor(
    private readonly themesDir: string | undefined,
    private readonly isEmpty: boolean,
  ) {}

  private subtitleFor(width: number): string {
    if (this.isEmpty) return '无条目';
    if (this.themesDir !== undefined) {
      const side = sideBySideLayoutWidths(width, 'half', WIDE_PREVIEW_MIN_WIDTH);
      const avail = side !== null ? side.listWidth : width;
      const full = `自定义主题文件可放入 ${this.themesDir}`;
      if (stringWidth(full) <= avail) return full;
    }
    return FALLBACK_SUBTITLE;
  }

  measure(): number {
    return 2;
  }

  render(buffer: CellBuffer, region: Region): void {
    if (region.width <= 0 || region.height <= 0) return;
    const side = sideBySideLayoutWidths(region.width, 'half', WIDE_PREVIEW_MIN_WIDTH);
    const maxW = side !== null ? side.listWidth : region.width;
    buffer.writeText(region.row, region.col, ellipsize('选择主题', maxW), TITLE_STYLE);
    if (region.height >= 2) {
      buffer.writeText(region.row + 1, region.col, ellipsize(this.subtitleFor(region.width), maxW), DIM_STYLE);
    }
  }
}

/**
 * 主题选择器（建在 `ListSelectionView` Panel 面之上；实现 `SurfaceView`）。
 */
export class ThemePicker implements SurfaceView {
  private readonly entries: readonly ThemePickEntry[];
  private readonly onSelect: (name: string) => void;
  private readonly onExit: () => void;
  private readonly onCopy: ((name: string) => void) | undefined;
  private readonly baseTheme: ResolvedTheme;
  private readonly widePreview: ThemePreviewRenderable;
  private readonly list: ListSelectionView;
  private readonly hasPanelSurface: boolean;
  /** 外硬帽（`setMaxHeight` 注入——与宽屏侧栏量高同步夹取） */
  private maxHeight: number | null = null;
  /** 退出闭锁（选定与取消两路共闭——竞发防御位） */
  private exited = false;
  /** 显式完成态覆写（`Enter` 接受 / `Esc` 取消——配合 `dismissOnSelect: false` 令 `ctrl+y` 复制不退屏） */
  private completionOverride: ViewCompletion | null = null;
  onClosed?: () => void;

  constructor(options: ThemePickerOptions) {
    this.entries = options.entries;
    this.onSelect = options.onSelect;
    this.onExit = options.onExit;
    this.onCopy = options.onCopy;
    this.baseTheme = options.theme ?? DEFAULT_THEME;
    this.hasPanelSurface = this.baseTheme.userMessageBg !== undefined;

    const items: SelectionItem[] = options.entries.map((entry) => {
      const displayName = isCustomEntry(entry) ? `${entry.name}${CUSTOM_SUFFIX}` : entry.name;
      const description = entry.broken ? `${BROKEN_MARK} · ${entry.detail}` : entry.detail;
      return {
        name: displayName,
        description,
        isCurrent: entry.name === options.current,
        searchValue: entry.name,
        secondaryAction: options.onCopy !== undefined ? COPY_NAME_ACTION : undefined,
        // 交由本件按 primary / secondary 分诊收场：Enter 收屏、ctrl+y 复制驻留
        dismissOnSelect: false,
      };
    });

    const currentIdx = options.entries.findIndex((e) => e.name === options.current);
    const getHighlighted = (): ThemePickEntry | undefined => {
      // 仅在 list 尚未构造完成的极早期回落初始预选；list 就位后 0 匹配 selectedIndex === null 诚实返 undefined（甲 F2）
      const idx = this.list === undefined ? (currentIdx >= 0 ? currentIdx : 0) : this.list.selectedIndex;
      return idx === null ? undefined : this.entries[idx];
    };

    this.widePreview = new ThemePreviewRenderable(getHighlighted, this.baseTheme, 'wide');
    const narrowPreview = new ThemePreviewRenderable(getHighlighted, this.baseTheme, 'narrow');

    this.list = new ListSelectionView({
      header: new ThemePickerHeader(options.themesDir, options.entries.length === 0),
      items,
      initialSelectedIndex: currentIdx >= 0 ? currentIdx : 0,
      theme: this.baseTheme,
      surface: 'panel',
      searchMode: 'immediate',
      searchPlaceholder: '输入以筛选主题',
      autoNumberShortcuts: false,
      hideNumberingOverNine: true,
      descriptionLayout: { selectedBelowWhenNarrow: 24 },
      sideContent: options.entries.length > 0 ? this.widePreview : undefined,
      sideContentWidth: 'half',
      sideContentMinWidth: WIDE_PREVIEW_MIN_WIDTH,
      stackedSideContent: options.entries.length > 0 ? narrowPreview : undefined,
      footerHint: options.entries.length > 0 ? THEME_FOOTER_HINT : EMPTY_FOOTER_HINT,
      emptyMessage: options.entries.length === 0 ? '（无条目）' : '无匹配主题',
      onSelect: (_item, index, kind) => {
        if (this.exited) return;
        const entry = this.entries[index];
        if (entry === undefined) return;
        if (kind === 'secondary') {
          this.onCopy?.(entry.name);
          return;
        }
        this.completionOverride = 'accepted';
        this.exit(); // 先收层再选定（换装/持久化归装配闭包）
        this.onSelect(entry.name);
      },
      onCancel: () => {
        this.completionOverride = 'cancelled';
        this.exit();
      },
      onQuit: options.onQuit,
      // ListSelectionView 跨行查重会把全表共享的 `ctrl+y` 复制次要动作判为重复绑定；此处仅抑制共享 `ctrl+y` 的同键提示，其余冲突仍照报
      onConfigError: (message) => {
        if (message.includes('次要动作键 ctrl+y 重复绑定')) return;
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

  completion(): ViewCompletion {
    return this.completionOverride ?? this.list.completion();
  }

  setMaxHeight(maxHeight: number): void {
    this.maxHeight = Math.max(0, Math.floor(maxHeight));
    this.list.setMaxHeight(maxHeight);
  }

  measure(width: number): number {
    const base = this.list.measure(width);
    if (this.entries.length === 0) return base;
    const insetCols = this.hasPanelSurface ? 4 : 0;
    const innerWidth = Math.max(0, width - insetCols);
    const side = sideBySideLayoutWidths(innerWidth, 'half', WIDE_PREVIEW_MIN_WIDTH);
    if (side === null) return base;
    // 宽屏并排态：侧栏共享 contentHeight（扣除 inset 与页脚），量高取列表自然高与侧栏自然高之大者；
    // 0 匹配时预览量高为 0，直接回缩至列表自然高（甲 F2）
    const sideHeight = this.widePreview.measure();
    if (sideHeight === 0) return base;
    const insetRows = this.hasPanelSurface ? 2 : 0;
    // 页脚两位按同宽实算（2026-12-13 冷读第 1 轮清偿）：`SelectedBelowWhenNarrow{24}` 命中时
    // 所选条目描述落底部说明位、与键位提示行上下叠放——页脚 ≥ 2 行；修前硬编码 1 行致量高
    // 少算，侧栏共享内容区被扣掉说明行、角色样例 5 行因余高不足整块丢弃留死白
    const footerRows = this.list.measureFooterRows(width);
    const sideWanted = insetRows + footerRows + sideHeight;
    const wanted = Math.max(base, sideWanted);
    return this.maxHeight === null ? wanted : Math.min(this.maxHeight, wanted);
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
    return this.list.handleEvent(event);
  }

  /** 退出（闭锁——选定与取消单次收口） */
  private exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.onExit();
  }
}
