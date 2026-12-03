/**
 * Markdown 件单测：行内解析四标记 + 块解析七形 + MarkdownDoc 渲染落位
 * （中性配色样式位断言 / 折行算术 / 块间空行 / blockCount 帽单位）。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ansiColor, CellGrid, colorRgb } from '../../engine/index.js';
import { DARK_PALETTE, DEFAULT_THEME, resolveTheme } from '../theme/index.js';
import {
  blockEquals,
  parseMarkdown,
  parseMarkdownWithReport,
  scanLinkDefinitions,
  type MarkdownBlock,
} from './blocks.js';
import { highlight } from './highlight/index.js';
import { normalizeLinkLabel, parseInline } from './inline.js';
import { MarkdownDoc } from './markdown.js';
import { StreamingMarkdown } from './streaming.js';
import { shouldSuppressPendingPreview } from './holdback.js';
import { docRowToStyledLine, styledLineToAnsi } from '../backend/ansi-rows.js';

/* ---------------- 助手 ---------------- */

/** 读回一行（未写格按空格、trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) {
    const cell = grid.getCell(row, col);
    out += cell ? cell.grapheme : ' ';
  }
  return out.trimEnd();
}

/** 渲染到新网格（量高协商简化形——region 高给足） */
function renderDoc(doc: MarkdownDoc, width: number): CellGrid {
  const grid = new CellGrid(width, Math.max(1, doc.measure(width)));
  doc.render(grid, { row: 0, col: 0, width, height: grid.rows });
  return grid;
}

/* ---------------- parseInline ---------------- */

describe('parseInline 行内解析', () => {
  it('普通文本单段无样式', () => {
    expect(parseInline('hello world')).toEqual([{ text: 'hello world' }]);
  });

  it('四标记各解析（bold/italic/code/link）', () => {
    expect(parseInline('**重要**')).toEqual([{ text: '重要', bold: true }]);
    expect(parseInline('*斜体*')).toEqual([{ text: '斜体', italic: true }]);
    expect(parseInline('`code`')).toEqual([{ text: 'code', code: true }]);
    expect(parseInline('[文档](https://example.com)')).toEqual([
      { text: '文档', underline: true, href: 'https://example.com' }, // 挖掘 36 轮〔5〕OSC-8：链接保 href 元数据
    ]);
  });

  it('** 优先于 *（前缀撞车 bold 赢）', () => {
    expect(parseInline('**b**')).toEqual([{ text: 'b', bold: true }]);
  });

  it('未闭合标记回退普通文本（坏输入不丢字）', () => {
    expect(parseInline('*abc')).toEqual([{ text: '*abc' }]);
    expect(parseInline('`unclosed')).toEqual([{ text: '`unclosed' }]);
    expect(parseInline('[label no url')).toEqual([{ text: '[label no url' }]);
  });

  it('混合序列保序分段', () => {
    expect(parseInline('a *b* `c` **d**')).toEqual([
      { text: 'a ' },
      { text: 'b', italic: true },
      { text: ' ' },
      { text: 'c', code: true },
      { text: ' ' },
      { text: 'd', bold: true },
    ]);
  });

  /* -------- 翼判据回归锁（坏配对不吞标记——坏输入不丢字契约） -------- */

  it('翼判据：开标记后空白不吞（a * b * c 无 italic、星号全保留拼接还原）', () => {
    const spans = parseInline('a * b * c');
    // 修前：纯 indexOf 配对命中 → ' b ' 成 italic 段、两个 '*' 被吞（丢字）
    expect(spans.some((s) => s.italic === true)).toBe(false);
    expect(spans.map((s) => s.text).join('')).toBe('a * b * c');
  });

  it('翼判据：闭标记前空白同不吞（a *b * c 全文还原）', () => {
    const spans = parseInline('a *b * c');
    expect(spans.some((s) => s.italic === true)).toBe(false);
    expect(spans.map((s) => s.text).join('')).toBe('a *b * c');
  });

  it('翼判据：bold 两侧空白同不吞（a ** b ** c 全文还原）', () => {
    const spans = parseInline('a ** b ** c');
    expect(spans.some((s) => s.bold === true)).toBe(false);
    expect(spans.map((s) => s.text).join('')).toBe('a ** b ** c');
  });

  it('翼判据：散文乘号形零丢字（总价 = 单价 * 3 * 数量）', () => {
    const spans = parseInline('总价 = 单价 * 3 * 数量');
    expect(spans.some((s) => s.italic === true)).toBe(false);
    expect(spans.map((s) => s.text).join('')).toBe('总价 = 单价 * 3 * 数量');
  });

  it('翼判据：好形零扰动（**bold** / *em* 贴邻非空白仍成 span）', () => {
    expect(parseInline('**b**')).toEqual([{ text: 'b', bold: true }]);
    expect(parseInline('*e*')).toEqual([{ text: 'e', italic: true }]);
  });
});

/* ---------------- 链接 href 与裸 URL 标注（挖掘 36 轮〔5〕OSC-8） ---------------- */

describe('parseInline 链接 href + 裸 URL 标注（OSC-8 元数据——呈现零变）', () => {
  it('非 web scheme 不链但显目标（2026-12-03 R105 ② 翻档——07 篇 L274「mailto 等非 web scheme label 不 underline + 后缀 ` (dest)`」）：href 缺席、目标 link 样式', () => {
    expect(parseInline('[邮件](mailto:a@b.c)')).toEqual([
      { text: '邮件 (' },
      { text: 'mailto:a@b.c', underline: true },
      { text: ')' },
    ]);
    // file:// 属本地路径族：label 无样式无 href + ` (` + 目标 code 样式 + `)`（无 cwd 不相对化）
    expect(parseInline('[本机](file:///tmp/x)')).toEqual([
      { text: '本机 (' },
      { text: '/tmp/x', code: true },
      { text: ')' },
    ]);
  });

  it('链接 URL 控制字节消毒（\\x07/\\x1b 剥除——OSC 载荷注入防御）', () => {
    expect(parseInline('[标](https://a.com/\x07x)')).toEqual([
      { text: '标', underline: true, href: 'https://a.com/x' },
    ]);
    expect(parseInline('[标](https://a.com/\x1bx)')).toEqual([
      { text: '标', underline: true, href: 'https://a.com/x' },
    ]);
  });

  it('裸 URL 后注：非链文本段内 https?:// 游程切出（尾随 ASCII 标点留 plain；R105 ② 子段 underline 位真）', () => {
    expect(parseInline('见 https://example.com/a. 后续')).toEqual([
      { text: '见 ' },
      { text: 'https://example.com/a', href: 'https://example.com/a', underline: true },
      { text: '. 后续' },
    ]);
  });

  it('尾随闭合界符平衡判据：URL 体内未配对 opener 使外层 closer 落 plain', () => {
    // 'F_(x)' 的 '(' 在 URL 体内有配对 ')'——内层 ')' 属 URL；最外层 ')' 无配对 '(' → 落 plain
    expect(parseInline('(https://a.com/wiki/F_(x))')).toEqual([
      { text: '(' },
      { text: 'https://a.com/wiki/F_(x)', href: 'https://a.com/wiki/F_(x)', underline: true },
      { text: ')' },
    ]);
  });

  it('中文尾随标点剥离（，。等 CJK 尾随集）', () => {
    expect(parseInline('https://a.com，')).toEqual([
      { text: 'https://a.com', href: 'https://a.com', underline: true },
      { text: '，' },
    ]);
    expect(parseInline('查 https://a.com/b。')).toEqual([
      { text: '查 ' },
      { text: 'https://a.com/b', href: 'https://a.com/b', underline: true },
      { text: '。' },
    ]);
  });

  it('已链 span 不复注（label 文本即裸 URL 形——href 保链接语义目标不覆写）', () => {
    expect(parseInline('[https://a.com/x](https://a.com/y)')).toEqual([
      { text: 'https://a.com/x', underline: true, href: 'https://a.com/y' },
    ]);
  });

  it('code 段裸 URL 不注（2026-12-03 R105 ② 翻档——07 篇 L274「裸 URL 子段 underline（code 段内不加，翻上句『行内 code 段照注』）」）', () => {
    expect(parseInline('`https://a.com`')).toEqual([{ text: 'https://a.com', code: true }]);
  });

  it('一段多裸 URL：逐个切出保序（游程扫描不重不漏）', () => {
    expect(parseInline('a https://x.com/1 b https://y.com/2 c')).toEqual([
      { text: 'a ' },
      { text: 'https://x.com/1', href: 'https://x.com/1', underline: true },
      { text: ' b ' },
      { text: 'https://y.com/2', href: 'https://y.com/2', underline: true },
      { text: ' c' },
    ]);
  });
});

/* ---------------- parseMarkdown ---------------- */

