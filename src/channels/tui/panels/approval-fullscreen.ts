/**
 * 审批四族全屏查看件（Wave 3b——07 §4.3 L417 R41 ③ / R145 ③；对标 codex
 * `tui/src/app/event_dispatch.rs:3941-4003`）。
 *
 * 四族全屏呈现（承载 = owned `driver.openFull` 同屏换根 / inline `AltScreenHost` 1049 往返；
 * q / esc / ctrl+c 返回审批弹层且面板仍在场）：
 * - `exec`：头行「E X E C」+ 语法高亮命令全文（**无 `$ ` 前缀**——与审批弹层命令块分立）；
 * - `apply-patch`：头行「P A T C H」+ DiffSummary（patch 逐文件节头与增删着色；无 diffText 时呈目标路径与描述）；
 * - `escalation`（权限授予）：头行「P E R M I S S I O N S」+ Environment / Reason / `Permission rule: ` cyan 行；
 * - `mcp-elicitation`：头行「E L I C I T A T I O N」+ `Server: <名>` bold 行 + 空行 + 消息正文；
 * - `generic`（通用工具兜底）：头行「E X E C」+ 摘要 / 理由 / 参数明细。
 *
 * 零状态快照档：行集按构造期载荷与主题生成，按 `region.width` 折行并支持键盘分页滚动
 * （`↑↓/j/k/pgup/pgdn/ctrl+u/ctrl+d/home/end/space`）。
 */
import type { CellBuffer, CellStyle, InputEvent, Region } from '../../engine/index.js';
import {
  ansiColor,
  ellipsize,
  graphemeWidth,
  sanitizeDisplayText,
  splitGraphemes,
  stringWidth,
  tabStopAdvance,
  wrapGraphemes,
} from '../../engine/index.js';
import type { OverlayContent, ViewPresentation } from '../surface/types.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import { hintLine } from '../keys/hint.js';
import { pagerActionOf } from '../keys/list-nav.js';
import { resolveSpec } from '../markdown/highlight/index.js';
import { tokenStyle, tokenizeLine, type CarryState } from '../markdown/highlight/scan.js';
import { parsePatchSections } from '../blocks/word-diff.js';
import { defaultApprovalQuestion, type ApprovalPanelRequest } from '../blocks/approval-rule.js';
import { headStyleOf, renderViewerHintBar, VIEWER_HEAD_MARK } from './panel-chrome.js';

/** 审批全屏查看器构造选项 */
export interface ApprovalFullscreenViewerOptions {
  readonly request: ApprovalPanelRequest;
  readonly theme?: ResolvedTheme;
  /** 关闭回调（q / esc / ctrl+c 单次触发——编排层 closeAlt 回审批弹层） */
  readonly onExit: () => void;
}

/** 带样式的文本片段 */
interface StyledSegment {
  readonly text: string;
  readonly style?: Readonly<CellStyle>;
}

/** 单条逻辑行（由若干带样式片段组成；空数组 = 空行） */
type StyledRow = readonly StyledSegment[];

const BOLD_STYLE: Readonly<CellStyle> = Object.freeze({ bold: true });
const ITALIC_STYLE: Readonly<CellStyle> = Object.freeze({ italic: true });
const DIM_STYLE: Readonly<CellStyle> = Object.freeze({ dim: true });
/** Permissions 全屏规则行青色（ANSI 6 = cyan——对标 codex `rule_line.cyan()`） */
const CYAN_STYLE: Readonly<CellStyle> = Object.freeze({ fg: ansiColor(6) });

/** 底行键面提示（律三单源） */
const HINT_TEXT = hintLine('q/esc 返回', '↑↓/pgup/pgdn/home/end 滚动');

/** 四族全屏头行标题（R145 ③——与 codex 逐字对齐） */
export function fullscreenTitleFor(request: ApprovalPanelRequest): string {
  switch (request.kind) {
    case 'exec':
      return 'E X E C';
    case 'apply-patch':
      return 'P A T C H';
    case 'escalation':
      return 'P E R M I S S I O N S';
    case 'mcp-elicitation':
      return 'E L I C I T A T I O N';
    case 'generic':
      return 'E X E C';
  }
}

