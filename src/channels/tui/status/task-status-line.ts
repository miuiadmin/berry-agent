/**
 * 任务状态行（界面美化役批 4——07 §4.1 呈现面新固定段，编辑器正上方；
 * V-4 底栏重做批笔 2 件 12 翻档——注⑪⑦）。
 *
 * 忙态在场、闲态离场（零高度缺席——measure 随态归零，闲态不占固定区预算）。
 * 五态编舞（驱动事件面 = backend applyFocusedEvent，本件零事件知识）：
 * - ① working 正在对话中：活动指示 + 工具段 `⚙ 名 …` 优先（无工具显「正在对话中」）；
 * - ② 细分双态（注⑪⑦——streaming 拆分，message_update 尾块分诊零新事件型）：
 *   thinking 思考中（message_start 起跑缺省 + thinking 尾块维持；活头在场替位
 *   ——末思考块最新摘要行〔R29/spec-97〕、缺席兜底现词面，挖掘 31 轮 [2]）/
 *   generating 生成中（text 尾块词面迁移一次）；message_end 归态①；
 * - ③ retrying 重试中：指示不停 + `⚠ <原因> · 重试中 第 n/N 次 · Ns 后`——
 *   R81 携因形（2026-12-03 TUI 对标 Codex 批 3c 规范先行，07 篇 L271 批注）：
 *   ⚠ 与原因段 dim、原因缺席兜底现行形；让位律 = 原因段保真、倒计时段先让。
 *   倒计时消费端本地钟渲染（04 §2 绝对时刻律：事件只携 nextAt 绝对时刻）；
 * - ④ error 错误终态：红 ✗ 恒 bold（status 单源工厂 Failure 档——R82「status
 *   消费位恒 bold」；agent_end(failed) 的终态揭示——retry_wait_end
 *   aborted/exhausted 翻档位；在下次 agent_start 前驻留）；
 * - ⑤ compacting 压缩中（R79——2026-12-03 TUI 对标 Codex 批 3c 规范先行；
 *   2026-12-09 上下文压缩进度呈现律翻档，07 篇 L271 批注）：词面「正在压缩
 *   上下文」+ 括号段**只括耗时**（压缩不可取消——中断提示对态⑤不咨询）；详情
 *   行 = 单行进度读数（不定形条纹 / 确定形条形 + 阶段词 + 读数段，见
 *   `compaction-progress.ts` 与 `setCompactionProgress`），量高恒 2（width ≤ 4
 *   守卫形量高 1）；独立计时起点、闲态也可入；守恒律——压缩在场期间态①②③
 *   不改写压缩头（各改写位 `compacting` 守卫早退），终态④覆盖（enterError）。
 *
 * **活动指示位**（R21——2026-12-02 TUI 对标 Codex 批 07 篇 L271 翻档：对标来源
 * tui/src/motion.rs:73-115 activity_indicator 形）：缺省 `bullet` 样式——动效开
 * + 真彩档（theme.shimmer 在场）= 微光 `•`（复用通用扫光混色——单字素扫光带、
 * 相位注入钟渲染期现算）；动效开 + 非真彩 = 600ms `•` / `◦` dim 交替（段序
 * = 忙态起点起算 elapsed ÷ 600 的奇偶）；动效关 = dim `•` 静态符（禁用形
 * 既有回退）。`braille` 样式（setActivityIndicatorStyle——settings 键装配位
 * 注入）保留十帧转轮 accent 形——**帧按墙钟推导**（R77：自忙态起点 elapsed ÷
 * 100ms 取帧，tick 只通知重绘不推帧——32ms 节拍下 100ms 帧距不变）。
 *
 * 统一格式 `文案 · 本轮 N (1m 02s • 按 ESC 取消对话)`：括号段恒 dim（注⑩
 * ——括号段内串接符 ·）；**本轮段亦恒 dim**（R77——只扫 header 词）；耗时
 * 整 run 口径（runStartedAt 起、重试续入不清零——供数器注入；态⑤ 独立计时
 * 起点另算）；ESC 提示取键位册首键单源显示。
 *
 * **忙态 header 扫光**（R77——Codex `summary_shimmer` 节拍翻档，算法单源
 * status/shimmer.ts）：新头等 600ms 后每 4s 扫 1s、半宽 max(文本宽 × 0.1, 3)、
 * alpha 0.5 + 0.5 × 强度只变亮度无 bold；相位 = 自 header 文本出现起的注入钟
 * 现算（同文本不重置）；含 RTL／阿拉伯数字 header 整段 dim、非真彩整段静态
 * dim（原三档阶梯退役）；受动效门辖（禁用形纯文本——态③ 例外整段 dim，注⑩
 * 静态降存在感语义门辖外保留）。
 *
 * **状态详情行**（R78——Codex `status_indicator_widget.rs:47-48, :135-153,
 * :190-214, :262-267`）：header 行下可选详情行——`  └ ` dim 首行 + 4 空格 dim
 * 续行、按词折、帽 3 行末行 `…`、空详情零占行；行尾通用内联消息位 `(…) · {msg}`
 * dim（装不下整段时转 `  └ ` 另起一行——对标 hook_overflow 同律）。量高随行数
 * （measure = 1 + 内联溢出行 + 详情行数）——固定区布局须按 measure 给行（只给
 * 1 行时 render 只写 header 行，不越 region）。〔2026-12-09 思考相位任务行稳定
 * 呈现律（07 篇 L271 批注）——R78「思考流式摘要后续句入详情行」供数位退役：
 * 思考相位只收活头，详见下段。〕
 *
 * **思考相位任务行稳定呈现律**（2026-12-09——07 篇 L271 批注；用户真机报
 * 「思考中随模型实时输出行数逐 delta 跳动闪烁」）：
 * - 律一·量高恒一：态② thinking 在场时量高恒 1 行——思考相位只收活头，详情行
 *   与内联溢出行**不受理、不出行**（`setDetailsText` 思考相位忽略；`layout`
 *   思考相位详情行集恒空、溢出行恒缺席——`measure` 与 `render` 同源）。修前
 *   思考后续句入详情行令量高随句读与行界逐 delta 在 1 / 2 行（折行时至 4）间
 *   翻转，固定区每变一行主屏尾段即整段重排（任务行行位上下跳、标签行消失／复现）。
 * - 律二·活头整行：活头 = 末思考块最新摘要行整行（backend 消毒 + 单行化后
 *   注入——本件零拆句知识，`splitThinkingSummary` 已删除）。
 * - 律三·活头先让（`thinkingHeaderLayout`）：思考相位让位取「段保整判据 + 活头
 *   截余量」——括号段 / 尾段保整 ⇔ 保整后活头余量 ≥ min(保段余量, 活头宽)；活头
 *   = ellipsize(活头, 余量)。计时与中断提示在活头余量充足时恒可见（活头取自模型
 *   思考行、长度不可控）；活头宽 ≤ 保段余量时与原四级让位链逐字等价。其余态让位
 *   链语义不变（末级漏清尾段的残片同批勘正）。
 * - 通则·流式期固定区几何稳定：delta 驱动的供数位只许行内变文、不许改固定区
 *   行数——本件内凡随 delta 重供数的位（活头、本轮段、耗时段）均不得改量高。
 *
 * 供数器（elapsed/turnTokens/interruptHint/now）全注入——本件零装配知识，测试
 * 确定性前提（件内零自驱时钟，与 StatusLine 同律）。
 *
 * **流式尾在场隐藏律**（R80——2026-12-03 TUI 对标 Codex 批 3a 规范先行，07 §4.1
 * L219／L271／L278 批注；主控终裁 3 取乙两全）：流式文本尾在场即量高 0（对标
 * 来源 tui/src/chatwidget/streaming.rs:907-914 tail_lines 非空即
 * hide_status_indicator），隐藏判据与恢复判据均无时间阈值——纯思考期不走
 * 流控制器、状态行在场显活头。隐藏位由 backend 分诊写入（隐藏 = 槽开 ∧ 本帧
 * 文本尾窗写出行数 > 0〔思考标签行不计〕）；恢复 = message_end 摘槽后「回合
 * 仍运行」（本消息 content 携 tool_call 块 ∨ 排队非空 → endStream(true) 立即
 * 恢复态①；否则 endStream(false) 挂「待恢复」位——由下一事件分诊：tool_execution
 * *_start〔setTool 非空〕/ 下一 message_start〔enterThinking〕/ retry_wait_start /
 * agent_end failed〔backend 清隐藏位〕各自恢复）；enterWorking／enterThinking／
 * enterGenerating／enterRetry／enterError／goIdle 连清隐藏位（retry_wait_start
 * 与 failed 期强制可见）。隐藏期「本轮 N」实时读数临时挪 footer 行 1 尾注位
 * （R01 footerItems 增条目 streamingTurnUsage——StatusLine 承载，不新增行）。
 */
