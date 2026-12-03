/**
 * 滚动视口件（07 §4.1 引擎节件 6（组件与呈现装配件））：行集 + 视口窗口化 + 键盘滚动 + 滚动条按需显隐。
 *
 * - 内容溢出视口才显滚动条（承 pi-tui `scrollbar:'auto'` 语义）：先按全宽折
 *   视觉行判溢出，溢出则让出一列重折 + 画 thumb（两遍折叠换「按需占列」的
 *   布局自洽——折宽分槽缓存，帧间零重折）；
 * - follow 尾随模式（初始 true——回看器开屏显尾）：内容更替贴尾；上滚破随；
 *   再滚到底复随（判据：偏移到达 maxOffset）；
 * - 键盘滚动 ↑/↓ 单行、PgUp/PgDn 翻页、Home/End 到首尾（press/repeat 动作、
 *   release 归上层）；滚轮 ±3 视觉行（vim mousescroll ver 缺省档——2026-09-11
 *   鼠标解码批 mu-2 接入，走显式滚动路：破随后即时夹取、复随判据同键盘）；
 * - 滚动条渐隐计时挂真实需求再裁（07 同笔改裁）——v1 溢出期间常显。
 */
import type { CellBuffer, CellStyle, InputEvent, Region, Renderable } from '../../engine/index.js';
import { buildVisualLineMap, findVisualLineAt, type VisualSegment } from '../editor/visual-lines.js';
import { DIM_STYLE } from '../../engine/index.js';
import { pagerActionOf } from '../keys/list-nav.js';

/** 滚动条 thumb 样式（dim——存在感弱于正文） */
const SCROLLBAR_STYLE: Readonly<CellStyle> = DIM_STYLE;

/** 滚动条 thumb 字符 */
const THUMB = '┃';

/** 未渲染过时的防御缺省（render 后由实测回写） */
const DEFAULT_WIDTH = 80;
const DEFAULT_PAGE_SIZE = 10;

/** 滚轮单步视觉行数（vim mousescroll ver 缺省档三行——tmux copy-mode 五行不取；07 引擎节件 6 条款码面缺省参数） */
const WHEEL_LINES = 3;

/** 悬挂缩进列数（界面美化役美学批——折行续行 2 空格悬挂） */
const HANGING_INDENT_COLS = 2;

/** 滚动视口选项 */
export interface ScrollViewOptions {
  /** 量高帽（呈现场景自设上限；缺省全量——副屏 root 直收全屏 region。原「嵌入 Flex 布局」提法随组合子注销〔07 §4.1 2026-09-23 注销笔〕勘正） */
  readonly maxHeight?: number;
  /**
   * 折行悬挂缩进档（界面美化役 2026-10-01 美学批）：折行续行前置 2 空格悬挂。
   * 缺省关：writeSlice 覆写子类（history-viewer 等）与既有折行帧零漂；消费位按需
   * 开（help/status/usage/guide/debug 五副屏）。2026-12-02 R32（07 §4.1 L206）
   * 统一到 foldLine subsequentIndent 原语：首段按全宽折、续段可用宽 −2 并由
   * 写出位前补 2 空格（修前全段统一 −2 折宽——首段白丢 2 列）。
   */
  readonly hangingIndent?: boolean;
  /**
   * 行样式档（界面美化役美学批 dimLine 形 + V-3 注⑨ 取色链承接升格）：provider
   * 返回非 undefined → 命中行整行着该样式（按逻辑行判，非按视觉段——全段
   * 一致）；返回 undefined → 裸文本。消费位主形 = panel-chrome
   * sectionHeadLineStyle（weakRule 在场整行弱线色、键缺席回退 dim）；警示行
   * 分诊形（debug 副屏 ⚠ 行）恒 dim 不沿线色（V-3 注⑨⑤ 警示/语义色不混合）。
   * memory-viewer writeSlice 覆写带样式行的先例上提为通用可选档；缺省关：
   * 基类裸文本写出零漂，覆写子类自理样式不受扰。
   */
  readonly lineStyle?: (line: string) => Readonly<CellStyle> | undefined;
  /**
   * per-line 续行偏移（R87——2026-12-03 TUI 对标 Codex 批 3c 规范先行，07 篇
   * L206 `ScrollView` per-line 续行偏移批注 + L293 `/status` 排版批注；对标来源
   * status/format.rs:16-82 `FieldFormatter.continuation`——值列对齐续行）：
   * 按逻辑行下标返该行续段的前置缩进列数（foldWidth = 本帧折宽——值列宽 ≤ 0
   * 回退 2 空格外缩进一类判据由 provider 自持）；0 = 无缩进。在场时**取代**
   * hangingIndent 档（两档分立——同开以本档为准）；宽字素在缩进后装不下
   * （任一段超宽）回退该行无续行重排（对标来源 card.rs:968-976 同律）。
   */
  readonly continuationIndent?: (line: number, foldWidth: number) => number;
}

