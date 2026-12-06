/**
 * 一次性问答面板族（07 §4.3）：select / confirm 的主屏浮层实装 +
 * `ApprovalPanel` 审批弹层（R41 头形、单键直选、R145 头部折行与折叠、R148(a) 面板来源行、
 * R143 ④ esc 取消排队回调）。
 *
 * - select：建在 `ListSelectionView`（B7）之上，标题与头部按宽折行（R145 ②——退役旧单行截断），
 *   支持可选 `sourceLabel` 来源行（R148(a)）；
 * - confirm：Enter/y 确认 true、Esc/n 取消 false；支持可选 `sourceLabel` 来源行（R148(a)）；
 * - ApprovalPanel：声明 `presentation(): 'inline'` 与槽位 `fixedSlot(): 'approval'`；
 *   ① 粗体问句行（四族 + 通用兜底）按宽折行；② 来源行 / 线程行（bold + 空行）；
 *   ③ 理由（斜体）/ 文件修改描述与逐文件目标 / 附加权限规则（accent）；
 *   ④ 命令块 `$ ` 起头 + 全文多行 + bash 语法高亮（源头不截，超帽中段折叠 `[… 已省 N 行 · <key> 查看全部]`）；
 *   ⑤ 参数明细独立暗色副行（≤ 3 行）；⑥ 单键直选 y / n / a / p / d 按族取子集（与编号 1–9 共存，
 *   B7 G-2 裁定直选即执行）；⑦ `approval.open-fullscreen`（缺省 ctrl+a，与高亮行无关）开全屏查看；
 *   ⑧ `approval.open-thread`（缺省 o，仅 origin 在场）跳来源线程，无 origin 时层内终局；
 *   ⑨ esc 走 `onCancelQueue` 同路清空排队审批（列表内「取消」项维持只取消当前一件）。
 */
import type { CellBuffer, CellStyle, InputEvent, Region, Renderable } from '../../engine/index.js';
import {
  ansiColor,
  ellipsize,
  graphemeWidth,
  sanitizeDisplayText,
  splitGraphemes,
  stringWidth,
  tabStopAdvance,
  wrapGraphemes,
  wrapText,
} from '../../engine/index.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import { displayLabelChord, hintLine, type HintSegment } from '../keys/hint.js';
import { Keymap, keyEventToBinding } from '../keys/registry.js';
import { resolveSpec } from '../markdown/highlight/index.js';
import { tokenStyle, tokenizeLine, type CarryState } from '../markdown/highlight/scan.js';
import { defaultApprovalQuestion, type ApprovalOriginRef, type ApprovalPanelRequest } from '../blocks/approval-rule.js';
import { ListSelectionView } from '../surface/list-selection-view.js';
import type { SurfaceView, ViewCompletion, ViewPresentation } from '../surface/types.js';

/** 保守取消值（select——空串与撤销面同语义） */
export const SELECT_CANCELLED = '';

/** 审批面板头部缺省折叠行数上限（R145 ①：超帽触发中段折叠行「[… 已省 N 行 · ⌃a 查看全部]」） */
export const APPROVAL_HEADER_MAX_ROWS = 10;

/** 说明段样式（dim） */
const HINT_STYLE: Readonly<CellStyle> = Object.freeze({ dim: true });
const BOLD_STYLE: Readonly<CellStyle> = Object.freeze({ bold: true });
const ITALIC_STYLE: Readonly<CellStyle> = Object.freeze({ italic: true });

/** select 面板底行键位提示（R168——07 篇 L211「`SelectPanel` 增底行 `enter 选定 · esc 返回` 量高 +1」） */
const SELECT_FOOTER_HINT: readonly HintSegment[] = Object.freeze([
  { keys: 'enter', label: '选定' },
  { keys: 'esc', label: '返回' },
]);

/** 共享缺省 Keymap（未显式注入 keymap 的单测/直构路径兜底） */
const DEFAULT_KEYMAP = new Keymap();

/** 无修饰单字符 / 命名键匹配 */
function isPlainKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/** 键事件窄化（其他事件形面板不消费） */
function asKey(event: InputEvent): (InputEvent & { kind: 'key' }) | null {
  return event.kind === 'key' ? (event as InputEvent & { kind: 'key' }) : null;
}

/** 短 id 截断（8 位——来源行 / 线程行标题缺席兜底） */
function shortSessionId(sessionId: string): string {
  return sessionId.slice(0, 8);
}

/** 带样式片段与逻辑行（头渲染单源） */
interface HeaderSpan {
  readonly text: string;
  readonly style?: Readonly<CellStyle>;
}
type HeaderLine = readonly HeaderSpan[];

