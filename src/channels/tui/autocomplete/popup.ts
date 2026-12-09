/**
 * 补全弹层件（07 §4.1 引擎节件 6 + R29 / R38 / R44 / R45 / R46 / R48 / R49 / R51 / R52 / R54）：
 *
 * - **按源分三形与固定视口（R44）**：
 *   - `@` 源（`source === 'mention'`）：定高 17 行全件（`MAX_VISIBLE_ITEMS + 9`：
 *     标题两行 + 标签行 + 查询回显行 + 上下溢出位 + 8 行列表 + 键位行；渲染先清屏、
 *     四铬行 inset 2 列；高 < 4 只画条目行；极短高走 `pickerAreas` 降级序）；
 *   - `/` 源（`source === 'command'`，含命令名与参数段）：纯条目行形不加铬饰，支持
 *     描述按词换行与 70% 压起列（R46）；
 *   - `$` 源（`source === 'skill'`）：条目行 + 上下溢出位 + 底行键位，量高
 *     `clamp(1, 条目数, 8) + 3`；
 * - **`@` 三标签与两列行形（R45）**：无修饰 `←`/`→`（光标仍在 `@` token 内）循环切
 *   「全部结果 / 仅文件 / 插件」；跨查询保持、关层重开复位；极窄保活动标签可读（左 `‹`
 *   宽 ≥ 5、右 `›` 宽 ≥ 7）；条目行 = 文件名 + dim 父目录两列（主列宽封顶 `(内容宽−2)/2`）
 *   + 行尾 6 宽左对齐类型标签（`Plugin` accent / `Skill ` dim / `Task  ` 青 / `File  ` 青 /
 *   `Dir   ` 默认色，恒保留）；
 * - **命令弹层 70% 压起列与描述按词换行（R46）**：`descCol = min(4 + maxLabelW, floor(宽×0.7))`，
 *   超长 label 在 `descCol − 2` 处省略号收口、描述照显并走引擎 `wrapText` 按词换行，续行
 *   对齐 `descCol`，`measure(width)` 按换行实高计且列表总行帽 8；
 * - **热更新按身份保选中（R48）**：同弹层内刷新按 `replacement` 保持选中项与滚动窗；
 * - **空态与等待态（R51）**：`pending: true` 且空集首行「加载中…」（dim + italic），非空
 *   而在途不显加载行，落定后空显「无匹配」；
 * - **`@` 选中图片直贴钩（R52）**：`onApply?.(item, result) === true` 跳过文本代换；
 * - **命令弹层 `/` 键接受高亮项（R54）**：命令名段有选中项时无修饰 `/`（text/key 双轨）
 *   等同 Tab 补全并收层不派发（不含 `/skills` Tab 即派发例外）；参数段与空态穿透；
 * - **技能补全尾空格与标点律（R49）**：`$` 技能提及行尾补 `$name `，紧跟空白或标点不补空格。
 */
import type { CellBuffer, CellStyle, InputEvent, Region, Renderable } from '../../engine/index.js';
import { ansiColor, ellipsize, splitGraphemes, stringWidth, wrapText } from '../../engine/index.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import type { EditorModel } from '../editor/editor-model.js';
import { hintLine } from '../keys/hint.js';
import { listActionOf } from '../keys/list-nav.js';
import type { AutocompleteItem, AutocompleteItemKind, AutocompleteResult, AutocompleteSource } from './provider.js';
import { subsequenceMatchRanges } from './fuzzy.js';
import { pickerAreas } from './picker-layout.js';
import { tokenAtCursor } from './token.js';
import { activeRowStyleOf, activeSecondaryStyleOf, CURSOR_MARK, paintSelectionRow } from '../panels/panel-chrome.js';

/** 弹层可见条目帽（弹层族一致律 8 行——超出窗口滚动跟随高亮） */
const MAX_VISIBLE_ITEMS = 8;

/** `@` 统一提及弹层固定视口高度（R44——codex POPUP_HEIGHT = MAX_POPUP_ROWS + 9 = 17） */
export const MENTION_POPUP_HEIGHT = MAX_VISIBLE_ITEMS + 9;

/** 未选中行首缩进（两空格——选中行同占 2 列的 `› ` 沟槽，列算不变） */
const ROW_INDENT = '  ';

/** 选中行首前缀（R29/spec-34：`› ` 沟槽——CURSOR_MARK 单源） */
const ACTIVE_PREFIX = `${CURSOR_MARK} `;

/** desc 起列 70% 压起列帽系数（R46——对标 codex selection_popup_common.rs:152-153） */
const DESC_RIGHT_RATIO = 0.7;

/** 空态 / 等待态行样式（dim + italic——「无匹配」/「加载中…」弱反馈） */
const EMPTY_STYLE: Readonly<CellStyle> = Object.freeze({ dim: true, italic: true });

/** desc 段常态样式（dim——选中行改走 activeSecondaryStyle） */
const DETAIL_STYLE: Readonly<CellStyle> = Object.freeze({ dim: true });

/** 命中字符样式（未选中行 per-char bold，不着色） */
const HIT_STYLE: Readonly<CellStyle> = Object.freeze({ bold: true });

/** 标题行粗体样式 */
const TITLE_STYLE: Readonly<CellStyle> = Object.freeze({ bold: true });

/** 青色类型标签（File / Task——ANSI 6 cyan，对标 codex MentionType::File/Task cyan） */
const CYAN_TAG_STYLE: Readonly<CellStyle> = Object.freeze({ fg: ansiColor(6) });

/** `@` 统一弹层 6 宽类型标签文案（R45——对标 codex mentions_v2/candidate.rs:45-53，左对齐 6 列） */
const MENTION_TAG_WIDTH = 6;
const MENTION_TAG_LABELS: Readonly<Record<AutocompleteItemKind, string>> = Object.freeze({
  plugin: 'Plugin',
  skill: 'Skill ',
  task: 'Task  ',
  file: 'File  ',
  dir: 'Dir   ',
});

