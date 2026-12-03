/**
 * Markdown 块布局分派件（批 10h 自 markdown.ts 拆出——块型 → 渲染行集）。
 *
 * 新增面（R1 批 10h）：GFM 表格（codex 双线制 + 自适应列宽 + 等分帽 +
 * weakRule 优先线色 + 逐列对齐 + 单元格级折行——V-3 注⑨④）；代码块自研
 * 高亮（五类 token → 主题键族）：开栏增量高亮（41 轮件 II——tokenizeLine
 * 逐行续算同词法器单源；codex 开栏即高亮对标）+ **R33 闭栏承接**（2026-12-02：
 * 闭栏路径同读 codeFoldCarry 逐行承接账——因开/闭同词法器单源恒同产出，闭栏帧
 * 复用已冻前缀行、只重算未承接分歧行，全等时零重排）；未知语言（开栏/闭栏同
 * 判据）诚实退单色。
 *
 * 观感定值（2026-10-10 R-3 观感翻档——codex markdown 渲染同构，规范 07
 * §4.3 ⑨；2026-10-01 界面美化役批 §⑥ 全项重定值承此）：标题 = 字面 #
 * 前缀保留呈现（渲染层重建）+ 六级属性梯度（H1 bold+underline / H2 bold /
 * H3 bold+italic / H4-6 italic）+ **headingText 键前景**（R08 连带件——# 前缀与
 * 正文同染；R-3「仅属性位」形翻档）；代码块裸文本形（│ 沟线与语言标签收尾双
 * 退役；2026-12-02 R31 起超宽行按词折多视觉行、不截断）；引用块 > 前缀 + 整行 quoteText
 * 行级基础色；列表每层 4 列缩进 + 无序全深度统一 '- '（BULLET_LADDER 轮换
 * 退役）染 **listMarker 键** + 有序数字右对齐两位染 **listMarkerOrdered 键**
 * （LightBlue 色板位——R08 连带件；几何不动：右对齐两位 + 原标点 + 起始号照源）；
 * hr 固定三 em-dash。表格 codex 双线制维持（表头 ━ 重线 + 表体行间 ─ 轻线、
 * 无纵向线——V-3 注⑨④）。
 */
import { ellipsize, splitGraphemes, stringWidth, type CellStyle } from '../../engine/index.js';
import type { ResolvedTheme } from '../theme/index.js';
import { blockGap, childGap, type MarkdownBlock } from './blocks.js';
import type { InlineSpan } from './inline.js';
import { resolveSpec, tokenizeLine, tokenStyle } from './highlight/index.js';
import type { CarryState, LanguageSpec } from './highlight/index.js';
import {
  DIM_STYLE,
  layoutParts,
  layoutSpans,
  prefixCells,
  spansWidth,
  type LayoutOptions,
  type StylePart,
  type StyledGrapheme,
} from './layout.js';

/**
 * 散文块折行档（R32——07 §4.1 L206「整行仅 URL 不预折（交终端软折）」）：markdown 层对
 * 整行仅 URL 的标题 / 段落行不预折（insert_history.rs:241-250 PreWrap ∧ URL-only ∧ 非混合
 * → 原样直写同律），主屏经 docRowToStyledLine 不裁格 + capStyledLine 不尾截贯通、终端
 * 软折、writeLine 账物理行；副屏（/history 等）取 ANSI 行后经 ScrollView 自折不丢字。
 * 代码块行 / 表格单元格维持 split（越宽即切——R31 标准路 / 单元格须可容）。
 */
const PROSE_WRAP: LayoutOptions = { urlOnly: 'unwrap' };

/** 表格列最小宽（三连定界形下限） */
const TABLE_MIN_COL = 3;

/** 对齐档值列最小宽（42 轮件 B——键值退化两档判据；codex MIN_ALIGNED_COMPACT_VALUE_WIDTH 对应位。撞名异值警示：codex 另有 MIN_VALUE_WIDTH=3 是另一量——本仓不采） */
const MIN_ALIGNED_VALUE_WIDTH = 12;

/** 行显示宽（stringWidth 行 aware 单源——R121 tab 按停靠位计宽；列宽 padding 算术消费） */
function rowWidth(row: readonly StyledGrapheme[]): number {
  let text = '';
  for (const cell of row) text += cell.grapheme;
  return stringWidth(text);
}

/** 空格格位填充（对齐 padding——无边样式） */
function padCells(count: number): StyledGrapheme[] {
  return count > 0 ? splitGraphemes(' '.repeat(count)).map((grapheme) => ({ grapheme, style: undefined })) : [];
}

