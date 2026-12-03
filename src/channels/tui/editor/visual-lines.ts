/**
 * 视觉行映射纯函数（多行输入件 Editor 件族基件）：逻辑行 → 折行后视觉行
 * 的映射单源（垂直光标移动 / 视口滚动 / 渲染三消费方共用）。
 *
 * 本仓化关键差异（07 引擎节件 6（组件与呈现装配件）「字素光标算术——CJK 双宽对齐」条款）：
 * - 折行按**显示列宽**（字素 graphemeWidth 累计、整字下移不产半字——与引擎
 *   width 件 wrapText 同规则），段记录 UTF-16 下标面（startCol/length 供
 *   字符串切片）+ 显示宽面（width 供视觉列算术）双坐标；
 * - 垂直移动的视觉列 = **显示列**（光标前字素列宽和），非 UTF-16 码元差
 *   （pi 以码元差近似，CJK 双宽下 sticky 列漂移——本仓按规范双宽对齐）。
 *
 * 2026-09-20 TUI 修复组 1 批：CJK 折行禁则（kinsoku）与 wrapText 三引擎同律
 * （判据单源消费 width 件 isLineStartProhibited / isLineEndProhibited）——
 * 段映射 startCol/length 与禁则折点同规则单源（回送字素计入下段段头，
 * 分区恒等性保持——切片拼回原行，光标算术无损）。
 *
 * 2026-12-02 TUI 对标 Codex 批 R30 editor-033 / editor-034（07 §4.1 L211 翻档）：
 * 折行由纯显示宽硬折改**词边界软折 + 超宽词字素硬折**（FirstFit）——
 * - 以词为单位累宽、词放不下即词前断；词界取对标来源 codex 所用 textwrap 词
 *   分隔符集（L211 R30 勘正）：空白，以及连字符 / 斜杠 / 破折号**之后**（不含
 *   U+2011 不断行连字符——行类 GL 粘连归词内不可断）——断点字符留前段行尾
 *   （计入 width，不悬挂、不吞、不落行首），行首即断点字符时按词内处理
 *   （BREAK_AFTER_CODE_POINTS 注）；拉丁词其余部位不裂；
 * - CJK 逐字可断：宽字素（CJK / 全角 / emoji，graphemeWidth = 2）两侧为词内
 *   断点（UAX #14 ID 类断点近似），禁则字集经谓词拦断（闭合标点不可起行 /
 *   开括号不可收行——回送律同硬折）；
 * - 单词显示宽 > 可用宽时退化为既有字素硬折（禁则回送维持）；
 * - 折点空白**悬挂**前段行尾（对标来源 codex tui/src/bottom_pane/textarea/
 *   wrapping.rs）：段 length 含该空白、width 不计（渲染越右缘自然裁掉——
 *   续行行首不带空格，源文本与光标偏移不变）；行首缩进与行尾空白不悬挂
 *   （空白是内容——放不下另起段、宽全计）；U+00A0 / U+2007 / U+202F 三个
 *   不间断空格归词不可拆；
 * - 段映射仍记 UTF-16 起止 + 显示宽，光标算术（findVisualLineAt /
 *   colAtDisplayColumn / moveToVisualLine）零改；折行缓存键含宽（消费方已有）。
 *
 * 2026-12-03 TUI 对标 Codex 批 3a R121（07 篇 L206 翻档注——正文 tab 8 列停靠，
 * 三引擎同律）：`\t` 按段处理——推进到「段显示起列（startColumn：编辑器 `› `
 * 前缀 2 列 / 副屏 ScrollView 0）+ 已占列」的下一个 8 列停靠位、不越段宽（钳到
 * 段尾），段满时 tab 另起段；段显示宽 / 光标列算术（colAtDisplayColumn /
 * prefixDisplayWidth / segmentDisplayWidth）同经 tabStopAdvance 行 aware——
 * 与 CellGrid.writeText 落格展开账一致（否则编辑器 foldLine 与主屏折行漂账）。
 * 段尾悬挂空白律同前（tab 是可断空白——中间段尾随 tab 不计段宽）。
 *
 * 2026-12-02 TUI 对标 Codex 批 R32（07 §4.1 L206 整字三原语条翻档——三引擎
 * layoutParts / wrapText / editor foldLine 同律）：
 * - 词界规则（断点字符集 / 可断空白 / 词内断点判）上提 engine wrap-words 件单源，
 *   本件改消费（L211 R30 已落的集合零改——只是家搬走了）；
 * - **URL 感知**：URL 样 token（engine isUrlLikeToken——对标来源 codex
 *   tui/src/wrapping.rs:474-680 启发式）内部不设词内断点（斜杠 / 连字符处不断，
 *   整体保留），比段宽还宽时仍退化为字素硬折（break_words——CellBuffer 面无终端
 *   软折可交，「整行仅 URL 不预折」只在主屏原生 scrollback 成立）；
 * - **subsequentIndent 选项**：续段可用宽 = width − 缩进（RtOptions
 *   subsequent_indent 同律）——副屏 ScrollView hangingIndent 档经此统一到同一
 *   原语（写出位续段前补缩进列）；编辑器自身不传（光标列语义零改）。
 *
 * 2026-12-03 Wave 2 第二轮冷读 N1 / N3（悬挂空白两引擎分工记）：
 * 本件须保持 1:1 无损分区（光标偏移与源串切片恒等），故折点悬挂空白归前段
 * `length`、不计入 `width`；而展示折行引擎（engine `wrapGraphemes` → `wrapText` /
 * `layoutParts`）在普通词界折点弹出悬挂空白、仅在行尾禁则回送时将开括号连同其后
 * 空白整块携入新行（不丢空格、不黏词）。两面对同一输入折点一致（本件各段 `trimEnd`
 * 后 === `wrapText` 行集，对拍锁在 `visual-lines.test.ts`）。
 */
