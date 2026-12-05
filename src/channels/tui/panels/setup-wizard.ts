/**
 * /setup 配置向导副屏件（onboarding ob-3——07 §4.1 命令面 TUI 本地拦截族；
 * 2026-09-28 模型渠道批 C-3 v2；2026-12-03 TUI 对标 Codex 批 R193–R195）：相态机
 * 面板实现 WizardPrompter 八法（multiselect/busy/form 已实装——接口居 channels
 * 公开面，host 流程件纯函数化消费同一契约）。
 *
 * - **一屏七相**（intro/select/multiselect/text/confirm/form/outro——market-picker
 *   同基建：自持光标/视口 + kitty disambiguate 轨裸字母分派 + exit 闭锁防竞发）；
 * - **取消与返回收口**：各相 esc = resolve(WIZARD_BACK)（逐级返回——流程侧按层
 *   路由）；select/multiselect/confirm 的 q、任何相的 ctrl+c/ctrl+d/外部收屏 =
 *   resolve(undefined)（流程侧解释中止——保存前零改动）；面板不闭（流程 outro
 *   随即接管呈现）；
 * - **录入回显全明文**（2026-09-28 全明文翻裁——用户拍板人面所见即所录；
 *   v1 敏感掩码相整条退役：值经回值出屏的通道不变，呈现恒原文）；
 * - **写位省略形统一**（界面美化役 2026-10-01 ①——截断省略号全域统一律）：
 *   render 写位（头行/条目标签/desc 次行/尾注/preview/hint/说明文本/Yn 行/
 *   键面底行）走 ellipsize 单源——超宽 … 收口（宽窗适装位字节不变），窄窗下
 *   引导语义「被切可辨」不再无声切半句；**录入回显除外走尾锚形**（57 轮件 4
 *   修 A——tailEllipsize 保尾截头，尾随 _ 光标位恒可见）；
 * - **multiselect 相**（v2 新法——模型清单勾选）：空格切换勾选、enter 回
 *   勾选 id 清单（空清单合法——流程侧解释）；q 取消同 select；
 * - **select desc 次行**（v2 分桶选单渠道元信息位）：条目行下 dim 次行
 *   （baseUrl 等）；视口溢出不硬挤；**窗口化按物理行预算夹取**（#21 修——
 *   desc 在场条目占 2 物理行，光标条目含 desc 恒完整入窗；与 measure 同源）；
 * - **paste 剥所有换行**（#22 修——单行字段无换行语义，内嵌换行不入睡值）、
 *   **confirm 相 q 双轨同收**（#23 修——kitty text 轨 q 同 esc 取消，
 *   select/multiselect 两键轨同律；text 相字母 q 仍为合法录入）；
 * - **Ctrl+C = 退出向导回原会话**（R26 选择器族——2026-12-02 TUI 对标 Codex
 *   批 07 §4.1 L283 翻档注：撤悬题〔undefined 形〕+ 闭锁收屏、流程侧按取消
 *   收场；不打断在飞 run、不退进程）、
 *   **Ctrl+D = 先撤悬题再退出柄**（text 相有文不退——主屏空框闸让路同律
 *   〔07 §4.1 输入路由 2026-09-07 实装对账裁决①：退出判据含输入框空、
 *   在场让路〕；空缓冲后照常退出（逃生舱不锁死）；退出闭锁后一切
 *   prompter 法即时回值——流程侧自然收场）；
 * - **外部收屏清算**（OverlayContent onClosed——AltScreenHost.close 单源
 *   调）：cancelPending + exited 闭锁——在飞问题 promise 按取消收口，
 *   流程侧零改动自然走 abortOut 诚实收场（悬垂泄漏封堵）；
 * - 程序化重画经注入 requestRepaint（面板自持态变更自请——host 侧无从而知）；
 * - **R193 导航键面定形**（2026-12-03 TUI 对标 Codex 批 Wave 5）：select 相
 *   `↑↓` 环绕（stepCursorWrap 单源——|delta|=1 环绕、大步夹取）、`j`/`k`
 *   别名（R157 既有）、数字 `1–9` 即时激活（仅 Press 相、越界忽略；结算武装
 *   激活键守卫；multiselect 不加）、条目编号前缀 `N. ` + desc 项后空一行 +
 *   高不足自动退紧凑版（宽裕 → 说明 → 紧凑三档）、`description` 说明块居头行
 *   下；**逐级返回**：各相 `esc` 结算 `WIZARD_BACK` 哨兵（流程侧按层路由），
 *   `q` 仍回 undefined（中止）；底行提示随层（`nested` 位：「esc 返回」／
 *   「esc 退出（保存前零改动）」）；`error` 红字居键面行之上一行（任一导航
 *   清除）。
 */
import type { CellBuffer, CellStyle, InputEvent, Region } from '../../engine/index.js';
import { ellipsize, graphemeWidth, sanitizeDisplayText, splitGraphemes, stringWidth } from '../../engine/index.js';
import { ActivationKeyGuard, type OverlayContent } from '../overlay/overlay.js';
import { listActionOf } from '../keys/list-nav.js';
import { hintLine } from '../keys/hint.js';
import type {
  WizardBack,
  WizardConfirmRequest,
  WizardFormField,
  WizardFormRequest,
  WizardMultiselectRequest,
  WizardOutroTone,
  WizardPrompter,
  WizardSelectItem,
  WizardSelectRequest,
  WizardTextRequest,
} from '../../wizard-prompter.js';
import { WIZARD_BACK } from '../../wizard-prompter.js';
import { DIM_STYLE } from '../../engine/index.js';
import { activeRowStyleOf, CURSOR_MARK, HEAD_MARKS, paintSelectionRow, stepCursorWrap } from './panel-chrome.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';

/** 提示行样式（dim——注⑩：engine DIM_STYLE 单源） */
const HINT_STYLE: Readonly<CellStyle> = DIM_STYLE;
/** 表单字段光标块样式（R195——反显空格/字素块，与 text 相尾随 _ 光标分形：字段内可移光标） */
const INVERSE_STYLE: Readonly<CellStyle> = Object.freeze({ inverse: true });
/** multiselect 勾选/未选标记（v2——模型清单勾选相） */
const CHECKED_MARK = '◉';
const UNCHECKED_MARK = '○';
/** 面板头前缀（头符表 tool 位——⚙ 单源 HEAD_MARKS） */
const HEAD_PREFIX = `${HEAD_MARKS.tool} 配置向导`;
/** 滚轮单步行数（ScrollView WHEEL_LINES 同值——vim mousescroll ver 缺省档三行；mu-2 件族面） */
const WHEEL_LINES = 3;

/**
 * 层位 → esc 提示段（R193 底行随层）：子层 `nested` = 「esc 返回」；顶层 =
 * 「esc 退出（保存前零改动）」——四相（select/multiselect/text/confirm）同律。
 */
function escHintOf(nested: boolean | undefined): string {
  return nested ? 'esc 返回' : 'esc 退出（保存前零改动）';
}

/** select 相条目物理行高三档（R193——宽裕 label+desc+空行 / 说明 label+desc / 紧凑 label） */
type SelectDensity = 'spacious' | 'desc' | 'compact';

/** select 相条目行高函数（密度档 → 行数；与 measure/render/clampOffset 三处同源） */
function selectRowsOf(density: SelectDensity): (item: { readonly desc?: string }) => number {
  if (density === 'spacious') return (item) => (item.desc !== undefined ? 3 : 1);
  if (density === 'desc') return (item) => (item.desc !== undefined ? 2 : 1);
  return () => 1;
}

/** 过渡帧标题（WIZARD_BACK = 返回上一步；undefined = 取消/中止；值 = 已结） */
function staticTitleOf<T>(value: T | WizardBack | undefined, doneTitle: string): string {
  if (value === WIZARD_BACK) return '返回上一步';
  return value !== undefined ? doneTitle : '已取消';
}

/** 表单字段值（可变——字段内编辑的光标位以字素计） */
interface FormFieldValue {
  value: string;
  /** 光标位（字素下标——0..字素数；闭集字段恒 0） */
  caret: number;
}

/**
 * 光标可见窗（R195 form 相——字段值超宽时以光标为锚取窗）：窗口优先保光标
 * 右侧、再向左扩到预算；头/尾任一被截即以 '…' 记号。预算按「是否左截 / 右截
 * （省略号各占 1 列）」与「光标在尾需占 1 列反显空格」精确扣减——尾光标恒在
 * 界内、双端截断与极窄列双宽字均不越界（`stringWidth(view) <= cols` 恒成立）。
 * 返回窗口文本与光标列（相对本段起点）。`@internal` 仅同件及单测消费。
 */
