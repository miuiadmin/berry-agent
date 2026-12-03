/**
 * /model 模型选择器副屏件（2026-09-30 UX 对标批 ux-4——TUI 本地拦截族）：
 * ThinkingPicker 形选择器 + provider 分组头 + 打字过滤。
 *
 * - **条目 = 装配位注入快照**（2026-10-16 ux-4 翻档：凭证就绪过滤宇宙——装配
 *   位过滤后注入纯数据行，本件不 import llm；清单单源 = ctrl+p 循环同一读面；
 *   可选 notice 指路行 + 底行逃生口段随过滤宇宙同注入）；
 * - **provider 分组头**（dim 行——opencode/zcode 分组先例；组头不可停光标）；
 * - **当前模型 ● 标记**（光标 › 与当前 ● 两记分立——ThinkingPicker 同律）；
 * - **打字过滤**（query 子串匹配 spec 即时过滤——pi/opencode/codex 面板先例；
 *   过滤词呈现于底行 + backspace 删词；过滤后分组头随条目重算）；
 * - **选定先收副屏再回调**（件族同序律）：onSelect 收 spec 全形——setModel +
 *   回执 + footer 活写全归装配闭包，本件零边外面；
 * - **退出键面**：q/Esc 退出（kitty text 'q' 双轨）、Ctrl+C 退出选择器回原
 *   会话（R26 选择器族——不打断在飞 run；恒退出——过滤态不逐层退）、
 *   Ctrl+D 退出进程（先收副屏再转退出柄）——副屏键面件族律。
 */
import type { CellBuffer, CellStyle, InputEvent, Region } from '../../engine/index.js';
import { fitLine, fitRowSegments } from '../row-segments.js';
import type { OverlayContent } from '../overlay/overlay.js';
import { hintLine } from '../keys/hint.js';
import { listActionOf } from '../keys/list-nav.js';
import {
  activeRowStyleOf,
  activeSecondaryStyleOf,
  CURSOR_MARK,
  fitIndicatorViewport,
  headStyleOf,
  moreHint,
  paintSelectionRow,
  PICKER_HEAD_MARK,
  stepCursorWrap,
} from './panel-chrome.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import { DIM_STYLE } from '../../engine/index.js';

/** 模型条目（装配位从 llmRuntime 目录合成——本件不 import llm） */
export interface ModelPickEntry {
  /** 全形 spec（`provider/model`——onSelect 原样回传；ctrl+p 宇宙同一串） */
  readonly spec: string;
  /** provider id（分组头判据——条目按装配序已排，同 provider 连续） */
  readonly provider: string;
  /** model 裸 id（行呈现右段） */
  readonly model: string;
}

/** 模型选择器装配选项 */
export interface ModelPickerOptions {
  /** 条目快照（装配序——本件原样呈现；过滤只在屏内视图不重排底单） */
  readonly entries: readonly ModelPickEntry[];
  /** 当前模型 spec（● 标记判据；undefined = 诚实无锚） */
  readonly current: string | undefined;
  /** 选定回调（spec 全形——先收副屏再回调；setModel/回执/footer 归装配闭包） */
  readonly onSelect: (spec: string) => void;
  readonly sessionId: string;
  readonly onExit: () => void;
  /**
   * 打断柄——R26 选择器族 ctrl+c 改退出选择器（2026-12-02 TUI 对标 Codex 批）后本
   * 键面不再消费（保留供装配面零改接线；待后续批统一摘除死注入位）。
   */
  readonly onInterrupt?: (sessionId: string) => void;
  readonly onQuit?: () => void;
  /**
   * 主题（界面美化役 2026-10-01 美学批——头行 accent 着色注入位）：测试装配
   * 缺省 DEFAULT_THEME；主会话装配位已接线（tui-backend theme: this.theme）。
   */
  readonly theme?: ResolvedTheme;
  /**
   * 过滤宇宙指路（可选——2026-10-16 ux-4 翻档落码件 A，装配位注入纯文案、
   * 本件不 import host 保 DAG）：在场时两效——头部 dim 指路行（头行之下、
   * 条目区之上，ux-4 钦定词面「仅显示已配置渠道的模型——/setup 添加渠道」）
   * + 底行逃生口段（BERRY_AGENT_MODEL 可设全量——codex -m 同构；notice 缺席
   * 时底行与量高零改动——既有装配零扰动）。恒显档（可发现性优先——pi 先例）。
   */
  readonly notice?: string;
}

