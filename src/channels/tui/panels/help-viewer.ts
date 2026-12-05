/**
 * /help 帮助副屏件（07 §4.1 R7 批 10k——形态随 10k 定：副屏，命令册 + 键位册
 * 双源静态行集；ScrollView 装载滚动，HistoryViewer 同基建同键面）。
 *
 * - **双源内容**（R7 条款「内容源双册」；07 §4.1 命令面增补批扩读三源）：
 *   命令册 = 通道核命令注册面 + TUI 本地命令族（/status /debug /skills 等
 *   副屏/瞬时交互族——本地拦截不进通道核命令表）+ TUI 本地退出词（装配位
 *   合流注入）；键位册 = Keymap.actions 投影（解析后当前键集——用户覆盖
 *   生效形随动，按域分组呈现）；
 * - **隐藏位过滤**（2026-12-02 TUI 对标 Codex 批 R27 批注 ④）：hidden 命令
 *   （如 /quit 隐藏别名）只从命令册类消费面隐去——本件按位过滤不列；
 * - **静态行集**（快照档——同件 8 回看器快照律：构造后静态，返回主屏
 *   全帧补显；活体跟随挂账同源）；
 * - **退出键面（R157 只读 viewer 族定值——2026-12-03 TUI 对标 Codex 批 3a）**：q/Esc 收屏、
 *   Ctrl+C 收屏不打断（主屏再按 ctrl+c 打断）、Ctrl+D 归 ScrollView 半页下（不再
 *   退出进程；pager 键面全列见 keys/list-nav.ts）；
 * - **键位行两段着色（R158 ③——2026-12-03 3d 规范先行，07 篇 L245）**：`/help` 副屏维持
 *   全量命令册，键帽段 bold（`keys/hint.ts` 键名样式单源——与 `?` 速查覆盖层的「accent
 *   无 bold」分立）+「（不可覆盖）」次级段 dim；动作词默认前景。
 */
import type { CellBuffer, CellStyle, InputEvent, Region } from '../../engine/index.js';
import { DIM_STYLE, stringWidth } from '../../engine/index.js';
import { ScrollView } from '../scroll/scroll-view.js';
import type { VisualSegment } from '../editor/visual-lines.js';
import { shortIdOf } from '../backend/transcript.js';
import type { OverlayContent } from '../overlay/overlay.js';
import type { ActionScope, ActionView } from '../keys/registry.js';
import { hintLine, keyHintStyle } from '../keys/hint.js';
import { fitLine } from '../row-segments.js';
import { VIEWER_HEAD_MARK, headStyleOf, renderViewerHintBar, weakLineStyle } from './panel-chrome.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';

/** 命令册条目（装配位合流注入——通道核命令表 + TUI 本地命令族 + TUI 本地退出词） */
export interface HelpCommandEntry {
  readonly name: string;
  readonly description?: string;
  /**
   * 隐藏位（2026-12-02 TUI 对标 Codex 批 R27 批注 ④——hidden 命令只从命令册
   * 类消费面隐去：/help 命令册按位过滤；装配位透传注册面的 hidden 位，本件
   * 消费侧再滤一道——生产方漏滤亦不泄隐藏词）。缺省 false。
   */
  readonly hidden?: boolean;
}

/** 帮助面装配选项 */
export interface HelpViewerOptions {
  /** 命令册（name 无斜杠——本件拼 '/'） */
  readonly commands: readonly HelpCommandEntry[];
  /** 键位册（Keymap.actions 投影——解析后生效键集） */
  readonly actions: readonly ActionView[];
  readonly sessionId: string;
  readonly onExit: () => void;
  readonly onInterrupt?: (sessionId: string) => void;
  readonly onQuit?: () => void;
  /**
   * 主题（界面美化役 2026-10-01 美学批——头行 accent 着色注入位）：测试装配
   * 缺省 DEFAULT_THEME；主会话装配位已接线（tui-backend theme: this.theme，
   * 真值随 /themes 换装）。
   */
  readonly theme?: ResolvedTheme;
}