/**
 * 滚动视口：逻辑行集为数据源，词优先折行视觉行（复用 editor 基件 foldLine 算术——
 * R32 起与主屏 wrapText / layoutParts 三引擎同律），
 * 自持视口偏移与尾随态。
 */
export class ScrollView implements Renderable {
  private lines: string[] = [];
  /** 折叠缓存（行集引用失效 + 折宽分槽——同一行集多折宽并存零抖动） */
  private cacheLines: string[] | null = null;
  private cacheMaps = new Map<number, VisualSegment[]>();
  /** 视口首行（视觉行下标） */
  private offset = 0;
  /** 尾随模式（true = 内容更替贴尾） */
  private follow = true;
  /** 折宽与视口高实测（render / measure 回写——显式滚动的即时夹取依据） */
  private lastWidth = DEFAULT_WIDTH;
  /** 本帧实际折行宽（扣除滚动条占列后——writeSlice 与 visualMap 共用悬挂缩进钳制宽） */
  private lastFoldWidth = DEFAULT_WIDTH;
  private viewportHeight = DEFAULT_PAGE_SIZE;
  /** 量高帽（呈现场景自设上限；缺省全量——副屏 root 直收全屏 region。原「嵌入 Flex 布局」提法随组合子注销〔07 §4.1 2026-09-23 注销笔〕勘正） */
  private readonly maxHeight: number | undefined;
  /** 折行悬挂缩进档（消费位选开——折宽预算已扣 2 列，写出面续行前置空格） */
  private readonly hangingIndent: boolean;
  /** 行样式档 provider（消费位选开——命中行 writeSlice 整行着样式） */
  private readonly lineStyle: ((line: string) => Readonly<CellStyle> | undefined) | undefined;
  /** per-line 续行偏移 provider（R87——在场时取代 hangingIndent 档） */
  private readonly continuationIndent: ((line: number, foldWidth: number) => number) | undefined;
  /** 回退无续行重排的行集（R87——按折宽分槽；宽字素装不下的行，写出位零缩进） */
  private readonly refoldedLines = new Map<number, ReadonlySet<number>>();
  /** 滚动通知（装配层接重绘请求） */
  onScroll?: () => void;

  constructor(options: ScrollViewOptions = {}) {
    this.maxHeight = options.maxHeight;
    this.hangingIndent = options.hangingIndent ?? false;
    this.lineStyle = options.lineStyle;
    this.continuationIndent = options.continuationIndent;
  }

  /* ---------------- 数据面 ---------------- */

  /** 行集整体替换（回看器快照档——新事件不追加、整档重设） */
  setLines(lines: string[]): void {
    this.lines = lines;
    this.cacheLines = null; // 缓存失效（引用比对落空即整缓存弃）
    if (this.follow) {
      this.offset = Number.MAX_SAFE_INTEGER; // 尾随贴尾
      this.clampNow(); // 即时夹到视觉底
    }
  }

  /* ---------------- 滚动控制面 ---------------- */

  /** 绝对滚动（视觉行下标——越界即时夹取） */
  scrollTo(viewportRow: number): void {
    this.applyOffset(viewportRow);
  }

