/**
 * 视图栈（tui-screen 总体设计 §2.2「ViewStack」——`OverlayStack` 的泛化单源，B3）：
 * 底部区视图栈的内容源与输入路由的「先吃段」。
 *
 * 自 `overlay/overlay.ts` 平移承接既有全部行为（栈序即叠放序 / 模态独占 / 句柄
 * 幂等关闭 / onChange 通知 / 3a `w3-keys` `7e24f30` 已落码的 R94
 * `ActivationKeyGuard`——语义零改），并在其上加法泛化：
 * - 三态呈现 `presentation()`（`inline` / `centered` / `full`）与几何分诊观测面
 *   （`topPresentation` / `topBottomView` / `hasFullView`——owned 下 `full` 视图
 *   入栈仅供路由与门控，§5.2 R-d：`BottomArea` 几何不含它）；
 * - `completion()` 自动弹栈（§5.2 R-b：视图完成态变为 `'accepted'` / `'cancelled'`
 *   时自动出栈）与 `onClosed` 单源收屏通知（`handle.close()` 与自动弹栈共用同一
 *   条目关态旗标——互斥幂等、恰触发一次）；
 * - 句柄扩充可选 `requestRepaint()`（构造或 push 级注入 `onRequestRepaint` 透传，
 *   已关层后静默 no-op）。
 *
 * `overlay/overlay.ts` 桥接再出本件并以 `ViewStack as OverlayStack` 单源同体导出，
 * 全部既有调用方零破坏（`open` 与 `push` 同义——旧名保留）。
 */
import type { InputEvent } from '../../engine/index.js';
import type { OverlayHandle, SurfaceView, ViewCompletion, ViewPresentation } from './types.js';

/** 栈条目（句柄闭包的持有体） */
interface ViewEntry {
  readonly content: SurfaceView;
  /** 本条目专属请帧回调（push 级覆盖；缺席回落栈级 `onRequestRepaint`） */
  readonly onRequestRepaint: (() => void) | undefined;
  /** 已关态（手动 `handle.close()` 与自动弹栈共用同一旗标——`onClosed` 恰一次的幂等锚） */
  closed: boolean;
}

/** 视图过渡激活键守卫初窗（ms——codex activation_key_guard.rs:11 INITIAL_GUARD = 1s） */
export const ACTIVATION_INITIAL_GUARD_MS = 1000;

/** 视图过渡激活键守卫续窗（ms——codex activation_key_guard.rs:12 LEGACY_REPEAT_GUARD = 1s） */
export const ACTIVATION_LEGACY_REPEAT_GUARD_MS = 1000;

/** 视图过渡激活键守卫只读快照（07 §4.1 L252 R94 规范位形） */
export interface ViewTransitionKeyGuardState {
  readonly key: string;
  readonly activatedAt: number;
  readonly active: boolean;
}

/** 判 ctrl+c（安全生命线——永不入激活键守卫、永不被守卫吞） */
function isCtrlC(event: InputEvent): boolean {
  return (
    event.kind === 'key' && event.ctrl && !event.alt && !event.shift && !event.meta && event.key.toLowerCase() === 'c'
  );
}

/** 提取事件的物理键标识（用于激活键守卫同键比对；ctrl+c 与 release 排除返 null） */
export function physicalKeyOfEvent(event: InputEvent): string | null {
  if (event.kind === 'key') {
    if (event.phase === 'release' || isCtrlC(event)) return null;
    return event.key === ' ' ? 'space' : event.key.toLowerCase();
  }
  if (event.kind === 'text' && event.text.length === 1) {
    return event.text === ' ' ? 'space' : event.text.toLowerCase();
  }
  return null;
}

/** 判控制键（enter / escape——空栈期 input-ask 文本输入态仅护此两键，不吞合法首字） */
function isTransitionControlKey(event: InputEvent): boolean {
  if (event.kind !== 'key') return false;
  const k = event.key.toLowerCase();
  return !event.ctrl && !event.alt && !event.meta && (k === 'enter' || k === 'escape');
}

