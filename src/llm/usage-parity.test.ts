/**
 * pi-ai 用量归一化对拍锁（05 §2.1 阈值段 2026-12-05 批注的**上游前提**——批 A
 * 「在窗四桶全和」判阈口径依赖它；随 pi-ai 升级入随迁义务清单）。
 *
 * 锁的是行为而非源码文本：以注入的假 fetch 驱动上游两腿的真实 `stream`，断言
 * 归一化后的 `usage` 四桶——
 *  - openai-completions 腿：`input = max(0, prompt_tokens − cache_read − cache_write)`
 *    （input **不含**缓存两桶——本仓判阈只比 input 时「底栏满格仍不触发」的根源）、
 *    `totalTokens = input + output + cacheRead + cacheWrite`；
 *  - anthropic-messages 腿：`input = input_tokens`（不含缓存两桶）、`totalTokens`
 *    = 四桶全和。
 * 并把上游 `totalTokens` 与本仓契约面 `inWindowTokensOf`（上下文槽呈现与判阈
 * 供笔的单源纯函数）逐例对拍——上游改式即红，对拍后再改本仓。
 *
 * 性质：对拍锁（修前修后同绿）——不是修前红回归锁。pi-ai 1.7.0 实测形。
 */
import { describe, expect, it } from 'vitest';
import { inWindowTokensOf } from '../contracts/index.js';

/** 四桶用量形（两腿归一化后的公共子集） */
interface UsageLike {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly totalTokens: number;
}

/** 上游 stream 的最小消费面（只读用量——不做全量类型对拍，上游升级换形即红） */
type UpstreamStream = (
  model: unknown,
  context: unknown,
  options: unknown,
) => AsyncIterable<{ partial?: { usage?: UsageLike } }>;

/** 注入用假 fetch：把 SSE 文本包成 event-stream 响应（上游两腿都经 options.fetch 取流） */
const sseFetch =
  (body: string): unknown =>
  async () =>
    new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });

/**
 * 驱动上游 stream 至终态，取终值用量（totalTokens 最大的一笔——start 事件携零账、
 * done 事件不携用量）
 */
async function usageOf(streamFn: unknown, model: unknown, body: string): Promise<UsageLike> {
  let final: UsageLike | undefined;
  const events = (streamFn as UpstreamStream)(
    model,
    { messages: [{ role: 'user', content: '你好', timestamp: 0 }] },
    { apiKey: 'test-key', fetch: sseFetch(body) },
  );
  for await (const event of events) {
    const usage = event.partial?.usage;
    if (usage !== undefined && (final === undefined || usage.totalTokens >= final.totalTokens)) final = usage;
  }
  if (final === undefined) throw new Error('上游 stream 未产出带用量的事件——上游结构变了，人工对拍');
  return final;
}

/* ---------------- openai-completions 腿 ---------------- */

