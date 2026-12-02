/**
 * 补全弹层件（07 §4.1 引擎节件 6（组件与呈现装配件））：候选列表浮层——按多行输入件
 * 坐标定位（定位由主屏固定区槽位装配承载——fixed-budget 弹层槽；弹出位 =
 * 编辑器下方〔2026-10-10 Codex 样式复刻批翻档——段序见 renderFixed〕；锚定注册表
 * 形已判死路清除〔fx2-D〕；本件是纯内容——只画列表）。
 *
 * - 结果落位驱动：R6 批 10j 异步形——backend 持防抖调度器（AutocompleteCompleter），
 *   onResult 回调调 applyResult 注入（null 收层不显；空条目弹「无匹配」
 *   空态行——2026-10-04 空态反馈批，键面见 handleEvent 空态注）；候选窗口
 *   8 行帽（弹层族一致律——2026-10-10 Codex 样式复刻批 10→8）+ 高亮跟随滚动；
 * - 观感（2026-12-02 TUI 对标 Codex 批 R29/spec-34 翻档——07 §4.1 L211 补全弹层
 *   观感定值注）：选中行 = `› ` 沟槽（未选中行 2 空格缩进维持）+ 填充形选中
 *   （selectionBg 键在场 = 整行 bg 蓝填充 + fg 其上可读色 + bold；背景未知 /
 *   16 档回退 inverse + bold——codex tui/src/bottom_pane/command_popup.rs:237-245
 *   `› ` / `  ` 前缀 + tui/src/style/contrast.rs:35-78 selection_style）；选中行
 *   desc 段走次级段样式（同底、去 dim、不 bold——次级描述段维持其字重）；
 *   未选中行命中字符 per-char bold（挖掘 29 轮批 C 件 a 挂账兑现——(label, query)
 *   fuzzy 单源现算游程；空 query/无命中/截断形诚实零 bold）；空态行
 *   dim + italic（accent 空态档退役）；desc 列对齐制——起列 = 全集条目
 *   max(label 显示宽) + 2（全集基准滚动不挪列；右对齐制退役）、段右界帽
 *   ≤ 区域宽 70%、desc 段 dim（选中行改走次级段样式）；样式单源 panel-chrome
 *   activeRowStyleOf / activeSecondaryStyleOf / paintSelectionRow；
 * - 键面：↑/↓ 循环换高亮、enter/tab 应用、escape 关本轮（后续输入再发新查
 *   重开；**escape 粘滞**——件 A〔挖掘 46 轮〕：被拒 token 身份记忆，同
 *   token 后续交付续关不重开、token 变更或消失断链清忆；关层回调
 *   onDismiss——backend 撤防抖窗作废在途，堵迟到 fire 重开
 *   闪回——2026-09-20 TUI 视觉品质战役·组 2）；其余键不消费（穿透回
 *   Editor 继续输入——弹层随下次落位重算）；
 *   enter 的全量输入穿透律——token 已是高亮项全文时 enter 不消费（穿透提交，
 *   归编辑器——2026-09-13 真模型五轮实测定罪补；2026-10-02 尾空白容差——
 *   参数位铸造形 replacement 惯携尾空格，精确比对被差一击穿即吞提交键）、
 *   tab 恒应用（例外——R25 ① Tab 分职：选中项携 dispatchOnTab 位〔/skills〕
 *   时 Tab 不补全、代换成命令全文后即刻派发——onTabDispatch 回调宿主提交路）；
 *   **命令弹层 Enter = 补全并执行**（R38——2026-12-02 TUI 对标 Codex 批，07
 *   §4.1 L211 键面定形批注；对标 codex tui/src/bottom_pane/chat_composer/
 *   slash_input.rs:382-428 选中项即派发、scroll_state.rs:75-80 缺省选中首行）：
 *   结果路由为 command（命令名段）且有选中项时，enter 整 token 代换后回调
 *   onEnterDispatch——派发本体归宿主（backend 接线 editor.submit——提交帽 →
 *   blockedSubmission〔R06 未识别 / R27 任务门 / R36 只读闸〕→ 本地命令拦截 →
 *   dispatchCommand 与手敲命令同一条路由，三道门自动继承、弹层侧不另写门；
 *   被拒即草稿保留）。全量输入穿透律自此成为其特例（token 已是全文时 enter
 *   本就穿透执行）。Tab 维持只补全；参数 / 提及路 Enter 仍只应用（参数 Enter
 *   误提交防）。柄缺席 = 退化为应用补全（功能关）。
 * - **应用后记已关闭令牌身份**（R38——07 §4.1 L211 补全弹层条批注；对标 codex
 *   chat_composer.rs:2615-2650 dismiss_completed_prefixed_token）：applySelection
 *   代换前按「代换后行 + 光标落点」现算新 token 身份入 dismissed——代换触发的
 *   重查（同 token）续关不重开（修前：应用即隐后 onChange 重查立即重开显示
 *   自身——高频闪回），用户续打扩展 query（token 变更）即断链重开。三路由同律
 *   （命令路被门拒后草稿保留时亦不重开；提交清稿的 null 交付即清忆）。
 * - **提及路插入尾补分隔符**（R38 同批注；对标 codex chat_composer.rs:2578-2609
 *   advance_past_completion_separator）：mention 路代换时 replacement 未携尾空白
 *   且光标后（token 终点后的字符）非空白 → 尾补一个空格（光标落空格后——下一
 *   键入是新 token）；光标后已有空白分隔符则不补；replacement 自带尾空白视为
 *   已携分隔符。command / argument 路不辖（命令名级与参数级 replacement 铸造
 *   时自带尾空格——Wave 1a 冷读清偿）。**保留 `@路径` 前缀 = 有意分歧**
 *   （berry 模型侧无 codex 式提及预处理，`@` 是给模型的显式文件意图信号——架构
 *   硬约束；codex 代换为裸路径、含空白加引号）。
 * - 陈旧窗守卫（R6 批 10j）：20ms 防抖窗内弹层可持上轮 result（输入已变更、
 *   新查未发），enter/tab 应用陈旧 replaceStart/End 会劈坏文本——应用前对拍
 *   光标 token 现区间，陈旧即收层穿透；
 * - 应用 = 整 token 代换（模型 replaceToken 原语——replacement 含触发前缀
 *   与引号形）；
 * - 类别呈现（R38——统一提及弹层三类来源：条目 kind 位在场 → 行尾右对齐类别
 *   标签〔文件 / 目录 / 技能 / 插件——对标 codex mentions_v2/candidate.rs:22-48
 *   MentionType 标签列〕，选中行标签走次级段样式、未选中 dim；次级说明位
 *   secondary〔父目录 / 描述〕与 detail 同列（desc 列对齐制不变——在场优先），
 *   右界同时受 70% 帽与标签列约束（标签前 … 收口）。弹出位（编辑器上方）归
 *   R29 回迁批，本件不动位置。
 */
