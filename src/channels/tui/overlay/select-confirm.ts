/**
 * 一次性问答面板族（07 §4.3）：select / confirm 的主屏浮层实装 +
 * ApprovalPanel 呈现带标记（件 B——2026-10-16 用户三反馈：审批迁底栈带的
 * 分组判据，见文末）。
 *
 * - select：↑/↓ 移动高亮（循环）、pagedown/pageup/home/end 翻页直达（钳首末
 *   不循环）、Enter 选定、Esc 取消收 ''（与撤销面保守值同语义）；
 *   选项数超视口帽时开滚动窗（fx2-B——光标居中 + 顶/底「↑/↓ N 更多」指示行，
 *   `setMaxHeight` 帽注入——固定区总高恒 ≤ 截断预算，不触发主屏陈货守卫整段不写）；
 * - confirm：Enter/y 确认 true、Esc/n 取消 false（保守值 = 不动原状态）；
 * - ctrl+d（两面板同路）：与 esc 同语义保守收层 + 转装配 onQuit——副屏件族
 *   「先收屏再转 onQuit」在主屏浮层期的同律（修前修饰键分支纯吞即死键）；
 *   其余修饰键维持纯吞（模态独占不穿透主屏键路）；
 * - ctrl+c（R26 ③——2026-12-02 TUI 对标 Codex 批）：路由层① 先于栈把它交给
 *   栈顶的 onInterruptKey 结算钩——与 esc 同路保守收层（select '' / confirm
 *   false——在身 ask 即刻以保守值收场，04 §9「审批在身挂死」禁区不破）；
 *   ApprovalPanel 同钩收 '' → askApproval 装配映射 'cancel'（codex
 *   approval_overlay.rs:618-622 cancel_current_request 同义）；收场后「中断 /
 *   不中断」分诊归路由层（问题卡中断、审批不中断）——面板只司结算；
 * - 一次性问答不值得整屏切换——主屏浮层形态（挂 OverlayStack，不进 1049）；
 * - 面板底先铺空格再写内容（写格覆盖下层浮出内容——不写格的位置会透出
 *   主树文字）；select 面板 menu surface（2026-10-10 Codex 样式复刻批 R-6）：
 *   探测背景在场时铺 userMessageBg 底色块 + inset 上1/下1/左2/右2（「面板即
 *   大号用户消息块」；缺席诚实回退无底色无 inset 现状形；confirm 面板不吃
 *   底色——无选中行的两键问答，非 menu surface 族）；
 * - select 选中形（2026-12-02 TUI 对标 Codex 批 R29/spec-12——07 §4.1 L196 翻档注）：
 *   `› ` 光标前缀（未选中两空格）+ 填充形选中——已知终端背景时整行 bg = 蓝填充
 *   （selectionBg 键）+ fg 其上可读色 + bold、hint 次级段同底去 dim 不 bold；背景
 *   未知 / 16 档回退 inverse + bold（codex selection_popup_common.rs:234-275
 *   apply_row_state_style 同构；样式单源 panel-chrome activeRowStyleOf 族）；
 * - onFinish 单次语义（触发即完成态，后续事件静默——防连按双 resolve）；
 *   关层归装配（onFinish 回调里 close 句柄——裸件不持栈引用）。
 *
 * **B7 迁建（2026-12-03 TUI 对标 Codex 批——tui-screen 设计稿 §10 B7；07 篇 L211
 * R165 / R168 批注）**：`SelectPanel` 建在统一选择列表 `ListSelectionView` 之上——
 * `› ` 沟槽 + 整行底色选中形复用 panel-chrome 单源（Wave 1b `selectionBg` 三档降级链），
 * 描述列经 `fitDescColumn`（`fitRowSegments` 右对齐制在选择器位退役——R165；列宽模式取
 * 组件缺省 `auto-all-rows`——滚动列不跳），底行键位提示 `enter 选定 · esc 返回`（R168——
 * 量高 +1、两段着色 + 整段让位），可见行帽 `maxVisibleRows = 8` 与条目超视口时上下指示位
 * 恒预留（R168——仅画隐藏侧、滚动高度稳定），`ViewportCapAware` 由
 * `SurfaceView.setMaxHeight` 取代（旧接口保留一版兼容再出）。
 * 行形三项均取 `ListSelectionView` 组件缺省（B7 首轮冷读清偿——规范胜出于「inline 零回归」
 * 的旧硬线，主控裁定）：**编号沟槽** `{›|空格} {n}. ` + 数字键 `1`–`9` 直达（R165 ④
 * 「`SelectPanel` 行形改编号沟槽」；修前 `autoNumberShortcuts: false` 与裁决及回归锁相左）；
 * **头间隙 1**（R168 `headerGap` 缺省 1——向导 inline 横幅取 0 的例外不辖本面板）；**折行**
 * （R165 `SelectionRowDisplay` 缺省 `Wrapped`——描述续行对齐描述列，修前 `single-line`
 * 为零回归取舍）。标题头维持迁建前单行 accent 纯着色形（逐字节保持——R41 审批面板头形
 * 归审批泳道）。
 * 键面、保守值、撤销面、ask-decision 落史行为零变化；`completion()` 在选定 / 取消后返
 * `'accepted'` / `'cancelled'`（承接 B3 `ViewStack` 自动弹栈——编排层 `onFinish` 内同步
 * close 令 `top.closed` 先立，自动弹栈不二次触发：「不双关、不双结」不变量）。
 * `ApprovalPanel extends SelectPanel` 现状维持并补声明位（`presentation(): 'inline'` +
 * 槽位声明 `fixedSlot(): 'approval'`）——`renderFixed` 的 `instanceof ApprovalPanel`
 * 分组退役改按声明位分诊（`fixedSlotOf`）。R94 激活键守卫、R143 审批 esc/ctrl+c 同路、
 * R41 审批面板头形均不在本批（归 Wave 3 审批泳道）。
 */
