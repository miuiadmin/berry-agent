/**
 * 主屏 inline 形态 ANSI 编舞基件（07 §4.1「屏幕模型双形态」主屏条——批 10e）。
 *
 * 主屏物理形态：DECSTBM 滚动区承载正文（区底写满自动滚——滚出视口整行交
 * 终端原生 scrollback），固定区（输入框 + 状态行）钉屏底区外、绝对位可知。
 * 本件提供四组原语：
 * - 网格行 → ANSI 序列化（cell 样式 + 字素——与 diff 件行写出同语义：续格
 *   跳过、语义空格字面、行尾不填充）；
 * - 网格行 → 带样式行（StyleRun 段族——批 10f-4 件 8 回看器 cell 写出形的
 *   数据源；带样式行 → ANSI 序列化同件在位，主屏直写与回看器零第二渲染器）；
 * - 定位序列（绝对 CUP / 相对 CUU·CUD / CR / EL）与光标保存恢复；
 * - 行级差分（固定区重画——变行重写、未变行零写出，行粒度复用 cellEquals）；
 * - 宽帽原语 clampRuns / capStyledLine（2026-09-20 TUI 修复组 1 批 F4——
 *   序列化单源层屏宽帽：plain 整字截断 + 游程同步钳制，主屏直写产出面
 *   超宽行 autowrap 物理行账漂移的收口位）+ capAnsiLine（TUI 第四役 fx2-A：
 *   已序列化 ANSI 行的显示宽帽——补吐缓冲行宽收口，SGR 零宽透传不丢色）。
 */
// width 三原语（sanitizeDisplayText/truncateToWidth/consumeEscapeSequence）经
// engine 聚合面（index）消费——TUI 第四役残腿收纳（子目录直达形撤除）；
// consumeEscapeSequence 为 49 轮件 B 收敛单源（本地镜像撤除）；色值构造
// 三件（ansiColor/color256/colorRgbOf）供 parseAnsiRuns SGR 参数族映射
import {
  ansiColor,
  cellEquals,
  color256,
  colorRgbOf,
  colorSgrBg,
  colorSgrFg,
  consumeEscapeSequence,
  EMPTY_STYLE,
  graphemeWidth,
  sanitizeDisplayText,
  splitGraphemes,
  stringWidth,
  styleEquals,
  tabStopAdvance,
  textIsUrlOnly,
  truncateToWidth,
  type CellGrid,
  type CellStyle,
  type ColorValue,
} from '../../engine/index.js';
import type { StyledGrapheme } from '../markdown/layout.js';
import { webHref } from '../markdown/inline.js';

/** ESC 前缀 */
const ESC = '\x1b';

/**
 * 样式段（批 10f-4 件 8 回看器——带样式行的呈现词汇）：逻辑行内同样式连续
 * 区间，端点 = plain 文本的 UTF-16 下标（start 含 / end 不含）。段间空隙 =
 * 裸文本（无样式），段升序不交叠由构造方（gridRowToStyled / 各块序列化）保证。
 */
export interface StyleRun {
  readonly start: number;
  readonly end: number;
  readonly style: CellStyle;
  /**
   * 链接目标（挖掘 36 轮〔5〕OSC-8 段级元数据）：styledLineToAnsi 发射位译
   * OSC-8 包裹；缺席 = 裸段。合并合法性判据 = styleEquals && 端点连续 &&
   * href 相等（构造位执法——两相邻同样式异 href 链段不得并段丢边界）。
   */
  readonly href?: string;
}

/**
 * 带样式行：plain 纯文本供折叠宽算术 / 搜索消费（零转义零样式混入）；
 * runs 供 cell 网格呈现消费。主屏 ANSI 直写形（gridRowToAnsi / 简行 dim）
 * 与件 8 回看器 cell 写出形共用同一数据源——零第二渲染器（07 件 8 数据源
 * 条款的结构位）。
 */
export interface StyledLine {
  readonly plain: string;
  readonly runs: readonly StyleRun[];
  /**
   * R-2 全宽带行级尾腿（Codex 样式复刻）：行尾残区（正文末列 → 屏宽）铺满
   * 该 bg。行级属性而非游程越界——越 plain.length 的段会破 clampRuns /
   * capStyledLine「end ≤ plain 长」不变量，且截断路须显式透传本字段。
   * 双载体各自解释（零第二渲染器）：ANSI 形 = bg 着色态发 EL（BCE——
   * back color erase，终端以当前背景色擦除至行尾）；viewer 形 = 文本末列
   * 到 region 右缘逐格补底。缺席 = 无尾腿（素行行为零变）。
   */
  readonly fillBg?: ColorValue;
}

/** 缺省样式判据：styleEquals 对 EMPTY_STYLE 单源（CellStyle 增字段自动同步——
 * 勿手工罗列字段判缺省，10f-4 核验轮勘正） */
function isDefaultStyle(style: CellStyle): boolean {
  return styleEquals(style, EMPTY_STYLE);
}
/** SGR 全复位 */
export const SGR_RESET = `${ESC}[0m`;
/** EL 0：自光标至行尾 */
export const EL_TO_EOL = `${ESC}[K`;
/** 回行首（列 0——不滚行） */
export const CR = '\r';
/** 换行（滚动区内：区底自动滚、区外/中部只下移） */
export const LF = '\n';
/** 清全屏 + 光标归位（repaint 路） */
export const CLEAR_SCREEN = `${ESC}[2J${ESC}[H`;
/**
 * 重画清屏（41 轮件 I——repaint 清 scrollback）：DECSTBM 复原→2J→H→3J 单写。
 * `\x1b[r` 前置防滚动区在身时 E3 行为分叉；3J（xterm E3 扩展——不识终端自
 * 忽略，退化双卷无害）擦 scrollback：重画 = 权威重建 ⇒ scrollback 镜像最新
 * 重建（旧宽残卷交错消除）。`\x1b[2J\x1b[H` 连续子串保持——toContain 族断
 * 言零破。start 首画不清 scrollback（用户入场前史不销毁——恒走 CLEAR_SCREEN）。
 */