// 禁则谓词与度量经 engine 聚合面（index）消费——TUI 第四役残腿收纳
// （子目录直达形撤除）
import {
  canBreakInsideWord,
  graphemeWidth,
  isBreakableSpace,
  isLineEndProhibited,
  isLineStartProhibited,
  splitGraphemes,
  tabStopAdvance,
  urlTokenRanges,
} from '../../engine/index.js';

/** 折行选项（R32——副屏 ScrollView hangingIndent 档消费；编辑器自身缺省零改） */
export interface FoldOptions {
  /**
   * 续段悬挂缩进列数（缺省 0）：续段可用宽 = width − 缩进；缩进列由写出位补
   * （段文本不含缩进——源文本与光标偏移不变）。
   */
  readonly subsequentIndent?: number;
  /**
   * 首段显示起列（R121——gutter 已占列：编辑器 `› ` 前缀 2 列；副屏 ScrollView 0）。
   * tab 停靠位以此为本（续段起列 = startColumn + subsequentIndent）。
   */
  readonly startColumn?: number;
}

/** 视觉行段（一段 = 一条折行后的可视行） */
export interface VisualSegment {
  /** 逻辑行下标 */
  readonly line: number;
  /** 段起点在逻辑行内的 UTF-16 下标 */
  readonly startCol: number;
  /** 段长（UTF-16 码元数） */
  readonly length: number;
  /** 段显示宽（列数）——词折下中间段的尾随悬挂空白不计（见 foldLine） */
  readonly width: number;
}

/**
 * 强制断行位（不可悬挂——\n \r \v \f \u0085 \u2028 \u2029；\n / \r 已被行切分与
 * 粘贴规范化消化，余者粘贴路可达：归可断空白但不悬挂，放不下即字素前硬断）
 */
const MANDATORY_BREAK = new Set(['\n', '\r', '\v', '\f', '\u0085', '\u2028', '\u2029']);

/**
 * 单逻辑行词边界软折（FirstFit——2026-12-02 R30 editor-033 / editor-034 翻档；
 * 形态定义见头注）：
 * ① 词边界软折：折点后字素（空白后首字素 / 断点字符后首字素 / 宽字素侧词内
 *    断点）起的整词放不下 → 词前断，词间空白悬挂前段行尾（段 length 含、
 *    width 不计）；断点字符本身留前段行尾计宽；
 * ② 超宽词字素硬折：不悬挂的字素（行首缩进 / 行尾空白 / 强制断行位 / 非空白）
 *    放不下 → 字素前断（CJK 禁则回送与 wrapText 三引擎同律——闭合标点不可起行 /
 *    开括号不可收行：当段末字素弹出携下移，回送后新段 [carry…+g] 越帽即放弃
 *    硬断——不无限回送，原折点保持）；行首字素即超宽〔width=1 遇双宽字素〕
 *    不产零长幽灵段——超宽字素随新段承载。
 * R32：URL 样 token 内不设词内断点（整体保留）；indent > 0 时续段可用宽 =
 * width − indent（首段仍 width——弹空未收段时新段即首段）。
 * R121：tab 行 aware 停靠（见头注）——段满遇 tab 另起段、钳到段尾；段宽与
 * 光标列算术按 tabStopAdvance 行 aware 计。
 * 返回段的 UTF-16 与显示宽双坐标；空行占一段零宽；分区恒等（切片拼回原行——
 * 光标算术无损）。
 */
