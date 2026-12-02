/**
 * host/mention-completions — 统一提及弹层目录源（R38——2026-12-02 TUI 对标
 * Codex 批，07 §4.1 L211 补全弹层条批注「统一提及弹层」；审计 popups-001 /
 * popups-006）。
 *
 * `@` 弹层并流三类来源——文件 / 目录（FileMentionSource 现件）、技能、插件。
 * 技能与插件两目录归本件铸造，与文件源在装配位经 mergeMentionItems 合流后注入
 * autocomplete.mentions（路由序 @ 优先 → 命令名 → 参数段不变——并流不改路由）。
 * 对标 codex tui/src/bottom_pane/mentions_v2/search_catalog.rs:16-67
 * （build_search_catalog）与 filter.rs sort_rows（类序 Plugin → Skill → Task →
 * File / Directory；任务提及另案）：
 * - **技能**：技能清单里允许模型调用的（disableModelInvocation 隐藏件不入——与
 *   renderAvailableSkills 清单渲染同判据，plugins/skills/render.ts:60）；替换文本
 *   `$名`（codex skill_candidate insert_text `$name`——与 /skills 副屏回填整块
 *   调用形分立：此处只插名，展开归提交侧另案〔popups-040〕）；
 * - **插件**：已启用与已跳过的（failed 不入可操作面——与 /plugins 尾参位
 *   live-completions 同集）；替换文本 `@名`（名 = 插件 id——装载面报告唯一身份）；
 * - **去重律**：已归属某插件的技能不重复列（providerId `plugin:<id>` 即归属判据
 *   ——assembly 注册形 createDirProvider({ id: `plugin:${row.id}` })；插件条目
 *   代表其技能）；报告缺席时技能按无归属全列（codex「older servers omit plugin
 *   ownership」同守）；
 * - **类序**：插件（已启用 → 已跳过）→ 技能；文件腿在合流位殿后；
 * - **条目位**：kind（plugin / skill）+ secondary（插件 = 启用态词；技能 = 描述
 *   折行归一单行——空描述缺席）；
 * - **每查询现取**（取值器闭包——与 live-completions per-query 律一致，不缓存）；
 *   依赖缺席 = 诚实缺席（该类零条目——不虚报）。
 */
import { fuzzyFilter, type AutocompleteItem } from '../channels/index.js';
import type { Skill } from '../../plugins/skills/index.js';

/** 插件归属技能的 provider id 前缀（assembly 注册形 `plugin:<id>`——单源镜像） */
export const PLUGIN_SKILL_PROVIDER_PREFIX = 'plugin:';

/** 目录源读到的技能子集形（Skill 四键——结构子集，registry.list() 快照直赋） */
export type MentionSkill = Pick<Skill, 'name' | 'description' | 'disableModelInvocation' | 'providerId'>;

/**
 * 目录源依赖（装配位注入——两取值器均可缺席，缺席 = 对应类诚实缺席）。每查询
 * 现取：skills 取 registry.list() 快照（refresh 即新代）、pluginReport 取装载面
 * 报告（/reload 换代即新投影）。
 */
export interface MentionCatalogDeps {
  /** 技能清单取值器（undefined = skills 件缺席） */
  readonly skills?: () => readonly MentionSkill[] | undefined;
  /** 插件装载面报告取值器（LoadReport 子集形——activated ∪ skipped；undefined = 报告不可达） */
  readonly pluginReport?: () =>
    | {
        readonly activated: readonly { readonly id: string }[];
        readonly skipped: readonly { readonly id: string; reason?: string }[];
      }
    | undefined;
}

/** 描述折行归一（清单行单行化——与 render.ts normalizeDescription 同律） */
function normalizeDescription(description: string): string {
  return description.replace(/\s+/g, ' ').trim();
}

/**
 * 插件条目铸造：已启用（activated）→ 已跳过（skipped）序；label = id、replacement
 * `@id`、secondary = 启用态词（跳过件携原因）。query 过滤按 id。
 */
export function pluginMentionItems(
  report: {
    readonly activated: readonly { readonly id: string }[];
    readonly skipped: readonly { readonly id: string; reason?: string }[];
  },
  query: string,
): readonly AutocompleteItem[] {
  const entries: Array<{ id: string; secondary: string }> = [
    ...report.activated.map((entry) => ({ id: entry.id, secondary: '已启用' })),
    ...report.skipped.map((entry) => ({
      id: entry.id,
      secondary: entry.reason !== undefined && entry.reason.trim() !== '' ? `已跳过（${entry.reason}）` : '已跳过',
    })),
  ];
  return fuzzyFilter(entries, (entry) => entry.id, query).map((entry) => ({
    label: entry.id,
    kind: 'plugin',
    secondary: entry.secondary,
    replacement: `@${entry.id}`,
  }));
}

/**
 * 技能条目铸造：允许模型调用的件（隐藏件滤除）→ 归属已列插件者去重（插件条目
 * 代表其技能）→ label = name、replacement `$name`、secondary = 描述（空缺席）。
 */
export function skillMentionItems(
  skills: readonly MentionSkill[],
  pluginIds: ReadonlySet<string>,
  query: string,
): readonly AutocompleteItem[] {
  const visible = skills.filter((skill) => {
    if (skill.disableModelInvocation) return false;
    // 归属去重：providerId 形 `plugin:<id>` 且 id 在已列插件集——由插件条目代表
    if (skill.providerId.startsWith(PLUGIN_SKILL_PROVIDER_PREFIX)) {
      return !pluginIds.has(skill.providerId.slice(PLUGIN_SKILL_PROVIDER_PREFIX.length));
    }
    return true;
  });
  return fuzzyFilter(visible, (skill) => skill.name, query).map((skill) => {
    const description = normalizeDescription(skill.description);
    return {
      label: skill.name,
      kind: 'skill',
      ...(description !== '' ? { secondary: description } : {}),
      replacement: `$${skill.name}`,
    };
  });
}

/**
 * 目录条目（插件 → 技能）：每查询现取两取值器；依赖缺席的类零条目。
 */
export function mentionCatalogItems(query: string, deps: MentionCatalogDeps): readonly AutocompleteItem[] {
  const report = deps.pluginReport?.();
  const plugins = report === undefined ? [] : pluginMentionItems(report, query);
  const skills = deps.skills?.();
  const pluginIds = new Set([...(report?.activated ?? []), ...(report?.skipped ?? [])].map((entry) => entry.id));
  const skillItems = skills === undefined ? [] : skillMentionItems(skills, pluginIds, query);
  return [...plugins, ...skillItems];
}

/**
 * 文件源与目录合流（装配位 mentions 闭包消费）：目录在前、文件在后；union 两腿
 * 透传——同步源仍同步（数组快路零扰动）、异步源（全库索引 Promise）then 合流。
 */
export function mergeMentionItems(
  files: readonly AutocompleteItem[] | Promise<readonly AutocompleteItem[]>,
  catalog: readonly AutocompleteItem[],
): readonly AutocompleteItem[] | Promise<readonly AutocompleteItem[]> {
  if (typeof (files as Promise<readonly AutocompleteItem[]>).then === 'function') {
    return (files as Promise<readonly AutocompleteItem[]>).then((items) => [...catalog, ...items]);
  }
  return [...catalog, ...(files as readonly AutocompleteItem[])];
}