/** 单元格视觉行按对齐位补齐到列宽（续行同对齐律） */
function alignCellRow(
  row: readonly StyledGrapheme[],
  colWidth: number,
  align: 'left' | 'center' | 'right' | null,
): StyledGrapheme[] {
  const pad = Math.max(0, colWidth - rowWidth(row));
  if (align === 'right') return [...padCells(pad), ...row];
  if (align === 'center') return [...padCells(Math.floor(pad / 2)), ...row, ...padCells(pad - Math.floor(pad / 2))];
  return [...row, ...padCells(pad)]; // null/left 缺省左
}

/** 表格线样式（V-3 注⑨——weakRule 混合现算弱线优先，键缺席回退 tableRule） */
function ruleStyle(theme: Readonly<ResolvedTheme>): Readonly<CellStyle> {
  return { fg: theme.weakRule ?? theme.tableRule };
}

/** 单元格最长 token 显示宽（空白分词〔tab 是分词空白〕、stringWidth 计宽——键值退化判据的碎片计量） */
function maxTokenWidth(spans: readonly InlineSpan[]): number {
  const text = spans.map((span) => span.text).join('');
  let max = 0;
  for (const token of text.split(/\s+/)) {
    if (token === '') continue;
    max = Math.max(max, stringWidth(token));
  }
  return max;
}

/**
 * 键值记录卡形（42 轮件 B——窄表格键值退化形）：碎片判据命中后全表退化——
 * 每条数据行一张记录卡（卡内逐列 label/value）、全列呈现无指路行。
 * 两档：对齐档（labelWidth + 2 + MIN_ALIGNED_VALUE_WIDTH ≤ width——label
 * bold 补齐 + ': ' + 值列折行续行拼前缀〔list-item 支路先例同形〕）/ 堆叠档
 * （label 行 bold 缩进 1 + 值行缩进 2——label 超宽 layoutSpans 折行不静默
 * 裁）；记录间 ─ 细线（ruleStyle 单源、随宽伸展形）；每视觉行尾空白裁；
 * 对齐位放弃（codex 签名同构——退化形无列宽概念）。
 */
function renderRecordRows(
  block: Extract<MarkdownBlock, { type: 'table' }>,
  width: number,
  theme: Readonly<ResolvedTheme>,
): StyledGrapheme[][] {
  const allCols = Math.max(block.header.length, ...block.rows.map((row) => row.length), 1);
  // labelWidth = max 表头显示宽（不帽——循 codex：键值形全列呈现须全名列宽）
  const labelWidth = Math.max(1, ...block.header.map((spans) => spansWidth(spans ?? [])));
  const aligned = labelWidth + 2 + MIN_ALIGNED_VALUE_WIDTH <= width;
  const valueWidth = Math.max(1, aligned ? width - labelWidth - 2 : width - 2);
  const rule = ruleStyle(theme);
  const rows: StyledGrapheme[][] = [];
  for (let i = 0; i < block.rows.length; i++) {
    if (i > 0) rows.push(prefixCells('─'.repeat(width), rule)); // 记录间细线（仅记录间；随宽伸展）
    const row = block.rows[i]!;
    for (let j = 0; j < allCols; j++) {
      const laidValue = layoutSpans(row[j] ?? [], valueWidth, theme);
      if (aligned) {
        // 对齐档：label 恒单行（表头宽 ≤ labelWidth = max——label 位不帽），
        // 首行 = label 补齐 + ': ' + 值首行；值续行拼 labelWidth+2 空格前缀
        //（前缀拼装形——list-item 支路先例同构）；空值至少 label 行一行
        const labelCells = (layoutSpans(block.header[j] ?? [], labelWidth, theme, { bold: true })[0] ?? []).slice();
        for (let r = 0; r < Math.max(1, laidValue.length); r++) {
          const line: StyledGrapheme[] = [];
          if (r === 0) line.push(...labelCells, ...padCells(labelWidth - rowWidth(labelCells)), ...prefixCells(': '));
          else line.push(...padCells(labelWidth + 2)); // 值续行对齐值列左缘
          if (r < laidValue.length) line.push(...laidValue[r]!);
          trimTrailingSpaces(line);
          rows.push(line);
        }
      } else {
        // 堆叠档：label 行（bold）缩进 1 + 值行缩进 2；label 超宽在 width−1
        //（下夹 1）布局折行不静默裁；空值零值行（仅 label 行）
        const laidLabel = layoutSpans(block.header[j] ?? [], Math.max(1, width - 1), theme, { bold: true });
        for (let r = 0; r < laidLabel.length; r++) {
          const line = [...prefixCells(' '), ...laidLabel[r]!];
          trimTrailingSpaces(line);
          rows.push(line);
        }
        for (let r = 0; r < laidValue.length; r++) {
          const line = [...prefixCells('  '), ...laidValue[r]!];
          trimTrailingSpaces(line);
          rows.push(line);
        }
      }
    }
  }
  return rows;
}

