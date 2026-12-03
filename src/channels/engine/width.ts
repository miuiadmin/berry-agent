/**
 * 文本度量件（07 篇 §4.1 自研引擎节件 2——批 10b 引擎核心）。
 *
 * 字素边界与列宽两件必须同时在场（立法缘由：berry 注释点名 OpenCode 反课
 * 「只用字素切分不管列宽 → CJK 断行错位至今未修」）——
 * - 字素边界：运行时内建 Intl.Segmenter（零新依赖，模块级单例）；
 * - 列宽：EAW 分类**数据面**外包 get-east-asian-width（§2.1 精确锁 1.7.0），
 *   `ambiguous = 1` 的中西混排语境取舍**决策面自持**在本件（见 eawWidth 注释）。
 *
 * 2026-09-20 TUI 修复组 1 批增三面单源（禁则 / 控制字消毒 / 零宽记账）：
 * - CJK 折行禁则（kinsoku）字集与谓词单源落本件——wrapText / markdown
 *   layoutParts / editor foldLine 三引擎同律消费（禁则字集不在各引擎重复定义）；
 * - sanitizeDisplayText 控制字符单源消毒——CR 剥除、ESC 序列剥除、其余 C0/DEL
 *   剥除（与 cell.ts 网格面零控制字节律对齐，inline 呈现面不再裸写控制字节产
 *   未记账物理行）；tab 的处置见下条 R121 注；
 * - graphemeWidth 增零宽字素分支——孤立 ZWSP/SHY/ZWJ/WJ/BOM 按 0 列记账。
 *
 * 2026-12-03 TUI 对标 Codex 批 3a R121（07 篇 L206 r-104 参数注翻档 + L219 writeLine
 * 消毒律勘注——正文 tab **8 列停靠**，对标来源 codex tui/src/transcript_view/
 * text_tabs.rs:1-5「each tab advances to the next eight-column stop in its actual
 * display row, including the synthetic gutter」）：上注「tab 语义展开 2 空格 / 全域
 * 缺省 2」自此不再适用——
 * - tab 无固有列宽：graphemeWidth('\t') 记 0（对标 display_width("\t") 控制字素同
 *   值）；列推进**行感知**——tabStopAdvance(column) = 下一个 8 列停靠位；
 * - 含 tab 文本的测宽 / 截断一律经 stringWidth / truncateToWidth（行 aware——自
 *   起列累进、LF 重置；可选 startColumn 承接 gutter 已占列）或折行引擎（wrap-
 *   words / foldLine 按 `\t` 分段推进），禁对含 tab 文本逐素 graphemeWidth 求和；
 * - sanitizeDisplayText 缺省**保留** `\t`（inline 主屏透传交终端自身停靠）；
 *   tabWidth 参数（diff 档 4）在场才展开定宽空格（codex TAB_REPLACEMENT 只对
 *   diff 路成立）；CellGrid writeText 落格面按光标列行 aware 展开（副屏 / 回看器
 *   投影）；发射面 styledLineToAnsi / ansiLineWidth / capAnsiLine 同律。
 *
 * 2026-12-02 TUI 对标 Codex 批 R32（07 篇 §4.1 L206 整字三原语条翻档）：整字三原语
 * 之三「整字换行」wrapText 迁入同模块 wrap-words 件（词优先折行原语——FirstFit 词界
 * 折 + 超宽词字素切 + URL 感知三分支；本件保持度量 / 截断 / 消毒 / 禁则谓词单源，
 * 与 wrap-words 件单向依赖——禁则字集仍只在本件定义）；公开面经 index 聚合不变。
 */
import { eastAsianWidthType } from 'get-east-asian-width';

/** 字素切分器（模块级单例——Segmenter 构造贵、无状态可复用） */
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** 制表位列距（R121——终端惯例 8 列停靠；codex text_tabs.rs 同值） */
export const TAB_STOP = 8;

/**
 * tab 列推进（R121 行感知停靠单源）：自显示列 column 起一个 tab 推进到下一个
 * 8 列停靠位——column ≡ 0 (mod 8) 推 8、≡ 7 推 1（〔1, 8〕闭域）。消费位：折行
 * 引擎按段处理 `\t`（wrap-words / foldLine）、CellGrid writeText 落格展开、
 * stringWidth / truncateToWidth 行 aware 测宽、回看器 hit-test 列反查。不越行宽
 * 的钳制归各消费位（codex `(8 - column % 8).min(width - column)` 同律）。
 */
export function tabStopAdvance(column: number): number {
  return TAB_STOP - (((column % TAB_STOP) + TAB_STOP) % TAB_STOP);
}