import type { CellBuffer, CellStyle, InputEvent, Region, Renderable } from '../../engine/index.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import { ellipsize } from '../../engine/index.js';
import { hintLine } from '../keys/hint.js';
import { ListSelectionView } from '../surface/list-selection-view.js';
import type { SurfaceView, ViewCompletion, ViewPresentation } from '../surface/types.js';

/** 保守取消值（select——空串与撤销面同语义） */
export const SELECT_CANCELLED = '';

/** 说明段样式（dim） */
const HINT_STYLE: Readonly<CellStyle> = Object.freeze({ dim: true });

/** select 面板底行键位提示（R168——07 篇 L211「`SelectPanel` 增底行 `enter 选定 · esc 返回` 量高 +1」） */
const SELECT_FOOTER_HINT: readonly { readonly keys: string; readonly label: string }[] = Object.freeze([
  { keys: 'enter', label: '选定' },
  { keys: 'esc', label: '返回' },
]);

/**
 * 单行左右双段预算排版已迁件外单源 row-segments（2026-09-21 TUI 第四役挂账②
 * 私拷贝收尾——两处私拷贝删除，本件只消费）：hint 段先按预算截成 … 省略形再
 * 右对齐、label 段以右段实占后余宽为帽 … 收口。单源较私拷贝收紧一处——
 * 预算 0（窗宽 ≤ 2 且右段非空）由放行原宽（右对齐起列为负、尾段从行首
 * 覆写整行）收紧为丢弃右段（负起列结构性封堵）。
 * 〔B7：SelectPanel 行内双段改走 `ListSelectionView` 描述列（R165），本注仅存
 * 谱系——`row-segments` 单源仍为 picker / viewer 族既有消费位的排版律。〕
 */

/** 无修饰单字符 / 命名键匹配 */
function isPlainKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/** 键事件窄化（其他事件形面板不消费） */
function asKey(event: InputEvent): (InputEvent & { kind: 'key' }) | null {
  return event.kind === 'key' ? (event as InputEvent & { kind: 'key' }) : null;
}

/** 选项（value 是应答值、label 是呈现、hint 右侧说明段） */
export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly hint?: string;
}

/**
 * 视口帽感知面板协议（fx2-B）——**B7 起由 `SurfaceView.setMaxHeight` 取代**（编排层
 * `measureOverlayStack` 按 `setMaxHeight` 在场判帽感知）；本接口保留一版兼容再出，
 * 既有按名实现的调用方零破坏，后续批退役。
 */
