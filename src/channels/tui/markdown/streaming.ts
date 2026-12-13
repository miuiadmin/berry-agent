/**
 * 流式 markdown 直推件（07 §4.1 呈现面件 1 R1 三段化——批 10h；
 * 2026-12-02 L211 R33 翻档：块级稳定 → 行级稳定 + 四形回持集 + 尾行门控）。
 *
 * 两区模型（对标来源 codex tui/src/streaming/controller.rs）：
 * - **已提交源（committedSource）**：仅换行终结的源行入主解析、稳定面计量与
 *   冻结升格；开栏非可变代码围栏走追加式快路（对标 OpenCodeFence），已换行
 *   代码行流式期即逐行升格，闭栏帧承接 codeFoldCarry 零重排已冻前缀；
 * - **待定尾行（pendingLine）**：未换行尾行绝不进稳定面也不进主解析——表格内 /
 *   表头待定 / 围栏内 / 疑似结构行（纯空白、空白/引用/围栏起手、R107 定义行与
 *   `[label]:` 前缀、紧跟开放段落的 setext 下划线候选）完全抑制预览，换行到达才
 *   纳入；其余（含表外竖线、裸列表符、非 setext 水平分隔线与强调前缀——2026-12-13
 *   流式节拍律批翻档）在预览期统一直接构造单行 paragraph 块渲染（不调 parseMarkdown
 *   做块级分类；行内预处理 = 行尾硬换行标记剥除 + 未闭合链接截停 + 孤立强调剥隐），
 *   走独立有界预览（截尾帽 MAX_PREVIEW_CHARS = 8192），不与前序已提交段落合并重折，
 *   不推进稳定边界。
 *
 * **行级稳定与四形回持集**（R33）：
 * 无回持时全部已提交源行入稳定面（段落按 R32 逐源行独立折行、引用块同律，开栏
 * 代码块逐行升格）；回持集收敛四形取最小源行起点：
 * 1. 表格（Confirmed / PendingHeader——含 ```md 围栏内表格）；
 * 2. 可变围栏（快照缺省偏好 mermaid:true, tables:true 下仅 info 首 token 精确为
 *    `'mermaid'`，开栏及闭栏尾块期回持，后随新顶层块开工后升格）；
 * 3. 显示数学（本仓无显示数学解析与渲染器，为空集）；
 * 4. 裸列表标记行（末已提交行剥空白与引用前缀后恰为 `-`/`+`/`*`/`N.`/`N)`）。
 *
 * **已知行级稳定边界**（07 篇 L211 2026-12-03 落码注——与 Codex 同取舍）：
 * 段落首行收到换行即判稳；后行才到达的 setext 下划线（`文\n---`）或跨软换行闭合的
 * 行内标记（`**a\nb**`）不回改已冻行、与定稿存在单行差异（多行段落已按逐源行独立
 * `parseInline`，避免跨行强调撕裂与吃字；普通段落末行不入回持集，以维护行级稳定
 * 与单调性）。全量冲刷与定稿换装由 `LiveTranscript` 收 `message_end` 时以终态
 * `MarkdownDoc` 承接。
 */
import { graphemeWidth, tabStopAdvance, type CellBuffer, type Region, type Renderable } from '../../engine/index.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import {
  blockEquals,
  blockGap,
  closesFence,
  parseMarkdown,
  parseMarkdownWithReport,
  stripHardBreakMarker,
  type LinkReferenceLedger,
  type MarkdownBlock,
} from './blocks.js';
import { parseInlinePreview, type LinkDefinitions } from './inline.js';
import {
  blockRows,
  getCodeLineLayoutCounter,
  readCodeFoldCarry,
  renderCodeSourceLine,
  syncCodeFoldCarry,
} from './block-rows.js';
import { resolveSpec, type CarryState, type LanguageSpec } from './highlight/index.js';
import {
  boundPendingPreview,
  previewGapRows,
  scanCommittedHoldback,
  shouldSuppressPendingPreview,
  splitCommittedAndPending,
  trimCommittedOpenCodeGhostLine,
  type HoldbackScanResult,
} from './holdback.js';
import { prefixCells, type StyledGrapheme } from './layout.js';
import { processLinkContext, type LinkRenderContext } from './link-display.js';
import { MarkdownDoc } from './markdown.js';