/** 变体选择子 16（emoji 呈现形——字素含之即宽 2） */
const VS16 = 0xfe0f;
/** Regional Indicator 起止（旗帜 = 恰一对 RI 合成一字素） */
const RI_FIRST = 0x1f1e6;
const RI_LAST = 0x1f1ff;

/**
 * 行首禁则字集（kinsoku——不可起行的字素）。
 * 实收面（头注与集成员逐字对齐——2026-09-21 TUI 第四役批二勘正宣称）：
 * 点类七（、。，！？：；）+ 省略号 … + 全角闭合括引九
 * （）】」』〉》圆/方/双书名/尖/书名 + ］｝〕方/花/龟甲——括族三形齐）；
 * 破折号「—」与省略号「⋯」二义（可居中成段）不收录、龟甲闭合以外的小
 * 集合括号（〗〙〛 等）暂不收录——收录面保守起步，扩集走本单源一处改。
 */
const LINE_START_PROHIBITED = new Set([
  '）',
  '】',
  '」',
  '』',
  '〉',
  '》',
  '］', // 全角方括号闭合（2026-09-21 批二增——中文技术正文常用族）
  '｝', // 全角花括号闭合
  '〕', // 龟甲括号闭合
  '、',
  '。',
  '，',
  '！',
  '？',
  '：',
  '；',
  '…',
]);

/**
 * 行尾禁则字集（kinsoku——不可收行的字素）：全角开括引号。
 * 实收面九：（【「『〈《圆/方/双书名/尖/书名 + ［｛〔方/花/龟甲——括族
 * 三形齐（2026-09-21 批二增后三员）。
 * 开括号悬挂行尾则其配对内容起于次行、视觉断裂——折点须将其推下开行。
 */
const LINE_END_PROHIBITED = new Set(['（', '【', '「', '『', '〈', '《', '［', '｛', '〔']);

/** 行首禁则谓词（kinsoku 单源——折点回送判据，三引擎同律消费） */
export function isLineStartProhibited(grapheme: string): boolean {
  return LINE_START_PROHIBITED.has(grapheme);
}

/** 行尾禁则谓词（kinsoku 单源——折点推下判据，三引擎同律消费） */
export function isLineEndProhibited(grapheme: string): boolean {
  return LINE_END_PROHIBITED.has(grapheme);
}

/**
 * EAW 单码点分类宽（决策面自持位）。
 *
 * ambiguous（A 类：〇 ⊡ ⛭ …）在 CJK 语境常按 2 列渲染、西文语境按 1 列——
 * 本仓取舍 **= 1**（中西混排对话正文按窄计），依据 = berry 实证同款取舍；
 * 部分按 2 渲染的 CJK 终端上对齐误差可容忍，可配置性挂真实需求再裁
 * （07 §4.1 终端支持矩阵降级三款注记在案）。
 * 注：外包库的 eastAsianWidth() 缺省 ambiguousAsWide = true——与本取舍相反，
 * 故只取其分类函数、宽度判定自持，不走其合成宽函数。
 */
function eawWidth(codePoint: number): 0 | 1 | 2 {
  const type = eastAsianWidthType(codePoint);
  return type === 'wide' || type === 'fullwidth' ? 2 : 1;
}

/**
 * 孤立零宽字素码点集（单码点格式控制类，按 0 列记账）：
 * ZWSP U+200B / ZWNJ U+200C / 孤立 ZWJ U+200D / SHY U+00AD / WJ U+2060 / BOM U+FEFF。
 * 多码点字素（ZWJ 家族 emoji 等）不落此集——家族宽仍走规则②③①。
 */
const ZERO_WIDTH_CODE_POINTS = new Set([0x200b, 0x200c, 0x200d, 0x00ad, 0x2060, 0xfeff]);

/**
 * 字素级宽度规则（07 引擎节件 2）：
 * ① 字素内任一码点 EAW wide/fullwidth → 2；
 * ② 含 VS16 → 2（emoji 呈现形——窄基字符 + VS16 也占双列）；
 * ③ 恰一对 Regional Indicator → 2（旗帜——单码点 EAW 覆盖不到，孤立 RI 按 1）；
 * ④ 孤立零宽字素（单码点格式控制）→ 0（2026-09-20 增——算术面与 cell.ts
 *    网格面零宽防御位对齐，ZWSP 伪装可见字符占列的失真收口）；
 * ⑤ tab（U+0009）→ 0（2026-12-03 R121 翻档——2026-09-21 批「记 2」与 2026-10-10
 *    r-104 参数注「全域缺省 2」不再适用：tab 无固有列宽，列推进行感知经
 *    tabStopAdvance——含 tab 文本的测宽走 stringWidth / truncateToWidth 行 aware
 *    面，折行走 wrap-words / foldLine 按段处理，落格走 CellGrid writeText 行
 *    aware 展开；对标来源 codex display_width("\t") 控制字素同值 0。编辑器粘贴路
 *    tab 原样入模型（R57 粘贴专用消毒剥 CSI 与除 LF/TAB 外控制字、TAB 原样保留
 *    不展开）——模型侧全部宽度算术〔折行/光标列/垂直移动〕走行 aware 面消费）；
 * ⑥ 其余 → 1。
 */