export interface ViewportCapAware {
  /** 可用高帽（行——重复注入按最新值收敛；帽内恒满高原样呈现） */
  setMaxHeight(rows: number): void;
}

/** select 面板选项集 */
export interface SelectPanelOptions {
  readonly title?: string;
  readonly options: readonly SelectOption[];
  /** 主题（一次性面板构造期定值——accent 派生标题样式；缺省 = DEFAULT_THEME） */
  readonly theme?: ResolvedTheme;
  /**
   * 退出进程柄（ctrl+d——与 esc 同路保守收层后转装配；副屏件族「先收屏
   * 再转 onQuit」同路，组合根接线：缺席 = ctrl+d 无退出义仅收层）。
   */
  readonly onQuit?: () => void;
}

/**
 * 迁建前单行标题头（accent 纯着色 + 超宽 … 收口——标题内换行由写格面丢弃，
 * 与迁建前 `SelectPanel` 逐字节同形；B7 不动标题形——R41 审批面板头形归审批泳道）。
 */
class LegacyTitleHeader implements Renderable {
  constructor(
    private readonly title: string,
    private readonly style: Readonly<CellStyle>,
  ) {}

  measure(): number {
    return 1;
  }

  render(buffer: CellBuffer, region: Region): void {
    // 标题超宽 … 收口（无帽裸裁会静默丢失段尾）
    buffer.writeText(region.row, region.col, ellipsize(this.title, region.width), this.style);
  }
}

/**
 * 选择面板：单选浮层（B7 建在 `ListSelectionView` 之上——行形 / 指示位 / 页脚 /
 * 帽 / 选中形皆承统一选择列表）。onFinish 后赋（装配在 open 句柄后接线——闭包里关层）。
 *
 * 视口帽（fx2-B——`setMaxHeight` 实装）：选项数超帽时开滚动窗——外硬帽与内 8 行软帽
 * 取小、条目超视口时上下指示位各 1 行恒预留（仅画隐藏侧「↑/↓ N 更多」、滚动高度稳定
 * ——R168）；键面与选值语义不变（窗口只是呈现取景，选中恒在全集上移动）。
 *
 * 行形取组件缺省（B7 冷读清偿）：编号沟槽 `{›|空格} {n}. `、数字键 `1`–`9` 直达
 * （R165——不可搜索面；kitty text / key 双轨）、头间隙 1（R168）、折行（R165 缺省
 * `Wrapped`——长 hint 折到描述列、量高随之增长）。
 */
export class SelectPanel extends ListSelectionView {
  /** 完成回调（Enter 选定 value / Esc 取消收 ''）——装配接线 */
  onFinish?: (value: string) => void;
  /** 选项应答值（行序对位——行模型只持 label / hint） */
  private readonly values: readonly string[];
  /** 完成态（单次语义——onFinish 触发前置位，防重入双 resolve） */
  private done = false;

  constructor(options: SelectPanelOptions) {
    const theme = options.theme ?? DEFAULT_THEME;
    super({
      items: options.options.map((option) => ({ name: option.label, description: option.hint })),
      theme,
      header:
        options.title === undefined
          ? undefined
          : new LegacyTitleHeader(options.title, Object.freeze({ fg: theme.accent })),
      surface: 'panel',
      footerHint: SELECT_FOOTER_HINT,
      onQuit: options.onQuit,
      onSelect: (_item, index) => this.finish(this.values[index] ?? SELECT_CANCELLED),
      onCancel: () => this.finish(SELECT_CANCELLED),
    });
    this.values = options.options.map((option) => option.value);
  }

  /** 单次完成路（触发后锁完成态） */
  private finish(value: string): void {
    if (this.done) return;
    this.done = true;
    this.onFinish?.(value);
  }

