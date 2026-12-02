/**
 * 件 8 /history 全屏回看器（07 §4.1 呈现面件 8——批 10f-4 特性腿）：
 * 副屏只读内容件（OverlayContent——经 AltScreenHost 装载入 1049 备屏）。
 *
 * - **数据源 = 复用主屏同一渲染管线**（07 件 8 条款）：history() 注入拉取的
 *   全量 durable 正文投影 → LiveTranscript 全量档（blockCap = Infinity——
 *   恒一致的是管线非范围，主屏按滚动帽 / 回看器全量）→ renderBlockStyledLines
 *   带样式行集（同输入同行集、零第二渲染器）；瞬时面（状态行/todo/活动面板）
 *   不进回看器——数据腿只有 durable 投影，结构上即不进；
 * - **快照档 v1**（条款）：行集构造后静态——回看期新事件不进副屏（无追加
 *   路），返回主屏全帧补显（resumeMain 自持）；活体跟随挂账未落；
 * - **键盘滚动**（首版键盘先行——滚轮随鼠标批接）：ScrollView 装载
 *   （↑/↓/PgUp/PgDn/Home/End——折叠与偏移算术恒归 ScrollView，样式呈现经
 *   writeSlice 覆写接缝注入，零第二滚动引擎）；
 * - **鼠标选区 + 滚轮**（2026-09-11 鼠标解码批 mu-2——07 件 8 细则）：线性
 *   选区（press 左键锚定 → motion 按住拖动扩展 → release 触发复制），锚/焦点
 *   存逻辑行 + 行内 UTF-16 下标（渲染无关坐标系——滚动/重折/resize 后仍指同
 *   一正文位）；release 行间拼 LF 经 onCopy 注入柄写出（OSC 52——装配层铸序
 *   列）；选区帽 64 KiB 按明文 UTF-8 字节数计，超帽拒复制 + 底行提示常显至
 *   选区清除；视口外命中（头行/底铬/滚动条列）零动作；搜索框在场拖选禁用
 *   （输入模态优先）；双击词选/越视口自动滚动/滚动条拖拽挂账不预造。滚轮归
 *   ScrollView wheel 消费路（搜索在场也照常滚——禁的是拖选）；
 * - **搜索三动作**（条款锁能力不锁键位——缺省 Ctrl+Shift+F）：开（搜索框
 *   在场——Editor 单行档复用，IME/粘贴/字素光标白得）/ 跳匹配（Enter 下一、
 *   Shift+Enter 上一、循环；当前匹配反色高亮）/ 关（Esc——高亮清、查询文
 *   本保留续搜）；
 * - **退出让位判据**（条款）：q/Esc 退出只在搜索框不在场时消费——否则打
 *   不出字母 q；
 * - **分页加载**（挖掘 52 轮件 A——大史不全量驻留）：onLoadOlder 注入在场时
 *   openHistory 只装尾窗（HISTORY_PAGE_MESSAGES 帽 + user 轮次边界切窗），
 *   上滚到顶触发续页 prepend（行号账平移 + 视口锚定不跳）；不溢出一屏时
 *   render 尾自动补满（页帽 HISTORY_AUTO_LOAD_MAX_PAGES）；占位行 = 头行下
 *   固定行位（不进 ScrollView 行集——结构性不污染搜索域/行位账/选区坐标
 *   系）四态词面；注入缺席 = 全量单发静态档（兼容锁——旧装配/测试零扰动）；
 * - **副屏键面补丁**（与主屏同键面——07 §4.3 输入路由拦截链条款）：Ctrl+C
 *   = 打断在飞 run（滤 kitty release）、Ctrl+D = 退出（先收副屏——onExit
 *   先于 onQuit；搜索框有文不退，与主屏空框闸同律）。
 */
import type { CellBuffer, CellStyle, InputEvent, MouseEvent, Region } from '../../engine/index.js';
import { graphemeWidth, splitGraphemes, stringWidth } from '../../engine/index.js';
import { ScrollView } from '../scroll/scroll-view.js';
import { Editor } from '../editor/editor.js';
import { Keymap } from '../keys/registry.js';
import { hintLine } from '../keys/hint.js';
import { prefixDisplayWidth, type VisualSegment } from '../editor/visual-lines.js';
import { fitLine } from '../row-segments.js';
import { LiveTranscript, renderBlockStyledLines, shortIdOf, forkEditAnchorsOf } from '../backend/transcript.js';
import type {
  ApprovalDecisionLineInput,
  HistoryPageData,
  ModelChangeLineInput,
  NoticeLineInput,
  ReviewLineInput,
  TodoSnapshotLineInput,
} from '../backend/transcript.js';
import type { StyledLine } from '../backend/ansi-rows.js';
import type { OverlayContent } from '../overlay/overlay.js';
import type { AgentMessage, UiForkEditAnchor } from '../../../contracts/index.js';
import { sessionColor, type ResolvedTheme } from '../theme/index.js';
import { DEFAULT_THEME } from '../theme/index.js';
import { DIM_STYLE } from '../../engine/index.js';
import { HEAD_MARKS, renderViewerHintBar } from '../panels/panel-chrome.js';
import { loadingGlyph, loadingNextFrameDelay } from '../status/loading-glyph.js';

