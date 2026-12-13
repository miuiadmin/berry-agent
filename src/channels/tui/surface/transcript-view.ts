/**
 * 独立转录视图（tui-screen 总体设计 §2.2 / §2.4 / §8.7 / §8.8 / §10 B5）：
 *
 * 明确**不继承** `ScrollView`——其折行引擎以整个 `lines` 数组引用为缓存键
 * （`scroll/scroll-view.ts`），活槽每帧换引用即 O(N) 重建 visualMap。本视图自持：
 *
 * 1. **块级 LRU 布局缓存**（§2.4 / §8.7）：键 = `(blockIdentity, leadingGap, columns,
 *    themeRevision, presentation)`，初值双帽 64 条 / 8 MiB（对偶 Codex
 *    `transcript_view/layout.rs:13-14`，构造可覆盖），触任一帽按 LRU 逐出最旧条目；
 *    主题修订号入键 + 旧修订条目即时清理 = R111「换装即逐出」。
 * 2. **内容锚 + 视口窗口 + follow 贴尾状态机**：`follow === true` 时不足一屏钉顶、
 *    超一屏贴尾，durable 追加自动跟随；上滚即破随并锚定视口顶行
 *    `{ blockKey, lineInBlock }`；prepend 历史块按 `blockKey` 重新对位（旧首块增垫时
 *    同步校准块内行号），阅读行文本原位不动；锚块原为活槽而闭槽拆块（`streaming:N`
 *    身份失配 → thinking 块 + markdown 块）时按行偏移跨替换块重映射阅读位；
 *    `compact` / `detailed` 两态各自保存独立阅读位与 follow 状态（`setPresentation`
 *    互换）；全量内容 ≤ 视口高时离底锚同样归顶（内容不被遮在视口上方）。
 * 3. **活槽尾窗渲染**：末块为 `streaming` 槽时不入 durable 缓存、每帧先以
 *    `slotLineCount` 零渲染计数定位布局，再仅按与视口相交的窗口调用
 *    `renderSlotTailStyledLines`（3600 行槽保持毫秒级帧耗时，绝不整槽物化）；
 *    cells 源直包活槽的单元同样在缓存入口守卫（`isLiveSlotCell`）。
 * 4. **直渲 `CellBuffer`**：逐行写入 `StyledLine` 的 plain + runs（含
 *    `StyleRun.href` → `Cell.href`）与 `fillBg` 全宽带尾腿，余列与空白行清净不留残字。
 * 5. **键盘滚动兜底**（`pageup` / `pagedown` / `home` / `end`，离底态 `escape` /
 *    `enter` 回最新；↑ / ↓ 不消费留给编辑器历史召回）与 **R125 粘性 prompt 头行预留位**。
 * 6. **尾随单元**（B6 最小加法——owned 瞬时行缓冲成普通行）：`sync(source, { trailingCells })`
 *    整体接管，逻辑条目序 = durable 末块 → 尾随单元 → 末位活槽；`isFullyVisible`
 *    供 owned 接线层裁「全量可见时的离底提示」。
 *
 * 屏幕模型无关：只消费 `TranscriptRowSource` / `TranscriptCell[]` 与 `CellBuffer`，
 * 不感知任何驱动；多会话 = 每会话一份实例（LRU 帽限内存）。
 */
import {
  EMPTY_STYLE,
  graphemeWidth,
  sanitizeDisplayText,
  splitGraphemes,
  styleEquals,
  tabStopAdvance,
  type CellBuffer,
  type CellStyle,
  type InputEvent,
  type Region,
} from '../../engine/index.js';
import { capStyledLine, type StyledLine } from '../backend/ansi-rows.js';
import {
  renderBlockStyledLines,
  renderSlotTailStyledLines,
  slotLineCount,
  type TranscriptBlock,
} from '../backend/transcript.js';
import { StreamingMarkdown } from '../markdown/streaming.js';
import type { ResolvedTheme } from '../theme/index.js';
import { hintLine } from '../keys/hint.js';
import { CURSOR_MARK } from '../panels/panel-chrome.js';
import type { TranscriptInteraction, TranscriptPresentation, TranscriptRowSource } from './types.js';
import {
  detailedBlockOf,
  identityOfBlock,
  isLiveSlotCell,
  leadingGapOfCell,
  type TranscriptCell,
} from './transcript-cell.js';

type StreamingSlotBlock = Extract<TranscriptBlock, { kind: 'streaming' }>;

/** 块级布局缓存缺省条目数帽（对偶 Codex `MAX_CACHED_ENTRIES = 64`） */
export const DEFAULT_LAYOUT_CACHE_MAX_ENTRIES = 64;

/** 块级布局缓存缺省估算字节帽（对偶 Codex `MAX_CACHED_LAYOUT_BYTES = 8 MiB`） */
export const DEFAULT_LAYOUT_CACHE_MAX_BYTES = 8 * 1024 * 1024;

/** 粘性 prompt 头行最小渲染列宽（对偶 Codex `prompt_header.rs:25`——07 篇 L283 R125） */
const STICKY_PROMPT_MIN_WIDTH = 16;

/** 粘性 prompt 头行原文采样上限（防多 MB 粘贴输入卡帧——对偶 Codex 512 字符帽） */
const STICKY_PROMPT_MAX_SOURCE_CHARS = 512;

/** 粘性 prompt 头行前缀样式（`› ` bold + dim——与 user 块前缀单源同形） */
const STICKY_PROMPT_PREFIX_STYLE: Readonly<CellStyle> = Object.freeze({ bold: true, dim: true });

/** 粘性 prompt 头行空文本降级词（Codex `[attachments]` 同形） */
const STICKY_PROMPT_ATTACHMENTS_TEXT = '[attachments]';

/** 离底浏览态 footer 提示文（07 §4.4 律三单源 `hintLine`；语义对偶 Codex follow control「↓ Back to bottom · esc」） */
const SCROLLED_FOOTER_TEXT = hintLine('pgup/pgdn 翻页', 'esc/enter 回到底部');

/** 翻页步长重叠行数（类 pager 惯例：保留 1 行上下文） */
const PAGE_SCROLL_OVERLAP_ROWS = 1;

/** 内容阅读位锚（块身份 + 块内行号——prepend 历史时不偏移） */
export interface TranscriptContentAnchor {
  readonly blockKey: string;
  readonly lineInBlock: number;
}

/** 块级 LRU 布局缓存只读统计面 */
export interface LayoutCacheStats {
  readonly entries: number;
  readonly bytes: number;
  readonly hits: number;
  readonly misses: number;
  readonly evictions: number;
}

/** 粘性 prompt 头行预留配置位（R125——供期 2 C1 接入 owned 粘性头行与左键点击跳转） */
export interface StickyPromptHeaderState {
  /** 是否启用粘性 prompt 头行（期 1 缺省未启用） */
  readonly enabled: boolean;
  /** 可选外部覆盖文案（缺席时自首可见块之前的最近 user 块自动派生） */
  readonly text?: string;
}