export function caretWindow(
  text: string,
  caret: number,
  cols: number,
): { readonly view: string; readonly caretCol: number } {
  const graphemes = splitGraphemes(text);
  const at = Math.max(0, Math.min(graphemes.length, caret));
  const widths: number[] = graphemes.map((grapheme) => graphemeWidth(grapheme));
  const widthBefore = (): number => widths.slice(0, at).reduce((sum: number, w: number) => sum + w, 0);
  const total = widths.reduce((sum: number, w: number) => sum + w, 0);
  if (cols <= 0) return { view: '', caretCol: 0 };
  // 预算扣减：光标在值尾（反显空格块占 1 列）扣 1；左/右截断时对应省略号各占 1 列
  const reserveForTailCaret = at === graphemes.length ? 1 : 0;
  if (total + reserveForTailCaret <= cols) return { view: text, caretCol: widthBefore() }; // 全值入窗（尾光标块占 1 列）
  if (cols <= 1) return { view: reserveForTailCaret === 1 ? '' : '…', caretCol: 0 };
  const budget = Math.max(0, cols - 1 - reserveForTailCaret); // 至少一端省略号占 1 列
  let start = at;
  let end = at;
  let used = 0;
  const fits = (): boolean => {
    const leftCut = start > 0; // 左截（前导 '…'）
    const rightCut = end < graphemes.length; // 右截（尾 '…'）
    return used + (leftCut ? 1 : 0) + (rightCut ? 1 : 0) + reserveForTailCaret <= cols;
  };
  while (end < graphemes.length && used + widths[end]! <= budget) {
    used += widths[end]!;
    end++;
  }
  while (start > 0 && used + widths[start - 1]! <= budget) {
    start--;
    used += widths[start]!;
  }
  // 极窄列保光标位字素（如 cols = 2 配双宽光标字）：若预算装不下省略号+字素，重置窗口仅含光标字素本身
  if (at < graphemes.length && end === at && widths[at]! <= cols) {
    start = at;
    used = widths[at]!;
    end = at + 1;
  }
  // 越界收尾：两端省略号与尾光标块在列预算之外时逐字素回退（优先保光标可见）
  while (start < at && !fits()) {
    start++; // 先让左端（光标左侧最远字素出窗）
    used -= widths[start - 1]!;
  }
  while (end > at + 1 && !fits()) {
    end--; // 再让右端（光标右侧最远字素出窗，保留光标位字素）
    used -= widths[end]!;
  }
  const body = graphemes.slice(start, end).join('');
  const caretCol = widths.slice(start, at).reduce((sum: number, w: number) => sum + w, 0);
  const leftCut = start > 0;
  const rightCut = end < graphemes.length;
  if (!leftCut && rightCut) {
    if (used + 1 <= cols) return { view: `${body}…`, caretCol }; // 只截尾
    return used <= cols ? { view: body, caretCol } : { view: '…', caretCol: 0 };
  }
  if (leftCut && !rightCut) {
    if (used + 1 + reserveForTailCaret <= cols) return { view: `…${body}`, caretCol: 1 + caretCol }; // 只截头
    return used + reserveForTailCaret <= cols ? { view: body, caretCol } : { view: '', caretCol: 0 };
  }
  if (leftCut && rightCut) {
    if (used + 2 <= cols) return { view: `…${body}…`, caretCol: 1 + caretCol }; // 两头截
    // 极窄列（如 cols === 3 配双宽光标字）：先让右省略号保左截与光标字完整落界；仍超则双省
    if (used + 1 <= cols) return { view: `…${body}`, caretCol: 1 + caretCol };
    if (used <= cols) return { view: body, caretCol };
    return { view: '…', caretCol: 0 };
  }
  return { view: body, caretCol };
}

/** 单字符数字判（1–9——R193 数字直达；其余返 null） */
function digitOf(text: string): string | null {
  return text.length === 1 && text >= '1' && text <= '9' ? text : null;
}

/** 面板相（可变——prompter 法逐相切换） */
type Phase =
  | { readonly kind: 'static'; readonly title: string; readonly lines: readonly string[] }
  | {
      readonly kind: 'select';
      readonly req: WizardSelectRequest;
      cursor: number;
      /** 重问红字（req.error 起——任一导航清除；undefined = 不呈） */
      error: string | undefined;
      readonly resolve: (value: string | WizardBack | undefined) => void;
    }
  | {
      readonly kind: 'multiselect';
      readonly req: WizardMultiselectRequest;
      cursor: number;
      /** 勾选集（id 键——空格切换增删） */
      readonly checked: Set<string>;
      readonly resolve: (value: readonly string[] | WizardBack | undefined) => void;
    }
  | {
      readonly kind: 'text';
      readonly req: WizardTextRequest;
      buffer: string;
      /** 重问红字（req.error 起——任一录入/导航/粘贴清除；undefined = 不呈） */
      error: string | undefined;
      readonly resolve: (value: string | WizardBack | undefined) => void;
    }
  | {
      readonly kind: 'confirm';
      readonly req: WizardConfirmRequest;
      readonly resolve: (value: boolean | WizardBack | undefined) => void;
    }
  | {
      readonly kind: 'form';
      readonly req: WizardFormRequest;
      /** 字段值表（键 = 字段 id——初值 req.values） */
      readonly values: Map<string, FormFieldValue>;
      /** 焦点行（0..fields.length-1 = 字段；fields.length = 保存行） */
      focus: number;
      /** 字段级红字（键 = 字段 id——req.errors 起；该字段任一录入清除） */
      readonly errors: Map<string, string>;
      readonly resolve: (value: Readonly<Record<string, string>> | WizardBack | undefined) => void;
    }
  | {
      readonly kind: 'outro';
      readonly title: string;
      readonly lines: readonly string[];
      /** 成功态样式位（R194——'success'：首行 ✓ 着 success 色、说明行 dim） */
      readonly tone: WizardOutroTone | undefined;
      readonly resolve: () => void;
    };

/** 选装面板装配选项 */
export interface SetupWizardPanelOptions {
  readonly sessionId: string;
  /** 面板自持态变更后的重画请求（backend.requestAltRepaint 注入） */
  readonly requestRepaint: () => void;
  readonly onExit: () => void;
  /**
   * 打断柄——R26 选择器族 ctrl+c 改退出选择器（2026-12-02 TUI 对标 Codex 批）后本
   * 键面不再消费（保留供装配面零改接线；待后续批统一摘除死注入位）。
   */
  readonly onInterrupt?: (sessionId: string) => void;
  readonly onQuit?: () => void;
  /**
   * 主题（R-9 立 → R29/spec-14 翻档——select/multiselect 相在选行填充形注入位）：测试装配
   * 缺省 DEFAULT_THEME；主会话装配位已接线（tui-backend theme: this.theme）。
   */
  readonly theme?: ResolvedTheme;
  /** 注入钟（R94 激活键守卫 1s 窗可控——缺省 Date.now；装配位接 backend.now） */
  readonly now?: () => number;
}

/** key 事件窄化 */
function asKey(event: InputEvent): (InputEvent & { kind: 'key' }) | null {
  return event.kind === 'key' ? (event as InputEvent & { kind: 'key' }) : null;
}

/** 无修饰命名键判 */
function isPlainKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/** 裸键名判（允许 shift——shift+tab 等带 shift 的命名键） */
function isBareKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.meta && e.key === key;
}

/** 无修饰单字符判（legacy 轨打字——kitty 轨走 text 事件） */
function plainChar(e: InputEvent & { kind: 'key' }): string | null {
  if (e.ctrl || e.alt || e.meta) return null;
  return e.key.length === 1 ? e.key : null;
}

/**
 * 尾侧整字截断（truncateToWidth 的镜像——自尾向头按显示宽收字素）：剩余
 * 列宽不足整字即止（不撕宽字符）。status-viewer 私有同形先例——engine 公开
 * 面暂无尾侧原语，本件本地同形复刻（不为此扩 engine 面）。
 */
function tailToWidth(text: string, cols: number): string {
  if (cols <= 0) return '';
  const graphemes = splitGraphemes(text);
  const kept: string[] = [];
  let used = 0;
  for (let i = graphemes.length - 1; i >= 0; i--) {
    const w = graphemeWidth(graphemes[i]!);
    if (used + w > cols) break; // 剩余列宽不足整字——整字放弃（不产半字）
    used += w;
    kept.unshift(graphemes[i]!);
  }
  return kept.join('');
}

/**
 * 尾锚省略形（ellipsize 的镜像——text 相录入回显专用）：不超宽原样；超宽
 * 前缀省略号 + 自尾向头整字收段（'…' 占 1 列）。**尾随 _ 光标位恒可见**——
 * 录入打字即时反馈不因截断失感（保头截尾会把光标与尾段全截光，打字零感）。
 * width ≤ 0 返空串（ellipsize 0 宽守卫同律）。
 */
function tailEllipsize(text: string, width: number): string {
  if (width <= 0) return '';
  return stringWidth(text) <= width ? text : `…${tailToWidth(text, width - 1)}`;
}

/**
 * 配置向导副屏内容件（OverlayContent + WizardPrompter 双面）：host 侧
 * runSetupWizard 流程持 prompter 面驱动，本件相态随问切换、键路由随相分发。
 * 视口窗口化走 region 内 clampOffset（副屏路 region = 终端满高——物理
 * 约束下的最大值，无需 ViewportCapAware 帽协议；该协议只服务主屏
 * overlay 栈的截断预算恒等式）。
 */
export class SetupWizardPanel implements OverlayContent, WizardPrompter {
  private readonly requestRepaint: () => void;
  private readonly onExit: () => void;
  private readonly onQuit: (() => void) | undefined;
  /** 当前相（static 起——prompter 法切换） */
  private phase: Phase = { kind: 'static', title: '', lines: [] };
  /** 视口高实测（render 回写——翻选的页幅依据） */
  private viewportHeight = 1;
  /** 选择器视口首条目下标（持久态——物理行预算双向夹取防跳变，#21 修） */
  private selectOffset = 0;
  /** 退出闭锁（竞发防御位——退出后一切 prompter 法即时回值） */
  private exited = false;
  /** 在选行整行样式（R-9——accent bold；select/multiselect 相条目行） */
  private readonly activeRowStyle: Readonly<CellStyle>;
  /** 主题（R193/R194——error 红字 / success 首行 / 录入盒 accent 边取色位） */
  private readonly theme: ResolvedTheme;
  /** 红字样式（req.error / 表单内 error——theme.error） */
  private readonly errorStyle: Readonly<CellStyle>;
  /** 录入盒边框样式（R194——theme.accent；16 档缺席 = 缺省前景） */
  private readonly boxBorderStyle: Readonly<CellStyle>;
  /** 注入钟 + 激活键守卫（R94 / onboarding OB-03：select/confirm 等结算后 1s 窗吞同物理键 press/repeat、他键即解、release 清） */
  private readonly now: () => number;
  private readonly activationGuard = new ActivationKeyGuard();