  /** 相对滚动（负向上 / 正向下；0 无动作） */
  scrollBy(delta: number): void {
    if (delta !== 0) this.applyOffset(this.offset + delta);
  }

  /** 滚到顶部（破随） */
  scrollToTop(): void {
    this.applyOffset(0);
  }

  /** 滚到底部（复随） */
  scrollToEnd(): void {
    this.applyOffset(Number.MAX_SAFE_INTEGER);
  }

  /**
   * 滚到逻辑行定位处（件 8 回看器搜索跳转消费）：定位处所在视觉行对齐视口顶
   * （col 缺省 = 行首）；两遍折叠同 render 判溢出（溢出档折宽与呈现一致——
   * 跳转落点不因滚动条让列错行）。显式滚动路——破随（applyOffset 同律）。
   */
  scrollToLine(line: number, col = 0): void {
    let map = this.visualMap(this.lastWidth, false);
    if (map.length > this.viewportHeight) map = this.visualMap(this.lastWidth, true);
    // 定位处所在视觉行（col 落段判定——与 findVisualLineAt 同规则的本体内联）
    const vi = findVisualLineAt(map, line, col);
    this.applyOffset(vi);
  }

  /** 视口首行（夹取后的观测值） */
  get scrollOffset(): number {
    return this.offset;
  }

  /** 尾随态（回看器判断是否在追新） */
  get isFollowing(): boolean {
    return this.follow;
  }

  /**
   * 滚动位置读数（挖掘 31 轮 [5]——codex pager 底铬读数形）：呈现口径
   * maxOffset 上的百分比（0-100 整数）；未溢出返 null（无滚动即无位置可读
   * ——读数只在可滚面出现）。maxOffset 两遍折叠同 clampNow 呈现口径律
   * （挖掘 26 轮 [1]——溢出档让列折宽，全宽口径在 CJK 恰满宽行时低一档）。
   * 契约：render 之后读（渲染期几何实测回写后——消费位全在 super.render
   * 之后的底铬渲染段，天然满足）。
   */
  scrollPercent(): number | null {
    let map = this.visualMap(this.lastWidth, false);
    if (map.length > this.viewportHeight) map = this.visualMap(this.lastWidth, true);
    const maxOffset = Math.max(0, map.length - this.viewportHeight);
    if (maxOffset === 0) return null;
    return Math.round((Math.min(this.offset, maxOffset) / maxOffset) * 100);
  }

  /* ---------------- 渲染协商 ---------------- */

  /** 量高：视觉行数夹 maxHeight（缺省全量——副屏 root 场景不经本路） */
  measure(width: number): number {
    this.lastWidth = width;
    const map = this.visualMap(width, false);
    const cap = this.maxHeight ?? map.length;
    if (map.length <= cap) return map.length;
    // 溢出预判：滚动条让列重折后行数只多不少——以折后行数夹帽（量高即承诺，不超卖）
    return Math.min(this.visualMap(width, true).length, cap);
  }

  /** 落位渲染：折行判溢出 → 夹取自愈 → 正文 → 滚动条（溢出才显） */
  render(buffer: CellBuffer, region: Region): void {
    if (region.width <= 1 || region.height <= 0) return; // 一列给内容都不够——防御位
    this.lastWidth = region.width;
    this.viewportHeight = region.height;
    // 两遍折叠：全宽判溢出 → 溢出让一列重折（分槽缓存免抖动）
    let map = this.visualMap(region.width, false);
    const reservesBar = map.length > region.height;
    if (reservesBar) map = this.visualMap(region.width, true);
    this.lastFoldWidth = Math.max(1, region.width - (reservesBar ? 1 : 0));
    // follow 物化：尾随态贴真尾后再夹取（防御 setLines 时几何缺省值的贴尾失真
    // ——批 10f-4 回看器开屏场景：构造期 clampNow 用缺省页高，首帧真几何才对齐）
    if (this.follow) this.offset = Number.MAX_SAFE_INTEGER;
    this.clampOffset(map, region.height);
    // 正文（视口内视觉行——切片写出经 writeSlice 单点，子类覆写带样式）
    const end = Math.min(map.length, this.offset + region.height);
    for (let vi = this.offset; vi < end; vi++) {
      const seg = map[vi]!;
      this.writeSlice(buffer, region, vi - this.offset, seg);
    }
    // 滚动条（溢出才显——右列 thumb 段按比例）
    if (reservesBar) this.drawScrollbar(buffer, region, map.length);
  }

