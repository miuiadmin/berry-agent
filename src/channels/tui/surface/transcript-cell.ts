/**
 * 转录单元协议与首批两实装（tui-screen 总体设计 §2.4 / §8.9 / §10 B5）：
 * - `TranscriptCell`：对位 Codex `HistoryCell` 的一份源多呈现接口；
 * - `BlockCell`：包装内建 `TranscriptBlock`（compact 与 detailed 经
 *   `renderBlockStyledLines` 同源产出，detailed 展开工具卡、思考块与 todo 快照，
 *   完整保留 `StyleRun.href` 供 `CellBuffer` 落 `Cell.href`）；
 * - `RenderedBlockCell`：承接插件渲染器（`ctx.ui.registerRenderer`）产出的
 *   `StyledLine[]` 行集（裁定 7 诚实降级：`compact === detailed`、无 disclosure 控件）。
 *
 * 边界注记：`streaming` 活槽的常规承接位是 `TranscriptView` 的 blocks 源（活槽每帧重折、
 * 只渲视口相交窗——`slotLineCount` + `renderSlotTailStyledLines`，detailed 态思考腿按 epoch
 * 增量展开）。`BlockCell` 亦可直包 `streaming` 活槽（cells 源的降级承接形——明确支持而非
 * 拒绝）：`retainedLines` 每次调用全量重折（`renderBlockStyledLines` streaming case，与
 * blocks 源尾窗渲染逐行同源同形），`desiredHeight` 走同一算式的零渲染计数
 * （`slotLineCount`），视图缓存入口按活槽身份守卫绝不入块级 LRU（`isLiveSlotCell`）；
 * 但「只渲视口相交窗」的零物化路径与 detailed 思考腿增量展开编舞为 blocks 源独有——
 * cells 源下活槽 detailed 与 compact 同形（不强制展开思考体）。结构化 cell（activity
 * group / 逐卡披露控件）是日后的扩展点。
 */
import { capStyledLine, type StyledLine } from '../backend/ansi-rows.js';
import { renderBlockStyledLines, slotLineCount, type TranscriptBlock } from '../backend/transcript.js';

/** 空白行常量（块前垫单源） */
const BLANK_STYLED_LINE: StyledLine = Object.freeze({ plain: '', runs: [] });

/** 无前垫 detailed 行集的 `copySource` 回落投影列宽（有界防 `---` 分隔线撑爆字符数） */
const COPY_SOURCE_FALLBACK_WIDTH = 120;

/** 对象身份缓存（为无显式 id 的 durable 块赋予跨 sync / prepend 稳定的块身份） */
const blockIdentityMap = new WeakMap<TranscriptBlock, string>();
let nextBlockIdentitySeq = 1;

/**
 * 为 `TranscriptBlock` 派生稳定块身份：
 * - `streaming` 活槽按 `epoch` 钉位（流式每帧重造块对象但同轮 epoch 不变，锚点不漂移）；
 * - durable 块按对象引用在 `WeakMap` 中分配单调稳定键——同一块对象跨多次 `sync` /
 *   prepend 历史块时身份不变（内容锚与块级布局缓存键天然稳固）；投影重建换新对象时
 *   自然获得新键（零陈旧缓存，阅读位由 `TranscriptView` 的绝对位回退承接）。
 */
export function identityOfBlock(block: TranscriptBlock): string {
  if (block.kind === 'streaming') {
    return `streaming:${block.epoch}`;
  }
  const existing = blockIdentityMap.get(block);
  if (existing !== undefined) return existing;
  const assigned = `block:${nextBlockIdentitySeq++}`;
  blockIdentityMap.set(block, assigned);
  return assigned;
}

/**
 * 推导 detailed 呈现态下的等效 durable 块视图（§4 条目 6——整体 detailed 优先于
 * 会话级展开开关，退回 compact 后会话级开关恢复生效）：
 * - `thinking` / `tool-card` / `todo-snapshot` 强制 `expanded: true`；
 * - 其余块型两态同形，原引用直返（零分配）。
 *
 * `streaming` 活槽不在此处理：折叠期 `thinkingDoc` 停在旧快照（D3 收口位），强制展开
 * 须配套重建思考体 doc——该编舞归 `TranscriptView`（按 epoch 维护增量思考体）。
 */
export function detailedBlockOf(block: TranscriptBlock): TranscriptBlock {
  switch (block.kind) {
    case 'thinking':
      return block.expanded ? block : { ...block, expanded: true };
    case 'tool-card':
      return block.expanded ? block : { ...block, expanded: true };
    case 'todo-snapshot':
      return block.expanded === true ? block : { ...block, expanded: true };
    default:
      return block;
  }
}

/** 列宽防御归一（至少 1 列，防 0 / 负值传入折行器） */
function normalizeWidth(width: number): number {
  return Math.max(1, Math.floor(width));
}