function foldLine(line: string, lineNo: number, width: number, indent = 0, startColumn = 0): VisualSegment[] {
  if (width <= 0) return [{ line: lineNo, startCol: 0, length: line.length, width: 0 }];
  if (line === '') return [{ line: lineNo, startCol: 0, length: 0, width: 0 }];
  const graphemes = splitGraphemes(line);
  const n = graphemes.length;
  // 字素账：UTF-16 起点 / 显示宽前缀和 / 可断空白 / 可悬挂空白——逐位预计算，
  // 折行热路径零重复测宽（超长行线性：词扫描只在词首触发一次、每词一次）；
  // R121：tab 位图——tab 宽行 aware 不入 widths / 前缀和（词内无 tab〔可断空白〕，
  // 前缀和只在词宽算术消费；段宽 / 回送算术走 projectedWidth）
  const offsets: number[] = new Array<number>(n + 1);
  const prefixWidth: number[] = new Array<number>(n + 1);
  const widths: number[] = new Array<number>(n);
  const tab: boolean[] = new Array<boolean>(n);
  const breakable: boolean[] = new Array<boolean>(n);
  const hangable: boolean[] = new Array<boolean>(n);
  let offset = 0;
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const g = graphemes[i]!;
    offsets[i] = offset;
    prefixWidth[i] = acc;
    offset += g.length;
    tab[i] = g === '\t';
    widths[i] = tab[i] ? 0 : graphemeWidth(g);
    acc += widths[i]!;
    breakable[i] = isBreakableSpace(g);
    hangable[i] = breakable[i]! && !MANDATORY_BREAK.has(g);
  }
  offsets[n] = offset;
  prefixWidth[n] = acc;
  // 行内容终点（对标来源 codex wrapping.rs logical_content_end——尾随可悬挂空白
  // 之外）：行尾空白是内容不悬挂，放不下另起段、宽全计
  let contentEnd = n;
  while (contentEnd > 0 && hangable[contentEnd - 1]) contentEnd--;
  // URL token 区间（R32——engine 启发式单源）：token 内不设词内断点
  const urlRanges = urlTokenRanges(graphemes);
  const restLimit = Math.max(1, width - Math.max(0, Math.min(indent, width - 1)));

  const segments: VisualSegment[] = [];
  let segStart = 0; // 当前段首字素下标
  let segEnd = 0; // 当前段末字素下标（开区间——禁则回送要从未尾收缩）
  let usedCols = 0; // 当前段已占显示宽（含已入段的悬挂空白——它是后续词放不下判据的分母）
  let hasText = false; // 当前段含非空白字素（悬挂前提——纯空白段的空白是内容）
  let limit = width; // 当前段可用宽（首段 width / 续段 width − indent）

  /** 字素 j 是否在 URL token 内部（不含两端——token 起止仍可断） */
  const insideUrlToken = (j: number): boolean => {
    for (const [start, end] of urlRanges) {
      if (start < j && j < end) return true;
      if (j < end) return false;
    }
    return false;
  };

  /**
   * 词内断点：j-1 与 j 皆非空白时 j 前可断 ⟺ ①断点字符之后（连字符 / 斜杠 /
   * 破折号——R30 勘正，textwrap 词分隔符集）或 ②CJK 逐字可断（UAX #14 ID 类断点
   * 近似——宽字素在侧）；禁则谓词先拦（闭合标点不可起行 / 开括号不可收行）；
   * URL token 内不断（R32——engine canBreakInsideWord 单源）
   */
  const breakInsideWord = (j: number): boolean => {
    if (insideUrlToken(j)) return false;
    return canBreakInsideWord(graphemes[j - 1]!, widths[j - 1]!, graphemes[j]!, widths[j]!);
  };

  /** 词终点：自 i 起到下一断点（空白 / 词内断点）前的字素下标（开区间） */
  const wordEndAt = (i: number): number => {
    let j = i + 1;
    while (j < n && !breakable[j] && !breakInsideWord(j)) j++;
    return j;
  };

  /** 字素范围 [a, b) 内含非空白字素判（段「有正文」——悬挂前提；范围段内短扫） */
  const rangeHasText = (a: number, b: number): boolean => {
    for (let k = a; k < b; k++) if (!breakable[k]!) return true;
    return false;
  };

  /** 当前段的显示起列（R121：首段 startColumn / 续段 startColumn + indent——段未收时 segments.length 判首续） */
  const rowStartColumn = (): number => (segments.length > 0 ? startColumn + indent : startColumn);
  /**
   * 区间 [a, b) 的投影显示宽（R121 行 aware——tab 自段起列按停靠位推进、段空且
   * 停靠位宽于段宽时钳到段宽〔主循环 tab 推进同律〕、其余按显示宽）：段宽 / 回送
   * 算术单源（前缀和不含 tab 宽，不可用于含 tab 区间）。
   * asContinuation = 首段折向续段时以续段起列（startColumn + indent）与 restLimit 计量（乙 B4）。
   */
  const projectedWidth = (a: number, b: number, asContinuation = false): number => {
    const useCont = asContinuation || segments.length > 0;
    const base = useCont ? startColumn + indent : startColumn;
    const segLimit = useCont ? restLimit : width;
    let column = base;
    for (let k = a; k < b; k++) {
      const stop = tabStopAdvance(column);
      const w = tab[k] ? (k === a ? Math.max(0, Math.min(stop, segLimit)) : stop) : widths[k]!;
      column += w;
    }
    return column - base;
  };
  /**
   * 中间段宽口径（悬挂语义）：纯空白段（缩进 / 行尾空白段——段内无正文）全计；
   * 有正文的段只记到末「内容」字素（尾随可悬挂空白悬挂越右缘不计宽——强制
   * 断行位等不可悬挂空白仍是内容、计入）。末段不走此口径（行尾空白不悬挂，全计）
   */
  const middleSegmentWidth = (a: number, b: number, segmentHasText: boolean): number => {
    if (!segmentHasText) return projectedWidth(a, b);
    let last = b - 1;
    while (last >= a && hangable[last]) last--; // 跳过尾随悬挂空白，停在末内容字素
    return projectedWidth(a, last + 1);
  };

  /**
   * 折点收段：在字素 i 前断。禁则回送先行——新段行首候选（首个回送字素，尚无
   * 回送时为字素 i 本身）不可起行 / 当段末字素不可收行 → 当段末字素弹出携下移；
   * 回送后新段 [回送…+i] 越帽即放弃（禁则让位硬断）。段空不收（幻影空行防线：
   * 零长零宽段会占一条幻影视觉行——渲染空行 / 垂直导航多一步 / 迟滞高账多一行），
   * 超宽字素随后随新段承载。
   */
  const emitBefore = (i: number): void => {
    const w = widths[i]!;
    while (segEnd > segStart) {
      const nextFirst = segEnd < i ? graphemes[segEnd]! : graphemes[i]!; // 新段行首候选
      // 跳过当段尾悬挂可断空白，检查真实内容末字素（须修 #6：修前词间空格遮蔽
      // 真实末字素导致 LINE_END_PROHIBITED 被绕过、如 'abc「   world'@5 把 '「' 留行尾）
      let contentEndIdx = segEnd;
      while (contentEndIdx > segStart && breakable[contentEndIdx - 1]!) contentEndIdx--;
      const hasContent = contentEndIdx > segStart;
      const contentLast = hasContent ? graphemes[contentEndIdx - 1]! : graphemes[segEnd - 1]!;
      const startProhibited = isLineStartProhibited(nextFirst);
      const endProhibited = hasContent && isLineEndProhibited(contentLast);
      if (!startProhibited && !endProhibited) break;
      // 目标回退位：跳过尾随空白回退一格真实内容字素（无内容仅剩空白时单步退）
      // 乙 B4：当 segments.length > 0 或 candidate > segStart 时，回送内容将落于续段，
      // 必须按续段起列 startColumn + indent（而非首段起列）与 restLimit 投影计宽
      const candidate = hasContent ? contentEndIdx - 1 : segEnd - 1;
      const nextIsCont = segments.length > 0 || candidate > segStart;
      const nextBase = nextIsCont ? startColumn + indent : startColumn;
      const nextLimit = nextIsCont ? restLimit : width;
      const spanWidth = projectedWidth(candidate, i, nextIsCont);
      const nextCharWidth = tab[i] ? tabStopAdvance(nextBase + spanWidth) : w;
      if (spanWidth + nextCharWidth > nextLimit) {
        // 含尾随悬挂空白的区间连同字素 i 越帽：若仅因尾随空格致超帽且 candidate > segStart
        // （回退后当段仍有剩余内容可收，且回送内容自身在悬挂语义下不超帽），仍退至 candidate，
        // 使当段干净收行、新段由紧随硬折收口为独立承载段（零丢字且不超宽）
        const strippedWidth = projectedWidth(candidate, contentEndIdx, nextIsCont);
        if (!(endProhibited && candidate > segStart && contentEndIdx < segEnd && strippedWidth <= restLimit)) {
          break;
        }
      }
      segEnd = candidate;
    }
    if (segEnd > segStart) {
      segments.push({
        line: lineNo,
        startCol: offsets[segStart]!,
        length: offsets[segEnd]! - offsets[segStart]!,
        width: middleSegmentWidth(segStart, segEnd, rangeHasText(segStart, segEnd)),
      });
    }
    // 回送字素 [segStart, i) 随新段（UTF-16 与显示宽双账同步；须修 #6 同步修死逻辑
    // rangeHasText(segStart, segEnd) → rangeHasText(segStart, i)）；续段起宽切
    // restLimit——弹空未收且此前零段时新段即首段，仍按首段宽
    segStart = segEnd;
    segEnd = i;
    usedCols = projectedWidth(segStart, i); // 回送字素非空白（无 tab）——与前缀和差等价
    hasText = rangeHasText(segStart, i);
    limit = segments.length > 0 ? restLimit : width;
  };

  for (let i = 0; i < n; i++) {
    const w = widths[i]!;
    const isWs = breakable[i]!;
    // 前一字素是同段内的空白（段空时恒假——回送后段首即 i）
    const afterWs = i > segStart && breakable[i - 1]!;
    // R121 tab 按段处理：整停靠位放不下（段内有内容）→ 另起段再取停靠位；段空且
    // 仍放不下（次停靠宽）→ 钳到段宽强制入段（wrapGraphemes 同律——三引擎一致）；
    // tab 是可断空白——作悬挂空白入段：中间段尾随 tab 不计段宽
    if (tab[i]) {
      if (segEnd > segStart && usedCols + tabStopAdvance(rowStartColumn() + usedCols) > limit) emitBefore(i);
      const advance =
        segEnd > segStart
          ? tabStopAdvance(rowStartColumn() + usedCols)
          : Math.max(0, Math.min(tabStopAdvance(rowStartColumn() + usedCols), limit - usedCols));
      segEnd = i + 1;
      usedCols += advance;
      continue;
    }
    // ① 词边界软折：空白后首字素 / 宽字素侧词内断点起的整词放不下 → 词前断。
    //    纯空白段（缩进）无正文不判——吸纳次词后按 ② 逐字素硬折
    if (!isWs && hasText && (afterWs || breakInsideWord(i))) {
      if (usedCols + (prefixWidth[wordEndAt(i)]! - prefixWidth[i]!) > limit) emitBefore(i);
    }
    // ② 超宽词字素硬折：不悬挂的字素放不下 → 字素前断。悬挂 = 正文后的可悬挂
    //    空白且非行尾（行尾空白是内容——满行后继续敲空格开新视觉行）
    const hanging = hasText && isWs && hangable[i]! && i < contentEnd;
    if (!hanging && usedCols > 0 && usedCols + w > limit) emitBefore(i);
    // 入段（悬挂空白照入段、照计宽——它是后续词放不下判据的分母；渲染越右缘裁掉）
    segEnd = i + 1;
    usedCols += w;
    if (!isWs) hasText = true;
  }
  segments.push({
    line: lineNo,
    startCol: offsets[segStart]!,
    length: line.length - offsets[segStart]!,
    width: usedCols,
  });
  return segments;
}