/** 对多行 shell 命令做语法高亮（无 `$ ` 前缀——全屏 `E X E C` 专用） */
function highlightBashRows(command: string, theme: ResolvedTheme): StyledRow[] {
  const spec = resolveSpec('bash');
  const rawLines = command.split('\n');
  if (spec === null) {
    return rawLines.map((line) => [{ text: line }]);
  }
  const rows: StyledRow[] = [];
  let carry: CarryState | null = null;
  for (const line of rawLines) {
    const { tokens, carryOut } = tokenizeLine(line, spec, carry);
    carry = carryOut;
    if (tokens.length === 0) {
      rows.push([]);
      continue;
    }
    rows.push(
      tokens.map((tok) => ({
        text: tok.text,
        style: tok.type === 'plain' ? undefined : tokenStyle(tok.type, theme),
      })),
    );
  }
  return rows;
}

/** 将 diff / patch 文本渲染为带色 DiffSummary 逻辑行集 */
function buildPatchRows(request: ApprovalPanelRequest, theme: ResolvedTheme): StyledRow[] {
  const rows: StyledRow[] = [];
  if (request.diffText !== undefined && request.diffText.trim() !== '') {
    const sections = parsePatchSections(request.diffText);
    const addedStyle: Readonly<CellStyle> = Object.freeze({ fg: theme.diffAdded });
    const removedStyle: Readonly<CellStyle> = Object.freeze({ fg: theme.diffRemoved });
    const hunkStyle: Readonly<CellStyle> = Object.freeze({ fg: theme.accent ?? ansiColor(6) });
    if (sections.length > 0) {
      for (let s = 0; s < sections.length; s++) {
        const section = sections[s]!;
        if (s > 0) rows.push([]);
        if (section.path !== undefined) {
          const moveSuffix = section.moveTo !== undefined ? ` → ${section.moveTo}` : '';
          rows.push([{ text: `${section.path}${moveSuffix}`, style: BOLD_STYLE }]);
        }
        for (const line of section.lines) {
          if (line.kind === 'add') {
            rows.push([{ text: `+${line.text}`, style: addedStyle }]);
          } else if (line.kind === 'del') {
            rows.push([{ text: `-${line.text}`, style: removedStyle }]);
          } else if (line.kind === 'meta') {
            rows.push([{ text: line.text, style: BOLD_STYLE }]);
          } else if (line.text.startsWith('@@')) {
            rows.push([{ text: line.text, style: hunkStyle }]);
          } else {
            // parsePatchLines 对 ctx 行保留原始前导空格，避免再前置空格叠加成双空格缩进
            rows.push([{ text: line.text.startsWith(' ') ? line.text : ` ${line.text}`, style: DIM_STYLE }]);
          }
        }
      }
      return rows;
    }
    // 非 `***` 段形 diffText（如 unified diff）：回落呈现 destinations 与逐行着色，避免全屏空白
    if (request.destinations !== undefined && request.destinations.length > 0) {
      for (const dest of request.destinations) {
        rows.push([{ text: '目标：' }, { text: dest, style: BOLD_STYLE }]);
      }
      rows.push([]);
    }
    for (const rawLine of request.diffText.split(/\r?\n/u)) {
      if (rawLine.startsWith('+++') || rawLine.startsWith('---') || rawLine.startsWith('diff ')) {
        rows.push([{ text: rawLine, style: BOLD_STYLE }]);
      } else if (rawLine.startsWith('@@')) {
        rows.push([{ text: rawLine, style: hunkStyle }]);
      } else if (rawLine.startsWith('+')) {
        rows.push([{ text: rawLine, style: addedStyle }]);
      } else if (rawLine.startsWith('-')) {
        rows.push([{ text: rawLine, style: removedStyle }]);
      } else {
        rows.push(rawLine === '' ? [] : [{ text: rawLine, style: DIM_STYLE }]);
      }
    }
    return rows;
  }
  // 无 diffText 时降级展示描述与逐文件目标
  const desc = request.reason !== undefined && request.reason.trim() !== '' ? request.reason : '应用提议的文件修改';
  rows.push([{ text: '描述：' }, { text: desc, style: ITALIC_STYLE }]);
  if (request.destinations !== undefined && request.destinations.length > 0) {
    rows.push([]);
    for (const dest of request.destinations) {
      rows.push([{ text: '目标：' }, { text: dest, style: BOLD_STYLE }]);
    }
  }
  return rows;
}

