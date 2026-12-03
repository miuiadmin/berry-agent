/**
 * Wave 4 渲染泳道 1——Markdown 件块级三条回归锁（R100 / R102 / R103；
 * 07 篇 L211 与 L196 ⑨ 2026-12-03 TUI 对标 Codex 批 3c 规范先行）。
 *
 * - R100：R31／R33 补笔三件——软／硬换行细则、列表项内引用三形、解包条件④翻档；
 * - R102：列表标记、任务列表与空项；
 * - R103：表格解析层（列数归一 / 转义 / spillover）与布局层（列类型优先收缩律 /
 *   键值记录形 / 原始管道行回退 / 零丢列）。
 *
 * Codex 金样与 berry 支持面有差的栏目不逐字抄——差异在各用例注里点名。
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_THEME } from '../theme/index.js';
import { blockEquals, parseMarkdown, stripHardBreakMarker, type MarkdownBlock } from './blocks.js';
import { blockRows } from './block-rows.js';
import { scanCommittedHoldback } from './holdback.js';
import { MarkdownDoc } from './markdown.js';
import { StreamingMarkdown } from './streaming.js';

/** 行集 → 纯文本行（去尾空白——呈现面观测） */
function plainRows(
  doc: { rowsFor(width: number): readonly (readonly { readonly grapheme: string }[])[] },
  width: number,
): string[] {
  return doc.rowsFor(width).map((row) =>
    row
      .map((cell) => cell.grapheme)
      .join('')
      .trimEnd(),
  );
}

/** 定稿 doc 渲染行集（缺省宽 40） */
const lines = (text: string, width = 40): string[] => plainRows(MarkdownDoc.of(text), width);

/* ---------------- R100：R31／R33 补笔三件 ---------------- */

describe('R100 软／硬换行细则 + 引用判定去列首限制（07 篇 L211 3c 规范先行 ①）', () => {
  it('段内两源行渲染为两视觉行；行尾两空格硬换行同开新行且行尾无空白', () => {
    // 软换行 = 新视觉行（R32/R33 既有律——此处为 R100 ① 的成文锁）
    expect(lines('第一行\n第二行')).toEqual(['第一行', '第二行']);
    // 硬换行（行尾两空格）：同开新视觉行，且两行行尾零空白（硬换行标记不入呈现面）
    const rows = MarkdownDoc.of('第一行  \n第二行  ').rowsFor(40);
    expect(
      rows.map((row) =>
        row
          .map((cell) => cell.grapheme)
          .join('')
          .trimEnd(),
      ),
    ).toEqual(['第一行', '第二行']);
    for (const row of rows) expect(row.at(-1)?.grapheme).not.toBe(' ');
  });

  it('setext 多内容行标题不再 join：源行界以硬换行承载、逐行开新视觉行（layoutParts 遇 LF 开新行——修前红：单行「首行 次行」）', () => {
    expect(parseMarkdown('首行\n次行\n---')).toEqual([{ type: 'heading', level: 2, spans: [{ text: '首行\n次行' }] }]);
    // 渲染：首行携 `## ` 前缀、硬换行行另起（续行与折行续行同缩进 = 前缀宽）
    expect(lines('首行\n次行\n---')).toEqual(['## 首行', '   次行']);
  });

  it('引用判定去列首限制：≤3 空格缩进的 > 行归引用块（修前红：按段落字面呈现「> 引用」）', () => {
    expect(parseMarkdown('  > 引用\n  > 续行')).toEqual([
      { type: 'quote', children: [{ type: 'paragraph', lines: [[{ text: '引用' }], [{ text: '续行' }]] }] },
    ]);
    expect(lines('   > 缩进引用')).toEqual(['> 缩进引用']);
  });

  it('围栏解包条件④翻档：定稿路径（MarkdownDoc.of）不设④——文末闭栏无尾换照常解包（修前红：[code]）', () => {
    const text = '```md\n| a |\n| --- |\n```';
    expect(MarkdownDoc.of(text).blocks.map((b) => b.type)).toEqual(['table']);
    // 同文加尾换 → 既有解包律不动
    expect(MarkdownDoc.of(text + '\n').blocks.map((b) => b.type)).toEqual(['table']);
    // 条件①② 维持：未闭栏 / 非 md 键 / 无表格对照旧 code
    expect(MarkdownDoc.of('```md\n| a |\n| --- |').blocks.map((b) => b.type)).toEqual(['code']);
    expect(MarkdownDoc.of('```rust\n| a |\n| --- |\n```').blocks.map((b) => b.type)).toEqual(['code']);
    expect(MarkdownDoc.of('```md\njust prose\n```').blocks.map((b) => b.type)).toEqual(['code']);
  });

  it('条件④只辖流式增量帧：StreamingMarkdown 同文仍按 code 呈现（④ 维持锁——闭栏行未换行不入主解析）', () => {
    const s = new StreamingMarkdown();
    s.update('```md\n| a |\n| --- |\n```');
    expect(plainRows(s, 40)).toEqual(['| a |', '| --- |']);
    // 引用内 md 围栏在流式帧同维持④（体行 join 无尾随换行——子层条件④不过）
    const q = new StreamingMarkdown();
    q.update('> ```md\n> | a |\n> | --- |\n> ```\n');
    expect(plainRows(q, 40)).toEqual(['> | a |', '> | --- |']);
    // 同文定稿（eofClosed）→ 引用内围栏同解包成引用内表格
    expect(MarkdownDoc.of('> ```md\n> | a |\n> | --- |\n> ```').blocks[0]).toMatchObject({
      type: 'quote',
      children: [{ type: 'table' }],
    });
  });
});

