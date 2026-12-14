/**
 * agent 件 — loop 骨架（04 §2 形态铁律：双 while、≤150 行、零 try/catch、零存储感知）。
 * 外层 turn 循环：steering 注入 → 流消费 → 终态判定 → 工具批 → followUp 续跑裁决。
 * 内层流消费与工具批执行分别住在 stream.ts / tools-batch.ts（骨架只留控制流）。
 * 全部策略经注入回调（AgentLoopConfig 18 项）、全部状态经活体事件回流——
 * loop 不知道 conversation 存在；错误不就地 try/catch（StreamFn 永不抛契约），失败由 run 终态承载（04 §2/§3）。
 */

import { BaseError } from '../contracts/index.js';
import type { AgentMessage } from '../contracts/index.js';
import type { AssistantMessage, StopReason } from '../contracts/index.js';
import type { AgentToolCall } from '../contracts/index.js';
import type { RunStatus } from './events.js';
import type { AgentContext, AgentLoopConfig, EmitFn, RunResult } from './types.js';
import {
  buildLengthContinuationUserMessage,
  buildTruncatedToolResults,
  contextUsageEventOf,
  LENGTH_TRUNCATED_MESSAGE,
  streamAssistantResponse,
} from './stream.js';
import { executeToolBatch } from './tools-batch.js';

/** 种子/续跑消息入列（steering 顶注与 followUp 续跑共用——channel 随事件披露） */
function pushAll(context: AgentContext, messages: AgentMessage[], emit: EmitFn, channel?: 'steer' | 'followUp'): void {
  for (const message of messages) {
    context.messages.push(message);
    emit({ type: 'message_start', role: message.role, ...(channel ? { channel } : {}) });
    emit({ type: 'message_end', message, ...(channel ? { channel } : {}) });
  }
}

/** assistant 内联 toolCall 块直取（工具批与截断配对的公共提取面） */
function toolCallsOf(message: AssistantMessage): AgentToolCall[] {
  return message.content.filter((block): block is AgentToolCall => block.type === 'toolCall');
}

/**
 * 种子起跑：seeds 逐条入列（用户直发——channel 缺省）后进主循环。
 * @param context 运行上下文（messages 活数组） @param config 回调面 @param seeds 种子消息（缺省空）
 */
export function startRun(
  context: AgentContext,
  config: AgentLoopConfig,
  seeds: AgentMessage[] = [],
): Promise<RunResult> {
  const emit: EmitFn = (event) => void config.onEvent?.(event);
  pushAll(context, seeds, emit);
  return runLoop(context, config, emit);
}

/**
 * 续入起跑：末角色校验（经 convertToLlm 转换后须 user/toolResult——违者
 * AGENT_CONTINUE_INVALID fail-loud，防把 assistant 尾直接重发 provider）。
 */
export function continueRun(context: AgentContext, config: AgentLoopConfig): Promise<RunResult> {
  const last = context.messages[context.messages.length - 1];
  const converted = last === undefined ? null : config.convertToLlm(last);
  const role = Array.isArray(converted) ? converted[converted.length - 1]?.role : converted?.role;
  if (role !== 'user' && role !== 'toolResult') {
    throw new BaseError(
      'AGENT_CONTINUE_INVALID',
      `continueRun 末角色校验红：转换后末角色为 ${String(role ?? '空')}（须 user/toolResult——恢复续入的上下文形状前提）`,
    );
  }
  return runLoop(context, config, (event) => void config.onEvent?.(event));
}

