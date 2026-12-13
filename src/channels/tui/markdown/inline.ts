/**
 * Markdown 行内解析件（07 §4.1 引擎节件 6 Markdown 件——批 10d-4；2026-12-03 TUI 对标
 * Codex 批 3c 规范先行 R101／R104／R105 三条重写——07 篇 L211 与 L274）。
 *
 * 结构：**项化扫描 → 定界符跑配对 → 样式栈展平 → 裸 URL 后注**四步（零依赖自研）：
 * 1. 扫描（R104）：反斜杠转义 ASCII 标点与 HTML 实体在扫描位解码为原子字符（被转义
 *    字符作 plain、不参与标记识别；具名 amp／lt／gt／quot／apos／nbsp + `&#NN;`／
 *    `&#xHH;`，code span 内不解码）；行内码按反引号跑等长配对（CommonMark 律）；
 *    方括号先配对找 `](`、向前取最近未配对 `[`（`[^1]`／`[1]` 字面留文不劫持同段
 *    真链接——R107 引用式三形维持）；`<scheme:…>` 自动链接（label 按字面呈现——不做行内
 *    解析、不解实体，CommonMark 自动链接文本字面）；`![alt](url)` 图片；
 * 2. 配对（R101）：`*`／`_`／`~~` 定界符跑按 CommonMark 左右翼判据入栈、遇闭合按
 *    「最近同形可开定界符」出栈叠样式（规则三：开/闭任一可双向时、闭者剩余长非 3 倍
 *    且开闭剩余长之和为 3 倍 → 不配对——micromark resolveAllAttention 同形）——
 *    `***x***` 得 bold+italic 单段、
 *    `**bold *nested* end**` 内层 italic 嵌套；空标记体不产空 span、未闭合退纯文本；
 * 3. 展平：样式栈（bold／italic／strike）沿嵌套累积到叶子文本——InlineSpan 平铺
 *    形不变（strike 位新增，映射 SGR 9）；链接呈现族（R105）在此铸：
 *    - web 链接（webHref 白名单）：LabelOnly 档 label underline + href；WithDestination
 *      档再缀 ` (` + 目标（link 样式携 href）+ `)`（对标来源 codex markdown_render.rs
 *      pop_link :2347-2434）；
 *    - 本地路径（`file://`、`/`、`~/`、`./`、`../`、`\\`、`X:/`）：label 无样式无 href +
 *      ` (` + 相对化目标（cwd；`#L12C3`→`:12:3`）+ `)` code 样式（不链但显目标——
 *      对标来源 local_links.rs）；图片只出 alt；
 *    - 非 web scheme（mailto 等）：label 不 underline + ` (dest)`；
 * 4. 后注：裸 URL 子段 underline（**code 段内不注**）、尾随标点按 codex
 *    trailing_url_end（`?` 仅前字符为未配对闭界符时剥、`:` 不剥；中文尾随标点剥离
 *    保留为 berry 加法——其中 CJK 闭界符同按「未配闭合界符平衡判据」剥，URL 体内有
 *    配对开界符时不剥）。
 *
 * 挖掘 36 轮〔5〕OSC-8：链接目标以 href 元数据随 span 携带——渲染管线发射位译
 * OSC-8 超链；`webHref` 是唯一放行口（http/https 白名单 + 控制字消毒 + R105 起补
 * host 非空判据与 8 KiB 目标字节帽；折行 URL 判定与 OSC-8 白名单两层单源——白名单
 * 不随尾随判定放宽）。流式判稳：span 文本随链接呈现档变 → 行集几何变——档位由
 * 进程级一次解析槽（link-display.ts）定格、三路同注禁中途翻。
 */
import { LABEL_ONLY_CONTEXT, type LinkRenderContext } from './link-display.js';

/** 行内样式段（text 为纯呈现文本，样式位可叠） */
export interface InlineSpan {
  readonly text: string;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
  /** 行内代码（呈现面着 ANSI 中性色——markdown.ts 渲染位并入） */
  readonly code?: boolean;
  /** 删除线（R101——`~~x~~`；spanStyle 映射 SGR 9） */
  readonly strike?: boolean;
  /**
   * 链接目标（OSC-8 元数据）：仅 http/https 且 host 非空、已剥控制字节、≤ 8 KiB
   * （webHref 单源）；缺席 = 非链段。裸 URL 后注段同携（R105 起子段 underline）。
   */
  readonly href?: string;
}

/** 超链目标字节帽（R105 ③——对标来源 codex terminal_hyperlinks.rs MAX_HYPERLINK_DESTINATION_BYTES：目标随每格重复入链缓冲，超大 URL 照纯文本显） */
export const MAX_HREF_BYTES = 8 * 1024;

/** UTF-8 字节长（码位扫描——代理对计 4） */
function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

/**
 * web 链接目标判据（挖掘 36 轮〔5〕单源 + R105 ③ 安全帽）：http/https 白名单（scheme 大小写
 * 不敏感——URL scheme 律，`HTTPS://` 同铸链）+ C0/C1 控制字节消毒 + **host 非空**（authority
 * 剥 userinfo〔末 `@` 前段〕与端口后须非空——`https://` 空体、仅 userinfo `https://@/p`、仅端口
 * `https://:/p`／`https://user@:80/p` 皆不铸链；IPv6 字面量以 `[…]` 整体为 host；对标来源
 * codex `Url::parse` 拒空 host）+ 目标字节帽。非 web scheme（mailto/file/相对路径）返回
 * undefined——不链但显目标（R105 ②）。发射位（osc8Open）与解析位（链接/裸 URL 后注）双消费
 * ——本函数是唯一放行口。2026-12-03 首轮独立冷读乙路 F5：host 判据自 authority 近似收紧。
 */
