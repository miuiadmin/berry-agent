/**
 * 引擎编排件（07 篇引擎节件 5——帧管线 + 生命周期状态机 + 交出面）。
 *
 * - **帧管线**：requestRender 单入口——请求合并（帧定时器在飞则不另排，多次
 *   请求一帧收）+ FPS 帧率帽（帧间隔下限：距上帧不足一间隔则排到帽点）+
 *   按需渲染（无请求零写出）。帧体：back 清屏 → 根渲染 → renderFrameDiff
 *   增量（光标去重内建 diff 件——内容与光标**双零才整帧零写出**）→ DECSET
 *   2026 同步输出包裹 → io.write。双缓冲换位（back 升格屏上真相——复用
 *   内存零分配，resize 是唯一重分配点）。
 * - **生命周期四态闸门**（idle / running / suspended / disposed）：挂起终退后
 *   残听、迟到 resize、迟到渲染请求一律静默吞——竞态不靠时序约定靠闸门。
 * - **双形态模式串**（单源常量、严格对称反序）：inline 主屏形态缺省——驻
 *   primary screen 不进 1049 备屏（正文 append-only 交终端原生 scrollback），
 *   **零鼠标位**（鼠标签听即劫持滚轮与原生选区——07 屏模型主屏注）；alt-screen
 *   副屏形态——1049 备屏进出（/history /memory 回看器）+ 鼠标准入（DECSET
 *   1002 按钮事件跟踪 + 1006 SGR 编码——2026-09-11 鼠标解码批；出屏对称反
 *   序先关 1006 再关 1002）。鼠标准入段不写死在常量整串里——按「鼠标在场」
 *   标志（`mouseEnabled` 构造选项缺省 true + `setMouseEnabled` 运行期开关）在
 *   七处写点位对称合成（B2 / R02 期 1 鼠标抑制：owned 主屏态关、full 视图开）。
 * - **挂起 / 复起交出面**：挂起三件套（出屏模式串 → 卸输入监听 → 丢在途
 *   转义 → 停流 → raw 复原先验态）；复起六步（进屏模式串 → raw 重设 →
 *   监听重装 → **显式放流**（已被显式 pause 的流再挂监听不会自动回 flowing，
 *   缺放流则永久失聪）→ 几何核对（挂起期 resize 被闸门整批丢弃，复起重查
 *   真值不信缓存）→ 全量重绘）。drainInput 终退排空（临时吞处理器 + 放流 +
 *   闲窗轮询——总帽 1000ms / 闲窗 50ms；dispose 不自动排空、终退编舞由装配
 *   侧显式调用）。discardPendingInput(scope) 窄面弃置（B2——按范围只弃
 *   lone-ESC 挂起 / 兼弃 IME 预编辑，粘贴体不动；suspend 的全量弃置不经本面）。
 * - **终端态复原钩子**：仅真 ProcessTerminalIO 武装（注入 io 零污染）——持屏
 *   窗内 fatal exit 不经 dispose 时 process 'exit' 兜底写 LEAVE_MODES + raw
 *   交还；N4 `exitDiagnostic` 注入位在复原之后写一行折叠诊断（R75）。
 * - **输入接线**：decoder.feed → 事件排空上抛；lone-ESC 判定窗定时器由引擎
 *   装 / 卸；kitty 探测应答上抛 keyboardProtocol 事件；OSC 应答（10/11 主题
 *   探测）经 `onOsc` 透传（B2——owned 模式与主屏同源不丢应答）。
 */
import { writeSync } from 'node:fs';
import { CellGrid } from './cell.js';
import { renderFrameDiff } from './diff.js';
import { foldExitDiagnostic } from './exit-diagnostic.js';
import { InputDecoder } from './input.js';
import { ProcessTerminalIO } from './process-io.js';
import type { FocusCallback, InputEvent, KeyboardProtocol, Region, Renderable, TerminalIO } from './types.js';

/** 缺省帧率帽（帧间隔下限 = 1000/60——批 10f-3 性能回归锁建锁校准：v1 定值 60 维持〔perf-lock.test.ts 四指标锁内过〕，实机校准后收紧留批 12 host 装配） */
const DEFAULT_FPS_CAP = 60;
/** 缺省 lone-ESC 判定窗（ms——承 berry 实证值升为行为预算） */
const DEFAULT_ESCAPE_WINDOW_MS = 30;
/** drainInput 缺省窗（总帽 / 闲窗——承 berry 实证值升为行为预算） */
const DRAIN_MAX_MS = 1000;
const DRAIN_IDLE_MS = 50;

