/**
 * /skills 三项动作菜单与技能级启停开关视图（R50——2026-12-03 TUI 对标 Codex
 * 批 3a 规范先行，07 §4.1 L297 词条批注；终裁 34：三项含完整清单 + settings
 * `skillsDisabled` 持久位）。
 *
 * 两件（均为 OverlayContent 副屏件，承 SkillsViewer / ModelPicker 同基建）：
 * - `SkillsActionMenu`：三项动作菜单——
 *   1. 「技能清单」（描述「提示：$ 可直接打开」）→ 收屏插 `$` 打开技能提及弹层；
 *   2. 「启用·禁用技能」（描述「开启或关闭技能」）→ 打开开关视图（无技能时 notify info「无可用技能」）；
 *   3. 「完整清单」（描述「查看全部技能详情」）→ 打开既有 SkillsViewer（enter 翻档插入 `$name `）；
 * - `SkillsToggleView`：技能级启停开关视图——头两行（「启用·禁用技能」+「技能开或关。更改会自动保存」dim）
 *   + 搜索行（任意可打印字符进搜索、Backspace 删字，Space 专职切换开关）+ 列表行 `› [x] 名称  描述`
 *   + 底行「space/enter 切换 · esc 关闭」；恒全列（含作者侧 disable-model-invocation 隐藏件——
 *   两集分立锁）；space/enter 即时翻转并回调写盘；关闭对比初始态回调三形摘要（无变化不提示）。
 */
import type { CellBuffer, CellStyle, InputEvent, Region } from '../../engine/index.js';
import { DIM_STYLE, ellipsize, splitGraphemes, stringWidth } from '../../engine/index.js';
import { fitLine } from '../row-segments.js';
import type { OverlayContent } from '../overlay/overlay.js';
import { hintLine } from '../keys/hint.js';
import { listActionOf } from '../keys/list-nav.js';
import {
  activeRowStyleOf,
  activeSecondaryStyleOf,
  CURSOR_MARK,
  headStyleOf,
  paintSelectionRow,
  PICKER_HEAD_MARK,
  stepCursorWrap,
} from './panel-chrome.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';

/** 动作菜单项枚举（三项：技能清单 / 启用·禁用技能 / 完整清单） */
export type SkillsMenuAction = 'list' | 'toggle' | 'full';

/** 动作菜单配置 */
export interface SkillsActionMenuOptions {
  readonly onAction: (action: SkillsMenuAction) => void;
  readonly onExit: () => void;
  readonly onQuit?: () => void;
  readonly theme?: ResolvedTheme;
}

/** 开关视图条目（装配位从 registry.list() 投影——恒全列含作者侧隐藏件） */
export interface SkillToggleEntry {
  /** 技能名（标识） */
  readonly name: string;
  /** 呈现名（display_name 优先） */
  readonly displayName: string;
  /** 描述 */
  readonly description: string;
  /** 技能根路径规范化形（settings `skillsDisabled` 持久键锚） */
  readonly baseDir: string;
  /** 初始启用态（true = 未禁用） */
  readonly enabled: boolean;
  /** 作者侧 disable-model-invocation 标记（仅呈现告知，与用户侧启停分立） */
  readonly authorHidden?: boolean;
}

/** 开关视图关闭变化摘要 */
export interface SkillsToggleSummary {
  readonly enabledCount: number;
  readonly disabledCount: number;
}

/**
 * 开关写盘折面（2026-12-09 宿主写盘 I/O 异常收敛律——07 篇 L322 行尾批注）：宿主持久位
 * 写盘 I/O 异常已被不抛包装折面——`reason` 为 errno 映射的用户面因（映射单源在宿主，
 * 不带路径与原始 errno 串）。编排层包装层据此走面板自身收层路后发 error。
 */
export interface SkillsToggleWriteFailure {
  readonly status: 'failed';
  readonly reason: string;
}

/**
 * 开关写盘回执（`onToggle` 返回位——宿主写盘包装面三态的结构化镜像：channels 不 import host）：
 * - `'written'` / `'rejected'`（坏形拒写）：编排层零动作（坏形 warn 由宿主自发、面板留层——不对称登记）；
 * - `{ status: 'failed' }`：编排层走面板自身收层路（摘要行照出）后发 error；
 * - `void`：无写盘动作（宿主无持久位可落）。
 */
