/**
 * Markdown 块解析件（07 §4.1 引擎节件 6——批 10d-4；表格 + 开栏标记 +
 * 结构相等 批 10h 增补）。
 *
 * 块模型 = 滚动帽单位（呈现面件 1：一个 Markdown 块一子行——blockCount
 * 即帽额度计数）。v1 支持面（CommonMark 子集，边界注释在案）：
 * 标题 #..######、段落（**逐源行结构**——2026-12-02 R32：软换行即源行界，
 * 渲染逐源行独立折行不 join 重折，codex soft_break → 新视觉行；R33 行级稳定
 * 的前提）、无序/有序列表（**列表项容器块**——2026-12-02 R31：续行与项内
 * 子块归项，嵌套按 CommonMark「子项缩进 ≥ 父标记宽」；层缩进算式仍每层
 * 4 列——R-3）、tight/loose 逐邻近似记录源文形态（R-3 起呈现层不消费，见
 * list-item.loose 注）、围栏代码块（```/~~~）、引用（>，连续行归块——子块化：
 * 剥一层前缀递归解析，引用内表格/代码/列表/多层引用结构化，42 轮件 C）、
 * 水平线（三连 - 或 * 或 _）、GFM 表格（批 10h——表头 + 定界行 + 数据行，单元格
 * 行内解析；2026-12-03 R103 ①：列数以分隔行为准、单元格 `\|` 转义、表尾无管道
 * 伪行剥离为表后文本、表体吃到空行或块级结构起手）、CommonMark 惰性续行（2026-12-03 R31 补笔：
 * 列表项 / 引用块末子块为段落且未隔空行、非块起手的续行并入前段；结构缩进按
 * CommonMark 4 列 Tab 停靠；列表内围栏体行追踪防 0 缩进断块）、**引用式链接
 * 定义**（2026-12-03 R107——CommonMark 6.6：预扫收集 `[label]: <url> "title"?`
 * 定义行并从块流剔除，`parseInline` 解析三形引用；脚注不支撑）。缩进四空格代码
 * 块与脚注不支撑。
 */
import { normalizeLinkLabel, parseInline, type InlineSpan, type LinkDefinitions } from './inline.js';
import { processLinkContext, type LinkRenderContext } from './link-display.js';

/** Markdown 块（代数和：块型各携自身载荷；spans / lines 已行内解析） */
export type MarkdownBlock =
  | { readonly type: 'heading'; readonly level: number; readonly spans: InlineSpan[] }
  | {
      readonly type: 'paragraph';
      /**
       * 逐源行行内段（R32 / 2026-12-03 L211 落码注）：每元素 = 对应源行独立
       * `parseInline(line)` 产物（行间软换行不折叠、不跨软换行拼接切分——零吃字
       * 且与 R33 行级稳定冻结前缀严格一致）。
       */
      readonly lines: readonly (readonly InlineSpan[])[];
    }
  | {
      readonly type: 'list-item';
      readonly ordered: boolean;
      /** 序号/圆点呈现（无序 '•'、有序原样如 '1.'——渲染位按深度翻梯度形） */
      readonly marker: string;
      /**
       * 绝对嵌套层级（0 基——R-3 每层 4 列缩进算式的层序：顶层 = 前导空格 / 4
       * 向下取整；项内子项 = 父层级 + 1 + 体行残余缩进 / 4）
       */
      readonly indent: number;
      /**
       * 松散项标记（CommonMark tight/loose 近似——界面美化役批）：前源行非
       * 列表项行（空行或异型内容行）→ 松散；前源行是列表项行（源文相邻）
       * → 紧凑（缺省不设位）。R-3 起呈现层**不消费**（块间空距改前项渲染
       * 行数判据——多行项补空行、与源文 tight/loose 无关）；字段保留 = 源文
       * 形态数据面记录 + blockEquals 承载（位差仍一票否决——缓存承接防错位）。
       */
      readonly loose?: true;
      /**
       * 任务列表勾选态（R102 ③——2026-12-03 07 篇 L196 ⑨ 3c 规范先行）：项首行
       * 内容以 `[ ]`／`[x]`／`[X]` 起头时置位（open = 未勾 / done = 已勾），渲染
       * 以 `☐ `／`☑ ` 替换无序标记（有序任务项保留编号）、续行悬挂对齐；缺席 =
       * 普通列表项。位差参与 blockEquals（流式缓存承接判据）。
       */
      readonly task?: 'open' | 'done';
      /**
       * 项体子块（R31 容器化）：首行内容 + 后续「非空且前导空白 ≥ 标记宽」的
       * 行剥标记宽前缀后递归 parseMarkdown 的产物（段落 / 代码块 / 嵌套列表 /
       * 引用 / 表格结构化）；空行后的缩进行仍归项（项内段落分隔），尾随空行
       * 不入项。渲染：首行 = 标记 + 首子块首行，续行与子块悬挂 = 标记宽。
       */
      readonly children: MarkdownBlock[];
    }
  | {
      readonly type: 'code';
      readonly lines: string[];
      readonly language?: string;
      /** 开栏未闭标记（流式半截形——R33 行级稳定起普通开栏已换行代码行入稳定面，仅可变围栏 mermaid / md 围栏表格回持；增量高亮同词法器单源） */
      readonly open?: true;
    }
  | {
      readonly type: 'quote';
      /**
       * 子块列表（42 轮件 C——子块化）：剥一层 '>' 前缀后的体文本递归
       * parseMarkdown 产物（引用内标题/表格/代码/列表/多层引用结构化）；
       * 引用内空行 = 子块分隔、子段落逐源行结构与顶层段落同律。空数组 = 空
       * 引用（渲染单行 '> ' 占位）。
       */
      readonly children: MarkdownBlock[];
    }
  | {
      /** GFM 表格：header/rows 单元格已行内解析；align 逐列（null = 缺省左） */
      readonly type: 'table';
      readonly header: InlineSpan[][];
      readonly rows: InlineSpan[][][];
      readonly align: readonly ('left' | 'center' | 'right' | null)[];
    }
  | { readonly type: 'hr' };

/**
 * 围栏开行（```/~~~ 可 repetitions——闭栏同字符等长以上）。info 串取**首
 * token** 为语言、行尾剩余忽略（CommonMark 语义）——「```python title=x」多词形
 * 不得整块退化段落（修前单捕获组 + $ 行尾锚定只认单词形）。
 *
 * R08 连带件（2026-12-02 TUI 对标 Codex 批——07 篇 L207 注「info string 取首
 * token」）：token 界扩逗号——「```rust,no_run」语言 = rust（修前整串
 * 'rust,no_run' 当语言名 → 退单色）。对标来源 codex markdown_render.rs
 * `s.split([',', ' ', '\t']).next()` 同律；反引号围栏 info 串本不得含反引号
 * （CommonMark）——捕获类维持排除。捕获空串（```,meta 形）= 无语言。
 */