export function webHref(raw: string): string | undefined {
  if (!/^https?:\/\//i.test(raw)) return undefined; // 白名单外拒链
  // eslint-disable-next-line no-control-regex
  const clean = raw.replace(/[\x00-\x1f\x7f-\x9f]/g, ''); // C0/DEL + C1 剥除（OSC 载荷注入防御）
  const rest = clean.slice(clean.indexOf('://') + 3);
  const authorityEnd = rest.search(/[/?#]/);
  const authority = authorityEnd < 0 ? rest : rest.slice(0, authorityEnd);
  // host = authority 去 userinfo（末 `@` 及其之前）再去端口（IPv6 字面量以 `]` 为界，方括号内冒号不是端口分隔）
  const at = authority.lastIndexOf('@');
  const hostPort = at >= 0 ? authority.slice(at + 1) : authority;
  const bound = hostPort.startsWith('[') ? hostPort.indexOf(']') + 1 : hostPort.indexOf(':');
  const host = bound === 0 ? '' : bound < 0 ? hostPort : hostPort.slice(0, bound);
  if (host === '') return undefined; // host 非空判据
  if (utf8ByteLength(clean) > MAX_HREF_BYTES) return undefined; // 8 KiB 目标字节帽
  return clean;
}

/** ASCII 标点（CommonMark 转义域） */
const ASCII_PUNCT_RE = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/;
/** 空白判（翼判据 / 游程界——JS `\s` 含 U+00A0 等 Unicode 空白） */
const WHITESPACE_RE = /\s/;
/** Unicode 标点（翼判据——CommonMark 0.31：P* 与 S* 两类） */
const PUNCT_RE = /[\p{P}\p{S}]/u;

/* ---------------- 实体解码（R104 ②） ---------------- */

/** 具名实体白名单（规范点名六具名——HTML5 全表不采；余者字面） */
const NAMED_ENTITIES: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', '\u00a0'],
]);

/** 实体形（`&name;`／`&#NN;`／`&#xHH;`——分号必在） */
const ENTITY_RE = /^&(#[xX][0-9a-fA-F]{1,7}|#[0-9]{1,7}|[a-zA-Z][a-zA-Z0-9]{1,31});/;

/** U+FFFD 替换字符（非法 / 控制码位实体的统一出口——以码位书写） */
const REPLACEMENT = String.fromCodePoint(0xfffd);

/**
 * windows-1252 重映射表（CommonMark 2.5——数值实体 0x80–0x9F 不出 C1 控制符，按 windows-1252
 * 对应可见字符解码；下标 = 码位 − 0x80）。五个未定义位（0x81 / 0x8D / 0x8F / 0x90 / 0x9D）
 * 取 U+FFFD——不出控制码位。以码位书写（避免行内散落字面字符），构造期一次转串。
 */
const WINDOWS_1252_C1: readonly string[] = [
  // 0x80–0x87：€ 未定义 ‚ ƒ „ … † ‡
  0x20ac, 0xfffd, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021,
  // 0x88–0x8F：ˆ ‰ Š ‹ Œ 未定义 Ž 未定义
  0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0xfffd, 0x017d, 0xfffd,
  // 0x90–0x97：未定义 ‘ ’ “ ” • – —
  0xfffd, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
  // 0x98–0x9F：˜ ™ š › œ 未定义 ž Ÿ
  0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0xfffd, 0x017e, 0x0178,
].map((codePoint) => String.fromCodePoint(codePoint));

/**
 * 数值实体码位 → 呈现字符（2026-12-03 07 篇 L211 R104 落码注——首轮独立冷读乙路 F1：
 * 修前 C1 原样出码位、穿过显示层 sanitizeDisplayText〔只兜 C0/DEL〕到 ANSI 出口）：
 * - 非法码位（0 / 代理区 / 超 U+10FFFF）→ U+FFFD（CommonMark 律）；
 * - C1（0x80–0x9F）经 windows-1252 重映射成对应可见字符（CommonMark 2.5），未定义位 → U+FFFD；
 * - C0 控制符（0x00–0x1F，制表符 0x09 除外）与 DEL（0x7F）→ U+FFFD（berry 安全加法——解码出的
 *   控制符不进显示链：既不触发转义序列吞邻字，也不在标题 / 表格格内注入硬换行）。
 */
function decodeNumericEntity(value: number): string {
  if (value === 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return REPLACEMENT;
  if (value >= 0x80 && value <= 0x9f) return WINDOWS_1252_C1[value - 0x80]!;
  if (value < 0x20 ? value !== 0x09 : value === 0x7f) return REPLACEMENT;
  return String.fromCodePoint(value);
}

/** 单实体解码（命中返回解码串与长度；非白名单具名返回 null = 字面） */
function decodeEntity(text: string, at: number): { readonly char: string; readonly length: number } | null {
  const m = ENTITY_RE.exec(text.slice(at));
  if (m === null) return null;
  const body = m[1]!;
  let char: string;
  if (body.startsWith('#')) {
    const hex = body[1] === 'x' || body[1] === 'X';
    const value = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
    // 非法码位（0 / 代理区 / 超 U+10FFFF）→ U+FFFD（CommonMark 律）；C1 / C0 / DEL 见 decodeNumericEntity
    char = decodeNumericEntity(value);
  } else {
    const named = NAMED_ENTITIES.get(body);
    if (named === undefined) return null;
    char = named;
  }
  return { char, length: m[0].length };
}

/** 反斜杠转义 + 实体解码串（链接目的专用——CommonMark link_dest 同律） */
function decodeEscapesAndEntities(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '\\' && ASCII_PUNCT_RE.test(text[i + 1] ?? '')) {
      out += text[i + 1]!;
      i++;
      continue;
    }
    if (ch === '&') {
      const entity = decodeEntity(text, i);
      if (entity !== null) {
        out += entity.char;
        i += entity.length - 1;
        continue;
      }
    }
    out += ch;
  }
  return out;
}

/* ---------------- 括号配对（R104 ③ / R105） ---------------- */

/**
 * 方括号配对：自 open 位（`[`）起找配对 `]` 的下标——嵌套 `[` 计深、反斜杠转义跳一位；
 * 无配对返 -1。link text 内含平衡嵌套括号的形不误配。
 */
function matchBracket(text: string, open: number): number {
  let depth = 1;
  for (let i = open + 1; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '\\') {
      i++; // 转义字跳过（不参与配对）
      continue;
    }
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * 圆括号平衡定位（R105——修 `)` 首截）：自 open 位（`(`）起找配对 `)`——嵌套 `(` 计深
 * （`…/Foo_(bar))` 外层 `)` 不被内层 `)` 提前截断）、转义跳一位；无配对返 -1。
 */
function matchParen(text: string, open: number): number {
  let depth = 1;
  for (let i = open + 1; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** 链接 title 形（`"…"`／`'…'`／`(…)`——须整串恰为一 title） */
function parseLinkTitle(text: string): string | null {
  const open = text[0];
  const close = open === '"' ? '"' : open === "'" ? "'" : open === '(' ? ')' : null;
  if (close === null || text.length < 2) return null;
  for (let i = 1; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === close) return i === text.length - 1 ? text.slice(1, i) : null;
  }
  return null;
}

/**
 * 链接目的 + 可选 title 解析（CommonMark 6.6 inline link：`<dest>` 尖括号形或非空白
 * 游程，其后可随空白分隔的 title）。余文非合法 title / 目的为空 → null（整体非链接，
 * 调用位落字面）。目的内反斜杠转义与实体解码（pulldown-cmark 同律）。
 */
function parseLinkDestination(inner: string): string | null {
  let rest = inner.trim();
  let destination: string;
  if (rest.startsWith('<')) {
    let k = 1;
    for (; k < rest.length; k++) {
      const ch = rest[k]!;
      if (ch === '\\' && k + 1 < rest.length) {
        k++;
        continue;
      }
      if (ch === '>') break;
      if (ch === '<' || ch === '\n') return null;
    }
    if (k >= rest.length) return null;
    destination = rest.slice(1, k);
    rest = rest.slice(k + 1).trim();
  } else {
    const run = /^[^\s]+/.exec(rest);
    if (run === null) return null;
    destination = run[0];
    rest = rest.slice(destination.length).trim(); // 目的后的空白分隔不入 title 判
  }
  if (rest !== '' && parseLinkTitle(rest) === null) return null;
  return destination === '' ? null : decodeEscapesAndEntities(destination);
}

/* ---------------- 引用式链接定义表（R107） ---------------- */

/** 引用式链接定义表（CommonMark 6.6）：归一化 label → 目的串（原始未消毒——webHref 白名单在解析位消费）。由 blocks.ts 预扫收集、parseMarkdown 注入。 */
export type LinkDefinitions = ReadonlyMap<string, string>;

/**
 * label 归一化（CommonMark 6.6：首尾空白剥除 + 内部空白游程折叠单空格 + 大小写不敏感
 * ——Unicode case fold 以 toLowerCase 近似）：定义 label 与引用 id 同律。
 */
export function normalizeLinkLabel(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** 行内链 / 引用式三形命中产物（label = 原始子串待递归解析） */
interface ParsedLink {
  readonly label: string;
  readonly destination: string;
  /** 消费终点（exclusive——调用位自此续扫） */
  readonly end: number;
}

/**
 * 自 `[` 位试解析链接：① 行内链 `[label](dest "title"?)`（先配对方括号、再平衡定位
 * 圆括号——R104 ③／R105）；② R107 引用式三形（全式 / 折叠式 / 快捷式）。全不中返
 * null（`[` 落字面、后续照常扫描——字符零丢）。未命中引用 id 记入 unresolved（流式
 * 后到定义的权威重建判据）。
 */
function tryParseLink(
  text: string,
  open: number,
  definitions?: LinkDefinitions,
  unresolved?: Set<string>,
): ParsedLink | null {
  const close = matchBracket(text, open);
  if (close < 0) return null;
  const label = text.slice(open + 1, close);
  // ① 行内链：`](` 紧随 → 平衡圆括号定位目的串
  if (text[close + 1] === '(') {
    const closeParen = matchParen(text, close + 1);
    if (closeParen > close + 2) {
      const destination = parseLinkDestination(text.slice(close + 2, closeParen));
      if (destination !== null) return { label, destination, end: closeParen + 1 };
    }
    // `](` 形而目的不合法 → 整体非链接（CommonMark：不回落引用式——`](` 已消费语义）
    return null;
  }
  // ② 引用式链接三形（R107——CommonMark 6.6）
  const labelId = normalizeLinkLabel(label);
  const isFootnote = labelId.startsWith('^'); // 脚注引用不做（[^1] 恒字面）
  const fullForm = text[close + 1] === '[' && text[close + 2] !== ']'; // `[text][id]`（非折叠式）
  if (fullForm) {
    const idClose = matchBracket(text, close + 1);
    if (idClose > close + 2) {
      const id = normalizeLinkLabel(text.slice(close + 2, idClose));
      if (id !== '' && !id.startsWith('^')) {
        const destination = definitions?.get(id);
        if (destination !== undefined) return { label, destination, end: idClose + 1 };
        unresolved?.add(id); // 后到定义的权威重建判据（StreamingMarkdown 消费）
      }
    }
    return null; // 未命中或非法 id（空白 / 脚注）：按字面回退——`[` 落 plain、自 open+1 续扫
  }
  // 折叠式 [text][] 与快捷式 [id]：id = label 归一化（快捷式须定义在场才成链）
  const collapsed = text[close + 1] === '[' && text[close + 2] === ']';
  const destination = !isFootnote && labelId !== '' ? definitions?.get(labelId) : undefined;
  if (destination !== undefined && (collapsed || text[close + 1] !== '[')) {
    return { label, destination, end: close + (collapsed ? 3 : 1) };
  }
  if (!isFootnote && labelId !== '' && unresolved !== undefined && definitions !== undefined) {
    // 候选记账（折叠式 / 快捷式未命中）：定义表在场才记（无定义表的独立调用无「后到」语义）
    unresolved.add(labelId);
  }
  return null;
}

/* ---------------- 本地链接目标（R105 ②——对标来源 local_links.rs） ---------------- */

/** 本地路径判（对标来源 is_local_path_like_link：`file://`、`/`、`~/`、`./`、`../`、`\\`、`X:/`·`X:\`） */
function isLocalPathLike(destination: string): boolean {
  return /^(?:file:\/\/|\/|~\/|\.\/|\.\.\/|\\\\|[A-Za-z]:[\\/])/.test(destination);
}

/** `#L12`／`#L12C3`／`#L12C3-L14C9` 位置片段 → `:12`／`:12:3`／`:12:3-14:9`（非位置片段返 null） */
function normalizeHashLocation(fragment: string): string | null {
  const m = /^L(\d+)(?:C(\d+))?(?:-L(\d+)(?:C(\d+))?)?$/.exec(fragment);
  if (m === null) return null;
  const range = m[3] === undefined ? '' : `-${m[3]}${m[4] === undefined ? '' : `:${m[4]}`}`;
  return `:${m[1]}${m[2] === undefined ? '' : `:${m[2]}`}${range}`;
}

/**
 * 百分号解码；控制符 → U+FFFD——与实体解码同律（07 篇 L211 R104 落码注：解码出的控制符
 * 不进显示链）。显示层 sanitizeDisplayText 只兜 C0 / DEL：C1 原样到 ANSI 出口、ESC 连邻字
 * 被当转义序列整段吞、LF 在标题 / 表格格内注入硬换行（二轮窄审 N1——修前 decodeURIComponent
 * 的产物直接拼进显示）。坏编码保原样（半截百分号序列不解出）——回退分支同样过中和：原串里的
 * 裸控制符与成功分支同处置（三轮窄审 R1——修前回退路把裸 ESC 交显示层吞邻字）。
 */
function decodePercent(text: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(text);
  } catch {
    return neutralizeControlCodes(text);
  }
  return neutralizeControlCodes(decoded);
}

/**
 * 控制码位中和：C0（制表符 0x09 除外）/ DEL / C1 → U+FFFD，其余原样（无控制符时原串直返）。
 * @param {string} text 文本
 * @returns {string} 中和后的文本
 */
function neutralizeControlCodes(text: string): string {
  return Array.from(text).some((ch) => isControlCodePoint(ch.codePointAt(0)!))
    ? Array.from(text, (ch) => (isControlCodePoint(ch.codePointAt(0)!) ? REPLACEMENT : ch)).join('')
    : text;
}

/**
 * 是否控制码位：C0（制表符 0x09 除外）、DEL、C1——以码位判定（源码不写字面控制符）。
 * @param {number} code 码位
 * @returns {boolean} 判定
 */
function isControlCodePoint(code: number): boolean {
  return (code < 0x20 && code !== 0x09) || (code >= 0x7f && code <= 0x9f);
}

/** 分隔符归一（反斜杠 → 正斜杠；UNC `\\server\share` → `//server/share`） */
function normalizeSlashes(path: string): string {
  if (path.startsWith('\\\\')) return `//${path.slice(2).replace(/\\/g, '/').replace(/^\/+/, '')}`;
  return path.replace(/\\/g, '/');
}

/** 剥尾随分隔符（根 `/`、`//`、`C:/` 保） */
function trimTrailingSeparator(path: string): string {
  if (path === '/' || path === '//' || /^[A-Za-z]:\/$/.test(path)) return path;
  return path.replace(/\/+$/, '');
}

/** 相对路径（含 `~/`）原样；绝对路径严格位于 cwd 之下才相对化（等于 cwd / 外部保绝对） */
function relativizeToCwd(path: string, cwd: string): string {
  if (!/^(?:\/\/|\/|[A-Za-z]:\/)/.test(path)) return path;
  const base = trimTrailingSeparator(cwd);
  const target = trimTrailingSeparator(path);
  if (target === base) return path;
  if (base === '/' || base === '//') return target.replace(/^\//, '');
  return target.startsWith(`${base}/`) ? target.slice(base.length + 1) : path;
}

/**
 * 本地链接目标显示形：`file://` 剥 scheme → 位置后缀（`#L12C3` 优先、否则 `:12`·`:12:3`
 * 冒号形）剥出 → 百分号解码 → 分隔符归一 → 绝对路径按 cwd 相对化（Codex
 * `render_local_link_target` 同序）。词法归一（不触文件系统、不解析符号链接）。
 */
function formatLocalTarget(destination: string, cwd: string | undefined): string {
  let path = destination.startsWith('file://') ? destination.slice('file://'.length) : destination;
  let location = '';
  const hash = path.lastIndexOf('#');
  if (hash >= 0) {
    const normalized = normalizeHashLocation(path.slice(hash + 1));
    if (normalized !== null) {
      location = normalized;
      path = path.slice(0, hash);
    }
  }
  if (location === '') {
    const colon = /:\d+(?::\d+)?(?:[-–]\d+(?::\d+)?)?$/.exec(path);
    if (colon !== null) {
      location = colon[0];
      path = path.slice(0, -location.length);
    }
  }
  path = normalizeSlashes(decodePercent(path));
  if (path.startsWith('./')) path = path.slice(2); // 词法归一：`./src/x` → `src/x`（裁决锁 `[l](./src/lib.rs)` → `l (src/lib.rs)`）
  if (cwd !== undefined) path = relativizeToCwd(path, normalizeSlashes(cwd));
  return path + location;
}

/* ---------------- 项模型（扫描 / 配对 / 展平） ---------------- */

type Node =
  /** 已解码的普通文本（可含字面定界符——不再参与标记识别） */
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'autolink'; readonly dest: string }
  | { readonly kind: 'link'; readonly label: string; readonly dest: string; readonly image: boolean }
  /** 配对成的强调节点（strong = 粗体 / strike = 删除线；否则斜体） */
  | { readonly kind: 'em'; readonly strong: boolean; readonly strike: boolean; readonly children: Node[] }
  /** 未消费的定界符跑（n = 剩余可配对数——部分消费后递减；规则三按剩余长判；run = 原始游程长） */
  | {
      readonly kind: 'delim';
      readonly ch: string;
      n: number;
      /** 原始游程长（流式预览孤立开定界符剥隐的「整段跑」判据——n === run 即全未配对） */
      readonly run: number;
      readonly canOpen: boolean;
      readonly canClose: boolean;
    };

/** 自动链接形（CommonMark 6.7：`<scheme:…>`——scheme 2–32 字符、体不含空白与尖括号） */
const AUTOLINK_RE = /^<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\x00-\x20<>]*)>/;

/** 同字符游程长 */
function runLength(text: string, at: number, ch: string): number {
  let n = 0;
  while (text[at + n] === ch) n++;
  return n;
}

/** 自 from 起找恰为 length 的反引号跑（CommonMark code span 闭栏须等长） */
function findBacktickRun(text: string, from: number, length: number): number {
  let k = from;
  while (k < text.length) {
    if (text[k] === '`') {
      const n = runLength(text, k, '`');
      if (n === length) return k;
      k += n;
    } else k++;
  }
  return -1;
}

/** code span 体：两端皆空格（且非全空格）时各剥一（CommonMark） */
function codeSpanBody(raw: string): string {
  if (raw.length >= 2 && raw.startsWith(' ') && raw.endsWith(' ') && raw.trim() !== '') return raw.slice(1, -1);
  return raw;
}

/**
 * 定界符跑翼判据（CommonMark 6.2）：左翼 = 后非空白 ∧（后非标点 ∨ 前为空白/标点）；
 * 右翼 = 前非空白 ∧（前非标点 ∨ 后为空白/标点）。`*`·`~`：可开 = 左翼、可闭 = 右翼；
 * `_` 另加词内限制（可开须非右翼或前为标点；可闭须非左翼或后为标点——
 * `snake_case_name` 不触发）。行首/行尾按空白论。
 */
function delimiterFlanking(
  text: string,
  start: number,
  end: number,
  ch: string,
): { canOpen: boolean; canClose: boolean } {
  const prev = start > 0 ? text[start - 1] : undefined;
  const next = end < text.length ? text[end] : undefined;
  const prevWs = prev === undefined || WHITESPACE_RE.test(prev);
  const nextWs = next === undefined || WHITESPACE_RE.test(next);
  const prevPunct = prev !== undefined && PUNCT_RE.test(prev);
  const nextPunct = next !== undefined && PUNCT_RE.test(next);
  const leftFlanking = !nextWs && (!nextPunct || prevWs || prevPunct);
  const rightFlanking = !prevWs && (!prevPunct || nextWs || nextPunct);
  if (ch === '_') {
    return {
      canOpen: leftFlanking && (!rightFlanking || prevPunct),
      canClose: rightFlanking && (!leftFlanking || nextPunct),
    };
  }
  return { canOpen: leftFlanking, canClose: rightFlanking };
}

/**
 * 强调配对（对标来源 CommonMark 附录 process emphasis——就地实现）：自左向右，遇可闭
 * 定界符向前找最近同形可开定界符；规则三 = 开/闭**任一**可双向时、闭者剩余长非 3 的
 * 倍数且开闭剩余长之和为 3 的倍数 → 跳过该开者续找（剩余长 = 部分消费后的余量，
 * micromark resolveAllAttention 同形——CommonMark spec 例 `*foo***bar*` →
 * `<em>foo</em>**bar*`）。命中取 min(2, 开余, 闭余) 为强度铸 em 节点
 *（其间节点入子——配对间的孤立定界符随之出栈，`**a*b**c*` 的中位 `*` 不再配对）；
 * 开者耗尽即移除，闭者有余续配更早开者（`***a***` 得 em(strong)）。未配对定界符留
 * 作后续可开者或字面。
 */
function resolveEmphasis(nodes: Node[]): void {
  for (let k = 0; k < nodes.length; k++) {
    const closer = nodes[k]!;
    if (closer.kind !== 'delim' || !closer.canClose) continue;
    while (closer.n > 0) {
      let found = -1;
      for (let j = k - 1; j >= 0; j--) {
        const candidate = nodes[j]!;
        if (candidate.kind !== 'delim' || candidate.ch !== closer.ch || !candidate.canOpen || candidate.n === 0)
          continue;
        // 规则三（CommonMark spec 例 `*foo***bar*` → `<em>foo</em>**bar*`）：判据取**当前
        // 剩余游程长**（部分消费后的余量——micromark resolveAllAttention 同形），非原游程长
        if ((candidate.canClose || closer.canOpen) && closer.n % 3 !== 0 && (candidate.n + closer.n) % 3 === 0) {
          continue;
        }
        found = j;
        break;
      }
      if (found < 0) break;
      const opener = nodes[found]!;
      if (opener.kind !== 'delim') break;
      const strength = Math.min(2, opener.n, closer.n);
      opener.n -= strength;
      closer.n -= strength;
      const children = nodes.splice(found + 1, k - found - 1); // 开者与闭者之间的节点入子
      const em: Node = { kind: 'em', strong: strength === 2, strike: opener.ch === '~', children };
      nodes.splice(found + 1, 0, em); // em 落开者之后、闭者之前
      k = found + 2; // 闭者新位
      if (opener.n === 0) {
        nodes.splice(found, 1);
        k = found + 1;
      }
    }
  }
}

/** 样式栈（展平累积位——bold／italic／strike） */
interface StyleStack {
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly strike?: boolean;
}

/** 链接呈现铸造（R105 ①②——见件头第 3 步） */
function renderLink(
  node: Extract<Node, { kind: 'link' }>,
  context: LinkRenderContext,
  definitions: LinkDefinitions | undefined,
  unresolved: Set<string> | undefined,
  literalLabel = false,
): InlineSpan[] {
  // label 递归行内解析（CommonMark 链接不嵌套——内层链接字面）。自动链接 label 按字面
  //（2026-12-03 R104 落码注——首轮独立冷读乙路 F3：CommonMark 6.7 自动链接文本不做行内解析、
  // 不解实体——`<http://x.com/Foo*bar*>` 不产 em、`\[` 不剥反斜杠；修前经 parseInline 递归）
  const labelSpans: InlineSpan[] = literalLabel
    ? [{ text: node.label }]
    : parseInline(node.label, definitions, unresolved, context);
  if (node.image) return labelSpans; // 图片只出 alt plain（目标不显）
  const hasVisibleLabel = labelSpans.some((span) => span.text.trim() !== '');
  const href = webHref(node.dest);
  if (href !== undefined) {
    const label = labelSpans.map((span) => ({ ...span, underline: true, href }));
    // 空 label 携 url（对标来源 pop_link `!has_visible_label && markdown_destination` 律）：
    // 两档皆显目标；LabelOnly 有可见 label 时只出 label
    if (context.linkDisplay === 'label-only' && hasVisibleLabel) return label;
    return [...label, { text: ' (' }, { text: node.dest, underline: true, href }, { text: ')' }];
  }
  if (isLocalPathLike(node.dest)) {
    const target: InlineSpan = { text: formatLocalTarget(node.dest, context.cwd), code: true };
    return labelSpans.some((span) => span.text.trim() !== '')
      ? [...labelSpans, { text: ' (' }, target, { text: ')' }]
      : [target];
  }
  // 非 web、非本地（mailto 等）：label 不 underline + ` (dest)`（link 样式、无 href）
  return [...labelSpans, { text: ' (' }, { text: node.dest, underline: true }, { text: ')' }];
}

/** 同属性判（相邻文本段合并） */
function sameAttributes(a: InlineSpan, b: InlineSpan): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.code === b.code &&
    a.strike === b.strike &&
    a.href === b.href
  );
}

