/**
 * layout 件测试（折行布局算术——禁则/消毒与 width 件三引擎同律锁）。
 */
import { describe, expect, it } from 'vitest';
import { stringWidth, wrapText } from '../../engine/index.js';
import { DEFAULT_THEME } from '../theme/index.js';
import {
  layoutParts,
  layoutPlain,
  layoutSpans,
  prefixCells,
  rowWidth,
  spansWidth,
  type StyledGrapheme,
} from './layout.js';
import { MarkdownDoc } from './markdown.js';

/** 行集 → 纯串数组（断言辅助——字素行拼接回字符串对拍 wrapText 同律） */
const joined = (rows: StyledGrapheme[][]): string[] => rows.map((row) => row.map((c) => c.grapheme).join(''));

describe('layoutParts 折行（基线——承 width 三规则）', () => {
  it('宽字不悬挂 + 行首空格跳过 + 折点空格不转行', () => {
    expect(joined(layoutPlain('ab中', 3))).toEqual(['ab', '中']);
    expect(joined(layoutPlain('aaa bbb ccc', 3))).toEqual(['aaa', 'bbb', 'ccc']);
  });
});

describe('CJK 折行禁则（kinsoku——与 wrapText 同律）', () => {
  it('行首禁则：闭合标点不可起行（回送前行末字素）', () => {
    expect(joined(layoutPlain('模型回答了问题（详见下文）', 8))).toEqual(['模型回答', '了问题', '（详见下', '文）']);
  });

  it('行尾禁则：开括号不可收行（推下开行）', () => {
    expect(joined(layoutPlain('a（bc', 3))).toEqual(['a', '（b', 'c']);
  });

  it('回送图素携样式跨折行保持（carry 不丢 style）', () => {
    // 「b」加粗、「）cd」斜体：折点后 ） 禁起行 → 加粗 b 回送下移，样式随图素原样携带
    const rows = layoutParts(
      [
        { text: 'ab', style: { bold: true } },
        { text: '）cd', style: { italic: true } },
      ],
      3,
    );
    expect(joined(rows)).toEqual(['a', 'b）', 'cd']);
    expect(rows[1]![0]!.style?.bold).toBe(true); // 回送字素保原样式（不随新行重着色）
    expect(rows[1]![1]!.style?.italic).toBe(true);
    expect(rows[2]![0]!.style?.italic).toBe(true);
  });

  it('禁则回送后行宽不越帽', () => {
    for (const row of layoutPlain('模型回答了问题（详见下文）', 8)) {
      expect(rowWidth(row)).toBeLessThanOrEqual(8);
    }
  });
});

describe('控制字符消毒（sanitizeDisplayText 同源）', () => {
  it('tab 缺省保留入行集（R121——8 列停靠行 aware）/ CR 剥除 / ESC 序列剥除', () => {
    // 修前红：展开两空格 'a  b'——2026-12-03 R121 翻档：`\t` 字素原样入行集，宽度账行 aware
    expect(joined(layoutPlain('a\tb', 12))).toEqual(['a\tb']);
    expect(rowWidth(layoutPlain('a\tb', 12)[0]!)).toBe(9); // a@0、tab→8、b@8 → 9
    expect(joined(layoutPlain('a\rb', 8))).toEqual(['ab']);
    expect(joined(layoutPlain('x\x1b[31my\x1b[0m', 8))).toEqual(['xy']);
  });
});