import type { CellBuffer, CellStyle, Region, Renderable } from '../../engine/index.js';
import { DIM_STYLE, ellipsize, stringWidth, wrapText } from '../../engine/index.js';
import { formatElapsedCompact, joinSegments } from '../../../contracts/index.js';
import { DEFAULT_THEME, statusStyle, type ResolvedTheme } from '../theme/index.js';
import { HEAD_MARKS } from '../panels/panel-chrome.js';
import {
  approachCompactionRatio,
  compactionDetailLine,
  sweepCompactionRatio,
  type CompactionProgressPhase,
  type CompactionProgressView,
} from './compaction-progress.js';
import { LOADING_FRAME_MS, LOADING_FRAMES } from './loading-glyph.js';
import { shimmerIntensity, shimmerStyleAt, writeSummaryShimmer, type ShimmerBlend } from './shimmer.js';

/**
 * 活动指示样式值域（R21）：bullet = 缺省活动指示形；braille = 可选转轮（settings
 * json activityIndicator 键——host settings-store 反向消费本单源〔NOTIFY_TRIGGER_
 * VALUES 同形先例〕；tui-entry 装配铸值经 TuiBackendOptions 注入）。
 */
export const ACTIVITY_INDICATOR_VALUES = ['bullet', 'braille'] as const;

/** 活动指示样式（值域 = ACTIVITY_INDICATOR_VALUES） */
export type ActivityIndicatorStyle = (typeof ACTIVITY_INDICATOR_VALUES)[number];

/** 非真彩档闪烁段长（ms——对标来源 motion.rs:112 `(elapsed / 600) % 2`） */
const ACTIVITY_BLINK_MS = 600;

/** 详情行帽（对标来源 status_indicator_widget.rs:47 STATUS_DETAILS_DEFAULT_MAX_LINES = 3） */
export const STATUS_DETAILS_MAX_LINES = 3;
/** 详情行首行转折前缀（R28 折叠预览 EXEC_WINDOW_PREFIX 同形——与续行槽同 4 列对齐） */
export const STATUS_DETAILS_PREFIX_FIRST = '  └ ';
/** 详情行续行槽（4 空格 dim） */
export const STATUS_DETAILS_PREFIX_REST = '    ';

/** 态⑤ 压缩中词面（R79——对标来源 chatwidget/compaction.rs:7 COMPACTION_HEADER 同位） */
export const COMPACTION_HEADER = '正在压缩上下文';

/** 态③ 携因头符（九符闭集 ⚠ 位——与 notify warn 档同符；态④「⚠ dim 进状态行」自 R81 由此兑现） */
const RETRY_WARN_MARK = '⚠';

/**
 * 思考相位活头保段余量（律三——07 篇 L271 批注 `H`）：段保整的代价上限——尾段 / 括号段
 * 保整后活头余量低于此列数即让该段（活头本就不超该余量时整段保整）。CJK 8 字 /
 * ASCII 16 字符：低于此活头不可读，不如让段退场换活头整行宽。
 */
const THINKING_HEADER_KEEP_COLS = 16;

/** 任务行态 + 离场态（idle = 零高度缺席；注⑪⑦：streaming 拆 thinking/generating 双态；R79：第五态 compacting） */
export type TaskLineState = 'idle' | 'working' | 'thinking' | 'generating' | 'retrying' | 'error' | 'compacting';

/** 供数器注入面（backend 装配位——本件零装配知识） */
export interface TaskStatusProviders {
  /** run 累计耗时毫秒（runStartedAt 起、重试续入不清零；null = 无起点诚实缺席） */
  readonly elapsedMs: () => number | null;
  /** 本轮 token 段文本（`本轮 N`——估值器 ⑥c 供数；'' = 缺席缩位，零 token 形） */
  readonly turnTokensText: () => string;
  /** 中断键提示文案（如「按 ESC 取消对话」；'' = 缺席） */
  readonly interruptHint: () => string;
  /** 本地钟（倒计时与耗时段渲染基准——注入位测试确定性） */
  readonly now: () => number;
}

/** header 行分段（layout 产物——写出位按段样式落格） */
interface HeaderLayout {
  /** dim 前导段（态③ 携因形 `⚠ 原因 · `；其余态 ''；整段截断形 ''） */
  readonly leading: string;
  /** header 词（summary_shimmer 扫描范围；超宽截断形含前导整段 ellipsize 产物） */
  readonly header: string;
  /** dim 尾段（态③ 倒计时 ` · Ns 后` / 态①② 本轮段 ` · 本轮 N`；让位后 ''） */
  readonly trailer: string;
  /** dim 括号段（含前导空格；让位后 ''） */
  readonly paren: string;
  /** 内联消息同行段（` · msg` dim；装不下转 overflowLine） */
  readonly inline: string;
  /** 内联消息装不下时另起的一行正文（不含前缀；null = 无） */
  readonly overflowLine: string | null;
  /** 详情行（已按词折 + 帽 3 行末行 …；不含前缀） */
  readonly details: readonly string[];
}