/** 屏幕形态两分：inline 主屏（不进 1049）/ alt-screen 副屏（1049 备屏进出） */
export type ScreenForm = 'inline' | 'alt-screen';

/** 挂起输入窄面弃置范围（B2）：'escape' 仅弃 lone-ESC 挂起；'escape+preedit' 兼弃 IME 预编辑 */
export type PendingInputScope = 'escape' | 'escape+preedit';

/** 进屏模式串公共尾（两形态共用）：光标藏 + 粘贴开 + 焦点开 + kitty 推送 + 探测 */
const ENTER_COMMON =
  '\x1b[?25l' + // 光标藏（帧尾按声明落位再显）
  '\x1b[?2004h' + // bracketed paste 开（粘贴严格处理）
  '\x1b[?1004h' + // 焦点应答开（挖掘 36 轮 notify-osc9——CSI I/O 上抛 onFocus）
  '\x1b[>5u' + // kitty 键盘协议推栈：disambiguate(1)+REPORT_ALTERNATE_KEYS(4) 位并（52 轮件 C——非美布局快捷键 base 归一）
  '\x1b[?u' + // kitty 探测：查询当前增强位
  '\x1b[c'; // DA1 探测哨兵（应答先到无 kitty 应答 = legacy）

/** 出屏模式串公共头（两形态共用）：与进屏公共尾严格对称反序 */
const LEAVE_COMMON =
  '\x1b[<u' + // kitty 弹栈（恢复宿主栈态——kitty 规范）
  '\x1b[?1004l' + // 焦点应答关（1004 位对称收口——见 ENTER_COMMON 注）
  '\x1b[?2004l' + // 粘贴关
  '\x1b[?25h'; // 光标显

/**
 * 副屏鼠标准入串（2026-09-11 鼠标解码批——07 件 5 鼠标位条款）：1002 按钮事
 * 件跟踪（拖选需按住 motion）+ 1006 SGR 编码（`CSI <` 报文形），追加于 1049
 * 与公共尾之后（inline 主屏形态零鼠标位——标签听即劫持滚轮与原生选区）。
 */
const ENTER_MOUSE = '\x1b[?1002h\x1b[?1006h';
/** 副屏鼠标关停串（与准入严格对称反序——先关 1006 再关 1002；两关都写幂等无害） */
const LEAVE_MOUSE = '\x1b[?1006l\x1b[?1002l';

/** 形态 → 进屏基底串（不含鼠标准入段——alt-screen 鼠标准入按 mouseActive 动态合成，B2） */
const ENTER_MODES_BASE: Record<ScreenForm, string> = {
  inline: ENTER_COMMON,
  'alt-screen': '\x1b[?1049h' + ENTER_COMMON,
};
/** 形态 → 出屏基底串（不含鼠标关停段——alt-screen 鼠标关停按 mouseActive 对称前置，B2） */
const LEAVE_MODES_BASE: Record<ScreenForm, string> = {
  inline: LEAVE_COMMON,
  'alt-screen': LEAVE_COMMON + '\x1b[?1049l',
};

/** 引擎事件面（零 durable 事件的运行时侧通道） */
export interface EngineEventMap {
  /** 结构化输入事件（key/text/ime/paste/mouse 五分——decoder 产出） */
  input: InputEvent;
  /** 几何变更（缓冲已弃旧换新、清屏挂起入下一帧同步块〔pendingClear〕——消费方按新几何重排） */
  resize: { columns: number; rows: number };
  /** kitty 探测落定（应答前缺省 legacy） */
  keyboardProtocol: KeyboardProtocol;
}

/** 极简类型化 emitter（订阅返回卸载函数——装拆对称） */
class Emitter<M> {
  private readonly map = new Map<keyof M, Set<(payload: never) => void>>();

  on<K extends keyof M>(event: K, cb: (payload: M[K]) => void): () => void {
    let set = this.map.get(event);
    if (!set) {
      set = new Set();
      this.map.set(event, set);
    }
    set.add(cb as (payload: never) => void);
    return () => set.delete(cb as (payload: never) => void);
  }