/** 样式栈 → span 位（真值才设位——对象形零扰动） */
function styled(text: string, style: StyleStack, code: boolean): InlineSpan {
  const span: { text: string; bold?: boolean; italic?: boolean; strike?: boolean; code?: boolean } = { text };
  if (style.bold === true) span.bold = true;
  if (style.italic === true) span.italic = true;
  if (style.strike === true) span.strike = true;
  if (code) span.code = true;
  return span;
}

/** 链接铸段承袭外层样式栈（链接自带位优先——underline/href/code 原样，粗/斜/删除线并集） */
function inheritStyle(span: InlineSpan, style: StyleStack): InlineSpan {
  const merged: { -readonly [K in keyof InlineSpan]: InlineSpan[K] } = { ...span };
  if (style.bold === true && merged.bold !== true) merged.bold = true;
  if (style.italic === true && merged.italic !== true) merged.italic = true;
  if (style.strike === true && merged.strike !== true) merged.strike = true;
  return merged;
}

/** 展平（相邻同属性段合并——`a *b* `c`` 的零样式位并段） */
function flatten(
  nodes: readonly Node[],
  style: StyleStack,
  context: LinkRenderContext,
  definitions: LinkDefinitions | undefined,
  unresolved: Set<string> | undefined,
  out: InlineSpan[],
): void {
  const push = (span: InlineSpan): void => {
    if (span.text === '') return;
    const last = out.at(-1);
    if (last !== undefined && sameAttributes(last, span))
      out[out.length - 1] = { ...last, text: last.text + span.text };
    else out.push(span);
  };
  for (const node of nodes) {
    switch (node.kind) {
      case 'text':
        push(styled(node.text, style, false));
        break;
      case 'code':
        push(styled(node.text, style, true));
        break;
      case 'delim':
        push(styled(node.ch.repeat(node.n), style, false)); // 未配对定界符字面
        break;
      case 'em':
        flatten(
          node.children,
          node.strike
            ? { ...style, strike: true }
            : node.strong
              ? { ...style, bold: true }
              : { ...style, italic: true },
          context,
          definitions,
          unresolved,
          out,
        );
        break;
      case 'autolink':
      case 'link': {
        // 链接铸段承袭外层样式栈（粗/斜/删除线体内的链接——样式随嵌套累积）；自动链接
        // label 按字面（F3——不经 parseInline 递归）
        const rendered =
          node.kind === 'autolink'
            ? renderLink(
                { kind: 'link', label: node.dest, dest: node.dest, image: false },
                context,
                definitions,
                unresolved,
                true,
              )
            : renderLink(node, context, definitions, unresolved);
        for (const span of rendered) push(inheritStyle(span, style));
        break;
      }
    }
  }
}