describe('R121 tab 8 列停靠——layoutParts 行 aware（startColumn 承接 gutter；三引擎同律）', () => {
  it('startColumn 承接 gutter：起列 2 下 tab@2 推到 8（advance 6）——行宽账与 wrapText 同律', () => {
    // bullet 槽 `• ` 前缀下内容 'ab\tc'：ab@2-3、tab@4 → 8、c@8（相对起列宽 7）；
    // 前缀拼装后整行自列 0 计宽 = 9（rowWidth 行 aware——与终端展开账一致）
    const rows = layoutPlain('ab\tc', 10, undefined, { startColumn: 2 });
    expect(joined(rows)).toEqual(['ab\tc']);
    expect(rowWidth([...prefixCells('  '), ...rows[0]!])).toBe(9);
    expect(stringWidth(`  ${wrapText('ab\tc', 10, { startColumn: 2, hangingIndent: false })[0]!}`)).toBe(9);
    expect(wrapText('ab\tc', 10, { startColumn: 2, hangingIndent: false })).toEqual(['ab\tc']);
    // 行满遇 tab 另起行、续行停靠位按续行起列重算：'abcdefghij\tk' @10 起 2 → ['abcdefghij', '\tk']（k@8）
    const wrapped = layoutPlain('abcdefghij\tk', 10, undefined, { startColumn: 2, hangingIndent: false });
    expect(joined(wrapped)).toEqual(['abcdefghij', '\tk']);
    expect(wrapText('abcdefghij\tk', 10, { startColumn: 2, hangingIndent: false })).toEqual(['abcdefghij', '\tk']);
    // 整停靠位放不下即另起行：'abcdefg\tX' @10 起 2 → g@8、tab@9 停靠位 16 越宽 → tab 前断、
    // 续行 tab@2 推 6 → X@8（三引擎同律）
    expect(joined(layoutPlain('abcdefg\tX', 10, undefined, { startColumn: 2, hangingIndent: false }))).toEqual([
      'abcdefg',
      '\tX',
    ]);
  });

  it('代码块行（hangingIndent 关）：含 tab 行按停靠位折行、行集携 \\t 原样、rowWidth 行 aware', () => {
    const rows = layoutParts([{ text: 'a\tb\tc', style: undefined }], 20, { hangingIndent: false });
    expect(joined(rows)).toEqual(['a\tb\tc']);
    expect(rowWidth(rows[0]!)).toBe(17); // a@0、tab→8、b@8、tab→16、c@16
    expect(spansWidth([{ text: 'a\tb' }])).toBe(9);
  });
});

