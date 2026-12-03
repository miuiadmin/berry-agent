/**
 * host/skill-mentions — `$` 技能提及补全源与 host 提交前解析单源（R49——2026-12-03
 * TUI 对标 Codex 批 3a 规范先行，07 §4.1 L211 / 06 §11.5(b) 对端）。
 *
 * 两职合一：
 * 1. `skillPopupItems`：`$` 第四补全源条目铸造——过滤用户禁用集（R50，不过滤作者侧
 *    `disableModelInvocation`），支持 `plugin:skill` 冒号限定搜索，按 R49 排序律
 *    （命中层级 Exact > Prefix > Fuzzy > 有名命中 > 跨度分 > 目录序；频次文件 P3 后置）
 *    产出 `AutocompleteItem[]`（replacement `$name`，尾空格与标点由 popup 分隔符律执法）；
 * 2. `resolveSkillMentionsInText`：TUI composer 提交前把 `$name` 提及解析为
 *    `formatSkillInvocation` / `formatSkillBlock` 具名块（`$name` 从送模型文本剥除、
 *    常见全大写 env 名不解析、行内数学闭合 `$x$` 不解析、同名多命中 registry first-wins、
 *    用户禁用件拒载收集由调用方呈报）。非用户输入路径（如跟进建议）不调用本函数。
 */
import { isCommonEnvVar, isMentionNameChar, toolScore, type AutocompleteItem } from '../channels/index.js';
import {
  formatSkillBlock,
  formatSkillInvocation,
  type Skill,
  type SkillsRegistry,
} from '../../plugins/skills/index.js';
import { PLUGIN_SKILL_PROVIDER_PREFIX, skillDisplayName, type MentionSkill } from './mention-completions.js';

/** 技能命中层级（R49——对标 codex bottom_pane/skill_popup.rs:47-90 MatchTier） */
const enum SkillMatchTier {
  Exact = 0,
  Prefix = 1,
  Fuzzy = 2,
}

/** 技能元数据字符串安全读 */
function metaText(skill: MentionSkill, key: string): string | undefined {
  const val = skill.metadata?.[key];
  return typeof val === 'string' && val.trim() !== '' ? val.trim() : undefined;
}

/** 描述单行归一 */
function cleanDescription(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** 计算技能在 query 下的最优命中层级（对照显示名、技能名、plugin:skill 限定名） */
function skillMatchTier(
  displayName: string,
  skillName: string,
  qualified: string | null,
  lowerQuery: string,
): SkillMatchTier {
  if (lowerQuery === '') return SkillMatchTier.Fuzzy;
  const candidates = [displayName.toLowerCase(), skillName.toLowerCase()];
  if (qualified !== null) candidates.push(qualified.toLowerCase());
  if (candidates.some((c) => c === lowerQuery)) return SkillMatchTier.Exact;
  if (candidates.some((c) => c.startsWith(lowerQuery))) return SkillMatchTier.Prefix;
  return SkillMatchTier.Fuzzy;
}

/**
 * `$` 技能提及弹层补全源（R49 第四源 + R50 用户禁用集同滤）：
 * - 不过滤作者侧 `disableModelInvocation`；
 * - 滤除用户侧 `skillsDisabled`（经 `isSkillDisabled`）；
 * - 排序：命中层级（Exact > Prefix > Fuzzy）> 有名命中 > 跨度分 > 目录序。
 */
export function skillPopupItems(
  skills: readonly MentionSkill[],
  query: string,
  isSkillDisabled?: (skill: MentionSkill) => boolean,
): readonly AutocompleteItem[] {
  const filter = query.trim();
  const lowerFilter = filter.toLowerCase();
  const matched: Array<{
    readonly item: AutocompleteItem;
    readonly tier: SkillMatchTier;
    readonly nameMatched: boolean;
    readonly score: number;
    readonly order: number;
  }> = [];

  for (let i = 0; i < skills.length; i++) {
    const skill = skills[i]!;
    if (isSkillDisabled?.(skill) === true) continue;
    const displayName = skillDisplayName(skill);
    const pluginId = skill.providerId.startsWith(PLUGIN_SKILL_PROVIDER_PREFIX)
      ? skill.providerId.slice(PLUGIN_SKILL_PROVIDER_PREFIX.length)
      : null;
    const qualified = pluginId !== null && pluginId !== '' ? `${pluginId}:${skill.name}` : null;
    const searchTerms = [
      skill.name,
      ...(displayName !== skill.name ? [displayName] : []),
      ...(qualified ? [qualified] : []),
    ];
    const hit = toolScore(displayName, searchTerms, filter);
    if (hit === null) continue;
    const description = cleanDescription(metaText(skill, 'short_description') ?? skill.description);
    matched.push({
      item: {
        label: displayName,
        kind: 'skill',
        ...(description !== '' ? { secondary: description, detail: description } : {}),
        replacement: `$${skill.name}`,
        score: hit.score,
        nameMatched: hit.nameMatched,
      },
      tier: skillMatchTier(displayName, skill.name, qualified, lowerFilter),
      nameMatched: hit.nameMatched,
      score: hit.score,
      order: i,
    });
  }

  if (filter !== '') {
    matched.sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      const nm = Number(b.nameMatched) - Number(a.nameMatched);
      if (nm !== 0) return nm;
      if (a.score !== b.score) return a.score - b.score;
      return a.order - b.order;
    });
  }
  return matched.map((m) => m.item);
}