  emit<K extends keyof M>(event: K, payload: M[K]): void {
    const set = this.map.get(event);
    if (!set) return;
    for (const cb of set) (cb as (payload: M[K]) => void)(payload);
  }
}

/** 引擎构造选项 */
export interface EngineOptions {
  /** 终端 IO（缺省 ProcessTerminalIO——组合根注入替代品的注入口） */
  io?: TerminalIO;
  /** 屏幕形态（缺省 inline 主屏——alt-screen 为副屏回看器形态） */
  screen?: ScreenForm;
  /** 帧率帽 fps（帧间隔下限 = 1000/fps——缺省 60：性能回归锁校准定值，见 DEFAULT_FPS_CAP 注） */
  fpsCap?: number;
  /** lone-ESC 判定窗（ms；缺省 30） */
  escapeWindowMs?: number;
  /** 时钟注入（缺省 Date.now——测试假钟注入口） */
  now?: () => number;
  /** 调度注入（缺省 setTimeout——测试假钟注入口） */
  schedule?: (fn: () => void, ms: number) => unknown;
  /** 取消调度注入（缺省 clearTimeout） */
  cancelSchedule?: (handle: unknown) => void;
  /**
   * X10 鼠标形首达降级回调（透传 decoder——per-entry 闩只发一次；开了 1006
   * 的会话里 X10 形到达 ⟺ 终端无 SGR 能力，装配层据此 DECRST 关鼠标签听回
   * 终端原生选区——降级编舞归 AltScreenHost 组合柄）
   */
  onMouseLegacy?: () => void;
  /**
   * 焦点回调透传解码器（挖掘 36 轮 notify-osc9）：CSI I/O 应答上抛——进屏
   * 模式串已开 DECSET 1004，副屏期焦点续报无盲窗。装配层据此维护焦点位
   * （桌面通知门控——聚焦则弃发）。
   */
  onFocus?: FocusCallback;
  /**
   * OSC 应答回调透传解码器（B2）：使 owned 模式下 OSC 10/11 主题探测与主屏
   * 同源消费，不丢失终端颜色应答。
   */
  readonly onOsc?: (osc: string) => void;
  /**
   * 鼠标准入初始标志（B2，仅 alt-screen 形态有效；缺省 true 保持 AltScreenHost
   * 副屏现状零变更）。owned 期 1 主屏态传 false 抑制鼠标劫持，进入 full 视图时
   * 经 setMouseEnabled(true/false) 动态开关。
   */
  readonly mouseEnabled?: boolean;
  /**
   * 硬退复原后诊断注入位（N4，R75——供 OwnedDriver 在崩溃硬退时输出一行折叠诊断）：
   * 在 armExitRestore() 写出 LEAVE_MODES + raw 交还之后调用；返回非空串则写出
   * 一行，返回 null（或空串）零写出。
   */
  readonly exitDiagnostic?: () => string | null;
  /**
   * 硬退诊断写出注入位（N4 测试替身——缺省 `fs.writeSync(2, line + '\n')` 同步落 stderr）。
   */
  readonly writeDiagnostic?: (line: string) => void;
}

/** TUI 引擎（构造后 start 进屏；dispose 终退） */
export class Engine {
  private readonly io: TerminalIO;
  private readonly screen: ScreenForm;
  /** 帧率帽（帧间隔下限 = 1000/fpsCap ms） */
  private readonly minFrameMs: number;
  /** 时钟 / 调度注入（测试假钟注入口） */
  private readonly now: () => number;
  private readonly scheduleFn: (fn: () => void, ms: number) => unknown;
  private readonly cancelFn: (handle: unknown) => void;

  /** 渲染树根（shell 经 setRoot 装载） */
  private root: Renderable | null = null;
  /** 双缓冲：front = 屏上真相（差分基线）/ back = 本帧渲染目标 */
  private front: CellGrid;
  private back: CellGrid;

  /** 全量帧旗标（首帧 / 复起重进 / resize——front 基线失真时置位） */
  private forceFull = true;
  /** resize 挂起清屏旗标（随下一帧并入同一 DEC 2026 同步块写出——消灭裸 2J 黑屏间隙） */
  private pendingClear = false;
  /** 帧定时器句柄（null = 无在飞帧——请求合并的合并位） */
  private frameHandle: unknown = null;
  /** 上帧时刻（FPS 帽锚——调度时刻滚；-Infinity = 首帧立即出） */
  private lastFrameAt = Number.NEGATIVE_INFINITY;
  /**
   * 上帧写出的差分内容字节数（B6——`ScreenDriver.lastFrameBytes` 的 owned 对偶：
   * inline = `MainScreen.lastSlotFrameBytes`，owned = 上帧 diff 字节；零写出帧记 0）。
   * 编排层流式帧字节帽（`streamFrameByteCap`）的判据位——owned 下超帽同样降档纯文本。
   */
  private lastFrameBytesWritten = 0;