/** 顶层开栏代码围栏追加式快路状态（对标来源 codex streaming/code_fence.rs OpenCodeFence） */
interface OpenFenceFastPath {
  readonly marker: string;
  readonly openLine: number;
  readonly language: string | undefined;
  readonly spec: LanguageSpec | null;
  /** 开栏代码之前的前缀块序列（已定型——换宽才重算 prefixRows） */
  readonly prefixBlocks: readonly MarkdownBlock[];
  /** 开栏代码已换行体行（追加式增长——不含围栏开行与末尾幽灵空串） */
  readonly codeLines: string[];
  /** 当前缓存宽键（-1 = 未按宽初始化） */
  width: number;
  /** 前缀块装配行集 */
  prefixRows: StyledGrapheme[][];
  /** 前缀块与开栏代码之间的空行数（0 或 1） */
  gapBeforeCode: 0 | 1;
  /** 每代码源行视觉行组（与 block-rows.ts codeFoldCarry 同构——闭栏帧无缝接管） */
  rowsByLine: StyledGrapheme[][][];
  /** 每代码源行词法承载态 */
  carries: (CarryState | null)[];
  /** 扁平化的开栏代码视觉行（增量 push） */
  flatCodeRows: StyledGrapheme[][];
  /** 已完成布局的源行数（[laidSourceCount, codeLines.length) 按需增量布局） */
  laidSourceCount: number;
}

/** 独立散文预览按宽缓存（pendingLine 变化才重建） */
interface PreviewCache {
  readonly width: number;
  readonly gap: 0 | 1;
  readonly rows: StyledGrapheme[][];
}

/** 稳定前缀行数按 (source, width) 缓存（表格等长回持期间 O(1) 命中——对标 codex stable_prefix_len_cache） */
interface StablePrefixCache {
  readonly source: string;
  readonly width: number;
  readonly lines: number;
}

/** 流式 markdown 状态件（两区模型：已提交源 + 独立有界散文预览） */
export class StreamingMarkdown implements Renderable {
  private readonly theme: ResolvedTheme;
  /** 已提交源行集的显示起列（R121——tab 停靠位之本：assistant 正文 bullet 槽 2 列 / thinking 0；构造定格） */
  private readonly _startColumn: number;
  /**
   * 链接呈现上下文（R105 ①②——2026-12-03 07 篇 L274 3c 规范先行）：档位 + 会话 cwd，
   * **构造期一次定格**（显式注入 ?? 进程级槽）——本实例全帧主解析 / 稳定前缀计量 /
   * 待定尾行预览三处同值（span 文本随档变 → 行集几何变，流式判稳须恒在同一常量下；
   * 禁中途翻）。定稿换装（MarkdownDoc.of）读同槽 → 流式 / 定稿同档。
   */
  private readonly _linkContext: LinkRenderContext;
  /** 最近换入全文（null = 未起步；幂等短路判据） */
  private lastText: string | null = null;
  /** 已提交源（恒空或以 `\n` 结尾——唯一进入主解析与稳定面计量的源） */
  private committedSource = '';
  /** 待定尾行（不含 `\n`——仅作有界独立散文预览，绝不入稳定面） */
  private pendingLine = '';
  /** 对 committedSource 的四形回持与预览门控扫描结果 */
  private scan: HoldbackScanResult = scanCommittedHoldback('');
  /** 基于 committedSource 构建的块级底座 doc（快路激活期间由 openFence 承接增量） */
  private committedDoc: MarkdownDoc;
  /** 顶层非可变开栏代码围栏的追加式快路（null = 未激活） */
  private openFence: OpenFenceFastPath | null = null;
  /** 独立散文预览按宽缓存（null = 失效或无预览） */
  private previewCache: PreviewCache | null = null;
  /** 稳定前缀行数缓存（回持期命中避免重复解析前缀） */
  private stablePrefixCache: StablePrefixCache | null = null;
  /** 本实例累计实际执行词法+折行布局的代码源行数（性能回归观测面——与他例隔离） */
  private codeLayouts = 0;