/** 将带样式逻辑行先按嵌入 `\r?\n` 分段（保留每段样式不跨行粘连） */
function splitHeaderLineByNewline(line: HeaderLine): HeaderLine[] {
  const paragraphs: HeaderSpan[][] = [[]];
  for (const seg of line) {
    // sanitizeDisplayText 会将 CRLF 归一为 LF 并保留 `\n`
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

/** 将不含换行的单段带样式逻辑行按宽软折为若干视觉行（保持逐字素样式不丢） */
function wrapSingleHeaderParagraph(line: HeaderLine, safeWidth: number): HeaderLine[] {
  if (line.length === 0) return [[]];
  const text = line.map((seg) => seg.text).join('');
  if (text === '') return [[]];
  const styleAt: (Readonly<CellStyle> | undefined)[] = [];
  for (const seg of line) {
    for (let i = 0; i < seg.text.length; i++) styleAt.push(seg.style);
  }
  const graphemes = splitGraphemes(text);
  const offsets: number[] = new Array<number>(graphemes.length);
  for (let i = 0, cursor = 0; i < graphemes.length; i++) {
    offsets[i] = cursor;
    cursor += graphemes[i]!.length;
  }
  const out: HeaderLine[] = [];
  for (const indices of wrapGraphemes(graphemes, { width: safeWidth, subsequentIndent: 0 })) {
    const pieces: HeaderSpan[] = [];
    let start = 0;
    while (start < indices.length) {
      const style = styleAt[offsets[indices[start]!]!];
      let end = start + 1;
      while (end < indices.length && styleAt[offsets[indices[end]!]!] === style) end++;
      const pieceText = indices
        .slice(start, end)
        .map((idx) => graphemes[idx]!)
        .join('');
      pieces.push(style !== undefined ? { text: pieceText, style } : { text: pieceText });
      start = end;
    }
    out.push(pieces);
  }
  return out.length > 0 ? out : [[]];
}

/** 将带样式逻辑行按嵌入 `\r?\n` 分段后逐段按宽软折为若干视觉行（保持逐字素样式不丢） */
function wrapHeaderLine(line: HeaderLine, width: number): HeaderLine[] {
  if (line.length === 0) return [[]];
  const safeWidth = Math.max(1, width);
  const out: HeaderLine[] = [];
  for (const paragraph of splitHeaderLineByNewline(line)) {
    out.push(...wrapSingleHeaderParagraph(paragraph, safeWidth));
  }
  return out.length > 0 ? out : [[]];
}

/** 按行内相对列展开 `\t` 为空格（与 wrapGraphemes 的 8 列停靠及行宽钳制同源，规避跨段 0 列估宽吞字与绝对列偏移） */
function expandHeaderTabs(text: string, relCol: number, maxWidth: number): string {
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

/** 将一条视觉行写入 CellBuffer（严格不越 region.width，跨段 `\t` 按行内相对列展平不误截） */
function writeHeaderLine(buffer: CellBuffer, row: number, col: number, width: number, line: HeaderLine): void {
  let x = col;
  const right = col + width;
  for (const seg of line) {
    if (x >= right) break;
    const avail = right - x;
    const expanded = expandHeaderTabs(seg.text, x - col, width);
    const text = stringWidth(expanded) <= avail ? expanded : ellipsize(expanded, avail);
    x = buffer.writeText(row, x, text, seg.style);
  }
}

/** 选项（value 是应答值、label 是呈现、hint 右侧说明段、displayShortcut 单键直选标注） */
export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly hint?: string;
  /** 可选单键直选字母（R41：审批面板各族子集 y / n / a / p / d） */
  readonly displayShortcut?: string;
}

/**
 * 视口帽感知面板协议（fx2-B）——**B7 起由 `SurfaceView.setMaxHeight` 取代**（编排层
 * `measureOverlayStack` 按 `setMaxHeight` 在场判帽感知）；本接口保留一版兼容再出，
 * 既有按名实现的调用方零破坏，后续批退役。
 */
export interface ViewportCapAware {
  /** 可用高帽（行——重复注入按最新值收敛；帽内恒满高原样呈现） */
  setMaxHeight(rows: number): void;
}

/** select 面板选项集 */
export interface SelectPanelOptions {
  readonly title?: string;
  /** 来源会话标签（R148(a)——异会话 ask 在问句之下呈现「会话：<label>」bold + 空行） */
  readonly sourceLabel?: string;
  /** 可选自定义头（供子类如 ApprovalPanel 注入结构化头部） */
  readonly header?: Renderable;
  /** 可选自定义页脚键位提示（缺省 `enter 选定 · esc 返回`） */
  readonly footerHint?: readonly HintSegment[];
  readonly options: readonly SelectOption[];
  /** 主题（一次性面板构造期定值——accent 派生标题样式；缺省 = DEFAULT_THEME） */
  readonly theme?: ResolvedTheme;
  /**
   * 退出进程柄（ctrl+d——与 esc 同路保守收层后转装配；副屏件族「先收屏
   * 再转 onQuit」同路，组合根接线：缺席 = ctrl+d 无退出义仅收层）。
   */
  readonly onQuit?: () => void;
}

/**
 * 按宽折行标题头（R145 ②——07 篇 L415 迁建注：退役旧单行 ellipsize，标题按宽折行；
 * R148(a)：sourceLabel 在场时在标题之下追加「会话：<label>」bold + 空行）。
 */
class WrappingTitleHeader implements Renderable {
  constructor(
    private readonly title: string | undefined,
    private readonly sourceLabel: string | undefined,
    private readonly titleStyle: Readonly<CellStyle>,
  ) {}

  measure(width: number): number {
    return this.buildLines(width).length;
  }

  render(buffer: CellBuffer, region: Region): void {
    const lines = this.buildLines(region.width);
    for (let i = 0; i < lines.length && i < region.height; i++) {
      writeHeaderLine(buffer, region.row + i, region.col, region.width, lines[i]!);
    }
  }

  private buildLines(width: number): HeaderLine[] {
    const safeWidth = Math.max(1, width);
    const out: HeaderLine[] = [];
    if (this.title !== undefined) {
      for (const wrapped of wrapText(this.title, safeWidth, { hangingIndent: false })) {
        out.push([{ text: wrapped, style: this.titleStyle }]);
      }
    }
    if (this.sourceLabel !== undefined && this.sourceLabel.trim() !== '') {
      out.push(...wrapHeaderLine([{ text: '会话：' }, { text: this.sourceLabel, style: BOLD_STYLE }], safeWidth));
      out.push([]);
    }
    return out;
  }
}

/**
 * 选择面板：单选浮层（B7 建在 `ListSelectionView` 之上；R145 ② 标题按宽折行；R148(a) 支持来源行）。
 */
export class SelectPanel extends ListSelectionView {
  /** 完成回调（Enter 选定 value / Esc 取消收 ''）——装配接线 */
  onFinish?: (value: string) => void;
  /** 选项应答值（行序对位——行模型只持 label / hint） */
  private readonly values: readonly string[];
  /** 完成态（单次语义——onFinish 触发前置位，防重入双 resolve） */
  private done = false;

  constructor(options: SelectPanelOptions) {
    const theme = options.theme ?? DEFAULT_THEME;
    const defaultHeader =
      options.header !== undefined
        ? options.header
        : options.title !== undefined || (options.sourceLabel !== undefined && options.sourceLabel.trim() !== '')
          ? new WrappingTitleHeader(options.title, options.sourceLabel, Object.freeze({ fg: theme.accent }))
          : undefined;
    super({
      items: options.options.map((option) => ({
        name: option.label,
        description: option.hint,
        ...(option.displayShortcut !== undefined ? { displayShortcut: option.displayShortcut } : {}),
      })),
      theme,
      header: defaultHeader,
      surface: 'panel',
      footerHint: options.footerHint ?? SELECT_FOOTER_HINT,
      onQuit: options.onQuit,
      onSelect: (_item, index) => this.finish(this.values[index] ?? SELECT_CANCELLED),
      onCancel: () => this.finish(SELECT_CANCELLED),
    });
    this.values = options.options.map((option) => option.value);
  }

  /** 单次完成路（触发后锁完成态） */
  protected finish(value: string): void {
    if (this.done) return;
    this.done = true;
    this.onFinish?.(value);
  }

  /** 是否已完成（供子类事件守卫查） */
  protected get isFinished(): boolean {
    return this.done;
  }

  /** 标记已完成（供子类在跳线程等非 onFinish 终结路径闭锁，避免裸组件二次回调） */
  protected markDone(): void {
    this.done = true;
  }

  /**
   * ctrl+c 结算钩（R26 ③——OverlayContent 协议）：与 esc 同路保守收层（''——
   * select 撤销面同语义；ApprovalPanel 由 askApproval 装配映射 'cancel'）。
   */
  onInterruptKey(): 'handled' {
    super.onInterruptKey();
    return 'handled';
  }
}

/** confirm 面板配置 */
export interface ConfirmPanelOptions {
  readonly message: string;
  /** 可选副题行（仅在两值选项形 `choices` 在场时呈现于标题之下，dim） */
  readonly subtitle?: string;
  /**
   * 两值选项形（Wave 3b R91 ①——安全项排前预选、光标可选的两项确认面板）：
   * 缺席 = 既有两键问答形（恒高 2 行、`enter/y 确认 · esc/n 取消`，逐字节零变化）；
   * 在场 = 内建两项 `ListSelectionView`（取消项 `cancelLabel` 排前预选 → `false`、
   * 确认项 `confirmLabel` 排后 → `true`；↑/↓ 移动、Enter 确认、Esc / ctrl+c 取消）。
   */
  readonly choices?: {
    /** 排前且预选的安全 / 取消项文案（选定 → `false`） */
    readonly cancelLabel: string;
    /** 排后的确认 / 执行项文案（选定 → `true`） */
    readonly confirmLabel: string;
  };
  /** 主题（仅 `choices` 两值选项形使用——复用 `ListSelectionView` 选中形；缺省 DEFAULT_THEME） */
  readonly theme?: ResolvedTheme;
  /** 来源会话标签（R148(a)——异会话 ask 在问句之下呈现「会话：<label>」bold + 空行） */
  readonly sourceLabel?: string;
  /** 确认键提示文案（缺省 'enter/y 确认'——双轨真可达后缺省明示 y） */
  readonly confirmHint?: string;
  /** 取消键提示文案（缺省 'esc/n 取消'——双轨真可达后缺省明示 n） */
  readonly cancelHint?: string;
  /**
   * 退出进程柄（ctrl+d——与 esc 同路保守收层〔false〕后转装配；副屏件族
   * 「先收屏再转 onQuit」同路，组合根接线：缺席 = ctrl+d 无退出义仅收层）。
   */
  readonly onQuit?: () => void;
}

/**
 * 确认面板：两键问答浮层（Enter/y → true、Esc/n → false——保守值 = 不动原状态）。
 *
 * 缺省键提示双轨明示（'enter/y 确认 · esc/n 取消'——2026-09-23 B2 翻档：
 * y/n text 轨修复后裸字母双轨真可达，缺省单键提示隐藏了实际可用键面；措辞
 * 与 memory-viewer 确认态行对齐）。显式传参覆盖能力保留（两 hint 各自可选）。
 *
 * B7：无列表形的两键问答——帧与键面零变化（键提示行维持 `hintLine` dim 既有调用位
 * 输出，R84 全载体迁移另批），仅补 `SurfaceView` 声明位（`presentation()` /
 * `completion()`）承接 `ViewStack`；编排层 `onFinish` 内同步关层——不双关不变量同
 * `SelectPanel`。居中确认弹层的新消费位走 `ListSelectionView.confirmation()`（R169）。
 *
 * Wave 3b R91 ①：`choices` 可选两值选项形——安全项排前预选、确认项排后，委托统一
 * 选择列表 `ListSelectionView` 承载（`presentation: 'inline'`、无数字直达防误触、
 * `setMaxHeight` 仅在两值选项形按实例挂接，既有两键形逐字节零变化）。
 * R148(a)：sourceLabel 在场时在问句之下追加「会话：<label>」bold + 空行。
 */
export class ConfirmPanel implements SurfaceView {
  /** 完成回调——装配接线（同 SelectPanel 形） */
  onFinish?: (confirmed: boolean) => void;
  /** 视口帽注入（仅 `choices` 两值选项形存在——既有两键形保持 unaware 恒高 2 行） */
  readonly setMaxHeight?: (rows: number) => void;
  private done = false;
  private outcome: ViewCompletion = 'active';
  private readonly message: string;
  private readonly sourceLabel: string | undefined;
  private readonly confirmHint: string;
  private readonly cancelHint: string;
  /** 退出进程柄（ctrl+d——收层后转装配；缺席 = 无退出义仅收层） */
  private readonly onQuit: (() => void) | undefined;
  /** 两值选项形委托列表（`choices` 缺席为 null，走既有两键问答形） */
  private readonly list: ListSelectionView | null;

  constructor(options: ConfirmPanelOptions) {
    this.message = options.message;
    this.sourceLabel =
      options.sourceLabel !== undefined && options.sourceLabel.trim() !== '' ? options.sourceLabel : undefined;
    this.confirmHint = options.confirmHint ?? 'enter/y 确认';
    this.cancelHint = options.cancelHint ?? 'esc/n 取消';
    this.onQuit = options.onQuit;
    if (options.choices !== undefined) {
      const { cancelLabel, confirmLabel } = options.choices;
      const list = new ListSelectionView({
        title: options.message,
        subtitle: options.subtitle,
        items: [{ name: cancelLabel, cancel: true }, { name: confirmLabel }],
        initialSelectedIndex: 0,
        theme: options.theme ?? DEFAULT_THEME,
        surface: 'panel',
        presentation: 'inline',
        autoNumberShortcuts: false,
        headerGap: 1,
        footerHint: SELECT_FOOTER_HINT,
        onQuit: options.onQuit,
        onSelect: () => this.finish(true),
        onCancel: () => this.finish(false),
      });
      this.list = list;
      this.setMaxHeight = (rows: number) => list.setMaxHeight(rows);
    } else {
      this.list = null;
    }
  }

  /** 呈现形声明（§5.2 R-b 缺省 inline——两键问答无 Centered 形） */
  presentation(): ViewPresentation {
    return 'inline';
  }

  /** 完成态声明（true → accepted / false → cancelled；`ViewStack.routeEvent` 据此自动弹栈） */
  completion(): ViewCompletion {
    return this.outcome;
  }

  /** 量高：两值选项形委托 `ListSelectionView`；既有两键形恒为消息 1 + 键提示 1 */
  measure(width: number): number {
    if (this.list !== null) return this.list.measure(width);
    void width;
    return this.sourceLabel !== undefined ? 4 : 2;
  }

  /** 落位：两值选项形委托 `ListSelectionView`；既有两键形铺底空格 → 消息 → 键提示（dim） */
  render(buffer: CellBuffer, region: Region): void {
    if (this.list !== null) {
      this.list.render(buffer, region);
      return;
    }
    for (let r = 0; r < region.height; r++) {
      for (let c = 0; c < region.width; c++) {
        buffer.setCell(region.row + r, region.col + c, ' ');
      }
    }
    const bottom = region.row + region.height;
    let y = region.row;
    if (y < bottom) {
      buffer.writeText(y, region.col, ellipsize(this.message, region.width));
      y += 1;
    }
    if (this.sourceLabel !== undefined) {
      if (y < bottom) {
        writeHeaderLine(buffer, y, region.col, region.width, [
          { text: '会话：' },
          { text: this.sourceLabel, style: BOLD_STYLE },
        ]);
        y += 1;
      }
      if (y < bottom) {
        // 来源行下空行（R148(a)）
        y += 1;
      }
    }
    if (y < bottom) {
      buffer.writeText(y, region.col, ellipsize(hintLine(this.confirmHint, this.cancelHint), region.width), HINT_STYLE);
    }
  }

  /**
   * 事件分发：两值选项形委托 `ListSelectionView`（↑/↓ 选择、Enter 确认当前项、
   * Esc / ctrl+c 取消）；既有两键形维持 Enter/y 确认、Esc/n 取消（保守值）。
   *
   * y/n 双轨同判：裸字母两轨都以 kind:'text' 事件到达（legacy 地面态
   * textRun 冲刷；kitty flag 1 下纯文本键也不产 CSI u）——text 轨判先于
   * asKey 短路（memory-viewer 确认态同形），否则 isPlainKey 分支永不可达
   * 即死键。
   */
  handleEvent(event: InputEvent): boolean {
    if (this.list !== null) return this.list.handleEvent(event);
    // text 轨双判：单字符整串等值（y/n）应答；其余 text 层内终局（模态独占）
    if (event.kind === 'text') {
      if (this.done) return true;
      if (event.text === 'y') {
        this.finish(true);
        return true;
      }
      if (event.text === 'n') {
        this.finish(false);
        return true;
      }
      return true;
    }
    const e = asKey(event);
    if (e === null) return true;
    if (e.phase === 'release' || this.done) return true;
    if (e.ctrl || e.alt || e.shift || e.meta) {
      if (e.ctrl && !e.alt && !e.shift && !e.meta && e.key === 'd') {
        this.finish(false);
        this.onQuit?.();
      } else if (e.ctrl && !e.alt && !e.shift && !e.meta && e.key === 'c') {
        this.onInterruptKey();
      }
      return true;
    }
    if (isPlainKey(e, 'enter') || isPlainKey(e, 'y')) {
      this.finish(true);
      return true;
    }
    if (isPlainKey(e, 'escape') || isPlainKey(e, 'n')) {
      this.finish(false);
      return true;
    }
    return true;
  }

  /** 单次完成路 */
  private finish(confirmed: boolean): void {
    if (this.done) return;
    this.done = true;
    this.outcome = confirmed ? 'accepted' : 'cancelled';
    this.onFinish?.(confirmed);
  }

  /** ctrl+c 结算钩（R26 ③——与 esc 同路保守收层 false；SelectPanel 同形） */
  onInterruptKey(): 'handled' {
    if (this.list !== null) {
      this.list.onInterruptKey();
      return 'handled';
    }
    this.finish(false);
    return 'handled';
  }
}

/* ---------------- R41 / R145 / R148(a) 审批弹层头部渲染件 ---------------- */

/** 对命令文本做 `$ ` 起头多行 bash 语法高亮（源头全文不截——R41 ③ / R145 ②） */
function buildCommandHeaderLines(command: string, theme: ResolvedTheme): HeaderLine[] {
  const spec = resolveSpec('bash');
  const rawLines = command.split('\n');
  const out: HeaderLine[] = [];
  let carry: CarryState | null = null;
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i]!;
    const spans: HeaderSpan[] = [];
    if (i === 0) spans.push({ text: '$ ' });
    if (spec === null) {
      if (line !== '') spans.push({ text: line });
    } else {
      const { tokens, carryOut } = tokenizeLine(line, spec, carry);
      carry = carryOut;
      for (const tok of tokens) {
        spans.push({
          text: tok.text,
          style: tok.type === 'plain' ? undefined : tokenStyle(tok.type, theme),
        });
      }
    }
    out.push(spans);
  }
  return out;
}