/**
 * 思考相位让位（律三·活头先让——07 篇 L271 批注 2026-12-09 (a)(b)(c)）：两判据定
 * 段去留、活头截余量。活头取自模型思考行、长度不可控；计时与中断提示（括号段）是
 * 状态行核心可供性，活头为辅助语境——故长活头先让。
 * - (a) 括号段保整 ⇔ `avail − w(括号段) ≥ min(H, wH)`，否则整段退场（不截半括号）；
 * - (b) 尾段保整 ⇔ `avail − w(尾段) − (括号段保整 ? w(括号段) : 0) ≥ min(H, wH)`，
 *   否则让（在括号段去留定后判）；
 * - (c) 活头 = `ellipsize(活头, avail − 保整段宽之和)`（不超宽原样）。
 * `min(H, wH)` 项 = 活头全文本就装得下该余量时整段保整（无挤压即无让位）——推论：
 * 活头宽 ≤ `H` 时三段去留与原四级让位链逐字等价（含兜底词「思考中」）。
 * 宽度轴去留序：括号段保整随 `avail` 单调（缺席 → 保整不回翻）；尾段在括号段去留不变的单调区内
 * 单调——括号段由退场转保整的翻转点上尾段可由保整改让、宽度续增后复保（修前四级链在
 * 宽度轴上同序）；输出恒单行（任何宽度量高 1）。
 * 纯函数（measure 与 render 同源调用）。
 */
function thinkingHeaderLayout(
  header: string,
  trailer: string,
  paren: string,
  avail: number,
): { readonly header: string; readonly trailer: string; readonly paren: string } {
  // 保段余量：活头比 H 窄时取活头自身宽——活头全文装得下即整段保整
  const keepRoom = Math.min(THINKING_HEADER_KEEP_COLS, stringWidth(header));
  const parenWidth = stringWidth(paren);
  const trailerWidth = stringWidth(trailer);
  // (a) 括号段保整判据
  const keepParen = avail - parenWidth >= keepRoom;
  // (b) 尾段保整判据（括号段去留定后判）
  const keepTrailer = avail - trailerWidth - (keepParen ? parenWidth : 0) >= keepRoom;
  // (c) 活头截余量（两判据成立时余量 ≥ keepRoom ≥ 0）
  const room = Math.max(0, avail - (keepParen ? parenWidth : 0) - (keepTrailer ? trailerWidth : 0));
  return {
    header: ellipsize(header, room),
    trailer: keepTrailer ? trailer : '',
    paren: keepParen ? paren : '',
  };
}

/**
 * 态⑤ 渲染事件态（组件半边——后端记录机在 backend；07 篇 L271 批注 ⑥「缓动的
 * 锚点属组件事件态」）：`anchorRatio` / `anchorAt` = 上一显示值与其时刻（32ms
 * 渲染期按注入钟现算显示比率）；`reachedRatio` / `generatedChars` 单调（目标回落
 * 不回退——重试是另一次尝试、不是进度倒退）；`easing` 相位的曲线仅由
 * `doneArrivedAt` + `r0` + 注入钟确定（后端采样 `r0` 后随记录留存）。
 */
interface CompactionSmoothing {
  readonly startedAt: number;
  readonly phase: CompactionProgressPhase;
  readonly determinate: boolean;
  readonly reachedRatio: number;
  readonly doneArrivedAt: number | null;
  readonly r0: number | null;
  readonly targetChars: number | null;
  /** 已达已产出读数（单调——条形与读数同取已达值，不得自相矛盾） */
  readonly generatedChars: number | null;
  readonly anchorRatio: number;
  readonly anchorAt: number;
}

/** 取渲染视图形（详情行片段的入参面） */
function viewOfSmoothing(smoothing: CompactionSmoothing): CompactionProgressView {
  return {
    startedAt: smoothing.startedAt,
    phase: smoothing.phase,
    determinate: smoothing.determinate,
    reachedRatio: smoothing.reachedRatio,
    doneArrivedAt: smoothing.doneArrivedAt,
    r0: smoothing.r0,
    generatedChars: smoothing.generatedChars,
    targetChars: smoothing.targetChars,
  };
}

/** 空视图（防御形：态⑤在场而视图缺席——只留阶段词，不造比率） */
function emptyCompactionView(startedAt: number): CompactionProgressView {
  return {
    startedAt,
    phase: 'active',
    determinate: false,
    reachedRatio: 0,
    doneArrivedAt: null,
    r0: null,
    generatedChars: null,
    targetChars: null,
  };
}

/** 任务状态行（量高随态：忙态/终态 header 1 行 + 可选详情行、闲态 0 行——零高度缺席律） */
export class TaskStatusLine implements Renderable {
  /** 状态变更通知（装配层接重绘请求） */
  onChange?: () => void;
  private state: TaskLineState = 'idle';
  /** 实时工具名（态① 优先段；null = 无工具） */
  private toolName: string | null = null;
  /** 态② 思考活状态头（message_update 末思考块最新摘要行——backend 派生注入；
   * null = 缺席兜底「思考中」——挖掘 31 轮 [2] 词面律） */
  private thinkingHeader: string | null = null;
  /** 详情行文本（R78——事件驱动供数位：工具末行输出 / 态⑤ 固定详情；思考相位不受理〔律一〕；null = 零占行） */
  private detailsText: string | null = null;
  /** 行尾内联消息（R78 通用供数位——`(…) · msg` dim；null = 缺席） */
  private inlineMessage: string | null = null;
  /** 重试窗参数（态③——nextAt 绝对时刻，倒计时渲染期现算） */
  private retryAttempt = 0;
  private retryMaxAttempts = 0;
  private retryNextAt = 0;
  /** 态③ 失败原因（R81 携因——backend 已消毒单行化；null = 缺席兜底现行形） */
  private retryReason: string | null = null;
  /**
   * 忙态起点（R21——非真彩档闪烁段序 / 微光相位 / braille 帧位的 elapsed 基准；
   * fresh agent_start 置位、retry 续入不清〔整 run 口径〕、goIdle/enterError 清）
   */
  private busySinceMs: number | null = null;
  /**
   * header 起点与身份（R77——summary_shimmer 相位基准 = 自 header 文本出现起；
   * 同文本不重置——身份键随 header 词变化才重钉；态③ 倒计时数字不入键）
   */
  private headerSinceMs: number | null = null;
  private headerKey: string | null = null;
  /** 态⑤ 压缩起点（R79 独立计时——括号段耗时自此起算） */
  private compactionSinceMs: number | null = null;
  /** 态⑤ 进度渲染事件态（`setCompactionProgress` 供数位唯一写面；null = 无进度视图——防御形） */
  private compactionView: CompactionSmoothing | null = null;
  /** 活动指示样式（R21：缺省 bullet；braille = settings 键装配位注入的可选转轮） */
  private indicatorStyle: ActivityIndicatorStyle = 'bullet';
  /** 态④ 失败原因（失败直呈律 V-0 注②——同句携因；null = 无因裸形） */
  private lastErrorReason: string | null = null;
  /** 转轮样式（braille 样式 accent 派生——主题单源，setTheme 重建） */
  private spinnerStyle: Readonly<CellStyle> = Object.freeze({ fg: DEFAULT_THEME.accent });
  /**
   * 错误终态样式（态④ `✗ 失败 · 原因` 整行）：status 单源工厂 Failure 档（R82——
   * 07 篇 L196 符号册 ✗ 词条「件 12 态④」+ L207「status 消费位恒 bold」；主题 ×
   * 状态合流批迁入——修前 error 前景无 bold）。态③ ⚠ 与原因段维持 dim（L271 态③
   * 着色句 R82 加注「可按警告语义着位」为许可非律——本批不改色，详合流批回执）。
   */
  private errorStyle: Readonly<CellStyle> = statusStyle('failure', DEFAULT_THEME);
  /** 通用扫光混色对（theme.shimmer 定值——供 bullet 活动指示使用，非真彩档退 600ms 交替） */
  private shimmerBlend: ShimmerBlend | undefined = DEFAULT_THEME.shimmer;
  /** 忙态 header 词 summary_shimmer 混色对（theme.summaryShimmer——真彩 ∧ 前景/探测底双齐才定值，否则整段退静态 dim） */
  private summaryShimmerBlend: ShimmerBlend | undefined = DEFAULT_THEME.summaryShimmer;
  /** dim 样式（态③ 携因段与括号段——注⑩：engine 正典单源） */
  private readonly dimStyle: Readonly<CellStyle> = DIM_STYLE;
  /** 动效门（挖掘 35 轮 B2+B4——false = 禁用形：转轮退 • dim 静态符 + tick
   * 零通知〔07 §4.1 呈现面动效门控〕；backend 装配单源注入，缺省 true） */
  private animationsEnabled = true;
  /**
   * 流式尾在场隐藏位（R80——07 §4.1 L219 流式尾在场隐藏律）：true = 量高 0 零
   * 写出（流式文本尾在场期）；态迁移连清（enter* 族见头注），endStream(false)
   * 挂「待恢复」位保持——由下一事件分诊。
   */
  private streamTailHidden = false;
  private readonly providers: TaskStatusProviders;

