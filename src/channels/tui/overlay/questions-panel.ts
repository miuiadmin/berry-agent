/**
 * 多问题提问面板（`QuestionsPanel`——07 篇 §4.3 L415，R141 / R143；对偶 Codex
 * `tui/src/bottom_pane/request_user_input/mod.rs` 与 `layout.rs`）。
 *
 * 屏幕模型无关的呈现组件（实现 `SurfaceView`）：
 * - 呈现形声明 `presentation(): 'inline'`——inline 模式走主屏固定区 `overlay` 段
 *   （零 1049 往返，与 `SelectPanel` / `ConfirmPanel` 同律），owned 模式入底部区
 *   视图栈替换 composer（主草稿全程不动）；
 * - 独立内联备注编辑态：每题自持备注文本与光标位置，不触碰主编辑器草稿；
 * - 未答二次确认（R143）：末题 Enter 且未答数 > 0 时以统一选择列表
 *   `ListSelectionView` 承载两值确认（「继续——带 N 个未答提交」「返回——回到首个未答题」）；
 * - 段序与矮视口让位序（对偶 `layout.rs:19-60`）：进度行 → 问句行（bold 折行）→
 *   选项区（两列 + 悬挂缩进对齐标签列，不截断长标签）→ 备注行 → 页脚行（`keyText`
 *   单源取键名、R84 两段着色）；高度受限时按「问句先截保 1 行选项 → 选项窗收缩 →
 *   页脚让位」逐级让位，`measure()` 与 `render()` 共享同一布局函数。
 *
 * 键面（与规范 L415 / R143 有意分歧对齐）：
 * - 数字 `1`–`9` 直选普通项即提交并前进（选中 `isOther` 末项进备注）；
 * - `↑`/`↓`/`j`/`k` 环绕移动选项；`space` 选中不前进；`backspace`/`delete` 清除选中；
 * - `ctrl+p`/`ctrl+n`/`pageup`/`pagedown`（全局）及 options 态 `←`/`→`/`h`/`l` 环绕切题；
 * - `tab` 进出备注行；选中 `isOther` 末项按 `enter` 不直提而进备注行；
 * - `esc`：确认态退回原题；备注区在场/非空时首击只清备注（有选项题退回选项态），
 *   二次（或无备注时）整组取消收 `{}`、run 不中断（R143 有意分歧）；
 * - `ctrl+c`（`onInterruptKey`，R26 ②）：备注非空首击只清备注面板维持 `active`
 *   （不触发 run 中断）；备注空或选项态取消整组收 `{}`，由路由层发中断。
 */
import type { CellBuffer, CellStyle, InputEvent, Region } from '../../engine/index.js';
import {
  sanitizeDisplayText,
  splitGraphemes,
  stringWidth,
  truncateToWidth,
  wrapGraphemes,
  wrapText,
} from '../../engine/index.js';
import type { UiQuestion, UiQuestionAnswer, UiQuestionsResult } from '../../../contracts/index.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import { Keymap } from '../keys/registry.js';
import { displayLabel, styledHintSpans, type HintSegment, type HintStyleEnv } from '../keys/hint.js';
import { activeRowStyleOf, activeSecondaryStyleOf, moreHint, paintSelectionRow } from '../panels/panel-chrome.js';
import { DEFAULT_MAX_VISIBLE_ROWS, ListSelectionView } from '../surface/list-selection-view.js';
import type { SurfaceView, ViewCompletion, ViewPresentation } from '../surface/types.js';

/** `isOther` 自动追加末项主标签（07 篇 L415 R141——对偶 Codex `OTHER_OPTION_LABEL`） */
export const OTHER_OPTION_LABEL = '以上都不是';

/** `isOther` 自动追加末项次级说明（07 篇 L415 R141——对偶 Codex `OTHER_OPTION_DESCRIPTION`） */
const OTHER_OPTION_DESCRIPTION = '可在备注中说明（tab）';

/** 有选项题备注占位文（07 篇 L415——对偶 Codex `NOTES_PLACEHOLDER`） */
const NOTES_PLACEHOLDER = '添加备注';

/** 无选项自由文本题占位文（对偶 Codex `ANSWER_PLACEHOLDER`） */
const ANSWER_PLACEHOLDER = '输入回答（可选）';

/** menu surface inset（与 SelectPanel / ListSelectionView 同值：上1/下1/左2/右2） */
const SURFACE_INSET_V = 1;
const SURFACE_INSET_H = 2;

/** 说明 / 次级段样式（dim） */
const DIM_STYLE: Readonly<CellStyle> = Object.freeze({ dim: true });

/** 问句粗体样式 */
const QUESTION_STYLE: Readonly<CellStyle> = Object.freeze({ bold: true });

/** 单题交互状态 */
interface QuestionAnswerState {
  /** 当前高亮选项下标（无选项或已清除时为 null） */
  selectedIdx: number | null;
  /** 是否已显式确认作答（Enter / Space / 数字直选置 true；上下移动或清除置 false） */
  answerCommitted: boolean;
  /** 备注输入区是否展开（无选项题恒按可见处理） */
  notesVisible: boolean;
  /** 本题备注草稿原文 */
  noteText: string;
  /** 备注草稿字素光标位（0..graphemes.length） */
  noteCursor: number;
  /** 选项滚动窗顶（选项下标） */
  scrollTop: number;
}

/** 渲染选项行结构（主段 + 可选次级说明段） */
interface QuestionOptionRow {
  readonly prefix: string;
  readonly label: string;
  readonly description?: string;
  /** `isOther` 行以「 · 」直接拼接说明，确保帧面稳定含「N. 以上都不是 · 可在备注中说明（tab）」 */
  readonly inlineSeparator?: string;
}

/** 带样式类文本片 */
interface OptionSpan {
  readonly text: string;
  readonly kind: 'primary' | 'secondary';
}

/** 面板布局切片结果（measure 与 render 共用单源） */
interface QuestionsLayout {
  readonly insetV: number;
  readonly insetH: number;
  readonly contentWidth: number;
  readonly progressRows: number;
  readonly questionLines: readonly string[];
  readonly optionsRows: number;
  readonly notesRows: number;
  readonly footerRows: number;
  readonly totalHeight: number;
}

