/**
 * 一次性问答面板族（07 §4.3）：select / confirm 的主屏浮层实装 +
 * ApprovalPanel 呈现带标记（件 B——2026-10-16 用户三反馈：审批迁底栈带的
 * 分组判据零逻辑子类，见文末）。
 *
 * - select：↑/↓ 移动高亮（循环）、pagedown/pageup/home/end 翻页直达（钳首末
 *   不循环）、Enter 选定、Esc 取消收 ''（与撤销面保守值同语义）；
 *   选项数超视口帽时开滚动窗（fx2-B——光标居中 + 顶/底「↑/↓ N 更多」指示行，
 *   ViewportCapAware——固定区总高恒 ≤ 截断预算，不触发主屏陈货守卫整段不写）；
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
 */
import type { CellBuffer, InputEvent, Region, Renderable } from '../../engine/index.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import type { CellStyle } from '../../engine/index.js';
import { ellipsize } from '../../engine/index.js';
import { hintLine } from '../keys/hint.js';
import { listActionOf } from '../keys/list-nav.js';
import { fitRowSegments } from '../row-segments.js';
import {
  activeRowStyleOf,
  activeSecondaryStyleOf,
  CURSOR_MARK,
  moreHint,
  paintSelectionRow,
} from '../panels/panel-chrome.js';
import { DIM_STYLE } from '../../engine/index.js';

/** 保守取消值（select——空串与撤销面同语义） */
export const SELECT_CANCELLED = '';

/** 说明段样式（dim） */
const HINT_STYLE: Readonly<CellStyle> = DIM_STYLE;

/** menu surface inset 常数（Codex 复刻 R-6：上1/下1/左2/右2——「面板即大号用户消息块」） */
const SURFACE_INSET_V = 1;
const SURFACE_INSET_H = 2;

/**
 * 单行左右双段预算排版已迁件外单源 row-segments（2026-09-21 TUI 第四役挂账②
 * 私拷贝收尾——两处私拷贝删除，本件只消费）：hint 段先按预算截成 … 省略形再
 * 右对齐、label 段以右段实占后余宽为帽 … 收口。单源较私拷贝收紧一处——
 * 预算 0（窗宽 ≤ 2 且右段非空）由放行原宽（右对齐起列为负、尾段从行首
 * 覆写整行）收紧为丢弃右段（负起列结构性封堵）。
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
 * 视口帽感知面板协议（fx2-B）：装配层（renderFixed）栈低到高逐层注入「本层
 * 可用高帽」——支持本协议的面板在选项数超帽时开滚动窗自适收缩，固定区总高
 * 恒 ≤ 截断预算（绝不让固定区超高触发 MainScreen 陈货守卫整段不写——模态
 * 开屏即黑）。未实现本协议的面板（ConfirmPanel 等矮面板）不受扰恒满高。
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
 * 选择面板：单选浮层。onFinish 后赋（装配在 open 句柄后接线——闭包里关层）。
 *
 * 视口帽（fx2-B——ViewportCapAware 实装）：选项数超帽时开滚动窗——光标
 * 居中可视 + 顶/底「↑ N 更多」/「↓ N 更多」指示行（隐藏侧才显；moreHint
 * 中文形单源——件头第 6 行同形）；键面与
 * 选值语义不变（窗口只是呈现取景，activeIndex 恒在全集上移动）。
 */
export class SelectPanel implements Renderable, ViewportCapAware {
  /** 完成回调（Enter 选定 value / Esc 取消收 ''）——装配接线 */
  onFinish?: (value: string) => void;
  private activeIndex = 0;
  private done = false;
  private readonly title: string | undefined;
  private readonly options: readonly SelectOption[];
  /** 标题样式（accent 派生——构造期主题定值，一次性面板无换装面） */
  private readonly titleStyle: Readonly<CellStyle>;
  /**
   * 选中行主段样式（panel-chrome activeRowStyleOf 单源——R29/spec-12 填充形：
   * selectionBg 在场 = bg 填充 + fg 可读色 + bold；缺席回退 inverse + bold）。
   * 构造期主题定值，一次性面板无换装面。
   */
  private readonly activeStyle: Readonly<CellStyle>;
  /**
   * 选中行次级段样式（hint 段在选中行——activeSecondaryStyleOf 单源：同底、
   * 去 dim、不 bold；次级描述段维持其字重）。
   */
  private readonly activeSecondaryStyle: Readonly<CellStyle>;
  /**
   * menu surface 底色铺底样式（userMessageBg——Codex 复刻 R-6：探测背景
   * 在场时面板铺底色块 + inset 上1/下1/左2/右2，「面板即大号用户消息块」；
   * 缺席 = null——无底色无 inset 诚实回退现状形。补全弹窗不吃底色——两类
   * 面分立在案（autocomplete/popup）
   */
  private readonly surfaceStyle: Readonly<CellStyle> | null;
  /** surface 在场时的 inset 行数（量高参与——缺席 0） */
  private readonly surfaceRows: number;
  /** 视口帽（null = 未注入——恒满高不窗口化；装配层逐帧注入最新值） */
  private maxHeight: number | null = null;
  /** 退出进程柄（ctrl+d——与 esc 同路保守收层后转装配；缺席 = 无退出义仅收层） */
  private readonly onQuit: (() => void) | undefined;

