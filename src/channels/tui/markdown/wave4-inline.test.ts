/**
 * Wave 4 渲染泳道 1——Markdown 件行内三条回归锁（R101 / R104 / R105；
 * 07 篇 L211 与 L274 2026-12-03 TUI 对标 Codex 批 3c 规范先行）。
 *
 * - R101：行内标记六类与嵌套（删除线 / 下划线斜体 / 粗斜体 / 样式栈嵌套）；
 * - R104：行内转义、实体解码与方括号配对；
 * - R105：链接呈现族（终端分档、本地目标、裸 URL 判据、括号平衡、自动链接、图片）。
 *
 * Codex 金样与 berry 支持面有差的栏目不逐字抄——差异在各用例注里点名。
 */
import { describe, expect, it } from 'vitest';
import { ansiColor } from '../../engine/index.js';
import { DEFAULT_THEME } from '../theme/index.js';
import { docRowToStyledLine, styledLineToAnsi } from '../backend/ansi-rows.js';
import { detectHyperlinkCarrier, hyperlinkEnvOf } from '../backend/terminal-detection.js';
import { blockEquals, parseMarkdown } from './blocks.js';
import { webHref, type InlineSpan } from './inline.js';
import { MarkdownDoc } from './markdown.js';
import { parseInline } from './inline.js';
import { StreamingMarkdown } from './streaming.js';

/** span 序列 → 拼接纯文本（零丢字锁） */
const plain = (spans: readonly InlineSpan[]): string => spans.map((span) => span.text).join('');

/** 目标外显档上下文（WithDestination——非支持终端 / multiplexer / 非 tty 的呈现档） */
const withDest = { linkDisplay: 'with-destination' as const };

/** 定稿 doc 渲染行集（纯文本行） */
const lines = (
  text: string,
  width = 40,
  context?: { readonly linkDisplay: 'label-only' | 'with-destination'; readonly cwd?: string },
): string[] =>
  (context === undefined ? MarkdownDoc.of(text) : MarkdownDoc.of(text, DEFAULT_THEME, 0, context))
    .rowsFor(width)
    .map((row) =>
      row
        .map((cell) => cell.grapheme)
        .join('')
        .trimEnd(),
    );

/* ---------------- R101：行内标记六类与嵌套 ---------------- */

describe('R101 行内标记六类与嵌套（07 篇 L211 3c 规范先行 ①）', () => {
  it('删除线 `~~x~~` 产 strike 段（修前红：字面）；SGR 9 发射位在场', () => {
    expect(parseInline('a ~~gone~~ b')).toEqual([{ text: 'a ' }, { text: 'gone', strike: true }, { text: ' b' }]);
    const line = docRowToStyledLine(MarkdownDoc.of('a ~~gone~~ b').rowsFor(40)[0]!, 40);
    expect(styledLineToAnsi(line)).toContain('\x1b[9m');
    // 空标记体不产空 span；未闭合退纯文本
    expect(parseInline('a ~~~~ b')).toEqual([{ text: 'a ~~~~ b' }]);
    expect(parseInline('a ~~gone b')).toEqual([{ text: 'a ~~gone b' }]);
    // 非 2 连波浪线字面
    expect(parseInline('a ~x~ b')).toEqual([{ text: 'a ~x~ b' }]);
  });

  it('下划线斜体 `_x_`（翼判据：`snake_case_name` 不触发）', () => {
    expect(parseInline('a _em_ b')).toEqual([{ text: 'a ' }, { text: 'em', italic: true }, { text: ' b' }]);
    expect(parseInline('snake_case_name')).toEqual([{ text: 'snake_case_name' }]);
    // 词内下划线不成对：`_b_c_` 的中位 `_` 两侧皆字母（非翼）→ 外对成 em（CommonMark `a <em>b_c</em> d`）
    expect(parseInline('a _b_c_ d')).toEqual([{ text: 'a ' }, { text: 'b_c', italic: true }, { text: ' d' }]);
    expect(parseInline('__strong__')).toEqual([{ text: 'strong', bold: true }]);
  });

  it('粗斜体 `***x***` 单段 bold+italic；嵌套 `**bold *nested* end**` 样式栈', () => {
    expect(parseInline('***both***')).toEqual([{ text: 'both', bold: true, italic: true }]);
    expect(parseInline('**bold *nested* end**')).toEqual([
      { text: 'bold ', bold: true },
      { text: 'nested', bold: true, italic: true },
      { text: ' end', bold: true },
    ]);
    // Codex strong_emphasis 金样：`**Strong *emphasis***`
    expect(parseInline('**Strong *emphasis***')).toEqual([
      { text: 'Strong ', bold: true },
      { text: 'emphasis', bold: true, italic: true },
    ]);
    // 内层在外：`*em **strong** end*`
    expect(parseInline('*em **strong** end*')).toEqual([
      { text: 'em ', italic: true },
      { text: 'strong', bold: true, italic: true },
      { text: ' end', italic: true },
    ]);
    // 三层嵌套 + 删除线叠加
    expect(parseInline('~~***x***~~')).toEqual([{ text: 'x', bold: true, italic: true, strike: true }]);
  });

  it('既有翼判据维持（坏配对不吞标记——零丢字）+ 空标记体不产空 span + 未闭合退纯文本', () => {
    expect(plain(parseInline('a * b * c'))).toBe('a * b * c');
    expect(parseInline('a * b * c').some((s) => s.italic === true)).toBe(false);
    expect(plain(parseInline('总价 = 单价 * 3 * 数量'))).toBe('总价 = 单价 * 3 * 数量');
    expect(parseInline('****')).toEqual([{ text: '****' }]);
    expect(parseInline('*abc')).toEqual([{ text: '*abc' }]);
    expect(parseInline('**a *b* c')).toEqual([{ text: '**a ' }, { text: 'b', italic: true }, { text: ' c' }]);
    // 规则三（CommonMark rule of 3）：开/闭任一可双向时长度和 3 的倍数不成对——`*a**b` 字面（1+2）；
    // `***a** b*` 两对皆不触规则（各仅单向）→ em(strong(a) b)
    expect(parseInline('*a**b')).toEqual([{ text: '*a**b' }]);
    expect(parseInline('***a** b*')).toEqual([
      { text: 'a', bold: true, italic: true },
      { text: ' b', italic: true },
    ]);
    expect(parseInline('**a*b**c*')).toEqual([{ text: 'a*b', bold: true }, { text: 'c*' }]); // 配对间的孤立定界符随之出栈
    expect(parseInline('***a*')).toEqual([{ text: '**' }, { text: 'a', italic: true }]);
    expect(parseInline('*foo**bar**baz*')).toEqual([
      { text: 'foo', italic: true },
      { text: 'bar', bold: true, italic: true },
      { text: 'baz', italic: true },
    ]);
  });

  it('blockEquals / spanEquals 含 strike 位（流式缓存承接判据）', () => {
    const a = parseMarkdown('~~a~~')[0]!;
    expect(blockEquals(a, parseMarkdown('~~a~~')[0]!)).toBe(true);
    expect(blockEquals(a, parseMarkdown('*a*')[0]!)).toBe(false);
  });
});