describe('R100 列表项内引用三形（07 篇 L211 3c 规范先行 ②；Codex markdown_render_tests.rs:300-477）', () => {
  it('形① 嵌套引用沿缩进栈叠加：> • parent / >   > child（修前红：多出 `>` 间隔行）', () => {
    expect(lines('> - parent\n>   > child')).toEqual(['> • parent', '>   > child']);
  });

  it('形② 首子块引用合并标记行：1. > quoted', () => {
    expect(lines('1. > quoted')).toEqual(['1. > quoted']);
  });

  it('形③ 空项 + 缩进引用合并到标记行（有序 `1.` / 无序 `-`；修前红：字面两行「1.」「> quoted」）', () => {
    expect(lines('1.\n   > quoted')).toEqual(['1. > quoted']);
    expect(lines('-\n  > quoted')).toEqual(['• > quoted']);
  });

  it('形④ 非首子块引用另起行缩进标记宽 + `> `——项内文本与引用之间不垫空行（Codex list_item_text_then_blockquote）', () => {
    expect(lines('1. before\n   > quoted')).toEqual(['1. before', '   > quoted']);
    // 引用内多段：引用内空行 = `> ` 前缀行
    expect(lines('1.\n   > para 1\n   >\n   > para 2')).toEqual(['1. > para 1', '   >', '   > para 2']);
    // 引用段惰性续行并入引用
    expect(lines('1.\n   > quoted\n   after')).toEqual(['1. > quoted', '   > after']);
    expect(lines('1. before\n   > quoted\n   after')).toEqual(['1. before', '   > quoted', '   > after']);
    // 嵌套列表内引用：三级缩进栈叠加
    expect(lines('1. A\n    - B\n      > inner')).toEqual(['1. A', '    • B', '      > inner']);
  });
});

/* ---------------- R102：列表标记、任务列表与空项 ---------------- */

describe('R102 列表标记、任务列表与空项（07 篇 L196 ⑨ 3c 规范先行）', () => {
  it('① 无序标记全深度统一 `• `（BULLET_LADDER 轮换退役后 `- ` 形再翻——修前红：`- `）', () => {
    expect(lines('- a\n    - 嵌套\n- 回层')).toEqual(['• a', '    • 嵌套', '', '• 回层']);
    expect(lines('- 一层\n  - 嵌套\n    - 三层\n- 回层', 40)).toEqual([
      '• 一层',
      '    • 嵌套',
      '        • 三层',
      '',
      '• 回层',
    ]);
    // 标记染 listMarker 键、项正文不染
    const theme = MarkdownDoc.of('- 项').rowsFor(20)[0]!;
    expect(theme[0]!.style?.fg).toBe(DEFAULT_THEME.listMarker);
    expect(theme[2]!.style?.fg).toBeUndefined();
  });

  it('② 有序标记 `{:width$}. `：depth 1 单数字无前导空格、起始号沿源、`N)` 归一 `N. `（修前红：右对齐两位 + 原标点）', () => {
    expect(lines('1. 甲\n10. 丙')).toEqual(['1. 甲', '10. 丙']);
    expect(lines('3. First\n4. Second')).toEqual(['3. First', '4. Second']);
    expect(lines('10) 括号')).toEqual(['10. 括号']);
    // 嵌套有序 depth 2：width = 5（4 列缩进 + `N. `）；两位数右对齐到同一句点位
    expect(lines('- a\n   1. y')).toEqual(['• a', '    1. y']);
    expect(lines('- a\n   12. y')).toEqual(['• a', '   12. y']);
    // 标记染 listMarkerOrdered 键
    const row = MarkdownDoc.of('1. 有序').rowsFor(20)[0]!;
    expect(row[0]!.style?.fg).toBe(DEFAULT_THEME.listMarkerOrdered);
    expect(row[3]!.style?.fg).toBeUndefined();
  });

  it('③ 任务列表：`☐ `／`☑ ` 替换无序标记、有序任务项保留编号、续行悬挂对齐、`☑` 行不整体 dim', () => {
    expect(lines('- [ ] a\n- [x] b\n- [X] c')).toEqual(['☐ a', '☑ b', '☑ c']);
    expect(lines('1. [ ] c')).toEqual(['1. ☐ c']);
    // Codex 金样 lists_preserve_layout（宽 24）前两段
    expect(
      lines('- [ ] Parent task with enough words to wrap\n  - [x] Nested task\n  - Ordinary child\n- [x] Done', 24),
    ).toEqual([
      '☐ Parent task with',
      '  enough words to wrap',
      '    ☑ Nested task',
      '    • Ordinary child',
      '',
      '☑ Done',
    ]);
    expect(lines('9. [ ] Numbered task with enough words to wrap\n10. [x] Done\n11. Ordinary', 24)).toEqual([
      '9. ☐ Numbered task with',
      '     enough words to',
      '     wrap',
      '',
      '10. ☑ Done',
      '11. Ordinary',
    ]);
    expect(lines('- [ ] First paragraph\n\n  Second paragraph\n\n- [x] Next task', 24)).toEqual([
      '☐ First paragraph',
      '',
      '  Second paragraph',
      '',
      '☑ Next task',
    ]);
    // ☑ 行不整体 dim：正文零样式位
    const done = MarkdownDoc.of('- [x] done body').rowsFor(24)[0]!;
    expect(done.slice(2).every((cell) => cell.style === undefined)).toBe(true);
    expect(done[0]!.style?.fg).toBe(DEFAULT_THEME.listMarker);
    // 块模型：task 位入块并参与 blockEquals（流式缓存承接判据）
    const [item] = parseMarkdown('- [x] done');
    expect(item).toMatchObject({ type: 'list-item', task: 'done' });
    expect(blockEquals(item!, parseMarkdown('- [ ] done')[0]!)).toBe(false);
    expect(blockEquals(item!, parseMarkdown('- [X] done')[0]!)).toBe(true);
    // 引用内任务项同律（Codex 金样第 4 段：多行项后空行带 `>` 前缀）
    expect(lines('> - [ ] Quoted task with enough words to wrap\n> - [x] Done', 24)).toEqual([
      '> ☐ Quoted task with',
      '>   enough words to wrap',
      '>',
      '> ☑ Done',
    ]);
  });

  it('③ 任务列表边界：代码块内 `- [ ] x` 不转换；行内码 / 段落首 `[ ]` / 逃逸 `\\[x]` 不转换；裸 `[ ]` 非任务', () => {
    expect(lines('```\n- [ ] x\n```')).toEqual(['- [ ] x']);
    expect(lines('`- [x] inline`')).toEqual(['- [x] inline']);
    expect(lines('[ ] Plain text')).toEqual(['[ ] Plain text']);
    expect(lines('- \\[x] Escaped')).toEqual(['• [x] Escaped']);
    // 标记后零内容且无后随空白 = 字面（Codex 金样 `- [ ]` / `- [x]` 段）
    expect(lines('- [ ]\n- [x]')).toEqual(['• [ ]', '• [x]']);
    // 标记后有空白、内容为空 = 空任务项
    expect(lines('- [ ] \n  - child', 24)).toEqual(['☐', '    • child']); // 行尾空白裁后 mark 独占
  });

  it('④ 空列表项保 marker：裸 `-`／`*`／`+`／`N.`／`N)` 判空项（Codex 金样 empty_list_items 逐行）', () => {
    expect(lines('8.')).toEqual(['8.']);
    expect(lines('-\n  -')).toEqual(['•', '    •']);
    expect(lines('> -\n>   -')).toEqual(['> •', '>     •']);
    for (const marker of ['-', '*', '+', '1.', '12)']) {
      expect(parseMarkdown(marker)[0], marker).toMatchObject({ type: 'list-item', children: [] });
    }
    // 空项后的缩进体行仍归项：段落首行并入标记行（同「空项 + 缩进引用合并标记行」律）
    expect(lines('-\n  x')).toEqual(['• x']);
    // 空项 + 子列表：标记行独占、子列表另起行（Codex 金样 `["• ", "    • "]`——嵌套列表不并入标记行）
    expect(lines('-\n  - x')).toEqual(['•', '    • x']);
  });

  it('④ setext 守卫：下划线行若是合法空列表标记不翻标题（修前红：`## -`）', () => {
    expect(lines('- \n    - \n')).toEqual(['•', '    •']);
    expect(parseMarkdown('段落\n-')).toEqual([
      { type: 'paragraph', lines: [[{ text: '段落' }]] },
      { type: 'list-item', ordered: false, marker: '•', indent: 0, loose: true, children: [] },
    ]);
    // `--` 非列表标记：setext H2 维持
    expect(parseMarkdown('段落\n--')).toEqual([{ type: 'heading', level: 2, spans: [{ text: '段落' }] }]);
  });
});

