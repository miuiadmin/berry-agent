/**
 * 词优先折行原语（07 §4.1 引擎节件 2 增件——2026-12-02 TUI 对标 Codex 批 R32，
 * L206 整字三原语条翻档）。
 *
 * 对标来源 codex tui/src/wrapping.rs：
 * - 标准路 = textwrap FirstFit 词界折 + 超宽词 break_words 字素切（:845-857
 *   RtOptions 缺省 FirstFit / break_words true / HyphenSplitter）；
 * - URL 感知三分支（:1-27 头注、:445-474 text_contains_url_like /
 *   text_has_mixed_url_and_non_url_tokens、:711-758 adaptive_wrap_line_with_source）：
 *   行内无 URL 按词折；整行仅 URL 由调用方选档——'unwrap' 不预折交终端软折
 *   （insert_history.rs:241-250：PreWrap ∧ URL-only ∧ 非混合 → 原样直写）/
 *   'split' 退 break_words 切到行宽内（messages.rs:384-393 用户块「终端 autowrap
 *   丢 gutter 与背景」强制再切同律）；URL 与普通词混合 → token 感知：URL token
 *   整体保留（token 内不设断点）、普通词按词界换行、仍超宽回退 break_words
 *   （adaptive_wrap_line_to_width :759-780——行集永不越宽）；
 * - URL 判定启发式与剥首尾标点逐条移植 :474-680（trim_url_token /
 *   is_url_like_token / is_substantive_non_url_token / is_absolute_url_like /
 *   has_valid_scheme_prefix / is_bare_url_like / is_valid_port / is_ipv4 /
 *   is_domain_name）——文件路径（src/main.rs）不算 URL、裸 host 仅 www. 起头
 *   才无需 path/query/fragment trailer。
 *
 * 词界规则（L211 R30 编辑器 foldLine 已落的同集——两处单源）：空白，以及连字符 /
 * 斜杠 / 破折号之后（BREAK_AFTER_CODE_POINTS）；CJK 逐字可断（宽字素两侧为词内
 * 断点）；禁则谓词先拦（闭合标点不可起行 / 开括号不可收行）。
 *
 * 三引擎同律（layoutParts / wrapText / editor foldLine）：本件出**字素下标列表
 * 行集**（每行 = 该行字素在入参数组中的下标序——仅行首禁则回送「弹丢折点空格」
 * 使新行 = 回送字素 + 新词、在下标空间不连续，区间模型不可表达），wrapText /
 * layoutParts 以薄壳适配；编辑器 foldLine 自持光标映射专用语义（行首缩进为内容
 * / 强制断行位），消费本件的词界与 URL 判定原语。
 *
 * 悬挂空白两引擎分工（07 篇 L206 三引擎同律补充注，2026-12-03 Wave 2 第二轮冷读
 * N1 / N3）：折点处的词间空白在两类消费面承载不同语义——
 * - **展示面**（wrapText / layoutParts）：普通词界折点处悬挂空白弹出当行、不入新行
 *   行首（无尾空格）；但遇**行尾禁则回送**（开括号不可收行）时，开括号与其后的词间
 *   空白整块携入新行（空白与禁则字同去向——不丢空格、不黏后词）；
 * - **编辑面**（editor foldLine）：必须保持 1:1 无损分区以维持光标算术，折点悬挂空白
 *   留在前段 `length` 内、不计入 `width`（越右缘裁切、续行首无空格）；
 * - 两面对同一输入折点一致（编辑面各段 `trimEnd` 后 === 展示面行集，对拍锁见
 *   visual-lines.test）。
 *
 * 禁则回送（保留既有律）：折点后字素不可起行 / 当行真实内容末字素不可收行 → 当行
 * 末字素弹出携下移（仅行首禁则时空格弹丢不入新行行首；行尾禁则时开括号连同其后
 * 空白整块携下移不丢空格不黏词），回送后新行 [carry…+新行首字素] 越帽即放弃硬断
 * （不无限回送）；折点空守卫（弹空不推幽灵空行）；整字独行（比行宽还宽的字素开
 * 新行整字承载不丢弃）。
 */
import {
  graphemeWidth,
  isLineEndProhibited,
  isLineStartProhibited,
  sanitizeDisplayText,
  splitGraphemes,
  tabStopAdvance,
} from './width.js';

/* ---------------- URL 判定启发式（wrapping.rs:474-680） ---------------- */

/** 剥标点字符集（trim_url_token 的 trim_matches 集） */
const URL_TRIM_CHARS = new Set(['(', ')', '[', ']', '{', '}', '<', '>', ',', '.', ';', ':', '!', "'", '"']);