describe('parseMarkdown 块解析', () => {
  it('标题 level 识别（# 数）', () => {
    const blocks = parseMarkdown('## 标题二\n### 标题三');
    expect(blocks).toEqual([
      { type: 'heading', level: 2, spans: [{ text: '标题二' }] },
      { type: 'heading', level: 3, spans: [{ text: '标题三' }] },
    ]);
  });

  it('段落逐源行结构（R32——软换行即源行界，不 join 重折；空行断段）', () => {
    // 修前 { spans: [{ text: '第一行 第二行' }] }——软换行折叠为空格后整体重折
    const blocks = parseMarkdown('第一行\n第二行\n\n第二段');
    expect(blocks).toEqual([
      { type: 'paragraph', lines: [[{ text: '第一行' }], [{ text: '第二行' }]] },
      { type: 'paragraph', lines: [[{ text: '第二段' }]] },
    ]);
  });

  it('无序列表（R31 容器化——嵌套子项归父项 children；indent 绝对层级）', () => {
    // 修前三项同级压平（indent 0/1/0——4 空格子项靠 /4 算式；2 空格子项被压平）
    const blocks = parseMarkdown('- 甲\n    - 乙（嵌套）\n- 丙');
    expect(blocks).toEqual([
      {
        type: 'list-item',
        ordered: false,
        marker: '•',
        indent: 0,
        loose: true,
        children: [
          { type: 'paragraph', lines: [[{ text: '甲' }]] },
          {
            type: 'list-item',
            ordered: false,
            marker: '•',
            indent: 1,
            loose: true,
            children: [{ type: 'paragraph', lines: [[{ text: '乙（嵌套）' }]] }],
          },
        ],
      },
      {
        type: 'list-item',
        ordered: false,
        marker: '•',
        indent: 0,
        children: [{ type: 'paragraph', lines: [[{ text: '丙' }]] }],
      },
    ]);
  });

  it('紧凑/松散判据（CommonMark tight/loose 逐邻近似）：源文相邻项紧凑、空行隔项松散', () => {
    // 首项恒松散（无前邻——空距位不被消费）；空行隔开的项松散（渲染维持空行）
    const blocks = parseMarkdown('- 甲\n\n- 乙\n- 丙');
    expect(blocks.map((b) => (b as { loose?: true }).loose)).toEqual([true, true, undefined]);
  });

  it('有序列表 marker 原样', () => {
    const blocks = parseMarkdown('1. 甲\n2. 乙');
    expect(blocks[0]).toEqual({
      type: 'list-item',
      ordered: true,
      marker: '1.',
      indent: 0,
      loose: true,
      children: [{ type: 'paragraph', lines: [[{ text: '甲' }]] }],
    });
    expect(blocks[1]).toEqual({
      type: 'list-item',
      ordered: true,
      marker: '2.',
      indent: 0,
      children: [{ type: 'paragraph', lines: [[{ text: '乙' }]] }],
    });
  });

  it('围栏代码块（language 记名 + 多行体 + 行内标记不解析）', () => {
    const blocks = parseMarkdown('```ts\nconst a = 1;\nnot **bold**\n```');
    expect(blocks).toEqual([{ type: 'code', lines: ['const a = 1;', 'not **bold**'], language: 'ts' }]);
  });

  it('多词 info 围栏：首词记语言、行尾剩余忽略（修前整块退化段落 + 尾闭栏成空 open 块）', () => {
    // '```python title=x' 旧 FENCE_RE 单词 + $ 行尾锚定不匹配 → 整代码块按段落
    // 解析（软换行折叠 + 反引号裸露）；尾部真闭栏行反被解析成 lines=[] 的空
    // open code 块。CommonMark 语义：info 串取首词为语言、其余忽略。
    const blocks = parseMarkdown('```python title=x\nprint(1)\n```');
    expect(blocks).toEqual([{ type: 'code', lines: ['print(1)'], language: 'python' }]);
  });

  it('多词 info 波浪围栏同律（~~~js foo=bar）', () => {
    const blocks = parseMarkdown('~~~js foo=bar\nlet x;\n~~~');
    expect(blocks).toEqual([{ type: 'code', lines: ['let x;'], language: 'js' }]);
  });

  it('未闭围栏收至文末（防御——open 标记位在场，高亮冻结判据消费）', () => {
    const blocks = parseMarkdown('```\nabc');
    expect(blocks).toEqual([{ type: 'code', lines: ['abc'], language: undefined, open: true }]);
  });

  it('围栏内反引号起首行不闭栏（B-render 批——修前只查首字符与总长，`bold` 行误闭栏、后续行外泄成块）', () => {
    // CommonMark 闭栏形：trim 后整行全为围栏字符——'`bold` means emphasis'
    // 首字符同、总长 ≥3 但非全反引号，不得闭栏（markdown-about-markdown /
    // 围栏内模板串场景高频）
    const blocks = parseMarkdown('```markdown\n`bold` means emphasis\n| a | b |\n```');
    expect(blocks).toEqual([{ type: 'code', lines: ['`bold` means emphasis', '| a | b |'], language: 'markdown' }]);
  });

  it('闭栏混合形不闭（``x 非全同字符）；更长同字符闭栏仍闭（````` ≥ ```)', () => {
    // '``x'：首字符同、总长 3——修前误闭栏（块被截断丢 open 位）
    expect(parseMarkdown('```\nabc\n``x')).toEqual([
      { type: 'code', lines: ['abc', '``x'], language: undefined, open: true },
    ]);
    // 等长以上：5 个反引号闭 3 个反引号开栏
    expect(parseMarkdown('```\nabc\n`````')).toEqual([{ type: 'code', lines: ['abc'], language: undefined }]);
  });

  it('异字符围栏不互闭（``` 体内 ~~~ 行不闭反栏——marker 首字符单源）', () => {
    expect(parseMarkdown('```\n~~~\n```')).toEqual([{ type: 'code', lines: ['~~~'], language: undefined }]);
  });
  it('引用子块化：连续行剥前缀递归解析（子段落逐源行结构——42 轮件 C + R32）', () => {
    const blocks = parseMarkdown('> 引用一\n> 引用 *二*\n\n正文');
    expect(blocks[0]).toEqual({
      type: 'quote',
      children: [
        { type: 'paragraph', lines: [[{ text: '引用一' }], [{ text: '引用 ' }, { text: '二', italic: true }]] },
      ],
    });
    expect(blocks[1]).toEqual({ type: 'paragraph', lines: [[{ text: '正文' }]] });
  });

  it('水平线三形', () => {
    expect(parseMarkdown('---')[0]).toEqual({ type: 'hr' });
    expect(parseMarkdown('***')[0]).toEqual({ type: 'hr' });
    expect(parseMarkdown('___')[0]).toEqual({ type: 'hr' });
  });

  // —— setext 标题（挖掘 51 轮件 B——段落下划线行铸 heading；修前红锚族：下划
  // 线行按段落文本呈现、标题层级语义丢失）——
  it('setext 两形：段落 + = 行翻 H1 / - 行翻 H2（修前红：现产出 paragraph 字面「标题 ====」）', () => {
    expect(parseMarkdown('标题\n====')).toEqual([{ type: 'heading', level: 1, spans: [{ text: '标题' }] }]);
    expect(parseMarkdown('标题\n----')).toEqual([{ type: 'heading', level: 2, spans: [{ text: '标题' }] }]);
  });

  it('setext 多内容行标题：源行界以硬换行承载、不再 join 空格（2026-12-03 R100 ① 翻档——07 篇 L211 3c 规范先行「解析层段落块携源行数组不再 join」）', () => {
    // 修前 { spans: [{ text: '首行 次行' }] }（软换行 join 空格）；现 `\n` 承载源行界、layoutParts 遇 LF 开新视觉行
    expect(parseMarkdown('首行\n次行\n---')).toEqual([{ type: 'heading', level: 2, spans: [{ text: '首行\n次行' }] }]);
  });

  it('setext 下划线守卫（2026-12-03 R102 ④ 翻档——07 篇 L196 ⑨ 3c 规范先行「下划线行若为合法空列表标记不翻标题」）：单横线 `-` 是空列表项；`--` 仍翻 H2', () => {
    // 修前：两形皆 heading level 2（setext 下划线无最短长语义钉）
    expect(parseMarkdown('段落\n-')).toEqual([
      { type: 'paragraph', lines: [[{ text: '段落' }]] },
      { type: 'list-item', ordered: false, marker: '•', indent: 0, loose: true, children: [] },
    ]);
    expect(parseMarkdown('段落\n--')).toEqual([{ type: 'heading', level: 2, spans: [{ text: '段落' }] }]);
  });

  it('段落缺席边界：独立 --- 仍 hr（现状行为锁——位次分界：段落在场优先 setext）；==== 缺席按字面段落呈现', () => {
    expect(parseMarkdown('---')[0]).toEqual({ type: 'hr' });
    expect(parseMarkdown('====')).toEqual([{ type: 'paragraph', lines: [[{ text: '====' }]] }]);
  });

  it('空行隔断：下划线行与段落间空行 = 段落已 flush、setext 不成立（下划线入新段字面呈现）', () => {
    expect(parseMarkdown('段落\n\n====')).toEqual([
      { type: 'paragraph', lines: [[{ text: '段落' }]] },
      { type: 'paragraph', lines: [[{ text: '====' }]] },
    ]);
  });

  it('ATX 与 setext 混合文前后序', () => {
    const blocks = parseMarkdown('# ATX\n\nsetext 题\n===\n\n尾段');
    expect(blocks).toEqual([
      { type: 'heading', level: 1, spans: [{ text: 'ATX' }] },
      { type: 'heading', level: 1, spans: [{ text: 'setext 题' }] },
      { type: 'paragraph', lines: [[{ text: '尾段' }]] },
    ]);
  });

  it('管道表邻接形翻变：| a | + --- + | b | → heading L2 + 段落（位次前移必然后果——防未来表格修复误回退）；真表格形不受扰', () => {
    // 邻接形：| a | 含竖线但次行 --- 无竖线非定界 → 表格不成立入段缓冲 → setext 接管
    expect(parseMarkdown('| a |\n---\n| b |')).toEqual([
      { type: 'heading', level: 2, spans: [{ text: '| a |' }] },
      { type: 'paragraph', lines: [[{ text: '| b |' }]] },
    ]);
    // 真表格：表头行在表格分支整对消费（当前行先过 setext 判非下划线不中）
    const table = parseMarkdown('a | b\n--- | ---\n1 | 2');
    expect(table).toHaveLength(1);
    expect(table[0]).toMatchObject({ type: 'table' });
  });

  it('setext 流式分帧对拍：段落帧产 paragraph 块、追加 = 行帧翻 heading（增量路块型翻变自然承接）', () => {
    expect(parseMarkdown('段落')).toEqual([{ type: 'paragraph', lines: [[{ text: '段落' }]] }]);
    expect(parseMarkdown('段落\n====')).toEqual([{ type: 'heading', level: 1, spans: [{ text: '段落' }] }]);
  });

  it('引用内 setext 同生效（42 轮件 C 子块化红利——递归重入天然同律）', () => {
    expect(parseMarkdown('> 引用题\n> ====')).toEqual([
      { type: 'quote', children: [{ type: 'heading', level: 1, spans: [{ text: '引用题' }] }] },
    ]);
  });

  it('CRLF / CR 统一 LF', () => {
    expect(parseMarkdown('a\r\nb\rc')).toEqual([
      { type: 'paragraph', lines: [[{ text: 'a' }], [{ text: 'b' }], [{ text: 'c' }]] },
    ]);
  });

  it('空文本零块', () => {
    expect(parseMarkdown('')).toEqual([]);
    expect(parseMarkdown('\n\n')).toEqual([]);
  });

  it('GFM 表格：表头 + 定界 + 数据行（单元格行内解析、剥外缘竖线）', () => {
    const blocks = parseMarkdown('| 名 | 值 |\n| --- | --- |\n| 甲 | `code` |\n| 乙 | 2 |');
    expect(blocks).toEqual([
      {
        type: 'table',
        header: [[{ text: '名' }], [{ text: '值' }]],
        rows: [
          [[{ text: '甲' }], [{ text: 'code', code: true }]],
          [[{ text: '乙' }], [{ text: '2' }]],
        ],
        align: [null, null],
      },
    ]);
  });

  it('GFM 表格对齐位三形（:--- 左 / :---: 中 / ---: 右）', () => {
    const blocks = parseMarkdown('| a | b | c |\n|:-|:-:|-:|');
    expect((blocks[0] as { align: unknown }).align).toEqual(['left', 'center', 'right']);
  });

  it('非定界次行不判表（含竖线段落回退——坏输入不丢字）', () => {
    const blocks = parseMarkdown('a | b\nc | d');
    expect(blocks[0]).toEqual({ type: 'paragraph', lines: [[{ text: 'a | b' }], [{ text: 'c | d' }]] });
  });

  it('表格数据行止于空行/无竖线行（GFM 行连续律）', () => {
    const blocks = parseMarkdown('| a |\n| --- |\n| 1 |\n\n正文');
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({ type: 'table' });
    expect(blocks[1]).toEqual({ type: 'paragraph', lines: [[{ text: '正文' }]] });
  });
});