/**
 * 审批面板结构化头（R41 ①–④ + R145 ①②④ + R148(a)）：
 * - 按请求族渲染粗体问句 → [线程行 / 来源行] → 理由 / 描述与逐文件目标 / 附加权限规则 →
 *   `$ ` 语法高亮命令块 / MCP 消息 → 参数明细独立暗色副行（≤ 3 行）；
 * - 当展开视觉行数 > 头部高帽时，呈现中段折叠行 `[… 已省 N 行 · <key> 查看全部]`（dim，
 *   键名经 `keymap.keyText('approval.open-fullscreen')` 单源投影），保留首段问句与尾行。
 */
class ApprovalHeader implements Renderable {
  private dynamicCap: number | null = null;

  constructor(
    private readonly request: ApprovalPanelRequest,
    private readonly theme: ResolvedTheme,
    private readonly keymap: Keymap,
    private readonly maxRows: number,
    private readonly platform: NodeJS.Platform = process.platform,
  ) {}

  /** 外硬帽收敛注入（由 `ApprovalPanel.setMaxHeight` 联动调用） */
  setCap(rows: number | null): void {
    this.dynamicCap = rows;
  }

  /** 当前有效头部高帽（外动态帽与静态构造帽取小，允许降至 1 以解锁单行折叠分支） */
  private effectiveCap(): number {
    const cap = this.dynamicCap !== null ? Math.min(this.maxRows, this.dynamicCap) : this.maxRows;
    return Math.max(1, cap);
  }