/** 装饰性标记符（is_decorative_marker_token——列表符 / 竖线族，不构成「实义非 URL token」） */
const DECORATIVE_MARKER_TOKENS = new Set([
  '-',
  '*',
  '+',
  '•',
  '◦',
  '▪',
  '>',
  '|',
  '│',
  '┆',
  '└',
  '├',
  '┌',
  '┐',
  '┘',
  '┼',
]);

/** Unicode 空白（Rust char::is_whitespace 同集——URL token 边界切分口径；含全角空格 U+3000 等非 ASCII 空白） */
function isUnicodeWhitespace(ch: string): boolean {
  return isWhiteSpaceCodePoint(ch.codePointAt(0)!);
}

/** URL token 首尾标点剥离（两侧逐层剥到非集字符——trim_url_token 同律） */
export function trimUrlToken(token: string): string {
  let start = 0;
  let end = token.length;
  while (start < end && URL_TRIM_CHARS.has(token[start]!)) start++;
  while (end > start && URL_TRIM_CHARS.has(token[end - 1]!)) end--;
  return token.slice(start, end);
}

/** 单 token 是否 URL 样（剥标点后非空 ∧ 绝对 URL 或裸域 URL） */
export function isUrlLikeToken(rawToken: string): boolean {
  const token = trimUrlToken(rawToken);
  return token !== '' && (isAbsoluteUrlLike(token) || isBareUrlLike(token));
}

/**
 * 实义非 URL token 判定（is_substantive_non_url_token）：剥标点后非空、非装饰性
 * 标记（列表符 / 竖线族 / 有序列表序号符）、且含至少一个字母数字。
 */
export function isSubstantiveNonUrlToken(rawToken: string): boolean {
  const token = trimUrlToken(rawToken);
  if (token === '') return false;
  const raw = rawToken.trim();
  if (DECORATIVE_MARKER_TOKENS.has(raw)) return false;
  // 有序列表序号符：token 全为 ASCII 数字且原文以 . 或 ) 收尾
  if (/^[0-9]+$/.test(token) && (raw.endsWith('.') || raw.endsWith(')'))) return false;
  // 含字母数字（Rust char::is_alphanumeric 的 Unicode 口径——CJK 汉字是字母；ASCII 口径
  // 会把中文实义词当非实义、整行误判 URL-only）
  return /[\p{L}\p{N}]/u.test(token);
}