export const REPAINT_PURGE_CLEAR = `${ESC}[r${CLEAR_SCREEN}${ESC}[3J`;
/** 设滚动区 DECSTBM（1 基行号——底部固定区留区外） */
export function setScrollRegion(bottomRow1Based: number): string {
  return `${ESC}[1;${bottomRow1Based}r`;
}
/** 绝对定位（0 基入参——固定区专用：区外钉屏底、绝对位可知） */
export function cup(row: number, col: number): string {
  return `${ESC}[${row + 1};${col + 1}H`;
}
/** 相对上移 n 行（CUU——滚动区内槽位重画定位；边缘安全不滚） */
export function cuu(n: number): string {
  return n > 0 ? `${ESC}[${n}A` : '';
}
/** 相对下移 n 行（CUD——边缘安全不滚） */
export function cud(n: number): string {
  return n > 0 ? `${ESC}[${n}B` : '';
}

/**
 * OSC-8 开序列（挖掘 36 轮〔5〕）：`\x1b]8;;<destination>\x1b\\`——**ST 终界**
 * 非 BEL（主屏 writeLine 控制字节兜底剥 BEL（\x07 在剥除域）保 ESC——BEL 形
 * 序列到屏即断链，ST 形两字节双双存活；07 篇主屏消毒律条款的物理定谳）。
 * destination 经 webHref 复验（单源判据——非 web scheme / 控制字载荷）不过
 * 返 ''=当无链（发射位静默退裸文本）。
 */
export function osc8Open(destination: string): string {
  const href = webHref(destination);
  return href === undefined ? '' : `${ESC}]8;;${href}${ESC}\\`;
}

/** OSC-8 闭序列（空目标形——与开序列同 ST 终界） */
export const OSC8_CLOSE = `${ESC}]8;;${ESC}\\`;
/** 保存光标位置（DECSC——VT100 标准；主屏超宽 URL 行续行预清用，与 codex SavePosition 同效） */
export const SAVE_CURSOR = `${ESC}7`;
/** 恢复光标位置（DECRC——VT100 标准；与 SAVE_CURSOR 配对） */
export const RESTORE_CURSOR = `${ESC}8`;

/** 样式 → SGR（与 diff 件 buildSgr 同语义：属性位 + 三档前景背景全量形——色段单源 = engine color 件；简行块直拼消费） */
export function buildSgr(style: {
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
  inverse?: boolean;
  strikethrough?: boolean;
  fg?: ColorValue;
  bg?: ColorValue;
}): string {
  const params: string[] = [];
  if (style.bold) params.push('1');
  if (style.dim) params.push('2');
  if (style.italic) params.push('3');
  if (style.underline) params.push('4');
  if (style.inverse) params.push('7');
  if (style.strikethrough) params.push('9');
  if (style.fg !== undefined) params.push(colorSgrFg(style.fg));
  if (style.bg !== undefined) params.push(colorSgrBg(style.bg));
  return params.length > 0 ? `${ESC}[${params.join(';')}m` : '';
}

/**
 * 网格行 → ANSI 文本及满宽判定（内部单源：供 gridRowToAnsi 与 renderFixedRegionDiff 共用）。
 * `fullWidth` 严格要求 `last >= 0 && last === grid.columns - 1`（`last >= 0` 防 `columns === 0` 退化误命中）。
 */
function gridRowToAnsiWithEdge(grid: CellGrid, row: number): { readonly text: string; readonly fullWidth: boolean } {
  // 内容末列 = 最右非空格格（续格属首格字素占位、算内容延伸）
  let last = -1;
  for (let col = grid.columns - 1; col >= 0; col--) {
    if (!cellEquals(grid.getCell(row, col), null)) {
      last = col;
      break;
    }
  }
  if (last < 0) return { text: '', fullWidth: false };
  let out = '';
  // 当前样式序列（'' = 裸文本态；同样式零冗余、变化点复位再设——与 diff 件同纪律）
  let currentSgr = '';
  for (let col = 0; col <= last; col++) {
    const cell = grid.getCell(row, col);
    if (cell !== null && cell.width === 0) continue; // 续格跳过
    if (cell === null) {
      // 行中空洞先归零样式再写空格，防止前段样式（尤其背景色）泄漏进同行后续空洞
      if (currentSgr !== '') {
        out += SGR_RESET;
        currentSgr = '';
      }
      out += ' '; // 语义空格（行中内容洞）字面写
      continue;
    }
    const sgr = buildSgr(cell.style);
    if (sgr !== currentSgr) {
      out += (currentSgr !== '' ? SGR_RESET : '') + sgr;
      currentSgr = sgr;
    }
    out += cell.grapheme;
  }
  if (currentSgr !== '') out += SGR_RESET; // 行尾归零——不染后续写出
  return { text: out, fullWidth: last >= 0 && last === grid.columns - 1 };
}

/**
 * 网格行 → ANSI 文本（无内容返回空串——调用方据此跳过写出）。
 * 行尾变空白不产 EL（直写正文行是追加语义、行尾从无旧残留——EL 归擦区编舞）。
 */
export function gridRowToAnsi(grid: CellGrid, row: number): string {
  return gridRowToAnsiWithEdge(grid, row).text;
}

/**
 * 网格行 → 带样式行（批 10f-4 件 8——回看器 cell 写出形的数据源）。
 * 行走序与 gridRowToAnsi 同构（末列内容界 + 续格跳过 + 空洞空格），相邻同样式
 * 格合并为单段；缺省样式段不产段（与空隙同形——序列化零冗余的基础）。
 * 无内容行返回 null（调用方按需补空行——与 gridRowToAnsi 空串约定同构）。
 */
export function gridRowToStyled(grid: CellGrid, row: number): StyledLine | null {
  // 内容末列 = 最右非空格格（续格属首格字素占位、算内容延伸）
  let last = -1;
  for (let col = grid.columns - 1; col >= 0; col--) {
    if (!cellEquals(grid.getCell(row, col), null)) {
      last = col;
      break;
    }
  }
  if (last < 0) return null;
  let plain = '';
  const runs: StyleRun[] = [];
  for (let col = 0; col <= last; col++) {
    const cell = grid.getCell(row, col);
    if (cell !== null && cell.width === 0) continue; // 续格跳过（首格已携整字素）
    const grapheme = cell === null ? ' ' : cell.grapheme; // 语义空格（行中内容洞）
    const style = cell === null ? EMPTY_STYLE : cell.style;
    const start = plain.length;
    plain += grapheme; // 全字素入 plain（缺省样式字素是空隙文本——不丢字）
    if (isDefaultStyle(style)) continue; // 缺省段不产段（gap 即裸文本）
    // 同样式紧邻续段合并（段端点连续才并——中间有缺省格即断开）
    const prev = runs[runs.length - 1];
    if (prev !== undefined && styleEquals(prev.style, style) && prev.end === start) {
      runs[runs.length - 1] = { start: prev.start, end: start + grapheme.length, style };
    } else {
      runs.push({ start, end: start + grapheme.length, style });
    }
  }
  return { plain, runs };
}