describe('TUI 第四役批二同律（回送弹丢空格 / 整字独行 / 三族对拍锁）', () => {
  it('禁则回送弹丢空格：续行行首不悬挂空格（与 wrapText 同律）', () => {
    // 修前 ['ab',' 。']——被弹空格落新行行首（绕过行首空格跳过位）
    expect(joined(layoutPlain('ab 。', 3))).toEqual(['a', 'b。']);
    expect(joined(layoutPlain('a 。', 2))).toEqual(['a', '。']); // 弹丢后无解让位硬断
  });

  it('整字独行：width=1 遇双宽字素开新行整字承载（不丢字素）', () => {
    // 修前防御位整字丢弃——layoutPlain('你', 1) === ['']（字素消失）；
    // narrow-width 整字律例外契约（行恰一个字素且其宽 > cols 整字独行）回归
    expect(joined(layoutPlain('你', 1))).toEqual(['你']);
    expect(joined(layoutPlain('a你b', 1))).toEqual(['a', '你', 'b']);
    expect(joined(layoutPlain('😀你', 1))).toEqual(['😀', '你']); // emoji 双宽同律
    // 整字独行行宽可越帽（2 > 1）——这是唯一例外形，不越帽行恒 ≤ width
    expect(rowWidth(layoutPlain('你', 1)[0]!)).toBe(2);
  });

  it('三族对拍锁：wrapText 行集 === layoutPlain 拼接行集（trailing-space / carry / zero-width 族）', () => {
    // 单段文本（无 \n——layoutParts 的 LF 跳过与 wrapText 分段不对拍）、
    // 零宽族入列（挖掘 27 轮 [0] 判据统一后可对拍——行首空格跳过判据两引擎
    // 同为字素数 current.length===0）——其余形两引擎必须同行集
    const trailingSpace = ['abc ', 'hello world! ', 'a b c ', '一二三 ', 'ab ', 'ab   。', 'a  b  '];
    const carry = [
      'ab 。',
      '一二三四五］',
      '一二三四［五',
      '模型回答了问题（详见下文）',
      'ab）c',
      'a（bc',
      'ab  你',
      'a 。',
    ];
    // 零宽字素族（ZWSP/ZWNJ 按 0 列记账不剥除）：折点恰落在「空格+零宽游程」
    // 边界时行首空格跳过判据受烤——统一字素数判据后两引擎同行集
    const zeroWidth = ['é（b「c ​ 汉」a，字b', 'ab ​ cd', 'a​b‌ c', 'ab ​‌ c'];
    // w ≥ 2：全字素宽 ≤ 2 不触 wrapText 的超帽前置空行形（fold-from-empty）——
    // 可裸对拍；trailing-space 族同时锁「段尾不推空行」两引擎同守卫
    for (const w of [2, 3, 4, 5, 6, 7, 8, 10, 12]) {
      for (const t of [...trailingSpace, ...carry, ...zeroWidth]) {
        expect(wrapText(t, w), `t=${JSON.stringify(t)} w=${w}`).toEqual(joined(layoutPlain(t, w)));
      }
    }
    // width=1 族：两引擎折点空守卫（挖掘 26 轮 [0]）后均无幽灵空行形——
    // 裸对拍（旧形滤 '' 补偿随守卫终齐而撤——滤撤即收紧，幽灵复发直接红）
    for (const t of ['你', '你我', 'a你b', '你a', '😀你', 'ab', 'ab  你', '一二三四五］']) {
      expect(wrapText(t, 1), `t=${JSON.stringify(t)} w=1`).toEqual(joined(layoutPlain(t, 1)));
    }
  });

  it('零宽字素开行：行首空格不吞（挖掘 27 轮 [0]）——行首空格跳过判据统一字素数（三引擎同律）', () => {
    // 修前判据 used===0：折点吞空格收行（「c 后空格触发折——折点空格不转行）
    // 后零宽字素（0 列）入行使 used 仍 0 而 current 已非空，随后内容空格被
    // 误当折点空格吞掉且行界漂移（修前 layoutPlain(text,7)=["é（b「c","汉」a，",
    // "字b"]——第二行缺 ZWSP+空格、行界漂移多塞一字）；wrapText 判据
    // current.length===0 正确保留——被判据差异烘焙进 durable 行即持久内容
    // 丢失（docRowToStyledLine 烘焙面零宽按设计丢弃，被吞空格缺席不可复原）
    const text = 'é（b「c ​ 汉」a，字b';
    expect(joined(layoutPlain(text, 7))).toEqual(wrapText(text, 7));
    // 第二行必须以零宽字素+内容空格起（「 汉」——被吞空格在场即回归锚）
    expect(joined(layoutPlain(text, 7))[1]).toBe('​ 汉」');
  });

  it('折点空守卫同律：禁则弹空不推幽灵空行（挖掘 26 轮 [0]）', () => {
    // 修前 ['','a。']——弹丢空格+回送 a 把 current 弹空，无守卫推空行占位
    expect(joined(layoutPlain('a 。', 3))).toEqual(['a。']);
    // 段首空格全弹丢形——修前 ['','）','你']（R32 起续行按行首空白前缀宽悬挂——' 你'）
    expect(joined(layoutPlain('  ）你', 2))).toEqual(['）', ' 你']);
    // 与 wrapText 侧守卫同形同律（width 件已锁——此处锁 layout 侧不复发）
    expect(wrapText('a 。', 3)).toEqual(['a。']);
  });
});