/** 过渡守卫消费选项 */
export interface TransitionGuardConsumeOptions {
  /**
   * 仅护控制键（enter / escape）：空栈期 input-ask 文本输入态下设为 true，
   * 避免 confirm('y') 紧接 input-ask 时误吞合法可打印首字（如 "yes\r" 的 'y'）；
   * 命中非控制键的可打印输入时立即解守卫并放行。
   */
  readonly controlKeysOnly?: boolean;
}

/**
 * 视图过渡激活键守卫（R94——2026-12-03 TUI 对标 Codex 批 3a，07 §4.1 L252；
 * 对标 codex tui/src/activation_key_guard.rs:10-72 legacy 回退窗形）。
 *
 * 产线推栈 `>5u`（1 | 4，无位 2）故相位恒 press，按住 Enter/Esc 等激活键跨越
 * 面板过渡时会作为普通 press 落入新面板导致误结算。守卫在视图过渡时记录激活键与
 * 时刻：1s 窗内同物理键 press / repeat 吞并续窗 1s，他键即解，release 清并吞；
 * ctrl+c 永不受守卫影响（打断永可达）。ViewStack 与 SetupWizardPanel 共用本件。
 */
export class ActivationKeyGuard {
  private state: { key: string; activatedAt: number; blockUntil: number; active: boolean } | null = null;

  /** 只读观测快照（未武装返 null） */
  get snapshot(): ViewTransitionKeyGuardState | null {
    if (this.state === null) return null;
    return { key: this.state.key, activatedAt: this.state.activatedAt, active: this.state.active };
  }

  /** 武装守卫（记物理键 + 时刻，初窗 1s） */
  arm(key: string, nowMs: number): void {
    const normalized = key === ' ' ? 'space' : key.toLowerCase();
    this.state = {
      key: normalized,
      activatedAt: nowMs,
      blockUntil: nowMs + ACTIVATION_INITIAL_GUARD_MS,
      active: true,
    };
  }

  /** 清守卫 */
  clear(): void {
    this.state = null;
  }

  /**
   * 消费检查：返回 true 表示本事件被守卫吞掉（不应转发给目标面板）。
   * - ctrl+c：解守卫并放行（返 false）；
   * - 同物理键 release：解守卫并吞（返 true）；
   * - 同物理键 repeat 或窗内 press：续窗 1s 并吞（返 true）；
   * - 同物理键超窗 press：解守卫并放行（返 false）；
   * - 他键 press / repeat / text：即解守卫并放行（返 false）。
   */
  consume(event: InputEvent, nowMs: number): boolean {
    if (this.state === null || !this.state.active) return false;
    if (event.kind === 'key') {
      if (isCtrlC(event)) {
        this.state.active = false;
        return false;
      }
      const key = event.key === ' ' ? 'space' : event.key.toLowerCase();
      if (key === this.state.key) {
        if (event.phase === 'release') {
          this.state.active = false;
          return true;
        }
        if (event.phase === 'repeat' || nowMs <= this.state.blockUntil) {
          this.state.blockUntil = Math.max(this.state.blockUntil, nowMs + ACTIVATION_LEGACY_REPEAT_GUARD_MS);
          return true;
        }
        this.state.active = false;
        return false;
      }
      if (event.phase === 'press' || event.phase === 'repeat') {
        this.state.active = false;
      }
      return false;
    }
    if (event.kind === 'text') {
      if (event.text.length === 1) {
        const key = event.text === ' ' ? 'space' : event.text.toLowerCase();
        if (key === this.state.key) {
          if (nowMs <= this.state.blockUntil) {
            this.state.blockUntil = Math.max(this.state.blockUntil, nowMs + ACTIVATION_LEGACY_REPEAT_GUARD_MS);
            return true;
          }
          this.state.active = false;
          return false;
        }
      }
      this.state.active = false;
      return false;
    }
    return false;
  }
}