/* ---------------- R104：行内转义、实体解码与方括号配对 ---------------- */

describe('R104 行内转义、实体解码与方括号配对（07 篇 L211 3c 规范先行 ③）', () => {
  it('① 反斜杠转义 ASCII 标点：被转义字符作 plain、不触发标记、反斜杠不显（修前红：plain `\\` + italic）', () => {
    expect(parseInline('\\*literal\\*')).toEqual([{ text: '*literal*' }]);
    expect(parseInline('\\_x\\_')).toEqual([{ text: '_x_' }]);
    expect(parseInline('\\`code\\`')).toEqual([{ text: '`code`' }]);
    expect(parseInline('\\[x\\](y)')).toEqual([{ text: '[x](y)' }]);
    expect(parseInline('a\\-b')).toEqual([{ text: 'a-b' }]);
    // 非标点不转义；code span 内反斜杠字面
    expect(parseInline('a\\b')).toEqual([{ text: 'a\\b' }]);
    expect(parseInline('`\\*`')).toEqual([{ text: '\\*', code: true }]);
    // 标题 / 表格单元格同解析（parseInline 全调用位）
    expect(parseMarkdown('# \\# not heading')[0]).toMatchObject({
      type: 'heading',
      spans: [{ text: '# not heading' }],
    });
  });

  it('② 实体解码：具名 amp／lt／gt／quot／apos／nbsp + `&#NN;`／`&#xHH;`；code span 内不解码', () => {
    expect(parseInline('&amp; &lt; &gt; &quot; &apos;')).toEqual([{ text: '& < > " \'' }]);
    expect(parseInline('a&nbsp;b')).toEqual([{ text: 'a b' }]);
    expect(parseInline('&#39;&#x27;&#65;&#x41;')).toEqual([{ text: "''AA" }]);
    expect(parseInline('`a &amp; b`')).toEqual([{ text: 'a &amp; b', code: true }]);
    // 未闭合 / 非白名单具名实体字面
    expect(parseInline('&bogus &amp x&amp;')).toEqual([{ text: '&bogus &amp x&' }]);
    // 实体产星号不作定界符（pulldown-cmark 同律）
    expect(parseInline('&#42;a&#42;')).toEqual([{ text: '*a*' }]);
    // 裸 URL 内实体解码随链（Codex merged_text_events_preserve_entity_decoding）
    expect(parseInline('https://example.com/a&amp;b~c')).toEqual([
      { text: 'https://example.com/a&b~c', href: 'https://example.com/a&b~c', underline: true },
    ]);
  });

  it('③ 方括号配对：先找 `](`、向前取最近未配对 `[`——`[^1]`／`[1]` 字面留文且不劫持同段真链接', () => {
    expect(parseInline('here[^1] and [docs](https://x.y)')).toEqual([
      { text: 'here[^1] and ' },
      { text: 'docs', underline: true, href: 'https://x.y' },
    ]);
    expect(parseInline('see [1] then [ref](https://e.com)')).toEqual([
      { text: 'see [1] then ' },
      { text: 'ref', underline: true, href: 'https://e.com' },
    ]);
    // 嵌套方括号的 label：配对取最外层
    expect(parseInline('[a [b] c](https://e.com)')).toEqual([
      { text: 'a [b] c', underline: true, href: 'https://e.com' },
    ]);
  });
});