/** 提示行样式（dim） */
const HINT_STYLE: Readonly<CellStyle> = DIM_STYLE;
/** 分组头样式（dim——provider 域名行） */
const HEAD_STYLE: Readonly<CellStyle> = DIM_STYLE;
/** 当前模型标记 */
const CURRENT_MARK = '●';
/** 滚轮单步行数（ScrollView WHEEL_LINES 同值——件族面） */
const WHEEL_LINES = 3;

/** 渲染行（视口展开形：组头行不可停光标、条目行可停） */
type RowLine = { readonly type: 'head'; readonly label: string } | { readonly type: 'item'; readonly index: number };

/** key 事件窄化 */
function asKey(event: InputEvent): (InputEvent & { kind: 'key' }) | null {
  return event.kind === 'key' ? (event as InputEvent & { kind: 'key' }) : null;
}

/** 无修饰命名键判 */
function isPlainKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/**
 * 模型选择器内容件（OverlayContent——副屏 root 直收全屏 region；自持光标、
 * 视口窗口与过滤词）。快照档——构造后条目底单静态，过滤只在屏内视图。
 */
export class ModelPicker implements OverlayContent {
  private readonly entries: readonly ModelPickEntry[];
  private readonly current: string | undefined;
  private readonly onSelect: (spec: string) => void;
  private readonly onExit: () => void;
  private readonly onQuit: (() => void) | undefined;
  /** 过滤词（空串 = 全量；子串匹配 spec 不区分大小写） */
  private query = '';
  /** 光标位（**过滤后条目集**的下标——过滤重算时夹取） */
  private cursor = 0;
  /** 视口首行（光标驱动夹取） */
  private offset = 0;
  /** 视口高实测（render 回写——翻页幅依据） */
  private viewportHeight = 1;
  /** 退出闭锁（选定与取消两路共闭——竞发防御位） */
  private exited = false;
  /** 头行 accent 派生样式（theme 注入位——缺省 DEFAULT_THEME） */
  private readonly panelHeadStyle: Readonly<CellStyle>;
  /**
   * 在选行整行主段样式（panel-chrome activeRowStyleOf 单源——R29/spec-14 翻档：
   * selectionBg 在场 = bg 填充 + fg 可读色 + bold；缺席回退 inverse + bold）。
   */
  private readonly activeRowStyle: Readonly<CellStyle>;
  /** 在选行右段辅助段样式（activeSecondaryStyleOf 单源——同底、去 dim、不 bold） */
  private readonly activeSecondaryStyle: Readonly<CellStyle>;
  /** 过滤宇宙指路（ux-4 翻档——缺省 undefined = 恒缺档零扰动） */
  private readonly notice: string | undefined;

  constructor(options: ModelPickerOptions) {
    this.entries = options.entries;
    this.current = options.current;
    this.onSelect = options.onSelect;
    this.onExit = options.onExit;
    this.onQuit = options.onQuit;
    this.panelHeadStyle = headStyleOf(options.theme ?? DEFAULT_THEME);
    this.activeRowStyle = activeRowStyleOf(options.theme ?? DEFAULT_THEME);
    this.activeSecondaryStyle = activeSecondaryStyleOf(options.theme ?? DEFAULT_THEME);
    this.notice = options.notice;
  }

  /** 过滤后条目集（query 空 = 全量；装配序保持） */
  private filtered(): readonly ModelPickEntry[] {
    if (this.query === '') return this.entries;
    const q = this.query.toLowerCase();
    return this.entries.filter((entry) => entry.spec.toLowerCase().includes(q));
  }

  /** 视口展开行集：provider 分组头 + 条目行（同 provider 连续——头行只出组首） */
  private rows(items: readonly ModelPickEntry[]): readonly RowLine[] {
    const rows: RowLine[] = [];
    let lastProvider: string | undefined;
    for (let i = 0; i < items.length; i++) {
      const entry = items[i]!;
      if (entry.provider !== lastProvider) {
        rows.push({ type: 'head', label: `── ${entry.provider} ──` });
        lastProvider = entry.provider;
      }
      rows.push({ type: 'item', index: i });
    }
    return rows;
  }

  /** 量高：头行 + 指路行（notice 在场时）+ 全量展开行数（过滤后行少底部留白——measure 快照形）+ 底行 */
  measure(width: number): number {
    void width;
    return 1 + (this.notice !== undefined ? 1 : 0) + Math.max(1, this.rows(this.entries).length) + 1;
  }