describe('md 围栏表格解包（挖掘 40 轮件 C——四条件判据，07 §4.1 引擎节件 6 Markdown 件）', () => {
  it('主红·四条件齐（md 键 + 闭栏在文内 + 体内表格对 + 闭栏有尾随）→ 删栏解包成 table', () => {
    // 修前红锚：围栏语言零分支——整块走 code（block-rows MARKDOWN_SPEC 单色管道文本）
    expect(parseMarkdown('```md\n| a | b |\n| --- | --- |\n| 1 | 2 |\n```\n')).toEqual([
      {
        type: 'table',
        header: [[{ text: 'a' }], [{ text: 'b' }]],
        rows: [[[{ text: '1' }], [{ text: '2' }]]], // 一行两 cell（GFM 行×列形）
        align: [null, null],
      },
    ]);
  });

  it('条件②回退：md 围栏无相邻定界对 → 照旧 code（竖线行与非定界行交错不解包）', () => {
    expect(parseMarkdown('```md\n| a |\njust prose\n| b |\n```\n')).toEqual([
      { type: 'code', lines: ['| a |', 'just prose', '| b |'], language: 'md' },
    ]);
  });

  it('条件②回退：非 md 围栏含表格照旧 code（```rust + 定界对——高亮域归高亮）', () => {
    expect(parseMarkdown('```rust\n| a | b |\n| --- | --- |\n```\n')).toEqual([
      { type: 'code', lines: ['| a | b |', '| --- | --- |'], language: 'rust' },
    ]);
  });

  it('条件②大小写不敏感：```Markdown 解包同律（info 首词 toLowerCase）', () => {
    expect(parseMarkdown('```Markdown\n| a |\n| --- |\n```\n')[0]).toMatchObject({ type: 'table' });
  });

  it('条件①回退：未闭栏开栏期照旧 open code（流式半截形——闭栏缺席不解包）', () => {
    expect(parseMarkdown('```md\n| a | b |\n| --- | --- |\n')).toEqual([
      // 尾换 split 出的末空串行同入体（未闭围栏收至文末防御——既有语义）
      { type: 'code', lines: ['| a | b |', '| --- | --- |', ''], language: 'md', open: true },
    ]);
  });

  it('条件④保守漏解：闭栏即文末无尾随换行 → 照旧 code（瞬态帧防粘字翻开栏致冻结面回缩）', () => {
    // 冷读闸 major 修法：闭栏行须后随换行或另有内容——末元素空串（有尾换）对照解包
    expect(parseMarkdown('```md\n| a |\n| --- |\n```')).toEqual([
      { type: 'code', lines: ['| a |', '| --- |'], language: 'md' },
    ]);
    // 同文闭栏后另有内容（哪怕空行）→ 条件④过、解包成立
    expect(parseMarkdown('```md\n| a |\n| --- |\n```\ntail')[0]).toMatchObject({ type: 'table' });
  });

  it('混合体解包：md 围栏内标题 + 段落 + 表格 → 体行裸入多块序', () => {
    const blocks = parseMarkdown('```md\n# 标题\n\n散文段\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n```\n');
    expect(blocks.map((b) => b.type)).toEqual(['heading', 'paragraph', 'table']);
  });

  it('删行邻接合并三形照 GFM 常规律锁现状（冷读闸 minor 3——删行后邻接行即原文相邻语义）', () => {
    // 形②开栏侧：前文管道行 + 体内首行恰为定界行（体内另持完整对使解包成立）→ 前文行吸成表头
    const headAbsorb = parseMarkdown('| x |\n```md\n| --- |\n| a |\n| --- |\n```\n');
    expect(headAbsorb[0]).toMatchObject({ type: 'table', header: [[{ text: 'x' }]] });
    // 形①闭栏侧：闭栏后紧邻管道行吸成表格数据行（解包删闭栏后紧邻）
    const tailAbsorb = parseMarkdown('```md\n| a |\n| --- |\n```\n| b |');
    expect(tailAbsorb[0]).toMatchObject({ type: 'table' });
    expect((tailAbsorb[0] as { rows: unknown[][] }).rows).toHaveLength(1); // | b | 吸入
    // 形③段落侧：前文散文行与体内首散文行并段（软换行折叠）
    const paraMerge = parseMarkdown('前文散文\n```md\n体内散文\n| a |\n| --- |\n```\n');
    expect(paraMerge[0]).toMatchObject({ type: 'paragraph', lines: [[{ text: '前文散文' }], [{ text: '体内散文' }]] });
  });
});

/* ---------------- MarkdownDoc 渲染 ---------------- */