/** 回看器装配选项 */
export interface HistoryViewerOptions {
  /** 会话归属（呈现会话短 id——header 行） */
  readonly sessionId: string;
  /** 全量 durable 正文投影（history() 注入拉取的快照——构造后静态，快照档 v1） */
  readonly messages: readonly AgentMessage[];
  /**
   * 审批决策行载荷（挖掘 31 轮 [1]——回看重建路决策行）：在场时随
   * loadProjection 按 seq 归位；缺席 = 既有零决策行形（兼容锁——旧装配/测试
   * 零扰动）。
   */
  readonly decisions?: readonly ApprovalDecisionLineInput[];
  /**
   * todo 快照块载荷（挖掘 35 轮 B8——回看重建路 todo-snapshot）：在场时随
   * loadProjection 按 seq 归位（同一签名闸）；缺席 = 既有零快照块形
   * （兼容锁——旧装配/测试零扰动）。
   */
  readonly todoSnapshots?: readonly TodoSnapshotLineInput[];
  /**
   * 模型切线块数据（挖掘 52 轮件 B——modelChangesOf 同源注入）：loadProjection
   * 按 seq 归位；缺席 = 既有零切线块形（兼容锁——旧装配/测试零扰动）
   */
  readonly modelChanges?: readonly ModelChangeLineInput[];
  /**
   * 宿主通知块数据（挖掘 53 轮件 C——noticesOf 同源注入）：loadProjection
   * 按 seq 归位；缺席 = 既有零通知块形（兼容锁——旧装配/测试零扰动）
   */
  readonly notices?: readonly NoticeLineInput[];
  /**
   * 评审卡数据（35 池件 9——reviewsOf 同源注入）：loadProjection 按 seq
   * 归位；缺席 = 既有零评审卡形（兼容锁——旧装配/测试零扰动）
   */
  readonly reviews?: readonly ReviewLineInput[];
  /** 行集构建折宽锚（开屏时终端列宽——渲染期 ScrollView 按实际 region 宽重折） */
  readonly columns: number;
  /** markdown 主题（批 10i——行集构建档与主屏同板；缺席 DEFAULT_THEME 旧形） */
  readonly theme?: ResolvedTheme;
  /** 退出回看器（q/Esc/Ctrl+D——装配接线：收副屏〔AltScreenHost close〕） */
  readonly onExit: () => void;
  /** 打断在飞 run（Ctrl+C 副屏键面补丁——与主屏同键面，装配柄透传） */
  readonly onInterrupt?: (sessionId: string) => void;
  /** 退出进程（Ctrl+D——先收副屏〔onExit 已先调〕再转装配退出柄） */
  readonly onQuit?: () => void;
  /** OSC 52 复制写出柄（release 选区触发——onExit/onInterrupt 装配柄同形先例；装配层包 buildOsc52Copy 铸序列） */
  readonly onCopy?: (text: string) => void;
  /**
   * 键位注册表注入（批 10k 遗漏修——搜索行子编辑器同册）：缺席 = 子编辑器
   * 自建缺省册（单测语义）；装配位注入会话册——用户覆盖对子编辑器同样生效。
   */
  readonly keymap?: Keymap;
  /**
   * 回溯编辑回调（挖掘 36 轮件 8 回溯 fork 批——session-rewind-fork）：在场 +
   * 锚非空才有「e 回溯」键行为（缺席注入律）；Enter 确认 = 先收屏（onExit）
   * 再 fire 本回调（exit-then-async——异步链与回执路由归上游 wrapper，viewer
   * 不持 promise）。签名 void——fire-and-forget。
   */
  readonly onForkEdit?: (anchor: UiForkEditAnchor) => void;
  /**
   * 更早页拉闭包（挖掘 52 轮件 A——分页加载）：注入在场才有分页行为，缺席 =
   * 全量单发静态档（兼容锁——旧装配/测试零扰动）。真身 = backend 闭包
   * （切窗纯函数复执——回看快照档下零 I/O）；异步签名面向未来异步源。
   */
  readonly onLoadOlder?: (beforeSeq: number) => Promise<HistoryPageData>;
  /** 首窗更早页游标（挖掘 52 轮件 A——openHistory 切尾窗产物；null/缺席 = 已到最早零分页占位） */
  readonly nextBeforeSeq?: number | null;
  /**
   * 异步请帧（挖掘 52 轮件 A——prepend 回执/失败态落位后重画：viewer 不自驱
   * 重画；装配接 altHost requestRepaint——openSessions 同柄同律）。
   */
  readonly requestRepaint?: () => void;
  /**
   * 加载位转轮三注入（R21——braille 转轮迁加载位；2026-12-02 TUI 对标 Codex
   * 批 07 篇 L271）：now = 活钟（更早页拉起点起算 elapsed；测试注入固定钟；
   * 缺省 Date.now）；animationsEnabled = 动效门（settings.json animations 键装配
   * 位注入；缺省 true；false = 静态 `◌` 零帧调度）；scheduleFrame = 渲染期下一
   * 帧请求柄（装配接 backend scheduleAltFrame；缺席 = 静态首帧零动画）——与
   * requestRepaint 同「viewer 不自驱重画」纪律。
   */
  readonly now?: () => number;
  readonly animationsEnabled?: boolean;
  readonly scheduleFrame?: (delayMs: number) => void;

  /**
   * 开屏即进回溯选择态（R10 esc esc 回溯——2026-12-02 TUI 对标 Codex 批 07 §4.1
   * L245 翻档注；codex tui/src/app_backtrack.rs:10-15 次击「开紧凑转录浏览、
   * 高亮最近用户消息」）：在场且锚非空时构造即 forkActive、光标落**尾锚**（最近
   * 提问——与 e 键进入的首锚位分立）；←/→ 在选择态与 ↑/↓ 同义步进。缺席 =
   * 常态开屏现行行为零变。
   */
  readonly initialForkSelect?: boolean;
}

/** 搜索匹配定位（逻辑行 + UTF-16 区间〔start 含 end 不含〕） */
interface MatchSpan {
  readonly line: number;
  readonly start: number;
  readonly end: number;
}

/** 选区定位点（逻辑行 + 行内 UTF-16 下标——渲染无关坐标系：滚动/重折/resize 后仍指同一正文位） */
interface SelPoint {
  readonly line: number;
  readonly col: number;
}

/** 当前匹配高亮样式（整段反色——视口内最强存在感；选区高亮同载体叠加） */
const MATCH_STYLE: Readonly<CellStyle> = Object.freeze({ inverse: true });
/** 提示行样式（dim——存在感弱于正文） */
const HINT_STYLE: Readonly<CellStyle> = DIM_STYLE;
/** 常态底行键面提示（拼装走 hintLine 单源——07 §4.4 律三全局统一形） */
const HINT_TEXT = hintLine('q/esc 返回', 'ctrl+shift+f 搜索', '↑↓/pgup/pgdn/home/end 滚动', '拖选复制');
/** 选区帽（64 KiB——07 件 8 细则码面缺省参数；计量面 = 选中明文 UTF-8 字节数，与 xterm 100,000 解码后上限同基准）。挂账解挂批①起 /memory 管理面同值单源引用（export——零重抄条款） */
export const SELECTION_CAP_BYTES = 64 * 1024;
/** 超帽底行提示（spec 定文——常显至选区清除；/memory 管理面同文单源引用） */
export const SELECTION_CAP_NOTICE = '选区过大未复制';
/**
 * 不溢出自动续拉页帽（挖掘 52 轮件 A 规范③）：开屏一屏装下（无溢出可滚）时
 * render 尾自动补拉更早页直到溢出/到最早/到帽——防极矮视口无限拉全史驻留
 * （帽后用户上滚手动续页）。测试面消费故导出。
 */
export const HISTORY_AUTO_LOAD_MAX_PAGES = 5;

/** key 事件窄化（其他事件形归各分路——text/ime/paste） */
function asKey(event: InputEvent): (InputEvent & { kind: 'key' }) | null {
  return event.kind === 'key' ? (event as InputEvent & { kind: 'key' }) : null;
}

/** 无修饰命名键判（让位判据与退出键消费的判据面） */
function isPlainKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/**
 * 长度保形小写（挖掘 28 轮 [5]）：搜索比对副本与原文逐 UTF-16 下标对齐的
 * 保证——变长小写字（İ U+0130 → i+U+0307，1 码元→2）使小写副本坐标
 * indexOf 的匹配区间在原文坐标消费时右漂（高亮/跳转同漂）。等长全串快路
 * （长度不变的串与全串 toLowerCase 逐字节等价——希腊尾 sigma 语境归一等
 * 全保留）+ 变长串逐码点保形回退（变长位保原字——诚实 miss 优于坐标漂
 * 移；查询同源保形，İ 查询照匹配 İ 原字）。
 */
function lowercaseAligned(text: string): string {
  const full = text.toLowerCase();
  if (full.length === text.length) return full;
  let out = '';
  for (const ch of text) {
    const lower = ch.toLowerCase();
    out += lower.length === ch.length ? lower : ch;
  }
  return out;
}

/**
 * 回看器内容件：ScrollView 子类（滚动/折叠/偏移算术继承）+ OverlayContent
 * （副屏 root——render 直收全屏 region，量高不经布局路）。
 */
export class HistoryViewer extends ScrollView implements OverlayContent {
  private readonly sessionId: string;
  private readonly shortId: string;
  /** 带样式行集（分页 prepend 可变——挖掘 52 轮件 A 前为构造后静态；快照档语义维持：回看期新事件不进副屏，prepend 只是同快照更早页） */
  private styledLines: StyledLine[];
  /** 行集明文小写副本（搜索比对预算——构造期铸首窗 + prepend 前插；长度保形见 lowercaseAligned） */
  private plainLowerLines: string[];
  private readonly onExit: (() => void) | undefined;
  private readonly onInterrupt: ((sessionId: string) => void) | undefined;
  private readonly onQuit: (() => void) | undefined;
  private readonly onCopy: ((text: string) => void) | undefined;