/**
 * doc 装配行（StyledGrapheme[]）→ 带样式行（行集直转——挖掘 36 轮批〔5〕
 * 自 transcript.ts 升格单源导出）：忠实镜像「doc.render 落格 CellGrid +
 * gridRowToStyled 读回」的净效果，免去整面网格分配/落格/读回——逐行语义等价
 * 要点（与 cell.ts / 本件两处的单源语义逐条对齐）：
 * - 落格净效果：tab 原样直转（R121 起 8 列停靠行 aware——inline 透传终端，
 *   上注「展开两空格」不再适用；副屏经 writeText 同账展开）、其余 C0/DEL 跳过
 *   不占宽（行集在 layout 件已源头消毒——本位防御镜像）、零宽字素 setCell
 *   丢弃、越列写静默吸收（col ≥ 起列 + columns 截停；宽字素末列基格仍写——
 *   续格越界丢弃）；
 * - 读回净效果（gridRowToStyled 同律）：行尾缺省空格修剪（写入的缺省空格
 *   与未写格同判——尾部默认空格不入 plain）、缺省样式段不产段（gap 即裸
 *   文本）、相邻同样式且端点连续的段合并、无内容行返空行。
 *
 * 消费方（三路同轴——transcript renderDocLines / thinking 展开体 / 尾窗
 * renderSlotTailLines，行集直转批后统一经本函数；置于本件与 gridRowToStyled
 * 同件成对：两者互为等价镜像，语义漂移以对方为参照即时暴露；且避免
 * transcript ↔ thinking 互 import 环——本件两消费方皆已既有导入）。
 */
export function docRowToStyledLine(row: readonly StyledGrapheme[], columns: number, startColumn = 0): StyledLine {
  // 虚拟落格（dense 形——写入连续无洞：零宽/控制跳过不推进列位）；href 随
  // 字素入格（Cell 无此位——正是行集直转替代 CellGrid 往返的动因）
  // R32「整行仅 URL 不预折」行（markdown 层 unwrap 档产出——越宽交终端软折）：不按
  // columns 裁格；判据 = 行宽 > columns ∧ 整行仅 URL（装饰性标记不计）。其余越宽形
  //（整字独行 / 防御）照旧裁格。副屏不经本函数取超宽行（ScrollView 自折）。
  // R121：startColumn = 行集显示起列（bullet 槽 `• ` 2 列——与折行引擎同基）：tab 列位
  // 自起列按停靠位推进、裁格界 = startColumn + columns（行宽按起列相对计——否则 gutter
  // 下含 tab 行被按起列 0 的停靠位误裁）
  const rowText = row.map((cell) => cell.grapheme).join('');
  const bound = startColumn + columns;
  const clip = !(stringWidth(rowText, startColumn) > columns && textIsUrlOnly(rowText));
  const cells: { grapheme: string; style: Readonly<CellStyle> | undefined; href?: string }[] = [];
  let col = startColumn;
  for (const cell of row) {
    const code = cell.grapheme.charCodeAt(0);
    if (code === 0x09) {
      // R121（2026-12-03 翻档——上注「tab 展开两空格」不再适用）：tab 原样直转——
      // inline 主屏透传 `\t` 交终端自身停靠（行集已在折行引擎按同一停靠位算好行
      // 宽，终端展开与账一致）；列位按 8 列停靠推进（裁格判据行 aware）。副屏 /
      // 回看器取本行后经 CellBuffer writeText 行 aware 展开同律；极窄屏首素 `\t`
      // 停靠位越界时按剩余宽钳制放行（乙 M6——与 CellGrid.writeText 同律，不产幽灵空行）
      const advance = tabStopAdvance(col);
      if (clip && col + advance > bound) {
        // 乙 M6 + 二轮乙 #2：极窄屏行首或仅含块前缀/缩进空格（如 `> ` / `  ` / `• `）后的被钳制 `\t`
        // 按剩余宽放行（与 CellGrid.writeText 同律，避免退成幽灵空行）；正文内容后的越界 `\t` 仍裁格丢弃
        const leadingOnly =
          cells.length === 0 || /^ *(?:(?:>|•|[-*+]|[0-9]+\.) +)*$/.test(cells.map((c) => c.grapheme).join(''));
        if (leadingOnly && col < bound) {
          cells.push({ grapheme: cell.grapheme, style: cell.style, href: cell.href });
          col = bound;
        }
        break; // 越列写静默吸收（整素跨界丢弃；钳制放行后行已满同停）
      }
      cells.push({ grapheme: cell.grapheme, style: cell.style, href: cell.href });
      col += advance;
      continue;
    }
    if (code < 0x20 || code === 0x7f) continue; // 控制字素落格跳过不占宽（防御镜像——行集已消毒）
    const w = graphemeWidth(cell.grapheme);
    if (w === 0) continue; // 零宽字素 setCell 丢弃（防御镜像——splitGraphemes 已合流）
    if (clip && col >= bound) break; // 越列写静默吸收（整字独行超帽形与网格兜底同律；URL-only 不预折行例外）
    cells.push({ grapheme: cell.grapheme, style: cell.style, href: cell.href });
    col += w;
  }
  // 行尾缺省空格修剪（cellEquals 归一基准：' ' + EMPTY_STYLE + width 1）
  let last = cells.length - 1;
  while (last >= 0) {
    const tailCell = cells[last]!;
    if (tailCell.grapheme !== ' ') break;
    if (tailCell.style !== undefined && !styleEquals(tailCell.style, EMPTY_STYLE)) break;
    last--;
  }
  if (last < 0) return { plain: '', runs: [] }; // 无内容行（gridRowToStyled null 同构——调用面保空行）
  let plain = '';
  const runs: StyleRun[] = [];
  for (let i = 0; i <= last; i++) {
    const cell = cells[i]!;
    const start = plain.length;
    plain += cell.grapheme;
    // 缺省样式且无链不产段（gap 即裸文本）；href 在场即产段——裸 URL 后注段
    // 无观感样式（仅元数据律），缺省跳过会丢链，故 style=EMPTY_STYLE 产段
    //（序列化零 SGR 字节——观感零变）
    if (cell.href === undefined && (cell.style === undefined || styleEquals(cell.style, EMPTY_STYLE))) continue;
    const style = cell.style === undefined ? EMPTY_STYLE : cell.style;
    // 相邻可并段合并（styleEquals + 端点连续 + href 相等——异 href 不并防丢链界）
    const prev = runs[runs.length - 1];
    if (prev !== undefined && styleEquals(prev.style, style) && prev.end === start && prev.href === cell.href) {
      runs[runs.length - 1] = { start: prev.start, end: start + cell.grapheme.length, style, href: cell.href };
    } else {
      runs.push({ start, end: start + cell.grapheme.length, style, href: cell.href });
    }
  }
  return { plain, runs };
}