import type { CellBuffer, CellStyle, InputEvent, Region, Renderable } from '../../engine/index.js';
import { ellipsize, splitGraphemes, stringWidth } from '../../engine/index.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import type { EditorModel } from '../editor/editor-model.js';
import type { AutocompleteItemKind, AutocompleteResult } from './provider.js';
import { subsequenceMatchRanges } from './fuzzy.js';
import { tokenAtCursor } from './token.js';
import { activeRowStyleOf, activeSecondaryStyleOf, CURSOR_MARK, paintSelectionRow } from '../panels/panel-chrome.js';

/** 弹层可见条目帽（弹层族一致律 8 行——超出窗口滚动跟随高亮） */
const MAX_VISIBLE_ITEMS = 8;

/** 未选中行首缩进（两空格——选中行同占 2 列的 `› ` 沟槽，列算不变） */
const ROW_INDENT = '  ';

/** 选中行首前缀（R29/spec-34：`› ` 沟槽——CURSOR_MARK 单源；未选中行 ROW_INDENT） */
const ACTIVE_PREFIX = `${CURSOR_MARK} `;

/** desc 段右界帽系数（≤ 区域宽 70%——desc 短说明位不霸屏） */
const DESC_RIGHT_RATIO = 0.7;

/** 空态行样式（dim + italic——「无匹配」弱反馈，accent 空态档已退役） */
const EMPTY_STYLE: Readonly<CellStyle> = Object.freeze({ dim: true, italic: true });