/** `QuestionsPanel` 构造选项 */
export interface QuestionsPanelOptions {
  /** 问题组（至少 1 题；空组构造后首帧提示无问题） */
  readonly questions: readonly UiQuestion[];
  /** 主题快照（缺省 DEFAULT_THEME） */
  readonly theme?: ResolvedTheme;
  /** 键位册实例（页脚 `keyText` 单源取键名；缺省 `new Keymap()`） */
  readonly keymap?: Keymap;
  /** 平台投影（macOS `⌃p／⌃n`、Linux `^p／^n`；缺省 `process.platform`） */
  readonly platform?: NodeJS.Platform;
  /** 终端前景/背景探测色（供 R84 亮底键名混色） */
  readonly terminalColors?: HintStyleEnv['terminalColors'];
  /** ctrl+d 退出柄（先收层再转装配） */
  readonly onQuit?: () => void;
}

/** 判单题是否带非空选项集 */
function questionHasOptions(question: UiQuestion | undefined): boolean {
  return question?.options !== undefined && question.options.length > 0;
}

/** 判单题是否启用 `isOther` 末项（仅 options 非空生效——对齐 Codex `:741-747`） */
function isOtherEnabled(question: UiQuestion | undefined): boolean {
  return question?.isOther === true && questionHasOptions(question);
}

/** 单题可选条目总数（含 `isOther` 末项） */
function optionCountOf(question: UiQuestion | undefined): number {
  if (!questionHasOptions(question)) return 0;
  return (question!.options?.length ?? 0) + (isOtherEnabled(question) ? 1 : 0);
}

/** 取指定下标选项的提交标签 */
function optionLabelOf(question: UiQuestion, index: number): string | undefined {
  const options = question.options;
  if (options === undefined || options.length === 0) return undefined;
  if (index >= 0 && index < options.length) return options[index]!.label;
  if (index === options.length && isOtherEnabled(question)) return OTHER_OPTION_LABEL;
  return undefined;
}

/** 面板单行文本消毒（\t 折单空格 + 剥控制序列 + 换行折空格——选项/备注/标题口径单源） */
function sanitizeSingleLineText(raw: string): string {
  return sanitizeDisplayText(raw, 1).replace(/[\r\n]+/g, ' ');
}

/** 判选项行是否需要悬挂缩进并折行：完整保留长标签不截断，续行对齐 `prefix` 末列 */
function wrapOptionRow(row: QuestionOptionRow, descCol: number, width: number): OptionSpan[][] {
  const safeWidth = Math.max(1, width);
  const prefixText = sanitizeSingleLineText(row.prefix);
  const labelText = sanitizeSingleLineText(row.label);
  const descText = row.description !== undefined ? sanitizeSingleLineText(row.description) : undefined;
  const prefixWidth = stringWidth(prefixText);
  // 续行至少保留 2 列给双宽 CJK 字素，避免 safeWidth - indent === 1 时双宽字被裁成纯空白行（乙 F1）
  const maxIndent = safeWidth >= 2 ? safeWidth - 2 : 0;
  const indent = Math.min(maxIndent, prefixWidth);

  const spans: OptionSpan[] = [
    { text: prefixText, kind: 'primary' },
    { text: labelText, kind: 'primary' },
  ];
  if (descText !== undefined && descText !== '') {
    if (row.inlineSeparator !== undefined) {
      spans.push({ text: `${row.inlineSeparator}${descText}`, kind: 'secondary' });
    } else {
      const usedWidth = prefixWidth + stringWidth(labelText);
      const pad = descCol > usedWidth ? descCol - usedWidth : 2;
      spans.push({ text: ' '.repeat(pad), kind: 'secondary' });
      spans.push({ text: descText, kind: 'secondary' });
    }
  }

  const fullText = spans.map((s) => s.text).join('');
  const kindAt: Array<'primary' | 'secondary'> = [];
  for (const span of spans) {
    for (let i = 0; i < span.text.length; i++) kindAt.push(span.kind);
  }
  const graphemes = splitGraphemes(fullText);
  const offsets: number[] = new Array<number>(graphemes.length);
  for (let i = 0, cur = 0; i < graphemes.length; i++) {
    offsets[i] = cur;
    cur += graphemes[i]!.length;
  }
  const wrapped = wrapGraphemes(graphemes, { width: safeWidth, subsequentIndent: indent });
  const lines: OptionSpan[][] = [];
  for (let lineIdx = 0; lineIdx < wrapped.length; lineIdx++) {
    const indices = wrapped[lineIdx]!;
    const out: OptionSpan[] = [];
    if (lineIdx > 0 && indent > 0) {
      out.push({ text: ' '.repeat(indent), kind: 'primary' });
    }
    let start = 0;
    while (start < indices.length) {
      const kind = kindAt[offsets[indices[start]!]!] ?? 'primary';
      let end = start + 1;
      while (end < indices.length && (kindAt[offsets[indices[end]!]!] ?? 'primary') === kind) end++;
      out.push({
        text: indices
          .slice(start, end)
          .map((gi) => graphemes[gi]!)
          .join(''),
        kind,
      });
      start = end;
    }
    lines.push(out);
  }
  return lines.length > 0 ? lines : [[{ text: prefixText, kind: 'primary' }]];
}

/** 计算描述列对齐起列（仅在所有标准项都能留出合理描述列时启用，超长项自然折行不截断标签） */
function computeOptionDescCol(rows: readonly QuestionOptionRow[], contentWidth: number): number {
  let maxLeft = 0;
  let hasStandardDesc = false;
  for (const row of rows) {
    if (row.description !== undefined && row.description !== '' && row.inlineSeparator === undefined) {
      hasStandardDesc = true;
      // 先经与 wrapOptionRow 同源的单行消毒再测宽，避免 \t / ESC 导致宽度口径漂移（乙 F3）
      const w = stringWidth(sanitizeSingleLineText(row.prefix)) + stringWidth(sanitizeSingleLineText(row.label));
      if (w > maxLeft) maxLeft = w;
    }
  }
  if (!hasStandardDesc) return 0;
  const candidate = maxLeft + 2;
  // 留足描述列宽时对齐，否则回落紧跟 2 空格折行（绝不截断标签）
  return candidate <= Math.floor((contentWidth * 65) / 100) ? candidate : 0;
}

/** 粘贴文本归一（消毒控制字符、\t 折单空格并将换行折为空格） */
function normalizeNotePaste(raw: string): string {
  return sanitizeSingleLineText(raw);
}

/**
 * 多问题提问面板。实现 `SurfaceView`，供 `TuiBackend.questions` 经 `openAskLayer`
 * 入 `ViewStack` 承载。
 */
export class QuestionsPanel implements SurfaceView {
  /** 完成回调（整组提交为各题答案映射；取消 / abort 收 `{}`） */
  onFinish?: (result: UiQuestionsResult) => void;
  /** 收屏钩（`OverlayContent` 协议可选位） */
  onClosed?: () => void;