/** 按请求族构建逻辑行集（R145 ③ 四族分治） */
function buildBodyRows(request: ApprovalPanelRequest, theme: ResolvedTheme): StyledRow[] {
  switch (request.kind) {
    case 'exec': {
      // Exec 全屏：语法高亮全文，无 `$ ` 前缀
      const rows = highlightBashRows(request.command ?? '', theme);
      if (request.params !== undefined && request.params.length > 0) {
        rows.push([]);
        for (const p of request.params) {
          rows.push([{ text: `${p.label}: ${p.value}`, style: DIM_STYLE }]);
        }
      }
      return rows;
    }
    case 'apply-patch':
      return buildPatchRows(request, theme);
    case 'escalation': {
      // Permissions 全屏：Environment / Reason / Permission rule cyan 行
      const rows: StyledRow[] = [];
      if (request.environment !== undefined && request.environment.trim() !== '') {
        rows.push([{ text: 'Environment: ' }, { text: request.environment, style: BOLD_STYLE }]);
        rows.push([]);
      }
      if (request.reason !== undefined && request.reason.trim() !== '') {
        rows.push([{ text: 'Reason: ' }, { text: request.reason, style: ITALIC_STYLE }]);
        rows.push([]);
      }
      if (request.permissionRule !== undefined && request.permissionRule.trim() !== '') {
        rows.push([{ text: 'Permission rule: ' }, { text: request.permissionRule, style: CYAN_STYLE }]);
      }
      return rows;
    }
    case 'mcp-elicitation': {
      // McpElicitation 全屏：Server 行 + 空行 + 消息正文
      const rows: StyledRow[] = [[{ text: 'Server: ' }, { text: request.serverName ?? 'MCP', style: BOLD_STYLE }], []];
      const message = request.message ?? '';
      for (const line of message.split('\n')) {
        rows.push(line === '' ? [] : [{ text: line }]);
      }
      return rows;
    }
    case 'generic': {
      const rows: StyledRow[] = [[{ text: defaultApprovalQuestion(request), style: BOLD_STYLE }]];
      if (request.reason !== undefined && request.reason.trim() !== '') {
        rows.push([]);
        rows.push([{ text: '理由：' }, { text: request.reason, style: ITALIC_STYLE }]);
      }
      if (request.params !== undefined && request.params.length > 0) {
        rows.push([]);
        for (const p of request.params) {
          rows.push([{ text: `${p.label}: ${p.value}`, style: DIM_STYLE }]);
        }
      }
      return rows;
    }
  }
}

/** 将带样式逻辑行按嵌入 `\r?\n` 分段（保持逐段原样式，防多行粘连） */
function splitStyledRowByNewline(row: StyledRow): StyledRow[] {
  const paragraphs: StyledSegment[][] = [[]];
  for (const seg of row) {
    const clean = sanitizeDisplayText(seg.text);
    const parts = clean.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) paragraphs.push([]);
      const part = parts[i]!;
      if (part !== '') {
        paragraphs[paragraphs.length - 1]!.push(
          seg.style !== undefined ? { text: part, style: seg.style } : { text: part },
        );
      }
    }
  }
  return paragraphs;
}