describe('词优先折行 + URL 感知 + 悬挂缩进（2026-12-02 R32——L206 整字三原语条翻档；原语 engine wrap-words）', () => {
  it('长句按词断、超宽词字素切、折点行尾无空格（修前字素贪心切词）', () => {
    expect(joined(layoutPlain('Hello World', 8))).toEqual(['Hello', 'World']);
    expect(joined(layoutPlain('aa bbbbbbbbbb', 6))).toEqual(['aa', 'bbbbbb', 'bbbb']);
    expect(joined(layoutPlain('hello wonderful world foo bar', 11))).toEqual([
      'hello',
      'wonderful',
      'world foo',
      'bar',
    ]);
    for (const row of layoutPlain('hello wonderful world foo bar', 11))
      expect(row[row.length - 1]!.grapheme).not.toBe(' ');
  });

  it('混合行 URL 整体保留、样式与 href 随字素跨折行保持（修前 URL 任意字符处断开）', () => {
    const url = 'https://example.com/a/very/long/path';
    const rows = layoutSpans([{ text: 'see ' }, { text: url, underline: true, href: url }], 20, DEFAULT_THEME);
    // URL 比行宽还宽：独占新行后回退字素切（仍超宽 break_words），token 起点不与 'see' 同行
    expect(joined(rows)).toEqual(['see', 'https://example.com/', 'a/very/long/path']);
    for (const row of rows) {
      for (const g of row) {
        if (g.href !== undefined) {
          expect(g.href).toBe(url);
          expect(g.style?.underline).toBe(true);
        }
      }
    }
  });

  it('整行仅 URL：缺省 split 切到行宽内；urlOnly = unwrap 单行不预折（越宽——主屏交终端软折）', () => {
    const url = 'https://example.com/a/very/long/path/that/exceeds?query=1#frag';
    expect(joined(layoutPlain(url, 20))).toEqual([
      'https://example.com/',
      'a/very/long/path/tha',
      't/exceeds?query=1#fr',
      'ag',
    ]);
    const unwrapped = layoutParts([{ text: url, style: undefined, href: url }], 20, { urlOnly: 'unwrap' });
    expect(unwrapped).toHaveLength(1);
    expect(joined(unwrapped)).toEqual([url]);
    expect(rowWidth(unwrapped[0]!)).toBe(url.length);
  });

  it('悬挂缩进：续行补行首空白前缀宽的无样式空格；代码块行关档不加（R31）', () => {
    const rows = layoutPlain('    indented line that is long enough to wrap around here', 24);
    expect(joined(rows)).toEqual(['    indented line that', '    is long enough to', '    wrap around here']);
    expect(rows[1]!.slice(0, 4).every((c) => c.grapheme === ' ' && c.style === undefined)).toBe(true);
    expect(
      joined(
        layoutParts([{ text: '    indented line that is long enough to wrap around here', style: undefined }], 24, {
          hangingIndent: false,
        }),
      ),
    ).toEqual(['    indented line that', 'is long enough to wrap', 'around here']);
  });

  it('三引擎对拍之一：wrapText 行集 === layoutPlain 行集（词界 / URL / 悬挂缩进同律）', () => {
    const corpus = [
      'hello wonderful world foo bar',
      'Run npm run typecheck before commit please',
      'see https://example.com/a/very/long/path/that/exceeds?query=1#frag here',
      'https://example.com/a/very/long/path/that/exceeds?query=1#frag',
      '    indented line that is long enough to wrap around here',
      '运行 npm ci 安装依赖然后执行门禁',
      'a foo-barbaz',
      'abc「 world',
      '他说「 你好」然后走了',
      'x《 y',
      'a（ b',
      '引用「 空格」丢失',
      'abc「   world',
    ];
    // w ≥ 6：超宽前导缩进语料在 w ≤ 4 时 wrapText 有「悬挂缩进归零重折」特例、layoutPlain
    // 无（既有引擎差异，非 N1 辖）——对拍宽度维持原下界 6
    for (const w of [6, 8, 10, 11, 20, 24, 30]) {
      for (const t of corpus)
        expect(wrapText(t, w), `t=${JSON.stringify(t)} w=${w}`).toEqual(joined(layoutPlain(t, w)));
    }
  });

  it('【N1 修前红】MarkdownDoc.of("引用「 空格」丢失").rowsFor(6) 不丢开括号后空格、不黏词', () => {
    const rows = MarkdownDoc.of('引用「 空格」丢失')
      .rowsFor(6)
      .map((row) => row.map((c) => c.grapheme).join(''));
    // 修前（e3579c8）：["引用","「空","格」丢","失"] —— 「 与 空 之间空格被丢弃黏连
    expect(rows).toEqual(['引用', '「 空', '格」丢', '失']);
  });

  it('【N1 不变量锁】开括号 + 空格 + 词族 layoutPlain：开括号同行后继必为空白（不黏词）、行尾不留开括号', () => {
    for (const open of '（【「『〈《') {
      for (const w of [3, 4, 5, 6, 8]) {
        for (const text of [`abc${open} world`, `abc${open}   world`, `x${open} y`, `ab${open} cd`]) {
          const rows = joined(layoutPlain(text, w));
          const label = `${JSON.stringify(text)}@${w}`;
          for (const row of rows) {
            const at = row.indexOf(open);
            if (at >= 0 && at < row.length - 1 && !'（【「『〈《'.includes(row[at + 1]!)) {
              expect(/\s/.test(row[at + 1]!), `${label} 黏词 ${JSON.stringify(row)}`).toBe(true);
            }
          }
          expect(rows.join('').replace(/\s/g, ''), label).toBe(text.replace(/\s/g, ''));
        }
      }
    }
  });
});