describe('MarkdownDoc 渲染', () => {
  it('blockCount = 块数（滚动帽额度单位）', () => {
    const doc = MarkdownDoc.of('段落一\n\n## 标题\n\n- 列表');
    expect(doc.blockCount).toBe(3);
  });

  // 标题/引用/hr 旧形锁（下划线行/▍ 缩梯/┆/╌ 全宽）随 R-3 观感翻档退役——
  // 新形由「R-3 标题」「R-3 引用块」「R-3 hr」锚承载（# 前缀 + 六级属性/
  // > + quoteText/固定三 em-dash）。

  it('代码块原样呈现：**bold** 不解析（裸文本形——R-3 无沟线无收尾行）', () => {
    const doc = MarkdownDoc.of('```\n**raw**\n```');
    const grid = renderDoc(doc, 20);
    expect(readRow(grid, 0, 20)).toBe('**raw**'); // col 0 即代码（│ 退役）
    expect(grid.getCell(0, 2)?.style.bold).toBeUndefined(); // ** 不作强调解析
    expect(grid.rows).toBe(1); // 无收尾行（└─ 语言标签位退役）
  });

  it('R08 行内代码去反引号定界（对标来源 codex code() 裸文本同构）+ codeInline 键色维持', () => {
    const doc = MarkdownDoc.of('看 `npm test` 命令');
    const grid = renderDoc(doc, 40);
    // 修前形：'看 `npm test` 命令'——code 段前后并 dim 反引号定界两列
    expect(readRow(grid, 0, 40)).toBe('看 npm test 命令');
    expect(grid.getCell(0, 3)?.grapheme).toBe('n'); // code 首字紧随空格（col 3——定界列退役）
    expect(grid.getCell(0, 3)?.style.fg).toBe(ansiColor(14)); // 覆写位 14 亮青（R-3 cyan 翻档维持）
    expect(grid.getCell(0, 3)?.style.dim).toBeUndefined(); // 无 dim 定界
    for (let c = 0; c < 40; c++) expect(grid.getCell(0, c)?.grapheme).not.toBe('`'); // 全行零反引号
    expect(grid.getCell(0, 0)?.style.fg).toBeUndefined(); // 普通文本不着色
  });

  it('R08 标题与列表标记语义键：标题前景 headingText（# 前缀与正文同色）、无序标记 listMarker、有序标记 listMarkerOrdered + 起始号照源', () => {
    const theme = resolveTheme(DARK_PALETTE, 'truecolor');
    // 行集：heading 行 0 → gap 行 1 → 三列表项紧凑相邻（行 2/3/4——相邻单行项零空行律）
    const grid = renderDoc(MarkdownDoc.of('# 标题\n\n- 无序\n\n3. 有序\n\n10) 括号', theme), 30);
    // 标题：# 前缀与正文同染 headingText（修前仅属性位无 fg）；六级属性梯度不动（H1 bold+underline）
    expect(grid.getCell(0, 0)?.style.fg).toBe(colorRgb('#f38ba8'));
    expect(grid.getCell(0, 2)?.style.fg).toBe(colorRgb('#f38ba8'));
    expect(grid.getCell(0, 0)?.style.bold).toBe(true);
    expect(grid.getCell(0, 0)?.style.underline).toBe(true);
    // 无序标记 `• ` 染 listMarker（R102 ① 翻档——`- ` 形退役；修前零样式）
    expect(readRow(grid, 2, 30)).toBe('• 无序');
    expect(grid.getCell(2, 0)?.style.fg).toBe(colorRgb('#94e2d5'));
    expect(grid.getCell(2, 2)?.style.fg).toBeUndefined();
    // 有序标记：起始号照源（3 非重编号 1）；R102 ② 翻档——`{:width$}. `（depth 1 单数字
    // 无前导空格；右对齐两位退役），LightBlue 色板位维持
    expect(readRow(grid, 3, 30)).toBe('3. 有序');
    expect(grid.getCell(3, 0)?.style.fg).toBe(ansiColor(12)); // 数字位 LightBlue 色板位
    expect(grid.getCell(3, 1)?.style.fg).toBe(ansiColor(12)); // 句点位同染
    expect(grid.getCell(3, 3)?.style.fg).toBeUndefined(); // 项正文不染
    // 两位数照常；原标点 ')' 归一 '. '（R102 ②）
    expect(readRow(grid, 4, 30)).toBe('10. 括号');
    expect(grid.getCell(4, 0)?.style.fg).toBe(ansiColor(12));
  });

  it('R08 围栏 info 串逗号分隔取首 token（对标来源 codex 按逗号/空白切首词同律）：```rust,no_run → language rust 可高亮', () => {
    // 修前形：FENCE_RE 只按空白切 → language 'rust,no_run' 整串当语言名 → resolveSpec null 退单色
    const [block] = parseMarkdown('```rust,no_run\nfn main() {}\n```');
    expect(block).toEqual({ type: 'code', lines: ['fn main() {}'], language: 'rust' });
    expect(highlight('fn main() {}', 'rust')).not.toBeNull();
    // 空白分隔形维持（```python title=x → python）；info 串带反引号仍归段落（CommonMark）
    expect(parseMarkdown('```python title=x\npass\n```')[0]).toMatchObject({ language: 'python' });
    // 空串首 token（```,meta 形）= 无语言
    expect(parseMarkdown('```,meta\nx\n```')[0]).toMatchObject({ language: undefined });
  });

  it('链接 underline 呈现 label（URL 不入呈现面、OSC-8 元数据保达——挖掘 36 轮〔5〕翻名）', () => {
    const doc = MarkdownDoc.of('见 [文档](https://x.dev) 说明');
    const grid = renderDoc(doc, 40);
    expect(readRow(grid, 0, 40)).toBe('见 文档 说明'); // URL 字面不入呈现面（grid 断言 = 呈现零变回归锁）
    expect(grid.getCell(0, 3)?.style.underline).toBe(true); // '见' 宽 2 + 空格 → label 首字 col 3
  });

  // 引用块旧形锁（┆ 前缀 + 整块 dim）随 R-3 退役——新形由「R-3 引用块」锚
  // 承载（> 前缀 + quoteText 行级基础色）。

  /* ---------------- R-3 观感翻档（codex markdown 同构——⑨ 全项） ---------------- */

  it('R-3 标题：字面 # 前缀保留呈现 + 六级属性梯度（H1 bold+underline / H2 bold / H3 bold+italic / H4-6 italic）', () => {
    const grid = renderDoc(MarkdownDoc.of('# 一级\n\n## 二级\n\n### 三级\n\n#### 四级'), 30);
    // H1（行 0）：# 前缀与正文同 bold+underline（属性位——─ 下划线行退役）
    expect(readRow(grid, 0, 30)).toBe('# 一级');
    expect(grid.getCell(0, 0)?.style.bold).toBe(true);
    expect(grid.getCell(0, 0)?.style.underline).toBe(true);
    expect(grid.getCell(0, 2)?.style.underline).toBe(true); // 正文同属性（base 传播）
    // H2（行 2）：纯 bold 无 underline
    expect(readRow(grid, 2, 30)).toBe('## 二级');
    expect(grid.getCell(2, 0)?.style.bold).toBe(true);
    expect(grid.getCell(2, 0)?.style.underline).toBeUndefined();
    // H3（行 4）：bold + italic、▍ 缩梯前缀退役（行首即 #）
    expect(readRow(grid, 4, 30)).toBe('### 三级');
    expect(grid.getCell(4, 0)?.style.bold).toBe(true);
    expect(grid.getCell(4, 0)?.style.italic).toBe(true);
    // H4（行 6）：italic 无 bold（H4-6 同档）
    expect(readRow(grid, 6, 30)).toBe('#### 四级');
    expect(grid.getCell(6, 0)?.style.italic).toBe(true);
    expect(grid.getCell(6, 0)?.style.bold).toBeUndefined();
  });

  it('R-3 代码块：裸文本形（│ 沟线与语言标签收尾双退役）+ 超宽行按词折不截断（R31——每源行可多视觉行、无省略号）', () => {
    const grid = renderDoc(MarkdownDoc.of('```js\nconst a = 1;\n```'), 30);
    expect(readRow(grid, 0, 30)).toBe('const a = 1;'); // 无 │ 前缀（col 0 即代码）
    expect(grid.getCell(0, 0)?.style.dim).toBeUndefined(); // 沟线 dim 退役
    expect(grid.rows).toBe(1); // 无收尾行——恰 1 行
    // 超宽按词折（修前截断加省略号 'abcdefg…' 单行——markdown-026 DRIFT）
    const narrow = renderDoc(MarkdownDoc.of('```\nabcdefghij\n```'), 8);
    expect([0, 1].map((r) => readRow(narrow, r, 8))).toEqual(['abcdefgh', 'ij']);
    expect(narrow.rows).toBe(2);
    const words = renderDoc(MarkdownDoc.of('```\nconst veryLongVariableName = computeValue(input);\n```'), 24);
    // 词优先：放得下的词整体换行、无悬挂缩进、无省略号（与 R32 同引擎）
    expect([0, 1, 2].map((r) => readRow(words, r, 24))).toEqual([
      'const',
      'veryLongVariableName =',
      'computeValue(input);',
    ]);
    expect(words.rows).toBe(3);
  });

  it('R-3 hr：固定三 em-dash（不随宽伸展——全宽虚线形退役；dim 维持）', () => {
    const grid = renderDoc(MarkdownDoc.of('---'), 30);
    expect(readRow(grid, 0, 30)).toBe('———');
    expect(grid.getCell(0, 0)?.style.dim).toBe(true);
  });

  it('R-3 引用块：> 前缀 + 整行 quoteText 行级基础色（行内样式叠加非整行覆盖）', () => {
    const grid = renderDoc(MarkdownDoc.of('> 引用 `x` 行'), 30);
    expect(readRow(grid, 0, 30)).toBe('> 引用 x 行'); // 行内 code 无定界反引号（R08）
    expect(grid.getCell(0, 0)?.style.fg).toBe(DEFAULT_THEME.quoteText); // > 前缀同染（┆ + dim 退役）
    expect(grid.getCell(0, 2)?.style.fg).toBe(DEFAULT_THEME.quoteText); // 正文行级基础色
    // 行内 code 叠加：code 段 fg 覆盖基础色为 codeInline（叠加律——'引用'
    // 双宽占 col 2-5、空格 6，'x' 在 col 7——定界列退役后紧随）
    expect(grid.getCell(0, 7)?.style.fg).toBe(DEFAULT_THEME.codeInline);
  });

  /* ---------- 引用子块化（42 轮件 C——嵌套块渲染 + 递归判稳的前提面） ---------- */

  it('引用嵌套表格：真表格双线 + 子块宽 width−2 + 逐行前缀（修前红——旧形整块单色管道行）', () => {
    const grid = renderDoc(MarkdownDoc.of('> | a | b |\n> | --- | --- |\n> | 1 | 2 |'), 20);
    // 子块在 innerWidth 18 布局（列宽与顶层 @20 同形——帽不触发）→ 逐视觉行加 '> '
    expect(readRow(grid, 0, 20)).toBe('>  a    b');
    expect(readRow(grid, 1, 20)).toBe('> ━━━━━━━━━━');
    expect(readRow(grid, 2, 20)).toBe('>  1    2');
    expect(grid.rows).toBe(3); // 无附加行（表内轻线缺席——单数据行）
  });

  it('引用嵌套代码块：体行裸文本呈现 + 前缀（围栏行不入行集）', () => {
    const grid = renderDoc(MarkdownDoc.of('> ```js\n> const x = 1;\n> ```'), 20);
    expect(readRow(grid, 0, 20)).toBe('> const x = 1;');
    expect(grid.rows).toBe(1);
  });

  it('引用多子块翻新：heading 属性梯度 + 基色贯通 + gap 行前缀 + 渲染层列表前缀重建', () => {
    const grid = renderDoc(MarkdownDoc.of('> # 引内标题\n>\n> - 项一'), 30);
    // heading 子块：'# ' 渲染层前缀 + bold 属性位 + 显式前景 headingText 优先于基色贯通
    //（R08：标题取 headingText 键——显式 fg 不被 quoteText 回填；无显式 fg 的格子才补 quoteText）
    expect(readRow(grid, 0, 30)).toBe('> # 引内标题');
    expect(grid.getCell(0, 2)?.style.bold).toBe(true);
    expect(grid.getCell(0, 4)?.style.fg).toBe(DEFAULT_THEME.headingText);
    expect(grid.getCell(0, 0)?.style.fg).toBe(DEFAULT_THEME.quoteText); // '> ' 前缀仍基色
    // 引用内空行 = 子块分隔（blockGap 空行行同 '> ' 前缀——结构分隔非空 span 行）
    expect(readRow(grid, 1, 30)).toBe('>');
    // list-item 子块：渲染层 `• ` 前缀重建（解析位剥离；R102 ① 翻档）+ 标记 listMarker 键（R08）
    expect(readRow(grid, 2, 30)).toBe('> • 项一');
    expect(grid.getCell(2, 2)?.style.fg).toBe(DEFAULT_THEME.listMarker);
    expect(grid.getCell(2, 4)?.style.fg).toBe(DEFAULT_THEME.quoteText); // 项正文基色贯通
  });

  it("引用软换行即新视觉行（R32——逐源行独立折行；修前 join 重折并入单段 '> a b'）", () => {
    const grid = renderDoc(MarkdownDoc.of('> a\n> b'), 30);
    expect(readRow(grid, 0, 30)).toBe('> a');
    expect(readRow(grid, 1, 30)).toBe('> b');
    expect(grid.rows).toBe(2);
  });

  it('多层引用：嵌套 quote 逐层剥前缀（「> > x」双层前缀直拼）', () => {
    const grid = renderDoc(MarkdownDoc.of('> > x'), 30);
    expect(readRow(grid, 0, 30)).toBe('> > x');
  });

  it('空行分隔两段 + 空 quote 占位（children 空形）', () => {
    const grid = renderDoc(MarkdownDoc.of('> a\n>\n> b'), 30);
    expect(readRow(grid, 0, 30)).toBe('> a');
    expect(readRow(grid, 1, 30)).toBe('>'); // gap 行（'>' + 行尾空格裁）
    expect(readRow(grid, 2, 30)).toBe('> b');
    const empty = renderDoc(MarkdownDoc.of('>'), 30);
    expect(readRow(empty, 0, 30)).toBe('>'); // 空 quote 单行占位
    expect(empty.rows).toBe(1);
  });

  it('引用内 ```md 围栏解包重入（子层 unwrap 条件④按体末行判）', () => {
    // 闭栏后有后文（条件④过）→ 解包：children [table, paragraph]
    const grid = renderDoc(MarkdownDoc.of('> ```md\n> | a |\n> | --- |\n> | 1 |\n> ```\n> 后文'), 20);
    const all = [0, 1, 2, 3, 4].map((r) => readRow(grid, r, 20)).join('\n');
    expect(all).not.toContain('```md'); // 栅栏行删（解包重入）
    expect(all).toContain('━'); // 真表格在场
    // 解包后的后续散文行（2026-12-03 R103 ① 翻档：GFM 表体连续律——单列表的无竖线行
    // 并入表体为数据行〔Codex 仅 column_count > 1 才剥 spillover 伪行〕；修前为段落子块 '> 后文'）
    expect(readRow(grid, 4, 20)).toBe('>  后文');
    // 定稿路径不设条件④（2026-12-03 R100 ③ 翻档——MarkdownDoc.of eofClosed=true）：
    // 闭栏即体末行（体 join 无尾随换行）的引用内围栏同解包成表格子块（修前照旧 code
    // 子块——条件④只辖流式增量帧，见 streaming.test「引用 code 尾子块恒不稳」）
    const keep = renderDoc(MarkdownDoc.of('> ```md\n> | a |\n> | --- |\n> ```'), 20);
    expect([0, 1].map((r) => readRow(keep, r, 20)).join('\n')).toContain('━');
  });

  it('R-3 列表：每层 4 列缩进 + 无序全深度统一 `• `（2026-12-03 R102 ① 翻档——`- ` 形退役；BULLET_LADDER 轮换退役）；多行项后补空行（R31 容器化后嵌套项随父项成多行项）', () => {
    const grid = renderDoc(MarkdownDoc.of('- 一层\n    - 嵌套\n- 回层'), 30);
    expect(readRow(grid, 0, 30)).toBe('• 一层');
    expect(readRow(grid, 1, 30)).toBe('    • 嵌套'); // 4 列缩进（修前 2 空格源文即一层 + ◦）
    expect(readRow(grid, 2, 30)).toBe(''); // 父项 2 视觉行 → 与下一项之间补 1 空行（紧凑列表律）
    expect(readRow(grid, 3, 30)).toBe('• 回层');
  });

  it('R-3 有序列表：marker `{:width$}. `——depth 1 单数字无前导空格（2026-12-03 R102 ② 翻档：右对齐两位退役）+ listMarkerOrdered 键色（R08——LightBlue 色板位）', () => {
    const grid = renderDoc(MarkdownDoc.of('1. 甲\n10. 丙'), 30);
    expect(readRow(grid, 0, 30)).toBe('1. 甲'); // 修前 ' 1. 甲'（单位数字 padStart 右对齐）
    expect(readRow(grid, 1, 30)).toBe('10. 丙'); // 两位数字自然形（正文列随标记宽）
    expect(grid.getCell(0, 0)?.style.fg).toBe(DEFAULT_THEME.listMarkerOrdered); // 数字位
    expect(grid.getCell(0, 1)?.style.fg).toBe(DEFAULT_THEME.listMarkerOrdered); // 句点位
    expect(DEFAULT_THEME.listMarkerOrdered).toEqual(ansiColor(12)); // 全档直通色板位（16 档缺省主题即 12）
    expect(grid.getCell(1, 1)?.style.fg).toBe(DEFAULT_THEME.listMarkerOrdered);
    expect(grid.getCell(0, 3)?.style.fg).toBeUndefined(); // 正文不着色
  });

  it('R-3 紧凑列表律收窄：多行项与下一项之间补 1 空行（源文紧凑亦补）、相邻单行项维持紧凑', () => {
    // 源文紧凑（项间无空行）但首项折成 2 视觉行 → 项间补空行（呈现层统一——与 tight/loose 无关）
    const grid = renderDoc(MarkdownDoc.of('- 首项内容很长需要\n- 次项'), 10);
    expect(readRow(grid, 0, 10)).toBe('• 首项内容'); // 前缀 2 + body 8 = 4 字
    expect(readRow(grid, 1, 10)).toBe('  很长需要'); // 续行对齐前缀宽 2
    expect(readRow(grid, 2, 10)).toBe(''); // 多行项后补 1 空行
    expect(readRow(grid, 3, 10)).toBe('• 次项');
    // 相邻单行项维持紧凑零空行（loose 松散位消费退役——源文空行隔项也紧凑）
    const singleLine = renderDoc(MarkdownDoc.of('- 甲\n\n- 乙'), 20);
    expect(readRow(singleLine, 0, 20)).toBe('• 甲');
    expect(readRow(singleLine, 1, 20)).toBe('• 乙'); // 源文空行隔开也零空距（收窄）
    expect(singleLine.rows).toBe(2);
  });

  it('块间空行分隔（n 块 n-1 空行）+ measure 含间距', () => {
    const doc = MarkdownDoc.of('段落甲\n\n段落乙');
    expect(doc.measure(20)).toBe(3); // 两行正文 + 一空行
    const grid = renderDoc(doc, 20);
    expect(readRow(grid, 0, 20)).toBe('段落甲');
    expect(readRow(grid, 1, 20)).toBe('');
    expect(readRow(grid, 2, 20)).toBe('段落乙');
  });

  it('CJK 折行按显示宽（宽字不产半字、恰折点空格跳过）', () => {
    const doc = MarkdownDoc.of('中文折行算术测试文本宽度恰好超过限制宽度时按显示宽硬折'); // 26 字 = 52 列
    const grid = renderDoc(doc, 20);
    expect(readRow(grid, 0, 20)).toBe('中文折行算术测试文本'); // 10 字 20 列满折
    expect(readRow(grid, 1, 20)).toBe('宽度恰好超过限制宽度'); // 10 字续折
    expect(doc.measure(20)).toBe(3);
  });

  it('折点空格游程跳过（行首不悬挂空格）', () => {
    const doc = MarkdownDoc.of('alpha beta gamma delta epsilon zeta');
    const grid = renderDoc(doc, 11);
    expect(readRow(grid, 0, 11)).toBe('alpha beta');
    expect(readRow(grid, 1, 11)).toBe('gamma delta'); // 折点后空格跳过——非 ' gamma'
  });

  it('量高承诺：measure = render 行数（同宽一致）', () => {
    const doc = MarkdownDoc.of('# 标题\n\n段落正文\n\n- 列表项\n\n```\ncode\n```\n\n> 引用\n\n---');
    const h = doc.measure(30);
    const grid = new CellGrid(30, h);
    expect(() => doc.render(grid, { row: 0, col: 0, width: 30, height: h })).not.toThrow();
    // 逐行至少有一行非空（渲染确发生）
    let anyText = false;
    for (let r = 0; r < h; r++) if (readRow(grid, r, 30) !== '') anyText = true;
    expect(anyText).toBe(true);
  });

  it('宽字素游程起点正确（样式段接宽字符不错位——回归锁）', () => {
    // 行内代码段以宽字开头：前缀普通文本 1 列 + 空格 1 列 → code 段起点 col 2（R08 定界反引号退役）
    const doc = MarkdownDoc.of('a `中文码`');
    const grid = renderDoc(doc, 20);
    expect(readRow(grid, 0, 20)).toBe('a 中文码');
    expect(grid.getCell(0, 2)?.style.fg).toBe(ansiColor(14)); // 起点按格位不按码位（codeInline 覆写位 14——R-3 随迁）
    expect(grid.getCell(0, 2)?.grapheme).toBe('中');
  });

  it('accent 色不入场（正文不混用——引擎节件 3 纪律；R08 真彩档精确色形下 markdown 语义键无一撞 accent）', () => {
    // 16 档 accent 合法缺席（Reset）——本锁取 truecolor 档（accent 有真值才可比对）
    const theme = resolveTheme(DARK_PALETTE, 'truecolor');
    const doc = MarkdownDoc.of('# 标题\n\n正文 `code` **粗** [链](u)\n\n- 项\n\n1. 序\n\n> 引用\n\n---', theme);
    const grid = renderDoc(doc, 30);
    const accent = theme.accent;
    expect(accent).toBeDefined();
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.columns; c++) {
        const cell = grid.getCell(r, c);
        if (cell !== null) expect(cell.style.fg === accent).toBe(false);
      }
    }
  });
});