/** 行尾无样式空白裁（V-3 注⑨④——padding 空格不入行集：字节面/断言面双赢） */
function trimTrailingSpaces(line: StyledGrapheme[]): void {
  while (line.length > 0) {
    const last = line[line.length - 1]!;
    if (last.grapheme !== ' ' || last.style !== undefined) break; // 有样式位（内容空格）不裁
    line.pop();
  }
}

/**
 * 引用基色贯通单格（42 轮件 C——B 腿后处理）：无显式 fg 的格补 quoteText、
 * 显式 fg/bold 等属性位原样保留（与 R-3 行级基色落 fg 位同构——行内
 * code/link 色与标题属性梯度不丢；href 随字素原样携带）。
 */
function tintQuoteCell(cell: StyledGrapheme, quoteText: Readonly<CellStyle>['fg']): StyledGrapheme {
  return cell.style !== undefined && cell.style.fg !== undefined
    ? cell
    : { grapheme: cell.grapheme, href: cell.href, style: { ...cell.style, fg: quoteText } };
}

/**
 * 表格块 → 渲染行集（V-3 注⑨④ codex 双线制）：表头分隔 ━ 重线 + 表体逻辑行
 * 间 ─ 轻线、无纵向线（全框形 ┌┐└┘┬┴┼├┤│ 退役）、线色 weakRule 优先
 * tableRule 回退；列宽预算不扣纵线列（avail = width − 2×cols，列随纵线退役
 * 回收变宽）；行尾空白裁。
 */