  private readonly questions: readonly UiQuestion[];
  private readonly theme: ResolvedTheme;
  private readonly keymap: Keymap;
  private readonly platform: NodeJS.Platform;
  private readonly hintEnv: HintStyleEnv;
  private readonly onQuit: (() => void) | undefined;
  private readonly surfaceStyle: Readonly<CellStyle> | null;
  private readonly activeStyle: Readonly<CellStyle>;
  private readonly activeSecondaryStyle: Readonly<CellStyle>;
  private readonly accentStyle: Readonly<CellStyle>;
  private readonly answers: QuestionAnswerState[];

  private currentIdx = 0;
  private focus: 'options' | 'notes' = 'options';
  private maxHeight: number | null = null;
  private done = false;
  private completionValue: ViewCompletion = 'active';
  /** 未答二次确认子视图（R143——复用 `ListSelectionView` 承载两值确认） */
  private confirmUnanswered: ListSelectionView | null = null;

  constructor(options: QuestionsPanelOptions) {
    this.questions = options.questions;
    this.theme = options.theme ?? DEFAULT_THEME;
    this.keymap = options.keymap ?? new Keymap();
    this.platform = options.platform ?? process.platform;
    this.hintEnv = { theme: this.theme, terminalColors: options.terminalColors };
    this.onQuit = options.onQuit;
    this.surfaceStyle = this.theme.userMessageBg !== undefined ? Object.freeze({ bg: this.theme.userMessageBg }) : null;
    this.activeStyle = activeRowStyleOf(this.theme);
    this.activeSecondaryStyle = activeSecondaryStyleOf(this.theme);
    this.accentStyle =
      this.theme.accent !== undefined ? Object.freeze({ fg: this.theme.accent, bold: true }) : QUESTION_STYLE;
    this.answers = this.questions.map((q) => ({
      selectedIdx: questionHasOptions(q) ? 0 : null,
      answerCommitted: false,
      notesVisible: !questionHasOptions(q),
      noteText: '',
      noteCursor: 0,
      scrollTop: 0,
    }));
    this.syncFocusForCurrent();
  }

  /* ---------------- SurfaceView 契约 ---------------- */

  presentation(): ViewPresentation {
    return 'inline';
  }

  completion(): ViewCompletion {
    return this.completionValue;
  }

  setMaxHeight(rows: number): void {
    this.maxHeight = Number.isFinite(rows) ? Math.max(1, Math.floor(rows)) : null;
    this.confirmUnanswered?.setMaxHeight(this.maxHeight ?? rows);
  }

  measure(width: number): number {
    if (this.confirmUnanswered !== null) {
      if (this.maxHeight !== null) this.confirmUnanswered.setMaxHeight(this.maxHeight);
      return this.confirmUnanswered.measure(width);
    }
    return this.computeLayout(width, this.maxHeight).totalHeight;
  }

  render(buffer: CellBuffer, region: Region): void {
    if (region.width <= 0 || region.height <= 0) return;
    if (this.confirmUnanswered !== null) {
      this.confirmUnanswered.setMaxHeight(region.height);
      this.confirmUnanswered.render(buffer, region);
      return;
    }

    // 面板铺底（覆盖下层文字；surfaceStyle 在场时铺 userMessageBg 底色块）
    const baseStyle = this.surfaceStyle ?? undefined;
    const blankRow = ' '.repeat(region.width);
    for (let r = 0; r < region.height; r++) {
      buffer.writeText(region.row + r, region.col, blankRow, baseStyle);
    }

    const layout = this.computeLayout(region.width, region.height);
    const left = region.col + layout.insetH;
    let cursorRow = region.row + layout.insetV;
    const maxRow = region.row + region.height - layout.insetV;

    // 段一：进度行「问题 i/n（k 未答）」
    if (layout.progressRows > 0 && cursorRow < maxRow) {
      this.renderProgressLine(buffer, cursorRow, left, layout.contentWidth);
      cursorRow += 1;
    }

    // 段二：问句行（bold 按宽折行）
    for (const line of layout.questionLines) {
      if (cursorRow >= maxRow) break;
      buffer.writeText(cursorRow, left, line, this.withSurface(QUESTION_STYLE));
      cursorRow += 1;
    }

    // 段三：选项区（悬挂缩进对齐标签列 + 超高滚动窗）
    if (layout.optionsRows > 0 && cursorRow < maxRow) {
      const avail = Math.min(layout.optionsRows, maxRow - cursorRow);
      this.renderOptionsArea(buffer, cursorRow, left, layout.contentWidth, avail);
      cursorRow += avail;
    }

    // 段四：独立内联备注行
    if (layout.notesRows > 0 && cursorRow < maxRow) {
      this.renderNotesLine(buffer, cursorRow, left, layout.contentWidth);
      cursorRow += 1;
    }

    // 段五：页脚（keyText 单源 + R84 两段着色 + 整段让位）
    if (layout.footerRows > 0 && cursorRow < maxRow) {
      this.renderFooterLine(buffer, cursorRow, left, layout.contentWidth);
    }
  }

  /**
   * ctrl+c 结算钩（R26 ② / R143）：
   * - 未答确认激活时：关闭确认并整组取消收 `{}`（返 `'handled'`，路由层触发中断）；
   * - 备注聚焦且备注非空时：首击只清备注，面板保持 `active`（不中断 run）；
   * - 其余情况：整组取消收 `{}`（返 `'handled'`，路由层触发中断）。
   */
  onInterruptKey(): 'handled' {
    if (this.done) return 'handled';
    if (this.confirmUnanswered !== null) {
      this.confirmUnanswered = null;
      this.finish({}, 'cancelled');
      return 'handled';
    }
    const answer = this.currentAnswer();
    if (this.focus === 'notes' && answer !== undefined && answer.noteText.length > 0) {
      answer.noteText = '';
      answer.noteCursor = 0;
      answer.answerCommitted = false;
      return 'handled';
    }
    this.finish({}, 'cancelled');
    return 'handled';
  }

