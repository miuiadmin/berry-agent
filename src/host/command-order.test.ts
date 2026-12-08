/**
 * host/command-order 单测（R47——命令呈现序表单源 PRESENTATION_ORDER + Exact 档置顶）。
 */
import { describe, expect, it } from 'vitest';
import { mergeCommandItems, PRESENTATION_ORDER, sortCommandsByPresentationOrder } from './command-order.js';

describe('PRESENTATION_ORDER 与 mergeCommandItems（R47）', () => {
  it('PRESENTATION_ORDER 首位恒为 model，按呈现序重排且表外插件命令按注册序殿后', () => {
    expect(PRESENTATION_ORDER[0]).toBe('model');
    const sorted = sortCommandsByPresentationOrder([
      { name: 'z-custom' },
      { name: 'help' },
      { name: 'model' },
      { name: 'a-custom' },
      { name: 'permissions' },
    ]);
    expect(sorted.map((c) => c.name)).toEqual(['model', 'permissions', 'help', 'z-custom', 'a-custom']);
  });

  it('mergeCommandItems 空查询保呈现序且滤除 hidden；非空查询 Exact 置顶于前缀与子序列前', () => {
    const entries = [
      { name: 'exit-now', description: '立即退' },
      { name: 'help', description: '帮助' },
      { name: 'model', description: '选模型' },
      { name: 'exit', description: '退出' },
      { name: 'skill:demo', description: '技能', hidden: true },
    ];
    // 空查询：/model 首位、hidden 滤除
    const empty = mergeCommandItems(entries, '');
    expect(empty.map((i) => i.label)).toEqual(['/model', '/exit', '/help', '/exit-now']);
    // query = 'exit'：Exact (/exit) 压过前缀 (/exit-now)
    const exact = mergeCommandItems(entries, 'exit');
    expect(exact.map((i) => i.label)).toEqual(['/exit', '/exit-now']);
  });

  it('PRESENTATION_ORDER 包含 tui，且紧邻位于 memory-export 之后、diff 之前（屏幕模型 B10 第二笔）', () => {
    const memExportIdx = PRESENTATION_ORDER.indexOf('memory-export');
    const tuiIdx = PRESENTATION_ORDER.indexOf('tui');
    const diffIdx = PRESENTATION_ORDER.indexOf('diff');
    expect(memExportIdx).toBeGreaterThanOrEqual(0);
    expect(tuiIdx).toBe(memExportIdx + 1);
    expect(diffIdx).toBe(tuiIdx + 1);
  });
});
