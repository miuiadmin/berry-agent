/**
 * Markdown 渲染件（07 §4.1 引擎节件 6 + 呈现面件 1——批 10d-4；主题注入 +
 * (text,width) 块级缓存 批 10h）。
 *
 * - 两段语义（R1 批 10h 三段化后）：流式期 markdown 直推由 streaming 件承
 *   （本件为其 pending/committed 底座），message_end 定稿换装仍走本件；
 * - 主题键单源（ResolvedTheme 构造注入——codeInline/link/tableRule/高亮
 *   键族五键消费位；不触 accent：引擎节件 3 着色纪律，正文不混用）；
 * - 块级缓存：同宽 + 结构同块（blockEquals）直承旧行集——本件上一代
 *   （prevDoc）或结构比对双路命中，布局算术只跑增量块（流式件帧路径）；
 *   缓存基链深恒 1（fromBlocks 剪链——防流式换代全史可达的内存二次方）；
 * - 滚动帽语义 = 块数（呈现面件 1）——`blockCount` 即帽额度计数面；
 * - 折行 = engine wrap-words 词优先原语（2026-12-02 R32：FirstFit 词界折 + 超宽词
 *   字素切 + URL 感知三分支——宽字不产半字、不悬挂）；段落逐源行独立折行（R33
 *   行级稳定的前提）。
 */
import { graphemeWidth, tabStopAdvance, type CellBuffer, type Region, type Renderable } from '../../engine/index.js';
import { blockEquals, blockGap, parseMarkdownWithReport, type MarkdownBlock } from './blocks.js';
import type { LinkDefinitions } from './inline.js';
import { processLinkContext, type LinkRenderContext } from './link-display.js';
import { blockRows } from './block-rows.js';
import type { StyledGrapheme } from './layout.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';

/** 构造入参（theme 缺省 = DEFAULT_THEME——消费位：thinking 块展开体行 view.theme〔主会话装配 tui-backend theme: this.theme 链〕） */
interface DocOptions {
  readonly theme?: ResolvedTheme;
  /**
   * doc 行集的显示起列（2026-12-03 R121 tab 8 列停靠——gutter 已占列：assistant
   * 正文 bullet 槽 `• ` 2 列〔transcript 装配位注入〕、thinking 展开体 0）。doc 级
   * 常量——块级缓存键（width）天然含之；tab 停靠位经 blockRows 逐块透传。
   */
  readonly startColumn?: number;
  /**
   * 链接呈现上下文（R105 ①②——2026-12-03 07 篇 L274 3c 规范先行）：档位 + 会话 cwd。
   * 缺省 = 进程级槽现值（host 启动期一次解析 `detectHyperlinkCarrier` 定格——定稿 /
   * 流式 / 回看器三路同注禁中途翻；未配置 = LabelOnly 单测确定性缺省）。
   */
  readonly linkContext?: LinkRenderContext;
}

/**
 * 行集源契约（挖掘 36 轮批〔5〕OSC-8 行集直转）：流式/终值两 doc 的结构
 * 公共面（measure + rowsFor）——行集直转转换位（transcript renderDocLines /
 * thinking 展开体）据此接受两形，告别 CellGrid 往返（engine Cell 三元无
 * href 位——往返即丢链接元数据）。两 doc 结构满足（StreamingMarkdown 同
 * 构在位、MarkdownDoc.rowsFor 本批公开），render/CellBuffer 落格面不在
 * 契约内（render 降级为测试锁定的参照实现——生产零调用）。
 */
export interface RowsSource {
  /** 量高（全块行数——计量腿） */
  measure(width: number): number;
  /** 装配行集（布局缓存直出——渲染腿；行 = StyledGrapheme 列） */
  rowsFor(width: number): readonly (readonly StyledGrapheme[])[];
  /**
   * 行集显示起列（R121——gutter 已占列；tab 停靠位之本）：行集直转位
   * （docRowToStyledLine 裁格 / 列位）与折行引擎同基消费。
   */
  readonly startColumn: number;
}

