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
 */
// 禁则谓词与度量经 engine 聚合面（index）消费——TUI 第四役残腿收纳
// （子目录直达形撤除）
import { graphemeWidth, isLineEndProhibited, isLineStartProhibited, splitGraphemes } from '../../engine/index.js';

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
 * 不间断空格三件（U+00A0 / U+2007 / U+202F）：归词不可拆、不作折点（对标来源
 * codex wrapping.rs is_breakable_space 排除面——本仓禁则字集无此三位，在此单源）
 */
const NONBREAKING_SPACES = new Set(['\u00a0', '\u2007', '\u202f']);

/**
 * 强制断行位（不可悬挂——\n \r \v \f \u0085 \u2028 \u2029；\n / \r 已被行切分与
 * 粘贴规范化消化，余者粘贴路可达：归可断空白但不悬挂，放不下即字素前硬断）
 */
const MANDATORY_BREAK = new Set(['\n', '\r', '\v', '\f', '\u0085', '\u2028', '\u2029']);

/**
 * \u65ad\u70b9\u5b57\u7b26\uff08\u8bcd\u754c\u2014\u201407 \u00a74.1 L211 R30 \u52d8\u6b63\uff1a\u8bcd\u754c\u53d6\u5bf9\u6807\u6765\u6e90 codex \u6240\u7528 textwrap \u8bcd
 * \u5206\u9694\u7b26\u96c6\uff0c\u7a7a\u767d\u4e4b\u5916\u8fde\u5b57\u7b26\u3001\u659c\u6760\u3001\u7834\u6298\u53f7**\u4e4b\u540e**\u53ef\u65ad\u2014\u2014wrapping_tests.rs
 * preserves_textwrap_word_boundaries \u91d1\u6837 `a foo-barbaz` \u5bbd 10 \u6298 `a foo-` /
 * `barbaz`\uff0c`/` `\u2014` \u540c\u5f8b\uff09\uff1a\u8fde\u5b57\u7b26\u65cf U+002D / U+2010 / U+2012 / U+2013 / U+2015\u3001
 * \u659c\u6760 U+002F / U+2215\u3001\u7834\u6298\u53f7 U+2014\uff08\u53ea\u5728\u5176\u540e\u65ad\uff09\u3002**\u4e0d\u542b U+2011 \u4e0d\u65ad\u884c\u8fde\u5b57\u7b26**
 * \u2014\u2014\u5176 Unicode \u884c\u7c7b\u4e3a GL \u7c98\u8fde\u3001\u524d\u540e\u7686\u4e0d\u53ef\u65ad\uff0c\u5f52\u8bcd\u5185\u4e0d\u53ef\u65ad\uff08\u8d85\u5bbd\u65f6\u968f\u5b57\u7d20\u786c\u6298
 * \u515c\u5e95\uff09\u3002\u6309\u7801\u70b9\u5efa\u96c6\uff08\u5224\u5b57\u7d20\u9996\u7801\u70b9\uff09\u3002\u65ad\u70b9\u5b57\u7b26\u662f\u6b63\u6587\uff1a\u7559\u524d\u6bb5\u884c\u5c3e\u3001\u8ba1\u5165 width
 * \uff08\u4e0d\u60ac\u6302\u3001\u4e0d\u541e\u3001\u4e0d\u843d\u884c\u9996\u2014\u2014\u5176\u524d\u4e0d\u65ad\uff09\uff1b\u884c\u9996\u5373\u65ad\u70b9\u5b57\u7b26\u65f6\u6309\u8bcd\u5185\u5904\u7406\uff08\u53ea\u5728\u5176\u540e
 * \u4ea7\u751f\u65ad\u70b9\uff09\u3002\u4e24\u4fa7\u4e0d\u505a CJK \u7981\u5219\u4e4b\u5916\u7684\u989d\u5916\u5904\u7406\u3002
 */
const BREAK_AFTER_CODE_POINTS = new Set([0x2d, 0x2010, 0x2012, 0x2013, 0x2015, 0x2f, 0x2215, 0x2014]);

