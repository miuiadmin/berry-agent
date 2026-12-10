/**
 * /usage 用量副屏件测试（批 10k R7）：buildUsageLines 行集（口径注记 /
 * token 值紧凑形 / 费用两态）直锁 + 副屏键面三件套（与 HelpViewer 同律——只锁
 * 差异面：头行文案与数据行）。
 */
import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import type { KeyEvent } from '../../engine/index.js';
import { CellGrid, stringWidth } from '../../engine/index.js';
import type { UiUsageSummary } from '../../../contracts/index.js';
import {
  buildUsageLines,
  contextRemainingPercent,
  formatTokensCompact,
  formatTokensCompactFixed,
  formatTokensPerSecond,
  UsageViewer,
} from './usage-viewer.js';

/** key 事件夹具 */
const k = (key: string, mods: Partial<KeyEvent> = {}): KeyEvent => ({
  kind: 'key',
  key,
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
  phase: 'press',
  ...mods,
});

/** 汇总夹具 */
const summary = (over: Partial<UiUsageSummary> = {}): UiUsageSummary => ({
  turns: 3,
  input: 12345,
  output: 6789,
  cacheRead: 100000,
  cacheWrite: 2500,
  totalTokens: 121634,
  cost: 1.5,
  currency: 'USD',
  ...over,
});

/**
 * 字段行期望串（R87 formatFields 形：`  label:` + 补齐到值列——本卡最长标签
 * 「合计（含缓存）」宽 14 → 值列 2 + 14 + 1 + 2 = 19）
 */
const USAGE_VALUE_COL = 19;
const row = (text: string, value: string): string =>
  `  ${text}:${' '.repeat(Math.max(0, USAGE_VALUE_COL - stringWidth(`  ${text}:`)))}${value}`;

describe('buildUsageLines 行集构造（纯函数——R87 formatFields 排版）', () => {
  it('口径注记 + 分表行（标签列随本卡最长标签现算——原固定 8 列退役；token 值取紧凑形——07 篇 L278 token 计数一律紧凑形，修前红：千位分组「12,345」）', () => {
    const lines = buildUsageLines(summary());
    expect(lines[0]).toBe('本会话累计（含未显示的重试——重试同样消耗 token）');
    expect(lines[1]).toBe('');
    expect(lines[2]).toBe(row('轮次', '3'));
    expect(lines[3]).toBe(row('输入', '12.3K'));
    expect(lines[4]).toBe(row('输出', '6.79K'));
    expect(lines[5]).toBe(row('缓存读', '100K'));
    expect(lines[6]).toBe(row('缓存写', '2.5K'));
    expect(lines[7]).toBe(row('合计（含缓存）', '122K')); // R87：标签改「合计（含缓存）」
    expect(lines[8]).toBe(row('非缓存合计', '19.1K')); // R87：input + output（/status Token 用量同口径）
  });

  it('费用行两态：无上报（currency null 且 cost 0）/ 四位小数 + 币种', () => {
    expect(buildUsageLines(summary({ cost: 0, currency: null }))[9]).toBe(row('费用', '无上报'));
    expect(buildUsageLines(summary({ cost: 0.12345, currency: 'CNY' }))[9]).toBe(row('费用', '0.1235 CNY'));
  });

  it('cost 在场而 currency 缺席 = 数值裸呈（trimEnd 不留尾随空格）', () => {
    expect(buildUsageLines(summary({ cost: 2, currency: null }))[9]).toBe(row('费用', '2.0000'));
  });

  it('标签列按显示宽对齐（R87——全部数据行值起点列一致；CJK 双宽标签不错位）', () => {
    const lines = buildUsageLines(summary());
    const valueColOf = (line: string): number => {
      const colon = line.indexOf(':');
      const after = line.slice(colon + 1);
      return stringWidth(line.slice(0, colon + 1)) + (after.length - after.trimStart().length);
    };
    const cols = lines.slice(2, 10).map(valueColOf);
    expect(cols.every((col) => col === USAGE_VALUE_COL)).toBe(true); // 轮次..费用全部值起点同列（按显示宽）
  });
});