export const FENCE_RE = /^(`{3,}|~{3,})[ \t]*([^`\s,]*).*$/;
/** 标题行（# 1-6 个 + 空格） */
const HEADING_RE = /^(#{1,6})\s+(.*)$/;

/**
 * setext 下划线行（挖掘 51 轮件 B——=+/-+ 纯串）：段落已累积内容行时使
 * 段落整体翻标题（'='→H1 / '-'→H2，CommonMark setext 律）；单横线短下划
 * 线同翻 H2（setext 下划线无最短长）。
 */
const SETEXT_RE = /^(=+|-+)$/;
/** 水平线（同字符 ≥3、容忍符间空格） */
const HR_RE = /^(?:[-*_])(?:\s*[-*_]){2,}$/;
/**
 * 列表项行（前导缩进 + 无序符或有序序号符 + 空格 + 内容）。2026-12-03 R102 ④
 * （07 篇 L196 ⑨ 3c 规范先行）：marker 后内容**可空**——裸 `-`／`*`／`+`／
 * `N.`／`N)` 判空列表项（保 marker；CommonMark 律），第三捕获组缺席 = 空项。
 */
const LIST_RE = /^(\s*)([-*+]|\d+[.)])(?:[ \t]+(.*))?$/;
/**
 * 空列表标记行判（R102 ④——setext 守卫与定义行预扫段落起点判共用单源）：
 * 去首尾空白后恰为一个列表标记符。单横线 `-` 既是合法空列表标记也是 setext
 * H2 下划线形——段落后的 `-` 行自此按空列表项论、不翻标题；`--` 及以上
 * 非列表标记，setext 维律不动。
 */
function isEmptyListMarkerLine(trimmed: string): boolean {
  return /^([-*+]|\d+[.)])$/.test(trimmed);
}
/**
 * 任务列表标记（R102 ③）：项首行内容以 `[ ]`／`[x]`／`[X]` 起头且其后有空白
 * 与内容；捕获 1 = 勾选态、捕获 2 = 标记后的项内容。零后随内容的裸 `[ ]`
 * 不是任务（CommonMark GFM task list 律——标记须后随空白；有无尾随空白由
 * 调用位按原行判）。代码块内不转换（围栏体行不经本式）。
 */
const TASK_MARKER_RE = /^\[([ xX])\][ \t]+(.*)$/;
/** 表格定界行（:---: 形——仅 | : - 与空白、至少一杠一竖线） */
const TABLE_SEP_RE = /^[\s|:-]+$/;

/**
 * 引用式链接定义行（CommonMark 6.6——2026-12-03 R107，07 篇 L196 ⑨ R31 批注尾）：
 * ≤3 空格缩进 + `[label]:` + 目的（`<…>` 尖括号形或非空白游程）+ 可选 title
 * （`"…"` / `'…'` / `(…)`——须空白前导）+ 行尾空白。label 非空、不含未转义
 * 方括号；跨行 title 形不做（单行形近似）。
 */
const LINK_DEFINITION_RE =
  /^ {0,3}\[((?:\\.|[^\]\\[\n])+)\]:[ \t]*(?:<((?:\\.|[^<>\n])+)>|(\S+))(?:[ \t]+(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\((?:\\.|[^)\\\n])*\)))?[ \t]*$/;

/**
 * 引用式链接定义行判（预扫收集与流式待定尾行预览抑制共用单源）：命中返
 * 归一化 label + 目的串（原始未消毒——webHref 白名单在解析位消费）；否则 null。
 * 空白 label（CommonMark 非法链接标签）与脚注定义（`^` 开头——脚注不做、保持字面正文）返回 null。
 */
export function matchLinkDefinitionLine(line: string): { readonly label: string; readonly destination: string } | null {
  const m = LINK_DEFINITION_RE.exec(line);
  if (m === null) return null;
  const label = normalizeLinkLabel(m[1]!);
  if (label === '' || label.startsWith('^')) return null;
  return { label, destination: m[2] ?? m[3]! };
}

/**
 * 引用式链接定义预扫（R107）：逐行扫，收集定义行并从块流剔除（对标来源
 * codex tui/src/streaming/render.rs:75-90 recompute——引用定义影响全文渲染态；
 * berry 在解析入口单点收口，streaming 增量与 MarkdownDoc 构造两路自动同律）：
 * - 围栏内不收（代码块内定义是字面——与主循环 FENCE_RE / closesFence 同律追踪）；
 * - 段中不收（定义须起于段落起点——CommonMark「定义行打断段落」不成立）：前
 *   一行是空行 / 另一定义行 / 叶块收尾行（ATX 标题 / 水平线 / 围栏闭栏 / setext
 *   下划线）或首行才收；列表项 / 引用 / 普通正文行后的定义行是其段落的惰性
 *   续行——字面（含竖线正文行与表格行后的定义行同按正文续行判——近似注记）；
 * - 同 label 多定义首定义优先（CommonMark）。剔除后下一行仍是段落起点（连续
 *   定义与定义后紧跟正文各自成块）。
 */
export function scanLinkDefinitions(lines: readonly string[]): {
  readonly kept: string[];
  readonly definitions: Map<string, string>;
} {
  const definitions = new Map<string, string>();
  const kept: string[] = [];
  let inFence: string | null = null;
  let paragraphStart = true; // 首行 = 段落起点
  for (const line of lines) {
    const trimmed = line.trim();
    if (inFence !== null) {
      kept.push(line);
      if (closesFence(line, inFence)) {
        inFence = null;
        paragraphStart = true; // 闭栏后是新段落起点
      }
      continue;
    }
    const fence = FENCE_RE.exec(trimmed);
    if (fence !== null) {
      kept.push(line);
      inFence = fence[1]!;
      continue;
    }
    if (paragraphStart) {
      const definition = matchLinkDefinitionLine(line);
      if (definition !== null) {
        if (!definitions.has(definition.label)) definitions.set(definition.label, definition.destination);
        continue; // 剔除——paragraphStart 维持（下一行仍可收定义 / 另起段落）
      }
    }
    kept.push(line);
    // 叶块收尾行：ATX 标题 / 水平线 / setext 下划线（R102 ④：单横线空列表标记
    // 行是列表项非下划线——不翻段落起点，其后定义行按惰性续行字面论）
    paragraphStart =
      trimmed === '' ||
      HEADING_RE.test(trimmed) ||
      HR_RE.test(trimmed) ||
      (SETEXT_RE.test(trimmed) && !isEmptyListMarkerLine(trimmed));
  }
  return { kept, definitions };
}