/** 全文档视觉行映射（逻辑行逐行词折串接；options.subsequentIndent——副屏悬挂档，编辑器缺省不传；startColumn——R121 gutter 起列） */
export function buildVisualLineMap(lines: readonly string[], width: number, options?: FoldOptions): VisualSegment[] {
  const out: VisualSegment[] = [];
  const indent = options?.subsequentIndent ?? 0;
  const startColumn = options?.startColumn ?? 0;
  for (let i = 0; i < lines.length; i++) out.push(...foldLine(lines[i] ?? '', i, width, indent, startColumn));
  return out;
}

/**
 * 定位逻辑位置所在视觉行下标（col 为 UTF-16）。
 * 逻辑行末段的末位（col = 行长）属末段——光标在行尾不落「下一段开头」。
 */
export function findVisualLineAt(map: VisualSegment[], line: number, col: number): number {
  for (let i = 0; i < map.length; i++) {
    const vl = map[i]!;
    if (vl.line !== line) continue;
    const offset = col - vl.startCol;
    const isLastOfLine = i === map.length - 1 || map[i + 1]!.line !== vl.line;
    if (offset >= 0 && (offset < vl.length || (isLastOfLine && offset === vl.length))) return i;
  }
  return map.length - 1;
}

/**
 * 区间投影显示宽（R121 行 aware 内核）：line[from, to) 自起列 startColumn 的显示宽
 * ——tab 按停靠位推进（tabStopAdvance）、其余按显示宽。segmentDisplayWidth /
 * colAtDisplayColumn / prefixDisplayWidth 三面共用（与 foldLine 段宽同账）。
 */