  /**
   * ctrl+c 结算钩（R26 ③——OverlayContent 协议）：与 esc 同路保守收层（''——
   * select 撤销面同语义；ApprovalPanel 由 askApproval 装配映射 'cancel'）。
   * 完成态单次守卫已由父类 `ListSelectionView.onInterruptKey()` 单源承担（PR-B F2——
   * 不再在子类重复 `if (!this.done)` 形成等价死守卫）；`finish` 内的 `if (this.done) return;`
   * 保留为回调纵深防御。
   */
  onInterruptKey(): 'handled' {
    super.onInterruptKey();
    return 'handled';
  }
}

/** confirm 面板配置 */
export interface ConfirmPanelOptions {
  readonly message: string;
  /** 可选副题行（仅在两值选项形 `choices` 在场时呈现于标题之下，dim） */
  readonly subtitle?: string;
  /**
   * 两值选项形（Wave 3b R91 ①——安全项排前预选、光标可选的两项确认面板）：
   * 缺席 = 既有两键问答形（恒高 2 行、`enter/y 确认 · esc/n 取消`，逐字节零变化）；
   * 在场 = 内建两项 `ListSelectionView`（取消项 `cancelLabel` 排前预选 → `false`、
   * 确认项 `confirmLabel` 排后 → `true`；↑/↓ 移动、Enter 确认、Esc / ctrl+c 取消）。
   */
  readonly choices?: {
    /** 排前且预选的安全 / 取消项文案（选定 → `false`） */
    readonly cancelLabel: string;
    /** 排后的确认 / 执行项文案（选定 → `true`） */
    readonly confirmLabel: string;
  };
  /** 主题（仅 `choices` 两值选项形使用——复用 `ListSelectionView` 选中形；缺省 DEFAULT_THEME） */
  readonly theme?: ResolvedTheme;
  /** 确认键提示文案（缺省 'enter/y 确认'——双轨真可达后缺省明示 y） */
  readonly confirmHint?: string;
  /** 取消键提示文案（缺省 'esc/n 取消'——双轨真可达后缺省明示 n） */
  readonly cancelHint?: string;
  /**
   * 退出进程柄（ctrl+d——与 esc 同路保守收层〔false〕后转装配；副屏件族
   * 「先收屏再转 onQuit」同路，组合根接线：缺席 = ctrl+d 无退出义仅收层）。
   */
  readonly onQuit?: () => void;
}

/**
 * 确认面板：两键问答浮层（Enter/y → true、Esc/n → false——保守值 = 不动原状态）。
 *
 * 缺省键提示双轨明示（'enter/y 确认 · esc/n 取消'——2026-09-23 B2 翻档：
 * y/n text 轨修复后裸字母双轨真可达，缺省单键提示隐藏了实际可用键面；措辞
 * 与 memory-viewer 确认态行对齐）。显式传参覆盖能力保留（两 hint 各自可选）。
 *
 * B7：无列表形的两键问答——帧与键面零变化（键提示行维持 `hintLine` dim 既有调用位
 * 输出，R84 全载体迁移另批），仅补 `SurfaceView` 声明位（`presentation()` /
 * `completion()`）承接 `ViewStack`；编排层 `onFinish` 内同步关层——不双关不变量同
 * `SelectPanel`。居中确认弹层的新消费位走 `ListSelectionView.confirmation()`（R169）。
 *
 * Wave 3b R91 ①：`choices` 可选两值选项形——安全项排前预选、确认项排后，委托统一
 * 选择列表 `ListSelectionView` 承载（`presentation: 'inline'`、无数字直达防误触、
 * `setMaxHeight` 仅在两值选项形按实例挂接，既有两键形逐字节零变化）。
 */
export class ConfirmPanel implements SurfaceView {
  /** 完成回调——装配接线（同 SelectPanel 形） */
  onFinish?: (confirmed: boolean) => void;
  /** 视口帽注入（仅 `choices` 两值选项形存在——既有两键形保持 unaware 恒高 2 行） */
  readonly setMaxHeight?: (rows: number) => void;
  private done = false;
  private outcome: ViewCompletion = 'active';
  private readonly message: string;
  private readonly confirmHint: string;
  private readonly cancelHint: string;
  /** 退出进程柄（ctrl+d——收层后转装配；缺席 = 无退出义仅收层） */
  private readonly onQuit: (() => void) | undefined;
  /** 两值选项形委托列表（`choices` 缺席为 null，走既有两键问答形） */
  private readonly list: ListSelectionView | null;