/**
 * 带样式行 → ANSI 串（主屏直写形——与 gridRowToAnsi 同语义的行序列化：
 * 样式变化点复位再设、同样式零冗余、行尾归零不染后续写出）。
 * renderBlockLines 经本函数从带样式行导出 ANSI 形——两形零第二渲染器。
 *
 * OSC-8 链态机（挖掘 36 轮〔5〕）：run.href 携链 → osc8Open（ST 终界）前导
 * 包裹、href 变化/空隙/行尾先 OSC8_CLOSE——发射位单源（gridRowToAnsi 无链
 * 形与素行字节面零变）。
 *
 * 消毒兜底（2026-09-20 TUI 修复组 1 批 F2）：发射位逐切片经
 * sanitizeDisplayText（CR 与 ESC 残留序列剥除；tab 自 2026-12-03 R121 起缺省
 * **保留**——inline 主屏透传 `\t` 交终端自身停靠，上注「tab 展开 2 空格」不再
 * 适用）——游程下标仍锚原 plain（消毒只在发射时改字节不改下标面，段几何零
 * 漂移）；构造位（wrapText / layoutParts / 各块序列化）已源头消毒，本位实践上
 * 恒空转，是 inline 面控制字节落屏的末道防线。
 */
export function styledLineToAnsi(line: StyledLine): string {
  const { plain, runs } = line;
  // runs 空早退仅限素行——fillBg 在场的空行（三明治包夹）须走主路发纯带
  //（bg SGR + EL + 归零），不得短路丢弃尾腿
  if (runs.length === 0 && line.fillBg === undefined) return sanitizeDisplayText(plain);
  let out = '';
  let currentSgr = '';
  // 链态机（挖掘 36 轮〔5〕OSC-8）：currentHref = 当前开链的已消毒目标
  //（undefined = 链外态）。闭合序律：href 变化/段前空隙/段尾空隙/行尾/fillBg
  // 尾腿前——一律先 OSC8_CLOSE（链不吞裸段、不吞 EL、不染后续写出）。
  let currentHref: string | undefined;
  const closeLink = (): void => {
    if (currentHref !== undefined) {
      out += OSC8_CLOSE;
      currentHref = undefined;
    }
  };
  let pos = 0;
  for (const run of runs) {
    if (run.start > pos) {
      // 段前空隙：先闭链再归零写裸文本（切片发射位消毒）——链不吞裸段
      closeLink();
      if (currentSgr !== '') {
        out += SGR_RESET;
        currentSgr = '';
      }
      out += sanitizeDisplayText(plain.slice(pos, run.start));
    }
    // 链目标发射位复验（webHref 单源——构造位已消毒，本位末道防线）：
    // 非法形当无链（裸段照写）；合法形与当前开链同目标零冗余重开
    const href = run.href === undefined ? undefined : webHref(run.href);
    if (href === undefined) closeLink();
    const sgr = buildSgr(run.style);
    if (sgr !== currentSgr) {
      out += (currentSgr !== '' ? SGR_RESET : '') + sgr;
      currentSgr = sgr;
    }
    if (href !== undefined && href !== currentHref) {
      closeLink(); // 异链切换：先闭旧链再开新链（同色 SGR 不复位——链切换独立于色切换）
      out += osc8Open(href); // 已过 webHref——直构形
      currentHref = href;
    }
    out += sanitizeDisplayText(plain.slice(run.start, run.end));
    pos = run.end;
  }
  if (pos < plain.length) {
    // 段尾空隙：先闭链再归零写裸文本（切片发射位消毒）
    closeLink();
    if (currentSgr !== '') {
      out += SGR_RESET;
      currentSgr = '';
    }
    out += sanitizeDisplayText(plain.slice(pos));
  }
  closeLink(); // 行尾闭合（先于终局归零/尾腿——链不染后续写出）
  // R-2 全宽带尾腿：fillBg 在场 → 以 bg 着色态发 EL（BCE——终端以当前背景
  // 色擦除至行尾，行尾残区铺满 bg）。尾段已持同 bg（user 块正文行常态形）
  // 直随 EL 零冗余再设；否则归零后再设。EL 后统一走行尾归零不染后续写出。
  //（链已在上一行闭合——尾腿在链外）
  if (line.fillBg !== undefined) {
    const fillSgr = buildSgr({ bg: line.fillBg });
    if (fillSgr !== currentSgr) {
      out += (currentSgr !== '' ? SGR_RESET : '') + fillSgr;
      currentSgr = fillSgr;
    }
    out += EL_TO_EOL;
  }
  if (currentSgr !== '') out += SGR_RESET;
  return out;
}

/**
 * 超长截断后游程钳制（越界段丢弃、跨界段收尾——limit 即 plain 上限）。
 * 2026-09-20 TUI 修复组 1 批自 tool-card.ts 升格单源导出——宽帽族
 * （capStyledLine / 插件卡体行 / diff 对行）共用一钳。
 */
export function clampRuns(runs: readonly StyleRun[], limit: number): StyleRun[] {
  const out: StyleRun[] = [];
  for (const run of runs) {
    if (run.start >= limit) continue;
    out.push(run.end <= limit ? run : { ...run, end: limit });
  }
  return out;
}

