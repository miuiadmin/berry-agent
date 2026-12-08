/**
 * 多行输入件（Editor 件族组装件）：模型 + 视图组合 + 输入事件分发。
 *
 * 事件面（07 §4.1 引擎节件 6（组件与呈现装配件） 输入件条款 + 批 10c 输入事件模型）：
 * - handleEvent 四路分发（key / text / ime / paste），返回是否消费；
 * - mouse 事件零消费直达 false（主屏零鼠标——到达即吞归上层；2026-09-11
 *   鼠标解码批输入模型扩五分，本件非 mouse 消费方）；
 * - ctrl+c 不消费（返 false 归上层——R26 三态分诊在 backend 路由层①：警告视图
 *   → 问题卡 → 模态 → 回搜态 → 清稿入史 → 中断/退出；本件只司清稿入史面
 *   clearDraftToHistory）；
 * - 键位 dispatch 走 keys/registry 册单源（批 10j 迁册——本件内部键表退役；
 *   动作 id 与缺省键位见 ACTION_CATALOG；用户覆盖装配归 10k）；
 * - 提交键族（R25——2026-12-02 TUI 对标 Codex 批，07 §4.1 L253 翻档注）：裸
 *   Enter 提交；Tab 提交键（editor.queue——入队判据与 `!` 直达稿例外归宿主
 *   onQueueKey 闭包，提交本体经本件 submit() 回调——入史 / 帽 / 清稿 / onSubmit
 *   单源）；换行键集 ctrl+j / ctrl+m / shift+enter / alt+enter（另含裸 Enter
 *   与提交键共键——键序提交先判）；候跑席 editor.queue-followup 无缺省键
 *   （用户自绑后携候跑标记提交）；undo / redo 键族（alt+z / F7 / ctrl 别名与
 *   shift 形重做——模型线性 undo·redo 栈）；
 * - jump 词向两态（ctrl+] / ctrl+alt+] 进入待靶态、下一可打印字符为靶）；
 * - ↑／↓ 翻阅走 R55 导航闸（07 §4.1 L211 翻档注）：草稿空，或光标在全文首／末
 *   且文本等于上次召回条目才翻历史（召回后光标归末）；否则视觉行移动、首／末
 *   视觉行再按落文本首／末；ctrl+p / ctrl+n 同两席（model-cycle 让位）；
 * - kill-ring 消费键（R3 批 10j）：ctrl+y yank / alt+y yankPop——模型原语
 *   直调（环账与 undo 编排归模型）；
 * - 模态编辑拦截层（39 池 P4·L——07 §4.1 R5 mode 域）：默认关；开后仅
 *   normal/pending 态吃 text 字素与 pending 态 escape（态机归 modal-mode.ts，
 *   拦截分诊归本件 interceptModal）。
 */
import type { CellBuffer, InputEvent, KeyEvent, Region, Renderable } from '../../engine/index.js';
import { splitGraphemes } from '../../engine/index.js';
import type { ImageRefContent } from '../../../contracts/index.js';
import { EditorModel, sanitizePastedText } from './editor-model.js';
import { EditorView } from './editor-view.js';
import { EditorModal, type ModalMode } from './modal-mode.js';
import { Keymap } from '../keys/registry.js';

/** 提交选项（候跑位——挂账解挂批 2026-09-15） */
export interface EditorSubmitOptions {
  /**
   * 候跑标记（Tab 入队判据命中形 / 用户自绑 queue-followup 键）：true = busy
   * 期本条显式排队候 run 终态种子新 run（04 §4 SubmitOptions.queueFollowUp
   * 同名位）；idle 期与普通提交同形。R25 ③ 起缺省键形 = Tab（alt+enter 已归
   * 换行键集）。
   */
  readonly queueFollowUp?: boolean;
  /**
   * 候跑斜杠命令件位（R65——04 §4 候跑件两型）：任务中经 Tab 候跑提交的 `/`
   * 命令稿置本位，交宿主按命令件入队而非立即执行或送模型。
   */
  readonly slashCommand?: true;
  /**
   * 敏感形旗（挖掘 37 轮件 3——07 §4.1 两集分立律）：true = 本条提交不入
   * 历史册（内存册 addToHistory 跳过=双跳第一跳）+ 镜像钩携位仍发（第二跳
   * 由持久回调自判）。正常提交路由不携（应答车 sensitive 模式位自动注入）。
   */
  readonly sensitive?: boolean;
  /**
   * `!` 字面量旗（07 §4.1 L362 R18 翻档——2026-12-02 TUI 对标 Codex 批：shell 直达
   * 判据改裸 startsWith('!')，前导空白是用户显式逃逸路）：true = 原稿（展开全文）
   * 以空白起头、trim 后才以 `!` 起头——提交文已 trim（submit 既有语义），后端
   * 凭本旗跳过 shell 直达拦截、按普通文本送模型。行首直接 `!` 与普通文不携。
   */
  readonly literalBang?: boolean;
  /**
   * 原稿以空白起头位（2026-12-02 TUI 对标 Codex 批 R06 裁定——主控：「行首空白
   * 起手不视为命令」对本地命令族与通道命令族一律成立，对标 codex
   * validate_submission 的 input_starts_with_space 直接放行〔slash_input.rs:
   * 74-93〕）：true = 提交前**展开原稿**（未 trim）首字符是空白——宿主据此跳过
   * 一切命令形拦截（退出词 / 本地命令族 / `!` 直达 / 通道命令分派），整稿按
   * 普通消息提交；提交文本自身仍 trim（现行提交语义——尾随空白照旧）。编辑器
   * 自动注入（sensitive 同形——编辑器是唯一见得到清稿前原稿的位）；非空白
   * 起头不携（opts 形零变）。
   */
  readonly leadingWhitespace?: boolean;
}