  /**
   * 视口切片写出（批 10f-4 件 8 回看器接缝）：基类裸文本直写；子类覆写按
   * 带样式行渲染（样式段 + 匹配高亮）——折叠与偏移算术恒归本件，样式呈现
   * 归子类（零第二滚动引擎）。
   *
   * 界面美化役 2026-10-01 美学批两可选档在基类消费：悬挂缩进档（续行段
   * startCol>0 前置 2 空格——折宽预算已扣即不出视口）+ 行样式档
   * （provider 命中整行着样式——子类覆写自理样式者不受扰；V-3 注⑨ weakRule
   * 取色链经此承接）。
   */
  protected writeSlice(buffer: CellBuffer, region: Region, displayRow: number, seg: VisualSegment): void {
    const line = this.lines[seg.line] ?? '';
    const text = line.slice(seg.startCol, seg.startCol + seg.length);
    // 悬挂缩进：续行段（startCol>0）前置钳制宽空格——与 visualMap 共用 continuationColsOf
    //（须修 #9：极窄宽 width=2 时钳为 1、foldWidth≤1 时退 0，防续行正文越出 region 被静默吞掉；
    // R87：per-line 档在场时取该行偏移——值列对齐续行）
    const indentCols = seg.startCol > 0 ? this.continuationColsOf(seg.line, this.lastFoldWidth) : 0;
    const indent = indentCols > 0 ? ' '.repeat(indentCols) : '';
    // 行样式档：provider 按逻辑行判（全段一致——非按视觉段），未命中裸文本
    const style = this.lineStyle?.(line);
    if (indent) buffer.writeText(region.row + displayRow, region.col, indent);
    buffer.writeText(region.row + displayRow, region.col + indentCols, text, style);
  }

  /* ---------------- 输入事件 ---------------- */

  /**
   * 输入消费（R157——2026-12-03 TUI 对标 Codex 批 3a，codex PagerKeymap
   * keymap.rs:2159-2181 单源 keys/list-nav.ts）：
   * - mouse：滚轮 ±3 视觉行（其余归上层）；
   * - text：kitty 轨裸 j / k 单行、space 翻页下（其余字母不消费归上层）；
   * - key（press / repeat）：↑↓ / j k 单行、PgUp / shift+space / ctrl+b 上翻页、
   *   PgDn / space / ctrl+f 下翻页、ctrl+u / ctrl+d 半页（floor((高+1)/2)）、
   *   Home / End 首尾（close 归各 viewer 自持收屏路）。
   */
  handleEvent(event: InputEvent): boolean {
    if (event.kind === 'mouse') {
      // 滚轮消费路（mu-2）：wheel 无 release 相（终端不报——press 一相到达）；
      // 修饰位照常滚动——shift/ctrl+轮在终端侧多已截留改道（水平滚/缩放），
      // SGR 报文到达即按垂直滚消费。走 scrollBy 显式滚动路（复随判据同键盘）
      if (event.phase !== 'press') return false;
      if (event.button === 'wheel-up') {
        this.scrollBy(-WHEEL_LINES);
        return true;
      }
      if (event.button === 'wheel-down') {
        this.scrollBy(WHEEL_LINES);
        return true;
      }
      return false; // 非滚轮鼠标相归上层（子类选区路）
    }
    if (event.kind === 'text') {
      // kitty disambiguate 轨纯键打字走 text 事件：j / k 单行、空格下翻页
      if (event.text === 'k') {
        this.scrollBy(-1);
        return true;
      }
      if (event.text === 'j') {
        this.scrollBy(1);
        return true;
      }
      if (event.text === ' ') {
        this.scrollBy(this.viewportHeight);
        return true;
      }
      return false;
    }
    if (event.kind !== 'key') return false;
    if (event.phase === 'release') return false;
    const action = pagerActionOf(event);
    if (action === null || action === 'close') return false;
    const halfPage = Math.max(1, Math.floor((this.viewportHeight + 1) / 2));
    switch (action) {
      case 'scroll-up':
        this.scrollBy(-1);
        break;
      case 'scroll-down':
        this.scrollBy(1);
        break;
      case 'page-up':
        this.scrollBy(-this.viewportHeight);
        break;
      case 'page-down':
        this.scrollBy(this.viewportHeight);
        break;
      case 'half-page-up':
        this.scrollBy(-halfPage);
        break;
      case 'half-page-down':
        this.scrollBy(halfPage);
        break;
      case 'jump-top':
        this.scrollToTop();
        break;
      case 'jump-bottom':
        this.scrollToEnd();
        break;
    }
    return true;
  }

