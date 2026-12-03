/**
 * 块布局分派件测试（批 10h——表格双线制 + 代码高亮渲染直锁）。
 *
 * 覆盖：表格 codex 双线制（V-3 注⑨④——全框退役 / 表头 ━ 重线 + 表体 ─ 轻线 /
 * 无纵向线 / 列宽回收）+ 线色 weakRule 优先 tableRule 回退 + 表头 bold + 逐列
 * 对齐 padding + 等分帽折行；代码块闭栏已知语言五类着色、开栏/未知语言诚实退
 * 单色。
 */
import { describe, expect, it } from 'vitest';
import { colorRgb } from '../../engine/index.js';
import { DARK_PALETTE, DEFAULT_THEME, resolveTheme } from '../theme/index.js';
import { parseMarkdown, type MarkdownBlock } from './blocks.js';
import { blockRows } from './block-rows.js';
import type { StyledGrapheme } from './layout.js';

/** 行集 → 字符串行（样式另查） */
function texts(rows: StyledGrapheme[][]): string[] {
  return rows.map((row) => row.map((cell) => cell.grapheme).join(''));
}

/** 单块解析首块 */
function first(text: string): MarkdownBlock {
  return parseMarkdown(text)[0]!;
}

/** 自定义板（text 定义形——weakRule 混合基在场）：fg #e6edf3 混 bg #0d1117 */
const WEAK_THEME = resolveTheme(
  {
    dark: true,
    colors: { ...DARK_PALETTE.colors, text: { r: 230, g: 237, b: 243 }, userMessageBg: { r: 16, g: 16, b: 16 } },
  },
  'truecolor',
  { r: 13, g: 17, b: 23 },
);