/**
 * 带样式行屏宽帽（F4——序列化单源层宽帽原语）：plain 按显示宽整字截断
 * （truncateToWidth——宽字跨界整字丢弃不产半字）+ runs 同步钳制到截断后
 * UTF-16 长。未超帽原样返回（同引用零分配快路）。产出面（主屏直写 /
 * 回看器 cell 写出）超宽行交终端 autowrap 产未记账物理行的收口位。
 *
 * 省略号形（界面美化役批①——一切用户面截断走 `…` 单源口径）：超帽截断
 * 改「截 columns-1 + 追 `…`（宽 1 恰满帽）」——被切行与真实行尾可辨（裸
 * 截的悄然吃字不可辨）。`…` 随截断点既有着色：尾段覆盖截断点（含被钳段）
 * 延伸一格吞入；截断点在裸文本段 = 裸省略号（diff-viewer ellipsize 同律——
 * 记号随段既有着色）。
 */
/** capStyledLine 选项（2026-12-03 R32 射界注：URL-only 不预折豁免收窄为 opt-in） */
export interface CapStyledLineOptions {
  /**
   * 整行仅 URL 不预折豁免（缺省 false——严格截断到 columns）：
   * 仅 markdown / streaming 散文块正文出口显式开启（07 §4.1 L206 射界注）；
   * 工具卡、exec 折叠窗、通知与决策行等单行产出面保持严格截断与行数计数自洽。
   */
  readonly preserveUrlOnly?: boolean;
}

export function capStyledLine(line: StyledLine, columns: number, options?: CapStyledLineOptions): StyledLine {
  if (columns <= 0) return { plain: '', runs: [] }; // 帽 0 防御——空行形（不产半记号）
  // R32（opt-in）：仅散文块正文显式声明 preserveUrlOnly 才豁免整行仅 URL 越宽行
  if (options?.preserveUrlOnly === true && stringWidth(line.plain) > columns && textIsUrlOnly(line.plain)) return line;
  const plain = truncateToWidth(line.plain, columns);
  if (plain === line.plain) return line; // 未超帽——同引用快路
  const cut = truncateToWidth(line.plain, columns - 1); // 留 1 格给省略号
  const runs = clampRuns(line.runs, cut.length);
  // 尾段恰收在截断点 → 延伸一格吞省略号（随段既有着色）；否则裸省略号。
  // fillBg 尾腿透传（R-2——截断行带仍染到右缘，字段缺失即素行降级）
  const last = runs[runs.length - 1];
  if (last !== undefined && last.end === cut.length) {
    runs[runs.length - 1] = { ...last, end: cut.length + 1 };
  }
  return { plain: cut + '…', runs, fillBg: line.fillBg };
}

/**
 * ANSI 行显示宽（R32——行宽汇总原语；主屏不预折 URL 行的物理行账源）：已序列化整行的
 * 显示宽——ESC 序列零宽整段透传（consumeEscapeSequence 单源）、tab 自 R121 起按 8 列
 * 停靠位推进（tabStopAdvance 行 aware——上注「tab 记 2」不再适用；行自列 0 起算，与
 * writeLine CR 起笔一致）、其余字素按显示宽累加。与 capAnsiLine 同扫描口径（不截断只计量）。
 */
export function ansiLineWidth(line: string): number {
  let col = 0;
  let i = 0;
  while (i < line.length) {
    if (line.charCodeAt(i) === 0x1b) {
      i = consumeEscapeSequence(line, i);
      continue;
    }
    let j = i;
    while (j < line.length && line.charCodeAt(j) !== 0x1b) j++;
    for (const g of splitGraphemes(line.slice(i, j))) col += g === '\t' ? tabStopAdvance(col) : graphemeWidth(g);
    i = j;
  }
  return col;
}

/** 终端软折物理行模拟结果（N2——主屏 writeLine 与槽物理高单源） */
export interface TerminalWrapMetrics {
  /** 终端 autowrap 实际占用的物理行数（下限 1） */
  readonly rows: number;
  /**
   * 末字素是否恰好落在最右列缘（VT100 pending-wrap 态）：
   * - true：末物理行全部列已被覆写且光标停在末列，发 EL 0 会擦除末列字符，故免发 EL；
   * - false：末物理行右侧仍有未覆写列（含宽字在行末剩 1 列早折后落新行之形），须发 EL 清残影。
   */
  readonly endsAtColumnEdge: boolean;
}

/**
 * 终端软折模拟走查（`measureTerminalWrap` / `terminalWrapTailRow` 共用内部单源——2026-12-03
 * Wave 2 第二轮冷读 N2 主屏物理行账，2026-12-13 冷读第 3 轮扩末物理行定位）：
 * 逐字素按终端 autowrap 规则累宽（ESC 序列零宽整段透传，兼容已序列化 ANSI 串与纯文本）：
 * - 区分 `pendingWrap: boolean` 与光标列 `col`（`0..limit - 1`，乙 M3 精确模拟 VT100）：
 *   - 遇 `\t` 若 `!pendingWrap`，推进至 `Math.min(limit - 1, col + tabStopAdvance(col))` 且绝不置
 *     `pendingWrap`（终端制表符止步末列但不覆写末列字符，后续单列字素仍落末列）；已在 `pendingWrap`
 *     时留在末列维持 `pendingWrap`，不进位；
 *   - 行末剩 1 列遇 2 列宽字（`col + w > limit` 且 `col > 0`）→ 整字下移至下一物理行
 *     （规范 07 篇 L206「第二列不悬挂」），而非按 `ceil(总宽 / cols)` 线性除法估算；
 *   - 前一可见非零宽字素恰写满末列（`pendingWrap = true`）后再来非零宽字素 → 进位至下一物理行；
 *   - 零宽字素（`w === 0`）不推进列也不改变 `pendingWrap`；单字素宽 > cols（如 1 列屏遇双宽字）
 *     在行首直接承载并置 `pendingWrap = true`（不空推前一行）；
 *   - 末态 `endsAtColumnEdge = pendingWrap`（仅可见非零宽字素填满末列时为真）。
 * O(行宽)，复用 `consumeEscapeSequence` + `splitGraphemes` + `graphemeWidth`。
 *
 * `onStateEscape` 在场时按原序回报行内每个零宽状态序列（SGR / OSC-8——擦除、定位等动作序列
 * 不回报）的 UTF-16 起点与文本，供末物理行片段前置重放终端属性态；缺省零分配（量高热路径）。
 */
