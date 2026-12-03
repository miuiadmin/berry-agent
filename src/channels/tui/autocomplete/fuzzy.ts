/**
 * fuzzy 子序列过滤与跨度评分（07 §4.1 R6 批 10j + R47 规范先行批 3a 翻档）。
 *
 * - **命令源三档排序律（R47）**：Exact（大小写不敏感精确相等）> 前缀（startsWith）
 *   > 子序列（isSubsequence），各组内保持源序（命令呈现序表 `PRESENTATION_ORDER`
 *   等）。子序列档作为 berry 独有能力保留。
 * - **跨度评分（R47——对标 codex utils/fuzzy-match/src/lib.rs）**：
 *   - `fuzzyMatchScore`：返回命中原文位序与跨度分 `max(0, (last - first + 1) - needleLen)`，
 *     首位命中（`first === 0`）再减 100（越小越靠前）；
 *   - `toolScore`：先配显示名（`nameMatched: true`），不中再配次级搜索词取最小分；
 *   - `fileScore`：全路径跨度分叠加 basename 三档加成（精确 basename -300 / 前缀
 *     basename -200 / 子序列 basename -100 + basename 跨度分），越小越靠前。
 * 纯函数零依赖——channels 与 host 装配位共用单源。
 */

/** 逐码点小写化并构建 lower UTF-16 坐标 → 原文 UTF-16 坐标的回射表（防 İ 等膨胀码点错位） */
function lowerWithOrigin(candidate: string): { readonly hay: string; readonly origin: readonly number[] } {
  let hay = '';
  const origin: number[] = [];
  let pos = 0;
  while (pos < candidate.length) {
    const cp = candidate.codePointAt(pos)!;
    const width = cp > 0xffff ? 2 : 1; // 代理对整宽（emoji 等——小写恒自身）
    const piece = candidate.slice(pos, pos + width).toLowerCase();
    for (let k = 0; k < piece.length; k++) origin.push(pos);
    hay += piece;
    pos += width;
  }
  return { hay, origin };
}

/** 跨度匹配产物（R47：原文命中位序 + 跨度分，越小越靠前） */
export interface FuzzyScoreMatch {
  readonly indices: readonly number[];
  readonly score: number;
}

/**
 * 跨度评分匹配（R47——对标 codex utils/fuzzy-match/src/lib.rs:12-64）：
 * greedy 左射子序列匹配（大小写不敏感），返回原文 UTF-16 位序与跨度分。
 * - 分值公式：`window = max(0, (lastLowerPos - firstLowerPos + 1) - needleLen)`，
 *   首位命中（`firstLowerPos === 0`）再减 100；
 * - 空 needle 返回 `{ indices: [], score: Number.MAX_SAFE_INTEGER }`；
 * - 不命中返回 null。
 */
export function fuzzyMatchScore(candidate: string, needle: string): FuzzyScoreMatch | null {
  if (needle === '') return { indices: [], score: Number.MAX_SAFE_INTEGER };
  const { hay, origin } = lowerWithOrigin(candidate);
  const seek = needle.toLowerCase();
  const positions: number[] = [];
  let firstLower = -1;
  let lastLower = -1;
  let needleChars = 0;
  let from = 0;
  for (const ch of seek) {
    const idx = hay.indexOf(ch, from);
    if (idx === -1) return null;
    if (firstLower === -1) firstLower = idx;
    lastLower = idx;
    needleChars += ch.length;
    positions.push(origin[idx]!);
    from = idx + ch.length;
  }
  if (firstLower === -1) return null;
  const window = Math.max(0, lastLower - firstLower + 1 - needleChars);
  const score = firstLower === 0 ? window - 100 : window;
  return { indices: positions, score };
}

/**
 * 子序列判定（大小写不敏感）：needle 各字符按序在 candidate 中出现。
 * 空 needle 恒真（全量——消费方按前缀组整收）。布尔面 = 游程面
 * subsequenceMatchRanges 的退化（单源委托——两函数同判据同实现）。
 */
export function isSubsequence(candidate: string, needle: string): boolean {
  if (needle === '') return true; // 空查询恒真（全量——过滤语义）；游程面空 needle 返 null（呈现语义——无位可亮，两义分立）
  return subsequenceMatchRanges(candidate, needle) !== null;
}

/**
 * 子序列命中游程（挖掘 29 轮批 C 件 a——弹层命中字符 bold 供数）：greedy
 * 左射位序、大小写不敏感，返回 needle 各字符在 candidate 的命中 UTF-16
 * 位序数组；不中或空 needle → null（空查询无命中位可亮——呈现面诚实零 bold 档）。
 */
export function subsequenceMatchRanges(candidate: string, needle: string): readonly number[] | null {
  if (needle === '') return null;
  const hit = fuzzyMatchScore(candidate, needle);
  return hit === null ? null : hit.indices;
}