  constructor(providers: TaskStatusProviders) {
    this.providers = providers;
  }

  /** 主题换装（backend injectTheme 单源路——accent / 态④ 派生样式重建 + 扫光
   * 混色对随行〔色域档/探测面换装即换扫光档〕） */
  setTheme(theme: ResolvedTheme): void {
    this.spinnerStyle = Object.freeze({ fg: theme.accent });
    this.errorStyle = statusStyle('failure', theme);
    this.shimmerBlend = theme.shimmer;
    this.summaryShimmerBlend = theme.summaryShimmer;
  }

  /** 动效门控（挖掘 35 轮 B2+B4——backend 构造后早于首 render 注入；真源 =
   * settings.json animations 键 + env BERRY_AGENT_TUI_ANIMATIONS 逐次覆盖） */
  setAnimations(enabled: boolean): void {
    this.animationsEnabled = enabled;
  }

  /**
   * 活动指示样式（R21——backend 装配单源注入：settings.json activityIndicator
   * 键，缺省 bullet；braille = 保留的可选转轮样式）。换装即时生效（下一帧
   * 重画——不触通知：装配位早于首 render 注入，运行期换装由调用侧请帧）。
   */
  setActivityIndicatorStyle(style: ActivityIndicatorStyle): void {
    this.indicatorStyle = style;
  }

  /** 量高：闲态零高度缺席、流式尾在场隐藏期零高度（R80）、思考相位恒 1 行（律一——详情行与内联溢出行不出）、其余态 header 1 行 + 内联溢出行 + 详情行（R78） */
  measure(width: number): number {
    if (this.state === 'idle' || this.streamTailHidden || width <= 0) return 0;
    const layout = this.layout(width);
    return 1 + (layout.overflowLine !== null ? 1 : 0) + layout.details.length;
  }

  /** 流式尾在场隐藏位观测（backend 路由层断言消费——R80） */
  get isStreamTailHidden(): boolean {
    return this.streamTailHidden;
  }

  /**
   * 流式尾在场隐藏位写入（R80——backend message_start／update／agent_end failed
   * 分诊位）：同值零通知（流中逐 delta 重提——同词零重绘律）；态⑤ 守恒——
   * 压缩在场不改写压缩头（隐藏即改写），忽略。
   */
  setStreamTailHidden(hidden: boolean): void {
    if (this.state === 'compacting') return;
    if (this.streamTailHidden === hidden) return;
    this.streamTailHidden = hidden;
    this.onChange?.();
  }

  /**
   * 流式窗关（message_end 摘槽——R80 恢复判据）：归态①；visibleNow = 本消息
   * content 携 tool_call 块 ∨ 排队非空 → 立即恢复可见；false → 挂「待恢复」位
   * （隐藏位不动——由下一事件分诊恢复）。态⑤ 守恒——压缩在场不改写。
   */
  endStream(visibleNow: boolean): void {
    if (this.state === 'compacting') return;
    this.state = 'working';
    this.thinkingHeader = null;
    this.detailsText = null; // 详情行连清（态迁移连清律）
    if (visibleNow) this.streamTailHidden = false;
    this.onChange?.();
  }

  /** 当前态观测面（backend 路由层与断言消费） */
  get taskState(): TaskLineState {
    return this.state;
  }

  /** 忙态观测（指示驱动闸——终态 error 与离场 idle 不推帧；态⑤ 压缩中亦忙） */
  get isBusy(): boolean {
    return (
      this.state === 'working' ||
      this.state === 'thinking' ||
      this.state === 'generating' ||
      this.state === 'retrying' ||
      this.state === 'compacting'
    );
  }

  /**
   * 态④ 原因位只读观测（07 篇 L271 批注 ③「记录建立拍④快照的唯一读位」）：
   * 快照在场判据由后端取 `taskState === 'error'` 判定，本值只作快照内容——
   * 裸形（`✗ 失败`）时为 null、与「无快照」不同层（null 快照 = 在场裸形）。
   */
  get errorReason(): string | null {
    return this.lastErrorReason;
  }

  /**
   * 当前转轮帧观测面（braille 样式——R77 帧按墙钟推导：自忙态起点 elapsed ÷
   * 100ms 取帧，与 tick 节拍无关；起点缺席按 elapsed 0 首帧）
   */
  get frame(): string {
    const elapsed = this.busySinceMs === null ? 0 : Math.max(0, this.providers.now() - this.busySinceMs);
    return LOADING_FRAMES[Math.floor(elapsed / LOADING_FRAME_MS) % LOADING_FRAMES.length]!;
  }

  /** 态① 正在对话中（agent_start / retry_wait_end(resumed) 驱动；工具段让位律同状态行；R80 连清隐藏位） */
  enterWorking(): void {
    if (this.state === 'compacting') return; // R79 守恒律——压缩在场不改写压缩头
    this.state = 'working';
    this.toolName = null;
    this.thinkingHeader = null; // 活头连清（工具段相位无活头——态迁移连清律）
    this.detailsText = null; // 详情行连清（R78）
    this.retryReason = null;
    this.streamTailHidden = false;
    // 忙态起点：fresh run 置位（null → now）；retry 续入/resumed 不清（整 run 口径——闪烁段序不跳）
    if (this.busySinceMs === null) this.busySinceMs = this.providers.now();
    this.onChange?.();
  }