function walkTerminalWrap(
  line: string,
  cols: number,
  onStateEscape?: (at: number, seq: string) => void,
): TerminalWrapWalk {
  const limit = Math.max(1, Math.trunc(cols));
  let rows = 1;
  let col = 0; // 光标所在列（0..limit - 1）
  let pendingWrap = false; // VT100 pending-wrap 态：仅可见非零宽字素填满末列时置真
  let tailStart = 0; // 末物理行首个可见非零宽字素的 UTF-16 下标
  let i = 0;
  while (i < line.length) {
    if (line.charCodeAt(i) === 0x1b) {
      const end = consumeEscapeSequence(line, i);
      if (onStateEscape !== undefined) {
        const seq = line.slice(i, end);
        if (isSgrSequence(seq) || parseOsc8State(seq) !== null) onStateEscape(i, seq);
      }
      i = end;
      continue;
    }
    let j = i;
    while (j < line.length && line.charCodeAt(j) !== 0x1b) j++;
    let at = i; // 当前字素在整行中的 UTF-16 起点
    for (const g of splitGraphemes(line.slice(i, j))) {
      const graphemeAt = at;
      at += g.length;
      if (g === '\t') {
        // R121 × 乙 M3：VT100 制表符在 !pendingWrap 时推进至下一个 8 列停靠位并钳至末列 limit - 1，
        // 绝不置 pendingWrap；已在 pendingWrap 时留在末列不进位
        if (!pendingWrap) col = Math.min(limit - 1, col + tabStopAdvance(col));
        continue;
      }
      const w = graphemeWidth(g);
      if (w === 0) continue; // 零宽组合/控制字素不推进列也不触发软折
      const rowsBefore = rows;
      if (pendingWrap) {
        // 已处 pending-wrap 态再遇非零宽字素 → 先换行到下一物理行首列
        rows++;
        col = 0;
        pendingWrap = false;
      }
      if (col + w > limit) {
        if (col > 0) {
          // 行末余宽不足（如剩 1 列遇双宽字早折）→ 整字落下一物理行
          rows++;
          if (w >= limit) {
            col = limit - 1;
            pendingWrap = true;
          } else {
            col = w;
            pendingWrap = false;
          }
        } else {
          // 行首单字素自身超列宽（如 1 列终端遇双宽字）→ 承载于当行并置 pending-wrap
          col = limit - 1;
          pendingWrap = true;
        }
      } else if (col + w === limit) {
        // 恰写满末列 → 光标停在末列并置 pending-wrap
        col = limit - 1;
        pendingWrap = true;
      } else {
        col += w;
      }
      // 本字素开启了新物理行 → 它即该行（含末物理行）首个可见字素
      if (rows !== rowsBefore) tailStart = graphemeAt;
    }
    i = j;
  }
  return { rows, endsAtColumnEdge: pendingWrap, tailStart };
}

/** 终端软折模拟走查结果（内部单源——两公开原语的共用产物） */
interface TerminalWrapWalk {
  /** 终端 autowrap 实际占用的物理行数（下限 1） */
  readonly rows: number;
  /** 末字素是否恰好落在最右列缘（VT100 pending-wrap 态——语义同 TerminalWrapMetrics） */
  readonly endsAtColumnEdge: boolean;
  /** 末物理行首个可见非零宽字素的 UTF-16 下标（单物理行恒 0） */
  readonly tailStart: number;
}

/**
 * 终端软折物理行模拟（2026-12-03 Wave 2 第二轮冷读 N2——主屏物理行账单源）：
 * 规则全文见 `walkTerminalWrap` 头注；本面只取物理行数与末列缘判据（量高热路径零额外分配）。
 */
export function measureTerminalWrap(line: string, cols: number): TerminalWrapMetrics {
  const { rows, endsAtColumnEdge } = walkTerminalWrap(line, cols);
  return { rows, endsAtColumnEdge };
}

/**
 * 终端软折末物理行片段（2026-12-13 冷读第 3 轮清偿——单行正文区可变尾窗行截段单源）：
 * 与 `measureTerminalWrap` 同一走查（`walkTerminalWrap`），取末物理行承载的字素段，并把折行点
 * 之前出现的零宽状态序列（SGR / OSC-8）按原序前置重放——片段起点的终端属性与超链接态和整行
 * 一致（不撕半序列、不丢配色；行尾闭合序列随片段保留）：
 * - 单物理行原引用返回（零改写）；
 * - 多物理行（如不预折的 URL-only 行）返回显示宽 ≤ cols 的末物理行片段，使单行正文区的
 *   可变尾窗行在 `row 0` 原位覆写——不越行脏固定区、不把陈尾窗重复推入 scrollback；片段与
 *   定稿形同段（定稿后末物理行驻留 `row 0`，流式期到定稿零跳变）。
 */
export function terminalWrapTailRow(line: string, cols: number): string {
  const stateEscapes: { readonly at: number; readonly seq: string }[] = [];
  const walk = walkTerminalWrap(line, cols, (at, seq) => stateEscapes.push({ at, seq }));
  if (walk.rows <= 1) return line;
  let prefix = '';
  for (const { at, seq } of stateEscapes) {
    if (at >= walk.tailStart) break; // 折行点之后的序列已在片段体内
    prefix += seq;
  }
  return prefix + line.slice(walk.tailStart);
}

/**
 * ANSI 行显示宽帽（fx2-A——补吐位宽收口原语）：对**已序列化**（可携合法
 * SGR 配色 / OSC 序列）的整行按显示宽整字截断。
 *
 * 与 capStyledLine（结构化 StyledLine 面）分立——补吐缓冲行（notify 折行
 * 产物 / 摘要行 summaryToAnsi 产物）在 TuiBackend 侧已是 ANSI 串，无 plain
 * 结构可截；盲走 sanitizeDisplayText + truncateToWidth 会把合法配色序列整段
 * 剥掉（无条件丢色——非缩窗复起也中招），故本原语 ANSI 感知：
 * - ESC 序列零宽**整段透传**（CSI/OSC/传统式镜像 engine consumeEscapeSequence
 *   语义——截断永不撕半序列）；
 * - 裸段按字素计显示宽（splitGraphemes + graphemeWidth——ESC 处切段不破
 *   图素界），超帽**整字丢弃**（宽字跨界不产半字，与 truncateToWidth 同律）；
 * - 截断时若终端处于着色态（已透传未复位的 SGR）补 SGR_RESET——行尾归零
 *   不染后续写出；
 * - 全量适装同引用返回（含 SGR 行字节零改动）。
 */
