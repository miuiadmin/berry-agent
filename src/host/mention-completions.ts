/**
 * host/mention-completions — 统一提及弹层目录源（R38——2026-12-02 TUI 对标
 * Codex 批，07 §4.1 L211 补全弹层条批注「统一提及弹层」；审计 popups-001 /
 * popups-006）+ R47 / R48 规范先行批 3a 细则（2026-12-03）。
 *
 * `@` 弹层并流三类来源——文件 / 目录（FileMentionSource 现件）、技能、插件。
 * 技能与插件两目录归本件铸造，与文件源经 mergeMentionItems 合流**成单表再过滤
 * 排序**后注入 autocomplete.mentions（路由序不变——并流不改路由）。
 * 对标 codex tui/src/bottom_pane/mentions_v2/search_catalog.rs:16-116
 * （build_search_catalog）与 filter.rs:13-95（filtered_candidates / sort_rows）：
 * - **技能**：skills registry 读面，**不过滤 disable-model-invocation**（L297 显式
 *   调用律同判——作者侧隐藏只对模型清单滤）；命中**用户侧禁用集**（R50）者滤除；
 *   显示名 = `metadata.display_name` 或 `name (<plugin-id>)`（归属插件的技能）、
 *   描述 = `metadata.short_description` 否则 description；搜索词 [name, 显示名]；
 *   replacement `$name`（尾空格归弹层分隔符律——紧跟标点去尾空格，R49）；
 * - **插件**：LoadReport.activated（mounted）插件——skipped 不入（R48 翻档：原并
 *   列 skipped 退役）；显示名取 manifest `label`（缺席回落 id）、描述回落能力摘要
 *   「插件 · N 技能 · N MCP」、搜索词 [id, label]（账本 market.name 读面未暴露——
 *   留接缝登记）、replacement `@<label>`（阶段一纯文本原样送模型——消费面挂账）；
 * - **去重律**：归属已列插件的技能不重复列（providerId `plugin:<id>` 为归属判据）；
 * - **排序律（R47）**：类型分层 Plugin > Skill > Task > File | Dir；空查询 = 目录序
 *   （源序不重排）；非空查询同层内——工具候选显示名命中优先、再按跨度分（越小
 *   越靠前）、再按显示名；文件候选按 `fileScore`（越小越靠前）；
 * - **空查询 `@` 只列技能与插件目录**（文件腿仅在有匹配时显示——mergeMentionItems
 *   对空查询丢弃文件行）；
 * - **每查询现取**（取值器闭包——与 live-completions per-query 律一致，不缓存）；
 *   依赖缺席 = 诚实缺席（该类零条目——不虚报）。
 */
import { fuzzyMatchScore, toolScore, type AutocompleteItem, type AutocompleteItemKind } from '../channels/index.js';
import type { Skill } from '../../plugins/skills/index.js';

/** 插件归属技能的 provider id 前缀（assembly 注册形 `plugin:<id>`——单源镜像） */
export const PLUGIN_SKILL_PROVIDER_PREFIX = 'plugin:';

/** 目录源读到的技能子集形（Skill 子集——registry.list() 快照直赋；R48 增 metadata 读位） */
export type MentionSkill = Pick<Skill, 'name' | 'description' | 'disableModelInvocation' | 'providerId'> &
  Partial<Pick<Skill, 'metadata'>>;

/**
 * 目录源依赖（装配位注入——三取值器均可缺席，缺席 = 对应类诚实缺席）。每查询
 * 现取：skills 取 registry.list() 快照（refresh 即新代）、pluginReport 取装载面
 * 报告（/reload 换代即新投影）、isSkillDisabled 取用户侧禁用集（R50）。
 */
export interface MentionCatalogDeps {
  /** 技能清单取值器（undefined = skills 件缺席） */
  readonly skills?: () => readonly MentionSkill[] | undefined;
  /**
   * 插件装载面报告取值器（LoadReport 子集形——R48 起只消费 activated；条目可选携
   * manifest label 与 MCP 服务器计数供显示名与能力摘要；undefined = 报告不可达）
   */
  readonly pluginReport?: () =>
    | {
        readonly activated: readonly { readonly id: string; readonly label?: string; readonly mcpServers?: number }[];
        readonly skipped: readonly { readonly id: string; reason?: string }[];
      }
    | undefined;
  /** 用户侧禁用技能判定（R50——装配位透传 registry.isDisabled；缺席 = 不滤） */
  readonly isSkillDisabled?: (skill: MentionSkill) => boolean;
}