/**
 * 引用式链接账（R107 内部共享态——递归解析文档级单表）：definitions = 预扫收集的
 * 定义表（嵌套容器的递归预扫并入同一表——顶层定义对其内引用可见）；unresolved =
 * 引用式三形未命中的归一化 id 账（流式后到定义的权威重建判据——StreamingMarkdown
 * 消费；定稿 MarkdownDoc 不消费仅透传）。
 */
export interface LinkReferenceLedger {
  readonly definitions: Map<string, string>;
  readonly unresolved: Set<string>;
}

/**
 * 行闭栏判据（与主解析同律：同字符、等长以上——封段扫描共用单源）。
 * CommonMark 闭栏形：trim 后**整行全为围栏字符**且长度 ≥ 开栏长度——
 * 围栏体内 '`bold` means emphasis' 类反引号起首行（首字符同、总长 ≥3 但
 * 非全围栏字符）不得误闭栏（B-render 批——修前只查首字符与总长）。
 */
export function closesFence(line: string, marker: string): boolean {
  const t = line.trim();
  return t.length >= marker.length && [...t].every((ch) => ch === marker[0]!);
}

/**
 * 单元格切分（剥外缘竖线 + 未转义竖线分位 + trim）。2026-12-03 R103 ①（07 篇
 * L211 3c 规范先行）：逐字符扫描——前一字符为反斜线的 `|` 是字面（`\|` 转义
 * 对还原为 `|`，对标来源 codex table_detect.rs split_unescaped_pipe）；**反斜杠
 * 转义对 `\\` 跳两字符、其后竖线仍是列界**（2026-12-03 首轮独立冷读甲路 S-1 对齐：
 * 与同件 hasUnescapedPipe 及 split_unescaped_pipe「`\` 跳过下一字符」同律——两反斜杠
 * 原样留给行内解析还原为一个字面反斜杠）；其余反斜杠转义原样留给行内解析（`\*` 等
 * 不在此处还原——防还原后的字符被误当行内定界符）。尾随闭栏竖线切出的空末格剥除
 * （`| a |  |` 的真空末格保留）。
 */