  /** 全量未折叠逻辑行（按宽折为视觉行） */
  private expandedVisualLines(width: number): HeaderLine[] {
    const safeWidth = Math.max(1, width);
    const logical: HeaderLine[] = [];

    // ① 粗体问句行（按宽折行不截断）
    logical.push([{ text: defaultApprovalQuestion(this.request), style: BOLD_STYLE }]);

    const body: HeaderLine[] = [];

    // ② R148(a) 线程行与异会话来源行（问句之下、明细 / 命令块之上）
    if (this.request.origin !== undefined) {
      const threadName =
        this.request.origin.jobName !== undefined && this.request.origin.jobName.trim() !== ''
          ? this.request.origin.jobName
          : shortSessionId(this.request.origin.sessionId);
      body.push([{ text: '线程：' }, { text: threadName, style: BOLD_STYLE }]);
      body.push([]);
    }
    if (this.request.sourceLabel !== undefined && this.request.sourceLabel.trim() !== '') {
      body.push([{ text: '会话：' }, { text: this.request.sourceLabel, style: BOLD_STYLE }]);
      body.push([]);
    }

    // ③ 请求族主体内容
    if (this.request.kind === 'apply-patch') {
      const desc =
        this.request.reason !== undefined && this.request.reason.trim() !== ''
          ? this.request.reason
          : '应用提议的文件修改';
      body.push([{ text: '描述：' }, { text: desc, style: ITALIC_STYLE }]);
      const dests = this.request.destinations ?? [];
      if (dests.length === 0) {
        body.push([{ text: '目标：' }, { text: '未指定', style: BOLD_STYLE }]);
      } else {
        for (const dest of dests) {
          body.push([{ text: '目标：' }, { text: dest, style: BOLD_STYLE }]);
        }
      }
    } else {
      if (this.request.reason !== undefined && this.request.reason.trim() !== '') {
        body.push([{ text: '理由：' }, { text: this.request.reason, style: ITALIC_STYLE }]);
        body.push([]);
      }
      if (this.request.permissionRule !== undefined && this.request.permissionRule.trim() !== '') {
        const accentStyle: Readonly<CellStyle> = Object.freeze({ fg: this.theme.accent ?? ansiColor(6) });
        body.push([{ text: '权限规则：' }, { text: this.request.permissionRule, style: accentStyle }]);
        body.push([]);
      }
      // 命令块：exec 族，以及升权族（2026-12-05 YOLO 线 Stage 2b-①——07 §4.1 L417 本日批注 ③：
      // 单问后升权 ask 携 toolCall，面板在「权限规则：」行与理由行之外增命令块——`$ ` 起头
      // 命令全文 + 语法高亮，exec 族同形；命令缺席〔旧调用方〕不出块）
      if (
        (this.request.kind === 'exec' || this.request.kind === 'escalation') &&
        this.request.command !== undefined &&
        this.request.command !== ''
      ) {
        body.push(...buildCommandHeaderLines(this.request.command, this.theme));
      } else if (
        this.request.kind === 'mcp-elicitation' &&
        this.request.message !== undefined &&
        this.request.message !== ''
      ) {
        for (const line of this.request.message.split('\n')) {
          body.push(line === '' ? [] : [{ text: line }]);
        }
      }
    }

    // ④ 参数明细独立暗色副行（「显示名: 值」≤ 3 行）
    if (this.request.params !== undefined && this.request.params.length > 0) {
      if (body.length > 0 && body[body.length - 1]!.length > 0) body.push([]);
      for (const param of this.request.params.slice(0, 3)) {
        body.push([{ text: `${param.label}: ${param.value}`, style: HINT_STYLE }]);
      }
    }

    // 去除末尾多余空行
    while (body.length > 0 && body[body.length - 1]!.length === 0) body.pop();
    if (body.length > 0) {
      logical.push([]);
      logical.push(...body);
    }

    const visual: HeaderLine[] = [];
    for (const line of logical) {
      visual.push(...wrapHeaderLine(line, safeWidth));
    }
    return visual;
  }