/* ---------------- R103：表格两件（解析层 + 布局层） ---------------- */

type TableBlock = Extract<MarkdownBlock, { type: 'table' }>;
type ParagraphBlock = Extract<MarkdownBlock, { type: 'paragraph' }>;

describe('R103 表格解析层（07 篇 L211 3c 规范先行 ②；Codex markdown_render.rs:1649-1652 / table_detect.rs:61-80）', () => {
  it('列数以分隔行为准：多格截断、缺格补空（修前红：取 max(header, rows) 列数——多出的格保留成列）', () => {
    const [table] = parseMarkdown('| a | b |\n| --- | --- |\n| 1 | 2 | 3 |\n| 4 |') as [TableBlock];
    expect(table.align).toHaveLength(2);
    expect(table.header).toHaveLength(2);
    expect(table.rows[0]).toHaveLength(2); // 第 3 格丢
    expect(table.rows[0]).toEqual([[{ text: '1' }], [{ text: '2' }]]);
    expect(table.rows[1]).toHaveLength(2); // 缺格补空
    expect(table.rows[1]![1]).toEqual([]);
  });

  it('单元格 `\\|` 转义不切列、反斜杠还原（修前红：三格 + 反斜杠残留）；其余转义归行内解析', () => {
    const [table] = parseMarkdown('| x \\| y | z |\n| --- | --- |\n| a \\| b | `c\\|d` |') as [TableBlock];
    expect(table.header).toEqual([[{ text: 'x | y' }], [{ text: 'z' }]]);
    expect(table.rows[0]).toEqual([[{ text: 'a | b' }], [{ text: 'c|d', code: true }]]);
  });

  it('表尾无管道伪行剥离为表后文本（spillover）——后续管道行仍入表（修前红：`| 3 | 4 |` 落成段落）', () => {
    const blocks = parseMarkdown('| a | b |\n| --- | --- |\n| 1 | 2 |\nplain text\n| 3 | 4 |\n');
    expect(blocks.map((b) => b.type)).toEqual(['table', 'paragraph']);
    expect((blocks[0] as TableBlock).rows).toEqual([
      [[{ text: '1' }], [{ text: '2' }]],
      [[{ text: '3' }], [{ text: '4' }]],
    ]);
    expect((blocks[1] as ParagraphBlock).lines).toEqual([[{ text: 'plain text' }]]);
    // 单列表不剥伪行（单格行即合法行——Codex column_count > 1 条件）
    expect(parseMarkdown('| a |\n| --- |\n| 1 |\nplain\n').map((b) => b.type)).toEqual(['table']);
    expect((parseMarkdown('| a |\n| --- |\n| 1 |\nplain\n')[0] as TableBlock).rows).toHaveLength(2);
    // 空行 / 块级结构起手终结表体
    expect(parseMarkdown('| a |\n| --- |\n| 1 |\n\nplain\n').map((b) => b.type)).toEqual(['table', 'paragraph']);
    expect(parseMarkdown('| a |\n| --- |\n| 1 |\n# h\n').map((b) => b.type)).toEqual(['table', 'heading']);
  });

  it('引用内围栏解包（剥 > 前缀后预扫）：> ```md 表格 → 引用内表格；引用内多列表伪行同剥离', () => {
    // 定稿路径（MarkdownDoc.of——eofClosed，文末闭栏同解包；parseMarkdown 缺省 = 流式语义维持④）
    const [quote] = MarkdownDoc.of('> ```md\n> | a |\n> | --- |\n> | 1 |\n> ```').blocks as [
      Extract<MarkdownBlock, { type: 'quote' }>,
    ];
    expect(quote.children.map((b) => b.type)).toEqual(['table']);
    expect(lines('> ```md\n> | a |\n> | --- |\n> | 1 |\n> ```', 20)).toEqual(['>  a', '> ━━━━━', '>  1']);
    const [spill] = parseMarkdown('> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n> plain\n') as [
      Extract<MarkdownBlock, { type: 'quote' }>,
    ];
    expect(spill.children.map((b) => b.type)).toEqual(['table', 'paragraph']);
  });

  it('流式：表格回持跨 spillover 尾——伪行与后续管道行到达不入稳定面、不改写已冻行；空行终结后全量升格', () => {
    const s = new StreamingMarkdown();
    const head = '| a | b |\n| --- | --- |\n| 1 | 2 |\n';
    s.update(head);
    expect(s.stableLineCount(40)).toBe(0);
    s.update(`${head}plain\n`); // 伪行到达：仍回持（GFM 表体未终结）
    expect(s.stableLineCount(40)).toBe(0);
    s.update(`${head}plain\n| 3 | 4 |\n`); // 后续管道行入表、伪行出表——仍回持
    expect(s.stableLineCount(40)).toBe(0);
    expect(plainRows(s, 40)).toEqual([' a    b', '━━━━━━━━━━', ' 1    2', '──────────', ' 3    4', '', 'plain']);
    s.update(`${head}plain\n| 3 | 4 |\n\n`); // 空行终结表体 → 全量升格
    expect(s.stableLineCount(40)).toBe(s.measure(40));
    expect(plainRows(MarkdownDoc.of(`${head}plain\n| 3 | 4 |\n\n`), 40)).toEqual(plainRows(s, 40));
  });
});