/** `TranscriptView` 构造选项 */
export interface TranscriptViewOptions {
  /** 块级布局缓存最大条目数（缺省 64） */
  readonly maxCacheEntries?: number;
  /** 块级布局缓存最大估算字节数（缺省 8 MiB） */
  readonly maxCacheBytes?: number;
  /** 初始呈现态（缺省 `'compact'`） */
  readonly presentation?: TranscriptPresentation;
  /** 粘性 prompt 头行预留配置（R125） */
  readonly stickyPromptHeader?: StickyPromptHeaderState;
}

/** `syncCells` 同步选项 */
export interface SyncCellsOptions {
  /** 首块之前的历史裁块偏移（缺省 0） */
  readonly offset?: number;
  /** 主题修订号（换装递增触发缓存未命中重排） */
  readonly themeRevision?: number;
  /** 可选呈现态切换 */
  readonly presentation?: TranscriptPresentation;
}

/** `sync` 同步选项（B6 最小加法——尾随单元供给位；`TranscriptRowSource` 契约件不动） */
export interface TranscriptSyncOptions {
  /**
   * 尾随单元（owned 瞬时行缓冲——排在 durable 末块之后、末位活槽之前；每次 sync 整体
   * 接管，缺席 / 空数组即清空）：由驱动按会话持有并随 `present` 重同步。
   */
  readonly trailingCells?: readonly TranscriptCell[];
}

/**
 * 阅读位锚回退位记帐（B6 首轮冷读清偿 F1——**基底下标记帐**）：逻辑下标含尾随单元数，而
 * 尾随单元有活槽时插在槽之前、闭槽后移到 durable 末——锚若按锚定时的**逻辑**下标记回退位，
 * 闭槽即令旧位落到尾随单元上（重映射自尾随起算 → 越界钳末尾 → 判「余行不足一屏而全量超
 * 一屏」→ 复随，阅读位被抛回底部）。改以基底口径记帐、解析时经现时 `trailingInsertAt()`
 * 折算成逻辑下标（`anchorFallbackLogicalIndex`）：
 * - `base`：基底绝对位（offset + 基底下标）——基底条目在尾随之前则逻辑位即基底下标，否则加现时尾随数；
 * - `trailing`：尾随序号——逻辑位 = 现时插入位 + 序号（尾随单元恒在 durable 末或活槽之前）。
 */
type AnchorFallback =
  | { readonly kind: 'base'; readonly absoluteIndex: number }
  | { readonly kind: 'trailing'; readonly trailingIndex: number };

/** 内部阅读位锚（附加回退位与前垫状态，供块替换 / 首块 prepend 精准补偿） */
interface InternalAnchor {
  blockKey: string;
  /** 块内行号 = 渲染行集下标（含块前垫行——与各块行计量同口径） */
  lineInBlock: number;
  /** 锚定时的回退位（基底下标记帐——见 `AnchorFallback`）——块身份失配（投影重建换对象 / 闭槽拆块）时的位置回退 */
  fallback: AnchorFallback;
  /** 锚定时该块的前垫状态——prepend 后旧首块增垫 / 重建后减垫时校准块内行号 */
  leadingGap: boolean;
  /** 锚定时该块是否为活槽——闭槽拆块身份失配时走行偏移重映射（而非绝对位回退） */
  liveSlot: boolean;
}

/** 单个呈现态的独立阅读状态 */
interface PresentationReadingState {
  follow: boolean;
  anchor: InternalAnchor | null;
}

/** 缓存条目 */
interface CachedBlockEntry {
  readonly lines: readonly StyledLine[];
  readonly bytes: number;
  readonly presentation: TranscriptPresentation;
  readonly themeRevision: number;
}

/** 内部数据源（O(1) 切换，避免万块会话每次 sync 重建包装数组） */
type ViewSource =
  | { readonly kind: 'blocks'; readonly blocks: readonly TranscriptBlock[] }
  | { readonly kind: 'cells'; readonly cells: readonly TranscriptCell[] };

/** 槽内定位（块下标 + 块内行号——行号含块前垫行，即渲染行集下标） */
interface BlockPosition {
  index: number;
  lineInBlock: number;
}

/**
 * detailed 态活槽思考体增量账（按 epoch 一份——折叠期 thinkingDoc 停在旧快照，强制展开须配套重建）。
 * 账的键是 `(epoch, 主题)`：同 epoch 换主题（`sync` 携新 `themeRevision` 或槽对象换主题
 * 引用）即弃旧账按新主题重建——防御性修复（思考体行经 `restyleThinking` 整面改妆后
 * 主题差异在输出面不可观测，但增量 doc 不得沿用旧主题继续装配）。
 */
interface DetailedSlotThinkingDoc {
  readonly doc: StreamingMarkdown;
  /** 上次喂入的思考全文（增量 update 判据） */
  source: string;
  /** 建 doc 时所用的主题（槽换主题引用即重建） */
  readonly theme: ResolvedTheme;
}

/** 估算一组带样式行在内存中的占用字节数（LRU 字节帽的计量口径） */
function estimateStyledLinesBytes(lines: readonly StyledLine[]): number {
  let bytes = 64;
  for (const line of lines) {
    bytes += 48 + line.plain.length * 2;
    if (line.fillBg !== undefined) bytes += 24;
    for (const run of line.runs) {
      bytes += 48;
      if (run.href !== undefined) bytes += run.href.length * 2;
    }
  }
  return bytes;
}

/** 在列界 `[col, maxCol)` 内安全写入文本（含 `\t` 行 aware 展开与宽字素跨界整字丢弃） */
function writeBoundedText(
  buffer: CellBuffer,
  row: number,
  col: number,
  maxCol: number,
  text: string,
  style?: CellStyle,
  href?: string,
): number {
  if (text === '' || col >= maxCol) return col;
  // 快路：不含 tab 且右界即缓冲右缘 → 单次 writeText（缓冲自身吸收越界）
  if (!text.includes('\t') && maxCol >= buffer.columns) {
    return Math.min(maxCol, buffer.writeText(row, col, text, style, href));
  }
  let cursor = col;
  for (const g of splitGraphemes(text)) {
    if (cursor >= maxCol) break;
    const code = g.charCodeAt(0);
    if (code === 0x09) {
      const advance = Math.min(tabStopAdvance(cursor), maxCol - cursor);
      for (let k = 0; k < advance; k++) {
        buffer.setCell(row, cursor + k, ' ', style, href);
      }
      cursor += Math.max(0, advance);
      continue;
    }
    if (code < 0x20 || code === 0x7f) continue;
    const w = graphemeWidth(g);
    if (w === 0) continue;
    if (cursor + w > maxCol) break;
    buffer.setCell(row, cursor, g, style, href);
    cursor += w;
  }
  return cursor;
}

/** 判格是否已是「缺省空格格」（未写 / 缺省样式空格——差分面等价于空，无需重写） */
function isDefaultSpaceCell(buffer: CellBuffer, row: number, col: number): boolean {
  const cell = buffer.getCell(row, col);
  if (cell === null) return true;
  return cell.grapheme === ' ' && cell.width === 1 && cell.href === undefined && styleEquals(cell.style, EMPTY_STYLE);
}

/**
 * 清净一段列区间为缺省空格：仅重写非缺省格（Engine 每帧 `back.clear()` 后的干净缓冲
 * 零分配零写；复用缓冲残字只擦脏格——差分面 null 与缺省空格等价，零噪帧）。
 */