/** 组件装配面 */
export interface EditorOptions {
  /** 提交回调（trim 后非空才触发；历史入册在组件内先于回调完成） */
  onSubmit?: (text: string, opts?: EditorSubmitOptions) => void;
  /** 内容变更通知（装配层接重绘请求） */
  onChange?: (text: string) => void;
  /**
   * 最大可视行数（backend 构造期按当值行数套帽注入、resize 现值重算——生产装配层
   * 启动快照注入已撤〔第六轮批〕；缺省 8）。inline 主屏自 R69 起注入
   * `editorHeightCapForMode(rows, 'inline')` = `Infinity`（无显式帽——实得高归固定区
   * 牺牲梯末位硬夹）；有限值 = 测试固定帽 / owned 声明帽。
   */
  maxVisibleLines?: number;
  /**
   * 呈现最小高（五件批 A+B 起；2026-12-09 Phase 0 P0-G——缺省规范值 1：空稿不铺空内容行，
   * composer 总高 = 内容 1 + 上下垫 2 = 3 行，对齐 Codex 空输入框）。底铬瞬时输入行（viewer 导出/搜索行——单行形
   * 设计锁）显式传 1 回归旧几何——A+B 呈现策略辖主 composer 不辖底铬。
   */
  minPresentedLines?: number;
  /**
   * 上下空行垫行数（五件批 A+B——缺省规范值 2：与上方任务状态行/下方面板
   * 族的视觉呼吸垫）。底铬瞬时输入行显式传 0（随 minPresentedLines: 1 成
   * 对——单行档零垫）。
   */
  padRows?: number;
  /**
   * 空稿占位文案（R-6——composer 缺省「输入消息…」；底铬功能输入行显式
   * null 退役：viewer 搜索/导出参数行是功能框非消息 composer，占位文不辖）。
   */
  placeholder?: string | null;
  /** 键位册（批 10j 迁册——缺省缺省册；用户覆盖形装配注入归 10k） */
  keymap?: Keymap;
  /**
   * 持久化史种子（B1——07 §4.1 呈现面件 2 定形注③种子路）：构造期一次性
   * 新→旧序满灌内存史（host 装配根 recentTexts〔启动锚根〕供数——跨进程
   * 存活位）。缺席 = 空史旧形（确定性测试零扰动）。
   */
  historySeed?: readonly string[];
  /**
   * 持久化史镜像钩（B1 写路）：真入册（trim 空与连续去重闸后）时随入册
   * 触发——装配层闭包直写库（写点在编辑器入册位非 host onSubmit 位：ask
   * 应答/退出词/本地命令三叉不达 onSubmit，镜像取编辑器级保两集恒等）。
   * 缺席 = 纯内存旧形；写失败 best-effort 归闭包（不阻塞提交）。
   */
  /**
   * 持久化史镜像钩（B1 写路——真入册时触发；缺席 = 纯内存旧形）。第二参
   * sensitive 位（挖掘 37 轮件 3）：sensitive 形不入内存册但仍携位发钩——
   * 持久回调自判跳写（双跳第二跳）。
   */
  onHistoryAdd?: (text: string, opts?: { sensitive?: boolean }) => void;
  /**
   * 载密 argv 提交判别（61 轮件 C——argv 载密命令输入史双闭锁）：提交原文 →
   * 是否载密命令形（消费例 = /credentials add——值经 argv 明文在场）。谓词
   * 真 = 本条提交 addToHistory 与 onHistoryAdd 双跳全跳，较 sensitiveInput
   * 更严：敏感形镜像钩携 sensitive 位仍发（明文达宿主回调、由回调自判跳
   * 持久写）；载密形镜像钩也不发——明文不出编辑器组件。判别真源由宿主装配
   * 注入（channels 不 import plugins——谓词经本 options 位进，DAG 零新边）；
   * 缺席 = 无载密判别面旧行为零扰动。
   */
  secretSubmission?: (text: string) => boolean;
  /**
   * 入史词面变换缝（56 轮件 1e——重发即真值律）：提交入册（内存册 + B1 镜像
   * 钩同源单值）前的词面变换。消费例 = 剪贴板图占位行剥除——暂存在场的提交
   * 入史剥 `[图片]` 占位行后净稿（图不随史重建，召回重发不携幻影占位词面）；
   * 变换后空串不入册不镜像（image-only 稿零空史目）。缺席 = 恒等（旧形零扰动
   * ——无图会话零开销零漂移）。onSubmit 不经本缝（提交流词面归调用方分诊）。
   */
  historyText?: (text: string) => string;
  /**
   * 提交被帽拒绝时的反馈回调（件 B——挖掘 46 轮）：帽值与实际码点数供
   * 宿主提示行呈现（backend 接 notify error 瞬时行）。缺席 = 静默拒
   * （纯逻辑件可裸构测）；拒绝时 onSubmit 不触发、草稿全量保留。
   */
  onSubmitRejected?: (info: { cap: number; actual: number }) => void;
  /**
   * 提交前门判别（2026-12-02 TUI 对标 Codex 批 R06 未识别命令 / R27 任务门
   * ——两拒形的草稿保全位；帽判同位同序：必在 model.submit() 前，判后置则
   * 草稿已失）。入参 = 提交前**展开原稿**（未 trim——行首空白判据的真源）；
   * 返 true = 阻断本条提交：草稿全量保留（文本 / 粘贴标记 / 光标位）、不入
   * 历史册、镜像钩不发、onSubmit 不触发——反馈行归宿主闭包自发（编辑器只司
   * 键分发，命令面知识零入）。缺席 = 无门（既有提交路零扰动）。
   */
  blockedSubmission?: (draft: string, opts?: EditorSubmitOptions) => boolean;
  /**
   * 提交预检钩（R60——2026-12-03 TUI 对标 Codex 批 3a 规范先行，07 §4.1 L253
   * 批注）：在提交帽与提交前门之后、**清稿与入史之前**调用——返回非空拒因 =
   * 本条提交被拒：草稿与暂存图原地保留、不入历史册（与 R06「拒即不入史」
   * 同律——07 §4.1 L276 对端注）、镜像钩不发、onSubmit 不触发；拒因经
   * onPreflightRejected 回调归宿主呈现（三检——模型不在目录 / 凭证未就绪 /
   * 模型不支持图——的判据全归宿主闭包，编辑器只司钩位）。入参 = 提交前
   * 展开原稿（trim 形）+ 当前暂存图快照（stagedImages 供数；缺席 = 空集）。
   * 缺席 = 无预检（既有提交路零扰动）。命令形提交（退出词 / 本地命令 / `!`
   * 直达）由宿主闭包自判放行——钩对一切提交触发，判据归闭包。
   */
  preflight?: (text: string, images: readonly ImageRefContent[]) => string | null;
  /**
   * 预检拒因反馈回调（R60——缺席 = 静默拒：草稿保留但零呈现；生产装配接
   * notify error 指路）。入参 = preflight 返回的拒因文案。
   */
  onPreflightRejected?: (reason: string) => void;
  /**
   * 暂存图读面（R60——preflight 第二参供数）：宿主闭包回当前暂存图快照；
   * 缺席 = 空集（裸构 / 纯文本件）。
   */
  stagedImages?: () => readonly ImageRefContent[];
  /**
   * 弹回排队末条回调（挖掘 47 轮件 A——alt+↑ 收回编辑）：返回是否消费
   * （true = 已消费不落后续键路；false = 键落终局）。门序判据（应答窗/
   * seam 缺席/草稿非空/空弹）全归宿主闭包——编辑器只司键分发。
   */
  onQueueEditLast?: () => boolean;
  /**
   * Tab 提交键（R25 ① Tab 分职——editor.queue 册位；2026-12-02 TUI 对标
   * Codex 批）：弹层不在场时 Tab 是提交键——入队判据（任务运行中或已有排队
   * → 候跑提交，否则普通提交）与闲态无排队 `!` 直达稿「Tab 无效」例外全归
   * 宿主闭包（queue-edit-last 同律——编辑器只司键分发）；提交本体经本件
   * submit() 回调（入史 / 帽 / 清稿 / onSubmit 单源不动）。返回是否消费
   * （false = 键落终局）；闭包缺席 = Tab 无绑定归终局丢弃（裸构旧形）。
   */
  onQueueKey?: () => boolean;
  /**
   * 模态态翻转通知（39 池 P4·L——07 §4.1 R5 mode 域）：normal/insert/
   * pending 三指示态任一翻转时触发（backend 消费——footer 指示词重建 +
   * DECSCUSR 光标形写出）。态去抖在模态层（同态零发）。
   */
  onModalChange?: () => void;
  /**
   * R64 bashMode 吸收开关（缺省 true——主 composer 启用；副屏底铬搜索 / 导出
   * 编辑器显式传 false 关闭，避免普通 `!` 文本被吸收）
   */
  bashModeEnabled?: boolean;
}