/** `@` 统一弹层三过滤标签模式（R45——对标 codex SearchMode） */
export type MentionTabMode = 'all' | 'files' | 'plugins';

const MENTION_TABS: readonly { readonly mode: MentionTabMode; readonly label: string }[] = Object.freeze([
  { mode: 'all', label: '全部结果' },
  { mode: 'files', label: '仅文件' },
  { mode: 'plugins', label: '插件' },
]);

/** 技能补全后视为紧跟标点、不补尾空格的字符集（R49） */
const SKILL_TRAILING_PUNCT_RE = /^[\s,.;:!?)\]}>，。、；：！？）】》」』]/;

/** 推导弹层源形态（兼容旧夹具缺省 source 位——按 route 推导单源） */
function sourceOf(result: AutocompleteResult): AutocompleteSource {
  if (result.source !== undefined) return result.source;
  if (result.route === 'mention') return 'mention';
  if (result.route === 'skill') return 'skill';
  return 'command';
}

/** 过滤标签页接受谓词（R45——all 全收 / files 仅文件与目录 / plugins 仅插件与技能） */
function tabAccepts(mode: MentionTabMode, item: AutocompleteItem): boolean {
  if (mode === 'all') return true;
  if (mode === 'files') return item.kind === 'file' || item.kind === 'dir';
  return item.kind === 'plugin' || item.kind === 'skill';
}

/** 弹层件：三源分形渲染 + 键面路由 + 模型代换原语调用 */
export class AutocompletePopup implements Renderable {
  private result: AutocompleteResult | null = null;
  /**
   * 结果锚（2026-12-09——陈旧判定行面 + 文本面）：结果落位时的**发查行**与该行代换区间内的
   * 稿面原文。结果只对其发查 token 行的落位时文本有效——
   * - 其后同位不同文（提交清稿后重敲等长稿 / undo / 史目召回 / 粘贴整替）即陈旧；
   * - 发查后光标已离开 token 行即陈旧（同文异行亦陈旧——只认 token 行）。
   * `resultStale` 据此对拍；随每次 applyResult 落位滚动（applyResult 成对写——结果在场
   * 即锚在场；弹层自有收层位〔applySelection / R52 直贴〕只清 result，锚随之不被读）。
   */
  private anchor: { readonly line: number; readonly text: string } | null = null;
  private activeIndex = 0;
  private windowStart = 0;
  /** `@` 弹层过滤标签态（R45——同弹层内跨查询保持、关层重开复位） */
  private mentionTab: MentionTabMode = 'all';
  private readonly model: EditorModel;
  /** 被拒 / 已完成令牌身份记忆（escape 粘滞 + R38 应用后防同 token 重开） */
  private dismissed: { readonly line: number; readonly start: number; readonly text: string } | null = null;
  /** 选中行主段样式（panel-chrome activeRowStyleOf 单源；setTheme 重建） */
  private activeStyle: Readonly<CellStyle> = activeRowStyleOf(DEFAULT_THEME);
  /** 选中行次级段样式（activeSecondaryStyleOf 单源；setTheme 重建） */
  private activeSecondaryStyle: Readonly<CellStyle> = activeSecondaryStyleOf(DEFAULT_THEME);
  /** 主题 accent 样式（Plugin 标签与溢出箭头着色；setTheme 重建） */
  private accentStyle: Readonly<CellStyle> =
    DEFAULT_THEME.accent === undefined ? Object.freeze({}) : Object.freeze({ fg: DEFAULT_THEME.accent });
  /** escape 关层通知（backend 接线 autocompleteCompleter.cancel） */
  onDismiss?: () => void;
  /** Tab 即派发回调（R25 ① 例外：`/skills` Tab 直接派发） */
  onTabDispatch?: () => void;
  /** 命令弹层 Enter 即派发回调（R38：命令名段 Enter 补全并执行） */
  onEnterDispatch?: () => void;
  /**
   * 应用前拦截钩（R52——`@` 选中图片文件直贴）：返回 true 表示宿主已消费本次应用
   * （例如读图入暂存并插占位行），弹层跳过文本代换；返回 false 回退文本代换。
   */
  onApply?: (item: AutocompleteItem, result: AutocompleteResult) => boolean;
  /**
   * 文本代换完成通知钩（R63——记录已应用提及类别，供编辑器着 accent）：
   * 仅在常规文本代换完成后回调（`onApply` 拦截路不触发）。
   */
  onApplied?: (item: AutocompleteItem, result: AutocompleteResult) => void;

  constructor(model: EditorModel) {
    this.model = model;
  }

  /** 主题换装（OSC 11 probe 裁定后 backend 注入——选中形与 accent 样式重建） */
  setTheme(theme: ResolvedTheme): void {
    this.activeStyle = activeRowStyleOf(theme);
    this.activeSecondaryStyle = activeSecondaryStyleOf(theme);
    this.accentStyle = theme.accent === undefined ? Object.freeze({}) : Object.freeze({ fg: theme.accent });
  }

  /** 弹层在场态（无补全不显） */
  get visible(): boolean {
    return this.result !== null;
  }

  /** 高亮下标（测试观测面——针对当前可见条目集） */
  get activeItemIndex(): number {
    return this.activeIndex;
  }

  /** 当前 `@` 过滤标签（测试观测面） */
  get currentMentionTab(): MentionTabMode {
    return this.mentionTab;
  }

  /** 当前过滤后的可见条目集（`@` 源经标签过滤，余源直出） */
  private visibleItems(result: AutocompleteResult | null = this.result): readonly AutocompleteItem[] {
    if (result === null) return [];
    if (sourceOf(result) !== 'mention') return result.items;
    if (this.mentionTab === 'all') return result.items;
    return result.items.filter((item) => tabAccepts(this.mentionTab, item));
  }