/** 描述折行归一（清单行单行化——与 render.ts normalizeDescription 同律） */
function normalizeDescription(description: string): string {
  return description.replace(/\s+/g, ' ').trim();
}

/** metadata 字段安全读（string 位才采——形状非法缺席） */
function metaString(skill: MentionSkill, key: string): string | undefined {
  const meta = skill.metadata;
  const value = meta !== undefined ? meta[key] : undefined;
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** 技能显示名（R48——codex skills_helpers.rs skill_display_name：display_name 或 `name (plugin)`） */
export function skillDisplayName(skill: MentionSkill): string {
  const display = metaString(skill, 'display_name');
  if (display !== undefined) return display;
  if (skill.providerId.startsWith(PLUGIN_SKILL_PROVIDER_PREFIX)) {
    const pluginId = skill.providerId.slice(PLUGIN_SKILL_PROVIDER_PREFIX.length);
    if (pluginId !== '') return `${skill.name} (${pluginId})`;
  }
  return skill.name;
}

/**
 * 插件条目铸造（R48）：只取 activated；label = manifest label（缺席回落 id）、
 * replacement `@<label>`、secondary = 能力摘要「插件 · N 技能 · N MCP」（技能数 =
 * 归属该插件的在册技能数）。query 过滤走 toolScore（显示名 / 搜索词）。
 */
export function pluginMentionItems(
  report: {
    readonly activated: readonly { readonly id: string; readonly label?: string; readonly mcpServers?: number }[];
  },
  skillCountByPlugin: ReadonlyMap<string, number>,
  query: string,
): readonly AutocompleteItem[] {
  const out: AutocompleteItem[] = [];
  for (const entry of report.activated) {
    const label = entry.label !== undefined && entry.label.trim() !== '' ? entry.label.trim() : entry.id;
    const searchTerms = entry.id === label ? [entry.id] : [entry.id, label];
    const match = toolScore(label, searchTerms, query);
    if (match === null) continue;
    const skillCount = skillCountByPlugin.get(entry.id) ?? 0;
    const mcpCount = entry.mcpServers ?? 0;
    out.push({
      label,
      kind: 'plugin',
      secondary: `插件 · ${skillCount} 技能 · ${mcpCount} MCP`,
      replacement: `@${label}`,
      score: match.score,
      nameMatched: match.nameMatched,
    });
  }
  return out;
}

/**
 * 技能条目铸造（R48）：不过滤 disable-model-invocation；滤用户侧禁用集；归属已列
 * 插件者去重；显示名 / 描述 / 搜索词 / replacement 见头注。
 */
export function skillMentionItems(
  skills: readonly MentionSkill[],
  pluginIds: ReadonlySet<string>,
  query: string,
  isSkillDisabled?: (skill: MentionSkill) => boolean,
): readonly AutocompleteItem[] {
  const visible = skills.filter((skill) => {
    if (isSkillDisabled?.(skill) === true) return false;
    // 归属去重：providerId 形 `plugin:<id>` 且 id 在已列插件集——由插件条目代表
    if (skill.providerId.startsWith(PLUGIN_SKILL_PROVIDER_PREFIX)) {
      return !pluginIds.has(skill.providerId.slice(PLUGIN_SKILL_PROVIDER_PREFIX.length));
    }
    return true;
  });
  const out: AutocompleteItem[] = [];
  for (const skill of visible) {
    const displayName = skillDisplayName(skill);
    const searchTerms = displayName === skill.name ? [skill.name] : [skill.name, displayName];
    const match = toolScore(displayName, searchTerms, query);
    if (match === null) continue;
    const description = normalizeDescription(metaString(skill, 'short_description') ?? skill.description);
    out.push({
      label: displayName,
      kind: 'skill',
      ...(description !== '' ? { secondary: description } : {}),
      replacement: `$${skill.name}`,
      score: match.score,
      nameMatched: match.nameMatched,
    });
  }
  return out;
}

/**
 * 目录条目（插件 → 技能，R47 类型分层序）：每查询现取三取值器；依赖缺席的类零条目。
 */
export function mentionCatalogItems(query: string, deps: MentionCatalogDeps): readonly AutocompleteItem[] {
  const report = deps.pluginReport?.();
  const skills = deps.skills?.();
  const skillCountByPlugin = new Map<string, number>();
  for (const skill of skills ?? []) {
    if (skill.providerId.startsWith(PLUGIN_SKILL_PROVIDER_PREFIX)) {
      const id = skill.providerId.slice(PLUGIN_SKILL_PROVIDER_PREFIX.length);
      skillCountByPlugin.set(id, (skillCountByPlugin.get(id) ?? 0) + 1);
    }
  }
  const pluginIds = new Set((report?.activated ?? []).map((entry) => entry.id));
  const plugins = report === undefined ? [] : pluginMentionItems(report, skillCountByPlugin, query);
  const skillItems = skills === undefined ? [] : skillMentionItems(skills, pluginIds, query, deps.isSkillDisabled);
  return [...plugins, ...skillItems];
}

/** 类型分层序（R47——codex filter.rs:65-70 type_order：Plugin > Skill > Task > File | Dir） */
const TYPE_RANK: Readonly<Record<AutocompleteItemKind, number>> = Object.freeze({
  plugin: 0,
  skill: 1,
  task: 2,
  file: 3,
  dir: 3,
});

/**
 * 并流单表排序（R47——codex filter.rs sort_rows）：类型分层 → 空查询保目录序 /
 * 非空查询同层内工具候选（显示名命中优先、跨度分、显示名）与文件候选（跨度分）。
 * 稳定排序（同层同分保源序）。
 */
export function rankMentionItems(items: readonly AutocompleteItem[], query: string): readonly AutocompleteItem[] {
  if (query === '') return items; // 空查询 = 目录序（文件腿此时无行）
  const indexed = items.map((item, order) => ({ item, order }));
  indexed.sort((a, b) => {
    const ka = a.item.kind;
    const kb = b.item.kind;
    const ra = ka === undefined ? 3 : TYPE_RANK[ka];
    const rb = kb === undefined ? 3 : TYPE_RANK[kb];
    if (ra !== rb) return ra - rb;
    const aTool = ka === 'plugin' || ka === 'skill' || ka === 'task';
    const bTool = kb === 'plugin' || kb === 'skill' || kb === 'task';
    if (aTool && bTool) {
      // 显示名命中优先于仅次级词命中；再按跨度分（小者先）；再按显示名
      const nm = Number(b.item.nameMatched === true) - Number(a.item.nameMatched === true);
      if (nm !== 0) return nm;
      const sa = a.item.score ?? 0;
      const sb = b.item.score ?? 0;
      if (sa !== sb) return sa - sb;
      return a.item.label.localeCompare(b.item.label) || a.order - b.order;
    }
    if (!aTool && !bTool) {
      // 文件候选：跨度分（fileScore——basename 加成含于分值）小者先，同分保源序
      return (a.item.score ?? 0) - (b.item.score ?? 0) || a.order - b.order;
    }
    return a.order - b.order;
  });
  return indexed.map((entry) => entry.item);
}

/** 跨度分回射（测试与装配位观测面——命中位序；不中 null） */
export function mentionHitIndices(label: string, query: string): readonly number[] | null {
  return fuzzyMatchScore(label, query)?.indices ?? null;
}

/**
 * 文件源与目录合流（装配位 mentions 闭包消费）：目录在前、文件在后，经 rankMentionItems
 * 成单表排序；union 两腿透传——同步源仍同步（数组快路零扰动）、异步源（全库索引
 * Promise）then 合流。**空查询只列目录**（R48——文件腿仅在有匹配时显示）。
 */
export function mergeMentionItems(
  files: readonly AutocompleteItem[] | Promise<readonly AutocompleteItem[]>,
  catalog: readonly AutocompleteItem[],
  query = 'x',
): readonly AutocompleteItem[] | Promise<readonly AutocompleteItem[]> {
  const merge = (fileItems: readonly AutocompleteItem[]): readonly AutocompleteItem[] =>
    rankMentionItems([...catalog, ...(query === '' ? [] : fileItems)], query);
  if (typeof (files as Promise<readonly AutocompleteItem[]>).then === 'function') {
    return (files as Promise<readonly AutocompleteItem[]>).then(merge);
  }
  return merge(files as readonly AutocompleteItem[]);
}