function splitCells(line: string): string[] {
  let body = line.trim();
  if (body.startsWith('|')) body = body.slice(1);
  const cells: string[] = [];
  let current = '';
  for (let k = 0; k < body.length; k++) {
    const ch = body[k]!;
    if (ch === '\\' && body[k + 1] === '|') {
      current += '|'; // `\|` → 字面竖线
      k++;
      continue;
    }
    if (ch === '\\' && body[k + 1] === '\\') {
      current += '\\\\'; // 转义对整体跳过（行内解析还原为一个字面反斜杠）——下一轮的 `|` 自见为列界
      k++;
      continue;
    }
    if (ch === '|') {
      cells.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  // 末段：尾随闭栏竖线后的纯空白段 = 闭栏位（非数据格）——多格形下剥除
  if (cells.length > 0 && current.trim() === '') return cells.map((cell) => cell.trim());
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

/** 未转义竖线在场判（表格分支 / 表体行判 / holdback 伪行判共用——`\|` 不算列界） */
export function hasUnescapedPipe(line: string): boolean {
  for (let k = 0; k < line.length; k++) {
    const ch = line[k]!;
    if (ch === '\\')
      k++; // 转义对整体跳过（`\\|` 的竖线仍是列界——下一轮自见）
    else if (ch === '|') return true;
  }
  return false;
}

/** 行归一到分隔行列数（R103 ①：多格截断、缺格补空——对标来源 codex normalize_row） */
function normalizeRow<T>(row: readonly T[], columnCount: number, empty: () => T): T[] {
  const out = row.slice(0, columnCount);
  while (out.length < columnCount) out.push(empty());
  return out;
}

/** 定界行 → 逐列对齐位（:--- 左 / :---: 中 / ---: 右 / --- null） */
function alignsOf(sepLine: string): ('left' | 'center' | 'right' | null)[] {
  return splitCells(sepLine).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return null;
  });
}

/** 定界行判据：字符面合规 + 含至少一竖线一横线 */
export function isTableSeparator(line: string): boolean {
  const t = line.trim();
  return t.includes('|') && t.includes('-') && TABLE_SEP_RE.test(t);
}

/** md/markdown 围栏语言键字面二键集（解包判据——不走 ALIASES：高亮域≠解析变换域，防别名扩充静默放宽解包） */
export const MD_FENCE_LANGS = new Set(['md', 'markdown']);

/**
 * 体内是否含相邻「含竖线行 + 定界行」对（解包条件③）：空行重置配对
 * （codex previous_line 同律）——体内任意表格段命中即真（宽形非仅首块）；
 * 定界行自身不作后续配对前驱（表头位必是含竖线的数据形行）。
 */
function containsTablePair(body: readonly string[]): boolean {
  let prevPipe = false;
  for (const raw of body) {
    const t = raw.trim();
    if (t === '') {
      prevPipe = false; // 空行断配对
      continue;
    }
    if (isTableSeparator(t)) {
      if (prevPipe) return true; // 表头行紧邻定界行——表格段成立
      prevPipe = false;
      continue;
    }
    prevPipe = t.includes('|');
  }
  return false;
}

/**
 * md 围栏表格解包预扫 pass（挖掘 40 轮件 C——07 §4.1 引擎节件 6 Markdown
 * 件分句）：LLM 惯以 ```md/```markdown 围栏包管道表格，不解包则整块走
 * code 分支单色呈现（codex unwrap_markdown_fences 对标）。**四条件齐才删
 * 开/闭栏两行**、体行裸入主循环自然多块化（标题/段落/表格）：
 * ① 闭栏在文内（未闭栏原样零改动——流式半截期照旧 code）；
 * ② 语言键命中字面二键集（FENCE_RE info 首词小写）；
 * ③ 体内含相邻「含竖线行 + 定界行」对（判据复用表格分支单源）；
 * ④ **闭栏行非文末无尾换的末行**——闭栏行须后随换行或另有内容（防
 *    「闭栏即文末」瞬态帧解包后、粘字帧续写翻开栏致流式稳定面回缩已冻
 *    行改写）。**2026-12-03 R100 ③ 翻档（07 篇 L211 3c 规范先行）：条件④
 *    自此只辖流式增量帧**（`eofClosed = false`——StreamingMarkdown 维持④防
 *    稳定面回缩）；定稿路径（MarkdownDoc.of，`eofClosed = true`）不设④——
 *    文末闭栏无尾换照常解包（codex unwrap_markdown_fences 仅对未闭栏保守，
 *    原注「对 codex 端-of-input 保守姿态的有意收窄」系事实勘正）。引用内 /
 *    列表项内 md 围栏经递归子层同入口同参（剥前缀后的体行同律）。
 * 任一不中照旧围栏（回退）；全无解包时返原数组引用（零改动快径——
 * 前缀块缓存/块比对零扰动）。删行后邻接行即原文相邻语义，一切合并形照
 * GFM 常规律（codex 同语义，不插空行防发明内容）。
 */
export function unwrapMarkdownTableFences(lines: readonly string[], eofClosed = false): string[] {
  const out: string[] = [];
  let changed = false;
  let i = 0;
  while (i < lines.length) {
    const fence = FENCE_RE.exec(lines[i]!.trim());
    if (fence === null) {
      out.push(lines[i]!);
      i++;
      continue;
    }
    // 找配对闭栏（同字符等长以上——主循环闭栏判据单源复用）
    const marker = fence[1]!;
    let j = i + 1;
    while (j < lines.length && !closesFence(lines[j]!, marker)) j++;
    const body = lines.slice(i + 1, j);
    // 四条件逐判（任一不中原样保留围栏块——开/体/闭全推 out）
    const keep = (): void => {
      out.push(lines[i]!, ...body);
      if (j < lines.length) out.push(lines[j]!);
    };
    if (
      j >= lines.length || // ① 闭栏缺席（文末防御——流式半截照旧 code）
      (j === lines.length - 1 && !eofClosed) || // ④ 闭栏即末元素 = 文末无尾换（split 形：有尾换则末元素是空串）——只辖流式帧
      !MD_FENCE_LANGS.has((fence[2] ?? '').toLowerCase()) || // ② 语言键字面二键集
      !containsTablePair(body) // ③ 体内相邻表格对
    ) {
      keep();
      i = j + 1;
      continue;
    }
    // 解包：删开/闭栏两行、体行裸入（主循环自然多块化）
    out.push(...body);
    changed = true;
    i = j + 1;
  }
  return changed ? out : (lines as string[]);
}

/** 块解析选项（递归用——顶层调用缺省） */
export interface ParseMarkdownOptions {
  /**
   * 外层列表项层级（顶层 / 引用内缺省 −1 = 列表网格重置）：项内子项绝对层级 =
   * 本值 + 1 + 体行残余缩进 / 4（R-3 每层 4 列算式的层序承载）。
   */
  readonly listDepth?: number;
  /**
   * 引用式链接账（R107 内部：递归解析共享文档级定义表 + 未命中引用账——顶层
   * 调用缺省自建；外部调用方经 parseMarkdownWithReport 取账，不直传）。
   */
  readonly refs?: LinkReferenceLedger;
  /**
   * 定稿路径旗（R100 ③——07 篇 L211 3c 规范先行）：true = 文末闭栏无尾换照常
   * 解包（MarkdownDoc.of 传入——条件④不设定稿）；缺省 false = 流式增量帧
   * 维持条件④（防稳定面回缩）。递归子层（引用内 / 列表项内围栏）同入口同参。
   */
  readonly eofClosed?: boolean;
  /**
   * 链接呈现上下文（R105——档位 + cwd）：MarkdownDoc／StreamingMarkdown 构造期注入
   * 进程级槽值；递归子层同参（同一文档三路同注）。缺省 = 进程级槽现值（未配置 =
   * LabelOnly——直接调用的确定性缺省）。
   */
  readonly linkContext?: LinkRenderContext;
}

/**
 * 段落逐源行行内解析（R32 / 2026-12-03 L211 落码注）：逐源行独立 `parseInline`，
 * 不跨软换行拼接后按定界符宽度切分（修前 `lines.join(' ')` 剥定界符后按原始
 * `line.length` 切分导致吃字错行、且在 R33 行级稳定下引发已冻首行突变）。
 * R107：注入引用式链接定义表与未命中账（三形引用解析）；R105：链接呈现上下文。
 */
function parseParagraphLines(
  lines: readonly string[],
  refs: LinkReferenceLedger,
  linkContext: LinkRenderContext,
): InlineSpan[][] {
  return lines.map((line) => parseInline(line, refs.definitions, refs.unresolved, linkContext));
}

/**
 * 段落收行剥除行尾硬换行标记（2026-12-03 07 篇 L211 落码注①——「硬换行」按 CommonMark 术语读：
 * 两空格形与反斜杠形同事件）：行尾**未被转义**的反斜杠是硬换行标记、不入呈现面（源行界
 * 已由逐源行结构承载，标记只是分隔符——Codex `hard_break()` 只推新行不吐字）。
 * - `\\` 转义对不动（防御位——现行行内规则下行尾 N 偶与 N−1 奇经 `parseInline` 皆产出
 *   ⌈N/2⌉ 个字面反斜杠、渲染中性；留奇偶判以在进入 `parseInline` 前精确区分转义对与
 *   硬换行标记）：末反斜杠之前连续反斜杠个数为奇数 = 该反斜杠被转义、是字面；
 * - 反斜杠后随空白再换行 = 非硬换行（CommonMark 律——标记须紧贴行尾）、反斜杠字面留；
 * - 只在段落收行位调用（段落 / setext 标题 / 表后伪行的源行）——ATX 标题、表格格等
 *   单行位的末反斜杠无「行尾」语义，按字面论不剥。
 *
 * @internal 测试缝导出（N-3：供纯函数单测直接验证奇偶判防御位）
 */
export function stripHardBreakMarker(rawLine: string): string {
  if (!rawLine.endsWith('\\')) return rawLine; // 紧贴行尾才算标记（后随空白形字面留）
  let preceding = 0;
  for (let k = rawLine.length - 2; k >= 0 && rawLine[k] === '\\'; k--) preceding++;
  return preceding % 2 === 1 ? rawLine : rawLine.slice(0, -1);
}

/** CommonMark §2.2 结构缩进列宽（空格 +1，Tab 按 4 列停靠——解析侧与 holdback 共用单源） */
export function leadingIndentColumns(line: string): number {
  let col = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === ' ') col += 1;
    else if (ch === '\t') col += 4 - (col % 4);
    else break;
  }
  return col;
}

/** 剥除行首至多 targetCols 列结构缩进（CommonMark §2.2：Tab 跨界时余量以空格补回——解析侧与 holdback 共用单源） */
export function stripLeadingIndentColumns(line: string, targetCols: number): string {
  let col = 0;
  let idx = 0;
  while (idx < line.length && col < targetCols) {
    const ch = line[idx]!;
    if (ch === ' ') {
      col += 1;
      idx += 1;
    } else if (ch === '\t') {
      const nextStop = col + (4 - (col % 4));
      idx += 1;
      if (nextStop > targetCols) {
        return ' '.repeat(nextStop - targetCols) + line.slice(idx);
      }
      col = nextStop;
    } else {
      break;
    }
  }
  return line.slice(idx);
}