  constructor(options: SelectPanelOptions) {
    const theme = options.theme ?? DEFAULT_THEME;
    this.title = options.title;
    this.options = options.options;
    this.titleStyle = Object.freeze({ fg: theme.accent });
    this.activeStyle = activeRowStyleOf(theme);
    this.activeSecondaryStyle = activeSecondaryStyleOf(theme);
    this.surfaceStyle = theme.userMessageBg === undefined ? null : Object.freeze({ bg: theme.userMessageBg });
    this.surfaceRows = this.surfaceStyle === null ? 0 : SURFACE_INSET_V * 2;
    this.onQuit = options.onQuit;
  }

  /** 帽注入（ViewportCapAware——renderFixed 栈低到高逐层调用） */
  setMaxHeight(rows: number): void {
    this.maxHeight = rows;
  }

  /**
   * 取景窗口（measure / render 单源）：未超帽恒全景；超帽开窗——窗行 =
   * 帽 - 标题行 - 上下指示行 2 - surface inset 行（下限 1——光标行恒可视），
   * 窗顶 = 光标 - 半窗居中钳 [0, 末窗顶]；above/below = 窗外隐藏数（指示行
   * 渲染依据）。
   */
  private view(): { windowed: boolean; titleRows: number; start: number; count: number; above: number; below: number } {
    const titleRows = this.title !== undefined ? 1 : 0;
    const total = this.options.length;
    const full = titleRows + total + this.surfaceRows;
    if (this.maxHeight === null || full <= this.maxHeight) {
      return { windowed: false, titleRows, start: 0, count: total, above: 0, below: 0 };
    }
    const count = Math.max(1, this.maxHeight - titleRows - 2 - this.surfaceRows); // 1 = 光标行保底
    // 光标居中（半窗偏移钳窗界——首项贴顶 / 末项沉底自然涌现）
    const start = Math.min(Math.max(0, this.activeIndex - Math.floor(count / 2)), Math.max(0, total - count));
    return { windowed: true, titleRows, start, count, above: start, below: Math.max(0, total - start - count) };
  }

  /** 量高：surface inset + 标题（有则 1）+ 选项行数（超帽窗口化——实显窗行 + 实显指示行） */
  measure(width: number): number {
    void width; // 高与宽无关（截断不折行）
    const v = this.view();
    if (!v.windowed) return v.titleRows + this.options.length + this.surfaceRows;
    // 帽内如实（实显指示行才计——above/below 隐藏侧为 0 时不占行）
    return Math.min(
      Math.max(1, this.maxHeight ?? 1),
      v.titleRows + v.count + (v.above > 0 ? 1 : 0) + (v.below > 0 ? 1 : 0) + this.surfaceRows,
    );
  }