describe('formatTokensCompact 紧凑格式（footer 行1 上下文三件套单源——R14 Codex 全规则）', () => {
  it('零与 <1K 原值；K 档小数位三档（<10 两位 / <100 一位 / 否则整数）+ 去尾零 + 单位间无空格', () => {
    expect(formatTokensCompact(0)).toBe('0');
    expect(formatTokensCompact(999)).toBe('999'); // <1K 原值
    expect(formatTokensCompact(1_000)).toBe('1K'); // 修前红：空格单位形「1 K」
    expect(formatTokensCompact(1_900)).toBe('1.9K'); // scaled 1.9 → 两位小数 1.90 去尾零
    expect(formatTokensCompact(2_250)).toBe('2.25K'); // 两位小数保真
    expect(formatTokensCompact(12_345)).toBe('12.3K'); // scaled 12.345 → 一位小数（修前红：整数「12 K」）
    expect(formatTokensCompact(272_000)).toBe('272K'); // scaled ≥100 → 整数
    expect(formatTokensCompact(10_040)).toBe('10K'); // 一位小数 10.0 去尾零
    expect(formatTokensCompact(99_960)).toBe('100K'); // 一位小数入 100.0 → 去尾零
  });

  it('进位阈值提前升档：999,500 / 999,500,000 / 999,500,000,000 起升 M / B / T（阈值前一值留原档）', () => {
    expect(formatTokensCompact(999_499)).toBe('999K'); // 阈值前一值：K 档 999.499 → 整数 999
    expect(formatTokensCompact(999_500)).toBe('1M'); // 修前红：同值旧形「1 M」（空格）；999_499 旧形「999 K」
    expect(formatTokensCompact(1_000_000)).toBe('1M');
    expect(formatTokensCompact(1_500_000)).toBe('1.5M');
    expect(formatTokensCompact(999_499_999)).toBe('999M'); // 修前红：旧形 M 档无更高档「999.5 M」
    expect(formatTokensCompact(999_500_000)).toBe('1B'); // 修前红：旧形「1000 M」单档续形
    expect(formatTokensCompact(2_500_000_000)).toBe('2.5B');
    expect(formatTokensCompact(999_500_000_000)).toBe('1T'); // 修前红：旧形「1000000 M」
    expect(formatTokensCompact(1_500_000_000_000)).toBe('1.5T');
  });

  it('负值下夹 0（i64 max(0) 同判）；非整数向下取整（token 计数整数口径）', () => {
    expect(formatTokensCompact(-5)).toBe('0');
    expect(formatTokensCompact(999.7)).toBe('999');
  });

  it('二进制精确平局取偶舍入（对标来源 Rust {:.N} 半偶——1125 → 1.12K 非 JS toFixed 半上 1.13K）', () => {
    expect(formatTokensCompact(1_125)).toBe('1.12K'); // 1.125 精确平局、前位 2 偶 → 不进
    expect(formatTokensCompact(1_375)).toBe('1.38K'); // 1.375 前位 7 奇 → 进（半偶仍进）
    expect(formatTokensCompact(1_625)).toBe('1.62K');
    expect(formatTokensCompact(1_875)).toBe('1.88K');
    // 非精确平局走 f64 定点格式化（与对端同值）：1.015 的 f64 略低于平局 → 1.01
    expect(formatTokensCompact(1_015)).toBe('1.01K');
  });
});