  /** 态② 思考中（注⑪⑦ 细分双态之一——message_start 起跑缺省 / thinking 尾块
   * 维持；assistant 流式窗口开，message_end 归态①）。活头重置（新段起步语义
   * ——块界清头重建的组件半边，backend 下一条带可读行的 update 重提）；
   * R80 隐藏态槽内单调锁（07 篇 L220 ⑦ & L272 ②）：可选 streamTailHidden 同
   * enterGenerating 原子承接隐藏位——交错重入思考且单调锁已生效时传 true，严禁先清
   * false 触 onChange 再由外层重设，确保同步直出模式零 0↔1 中间帧翻转；未传仍清 false。 */
  enterThinking(streamTailHidden?: boolean): void {
    if (this.state === 'compacting') return; // R79 守恒律
    this.state = 'thinking';
    this.thinkingHeader = null;
    this.detailsText = null; // 详情行连清（态迁移连清律——思考相位本就不受理详情）
    this.retryReason = null;
    this.streamTailHidden = streamTailHidden ?? false;
    if (this.busySinceMs === null) this.busySinceMs = this.providers.now();
    this.onChange?.();
  }

  /** 态② 生成中（注⑪⑦ 细分双态之二——text 尾块词面迁移一次；message_end 归态①；
   * R80：可选 streamTailHidden 同原子置位，避免同步直出模式先出一帧「生成中」再隐藏） */
  enterGenerating(streamTailHidden?: boolean): void {
    if (this.state === 'compacting') return; // R79 守恒律
    this.state = 'generating';
    this.thinkingHeader = null; // 活头退场（text 相位只辖 thinking 词面——挖掘 31 轮 [2]）
    this.detailsText = null; // 详情行连清（态迁移连清律）
    this.retryReason = null;
    if (streamTailHidden !== undefined) this.streamTailHidden = streamTailHidden;
    if (this.busySinceMs === null) this.busySinceMs = this.providers.now();
    this.onChange?.();
  }

  /**
   * 态③ 重试中（retry_wait_start / 切焦复原驱动——attempt 将续入序号 / nextAt 绝对
   * 时刻；R80 强制可见）。R81 携因：reason = agent_end failed 的 errorMessage
   * 持有档（backend 已 singleLineHeader 消毒）——在场出 `⚠ 原因 · 重试中 …`
   * （⚠ 与原因段 dim），缺席兜底现行形；超宽经文案段 ellipsize 帽收口。
   */
  enterRetry(attempt: number, maxAttempts: number, nextAt: number, reason?: string): void {
    if (this.state === 'compacting') return; // R79 守恒律
    this.state = 'retrying';
    this.retryAttempt = attempt;
    this.retryMaxAttempts = maxAttempts;
    this.retryNextAt = nextAt;
    this.retryReason = reason !== undefined && reason.trim() !== '' ? reason : null;
    this.detailsText = null; // 详情行连清（R78——退避窗无详情供数）
    this.streamTailHidden = false; // 退避窗强制可见（R80）
    // 忙态起点缺席即补（Wave 1b 冷读闸甲-3：切焦往返 onRepaint 经 goIdle → enterRetry
    // 复原态③时，不补起点则 elapsed 恒 0、非真彩指示冻结在 • 不随拍推进）
    if (this.busySinceMs === null) this.busySinceMs = this.providers.now();
    this.onChange?.();
  }

  /** 态④ 错误终态（retry_wait_end aborted/exhausted 揭示——红 ✗ 驻留至下个 agent_start；
   * reason = 失败直呈律（07 §4.1 V-0 注②）同句原因——agent_end failed 的
   * errorMessage 经持有档揭示位供入，缺席兜底裸形；R80 强制可见；R79：终态不被
   * 压缩头覆盖——enterError 覆盖态⑤） */
  enterError(reason?: string): void {
    this.state = 'error';
    this.toolName = null;
    this.thinkingHeader = null; // 活头连清（终态词面独立——不残留流中活头）
    this.detailsText = null;
    this.retryReason = null;
    this.streamTailHidden = false;
    this.compactionSinceMs = null;
    this.compactionView = null;
    this.busySinceMs = null; // 忙态起点清（终态——下一 fresh run 重钉）
    this.headerKey = null; // 离场清 header 相位基准（R77——跨回合再入同 header 重起 600ms 起扫延迟）
    this.headerSinceMs = null;
    this.lastErrorReason = reason !== undefined && reason !== '' ? reason : null;
    this.onChange?.();
  }

  /** 离场（agent_end completed/aborted——零高度缺席；态⑤ 压缩收尾同路） */
  goIdle(): void {
    this.state = 'idle';
    this.toolName = null;
    this.thinkingHeader = null; // 活头连清（repaint 清账既有律——流中窗内下一 delta 重建）
    this.detailsText = null;
    this.retryReason = null;
    this.streamTailHidden = false;
    this.compactionSinceMs = null;
    this.compactionView = null;
    this.busySinceMs = null; // 忙态起点清（离场——下一 fresh run 重钉）
    this.headerKey = null; // 离场清 header 相位基准（R77——跨回合再入同 header 重起 600ms 起扫延迟）
    this.headerSinceMs = null;
    this.onChange?.();
  }

  /**
   * 态⑤ 压缩中入态（R79——backend 记录建立拍驱动；2026-12-09 进度呈现律翻档）：
   * 词面「正在压缩上下文」；独立计时起点（startedAt = 记录身份键与计时起点 /
   * 缺席取注入钟——括号段耗时自此起算，闲态也可入）；详情行不再写固定文案、
   * 由同位随后的 `setCompactionProgress` 供数（记录建立拍例外：入态盖④同拍）。
   * 守恒律——在场期间 enterWorking／enterThinking／enterGenerating／enterRetry／
   * setTool／流式隐藏位等改写位皆早退，终态④（enterError）覆盖。
   */
  enterCompacting(startedAt?: number): void {
    this.state = 'compacting';
    this.compactionSinceMs = startedAt ?? this.providers.now();
    this.busySinceMs = this.compactionSinceMs; // 指示位相位起点随压缩起点（独立计时）
    this.toolName = null;
    this.thinkingHeader = null;
    this.retryReason = null;
    this.detailsText = null; // 详情行由进度视图现算（不再是固定文案）
    this.streamTailHidden = false;
    this.compactionView = null; // 旧视图不承接（换装由随后供数重建）
    this.onChange?.();
  }