  /** 生命周期态：idle 未启 / running 持屏 / suspended 挂起 / disposed 终退 */
  private state: 'idle' | 'running' | 'suspended' | 'disposed' = 'idle';
  /** start 时的 raw 先验态（suspend/dispose 复原依据） */
  private priorRaw = false;
  /** 鼠标在场标志（仅 alt-screen 有效——inline 恒 false；七处写出位对称合成单源） */
  private mouseActive: boolean;
  /** N4 硬退诊断回调与写出器（armExitRestore 终端复原后调用） */
  private readonly exitDiagnostic: (() => string | null) | undefined;
  private readonly writeDiagnostic: (line: string) => void;

  /** 输入解码器（kitty/legacy 双轨 + IME 组字态） */
  private readonly decoder: InputDecoder;
  /** lone-ESC 判定窗（构造时留档——定时器装排用） */
  private readonly decoderEscapeWindowMs: number;
  /** lone-ESC 判定窗定时器句柄 */
  private escapeHandle: unknown = null;
  /** 输入监听退订函数（null = 未装） */
  private unsubInput: (() => void) | null = null;
  /** resize 监听退订函数（挂起期保留监听、dispose 才卸） */
  private unsubResize: (() => void) | null = null;
  /** 引擎事件面 */
  private readonly events = new Emitter<EngineEventMap>();
  /** kitty 探测落定值（应答到达前缺省 legacy） */
  private protocol: KeyboardProtocol = 'legacy';
  /**
   * 硬退复原钩子解除器（null = 未武装）：持屏窗内 fatal exit(1)/二次
   * SIGINT exit(130) 不经 dispose——用户被留在死模式态（备屏 / 光标藏 /
   * 粘贴开 / kitty 推栈）。生命周期 = 持屏窗〔start/resume → suspend/dispose〕。
   */
  private disarmExitRestore: (() => void) | null = null;

  constructor(opts: EngineOptions = {}) {
    this.io = opts.io ?? new ProcessTerminalIO();
    this.screen = opts.screen ?? 'inline';
    // 缺省 true 维持既有 alt-screen 副屏行为；inline 主屏零鼠标位恒 false
    this.mouseActive = this.screen === 'alt-screen' ? (opts.mouseEnabled ?? true) : false;
    this.exitDiagnostic = opts.exitDiagnostic;
    this.writeDiagnostic = opts.writeDiagnostic ?? ((line) => writeSync(2, `${line}\n`));
    this.minFrameMs = 1000 / (opts.fpsCap ?? DEFAULT_FPS_CAP);
    this.now = opts.now ?? Date.now;
    this.scheduleFn = opts.schedule ?? ((fn, ms) => setTimeout(fn, ms));
    this.cancelFn = opts.cancelSchedule ?? ((h) => clearTimeout(h as NodeJS.Timeout));
    const { columns, rows } = this.io.size();
    this.front = new CellGrid(columns, rows);
    this.back = new CellGrid(columns, rows);
    this.decoder = new InputDecoder({
      now: this.now,
      escapeWindowMs: opts.escapeWindowMs ?? DEFAULT_ESCAPE_WINDOW_MS,
      onProtocol: (p) => {
        this.protocol = p;
        this.events.emit('keyboardProtocol', p);
      },
      onMouseLegacy: opts.onMouseLegacy,
      onOsc: opts.onOsc,
      onFocus: opts.onFocus,
    });
    this.decoderEscapeWindowMs = opts.escapeWindowMs ?? DEFAULT_ESCAPE_WINDOW_MS;
  }

  /** 当前网格宽（列——io 直查真值不缓存） */
  get columns(): number {
    return this.io.size().columns;
  }

  /** 当前网格高（行） */
  get rows(): number {
    return this.io.size().rows;
  }

  /** 挂起中旗标（换防面查询） */
  get suspended(): boolean {
    return this.state === 'suspended';
  }

