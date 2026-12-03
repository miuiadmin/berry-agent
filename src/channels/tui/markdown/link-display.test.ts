/**
 * 进程级一次解析槽回归锁（2026-12-03 R105 ①——07 篇 L274 3c 规范先行「终端分档是探测非
 * 开关：进程级一次探测、流式／定稿／回看器三路同注禁中途翻」；首轮独立冷读乙路 F7 补锁——
 * 首写定格守卫此前无单测锁，移除守卫的突变存活）。
 *
 * 槽是模块级状态：每例经 `vi.resetModules()` 取全新模块实例（静态 import 早于重置绑定，
 * 本文件其余用例零受扰）。
 */
import { describe, expect, it, vi } from 'vitest';

/** 全新模块实例（模块级槽复位——首写定格语义的可重复观测面） */
async function freshSlot(): Promise<typeof import('./link-display.js')> {
  vi.resetModules();
  return import('./link-display.js');
}

describe('R105 进程级一次解析槽（07 篇 L274 ①「三路同注禁中途翻」）', () => {
  it('未配置 = LabelOnly 确定性缺省；首写定格生效（档位 + cwd 闭包现读）', async () => {
    const slot = await freshSlot();
    expect(slot.processLinkContext()).toEqual({ linkDisplay: 'label-only' });
    let current = '/ws/a';
    expect(slot.configureProcessLinkContext('with-destination', () => current)).toBe(true);
    expect(slot.processLinkContext()).toEqual({ linkDisplay: 'with-destination', cwd: '/ws/a' });
    // cwd 闭包是现读非冻结（聚焦会话工作区根随槽注入——每次构造 doc 取当下值）
    current = '/ws/b';
    expect(slot.processLinkContext()).toEqual({ linkDisplay: 'with-destination', cwd: '/ws/b' });
  });

  it('异值拒写返 false：档位与 cwd 闭包都不更新（禁中途翻——流式判稳须恒在同一进程级常量下）', async () => {
    const slot = await freshSlot();
    expect(slot.configureProcessLinkContext('label-only', () => '/first')).toBe(true);
    expect(slot.configureProcessLinkContext('with-destination', () => '/second')).toBe(false);
    // 档位不翻、cwd 闭包亦不更新（拒写早返在闭包赋值前——拒绝即整体拒绝）
    expect(slot.processLinkContext()).toEqual({ linkDisplay: 'label-only', cwd: '/first' });
    // 未携 cwd 闭包的异值调用同样拒写
    expect(slot.configureProcessLinkContext('with-destination')).toBe(false);
    expect(slot.processLinkContext()).toEqual({ linkDisplay: 'label-only', cwd: '/first' });
  });

  it('同值幂等：返 true、可更新 cwd 闭包（同进程再起跑沿首次档位）', async () => {
    const slot = await freshSlot();
    expect(slot.configureProcessLinkContext('with-destination')).toBe(true);
    expect(slot.processLinkContext()).toEqual({ linkDisplay: 'with-destination' }); // 未注入闭包 = 无 cwd
    expect(slot.configureProcessLinkContext('with-destination', () => '/w/one')).toBe(true);
    expect(slot.processLinkContext()).toEqual({ linkDisplay: 'with-destination', cwd: '/w/one' });
    expect(slot.configureProcessLinkContext('with-destination', () => '/w/two')).toBe(true);
    expect(slot.processLinkContext()).toEqual({ linkDisplay: 'with-destination', cwd: '/w/two' });
    // 未携闭包的同值调用不清既有闭包
    expect(slot.configureProcessLinkContext('with-destination')).toBe(true);
    expect(slot.processLinkContext()).toEqual({ linkDisplay: 'with-destination', cwd: '/w/two' });
  });
});
