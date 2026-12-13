/**
 * 流式节拍件·轨道 A 覆盖采样位纯逻辑锁（07 §4.1 L220 流式节拍律批①——2026-12-13）。
 *
 * 覆盖：领沿生效并起窗 / 窗内覆盖暂存（后到覆盖先到）/ 窗满冲出（未到期零产出、
 * 到期恰一次）/ 冲出值与在屏值全等静默跳过 / 冲出后自冲出拍重起窗（至多每窗一换）/
 * 到期无暂存关窗（下一值重新领沿）/ 到期后 tick 前到达的值仍入暂存由 tick 冲出 /
 * 复位后下一值领沿（在屏值账同清——同值再现亦领沿）/ 直通全直出且等值零产出 /
 * 参数表单源（三窗设计初值 + 冻结）。数字假时钟（now 全经入参——零真实 sleep）。
 */
import { describe, expect, it } from 'vitest';
import { OverlaySampler, STREAM_PACING_PARAMS, type StreamPacingParams } from './stream-pacer.js';

const WINDOW = 300;
const sampler = (passthrough = false, windowMs = WINDOW): OverlaySampler<string> =>
  new OverlaySampler<string>({ windowMs, passthrough });

describe('OverlaySampler——最小驻留窗覆盖采样（三位同构：offer / due / reset）', () => {
  it('领沿生效并起窗：t=0 offer A 即产出；窗内 t=100 offer B 只入暂存；t=299 due 无产出；t=300 due 冲出 B', () => {
    const s = sampler();
    expect(s.offer('A', 0)).toEqual({ value: 'A' });
    expect(s.offer('B', 100)).toBeNull();
    expect(s.due(299)).toBeNull();
    expect(s.due(300)).toEqual({ value: 'B' });
  });

  it('窗满冲出恰一次：冲出后再 due 零产出（暂存槽已清）', () => {
    const s = sampler();
    s.offer('A', 0);
    s.offer('B', 100);
    expect(s.due(300)).toEqual({ value: 'B' });
    expect(s.due(301)).toBeNull();
    expect(s.due(400)).toBeNull();
  });

  it('覆盖暂存不丢最新：窗内 A→B→C 逐个覆盖，冲出取最末值 C', () => {
    const s = sampler();
    s.offer('A', 0);
    expect(s.offer('B', 50)).toBeNull();
    expect(s.offer('C', 150)).toBeNull();
    expect(s.due(300)).toEqual({ value: 'C' });
  });

  it('等值静默跳过：窗内暂存值与在屏值全等 → 到期零产出', () => {
    const s = sampler();
    s.offer('A', 0);
    expect(s.offer('A', 100)).toBeNull(); // 与在屏值等——入暂存（防陈旧暂存残留）
    expect(s.due(300)).toBeNull();
    // 先暂存 B 再回到 A（最末值与在屏值等）：陈旧暂存 B 不得冲出
    const t = sampler();
    t.offer('A', 0);
    t.offer('B', 50);
    t.offer('A', 150);
    expect(t.due(300)).toBeNull();
  });

  it('冲出后自冲出拍重起窗：B 于 t=300 上屏 → t=400 的 C 入暂存、t=599 未到期、t=600 冲出（至多每窗一换）', () => {
    const s = sampler();
    s.offer('A', 0);
    s.offer('B', 100);
    s.due(300);
    expect(s.offer('C', 400)).toBeNull();
    expect(s.due(599)).toBeNull();
    expect(s.due(600)).toEqual({ value: 'C' });
  });

  it('到期无暂存即关窗：在屏值已驻留满窗 → 其后到达的新值重新领沿即刻生效', () => {
    const s = sampler();
    s.offer('A', 0);
    expect(s.due(300)).toBeNull(); // 到期、无暂存——关窗
    expect(s.offer('B', 310)).toEqual({ value: 'B' });
  });

  it('到期后 tick 前到达的值仍入暂存、由 tick 冲出（offer 不越权冲出——冲出恒在 tick 位）', () => {
    const s = sampler();
    s.offer('A', 0);
    expect(s.offer('B', 305)).toBeNull(); // 窗已满但 tick 未到——入暂存
    expect(s.due(332)).toEqual({ value: 'B' });
  });

  it('无窗等值 offer 零产出且不起窗：其后异值即刻领沿', () => {
    const s = sampler();
    s.offer('A', 0);
    s.due(300); // 关窗
    expect(s.offer('A', 310)).toBeNull(); // 等值——在屏已是 A
    expect(s.offer('B', 320)).toEqual({ value: 'B' }); // 未起窗——B 即刻领沿
  });

  it('reset 全清：暂存槽作废、窗复位、在屏值账同清——下一值重新领沿（同值再现亦领沿）', () => {
    const s = sampler();
    s.offer('A', 0);
    s.offer('B', 100);
    s.reset();
    expect(s.due(300)).toBeNull(); // 旧暂存 B 不冲出
    expect(s.offer('A', 110)).toEqual({ value: 'A' }); // 同值再现——领沿（换块清头后的首个活头）
    expect(s.offer('C', 200)).toBeNull(); // 新窗 [110, 410)
    expect(s.due(409)).toBeNull();
    expect(s.due(410)).toEqual({ value: 'C' });
  });

  it('未起窗 due 恒零产出（零开销早退位）', () => {
    const s = sampler();
    expect(s.due(0)).toBeNull();
    expect(s.due(10_000)).toBeNull();
    s.reset();
    expect(s.due(10_001)).toBeNull();
  });

  it('窗长入参注入：windowMs=500 时 t=499 未到期、t=500 冲出', () => {
    const s = sampler(false, 500);
    s.offer('A', 0);
    s.offer('B', 100);
    expect(s.due(499)).toBeNull();
    expect(s.due(500)).toEqual({ value: 'B' });
  });

  it('等值判注入：结构化值按自定义判据比较（计数缓存项——字段全等即等值）', () => {
    type Count = { readonly turn: string; readonly context: string };
    const s = new OverlaySampler<Count>({
      windowMs: WINDOW,
      passthrough: false,
      equals: (a, b) => a.turn === b.turn && a.context === b.context,
    });
    expect(s.offer({ turn: '本轮 1', context: '上下文 1K' }, 0)).toEqual({
      value: { turn: '本轮 1', context: '上下文 1K' },
    });
    expect(s.offer({ turn: '本轮 1', context: '上下文 1K' }, 100)).toBeNull(); // 异引用同值
    expect(s.due(300)).toBeNull(); // 等值——零产出且关窗
    expect(s.offer({ turn: '本轮 2', context: '上下文 1K' }, 350)).toEqual({
      value: { turn: '本轮 2', context: '上下文 1K' },
    }); // 关窗后领沿并起窗 [350, 650)
    expect(s.offer({ turn: '本轮 3', context: '上下文 1K' }, 400)).toBeNull();
    expect(s.due(649)).toBeNull();
    expect(s.due(650)).toEqual({ value: { turn: '本轮 3', context: '上下文 1K' } });
  });

  it('直通（passthrough）：offer 即生效零缓存——due 恒零产出、窗恒不起（等值仍零产出）', () => {
    const s = sampler(true);
    expect(s.offer('A', 0)).toEqual({ value: 'A' });
    expect(s.offer('B', 1)).toEqual({ value: 'B' }); // 无窗——逐值直出
    expect(s.offer('C', 2)).toEqual({ value: 'C' });
    expect(s.offer('C', 3)).toBeNull(); // 等值零产出（在屏已是 C）
    expect(s.due(1_000)).toBeNull();
    s.reset();
    expect(s.offer('C', 1_001)).toEqual({ value: 'C' }); // 复位后在屏值账清——同值亦直出
  });
});

describe('节拍参数表（码面单源——律入规范、数值住常量）', () => {
  it('设计初值：活头最小驻留 300 / 折叠标签复用同值 300 / 计数显示缓存窗 300（规范区间 250–500）', () => {
    const params: StreamPacingParams = STREAM_PACING_PARAMS;
    expect(params.headMinDwellMs).toBe(300);
    expect(params.labelMinDwellMs).toBe(params.headMinDwellMs); // 折叠标签复用最小驻留窗同值
    expect(params.countDisplayWindowMs).toBeGreaterThanOrEqual(250);
    expect(params.countDisplayWindowMs).toBeLessThanOrEqual(500);
  });

  it('参数表冻结（单源定值——运行期不可改写）', () => {
    expect(Object.isFrozen(STREAM_PACING_PARAMS)).toBe(true);
  });
});