  /** 按当前高帽计算呈现行集（超帽时中段插入 `[… 已省 N 行 · <key> 查看全部]` dim 行） */
  private foldedVisualLines(width: number, limitRows: number): HeaderLine[] {
    const all = this.expandedVisualLines(width);
    if (all.length <= limitRows) return all;
    if (limitRows <= 1) {
      return [[{ text: this.elisionText(all.length), style: HINT_STYLE }]];
    }
    // 中段折叠：至少保留首行（问句）+ 折叠行；容量 ≥ 3 时同时保留末 1 行
    const tailKeep = limitRows >= 3 ? 1 : 0;
    const headKeep = Math.max(1, limitRows - 1 - tailKeep);
    const omitted = all.length - headKeep - tailKeep;
    const elision: HeaderLine = [{ text: this.elisionText(omitted), style: HINT_STYLE }];
    return [...all.slice(0, headKeep), elision, ...(tailKeep > 0 ? all.slice(all.length - tailKeep) : [])];
  }

  /** 折叠提示文案（键名经 keyText 单源 + 平台投影，如 `⌃a` / `^a`） */
  private elisionText(omitted: number): string {
    const rawKey = this.keymap.keyText('approval.open-fullscreen');
    const keyLabel = rawKey !== '' ? displayLabelChord(rawKey, this.platform) : '';
    return keyLabel !== '' ? `[… 已省 ${omitted} 行 · ${keyLabel} 查看全部]` : `[… 已省 ${omitted} 行]`;
  }