  /** 生命周期态（idle/running/suspended/disposed） */
  get lifecycle(): 'idle' | 'running' | 'suspended' | 'disposed' {
    return this.state;
  }

  /** kitty 探测落定值（应答前缺省 legacy） */
  get keyboardProtocol(): KeyboardProtocol {
    return this.protocol;
  }

  /** 当前鼠标在场标志（仅 alt-screen 可为 true；供 OwnedDriver 查状态与 X10 降级闩联动） */
  get isMouseEnabled(): boolean {
    return this.screen === 'alt-screen' && this.mouseActive;
  }

  /** 上帧写出的差分内容字节数（B6 加法——零写出帧为 0；不含 DECSET 2026 包裹） */
  get lastFrameBytes(): number {
    return this.lastFrameBytesWritten;
  }

  /**
   * 运行期动态开关鼠标准入（B2——七处写出位中的两处运行期写点）：
   * - 仅 `screen === 'alt-screen'` 且未 `disposed` 时有效（inline 零鼠标位静默短路）；
   * - 标志未翻转时零写出（幂等）；
   * - `running` 态即时写出 `ENTER_MOUSE`（`?1002h?1006h`）或 `LEAVE_MOUSE`（`?1006l?1002l`）；
   * - `idle` / `suspended` 态仅更新标志位，待 `start()` / `resume()` 按新标志对称合成。
   */
  setMouseEnabled(enabled: boolean): void {
    if (this.screen !== 'alt-screen' || this.state === 'disposed') return;
    if (this.mouseActive === enabled) return;
    this.mouseActive = enabled;
    if (this.state === 'running') {
      this.io.write(enabled ? ENTER_MOUSE : LEAVE_MOUSE);
    }
  }

  /**
   * 窄面弃置挂起输入（B2——owned 模式下供驱动与主屏分诊同源调用）：
   * 先收 lone-ESC 判定窗定时器，再按范围清 decoder 窄面挂起态：
   * - `'escape'`：仅弃 lone-ESC 挂起（粘贴体 / 预编辑 / 文本游程不动）；
   * - `'escape+preedit'`：兼弃 IME 挂起预编辑（粘贴体 / 文本游程不动）。
   * 不影响 `suspend()` 内既有的全量 `decoder.discardPending()`。
   */
  discardPendingInput(scope: PendingInputScope): void {
    this.cancelEscapeTimer();
    this.decoder.discardPendingEscape();
    if (scope === 'escape+preedit') {
      this.decoder.discardPendingPreedit();
    }
  }

  /** 事件订阅（返回卸载函数） */
  on<K extends keyof EngineEventMap>(event: K, cb: (payload: EngineEventMap[K]) => void): () => void {
    return this.events.on(event, cb);
  }

  /**
   * 进屏启动：模式串写出 + raw 设定 + 输入 / resize 监听装上 + 全量首帧。
   * 幂等保护：仅 idle 可启（挂起复位走 resume）。
   *
   * 进屏序律（2026-09-20 TUI DA1 回显泄漏批——07 篇交出面换防例外注）：
   * raw 设定**先于**进屏模式串写出。模式串含 DA1 / kitty 探测，终端应答在
   * raw-off 窗内到达会被内核 ECHOCTL 回显上屏（tmux 实红：应答 `^[[?1;2;4c`
   * 回显恰落备屏光标记忆位、首帧空行零写出不清洗）；raw 先设则应答无论多快
   * 都不再受 ECHO——竞速结构性封堵，非时序赌博。
   */
  start(root: Renderable): void {
    if (this.state !== 'idle') return;
    this.priorRaw = this.io.isRaw();
    this.root = root;
    this.io.setRawMode(true);
    this.io.write(this.buildEnterModes());
    this.armExitRestore();
    this.unsubInput = this.io.onInput(this.handleInput);
    this.unsubResize = this.io.onResize(this.handleResize);
    // 显式放流：已被显式 pause 的流（如副屏 Engine 复用主屏挂起后共享的 io）
    // 再挂监听不会自动回 flowing——须放流才有数据事件；首启场景对已
    // flowing 流为 no-op（Node 流语义），与 resume 六步的放流位对齐
    this.io.resume();
    this.state = 'running';
    this.forceFull = true;
    this.requestRender();
  }

