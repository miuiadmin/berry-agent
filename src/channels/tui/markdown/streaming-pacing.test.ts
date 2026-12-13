/**
 * 流式 Markdown 尾行回折修复锁（流式节拍律批①——07 §4.1 L212 ① / L220 ⑥「流式 Markdown
 * 尾行回折修复」；义务 #10）。
 *
 * 覆盖：
 * 1. 尾行门控翻档（shouldSuppressPendingPreview 增上下文入参）：表外表格竖线、裸列表符、
 *    非 setext 水平分隔线 / 强调前缀三类解除抑制；紧跟开放段落时完整抑制 setext 下划线候选
 *    （含无空白单 `-`），单 `-` 追加空白 / 追加非 `-` 字符放行；R107 定义行与 `[label]:`
 *    前缀、围栏起手、缩进 / 引用起首、表内 / 表头后 / 围栏内维持静默；
 * 2. 通过静默门控的待定尾行统一直接构造单行 paragraph 块渲染（不调 parseMarkdown 块级
 *    分类）——逐字符前缀回放可见行数单调不回缩（修前红语料族）；
 * 3. 预览空距按定稿同判取诸可能未来下界（单视觉行 list-item 零空距 / 容器段落尾惰性续行）；
 * 4. 行内未闭合链接截停 + 孤立强调开定界符剥隐（仅作用于单行 paragraph 的 parseInline 输入）；
 * 5. 定稿字节一致（MarkdownDoc 渲染字节与基线哈希逐字节相同——定稿路径零改动）。
 * 时间无关（纯函数）；语料均为本件自造。
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { docRowToStyledLine, styledLineToAnsi } from '../backend/ansi-rows.js';
import { shouldSuppressPendingPreview } from './holdback.js';
import { MarkdownDoc } from './markdown.js';
import { StreamingMarkdown } from './streaming.js';

/** 提取渲染纯文本行（逐行去尾空白） */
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

/** 逐字符前缀回放：返回每帧可见行数序列（宽 w——帧序即屏面时序） */
function replay(text: string, w = 80): number[] {
  const s = new StreamingMarkdown();
  const seq: number[] = [];
  for (let n = 1; n <= text.length; n++) {
    s.update(text.slice(0, n));
    seq.push(s.rowsFor(w).length);
  }
  return seq;
}

/** 单调不回缩：逐帧行数非降，且末帧 = 定稿行数（流式尾帧与定稿渲染同行数） */
function expectMonotonic(text: string, label: string, w = 80): void {
  const seq = replay(text, w);
  for (let i = 1; i < seq.length; i++) {
    expect(
      seq[i]!,
      `${label}: 帧 ${i}（前缀 |${text.slice(0, i + 1)}|）回缩 ${seq[i - 1]} → ${seq[i]}`,
    ).toBeGreaterThanOrEqual(seq[i - 1]!);
  }
  expect(seq.at(-1), `${label}: 末帧行数 vs 定稿`).toBe(MarkdownDoc.of(text).rowsFor(w).length);
}