/* ---------------- R31 列表项容器化（2026-12-02 TUI 对标 Codex 批——L196 ⑨ Markdown 条翻档） ---------------- */

describe('R31 列表项容器化（续行悬挂缩进 = 标记宽；项内段落 / 代码块 / 嵌套列表结构化）', () => {
  const rows = (text: string, width: number): string[] => {
    const doc = MarkdownDoc.of(text);
    const grid = renderDoc(doc, width);
    return Array.from({ length: doc.measure(width) }, (_, r) => readRow(grid, r, width));
  };

  it('续行归属：缩进 ≥ 标记宽的行归入该项（软换行新视觉行、悬挂缩进 = 标记宽 2）', () => {
    // 修前续行脱项成顶层段落 + 前后各一空行（markdown-016 根因：LIST_RE 单行块）
    expect(rows('- item one\n  continued here', 30)).toEqual(['• item one', '  continued here']); // R102 ①：`• `
    const [item] = parseMarkdown('- item one\n  continued here');
    expect(item).toEqual({
      type: 'list-item',
      ordered: false,
      marker: '•',
      indent: 0,
      loose: true,
      children: [{ type: 'paragraph', lines: [[{ text: 'item one' }], [{ text: 'continued here' }]] }],
    });
  });

  it('缩进不足行按 CommonMark 惰性续行并入前项段落（2026-12-03 R31 补笔翻档——修前拆成顶层独立段落；隔空行后的缩进不足行才是新块）', () => {
    expect(parseMarkdown('- a\n b\n- c').map((b) => b.type)).toEqual(['list-item', 'list-item']);
    expect(parseMarkdown('- a\n b\n- c')[0]).toEqual({
      type: 'list-item',
      ordered: false,
      marker: '•',
      indent: 0,
      loose: true,
      children: [{ type: 'paragraph', lines: [[{ text: 'a' }], [{ text: 'b' }]] }],
    });
    // 空行打断惰性续行：隔空行后的缩进不足行不属于列表项（新顶层段落）
    expect(parseMarkdown('- a\n\n b').map((b) => b.type)).toEqual(['list-item', 'paragraph']);
    // 块起手打断惰性续行（围栏 / 标题 / 水平线 / 引用 / 新列表项）
    expect(parseMarkdown('- a\n# h').map((b) => b.type)).toEqual(['list-item', 'heading']);
    expect(parseMarkdown('- a\n> q').map((b) => b.type)).toEqual(['list-item', 'quote']);
    expect(parseMarkdown('- a\n```').map((b) => b.type)).toEqual(['list-item', 'code']);
    expect(parseMarkdown('- a\n---').map((b) => b.type)).toEqual(['list-item', 'hr']);
    // 非段落末子块（代码块闭栏后）不打惰性续行
    expect(parseMarkdown('- a\n\n  ```\n  x\n  ```\nplain').map((b) => b.type)).toEqual(['list-item', 'paragraph']);
    // 有序项标记宽 3：3 空格行归属（结构缩进）
    expect(parseMarkdown('1. a\n   b').map((b) => b.type)).toEqual(['list-item']);
  });

  it('项内多段：空行后的缩进续段归属该项，段间 1 空行、续段缩进 = 标记宽（markdown-018）', () => {
    expect(rows('- a\n\n  b', 30)).toEqual(['• a', '', '  b']);
    expect(rows('2. Second\n\n   second para', 30)).toEqual(['2. Second', '', '   second para']); // R102 ②：标记宽 3
  });

  it('项内代码块：围栏按容器缩进（= 标记宽）、代码块前后各 1 空行、兄弟项保空行（金样 list_item_after_code_block_keeps_blank_separator）', () => {
    // 金样：`1. First:` / 空 / `   fn first() {}` / 空 / `2. Second:`——有序标记宽 3（R102 ② 起无前导对齐位）
    expect(rows('1. First:\n\n   ```\n   fn first() {}\n   ```\n\n2. Second:', 30)).toEqual([
      '1. First:',
      '',
      '   fn first() {}',
      '',
      '2. Second:',
    ]);
    // 体行零源缩进（LLM 常见形——围栏行自带缩进、体行顶格）：缩进取自容器标记宽而非源缩进（markdown-021）
    expect(rows('- a\n\n  ```\n  const x = 1;\n  ```', 30)).toEqual(['• a', '', '  const x = 1;']);
    // 首块即代码块不垫空行（codex start_codeblock first_item_block）
    expect(rows('- ```\n  x\n  ```', 30)).toEqual(['• x']);
  });

  it('三层嵌套：每层 4 列缩进、续行与子块悬挂 = 本层标记宽', () => {
    expect(rows('- a\n  - b\n    - c\n- d', 40)).toEqual(['• a', '    • b', '        • c', '', '• d']);
    // 2 空格 / 3 空格子项不再压平（CommonMark「子项缩进 ≥ 父标记宽即嵌套」——与源缩进无关）
    expect(parseMarkdown('- a\n  - b\n- c').map((b) => (b as { indent: number }).indent)).toEqual([0, 0]);
    expect(parseMarkdown('1. a\n   - b\n2. c').map((b) => (b as { indent: number }).indent)).toEqual([0, 0]);
  });

  it('有序与无序混排：嵌套无序项挂在有序项下、标记列 = 4 列网格', () => {
    expect(rows('1. a\n   - x\n2. b', 30)).toEqual(['1. a', '    • x', '', '2. b']);
    expect(rows('- a\n   1. y', 30)).toEqual(['• a', '    1. y']); // 有序子项 depth 2：width 5 = 4 列网格 + `1. `（R102 ②）
  });

  it('多行项续段金样（multiline_finding_items_are_separated）：项内续段缩进 = 标记宽、段间与项间空行', () => {
    const text =
      'Findings\n\n1. Correctness issue: the parser misreads the tail.\n\n   In `next_prompt_suggestion.rs`, the match arm is unreachable.\n\n   Minimal correction: drop the guard.\n\n2. High-confidence fix ready.';
    expect(rows(text, 60)).toEqual([
      'Findings',
      '',
      '1. Correctness issue: the parser misreads the tail.',
      '',
      '   In next_prompt_suggestion.rs, the match arm is', // 行内 code 不加定界反引号（R08 连带件）；续段缩进 = 标记宽 3（R102 ②）
      '   unreachable.',
      '',
      '   Minimal correction: drop the guard.',
      '',
      '2. High-confidence fix ready.',
    ]);
  });

  it('项内引用与项内表格：子块结构化递归（引用 > 前缀 + 项内缩进）', () => {
    // 引用可打断段落——项内「段落 → 引用」不垫空行（2026-12-03 R100 ② 翻档：07 篇 L211 3c
    // 规范先行「非首子块引用另起行缩进标记宽 + `> `」；修前多一空行）
    expect(rows('- a\n  > q', 30)).toEqual(['• a', '  > q']);
    expect(rows('- a\n\n  | x |\n  | --- |\n  | 1 |', 30)).toEqual(['• a', '', '   x', '  ━━━━━', '   1']);
  });

  it('嵌套列表紧跟项内段落不垫空行（codex start_list 嵌套不垫）、代码块前恒垫空行', () => {
    expect(rows('- a\n  - b', 30)).toEqual(['• a', '    • b']);
    expect(rows('- a\n  - b\n\n  ```\n  x\n  ```', 30)).toEqual(['• a', '    • b', '', '  x']);
  });

  it('blockEquals：children 递归参与相等（流式增量缓存承接判据）', () => {
    const a = parseMarkdown('- a\n  - b\n\n  c');
    const b = parseMarkdown('- a\n  - b\n\n  c');
    const c = parseMarkdown('- a\n  - b\n\n  d');
    expect(blockEquals(a[0]!, b[0]!)).toBe(true);
    expect(blockEquals(a[0]!, c[0]!)).toBe(false);
    // 续行到达使子块行数变——结构不等（修前单行块恒等 → 误承接）
    expect(blockEquals(parseMarkdown('- a')[0]!, parseMarkdown('- a\n  b')[0]!)).toBe(false);
  });

  it("段落逐源行独立折行：短行不与其后源行合并重排（修前 join 重折 'aa bb' / 'cc'）", () => {
    expect(rows('aa\nbb cc', 5)).toEqual(['aa', 'bb cc']);
    expect(rows('aaaa bbbb\ncccc dddd', 9)).toEqual(['aaaa bbbb', 'cccc dddd']);
  });

  it('代码行首行前导空白保留、续行顶格无悬挂缩进（R31 快照实证——codex render_markdown_for_viewport 逐行 word_wrap_line_with_source 无 subsequent_indent；textwrap leading_spaces_preserved_on_first_line 金样）', () => {
    // 缩进 4 + const → 首行；超宽标识符独占新行后字素切；'= 1;' 随余块——续行不补 4 列
    expect(rows('\`\`\`\n    const aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa = 1;\n\`\`\`', 20)).toEqual([
      '    const',
      'aaaaaaaaaaaaaaaaaaaa',
      'aaaaaaaaaaaa = 1;',
    ]);
  });

  it('超宽代码行折行下承接账前缀复用不破（开栏增量高亮——每源行多视觉行入账；R33 换行门控下已换行代码行入渲染）', () => {
    // 开栏逐帧增长：前缀行（已折成多视觉行）引用复用、分歧行起增量重算。
    // R33 改钉：围栏内未换行末行受尾行门控抑制，换行到达后才入主渲染并进入承接账
    const theme = DEFAULT_THEME;
    const streaming = new StreamingMarkdown(theme);
    streaming.update('```\nconst aaaaaaaaaaaaaaaaaaaaaaaaaaaa = 1;\nconst b\n');
    const first = streaming.rowsFor(20);
    expect(first.map((row) => row.map((c) => c.grapheme).join(''))).toEqual([
      'const',
      'aaaaaaaaaaaaaaaaaaaa',
      'aaaaaaaa = 1;',
      'const b',
    ]);
    streaming.update('```\nconst aaaaaaaaaaaaaaaaaaaaaaaaaaaa = 1;\nconst bb = compute();\n');
    const second = streaming.rowsFor(20);
    expect(second.slice(0, 3).every((row, i) => row === first[i])).toBe(true); // 首源行三视觉行引用直承
    expect(second.map((row) => row.map((c) => c.grapheme).join(''))).toEqual([
      'const',
      'aaaaaaaaaaaaaaaaaaaa',
      'aaaaaaaa = 1;',
      'const bb =',
      'compute();',
    ]);
    expect(streaming.measure(20)).toBe(5);
  });
});