/* ---------------- 裸 URL 后注（出口单点） ---------------- */

/** 裸 URL 游程头扫描正则（annotateBareUrls 专用——exec 循环 lastIndex 驱动） */
const BARE_URL_HEAD = /https?:\/\//g;

/**
 * 开界符 → 平衡槽下标（`()`／`[]`／`{}`／`<>` + CJK 六对）。CJK 六对自 2026-12-03 首轮独立
 * 冷读乙路 F6 入槽——回到 07 篇 L274 ① 既有句「尾随标点剥离〔含中文尾随标点与未配闭合界符
 * 平衡判据〕」：CJK 闭界符同按平衡律剥（URL 体内有配对开界符时不剥），修前被并成无条件剥。
 */
const OPENER_SLOT: ReadonlyMap<string, number> = new Map([
  ['(', 0],
  ['[', 1],
  ['{', 2],
  ['<', 3],
  ['（', 4],
  ['【', 5],
  ['「', 6],
  ['『', 7],
  ['〈', 8],
  ['《', 9],
]);
/** 闭界符 → 平衡槽下标（与 OPENER_SLOT 成对——同下标即同一种界符） */
const CLOSER_SLOT: ReadonlyMap<string, number> = new Map([
  [')', 0],
  [']', 1],
  ['}', 2],
  ['>', 3],
  ['）', 4],
  ['】', 5],
  ['」', 6],
  ['』', 7],
  ['〉', 8],
  ['》', 9],
]);