  /**
   * 结果落位（backend 调度器 onResult 注入）：
   * - escape / 应用后同 token 续关门（dismissed）；
   * - R51 等待态：若当前同源同起点已有非空条目，新到的空 `pending: true` 保留既有条目不闪空；
   * - R45 标签态：同 `@` 弹层内跨查询保持，关层或换源复位 `'all'`；
   * - R48 热更新保选中：同弹层刷新按 `replacement` 身份保持高亮下标与滚动窗。
   */
  applyResult(result: AutocompleteResult | null): void {
    if (this.dismissed !== null) {
      const live = this.dismissedTokenLive();
      if (result !== null && live) return; // 同 token 交付丢弃——弹层保持关
      if (!live) this.dismissed = null; // 断链清忆（token 变更或消失）
    }
    if (result === null) {
      this.result = null;
      this.anchor = null;
      this.activeIndex = 0;
      this.windowStart = 0;
      this.mentionTab = 'all';
      return;
    }

    const prev = this.result;
    const nextSource = sourceOf(result);
    const sameSession = prev !== null && sourceOf(prev) === nextSource;
    if (!sameSession) {
      this.mentionTab = 'all'; // 重开或换源——标签复位
    }

    // R51 等待态保非空：同源同起点已有非空条目时，在途空占位不抹成「加载中…」
    const effectiveResult: AutocompleteResult =
      result.pending === true &&
      result.items.length === 0 &&
      sameSession &&
      prev.items.length > 0 &&
      prev.replaceStart === result.replaceStart
        ? { ...result, items: prev.items }
        : result;

    // R48 热更新按条目身份（replacement）保选中
    const prevSelectedIdentity = sameSession ? this.visibleItems(prev)[this.activeIndex]?.replacement : undefined;
    this.result = effectiveResult;
    // 锚随每次落位滚动（R51 等待态合并 / R48 热更新同此——锚 = 本次结果发查行的区间现文）
    this.anchor = this.anchorOf(effectiveResult);
    const nextVisible = this.visibleItems(effectiveResult);
    if (prevSelectedIdentity !== undefined && nextVisible.length > 0) {
      const found = nextVisible.findIndex((item) => item.replacement === prevSelectedIdentity);
      if (found >= 0) {
        this.activeIndex = found;
        this.clampWindow(nextVisible.length, MAX_VISIBLE_ITEMS);
        return;
      }
    }
    this.activeIndex = 0;
    this.windowStart = 0;
  }

  /** 被拒身份现势对拍（tokenAtCursor 真源与 dismissed 三元组全等判定） */
  private dismissedTokenLive(): boolean {
    const d = this.dismissed;
    if (d === null) return false;
    const cursor = this.model.getCursor();
    const line = this.model.getLines()[cursor.line] ?? '';
    const token = tokenAtCursor(line, cursor.col);
    return token !== null && cursor.line === d.line && token.start === d.start && token.text === d.text;
  }

  /**
   * 光标是否仍在当前 `@` token 内（R45 ←/→ 切标签前提）：
   * 仅当光标位于当前 `@` 提及 token 的区间 `[replaceStart, replaceEnd]` 且该处
   * token 仍以 `@` 起头时成立；光标已移出 token 时 ←/→ 穿透归编辑键面。
   */
  private cursorInsideMentionToken(): boolean {
    const result = this.result;
    if (result === null || sourceOf(result) !== 'mention') return false;
    const cursor = this.model.getCursor();
    const line = this.model.getLines()[cursor.line] ?? '';
    if (cursor.col < result.replaceStart || cursor.col > line.length) return false;
    // 光标恰在 @ token 区间内（含移动回 token 中段或停在 token 尾）
    const token = tokenAtCursor(line, Math.max(cursor.col, result.replaceStart + 1));
    if (token === null) return false;
    if (cursor.col < result.replaceStart) return false;
    // 光标退到 @ 之前或越过 token 尾（空白后）均不算在 token 内
    const afterStart = line.slice(result.replaceStart);
    let tokenEnd = result.replaceStart;
    let quote: string | null = null;
    for (let i = 0; i < afterStart.length; i++) {
      const ch = afterStart[i]!;
      if (quote !== null) {
        if (ch === quote) quote = null;
        tokenEnd++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        tokenEnd++;
        continue;
      }
      if (ch === ' ' || ch === '\t') break;
      tokenEnd++;
    }
    return line[result.replaceStart] === '@' && cursor.col > result.replaceStart && cursor.col <= tokenEnd;
  }

  /**
   * 量高（R44 三源分形 + R46 命令弹层按换行计高）：
   * - 不在场 → 0；
   * - `@` 源 → 恒 17（`MENTION_POPUP_HEIGHT`）；
   * - `$` 源 → `clamp(1, 条目数, 8) + 3`（条目行 + 上下溢出位 + 键位行）；
   * - `/` 源 → 空条目 1，非空按描述换行后实际行数累加、封顶 `MAX_VISIBLE_ITEMS`（8）。
   */
  measure(width: number): number {
    if (this.result === null) return 0;
    const source = sourceOf(this.result);
    if (source === 'mention') return MENTION_POPUP_HEIGHT;
    const items = this.visibleItems();
    if (source === 'skill') {
      return Math.max(1, Math.min(items.length, MAX_VISIBLE_ITEMS)) + 3;
    }
    if (items.length === 0) return 1;
    const safeW = Math.max(1, width);
    const { descCol, descWidth } = this.computeCommandColumns(items, safeW);
    let totalLines = 0;
    const limit = Math.min(items.length, MAX_VISIBLE_ITEMS);
    for (let i = 0; i < limit; i++) {
      const item = items[i]!;
      const secondary = item.secondary ?? item.detail;
      const lines =
        descWidth > 0 && secondary !== undefined && secondary !== ''
          ? wrapText(secondary, descWidth, { hangingIndent: false }).length
          : 1;
      totalLines += Math.max(1, lines);
      if (totalLines >= MAX_VISIBLE_ITEMS) return MAX_VISIBLE_ITEMS;
    }
    void descCol;
    return Math.max(1, Math.min(totalLines, MAX_VISIBLE_ITEMS));
  }