  /**
   * 渲染热路径 D2——逐块行数算术缓存：measure/stableLineCount 只消费行数，
   * 避免经 doc.prefixRows 全量装配行集再取 .length；改为逐块行数缓存 + 算术
   * 求和（块间空行律同构：前缀已有行才补——零行块不改判据）。承接判据 = 宽键
   * 相同 + 块序 blockEquals 前缀全等（append-only 前提下前缀块结构恒同——与
   * MarkdownDoc 块级缓存同律）；分歧行起经 blockRows 重算行数。
   */
  private countedWidth = -1;
  private countedBlocks: readonly MarkdownBlock[] = [];
  private countedCounts: number[] = [];
  private countedTotal = 0;

  /**
   * 引用式链接账（2026-12-03 R107——07 篇 L196 ⑨ R31 批注尾「流式定义晚于引用到达
   * 时 message_end 触发既有 authoritativeRepaint 权威重建」；对标来源 codex
   * tui/src/streaming/controller.rs:698-713 needs_scrollback_reflow 含
   * has_reference_link_definition）：
   * - committedDefinitions = 当前已提交源的定义表（稳定前缀计量与待定尾行预览的
   *   行内解析注入——引用在定义到达帧即解析为链，不待定稿）；
   * - unresolvedReferenceIds = 流式期任一帧曾**字面呈现**（当时定义表未命中）的
   *   引用 id 累计账（单调只增）——定稿时若其中任一 id 在终态定义表命中，即早期
   *   字面行已入 scrollback 为陈旧面 → LiveTranscript 据此请求权威重建。
   */
  private committedDefinitions: LinkDefinitions = new Map();
  private readonly unresolvedReferenceIds = new Set<string>();

  constructor(theme: ResolvedTheme = DEFAULT_THEME, startColumn = 0, linkContext?: LinkRenderContext) {
    this.theme = theme;
    this._startColumn = startColumn;
    this._linkContext = linkContext ?? processLinkContext(); // R105：构造期一次定格
    this.committedDoc = MarkdownDoc.fromBlocks([], null, theme, startColumn);
  }

  /** 流式期曾字面呈现的引用 id 累计账（R107——定稿权威重建判据的输入面） */
  get literalReferenceIds(): ReadonlySet<string> {
    return this.unresolvedReferenceIds;
  }

  /** 行集显示起列（R121——RowsSource 契约位：docRowToStyledLine 裁格 / 列位同基） */
  get startColumn(): number {
    return this._startColumn;
  }

  /** 链接呈现上下文观测面（R105——构造期定格值；计数腿即时构档同档消费） */
  get linkContext(): LinkRenderContext {
    return this._linkContext;
  }

  /** 全量换入（换行门控切分：仅 committedSource 变化才重算主文档，pendingLine 变化只刷预览） */
  update(text: string): void {
    if (text === this.lastText) return;
    this.lastText = text;
    const { committed, pending } = splitCommittedAndPending(text);
    const committedChanged = committed !== this.committedSource;
    const pendingChanged = pending !== this.pendingLine;

    if (committedChanged) {
      this.previewCache = null;
      // 注：stablePrefixCache 以 (prefixSource, width) 为键，回持期间 prefixSource 恒定，
      // 不可在此无条件清空——保留跨帧 O(1) 命中，避免历史代码块重复重排
      if (!this.tryAppendOpenFence(committed)) {
        this.rebuildCommitted(committed);
      }
    } else if (pendingChanged) {
      // 仅待定尾行变化：主文档、块计数缓存、回持扫描全部零重算，仅失效预览缓存
      this.previewCache = null;
    }

    this.pendingLine = pending;
  }

  /** 最近全文（观测面——纯文本降档路径的渲染源） */
  get text(): string | null {
    return this.lastText;
  }

  /** 本实例累计实际执行词法+折行布局的代码源行数（性能回归观测面） */
  get codeLineLayoutCount(): number {
    return this.codeLayouts;
  }

  /** 量高（Renderable——已提交源行数 + 独立预览空距与预览行数） */
  measure(width: number): number {
    const committedLines = this.committedLineCount(width);
    const preview = this.ensurePreview(width);
    if (preview === null) return committedLines;
    return committedLines + preview.gap + preview.rows.length;
  }