/** 可打印字符键判（jump 待靶态的靶字符判据——无修饰或仅 shift） */
function isPlainCharKey(e: KeyEvent): boolean {
  return e.key.length === 1 && !e.ctrl && !e.alt && !e.meta;
}

/**
 * 提交输入帽（码点数——件 B 挖掘 46 轮）：展开全文（粘贴标记展开单源）
 * 超 1<<20 拒交 + 宿主反馈 + 草稿保留。对齐 codex MAX_USER_INPUT_TEXT_CHARS
 * （protocol/src/user_input.rs:8——chars 计数非字节，代理对计 1）。
 */
const MAX_SUBMIT_CHARS = 1 << 20;

/**
 * 翻页步幅缺省（R69 算术体检）：帽非有限（inline 无显式帽 = `Infinity`）且尚未
 * 渲染过（无内容视口高可取）时的有限步幅——与 `EditorView` 构造缺省帽同值。
 */
const FALLBACK_PAGE_ROWS = 8;

/**
 * 多行输入组件：状态归模型、呈现归视图、本件只做事件分发与装配面。
 */
export class Editor implements Renderable {
  readonly model: EditorModel;
  readonly view: EditorView;
  /** jump 待靶方向（null = 常态） */
  private jumpPending: 'forward' | 'backward' | null = null;
  private readonly onSubmit: ((text: string, opts?: EditorSubmitOptions) => void) | undefined;
  /** 提交帽拒绝反馈钩（件 B——挖掘 46 轮；缺席 = 静默拒） */
  private readonly onSubmitRejected: ((info: { cap: number; actual: number }) => void) | undefined;
  /** 提交前门判别（R06/R27/R65——缺席 = 无门；真 = 阻断本条提交、草稿保留） */
  private readonly blockedSubmission: ((draft: string, opts?: EditorSubmitOptions) => boolean) | undefined;
  /** 提交预检钩（R60——缺席 = 无预检；非空返值 = 拒、草稿保留不入史） */
  private readonly preflight: ((text: string, images: readonly ImageRefContent[]) => string | null) | undefined;
  /** 预检拒因反馈钩（R60——缺席 = 静默拒） */
  private readonly onPreflightRejected: ((reason: string) => void) | undefined;
  /** 暂存图读面（R60——preflight 第二参供数；缺席 = 空集） */
  private readonly stagedImages: (() => readonly ImageRefContent[]) | undefined;
  /** 弹回排队末条钩（47 轮件 A；缺席 = 键落终局无害） */
  private readonly onQueueEditLast: (() => boolean) | undefined;
  /** Tab 提交键钩（R25 ①；缺席 = Tab 无绑定归终局——裸构旧形） */
  private readonly onQueueKey: (() => boolean) | undefined;
  /**
   * 呈现帽现值（`setMaxVisibleLines` 单源随动；inline 主屏自 R69 起 = `Infinity`
   * ——无显式帽）。**不作翻页步幅**：步幅取 `pageSize` 取值器（见下），`Infinity`
   * 只在此留存、不泄入 pageUp / pageDown。
   */
  private capLines: number;
  private readonly keymap: Keymap;
  /** 持久化史镜像钩（B1 写路——真入册时触发；缺席 = 纯内存旧形；sensitive 携位形见 EditorOptions 注） */
  private readonly onHistoryAdd: ((text: string, opts?: { sensitive?: boolean }) => void) | undefined;
  /** 载密 argv 提交判别（61 轮件 C；缺席 = 无载密判别面——全部提交照常两跳） */
  private readonly secretSubmission: ((text: string) => boolean) | undefined;
  /** 入史词面变换缝（56 轮件 1e——重发即真值；缺席 = 恒等旧形） */
  private readonly historyText: ((text: string) => string) | undefined;
  /** 模态态翻转通知（39 池 P4·L；缺席 = 纯逻辑件可裸构测） */
  private readonly onModalChange: (() => void) | undefined;
  /** 模态编辑层（null = 关：零拦截零呈现——默认关拍板句的落码位） */
  private modalLayer: EditorModal | null = null;

  constructor(options: EditorOptions = {}) {
    this.onSubmit = options.onSubmit;
    this.onSubmitRejected = options.onSubmitRejected;
    this.blockedSubmission = options.blockedSubmission;
    this.preflight = options.preflight;
    this.onPreflightRejected = options.onPreflightRejected;
    this.stagedImages = options.stagedImages;
    this.onQueueEditLast = options.onQueueEditLast;
    this.onQueueKey = options.onQueueKey;
    this.onModalChange = options.onModalChange;
    this.capLines = Math.max(1, options.maxVisibleLines ?? FALLBACK_PAGE_ROWS);
    this.keymap = options.keymap ?? new Keymap();
    this.onHistoryAdd = options.onHistoryAdd;
    this.secretSubmission = options.secretSubmission;
    this.historyText = options.historyText;
    this.model = new EditorModel();
    if (options.bashModeEnabled !== undefined) this.model.setBashModeEnabled(options.bashModeEnabled);
    // 持久化史种子（B1 种子路）：构造期一次满灌——缺席 = 空史旧形
    if (options.historySeed !== undefined) this.model.seedHistory(options.historySeed);
    this.model.onChange = (text) => options.onChange?.(text);
    this.view = new EditorView(this.model, {
      maxVisibleLines: options.maxVisibleLines,
      // 呈现策略透传（五件批 A+B 参数化）：缺省 = 规范值——主 composer 零改
      minPresentedLines: options.minPresentedLines,
      padRows: options.padRows,
      placeholder: options.placeholder,
      // R56 ② 搜索行键位提示 keyText 单源（用户覆盖 editor.submit 后随动）
      keyText: (actionId) => this.keymap.keyText(actionId),
    });
  }

  /**
   * 帽随几何重设（批 10k 遗漏修——装配层 resize 编舞调）：呈现帽随动并透传视图；
   * inline 主屏自 R69 传 `editorHeightCapForMode(rows, 'inline')` = `Infinity`（无显式
   * 帽——实得高归固定区牺牲梯末位硬夹）。翻页步幅**不再**与帽同源（R69 算术体检：
   * `Infinity` 泄入 pageUp / pageDown 会令翻页直跳稿首 / 稿尾）——步幅取 `pageSize`
   * 取值器：上次渲染的内容视口高优先（实得可见行——夹态 5 行视口整页 5 行，不翻
   * 过头 / 不足），未渲染过退有限帽、帽非有限退缺省。
   */
  setMaxVisibleLines(cap: number): void {
    const next = Math.max(1, cap);
    this.capLines = next;
    this.view.setMaxVisibleLines(next);
  }

