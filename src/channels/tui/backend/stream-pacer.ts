/**
 * 流式节拍件（07 §4.1 L220 流式节拍律批①——2026-12-13 规范先行；L211 对端注：
 * 节拍律入规范、节拍数值作为设计初值住码面常量，落码后经真实高速思考模型与真终端
 * 实测校准回填并配回归锁）。
 *
 * 纯逻辑件：零 IO、零定时器、时间全经入参 now；不持有任何组件引用（任务行 / 转录
 * 的写入由编排层在拿到产出后自走其写口——本件只裁决「何时该显示哪个值」）。
 *
 * **本批（③S1）只含轨道 A——覆盖采样位**（`OverlaySampler`）：任务行活头（思考
 * 标题）、折叠思考标签、本轮 token 计数与上下文槽呈现读数四类状态摘要的呈现层显示
 * 缓存。状态摘要不进匀速队列（高速思考模型 100–300 tok/s 下逐 delta 重写活头会令
 * 右侧计时与取消提示横跳、扫光相位反复归零；计数读数每 delta 触帧）——改走
 * 「领沿生效 + 最小驻留窗 + 窗内覆盖暂存 + 窗满冲出」的覆盖采样：每个窗至多换一次，
 * 且永不丢最新值。轨道 B（正文与展开思考体的人眼节拍匀速放行）由后续批在本件续写。
 *
 * 覆盖采样语义（三个消费位同一套 API——offer / due / reset 三位同构）：
 * - **领沿**：无窗时到的值立即生效并起窗（窗 = [生效时刻, 生效时刻 + 窗长)）；
 * - **窗内覆盖暂存**：窗内再到的新值只写暂存槽（后到覆盖先到）；offer 永不自行冲出
 *   ——即便窗已满，也等调用方的 tick 位取 due 冲出（冲出恒在 tick 位，帧序可预测）；
 * - **窗满冲出**：窗满后 due(now) 取出暂存槽并自冲出拍重起窗；冲出值与在屏值全等则
 *   静默跳过（零变更零通知——首行占满预算后的等值不推帧）；窗满而无暂存即关窗
 *   （在屏值已驻留满窗，其后到达的新值重新领沿）；
 * - **复位**：换块 / 相位切换 / 终态清暂存槽、复位窗并清在屏值账——下一值重新领沿
 *   （换块清头后同值再现亦须上屏，故在屏值账一并清）；
 * - **直通**：animations = false 或同步单测模式（无调度器）下全链路零延迟——offer
 *   即生效零缓存（等值仍零产出）；due 恒零产出。
 */
export interface StreamPacingParams {
  /** 任务行活头（思考标题）最小驻留窗（ms）——设计初值 300 */
  readonly headMinDwellMs: number;
  /** 折叠思考标签驻留窗（ms）——复用最小驻留窗同值 */
  readonly labelMinDwellMs: number;
  /** 本轮 token 计数与上下文槽呈现读数显示缓存窗（ms）——规范区间 250–500，设计初值 300 */
  readonly countDisplayWindowMs: number;
}

/**
 * 节拍参数表（码面单源、冻结——各窗经本表注入采样位构造参；测试经构造参直注窗长）。
 * 设计初值：活头 300 / 折叠标签同值 300 / 计数 300（与两驻留窗同值同冲出拍；独立缓存项
 * ——不与行 1 速度槽的显示节流窗同钟，免相位键与缺席清账语义连坐）。
 */
export const STREAM_PACING_PARAMS: StreamPacingParams = Object.freeze({
  headMinDwellMs: 300,
  labelMinDwellMs: 300,
  countDisplayWindowMs: 300,
});

/** 采样位产出（value = 本拍须写出的值；null = 本拍零写出——入暂存 / 等值 / 未到期 / 无窗） */
export type OverlayEmit<T> = { readonly value: T } | null;

/** 采样位构造参 */
export interface OverlaySamplerOptions<T> {
  /** 驻留窗长（ms ≥ 0） */
  readonly windowMs: number;
  /** 直通旗（true = 全链路零延迟：offer 即生效零缓存） */
  readonly passthrough: boolean;
  /** 等值判（缺省 Object.is——结构化值〔如计数缓存项〕注入字段全等判） */
  readonly equals?: (a: T, b: T) => boolean;
}

/** 覆盖采样位（轨道 A——最小驻留窗 + 覆盖暂存；三位同构 API：offer / due / reset） */
export class OverlaySampler<T> {
  private readonly windowMs: number;
  private readonly passthrough: boolean;
  private readonly equals: (a: T, b: T) => boolean;
  /** 在屏值（最近一次产出——领沿 / 冲出 / 直出所写）；hasShown = false 时无效 */
  private shown: T | undefined;
  private hasShown = false;
  /** 覆盖暂存槽（窗内后到覆盖先到）；hasPending = false 时无效 */
  private pending: T | undefined;
  private hasPending = false;
  /** 窗起点（null = 无窗——下一值领沿） */
  private windowStart: number | null = null;

  constructor(options: OverlaySamplerOptions<T>) {
    this.windowMs = Math.max(0, options.windowMs);
    this.passthrough = options.passthrough;
    this.equals = options.equals ?? ((a, b) => Object.is(a, b));
  }

  /** 在屏值是否与给定值全等（无在屏值恒不等） */
  private shownEquals(value: T): boolean {
    return this.hasShown && this.equals(this.shown as T, value);
  }

  /** 写在屏值账（领沿 / 冲出 / 直出的统一落账位） */
  private show(value: T): OverlayEmit<T> {
    this.shown = value;
    this.hasShown = true;
    this.hasPending = false;
    return { value };
  }

  /**
   * 采样输入：返回本拍须立即写出的值（领沿 / 直通），null = 已入暂存槽或等值零变更。
   * 无窗：等值零产出且不起窗（其后异值即刻领沿——在屏值本就已是该值）；异值领沿并起窗。
   * 有窗（含已满未冲出的窗）：只写暂存槽，冲出归 due（tick 位）。
   */
  offer(value: T, now: number): OverlayEmit<T> {
    if (this.passthrough) {
      if (this.shownEquals(value)) return null;
      return this.show(value);
    }
    if (this.windowStart !== null) {
      this.pending = value; // 后到覆盖先到——不丢最新值
      this.hasPending = true;
      return null;
    }
    if (this.shownEquals(value)) return null;
    this.windowStart = now;
    return this.show(value);
  }

  /**
   * 窗满冲出（调用方 tick 位每拍调用）：未到期 / 无窗 / 无暂存 / 冲出值与在屏值全等
   * 均返 null。到期有暂存：冲出并自本拍重起窗（至多每窗一换）；到期无暂存：关窗。
   */
  due(now: number): OverlayEmit<T> {
    if (this.passthrough || this.windowStart === null) return null;
    if (now < this.windowStart + this.windowMs) return null; // 未到期
    this.windowStart = null;
    if (!this.hasPending) return null; // 到期无暂存——关窗
    const value = this.pending as T;
    this.hasPending = false;
    if (this.shownEquals(value)) return null; // 等值静默跳过
    this.windowStart = now; // 自冲出拍重起窗
    return this.show(value);
  }

  /** 复位：清暂存槽、复位窗、清在屏值账（下一值重新领沿——同值再现亦领沿） */
  reset(): void {
    this.shown = undefined;
    this.hasShown = false;
    this.pending = undefined;
    this.hasPending = false;
    this.windowStart = null;
  }
}