function eraseRange(buffer: CellBuffer, row: number, fromCol: number, toCol: number): void {
  for (let c = fromCol; c < toCol; c++) {
    if (!isDefaultSpaceCell(buffer, row, c)) buffer.setCell(row, c, ' ');
  }
}

/** 将一条 `StyledLine` 直渲到 `CellBuffer` 指定行区间（余列清净或铺满 `fillBg`） */
function writeStyledLineToBuffer(
  buffer: CellBuffer,
  row: number,
  col: number,
  width: number,
  rawLine: StyledLine,
): void {
  // owned 视图无终端软折：出口再施严格屏宽帽（URL-only 不预折行在此以 `…` 收口）
  const line = capStyledLine(rawLine, width);
  const maxCol = col + width;
  const plain = line.plain;
  let cursor = col;
  let pos = 0;
  for (const run of line.runs) {
    const start = Math.max(pos, Math.min(plain.length, run.start));
    const end = Math.max(start, Math.min(plain.length, run.end));
    if (start > pos && cursor < maxCol) {
      cursor = writeBoundedText(buffer, row, cursor, maxCol, plain.slice(pos, start));
    }
    if (end > start && cursor < maxCol) {
      cursor = writeBoundedText(buffer, row, cursor, maxCol, plain.slice(start, end), run.style, run.href);
    }
    pos = Math.max(pos, end);
  }
  if (pos < plain.length && cursor < maxCol) {
    cursor = writeBoundedText(buffer, row, cursor, maxCol, plain.slice(pos));
  }
  // 余列：fillBg 在场 → 行尾残区铺满背景色（R-2 全宽带 viewer 载体形）；否则清净脏格
  if (line.fillBg !== undefined && cursor < maxCol) {
    buffer.writeText(row, cursor, ' '.repeat(maxCol - cursor), { bg: line.fillBg });
  } else {
    eraseRange(buffer, row, cursor, maxCol);
  }
}

/** 构造粘性 prompt 头行 `StyledLine`（R125 统一形：`› ` bold+dim + 单空格归一化正文，空则 `[attachments]`） */
function formatStickyPromptLine(rawText: string, width: number): StyledLine {
  // 限长采样防大粘贴卡帧：按码点取前 512 个字符
  let sampled = '';
  let count = 0;
  for (const ch of rawText) {
    sampled += ch;
    count++;
    if (count >= STICKY_PROMPT_MAX_SOURCE_CHARS) break;
  }
  const normalized = sanitizeDisplayText(sampled).replace(/\s+/gu, ' ').trim();
  const body = normalized === '' ? STICKY_PROMPT_ATTACHMENTS_TEXT : normalized;
  const prefix = `${CURSOR_MARK} `;
  return capStyledLine(
    {
      plain: prefix + body,
      runs: [{ start: 0, end: prefix.length, style: STICKY_PROMPT_PREFIX_STYLE }],
    },
    width,
  );
}

/**
 * 屏幕模型无关的独立转录视图（明确不继承 `ScrollView`）。
 */
export class TranscriptView {
  private readonly maxCacheEntries: number;
  private readonly maxCacheBytes: number;
  /** 块级 LRU 布局缓存（Map 插入序 = LRU 序：头最旧、尾最新；命中即删重插晋升） */
  private readonly layoutCache = new Map<string, CachedBlockEntry>();
  private cacheBytes = 0;
  private cacheHits = 0;
  private cacheMisses = 0;
  private cacheEvictions = 0;

  /** 当前数据源（blocks 或自定义 TranscriptCell[]） */
  private source: ViewSource = { kind: 'blocks', blocks: [] };
  /**
   * 尾随单元（B6 对 B5 的最小加法——owned 瞬时行缓冲成普通行，设计稿 §6.1「瞬时行：
   * 进转录行缓冲」）：逻辑条目序 = durable 末块 → 尾随单元 → 末位活槽（与 inline
   * `appendTransient`「归 durable 末」同序——活槽在尾随行之下起笔）；cells 源不自带。
   */
  private trailing: readonly TranscriptCell[] = [];
  /** 首块之前的历史裁块累计偏移 */
  private offset = 0;
  /** 主题修订号（R111 缓存键维度之一） */
  private themeRevision = 0;
  /** 当前呈现态（compact / detailed） */
  private currentPresentation: TranscriptPresentation;
  /** 两呈现态各自独立保存的阅读位与 follow 状态 */
  private readonly readingStates: Record<TranscriptPresentation, PresentationReadingState> = {
    compact: { follow: true, anchor: null },
    detailed: { follow: true, anchor: null },
  };
  /** detailed 态活槽思考体增量账（只保当前 epoch 一份——换槽 / 换主题即弃） */
  private detailedSlotThinking: DetailedSlotThinkingDoc | null = null;
  /** 上述增量账所属槽代次 */
  private detailedSlotEpoch = -1;

  /** 最近一次 render / setViewport 记录的视口几何（滚动步长与离屏定位依据） */
  private viewportColumns = 80;
  private viewportHeight = 24;

  /** 粘性 prompt 头行预留配置位（R125） */
  private stickyHeaderConfig: StickyPromptHeaderState | undefined;

  constructor(options?: TranscriptViewOptions) {
    this.maxCacheEntries = Math.max(0, Math.floor(options?.maxCacheEntries ?? DEFAULT_LAYOUT_CACHE_MAX_ENTRIES));
    this.maxCacheBytes = Math.max(0, Math.floor(options?.maxCacheBytes ?? DEFAULT_LAYOUT_CACHE_MAX_BYTES));
    this.currentPresentation = options?.presentation ?? 'compact';
    this.stickyHeaderConfig = options?.stickyPromptHeader;
  }

  /* ---------------- 观测面 ---------------- */

  /** 粘性 prompt 头行预留配置观测面（R125） */
  get stickyPromptHeader(): StickyPromptHeaderState | undefined {
    return this.stickyHeaderConfig;
  }

  /** 当前呈现态是否处于底随（follow）状态 */
  get follow(): boolean {
    return this.activeState().follow;
  }

  /** 当前呈现态（`'compact'` 或 `'detailed'`） */
  get presentation(): TranscriptPresentation {
    return this.currentPresentation;
  }

  /** 当前内容锚（follow 态返 `null`；离底浏览态返 `{ blockKey, lineInBlock }`） */
  get anchor(): TranscriptContentAnchor | null {
    const st = this.activeState();
    if (st.follow || st.anchor === null) return null;
    return { blockKey: st.anchor.blockKey, lineInBlock: st.anchor.lineInBlock };
  }

  /**
   * 转录交互态观测面（对偶 `ScreenDriver.transcriptInteraction`，§2.3 / §5.1）：
   * 底随态返 `null`；离底浏览态返 `{ kind: 'scrolled', footerText }`。
   */
  get interaction(): TranscriptInteraction | null {
    if (this.follow) return null;
    return { kind: 'scrolled', footerText: SCROLLED_FOOTER_TEXT };
  }