describe('href 随字素携带（挖掘 36 轮〔5〕OSC-8——链接目标跨折行精确保持）', () => {
  it('折行跨段 href 保持：长 URL 折多行各字素同 href【修前红：StyledGrapheme 无 href 位】', () => {
    const url = 'https://example.com/' + 'a'.repeat(30);
    const rows = layoutParts([{ text: url, style: undefined, href: url }], 10);
    expect(rows.length).toBeGreaterThanOrEqual(2); // 确已折行（跨段保持才有意义）
    for (const row of rows) {
      for (const g of row) expect(g.href).toBe(url); // 字素级同 href（折行不裂链）
    }
  });

  it('layoutSpans span→part 传 href：链接 span 字素同 href、相邻 plain 段缺席', () => {
    const rows = layoutSpans(
      [{ text: '见 ' }, { text: '文档', underline: true, href: 'https://a.com' }],
      20,
      DEFAULT_THEME,
    );
    const flat = rows.flat();
    expect(flat.find((g) => g.grapheme === '文')?.href).toBe('https://a.com');
    expect(flat.find((g) => g.grapheme === '见')?.href).toBeUndefined(); // 非链段不染
  });

  it('spansWidth 零涉：href 不入宽算术（有无 href 同宽）', () => {
    const plain = [{ text: 'https://a.com/x' }];
    const linked = [{ text: 'https://a.com/x', href: 'https://a.com/x' }];
    expect(spansWidth(linked)).toBe(spansWidth(plain));
  });
});

describe('R08 行内 code 去反引号定界（对标来源 codex code() 裸文本——07 篇 L207 翻档注连带件）', () => {
  it('spansWidth 不计定界两列、layoutSpans 不并反引号 part（修前：宽 +2、行内多两粒 dim 反引号）', () => {
    const spans = [{ text: 'a ' }, { text: 'x', code: true }, { text: ' b' }];
    expect(spansWidth(spans)).toBe(5); // 修前 7
    const rows = layoutSpans(spans, 20, DEFAULT_THEME);
    expect(joined(rows)).toEqual(['a x b']); // 修前 ['a `x` b']
    const flat = rows.flat();
    expect(flat.some((g) => g.grapheme === '`')).toBe(false);
    expect(flat.every((g) => g.style?.dim !== true)).toBe(true); // 无 dim 定界位
    expect(flat[2]?.style?.fg).toBe(DEFAULT_THEME.codeInline); // code 字素键色维持
    expect(flat[0]?.style).toBeUndefined(); // 非链非码段零样式
  });

  it('折行算术随定界退役：code 段宽 = 原文宽（折点不再被两列定界推移）', () => {
    // 修前 'aaaa `bbbb`'（11 列）按字素硬折为 ['aaaa `bb', "bb`'"]；去定界后 9 列——折行引擎取词优先
    // （R32 并入后合流）：'aaaa' 与 'bbbb' 并排 9 列超宽 8 → 各占一行
    const rows = layoutSpans([{ text: 'aaaa ' }, { text: 'bbbb', code: true }], 8, DEFAULT_THEME);
    expect(joined(rows)).toEqual(['aaaa', 'bbbb']);
    expect(rows[1]!.every((g) => g.style?.fg === DEFAULT_THEME.codeInline)).toBe(true); // 折行样式随字素保持
  });
});