  /** 换渲染树根（同帧请求合并——下帧生效） */
  setRoot(root: Renderable): void {
    this.root = root;
    this.requestRender();
  }

  /**
   * 渲染请求（单入口语义）：挂起 / 终退态静默短路（闸门）；帧定时器在飞则
   * 不另排（请求合并——多次请求一帧收）。
   */
  requestRender(): void {
    if (this.state === 'suspended' || this.state === 'disposed') return; // 闸门短路
    if (this.frameHandle === null) {
      // FPS 帽：距上帧不足一个帧间隔 → 排到帽点；否则下一拍即出
      const due = Math.max(0, this.lastFrameAt + this.minFrameMs - this.now());
      this.frameHandle = this.scheduleFn(() => {
        this.frameHandle = null;
        this.renderNow();
      }, due);
    }
  }

  /** 立即帧（测试与强制刷新面——绕过调度直出） */
  renderNow(): void {
    if (this.state !== 'running' || !this.root) return;
    this.lastFrameAt = this.now();
    // back 清屏 → 根渲染（全屏区域）→ 差分。forceFull 时清差分基线——front
    // 全空基线使 renderFrameDiff 自然全量（光标声明随 clear 归零、去重基线同步重置）
    this.back.clear();
    if (this.forceFull) {
      this.front.clear();
      this.forceFull = false;
    }
    const region: Region = { row: 0, col: 0, width: this.back.columns, height: this.back.rows };
    this.root.render(this.back, region);
    const content = renderFrameDiff(this.front, this.back);
    this.lastFrameBytesWritten = content.length; // B6 观测位：零写出帧记 0
    if (content.length === 0 && !this.pendingClear) return; // 内容、光标与挂起清屏三零才整帧零写出
    const clear = this.pendingClear ? '\x1b[2J' : '';
    this.pendingClear = false;
    // DECSET 2026 同步输出包裹：resize 清屏 + 内容 + 光标同帧原子呈现（全空帧挂起清屏亦不吞）
    this.io.write(`\x1b[?2026h${clear}${content}\x1b[?2026l`);
    // 双缓冲换位：back 升格屏上真相（新 back 为旧 front——复用内存零分配）
    const t = this.front;
    this.front = this.back;
    this.back = t;
  }

  /**
   * 挂起（换防交出方——三件套）：出屏模式串 → 卸输入监听 → 丢在途转义 →
   * 停流 → raw 复原先验态。挂起后 requestRender 静默短路（闸门）；resize
   * 监听保留（无副作用——复起几何核对兜住挂起期变更）。帧 / lone-ESC 窗
   * 两定时器全收（decoder 在途已弃——与 dispose 收口对称，防残飞占位）。
   */
  suspend(): void {
    if (this.state !== 'running') return;
    this.io.write(this.buildLeaveModes());
    this.unsubInput?.();
    this.unsubInput = null;
    this.decoder.discardPending(); // 在途转义 / 粘贴 / 预编辑一窗全丢（粘贴态转吸收）
    this.io.pause();
    this.io.setRawMode(this.priorRaw);
    this.cancelFrame();
    this.cancelEscapeTimer(); // lone-ESC 窗收口（decoder 已弃在途态——与 dispose 对称）
    this.state = 'suspended';
    this.disarmExitRestore?.(); // 出屏解除硬退复原钩子（持屏窗闭合）
  }

  /**
   * 复位（换防接收方——六步）：进屏模式串清屏进 → raw 重设 → 监听重装 →
   * **显式放流**（已被显式 pause 的流再挂监听不会自动回 flowing——缺放流则
   * 复位后引擎永久失聪）→ 几何核对（挂起期 resize 事件被闸门整批丢弃——
   * 复起重查当前真值，失配即 handleResize 同款弃旧换新）→ 全量首帧重绘
   * （front 基线在挂起期已失真——对方栈写过屏）。
   */
  resume(): void {
    if (this.state !== 'suspended') return;
    this.io.setRawMode(true); // 进屏序律（start 注同源）：raw 先于模式串写出——探测应答不落 ECHO 窗
    this.io.write(this.buildEnterModes());
    this.armExitRestore(); // 复进屏重武装（arm 幂等——先解除旧钩子再挂）
    this.unsubInput = this.io.onInput(this.handleInput);
    this.io.resume();
    this.state = 'running';
    // 几何核对：失配即走 handleResize 同款重分配（此时 state 已 running——
    // 新 CellBuffer×2 + resize 事件 + forceFull + 挂起清屏（pendingClear——2J 随下一帧
    // 在 DEC 2026 同步块内写出），尾部自带
    // requestRender 直接收口）。修前不核对：按旧尺寸全量重绘——终端已缩则
    // 差分写出含越界定位 / 旧宽折行，已扩则桌面不扩张
    const { columns, rows } = this.io.size();
    if (columns !== this.front.columns || rows !== this.front.rows) {
      this.handleResize();
      return;
    }
    this.forceFull = true;
    this.requestRender();
  }