  /** 落位：先清屏再按源分三形渲染 */
  render(buffer: CellBuffer, region: Region): void {
    if (this.result === null || region.height <= 0 || region.width <= 0) return;
    // 全件先清屏（覆盖下层网格文字——补全弹层不吃底色）
    for (let r = 0; r < region.height; r++) {
      for (let c = 0; c < region.width; c++) {
        buffer.setCell(region.row + r, region.col + c, ' ');
      }
    }
    const source = sourceOf(this.result);
    if (source === 'mention') {
      this.renderMentionPopup(buffer, region);
      return;
    }
    if (source === 'skill') {
      this.renderSkillPopup(buffer, region);
      return;
    }
    this.renderCommandPopup(buffer, region);
  }

  /* ---------------- R44 / R45：`@` 统一提及弹层（17 行全件 + 紧凑降级） ---------------- */

  private renderMentionPopup(buffer: CellBuffer, region: Region): void {
    const result = this.result!;
    const items = this.visibleItems(result);
    const emptyText = result.pending === true ? '加载中…' : '无匹配';

    // 极短高（< 4 行）：只画条目行（R44——对标 codex mentions_v2/render.rs:52-55）
    if (region.height < 4) {
      this.renderMentionRows(buffer, region, items, emptyText);
      return;
    }

    // 底部 1 行键位行 + 上方走 pickerAreas 降级分配
    const contentH = region.height - 1;
    const areas = pickerAreas(contentH, {
      header: 2,
      headerGap: 1,
      tabs: 1,
      search: 1,
      rows: MAX_VISIBLE_ITEMS,
      side: 0,
    });
    const insetCol = region.col + Math.min(2, region.width);
    const insetWidth = Math.max(0, region.width - 4);
    let y = region.row;

    // 1. 头部两行（标题 bold + 副标题 dim——高不足时自动让副标题）
    if (areas.header > 0 && insetWidth > 0) {
      buffer.writeText(y, insetCol, ellipsize('提及', insetWidth), TITLE_STYLE);
      if (areas.header >= 2) {
        buffer.writeText(y + 1, insetCol, ellipsize('文件、目录、插件与技能', insetWidth), DETAIL_STYLE);
      }
    }
    y += areas.header + areas.headerGap;

    // 2. 标签行（R45——极窄保活动标签可读 + 左右溢出符）
    if (areas.tabs > 0 && insetWidth > 0) {
      this.renderMentionTabBar(buffer, y, insetCol, insetWidth);
    }
    y += areas.tabs + areas.tabGap;

    // 3. 查询回显行（空查询显示提示语，dim）
    if (areas.search > 0 && insetWidth > 0) {
      const qText = result.query === '' ? '输入关键词筛选提及' : result.query;
      buffer.writeText(y, insetCol, ellipsize(qText, insetWidth), DETAIL_STYLE);
    }
    y += areas.search;

    // 4. 上溢出位 + 列表区 + 下溢出位
    const aboveRow = y;
    y += areas.indicatorAbove;
    const listRegion: Region = { row: y, col: region.col, width: region.width, height: areas.rows };
    const { hasAbove, hasBelow } = this.renderMentionRows(buffer, listRegion, items, emptyText);
    y += areas.rows;
    const belowRow = y;
    if (areas.indicatorAbove > 0 && hasAbove) {
      buffer.writeText(aboveRow, region.col, '↑', this.accentStyle);
    }
    if (areas.indicatorBelow > 0 && hasBelow) {
      buffer.writeText(belowRow, region.col, '↓', this.accentStyle);
    }

    // 5. 底行键位提示（inset 2 列——hintLine 单源，§4.4 话术律）
    if (insetWidth > 0) {
      const footer = hintLine('enter/tab 插入', 'esc 关闭', '↑↓ 选择', '←→ 筛选');
      buffer.writeText(region.row + region.height - 1, insetCol, ellipsize(footer, insetWidth), DETAIL_STYLE);
    }
  }

  /**
   * 过滤标签栏渲染（R45——对标 codex selection_tabs.rs:42-108 render_filled_tab_bar）：
   * 从活动标签向两侧贪心扩展；极窄优先保活动标签可读（左 `‹` 宽 ≥ 5、右 `›` 宽 ≥ 7）。
   */
  private renderMentionTabBar(buffer: CellBuffer, row: number, col: number, width: number): void {
    const activeIdx = Math.max(
      0,
      MENTION_TABS.findIndex((t) => t.mode === this.mentionTab),
    );
    const widths = MENTION_TABS.map((t) => stringWidth(t.label) + 2); // 左右各垫 1 空格
    const occupied = (start: number, end: number): number => {
      let sum = 0;
      for (let i = start; i < end; i++) sum += widths[i]!;
      sum += end - start - 1; // 标签间 1 空格
      if (start > 0) sum += 2; // 左 `‹ `
      if (end < MENTION_TABS.length) sum += 2; // 右 ` ›`
      return sum;
    };
    let start = activeIdx;
    let end = activeIdx + 1;
    while (start > 0 && occupied(start - 1, end) <= width) start--;
    while (end < MENTION_TABS.length && occupied(start, end + 1) <= width) end++;

    const showLeft = start > 0 && width >= 5;
    const showRight = end < MENTION_TABS.length && width >= 7;
    let x = col;
    if (showLeft) {
      buffer.writeText(row, x, '‹', DETAIL_STYLE);
      x += 2;
    }
    const rightBound = col + width - (showRight ? 2 : 0);
    for (let i = start; i < end; i++) {
      const avail = Math.max(0, rightBound - x);
      const tabW = Math.min(widths[i]!, avail);
      if (tabW <= 0) break;
      const text = ellipsize(` ${MENTION_TABS[i]!.label} `, tabW);
      buffer.writeText(row, x, text, i === activeIdx ? this.activeStyle : DETAIL_STYLE);
      x += tabW + 1;
    }
    if (showRight) {
      buffer.writeText(row, col + width - 1, '›', DETAIL_STYLE);
    }
  }