/** desc 段常态样式（dim——选中行改走 activeSecondaryStyle 次级段样式，render 分派） */
const DETAIL_STYLE: Readonly<CellStyle> = Object.freeze({ dim: true });

/** 命中字符样式（挖掘 29 轮批 C 件 a——未选中行 per-char bold，不着色：选中行整行填充档） */
const HIT_STYLE: Readonly<CellStyle> = Object.freeze({ bold: true });

/**
 * 类别标签文案（R38——统一提及弹层按类别呈现；四类皆 2 个 CJK 字 = 4 显示列，
 * 标签列宽恒定右对齐）。缺席 kind 位 = 无标签（命令族条目）。
 */
const KIND_LABELS: Readonly<Record<AutocompleteItemKind, string>> = Object.freeze({
  file: '文件',
  dir: '目录',
  skill: '技能',
  plugin: '插件',
});

/** 类别标签列宽（显示列——四类等宽，单源） */
const KIND_TAG_WIDTH = 4;

/** 弹层件：结果落位面 + 模型代换原语调用（provider 归 backend 调度器持有） */
export class AutocompletePopup implements Renderable {
  private result: AutocompleteResult | null = null;
  private activeIndex = 0;
  private windowStart = 0;
  private readonly model: EditorModel;
  /**
   * 被拒 token 身份（件 A——挖掘 46 轮）：escape 关本轮时捕获，同线同
   * 起点同全文三元组 = codex DismissedToken 的简化承载（berry token 行内
   * 单层，{line, start} 即 occurrence 实用代理；text 全文相等蕴含 query
   * 相等）。同 token 后续交付续关不重开；token 变更或消失（清空/换
   * token——含 null 交付路径对拍不匹）断链清忆归正常路径。
   */
  private dismissed: { readonly line: number; readonly start: number; readonly text: string } | null = null;
  /**
   * 选中行主段样式（panel-chrome activeRowStyleOf 单源——R29/spec-34 填充形 /
   * inverse 回退；setTheme 重建）
   */
  private activeStyle: Readonly<CellStyle> = activeRowStyleOf(DEFAULT_THEME);
  /**
   * 选中行次级段样式（desc 段——activeSecondaryStyleOf 单源：同底、去 dim、
   * 不 bold；setTheme 重建）
   */
  private activeSecondaryStyle: Readonly<CellStyle> = activeSecondaryStyleOf(DEFAULT_THEME);
  /**
   * escape 关层通知（2026-09-20 TUI 视觉品质战役·组 2）：popup 消费 escape
   * 关本轮时回调——backend 接线 autocompleteCompleter.cancel()（撤 20ms 防
   * 抖窗 + 在途作废），堵「关层后窗内迟到 fire 重开弹层」的建议框闪回
   * （kitty 轨 escape 即达即决，20ms 窗内已武装的查询会迟到落层）。仅
   * escape 路回调——enter 应用即隐属新轮编舞、陈旧守卫收层是穿透过渡，
   * 都不算「用户撤销本轮」。
   */
  onDismiss?: () => void;
  /**
   * Tab 即派发回调（R25 ① 例外——选中项携 dispatchOnTab 位：`/skills` 等命令
   * Tab 不补全、直接派发；对标 codex slash_input.rs:289-308 选中项即派发形）：
   * 弹层先整 token 代换成命令全文并收层，再回调——派发本体（提交路）归宿主
   * （backend 接线 editor.submit——入史 / 帽 / 本地命令族拦截单源）。仅 Tab 路
   * 回调；缺席 = 退化为普通应用补全（柄缺席 = 功能关）。
   */
  onTabDispatch?: () => void;
  /**
   * 命令弹层 Enter 即派发回调（R38——07 §4.1 L211 键面定形批注「命令弹层有选中
   * 项时 Enter = 补全并执行」；对标 codex slash_input.rs:382-428）：结果路由为
   * command 且有选中项时，弹层先整 token 代换并收层，再回调——派发本体（提交
   * 路）归宿主（backend 接线 editor.submit——与手敲命令同一条路由：提交帽 →
   * blockedSubmission〔R06 / R27 / R36〕→ 本地命令拦截 → dispatchCommand；被拒
   * 即草稿保留，弹层侧不另写门逻辑）。全量输入穿透（token 已是全文）不走本柄
   * ——enter 穿透回编辑器提交。缺席 = 退化为应用补全（柄缺席 = 功能关）。
   */
  onEnterDispatch?: () => void;