  /** 落位：头行 → 指路行（可选）→ 展开行视口（组头 dim / 条目 › ● spec · model 右段）→ 底行 */
  render(buffer: CellBuffer, region: Region): void {
    if (region.height < 2) return; // 防御位（极小终端）
    const items = this.filtered();
    const rows = this.rows(items);
    // 非条目行（头行/指路行/空匹配/组头/底行）fitLine … 收口（wf_3c8b00b8 组δ X-5
    // ——raw writeText 窄窗硬截断无提示的漏网面；条目行走 fitRowSegments 双段）；
    // 头行 accent 着色（界面美化役美学注④——词汇 ◆ 单源 panel-chrome）
    buffer.writeText(
      region.row,
      region.col,
      fitLine(
        `${PICKER_HEAD_MARK} 切换模型 · ${items.length} 个${this.query !== '' ? '（过滤中）' : ''}`,
        region.width,
      ),
      this.panelHeadStyle,
    );
    let contentRow = region.row + 1;
    // 指路行（ux-4 翻档——过滤宇宙说明，dim 恒显；窄窗 fitLine 同收口）
    if (this.notice !== undefined) {
      buffer.writeText(contentRow, region.col, fitLine(this.notice, region.width), HINT_STYLE);
      contentRow++;
    }
    // 守卫族语义（height=2 → 零内容行只头行+底行）：下限 0——旧 Math.max(1,·)
    // 在 height=2 强立 1 行内容，首内容行先写后又被底行覆写留残段
    const viewHeight = Math.max(0, region.height - 2 - (this.notice !== undefined ? 1 : 0));
    this.viewportHeight = viewHeight;
    this.clampOffset(rows.length);
    if (viewHeight > 0) {
      if (rows.length === 0) {
        buffer.writeText(
          contentRow,
          region.col,
          fitLine(`（无匹配「${this.query}」的模型）`, region.width),
          HINT_STYLE,
        );
      } else {
        // 界面美化役 2026-10-01 美学批（长清单滚动位置指示）：视口 ≥3 行且展开
        // 行集溢出才立——上/下方 dim 边行「↑/↓ N 更多」；预留行挤压后在选行
        // 跟随（指示行不遮在选行——组头占行，以光标条目展开行号判窗）。
        // 56 轮件 3 收编批：三行预留收窄窗收敛段收编 panel-chrome 共享段
        // fitIndicatorViewport（theme/session-picker 同构消费——件间不一致
        // 封堵）——cursor 参传光标条目展开行号（组头展开行空间同适）；本段
        // 收敛行为零变（既有指示测试为锁）
        const cursorRow = this.cursorRowOf(rows);
        const fit = fitIndicatorViewport(viewHeight, this.offset, cursorRow, rows.length);
        this.offset = fit.offset;
        const indicatorsOn = fit.on;
        const cap = fit.cap; // 展开行实占行数（扣除指示预留）
        let line = contentRow;
        if (indicatorsOn && this.offset > 0) {
          buffer.writeText(line, region.col, fitLine(moreHint('↑', this.offset), region.width), HINT_STYLE);
          line++;
        }
        for (let i = 0; i < cap; i++) {
          const index = this.offset + i;
          if (index >= rows.length) break;
          const row = rows[index]!;
          if (row.type === 'head') {
            buffer.writeText(line, region.col, fitLine(row.label, region.width), HEAD_STYLE);
          } else {
            this.renderItemRow(buffer, line, region.col, region.width, items[row.index]!, row.index === this.cursor);
          }
          line++;
        }
        if (indicatorsOn) {
          const below = rows.length - (this.offset + cap);
          if (below > 0) {
            buffer.writeText(line, region.col, fitLine(moreHint('↓', below), region.width), HINT_STYLE);
          }
        }
      }
    }
    // 底行：键路提示 + 过滤词呈现（过滤面在屏可感知）。过滤态换简化提示——
    // 过滤词是首要信息（全量态长提示 + 过滤词会挤爆窄屏行宽）；notice 在场
    // （ux-4 翻档）全量态追加逃生口段并收缩选定段（回退语已在切换回执单载
    // ——底行宽度预算让位指路；键名段居前，窄窗 … 收口不伤键名）
    if (this.query !== '') {
      buffer.writeText(
        region.row + region.height - 1,
        region.col,
        fitLine(
          `过滤：${this.query}_ · ` + hintLine('↑↓ 移动', 'enter 选定', 'backspace 删词', 'esc 返回', 'ctrl+c 返回'),
          region.width,
        ),
        HINT_STYLE,
      );
    } else if (this.notice !== undefined) {
      buffer.writeText(
        region.row + region.height - 1,
        region.col,
        fitLine(
          // ctrl+c 返回段居末（R26）——窄窗 fitLine 尾段让位序不伤逃生口段
          hintLine('↑↓ 移动', 'enter 选定', '打字过滤', 'q/esc 返回', 'BERRY_AGENT_MODEL 可设全量', 'ctrl+c 返回'),
          region.width,
        ),
        HINT_STYLE,
      );
    } else {
      buffer.writeText(
        region.row + region.height - 1,
        region.col,
        fitLine(
          hintLine('↑↓ 移动', 'enter 选定（下一轮对话起生效）', '打字过滤', 'q/esc 返回', 'ctrl+c 返回'),
          region.width,
        ),
        HINT_STYLE,
      );
    }
  }