  /**
   * `@` 弹层条目列表渲染（R45 两列行形 + 行尾 6 宽类型标签左对齐）：
   * - 主列宽 = 全集条目主文本最大宽，封顶 `floor((contentWidth - 2) / 2)`；
   * - 次列父目录 / 描述 dim（选中行走 `activeSecondaryStyle`）；
   * - 行尾 6 宽类型标签（Plugin accent / Skill dim / Task 青 / File 青 / Dir 默认色）恒保留。
   */
  private renderMentionRows(
    buffer: CellBuffer,
    region: Region,
    items: readonly AutocompleteItem[],
    emptyText: string,
  ): { readonly hasAbove: boolean; readonly hasBelow: boolean } {
    if (region.height <= 0 || region.width <= 0) return { hasAbove: false, hasBelow: false };
    if (items.length === 0) {
      buffer.writeText(region.row, region.col, ellipsize(`${ROW_INDENT}${emptyText}`, region.width), EMPTY_STYLE);
      return { hasAbove: false, hasBelow: false };
    }
    const visibleCount = Math.min(MAX_VISIBLE_ITEMS, items.length, region.height);
    this.clampWindow(items.length, visibleCount);
    const maxPrimary = Math.max(...items.map((item) => stringWidth(item.label)));
    for (let offset = 0; offset < visibleCount; offset++) {
      const idx = this.windowStart + offset;
      const item = items[idx]!;
      const row = region.row + offset;
      const active = idx === this.activeIndex;
      const kind = item.kind;
      const hasTag = kind !== undefined && region.width >= MENTION_TAG_WIDTH + 2;
      // 内容区宽：扣左沟槽 2 列与（若有）右标签 6 列 + 标签前 2 空格（codex render.rs:213-214）
      const contentWidth = Math.max(0, region.width - ROW_INDENT.length - (hasTag ? MENTION_TAG_WIDTH + 2 : 0));
      const primaryCap = Math.min(maxPrimary, Math.floor(Math.max(0, contentWidth - 2) / 2));
      const secondary = item.secondary ?? item.detail;
      const hasSecondary = secondary !== undefined && secondary !== '';
      // 甲 N1：极窄宽（contentWidth <= 2 或 primaryCap === 0）放弃次列，保留主列文件名省略
      const showSecondary = hasSecondary && contentWidth > 2 && primaryCap > 0;

      if (active) {
        paintSelectionRow(buffer, row, region.col, region.width, this.activeStyle);
        buffer.writeText(row, region.col, ACTIVE_PREFIX, this.activeStyle);
      } else {
        buffer.writeText(row, region.col, ROW_INDENT);
      }

      if (contentWidth > 0) {
        const primaryWidth = showSecondary ? primaryCap : contentWidth;
        if (primaryWidth > 0) {
          if (active) {
            buffer.writeText(
              row,
              region.col + ROW_INDENT.length,
              ellipsize(item.label, primaryWidth),
              this.activeStyle,
            );
          } else {
            this.writeLabelSegmentWithHits(buffer, row, region.col + ROW_INDENT.length, item.label, primaryWidth);
          }
        }
        if (showSecondary) {
          const secCol = region.col + ROW_INDENT.length + primaryCap + 2;
          const secWidth = Math.max(0, contentWidth - primaryCap - 2);
          if (secWidth > 0) {
            buffer.writeText(
              row,
              secCol,
              ellipsize(secondary, secWidth),
              active ? this.activeSecondaryStyle : DETAIL_STYLE,
            );
          }
        }
      }

      // 行尾 6 宽类型标签左对齐（R45——恒保留，描述被挤掉也不让）
      if (hasTag && kind !== undefined) {
        const tagCol = region.col + region.width - MENTION_TAG_WIDTH;
        const tagStyle = active ? this.activeSecondaryStyle : this.mentionTagStyle(kind);
        buffer.writeText(row, tagCol, MENTION_TAG_LABELS[kind], tagStyle);
      }
    }
    return {
      hasAbove: this.windowStart > 0,
      hasBelow: this.windowStart + visibleCount < items.length,
    };
  }

  /** `@` 弹层未选中行类型标签色（R45——codex mentions_v2/candidate.rs:34-41） */
  private mentionTagStyle(kind: AutocompleteItemKind): Readonly<CellStyle> | undefined {
    if (kind === 'plugin') return this.accentStyle;
    if (kind === 'skill') return DETAIL_STYLE;
    if (kind === 'task' || kind === 'file') return CYAN_TAG_STYLE;
    return undefined; // dir = 默认色
  }

  /* ---------------- R44 / R49：`$` 技能弹层（条目行 + 上下溢出位 + 底行键位） ---------------- */

  private renderSkillPopup(buffer: CellBuffer, region: Region): void {
    const result = this.result!;
    const items = this.visibleItems(result);
    const emptyText = result.pending === true ? '加载中…' : '无匹配';

    // 极短高（< 4 行）：只画条目行
    if (region.height < 4) {
      this.renderCommandLikeRows(buffer, region, items, emptyText, false);
      return;
    }

    const listH = Math.min(MAX_VISIBLE_ITEMS, region.height - 3);
    const listRegion: Region = { row: region.row + 1, col: region.col, width: region.width, height: listH };
    const { hasAbove, hasBelow } = this.renderCommandLikeRows(buffer, listRegion, items, emptyText, false);
    if (hasAbove) buffer.writeText(region.row, region.col, '↑', this.accentStyle);
    if (hasBelow) buffer.writeText(region.row + 1 + listH, region.col, '↓', this.accentStyle);

    // 底行键位提示（inset 2 列——hintLine 单源）
    const insetCol = region.col + Math.min(2, region.width);
    const insetWidth = Math.max(0, region.width - 2);
    if (insetWidth > 0) {
      const footer = hintLine('enter 插入', 'esc 关闭');
      buffer.writeText(region.row + region.height - 1, insetCol, ellipsize(footer, insetWidth), DETAIL_STYLE);
    }
  }

  /* ---------------- R44 / R46：`/` 命令与参数弹层（纯条目行 + 70% 压起列 + 描述换行） ---------------- */