describe('blockRows 表格渲染（V-3 注⑨④ codex 双线制）', () => {
  it('md 围栏解包后走真表格双线形（挖掘 40 轮件 C——修前 codeRows MARKDOWN_SPEC 单色管道文本）', () => {
    const rows = blockRows(first('```md\n| a | b |\n| --- | --- |\n| 1 | 2 |\n```\n'), 20, DEFAULT_THEME);
    expect(texts(rows)).toEqual([' a    b', '━━━━━━━━━━', ' 1    2']);
  });

  it('双线形：表头行 + ━ 重线 + 数据行（全框退役——┌┐└┘┬┴┼├┤│ 零在场）', () => {
    const rows = blockRows(first('| a | b |\n| :- | -: |\n| 1 | 2 |'), 20, DEFAULT_THEME);
    const lines = texts(rows);
    expect(lines).toEqual([' a    b', '━━━━━━━━━━', ' 1      2']);
    // 全框字符零在场（退役锁——框全族不回潮）
    expect(lines.join('')).not.toMatch(/[┌┐└┘┬┴┼├┤│]/);
    // 线字符走线色键（weakRule 缺席回退 tableRule——16 档基线形）
    for (const cell of rows[1]!) expect(cell.style?.fg).toBe(DEFAULT_THEME.tableRule);
    // 表头 bold 位
    expect(rows[0]!.find((c) => c.grapheme === 'a')?.style?.bold).toBe(true);
  });

  it('表体行间 ─ 轻线（数据行之间逐段落线；线色同键；空表无轻线）', () => {
    const rows = blockRows(first('| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |'), 20, DEFAULT_THEME);
    const lines = texts(rows);
    // 双左对齐定界（--- ---）：数据格 pad 2 + 双空格分隔 → 1 与 2 间 4 空格
    expect(lines).toEqual([' a    b', '━━━━━━━━━━', ' 1    2', '──────────', ' 3    4']);
    for (const cell of rows[3]!) expect(cell.style?.fg).toBe(DEFAULT_THEME.tableRule); // 轻线同线色键
    // 空表边界形：头 + 重线即收（旧形底线封口随全框退役）；列数以分隔行为准（2026-12-03
    // R103 ① 翻档——`| --- |` 单段定界 = 单列表，表头第 2 格截断；修前 ' a    b' 双列）
    const empty = blockRows(first('| a | b |\n| --- |'), 20, DEFAULT_THEME);
    expect(texts(empty)).toEqual([' a', '━━━━━']);
  });

  it('零丢列（2026-12-03 R103 ② 翻档——挖掘 27 轮 [1]「收缩 + 截断指路」形退役）：5 列 @20 转键值记录形、全列在场', () => {
    const table = '| a | b | c | d | e |\n| - | - | - | - | - |\n| 1 | 2 | 3 | 4 | 5 |';
    const rows = blockRows(first(table), 20, DEFAULT_THEME);
    const lines = texts(rows);
    // 可用预算 10 < 3×5 → 列宽算不出 → 记录形（对齐档）：五列 label/值全在场（修前：4 列 + '+ 1 列更多' 指路行）
    expect(lines).toEqual([' a  1', ' b  2', ' c  3', ' d  4', ' e  5']);
    expect(lines.at(-1)).not.toMatch(/\+/); // 零指路行
    // 宽屏零收缩：表形全列在场（自然宽 [3×5] ≤ 预算 30）
    const wide = texts(blockRows(first(table), 40, DEFAULT_THEME));
    expect(wide[0]).toContain('e');
    expect(wide.at(-1)).not.toMatch(/\+/);
  });

  it('极窄三列表（挖掘 28 轮 [12] 旧形「指路行自身收口」——R103 ② 起转堆叠记录形，label/值行零裁', () => {
    const table = '| a | b | c |\n| - | - | - |\n| 1 | 2 | 3 |';
    const stacked = [' a', '  1', ' b', '  2', ' c', '  3'];
    expect(texts(blockRows(first(table), 8, DEFAULT_THEME))).toEqual(stacked);
    expect(texts(blockRows(first(table), 4, DEFAULT_THEME))).toEqual(stacked); // 值列宽 max(1, 4−2) 仍容单字
  });

  it('线色 = 混合现算弱线优先（weakRule 在场整线着弱线色；tableRule 回退位让渡）', () => {
    const rows = blockRows(first('| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |'), 20, WEAK_THEME);
    expect(WEAK_THEME.weakRule).toEqual(colorRgb('#383d43')); // 混合基自证（fg@20% 混 bg）
    for (const cell of rows[1]!) expect(cell.style?.fg).toBe(WEAK_THEME.weakRule); // ━ 重线
    for (const cell of rows[3]!) expect(cell.style?.fg).toBe(WEAK_THEME.weakRule); // ─ 轻线
  });

  it('对齐三形：左/中/右数据列 padding 就位', () => {
    const rows = blockRows(first('| a | b | c |\n|:-|:-:|-:|\n| 1 | 2 | 3 |'), 24, DEFAULT_THEME);
    expect(texts(rows)[2]).toBe(' 1     2     3'); // 中列两空格均分（列间双空格分隔）
  });

  it('单元格行内样式入场（code 键不因表格丢样式；R08 去定界后 code 段宽 = 原文宽入列宽）', () => {
    const rows = blockRows(first('| a |\n| --- |\n| `c` |'), 20, DEFAULT_THEME);
    expect(texts(rows)[2]).toBe(' c'); // 裸文本形入格（修前 ' `c`'——定界两列随 R08 退役）
    expect(rows[2]!.find((cell) => cell.grapheme === 'c')?.style?.fg).toBe(DEFAULT_THEME.codeInline);
  });

  it('列宽回收：纵线退役 avail 不再扣 (cols+1)——等宽内容不折行（V-3 注⑨④）', () => {
    const rows = blockRows(first('| aaaa |\n| --- |\n| bbbbbbbb |'), 10, DEFAULT_THEME);
    const lines = texts(rows);
    // avail = 10 - 2 = 8 ≥ 自然宽 8 → 不封帽不折行（修前红：全框形 avail 6 → 数据格折两视行）
    expect(lines).toEqual([' aaaa', '━━━━━━━━━━', ' bbbbbbbb']);
  });

  it('列类型优先收缩律（2026-12-03 R103 ② 翻档——替等分帽）：两列 Compact 超预算 → 软地板回缩、按余量收缩（修前等分帽 3 两列同折）', () => {
    const rows = blockRows(first('| aaaa | bbbb |\n| --- | --- |\n| 1 | 2 |'), 11, DEFAULT_THEME);
    const lines = texts(rows);
    // 自然宽 [4,4] > 预算 7：地板（各 = 表头 token 4）总和 8 > 7 先回缩 1（首列让 1）→ 列宽 [3,4]
    //——表头首列折两行、次列保全（修前 [' aaa  bbb', ' a    b', …] 等分帽两列同折）
    expect(lines).toEqual([' aaa  bbbb', ' a', '━━━━━━━━━━━', ' 1    2']);
  });

  it('头格折行：超宽头格同法 cell 级折行，bold 位跨视行保持（Compact 列地板随预算回缩）', () => {
    const rows = blockRows(first('| aaaaaaaa | b |\n| --- |\n| 1 |'), 7, DEFAULT_THEME);
    const lines = texts(rows);
    // 分隔行 `| --- |` 仅一格 → 单列表（R103 ①「列数以分隔行为准」：表头次格 `b` 截除）；
    // avail = 7 − 2 = 5，头格 token 8 宽 > 5 → Compact 地板超预算回缩到 5、列宽 5——头格 8 字
    // cell 级折两行（`aaaaa` / `aaa`，表头两行折行升格）
    expect(lines).toEqual([' aaaaa', ' aaa', '━━━━━━━', ' 1']);
    // 折出的第二视行仍是表头——整格 bold 位跨折行保持
    expect(rows[1]!.find((cell) => cell.grapheme === 'a')?.style?.bold).toBe(true);
  });

  it('头格两行仍超则截断：第三段不入场', () => {
    const rows = blockRows(first('| aaaaaaaaaaaaa |\n| --- |\n| 1 |'), 10, DEFAULT_THEME);
    const lines = texts(rows);
    // 头格 13 字帽 8 → 折三段 [aaaaaaaa / aaaaaa / a]——取前两行，第三段截断不加高
    expect(lines).toEqual([' aaaaaaaa', ' aaaaa', '━━━━━━━━━━', ' 1']);
  });

  it('任一头格折行即表头区整体两行高（列头对齐律）：不折头格第二行空补齐', () => {
    const rows = blockRows(first('| aaaaaaaa | b |\n| --- | --- |\n| 1 | 2 |'), 12, DEFAULT_THEME);
    const lines = texts(rows);
    // 自然宽 [8,3] 总 11 > 预算 8 → 地板 [8,3] 回缩 1 → [7,1]（Compact 同类按余量均摊：宽列先让）
    // → 列宽 [7,1]；头格 aaaaaaaa 折两行、b 不折——头区整体两行高
    expect(lines).toEqual([' aaaaaaa  b', ' a', '━━━━━━━━━━━━', ' 1        2']);
  });
});

