/**
 * 流式 Markdown 行级稳定回持扫描与尾行门控（2026-12-02 07 §4.1 L211 R33）。
 *
 * 将流式快照按末换行切为「已提交源（committedSource，恒空或以 LF 结尾）」与
 * 「待定尾行（pendingLine，不含 LF）」两区：
 * - 只有已提交源进稳定渲染与回持扫描；
 * - 回持集收敛四形（对标来源 codex tui/src/streaming/controller.rs active_tail_source_start）：
 *   1. 表格（Confirmed / PendingHeader——对标 table_holdback.rs）；
 *   2. 可变围栏（快照缺省偏好 mermaid:true, tables:true 下仅 info 首 token 精确为
 *      `'mermaid'`；```md / ```markdown 围栏内表格由表格回持覆盖——对标
 *      markdown_render/streaming.rs:137-144）；
 *   3. 显示数学（本仓 CommonMark 子集无显示数学解析/渲染器，固定为空集）；
 *   4. 裸列表标记行（末已提交行剥前后空白与引用前缀后恰为 `-`/`+`/`*`/`N.`/`N)`）；
 *   外加两处本仓防重写守卫：空引用占位行（`>` 无内容行可被后续引用子块改写）与
 *   刚开栏无代码体行的零行围栏（防提前冻结未落体的块间空行；列表项内「标记与围栏同行」
 *   开栏行 `- ``` ` / `- [ ] ``` ` / 同行嵌套 `- - ``` ` 已纳入围栏追踪，其零行帧由
 *   同一零行围栏守卫覆盖，无需独立守卫）。
 *   **解析侧与回持侧同一围栏判定的单源位（2026-12-03 N-1 / N-7）**：顶层与引用内开栏 =
 *   `blocks.ts` `FENCE_RE`、列表项内「标记与围栏同行」开栏（含同行嵌套与任务项）=
 *   `blocks.ts` `matchListItemFence`（`opensListItemFence` 同源）、闭栏 = `blocks.ts`
 *   `closesFence`、项体缩进测算与剥除 = `blocks.ts` `leadingIndentColumns` /
 *   `stripLeadingIndentColumns`、md 解包语言键 = `blocks.ts` `MD_FENCE_LANGS`；其余跨侧
 *   判据（`hasUnescapedPipe`、`isTableSeparator`、`startsNewBlock`、`matchLinkDefinitionLine`、
 *   任意缩进 `>` 引用判定——2026-12-03 R100 落码注②）亦全量与 `blocks.ts` 同源同律。
 * - 尾行门控与预览抑制：仅在表外、非表头后、围栏外且待定尾行非疑似结构行时，
 *   待定尾行单独走有界散文预览（MAX_PREVIEW_CHARS = 8192），绝不推进稳定边界，
 *   绝不与前序已提交段落合并重折。
 */
import {
  blockGap,
  closesFence,
  FENCE_RE,
  hasUnescapedPipe,
  isTableSeparator,
  leadingIndentColumns,
  matchLinkDefinitionLine,
  matchListItemFence,
  MD_FENCE_LANGS,
  startsNewBlock,
  stripLeadingIndentColumns,
  type MarkdownBlock,
} from './blocks.js';

/** 未换行散文预览字符帽（对标来源 codex prose_preview.rs MAX_PREVIEW_BYTES = 8192） */
export const MAX_PREVIEW_CHARS = 8192;

/** 围栏上下文分类（对标来源 codex table_detect.rs FenceKind，增区分可变围栏 mermaid） */
export type FenceContext = 'outside' | 'markdown' | 'mermaid' | 'other';

/** 活跃未闭围栏元信息（供 StreamingMarkdown 判断开栏追加式快路与回持） */
export interface ActiveFenceInfo {
  /** 围栏标记串（如 '```' / '~~~~'——closesFence 单源复用） */
  readonly marker: string;
  /** 开栏行在 committedLines 中的 0 基行号 */
  readonly openLine: number;
  /** 语言首 token（未声明为 undefined） */
  readonly language: string | undefined;
  /** 围栏分类（仅 other 走顶层追加式快路；mermaid 属可变围栏回持；markdown 须保解包） */
  readonly kind: Exclude<FenceContext, 'outside'>;
  /** 开栏行是否在引用块内 */
  readonly isBlockquoted: boolean;
  /**
   * 列表项内「标记与围栏同行」围栏的缩进基（标记宽列数——undefined 表示非项内同行围栏）：
   * 体行按 min(缩进, listItemIndent) 剥除前导空白后判闭栏 / 表格扫描（2026-12-03 N-1）。
   */
  readonly listItemIndent?: number;
}

