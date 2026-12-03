/**
 * Markdown 块布局分派件（批 10h 自 markdown.ts 拆出——块型 → 渲染行集）。
 *
 * 新增面（R1 批 10h）：GFM 表格（codex 双线制 + 列类型优先收缩律〔2026-12-03
 * R103 ② 翻档——替等分帽〕+ 键值记录形 / 原始管道行回退 + 零丢列 +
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
 * 行级基础色；列表每层 4 列缩进 + 无序全深度统一 `• `（2026-12-03 R102 ① 翻档：
 * `- ` 形退役）染 **listMarker 键** + 有序标记 `{:width$}. `（R102 ②：depth 1 单数字
 * 无前导空格、`N)` 归一 `N. `、起始号照源）染 **listMarkerOrdered 键**（LightBlue
 * 色板位——R08 连带件）+ 任务列表 `☐ `／`☑ `（R102 ③）；
 * hr 固定三 em-dash。表格 codex 双线制维持（表头 ━ 重线 + 表体行间 ─ 轻线、
 * 无纵向线——V-3 注⑨④）；列宽 = 列类型优先收缩律（R103 ②，见 tableRows）。
 */
import { splitGraphemes, stringWidth, type CellStyle } from '../../engine/index.js';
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
  spanStyle,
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

/** 表格列最小宽（三连定界形下限——列宽地板；可用预算 < 3/列 即列宽算不出） */
const TABLE_MIN_COL = 3;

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

/** 行尾无样式空白裁（V-3 注⑨④——padding 空格不入行集：字节面/断言面双赢） */
function trimTrailingSpaces(line: StyledGrapheme[]): void {
  while (line.length > 0) {
    const last = line[line.length - 1]!;
    if (last.grapheme !== ' ' || last.style !== undefined) break; // 有样式位（内容空格）不裁
    line.pop();
  }
}

/*
 * 表格列类型优先收缩律与键值记录形常量（2026-12-03 R103 ②——07 篇 L211 3c 规范
 * 先行；对标来源 codex markdown_render.rs:1682-1887 与 table_key_value.rs:18-27）。
 * 撞名异值警示：codex 另有 MIN_VALUE_WIDTH=3（记录形值列下限）——本仓同值另名。
 */
/** 记录形前导空格（FIELD_LEADING_PADDING） */
const RECORD_LEADING_PADDING = 1;
/** 记录形 label 与值列间距（FIELD_GAP） */
const RECORD_FIELD_GAP = 2;
/** 记录形值列宽下限（MIN_VALUE_WIDTH） */
const RECORD_MIN_VALUE_WIDTH = 3;
/** 对齐档最小值宽——全 Compact 列（MIN_ALIGNED_COMPACT_VALUE_WIDTH） */
const MIN_ALIGNED_COMPACT_VALUE_WIDTH = 12;
/** 对齐档最小值宽——含 Narrative／TokenHeavy 列（MIN_ALIGNED_EXPANSIVE_VALUE_WIDTH） */
const MIN_ALIGNED_EXPANSIVE_VALUE_WIDTH = 24;
/** 可扫读下限：TokenHeavy／Narrative 列宽低于此且碎片／高耸即计退化行 */
const MIN_SCANNABLE_TOKEN_HEAVY_WIDTH = 12;
const MIN_SCANNABLE_NARRATIVE_WIDTH = 12;
/** 宽舒格「拥挤」行数门（CRAMPED_EXPANSIVE_CELL_LINES） */
const CRAMPED_EXPANSIVE_CELL_LINES = 4;
/** Narrative 格「灾难」行数门（CATASTROPHIC_NARRATIVE_CELL_LINES） */
const CATASTROPHIC_NARRATIVE_CELL_LINES = 7;
/** 堆叠档值行缩进（STACKED_VALUE_INDENT） */
const STACKED_VALUE_INDENT = 2;
/** 软地板可读宽（Narrative／TokenHeavy 列地板；Compact 列正文 token 地板上限） */
const SOFT_FLOOR_READABLE_WIDTH = 16;
/** TokenHeavy 判据：token 显示宽 ≥ 此值记长 token */
const LONG_TOKEN_WIDTH = 20;
/** Narrative 判据：格均词数 / 格均显示宽门 */
const NARRATIVE_AVG_WORDS = 4;
const NARRATIVE_AVG_WIDTH = 28;