  handleEvent(event: InputEvent): boolean {
    if (this.done) return true;
    // 模态独占：忽略释放相（R76），但不穿透下层编辑器
    if (event.kind === 'key' && event.phase === 'release') return true;

    // 确认子视图激活时优先消费；忽略 repeat 相，防按住 Enter / Esc 穿透误提交（乙 F2）
    if (this.confirmUnanswered !== null) {
      if (event.kind === 'key' && event.phase === 'repeat') return true;
      if (event.kind === 'key' && event.ctrl && !event.alt && !event.meta && event.key.toLowerCase() === 'd') {
        this.confirmUnanswered = null;
        this.finish({}, 'cancelled');
        this.onQuit?.();
        return true;
      }
      if (event.kind === 'key' && !event.ctrl && !event.alt && !event.meta && event.key === 'escape') {
        this.confirmUnanswered = null;
        return true;
      }
      this.confirmUnanswered.handleEvent(event);
      return true;
    }

    if (event.kind === 'paste') {
      this.handlePaste(event.text);
      return true;
    }

    // 普通终端输入流把可打印字符解码为 `kind === 'text'`（非 kitty 增强轨），
    // 需与 `kind === 'key'` 双轨同构分诊
    if (event.kind === 'text') {
      this.handleTextInput(event.text);
      return true;
    }

    if (event.kind !== 'key') return true;

    // ctrl+d：保守收层 + 转装配退出（忽略 repeat 相防连发）
    if (event.ctrl && !event.alt && !event.meta && event.key.toLowerCase() === 'd') {
      if (event.phase === 'repeat') return true;
      this.finish({}, 'cancelled');
      this.onQuit?.();
      return true;
    }

    // esc 语义（R141 ⑨ + R143 ①）：备注区在场/非空首击清备注退回选项，二次才整组取消；
    // 忽略 repeat 相防按住 Esc 瞬间清备注并穿透整组取消（乙 F2）
    if (!event.ctrl && !event.alt && !event.meta && event.key === 'escape') {
      if (event.phase === 'repeat') return true;
      this.handleEscape();
      return true;
    }

    // 全局题间切换：ctrl+p / ctrl+n / pageup / pagedown
    if (
      (event.ctrl && !event.alt && !event.meta && event.key.toLowerCase() === 'p') ||
      (!event.ctrl && !event.alt && !event.meta && !event.shift && event.key === 'pageup')
    ) {
      this.moveQuestion(-1);
      return true;
    }
    if (
      (event.ctrl && !event.alt && !event.meta && event.key.toLowerCase() === 'n') ||
      (!event.ctrl && !event.alt && !event.meta && !event.shift && event.key === 'pagedown')
    ) {
      this.moveQuestion(1);
      return true;
    }

    if (this.focus === 'notes') {
      this.handleNotesKey(event);
    } else {
      this.handleOptionsKey(event);
    }
    return true;
  }

  /* ---------------- 内部：键处理 ---------------- */

  private handleEscape(): void {
    const question = this.currentQuestion();
    const answer = this.currentAnswer();
    const hasOpts = questionHasOptions(question);
    if (answer !== undefined) {
      // 有选项题：只要备注区打开或有备注内容，首击清备注并退回选项态（面板仍在）
      if (hasOpts && (this.focus === 'notes' || answer.notesVisible || answer.noteText.trim() !== '')) {
        answer.noteText = '';
        answer.noteCursor = 0;
        answer.notesVisible = false;
        answer.answerCommitted = false;
        this.focus = 'options';
        return;
      }
      // 无选项题：备注非空时首击清备注（面板仍在），空备注再按 esc 整组取消
      if (!hasOpts && answer.noteText.length > 0) {
        answer.noteText = '';
        answer.noteCursor = 0;
        answer.answerCommitted = false;
        return;
      }
    }
    // 整组取消取保守值 `{}`（R143 有意分歧：不中断 run）
    this.finish({}, 'cancelled');
  }

  private handleOptionsKey(event: InputEvent & { kind: 'key' }): void {
    const question = this.currentQuestion();
    const answer = this.currentAnswer();
    const plain = !event.ctrl && !event.alt && !event.meta;
    if (question === undefined || answer === undefined) {
      // 空题组边界防错（乙 N3）：Enter 直接保守收口 `{}`
      if (plain && !event.shift && event.key === 'enter' && event.phase !== 'repeat') {
        this.finish({}, 'accepted');
      }
      return;
    }
    const total = optionCountOf(question);

    // 选项区左右切题（对齐 Codex `:1271-1309`）
    if (plain && !event.shift && (event.key === 'left' || event.key === 'h')) {
      this.moveQuestion(-1);
      return;
    }
    if (plain && !event.shift && (event.key === 'right' || event.key === 'l')) {
      this.moveQuestion(1);
      return;
    }

    // 上下环绕移动
    if (plain && !event.shift && (event.key === 'up' || event.key === 'k')) {
      if (total > 0) {
        answer.selectedIdx = answer.selectedIdx === null ? total - 1 : (answer.selectedIdx - 1 + total) % total;
        answer.answerCommitted = false;
      }
      return;
    }
    if (plain && !event.shift && (event.key === 'down' || event.key === 'j')) {
      if (total > 0) {
        answer.selectedIdx = answer.selectedIdx === null ? 0 : (answer.selectedIdx + 1) % total;
        answer.answerCommitted = false;
      }
      return;
    }

    // Space：选中当前项不前进
    if (plain && (event.key === ' ' || event.key === 'space')) {
      if (answer.selectedIdx !== null) answer.answerCommitted = true;
      return;
    }

    // Backspace / Delete：清除选中与备注
    if (plain && (event.key === 'backspace' || event.key === 'delete')) {
      answer.selectedIdx = null;
      answer.answerCommitted = false;
      answer.noteText = '';
      answer.noteCursor = 0;
      answer.notesVisible = false;
      return;
    }

    // Tab：进入备注行
    if (plain && !event.shift && event.key === 'tab') {
      answer.notesVisible = true;
      this.focus = 'notes';
      return;
    }

    // Enter：若当前为 `isOther` 末项则进备注行；否则提交当前项并前进 / 提交（忽略 repeat 相——乙 F2）
    if (plain && !event.shift && event.key === 'enter') {
      if (event.phase === 'repeat') return;
      if (this.isSelectedOther(question, answer)) {
        answer.notesVisible = true;
        this.focus = 'notes';
        return;
      }
      if (answer.selectedIdx !== null) answer.answerCommitted = true;
      this.goNextOrSubmit();
      return;
    }

    // 数字键 1–9 直选（普通项直选提交并前进；若恰好对应 `isOther` 末项则选中并进备注行；忽略 repeat 相——乙 F2）
    if (plain && event.phase !== 'repeat') {
      const ch = event.key.length === 1 ? event.key : '';
      if (/^[1-9]$/.test(ch)) {
        const idx = Number(ch) - 1;
        if (idx >= 0 && idx < total) {
          answer.selectedIdx = idx;
          if (this.isSelectedOther(question, answer)) {
            answer.notesVisible = true;
            this.focus = 'notes';
          } else {
            answer.answerCommitted = true;
            this.goNextOrSubmit();
          }
        }
      }
    }
  }