  /** 落位渲染（Renderable——按 rowsFor 逐行写格，与 MarkdownDoc.render 同律） */
  render(buffer: CellBuffer, region: Region): void {
    const rows = this.rowsFor(region.width);
    const max = Math.min(rows.length, region.height);
    for (let r = 0; r < max; r++) {
      let col = region.col;
      let run = '';
      let runStyle: StyledGrapheme['style'] = undefined;
      let runStart = region.col;
      const flush = (): void => {
        if (run !== '') buffer.writeText(region.row + r, runStart, run, runStyle);
      };
      for (const cell of rows[r]!) {
        if (cell.style !== runStyle) {
          flush();
          run = cell.grapheme;
          runStyle = cell.style;
          runStart = col;
        } else {
          run += cell.grapheme;
        }
        // R121 tab 行 aware 推进（writeText 展开账同律——runStart 锚真实列）
        col += cell.grapheme === '\t' ? tabStopAdvance(col) : graphemeWidth(cell.grapheme);
      }
      flush();
    }
  }

  /**
   * 全量可见行集（已提交源行集 + 独立有界散文预览行集——尾窗渲染与全量渲染单源）。
   * 已提交源走快路或块级缓存承接，待定尾行独立渲染不与已提交段落互相重排。
   */
  rowsFor(width: number): StyledGrapheme[][] {
    const baseRows = this.committedRows(width);
    const preview = this.ensurePreview(width);
    if (preview === null) return baseRows;
    const out = baseRows.slice();
    if (preview.gap === 1) out.push([]);
    out.push(...preview.rows);
    return out;
  }

  /**
   * 稳定行数（冻结提交面——main-screen 超视口编舞的冻结额度计量，R33 行级稳定 + 四形回持集）：
   * - 无回持（holdbackLine === null）→ 全部已提交源渲染行入稳定面；
   * - 命中回持（holdbackLine !== null）→ 仅回持起点之前的已提交源前缀行入稳定面；
   * 待定尾行（pendingLine）永远不计入稳定面。
   */
  stableLineCount(width: number): number {
    if (this.committedSource === '') return 0;
    const committedLines = this.committedLineCount(width);
    const holdbackLine = this.scan.holdbackLine;
    if (holdbackLine === null) return committedLines;
    if (holdbackLine <= 0) return 0;

    // 回持前缀源（0..holdbackLine-1 已换行源行——表格等长回持期间键恒定，缓存 O(1) 命中）
    const rawBody = this.committedSource.endsWith('\n') ? this.committedSource.slice(0, -1) : this.committedSource;
    const prefixSource = rawBody.split('\n').slice(0, holdbackLine).join('\n') + '\n';
    if (
      this.stablePrefixCache !== null &&
      this.stablePrefixCache.source === prefixSource &&
      this.stablePrefixCache.width === width
    ) {
      return Math.min(this.stablePrefixCache.lines, committedLines);
    }

    const prefixBlocks = trimCommittedOpenCodeGhostLine(
      parseMarkdown(prefixSource, { refs: this.readOnlyLedger(), linkContext: this._linkContext }),
      prefixSource,
    );
    // 禁止把尚未布局的 this.committedDoc 作为 prev 传入 MarkdownDoc.fromBlocks
    //（fromBlocks 会执行 prev.prevDoc = null，剪断 committedDoc 承接上代缓存的链导致 O(N²) 重排）。
    // 改为复用已算术就绪的 ensureBlockCounts 前缀行数，仅对前缀分歧块（如截半引用）独立计量。
    const docBlocks = this.committedDoc.blocks;
    const docCounts = this.ensureBlockCounts(width);
    const bodyWidth = Math.max(1, width);
    const before = getCodeLineLayoutCounter();
    let prefixTotal = 0;
    let prevCount = 0;
    let prefixAligned = true;
    for (let i = 0; i < prefixBlocks.length; i++) {
      const blk = prefixBlocks[i]!;
      if (prefixTotal > 0 && blockGap(prefixBlocks[i - 1]!, blk, prevCount) === 1) prefixTotal += 1;
      let rowCount: number;
      if (prefixAligned && i < docBlocks.length && blockEquals(blk, docBlocks[i]!)) {
        rowCount = docCounts[i]!;
      } else {
        prefixAligned = false;
        rowCount = blockRows(blk, bodyWidth, this.theme, 0, this._startColumn).length;
      }
      prefixTotal += rowCount;
      prevCount = rowCount;
    }
    this.codeLayouts += getCodeLineLayoutCounter() - before;
    const prefixLines = Math.min(prefixTotal, committedLines);
    this.stablePrefixCache = { source: prefixSource, width, lines: prefixLines };
    return prefixLines;
  }

