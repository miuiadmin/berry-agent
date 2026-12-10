/**
 * /usage 用量副屏件（07 §4.1 R7 批 10k——数据源条款落码呈现腿）：会话全
 * run 累计分表（token 四分表 + 合计 + 货币 + 轮次）。与件 6 状态行 usage
 * 文案（run 级清账态——repaint 归零重计）分职不互替。
 *
 * - **静态行集**（快照档——HelpViewer 同律：构造后静态，返回主屏全帧补显）；
 * - **计数口径注记**：计 ALL assistant/message 事件（含被遮蔽 retry——遮蔽
 *   是呈现层概念，token 已真实花费；foldSessionUsage 头注在案）；
 * - **退出键面（R157 只读 viewer 族定值——2026-12-03 TUI 对标 Codex 批 3a）**：q/Esc 收屏、
 *   Ctrl+C 收屏不打断（主屏再按 ctrl+c 打断）、Ctrl+D 归 ScrollView 半页下（不再
 *   退出进程；pager 键面全列见 keys/list-nav.ts）。
 */
import type { CellBuffer, CellStyle, InputEvent, Region } from '../../engine/index.js';
import { DIM_STYLE, ellipsize, stringWidth } from '../../engine/index.js';
import { ScrollView } from '../scroll/scroll-view.js';
import type { VisualSegment } from '../editor/visual-lines.js';
import { shortIdOf } from '../backend/transcript.js';
import type { OverlayContent } from '../overlay/overlay.js';
import { hintLine } from '../keys/hint.js';
import type { UiUsageSummary } from '../../../contracts/index.js';
import { fitLine } from '../row-segments.js';
import { VIEWER_HEAD_MARK, headStyleOf, renderViewerHintBar } from './panel-chrome.js';
import { formatFields, type FormattedFields } from './format-fields.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';

/**
 * 上下文余量快照（挖掘 31 轮 [6]——条形行数据源）：used = 已用 token（settled
 * 真值 + 流中估值——装配位单源算式；批 D·③ 起可空——压缩完成清位 / provider
 * 未报 usage 的「用量未知」态）；max = 帽（null/≤0 = 供数端未报帽——
 * 裸呈紧凑值不画条形）。扩参不动 UiUsageSummary 契约面（累计分表与余量行
 * 分账：累计 = 会话全 run 聚合、余量 = 当前上下文窗——两口径不同源）。
 */
export interface UsageContextSnapshot {
  /** 已用 token（开屏快照档——面板静态不活跟；null = 用量未知） */
  readonly used: number | null;
  /** 帽（null = 未报帽；≤0 同缺席处理——非正值无百分比义） */
  readonly max: number | null;
}

/** 用量面板装配选项 */
export interface UsageViewerOptions {
  readonly sessionId: string;
  readonly summary: UiUsageSummary;
  /**
   * 上下文余量快照（挖掘 31 轮 [6]）：在场时行集殿后追加余量条形行；缺席
   * （undefined/null）= 行集维持既有 10 行（诚实缺席——首轮前 context_usage
   * 未落账同律）。
   */
  readonly context?: UsageContextSnapshot | null;
  readonly onExit: () => void;
  readonly onInterrupt?: (sessionId: string) => void;
  readonly onQuit?: () => void;
  /**
   * 主题（界面美化役 2026-10-01 美学批——头行 accent 着色注入位）：测试装配
   * 缺省 DEFAULT_THEME；主会话装配位已接线（tui-backend theme: this.theme）。
   */
  readonly theme?: ResolvedTheme;
}

/** 余量条形定宽段数（承 codex 配额条形机制——rate_limits 定宽 20 段） */
const REMAINING_BAR_SEGMENTS = 20;
/** 余量条形满段符 */
const REMAINING_BAR_FILLED = '█';
/** 余量条形空段符 */
const REMAINING_BAR_EMPTY = '░';

/** 按模型分段模型名列宽帽（挖掘 44 轮件 A——calls-viewer MODEL_WIDTH 同值镜像） */
const MODEL_COLUMN_CAP = 24;