  /* ---- 搜索态（开/跳/关三动作状态机） ---- */
  private searchOpen = false;
  private readonly searchEditor: Editor;
  /** 会话键位册（单行守卫册驱动判据用——与 searchEditor 同实例） */
  private readonly keymap: Keymap;
  private matches: readonly MatchSpan[] = [];
  private matchIndex = -1;
  /** 退出闭锁（同批多事件只退一次——q 与 Esc 竞发的防御位） */
  private exited = false;

  /* ---- 选区态（press 锚定 → motion 扩展 → release 复制——线性选区状态机） ---- */
  private selAnchor: SelPoint | null = null;
  private selFocus: SelPoint | null = null;
  /** 底行提示文案（超帽拒复制——常显至选区清除；null = 常态键面提示） */
  private selectionNotice: string | null = null;

  /* ---- 回溯选择态（挖掘 36 轮件 8 回溯 fork 批——session-rewind-fork） ---- */
  /** 回溯锚（forkEditAnchorsOf 单源产物；1:1 对账不齐降级 [] 禁用回溯面；prepend 后逐窗重验） */
  private forkAnchors: UiForkEditAnchor[];
  /** user 块行区间账（styledLines 行下标 [from,to)——与锚同序保 paired；prepend 平移+前插） */
  private forkBlockRows: { from: number; to: number }[];
  /** 选择态在场旗（e 进入 / Esc·q 退出 / Enter 确认即退场） */
  private forkActive = false;
  /** 当前选中锚下标（进入 = 首锚 0；步进端点 clamp） */
  private forkIndex = 0;
  /** 回溯编辑回调（缺席 = e 键无效——缺席注入律） */
  private readonly onForkEdit: ((anchor: UiForkEditAnchor) => void) | undefined;

  /* ---- 分页态（挖掘 52 轮件 A——上滚到顶加载更早页 prepend） ---- */
  /** 更早页拉闭包（缺席 = 静态全量档零分页零占位——兼容锁） */
  private readonly onLoadOlder: ((beforeSeq: number) => Promise<HistoryPageData>) | undefined;
  /** 更早页游标（null = 已到最早；onLoadOlder 缺席时恒 null——双保险单源） */
  private nextBeforeSeq: number | null = null;
  /** 续页拉单飞锁（在飞回执落位前不重发——ensurePreviewOfCursor 同族） */
  private loadingOlder = false;
  /** 拉取失败旗（占位行 failed 态词面源；重试成功清除） */
  private loadFailed = false;
  /** 曾收到拉取回执（终态「已到最早」占位的在场判据——初值 false 零占位不虚报） */
  private loadAttempted = false;
  /** 自动续拉已拉页数（不溢出一屏的自动补满——帽 HISTORY_AUTO_LOAD_MAX_PAGES） */
  private autoPagesLoaded = 0;
  /** 异步请帧（prepend 回执/失败态落位后重画——装配接 altHost requestRepaint） */
  private readonly requestRepaint: (() => void) | undefined;
  /** 加载位转轮三注入（R21）：活钟 / 动效门 / 帧请求柄 + 字形样式（accent 主题单源） */
  private readonly clock: () => number;
  private readonly animationsEnabled: boolean;
  private readonly scheduleFrame: ((delayMs: number) => void) | undefined;
  private readonly loadingGlyphStyle: Readonly<CellStyle>;
  /** 更早页拉起点（R21——转轮 elapsed 基准；null = 不在飞） */
  private loadingSinceMs: number | null = null;
  /** 页级行集构建锚（构造期定格——折宽/主题快照档，prepend 页同锚同板） */
  private readonly pageColumns: number;
  private readonly pageTheme: ResolvedTheme | undefined;

  constructor(options: HistoryViewerOptions) {
    super(); // 无 maxHeight——副屏 root 直收 region 全高
    this.sessionId = options.sessionId;
    this.shortId = shortIdOf(options.sessionId);
    this.onExit = options.onExit;
    this.onInterrupt = options.onInterrupt;
    this.onQuit = options.onQuit;
    this.onCopy = options.onCopy;
    this.onForkEdit = options.onForkEdit;
    // 会话键位册自持（守卫判据与子编辑器同实例——缺席自建缺省册，单测语义）
    this.keymap = options.keymap ?? new Keymap();
    this.pageColumns = options.columns;
    this.pageTheme = options.theme;
    // 首窗行集（buildPageRows 单源——页级独立 loadProjection 零承接账，prepend 复用同路）
    const first = this.buildPageRows(options);
    this.styledLines = first.styled;
    // 回溯锚 + 1:1 对账：锚数（rendersAsUserBlock 同集 + seq 在场）与 user 块数
    // 不齐（无 seq user 消息破坏配对）→ 降级 [] 禁用回溯面（防御位——诚实无键
    // 优于错位配对「所见非所选」）
    const anchors = forkEditAnchorsOf(options.messages);
    this.forkAnchors = anchors.length === first.userRows.length ? anchors : [];
    this.forkBlockRows = first.userRows;
    // 小写副本构造期预算（搜索比对单源——击键只走 indexOf 比对，不对静态行集
    // 逐行重铸小写串；长度保形：与原文逐下标对齐——İ 等变长小写字不破匹配
    // 坐标系，见 lowercaseAligned）
    this.plainLowerLines = first.lower;
    // 分页态初始化（挖掘 52 轮件 A）：注入在场才持有游标（缺席恒 null——双保险，
    // nextBeforeSeq 误传不点燃分页）
    this.onLoadOlder = options.onLoadOlder;
    this.nextBeforeSeq = options.onLoadOlder !== undefined ? (options.nextBeforeSeq ?? null) : null;
    this.requestRepaint = options.requestRepaint;
    // 加载位转轮（R21）：缺省形 = 真钟 + 动效开 + 零调度（静态首帧）
    this.clock = options.now ?? Date.now;
    this.animationsEnabled = options.animationsEnabled ?? true;
    this.scheduleFrame = options.scheduleFrame;
    this.loadingGlyphStyle = Object.freeze({ fg: (options.theme ?? DEFAULT_THEME).accent });
    super.setLines(first.styled.map((line) => line.plain)); // 开屏贴尾（follow 初始 true）
    this.searchEditor = new Editor({
      maxVisibleLines: 1, // 单行档——搜索框
      // minPresentedLines 1 + padRows 0 = 底铬瞬时输入行 opt-out（五件批 A+B
      // 呈现策略辖主 composer 不辖底铬——单行形设计锁，量高恒 1 回归旧几何）
      minPresentedLines: 1,
      padRows: 0,
      // 空稿占位符退役（R-6 参数化续位）：搜索框是功能输入框非消息 composer
      //——composer 占位文「输入消息…」不辖该位，空查询提示符独占
      placeholder: null,
      onChange: () => this.recomputeMatches(),
      keymap: this.keymap, // 同册注入（缺席 = 缺省册单测语义）
    });
    this.searchEditor.setFocused(false);
    // R10 esc esc 入口：开屏即选择态、锚落最近提问（尾锚）——onForkEdit 缺席则不进
    // （无确认路的 选择态是死端——注入缺席律）
    if (options.initialForkSelect === true && options.onForkEdit !== undefined && this.forkAnchors.length > 0) {
      this.forkActive = true;
      this.forkIndex = this.forkAnchors.length - 1;
      const latest = this.forkBlockRows[this.forkIndex];
      if (latest !== undefined) this.scrollToLine(latest.from, 0);
    }
  }