/** ViewStack 构造选项（注入钟与默认请帧回调均可控） */
export interface ViewStackOptions {
  /** 注入钟（R94 1s 守卫窗判时；缺省系统钟） */
  readonly now?: () => number;
  /**
   * 栈级默认请帧回调（句柄 `requestRepaint()` 透传目标；push 级 `onRequestRepaint`
   * 可逐视图覆盖）：视图内部异步状态变更经此通知宿主 / 驱动请帧。
   */
  readonly onRequestRepaint?: () => void;
}

/** 入栈选项 */
export interface ViewStackPushOptions {
  /** 本视图专属请帧回调（缺席时回落栈级 `onRequestRepaint`） */
  readonly onRequestRepaint?: () => void;
}

/** 读视图呈现形（缺省 `presentation()` 视为 `'inline'`） */
function presentationOf(view: SurfaceView): ViewPresentation {
  return view.presentation?.() ?? 'inline';
}

/** 读视图完成态（缺省 `completion()` 视为 `'active'`） */
function completionOf(view: SurfaceView): ViewCompletion {
  return view.completion?.() ?? 'active';
}

/**
 * 视图栈：`OverlayStack` 的泛化单源（旧名经 `overlay/overlay.ts` 别名导出）。
 *
 * 装配序（每帧）：编排层与 `BottomArea` 经 `contents` / `topBottomView()` 获取底部区
 * 视图（`full` 视图入栈仅作路由与门控，底部区几何不含它，§5.2 R-d）；
 * 路由序（每键）：`routeEvent`（栈非空模态独占短路三序，含 R94 视图过渡激活键守卫）
 * → 命令 / 队列 / 输入框。
 *
 * 自动弹栈（§5.2 R-b）：`routeEvent` 将事件交栈顶视图处理后，若其 `completion?.()`
 * 变为 `'accepted'` 或 `'cancelled'`，自动从栈中移除该视图并调用其 `onClosed?.()`
 * （若视图已在 `handleEvent` 内通过 `handle.close()` 关闭则不重复触发），并按结算键
 * 自动武装 R94 守卫。
 */
export class ViewStack {
  private entries: ViewEntry[] = [];
  /** 注入钟（R94 守卫窗判时——装配位可改接 backend.now；缺省系统钟） */
  now: () => number;
  /** 栈级请帧回调（可在构造期传入或装配期后赋；供句柄 `requestRepaint()` 缺省透传） */
  onRequestRepaint: (() => void) | undefined;
  private readonly guard = new ActivationKeyGuard();
  /** 栈变更通知（开 / 关 / 自动弹栈——装配层接重绘请求与注意态对账） */
  onChange?: () => void;

  constructor(options: ViewStackOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.onRequestRepaint = options.onRequestRepaint;
  }

  /** 视图过渡激活键守卫只读快照（R94 观测面） */
  get viewTransitionKeyGuard(): ViewTransitionKeyGuardState | null {
    return this.guard.snapshot;
  }

  /** 显式武装激活键守卫（新面板由外部按键 push 时调用） */
  armViewTransitionGuard(key: string): void {
    this.guard.arm(key, this.now());
  }