/**
 * 模型短名（挖掘 44 轮件 A——footer modelShortOf 同律第三拷；一行函数不立
 * 共享模块，calls-viewer 第二拷同款注记先例）：'provider/model' 取尾段、
 * 裸 id 自返；残键 '' 自返 ''（呈现词「未标识」另派）。
 */
function modelShortOf(spec: string): string {
  return spec.split('/').pop() ?? spec;
}

/**
 * 余量条形串（挖掘 31 轮 [6]）：按**剩余率**取整画段——`[████░░░░]` 满段数
 * = round(剩余率 × 20)。取向铁律：剩余率非已用率（传已用率整条倒读——
 * 剩多满少恰反转）；互补律：条形段取整与百分比同源剩余率（contextRemaining-
 * Ratio 单源——12K 基线 Codex 式，R14），两读数恒同向不矛盾（剩 N% 口径
 * contextRemainingPercent——footer 同式同值，挖掘 44 轮件 B 起双面同源）。
 */
function renderRemainingBar(used: number, max: number): string {
  const ratio = contextRemainingRatio(used, max);
  const filled = Math.min(REMAINING_BAR_SEGMENTS, Math.round(ratio * REMAINING_BAR_SEGMENTS));
  return `[${REMAINING_BAR_FILLED.repeat(filled)}${REMAINING_BAR_EMPTY.repeat(REMAINING_BAR_SEGMENTS - filled)}]`;
}

/** 底行键面提示 */
const HINT_TEXT = hintLine('q/esc 返回', '↑↓/pgup/pgdn/home/end 滚动');

/** key 事件窄化 */
function asKey(event: InputEvent): (InputEvent & { kind: 'key' }) | null {
  return event.kind === 'key' ? (event as InputEvent & { kind: 'key' }) : null;
}

/** 无修饰命名键判 */
function isPlainKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/**
 * 速度格式化（三反馈批C；V-4 注⑪⑦ 自 tui-backend 迁入——任务行速段与尾注
 * 速段双退役后本件持单源）三档（TUI 对标 Codex 五件批 E 件翻档——千分位
 * 退役）：<100 tok/s 一位小数（尾零剥除——25.0 → 25，精度帽一位不失信息）、
 * ≥100 无千分位整数（600）、≥1000 一位小数 k 缩写（1,600 → 1.6k——用户读
 * 感拍板：速度槽高速段位宽压缩、千分位逗号在快速刷新语境徒增噪音）。消费位 =
 * 行1 速度段（V-4 笔3 底栏三行栈——speedView 观测面供数 + E 件 500ms 显示
 * 节流缓存）。档界舍入角：999.6 → Math.round → '1000' 四位直显一帧（升档
 * 判据按入参 n 非舍入后值——边界一窗 500ms 无观测义）。
 */
export function formatTokensPerSecond(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  if (n >= 100) return String(Math.round(n));
  return n.toFixed(1).replace(/\.0$/, '');
}

/** 紧凑形拆解件（formatTokensCompact 与定宽包装共用的单源——阈值与舍入只此一处） */
interface CompactParts {
  /** 紧凑形文本（单位与数字间无空格） */
  readonly text: string;
  /** `<1K` 档——原值直出 */
  readonly below1K: boolean;
  /**
   * 舍入后整数部分 ≥ 3 位（`100K`–`999K` 一族）：整段宽度恒定、无去尾零抖动
   * （含舍入窗 99,950–99,999——一位小数舍入后成 `100`）
   */
  readonly hundreds: boolean;
}

