/**
 * fuzzy 过滤单测（07 §4.1 R6 批 10j）：子序列判据 + 前缀置顶排序律纯函数直锁。
 * 挖掘 29 轮批 C 件 a 扩：subsequenceMatchRanges 命中游程（弹层 per-char bold 供数）。
 */
import { describe, expect, it } from 'vitest';
import {
  fileScore,
  fuzzyFilter,
  fuzzyMatchKind,
  fuzzyMatchScore,
  isSubsequence,
  subsequenceMatchRanges,
  toolScore,
} from './fuzzy.js';

describe('isSubsequence 子序列判据', () => {
  it('按序出现即命中（大小写不敏感）', () => {
    expect(isSubsequence('plugins', 'plg')).toBe(true);
    expect(isSubsequence('Plugins', 'plg')).toBe(true); // 大小写不敏感
    expect(isSubsequence('approval', 'avl')).toBe(true);
    expect(isSubsequence('berry-agent', 'ba')).toBe(true);
  });

  it('序错不中 / 缺字不中 / 空查询恒真', () => {
    expect(isSubsequence('plugins', 'glp')).toBe(false); // 序错
    expect(isSubsequence('plugins', 'px')).toBe(false); // 缺字
    expect(isSubsequence('anything', '')).toBe(true); // 空查询全量
  });
});

describe('fuzzyMatchKind 档位', () => {
  it('前缀 / 子序列 / 不中三档', () => {
    expect(fuzzyMatchKind('plugins', 'pl')).toBe('prefix');
    expect(fuzzyMatchKind('Plugins', 'PL')).toBe('prefix'); // 大小写不敏感
    expect(fuzzyMatchKind('plugins', 'pgs')).toBe('subseq');
    expect(fuzzyMatchKind('plugins', 'xyz')).toBeNull();
    expect(fuzzyMatchKind('any', '')).toBe('prefix'); // 空查询归前缀组
  });
});

describe('fuzzyFilter 双组排序律', () => {
  const names = ['plugins', 'approval', 'doors', 'help'];
  const keyOf = (s: string): string => s;

  it('前缀命中排 fuzzy 命中前——各组内保源序', () => {
    // 'p' 前缀中 plugins；子序列中 approval（a-**p**-**p**-r…）、help（尾 **p**）；doors 无 p 不中
    expect(fuzzyFilter(names, keyOf, 'p')).toEqual(['plugins', 'approval', 'help']);
    // 'pl' 前缀 plugins + 子序列 approval（**p**-p-r-o-v-a-**l**）
    expect(fuzzyFilter(names, keyOf, 'pl')).toEqual(['plugins', 'approval']);
    // 空查询全量前缀组（源序不动）
    expect(fuzzyFilter(names, keyOf, '')).toEqual(names);
    // 全不中 = 空集
    expect(fuzzyFilter(names, keyOf, 'zq')).toEqual([]);
  });

  it('对象条目经 keyOf 提键（消费面形）', () => {
    const specs = [
      { name: 'plugins', detail: '插件' },
      { name: 'memory', detail: '记忆' },
      { name: 'sessions', detail: '会话' },
    ];
    // 's' 前缀 sessions + 子序列 plugins? p-l-u-g-i-n-s 含 s（尾）→ subseq；memory 无 s
    const out = fuzzyFilter(specs, (s) => s.name, 's');
    expect(out.map((s) => s.name)).toEqual(['sessions', 'plugins']);
  });
});

