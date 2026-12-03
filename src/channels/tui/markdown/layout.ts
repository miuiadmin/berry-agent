/**
 * Markdown 折行布局件（批 10h 自 markdown.ts 拆出——布局算术单源）。
 *
 * 2026-12-02 TUI 对标 Codex 批 R32（07 §4.1 L206 整字三原语条翻档）：折行算法
 * = engine wrap-words 件词优先原语（FirstFit 词界折 + 超宽词 break_words 字素切
 * + URL 感知三分支 + 禁则回送）——本件是其带样式薄壳：段序列展平为字素 + 样式
 * + href 三列、按下标行集重装。与 wrapText / 编辑器 foldLine 三引擎同律（对拍锁
 * layout.test / visual-lines.test）。既有律承前：宽字不产半字、整字独行、CJK 禁则
 * 回送携样式下移、折点空守卫、段文本先消毒（CR 与 ESC 序列剥除；tab 自 2026-12-03
 * R121 起缺省保留——`\t` 字素原样入行集、停靠位经 wrapGraphemes 行 aware 推进
 * 〔startColumn 承接 gutter〕，落格 / 发射位同律）、段内 LF = 硬换行开新视觉行
 * （2026-12-03 R100 ①——多行拆分原归调用方的行模型在此补硬换行形）。续行悬挂
 * 缩进 = 行首空白前缀宽（缺省开；代码块行关——R31 超宽代码行不加悬挂缩进）。
 */
// 禁则谓词与消毒经 engine 聚合面（index）消费——TUI 第四役残腿收纳
// （批内注释例注撤除：聚合面已收录，子目录直达形不复存在）
import {
  DIM_STYLE as CANONICAL_DIM_STYLE,
  hangingIndentOf,
  sanitizeDisplayText,
  splitGraphemes,
  stringWidth,
  wrapGraphemes,
} from '../../engine/index.js';
import type { CellStyle } from '../../engine/index.js';
import type { ResolvedTheme } from '../theme/index.js';
import type { InlineSpan } from './inline.js';

/** 单字素 + 样式（折行布局的原子单位——样式跨折行保持） */
export interface StyledGrapheme {
  readonly grapheme: string;
  readonly style: Readonly<CellStyle> | undefined;
  /**
   * 链接目标随字素携带（挖掘 36 轮〔5〕OSC-8）：同 span 字素同 href、折行
   * 跨段精确保持（berry 自有布局管线——无需 codex remap_wrapped_line 文本
   * 重配形）；宽算术零涉（不入折行计量）。
   */
  readonly href?: string;
}

/** 直携样式的文本段（layoutParts 入参——代码高亮 token 流同形消费） */
export interface StylePart {
  readonly text: string;
  readonly style: Readonly<CellStyle> | undefined;
  /** 链接目标（span→part→字素贯通链——缺席 = 非链段） */
  readonly href?: string;
}

/** 引用块基础样式（dim——存在感弱于正文；注⑩：值位 = engine DIM_STYLE 单源 alias） */
export const DIM_STYLE: Readonly<CellStyle> = CANONICAL_DIM_STYLE;

/** span 样式解析（与块基础样式合并——行内位覆盖 base 的同名位；主题键单源） */
export function spanStyle(
  span: InlineSpan,
  base: Readonly<CellStyle> | undefined,
  theme: Readonly<ResolvedTheme>,
): Readonly<CellStyle> | undefined {
  // 可变工作副本（CellStyle readonly——spread 保型不可写，本地可变形中转）
  const style: { -readonly [K in keyof CellStyle]: CellStyle[K] } = base !== undefined ? { ...base } : {};
  if (span.code === true) style.fg = theme.codeInline;
  else if (span.underline === true) style.fg = theme.link; // underline 位唯一产地 = 行内链接（R105 起裸 URL 子段同置位）
  if (span.bold === true) style.bold = true;
  if (span.italic === true) style.italic = true;
  if (span.underline === true) style.underline = true;
  if (span.strike === true) style.strikethrough = true; // R101：删除线 → SGR 9（ansi-rows 发射位既有）
  return Object.keys(style).length > 0 ? Object.freeze(style) : undefined;
}

/** 折行选项（R32——engine WordWrapOptions 的本件投影） */
export interface LayoutOptions {
  /**
   * 续行悬挂缩进 = 行首空白前缀宽（缺省 true——insert_history.rs
   * leading_whitespace_prefix 同律）。代码块行关（R31：超宽代码行不加悬挂缩进）。
   */
  readonly hangingIndent?: boolean;
  /**
   * 整行仅 URL 处理档：'split'（缺省——切到行宽内）/ 'unwrap'（单行不预折交终端
   * 软折——只可用于原生 scrollback 直写面且账物理行的消费位；副屏 CellBuffer
   * 写出位不可用——越区格丢弃即内容丢失）。
   */
  readonly urlOnly?: 'split' | 'unwrap';
  /**
   * 首行显示起列（R121——gutter 已占列：bullet 槽 `• ` 2 列 / 标题 `# ` 前缀 / 列表
   * 标记 / 引用 `> ` 等；tab 停靠位以真实显示列为本——blockRows 逐块透传）。
   */
  readonly startColumn?: number;
}

