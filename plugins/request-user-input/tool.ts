/**
 * 内建模型工具件 `request_user_input`（R141——03 篇 L120 / 07 篇 L415；对偶
 * Codex `core/src/tools/handlers/request_user_input.rs` 与 `request_user_input_spec.rs`）。
 *
 * 职责：
 * - schema 与描述随 Codex 文案（1–3 个简短选择题、每题 2–3 个互斥选项、推荐项
 *   置首并缀 `(Recommended)`、客户端自动追加「以上都不是」自由说明项）；
 * - `normalizeRequestUserInputArgs` 校验非空问题组、非空 options、id 唯一，并自动
 *   为每题补 `isOther: true`（显式传 `false` 保留）；
 * - `formatAnswersForModel` 按 03 篇 L120 / 07 篇 L415 折答案形
 *   `{ answers: { <id>: [<label>, "user_note: …"] } }`；
 * - 零 `questions` 能力后端（headless / webui / ACP / serve / SDK）走 `'unavailable'`
 *   fail-closed 路，回执诚实且明示不要重试；
 * - 用户整组取消或信号中止（返回 `{}`）回执 cancelled 错误数据面。
 */
import { Type } from 'typebox';
import type {
  AgentToolResult,
  ToolDefinition,
  UiQuestion,
  UiQuestionOption,
  UiQuestionsResult,
} from '../../src/contracts/index.js';
import type { NormalizeRequestUserInputResult, RequestUserInputFace, RequestUserInputToolOptions } from './types.js';

/** 模型工具名（03 篇 L120 核对：宿主内建工具名册无此词，撞名律安全） */
export const REQUEST_USER_INPUT_TOOL_NAME = 'request_user_input';

/** 默认交互超时（600s——匹配长动作档，避免人工读题/输入被管道缺省 60s 误杀） */
export const REQUEST_USER_INPUT_TIMEOUT_MS = 600_000;

/** 工具描述（随 Codex `request_user_input_spec.rs:126` 文案；无模式限定句） */
export const REQUEST_USER_INPUT_TOOL_DESCRIPTION =
  'Request user input for one to three short questions and wait for the response.';

/**
 * 校验并归一模型传入的 `request_user_input` 参数（对偶 Codex
 * `normalize_request_user_input_tool_args`）。
 */
export function normalizeRequestUserInputArgs(raw: unknown): NormalizeRequestUserInputResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: `${REQUEST_USER_INPUT_TOOL_NAME} expects an object with a questions array` };
  }
  const questionsRaw = (raw as { questions?: unknown }).questions;
  if (!Array.isArray(questionsRaw) || questionsRaw.length === 0) {
    return { ok: false, error: `${REQUEST_USER_INPUT_TOOL_NAME} requires at least one question` };
  }

  const seenIds = new Set<string>();
  const normalized: UiQuestion[] = [];
  for (let i = 0; i < questionsRaw.length; i++) {
    const item = questionsRaw[i];
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return { ok: false, error: `${REQUEST_USER_INPUT_TOOL_NAME} question[${i}] must be an object` };
    }
    const q = item as {
      id?: unknown;
      header?: unknown;
      question?: unknown;
      options?: unknown;
      isOther?: unknown;
      isSecret?: unknown;
    };
    const id = typeof q.id === 'string' ? q.id.trim() : '';
    const header = typeof q.header === 'string' ? q.header.trim() : '';
    const questionText = typeof q.question === 'string' ? q.question.trim() : '';
    if (id === '' || header === '' || questionText === '') {
      return {
        ok: false,
        error: `${REQUEST_USER_INPUT_TOOL_NAME} question[${i}] requires non-empty id, header, and question`,
      };
    }
    if (seenIds.has(id)) {
      return { ok: false, error: `${REQUEST_USER_INPUT_TOOL_NAME} contains duplicate question id "${id}"` };
    }
    seenIds.add(id);

    if (!Array.isArray(q.options) || q.options.length === 0) {
      return { ok: false, error: `${REQUEST_USER_INPUT_TOOL_NAME} requires non-empty options for every question` };
    }
    const options: UiQuestionOption[] = [];
    for (let j = 0; j < q.options.length; j++) {
      const opt = q.options[j];
      if (typeof opt !== 'object' || opt === null || Array.isArray(opt)) {
        return { ok: false, error: `${REQUEST_USER_INPUT_TOOL_NAME} question[${i}].options[${j}] must be an object` };
      }
      const o = opt as { label?: unknown; description?: unknown };
      const label = typeof o.label === 'string' ? o.label.trim() : '';
      const description = typeof o.description === 'string' ? o.description.trim() : '';
      if (label === '') {
        return {
          ok: false,
          error: `${REQUEST_USER_INPUT_TOOL_NAME} question[${i}].options[${j}] requires a non-empty label`,
        };
      }
      options.push(description !== '' ? { label, description } : { label });
    }

    normalized.push({
      id,
      header,
      question: questionText,
      options,
      // 对齐 Codex `normalize_request_user_input_tool_args`：客户端自动追加自由「以上都不是」选项
      isOther: typeof q.isOther === 'boolean' ? q.isOther : true,
      ...(q.isSecret === true ? { isSecret: true } : {}),
    });
  }

  return { ok: true, questions: normalized };
}