  /**
   * 全量内容是否不超过当前视口高（B6 接线层口径——协调者补充项 (l)）：内容全量可见
   * 而锚在中段时 `interaction` 仍报 `scrolled`，但「是否此时隐藏回最新提示」留给接线层
   * ——无可滚内容时提示是噪音，接线层据此不出提示（enter / esc 仍清离底态）。
   * O(min(块数, 视口高)) 早退（`hasAtMostLinesFrom` 一旦超出即返 false）。
   */
  get isFullyVisible(): boolean {
    return this.hasAtMostLinesFrom(
      { index: 0, lineInBlock: 0 },
      Math.max(1, this.viewportHeight),
      this.viewportColumns,
    );
  }

  /** 块级 LRU 布局缓存只读统计面 */
  get cacheStats(): LayoutCacheStats {
    return {
      entries: this.layoutCache.size,
      bytes: this.cacheBytes,
      hits: this.cacheHits,
      misses: this.cacheMisses,
      evictions: this.cacheEvictions,
    };
  }

  /* ---------------- 同步与呈现态 ---------------- */

  /**
   * 同步最新转录快照（O(1) 接管，不遍历全部块）：
   * - 头部 prepend 历史块时，离底锚通过 `blockKey` 稳固对位不跳动；
   * - `follow === true` 时 durable 追加自动贴尾；
   * - `themeRevision` 变更即时清理旧修订缓存条目，新修订必然未命中重排（R111）；
   * - 显式传入 `presentation` 且异于当前态时走 `setPresentation` 互换阅读位。
   * - `options.trailingCells`（B6）：尾随单元整体接管（owned 瞬时行缓冲；缺席即清空）。
   */
  sync(source: TranscriptRowSource, options?: TranscriptSyncOptions): void {
    this.source = { kind: 'blocks', blocks: source.blocks };
    this.offset = source.offset;
    this.trailing = options?.trailingCells ?? [];
    this.applyThemeRevision(source.themeRevision);
    if (source.presentation !== undefined && source.presentation !== this.currentPresentation) {
      this.setPresentation(source.presentation);
    }
    this.reconcileActiveAnchor();
  }

  /**
   * 同步自定义 `TranscriptCell[]` 列表（`BlockCell` 与 `RenderedBlockCell` 可混排）：
   * 共享同一块级 LRU 缓存、内容锚与 follow 状态机。
   */
  syncCells(cells: readonly TranscriptCell[], options?: SyncCellsOptions): void {
    this.source = { kind: 'cells', cells };
    this.offset = options?.offset ?? 0;
    this.trailing = []; // cells 源自含全部单元——尾随缓冲随源切换清空
    this.applyThemeRevision(options?.themeRevision);
    if (options?.presentation !== undefined && options.presentation !== this.currentPresentation) {
      this.setPresentation(options.presentation);
    }
    this.reconcileActiveAnchor();
  }

  /**
   * 主题修订号变更处置（R111）：旧修订缓存条目即时清理（新修订必然未命中重排），并
   * 弃置 detailed 活槽思考体增量账（防御性修复：该账原仅以 epoch 为键）。本位是简报
   * 点名的显式触发位；实际咬合的是 `streamingSlotAt` 的主题引用比对——仅修订号递增
   * 而槽主题引用未变时重建产物相同，本位单独不可观测，两处并存为双保险。
   */
  private applyThemeRevision(next: number | undefined): void {
    if (next === undefined || next === this.themeRevision) return;
    this.themeRevision = next;
    this.detailedSlotThinking = null;
    this.pruneCacheByPredicate((entry) => entry.themeRevision !== this.themeRevision);
  }

  /** 显式设置视口几何（无 render 前置调用 scrollBy / pageUp 时使用准确步长） */
  setViewport(columns: number, height: number): void {
    this.viewportColumns = Math.max(1, Math.floor(columns));
    this.viewportHeight = Math.max(1, Math.floor(height));
  }

  /** 更新粘性 prompt 头行预留配置（R125） */
  setStickyPromptHeader(config: StickyPromptHeaderState | undefined): void {
    this.stickyHeaderConfig = config;
  }

  /**
   * 切换呈现态（`compact` ↔ `detailed`——设计稿 §2.4 / §4 条目 6，对偶 Codex
   * `transcript_view.rs:598-618` `set_presentation`）：两态各自保存独立阅读位锚与
   * follow 状态，切换即互换阅读位。缓存键含呈现态，但非活态条目在切换时即时清理
   * （双态不共存——内存单态上界）：切回旧态时旧条目已不在、必然未命中重排（两切各
   * 全量 miss），阅读位靠锚精准恢复而不靠缓存命中。
   */
  setPresentation(next: TranscriptPresentation): void {
    if (next === this.currentPresentation) return;
    this.currentPresentation = next;
    this.pruneCacheByPredicate((entry) => entry.presentation !== next);
    this.reconcileActiveAnchor();
  }

  /* ---------------- 滚动 API ---------------- */

  /**
   * 相对滚动（负值上滚、正值下滚；返回阅读位或 follow 状态是否发生变化）：
   * - 上滚：破随（`follow = false`）并按 O(|deltaLines|) 步进更新顶行锚；内容不足
   *   一屏时无上滚余量（维持 follow，返 false）；
   * - 下滚：自新顶行起余行不足一屏即触底复随（`follow = true`）。
   */
  scrollBy(deltaLines: number): boolean {
    const delta = Math.trunc(deltaLines);
    const count = this.entryCount();
    if (delta === 0 || count === 0) return false;
    const width = this.viewportColumns;
    const height = Math.max(1, this.viewportHeight);
    const st = this.activeState();

    if (delta < 0) {
      const wasFollow = st.follow;
      let pos: BlockPosition;
      if (st.follow || st.anchor === null) {
        const tailTop = this.computeTailTopPosition(width, height);
        // 全部内容不足或恰满一屏（顶行已在首块行 0）→ 无上滚余量，维持 follow
        if (tailTop.index === 0 && tailTop.lineInBlock === 0) return false;
        pos = tailTop;
      } else {
        pos = this.resolveAnchorPosition(st.anchor, width);
      }
      const moved = this.stepUp(pos, -delta, width);
      st.follow = false;
      st.anchor = this.makeAnchor(moved.index, moved.lineInBlock);
      return wasFollow || moved.index !== pos.index || moved.lineInBlock !== pos.lineInBlock;
    }

    // 下滚：已在 follow 态则无处可下滚
    if (st.follow || st.anchor === null) return false;
    const current = this.resolveAnchorPosition(st.anchor, width);
    const moved = this.stepDown(current, delta, width);
    // 自新顶行起至末尾已不足一屏 → 触底复随
    if (this.hasAtMostLinesFrom(moved, height, width)) {
      st.follow = true;
      st.anchor = null;
      return true;
    }
    st.anchor = this.makeAnchor(moved.index, moved.lineInBlock);
    return moved.index !== current.index || moved.lineInBlock !== current.lineInBlock;
  }

  /** 上翻一页（保留 1 行上下文重叠） */
  pageUp(): boolean {
    return this.scrollBy(-(Math.max(1, this.viewportHeight) - PAGE_SCROLL_OVERLAP_ROWS));
  }

  /** 下翻一页（保留 1 行上下文重叠；触底自动复随） */
  pageDown(): boolean {
    return this.scrollBy(Math.max(1, this.viewportHeight) - PAGE_SCROLL_OVERLAP_ROWS);
  }