/** 将不含换行的单段带样式逻辑行按目标列宽软折为若干视觉行（保留每字素原样式） */
function wrapSingleStyledParagraph(row: StyledRow, safeWidth: number): StyledRow[] {
  if (row.length === 0) return [[]];
  const fullText = row.map((seg) => seg.text).join('');
  if (fullText === '') return [[]];
  const styleAt: (Readonly<CellStyle> | undefined)[] = [];
  for (const seg of row) {
    for (let i = 0; i < seg.text.length; i++) styleAt.push(seg.style);
  }
  const graphemes = splitGraphemes(fullText);
  const offsets: number[] = new Array<number>(graphemes.length);
  for (let i = 0, cursor = 0; i < graphemes.length; i++) {
    offsets[i] = cursor;
    cursor += graphemes[i]!.length;
  }
  const out: StyledRow[] = [];
  for (const indices of wrapGraphemes(graphemes, { width: safeWidth, subsequentIndent: 0 })) {
    const pieces: StyledSegment[] = [];
    let start = 0;
    while (start < indices.length) {
      const style = styleAt[offsets[indices[start]!]!];
      let end = start + 1;
      while (end < indices.length && styleAt[offsets[indices[end]!]!] === style) end++;
      const text = indices
        .slice(start, end)
        .map((idx) => graphemes[idx]!)
        .join('');
      pieces.push(style !== undefined ? { text, style } : { text });
      start = end;
    }
    out.push(pieces);
  }
  return out.length > 0 ? out : [[]];
}

/** 将一条带样式逻辑行按嵌入 `\r?\n` 分段后逐段按目标列宽软折为若干视觉行（保留每字素原样式） */
function wrapStyledRow(row: StyledRow, width: number): StyledRow[] {
  if (row.length === 0) return [[]];
  const safeWidth = Math.max(1, width);
  const out: StyledRow[] = [];
  for (const paragraph of splitStyledRowByNewline(row)) {
    out.push(...wrapSingleStyledParagraph(paragraph, safeWidth));
  }
  return out.length > 0 ? out : [[]];
}

/** 按行内相对列将 `\t` 展平为空格（与 wrapGraphemes 的 8 列停靠与行宽钳制同源，防跨段 0 列估宽误截吞字） */
function expandViewerTabs(text: string, relCol: number, maxWidth: number): string {
  if (!text.includes('\t')) return text;
  let col = relCol;
  let out = '';
  for (const g of splitGraphemes(text)) {
    if (g === '\t') {
      const remaining = Math.max(0, maxWidth - col);
      const advance = Math.min(tabStopAdvance(col), remaining);
      out += ' '.repeat(advance);
      col += advance;
    } else {
      out += g;
      col += graphemeWidth(g);
    }
  }
  return out;
}

/**
 * 审批四族全屏查看件（实现 `OverlayContent`，声明 `presentation(): 'full'`）。
 * q / esc / ctrl+c 触发 `onExit` 回审批弹层（不中断 run，面板仍在场）。
 */
export class ApprovalFullscreenViewer implements OverlayContent {
  private readonly title: string;
  private readonly bodyRows: readonly StyledRow[];
  private readonly headStyle: Readonly<CellStyle>;
  private readonly onExit: () => void;
  private offset = 0;
  private viewportHeight = 1;
  private totalVisualRows = 0;
  private exited = false;

  constructor(options: ApprovalFullscreenViewerOptions) {
    const theme = options.theme ?? DEFAULT_THEME;
    this.title = fullscreenTitleFor(options.request);
    this.bodyRows = buildBodyRows(options.request, theme);
    this.headStyle = headStyleOf(theme);
    this.onExit = options.onExit;
  }

  /** 全屏呈现声明（R-d） */
  presentation(): ViewPresentation {
    return 'full';
  }

  /** 量高：头行 1 + 正文折行行数 + 底行提示 1 */
  measure(width: number): number {
    const visual = this.visualRows(width);
    return 1 + visual.length + 1;
  }