  /**
   * 页级行集构建（挖掘 52 轮件 A——构造首窗与 prepend 页共用单源）：页消息
   * 独立 LiveTranscript（Infinity 帽）+ loadProjection（五族随窗归位——notices
   * 增员 = 挖掘 53 轮件 C、reviews 增员 = 35 池件 9）→ 逐块带样式行 + user
   * 块行位账。页间零承接账——切窗五族切片已保证归位锚域完整。
   */
  private buildPageRows(page: {
    readonly messages: readonly AgentMessage[];
    readonly decisions?: readonly ApprovalDecisionLineInput[];
    readonly todoSnapshots?: readonly TodoSnapshotLineInput[];
    readonly modelChanges?: readonly ModelChangeLineInput[];
    readonly notices?: readonly NoticeLineInput[];
    readonly reviews?: readonly ReviewLineInput[];
  }): { styled: StyledLine[]; userRows: { from: number; to: number }[]; lower: string[] } {
    const transcript = new LiveTranscript({ blockCap: Number.POSITIVE_INFINITY, theme: this.pageTheme });
    transcript.loadProjection(
      page.messages,
      page.decisions,
      page.todoSnapshots,
      page.modelChanges,
      page.notices,
      page.reviews,
    );
    const styled: StyledLine[] = [];
    const userRows: { from: number; to: number }[] = [];
    for (const block of transcript.snapshot) {
      const from = styled.length; // 块首行位（行位账——与锚同序配对）
      styled.push(...renderBlockStyledLines(block, this.pageColumns));
      if (block.kind === 'user') userRows.push({ from, to: styled.length });
    }
    return { styled, userRows, lower: styled.map((line) => lowercaseAligned(line.plain)) };
  }

  /* ---------------- 分页加载（挖掘 52 轮件 A——上滚到顶 prepend 更早页） ---------------- */

  /** 分页占位行在场判据（头行下固定行——四态词面随态换装；静态档零占位不虚报） */
  private placeholderInUse(): boolean {
    return (
      this.onLoadOlder !== undefined &&
      (this.loadingOlder || this.loadFailed || this.nextBeforeSeq !== null || this.loadAttempted)
    );
  }

  /** 占位行词面（四态：在飞 loading / 失败可重试 failed / 有续页 more / 终态 done） */
  private placeholderText(): string {
    if (this.loadingOlder) return '正在加载更早…';
    if (this.loadFailed) return '加载失败，上滚重试';
    if (this.nextBeforeSeq !== null) return '↑ 上滚加载更早';
    return '已到最早';
  }

  /**
   * 加载位占位行（R21——更早页拉在飞）：`<glyph> 正在加载更早…`——glyph accent、
   * label dim（对标来源 sidebar_document.rs:261-266 同形）；帧 = loadingGlyph
   * (elapsed / 动效门)，渲染期经 scheduleFrame 请求下一帧（帧界对齐——宿主合并
   * 调度，viewer 零定时器）。起点缺席（防御）按 elapsed 0 首帧形。
   */
  private writeLoadingLine(buffer: CellBuffer, row: number, col: number, width: number, label: string): void {
    const elapsed = this.loadingSinceMs === null ? 0 : Math.max(0, this.clock() - this.loadingSinceMs);
    const glyph = loadingGlyph(elapsed, this.animationsEnabled);
    if (glyph !== '') {
      buffer.writeText(row, col, glyph, this.loadingGlyphStyle);
      buffer.writeText(row, col + 2, fitLine(label, Math.max(0, width - 2)), HINT_STYLE);
    } else {
      buffer.writeText(row, col, fitLine(label, width), HINT_STYLE);
    }
    const delay = loadingNextFrameDelay(elapsed, this.animationsEnabled);
    if (delay !== null) this.scheduleFrame?.(delay);
  }

  /**
   * 更早页触发（挂点三处：handleEvent 尾 / 滚轮向上路 / render 尾自动续拉）：
   * 判据 = 注入在场 + 游标非空 + 单飞锁 + **到顶**（scrollOffset === 0——溢出态
   * 上滚到顶的用户触发与不溢出一屏装下的自动续拉场景在到顶判据上统一：不溢出
   * 时 offset 恒 0，任何事件到达即触发）。异步回执 prependPage / 失败置
   * loadFailed（游标不动可重试——用户再上滚/到顶事件重发），落位经
   * requestRepaint 请帧（viewer 不自驱重画）。
   */
  private maybeLoadOlder(): void {
    if (this.onLoadOlder === undefined || this.loadingOlder) return;
    if (this.nextBeforeSeq === null) return;
    if (this.scrollOffset !== 0) return;
    const beforeSeq = this.nextBeforeSeq;
    this.loadingOlder = true;
    this.loadFailed = false;
    this.loadingSinceMs = this.clock(); // 转轮起点（R21）
    this.requestRepaint?.(); // 占位行换装 loading 态
    this.onLoadOlder(beforeSeq).then(
      (page) => {
        this.loadingOlder = false;
        this.loadingSinceMs = null;
        this.loadAttempted = true;
        this.prependPage(page);
        this.requestRepaint?.();
      },
      () => {
        this.loadingOlder = false;
        this.loadingSinceMs = null;
        this.loadAttempted = true;
        this.loadFailed = true;
        this.requestRepaint?.(); // 占位行换装 failed 态（重试 = 到顶事件再触发）
      },
    );
  }

  /**
   * 不溢出自动续拉（render 尾挂点——规范③）：一屏装下（scrollPercent() 返
   * null = maxOffset 0）且未到最早时自动补拉更早页，帽 HISTORY_AUTO_LOAD_
   * MAX_PAGES 页（防极矮视口无限拉全史驻留——页帽后用户上滚手动续）。render
   * 每帧过此判据：在飞锁 + 游标 + 页帽三闸防重入，循环天然收敛（溢出即停或
   * 到最早即停）。
   */
  private maybeAutoFill(): void {
    if (this.onLoadOlder === undefined || this.loadingOlder) return;
    if (this.nextBeforeSeq === null) return;
    if (this.autoPagesLoaded >= HISTORY_AUTO_LOAD_MAX_PAGES) return;
    if (this.scrollPercent() !== null) return; // 已溢出——手动档（上滚触发）
    this.autoPagesLoaded += 1;
    this.maybeLoadOlder();
  }