  /** 滚到转录最顶部（内容不足一屏时无滚动余量，维持 follow） */
  scrollToTop(): boolean {
    const count = this.entryCount();
    if (count === 0) return false;
    const width = this.viewportColumns;
    const height = Math.max(1, this.viewportHeight);
    if (this.hasAtMostLinesFrom({ index: 0, lineInBlock: 0 }, height, width)) return false;
    const st = this.activeState();
    const wasTop =
      !st.follow && st.anchor !== null && st.anchor.blockKey === this.entryId(0) && st.anchor.lineInBlock === 0;
    st.follow = false;
    st.anchor = this.makeAnchor(0, 0);
    return !wasTop;
  }

  /** 立即回到最新（复随，`follow = true`，`interaction === null`） */
  returnToLatest(): boolean {
    const st = this.activeState();
    if (st.follow && st.anchor === null) return false;
    st.follow = true;
    st.anchor = null;
    return true;
  }

  /**
   * 键盘滚动兜底（期 1 owned 滚屏消费面——设计稿 §2.6 / §5.1）：
   * - `pageup` / `pagedown` / `home` / `end`：恒消费（无修饰键、非 release 相）；
   * - `escape` / `enter`：仅离底态（`!follow`）消费并回最新，底随态不消费
   *   （透传给上层——忙态 esc 打断等既有分诊不受影响）；
   * - `up` / `down`：明确不消费，留给编辑器历史召回。
   */
  handleScrollKey(ev: InputEvent): boolean {
    if (ev.kind !== 'key' || ev.phase === 'release') return false;
    if (ev.ctrl || ev.alt || ev.meta || ev.shift) return false;
    switch (ev.key) {
      case 'pageup':
        this.pageUp();
        return true;
      case 'pagedown':
        this.pageDown();
        return true;
      case 'home':
        this.scrollToTop();
        return true;
      case 'end':
        this.returnToLatest();
        return true;
      case 'escape':
      case 'enter':
        if (!this.follow) {
          this.returnToLatest();
          return true;
        }
        return false;
      default:
        return false;
    }
  }

  /**
   * 粘性 prompt 头行预留观察方法（R125——供期 2 C1 接入 owned 粘性头行与左键点击跳转）：
   * - 未启用或宽度 `< 16` 返 `null`；
   * - 配置显式 `text` 时直接格式化返回；
   * - 否则查找当前首可见块之前的最近 `user` 块（若首可见块本身即 `user` 块则诚实隐去
   *   返 `null`——自身即语境，对偶 `prompt_header.rs:26-31`）。
   * 头行是呈现层合成行，不属转录内容（不入搜索域、选区与导出）。
   */
  activePromptHeader(width: number): StyledLine | null {
    const cfg = this.stickyHeaderConfig;
    if (cfg === undefined || !cfg.enabled) return null;
    const safeWidth = Math.floor(width);
    if (safeWidth < STICKY_PROMPT_MIN_WIDTH) return null;
    if (cfg.text !== undefined) {
      return formatStickyPromptLine(cfg.text, safeWidth);
    }
    const count = this.entryCount();
    if (count === 0) return null;
    const firstIndex = this.computeFirstVisibleBlockIndex(safeWidth, Math.max(1, this.viewportHeight));
    if (firstIndex < 0 || firstIndex >= count) return null;
    if (this.userTextAt(firstIndex) !== undefined) return null;
    for (let i = firstIndex - 1; i >= 0; i--) {
      const userText = this.userTextAt(i);
      if (userText !== undefined) {
        return formatStickyPromptLine(userText, safeWidth);
      }
    }
    return null;
  }

  /**
   * 顶部在场占行数（供 owned 帧根定空态引导起笔位——引导不得覆穿会话头卡等非对话块）：
   * 自内容顶起逐条累加物理行（含条目前导空行；活槽走零渲染计数、durable 块走布局缓存），
   * 累计达 `limit` 即止并返回 `limit`——调用方只须判「至少占这么多」，不整史物化。
   * 入参与 `render` 同律取整（布局缓存键口径一致）；宽或上限非正、非数值返 0；空内容返 0。
   */
  topOccupiedRows(width: number, limit: number): number {
    const safeWidth = Math.floor(width);
    const safeLimit = Math.floor(limit);
    if (!(safeWidth > 0) || !(safeLimit > 0)) return 0;
    const count = this.entryCount();
    let total = 0;
    for (let i = 0; i < count && total < safeLimit; i++) total += this.entryLineCount(i, safeWidth);
    return Math.min(total, safeLimit);
  }

  /* ---------------- 渲染 ---------------- */

  /**
   * 直渲视口窗口到 `CellBuffer`：
   * - 记录当前视口几何；
   * - 仅对与视口相交的块 / 活槽行窗口求值（绝不整槽或全史物化）；
   * - `StyledLine` 的 plain / runs（含 `StyleRun.href` → `Cell.href`）/ `fillBg` 直接落格；
   * - 余列与空白行清净不留残字。
   */
  render(buffer: CellBuffer, region: Region): void {
    const width = Math.floor(region.width);
    const height = Math.floor(region.height);
    if (width <= 0 || height <= 0) return;
    this.viewportColumns = width;
    this.viewportHeight = height;

    const count = this.entryCount();
    if (count === 0) {
      for (let r = 0; r < height; r++) eraseRange(buffer, region.row + r, region.col, region.col + width);
      return;
    }

    const st = this.activeState();
    let visibleLines: readonly StyledLine[];
    if (st.follow || st.anchor === null) {
      visibleLines = this.collectFollowLines(width, height);
    } else {
      const resolved = this.resolveAnchorPosition(st.anchor, width);
      visibleLines = this.collectFromAnchor(resolved, width, height);
      if (visibleLines.length < height) {
        if (this.hasAtMostLinesFrom({ index: 0, lineInBlock: 0 }, height, width)) {
          // 全量内容 ≤ 视口高（视口拉高 / 内容收缩）→ 归顶（与 follow 态「不足一屏钉顶」
          // 同律）：不得有内容被遮在视口上方；离底锚原位保留（视口收回即回原阅读位）
          visibleLines = this.collectFromAnchor({ index: 0, lineInBlock: 0 }, width, height);
        } else {
          // 自锚起余行不足一屏而全量超一屏（视口拉高 / 尾部内容收缩）→ 尾部已在视口内，
          // 转为复随（Codex max_offset 钳制同义——底可见即跟随，离底提示随之退场）
          st.follow = true;
          st.anchor = null;
          visibleLines = this.collectFollowLines(width, height);
        }
      }
    }

    const painted = Math.min(height, visibleLines.length);
    for (let r = 0; r < painted; r++) {
      writeStyledLineToBuffer(buffer, region.row + r, region.col, width, visibleLines[r]!);
    }
    for (let r = painted; r < height; r++) {
      eraseRange(buffer, region.row + r, region.col, region.col + width);
    }
  }

  /* ---------------- 内部：数据源读取 ---------------- */

  private activeState(): PresentationReadingState {
    return this.readingStates[this.currentPresentation];
  }