  /* ---------------- 内部：开栏追加式快路与已提交源重建 ---------------- */

  /**
   * 只读账（R107）：以当前已提交源定义表构造、未命中账为一次性空集——稳定前缀
   * 计量与待定尾行预览的局部解析复用定义表但不污染累计账（累计账只在
   * rebuildCommitted 的全量取账解析并入）。
   */
  private readOnlyLedger(): LinkReferenceLedger {
    return { definitions: new Map(this.committedDefinitions), unresolved: new Set() };
  }

  /**
   * 尝试走顶层开栏代码围栏追加式快路（对标 Codex streaming/code_fence.rs OpenCodeFence）：
   * 前提 = 已有活跃快路 ∧ 新 committedSource 是旧源纯追加 ∧ 新增行均不闭栏。
   * 命中时零 parseMarkdown、零全量重扫描，只把新增代码源行推入 fast.codeLines，
   * 布局按需在 ensureFastLaid 中仅对新增行执行 O(新增行) 词法高亮 + 折行。
   */
  private tryAppendOpenFence(nextCommitted: string): boolean {
    const fast = this.openFence;
    if (fast === null || !nextCommitted.startsWith(this.committedSource)) return false;
    const added = nextCommitted.slice(this.committedSource.length);
    if (added === '' || !added.endsWith('\n')) return false;
    const addedLines = added.slice(0, -1).split('\n');
    // 任意新增行可能闭栏 → 退出快路，回落常规解析（闭栏帧将复用已同步的 codeFoldCarry）
    for (const line of addedLines) {
      if (closesFence(line, fast.marker)) return false;
    }
    fast.codeLines.push(...addedLines);
    this.committedSource = nextCommitted;
    const lastAdded = addedLines[addedLines.length - 1] ?? '';
    // 快路仅在顶层非可变、非 markdown 开栏中激活：追加至少一行代码后既非空开栏也无四形回持
    this.scan = {
      ...this.scan,
      holdbackLine: null,
      endsWithBlankLine: lastAdded.trim() === '',
      lineCount: this.scan.lineCount + addedLines.length,
    };
    return true;
  }

  /** 常规路径重建已提交源（非快路帧 / 闭栏帧 / 非追加回缩帧） */
  private rebuildCommitted(nextCommitted: string): void {
    // 若先前在快路中：先将其增量产出的 codeFoldCarry 与前缀 doc 承接给下一代，保闭栏帧零重排
    const prevDoc = this.materializeFastDocForCarry() ?? this.committedDoc;
    this.openFence = null;
    this.committedSource = nextCommitted;
    this.scan = scanCommittedHoldback(nextCommitted);

    // R107：取账形解析——定义表存入 committedDefinitions（定义行到达帧即注入行内
    // 解析，早期引用随之成链、块结构漂移经 blockEquals 不承接自然重排）；未命中
    // 引用 id 并入累计账（流式期字面呈现过的引用——定稿权威重建判据）
    const report =
      nextCommitted === '' ? null : parseMarkdownWithReport(nextCommitted, { linkContext: this._linkContext });
    const blocks = report === null ? [] : trimCommittedOpenCodeGhostLine(report.blocks, nextCommitted);
    this.committedDefinitions = report?.definitions ?? new Map();
    for (const id of report?.unresolvedReferenceIds ?? []) this.unresolvedReferenceIds.add(id);
    this.committedDoc = MarkdownDoc.fromBlocks(blocks, prevDoc, this.theme, this._startColumn);

    // 检查是否可激活顶层非可变开栏代码块追加式快路（双重确认：扫描态 + 顶层末块为 open code）
    const active = this.scan.activeFence;
    const last = blocks.length > 0 ? blocks[blocks.length - 1]! : null;
    if (
      active !== null &&
      !active.isBlockquoted &&
      active.kind === 'other' &&
      last !== null &&
      last.type === 'code' &&
      last.open === true
    ) {
      this.openFence = {
        marker: active.marker,
        openLine: active.openLine,
        language: last.language,
        spec: resolveSpec(last.language),
        prefixBlocks: blocks.slice(0, -1),
        codeLines: last.lines.slice(),
        width: -1,
        prefixRows: [],
        gapBeforeCode: 0,
        rowsByLine: [],
        carries: [],
        flatCodeRows: [],
        laidSourceCount: 0,
      };
    }
  }