const OPENAI_MODEL = {
  id: 'parity-model',
  provider: 'parity',
  api: 'openai-completions',
  baseUrl: 'https://parity.invalid/v1',
  reasoning: false,
  input: ['text'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 128_000,
  maxTokens: 4096,
};

/** 正文块（usage 到账前的正常内容块——真实序：usage 随末块到账） */
const CONTENT_CHUNK = {
  id: 'c1',
  object: 'chat.completion.chunk',
  model: 'parity-model',
  choices: [{ index: 0, delta: { role: 'assistant', content: '你好' }, finish_reason: null }],
};

/** 末块：finish_reason=stop + 顶层 usage */
const finalChunk = (usage: unknown): unknown => ({
  ...CONTENT_CHUNK,
  choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
  usage,
});

const openaiBody = (...chunks: unknown[]): string =>
  [CONTENT_CHUNK, ...chunks].map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n';

/** 读缓存 95K 的归一化期望（prompt 100K / 输出 500） */
const CACHED_95K = { input: 5_000, output: 500, cacheRead: 95_000, cacheWrite: 0, totalTokens: 100_500 };

describe('pi-ai 用量归一化对拍锁——openai-completions 腿（input 不含缓存两桶；totalTokens = 四桶全和）', () => {
  it('OpenAI 形（prompt_tokens_details.cached_tokens）：prompt 100K / 缓存读 95K / 输出 500 → input 5K、全和 100.5K', async () => {
    const { stream } = await import('@earendil-works/pi-ai/api/openai-completions');
    const usage = await usageOf(
      stream,
      OPENAI_MODEL,
      openaiBody(
        finalChunk({
          prompt_tokens: 100_000,
          completion_tokens: 500,
          prompt_tokens_details: { cached_tokens: 95_000 },
        }),
      ),
    );
    expect(usage).toMatchObject(CACHED_95K);
    // 本仓契约面单源纯函数与上游 totalTokens 同值
    expect(inWindowTokensOf(usage)).toBe(usage.totalTokens);
  });

  it('OpenRouter 形（另报 cache_write_tokens）：写桶从 input 另扣、不并入读桶', async () => {
    const { stream } = await import('@earendil-works/pi-ai/api/openai-completions');
    const usage = await usageOf(
      stream,
      OPENAI_MODEL,
      openaiBody(
        finalChunk({
          prompt_tokens: 100_000,
          completion_tokens: 500,
          prompt_tokens_details: { cached_tokens: 1_000, cache_write_tokens: 2_000 },
        }),
      ),
    );
    expect(usage).toMatchObject({
      input: 97_000,
      output: 500,
      cacheRead: 1_000,
      cacheWrite: 2_000,
      totalTokens: 100_500,
    });
    expect(inWindowTokensOf(usage)).toBe(usage.totalTokens);
  });

  it('下限钳 0：缓存读大于 prompt 时不产负 input', async () => {
    const { stream } = await import('@earendil-works/pi-ai/api/openai-completions');
    const usage = await usageOf(
      stream,
      OPENAI_MODEL,
      openaiBody(
        finalChunk({ prompt_tokens: 1_000, completion_tokens: 500, prompt_tokens_details: { cached_tokens: 1_500 } }),
      ),
    );
    expect(usage).toMatchObject({ input: 0, output: 500, cacheRead: 1_500, cacheWrite: 0, totalTokens: 2_000 });
    expect(inWindowTokensOf(usage)).toBe(usage.totalTokens);
  });

  it('无缓存形：input = prompt 全额、缓存两桶为 0', async () => {
    const { stream } = await import('@earendil-works/pi-ai/api/openai-completions');
    const usage = await usageOf(
      stream,
      OPENAI_MODEL,
      openaiBody(finalChunk({ prompt_tokens: 1_000, completion_tokens: 20 })),
    );
    expect(usage).toMatchObject({ input: 1_000, output: 20, cacheRead: 0, cacheWrite: 0, totalTokens: 1_020 });
    expect(inWindowTokensOf(usage)).toBe(usage.totalTokens);
  });

  it('缓存位三形同归一：DeepSeek prompt_cache_hit_tokens / Kimi 顶层 cached_tokens / Moonshot choice.usage 回落', async () => {
    const { stream } = await import('@earendil-works/pi-ai/api/openai-completions');
    // DeepSeek 位
    expect(
      await usageOf(
        stream,
        OPENAI_MODEL,
        openaiBody(finalChunk({ prompt_tokens: 100_000, completion_tokens: 500, prompt_cache_hit_tokens: 95_000 })),
      ),
    ).toMatchObject(CACHED_95K);
    // Kimi 顶层位
    expect(
      await usageOf(
        stream,
        OPENAI_MODEL,
        openaiBody(finalChunk({ prompt_tokens: 100_000, completion_tokens: 500, cached_tokens: 95_000 })),
      ),
    ).toMatchObject(CACHED_95K);
    // Moonshot 回落位：usage 挂在 choice 上（顶层 chunk.usage 缺席）
    expect(
      await usageOf(
        stream,
        OPENAI_MODEL,
        openaiBody({
          ...CONTENT_CHUNK,
          choices: [
            {
              index: 0,
              delta: {},
              finish_reason: 'stop',
              usage: {
                prompt_tokens: 100_000,
                completion_tokens: 500,
                prompt_tokens_details: { cached_tokens: 95_000 },
              },
            },
          ],
        }),
      ),
    ).toMatchObject(CACHED_95K);
  });
});

/* ---------------- anthropic-messages 腿 ---------------- */

const ANTHROPIC_MODEL = { ...OPENAI_MODEL, api: 'anthropic-messages', baseUrl: 'https://parity.invalid' };

const anthropicEvent = (type: string, data: unknown): string => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;

describe('pi-ai 用量归一化对拍锁——anthropic-messages 腿（input = input_tokens；totalTokens = 四桶全和）', () => {
  it('message_start 用量 + message_delta 输出：读缓存 95K、写缓存 0 → input 5K、全和 100.5K', async () => {
    const { stream } = await import('@earendil-works/pi-ai/api/anthropic-messages');
    const body =
      anthropicEvent('message_start', {
        type: 'message_start',
        message: {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'parity-model',
          content: [],
          stop_reason: null,
          usage: {
            input_tokens: 5_000,
            output_tokens: 1,
            cache_read_input_tokens: 95_000,
            cache_creation_input_tokens: 0,
          },
        },
      }) +
      anthropicEvent('content_block_start', {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      }) +
      anthropicEvent('content_block_delta', {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: '你好' },
      }) +
      anthropicEvent('content_block_stop', { type: 'content_block_stop', index: 0 }) +
      anthropicEvent('message_delta', {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn' },
        usage: { output_tokens: 500 },
      }) +
      anthropicEvent('message_stop', { type: 'message_stop' });
    const usage = await usageOf(stream, ANTHROPIC_MODEL, body);
    expect(usage).toMatchObject(CACHED_95K);
    expect(inWindowTokensOf(usage)).toBe(usage.totalTokens);
  });

  it('写缓存形：cache_creation_input_tokens 入写桶、不从 input 扣', async () => {
    const { stream } = await import('@earendil-works/pi-ai/api/anthropic-messages');
    const body =
      anthropicEvent('message_start', {
        type: 'message_start',
        message: {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'parity-model',
          content: [],
          stop_reason: null,
          usage: {
            input_tokens: 1_000,
            output_tokens: 1,
            cache_read_input_tokens: 0,
            cache_creation_input_tokens: 99_000,
          },
        },
      }) +
      anthropicEvent('content_block_start', {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      }) +
      anthropicEvent('content_block_delta', {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: '你好' },
      }) +
      anthropicEvent('content_block_stop', { type: 'content_block_stop', index: 0 }) +
      anthropicEvent('message_delta', {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn' },
        usage: { output_tokens: 500 },
      }) +
      anthropicEvent('message_stop', { type: 'message_stop' });
    const usage = await usageOf(stream, ANTHROPIC_MODEL, body);
    expect(usage).toMatchObject({ input: 1_000, output: 500, cacheRead: 0, cacheWrite: 99_000, totalTokens: 100_500 });
    expect(inWindowTokensOf(usage)).toBe(usage.totalTokens);
  });
});