  /** 基底条目数（blocks 源块数 / cells 源单元数——不含尾随单元） */
  private baseCount(): number {
    return this.source.kind === 'blocks' ? this.source.blocks.length : this.source.cells.length;
  }

  /** 尾随单元插入位（逻辑下标）：末位活槽之前；无活槽 / 无尾随即基底末 */
  private trailingInsertAt(): number {
    if (this.trailing.length === 0 || this.source.kind !== 'blocks') return this.baseCount();
    const last = this.source.blocks[this.source.blocks.length - 1];
    return last !== undefined && last.kind === 'streaming' ? this.source.blocks.length - 1 : this.baseCount();
  }

  /** 逻辑下标 → 基底下标（尾随段返 −1） */
  private baseIndexOf(index: number): number {
    if (this.trailing.length === 0) return index;
    const insertAt = this.trailingInsertAt();
    if (index < insertAt) return index;
    if (index < insertAt + this.trailing.length) return -1;
    return index - this.trailing.length;
  }

  /** 逻辑下标 → 尾随单元（调用方已判 baseIndexOf 返 −1） */
  private trailingCellAt(index: number): TranscriptCell {
    return this.trailing[index - this.trailingInsertAt()]!;
  }

  /** 逻辑条目数 = 基底 + 尾随 */
  private entryCount(): number {
    return this.baseCount() + this.trailing.length;
  }

  private entryId(index: number): string {
    const base = this.baseIndexOf(index);
    if (base === -1) return this.trailingCellAt(index).id;
    if (this.source.kind === 'blocks') {
      return identityOfBlock(this.source.blocks[base]!);
    }
    return this.source.cells[base]!.id;
  }

  /** 当前块的前垫状态：blocks 源按 R-1 制度（绝对首块豁免），cells 源取单元自声明；尾随单元取单元自声明（瞬时行无前垫） */
  private entryLeadingGap(index: number): boolean {
    const base = this.baseIndexOf(index);
    if (base === -1) return leadingGapOfCell(this.trailingCellAt(index));
    if (this.source.kind === 'blocks') {
      return !(this.offset === 0 && base === 0);
    }
    return leadingGapOfCell(this.source.cells[base]!);
  }

  /** 当前块是否为活槽：blocks 源看块型，cells 源取单元自声明（`BlockCell` 直包 streaming 块）；尾随单元恒非活槽 */
  private isLiveSlotEntry(index: number): boolean {
    const base = this.baseIndexOf(index);
    if (base === -1) return false;
    if (this.source.kind === 'blocks') {
      return this.source.blocks[base]?.kind === 'streaming';
    }
    return isLiveSlotCell(this.source.cells[base]!);
  }

  /** 读取 user 块原文（仅用于 R125 粘性 prompt 头行派生；非 user 块 / 尾随单元返 undefined） */
  private userTextAt(index: number): string | undefined {
    const base = this.baseIndexOf(index);
    if (base === -1 || this.source.kind !== 'blocks') return undefined;
    const block = this.source.blocks[base];
    return block !== undefined && block.kind === 'user' ? block.text : undefined;
  }

  /**
   * 取当前呈现态下用于活槽渲染的等效 streaming 块（非活槽返 null）：
   * detailed 态强制展开思考腿——折叠期 `thinkingDoc` 停在旧快照（D3 收口位），
   * 故按 epoch 维护一份增量思考体 doc（`StreamingMarkdown.update` 增量装配，
   * 换 epoch 即弃——内存只保当前槽一份）。账的键是 `(epoch, 主题引用)`：同 epoch
   * 换主题（槽对象换主题引用）同样弃旧账按新主题重建——与 `applyThemeRevision`
   * 的修订号处置双保险（防御性修复，见 `DetailedSlotThinkingDoc` 头注）。
   */
  private streamingSlotAt(index: number): StreamingSlotBlock | null {
    if (this.source.kind !== 'blocks') return null;
    const base = this.baseIndexOf(index);
    if (base === -1) return null; // 尾随单元恒非活槽
    const block = this.source.blocks[base];
    if (block === undefined || block.kind !== 'streaming') return null;
    if (this.currentPresentation !== 'detailed') return block;
    if (block.thinking === '' || block.thinkingExpanded) return block; // 已展开：doc 由行集模型维护
    let entry = this.detailedSlotThinking;
    if (entry === null || this.detailedSlotEpoch !== block.epoch || entry.theme !== block.theme) {
      this.detailedSlotEpoch = block.epoch;
      entry = { doc: new StreamingMarkdown(block.theme), source: '', theme: block.theme };
      this.detailedSlotThinking = entry;
    }
    if (entry.source !== block.thinking) {
      entry.doc.update(block.thinking);
      entry.source = block.thinking;
    }
    return { ...block, thinkingExpanded: true, thinkingDoc: entry.doc };
  }

  /** 某块的逻辑总行数（活槽走零渲染 `slotLineCount`，durable 块走 LRU 布局缓存） */
  private entryLineCount(index: number, width: number): number {
    const slot = this.streamingSlotAt(index);
    if (slot !== null) {
      return slotLineCount(slot, width, this.entryLeadingGap(index));
    }
    return this.getDurableLines(index, width).length;
  }

  /**
   * 仅获取块内 `[startLine, startLine + maxRows)` 切片：
   * - 活槽直接走 `renderSlotTailStyledLines(..., startLine, gap, ∞, maxRows)`——绝不整槽物化；
   * - durable 块走块级 LRU 布局缓存后切片。
   */
  private entrySlice(index: number, width: number, startLine: number, maxRows: number): readonly StyledLine[] {
    if (maxRows <= 0) return [];
    const slot = this.streamingSlotAt(index);
    if (slot !== null) {
      return renderSlotTailStyledLines(
        slot,
        width,
        startLine,
        this.entryLeadingGap(index),
        Number.POSITIVE_INFINITY,
        maxRows,
      );
    }
    return this.getDurableLines(index, width).slice(startLine, startLine + maxRows);
  }

  /* ---------------- 内部：块级 LRU 布局缓存 ---------------- */