/* ---------------- blockEquals / fromBlocks 增量缓存（批 10h） ---------------- */

describe('blockEquals 块结构相等（块级缓存命中判据）', () => {
  it('同构同内容恒等（深比较无引用捷径）', () => {
    const a = parseMarkdown('# 标\n\n- 项 `c`\n\n```\nx\n```');
    const b = parseMarkdown('# 标\n\n- 项 `c`\n\n```\nx\n```');
    expect(a).toHaveLength(b.length);
    for (let i = 0; i < a.length; i++) expect(blockEquals(a[i]!, b[i]!)).toBe(true);
  });

  it('开栏标记位参与相等（open 差一票否决——样式回翻防线）', () => {
    const [closed] = parseMarkdown('```\nx\n```');
    const [open] = parseMarkdown('```\nx');
    expect(blockEquals(closed!, open!)).toBe(false);
  });

  it('松散位参与相等（loose 差一票否决——缓存承接防空距错位）', () => {
    const [tight] = parseMarkdown('- 甲\n- 乙');
    const [loose] = parseMarkdown('- 甲\n\n- 乙');
    // 两序列首项均 loose（首项恒松散）——比第二项
    expect(blockEquals(parseMarkdown('- 甲\n- 乙')[1]!, parseMarkdown('- 甲\n- 乙')[1]!)).toBe(true);
    expect(blockEquals(parseMarkdown('- 甲\n- 乙')[1]!, parseMarkdown('- 甲\n\n- 乙')[1]!)).toBe(false);
    expect(tight!.type).toBe('list-item');
    expect(loose!.type).toBe('list-item');
  });

  it('内容差 / 类型差 / 表格行差各否决', () => {
    expect(blockEquals(parseMarkdown('a')[0]!, parseMarkdown('b')[0]!)).toBe(false);
    expect(blockEquals(parseMarkdown('# a')[0]!, parseMarkdown('a')[0]!)).toBe(false);
    const t1 = parseMarkdown('| a |\n| --- |\n| 1 |')[0]!;
    const t2 = parseMarkdown('| a |\n| --- |\n| 2 |')[0]!;
    expect(blockEquals(t1, t2)).toBe(false);
  });
});

describe('MarkdownDoc.fromBlocks 增量装配（流式件帧路径）', () => {
  it('同构块承接旧行集（引用相等 = 缓存命中直锁——布局算术只跑增量块）', () => {
    const text = '# 标题\n\n段落一\n\n段落二';
    const prev = MarkdownDoc.of(text);
    const prevRows = prev.prefixRows(40, prev.blockCount); // 先开宽填基缓存
    const next = MarkdownDoc.fromBlocks(parseMarkdown(text + '\n\n段落三'), prev);
    const nextRows = next.prefixRows(40, prev.blockCount); // 同构前缀块承接
    let contentChecked = 0;
    for (let i = 0; i < prevRows.length; i++) {
      if (prevRows[i]!.length === 0) continue; // 块间空行每次新 []——只锁内容行
      expect(nextRows[i]).toBe(prevRows[i]); // 同对象——非重算
      contentChecked++;
    }
    expect(contentChecked).toBeGreaterThanOrEqual(3); // 三块内容行全走到（非空断言防伪绿）
  });

  it('渲染同源：fromBlocks 与文本直构同行集（增量路径零第二渲染形）', () => {
    const text = '# 标题\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n```ts\nconst x = 1;\n```';
    const direct = MarkdownDoc.of(text);
    const fromBlocks = MarkdownDoc.fromBlocks(parseMarkdown(text), null);
    expect(fromBlocks.measure(40)).toBe(direct.measure(40));
    const g1 = renderDoc(direct, 40);
    const g2 = renderDoc(fromBlocks, 40);
    for (let r = 0; r < g1.rows; r++) {
      expect(readRow(g2, r, 40)).toBe(readRow(g1, r, 40));
    }
  });

  it('换宽清缓存（防错位命中）', () => {
    const doc = MarkdownDoc.of('# 标题\n\n段落');
    doc.measure(40);
    doc.measure(30); // 换宽——重布局
    const grid = renderDoc(doc, 30);
    expect(readRow(grid, 0, 30)).toBe('# 标题'); // R-3：字面 # 前缀保留呈现
    expect(grid.getCell(0, 0)?.style.bold).toBe(true);
  });
});