export function capAnsiLine(line: string, columns: number): string {
  if (columns <= 0) return ''; // 帽 0 防御——空串（不产半序列）
  const parts: string[] = [];
  let used = 0; // 已计显示宽（ESC 序列零宽不占）
  let styled = false; // 终端着色态跟踪（未复位的 SGR 已透传）
  let inOsc8 = false; // OSC-8 超链接开链态跟踪（须修 #8：截断退出时补 OSC8_CLOSE 闭合）
  let fit = true;
  let i = 0;
  while (i < line.length && fit) {
    if (line.charCodeAt(i) === 0x1b) {
      // ESC 序列整段透传——零宽不占帽；SGR / OSC-8 同步跟踪终端状态
      const end = consumeEscapeSequence(line, i);
      const seq = line.slice(i, end);
      if (isSgrReset(seq)) styled = false;
      else if (isSgrSequence(seq)) styled = true;
      else {
        const osc8 = parseOsc8State(seq);
        if (osc8 !== null) inOsc8 = osc8;
      }
      parts.push(seq);
      i = end;
      continue;
    }
    // 连续非 ESC 裸段：ESC 处切段（控制字节自成图素界，段内 splitGraphemes
    // 与整行切分等价），逐字素计宽——超帽整字丢弃
    let j = i;
    while (j < line.length && line.charCodeAt(j) !== 0x1b) j++;
    for (const g of splitGraphemes(line.slice(i, j))) {
      // R121：tab 行 aware 计宽（8 列停靠——放不下整素丢弃）
      const w = g === '\t' ? tabStopAdvance(used) : graphemeWidth(g);
      if (used + w > columns) {
        fit = false;
        break;
      }
      parts.push(g);
      used += w;
    }
    i = j;
  }
  if (fit) return line; // 全量适装——同引用快路
  // 闭合顺序与 styledLineToAnsi 同律：先闭 OSC-8 链再 SGR 复位（链不染后续写出）
  const suffix = (inOsc8 ? OSC8_CLOSE : '') + (styled ? SGR_RESET : '');
  return parts.join('') + suffix;
}

/**
 * OSC-8 序列态判据（\x1b]8;<params>;<uri><ST|BEL>）：
 * - URI 非空 → true（开链）
 * - URI 为空 → false（闭链）
 * - 非 OSC-8 → null（无关序列）
 */
function parseOsc8State(seq: string): boolean | null {
  if (!seq.startsWith(`${ESC}]8;`)) return null;
  let bodyEnd = seq.length;
  if (seq.endsWith(`${ESC}\\`)) bodyEnd -= 2;
  else if (seq.endsWith('\x07')) bodyEnd -= 1;
  else return null; // 截尾未终结畸形序列不置链态
  const payload = seq.slice(4, bodyEnd); // 跳过 "\x1b]8;"
  const sep = payload.indexOf(';');
  if (sep < 0) return null;
  return payload.slice(sep + 1).length > 0;
}

