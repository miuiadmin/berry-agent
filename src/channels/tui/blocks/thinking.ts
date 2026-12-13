/**
 * thinking 块渲染（07 §4.1 R1 批 10i——思考块渲染档位；V-2 笔2 注④翻形）。
 *
 * 两档：缺省**折叠单行标签**（省 scrollback，批 10i 落码定值）；展开态 =
 * 标签行 + markdown 体全量（体渲染走既有 doc 管线后**整面改妆**——全部游程
 * fg=thinkingText + italic，斜体与专用色双位齐 R1 条款；bold 位保留——标题
 * 粗体在单色面仍有层级信息）。R-4（Codex 样式复刻批）：思考行扩 dim 增补位
 * ——标签与体行 dim+italic 同构（斜体与 thinkingText 键维持、键不退役）。
 *
 * 标签三档（V-0 注④计量人读律——`✻ 思考 N 字` 字符计量退役；件 C
 * 〔2026-10-16 用户三反馈〕三档嵌内容首行预览——「已思考」行可知所思）：
 * 流式档 `思考中 · {preview}（ctrl+x t 展开）`（进行中无计量——字数不再
 * 逐帧变；原尾省略号随预览退役——与截断省略号语义相撞；键名随册
 * `thinking.toggle` 现行键——Wave 8 R154 起缺省 leader 和弦 ctrl+x t，显式解绑
 * 后整段不出）；定稿档
 * `思考 · 4s · {preview}（ctrl+x t 展开）`（时长 = TUI 消费端本地钟——
 * thinking 首增量到达 → settled，注入钟 now() 可测；与 run 级 durationMs
 * （A-3 结算账）口径分立——冷读闸注）；repaint/历史形无钟账 →
 * `思考 · {preview}（ctrl+x t 展开）`（时长诚实缺席不虚构、内容不缺席）；
 * 预览缺席（columns 缺席 ∨ 预算 ≤0 ∨ 空文）退化回无预览形逐字零回归
 * （流式省略号随缺席归位）。标签行两档（折叠全量/展开头行）同一函数
 * 同词面（展开态体行全量在场、头行预览冗余无害）。
 *
 * 纯函数：同一 (text, expanded, phase, durationMs, columns, theme, hint, doc)
 * 恒同行集——流式槽前缀行与定稿 thinking 块**同一函数两用**（换装跳行不漂移
 * 的定位前提，见 main-screen 冻结账注）；doc 参数为预构行集源（RowsSource
 * ——挖掘 36 轮〔5〕，流式槽传 StreamingMarkdown 增量件、定稿块持
 * MarkdownDoc——缺席则内部即时构档）。
 */
import { ellipsize, sanitizeDisplayText, stringWidth, type CellStyle } from '../../engine/index.js';
import { MarkdownDoc, type RowsSource } from '../markdown/markdown.js';
import type { ResolvedTheme } from '../theme/index.js';
import { docRowToStyledLine, type StyleRun, type StyledLine } from '../backend/ansi-rows.js';
import { formatElapsedCompact } from '../../../contracts/index.js';

/** 思考块渲染视图面（块数据与本件渲染的窄接口——流式槽/定稿块共用） */
export interface ThinkingView {
  /** 思考全文（多思考块合并形——'\n\n' 串接） */
  readonly text: string;
  /** 展开态（会话级开关的快照——渲染纯函数化，态归 transcript） */
  readonly expanded: boolean;
  /** 标签档（注④：流式 `思考中` / 定稿携时长——settled 后槽内即转定稿档；件 C 三档可嵌内容预览——见 thinkingLabelText） */
  readonly phase: 'streaming' | 'settled';
  /** 思考段时长 ms（settled 档呈现位；缺席 = repaint 历史形无钟账——诚实缺席） */
  readonly durationMs?: number;
  readonly theme: ResolvedTheme;
  /**
   * 开关键名提示（keyText(动作id) 动态取——用户覆盖后随动）。缺席 / 空串 = 无键名
   * （Wave 8 R152 ① 显式解绑——`[]` 后 keyText 返空串；07 篇 L253 落码注⑥）：提示段
   * 整段不出（修前空串入文案「思考（ 展开）」）；本件无册缺省回退——键名只认注入值。
   *
   * 缺席态与 ToolCardView.toggleHint 的刻意差异（甲 2 裁定）：本件缺席 ≡ 空串（维持
   * 直构用例以缺席表示「无提示」的既有语义、零回归），而 ToolCardView.toggleHint 缺席
   * 回退册缺省首键；生产两处（主转录 `tui-backend.ts` 注入 `keymap.keyText`、只读回看器
   * `history-viewer.ts` 注入 `() => ''`）均恒注入 `keyText`，渲染面不存在缺席态差异。
   */
  readonly toggleHint?: string;
  /**
   * 采样预览文（轨道 A 折叠思考标签覆盖采样位——流式节拍律批①，07 篇 L220 ①）：
   * 在场 = 标签预览取本值（驻留窗领沿 / 冲出时由编排层写入，窗内其他重绘读不到最新
   * 原文——与 `text` 原文解耦）；缺席 / null = 未采样，渲染现算（`text` 直算——既有
   * 直构用例与定稿块零改）。值 = 调用方按当时列宽算好的显示预览文（'' = 预览缺席形）。
   */
  readonly previewText?: string | null;
}

