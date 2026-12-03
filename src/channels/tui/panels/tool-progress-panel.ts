/**
 * 工具实时进度面板（07 §4.1 呈现面件 5）——状态行上方的瞬时活动面板。
 *
 * - 行生命周期：`tool_execution_start` 建档（toolCallId→名+参数快照——**不建
 *   行**，首个 `tool_execution_update` 才建行）/ 后续 update 原位换行 /
 *   `tool_execution_end` 即摘行 / `clear()` 清板（agent_start·end·repaint
 *   三时点——瞬时面律：不入正文、不跨 repaint 保存）；
 * - 宽容解码（update 载荷契约面 `unknown`——03 §2.3 自由载荷，呈现侧零
 *   契约收紧）：string 形按换行拆行 / AgentToolResult 形〔content 块数组〕
 *   取文本块行序列（空行剔除、逐行消毒）/ 其余视为文本缺席退化为 ` • 名 …`；
 * - **宿主形**（R22——2026-12-02 TUI 对标 Codex 批 07 篇 L280 批注，在飞可见
 *   性之一）：头行 ` • 名` + **末 3 行各占一视觉行**——行形与 R28 折叠预览同
 *   轴（`  └ ` 首行 + 4 空格续行、整行 dim；对标来源 exec_cell/compact.rs:114-125
 *   运行中预览同形），视觉行计入帽 4；
 * - 帽 4 行 + 溢出行「+ N 更多」（N 按视觉行计）；**行首行号列**（挖掘 29 轮
 *   批 C 件 b——Codex tools 行号列兑现）：工具序 0 基 dim 右对齐槽（位数自适应
 *   = 末序位数；头行落号、预览续行/插件行集续行空槽对齐——edit diff 行号槽
 *   同律；溢出行无号空槽）；宿主行内容省略形收口（界面美化役 2026-10-01 ①
 *   ——超宽 … 记号；插件行集段序维持段级预算——结构化段非纯文本，与 tool-card
 *   卡体同律不另拼记号）；
 * - 与件 3 分职互补：状态行示「执行哪个工具」、本件行示「输出到哪了」；
 * - 插件面板行（2026-09-17 TUI 余量收官批③——07 §4.1 插件工具渲染钩子
 *   签名钉位）：行建行/原位换行时以当下快照现调 renderCall（tool_execution_
 *   update 驱动既有律不变——update 只驱时机不驱内容），行集命中即**整体
 *   替换该工具的面板行**（宿主头行 + 尾行形让位）、多行行集按视觉行计入面板
 *   帽 4 行；**零 update 的静默工具有进无面板行、renderCall 不触发**（在飞
 *   可见性归件 3 状态行不变）。回落恒在律：未命中/抛错/空行集 → 宿主缺省形
 *   （try/catch 单源 pluginLinesOf）。tone → 语义键着色（渲染时以当下主题直
 *   取——行集是呈现态非事实源，不缓存）。
 */
import {
  DIM_STYLE,
  ellipsize,
  stringWidth,
  truncateToWidth,
  type CellBuffer,
  type ColorValue,
  type Region,
  type Renderable,
} from '../../engine/index.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import { lookupToolRenderer, type RendererLine } from '../../renderers.js';
import { sanitizeLineText } from '../blocks/tool-card.js';
import { toolFaceZh } from '../../../contracts/index.js';

/** 帽内视觉行数（溢出行另计——spec 定形） */
const MAX_ROWS = 4;

/** 宿主形尾行预览行数（R22——末 3 行；对标来源 DETAIL_PREVIEW_LINES = 3 同值） */
const HOST_TAIL_LINES = 3;

/** 尾行首行转折前缀（`  └ `——R28 折叠预览 EXEC_WINDOW_PREFIX 同形；与 4 空格续行槽同 4 列对齐） */
const HOST_TAIL_PREFIX_FIRST = '  └ ';
/** 尾行续行槽（4 空格） */
const HOST_TAIL_PREFIX_REST = '    ';

/**
 * update 载荷宽容解码 → 文本行序列（null = 文本缺席）。R22 起行序列形：
 * - string 形按换行拆行（旧 decodeUpdateText 折叠空格单行——「网格行是单行
 *   物理面」前提随多行预览退役）；
 * - AgentToolResult 形：content 块数组的文本块行序拼接；
 * - 两形同律：逐行 sanitizeLineText（2026-09-21 第六役修复组 2——S2 宽度账
 *   族：CR/ESC 序列/其余 C0 剥除——修前仅 \n 折叠，\r 计宽 1 落格 0、ESC 后可
 *   打印载荷〔如 '[31m'〕照写落屏伪残留）+ trim、空行剔除；全空 = 缺席 null。
 */
