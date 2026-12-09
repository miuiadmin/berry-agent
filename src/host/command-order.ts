/**
 * host/command-order — 斜杠命令呈现序表单源（R47——2026-12-03 TUI 对标 Codex
 * 批 3a 规范先行，07 §4.1 L211 / L288 对端）。
 *
 * 单源律：命令弹层空查询序与 `/help` 命令册条目序同取 `PRESENTATION_ORDER`
 * （对标 codex tui/src/slash_command.rs 枚举呈现序裁到 berry 命令集——`/model`
 * 恒首位；未入表的第三方插件命令按注册序殿后）。
 *
 * `mergeCommandItems` 先按 `PRESENTATION_ORDER` 排定源序、滤除 `hidden` 条目，
 * 再经 `fuzzyFilter`（Exact > 前缀 > 子序列，各组内保呈现序）产出命令补全条目。
 */
import { fuzzyFilter, type AutocompleteItem } from '../channels/index.js';

/** 命令呈现条目最小形（通道命令表 / TUI 本地命令族 / 退出词三源共用） */
export interface CommandPresentationEntry {
  readonly name: string;
  readonly description?: string;
  readonly hidden?: boolean;
  /** Tab 即派发位（R25 ① 例外——如 `/skills`） */
  readonly dispatchOnTab?: boolean;
}

/**
 * 斜杠命令呈现序表单源（R47——`/model` 恒首位；按 codex SlashCommand 常用度序裁到
 * berry 命令全集，未列命令按注册序追加在表尾）。
 */
export const PRESENTATION_ORDER: readonly string[] = Object.freeze([
  'model',
  'permissions',
  'vim',
  'memory',
  'skills',
  'memory-import',
  'rename',
  'new',
  'delete',
  'resume',
  'sessions',
  'compact',
  'goal',
  'copy',
  'export',
  'memory-export',
  'tui',
  'diff',
  'status',
  'usage',
  'debug',
  'theme',
  'plugins',
  'marketplace',
  'credentials',
  'exit',
  'feedback',
  'jobs',
  'thinking',
  'setup',
  'guide',
  'help',
  'history',
  'calls',
  'doors',
  'approval',
  'tick',
  'rewind',
  'browser',
  'reload',
  'update',
  'danger',
]);

/** 命令名 → 呈现序下标（O(1) 查找单源） */
const PRESENTATION_RANK: ReadonlyMap<string, number> = new Map(PRESENTATION_ORDER.map((name, index) => [name, index]));

/**
 * 按呈现序表单源排序（稳定排序——表内按 `PRESENTATION_ORDER` 序、表外保原注册序；
 * 同名去重先到先得防多源并流重复）。
 */
export function sortCommandsByPresentationOrder<T extends { readonly name: string }>(entries: readonly T[]): T[] {
  const seen = new Set<string>();
  const indexed: Array<{ readonly entry: T; readonly rank: number; readonly order: number }> = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    if (seen.has(entry.name)) continue;
    seen.add(entry.name);
    indexed.push({
      entry,
      rank: PRESENTATION_RANK.get(entry.name) ?? Number.MAX_SAFE_INTEGER,
      order: i,
    });
  }
  indexed.sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.order - b.order));
  return indexed.map((item) => item.entry);
}

/**
 * 合并多源命令表并按呈现序 + 三档排序律（Exact > 前缀 > 子序列）生成补全条目：
 * - 隐藏件（`hidden === true`，含 `skill:*` 与隐藏别名）统一滤除；
 * - 空查询维持 `PRESENTATION_ORDER` 呈现序（`/model` 首位）；
 * - 非空查询 Exact 置顶、前缀次之、子序列殿后，各组内保呈现序。
 */
export function mergeCommandItems(
  entries: readonly CommandPresentationEntry[],
  query: string,
): readonly AutocompleteItem[] {
  const visible = sortCommandsByPresentationOrder(entries.filter((entry) => entry.hidden !== true));
  return fuzzyFilter(visible, (entry) => entry.name, query).map((entry) => ({
    label: `/${entry.name}`,
    ...(entry.description !== undefined ? { detail: entry.description } : {}),
    replacement: `/${entry.name} `,
    ...(entry.dispatchOnTab === true ? { dispatchOnTab: true } : {}),
  }));
}