/** 预览分隔段（` · `——3 列；与 footer 仪表槽连接符同形） */
const PREVIEW_SEPARATOR = ' · ';

/**
 * 思考内容首行预览源文（件 C——2026-10-16 用户三反馈；流式节拍律批①去抖剥序——
 * 07 篇 L212 ② / L220 ①）：首非空行 →
 * ① 去行首空白并剥行首连续 `#` 标题记号（含前导空白形）；
 * ② 闭合对替换且 `***...***` 先于 `**...**`（闭合粗斜体若先跑 `**` 对会被替成
 *    `*x*` 反向右跳 2 列），行首 `***` 起头而同行未闭合 `***` 时不回落 `**...**`
 *    配对（防拆帧中间态 `***标题**` 误配出残 `*`）；链接对与行内代码反引号对维持；
 * ③ 循环剥除剩余行首未闭合的 `***` / `**` 与行内代码反引号（单趟固定序会残留
 *    ``**`foo`` / `` `**foo`` 嵌套未闭合的内层标记），且行首未闭合开跑存续期间同步
 *    剥除行尾长度短于该开跑的 `*` 尾跑（`**标题*` / `***标题**` 拆帧中间态皆得
 *    `标题`——闭合帧不左缩）；
 * ④ 剥后只剩行首 `*` 跑（其后尚无正文字符——含 `*` → `**` 起手帧）返 ''（回退
 *    件 C 预览缺席形，防先现 ` · *` 后失踪的 1→0→1 翻转）。
 * 单 `*`（斜体 / 列表符）与行中标记不碰。纯函数导出（测试直锁）。
 */
export function thinkingPreviewSource(text: string): string {
  // 首非空行（跨行思考取首段——多思考块合并形首块首行即此；后文不进预览；
  // 同步剥除 CRLF 与尾随裸 CR 拆帧，与 extractThinkingHead 口径一致并防 \r 阻断正则 `.` / `$` 锚）
  let first = '';
  for (const line of text.split(/\r\n|\n|\r/)) {
    if (line.trim() !== '') {
      first = line;
      break;
    }
  }
  if (first === '') return ''; // 空文/纯空白 = 预览缺席
  let source = first.replace(/^[ \t]+/, '').replace(/^#+\s*/, ''); // ① 去行首空白 + 剥标题记号
  // ② 闭合对替换——粗斜体对先于粗体对
  source = source.replace(/\*\*\*(.+?)\*\*\*/g, '$1');
  source = source.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'); // 链接对（呈现文不呈现址）
  const leadingRun = /^\*+/.exec(source)?.[0].length ?? 0;
  const tripleOpenUnclosed = leadingRun >= 3 && source.indexOf('***', leadingRun) < 0;
  if (!tripleOpenUnclosed) source = source.replace(/\*\*(.+?)\*\*/g, '$1'); // 粗体对（*** 未闭合不回落）
  source = source.replace(/`([^`]*)`/g, '$1'); // 行内码反引号对
  // ③ 循环剥除行首未闭合标记（嵌套未闭合的内层标记随循环逐层露出）
  for (;;) {
    const before = source;
    const open = /^(\*{2,})(.*)$/.exec(source);
    if (open !== null) {
      // 行尾长度短于该开跑的 * 尾跑同步剥除（闭合跑拆帧到达的中间态）
      const tail = /\*+$/.exec(open[2]!);
      source = tail !== null && tail[0].length < open[1]!.length ? open[2]!.slice(0, -tail[0].length) : open[2]!;
    }
    const tick = /^(`+)(.*)$/.exec(source);
    if (tick !== null && !tick[2]!.includes(tick[1]!)) source = tick[2]!; // 未闭合成对等长跑的反引号
    if (source === before) break;
  }
  // ④ 行首 * 跑之后尚无正文字符（含 `*` → `**` 起手帧、剥后只剩空白）——预览缺席形
  if (source.trim() === '' || /^\*+[ \t]*$/.test(source)) return '';
  return source;
}