/** 转录单元统一接口（对位 Codex `HistoryCell`——一份源多呈现） */
export interface TranscriptCell {
  /** 稳定块身份（用于块级布局缓存键与 prepend 不偏移的内容锚） */
  readonly id: string;
  /** detailed 呈现态全量带样式行集 */
  displayLines(width: number): readonly StyledLine[];
  /** compact 呈现态折叠带样式行集 */
  compactLines(width: number): readonly StyledLine[];
  /** 按呈现态返回带样式行集（detailed = true 走 displayLines，否则 compactLines） */
  retainedLines(width: number, detailed: boolean): readonly StyledLine[];
  /** 给定列宽下的期望行数（detailed 缺省 false 即 compact 口径） */
  desiredHeight(width: number, detailed?: boolean): number;
  /** 纯文本复制源（不含 ANSI 与样式元数据，宽度无关） */
  copySource(): string;
  /** 包含的工具调用标签列表（供摘要与测试消费；非工具类块返空数组） */
  toolCallLabels(): readonly string[];
}

/** 块前垫自描述单元（首批两实装均携 `leadingGap`——视图缓存键与锚补偿的读取面） */
export interface LeadingGapAwareCell {
  /** 块前空行垫开关（R-1 块间空行制度） */
  readonly leadingGap: boolean;
}

/** 读取单元的块前垫声明（非首批实装的自定义 cell 返 false——垫由 cell 行集自含） */
export function leadingGapOfCell(cell: TranscriptCell): boolean {
  const candidate = cell as Partial<LeadingGapAwareCell>;
  return typeof candidate.leadingGap === 'boolean' ? candidate.leadingGap : false;
}

/** 活槽自描述单元（包装 streaming 活槽的单元——视图块级缓存入口守卫与阅读位重映射的读取面） */
export interface LiveSlotAwareCell {
  /** 是否为活槽（活槽每帧重折、同 epoch 身份不变——行集不得入块级 LRU，否则陈旧） */
  readonly liveSlot: boolean;
}

/**
 * 判单元是否为活槽（`BlockCell` 直包 streaming 块即 true）：非首批实装的自定义 cell
 * 缺省 false——其行集新鲜度由实装自担（视图按稳定身份缓存其行集）。
 */
export function isLiveSlotCell(cell: TranscriptCell): boolean {
  const candidate = cell as Partial<LiveSlotAwareCell>;
  return candidate.liveSlot === true;
}

/** `BlockCell` 构造选项 */
export interface BlockCellOptions {
  /** 稳定块身份（缺省时由 `identityOfBlock` 派生） */
  readonly id?: string;
  /** 块前空行垫开关（R-1 块间空行制度——首块绝对位 0 为 false，其余 true；缺省 true） */
  readonly leadingGap?: boolean;
}

/** 包装内建 `TranscriptBlock` 的转录单元（durable 块为主；直包 streaming 活槽为降级承接形——见件头注） */
export class BlockCell implements TranscriptCell, LeadingGapAwareCell, LiveSlotAwareCell {
  readonly id: string;
  readonly block: TranscriptBlock;
  readonly leadingGap: boolean;
  /** 是否直包活槽（按块型定格——块引用只读，构造后不变） */
  readonly liveSlot: boolean;

  constructor(block: TranscriptBlock, options?: BlockCellOptions) {
    this.block = block;
    this.id = options?.id ?? identityOfBlock(block);
    this.leadingGap = options?.leadingGap ?? true;
    this.liveSlot = block.kind === 'streaming';
  }

  displayLines(width: number): readonly StyledLine[] {
    return renderBlockStyledLines(detailedBlockOf(this.block), normalizeWidth(width), this.leadingGap);
  }

  compactLines(width: number): readonly StyledLine[] {
    return renderBlockStyledLines(this.block, normalizeWidth(width), this.leadingGap);
  }

  retainedLines(width: number, detailed: boolean): readonly StyledLine[] {
    return detailed ? this.displayLines(width) : this.compactLines(width);
  }

  desiredHeight(width: number, detailed = false): number {
    const safeWidth = normalizeWidth(width);
    // 活槽：零渲染计数面 `slotLineCount`——与 `retainedLines` 全量重折的行数同一算式
    // （R-1 槽组合镜像账 [头垫]+think+[腿间垫]+doc），仅免物化；detailed 与 compact 同值
    // （cells 源下活槽两态同形——不强制展开思考体，与 `detailedBlockOf` 不处理 streaming 一致）
    if (this.block.kind === 'streaming') return slotLineCount(this.block, safeWidth, this.leadingGap);
    return this.retainedLines(safeWidth, detailed).length;
  }