  /**
   * 翻页步幅（有限——R69）：= 上次渲染的内容视口高（`view.visibleRows()`）；
   * 未渲染过（纯逻辑裸构）取呈现帽的有限值；帽非有限（inline `Infinity`）退缺省
   * `FALLBACK_PAGE_ROWS`。越界夹取归 `moveToVisualLine`（target < 0 落稿首、
   * ≥ 视觉行数落稿尾）。
   */
  private get pageSize(): number {
    const visible = this.view.visibleRows();
    if (visible > 0) return visible;
    return Number.isFinite(this.capLines) ? this.capLines : FALLBACK_PAGE_ROWS;
  }

  /* ---------------- 装配面便捷委托 ---------------- */

  /** 聚焦态切换（事件路由器裁决） */
  setFocused(focused: boolean): void {
    this.view.setFocused(focused);
  }

  /** R36 受控子代理只读态禁用占位（R70 同组——宿主 renderFixed 随会话来源同步） */
  setDisabled(disabled: boolean, placeholder?: string): void {
    this.view.setDisabled(disabled, placeholder);
  }

  /** R64 shell 直达提示符态同步（宿主 syncShellMode 翻转后同拍调用——与 model.isBashMode 同源） */
  setShellMode(on: boolean): void {
    this.view.setShellMode(on);
  }

  /**
   * 空稿占位文运行时切换（挖掘 29 轮件 4——backend 应答车换装消费）：语义与
   * 构造期 placeholder 第三参同族（undefined 回缺省 / null 退役 / string 定值）。
   */
  setPlaceholder(text: string | null | undefined): void {
    this.view.setPlaceholder(text);
  }

  /**
   * 应答车敏感模式开关（挖掘 37 轮件 3——tui-backend activateInputAsk/队列
   * 收口位换装）：true = ①view 点符回显（呈现面等宽掩码）+ ②提交路自动
   * 携 sensitive 位（EditorSubmitOptions——双跳豁免的注入位）。复位 false =
   * 普通形全链（入册照旧）。
   */
  setSensitive(on: boolean): void {
    this.sensitiveInput = on;
    this.view.setSensitive(on);
  }

  /** 应答车敏感模式位（setSensitive 换装——提交路注入与 view 回显同源单开关） */
  private sensitiveInput = false;

  /** 提及身份集委托（R63——backend 补全应用位登记后注入 view 着 accent） */
  setMentionTokens(tokens: ReadonlySet<string>): void {
    this.view.setMentionTokens(tokens);
  }

  getText(): string {
    return this.model.getText();
  }

  /** 展开投影（只读——标记行展开回登记原文；外编播种等程序面出稿用——挖掘 32 轮） */
  getExpandedText(): string {
    return this.model.getExpandedText();
  }

  /** R64 规范展开全文（bashMode 时前置 `!` + 标记行展开——外部编辑器播种单源） */
  getEffectiveExpandedText(): string {
    return this.model.getEffectiveExpandedText();
  }

  /** R64 规范全文（bashMode 时前置被吸收的 `!`——宿主 shell 态 / 直达判据 / 入史读位用） */
  getEffectiveText(): string {
    return this.model.getEffectiveText();
  }

  /** R64 bashMode 态查询（宿主 footer 模式槽 / 提示符同步位） */
  isBashMode(): boolean {
    return this.model.isBashMode();
  }

  /** R64 bashMode 吸收开关（input-ask 应答窗与副屏底铬编辑器关闭——普通 `!` 文本不吸收） */
  setBashModeEnabled(on: boolean): void {
    this.model.setBashModeEnabled(on);
  }

  setText(text: string): void {
    // 整稿替换清待靶态（挖掘 26 轮 [2]）：jump 靶属旧稿——外部清稿/回填路
    //（ctrl+d 清空腿 / inputAsk 激活与 abort 残稿清 / 斜杠命令回填）经本面
    // 绕 handleEvent 单源锚，待靶态残留会把用户下一首字素静默吞作跳靶
    this.jumpPending = null;
    this.model.setText(text);
  }

  /**
   * jump 待靶态在场查询（挖掘 27 轮 [4]）：backend 层门判（教学键 `?` 等）
   * 需感知待靶期——待靶中用户下一键是跳靶字符（应入编辑器消费），不得被
   * 上层劫持（私有字段不外露，仅此语义化查询面）。
   */
  hasPendingJump(): boolean {
    return this.jumpPending !== null;
  }

  /**
   * 待靶臂主动同收（56 轮件 ②——ask 开层位陈臂清理）：解除 jump 待靶态。
   * setText 的顺带清（挖掘 26 轮 [2]）覆盖「清稿」语境；本面覆盖「不清稿、
   * 只解除悬置态」语境——模态面板开层：面板期一切事件被层②吃尽，「下一
   * 字素为靶」的续收结构性不可达，臂跨层存活即陈态（收场后首字素被劫）。
   * 纯态清零操作面（幂等——未武装调用零副作用）。
   */
  cancelPendingJump(): void {
    this.jumpPending = null;
  }

  /**
   * 悬空预编辑呈现面同收（56 轮件 ②——ask 开层位组字态丢弃的呈现半边）：
   * 清 model 挂起预编辑。与 decoder.discardPendingPreedit 配对消费（decoder
   * 清组字会话态、本面清呈现态）——单收一半会造劈叉：只清会话 = 冲刷裁决
   * 事件缺席而呈现悬空；只清呈现 = 会话续走而下发组字另起。消费语境同
   * cancelPendingJump（模态面板开层——组字续收结构性不可达）。
   */
  clearPendingPreedit(): void {
    this.model.setPreedit(null);
  }

  /**
   * 历史回搜态在场查询（挖掘 31 轮 [3]）：backend 七守卫门判（escape 让路 /
   * 教学键 / leader arm / 补全抑制等）需感知搜索期——搜索态事件被编辑器
   * 吃尽、稿件被预览占据，上层分诊须让位（hasPendingJump 同形语义化查询面）。
   */
  isSearchingHistory(): boolean {
    return this.model.isSearchingHistory();
  }

  /**
   * 模态编辑开关（39 池 P4·L——`/vim` 命令面消费位）：on = 装模态层（fresh
   * 起 normal 态；重开重置态与寄存器——开关翻转是显式重锚非续态）；off = 卸
   * 模态层（零拦截零呈现——层不在场即无迹）。会话内持久：编辑器实例寿期
   * 即会话寿期，overlay 开关/面板启闭不重建本件（态不丢）；跨进程不持久
   * （开关不落盘）。
   */
  setModalEditing(on: boolean): void {
    if (on) {
      if (this.modalLayer === null) {
        this.modalLayer = new EditorModal(this.model, { onStateChange: () => this.onModalChange?.() });
      }
    } else {
      this.modalLayer = null;
    }
    this.onModalChange?.(); // 开关翻转即同步（装/卸两向——指示与光标形随开关收敛）
  }

  /** 模态现态观测面（null = 关——backend 指示词与 DECSCUSR 形判据位） */
  get modalMode(): ModalMode | null {
    return this.modalLayer === null ? null : this.modalLayer.mode;
  }

  /** 模态开关在场查询（backend 缓存对账位——开关态自省） */
  isModalEditing(): boolean {
    return this.modalLayer !== null;
  }

  /* ---------------- 渲染委托（两段协商直通视图） ---------------- */

  measure(width: number): number {
    return this.view.measure(width);
  }