/** `$name` 提交前解析结果（R49 + R50 禁用拒） */
export interface SkillMentionResolution {
  /** 送模型文本（命中技能已包装为 `<skill>` 具名块且 `$name` 已剥除） */
  readonly text: string;
  /** 本次解析注入的技能名列表（按文本出现序去重） */
  readonly resolved: readonly string[];
  /** 命中但被用户禁用的技能名列表（R50——调用方呈报拒载指路 `/skills`） */
  readonly disabled: readonly string[];
}

/** 按 `$token` 解析技能（支持 `plugin:skill` 冒号限定与常规 first-wins `registry.get`） */
function lookupSkillForMention(token: string, registry: Pick<SkillsRegistry, 'get' | 'list'>): Skill | undefined {
  const colon = token.indexOf(':');
  if (colon > 0 && colon < token.length - 1) {
    const pluginId = token.slice(0, colon);
    const skillName = token.slice(colon + 1);
    const prefix = `${PLUGIN_SKILL_PROVIDER_PREFIX}${pluginId}`;
    const byPlugin = registry.list().find((s) => s.providerId === prefix && s.name === skillName);
    if (byPlugin !== undefined) return byPlugin;
  }
  return registry.get(token);
}

/**
 * 提交前解析 `$name` 技能提及（R49——06 §11.5(b) 与 07 §4.1 L211 规范先行批 3a）：
 * - 扫描独立 `$name`（支持 `plugin:skill` 冒号限定）；
 * - 常见全大写 env 名（`$HOME` / `$PATH` 等）不解析；
 * - 紧跟闭合 `$`（行内数学 `$x$`）不解析，防与 R07 互吃；
 * - 未注册名称原样保留；
 * - 命中用户禁用集（R50）记入 `disabled`、不注入；
 * - 命中启用技能从正文剥除 `$name`（及紧随的单个水平空格），并按 `formatSkillInvocation`
 *   形包装注入（多技能按出现序去重拼块 + 剩余正文尾段）。
 */
export function resolveSkillMentionsInText(
  text: string,
  registry: Pick<SkillsRegistry, 'get' | 'list' | 'isDisabled'>,
): SkillMentionResolution {
  if (!text.includes('$')) return { text, resolved: [], disabled: [] };

  const resolvedSkills: Skill[] = [];
  const resolvedNames = new Set<string>();
  const disabledNames: string[] = [];
  const disabledSet = new Set<string>();
  let stripped = '';
  let i = 0;

  while (i < text.length) {
    if (text[i] === '$') {
      // 前导必须是行首或非名称字符（防把 `foo$bar` 中间切开）
      const prev = i > 0 ? text[i - 1]! : '';
      const validStart = i === 0 || !isMentionNameChar(prev);
      if (validStart) {
        let end = i + 1;
        while (end < text.length && (isMentionNameChar(text[end]!) || text[end] === ':')) {
          end++;
        }
        const token = text.slice(i + 1, end);
        const next = end < text.length ? text[end]! : '';
        // 紧跟闭合 `$`（行内数学 `$x$`）不解析，防与 R07 互吃
        const validEnd = token.length > 0 && next !== '$' && !isMentionNameChar(next);
        const isEnv = token.length > 0 && !/[a-z]/.test(token) && isCommonEnvVar(token);
        if (validEnd && !isEnv) {
          const skill = lookupSkillForMention(token, registry);
          if (skill !== undefined) {
            if (registry.isDisabled(skill)) {
              if (!disabledSet.has(skill.name)) {
                disabledSet.add(skill.name);
                disabledNames.push(skill.name);
              }
              stripped += text.slice(i, end);
              i = end;
              continue;
            }
            if (!resolvedNames.has(skill.name)) {
              resolvedNames.add(skill.name);
              resolvedSkills.push(skill);
            }
            // 从可见文本剥除 `$token` 及紧随的单个水平空格（`$name` 对模型不可见）
            i = end;
            if (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++;
            continue;
          }
        }
      }
    }
    stripped += text[i]!;
    i++;
  }

  if (resolvedSkills.length === 0) {
    return { text, resolved: [], disabled: disabledNames };
  }

  const remaining = stripped.trim();
  const output =
    resolvedSkills.length === 1
      ? formatSkillInvocation(resolvedSkills[0]!, remaining !== '' ? remaining : undefined)
      : [
          ...resolvedSkills.map((skill) => formatSkillBlock(skill, skill.content)),
          ...(remaining !== '' ? [remaining] : []),
        ].join('\n\n');

  return {
    text: output,
    resolved: resolvedSkills.map((s) => s.name),
    disabled: disabledNames,
  };
}