/** 恒剥的 ASCII 尾随标点（对标来源 trailing_url_end：`, . ; ! ' "`——`:` 不剥） */
const ASCII_TRAILING = new Set([',', '.', ';', '!', "'", '"']);

/** 中文及全角尾随标点（berry 加法——Codex 以空白分词不识别中文黏连 URL；对标来源无此场景，登记有意分歧）；CJK 闭界符不在此集（走平衡判据） */
const CJK_TRAILING = new Set(['…', '，', '。', '；', '：', '！', '？', '、']);

/**
 * 裸 URL 尾随剥离（对标来源 terminal_hyperlinks.rs trailing_url_end :723-789）：
 * 自游程尾逐字符判——闭合界符（ASCII 四对 + CJK 六对）仅在其平衡槽为负（体内未配对）时剥；
 * `,`·`.`·`;`·`!`·`'`·`"` 恒剥；`?` 仅当前一字符是平衡槽为负的闭合界符时剥（随之该界符亦剥）；
 * ASCII `:` 不剥；中文尾随标点剥离保留（berry 加法）。
 */
function trailingUrlEnd(text: string, start: number, end: number): number {
  const balances: number[] = [];
  for (let slot = 0; slot < OPENER_SLOT.size; slot++) balances.push(0);
  for (let i = start; i < end; i++) {
    const slot = OPENER_SLOT.get(text[i]!);
    if (slot !== undefined) balances[slot]! += 1;
    else {
      const closerSlot = CLOSER_SLOT.get(text[i]!);
      if (closerSlot !== undefined) balances[closerSlot]! -= 1;
    }
  }
  let cursor = end;
  while (cursor > start) {
    const ch = text[cursor - 1]!;
    const slot = CLOSER_SLOT.get(ch);
    if (slot !== undefined) {
      if (balances[slot]! < 0) {
        balances[slot]! += 1;
        cursor--;
        continue;
      }
      break;
    }
    if (ASCII_TRAILING.has(ch) || CJK_TRAILING.has(ch)) {
      cursor--;
      continue;
    }
    if (ch === '?') {
      const before = cursor - 2 >= start ? text[cursor - 2]! : undefined;
      const beforeSlot = before === undefined ? undefined : CLOSER_SLOT.get(before);
      if (beforeSlot !== undefined && balances[beforeSlot]! < 0) {
        cursor--;
        continue;
      }
    }
    break;
  }
  return cursor;
}