  /** 帽内内容行数委托（帽内视觉行数 + 回搜行——九勘①单源：分配梯制度位下界 / 夹态判据 / 保底槽三处同取；sweep23-件1 夹帽口径——五件批 A+B） */
  contentRows(): number {
    return this.view.contentRows();
  }

  /** 回搜行数委托（0 / 1——上次量高口径；分配梯末位硬夹下界取 2 的判据位，九勘②） */
  searchRows(): number {
    return this.view.searchRows();
  }

  /**
   * 稿整替世代读面（R69 七勘②——稿整替即清夹高账）：单调计数，`setText` 与快照恢复类
   * （undo／redo、草稿快照恢复 `restoreDraft`——十勘）递增、增量路与提交清稿 / 历史召回 /
   * 回搜预览还原不计。编排层 renderFixed 每帧比对——变即清夹高迟滞账、按新稿与新余量
   * 重算（经本面 setText 替换的整替入口：排队弹回 / 命令回填 / 外编回写 / seedDraft /
   * 清稿入史 / 应答窗与中断清稿等；undo／redo 与切焦 / 应答窗关闭的 restoreDraft 在
   * 模型本体递增）。
   */
  replaceGeneration(): number {
    return this.model.getReplaceGeneration();
  }

  render(buffer: CellBuffer, region: Region): void {
    this.view.render(buffer, region);
  }

  /* ---------------- 输入事件分发 ---------------- */

  /** 四路分发：返回是否消费（false = 归上层，如 ctrl+c 的 abort 路） */
  handleEvent(event: InputEvent): boolean {
    // 历史回搜模态（挖掘 31 轮 [3]）：搜索态吃尽一切事件（codex history_search
    // 同序——分诊先于 jump 待靶态：开搜时 jumpPending 已清，两模态不并存）
    if (this.model.isSearchingHistory()) return this.handleSearchEvent(event);
    // 模态编辑拦截层（39 池 P4·L——07 §4.1 R5 mode 域）：只在 normal/pending
    // 态吃 text/ime 提交字素与 pending 态 escape；insert 态零拦截（emacs 键
    // 全保留）、ctrl 族与具名键恒放行（生命线/提交/导航/回搜在 normal 态照旧）
    if (this.modalLayer !== null && this.interceptModal(event)) return true;
    switch (event.kind) {
      case 'key':
        return this.handleKey(event);
      case 'text': {
        // jump 待靶态：首字素为跳转靶（kitty 轨 BMP 可打印走 text 事件、astral
        // 可打印走 ime 提交路——见 ime 分支注；legacy 轨 astral 仍走 text 事件
        // ——textRun 逐码点累积无 plain 判据，两分支 consumeJumpTarget 同语义）。
        // legacy 轨 textRun 同 chunk 连续可打印合并单 text 事件——首字素作靶后
        // 余字素经 insertText 补入正文，不随靶消费丢字（字素切分保组合字素完整
        // ——肤质修饰 / ZWJ 家族不劈不产悬空残段）
        if (this.consumeJumpTarget(event.text)) return true;
        this.model.insertText(event.text);
        return true;
      }
      case 'ime':
        if (event.committed) {
          this.model.setPreedit(null);
          // kitty 轨 astral 可打印（emoji 等 UTF-16 长 2）经 input.ts plain 判据
          // （text.length === 1）恒 false → dispatchImeText 走 ime 提交路到达；
          // 两态契约「下一可打印字符为靶」对 astral 同生效——首字素作跳靶、余
          // 字素补入正文（与 text 路同语义；非 committed 预编辑不消费待靶态）
          if (this.consumeJumpTarget(event.text)) return true;
          this.model.insertText(event.text);
        } else {
          this.model.setPreedit(event.text);
        }
        return true;
      case 'paste': {
        // 粘贴分阈（R3 批 10j；阈值 R18 翻档双判据——行数 > 20 或码点 > 1000）：
        // 超阈大段走粘贴标记原子段、阈内整段入框——分阈与标记化编舞归模型
        // insertPaste 单源
        this.jumpPending = null;
        this.model.insertPaste(event.text);
        return true;
      }
      case 'mouse':
        return false; // 主屏零鼠标（07 屏模型注）——到达即吞不消费（副屏选区路不经本件）
    }
  }

  /**
   * 模态拦截层（39 池 P4·L——只在模态层在场时被咨询）：
   * - **键路只辖 escape 一键**：pending 取消 / insert 归 normal（消费）；normal
   *   态返 false 归全局中断路。ctrl 族、方向、enter、ctrl+r 回搜等具名键全
   *   数放行既有 emacs dispatch——normal 态下生命线（ctrl+c）、提交（enter）、
   *   翻阅（↑/↓）照旧可达；
   * - **jump 待靶让位**：ctrl+] 在 normal 态照常武装，待靶期一切事件（含
   *   escape 取消）走既有 jump 分支——两态机不互夺；
   * - **text/ime 提交路**：normal/pending 态逐字素喂模态命令面（合并事件
   *   逐字素切分——组合字素不劈）；**中途进 insert 即断流**，余字素归既有
   *   插入路补入（合并事件不丢字）；insert 态返 false 零拦截（字素入稿）；
   *   ime 预编辑（未提交）不拦——呈现归既有路；
   * - **paste/mouse 放行**：粘贴照既有路原子入稿（不进命令面——粘贴是输入
   *   行为非编辑命令）、鼠标归上层。
   */
  private interceptModal(event: InputEvent): boolean {
    const modal = this.modalLayer;
    if (modal === null) return false;
    if (this.jumpPending !== null) return false; // jump 待靶优先（既有态机）
    if (event.kind === 'key') {
      if (event.phase === 'release') return false;
      if (event.key === 'escape' && !event.ctrl && !event.alt && !event.meta) {
        return modal.feedEscape();
      }
      return false; // 其余键走既有 emacs dispatch
    }
    if (event.kind === 'text') {
      if (modal.mode === 'insert') return false; // insert 态零拦截
      // R64 vim normal 态空稿 `!` 进 bashMode 分支随 R162（后置）——本批不落
      // 逐字素喂命令面，但**中途进 insert 即断流**：合并 text 事件（快打同
      // chunk / legacy 轨 textRun 合并）首字素是入 insert 命令（i/a/o…）时，
      // 余字素已属插入语义——继续喂模态面会被 insert 短路静默丢字（'ozz'
      // 单 chunk 只剩 'o' 生效）。余字素归既有插入路补入——jump 待靶
      // consumeJumpTarget 的「余字素不丢」同律。
      const graphemes = splitGraphemes(event.text);
      for (let i = 0; i < graphemes.length; i += 1) {
        modal.feed(graphemes[i]!);
        if (modal.isInsertMode()) {
          // 方法查询面（getter 直比遭 CFA 收窄误报 TS2367）
          const rest = graphemes.slice(i + 1).join('');
          if (rest !== '') this.model.insertText(rest);
          break;
        }
      }
      return true;
    }
    if (event.kind === 'ime') {
      if (!event.committed) return false; // 预编辑不拦（呈现归既有路）
      if (modal.mode === 'insert') return false;
      // ime 提交路同律（kitty 轨 astral 合并提交形）：中途进 insert 余字素补入
      const graphemes = splitGraphemes(event.text);
      for (let i = 0; i < graphemes.length; i += 1) {
        modal.feed(graphemes[i]!);
        if (modal.isInsertMode()) {
          // 方法查询面（getter 直比遭 CFA 收窄误报 TS2367）
          const rest = graphemes.slice(i + 1).join('');
          if (rest !== '') this.model.insertText(rest);
          break;
        }
      }
      return true;
    }
    return false; // paste / mouse 放行
  }