export function decodeUpdateLines(update: unknown): string[] | null {
  const raw: string[] = [];
  if (typeof update === 'string') {
    raw.push(...update.split('\n'));
  } else if (
    typeof update === 'object' &&
    update !== null &&
    Array.isArray((update as { content?: unknown }).content)
  ) {
    // AgentToolResult 形：content 块数组——文本块行序列（块间行序拼接）
    for (const block of (update as { content: readonly unknown[] }).content) {
      if (
        typeof block === 'object' &&
        block !== null &&
        (block as { type?: unknown }).type === 'text' &&
        typeof (block as { text?: unknown }).text === 'string'
      ) {
        raw.push(...(block as { text: string }).text.split('\n'));
      }
    }
  } else {
    return null; // 数字/布尔/null/无 content 对象——文本缺席
  }
  const lines: string[] = [];
  for (const line of raw) {
    const cleaned = sanitizeLineText(line.trim());
    if (cleaned !== '') lines.push(cleaned);
  }
  return lines.length === 0 ? null : lines; // 全空白行 = 缺席
}

/** 建档条目（tool_execution_start 面事实——renderCall 在飞期快照的载荷源） */
interface ToolRecord {
  readonly name: string;
  readonly arguments: unknown;
}

/** 面板行（lines null = 宿主形；宿主形内 linesOf = 尾行序列，null = 文本缺席退化形） */
interface ProgressRow {
  readonly toolCallId: string;
  readonly name: string;
  /** 宿主形尾行序列（decodeUpdateLines 产物；null = 文本缺席 → 头行退化形 ` • 名 …`） */
  tailLines: readonly string[] | null;
  /** 插件行集（renderCall 现调产物——行集整体替换宿主形） */
  lines: readonly RendererLine[] | null;
}

/**
 * 展开后的可视行（宿主形头行 + 尾行 / 插件行集逐行——帽与溢出按视觉行计）。
 * 行号列（挂账 c 兑现——Codex tools 行号列）：ordinal = 源工具在 rows 的
 * 0 基序；first = 该视觉行是否行集/宿主形的头行（头行落号、续行空槽对齐）。
 * 宿主尾行槽：part = 'head'（` • 名`）/ 'tail-first'（`  └ `）/ 'tail-rest'（4 空格）。
 */
type VisualRow =
  | {
      readonly kind: 'host';
      readonly part: 'head' | 'tail-first' | 'tail-rest';
      readonly text: string;
      readonly ordinal: number;
    }
  | { readonly kind: 'plugin'; readonly line: RendererLine; readonly ordinal: number; readonly first: boolean };

/** 工具进度面板：正在流 partial 的工具各占一行（清板即零行） */
export class ToolProgressPanel implements Renderable {
  /** 建档表（toolCallId→名+参数快照——start 建档反查；end/clear 同摘） */
  private readonly records = new Map<string, ToolRecord>();
  private rows: ProgressRow[] = [];
  /**
   * 着色主题（插件段 tone → 语义键直取）：构造缺省 DEFAULT_THEME，tui-backend
   * injectTheme/applyPalette 换装注入（渲染时现取——主题换装下帧即生效）。
   */
  private theme: ResolvedTheme = DEFAULT_THEME;

  /** 主题注入（换装整体换引用——07 R2 纪律） */
  setTheme(theme: ResolvedTheme): void {
    this.theme = theme;
  }

  /** 建档不建行（名 + 参数快照供 update 反查——无档退 toolCallId 防御路径） */
  begin(toolCallId: string, name: string, args?: unknown): void {
    this.records.set(toolCallId, { name, arguments: args });
  }

  /** update 消费：已有行原位换行；无行建行（首 update 建行条款）。行内容 = 插件行集（命中）或宿主头行 + 尾行（回落） */
  applyUpdate(toolCallId: string, update: unknown): void {
    const tailLines = decodeUpdateLines(update);
    const existing = this.rows.find((row) => row.toolCallId === toolCallId);
    // 消费缝现调（07 钉位注）：行建行/原位换行两形都以当下快照调 renderCall
    const name = existing?.name ?? this.records.get(toolCallId)?.name ?? toolCallId;
    const lines = this.pluginLinesOf(toolCallId, name, this.records.get(toolCallId)?.arguments);
    if (existing !== undefined) {
      existing.tailLines = tailLines;
      existing.lines = lines;
      return;
    }
    this.rows.push({ toolCallId, name, tailLines, lines });
  }