describe('尾行门控翻档（L212 ① + L220 ⑥）——shouldSuppressPendingPreview(pendingLine, openParagraph)', () => {
  it('【修前红】表外含竖线 / 裸列表符 / 非 setext 水平分隔线与强调前缀（无开放段落）：预览为单行段落、稳定面不推进', () => {
    for (const partial of [
      '| partial header',
      '-',
      '- ',
      '1.',
      '1. ',
      '+',
      '* ',
      '5)',
      '*** x',
      '--- x',
      '--',
      '===',
      '___',
      '**',
      '_ _ _',
    ]) {
      const s = new StreamingMarkdown();
      s.update(partial);
      expect(plainRows(s, 40), `partial=${JSON.stringify(partial)}`).toEqual([partial.trimEnd()]);
      expect(s.stableLineCount(40), `partial=${JSON.stringify(partial)}`).toBe(0);
    }
  });

  it('紧跟开放段落：完整抑制 setext 下划线候选（含无空白单 - 与带尾随空白形）；单 - 追加空白 / 追加非 - 字符放行', () => {
    // 维持抑制——换行即被消费为 0 新增视觉行（防 2→1 回缩）
    for (const partial of ['-', '--', '---', '=', '= ', '==', '-- ']) {
      const s = new StreamingMarkdown();
      s.update(`文段\n${partial}`);
      expect(plainRows(s, 40), `partial=${JSON.stringify(partial)}`).toEqual(['文段']);
      expect(s.stableLineCount(40)).toBe(1);
    }
    // 例外两形放行：^-[ \t]+$（isEmptyListMarkerLine 守卫成立——换行即空列表项）；追加非 - 字符脱离候选
    for (const [partial, expected] of [
      ['- ', '-'], // 预览行去尾空白
      ['-  ', '-'],
      ['- x', '- x'],
      ['-x', '-x'],
      ['=-', '=-'],
    ] as const) {
      const s = new StreamingMarkdown();
      s.update(`文段\n${partial}`);
      expect(plainRows(s, 40), `partial=${JSON.stringify(partial)}`).toEqual(['文段', expected]);
      expect(s.stableLineCount(40)).toBe(1);
    }
    // 直呼面：上下文入参缺省 false（既有直呼锁同律）
    expect(shouldSuppressPendingPreview('-')).toBe(false);
    expect(shouldSuppressPendingPreview('-', true)).toBe(true);
    expect(shouldSuppressPendingPreview('- ', true)).toBe(false);
    expect(shouldSuppressPendingPreview('--', true)).toBe(true);
    expect(shouldSuppressPendingPreview('-x', true)).toBe(false);
    expect(shouldSuppressPendingPreview('===', false)).toBe(false);
  });

  it('维持静默：R107 定义行与 [label]: 前缀（[^...]: 不抑制）、围栏起手、缩进 / 引用起首、表内 / 表头后 / 围栏内', () => {
    expect(shouldSuppressPendingPreview('[1]: https://x')).toBe(true);
    expect(shouldSuppressPendingPreview('[a]: https://x')).toBe(true);
    expect(shouldSuppressPendingPreview('[a]:', true)).toBe(true);
    expect(shouldSuppressPendingPreview('[^1]: x')).toBe(false);
    for (const [committed, partial] of [
      ['', '```ts'],
      ['', '~~~py'],
      ['', '`'],
      ['', '``'],
      ['', '  indented'],
      ['', '> quoted'],
      ['```ts\n', 'const x = 1;'],
      ['```markdown\n', 'partial inside md fence | a |'],
      ['| A | B |\n| --- | --- |\n', 'partial row'],
      ['| A | B |\n', '---'],
    ] as const) {
      const s = new StreamingMarkdown();
      s.update(committed);
      const baseRows = plainRows(s, 40);
      const baseStable = s.stableLineCount(40);
      s.update(committed + partial);
      expect(plainRows(s, 40), `committed=${JSON.stringify(committed)} partial=${JSON.stringify(partial)}`).toEqual(
        baseRows,
      );
      expect(s.stableLineCount(40)).toBe(baseStable);
    }
  });
});