describe('blockRows 键值退化（42 轮件 B——窄表格碎片行退化记录卡形）', () => {
  it('修前红：碎片行退化堆叠档（label 行 bold 缩进 1 + 值行缩进 2；修前等分帽 3 硬切碎 token）', () => {
    // width 11 两列：naturalAll [10,7] 总 17 > availAll 7 → 帽 3 < 12 且
    // 'abcdefghij' token 10 > 帽 3 → 碎片行；单行表 threshold 1 → 整表退化。
    // labelWidth 5 → 5+2+12 > 11 堆叠档（值列宽 11−2 = 9）
    const rows = blockRows(first('| key | value |\n| --- | --- |\n| abcdefgh | running |'), 11, DEFAULT_THEME);
    expect(texts(rows)).toEqual([' key', '  abcdefgh', ' value', '  running']);
    // label 行 bold 位（堆叠档 label 行 = bold 缩进 1）；值行无 bold
    expect(rows[0]!.find((cell) => cell.grapheme === 'k')?.style?.bold).toBe(true);
    expect(rows[1]!.find((cell) => cell.grapheme === 'a')?.style?.bold).toBeUndefined();
    // 表形重线退役（退化形无 ━——记录间只有 ─ 细线）
    expect(texts(rows).join('')).not.toContain('━');
  });

  it('记录形触发判据翻档（2026-12-03 R103 ②——Codex should_render_records 同构）：Narrative 列不计碎片——单行表散文列挤压不转记录形；对齐记录形见 wave4-block 记录形细则', () => {
    // 单行表：Compact 值列 10 宽恰好容下、散文列（4 词 = Narrative）被压到 6 宽折四行——
    // Narrative 列不计碎片且饿死门未到（高 4 < 7 且仅 1 格）→ 表形维持（修前：等分帽 8 →
    // 'abcdefghij' 碎片触发记录形对齐档 'k: abcdefghij'）
    const rows = blockRows(
      first('| k | v |\n| --- | --- |\n| abcdefghij | running just fine today |'),
      20,
      DEFAULT_THEME,
    );
    expect(texts(rows)[0]).toBe(' k           v');
    expect(texts(rows)[1]).toContain('━');
    expect(texts(rows).join('\n')).not.toContain(':'); // 冒号对齐形随 R103 ② 退役
    // label bold 位在表头行
    expect(rows[0]!.find((cell) => cell.grapheme === 'k')?.style?.bold).toBe(true);
  });

  it('多记录：记录间 ─ 细线随宽伸展（ruleStyle 单源线色）+ 每记录逐列 label/值行', () => {
    // CJK 真实形：帽 4 < 12、两行 token 10 > 4 全碎片（6 行表 threshold=2 对
    // 2 行全碎片同退——本例 2 行表 threshold max(2,1)=2）
    const rows = blockRows(
      first('| 键 | 值 |\n| --- | --- |\n| 长值说明文 | 甲 |\n| 另行长值文 | 乙 |'),
      12,
      DEFAULT_THEME,
    );
    expect(texts(rows)).toEqual([
      ' 键',
      '  长值说明文',
      ' 值',
      '  甲',
      '────────────',
      ' 键',
      '  另行长值文',
      ' 值',
      '  乙',
    ]);
    // 细线走线色键（weakRule 缺席回退 tableRule——与表格线同源）
    for (const cell of rows[4]!) expect(cell.style?.fg).toBe(DEFAULT_THEME.tableRule);
  });

  it('阈值两端：6 行 2 碎片退化（threshold 2）vs 9 行 2 碎片不退化（threshold 3）', () => {
    const cell = (v: string): string => `| ${v} | x |`;
    // width 11：帽 3；'abcdefghij' token 10 > 3 碎片行，'1' 行不碎
    const long = cell('abcdefghij');
    const short = cell('1');
    const mkTable = (rowsLines: string[]): string => `| k | v |\n| --- | --- |\n${rowsLines.join('\n')}`;
    // 6 行表 2 碎片：threshold = max(2, ceil(6/3)=2) = 2 → 2 ≥ 2 退化
    const six = texts(blockRows(first(mkTable([short, short, long, short, short, long])), 11, DEFAULT_THEME));
    expect(six.join('')).not.toContain('━'); // 记录卡形（无表头重线）
    // 9 行表 2 碎片：threshold = max(2, ceil(9/3)=3) = 3 → 2 < 3 不退化（表形保持）
    const nine = texts(
      blockRows(first(mkTable([short, short, long, short, short, short, short, short, long])), 11, DEFAULT_THEME),
    );
    expect(nine.join('')).toContain('━'); // 表形保持（少数碎片行是噪音不整表陪葬）
  });

  it('Compact 列碎片不设宽免（2026-12-03 R103 ② 翻档——旧「列帽 ≥ 12 宽免」律退役）：三列 15 宽 token @44 转对齐记录形', () => {
    // 自然宽 [15×3] 总 45 > 预算 38 → 地板回缩 → 列宽 [12,13,13]；15 宽 token 在 12/13 列仍碎片
    //（Compact 列任一碎片即计退化行——codex 同律，无「≥12 免」）→ 单行表 threshold 1 → 记录形
    // 对齐档（1 + labelWidth 15 + 2 + 12 = 30 ≤ 44）
    const rows = blockRows(
      first(
        '| aaaaaaaaaaaaaaa | aaaaaaaaaaaaaaa | aaaaaaaaaaaaaaa |\n| --- | --- | --- |\n| bbbbbbbbbbbbbbb | ccccccccccccccc | ddddddddddddddd |',
      ),
      44,
      DEFAULT_THEME,
    );
    expect(texts(rows)).toEqual([
      ' aaaaaaaaaaaaaaa  bbbbbbbbbbbbbbb',
      ' aaaaaaaaaaaaaaa  ccccccccccccccc',
      ' aaaaaaaaaaaaaaa  ddddddddddddddd',
    ]);
    expect(texts(rows).join('')).not.toContain('━');
    // 宽屏零碎片：表形保持
    expect(
      texts(
        blockRows(
          first('| aaaaaaaaaaaaaaa | bbbbbbbbbbbbbbb |\n| --- | --- |\n| ccccccccccccccc | ddddddddddddddd |'),
          44,
          DEFAULT_THEME,
        ),
      ).join(''),
    ).toContain('━');
  });

  it('表头断 token 不触发（判据只扫数据行）：头长值短走表形', () => {
    // 头 'verylongheader' 14 宽（若扫表头必碎）——数据行 '1'/'2' 不碎 → 表形
    const rows = blockRows(first('| verylongheader | b |\n| --- | --- |\n| 1 | 2 |'), 11, DEFAULT_THEME);
    expect(texts(rows).join('')).toContain('━');
  });

  it('退化形全列呈现无丢列指路（对位窄屏列收缩的 + N 列更多——诚实全显优于丢列）', () => {
    // width 12 三列长值：帽 3 碎片退化；表形 maxCols = floor(12/5) = 2 会丢
    // 第 3 列出指路——记录卡形全列呈现
    const rows = blockRows(
      first('| k1 | k2 | k3 |\n| --- | --- | --- |\n| abcdefghij | abcdefghij | abcdefghij |'),
      12,
      DEFAULT_THEME,
    );
    const lines = texts(rows);
    expect(lines).toEqual([' k1', '  abcdefghij', ' k2', '  abcdefghij', ' k3', '  abcdefghij']);
    expect(lines.join('')).not.toContain('+ 1 列更多');
  });
});