function tableRows(
  block: Extract<MarkdownBlock, { type: 'table' }>,
  width: number,
  theme: Readonly<ResolvedTheme>,
): StyledGrapheme[][] {
  const allCols = Math.max(block.header.length, ...block.rows.map((row) => row.length), 1);
  // 键值退化判据（42 轮件 B——codex 同语义：窄表格列帽收缩致碎片化时改键值
  // 记录呈现）：全列集（列收缩**前**——键值形全列呈现无丢列）先算等分帽，
  // 再逐数据行逐列「最长 token 显示宽 > 列帽宽 min(natural, cap)」碎片计量
  //（只扫数据行——表头断 token 不触发；宽表 capAll 无穷 → colCap =
  // natural ≥ 任意 token 宽恒不触发，宽表零退化）。碎片行数 ≥ threshold
  //（单行表 1 / 多行表 max(2, ceil(rows/3))——少数碎片行是噪音不整表陪葬）
  // → 整表提前退化 renderRecordRows；列帽宽 ≥ MIN_ALIGNED_VALUE_WIDTH 免
  //（列够宽自然折行，无碎片病理）
  const naturalAll: number[] = [];
  for (let j = 0; j < allCols; j++) {
    const cells = [block.header[j], ...block.rows.map((row) => row[j])];
    naturalAll[j] = Math.max(TABLE_MIN_COL, ...cells.map((spans) => (spans === undefined ? 0 : spansWidth(spans))));
  }
  const availAll = Math.max(allCols * TABLE_MIN_COL, width - 2 * allCols);
  const totalAll = naturalAll.reduce((sum, w) => sum + w, 0);
  const capAll =
    totalAll > availAll ? Math.max(TABLE_MIN_COL, Math.floor(availAll / allCols)) : Number.POSITIVE_INFINITY;
  let fragmentedRows = 0;
  for (const row of block.rows) {
    let fragmented = false;
    for (let j = 0; j < allCols; j++) {
      const colCap = Math.min(naturalAll[j]!, capAll);
      if (colCap >= MIN_ALIGNED_VALUE_WIDTH) continue;
      if (maxTokenWidth(row[j] ?? []) > colCap) {
        fragmented = true;
        break;
      }
    }
    if (fragmented) fragmentedRows++;
  }
  const dataRows = block.rows.length;
  const threshold = dataRows === 1 ? 1 : Math.max(2, Math.ceil(dataRows / 3));
  if (fragmentedRows >= threshold) return renderRecordRows(block, width, theme);
  // 窄屏列收缩（挖掘 27 轮 [1]）：每列最窄占位 = TABLE_MIN_COL 3 + 两侧空
  // 2 = 5——双地板（avail≥cols×3 / cap≥3）保列宽下限使窄屏 tableWidth 恒
  // ≥5×cols 溢出视口，越界列下游 writeText 静默丢（markdown 逐游程无钳制
  // + cell 越界静默吸收）——整列裁失无指路。收缩到屏幕可容纳列数
  // floor(width/5)（≥1 下限），余列丢弃 + 末行「+ N 列更多」dim 指路
  //（诚实边界优于静默裁失；列宽地板是反退化取舍不动）
  const maxCols = Math.max(1, Math.floor(width / (TABLE_MIN_COL + 2)));
  const droppedCols = Math.max(0, allCols - maxCols);
  const cols = allCols - droppedCols;
  // 自然列宽 = 表头 + 数据行整格宽最大值（min 3）——全列前缀切片复用
  //（件 B 省算形：判据段已算全列，保留列不再重扫）
  const natural = naturalAll.slice(0, cols);
  // 可用内容预算 = 总宽 - 每列两侧空格（2×cols——V-3 注⑨④ 纵线退役零扣）；
  // 超预算走等分帽（更精的贪心再分配 v1 不做——列宽等分律）
  const avail = Math.max(cols * TABLE_MIN_COL, width - 2 * cols);
  const total = natural.reduce((sum, w) => sum + w, 0);
  const cap = total > avail ? Math.max(TABLE_MIN_COL, Math.floor(avail / cols)) : Number.POSITIVE_INFINITY;
  const colWidths = natural.map((w) => Math.min(w, cap));

  const rule = ruleStyle(theme);
  // 一行渲染：open-gap cell close-gap（cell 内容补齐列宽；列间 = close+open
  // 双空格分隔——无纵向线）+ 行尾无样式空白裁
  const renderLine = (cells: StyledGrapheme[][]): StyledGrapheme[] => {
    const line: StyledGrapheme[] = [];
    for (let j = 0; j < cols; j++) {
      const cell = cells[j] ?? [];
      line.push(...prefixCells(' '), ...cell, ...padCells(colWidths[j]! - rowWidth(cell)), ...prefixCells(' '));
    }
    trimTrailingSpaces(line);
    return line;
  };
  // 线行（双线制）：全表宽 = Σ列宽 + 2×cols 连续单字符——heavy ━（表头分隔
  // 重线）/ light ─（表体逻辑行间轻线），同键线色
  const tableWidth = colWidths.reduce((sum, w) => sum + w, 0) + 2 * cols;
  const ruleLine = (char: string): StyledGrapheme[] => prefixCells(char.repeat(tableWidth), rule);
  const heavy = ruleLine('━');
  const light = ruleLine('─');

  // 表头（整格 bold 位；头格同法 cell 级折行取前两行——两行仍超截断；任一
  // 头格折行即表头区整体两行高·列头对齐律）+ 重线 + 数据行（逻辑行间轻线；
  // 空表无轻线——头 + 重线即收）
  const laidHeader = block.header.map((spans, j) =>
    layoutSpans(spans ?? [], colWidths[j]!, theme, { bold: true }).slice(0, 2),
  );
  const rows: StyledGrapheme[][] = [];
  const headerHeight = Math.max(1, ...laidHeader.map((cells) => cells.length));
  for (let r = 0; r < headerHeight; r++) {
    rows.push(renderLine(laidHeader.map((cells) => cells[r] ?? [])));
  }
  rows.push(heavy); // 表头分隔重线（V-3 注⑨④——顶线随全框退役）
  for (let i = 0; i < block.rows.length; i++) {
    if (i > 0) rows.push(light); // 表体逻辑行间轻线（首行贴重线、末行后无底线）
    const row = block.rows[i]!;
    const laid = row.map((spans, j) => layoutSpans(spans ?? [], colWidths[j] ?? TABLE_MIN_COL, theme));
    const height = Math.max(1, ...laid.map((cells) => cells.length));
    for (let r = 0; r < height; r++) {
      const lineCells = laid.map((cells, j) =>
        alignCellRow(cells[r] ?? [], colWidths[j] ?? TABLE_MIN_COL, block.align[j] ?? null),
      );
      rows.push(renderLine(lineCells));
    }
  }
  // 收缩指路行：余列丢弃的诚实边界（溢出指示统一律「+ N 更多」族——列向形）。
  // 指路行文本自宽（CJK 宽 10 起步）在 width ≤9 时自身溢出被 cell 越界静默
  // 吸收——ellipsize 单源收口到 width（挖掘 28 轮 [12]：截断指路行对截断
  // 几何也诚实，省略号在场而非硬切口）
  if (droppedCols > 0) rows.push(prefixCells(ellipsize(`+ ${droppedCols} 列更多`, width), DIM_STYLE));
  return rows;
}