  /**
   * 空栈期过渡守卫消费（R94——丙 B1 勘正）：面板经 Enter / Esc 结算关层后 1s 窗内
   * 同物理键 press / repeat 仍在此吞并续窗，防「按住连发」穿透到主屏后继面
   * （input-ask 误提交 / Esc 误取消或忙态误打断）。返回 true = 本事件被吞。
   * - ctrl+c 永不受守卫影响（返 false 并解守卫——打断永可达）；
   * - `controlKeysOnly`（空栈期 input-ask 文本输入态）：仅护 enter / escape 两控制键，
   *   可打印 text 首字（如 confirm('y') 紧接 input-ask 输入 "yes"）不吞——命中即解
   *   守卫并放行。
   */
  consumeTransitionGuard(event: InputEvent, options?: TransitionGuardConsumeOptions): boolean {
    if (options?.controlKeysOnly === true && !isTransitionControlKey(event)) {
      if (event.kind === 'key' && (event.phase === 'release' || isCtrlC(event))) {
        return this.guard.consume(event, this.now());
      }
      // 文本输入态下的可打印 text 或非 enter/escape 键：不吞合法首字，命中即解守卫放行
      if (event.kind === 'text' || event.kind === 'key') {
        this.guard.clear();
      }
      return false;
    }
    return this.guard.consume(event, this.now());
  }

  /** 在场视图数 */
  get size(): number {
    return this.entries.length;
  }

  /** 在场视图只读快照（栈底→栈顶——装配层量高遍历 / 测试观测面） */
  get contents(): readonly SurfaceView[] {
    return this.entries.map((entry) => entry.content);
  }

  /** 栈顶视图（栈空返 null） */
  get top(): SurfaceView | null {
    const entry = this.entries[this.entries.length - 1];
    return entry === undefined ? null : entry.content;
  }

  /** 栈顶视图的呈现形（栈空返 null；缺省 `presentation()` 视为 `'inline'`） */
  topPresentation(): ViewPresentation | null {
    const top = this.top;
    return top === null ? null : presentationOf(top);
  }