export type SkillsToggleWriteResult = 'written' | 'rejected' | SkillsToggleWriteFailure;

/** 开关写盘回执 'failed' 形判别（编排层包装层消费——三态 + void 的窄化单源） */
export function isSkillsToggleWriteFailure(result: SkillsToggleWriteResult | void): result is SkillsToggleWriteFailure {
  return typeof result === 'object';
}

/** 开关视图配置 */
export interface SkillsToggleViewOptions {
  readonly entries: readonly SkillToggleEntry[];
  /** space/enter 切换即回调写盘——返回写盘回执（透传给编排层包装层判定收层，面板自身不解释） */
  readonly onToggle: (baseDir: string, enabled: boolean) => SkillsToggleWriteResult | void;
  /** 关闭时对比初始态回调（含变化计数） */
  readonly onClose?: (summary: SkillsToggleSummary) => void;
  readonly onExit: () => void;
  readonly onQuit?: () => void;
  readonly theme?: ResolvedTheme;
}

const HINT_STYLE: Readonly<CellStyle> = DIM_STYLE;
const EMPTY_STYLE: Readonly<CellStyle> = Object.freeze({ dim: true, italic: true });
const WHEEL_LINES = 3;

const MENU_ITEMS: readonly { readonly action: SkillsMenuAction; readonly title: string; readonly desc: string }[] =
  Object.freeze([
    { action: 'list', title: '技能清单', desc: '提示：$ 可直接打开' },
    { action: 'toggle', title: '启用·禁用技能', desc: '开启或关闭技能' },
    { action: 'full', title: '完整清单', desc: '查看全部技能详情（含来源层与隐藏标记）' },
  ]);

/** 格式化关闭摘要三形（无变化返回 null——调用方不提示） */
export function formatSkillsToggleSummary(summary: SkillsToggleSummary): string | null {
  const { enabledCount, disabledCount } = summary;
  if (enabledCount === 0 && disabledCount === 0) return null;
  if (enabledCount > 0 && disabledCount === 0) return `已启用 ${enabledCount} 个技能`;
  if (enabledCount === 0 && disabledCount > 0) return `已禁用 ${disabledCount} 个技能`;
  return `已启用 ${enabledCount} 个技能，已禁用 ${disabledCount} 个技能`;
}

function asKey(event: InputEvent): (InputEvent & { kind: 'key' }) | null {
  return event.kind === 'key' ? (event as InputEvent & { kind: 'key' }) : null;
}

function isPlainKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/**
 * `/skills` 三项动作菜单（R50）。
 */
export class SkillsActionMenu implements OverlayContent {
  private readonly onAction: (action: SkillsMenuAction) => void;
  private readonly onExit: () => void;
  private readonly onQuit: (() => void) | undefined;
  private cursor = 0;
  private exited = false;
  private readonly headStyle: Readonly<CellStyle>;
  private readonly activeRowStyle: Readonly<CellStyle>;
  private readonly activeSecondaryStyle: Readonly<CellStyle>;

  constructor(options: SkillsActionMenuOptions) {
    this.onAction = options.onAction;
    this.onExit = options.onExit;
    this.onQuit = options.onQuit;
    const theme = options.theme ?? DEFAULT_THEME;
    this.headStyle = headStyleOf(theme);
    this.activeRowStyle = activeRowStyleOf(theme);
    this.activeSecondaryStyle = activeSecondaryStyleOf(theme);
  }

  measure(width: number): number {
    void width;
    // 头 2 行 + 3 项 + 底行提示 1 行 = 6 行
    return 2 + MENU_ITEMS.length + 1;
  }