  /** 条目行落位：左段（光标 + 当前标记 + spec）+ 右段（model 裸名）右对齐 */
  private renderItemRow(
    buffer: CellBuffer,
    row: number,
    col: number,
    width: number,
    entry: ModelPickEntry,
    isCursor: boolean,
  ): void {
    const prefix = isCursor ? `${CURSOR_MARK} ` : '  ';
    const mark = this.current !== undefined && entry.spec === this.current ? `${CURRENT_MARK} ` : '  ';
    const left = `${prefix}${mark}${entry.spec}`;
    const fit = fitRowSegments(left, entry.model, width);
    // 在选行填充形（R29/spec-14 翻档——07 §4.1 L196 spec-14 翻档注）：先整行铺选中
    // 底（到右缘——截断行尾段亦补齐），再写段——左段主样式、右段辅助段次级段样式
    //（同底、去 dim、不 bold；「全 spans 覆写为 accent」自 R-9 形退役）；› 光标符保留
    const active = isCursor ? this.activeRowStyle : undefined;
    if (isCursor) paintSelectionRow(buffer, row, col, width, this.activeRowStyle);
    buffer.writeText(row, col, fit.left, active);
    if (fit.rightWidth > 0) {
      buffer.writeText(row, col + width - fit.rightWidth, fit.right, isCursor ? this.activeSecondaryStyle : HINT_STYLE);
    }
  }