export function graphemeWidth(grapheme: string): 0 | 1 | 2 {
  // 规则⑤：tab 记 0（行 aware 停靠——单素面不发明固定占位；折行 / 落格 /
  // 测宽各面按段经 tabStopAdvance 推进；控制字节本身仍由网格 setCell 拒收）
  if (grapheme === '\t') return 0;
  // 全域清扫 #12：单码点 ASCII 快路——编辑器逐字素测宽热路径在 ASCII 域
  // 跳过码点展开/RI 过滤/VS16 查询全链（该域规则①-⑥退化恒 1：零宽集全
  // 部 ≥U+0080、EAW wide 无 ASCII 位——等价性由 width/cell 既有测试面锁）
  if (grapheme.length === 1 && grapheme.charCodeAt(0) < 0x80) return 1;
  const codePoints = [...grapheme].map((ch) => ch.codePointAt(0)!);
  // 规则③：恰一对 RI（两面旗恰好两个 RI 码点合成）判 2；单 RI / 三连 RI 落规则④
  const riCount = codePoints.filter((cp) => cp >= RI_FIRST && cp <= RI_LAST).length;
  if (codePoints.length === 2 && riCount === 2) return 2;
  // 规则②：VS16 在场即宽（emoji 呈现形语义优先于基字符分类）
  if (codePoints.includes(VS16)) return 2;
  // 规则①：任一码点 wide/fullwidth → 2
  for (const cp of codePoints) {
    if (eawWidth(cp) === 2) return 2;
  }
  // 规则④：孤立零宽字素 → 0（多码点字素已在前三规则收口，不误伤 ZWJ 家族）
  if (codePoints.length === 1 && ZERO_WIDTH_CODE_POINTS.has(codePoints[0]!)) return 0;
  // 规则⑥：其余 → 1（其余控制字符的占位语义不在此件发明——网格写入层拒收）
  return 1;
}

/** 切分字素序列（Intl.Segmenter——ZWJ 家族 / 旗帜 / 变体选择子整素不撕裂） */
export function splitGraphemes(text: string): string[] {
  if (text === '') return [];
  const out: string[] = [];
  for (const seg of segmenter.segment(text)) out.push(seg.segment);
  return out;
}

/**
 * 字素列推进（R121 行 aware 单源）：自显示列 column 起字素 g 推进到的显示列——
 * tab → 下一个 8 列停靠位、LF → 行首重置（startColumn）、其余 → graphemeWidth 累加。
 * stringWidth / truncateToWidth / ansiLineWidth / capAnsiLine / 回看器列反查共用。
 */
function advanceColumn(column: number, grapheme: string, startColumn: number): number {
  if (grapheme === '\n') return startColumn; // LF：行模型拆分归调用方——此处按行首重置计
  if (grapheme === '\t') return column + tabStopAdvance(column);
  return column + graphemeWidth(grapheme);
}

/**
 * 整字三原语之一·测宽：全串字素宽度和（R121 行 aware——tab 按停靠位推进、LF 重置
 * 起列；startColumn = 首行显示起列〔gutter 已占列〕，缺省 0）。返回**末行**显示宽
 * （单行入参即整行宽；多行入参的逐行宽归调用方按 LF 分段各测）。
 */
export function stringWidth(text: string, startColumn = 0): number {
  let column = startColumn;
  let width = 0;
  for (const g of splitGraphemes(text)) {
    column = advanceColumn(column, g, startColumn);
    width = column - startColumn;
  }
  return width;
}

/**
 * 整字三原语之二·按宽截断：截到不超过 cols 的最长字素前缀——
 * 宽字素跨界整字丢弃**不产半字**（末位恰剩一列放不下双宽字素时整字放弃）。
 * R121 行 aware：tab 按停靠位推进计宽（放不下整素丢弃——发射面 / 落格面钳制
 * 归各消费位）；startColumn 同 stringWidth。
 */
export function truncateToWidth(text: string, cols: number, startColumn = 0): string {
  if (cols <= 0) return '';
  let used = 0;
  let column = startColumn;
  let out = '';
  for (const g of splitGraphemes(text)) {
    const next = advanceColumn(column, g, startColumn);
    const w = next - column;
    if (used + w > cols) break; // 剩余列宽不足整字——整字丢弃（不产半字）
    used += w;
    column = next;
    out += g;
  }
  return out;
}