/** SGR 形判据（CSI + 参数串 + 'm' final——仅着色序列参与状态跟踪） */
function isSgrSequence(seq: string): boolean {
  return /^\x1b\[[0-9;]*m$/.test(seq);
}

/** SGR 全复位判据（显式 0 / 空参数缺省 0——归零即离开色态） */
function isSgrReset(seq: string): boolean {
  return seq === SGR_RESET || seq === '\x1b[m';
}

/** SGR 解析产物行（挖掘 49 轮件 B——工具输出色彩保真，铸卡位一次解析） */
export interface ParsedAnsiLine {
  /** 剥后纯文本（SGR 与非 SGR 序列均除；tab 缺省保留〔R121〕、C0 消毒与 sanitizeDisplayText 同语义） */
  readonly plain: string;
  /** SGR 解析游程（UTF-16 锚 plain——升序不交叠同式相邻已并段） */
  readonly runs: readonly StyleRun[];
}

/** 键剔除（CellStyle 归位族小工具——纯函数重建，不改入参） */
function omitStyleKeys<T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Omit<T, K> {
  const out = { ...obj };
  for (const key of keys) delete out[key];
  return out;
}

/**
 * 单行 ANSI SGR → 带样式游程解析（挖掘 49 轮件 B——codex ansi_escape_line
 * 同义）：CSI SGR 参数族映射 CellStyle（30-37/90-97 前景 16 色〔码位换算
 * 30+n/82+n 逆映 ansiColor——与 colorSgrFg 序列化互逆〕、38;5;n 256 色、
 * 38;2;r;g;b truecolor→colorRgbOf hex 串、39/49 归位、40-47/100-107 背景、
 * 1 bold/2 dim/3 italic/4 underline/7 inverse/9 strikethrough 与 22/23/24/27/29
 * 分位归位、0 全复位）；非 SGR 序列（光标定位/OSC/传统式）与其余 C0/DEL
 * 剥除（consumeEscapeSequence 单源 + sanitizeDisplayText 同律消毒——tab 缺省
 * 保留〔R121 行 aware 停靠〕、CR 归一），plain 与 sanitizeDisplayText 产物**逐字节一致**
 * （游程锚与渲染位消毒后 plain 恒对齐——锚漂移源根除）。无 SGR 行 runs 恒
 * 空速径。截尾 malformed 序列吞到串尾（消费函数既有语义）。
 */
export function parseAnsiRuns(line: string): ParsedAnsiLine {
  if (!line.includes(ESC)) return { plain: sanitizeDisplayText(line), runs: [] }; // 速径：零 ESC 零 SGR
  let plain = '';
  const runs: StyleRun[] = [];
  let style: CellStyle = {}; // 当前累计样式（SGR 状态机——跨序列累积）
  let runStart: number | null = null; // 当前着色段起点（null = 裸段——缺省样式不产游程）
  const flush = (end: number): void => {
    if (runStart !== null && runStart < end) runs.push({ start: runStart, end, style });
    runStart = null;
  };
  let i = 0;
  while (i < line.length) {
    const code = line.charCodeAt(i);
    if (code === 0x1b) {
      const end = consumeEscapeSequence(line, i);
      const seq = line.slice(i, end);
      if (isSgrSequence(seq)) {
        flush(plain.length); // 前段收口（含空段——连续 SGR 零宽不产游程）
        style = applySgrParameters(seq, style);
        runStart = isDefaultStyle(style) ? null : plain.length; // 复位到裸 = 回裸段
      }
      i = end; // SGR 与非 SGR 序列一律不入 plain（剥除）
      continue;
    }
    // 裸字节消毒与 sanitizeDisplayText 同律（tab 缺省保留〔R121〕/ C0/DEL 剥/LF 保）
    if (code === 0x09) plain += '\t';
    else if (code === 0x0a) plain += '\n';
    else if (code >= 0x20 && code !== 0x7f) plain += line[i]!;
    i++;
  }
  flush(plain.length);
  // 同式相邻并段（styleEquals && 端点连续——gridRowToStyled 同律）
  const merged: StyleRun[] = [];
  for (const run of runs) {
    const last = merged[merged.length - 1];
    if (last !== undefined && last.end === run.start && styleEquals(last.style, run.style)) {
      merged[merged.length - 1] = { ...last, end: run.end };
    } else {
      merged.push(run);
    }
  }
  return { plain, runs: merged };
}

/**
 * SGR 参数族 → CellStyle 增量并入（挖掘 49 轮件 B 纯函数）：分号参数流逐位
 * 并入（扩展色族 38/48 多参数一次消费）；CellStyle 无位的 SGR 码（闪烁等）
 * 诚实跳过不映。码位换算与 colorSgrFg/colorSgrBg 序列化互逆（30+n ↔ n<8、
 * 82+n ↔ 8-15——16 色环回）。
 */
function applySgrParameters(seq: string, base: CellStyle): CellStyle {
  const params = seq
    .slice(2, -1)
    .split(';')
    .map((p) => (p === '' ? 0 : Number(p))); // 空参数缺省 0（SGR 语义）
  let style: CellStyle = base;
  let k = 0;
  while (k < params.length) {
    const p = params[k]!;
    if (p === 0)
      style = {}; // 全复位
    else if (p === 1) style = { ...style, bold: true };
    else if (p === 2) style = { ...style, dim: true };
    else if (p === 3) style = { ...style, italic: true };
    else if (p === 4) style = { ...style, underline: true };
    else if (p === 7) style = { ...style, inverse: true };
    else if (p === 9) style = { ...style, strikethrough: true };
    else if (p === 22)
      style = omitStyleKeys(style, ['bold', 'dim']); // bold+dim 双归位（SGR 22 语义）
    else if (p === 23) style = omitStyleKeys(style, ['italic']);
    else if (p === 24) style = omitStyleKeys(style, ['underline']);
    else if (p === 27) style = omitStyleKeys(style, ['inverse']);
    else if (p === 29) style = omitStyleKeys(style, ['strikethrough']);
    else if (p === 39)
      style = omitStyleKeys(style, ['fg']); // 前景归缺省
    else if (p === 49)
      style = omitStyleKeys(style, ['bg']); // 背景归缺省
    else if (p >= 30 && p <= 37) style = { ...style, fg: ansiColor(p - 30) };
    else if (p >= 90 && p <= 97) style = { ...style, fg: ansiColor(p - 82) };
    else if (p >= 40 && p <= 47) style = { ...style, bg: ansiColor(p - 40) };
    else if (p >= 100 && p <= 107) style = { ...style, bg: ansiColor(p - 92) };
    else if (p === 38 || p === 48) {
      // 扩展色族：38;5;n / 38;2;r;g;b（48 同构背景位）——参数不足/超域
      //（NaN/负/256 域外）malformed 跳 1 位（fail-loud 构造前置域判不炸）
      const mode = params[k + 1];
      const c256 = params[k + 2];
      if (mode === 5 && c256 !== undefined && Number.isInteger(c256) && c256 >= 0 && c256 <= 255) {
        const c = color256(c256);
        style = p === 38 ? { ...style, fg: c } : { ...style, bg: c };
        k += 3;
        continue;
      }
      const r = params[k + 2];
      const g = params[k + 3];
      const b = params[k + 4];
      const channelOk = (v: number | undefined): v is number =>
        v !== undefined && Number.isInteger(v) && v >= 0 && v <= 255;
      if (mode === 2 && channelOk(r) && channelOk(g) && channelOk(b)) {
        const c = colorRgbOf(r, g, b);
        style = p === 38 ? { ...style, fg: c } : { ...style, bg: c };
        k += 5;
        continue;
      }
    }
    k++;
  }
  return style;
}

/**
 * 固定区行级差分（行粒度——变行整行重写、未变行零写出）。
 * 返回 ANSI 串（含定位与行尾 EL——擦除只走 EL 禁空格填充；满宽行豁免尾随 EL 防
 * VT100 pending-wrap 擦除末列，对齐 writeLine 与 diff.ts）；行位以 baseRow 屏偏移
 * 绝对定位（固定区钉屏底、区外位可知）。
 */
export function renderFixedRegionDiff(from: CellGrid | null, to: CellGrid, baseRow: number): string {
  let out = '';
  for (let row = 0; row < to.rows; row++) {
    if (from !== null && row < from.rows && gridRowEquals(from, to, row)) continue; // 未变行零写出
    const { text, fullWidth } = gridRowToAnsiWithEdge(to, row);
    // 定位行首 → 复位 →（有内容写内容）→ 非满宽行补 EL 擦行尾残留（满宽行光标在末列 pending-wrap，禁发 EL）
    out += cup(baseRow + row, 0) + SGR_RESET + (text !== '' ? text + SGR_RESET : '') + (fullWidth ? '' : EL_TO_EOL);
  }
  return out;
}

/** 行相等判定（逐格 cellEquals 直比） */
function gridRowEquals(a: CellGrid, b: CellGrid, row: number): boolean {
  for (let col = 0; col < b.columns; col++) {
    if (!cellEquals(a.getCell(row, col), b.getCell(row, col))) return false;
  }
  return true;
}