  constructor(model: EditorModel) {
    this.model = model;
  }

  /** 主题换装（OSC 11 probe 裁定后 backend 注入——选中形按主题派生样式重建） */
  setTheme(theme: ResolvedTheme): void {
    this.activeStyle = activeRowStyleOf(theme);
    this.activeSecondaryStyle = activeSecondaryStyleOf(theme);
  }

  /** 弹层在场态（无补全不显） */
  get visible(): boolean {
    return this.result !== null;
  }

  /** 高亮下标（测试观测面） */
  get activeItemIndex(): number {
    return this.activeIndex;
  }

  /** 结果落位（backend 防抖调度器 onResult 注入——无补全自然隐藏；高亮归零） */
  applyResult(result: AutocompleteResult | null): void {
    // 交付门双臂（件 A——挖掘 46 轮）：被拒身份在场时先判 token 现势——
    // 非 null 交付且光标 token 仍是被拒身份 → 丢弃交付（续关不闪回，
    // codex dismissed 续关位）；token 已变或消失（null 交付对拍不匹，或
    // 非 null 交付对拍不匹）→ 断链清忆归正常路径（codex token-gone 清忆
    // 位对齐——null 收层是 berry 侧 token 消失的唯一落位信号）
    if (this.dismissed !== null) {
      const live = this.dismissedTokenLive();
      if (result !== null && live) return; // 同 token 交付丢弃——弹层保持关
      if (!live) this.dismissed = null; // 断链清忆（token 变更或消失）
      // null 交付照落位（收层）——live 形保持记忆（token 仍在场，续关）
    }
    this.result = result;
    this.activeIndex = 0;
    this.windowStart = 0;
  }

  /**
   * 被拒身份现势对拍（件 A——挖掘 46 轮）：现取光标 token（tokenAtCursor
   * 真源——「光标前 token」提取，交付时光标须落 token 尾界）与 dismissed
   * 三元组全等判定。token 消失（null）即不匹。
   */
  private dismissedTokenLive(): boolean {
    const d = this.dismissed;
    if (d === null) return false;
    const cursor = this.model.getCursor();
    const line = this.model.getLines()[cursor.line] ?? '';
    const token = tokenAtCursor(line, cursor.col);
    return token !== null && cursor.line === d.line && token.start === d.start && token.text === d.text;
  }

  /** 量高：可见条目数（不可见 = 0——浮层不占布局；空结果占 1——空态行） */
  measure(width: number): number {
    void width;
    if (this.result === null) return 0; // 不在场零高（浮层不占布局）
    // 空条目也占一行（空态行也是信息——「无匹配」诚实反馈，model-picker
    // 「（无匹配…）」行同律）：量 0 会被 fixed-budget 归零、backend 段四
    // `budget.popup > 0` 门控跳渲染——render 的空分支成死路（打错前缀静默
    // 无反馈），修前即此结构性不可达形
    return Math.max(1, Math.min(this.result.items.length, MAX_VISIBLE_ITEMS));
  }