  /**
   * prepend 更早页（分页核心——同步回执落位）：新页独立 loadProjection 渲染
   * （零承接账）→ 行集前插 + 行号账平移（fork 块区间/搜索匹配/选区锚焦点
   * ——坐标系 = 逻辑行，prepend 后全体 +新增行数）→ 视口锚定。
   *
   * 视口锚定两态：**溢出态**显式锚定——记 prepend 前视口首视觉段对应逻辑行，
   * 行集前插后 scrollToLine(旧首逻辑行 + 新增行数)（scrollToLine 呈现口径两遍
   * 折叠——折宽档〔滚动条让列〕翻转天然重算，用户视觉位不跳）；**不溢出态**
   * （自动续拉场景）不动 offset——follow 保持贴尾，最新段恒在屏内，更早内容
   * 上方可滚。
   *
   * fork 锚 1:1 重验（规范⑧）：新页锚数与新页 user 块数配对成功才前插拼接
   * （旧账已验 + 新账现验 = 全账配对——同序拼接保 paired）；配对失败全降级
   * []（诚实无键优于错位配对——构造期对账同律）。
   */
  private prependPage(page: HistoryPageData): void {
    const next = this.buildPageRows(page);
    this.nextBeforeSeq = page.nextBeforeSeq; // 游标收账（空页也收——空窗产物恒 null 游标即终态）
    this.loadFailed = false;
    if (next.styled.length === 0) return; // 空页（防御位——正常切窗到头走游标 null，不产空页重铸）
    // prepend 前视口首视觉段（锚定用——逻辑行 + 段内列位）
    const anchorSeg = this.segmentAt(0);
    const anchorLine = anchorSeg !== null ? anchorSeg.line : 0;
    const anchorCol = anchorSeg !== null ? anchorSeg.startCol : 0;
    const wasOverflowing = this.scrollPercent() !== null;
    const addedLines = next.styled.length;
    // 行号账平移 + 前插（fork 块区间先平移旧账再前插新账——同序保 paired）
    this.forkBlockRows = [
      ...next.userRows,
      ...this.forkBlockRows.map((rows) => ({ from: rows.from + addedLines, to: rows.to + addedLines })),
    ];
    const pageAnchors = forkEditAnchorsOf(page.messages);
    this.forkAnchors = pageAnchors.length === next.userRows.length ? [...pageAnchors, ...this.forkAnchors] : [];
    this.plainLowerLines = [...next.lower, ...this.plainLowerLines];
    this.styledLines = [...next.styled, ...this.styledLines];
    // 搜索匹配：搜索在场时重算（新页行进域）+ 当前匹配保持——内容位随平移后
    // 在重算账里再定位（新页匹配按行序插队在前，直接沿用 matchIndex 会跳到别
    // 的匹配）；不在场时纯平移账（matches 结构性保序——matchIndex 不动即同一
    // 匹配随行平移，当前匹配不跳）
    if (this.searchOpen) {
      const current = this.matchIndex >= 0 ? this.matches[this.matchIndex] : undefined;
      const moved = current !== undefined ? { ...current, line: current.line + addedLines } : undefined;
      this.computeMatches();
      if (moved !== undefined) {
        const at = this.matches.findIndex(
          (m) => m.line === moved.line && m.start === moved.start && m.end === moved.end,
        );
        this.matchIndex = at >= 0 ? at : Math.min(this.matchIndex, this.matches.length - 1);
      }
    } else {
      this.matches = this.matches.map((m) => ({ ...m, line: m.line + addedLines }));
    }
    // 选区锚/焦点平移（逻辑行坐标系——prepend 不改变既有行的相对位置）
    if (this.selAnchor !== null) this.selAnchor = { ...this.selAnchor, line: this.selAnchor.line + addedLines };
    if (this.selFocus !== null) this.selFocus = { ...this.selFocus, line: this.selFocus.line + addedLines };
    // 行集整替 + 视口锚定（溢出态显式锚 pre-prepend 视口首逻辑行）
    super.setLines(this.styledLines.map((line) => line.plain));
    if (wasOverflowing) this.scrollToLine(anchorLine + addedLines, anchorCol);
  }

  /** 量高：头行 + 占位行（分页在场时）+ 视口全量 + 底铬（副屏 root 不经布局路——契约的诚实实现） */
  measure(width: number): number {
    return (
      1 +
      (this.placeholderInUse() ? 1 : 0) +
      super.measure(width) +
      (this.searchOpen ? this.searchEditor.measure(width) : 1)
    );
  }

  /**
   * 落位（副屏全屏 region 自底盘向上三段）：头行（档名 + 会话短 id 会话区分色
   * + 搜索计数）→ 滚动视口（super.render——折叠/偏移/滚动条恒归 ScrollView）→
   * 底铬（搜索在场 = 单行 Editor；否则键面提示行）。
   */
  render(buffer: CellBuffer, region: Region): void {
    if (region.height < 2) return; // 防御位（极小终端——头行 + 视口都不够）
    // 头行：整行（前缀 + 会话短 id）拼好后经 fitLine 收口（viewer 族单源——
    // 窄窗裸直写 = 硬截断无省略号的漏网面）；短 id 段仍携会话区分色——前缀
    // 段裸写 + 其余段着色，两段合计即收口后整行
    const headPrefix = `${HEAD_MARKS.history} 历史回看 · `;
    const headLine = fitLine(`${headPrefix}${this.shortId}`, region.width);
    // 前缀与收口行的公共前缀长：常态 = 整前缀在场；极窄截进前缀域时前缀
    // 段即整行（着色段缺席——零写）
    const prefixLen = headLine.startsWith(headPrefix) ? headPrefix.length : headLine.length;
    buffer.writeText(region.row, region.col, headLine.slice(0, prefixLen));
    if (prefixLen < headLine.length) {
      // 短 id 起列 = 前缀显示宽（CJK 双宽——UTF-16 长度直减不可靠）
      buffer.writeText(region.row, region.col + prefixDisplayWidth(headLine, prefixLen), headLine.slice(prefixLen), {
        fg: sessionColor(this.shortId),
      });
    }
    if (this.searchOpen) {
      // 搜索计数（当前/总数；无匹配如实 0）——右对齐起列按显示宽算（CJK
      // 位数不误算）；窄窗守卫：计数区放不下（宽 < 计数宽 + 末列留白 1）
      // 干脆不写——负起列会被 CellGrid 静默吸收（首字符吞、余段左漂）致
      // 计数左移截断，不如不放
      const count = `${this.matchIndex + 1}/${this.matches.length}`;
      const countWidth = stringWidth(count);
      if (countWidth + 1 <= region.width) {
        const start = Math.max(region.col, region.col + region.width - 1 - countWidth);
        buffer.writeText(region.row, start, count, HINT_STYLE);
      }
    }
    // 滚动视口（头行与底铬之间——分页占位行在场时头行下固定让 1 行、视口下移）
    const chromeBottom = this.searchOpen ? this.searchEditor.measure(region.width) : 1;
    const placeholderArea = this.placeholderInUse() ? 1 : 0;
    const viewHeight = region.height - 1 - placeholderArea - chromeBottom;
    if (viewHeight > 0) {
      // 占位行（固定行位——不进 ScrollView 行集：结构性不污染搜索域/fork 行位
      // 账/选区坐标系；四态词面随分页态换装，dim 同 hint 族；fitLine 收口同头行）；
      // 在飞 loading 形前缀加载转轮（R21——braille 十帧 100ms / 动效关 `◌`）
      if (placeholderArea > 0) {
        if (this.loadingOlder) {
          this.writeLoadingLine(buffer, region.row + 1, region.col, region.width, '正在加载更早…');
        } else {
          buffer.writeText(region.row + 1, region.col, fitLine(this.placeholderText(), region.width), HINT_STYLE);
        }
      }
      super.render(buffer, {
        row: region.row + 1 + placeholderArea,
        col: region.col,
        width: region.width,
        height: viewHeight,
      });
    }
    // 底铬
    if (this.searchOpen) {
      this.searchEditor.setFocused(true);
      this.searchEditor.render(buffer, {
        row: region.row + region.height - chromeBottom,
        col: region.col,
        width: region.width,
        height: chromeBottom,
      });
    } else {
      // 底行：超帽提示优先（常显至选区清除），否则常态键面提示（选择态/回溯
      // 段随注入在场换装——hintText 单源）+ 滚动位置读数（挖掘 31 轮 [5]——仅
      // 常态态在场：超帽提示是行动信息不收口让位；回溯选择态准模态同让位；
      // 搜索在场走 searchEditor 分支〔底铬=输入行〕读数结构性缺席）
      renderViewerHintBar(
        buffer,
        region,
        this.selectionNotice ?? this.hintText(),
        this.selectionNotice === null && !this.forkActive ? this.scrollPercent() : null,
      );
    }
    // 不溢出自动续拉（分页挂点三处之三——render 尾）：帧级判据，在飞锁 + 游标
    // + 页帽三闸防重入；回执是微任务落位（Promise.resolve 也异帧）——render 期
    // 零重入，requestRepaint 请帧续判直到溢出/到最早/到帽收敛
    this.maybeAutoFill();
  }