  /**
   * 宿主形头行文案（R120 face 建议位）：插件声明 `face` 且未接管行集时，头行
   * 以动词 + 目标参数值替代工具名（` • 打开 <url>`——动作化文案）；按本行
   * `toolCallId` 直查对应参数快照（并发同工具各显各自目标）；未声明者恒形。
   */
  private hostHeadOf(name: string, toolCallId: string): string {
    const face = lookupToolRenderer(name)?.face;
    const verb = face !== undefined && typeof face.verb === 'string' ? sanitizeLineText(face.verb.trim()) : '';
    if (verb === '') return toolFaceZh(name);
    let target = '';
    const targetArg = face?.targetArg;
    if (typeof targetArg === 'string' && targetArg !== '') {
      const args = this.records.get(toolCallId)?.arguments;
      if (typeof args === 'object' && args !== null) {
        const val = (args as Record<string, unknown>)[targetArg];
        if (typeof val === 'string' && val.trim() !== '') target = sanitizeLineText(val.trim());
      }
    }
    return target === '' ? verb : `${verb} ${target}`;
  }

  /** end 即摘行（建档同摘——迟到 update 无档退 id 名） */
  end(toolCallId: string): void {
    this.rows = this.rows.filter((row) => row.toolCallId !== toolCallId);
    this.records.delete(toolCallId);
  }

  /** 清板（行与建档同清——agent_start·end·repaint 瞬时面律） */
  clear(): void {
    this.rows = [];
    this.records.clear();
  }

  /** 量高：清板 0；帽内视觉行数（宿主尾行/插件多行行集逐行计）+ 溢出行 */
  measure(width: number): number {
    void width; // 行单行制——宽度不敏感（截断吸收）
    if (this.rows.length === 0) return 0;
    const total = this.visualRows().length;
    return Math.min(total, MAX_ROWS) + (total > MAX_ROWS ? 1 : 0);
  }

  /**
   * 行集展开为可视行序列（宿主形 = 头行 ` • 名` + 末 3 行尾行 / 插件行集 =
   * 多行段序——均携源工具序）。宿主形三态：文本缺席 → 头行退化 ` • 名 …`
   * 零尾行；文本在场 → 头行 + 尾行（末 HOST_TAIL_LINES 条非空行——`  └ ` 首行
   * + 4 空格续行）。
   */
  private visualRows(): VisualRow[] {
    const visual: VisualRow[] = [];
    this.rows.forEach((row, ordinal) => {
      if (row.lines !== null) {
        row.lines.forEach((line, i) => visual.push({ kind: 'plugin', line, ordinal, first: i === 0 }));
        return;
      }
      // 名段用户面动词（V-0 注⑤——行呈现位转写，账存原始名；R120 face 建议位优先，按本行 toolCallId 取参）；注⑩：在飞工具行 = 列点位 •
      const headText = this.hostHeadOf(row.name, row.toolCallId);
      const head = row.tailLines === null ? ` • ${headText} …` : ` • ${headText}`;
      visual.push({ kind: 'host', part: 'head', text: head, ordinal });
      if (row.tailLines === null) return;
      const tail = row.tailLines.slice(-HOST_TAIL_LINES);
      tail.forEach((line, i) =>
        visual.push({ kind: 'host', part: i === 0 ? 'tail-first' : 'tail-rest', text: line, ordinal }),
      );
    });
    return visual;
  }

  /**
   * renderCall 现调（回落恒在律单源 try/catch）：查表命中且钩子在场 → 以在飞
   * 期快照调用；非空行集 = 插件面板行。未命中 / 抛错 / 空行集 / 坏形返回 →
   * null 宿主形（插件渲染器结构性不可劣化呈现面）。
   */
  private pluginLinesOf(toolCallId: string, name: string, args: unknown): readonly RendererLine[] | null {
    const hook = lookupToolRenderer(name)?.renderCall;
    if (hook === undefined) return null; // 未命中 / renderCall 钩子缺席
    try {
      const lines = hook({ toolCallId, toolName: name, arguments: args });
      // 空行集回落 + 坏形返回（非数组/行非数组/段非对象/段文本非字符串）同
      // 回落档——渲染路径零崩（07 §4.1 回落恒在律坏形档；挖掘 34 轮补齐：
      // 修前只查数组两层层级，段坏形穿透至渲染帧 sanitizeLineText(undefined)
      // 抛 TypeError 沿 root.render 无守卫链杀进程——对齐 tool-card 卡体位同档）
      if (!Array.isArray(lines) || lines.length === 0) return null;
      if (
        !lines.every(
          (line) => Array.isArray(line) && line.every((seg) => typeof (seg as { text?: unknown })?.text === 'string'),
        )
      ) {
        return null;
      }
      return lines;
    } catch {
      return null; // 抛错回落（钩子自身异常——段坏形已在校验位拦截）
    }
  }

