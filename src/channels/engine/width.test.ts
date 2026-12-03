/**
 * width 件测试（07 引擎节件 2——字素四规则 + 整字三原语）。
 */
import { describe, expect, it } from 'vitest';
import {
  ellipsize,
  graphemeWidth,
  isLineEndProhibited,
  isLineStartProhibited,
  sanitizeDisplayText,
  splitGraphemes,
  stringWidth,
  tabStopAdvance,
  truncateToWidth,
} from './width.js';
// R32 起整字换行 wrapText 迁入 wrap-words 件（宽度度量件测试面仍在此——三原语同测）
import { wrapGraphemes, wrapText } from './wrap-words.js';

describe('字素级宽度四规则', () => {
  it('规则①：EAW wide/fullwidth 码点 → 2（CJK / 全角标点）', () => {
    expect(graphemeWidth('中')).toBe(2);
    expect(graphemeWidth('ｚ')).toBe(2); // fullwidth 全角字母
    expect(graphemeWidth('！')).toBe(2); // 全角叹号 U+FF01
  });

  it('规则①反面：narrow / neutral → 1', () => {
    expect(graphemeWidth('a')).toBe(1);
    expect(graphemeWidth('±')).toBe(1); // neutral 数学符号
  });

  it('决策面自持：ambiguous → 1（中西混排取舍注释在案）', () => {
    expect(graphemeWidth('⊙')).toBe(1); // U+2299 ambiguous——本仓按窄计
    expect(graphemeWidth('→')).toBe(1); // U+2192 ambiguous
  });

  it('规则②：含 VS16 → 2（窄基字符 + emoji 呈现形）', () => {
    expect(graphemeWidth('✓️')).toBe(2); // U+2713 neutral + VS16 → 2
  });

  it('规则③：恰一对 Regional Indicator → 2（旗帜）', () => {
    expect(graphemeWidth('🇨🇳')).toBe(2); // 🇨🇳
  });

  it('规则③反面：孤立单 RI → 1（不成对不判宽）', () => {
    expect(graphemeWidth('🇦')).toBe(1); // 孤立 RI A
  });

  it('规则④：ZWJ 家族单一字素 → 2（家庭 emoji 三人合成一字素）', () => {
    expect(graphemeWidth('👨‍👩‍👧')).toBe(2);
  });
});

describe('splitGraphemes（Intl.Segmenter 模块级单例）', () => {
  it('字素不撕裂：ZWJ 家族 / 旗帜 / 肤色修饰各为单元素', () => {
    const zs = '👨‍👩‍👧'; // 家庭 = 一字素
    expect(splitGraphemes(`a${zs}b`)).toEqual(['a', zs, 'b']);
    const flag = '🇨🇳'; // 旗帜 = 一字素
    expect(splitGraphemes(flag)).toHaveLength(1);
    const toned = '👍🏿'; // 👍 + U+1F3FF 深肤色修饰 = 一字素
    expect(splitGraphemes(toned)).toHaveLength(1);
  });

  it('空串 → 空数组', () => {
    expect(splitGraphemes('')).toEqual([]);
  });
});

describe('整字三原语', () => {
  it('测宽：全串字素宽度和', () => {
    expect(stringWidth('a中b')).toBe(4); // 1 + 2 + 1
    expect(stringWidth('')).toBe(0);
  });

  it('按宽截断：宽字跨界整字丢弃不产半字', () => {
    expect(truncateToWidth('a中b', 3)).toBe('a中'); // 恰可容
    expect(truncateToWidth('a中b', 2)).toBe('a'); // 剩 1 列放不下「中」——整字丢弃
    expect(truncateToWidth('中文', 1)).toBe(''); // 首字即放不下
    expect(truncateToWidth('abc', 0)).toBe(''); // 零宽防御
  });

  it('整字换行：行末剩一列遇双宽字素整字下移、第二列不悬挂', () => {
    expect(wrapText('ab中', 3)).toEqual(['ab', '中']); // 2+2>3 → 「中」整字下移
    expect(wrapText('中文abc', 4)).toEqual(['中文', 'abc']);
    expect(wrapText('aaaa', 2)).toEqual(['aa', 'aa']);
  });

  it('整字换行：显式换行强制断行（段语义保留、空行保留）', () => {
    expect(wrapText('a\nb', 10)).toEqual(['a', 'b']);
    expect(wrapText('a\n\nb', 10)).toEqual(['a', '', 'b']);
  });

  it('整字换行：ZWJ 家族跨行不撕裂', () => {
    const zs = '👨‍👩‍👧';
    expect(wrapText(`x${zs}`, 1)).toEqual(['x', zs]); // 宽 2 字素不被切半
  });
});