  /**
   * 退出快路前将前缀块物化为可承接的 MarkdownDoc（供闭栏帧 fromBlocks 直承前缀块缓存），
   * 并确保 codeFoldCarry 与当前快路最后一次布局宽度对齐。
   */
  private materializeFastDocForCarry(): MarkdownDoc | null {
    const fast = this.openFence;
    if (fast === null) return null;
    if (fast.width > 0 && fast.laidSourceCount > 0) {
      syncCodeFoldCarry({
        bodyWidth: Math.max(1, fast.width),
        spec: fast.spec,
        theme: this.theme,
        startColumn: this._startColumn,
        lines: fast.codeLines.slice(0, fast.laidSourceCount),
        rowsByLine: fast.rowsByLine.slice(),
        carries: fast.carries.slice(),
      });
    }
    return this.committedDoc;
  }

  /** 确保开栏快路在目标宽度下完成新增源行的增量布局（每新源行严格只算 1 次） */
  private ensureFastLaid(fast: OpenFenceFastPath, width: number): void {
    const bodyWidth = Math.max(1, width);
    if (fast.width !== width) {
      fast.width = width;
      // 前缀块按宽布局一次并缓存（经 committedDoc 的 prefixRows 复用块级缓存）
      const beforePrefix = getCodeLineLayoutCounter();
      fast.prefixRows = this.committedDoc.prefixRows(width, fast.prefixBlocks.length);
      this.codeLayouts += getCodeLineLayoutCounter() - beforePrefix;
      if (fast.prefixRows.length > 0 && fast.prefixBlocks.length > 0) {
        const lastPrefix = fast.prefixBlocks[fast.prefixBlocks.length - 1]!;
        const placeholderCode: MarkdownBlock = { type: 'code', lines: [], language: fast.language, open: true };
        // next 为 code 块时 blockGap 与 prevRowCount 无关，省去对末前缀块的无谓 blockRows 重排
        fast.gapBeforeCode = blockGap(lastPrefix, placeholderCode);
      } else {
        fast.gapBeforeCode = 0;
      }
      fast.rowsByLine = [];
      fast.carries = [];
      fast.flatCodeRows = [];
      fast.laidSourceCount = 0;
      // 承接模块级 codeFoldCarry 前缀（与 codeRows 同律）：快路激活帧 / 非追加回缩帧
      // 重建前的已提交代码行已在账——同宽同 spec 同主题下源行前缀全等即引用直承，
      // 激活帧零重排、已稳前缀行集引用不变（冻结行引用稳定性 + 每源行只算 1 次）
      const carry = readCodeFoldCarry();
      if (
        carry !== null &&
        carry.bodyWidth === bodyWidth &&
        carry.spec === fast.spec &&
        carry.theme === this.theme &&
        carry.startColumn === this._startColumn
      ) {
        const maxReuse = Math.min(carry.lines.length, fast.codeLines.length);
        let reuse = 0;
        while (reuse < maxReuse && carry.lines[reuse] === fast.codeLines[reuse]) reuse++;
        for (let i = 0; i < reuse; i++) {
          fast.rowsByLine.push(carry.rowsByLine[i]!);
          fast.carries.push(carry.carries[i]!);
          fast.flatCodeRows.push(...carry.rowsByLine[i]!);
        }
        fast.laidSourceCount = reuse;
      }
    }

    if (fast.laidSourceCount >= fast.codeLines.length) return;

    let carry: CarryState | null = fast.laidSourceCount > 0 ? (fast.carries[fast.laidSourceCount - 1] ?? null) : null;
    const before = getCodeLineLayoutCounter();
    for (let i = fast.laidSourceCount; i < fast.codeLines.length; i++) {
      const rendered = renderCodeSourceLine(
        fast.codeLines[i]!,
        bodyWidth,
        fast.spec,
        this.theme,
        carry,
        this._startColumn,
      );
      carry = rendered.carryOut;
      fast.rowsByLine.push(rendered.rows);
      fast.carries.push(carry);
      fast.flatCodeRows.push(...rendered.rows);
    }
    this.codeLayouts += getCodeLineLayoutCounter() - before;
    fast.laidSourceCount = fast.codeLines.length;

    // 同步至模块级 codeFoldCarry：一旦后续闭栏退出快路，闭栏帧命中全承接零重排
    syncCodeFoldCarry({
      bodyWidth,
      spec: fast.spec,
      theme: this.theme,
      startColumn: this._startColumn,
      lines: fast.codeLines.slice(),
      rowsByLine: fast.rowsByLine.slice(),
      carries: fast.carries.slice(),
    });
  }

