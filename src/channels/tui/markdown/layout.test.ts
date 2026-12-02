/**
 * layout 件测试（折行布局算术——禁则/消毒与 width 件三引擎同律锁）。
 */
import { describe, expect, it } from 'vitest';
import { wrapText } from '../../engine/index.js';
import { DEFAULT_THEME } from '../theme/index.js';
import { layoutParts, layoutPlain, layoutSpans, rowWidth, spansWidth, type StyledGrapheme } from './layout.js';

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
  it('tab 展开 2 空格 / CR 剥除 / ESC 序列剥除', () => {
    expect(joined(layoutPlain('a\tb', 8))).toEqual(['a  b']);
    expect(joined(layoutPlain('a\rb', 8))).toEqual(['ab']);
    expect(joined(layoutPlain('x\x1b[31my\x1b[0m', 8))).toEqual(['xy']);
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
    // 段首空格全弹丢形——修前 ['','）','你']
    expect(joined(layoutPlain('  ）你', 2))).toEqual(['）', '你']);
    // 与 wrapText 侧守卫同形同律（width 件已锁——此处锁 layout 侧不复发）
    expect(wrapText('a 。', 3)).toEqual(['a。']);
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
    // 修前 'aaaa `bbbb`'（11 列）折为 ['aaaa `bb', "bb`'"]；去定界后 9 列折为 ['aaaa bbb', 'b']
    const rows = layoutSpans([{ text: 'aaaa ' }, { text: 'bbbb', code: true }], 8, DEFAULT_THEME);
    expect(joined(rows)).toEqual(['aaaa bbb', 'b']);
    expect(rows[1]!.every((g) => g.style?.fg === DEFAULT_THEME.codeInline)).toBe(true); // 折行样式随字素保持
  });
});