/** 域分组呈现名（键位册分组头——ActionScope 中文呈现单源） */
const SCOPE_LABELS: Readonly<Record<ActionScope, string>> = Object.freeze({
  global: '全局',
  chat: '对话', // 3a R156——chat 域推理步进两席随册扩
  thinking: '思考块',
  tools: '工具卡',
  editor: '编辑器',
  history: '回看器', // 挖掘 36 轮件 8 回溯 fork 批——'history' 域首枚随册扩
  mode: '模态编辑', // 39 池 P4·L——mode 域七席随册扩（默认关，/vim 开关）
  list: '列表', // 3a R157——list 域导航投影十席
  pager: '翻页', // 3a R157——pager 域分页投影九席
  approval: '审批', // Wave 3b R145 / R148(a)——approval 域模态审批两席
});

/** 底行键面提示 */
const HINT_TEXT = hintLine('q/esc 返回', '↑↓/pgup/pgdn/home/end 滚动');

/** key 事件窄化（text/ime/paste 归各分路） */
function asKey(event: InputEvent): (InputEvent & { kind: 'key' }) | null {
  return event.kind === 'key' ? (event as InputEvent & { kind: 'key' }) : null;
}

/** 无修饰命名键判 */
function isPlainKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/**
 * 帮助面内容件：ScrollView 子类 + OverlayContent（副屏 root——render 直收
 * 全屏 region）。行集构造后静态（快照档）。
 */
/** 键位行样式边界（R158 ③——writeSlice 分段写消费；下标 = 行内 UTF-16 码元） */
interface HelpKeyRange {
  /** 键帽段终点（`[0, keyEnd)` 取键名段样式——含无缺省键条的「未绑定」注记） */
  readonly keyEnd: number;
  /** 「（不可覆盖）」注记起点（可覆盖条目为 null——行尾无 dim 段） */
  readonly noteStart: number | null;
}

export class HelpViewer extends ScrollView implements OverlayContent {
  private readonly sessionId: string;
  /** 行集副本（writeSlice 分段写的取文源——基类行集私有） */
  private readonly helpLines: string[];
  /** 键位行样式边界（行下标 → 边界；非键位行不在表——委托基类行样式档） */
  private readonly keyRanges: ReadonlyMap<number, HelpKeyRange>;
  /** 键帽段样式（律三键名段单源——bold；亮底混色需探测色，本件未接终端色取 Reset + bold） */
  private readonly keyStyle: Readonly<CellStyle>;
  /** 「（不可覆盖）」次级段样式 */
  private readonly noteStyle: Readonly<CellStyle> = DIM_STYLE;
  private readonly onExit: (() => void) | undefined;
  /** 头行 accent 派生样式（theme 注入位——缺省 DEFAULT_THEME） */
  private readonly headStyle: Readonly<CellStyle>;
  /** 退出闭锁（同批多事件只退一次——q 与 Esc 竞发防御位） */
  private exited = false;

  constructor(options: HelpViewerOptions) {
    // 界面美化役 2026-10-01 美学批两档 + V-3 注⑨①取色承接：折行续行 2 空格悬
    // 挂 + 分段头弱线取色（`── 命令 ──` / `· 域` 两形经 panel-chrome 弱线样式
    // ——weakRule 在场整行弱线色、键缺席回退 dim）
    const theme = options.theme ?? DEFAULT_THEME;
    super({ hangingIndent: true, lineStyle: weakLineStyle(theme) });
    this.sessionId = options.sessionId;
    this.onExit = options.onExit;
    // onInterrupt / onQuit 随 R157 只读 viewer 族定值退役消费（ctrl+c 收屏不打断、
    // ctrl+d 半页下；options 键位保留供装配面零改兼容）
    this.headStyle = headStyleOf(theme);
    const built = buildHelpLinesWithRanges(options.commands, options.actions);
    this.helpLines = built.lines;
    this.keyRanges = built.keyRanges;
    this.keyStyle = keyHintStyle({ theme });
    this.setLines(built.lines);
    this.scrollToTop(); // 开屏锚顶（ScrollView 缺省贴尾为回看器语义——帮助册首段是命令头）
  }

