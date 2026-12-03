/**
 * persist/session-target——会话目标解析纯函数（07 §5 L563 R178「sessions 族目标参
 * = id 或名」单源；2026-12-03 TUI 对标 Codex 批 3d 规范先行 Wave 7）。
 *
 * 解析序（规范定序，不可翻转）：
 *  ① UUID 精确——id 全等（hex 字母大小写不敏感——UUID v7 恒小写，用户手敲大写
 *     亦认）；
 *  ② ≥8 位短 id 前缀——berry 保留的短 id 寻址形（呈现层 shortIdOf 同为 8 位前缀
 *     ——切换器 / 回执短 id 可直接当目标参）；不足 8 位的串不作前缀解析（防短
 *     串误伤全会话集）；前缀多名即 ambiguous（不落名匹配——定序先于名）；
 *  ③ 人面来源集精确名匹配——展示题 = 显式题优先、首问快照兜底（sessionDisplayTitleOf
 *     读路合并单源——禁各自手写 `??`）；来源限定 origin ∈ conversation / fork /
 *     import（R185 人面来源口径——委派子代理与 trigger 无头会话的题不作寻址名）；
 *     同名多名即 ambiguous（规范「多名报错指路 UUID 消歧」——codex
 *     named_session_lookup.rs「Multiple sessions match … use a session UUID to
 *     disambiguate」同义）。
 *
 * 纯函数零 I/O：候选池由调用方物化传入——CLI 六动词（resume／fork／rename／
 * delete／archive／unarchive）按需选池（archive 查活跃集、unarchive 查归档集、
 * 余查全集——须走全量读面而非 listSessions 100 窗，窗外行的名才可命中）；TUI
 * `/resume <id|名>` 经 conversation-stack 注入（池 = 库行全集 ∪ 活体空白会话
 * 伪行——R175 sessions-045「活体空白会话直达 open 幂等」不被名解析吞）。
 */
import { sessionDisplayTitleOf, type SessionRow } from './store.js';

/**
 * 人面来源集（R185——名匹配的来源限定；与 `/sessions` 清单缺省来源过滤同口径）。
 */
export const HUMAN_SESSION_ORIGINS: ReadonlySet<string> = new Set(['conversation', 'fork', 'import']);

/** 短 id 前缀寻址下限（位——呈现层 shortIdOf 截取长度同值） */
export const SESSION_TARGET_MIN_PREFIX = 8;

/**
 * 候选行窄形（结构子集——库行 SessionRow 直接兼容；活体空白会话「伪行」只需
 * id + origin 两键即可入池）。
 */
export type SessionTargetRow = Pick<SessionRow, 'id' | 'origin'> &
  Partial<Pick<SessionRow, 'title' | 'firstQuestionSummary'>>;

/**
 * 解析结果三态：
 *  - resolved——唯一定位（via 记命中档——回执 / 日志可辨，不参与后续分诊）；
 *  - ambiguous——多名或前缀多名（candidates = 命中候选全列——指路 UUID 消歧的
 *    呈现材料；非空）；
 *  - missing——零命中（含空串 / 全空白目标——调用方按「会话不存在」呈报）。
 */
export type SessionTargetResolution =
  | { readonly status: 'resolved'; readonly sessionId: string; via: 'uuid' | 'prefix' | 'name' }
  | { readonly status: 'ambiguous'; readonly candidates: readonly SessionTargetRow[] }
  | { readonly status: 'missing' };

/**
 * 会话目标解析（UUID → ≥8 位短 id 前缀 → 人面来源精确名）。
 * @param target 目标参原文（首尾空白容忍——CLI argv 与 TUI 词干后实参皆已 trim，
 *   此处再兜一层）
 * @param rows 候选池（调用方按视图 / 来源选池后的全量行）
 */
export function resolveSessionTarget(target: string, rows: readonly SessionTargetRow[]): SessionTargetResolution {
  const needle = target.trim();
  if (needle === '') return { status: 'missing' };
  const lower = needle.toLowerCase();
  // ① UUID 精确
  const exact = rows.find((row) => row.id.toLowerCase() === lower);
  if (exact !== undefined) return { status: 'resolved', sessionId: exact.id, via: 'uuid' };
  // ② ≥8 位短 id 前缀
  if (needle.length >= SESSION_TARGET_MIN_PREFIX) {
    const prefixed = rows.filter((row) => row.id.toLowerCase().startsWith(lower));
    if (prefixed.length === 1) return { status: 'resolved', sessionId: prefixed[0]!.id, via: 'prefix' };
    if (prefixed.length > 1) return { status: 'ambiguous', candidates: prefixed };
  }
  // ③ 人面来源集精确名匹配（展示题合并单源——显式题 ?? 首问快照；空串视同缺席）
  const named = rows.filter(
    (row) => HUMAN_SESSION_ORIGINS.has(row.origin) && (sessionDisplayTitleOf(row) ?? '') === needle,
  );
  if (named.length === 1) return { status: 'resolved', sessionId: named[0]!.id, via: 'name' };
  if (named.length > 1) return { status: 'ambiguous', candidates: named };
  return { status: 'missing' };
}

/**
 * 多名回执的候选呈现行（CLI 与 TUI 回执同形单源）：`<展示题|（无题）> <id>`
 * ——题在前便于人眼辨认、全 id 在后便于直接复制消歧；候选全列不截断（多名形
 * 实际罕见——截断反而不利消歧）。
 */
export function describeSessionTargetCandidates(candidates: readonly SessionTargetRow[]): string {
  return candidates.map((row) => `${sessionDisplayTitleOf(row) ?? '（无题）'} ${row.id}`).join('；');
}