  /* ---------------- 内部：已提交源行数 / 行集与独立预览 ---------------- */

  /** 已提交源总行数（快路 O(1) / 常规路径走 D2 逐块行数算术缓存 O(1) 命中） */
  private committedLineCount(width: number): number {
    if (this.committedSource === '') return 0;
    const fast = this.openFence;
    if (fast !== null) {
      this.ensureFastLaid(fast, width);
      return fast.prefixRows.length + fast.gapBeforeCode + fast.flatCodeRows.length;
    }
    this.ensureBlockCounts(width);
    return this.countedTotal;
  }

  /** 已提交源渲染行集（快路增量拼接 / 常规路径走 committedDoc 块级缓存） */
  private committedRows(width: number): StyledGrapheme[][] {
    if (this.committedSource === '') return [];
    const fast = this.openFence;
    if (fast !== null) {
      this.ensureFastLaid(fast, width);
      if (fast.prefixRows.length === 0 && fast.gapBeforeCode === 0) return fast.flatCodeRows;
      const out = fast.prefixRows.slice();
      if (fast.gapBeforeCode === 1) out.push([]);
      out.push(...fast.flatCodeRows);
      return out;
    }
    const before = getCodeLineLayoutCounter();
    const rows = this.committedDoc.rowsFor(width);
    this.codeLayouts += getCodeLineLayoutCounter() - before;
    return rows;
  }