describe('R103 表格布局层（列类型优先收缩律 + 键值记录形 + 零丢列；Codex markdown_render.rs:1542-1600 / table_key_value.rs）', () => {
  /** 单块渲染 → 文本行 */
  const grid = (text: string, width: number, theme = DEFAULT_THEME): string[] =>
    blockRows(parseMarkdown(text)[0]!, width, theme).map((row) =>
      row
        .map((cell) => cell.grapheme)
        .join('')
        .trimEnd(),
    );

  it('路径列 + 短描述两列表 w=50：TokenHeavy 列先让、描述列保全不折（修前红：等分帽 23 把描述列折成两行）', () => {
    const md =
      '| File | Description |\n| --- | --- |\n| /Users/example/code/codex/codex-rs/core/src/next_prompt_suggestion.rs | Sampling workflow checks |\n';
    const rows = grid(md, 50);
    expect(rows[0]).toContain('Description');
    expect(rows[1]).toContain('━━'); // 表形保持
    // 描述列整句同行不折：含 Sampling 的行即含 checks
    const described = rows.filter((row) => row.includes('Sampling'));
    expect(described).toHaveLength(1);
    expect(described[0]).toContain('Sampling workflow checks');
    expect(described[0]).toContain('/Users/example/code/'); // 首数据行：路径列折行、描述列同行
  });

  it('宽 76 四列散文表退化记录形——Codex 金样 table_renders_records_when_multiple_prose_columns_are_starved 逐字符对拍（前导空格、无冒号、续行 13 空格、记录间 ─ 线）', () => {
    const md = [
      '| Issue | Activity | Complexity | Why start |',
      '| --- | ---: | ---: | --- |',
      '| [#24485: newline shortcut fails in PyCharm terminal on Windows](https://github.com/openai/codex/issues/24485) | `+1` 0, substantive comments 0 | Low | New, deterministic regression range; localized composer/keymap path. |',
      '| [#23926: Vim composer `e` stalls at word end](https://github.com/openai/codex/issues/23926) | `+1` 0, comments 0 | Low | Standing best quick win; deterministic motion bug. |',
      '| [#23651: Zellij scrollback misses Codex transcript over SSH](https://github.com/openai/codex/issues/23651) | `+1` 3, human comments 2 | Medium | Clear regression and strong scrollback evidence. |',
      '| [#23740: raw ANSI/control sequences in Windows Terminal](https://github.com/openai/codex/issues/23740) | `+1` 7, human comments 7 | Medium | Highest activity; established Windows rendering regression family. |',
      '| [#24527: typing lag increases with session length](https://github.com/openai/codex/issues/24527) | `+1` 0, substantive comments 0 | Medium | New TUI-visible performance report; needs profiling before implementation. |',
      '',
    ].join('\n');
    // 链接目标外显档（WithDestination——R105）：Codex 快照在「目标可见」策略下产出 `label (url)`
    const doc = MarkdownDoc.of(md, DEFAULT_THEME, 0, { linkDisplay: 'with-destination' });
    const rows = plainRows(doc, 76);
    // 金样行（Codex .snap 原文）
    const expected = [
      ' Issue       #24485: newline shortcut fails in PyCharm terminal on Windows',
      '             (https://github.com/openai/codex/issues/24485)',
      ' Activity    +1 0, substantive comments 0',
      ' Complexity  Low',
      ' Why start   New, deterministic regression range; localized composer/keymap',
      '             path.',
      '─'.repeat(76),
      ' Issue       #23926: Vim composer e stalls at word end',
      '             (https://github.com/openai/codex/issues/23926)', // 金样原行 `(https://github.com/` / `openai/…`——Codex textwrap 把超宽 URL 词切到行满；berry URL 感知折行保 token 整体换行（engine wrap-words，差异登记）
      ' Activity    +1 0, comments 0',
      ' Complexity  Low',
      ' Why start   Standing best quick win; deterministic motion bug.',
      '─'.repeat(76),
      ' Issue       #23651: Zellij scrollback misses Codex transcript over SSH',
      '             (https://github.com/openai/codex/issues/23651)',
      ' Activity    +1 3, human comments 2',
      ' Complexity  Medium',
      ' Why start   Clear regression and strong scrollback evidence.',
      '─'.repeat(76),
      ' Issue       #23740: raw ANSI/control sequences in Windows Terminal',
      '             (https://github.com/openai/codex/issues/23740)',
      ' Activity    +1 7, human comments 7',
      ' Complexity  Medium',
      ' Why start   Highest activity; established Windows rendering regression',
      '             family.',
      '─'.repeat(76),
      ' Issue       #24527: typing lag increases with session length',
      '             (https://github.com/openai/codex/issues/24527)', // 同上——URL 词不切（金样 `(https://` / `github.com/…`）
      ' Activity    +1 0, substantive comments 0',
      ' Complexity  Medium',
      ' Why start   New TUI-visible performance report; needs profiling before',
      '             implementation.',
    ];
    expect(rows).toEqual(expected);
  });

  it('宽 40 单碎片不退化（Codex 金样 table_keeps_grid_when_only_one_compact_record_fragments）：表形保持、零丢列', () => {
    const md =
      '| Key | Date | State |\n| --- | --- | --- |\n| short | 2025-01-01 | Ready |\n| verylongidentifier | 2025-02-02 | Ready |\n| final | 2025-03-03 | Done |\n';
    const rows = grid(md, 40);
    expect(rows.join('\n')).toContain('━━'); // 表形保持（少数碎片行是噪音不整表陪葬）
    expect(rows.join('\n')).toContain('verylongidentifier'); // 超宽 token 在列内保全（Compact 列地板 = token 宽）
    expect(rows.filter((r) => r.includes('─')).length).toBeGreaterThanOrEqual(2); // 行间轻线
    expect(rows.at(-1)).toContain('final');
  });

  it('列宽算不出（<3/列）且有数据行 → 记录形零丢列；仅表头 → 原始管道行（修前红：丢列 + 截断指路行）', () => {
    // 10 列 @20：可用预算 0 < 30 → 记录形（全 Compact 对齐档），无 `|` / `━`
    const ten =
      '| c1 | c2 | c3 | c4 | c5 | c6 | c7 | c8 | c9 | c10 |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n| 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |\n';
    const records = grid(ten, 20);
    expect(records[0]).toBe(' c1   1');
    expect(records.at(-1)).toBe(' c10  10'); // 零丢列——第 10 列在场
    expect(records.join('\n')).not.toMatch(/[|━]/);
    // 仅表头 @20：原始管道行 + 对齐定界行
    const headerOnly = '| a | b | c | d | e |\n| :- | -: | :-: | - | - |\n';
    expect(grid(headerOnly, 20)).toEqual(['| a | b | c | d | e |', '|:---|---:|:---:|---|---|']);
    // 5 列有数据行 @20（旧形：4 列 + 指路行）→ 记录形、零丢列、零指路
    const five = '| a | b | c | d | e |\n| - | - | - | - | - |\n| 1 | 2 | 3 | 4 | 5 |';
    expect(grid(five, 20)).toEqual([' a  1', ' b  2', ' c  3', ' d  4', ' e  5']);
    // 宽屏零收缩：表形全列在场
    expect(grid(five, 40)).toEqual([' a    b    c    d    e', '━━━━━━━━━━━━━━━━━━━━━━━━━', ' 1    2    3    4    5']);
  });

  it('「列更多」指路行字样全仓产码零命中（丢列指路机制退役锁——src/ 全树非测试 .ts）', () => {
    const srcRoot = fileURLToPath(new URL('../../../', import.meta.url)); // src/channels/tui/markdown/ → src/
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(path));
        else if (entry.isFile() && path.endsWith('.ts') && !path.endsWith('.test.ts')) out.push(path);
      }
      return out;
    };
    const files = walk(srcRoot);
    expect(files.length).toBeGreaterThan(100); // 防伪绿：扫描面确实覆盖产码树
    for (const path of files) expect(readFileSync(path, 'utf8'), path.slice(srcRoot.length)).not.toContain('列更多');
  });

  it('记录形细则：去冒号、前导 1 空格、续行缩进对齐值列、最小值宽 12｜24 随列类型（对齐档 / 堆叠档判据）', () => {
    // 全 Compact 两列（token 19 < 20 非长 token）@20：两行皆碎片 → 记录形；对齐档 1+1+2+12 = 16 ≤ 20
    const compact = '| k | v |\n| --- | --- |\n| abcdefghijklmnopqrs | xyz |\n| abcdefghijklmnopqrs | xyz |';
    expect(grid(compact, 20)).toEqual([
      ' k  abcdefghijklmnop', // 前导 1 空格 + label 补齐 labelWidth(1) + 2 空格 + 值首行；无冒号
      '    qrs', // 续行缩进 = 1 + labelWidth + 2 = 4 对齐值列
      ' v  xyz',
      '────────────────────', // 记录间 ─ 细线随宽
      ' k  abcdefghijklmnop',
      '    qrs',
      ' v  xyz',
    ]);
    // 含 Narrative 列（4 词格）：最小值宽 24 → 1+1+2+24 = 28 > 16 堆叠档（label 行缩进 1 + 值行缩进 2）
    const narrative = '| k | v |\n| --- | --- |\n| abcdefghijklmnopqrs | a b c d |\n| abcdefghijklmnopqrs | a b c d |';
    expect(grid(narrative, 16)).toEqual([
      ' k',
      '  abcdefghijklmn',
      '  opqrs',
      ' v',
      '  a b c d',
      '────────────────',
      ' k',
      '  abcdefghijklmn',
      '  opqrs',
      ' v',
      '  a b c d',
    ]);
    // 同表放宽到 30：列宽算得下且无碎片 → 表形回归（记录形是窄宽退化形非常驻）
    expect(grid(narrative, 30)[1]).toContain('━━');
    // Codex 金样 table_renders_key_value_records_when_compact_fragmentation_is_systemic 输入（@17）→ 堆叠记录形
    const systemic =
      '| Key | Notes |\n| --- | --- |\n| firstlongid | A readable explanatory sentence for this row. |\n| secondlongid | Another readable explanatory sentence for this row. |\n| short | A final readable explanatory sentence for this row. |\n';
    const rows = grid(systemic, 17);
    expect(rows[0]).toBe(' Key');
    expect(rows[1]).toBe('  firstlongid');
    expect(rows[2]).toBe(' Notes');
    expect(rows).toContain('─'.repeat(17));
    expect(rows.join('\n')).not.toContain('━');
  });
});

