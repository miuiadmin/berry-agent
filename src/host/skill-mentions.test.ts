/**
 * host/skill-mentions 单测（R49 `$` 技能弹层排序与提交前解析 + R50 禁用拒）。
 */
import { describe, expect, it } from 'vitest';
import {
  createSkillsRegistry,
  type ProviderScan,
  type Skill,
  type SkillsProvider,
} from '../../plugins/skills/index.js';
import { resolveSkillMentionsInText, skillPopupItems } from './skill-mentions.js';

function makeSkill(name: string, overrides: Partial<Skill> = {}): Skill {
  return {
    name,
    description: `${name} 描述`,
    filePath: `/w/.agents/skills/${name}/SKILL.md`,
    baseDir: `/w/.agents/skills/${name}`,
    providerId: 'project',
    content: `# ${name}\n正文内容`,
    disableModelInvocation: false,
    sections: [],
    ...overrides,
  };
}

async function makeRegistry(skills: readonly Skill[], disabled: ReadonlySet<string> = new Set()) {
  const reg = createSkillsRegistry({ disabledPaths: () => disabled });
  const provider: SkillsProvider = {
    id: 'test',
    roots: [],
    scan: async (): Promise<ProviderScan> => ({ skills, diagnostics: [] }),
  };
  reg.registerProvider(provider);
  await reg.refresh();
  return reg;
}

describe('skillPopupItems（R49 `$` 技能弹层源 + R50 禁用过滤）', () => {
  it('按命中层级 Exact > Prefix > Fuzzy 排序，保留 disableModelInvocation 件，滤用户禁用件，支持 plugin:skill', () => {
    const skills = [
      makeSkill('my-rev', { description: '子序列' }),
      makeSkill('review-all', { description: '前缀' }),
      makeSkill('rev', { description: '精确', disableModelInvocation: true }),
      makeSkill('rev-disabled', { description: '已禁用' }),
      makeSkill('fmt', { providerId: 'plugin:rust', description: '格式化' }),
    ];
    const items = skillPopupItems(skills, 'rev', (s) => s.name === 'rev-disabled');
    expect(items.map((i) => i.replacement)).toEqual(['$rev', '$review-all', '$my-rev']);
    // 冒号限定搜索 plugin:skill
    const byPlugin = skillPopupItems(skills, 'rust:fmt');
    expect(byPlugin.map((i) => i.replacement)).toEqual(['$fmt']);
  });
});

describe('resolveSkillMentionsInText（R49 提交前解析 + R50 禁用拒）', () => {
  it('命中技能包装为 <skill> 具名块且正文不含 `$name`；`$HOME` 与行内数学 `$x$` 与未知词原样保留', async () => {
    const review = makeSkill('review');
    const home = makeSkill('home');
    const reg = await makeRegistry([review, home]);

    const res = resolveSkillMentionsInText('请帮我 $review 这段代码', reg);
    expect(res.resolved).toEqual(['review']);
    expect(res.disabled).toEqual([]);
    expect(res.text).toContain('<skill name="review"');
    expect(res.text).toContain('正文内容');
    expect(res.text).toContain('请帮我 这段代码');
    expect(res.text).not.toContain('$review');

    // 全大写常见 env 名 $HOME 原样不解析（即使存在小写 home 技能）
    const envRes = resolveSkillMentionsInText('检查 $HOME 路径', reg);
    expect(envRes.resolved).toEqual([]);
    expect(envRes.text).toBe('检查 $HOME 路径');

    // 行内数学 $review$ 不互吃
    const mathRes = resolveSkillMentionsInText('公式 $review$ 不解析', reg);
    expect(mathRes.resolved).toEqual([]);
    expect(mathRes.text).toBe('公式 $review$ 不解析');

    // 未知技能原样
    const unknownRes = resolveSkillMentionsInText('你好 $nope 世界', reg);
    expect(unknownRes.resolved).toEqual([]);
    expect(unknownRes.text).toBe('你好 $nope 世界');
  });

  it('用户禁用件不注入且记入 disabled 供调用方拒载指路 /skills（R50）', async () => {
    const review = makeSkill('review');
    const reg = await makeRegistry([review], new Set([review.baseDir]));
    const res = resolveSkillMentionsInText('$review 看看', reg);
    expect(res.resolved).toEqual([]);
    expect(res.disabled).toEqual(['review']);
    expect(res.text).toBe('$review 看看');
  });

  it('同名多命中遵循 registry first-wins', async () => {
    const high = makeSkill('dup', { providerId: 'project', content: '高优先正文' });
    const low = makeSkill('dup', { providerId: 'user', content: '低优先正文' });
    const reg = await makeRegistry([high, low]);
    const res = resolveSkillMentionsInText('$dup', reg);
    expect(res.text).toContain('高优先正文');
    expect(res.text).not.toContain('低优先正文');
  });
});