  constructor(options: SetupWizardPanelOptions) {
    this.requestRepaint = options.requestRepaint;
    this.onExit = options.onExit;
    this.onQuit = options.onQuit;
    this.theme = options.theme ?? DEFAULT_THEME;
    this.activeRowStyle = activeRowStyleOf(this.theme);
    this.errorStyle = Object.freeze({ fg: this.theme.error });
    this.boxBorderStyle = Object.freeze({ fg: this.theme.accent });
    this.now = options.now ?? (() => Date.now());
  }

  /* ---------------- WizardPrompter 面（流程件消费） ---------------- */

  /** 开场（非阻塞——随即进入首问，static 相为过渡帧） */
  intro(title: string, lines: readonly string[]): void {
    if (this.exited) return;
    this.phase = { kind: 'static', title, lines };
    this.requestRepaint();
  }

  select(req: WizardSelectRequest): Promise<string | WizardBack | undefined> {
    return new Promise((resolve) => {
      if (this.exited) return resolve(undefined);
      const preselect = req.preselect !== undefined ? req.items.findIndex((item) => item.id === req.preselect) : -1;
      this.phase = {
        kind: 'select',
        req,
        cursor: preselect >= 0 ? preselect : 0,
        error: req.error,
        resolve,
      };
      this.requestRepaint();
    });
  }

  /** 多选（v2 法——勾选 id 清单；undefined = 中止；WIZARD_BACK = 返回上一级） */
  multiselect(req: WizardMultiselectRequest): Promise<readonly string[] | WizardBack | undefined> {
    return new Promise((resolve) => {
      if (this.exited) return resolve(undefined);
      const checked = new Set(req.preselect ?? []);
      this.phase = {
        kind: 'multiselect',
        req,
        cursor: 0,
        checked,
        resolve,
      };
      this.requestRepaint();
    });
  }

  text(req: WizardTextRequest): Promise<string | WizardBack | undefined> {
    return new Promise((resolve) => {
      if (this.exited) return resolve(undefined);
      // 录入初值（req.value——返回上一级重问 / 保存失败重试带回已录值，保留 buffer）
      this.phase = { kind: 'text', req, buffer: req.value ?? '', error: req.error, resolve };
      this.requestRepaint();
    });
  }

  confirm(req: WizardConfirmRequest): Promise<boolean | WizardBack | undefined> {
    return new Promise((resolve) => {
      if (this.exited) return resolve(undefined);
      this.phase = { kind: 'confirm', req, resolve };
      this.requestRepaint();
    });
  }

  /**
   * 表单（R195 八法）：同屏多字段——`› ` 焦点 + label bold + `*` 必填 + 占位 dim
   * / 明文值、Tab/↓ 与 shift+tab/↑ 切字段（含保存行，环绕）、末字段后「保存」
   * 行、enter 下一字段 / 保存行提交、字段内完整单行编辑（←/→/home/end/
   * backspace/delete、光标可见窗）、提交必填空 → 表单内红字 + 焦点跳该字段
   * （不结算）、req.errors 重问 → 焦点跳首坏字段、esc 返 WIZARD_BACK。
   * 字段携 hint（WizardFormField.hint）时字段行下常呈一行 dim 输入提示（measure
   * 同计——批 C·①「上下文窗口」字段的 hint 位）。
   */
  form(req: WizardFormRequest): Promise<Readonly<Record<string, string>> | WizardBack | undefined> {
    return new Promise((resolve) => {
      if (this.exited) return resolve(undefined);
      const values = new Map<string, FormFieldValue>();
      for (const field of req.fields) {
        // 闭集字段缺省取首选项（屏上已呈首项标签——提交不判空；流程侧仍校验取值合法性）
        const fallback = field.options !== undefined ? (field.options[0]?.id ?? '') : '';
        values.set(field.id, { value: req.values?.[field.id] ?? fallback, caret: 0 });
      }
      // 光标初值 = 值尾（续录位）；闭集字段恒 0
      for (const field of req.fields) {
        const slot = values.get(field.id)!;
        slot.caret = field.options !== undefined ? 0 : splitGraphemes(slot.value).length;
      }
      const errors = new Map<string, string>();
      if (req.errors !== undefined) {
        for (const field of req.fields) {
          const message = req.errors[field.id];
          if (message !== undefined) errors.set(field.id, message);
        }
      }
      // 焦点：首坏字段（errors 在场）；否则首字段
      const firstBad = req.fields.findIndex((field) => errors.has(field.id));
      this.phase = {
        kind: 'form',
        req,
        values,
        focus: firstBad >= 0 ? firstBad : 0,
        errors,
        resolve,
      };
      this.requestRepaint();
    });
  }

  outro(title: string, lines: readonly string[], tone?: WizardOutroTone): Promise<void> {
    return new Promise((resolve) => {
      if (this.exited) return resolve();
      this.phase = { kind: 'outro', title, lines, tone, resolve };
      this.requestRepaint();
    });
  }

  /** 忙等指示（R-3——static 相呈现 ⏳ 行非阻塞；返回幂等清除函数） */
  busy(label: string): () => void {
    if (this.exited) return () => {};
    this.phase = { kind: 'static', title: `${HEAD_MARKS.busy} ${label}`, lines: [] };
    this.requestRepaint();
    let cleared = false;
    return () => {
      if (cleared || this.exited) return;
      cleared = true;
      this.phase = { kind: 'static', title: '', lines: [] };
      this.requestRepaint();
    };
  }

  /* ---------------- OverlayContent 面（副屏引擎消费） ---------------- */

  /**
   * 量高：头行 + 相内容（相自量——选择器条目数等）+ 键面提示行。
   * 注：副屏路（Engine.renderNow）region = 终端满高、不消费本值——本面
   * 仅为 OverlayContent 契约完整性与测试直测而设。
   */
  measure(width: number): number {
    void width;
    const phase = this.phase;
    let body = 1;
    if (phase.kind === 'select') {
      // 宽裕版行高（label + desc + 项后空行——R193）+ 尾注 + 说明块（逐行 + 块后空行）
      // + error 位（空行 + 红字）
      body = Math.max(1, phase.req.items.length);
      for (const item of phase.req.items) if (item.desc !== undefined) body += 2;
      if (phase.req.note !== undefined) body += 1;
      // 空数组说明块不占行（渲染侧同判——description?.length > 0）
      if (phase.req.description !== undefined && phase.req.description.length > 0)
        body += phase.req.description.length + 1;
      if (phase.error !== undefined) body += 2;
    } else if (phase.kind === 'multiselect') {
      body = Math.max(1, phase.req.items.length);
      for (const item of phase.req.items) if (item.desc !== undefined) body += 1;
      if (phase.req.note !== undefined) body += 1;
    } else if (phase.kind === 'text') {
      // 录入盒形（placeholder 在场）= 顶/体/底三行；盒下 preview / hint / env 提示各一行；error 位（空行 + 红字）
      const boxed = phase.req.placeholder !== undefined;
      body =
        (boxed ? 3 : 1) +
        (phase.req.preview !== undefined ? 1 : 0) +
        (phase.req.hint !== undefined ? 1 : 0) +
        (phase.req.envName !== undefined ? 1 : 0) +
        (phase.error !== undefined ? 2 : 0);
    } else if (phase.kind === 'confirm') body = 2 + (phase.req.lines !== undefined ? phase.req.lines.length : 0);
    else if (phase.kind === 'form') {
      // 字段行 + 各自字段级输入提示行（WizardFormField.hint——dim 行居字段行下）
      // + 各自红字行 + 保存行 + `* 必填` 图例（存在必填字段时）+ 尾注
      body = phase.req.fields.length + 1;
      for (const field of phase.req.fields) {
        if (field.hint !== undefined) body += 1;
        if (phase.errors.has(field.id)) body += 1;
      }
      if (phase.req.fields.some((field) => field.required === true)) body += 1;
      if (phase.req.note !== undefined) body += 1;
    } else body = Math.max(1, phase.lines.length);
    return 1 + body + 1;
  }