/**
 * CommonMark 块起手判据（惰性续行打断条件——空行 / 围栏 / 标题 / 水平线 / 引用 /
 * 列表 / GFM 表格）。R103 ① 起兼作表体终结判据（GFM「另一块级结构起手即断表」）
 * 并导出供 holdback 回持扫描同律消费（spillover 尾的表体延续判——单一真源）。
 */
export function startsNewBlock(raw: string, lines: readonly string[], idx: number): boolean {
  const line = raw.trimEnd();
  const trimmed = line.trim();
  if (trimmed === '') return true;
  if (FENCE_RE.test(trimmed)) return true;
  if (HEADING_RE.test(trimmed)) return true;
  if (SETEXT_RE.test(trimmed)) return true;
  if (HR_RE.test(trimmed)) return true;
  if (trimmed.startsWith('>')) return true;
  if (LIST_RE.test(line)) return true;
  if (trimmed.includes('|') && idx + 1 < lines.length && isTableSeparator(lines[idx + 1]!)) return true;
  return false;
}

/**
 * 列表项内「标记与围栏同行」开栏元信息（2026-12-03 二轮窄审甲路 N-1 / N-5）：
 * 供 holdback.ts 追踪列表项内围栏开闭与缩进基（体行按 min(缩进, markerWidth) 剥除后再判
 * 闭栏与表格扫描），与 parseMarkdown 主循环同源。
 */
export interface ListItemFenceMatch {
  /** 围栏标记串（如 '```' / '~~~~'） */
  readonly marker: string;
  /** info 首 token（未声明为空串） */
  readonly infoToken: string;
  /** 承载该围栏的列表项累积标记宽（CommonMark §2.2 4 列 Tab 停靠——同行嵌套逐层累加） */
  readonly markerWidth: number;
}

/**
 * 列表项内「标记与围栏同行」开栏匹配（解析侧与回持侧单源位——N-1 / N-5 / N-7）：
 * 与主循环同序剥 LIST_RE（含同行嵌套 `- - ``` `）与任务标记（`- [ ] ``` `）后判 FENCE_RE；
 * 命中返围栏标记、info 首 token 与累积标记宽（单层 = `leadingCols + marker.length + 1`，
 * 同行嵌套逐层累加）；不中返 null。
 */
export function matchListItemFence(raw: string): ListItemFenceMatch | null {
  let rest = raw.trimEnd();
  let markerWidth = 0;
  while (true) {
    const list = LIST_RE.exec(rest);
    if (list === null) return null;
    markerWidth += leadingIndentColumns(list[1]!) + list[2]!.length + 1;
    let content = list[3] ?? '';
    const task = TASK_MARKER_RE.exec(content);
    if (task !== null) content = task[2]!;
    const fence = FENCE_RE.exec(content.trim());
    if (fence !== null) {
      return { marker: fence[1]!, infoToken: fence[2] ?? '', markerWidth };
    }
    rest = content;
  }
}

/**
 * 列表项内围栏开栏行判（2026-12-03 首轮独立冷读甲路 S-5a；二轮 N-1 归并至 matchListItemFence 单源）：
 * LIST_RE 命中（含同行嵌套 `- - ``` ` 与任务项 `- [ ] ``` `）且项内容为围栏开栏即真。
 */
export function opensListItemFence(raw: string): boolean {
  return matchListItemFence(raw) !== null;
}

/** 容器项（列表项 / 引用块）体行收集期轻量块态（追踪围栏开闭与末子块是否为段落——O(1)/行） */
interface ContainerBodyState {
  inFence: string | null;
  endsWithPara: boolean;
  inTable: boolean;
  prevPipe: boolean;
}

/** 步进容器项体行状态（纯状态推进——列表项与引用块共用） */
function advanceContainerBodyState(state: ContainerBodyState, stripped: string): void {
  if (state.inFence !== null) {
    if (closesFence(stripped, state.inFence)) {
      state.inFence = null;
      state.endsWithPara = false;
      state.inTable = false;
      state.prevPipe = false;
    }
    return;
  }
  const trimmed = stripped.trim();
  if (trimmed === '') {
    state.endsWithPara = false;
    state.inTable = false;
    state.prevPipe = false;
    return;
  }
  const fence = FENCE_RE.exec(trimmed);
  if (fence !== null) {
    state.inFence = fence[1]!;
    state.endsWithPara = false;
    state.inTable = false;
    state.prevPipe = false;
    return;
  }
  if (HEADING_RE.test(trimmed) || HR_RE.test(trimmed) || (state.endsWithPara && SETEXT_RE.test(trimmed))) {
    state.endsWithPara = false;
    state.inTable = false;
    state.prevPipe = false;
    return;
  }
  if (state.inTable) {
    if (trimmed.includes('|')) {
      state.endsWithPara = false;
      return;
    }
    state.inTable = false;
  }
  if (state.prevPipe && isTableSeparator(trimmed)) {
    state.inTable = true;
    state.endsWithPara = false;
    state.prevPipe = false;
    return;
  }
  if (trimmed.startsWith('>')) {
    advanceContainerBodyState(state, trimmed.replace(/^>\s?/, ''));
    return;
  }
  const nestedList = LIST_RE.exec(stripped);
  if (nestedList !== null) {
    advanceContainerBodyState(state, nestedList[3] ?? ''); // 空项（裸标记）内容为空串
    return;
  }
  state.endsWithPara = true;
  state.prevPipe = trimmed.includes('|');
}

/**
 * 块解析：全文 → 块序列。CRLF/CR 统一 LF；未闭围栏收至文末（防御——
 * 流式半截文本换装前的定稿才进本件，但防御不依赖调用方）。
 * R107：主循环前跑引用式链接定义预扫（scanLinkDefinitions——围栏外段落起点
 * 的定义行剔除并收集为定义表，注入全部行内解析；嵌套容器递归共享同一账）。
 */