function segmentWidthRun(line: string, from: number, to: number, startColumn: number): number {
  let column = startColumn;
  for (const g of splitGraphemes(line.slice(from, to)))
    column += g === '\t' ? tabStopAdvance(column) : graphemeWidth(g);
  return column - startColumn;
}

/**
 * 段区间投影显示宽（R121——回看器 writeSlice 列位 / 编辑器光标段内显示列消费）：
 * line[from, to) 自起列 startColumn 的显示宽。折行续段是自起列 0 的新视觉行——
 * 段内 tab 的停靠位以段起列为基（不可用「行首起前缀宽差」：行首相对宽在 tab 后
 * 与段相对宽分歧）。
 */
export function segmentDisplayWidth(line: string, from: number, to: number, startColumn = 0): number {
  return segmentWidthRun(line, from, to, startColumn);
}

/**
 * 段内显示列反查 UTF-16 下标：从段起点起累计字素宽，到目标显示列 targetCols
 * 的字素边界（**光标永不落半字**——目标列落在宽字素中间时吸到其首列前，
 * 返回该字素起点的 UTF-16 下标）。targetCols 超段宽返回段尾下标。
 * R121：tab 行 aware——自段起列 startColumn 按停靠位推进（与 foldLine 段宽同账）。
 */
export function colAtDisplayColumn(line: string, startCol: number, targetCols: number, startColumn = 0): number {
  let column = startColumn;
  let idx = startCol;
  for (const g of splitGraphemes(line.slice(startCol))) {
    const w = g === '\t' ? tabStopAdvance(column) : graphemeWidth(g);
    if (column - startColumn + w > targetCols) return idx; // 目标列落在本字素内——吸到首列前（半字防线）
    column += w;
    idx += g.length;
  }
  return idx;
}