/** 表格列类型（对标来源 codex TableColumnKind） */
type ColumnKind = 'narrative' | 'token-heavy' | 'compact';

/** 逐列统计（列宽分配与记录形触发判据的共用输入——对标来源 TableColumnMetrics） */
interface ColumnMetrics {
  /** 表头 + 全数据行整格显示宽最大值 */
  readonly maxWidth: number;
  /** 表头最长空白分词 token 宽 */
  readonly headerTokenWidth: number;
  /** 数据行最长 token 宽 */
  readonly bodyTokenWidth: number;
  readonly kind: ColumnKind;
}

/** 单元格空白分词 token 显示宽序列（空 token 剔除） */
function tokenWidths(spans: readonly InlineSpan[]): number[] {
  return spans
    .map((span) => span.text)
    .join('')
    .split(/\s+/)
    .filter((token) => token !== '')
    .map((token) => stringWidth(token));
}

/** 单元格最长 token 显示宽（无 token = 0） */
function longestTokenWidth(spans: readonly InlineSpan[]): number {
  let max = 0;
  for (const width of tokenWidths(spans)) max = Math.max(max, width);
  return max;
}

/**
 * 逐列统计（对标来源 collect_table_column_metrics :1722-1788）：列类型判据——
 * TokenHeavy = 长 token（宽 ≥ 20）数 ≥ 其余 token 数；Narrative = 格均 ≥ 4 词或
 * 格均宽 ≥ 28；其余 Compact。表头计入 max_width；格均统计只扫有词的数据格。
 */
function collectColumnMetrics(
  header: readonly (readonly InlineSpan[])[],
  rows: readonly (readonly (readonly InlineSpan[])[])[],
  columnCount: number,
): ColumnMetrics[] {
  const metrics: ColumnMetrics[] = [];
  for (let column = 0; column < columnCount; column++) {
    const headerCell = header[column] ?? [];
    const headerPlain = headerCell.map((span) => span.text).join('');
    const headerTokenWidth = longestTokenWidth(headerCell);
    let maxWidth = spansWidth(headerCell);
    let bodyTokenWidth = 0;
    let bodyTokenCount = 0;
    let longBodyTokenCount = 0;
    let totalWords = 0;
    let totalCells = 0;
    let totalCellWidth = 0;
    for (const row of rows) {
      const cell = row[column] ?? [];
      maxWidth = Math.max(maxWidth, spansWidth(cell));
      const plain = cell.map((span) => span.text).join('');
      let wordCount = 0;
      for (const tokenWidth of tokenWidths(cell)) {
        bodyTokenWidth = Math.max(bodyTokenWidth, tokenWidth);
        if (tokenWidth >= LONG_TOKEN_WIDTH) longBodyTokenCount++;
        wordCount++;
      }
      if (wordCount > 0) {
        bodyTokenCount += wordCount;
        totalWords += wordCount;
        totalCells++;
        totalCellWidth += stringWidth(plain);
      }
    }
    const avgWordsPerCell =
      totalCells === 0 ? headerPlain.split(/\s+/).filter((t) => t !== '').length : totalWords / totalCells;
    const avgCellWidth = totalCells === 0 ? stringWidth(headerPlain) : totalCellWidth / totalCells;
    const kind: ColumnKind =
      longBodyTokenCount > 0 && longBodyTokenCount >= bodyTokenCount - longBodyTokenCount
        ? 'token-heavy'
        : avgWordsPerCell >= NARRATIVE_AVG_WORDS || avgCellWidth >= NARRATIVE_AVG_WIDTH
          ? 'narrative'
          : 'compact';
    metrics.push({ maxWidth, headerTokenWidth, bodyTokenWidth, kind });
  }
  return metrics;
}

/**
 * 收缩前的偏好地板（对标来源 preferred_column_floor :1796-1804）：Narrative／
 * TokenHeavy 列保 16 宽软地板；Compact 列取表头 token 与正文 token（帽 16）较大者；
 * 夹到 [3, max_width]（max_width < 3 的窄列可低于 3——codex 同形）。
 */
