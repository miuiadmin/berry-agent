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
import type { NormalizeRequestUserInputResult, RequestUserInputFace } from './types.js';

/** 模型工具名（03 篇 L120 核对：宿主内建工具名册无此词，撞名律安全） */
export const REQUEST_USER_INPUT_TOOL_NAME = 'request_user_input';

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
    const entry = result[q.id];
    const list: string[] = [];
    if (entry?.answer !== undefined && entry.answer !== '') {
      list.push(entry.answer);
    }
    const note = entry?.note?.trim();
    if (note !== undefined && note !== '') {
      list.push(`user_note: ${note}`);
    }
    answers[q.id] = list;
  }
  return { answers };
}

/** 构造 `request_user_input` 工具定义（owner 由 `ctx.tools.register` 无条件铸造为插件 id） */
export function createRequestUserInputTool(face: RequestUserInputFace): ToolDefinition {
  const optionSchema = Type.Object(
    {
      label: Type.String({ description: 'User-facing label (1-5 words).' }),
      description: Type.String({ description: 'One short sentence explaining impact/tradeoff if selected.' }),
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
      const result = await face.questions(normalized.questions, {
        signal: toolCtx.signal,
        ...(toolCtx.sessionId !== undefined ? { sessionId: toolCtx.sessionId } : {}),
      });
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