/** 已提交源（恒空或以 LF 结尾）的回持扫描与预览门控结果 */
export interface HoldbackScanResult {
  /**
   * 最终回持起点（0 基源行号；null = 无回持，全量已提交源入稳定面）：
   * 取四形回持起点（表格、可变围栏、显示数学〔空集〕、裸列表标记行）与两处防重写守卫的最小值。
   */
  readonly holdbackLine: number | null;
  /** 表格回持诊断态（none / pending-header / confirmed） */
  readonly tableState: 'none' | 'pending-header' | 'confirmed';
  /** 是否处于表格数据行区（allowsProsePreview 判据之一） */
  readonly inTable: boolean;
  /** 末已提交行是否为表头候选（allowsProsePreview 判据之一） */
  readonly prevIsHeader: boolean;
  /** 末已提交行之后的围栏上下文（仅 outside 允许散文预览） */
  readonly fenceContext: FenceContext;
  /** 当前活跃未闭围栏元信息（null = 在围栏外） */
  readonly activeFence: ActiveFenceInfo | null;
  /** 上下文是否允许未换行散文预览（!inTable && !prevIsHeader && fenceContext === 'outside'） */
  readonly allowsProsePreview: boolean;
  /** 末已提交源行是否为空行（用于独立预览与前序段落的块间空行判据） */
  readonly endsWithBlankLine: boolean;
  /** 已提交源行数（空源为 0） */
  readonly lineCount: number;
}

/** 空已提交源的默认扫描结果（零分配复用） */
const EMPTY_SCAN: HoldbackScanResult = {
  holdbackLine: null,
  tableState: 'none',
  inTable: false,
  prevIsHeader: false,
  fenceContext: 'outside',
  activeFence: null,
  allowsProsePreview: true,
  endsWithBlankLine: false,
  lineCount: 0,
};

/**
 * 换行门控切分（单源）：CRLF/CR 统一 LF，按最后一个 `\n` 切为已提交源与待定尾行。
 * committed 非空时恒以 `\n` 结尾；pending 恒不含 `\n`。
 */
export function splitCommittedAndPending(text: string): { readonly committed: string; readonly pending: string } {
  if (text === '') return { committed: '', pending: '' };
  const normalized = text.replace(/\r\n?/g, '\n');
  const lastNl = normalized.lastIndexOf('\n');
  if (lastNl < 0) return { committed: '', pending: normalized };
  return {
    committed: normalized.slice(0, lastNl + 1),
    pending: normalized.slice(lastNl + 1),
  };
}

/**
 * 剥去行首引用前缀（可多层 `>`——与 blocks.ts 引用剥离及 codex strip_blockquote_prefix 同律）。
 * 前导缩进不限（2026-12-03 R100 落码注②——回持扫描侧与解析侧同一判据：任意缩进的 `>` 行
 * 都归引用块；修前 `^[ \t]{0,3}>` 的 ≤3 空格限制使缩进引用的空引用守卫与围栏回持失效）。
 */
function stripBlockquotePrefix(line: string): string {
  let rest = line;
  while (true) {
    const m = /^[ \t]*>[ \t]?/.exec(rest);
    if (m === null) return rest;
    rest = rest.slice(m[0].length);
  }
}

/**
 * 裸列表标记行判据（R33 回持形④——对标来源 codex streaming/controller.rs:429-437）：
 * 剥前后空白与行首 `>` / 空白后，恰为 `-` / `+` / `*` 或 `N.` / `N)`（N 为非空 ASCII 数字）。
 */
export function isBareListMarkerLine(line: string): boolean {
  const marker = line.trim().replace(/^[>\s]+/, '');
  if (marker === '-' || marker === '+' || marker === '*') return true;
  return /^\d+[.)]$/.test(marker);
}

/**
 * 未换行尾行疑似结构行抑制判据（R33 尾行门控——对标来源 codex prose_preview.rs:48-53 + 规范 L211）：
 * 命中任一疑似结构形态即抑制预览，待换行到达后纳入已提交源统一解析。
 */
