/**
 * 内建模型工具件 `request_user_input` 单测（R141——03 篇 L120 / 07 篇 L415）。
 *
 * 覆盖：
 * - 参数归一与校验（空问题组 / 缺 options / 重复 id 拒；`isOther` 缺省补 true）；
 * - 答案折叠为 Codex 答案形 `{ answers: { <id>: [label, "user_note: …"] } }`；
 * - 零 questions 能力后端走 `'unavailable'` fail-closed 路，回执诚实且不误导模型重试；
 * - 用户整组取消（返回 `{}`）回执取消文案；
 * - `isSecret` 透传至 `UiQuestion`。
 */
import { describe, expect, it } from 'vitest';
import type { UiQuestion, UiQuestionsResult } from '../../src/contracts/index.js';
import {
  createRequestUserInputTool,
  formatAnswersForModel,
  normalizeRequestUserInputArgs,
  REQUEST_USER_INPUT_TOOL_NAME,
} from './index.js';

const TOOL_CTX = {
  sessionId: 's-1',
  toolCallId: 'call-1',
  signal: new AbortController().signal,
  onUpdate: () => {},
};

describe('request_user_input 参数归一与答案折叠', () => {
  it('空问题组或任一题缺非空 options 拒绝，正常题自动补 isOther: true 并透传 isSecret', () => {
    expect(normalizeRequestUserInputArgs({ questions: [] }).ok).toBe(false);
    const missingOpts = normalizeRequestUserInputArgs({
      questions: [{ id: 'q1', header: '标题', question: '问题？', options: [] }],
    });
    expect(missingOpts.ok).toBe(false);
    if (!missingOpts.ok) expect(missingOpts.error).toContain('non-empty options');

    const dup = normalizeRequestUserInputArgs({
      questions: [
        { id: 'dup', header: 'h1', question: 'q1', options: [{ label: 'A', description: 'd1' }] },
        { id: 'dup', header: 'h2', question: 'q2', options: [{ label: 'B', description: 'd2' }] },
      ],
    });
    expect(dup.ok).toBe(false);

    const good = normalizeRequestUserInputArgs({
      questions: [
        {
          id: 'build_tool',
          header: 'Build',
          question: 'Which bundler?',
          options: [
            { label: 'Vite (Recommended)', description: 'Fast cold start' },
            { label: 'esbuild', description: 'Minimal bundler' },
          ],
          isSecret: true,
        },
      ],
    });
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.questions[0]!.isOther).toBe(true);
      expect(good.questions[0]!.isSecret).toBe(true);
    }
  });

  it('formatAnswersForModel：折 Codex 答案形 { answers: { <id>: [label, "user_note: …"] } }', () => {
    const questions: UiQuestion[] = [
      { id: 'q1', header: 'A', question: 'Q1', options: [{ label: 'Vite' }] },
      { id: 'q2', header: 'B', question: 'Q2', options: [{ label: 'Vitest' }] },
      { id: 'q3', header: 'C', question: 'Q3', options: [{ label: 'Strict' }] },
    ];
    const formatted = formatAnswersForModel(questions, {
      q1: { answer: 'Vite', note: 'prefer fast HMR' },
      q2: { answer: 'Vitest' },
      q3: {},
    });
    expect(formatted).toEqual({
      answers: {
        q1: ['Vite', 'user_note: prefer fast HMR'],
        q2: ['Vitest'],
        q3: [],
      },
    });
  });
});

describe('createRequestUserInputTool 执行面', () => {
  it('工具名 = request_user_input，effect = read，零能力后端 fail-closed 返回 unavailable 且不误导重试', async () => {
    let called = false;
    const tool = createRequestUserInputTool({
      hasQuestionsBackend: () => false,
      questions: async () => {
        called = true;
        return {};
      },
    });
    expect(tool.name).toBe(REQUEST_USER_INPUT_TOOL_NAME);
    expect(tool.effect).toBe('read');
    const res = await tool.execute(
      {
        questions: [
          {
            id: 'q1',
            header: 'Choice',
            question: 'Pick one',
            options: [
              { label: 'A', description: 'Option A' },
              { label: 'B', description: 'Option B' },
            ],
          },
        ],
      },
      TOOL_CTX,
    );
    expect(called).toBe(false);
    expect(res.isError).toBe(true);
    const text = res.content[0]?.type === 'text' ? res.content[0].text : '';
    expect(text.toLowerCase()).toContain('unavailable');
    expect(text.toLowerCase()).toContain('do not retry');
  });

  it('有能力后端：提交答案折 JSON；用户整组取消（{}）返回 cancelled 错误数据面', async () => {
    let capturedQuestions: readonly UiQuestion[] = [];
    let nextResult: UiQuestionsResult = { q1: { answer: 'A', note: 'my note' } };
    const tool = createRequestUserInputTool({
      hasQuestionsBackend: () => true,
      questions: async (qs) => {
        capturedQuestions = qs;
        return nextResult;
      },
    });
    const args = {
      questions: [
        {
          id: 'q1',
          header: 'Choice',
          question: 'Pick one',
          options: [
            { label: 'A', description: 'Option A' },
            { label: 'B', description: 'Option B' },
          ],
        },
      ],
    };
    const ok = await tool.execute(args, TOOL_CTX);
    expect(ok.isError).toBeFalsy();
    expect(capturedQuestions[0]!.isOther).toBe(true);
    const body = ok.content[0]?.type === 'text' ? JSON.parse(ok.content[0].text) : null;
    expect(body).toEqual({ answers: { q1: ['A', 'user_note: my note'] } });

    nextResult = {};
    const cancelled = await tool.execute(args, TOOL_CTX);
    expect(cancelled.isError).toBe(true);
    const cancelText = cancelled.content[0]?.type === 'text' ? cancelled.content[0].text : '';
    expect(cancelText).toContain('cancelled');
  });
});