  private handleNotesKey(event: InputEvent & { kind: 'key' }): void {
    const question = this.currentQuestion();
    const answer = this.currentAnswer();
    const plain = !event.ctrl && !event.alt && !event.meta;
    if (question === undefined || answer === undefined) {
      // 空题组边界防错（乙 N3）：Enter 直接保守收口 `{}`
      if (plain && !event.shift && event.key === 'enter' && event.phase !== 'repeat') {
        this.finish({}, 'accepted');
      }
      return;
    }
    const hasOpts = questionHasOptions(question);

    // Tab：有选项题时退回选项态（备注空时收起备注行）
    if (plain && !event.shift && event.key === 'tab') {
      if (hasOpts) {
        if (answer.noteText.trim() === '') answer.notesVisible = false;
        this.focus = 'options';
      }
      return;
    }

    // Enter：提交当前题（含所选项与备注）并前进 / 提交全部；
    // 无选项自由文本题仅在备注非空时记为已答，避免空 Enter 绕过 R143 未答二次确认（乙 B3）；
    // 忽略 repeat 相防穿透（乙 F2）
    if (plain && !event.shift && event.key === 'enter') {
      if (event.phase === 'repeat') return;
      answer.answerCommitted = hasOpts ? true : answer.noteText.trim() !== '';
      this.goNextOrSubmit();
      return;
    }

    const graphemes = splitGraphemes(answer.noteText);
    const cur = Math.max(0, Math.min(answer.noteCursor, graphemes.length));

    if (plain && event.key === 'backspace') {
      if (graphemes.length === 0 && hasOpts) {
        answer.notesVisible = false;
        this.focus = 'options';
        return;
      }
      if (cur > 0) {
        graphemes.splice(cur - 1, 1);
        answer.noteText = graphemes.join('');
        answer.noteCursor = cur - 1;
        answer.answerCommitted = false;
      }
      return;
    }

    if (plain && event.key === 'delete') {
      if (cur < graphemes.length) {
        graphemes.splice(cur, 1);
        answer.noteText = graphemes.join('');
        answer.answerCommitted = false;
      }
      return;
    }

    if (plain && event.key === 'left') {
      answer.noteCursor = Math.max(0, cur - 1);
      return;
    }
    if (plain && event.key === 'right') {
      answer.noteCursor = Math.min(graphemes.length, cur + 1);
      return;
    }
    if (plain && event.key === 'home') {
      answer.noteCursor = 0;
      return;
    }
    if (plain && event.key === 'end') {
      answer.noteCursor = graphemes.length;
      return;
    }

    // 可打印字符插入（KeyEvent 单字符键）
    if (!event.ctrl && !event.alt && !event.meta) {
      const insert = event.key === 'space' ? ' ' : event.key.length === 1 ? event.key : '';
      const clean = normalizeNotePaste(insert);
      if (clean !== '') {
        const added = splitGraphemes(clean);
        graphemes.splice(cur, 0, ...added);
        answer.noteText = graphemes.join('');
        answer.noteCursor = cur + added.length;
        answer.answerCommitted = false;
      }
    }
  }

  /** 在当前题备注光标位插入消毒后的单行文本 */
  private insertNoteText(raw: string): void {
    const clean = normalizeNotePaste(raw);
    if (clean === '') return;
    const answer = this.currentAnswer();
    if (answer === undefined) return;
    const graphemes = splitGraphemes(answer.noteText);
    const cur = Math.max(0, Math.min(answer.noteCursor, graphemes.length));
    const added = splitGraphemes(clean);
    graphemes.splice(cur, 0, ...added);
    answer.noteText = graphemes.join('');
    answer.noteCursor = cur + added.length;
    answer.answerCommitted = false;
  }

  private handlePaste(raw: string): void {
    const clean = normalizeNotePaste(raw);
    if (clean === '') return;
    const answer = this.currentAnswer();
    if (answer === undefined) return;
    answer.notesVisible = true;
    this.focus = 'notes';
    this.insertNoteText(clean);
  }

  /**
   * 普通终端字符流（`event.kind === 'text'`）：
   * - notes 焦点态：整段插入当前题备注光标位；
   * - options 焦点态：逐字按无修饰键语义分诊（`1`–`9` / `j` / `k` / `h` / `l` / 空格）；
   *   若数字直选 `isOther` 切入备注态，将余下字素续送备注输入（乙 N2）。
   */
  private handleTextInput(raw: string): void {
    if (raw === '') return;
    if (this.focus === 'notes') {
      this.insertNoteText(raw);
      return;
    }
    const graphemes = splitGraphemes(raw);
    for (let i = 0; i < graphemes.length; i++) {
      const ch = graphemes[i]!;
      this.handleOptionsKey({
        kind: 'key',
        key: ch === ' ' ? 'space' : ch,
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
        phase: 'press',
      });
      if (this.done || this.confirmUnanswered !== null) break;
      if ((this.focus as 'options' | 'notes') === 'notes') {
        const rest = graphemes.slice(i + 1).join('');
        if (rest !== '') this.insertNoteText(rest);
        break;
      }
    }
  }

  /* ---------------- 内部：题序、确认与答案组装 ---------------- */

  private currentQuestion(): UiQuestion | undefined {
    return this.questions[this.currentIdx];
  }

  private currentAnswer(): QuestionAnswerState | undefined {
    return this.answers[this.currentIdx];
  }

  private isSelectedOther(question: UiQuestion, answer: QuestionAnswerState): boolean {
    return isOtherEnabled(question) && answer.selectedIdx === (question.options?.length ?? 0);
  }

  private syncFocusForCurrent(): void {
    const q = this.currentQuestion();
    const a = this.currentAnswer();
    if (!questionHasOptions(q)) {
      this.focus = 'notes';
      if (a !== undefined) a.notesVisible = true;
    } else {
      this.focus = 'options';
    }
  }

  private moveQuestion(delta: -1 | 1): void {
    const len = this.questions.length;
    if (len <= 1) return;
    this.currentIdx = (this.currentIdx + delta + len) % len;
    this.syncFocusForCurrent();
  }

  private isQuestionAnswered(index: number): boolean {
    const q = this.questions[index];
    const a = this.answers[index];
    if (q === undefined || a === undefined) return false;
    if (questionHasOptions(q)) {
      return a.answerCommitted && (a.selectedIdx !== null || a.noteText.trim() !== '');
    }
    return a.answerCommitted && a.noteText.trim() !== '';
  }

  private unansweredCount(): number {
    let count = 0;
    for (let i = 0; i < this.questions.length; i++) {
      if (!this.isQuestionAnswered(i)) count += 1;
    }
    return count;
  }