function preferredColumnFloor(metrics: ColumnMetrics): number {
  const tokenTarget =
    metrics.kind === 'compact'
      ? Math.max(metrics.headerTokenWidth, Math.min(metrics.bodyTokenWidth, SOFT_FLOOR_READABLE_WIDTH))
      : SOFT_FLOOR_READABLE_WIDTH;
  return Math.min(Math.max(tokenTarget, TABLE_MIN_COL), metrics.maxWidth);
}

/**
 * 按优先级收缩列宽（对标来源 shrink_columns :1813-1887）：TokenHeavy 先让、
 * Narrative 次之、Compact 最后；同类内对「超地板余量」二分均摊（余量多的列先收，
 * 形状相近的列保持均衡）。返回未能收回的余额（> 0 = 地板下也放不下）。
 */
function shrinkColumns(
  widths: number[],
  floors: readonly number[],
  metrics: readonly ColumnMetrics[],
  amount: number,
): number {
  let remaining = amount;
  for (const kind of ['token-heavy', 'narrative', 'compact'] as const) {
    const ofKind = (fn: (index: number) => number): number => {
      let sum = 0;
      for (let index = 0; index < widths.length; index++) if (metrics[index]!.kind === kind) sum += fn(index);
      return sum;
    };
    const slackTotal = ofKind((index) => Math.max(0, widths[index]! - floors[index]!));
    const toRemove = Math.min(remaining, slackTotal);
    if (toRemove === 0) continue;
    // 二分找均摊帽 cap：使各列「余量 − cap」之和不超过 to_remove 的最小 cap
    let low = 0;
    let high = ofKind((index) => Math.max(0, widths[index]! - floors[index]!));
    while (low < high) {
      const cap = low + Math.floor((high - low) / 2);
      const removed = ofKind((index) => Math.max(0, Math.max(0, widths[index]! - floors[index]!) - cap));
      if (removed > toRemove) low = cap + 1;
      else high = cap;
    }
    const cap = low;
    let removed = 0;
    for (let index = 0; index < widths.length; index++) {
      if (metrics[index]!.kind !== kind) continue;
      const reduction = Math.max(0, Math.max(0, widths[index]! - floors[index]!) - cap);
      widths[index]! -= reduction;
      removed += reduction;
    }
    let remainder = toRemove - removed;
    for (let index = 0; index < widths.length && remainder > 0; index++) {
      if (metrics[index]!.kind === kind && Math.max(0, widths[index]! - floors[index]!) === cap) {
        widths[index]! -= 1;
        remainder--;
      }
    }
    remaining -= toRemove;
    if (remaining === 0) break;
  }
  return remaining;
}

/**
 * 列宽分配（对标来源 compute_column_widths :1682-1720——列类型优先收缩律，
 * 替 2026-10-15 挖掘 27 轮等分帽律）：各列自然宽起步 → 软地板（地板总和超预算时
 * 地板自身按同序收缩到 3）→ 总宽超预算按优先级收缩；可用预算 < 3/列 或收到
 * 地板仍放不下 → null（调用位转记录形 / 原始管道行）。
 */
function computeColumnWidths(metrics: readonly ColumnMetrics[], available: number): number[] | null {
  const widths = metrics.map((col) => Math.max(col.maxWidth, TABLE_MIN_COL));
  if (available < metrics.length * TABLE_MIN_COL) return null;
  const floors = metrics.map((col) => preferredColumnFloor(col));
  const floorTotal = floors.reduce((sum, width) => sum + width, 0);
  if (floorTotal > available) {
    shrinkColumns(
      floors,
      floors.map(() => TABLE_MIN_COL),
      metrics,
      floorTotal - available,
    );
  }
  const total = widths.reduce((sum, width) => sum + width, 0);
  if (total > available) {
    const remaining = shrinkColumns(widths, floors, metrics, total - available);
    if (remaining > 0) return null;
  }
  return widths;
}

/** 单元格在给定列宽下的折行高（记录形饿死判据——与表形 cell 级折行同引擎） */
function wrappedCellHeight(spans: readonly InlineSpan[], width: number, theme: Readonly<ResolvedTheme>): number {
  return layoutSpans(spans, Math.max(1, width), theme).length;
}

/**
 * 宽舒格饿死判据（对标来源 expansive_cells_are_starved）：行内非 Compact 格
 *（Narrative／TokenHeavy）折行后 ≥ 2 格高耸（≥ 4 行）、或某 Narrative 格
 * 宽 < 12 且 ≥ 7 行 → 该行计入退化行。
 */