export function shouldSuppressPendingPreview(pendingLine: string): boolean {
  if (pendingLine.trim() === '') return true;
  // 含竖线：半截表头 / 半截定界 / 半截数据行绝不预览
  if (pendingLine.includes('|')) return true;
  // 空白或引用起首：缩进续行 / 嵌套代码块 / 引用半截行不猜测上下文，等待换行
  if (/^[ \t>]/.test(pendingLine)) return true;
  // 围栏标记起手（` / `` / ```... / ~ / ~~ / ~~~...）
  if (/^(?:`{1,2}$|`{3,}|~{1,2}$|~{3,})/.test(pendingLine)) return true;
  // 裸列表标记行（- / + / * / N. / N)，含带尾随空格如 '- ' / '1. '）
  if (isBareListMarkerLine(pendingLine)) return true;
  // setext 下划线 / 水平线纯符号起手（= / - / * / _ 重复串），防后续翻块闪烁
  if (/^(?:=+|-+|\*+|_+)[ \t]*$/.test(pendingLine)) return true;
  // 引用式链接定义行（R107——R33「定义行换行终结才纳入」同律）：半截定义行不
  // 预览（换行到达即剔除为定义、零正文行——预览会闪一帧字面再消失）；含目的串
  // 未到的 `[label]:` 前缀形（防「[1]:」→「[1]: h」两帧字面闪现；排除 `[^` 脚注
  // 与全空白 label，与 matchLinkDefinitionLine 守卫同源）
  if (
    matchLinkDefinitionLine(pendingLine) !== null ||
    /^ {0,3}\[[ \t]*(?!\^)[^\]\n\s][^\]\n]*\]:[ \t]*$/.test(pendingLine)
  ) {
    return true;
  }
  return false;
}

/**
 * 表头候选行判据（与 blocks.ts 表格分支及 codex table_detect.rs:is_table_header_line 同律）：
 * 含未转义竖线（blocks.ts hasUnescapedPipe 单源——N-6，防仅含 `\|` 行过回持）、非定界行、
 * 剥去外缘竖线后至少有一个非空单元格。
 */
function isTableHeaderCandidate(trimmedLine: string): boolean {
  if (!hasUnescapedPipe(trimmedLine) || isTableSeparator(trimmedLine)) return false;
  let body = trimmedLine;
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1);
  return body.split('|').some((cell) => cell.trim() !== '');
}

/** 取若干可选行号的最小值（全 null 返 null） */
function minLine(...values: (number | null)[]): number | null {
  let best: number | null = null;
  for (const v of values) {
    if (v !== null && (best === null || v < best)) best = v;
  }
  return best;
}

/**
 * 扫描已提交源（恒空或以 `\n` 结尾），产四形回持起点与尾行预览门控状态。
 * 纯函数、线性单遍 O(行数)，不修改输入。
 */