  /** 落位：铺底（surface 在场 = 底色块）→ inset 内：标题 →（窗口化时顶指示）→ 选项行 →（底指示） */
  render(buffer: CellBuffer, region: Region): void {
    // 铺底（写格覆盖——未写格会透出主树文字；menu surface 在场 = userMessageBg
    // 底色块 + inset 上1/下1/左2/右2——「面板即大号用户消息块」〔Codex 复刻
    // R-6〕；缺席 = 空格白底现状形）
    const base = this.surfaceStyle;
    for (let r = 0; r < region.height; r++) {
      for (let c = 0; c < region.width; c++) {
        buffer.setCell(region.row + r, region.col + c, ' ', base ?? undefined);
      }
    }
    // 内容原点与可用宽（inset 在场时整体内收；缺席 = 全宽原点）
    const insetV = base === null ? 0 : SURFACE_INSET_V;
    const col0 = region.col + (base === null ? 0 : SURFACE_INSET_H);
    const width = region.width - (base === null ? 0 : SURFACE_INSET_H * 2);
    const v = this.view();
    // 内容界（防御——measure 钳帽后行数可少于内容需求；底 inset 行不写内容）
    const bottom = region.row + region.height - insetV;
    let row = region.row + insetV;
    if (this.title !== undefined && row < bottom) {
      // 标题超宽 … 收口（内容宽 = 区域宽 − 左右 inset——无帽裸裁会静默丢失段尾）
      buffer.writeText(row, col0, ellipsize(this.title, width), this.titleStyle);
      row += 1;
    }
    if (v.windowed && v.above > 0 && row < bottom) {
      // 界面美化役美学注②：溢出指示中文单形「↑ N 更多」（moreHint 单源）
      buffer.writeText(row, col0, moreHint('↑', v.above), HINT_STYLE);
      row += 1;
    }
    const end = v.start + v.count;
    for (let i = v.start; i < end && row < bottom; i++, row++) {
      const active = i === this.activeIndex;
      const option = this.options[i]!;
      // 前缀：选中行 `› ` 沟槽（CURSOR_MARK 单源——R29/spec-12 翻档：R-6 弃符形
      // 退役；codex command_popup.rs:237-245 name_prefix_spans `› ` / `  ` 同构）、
      // 未选中行两空格缩进维持
      const prefix = active ? `${CURSOR_MARK} ` : '  ';
      // 选中行先整行铺底（内容宽 [col0, col0+width)——inset 边带维持 surface；
      // 截断行尾段由此补齐到右缘），后写段覆写格样式
      if (active) paintSelectionRow(buffer, row, col0, width, this.activeStyle);
      // 行预算排版（件外单源 row-segments）：label 段与 hint 段各自 … 收口
      // 不交叠——极长 hint 原宽右对齐会负起列覆写整行（生产链 fs 写审批
      // 路径 hint 的修前坏形）；预算 0（窗宽 ≤ 2）丢右段不放行原宽
      const { left, right, rightWidth } = fitRowSegments(`${prefix}${option.label}`, option.hint, width);
      buffer.writeText(row, col0, left, active ? this.activeStyle : undefined);
      // 说明段右对齐（未选中 dim 恒态；选中行走次级段样式——同底去 dim 不 bold，
      // 不随高亮变脸变粗；按显示宽——CJK 段宽 ≠ 码位数）
      if (rightWidth > 0) {
        buffer.writeText(row, col0 + width - rightWidth, right, active ? this.activeSecondaryStyle : HINT_STYLE);
      }
    }
    if (v.windowed && v.below > 0 && row < bottom) {
      // 界面美化役美学注②：溢出指示中文单形「↓ N 更多」（moreHint 单源）
      buffer.writeText(row, col0, moreHint('↓', v.below), HINT_STYLE);
    }
  }