  /**
   * 视口切片写出覆写（R158 ③ 两段着色）：键位条目行 = 键帽段 bold + 动作词默认前景 +
   * 「（不可覆盖）」dim（视觉段可跨边界——按边界逐段切写；续段悬挂缩进同基类）；
   * 非键位行（段头 / 分组头 / 命令册）委托基类（行样式档——分组头与段头弱线取色链承接）。
   */
  protected writeSlice(buffer: CellBuffer, region: Region, displayRow: number, seg: VisualSegment): void {
    const range = this.keyRanges.get(seg.line);
    if (range === undefined) {
      super.writeSlice(buffer, region, displayRow, seg);
      return;
    }
    const line = this.helpLines[seg.line] ?? '';
    const indentCols = seg.startCol > 0 ? this.continuationColsOfLine(seg.line) : 0;
    if (indentCols > 0) buffer.writeText(region.row + displayRow, region.col, ' '.repeat(indentCols));
    const start = seg.startCol;
    const end = start + seg.length;
    const cuts = [start];
    for (const bound of [range.keyEnd, range.noteStart]) {
      if (bound !== null && bound > start && bound < end) cuts.push(bound);
    }
    cuts.push(end);
    let cursor = region.col + indentCols;
    for (let index = 0; index + 1 < cuts.length; index++) {
      const from = cuts[index]!;
      const text = line.slice(from, cuts[index + 1]!);
      // 注记段 dim 优先于键帽段（两段不相交——noteStart 恒在 keyEnd 之后）
      const style =
        range.noteStart !== null && from >= range.noteStart
          ? this.noteStyle
          : from < range.keyEnd
            ? this.keyStyle
            : undefined;
      buffer.writeText(region.row + displayRow, cursor, text, style);
      cursor += stringWidth(text);
    }
  }

  /** 量高：头行 + 视口全量 + 底行提示（副屏 root 不经布局路） */
  measure(width: number): number {
    return 1 + super.measure(width) + 1;
  }

  /** 落位：头行（accent + fitLine 收口）→ 滚动视口（super.render）→ 底行提示（fitLine 收口） */
  render(buffer: CellBuffer, region: Region): void {
    if (region.height < 2) return; // 防御位（极小终端）
    // 界面美化役美学注④/⑤：头符 ◉（查看族——❓ emoji 宽度不稳弃用）+ accent 着色；
    // 非条目行 fitLine 收口（照 theme-picker 107-109 注释形移植）
    const head = `${VIEWER_HEAD_MARK} 命令与键位帮助 · 会话 ${shortIdOf(this.sessionId)}`;
    buffer.writeText(region.row, region.col, fitLine(head, region.width), this.headStyle);
    const viewHeight = region.height - 2;
    if (viewHeight > 0) {
      super.render(buffer, { row: region.row + 1, col: region.col, width: region.width, height: viewHeight });
    }
    // 界面美化役美学注⑤：底行提示 fitLine 收口补漏（窄屏不溢出）
    // 底行：键面提示 + 滚动位置读数（挖掘 31 轮 [5]——右缘 NN%，未溢出/窄窗/超帽提示态缺席）
    renderViewerHintBar(buffer, region, HINT_TEXT, this.scrollPercent());
  }

  /**
   * 事件分发（副屏内容终局消费——R157 只读 viewer 族定值，2026-12-03 TUI 对标 Codex 批 3a）：
   * Ctrl+C = 收屏不打断（主屏再按 ctrl+c 打断——同 R26 选择器族律）、q/Esc 收屏、
   * Ctrl+D 归 ScrollView 半页下（不再退出进程）、其余滚动键走 ScrollView PagerKeymap。
   */
  handleEvent(event: InputEvent): boolean {
    const k = asKey(event);
    if (k !== null && k.phase !== 'release') {
      // Ctrl+C = 收屏回主屏、不打断在飞 run（R157 只读 viewer 族；onInterrupt 柄保留供装配面兼容）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'c') {
        this.exit();
        return true;
      }
      if (isPlainKey(k, 'escape') || isPlainKey(k, 'q')) {
        this.exit();
        return true;
      }
    }
    if (event.kind === 'text' && event.text === 'q') {
      this.exit(); // kitty disambiguate 轨纯键打字走 text 事件——key 路防御同判
      return true;
    }
    super.handleEvent(event); // 滚动键（含 ctrl+d 半页下 / ctrl+u 半页上 / j·k / space·ctrl+f·ctrl+b）
    return true;
  }

  /** 退出（闭锁——单次） */
  private exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.onExit?.();
  }
}

