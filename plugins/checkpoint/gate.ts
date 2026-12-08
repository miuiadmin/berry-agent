/**
 * checkpoint 守门监听器（05 §5.3 批 15d——pre-mutation 捕获触发位）。
 *
 * 触发判据（插件钩子正门 03 §2.4——tools_pre_execute waterfall 监听者，
 * 不私开管道接缝）：
 *   1. effect === 'write' 且工具未显式声明 workspaceMutation === false
 *      （03 §2.3 2026-12-08 批注——严格等 `=== false` 放行工作区外写效果工具，
 *      非布尔值按未声明触发；read / exec 档不触发）；
 *   2. 载荷带 sessionId 且会话语境可解（无会话 = 非本件域，静默放行）；
 *   3. 会话无 workspaceRoot 锚 = 放行 + warn（配置缺口非仓故障两分——
 *      特性不适用位不放行会拦掉全部无锚会话的写工具）；
 *   4. **per-run 一 manifest**：会话末闭合边界（lastClosedBoundary）较上次
 *      捕获推进才拍——同 run 段边界不动不重拍；turn 闭合后新 run 首变异
 *      触发新拍。判据边界取活体日志（SessionContextFace 活体双单源——内存
 *      边界可领先 durable 日志）+ 拍摄前屏障对齐 durable（05 §5.3 D② 治本批
 *      定形注：drain seam 排干在队事件后拍摄，boundarySeq 拍下即有 durable
 *      承载；屏障缺席时本自述不成立——诚实降级形态）。
 *
 * 失败语义（fail-closed）：捕获抛错 = 置 outcome block（reason 首缀
 * CHECKPOINT_CAPTURE_FAILED）不调 next 短路——拍不了就放行变异 = 伪承诺。
 * 监听器自身不抛（抛 = TOOL_GATE_FAILED 会混淆码面——本件有专属码）；
 * 拍摄前屏障（drain）与 capture 同 try——排干失败同折 CHECKPOINT_CAPTURE_
 * FAILED（码复用不立新码——排干失败与拍摄失败同构语义「拍不了 durable
 * 一致的快照」）。
 *
 * 装配位（批 19c-4 装载态注记）：safety 守门行自装载态集成（19a）起
 * per-session 于 open-tools 装配位注册（会话 open 晚于 boot），本行经插件
 * 钩子正门装载期注册必居其前——waterfall 注册序即执行序。序差无害：safety
 * 拦截后的已拍快照 = 状态未变仍有效（下方容忍条款对本形同样适用）；被拦
 * run 的白拍由 per-workspace 保留帽收敛。接线真身 host/core-plugins.ts
 * makeCheckpointPlugin：dispatch 经 ctx.on 包装（钩子消费点 5s 钟——与本
 * 件 10 万 walk 帽两道各自真实的预算线，谁先触谁执法）。
 */
import type { GateInput } from '../../src/contracts/index.js';
import type { CaptureFn } from './capture.js';
import type { CheckpointGateDeps } from './types.js';

/**
 * per-session 边界游标逐出帽（compaction/service.ts IDLE_STATES_CAP=256 同款
 * 帽值纪律——04 篇 Job 注册表同源：防长开 serve 进程下大量短命会话进出致
 * 游标 Map 无界累积）。超帽按插入序逐最旧；被逐会话的最坏后果 = 同 run 段
 * 再触发写工具时重拍一份快照（per-workspace 保留帽天然收敛），无正确性损失。
 */
export const CHECKPOINT_SESSION_CURSOR_CAP = 256;

/** 守门监听器形态（与 EventDispatch.onWaterfall 载荷形结构同构——不 import context，纯结构面） */
export type CheckpointGateListener = (
  input: GateInput,
  next: (value: GateInput) => Promise<GateInput>,
) => Promise<GateInput>;

/**
 * 组装守门监听器（工厂——监听器闭包内持 per-session 边界游标 Map，跨调用
 * 存活；同一 dispatch 生命周期内复用一个实例，重复挂载 = 各自独立游标）。
 */