  measure(width: number): number {
    const all = this.expandedVisualLines(width);
    return Math.min(all.length, this.effectiveCap());
  }

  render(buffer: CellBuffer, region: Region): void {
    if (region.width <= 0 || region.height <= 0) return;
    const lines = this.foldedVisualLines(region.width, Math.min(region.height, this.effectiveCap()));
    for (let i = 0; i < lines.length && i < region.height; i++) {
      writeHeaderLine(buffer, region.row + i, region.col, region.width, lines[i]!);
    }
  }
}

/** 构造审批面板页脚键位提示（R41 ⑤ + R148(a)：origin 在场时追加「o 查看线程」，keyText 单源） */
function buildApprovalFooterHint(request: ApprovalPanelRequest | undefined, keymap: Keymap): readonly HintSegment[] {
  const segments: HintSegment[] = [
    { keys: 'enter', label: '确认' },
    { keys: 'esc', label: '取消' },
  ];
  if (request?.origin !== undefined) {
    const threadKey = keymap.keyText('approval.open-thread');
    if (threadKey !== '') {
      segments.push({ keys: threadKey, label: '查看线程' });
    }
  }
  return segments;
}

/** 归一审批域空格键（`' '` → `'space'`，使改绑 `'space'` / `'spacebar'` 在 text 轨与 key 轨均可达） */
function normalizeApprovalKey(key: string): string {
  return key === ' ' ? 'space' : key;
}