describe('blockRows 标题梯度（R-3 观感翻档——# 前缀保留 + 六级属性位）', () => {
  it('H1 = 字面 # 前缀 + bold+underline（─ 下划线行退役）', () => {
    const rows = blockRows(first('# 标题文本'), 20, DEFAULT_THEME);
    expect(texts(rows)).toEqual(['# 标题文本']); // 单视觉行——下划线行退役
    expect(rows[0]!.every((cell) => cell.style?.bold === true)).toBe(true); // 前缀与正文同属性
    expect(rows[0]!.every((cell) => cell.style?.underline === true)).toBe(true);
  });

  it('H2 = ## 前缀 + 纯 bold 无 underline', () => {
    const rows = blockRows(first('## 标题二'), 20, DEFAULT_THEME);
    expect(texts(rows)).toEqual(['## 标题二']);
    expect(rows[0]![0]!.style?.bold).toBe(true);
    expect(rows[0]![0]!.style?.underline).toBeUndefined();
  });

  it('H3 = ### 前缀 + bold+italic（▍ 缩梯退役）；H4-6 = italic 无 bold', () => {
    const rows3 = blockRows(first('### 三级'), 20, DEFAULT_THEME);
    expect(texts(rows3)).toEqual(['### 三级']);
    expect(rows3[0]![0]!.style?.bold).toBe(true);
    expect(rows3[0]![0]!.style?.italic).toBe(true);
    const rows4 = blockRows(first('#### 四级'), 20, DEFAULT_THEME);
    expect(texts(rows4)).toEqual(['#### 四级']);
    expect(rows4[0]![0]!.style?.italic).toBe(true);
    expect(rows4[0]![0]!.style?.bold).toBeUndefined();
    const rows6 = blockRows(first('###### 六级'), 20, DEFAULT_THEME);
    expect(texts(rows6)).toEqual(['###### 六级']);
    expect(rows6[0]![0]!.style?.italic).toBe(true); // H4-6 同档
  });
});