/**
 * Unicode White_Space 单码点判（Rust char::is_whitespace 同集——JS `\s` 缺 U+0085
 * 而多 U+FEFF，不直接借用）：0009..000D / 0020 / 0085 / 00A0 / 1680 /
 * 2000..200A / 2028 / 2029 / 202F / 205F / 3000
 */
function isWhiteSpaceCodePoint(cp: number): boolean {
  if (cp < 0x80) return cp === 0x20 || (cp >= 0x09 && cp <= 0x0d);
  switch (cp) {
    case 0x85:
    case 0xa0:
    case 0x1680:
    case 0x2028:
    case 0x2029:
    case 0x202f:
    case 0x205f:
    case 0x3000:
      return true;
    default:
      return cp >= 0x2000 && cp <= 0x200a;
  }
}

/**
 * 可断空白字素判：全部码点皆 White_Space 且不含不间断空格三件（对标来源 codex
 * is_breakable_space 的 chars().all 形——空白 + 组合符族的字素因组合符非空白
 * 而归词）。ASCII 快路（热路径——正文以 ASCII 空格 / tab 为主）
 */
function isBreakableSpace(grapheme: string): boolean {
  if (grapheme.length === 1) {
    const code = grapheme.charCodeAt(0);
    if (code < 0x80) return isWhiteSpaceCodePoint(code);
  }
  for (const ch of grapheme) {
    if (NONBREAKING_SPACES.has(ch) || !isWhiteSpaceCodePoint(ch.codePointAt(0)!)) return false;
  }
  return grapheme.length > 0;
}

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
 * 返回段的 UTF-16 与显示宽双坐标；空行占一段零宽；分区恒等（切片拼回原行——
 * 光标算术无损）。
 */