/* ---------------- R105：链接呈现族 ---------------- */

describe('R105 链接呈现族（07 篇 L274 3c 规范先行）', () => {
  it('括号平衡定位 + 剥 title：`[t](url "title")` href 无 title；`[x](…/Foo_(bar))` href 完整（修前红：截 `Foo_(bar`）', () => {
    expect(parseInline('[t](https://e.com "title")')).toEqual([{ text: 't', underline: true, href: 'https://e.com' }]);
    expect(parseInline("[t](https://e.com '单引号')")).toEqual([{ text: 't', underline: true, href: 'https://e.com' }]);
    expect(parseInline('[x](https://e.org/wiki/Foo_(bar))')).toEqual([
      { text: 'x', underline: true, href: 'https://e.org/wiki/Foo_(bar)' },
    ]);
  });

  it('终端分档：LabelOnly 仅 label underline；WithDestination label underline + ` (url)` link 样式（Codex 金样 label_only_and_fallback_presentations）', () => {
    const md =
      'plain [plain](https://example.com) `code` [`code`](https://example.com)\n\n| Resource |\n| --- |\n| [docs](https://example.com/docs) |';
    expect(lines(md, 40)).toEqual(['plain plain code code', '', ' Resource', '━━━━━━━━━━', ' docs']);
    expect(lines(md, 40, withDest)).toEqual([
      'plain plain (https://example.com) code',
      'code (https://example.com)',
      '',
      ' Resource',
      '━'.repeat(33),
      ' docs (https://example.com/docs)',
    ]);
    // 目标段样式 = link 键（underline）；括号 plain
    const row = MarkdownDoc.of('[t](https://e.com)', DEFAULT_THEME, 0, withDest).rowsFor(60)[0]!;
    const text = row.map((cell) => cell.grapheme).join('');
    expect(text).toBe('t (https://e.com)');
    expect(row[0]!.style?.underline).toBe(true);
    expect(row[0]!.href).toBe('https://e.com');
    expect(row[2]!.style).toBeUndefined(); // '('
    expect(row[3]!.style?.underline).toBe(true); // 目标段 underline
    expect(row[3]!.href).toBe('https://e.com');
    expect(row.at(-1)!.style).toBeUndefined(); // ')'
    // OSC-8：label 与目标段同发
    const ansi = styledLineToAnsi(docRowToStyledLine(row, 60));
    expect(ansi).toContain('\x1b]8;;https://e.com\x1b\\');
  });

  it('非 web scheme：label 不 underline + 后缀 ` (dest)`（翻旧「underline 无 href」形）', () => {
    // label 与后缀括号同为 plain——相邻同属性段并段（文本面 `m (mailto:a@b.c)`）
    expect(parseInline('[m](mailto:a@b.c)')).toEqual([
      { text: 'm (' },
      { text: 'mailto:a@b.c', underline: true },
      { text: ')' },
    ]);
    expect(parseInline('[m](mailto:a@b.c)', undefined, undefined, withDest)).toEqual(parseInline('[m](mailto:a@b.c)'));
    expect(lines('[邮件](mailto:a@b.c)')).toEqual(['邮件 (mailto:a@b.c)']);
  });

  it('本地路径目标：label 无样式无 href + ` (` + 相对化目标 + `)` code 样式；字节面无 OSC 8', () => {
    expect(parseInline('[l](./src/lib.rs)', undefined, undefined, { linkDisplay: 'label-only', cwd: '/w' })).toEqual([
      { text: 'l (' },
      { text: 'src/lib.rs', code: true },
      { text: ')' },
    ]);
    // 绝对路径相对化到 cwd；`#L12C3` → `:12:3`；`~/` 与 `../` 保持
    const local = (dest: string): InlineSpan[] =>
      parseInline(`[a](${dest})`, undefined, undefined, { linkDisplay: 'label-only', cwd: '/w' }).slice(1, 2);
    expect(local('/w/src/x.ts')).toEqual([{ text: 'src/x.ts', code: true }]);
    expect(local('/w/src/x.ts#L12C3')).toEqual([{ text: 'src/x.ts:12:3', code: true }]);
    expect(local('/w/src/x.ts:12:3')).toEqual([{ text: 'src/x.ts:12:3', code: true }]); // 冒号位置形同显
    expect(local('/other/y.ts')).toEqual([{ text: '/other/y.ts', code: true }]);
    expect(local('~/dir/y.ts')).toEqual([{ text: '~/dir/y.ts', code: true }]);
    expect(local('file:///w/src/z.ts')).toEqual([{ text: 'src/z.ts', code: true }]);
    expect(local('../ sibling/a%20b.ts'.replace(' ', ''))).toEqual([{ text: '../sibling/a b.ts', code: true }]); // 百分号解码
    const row = MarkdownDoc.of('[l](./src/lib.rs)', DEFAULT_THEME, 0, { linkDisplay: 'label-only', cwd: '/w' }).rowsFor(
      60,
    )[0]!;
    expect(row.map((cell) => cell.grapheme).join('')).toBe('l (src/lib.rs)');
    expect(row.every((cell) => cell.href === undefined)).toBe(true);
    expect(styledLineToAnsi(docRowToStyledLine(row, 60))).not.toContain('\x1b]8;;');
    // 空 label 的本地链接：只出目标
    expect(lines('[](./lib.rs)', 40, { linkDisplay: 'label-only', cwd: '/w' })).toEqual(['lib.rs']);
  });

  it('自动链接 `<url>` 剥尖括号成链；空 label 携 url；图片 `![alt](url)` 只出 alt', () => {
    expect(parseInline('<https://x.dev/a>')).toEqual([
      { text: 'https://x.dev/a', underline: true, href: 'https://x.dev/a' },
    ]);
    expect(lines('see <https://x.dev/a> end')).toEqual(['see https://x.dev/a end']);
    expect(lines('<https://x.dev/a>', 40, withDest)).toEqual(['https://x.dev/a (https://x.dev/a)']);
    // 空 label 携 url（Codex pop_link `!has_visible_label` 律——两档皆以 ` (url)` 形显目标）
    expect(parseInline('[](https://e.com)')).toEqual([
      { text: ' (' },
      { text: 'https://e.com', underline: true, href: 'https://e.com' },
      { text: ')' },
    ]);
    expect(parseInline('[](https://e.com)', undefined, undefined, withDest)).toEqual(parseInline('[](https://e.com)'));
    expect(parseInline('![alt](https://e.com/u.png)')).toEqual([{ text: 'alt' }]);
    expect(lines('![alt](u) after')).toEqual(['alt after']);
    expect(lines('![**alt**](u)', 40, withDest)).toEqual(['alt']); // 目标外显档下图片同样只出 alt
    // 非链接形的尖括号字面
    expect(parseInline('a <b> c')).toEqual([{ text: 'a <b> c' }]);
  });

  it('裸 URL：子段 underline 位真、code 段内不注（翻旧「行内 code 段照注」）', () => {
    expect(parseInline('见 https://example.com/a. 后续')).toEqual([
      { text: '见 ' },
      { text: 'https://example.com/a', href: 'https://example.com/a', underline: true },
      { text: '. 后续' },
    ]);
    expect(parseInline('`https://a.com`')).toEqual([{ text: 'https://a.com', code: true }]);
    expect(parseInline('a https://x.com/1 b')).toEqual([
      { text: 'a ' },
      { text: 'https://x.com/1', href: 'https://x.com/1', underline: true },
      { text: ' b' },
    ]);
    // 粗体内的裸 URL 随样式携带 + underline
    expect(parseInline('**https://example.com/c**')).toEqual([
      { text: 'https://example.com/c', bold: true, href: 'https://example.com/c', underline: true },
    ]);
  });

  it('裸 URL 尾随标点四例：`?` 仅前字符为未配对闭界符时剥、`:` 不剥、中文尾随标点剥离保留', () => {
    expect(parseInline('(https://a.com/x)?')).toEqual([
      { text: '(' },
      { text: 'https://a.com/x', href: 'https://a.com/x', underline: true },
      { text: ')?' },
    ]);
    expect(parseInline('https://a.com/x?')).toEqual([
      { text: 'https://a.com/x?', href: 'https://a.com/x?', underline: true },
    ]);
    expect(parseInline('https://a.com/x:')).toEqual([
      { text: 'https://a.com/x:', href: 'https://a.com/x:', underline: true },
    ]);
    expect(parseInline('https://a.com/x。')).toEqual([
      { text: 'https://a.com/x', href: 'https://a.com/x', underline: true },
      { text: '。' },
    ]);
    // 尾随 `.` `;` `!` 剥；平衡括号内保全（既有）
    expect(parseInline('https://a.com/x!')).toEqual([
      { text: 'https://a.com/x', href: 'https://a.com/x', underline: true },
      { text: '!' },
    ]);
    expect(parseInline('(https://a.com/wiki/F_(x))')[1]!.href).toBe('https://a.com/wiki/F_(x)');
    // 前导标点不属于 URL（既有：游程起自 https?:// 头）
    expect(parseInline('See (https://example.com/a).')[1]!.text).toBe('https://example.com/a');
  });

  it('安全帽：`https://` 空体 host 不铸链；> 8 KiB 目标当无链文本照显；控制字节消毒维持', () => {
    expect(parseInline('https://')).toEqual([{ text: 'https://' }]);
    expect(parseInline('https:///path')).toEqual([{ text: 'https:///path' }]);
    // web 目的但 host 空 → 非 web 支路：label plain + ` (dest)` link 样式无 href
    expect(parseInline('[](https://)')).toEqual([{ text: ' (' }, { text: 'https://', underline: true }, { text: ')' }]);
    const oversized = `https://example.com/${'a'.repeat(8192)}`;
    expect(webHref(oversized)).toBeUndefined();
    expect(plain(parseInline(`[x](${oversized})`))).toBe(`x (${oversized})`); // 当无链文本照显
    expect(parseInline(`[x](${oversized})`).every((span) => span.href === undefined)).toBe(true);
    expect(plain(parseInline(oversized))).toBe(oversized);
    expect(webHref('https://a.com/\x07x')).toBe('https://a.com/x');
    expect(webHref('https://e.com/' + 'a'.repeat(8192 - 16))).toBeDefined(); // 恰 8 KiB 在帽内
  });

  it('流式与定稿同档：同一链接呈现档下 StreamingMarkdown 帧行集与定稿同行集（禁中途翻的计量前提）', () => {
    const text = '见 [文档](https://e.com/p) 与裸 https://e.com/b. 尾\n';
    const s = new StreamingMarkdown(DEFAULT_THEME, 0, withDest);
    s.update(text);
    expect(s.rowsFor(60).map((row) => row.map((cell) => cell.grapheme).join(''))).toEqual(lines(text, 60, withDest));
    expect(lines(text, 60, withDest)).toEqual(['见 文档 (https://e.com/p) 与裸 https://e.com/b. 尾']);
  });
});