  /* ---------------- 内部算术 ---------------- */

  /** 视口几何观测（子类屏幕坐标反查用——render/measure 实测回写值） */
  protected get viewportGeometry(): { width: number; height: number } {
    return { width: this.lastWidth, height: this.viewportHeight };
  }

  /**
   * 视口内显示行 → 视觉段反查（mu-2 子类接缝：屏幕坐标 → 逻辑位的折叠映射
   * 半场——与 render 两遍折叠同判溢出同分槽缓存，零第二映射；界外返 null）。
   */
  protected segmentAt(displayRow: number): VisualSegment | null {
    let map = this.visualMap(this.lastWidth, false);
    if (map.length > this.viewportHeight) map = this.visualMap(this.lastWidth, true);
    return map[this.offset + displayRow] ?? null;
  }

  /** 滚动条列命中判（溢出让列时末列——07 件 8「视口外命中零动作」的判据位） */
  protected hitScrollbar(col: number): boolean {
    const map = this.visualMap(this.lastWidth, false);
    return map.length > this.viewportHeight && col === this.lastWidth - 1;
  }

  /**
   * 续行缩进列数（单源钳制——writeSlice 与 visualMap 共用：极窄宽留至少 1 列正文，
   * foldWidth ≤ 1 退 0）：per-line 档（R87）在场取该行偏移（负值钳 0）；否则
   * 悬挂缩进档常量 2。
   */
  private continuationColsOf(line: number, foldWidth: number): number {
    if (this.continuationIndent !== undefined) {
      if (this.refoldedLines.get(foldWidth)?.has(line)) return 0; // 已回退无续行重排的行
      return Math.min(Math.max(0, this.continuationIndent(line, foldWidth)), Math.max(0, foldWidth - 1));
    }
    if (!this.hangingIndent) return 0;
    return Math.min(HANGING_INDENT_COLS, Math.max(0, foldWidth - 1));
  }

  /**
   * per-line 续行偏移折叠（R87）：逐逻辑行取偏移折行（段 line 号回填——单行
   * 折叠产物 line 恒 0）；宽字素在缩进后装不下（任一段超折宽）→ 该行回退无
   * 续行重排（对标来源 card.rs:968-976）。
   */
  private buildPerLineIndentMap(foldWidth: number): VisualSegment[] {
    const out: VisualSegment[] = [];
    const refolded = new Set<number>();
    this.lines.forEach((line, index) => {
      const indent =
        this.refoldedLines.get(foldWidth)?.has(index) === true
          ? 0
          : Math.min(Math.max(0, this.continuationIndent!(index, foldWidth)), Math.max(0, foldWidth - 1));
      let segments = buildVisualLineMap([line], foldWidth, indent > 0 ? { subsequentIndent: indent } : undefined);
      // 续段可用宽 = 折宽 − 缩进：宽字素在缩进后装不下（续段超可用宽）→ 回退无续行重排
      if (indent > 0 && segments.some((segment) => segment.startCol > 0 && segment.width > foldWidth - indent)) {
        segments = buildVisualLineMap([line], foldWidth);
        refolded.add(index);
      }
      for (const segment of segments) out.push({ ...segment, line: index });
    });
    this.refoldedLines.set(foldWidth, refolded);
    return out;
  }