describe('blockRows 代码块高亮', () => {
  it('闭栏 + 已知语言：五类 token 着高亮键族（keyword/number 各验一）——裸文本形（R-3 无沟线无收尾行）', () => {
    const rows = blockRows(first('```ts\nconst x = 1;\n```'), 40, DEFAULT_THEME);
    expect(texts(rows)).toEqual(['const x = 1;']); // 单行收口——│ 与 └─ ts 双退役
    const flat = rows[0]!;
    expect(flat.find((c) => c.grapheme === 'c')?.style?.fg).toBe(DEFAULT_THEME.codeKeyword); // const 段首字
    expect(flat.find((c) => c.grapheme === '1')?.style?.fg).toBe(DEFAULT_THEME.codeNumber);
    expect(flat.find((c) => c.grapheme === 'x')?.style?.fg).toBeUndefined(); // plain 不着色
  });

  it('【件 II 修前红→双面锁】开栏期增量高亮：已知语言开栏行着色（同词法器单源）+ 未知语言仍诚实退单色', () => {
    const rows = blockRows(first('```ts\nconst x = 1;'), 40, DEFAULT_THEME);
    expect(texts(rows)).toEqual(['const x = 1;']); // 开栏不加收尾
    // 修前红：开栏恒单色——fg 全 undefined；增量高亮后 const 段首字着 keyword 色
    expect(rows[0]!.find((c) => c.grapheme === 'c')?.style?.fg).toBe(DEFAULT_THEME.codeKeyword);
    expect(rows[0]!.find((c) => c.grapheme === 'x')?.style?.fg).toBeUndefined(); // plain 不着色
    // 另一面：未知语言开栏退单色（不发明半高亮）——两渲染同测试序（账键分派）
    const plain = blockRows(first('```txt\nconst x = 1;'), 40, DEFAULT_THEME);
    for (const cell of plain[0]!) expect(cell.style?.fg).toBeUndefined();
  });

  it('未知语言退单色（诚实不发明半高亮）', () => {
    const rows = blockRows(first('```txt\nconst x = 1;\n```'), 40, DEFAULT_THEME);
    expect(texts(rows)).toEqual(['const x = 1;']);
    for (const cell of rows[0]!) expect(cell.style?.fg).toBeUndefined();
  });

  it('注释整行着色 + 多行代码逐行单视觉行', () => {
    const rows = blockRows(first('```ts\n// 注\nx\n```'), 40, DEFAULT_THEME);
    expect(texts(rows)).toEqual(['// 注', 'x']);
    expect(rows[0]!.find((c) => c.grapheme === '/')?.style?.fg).toBe(DEFAULT_THEME.codeComment);
  });

  it('空代码块零行（无收尾——孤线无沟可收）', () => {
    const rows = blockRows(first('```\n```'), 40, DEFAULT_THEME);
    expect(rows).toHaveLength(0);
  });
});