  private firstUnansweredIndex(): number | undefined {
    for (let i = 0; i < this.questions.length; i++) {
      if (!this.isQuestionAnswered(i)) return i;
    }
    return undefined;
  }

  private goNextOrSubmit(): void {
    if (this.currentIdx + 1 >= this.questions.length) {
      const unanswered = this.unansweredCount();
      if (unanswered > 0) {
        this.openUnansweredConfirmation(unanswered);
      } else {
        this.submitAnswers();
      }
      return;
    }
    this.moveQuestion(1);
  }

  /** 打开 R143 未答二次确认视图（复用 `ListSelectionView` 两值确认） */
  private openUnansweredConfirmation(unanswered: number): void {
    // 遵循 keymap 单源：显式解绑返回空串时不回退硬编码默认键（乙 F4）
    const enterKey = this.keymap.keyText('list.accept');
    const escKey = this.keymap.keyText('list.cancel');
    const footerHint: HintSegment[] = [];
    if (enterKey !== '') footerHint.push({ keys: enterKey, label: '确认' });
    if (escKey !== '') footerHint.push({ keys: escKey, label: '返回' });
    const confirmView = new ListSelectionView({
      title: '有未回答的问题，仍要提交吗？',
      items: [
        { name: '继续', description: `带 ${unanswered} 个未答提交` },
        { name: '返回', description: '回到首个未答题' },
      ],
      initialSelectedIndex: 0,
      surface: 'panel',
      theme: this.theme,
      terminalColors: this.hintEnv.terminalColors,
      footerHint,
      onQuit: () => {
        this.confirmUnanswered = null;
        this.finish({}, 'cancelled');
        this.onQuit?.();
      },
      onSelect: (_item, index) => {
        this.confirmUnanswered = null;
        if (index === 0) {
          this.submitAnswers();
        } else {
          const target = this.firstUnansweredIndex();
          if (target !== undefined) {
            this.currentIdx = target;
            this.syncFocusForCurrent();
          }
        }
      },
      onCancel: () => {
        this.confirmUnanswered = null;
      },
    });
    if (this.maxHeight !== null) confirmView.setMaxHeight(this.maxHeight);
    this.confirmUnanswered = confirmView;
  }