function expansiveCellsAreStarved(
  row: readonly (readonly InlineSpan[])[],
  widths: readonly number[],
  metrics: readonly ColumnMetrics[],
  theme: Readonly<ResolvedTheme>,
): boolean {
  const expansive: { kind: ColumnKind; width: number; height: number }[] = [];
  for (let column = 0; column < row.length && column < widths.length; column++) {
    const kind = metrics[column]!.kind;
    if (kind === 'compact') continue;
    expansive.push({
      kind,
      width: widths[column]!,
      height: wrappedCellHeight(row[column] ?? [], widths[column]!, theme),
    });
  }
  return (
    expansive.filter((cell) => cell.height >= CRAMPED_EXPANSIVE_CELL_LINES).length >= 2 ||
    expansive.some(
      (cell) =>
        cell.kind === 'narrative' &&
        cell.width < MIN_SCANNABLE_NARRATIVE_WIDTH &&
        cell.height >= CATASTROPHIC_NARRATIVE_CELL_LINES,
    )
  );
}

/**
 * 记录形触发判据（对标来源 should_render_records :31-71——替 42 轮件 B「最长 token >
 * 列帽宽」碎片判据；规范「should_render_records 同构」断言被源码反证自此勘正）：
 * 逐数据行——Compact 列任一 token 碎片（宽 > 列宽）／ TokenHeavy 列宽 < 12 且碎片
 * ／ Narrative 列不计碎片，或宽舒格饿死 → 退化行；退化行数 ≥ threshold（单行表 1／
 * 多行表 max(2, ceil(rows/3))）即整表转键值记录形。
 */
function shouldRenderRecords(
  rows: readonly (readonly (readonly InlineSpan[])[])[],
  widths: readonly number[],
  metrics: readonly ColumnMetrics[],
  theme: Readonly<ResolvedTheme>,
): boolean {
  if (rows.length === 0) return false;
  let affectedRows = 0;
  for (const row of rows) {
    let fragmented = false;
    for (let column = 0; column < row.length && column < widths.length; column++) {
      const width = widths[column]!;
      const kind = metrics[column]!.kind;
      const hasFragmentedToken = tokenWidths(row[column] ?? []).some((tokenWidth) => tokenWidth > width);
      if (
        kind === 'compact'
          ? hasFragmentedToken
          : kind === 'token-heavy' && width < MIN_SCANNABLE_TOKEN_HEAVY_WIDTH && hasFragmentedToken
      ) {
        fragmented = true;
        break;
      }
    }
    if (fragmented || expansiveCellsAreStarved(row, widths, metrics, theme)) affectedRows++;
  }
  const threshold = rows.length === 1 ? 1 : Math.max(2, Math.ceil(rows.length / 3));
  return affectedRows >= threshold;
}

/**
 * 键值记录形（对标来源 table_key_value.rs render_records :95-150——替 42 轮件 B
 * 冒号对齐档）：每条数据行一张记录卡、每列一字段「label + 值」；全列呈现零丢列。
 * labelWidth = 最长表头宽；最小值宽随列类型——含 Narrative／TokenHeavy 列取 24、
 * 全 Compact 取 12；对齐档（1 + labelWidth + 2 + 最小值宽 ≤ width）= 前导 1 空格 +
 * label（bold）补齐 + 2 空格 + 值首行，值续行缩进对齐值列左缘；堆叠档 = label 行
 * 缩进 1 + 值行缩进 2；记录间 ─ 细线（ruleStyle 单源随宽伸展）；行尾无样式空白裁；
 * 对齐位放弃（退化形无列宽概念）。
 */