/**
 * 帮助行集构造（纯函数——测试直锁消费）：命令册段（/name 对齐 + 描述）+
 * 键位册段（按域分组，键集对齐 + 标签；不可覆盖条目带注记——随册位非随域）。
 * 隐藏位过滤在命令册段入口（hidden 条目不进册——名列宽按过滤后可见集算）。
 */
export function buildHelpLines(allCommands: readonly HelpCommandEntry[], actions: readonly ActionView[]): string[] {
  return buildHelpLinesWithRanges(allCommands, actions).lines;
}

/**
 * 行集 + 键位行样式边界（HelpViewer 构造消费——与 `buildHelpLines` 同一拼式单源：
 * 条目行 = `键串.padEnd(keyCol) + 动作标签 + 注记`，边界按码元下标回推）。
 */
function buildHelpLinesWithRanges(
  allCommands: readonly HelpCommandEntry[],
  actions: readonly ActionView[],
): { readonly lines: string[]; readonly keyRanges: ReadonlyMap<number, HelpKeyRange> } {
  const lines: string[] = [];
  const keyRanges = new Map<number, HelpKeyRange>();
  // 隐藏位过滤（R27 批注 ④——消费侧按位再滤：命令册类消费面不列隐藏命令）
  const commands = allCommands.filter((cmd) => cmd.hidden !== true);
  // 命令册段：名列对齐（最宽名 + 2，帽 24——超宽名独行列）
  const nameCol = Math.min(24, Math.max(...commands.map((c) => c.name.length), 0) + 2);
  lines.push('── 命令 ──');
  if (commands.length === 0) lines.push('（暂无可用命令）');
  for (const cmd of commands) {
    const label = `/${cmd.name}`;
    // 多行描述拆行（2026-09-17 TUI 余量收官批）：description 源串可携内嵌
    // 换行（/goal 用法五连形）——行集契约是每元素一视觉逻辑行，裸 \n 字素
    // 直穿 cell 落终端被执行即行错位/滚屏（tmux e2e 抓获真缺陷）；首行挂
    // 名列、续行独立成行（源自带缩进的视觉形保留）
    const descLines = (cmd.description ?? '').split(/\r?\n/);
    lines.push(`${label.padEnd(nameCol)}${descLines[0] ?? ''}`.trimEnd());
    // 界面美化役 2026-10-01：续行按动态 nameCol 空格缩进（真实对齐缺陷——
    // 原续行顶格与首行描述列错位；源侧全角空格前缀已剥，缩进责任归本呈现件）
    for (const cont of descLines.slice(1)) lines.push(' '.repeat(nameCol) + cont.trimEnd());
  }
  // 键位册段：按域分组（册序内首见建组——ACTION_CATALOG 已按域聚集）
  lines.push('', '── 键位 ──');
  const keyCol = Math.min(28, Math.max(...actions.map((a) => a.keys.join(' / ').length), 0) + 2);
  let currentScope: ActionScope | null = null;
  for (const action of actions) {
    if (action.scope !== currentScope) {
      currentScope = action.scope;
      lines.push(`· ${SCOPE_LABELS[action.scope]}`);
    }
    // 无缺省键动作（R25 ③——候跑席 keys=[]：动作保留、可自绑）注记「未绑定」
    // ——裸标签无键段读者无从知其存在与可绑（键列对齐同册参与）
    const keys = action.keys.length > 0 ? action.keys.join(' / ') : '未绑定';
    // 注记随可覆盖性不随域（2026-10-03 三轮深扫批勘正——ctrl+p 等可覆盖
    // 全局键此前被按域一刀切误标「不可覆盖」，与 resolveKeybindings 受理其
    // 覆盖的事实相抵；判据真源 = ActionView.overridable 册位透传）
    const note = action.overridable ? '' : '（不可覆盖）';
    const padded = keys.padEnd(keyCol);
    keyRanges.set(lines.length, {
      keyEnd: keys.length,
      noteStart: note === '' ? null : padded.length + action.label.length,
    });
    lines.push(`${padded}${action.label}${note}`.trimEnd());
  }
  return { lines, keyRanges };
}