  constructor(options: ConfirmPanelOptions) {
    this.message = options.message;
    this.confirmHint = options.confirmHint ?? 'enter/y 确认';
    this.cancelHint = options.cancelHint ?? 'esc/n 取消';
    this.onQuit = options.onQuit;
    if (options.choices !== undefined) {
      const { cancelLabel, confirmLabel } = options.choices;
      const list = new ListSelectionView({
        title: options.message,
        subtitle: options.subtitle,
        items: [{ name: cancelLabel, cancel: true }, { name: confirmLabel }],
        initialSelectedIndex: 0,
        theme: options.theme ?? DEFAULT_THEME,
        surface: 'panel',
        presentation: 'inline',
        autoNumberShortcuts: false,
        headerGap: 1,
        footerHint: SELECT_FOOTER_HINT,
        onQuit: options.onQuit,
        onSelect: () => this.finish(true),
        onCancel: () => this.finish(false),
      });
      this.list = list;
      this.setMaxHeight = (rows: number) => list.setMaxHeight(rows);
    } else {
      this.list = null;
    }
  }

  /** 呈现形声明（§5.2 R-b 缺省 inline——两键问答无 Centered 形） */
  presentation(): ViewPresentation {
    return 'inline';
  }

  /** 完成态声明（true → accepted / false → cancelled；`ViewStack.routeEvent` 据此自动弹栈） */
  completion(): ViewCompletion {
    return this.outcome;
  }

  /** 量高：两值选项形委托 `ListSelectionView`；既有两键形恒为消息 1 + 键提示 1 */
  measure(width: number): number {
    if (this.list !== null) return this.list.measure(width);
    void width;
    return 2;
  }

  /** 落位：两值选项形委托 `ListSelectionView`；既有两键形铺底空格 → 消息 → 键提示（dim） */
  render(buffer: CellBuffer, region: Region): void {
    if (this.list !== null) {
      this.list.render(buffer, region);
      return;
    }
    for (let r = 0; r < region.height; r++) {
      for (let c = 0; c < region.width; c++) {
        buffer.setCell(region.row + r, region.col + c, ' ');
      }
    }
    // 区域界守卫（同 SelectPanel 对称形——十六役扫 #1）：measureOverlayStack
    // 逐层硬截后本面板可收到 height 0/1 的 region（极小终端/多层叠开余量耗
    // 尽形），消息与键提示行不判高度会溢写越区行——键提示漏进编辑器框内
    const bottom = region.row + region.height;
    // 消息与键提示行超宽 … 收口（区域 = 全终端宽——无帽裸裁静默丢段尾）
    if (region.row < bottom) {
      buffer.writeText(region.row, region.col, ellipsize(this.message, region.width));
    }
    if (region.row + 1 < bottom) {
      buffer.writeText(
        region.row + 1,
        region.col,
        // 键位提示行拼装走 hintLine 单源（07 §4.4 律三——串接符「 · 」不自写）
        ellipsize(hintLine(this.confirmHint, this.cancelHint), region.width),
        HINT_STYLE,
      );
    }
  }