describe('subsequenceMatchRanges 命中游程（挖掘 29 轮批 C 件 a——弹层命中字符 bold 供数）', () => {
  it('greedy 左射位序：命中字符在 candidate 的 UTF-16 位序数组', () => {
    // 'plg' 对 'plugins'：p(0) l(1) g(3)——非邻接位（per-char bold 的真面目）
    expect(subsequenceMatchRanges('plugins', 'plg')).toEqual([0, 1, 3]);
    // 前缀命中 = 邻接前缀位（'pl' → 0,1）
    expect(subsequenceMatchRanges('plugins', 'pl')).toEqual([0, 1]);
    // 尾字命中（'help' 对 'help' 全命中 / 'p' 单字）
    expect(subsequenceMatchRanges('help', 'help')).toEqual([0, 1, 2, 3]);
  });

  it('大小写不敏感（命中位按 candidate 原文位报）', () => {
    expect(subsequenceMatchRanges('Plugins', 'plg')).toEqual([0, 1, 3]);
    expect(subsequenceMatchRanges('plugins', 'PLG')).toEqual([0, 1, 3]);
  });

  it('长度变化小写映射位序回射（İ U+0130 toLowerCase 膨胀长 1→2——挖掘 34 轮；修前红：位序算自 lowercased 串，İ 后命中位整体 +1 错位致弹层 per-char bold 失亮/错亮）', () => {
    expect(subsequenceMatchRanges('İx', 'x')).toEqual([1]); // 修前红：[2]（label 长 2——越界永不命中零 bold）
    expect(subsequenceMatchRanges('aİb', 'b')).toEqual([2]); // 修前红：[3]（越界失亮）
    expect(subsequenceMatchRanges('İab', 'ab')).toEqual([1, 2]); // 修前红：[2,3]（错亮 'b' 而非 'a'）
    // 过滤命中与呈现位一致性（过滤判据同走命中面）
    expect(fuzzyMatchKind('İstanbul.md', 'ist')).toBe('subseq');
    expect(subsequenceMatchRanges('İstanbul.md', 'ist')).toEqual([0, 1, 2]); // 呈现位同步正确
  });

  it('不中 → null；空查询 → null（无命中可 bold——弹层零加亮档）', () => {
    expect(subsequenceMatchRanges('plugins', 'glp')).toBeNull(); // 序错
    expect(subsequenceMatchRanges('plugins', 'px')).toBeNull(); // 缺字
    expect(subsequenceMatchRanges('anything', '')).toBeNull(); // 空查询（isSubsequence 恒真但无命中位——呈现面诚实零 bold）
  });

  it('与 isSubsequence 判据单源一致（布尔面 = 游程面非空；空查询两义分立除外——过滤恒真/呈现无位）', () => {
    // 委托实现锁：两函数同判据——布尔面退化即游程面 null。空查询不入循环：
    // isSubsequence 恒真（全量过滤义）而游程面 null（无位可亮呈现义）——两义
    // 分立在位（各自专测在册）
    for (const [candidate, needle] of [
      ['plugins', 'plg'],
      ['plugins', 'glp'],
      ['Plugins', 'PLG'],
      ['approval', 'avl'],
      ['berry-agent', 'ba'],
    ] as const) {
      expect(subsequenceMatchRanges(candidate, needle) !== null).toBe(isSubsequence(candidate, needle));
    }
  });
});

describe('R47 命令三档排序（Exact > 前缀 > 子序列）与跨度评分', () => {
  it('Exact 档置顶（修前红：精确匹配混在前缀组保源序、/exit 排在 /exit-now 后）', () => {
    const names = ['exit-now', 'exit', 'explain', 'my-exit'];
    expect(fuzzyMatchKind('exit', 'exit')).toBe('exact');
    expect(fuzzyMatchKind('EXIT', 'exit')).toBe('exact');
    expect(fuzzyFilter(names, (s) => s, 'exit')).toEqual(['exit', 'exit-now', 'my-exit']);
  });

  it('fuzzyMatchScore 跨度分方向与首位 -100 加成（对标 codex fuzzy_match）', () => {
    const startHit = fuzzyMatchScore('hello', 'hl');
    expect(startHit).toEqual({ indices: [0, 2], score: -99 }); // window 1 - 100
    const midHit = fuzzyMatchScore('xhello', 'hl');
    expect(midHit).toEqual({ indices: [1, 3], score: 1 }); // 非首位不减 100
    expect(startHit!.score).toBeLessThan(midHit!.score);
    // 更紧凑跨度分更小（更靠前）
    expect(fuzzyMatchScore('ab_c', 'ac')!.score).toBeLessThan(fuzzyMatchScore('a____c', 'ac')!.score);
  });

  it('toolScore 显示名优先 + 次级词取最小', () => {
    const byName = toolScore('code-review', ['review', 'cr'], 'code');
    expect(byName?.nameMatched).toBe(true);
    const byTerm = toolScore('代码评审', ['code-review', 'my-code-review'], 'code');
    expect(byTerm?.nameMatched).toBe(false);
    expect(byTerm?.score).toBe(-100); // 'code-review' 首位命中分更优
    expect(toolScore('代码评审', ['alpha'], 'zzz')).toBeNull();
  });

  it('fileScore basename 加成三档严格不交叉（精确 < 前缀 < 子序列 < 纯路径）', () => {
    const exact = fileScore('deep/sub/ap', 'ap')!;
    const prefix = fileScore('ap.ts', 'ap')!;
    const subseq = fileScore('azp.ts', 'ap')!;
    const pathOnly = fileScore('a/p/x.ts', 'ap')!;
    expect(exact).toBeLessThan(prefix);
    expect(prefix).toBeLessThan(subseq);
    expect(subseq).toBeLessThan(pathOnly);
  });
});