  /**
   * 事件分发：完成态静默；消费 list 键面单源（R157——↑/ctrl+p/ctrl+k/k 循环上移、
   * ↓/ctrl+n/ctrl+j/j 循环下移、pgup/ctrl+b 与 pgdn/ctrl+f 翻页、home/end 首末、
   * enter 选定、esc 取消）；ctrl+d 保守收层转 onQuit、ctrl+c 走结算钩。
   */
  handleEvent(event: InputEvent): boolean {
    if (this.done) return true;
    // kitty disambiguate 轨裸字母走 text 事件：非可搜索面裸 j / k 同 list 导航
    if (event.kind === 'text') {
      if (event.text === 'k') {
        this.activeIndex = this.activeIndex === 0 ? this.options.length - 1 : this.activeIndex - 1;
      } else if (event.text === 'j') {
        this.activeIndex = this.activeIndex === this.options.length - 1 ? 0 : this.activeIndex + 1;
      }
      return true;
    }
    const e = asKey(event);
    if (e === null) return true; // 面板占焦——非键事件（IME / 粘贴）层内终局
    if (e.phase === 'release') return true;
    // 保留键优先：ctrl+d 保守收层转 onQuit；ctrl+c 走结算钩（R26 ③ 直调面防御位）
    if (e.ctrl && !e.alt && !e.shift && !e.meta && e.key === 'd') {
      this.finish(SELECT_CANCELLED);
      this.onQuit?.();
      return true;
    }
    if (e.ctrl && !e.alt && !e.shift && !e.meta && e.key === 'c') {
      this.onInterruptKey();
      return true;
    }
    const action = listActionOf(e);
    switch (action) {
      case 'move-up':
        this.activeIndex = this.activeIndex === 0 ? this.options.length - 1 : this.activeIndex - 1;
        return true;
      case 'move-down':
        this.activeIndex = this.activeIndex === this.options.length - 1 ? 0 : this.activeIndex + 1;
        return true;
      case 'page-up':
      case 'page-down': {
        // 翻页键族（pagedown/pageup/ctrl+f/ctrl+b）：直达键语义，越界钳首末不循环
        const page = Math.max(1, this.view().count); // 空集窗行下限 1 兜底
        const next = this.activeIndex + (action === 'page-down' ? page : -page);
        this.activeIndex = Math.min(Math.max(0, next), Math.max(0, this.options.length - 1));
        return true;
      }
      case 'jump-top':
        this.activeIndex = 0;
        return true;
      case 'jump-bottom':
        this.activeIndex = Math.max(0, this.options.length - 1); // 空集防御（-1 → 0 钳位）
        return true;
      case 'accept':
        this.finish(this.options[this.activeIndex]?.value ?? SELECT_CANCELLED);
        return true;
      case 'cancel':
        this.finish(SELECT_CANCELLED);
        return true;
      default:
        return true; // 其余键（含横向键与未绑修饰键）层内终局（模态独占——不穿透）
    }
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
   * 消费即结算在身 ask——返 'handled'（路由层据此不再下行）。
   */
  onInterruptKey(): 'handled' {
    this.finish(SELECT_CANCELLED);
    return 'handled';
  }
}

/** confirm 面板配置 */
export interface ConfirmPanelOptions {
  readonly message: string;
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
 */
export class ConfirmPanel implements Renderable {
  /** 完成回调——装配接线（同 SelectPanel 形） */
  onFinish?: (confirmed: boolean) => void;
  private done = false;
  private readonly message: string;
  private readonly confirmHint: string;
  private readonly cancelHint: string;
  /** 退出进程柄（ctrl+d——收层后转装配；缺席 = 无退出义仅收层） */
  private readonly onQuit: (() => void) | undefined;

  constructor(options: ConfirmPanelOptions) {
    this.message = options.message;
    this.confirmHint = options.confirmHint ?? 'enter/y 确认';
    this.cancelHint = options.cancelHint ?? 'esc/n 取消';
    this.onQuit = options.onQuit;
  }

  /** 量高：消息 1 + 键提示 1 */
  measure(width: number): number {
    void width;
    return 2;
  }

  /** 落位：铺底空格 → 消息 → 键提示（dim） */
  render(buffer: CellBuffer, region: Region): void {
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
   * 事件分发：Enter/y 确认、Esc/n 取消（保守值）。
   *
   * y/n 双轨同判：裸字母两轨都以 kind:'text' 事件到达（legacy 地面态
   * textRun 冲刷；kitty flag 1 下纯文本键也不产 CSI u）——text 轨判先于
   * asKey 短路（memory-viewer 确认态同形），否则 isPlainKey 分支永不可达
   * 即死键。
   */
  handleEvent(event: InputEvent): boolean {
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
    this.onFinish?.(confirmed);
  }

  /** ctrl+c 结算钩（R26 ③——与 esc 同路保守收层 false；SelectPanel 同形） */
  onInterruptKey(): 'handled' {
    this.finish(false);
    return 'handled';
  }
}

/**
 * 审批面板呈现带标记（件 B——2026-10-16 用户三反馈：07 §4.3 呈现位再翻档）：
 * SelectPanel 零逻辑子类——行为/键面/量高全承父类，唯类型标记供 renderFixed
 * 分组判据（instanceof 审批组 vs 常规组，类型级判据零运行时开销）。用户令
 * 「不要放在输入框下面，要放在输入框底部……输入框底部的那个区域，就跟
 * 子代理是一个区域的」——审批 ask 应答面板自编辑器下方应答段迁底栈带
 * （footer 之后、JobPanel 之前）；confirm/select 面板与 ask 提示行不随迁
 * （用户仅点名审批）。占焦模态律/键路由零改（呈现位迁移非交互语义
 * 迁移）。
 */
export class ApprovalPanel extends SelectPanel {}
