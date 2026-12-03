/**
 * 字素硬折行单源件（挖掘 49 轮件 A 抽取共享——原 tool-card.ts 私有件迁入）。
 *
 * 内容列硬折行（字素推进硬切）：产出源串 UTF-16 区间随段携带（供游程/段族
 * 交集映射）；与 engine wrapText 分立——wrapText 折点吞空格、续行跳行首
 * 空格（自然文折行语义），本件保真优先（内容对齐是代码 diff 的语义）。
 * 两消费面：tool-card diff 档 diffRowStyledLines（卡内 patch 体）/
 * diff-viewer 超宽行续行（49 轮件 A——/diff 副屏硬折行）。自然文折行段
 * （wrapTextSegments——TUI 对标 Codex 批 R28）消费面 = exec 输出窗展开档
 * 超宽行（词边界折行 + 游程平移）。
 */
import { graphemeWidth, splitGraphemes, tabStopAdvance, wrapText } from '../../engine/index.js';
import type { StyleRun } from '../backend/ansi-rows.js';

/** 硬折行段（text = 段文本；start/end = 源串 UTF-16 闭开区间） */
export interface WrapSegment {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

/**
 * 自然文折行段（TUI 对标 Codex 批 R28——exec 输出窗展开档超宽行折行）：折行
 * 算法单源 = engine wrapText（词边界折行 + CJK 禁则 + 折点吞空格——自然文
 * 语义，与字素硬折行 wrapByGraphemes 分立），产物行逐行回锚到源串 UTF-16
 * 区间供游程平移（mapRunsOntoSegment 同款）。
 *
 * R32（2026-12-02）：wrapText 升级为词优先（FirstFit 词界折 + 超宽词字素切 + URL
 * 感知——engine wrap-words 原语）；本件关其悬挂缩进档（hangingIndent: false——
 * 续行补列不在源串，回锚不变量要求行集 verbatim；codex exec 输出行折行亦无
 * 续行缩入：exec_cell/render.rs:650 output_opts 无 subsequent_indent）。
 *
 * 回锚依据（wrapText 不变量）：折行产物行是消毒后源串的**逐字verbatim 连续
 * 子串且保序**——行与行之间只可能丢掉折点弹丢的空白（折点行尾空格修掉 /
 * 禁则回送弹丢空格；回送只搬字素不造字）。故自游标起 `indexOf(row)` 的
 * 首个命中即该行真实起点（行首不可能是被跳过的空格——段首行游标 0 直中）。
 * 回锚失守（不变量被上游改动破坏）→ 整体降级 wrapByGraphemes 硬折段（弃词
 * 边界不弃游程——诚实降级）。入参须是**已消毒**的行文本（card.body 行——
 * parseAnsiRuns 剥后 plain 与 sanitizeDisplayText 逐字节一致，wrapText 内消毒
 * 幂等）。avail ≤ 0 不折行（单段全文——调用位 Math.max(1,·) 自守）。
 */
export function wrapTextSegments(text: string, avail: number, startColumn = 0): WrapSegment[] {
  if (avail <= 0 || text === '') return [{ text, start: 0, end: text.length }];
  // 行集须 verbatim——关悬挂缩进档；R121 透传 startColumn 承接前缀槽位计 tab 停靠位
  const rows = wrapText(text, avail, { hangingIndent: false, startColumn });
  const segments: WrapSegment[] = [];
  let cursor = 0;
  for (const row of rows) {
    if (row === '') {
      // 空产物行只出于空段（本件输入无 \n——即空文本，上方已速返）；防御位保零宽段
      segments.push({ text: '', start: cursor, end: cursor });
      continue;
    }
    const start = text.indexOf(row, cursor);
    if (start < 0) return wrapByGraphemes(text, avail, startColumn); // 回锚失守 → 硬折段降级（同传 startColumn）
    segments.push({ text: row, start, end: start + row.length });
    cursor = start + row.length;
  }
  return segments;
}

/**
 * 内容列硬折行（字素推进硬切）：产出源串 UTF-16 区间随段携带（供游程交集
 * 映射）；空内容单空段（首行仍出——bg 带形）。**avail ≤ 0 未守卫**——调用
 * 位自守（tool-card 位 Math.max(1,·) 既有；diff-viewer 位 49 轮件 A 极窄窗
 * 守卫「预算 ≤0 视觉行恒 1」——avail≤0 时逐字素成段致行数虚胀）。
 */
export function wrapByGraphemes(text: string, avail: number, startColumn = 0): WrapSegment[] {
  if (text === '') return [{ text: '', start: 0, end: 0 }];
  const segments: WrapSegment[] = [];
  let current = '';
  let start = 0;
  let width = 0; // 自段首起累计显示宽（R121：tab 行 aware——按 startColumn + width 停靠位推进）
  for (const grapheme of splitGraphemes(text)) {
    // R121：tab 行 aware 计宽（diff 路已前置 4 空格展开不遇 tab；其余调用位承接 gutter 起列）
    let w = grapheme === '\t' ? tabStopAdvance(startColumn + width) : graphemeWidth(grapheme);
    // 硬切：累计宽超内容列即断段（当前段非空——单字素超列直接入段由整行帽兜底）
    if (current !== '' && width + w > avail) {
      segments.push({ text: current, start, end: start + current.length });
      start += current.length;
      current = '';
      width = 0;
      // 折段后新段起列归 startColumn，tab 停靠推进按新起列重算
      if (grapheme === '\t') w = tabStopAdvance(startColumn);
    }
    current += grapheme;
    width += w;
  }
  if (current !== '') segments.push({ text: current, start, end: start + current.length });
  return segments;
}

/** 内容游程 → 折行段源区间交集平移（游程跨折行边界保留——各段各持交集片） */
export function mapRunsOntoSegment(
  runs: readonly StyleRun[],
  segStart: number,
  segEnd: number,
  offset: number,
): StyleRun[] {
  const out: StyleRun[] = [];
  for (const run of runs) {
    const start = Math.max(run.start, segStart);
    const end = Math.min(run.end, segEnd);
    if (start < end) out.push({ start: start - segStart + offset, end: end - segStart + offset, style: run.style });
  }
  return out;
}