/**
 * 将 `UiQuestionsResult` 折为模型消费的 Codex 答案形：
 * `{ answers: { <id>: [<label>, "user_note: …"] } }`（03 篇 L120 / 07 篇 L415 单源）。
 */
export function formatAnswersForModel(
  questions: readonly UiQuestion[],
  result: UiQuestionsResult,
): { readonly answers: Record<string, string[]> } {
  const answers: Record<string, string[]> = {};
  for (const q of questions) {
    // 仅查自有键，防止 `toString` / `constructor` 等原型键穿透读取 Object.prototype
    const entry = Object.hasOwn(result, q.id) ? result[q.id] : undefined;
    const list: string[] = [];
    if (entry?.answer !== undefined && entry.answer !== '') {
      list.push(entry.answer);
    }
    const note = entry?.note?.trim();
    if (note !== undefined && note !== '') {
      list.push(`user_note: ${note}`);
    }
    // 用 defineProperty 写自有可枚举键，避免 `id === '__proto__'` 改写原型且在 JSON.stringify 中丢键
    Object.defineProperty(answers, q.id, {
      value: list,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return { answers };
}

/** 构造 `request_user_input` 工具定义（owner 由 `ctx.tools.register` 无条件铸造为插件 id） */
export function createRequestUserInputTool(
  face: RequestUserInputFace,
  opts?: RequestUserInputToolOptions,
): ToolDefinition {
  const rawTimeout = opts?.timeoutMs;
  const timeoutMs =
    typeof rawTimeout === 'number' && Number.isFinite(rawTimeout) && rawTimeout > 0
      ? Math.max(1, Math.floor(rawTimeout))
      : REQUEST_USER_INPUT_TIMEOUT_MS;
  // 自有交互超时略早于管道硬超时（最多提前 1s，小值留半程余量），确保超时前必先
  // 主动 abort 传给 face.questions 的 signal 撤销在屏面板并释放 AskQueue，不留僵尸浮层
  const graceMs = Math.min(1_000, Math.floor(timeoutMs / 2));
  const interactiveTimeoutMs = Math.max(1, timeoutMs - graceMs);

  const optionSchema = Type.Object(
    {
      label: Type.String({ description: 'User-facing label (1-5 words).' }),
      description: Type.Optional(
        Type.String({ description: 'One short sentence explaining impact/tradeoff if selected.' }),
      ),
    },
    { additionalProperties: false },
  );

  const questionSchema = Type.Object(
    {
      id: Type.String({ description: 'Stable identifier for mapping answers (snake_case).' }),
      header: Type.String({ description: 'Short header label shown in the UI (12 or fewer chars).' }),
      question: Type.String({ description: 'Single-sentence prompt shown to the user.' }),
      options: Type.Array(optionSchema, {
        description:
          'Provide 2-3 mutually exclusive choices. Put the recommended option first and suffix its label with "(Recommended)". Do not include an "Other" option in this list; the client will add a free-form "Other" option automatically.',
      }),
      isOther: Type.Optional(
        Type.Boolean({
          description: 'Whether to append a free-form "Other" option automatically (defaults to true).',
        }),
      ),
      isSecret: Type.Optional(
        Type.Boolean({ description: 'Set to true when the answer may contain sensitive information.' }),
      ),
    },
    { additionalProperties: false },
  );

  return {
    name: REQUEST_USER_INPUT_TOOL_NAME,
    description: REQUEST_USER_INPUT_TOOL_DESCRIPTION,
    parameters: Type.Object(
      {
        questions: Type.Array(questionSchema, {
          description: 'Questions to show the user. Prefer 1 and do not exceed 3',
        }),
      },
      { additionalProperties: false },
    ),
    // 询问用户不涉及文件写入或命令执行，read 档保证在 read-only / workspace-write / on-request 下均可调用
    effect: 'read',
    // 人工交互非幂等，显式声明 repeatable: false（03 §2.3）
    repeatable: false,
    // 显式声明长超时档，让位于内部联动超时收场而非被管道 60s 缺省超时误杀
    timeoutMs,
    execute: async (args, toolCtx): Promise<AgentToolResult> => {
      const normalized = normalizeRequestUserInputArgs(args);
      if (!normalized.ok) {
        return { content: [{ type: 'text', text: normalized.error }], isError: true };
      }
      // 无支持多问题提问的在线后端（headless / webui / ACP / serve / SDK）：fail-closed 不误导重试
      if (!face.hasQuestionsBackend()) {
        return {
          content: [
            {
              type: 'text',
              text: `${REQUEST_USER_INPUT_TOOL_NAME} is unavailable: no interactive UI backend supports multi-question prompts. Do not retry this tool; proceed with reasonable defaults or ask the user in plain text.`,
            },
          ],
          isError: true,
        };
      }

      // 联动内部 AbortController：监听外层 toolCtx.signal 并在自有交互超时到达时
      // 主动 abort 传给 face.questions 的 signal，确保绝不遗留僵尸面板卡死 AskQueue
      const linkedController = new AbortController();
      let timedOut = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const onOuterAbort = (): void => {
        if (timer !== undefined) {
          clearTimeout(timer);
          timer = undefined;
        }
        linkedController.abort();
      };
      if (toolCtx.signal?.aborted) {
        linkedController.abort();
      } else {
        toolCtx.signal?.addEventListener('abort', onOuterAbort, { once: true });
      }

      let result: UiQuestionsResult;
      try {
        const questionsPromise = face.questions(normalized.questions, {
          signal: linkedController.signal,
          ...(toolCtx.sessionId !== undefined ? { sessionId: toolCtx.sessionId } : {}),
        });
        // 超时抢先收口时抑制底层挂起 promise 迟到拒出导致未处理拒绝
        questionsPromise.catch(() => {});

        const timeoutPromise = new Promise<UiQuestionsResult>((resolve) => {
          if (linkedController.signal.aborted) return;
          timer = setTimeout(() => {
            timedOut = true;
            linkedController.abort();
            resolve({});
          }, interactiveTimeoutMs);
        });
        result = await Promise.race([questionsPromise, timeoutPromise]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        toolCtx.signal?.removeEventListener('abort', onOuterAbort);
      }

      if (timedOut) {
        return {
          content: [
            {
              type: 'text',
              text: `${REQUEST_USER_INPUT_TOOL_NAME} timed out waiting for user response`,
            },
          ],
          isError: true,
        };
      }
      if (Object.keys(result).length === 0) {
        return {
          content: [
            { type: 'text', text: `${REQUEST_USER_INPUT_TOOL_NAME} was cancelled before receiving a response` },
          ],
          isError: true,
        };
      }
      return {
        content: [{ type: 'text', text: JSON.stringify(formatAnswersForModel(normalized.questions, result)) }],
      };
    },
  };
}