function compactParts(n: number): CompactParts {
  const value = Math.max(0, Math.floor(n));
  if (value === 0) return { text: '0', below1K: true, hundreds: false };
  if (value < 1_000) return { text: `${value}`, below1K: true, hundreds: false };
  let scaled: number;
  let suffix: string;
  if (value >= 999_500_000_000) {
    scaled = value / 1_000_000_000_000;
    suffix = 'T';
  } else if (value >= 999_500_000) {
    scaled = value / 1_000_000_000;
    suffix = 'B';
  } else if (value >= 999_500) {
    scaled = value / 1_000_000;
    suffix = 'M';
  } else {
    scaled = value / 1_000;
    suffix = 'K';
  }
  const decimals = scaled < 10 ? 2 : scaled < 100 ? 1 : 0;
  // 精确平局检测：scaled × 10^(d+1) 为整数且末位 5 ⟺ 二进制值恰落 x…x5（对端
  // 取偶的分叉位）——取偶舍入；其余走 toFixed（与对端 f64 定点格式化同值）
  const tieUnit = 10 ** (decimals + 1);
  const tieProbe = scaled * tieUnit;
  let formatted: string;
  if (Number.isInteger(tieProbe) && tieProbe % 10 === 5) {
    const even = Math.floor(tieProbe / 10);
    const last = even % 10;
    const rounded = last % 2 === 0 ? even : even + 1;
    formatted = decimals === 0 ? String(rounded) : (rounded / 10 ** decimals).toFixed(decimals);
  } else {
    formatted = scaled.toFixed(decimals);
  }
  if (formatted.includes('.')) formatted = formatted.replace(/0+$/, '').replace(/\.$/, '');
  return {
    text: `${formatted}${suffix}`,
    below1K: false,
    hundreds: !formatted.includes('.') && formatted.length >= 3,
  };
}

/**
 * token 数紧凑格式（V-4 注⑪②——footer 行1 上下文三件套单源）：R14（2026-12-02
 * TUI 对标 Codex 批，07 篇 L278 批注②）取对标来源全规则
 * （tui/src/status/helpers.rs:106-146 format_tokens_compact）：
 * - 零 → `0`；<1K 原值；负值下夹 0、非整数向下取整（token 计数整数口径——
 *   对端 i64 入参）；
 * - 进位阈值**提前升档**：≥999,500 升 M、≥999,500,000 升 B、≥999,500,000,000
 *   升 T，否则 K（「999,500 起进位」——阈值前一值留原档）；
 * - 缩放值 <10 两位小数 / <100 一位小数 / 否则整数，去尾零与小数点；
 * - 单位 K / M / B / T 与数字间**无空格**（`1.9K` / `2.25K` / `272K`——旧空格
 *   形 `12 K / 1 M` 随批退役）。
 *
 * 舍入数值路径与对端同走 f64 + 定点格式化（非十进制平局逐值一致）；二进制
 * 精确平局（缩放值恰落 `x…x5`——如 `1,125` 缩放为 `1.125` 取两位、`112,500`
 * 缩放为 `112.5` 取整数）对端 Rust `{:.N}` 取偶、JS toFixed 半上——此位
 * 显式取偶对齐（`1,125 → 1.12K`、`112,500 → 112K`；纯 toFixed 得 `1.13K` /
 * `113K`）。消费面 = 不补位的 token 读数位：开屏快照位（`/usage`、
 * `/status` 的行值与上下文行）、行 1 上下文槽的窗口上限、轮末回执「用量」、`/model` 条目
 * 描述的窗口数、`/calls` tokens 列、退出摘要、用量告警（经通知面注入）；逐事件刷新的
 * 活读数位取补位形 formatTokensCompactFixed。
 */
export function formatTokensCompact(n: number): string {
  return compactParts(n).text;
}

/** 定宽列数三段（活读数位定宽律 ①′）：`<1K` 档——原值最多 3 位 */
const COMPACT_WIDTH_BELOW_1K = 3;
/** 定宽列数三段：舍入后整数部分 ≥ 3 位段——`100K`–`999K` 整段恒 4 列（T 档缩放值 ≥ 1000 时实串 5 列——不补） */
const COMPACT_WIDTH_HUNDREDS = 4;
/** 定宽列数三段：舍入后整数部分 < 3 位段——去尾零致宽 2–5 列（`1M` / `12K` / `1.1K` / `1.09K`），补到 5 */
const COMPACT_WIDTH_BELOW_HUNDREDS = 5;