  /**
   * 态⑤ 进度供数（2026-12-09 上下文压缩进度呈现律——07 篇 L271 批注 ⑤⑥；
   * 后端记录机 → 组件的唯一写面，归放行栏 ⑧）：
   * - 入场 / 换装（无同键视图）：锚点 = `active`/`closing` 取已达比率（入态拍）、
   *   `easing` 取视图 `r0`（重建路）——任务行已呈⑤、量高不变；
   * - 同键连续帧：锚点前移（同拍显示值），目标 = 单调已达比率（目标回落不回退，
   *   读数同律）；`active → closing` 迁移拍显示比率连续（从锚点续走衰减尾）；
   *   `done` 到达拍转 `easing`：采样播放前显示值入 `r0`，随后自 `doneArrivedAt`
   *   扫满；
   * - 动效关 = 逐档跳变（`active`/`closing` 显示 = 已达比率、`easing` 即满）。
   * 返回调用拍现算的显示比率——`done` 拍采样面（后端入记录 `r0`）。
   */
  setCompactionProgress(view: CompactionProgressView): number {
    const nowMs = this.providers.now();
    const current = this.compactionView;
    if (this.state !== 'compacting' || current === null || current.startedAt !== view.startedAt) {
      // 入场 / 换装：旧件的锚点不承接（计时与条形皆自新件起算）
      const easingIn = view.phase === 'easing' && view.r0 !== null;
      const anchorRatio = easingIn ? view.r0! : view.reachedRatio;
      const anchorAt = easingIn && view.doneArrivedAt !== null ? view.doneArrivedAt : nowMs;
      this.state = 'compacting';
      this.compactionSinceMs = view.startedAt;
      this.busySinceMs = view.startedAt;
      this.toolName = null;
      this.thinkingHeader = null;
      this.detailsText = null;
      this.retryReason = null;
      this.streamTailHidden = false;
      this.compactionView = {
        startedAt: view.startedAt,
        phase: view.phase,
        // `done` 缓动期恒确定形（入场后仍不定形而 done 到达 = 条形自空格转确定形扫满）
        determinate: view.determinate || view.phase === 'easing',
        reachedRatio: view.reachedRatio,
        doneArrivedAt: view.doneArrivedAt,
        r0: view.r0,
        targetChars: view.targetChars,
        generatedChars: view.generatedChars,
        anchorRatio,
        anchorAt,
      };
      const display = this.compactionDisplayRatio(this.compactionView, nowMs);
      this.onChange?.();
      return display;
    }
    // 同键连续供数：迁移前显示值（同一注入钟——`easing` 起点采样面）
    const preDisplay = this.compactionDisplayRatio(current, nowMs);
    const next: CompactionSmoothing = {
      ...current,
      phase: view.phase,
      determinate: current.determinate || view.determinate || view.phase === 'easing',
      reachedRatio: Math.max(current.reachedRatio, view.reachedRatio),
      targetChars: view.targetChars ?? current.targetChars,
      generatedChars:
        view.generatedChars === null
          ? current.generatedChars
          : Math.max(current.generatedChars ?? 0, view.generatedChars),
    };
    let transitionedToEasing = false;
    if (view.phase === 'easing' && current.phase !== 'easing') {
      const r0 = view.r0 ?? preDisplay;
      Object.assign(next, {
        doneArrivedAt: view.doneArrivedAt ?? nowMs,
        r0,
        anchorRatio: r0,
        anchorAt: view.doneArrivedAt ?? nowMs,
      });
      transitionedToEasing = true;
    } else if (view.phase === 'easing') {
      // 重建路：r0 由视图供、曲线自 doneArrivedAt 续算
      const r0 = view.r0 ?? current.r0 ?? preDisplay;
      const arrivedAt = view.doneArrivedAt ?? current.doneArrivedAt ?? nowMs;
      Object.assign(next, { doneArrivedAt: arrivedAt, r0, anchorRatio: r0, anchorAt: arrivedAt });
    } else {
      // `active` / `closing`：锚点前移（显示比率连续——迁移拍无上跳 / 回落）
      Object.assign(next, { doneArrivedAt: null, r0: null, anchorRatio: preDisplay, anchorAt: nowMs });
    }
    this.compactionView = next;
    this.onChange?.();
    return transitionedToEasing ? preDisplay : this.compactionDisplayRatio(next, nowMs);
  }

  /** 态⑤ 显示比率（渲染期现算——动效关逐档跳变；`easing` 限拍扫满、`active`/`closing` 指数趋近） */
  private compactionDisplayRatio(smoothing: CompactionSmoothing, nowMs: number): number {
    if (!this.animationsEnabled) return smoothing.phase === 'easing' ? 1 : smoothing.reachedRatio;
    if (smoothing.phase === 'easing' && smoothing.doneArrivedAt !== null && smoothing.r0 !== null) {
      return sweepCompactionRatio(smoothing.r0, nowMs - smoothing.doneArrivedAt);
    }
    return approachCompactionRatio(smoothing.anchorRatio, smoothing.reachedRatio, nowMs - smoothing.anchorAt);
  }

  /** 实时工具名（tool_execution_start → name；null 清——态① 优先段；R80：非空
   * 置入即恢复可见——「待恢复」位由工具相位分诊；R79 守恒——压缩在场忽略） */
  setTool(name: string | null): void {
    if (this.state === 'compacting') return;
    this.toolName = name;
    if (name !== null) this.streamTailHidden = false;
    this.onChange?.();
  }

  /** 思考活状态头（message_update 末思考块最新摘要行——R29/spec-97；setTool
   * 同族注入面：backend 消毒后供入，null/空串归一缺席——同值零通知（同词零重绘
   * 律——流中逐 delta 重提、恒头一零重绘）；R79 守恒——压缩在场忽略） */
  setThinkingHeader(text: string | null): void {
    if (this.state === 'compacting') return;
    const next = text !== null && text !== '' ? text : null;
    if (this.thinkingHeader === next) return;
    this.thinkingHeader = next;
    this.onChange?.();
  }

  /**
   * 详情行文本（R78——供数 = 工具末行输出〔进度面板已为该工具建行时 backend 不调〕
   * 等事件驱动供数位；backend 已消毒单行化）：null/空白 = 零占行；同值零通知。
   * 态⑤ 守恒——压缩在场详情行由进度视图现算（`setCompactionProgress` 单写面），
   * 外部供数忽略。
   * 态② thinking 不受理（律一·量高恒一——2026-12-09 思考相位任务行稳定呈现律：
   * 思考供数位退役，不存不留零通知，态迁移后无陈详情复现）。
   */
  setDetailsText(text: string | null): void {
    if (this.state === 'compacting' || this.state === 'thinking') return;
    const next = text !== null && text.trim() !== '' ? text : null;
    if (this.detailsText === next) return;
    this.detailsText = next;
    this.onChange?.();
  }

  /** 行尾内联消息（R78 通用供数位——`(…) · msg` dim；装不下整段时转 `  └ ` 另起一行） */
  setInlineMessage(message: string | null): void {
    const next = message !== null && message.trim() !== '' ? message.trim() : null;
    if (this.inlineMessage === next) return;
    this.inlineMessage = next;
    this.onChange?.();
  }

  /**
   * 推帧（装配层定时驱动——仅忙态有意义；闲态/终态零变化零通知；禁用形
   * 零推帧零通知——静止回退，态变/供数变才触重绘〔挖掘 35 轮 B2+B4〕）。
   * R77：转轮帧按墙钟推导——tick 不推帧位，只通知重绘（微光相位与闪烁段序
   * 渲染期按注入钟现算）。
   */
  tick(): void {
    if (!this.animationsEnabled) return;
    if (!this.isBusy) return;
    if (this.streamTailHidden) return; // 隐藏期零重绘（R80——量高 0 帧无可见变化）
    this.onChange?.();
  }

