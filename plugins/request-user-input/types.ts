/**
 * request-user-input 件窄面契约（R141——03 篇 L120 / 07 篇 L415）。
 *
 * 件本体保持纯库不 import host/channels（DAG 边仅 `contracts`），经宿主装配
 * 注入本窄面消费 `ctx.ui.questions` 与能力探针。
 */
import type { UiQuestion, UiQuestionsResult } from '../../src/contracts/index.js';

/** 宿主注入的提问能力窄面 */
export interface RequestUserInputFace {
  /** 是否存在支持多问题提问面板的在线后端（false 时工具 fail-closed 返回 unavailable） */
  hasQuestionsBackend(): boolean;
  /** 发起多问题提问（对应 `ctx.ui.questions`） */
  questions(
    questions: readonly UiQuestion[],
    opts?: { signal?: AbortSignal; sessionId?: string },
  ): Promise<UiQuestionsResult>;
}

/** 构造 `request_user_input` 工具的可选配置（支持测试注入缩短超时验证联动撤面板） */
export interface RequestUserInputToolOptions {
  /** 交互超时上限（毫秒；缺省 600_000ms 长动作档） */
  readonly timeoutMs?: number;
}

/** 参数归一结果 */
export type NormalizeRequestUserInputResult =
  { readonly ok: true; readonly questions: readonly UiQuestion[] } | { readonly ok: false; readonly error: string };