  /**
   * 排空 stdin 缓冲（终退回 shell 前——交出面公开方法位）：临时吞处理器 +
   * 放流 → 闲窗（idleMs 无新数据）或总帽（maxMs）到点收手。返回后输入处理
   * 器保持卸载、stdin 暂停——干净交回 shell。dispose 不自动排空——终退编舞
   * （排空 → 出屏 → dispose 序）由装配侧显式调用。
   */
  async drainInput(maxMs: number = DRAIN_MAX_MS, idleMs: number = DRAIN_IDLE_MS): Promise<void> {
    const wasRunning = this.state === 'running';
    if (wasRunning) {
      this.unsubInput?.(); // 运行态调用：先卸引擎处理器
      this.unsubInput = null;
    }
    let lastData = this.now();
    const swallow = (): void => {
      lastData = this.now();
    };
    const unsubSwallow = this.io.onInput(swallow);
    this.io.resume(); // 放流：缓冲数据事件化（被吞处理器吃掉）
    const deadline = this.now() + maxMs;
    while (this.now() < deadline && this.now() - lastData < idleMs) {
      await new Promise<void>((res) => this.scheduleFn(res, idleMs));
    }
    unsubSwallow();
    this.io.pause();
    if (wasRunning) {
      // 运行态调用（罕见）：恢复引擎处理器与流态
      this.unsubInput = this.io.onInput(this.handleInput);
      this.io.resume();
    }
  }

  /** 终退：出屏 + 一切复原（dispose 后引擎不可复用） */
  dispose(): void {
    if (this.state === 'disposed') return;
    if (this.state === 'running') {
      this.io.write(this.buildLeaveModes());
      this.unsubInput?.();
      this.unsubInput = null;
      this.io.pause();
      this.io.setRawMode(this.priorRaw);
    }
    this.unsubResize?.();
    this.unsubResize = null;
    this.cancelFrame();
    this.cancelEscapeTimer();
    this.disarmExitRestore?.(); // 出屏解除硬退复原钩子（挂起态已解除亦幂等）
    this.state = 'disposed';
  }

  /**
   * 武装硬退复原钩子（仅真 ProcessTerminalIO——注入 io 零污染）：进屏模式串
   * 是写字节开启的设备态（备屏 / 光标 / 粘贴 / kitty 推栈 / 鼠标），fatal exit 不经
   * dispose——钩子在 process 'exit' 兜底按当前 mouseActive 写对称反序的出屏串 +
   * raw 交还；随后若注入了 N4 `exitDiagnostic` 且返回非空串，同步写出一行折叠诊断。
   */
  private armExitRestore(): void {
    if (!(this.io instanceof ProcessTerminalIO)) return; // 注入 io（测试）零污染
    this.disarmExitRestore?.();
    const restore = (): void => {
      // 复原逐项尽力而为：出屏串写失败（如 stdout EPIPE）不得跳过 raw 交还——
      // 终端残留在 raw 态是崩溃退出最伤用户的遗留面
      try {
        this.io.write(this.buildLeaveModes()); // 出屏对称反序单源（退出时刻实时按 mouseActive 合成）
      } catch {
        // 复位尽力而为——退出路径不允许二次异常
      }
      try {
        this.io.setRawMode(false); // raw 交还（进程出场钩亦会做——幂等兜底）
      } catch {
        // 同上
      }
      // N4 硬退诊断（R75）：终端复原完成后独立 try/catch 写出——折叠多行、剥控制字符、
      // 纯空白零写（与主屏 InlineDriver 同经 foldExitDiagnostic 单源），异常不外泄
      try {
        const line = foldExitDiagnostic(this.exitDiagnostic?.());
        if (line !== undefined) this.writeDiagnostic(line);
      } catch {
        // 诊断尽力而为——退出路径不允许二次异常
      }
    };
    process.on('exit', restore);
    this.disarmExitRestore = () => {
      process.removeListener('exit', restore);
      this.disarmExitRestore = null;
    };
  }