  /** 落位：铺底空格 → 可见窗条目行（选中行 `› ` 沟槽 + 整行填充 + desc 列对齐） */
  render(buffer: CellBuffer, region: Region): void {
    if (this.result === null) return;
    // 铺底空格（写格覆盖——未写格会透出主树文字；补全弹窗不吃底色——menu
    // surface 族分立在案，与 select/审批面板两类面分立）
    for (let r = 0; r < region.height; r++) {
      for (let c = 0; c < region.width; c++) {
        buffer.setCell(region.row + r, region.col + c, ' ');
      }
    }
    const items = this.result.items;
    if (items.length === 0) {
      buffer.writeText(region.row, region.col, '无匹配', EMPTY_STYLE);
      return;
    }
    // desc 起列（全集基准——滚动不挪列）：缩进 2 + max(label 显示宽) + 间隔 2
    const descCol = ROW_INDENT.length + Math.max(...items.map((item) => stringWidth(item.label))) + ROW_INDENT.length;
    // desc 段右界帽 ≤ 区域宽 70%——起列已越帽的极长 label 形 desc 诚实不显
    const descCap = Math.floor(region.width * DESC_RIGHT_RATIO);
    const descAvail = descCap - descCol;
    const end = Math.min(items.length, this.windowStart + MAX_VISIBLE_ITEMS);
    // 类别标签列（R38）：区域容得下标签才显（极窄窗诚实不显）；label 段让出标签列
    // + 1 间隔（长 label … 收口不与标签相撞）
    const tagFits = region.width > KIND_TAG_WIDTH + 1;
    for (let i = this.windowStart; i < end; i++) {
      const row = region.row + (i - this.windowStart);
      const item = items[i]!;
      const active = i === this.activeIndex;
      const kind = item.kind;
      const hasTag = kind !== undefined && tagFits;
      const labelWidth = hasTag ? region.width - KIND_TAG_WIDTH - 1 : region.width;
      if (active) {
        // 选中行：先整行铺选中底（区域宽到右缘——截断行尾段亦补齐），再写
        // `› ` 沟槽 + label 段（label 帽 = 行宽 … 收口）；desc 段另走次级段样式
        paintSelectionRow(buffer, row, region.col, region.width, this.activeStyle);
        const full = `${ACTIVE_PREFIX}${item.label}`;
        buffer.writeText(row, region.col, ellipsize(full, labelWidth), this.activeStyle);
      } else {
        const full = `${ROW_INDENT}${item.label}`;
        this.writeLabelWithHits(buffer, row, region.col, item.label, full, labelWidth);
      }
      // 类别标签（R38）：行尾右对齐——选中行次级段样式、未选中 dim
      if (kind !== undefined && hasTag) {
        buffer.writeText(
          row,
          region.col + region.width - KIND_TAG_WIDTH,
          KIND_LABELS[kind],
          active ? this.activeSecondaryStyle : DETAIL_STYLE,
        );
      }
      // 次级说明位（R38——secondary 在场优先于 detail；命令族条目仍走 detail）：
      // 右界同时受 70% 帽与标签列（前留 1 间隔）约束，越界 … 收口
      const secondary = item.secondary ?? item.detail;
      if (secondary !== undefined && secondary !== '') {
        const avail = Math.min(descAvail, region.width - descCol - (hasTag ? KIND_TAG_WIDTH + 1 : 0));
        if (avail > 0) {
          const detail = ellipsize(secondary, avail);
          buffer.writeText(row, region.col + descCol, detail, active ? this.activeSecondaryStyle : DETAIL_STYLE);
        }
      }
    }
  }