export function scanCommittedHoldback(committedSource: string): HoldbackScanResult {
  if (committedSource === '') return EMPTY_SCAN;
  const rawBody = committedSource.endsWith('\n') ? committedSource.slice(0, -1) : committedSource;
  const lines = rawBody.split('\n');
  const lineCount = lines.length;

  let activeFence: ActiveFenceInfo | null = null;
  let inTable = false;
  let confirmedTableLine: number | null = null;
  /** 已确认表格是否位于引用块内（非引用行到达即引用块终结——释放旧引用表格回持） */
  let confirmedTableQuoted = false;
  /** 已确认表格是否来自列表项内「标记与围栏同行」md 围栏（记录累积标记宽，null = 否） */
  let confirmedTableListItemIndent: number | null = null;
  /** 列表项内已闭 md 围栏表格后是否已见过空行（下一非空行到达即释放，防空行帧早冻 code → table 翻转） */
  let confirmedTableListSawBlank = false;
  let pendingHeaderLine: number | null = null;
  /** 闭栏但仍是尾块的可变围栏（mermaid）起始行号——新顶层块开工即释放 */
  let closedMutableFenceLine: number | null = null;
  /** 当前连续顶层引用块起点行号（非引用行归 null——空引用守卫用） */
  let quoteStartLine: number | null = null;
  /** 当前连续顶层引用块是否全为空引用行（仅 `>` 与空白） */
  let quoteAllEmpty = false;

  const clearConfirmedTable = (): void => {
    confirmedTableLine = null;
    confirmedTableQuoted = false;
    confirmedTableListItemIndent = null;
    confirmedTableListSawBlank = false;
  };

  let prevLine: {
    readonly lineIndex: number;
    readonly fenceContext: FenceContext;
    readonly isHeader: boolean;
  } | null = null;

  for (let i = 0; i < lineCount; i++) {
    const rawLine = lines[i]!;
    const fenceContext: FenceContext = activeFence?.kind ?? 'outside';
    // 引用判据与 blocks.ts 同律（R100 落码注②——先 trimStart 再判 `>`：任意缩进的 `>` 行归引用块；
    // 修前 trimEnd().startsWith('>') 的列首判与解析侧不同律）
    const isQuote = rawLine.trimStart().startsWith('>');

    // 顶层引用块起止追踪（仅在围栏外更新）
    if (activeFence === null) {
      if (isQuote) {
        if (quoteStartLine === null) {
          quoteStartLine = i;
          quoteAllEmpty = true;
        }
      } else {
        quoteStartLine = null;
        quoteAllEmpty = false;
      }
    }

    const quoteStripped = isQuote ? stripBlockquotePrefix(rawLine) : rawLine;
    // 列表项内围栏体行按 min(缩进, listItemIndent) 剥除项缩进基后再判闭栏与表格扫描（N-1）
    const stripped =
      activeFence?.listItemIndent !== undefined
        ? stripLeadingIndentColumns(quoteStripped, activeFence.listItemIndent)
        : quoteStripped;
    const trimmed = stripped.trim();

    // 1. 围栏内闭栏检查
    if (activeFence !== null) {
      const canClose = !activeFence.isBlockquoted || isQuote;
      if (canClose && closesFence(stripped, activeFence.marker)) {
        const closed = activeFence;
        activeFence = null;
        // 离开围栏后恢复表外预览状态（对标 codex table_holdback.rs:182-184），并清未确认
        // 表头待定态（如 ```md\nfoo | bar\n```\n 含竖线行但无定界行——闭栏后不得滞留
        // pending-header 卡死 holdbackLine；已确认表格 confirmedTableLine 不受影响）
        inTable = false;
        pendingHeaderLine = null;
        // 可变围栏（mermaid）闭栏后只要仍是尾块即继续回持，待新顶层块开工释放
        if (closed.kind === 'mermaid') {
          closedMutableFenceLine = closed.openLine;
        }
        // 注：```md 围栏含表格对闭栏后（无论顶层已解包为尾 table，或引用/列表项内待后续行解包）
        // confirmedTableLine 已锚在 closed.openLine，保持回持直至表格/引用/列表项终结
        prevLine = null;
        continue;
      }
      // 非 markdown 围栏内（other / mermaid）：代码体不参与表格扫描
      if (activeFence.kind !== 'markdown') {
        prevLine = null;
        continue;
      }
    }

    // 2. 围栏外开栏检查（与 blocks.ts FENCE_RE / matchListItemFence 单源同律——N-1 / N-5）
    if (activeFence === null) {
      const fenceMatch = FENCE_RE.exec(trimmed);
      const listFence = fenceMatch === null ? matchListItemFence(quoteStripped) : null;
      if (fenceMatch !== null || listFence !== null) {
        // 新块开工：释放此前顶层表格 / 闭栏 mermaid 回持
        if (!isQuote) {
          clearConfirmedTable();
          closedMutableFenceLine = null;
        } else {
          quoteAllEmpty = false;
        }
        pendingHeaderLine = null;
        inTable = false;
        const marker = fenceMatch !== null ? fenceMatch[1]! : listFence!.marker;
        const infoToken = fenceMatch !== null ? (fenceMatch[2] ?? '') : listFence!.infoToken;
        const language = infoToken !== '' ? infoToken : undefined;
        // 可变围栏置位条件（快照缺省偏好 mermaid:true, tables:true 下精确匹配 'mermaid'）
        const kind: Exclude<FenceContext, 'outside'> = MD_FENCE_LANGS.has(infoToken.toLowerCase())
          ? 'markdown'
          : infoToken === 'mermaid'
            ? 'mermaid'
            : 'other';
        activeFence =
          listFence !== null
            ? { marker, openLine: i, language, kind, isBlockquoted: isQuote, listItemIndent: listFence.markerWidth }
            : { marker, openLine: i, language, kind, isBlockquoted: isQuote };
        prevLine = null;
        continue;
      }
    }

    // 3. 空行处理（剥引用前缀后为空）
    if (trimmed === '') {
      inTable = false;
      pendingHeaderLine = null;
      prevLine = null;
      // 顶层真实空行（围栏外、非引用行）彻底终结顶层表格（闭栏 mermaid 不因空行释放，待新块）；
      // 例外：列表项内已闭 md 围栏表格后遇空行时不立即释放——若后续来缩进 ≥ 标记宽的续行，
      // 空行归入项体使条件④翻转（code → table），须待下一非空行到达再释放（N-1(b)）
      if (activeFence === null && !isQuote) {
        if (confirmedTableListItemIndent !== null) {
          confirmedTableListSawBlank = true;
        } else {
          clearConfirmedTable();
        }
      }
      continue;
    }

    // 非空引用行：当前引用块非空
    if (activeFence === null && isQuote) {
      quoteAllEmpty = false;
    }

    // 围栏外离开引用块：引用内已确认表格随引用块终结释放
    if (activeFence === null && !isQuote && confirmedTableQuoted) {
      clearConfirmedTable();
      inTable = false;
    }

    // 围栏外、列表项内已闭 md 围栏表格：遇空行后首条非空行（无论缩进归项解包或低缩进出项，
    // 表体均已终结）或直接遇低缩进非空行（缩进 < 标记宽，离开列表项——条件④不再翻转）→ 释放回持
    if (activeFence === null && !isQuote && confirmedTableListItemIndent !== null) {
      if (confirmedTableListSawBlank || leadingIndentColumns(rawLine) < confirmedTableListItemIndent) {
        clearConfirmedTable();
        inTable = false;
      }
    }

    // 非空顶层行：已闭栏 mermaid 不再是尾块 → 释放回持
    if (activeFence === null && !isQuote && closedMutableFenceLine !== null) {
      closedMutableFenceLine = null;
    }

    // 4. 围栏外 / markdown 围栏内的表格状态机
    const isSep = isTableSeparator(trimmed);
    const isHeader = !isSep && isTableHeaderCandidate(trimmed);

    // 表内 / 闭栏 md 解包表格后的顶层非竖线行（2026-12-03 R103 ① 复核——spillover）：
    // GFM 表体吃到空行或块级结构起手才终结——普通散文行是宽容解析的伪行（出表为
    // 表后文本），其后的管道行仍入表 → 表格**维持回持**（防伪行到达即升格、后续
    // 管道行入表时改写已冻行）；块级结构起手（围栏 / 标题 / 水平线 / 列表 / 新表）
    // 才释放回持。判据与 blocks.ts 表体终结同源（startsNewBlock）
    if (
      activeFence === null &&
      !isQuote &&
      confirmedTableLine !== null &&
      !hasUnescapedPipe(trimmed) &&
      startsNewBlock(rawLine, lines, i)
    ) {
      inTable = false;
      clearConfirmedTable();
    }

    // 表头 + 定界配对 → 确认表格回持
    if (prevLine !== null && prevLine.fenceContext === fenceContext && prevLine.isHeader && isSep) {
      if (confirmedTableLine === null) {
        // markdown 围栏内表格从围栏开行回持（防闭栏解包改写前导行）；顶层/引用/列表内从表头行回持
        confirmedTableLine =
          activeFence !== null && activeFence.kind === 'markdown' ? activeFence.openLine : prevLine.lineIndex;
        confirmedTableQuoted = isQuote;
        confirmedTableListItemIndent =
          activeFence !== null && activeFence.kind === 'markdown' && activeFence.listItemIndent !== undefined
            ? activeFence.listItemIndent
            : null;
        confirmedTableListSawBlank = false;
      }
      pendingHeaderLine = null;
      inTable = true;
    } else if (
      confirmedTableLine !== null &&
      !inTable &&
      activeFence === null &&
      !isQuote &&
      hasUnescapedPipe(trimmed)
    ) {
      // 闭栏 ```md 解包表格后紧跟含未转义竖线数据行 → 表格继续吸收该行
      inTable = true;
    }

    // 未确认表格时维护表头待定态
    if (confirmedTableLine === null) {
      if (isHeader) {
        pendingHeaderLine = activeFence !== null && activeFence.kind === 'markdown' ? activeFence.openLine : i;
      } else {
        pendingHeaderLine = null;
      }
    }

    prevLine = { lineIndex: i, fenceContext, isHeader };
  }

  // 汇总四形回持起点（取最小）
  // 形① 表格（Confirmed / PendingHeader）
  const tableHoldback = confirmedTableLine ?? pendingHeaderLine;
  // 形② 可变围栏（mermaid——开栏或闭栏尾块期）
  const mutableFenceHoldback = activeFence?.kind === 'mermaid' ? activeFence.openLine : closedMutableFenceLine;
  // 形③ 显示数学（本仓无显示数学解析/渲染器——空集）
  const displayMathHoldback: number | null = null;
  // 形④ 裸列表标记行（仅围栏外且末已提交行命中）
  const lastLine = lines[lineCount - 1]!;
  const bareListMarkerHoldback = activeFence === null && isBareListMarkerLine(lastLine) ? lineCount - 1 : null;

  // 防重写守卫①：空引用占位行（`>\n` 无空行终结，后续 `> 正文` 会覆写单行 `> ` 占位）
  const emptyQuoteGuard = activeFence === null && quoteStartLine !== null && quoteAllEmpty ? quoteStartLine : null;
  // 防重写守卫②：刚开栏无代码体行的零行围栏（等首行代码到达再连同块间空行一并稳定；
  // 列表项内「标记与围栏同行」开栏行已纳入 activeFence 追踪，零行帧由此守卫一并覆盖）
  const emptyOpenFenceGuard =
    activeFence !== null && activeFence.openLine === lineCount - 1 ? activeFence.openLine : null;

  const holdbackLine = minLine(
    tableHoldback,
    mutableFenceHoldback,
    displayMathHoldback,
    bareListMarkerHoldback,
    emptyQuoteGuard,
    emptyOpenFenceGuard,
  );

  const tableState: HoldbackScanResult['tableState'] =
    confirmedTableLine !== null ? 'confirmed' : pendingHeaderLine !== null ? 'pending-header' : 'none';
  const fenceContext: FenceContext = activeFence?.kind ?? 'outside';
  const prevIsHeader = prevLine?.isHeader ?? false;

  return {
    holdbackLine,
    tableState,
    inTable,
    prevIsHeader,
    fenceContext,
    activeFence,
    allowsProsePreview: !inTable && !prevIsHeader && fenceContext === 'outside',
    endsWithBlankLine: lastLine.trim() === '',
    lineCount,
  };
}