  /**
   * jump 待靶态消费可打印文本（text / ime 提交两路同语义）：首字素整体作
   * jumpToChar 靶、余字素经 insertText 补入正文（合并事件的余字素不随靶消费
   * 丢字）。字素切分（splitGraphemes）保组合字素完整——码点切分会把肤质修饰
   * 形「emoji+修饰符」（2 码点 1 字素）劈成「靶+悬空残段」，残段插入正文即
   * 文本污染。返回是否已按待靶态消费（false = 非待靶态或空文本——调用方走
   * 普通插入）。
   */
  private consumeJumpTarget(text: string): boolean {
    if (this.jumpPending === null || text.length === 0) return false;
    const graphemes = splitGraphemes(text);
    this.model.jumpToChar(graphemes[0]!, this.jumpPending);
    this.jumpPending = null;
    if (graphemes.length > 1) this.model.insertText(graphemes.slice(1).join(''));
    return true;
  }

  /** 键事件路（release 相不动作；ctrl+c 显式透传；dispatch 走册单源——批 10j 迁册） */
  private handleKey(e: KeyEvent): boolean {
    if (e.phase === 'release') return false; // 释放相归上层（不消费）
    const km = this.keymap;
    const hit = (actionId: string): boolean => km.actionMatches(e, actionId);
    // jump 待靶态：escape 取消、可打印字符为靶（key 路防御位——text 路为主）
    if (this.jumpPending !== null) {
      if (e.key === 'escape' && !e.ctrl && !e.alt && !e.meta) {
        this.jumpPending = null;
        return true;
      }
      if (isPlainCharKey(e)) {
        this.model.jumpToChar(e.key, this.jumpPending);
        this.jumpPending = null;
        return true;
      }
    }
    if (e.ctrl && !e.alt && !e.shift && !e.meta && e.key === 'c') return false; // ctrl+c 透传上层（R26 三态分诊在路由层①）
    // R64：bashMode 下空稿（仅 `!` 提示符在场）按 Esc 退出 bashMode 并消费
    // （codex chat_composer.rs:3664-3671；TuiBackend 路由层①亦有同判——裸构单测同守）
    if (e.key === 'escape' && !e.ctrl && !e.alt && !e.meta && this.model.isBashMode() && this.model.isBodyEmpty()) {
      this.jumpPending = null;
      this.model.exitBashMode();
      return true;
    }
    // Tab 提交键（R25 ① Tab 分职——editor.queue）：入队判据与 `!` 直达稿例外
    // 归宿主 onQueueKey 闭包（编辑器只司键分发；提交本体经 submit() 回调）；
    // 闭包缺席 = 键落终局无害（裸构旧形——Tab 无绑定）。与 shift+tab 档位循环
    // 键空间分立（册面只收裸 tab）
    if (hit('editor.queue')) return this.onQueueKey?.() ?? false;
    // 候跑提交（用户自绑键——R25 ③ 起无缺省键；规范键串 ≠ 'enter'，两 hit 互不
    // 误触）；空框消费不回调与 submit 同判据
    if (hit('editor.queue-followup')) return this.handleSubmit({ queueFollowUp: true });
    // 弹回排队末条（alt+↑——47 轮件 A）：门序判据归宿主闭包（onQueueEditLast），
    // 缺席或返 false = 键落终局无害（seam 关 = 功能关）
    if (hit('editor.queue-edit-last')) return this.onQueueEditLast?.() ?? false;
    // 提交先于换行（R25 ③——裸 Enter 与换行键集共键：此处先判即提交；用户
    // 改绑提交键后 enter 落下方换行腿——「Enter 回归换行」的路由面）
    if (hit('editor.submit')) return this.handleSubmit();
    if (hit('editor.new-line')) {
      this.jumpPending = null;
      this.model.addNewLine();
      return true;
    }
    if (hit('editor.undo')) {
      this.jumpPending = null;
      this.model.undo();
      return true;
    }
    // 重做（R25 ⑤——editor.redo 新席：undo 键族的 shift 形；模型线性 undo·redo 栈）
    if (hit('editor.redo')) {
      this.jumpPending = null;
      this.model.redo();
      return true;
    }
    if (hit('editor.yank')) {
      this.jumpPending = null;
      this.model.yank();
      return true;
    }
    if (hit('editor.yank-pop')) {
      this.jumpPending = null;
      this.model.yankPop();
      return true;
    }
    if (hit('editor.move-left')) {
      this.jumpPending = null;
      this.model.moveLeft();
      return true;
    }
    if (hit('editor.move-right')) {
      this.jumpPending = null;
      this.model.moveRight();
      return true;
    }
    if (hit('editor.move-word-left')) {
      this.jumpPending = null;
      this.model.moveWordBackward();
      return true;
    }
    if (hit('editor.move-word-right')) {
      this.jumpPending = null;
      this.model.moveWordForward();
      return true;
    }
    if (hit('editor.line-start')) {
      this.jumpPending = null;
      this.model.moveHome();
      return true;
    }
    if (hit('editor.line-end')) {
      this.jumpPending = null;
      this.model.moveEnd();
      return true;
    }
    if (hit('editor.jump-forward')) {
      this.jumpPending = 'forward';
      return true;
    }
    if (hit('editor.jump-backward')) {
      this.jumpPending = 'backward';
      return true;
    }
    if (hit('editor.page-up')) {
      this.jumpPending = null;
      this.model.pageUp(this.pageSize);
      return true;
    }
    if (hit('editor.page-down')) {
      this.jumpPending = null;
      this.model.pageDown(this.pageSize);
      return true;
    }
    if (hit('editor.delete-backward')) {
      this.jumpPending = null;
      this.model.backspace();
      return true;
    }
    if (hit('editor.delete-forward')) {
      this.jumpPending = null;
      this.model.deleteForward();
      return true;
    }
    if (hit('editor.delete-word-backward')) {
      this.jumpPending = null;
      this.model.deleteWordBackward();
      return true;
    }
    if (hit('editor.delete-word-forward')) {
      this.jumpPending = null;
      this.model.deleteWordForward();
      return true;
    }
    if (hit('editor.delete-to-line-start')) {
      this.jumpPending = null;
      this.model.deleteToLineStart();
      return true;
    }
    if (hit('editor.delete-to-line-end')) {
      this.jumpPending = null;
      this.model.deleteToLineEnd();
      return true;
    }
    if (hit('editor.history-prev')) {
      this.jumpPending = null;
      // R55 历史回溯导航闸（07 §4.1 L211 翻档注；codex chat_composer.rs:3751-3769）：
      // 草稿空，或光标在全文首／末且文本等于上次召回条目 → 翻阅（取到条目即替换，
      // 史尽未替换则落回 moveUp）；否则普通视觉行上移（首视觉行再按落文本首）
      if (this.model.canNavigateHistory() && this.model.navigateHistory(-1)) {
        return true;
      }
      this.model.moveUp();
      return true;
    }
    if (hit('editor.history-next')) {
      this.jumpPending = null;
      if (this.model.canNavigateHistory() && this.model.navigateHistory(1)) {
        return true;
      }
      this.model.moveDown();
      return true;
    }
    // 开搜（挖掘 31 轮 [3]——ctrl+r 双义：非搜索态开搜 / 搜索态向旧步进由
    // handleSearchEvent 分诊，此处恒为「从常态开搜」）
    if (hit('editor.history-search')) {
      this.jumpPending = null;
      this.model.beginHistorySearch();
      return true;
    }
    return false; // 未绑定键归上层（escape / f 键…）
  }