/**
 * 省略形截断单源（TUI 优化役 2026-09-23 收口）：不超宽原样透传；超宽整字
 * 截到 width-1 后缀省略号；**width ≤ 0 返空串**（0 宽守卫——消费位旧散形
 * 此态产 1 列 '…' 超帽写出，收口为零输出）。消费面 = 呈现收口全域（panel /
 * overlay / status / backend 行族经 engine 公开面同式消费——增减消费件
 * 不在此计数，本文案不随漂）。
 */
export function ellipsize(text: string, width: number): string {
  if (width <= 0) return '';
  return stringWidth(text) <= width ? text : `${truncateToWidth(text, width - 1)}…`;
}

/**
 * 控制字符消毒（单源——inline 呈现面源头消毒，2026-09-20 TUI 修复组 1）：
 * - tab：缺省**保留** `\t`（2026-12-03 R121 翻档——上注「语义展开 2 空格 / 全域
 *   缺省 2」不再适用：正文 tab 8 列停靠行 aware，inline 主屏透传交终端自身停靠、
 *   副屏 / 回看器折行环按段处理）；tabWidth 在场才展开定宽空格（diff 档 4——
 *   codex TAB_REPLACEMENT 只对 diff 路成立，〔07 §4.3 ⑥〕参数化维持）；
 * - LF 保留（段语义——调用方分段折行）、CR 剥除（CRLF 归一 LF）；
 * - ESC 序列整段剥除：CSI（ESC [ … final 0x40–0x7E）/ OSC（ESC ] … BEL 或
 *   ST）/ 传统式（ESC + 中间码 0x20–0x2F + final 0x30–0x7E）——呈现文本里
 *   的 ESC 序列是模型输出或网关报文夹带的转义残留，落屏即伪控制；
 * - 其余 C0（<0x20）与 DEL 剥除（与 cell.ts 网格面零控制字节律同律）。
 */
export function sanitizeDisplayText(text: string, tabWidth?: number): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    if (code === 0x1b) {
      // ESC 序列消费：整段剥除（截尾 malformed 序列一并吞——不外泄半个序列）
      i = consumeEscapeSequence(text, i);
      continue;
    }
    if (code === 0x09) {
      out += tabWidth === undefined ? '\t' : ' '.repeat(tabWidth); // 缺省保留（行 aware 停靠）；diff 档定宽展开
      i++;
      continue;
    }
    if (code === 0x0a) {
      out += '\n'; // LF 保留（段语义）
      i++;
      continue;
    }
    if (code < 0x20 || code === 0x7f) {
      i++; // 其余 C0 / DEL 剥除（含 CR——CRLF 归一 LF）
      continue;
    }
    out += text[i]!;
    i++;
  }
  return out;
}

/**
 * ESC 转义序列消费（返回序列末后位——整段剥除用）。
 * 三形：CSI（'[' + 参数/中间码 + final 0x40–0x7E）、OSC（']' + 至 BEL/ST）、
 * 传统式（中间码 0x20–0x2F* + final 0x30–0x7E）。截尾 malformed 形吞到串尾。
 * 2026-10-16 挖掘 49 轮件 B 升格导出：SGR 游程解析（ansi-rows parseAnsiRuns）
 * 需要「非 SGR 序列剥除」与 sanitizeDisplayText 同语义单源——本地镜像收敛
 * （ansi-rows consumeAnsiSequence 镜像撤除改 import）。
 */
export function consumeEscapeSequence(text: string, start: number): number {
  let i = start + 1;
  if (i >= text.length) return i;
  const kind = text[i]!;
  if (kind === '[') {
    // CSI：参数码 0x30–0x3F 与中间码 0x20–0x2F 直到 final 0x40–0x7E
    i++;
    while (i < text.length) {
      const c = text.charCodeAt(i);
      if (c >= 0x40 && c <= 0x7e) return i + 1; // final——序列闭合
      if (c >= 0x20 && c <= 0x3f) {
        i++;
        continue;
      }
      return i; // 非 CSI 语法字节——截断 malformed，吞到此为止
    }
    return i;
  }
  if (kind === ']') {
    // OSC：吞到 BEL（0x07）或 ST（ESC \）
    i++;
    while (i < text.length) {
      const c = text.charCodeAt(i);
      if (c === 0x07) return i + 1;
      if (c === 0x1b && text[i + 1] === '\\') return i + 2; // ST
      i++;
    }
    return i;
  }
  // 传统式：中间码 0x20–0x2F* + final 0x30–0x7E（如 ESC ( B 字符集选择）
  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (c >= 0x20 && c <= 0x2f) {
      i++;
      continue;
    }
    if (c >= 0x30 && c <= 0x7e) return i + 1; // final
    return i; // 非法形——截断
  }
  return i;
}