  /**
   * 未选中行 label 落格（挖掘 29 轮批 C 件 a——命中字符 per-char bold）：
   * (label, query) 经 fuzzy 单源现算命中游程（subsequenceMatchRanges），
   * 命中段 bold / 其余默认前景逐段写（列位 = stringWidth 前缀显示宽）。
   * 降级整行默认前景三形：空 query、无命中（源以非 label 键过滤——id 形）、
   * label 截断形（… 收口——命中位越 … 即失真，半亮误导诚实降级）。
   *
   * 命中游程字素对齐（67 轮批注）：游程最小单元 = 字素（宽度引擎
   * splitGraphemes 单源切分），不按 UTF-16 码元推进——fuzzy 回射位只含码点
   * 起点，星面字素（emoji 代理对）与组合簇的次码元不在 hit 集，按码元推进
   * 会在码点起点+1 断段、slice 劈孤立代理（终端 UTF-8 出两 U+FFFD 替换
   * 符）/独立组合符占幻影格（cursor 多推一格、desc 列右漂）。段文本恒为
   * 整字素拼接（游程边界只落字素边界）；单元命中判据 = 素内任一码元起点
   * ∈ hit——组合符不可独立呈现，整簇同档是显示层正形。
   */
  private writeLabelWithHits(
    buffer: CellBuffer,
    row: number,
    col: number,
    label: string,
    full: string,
    width: number,
  ): void {
    const query = this.result?.query ?? '';
    // 截断判定先于命中现算（截断形命中位失真——整行降级）
    const positions = stringWidth(full) > width || query === '' ? null : subsequenceMatchRanges(label, query);
    if (positions === null) {
      buffer.writeText(row, col, ellipsize(full, width));
      return;
    }
    buffer.writeText(row, col, ROW_INDENT); // 缩进默认前景（命中游程只辖 label 段）
    const hit = new Set(positions);
    // 字素切分 + 各字素在 label 的 UTF-16 起点位（hit 集是码元位坐标——起点位
    // 数组是两坐标系间的映射面）
    const graphemes = splitGraphemes(label);
    const starts: number[] = [];
    let pos = 0;
    for (const g of graphemes) {
      starts.push(pos);
      pos += g.length;
    }
    // 单元命中判据（闭包）：字素 [start, start+len) 内任一码元起点 ∈ hit 即整
    // 素 bold——星面对的起点码元、组合簇内任一被命中的码点都归整素同档
    const graphemeHit = (i: number): boolean => {
      const from = starts[i]!;
      const to = from + graphemes[i]!.length;
      for (let p = from; p < to; p++) {
        if (hit.has(p)) return true;
      }
      return false;
    };
    let cursor = col + ROW_INDENT.length;
    let i = 0;
    while (i < graphemes.length) {
      const bold = graphemeHit(i);
      let endAt = i + 1;
      while (endAt < graphemes.length && graphemeHit(endAt) === bold) endAt++;
      // 段文本 = 整字素拼接（slice 到下一字素起点——天然整簇不劈半）
      const segment = label.slice(starts[i]!, endAt < graphemes.length ? starts[endAt]! : label.length);
      buffer.writeText(row, cursor, segment, bold ? HIT_STYLE : undefined);
      cursor += stringWidth(segment); // 列位按显示宽推进（CJK/emoji 宽字素对齐）
      i = endAt;
    }
  }