/* ---------------- prevDoc 链剪除（内存二次方剪除——保形重构） ---------------- */

describe('prevDoc 链剪除（增量缓存基只保上一代）', () => {
  it('三代链承接不断：孙代直承子代自有缓存（祖代退役无扰）+ 终态渲染同管线', () => {
    const text1 = '# 标题\n\n段落一';
    const gen1 = MarkdownDoc.of(text1);
    gen1.prefixRows(40, gen1.blockCount); // 开宽填基缓存（流式帧渲染同位）
    const text2 = text1 + '\n\n段落二';
    const gen2 = MarkdownDoc.fromBlocks(parseMarkdown(text2), gen1);
    const gen2Rows = gen2.prefixRows(40, gen2.blockCount); // 承接转存——子代自有缓存填位
    const text3 = text2 + '\n\n段落三';
    const gen3 = MarkdownDoc.fromBlocks(parseMarkdown(text3), gen2); // 此代构造即剪祖代链
    const gen3Rows = gen3.prefixRows(40, gen3.blockCount);
    // 前缀内容行引用相等（toBe = 同对象非重算）：gen3 直承 gen2 自有缓存——
    // 祖代退役不碍承接（承接只读一代 + 继承行集必转存本件缓存的归纳实证）
    let contentChecked = 0;
    for (let i = 0; i < gen2Rows.length; i++) {
      if (gen2Rows[i]!.length === 0) continue; // 块间空行每次新 []——只锁内容行
      expect(gen3Rows[i]).toBe(gen2Rows[i]);
      contentChecked++;
    }
    expect(contentChecked).toBeGreaterThanOrEqual(3); // 标题 1 行 + 两段各 1（R-3 无下划线行——非空断言防伪绿）
    // 三代步进终态与一步直构同管线（剪链前后行为等价的主证面）
    const g1 = renderDoc(gen3, 40);
    const g2 = renderDoc(MarkdownDoc.of(text3), 40);
    for (let r = 0; r < g1.rows; r++) expect(readRow(g1, r, 40)).toBe(readRow(g2, r, 40));
  });

  it('词法锁：剪链位在场（源码标记恰一处——防回退成无界保活链）', () => {
    const src = readFileSync(new URL('./markdown.ts', import.meta.url), 'utf8');
    expect((src.match(/剪链保深度 1/g) ?? []).length).toBe(1);
  });
});

/* ---------------- Wave 2 冷读闸乙路清偿回归锁：多行段落逐源行 parseInline（阻断 #1）+ R31 四缺口（须修 #5） ---------------- */

describe('Wave 2 冷读乙路清偿：多行段落含行内标记零吃字（阻断 #1）', () => {
  const plainLines = (text: string, width = 80): string[] =>
    MarkdownDoc.of(text)
      .rowsFor(width)
      .map((row) => row.map((c) => c.grapheme).join(''));

  it('多行段落含加粗 / 行内代码 / 链接时逐源行解析零吃字不错行（修前按原始定界符长度切分吞字）', () => {
    expect(plainLines('**bold** text\nsecond line')).toEqual(['bold text', 'second line']);
    expect(plainLines('use `foo` here\nand `bar` there\nthird line')).toEqual([
      'use foo here',
      'and bar there',
      'third line',
    ]);
    expect(plainLines('**b1** x\n**b2** y')).toEqual(['b1 x', 'b2 y']);
    expect(plainLines('[x](https://a.b/c) tail\nsecond')).toEqual(['x tail', 'second']);
  });
});

describe('Wave 2 冷读乙路清偿：R31 列表项容器化四项缺口（须修 #5——07 篇 L196 补笔）', () => {
  const plainLines = (text: string, width = 60): string[] =>
    MarkdownDoc.of(text)
      .rowsFor(width)
      .map((row) => row.map((c) => c.grapheme).join(''));

  it('CommonMark 惰性续行：无序列表 / 有序列表 2 空格续行 / 引用块均并入前项段落不拆顶层段', () => {
    // 无序列表 0 空格惰性续行
    const ul = parseMarkdown('- first line\nsecond line\n- item2');
    expect(ul.map((b) => b.type)).toEqual(['list-item', 'list-item']);
    expect(plainLines('- first line\nsecond line\n- item2')).toEqual(['• first line', '  second line', '', '• item2']);

    // 有序列表 2 空格续行（< 标记宽 3，但未隔空行且非块起手 → 归入首项段落）
    const ol = parseMarkdown('1. first\n  second\n2. next');
    expect(ol.map((b) => b.type)).toEqual(['list-item', 'list-item']);
    expect(plainLines('1. first\n  second\n2. next')).toEqual(['1. first', '   second', '', '2. next']);

    // 引用块惰性续行
    const bq = parseMarkdown('> first quote\nsecond quote');
    expect(bq).toEqual([
      {
        type: 'quote',
        children: [{ type: 'paragraph', lines: [[{ text: 'first quote' }], [{ text: 'second quote' }]] }],
      },
    ]);
  });

  it('Tab 缩进按 CommonMark 4 列停靠归属项体（修前按 1 码元计被踢出成独立段落）', () => {
    const blocks = parseMarkdown('- first\n\tsecond\n- next');
    expect(blocks.map((b) => b.type)).toEqual(['list-item', 'list-item']);
    expect(plainLines('- first\n\tsecond\n- next')).toEqual(['• first', '  second', '', '• next']);
    // 空行后的 Tab 缩进仍归属该项（项内第二段——验证 Tab ≥ 标记宽而非靠惰性续行蒙混过关）
    const multiPara = parseMarkdown('- first\n\n\tsecond\n- next');
    expect(multiPara.map((b) => b.type)).toEqual(['list-item', 'list-item']);
    expect(plainLines('- first\n\n\tsecond\n- next')).toEqual(['• first', '', '  second', '', '• next']);
  });

  it('列表项内围栏遇 0 缩进体行不断块、闭合行不开新围栏吞后续项', () => {
    const src = '- item\n  ```txt\n  line1\nraw col0 line inside fence?\n  ```\n- next';
    const blocks = parseMarkdown(src);
    expect(blocks.map((b) => b.type)).toEqual(['list-item', 'list-item']);
    const first = blocks[0] as Extract<MarkdownBlock, { type: 'list-item' }>;
    expect(first.children).toEqual([
      { type: 'paragraph', lines: [[{ text: 'item' }]] },
      { type: 'code', lines: ['line1', 'raw col0 line inside fence?'], language: 'txt' },
    ]);
    const second = blocks[1] as Extract<MarkdownBlock, { type: 'list-item' }>;
    expect(second.children).toEqual([{ type: 'paragraph', lines: [[{ text: 'next' }]] }]);
  });
});

/* ---------------- R107 引用式链接定义（CommonMark 6.6——2026-12-03） ---------------- */