  /**
   * 活动指示落格（R21 三形）：动效关 → dim `•` 静态；braille 样式 → 转轮帧
   * accent（帧按墙钟推导）；真彩档（shimmerBlend 在场）→ 微光 `•`（单字素扫光
   * ——带外基色恒 bold、带心向探测 bg 混 t×0.9）；非真彩 → 600ms 段序偶 `•`
   * 默认前景 / 奇 `◦` dim（elapsed 自忙态起点；起点缺席〔防御〕按 now 归 0 段）。
   */
  private writeIndicator(buffer: CellBuffer, row: number, col: number): void {
    if (!this.animationsEnabled) {
      buffer.writeText(row, col, '•', this.dimStyle);
      return;
    }
    if (this.indicatorStyle === 'braille') {
      buffer.writeText(row, col, this.frame, this.spinnerStyle);
      return;
    }
    const nowMs = this.providers.now();
    if (this.shimmerBlend !== undefined) {
      buffer.writeText(row, col, '•', shimmerStyleAt(shimmerIntensity(0, 1, nowMs), this.shimmerBlend));
      return;
    }
    const elapsed = this.busySinceMs === null ? 0 : Math.max(0, nowMs - this.busySinceMs);
    if (Math.floor(elapsed / ACTIVITY_BLINK_MS) % 2 === 0) buffer.writeText(row, col, '•');
    else buffer.writeText(row, col, '◦', this.dimStyle);
  }

  /** header 词（summary_shimmer 扫描范围——态③ 取「重试中 第 n/N 次」；态① 工具段优先 / ② 活头·生成中 / ⑤ 压缩中） */
  private headerText(): string {
    switch (this.state) {
      case 'retrying':
        return `重试中 第 ${this.retryAttempt}/${this.retryMaxAttempts} 次`;
      case 'thinking':
        return this.thinkingHeader ?? '思考中'; // 活头在场替位、缺席兜底现词面（挖掘 31 轮 [2]——不硬造）
      case 'generating':
        return '生成中';
      case 'compacting':
        return COMPACTION_HEADER;
      default:
        return this.toolName !== null
          ? `${HEAD_MARKS.tool} ${this.toolName} …` // ⚙ 单源走头符表 tool 位（选型翻档只改一处）
          : '正在对话中';
    }
  }

  /** 态③ 倒计时段（` · Ns 后`——本地钟现算：窗尽 clamp 0s，resumed 事件随后续到达） */
  private retryCountdownText(): string {
    const secondsLeft = Math.max(0, Math.ceil((this.retryNextAt - this.providers.now()) / 1000));
    return ` · ${secondsLeft}s 后`;
  }

  /** header 身份键（R77 相位基准——同文本不重置；态③ 倒计时数字不入键） */
  private headerKeyOf(header: string): string {
    return this.state === 'retrying' ? `retry:${this.retryAttempt}/${this.retryMaxAttempts}` : header;
  }

  /** 括号段（dim——` (1m 02s · 按 ESC 取消对话)`；两段各自缩位，双缺席无括号；态⑤ 耗时自压缩起点独立计时、**不咨询中断提示**——压缩不可取消，`按 esc 取消对话` 失实） */
  private parenText(): string {
    if (this.state === 'compacting') {
      if (this.compactionSinceMs === null) return '';
      return ` (${formatElapsedCompact(Math.max(0, this.providers.now() - this.compactionSinceMs))})`;
    }
    const raw = this.providers.elapsedMs();
    const elapsed = raw === null ? '' : formatElapsedCompact(raw);
    const hint = this.providers.interruptHint();
    // 空段过滤 + 「 · 」串接 = joinSegments 单源语义（filter 旧形即其语义）；
    // 双缺席 inner 为空串 → 无括号（守卫在 return 行）
    const inner = joinSegments(elapsed, hint);
    return inner === '' ? '' : ` (${inner})`;
  }

  /**
   * 行布局（measure 与 render 共用——宽度分配单源）：
   * 段序 = 前导（态③ `⚠ 原因 · ` dim）→ header 词 → 尾段（态③ 倒计时 / 态①②
   * 本轮段 dim）→ 括号段 dim → 内联消息 dim。态② thinking 走律三·活头先让
   * （thinkingHeaderLayout）；其余态让位律：全段装不下时**尾段先让**（态③ 倒计时
   * 段先让——原因段保真，R81；态① 本轮段同理），括号段装不下整段退场（不截半
   * 括号）；仍超宽时 header 核心词保整、原因段经 ellipsize 帽截断（再不够整段
   * ellipsize），该级尾段一并让。内联消息装不下同行转另起一行（对标 hook_overflow；
   * 思考相位不出该行）。
   */
  private layout(width: number): HeaderLayout {
    const nowMs = this.providers.now();
    const header = this.headerText();
    const key = this.headerKeyOf(header);
    if (key !== this.headerKey) {
      this.headerKey = key;
      this.headerSinceMs = nowMs; // 新头重钉相位起点（R77——同文本不重置）
    }
    const withReason = this.state === 'retrying' && this.retryReason !== null;
    const leading = withReason ? `${RETRY_WARN_MARK} ${this.retryReason} · ` : '';
    const turnTokens = this.providers.turnTokensText();
    const trailer =
      this.state === 'retrying'
        ? this.retryCountdownText()
        : this.state === 'working' || this.state === 'thinking' || this.state === 'generating'
          ? turnTokens === ''
            ? ''
            : ` · ${turnTokens}`
          : '';
    const paren = this.parenText();
    const base = 2; // 活动指示 1 列 + 间隔 1 列
    const avail = Math.max(0, width - base);
    const total = (segments: string[]): number => segments.reduce((sum, segment) => sum + stringWidth(segment), 0);
    const fits = (segments: string[]): boolean => total(segments) <= avail;
    // 律一：思考相位详情行集恒空（setDetailsText 已不受理——量高单源处的第二道闸）；
    // 态⑤：单行进度读数（让位梯在 compaction-progress 内收口，恒单行）
    const detailLines =
      this.state === 'thinking'
        ? []
        : this.state === 'compacting'
          ? this.compactionDetailLines(width)
          : this.detailLines(width);
    let leadingOut = leading;
    let headerOut = header;
    let trailerOut = trailer;
    let parenOut = '';
    if (this.state === 'thinking') {
      // 律三·活头先让（07 篇 L271 批注——段保整判据 + 活头截余量，见 thinkingHeaderLayout）
      const yielded = thinkingHeaderLayout(header, trailer, paren, avail);
      headerOut = yielded.header;
      trailerOut = yielded.trailer;
      parenOut = yielded.paren;
    } else if (fits([leading, header, trailer, paren])) {
      parenOut = paren;
    } else if (fits([leading, header, paren])) {
      parenOut = paren;
      trailerOut = ''; // 尾段先让（R81 让位律——态③ 倒计时段先让、原因段保真；态① 本轮段同理）
    } else if (fits([leading, header, trailer])) {
      // 括号段装不下——整段退场（不截半括号），尾段保留
    } else {
      // 超宽：括号与尾段皆让——header 核心词保整、原因段帽截断；再不够整段 ellipsize
      // （2026-12-09 顺带勘正：本支原漏清尾段——末级且活头未占满余量时尾段接在活头之后、
      // 被网格截成半尾段残片；四级链末级语义「括号与尾段皆让」自此成文，此处补清）
      trailerOut = '';
      if (withReason) {
        const fixed = total([RETRY_WARN_MARK, ' ', ' · ', header]);
        if (fixed < avail) {
          leadingOut = `${RETRY_WARN_MARK} ${ellipsize(this.retryReason ?? '', avail - fixed)} · `;
        } else {
          leadingOut = '';
          headerOut = ellipsize(`${leading}${header}`, avail);
        }
      } else {
        headerOut = ellipsize(header, avail);
      }
    }
    const used = base + total([leadingOut, headerOut, trailerOut, parenOut]);
    const inlineText = this.inlineMessage === null ? '' : ` · ${this.inlineMessage}`;
    const inlineFits = inlineText !== '' && used + stringWidth(inlineText) <= width;
    return {
      leading: leadingOut,
      header: headerOut,
      trailer: trailerOut,
      paren: parenOut,
      inline: inlineFits ? inlineText : '',
      // 律一：思考相位内联溢出行不出（装不下即整段缺席——同行段在不改量高的前提下维持）；
      // 态⑤ 同律（进度读数在场——量高恒 2 不得被溢出行改写）
      overflowLine:
        this.state !== 'thinking' &&
        this.state !== 'compacting' &&
        inlineText !== '' &&
        !inlineFits &&
        width > STATUS_DETAILS_PREFIX_FIRST.length
          ? ellipsize(this.inlineMessage ?? '', width - STATUS_DETAILS_PREFIX_FIRST.length)
          : null,
      details: detailLines,
    };
  }