/**
 * 裸 URL 后注（parseInline 出口单点——模块内私有）：段内 `https?://` 游程切出
 * 携 href + underline 的子段（R105 ②「裸 URL 子段 underline」；修前仅元数据零观感）。
 * - 游程 = 起自匹配位的非空白极大段；尾随标点按 trailingUrlEnd 剥；
 * - 已携 href 的 span 不复注（链接 label 即 URL 形保语义目标不覆写）；
 * - **code 段不注**（R105 ② 翻旧「行内 code 段照注」——对标来源 code() 不经
 *   style_bare_web_urls）；代码块本就不经行内解析；
 * - 其余样式位（bold/italic/strike）原样随 URL 子段携带；webHref 不过（空 host /
 *   超帽）整游程跳过照文本显。
 */
function annotateBareUrls(spans: readonly InlineSpan[]): InlineSpan[] {
  const out: InlineSpan[] = [];
  for (const span of spans) {
    if (span.href !== undefined || span.code === true || !/https?:\/\//.test(span.text)) {
      out.push(span); // 已链不复注 / code 段不注 / 无游程快路
      continue;
    }
    const text = span.text;
    let cursor = 0; // 已结算位（前一 URL 尾）
    BARE_URL_HEAD.lastIndex = 0;
    for (let m = BARE_URL_HEAD.exec(text); m !== null; m = BARE_URL_HEAD.exec(text)) {
      const start = m.index;
      let end = start;
      while (end < text.length && !WHITESPACE_RE.test(text[end]!)) end++; // 非空白极大游程
      const urlEnd = trailingUrlEnd(text, start, end);
      const candidate = text.slice(start, urlEnd);
      const href = webHref(candidate);
      if (href === undefined) {
        BARE_URL_HEAD.lastIndex = end; // 空体/超帽防御：整游程跳过
        continue;
      }
      if (start > cursor) out.push({ ...span, text: text.slice(cursor, start) });
      out.push({ ...span, text: candidate, href, underline: true });
      cursor = urlEnd;
      BARE_URL_HEAD.lastIndex = urlEnd; // 跳过已切出的 URL 体（体内不再匹配）
    }
    if (cursor === 0)
      out.push(span); // 全程无切出——原 span 原样（引用保同）
    else if (cursor < text.length) out.push({ ...span, text: text.slice(cursor) });
  }
  return out;
}