/** 判断输入事件是否命中审批域某动作（支持 key 轨与单字符 text 轨——统一复用 `Keymap.actionMatches` 单源） */
function matchesApprovalAction(event: InputEvent, keymap: Keymap, actionId: string): boolean {
  if (event.kind === 'key') {
    if (event.phase === 'release') return false;
    const normalized = event.key === ' ' ? { ...event, key: 'space' } : event;
    return keymap.actionMatches(normalized, actionId);
  }
  if (event.kind === 'text' && event.text.length === 1) {
    const ch = event.text;
    const isUpper = ch >= 'A' && ch <= 'Z';
    return keymap.actionMatches(
      { key: normalizeApprovalKey(ch.toLowerCase()), ctrl: false, alt: false, meta: false, shift: isUpper },
      actionId,
    );
  }
  return false;
}

/** 视图固定区槽位声明（§5.3——编排层 `layoutFixed` 按声明位分组的读面） */
const APPROVAL_SLOT = 'approval';

/** 审批面板构造选项（在 `SelectPanelOptions` 之上扩展 R41 / R145 / R148(a) / R143 ④ 位） */
export interface ApprovalPanelOptions extends SelectPanelOptions {
  /** 结构化审批呈现载荷（在场即启用 R41 四族头形；缺席沿用 `SelectPanel` 兼容头形） */
  readonly request?: ApprovalPanelRequest;
  /** 键位册实例（单源解析 `approval.open-fullscreen` / `approval.open-thread`；缺省默认册） */
  readonly keymap?: Keymap;
  /** 头部折叠高帽（缺省 `APPROVAL_HEADER_MAX_ROWS = 10`） */
  readonly headerMaxRows?: number;
  /** 全屏查看回调（`approval.open-fullscreen` 命中触发——与高亮行无关、不关面板） */
  readonly onOpenFullscreen?: () => void;
  /** 查看来源线程回调（`approval.open-thread` 命中且 `request.origin` 在场时触发） */
  readonly onOpenThread?: (sessionId: string) => void;
  /** R143 ④：按 esc 取消审批前回调（供编排层清空排队审批并落「含排队 N 件」瞬时行） */
  readonly onCancelQueue?: () => void;
}

/**
 * 审批面板（R41 / R145 / R148(a) / R143 ④）：
 * - `presentation(): 'inline'` + `fixedSlot(): 'approval'`（inline 底栈带、owned Inline 视图替换 composer）；
 * - 兼容旧形 `new ApprovalPanel({ title, options })` 构造（B7 回归锁零破坏）；
 * - 传入 `request` 即启用 R41 四族头形、头部折叠、单键直选、全屏查看与来源线程跳转。
 */