/**
 * token 数紧凑格式·定宽形（活读数位定宽律——07 篇 L278「token 计数一律紧凑形」
 * 批注 ①′）：文本取 formatTokensCompact 同一拆解（规则单源），再按「量级档 ×
 * 舍入后整数部分」分位左补空格到位宽——`<1K` 档 3 列；K / M / B / T 档内舍入后
 * 整数部分 < 3 位（`1K`–`99.9K`）5 列、≥ 3 位（`100K`–`999K`——整段恒 4 列、零
 * 抖动）4 列（上段定宽零收益而有三项代价——恒多一空格、窄屏让位早 1 列、文档
 * 例形漂移，故不补）。
 *
 * 立律理由：紧凑形去尾零令读数宽度非单调（`1.09K` → `1.1K` → `1.11K` 为
 * 5 → 4 → 5 列；`1.99K` → `2K` → `2.01K` 为 5 → 2 → 5 列）。逐事件重供数的
 * token 活读数位——任务行「本轮」尾段、R80 流式隐藏期行 1 尾注、行 1 累计槽、
 * 行 1 上下文槽已用值——裸用会让其后的在屏位（任务行括号段、速度与上下文两
 * 槽、` / <max> · 剩 N%`）起点逐值横移再回位；定宽后后随位起点在位内恒定，只在
 * 档切换与跨分位界（`99.9K` → `100K`）处一次性变宽 / 变窄。
 *
 * 消费面只限活读数位；开屏快照位取不补位的 formatTokensCompact。
 * 例：350 → `350`、1094 → `1.09K`、1100 → ` 1.1K`、12000 → `  12K`、
 * 99950 → `100K`、123000 → `123K`、1_015_000_000_000 → `1.01T`。
 */
export function formatTokensCompactFixed(n: number): string {
  const { text, below1K, hundreds } = compactParts(n);
  const width = below1K ? COMPACT_WIDTH_BELOW_1K : hundreds ? COMPACT_WIDTH_HUNDREDS : COMPACT_WIDTH_BELOW_HUNDREDS;
  return text.length >= width ? text : `${' '.repeat(width - text.length)}${text}`;
}

/**
 * 上下文输出保留基线（token）——**只进呈现换算**（「剩 N%」= 预留输出余量后的剩余
 * 率，R14 对端同算式）；自动压缩判阈不消费本基线（判据式 = 在窗全和 / 窗口 ≥
 * thresholdRatio，原始窗口比——同已用值、同窗口值，触发点略早于「剩 N%」落到同一
 * 数字；05 §2.1 阈值段 2026-12-05 主控裁定注读法甲。修前本注「与自动压缩触发阈
 * 同基线（显示与行为一致）」失实——判阈从未消费基线）
 */
const CONTEXT_BASELINE_TOKENS = 12_000;

/**
 * 上下文剩余率（0..1；R14——12K 基线 Codex 式，tui/src/token_usage.rs:58-68
 * percent_of_context_window_remaining 同算式）：窗 ≤ 12,000 → 0（有效窗非正无
 * 百分比义）；有效窗 = 窗 − 12,000、已用 = max(0, 已用 − 12,000)、剩余 =
 * max(0, 有效窗 − 已用)、剩余率 = 剩余 / 有效窗。基线 = 对端 BASELINE_TOKENS
 * 输出保留量同值（2026-10-16 挖掘 44 轮件 B「不采纳」句随 R14 翻档）；条形段
 * 与百分比两消费同源（renderRemainingBar / contextRemainingPercent）。
 * 前置条件 max > 0（双消费位各自守门后才入——无帽二件套形不入本函数）。
 */