describe('R105 detectHyperlinkCarrier 终端分档探测（07 篇 L274 ①——仿 detectNotifyCarrier 纯函数、判据分表）', () => {
  it('支持终端取 LabelOnly；Apple Terminal／Warp／dumb／未知／任一 multiplexer／TERM screen*·tmux*／STY／非 tty 取 WithDestination', () => {
    // LabelOnly 族（Codex web_links.rs for_terminal 名册）
    for (const env of [
      { TERM_PROGRAM: 'ghostty' },
      { TERM_PROGRAM: 'iTerm.app' },
      { TERM_PROGRAM: 'WezTerm' },
      { TERM_PROGRAM: 'rex' },
      { TERM_PROGRAM: 'kitty' },
      { TERM_PROGRAM: 'vscode' },
      { TERM_PROGRAM: 'Alacritty' },
      { TERM_PROGRAM: 'WindowsTerminal' },
      { TERM_PROGRAM: 'Konsole' },
      { GHOSTTY_RESOURCES_DIR: '/Applications/Ghostty.app/Contents/Resources/ghostty' },
      { WEZTERM_VERSION: '20240203' },
      { ITERM_SESSION_ID: 'w0t0p0:ABC' },
      { KITTY_WINDOW_ID: '1' },
      { ALACRITTY_SOCKET: '/tmp/sock' },
      { KONSOLE_VERSION: '230804' },
      { GNOME_TERMINAL_SCREEN: '/org/gnome/Terminal/screen/x' },
      { VTE_VERSION: '7003' },
      { WT_SESSION: 'guid' },
      { TERM: 'xterm-ghostty' },
      { TERM: 'wezterm' },
    ]) {
      expect(detectHyperlinkCarrier({ ...env, stdoutIsTty: true }), JSON.stringify(env)).toBe('label-only');
    }
    // WithDestination 族
    for (const env of [
      { TERM_PROGRAM: 'Apple_Terminal' },
      { TERM_PROGRAM: 'WarpTerminal' },
      { TERM_PROGRAM: 'dumb' },
      { TERM_PROGRAM: 'vscode', TERM: 'screen-256color' },
      { TERM_PROGRAM: 'ghostty', TERM: 'tmux-256color' },
      { TERM_PROGRAM: 'ghostty', TERM: 'dumb' },
      { TERM_PROGRAM: 'ghostty', TMUX: '/tmp/tmux-1000/default,1,0' },
      { TERM_PROGRAM: 'ghostty', TMUX_PANE: '%1' },
      { TERM_PROGRAM: 'ghostty', ZELLIJ: '0' },
      { TERM_PROGRAM: 'ghostty', ZELLIJ_VERSION: '0.40.0' },
      { TERM_PROGRAM: 'ghostty', STY: '1234.pts-0.host' },
      { TERM_PROGRAM: 'ghostty', stdoutIsTty: false },
      {},
      { TERM: 'xterm-256color' },
      { TERM: 'screen' },
    ]) {
      expect(detectHyperlinkCarrier({ stdoutIsTty: true, ...env }), JSON.stringify(env)).toBe('with-destination');
    }
    // TERM_PROGRAM=tmux 不作一级采信——二级探针可救（Ghostty 内跑 tmux 仍 LabelOnly）
    // —— multiplexer 在场先于终端识别：tmux 二级探针即便命中 Ghostty 仍取 WithDestination（对标来源 for_terminal 首判）
    expect(
      detectHyperlinkCarrier({ stdoutIsTty: true, TERM_PROGRAM: 'tmux', GHOSTTY_RESOURCES_DIR: '/g', TMUX: 't' }),
    ).toBe('with-destination');
    // TERM_PROGRAM=tmux 不作一级采信——tmux 不在场时落到二级探针
    expect(detectHyperlinkCarrier({ stdoutIsTty: true, TERM_PROGRAM: 'tmux', GHOSTTY_RESOURCES_DIR: '/g' })).toBe(
      'label-only',
    );
  });

  it('hyperlinkEnvOf：Node env + tty 位 → 探测投影（探针册键集单源）', () => {
    const env = hyperlinkEnvOf({ TERM_PROGRAM: 'iTerm.app', TERM: 'xterm-256color', PATH: '/bin' }, true);
    expect(env).toEqual({ TERM_PROGRAM: 'iTerm.app', TERM: 'xterm-256color', stdoutIsTty: true });
    expect(detectHyperlinkCarrier(env)).toBe('label-only');
  });

  it('strike 与链接样式不冲突：下划线位唯一产地仍是链接（listMarker 等键不入场）', () => {
    const row = MarkdownDoc.of('~~[x](https://e.com)~~', DEFAULT_THEME, 0, withDest).rowsFor(60)[0]!;
    expect(row[0]!.style).toMatchObject({ strikethrough: true, underline: true });
    expect(row[0]!.style?.fg).toEqual(ansiColor(14));
  });
});