/**
 * 剥除顶层开栏代码块因 committedSource 末 `\n` split('\n') 产生的 1 个幽灵空串：
 * `parseMarkdown('```ts\nline1\n')` 产 `code.lines = ['line1', '']`，而闭栏后
 * `parseMarkdown('```ts\nline1\n```\n')` 产 `code.lines = ['line1']`。
 * 仅剥除末尾这 1 个空串（真正的代码空行 `'```ts\nline1\n\n'` 仍有 1 个 `''` 保留），
 * 使开栏逐行冻结的行集与闭栏后 100% 字节恒等。
 */
export function trimCommittedOpenCodeGhostLine(blocks: MarkdownBlock[], committedSource: string): MarkdownBlock[] {
  if (!committedSource.endsWith('\n') || blocks.length === 0) return blocks;
  const last = blocks[blocks.length - 1]!;
  if (last.type !== 'code' || last.open !== true) return blocks;
  if (last.lines.length === 0 || last.lines[last.lines.length - 1] !== '') return blocks;
  const trimmed: MarkdownBlock = { ...last, lines: last.lines.slice(0, -1) };
  return [...blocks.slice(0, -1), trimmed];
}

/**
 * 有界预览截尾（对标来源 codex prose_preview.rs:82,117-119）：
 * 超出 MAX_PREVIEW_CHARS 时保留末尾窗口（避开 UTF-16 代理对中段）并标 cropped = true，
 * 消费方在首行前置 `'…'` 行。
 */