  /** 落位：可视行逐行写（行号列 + 段序按 tone 语义键着色、越宽截断）；溢出行收尾 */
  render(buffer: CellBuffer, region: Region): void {
    // 段内夹取（挂账解挂批 C②——固定区段优先级截断）：分配段高可低于
    // measure 原值（低段「缩」形）——可见行数按段高容量收，不越段写；
    // 溢出行仅在有富余行时收尾
    const capacity = Math.min(MAX_ROWS, region.height);
    const visual = this.visualRows();
    // 行号列（挂账 c 兑现）：工具序 0 基 dim 右对齐槽——位数自适应 = 当前
    // 末序位数（rows.length-1）；面板元行（溢出行）无号空槽对齐
    const slotWidth = this.rows.length > 0 ? String(this.rows.length - 1).length : 0;
    const contentCol = region.col + slotWidth + (slotWidth > 0 ? 1 : 0); // 槽后 1 空格让位
    const contentWidth = region.width - (contentCol - region.col);
    const shown = visual.slice(0, capacity);
    shown.forEach((row, i) => {
      const line = region.row + i;
      // 序槽：宿主头行/插件行集首行落号、宿主尾行与行集续行空槽（edit diff 行号槽同律）
      const isFirst = row.kind === 'host' ? row.part === 'head' : row.first;
      if (slotWidth > 0) {
        const label = isFirst ? String(row.ordinal).padStart(slotWidth) : ' '.repeat(slotWidth);
        buffer.writeText(line, region.col, label, { dim: true });
      }
      if (row.kind === 'host') {
        if (row.part === 'head') {
          // 头行默认前景 + 省略形收口（界面美化役①——超宽 … 可辨）
          buffer.writeText(line, contentCol, ellipsize(row.text, contentWidth));
          return;
        }
        // 尾行：`  └ ` 首行槽 / 4 空格续行槽 + 内容，整行 dim（R28 折叠预览同轴——
        // 对标来源 `"  └ ".dim()` + 逐 span 叠 DIM）；内容帽让位槽宽后省略形收口
        const prefix = row.part === 'tail-first' ? HOST_TAIL_PREFIX_FIRST : HOST_TAIL_PREFIX_REST;
        const textBudget = contentWidth - prefix.length;
        buffer.writeText(line, contentCol, prefix, DIM_STYLE);
        if (textBudget > 0)
          buffer.writeText(line, contentCol + prefix.length, ellipsize(row.text, textBudget), DIM_STYLE);
        return;
      }
      // 插件行：段序逐段写（tone → 当下主题语义键直取；text/缺省无前景）。
      // 段文本构造位消毒先行（2026-09-21 第六役修复组 2——S2 宽度账族）：
      // renderCall 返回段文本是插件任意串（受理不拒），未经消毒时控制字素
      // 计宽 1（width 规则⑥）落格 0（cell 零控制字节律）——LF 被吞相邻词
      // 连排、col += stringWidth 超推致下一段起笔位留幽灵空列、ESC 序列的
      // 可打印载荷照写落屏。与 tool-card pluginLineToStyled 同输入面同律
      // （sanitizeLineText 单源：LF→空格 / tab 缺省保留〔R121 行 aware 停靠〕/ CR·ESC 序列剥除）。
      let col = contentCol;
      for (const seg of row.line) {
        const budget = contentCol + contentWidth - col;
        if (budget <= 0) break; // 行宽帽收口
        const text = truncateToWidth(sanitizeLineText(seg.text), budget);
        if (text !== '') {
          const fg: ColorValue | undefined = this.theme[seg.tone ?? 'text'];
          buffer.writeText(line, col, text, fg !== undefined ? { fg } : undefined);
          col += stringWidth(text);
        }
      }
    });
    const overflow = visual.length - shown.length;
    if (overflow > 0 && shown.length < region.height) {
      // 溢出行 ellipsize 收口（宿主行同律——窄窗裸直写硬截断无省略号）；
      // 无号空槽对齐（面板元行非工具行）
      if (slotWidth > 0) buffer.writeText(region.row + shown.length, region.col, ' '.repeat(slotWidth));
      buffer.writeText(region.row + shown.length, contentCol, ellipsize(`+ ${overflow} 更多`, contentWidth), {
        dim: true,
      });
    }
  }
}