  render(buffer: CellBuffer, region: Region): void {
    if (region.height < 2 || region.width <= 0) return;
    buffer.writeText(region.row, region.col, fitLine(`${PICKER_HEAD_MARK} 技能`, region.width), this.headStyle);
    if (region.height >= 3) {
      buffer.writeText(region.row + 1, region.col, fitLine('选择操作', region.width), HINT_STYLE);
    }
    const listStart = region.height >= 3 ? 2 : 1;
    const listAvail = Math.max(0, region.height - listStart - 1);
    for (let i = 0; i < Math.min(MENU_ITEMS.length, listAvail); i++) {
      const item = MENU_ITEMS[i]!;
      const row = region.row + listStart + i;
      const selected = i === this.cursor;
      const prefix = selected ? `${CURSOR_MARK} ` : '  ';
      if (selected) paintSelectionRow(buffer, row, region.col, region.width, this.activeRowStyle);
      const titleText = `${prefix}${item.title}  `;
      const left = ellipsize(titleText, region.width);
      buffer.writeText(row, region.col, left, selected ? this.activeRowStyle : undefined);
      const descCol = region.col + Math.min(region.width, 18);
      const descW = region.col + region.width - descCol;
      if (descW > 0) {
        buffer.writeText(row, descCol, ellipsize(item.desc, descW), selected ? this.activeSecondaryStyle : HINT_STYLE);
      }
    }
    buffer.writeText(
      region.row + region.height - 1,
      region.col,
      fitLine(hintLine('↑↓ 移动', 'enter 选定', 'esc 返回'), region.width),
      HINT_STYLE,
    );
  }

  handleEvent(event: InputEvent): boolean {
    const k = asKey(event);
    if (k !== null && k.phase !== 'release') {
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'c') {
        this.exit();
        return true;
      }
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'd') {
        this.exit();
        this.onQuit?.();
        return true;
      }
      // R157：list 域单源导航（↑/↓/ctrl+p/ctrl+n/ctrl+k/ctrl+j/j/k/home/end/enter/esc）
      const nav = listActionOf(k);
      if (nav === 'move-up') {
        this.cursor = stepCursorWrap(this.cursor, -1, MENU_ITEMS.length);
        return true;
      }
      if (nav === 'move-down') {
        this.cursor = stepCursorWrap(this.cursor, 1, MENU_ITEMS.length);
        return true;
      }
      if (nav === 'jump-top') {
        this.cursor = 0;
        return true;
      }
      if (nav === 'jump-bottom') {
        this.cursor = MENU_ITEMS.length - 1;
        return true;
      }
      if (nav === 'accept') {
        const chosen = MENU_ITEMS[this.cursor]!.action;
        this.exit();
        this.onAction(chosen);
        return true;
      }
      if (nav === 'cancel') {
        this.exit();
        return true;
      }
    }
    if (event.kind === 'text') {
      if (event.text === 'k') {
        this.cursor = stepCursorWrap(this.cursor, -1, MENU_ITEMS.length);
        return true;
      }
      if (event.text === 'j') {
        this.cursor = stepCursorWrap(this.cursor, 1, MENU_ITEMS.length);
        return true;
      }
    }
    return true;
  }

  private exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.onExit();
  }
}

/**
 * `/skills` 技能级启停开关视图（R50）。
 */
export class SkillsToggleView implements OverlayContent {
  private readonly items: Array<{
    readonly name: string;
    readonly displayName: string;
    readonly description: string;
    readonly baseDir: string;
    readonly initialEnabled: boolean;
    readonly authorHidden: boolean;
    enabled: boolean;
  }>;
  private readonly onToggle: (baseDir: string, enabled: boolean) => SkillsToggleWriteResult | void;
  private readonly onClose: ((summary: SkillsToggleSummary) => void) | undefined;
  private readonly onExit: () => void;
  private readonly onQuit: (() => void) | undefined;
  private query = '';
  private filteredIndices: number[] = [];
  private cursor = 0;
  private offset = 0;
  private viewportHeight = 1;
  private exited = false;
  private readonly headStyle: Readonly<CellStyle>;
  private readonly activeRowStyle: Readonly<CellStyle>;

  constructor(options: SkillsToggleViewOptions) {
    this.items = options.entries.map((entry) => ({
      name: entry.name,
      displayName: entry.displayName,
      description: entry.description,
      baseDir: entry.baseDir,
      initialEnabled: entry.enabled,
      authorHidden: entry.authorHidden === true,
      enabled: entry.enabled,
    }));
    this.onToggle = options.onToggle;
    this.onClose = options.onClose;
    this.onExit = options.onExit;
    this.onQuit = options.onQuit;
    const theme = options.theme ?? DEFAULT_THEME;
    this.headStyle = headStyleOf(theme);
    this.activeRowStyle = activeRowStyleOf(theme);
    this.applyFilter();
  }