/**
 * 思考内容首行预览（件 C——2026-10-16 用户三反馈：「已思考」行可知所思；
 * codex ReasoningSummaryCell 折叠态内容可见先例族）：首非空行按去抖剥序取源文
 * （thinkingPreviewSource）→ sanitizeDisplayText 消毒（ESC 序列整段/C0 剥除——呈现面
 * 单源）+ 空白折叠单空格（单行几何律——段内换行已由取首行消解）→ ellipsize 预算宽
 * 截断（显示宽整字不产半字）。budget ≤ 0 返 ''（预览缺席——词面退化回无预览形）。
 * 纯函数导出（测试直锁）。
 */
export function thinkingPreviewText(text: string, budget: number): string {
  if (budget <= 0) return '';
  const source = thinkingPreviewSource(text);
  if (source === '') return ''; // 空文 / 起手帧 / 纯记号 = 预览缺席
  const preview = sanitizeDisplayText(source)
    .replace(/\s+/g, ' ') // 空白折叠单空格（tab 展开后一并归一）
    .trim();
  if (preview === '') return ''; // 消毒后空（纯控制字符）——缺席
  return ellipsize(preview, budget);
}

/** 预览预算（列宽 − 新词面非预览段显示宽〔prefix + hint〕− 分隔段宽 3——冷读闸 MINOR-C1：按新词面精确计） */
function previewBudget(prefix: string, hint: string, columns: number): number {
  return columns - stringWidth(prefix) - stringWidth(hint) - stringWidth(PREVIEW_SEPARATOR);
}

/**
 * 标签预览文单源（采样位在场取采样值并按当前实得 budget 夹紧兜底，缺席按 text 现算）：
 * 采样值 = 调用方按当时列宽算好的显示预览文（编排层轨道 A 冲出时写入——与原文解耦）；
 * 若同列宽下前缀随后变宽（如交错思考排空致时长前缀拉长），ellipsize 夹紧保证单行标签绝不撑折。
 */
function previewOf(text: string, sampled: string | null | undefined, budget: number): string {
  if (sampled !== null && sampled !== undefined) return budget <= 0 ? '' : ellipsize(sampled, budget);
  return thinkingPreviewText(text, budget);
}

/**
 * 槽标签预览候选（轨道 A 折叠思考标签采样输入——编排层在 message_update 取样、驻留窗
 * 领沿 / 冲出时经预览位写回）：当前视图在给定列宽下的显示预览文（'' = 预览缺席形）。
 * 与渲染同预算同算法——首行占满预算后等值（零变更短路的前提）。
 */
export function thinkingPreviewFor(view: ThinkingView, columns: number): string {
  const hint = view.toggleHint ? `（${view.toggleHint} ${view.expanded ? '收起' : '展开'}）` : '';
  const prefix = view.phase === 'streaming' ? '思考中' : thinkingSettledPrefix(view);
  return previewOf(view.text, undefined, previewBudget(prefix, hint, columns));
}

/** 定稿档态词（本地钟时长前缀；repaint/历史形无钟账诚实缺席——不虚构时长） */
function thinkingSettledPrefix(view: ThinkingView): string {
  return view.durationMs !== undefined ? `思考 · ${formatElapsedCompact(view.durationMs)}` : '思考';
}

/**
 * 预览嵌位（件 C 内部件）：词面 = `prefix · {preview}hint`——预览嵌在态词
 * 与键名提示段之间（hint 恒居尾）；预算见 previewBudget。columns 缺席（直呼面两参
 * 形）/预算 ≤0/空文三态预览缺席 → fallback 词面逐字零回归。
 */
function withPreview(
  view: ThinkingView,
  prefix: string,
  hint: string,
  columns: number | undefined,
  fallback: string,
): string {
  if (columns === undefined) return fallback;
  const preview = previewOf(view.text, view.previewText, previewBudget(prefix, hint, columns));
  if (preview === '') return fallback;
  return `${prefix}${PREVIEW_SEPARATOR}${preview}${hint}`;
}