  private renderCommandPopup(buffer: CellBuffer, region: Region): void {
    const result = this.result!;
    const items = this.visibleItems(result);
    const emptyText = result.pending === true ? '加载中…' : '无匹配';
    this.renderCommandLikeRows(buffer, region, items, emptyText, true);
  }

  /** 计算命令弹层 desc 起列与可用宽（R46：70% 帽改为压起列、label 省略号收口、描述照显） */
  private computeCommandColumns(
    items: readonly AutocompleteItem[],
    width: number,
  ): { readonly descCol: number; readonly labelMaxW: number; readonly descWidth: number } {
    const maxLabelW = Math.max(...items.map((item) => stringWidth(item.label)));
    const naturalDescCol = ROW_INDENT.length + maxLabelW + 2;
    const maxAutoDescCol = Math.max(ROW_INDENT.length + 1, Math.floor(width * DESC_RIGHT_RATIO));
    const descCol = Math.min(naturalDescCol, maxAutoDescCol);
    // 极窄窗（如 width=2）无描述列可留时退化为 label 独占全宽
    if (descCol >= width || width <= ROW_INDENT.length + 2) {
      return { descCol: width, labelMaxW: Math.max(0, width - ROW_INDENT.length), descWidth: 0 };
    }
    // 间隔至少 1 列（常规 2 列）；压起列时 label 在 descCol - 2 处省略号收口
    const gap = descCol - ROW_INDENT.length >= 3 ? 2 : 1;
    const labelMaxW = Math.max(0, descCol - ROW_INDENT.length - gap);
    return { descCol, labelMaxW, descWidth: width - descCol };
  }

  /**
   * 渲染命令形 / 技能形条目行（wrapDesc = true 走 R46 按词换行，false 走单行收口）：
   * 返回是否有上下溢出条目（供技能弹层上下溢出位消费）。
   */
  private renderCommandLikeRows(
    buffer: CellBuffer,
    region: Region,
    items: readonly AutocompleteItem[],
    emptyText: string,
    wrapDesc: boolean,
  ): { readonly hasAbove: boolean; readonly hasBelow: boolean } {
    if (region.height <= 0 || region.width <= 0) return { hasAbove: false, hasBelow: false };
    if (items.length === 0) {
      buffer.writeText(region.row, region.col, ellipsize(emptyText, region.width), EMPTY_STYLE);
      return { hasAbove: false, hasBelow: false };
    }
    const maxLines = Math.min(region.height, MAX_VISIBLE_ITEMS);
    const { descCol, labelMaxW, descWidth } = this.computeCommandColumns(items, region.width);

    // 预算每条目的换行描述数组
    const itemDescLines = items.map((item) => {
      const secondary = item.secondary ?? item.detail;
      if (descWidth <= 0 || secondary === undefined || secondary === '') return [] as string[];
      return wrapDesc ? wrapText(secondary, descWidth, { hangingIndent: false }) : [ellipsize(secondary, descWidth)];
    });
    const itemHeights = itemDescLines.map((lines) => Math.max(1, lines.length));

    // 滚动窗夹取：保证 activeIndex 整条在 maxLines 视口内
    if (this.activeIndex < this.windowStart) this.windowStart = this.activeIndex;
    while (this.windowStart < this.activeIndex) {
      let used = 0;
      for (let k = this.windowStart; k <= this.activeIndex; k++) used += itemHeights[k]!;
      if (used <= maxLines) break;
      this.windowStart++;
    }

    let curRow = region.row;
    let renderedCount = 0;
    for (let i = this.windowStart; i < items.length; i++) {
      const remaining = region.row + maxLines - curRow;
      if (remaining <= 0) break;
      const item = items[i]!;
      const active = i === this.activeIndex;
      const descLines = itemDescLines[i]!;
      const rowsForItem = Math.min(Math.max(1, descLines.length), remaining);
      // 只有当条目有描述时 label 才受 labelMaxW 约束；无描述的条目可占满行宽（兼容无 detail 长 label）
      const hasDesc = descLines.length > 0;
      const fullLabelW = hasDesc ? labelMaxW : Math.max(0, region.width - ROW_INDENT.length);

      for (let sub = 0; sub < rowsForItem; sub++) {
        const row = curRow + sub;
        if (active) {
          paintSelectionRow(buffer, row, region.col, region.width, this.activeStyle);
        }
        if (sub === 0) {
          if (active) {
            const full = `${ACTIVE_PREFIX}${item.label}`;
            const maxColW = hasDesc ? ROW_INDENT.length + labelMaxW : region.width;
            buffer.writeText(row, region.col, ellipsize(full, maxColW), this.activeStyle);
          } else {
            buffer.writeText(row, region.col, ROW_INDENT);
            if (fullLabelW > 0) {
              this.writeLabelSegmentWithHits(buffer, row, region.col + ROW_INDENT.length, item.label, fullLabelW);
            }
          }
        }
        const descLine = descLines[sub];
        if (descLine !== undefined && descWidth > 0) {
          buffer.writeText(
            row,
            region.col + descCol,
            ellipsize(descLine, descWidth),
            active ? this.activeSecondaryStyle : DETAIL_STYLE,
          );
        }
      }
      curRow += rowsForItem;
      renderedCount++;
    }
    return {
      hasAbove: this.windowStart > 0,
      hasBelow: this.windowStart + renderedCount < items.length,
    };
  }