  /** 宽度无关的纯文本复制源：文本类块取原文，结构类块取逐行纯文本投影 */
  copySource(): string {
    const block = this.block;
    switch (block.kind) {
      case 'user':
      case 'thinking':
      case 'error':
        return block.text;
      case 'streaming':
        return block.thinking !== '' && block.text !== ''
          ? `${block.thinking}\n\n${block.text}`
          : block.text !== ''
            ? block.text
            : block.thinking;
      case 'tool-card': {
        if (block.group !== undefined) {
          return block.group.entries.map((entry) => toolEntryLabel(entry.tool, entry.args)).join('\n');
        }
        const head = `${block.name}${block.brief !== '' ? ` ${block.brief}` : ''}`.trim();
        return block.body.length > 0 ? `${head}\n${block.body.join('\n')}` : head;
      }
      case 'tool-call':
        return `${block.name}${block.brief}`.trim();
      case 'tool-result':
        return block.brief;
      case 'tool-declined':
        return block.isCommand ? `$ ${block.label}` : block.label;
      default:
        // 其余块（markdown / 头卡 / 决策行 / todo / 评审等）取无前垫 detailed 行集的纯文本拼接
        // （列宽取足够大——折行不介入，得到逻辑行纯文本；超宽单行经出口帽截断是诚实边界）
        return renderBlockStyledLines(detailedBlockOf(block), COPY_SOURCE_FALLBACK_WIDTH, false)
          .map((line) => line.plain)
          .join('\n');
    }
  }

  toolCallLabels(): readonly string[] {
    const block = this.block;
    switch (block.kind) {
      case 'tool-card':
        if (block.group !== undefined) {
          return block.group.entries.map((entry) => toolEntryLabel(entry.tool, entry.args));
        }
        return [`${block.name}${block.brief !== '' ? ` ${block.brief}` : ''}`.trim()];
      case 'tool-call':
        return [`${block.name}${block.brief}`.trim()];
      case 'tool-result':
        return block.toolName !== undefined && block.toolName !== '' ? [block.toolName] : [];
      case 'tool-declined':
        return [block.label];
      default:
        return [];
    }
  }
}

/** 工具条目标签（`tool args…`——输出无关的调用描述） */
function toolEntryLabel(tool: string, args: readonly string[]): string {
  return args.length > 0 ? `${tool} ${args.join(' ')}` : tool;
}

/** `RenderedBlockCell` 构造选项 */
export interface RenderedBlockCellOptions {
  /** 稳定块身份 */
  readonly id: string;
  /** 插件渲染器产出的带样式行集（compact 与 detailed 同形——裁定 7 诚实降级） */
  readonly lines: readonly StyledLine[];
  /** 可选工具调用标签列表（供摘要与测试消费） */
  readonly toolLabels?: readonly string[];
  /** 块前空行垫开关（缺省 false——插件渲染行集由调用方自行决定间距） */
  readonly leadingGap?: boolean;
}

/**
 * 承接插件渲染器（`ctx.ui.registerRenderer`）产出行集的诚实降级单元（裁定 7 / §8.9）：
 * `compactLines` 与 `displayLines` 产出完全一致、无 disclosure 控件；行集按屏宽帽截断
 * （owned 视图无终端软折，超宽行以 `…` 收口——与内建块出口帽同律）。
 */
export class RenderedBlockCell implements TranscriptCell, LeadingGapAwareCell {
  readonly id: string;
  readonly leadingGap: boolean;
  private readonly sourceLines: readonly StyledLine[];
  private readonly labels: readonly string[];

  constructor(options: RenderedBlockCellOptions) {
    this.id = options.id;
    this.sourceLines = [...options.lines];
    this.labels = options.toolLabels !== undefined ? [...options.toolLabels] : [];
    this.leadingGap = options.leadingGap ?? false;
  }

  displayLines(width: number): readonly StyledLine[] {
    return this.cappedLines(width);
  }

  compactLines(width: number): readonly StyledLine[] {
    return this.cappedLines(width);
  }

  retainedLines(width: number, _detailed: boolean): readonly StyledLine[] {
    return this.cappedLines(width);
  }

  desiredHeight(width: number, _detailed = false): number {
    return this.cappedLines(width).length;
  }

  copySource(): string {
    return this.sourceLines.map((line) => line.plain).join('\n');
  }

  toolCallLabels(): readonly string[] {
    return this.labels;
  }

  /** 按屏宽帽截断行集并按需前插空行垫（compact / detailed 单源） */
  private cappedLines(width: number): readonly StyledLine[] {
    const safeWidth = normalizeWidth(width);
    const out: StyledLine[] = [];
    if (this.leadingGap) out.push(BLANK_STYLED_LINE);
    for (const line of this.sourceLines) {
      out.push(capStyledLine(line, safeWidth));
    }
    return out;
  }
}