/** scheme://host 形（已知 scheme 须有 host；自定义 scheme 走 has_valid_scheme_prefix） */
function isAbsoluteUrlLike(token: string): boolean {
  const idx = token.indexOf('://');
  if (idx < 0) return false;
  const scheme = token.slice(0, idx);
  const rest = token.slice(idx + 3);
  if (scheme === '' || rest === '') return false;
  if (/^https?$|^ftps?$|^wss?$/.test(scheme.toLowerCase())) {
    // 已知 scheme：host 须在场（url::Url::parse 对空 host 报错同义）
    const authorityEnd = rest.search(/[/?#]/);
    const authority = authorityEnd < 0 ? rest : rest.slice(0, authorityEnd);
    const atSign = authority.lastIndexOf('@');
    const hostPort = atSign >= 0 ? authority.slice(atSign + 1) : authority;
    const host = hostPort.startsWith('[')
      ? hostPort.slice(1, hostPort.indexOf(']') + 1)
      : (hostPort.split(':')[0] ?? '');
    return host !== '';
  }
  return hasValidSchemePrefix(token);
}

/** 自定义 scheme 前缀合法性：首字符字母、余为字母数字 / + / - / . */
function hasValidSchemePrefix(token: string): boolean {
  const idx = token.indexOf('://');
  if (idx <= 0 || idx + 3 >= token.length) return false;
  const scheme = token.slice(0, idx);
  if (!/^[A-Za-z]/.test(scheme)) return false;
  return /^[A-Za-z0-9+.-]+$/.test(scheme);
}

/**
 * 裸域 URL（无 scheme）：host[:port]/path | ?query | #fragment；host 须为 localhost /
 * IPv4 / 合法域名；裸 host 无 trailer 时仅 www. 起头才算。IPv6 方括号形不处理
 * （split_host_and_port 对 '[' 起头整体视作 host → 本件同律不认）。
 */
function isBareUrlLike(token: string): boolean {
  const trailerIdx = token.search(/[/?#]/);
  const hostPort = trailerIdx < 0 ? token : token.slice(0, trailerIdx);
  const hasTrailer = trailerIdx >= 0;
  if (hostPort === '') return false;
  if (!hasTrailer && !hostPort.toLowerCase().startsWith('www.')) return false;
  if (hostPort.startsWith('[')) return false; // IPv6 方括号形不算
  const colonIdx = hostPort.lastIndexOf(':');
  let host = hostPort;
  let port: string | undefined;
  if (colonIdx > 0 && colonIdx < hostPort.length - 1 && /^[0-9]+$/.test(hostPort.slice(colonIdx + 1))) {
    host = hostPort.slice(0, colonIdx);
    port = hostPort.slice(colonIdx + 1);
  }
  if (port !== undefined && !isValidPort(port)) return false;
  return host.toLowerCase() === 'localhost' || isIpv4(host) || isDomainName(host);
}

/** 端口合法：非空、≤5 位、纯数字、可解析为 u16 */
function isValidPort(port: string): boolean {
  return /^[0-9]{1,5}$/.test(port) && Number(port) <= 65535;
}

/** IPv4：四段、各非空且可解析为 u8（Rust u8::from_str 容许前导 +） */
function isIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => /^\+?[0-9]+$/.test(part) && Number(part) <= 255);
}

/** 域名：含点、TLD 2-63 位纯字母、各 label 首尾字母数字且仅含字母数字 / - */
function isDomainName(host: string): boolean {
  const lower = host.toLowerCase();
  if (!lower.includes('.')) return false;
  const labels = lower.split('.');
  const tld = labels[labels.length - 1]!;
  if (tld.length < 2 || tld.length > 63 || !/^[a-z]+$/.test(tld)) return false;
  return labels.slice(0, -1).every(isDomainLabel);
}

function isDomainLabel(label: string): boolean {
  if (label === '' || label.length > 63) return false;
  if (!/^[a-z0-9]/.test(label) || !/[a-z0-9]$/.test(label)) return false;
  return /^[a-z0-9-]+$/.test(label);
}

/**
 * Unicode 空白切分 token（2026-12-03 说明级顺修——修前 ASCII 空白切分使全角空格
 * 分隔的中文正文与 URL 并作单 token、整行误判 URL-only 不预折）。
 */
function asciiTokens(text: string): string[] {
  const tokens: string[] = [];
  let start = -1;
  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    if (isWhiteSpaceCodePoint(cp)) {
      if (start >= 0) {
        tokens.push(text.slice(start, i));
        start = -1;
      }
      i += step;
      continue;
    }
    if (start < 0) start = i;
    i += step;
  }
  if (start >= 0) tokens.push(text.slice(start));
  return tokens;
}

/**
 * 字素序列的 URL token 下标区间（Unicode 空白切 token、URL 样者记 [起, 止) 开
 * 区间）——折行核心与编辑器 foldLine 共消费（URL token 内不设词内断点；分词口径
 * 与 urlBranchOf 单源——全角空格是 token 边界，其后中文正文不并入 URL token）。
 */
export function urlTokenRanges(graphemes: readonly string[]): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const n = graphemes.length;
  for (let i = 0; i < n;) {
    if (isUnicodeWhitespace(graphemes[i]!)) {
      i++;
      continue;
    }
    let e = i;
    while (e < n && !isUnicodeWhitespace(graphemes[e]!)) e++;
    if (isUrlLikeToken(graphemes.slice(i, e).join(''))) ranges.push([i, e]);
    i = e;
  }
  return ranges;
}

/** 文本是否含 URL 样 token（ASCII 空白切分，任一命中即真） */
export function textContainsUrlLike(text: string): boolean {
  return asciiTokens(text).some((token) => isUrlLikeToken(token));
}

/** 行的 URL 三分支判定：无 URL / 整行仅 URL / 混合 */
export function urlBranchOf(text: string): 'none' | 'url-only' | 'mixed' {
  let sawUrl = false;
  let sawNonUrl = false;
  for (const token of asciiTokens(text)) {
    if (isUrlLikeToken(token)) sawUrl = true;
    else if (isSubstantiveNonUrlToken(token)) sawNonUrl = true;
    if (sawUrl && sawNonUrl) return 'mixed';
  }
  return sawUrl ? 'url-only' : 'none';
}

/** 文本是否同时含 URL 样 token 与实义非 URL token */
export function textHasMixedUrlAndNonUrlTokens(text: string): boolean {
  return urlBranchOf(text) === 'mixed';
}

/** 整行是否仅 URL（含 URL 样 token 且无实义非 URL token——装饰性标记不计） */
export function textIsUrlOnly(text: string): boolean {
  return urlBranchOf(text) === 'url-only';
}

/* ---------------- 词界规则（L211 R30 同集单源） ---------------- */

/**
 * 断点字符（词界——连字符族 / 斜杠族 / 破折号之后可断；**不含 U+2011 不断行连字符**
 * ——其 Unicode 行类为 GL 粘连）。断点字符留前段行尾（计入 width，不悬挂）。
 * 对标来源 codex tui/src/bottom_pane/textarea/wrapping_tests.rs
 * preserves_textwrap_word_boundaries 金样。
 */