export function parseMarkdown(text: string, options?: ParseMarkdownOptions): MarkdownBlock[] {
  const listDepth = options?.listDepth ?? -1;
  // 定稿旗（R100 ③）：子层递归同参——缺省 false（流式增量帧维持条件④）
  const eofClosed = options?.eofClosed ?? false;
  // 链接呈现上下文（R105）：递归同参——档位是进程级常量（禁中途翻）
  const linkContext = options?.linkContext ?? processLinkContext();
  // 引用式链接账（R107）：递归调用沿用外层账（文档级定义表），顶层自建
  const refs: LinkReferenceLedger = options?.refs ?? { definitions: new Map(), unresolved: new Set() };
  // md 围栏表格解包预扫（挖掘 40 轮件 C——四条件判据见 unwrapMarkdownTableFences
  // 分句；单点收口本位：streaming 增量与 MarkdownDoc 构造两路自动同律）
  // → 引用式链接定义预扫（R107——解包后的体行若含定义行同收）
  const scanned = scanLinkDefinitions(unwrapMarkdownTableFences(text.replace(/\r\n?/g, '\n').split('\n'), eofClosed));
  const lines = scanned.kept;
  // 本层预扫所得并入共享账（递归层：文档级定义表——首定义优先）
  for (const [label, destination] of scanned.definitions) {
    if (!refs.definitions.has(label)) refs.definitions.set(label, destination);
  }
  const inline = (line: string): InlineSpan[] => parseInline(line, refs.definitions, refs.unresolved, linkContext);
  const blocks: MarkdownBlock[] = [];
  let paragraph: string[] = [];
  const flushParagraph = (): void => {
    if (paragraph.length > 0) {
      // 逐源行结构（R32）——软换行即源行界（修前 join(' ') 折叠后整体重折）
      blocks.push({ type: 'paragraph', lines: parseParagraphLines(paragraph, refs, linkContext) });
      paragraph = [];
    }
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!.trimEnd();
    if (line.trim() === '') {
      flushParagraph(); // 空行断段
      i++;
      continue;
    }
    // 围栏代码块：吃到闭栏（同字符等长以上）或文末
    const fence = FENCE_RE.exec(line.trim());
    if (fence !== null) {
      flushParagraph();
      const marker = fence[1]!;
      const language = fence[2] !== '' ? fence[2] : undefined;
      const code: string[] = [];
      i++;
      while (i < lines.length && !closesFence(lines[i]!, marker)) {
        code.push(lines[i]!);
        i++;
      }
      const closed = i < lines.length; // 文末防御——闭栏缺席标开栏
      i++; // 越过闭栏（开栏时此步越界无害）
      blocks.push(
        closed ? { type: 'code', lines: code, language } : { type: 'code', lines: code, language, open: true },
      );
      continue;
    }
    // 标题
    const heading = HEADING_RE.exec(line);
    if (heading !== null) {
      flushParagraph();
      blocks.push({ type: 'heading', level: heading[1]!.length, spans: inline(heading[2]!) });
      i++;
      continue;
    }
    // setext 标题（挖掘 51 轮件 B）：段落已累积 ≥1 内容行 + 当前行纯 =/- 下划线
    // → 段落整体翻标题（'='→1 / '-'→2）；下划线行消费不入段。**位次在 HR 分支
    // 前即天然分界**：段落在场优先 setext（'---' 跟段落 = setext 2），段落缺席
    // （独立 '---'）仍 hr。setext 标题是单逻辑块——多内容行以**硬换行**分隔
    //（2026-12-03 R100 ①：不再 join(' ') 折叠软换行——源行界由 `\n` 承载，
    // layoutParts 遇 LF 开新视觉行，与段落逐源行结构同效）。R102 ④ 守卫：
    // 下划线行若是合法空列表标记（单横线 `-`）不翻标题——按空列表项论
    const setext = SETEXT_RE.exec(line.trim());
    if (setext !== null && paragraph.length > 0 && !isEmptyListMarkerLine(line.trim())) {
      blocks.push({
        type: 'heading',
        level: setext[1]![0] === '=' ? 1 : 2,
        spans: inline(paragraph.join('\n')),
      });
      paragraph = [];
      i++;
      continue;
    }
    // 水平线
    if (HR_RE.test(line.trim())) {
      flushParagraph();
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }
    // 引用（连续 > 行归一块——子块化：剥一层前缀整段递归解析，42 轮件 C；
    // 2026-12-03 R31 补笔：支承 CommonMark 引用块惰性续行——非空、非围栏、
    // 末子块为段落且非新块起手的续行并入前段）。R100 ①：引用判定去列首限制
    //（先 trimStart 再判 `>`——任意缩进的 `>` 行同归引用块；去列首限制为有意
    // 设计：berry 无缩进代码块，不按 CommonMark「≤3 空格引用 / ≥4 空格缩进代码」
    // 分档——与 CommonMark 在 `para\n    > x` 形上的分歧登记在案）。
    // 2026-12-03 落码注②：holdback.ts 回持扫描侧同一判据——两处须同律）
    if (line.trimStart().startsWith('>')) {
      flushParagraph();
      const bodies: string[] = [];
      const quoteState: ContainerBodyState = { inFence: null, endsWithPara: false, inTable: false, prevPipe: false };
      while (i < lines.length) {
        const raw = lines[i]!;
        if (raw.trimStart().startsWith('>')) {
          // 剥 '> ' 或 '>' 前缀（无空格紧贴形同剥；前导缩进同剥）
          const stripped = raw.trimStart().replace(/^>\s?/, '');
          bodies.push(stripped);
          advanceContainerBodyState(quoteState, stripped);
          i++;
          continue;
        }
        // CommonMark 引用块惰性续行
        if (quoteState.inFence === null && quoteState.endsWithPara && !startsNewBlock(raw, lines, i)) {
          const lazy = raw.trimStart();
          bodies.push(lazy);
          advanceContainerBodyState(quoteState, lazy);
          i++;
          continue;
        }
        break;
      }
      // 体行剥前缀 join 喂 parseMarkdown 递归——纯函数递归零共享态；引用内
      // 空行 = 子块分隔、子段落逐源行结构与顶层同律；```md 围栏解包预扫天然重入
      //（条件④按子文本末行判——流式判稳侧 consequences 见 streaming tailSafe；
      // R100 ③：定稿路径 eofClosed 同参下传，引用内闭栏即体末行的围栏同解包）；
      // R107：引用内定义行由递归预扫收编入同一文档级定义表
      blocks.push({ type: 'quote', children: parseMarkdown(bodies.join('\n'), { refs, eofClosed, linkContext }) });
      continue;
    }
    // 列表项（每项一块——容器块 R31：首行内容 + 后续归属行递归解析为子块）
    const list = LIST_RE.exec(line);
    if (list !== null) {
      flushParagraph();
      const leading = list[1]!;
      const leadingCols = leadingIndentColumns(leading);
      const marker = list[2]!;
      const ordered = /\d/.test(marker);
      // 嵌套归属阈值 = 标记宽（CommonMark §2.2 4 列 Tab 停靠前导宽 + 标记 + 其后一个空格）
      const markerWidth = leadingCols + marker.length + 1;
      // 紧凑/松散判据（界面美化役批 §⑥——CommonMark tight/loose 逐邻近似）：
      // 前源行是列表项行 → 紧凑（源文相邻项渲染零空距）；前源行为空行或非
      // 列表行 → 松散（项前维持空行）。逐邻读取而非整列表判定——与拍板措辞
      // 「源文项间有空行的松散列表维持空行」逐对一致（严格 CommonMark 的
      // 整列表传染形不采）
      const tight = i > 0 && LIST_RE.test(lines[i - 1]!.trim());
      // 任务列表标记剥离（R102 ③）：项首行内容以 `[ ]`／`[x]`／`[X]` + 空白起头
      // → 置 task 位、首行内容取标记后的余文（项体照常递归解析）；裸 `[ ]`
      // 须原行有尾随空白才算任务（CommonMark GFM 律——零后随内容的 `[ ]` 字面）
      let firstLine = list[3] ?? '';
      let task: 'open' | 'done' | undefined;
      const taskMarker = TASK_MARKER_RE.exec(firstLine);
      if (taskMarker !== null) {
        task = taskMarker[1] === ' ' ? 'open' : 'done';
        firstLine = taskMarker[2]!;
      } else if (/^\[[ xX]\]$/.test(firstLine) && /[ \t]$/.test(lines[i]!)) {
        task = firstLine[1] === ' ' ? 'open' : 'done';
        firstLine = '';
      }
      // 项体收集（2026-12-03 R31 补笔）：
      // ① 缩进 ≥ 标记宽（CommonMark 4 列 Tab 停靠）的行剥标记宽前缀归项；
      // ② 项内围栏未闭时（bodyState.inFence !== null）所有体行（含 0 缩进）均归项直至闭栏；
      // ③ 围栏外且未隔空行（pendingBlanks === 0）、末子块为段落且非新块起手的未缩进 /
      //    缩进不足行（如无序 0 空格续行、有序 2 空格续行）按 CommonMark 惰性续行并入项体；
      // ④ 空行待定——后随归属行才并入（项内段落分隔），尾随空行不入项交回主循环。
      const body: string[] = [firstLine];
      const bodyState: ContainerBodyState = { inFence: null, endsWithPara: false, inTable: false, prevPipe: false };
      advanceContainerBodyState(bodyState, firstLine);
      let j = i + 1;
      let pendingBlanks = 0;
      while (j < lines.length) {
        const next = lines[j]!;
        if (next.trim() === '') {
          pendingBlanks++;
          j++;
          continue;
        }
        if (bodyState.inFence !== null) {
          // 列表项内围栏体行追踪：空行与 0 缩进体行均不断块，直至匹配闭栏
          for (let b = 0; b < pendingBlanks; b++) body.push('');
          pendingBlanks = 0;
          const stripped = stripLeadingIndentColumns(next, markerWidth);
          body.push(stripped);
          advanceContainerBodyState(bodyState, stripped);
          j++;
          continue;
        }
        if (leadingIndentColumns(next) >= markerWidth) {
          for (let b = 0; b < pendingBlanks; b++) {
            body.push('');
            advanceContainerBodyState(bodyState, '');
          }
          pendingBlanks = 0;
          const stripped = stripLeadingIndentColumns(next, markerWidth);
          body.push(stripped);
          advanceContainerBodyState(bodyState, stripped);
          j++;
          continue;
        }
        // CommonMark 惰性续行：未隔空行 + 末子块为段落 + 非新块起手 → 并入项内段落
        if (pendingBlanks === 0 && bodyState.endsWithPara && !startsNewBlock(next, lines, j)) {
          const lazy = stripLeadingIndentColumns(next, markerWidth);
          body.push(lazy);
          advanceContainerBodyState(bodyState, lazy);
          j++;
          continue;
        }
        break;
      }
      i = j - pendingBlanks;
      const itemIndent = listDepth + 1 + Math.floor(leadingCols / 4);
      blocks.push({
        type: 'list-item',
        ordered,
        marker: ordered ? marker : '•',
        // R-3 每层 4 列算式的层序：外层层级 + 1 + 体行残余缩进列 / 4（顶层外层 = −1）
        indent: itemIndent,
        loose: tight ? undefined : true,
        // R102 ③：任务列表勾选态（非任务项不设位——对象形零扰动）
        ...(task !== undefined ? { task } : {}),
        // 递归解析体行（纯函数递归零共享态——引用子块化同法；子列表层级以本项为基；
        // R107：项内定义行由递归预扫收编入同一文档级定义表；R100 ③：eofClosed 同参）
        children: parseMarkdown(body.join('\n'), { listDepth: itemIndent, refs, eofClosed, linkContext }),
      });
      continue;
    }
    // GFM 表格：当前行含未转义竖线 + 次行定界行 → 表头 + 定界 + 数据行。
    // 2026-12-03 R103 ①（07 篇 L211 3c 规范先行）：① 列数以分隔行为准（header /
    // 每行归一到 alignsOf 长度——多格截断、缺格补空，对标来源 codex normalize_row）；
    // ② 表体按 GFM 连续律吃到**空行或块级结构起手**（修前「无竖线行即止」）——
    // 多列表中无未转义竖线的单格行是 pulldown 式宽容解析的伪行（spillover）：
    // 剥离为表后段落文本，其后的管道行仍入表（对标来源 is_spillover_row +
    // 「Append spillover」步）；流式回持须同步跨伪行尾（holdback 同批复核）。
    if (hasUnescapedPipe(line) && i + 1 < lines.length && isTableSeparator(lines[i + 1]!)) {
      flushParagraph();
      const align = alignsOf(lines[i + 1]!);
      const columnCount = align.length;
      const header = normalizeRow(
        splitCells(line).map((cell) => inline(cell)),
        columnCount,
        () => [],
      );
      const rows: InlineSpan[][][] = [];
      const spillover: string[] = [];
      i += 2;
      while (i < lines.length) {
        const rowLine = lines[i]!;
        const rowText = rowLine.trim();
        if (rowText === '') break; // 空行终结表体
        if (startsNewBlock(rowLine, lines, i)) break; // 块级结构起手终结表体
        // 多列表的无竖线单格行 = 伪行（spillover）——剥离为表后文本（段落源行：行尾硬换行标记同剥）
        if (columnCount > 1 && !hasUnescapedPipe(rowLine)) spillover.push(stripHardBreakMarker(rowLine).trim());
        else
          rows.push(
            normalizeRow(
              splitCells(rowLine).map((cell) => inline(cell)),
              columnCount,
              () => [],
            ),
          );
        i++;
      }
      blocks.push({ type: 'table', header, rows, align });
      if (spillover.length > 0)
        blocks.push({ type: 'paragraph', lines: parseParagraphLines(spillover, refs, linkContext) });
      continue;
    }
    // 其余 → 段落累积（相邻块型出现时由各自 flush 断段）。收行时剥除行尾硬换行
    // 标记（R100 落码注①：反斜杠形与两空格形同事件——标记不入呈现面；setext 标题
    // 经同一累积位同剥）
    paragraph.push(stripHardBreakMarker(lines[i]!).trim());
    i++;
  }
  flushParagraph();
  return blocks;
}