  /** 事件分发（弹层可见才有意义）：↑/↓ / enter / tab / escape，其余穿透 */
  handleEvent(event: InputEvent): boolean {
    if (this.result === null) return false; // 不在场不挡键
    if (event.kind !== 'key') return false; // 文本 / IME / 粘贴穿透回输入件
    if (event.phase === 'release') return false;
    if (event.ctrl || event.alt || event.shift || event.meta) return false; // 修饰组合穿透（编辑键面）
    // 空态行键面（2026-10-04 空态反馈批——provider 空条目透传形，items 恒空）：
    // ↑/↓ / enter / tab 全穿透。enter 穿透是硬语义——「无匹配」在场时回车必须
    // 归编辑器走提交（吞键把打错前缀逼成「先收层再回车」双 enter 形，与下方
    // 全量输入穿透律同族）；tab 无可选可应用（编辑器未绑 tab 归终局）、↑/↓ 无
    // 候选可导航（moveActive 空转吞箭头会堵编辑器历史回溯/光标键）——同回编辑
    // 器键面。escape 例外落下方关层分支：空态行也是信息层，用户可显式收层。
    if (this.result.items.length === 0 && event.key !== 'escape') return false;
    if (event.key === 'up') {
      this.moveActive(-1);
      return true;
    }
    if (event.key === 'down') {
      this.moveActive(1);
      return true;
    }
    if (event.key === 'enter' || event.key === 'tab') {
      // 陈旧窗守卫（R6 批 10j）：防抖窗内弹层可持上轮 result——陈旧区间上
      // 代换会劈坏文本（'/help l' 形）。对拍光标 token 现区间，陈旧即收层
      // 穿透（enter 走提交语义、tab 回编辑器键面）。
      if (this.resultStale()) {
        this.applyResult(null);
        return false;
      }
      // 全量输入穿透律（2026-09-13 真模型五轮实测定罪修复）：当前 token 已是
      // 高亮项 replacement 全文时，enter 的「应用」是无净代换的空动作——吞键
      // 会把完整输入的斜杠命令逼成「先应用再提交」双 enter 形（且第二次输入
      // 与残留拼接进模型）。此处 enter 穿透回编辑器走提交语义；tab 专职填充
      // 无提交歧义、恒应用（键面分离）。
      if (event.key === 'enter' && this.selectionAlreadyTyped()) return false;
      // Tab 即派发例外（R25 ①——选中项携 dispatchOnTab 位：命令弹层选中项为
      // /skills 时 Tab 不补全、直接派发——codex slash_input.rs:289-308 同形）：
      // 先整 token 代换成命令全文（入史词面 = 命令全文，codex stage_selected_
      // slash_command_history 同律）并收层，再回调宿主走提交路；enter 路不辖
      if (event.key === 'tab' && this.result?.items[this.activeIndex]?.dispatchOnTab === true) {
        this.applySelection();
        this.onTabDispatch?.();
        return true;
      }
      // 命令弹层 Enter = 补全并执行（R38）：命令名路且有选中项——整 token 代换并收层
      // 后回调宿主提交路（editor.submit 同路：三道门自动继承、被拒草稿保留）。
      // 全量输入穿透已在前位放行（token 已是全文 → enter 穿透回编辑器提交）；
      // 参数 / 提及路不入本支（Enter 仍只应用——参数 Enter 误提交防）
      if (event.key === 'enter' && this.result?.route === 'command') {
        this.applySelection();
        this.onEnterDispatch?.();
        return true;
      }
      this.applySelection();
      return true;
    }
    if (event.key === 'escape') {
      // 被拒 token 身份捕获（件 A——挖掘 46 轮）：tokenAtCursor 现取光标
      // token（与 codex current_prefixed_token_range 现取同源——非弹层存
      // result 区间，防抖窗内输入已变更的陈旧态下取的是最新 token = 最新
      // 拒绝）；光标无 token 不记（记忆无从锚定——旧记忆同步清除）
      const cursor = this.model.getCursor();
      const line = this.model.getLines()[cursor.line] ?? '';
      const token = tokenAtCursor(line, cursor.col);
      this.dismissed = token === null ? null : { line: cursor.line, start: token.start, text: token.text };
      this.applyResult(null); // 关本轮（null 臂对拍刚捕获身份全等——记忆保持）
      // 关层联动通知：backend 撤防抖窗 + 作废在途——否则 kitty 轨 escape 即达
      // 即决后，窗内已武装的查询迟到 fire 会重开刚关的弹层（闪回）
      this.onDismiss?.();
      return true;
    }
    return false; // 其余键穿透（backspace / 字符等继续编辑——弹层随下次 refresh 重算）
  }

  /** 高亮循环移动 + 窗口跟随（10 行帽外的条目滚动入窗） */
  private moveActive(delta: number): void {
    const count = this.result?.items.length ?? 0;
    if (count === 0) return;
    this.activeIndex = (this.activeIndex + delta + count) % count;
    if (this.activeIndex < this.windowStart) this.windowStart = this.activeIndex;
    if (this.activeIndex >= this.windowStart + MAX_VISIBLE_ITEMS) {
      this.windowStart = this.activeIndex - MAX_VISIBLE_ITEMS + 1;
    }
  }