  /**
   * 未选中行 label 段落格（命中字符 per-char bold + 字素边界安全——67 轮批注）：
   * 截断 / 空 query / 无命中时整段默认前景；否则按字素切分，命中簇整素 bold。
   */
  private writeLabelSegmentWithHits(buffer: CellBuffer, row: number, col: number, label: string, width: number): void {
    const query = this.result?.query ?? '';
    const positions = stringWidth(label) > width || query === '' ? null : subsequenceMatchRanges(label, query);
    if (positions === null) {
      buffer.writeText(row, col, ellipsize(label, width));
      return;
    }
    const hit = new Set(positions);
    const graphemes = splitGraphemes(label);
    const starts: number[] = [];
    let pos = 0;
    for (const g of graphemes) {
      starts.push(pos);
      pos += g.length;
    }
    const graphemeHit = (i: number): boolean => {
      const from = starts[i]!;
      const to = from + graphemes[i]!.length;
      for (let p = from; p < to; p++) {
        if (hit.has(p)) return true;
      }
      return false;
    };
    let cursor = col;
    let i = 0;
    while (i < graphemes.length) {
      const bold = graphemeHit(i);
      let endAt = i + 1;
      while (endAt < graphemes.length && graphemeHit(endAt) === bold) endAt++;
      const segment = label.slice(starts[i]!, endAt < graphemes.length ? starts[endAt]! : label.length);
      buffer.writeText(row, cursor, segment, bold ? HIT_STYLE : undefined);
      cursor += stringWidth(segment);
      i = endAt;
    }
  }

  /** 事件分发（弹层可见才有意义）：`/`（R54）、`←`/`→`（R45）、↑/↓、enter/tab、escape，其余穿透 */
  handleEvent(event: InputEvent): boolean {
    if (this.result === null) return false; // 不在场不挡键

    // R54 命令弹层 `/` 键接受高亮项（text 轨与 key 轨双支持——只辖命令名段有选中项，不派发）
    const isPlainSlash =
      (event.kind === 'text' && event.text === '/') ||
      (event.kind === 'key' &&
        event.phase !== 'release' &&
        !event.ctrl &&
        !event.alt &&
        !event.shift &&
        !event.meta &&
        event.key === '/');
    if (isPlainSlash) {
      const items = this.visibleItems();
      if (this.result.route !== 'command' || items.length === 0) return false;
      if (this.resultStale()) {
        this.applyResult(null);
        return false;
      }
      // 与 Tab 补全同路但不触发 /skills 的 dispatchOnTab 例外（只补全收层不派发）
      this.applySelection();
      return true;
    }

    if (event.kind !== 'key') return false; // 其余文本 / IME / 粘贴穿透回输入件
    if (event.phase === 'release') return false;
    if (event.alt || event.shift || event.meta) return false; // alt/shift/meta 组合穿透

    // R157 可搜索面守卫：仅 ctrl 导航键与具名键走 listActionOf，保留裸 j/k 等字母穿透给编辑器
    const nav = event.ctrl || event.key.length > 1 ? listActionOf(event) : null;

    // R45 × R157：`@` 弹层消费 move-left / move-right（←/→ 与 ctrl+h/ctrl+l）循环切换三过滤标签
    // （须在空集门前——避免空标签卡死；前提 = 光标仍在 @ token 内）
    if ((nav === 'move-left' || nav === 'move-right') && sourceOf(this.result) === 'mention') {
      if (!this.cursorInsideMentionToken()) return false; // 光标已出 token——穿透归编辑键面
      const idx = MENTION_TABS.findIndex((t) => t.mode === this.mentionTab);
      const nextIdx = (idx + (nav === 'move-right' ? 1 : -1) + MENTION_TABS.length) % MENTION_TABS.length;
      this.mentionTab = MENTION_TABS[nextIdx]!.mode;
      this.activeIndex = 0;
      this.windowStart = 0;
      return true;
    }

    const items = this.visibleItems();
    // 空态 / 等待态（无条目）：↑/↓ / enter / tab 全穿透，仅 escape 收层
    if (items.length === 0 && nav !== 'cancel') return false;
    if (nav === 'move-up') {
      this.moveActive(-1, items.length);
      return true;
    }
    if (nav === 'move-down') {
      this.moveActive(1, items.length);
      return true;
    }
    if (event.ctrl) return false; // 其余 ctrl 组合（如 ctrl+a/ctrl+w/ctrl+enter）穿透回编辑器
    if (event.key === 'enter' || event.key === 'tab') {
      if (this.resultStale()) {
        this.applyResult(null);
        return false;
      }
      const chosen = items[this.activeIndex];
      // 全量输入穿透律：token 已是高亮项 replacement 全文 → enter 穿透回编辑器提交。
      // 例外（R52）：`@` 提及文件项在场 onApply 钩时（图片直贴），先给 onApply 判定——
      // 命中可读图片即直贴并消费；非图片/读失败（false）仍走全量输入穿透提交
      if (event.key === 'enter' && this.selectionAlreadyTyped(items)) {
        if (this.result.route === 'mention' && chosen !== undefined && this.onApply !== undefined) {
          const snapshot = this.result;
          if (this.onApply(chosen, snapshot) === true) {
            this.result = null;
            this.mentionTab = 'all';
            this.dismissed = null;
            return true;
          }
        }
        return false;
      }
      // Tab 即派发例外（R25 ①：`/skills` 等携 dispatchOnTab 位）
      if (event.key === 'tab' && chosen?.dispatchOnTab === true) {
        this.applySelection();
        this.onTabDispatch?.();
        return true;
      }
      // 命令弹层 Enter = 补全并执行（R38）
      if (event.key === 'enter' && this.result.route === 'command') {
        this.applySelection();
        this.onEnterDispatch?.();
        return true;
      }
      this.applySelection();
      return true;
    }
    if (event.key === 'escape') {
      const cursor = this.model.getCursor();
      const line = this.model.getLines()[cursor.line] ?? '';
      const token = tokenAtCursor(line, cursor.col);
      this.dismissed = token === null ? null : { line: cursor.line, start: token.start, text: token.text };
      this.applyResult(null);
      this.onDismiss?.();
      return true;
    }
    return false;
  }

  /** 高亮循环移动 + 窗口跟随 */
  private moveActive(delta: number, count: number): void {
    if (count === 0) return;
    this.activeIndex = (this.activeIndex + delta + count) % count;
    this.clampWindow(count, MAX_VISIBLE_ITEMS);
  }

  /** 窗口夹取单源 */
  private clampWindow(count: number, visibleCount: number): void {
    const cap = Math.max(1, visibleCount);
    const maxStart = Math.max(0, count - cap);
    if (this.windowStart > maxStart) this.windowStart = maxStart;
    if (this.activeIndex < this.windowStart) this.windowStart = this.activeIndex;
    if (this.activeIndex >= this.windowStart + cap) {
      this.windowStart = this.activeIndex - cap + 1;
    }
  }

