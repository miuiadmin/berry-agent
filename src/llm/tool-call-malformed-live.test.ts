/**
 * llm — 模型侧坏形实参真协议腿测试（pi-ai ≥1.3.0 argumentsError 契约回归锁）。
 *
 * 背景（2026-12-01 pi-ai 1.7.0 升级批，冷读闸抓出）：pi-ai 1.3.0 起，模型实参
 * 终态文本不是合法 JSON 对象时，工具调用块的 arguments 恒为 `{}` 并携
 * argumentsError（上游诊断，含模型原文）。宿主 agent 工具批执行腿据此在进守门
 * 之前拒执行（04 §7 schema 段的模型侧前腿——空参数对全可选参数的工具能过
 * typebox 校验，不拦会静默执行）。
 *
 * 本锁走真协议腿（recovery-live-401.test.ts 同族回环基建——真传输非 mock，
 * mock 只停模型层纪律不破）：本地 node:http 服务器回放 Anthropic 形 SSE
 * （tool_use 块 + 截断的 input_json_delta），经宿主同款注入缝
 * （providerApiFace + createLlmRuntime + createStreamFn → 真 anthropic-messages
 * 适配器）组装终值。断言：
 *  - 终值消息的 toolCall 块 arguments 恒 `{}`、argumentsError 在场且含模型原文
 *    （上游诊断确实抵达宿主——宿主前腿的判据位成立）；
 *  - stopReason = toolUse（坏形实参不把整条消息打成 error 终值——仍是工具批
 *    形，由宿主前腿逐条拒）。
 * 上游若改形（不再携诊断 / 回到部分解析参数形），本锁先红——宿主前腿判据位
 * 须随之重审。
 */
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AssistantMessage, LlmContext, LlmTool, UserMessage } from '../contracts/index.js';
import { providerApiFace } from './provider-face.js';
import { createLlmRuntime } from './runtime.js';
import { createStreamFn } from './stream-fn.js';

// 经宿主 provider 聚合面解构（走聚合面 = 与宿主同版本 pi-ai 工厂族，防双实例）
const { createProvider, anthropicMessagesApi } = providerApiFace;

/* ---------------- 真应答服务器（回环——真协议腿） ---------------- */

/** 模型发出的坏形实参：截断的 JSON 对象文本（缺右引号与右花括号） */
const TRUNCATED_ARGS = '{"path": "src/t';

let server: Server;
let baseUrl = '';

/** Anthropic SSE 事件行（event: 名 + data: JSON 体 + 空行分隔——pi-ai 解析形） */
function sseEvent(name: string, payload: object): string {
  return `event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`;
}

beforeAll(async () => {
  server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(
      sseEvent('message_start', {
        type: 'message_start',
        message: {
          id: 'msg_malformed',
          type: 'message',
          role: 'assistant',
          model: 'probe-model',
          content: [],
          stop_reason: null,
          usage: { input_tokens: 3, output_tokens: 1 },
        },
      }),
    );
    // tool_use 块起始：input 恒 {}（Anthropic 形——实参经 input_json_delta 增量给）
    res.write(
      sseEvent('content_block_start', {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'tool_use', id: 'toolu_bad', name: 'ls', input: {} },
      }),
    );
    // 截断的实参增量——终态文本不是合法 JSON 对象
    res.write(
      sseEvent('content_block_delta', {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'input_json_delta', partial_json: TRUNCATED_ARGS },
      }),
    );
    res.write(sseEvent('content_block_stop', { type: 'content_block_stop', index: 0 }));
    res.write(
      sseEvent('message_delta', {
        type: 'message_delta',
        delta: { stop_reason: 'tool_use', stop_sequence: null },
        usage: { output_tokens: 5 },
      }),
    );
    res.write(sseEvent('message_stop', { type: 'message_stop' }));
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (addr === null || typeof addr === 'string') throw new Error('回环服务器地址形态异常');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/* ---------------- 真产品出口（baseUrl 注入缝） ---------------- */

/** 全可选参数的工具（宿主侧坏形前腿的风险形：空参数能过 schema 校验） */
const LS_TOOL: LlmTool = {
  name: 'ls',
  description: '列出目录内容',
  parameters: { type: 'object', properties: { path: { type: 'string' } } },
};

describe('模型侧坏形实参真协议腿（anthropic-messages 适配器 × 截断的 input_json_delta）', () => {
  it('终值 toolCall 块：arguments 恒 {} + argumentsError 在场且含模型原文；stopReason=toolUse', async () => {
    const provider = createProvider({
      id: 'malformed-live-test',
      name: 'malformed args live leg',
      baseUrl,
      auth: {
        apiKey: {
          name: 'test key',
          // 本腿不验钥值——只走真实钥解析位（applyAuth 全链）
          resolve: async () => ({ auth: { apiKey: 'sk-test-not-the-real-one' }, source: 'test fixture' }),
        },
      },
      models: [
        {
          id: 'probe-model',
          name: 'probe model',
          api: 'anthropic-messages',
          provider: 'malformed-live-test',
          baseUrl,
          reasoning: false,
          input: ['text'],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 100_000,
          maxTokens: 1024,
        },
      ],
      api: anthropicMessagesApi(),
    });
    const runtime = createLlmRuntime({ providers: [provider] });
    const streamFn = createStreamFn(runtime, { timeoutMs: 5_000 });
    const user: UserMessage = { role: 'user', content: '列目录', timestamp: 1 };
    const context: LlmContext = { systemPrompt: '测试', messages: [user], tools: [LS_TOOL] };

    const stream = await streamFn(context, { model: 'malformed-live-test/probe-model' });
    for await (const _event of stream) {
      // 消费到终值（事件面非本锁断言面）
    }
    const final = (await stream.result()) as AssistantMessage;

    expect(final.stopReason).toBe('toolUse');
    const block = final.content[0] as { type: string; arguments?: unknown; argumentsError?: string };
    expect(block.type).toBe('toolCall');
    expect(block.arguments).toEqual({}); // 上游不再给部分解析参数——恒空对象
    expect(typeof block.argumentsError).toBe('string');
    expect(block.argumentsError).toContain('src/t'); // 上游诊断含模型原文——宿主回执可转述
  });
});