/**
 * 开栏代码块呈现承接账（渲染热路径 D4——流式尾块逐帧增量承接）。
 *
 * 问题形：流式开栏尾块每帧文本增长，blockEquals 的 code 支路先比
 * lines.length（blocks.ts）恒不相等 → MarkdownDoc 块级缓存每帧 miss →
 * 每帧对全量源行逐行重算呈现（尾块越长每帧白算越多）。
 *
 * 修法：呈现按源行独立——行产出只依赖（该行文本, bodyWidth, spec, theme,
 * 前行词法承载态），不随后续行增长变化，故按源行粒度承接（R-3 裸文本形
 * 下按源行存视觉行组——R31 起每源行可多行，账目与源行组 1:1）：
 * - 命中判据（内容键）= 记账 bodyWidth / spec / theme 相同 + 源行前缀逐行
 *   全等——跨块对象成立（tokenizeLine + foldCodeRows 纯函数确定性：同键
 *   同产出，引用复用即字节等价）。41 轮件 II 键扩四维：spec / theme 入键
 *   （语言表与主题均为单例引用比对；theme 对标 codex theme_revision）；
 * - 前缀行呈现结果按**引用复用**（零重算零分配——与 MarkdownDoc.fromBlocks
 *   块级承接同律的引用复用），自分歧行起增量重算（缩量/中行改写同样自
 *   分歧行起重算，不丢字不错位；词法承载链 per-line 入账——transducer 纯
 *   左到右：前缀行全等即承载链前缀全等，分歧行从账面承载态续算天然正确，
 *   免全量重算）；
 * - 闭栏帧（2026-12-02 R33）：因 41 轮件 II 开/闭已共用同一 tokenizeLine
 *   词法器且同产恒同，闭栏帧**只读承接**本账（命中同宽/同 spec/同主题 + 源行
 *   前缀全等即引用直承前缀，只重算分歧行起的新行，全等时零行重排——兑现「闭栏帧
 *   只重排未冻行」）；闭栏帧不覆写本账（防静态历史闭栏顶掉活跃流式开栏账）；
 *   换宽/换语言/换主题帧键失配自然全量重算；
 * - 单条目记账：开栏围栏必吃到文末 → 每文档至多一个开栏块；多文档交错
 *   渲染时键失配仅退化为全量重算（性能回退、无正确性风险）。
 */
export interface CodeFoldCarry {
  /** 记账时的代码体可用宽（R-3 裸文本形 = 全宽；换宽失配键） */
  readonly bodyWidth: number;
  /** 记账时的语言表引用（null = 未知语言单色腿；spec 为 languages.ts 模块级单例——引用比对即语言同一性；41 轮件 II 入键） */
  readonly spec: LanguageSpec | null;
  /** 记账时的主题引用（对标 codex theme_revision——失配退全量重算无正确性风险；41 轮件 II 入键） */
  readonly theme: Readonly<ResolvedTheme>;
  /** 记账时的首行显示起列（R121——tab 停靠位之本；换起列失配键） */
  readonly startColumn: number;
  /** 记账时的源行文本（前缀比对键——slice 防外側改写） */
  readonly lines: readonly string[];
  /** 每源行呈现产出的视觉行组（R31 起可多行——引用复用单元；外层账本不可改写，内层行集账面约定只读） */
  readonly rowsByLine: readonly StyledGrapheme[][][];
  /** 每源行行尾词法承载态（carries[i] = 行 i 扫后 carry，行 i+1 续算入参；41 轮件 II 入账） */
  readonly carries: readonly (CarryState | null)[];
}

/** 模块级单条目承接账（活跃开栏路径写回；开栏与闭栏两路只读承接） */
let codeFoldCarry: CodeFoldCarry | null = null;

/** 累计实际执行词法+折行布局的代码源行数（只增不减——供 StreamingMarkdown 性能回归观测） */
let codeLineLayoutCounter = 0;

/** 同步写入承接账（StreamingMarkdown 开栏追加式快路用——使闭栏帧退出快路时零重排无缝接管） */
export function syncCodeFoldCarry(carry: CodeFoldCarry): void {
  codeFoldCarry = carry;
}

/** 读取模块级承接账（StreamingMarkdown 快路激活 / 换宽帧按源行前缀承接——与 codeRows 同律复用） */
export function readCodeFoldCarry(): CodeFoldCarry | null {
  return codeFoldCarry;
}

/** 读取累计代码源行布局计数（性能回归观测用——单调递增） */
export function getCodeLineLayoutCounter(): number {
  return codeLineLayoutCounter;
}