  /** 按当前屏幕形态与 mouseActive 标志动态合成进屏模式串 */
  private buildEnterModes(): string {
    if (this.screen === 'alt-screen' && this.mouseActive) {
      return ENTER_MODES_BASE['alt-screen'] + ENTER_MOUSE;
    }
    return ENTER_MODES_BASE[this.screen];
  }

  /** 按当前屏幕形态与 mouseActive 标志动态合成出屏模式串（严格对称反序） */
  private buildLeaveModes(): string {
    if (this.screen === 'alt-screen' && this.mouseActive) {
      return LEAVE_MOUSE + LEAVE_MODES_BASE['alt-screen'];
    }
    return LEAVE_MODES_BASE[this.screen];
  }

  /** 输入处理器（decoder 喂入 + 事件排空上抛 + lone-ESC 判定窗定时器装 / 卸） */
  private readonly handleInput = (chunk: string): void => {
    if (this.state !== 'running') return; // 挂起 / 终退后残听防御（闸门）
    this.decoder.feed(chunk);
    this.armEscapeWindow();
    this.flushDecoderEvents();
  };

  /**
   * lone-ESC 判定窗定时器装排（锚点剩余延时 + 到点自愈重排——2026-09-21
   * 修复批）：
   * - 装排延时按 decoder 挂起锚点（escapePendingAt）算剩余量，非恒整窗。
   * - 定时器到点 settle 后仍挂起 = 挂起锚点在本定时器装排后被换新（「旧挂
   *   起被续段消解 + chunk 尾起新挂起」形：新挂起时刻晚于旧定时器装排时刻，
   *   装排被「在飞门」拒、旧定时器到点 elapsed 恒 < 窗空转）→ 按当前锚点
   *   差值重排到新窗点。修前该形无人重装——新挂起永失 Esc 裁决、后续可打
   *   印键误判 alt+*。
   * - ESC-ESC 跨 chunk 形锚点不动（迟答防御律改笔 a——余量窗截短无害）：
   *   锚点未换新时 settle 到点即满窗，不进重排分支，行为与旧门形全同。
   */
  private armEscapeWindow(): void {
    if (!this.decoder.hasPendingEscape || this.escapeHandle !== null) return;
    const anchor = this.decoder.escapePendingAt ?? this.now();
    this.escapeHandle = this.scheduleFn(
      () => {
        this.escapeHandle = null;
        this.decoder.settle();
        this.flushDecoderEvents();
        if (this.decoder.hasPendingEscape) this.armEscapeWindow(); // 窗未满——自愈重排
      },
      Math.max(0, anchor + this.decoderEscapeWindowMs - this.now()),
    );
  }

  /** 排空 decoder 事件队列并上抛 emitter */
  private flushDecoderEvents(): void {
    for (const ev of this.decoder.take()) {
      this.events.emit('input', ev);
    }
  }

  /** resize 处理器：缓冲弃旧换新 + 挂起清屏入同步块 + 全量重绘 + 事件上抛 */
  private readonly handleResize = (): void => {
    if (this.state !== 'running') return; // 迟到 resize 静默吞（闸门）
    const { columns, rows } = this.io.size();
    if (columns === this.front.columns && rows === this.front.rows) return;
    this.front = new CellGrid(columns, rows); // 弃旧换新（不做原地搬运——宽字符 reflow 必失真）
    this.back = new CellGrid(columns, rows);
    this.forceFull = true;
    // 清屏入帧：resize 后终端可能 reflow 残留——标记 pendingClear 并入下一帧 DEC 2026 同步块写出
    this.pendingClear = true;
    this.events.emit('resize', { columns, rows });
    this.requestRender();
  };

  /** 取消在飞帧定时器 */
  private cancelFrame(): void {
    if (this.frameHandle !== null) {
      this.cancelFn(this.frameHandle);
      this.frameHandle = null;
    }
  }

  /** 取消 lone-ESC 判定窗定时器 */
  private cancelEscapeTimer(): void {
    if (this.escapeHandle !== null) {
      this.cancelFn(this.escapeHandle);
      this.escapeHandle = null;
    }
  }
}