  /** 详情行折行（R78——`  └ ` 首行 + 4 空格续行同 4 列前缀：内容宽 = 宽 − 4；帽 3 行末行 `…`） */
  private detailLines(width: number): string[] {
    if (this.detailsText === null) return [];
    const contentWidth = width - STATUS_DETAILS_PREFIX_FIRST.length;
    if (contentWidth <= 0) return [];
    const wrapped = wrapText(this.detailsText, contentWidth, { hangingIndent: false });
    if (wrapped.length <= STATUS_DETAILS_MAX_LINES) return wrapped;
    const capped = wrapped.slice(0, STATUS_DETAILS_MAX_LINES);
    const last = capped[STATUS_DETAILS_MAX_LINES - 1] ?? '';
    capped[STATUS_DETAILS_MAX_LINES - 1] = ellipsize(`${last}…`, contentWidth);
    return capped;
  }

  /**
   * 态⑤ 进度详情行（2026-12-09 压缩进度呈现律 ⑤——恒单行、不走 R78 按词折 /
   * 3 行帽 / 续行；让位梯与两形文案在 `compaction-progress` 单源收口）。
   * 视图缺席 = 防御形（只留阶段词——不造比率）；`width ≤ 4` 守卫形 = 详情行
   * 缺席（量高 1，登记项）。
   */
  private compactionDetailLines(width: number): string[] {
    const contentWidth = width - STATUS_DETAILS_PREFIX_FIRST.length;
    if (contentWidth <= 0) return [];
    const nowMs = this.providers.now();
    const elapsedMs = this.compactionSinceMs === null ? 0 : Math.max(0, nowMs - this.compactionSinceMs);
    const smoothing = this.compactionView;
    if (smoothing === null) {
      const line = compactionDetailLine({
        view: emptyCompactionView(this.compactionSinceMs ?? nowMs),
        displayRatio: 0,
        elapsedMs,
        animations: this.animationsEnabled,
        contentWidth,
      });
      return line === null ? [] : [line];
    }
    const line = compactionDetailLine({
      view: viewOfSmoothing(smoothing),
      displayRatio: this.compactionDisplayRatio(smoothing, nowMs),
      elapsedMs,
      animations: this.animationsEnabled,
      contentWidth,
    });
    return line === null ? [] : [line];
  }

  /** 落位（左起：活动指示/✗ + header 分段 + dim 尾段/括号段/内联消息 → 内联溢出行 → 详情行；只写 region 内行） */
  render(buffer: CellBuffer, region: Region): void {
    if (this.state === 'idle' || this.streamTailHidden || region.width <= 0 || region.height <= 0) return;
    if (this.state === 'error') {
      // 态④：红 ✗ 终态——无指示无括号（失败腿不写 footer 用量尾注——V-3 注⑧
      // 已退役，用量经行1 累计槽；速度段亦退役 V-4 注⑪⑦）；失败直呈律
      // （V-0 注②）同句携因 `✗ 失败 · 原因`（缺席裸形兜底）；原因行宽帽 = 段帽
      // （ellipsize 一句话帽——不溢行产漂账物理行）
      const text = this.lastErrorReason === null ? '✗ 失败' : `✗ 失败 · ${this.lastErrorReason}`;
      buffer.writeText(region.row, region.col, ellipsize(text, region.width), this.errorStyle);
      return;
    }
    const layout = this.layout(region.width);
    // 活动指示位（R21 三形——见 writeIndicator）
    this.writeIndicator(buffer, region.row, region.col);
    let col = region.col + 2;
    if (layout.leading !== '') buffer.writeText(region.row, col, layout.leading, this.dimStyle);
    col += stringWidth(layout.leading);
    if (layout.header !== '') {
      const elapsed = this.headerSinceMs === null ? 0 : Math.max(0, this.providers.now() - this.headerSinceMs);
      if (this.state === 'retrying' && !this.animationsEnabled) {
        // 门禁用形（B2）：态③ 整段 dim（注⑩ 静态降存在感语义——门辖外保留）
        buffer.writeText(region.row, col, layout.header, this.dimStyle);
      } else {
        writeSummaryShimmer(
          buffer,
          region.row,
          col,
          layout.header,
          elapsed,
          this.animationsEnabled,
          this.summaryShimmerBlend,
        );
      }
    }
    col += stringWidth(layout.header);
    if (layout.trailer !== '') buffer.writeText(region.row, col, layout.trailer, this.dimStyle);
    col += stringWidth(layout.trailer);
    if (layout.paren !== '') buffer.writeText(region.row, col, layout.paren, this.dimStyle);
    col += stringWidth(layout.paren);
    if (layout.inline !== '') buffer.writeText(region.row, col, layout.inline, this.dimStyle);
    let nextRow = region.row + 1;
    if (layout.overflowLine !== null && nextRow < region.row + region.height) {
      buffer.writeText(nextRow, region.col, STATUS_DETAILS_PREFIX_FIRST, this.dimStyle);
      buffer.writeText(nextRow, region.col + STATUS_DETAILS_PREFIX_FIRST.length, layout.overflowLine, this.dimStyle);
      nextRow += 1;
    }
    layout.details.forEach((line, index) => {
      if (nextRow + index >= region.row + region.height) return;
      const prefix = index === 0 ? STATUS_DETAILS_PREFIX_FIRST : STATUS_DETAILS_PREFIX_REST;
      buffer.writeText(nextRow + index, region.col, prefix, this.dimStyle);
      buffer.writeText(nextRow + index, region.col + prefix.length, line, this.dimStyle);
    });
  }
}