function foldLine(line: string, lineNo: number, width: number): VisualSegment[] {
  if (width <= 0) return [{ line: lineNo, startCol: 0, length: line.length, width: 0 }];
  if (line === '') return [{ line: lineNo, startCol: 0, length: 0, width: 0 }];
  const graphemes = splitGraphemes(line);
  const n = graphemes.length;
  // 字素账：UTF-16 起点 / 显示宽前缀和 / 可断空白 / 可悬挂空白——逐位预计算，
  // 折行热路径零重复测宽（超长行线性：词扫描只在词首触发一次、每词一次）
  const offsets: number[] = new Array<number>(n + 1);
  const prefixWidth: number[] = new Array<number>(n + 1);
  const widths: number[] = new Array<number>(n);
  const breakable: boolean[] = new Array<boolean>(n);
  const hangable: boolean[] = new Array<boolean>(n);
  let offset = 0;
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const g = graphemes[i]!;
    offsets[i] = offset;
    prefixWidth[i] = acc;
    offset += g.length;
    widths[i] = graphemeWidth(g);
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

  const segments: VisualSegment[] = [];
  let segStart = 0; // 当前段首字素下标
  let segEnd = 0; // 当前段末字素下标（开区间——禁则回送要从未尾收缩）
  let usedCols = 0; // 当前段已占显示宽（含已入段的悬挂空白——它是后续词放不下判据的分母）
  let hasText = false; // 当前段含非空白字素（悬挂前提——纯空白段的空白是内容）

  /**
   * 词内断点：j-1 与 j 皆非空白时 j 前可断 ⟺ ①断点字符之后（连字符 / 斜杠 /
   * 破折号——R30 勘正，textwrap 词分隔符集）或 ②CJK 逐字可断（UAX #14 ID 类断点
   * 近似——宽字素在侧）；禁则谓词先拦（闭合标点不可起行 / 开括号不可收行）
   */
  const breakInsideWord = (j: number): boolean => {
    if (isLineStartProhibited(graphemes[j]!) || isLineEndProhibited(graphemes[j - 1]!)) return false;
    if (BREAK_AFTER_CODE_POINTS.has(graphemes[j - 1]!.codePointAt(0)!)) return true;
    return widths[j - 1] === 2 || widths[j] === 2;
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

  /**
   * 中间段宽口径（悬挂语义）：纯空白段（缩进 / 行尾空白段——段内无正文）全计；
   * 有正文的段只记到末「内容」字素（尾随可悬挂空白悬挂越右缘不计宽——强制
   * 断行位等不可悬挂空白仍是内容、计入）。末段不走此口径（行尾空白不悬挂，全计）
   */
  const middleSegmentWidth = (a: number, b: number, segmentHasText: boolean): number => {
    if (!segmentHasText) return prefixWidth[b]! - prefixWidth[a]!;
    let last = b - 1;
    while (last >= a && hangable[last]) last--; // 跳过尾随悬挂空白，停在末内容字素
    return prefixWidth[last + 1]! - prefixWidth[a]!;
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
    let carryWidth = 0;
    while (segEnd > segStart) {
      const nextFirst = segEnd < i ? graphemes[segEnd]! : graphemes[i]!; // 新段行首候选
      const currentLast = graphemes[segEnd - 1]!; // 当段末候选
      if (!isLineStartProhibited(nextFirst) && !isLineEndProhibited(currentLast)) break;
      const headWidth = widths[segEnd - 1]!;
      if (carryWidth + headWidth + w > width) break; // 回送无解——放弃硬断
      segEnd--;
      carryWidth += headWidth;
    }
    if (segEnd > segStart) {
      segments.push({
        line: lineNo,
        startCol: offsets[segStart]!,
        length: offsets[segEnd]! - offsets[segStart]!,
        width: middleSegmentWidth(segStart, segEnd, rangeHasText(segStart, segEnd)),
      });
    }
    // 回送字素随新段（段首 = 收缩后的段末；UTF-16 与显示宽双账同步）
    segStart = segEnd;
    usedCols = carryWidth;
    hasText = rangeHasText(segStart, segEnd);
  };

  for (let i = 0; i < n; i++) {
    const w = widths[i]!;
    const isWs = breakable[i]!;
    // 前一字素是同段内的空白（段空时恒假——回送后段首即 i）
    const afterWs = i > segStart && breakable[i - 1]!;
    // ① 词边界软折：空白后首字素 / 宽字素侧词内断点起的整词放不下 → 词前断。
    //    纯空白段（缩进）无正文不判——吸纳次词后按 ② 逐字素硬折
    if (!isWs && hasText && (afterWs || breakInsideWord(i))) {
      if (usedCols + (prefixWidth[wordEndAt(i)]! - prefixWidth[i]!) > width) emitBefore(i);
    }
    // ② 超宽词字素硬折：不悬挂的字素放不下 → 字素前断。悬挂 = 正文后的可悬挂
    //    空白且非行尾（行尾空白是内容——满行后继续敲空格开新视觉行）
    const hanging = hasText && isWs && hangable[i]! && i < contentEnd;
    if (!hanging && usedCols > 0 && usedCols + w > width) emitBefore(i);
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

/** 全文档视觉行映射（逻辑行逐行词折串接） */
export function buildVisualLineMap(lines: string[], width: number): VisualSegment[] {
  const out: VisualSegment[] = [];
  for (let i = 0; i < lines.length; i++) out.push(...foldLine(lines[i] ?? '', i, width));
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
 * 段内显示列反查 UTF-16 下标：从段起点起累计字素宽，到目标显示列 targetCols
 * 的字素边界（**光标永不落半字**——目标列落在宽字素中间时吸到其首列前，
 * 返回该字素起点的 UTF-16 下标）。targetCols 超段宽返回段尾下标。
 */
export function colAtDisplayColumn(line: string, startCol: number, targetCols: number): number {
  let used = 0;
  let idx = startCol;
  for (const g of splitGraphemes(line.slice(startCol))) {
    const w = graphemeWidth(g);
    if (used + w > targetCols) return idx; // 目标列落在本字素内——吸到首列前（半字防线）
    used += w;
    idx += g.length;
  }
  return idx;
}

/**
 * 位置前缀显示宽：line 内 [0, col) 前缀的字素列宽和（光标视觉列算术的
 * 单源——渲染光标定位 / sticky 列共用）。
 */
export function prefixDisplayWidth(line: string, col: number): number {
  let used = 0;
  let idx = 0;
  for (const g of splitGraphemes(line)) {
    if (idx >= col) break;
    used += graphemeWidth(g);
    idx += g.length;
  }
  return used;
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