  /**
   * durable 块级 LRU 布局缓存读 / 填（键 = blockKey ∥ leadingGap ∥ width ∥ themeRevision ∥ presentation）。
   * 活槽不入缓存（与 blocks 源同律）：cells 源直包 streaming 槽的单元身份按 epoch 钉位、
   * 同轮每帧不变，而行集逐帧增长——入缓存即同键命中旧帧陈旧行集；故在缓存入口按
   * 「块身份是否活槽」守卫，活槽直渲直返（不查不存，不计命中 / 未命中）。
   */
  private getDurableLines(index: number, width: number): readonly StyledLine[] {
    const liveSlot = this.isLiveSlotEntry(index);
    const leadingGap = this.entryLeadingGap(index);
    const presentation = this.currentPresentation;
    const cacheKey = liveSlot
      ? null
      : `${this.entryId(index)}\0${leadingGap ? 1 : 0}\0${width}\0${this.themeRevision}\0${presentation}`;

    if (cacheKey !== null) {
      const hit = this.layoutCache.get(cacheKey);
      if (hit !== undefined) {
        // LRU 晋升：删旧重插（Map 插入序即最近使用序）
        this.layoutCache.delete(cacheKey);
        this.layoutCache.set(cacheKey, hit);
        this.cacheHits++;
        return hit.lines;
      }
      this.cacheMisses++;
    }

    let lines: readonly StyledLine[];
    const base = this.baseIndexOf(index);
    if (base === -1) {
      // 尾随单元（B6）：RenderedBlockCell 形——compact 与 detailed 同形、按屏宽帽截断
      lines = this.trailingCellAt(index).retainedLines(width, presentation === 'detailed');
    } else if (this.source.kind === 'blocks') {
      const block = this.source.blocks[base]!;
      const effective = presentation === 'detailed' ? detailedBlockOf(block) : block;
      lines = renderBlockStyledLines(effective, width, leadingGap);
    } else {
      lines = this.source.cells[base]!.retainedLines(width, presentation === 'detailed');
    }

    // 严格双帽：单条即超字节帽 / 条数帽为 0 → 不入账直返（缓存任一时刻绝不越帽）
    const bytes = estimateStyledLinesBytes(lines);
    if (cacheKey !== null && this.maxCacheEntries > 0 && bytes <= this.maxCacheBytes) {
      this.layoutCache.set(cacheKey, { lines, bytes, presentation, themeRevision: this.themeRevision });
      this.cacheBytes += bytes;
      this.evictOverCap();
    }
    return lines;
  }

  /** 按 LRU 逐出最旧条目直至条目数与估算字节数双双满足上界 */
  private evictOverCap(): void {
    while (
      this.layoutCache.size > 0 &&
      (this.layoutCache.size > this.maxCacheEntries || this.cacheBytes > this.maxCacheBytes)
    ) {
      const oldestKey = this.layoutCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.layoutCache.get(oldestKey);
      this.layoutCache.delete(oldestKey);
      if (oldest !== undefined) {
        this.cacheBytes = Math.max(0, this.cacheBytes - oldest.bytes);
      }
      this.cacheEvictions++;
    }
  }

  /** 按谓词清理过时缓存条目（呈现态切换 / 主题修订变更——释放非活态占用，不计入帽逐出） */
  private pruneCacheByPredicate(shouldDrop: (entry: CachedBlockEntry) => boolean): void {
    for (const [key, entry] of this.layoutCache) {
      if (shouldDrop(entry)) {
        this.layoutCache.delete(key);
        this.cacheBytes = Math.max(0, this.cacheBytes - entry.bytes);
      }
    }
  }

  /* ---------------- 内部：内容锚解析与视口窗口采集 ---------------- */

  private makeAnchor(index: number, lineInBlock: number): InternalAnchor {
    return {
      blockKey: this.entryId(index),
      lineInBlock,
      fallback: this.fallbackForEntry(index),
      leadingGap: this.entryLeadingGap(index),
      liveSlot: this.isLiveSlotEntry(index),
    };
  }

  /** 按条目逻辑下标记回退位账（基底口径）：基底条目记 offset + 基底下标；尾随单元记尾随序号 */
  private fallbackForEntry(index: number): AnchorFallback {
    const base = this.baseIndexOf(index);
    if (base === -1) return { kind: 'trailing', trailingIndex: index - this.trailingInsertAt() };
    return { kind: 'base', absoluteIndex: this.offset + base };
  }

  /**
   * 锚回退位 → 现时逻辑下标（基底下标经现时 `trailingInsertAt()` 折算；尾随序号加现时插入位）。
   * 无尾随单元时即基底下标本身（与修前逻辑下标记帐逐值相同——b5-fix 四锁同值）。越界由调用位钳。
   */
  private anchorFallbackLogicalIndex(anchor: InternalAnchor): number {
    if (anchor.fallback.kind === 'trailing') return this.trailingInsertAt() + anchor.fallback.trailingIndex;
    const base = anchor.fallback.absoluteIndex - this.offset;
    if (this.trailing.length === 0) return base;
    // 尾随在场：基底下标落在插入位之前的条目逻辑位不变；之后（仅末位活槽）加尾随数
    return base < this.trailingInsertAt() ? base : base + this.trailing.length;
  }

  /** sync / 切态后校准活跃锚（prepend 后旧首块增垫 / 重建后减垫时同步平移块内行号） */
  private reconcileActiveAnchor(): void {
    const st = this.activeState();
    if (st.follow || st.anchor === null) return;
    const found = this.findBlockIndexForAnchor(st.anchor);
    if (found === -1) return;
    this.compensateAnchorGap(st.anchor, found);
    st.anchor.fallback = this.fallbackForEntry(found);
  }

  /** 前垫状态变化时校准块内行号（增垫 = 行号 +1；减垫 = −1 钳 0） */
  private compensateAnchorGap(anchor: InternalAnchor, index: number): void {
    const nextGap = this.entryLeadingGap(index);
    if (nextGap === anchor.leadingGap) return;
    anchor.lineInBlock = nextGap ? anchor.lineInBlock + 1 : Math.max(0, anchor.lineInBlock - 1);
    anchor.leadingGap = nextGap;
  }

  /** 解析内容锚对应块下标：先 O(1) 命中回退位（基底下标经现时尾随插入位折算），未命中再线性扫描匹配 `blockKey` */
  private findBlockIndexForAnchor(anchor: InternalAnchor): number {
    const count = this.entryCount();
    const hint = this.anchorFallbackLogicalIndex(anchor);
    if (hint >= 0 && hint < count && this.entryId(hint) === anchor.blockKey) {
      return hint;
    }
    for (let i = 0; i < count; i++) {
      if (this.entryId(i) === anchor.blockKey) return i;
    }
    return -1;
  }

  /** 将内部锚解析为合法槽内定位（块替换 / 裁剪时按回退位回退；行号钳入块内） */
  private resolveAnchorPosition(anchor: InternalAnchor, width: number): BlockPosition {
    const count = this.entryCount();
    const found = this.findBlockIndexForAnchor(anchor);
    let idx = found;
    if (idx === -1) {
      // 块身份失配（投影重建换对象 / 块被裁）：按锚定时的回退位（基底下标经现时尾随插入位折算——
      // B6 冷读清偿 F1）回退并就地重锚
      idx = Math.max(0, Math.min(count - 1, this.anchorFallbackLogicalIndex(anchor)));
      // 锚块原为活槽：闭槽拆块（`streaming:N` → thinking 块 + markdown 块〔+ error 块〕）
      // 在同一基底位——按行偏移跨替换块重映射，而非落回替换首块行 0
      if (anchor.liveSlot) return this.remapLiveSlotAnchor(anchor, idx, width);
      this.reattachAnchor(anchor, idx, anchor.lineInBlock);
    } else {
      this.compensateAnchorGap(anchor, idx);
      anchor.fallback = this.fallbackForEntry(idx); // 线性扫描命中位与回退位不同步时刷新
    }
    return this.clampAnchorToBlock(anchor, idx, width);
  }

  /** 就地重锚到块 `index` 的行 `lineInBlock`（身份 / 前垫 / 回退位 / 活槽位同步刷新） */
  private reattachAnchor(anchor: InternalAnchor, index: number, lineInBlock: number): void {
    anchor.blockKey = this.entryId(index);
    anchor.leadingGap = this.entryLeadingGap(index);
    anchor.fallback = this.fallbackForEntry(index);
    anchor.liveSlot = this.isLiveSlotEntry(index);
    anchor.lineInBlock = lineInBlock;
  }