  measure(width: number): number {
    void width;
    // 头 2 行 + 搜索行 1 + 条目区 + 底行提示 1
    return 3 + Math.max(1, this.filteredIndices.length) + 1;
  }

  render(buffer: CellBuffer, region: Region): void {
    if (region.height < 4 || region.width <= 0) return;
    // 头两行（R50 规范定词）
    buffer.writeText(
      region.row,
      region.col,
      fitLine(`${PICKER_HEAD_MARK} 启用·禁用技能`, region.width),
      this.headStyle,
    );
    buffer.writeText(region.row + 1, region.col, fitLine('技能开或关。更改会自动保存', region.width), HINT_STYLE);
    // 搜索行（行 2）
    const searchLine = this.query === '' ? '输入关键词搜索技能' : `搜索：${this.query}`;
    buffer.writeText(
      region.row + 2,
      region.col,
      fitLine(searchLine, region.width),
      this.query === '' ? HINT_STYLE : undefined,
    );

    const viewHeight = Math.max(0, region.height - 4);
    this.viewportHeight = Math.max(1, viewHeight);
    this.clampOffset();
    if (viewHeight > 0) {
      if (this.filteredIndices.length === 0) {
        buffer.writeText(region.row + 3, region.col, fitLine('  无匹配', region.width), EMPTY_STYLE);
      } else {
        for (let i = 0; i < viewHeight; i++) {
          const visibleIdx = this.offset + i;
          if (visibleIdx >= this.filteredIndices.length) break;
          const actualIdx = this.filteredIndices[visibleIdx]!;
          const item = this.items[actualIdx]!;
          const row = region.row + 3 + i;
          const selected = visibleIdx === this.cursor;
          const mark = item.enabled ? '[x]' : '[ ]';
          const prefix = selected ? `${CURSOR_MARK} ` : '  ';
          const hiddenTag = item.authorHidden ? '（隐）' : '';
          const head = `${prefix}${mark} ${item.displayName}${hiddenTag}`;
          if (selected) paintSelectionRow(buffer, row, region.col, region.width, this.activeRowStyle);
          const desc = item.description.replace(/\s+/g, ' ').trim();
          const line = desc !== '' ? `${head}  ${desc}` : head;
          if (selected) {
            buffer.writeText(row, region.col, ellipsize(line, region.width), this.activeRowStyle);
          } else {
            const headCut = ellipsize(head, region.width);
            buffer.writeText(row, region.col, headCut);
            if (desc !== '') {
              // 甲 M5：按显示宽 stringWidth 算描述起列（避免 CJK / （隐）被覆写）
              const descCol = region.col + stringWidth(headCut) + 2;
              const remain = region.col + region.width - descCol;
              if (remain > 0) {
                buffer.writeText(row, descCol, ellipsize(desc, remain), HINT_STYLE);
              }
            }
          }
        }
      }
    }
    buffer.writeText(
      region.row + region.height - 1,
      region.col,
      fitLine(hintLine('space/enter 切换', 'esc 关闭'), region.width),
      HINT_STYLE,
    );
  }