  /** 落位：铺底空格 → 居中/左对齐头行 → 可滚正文视口 → 底行键位提示 + 百分比 */
  render(buffer: CellBuffer, region: Region): void {
    if (region.width <= 0 || region.height <= 0) return;
    // 清屏底（owned 同屏换根与 inline 备屏统一覆盖）
    for (let r = 0; r < region.height; r++) {
      for (let c = 0; c < region.width; c++) {
        buffer.setCell(region.row + r, region.col + c, ' ');
      }
    }
    if (region.height < 2) {
      buffer.writeText(region.row, region.col, ellipsize(this.title, region.width), this.headStyle);
      return;
    }
    const header = `${VIEWER_HEAD_MARK} ${this.title}`;
    buffer.writeText(region.row, region.col, ellipsize(header, region.width), this.headStyle);

    const viewHeight = Math.max(0, region.height - 2);
    this.viewportHeight = Math.max(1, viewHeight);
    const visual = this.visualRows(region.width);
    this.totalVisualRows = visual.length;
    const maxOffset = Math.max(0, visual.length - viewHeight);
    if (this.offset > maxOffset) this.offset = maxOffset;
    if (this.offset < 0) this.offset = 0;

    for (let i = 0; i < viewHeight; i++) {
      const row = visual[this.offset + i];
      if (row === undefined) break;
      let col = region.col;
      const right = region.col + region.width;
      for (const seg of row) {
        if (col >= right) break;
        const avail = right - col;
        const expanded = expandViewerTabs(seg.text, col - region.col, region.width);
        const text = stringWidth(expanded) <= avail ? expanded : ellipsize(expanded, avail);
        col = buffer.writeText(region.row + 1 + i, col, text, seg.style);
      }
    }

    const percent = maxOffset > 0 ? Math.round((this.offset / maxOffset) * 100) : null;
    renderViewerHintBar(buffer, region, HINT_TEXT, percent);
  }

  /** 事件分发：q / esc / ctrl+c 退出回审批弹层；分页器键面滚动；其余层内终局 */
  handleEvent(event: InputEvent): boolean {
    if (event.kind === 'text') {
      if (event.text === 'q') {
        this.exitOnce();
        return true;
      }
      if (event.text === 'j') {
        this.scrollBy(1);
        return true;
      }
      if (event.text === 'k') {
        this.scrollBy(-1);
        return true;
      }
      if (event.text === ' ') {
        this.scrollBy(this.viewportHeight);
        return true;
      }
      return true;
    }
    if (event.kind !== 'key') return true;
    if (event.phase === 'release') return true;
    // esc 与 ctrl+c / q 同路退出回审批弹层（不中断 run）
    if (!event.ctrl && !event.alt && !event.shift && !event.meta && event.key === 'escape') {
      this.exitOnce();
      return true;
    }
    const action = pagerActionOf(event);
    switch (action) {
      case 'close':
        this.exitOnce();
        return true;
      case 'scroll-up':
        this.scrollBy(-1);
        return true;
      case 'scroll-down':
        this.scrollBy(1);
        return true;
      case 'page-up':
        this.scrollBy(-this.viewportHeight);
        return true;
      case 'page-down':
        this.scrollBy(this.viewportHeight);
        return true;
      case 'half-page-up':
        this.scrollBy(-Math.max(1, Math.floor(this.viewportHeight / 2)));
        return true;
      case 'half-page-down':
        this.scrollBy(Math.max(1, Math.floor(this.viewportHeight / 2)));
        return true;
      case 'jump-top':
        this.offset = 0;
        return true;
      case 'jump-bottom':
        this.offset = Math.max(0, this.totalVisualRows - this.viewportHeight);
        return true;
      default:
        return true;
    }
  }

  private visualRows(width: number): StyledRow[] {
    const out: StyledRow[] = [];
    for (const row of this.bodyRows) {
      out.push(...wrapStyledRow(row, width));
    }
    return out;
  }

  private scrollBy(delta: number): void {
    const maxOffset = Math.max(0, this.totalVisualRows - this.viewportHeight);
    this.offset = Math.min(Math.max(0, this.offset + delta), maxOffset);
  }

  private exitOnce(): void {
    if (this.exited) return;
    this.exited = true;
    this.onExit();
  }
}
