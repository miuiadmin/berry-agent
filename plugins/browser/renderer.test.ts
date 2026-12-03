/**
 * browser 插件工具渲染器测试（R120——07 §4.1 L196：browser 动作化文案经
 * renderCall / renderResult 承载，navigate 声明 face `{ verb: '打开', targetArg: 'url' }`）。
 */
import { describe, expect, it } from 'vitest';
import { createBrowserRenderers } from './renderer.js';

describe('createBrowserRenderers（R120 browser 活动卡动作化文案）', () => {
  it('navigate：声明 face `{ verb: "打开", targetArg: "url" }` + renderCall 出「正在打开 <url>」+ renderResult 摘要', () => {
    const renderers = createBrowserRenderers();
    const nav = renderers.get('navigate')!;
    expect(nav).toBeDefined();
    expect(nav.face).toEqual({ verb: '打开', targetArg: 'url' });
    const callLines = nav.renderCall!({
      toolCallId: 'tc1',
      toolName: 'navigate',
      arguments: { url: 'https://example.com/app' },
    });
    expect(callLines[0]!.map((s) => s.text).join('')).toBe('• 正在打开 https://example.com/app');
    const resLines = nav.renderResult!({
      toolCallId: 'tc1',
      toolName: 'navigate',
      arguments: { url: 'https://example.com/app' },
      content: [{ type: 'text', text: '已导航到 https://example.com/app' }],
      isError: false,
      aborted: false,
    });
    expect(resLines).not.toBeNull();
    expect(resLines![0]!.map((s) => s.text).join('')).toContain('已导航到 https://example.com/app');
  });

  it('click / type / press 等交互工具提供在飞动作文案，失败或中止返回 null 让位宿主', () => {
    const renderers = createBrowserRenderers();
    const click = renderers.get('click')!;
    expect(
      click.renderCall!({ toolCallId: 'c1', toolName: 'click', arguments: { ref: '@e1' } })[0]!
        .map((s) => s.text)
        .join(''),
    ).toContain('@e1');
    expect(
      click.renderResult!({
        toolCallId: 'c1',
        toolName: 'click',
        arguments: { ref: '@e1' },
        content: [{ type: 'text', text: 'boom' }],
        isError: true,
        aborted: false,
      }),
    ).toBeNull();
    const nav = renderers.get('navigate')!;
    expect(
      nav.renderResult!({
        toolCallId: 'n1',
        toolName: 'navigate',
        arguments: { url: 'https://example.com' },
        content: [{ type: 'text', text: 'err' }],
        isError: true,
        aborted: false,
      }),
    ).toBeNull();
  });
});