  /** 组装整组答案并触发 `onFinish`（每题 id 皆入账，未答题为空对象 `{}`） */
  private submitAnswers(): void {
    const result: Record<string, UiQuestionAnswer> = {};
    for (let i = 0; i < this.questions.length; i++) {
      const q = this.questions[i]!;
      const a = this.answers[i]!;
      let entry: UiQuestionAnswer;
      if (!a.answerCommitted) {
        entry = {};
      } else {
        const label = questionHasOptions(q) && a.selectedIdx !== null ? optionLabelOf(q, a.selectedIdx) : undefined;
        const note = a.noteText.trim();
        entry = {
          ...(label !== undefined ? { answer: label } : {}),
          ...(note !== '' ? { note } : {}),
        };
      }
      // 使用 defineProperty 写入自有可枚举键，防 `id === '__proto__'` 改写原型或丢键（甲 C2）
      Object.defineProperty(result, q.id, {
        value: entry,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    this.finish(result, 'accepted');
  }

  private finish(result: UiQuestionsResult, state: 'accepted' | 'cancelled'): void {
    if (this.done) return;
    this.done = true;
    this.completionValue = state;
    this.onFinish?.(result);
  }

  /* ---------------- 内部：布局与渲染（measure / render 同源） ---------------- */

  private buildOptionRows(question: UiQuestion | undefined, selectedIdx: number | null): QuestionOptionRow[] {
    if (!questionHasOptions(question)) return [];
    const options = question!.options!;
    const rows: QuestionOptionRow[] = options.map((opt, idx) => ({
      prefix: `${selectedIdx === idx ? '›' : ' '} ${idx + 1}. `,
      label: opt.label,
      ...(opt.description !== undefined && opt.description !== '' ? { description: opt.description } : {}),
    }));
    if (isOtherEnabled(question)) {
      const idx = options.length;
      rows.push({
        prefix: `${selectedIdx === idx ? '›' : ' '} ${idx + 1}. `,
        label: OTHER_OPTION_LABEL,
        description: OTHER_OPTION_DESCRIPTION,
        inlineSeparator: ' · ',
      });
    }
    return rows;
  }

  private notesUiVisible(): boolean {
    const q = this.currentQuestion();
    const a = this.currentAnswer();
    if (q === undefined || a === undefined) return false;
    if (!questionHasOptions(q)) return true;
    return a.notesVisible || a.noteText.trim() !== '' || this.focus === 'notes';
  }

  /** 构造页脚提示段（keymap.keyText 单源；显式解绑返回空串时跳过该段不虚报死键——乙 F4） */
  private buildFooterSegments(): HintSegment[] {
    const enterKey = this.keymap.keyText('list.accept');
    const escKey = this.keymap.keyText('list.cancel');
    const switchKeys = `${displayLabel('ctrl+p', this.platform)}／${displayLabel('ctrl+n', this.platform)}`;
    const segments: HintSegment[] = [];
    if (enterKey !== '') {
      segments.push({ keys: enterKey, label: this.questions.length > 1 ? '提交全部' : '提交回答' });
    }
    if (this.questions.length > 1) {
      segments.push({ keys: switchKeys, label: '切换问题' });
    }
    if (escKey !== '') {
      segments.push({ keys: escKey, label: '取消' });
    }
    return segments;
  }

  /**
   * 统一布局计算（对偶 Codex `layout.rs:19-60`）：
   * 正常 5 段（进度行 → 问句行 → 选项区 → 备注行 → 页脚行）；高度受限时严格按
   * 「极矮先让位垂直留白 → 问句先截保 1 行选项 / 聚焦备注 → 选项窗收缩 → 页脚让位 →
   * 非聚焦备注/进度让位」逐级让位，恒满足 `sum <= innerAvail` 且聚焦备注行必可见（乙 B2）。
   */
  private computeLayout(width: number, maxRows: number | null): QuestionsLayout {
    const hasSurface = this.surfaceStyle !== null;
    // 极矮视口（maxRows < 5）先让位上下表面留白，避免 2 行空垫挤走聚焦备注行（乙 B2）
    const insetV = hasSurface && (maxRows === null || maxRows >= 5) ? SURFACE_INSET_V : 0;
    const insetH = hasSurface && width >= SURFACE_INSET_H * 2 + 4 ? SURFACE_INSET_H : 0;
    const contentWidth = Math.max(1, width - insetH * 2);

    const question = this.currentQuestion();
    const answer = this.currentAnswer();
    const hasOpts = questionHasOptions(question);
    const notesVisible = this.notesUiVisible();

    const rawQuestionLines =
      question !== undefined
        ? sanitizeDisplayText(question.question, 1)
            .split('\n')
            .flatMap((part) => (part === '' ? [''] : wrapText(part, contentWidth)))
        : [];
    const optionRows = this.buildOptionRows(question, answer?.selectedIdx ?? null);
    const descCol = computeOptionDescCol(optionRows, contentWidth);
    const fullOptionsHeight = hasOpts
      ? optionRows.reduce((sum, row) => sum + wrapOptionRow(row, descCol, contentWidth).length, 0)
      : 0;
    const preferredOptionsHeight = hasOpts ? Math.min(fullOptionsHeight, DEFAULT_MAX_VISIBLE_ROWS) : 0;

    let progressRows = 1;
    let questionLines = rawQuestionLines;
    let optionsRows = preferredOptionsHeight;
    let notesRows = notesVisible ? 1 : 0;
    let footerRows = this.buildFooterSegments().length > 0 ? 1 : 0;

    if (maxRows !== null) {
      const innerAvail = Math.max(1, maxRows - insetV * 2);
      const notesFocused = notesVisible && (this.focus === 'notes' || !hasOpts);
      const minNotes = notesFocused ? Math.min(innerAvail, 1) : 0;
      const minOptions = hasOpts ? Math.min(Math.max(0, innerAvail - minNotes), 1) : 0;

      // 步 1：问句先截保 1 行选项（及聚焦备注行）
      const fixedAbove = progressRows + minOptions + minNotes;
      const maxQuestion = Math.max(0, innerAvail - fixedAbove);
      if (questionLines.length > maxQuestion) {
        questionLines = questionLines.slice(0, maxQuestion);
      }

      // 步 2：选项窗收缩（优先于让位页脚，直到保底 minOptions）
      let used = progressRows + questionLines.length + optionsRows + notesRows + footerRows;
      if (used > innerAvail && optionsRows > minOptions) {
        const shrink = Math.min(optionsRows - minOptions, used - innerAvail);
        optionsRows -= shrink;
        used -= shrink;
      }

      // 步 3：仍超则先让位页脚
      if (used > innerAvail && footerRows > 0) {
        footerRows = 0;
        used -= 1;
      }

      // 步 4：若仍超则让位问句剩余行（继续保选项与聚焦备注）
      if (used > innerAvail && questionLines.length > 0) {
        const drop = Math.min(questionLines.length, used - innerAvail);
        questionLines = questionLines.slice(0, questionLines.length - drop);
        used -= drop;
      }

      // 步 5：极矮视口依次让位非聚焦备注行与进度行（仅 1 行时让位选项保聚焦备注），保证总高恒 <= innerAvail
      if (used > innerAvail && notesRows > minNotes) {
        const drop = Math.min(notesRows - minNotes, used - innerAvail);
        notesRows -= drop;
        used -= drop;
      }
      if (used > innerAvail && progressRows > 0) {
        progressRows = 0;
        used -= 1;
      }
      if (used > innerAvail && optionsRows > minOptions) {
        const drop = Math.min(optionsRows - minOptions, used - innerAvail);
        optionsRows -= drop;
        used -= drop;
      }
    }

    const innerHeight = progressRows + questionLines.length + optionsRows + notesRows + footerRows;
    const totalHeight = Math.max(1, innerHeight + insetV * 2);
    return {
      insetV,
      insetH,
      contentWidth,
      progressRows,
      questionLines,
      optionsRows,
      notesRows,
      footerRows,
      totalHeight: maxRows !== null ? Math.min(maxRows, totalHeight) : totalHeight,
    };
  }

  private renderProgressLine(buffer: CellBuffer, row: number, col: number, width: number): void {
    const total = this.questions.length;
    if (total === 0) {
      buffer.writeText(row, col, truncateToWidth('暂无问题', width), this.withSurface(DIM_STYLE));
      return;
    }
    const idx = this.currentIdx + 1;
    const unanswered = this.unansweredCount();
    const base = `问题 ${idx}/${total}`;
    const rest = unanswered > 0 ? `（${unanswered} 未答）` : '';
    const header = this.currentQuestion()?.header?.trim() ?? '';
    const suffix = header !== '' ? ` · ${sanitizeSingleLineText(header)}` : '';
    const prefix = `${base}${rest}`;
    const shownPrefix = truncateToWidth(prefix, width);
    buffer.writeText(row, col, shownPrefix, this.withSurface(this.accentStyle));
    const used = stringWidth(shownPrefix);
    if (suffix !== '' && used < width) {
      buffer.writeText(row, col + used, truncateToWidth(suffix, width - used), this.withSurface(DIM_STYLE));
    }
  }

  private renderOptionsArea(buffer: CellBuffer, startRow: number, col: number, width: number, availRows: number): void {
    const question = this.currentQuestion();
    const answer = this.currentAnswer();
    if (!questionHasOptions(question) || answer === undefined || availRows <= 0) return;

    const rows = this.buildOptionRows(question, answer.selectedIdx);
    const descCol = computeOptionDescCol(rows, width);
    const wrappedPerItem = rows.map((r) => wrapOptionRow(r, descCol, width));
    const totalVisualRows = wrappedPerItem.reduce((sum, lines) => sum + lines.length, 0);

    // 不溢出：全量绘制
    if (totalVisualRows <= availRows) {
      answer.scrollTop = 0;
      let r = startRow;
      for (let i = 0; i < rows.length; i++) {
        const isSelected = answer.selectedIdx === i;
        for (const spans of wrappedPerItem[i]!) {
          if (r >= startRow + availRows) break;
          this.writeOptionLine(buffer, r, col, width, spans, isSelected);
          r += 1;
        }
      }
      return;
    }

    // 溢出：开滚动窗，确保选中项在视口内
    const sel = answer.selectedIdx ?? 0;
    if (sel < answer.scrollTop) answer.scrollTop = sel;

    const reserveTop = answer.scrollTop > 0 && availRows >= 3 ? 1 : 0;
    // 先估底提示位
    let bodyRows = Math.max(1, availRows - reserveTop);
    const fitsFrom = (start: number, budget: number): number => {
      let used = 0;
      let count = 0;
      for (let i = start; i < rows.length; i++) {
        const h = wrappedPerItem[i]!.length;
        if (count > 0 && used + h > budget) break;
        used += h;
        count += 1;
        if (used >= budget) break;
      }
      return Math.max(1, count);
    };

    // 调整 scrollTop 使选中项落在窗口内
    while (answer.scrollTop < sel) {
      const topInd = answer.scrollTop > 0 && availRows >= 3 ? 1 : 0;
      const tentativeBudget = Math.max(1, availRows - topInd - (availRows >= 3 ? 1 : 0));
      const vis = fitsFrom(answer.scrollTop, tentativeBudget);
      if (sel < answer.scrollTop + vis) break;
      answer.scrollTop += 1;
    }

    const showTop = answer.scrollTop > 0 && availRows >= 3;
    const topRows = showTop ? 1 : 0;
    const tentativeCount = fitsFrom(answer.scrollTop, Math.max(1, availRows - topRows));
    const hasHiddenBelow = answer.scrollTop + tentativeCount < rows.length;
    const showBottom = hasHiddenBelow && availRows - topRows >= 2;
    bodyRows = Math.max(1, availRows - topRows - (showBottom ? 1 : 0));

    let r = startRow;
    if (showTop) {
      buffer.writeText(r, col, truncateToWidth(moreHint('↑', answer.scrollTop), width), this.withSurface(DIM_STYLE));
      r += 1;
    }

    let renderedCount = 0;
    let usedBody = 0;
    for (let i = answer.scrollTop; i < rows.length && usedBody < bodyRows; i++) {
      const isSelected = answer.selectedIdx === i;
      const itemLines = wrappedPerItem[i]!;
      if (renderedCount > 0 && usedBody + itemLines.length > bodyRows) break;
      for (const spans of itemLines) {
        if (usedBody >= bodyRows) break;
        this.writeOptionLine(buffer, r, col, width, spans, isSelected);
        r += 1;
        usedBody += 1;
      }
      renderedCount += 1;
    }

    if (showBottom && r < startRow + availRows) {
      const hiddenBelow = Math.max(0, rows.length - (answer.scrollTop + renderedCount));
      if (hiddenBelow > 0) {
        buffer.writeText(r, col, truncateToWidth(moreHint('↓', hiddenBelow), width), this.withSurface(DIM_STYLE));
      }
    }
  }

  private writeOptionLine(
    buffer: CellBuffer,
    row: number,
    col: number,
    width: number,
    spans: readonly OptionSpan[],
    selected: boolean,
  ): void {
    if (selected) {
      paintSelectionRow(buffer, row, col, width, this.activeStyle);
    }
    let x = col;
    const limit = col + width;
    for (const span of spans) {
      if (x >= limit) break;
      const shown = truncateToWidth(span.text, limit - x);
      const style = selected
        ? span.kind === 'secondary'
          ? this.activeSecondaryStyle
          : this.activeStyle
        : span.kind === 'secondary'
          ? this.withSurface(DIM_STYLE)
          : (this.surfaceStyle ?? undefined);
      buffer.writeText(row, x, shown, style);
      x += stringWidth(shown);
    }
  }

  private renderNotesLine(buffer: CellBuffer, row: number, col: number, width: number): void {
    const question = this.currentQuestion();
    const answer = this.currentAnswer();
    if (question === undefined || answer === undefined || width <= 0) return;
    const hasOpts = questionHasOptions(question);
    const focused = this.focus === 'notes';
    const prefix = focused ? '› ' : '  ';
    const prefixShown = truncateToWidth(prefix, width);
    const prefixWidth = stringWidth(prefixShown);
    buffer.writeText(row, col, prefixShown, this.withSurface(focused ? this.accentStyle : DIM_STYLE));

    const maxCol = col + width - 1;
    const innerWidth = width - prefixWidth;
    if (innerWidth <= 0) {
      // 极窄宽（width <= 2）：不越界写占位或正文，硬件光标严格钳在 [col, col + width - 1]（乙 B1）
      if (focused) {
        const clampedCol = Math.max(col, Math.min(maxCol, col + prefixWidth));
        buffer.setCursor(row, clampedCol);
      }
      return;
    }

    const textCol = col + prefixWidth;
    const rawText = answer.noteText;
    if (rawText === '') {
      const placeholder = hasOpts ? NOTES_PLACEHOLDER : ANSWER_PLACEHOLDER;
      buffer.writeText(row, textCol, truncateToWidth(placeholder, innerWidth), this.withSurface(DIM_STYLE));
      if (focused) {
        const clampedCol = Math.max(col, Math.min(maxCol, textCol));
        buffer.setCursor(row, clampedCol);
      }
      return;
    }

    // isSecret 题目在输入态遮蔽回显（圆点掩码——不泄明文）
    const graphemes = splitGraphemes(rawText);
    const displayGraphemes = question.isSecret === true ? graphemes.map(() => '•') : graphemes;
    const cursorIdx = Math.max(0, Math.min(answer.noteCursor, displayGraphemes.length));

    // 超宽水平滑动窗，确保光标始终在可见区内
    let start = 0;
    let widthBeforeCursor = 0;
    for (let i = 0; i < cursorIdx; i++) widthBeforeCursor += stringWidth(displayGraphemes[i]!);
    while (widthBeforeCursor >= innerWidth && start < cursorIdx) {
      widthBeforeCursor -= stringWidth(displayGraphemes[start]!);
      start += 1;
    }
    let shown = '';
    let used = 0;
    for (let i = start; i < displayGraphemes.length; i++) {
      const g = displayGraphemes[i]!;
      const gw = stringWidth(g);
      if (used + gw > innerWidth) break;
      shown += g;
      used += gw;
    }
    buffer.writeText(row, textCol, shown, this.surfaceStyle ?? undefined);
    if (focused) {
      const clampedCol = Math.max(col, Math.min(maxCol, textCol + widthBeforeCursor));
      buffer.setCursor(row, clampedCol);
    }
  }

  /** 页脚渲染：`keyText` 单源取键名 + R84 两段着色 + 整段让位（单次投影，零硬编码回退——乙 F4） */
  private renderFooterLine(buffer: CellBuffer, row: number, col: number, width: number): void {
    const segments = this.buildFooterSegments();
    if (segments.length === 0 || width <= 0) return;
    const spans = styledHintSpans(segments, width, this.hintEnv, this.platform);
    let x = col;
    const limit = col + width;
    for (const span of spans) {
      if (x >= limit) break;
      const shown = truncateToWidth(span.text, limit - x);
      buffer.writeText(row, x, shown, this.withSurface(span.style));
      x += stringWidth(shown);
    }
  }

  private withSurface(style: Readonly<CellStyle>): Readonly<CellStyle> {
    if (this.surfaceStyle === null) return style;
    return Object.freeze({ ...this.surfaceStyle, ...style });
  }
}
