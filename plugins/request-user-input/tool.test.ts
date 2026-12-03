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
import { Value } from 'typebox/value';
import { TOOL_EVENT_NAMES } from '../../src/contracts/index.js';
import type { UiQuestion, UiQuestionsResult } from '../../src/contracts/index.js';
import { EventDispatch } from '../../src/context/index.js';
import { createToolPipeline } from '../../src/tools/index.js';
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

  it('甲 B1 + N2：声明 600s 长超时与 repeatable=false，且经真实工具管道超时前必联动 abort 撤销在屏面板', async () => {
    const defaultTool = createRequestUserInputTool({
      hasQuestionsBackend: () => true,
      questions: async () => ({}),
    });
    expect(defaultTool.timeoutMs).toBeGreaterThanOrEqual(600_000);
    expect(defaultTool.repeatable).toBe(false);

    // 经真实 createToolPipeline 跑短注入超时：面板挂起不返回时，工具自有交互超时
    // 必先于管道 timeoutMs 主动 abort 传给 face.questions 的 signal，绝不留僵尸面板
    let capturedSignal: AbortSignal | undefined;
    const shortTool = createRequestUserInputTool(
      {
        hasQuestionsBackend: () => true,
        questions: (_qs, opts) =>
          new Promise<UiQuestionsResult>((resolve) => {
            capturedSignal = opts?.signal;
            opts?.signal?.addEventListener('abort', () => resolve({}), { once: true });
          }),
      },
      { timeoutMs: 80 },
    );
    const dispatch = new EventDispatch();
    dispatch.registerEventNames(TOOL_EVENT_NAMES);
    const pipeline = createToolPipeline(dispatch);
    const res = await pipeline(
      shortTool,
      'call-timeout',
      {
        questions: [
          {
            id: 'q1',
            header: 'Choice',
            question: 'Pick one',
            options: [{ label: 'A', description: 'Option A' }],
          },
        ],
      },
      new AbortController().signal,
      undefined,
      's-timeout',
    );
    expect(capturedSignal?.aborted).toBe(true);
    expect(res.isError).toBe(true);
    const text = res.content[0]?.type === 'text' ? res.content[0].text : '';
    expect(text.toLowerCase()).toContain('timed out');
  });

  it('甲 C1：TypeBox Schema 与 normalizeRequestUserInputArgs 统一，经 Value.Check 与真实工具管道允许 isOther: false 及省略 option.description', async () => {
    const seen: UiQuestion[][] = [];
    const tool = createRequestUserInputTool({
      hasQuestionsBackend: () => true,
      questions: async (qs) => {
        seen.push([...qs]);
        return { q1: { answer: 'A' } };
      },
    });
    const argsWithIsOtherFalse = {
      questions: [
        {
          id: 'q1',
          header: 'H',
          question: 'Q?',
          options: [{ label: 'A', description: 'd' }],
          isOther: false,
        },
      ],
    };
    const argsWithoutDesc = {
      questions: [
        {
          id: 'q1',
          header: 'H',
          question: 'Q?',
          options: [{ label: 'A' }, { label: 'B' }],
        },
      ],
    };
    expect(Value.Check(tool.parameters as Parameters<typeof Value.Check>[0], argsWithIsOtherFalse)).toBe(true);
    expect(Value.Check(tool.parameters as Parameters<typeof Value.Check>[0], argsWithoutDesc)).toBe(true);

    const dispatch2 = new EventDispatch();
    dispatch2.registerEventNames(TOOL_EVENT_NAMES);
    const pipeline = createToolPipeline(dispatch2);
    const r1 = await pipeline(tool, 'c-1', argsWithIsOtherFalse, undefined, undefined, 's-1');
    expect(r1.isError).toBeFalsy();
    expect(seen[0]![0]!.isOther).toBe(false);

    const r2 = await pipeline(tool, 'c-2', argsWithoutDesc, undefined, undefined, 's-1');
    expect(r2.isError).toBeFalsy();
    expect(seen[1]![0]!.options).toEqual([{ label: 'A' }, { label: 'B' }]);
  });

  it('甲 C2：原型键 __proto__ / toString / constructor 提交不丢答案、不误判取消且不穿透原型', async () => {
    const protoResult: Record<string, { answer?: string; note?: string }> = {};
    Object.defineProperty(protoResult, '__proto__', {
      value: { answer: 'A', note: 'keep' },
      enumerable: true,
      writable: true,
      configurable: true,
    });
    const questions: UiQuestion[] = [
      { id: '__proto__', header: 'H1', question: 'Q1?', options: [{ label: 'A' }] },
      { id: 'toString', header: 'H2', question: 'Q2?', options: [{ label: 'B' }] },
      { id: 'constructor', header: 'H3', question: 'Q3?', options: [{ label: 'C' }] },
    ];
    const formatted = formatAnswersForModel(questions, protoResult);
    expect(Object.hasOwn(formatted.answers, '__proto__')).toBe(true);
    expect(JSON.stringify(formatted)).toBe(
      '{"answers":{"__proto__":["A","user_note: keep"],"toString":[],"constructor":[]}}',
    );

    const tool = createRequestUserInputTool({
      hasQuestionsBackend: () => true,
      questions: async () => protoResult,
    });
    const res = await tool.execute(
      {
        questions: [
          { id: '__proto__', header: 'H1', question: 'Q1?', options: [{ label: 'A' }] },
          { id: 'toString', header: 'H2', question: 'Q2?', options: [{ label: 'B' }] },
        ],
      },
      TOOL_CTX,
    );
    expect(res.isError).toBeFalsy();
    const rawJson = res.content[0]?.type === 'text' ? res.content[0].text : '';
    expect(rawJson).toBe('{"answers":{"__proto__":["A","user_note: keep"],"toString":[]}}');
  });

  it('甲 N4：非法入参全形拒绝、仅备注无选项答案折叠、sessionId 与外部 signal 透传', async () => {
    expect(normalizeRequestUserInputArgs(null).ok).toBe(false);
    expect(normalizeRequestUserInputArgs([]).ok).toBe(false);
    expect(normalizeRequestUserInputArgs('bad').ok).toBe(false);
    expect(normalizeRequestUserInputArgs({ questions: 'bad' }).ok).toBe(false);
    expect(normalizeRequestUserInputArgs({ questions: [null] }).ok).toBe(false);
    expect(
      normalizeRequestUserInputArgs({
        questions: [{ id: '  ', header: 'h', question: 'q', options: [{ label: 'A' }] }],
      }).ok,
    ).toBe(false);
    expect(
      normalizeRequestUserInputArgs({
        questions: [{ id: 'q1', header: 123, question: 'q', options: [{ label: 'A' }] }],
      }).ok,
    ).toBe(false);
    expect(
      normalizeRequestUserInputArgs({
        questions: [{ id: 'q1', header: 'h', question: 'q', options: [null] }],
      }).ok,
    ).toBe(false);
    expect(
      normalizeRequestUserInputArgs({
        questions: [{ id: 'q1', header: 'h', question: 'q', options: [{ label: '  ' }] }],
      }).ok,
    ).toBe(false);

    // 仅备注无选项
    const noteOnly = formatAnswersForModel([{ id: 'q1', header: 'H', question: 'Q?', options: [{ label: 'A' }] }], {
      q1: { note: '仅备注' },
    });
    expect(noteOnly).toEqual({ answers: { q1: ['user_note: 仅备注'] } });

    // sessionId 与外部 signal 联动透传
    let seenSessionId: string | undefined;
    let seenSignal: AbortSignal | undefined;
    const outerAc = new AbortController();
    const tool = createRequestUserInputTool({
      hasQuestionsBackend: () => true,
      questions: (_qs, opts) => {
        seenSessionId = opts?.sessionId;
        seenSignal = opts?.signal;
        return new Promise<UiQuestionsResult>((resolve) => {
          opts?.signal?.addEventListener('abort', () => resolve({}), { once: true });
        });
      },
    });
    const pending = tool.execute(
      { questions: [{ id: 'q1', header: 'H', question: 'Q?', options: [{ label: 'A' }] }] },
      { ...TOOL_CTX, sessionId: 'sess-xyz', signal: outerAc.signal },
    );
    expect(seenSessionId).toBe('sess-xyz');
    expect(seenSignal?.aborted).toBe(false);
    outerAc.abort();
    expect(seenSignal?.aborted).toBe(true);
    const cancelled = await pending;
    expect(cancelled.isError).toBe(true);
    const text = cancelled.content[0]?.type === 'text' ? cancelled.content[0].text : '';
    expect(text).toContain('cancelled');
  });
});