describe('formatTokensCompactFixed 紧凑形定宽（活读数位定宽律——07 篇 L278 token 计数一律紧凑形 ①′：量级档 × 舍入后整数部分分位）', () => {
  /** 定宽后的显示宽（ASCII——长度即显示宽） */
  const widthOf = (n: number): number => formatTokensCompactFixed(n).length;

  it('规范 ①′ 例表逐字（左补空格到位宽：<1K 档 3 列；舍入后 < 3 位段 5 列；舍入后 ≥ 3 位段 4 列）', () => {
    expect(formatTokensCompactFixed(350)).toBe('350');
    expect(formatTokensCompactFixed(1_094)).toBe('1.09K');
    expect(formatTokensCompactFixed(1_100)).toBe(' 1.1K'); // 去尾零致 4 列 → 补 1 空格
    expect(formatTokensCompactFixed(12_000)).toBe('  12K'); // 去尾零致 3 列 → 补 2 空格
    expect(formatTokensCompactFixed(99_949)).toBe('99.9K');
    expect(formatTokensCompactFixed(99_950)).toBe('100K'); // 分位界：舍入后整数部分已 3 位——不补
    expect(formatTokensCompactFixed(123_000)).toBe('123K'); // `100K`–`999K` 段整段恒 4 列
    expect(formatTokensCompactFixed(1_015_000_000_000)).toBe('1.01T');
  });

  it('段内宽度恒定：<1K 恒 3 列 / 舍入后 < 3 位段恒 5 列 / 舍入后 ≥ 3 位段恒 4 列（K 档两段全量、M·B·T 各段密采样——批量断言）', () => {
    const bad: string[] = [];
    const check = (n: number, width: number): void => {
      const text = formatTokensCompactFixed(n);
      if (text.length !== width && bad.length < 8)
        bad.push(`${n} → ${JSON.stringify(text)}（宽 ${text.length} ≠ ${width}）`);
    };
    for (let n = 0; n < 1_000; n++) check(n, 3);
    for (let n = 1_000; n <= 99_949; n++) check(n, 5);
    for (let n = 99_950; n <= 999_499; n++) check(n, 4);
    // M / B / T 档：每段 20 万点密采样（段界即舍入后整数部分跨 3 位处 = 99.95 × 档单位）
    const span = (lo: number, hi: number, width: number): void => {
      const steps = 200_000;
      for (let i = 0; i <= steps; i++) check(Math.floor(lo + ((hi - lo) * i) / steps), width);
    };
    span(999_500, 99_949_999, 5);
    span(99_950_000, 999_499_999, 4);
    span(999_500_000, 99_949_999_999, 5);
    span(99_950_000_000, 999_499_999_999, 4);
    span(999_500_000_000, 99_949_999_999_999, 5);
    expect(bad).toEqual([]);
  });

  it('宽度只在档切换与跨分位界处一次性变化：各界两侧相邻值对 + 界窗内逐相邻对扫描（界外零变化——批量断言）', () => {
    // [界值, 界前一值宽, 界值宽]
    const bounds: readonly (readonly [number, number, number])[] = [
      [1_000, 3, 5], // <1K → K：999 → 1K（变宽）
      [99_950, 5, 4], // K 档分位界：99.9K → 100K（变窄）
      [999_500, 4, 5], // K → M：999K → 1M（变宽）
      [99_950_000, 5, 4],
      [999_500_000, 4, 5],
      [99_950_000_000, 5, 4],
      [999_500_000_000, 4, 5],
      [99_950_000_000_000, 5, 4],
    ];
    const bad: string[] = [];
    for (const [at, before, after] of bounds) {
      if (widthOf(at - 1) !== before || widthOf(at) !== after)
        bad.push(`界 ${at}：${widthOf(at - 1)} → ${widthOf(at)}（应为 ${before} → ${after}）`);
      let prev = widthOf(at - 2000);
      for (let n = at - 1999; n <= at + 2000; n++) {
        const cur = widthOf(n);
        if (cur !== prev && n !== at && bad.length < 8) bad.push(`非界处变化：${n - 1} → ${n} 宽 ${prev} → ${cur}`);
        prev = cur;
      }
    }
    expect(bad).toEqual([]);
  });

  it('包装不改规则：去前导空格后与 formatTokensCompact 逐值同串（规则单源在原函数）', () => {
    const samples = [
      0, 1, 50, 999, 1_000, 1_099, 1_100, 1_234, 12_345, 99_949, 99_950, 123_000, 999_499, 999_500, 1_048_576,
      2_500_000_000, 1_015_000_000_000,
    ];
    for (const n of samples) {
      expect(formatTokensCompactFixed(n).trimStart(), `n=${n}`).toBe(formatTokensCompact(n));
    }
  });

  it('非正值与 NaN 不抛（负值下夹 0 → 定宽 3 列 `  0`；NaN 走 K 档宽不炸）', () => {
    expect(formatTokensCompactFixed(-5)).toBe('  0');
    expect(() => formatTokensCompactFixed(Number.NaN)).not.toThrow();
  });
});