function contextRemainingRatio(used: number, max: number): number {
  if (max <= CONTEXT_BASELINE_TOKENS) return 0;
  const effectiveWindow = max - CONTEXT_BASELINE_TOKENS;
  const usedAboveBaseline = Math.max(0, used - CONTEXT_BASELINE_TOKENS);
  const remaining = Math.max(0, effectiveWindow - usedAboveBaseline);
  return remaining / effectiveWindow;
}

/**
 * 上下文剩余百分比（挖掘 44 轮件 B——footer 行1 上下文槽与 /usage 余量行
 * 双面单源）：R14 起取 12K 基线剩余率 × 100 四舍五入、夹 [0,100]（对端
 * `.round()` 取整向——旧式 100 − floor(已用率 × 100) 下夹 0 退役）。
 * 前置条件 max > 0（双消费位各自守门后才入——无帽二件套形不入本函数）。
 */
export function contextRemainingPercent(used: number, max: number): number {
  return Math.min(100, Math.max(0, Math.round(contextRemainingRatio(used, max) * 100)));
}

/**
 * 用量面板内容件：ScrollView 子类 + OverlayContent（副屏 root）。行集
 * 构造后静态（快照档）。
 */
export class UsageViewer extends ScrollView implements OverlayContent {
  private readonly sessionId: string;
  private readonly onExit: (() => void) | undefined;
  private exited = false;
  /** 头行 accent 派生样式（theme 注入位——缺省 DEFAULT_THEME） */
  private readonly headStyle: Readonly<CellStyle>;

  /** 字段行几何（R87——writeSlice 分段写消费：标签与续行前缀 dim） */
  private readonly fields: FormattedFields;
  /** dim 样式（标签与续行前缀） */
  private readonly dimStyle: Readonly<CellStyle> = DIM_STYLE;

  constructor(options: UsageViewerOptions) {
    // R87 排版（07 篇 L245 `/usage` 词条同款一句）：formatFields 单源——标签列随本卡
    // 最长标签现算（原固定 8 列退役）、`label:` 冒号 + 补齐、续行经 per-line 偏移对齐
    // 值列（悬挂 2 空格档退役——per-line 档取代）
    const fields = buildUsageFields(options.summary, options.context ?? null);
    super({ continuationIndent: fields.continuationIndent });
    this.fields = fields;
    this.sessionId = options.sessionId;
    this.onExit = options.onExit;
    this.headStyle = headStyleOf(options.theme ?? DEFAULT_THEME);
    this.setLines(fields.lines);
    this.scrollToTop(); // 开屏锚顶（ScrollView 缺省贴尾为回看器语义——口径注记是首行）
  }

  /**
   * 视口切片写出覆写（R87 排版）：字段行首段 = 标签 span dim + 值默认色；续段 =
   * 缩进前缀 dim + 正文默认色；非字段行（口径注记 / 按模型表）委托基类 writeSlice，
   * 使续段缩进与 formatFields.continuationIndent（2 列）同源一致。
   */
  protected writeSlice(buffer: CellBuffer, region: Region, displayRow: number, seg: VisualSegment): void {
    const line = this.fields.lines[seg.line] ?? '';
    const geometry = this.fields.fieldAt(seg.line);
    if (geometry === undefined) {
      super.writeSlice(buffer, region, displayRow, seg);
      return;
    }
    const indentCols = seg.startCol > 0 ? this.continuationColsOfLine(seg.line) : 0;
    const at = region.col + indentCols;
    if (indentCols > 0) buffer.writeText(region.row + displayRow, region.col, ' '.repeat(indentCols), this.dimStyle);
    const segEnd = seg.startCol + seg.length;
    if (seg.startCol === 0) {
      const labelEnd = Math.min(geometry.labelEnd, segEnd);
      if (labelEnd > seg.startCol)
        buffer.writeText(region.row + displayRow, at, line.slice(seg.startCol, labelEnd), this.dimStyle);
      if (segEnd > labelEnd) {
        buffer.writeText(
          region.row + displayRow,
          at + stringWidth(line.slice(seg.startCol, labelEnd)),
          line.slice(labelEnd, segEnd),
        );
      }
      return;
    }
    buffer.writeText(region.row + displayRow, at, line.slice(seg.startCol, segEnd));
  }