/**
 * 行内扫描（件头第 1 步——项化扫描产节点序列；未闭合标记落字面）。`linkTruncate` 为真时
 * 启用流式预览的**未闭合行内链接截停**（仅 parseInlinePreview 消费——见其头注）：`[文](址…`
 * 形（`](` 在场而 `(` 后至行尾无 `)`）截停于 `(` 前、保留 `[文]` 并丢弃其后全文（目的串
 * 暂隐直至 `)` 闭合）；图片 `![alt](址…` 同形保留 `![alt]`；行内代码 span 内不扫。
 */
function scanInlineNodes(
  text: string,
  definitions: LinkDefinitions | undefined,
  unresolved: Set<string> | undefined,
  linkTruncate: boolean,
): Node[] {
  const nodes: Node[] = [];
  let buffer = ''; // 已解码的普通文本累积（相邻原子合并）
  const flush = (): void => {
    if (buffer !== '') nodes.push({ kind: 'text', text: buffer });
    buffer = '';
  };
  /** 未闭合行内链接截停：自 `[` 位判 `](` 在场而目的串未闭合 → 落 `[label]` 字面并返回 true（调用位终止扫描） */
  const truncateUnclosedLink = (open: number): boolean => {
    const close = matchBracket(text, open);
    if (close < 0 || text[close + 1] !== '(' || matchParen(text, close + 1) >= 0) return false;
    flush();
    nodes.push({ kind: 'text', text: text.slice(open, close + 1) }); // 保留 [label]（壳——闭合后由正常解析去壳）
    return true;
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    // 反斜杠转义 ASCII 标点（R104 ①）：被转义字符作原子字符——不参与标记识别
    if (ch === '\\' && ASCII_PUNCT_RE.test(text[i + 1] ?? '')) {
      buffer += text[i + 1]!;
      i += 2;
      continue;
    }
    // HTML 实体（R104 ②）
    if (ch === '&') {
      const entity = decodeEntity(text, i);
      if (entity !== null) {
        buffer += entity.char;
        i += entity.length;
        continue;
      }
    }
    // 行内码：反引号跑等长配对（体内字面——不解码不转义）
    if (ch === '`') {
      const open = runLength(text, i, '`');
      const close = findBacktickRun(text, i + open, open);
      if (close >= 0) {
        flush();
        nodes.push({ kind: 'code', text: codeSpanBody(text.slice(i + open, close)) });
        i = close + open;
        continue;
      }
      buffer += '`'.repeat(open); // 未闭：字面
      i += open;
      continue;
    }
    // 定界符跑（R101）：`*`／`_`／`~~`（恰 2 连波浪线；其余波浪线游程字面）
    if (ch === '*' || ch === '_' || ch === '~') {
      const run = runLength(text, i, ch);
      if (ch === '~' && run !== 2) {
        buffer += text.slice(i, i + run);
        i += run;
        continue;
      }
      flush();
      nodes.push({ kind: 'delim', ch, n: run, run, ...delimiterFlanking(text, i, i + run, ch) });
      i += run;
      continue;
    }
    // 自动链接 `<scheme:…>`（R105——剥尖括号）
    if (ch === '<') {
      const autolink = AUTOLINK_RE.exec(text.slice(i));
      if (autolink !== null) {
        flush();
        nodes.push({ kind: 'autolink', dest: autolink[1]! });
        i += autolink[0].length;
        continue;
      }
    }
    // 图片 `![alt](url)`：只出 alt（R105）
    if (ch === '!' && text[i + 1] === '[') {
      const image = tryParseLink(text, i + 1, definitions, unresolved);
      if (image !== null) {
        flush();
        nodes.push({ kind: 'link', label: image.label, dest: image.destination, image: true });
        i = image.end;
        continue;
      }
      if (linkTruncate && truncateUnclosedLink(i + 1)) {
        if (nodes.length > 0) {
          const last = nodes[nodes.length - 1]!;
          if (last.kind === 'text') nodes[nodes.length - 1] = { kind: 'text', text: `!${last.text}` }; // 保留 ![alt]
        }
        break;
      }
    }
    // 链接 / 引用式三形（R104 ③／R105／R107）；不中则 `[` 落字面续扫
    if (ch === '[') {
      const link = tryParseLink(text, i, definitions, unresolved);
      if (link !== null) {
        flush();
        nodes.push({ kind: 'link', label: link.label, dest: link.destination, image: false });
        i = link.end;
        continue;
      }
      if (linkTruncate && truncateUnclosedLink(i)) break; // 截停——目的串及其后全文暂隐
    }
    buffer += ch;
    i++;
  }
  flush();
  return nodes;
}