  /** 事件分发（副屏内容终局消费）：滚轮 → Ctrl+C/Ctrl+D 补丁 → 移动/选定/取消 → 打字过滤 */
  handleEvent(event: InputEvent): boolean {
    if (this.exited) return true; // 闭锁后终局吞
    if (event.kind === 'mouse') {
      if (event.phase === 'press' && (event.button === 'wheel-up' || event.button === 'wheel-down')) {
        if (this.filtered().length > 0) {
          this.moveCursor(event.button === 'wheel-up' ? -WHEEL_LINES : WHEEL_LINES);
        }
        return true;
      }
      return true; // 非滚轮鼠标相零动作吞（模态独占）
    }
    const k = asKey(event);
    if (k !== null && k.phase !== 'release') {
      // Ctrl+C = 退出选择器回原会话、不打断在飞 run（R26 选择器族——2026-12-02 TUI 对标
      // Codex 批，07 §4.1 L283 翻档注；codex resume_picker.rs:1669-1676 Ctrl+C → Exit
      // / app/session_picker.rs:123-128 Exit 仅续接不退进程）：打断仍归主屏 ctrl+c——
      // onInterrupt 自此不在本键面消费（柄保留供装配面兼容）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'c') {
        this.exit();
        return true;
      }
      // Ctrl+D = 退出进程（先收副屏再转退出柄——件族同律）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'd') {
        this.exit();
        this.onQuit?.();
        return true;
      }
      const items = this.filtered();
      if (items.length > 0) {
        // 可搜索面：裸 j/k 留给下方打字过滤，仅方向/翻页与 ctrl 导航键走 listActionOf（R157）
        const nav = k.ctrl || k.key.length > 1 ? listActionOf(k) : null;
        if (nav === 'move-up') {
          this.moveCursor(-1);
          return true;
        }
        if (nav === 'move-down') {
          this.moveCursor(1);
          return true;
        }
        if (nav === 'page-up') {
          this.moveCursor(-this.viewportHeight);
          return true;
        }
        if (nav === 'page-down') {
          this.moveCursor(this.viewportHeight);
          return true;
        }
        if (isPlainKey(k, 'home')) {
          this.cursor = 0;
          this.clampOffset(this.rows(items).length);
          return true;
        }
        if (isPlainKey(k, 'end')) {
          this.cursor = items.length - 1;
          this.clampOffset(this.rows(items).length);
          return true;
        }
        if (isPlainKey(k, 'enter')) {
          const chosen = items[this.cursor]!.spec;
          this.exit(); // 先收副屏再选定（setModel/回执归装配闭包）
          this.onSelect(chosen);
          return true;
        }
      }
      if (isPlainKey(k, 'escape')) {
        this.exit();
        return true;
      }
      if (isPlainKey(k, 'backspace')) {
        // 过滤词删尾（空词零动作——浏览位不动：光标保持。修前空词仍强拉
        // cursor=0，与「空词零动作」契约矛盾——rewind-picker 同族修，挖掘 34 轮）
        if (this.query === '') return true;
        this.query = this.query.slice(0, -1);
        this.cursor = 0; // 过滤集重算——光标归首防越界
        this.clampOffset(this.rows(this.filtered()).length);
        return true;
      }
      // legacy 轨打字（kitty 轨走 text 事件——双轨同收）；q 在无过滤词时是退出
      // 捷键（ThinkingPicker 同律），有过滤词时 q 入过滤词（打字面优先）
      const ch = plainChar(k);
      if (ch !== null) {
        this.typeFilter(ch);
        return true;
      }
      return true; // 未消费键终局吞（模态独占）
    }
    if (event.kind === 'paste') {
      // 粘贴轨（引擎 2004 常开——真终端粘贴走 paste kind 而非 text chunk；
      // 挖掘 34 轮接线：修前 paste 落终局吞使过滤面在 bracketed paste 终端
      // 收不到粘贴词——rewind-picker 同族修）：全串入词（剥换行——单行过滤
      // 词无换行语义，向导单行件同律）
      this.appendQuery(event.text.replace(/[\r\n]+/g, ''));
      return true;
    }
    if (event.kind === 'text') {
      const text = (event as InputEvent & { kind: 'text'; text: string }).text;
      // kitty text 轨：单字符走 q 捷键盘查（件族同律）；多字符 chunk 全串
      // 入词（rewind-picker appendQuery 同族先例——CJK 直收与引擎「同 chunk
      // 连续可打印游程合并」粒度下多字符是常态，修前静默吞使过滤面形同虚设）
      if (text.length === 1) {
        this.typeFilter(text);
        return true;
      }
      if (text.length > 1) {
        this.appendQuery(text);
        return true;
      }
      return true;
    }
    return true;
  }

  /** 过滤词追加（无 q 特例——多字符 chunk 中段 q 不当退出） */
  private appendQuery(str: string): void {
    this.query += str;
    this.cursor = 0; // 过滤集重算——光标归首
    this.clampOffset(this.rows(this.filtered()).length);
  }

  /** 打字入过滤词（q 特例：无过滤词时 = 退出——件族 q 捷键与过滤面共存律） */
  private typeFilter(ch: string): void {
    if (ch === 'q' && this.query === '') {
      this.exit();
      return;
    }
    this.appendQuery(ch);
  }

  /** 光标移动（单步环绕/大步夹取——挖掘 35 轮 B6 分立律；移动后光标行恒在窗内） */
  private moveCursor(delta: number): void {
    const items = this.filtered();
    this.cursor = stepCursorWrap(this.cursor, delta, items.length);
    this.clampOffset(this.rows(items).length);
  }

  /** 视口夹取：光标行恒在窗内 + 窗长条目行回拉（陈窗深 offset 防御） */
  private clampOffset(rowCount: number): void {
    const maxOffset = Math.max(0, rowCount - this.viewportHeight);
    if (this.offset > maxOffset) this.offset = maxOffset;
    // 光标条目行号（展开行集内）：光标前有组头行——行号 ≤ 展开下标。窗判定用
    // 展开行集：光标行号 = rows 中第 cursor 个 item 行的位置（cursorRowOf 单源
    // ——render 指示档同消费）
    const cursorRow = this.cursorRowOf(this.rows(this.filtered()));
    if (cursorRow < this.offset) this.offset = cursorRow;
    else if (cursorRow >= this.offset + this.viewportHeight) {
      this.offset = cursorRow - this.viewportHeight + 1;
    }
  }

  /** 光标条目在展开行集内的行号（组头占行——重扫取位；条目数小 O(n) 无妨） */
  private cursorRowOf(rows: readonly RowLine[]): number {
    let seen = 0;
    for (let i = 0; i < rows.length; i++) {
      if (rows[i]!.type === 'item') {
        if (seen === this.cursor) return i;
        seen++;
      }
    }
    return 0; // 防御位（空集/光标越界——过滤重算已归首）
  }

  /** 退出（闭锁——选定与取消单次收口） */
  private exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.onExit?.();
  }
}

/** legacy key 轨可打印字符提取（无修饰单字符——kitty text 轨之外的老终端轨） */
function plainChar(e: InputEvent & { kind: 'key' }): string | null {
  if (e.ctrl || e.alt || e.meta) return null;
  if (e.key.length !== 1) return null;
  return e.key;
}