  /** 量高：头行 + 视口全量 + 底行提示 */
  measure(width: number): number {
    return 1 + super.measure(width) + 1;
  }

  /** 落位：头行（accent + fitLine 收口）→ 滚动视口 → 底行提示（fitLine 收口） */
  render(buffer: CellBuffer, region: Region): void {
    if (region.height < 2) return; // 防御位（极小终端）
    // 界面美化役美学注④/⑤：头符 ◉（查看族——⧗ 弃用）accent 着色 + 非条目行 fitLine 收口
    buffer.writeText(
      region.row,
      region.col,
      fitLine(`${VIEWER_HEAD_MARK} 会话用量 · ${shortIdOf(this.sessionId)}`, region.width),
      this.headStyle,
    );
    const viewHeight = region.height - 2;
    if (viewHeight > 0) {
      super.render(buffer, { row: region.row + 1, col: region.col, width: region.width, height: viewHeight });
    }
    // 底行：键面提示 + 滚动位置读数（挖掘 31 轮 [5]——右缘 NN%，未溢出/窄窗/超帽提示态缺席）
    renderViewerHintBar(buffer, region, HINT_TEXT, this.scrollPercent());
  }

  /** 事件分发（副屏内容终局消费——键面同 HelpViewer） */
  handleEvent(event: InputEvent): boolean {
    const k = asKey(event);
    if (k !== null && k.phase !== 'release') {
      // Ctrl+C = 收屏回主屏、不打断在飞 run（R157 只读 viewer 族定值——2026-12-03
      // TUI 对标 Codex 批 3a；onInterrupt / onQuit 柄保留供装配面零改兼容）；
      // Ctrl+D 归 ScrollView 半页下（不再退出进程）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'c') {
        this.exit();
        return true;
      }
      if (isPlainKey(k, 'escape') || isPlainKey(k, 'q')) {
        this.exit();
        return true;
      }
    }
    if (event.kind === 'text' && event.text === 'q') {
      this.exit();
      return true;
    }
    super.handleEvent(event);
    return true;
  }

  /** 退出（闭锁——单次） */
  private exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.onExit?.();
  }
}

/**
 * 用量行集构造（纯函数——测试直锁消费；R87 formatFields 排版）：口径注记（前言）→
 * 字段卡（轮次 → token 四分表 → 「合计（含缓存）」→「非缓存合计」〔R87：与 /status
 * Token 用量 blended_total 口径对齐——input + output 不含缓存〕→ 费用 → 上下文余量行
 * 〔挖掘 31 轮 [6]——context 在场时出〕）→ 按模型分段（尾注——挖掘 44 轮件 A：
 * byModel ≥2 行才出段，缺席律冷启动零噪声）。
 * max>0 形 = `[bar] 剩 N% · used / max`（紧凑值单源 formatTokensCompact；百分比单源
 * contextRemainingPercent）；缺席双态（context null / max 缺报）裸呈紧凑值不画条形。
 * 批 D·③ 增形：used 缺席而窗在场 = `用量未知 / <窗>`；窗亦缺席 = 整段缺席（不省形
 * 冲突——context 行在场与否只由快照两值决定，装配位已把双缺席折成 null）。
 */