/**
 * 位置前缀显示宽：line 内 [0, col) 前缀的字素列宽和（光标视觉列算术的
 * 单源——渲染光标定位 / sticky 列共用）。R121：tab 行 aware——自 startColumn
 * 起按停靠位推进（编辑器传 `› ` 前缀宽；无前缀面缺省 0）。
 */
export function prefixDisplayWidth(line: string, col: number, startColumn = 0): number {
  return segmentWidthRun(line, 0, Math.min(col, line.length), startColumn);
}

/**
 * 光标前一个字素的边界（UTF-16）：backspace / moveLeft 的字素算术。
 * col 已在行首返回 0。
 */
export function prevGraphemeBoundary(line: string, col: number): number {
  if (col <= 0) return 0;
  let idx = 0;
  let prev = 0;
  for (const g of splitGraphemes(line)) {
    if (idx >= col) return prev;
    prev = idx;
    idx += g.length;
  }
  return prev;
}

/**
 * 光标后一个字素的终点（UTF-16）：deleteForward / moveRight 的字素算术。
 * col 已在行尾返回 line.length。
 */
export function nextGraphemeBoundary(line: string, col: number): number {
  let idx = 0;
  for (const g of splitGraphemes(line)) {
    if (idx >= col) return idx + g.length;
    idx += g.length;
  }
  return line.length;
}