export function createCheckpointGate(deps: CheckpointGateDeps): CheckpointGateListener {
  const warn = deps.warn ?? ((message: string) => console.warn(message));
  // per-session 上次捕获边界（per-run 判据的游标——turn 在飞边界不动即同 run；
  // 大小恒 ≤ CHECKPOINT_SESSION_CURSOR_CAP——入册超帽先逐最旧）
  const lastCapturedBoundary = new Map<string, number>();

  return async (input, next) => {
    // 判据 1：只管可能改变会话工作区文件的写效果工具（03 §2.3 effect +
    // workspaceMutation 位——严格等 === false 放行，非布尔值按未声明处置）
    if (input.tool.effect !== 'write' || input.tool.workspaceMutation === false) return next(input);
    // 判据 2：无会话键 = 非本件域（测试/系统调用形态——静默放行）
    const sessionId = input.sessionId;
    if (sessionId === undefined) return next(input);
    // 判据 2b：会话语境不可解（contextOf undefined）同上放行——不 warn
    // （会话未知是装配面事实，非配置缺口；两分见判据 3）
    const ctx = deps.session.contextOf(sessionId);
    if (ctx === undefined) return next(input);
    // 判据 3：无 workspaceRoot 锚 = 配置缺口——放行 + warn（非仓故障）
    if (ctx.workspaceRoot === '') {
      warn(
        `[checkpoint] 会话 ${sessionId} 无工作区锚——快照不适用，写工具放行（配置缺口：会话建时未带 workspaceRoot）。`,
      );
      return next(input);
    }
    // 判据 4：边界未推进 = 同 run 段——不重拍（per-run 一 manifest）
    const boundary = ctx.lastClosedBoundary;
    const last = lastCapturedBoundary.get(sessionId);
    if (last !== undefined && boundary <= last) return next(input);

    // 捕获（mutation 拍）：失败折 fail-closed block——reason 首缀专属码。
    // 拍摄前屏障（05 §5.3 D② 治本批）：判据 4（边界推进）通过后、capture 前
    // 同步排干该会话 write-behind 在队事件——活体边界可领先 durable 日志，
    // 排干令 boundarySeq 拍下即有 durable 承载（拍后崩溃/sever/毒丸窗根除）。
    // 与 capture 同 try（排干在 try 外抛错会逃监听器折 TOOL_GATE_FAILED
    // 混淆码面）；排干抛错经既有 catch 折 CHECKPOINT_CAPTURE_FAILED——码复用
    // 不立新码（排干失败与拍摄失败同构语义，reason 模板沿用）。缺席 = 诚实
    // 降级（无持久化环境的测试形态）
    try {
      deps.drain?.(sessionId);
      await deps.capture({ sessionId, boundarySeq: boundary, workspaceRoot: ctx.workspaceRoot, trigger: 'mutation' });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      input.outcome = {
        action: 'block',
        reason: `[CHECKPOINT_CAPTURE_FAILED] pre-mutation 快照失败，fail-closed 拒变异（快照是回退承诺的前提）：${message}`,
      };
      return input; // 不调 next：短路整链（守门段 block 语义）
    }
    // 成功：推进游标（后续同 run 写工具不再重拍）+ 放行交棒。新会话入册前
    // 超帽逐最旧（插入序 FIFO——Map 迭代序即插入序，compaction 空闲态逐出
    // 帽同形；既有会话只更新值不触逐出）
    if (!lastCapturedBoundary.has(sessionId) && lastCapturedBoundary.size >= CHECKPOINT_SESSION_CURSOR_CAP) {
      for (const oldest of lastCapturedBoundary.keys()) {
        if (lastCapturedBoundary.size < CHECKPOINT_SESSION_CURSOR_CAP) break;
        lastCapturedBoundary.delete(oldest);
      }
    }
    lastCapturedBoundary.set(sessionId, boundary);
    return next(input);
  };
}

/** 依赖注入面重导出（CaptureFn 即 capture.ts 产物型——装配根单点见型） */
export type { CaptureFn };
export type { CheckpointGateDeps };