  /**
   * 应用选中项：
   * - 先收层（`this.result = null` + 标签复位 `'all'`）；
   * - R52 `onApply` 钩返回 true → 宿主已直贴附件，跳过文本代换；
   * - 常规路 → 分隔符律（mention 尾空格 / skill 尾空格遇标点去空格）+ 记 dismissed +
   *   `replaceToken` + 回调 `onApplied`（R63 提及着色登记）。
   */
  private applySelection(): void {
    const result = this.result;
    const items = this.visibleItems(result);
    if (result === null || items.length === 0) return;
    const item = items[this.activeIndex]!;
    this.result = null;
    this.mentionTab = 'all';
    if (this.onApply?.(item, result) === true) {
      this.dismissed = null;
      return;
    }
    const cursor = this.model.getCursor();
    const line = this.model.getLines()[cursor.line] ?? '';
    const replacement = this.separatorAwareReplacement(result, item, line);
    const token = tokenAtCursor(
      line.slice(0, result.replaceStart) + replacement + line.slice(result.replaceEnd),
      result.replaceStart + replacement.length,
    );
    this.dismissed = token === null ? null : { line: cursor.line, start: token.start, text: token.text };
    this.model.replaceToken(cursor.line, result.replaceStart, result.replaceEnd, replacement);
    this.onApplied?.(item, result);
  }

  /**
   * 分隔符律（R38 提及路 + R49 技能路标点去尾空格）：
   * - mention 路：未携尾空白且光标后非空白 → 补一个空格（技能项紧跟标点不补）；
   * - skill 路：未携尾空白且光标后非空白且非标点 → 补一个空格；
   * - command / argument 路：原样。
   */
  private separatorAwareReplacement(result: AutocompleteResult, item: AutocompleteItem, line: string): string {
    if (result.route !== 'mention' && result.route !== 'skill') return item.replacement;
    if (/[ \t]$/.test(item.replacement)) return item.replacement;
    const next = line[result.replaceEnd];
    if (next !== undefined && /\s/.test(next)) return item.replacement;
    // R49：技能补全后紧跟标点去尾空格（`$` 路或 `@` 路中技能项同律）
    if (
      (result.route === 'skill' || item.kind === 'skill') &&
      next !== undefined &&
      SKILL_TRAILING_PUNCT_RE.test(next)
    ) {
      return item.replacement;
    }
    return `${item.replacement} `;
  }

  /** 全量输入判定（尾空白容差） */
  private selectionAlreadyTyped(items: readonly AutocompleteItem[]): boolean {
    const result = this.result;
    if (result === null || items.length === 0) return false;
    const item = items[this.activeIndex]!;
    const line = this.model.getLines()[this.model.getCursor().line];
    if (line === undefined) return false;
    const want = item.replacement.replace(/[ ]+$/, '');
    return line.slice(result.replaceStart, result.replaceEnd) === want;
  }

  /**
   * 结果锚：**发查 token 所在行**（结果携行位 line）的代换区间现文。落位时取——补全调度器
   * 的 request id 错序防护保证「发查后稿面有变即作废迟到交付」，故落位时刻该行即结果计算
   * 时的稿面。
   *
   * 不得取光标现行（2026-12-09 落码冷读乙路 F1 勘正）：异步源（`@` 文件提及恒异步——
   * 冷索引行走期窗口最长）在途期光标可已移至别行（光标移动不触发重发），取光标现行则
   * 锚落别行——回到 token 尾后新鲜结果被判陈旧（Tab / Enter 不代换，Enter 穿透即提交
   * 半截稿），留在别行时别行同位同文反被判新鲜（别行整段被代换）。旧夹具缺 line 位时
   * 退取落位时光标行（兼容形——同步落位下两者同值）。
   */
  private anchorOf(result: AutocompleteResult): { readonly line: number; readonly text: string } {
    const lineNo = result.line ?? this.model.getCursor().line;
    const lineText = this.model.getLines()[lineNo] ?? '';
    return { line: lineNo, text: lineText.slice(result.replaceStart, result.replaceEnd) };
  }

  /**
   * 陈旧判定：result 代换区间对拍光标 token 现区间（兼容邻接 sigil 子区间）+
   * **文本面对拍**（2026-12-09——#117 `/tui` 忙态锁满载 flake 根因）：修前只比位置，
   * 同位不同文（提交清稿后重敲与旧 query 等长的稿——防抖窗内无新结果交付）被判新鲜，
   * Enter 把稿面整段替换成陈旧命令项并派发（用户输入被吞、命令二次执行）。结果只对其
   * 落位时的 token 文本有效：代换区间现文 ≠ 锚文本即陈旧。
   *
   * **行面对拍**（2026-12-09 落码冷读乙路 F1 勘正）：光标已离开发查 token 行即陈旧——
   * 同文异行亦陈旧（只认 token 行；位置 / 文本两面对拍都以光标行文本为基，行不同则
   * 代换坐标整体失效）。行面在前——异行上位置与文本对拍无意义。
   */
  private resultStale(): boolean {
    const result = this.result;
    if (result === null) return false;
    const cursor = this.model.getCursor();
    const anchor = this.anchor;
    if (anchor === null) return true; // 防御位：结果在场而锚缺席（applyResult 成对写——恒不可达）
    if (cursor.line !== anchor.line) return true; // 光标已离开发查 token 行（同文异行亦陈旧）
    const line = this.model.getLines()[cursor.line] ?? '';
    const token = tokenAtCursor(line, cursor.col);
    if (token === null) return true;
    if (line.slice(result.replaceStart, result.replaceEnd) !== anchor.text) return true;
    // 常规形 token.start === result.replaceStart；邻接 sigil（如 @$a）时 replaceStart > token.start
    return token.end !== result.replaceEnd || result.replaceStart < token.start || result.replaceStart >= token.end;
  }
}