export class ApprovalPanel extends SelectPanel {
  private readonly approvalHeader: ApprovalHeader | null;
  private readonly keymap: Keymap;
  private readonly origin: ApprovalOriginRef | undefined;
  private readonly onOpenFullscreen: (() => void) | undefined;
  private readonly onOpenThread: ((sessionId: string) => void) | undefined;
  private readonly onCancelQueue: (() => void) | undefined;
  private readonly optionCount: number;

  constructor(options: ApprovalPanelOptions) {
    const theme = options.theme ?? DEFAULT_THEME;
    const keymap = options.keymap ?? DEFAULT_KEYMAP;
    const approvalHeader =
      options.request !== undefined
        ? new ApprovalHeader(options.request, theme, keymap, options.headerMaxRows ?? APPROVAL_HEADER_MAX_ROWS)
        : null;
    super({
      ...options,
      theme,
      ...(approvalHeader !== null ? { header: approvalHeader } : {}),
      ...(options.request !== undefined && options.footerHint === undefined
        ? { footerHint: buildApprovalFooterHint(options.request, keymap) }
        : {}),
    });
    this.approvalHeader = approvalHeader;
    this.keymap = keymap;
    this.origin = options.request?.origin;
    this.onOpenFullscreen = options.onOpenFullscreen;
    this.onOpenThread = options.onOpenThread;
    this.onCancelQueue = options.onCancelQueue;
    this.optionCount = options.options.length;
  }

  presentation(): ViewPresentation {
    return 'inline';
  }

  /** 固定区槽位声明——编排层据此把审批面板编入底栈带段（`approval`），不走 `overlay` 段 */
  fixedSlot(): typeof APPROVAL_SLOT {
    return APPROVAL_SLOT;
  }

  /** 外硬帽注入时联动下调头部折叠帽，避免 `ListSelectionView` 以无键提示的 `[… N 行]` 覆写中段折叠行 */
  override setMaxHeight(maxHeight: number): void {
    super.setMaxHeight(maxHeight);
    if (this.approvalHeader !== null) {
      // 与 ListSelectionView.allocateAreas / layoutAreas 逐项同源：
      // 先扣 panel 表面上下 insetRows（userMessageBg 在场时为 2 行），再扣页脚行（inner ≥ 3 占 1 行）
      // 与最小选项行（≤ 3；headerGap 仅在 header 分配后仍有余量时才由 layoutAreas 给出，不预先扣占头高）；
      // 下限允许降至 1（解锁 ApprovalHeader.foldedVisualLines 单行折叠分支），保证 measure <= headerRows
      const insetRows = this.theme.userMessageBg !== undefined ? 2 : 0;
      const inner = Math.max(0, Math.floor(maxHeight) - insetRows);
      const footerRows = inner >= 3 ? 1 : 0;
      const contentHeight = inner - footerRows;
      const minRows = Math.min(Math.max(this.optionCount, 1), 3);
      const headBudget = Math.max(1, contentHeight - minRows);
      this.approvalHeader.setCap(headBudget);
    }
  }

  /**
   * 审批专属快捷键先于列表导航与单键直选分诊：
   * 1. `approval.open-fullscreen`（缺省 ctrl+a / ctrl+shift+a）→ 与高亮行无关，开全屏查看且面板仍在场；
   * 2. `approval.open-thread`（缺省 o）→ origin 在场置 done 并触发 `onOpenThread(origin.sessionId)`；无 origin 层内终局；
   * 3. `escape` → R143 ④ 先调 `onCancelQueue` 清空排队审批，再走父类取消当前面板（列表内取消项不走此支）；
   * 4. 以上三类动作的 `phase === 'repeat'` 事件直接消费返回 `true`（不重复派发、不透传进列表导航）。
   */
  override handleEvent(event: InputEvent): boolean {
    if (this.isFinished || this.completion() !== 'active') return true;
    const isRepeat = event.kind === 'key' && event.phase === 'repeat';
    if (matchesApprovalAction(event, this.keymap, 'approval.open-fullscreen')) {
      if (!isRepeat) this.onOpenFullscreen?.();
      return true;
    }
    if (matchesApprovalAction(event, this.keymap, 'approval.open-thread')) {
      if (!isRepeat && this.origin !== undefined) {
        this.markDone();
        this.onOpenThread?.(this.origin.sessionId);
      }
      return true; // 无 origin 或 repeat 均层内终局——不穿透、不选其他项
    }
    if (event.kind === 'key' && event.phase !== 'release' && keyEventToBinding(event) === 'escape') {
      if (isRepeat) return true;
      this.onCancelQueue?.();
    }
    return super.handleEvent(event);
  }
}

/**
 * 读视图的固定区槽位声明（声明位分诊单源）：声明 `fixedSlot()` 返 `'approval'` 即
 * 底栈带，其余（含未声明者）归 `overlay` 常规段。`renderFixed` 以本函数取代
 * `instanceof ApprovalPanel` 判据——零逻辑子类之外任何视图声明同位即同带。
 */
export function fixedSlotOf(view: SurfaceView): 'overlay' | 'approval' {
  const declared = (view as { fixedSlot?: () => unknown }).fixedSlot;
  return typeof declared === 'function' && declared.call(view) === APPROVAL_SLOT ? 'approval' : 'overlay';
}