/** 主循环（双 while 的外层本体——内层流消费在 streamAssistantResponse 内） */
async function runLoop(context: AgentContext, config: AgentLoopConfig, emit: EmitFn): Promise<RunResult> {
  emit({ type: 'agent_start' });
  let turn = 0;
  let lengthContinuations = 0;
  let stopReason: StopReason | undefined;
  let errorMessage: string | undefined;
  while (true) {
    // turn 顶：steering 注入（busy 中插入的消息进本轮上下文）——消费点在
    // preModelRequest 之前（同步零让出）：await 窗若先于消费点，busy 期
    // submit 会漂移进 steer 通道（本应 followUp 尾声消费——通道语义时序
    // 回归锁见 driver.test 队列通道族）
    pushAll(context, config.getSteeringMessages?.() ?? [], emit, 'steer');
    // 模型请求前检查（03 §2.4 agent_pre_step 窗——'stop' 刹停零 dangling turn）：
    // 位置 = steering 消费后、turn_start 前（steering 注入属上下文组装非模型
    // 请求；刹停时 steer 件已落 durable 由下次 run 重播种承载）
    if ((await config.preModelRequest?.(context)) === 'stop') {
      stopReason = 'stop';
      break;
    }
    turn += 1;
    emit({ type: 'turn_start', turn });
    const { assistant, willContinueLength } = await streamAssistantResponse(config, context, emit, lengthContinuations);
    stopReason = assistant.stopReason;
    errorMessage = assistant.errorMessage;
    // 中止竞速败者形重归因：pi-ai 层 response promise 与 abort 信号竞速——败者形 =
    // stopReason 'error' + errorMessage 系 AbortError 文案（'This operation was aborted'
    // 等）。signal 已 aborted 即实证善意中止在途（issue watchdog 预算帽 / TUI Esc /
    // webui stop），重归因 aborted——消费面善意词面（『每 issue 预算帽耗尽』等）全靠
    // aborted 分支承载。窄判据三合一（缺一不触发）：error + signal.aborted + abort 文案
    // ——真 error（网络断等）不受泛化误伤。
    if (
      stopReason === 'error' &&
      config.signal?.aborted === true &&
      errorMessage !== undefined &&
      /abort/i.test(errorMessage)
    ) {
      stopReason = 'aborted';
    }
    // E-4 context_usage turn 收口随发（04 §2 E-4 批——07 §4.1 注⑪⑥b；构造单源在 stream.ts）
    emit(contextUsageEventOf(assistant, config));
    emit({ type: 'turn_end', turn, stopReason });
    // 终态短路：error/aborted → run 收场（status 映射见函数尾）
    if (assistant.stopReason === 'error' || assistant.stopReason === 'aborted') break;
    // 截断防御与有界自动续写（04 §2 L86 2026-12-14 批）：
    // - 裁决允许续写：含 toolCall 时安全配对 isError 指引拆小块重调，纯思考/纯文本注入
    //   source='length-continuation' 续写引导，跳过 followUp 经 prepareNextTurn 直接续跑；
    // - 不续写（达上限/空输出/被溢出腿拦下/禁用）：配对残缺调用并收 failed。
    if (assistant.stopReason === 'length') {
      const calls = toolCallsOf(assistant);
      if (willContinueLength) {
        lengthContinuations += 1;
        pushAll(
          context,
          calls.length > 0 ? buildTruncatedToolResults(calls, true) : [buildLengthContinuationUserMessage(assistant)],
          emit,
        );
        const adjustment = await config.prepareNextTurn?.(context);
        if (adjustment) {
          if (adjustment.model !== undefined) config.model = adjustment.model;
          if (adjustment.thinkingLevel !== undefined) config.thinkingLevel = adjustment.thinkingLevel;
        }
        continue;
      }
      errorMessage = assistant.errorMessage ?? LENGTH_TRUNCATED_MESSAGE;
      pushAll(context, buildTruncatedToolResults(calls, false), emit);
      break;
    }
    if (assistant.stopReason === 'toolUse') {
      const outcome = await executeToolBatch(config, context, toolCallsOf(assistant), emit);
      pushAll(context, outcome.results, emit);
      if (outcome.terminate) break; // 批内一致 terminate → 优雅停
    }
    // turn 终止裁决（停止词/预算尽/打断）——先于 followUp 消费：停则留在驱动侧队列不入列
    if (await config.shouldStopAfterTurn?.(context, assistant)) break;
    if (assistant.stopReason !== 'toolUse') {
      // stop/deferred：followUp 是 idle 起跑通道——空即自然停 completed
      const followUps = config.getFollowUpMessages?.() ?? [];
      if (followUps.length === 0) break;
      pushAll(context, followUps, emit, 'followUp');
    }
    // turn 间准备窗（prepareNextTurn = agent 件通用缝，非档位切换专用）：
    // adjustment 消费位在此（todo/goal 注入同窗）。档位切换面 2026-09-17 已落：
    // 换档走 session/thinking-level durable 事件 + 驱动 run 起取值器钉定——
    // 生效边界 = run 起（04 §5「run 内不可变」律），不经本缝（在飞 run 期
    // 切档 = 下一 run 起跑生效，fold 现值随 run 起现取）。
    const adjustment = await config.prepareNextTurn?.(context);
    if (adjustment) {
      if (adjustment.model !== undefined) config.model = adjustment.model;
      if (adjustment.thinkingLevel !== undefined) config.thinkingLevel = adjustment.thinkingLevel;
    }
  }
  // 终态映射：error/length → failed；aborted → aborted；其余（stop/toolUse/deferred）→ completed
  const status: RunStatus =
    stopReason === 'error' || stopReason === 'length' ? 'failed' : stopReason === 'aborted' ? 'aborted' : 'completed';
  emit({
    type: 'agent_end',
    status,
    ...(stopReason !== undefined ? { stopReason } : {}),
    ...(errorMessage !== undefined ? { errorMessage } : {}),
  });
  return {
    status,
    ...(stopReason !== undefined ? { stopReason } : {}),
    ...(errorMessage !== undefined ? { errorMessage } : {}),
  };
}