/**
 * 单视觉行截断已退役（2026-12-02 R31——L196 ⑨「超宽不折行截断呈现」翻档）：超宽
 * 代码行改按词优先折（标准路，与 R32 同引擎——layoutParts 词界折 + 超宽 token
 * 字素切）、不加悬挂缩进、不加省略号；首行前导空白保留（对标来源 codex
 * tui/src/markdown.rs:38-66 render_markdown_for_viewport 逐行 word_wrap_line_with_source
 * ——textwrap 首行缩进保留 leading_spaces_preserved_on_first_line、续行顶格无
 * subsequent_indent）；每源行可产多视觉行（承接账 rowsByLine 本就按源行存行组）。
 */
function foldCodeRows(parts: readonly StylePart[], width: number, startColumn: number): StyledGrapheme[][] {
  return layoutParts(parts, width, { hangingIndent: false, startColumn });
}

/**
 * 单源行代码词法高亮与折行（41 轮件 II + R31 + R33 单源）：
 * 开栏增量、闭栏承接、流式开栏追加式快路三路共调本函数——同键恒产同视觉行集。
 * startColumn（R121）：首行显示起列——tab 停靠位之本（bullet 槽前缀 2 列）。
 */
export function renderCodeSourceLine(
  line: string,
  bodyWidth: number,
  spec: LanguageSpec | null,
  theme: Readonly<ResolvedTheme>,
  carryIn: CarryState | null,
  startColumn = 0,
): { readonly rows: StyledGrapheme[][]; readonly carryOut: CarryState | null } {
  codeLineLayoutCounter++;
  let parts: StylePart[];
  let carryOut: CarryState | null = null;
  if (spec === null) {
    // 未知语言：整行单段单色（每行独立——carry 恒 null）
    parts = [{ text: line, style: undefined }];
  } else {
    // 已知语言：单行词法续算 + 产出映射（plain→undefined，与 tokenize 全量同源单函数）
    const r = tokenizeLine(line, spec, carryIn);
    carryOut = r.carryOut;
    parts = r.tokens.map((token) => ({
      text: token.text,
      style: token.type === 'plain' ? undefined : tokenStyle(token.type, theme),
    }));
  }
  return { rows: foldCodeRows(parts, bodyWidth, startColumn), carryOut };
}

/**
 * 代码块 → 渲染行集（开栏增量高亮〔41 轮件 II〕+ 闭栏承接〔R33〕统一单管线——
 * 同词法器 tokenizeLine 逐行续算 + codeFoldCarry 逐源行引用复用，未知语言退单色；
 * R-3 裸文本形：无 │ 沟线、无语言标签收尾；R31：超宽行按词折多视觉行）。
 */
function codeRows(
  block: Extract<MarkdownBlock, { type: 'code' }>,
  width: number,
  theme: Readonly<ResolvedTheme>,
  startColumn: number,
): StyledGrapheme[][] {
  const bodyWidth = Math.max(1, width);
  const spec = resolveSpec(block.language);
  const prev =
    codeFoldCarry !== null &&
    codeFoldCarry.bodyWidth === bodyWidth &&
    codeFoldCarry.spec === spec &&
    codeFoldCarry.theme === theme &&
    codeFoldCarry.startColumn === startColumn
      ? codeFoldCarry
      : null;
  // 前缀比对：与承接账逐源行文本全等比对，首个分歧行前全部命中（词法承载链纯左到右：
  // 前缀行全等即各前行尾承载态全等——开栏与闭栏同词法器同产出，引用复用合法）
  let reuse = 0;
  if (prev !== null) {
    const maxReuse = Math.min(prev.lines.length, block.lines.length);
    while (reuse < maxReuse && prev.lines[reuse] === block.lines[reuse]) reuse++;
  }
  const rows: StyledGrapheme[][] = [];
  const rowsByLine: StyledGrapheme[][][] = [];
  const carries: (CarryState | null)[] = [];
  if (prev !== null) {
    for (let i = 0; i < reuse; i++) {
      const carried = prev.rowsByLine[i]!;
      rows.push(...carried);
      rowsByLine.push(carried);
      carries.push(prev.carries[i]!);
    }
  }
  // 分歧行起词法续算：承接段末位承载态作首行入参（无承接 = null 从零起）
  let carry: CarryState | null = reuse > 0 && prev !== null ? (prev.carries[reuse - 1] ?? null) : null;
  for (let i = reuse; i < block.lines.length; i++) {
    const rendered = renderCodeSourceLine(block.lines[i] ?? '', bodyWidth, spec, theme, carry, startColumn);
    carry = rendered.carryOut;
    rows.push(...rendered.rows);
    rowsByLine.push(rendered.rows);
    carries.push(carry);
  }
  // 仅开栏路径写回承接账（闭栏只读承接——防静态历史闭栏顶掉活跃流式开栏账）
  if (block.open === true) {
    codeFoldCarry = { bodyWidth, spec, theme, startColumn, lines: block.lines.slice(), rowsByLine, carries };
  }
  return rows;
}