describe('CJK 折行禁则（kinsoku——三引擎同律单源）', () => {
  it('行首禁则：全角闭合标点不可起行（回送前行末字素）', () => {
    // 13 字素全 2 宽、cols=8：纯宽折点在「了」后，但「）」「。」等不可起行
    expect(wrapText('模型回答了问题（详见下文）', 8)).toEqual(['模型回答', '了问题', '（详见下', '文）']);
  });

  it('行首禁则：半角尾随句号同律（a。不可拆尾字起行）', () => {
    expect(wrapText('aaaaaaaaaa。', 10)).toEqual(['aaaaaaaaa', 'a。']);
  });

  it('行尾禁则：全角开括号不可收行（推下开行）', () => {
    // 旧形 ['a（','bc']——开括号悬挂行尾；禁则后开括号随折点下移
    expect(wrapText('a（bc', 3)).toEqual(['a', '（b', 'c']);
  });

  it('禁则谓词单源：行首禁则集 / 行尾禁则集', () => {
    for (const ch of '）】」』、。，！？：；…') {
      expect(isLineStartProhibited(ch)).toBe(true);
    }
    expect(isLineStartProhibited('a')).toBe(false);
    expect(isLineStartProhibited('中')).toBe(false);
    for (const ch of '（【「『') {
      expect(isLineEndProhibited(ch)).toBe(true);
    }
    expect(isLineEndProhibited('b')).toBe(false);
    expect(isLineEndProhibited('。')).toBe(false); // 闭合标点可收行（只禁起行）
  });

  it('禁则回送可让位：回送后行不越帽（回送 b 使 ）非行首）', () => {
    // cols=3：折点在 b 后、）将起行——回送 b 下移后 [b,）] 恰 3 列容得下
    expect(wrapText('ab）c', 3)).toEqual(['a', 'b）', 'c']);
  });

  it('禁则让位硬断：回送后行宽超帽即放弃（不无限回送）', () => {
    // cols=2 恰容一禁则字：回送 b 得 [b,）]=3>2 放弃——硬断于原折点（原形保留）
    expect(wrapText('ab）c', 2)).toEqual(['ab', '）', 'c']);
    // 全禁则字序列：current 回空即放弃——不无限回送不挂死
    expect(wrapText('）））', 2)).toEqual(['）', '）', '）']);
  });
});