  /** 落位：头行 → 相内容 → 键面提示行（选择器视口窗口化——market-picker 同律） */
  render(buffer: CellBuffer, region: Region): void {
    if (region.height < 2) return; // 防御位（极小终端）
    const phase = this.phase;
    const title =
      phase.kind === 'select' ||
      phase.kind === 'multiselect' ||
      phase.kind === 'text' ||
      phase.kind === 'confirm' ||
      phase.kind === 'form'
        ? phase.req.title
        : phase.title;
    // 头行省略形收口（界面美化役①——宽窗适装位字节不变，窄窗 … 可辨被切）；
    // outro 成功态（R194 tone 'success'）：标题段（前缀之后）着 success 色——
    // 「✓ <provider> API key 已配置」首行成功色（前缀段维持头行原样）
    const headPrefix = `${HEAD_PREFIX} · `;
    const headText = ellipsize(`${headPrefix}${title}`, region.width);
    if (phase.kind === 'outro' && phase.tone === 'success' && headText.length > headPrefix.length) {
      buffer.writeText(region.row, region.col, headPrefix);
      buffer.writeText(region.row, region.col + stringWidth(headPrefix), headText.slice(headPrefix.length), {
        fg: this.theme.success,
      });
    } else {
      buffer.writeText(region.row, region.col, headText);
    }
    const end = region.row + region.height - 1; // 键面提示行占位
    let line = region.row + 1;
    // error 位（R194 同形）：红字居键面行之上一行——在场时内容区止于其前（空一行由
    // measure 预算保证；极小窗内容让位保红字）
    const phaseError = phase.kind === 'select' || phase.kind === 'text' ? phase.error : undefined; // form 相红字在字段行下（字段级）
    const contentEnd = phaseError !== undefined ? end - 1 : end;
    let hint = '';
    if (phase.kind === 'select') {
      // 说明块（R193——头行下一行起 dim 逐行；空数组不占行；整块让位律：容不下全部
      // 说明行 + 至少一条目行即省略，不呈半截）
      if (
        phase.req.description !== undefined &&
        phase.req.description.length > 0 &&
        line + phase.req.description.length < contentEnd
      ) {
        for (const text of phase.req.description) {
          if (line >= contentEnd) break;
          buffer.writeText(line, region.col, ellipsize(text, region.width), HINT_STYLE);
          line++;
        }
        if (line + 1 < contentEnd) line++; // 块后空行（至少留一条目行）
      }
      this.viewportHeight = Math.max(1, contentEnd - line);
      this.clampCursor(phase);
      // 密度三档（R193）：宽裕（label + desc + 项后空行）→ 说明（label + desc）→ 紧凑
      // （label）——整表含尾注入窗才取该档，否则退一档；行高函数三处同源
      const noteRows = phase.req.note !== undefined ? 1 : 0;
      const totalOf = (rowsOf: (item: { readonly desc?: string }) => number): number =>
        phase.req.items.reduce((sum, item) => sum + rowsOf(item), 0) + noteRows;
      const density: SelectDensity =
        totalOf(selectRowsOf('spacious')) <= this.viewportHeight
          ? 'spacious'
          : totalOf(selectRowsOf('desc')) <= this.viewportHeight
            ? 'desc'
            : 'compact';
      const rowsOf = selectRowsOf(density);
      // 窗口化按物理行预算（#21）：从窗首条目起逐条占行，line 预算尽即停——
      // 勿按条目数截窗（desc 在场时条目数 ≠ 物理行数）
      const start = this.clampOffset(phase, this.viewportHeight, rowsOf);
      let lastDrawn = start - 1; // 窗内最后绘到的条目（预算尽提前停即低于尾条）
      for (let index = start; index < phase.req.items.length && line < contentEnd; index++) {
        const item = phase.req.items[index]!;
        // 在选行填充形（R29/spec-14 翻档）：先整行铺选中底到右缘，再写条目行（主样式）；
        // desc 次行 dim 不随覆写（辅助行非光标行——不吃选中底）；› 光标符保留
        if (index === phase.cursor) paintSelectionRow(buffer, line, region.col, region.width, this.activeRowStyle);
        // 编号前缀 `N. `（R193——数字直达键面的可视锚）
        buffer.writeText(
          line,
          region.col,
          ellipsize(`${index === phase.cursor ? `${CURSOR_MARK} ` : '  '}${index + 1}. ${item.label}`, region.width),
          index === phase.cursor ? this.activeRowStyle : undefined,
        );
        line++;
        // desc 次行（v2——dim 渠道元信息；视口溢出不硬挤；窄窗 … 收口）
        if (density !== 'compact' && item.desc !== undefined && line < contentEnd) {
          buffer.writeText(line, region.col, ellipsize(`    ${item.desc}`, region.width), HINT_STYLE);
          line++;
          // 项后空一行（宽裕版——高不足自动退说明版/紧凑版）
          if (density === 'spacious' && line < contentEnd) line++;
        }
        lastDrawn = index;
      }
      if (phase.req.note !== undefined && line < contentEnd) {
        buffer.writeText(line, region.col, ellipsize(phase.req.note, region.width), HINT_STYLE);
        line++;
      }
      // 滚动溢出指示（用户真机反馈）：窗上/下方还有被裁条目时在键面行报计数，
      // 让长清单「还有多少」可感知（并入键面行零几何耦合——不占行预算）
      hint = this.overflowHint(
        phase.req.items,
        start,
        lastDrawn,
        hintLine('↑↓ 移动', 'enter 选定', escHintOf(phase.req.nested)),
      );
    } else if (phase.kind === 'multiselect') {
      this.viewportHeight = Math.max(1, end - line);
      this.clampCursor(phase);
      // 窗口化按物理行预算（#21——与 select 相同律，共用 clampOffset）
      const start = this.clampOffset(phase, this.viewportHeight, selectRowsOf('desc'));
      let lastDrawn = start - 1; // 窗内最后绘到的条目（与 select 相同律）
      for (let index = start; index < phase.req.items.length && line < end; index++) {
        const item = phase.req.items[index]!;
        const mark = phase.checked.has(item.id) ? CHECKED_MARK : UNCHECKED_MARK;
        // 在选行填充形（R29/spec-14 翻档）：同 select 相——先铺选中底再写行；desc 次行不吃选中底
        if (index === phase.cursor) paintSelectionRow(buffer, line, region.col, region.width, this.activeRowStyle);
        buffer.writeText(
          line,
          region.col,
          ellipsize(`${index === phase.cursor ? `${CURSOR_MARK} ` : '  '}${mark} ${item.label}`, region.width),
          index === phase.cursor ? this.activeRowStyle : undefined,
        );
        line++;
        if (item.desc !== undefined && line < end) {
          buffer.writeText(line, region.col, ellipsize(`    ${item.desc}`, region.width), HINT_STYLE);
          line++;
        }
        lastDrawn = index;
      }
      if (phase.req.note !== undefined && line < end) {
        buffer.writeText(line, region.col, ellipsize(phase.req.note, region.width), HINT_STYLE);
        line++;
      }
      // 滚动溢出指示（与 select 相同律——长模型清单勾选面同感知）
      hint = this.overflowHint(
        phase.req.items,
        start,
        lastDrawn,
        hintLine('↑↓ 移动', 'space 勾选', 'enter 确认', escHintOf(phase.req.nested)),
      );
    } else if (phase.kind === 'text') {
      // 圆角录入盒形（R194——placeholder 在场 = API key 录入屏字段级载体；承 r-002
      // 框语言复刻）：accent 边 ╭╮╰╯ + 盒内标题 + 空值占位 dim / 明文值 + 尾随 _；
      // 宽不足退裸单行。非盒形维持裸单行（全明文回显——2026-09-28 翻裁；尾随 _
      // 光标位；超宽**尾锚**收口〔57 轮件 4 修 A——保尾截头，打字即时反馈不因
      // 截断失感〕）
      const boxed = phase.req.placeholder !== undefined;
      if (boxed && line + 3 <= contentEnd && region.width >= 6 + stringWidth('API key')) {
        this.paintEntryBox(buffer, region, line, phase.buffer, phase.req.placeholder);
        line += 3;
      } else if (line < contentEnd) {
        buffer.writeText(line, region.col, tailEllipsize(`${phase.buffer}_`, region.width));
        line++;
      }
      // 盒下呈 preview（只读当前值）/ hint / env 提示（R194——「检测到环境变量 <NAME>」：
      // 只呈名不呈值，env 值不预填 buffer）
      if (phase.req.preview !== undefined && line < contentEnd) {
        buffer.writeText(line, region.col, ellipsize(`当前：${phase.req.preview}`, region.width), HINT_STYLE);
        line++;
      }
      if (phase.req.hint !== undefined && line < contentEnd) {
        buffer.writeText(line, region.col, ellipsize(phase.req.hint, region.width), HINT_STYLE);
        line++;
      }
      if (phase.req.envName !== undefined && line < contentEnd) {
        buffer.writeText(
          line,
          region.col,
          ellipsize(`检测到环境变量 \`${phase.req.envName}\`——环境变量优先，这里保存的 key 不会生效`, region.width),
          HINT_STYLE,
        );
        line++;
      }
      hint = boxed
        ? hintLine('enter 保存', escHintOf(phase.req.nested), 'backspace 删尾')
        : hintLine('键入后 enter 确认', 'backspace 删尾', escHintOf(phase.req.nested));
    } else if (phase.kind === 'confirm') {
      buffer.writeText(line, region.col, ellipsize(phase.req.title, region.width));
      line++;
      // 附呈行（v2 全值回执位——dim 直呈所录值）
      if (phase.req.lines !== undefined) {
        for (const text of phase.req.lines) {
          if (line >= end) break;
          buffer.writeText(line, region.col, ellipsize(text, region.width), HINT_STYLE);
          line++;
        }
      }
      if (line < end) {
        // Y/n 大写默认形（UX 对标批 2026-09-30——[y/N] 大写默认 = CLI 层清一色
        // 惯例；默认项大写前置 + 括注 enter 归宿；[是]/[否] 方括号与 ←/→ 切换
        // 轨双自创形退役——enter 恒取 req.defaultYes）
        const def = phase.req.defaultYes;
        const yesMark = def ? 'Y' : 'y';
        const noMark = def ? 'n' : 'N';
        // 省略形收口（界面美化役①——固定短文案窄窗同律，非裸 writeText 越界吸收）
        buffer.writeText(
          line,
          region.col,
          ellipsize(`${yesMark} 是 / ${noMark} 否（enter = ${def ? '是' : '否'}）`, region.width),
        );
        line++;
      }
      hint = hintLine('y 是', 'n 否', 'enter 取默认', escHintOf(phase.req.nested));
    } else if (phase.kind === 'form') {
      // 表单相（R195）：字段行（焦点 `› ` / label bold / `*` 必填 / 占位 dim 或值 + 光标块）
      // → 字段红字行 → 「保存」行（焦点时 `› 保存`）→ 尾注；底行 tab/enter/esc
      const fields = phase.req.fields;
      for (let index = 0; index < fields.length && line < contentEnd; index++) {
        const field = fields[index]!;
        const focused = phase.focus === index;
        this.paintFormField(buffer, region, line, field, phase.values.get(field.id)!, focused);
        line++;
        // 字段级输入提示（WizardFormField.hint——dim 行居字段行下、红字行上；缩进两
        // 列对齐 `› ` 光标位之后的标签；缺席不呈；超宽 … 收口同尾注律）
        if (field.hint !== undefined && line < contentEnd) {
          buffer.writeText(line, region.col + 2, ellipsize(field.hint, region.width - 2), HINT_STYLE);
          line++;
        }
        const error = phase.errors.get(field.id);
        if (error !== undefined && line < contentEnd) {
          buffer.writeText(line, region.col, ellipsize(`  ${error}`, region.width), this.errorStyle);
          line++;
        }
      }
      if (line < contentEnd) {
        const focused = phase.focus === fields.length;
        buffer.writeText(
          line,
          region.col,
          ellipsize(`${focused ? `${CURSOR_MARK} ` : '  '}保存`, region.width),
          focused ? this.activeRowStyle : undefined,
        );
        line++;
      }
      // `* 必填` dim 图例（存在必填字段时——codex provider/editor.rs 同形；居 note 之上）
      if (fields.some((field) => field.required === true) && line < contentEnd) {
        buffer.writeText(line, region.col, ellipsize('* 必填', region.width), HINT_STYLE);
        line++;
      }
      if (phase.req.note !== undefined && line < contentEnd) {
        buffer.writeText(line, region.col, ellipsize(phase.req.note, region.width), HINT_STYLE);
        line++;
      }
      hint = hintLine('tab/↑↓ 切字段', 'enter 下一字段/保存', escHintOf(phase.req.nested));
    } else {
      // outro 成功态（R194 tone 'success'）：说明行 dim；首行 ✓ 标题着 success 色（头行段）
      const outroDim = phase.kind === 'outro' && phase.tone === 'success';
      for (const text of phase.lines) {
        if (line >= end) break;
        buffer.writeText(line, region.col, ellipsize(text, region.width), outroDim ? HINT_STYLE : undefined);
        line++;
      }
      hint = phase.kind === 'outro' ? '任意键关闭' : '';
    }
    // error 红字（键面行之上一行——R194 error 位；select 相重问同形）
    if (phaseError !== undefined && end - 1 > region.row) {
      buffer.writeText(end - 1, region.col, ellipsize(phaseError, region.width), this.errorStyle);
    }
    if (hint !== '' && end > region.row) {
      buffer.writeText(end, region.col, ellipsize(hint, region.width), HINT_STYLE);
    }
  }