describe('UsageViewer 副屏件', () => {
  it('q 退出闭锁单次（key 轨 + text 轨）', () => {
    const onExit = vi.fn();
    const viewer = new UsageViewer({ sessionId: 's', summary: summary(), onExit });
    expect(viewer.handleEvent(k('q'))).toBe(true);
    expect(viewer.handleEvent({ kind: 'text', text: 'q' })).toBe(true);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('Ctrl+C 收屏不打断、Ctrl+D 半页下不退出（R157 只读 viewer 族定值）', () => {
    const onInterrupt = vi.fn();
    const calls: string[] = [];
    const viewer = new UsageViewer({
      sessionId: 'sess-9',
      summary: summary(),
      onExit: () => calls.push('exit'),
      onInterrupt,
      onQuit: () => calls.push('quit'),
    });
    viewer.handleEvent(k('d', { ctrl: true }));
    expect(calls).toEqual([]);
    viewer.handleEvent(k('c', { ctrl: true }));
    expect(onInterrupt).not.toHaveBeenCalled();
    expect(calls).toEqual(['exit']);
  });
});

describe('formatTokensPerSecond 三档（TUI 对标 Codex 五件批 E 件——k 缩写翻档）', () => {
  it('≥1000 一位小数 k 缩写（修前红：千分位形 1,600 / 2,500）', () => {
    expect(formatTokensPerSecond(1600)).toBe('1.6k'); // 修前 formatCount → '1,600'
    expect(formatTokensPerSecond(2500)).toBe('2.5k'); // 修前 formatCount → '2,500'
    expect(formatTokensPerSecond(1000)).toBe('1k'); // 尾零剥除（1.0 → 1）
    expect(formatTokensPerSecond(1949)).toBe('1.9k'); // toFixed 截断非进位到 2.0k 边界（1.949 → 1.9）
  });

  it('≥100 整数无千分位（千分位随翻档退役）+ <100 一位小数维持', () => {
    expect(formatTokensPerSecond(600)).toBe('600');
    expect(formatTokensPerSecond(999)).toBe('999');
    expect(formatTokensPerSecond(133.3)).toBe('133'); // 四舍五入
    expect(formatTokensPerSecond(25)).toBe('25'); // 尾零剥除维持（25.0 → 25）
    expect(formatTokensPerSecond(12.5)).toBe('12.5');
  });
});

/* ---------------- 上下文余量条形行（挖掘 31 轮 [6]——codex 配额条形对标） ---------------- */

describe('buildUsageLines 上下文余量条形行（挖掘 31 轮 [6]；R87 起同卡字段行——无段间空行）', () => {
  it('追加位：既有 0..9 行零迁移 + 条形行殿后（修前红：无第二参行集 10 行）', () => {
    const lines = buildUsageLines(summary(), { used: 400_000, max: 1_000_000 });
    expect(lines).toHaveLength(11); // R87：字段卡单段——空行退役（修前 12 / 更早 10）
    expect(lines[9]).toBe(row('费用', '1.5000 USD')); // 既有费用行原位不动
    // R14（12K 基线 + Codex 紧凑格式）：有效窗 988K、已用 388K → 剩余率 60.73% → round 61
    expect(lines[10]).toBe(row('上下文', '[████████████░░░░░░░░] 剩 61% · 400K / 1M'));
  });

  it('按剩余率取向取整（防倒读——传已用率会倒条）：600 K 帽 1 M → 8 满段 + 剩 40%', () => {
    const line = buildUsageLines(summary(), { used: 600_000, max: 1_000_000 })[10]!;
    expect(line).toContain('[████████░░░░░░░░░░░░]');
    expect(line).toContain('剩 40%');
  });

  it('边界两态：used 0 满条 剩 100% / 越帽 1.2 M 全空条 剩 0%（互补律恒和 100）', () => {
    expect(buildUsageLines(summary(), { used: 0, max: 1_000_000 })[10]).toBe(
      row('上下文', '[████████████████████] 剩 100% · 0 / 1M'),
    );
    expect(buildUsageLines(summary(), { used: 1_200_000, max: 1_000_000 })[10]).toBe(
      row('上下文', '[░░░░░░░░░░░░░░░░░░░░] 剩 0% · 1.2M / 1M'),
    );
  });

  it('缺席律：max null/≤0 裸呈紧凑值（无帽无条形）；context 缺席 = 行集维持 10 行', () => {
    expect(buildUsageLines(summary(), { used: 12_000, max: null })[10]).toBe(row('上下文', '12K'));
    expect(buildUsageLines(summary(), { used: 12_000, max: 0 })[10]).toBe(row('上下文', '12K'));
    expect(buildUsageLines(summary())).toHaveLength(10);
  });

  it('【批 D·③】used 缺席分形：窗在场 = `用量未知 / <窗>`（无条形、无百分比）；窗亦缺席 = 整段缺席', () => {
    expect(buildUsageLines(summary(), { used: null, max: 1_000_000 })[10]).toBe(row('上下文', '用量未知 / 1M'));
    expect(buildUsageLines(summary(), { used: null, max: 0 })).toHaveLength(10); // 窗缺席 → 整段缺席
    expect(buildUsageLines(summary(), { used: null, max: null })).toHaveLength(10);
  });

  it('互补律与 footer 百分比同源：384 K 帽 1 M → 剩 62%（footer 双面同值语料）', () => {
    expect(buildUsageLines(summary(), { used: 384_000, max: 1_000_000 })[10]).toContain('剩 62%');
  });
});

describe('contextRemainingPercent 单源（R14——12K 基线剩余率：footer 行1 上下文槽与 /usage 余量行双面同式同值）', () => {
  it('Codex 式：有效窗 = 窗 − 12,000、已用 = max(0, 已用 − 12,000)、剩余率 round 夹 [0,100]', () => {
    expect(contextRemainingPercent(0, 1_000_000)).toBe(100);
    expect(contextRemainingPercent(384_000, 1_000_000)).toBe(62); // 616/988 = 62.35 → 62
    expect(contextRemainingPercent(600_000, 1_000_000)).toBe(40); // 400/988 = 40.49 → 40
    expect(contextRemainingPercent(1_000_000, 1_000_000)).toBe(0);
    expect(contextRemainingPercent(1_200_000, 1_000_000)).toBe(0); // 越帽瞬态下夹 0
  });

  it('基线内全视为未用：已用 ≤ 12,000 恒 100%（修前红：旧式 12,000/1M → 99）', () => {
    expect(contextRemainingPercent(12_000, 1_000_000)).toBe(100);
    expect(contextRemainingPercent(16_940, 1_000_000)).toBe(100); // 4,940/988,000 → 99.5 → round 100
    expect(contextRemainingPercent(16_941, 1_000_000)).toBe(99); // 刚过 .5 档界
  });

  it('取整向 round（Codex .round()）与旧 floor 互补式分叉：420 K → 59（旧式 100 − floor(42) = 58）', () => {
    expect(contextRemainingPercent(420_000, 1_000_000)).toBe(59); // 580/988 = 58.70 → round 59
    expect(contextRemainingPercent(385_000, 1_000_000)).toBe(62); // 615/988 = 62.25 → 62（新旧同值对照）
  });

  it('窗 ≤ 12,000 → 0（Codex context_window <= BASELINE 守卫——有效窗非正无百分比义）', () => {
    expect(contextRemainingPercent(0, 12_000)).toBe(0);
    expect(contextRemainingPercent(5_000, 11_000)).toBe(0);
    expect(contextRemainingPercent(0, 13_000)).toBe(100); // 恰过基线：有效窗 1K 全未用
    expect(contextRemainingPercent(13_000, 13_000)).toBe(0);
  });
});

it('【修前红】四桶各 12345 → 四行 12.3K、合计（含缓存）49.4K、非缓存合计 24.7K（合计两行是派生和——各自取紧凑形）；全卡零千位分组形', () => {
  const lines = buildUsageLines(
    summary({ input: 12_345, output: 12_345, cacheRead: 12_345, cacheWrite: 12_345, totalTokens: 49_380 }),
  );
  expect(lines[3]).toBe(row('输入', '12.3K'));
  expect(lines[4]).toBe(row('输出', '12.3K'));
  expect(lines[5]).toBe(row('缓存读', '12.3K'));
  expect(lines[6]).toBe(row('缓存写', '12.3K'));
  expect(lines[7]).toBe(row('合计（含缓存）', '49.4K'));
  expect(lines[8]).toBe(row('非缓存合计', '24.7K'));
  expect(lines.join('\n')).not.toMatch(/\d,\d{3}/);
});

it('【修前红·判别锁】快照位不补位——/usage 分表六行逐行取不补位的紧凑形（夹具六值全取补位类——定宽形逐行不同串）', () => {
  // 判别力来自夹具取值：六值全落「舍入后 < 3 位段」（定宽形会左补 1–3 空格）——两形同串的值
  // （`999`——<1K 档本就 3 列；`15.1K` 等已 5 列的值）对补位形不红，不进本夹具。逐行整串锁：
  // 六行各自调用一次格式化件——任一行的格式化位改取定宽形即红（下方夹具自证逐值判别）
  const fixture = { input: 1_100, output: 2_000, cacheRead: 12_000, cacheWrite: 4_900, totalTokens: 20_000 };
  const lines = buildUsageLines(summary(fixture));
  expect(lines[3]).toBe(row('输入', '1.1K')); // 定宽形会是「 1.1K」
  expect(lines[4]).toBe(row('输出', '2K')); // 「   2K」
  expect(lines[5]).toBe(row('缓存读', '12K')); // 「  12K」
  expect(lines[6]).toBe(row('缓存写', '4.9K')); // 「 4.9K」
  expect(lines[7]).toBe(row('合计（含缓存）', '20K')); // 「  20K」（四桶之和 20,000）
  expect(lines[8]).toBe(row('非缓存合计', '3.1K')); // 「 3.1K」
  // 夹具自证（防空转）：六值在两形下逐值不同串
  for (const n of [1_100, 2_000, 12_000, 4_900, 20_000, 3_100])
    expect(formatTokensCompactFixed(n), `n=${n}`).not.toBe(formatTokensCompact(n));
});

describe('按模型分段（挖掘 44 轮件 A——buildUsageLines 绝对尾追加）', () => {
  /** 两行 byModel 语料（B2 词面锁同款——手造数值） */
  const twoRows = [
    { model: 'zai/glm-4.7', input: 12345, output: 6789, cacheRead: 0, cacheWrite: 0, totalTokens: 19134 },
    { model: 'fit/kimi-k2', input: 1000, output: 500, cacheRead: 0, cacheWrite: 0, totalTokens: 1500 },
  ];

  it('B1 追加位零迁移：11 基线（R87 单段字段卡）+ 追加段 4 行（空行+头行+2 模型行）= 15；31 轮 [6] 条形行原位', () => {
    const lines = buildUsageLines(summary({ byModel: twoRows }), { used: 400_000, max: 1_000_000 });
    expect(lines).toHaveLength(15);
    expect(lines[9]).toBe(row('费用', '1.5000 USD')); // 既有费用行原位不动
    expect(lines[10]).toBe(row('上下文', '[████████████░░░░░░░░] 剩 61% · 400K / 1M')); // R14 新算式/新格式（同上块语料）
    expect(lines[11]).toBe('');
    expect(lines[12]).toBe('按模型');
  });

  it('【修前红·判别锁】按模型表数值段不补位（kimi 行 1000 / 500 / 1500 → 1K / 500 / 1.5K）', () => {
    const lines = buildUsageLines(summary({ byModel: twoRows }));
    const kimiRow = lines.find((line) => line.includes('kimi-k2'));
    expect(kimiRow).toBeDefined();
    // 按模型表的列对齐是其自身按紧凑值现算的列宽（非定宽包装）——整行逐字锁：列宽一变即红
    // （数值位改取定宽形时列宽全部变 5：kimi 行成「输入    1K · 输出   500 · 合计   1.5K」）
    expect(kimiRow).toBe('kimi-k2 输入    1K · 输出   500 · 合计  1.5K ·  1%');
    expect(lines[12]).toBe('glm-4.7 输入 12.3K · 输出 6.79K · 合计 19.1K · 16%');
    // 窄值独占一列的夹具（列宽对定宽形敏感）：两行输入 500 / 1000——紧凑值列宽 3（'500' / '1K'），
    // 数值位若改取定宽形则列宽变 5（' 500' / '   1K'）。上例的列里都有 5 列宽的值、对定宽形不敏感。
    const narrowRows = [
      { model: 'fit/narrow-a', input: 500, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 500 },
      { model: 'fit/narrow-b', input: 1_000, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 1_000 },
    ];
    const narrow = buildUsageLines(summary({ totalTokens: 1_500, byModel: narrowRows }));
    expect(narrow[12]).toContain('输入 500');
    expect(narrow[13]).toContain('输入  1K'); // 定宽形会是「输入   1K」
    expect(narrow[12]).toContain('输出 0'); // 定宽形会是「输出   0」
  });

  it('B2 分段行词面：短名 + 三段数值（紧凑形——列宽按紧凑值现算）+ 占比%（round 四舍五入）', () => {
    const lines = buildUsageLines(summary({ totalTokens: 20634, byModel: twoRows }), {
      used: 400_000,
      max: 1_000_000,
    });
    expect(lines[13]).toContain('glm-4.7');
    expect(lines[13]).toContain('输入 12.3K');
    expect(lines[13]).toContain('输出 6.79K');
    expect(lines[13]).toContain('合计 19.1K');
    expect(lines[13]).toContain('93%'); // 19134/20634 = 92.78% → round 93
    expect(lines[14]).toContain('kimi-k2');
    expect(lines[14]).toContain('7%'); // 1500/20634 = 7.27% → round 7
  });

  it('B3 缺席三态：byModel undefined / 单行 / 零行 → 行长恒 11 基线（R87 单段）且不含「按模型」（≥2 门语义——门值锁）', () => {
    for (const byModel of [undefined, [twoRows[0]!], []] as Partial<UiUsageSummary>['byModel'][]) {
      const lines = buildUsageLines(summary({ byModel }), { used: 400_000, max: 1_000_000 });
      expect(lines).toHaveLength(11);
      expect(lines.join('\n')).not.toContain('按模型');
    }
  });

  it('B4 撞尾回落全形：两互异键短名相同 → 全形呈现（禁裸 not.toContain——全形含短名子串恒红，改锁出现次数恒 1）', () => {
    const lines = buildUsageLines(
      summary({
        totalTokens: 300,
        byModel: [
          { model: 'a/glm-4.7', input: 200, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 200 },
          { model: 'b/glm-4.7', input: 100, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 100 },
        ],
      }),
    );
    expect(lines.join('\n')).toContain('a/glm-4.7');
    expect(lines.join('\n')).toContain('b/glm-4.7');
    const modelLines = lines.filter((l) => l.includes('glm-4.7')); // 两模型行
    expect(modelLines).toHaveLength(2);
    for (const line of modelLines) {
      expect(line.split('glm-4.7').length - 1).toBe(1); // 全形内恰一次（短名独立呈现形缺席）
    }
  });

  it('B5 残行词：\'\' 残键呈现「未标识」（实录缺席——codex "Other" 残桶同义）', () => {
    const lines = buildUsageLines(
      summary({
        totalTokens: 300,
        byModel: [
          { model: 'zai/glm-4.7', input: 200, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 200 },
          { model: '', input: 100, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 100 },
        ],
      }),
    );
    const joined = lines.join('\n');
    expect(joined).toContain('未标识');
  });

  it('B6 分母防御：summary.totalTokens ≤0 → 占比归 0%（codex 同守卫）', () => {
    const lines = buildUsageLines(summary({ totalTokens: 0, byModel: twoRows }));
    // 模型行 = 同行含输入+合计两段（主表输入/合计是独立行不双含）
    const modelLines = lines.filter((l) => l.includes('输入') && l.includes('合计'));
    expect(modelLines).toHaveLength(2);
    for (const line of modelLines) {
      expect(line).toContain('0%');
    }
  });

  it('B7 长键收口：30 字符模型键 → ellipsize 帽 24 收口（含 …，行内名词段宽 ≤ 24）', () => {
    const longKey = 'a'.repeat(30);
    const lines = buildUsageLines(
      summary({
        totalTokens: 300,
        byModel: [
          { model: longKey, input: 200, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 200 },
          { model: 'fit/kimi-k2', input: 100, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 100 },
        ],
      }),
    );
    const longLine = lines.find((l) => l.includes('…'))!;
    expect(longLine).toBeTruthy();
    // 名词段 = 行首至「输入」前——ellipsize 帽 24 收口
    expect(stringWidth(longLine.slice(0, longLine.indexOf('输入')))).toBeLessThanOrEqual(24);
  });

  it('【B-N2 修前红】30 列宽下非字段行（前言口径注记）续段缩进 2 列，与 formatFields.continuationIndent 同源对齐', () => {
    const width = 30;
    const viewer = new UsageViewer({ summary: summary(), sessionId: 'sess-1234567890', onExit: () => {} });
    const grid = new CellGrid(width, Math.max(4, viewer.measure(width)));
    viewer.render(grid, { row: 0, col: 0, width, height: grid.rows });
    const readRow = (r: number): string => {
      let out = '';
      for (let c = 0; c < width; c++) out += grid.getCell(r, c)?.grapheme ?? ' ';
      return out.trimEnd();
    };
    // row 0 = 头行；row 1 = 前言口径注记首段（`本会话累计（…`）；row 2 = 前言续段须缩进 2 列
    expect(readRow(1).startsWith('本会话累计（')).toBe(true);
    const cont = readRow(2);
    expect(cont.length).toBeGreaterThan(2);
    expect(cont.startsWith('  ')).toBe(true);
    expect(cont[2]).not.toBe(' ');
  });
});

/* ---------- 千位分组对 token 退役（07 篇 L278 token 计数一律紧凑形 ③⑤(c)）——分组形残留扫描 ---------- */

describe('千位分组对 token 退役——非测试源码分组形残留扫描（四族 × 白名单三处）', () => {
  /**
   * 四族（字面族口径——按标识符 / 字面片段匹配，别名与改写形一并入网）：
   * formatCount 标识符 / 千位分组前瞻正则字面量（`(?=(\d{3})` 及其字符串构式〔双反斜杠〕、`\d\d\d`、
   * `[0-9]{3}`、`[0-9][0-9][0-9]` 重复形、`[\d]{3}`、`\p{Nd}{3}`、内层括号可缺的裸前瞻形
   * `(?=\d{3}`、非捕获组 `(?:` 各变体；数字类骨架按正则源工作形 `\\+p\{[^}]+\}\{3\}` 泛化——
   * 属性名变体（合法别名 `\p{Decimal_Number}` / 属性值式 `\p{gc=Nd}` 与
   * `\p{General_Category=Decimal_Number}` / 其他属性名）与同类变体一体入网；两条宽松骨架
   * `\\+p\{[^}]+\}[\]\)]*\{3\}` 与三连写
   * `(?:\\+p\{[^}]+\}){3}` 纳 `[\p{Nd}]{3}` / `(?:\p{Nd}){3}` / `\p{Nd}\p{Nd}\p{Nd}`
   * 〔`(?<=` / `(?!` 环视形仍按冻结口径在外〕）/
   * toLocaleString / NumberFormat（解构别名、`Intl['NumberFormat']`、`Number.prototype.toLocaleString`
   * 等不含原完整串的写法也在内——独立复核实证的廿四种绕过写法逐条入自测）。
   * **族口径自此冻结——响红型启发式、非穷举**：`(\\d){3}`、`new RegExp` 拼接构式等改写形仍可过
   * （规范 07 篇 L278 ⑤(c) 同日定界——再遇自然变体按需入网，不追穷举）。
   * 面外：手写分组循环、模板里的字面逗号（L245 对端已声明）。
   */
  const FAMILIES = [
    { name: 'formatCount 标识符', re: /\bformatCount\b/g },
    {
      name: '千位分组前瞻正则',
      re: /\(\?=(?:\()?(?:\?:)?(?:\\+d\{3\}|\\+d\\+d\\+d|\[0-9\]\{3\}|\[0-9\]\[0-9\]\[0-9\]|\[\\+d\]\{3\}|\\+p\{[^}]+\}\{3\})|(?:\\+p\{[^}]+\}[\]\)]*\{3\})|(?:(?:\\+p\{[^}]+\}){3})/g,
    },
    { name: 'toLocaleString', re: /\btoLocaleString\b/g },
    { name: 'NumberFormat', re: /\bNumberFormat\b/g },
  ] as const;

  /**
   * 白名单——仅三处（都是非 token 计数：输入精确值与字符数）；日后新增非 token 计数分组位须显式入此。
   * 键 = 仓根相对路径（/ 分隔）× 族名；值 = 允许的命中次数（陈旧白名单——命中消失——同样红）。
   * 族按标识符 / 字面片段匹配：日后出现日期显示的 `toLocaleString()`、货币 / 百分比等非 token 的
   * `NumberFormat` 用法同样会响红——届时显式入此并注明口径（响红型防线，不会静默漏过）。
   */
  const WHITELIST: Record<string, number> = {
    'src/host/setup-wizard.ts×千位分组前瞻正则': 1, // thousandsOf：向导上下文窗口阈值——用户须照值键入的输入精确值
    'src/llm/custom-provider-factory.ts×千位分组前瞻正则': 1, // thousandsOf：读侧规则句阈值——同上
    'src/channels/tui/backend/tui-backend.ts×toLocaleString': 2, // 输入超长提示的字符数（当前值与上限各一）
  };

  const ROOT = fileURLToPath(new URL('../../../../', import.meta.url)); // panels → tui → channels → src → 仓根
  const listSourceFiles = (dir: string, out: string[]): string[] => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      // 产物与依赖不入扫；测试文件、声明文件不属于「非测试源码」面
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) listSourceFiles(full, out);
      else if (
        /\.(ts|tsx|mts|cts)$/.test(entry.name) &&
        !/\.(test|spec)\.[cm]?tsx?$/.test(entry.name) &&
        !/\.d\.ts$/.test(entry.name)
      )
        out.push(full);
    }
    return out;
  };

  it('族正则覆盖别名与改写形（独立复核实证的绕过写法——逐条须至少中一族）', () => {
    // 族条数锁：陈旧白名单判据只兜有白名单键的两族——删「formatCount」「NumberFormat」族会静默少扫
    expect(FAMILIES.length).toBe(4);
    const bypasses = [
      'const { NumberFormat: NF } = Intl;',
      'const I = Intl; new I.NumberFormat();',
      "Intl['NumberFormat']",
      'n.toLocaleString?.()',
      'Number.prototype.toLocaleString',
      '.toLocaleString.call(n)',
      "new RegExp('\\\\B(?=(\\\\d{3})+(?!\\\\d))', 'g')",
      '/(\\d)(?=(\\d\\d\\d)+$)/',
      '/(?=([0-9]{3})+(?![0-9]))/',
      '/(?=(?:\\d{3})+(?!\\d))/',
      '/([\\d])(?=([\\d]{3})+(?![\\d]))/',
      // 裸前瞻三形（内层括号可缺）与 Unicode 数字类形——代码冷读带出（首版族正则要求内层括号在场，四形漏网）
      '/(?=\\d{3}+$)/',
      '/(?=[0-9]{3})/',
      '/(?=[\\d]{3})/',
      '/(?=\\p{Nd}{3})/u',
      // 泛化骨架九形（v16 定稿）：\p{…} 属性名变体（合法别名 / 属性值式 / 其他属性名——Decimal_Number / gc= / General_Category= / 非数字类）
      // 与括号 / 非捕获组 / 三连写变体；重复形 [0-9][0-9][0-9] 前瞻
      '/(?=[\\p{Nd}]{3})/u',
      '/(?:(?:\\p{Nd})){3}/u',
      '/\\p{Nd}\\p{Nd}\\p{Nd}/u',
      '/\\p{Decimal_Number}{3}/u',
      '/\\p{gc=Nd}{3}/u',
      '/\\p{General_Category=Decimal_Number}{3}/u',
      '/\\p{Number}{3}/u',
      '/\\p{ASCII}{3}/u',
      '/(?=[0-9][0-9][0-9])/',
    ];
    // 条数锁：名单即契约——漏抄 / 误删一条时 filter 恒绿会掩盖覆盖面收缩（24 = 11 + 3 + 1 + 9）
    expect(bypasses.length).toBe(24);
    const missed = bypasses.filter((text) => !FAMILIES.some((f) => new RegExp(f.re.source, f.re.flags).test(text)));
    expect(missed).toEqual([]);
    // 不误伤：非分组的 lookahead、位数不是 3 的前瞻与普通数字写法不入网
    const innocents = [
      '(?=(\\d{2})',
      '(?=\\d{2})',
      '(?=[0-9]{2})',
      '(?=\\p{Nd})',
      '\\d{3}', // 裸三位数字类（无前瞻语境——非分组位）
      'toLocaleStringify',
      'NumberFormats',
      'formatCounter',
    ];
    expect(innocents.length).toBe(8); // 条数锁：不误伤面同属契约（静默收缩的误伤锁等于失锁）
    for (const innocent of innocents) {
      expect(
        FAMILIES.some((f) => new RegExp(f.re.source, f.re.flags).test(innocent)),
        innocent,
      ).toBe(false);
    }
  });

  it('四族在非测试源码（剥注释后）只命中白名单三处——多一处即红、白名单陈旧亦红', () => {
    const files = ['src', 'plugins', 'packages'].flatMap((dir) => listSourceFiles(join(ROOT, dir), []));
    expect(files.length).toBeGreaterThan(100); // 解析面自检锚（目录结构漂移——空扫恒绿防线）
    const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
    const hits: Record<string, number> = {};
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      // 预筛：原文（含注释）四族皆不中即跳过——打印机只跑候选件
      if (!FAMILIES.some((f) => new RegExp(f.re.source, f.re.flags).test(text))) continue;
      // 经 TypeScript 解析器建 AST 后由打印机剥注释（字符串 / 正则字面量 / 模板串内的注释形字符不误剥）
      const stripped = printer.printFile(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
      const rel = file.slice(ROOT.length).split('\\').join('/');
      for (const family of FAMILIES) {
        const count = (stripped.match(new RegExp(family.re.source, 'g')) ?? []).length;
        if (count > 0) hits[`${rel}×${family.name}`] = count;
      }
    }
    expect(hits).toEqual(WHITELIST);
  });
});