/**
 * 样式段序列按显示宽词优先折行（engine wrap-words 原语——FirstFit 词界折 +
 * 超宽词字素切 + URL 感知 + 禁则回送；折点后行首空格跳过、折点行尾空格修掉；
 * 段文本先消毒——控制字剥除 / tab 保留）。样式与 href 随字素下标携带跨折行
 * 保持；续行补无样式悬挂缩进空格（首行前导空白本是内容）。
 *
 * 硬换行（2026-12-03 R100 ①——07 篇 L211 3c 规范先行）：段文本内的 LF 是
 * 硬换行标记（setext 多行标题的源行界等单逻辑块多行形）——**遇 LF 开新视觉
 * 行**（修前残余 LF 跳过）：各硬换行段独立折行、段首行顶格无悬挂，空段出
 * 一空行；行尾空白随折点行尾修掉律同剥（硬换行标记不入呈现面）。
 */
export function layoutParts(parts: readonly StylePart[], width: number, options?: LayoutOptions): StyledGrapheme[][] {
  // 展平：段文本源头消毒（单源 sanitizeDisplayText）→ 字素 + 样式 + href 三列；
  // LF（硬换行）为段界——按 LF 切成若干硬换行段，逐段词优先折行后顺序拼接
  const segments: {
    graphemes: string[];
    styles: (Readonly<CellStyle> | undefined)[];
    hrefs: (string | undefined)[];
  }[] = [{ graphemes: [], styles: [], hrefs: [] }];
  for (const part of parts) {
    for (const g of splitGraphemes(sanitizeDisplayText(part.text))) {
      if (g === '\n') {
        segments.push({ graphemes: [], styles: [], hrefs: [] }); // 硬换行开新段（新视觉行）
        continue;
      }
      const current = segments[segments.length - 1]!;
      current.graphemes.push(g);
      current.styles.push(part.style);
      current.hrefs.push(part.href);
    }
  }
  const startColumn = options?.startColumn ?? 0;
  const first = segments[0]!;
  const indent = options?.hangingIndent === false ? 0 : hangingIndentOf(first.graphemes, width, startColumn);
  const indentCells: StyledGrapheme[] = [];
  for (let k = 0; k < indent; k++) indentCells.push({ grapheme: ' ', style: undefined });
  const out: StyledGrapheme[][] = [];
  segments.forEach((segment, s) => {
    const rows = wrapGraphemes(segment.graphemes, {
      width,
      subsequentIndent: indent,
      urlOnly: options?.urlOnly,
      startColumn,
    });
    // 空段 = 硬换行相邻或行尾硬换行——出一空行（首段空 = 空文本零行，维持旧律）
    if (rows.length === 0) {
      if (s > 0) out.push([]);
      return;
    }
    rows.forEach((row, r) => {
      const cells: StyledGrapheme[] = r === 0 ? [] : indentCells.map((c) => ({ ...c }));
      for (const k of row)
        cells.push({ grapheme: segment.graphemes[k]!, style: segment.styles[k], href: segment.hrefs[k] });
      out.push(cells);
    });
  });
  return out;
}

/**
 * 行内 span 序列折行（spanStyle 解析后归 layoutParts）。
 *
 * 2026-12-02 TUI 对标 Codex 批 R08 连带件（07 篇 L207 注「行内 code 去反引号
 * 定界」）：code 段**裸文本呈现**——对标来源 codex markdown_render.rs code()
 * `Span::from(code).style(styles.code)` 同构（无定界无背景）；原界面美化役
 * 批 §⑥ 的「前后各并一窄位 dim 反引号」形退役，列宽测量（spansWidth）同步
 * 不计定界两列。色弱可辨性改由 codeInline 键色承载（16 档覆写位在册）。
 */
export function layoutSpans(
  spans: readonly InlineSpan[],
  width: number,
  theme: Readonly<ResolvedTheme>,
  base?: Readonly<CellStyle>,
  options?: LayoutOptions,
): StyledGrapheme[][] {
  const parts: StylePart[] = [];
  for (const span of spans) {
    // code 段 href 随正文 part（链罩正文——去定界后无旁支 part）
    parts.push({ text: span.text, style: spanStyle(span, base, theme), href: span.href });
  }
  return layoutParts(parts, width, options);
}

/** 纯文本行折行（恒定样式整体替换——与 wrapText 同律对拍的参照形） */
export function layoutPlain(
  text: string,
  width: number,
  style?: Readonly<CellStyle>,
  options?: LayoutOptions,
): StyledGrapheme[][] {
  return layoutParts([{ text, style }], width, options);
}

/** 前缀串 → 字素列（列表标记/引用竖线/表格框线等固定前缀） */
export function prefixCells(prefix: string, style?: Readonly<CellStyle>): StyledGrapheme[] {
  return splitGraphemes(prefix).map((grapheme) => ({ grapheme, style }));
}

/**
 * 行显示宽（折行算术复用——R121 行 aware：tab 按停靠位推进计宽，stringWidth 单源；
 * 表格列对齐 / 记录卡 padding 算术消费）
 */
export function rowWidth(row: readonly StyledGrapheme[]): number {
  let text = '';
  for (const cell of row) text += cell.grapheme;
  return stringWidth(text);
}

/** span 序列自然宽（表格列宽测量——不折行前提下的整格宽；R08 去定界后 code 段宽 = 原文宽——与 layoutSpans 渲染同律；R121 行 aware） */
export function spansWidth(spans: readonly InlineSpan[]): number {
  let text = '';
  for (const span of spans) text += span.text;
  return stringWidth(text);
}