/** parseMarkdown 取账形（R107）：块序列 + 引用式链接定义表 + 未命中引用 id 账 */
export interface ParsedMarkdownReport {
  readonly blocks: MarkdownBlock[];
  /** 归一化 label → 目的串（文档级——含嵌套容器递归预扫收编） */
  readonly definitions: LinkDefinitions;
  /** 引用式三形未命中的归一化 id（解析期未在定义表——去重、首现序） */
  readonly unresolvedReferenceIds: readonly string[];
}

/**
 * 块解析取账形（R107 消费位：StreamingMarkdown 记未命中账 + MarkdownDoc 存定义表
 * ——message_end 定稿时「曾有字面呈现的引用在后到定义中命中」即权威重建判据）。
 * 行内三形引用解析在 parseMarkdown 内单点收口，本函数只取账不改块。
 */
export function parseMarkdownWithReport(text: string, options?: ParseMarkdownOptions): ParsedMarkdownReport {
  const refs: LinkReferenceLedger = { definitions: new Map(), unresolved: new Set() };
  const blocks = parseMarkdown(text, { ...options, refs });
  return { blocks, definitions: refs.definitions, unresolvedReferenceIds: [...refs.unresolved] };
}

/**
 * 块间空距单源（R-3 紧凑列表律收窄）：相邻两块均为列表项且**前项单视觉行**
 * （prevRowCount ≤ 1）→ 0（零空距）；其余块对（含多行列表项 → 后项，补 1
 * 空行——与源文 tight/loose 无关，呈现层统一）→ 1（空行）。
 *
 * 消费位四处必须同律（行数算术错位即冻结面漂移）：markdown.ts layout()/
 * prefixRows() 的装配空行插入、streaming.ts measure()/stableLineCount() 的
 * 计数空行累加——四路共消费本函数且传前项渲染行数，「前缀已有行才补空行」
 * 语义由各调用位自守（零行块不改判据）。
 */
