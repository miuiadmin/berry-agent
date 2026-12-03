/**
 * contracts/ui 契约形状锁（07 L406 R181 `UiInputOptions.initialText?` / 07 L220
 * R187 `UiSessionSummary.parentId?`——两可选位：缺席零行为变，类型面可辨）。
 */
import { describe, expect, it } from 'vitest';

import type { UiInputOptions, UiSessionSummary } from './ui.js';

describe('contracts/ui 可选位形状锁（R181 / R187）', () => {
  it('UiInputOptions.initialText? 可选——在场携串、缺席不携键（TUI 应答车预填消费位）', () => {
    const bare: UiInputOptions = {};
    const prefilled: UiInputOptions = { initialText: '现名' };
    expect(bare.initialText).toBeUndefined();
    expect('initialText' in bare).toBe(false);
    expect(prefilled.initialText).toBe('现名');
  });

  it('UiSessionSummary.parentId? 可选——分叉会话行后缀数据位（origin fork 且 parentId 在场才画）', () => {
    const bare: UiSessionSummary = { id: 's', updatedAt: 1, active: false };
    const forked: UiSessionSummary = { id: 's', updatedAt: 1, active: false, origin: 'fork', parentId: 'p' };
    expect(bare.parentId).toBeUndefined();
    expect(forked.parentId).toBe('p');
  });
});