  /**
   * 逻辑行续段缩进列数（子类覆写 writeSlice 的写出同源——R87：per-line 档钳制值，
   * 折宽 = 本帧实测折宽；基类 writeSlice 同一算式）
   */
  protected continuationColsOfLine(line: number): number {
    return this.continuationColsOf(line, this.lastFoldWidth);
  }

  /** 折叠缓存取（行集引用 + 折宽双键——分槽并存） */
  private visualMap(width: number, reserveBar: boolean): VisualSegment[] {
    // 折宽预算：滚动条让列（悬挂缩进不再扣首段折宽——续段由 foldLine subsequentIndent
    // 原语按钳制宽折、写出位前补同宽空格）
    const foldWidth = Math.max(1, width - (reserveBar ? 1 : 0));
    if (this.cacheLines !== this.lines) {
      this.cacheLines = this.lines;
      this.cacheMaps.clear();
      this.refoldedLines.clear(); // 回退行集随缓存同失效
    }
    let map = this.cacheMaps.get(foldWidth);
    if (map === undefined) {
      map =
        this.continuationIndent !== undefined
          ? this.buildPerLineIndentMap(foldWidth) // R87：per-line 档（取代悬挂缩进档）
          : buildVisualLineMap(
              this.lines,
              foldWidth,
              this.continuationColsOf(0, foldWidth) > 0
                ? { subsequentIndent: this.continuationColsOf(0, foldWidth) }
                : undefined,
            );
      this.cacheMaps.set(foldWidth, map);
    }
    return map;
  }

  /** 以呈现口径即时夹取（显式滚动 / 尾随贴尾的收口路——渲染后缓存命中零成本） */
  private clampNow(): void {
    // 两遍折叠同 render/scrollToLine 判溢出（挖掘 26 轮 [1]）：maxOffset 须按
    // 溢出档让列折宽的呈现口径算——全宽口径在两档折行数分歧（CJK 恰满宽行等）
    // 时低夹一档，带内偏移经显式滚动不可达（↑ 视觉无效 + 错误复随跳底 +
    // scrollToLine 带内落点被夹回贴尾脱屏）
    let map = this.visualMap(this.lastWidth, false);
    if (map.length > this.viewportHeight) map = this.visualMap(this.lastWidth, true);
    this.clampOffset(map, this.viewportHeight);
  }

  /** 偏移夹取（内容短于视口归零）+ 复随判据（到底即复随；破随只在显式滚动） */
  private clampOffset(map: VisualSegment[], viewportHeight: number): void {
    const maxOffset = Math.max(0, map.length - viewportHeight);
    this.offset = Math.min(Math.max(0, this.offset), maxOffset);
    if (this.offset >= maxOffset) this.follow = true;
  }

  /** 显式滚动统一路（先破随后即时夹取——夹到底自然复随） */
  private applyOffset(next: number): void {
    this.follow = false;
    this.offset = Math.max(0, next);
    this.clampNow();
    this.onScroll?.();
  }

  /** 滚动条：右列 thumb 段（size 按比例、start 按偏移比例） */
  private drawScrollbar(buffer: CellBuffer, region: Region, totalLines: number): void {
    const h = region.height;
    const maxOffset = Math.max(0, totalLines - h);
    if (maxOffset === 0) return; // 防御位（溢出判据已排除——双保险）
    const thumbSize = Math.max(1, Math.floor((h * h) / totalLines));
    const thumbStart = Math.round((this.offset / maxOffset) * (h - thumbSize));
    const col = region.col + region.width - 1;
    for (let r = 0; r < thumbSize; r++) {
      buffer.setCell(region.row + thumbStart + r, col, THUMB, SCROLLBAR_STYLE);
    }
  }
}