  /**
   * 事件分发（副屏内容终局消费——模态独占）：滚轮相态分派 → Ctrl+C/Ctrl+D
   * 补丁 → 相分发。kitty disambiguate 轨：裸字母/打字走 text 事件（选择器
   * q 取消 + 录入追加两消费位）；ime 组字轨同收（提交相落录入值、预编辑
   * 增量零动作——编辑器轨道同律）。
   */
  handleEvent(event: InputEvent): boolean {
    if (event.kind === 'mouse') {
      // 滚轮相态分派（mu-2 件族面）：select 相滚清单（光标 ±3 行——经既有
      // 夹取，↑↓ 同路）；text/confirm/static/outro 相零动作（录入/确认态
      // 滚轮无义）；wheel 无 release 相（终端不报——press 一相到达）；非
      // 滚轮鼠标相零动作吞（模态独占）
      if (event.phase === 'press' && (event.button === 'wheel-up' || event.button === 'wheel-down')) {
        const phase = this.phase;
        if (phase.kind === 'select' || phase.kind === 'multiselect') {
          this.moveCursor(phase, event.button === 'wheel-up' ? -WHEEL_LINES : WHEEL_LINES);
        }
        return true;
      }
      return true;
    }
    const k = asKey(event);
    if (k !== null && k.phase !== 'release') {
      // Ctrl+C = 退出向导回原会话（R26 选择器族——2026-12-02 TUI 对标 Codex 批
      // 07 §4.1 L283 翻档注；codex resume_picker.rs:1669-1676 Ctrl+C → Exit）：
      // 撤悬题（undefined 形——流程侧按取消收场）+ 闭锁收屏；不打断在飞 run、
      // 不转退出柄（ctrl+d 专责）。ctrl+c 永不受激活键守卫影响（R94——生命线键）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'c') {
        this.activationGuard.clear();
        this.cancelPending();
        this.exit();
        return true;
      }
      // Ctrl+D = 退出进程（text 相有文不退——主屏空框闸让路同律〔07 §4.1
      // 输入路由 2026-09-07 实装对账裁决①：在场让路、不发明「首按清缓冲」；
      // 有文时落入相分发被吞（纯不退）〕；撤悬题再转退出柄——闭锁后流程
      // 自然收场）
      if (
        k.ctrl &&
        !k.alt &&
        !k.shift &&
        !k.meta &&
        k.key === 'd' &&
        (this.phase.kind !== 'text' || this.phase.buffer === '') &&
        // form 相同律（R195）：任一自由文本字段有值不退（闭集字段的缺省选项非
        // 用户录入——不计「有文」，否则表单永退不出）
        (this.phase.kind !== 'form' || !this.formHasTypedText())
      ) {
        this.activationGuard.clear();
        this.cancelPending();
        this.exit();
        this.onQuit?.();
        return true;
      }
    }
    // R94 / onboarding OB-03 激活键守卫：select / confirm / text 等结算后 1s 窗内
    // 同物理键 press / repeat 吞并续窗，release 清，他键即解（防按住 Enter /
    // y / n / q 跨问误结算下一问——产线 press-only 轨按住连发即普通 press）。
    // text 录入相下仅护控制键（enter / escape），避免 confirm('y') 紧接 text
    // 录入时误吞合法首字（与 OverlayStack 2c 同律）。
    if (this.phase.kind === 'text' || this.phase.kind === 'form') {
      // form 相同律（R195）：仅护控制键（enter / escape / tab），不吞字段录入首字
      const isCtrlKey =
        k !== null &&
        !k.ctrl &&
        !k.alt &&
        !k.meta &&
        (k.key.toLowerCase() === 'enter' || k.key.toLowerCase() === 'escape' || k.key.toLowerCase() === 'tab');
      if (isCtrlKey || (k !== null && k.phase === 'release')) {
        if (this.activationGuard.consume(event, this.now())) return true;
      } else if (event.kind === 'text' || k !== null) {
        this.activationGuard.clear();
      }
    } else if (this.activationGuard.consume(event, this.now())) {
      return true;
    }
    if (k !== null && k.phase !== 'release') {
      this.handleKeyEvent(k);
      return true;
    }
    if (event.kind === 'text' || event.kind === 'paste' || event.kind === 'ime') {
      // ime 轨（编辑器轨道消费先例 editor.ts:122 case 'ime'——组字一等公民
      // 模型面）：提交相（committed=true）载荷同 text 处理；预编辑增量
      // （committed=false）零动作——面板无预编辑呈现面，增量入 buffer 会在
      // 提交相双写（组字期所见≠所录，修前整轨缺席即组字期输入被吞）
      if (event.kind === 'ime' && !event.committed) return true;
      // paste 消毒（#22 换行族 + 挖掘 34 轮控制字节族）：单行字段无控制字节
      // 语义——先经 sanitizeDisplayText 单源剥 ESC 序列/C0/DEL，再剥换行（单行
      // 字段内嵌换行不进 buffer）。tab 显式 2 空格展开：**值域**消毒（落库值不含
      // 不可见制表符——与 R121 显示面「缺省保留 tab」分立：显示面的行 aware 停靠
      // 不适用于输入值归一，此处沿 2026-09-21 批原语义）。修前只剥 \r\n：
      // 剪贴残留控制字节原样入 buffer——cell 零控制字节律跳 ESC 而可打印
      // 载荷照落屏（回显所见≠所录），且原始字节随 buffer 落库污染配置值
      // （API key 鉴权失败难排查）。text/ime 轨为引擎解码后干净键文不须此道
      const text = event.kind === 'paste' ? sanitizeDisplayText(event.text, 2).replace(/\n/g, '') : event.text;
      if (text !== '') this.handleTextRun(text);
      return true;
    }
    return true; // 未消费键终局吞（模态独占）
  }

  /**
   * 外部收屏通知（OverlayContent onClosed——AltScreenHost.close 单源位调，
   * 07 §4.1 2026-09-23 定形）：外部收屏路（ask 收屏扇出 / collapseAltScreen）
   * 不经键面，在飞问题 promise 在此清算（取消形收口——流程侧 abortOut 诚实
   * 收场）+ exited 闭锁（此后一切 prompter 法即时回值）。已闭锁时幂等零动作。
   */
  onClosed(): void {
    if (this.exited) return; // 已收口（outro 收屏 / Ctrl+D 已撤）——幂等
    this.cancelPending(); // 悬题按取消收口（undefined 形）
    this.exit(); // 闭锁（onExit 收副屏在调用位已先行置空——重入无害）
  }

  /* ---------------- 相分发 ---------------- */

  /** key 轨相分发（release 相已滤） */
  private handleKeyEvent(k: InputEvent & { kind: 'key' }): void {
    const phase = this.phase;
    if (phase.kind === 'select') {
      // R157：list 域键面单源消费（↑/ctrl+p/ctrl+k/k 上、↓/ctrl+n/ctrl+j/j 下、翻页）
      const nav = listActionOf(k);
      if (nav === 'move-up') return this.moveCursor(phase, -1);
      if (nav === 'move-down') return this.moveCursor(phase, 1);
      if (nav === 'page-up') return this.moveCursor(phase, -this.viewportHeight);
      if (nav === 'page-down') return this.moveCursor(phase, this.viewportHeight);
      if (nav === 'jump-top') {
        phase.cursor = 0;
        phase.error = undefined;
        this.requestRepaint();
        return;
      }
      if (nav === 'jump-bottom') {
        phase.cursor = Math.max(0, phase.req.items.length - 1);
        phase.error = undefined;
        this.requestRepaint();
        return;
      }
      // 数字 1–9 即时激活（R193——仅 Press 相；越界忽略零动作；结算武装守卫同 enter）
      if (k.phase === 'press') {
        const digit = digitOf(plainChar(k) ?? '');
        if (digit !== null) {
          const index = Number(digit) - 1;
          if (index < phase.req.items.length) {
            this.activationGuard.arm(digit, this.now());
            return this.settleSelect(phase, phase.req.items[index]!.id);
          }
          return; // 越界——不动光标不结算
        }
      }
      if (isPlainKey(k, 'enter')) {
        if (k.phase === 'repeat') return; // R94 / OB-03：repeat 相不结算（防按住连发误选）
        const chosen = phase.req.items[phase.cursor]?.id;
        this.activationGuard.arm('enter', this.now());
        return this.settleSelect(phase, chosen);
      }
      // esc = 返回上一级（R193 WIZARD_BACK 哨兵）；q = 中止（undefined）
      if (isPlainKey(k, 'escape') || isPlainKey(k, 'q')) {
        if (k.phase === 'repeat') return;
        this.activationGuard.arm(k.key.toLowerCase(), this.now()); // R94 / OB-03（二轮甲 #4）
        return this.settleSelect(phase, isPlainKey(k, 'escape') ? WIZARD_BACK : undefined);
      }
      return;
    }
    if (phase.kind === 'multiselect') {
      const nav = listActionOf(k);
      if (nav === 'move-up') return this.moveCursor(phase, -1);
      if (nav === 'move-down') return this.moveCursor(phase, 1);
      if (nav === 'page-up') return this.moveCursor(phase, -this.viewportHeight);
      if (nav === 'page-down') return this.moveCursor(phase, this.viewportHeight);
      if (nav === 'jump-top') {
        phase.cursor = 0;
        this.requestRepaint();
        return;
      }
      if (nav === 'jump-bottom') {
        phase.cursor = Math.max(0, phase.req.items.length - 1);
        this.requestRepaint();
        return;
      }
      // 空格双形（key 轨 'space' 命名形 + ' ' 字符形——引擎双轨防御）；kitty
      // text 轨 ' ' 在 handleTextRun 同判（打字走 text 事件）
      if (isPlainKey(k, 'space') || isPlainKey(k, ' ')) return this.toggleChecked(phase);
      if (isPlainKey(k, 'enter')) {
        if (k.phase === 'repeat') return;
        // 勾选清单按 items 序保序（Set 无序——呈现序即回值序）
        const chosen = phase.req.items.filter((item) => phase.checked.has(item.id)).map((item) => item.id);
        this.activationGuard.arm('enter', this.now());
        return this.settleMultiselect(phase, chosen);
      }
      // esc = 返回上一级（R193）；q = 中止
      if (isPlainKey(k, 'escape') || isPlainKey(k, 'q')) {
        if (k.phase === 'repeat') return;
        this.activationGuard.arm(k.key.toLowerCase(), this.now()); // R94 / OB-03（二轮甲 #4）
        return this.settleMultiselect(phase, isPlainKey(k, 'escape') ? WIZARD_BACK : undefined);
      }
      return;
    }
    if (phase.kind === 'text') {
      if (isPlainKey(k, 'enter')) {
        if (k.phase === 'repeat') return;
        const value = phase.buffer;
        // R94 / OB-03（丙 B1 d）：录入相 enter 结算同样武装 1s 守卫——紧接的
        // confirm 等下一问 1s 内连发 enter 被吞不误结算
        this.activationGuard.arm('enter', this.now());
        this.settleText(phase, value);
        return;
      }
      if (isPlainKey(k, 'backspace')) {
        phase.buffer = [...phase.buffer].slice(0, -1).join('');
        phase.error = undefined; // 任一录入清除红字
        this.requestRepaint();
        return;
      }
      if (isPlainKey(k, 'escape')) {
        if (k.phase === 'repeat') return;
        this.activationGuard.arm('escape', this.now()); // R94 / OB-03：取消结算同样武装
        return this.settleText(phase, WIZARD_BACK); // 录入相无 q 捷键——字母 q 是内容
      }
      // legacy 轨打字（kitty 轨走 text 事件——双轨同收）
      const ch = plainChar(k);
      if (ch !== null) {
        phase.buffer += ch;
        phase.error = undefined; // 任一录入清除红字
        this.requestRepaint();
      }
      return;
    }
    if (phase.kind === 'form') {
      this.handleFormKey(phase, k);
      return;
    }
    if (phase.kind === 'confirm') {
      // y/n 单键即时结算（clack/codex/Claude Code/hermes 广泛先例）；enter 恒
      // 取缺省（req.defaultYes——箭头切换轨退役后屏示与结算同源无失真位）；
      // R94 / OB-03（丙 B1 d）：repeat 相不结算，confirm 经 y/n/enter/escape/q
      // 结算均武装 1s 激活键守卫窗
      if (k.phase === 'repeat') return;
      if (isPlainKey(k, 'y')) {
        this.activationGuard.arm('y', this.now());
        return this.settleConfirm(phase, true);
      }
      if (isPlainKey(k, 'n')) {
        this.activationGuard.arm('n', this.now());
        return this.settleConfirm(phase, false);
      }
      if (isPlainKey(k, 'enter')) {
        this.activationGuard.arm('enter', this.now());
        return this.settleConfirm(phase, phase.req.defaultYes);
      }
      // esc = 返回上一级（R193 r-091 翻档——原「esc 取消 = undefined 中止」）；
      // q = 中止（undefined）
      if (isPlainKey(k, 'escape') || isPlainKey(k, 'q')) {
        this.activationGuard.arm(k.key.toLowerCase(), this.now());
        return this.settleConfirm(phase, isPlainKey(k, 'escape') ? WIZARD_BACK : undefined);
      }
      return;
    }
    if (phase.kind === 'outro') {
      if (k.phase === 'repeat') return;
      // 任意键收尾（enter/esc/q/space…——收屏终局）
      this.exit();
      phase.resolve();
      return;
    }
    // static（intro/过渡）：吞键待下一问（intro 非阻塞——流程随即进首问）
  }

  /** text 轨相分发（kitty 打字 + 粘贴整段——敏感/非敏感同路追加） */
  private handleTextRun(text: string): void {
    const phase = this.phase;
    if (phase.kind === 'text') {
      phase.buffer += text;
      phase.error = undefined; // 任一录入/粘贴清除红字
      this.requestRepaint();
      return;
    }
    if (phase.kind === 'form') {
      // form 相 text 轨（kitty 打字）：焦点字段为自由文本时插光标位；闭集字段空格切换选项
      this.insertFormText(phase, text);
      return;
    }
    if (phase.kind === 'select') {
      // kitty disambiguate 轨裸字母（q 中止 + j/k 列表导航 R157；二轮甲 #4：取消同
      // 武装守卫）；数字 1–9 直达同收（R193——text 轨无相位，按住连发由守卫吞）
      if (text === 'q') {
        this.activationGuard.arm('q', this.now());
        this.settleSelect(phase, undefined);
      } else if (text === 'j') this.moveCursor(phase, 1);
      else if (text === 'k') this.moveCursor(phase, -1);
      else if (digitOf(text) !== null) {
        const index = Number(text) - 1;
        if (index < phase.req.items.length) {
          this.activationGuard.arm(text, this.now());
          this.settleSelect(phase, phase.req.items[index]!.id);
        }
      }
      return;
    }
    if (phase.kind === 'multiselect') {
      // kitty 轨空格（打字走 text 事件——与 key 轨双形同判）；q 取消 + j/k 导航 R157
      if (text === ' ') this.toggleChecked(phase);
      else if (text === 'q') {
        this.activationGuard.arm('q', this.now());
        this.settleMultiselect(phase, undefined);
      } else if (text === 'j') this.moveCursor(phase, 1);
      else if (text === 'k') this.moveCursor(phase, -1);
      return;
    }
    if (phase.kind === 'confirm') {
      // y/n 直答；q 取消（#23——kitty text 轨与 key 轨 q/esc 双轨同收，
      // R94 / OB-03 丙 B1 d：text 轨结算同样武装 1s 守卫）
      if (text === 'y') {
        this.activationGuard.arm('y', this.now());
        this.settleConfirm(phase, true);
      } else if (text === 'n') {
        this.activationGuard.arm('n', this.now());
        this.settleConfirm(phase, false);
      } else if (text === 'q') {
        this.activationGuard.arm('q', this.now());
        this.settleConfirm(phase, undefined);
      }
      return;
    }
    if (phase.kind === 'outro') {
      this.exit();
      phase.resolve();
    }
  }

  /* ---------------- 收口与工具 ---------------- */

  /** 选择器收口（选定 / 返回上一级 / 中止共尾——撤相防陈交互，resolve 后流程接管） */
  private settleSelect(phase: Extract<Phase, { kind: 'select' }>, value: string | WizardBack | undefined): void {
    this.phase = { kind: 'static', title: staticTitleOf(value, '已选'), lines: [] };
    phase.resolve(value);
    this.requestRepaint();
  }

  /** 录入收口（回值原样——剥前缀归流程侧单源；WIZARD_BACK = 返回上一级） */
  private settleText(phase: Extract<Phase, { kind: 'text' }>, value: string | WizardBack | undefined): void {
    this.phase = { kind: 'static', title: staticTitleOf(value, '已录'), lines: [] };
    phase.resolve(value);
    this.requestRepaint();
  }

  /** 多选收口（确认 / 返回上一级 / 中止共尾——items 序保序清单） */
  private settleMultiselect(
    phase: Extract<Phase, { kind: 'multiselect' }>,
    value: readonly string[] | WizardBack | undefined,
  ): void {
    this.phase = {
      kind: 'static',
      title:
        value === WIZARD_BACK
          ? '返回上一步'
          : value !== undefined
            ? value.length > 0
              ? `已选 ${value.length} 项`
              : '全不选'
            : '已取消',
      lines: [],
    };
    phase.resolve(value);
    this.requestRepaint();
  }

  /** 勾选切换（光标位条目——Set 增删幂等） */
  private toggleChecked(phase: Extract<Phase, { kind: 'multiselect' }>): void {
    const id = phase.req.items[phase.cursor]?.id;
    if (id === undefined) return; // 空表防御（items ≥1 由流程侧保证）
    if (phase.checked.has(id)) phase.checked.delete(id);
    else phase.checked.add(id);
    this.requestRepaint();
  }

  /** 确认收口（WIZARD_BACK = 返回上一级） */
  private settleConfirm(phase: Extract<Phase, { kind: 'confirm' }>, value: boolean | WizardBack | undefined): void {
    this.phase = { kind: 'static', title: staticTitleOf(value, '已答'), lines: [] };
    phase.resolve(value);
    this.requestRepaint();
  }

  /** 撤悬题（退出路——Ctrl+D：悬题按取消收口，流程侧自然收场） */
  private cancelPending(): void {
    const phase = this.phase;
    if (phase.kind === 'select' || phase.kind === 'multiselect' || phase.kind === 'text' || phase.kind === 'form') {
      phase.resolve(undefined);
    } else if (phase.kind === 'confirm') phase.resolve(undefined);
    else if (phase.kind === 'outro') phase.resolve();
    this.phase = { kind: 'static', title: '', lines: [] };
  }

  /**
   * 圆角录入盒落位（R194——API key 录入屏字段级载体，承 r-002 框语言复刻）：
   * accent 边 ╭╮╰╯ + 盒内标题「API key」+ 盒体（空值 = 占位 dim；有值 = 明文 +
   * 尾随 _，尾锚省略保尾）。写三行（顶 / 体 / 底）；宽不足由调用方守卫退裸单行。
   */
  private paintEntryBox(buffer: CellBuffer, region: Region, row: number, value: string, placeholder: string): void {
    const width = region.width;
    const titleText = `─ API key `; // 盒内标题（两侧各一间隔号位——codex Block::title 形）
    const topFill = width - 2 - stringWidth(titleText);
    buffer.writeText(row, region.col, `╭${titleText}${'─'.repeat(Math.max(0, topFill))}╮`, this.boxBorderStyle);
    // 盒体：'│ ' + 内容（inner = width - 4）+ 填充 + ' │'——内容样式独立于边框
    const inner = Math.max(1, width - 4);
    const hasValue = value !== '';
    const content = hasValue ? tailEllipsize(`${value}_`, inner) : ellipsize(placeholder, inner);
    buffer.writeText(row + 1, region.col, '│ ', this.boxBorderStyle);
    buffer.writeText(row + 1, region.col + 2, content, hasValue ? undefined : HINT_STYLE);
    buffer.writeText(row + 1, region.col + 2 + stringWidth(content), ' '.repeat(inner - stringWidth(content)));
    buffer.writeText(row + 1, region.col + width - 2, ' │', this.boxBorderStyle);
    buffer.writeText(row + 2, region.col, `╰${'─'.repeat(Math.max(0, width - 2))}╯`, this.boxBorderStyle);
  }

  /* ---------------- form 相（R195）---------------- */

  /**
   * 字段行落位：`› `/两空格 + label bold + `*` 必填 + 两空格 + 值段——空值 = 占位
   * dim（聚焦时光标块叠在值起点，真终端光标形）；有值 = 明文 + 光标块 inverse
   * （光标可见窗）；闭集字段 = 选项标签（dim 非聚焦）。
   */
  private paintFormField(
    buffer: CellBuffer,
    region: Region,
    row: number,
    field: WizardFormField,
    slot: FormFieldValue,
    focused: boolean,
  ): void {
    const headText = `${focused ? `${CURSOR_MARK} ` : '  '}${field.label}${field.required === true ? '*' : ''}`;
    buffer.writeText(row, region.col, ellipsize(headText, region.width), { bold: true });
    const headWidth = stringWidth(headText);
    if (headWidth + 3 >= region.width) return; // 窄窗：标签已满行——值让位
    const valueCol = region.col + headWidth + 2;
    const avail = region.width - headWidth - 2;
    // 闭集字段：呈选项标签（值 = 选项 id）
    if (field.options !== undefined) {
      const option = field.options.find((candidate) => candidate.id === slot.value) ?? field.options[0];
      buffer.writeText(row, valueCol, ellipsize(option?.label ?? '', avail), focused ? undefined : HINT_STYLE);
      return;
    }
    if (slot.value === '') {
      const text = field.placeholder !== undefined ? ellipsize(field.placeholder, avail - 1) : '';
      if (text !== '') buffer.writeText(row, valueCol, text, HINT_STYLE);
      if (focused) {
        // 光标块叠值起点：占位首字素着 inverse（无占位 = inverse 空格块）——真终端光标形
        const first = splitGraphemes(text)[0] ?? ' ';
        buffer.writeText(row, valueCol, first, INVERSE_STYLE);
      }
      return;
    }
    const { view, caretCol } = caretWindow(slot.value, slot.caret, avail);
    if (!focused) {
      buffer.writeText(row, valueCol, view);
      return;
    }
    // 光标块：以列定位——光标列上的字素（末位 = 空格块）着 inverse（宽字符按列累进）
    let col = 0;
    for (const grapheme of splitGraphemes(view)) {
      const w = graphemeWidth(grapheme);
      buffer.writeText(row, valueCol + col, grapheme, col === caretCol ? INVERSE_STYLE : undefined);
      col += w;
    }
    if (caretCol >= col) buffer.writeText(row, valueCol + col, ' ', INVERSE_STYLE);
  }

  /** 表单是否有用户录入文本（ctrl+d 让路判据——闭集字段缺省选项不计） */
  private formHasTypedText(): boolean {
    const phase = this.phase;
    if (phase.kind !== 'form') return false;
    return phase.req.fields.some(
      (field) => field.options === undefined && (phase.values.get(field.id)?.value ?? '') !== '',
    );
  }

  /** 焦点行移动（±1 环绕：字段 0..n-1 与保存行 n 成环） */
  private moveFormFocus(phase: Extract<Phase, { kind: 'form' }>, delta: number): void {
    const count = phase.req.fields.length + 1; // + 保存行
    phase.focus = stepCursorWrap(phase.focus, delta, count);
    // 焦点入字段：光标归值尾（续录位）
    this.resetFormCaret(phase);
    this.requestRepaint();
  }

  /** 焦点字段光标归值尾（闭集字段恒维持 0，不置尾标） */
  private resetFormCaret(phase: Extract<Phase, { kind: 'form' }>): void {
    const field = phase.req.fields[phase.focus];
    if (field === undefined || field.options !== undefined) return;
    const slot = phase.values.get(field.id);
    if (slot !== undefined) slot.caret = splitGraphemes(slot.value).length;
  }

  /** text 轨录入（焦点字段自由文本：插光标位；闭集字段空格切换选项——与 multiselect 同收） */
  private insertFormText(phase: Extract<Phase, { kind: 'form' }>, text: string): void {
    const field = phase.req.fields[phase.focus];
    if (field === undefined) return;
    // kitty disambiguate 轨空格 = 闭集字段切换（key 轨 'space' 命名形同律）；其余 text 零动作
    if (field.options !== undefined) {
      if (text === ' ') this.cycleFormFieldOption(phase, { ...field, options: field.options }, 1);
      return;
    }
    const slot = phase.values.get(field.id)!;
    const graphemes = splitGraphemes(slot.value);
    const inserted = splitGraphemes(text);
    graphemes.splice(slot.caret, 0, ...inserted);
    slot.value = graphemes.join('');
    slot.caret += inserted.length;
    phase.errors.delete(field.id); // 该字段任一录入清除红字
    this.requestRepaint();
  }

  /** 闭集字段切换选项（key 轨 ←/→/空格 与 kitty text 轨空格同收；环绕；切换即清该字段红字） */
  private cycleFormFieldOption(
    phase: Extract<Phase, { kind: 'form' }>,
    field: WizardFormField & { readonly options: readonly WizardSelectItem[] },
    delta: 1 | -1,
  ): void {
    const slot = phase.values.get(field.id)!;
    const count = field.options.length;
    if (count === 0) return; // 空选项防御
    const current = Math.max(
      0,
      field.options.findIndex((option) => option.id === slot.value),
    );
    slot.value = field.options[stepCursorWrap(current, delta, count)]!.id;
    phase.errors.delete(field.id); // 切换即清该字段红字（与自由文本录入同律）
    this.requestRepaint();
  }

  /** key 轨相分发 */
  private handleFormKey(phase: Extract<Phase, { kind: 'form' }>, k: InputEvent & { kind: 'key' }): void {
    const fields = phase.req.fields;
    const onSaveRow = phase.focus === fields.length;
    const field = fields[phase.focus];
    // 切字段：Tab / ↓ 下一、shift+tab / ↑ 上一（环绕含保存行——保存行上 ↑/↓ 照常环绕）；
    // shift+tab 带修饰位，不走 isPlainKey（其要求无 shift）
    if (isBareKey(k, 'tab')) return this.moveFormFocus(phase, k.shift ? -1 : 1);
    if (isPlainKey(k, 'down')) return this.moveFormFocus(phase, 1);
    if (isPlainKey(k, 'up')) return this.moveFormFocus(phase, -1);
    // 闭集字段：←/→ 与空格切换选项（环绕）——其余键（enter / esc）落穿到下方通用处理
    if (
      field?.options !== undefined &&
      (isPlainKey(k, 'left') || isPlainKey(k, 'right') || isPlainKey(k, 'space') || isPlainKey(k, ' '))
    ) {
      this.cycleFormFieldOption(
        phase,
        field as WizardFormField & { readonly options: readonly WizardSelectItem[] },
        isPlainKey(k, 'left') ? -1 : 1,
      );
      return;
    }
    if (k.phase === 'repeat' && isPlainKey(k, 'enter')) return;
    // enter：字段上 = 下一字段（末字段 → 保存行）；保存行 = 提交
    if (isPlainKey(k, 'enter')) {
      if (onSaveRow) return this.submitForm(phase);
      return this.moveFormFocus(phase, 1);
    }
    if (isPlainKey(k, 'escape')) {
      if (k.phase === 'repeat') return;
      this.activationGuard.arm('escape', this.now());
      return this.settleForm(phase, WIZARD_BACK);
    }
    if (onSaveRow || field === undefined || field.options !== undefined) return; // 保存行与闭集字段不进自由文本编辑
    const slot = phase.values.get(field.id)!;
    const graphemes = splitGraphemes(slot.value);
    let changed = false;
    if (isPlainKey(k, 'left')) slot.caret = Math.max(0, slot.caret - 1);
    else if (isPlainKey(k, 'right')) slot.caret = Math.min(graphemes.length, slot.caret + 1);
    else if (isPlainKey(k, 'home')) slot.caret = 0;
    else if (isPlainKey(k, 'end')) slot.caret = graphemes.length;
    else if (isPlainKey(k, 'backspace')) {
      if (slot.caret > 0) {
        graphemes.splice(slot.caret - 1, 1);
        slot.caret -= 1;
        changed = true;
      }
    } else if (isPlainKey(k, 'delete')) {
      if (slot.caret < graphemes.length) {
        graphemes.splice(slot.caret, 1);
        changed = true;
      }
    } else {
      // legacy 轨打字（kitty 轨走 text 事件）
      const ch = plainChar(k);
      if (ch !== null) {
        graphemes.splice(slot.caret, 0, ch);
        slot.caret += 1;
        changed = true;
      }
    }
    if (changed) {
      slot.value = graphemes.join('');
      phase.errors.delete(field.id);
    }
    this.requestRepaint();
  }

  /** 提交：必填空 → 表单内红字 + 焦点跳该字段（不结算）；全填 → 回值表 */
  private submitForm(phase: Extract<Phase, { kind: 'form' }>): void {
    const bad = phase.req.fields.find(
      (field) => field.required === true && (phase.values.get(field.id)?.value.trim() ?? '') === '',
    );
    if (bad !== undefined) {
      phase.errors.set(bad.id, `${bad.label} 不能为空`); // 中英空格律（与录入屏「API key 不能为空」同形）
      phase.focus = phase.req.fields.indexOf(bad);
      this.resetFormCaret(phase);
      this.requestRepaint();
      return;
    }
    this.activationGuard.arm('enter', this.now());
    const values: Record<string, string> = {};
    for (const field of phase.req.fields) values[field.id] = phase.values.get(field.id)?.value ?? '';
    this.settleForm(phase, values);
  }

  /** 表单收口（回值表 / 返回上一级 / 中止共尾） */
  private settleForm(
    phase: Extract<Phase, { kind: 'form' }>,
    value: Readonly<Record<string, string>> | WizardBack | undefined,
  ): void {
    this.phase = { kind: 'static', title: staticTitleOf(value, '已录'), lines: [] };
    phase.resolve(value);
    this.requestRepaint();
  }

  /** 光标夹取（条目下标入界；空表归 0——select/multiselect 共用） */
  private clampCursor(phase: Extract<Phase, { kind: 'select' }> | Extract<Phase, { kind: 'multiselect' }>): void {
    const length = phase.req.items.length;
    phase.cursor = length > 0 ? Math.max(0, Math.min(length - 1, phase.cursor)) : 0;
  }

  /**
   * 滚动溢出指示（用户真机反馈「看不到还有多少」）：窗上/下方被裁条目数
   * 前缀进键面行（形如「↑18 项 · ↓3 项 · ↑↓ 移动 · …」）；全清单入窗时
   * 返回原键面文案零污染。并入键面行零几何耦合——不占行预算、不回流
   * clampOffset（select/multiselect 共用）。
   */
  private overflowHint(
    items: readonly { readonly label: string; readonly desc?: string }[],
    start: number,
    lastDrawn: number,
    baseHint: string,
  ): string {
    const above = start; // 窗首前被裁条目数
    const below = items.length - 1 - lastDrawn; // 窗尾后被裁条目数（预算尽提前停如实计）
    const parts: string[] = [];
    if (above > 0) parts.push(`↑${above} 项`);
    if (below > 0) parts.push(`↓${below} 项`);
    return parts.length > 0 ? hintLine(...parts, baseHint) : baseHint;
  }

  /**
   * 视口夹取（物理行预算——#21 修）：光标条目（含其 desc 次行）恒完整入窗。
   * 条目行高 = label 行 + desc 在场次行（与 measure 同源——desc 普遍在场时
   * 条目数 ≠ 物理行数，按条目数夹取会把光标条目滚出屏）；持久 offset 双向
   * 夹取防跳变（尾向步进最小滚动），返回视口首条目下标（select/multiselect 共用）。
   * 行高函数由调用方按密度档传入（R193——select 三档 / multiselect 说明版恒定），与 render 同源。
   */
  private clampOffset(
    phase: Extract<Phase, { kind: 'select' }> | Extract<Phase, { kind: 'multiselect' }>,
    rowBudget: number,
    rowsOf: (item: { readonly desc?: string }) => number,
  ): number {
    const items = phase.req.items;
    if (items.length === 0) return (this.selectOffset = 0); // 空表防御
    // 尾向上界：最大可滚起点 = 从该起到表尾累计行 ≤ 预算（再往上滚尾后留空白
    // 无义；尾条目独占作保底——预算不足单条目行高时仍可滚到尾条目 label 行）
    let tailRows = rowsOf(items[items.length - 1]!);
    let maxOffset = items.length - 1;
    for (let i = items.length - 2; i >= 0; i--) {
      const r = rowsOf(items[i]!);
      if (tailRows + r > rowBudget) break; // 再纳前条超预算——上界定
      tailRows += r;
      maxOffset = i;
    }
    let start = Math.min(Math.max(0, this.selectOffset), maxOffset);
    // 头向夹取：光标在窗首前——光标条目即新窗首
    if (phase.cursor < start) start = phase.cursor;
    // 尾向夹取：光标条目（含 desc）须完整入窗——从 start 累行预算，装不下则
    // 窗首步进重试（最小滚动防跳变），直至光标完整入窗或窗首追上光标（退化
    // 形：单条目行高超预算——窗首即光标，label 行独呈）
    while (start < phase.cursor) {
      let used = 0;
      let cursorInView = false;
      for (let i = start; i < items.length; i++) {
        const r = rowsOf(items[i]!);
        if (used + r > rowBudget) break; // 预算尽——条目 i 不完整入窗
        used += r;
        if (i === phase.cursor) {
          cursorInView = true;
          break;
        }
      }
      if (cursorInView) break;
      start++;
    }
    this.selectOffset = start;
    return start;
  }

  /**
   * 光标移动（R193：|delta|=1 **环绕**——stepCursorWrap 单源〔首行 ↑ 绕底、
   * 底行 ↓ 绕顶〕；翻页 / 滚轮大步仍夹取；空表守卫归 0）；移动后重画——
   * select/multiselect 共用；select 相任一导航清除重问红字。
   */
  private moveCursor(
    phase: Extract<Phase, { kind: 'select' }> | Extract<Phase, { kind: 'multiselect' }>,
    delta: number,
  ): void {
    phase.cursor = stepCursorWrap(phase.cursor, delta, phase.req.items.length);
    if (phase.kind === 'select') phase.error = undefined;
    this.requestRepaint();
  }

  /** 退出（闭锁——单次收口） */
  private exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.onExit?.();
  }
}