/**
 * 行内解析入口：文本 → 样式段序列（件头四步）。参数：引用式链接定义表与未命中账
 * （R107）、链接呈现上下文（R105——档位 + cwd；缺省 LabelOnly 零 cwd，生产三路经
 * doc 构造注入进程级槽值）。
 */
export function parseInline(
  text: string,
  definitions?: LinkDefinitions,
  unresolved?: Set<string>,
  context: LinkRenderContext = LABEL_ONLY_CONTEXT,
): InlineSpan[] {
  const nodes = scanInlineNodes(text, definitions, unresolved, false);
  resolveEmphasis(nodes);
  const out: InlineSpan[] = [];
  flatten(nodes, {}, context, definitions, unresolved, out);
  return annotateBareUrls(out); // 出口单点后注
}

/**
 * 节点起笔是否正文（其后首个字符非空白——文本节点取首字符；码 / 链接 / 自动链接 / 强调节点
 * 体即正文；定界符跑不计）。
 */
function startsWithBody(node: Node): boolean {
  switch (node.kind) {
    case 'text':
      return node.text.length > 0 && !WHITESPACE_RE.test(node.text[0]!);
    case 'code':
    case 'autolink':
    case 'link':
      return true;
    case 'em':
      return node.children.some(startsWithBody);
    default:
      return false;
  }
}

/**
 * 孤立强调开定界符剥隐（流式节拍律批①——07 篇 L220 ⑥；自决项 B.5）：对配对后**整段未配对**
 * 的 `*` 定界符跑（原始游程 2 或 3——仅 `**` 与未闭合 `***`，不碰单 `*` 与四枚及以上）、
 * 且为左翼开定界符（canOpen = leftFlanking——与配对同一判据：`a**b` 两翼皆字母的未闭合
 * 中间态剥成 `ab`，闭合后宽度只增不缩；行尾 `**` 后无正文非左翼不剥）、且其后已有非空正文
 * 字符时剥隐（防止 `*` → `**` → `***` 剥空返 0 行形成 1→0→1 回缩——起手帧字面呈现，首枚
 * 正文字符到达才转剥隐）。行内代码 span 与反斜杠转义已在扫描位排除。就地删节点。
 */
function stripLoneOpenDelimiters(nodes: Node[]): void {
  for (let k = 0; k < nodes.length; k++) {
    const node = nodes[k]!;
    if (node.kind !== 'delim' || node.ch !== '*') continue;
    if (node.run < 2 || node.run > 3 || node.n !== node.run || !node.canOpen) continue;
    if (k + 1 >= nodes.length || !startsWithBody(nodes[k + 1]!)) continue;
    nodes.splice(k, 1);
    k--;
  }
}

/**
 * 流式预览行内解析（流式节拍律批①——07 篇 L220 ⑥「行内未闭合预览防折行回缩」）：在
 * parseInline 同一扫描 / 配对 / 展平管线上叠加两步——①未闭合行内链接截停（扫描位：`[文](址…`
 * 截停于 `(` 前保留 `[文]`，图片 `![alt](址…` 同形；真对齐 Codex streaming/prose_preview.rs
 * 的 LinkPreview 只持 `[label](` 目的串）；②孤立强调开定界符剥隐（配对后——见
 * stripLoneOpenDelimiters）。**仅作用于构造单行 paragraph 时的 parseInline 输入**——不得
 * 前置到静默门控或 previewGapRows（LIST_RE / startsNewBlock）判定之前（防 `**~~~` 等先行
 * 剥隐成 `~~~` 后误触围栏抑制或扭曲空距判定）。引用式三形与自动链接不在截停范围。
 */
export function parseInlinePreview(
  text: string,
  definitions?: LinkDefinitions,
  unresolved?: Set<string>,
  context: LinkRenderContext = LABEL_ONLY_CONTEXT,
): InlineSpan[] {
  const nodes = scanInlineNodes(text, definitions, unresolved, true);
  resolveEmphasis(nodes);
  stripLoneOpenDelimiters(nodes);
  const out: InlineSpan[] = [];
  flatten(nodes, {}, context, definitions, unresolved, out);
  return annotateBareUrls(out);
}