export function buildUsageFields(
  summary: UiUsageSummary,
  context: UsageContextSnapshot | null = null,
): FormattedFields {
  const rows: { label: string; value: string }[] = [
    { label: '轮次', value: `${summary.turns}` },
    { label: '输入', value: formatTokensCompact(summary.input) },
    { label: '输出', value: formatTokensCompact(summary.output) },
    { label: '缓存读', value: formatTokensCompact(summary.cacheRead) },
    { label: '缓存写', value: formatTokensCompact(summary.cacheWrite) },
    // R87：「合计」标签改「合计（含缓存）」并补「非缓存合计」行（/status Token 用量同口径）
    { label: '合计（含缓存）', value: formatTokensCompact(summary.totalTokens) },
    { label: '非缓存合计', value: formatTokensCompact(summary.input + summary.output) },
    {
      label: '费用',
      value:
        summary.currency === null && summary.cost === 0
          ? '无上报'
          : `${summary.cost.toFixed(4)} ${summary.currency ?? ''}`.trimEnd(),
    },
  ];
  if (context !== null) {
    // 批 D·③ 分形（三消费位同形）：
    // - used 缺席 ∧ 窗在场 = 值 `用量未知 / <窗>`（不画条形、不出百分比）；
    // - used 缺席 ∧ 窗亦缺席 = 整段缺席（免空行——诚实缺席）；
    // - used 在场 ∧ 帽缺席 = 裸呈紧凑值（既有形）；两者在场 = 条形形。
    const max = context.max;
    const hasMax = max !== null && max > 0;
    if (context.used === null) {
      if (hasMax) rows.push({ label: '上下文', value: `用量未知 / ${formatTokensCompact(max)}` });
    } else {
      rows.push({
        label: '上下文',
        value: hasMax
          ? `${renderRemainingBar(context.used, max)} 剩 ${contextRemainingPercent(context.used, max)}% · ${formatTokensCompact(context.used)} / ${formatTokensCompact(max)}`
          : formatTokensCompact(context.used),
      });
    }
  }
  // 按模型分段（挖掘 44 轮件 A——尾注位）：缺席律 = 分组键 <2 整段缺席
  const epilogue: string[] = [];
  const modelRows = summary.byModel;
  if (modelRows !== undefined && modelRows.length >= 2) {
    const shortCounts = new Map<string, number>();
    for (const r of modelRows) {
      const short = modelShortOf(r.model);
      shortCounts.set(short, (shortCounts.get(short) ?? 0) + 1);
    }
    const presentName = (r: (typeof modelRows)[number]): string =>
      r.model === '' ? '未标识' : (shortCounts.get(modelShortOf(r.model)) ?? 0) >= 2 ? r.model : modelShortOf(r.model);
    const nameWidth = Math.min(MODEL_COLUMN_CAP, Math.max(8, ...modelRows.map((r) => stringWidth(presentName(r)))));
    const count = (n: number): string => formatTokensCompact(n);
    const widthOf = (vals: string[]): number => Math.max(...vals.map((v) => v.length));
    const wIn = widthOf(modelRows.map((r) => count(r.input)));
    const wOut = widthOf(modelRows.map((r) => count(r.output)));
    const wTotal = widthOf(modelRows.map((r) => count(r.totalTokens)));
    const pctOf = (r: (typeof modelRows)[number]): number =>
      summary.totalTokens > 0 ? Math.round((r.totalTokens / summary.totalTokens) * 100) : 0;
    const wPct = widthOf(modelRows.map((r) => String(pctOf(r))));
    const pad = (v: string, w: number): string => ' '.repeat(Math.max(0, w - v.length)) + v;
    epilogue.push('', '按模型');
    for (const r of modelRows) {
      const name = ellipsize(presentName(r), nameWidth);
      const namePad = ' '.repeat(Math.max(0, nameWidth - stringWidth(name)));
      epilogue.push(
        `${name}${namePad}输入 ${pad(count(r.input), wIn)} · 输出 ${pad(count(r.output), wOut)} · 合计 ${pad(count(r.totalTokens), wTotal)} · ${pad(String(pctOf(r)), wPct)}%`,
      );
    }
  }
  return formatFields({
    sections: [{ rows }],
    preamble: ['本会话累计（含未显示的重试——重试同样消耗 token）', ''],
    epilogue,
  });
}

/** 用量行集（纯文本行——R87 排版产物的 lines 视图；旧签名保留） */
export function buildUsageLines(summary: UiUsageSummary, context: UsageContextSnapshot | null = null): string[] {
  return buildUsageFields(summary, context).lines;
}