  /**
   * 栈顶非 `'full'` 视图（供 `BottomArea` 几何分诊——§5.2 R-d：owned 下 `'full'`
   * 视图入栈仅作路由与门控，`BottomArea` 几何不含 `'full'`）。
   */
  topBottomView(): SurfaceView | null {
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const content = this.entries[i]!.content;
      if (presentationOf(content) !== 'full') return content;
    }
    return null;
  }

  /** 是否存在 `'full'` 视图（任意栈位——用于路由门控与驱动层判定） */
  hasFullView(): boolean {
    return this.entries.some((entry) => presentationOf(entry.content) === 'full');
  }

  /**
   * 入栈：压栈 + 通知 `onChange` + 返回句柄（幂等关闭 + 可选 `requestRepaint` 透传）。
   */
  push(view: SurfaceView, opts?: ViewStackPushOptions): OverlayHandle {
    const entry: ViewEntry = { content: view, onRequestRepaint: opts?.onRequestRepaint, closed: false };
    this.entries.push(entry);
    this.onChange?.();
    return {
      close: () => {
        this.closeEntry(entry);
      },
      get closed() {
        return entry.closed;
      },
      requestRepaint: () => {
        // 已关层后的迟到请帧静默忽略，防已关闭视图异步回调触发无效重绘
        if (entry.closed) return;
        (entry.onRequestRepaint ?? this.onRequestRepaint)?.();
      },
    };
  }

  /** 兼容旧名：等价于 `push(view, opts)`（供 `OverlayStack` 既有调用方零破坏复用） */
  open(content: SurfaceView, opts?: ViewStackPushOptions): OverlayHandle {
    return this.push(content, opts);
  }

  /**
   * 事件路由（模态独占）：栈顶先吃；**栈非空恒返 true**——未消费键不穿透
   * 至三序（07 §4.3 overlay 占焦条款）。栈空返 false（无视图归常态路由）。
   *
   * 行为闭环：
   * 1. 空栈或守卫命中时执行 R94 守卫消费；
   * 2. 转发给栈顶 `handleEvent(event)`；
   * 3. 若栈顶未在 `handleEvent` 内手动关闭且 `completion()` 变为 `'accepted'` /
   *    `'cancelled'`，自动出栈并单源触发 `onClosed?.()`；
   * 4. 若栈顶已关闭（手动或自动）或栈顶换人（压入子视图），按物理结算键武装 R94 守卫。
   */
  routeEvent(event: InputEvent): boolean {
    const nowMs = this.now();
    const top = this.entries[this.entries.length - 1];
    if (top === undefined) {
      // 栈空（面板已结算、后继尚未入栈）：守卫仍按同键 / 他键律观测——窗内同物理键
      // press 吞（防按住连发穿透到主屏编辑器误提交）、他键即解；窗 1s 自然过期
      return this.guard.consume(event, nowMs);
    }
    if (this.guard.consume(event, nowMs)) return true;
    const triggerKey = physicalKeyOfEvent(event);
    top.content.handleEvent(event); // 消费与否都在层内终局（不穿透）
    this.settleEntry(top);
    const nextTop = this.entries[this.entries.length - 1];
    if (triggerKey !== null && (top.closed || nextTop !== top)) {
      this.guard.arm(triggerKey, nowMs);
    }
    return true;
  }

  /**
   * 栈顶已结算即同步出栈——「completion() 离开 `'active'` 且未被手动关闭」的补弹单源：
   * `routeEvent()` 第 3 步（按事件前的栈顶条目结算——`handleEvent` 内压入子视图时仍按
   * 身份移除原栈顶、保留子视图）与编排层结算钩（`OverlayContent.onInterruptKey()`——
   * 不经 `routeEvent()`，否则已完成的普通选择器 / 居中确认框滞留栈顶、吃掉后续全部按键）
   * 共用。幂等锚 = `entry.closed`；弹栈走 `closeEntry`（`onChange` / `onClosed` 恰一次）。
   * 不武装 R94 守卫（守卫按物理结算键在 `routeEvent()` 内就地武装——结算钩无事件入参）。
   * @returns {boolean} 是否弹出——未结算 / 已关闭 / 空栈零动作返 false
   */
  settleTop(): boolean {
    const top = this.entries[this.entries.length - 1];
    return top === undefined ? false : this.settleEntry(top);
  }

  /**
   * 强收栈内全部视图（Wave 3b R91 ② 关闭期反馈单源）：自栈顶至栈底逐项关层。
   * 每轮先调栈顶的 `onInterruptKey?.()`（允许面板完成自身收尾回调，如 `onFinish(false)`）；
   * 若该条目未在中断回调内自关层（含不声明 `completion()` 的 `full` 包装器或无
   * `onInterruptKey` 的静态视图），直接经 `closeEntry(top)` 强制出栈，保证结束后
   * `this.size === 0` 且每条 `onClosed` 恰触发一次、永不提前 `break` 或死循环。
   */
  closeAll(): void {
    while (this.entries.length > 0) {
      const top = this.entries[this.entries.length - 1]!;
      top.content.onInterruptKey?.();
      if (!top.closed) {
        this.closeEntry(top);
      }
    }
  }

  /**
   * 条目结算补弹（按身份）：未关闭且 completion 为 accepted / cancelled 时经 `closeEntry` 出栈。
   * @param {ViewEntry} entry 待结算条目
   * @returns {boolean} 是否弹出
   */
  private settleEntry(entry: ViewEntry): boolean {
    if (entry.closed) return false;
    const completion = completionOf(entry.content);
    if (completion !== 'accepted' && completion !== 'cancelled') return false;
    this.closeEntry(entry);
    return true;
  }

  /**
   * 条目关闭单源（手动 `handle.close()` 与 `completion()` 自动弹栈共用）：
   * 幂等锚 = `entry.closed`；先摘栈再通知 `onChange` 与 `onClosed`，保证回调所见
   * 均为已出栈终态且重入安全。
   */
  private closeEntry(entry: ViewEntry): void {
    if (entry.closed) return;
    entry.closed = true;
    const idx = this.entries.indexOf(entry);
    if (idx >= 0) this.entries.splice(idx, 1);
    this.onChange?.();
    entry.content.onClosed?.();
  }
}