/** Markdown 渲染件：构造后静态不可变（文本件纪律——状态归持有方自管） */
export class MarkdownDoc implements Renderable {
  /* parsed 构造期两路赋值（文本解析 / fromBlocks 直入）故去 readonly——
     构造后不再变（类内纪律）。 */
  private parsed: MarkdownBlock[];
  private readonly theme: ResolvedTheme;
  /**
   * 引用式链接定义表（2026-12-03 R107——定稿块缓存键含定义集签名：定义集经
   * 行内解析**物化**进块的 href 位〔spanEquals 第 6 字段〕——同 id 换目标即块结构
   * 漂移、blockEquals 不承接而重排，未用定义不入任何块故缓存命中即正确；本字段是
   * 定义集的观测面，供 transcript 定稿时判「流式期字面呈现的引用是否在后到定义中
   * 命中」——权威重建判据）。
   */
  private readonly linkDefinitions: LinkDefinitions;
  /** doc 行集显示起列（R121——tab 停靠位之本；构造定格） */
  private readonly _startColumn: number;
  /** 增量缓存基（fromBlocks 传入的上一代——同宽同构块直承；只保一代：
   *  fromBlocks 构造期对 prev 的一次性退役写见其剪链注） */
  private prevDoc: MarkdownDoc | null = null;
  /** 块级布局缓存（width 键——逐块存，块间空行装配期并入；换宽清） */
  private cacheWidth = -1;
  private cacheBlockRows: (StyledGrapheme[][] | undefined)[] = [];
  private cacheAssembled: StyledGrapheme[][] | null = null;

  constructor(text: string, options?: DocOptions) {
    // R100 ③（07 篇 L211 3c 规范先行）：定稿路径不设解包条件④——文末闭栏无尾换
    // 的 md 围栏表格照常解包（流式增量帧维持④，见 blocks.ts unwrapMarkdownTableFences）；
    // R105：链接呈现上下文构造期定格（显式注入 ?? 进程级槽——同槽即三路同档）
    const report = parseMarkdownWithReport(text, {
      eofClosed: true,
      linkContext: options?.linkContext ?? processLinkContext(),
    });
    this.parsed = report.blocks;
    this.linkDefinitions = report.definitions;
    this.theme = options?.theme ?? DEFAULT_THEME;
    this._startColumn = options?.startColumn ?? 0;
  }

  /** 引用式链接定义表（R107 观测面——归一化 label → 目的串；fromBlocks 直入形为空表） */
  get definitions(): LinkDefinitions {
    return this.linkDefinitions;
  }

  /** 行集显示起列（R121——RowsSource 契约位：docRowToStyledLine 裁格 / 列位同基） */
  get startColumn(): number {
    return this._startColumn;
  }

  /**
   * 便捷构造（换装装配点直呼；startColumn——R121 gutter 列，缺省 0；linkContext——
   * R105 链接呈现上下文，缺省进程级槽）
   */
  static of(text: string, theme?: ResolvedTheme, startColumn?: number, linkContext?: LinkRenderContext): MarkdownDoc {
    return new MarkdownDoc(text, {
      ...(theme === undefined ? {} : { theme }),
      ...(startColumn === undefined ? {} : { startColumn }),
      ...(linkContext === undefined ? {} : { linkContext }),
    });
  }

  /**
   * 增量装配（流式件消费）：块序列直入（不经文本再解析）+ 旧件为缓存基。
   * 同宽时结构同块（blockEquals）直承旧行——布局算术只跑增量块。
   */
  static fromBlocks(
    blocks: readonly MarkdownBlock[],
    prev?: MarkdownDoc | null,
    theme?: ResolvedTheme,
    startColumn?: number,
  ): MarkdownDoc {
    const doc = new MarkdownDoc('', {
      ...(theme === undefined ? {} : { theme }),
      ...(startColumn === undefined ? {} : { startColumn }),
    });
    doc.parsed = [...blocks];
    doc.prevDoc = prev ?? null;
    // 剪链保深度 1（内存二次方剪除）：承接只读一代——blockLayout 仅读 prev
    // 自有缓存（一层，不溯祖），且继承行集经本件 openWidth 先行必转存自有
    // 缓存（归纳：每代被布局后自有缓存即全量），祖代链再无读者。流式每帧
    // 全量新块 + 换入即换代，无界链 = 全史代可达（每代全量块 + 布局缓存）
    // → 长消息内存二次方。此为 fromBlocks 构造期对 prev 的一次性退役写
    // （旧代此后只作新代缓存基、不再被布局），不违「构造后静态不可变」的
    // 持有方语义；换宽重算不溯祖（openWidth 清账后本件直算）。
    if (doc.prevDoc !== null) doc.prevDoc.prevDoc = null;
    return doc;
  }

  /** 块序列（只读观测面） */
  get blocks(): readonly MarkdownBlock[] {
    return this.parsed;
  }

  /** 块计数——主屏滚动帽的额度单位（呈现面件 1：一个 Markdown 块一子行） */
  get blockCount(): number {
    return this.parsed.length;
  }

  /** 量高：全块行数 + 块间空行（n-1 段间距——量高即分配承诺） */
  measure(width: number): number {
    return this.layout(width).length;
  }