/**
 * 思考标签行（单行——折叠档全量 + 展开档首行；时长 = 本地钟整秒档单源）。
 * 件 C：columns 在场且预览预算有余时嵌内容首行预览（词面见头注三档）；折叠标签与
 * 展开态头行同一函数——采样预览位（view.previewText）两形统一生效。
 */
export function thinkingLabelText(view: ThinkingView, action: '展开' | '收起', columns?: number): string {
  // L253 落码注⑥：显式解绑后的显示消费位认空键名——提示段整段不出（修前空串入文案
  // 「思考（ 展开）」；与 /help 注「未绑定」同口径）
  const hint = view.toggleHint ? `（${view.toggleHint} ${action}）` : '';
  if (view.phase === 'streaming') {
    // 流式档：预览在场去原尾省略号（与预览截断省略号语义撞）；缺席省略号归位
    return withPreview(view, '思考中', hint, columns, `思考中…${hint}`);
  }
  // 定稿档：本地钟时长；repaint/历史形无钟账诚实缺席（不虚构时长）——两形
  // 的预览嵌位对称（prefix 态词、hint 同构）
  const prefix = thinkingSettledPrefix(view);
  return withPreview(view, prefix, hint, columns, `${prefix}${hint}`);
}

/**
 * 思考块 → 带样式行集。折叠 = 单标签行（整行 dim+italic + thinkingText 色
 * ——R-4 dim 增补位）；展开 = 标签行 + 改妆 doc 体行。空 text 零行（守卫位
 * ——调用面不落空块，防御性双保险）。
 */
export function renderThinkingStyledLines(view: ThinkingView, columns: number, doc?: RowsSource | null): StyledLine[] {
  if (view.text === '') return [];
  const thinkStyle: CellStyle = { fg: view.theme.thinkingText, italic: true, dim: true }; // dim = R-4 增补位（体行改妆 spread 承载）
  const label = thinkingLabelText(view, view.expanded ? '收起' : '展开', columns); // 件 C：columns 透传（transcript 三消费位零改）
  const labelLine: StyledLine = {
    plain: label,
    runs: [{ start: 0, end: label.length, style: thinkStyle }],
  };
  if (!view.expanded) return [labelLine];
  // 展开档：体行 = doc 行集直转（挖掘 36 轮〔5〕——rowsFor + docRowToStyledLine
  // 单源，CellGrid 往返退役：链接 href 随字素贯通，改妆后仍在）后整面改妆
  //（斜体 + thinkingText——bold 保留）
  const bodyDoc = doc ?? MarkdownDoc.of(view.text, view.theme);
  const rows = bodyDoc.rowsFor(columns);
  const body: StyledLine[] = [];
  if (rows.length === 0) {
    body.push(restyleThinking({ plain: '', runs: [] }, thinkStyle)); // 空体保底行（镜像修前 Math.max(1,…) 量高语义）
  } else {
    for (let r = 0; r < rows.length; r++) {
      // 无内容行保空行（doc 管线同律——docRowToStyledLine 空行形直出）
      // thinking 展开体行自起列 0（无前缀）——docRowToStyledLine 缺省起列同基
      body.push(restyleThinking(docRowToStyledLine(rows[r]!, columns), thinkStyle));
    }
  }
  return [labelLine, ...body];
}

/**
 * 体行改妆：整面覆盖重建——既有游程换思考样式（start/end 几何保留、bold
 * 层级保留），**游程间隙补思考样式段**（挖掘 34 轮：markdown 行内样式段
 * 〔bold/code/链接〕只为非默认样式格产游程，段两侧裸文本间隙无游程——
 * 修前改妆后间隙走 SGR_RESET 默认前景/正体/非 dim，与同块体行割裂；零
 * 游程裸行的整行补妆为间隙补妆的退化形，同函数两形归一）。
 */
function restyleThinking(line: StyledLine, style: CellStyle): StyledLine {
  const runs: StyleRun[] = [];
  let pos = 0;
  for (const run of line.runs) {
    if (run.start > pos) {
      runs.push({ start: pos, end: run.start, style }); // 前间隙裸文本补妆（间隙无链——href 缺席）
    }
    // bold 层级保留——单色面仍有语义；href 随段保留（挖掘 36 轮〔5〕——改妆不改链）
    runs.push({ start: run.start, end: run.end, style: { ...style, bold: run.style.bold }, href: run.href });
    pos = Math.max(pos, run.end); // 防御：乱序/重叠游程不回退
  }
  if (pos < line.plain.length) {
    runs.push({ start: pos, end: line.plain.length, style }); // 尾间隙补妆
  }
  return { plain: line.plain, runs };
}