describe('单行 paragraph 预览构造——逐字符前缀回放可见行数单调不回缩（L220 ⑥）', () => {
  it('【修前红】列表项起粗体 / 负数 / 小数 / 任务项 / 嵌套空子列表（递归解析为嵌套空子列表项的 2→1 根除）', () => {
    expectMonotonic('- **粗体项** 正文\n', '列表起粗体');
    expectMonotonic('1. *斜体项* 正文\n', '有序起斜体');
    expectMonotonic('- [ ] 任务项正文\n', '任务项');
    expectMonotonic('- - 嵌套项正文\n', '嵌套列表');
    expectMonotonic('- 1. 有序嵌套项\n', '有序嵌套');
    expectMonotonic('- -5 负数项\n', '负数');
    expectMonotonic('3. 1.5 小数项\n', '小数');
  });

  it('【修前红】含竖线标题 / 列表项中途不翻块（3→2→3 弹跳根除）', () => {
    expectMonotonic('# A | B\n', '标题含竖线');
    expectMonotonic('- A | B\n', '列表项含竖线');
    expectMonotonic('前文一段\n\n- 项 | 另一半\n', '段落后列表项含竖线');
  });

  it('【修前红】带空格或混符水平线候选（HR_RE 失配 3→2 根除）；**~~~ 不误翻围栏', () => {
    expectMonotonic('前文\n\n_ _ _note\n', '下划线混空格');
    expectMonotonic('前文\n\n***-a\n', '星号混符');
    expectMonotonic('- a\n- --x\n', '列表项内混符');
    expectMonotonic('**~~~\n', '粗体起手接波浪线');
    expectMonotonic('前文\n\n**~~~\n', '段落后粗体起手接波浪线');
  });

  it('行尾硬换行标记形预览 1 行 = 定稿（行内预处理同定稿段落收行位剥除）', () => {
    for (const text of ['行尾硬换行\\\n', '行尾硬换行  \n']) {
      const s = new StreamingMarkdown();
      s.update(text.slice(0, -1));
      expect(plainRows(s, 80)).toEqual(['行尾硬换行']);
      s.update(text);
      expect(plainRows(s, 80)).toEqual(['行尾硬换行']);
    }
  });

  it('多行段落尾行预览仍不与前序已提交段落合并重折（独立预览语义维持）', () => {
    const s = new StreamingMarkdown();
    s.update('alpha\nbeta');
    expect(plainRows(s, 60)).toEqual(['alpha', 'beta']);
    expect(s.stableLineCount(60)).toBe(1);
    s.update('alpha\nbeta\ngamma');
    expect(plainRows(s, 60)).toEqual(['alpha', 'beta', 'gamma']);
    expect(s.stableLineCount(60)).toBe(2);
  });
});

describe('预览空距按定稿同判取诸可能未来下界（previewGapRows）', () => {
  it('【修前红】容器段落尾惰性续行下界：逐帧不回缩', () => {
    expectMonotonic('- a\n1.5\n', '列表项后纯数字续行');
    expectMonotonic('- item\ncontinued\n', '列表项惰性续行');
    expectMonotonic('- a\n*** x\n', '列表项后混符续行');
    expectMonotonic('> quote\ncontinued\n', '引用块惰性续行');
    expectMonotonic('- a\n1.5\n2.5\n', '多行续行');
  });

  it('紧跟单视觉行 list-item：不论是否隔空行，裸列表符 / 含竖线完整列表项 / 任务项 / 纯数字前缀零空距', () => {
    for (const committed of ['- a\n', '- a\n\n']) {
      for (const partial of ['- ', '1', '- A | B', '- [ ] t', '+ ', '2) ']) {
        const s = new StreamingMarkdown();
        s.update(committed);
        const base = plainRows(s, 40).length;
        s.update(committed + partial);
        expect(
          plainRows(s, 40).length,
          `committed=${JSON.stringify(committed)} partial=${JSON.stringify(partial)}`,
        ).toBe(base + 1); // 零空距——多恰 1 行（预览行）
      }
    }
    // 纯数字前缀演变为有序项：预览与定稿同行距
    const s = new StreamingMarkdown();
    s.update('- a\n\n1');
    expect(plainRows(s, 40)).toEqual(['• a', '1']);
    s.update('- a\n\n1.\n');
    expect(plainRows(s, 40)).toEqual(['• a', '1.']);
    s.update('- a\n\n1. 项\n');
    expect(plainRows(s, 40).length).toBe(2);
  });

  it('断出容器的新块起手（当下与追加一个正文延展字符后皆判新块）仍取空距 1；# 立刻换行因非标题取 0', () => {
    const s = new StreamingMarkdown();
    s.update('- a\n# 标题');
    expect(plainRows(s, 40)).toEqual(['• a', '', '# 标题']); // 空距 1
    const hash = new StreamingMarkdown();
    hash.update('- a\n#');
    expect(plainRows(hash, 40)).toEqual(['• a', '#']); // 空距 0（trimEnd 后非标题——惰性并入）
    // 引用起首维持静默（缩进 / 引用起首不预览）——断出容器的空距归换行定稿
    const quote = new StreamingMarkdown();
    quote.update('- a\n> 引用');
    expect(plainRows(quote, 40)).toEqual(['• a']);
    const item = new StreamingMarkdown();
    item.update('- a\n- 项');
    expect(plainRows(item, 40)).toEqual(['• a', '- 项']); // 预览为单行段落原文；零空距——换行定稿成相邻单视觉行列表项（blockGap 0）
    const fence = new StreamingMarkdown();
    fence.update('- a\n```');
    expect(plainRows(fence, 40)).toEqual(['• a']); // 围栏起手维持静默
  });

  it('空 list-item 后取 0', () => {
    const s = new StreamingMarkdown();
    s.update('-\nx');
    expect(plainRows(s, 40)).toEqual(['•', 'x']);
  });
});