  /**
   * 应用选中项：整 token 代换（模型原语——光标落代换尾）。R38 两随动：
   * - 提及路插入尾补分隔符（见 separatorAwareReplacement）；
   * - 代换前按「代换后行 + 光标落点」现算新 token 身份入 dismissed（记忆门先于
   *   代换——同步快路调度器在 replaceToken 的 onChange 内即重查交付，事后记录
   *   拦不住那次重开）。
   */
  private applySelection(): void {
    const result = this.result;
    if (result === null || result.items.length === 0) return;
    const item = result.items[this.activeIndex]!;
    this.result = null; // 应用即隐（先隐后代换——代换的 notify 可能再触发 refresh，属新轮）
    const cursor = this.model.getCursor();
    const line = this.model.getLines()[cursor.line] ?? '';
    const replacement = this.separatorAwareReplacement(result, item, line);
    // 新 token 身份（代换后行 = 前 + replacement + 后；光标落 replacement 尾）：
    // 光标落空白段（尾补分隔符 / 自带尾空白）即无 token → 不记（后续 null 交付
    // 本就无重开）；否则记 {line, start, text}——与 escape 粘滞同一记忆槽同一判据
    const token = tokenAtCursor(
      line.slice(0, result.replaceStart) + replacement + line.slice(result.replaceEnd),
      result.replaceStart + replacement.length,
    );
    this.dismissed = token === null ? null : { line: cursor.line, start: token.start, text: token.text };
    this.model.replaceToken(cursor.line, result.replaceStart, result.replaceEnd, replacement);
  }

  /**
   * 提及路分隔符律（R38——对标 codex advance_past_completion_separator）：
   * mention 路 replacement 未携尾空白（空格 / 制表）且 token 终点后的字符非空白
   * （行尾无字符亦算）→ 尾补一个空格；光标后已有空白分隔符则不补。command /
   * argument 路原样（命令名级与参数级 replacement 铸造时自带尾空格）。
   */
  private separatorAwareReplacement(
    result: AutocompleteResult,
    item: { readonly replacement: string },
    line: string,
  ): string {
    if (result.route !== 'mention') return item.replacement;
    if (/[ \t]$/.test(item.replacement)) return item.replacement; // 已携分隔符
    const next = line[result.replaceEnd];
    if (next !== undefined && /\s/.test(next)) return item.replacement; // 光标后已有空白分隔符
    return `${item.replacement} `;
  }

  /**
   * 全量输入判定：光标 token 现文本 === 高亮项 replacement 全文（enter 路径
   * 已过陈旧守卫——result 区间与 token 现区间一致，slice 取值即新鲜）。
   *
   * 尾空白容差（2026-10-02 e2e Enter 间歇丢失定罪修复）：活体/静态参数位
   * （会话 id / 检查点 / plugins / goal / 静态子动词枚举）铸造 replacement
   * 惯携尾空格——应用后直进下一 token 位。精确比对会被这一个尾空格击穿，
   * enter 被「无净代换的应用」吞掉：代换仅追加不可见尾空格（视觉零变化），
   * 命令永不提交（/resume e2ehist + Enter 间歇失效真凶——弹层 20ms 防抖后
   * 在场即吞，竞速成败随风距）。比对前剥 replacement 尾空白——token 已是
   * 替换文全文（含续打位铸造形）即穿透，提交语义归编辑器；tab 不走本判
   * 恒应用（补尾空格进续打位——键面分离）。
   */
  private selectionAlreadyTyped(): boolean {
    const result = this.result;
    if (result === null || result.items.length === 0) return false;
    const item = result.items[this.activeIndex]!;
    const line = this.model.getLines()[this.model.getCursor().line];
    if (line === undefined) return false;
    const want = item.replacement.replace(/[ ]+$/, ''); // 尾空白容差（续打位铸造形）
    return line.slice(result.replaceStart, result.replaceEnd) === want;
  }

  /**
   * 陈旧判定（R6 批 10j）：result 代换区间对拍光标 token 现区间。防抖窗内
   * 输入已变更而新查未发——token 现区间与上轮 result 区间失配即陈旧；
   * 无 token（光标在空白段）也判陈旧（上轮区间必不匹配空段）。
   */
  private resultStale(): boolean {
    const result = this.result;
    if (result === null) return false; // 不在场无陈旧可言（handleEvent 已挡）
    const cursor = this.model.getCursor();
    const line = this.model.getLines()[cursor.line] ?? '';
    const token = tokenAtCursor(line, cursor.col);
    return token === null || token.start !== result.replaceStart || token.end !== result.replaceEnd;
  }
}