describe('TUI 第四役批二（tab 记宽 / 段尾尾推守卫 / 禁则扩集 / 回送弹丢空格）', () => {
  it('tab 8 列停靠（R121 翻档——2026-09-21 批「记 2」不再适用）：graphemeWidth 记 0、列推进行 aware（修前红：记 2 / 5）', () => {
    // tab 无固有列宽：单素面记 0（codex display_width("\t") 同值）；推进经
    // tabStopAdvance 到下一个 8 列停靠位——列 0 / 3 / 7 的 tab 停靠位恒 8
    expect(graphemeWidth('\t')).toBe(0);
    expect(tabStopAdvance(0)).toBe(8);
    expect(tabStopAdvance(3)).toBe(5);
    expect(tabStopAdvance(7)).toBe(1);
    expect(0 + tabStopAdvance(0)).toBe(8);
    expect(3 + tabStopAdvance(3)).toBe(8);
    expect(7 + tabStopAdvance(7)).toBe(8);
    // stringWidth 行 aware：自起列累进、tab 按停靠位、startColumn 承接 gutter
    expect(stringWidth('a\tbc')).toBe(10); // 1 + 7 + 2
    expect(stringWidth('\t')).toBe(8);
    expect(stringWidth('a\tb', 3)).toBe(6); // 起 3：a→4、tab→8、b→9
    expect(stringWidth('ab\t\tcd')).toBe(18); // ab→2、tab→8、tab→16、cd→18
    expect(stringWidth('a\tb')).toBe(9);
    // truncateToWidth 同律：tab 行 aware 计宽（a@0 → tab 推 7 → 恰满 8）、整素跨界丢弃
    expect(truncateToWidth('a\tbc', 7)).toBe('a'); // tab 需推到 8 → 越帽整素丢
    expect(truncateToWidth('a\tbc', 8)).toBe('a\t');
    expect(truncateToWidth('a\tbc', 9)).toBe('a\tb'); // 停靠后恰余 1 列容不下 c
    expect(truncateToWidth('a\tbc', 10)).toBe('a\tbc');
    expect(truncateToWidth('a\tbc', 6, 3)).toBe('a\tb'); // 起 3：a→1、tab→5、b→6、c 越帽
    expect(truncateToWidth('a\tbc', 7, 3)).toBe('a\tbc');
  });

  it('段尾折点吞空格不产尾空行（尾推守卫——与 layoutParts 同律）', () => {
    expect(wrapText('abc ', 3)).toEqual(['abc']); // 修前 ['abc','']——尾推空行
    expect(wrapText('hello world! ', 12)).toEqual(['hello world!']); // 修前多一空行
    expect(wrapText('ab ', 2)).toEqual(['ab']);
    // 显式空段的空行语义不受尾推守卫影响（'\n\n' 空行保留）
    expect(wrapText('abc \n\nb', 3)).toEqual(['abc', '', 'b']);
  });

  it('折点空守卫：折点落在行首不推幽灵空行（与 foldLine/layoutParts 两引擎防线同律——挖掘 26 轮 [0]）', () => {
    // cols=1 遇双宽字素首折：current 空 used=0 即折——修前 ['', '你', '好'] 首行幽灵
    expect(wrapText('你好', 1)).toEqual(['你', '好']);
    // 吞空格路收笔后紧接宽字素：current 被吞空格清空再折——修前 ['e','c','h','o','','你']
    expect(wrapText('echo 你', 1)).toEqual(['e', 'c', 'h', 'o', '你']);
    // 禁则回送弹空格把 current 弹空：段首两空格弹丢后折点——修前 ['', '）', '你']
    // （R32 起续行按行首空白前缀宽悬挂缩进——2 空格 @2 帽 ⌊2/2⌋ = 1 列：' 你'）
    expect(wrapText('  ）你', 2)).toEqual(['）', ' 你']);
    // 显式空段的空行语义不受扰（守卫只作用于段中折点——段首空段仍产空行）
    expect(wrapText('\n你', 1)).toEqual(['', '你']);
  });

  it('禁则回送弹丢空格：续行行首不悬挂空格（空格不是排版内容）', () => {
    // 修前 ['ab',' 。']——被弹空格落新行行首，绕过「续行行首空格跳过」自规则
    expect(wrapText('ab 。', 3)).toEqual(['a', 'b。']);
    // 回送弹丢后无解（carry 越帽）即让位硬断——空格仍不占新行行首
    expect(wrapText('a 。', 2)).toEqual(['a', '。']);
    // 两个尾随空格逐个弹丢后再评估禁则回送（两空格均在行内、折点落在 。）
    expect(wrapText('ab  。', 5)).toEqual(['a', 'b。']);
  });

  it('禁则字集扩全角方/花/龟甲括号：］｝〕不可起行、［｛〔不可收行', () => {
    // 修前 ］ 不在集——行首悬挂闭合方括号（对集内在员 ） 回送护住的对照形）
    expect(wrapText('一二三四五］', 10)).toEqual(['一二三四', '五］']); // 修前 ['一二三四五','］']
    expect(wrapText('一二三四五）', 10)).toEqual(['一二三四', '五）']); // 在集对照（既有律）
    // 行尾禁则侧：开方括号不可收行——推下开行
    expect(wrapText('一二三四［五', 10)).toEqual(['一二三四', '［五']); // 修前 ［ 悬挂行尾
    for (const ch of '］｝〕') expect(isLineStartProhibited(ch)).toBe(true);
    for (const ch of '［｛〔') expect(isLineEndProhibited(ch)).toBe(true);
    // 头注宣称对齐：全角方/花/龟甲闭合形可起行为假、开形可收行为假
    expect(isLineStartProhibited('［')).toBe(false); // 开形可起行
    expect(isLineEndProhibited('］')).toBe(false); // 闭形可收行
  });
});