describe('行内未闭合预览防折行回缩（L220 ⑥——仅作用于单行 paragraph 的 parseInline 输入）', () => {
  it('【修前红】未闭合行内链接截停于 ( 前：目的串不出、闭合后仅 label；图片同形', () => {
    const url = 'https://example.com/very/long/url/path/that/keeps/going/on';
    const seq = replay(`见 [文档](${url})`);
    for (const n of seq) expect(n).toBe(1); // 全程单行（目的串未闭合期不呈现）
    const s = new StreamingMarkdown();
    s.update(`见 [文档](${url}`);
    expect(plainRows(s, 80)).toEqual(['见 [文档]']);
    s.update(`见 [文档](${url})`);
    expect(plainRows(s, 80)).toEqual(['见 文档']);
    const img = new StreamingMarkdown();
    img.update(`![图示](${url}`);
    expect(plainRows(img, 80)).toEqual(['![图示]']);
    img.update(`![图示](${url})`);
    expect(plainRows(img, 80)).toEqual(['图示']);
    // 行内代码 span 内的 [a](b 不截停（闭合 span 字面）；未闭合反引号不成 span——其后的未闭合链接照常截停
    const code = new StreamingMarkdown();
    code.update('`[a](b`');
    expect(plainRows(code, 80)).toEqual(['[a](b']);
    code.update('`[a](b');
    expect(plainRows(code, 80)).toEqual(['`[a]']);
  });

  it('【修前红】孤立 ** / *** 开定界符剥隐：行首起手不占宽、其后正文到达不增行', () => {
    expect(replay(`**${'a'.repeat(80)}`).every((n) => n === 1)).toBe(true);
    expect(replay(`***${'a'.repeat(80)}`).every((n) => n === 1)).toBe(true);
    const s = new StreamingMarkdown();
    s.update('**粗体起手');
    expect(plainRows(s, 80)).toEqual(['粗体起手']);
    s.update('**粗体起手**');
    expect(plainRows(s, 80)).toEqual(['粗体起手']);
    // a**b 中间态剥隐（左翼判据与 inline.ts 同式——两翼皆字母的开定界符）
    s.update('a**b');
    expect(plainRows(s, 80)).toEqual(['ab']);
    s.update('a**b**c');
    expect(plainRows(s, 80)).toEqual(['abc']);
  });

  it('不剥范围：行内代码 span 内、反斜杠转义、单 *、≥ 4 枚、行尾 **（后无正文）', () => {
    const s = new StreamingMarkdown();
    s.update('`**x**`');
    expect(plainRows(s, 80)).toEqual(['**x**']); // code span 字面
    s.update('\\**x');
    expect(plainRows(s, 80)).toEqual(['**x']); // 转义星字面 + 单 * 不剥
    s.update('*x');
    expect(plainRows(s, 80)).toEqual(['*x']);
    s.update('****x');
    expect(plainRows(s, 80)).toEqual(['****x']);
    s.update('abc**');
    expect(plainRows(s, 80)).toEqual(['abc**']);
    // 门控与空距判定用原始尾行——剥隐不前置：**~~~ 不被剥成 ~~~ 误触围栏抑制
    const tilde = new StreamingMarkdown();
    tilde.update('**~~~');
    expect(plainRows(tilde, 80)).toEqual(['~~~']);
  });

  it('定稿字节一致：MarkdownDoc 渲染字节与基线哈希逐字节相同（定稿路径零改动）', () => {
    const corpus: readonly string[] = [
      '# 标题 | 带竖线\n\n段落一 **粗体** 与 *斜体* 及 ***粗斜体*** 尾。\n\n- * 列表起粗体\n- - 嵌套空项\n- 1. 有序嵌套\n- [ ] 任务项\n- [x] 已完成任务\n\n1. 第一项\n2) 第二项\n\n> 引用一\n> 引用二\n\n---\n\n***\n\n___\n\n```ts\nconst a = 1;\n```\n\n| 左 | 右 |\n| :- | -: |\n| 单元 | 2 |\n\n[链接](https://example.com/a) 与 ![图](https://example.com/a.png) 及 <https://e> 与 [引用][r]\n\n[r]: https://example.com/r\n\n尾行硬换行  \n次行\\\n三行\n',
      '文\n--\n\n文二\n===\n\n-setext 守卫后列表\n\n    缩进四空格\n\n~ ~~ 删除线~~ ~\n\n`行内码 **不剥**` 与 \\*转义\\*\n',
      '一段较长的正文用于折行测试它包含很多很多汉字以至于在八十列下会折成多行并且夹杂 English words 和数字 1234567890 以及标点，。！？；：……——「」『』（）【】《》。\n\n- 项一继续很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长\n- 项二\n  - 子项\n\n    项内代码\n\n收尾。\n',
    ];
    // 基线哈希（修前 MarkdownDoc 渲染字节——sha256 前 16 hex；宽 80 / 40 / 20）
    const baseline = [
      ['fb4c25a1ae7d7a28', 'fb4c25a1ae7d7a28', 'b452cd78e376525a'],
      ['679a54e037c74513', '679a54e037c74513', '2766d823889933c4'],
      ['191f418c5c3e65b9', '7e82914d29cfb6ba', '4ed03dc0dda52e52'],
    ];
    for (const [i, text] of corpus.entries()) {
      for (const [j, w] of [80, 40, 20].entries()) {
        const bytes = MarkdownDoc.of(text)
          .rowsFor(w)
          .map((row) => styledLineToAnsi(docRowToStyledLine(row, w)))
          .join('\n');
        expect(createHash('sha256').update(bytes).digest('hex').slice(0, 16), `语料 ${i} 宽 ${w}`).toBe(
          baseline[i]![j],
        );
      }
    }
  });

  it('流式末帧（全文已提交）与定稿渲染逐字节一致（同一输入流式期与定稿渲染的一致性）', () => {
    const corpus: readonly string[] = [
      '- **粗体项** 正文\n- 1.5 小数\n- [ ] 任务项\n',
      '# A | B\n\n前文 | 后文\n',
      '前文\n\n_ _ _note\n\n***-a\n',
      '> quote\ncontinued\n\n- a\n1.5\n',
      '见 [文档](https://example.com/x) 与 a**b**c。\n',
    ];
    for (const text of corpus) {
      const s = new StreamingMarkdown();
      s.update(text);
      const w = 80;
      const streaming = s
        .rowsFor(w)
        .map((row) => styledLineToAnsi(docRowToStyledLine(row, w, s.startColumn)))
        .join('\n');
      const finalDoc = MarkdownDoc.of(text);
      const finalBytes = finalDoc
        .rowsFor(w)
        .map((row) => styledLineToAnsi(docRowToStyledLine(row, w, finalDoc.startColumn)))
        .join('\n');
      expect(streaming).toBe(finalBytes);
    }
  });
});

