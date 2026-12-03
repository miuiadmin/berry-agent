/**
 * 主屏浮层基建（07 §4.1 引擎节件 6（组件与呈现装配件））：OverlayStack——cell 网格局部区浮层。
 *
 * 「overlay」专指主屏浮层（不进 1049 备屏——副屏另名 AltScreenHost）：
 * - 栈形多枚并存（栈序即叠放序——装配层经 contents 快照按栈底→栈顶序排段；
 *   锚定自由定位路已整域清退〔renderAll + OverlayAnchor 一刀清——第五役
 *   F3〕，浮层位形全归装配层栈序叠放）；
 * - 事件路由模态独占：栈非空时 routeEvent 恒返 true——占焦期间未消费键
 *   不穿透至 UiBackend 三序（07 §4.3 输入路由拦截链条款）；
 * - 进出栈经 onChange 通知装配层请求重绘（overlay 是主屏帧的组成段）。
 */
import type { InputEvent, Renderable } from '../../engine/index.js';

/** 浮层内容协议：可渲染 + 可吃键（占焦模态件的两面） */
export interface OverlayContent extends Renderable {
  /** 键 / 文本 / IME / 粘贴事件分发（返回是否消费——未消费也不穿透） */
  handleEvent(event: InputEvent): boolean;
  /**
   * 收屏通知钩（07 §4.1 2026-09-23 TUI 优化役批定形——opt-in）：外部收屏路
   * （ask 四原语入口收屏扇出 / collapseAltScreen / stop）直 closeAlt 不经
   * 内容件键面，副屏内容件在飞异步编舞（/setup 向导在飞问题 promise 等）
   * 无收屏感知面致悬垂泄漏——AltScreenHost.close 是一切收屏路的必经单源
   * 位，在该位单源调用本钩。缺省无钩零行为变化（实现件 opt-in；stop()
   * 进程退出路技术上同经此钩——闭包滞留实害≈0，主症载体是 collapse
   * 路〔规范 07 §4.1 定形注原文〕）。
   */
  onClosed?(): void;
  /**
   * ctrl+c 结算钩（R26 ③——2026-12-02 TUI 对标 Codex 批，07 §4.1 L252 翻档注；
   * 对标 codex bottom_pane CancellationEvent 视图协议）：视图栈顶模态先消费
   * ctrl+c——返 'handled' = 消费即结算在身的 ask（面板 promise 已以保守值收场
   * ——04 §9「审批在身挂死」禁区不破）；返 'not-handled' 或钩缺席 = 模态不处理
   * ctrl+c，路由层直通后面的中断或退出判据（不清稿不弹）。主屏 overlay 栈成员
   * = ask 三面板（select / confirm / approval）——副屏内容件走 AltScreenHost
   * 自持键面不经本钩。
   */
  onInterruptKey?(): 'handled' | 'not-handled';
}

/** 浮层句柄（两形态共用——主屏浮层与副屏同形接口） */
export interface OverlayHandle {
  /** 关层（幂等；非栈顶亦可关——按句柄定位移除） */
  close(): void;
  /** 已关态 */
  readonly closed: boolean;
}

/** 栈条目（句柄闭包的持有体） */
interface OverlayEntry {
  readonly content: OverlayContent;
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

/** 提取事件的物理键标识（用于激活键守卫同键比对；ctrl+c 排除返 null） */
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
 * ctrl+c 永不受守卫影响（打断永可达）。OverlayStack 与 SetupWizardPanel 共用本件。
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

/** OverlayStack 构造选项（注入钟可控——R94 1s 守卫窗测试直锁） */
export interface OverlayStackOptions {
  readonly now?: () => number;
}

/**
 * 浮层栈：应答段（编辑器下方——TUI 对标 Codex 五件批 D 件自屏顶旧位迁入，
 * 呈现位迁移非交互语义迁移）的内容源与输入路由的「先吃段」。
 *
 * 装配序（每帧）：tui-backend renderFixed 经 contents 快照将各层按栈序
 * 自上而下叠放为编辑器下方应答段（各层量高 + 视口帽收口——与主树分域不覆盖）；
 * 路由序（每键）：routeEvent（栈非空短路三序，含 R94 视图过渡激活键守卫）→
 * UiBackend 命令 / 队列 / 输入框。
 */
export class OverlayStack {
  private entries: OverlayEntry[] = [];
  /** 注入钟（R94 守卫窗判时——装配位可改接 backend.now；缺省系统钟） */
  now: () => number;
  private readonly guard = new ActivationKeyGuard();
  /** 栈变更通知（开 / 关——装配层接重绘请求） */
  onChange?: () => void;

  constructor(options: OverlayStackOptions = {}) {
    this.now = options.now ?? (() => Date.now());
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

  /** 在场浮层数 */
  get size(): number {
    return this.entries.length;
  }

  /** 在场浮层只读快照（栈底→栈顶——装配层量高遍历/测试观测面） */
  get contents(): readonly OverlayContent[] {
    return this.entries.map((entry) => entry.content);
  }

  /** 开层：压栈 + 返回句柄（幂等关闭归句柄） */
  open(content: OverlayContent): OverlayHandle {
    const entry: OverlayEntry = { content, closed: false };
    this.entries.push(entry);
    this.onChange?.();
    return {
      close: () => {
        if (entry.closed) return;
        entry.closed = true;
        const idx = this.entries.indexOf(entry);
        if (idx >= 0) this.entries.splice(idx, 1);
        this.onChange?.();
      },
      get closed() {
        return entry.closed;
      },
    };
  }

  /**
   * 事件路由（模态独占）：栈顶先吃；**栈非空恒返 true**——未消费键不穿透
   * 至三序（07 §4.3 overlay 占焦条款）。栈空返 false（无浮层归常态路由）。
   *
   * R94 视图过渡激活键守卫：栈顶经 Enter / Esc 等结算关层或压入新面板时
   * 记激活键与时刻；1s 窗内同物理键 press / repeat 在层内吞并续窗（返 true
   * 由装配层 touchFixed 保固定区），他键即解、release 清、ctrl+c 不受影响。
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
    const nextTop = this.entries[this.entries.length - 1];
    if (triggerKey !== null && (top.closed || nextTop !== top)) {
      this.guard.arm(triggerKey, nowMs);
    }
    return true;
  }
}