/* ---------------- 首轮独立冷读清偿（乙路：F1 / F3 / F6 / F5） ---------------- */

describe('首轮独立冷读清偿——乙路（07 篇 L211 实体解码落码注 + L274 ①「未配闭合界符平衡判据」）', () => {
  /** doc 行集 → ANSI 出口字节（显示链终点——发射位 styledLineToAnsi 的产出） */
  const ansiRows = (md: string): string[] =>
    MarkdownDoc.of(md)
      .rowsFor(60)
      .map((row) => styledLineToAnsi(docRowToStyledLine(row, 60)));

  it('F1 实体解码控制码位：C1（U+0080–U+009F）经 windows-1252 重映射——ANSI 出口是对应可见字符、零 C1 零 ESC', () => {
    // 修前红：`a&#x9b;31mb` 解出 U+009B（C1 CSI）原样到 ANSI 出口——显示层 sanitizeDisplayText 只兜 C0/DEL
    const hex = ansiRows('a&#x9b;31mb')[0]!;
    expect(hex).toContain('›'); // windows-1252 0x9B → U+203A
    expect(hex).not.toMatch(/[\u0080-\u009f]/);
    expect(hex).not.toContain('\x1b');
    expect(ansiRows('a&#155;31mb')[0]).toBe(hex); // 十进制同形
    expect(parseInline('&#x9b;')).toEqual([{ text: '›' }]);
    // OSC 52 + ST 形：两枚 C1 都不出控制码位（0x9D / 0x9C 为 windows-1252 的 œ 与未定义位）
    const osc = ansiRows('&#x9d;52;c;ZXZpbA==&#x9c;')[0]!;
    expect(osc).not.toMatch(/[\u0080-\u009f\u001b]/);
    expect(osc).toBe('\ufffd52;c;ZXZpbA==œ'); // 0x9D 未定义位 → U+FFFD；0x9C → œ
    expect(parseInline('&#x80;')).toEqual([{ text: '€' }]); // windows-1252 首位
    for (const entity of ['&#x81;', '&#x8d;', '&#x8f;', '&#x90;', '&#x9d;']) {
      expect(parseInline(entity), entity).toEqual([{ text: '\ufffd' }]); // 五个未定义位 → U+FFFD
    }
  });

  it('F1 C0 控制符与 DEL 实体（制表符除外）→ U+FFFD：邻字不丢、标题 / 表格格内不出硬换行', () => {
    // 修前红：`a&#27;b` → 字素 `a`（ESC + `b` 被显示层当传统式序列整段吞——邻字丢显）
    expect(ansiRows('a&#27;b')[0]).toBe('a\ufffdb');
    expect(parseInline('a&#13;b')).toEqual([{ text: 'a\ufffdb' }]); // CR 同出 U+FFFD
    expect(parseInline('a&#127;b')).toEqual([{ text: 'a\ufffdb' }]); // DEL
    expect(parseInline('a&#0;b')).toEqual([{ text: 'a\ufffdb' }]); // NUL（既有）
    // `&#10;` 在标题内：修前红——LF 入标题 spans 被 layoutParts 当硬换行开新视觉行
    expect(lines('# a&#10;b')).toEqual(['# a\ufffdb']);
    // `&#10;` 在表格格内：修前红——头格折成两视行
    const table = lines('| a&#10;b |\n| --- |\n| 1 |');
    expect(table).toHaveLength(3);
    expect(table[0]).toContain('a\ufffdb');
    // 制表符仍为制表符（实体位不翻）
    expect(parseInline('a&#9;b')).toEqual([{ text: 'a\tb' }]);
    expect(ansiRows('a&#9;b')[0]).toBe('a\tb');
    // code span 内仍不解码（R104 ② 既有律不翻）
    expect(parseInline('`a&#27;b`')).toEqual([{ text: 'a&#27;b', code: true }]);
  });

  it('F3 自动链接 label 按字面呈现：不再当行内 markdown 递归解析、不做实体解码（CommonMark 自动链接文本字面）', () => {
    // 修前红：label 产 em 段（`Foo*bar*` 被当强调定界符）
    expect(parseInline('<http://x.com/Foo*bar*>')).toEqual([
      { text: 'http://x.com/Foo*bar*', underline: true, href: 'http://x.com/Foo*bar*' },
    ]);
    // 修前红：label 显 `[`（`\[` 被当转义对剥反斜杠）
    expect(parseInline('<http://example.com/\\[>')).toEqual([
      { text: 'http://example.com/\\[', underline: true, href: 'http://example.com/\\[' },
    ]);
    expect(parseInline('<http://e.com/?a&amp;b>')[0]!.text).toBe('http://e.com/?a&amp;b'); // 实体不解码
    // 呈现档位律不翻：目标外显档仍 `url (url)`
    expect(lines('<https://x.dev/Foo*>', 40, withDest)).toEqual(['https://x.dev/Foo* (https://x.dev/Foo*)']);
  });

  it('F6 CJK 尾随闭界符平衡判据（回到规范既有句）：URL 内有配对开界符时不剥、无配对才剥；其余中文尾随标点剥离保留', () => {
    // 修前红：无条件剥——href 截到「注」、`）` 落 plain
    expect(parseInline('https://e.com/（注）')).toEqual([
      { text: 'https://e.com/（注）', underline: true, href: 'https://e.com/（注）' },
    ]);
    expect(parseInline('见 https://e.com/（注） 后')).toEqual([
      { text: '见 ' },
      { text: 'https://e.com/（注）', underline: true, href: 'https://e.com/（注）' },
      { text: ' 后' },
    ]);
    // 无配对才剥（既有加法不变）
    expect(parseInline('https://e.com/x）')).toEqual([
      { text: 'https://e.com/x', underline: true, href: 'https://e.com/x' },
      { text: '）' },
    ]);
    expect(parseInline('https://e.com/x】')[1]!.text).toBe('】');
    expect(parseInline('https://e.com/x。')[1]!.text).toBe('。');
    // 行内链接目的不走本判据（目的由括号平衡定位——R105 既有锁）
    expect(parseInline('[t](https://e.com/（注）)')[0]!.href).toBe('https://e.com/（注）');
  });

  it('F5 webHref host 判据：authority 空体 / 仅 userinfo / 仅端口不铸链；scheme 大小写不敏感', () => {
    for (const url of ['https://@/p', 'https://:/p', 'https://user@:80/p']) {
      expect(webHref(url), url).toBeUndefined(); // 修前红：三形皆铸链
    }
    // 裸 URL / 行内链两消费位同拒（走非 web 支路显目标、无 href）
    expect(parseInline('https://@/p')).toEqual([{ text: 'https://@/p' }]);
    expect(parseInline('[x](https://:/p)').every((span) => span.href === undefined)).toBe(true);
    expect(plain(parseInline('[x](https://:/p)'))).toBe('x (https://:/p)');
    expect(webHref('HTTPS://e.com')).toBe('HTTPS://e.com'); // 修前红：大写 scheme 被白名单正则拒
    expect(parseInline('[x](HTTPS://e.com)')).toEqual([{ text: 'x', underline: true, href: 'HTTPS://e.com' }]);
    // 既有律不翻：userinfo + host、host + 端口、IPv6 字面量、空端口照铸链
    expect(webHref('https://user@e.com:80/p')).toBe('https://user@e.com:80/p');
    expect(webHref('https://e.com:/p')).toBe('https://e.com:/p');
    expect(webHref('https://[::1]:8080/p')).toBe('https://[::1]:8080/p');
  });

  it('二轮窄审 N1：本地路径目标的百分号解码同律——解码出的控制符（C1 / C0 除制表符 / DEL）出 U+FFFD、不进显示链（修前红：C1 CSI 原样到 ANSI 出口、ESC 吞邻字、%0a 硬换行）', () => {
    // 期望值以码位构造（不在源码里写字面控制符或替换符）
    const fffd = String.fromCodePoint(0xfffd);
    const esc = String.fromCodePoint(27);
    /** 是否含控制码位（C0 除制表符 / DEL / C1） */
    const hasControl = (text: string): boolean =>
      Array.from(text).some((ch) => {
        const code = ch.codePointAt(0)!;
        return (code < 0x20 && code !== 0x09) || (code >= 0x7f && code <= 0x9f);
      });
    /** ANSI 出口 → 可见文本（剥 SGR——本地目标段是 code 样式，带色带样） */
    const visible = (ansi: string): string =>
      ansi
        .split(esc)
        .map((part, index) => (index === 0 ? part : part.replace(/^\[[0-9;]*m/u, '')))
        .join('');
    // C1 CSI：`%c2%9b` 是 U+009B 的 UTF-8 形——修前原样到出口（字节 c2 9b）
    //（控制码位判定在剥掉 SGR 之后的可见文本上做——SGR 序列自带 ESC）
    const csi = visible(ansiRows('[l](./a%c2%9b31mb)')[0]!);
    expect(csi).toBe(`l (a${fffd}31mb)`);
    expect(hasControl(csi)).toBe(false);
    // OSC 52 + ST 形
    expect(hasControl(visible(ansiRows('[l](./%c2%9d52;c;ZXZpbA==%c2%9c)')[0]!))).toBe(false);
    // ESC 吞邻字——修前显示层把 ESC + X 当转义序列整段吞（可见 `l (ab)`）
    expect(visible(ansiRows('[l](./a%1bXb)')[0]!)).toBe(`l (a${fffd}Xb)`);
    // 硬换行——修前折成两视觉行（表格格内第二段丢显）
    expect(ansiRows('[l](./a%0ab)').map(visible)).toEqual([`l (a${fffd}b)`]);
    expect(lines('| [l](./a%0ab) |\n| --- |\n| 1 |', 40)[0]).toContain('b)');
    // 制表符保留
    expect(visible(ansiRows('[l](./a%09b)')[0]!)).toBe(`l (a${String.fromCodePoint(9)}b)`);
    // 引用式定义目的与 file:// 同路
    expect(visible(ansiRows('[l][r]\n\n[r]: ./%c2%9b31m')[0]!)).toBe(`l (${fffd}31m)`);
    expect(hasControl(visible(ansiRows('[l](file:///a%c2%9bb)')[0]!))).toBe(false);
    // 三轮窄审 R1：坏编码回退分支与成功分支同律——原串里的裸控制符同样中和（修前回退路把
    // 裸 ESC 交显示层、连邻字被当转义序列整段吞），半截百分号序列保持字面不解出
    const rawEsc = String.fromCodePoint(27);
    const badEncoding = visible(ansiRows(`[l](./a%zz${rawEsc}Xb)`)[0]!);
    expect(badEncoding).toBe(`l (a%zz${fffd}Xb)`);
    expect(hasControl(badEncoding)).toBe(false);
    expect(visible(ansiRows('[l](./a%c2%9b%zzb)')[0]!)).toBe('l (a%c2%9b%zzb)'); // 混坏整串不解
  });

  it('二轮窄审 N2：windows-1252 C1 重映射表三十二位逐一有锁（守成锁——对调任两位即红）', () => {
    // 期望表独立成文（Unicode 码位，序同 WHATWG windows-1252：五未定义位出 U+FFFD）
    const expected = [
      0x20ac, 0xfffd, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0xfffd,
      0x017d, 0xfffd, 0xfffd, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a,
      0x0153, 0xfffd, 0x017e, 0x0178,
    ];
    expect(expected).toHaveLength(32);
    for (let code = 0x80; code <= 0x9f; code += 1) {
      const hex = `&#x${code.toString(16)};`;
      const decimal = `&#${code};`;
      expect(parseInline(hex), hex).toEqual([{ text: String.fromCodePoint(expected[code - 0x80]!) }]);
      expect(parseInline(decimal), decimal).toEqual(parseInline(hex));
    }
  });
});
