/**
 * web 插件工具渲染器测试（R120——07 §4.1 L196：fetch 动作化文案经 renderCall /
 * renderResult 承载；`fetch→抓取` 名面映射不采——face 位不声明，V-0 注⑤ 英文直呈兜底维持）。
 */
import { describe, expect, it } from 'vitest';
import { createFetchRenderer } from './renderer.js';

describe('createFetchRenderer（R120 web 活动卡动作化文案）', () => {
  it('不声明 face（V-0 注⑤ 英文直呈兜底维持）；renderCall 在飞期出「• 正在抓取 <url>」', () => {
    const renderer = createFetchRenderer();
    expect(renderer.face).toBeUndefined();
    const lines = renderer.renderCall!({
      toolCallId: 'tc1',
      toolName: 'fetch',
      arguments: { url: 'https://example.com/docs' },
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]!.map((s) => s.text).join('')).toBe('• 正在抓取 https://example.com/docs');
    expect(lines[0]!.at(-1)!.tone).toBe('accent'); // 目标 URL accent 强调（R120 动作化文案）
  });

  it('renderResult 产出「已抓取 <最终 URL> · <状态码>」+ 标题／首行摘要（修前 JSON／原始头直倒）', () => {
    const renderer = createFetchRenderer();
    const raw = [
      'URL: https://example.com/guide',
      'Status: 200',
      'Content-Type: text/html',
      'Bytes: 420',
      '',
      '---',
      '',
      '<html><head><title>快速上手指南</title></head><body>正文</body></html>',
    ].join('\n');
    const lines = renderer.renderResult!({
      toolCallId: 'tc1',
      toolName: 'fetch',
      arguments: { url: 'https://example.com/guide' },
      content: [{ type: 'text', text: raw }],
      isError: false,
      aborted: false,
    });
    expect(lines).not.toBeNull();
    const text = lines!.map((line) => line.map((s) => s.text).join(''));
    expect(text[0]).toBe('  └ 已抓取 https://example.com/guide · 200');
    expect(text[1]).toContain('example.com');
    expect(text[1]).toContain('快速上手指南');
  });

  it('失败或中止时 renderResult 返回 null 让位宿主（终态与中止分档仍归宿主裁决）', () => {
    const renderer = createFetchRenderer();
    expect(
      renderer.renderResult!({
        toolCallId: 'tc1',
        toolName: 'fetch',
        arguments: { url: 'https://example.com' },
        content: [{ type: 'text', text: 'err' }],
        isError: true,
        aborted: false,
      }),
    ).toBeNull();
    expect(
      renderer.renderResult!({
        toolCallId: 'tc2',
        toolName: 'fetch',
        arguments: { url: 'https://example.com' },
        content: [],
        isError: false,
        aborted: true,
      }),
    ).toBeNull();
  });
});
