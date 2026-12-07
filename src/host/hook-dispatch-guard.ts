/**
 * host/hook-dispatch-guard — 钩子派发段守卫（03 §3.4 钩子同步段禁模型调用的
 * 执法载体）。
 *
 * 规则：钩子 handler 执行段内禁调用一切模型面（`ctx.models.complete` 单发与经
 * StreamFn 的一切流式调用同罪）。判据是**调用链**——窗的作用域 = **该次派发的
 * 异步语境**（派发进入的异步上下文及其全部续体），不是进程。三款判读：
 *  - handler 自身调用链内（同步前缀 / `await` 续体 / 微任务 / 收口前起跑的宏任务
 *    尾链 / 嵌套派发收口后的调用方续体）→ 窗内，拒发 `LLM_CALL_IN_HOOK`；
 *  - 派发 Promise 收口后其调用链上的任何续体（含 fire-and-forget 尾链）→ 窗外，
 *    合法（「起异步任务不等结果」——慢活出快段，结果经事件或消息面回投）；
 *  - 不属于任何在飞派发调用链的续体（他会话的请求 / 宿主后台压缩 / 定时器 /
 *    Job——无论此刻进程里有几个派发在飞）→ 窗外，合法。
 *
 * 载体：`AsyncLocalStorage`——`run(fn)` 包 handler 全执行段，以携「在窗」旗的窗
 * 对象起语境；语境经运行时异步资源传播（Promise 续体 / 微任务 / 定时器 / I/O
 * 回调 / 流 / 子进程……），所以 handler 调用链上的续体都读窗内、与派发没有调用链
 * 关系的续体读窗外。窗对象随每次派发新建：嵌套派发由语境嵌套自然覆盖——内层
 * 派发在调用方语境内起新窗，内层收口只闭内层窗（调用方续体仍在外层窗内；内层
 * 调用链上的续体收口后窗外——嵌套时按最近一层未收口派发计）。
 *
 * 缘由（不用进程级深度计数）：深度计数的作用域事实 = 整个进程——进程内任一
 * 派发在飞期间，与它没有调用链关系的续体（多会话同进程并存时他会话的主 loop
 * 请求 / 停靠拍压缩 / 后台沉淀等）一律被误拒，用户不在任何钩子里却见
 * `LLM_CALL_IN_HOOK`；调用链判据才是本条立法的自始判据。
 *
 * 语境的丢失形 = 监听回调的语境随触发方而非挂接方（事件发射器 / EventTarget /
 * AbortSignal 的监听回调被窗外代码触发）——读数落窗外（漏执法方向，只及于
 * 「handler 调用链内调模型」这一面），不以全局计数回补（回补即回到进程作用域）。
 *
 * 装配：guard 单实例住装配根；只读面经装配注入 llm 双入口（complete 单发 +
 * StreamFn）前置查（02 §4.1 llm 无 host 逆边——窗态必经装配注入，llm 侧收结构
 * 窄面 { inHookDispatch() }，llm 域自持本类型副本）。**只包钩子派发不包工具执行
 * 体**（03 §3.4 只禁钩子段——工具执行期模型调用不受限）。
 */
import { AsyncLocalStorage } from 'node:async_hooks';

/** 只读窄面（llm 双入口前置查消费——结构类型，llm 域持同形副本免 DAG 边） */
export interface HookDispatchGuardFace {
  /** true = 当前续体在某个未收口派发的调用链上（嵌套时取最近一层未收口派发计） */
  readonly inHookDispatch: () => boolean;
}

/** guard 本体（宿主装配根持有；run 供钩子派发包裹位包 handler 全执行段） */
export interface HookDispatchGuard extends HookDispatchGuardFace {
  /**
   * 包 handler 全执行段：进入即起语境（在窗），派发 Promise 收口即置旗为窗外。
   * fn 同步抛 / 返非 Promise 同闭；返回值与 rejection 原样透传。
   */
  readonly run: <T>(fn: () => T | Promise<T>) => Promise<T>;
}

/**
 * 派发窗对象（每次 run 新建——语境的本体）：inWindow = 在窗旗，随该次派发
 * Promise 收口翻为 false；仍继承本语境的 fire-and-forget 尾链此后读窗外。
 */
interface DispatchWindowState {
  inWindow: boolean;
}

/**
 * guard 工厂（单实例随装配根创建——多实例各持各的语境存储：llm 只读面读不到
 * 他实例的窗，跨插件嵌套即漏执法）
 */
export function createHookDispatchGuard(): HookDispatchGuard {
  const storage = new AsyncLocalStorage<DispatchWindowState>();
  return {
    async run<T>(fn: () => T | Promise<T>): Promise<T> {
      const state: DispatchWindowState = { inWindow: true };
      try {
        // 语言级 try / finally 收口（禁链式 .finally）：fn 同步抛时同样走到
        // finally 翻旗——抛前已起的宏任务资源不会永久读窗内
        return await storage.run(state, fn);
      } finally {
        // 派发 Promise 收口即置旗：窗只随本次派发闭，调用方帧与无调用链续体不受影响
        state.inWindow = false;
      }
    },
    // 语境缺席（不在任何派发调用链上）= 窗外；在窗旗翻 false 的语境同读窗外
    inHookDispatch: () => storage.getStore()?.inWindow === true,
  };
}
