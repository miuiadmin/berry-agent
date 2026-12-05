/**
 * context_usage.usedTokens 与判阈供笔同源锁（04 §2 E-4 批；05 §2.1 阈值段 2026-12-05
 * 批注【批 A·①】——「判阈 / 呈现 / 估算三面同分子同分母」的呈现侧装配落点）。
 *
 * 上下文槽的已用值（context_usage.usedTokens）与自动压缩判阈的比较量必须出自
 * 同一纯函数（契约面 `inWindowTokensOf`——四桶全和）——用户看到多少就是判阈
 * 看到多少。两道锁：
 *  - 同值锁：多形用量下事件读数 === 契约面函数值；
 *  - 源级引用锁：构造位源码调用该函数（防回退成手写四加——结构锁，动态读源）。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { inWindowTokensOf } from '../contracts/index.js';
import type { AssistantMessage } from '../contracts/index.js';
import { contextUsageEventOf } from './stream.js';
import type { AgentLoopConfig } from './types.js';

const assistantOf = (usage: unknown): AssistantMessage =>
  ({
    role: 'assistant',
    content: [{ type: 'text', text: '答' }],
    usage,
    stopReason: 'stop',
    timestamp: 1,
  }) as unknown as AssistantMessage;

const CONFIG = { model: 'm', contextWindowOf: () => 128_000 } as unknown as AgentLoopConfig;

describe('context_usage.usedTokens 与判阈供笔同源（契约面 inWindowTokensOf）', () => {
  it('同值锁：缓存命中 / 写缓存 / 缺桶坏形 / 全零各形——事件读数恒等于契约面函数值', () => {
    const shapes: unknown[] = [
      { input: 5_000, output: 500, cacheRead: 95_000, cacheWrite: 0, totalTokens: 100_500 },
      { input: 0, output: 0, cacheRead: 130_000, cacheWrite: 0, totalTokens: 130_000 },
      { input: 97_000, output: 500, cacheRead: 1_000, cacheWrite: 2_000, totalTokens: 100_500 },
      { input: 500 }, // 缺桶（供应商适配器坏形）
      { input: 500, output: 3, cacheRead: 'x' }, // 坏形桶
      { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 }, // 全零
    ];
    for (const usage of shapes) {
      const event = contextUsageEventOf(assistantOf(usage), CONFIG) as { usedTokens?: number; maxTokens?: number };
      const expected = inWindowTokensOf(usage as never);
      if (expected > 0) expect(event.usedTokens, `用量形 ${JSON.stringify(usage)}`).toBe(expected);
      else expect(event).not.toHaveProperty('usedTokens'); // 零账 = 字段缺席（缺席即未知）
      expect(event.maxTokens).toBe(128_000); // 窗口 = 目录点查闭包现取（与判阈供笔同一闭包）
    }
  });

  it('源级引用锁：构造位调用契约面纯函数（防回退成手写四加）', () => {
    const source = readFileSync(fileURLToPath(new URL('./stream.ts', import.meta.url)), 'utf8');
    expect(source).toContain('inWindowTokensOf(assistant.usage)');
    expect(source).not.toMatch(/usage\.input\s*\?\?\s*0\s*\)\s*\+/u); // 手写逐桶相加的旧形不得复现
    // 判阈供笔位同样经契约面函数求和（compaction 服务侧）
    const service = readFileSync(fileURLToPath(new URL('../compaction/service.ts', import.meta.url)), 'utf8');
    expect(service).toContain('inWindowTokensOf(usage)');
    expect(service).not.toMatch(/usage\?\.input\s*\?\?\s*null/u); // 「只比 input 单桶」的旧供笔形不得复现
  });
});