describe('已知折行边界白名单（L220 ⑥ (a)(b)(c) 登记——恰压折行边界的瞬态收缩维持，不作回折缺陷）', () => {
  /** 回放序列的回缩点集（`帧位:前→后`——帧位 = 前缀长 − 1；空集 = 全程单调） */
  const dipsOf = (seq: readonly number[]): string[] => {
    const dips: string[] = [];
    for (let i = 1; i < seq.length; i++) {
      if (seq[i]! < seq[i - 1]!) dips.push(`${i}:${seq[i - 1]}→${seq[i]}`);
    }
    return dips;
  };
  /** 白名单语料（宽 80）：每条恰含登记的一处（或两处——R107 前缀抑制叠加）回缩，形态与登记一致 */
  const cases: ReadonlyArray<readonly [string, string, readonly string[]]> = [
    // (a) 其二——孤立开定界符的剥隐起效帧：行尾字面 ** / *** 跑在首枚正文字符到达时转剥隐、净缩 2–3 列
    ['(a) ** 成形起剥', 'a'.repeat(79) + '**x', ['81:2→1']],
    ['(a) *** 成形起剥', 'a'.repeat(78) + '***x', ['81:2→1']],
    // (b) 非剥隐范围闭合去壳：_ 族（须前隔空白）/ 单 * / 行内代码 / 删除线 / HTML 实体
    ['(b) _ 族', 'a'.repeat(78) + ' _x_', ['81:2→1']],
    ['(b) __ 族', 'a'.repeat(77) + ' __x__', ['81:2→1']],
    ['(b) ___ 族', 'a'.repeat(76) + ' ___x___', ['81:2→1']],
    ['(b) 单 *', 'a'.repeat(79) + '*x*', ['81:2→1']],
    ['(b) 行内代码', 'a'.repeat(79) + '`x`', ['81:2→1']],
    ['(b) 删除线', 'a'.repeat(77) + '~~x~~', ['81:2→1']],
    ['(b) HTML 实体', 'a'.repeat(77) + '&amp;', ['81:2→1']],
    // (b) 截停规则暂留壳的闭合去壳（LabelOnly 档链接 / 图片）与不在截停范围的引用式 / 快捷引用 / 自动链接
    ['(b) 链接壳去壳', 'a'.repeat(78) + '[文](https://example.com)', ['101:2→1']],
    ['(b) 图片壳去壳', 'a'.repeat(76) + '![alt](https://example.com/a.png)', ['108:2→1']],
    [
      '(b) 引用式去壳（叠 R107 前缀抑制）',
      '[ref]: https://example.com/x\n\n' + 'a'.repeat(72) + ' [文][ref]',
      ['5:1→0', '110:2→1'],
    ],
    [
      '(b) 快捷引用去壳（叠 R107 前缀抑制）',
      '[foo]: https://example.com\n\n' + 'a'.repeat(77) + '[foo]',
      ['5:1→0', '109:2→1'],
    ],
    ['(b) 自动链接去壳', 'a'.repeat(71) + '<https://e>', ['81:2→1']],
    // (c) 换行定稿瞬间的已知收缩：标记前缀抽离 / 多空格标记归一 / 任务标记转勾选框 / 水平线转 em-dash
    ['(c) 超宽首词列表项标记抽离 3→2', '- ' + 'a'.repeat(100) + '\n', ['102:3→2']],
    ['(c) 超宽首词列表项标记抽离 4→3', '- ' + 'a'.repeat(170) + '\n', ['172:4→3']],
    ['(c) 超宽首词标题标记抽离 3→2', '# ' + 'a'.repeat(100) + '\n', ['102:3→2']],
    ['(c) 多空格标记归一 ###', '###   ' + 'a'.repeat(76) + '\n', ['82:2→1']],
    ['(c) 多空格标记归一 -', '-   ' + 'a'.repeat(78) + '\n', ['82:2→1']],
    ['(c) 多空格标记归一 1.', '1.   ' + 'a'.repeat(77) + '\n', ['82:2→1']],
    ['(c) 任务标记转勾选框', '- [ ] ' + 'a'.repeat(75) + '\n', ['81:2→1']],
    ['(c) 水平线转 em-dash', '-'.repeat(100) + '\n', ['100:2→1']],
  ];

  it('逐条：回缩点集与登记一致（每处恰缩 1 行；白名单之外零回缩——上方单调锁的豁免面即本表）', () => {
    for (const [label, text, dips] of cases) {
      const seq = replay(text);
      expect(dipsOf(seq), label).toEqual([...dips]);
      for (const dip of dips) {
        const [, from, to] = /(\d+)→(\d+)/.exec(dip)!;
        expect(Number(from) - Number(to), `${label}: ${dip} 应恰缩 1 行`).toBe(1);
      }
      // 定稿行数与末帧一致（换行定稿后流式面 = 定稿面——未换行的待定尾行语料不比）
      if (text.endsWith('\n')) {
        expect(seq.at(-1), `${label}: 末帧 vs 定稿`).toBe(MarkdownDoc.of(text).rowsFor(80).length);
      }
    }
  });
});