  /**
   * 装配行集公开（挖掘 36 轮批〔5〕OSC-8 行集直转）：= private layout(width)
   * 缓存直出——第二次消费零重排（块级缓存承接同 measure/render 共用面）；
   * 与 StreamingMarkdown.rowsFor 同构满足 RowsSource 契约（流式/终值两 doc
   * 同构——转换位据此统一接受两形）。
   */
  rowsFor(width: number): StyledGrapheme[][] {
    return this.layout(width);
  }

  /** 前缀行集（流式稳定面计量——首 k 块的装配行集，块间空距同律） */
  prefixRows(width: number, blockCount: number): StyledGrapheme[][] {
    this.openWidth(width); // 帧路径缓存键先开（稳定块布局一次即存）
    const clamped = Math.min(blockCount, this.parsed.length);
    const rows: StyledGrapheme[][] = [];
    let prevRowCount = 0; // 前项渲染行数（blockGap 第三参——多行列表项补空行判据）
    for (let i = 0; i < clamped; i++) {
      // 块间空距（blockGap 单源——紧凑列表零空距；前缀已有行才补）
      if (rows.length > 0 && blockGap(this.parsed[i - 1]!, this.parsed[i]!, prevRowCount) === 1) rows.push([]);
      const laid = this.blockLayout(i, width);
      rows.push(...laid);
      prevRowCount = laid.length;
    }
    return rows;
  }

  /** 落位渲染：缓存行集逐行写（相邻同样式游程合并 writeText——省格级调用）。
   * 行集直转批（挖掘 36 轮〔5〕）降级为测试锁定的参照实现——生产零调用
   * （CellBuffer 落格面无 href 位；等价锁以本方法 + gridRowToStyled 为
   * grid 往返参照侧，与 rowsFor 直转侧逐字节对拍）。 */
  render(buffer: CellBuffer, region: Region): void {
    const rows = this.layout(region.width);
    const max = Math.min(rows.length, region.height);
    for (let r = 0; r < max; r++) {
      let col = region.col;
      let run = '';
      let runStyle: StyledGrapheme['style'] = undefined;
      // 游程起点显式跟踪（宽字素占两格——run 码位数算不出格位）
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
        // 按显示宽推进（宽字素两格；R121 tab 行 aware——与 writeText 展开账同律）
        col += cell.grapheme === '\t' ? tabStopAdvance(col) : graphemeWidth(cell.grapheme);
      }
      flush();
    }
  }

  /** 单块布局（双路命中：本件缓存 / prevDoc 同宽同构承接） */
  private blockLayout(index: number, width: number): StyledGrapheme[][] {
    if (this.cacheWidth === width) {
      const hit = this.cacheBlockRows[index];
      if (hit !== undefined) return hit;
    }
    const prev = this.prevDoc;
    if (prev !== null && prev.cacheWidth === width && index < prev.parsed.length) {
      const prevBlock = prev.parsed[index]!;
      if (blockEquals(prevBlock, this.parsed[index]!) && prev.cacheBlockRows[index] !== undefined) {
        const rows = prev.cacheBlockRows[index]!;
        if (this.cacheWidth === width) this.cacheBlockRows[index] = rows;
        return rows;
      }
    }
    const rows = blockRows(this.parsed[index]!, Math.max(1, width), this.theme, 0, this._startColumn);
    if (this.cacheWidth === width) this.cacheBlockRows[index] = rows;
    return rows;
  }

  /** 全量装配（width 键缓存——块间空距并入行集，render 与 measure 同源） */
  private layout(width: number): StyledGrapheme[][] {
    if (this.cacheWidth === width && this.cacheAssembled !== null) return this.cacheAssembled;
    this.openWidth(width);
    const rows: StyledGrapheme[][] = [];
    let prevRowCount = 0; // 前项渲染行数（blockGap 第三参——多行列表项补空行判据）
    for (let i = 0; i < this.parsed.length; i++) {
      // 块间空距（blockGap 单源——紧凑列表零空距；前缀已有行才补）
      if (rows.length > 0 && blockGap(this.parsed[i - 1]!, this.parsed[i]!, prevRowCount) === 1) rows.push([]);
      const laid = this.blockLayout(i, width);
      rows.push(...laid);
      prevRowCount = laid.length;
    }
    this.cacheAssembled = rows;
    return rows;
  }

  /** 缓存键开位（换宽清陈旧行集——防错位命中；prefixRows/layout 共用） */
  private openWidth(width: number): void {
    if (this.cacheWidth === width) return;
    this.cacheBlockRows = [];
    this.cacheAssembled = null;
    this.cacheWidth = width;
  }
}