  /**
   * 回搜态事件分诊（挖掘 31 轮 [3]——搜索态吃尽一切事件，codex history_search
   * 同序）。步进键双绑定：ctrl+r/↑ 向旧、ctrl+s/↓ 向新（↑/↓ 复用既有
   * history-prev/next 册位——搜索态内不翻阅直接步进命中）；enter 采编恰
   * editor.submit 键（修饰形 Enter〔shift/alt/ctrl+j/ctrl+m 换行键族〕与 Tab
   * 提交键均不命中——搜索态内消费丢弃）；escape 收搜还原草稿；退格 / ctrl+u
   * 编辑 query（字素退格不劈组合字素）；ctrl+c 生命线透传（backend 层① 先拦
   * ——R26 ④ 回搜态 ctrl+c = 收搜还原草稿，此处防御位，直调测试面同守）；
   * R56 ③ 粘贴追加到 query（换行／制表规范化为空格——翻旧「消费丢弃」锁）；
   * mouse 归上层。
   */
  private handleSearchEvent(event: InputEvent): boolean {
    if (event.kind === 'mouse') return false;
    if (event.kind === 'key') {
      if (event.phase === 'release') return false; // 释放相归上层
      const km = this.keymap;
      const hit = (actionId: string): boolean => km.actionMatches(event, actionId);
      if (event.ctrl && !event.alt && !event.shift && !event.meta && event.key === 'c') {
        return false; // ctrl+c 生命线透传（层① 先拦——防御位）
      }
      if (hit('editor.history-search') || hit('editor.history-prev')) {
        this.model.searchStep(-1); // 向旧步进（开搜态下 ctrl+r 兼步进双义）
        return true;
      }
      if (hit('editor.history-search-next') || hit('editor.history-next')) {
        this.model.searchStep(1); // 向新步进
        return true;
      }
      if (event.key === 'escape' && !event.ctrl && !event.alt && !event.meta) {
        this.model.cancelHistorySearch(); // 收搜还原草稿
        return true;
      }
      if (hit('editor.submit')) {
        this.model.acceptHistorySearch(); // 采编（恰 enter——alt+enter 不命中）
        return true;
      }
      if (hit('editor.delete-backward')) {
        const query = this.model.getHistorySearch()?.query ?? '';
        this.model.updateSearchQuery(splitGraphemes(query).slice(0, -1).join('')); // 字素退格
        return true;
      }
      if (hit('editor.delete-to-line-start')) {
        this.model.updateSearchQuery(''); // ctrl+u 清 query（还原草稿）
        return true;
      }
      return true; // 其余键消费丢弃（codex `_ =>` 同形）
    }
    if (event.kind === 'text') {
      const query = this.model.getHistorySearch()?.query ?? '';
      this.model.updateSearchQuery(query + event.text);
      return true;
    }
    if (event.kind === 'ime') {
      // committed 追加 query；预编辑段消费不动作（query 无预编辑呈现面）
      if (event.committed) {
        const query = this.model.getHistorySearch()?.query ?? '';
        this.model.updateSearchQuery(query + event.text);
      }
      return true;
    }
    // R56 ③ 粘贴入 query（07 §4.1 L276 R56 批注——翻旧「消费丢弃」测试锁；codex
    // paste_input.rs:226-231 同形）：先经 R57 消毒（CSI / 控制字），换行与制表
    // 规范化为空格后追加到 query 并重算命中——query 是单行短词输入面
    if (event.kind === 'paste') {
      const query = this.model.getHistorySearch()?.query ?? '';
      this.model.updateSearchQuery(query + sanitizePastedText(event.text).replace(/[\n\t]/g, ' '));
      return true;
    }
    return true; // mouse 归上层
  }