/**
 * 标题属性梯度（R-3 六级——规范 07 §4.3 ⑨）：H1 bold+underline 属性位 /
 * H2 bold / H3 bold+italic / H4-6 italic（缩梯 ▍ 与 ─ 下划线行双退役——
 * 属性位承载全部层级语义）。
 */
function headingBaseStyle(level: number): Readonly<CellStyle> {
  if (level <= 1) return { bold: true, underline: true };
  if (level === 2) return { bold: true };
  if (level === 3) return { bold: true, italic: true };
  return { italic: true };
}

/**
 * 单块布局 → 渲染行集（块型分派；行首前缀 + 折行 + 层级缩进）。
 *
 * baseColumn（R31——列表绝对网格承载）：本块原点之上已被外层容器悬挂前缀占
 * 去的列数。列表项标记列 = 层级×4 − baseColumn（每层 4 列网格——对标来源
 * codex tui/src/markdown_render.rs:1152-1182 start_item：标记自带绝对缩进、
 * 外层列表缩进前缀不叠加；:2757-2786 prefix_spans：标记行取最内层标记、续行
 * 只叠最内层列表缩进）；引用是非列表容器——其 '> ' 前缀不计入网格（原样透传
 * baseColumn，嵌套列表在引用内另起网格：codex 引用前缀 + 列表标记同构）。
 * startColumn（R121——2026-12-03 tab 8 列停靠）：本块行集的**显示起列**（doc 级
 * bullet 槽前缀 2 列 + 外层容器前缀累加——标题 `# ` / 列表标记 / 引用 `> ` 逐层
 * 透传给子块），tab 停靠位以此为本（codex text_tabs.rs「including the synthetic
 * gutter」同律）；表格单元格按格自起列 0 计（格内 tab 罕见——近似注记）。
 */