  /**
   * 独立有界散文预览（R33 尾行门控与预览抑制）：
   * - 上下文门控（!inTable && !prevIsHeader && fenceContext === 'outside'）不通过 → null；
   * - 待定尾行命中疑似结构行（shouldSuppressPendingPreview——含紧跟开放段落时的 setext 下划线
   *   候选完整抑制）→ null；
   * - 通过时对单行 pendingLine **直接构造单行 paragraph 块**渲染（流式节拍律批①——07 篇 L220 ⑥：
   *   预览期不调用 parseMarkdown 做块级分类——从结构上根除列表项起粗体／负数／小数递归成嵌套空
   *   子列表项的 2→1、含竖线标题／列表项中途翻块的 3→2→3、水平线候选与 HR_RE 失配的 3→2、
   *   `**~~~` 误翻围栏；行内预处理 = 行尾硬换行标记剥除（定稿段落收行位同式 stripHardBreakMarker
   *   + trim）+ 未闭合链接截停 + 孤立强调剥隐，仅作用于 parseInline 输入）；绝不与前序已提交
   *   段落合并重折；与前序块之间的空距由 previewGapRows 单源定值（原始尾行判定）。
   */
  private ensurePreview(width: number): PreviewCache | null {
    if (this.pendingLine === '' || !this.scan.allowsProsePreview) return null;
    // 末已提交块是否开放段落（未隔空行 ∧ paragraph）——setext 下划线候选的抑制上下文
    const committedBlocks = this.committedDoc.blocks;
    const openParagraph =
      committedBlocks.length > 0 &&
      !this.scan.endsWithBlankLine &&
      committedBlocks[committedBlocks.length - 1]!.type === 'paragraph';
    if (shouldSuppressPendingPreview(this.pendingLine, openParagraph)) return null;
    if (this.previewCache !== null && this.previewCache.width === width) return this.previewCache;

    const { text, cropped } = boundPendingPreview(this.pendingLine);
    // R107：待定尾行预览注入已提交源定义表（引用在定义到达帧即成链——与换行后
    // 纳入已提交源的解析同律，换行到达零翻转）；未命中账走一次性账不入累计。
    // 行内预处理同定稿段落收行位（blocks.ts 段落收行同式——行尾硬换行标记预览期同剥、
    // 定稿零收缩）；未闭合链接截停与孤立强调剥隐仅在此 parseInline 输入位生效
    const previewSpans = parseInlinePreview(
      stripHardBreakMarker(text).trim(),
      this.readOnlyLedger().definitions,
      undefined,
      this._linkContext,
    );
    const previewBlocks: MarkdownBlock[] = [{ type: 'paragraph', lines: [previewSpans] }];

    const clampedWidth = Math.max(1, width);
    const rows: StyledGrapheme[][] = [];
    if (cropped) rows.push(prefixCells('…'));
    let prevRowCount = 0;
    for (let i = 0; i < previewBlocks.length; i++) {
      if (i > 0 && prevRowCount > 0 && blockGap(previewBlocks[i - 1]!, previewBlocks[i]!, prevRowCount) === 1) {
        rows.push([]);
      }
      const laid = blockRows(previewBlocks[i]!, clampedWidth, this.theme, 0, this._startColumn);
      rows.push(...laid);
      prevRowCount = laid.length;
    }
    if (rows.length === 0) return null;

    // 计算与已提交源末块之间的空距（无已提交源或已提交源零行时为 0）——按原始待定尾行
    // 判定（截停 / 剥隐不前置），单帧 O(1) 不切分历史 committedSource
    let gap: 0 | 1 = 0;
    if (committedBlocks.length > 0 && this.committedLineCount(width) > 0) {
      const counts = this.ensureBlockCounts(width);
      const lastIdx = committedBlocks.length - 1;
      gap = previewGapRows(
        committedBlocks[lastIdx]!,
        counts[lastIdx] ?? 0,
        this.pendingLine,
        this.scan.endsWithBlankLine,
      );
    }

    this.previewCache = { width, gap, rows };
    return this.previewCache;
  }

  /**
   * 逐块行数缓存保位（D2）：换宽清账（防错位命中——与 MarkdownDoc.openWidth
   * 同律）；同宽同块数组引用 O(1) 直接命中，否则按块序前缀 blockEquals 承接
   * （append-only 前提下前缀结构恒同），分歧行起 blockRows 重算并同步总行数。
   */
  private ensureBlockCounts(width: number): number[] {
    const blocks = this.committedDoc.blocks;
    if (this.countedWidth === width && this.countedBlocks === blocks && this.countedCounts.length === blocks.length) {
      return this.countedCounts;
    }
    if (this.countedWidth !== width) {
      this.countedWidth = width;
      this.countedBlocks = [];
      this.countedCounts = [];
      this.countedTotal = 0;
    }
    let carry = 0;
    const maxCarry = Math.min(this.countedBlocks.length, blocks.length);
    while (
      carry < maxCarry &&
      this.countedCounts[carry] !== undefined &&
      blockEquals(this.countedBlocks[carry]!, blocks[carry]!)
    ) {
      carry++;
    }
    if (carry === blocks.length && this.countedCounts.length === blocks.length) {
      this.countedBlocks = blocks;
      return this.countedCounts;
    }
    const counts = this.countedCounts.slice(0, carry);
    const before = getCodeLineLayoutCounter();
    for (let i = carry; i < blocks.length; i++) {
      counts.push(blockRows(blocks[i]!, Math.max(1, width), this.theme, 0, this._startColumn).length);
    }
    this.codeLayouts += getCodeLineLayoutCounter() - before;
    let total = 0;
    for (let i = 0; i < counts.length; i++) {
      if (total > 0 && blockGap(blocks[i - 1]!, blocks[i]!, counts[i - 1]!) === 1) total += 1;
      total += counts[i]!;
    }
    this.countedBlocks = blocks;
    this.countedCounts = counts;
    this.countedTotal = total;
    return counts;
  }
}
