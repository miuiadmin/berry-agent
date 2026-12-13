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
import type { AgentMessage } from '../../../contracts/index.js';
import {
  OverlaySampler,
  STREAM_PACING_PARAMS,
  StreamPacer,
  sliceTailByBudget,
  type StreamPacingParams,
} from './stream-pacer.js';

function assistantPartial(
  blocks: Array<{ type: 'thinking'; thinking: string } | { type: 'text'; text: string }>,
): AgentMessage {
  return {
    role: 'assistant',
    content: blocks,
    api: 'anthropic-messages',
    provider: 'test',
    model: 'test',
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
    stopReason: 'stop',
    timestamp: 0,
  } as AgentMessage;
}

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

  it('轨道 B 设计初值：拍长 32 / 基线 1 行 / 游标 8–12 / 加速 12·300·2..12 / 严重 64·800·24 / 冷却 250 / 短收尾 200', () => {
    const p: StreamPacingParams = STREAM_PACING_PARAMS;
    expect(p.tickIntervalMs).toBe(32);
    expect(p.baselineLinesPerTick).toBe(1);
    expect(p.cursorBaselineCols).toBeGreaterThanOrEqual(8);
    expect(p.cursorBaselineCols).toBeLessThanOrEqual(12);
    expect(p.catchUpBacklogLines).toBe(12);
    expect(p.catchUpWaitMs).toBe(300);
    expect(p.catchUpDivisor).toBe(8);
    expect(p.catchUpMinFactor).toBe(2);
    expect(p.catchUpMaxFactor).toBe(12);
    expect(p.severeBacklogLines).toBe(64);
    expect(p.severeWaitMs).toBe(800);
    expect(p.severeMaxFactor).toBe(24);
    expect(p.cooldownMs).toBe(250);
    expect(p.tailDrainMaxMs).toBe(200);
  });
});

describe('sliceTailByBudget——未闭合尾行游标切分（字素簇 + 空白词界 + 单字素保底）', () => {
  it('英文空白词界截断：预算落于词中时退至前一空白词界，不切碎词', () => {
    const res = sliceTailByBudget('hello world foo', 10);
    expect(res.slice).toBe('hello ');
    expect(res.rest).toBe('world foo');
    expect(res.complete).toBe(false);
  });

  it('超预算不可切长英文词：无空白词界时取预算内最大字素前缀', () => {
    const res = sliceTailByBudget('supercalifragilistic', 10);
    expect(res.slice).toBe('supercalif');
    expect(res.rest).toBe('ragilistic');
    expect(res.complete).toBe(false);
  });

  it('CJK 双宽字绝不切碎：10 列预算恰取 5 个汉字；奇数预算 5 列取 2 个汉字（4 列）', () => {
    const r10 = sliceTailByBudget('人工智能时代自动化代理', 10);
    expect(r10.slice).toBe('人工智能时');
    expect(r10.rest).toBe('代自动化代理');
    const r5 = sliceTailByBudget('人工智能', 5);
    expect(r5.slice).toBe('人工');
    expect(r5.rest).toBe('智能');
  });

  it('Emoji ZWJ 组合字素簇完整不撕裂：逐拍推进始终整簇出列且拼合逐字相等', () => {
    const family = '👨‍👩‍👧‍👦';
    const text = `${family}${family}${family}完成`;
    let rest = text;
    let rebuilt = '';
    while (rest !== '') {
      const step = sliceTailByBudget(rest, 3);
      expect(step.slice.length).toBeGreaterThan(0);
      // 每一步均不可出现孤立 ZWJ 或半个代理对
      expect(step.slice.startsWith('‍')).toBe(false);
      expect(step.slice.endsWith('‍')).toBe(false);
      rebuilt += step.slice;
      rest = step.rest;
    }
    expect(rebuilt).toBe(text);
  });

  it('极窄预算保底前进至少 1 个完整字素簇（单双宽字 / 单 ZWJ 簇在预算 1 时不死循环）', () => {
    const cjk = sliceTailByBudget('中文本', 1);
    expect(cjk.slice).toBe('中');
    expect(cjk.rest).toBe('文本');
    const zwj = sliceTailByBudget('👨‍👩‍👧‍👦后', 1);
    expect(zwj.slice).toBe('👨‍👩‍👧‍👦');
    expect(zwj.rest).toBe('后');
  });

  it('行内强调定界符 ** / *** 不从中间劈裂（无空白词界且可安全回退时退至定界符前）', () => {
    const r = sliceTailByBudget('abc**bold**', 4);
    expect(r.slice).toBe('abc');
    expect(r.rest).toBe('**bold**');
    // 空白词界优先把整个 **标题** 留在下一拍
    const r2 = sliceTailByBudget('请查看 **重要标题** 尾', 10);
    expect(r2.slice).toBe('请查看 ');
    expect(r2.rest).toBe('**重要标题** 尾');
  });
});