describe('折点空格处理（行首空格跳过）', () => {
  it('折点吞空格 + 续行行首空格不占位', () => {
    expect(wrapText('aaa bbb ccc', 3)).toEqual(['aaa', 'bbb', 'ccc']);
  });
});

describe('控制字符消毒（sanitizeDisplayText 单源）', () => {
  it('tab 缺省保留（R121——inline 主屏透传终端停靠）、tabWidth 在场定宽展开（diff 档 4）、CR 剥除、C0/DEL 剥除', () => {
    // 修前红：缺省展开两空格 'a  b'——2026-12-03 R121 翻档为保留 \t（行 aware 停靠归折行 / 落格 / 发射各面）
    expect(sanitizeDisplayText('a\tb')).toBe('a\tb');
    expect(sanitizeDisplayText('a\tb', 4)).toBe('a    b'); // diff 档 TAB_REPLACEMENT 同构
    expect(sanitizeDisplayText('a\tb', 2)).toBe('a  b'); // 显式 2 仍可注入（参数化维持）
    expect(sanitizeDisplayText('a\rb')).toBe('ab');
    expect(sanitizeDisplayText('a\r\nb')).toBe('a\nb'); // CRLF 归一 LF（段语义保留）
    expect(sanitizeDisplayText('a\x00b\x7f')).toBe('ab');
    expect(sanitizeDisplayText('plain\x1b[31mred\x1b[0m')).toBe('plainred'); // CSI 序列剥除
    expect(sanitizeDisplayText('osc\x1b]0;title\x07tail')).toBe('osctail'); // OSC 剥除（BEL 终止形）
    expect(sanitizeDisplayText('a\x1b]8;;http://x\x1b\\b')).toBe('ab'); // OSC-ST 终止形剥除（第六役组外残隙收口——engine 侧两终止形齐）
    expect(sanitizeDisplayText('a\x1b(Bb')).toBe('ab'); // 传统式序列剥除（第三形——ansi-rows 侧三形字节锁的同源面）
  });

  it('wrapText 源头消毒：tab 展开后参与折行', () => {
    // R32 词优先：词放不下词前断（修前字素贪心 ['col1  co', 'l2  col3'] 切词）
    expect(wrapText('col1\tcol2\tcol3', 8)).toEqual(['col1', 'col2', 'col3']);
  });

  it('wrapText 源头消毒：CR 剥除不产幻行', () => {
    expect(wrapText('a\rb', 8)).toEqual(['ab']);
  });
});

describe('零宽字素（孤立 ZWSP/SHY 等按 0 列记账）', () => {
  it('graphemeWidth 孤立零宽字素 → 0', () => {
    expect(graphemeWidth('\u200b')).toBe(0); // ZWSP
    expect(graphemeWidth('\u00ad')).toBe(0); // SHY
    expect(graphemeWidth('\u200d')).toBe(0); // 孤立 ZWJ（非家族内——字素层已切分）
    expect(graphemeWidth('\ufeff')).toBe(0); // BOM U+FEFF
  });

  it('ZWJ 家族内码点不受影响（整字素仍 2 列）', () => {
    expect(graphemeWidth('👨‍👩‍👧')).toBe(2); // 规则④原样——只裁孤立形
    expect(stringWidth('a\u200bb')).toBe(2); // 1 + 0 + 1——零宽不占列但两侧字素照计
  });

  it('truncateToWidth / wrapText 跳零宽字素不占列', () => {
    expect(stringWidth('aaaa\u200bbbbb')).toBe(8);
    expect(wrapText('aaaa\u200bbbbb', 4)).toEqual(['aaaa\u200b', 'bbbb']);
  });
});

describe('ellipsize 省略形截断单源（TUI 优化役 2026-09-23 收口——0 宽守卫形）', () => {
  it('不超宽原样透传（含恰等宽）', () => {
    expect(ellipsize('abc', 5)).toBe('abc');
    expect(ellipsize('abc', 3)).toBe('abc');
    expect(ellipsize('', 3)).toBe('');
  });
  it('超宽整字截断 + 省略号（截到 width-1 后缀 …）', () => {
    expect(ellipsize('abcdef', 4)).toBe('abc…');
    expect(ellipsize('中文测试', 4)).toBe('中…'); // 双宽整字——剩 1 列放不下第二字整字弃
  });
  it('0 宽守卫：width<=0 恒空串（消费位旧散形此态产 1 列 … 超帽——单源收口）', () => {
    expect(ellipsize('abc', 0)).toBe('');
    expect(ellipsize('abc', -1)).toBe('');
  });
});