export function blockRows(
  block: MarkdownBlock,
  width: number,
  theme: Readonly<ResolvedTheme>,
  baseColumn = 0,
  startColumn = 0,
): StyledGrapheme[][] {
  switch (block.type) {
    case 'heading': {
      // R-3：字面 # 前缀保留呈现（渲染层重建——HEADING_RE 剥 # 的解析语义
      // 不动、spans 仍纯正文）+ 六级属性梯度（前缀与正文同属性——base 传播）
      // + R08：headingText 键前景随 base 传播（# 前缀与正文同染——对标来源
      // codex MarkdownStyles h1-h6 = markup.heading scope 前景 + 属性位）
      const prefix = `${'#'.repeat(block.level)} `;
      const base: Readonly<CellStyle> = { fg: theme.headingText, ...headingBaseStyle(block.level) };
      const prefixWidth = prefix.length; // '#' 恒窄字符——长度即显示宽
      const body = layoutSpans(block.spans, Math.max(1, width - prefixWidth), theme, base, {
        ...PROSE_WRAP,
        startColumn: startColumn + prefixWidth, // R121：前缀已占列——tab 停靠位承接
      });
      return body.map((row, index) => [
        ...(index === 0 ? prefixCells(prefix, base) : prefixCells(' '.repeat(prefixWidth))),
        ...row,
      ]);
    }
    case 'paragraph': {
      // R32：逐源行独立折行（软换行即新视觉行——codex soft_break push_line；
      // 不 join 重折）；各行续行顶格（无悬挂缩进——bullet 槽前缀由主屏叠加）
      const rows: StyledGrapheme[][] = [];
      for (const line of block.lines) {
        rows.push(...layoutSpans(line, width, theme, undefined, { ...PROSE_WRAP, startColumn }));
      }
      return rows;
    }
    case 'list-item': {
      // R-3：每层 4 列缩进 + 无序全深度统一 '- '（BULLET_LADDER 轮换退役）；
      // 有序 marker 数字右对齐两位（1-99 正文列恒对齐——≥100 退化不破）。
      // R08：标记前景语义键分立——无序 = listMarker（codex markup.list scope
      // 同构）、有序 = listMarkerOrdered（codex ordered_list_marker LightBlue
      // 色板位同构）；起始号照源（block.marker 原样——不重编号）、原标点保留
      //（几何与标点不在 R08 翻档面）。
      // R31 容器化：标记列 = 层级×4 − baseColumn（外层悬挂前缀之上的额外缩进，
      // 负值钳 0）；首行 = 标记 + 首子块首行；续行与项内子块前缀 = 标记宽空格
      // （子块宽 = width − 标记宽；子块基列 = baseColumn + 标记宽——嵌套列表共享
      // 网格）；子块间距走 childGap（代码块前恒垫 / 嵌套列表起始不垫 / 兄弟项多行
      // 后补空行）；空项标记行占位
      const indentCols = Math.max(0, block.indent * 4 - baseColumn);
      let prefix: string;
      let prefixStyle: Readonly<CellStyle> | undefined;
      if (block.ordered) {
        const digits = block.marker.replace(/[.)]$/, ''); // marker 原样（'1.'/'2)'）
        const punct = block.marker.slice(digits.length);
        prefix = `${' '.repeat(indentCols)}${digits.padStart(2, ' ')}${punct} `;
        prefixStyle = { fg: theme.listMarkerOrdered };
      } else {
        prefix = `${' '.repeat(indentCols)}- `;
        prefixStyle = { fg: theme.listMarker };
      }
      const prefixWidth = prefix.length; // 标记段恒窄字符——长度即显示宽
      const innerWidth = Math.max(1, width - prefixWidth);
      const hang = prefixCells(' '.repeat(prefixWidth));
      const rows: StyledGrapheme[][] = [];
      let prevRowCount = 0; // 前子块渲染行数（childGap 第三参——兄弟项多行判据同律）
      for (let k = 0; k < block.children.length; k++) {
        const child = block.children[k]!;
        // 项内子块间距（childGap 单源；首子块不垫——codex first_item_block）
        if (k > 0 && prevRowCount > 0 && childGap(block.children[k - 1]!, child, prevRowCount) === 1) {
          rows.push([]); // 空行无悬挂前缀（金样：代码块前后空行整行空）
        }
        // 子块显示起列 = 本块起列 + 标记宽（首行标记 / 续行 hang 同宽——R121 tab 停靠位承接）
        const childRows = blockRows(child, innerWidth, theme, baseColumn + prefixWidth, startColumn + prefixWidth);
        prevRowCount = childRows.length;
        for (let r = 0; r < childRows.length; r++) {
          rows.push([...(k === 0 && r === 0 ? prefixCells(prefix, prefixStyle) : hang), ...childRows[r]!]);
        }
      }
      if (rows.length === 0) rows.push(prefixCells(prefix, prefixStyle)); // 空项：标记行占位
      return rows;
    }
    case 'code':
      return codeRows(block, width, theme, startColumn);
    case 'quote': {
      // 子块化渲染（42 轮件 C——引用内嵌套块，codex 同语义）：children 逐块
      // blockRows 递归（子块宽 width−2）+ 块间 blockGap 空行行（判据循顶层
      // 组装律——同类相邻不隔，gap 行同 '> ' 前缀）；基色贯通 B 腿后处理：
      // 子行集逐格无显式 fg 补 quoteText、显式 fg/属性位保留（code/link 色不丢，
      // 与 R-3 行级基色落 fg 位同构）；每视觉行行尾无样式空白裁；空块
      // 单行 '> ' 占位（空 children 占位行可被子块化改写——流式侧恒不稳）。
      // baseColumn 原样透传（引用前缀不计入列表网格——R31）
      const base: Readonly<CellStyle> = { fg: theme.quoteText };
      const innerWidth = Math.max(1, width - 2);
      const rows: StyledGrapheme[][] = [];
      let prevRowCount = 0; // 前子块渲染行数（blockGap 第三参——多行列表项判据同律）
      for (let k = 0; k < block.children.length; k++) {
        const child = block.children[k]!;
        // 引用内空行 = 子块分隔（blockGap 单源；前缀已有行才补——零行块不改判据）
        if (k > 0 && prevRowCount > 0 && blockGap(block.children[k - 1]!, child, prevRowCount) === 1) {
          rows.push(prefixCells('> ', base));
        }
        // 子块显示起列 = 本块起列 + '> ' 前缀宽（每视觉行同前缀——R121 tab 停靠位承接）
        const childRows = blockRows(child, innerWidth, theme, baseColumn, startColumn + 2);
        prevRowCount = childRows.length;
        for (const raw of childRows) {
          const row = [...raw];
          trimTrailingSpaces(row); // 裁在染色前（染色后无样式空白不可辨——内容空格不误伤）
          const line = prefixCells('> ', base);
          for (const cell of row) line.push(tintQuoteCell(cell, theme.quoteText));
          rows.push(line);
        }
      }
      if (rows.length === 0) return [prefixCells('> ', base)]; // 空 quote 单行占位
      return rows;
    }
    case 'table':
      return tableRows(block, width, theme);
    case 'hr':
      // R-3：固定三 em-dash（不随宽伸展——全宽 ╌ 虚线形退役；dim 维持）
      return [prefixCells('———', DIM_STYLE)];
  }
}