  handleEvent(event: InputEvent): boolean {
    if (event.kind === 'mouse') {
      if (event.phase === 'press' && (event.button === 'wheel-up' || event.button === 'wheel-down')) {
        if (this.filteredIndices.length > 0) {
          this.moveCursor(event.button === 'wheel-up' ? -WHEEL_LINES : WHEEL_LINES);
        }
      }
      return true;
    }
    if (event.kind === 'text') {
      if (event.text === ' ') {
        this.toggleCurrent();
        return true;
      }
      // 任意可打印字符（不含控制符）进搜索
      const printable = event.text.replace(/[\x00-\x1f\x7f]/g, '');
      if (printable.length > 0) {
        this.query += printable;
        this.applyFilter();
      }
      return true;
    }
    const k = asKey(event);
    if (k !== null && k.phase !== 'release') {
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'c') {
        this.closeWithSummary();
        return true;
      }
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'd') {
        this.closeWithSummary();
        this.onQuit?.();
        return true;
      }
      if (isPlainKey(k, 'escape')) {
        this.closeWithSummary();
        return true;
      }
      if (isPlainKey(k, 'backspace')) {
        if (this.query.length > 0) {
          // 甲 N3：按字素切分退格，避免劈断 emoji 代理对留残码
          this.query = splitGraphemes(this.query).slice(0, -1).join('');
          this.applyFilter();
        }
        return true;
      }
      if (isPlainKey(k, 'space') || isPlainKey(k, ' ') || isPlainKey(k, 'enter')) {
        this.toggleCurrent();
        return true;
      }
      if (this.filteredIndices.length > 0) {
        // R157 可搜索面守卫：仅 ctrl 导航键与具名方向/翻页键走 listActionOf，保留裸 j/k 入搜索词
        const nav = k.ctrl || k.key.length > 1 ? listActionOf(k) : null;
        if (nav === 'move-up') {
          this.moveCursor(-1);
          return true;
        }
        if (nav === 'move-down') {
          this.moveCursor(1);
          return true;
        }
        if (nav === 'page-up') {
          this.moveCursor(-this.viewportHeight);
          return true;
        }
        if (nav === 'page-down') {
          this.moveCursor(this.viewportHeight);
          return true;
        }
        if (nav === 'jump-top') {
          this.cursor = 0;
          this.clampOffset();
          return true;
        }
        if (nav === 'jump-bottom') {
          this.cursor = this.filteredIndices.length - 1;
          this.clampOffset();
          return true;
        }
      }
      // key 轨单字符可打印键（部分测试夹具用 key 轨发字母搜索）
      if (!k.ctrl && !k.alt && !k.meta && k.key.length === 1 && k.key >= '!' && k.key <= '~') {
        this.query += k.key;
        this.applyFilter();
        return true;
      }
    }
    return true;
  }

  /**
   * 切换当前高亮项启停态并即时回调写盘（返回写盘回执原样透传——面板不解释：
   * 'failed' 的收层编排归编排层包装层，经 `closeWithSummary()` 走面板自身收层路）
   */
  private toggleCurrent(): void {
    const actualIdx = this.filteredIndices[this.cursor];
    if (actualIdx === undefined) return;
    const item = this.items[actualIdx]!;
    item.enabled = !item.enabled;
    this.onToggle(item.baseDir, item.enabled);
  }

  /** 按搜索词过滤（保留原选中项若仍在过滤集） */
  private applyFilter(): void {
    const prevActual = this.filteredIndices[this.cursor];
    const q = this.query.trim().toLowerCase();
    if (q === '') {
      this.filteredIndices = this.items.map((_, i) => i);
    } else {
      this.filteredIndices = [];
      for (let i = 0; i < this.items.length; i++) {
        const item = this.items[i]!;
        if (
          item.displayName.toLowerCase().includes(q) ||
          item.name.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
        ) {
          this.filteredIndices.push(i);
        }
      }
    }
    if (prevActual !== undefined) {
      const keep = this.filteredIndices.indexOf(prevActual);
      this.cursor = keep >= 0 ? keep : 0;
    } else {
      this.cursor = 0;
    }
    this.clampOffset();
  }

  private moveCursor(delta: number): void {
    this.cursor = Math.max(0, Math.min(this.filteredIndices.length - 1, this.cursor + delta));
    this.clampOffset();
  }

  private clampOffset(): void {
    const maxOffset = Math.max(0, this.filteredIndices.length - this.viewportHeight);
    if (this.offset > maxOffset) this.offset = maxOffset;
    if (this.cursor < this.offset) this.offset = this.cursor;
    else if (this.cursor >= this.offset + this.viewportHeight) {
      this.offset = this.cursor - this.viewportHeight + 1;
    }
  }

  /**
   * 面板自身收层路（公开面——2026-12-09 宿主写盘 I/O 异常收敛律：编排层包装层在写盘折面
   * 'failed' 时调本路收层，摘要行照出）：键面退出键同一体——先 onExit（收层）后摘要回调
   * （对比初始态三形）；幂等（已收层再调 / 再按键零动作）。
   */
  closeWithSummary(): void {
    if (this.exited) return;
    this.exited = true;
    let enabledCount = 0;
    let disabledCount = 0;
    for (const item of this.items) {
      if (item.enabled !== item.initialEnabled) {
        if (item.enabled) enabledCount += 1;
        else disabledCount += 1;
      }
    }
    this.onExit();
    this.onClose?.({ enabledCount, disabledCount });
  }
}