  /** 把锚的块内行钳入块 `index` 当前行集（块替换 / 裁剪 / 折行后行数收缩）并返回定位 */
  private clampAnchorToBlock(anchor: InternalAnchor, index: number, width: number): BlockPosition {
    const lineCount = this.entryLineCount(index, width);
    anchor.lineInBlock = lineCount > 0 ? Math.max(0, Math.min(lineCount - 1, anchor.lineInBlock)) : 0;
    return { index, lineInBlock: anchor.lineInBlock };
  }

  /**
   * 活槽闭槽拆块的阅读位重映射：自回退下标起沿替换块累加各块行数，直至覆盖锚的块内行，
   * 得到新 `(块键, 块内行)`；越界（锚行超出替换块总行）钳到末块末行。
   *
   * 行偏移口径：锚 `lineInBlock` 是槽渲染行集下标（含槽前垫）；各替换块的行计量
   * （`entryLineCount`）同样自带其块前垫——与闭槽形逐行同形直接对应：槽 = `[头垫]+思考腿
   * +[腿间垫]+正文腿`，拆块 = `thinking 块（[头垫]+思考腿）` ∥ `markdown 块（[前垫]+正文腿）`
   * ——腿间垫即 markdown 块的前垫，两腿行数不变（detailed 态思考体按视图自建增量 doc
   * 展开，与定稿 thinking 块 `MarkdownDoc.of` 同文同行），故累加无需额外扣除；仅首替换块
   * 前垫与槽前垫不同步时按 `compensateAnchorGap` 同律校准一次。
   *
   * 适用前提：替换块自回退下标起连续排布且与槽逐行同形（现行直播路 `message_end` 摘槽后
   * 即推定稿块；探索组窗在槽首次得到内容时已先收口再放回尾槽——卡在槽之前、不在定稿块
   * 之前）。本视图只见块序、无从辨识替换跨度：若日后有产者在槽位与定稿块之间插入他块，
   * 行偏移会落进该块——届时须按块内容特征收口，不得静默退回跳变。
   */
  private remapLiveSlotAnchor(anchor: InternalAnchor, fromIndex: number, width: number): BlockPosition {
    const count = this.entryCount();
    // 首替换块前垫与槽前垫不同时校准块内行（与 compensateAnchorGap 同律）
    let remaining = anchor.lineInBlock;
    const nextGap = this.entryLeadingGap(fromIndex);
    if (nextGap !== anchor.leadingGap) remaining = nextGap ? remaining + 1 : Math.max(0, remaining - 1);
    let idx = fromIndex;
    while (idx < count) {
      const height = this.entryLineCount(idx, width);
      if (remaining < height) break;
      remaining -= height; // 零行块自然跳过（remaining 不变）
      idx++;
    }
    if (idx >= count) {
      // 越界钳到末块末行
      idx = Math.max(0, count - 1);
      remaining = Math.max(0, this.entryLineCount(idx, width) - 1);
    }
    this.reattachAnchor(anchor, idx, remaining);
    return { index: idx, lineInBlock: remaining };
  }

  /**
   * 逆向计算尾屏顶行定位（O(视口高)，自末块向前累高）：
   * - 全量内容 ≤ height → 返首块行 0（不足一屏钉顶）；
   * - 全量内容 > height → 返尾屏首行精确位置。
   */
  private computeTailTopPosition(width: number, height: number): BlockPosition {
    const count = this.entryCount();
    let remaining = height;
    for (let i = count - 1; i >= 0; i--) {
      const h = this.entryLineCount(i, width);
      if (h === 0) continue;
      if (h >= remaining) {
        return { index: i, lineInBlock: h - remaining };
      }
      remaining -= h;
    }
    return { index: 0, lineInBlock: 0 };
  }

  /** 自指定位置起至末尾的总行数是否 `<= limit`（一旦超出即早退） */
  private hasAtMostLinesFrom(start: BlockPosition, limit: number, width: number): boolean {
    const count = this.entryCount();
    let total = 0;
    let lineOffset = start.lineInBlock;
    for (let i = start.index; i < count; i++) {
      total += Math.max(0, this.entryLineCount(i, width) - lineOffset);
      if (total > limit) return false;
      lineOffset = 0;
    }
    return true;
  }

  /** 自 `pos` 向上步进 `steps` 行（到顶钳首块行 0；仅触及途经块的行数） */
  private stepUp(pos: BlockPosition, steps: number, width: number): BlockPosition {
    let idx = pos.index;
    let line = pos.lineInBlock;
    let remaining = steps;
    while (remaining > 0) {
      if (line >= remaining) {
        return { index: idx, lineInBlock: line - remaining };
      }
      remaining -= line;
      line = 0;
      if (idx === 0) break;
      idx--;
      const h = this.entryLineCount(idx, width);
      if (h === 0) continue;
      if (h > remaining) {
        line = h - remaining;
        remaining = 0;
      } else {
        remaining -= h;
      }
    }
    return { index: idx, lineInBlock: line };
  }

  /** 自 `pos` 向下步进 `steps` 行（触末钳末块末行） */
  private stepDown(pos: BlockPosition, steps: number, width: number): BlockPosition {
    const count = this.entryCount();
    let idx = pos.index;
    let line = pos.lineInBlock;
    let remaining = steps;
    while (remaining > 0 && idx < count) {
      const avail = Math.max(0, this.entryLineCount(idx, width) - line);
      if (remaining < avail) {
        return { index: idx, lineInBlock: line + remaining };
      }
      remaining -= avail;
      idx++;
      line = 0;
    }
    if (idx >= count) {
      const last = Math.max(0, count - 1);
      return { index: last, lineInBlock: Math.max(0, this.entryLineCount(last, width) - 1) };
    }
    return { index: idx, lineInBlock: line };
  }

  /** 采集 follow 态视口行（不足一屏钉顶、超一屏贴尾） */
  private collectFollowLines(width: number, height: number): readonly StyledLine[] {
    return this.collectFromAnchor(this.computeTailTopPosition(width, height), width, height);
  }

  /** 自指定位置向前采集最多 `height` 行（仅触及视口相交块 / 活槽窗口） */
  private collectFromAnchor(start: BlockPosition, width: number, height: number): readonly StyledLine[] {
    const count = this.entryCount();
    const out: StyledLine[] = [];
    let lineOffset = start.lineInBlock;
    for (let i = start.index; i < count && out.length < height; i++) {
      const slice = this.entrySlice(i, width, lineOffset, height - out.length);
      for (let j = 0; j < slice.length && out.length < height; j++) {
        out.push(slice[j]!);
      }
      lineOffset = 0;
    }
    return out;
  }

  /** 计算当前首可见块下标（供 R125 粘性 prompt 头行实时派生） */
  private computeFirstVisibleBlockIndex(width: number, height: number): number {
    const st = this.activeState();
    if (st.follow || st.anchor === null) {
      return this.computeTailTopPosition(width, height).index;
    }
    return this.resolveAnchorPosition(st.anchor, width).index;
  }
}