/* ---------------- 渲染热路径 D4：尾代码块增量承接 ---------------- */

describe('blockRows 代码块增量承接（渲染热路径 D4——尾块 open 期逐帧重算呈现承接）', () => {
  it('增长承接：前缀行呈现结果引用复用（修前红锚——每帧全量重算产新数组）', () => {
    // 流式开栏尾块逐帧增长：帧一三行 → 帧二追加一行。承接后前三行呈现结果
    // 是同对象引用（引用复用 = 未重算），仅新增行重算入列
    const rows1 = blockRows(first('```ts\nconst a = 1;\nconst b = 2;'), 40, DEFAULT_THEME);
    const rows2 = blockRows(first('```ts\nconst a = 1;\nconst b = 2;\nconst c = 3;'), 40, DEFAULT_THEME);
    expect(rows2[0]).toBe(rows1[0]); // 前缀行引用复用——非重算新数组
    expect(rows2[1]).toBe(rows1[1]);
    expect(rows2).toHaveLength(3);
    expect(texts(rows2)[2]).toBe('const c = 3;'); // 新增行重算内容正确
  });

  it('承接跨帧连续增长链：多帧逐行追加全链引用复用', () => {
    let prev: StyledGrapheme[][] = [];
    for (let n = 1; n <= 6; n++) {
      const lines = Array.from({ length: n }, (_, i) => `line ${i}`);
      const rows = blockRows(first('```txt\n' + lines.join('\n')), 30, DEFAULT_THEME);
      if (n > 1) {
        for (let i = 0; i < n - 1; i++) expect(rows[i]).toBe(prev[i]); // 前缀全复用
      }
      expect(texts(rows)[n - 1]).toBe(`line ${n - 1}`);
      prev = rows;
    }
  });

  it('闭栏翻档帧：闭栏后输出与无承接直算逐格一致（开栏承接账不污染闭栏高亮）', () => {
    // 先铺开栏承接账（两行），再闭栏——闭栏帧整体高亮重排须全量重算
    blockRows(first('```ts\nconst x = 1;\nlet y = 2;'), 40, DEFAULT_THEME);
    const closedAfterGrowth = blockRows(first('```ts\nconst x = 1;\nlet y = 2;\n```'), 40, DEFAULT_THEME);
    const closedFresh = blockRows(first('```ts\nconst x = 1;\nlet y = 2;\n```'), 40, DEFAULT_THEME);
    expect(closedAfterGrowth).toEqual(closedFresh); // 逐格深等（含高亮样式位）
  });

  it('闭栏后再开新栏：开栏单色输出不染闭栏高亮（闭栏帧不读不写承接账）', () => {
    // 闭栏（同宽同语言）后紧接新开栏尾块——闭栏帧走整体高亮重排、不触碰
    // 承接账，新开栏输出仍是单色裸文本形、与直算一致
    blockRows(first('```ts\nconst x = 1;\n```'), 40, DEFAULT_THEME);
    const reopened = blockRows(first('```ts\nconst x = 1;\nmore'), 40, DEFAULT_THEME);
    const fresh = blockRows(first('```ts\nconst x = 1;\nmore'), 40, DEFAULT_THEME);
    expect(reopened).toEqual(fresh);
    expect(texts(reopened)).toEqual(['const x = 1;', 'more']);
  });

  it('中行改写（非追加形）：自分歧行起重算——输出与全量重算一致', () => {
    blockRows(first('```ts\naaa\nbbb\nccc'), 40, DEFAULT_THEME);
    const edited = blockRows(first('```ts\naaa\nXXX\nccc\nddd'), 40, DEFAULT_THEME);
    const fresh = blockRows(first('```ts\naaa\nXXX\nccc\nddd'), 40, DEFAULT_THEME);
    expect(edited).toEqual(fresh); // 坏输入不丢字——分歧行后全重算
  });

  it('换宽帧：全量重算（承接账按宽失配不错位命中）', () => {
    blockRows(first('```ts\nconst value = 1;'), 40, DEFAULT_THEME);
    const narrow = blockRows(first('```ts\nconst value = 1;\nmore'), 20, DEFAULT_THEME);
    const fresh = blockRows(first('```ts\nconst value = 1;\nmore'), 20, DEFAULT_THEME);
    expect(narrow).toEqual(fresh);
    // 窄宽不折行律 sanity：bodyWidth 20 全宽——'const value = 1;'（16 列）单行 + 'more' 单行
    expect(texts(narrow)).toEqual(['const value = 1;', 'more']);
  });

  it('空行与超长截断混合语料：承接后输出与全量重算一致（对拍）', () => {
    const g1 = '```txt\nfirst\n\n' + 'x'.repeat(50);
    const g2 = '```txt\nfirst\n\n' + 'x'.repeat(50) + '\nsecond\n\nth' + '中'.repeat(30);
    blockRows(first(g1), 30, DEFAULT_THEME);
    const carried = blockRows(first(g2), 30, DEFAULT_THEME);
    const fresh = blockRows(first(g2), 30, DEFAULT_THEME);
    expect(carried).toEqual(fresh); // 空行 + 超长截断（R-3 不折行）+ CJK 承接后零漂移
  });

  /* 挖掘 41 轮件 II：开栏增量高亮（tokenizeLine 逐行续算）入 D4 承接账 */

  it('【件 II】spec/theme 入承接账键：同宽同前缀换语言/换主题帧不互承（防回归守卫）', () => {
    // 语言键：ts 账铺在前（const = keyword），随后同宽同前缀的 py 开栏帧——
    // spec 失配须全量重算。py 词表无 const → plain 不着色；若 spec 不入键，
    // py 前缀行引用复用 ts 着色行 → 'c' 染 codeKeyword（红锚位）
    blockRows(first('```ts\nconst x = 1;'), 40, DEFAULT_THEME);
    const py = blockRows(first('```py\nconst x = 1;'), 40, DEFAULT_THEME);
    expect(texts(py)).toEqual(['const x = 1;']);
    expect(py[0]!.find((c) => c.grapheme === 'c')?.style?.fg).toBeUndefined();
    // 主题键：DEFAULT 账铺在前，随后 WEAK_THEME 帧——theme 失配全量重算，
    // 着色随新主题（若 theme 不入键 → 前缀行复用旧主题着色，fg ≠ WEAK 键）
    blockRows(first('```ts\nconst x = 1;'), 40, DEFAULT_THEME);
    const swapped = blockRows(first('```ts\nconst x = 1;\nmore'), 40, WEAK_THEME);
    expect(swapped[0]!.find((c) => c.grapheme === 'c')?.style?.fg).toBe(WEAK_THEME.codeKeyword);
  });

  it('【件 II】跨行承载语料增量对拍：追加/缩量/复长/中行分歧 ≡ 全量直算（carry 续算）', () => {
    // 跨行构造语料（TS 块注释跨行 + Python 三引号串跨行）——分歧行起 carry
    // 从账面续算，四形（追加/缩量/回长/中改）与 fresh 全量直算逐格一致
    const frame = (lang: string, lines: string[]) => first('```' + lang + '\n' + lines.join('\n'));
    const canon = (lang: string, lines: string[]) => blockRows(frame(lang, lines), 40, DEFAULT_THEME);
    // TS 块注释跨行链：追加
    blockRows(frame('ts', ['/* a', 'b */', 'const x = 1;']), 40, DEFAULT_THEME);
    expect(canon('ts', ['/* a', 'b */', 'const x = 1;', 'more'])).toEqual(
      blockRows(frame('ts', ['/* a', 'b */', 'const x = 1;', 'more']), 40, DEFAULT_THEME),
    );
    // 缩量（截去尾行——注释链前段保留）
    expect(canon('ts', ['/* a', 'b */'])).toEqual(blockRows(frame('ts', ['/* a', 'b */']), 40, DEFAULT_THEME));
    // 复长（缩量后再长出不同尾）
    expect(canon('ts', ['/* a', 'b */', 'let y = 2;'])).toEqual(
      blockRows(frame('ts', ['/* a', 'b */', 'let y = 2;']), 40, DEFAULT_THEME),
    );
    // 中行改写（闭点挪走 → 后续行仍注释态——carry 续算不丢字的主位形）
    blockRows(frame('ts', ['/* a', 'b */', 'x']), 40, DEFAULT_THEME);
    expect(canon('ts', ['/* a', 'XXX', 'x'])).toEqual(blockRows(frame('ts', ['/* a', 'XXX', 'x']), 40, DEFAULT_THEME));
    // Python 三引号串跨行链同法（追加 + 行内闭点）
    blockRows(frame('py', ['s = """a', 'b']), 40, DEFAULT_THEME);
    expect(canon('py', ['s = """a', 'b', 'c""" + 1'])).toEqual(
      blockRows(frame('py', ['s = """a', 'b', 'c""" + 1']), 40, DEFAULT_THEME),
    );
    // 跨行注释段逐行着色 sanity：块注释三行全 comment 色（续算后段不回 plain）
    const seg = canon('ts', ['/* a', 'b */', 'const x = 1;']);
    expect(seg[0]!.every((cell) => cell.style?.fg === DEFAULT_THEME.codeComment)).toBe(true);
    expect(seg[1]!.every((cell) => cell.style?.fg === DEFAULT_THEME.codeComment)).toBe(true);
    expect(seg[2]!.find((c) => c.grapheme === 'c')?.style?.fg).toBe(DEFAULT_THEME.codeKeyword);
  });
});