function renderRecordRows(
  block: Extract<MarkdownBlock, { type: 'table' }>,
  width: number,
  theme: Readonly<ResolvedTheme>,
  metrics: readonly ColumnMetrics[],
): StyledGrapheme[][] {
  const labelWidth = Math.max(0, ...block.header.map((spans) => spansWidth(spans ?? [])));
  const minimumValueWidth = metrics.some((col) => col.kind !== 'compact')
    ? MIN_ALIGNED_EXPANSIVE_VALUE_WIDTH
    : MIN_ALIGNED_COMPACT_VALUE_WIDTH;
  const aligned = RECORD_LEADING_PADDING + labelWidth + RECORD_FIELD_GAP + minimumValueWidth <= width;
  const rule = ruleStyle(theme);
  const rows: StyledGrapheme[][] = [];
  for (let i = 0; i < block.rows.length; i++) {
    if (i > 0) rows.push(prefixCells('─'.repeat(Math.max(1, width)), rule)); // 记录间细线（仅记录间；随宽伸展）
    const row = block.rows[i]!;
    for (let j = 0; j < block.align.length; j++) {
      const labelSpans = block.header[j] ?? [];
      const valueSpans = row[j] ?? [];
      if (aligned) {
        // 对齐档：label 恒单行（表头宽 ≤ labelWidth = max——label 位不帽）；
        // 首行 = 前导 1 + label 补齐 + 2 空格 + 值首行；值续行拼前导 + labelWidth + 2 空格前缀
        const valueIndent = RECORD_LEADING_PADDING + labelWidth + RECORD_FIELD_GAP;
        const valueWidth = Math.max(RECORD_MIN_VALUE_WIDTH, width - valueIndent);
        const laidValue = layoutSpans(valueSpans, valueWidth, theme);
        const labelCells = layoutSpans(labelSpans, Math.max(1, labelWidth), theme, { bold: true })[0] ?? [];
        for (let r = 0; r < Math.max(1, laidValue.length); r++) {
          const line: StyledGrapheme[] = [];
          if (r === 0) {
            line.push(...prefixCells(' '.repeat(RECORD_LEADING_PADDING)), ...labelCells);
            line.push(...padCells(Math.max(0, labelWidth - rowWidth(labelCells)) + RECORD_FIELD_GAP));
          } else {
            line.push(...padCells(valueIndent)); // 值续行对齐值列左缘
          }
          if (r < laidValue.length) line.push(...laidValue[r]!);
          trimTrailingSpaces(line);
          rows.push(line);
        }
      } else {
        // 堆叠档：label 行（bold）缩进 1 + 值行缩进 2；label 超宽在 width−1
        //（下夹 1）布局折行不静默裁；空值零值行（仅 label 行）
        const laidLabel = layoutSpans(labelSpans, Math.max(1, width - RECORD_LEADING_PADDING), theme, { bold: true });
        for (let r = 0; r < laidLabel.length; r++) {
          const line = [...prefixCells(' '.repeat(RECORD_LEADING_PADDING)), ...laidLabel[r]!];
          trimTrailingSpaces(line);
          rows.push(line);
        }
        const laidValue = layoutSpans(valueSpans, Math.max(1, width - STACKED_VALUE_INDENT), theme);
        for (let r = 0; r < laidValue.length; r++) {
          const line = [...prefixCells(' '.repeat(STACKED_VALUE_INDENT)), ...laidValue[r]!];
          trimTrailingSpaces(line);
          rows.push(line);
        }
      }
    }
  }
  return rows;
}

/**
 * 原始管道行回退（R103 ②「仅表头时输出原始管道行」——对标来源
 * render_table_pipe_fallback :2019-2147）：列宽算不出且无数据行的表按源形
 * `| a | b |` + 对齐定界行原样输出（零丢列——丢列 + 指路行机制退役）；格内
 * 字面竖线转义为 `\|` 保列界；单元格行内样式保留。
 */
function renderPipeFallback(
  block: Extract<MarkdownBlock, { type: 'table' }>,
  theme: Readonly<ResolvedTheme>,
): StyledGrapheme[][] {
  /** 一行单元格 → `| a | b |` 源形（格内字面竖线转义 `\|`；行内样式与 href 随字素保留） */
  const pipeRow = (cells: readonly (readonly InlineSpan[])[]): StyledGrapheme[] => {
    const line: StyledGrapheme[] = [...prefixCells('|')];
    cells.forEach((spans, index) => {
      if (index > 0) line.push(...prefixCells('|'));
      line.push(...prefixCells(' '));
      for (const span of spans) {
        const style = spanStyle(span, undefined, theme);
        for (const grapheme of splitGraphemes(span.text.replace(/\|/g, '\\|')))
          line.push({ grapheme, style, href: span.href });
      }
      line.push(...prefixCells(' '));
    });
    line.push(...prefixCells('|'));
    return line;
  };
  const delimiter = `|${block.align
    .map((align) => (align === 'left' ? ':---' : align === 'center' ? ':---:' : align === 'right' ? '---:' : '---'))
    .join('|')}|`;
  const rows: StyledGrapheme[][] = [pipeRow(block.header), prefixCells(delimiter)];
  for (const row of block.rows) rows.push(pipeRow(row));
  return rows;
}