export function boundPendingPreview(pendingLine: string): { readonly text: string; readonly cropped: boolean } {
  if (pendingLine.length <= MAX_PREVIEW_CHARS) return { text: pendingLine, cropped: false };
  let start = pendingLine.length - MAX_PREVIEW_CHARS;
  // 避开 UTF-16 低代理码元（0xdc00..0xdfff），防截裂表情/增补平面字素
  const code = pendingLine.charCodeAt(start);
  if (code >= 0xdc00 && code <= 0xdfff && start + 1 < pendingLine.length) start++;
  return { text: pendingLine.slice(start), cropped: true };
}

/**
 * 独立预览与前序已提交块之间的块间空距（预览不与稳定面互相重排——空距按终态
 * blockGap 定值，换行到达后行序零跳动）：
 * 前块为段落、预览首块为段落且已提交源非空行收尾 → 续源行零空距；其余循 blockGap。
 */
export function previewGapRows(
  prevBlock: MarkdownBlock | undefined,
  prevRows: number,
  previewFirstBlock: MarkdownBlock,
  endsWithBlank: boolean,
): 0 | 1 {
  if (prevBlock === undefined || prevRows <= 0) return 0;
  if (!endsWithBlank && prevBlock.type === 'paragraph' && previewFirstBlock.type === 'paragraph') return 0;
  return blockGap(prevBlock, previewFirstBlock, prevRows);
}