  /**
   * 事件分发（副屏内容终局消费——未消费键不穿透，模态独占）。
   * 序：Ctrl+C / Ctrl+D 副屏键面补丁 → 搜索开关键 → 搜索在场模态（让位判据：
   * q/Esc 不退出）→ 常态退出键（q/Esc）→ 滚动键（ScrollView）。
   */
  handleEvent(event: InputEvent): boolean {
    if (event.kind === 'mouse') return this.handleMouse(event); // mouse 路（终局消费——模态独占）
    const k = asKey(event);
    if (k !== null && k.phase !== 'release') {
      // Ctrl+C = 打断在飞 run（press/repeat 相动作滤 kitty release——与滚动键/编辑键的相过滤同律）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'c') {
        this.onInterrupt?.(this.sessionId);
        return true;
      }
      // Ctrl+D = 退出（先收副屏再转退出柄；搜索框有文不退——主屏空框闸同律）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'd' && this.searchEditor.model.isEmpty()) {
        this.exit();
        this.onQuit?.();
        return true;
      }
      // 搜索开键（条款锁能力不锁键位）：kitty 轨 ctrl+shift+f；legacy 轨 0x06
      // 归一 ctrl+f（shift 不可辨）——搜索关态两形同判，开态 ctrl+f 让路编辑器
      if (k.ctrl && !k.alt && !k.meta && k.key === 'f' && (k.shift || !this.searchOpen)) {
        if (!this.searchOpen) {
          this.forkActive = false; // 选择态先收（模态互斥——搜索优先，挖掘 36 轮件 8）
          this.openSearch();
        }
        return true; // 已开态的 ctrl+shift+f = no-op（层内终局）
      }
    }
    if (this.searchOpen) {
      // 让位判据（条款）：搜索框在场时 Esc 先关搜索、q 落框内——退出键不消费
      if (k !== null && k.phase !== 'release' && !k.ctrl && !k.alt && !k.meta) {
        if (isPlainKey(k, 'escape')) {
          this.closeSearch();
          return true;
        }
      }
      // enter 族含 alt 修饰（挖掘 26 轮 [3]）+ 册驱动确认键（挖掘 27 轮 [5]/[6]）：
      // 字面 Enter 族（!ctrl/!meta——alt/shift 组合全兼容，alt+enter〔R25 起换行键〕习惯键
      // 与 shift 定向既有锁）或册内 submit/queue-followup 命中（改键面习惯提交键
      // ——修前字面拦截对改键盲视，穿透命中 handleSubmit 全清取文静默丢查询）
      // 同语义归并跳匹配
      if (k !== null && k.phase !== 'release') {
        const confirmHit =
          this.keymap.actionMatches(k, 'editor.submit') || this.keymap.actionMatches(k, 'editor.queue-followup');
        if (confirmHit || (k.key === 'enter' && !k.ctrl && !k.meta)) {
          this.jumpMatch(k.shift ? -1 : 1); // Enter/Alt+Enter 下一、Shift(+Alt)+Enter 上一
          return true;
        }
        // 其余换行键（出厂 ctrl+j / 改键形——非字面 enter）吞：单行框无换行
        // 语义（挖掘 27 轮 [5]：修前穿透插不可见 LF，查询被 LF 污染恒 0 匹配
        // 且已输文本滚出 1 行视口）
        if (this.keymap.actionMatches(k, 'editor.new-line')) {
          return true;
        }
      }
      // 其余（文本/IME/粘贴/编辑键）入搜索框；未消费键层内终局（模态）
      this.searchEditor.handleEvent(event);
      return true;
    }
    // 回溯选择态（挖掘 36 轮件 8 回溯 fork 批——session-rewind-fork）：模态分路
    // ——↑/↓ 在用户消息块间步进（端点 clamp）、Enter 确认（先收屏再回调——
    // exit-then-async）、Esc/q 退选择不退屏（让位判据与搜索模态同律——选择态
    // 在场时不消费退出义）；其余键（PgUp/PgDn/Home/End 等）仍滚动（选择态与
    // 滚动共存条款）
    if (this.forkActive) {
      if (k !== null && k.phase !== 'release' && !k.ctrl && !k.alt && !k.meta) {
        if (isPlainKey(k, 'escape') || isPlainKey(k, 'q')) {
          this.forkActive = false;
          return true;
        }
        if (isPlainKey(k, 'up') || isPlainKey(k, 'left')) {
          // ← = 向旧一步（R10 esc esc 入口——codex app_backtrack.rs:10-15「← / → 选提问」别名）
          this.stepFork(-1);
          return true;
        }
        if (isPlainKey(k, 'down') || isPlainKey(k, 'right')) {
          this.stepFork(1);
          return true;
        }
      }
      // q 文本路（kitty disambiguate 轨纯键打字走 text 事件——key 路镜像同判）
      if (event.kind === 'text' && event.text === 'q') {
        this.forkActive = false;
        return true;
      }
      // 确认键：字面 Enter 族 + 册驱动提交键（与搜索框确认键同判并集——改键
      // 面习惯提交键在回溯选择态同义确认）
      if (k !== null && k.phase !== 'release') {
        const confirmHit =
          this.keymap.actionMatches(k, 'editor.submit') || this.keymap.actionMatches(k, 'editor.queue-followup');
        if (confirmHit || (k.key === 'enter' && !k.ctrl && !k.meta)) {
          this.confirmFork();
          return true;
        }
      }
      this.handleEventSuper(event);
      this.maybeLoadOlder(); // 分页挂点（选择态与滚动共存条款——到顶同触发）
      return true;
    }
    // 回溯进入键（册驱动 history.fork-edit——缺省 e）：回调在场 + 锚非空才有
    // 效（缺席注入律）；key 路 actionMatches + text 路单字符镜像（'?' help 投影
    // 位同构——可打印字符走 text 事件，两路合围）
    if (this.onForkEdit !== undefined && this.forkAnchors.length > 0) {
      if (k !== null && k.phase !== 'release' && this.keymap.actionMatches(k, 'history.fork-edit')) {
        this.enterForkSelect();
        return true;
      }
      const forkKey = this.keymap.keyText('history.fork-edit');
      if (event.kind === 'text' && forkKey.length === 1 && event.text === forkKey) {
        this.enterForkSelect();
        return true;
      }
    }
    // 常态退出键（搜索不在场——让位判据的另一面）：q（text 路为主——kitty
    // disambiguate 轨纯键打字走 text 事件；key 路防御同判）与 Esc
    if (k !== null && k.phase !== 'release') {
      if (isPlainKey(k, 'escape') || isPlainKey(k, 'q')) {
        this.exit();
        return true;
      }
    }
    if (event.kind === 'text' && event.text === 'q') {
      this.exit();
      return true;
    }
    // 滚动键（↑/↓/PgUp/PgDn/Home/End——ScrollView 自持；未消费键终局吞）
    this.handleEventSuper(event);
    this.maybeLoadOlder(); // 分页挂点三处之一（handleEvent 尾——滚动消费后判到顶）
    return true;
  }

  /** super.handleEvent 直呼（子类覆写同名面后仍需触达基类滚动路的显式位） */
  private handleEventSuper(event: InputEvent): void {
    super.handleEvent(event);
  }

  /* ---------------- 鼠标选区（mu-2——07 件 8 细则） ---------------- */

  /**
   * mouse 事件路（副屏内容件终局消费——未消费 mouse 不穿透，模态独占）：
   * 滚轮归 ScrollView（搜索在场也照常滚——禁的是拖选）；选区 = 左键 press
   * 锚定 → motion 扩展 → release 复制（release 后选区高亮保留，下次 press
   * 清除/重锚）。
   */
  private handleMouse(event: MouseEvent): boolean {
    if (event.button === 'wheel-up' || event.button === 'wheel-down') {
      this.handleEventSuper(event); // 滚轮消费路（±3 视觉行——显式滚动路）
      // 分页挂点三处之二（滚轮向上路——归 super 后 return 不回 handleEvent 尾，
      // 需在此显式挂；搜索在场滚轮照常滚，本路同样覆盖）
      if (event.button === 'wheel-up') this.maybeLoadOlder();
      return true;
    }
    if (this.searchOpen) return true; // 搜索框在场拖选禁用（输入模态优先）——吞
    if (event.button !== 'left') return true; // v1 选区只有左键——中/右零动作吞
    if (event.phase === 'press') {
      // 新选区起手：旧选区与超帽提示随清（「常显至选区清除」的清除位）
      this.selectionNotice = null;
      const hit = this.screenToLogical(event.row, event.col);
      this.selAnchor = hit; // 视口外起手 = null（无锚——motion/release 零动作）
      this.selFocus = hit; // 零宽起手（拖动才扩）
      return true;
    }
    if (this.selAnchor === null) return true; // 无锚——motion/release 零动作
    if (event.phase === 'motion') {
      const hit = this.screenToLogical(event.row, event.col);
      if (hit !== null) this.selFocus = hit; // 拖出视口（头行/底铬/滚动条列）保焦点不扩
      return true;
    }
    // release：空选区零动作；超帽拒复制 + 底行提示；在帽行间拼 LF 经注入柄写出
    const text = this.selectionText();
    if (text.length === 0) return true;
    if (Buffer.byteLength(text, 'utf8') > SELECTION_CAP_BYTES) {
      this.selectionNotice = SELECTION_CAP_NOTICE;
      return true;
    }
    this.onCopy?.(text);
    return true;
  }

  /**
   * 屏幕坐标 → 选区定位点（逻辑行 + 行内 UTF-16 下标）：视口外命中（头行/
   * 底铬/滚动条列/界外）返 null 零动作；列反查走字素宽累加（与折叠算术同源
   * ——CJK 双宽对齐，命中字素含半格命中归该字素首）。
   */
  private screenToLogical(row: number, col: number): SelPoint | null {
    const geo = this.viewportGeometry;
    // 头行/占位行/底铬（拖选仅在搜索不在场——底铬恒提示行 1 行；占位行在场时
    // 视口起行下移 1——与 render 让位同账）
    const top = 1 + (this.placeholderInUse() ? 1 : 0);
    if (row < top || row >= top + geo.height) return null;
    if (col < 0 || col >= geo.width) return null; // 界外防御位
    if (this.hitScrollbar(col)) return null; // 滚动条列（溢出让列时末列）零动作
    const seg = this.segmentAt(row - top);
    if (seg === null) return null;
    const text = this.styledLines[seg.line]?.plain ?? '';
    let index = seg.startCol;
    let seen = 0;
    for (const g of splitGraphemes(text.slice(seg.startCol, seg.startCol + seg.length))) {
      if (seen + graphemeWidth(g) > col) break; // 命中字素（含双宽字素半格）归该字素首
      seen += graphemeWidth(g);
      index += g.length;
    }
    return { line: seg.line, col: index };
  }

  /** 选区规范化（锚/焦点 → 升序两端点；无选区 null） */
  private selectionBounds(): readonly [SelPoint, SelPoint] | null {
    if (this.selAnchor === null || this.selFocus === null) return null;
    const flip =
      this.selFocus.line < this.selAnchor.line ||
      (this.selFocus.line === this.selAnchor.line && this.selFocus.col < this.selAnchor.col);
    return flip ? [this.selFocus, this.selAnchor] : [this.selAnchor, this.selFocus];
  }

  /** 选区明文（行间拼 LF——release 复制与帽计量的单源；空选区空串） */
  private selectionText(): string {
    const bounds = this.selectionBounds();
    if (bounds === null) return '';
    const [from, to] = bounds;
    const parts: string[] = [];
    for (let line = from.line; line <= to.line; line++) {
      const plain = this.styledLines[line]?.plain ?? '';
      const start = line === from.line ? from.col : 0;
      const end = line === to.line ? to.col : plain.length;
      parts.push(plain.slice(start, end));
    }
    return parts.join('\n');
  }

  /**
   * 本逻辑行的选中区间（端点含头不含尾；end = Infinity 表行尾开放——跨行尾
   * 段；无选区/异行 null）。writeSlice 高亮与 selectionText 共用此规范化。
   */
  private selectionSpanFor(line: number): { start: number; end: number } | null {
    const bounds = this.selectionBounds();
    if (bounds === null) return null;
    const [from, to] = bounds;
    if (line < from.line || line > to.line) return null;
    return {
      start: line === from.line ? from.col : 0,
      end: line === to.line ? to.col : Number.POSITIVE_INFINITY,
    };
  }

  /* ---------------- 搜索三动作 ---------------- */

  /** 开：搜索框在场 + 按在框文本重算匹配并跳首匹配 */
  private openSearch(): void {
    this.searchOpen = true;
    this.recomputeMatches();
  }

  /** 关：框退场 + 高亮清（查询文本保留——重开续搜的增量检索延续） */
  private closeSearch(): void {
    this.searchOpen = false;
    this.matches = [];
    this.matchIndex = -1;
    this.searchEditor.setFocused(false);
  }

  /** 匹配重算（查询变更路）：全行扫描 + 跳首匹配（比对面 = 构造期预算小写副本——击键零重铸） */
  private recomputeMatches(): void {
    this.computeMatches();
    this.matchIndex = this.matches.length > 0 ? 0 : -1;
    if (this.matchIndex >= 0) this.scrollToLine(this.matches[0]!.line, this.matches[0]!.start);
  }

  /**
   * 匹配计算（纯算——matches 落位不跳转）：全行不区分大小写子串扫描。prepend
   * 后搜索在场时刷新域消费（新页行进域；matchIndex 由消费位自理——重算后新页
   * 匹配按行序插队在前，直接沿用会跳到别的匹配）。
   */
  private computeMatches(): void {
    const query = this.searchEditor.getText();
    const found: MatchSpan[] = [];
    if (query !== '') {
      const q = lowercaseAligned(query);
      for (let i = 0; i < this.plainLowerLines.length; i++) {
        const plain = this.plainLowerLines[i]!;
        let at = plain.indexOf(q);
        while (at !== -1) {
          found.push({ line: i, start: at, end: at + q.length });
          at = plain.indexOf(q, at + 1);
        }
      }
    }
    this.matches = found;
  }

  /** 跳匹配（±1 循环——尾后回首、首前到尾） */
  private jumpMatch(delta: 1 | -1): void {
    if (this.matches.length === 0) return;
    this.matchIndex = (this.matchIndex + delta + this.matches.length) % this.matches.length;
    const m = this.matches[this.matchIndex]!;
    this.scrollToLine(m.line, m.start);
  }

  /** 退出（闭锁——单次） */
  private exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.onExit?.();
  }

  /* ---------------- 回溯选择态（挖掘 36 轮件 8 回溯 fork 批） ---------------- */

  /** 进入选择态：首锚起步 + 滚至块首行（进入位键面提示随 hintText 换装） */
  private enterForkSelect(): void {
    if (this.forkAnchors.length === 0) return; // 防御位（常态路已判——双保险零成本）
    this.forkActive = true;
    this.forkIndex = 0;
    const rows = this.forkBlockRows[0]!;
    this.scrollToLine(rows.from, 0);
  }

  /** 锚步进（±1——两端 clamp 不循环；随动滚至新选中块首行） */
  private stepFork(delta: 1 | -1): void {
    const next = Math.min(this.forkAnchors.length - 1, Math.max(0, this.forkIndex + delta));
    this.forkIndex = next;
    const rows = this.forkBlockRows[next]!;
    this.scrollToLine(rows.from, 0);
  }

  /**
   * 确认回溯（Enter——先收屏再回调，/rewind 选定序同构）：exit 闭锁单次收屏
   * （onExit 装配柄——AltScreenHost close）后才 fire 回调；异步链与回执路由
   * 归上游 wrapper（exit-then-async——viewer 不持 promise 零异步杀面）。
   */
  private confirmFork(): void {
    const anchor = this.forkAnchors[this.forkIndex];
    if (anchor === undefined) return;
    this.forkActive = false;
    this.exit();
    this.onForkEdit?.(anchor);
  }

  /** 本逻辑行是否属当前选中回溯块（writeSlice 整块反色判据——行位账直查） */
  private inForkBlock(line: number): boolean {
    if (!this.forkActive) return false;
    const rows = this.forkBlockRows[this.forkIndex];
    return rows !== undefined && line >= rows.from && line < rows.to;
  }

  /**
   * 底行提示单源（挖掘 36 轮件 8）：选择态 = 专属提示行（紧凑三段——40 列
   * 窄窗全可见）；常态 = 既有键面 + 「e 回溯」段（随回调在场 + 锚非空注入
   * ——缺席零段零行为变）。回溯段排第二位（返回之后、搜索之前）——新键
   * 可发现性优先于既有键枚举，窄窗省略截断先吃搜索段不吃回溯段；回溯段
   * 键名走 keyText 单源（改键面提示随动）。
   */
  private hintText(): string {
    if (this.forkActive) return hintLine('↑↓/←→ 选择', 'enter 确认回溯', 'q/esc 退选择');
    if (this.onForkEdit !== undefined && this.forkAnchors.length > 0) {
      const forkKey = this.keymap.keyText('history.fork-edit');
      if (forkKey.length === 1) {
        return hintLine('q/esc 返回', `${forkKey} 回溯`, 'ctrl+shift+f 搜索', '↑↓/pgup/pgdn/home/end 滚动', '拖选复制');
      }
    }
    return HINT_TEXT;
  }

  /* ---------------- 带样式切片写出（writeSlice 覆写接缝） ---------------- */

  /**
   * 视口切片带样式写出：样式段（管线单源产物）按切片边界分段落格 + 当前匹配
   * 反色高亮叠加。列位经 prefixDisplayWidth 换算（UTF-16 切片下标 → 显示列
   * ——CJK 双宽对齐与折叠算术同源）。
   */
  protected writeSlice(buffer: CellBuffer, region: Region, displayRow: number, seg: VisualSegment): void {
    const styled = this.styledLines[seg.line];
    if (styled === undefined) return;
    const start = seg.startCol;
    const end = seg.startCol + seg.length;
    // 当前匹配与本切片的交叠段（无匹配/异行 = 空区间）
    const match = this.matchIndex >= 0 ? this.matches[this.matchIndex] : undefined;
    const hlStart = match !== undefined && match.line === seg.line ? Math.max(match.start, start) : end;
    const hlEnd = match !== undefined && match.line === seg.line ? Math.min(match.end, end) : start;
    // 选区段（本切片所在逻辑行的选中区间——与当前匹配同 inverse 载体叠加）
    const sel = this.selectionSpanFor(seg.line);
    const selStart = sel !== null ? Math.max(sel.start, start) : end;
    const selEnd = sel !== null ? Math.min(sel.end, end) : start;
    // 回溯选中块（挖掘 36 轮件 8——整块反位：行位账判行属，切片全段在选）
    const forkOn = this.inForkBlock(seg.line);
    const forkStart = forkOn ? start : end;
    const forkEnd = forkOn ? end : start;
    // 分段边界：切片端点 ∪ 样式段端点 ∪ 高亮端点 ∪ 选区端点（升序去重）
    const cuts = new Set<number>([start, end]);
    for (const run of styled.runs) {
      if (run.start > start && run.start < end) cuts.add(run.start);
      if (run.end > start && run.end < end) cuts.add(run.end);
    }
    if (hlStart > start && hlStart < end) cuts.add(hlStart);
    if (hlEnd > start && hlEnd < end) cuts.add(hlEnd);
    if (selStart > start && selStart < end) cuts.add(selStart);
    if (selEnd > start && selEnd < end) cuts.add(selEnd);
    if (forkStart > start && forkStart < end) cuts.add(forkStart);
    if (forkEnd > start && forkEnd < end) cuts.add(forkEnd);
    const bounds = [...cuts].sort((a, b) => a - b);
    const baseCols = prefixDisplayWidth(styled.plain, start);
    for (let i = 0; i + 1 < bounds.length; i++) {
      const from = bounds[i]!;
      const to = bounds[i + 1]!;
      // 段样式：覆写 from 起点的样式段（段间空隙 = 裸文本）
      let style: CellStyle | undefined;
      for (const run of styled.runs) {
        if (run.start <= from && from < run.end) {
          style = run.style;
          break;
        }
      }
      if (from >= hlStart && from < hlEnd) {
        style = style === undefined ? MATCH_STYLE : { ...style, inverse: true };
      }
      if (from >= selStart && from < selEnd) {
        // 选区高亮（与搜索匹配同 inverse 载体——叠加处同 inverse 幂等）
        style = style === undefined ? MATCH_STYLE : { ...style, inverse: true };
      }
      if (from >= forkStart && from < forkEnd) {
        // 回溯选中块整段反位（第三载体叠加——同 inverse 幂等，与匹配/拖选共载体）
        style = style === undefined ? MATCH_STYLE : { ...style, inverse: true };
      }
      buffer.writeText(
        region.row + displayRow,
        region.col + prefixDisplayWidth(styled.plain, from) - baseCols,
        styled.plain.slice(from, to),
        style,
      );
    }
    // R-2 全宽带尾腿（viewer 载体——与 ANSI 载体 EL·BCE 同效）：fillBg 在场
    // → 本切片文本末列到 region 右缘逐格补底（' ' + bg）。切片文本恰满宽时
    // 零宽空转；选区/高亮 inverse 只锚文本区——补底区无字素不参与反色。
    if (styled.fillBg !== undefined) {
      const fillFrom = prefixDisplayWidth(styled.plain, end) - baseCols;
      const width = region.width - fillFrom;
      if (width > 0) {
        buffer.writeText(region.row + displayRow, region.col + fillFrom, ' '.repeat(width), { bg: styled.fillBg });
      }
    }
  }
}