/**
 * 表格块 → 渲染行集（V-3 注⑨④ codex 双线制）：表头分隔 ━ 重线 + 表体逻辑行
 * 间 ─ 轻线、无纵向线（全框形 ┌┐└┘┬┴┼├┤│ 退役）、线色 weakRule 优先
 * tableRule 回退；行尾空白裁。
 *
 * 决策序（2026-12-03 R103 ②——07 篇 L211 3c 规范先行「列类型优先收缩律」替
 * 2026-10-15 挖掘 27 轮等分帽律；对标来源 codex render_table_lines :1488-1647）：
 * 逐列统计 → 列类型（Compact／TokenHeavy／Narrative）与软地板 → 按优先级收缩
 * 算列宽 → 列宽算不出（可用预算 < 3/列，或收到地板仍放不下）时有数据行转键值
 * 记录形、仅表头输出原始管道行 → 列宽在而退化判据（碎片 token 按列类型 + 宽舒
 * 格饿死）命中即整表转记录形 → 否则表形。**余列丢弃与「+ N 列…」截断指路行退役**
 *（codex 零丢列）。可用预算 = width − 2×cols（每列两侧空格——本仓表格几何无
 * 列间 gap，纵线退役零扣）。
 */
function tableRows(
  block: Extract<MarkdownBlock, { type: 'table' }>,
  width: number,
  theme: Readonly<ResolvedTheme>,
): StyledGrapheme[][] {
  const columnCount = block.align.length;
  if (columnCount === 0) return [];
  const header = block.header;
  const rows = block.rows;
  const metrics = collectColumnMetrics(header, rows, columnCount);
  const available = Math.max(0, width - 2 * columnCount);
  const columnWidths = computeColumnWidths(metrics, available);
  if (columnWidths === null) {
    return rows.length > 0 ? renderRecordRows(block, width, theme, metrics) : renderPipeFallback(block, theme);
  }
  if (shouldRenderRecords(rows, columnWidths, metrics, theme)) return renderRecordRows(block, width, theme, metrics);

  const rule = ruleStyle(theme);
  // 一行渲染：open-pad cell close-pad（cell 内容补齐列宽；列间 = close+open
  // 双空格分隔——无纵向线）+ 行尾无样式空白裁
  const renderLine = (cells: StyledGrapheme[][]): StyledGrapheme[] => {
    const line: StyledGrapheme[] = [];
    for (let j = 0; j < columnCount; j++) {
      const cell = cells[j] ?? [];
      line.push(...prefixCells(' '), ...cell, ...padCells(columnWidths[j]! - rowWidth(cell)), ...prefixCells(' '));
    }
    trimTrailingSpaces(line);
    return line;
  };
  // 线行（双线制）：全表宽 = Σ列宽 + 2×cols 连续单字符——heavy ━（表头分隔
  // 重线）/ light ─（表体逻辑行间轻线），同键线色
  const tableWidth = columnWidths.reduce((sum, w) => sum + w, 0) + 2 * columnCount;
  const ruleLine = (char: string): StyledGrapheme[] => prefixCells(char.repeat(Math.max(1, tableWidth)), rule);
  const heavy = ruleLine('━');
  const light = ruleLine('─');

  // 表头（整格 bold 位；头格同法 cell 级折行取前两行——两行仍超截断；任一
  // 头格折行即表头区整体两行高·列头对齐律）+ 重线 + 数据行（逻辑行间轻线；
  // 空表无轻线——头 + 重线即收）
  const laidHeader = header.map((spans, j) =>
    layoutSpans(spans ?? [], columnWidths[j]!, theme, { bold: true }).slice(0, 2),
  );
  const out: StyledGrapheme[][] = [];
  const headerHeight = Math.max(1, ...laidHeader.map((cells) => cells.length));
  for (let r = 0; r < headerHeight; r++) {
    out.push(renderLine(laidHeader.map((cells) => cells[r] ?? [])));
  }
  out.push(heavy); // 表头分隔重线（V-3 注⑨④——顶线随全框退役）
  for (let i = 0; i < rows.length; i++) {
    if (i > 0) out.push(light); // 表体逻辑行间轻线（首行贴重线、末行后无底线）
    const row = rows[i]!;
    const laid = row.map((spans, j) => layoutSpans(spans ?? [], columnWidths[j] ?? TABLE_MIN_COL, theme));
    const height = Math.max(1, ...laid.map((cells) => cells.length));
    for (let r = 0; r < height; r++) {
      const lineCells = laid.map((cells, j) =>
        alignCellRow(cells[r] ?? [], columnWidths[j] ?? TABLE_MIN_COL, block.align[j] ?? null),
      );
      out.push(renderLine(lineCells));
    }
  }
  return out;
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
      // R-3：每层 4 列缩进；R102（2026-12-03 07 篇 L196 ⑨ 3c 规范先行）翻档——
      // ① 无序全深度统一 `• `（`- ` 形退役；渲染开关关闭回退归渲染开关件——本仓
      //   现无该开关，恒 `• `）；② 有序 marker = `{:width$}. `（width = depth×4−3
      //   即 (indent+1)×4−3；depth 1 单数字无前导空格——右对齐两位退役；`N)` 归一
      //   `N. `；起始号沿源不重编号）；③ 任务列表 `☐ `／`☑ ` 替换无序标记、有序
      //   任务项保留编号（勾选框紧随标记、宽 1 + 单空格）。标记场宽 field 同律
      //   承 baseColumn（外层悬挂前缀之上）：`max(1, indent×4+1−baseColumn)`。
      // R08：标记前景语义键分立——无序 = listMarker（codex markup.list scope
      // 同构）、有序 = listMarkerOrdered（codex ordered_list_marker LightBlue
      // 色板位同构）。
      // R31 容器化：标记列 = 层级×4 − baseColumn（外层悬挂前缀之上的额外缩进，
      // 负值钳 0）；首行 = 标记 + 首子块首行（**首子块为嵌套列表时不并**——空项
      // 后的子列表另起行，对标来源 codex markdown_render.rs Tag::List 空项推标记
      // 行律）；续行与项内子块前缀 = 标记宽空格
      // （子块宽 = width − 标记宽；子块基列 = baseColumn + 标记宽——嵌套列表共享
      // 网格）；子块间距走 childGap（代码块前恒垫 / 嵌套列表起始不垫 / 段落后引用
      // 不垫〔R100 ②〕/ 兄弟项多行后补空行）；空项标记行占位
      const field = Math.max(1, block.indent * 4 + 1 - baseColumn);
      const digits = block.ordered ? block.marker.replace(/[.)]$/, '') : ''; // marker 原样（'1.'/'2)'）
      const box = block.task === undefined ? '' : block.task === 'done' ? '☑ ' : '☐ '; // R102 ③：勾选框
      let prefix: string;
      let prefixStyle: Readonly<CellStyle> | undefined;
      if (block.ordered) {
        // 数字右对齐到 field 宽 + 归一 `. `（R102 ②）；任务项保留编号、勾选框紧随
        prefix = `${digits.padStart(field, ' ')}. ${box}`;
        prefixStyle = { fg: theme.listMarkerOrdered };
      } else {
        // 无序 `• ` 全深度统一；任务项以勾选框替换圆点（R102 ③）
        prefix = `${' '.repeat(field - 1)}${block.task !== undefined ? box : '• '}`;
        prefixStyle = { fg: theme.listMarker };
      }
      const prefixWidth = stringWidth(prefix); // 勾选框/圆点恒窄字符——stringWidth 计宽保险
      const innerWidth = Math.max(1, width - prefixWidth);
      const hang = prefixCells(' '.repeat(prefixWidth));
      const rows: StyledGrapheme[][] = [];
      // 首子块为嵌套列表：标记行独占在前（空项 + 子列表形——对标来源 Tag::List 空项推标记行律）
      if (block.children[0]?.type === 'list-item') rows.push(prefixCells(prefix, prefixStyle));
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
        // 首子块首行并入标记行；首子块为嵌套列表时不并（标记行独占——空项 + 子列表形）
        const mergeMarker = k === 0 && child.type !== 'list-item';
        for (let r = 0; r < childRows.length; r++) {
          rows.push([...(mergeMarker && r === 0 ? prefixCells(prefix, prefixStyle) : hang), ...childRows[r]!]);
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
