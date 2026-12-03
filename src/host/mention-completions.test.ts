/**
 * host/mention-completions 测试 — 统一提及弹层目录源（R38——2026-12-02 TUI 对标
 * Codex 批，07 §4.1 L211 补全弹层条批注「统一提及弹层」）。
 *
 * 覆盖：三类来源并流（插件 → 技能 → 文件的类序；对标 codex mentions_v2/filter.rs
 * sort_rows type_order）、技能过滤（disableModelInvocation 隐藏件不入——与
 * renderAvailableSkills 同判据）、插件归属技能去重（providerId `plugin:<id>` 即
 * 归属判据——codex search_catalog.rs:27-40）、replacement 形（技能 `$名`、插件
 * `@名`）、类别位与次级说明位、query 过滤、依赖缺席诚实缺席、每查询现取、
 * mergeMentionItems 的 union 合流（同步 / 异步两腿——目录在前文件在后）。
 */
import { describe, expect, it } from 'vitest';
import type { AutocompleteItem } from '../channels/index.js';
import {
  mentionCatalogItems,
  mergeMentionItems,
  PLUGIN_SKILL_PROVIDER_PREFIX,
  type MentionCatalogDeps,
} from './mention-completions.js';

/** 技能最小形（Skill 子集——目录源只读四键） */
function skill(
  name: string,
  description: string,
  extra: { disableModelInvocation?: boolean; providerId?: string } = {},
): NonNullable<ReturnType<NonNullable<MentionCatalogDeps['skills']>>>[number] {
  return {
    name,
    description,
    disableModelInvocation: extra.disableModelInvocation ?? false,
    providerId: extra.providerId ?? 'project',
  };
}

/** 插件报告最小形 */
function report(
  activated: readonly string[],
  skipped: readonly [string, string][] = [],
): NonNullable<ReturnType<NonNullable<MentionCatalogDeps['pluginReport']>>> {
  return {
    activated: activated.map((id) => ({ id })),
    skipped: skipped.map(([id, reason]) => ({ id, reason })),
  };
}

const labels = (items: readonly AutocompleteItem[]): string[] => items.map((item) => item.label);

describe('mentionCatalogItems 统一提及目录（R38 + R47 / R48 翻档）', () => {
  it('三类来源并流：插件（只含 activated，能力摘要）→ 技能（不过滤 disableModelInvocation，归属插件者去重）；replacement 技能 `$名` / 插件 `@<label>`', () => {
    const items = mentionCatalogItems('', {
      skills: () => [
        skill('review', '代码\n评审 指南', { providerId: 'project' }),
        skill('deploy', '部署流程', { providerId: `${PLUGIN_SKILL_PROVIDER_PREFIX}core-skills` }),
        skill('secret', '隐藏件', { disableModelInvocation: true }),
      ],
      pluginReport: () => report(['core-skills', 'web'], [['legacy', '已禁用']]),
    });
    // R48 翻档：skipped（legacy）不入；deploy 归属 core-skills 去重；secret 作者侧隐藏件照列
    expect(labels(items)).toEqual(['core-skills', 'web', 'review', 'secret']);
    expect(items[0]).toMatchObject({
      label: 'core-skills',
      kind: 'plugin',
      secondary: '插件 · 1 技能 · 0 MCP',
      replacement: '@core-skills',
    });
    expect(items[2]).toMatchObject({
      label: 'review',
      kind: 'skill',
      secondary: '代码 评审 指南',
      replacement: '$review',
    });
    expect(items[3]).toMatchObject({ label: 'secret', kind: 'skill', secondary: '隐藏件', replacement: '$secret' });
  });

  it('空描述技能不设次级说明位（缺席非空串）；插件报告缺席时归属技能以 `name (<plugin>)` 呈现', () => {
    const items = mentionCatalogItems('', {
      skills: () => [skill('bare', ''), skill('owned', 'x', { providerId: 'plugin:whatever' })],
    });
    expect(labels(items)).toEqual(['bare', 'owned (whatever)']); // R48：未去重的插件技能显示名 = name (plugin)
    expect(items[0]?.secondary).toBeUndefined();
    expect(items[1]?.secondary).toBe('x');
  });

  it('query 过滤三源同判据（子序列 + 前缀置顶——双组律：前缀组先于子序列组、组内保类序）', () => {
    const deps: MentionCatalogDeps = {
      skills: () => [skill('review', 'a'), skill('deploy', 'b'), skill('rust-fmt', 'c')],
      pluginReport: () => report(['core-skills', 'web']),
    };
    expect(labels(mentionCatalogItems('rev', deps))).toEqual(['review']);
    expect(labels(mentionCatalogItems('sk', deps))).toEqual(['core-skills']); // 子序列命中（s…k）
    // 're'：双组律按类组各自成立（插件组内 core-skills 子序列命中；技能组内 review 前缀
    // 命中置顶）——类序（插件 → 技能）不因前缀命中重排（组内序 = 源序律）
    expect(labels(mentionCatalogItems('re', deps))).toEqual(['core-skills', 'review']);
    expect(labels(mentionCatalogItems('zz', deps))).toEqual([]);
  });

  it('依赖缺席诚实缺席（skills / pluginReport 两柄皆缺 → 空目录）；每查询现取不缓存', () => {
    expect(mentionCatalogItems('', {})).toEqual([]);
    let activated = ['alpha'];
    const deps: MentionCatalogDeps = { pluginReport: () => report(activated) };
    expect(labels(mentionCatalogItems('', deps))).toEqual(['alpha']);
    activated = ['beta'];
    expect(labels(mentionCatalogItems('', deps))).toEqual(['beta']); // 换代即新投影
  });
});