  /**
   * 事件分发：两值选项形委托 `ListSelectionView`（↑/↓ 选择、Enter 确认当前项、
   * Esc / ctrl+c 取消）；既有两键形维持 Enter/y 确认、Esc/n 取消（保守值）。
   *
   * y/n 双轨同判：裸字母两轨都以 kind:'text' 事件到达（legacy 地面态
   * textRun 冲刷；kitty flag 1 下纯文本键也不产 CSI u）——text 轨判先于
   * asKey 短路（memory-viewer 确认态同形），否则 isPlainKey 分支永不可达
   * 即死键。
   */
  handleEvent(event: InputEvent): boolean {
    if (this.list !== null) return this.list.handleEvent(event);
    // text 轨双判：单字符整串等值（y/n）应答；其余 text 层内终局（模态独占）
    if (event.kind === 'text') {
      if (this.done) return true; // 完成态静默（单次语义）
      if (event.text === 'y') {
        this.finish(true);
        return true;
      }
      if (event.text === 'n') {
        this.finish(false);
        return true;
      }
      return true;
    }
    const e = asKey(event);
    if (e === null) return true;
    if (e.phase === 'release' || this.done) return true;
    if (e.ctrl || e.alt || e.shift || e.meta) {
      // ctrl+d 例外（副屏件族「先收屏再转 onQuit」同路——SelectPanel 同形）：
      // 与 esc 同路保守收层（false = 不动原状态）后转装配退出柄；ctrl+c 走
      // 结算钩（R26 ③——直调面防御位，生产路经路由层①）；其余修饰键维持
      // 纯吞（模态独占不穿透主屏键路）
      if (e.ctrl && !e.alt && !e.shift && !e.meta && e.key === 'd') {
        this.finish(false);
        this.onQuit?.();
      } else if (e.ctrl && !e.alt && !e.shift && !e.meta && e.key === 'c') {
        this.onInterruptKey();
      }
      return true;
    }
    if (isPlainKey(e, 'enter') || isPlainKey(e, 'y')) {
      this.finish(true);
      return true;
    }
    if (isPlainKey(e, 'escape') || isPlainKey(e, 'n')) {
      this.finish(false);
      return true;
    }
    return true; // 其余键层内终局
  }

  /** 单次完成路 */
  private finish(confirmed: boolean): void {
    if (this.done) return;
    this.done = true;
    this.outcome = confirmed ? 'accepted' : 'cancelled';
    this.onFinish?.(confirmed);
  }

  /** ctrl+c 结算钩（R26 ③——与 esc 同路保守收层 false；SelectPanel 同形） */
  onInterruptKey(): 'handled' {
    if (this.list !== null) {
      this.list.onInterruptKey();
      return 'handled';
    }
    this.finish(false);
    return 'handled';
  }
}

/** 视图固定区槽位声明（§5.3——编排层 `layoutFixed` 按声明位分组的读面） */
const APPROVAL_SLOT = 'approval';

/**
 * 审批面板呈现带标记（件 B——2026-10-16 用户三反馈：07 §4.3 呈现位再翻档）：
 * SelectPanel 零逻辑子类——行为/键面/量高全承父类，唯声明位供 renderFixed
 * 分组判据（B7 起 `fixedSlot(): 'approval'` 声明位取代 `instanceof`——设计稿
 * §5.3「`instanceof ApprovalPanel` 分组退役，改声明位」）。用户令「不要放在输入框
 * 下面，要放在输入框底部……输入框底部的那个区域，就跟子代理是一个区域的」——
 * 审批 ask 应答面板自编辑器下方应答段迁底栈带（footer 之后、JobPanel 之前）；
 * confirm/select 面板与 ask 提示行不随迁（用户仅点名审批）。占焦模态律/键路由
 * 零改（呈现位迁移非交互语义迁移）。
 *
 * 呈现形声明 `presentation(): 'inline'`（§5.3：`BottomArea` 按 `driver.geometry.ownsScreen`
 * 分诊——inline 模式底栈带段、owned 模式 Inline 视图替换 composer）；R41 审批面板
 * 头形与 R143 esc/ctrl+c 同路不在本批（归 Wave 3 审批泳道）。
 */
export class ApprovalPanel extends SelectPanel {
  presentation(): ViewPresentation {
    return 'inline';
  }

  /** 固定区槽位声明——编排层据此把审批面板编入底栈带段（`approval`），不走 `overlay` 段 */
  fixedSlot(): typeof APPROVAL_SLOT {
    return APPROVAL_SLOT;
  }
}

/**
 * 读视图的固定区槽位声明（声明位分诊单源）：声明 `fixedSlot()` 返 `'approval'` 即
 * 底栈带，其余（含未声明者）归 `overlay` 常规段。`renderFixed` 以本函数取代
 * `instanceof ApprovalPanel` 判据——零逻辑子类之外任何视图声明同位即同带。
 */
export function fixedSlotOf(view: SurfaceView): 'overlay' | 'approval' {
  const declared = (view as { fixedSlot?: () => unknown }).fixedSlot;
  return typeof declared === 'function' && declared.call(view) === APPROVAL_SLOT ? 'approval' : 'overlay';
}