/* ---------------- 首轮独立冷读清偿（甲路：F-1 / F-2 / S-1 / S-5a） ---------------- */

/**
 * 逐字符到达的流式帧序探针（R33 行级稳定——已冻行逐帧比对）：每帧取
 * `rowsFor(width)` 前 `stableLineCount(width)` 行与前帧冻结面逐行比对，计改写次数。
 */
function streamFrames(
  text: string,
  width = 40,
  startColumn = 0,
): { rewrites: number; rows: string[]; stableAtCommitted: number[] } {
  const s = new StreamingMarkdown(DEFAULT_THEME, startColumn);
  let frozen: string[] = [];
  let rewrites = 0;
  const stableAtCommitted: number[] = [];
  for (let k = 1; k <= text.length; k++) {
    s.update(text.slice(0, k));
    const rows = plainRows(s, width);
    const stable = s.stableLineCount(width);
    for (let r = 0; r < Math.min(stable, frozen.length); r++) if (rows[r] !== frozen[r]) rewrites++;
    if (text[k - 1] === '\n') stableAtCommitted.push(stable);
    frozen = rows.slice(0, stable);
  }
  return { rewrites, rows: plainRows(s, width), stableAtCommitted };
}

describe('首轮独立冷读清偿——甲路（07 篇 L211 落码注①②：反斜杠硬换行 / 回持扫描侧引用判据同律）', () => {
  it('F-1 缩进空引用帧序零改写：`  >` 行按引用判（回持扫描侧与 blocks.ts 同律——1/2/3/4 空格缩进）；终态与定稿同行集', () => {
    // 守卫在场：缩进空引用占位行的回持起点 = 0（修前 null——列首判致空引用守卫失效）
    expect(scanCommittedHoldback('  >\n').holdbackLine).toBe(0);
    // 4 空格缩进同归引用（去列首限制——前缀剥除不限 ≤3 空格，与 blocks.ts 同律）
    expect(scanCommittedHoldback('    >\n').holdbackLine).toBe(0);
    for (const indent of [' ', '  ', '   ', '    ']) {
      const text = `${indent}>\n${indent}> text\n`;
      const frames = streamFrames(text);
      expect(frames.rewrites, JSON.stringify(indent)).toBe(0); // 修前红：帧 13 冻行 0 `> ` → `> text`
      expect(frames.rows).toEqual(lines(text));
    }
    // 列首形既有锁不翻
    expect(streamFrames('>\n> text\n').rewrites).toBe(0);
    expect(scanCommittedHoldback('>\n').holdbackLine).toBe(0);
  });

  it('F-1 缩进引用内 md 围栏回持在场：换行帧 stableLineCount 恒 0 且与列首形逐帧同值；含闭栏全序列零改写', () => {
    const indented = '  > ```md\n  > | a |\n  > | --- |\n';
    const columnFirst = '> ```md\n> | a |\n> | --- |\n';
    const a = streamFrames(indented);
    const b = streamFrames(columnFirst);
    // 三个已提交帧（开栏 / 表头 / 定界）稳定面恒 0——表格回持自围栏开行起（修前红：表头帧 stable = 1）
    expect(a.stableAtCommitted).toEqual([0, 0, 0]);
    expect(a.stableAtCommitted).toEqual(b.stableAtCommitted);
    // 带闭栏的完整帧序（闭栏行非引用——离开引用块释放旧表格回持、开新顶层围栏）：零改写
    expect(streamFrames(`${indented}\`\`\`\n`).rewrites).toBe(0); // 修前红：缩进形改写 1 次
    expect(streamFrames(`${columnFirst}\`\`\`\n`).rewrites).toBe(0);
  });

  it('F-2 反斜杠硬换行标记不入呈现面：行尾未被转义的反斜杠收行时剥除；`\\\\` 转义对不动；反斜杠后随空白再换行 = 字面留', () => {
    expect(lines('foo\\\nbar')).toEqual(['foo', 'bar']); // 修前红：`['foo\\', 'bar']`
    expect(lines('foo\\\\\nbar')).toEqual(['foo\\', 'bar']); // 转义对：行尾是转义后的字面反斜杠
    expect(lines('foo\\ \nbar')).toEqual(['foo\\', 'bar']); // 反斜杠后随空白再换行：非硬换行（CommonMark）、字面留
    expect(lines('foo\\\\\\\nbar')).toEqual(['foo\\', 'bar']); // 三反斜杠 = 转义对 + 硬换行标记
    // setext 标题同在收行位剥除
    expect(lines('foo\\\nbar\n---')).toEqual(['## foo', '   bar']); // 修前红：`['## foo\\', '   bar']`
    expect(parseMarkdown('foo\\\nbar\n---')).toEqual([{ type: 'heading', level: 2, spans: [{ text: 'foo\nbar' }] }]);
    // ATX 标题 / 引用续行外的单行位不是段落收行位：末反斜杠字面
    expect(lines('# foo\\')).toEqual(['# foo\\']);
    expect(lines('`x\\`')).toEqual(['x\\']);
    // 流式帧序同形零改写（标记到达帧不翻已冻行——预览与冻结面同剥）
    expect(streamFrames('foo\\\nbar\n').rewrites).toBe(0);
    expect(streamFrames('foo\\\\\nbar\n').rewrites).toBe(0);
    expect(streamFrames('foo\\\nbar\n').rows).toEqual(['foo', 'bar']);
    // 引用 / 列表项内段落续行同律（递归子层同一收行位）
    expect(lines('> foo\\\n> bar')).toEqual(['> foo', '> bar']); // 修前红：`['> foo\\', '> bar']`
    expect(lines('- foo\\\n  bar')).toEqual(['• foo', '  bar']); // 修前红：`['• foo\\', '  bar']`
  });

  it('S-1 单元格 `\\\\|`（转义对 + 竖线）：竖线仍是列界——转义对跳两字符，与 hasUnescapedPipe / Codex split_unescaped_pipe 同律', () => {
    // 修前红：表头格 `[[{ text: 'x | y' }], []]`（转义对被当 `\|` 字面竖线吞列界）
    const [table] = parseMarkdown('| x \\\\| y |\n| --- | --- |\n| a \\\\| b |') as [TableBlock];
    expect(table.header).toEqual([[{ text: 'x \\' }], [{ text: 'y' }]]); // 转义对经行内解析还原为字面反斜杠
    expect(table.rows[0]).toEqual([[{ text: 'a \\' }], [{ text: 'b' }]]);
    // `\|` 单转义既有律不翻
    const [escaped] = parseMarkdown('| x \\| y | z |\n| --- | --- |') as [TableBlock];
    expect(escaped.header).toEqual([[{ text: 'x | y' }], [{ text: 'z' }]]);
  });

  it('S-5(a) 列表项内围栏零行帧：`- ``` ` 开栏行不冻结（守卫下沉）——首行代码到达后并入标记行不改写已冻行', () => {
    // 修前红：开栏帧 `• ` 已冻结（stable = 1），首行代码到达后改写为 `• code`（任务项 / 引用内列表项同形）
    for (const text of [
      '- ```\n  code\n  ```\n',
      '- ```js\n  a\n  b\n  ```\n',
      '1. ```\n   x\n   ```\n',
      '- [ ] ```\n  code\n  ```\n',
      '> - ```\n>   code\n>   ```\n',
    ]) {
      const frames = streamFrames(text);
      expect(frames.rewrites, JSON.stringify(text)).toBe(0);
      expect(frames.rows, JSON.stringify(text)).toEqual(lines(text));
    }
    // 开栏帧稳定面为 0、首行代码到达后升格
    const s = new StreamingMarkdown();
    s.update('- ```\n');
    expect(s.stableLineCount(40)).toBe(0); // 修前红：1
    expect(plainRows(s, 40)).toEqual(['•']); // 行集照常出独占标记行（plainRows 去尾空白）——只是不入稳定面
    s.update('- ```\n  code\n');
    expect(s.stableLineCount(40)).toBe(1);
    expect(plainRows(s, 40)).toEqual(['• code']);
    // 顶层围栏既有守卫不翻
    expect(streamFrames('```\ncode\n```\n').rewrites).toBe(0);
  });
});