describe('R121 tab 8 列停靠——wrapText / wrapGraphemes 行 aware 折行（07 篇 L206 翻档注）', () => {
  it('行内 tab 推进到下一个停靠位、原样入行集；行满时 tab 另起行；钳到行尾不越宽', () => {
    expect(wrapText('a\tb', 20)).toEqual(['a\tb']); // a@0、tab→8、b@8（宽 9）
    expect(stringWidth(wrapText('a\tb', 20)[0]!)).toBe(9);
    // 整停靠位放不下即另起行（有意分歧于 codex 钳制形——见 wrapGraphemes 头注）：
    // abcdefghi\tX @10 → tab@9 的停靠位 16 越行宽 → tab 前断、新行 tab@0 推 8 → X@8
    expect(wrapText('abcdefghi\tX', 10)).toEqual(['abcdefghi', '\tX']);
    expect(stringWidth(wrapText('abcdefghi\tX', 10)[1]!)).toBe(9);
    // 行满遇 tab：abcdefghij\tX @10 → tab 另起行、取新行停靠位（宽 8）→ X@8
    expect(wrapText('abcdefghij\tX', 10)).toEqual(['abcdefghij', '\tX']);
    expect(stringWidth(wrapText('abcdefghij\tX', 10)[1]!)).toBe(9);
    // 行未满 tab 整停靠位放得下：abcdefg\tX @10 → tab@7 推 1 → X@8（宽 9）
    expect(wrapText('abcdefg\tX', 10)).toEqual(['abcdefg\tX']);
    // 整停靠位放得下且余宽恰容：ab\tcd @10 → ab@0-1、tab→8、cd@8-9（宽 10）
    expect(wrapText('ab\tcd', 10)).toEqual(['ab\tcd']);
    // 折点悬挂 tab 弹丢（空格同律）：ab\tcde @10 → ab@0-1、tab→8、cde 放不下 → 词前断弹 tab
    expect(wrapText('ab\tcde', 10)).toEqual(['ab', 'cde']);
    // 次停靠宽强制钳（极窄行）：'a\tb' @3 → a 行、tab 钳 3 满行、b 行
    expect(wrapText('a\tb', 3)).toEqual(['a', '\t', 'b']);
  });

  it('startColumn 承接 gutter：bullet 槽 2 列前缀下 tab@2 推到 8（advance 6）——续行起列 = startColumn + 悬挂缩进', () => {
    const graphemes = splitGraphemes('a\tb');
    const rows = wrapGraphemes(graphemes, { width: 10, startColumn: 2 });
    expect(rows).toHaveLength(1);
    expect(stringWidth(graphemes.join(''), 2)).toBe(7); // a@2、tab→8、b@8 → 9 − 2
    // 续行：abcdefghij\tk @10 起 2 → 行满 tab 另起行、续行起列 2 → tab 推 6 → k@8
    const wrapped = wrapText('abcdefghij\tk', 10, { startColumn: 2, hangingIndent: false });
    expect(wrapped).toEqual(['abcdefghij', '\tk']);
    expect(stringWidth(wrapped[1]!, 2)).toBe(7);
  });

  it('四面一致：wrapText 行集（携 \\t）行 aware 宽度账 === 逐行落格推进（CellGrid.writeText 返回列）', () => {
    for (const [text, cols] of [
      ['a\tb\tc', 20],
      ['col1\tcol2\tcol3', 8],
      ['\t\tindent', 24],
      ['abcdefghi\tX\tY', 10],
    ] as const) {
      const rows = wrapText(text, cols);
      for (const row of rows) {
        expect(stringWidth(row), `row=${JSON.stringify(row)}`).toBeLessThanOrEqual(cols);
      }
      // 行集串联不丢字：折点弹丢的空白（空格 / tab 同律——tab 是可断空白）之外逐字保留
      expect(rows.join('').replace(/[ \t]/g, '')).toBe(text.replace(/[ \t]/g, ''));
    }
  });
});