/** 命中档位（R47 扩为三档）：精确（Exact） / 前缀（意图次强） / 子序列 / 不中（null） */
export type FuzzyHit = 'exact' | 'prefix' | 'subseq';

/** 单候选命中档位（精确 = 大小写不敏感全等；前缀 = startsWith；空查询归 prefix 全量） */
export function fuzzyMatchKind(candidate: string, query: string): FuzzyHit | null {
  if (query === '') return 'prefix'; // 空查询全量——前缀组保源序
  const lowerCandidate = candidate.toLowerCase();
  const lowerQuery = query.toLowerCase();
  if (lowerCandidate === lowerQuery) return 'exact';
  if (lowerCandidate.startsWith(lowerQuery)) return 'prefix';
  return isSubsequence(candidate, query) ? 'subseq' : null;
}

/**
 * 三档过滤（R47——Exact > 前缀 > 子序列，各组内保持源序）：
 * 命令源空查询全量保呈现序，非空时精确命中置顶、前缀命中次之、子序列殿后。
 */
export function fuzzyFilter<T>(items: readonly T[], keyOf: (item: T) => string, query: string): T[] {
  const exactGroup: T[] = [];
  const prefixGroup: T[] = [];
  const subseqGroup: T[] = [];
  for (const item of items) {
    const kind = fuzzyMatchKind(keyOf(item), query);
    if (kind === 'exact') exactGroup.push(item);
    else if (kind === 'prefix') prefixGroup.push(item);
    else if (kind === 'subseq') subseqGroup.push(item);
  }
  return [...exactGroup, ...prefixGroup, ...subseqGroup];
}

/** 工具候选（插件 / 技能）跨度评分结果（R47——对标 codex best_tool_match） */
export interface ToolScoreMatch {
  /** true = 显示名直接命中（优先于仅次级搜索词命中） */
  readonly nameMatched: boolean;
  /** 命中位序（仅显示名命中时有值） */
  readonly indices: readonly number[] | null;
  /** 跨度分（越小越靠前） */
  readonly score: number;
}

/**
 * 工具候选跨度评分（R47——codex mentions_v2/filter.rs:50-62 best_tool_match）：
 * 先配显示名，不中则遍历与显示名不同的 searchTerms 取最小跨度分。
 */
export function toolScore(displayName: string, searchTerms: readonly string[], query: string): ToolScoreMatch | null {
  if (query === '') return { nameMatched: true, indices: null, score: 0 };
  const direct = fuzzyMatchScore(displayName, query);
  if (direct !== null) {
    return { nameMatched: true, indices: direct.indices, score: direct.score };
  }
  let best: number | null = null;
  for (const term of searchTerms) {
    if (term === displayName || term === '') continue;
    const hit = fuzzyMatchScore(term, query);
    if (hit !== null && (best === null || hit.score < best)) {
      best = hit.score;
    }
  }
  return best === null ? null : { nameMatched: false, indices: null, score: best };
}

/**
 * 文件 / 目录候选跨度评分（R47——全路径子序列跨度分 + basename 三档加成，越小越靠前）：
 * 四档严格分离、互不交叉：
 * - basename 精确相等：-1000 档（加路径深度）；
 * - basename 前缀命中：-500 档（加余长与深度，封顶 -301）；
 * - basename 子序列命中：-200 档（加 basename 跨度与深度，封顶 -1）；
 * - 仅跨路径命中：>= 0（全路径跨度分平移至非负 + 路径深度）。
 */
export function fileScore(relPath: string, query: string): number | null {
  if (query === '') return 0;
  const full = fuzzyMatchScore(relPath, query);
  if (full === null) return null;
  const slash = relPath.lastIndexOf('/');
  const base = slash >= 0 ? relPath.slice(slash + 1) : relPath;
  const depth = slash < 0 ? 0 : relPath.split('/').length - 1;
  const lowerBase = base.toLowerCase();
  const lowerQuery = query.toLowerCase();
  if (lowerBase === lowerQuery) {
    return -1000 + depth;
  }
  if (lowerBase.startsWith(lowerQuery)) {
    return -500 + Math.min(199, base.length - query.length + depth);
  }
  const baseHit = fuzzyMatchScore(base, query);
  if (baseHit !== null) {
    // baseHit.score 最小 -100（首字命中且零空洞），平移 +100 后恒 >= 0，封顶 199 不越档
    const normalized = Math.max(0, baseHit.score + 100);
    return -200 + Math.min(199, normalized + depth);
  }
  // full.score 最小 -100，平移 +100 后恒 >= 0（严格在 basename 命中档之后）
  return Math.max(0, full.score + 100) + depth;
}