describe('R107 引用式链接定义（07 篇 L196 R31 批注尾 / L211 / L274——CommonMark 6.6）', () => {
  /** 块文本拼接（段落逐源行 span 文本拼接） */
  const paragraphTexts = (blocks: readonly MarkdownBlock[]): string[] =>
    blocks.flatMap((b) => (b.type === 'paragraph' ? b.lines.map((line) => line.map((s) => s.text).join('')) : []));

  it('定义行剔除 + 三形解析：[foo][1] and [bar]. + 两定义行 ⇒ 单段落、foo/bar 携 href（修前红：字面 + 定义行并段）', () => {
    const src = '[foo][1] and [bar].\n\n[1]: https://example.com/one\n[bar]: https://example.com/two\n';
    const blocks = parseMarkdown(src);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.type).toBe('paragraph');
    expect((blocks[0] as Extract<MarkdownBlock, { type: 'paragraph' }>).lines).toEqual([
      [
        { text: 'foo', underline: true, href: 'https://example.com/one' },
        { text: ' and ' },
        { text: 'bar', underline: true, href: 'https://example.com/two' },
        { text: '.' },
      ],
    ]);
  });

  it('未命中按字面回退不丢字：[x][nope] 与无定义快捷式 [undef] 字面保留、零 href', () => {
    const spans = parseInline('[x][nope] then [undef]', new Map(), new Set());
    expect(spans.map((s) => s.text).join('')).toBe('[x][nope] then [undef]');
    expect(spans.every((s) => s.href === undefined && s.underline === undefined)).toBe(true);
    // 后到定义的权威重建判据输入——未命中 id 记账
    const unresolved = new Set<string>();
    parseInline('[x][nope] [undef]', new Map(), unresolved);
    expect([...unresolved].sort()).toEqual(['nope', 'undef']);
  });

  it('折叠式 [text][] 与快捷式 [id]：命中产 underline + href；折叠式未定义字面', () => {
    const defs = new Map([
      ['text', 'https://e.com/t'],
      ['id', 'https://e.com/i'],
    ]);
    expect(parseInline('[text][]', defs)).toEqual([{ text: 'text', underline: true, href: 'https://e.com/t' }]);
    expect(parseInline('see [id] here', defs)).toEqual([
      { text: 'see ' },
      { text: 'id', underline: true, href: 'https://e.com/i' },
      { text: ' here' },
    ]);
    expect(
      parseInline('[missing][]', defs)
        .map((s) => s.text)
        .join(''),
    ).toBe('[missing][]');
  });

  it('label 归一化：大小写不敏感 + 内部空白折叠 + 首尾剥除（CommonMark）', () => {
    expect(normalizeLinkLabel('  Foo   Bar  ')).toBe('foo bar');
    const defs = new Map([['foo bar', 'https://e.com/x']]);
    expect(parseInline('[FOO][Foo   Bar]', defs)[0]).toMatchObject({ text: 'FOO', href: 'https://e.com/x' });
    // 解析层同律：定义 label 归一化后与引用 id 相等
    expect(parseMarkdownWithReport('[a][A B]\n\n[a  b]: https://e.com/n').blocks[0]).toMatchObject({
      type: 'paragraph',
      lines: [[{ text: 'a', underline: true, href: 'https://e.com/n' }]],
    });
  });

  it('定义行形：尖括号目的 + title 剥除 + 首定义优先 + 尾随空白', () => {
    const scanned = scanLinkDefinitions([
      '[a]: <https://e.com/a> "标题"',
      "[b]: https://e.com/b '单引号题'",
      '[c]: https://e.com/c1  ',
      '[c]: https://e.com/c2',
      '[d]:\t/usr/bin',
    ]);
    expect(scanned.kept).toEqual([]);
    expect([...scanned.definitions]).toEqual([
      ['a', 'https://e.com/a'],
      ['b', 'https://e.com/b'],
      ['c', 'https://e.com/c1'],
      ['d', '/usr/bin'],
    ]);
  });

  it('非 web 目标不链但显目标（R105 ②——引用式命中形同律）：mailto → ` (dest)` link 样式 / 相对路径 → ` (target)` code 样式；控制字节消毒', () => {
    const defs = new Map([
      ['mail', 'mailto:a@b.c'],
      ['rel', './src/x.ts'],
      ['bad', 'https://e.com/\x07x'],
    ]);
    expect(parseInline('[m][mail]', defs)).toEqual([
      { text: 'm (' },
      { text: 'mailto:a@b.c', underline: true },
      { text: ')' },
    ]);
    expect(parseInline('[r][rel]', defs)).toEqual([{ text: 'r (' }, { text: 'src/x.ts', code: true }, { text: ')' }]);
    expect(parseInline('[b][bad]', defs)).toEqual([{ text: 'b', underline: true, href: 'https://e.com/x' }]);
  });

  it('脚注形 [^1] 不做（脚注引用与 ^ 起头 id 恒字面——即便有 [^1]: 定义）', () => {
    const defs = new Map([['^1', 'https://e.com/note']]);
    expect(
      parseInline('here[^1]', defs)
        .map((s) => s.text)
        .join(''),
    ).toBe('here[^1]');
    expect(parseMarkdown('here[^1]\n\n[^1]: https://e.com/note').toString()).not.toContain('href');
  });

  it('围栏内定义行不收（代码块字面）；段中定义行不收（CommonMark 定义须起于段落起点）', () => {
    const blocks = parseMarkdown('```\n[1]: https://e.com/in-fence\n```\n\nref [a][1]');
    expect(blocks[0]).toMatchObject({ type: 'code', lines: ['[1]: https://e.com/in-fence'] });
    expect(paragraphTexts(blocks.slice(1))).toEqual(['ref [a][1]']); // 围栏内定义未入表——字面

    const midPara = parseMarkdown('para line\n[1]: https://e.com/mid\nthen [a][1]');
    expect(paragraphTexts(midPara)).toEqual(['para line', '[1]: https://e.com/mid', 'then [a][1]']);
  });

  it('段落起点判定：标题 / 围栏闭栏 / 空行后的定义行收；列表项后的定义行是惰性续行（字面）', () => {
    const afterHeading = parseMarkdown('# T\n[1]: https://e.com/h\n\n[a][1]');
    expect(afterHeading[1]).toMatchObject({ type: 'paragraph' });
    expect(paragraphTexts(afterHeading.slice(1))).toEqual(['a']);
    const afterFence = parseMarkdown('```\ncode\n```\n[1]: https://e.com/f\n\n[a][1]');
    expect(paragraphTexts(afterFence.slice(1))).toEqual(['a']);
    const afterList = parseMarkdown('- item\n[1]: https://e.com/l');
    const item = afterList[0] as Extract<MarkdownBlock, { type: 'list-item' }>;
    expect(paragraphTexts(item.children)).toEqual(['item', '[1]: https://e.com/l']);
  });

  it('连续定义 + 定义后紧跟正文：定义剔除、正文自成段落（[foo]: /url\\nbar → 段落 bar）', () => {
    const report = parseMarkdownWithReport('[foo]: https://e.com/f\n[bar]: https://e.com/b\nbaz\n\nqux [x][foo]');
    expect(report.blocks.map((b) => b.type)).toEqual(['paragraph', 'paragraph']);
    expect(paragraphTexts(report.blocks)).toEqual(['baz', 'qux x']);
    expect([...report.definitions.keys()].sort()).toEqual(['bar', 'foo']);
  });

  it('标题与表格单元格内引用同解析（parseInline 全调用位注入定义表）', () => {
    const blocks = parseMarkdown('# See [doc][d]\n\n| col |\n|---|\n| [r][d] |\n\n[d]: https://e.com/d');
    expect(blocks[0]).toMatchObject({
      type: 'heading',
      spans: expect.arrayContaining([expect.objectContaining({ href: 'https://e.com/d' })]),
    });
    const table = blocks[1] as Extract<MarkdownBlock, { type: 'table' }>;
    expect(table.rows[0]![0]).toEqual([{ text: 'r', underline: true, href: 'https://e.com/d' }]);
  });

  it('引用块内定义行收编入同一文档级定义表（递归预扫共享账）；顶层定义对引用内引用可见', () => {
    const nested = parseMarkdown('> [q]: https://e.com/q\n> see [x][q]');
    const quote = nested[0] as Extract<MarkdownBlock, { type: 'quote' }>;
    expect(paragraphTexts(quote.children)).toEqual(['see x']);
    const topDefined = parseMarkdown('[t]: https://e.com/t\n\n> [y][t]');
    // 定义行剔除后首空行零块——引用块即块 0
    expect(paragraphTexts((topDefined[0] as Extract<MarkdownBlock, { type: 'quote' }>).children)).toEqual(['y']);
  });

  it('定稿 doc 定义表观测面 + 缓存键含定义集签名：同宽换目标即重排携新 href（spanEquals href 位物化）', () => {
    const docA = MarkdownDoc.of('[foo][1]\n\n[1]: https://e.com/a');
    expect(docA.definitions.get('1')).toBe('https://e.com/a');
    expect(
      docA
        .rowsFor(20)[0]!
        .map((c) => c.grapheme)
        .join(''),
    ).toBe('foo');
    // 流式承接链：定义到达帧早期段落块结构漂移（字面 → 链）→ blockEquals 不承接、行集重排
    const sm = new StreamingMarkdown();
    sm.update('see [foo][1] here\n');
    const literalRows = sm
      .rowsFor(40)[0]!
      .map((c) => c.grapheme)
      .join('');
    expect(literalRows).toBe('see [foo][1] here');
    sm.update('see [foo][1] here\n\n[1]: https://e.com/b\n');
    const resolvedRows = sm.rowsFor(40)[0]!;
    expect(resolvedRows.map((c) => c.grapheme).join('')).toBe('see foo here');
    expect(resolvedRows[5]!.href).toBe('https://e.com/b');
  });

  it('流式：引用先到定义后到 → literalReferenceIds 记账；定义与引用同帧到达零记账；始终未定义不触发', () => {
    const late = new StreamingMarkdown();
    late.update('see [foo][1]\n');
    expect([...late.literalReferenceIds]).toEqual(['1']);
    late.update('see [foo][1]\n\n[1]: https://e.com/one\n');
    expect(late.literalReferenceIds.has('1')).toBe(true); // 累计账单调
    expect(late.rowsFor(40)[0]!.some((c) => c.href === 'https://e.com/one')).toBe(true);

    const same = new StreamingMarkdown();
    same.update('see [foo][1]\n\n[1]: https://e.com/one\n');
    expect([...same.literalReferenceIds]).toEqual([]);

    const never = new StreamingMarkdown();
    never.update('see [x][nope]\n\n[1]: https://e.com/one\n');
    expect([...never.literalReferenceIds]).toEqual(['nope']);
  });

  it('流式尾行门控：定义行为待定尾行不预览（半截定义零字面闪现）；换行到达零正文行', () => {
    expect(shouldSuppressPendingPreview('[1]: https://e.com/one')).toBe(true);
    expect(shouldSuppressPendingPreview('[1]:')).toBe(true);
    const sm = new StreamingMarkdown();
    sm.update('para\n\n[1]: https://e.com/one');
    expect(sm.rowsFor(40).map((row) => row.map((c) => c.grapheme).join(''))).toEqual(['para']); // 无预览行
    sm.update('para\n\n[1]: https://e.com/one\n');
    expect(sm.rowsFor(40).map((row) => row.map((c) => c.grapheme).join(''))).toEqual(['para']); // 剔除零行
  });

  it('引用式链接命中形同律发射 OSC-8（L274 对端注）——行集直转 href 随字素、发射位包裹', () => {
    const doc = MarkdownDoc.of('go [foo][1] now\n\n[1]: https://e.com/one');
    const line = docRowToStyledLine(doc.rowsFor(40)[0]!, 40);
    expect(line.plain).toBe('go foo now');
    const ansi = styledLineToAnsi(line);
    expect(ansi).toContain('\x1b]8;;https://e.com/one\x1b\\');
    expect(ansi).toContain('foo');
  });

  it('blockEquals：定义集换目标使段落块不相等（缓存不承接——href 位参与结构相等）', () => {
    const a = parseMarkdown('[foo][1]\n\n[1]: https://e.com/a')[0]!;
    const b = parseMarkdown('[foo][1]\n\n[1]: https://e.com/b')[0]!;
    const c = parseMarkdown('[foo][1]\n\n[1]: https://e.com/a')[0]!;
    expect(blockEquals(a, b)).toBe(false);
    expect(blockEquals(a, c)).toBe(true);
  });

  it('【乙 M1 修前红】R107 脚注定义与空白 label 不被链接定义吞掉、全式引用不匹配/不污染 unresolved、预览不误抑', () => {
    // 1. matchLinkDefinitionLine 排除脚注（^ 开头）与空白 label
    expect(scanLinkDefinitions(['[^1]: 这是一条中文脚注']).kept).toEqual(['[^1]: 这是一条中文脚注']);
    expect(scanLinkDefinitions(['[^1]: 这是一条中文脚注']).definitions.size).toBe(0);
    expect(scanLinkDefinitions(['[   ]: https://example.com']).kept).toEqual(['[   ]: https://example.com']);
    expect(scanLinkDefinitions(['[   ]: https://example.com']).definitions.size).toBe(0);
    // 2. parseMarkdown 保留中文脚注定义行为正文段落
    const blocks = parseMarkdown('正文[^1]\n\n[^1]: 这是一条中文脚注');
    expect(paragraphTexts(blocks)).toEqual(['正文[^1]', '[^1]: 这是一条中文脚注']);
    // 3. inline 全式引用排除 ^ 与空白 id（既不解析成链接，也不污染 unresolved）
    const unresolved = new Set<string>();
    const defs = new Map([
      ['^1', 'https://e.com/fn'],
      ['', 'https://e.com/empty'],
    ]);
    const spans = parseInline('[foo][^1] and [bar][   ]', defs, unresolved);
    expect(spans.map((s) => s.text).join('')).toBe('[foo][^1] and [bar][   ]');
    expect(spans.every((s) => s.href === undefined)).toBe(true);
    expect([...unresolved]).toEqual([]);
    // 4. holdback 尾行预览抑制排除 [^ 与空白 label（合法定义前缀仍抑制）
    expect(shouldSuppressPendingPreview('[^1]:')).toBe(false);
    expect(shouldSuppressPendingPreview('[^1]: 中文脚注')).toBe(false);
    expect(shouldSuppressPendingPreview('[   ]:')).toBe(false);
    expect(shouldSuppressPendingPreview('[]:')).toBe(false);
    expect(shouldSuppressPendingPreview('[1]:')).toBe(true);
  });
});