export const BREAK_AFTER_CODE_POINTS: ReadonlySet<number> = new Set([
  0x2d, 0x2010, 0x2012, 0x2013, 0x2015, 0x2f, 0x2215, 0x2014,
]);

/** 不间断空格三件（U+00A0 / U+2007 / U+202F）：归词不可拆、不作折点 */
const NONBREAKING_SPACES = new Set([' ', ' ', ' ']);

/**
 * Unicode White_Space 单码点判（Rust char::is_whitespace 同集——JS `\s` 缺 U+0085
 * 而多 U+FEFF，不直接借用）。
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
 * 而归词）。ASCII 快路。
 */
export function isBreakableSpace(grapheme: string): boolean {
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
 * 词内断点：前字素 prev 与后字素 next 皆非空白时其间可断否——①断点字符之后
 * （连字符 / 斜杠 / 破折号）或 ②CJK 逐字可断（宽字素在侧——UAX #14 ID 类断点
 * 近似）；禁则谓词先拦（后字素不可起行 / 前字素不可收行 → 不断）。
 */
export function canBreakInsideWord(prev: string, prevWidth: number, next: string, nextWidth: number): boolean {
  if (isLineStartProhibited(next) || isLineEndProhibited(prev)) return false;
  if (BREAK_AFTER_CODE_POINTS.has(prev.codePointAt(0)!)) return true;
  return prevWidth === 2 || nextWidth === 2;
}

/**
 * 行首空白前缀宽（悬挂缩进取值源——insert_history.rs leading_whitespace_prefix：
 * 首个非空白字符前的全部空白）。按显示宽累加。
 */
export function leadingWhitespaceWidth(graphemes: readonly string[], startColumn = 0): number {
  // R121 行 aware：行首 tab 按停靠位推进计宽（自 startColumn 起）
  let column = startColumn;
  for (const g of graphemes) {
    if (!isBreakableSpace(g)) break;
    column += g === '\t' ? tabStopAdvance(column) : graphemeWidth(g);
  }
  return column - startColumn;
}

/**
 * 悬挂缩进取值：续行悬挂缩进 = 行首空白前缀宽（L206 R32），帽 = ⌊宽/2⌋
 * （berry 守卫：深缩进行〔嵌套 JSON / 栈迹〕续行仍留半宽正文）。R121：行首 tab
 * 计停靠位宽（startColumn 承接 gutter）。
 */
export function hangingIndentOf(graphemes: readonly string[], width: number, startColumn = 0): number {
  const cap = Math.max(0, Math.floor(Math.max(1, width) / 2));
  return Math.min(leadingWhitespaceWidth(graphemes, startColumn), cap);
}

/* ---------------- 折行核心 ---------------- */

/** 折行选项 */
export interface WordWrapOptions {
  /** 首行可用宽（列；≤ 0 钳 1——坏参不丢字） */
  readonly width: number;
  /** 续行悬挂缩进列数（缺省 0；续行可用宽 = width − 缩进，钳 ≥ 1） */
  readonly subsequentIndent?: number;
  /**
   * 整行仅 URL 的处理档：'split'（缺省——退 break_words 字素切到行宽内，行集
   * 恒不越宽）/ 'unwrap'（不预折单行——交终端软折；只可用于原生 scrollback
   * 直写面且账物理行的消费位）。
   */
  readonly urlOnly?: 'split' | 'unwrap';
  /**
   * 首行显示起列（R121——gutter / 前缀已占列数：bullet 槽 `• `、user 块 `› `、编辑器
   * 提示符等；续行起列 = startColumn + subsequentIndent〔续行补列〕）。tab 停靠位以
   * 真实显示列为本（codex text_tabs.rs「including the synthetic gutter」同律）；
   * 缺省 0 = 行自起列 0。
   */
  readonly startColumn?: number;
}

/**
 * 字素序列词优先折行（FirstFit + break_words + 禁则回送）→ 每行的字素下标列表
 * （下行集按序串联、剔除折点弹丢的空白即还原入参——不丢字）：
 * - 词边界软折：空白后首字素 / 词内断点起的整词放不下 → 词前断（超宽词亦
 *   不填前行余位——textwrap break_apart 首块按整行宽切、不 Fit 即独占新行）；
 * - 超宽词字素硬折：词起于新行仍放不下 → 逐字素填到行宽（禁则回送同硬折）；
 * - 折点空白悬挂前行尾不入新行；行尾空白放得下保留、放不下丢弃（尾推守卫
 *   ——不产空白尾行）；行首前导空白是首行内容；
 * - URL 感知：URL token 内不设词内断点（整体保留），仍超宽回退逐字素切；
 *   整行仅 URL 且档 = unwrap → 单行原样返回；
 * - 首行宽 width、续行宽 width − subsequentIndent（续行缩进列由消费位补）；
 * - R121 tab 行 aware 停靠：`\t` 按段处理——推进到「当前显示列（startColumn +
 *   续行缩进 + 已占列）」的下一个 8 列停靠位；**放不下整停靠位即另起行**（行内
 *   有内容时 tab 前断——悬挂空白弹出律同其它折点）、新行按新起列重算；仅当行空
 *   且停靠位仍宽于行宽（次停靠宽 < 8 的极窄终端）才钳到行宽强制入段。与对标
 *   codex text_tabs.rs 的钳制形（tab 留在行尾填到行宽）有意分歧：berry inline 主屏
 *   透传 `\t` 交终端展开、发射面宽度账按纯停靠位计——行内每个 tab 的整停靠位
 *   必须落在行宽内，账面才与终端展开恒一致（钳制 tab 的终端展开会越出行宽——
 *   非 8 倍数列宽下物理行账漂移）；tab 字素原样入行集（投影归落格 / 发射位）。
 * 空入参出单一空行（调用面保空行语义）。
 */
export function wrapGraphemes(graphemes: readonly string[], options: WordWrapOptions): number[][] {
  const n = graphemes.length;
  const firstLimit = Math.max(1, Math.trunc(options.width));
  const indent = Math.max(0, Math.min(options.subsequentIndent ?? 0, firstLimit - 1));
  const restLimit = Math.max(1, firstLimit - indent);
  const startColumn = Math.max(0, Math.trunc(options.startColumn ?? 0));
  if (n === 0) return [[]];
  const widths: number[] = new Array<number>(n);
  const space: boolean[] = new Array<boolean>(n);
  /** tab 位图（R121——宽度行 aware 不入 widths 前缀和：词内无 tab〔可断空白〕，前缀和只在词宽算术消费） */
  const tab: boolean[] = new Array<boolean>(n);
  let lineContentEnd = n; // 行内容终点（行尾空白之外——尾推守卫判据）
  for (let i = 0; i < n; i++) {
    tab[i] = graphemes[i] === '\t';
    widths[i] = tab[i] ? 0 : graphemeWidth(graphemes[i]!);
    space[i] = isBreakableSpace(graphemes[i]!);
  }
  while (lineContentEnd > 0 && space[lineContentEnd - 1]) lineContentEnd--;

  // URL 三分支判定 + URL token 区间（ASCII 空白切 token）
  const urlRanges = urlTokenRanges(graphemes);
  const branch = urlBranchOf(graphemes.join(''));
  if (branch === 'url-only' && options.urlOnly === 'unwrap') {
    return [graphemes.map((_, k) => k)]; // 整行仅 URL：不预折（下标全列一行）
  }

  // 词内断点表：i 前可断（两侧非空白、非 URL token 内、词界规则）
  const breakBefore = new Uint8Array(n);
  let urlIdx = 0;
  for (let i = 1; i < n; i++) {
    if (space[i - 1] || space[i]) continue;
    while (urlIdx < urlRanges.length && urlRanges[urlIdx]![1] <= i) urlIdx++;
    const range = urlRanges[urlIdx];
    if (range !== undefined && range[0] < i && i < range[1]) continue; // URL token 内不断
    breakBefore[i] = canBreakInsideWord(graphemes[i - 1]!, widths[i - 1]!, graphemes[i]!, widths[i]!) ? 1 : 0;
  }
  // 显示宽前缀和（词宽算术零重复测宽）
  const prefixWidth: number[] = new Array<number>(n + 1);
  prefixWidth[0] = 0;
  for (let i = 0; i < n; i++) prefixWidth[i + 1] = prefixWidth[i]! + widths[i]!;

  /** 词终点：自 i 起到下一断点（空白 / 词内断点）前的字素下标（开区间） */
  const wordEndAt = (i: number): number => {
    let j = i + 1;
    while (j < n && !space[j] && !breakBefore[j]) j++;
    return j;
  };

  const rows: number[][] = [];
  let current: number[] = []; // 当前行字素下标（含词后悬挂空白——放不下判据的分母）
  let usedCols = 0; // 当前行已占显示宽
  let hasText = false; // 当前行含非空白字素（词前断的前提；悬挂的前提）
  let limit = firstLimit; // 当前行可用宽（首行 / 续行）

  /** 下标区间 [from, to) 内是否含非空白正文（纯空白段与有正文段的分界判据） */
  const hasNonSpaceIn = (arr: readonly number[], from: number, to: number): boolean => {
    for (let j = from; j < to; j++) if (!space[arr[j]!]) return true;
    return false;
  };

  /**
   * 字素下标序在起列 baseCol、行宽帽 rowLimit 下的投影显示宽（R121 乙 B4）：
   * 含 `\t` 时按 8 列停靠逐素推进（行首 tab 超帽钳满 rowLimit，与 tabAdvance 同律），
   * 避免禁则回送把 `\t` 当 0 宽计入导致新行越帽。
   */
  const projectedIndicesWidth = (indices: readonly number[], baseCol: number, rowLimit: number): number => {
    let col = baseCol;
    for (let k = 0; k < indices.length; k++) {
      const idx = indices[k]!;
      if (tab[idx]) {
        const stop = tabStopAdvance(col);
        col += k === 0 ? Math.max(0, Math.min(stop, rowLimit)) : stop;
      } else {
        col += widths[idx]!;
      }
    }
    return col - baseCol;
  };

  /**
   * 折点收行：在字素 i 前断。禁则回送先行——新行行首候选（首个回送字素，尚无
   * 回送时为字素 i 本身）不可起行 / 当行真实内容末字素不可收行 → 当行末字素弹出携下移；
   * 回送后新行 [回送…+i] 越帽即放弃（禁则让位硬断，已回送部分保留）。段无正文
   * 不收（幽灵空行防线；纯空白段——行首缩进越宽——照收占位行）；续行起宽切 restLimit。
   *
   * 2026-12-03 Wave 2 第二轮冷读 N1 修正：修前在禁则检查前无条件弹出当行尾部空白，
   * 致「开括号 + 空格 + 词」在词前折行时空格被丢弃、开括号携入新行后与后词黏连
   * （如 `'abc「 world'@8` → `["abc","「world"]`）。现律：
   * - 禁则判据跳过尾部空白看真实内容末字素（保留首轮须修 #6 成果：`'abc「   world'@5`
   *   第 0 行行尾不留 `'「'`）；
   * - 命中**行尾禁则**（开括号不可收行）时，开括号连同其后词间空白**整块回送**携入
   *   新行（空白与禁则字同去向——不丢空格、不黏词）；若含尾随空白连同字素 i 越帽，
   *   但当前段在开括号前仍有正文、确有尾随空白且开括号自身不越帽，在允许紧随硬折
   *   再切（`allowOverflowCarry`）时允许一次溢出携带，让当前行干净收口不留开括号行尾，
   *   紧随硬折再将空白弹出、词落再下一行；
   * - 仅命中**行首禁则**（闭合标点不可起行）时，折点空白仍弹丢（不占新行行首、不耗
   *   carry 宽——维持既有禁则回送弹空白律）；
   * - 收行前仅对有正文的行修掉尾随悬挂空白（纯空白段——超宽前导缩进占位行——保留）。
   * - 乙 B4：回送宽度与新行 `usedCols` 按收行后新行起列（`startColumn + (nextIsContinuation ? indent : 0)`）
   *   经 `projectedIndicesWidth` 投影计量，含 `\t` 回送不再越帽且与 `foldLine` 一致。
   */
  const emitBefore = (i: number, allowOverflowCarry: boolean): void => {
    const carry: number[] = [];
    let overflowCarried = false; // 溢出携带单次守卫（防多次越帽回送破坏下步硬折收口）
    /** 收行后若当行仍有剩余（remainLen > 0）或已有前序行，新行即续行（起列 startColumn + indent） */
    const nextRowGeom = (remainLen: number): { baseCol: number; rowLimit: number } => {
      const nextIsContinuation = rows.length > 0 || remainLen > 0;
      return {
        baseCol: startColumn + (nextIsContinuation ? indent : 0),
        rowLimit: nextIsContinuation ? restLimit : firstLimit,
      };
    };
    while (current.length > 0) {
      const nextFirst = carry.length > 0 ? graphemes[carry[0]!]! : graphemes[i]!;
      let contentEnd = current.length;
      while (contentEnd > 0 && space[current[contentEnd - 1]!]) contentEnd--;
      const hasContent = contentEnd > 0;
      const startProhibited = isLineStartProhibited(nextFirst);
      const endProhibited = hasContent && isLineEndProhibited(graphemes[current[contentEnd - 1]!]!);
      if (!startProhibited && !endProhibited) break;
      if (endProhibited) {
        // 行尾禁则：开括号 + 其后词间空白整块携下移（空白与禁则字同去向）
        const chunkStart = contentEnd - 1;
        const chunk = current.slice(chunkStart);
        const { baseCol, rowLimit } = nextRowGeom(chunkStart);
        const totalWithNext = projectedIndicesWidth([...chunk, ...carry, i], baseCol, rowLimit);
        if (totalWithNext > rowLimit) {
          if (
            allowOverflowCarry &&
            !overflowCarried &&
            hasNonSpaceIn(current, 0, chunkStart) &&
            contentEnd < current.length &&
            widths[current[chunkStart]!]! <= rowLimit
          ) {
            current.splice(chunkStart);
            carry.unshift(...chunk);
            overflowCarried = true;
          }
          break;
        }
        current.splice(chunkStart);
        carry.unshift(...chunk);
        continue;
      }
      // 仅行首禁则：折点空白弹丢（只出当行不入新行——不占新行行首、不耗 carry 宽）
      if (space[current[current.length - 1]!]) {
        current.pop();
        continue;
      }
      const head = current[current.length - 1]!;
      const { baseCol, rowLimit } = nextRowGeom(current.length - 1);
      if (projectedIndicesWidth([head, ...carry, i], baseCol, rowLimit) > rowLimit) break; // 回送无解——放弃硬断
      carry.unshift(current.pop()!);
    }
    // 收行前剪掉有正文行尾的悬挂可断空白（纯空白段——行首缩进越宽占位行——保留不弹）
    if (hasNonSpaceIn(current, 0, current.length)) {
      while (current.length > 0 && space[current[current.length - 1]!]) current.pop();
    }
    // 收行：弹空不收（幽灵空行防线，兼防超宽前导纯空白段推占位行并被 wrapText 续行叠缩进膨胀）
    if (current.length > 0) rows.push(current.slice());
    current = carry;
    // 续行起宽切 restLimit——但弹空未收且此前零行时，新行即首可见行（首行前导
    // 空白已随回送弹丢、不应再作续行）：仍按首行宽
    limit = rows.length > 0 ? restLimit : firstLimit;
    usedCols = projectedIndicesWidth(carry, startColumn + (rows.length > 0 ? indent : 0), limit);
    hasText = carry.length > 0;
  };

  /**
   * tab 列推进（R121 行 aware 停靠）：当前行的 tab 推进列——自「行显示起列
   * （首行 startColumn / 续行 startColumn + indent）+ 已占列」到下一个 8 列停靠位；
   * forceClamp = 行空且停靠位仍宽于行宽时钳到行宽（极窄终端强制入段——否则 tab 永远放不下）。
   */
  const tabAdvance = (forceClamp: boolean): number => {
    const stop = tabStopAdvance(startColumn + (rows.length > 0 ? indent : 0) + usedCols);
    return forceClamp ? Math.max(0, Math.min(stop, limit - usedCols)) : stop;
  };
  for (let i = 0; i < n; i++) {
    const w = widths[i]!;
    const isWs = space[i]!;
    // 前一字素是同段内的空白（段空时恒假——回送后段首即 i）
    const afterWs = current.length > 0 && space[current[current.length - 1]!]!;
    // ① 词边界软折：空白后首字素 / 词内断点起的整词放不下 → 词前断
    if (!isWs && hasText && (afterWs || breakBefore[i] === 1)) {
      if (usedCols + (prefixWidth[wordEndAt(i)]! - prefixWidth[i]!) > limit) emitBefore(i, true);
    }
    // R121 tab 按段处理：行尾 tab 放不下同普通尾空格丢弃（乙 N2——防幽灵纯空白尾行）；
    // 否则整停靠位放不下（行内有内容）→ 另起行再取停靠位；行空且仍放不下（次停靠宽）→
    // 钳到行宽强制入段；tab 原样入段（行尾悬挂空白弹出律同 emitBefore——悬挂空白不随 tab 下移）
    if (tab[i]) {
      // 二轮乙说明 #1：仅对已有内容行的行尾越宽 tab 走尾推丢弃，纯 `\t` 空行在极窄屏仍按行首钳制保留
      if (current.length > 0 && i >= lineContentEnd && usedCols + tabAdvance(false) > limit) continue;
      if (current.length > 0 && usedCols + tabAdvance(false) > limit) emitBefore(i, false);
      const advance = tabAdvance(current.length === 0);
      current.push(i);
      usedCols += advance;
      continue;
    }
    // ② 字素硬折：行尾空白是内容、放不下即丢弃（尾推守卫）；词后空白悬挂不触发
    //    折点（随后词放不下判据）；其余字素放不下 → 字素前断
    const trailing = i >= lineContentEnd;
    const hanging = hasText && isWs && !trailing;
    if (trailing && usedCols + w > limit) continue; // 行尾空白放不下——丢弃不入新行
    if (!hanging && usedCols > 0 && usedCols + w > limit) {
      emitBefore(i, true);
      // 溢出携带使新行 [开括号 + 空白] 仍容不下字素 i 时，再折一次收口（不许溢出携带——
      // 开括号独行成段、悬挂空白弹出、词落再下一行，每行恒不越帽）
      if (usedCols > 0 && usedCols + w > limit) emitBefore(i, false);
    }
    current.push(i);
    usedCols += w;
    if (!isWs) hasText = true;
  }
  rows.push(current); // 末行（行尾空白放得下已入段——保留为内容）
  return rows;
}

/* ---------------- wrapText（字符串薄壳——整字三原语之三） ---------------- */

/** wrapText 选项（2026-12-02 R32——L206 整字三原语条翻档） */
export interface WrapTextOptions {
  /**
   * 续行悬挂缩进 = 行首空白前缀宽（缺省 true；insert_history.rs:241-250
   * leading_whitespace_prefix 同律，帽 ⌊宽/2⌋——hangingIndentOf）。行集须
   * verbatim 回锚源串的消费位（wrapTextSegments——续行补列不在源串）关本档。
   */
  readonly hangingIndent?: boolean;
  /**
   * 整行仅 URL 的处理档：'split'（缺省——字素切到行宽内、行集恒不越宽）/
   * 'unwrap'（不预折单行交终端软折——只可用于原生 scrollback 直写面且账物理行
   * 的消费位）。
   */
  readonly urlOnly?: 'split' | 'unwrap';
  /** 首行显示起列（R121——前缀 / gutter 已占列；tab 停靠位以此为本；缺省 0） */
  readonly startColumn?: number;
}

/**
 * 整字三原语之三·整字换行：按 cols 折行——
 *
 * 2026-12-02 R32（L206 翻档）：折行算法 = 本件词优先原语（FirstFit 词界折 +
 * 超宽词 break_words 字素切 + URL 感知三分支 + 禁则回送），本函数是其字符串
 * 薄壳：段切分 / 消毒 / 空行语义 / 续行悬挂缩进补列在此。既有律维持：显式 \n
 * 强制换行（段语义保留，空行保留）；行末剩一列遇双宽字素整字下移**第二列不
 * 悬挂**；ZWJ 家族**跨行不撕裂**；CJK 折行禁则（闭合标点不可起行 / 开括号不
 * 可收行——当行末字素携下移，回送越帽即放弃硬断）；折点空守卫（折点落在行首
 * 不推幽灵空行）；行首前导空白是首行内容（续行按悬挂缩进补列、不照搬源空白）；
 * 行尾空白放得下保留、放不下丢弃（尾推守卫）。
 */
export function wrapText(text: string, cols: number, options?: WrapTextOptions): string[] {
  if (cols <= 0) return [sanitizeDisplayText(text)]; // 非法宽防御：不折行整段返回（坏参不丢字；消毒仍做）
  const lines: string[] = [];
  const startColumn = options?.startColumn ?? 0;
  // 先单源消毒再按显式换行分段（空段保留——空行语义），段内再走词优先原语
  //（R121：消毒缺省保留 tab——行集携 `\t` 原样，停靠位经 startColumn 行 aware 推进）
  for (const paragraph of sanitizeDisplayText(text).split('\n')) {
    if (paragraph === '') {
      lines.push('');
      continue;
    }
    const graphemes = splitGraphemes(paragraph);
    let indent = options?.hangingIndent === false ? 0 : hangingIndentOf(graphemes, cols, startColumn);
    let rows = wrapGraphemes(graphemes, {
      width: cols,
      subsequentIndent: indent,
      urlOnly: options?.urlOnly,
      startColumn,
    });
    // 超宽前导空格不膨胀（2026-12-03 说明级顺修）：首行落成纯空白占位行（前导空白 +
    // 首字素放不进首行）时悬挂缩进归零重折。修前续行仍按 hangingIndentOf 补列
    //（'      hello'@4 → 总空格 14 > 原前导 6）；归零后空白占位行恰承载源前导空格、
    // 续行零补列——总空格宽 = 原前导空格宽。禁则回送弹空首行（'  ）你'@2）不出纯空白
    // 首行——不触发、悬挂缩进维持
    if (indent > 0 && rows.length > 1 && rows[0]!.every((k) => isBreakableSpace(graphemes[k]!))) {
      indent = 0;
      rows = wrapGraphemes(graphemes, { width: cols, subsequentIndent: 0, urlOnly: options?.urlOnly, startColumn });
    }
    for (let r = 0; r < rows.length; r++) {
      // 行序 0 = 首行（前导空白是其内容；幽灵空行守卫后首个可见行同按首行——其
      // 前导空白已随回送弹丢）；续行补 indent 列悬挂缩进
      const first = r === 0;
      lines.push((first ? '' : ' '.repeat(indent)) + rows[r]!.map((k) => graphemes[k]!).join(''));
    }
  }
  return lines;
}