/* ---------------- 二轮窄审甲路清偿（N-1 / N-3 / N-4 / N-6） ---------------- */

describe('二轮窄审甲路清偿——列表项内围栏回持追踪 / 顺手对齐补锁 / 表头判据单源', () => {
  it('N-1(a) 扫描态：列表项内围栏闭栏后恢复 outside，后续表格 / 空引用 / 裸标记 / 可变围栏守卫全部生效', () => {
    const closed = '- ```\n  code\n  ```\n';
    // 闭栏后不再残留 activeFence（修前红：闭栏行被误判为顶层新开栏 openLine: 2）
    const base = scanCommittedHoldback(closed);
    expect(base.activeFence).toBeNull();
    expect(base.fenceContext).toBe('outside');
    expect(base.holdbackLine).toBeNull();

    // 后续表头候选行 → pending-header（修前红：tableState='none', holdbackLine=null）
    const afterTable = scanCommittedHoldback(`${closed}| a | b |\n`);
    expect(afterTable.tableState).toBe('pending-header');
    expect(afterTable.holdbackLine).toBe(3);

    // 后续空引用 → 空引用守卫锚到行 3（修前红：holdbackLine=null）
    expect(scanCommittedHoldback(`${closed}>\n`).holdbackLine).toBe(3);

    // 后续裸列表标记行 → 回持形④锚到行 3（修前红：holdbackLine=null）
    expect(scanCommittedHoldback(`${closed}-\n`).holdbackLine).toBe(3);

    // 后续可变围栏 mermaid → 回持形②锚到行 3（修前红：holdbackLine=null）
    const afterMermaid = scanCommittedHoldback(`${closed}\`\`\`mermaid\n`);
    expect(afterMermaid.fenceContext).toBe('mermaid');
    expect(afterMermaid.holdbackLine).toBe(3);
  });

  it('N-1(a) 帧序失明电池：列表内代码块后接表格 / 空引用 / 裸标记 / 引用内 / 嵌套 / ~~~ / 有序 4 空格 / 0 缩进闭栏 / 隔段 / 任务项 / 同行嵌套（N-5）零改写', () => {
    const cases: readonly (readonly [string, string])[] = [
      ['顶层列表代码块+表格', '- ```\n  code\n  ```\n| a | b |\n| --- | --- |\n| 1 | 2 |\n| longer | 2 |\n'],
      ['表头帧单形', '- ```\n  code\n  ```\n| a | b |\n| --- | --- |\n'],
      ['后接空引用', '- ```\n  code\n  ```\n>\n> text\n'],
      ['后接裸标记', '- ```\n  code\n  ```\n-\n  item\n'],
      [
        '引用内列表代码块+表格',
        '> - ```\n>   code\n>   ```\n> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n> | longer | 2 |\n',
      ],
      [
        '嵌套列表代码块+表格',
        '- parent\n  - ```\n    code\n    ```\n| a | b |\n| --- | --- |\n| 1 | 2 |\n| longer | 2 |\n',
      ],
      ['~~~围栏+表格', '- ~~~\n  code\n  ~~~\n| a | b |\n| --- | --- |\n| 1 | 2 |\n| longer | 2 |\n'],
      ['有序4空格体+表格', '10. ```\n    code\n    ```\n| a | b |\n| --- | --- |\n| 1 | 2 |\n| longer | 2 |\n'],
      ['0缩进顶层形闭栏+表格', '- ```\n  code\n```\n| a | b |\n| --- | --- |\n| 1 | 2 |\n| longer | 2 |\n'],
      [
        '隔两段段落后再接表格',
        '- ```\n  code\n  ```\n\npara 1\n\npara 2\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n| longer | 2 |\n',
      ],
      ['任务项代码块+表格', '- [ ] ```\n  code\n  ```\n| a | b |\n| --- | --- |\n| 1 | 2 |\n| longer | 2 |\n'],
      ['同行嵌套自身（N-5）', '- - ```\n    code\n    ```\n'],
      ['同行嵌套+表格（N-5）', '- - ```\n    code\n    ```\n| a | b |\n| --- | --- |\n| 1 | 2 |\n| longer | 2 |\n'],
    ];
    for (const [label, text] of cases) {
      const frames = streamFrames(text);
      expect(frames.rewrites, label).toBe(0);
      expect(frames.rows, label).toEqual(lines(text));
    }
  });

  it('N-1(b) 列表项内 md 围栏含表：表格回持锚到围栏开行，闭栏后条件④翻转零改写（顶层 / 引用内 / ~~~md / 带数据行 / 闭栏后续行 / 空行续项 / 同行嵌套）', () => {
    // 扫描态：开栏帧、表头帧、定界帧、闭栏帧回持起点均锚到行 0（围栏开行）
    expect(scanCommittedHoldback('- ```md\n').holdbackLine).toBe(0);
    expect(scanCommittedHoldback('- ```md\n  | a |\n').holdbackLine).toBe(0);
    expect(scanCommittedHoldback('- ```md\n  | a |\n  | --- |\n').holdbackLine).toBe(0);
    expect(scanCommittedHoldback('- ```md\n  | a |\n  | --- |\n  ```\n').holdbackLine).toBe(0);
    // md 围栏内仅含竖线行无定界行：闭栏后清 pendingHeaderLine，不卡死回持
    const noSep = scanCommittedHoldback('- ```md\n  foo | bar\n  ```\n');
    expect(noSep.tableState).toBe('none');
    expect(noSep.holdbackLine).toBeNull();

    const cases: readonly (readonly [string, string])[] = [
      ['顶层列表项md围栏表+续行', '- ```md\n  | a |\n  | --- |\n  ```\n  after\n'],
      ['带数据行+续行', '- ```md\n  | a |\n  | --- |\n  | 1 |\n  ```\n  after\n'],
      ['~~~md+续行', '- ~~~md\n  | a |\n  | --- |\n  ~~~\n  after\n'],
      ['引用内列表项md围栏表+续行', '> - ```md\n>   | a |\n>   | --- |\n>   ```\n>   after\n'],
      ['闭栏后空行+缩进续行', '- ```md\n  | a |\n  | --- |\n  ```\n\n  after\n'],
      ['闭栏后缩进子项', '- ```md\n  | a |\n  | --- |\n  ```\n  - sub\n'],
      ['闭栏后缩进管道行+空行', '- ```md\n  | a |\n  | --- |\n  ```\n  | 1 |\n\n'],
      ['同行嵌套md围栏表+续行', '- - ```md\n    | a |\n    | --- |\n    ```\n    after\n'],
    ];
    for (const [label, text] of cases) {
      const frames = streamFrames(text);
      expect(frames.rewrites, label).toBe(0);
      expect(frames.rows, label).toEqual(lines(text));
    }
    // 闭栏后遇低缩进顶层行（离开列表项）：零改写且释放回持
    const exited = '- ```md\n  | a |\n  | --- |\n  ```\npara\n';
    expect(streamFrames(exited).rewrites).toBe(0);
    expect(scanCommittedHoldback(exited).holdbackLine).toBeNull();
  });

  it('N-3 stripHardBreakMarker 防御位函数级单测：偶个末尾反斜杠（转义对）原样保留、奇个剥末位、后随空白字面留', () => {
    // 奇偶判在现行 parseInline 规则下渲染中性（N 偶与 N-1 奇均出 ceil(N/2) 个字面反斜杠），
    // 故经 @internal 测试缝直接锁 parseInline 之前的输入串，去奇偶判突变立即打红
    expect(stripHardBreakMarker('foo\\')).toBe('foo');
    expect(stripHardBreakMarker('foo\\\\')).toBe('foo\\\\');
    expect(stripHardBreakMarker('foo\\\\\\')).toBe('foo\\\\');
    expect(stripHardBreakMarker('foo\\\\\\\\')).toBe('foo\\\\\\\\');
    expect(stripHardBreakMarker('foo\\ ')).toBe('foo\\ ');
    expect(stripHardBreakMarker('\\')).toBe('');
  });

  it('N-4 顺手对齐补锁：表后伪行（spillover）剥除行尾反斜杠硬换行标记 + 独行反斜杠渲染空行', () => {
    // 表后伪行（blocks.ts:850）：未转义行尾反斜杠在收行时剥除，后随空白形仍字面留
    const spillBlocks = parseMarkdown('| a | b |\n| --- | --- |\n| 1 | 2 |\nfoo\\\nbar\n');
    expect(spillBlocks.map((b) => b.type)).toEqual(['table', 'paragraph']);
    expect((spillBlocks[1] as ParagraphBlock).lines).toEqual([[{ text: 'foo' }], [{ text: 'bar' }]]);
    const spillTrailSpace = parseMarkdown('| a | b |\n| --- | --- |\n| 1 | 2 |\nfoo\\ \nbar\n');
    expect((spillTrailSpace[1] as ParagraphBlock).lines).toEqual([[{ text: 'foo\\' }], [{ text: 'bar' }]]);

    // 独行反斜杠 `\` 单独成行：剥除标记后为空源行 → 渲染单个空行
    expect(parseMarkdown('\\')).toEqual([{ type: 'paragraph', lines: [[]] }]);
    expect(lines('\\')).toEqual(['']);
    expect(lines('\\\nbar')).toEqual(['', 'bar']);
  });

  it('N-6 表头判据单源：isTableHeaderCandidate 改用 hasUnescapedPipe——仅含转义竖线行不再误入 pending-header 过回持', () => {
    // 修前红：includes('|') 判为表头候选 → tableState='pending-header', holdbackLine=0
    const escapedOnly = scanCommittedHoldback('foo \\| bar\n');
    expect(escapedOnly.tableState).toBe('none');
    expect(escapedOnly.holdbackLine).toBeNull();
    expect(escapedOnly.prevIsHeader).toBe(false);
    // 转义对 + 未转义竖线 `\\|` 仍判表头候选（与 blocks.ts hasUnescapedPipe 同律）
    const doubleEscapePipe = scanCommittedHoldback('foo \\\\| bar\n');
    expect(doubleEscapePipe.tableState).toBe('pending-header');
    expect(doubleEscapePipe.holdbackLine).toBe(0);
  });

  it('R-1 非引用围栏内字面 `> ``` ` 行不提前闭栏：后续表格与空引用回持不失明（Y1 / Y2 / Y3 零改写）', () => {
    const cases: readonly [string, string][] = [
      ['Y1 顶层围栏含 > ``` 后接表格', '```\n> ```\n```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n'],
      ['Y2 顶层围栏含 > ``` 后接空引用', '```\n> ```\n```\n\n>\n> text\n'],
      ['Y3 列表项围栏含   > ``` 后接表格', '- ```\n  > ```\n  ```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n'],
      ['对照：引用开栏的 > ``` 正常闭栏', '> ```\n> code\n> ```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n'],
    ];
    for (const [label, text] of cases) {
      const frames = streamFrames(text);
      expect(frames.rewrites, label).toBe(0); // 修前红：Y1 / Y3 各 28 次改写、Y2 1 次改写
      expect(frames.rows, label).toEqual(lines(text));
    }
  });

  it('R-3 markerWidth 前导缩进累加项锁：缩进列表项 md 围栏表遇低于标记宽的续行即出项释放回持（击杀 M1）', () => {
    // `  - ```md`：前导 2 + 标记 1 + 空格 1 = 4 列；`  out` 缩进 2 < 4 → 出项释放（holdbackLine === null）
    // 突变 M1（去 leadingIndentColumns）使 markerWidth = 2，`  out` 缩进 2 >= 2 误留项内 → holdbackLine = 0 必红
    const indented = '  - ```md\n    | a | b |\n    | --- | --- |\n    | 1 | 2 |\n    ```\n\n  out\n';
    expect(scanCommittedHoldback(indented).holdbackLine).toBeNull();
    expect(streamFrames(indented).rewrites).toBe(0);
    // 缩进 4 列续行仍在项内（对照）
    const stillIn = '  - ```md\n    | a | b |\n    | --- | --- |\n    | 1 | 2 |\n    ```\n    stay\n';
    expect(streamFrames(stillIn).rewrites).toBe(0);
  });

  it('R-5 对抗三形（tab 缩进 / 4 反引号内嵌 / 二层引用）× 起列 0 与 2 流式帧序零改写', () => {
    const cases: readonly [string, string][] = [
      ['tab 缩进列表项 md 围栏表', '-\t```md\n\t| a | b |\n\t| --- | --- |\n\t| 1 | 2 |\n\t```\n'],
      [
        '4 反引号内嵌 3 反引号 + md 表',
        '- ````md\n  ```\n  code\n  ```\n  | a | b |\n  | --- | --- |\n  | 1 | 2 |\n  ````\n',
      ],
      ['二层引用内列表项 md 围栏表', '> > - ```md\n> >   | a | b |\n> >   | --- | --- |\n> >   | 1 | 2 |\n> >   ```\n'],
    ];
    for (const startCol of [0, 2]) {
      for (const [label, text] of cases) {
        const frames = streamFrames(text, 40, startCol);
        expect(frames.rewrites, `${label} @startCol=${startCol}`).toBe(0);
      }
    }
  });
});