describe('mergeMentionItems 文件源与目录合流（union 协议两腿）', () => {
  const catalog: AutocompleteItem[] = [{ label: 'review', replacement: '$review', kind: 'skill' }];

  it('同步腿（段导航）：目录在前、文件在后——数组快路', () => {
    const merged = mergeMentionItems([{ label: 'src/', replacement: '@/src/' }], catalog);
    expect(Array.isArray(merged)).toBe(true);
    expect(labels(merged as AutocompleteItem[])).toEqual(['review', 'src/']);
  });

  it('异步腿（全库索引）：Promise 合流——目录仍在前', async () => {
    const merged = mergeMentionItems(Promise.resolve([{ label: 'a.ts', replacement: '@/a.ts' }]), catalog);
    expect(typeof (merged as Promise<unknown>).then).toBe('function');
    expect(labels((await merged) as AutocompleteItem[])).toEqual(['review', 'a.ts']);
  });

  it('空目录不改变文件腿形态（同步仍同步、异步仍异步——零扰动）', async () => {
    const sync = mergeMentionItems([{ label: 'x', replacement: 'x' }], []);
    expect(Array.isArray(sync)).toBe(true);
    const async = mergeMentionItems(Promise.resolve([]), []);
    expect(await async).toEqual([]);
  });
});

describe('R48 / R47 `@` 并流技能与插件细则 + 评分排序 + 空查询只列目录', () => {
  it('R48：技能不过滤 disableModelInvocation、滤用户禁用集；插件只含 activated 且带 manifest label 与能力摘要；空 @ 只列目录无文件行', () => {
    const items = mentionCatalogItems('', {
      skills: () => [
        skill('secret', '作者隐藏件', { disableModelInvocation: true, providerId: 'project' }),
        skill('disabled-by-user', '用户禁用件', { providerId: 'project' }),
        skill('owned-sk', '插件技能', { providerId: `${PLUGIN_SKILL_PROVIDER_PREFIX}plug-a` }),
      ],
      isSkillDisabled: (s) => s.name === 'disabled-by-user',
      pluginReport: () => ({
        activated: [{ id: 'plug-a', label: '插件甲', mcpServers: 1 }],
        skipped: [{ id: 'plug-skip', reason: '已禁用' }],
      }),
    });
    // 修前红：① secret 被过滤；② plug-skip 被列入；③ plug-a 无能力摘要
    expect(labels(items)).toEqual(['插件甲', 'secret']);
    expect(items[0]).toMatchObject({
      label: '插件甲',
      kind: 'plugin',
      secondary: '插件 · 1 技能 · 1 MCP',
      replacement: '@插件甲',
    });
    expect(items[1]).toMatchObject({ label: 'secret', kind: 'skill', replacement: '$secret' });

    // 空查询 @ 只列目录（文件腿不混入）
    const emptyMerged = mergeMentionItems([{ label: 'README.md', replacement: '@README.md', kind: 'file' }], items, '');
    expect(labels(emptyMerged as AutocompleteItem[])).toEqual(['插件甲', 'secret']);
  });
});