export function blockGap(prev: MarkdownBlock, next: MarkdownBlock, prevRowCount = 1): 0 | 1 {
  if (prev.type === 'list-item' && next.type === 'list-item') {
    return prevRowCount > 1 ? 1 : 0;
  }
  return 1;
}

/**
 * 项内子块间距（R31 容器化——对标来源 codex tui/src/markdown_render.rs 列表
 * 间距规则）：代码块前恒垫 1 空行（start_codeblock :1190-1221 AfterMultiline
 * 形）；嵌套列表起始不垫（start_list :1091-1097——仅最外层列表前垫，段落后
 * 紧跟的子项零空距）；**段落后紧跟的引用子块不垫**（2026-12-03 R100 ②——07 篇
 * L211 3c 规范先行「非首子块引用另起行缩进标记宽 + `> `」；对标来源
 * markdown_render_tests.rs list_item_text_then_blockquote / blockquote_inside_nested_list
 * 帧「文本行 → `   > quoted`」零间隔行）；其余循 blockGap（兄弟项多行后补空行
 * ——兄弟项间保空行）。
 */
export function childGap(prev: MarkdownBlock, next: MarkdownBlock, prevRowCount = 1): 0 | 1 {
  if (next.type === 'code') return 1;
  if (next.type === 'list-item' && prev.type !== 'list-item' && prev.type !== 'code') return 0;
  if (next.type === 'quote' && prev.type === 'paragraph') return 0;
  return blockGap(prev, next, prevRowCount);
}

/** 行内段结构相等（blockEquals 的 span 位支路——href 第 6 字段随 OSC-8 批入册：
 *  流式块缓存承接判据含链接目标——目标漂移即结构漂移不承接；strike 第 7 字段随
 *  R101 入册） */
function spanEquals(a: InlineSpan, b: InlineSpan): boolean {
  return (
    a.text === b.text &&
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.code === b.code &&
    a.href === b.href &&
    a.strike === b.strike
  );
}

/** span 序列结构相等（逐位全等） */
function spansEquals(a: readonly InlineSpan[], b: readonly InlineSpan[]): boolean {
  if (a.length !== b.length) return false;
  for (let k = 0; k < a.length; k++) {
    if (!spanEquals(a[k]!, b[k]!)) return false;
  }
  return true;
}

/** 逐源行 span 序列结构相等（paragraph.lines） */
function linesEquals(a: readonly (readonly InlineSpan[])[], b: readonly (readonly InlineSpan[])[]): boolean {
  return a.length === b.length && a.every((line, k) => spansEquals(line, b[k]!));
}

/**
 * 块结构相等（深比较无引用相等捷径——流式增量件的块级缓存命中判据，
 * R1「(text,width) 块级缓存」的 text 侧；同构同内容即命中）。
 */
export function blockEquals(a: MarkdownBlock, b: MarkdownBlock): boolean {
  if (a.type !== b.type) return false;
  switch (a.type) {
    case 'heading':
      return a.level === (b as typeof a).level && spansEquals(a.spans, (b as typeof a).spans);
    case 'paragraph':
      return linesEquals(a.lines, (b as typeof a).lines);
    case 'list-item':
      return (
        a.ordered === (b as typeof a).ordered &&
        a.marker === (b as typeof a).marker &&
        a.indent === (b as typeof a).indent &&
        a.loose === (b as typeof a).loose && // 松散位参与相等（缓存承接防错位）
        a.task === (b as typeof a).task && // 任务勾选位参与相等（R102 ③——渲染标记随位变）
        // 子块递归结构相等（R31 容器化——续行到达使 children 变即不承接）
        a.children.length === (b as typeof a).children.length &&
        a.children.every((child, k) => blockEquals(child, (b as typeof a).children[k]!))
      );
    case 'code': {
      const other = b as typeof a;
      return (
        a.language === other.language &&
        a.open === other.open &&
        a.lines.length === other.lines.length &&
        a.lines.every((line, k) => line === other.lines[k])
      );
    }
    case 'quote':
      // 子块化（42 轮件 C）：children 逐块递归结构相等
      return (
        a.children.length === (b as typeof a).children.length &&
        a.children.every((child, k) => blockEquals(child, (b as typeof a).children[k]!))
      );
    case 'table': {
      const other = b as typeof a;
      return (
        a.header.length === other.header.length &&
        a.header.every((spans, k) => spansEquals(spans, other.header[k]!)) &&
        a.rows.length === other.rows.length &&
        a.rows.every(
          (row, r) =>
            row.length === other.rows[r]!.length && row.every((spans, k) => spansEquals(spans, other.rows[r]![k]!)),
        ) &&
        a.align.length === other.align.length &&
        a.align.every((v, k) => v === other.align[k])
      );
    }
    case 'hr':
      return true;
  }
}