describe('StreamPacer——轨道 B 节拍件（快慢判定 / 比例加速与冷却 / 源序多块 / 展开折叠翻转 / 短收尾）', () => {
  const mkPacer = (passthrough = false, overrides: Partial<StreamPacingParams> = {}): StreamPacer =>
    new StreamPacer({ passthrough, params: { ...STREAM_PACING_PARAMS, ...overrides } });

  it('慢流直出：首次与间隔 ≥ 32 ms 且新增 ≤ 1 拍预算时当拍直出零延迟', () => {
    const p = mkPacer();
    const s0 = p.ingest(assistantPartial([{ type: 'text', text: '你好' }]), false, 0);
    expect(s0.text).toBe('你好');
    expect(s0.releasedChanged).toBe(true);
    expect(p.hasBacklog).toBe(false);

    const s1 = p.ingest(assistantPartial([{ type: 'text', text: '你好世界\n' }]), false, 200);
    expect(s1.text).toBe('你好世界\n');
    expect(p.hasBacklog).toBe(false);
  });

  it('义务 #8：慢流单 chunk 恰跨 \\n（1 完整行 + 少量未闭合尾行）放行 1 完整行、尾行留待下一拍', () => {
    const p = mkPacer();
    const s0 = p.ingest(assistantPartial([{ type: 'text', text: '第一行\n尾' }]), false, 0);
    expect(s0.text).toBe('第一行\n');
    expect(p.hasBacklog).toBe(true);

    const s1 = p.tick(false, 32);
    expect(s1.text).toBe('第一行\n尾');
    expect(p.hasBacklog).toBe(false);
  });

  it('快流匀速：多完整行一次到达不直出，按基线每拍 1 行放行；游标中途收 \\n 并入完整行收口字节全等', () => {
    const p = mkPacer();
    const s0 = p.ingest(assistantPartial([{ type: 'text', text: 'L1\nL2\nL3\n' }]), false, 0);
    expect(s0.text).toBe(''); // 3 行 > 1 拍预算——入队
    expect(p.hasBacklog).toBe(true);
    expect(p.tick(false, 32).text).toBe('L1\n');
    expect(p.tick(false, 64).text).toBe('L1\nL2\n');
    expect(p.tick(false, 96).text).toBe('L1\nL2\nL3\n');
    expect(p.hasBacklog).toBe(false);

    // 游标中途收到 \n 闭合该行：剩余片段并入完整行收口，逐字无损
    const p2 = mkPacer();
    const longLine = '人工智能时代自动化代理持续稳定运行';
    p2.ingest(assistantPartial([{ type: 'text', text: longLine }]), false, 0);
    const step1 = p2.tick(false, 32);
    expect(step1.text).toBe('人工智能时'); // 10 列
    p2.ingest(assistantPartial([{ type: 'text', text: `${longLine}\n次行\n` }]), false, 40);
    const step2 = p2.tick(false, 64);
    expect(step2.text).toBe(`${longLine}\n`); // 剩余片段并入完整行一次收口
    const step3 = p2.tick(false, 96);
    expect(step3.text).toBe(`${longLine}\n次行\n`);
    expect(p2.hasBacklog).toBe(false);
  });

  it('比例加速门边界（11 vs 12 行；299 vs 300 ms；63 vs 64 行；799 vs 800 ms；倍率 2–12 / 24 钳制）', () => {
    const makeLines = (n: number): string => Array.from({ length: n }, (_, i) => `L${i + 1}\n`).join('');

    // 11 行、299 ms → 不加速（1 行/拍）
    const p11 = mkPacer();
    p11.ingest(assistantPartial([{ type: 'text', text: makeLines(11) }]), false, 0);
    expect(p11.tick(false, 299).text.split('\n').length - 1).toBe(1);

    // 12 行、0 ms → 常规加速：ceil(12/8)=2 行
    const p12 = mkPacer();
    p12.ingest(assistantPartial([{ type: 'text', text: makeLines(12) }]), false, 0);
    expect(p12.tick(false, 32).text.split('\n').length - 1).toBe(2);

    // 3 行、300 ms → 龄门触发常规加速，下限钳 2 行
    const pAge = mkPacer();
    pAge.ingest(assistantPartial([{ type: 'text', text: makeLines(3) }]), false, 0);
    expect(pAge.tick(false, 300).text.split('\n').length - 1).toBe(2);

    // 63 行、799 ms → 常规加速（ceil(63/8)=8；若 120 行仍仅在常规门？120 >= 64 会触发严重门）
    const p63 = mkPacer();
    p63.ingest(assistantPartial([{ type: 'text', text: makeLines(63) }]), false, 0);
    expect(p63.tick(false, 799).text.split('\n').length - 1).toBe(8);

    // 200 行 → 严重积压门，上限钳 24 行
    const p200 = mkPacer();
    p200.ingest(assistantPartial([{ type: 'text', text: makeLines(200) }]), false, 0);
    expect(p200.tick(false, 32).text.split('\n').length - 1).toBe(24);

    // 自定义小常规上限验证 63 行以内不会突破常规上限 12（96 行但把严重门调高到 128 → 钳 12）
    const pCap12 = mkPacer(false, { severeBacklogLines: 128 });
    pCap12.ingest(assistantPartial([{ type: 'text', text: makeLines(110) }]), false, 0);
    expect(pCap12.tick(false, 32).text.split('\n').length - 1).toBe(12);
    // 龄门 800 ms 放宽至 24
    const pCap24Age = mkPacer(false, { severeBacklogLines: 999 });
    pCap24Age.ingest(assistantPartial([{ type: 'text', text: makeLines(200) }]), false, 0);
    expect(pCap24Age.tick(false, 800).text.split('\n').length - 1).toBe(24);
  });

  it('游标态同比比例加速：等效积压行 ≥ 12 时列预算放大为 cursorBaselineCols × m', () => {
    const p = mkPacer();
    // 160 列纯 ASCII 不可切串 → 等效积压行 = ceil(160/10) = 16 ≥ 12 → m = ceil(16/8) = 2 → 列预算 20
    const s = 'a'.repeat(160);
    p.ingest(assistantPartial([{ type: 'text', text: s }]), false, 0);
    const step = p.tick(false, 32);
    expect(step.text.length).toBe(20);
  });

  it('加速滞回与 250 ms 冷却：仅加速排空起冷却；冷却期挡常规门、放严重门、不挡队空慢流直出；基线排空不起冷却', () => {
    const makeLines = (n: number): string => Array.from({ length: n }, (_, i) => `L${i + 1}\n`).join('');

    // 1. 加速排空后起 250 ms 冷却
    const p = mkPacer();
    let acc = makeLines(12);
    p.ingest(assistantPartial([{ type: 'text', text: acc }]), false, 0);
    let t = 32;
    while (p.hasBacklog) {
      p.tick(false, t);
      t += 32;
    }
    const emptyAt = t - 32; // 最后一拍排空时刻

    // 冷却期内（emptyAt + 50 < emptyAt + 250）：先测队空慢流直出不受冷却阻塞
    acc += '慢流\n';
    const slowInCooldown = p.ingest(assistantPartial([{ type: 'text', text: acc }]), false, emptyAt + 50);
    expect(slowInCooldown.text).toBe(acc);
    expect(p.hasBacklog).toBe(false);

    // 冷却期内再入 12 行常规门 → 被冷却抑制，走基线 1 行/拍
    acc += makeLines(12);
    p.ingest(assistantPartial([{ type: 'text', text: acc }]), false, emptyAt + 60);
    const beforeLen = p.snapshot().text.length;
    const coolStep = p.tick(false, emptyAt + 100);
    expect(coolStep.text.slice(beforeLen).split('\n').length - 1).toBe(1);

    // 冷却期内堆至 64 行严重门 → 绕过冷却直接加速
    acc += makeLines(60);
    p.ingest(assistantPartial([{ type: 'text', text: acc }]), false, emptyAt + 110);
    const beforeSevere = p.snapshot().text.length;
    const severeStep = p.tick(false, emptyAt + 142);
    expect(severeStep.text.slice(beforeSevere).split('\n').length - 1).toBeGreaterThanOrEqual(8);

    // 2. 基线态自然排空不起冷却：排空后立即再入 12 行即刻触发常规加速
    const pBase = mkPacer();
    let baseAcc = makeLines(3);
    pBase.ingest(assistantPartial([{ type: 'text', text: baseAcc }]), false, 0);
    pBase.tick(false, 32);
    pBase.tick(false, 64);
    pBase.tick(false, 96);
    expect(pBase.hasBacklog).toBe(false);
    baseAcc += makeLines(12);
    pBase.ingest(assistantPartial([{ type: 'text', text: baseAcc }]), false, 110);
    const bLen = pBase.snapshot().text.length;
    const afterBase = pBase.tick(false, 142);
    expect(afterBase.text.slice(bLen).split('\n').length - 1).toBe(2);
  });

  it('义务 #4 & 源序队列：展开思考积压期上游已切正文，已放行面仍保思考相位不提前 settled，轮到正文时 settled 翻真且钟戳取上游时刻', () => {
    const p = mkPacer();
    // 展开态注入 3 行思考
    p.ingest(assistantPartial([{ type: 'thinking', thinking: '思1\n思2\n思3\n' }]), true, 10);
    // 第 1 拍放行 思1
    const s1 = p.tick(true, 42);
    expect(s1.thinking).toBe('思1\n');
    expect(s1.tailKind).toBe('thinking');
    expect(s1.thinkingSettled).toBe(false);

    // 上游 t=50 已切入正文（上游 settled 翻真于 t=50）
    const sIngest = p.ingest(
      assistantPartial([
        { type: 'thinking', thinking: '思1\n思2\n思3\n' },
        { type: 'text', text: '正1\n正2\n' },
      ]),
      true,
      50,
    );
    expect(sIngest.tailKind).toBe('thinking'); // 展开思考尚有积压，不提前翻相
    expect(sIngest.thinkingSettled).toBe(false); // 已放行面未 settled
    expect(sIngest.text).toBe('');

    // t=74 放 思2、t=106 放 思3（均未入正文）
    expect(p.tick(true, 74).thinkingSettled).toBe(false);
    expect(p.tick(true, 106).thinkingSettled).toBe(false);

    // t=138 放 正1 → 此时已放行面切入正文，thinkingSettled 翻真，但 thinkingSettledAt 为上游切换时刻 50！
    const sText = p.tick(true, 138);
    expect(sText.text).toBe('正1\n');
    expect(sText.tailKind).toBe('text');
    expect(sText.thinkingSettled).toBe(true);
    expect(sText.thinkingStartAt).toBe(10);
    expect(sText.thinkingSettledAt).toBe(50);
  });

  it('义务 #11 & #12：在途正文后的后继折叠思考块不越队、不喂标签；挂起期 false→true→false 清缓冲保留占位、待正文放完以折叠显现', () => {
    const p = mkPacer();
    // 1. 先入 3 行正文，第 1 拍放 1 行，余 2 行在途
    p.ingest(assistantPartial([{ type: 'text', text: '正1\n正2\n正3\n' }]), false, 0);
    p.tick(false, 32);
    expect(p.snapshot().text).toBe('正1\n');

    // 2. 上游交错追加后继折叠思考块 K2（此时 T1 在途）
    const sK2 = p.ingest(
      assistantPartial([
        { type: 'text', text: '正1\n正2\n正3\n' },
        { type: 'thinking', thinking: '后思A\n后思B\n' },
      ]),
      false,
      40,
    );
    expect(sK2.thinking).toBe(''); // 尚未轮到显现，不入 slot.thinking
    expect(sK2.enteredThinkingChanged).toBe(false); // 义务 #12：不喂轨道 A 折叠标签
    expect(sK2.tailKind).toBe('text');

    // 3. 挂起期 false → true（如 owned compact → detailed），随后上游再追加 后思C
    const sExp = p.onEffectiveThinkingExpandedChange(true, 45);
    expect(sExp.thinking).toBe(''); // 不越队插前
    p.ingest(
      assistantPartial([
        { type: 'text', text: '正1\n正2\n正3\n' },
        { type: 'thinking', thinking: '后思A\n后思B\n后思C\n' },
      ]),
      true,
      50,
    );
    expect(p.snapshot().thinking).toBe('');

    // 4. 义务 #11：挂起期再次 true → false，仅清弃其轨道 B 未放行体缓冲并保留源序占位（仍不入已放行面）
    const sFold = p.onEffectiveThinkingExpandedChange(false, 55);
    expect(sFold.thinking).toBe('');
    expect(sFold.tailKind).toBe('text');

    // 5. 放行完 正2、正3 后，K2 按源序轮到显现，以完整镜像入折叠面
    p.tick(false, 64); // 正2
    expect(p.snapshot().thinking).toBe('');
    const sDone = p.tick(false, 96); // 正3 放完，K2 同拍轮到
    expect(sDone.text).toBe('正1\n正2\n正3\n');
    expect(sDone.thinking).toBe('后思A\n后思B\n后思C\n');
    expect(sDone.tailKind).toBe('thinking');
    expect(sDone.enteredThinkingChanged).toBe(true);
  });

  it('[K1(折叠), T1(在途), K2(折叠)] 叠加 false→true：仅 K1 立即显现，K2 挂于 T1 之后轮到时整段显现回灌载荷、后续增量再走轨道 B', () => {
    const p = mkPacer();
    p.ingest(
      assistantPartial([
        { type: 'thinking', thinking: '前思1\n前思2\n' },
        { type: 'text', text: '正1\n正2\n' },
        { type: 'thinking', thinking: '后思1\n后思2\n' },
      ]),
      false,
      0,
    );
    // K1 已进入（折叠态完整镜像）；T1 2 行在途；K2 挂起
    expect(p.snapshot().thinking).toBe('前思1\n前思2\n');
    expect(p.snapshot().tailKind).toBe('thinking');

    // false → true：K1 已有完整镜像立即展开；K2 记回灌基线挂于 T1 后
    p.onEffectiveThinkingExpandedChange(true, 10);
    expect(p.snapshot().thinking).toBe('前思1\n前思2\n');

    // 挂起期给 K2 新增 后思3\n后思4\n（进轨道 B 队列）
    p.ingest(
      assistantPartial([
        { type: 'thinking', thinking: '前思1\n前思2\n' },
        { type: 'text', text: '正1\n正2\n' },
        { type: 'thinking', thinking: '后思1\n后思2\n后思3\n后思4\n' },
      ]),
      true,
      20,
    );
    expect(p.snapshot().thinking).toBe('前思1\n前思2\n');

    // 放 正1（32ms）、正2（64ms）→ 正2 放完后 K2 轮到，首份回灌基线 后思1\n后思2\n 整段显现，后思3/4 续走轨道 B
    p.tick(true, 32);
    expect(p.snapshot().text).toBe('正1\n');
    expect(p.snapshot().thinking).toBe('前思1\n前思2\n');

    const sT2 = p.tick(true, 64);
    expect(sT2.text).toBe('正1\n正2\n');
    expect(sT2.thinking).toBe('前思1\n前思2\n\n\n后思1\n后思2\n');
    expect(p.hasBacklog).toBe(true); // 后思3\n后思4\n 仍在轨道 B

    expect(p.tick(true, 96).thinking).toBe('前思1\n前思2\n\n\n后思1\n后思2\n后思3\n');
    expect(p.tick(true, 128).thinking).toBe('前思1\n前思2\n\n\n后思1\n后思2\n后思3\n后思4\n');
    expect(p.hasBacklog).toBe(false);
  });

  it('已进入展开思考块 true→false 清弃缓冲并解除对后继正文的阻塞；true→true 零清弃零停流', () => {
    const p = mkPacer();
    p.ingest(
      assistantPartial([
        { type: 'thinking', thinking: '思1\n思2\n思3\n思4\n' },
        { type: 'text', text: '正1\n正2\n' },
      ]),
      true,
      0,
    );
    p.tick(true, 32); // 仅放 思1
    expect(p.snapshot().thinking).toBe('思1\n');

    // true → true 零清弃
    p.onEffectiveThinkingExpandedChange(true, 40);
    expect(p.snapshot().thinking).toBe('思1\n');
    expect(p.hasBacklog).toBe(true);

    // true → false：清弃 K1 未放行体缓冲、K1 回归镜像完整值以保标签在场与事后展开，且解除对 T1 阻塞
    const sFold = p.onEffectiveThinkingExpandedChange(false, 45);
    expect(sFold.thinking).toBe('思1\n思2\n思3\n思4\n');
    const next = p.tick(false, 64);
    expect(next.text).toBe('正1\n'); // 立即放行正文
    expect(next.thinkingSettled).toBe(true);
  });

  it('镜像活头读数：mirroredThinkingOf 按已放行块下标实时读上游最新原文（不经轨道 B FIFO）', () => {
    const p = mkPacer();
    p.ingest(assistantPartial([{ type: 'thinking', thinking: '第一行\n第二行\n' }]), true, 0);
    p.tick(true, 32); // 放行第一行 → blockIndex 0 进入
    expect(p.snapshot().lastThinkingBlockIndex).toBe(0);

    // 上游在块 0 追加新标题行（仍在轨道 B 队列未放行）
    p.ingest(assistantPartial([{ type: 'thinking', thinking: '第一行\n第二行\n**最新标题**\n' }]), true, 40);
    expect(p.snapshot().thinking).toBe('第一行\n'); // 已放行面未动
    expect(p.mirroredThinkingOf(0)).toBe('第一行\n第二行\n**最新标题**\n'); // 镜像已含最新标题
  });

  it('终态 ≤ 200 ms 短收尾：均摊放行完整行 / 游标尾行，至迟 200 ms 终拍兜底全量排空零丢行', () => {
    const p = mkPacer();
    const full = Array.from({ length: 14 }, (_, i) => `行${i + 1}\n`).join('') + '末段尾行';
    const msg = assistantPartial([{ type: 'text', text: full }]);
    p.ingest(msg, false, 0);
    const started = p.beginTailDrain(msg, false, 10);
    expect(started.drained).toBe(false);
    expect(p.inTailDrain).toBe(true);

    let now = 10;
    let ticks = 0;
    let done = false;
    while (!done && ticks < 20) {
      now += 32;
      ticks += 1;
      const snap = p.tick(false, now);
      done = snap.tailDrainCompleted;
    }
    expect(done).toBe(true);
    expect(now - 10).toBeLessThanOrEqual(200 + 32); // 终拍不晚于 200ms 窗触达之拍
    expect(p.snapshot().text).toBe(full);
    expect(p.hasBacklog).toBe(false);
    expect(p.inTailDrain).toBe(false);

    // 仅存在未闭合尾行游标积压时的短收尾：按剩余显示列均摊放行且 200 ms 内收口零丢字
    const pTail = mkPacer();
    const longTail = '人工智能时代自动化运行代理持续推进绝不丢字也不撕裂汉字边界'.repeat(3);
    const tailMsg = assistantPartial([{ type: 'text', text: longTail }]);
    pTail.ingest(tailMsg, false, 0);
    expect(pTail.beginTailDrain(tailMsg, false, 10).drained).toBe(false);
    let tailNow = 10;
    let tailDone = false;
    let steps = 0;
    while (!tailDone && steps < 20) {
      tailNow += 32;
      steps += 1;
      tailDone = pTail.tick(false, tailNow).tailDrainCompleted;
    }
    expect(tailDone).toBe(true);
    expect(tailNow - 10).toBeLessThanOrEqual(200 + 32);
    expect(pTail.snapshot().text).toBe(longTail);
  });

  it('义务 #5 R134 ingestWhole：切回在飞会话首包数百行整包直出、零重放积压，后续新增照常节拍', () => {
    const p = mkPacer();
    const big = Array.from({ length: 120 }, (_, i) => `旧行${i + 1}\n`).join('');
    const s0 = p.ingestWhole(assistantPartial([{ type: 'text', text: big }]), false, 500);
    expect(s0.text).toBe(big);
    expect(p.hasBacklog).toBe(false);

    // 切回后紧接高速新增 3 行 → 走轨道 B 队列
    const s1 = p.ingest(assistantPartial([{ type: 'text', text: `${big}新1\n新2\n新3\n` }]), false, 502);
    expect(s1.text).toBe(big);
    expect(p.hasBacklog).toBe(true);
    expect(p.tick(false, 534).text).toBe(`${big}新1\n`);
  });

  it('直通模式（passthrough: true）：全链路零延迟直出、beginTailDrain 立即 drained', () => {
    const p = mkPacer(true);
    const full = Array.from({ length: 50 }, (_, i) => `L${i}\n`).join('') + '尾';
    const msg = assistantPartial([
      { type: 'thinking', thinking: '思1\n思2\n' },
      { type: 'text', text: full },
    ]);
    const s = p.ingest(msg, true, 0);
    expect(s.thinking).toBe('思1\n思2\n');
    expect(s.text).toBe(full);
    expect(s.thinkingSettled).toBe(true);
    expect(p.hasBacklog).toBe(false);
    expect(p.beginTailDrain(msg, true, 1).drained).toBe(true);
  });

  it('【冷读 r1 回归锁】展开加速中 true→false 清弃思考队列归空须复位 accelerated：后续小正文回基线 1 行/拍且不误起冷却', () => {
    const p = mkPacer();
    const thinkBurst = Array.from({ length: 15 }, (_, i) => `思${i + 1}\n`).join('');
    p.ingest(assistantPartial([{ type: 'thinking', thinking: thinkBurst }]), true, 0);
    // t=32：积压 15 行（≥ 12）命中常规加速门，放行 2 行，进入加速态
    const sAccel = p.tick(true, 32);
    expect(sAccel.thinking.split('\n').filter(Boolean).length).toBe(2);

    // t=40：切回折叠（true → false）清弃思考队列，整个 pacer 归空（!hasBacklog）
    p.onEffectiveThinkingExpandedChange(false, 40);
    expect(p.hasBacklog).toBe(false);

    // t=500：后续仅到达 3 行正文（远低于 12 行常规门且多行整块不走慢流直出）；
    // t=532（wait=32ms < 300ms）：须按基线放行 1 行（正1\n），绝不能因遗留 accelerated=true 放行 2 行
    p.ingest(
      assistantPartial([
        { type: 'thinking', thinking: thinkBurst },
        { type: 'text', text: '正1\n正2\n正3\n' },
      ]),
      false,
      500,
    );
    expect(p.snapshot().text).toBe('');
    const sBase1 = p.tick(false, 532);
    expect(sBase1.text).toBe('正1\n'); // 基线 1 行/拍
    const sBase2 = p.tick(false, 564);
    expect(sBase2.text).toBe('正1\n正2\n');
    const sBase3 = p.tick(false, 596);
    expect(sBase3.text).toBe('正1\n正2\n正3\n');
    expect(p.hasBacklog).toBe(false);

    // 紧接着 t=600（距 t=596 仅 4ms < 250ms）若误起冷却，12 行常规加速门会被拦截；
    // 未误起冷却则 t=632 须正常命中常规加速（放行 2 行）
    const nextBurst = Array.from({ length: 12 }, (_, i) => `续${i + 1}\n`).join('');
    p.ingest(
      assistantPartial([
        { type: 'thinking', thinking: thinkBurst },
        { type: 'text', text: `正1\n正2\n正3\n${nextBurst}` },
      ]),
      false,
      600,
    );
    const sNext = p.tick(false, 632);
    const addedCount = sNext.text.replace('正1\n正2\n正3\n', '').split('\n').filter(Boolean).length;
    expect(addedCount).toBe(2); // 正常命中常规加速（未被虚冷却拦截）
  });

  it('【冷读 r1 回归锁】多块纯尾行（thinking 尾 + text 尾 / 完整行）短收尾终拍 remainingTicks===1 兜底 ≤ 200 ms 收口', () => {
    // 场景 1：前块思考未闭合尾行 + 后块正文未闭合尾行
    const p1 = mkPacer();
    const kTail = 'A'.repeat(200);
    const tTail = 'B'.repeat(20);
    const msg1 = assistantPartial([
      { type: 'thinking', thinking: kTail },
      { type: 'text', text: tTail },
    ]);
    p1.ingest(msg1, true, 1000);
    expect(p1.beginTailDrain(msg1, true, 1000).drained).toBe(false);
    let now = 1000;
    let done = false;
    while (!done && now < 1400) {
      now += 32;
      done = p1.tick(true, now).tailDrainCompleted;
    }
    expect(done).toBe(true);
    expect(now - 1000).toBeLessThanOrEqual(200); // 第 6 拍 t=1192（192ms ≤ 200ms）终拍即收口，不拖到第 7 拍 1224
    expect(p1.snapshot().thinking).toBe(kTail);
    expect(p1.snapshot().text).toBe(tTail);

    // 场景 2：前块思考未闭合尾行 + 后块完整行
    const p2 = mkPacer();
    const msg2 = assistantPartial([
      { type: 'thinking', thinking: kTail },
      { type: 'text', text: '正1\n正2\n' },
    ]);
    p2.ingest(msg2, true, 1000);
    expect(p2.beginTailDrain(msg2, true, 1000).drained).toBe(false);
    now = 1000;
    done = false;
    while (!done && now < 1400) {
      now += 32;
      done = p2.tick(true, now).tailDrainCompleted;
    }
    expect(done).toBe(true);
    expect(now - 1000).toBeLessThanOrEqual(200);
    expect(p2.snapshot().thinking).toBe(kTail);
    expect(p2.snapshot().text).toBe('正1\n正2\n');
  });
});