  /**
   * 提交：模型全清取文、非空才入册 + 回调（候跑形携标记——调用方按键序分派）。
   * 入册序不变（addToHistory 先于 onSubmit）；B1 写路——普通形真入册才触发
   * 镜像钩（两闸〔trim 空/连续去重〕下不镜像，onSubmit 照发）。入史词面经
   * historyText 变换缝（56 轮件 1e——占位行剥除净稿入史，重发即真值）。
   * sensitive 形双跳（挖掘 37 轮件 3——07 §4.1 两集分立律）：第一跳 = 内存册
   * 不入（addToHistory 跳过——↑ 回灌不泄；不入册即无从连续去重，同文多笔
   * 都镜像）；镜像钩携 sensitive 位仍发——第二跳由持久回调自判跳写（防跨
   * 进程回灌明文——两级同笔闭环缺一即泄）。载密 argv 第三分诊类（61 轮件
   * C——双闭锁）：谓词真 = 双跳全跳（addToHistory 与 onHistoryAdd 都不
   * 发——明文不出编辑器组件；较 sensitive 更严：sensitive 明文仍达宿主
   * 回调由其自判，本类宿主回调零到达）。
   *
   * 三道前置拒形（皆在 model.submit() 前——清稿后判则复原语义不成立）：
   * ①提交帽（件 B）；②提交前门 blockedSubmission（R06 未识别命令 / R27
   * 任务门——拒即草稿全量保留、不入册、onSubmit 不触发）；③提交预检
   * preflight（R60——三检拒形同律不入史）。帽先于门先于预检。
   *
   * 自动注入位（提交选项三枚——编辑器是唯一见得到清稿前原稿的位）：sensitive
   * 模式位 + leadingWhitespace 原稿空白起头位（2026-12-02 R06 裁定：原稿以空白
   * 起头一律不视为命令——宿主据此跳过命令形拦截；提交文本自身仍 trim）
   * + literalBang 字面量旗（R18 翻档：前导空白逃逸 shell 直达）。
   */
  private handleSubmit(opts?: EditorSubmitOptions): boolean {
    this.jumpPending = null;
    // 提交帽（件 B——挖掘 46 轮）：帽判必在 model.submit() 前（submit 清稿+
    // 返文一体——判后置则草稿已失，复原语义不成立）。计数对象 = 展开全文
    // （粘贴标记展开单源）trim 后码点数（[...text].length——代理对计 1，
    // 对齐 codex chars().count()）；trim 空串恒不过帽，纯空白稿照旧走
    // submit+返回值过滤（空稿行为零改动——不新增 submit 前空判直返）。
    // R64：原稿取规范全文（bashMode 稿前置被吸收的 `!`——`!` 字面量旗与
    // 提交前门判据面同移）
    const rawExpanded = this.model.getEffectiveExpandedText(); // 原稿（未 trim——`!` 字面量旗、行首空白位、提交前门的判据面）
    const expanded = rawExpanded.trim();
    const actual = [...expanded].length;
    if (actual > MAX_SUBMIT_CHARS) {
      this.onSubmitRejected?.({ cap: MAX_SUBMIT_CHARS, actual });
      return true; // enter 已消费（拒非吞键）——草稿全量保留可删改后再交
    }
    // 提交前门（R06/R27）：入参 = 未 trim 展开原稿（行首空白判据的真源——
    // submit 返文已 trim 不可用）；拒 = 终局消费不清稿不入册不回调
    if (this.blockedSubmission !== undefined && this.blockedSubmission(rawExpanded, opts)) {
      return true; // enter 已消费——草稿全量保留，反馈行归门闭包
    }
    // 提交预检（R60——07 §4.1 L253 批注）：门之后、清稿与入史之前——拒形
    // 不入史（与 R06 同律）、草稿与暂存图原地保留、onSubmit 不触发；拒因
    // 反馈归宿主回调（三检判据零入编辑器）。入参 = trim 形展开原稿 + 暂存图
    const preflightImages = this.stagedImages?.() ?? [];
    if (this.preflight !== undefined && (expanded !== '' || preflightImages.length > 0)) {
      const preflightReason = this.preflight(expanded, preflightImages);
      if (preflightReason !== null) {
        this.onPreflightRejected?.(preflightReason);
        return true; // enter 已消费——草稿原地保留可改后再交
      }
    }
    // `!` 字面量旗（R18 翻档 + R64 状态机——07 §4.1 L362）：仅非 bashMode 且
    // trim 后以 `!` 起头（前导空白逃逸或删首字露出字面 `!`——codex chat_composer.rs:28-29）
    // 携 literalBang 跳过 shell 直达拦截按普通文本送模型；bashMode 稿不携旗走直达
    const isBash = this.model.isBashMode();
    const literalBang = !isBash && expanded.startsWith('!');
    const text = this.model.submit();
    if (text !== '') {
      // 自动注入位三枚（编辑器是唯一见得到清稿前原稿的位——位只陈述事实、处置归宿主）：
      // sensitive 模式位（应答车 sensitive 形的携带位）、leadingWhitespace 原稿空白起头位
      // （R06 裁定——原稿首字符判，非空白起头不携）、literalBang 字面量旗（R18 翻档 / R64 非 bashMode）
      let merged: EditorSubmitOptions | undefined = opts;
      if (this.sensitiveInput) merged = { ...merged, sensitive: true };
      if (!isBash && /^\s/.test(rawExpanded)) merged = { ...merged, leadingWhitespace: true };
      if (literalBang) merged = { ...merged, literalBang: true };
      // 入史单源（R26 ⑤ 抽出——ctrl+c 清稿入史与提交共用；裸 `!` 空命令不污染历史册）
      if (!(isBash && text === '!')) this.recordHistory(text);
      this.onSubmit?.(text, merged);
    }
    return true;
  }

  /**
   * 提交本体公开面（R25 ① Tab 提交键——宿主 onQueueKey 闭包的回调位）：键序
   * 分派（候跑 / 普通 / `!` 直达稿无效）归宿主，入史 / 帽 / 清稿 / onSubmit
   * 单源仍在本件（handleSubmit 同一体——闭包不得自拼提交路）。返回是否消费
   * （帽拒亦消费——同 handleSubmit）。
   */
  submit(opts?: EditorSubmitOptions): boolean {
    return this.handleSubmit(opts);
  }

  /**
   * 入史单源（handleSubmit 与 ctrl+c 清稿入史两消费位共用）：入史词面变换
   * （56 轮件 1e——重发即真值）：占位行剥除等提交语义入史面，内存册 + B1
   * 镜像钩同源单值；变换后空串（image-only 稿）不入册不镜像（与 trim 空闸
   * 同语义——空史目零意义）。
   */
  private recordHistory(text: string): void {
    const historyText = this.historyText !== undefined ? this.historyText(text) : text;
    // 载密 argv 判别（61 轮件 C + 闸 P2 清偿）：判据位在**入史净稿**
    // historyText（与命令分派 submitText 同源同值——56 轮 1e 占位行剥除后
    // 判；mixed 草稿 '[图片]+/cmd' 分派序剥占位在先、命令真执行，原稿判据
    // words[0]='[图片]' 漏判即净稿载密全文入两册）；谓词真 = 下面两跳整段全跳
    const secretArgv = this.secretSubmission !== undefined && this.secretSubmission(historyText);
    if (historyText === '' || secretArgv) return;
    if (!this.sensitiveInput && this.model.addToHistory(historyText)) {
      this.onHistoryAdd?.(historyText);
    } else if (this.sensitiveInput) {
      // 双跳第一跳已跳内存册；镜像钩携位仍发（第二跳归持久回调）
      this.onHistoryAdd?.(historyText, { sensitive: true });
    }
  }

  /**
   * ctrl+c 清稿入史（R26 ⑤——对标 codex tui/src/bottom_pane/chat_composer.rs
   * :1853-1885 clear_for_ctrl_c：编辑事务包裹 + 完整草稿入史）：稿空返 false
   * 零动作；稿非空 = 完整草稿（展开投影——粘贴标记展开同提交口径）经入史单源
   * 入册（↑ 可召回；historyText 变换缝 / 载密判别 / sensitive 双跳三闸与提交
   * 入史同判）后清稿——清稿走 setText 路（undo 一步可撤、jump 待靶清、历史
   * 浏览态退出）。不发 onSubmit（非提交）、不另发回执（可见回执归宿主裁量
   * ——规范「清稿不另发可见回执」）。返回是否清稿。
   */
  /**
   * 现稿入输入史不清空（R156 终裁 35 ③——非空稿弹回排队末条前先存现稿再替换）：
   * 展开投影（粘贴标记展开同提交口径）经入史单源入册（↑ 可召回；historyText /
   * 载密 / sensitive 三闸同判），不调 setText——随后调用方的 setText(popped)
   * 只压一步 undo 快照，使撤销与 ↑ 召回双向无损。空稿 no-op。
   */
  recordCurrentDraftToHistory(): void {
    if (this.model.isEmpty()) return;
    // R64：镜像 clearDraftToHistory——bashMode 稿保留前导 `!`，空正文（仅 `!` 提示符）不入史
    const isBash = this.model.isBashMode();
    const body = this.model.getExpandedText().trim();
    if (body !== '') this.recordHistory(isBash ? `!${body}` : body);
  }

  clearDraftToHistory(): boolean {
    if (this.model.isEmpty()) return false;
    // trim 口径同提交（model.submit 取 trim 全文）——内存册与镜像钩同值；
    // R64 规范全文（仅 `!` 空命令清态退出 bashMode、不入历史册）
    const isBash = this.model.isBashMode();
    const body = this.model.getExpandedText().trim();
    if (body !== '') this.recordHistory(isBash ? `!${body}` : body);
    this.setText('');
    return true;
  }
}
