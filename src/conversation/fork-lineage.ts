/**
 * conversation/fork-lineage——分叉会话血缘呈现的 conversation 层单源 helper
 * （07 §4.1 L283 R187 翻档条款「血缘呈现 = 转录 durable 血缘块（fork 时落
 * notice）+ 头卡血缘行 + /sessions 行后缀」；05 §9 L565「无名 fork 缺省题
 * `<父题>（分叉）`」；2026-12-03 TUI 对标 Codex 批 3d 规范先行 Wave 7）。
 *
 * 落点纪律——血缘 notice 落在**消费位**而非 `SessionManager.fork` 体内：05
 * §5.2 fork 露头契约「新会话首条新 append 事件的 seq = seedLength」与种子形状
 * （前缀 + end-seed 尾条）是机制面不变式（既有五锁在案），体内 append 会把血缘
 * 块顶成首条新事件、`firstAppendSeq` 失真——机制零改动，血缘块是纯新消费方
 * 的第一笔 append。现行全部 fork 入口同接本 helper（TUI `/fork`、`/cd` fork
 * 路、回看器 forkBeforeMessage、CLI `sessions fork`、`run --fork`、
 * `/rewind restore → checkpointFork`——六入口）——各入口落码位见 host 装配面。
 *
 * 三件：
 *  - **血缘 notice** appendForkLineageNotice：宿主 `session/notice` info 事件
 *    （05 §1.1 词汇——单写者律：写点恒在 host 装配位调用，本件只是拼装位）。
 *    data 在 `{level, text}` 之上携可选 `lineage` 结构位 `{parentId, parentTitle?}`
 *    ——呈现面（transcript notice 块）据此把父题与短 id 着 accent（规范「名与
 *    id 用 accent 强调」）；text 自身即完整文案（导出 / 回看 / 非结构消费方照常
 *    可读）。父行已删 / 无题 → 只给短 id、data 不携 parentTitle 键。
 *  - **无名 fork 缺省题** forkDefaultTitleOf：`<父题>（分叉）`——净化 + 200 帽
 *    沿 clampTitleText 单源，帽内保全尾缀（父题按码点自尾裁到 200 − 4）；
 *    父题缺席不造假题（undefined——由 `manager.fork` 在 options.title 缺席时
 *    消费）；自动标题首轮生成后覆盖（R182，不在本批）。
 *  - **短 id** forkLineageShortIdOf：8 位前缀（与呈现层 shortIdOf 同值——
 *    channels/tui 禁 import conversation，呈现层自截；两处同值由本文件头注绑定）。
 */
import type { SessionLog } from '../session/index.js';
import { FIRST_QUESTION_SUMMARY_MAX_CHARS, clampTitleText } from '../persist/index.js';

/**
 * 血缘结构位（session/notice 事件 data.lineage——呈现面 accent 段判据；collect
 * 读面 NoticeEntry.lineage 同形透传）。
 */
export interface ForkLineageMark {
  /** 父会话 id（全形——呈现面自截短 id） */
  readonly parentId: string;
  /** 父展示题（父行已删 / 无题 = 缺席——文案只给短 id） */
  readonly parentTitle?: string;
}

/** 短 id 前缀长度（与呈现层 shortIdOf、persist resolveSessionTarget 前缀下限同值） */
const SHORT_ID_LENGTH = 8;

/** 无名 fork 缺省题尾缀（05 L565 明文） */
const FORK_TITLE_SUFFIX = '（分叉）';

/** 父短 id（8 位前缀——呈现层 shortIdOf 同形） */
export function forkLineageShortIdOf(sessionId: string): string {
  return sessionId.slice(0, SHORT_ID_LENGTH);
}

/** 父题有效判据（非 undefined 且非空串——空串视同缺席，sessionDisplayTitleOf 同律） */
function parentTitleOf(mark: ForkLineageMark): string | undefined {
  return mark.parentTitle !== undefined && mark.parentTitle !== '' ? mark.parentTitle : undefined;
}

/**
 * 血缘行文案（`分叉自 <父题> (<父短id>)` / 父题缺席 `分叉自 <父短id>`——头符
 * `• ` 由呈现面按 info 档加，文案自身不含头符）。
 */
export function forkLineageTextOf(mark: ForkLineageMark): string {
  const short = forkLineageShortIdOf(mark.parentId);
  const title = parentTitleOf(mark);
  return title === undefined ? `分叉自 ${short}` : `分叉自 ${title} (${short})`;
}

/**
 * fork 时落宿主 `session/notice` info 血缘块（R187 ①）：写入面即 SessionLog
 * 常规 append（走 write-behind 落库——durable、续接重画仍在）。返回落位 seq
 * （尾锚）。载荷形状 fail-loud 同 appendSessionNotice（level 闭集 / text 串——
 * 本件恒写良形，校验位留给 append 面单源，不在此重复）。
 */
export function appendForkLineageNotice(session: SessionLog, mark: ForkLineageMark): number {
  const text = forkLineageTextOf(mark);
  const title = parentTitleOf(mark);
  session.append('session/notice', {
    level: 'info',
    text,
    lineage: { parentId: mark.parentId, ...(title !== undefined ? { parentTitle: title } : {}) },
  });
  return session.events().length - 1; // 尾锚（append 即数组尾推——appendSessionNotice 同源）
}

/**
 * 无名 fork 缺省题（05 L565 R187 ③）：<父题>（分叉）。父题先经 clampTitleText
 * 净化 + 200 帽（与 /rename、首问快照同一截断界）；加尾缀后仍须 ≤ 200——父题
 * 按码点自尾裁（clampHead 帽以 UTF-16 码元计——循环以码点出栈、以码元长判停，
 * 不劈代理对）；净化归空 / 缺席 → undefined（不造假题）。
 */
export function forkDefaultTitleOf(parentTitle: string | undefined): string | undefined {
  if (parentTitle === undefined) return undefined;
  let head = clampTitleText(parentTitle);
  if (head === '') return undefined;
  while (head.length + FORK_TITLE_SUFFIX.length > FIRST_QUESTION_SUMMARY_MAX_CHARS) {
    const points = Array.from(head);
    points.pop();
    head = points.join('');
  }
  return head + FORK_TITLE_SUFFIX;
}
