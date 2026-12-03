/**
 * 视觉行映射直锁单测（visual-lines 纯函数面）：硬折双坐标（UTF-16 长 +
 * 显示宽）/ CJK 双宽整字下移不产半字 / 字素家族（emoji 代理对 / ZWJ）跨行
 * 不撕裂 / 行尾光标归属末段 / 显示列反查半字防线 / 前缀宽 / 字素边界算术 /
 * 空串与护栏越界形（width ≤ 0 防御、col 超尾、空 map 回退）。
 *
 * 2026-12-02 TUI 对标 Codex 批 R30 editor-033 / editor-034（07 §4.1 L211 翻档）：
 * 折行由纯显示宽硬折改**词边界软折 + 超宽词字素硬折**——以空白分隔的词为
 * 单位累宽、词放不下即换段；CJK 逐字可断（宽字素两侧为词内断点）；折点
 * 空白悬挂前段行尾（段 length 含空格、width 不计——续行行首不带空格）；
 * 缩进与行尾空白不悬挂。无空白 / 无宽字素的行退化为硬折——上方既有硬折
 * 用例即退化形回归锁。
 */
import { describe, expect, it } from 'vitest';
import { stringWidth, tabStopAdvance, wrapText } from '../../engine/index.js';
import { layoutPlain } from '../markdown/layout.js';
import {
  buildVisualLineMap,
  colAtDisplayColumn,
  findVisualLineAt,
  nextGraphemeBoundary,
  prefixDisplayWidth,
  prevGraphemeBoundary,
  segmentDisplayWidth,
} from './visual-lines.js';

/** 视觉行文本形读回（段切片——与对标来源金样的 rows 形对拍；不涉段宽账） */
function rowTexts(text: string, width: number): string[] {
  return buildVisualLineMap([text], width).map((seg) => text.slice(seg.startCol, seg.startCol + seg.length));
}

describe('buildVisualLineMap 硬折映射', () => {
  it('不折行：单段全长、行号与双坐标齐', () => {
    expect(buildVisualLineMap(['hello'], 10)).toEqual([{ line: 0, startCol: 0, length: 5, width: 5 }]);
  });

  it('等宽硬折：每段恰 width 列、末段收余量', () => {
    expect(buildVisualLineMap(['aaaaaa'], 4)).toEqual([
      { line: 0, startCol: 0, length: 4, width: 4 },
      { line: 0, startCol: 4, length: 2, width: 2 },
    ]);
  });

  it('恰满一行不折（off-by-one 防线）', () => {
    expect(buildVisualLineMap(['aaa'], 3)).toEqual([{ line: 0, startCol: 0, length: 3, width: 3 }]);
  });

  it('CJK 双宽整字下移：末列剩一列放不下双宽字素、第二列不悬挂', () => {
    // 'aa中' 宽 3：'aa' 占 2 列后 '中'(2 列) 放不下 → 整字下移，首段宽 2 末列留白
    expect(buildVisualLineMap(['aa中'], 3)).toEqual([
      { line: 0, startCol: 0, length: 2, width: 2 },
      { line: 0, startCol: 2, length: 1, width: 2 },
    ]);
    // 'a中a' 宽 3：'a中' 显示恰满 3 列成一段（UTF-16 长 2 ≠ 宽 3——双坐标
    // 分账的极形），末 'a' 下移
    expect(buildVisualLineMap(['a中a'], 3)).toEqual([
      { line: 0, startCol: 0, length: 2, width: 3 },
      { line: 0, startCol: 2, length: 1, width: 1 },
    ]);
  });

  it('emoji 代理对：UTF-16 长与显示宽分账（长 2 宽 2）', () => {
    expect(buildVisualLineMap(['👍👍'], 2)).toEqual([
      { line: 0, startCol: 0, length: 2, width: 2 },
      { line: 0, startCol: 2, length: 2, width: 2 },
    ]);
  });

  it('ZWJ 家族字素跨行不撕裂（长 8 宽 2 双坐标）', () => {
    // 'x👨‍👩‍👧y' 宽 2：家族 emoji 为单字素（3 人 2+2+2 + 2 ZWJ = 8 码元、宽 2）
    const map = buildVisualLineMap(['x👨‍👩‍👧y'], 2);
    expect(map).toEqual([
      { line: 0, startCol: 0, length: 1, width: 1 },
      { line: 0, startCol: 1, length: 8, width: 2 },
      { line: 0, startCol: 9, length: 1, width: 1 },
    ]);
  });

  it('多逻辑行：逐行折串接、行号递增、空行占一段零宽', () => {
    expect(buildVisualLineMap(['ab', '', 'c'], 10)).toEqual([
      { line: 0, startCol: 0, length: 2, width: 2 },
      { line: 1, startCol: 0, length: 0, width: 0 },
      { line: 2, startCol: 0, length: 1, width: 1 },
    ]);
    // 折行与多行并存：行号随段携带
    expect(buildVisualLineMap(['aaaa', 'b'], 3)).toEqual([
      { line: 0, startCol: 0, length: 3, width: 3 },
      { line: 0, startCol: 3, length: 1, width: 1 },
      { line: 1, startCol: 0, length: 1, width: 1 },
    ]);
  });

  it('超长行多段折尽：段账两坐标闭合', () => {
    // 200 窄字素宽 80 → 80+80+40 三段
    expect(buildVisualLineMap(['a'.repeat(200)], 80)).toEqual([
      { line: 0, startCol: 0, length: 80, width: 80 },
      { line: 0, startCol: 80, length: 80, width: 80 },
      { line: 0, startCol: 160, length: 40, width: 40 },
    ]);
    // 9 个双宽中文字素宽 4 → 每段 2 字，末段 1 字
    expect(buildVisualLineMap(['中'.repeat(9)], 4)).toHaveLength(5);
    expect(buildVisualLineMap(['中'.repeat(9)], 4).at(-1)).toEqual({
      line: 0,
      startCol: 8,
      length: 1,
      width: 2,
    });
  });

  it('行首字素即超宽（width=1 遇双宽 emoji）：零长段不占视觉行（幻影空行防线）', () => {
    // 修前实测 4 段——首段 {0,0,0} 幽灵段占据一条幻影视觉行（渲染空行 /
    // 垂直导航多一步 / 迟滞高账多一行）；修后 3 段，'😀' 自身随首轮折段承载
    const map = buildVisualLineMap(['😀ab'], 1);
    expect(map).toEqual([
      { line: 0, startCol: 0, length: 2, width: 2 },
      { line: 0, startCol: 2, length: 1, width: 1 },
      { line: 0, startCol: 3, length: 1, width: 1 },
    ]);
    // 恒等分区不破：切片拼回原行
    const text = '😀ab';
    expect(map.map((seg) => text.slice(seg.startCol, seg.startCol + seg.length)).join('')).toBe(text);
    // 光标定位同步：col 0 落 '😀' 段、col 2 落 'a' 段
    expect(findVisualLineAt(map, 0, 0)).toBe(0);
    expect(findVisualLineAt(map, 0, 2)).toBe(1);
  });

  it('边界形：空文档、空行、width ≤ 0 防御不折不丢字', () => {
    expect(buildVisualLineMap([], 10)).toEqual([]);
    expect(buildVisualLineMap([''], 10)).toEqual([{ line: 0, startCol: 0, length: 0, width: 0 }]);
    // 坏参防御：非法宽整段返回（length 保真、width 记 0）
    expect(buildVisualLineMap(['abc', 'de'], 0)).toEqual([
      { line: 0, startCol: 0, length: 3, width: 0 },
      { line: 1, startCol: 0, length: 2, width: 0 },
    ]);
    expect(buildVisualLineMap(['abc'], -1)).toEqual([{ line: 0, startCol: 0, length: 3, width: 0 }]);
  });
});

describe('buildVisualLineMap URL 感知 + 悬挂缩进（R32——L206 三引擎同律：词界 / URL 原语单源 engine wrap-words）', () => {
  it('URL token 整体保留：token 内斜杠 / 连字符不作断点（修前「aa https://」/「a.io」在 // 后断开）', () => {
    expect(buildVisualLineMap(['aa https://a.io'], 14)).toEqual([
      { line: 0, startCol: 0, length: 3, width: 2 },
      { line: 0, startCol: 3, length: 12, width: 12 },
    ]);
    // 比段宽还宽的 URL 仍退化为字素硬折（break_words——编辑器无终端软折可交）
    expect(rowTexts('aa https://a.io/x/y', 10)).toEqual(['aa ', 'https://a.', 'io/x/y']);
    // 非 URL 的路径仍在斜杠后可断（文件路径不算 URL——wrapping.rs 负例集同律；
    // 「.」不是断点——main.rs 整词随其后斜杠）
    expect(rowTexts('aa src/main.rs/x', 12)).toEqual(['aa src/', 'main.rs/x']);
  });

  it('subsequentIndent：续段可用宽 = width − 缩进（副屏 ScrollView hangingIndent 档同原语）', () => {
    // 首段宽 10 放不下整词 → 次段按 10−4 = 6 重切（无缩进档次段整词容得下）
    expect(buildVisualLineMap(['aaaaaaa bbbbbbbbbb'], 10, { subsequentIndent: 4 })).toEqual([
      { line: 0, startCol: 0, length: 8, width: 7 },
      { line: 0, startCol: 8, length: 6, width: 6 },
      { line: 0, startCol: 14, length: 4, width: 4 },
    ]);
    expect(buildVisualLineMap(['aaaaaaa bbbbbbbbbb'], 10)).toEqual([
      { line: 0, startCol: 0, length: 8, width: 7 },
      { line: 0, startCol: 8, length: 10, width: 10 },
    ]);
  });

  it('三引擎对拍：同输入 foldLine / wrapText / layoutPlain 折点一致（悬挂空白裁后逐行同文）', () => {
    const corpus = [
      'hello wonderful world foo bar',
      'Run npm run typecheck before commit please',
      'see https://example.com/docs for more',
      'aa https://a.io',
      '运行 npm ci 安装依赖然后执行门禁',
      'a foo-barbaz',
      '模型回答了问题（详见下文）',
    ];
    for (const w of [6, 10, 11, 14, 20, 30]) {
      for (const t of corpus) {
        const editor = rowTexts(t, w).map((r) => r.replace(/ +$/, '')); // 折点悬挂空白不计
        expect(editor, `t=${JSON.stringify(t)} w=${w}`).toEqual(wrapText(t, w));
      }
    }
  });
});

describe('R121 tab 8 列停靠——foldLine 行 aware（三引擎同律；07 篇 L206 翻档注）', () => {
  it('三引擎对拍含 tab：foldLine / wrapText / layoutParts 同 startColumn 折点一致、行集携 \\t 原样', () => {
    const corpus = ['a\tb', 'abcdefg\tX', 'abcdefghij\tk', 'col1\tcol2\tcol3', 'ab\tcd efg\th', '\t\tindent x'];
    for (const w of [8, 10, 12, 20]) {
      for (const startColumn of [0, 2]) {
        for (const t of corpus) {
          const label = `t=${JSON.stringify(t)} w=${w} sc=${startColumn}`;
          // 编辑器折点悬挂空白留段文本不计段宽（空格 / tab 同律）——裁后与 wrapText 弹丢形对拍
          const editor = buildVisualLineMap([t], w, { startColumn }).map((seg) =>
            t.slice(seg.startCol, seg.startCol + seg.length).replace(/([^\s])[ \t]+$/, '$1'),
          );
          expect(editor, label).toEqual(wrapText(t, w, { startColumn, hangingIndent: false }));
          const layout = layoutPlain(t, w, undefined, { startColumn, hangingIndent: false }).map((row) =>
            row.map((c) => c.grapheme).join(''),
          );
          expect(layout, label).toEqual(editor);
          // 段宽 = 投影宽（行 aware——与落格展开账一致；中间段尾随悬挂空白〔空格 / tab〕
          // 不计段宽——按段文本剥尾后比对）
          const segs = buildVisualLineMap([t], w, { startColumn });
          segs.forEach((seg, k) => {
            let end = seg.startCol + seg.length;
            // 纯空白段（缩进）全计宽——有正文段才剥尾随悬挂空白（middleSegmentWidth 口径）
            if (k < segs.length - 1 && /[^\s]/.test(t.slice(seg.startCol, end))) {
              while (end > seg.startCol && /[ \t]/.test(t[end - 1]!)) end--;
            }
            expect(seg.width, label).toBe(segmentDisplayWidth(t, seg.startCol, end, startColumn));
            expect(seg.width, label).toBeLessThanOrEqual(w);
          });
        }
      }
    }
  });

  it('整停靠位放不下即另起段、续段按新起列重算（有意分歧于 codex 钳制形）；次停靠宽强制钳', () => {
    // 'abcdefghi\tX' @10 起 0：tab@9 停靠位 16 越段宽 → tab 前断、新段 tab@0 推 8 → X@8
    const map = buildVisualLineMap(['abcdefghi\tX'], 10);
    expect(map.map((s) => 'abcdefghi\tX'.slice(s.startCol, s.startCol + s.length))).toEqual(['abcdefghi', '\tX']);
    expect(map.map((s) => s.width)).toEqual([9, 9]);
    // 行满遇 tab 另起段 → tab@0 推 8 → X@8（宽 9）
    const full = buildVisualLineMap(['abcdefghij\tX'], 10);
    expect(full.map((s) => 'abcdefghij\tX'.slice(s.startCol, s.startCol + s.length))).toEqual(['abcdefghij', '\tX']);
    expect(full[1]!.width).toBe(9);
    // 起 2（编辑器 `› `）：'abcdefghij\tk' @10 → 续段 tab@2 推 6 → k@8（宽 7）
    const gutter = buildVisualLineMap(['abcdefghij\tk'], 10, { startColumn: 2 });
    expect(gutter[1]!.width).toBe(7);
    // 悬挂 tab 留前段文本不计段宽（空格同律）：'ab\tcde' @10 → tab@2 停靠位 8、cde 放不下 → 词前断；
    // 编辑器段文本含悬挂 tab（渲染越右缘裁掉）、段宽只记正文 2——裁尾后与 wrapText 弹丢形同文
    const hangTab = buildVisualLineMap(['ab\tcde'], 10);
    expect(hangTab.map((s) => 'ab\tcde'.slice(s.startCol, s.startCol + s.length).replace(/[ \t]+$/, ''))).toEqual([
      'ab',
      'cde',
    ]);
    expect(hangTab.map((s) => s.width)).toEqual([2, 3]);
    // 次停靠宽强制钳（极窄段 @3）：tab 钳 3 满段
    expect(
      buildVisualLineMap(['a\tb'], 3).map((s) => ({ ...s, text: 'a\tb'.slice(s.startCol, s.startCol + s.length) })),
    ).toEqual([
      { line: 0, startCol: 0, length: 1, width: 1, text: 'a' },
      { line: 0, startCol: 1, length: 1, width: 3, text: '\t' },
      { line: 0, startCol: 2, length: 1, width: 1, text: 'b' },
    ]);
  });

  it('列反查行 aware：prefixDisplayWidth / colAtDisplayColumn / segmentDisplayWidth 承 startColumn（光标算术与落格同账）', () => {
    expect(prefixDisplayWidth('a\tb', 3)).toBe(9); // a@0、tab→8、b@8 → 9
    expect(prefixDisplayWidth('a\tb', 3, 2)).toBe(7); // 起 2：a@2、tab@3→8、b@8 → 7
    expect(prefixDisplayWidth('a\tb', 1, 2)).toBe(1);
    // 起 2：a 占相对列 [0,1)、tab 展开区 [1,6)、b [6,7)——目标列落 tab 区内吸到 tab 首（下标 1）
    expect(colAtDisplayColumn('a\tb', 0, 1, 2)).toBe(1);
    expect(colAtDisplayColumn('a\tb', 0, 5, 2)).toBe(1);
    expect(colAtDisplayColumn('a\tb', 0, 6, 2)).toBe(2); // 相对列 6 = b 首
    expect(colAtDisplayColumn('a\tb', 0, 8, 2)).toBe(3); // 超段宽 → 段尾
    // 续段起列 0：段内 tab 自段首计（行首前缀宽差在 tab 后分歧——差式不可用）
    expect(segmentDisplayWidth('abcd\tx', 4, 6)).toBe(tabStopAdvance(0) + 1); // tab@0 → 8、x → 9
    expect(prefixDisplayWidth('abcd\tx', 6) - prefixDisplayWidth('abcd\tx', 4)).not.toBe(
      segmentDisplayWidth('abcd\tx', 4, 6),
    );
    expect(stringWidth('a\tb')).toBe(prefixDisplayWidth('a\tb', 3)); // stringWidth 与前缀宽同账
  });
});

describe('findVisualLineAt 逻辑位定位视觉行', () => {
  it('段内 col 落所在段、段界 col 落下一段开头', () => {
    const map = buildVisualLineMap(['aaaaaa'], 4); // 两段：[0,4) / [4,6)
    expect(findVisualLineAt(map, 0, 0)).toBe(0);
    expect(findVisualLineAt(map, 0, 3)).toBe(0);
    expect(findVisualLineAt(map, 0, 4)).toBe(1); // 段界 = 下一段视觉行首
  });

  it('行尾光标属末段：不落「下一段开头」也不滑到下一逻辑行', () => {
    const map = buildVisualLineMap(['aaaa', 'bb'], 4); // 行 0 一段恰满 + 行 1 一段
    expect(findVisualLineAt(map, 0, 4)).toBe(0); // 行 0 行尾留段 0
    expect(findVisualLineAt(map, 1, 0)).toBe(1);
    expect(findVisualLineAt(map, 1, 2)).toBe(1); // 行 1 行尾
  });

  it('越界回退：未知行 / 超行宽 col 回退到 map 末位', () => {
    const map = buildVisualLineMap(['aaaa', 'b'], 4);
    expect(findVisualLineAt(map, 5, 0)).toBe(1); // 未知行 → 末位
    expect(findVisualLineAt(map, 0, 9)).toBe(1); // col 超行宽 → 末位
  });

  it('空 map 回退 -1（调用方保证非空——此为兜底真身）', () => {
    expect(findVisualLineAt([], 0, 0)).toBe(-1);
  });

  it('词折下折点归属：折点空格前属前段、空格后（次词首）属次段；悬挂空白内光标仍属前段', () => {
    // 'hello world foo' @10：段 [0,6) / [6,16)——col 5（hello|␠）行 0、col 6（␠|world）行 1
    const map = buildVisualLineMap(['hello world foo'], 10);
    expect(findVisualLineAt(map, 0, 5)).toBe(0);
    expect(findVisualLineAt(map, 0, 6)).toBe(1);
    expect(findVisualLineAt(map, 0, 0)).toBe(0);
    expect(findVisualLineAt(map, 0, 15)).toBe(1); // 行尾属末段
    // 'ab    cd' @4：段 [0,6) / [6,8)——悬挂空格内的 col 2..5 皆属行 0（修前 col 4 落行 1）
    const hanging = buildVisualLineMap(['ab    cd'], 4);
    expect(findVisualLineAt(hanging, 0, 2)).toBe(0);
    expect(findVisualLineAt(hanging, 0, 3)).toBe(0);
    expect(findVisualLineAt(hanging, 0, 5)).toBe(0);
    expect(findVisualLineAt(hanging, 0, 6)).toBe(1);
  });
});

describe('colAtDisplayColumn 显示列反查 UTF-16 下标', () => {
  it('纯窄字素：显示列即 UTF-16 下标', () => {
    expect(colAtDisplayColumn('abcdef', 0, 3)).toBe(3);
    expect(colAtDisplayColumn('abcdef', 0, 0)).toBe(0);
  });

  it('CJK 半字防线：目标列落双宽字素中间吸到其首列前', () => {
    expect(colAtDisplayColumn('中文字', 0, 2)).toBe(1); // '中' 后边界
    expect(colAtDisplayColumn('中文字', 0, 1)).toBe(0); // 落 '中' 中间 → 吸到 '中' 前
    expect(colAtDisplayColumn('中文字', 0, 3)).toBe(1); // 落 '文' 中间 → 吸到 '文' 前
    expect(colAtDisplayColumn('中文字', 0, 6)).toBe(3); // 串尾
  });

  it('startCol 非零：从段起点起算（跨「中」的段内反查）', () => {
    // 'a中bcd' 从下标 1 起算：目标 2 列 → 越 '中'（1 码元 2 列）到 'b' 前
    expect(colAtDisplayColumn('a中bcd', 1, 2)).toBe(2);
    expect(colAtDisplayColumn('a中bcd', 1, 1)).toBe(1); // 落 '中' 中间吸回段起点
  });

  it('emoji 代理对同守半字防线', () => {
    expect(colAtDisplayColumn('👍👍', 0, 2)).toBe(2);
    expect(colAtDisplayColumn('👍👍', 0, 1)).toBe(0);
  });

  it('targetCols 超段宽返回段尾下标', () => {
    expect(colAtDisplayColumn('ab', 0, 99)).toBe(2);
    expect(colAtDisplayColumn('中中', 0, 99)).toBe(2);
    expect(colAtDisplayColumn('', 0, 3)).toBe(0);
  });
});

describe('prefixDisplayWidth 前缀显示宽', () => {
  it('窄字素前缀：col 即宽', () => {
    expect(prefixDisplayWidth('abc', 0)).toBe(0);
    expect(prefixDisplayWidth('abc', 2)).toBe(2);
    expect(prefixDisplayWidth('abc', 3)).toBe(3);
  });

  it('CJK 前缀按双宽计（视觉列非码元差）', () => {
    expect(prefixDisplayWidth('中ab', 1)).toBe(2); // '中' 前缀 = 2 列
    expect(prefixDisplayWidth('中ab', 2)).toBe(3);
    expect(prefixDisplayWidth('中ab', 3)).toBe(4);
  });

  it('emoji 前缀按字素整宽计', () => {
    expect(prefixDisplayWidth('👍x', 2)).toBe(2);
    expect(prefixDisplayWidth('👍x', 3)).toBe(3);
  });

  it('边界形：空行恒 0、col 超行长回整行宽', () => {
    expect(prefixDisplayWidth('', 0)).toBe(0);
    expect(prefixDisplayWidth('', 5)).toBe(0);
    expect(prefixDisplayWidth('ab', 99)).toBe(2);
  });
});

describe('字素边界算术（backspace / deleteForward 共用）', () => {
  it('prevGraphemeBoundary：col ≤ 0 归 0、窄字素逐位', () => {
    expect(prevGraphemeBoundary('abc', 0)).toBe(0);
    expect(prevGraphemeBoundary('abc', 1)).toBe(0);
    expect(prevGraphemeBoundary('abc', 3)).toBe(2);
    expect(prevGraphemeBoundary('abc', -2)).toBe(0);
  });

  it('prevGraphemeBoundary：代理对与 CJK 整素回退（不落码元中间）', () => {
    expect(prevGraphemeBoundary('a👍c', 3)).toBe(1); // 退格删整个 emoji
    expect(prevGraphemeBoundary('a👍c', 2)).toBe(1); // 码元中间 col 也吸到字素边界
    expect(prevGraphemeBoundary('中文字', 3)).toBe(2);
    expect(prevGraphemeBoundary('中文字', 1)).toBe(0);
  });

  it('prevGraphemeBoundary：col 超尾等同 col = 行长（末字素起点）', () => {
    expect(prevGraphemeBoundary('ab', 2)).toBe(1);
    expect(prevGraphemeBoundary('ab', 99)).toBe(1);
    expect(prevGraphemeBoundary('', 0)).toBe(0);
  });

  it('nextGraphemeBoundary：col ≥ 行长归行长、窄字素逐位', () => {
    expect(nextGraphemeBoundary('abc', 0)).toBe(1);
    expect(nextGraphemeBoundary('abc', 2)).toBe(3);
    expect(nextGraphemeBoundary('abc', 3)).toBe(3);
    expect(nextGraphemeBoundary('abc', 99)).toBe(3);
    expect(nextGraphemeBoundary('', 0)).toBe(0);
  });

  it('nextGraphemeBoundary：代理对与 CJK 整素前进（不落码元中间）', () => {
    expect(nextGraphemeBoundary('a👍c', 1)).toBe(3); // 前删删整个 emoji
    expect(nextGraphemeBoundary('a👍c', 3)).toBe(4);
    expect(nextGraphemeBoundary('中文字', 1)).toBe(2);
    expect(nextGraphemeBoundary('中文字', 2)).toBe(3);
  });
});

describe('buildVisualLineMap CJK 折行禁则（kinsoku——与 wrapText 三引擎同律）', () => {
  it('行首禁则：闭合标点不可起行（回送前行末字素，段映射同步）', () => {
    expect(buildVisualLineMap(['模型回答了问题（详见下文）'], 8)).toEqual([
      { line: 0, startCol: 0, length: 4, width: 8 },
      { line: 0, startCol: 4, length: 3, width: 6 },
      { line: 0, startCol: 7, length: 4, width: 8 },
      { line: 0, startCol: 11, length: 2, width: 4 },
    ]);
  });

  it('行尾禁则：开括号不可收行（推下开行）', () => {
    expect(buildVisualLineMap(['a（bc'], 3)).toEqual([
      { line: 0, startCol: 0, length: 1, width: 1 },
      { line: 0, startCol: 1, length: 2, width: 3 },
      { line: 0, startCol: 3, length: 1, width: 1 },
    ]);
  });

  it('禁则折点下段映射仍是恒等分区（切片拼回原行——光标算术无损）', () => {
    const text = '模型回答了问题（详见下文）';
    const map = buildVisualLineMap([text], 8);
    expect(map.map((seg) => text.slice(seg.startCol, seg.startCol + seg.length)).join('')).toBe(text);
    // 段宽恒 ≤ 帽（回送不产越帽段）
    for (const seg of map) expect(seg.width).toBeLessThanOrEqual(8);
  });

  it('禁则让位硬断：回送后行宽超帽即放弃（窄帽原折点保持）', () => {
    // cols=2 恰容一宽字——回送 b 得 [b,）]=3>2 放弃，纯宽折点原样
    expect(buildVisualLineMap(['ab）c'], 2)).toEqual([
      { line: 0, startCol: 0, length: 2, width: 2 },
      { line: 0, startCol: 2, length: 1, width: 2 },
      { line: 0, startCol: 3, length: 1, width: 1 },
    ]);
  });
});

describe('buildVisualLineMap 词边界软折（R30 editor-033——07 §4.1 L211 翻档回归锁）', () => {
  it('回归锁：长句在词边界断行、词中不裂（hello world foo @10 → hello / world foo）', () => {
    // 修前硬折「hello worl」/「d foo」（词中断裂）；修后 FirstFit 词折——
    // 'world foo' 整词放不下 'hello ' 行 → 词前断，折点空格悬挂前段行尾
    //（段 length 6 含空格、width 5 不计）
    expect(buildVisualLineMap(['hello world foo'], 10)).toEqual([
      { line: 0, startCol: 0, length: 6, width: 5 },
      { line: 0, startCol: 6, length: 9, width: 9 },
    ]);
  });

  it('词放得下不折（恰容 off-by-one）：ab cd @5 单段', () => {
    expect(buildVisualLineMap(['ab cd'], 5)).toEqual([{ line: 0, startCol: 0, length: 5, width: 5 }]);
    expect(buildVisualLineMap(['ab cd'], 6)).toEqual([{ line: 0, startCol: 0, length: 5, width: 5 }]);
  });

  it('词放不下即换段：折点空格归前段行尾、续行行首不带空格（abcd e @4 → abcd / e）', () => {
    // 修前硬折「abcd」/「 e」（空格折到次行首——editor-034）；修后空格悬挂
    expect(buildVisualLineMap(['abcd e'], 4)).toEqual([
      { line: 0, startCol: 0, length: 5, width: 4 },
      { line: 0, startCol: 5, length: 1, width: 1 },
    ]);
    expect(buildVisualLineMap(['ab cd'], 4)).toEqual([
      { line: 0, startCol: 0, length: 3, width: 2 },
      { line: 0, startCol: 3, length: 2, width: 2 },
    ]);
  });

  it('多空格整段悬挂：ab␠␠␠␠cd @4 → 段 [0,6) 宽 2 / cd（修前「ab␠␠」/「␠␠cd」）', () => {
    expect(buildVisualLineMap(['ab    cd'], 4)).toEqual([
      { line: 0, startCol: 0, length: 6, width: 2 },
      { line: 0, startCol: 6, length: 2, width: 2 },
    ]);
  });

  it('超长词退化为字素硬折：词比可用宽长时逐字素切、后续词整体下一段', () => {
    // 'aaaaaaaaaa' 宽 10 > 5 → 硬折 5+5；' bb' 的 bb 不被劈（修前第三段「b」/「b」）
    expect(buildVisualLineMap(['aaaaaaaaaa bb'], 5)).toEqual([
      { line: 0, startCol: 0, length: 5, width: 5 },
      { line: 0, startCol: 5, length: 6, width: 5 },
      { line: 0, startCol: 11, length: 2, width: 2 },
    ]);
    // 'abcdefgh ij' @5：'fgh ij' 放不下 → fgh 段（空格悬挂）/ ij 段（修前「fgh i」/「j」）
    expect(buildVisualLineMap(['abcdefgh ij'], 5)).toEqual([
      { line: 0, startCol: 0, length: 5, width: 5 },
      { line: 0, startCol: 5, length: 4, width: 3 },
      { line: 0, startCol: 9, length: 2, width: 2 },
    ]);
  });

  it('CJK 逐字可断：中英混排在宽字素两侧断、拉丁词不裂', () => {
    // '你好 world' @6：world 整词放不下「你好 」行 → 词前断（修前「你好 wo」/「rld」）
    expect(buildVisualLineMap(['你好 world'], 6)).toEqual([
      { line: 0, startCol: 0, length: 3, width: 4 },
      { line: 0, startCol: 3, length: 5, width: 5 },
    ]);
    // 'ab你cd' @5：词内断点在宽字素两侧——'ab你' / 'cd'（修前硬折「ab你c」/「d」）
    expect(buildVisualLineMap(['ab你cd'], 5)).toEqual([
      { line: 0, startCol: 0, length: 3, width: 4 },
      { line: 0, startCol: 3, length: 2, width: 2 },
    ]);
    // 'a你bcd' @4：'bcd' 是词 → 'a你' / 'bcd'（修前「a你bc」/「d」）
    expect(buildVisualLineMap(['a你bcd'], 4)).toEqual([
      { line: 0, startCol: 0, length: 2, width: 3 },
      { line: 0, startCol: 2, length: 3, width: 3 },
    ]);
  });

  it('纯 CJK 行与无空白拉丁行退化为硬折（既有形态零改）', () => {
    expect(buildVisualLineMap(['中'.repeat(5)], 4)).toEqual([
      { line: 0, startCol: 0, length: 2, width: 4 },
      { line: 0, startCol: 2, length: 2, width: 4 },
      { line: 0, startCol: 4, length: 1, width: 2 },
    ]);
    expect(buildVisualLineMap(['abcdefgh'], 3)).toEqual([
      { line: 0, startCol: 0, length: 3, width: 3 },
      { line: 0, startCol: 3, length: 3, width: 3 },
      { line: 0, startCol: 6, length: 2, width: 2 },
    ]);
  });

  it('字素簇不撕裂：ZWJ 家族 / 代理对在词折下仍是单原子', () => {
    // 家族 emoji（8 码元宽 2）是宽字素——两侧为断点；折点空格悬挂
    expect(buildVisualLineMap(['👨‍👩‍👧 x'], 2)).toEqual([
      { line: 0, startCol: 0, length: 9, width: 2 },
      { line: 0, startCol: 9, length: 1, width: 1 },
    ]);
    // 'a👍b c' @3：'b' 整词放不下「a👍」行 → 'a👍' / 'b c'（次段恰容 3 列）
    expect(buildVisualLineMap(['a👍b c'], 3)).toEqual([
      { line: 0, startCol: 0, length: 3, width: 3 },
      { line: 0, startCol: 3, length: 3, width: 3 },
    ]);
  });

  it('缩进与行尾空白不悬挂：行首空白是内容（放不下自成段）、行尾空白另起段', () => {
    // 缩进恰满 → 独占一行（纯空白段宽全计），词落次行
    expect(buildVisualLineMap(['    a'], 4)).toEqual([
      { line: 0, startCol: 0, length: 4, width: 4 },
      { line: 0, startCol: 4, length: 1, width: 1 },
    ]);
    // 缩进 + 词放得下 → 同段
    expect(buildVisualLineMap(['  ab'], 4)).toEqual([{ line: 0, startCol: 0, length: 4, width: 4 }]);
    // 缩进后词放不下一部分 → 吸纳词后字素硬折（空白行吸收次词）
    expect(buildVisualLineMap(['  ab'], 3)).toEqual([
      { line: 0, startCol: 0, length: 3, width: 3 },
      { line: 0, startCol: 3, length: 1, width: 1 },
    ]);
    // 行尾空白：满行后空格开新视觉行（宽全计——非悬挂）
    expect(buildVisualLineMap(['abcd  '], 4)).toEqual([
      { line: 0, startCol: 0, length: 4, width: 4 },
      { line: 0, startCol: 4, length: 2, width: 2 },
    ]);
  });

  it('不间断空格归词不可拆：abcd␣x @4 → abcd / ␣ x（U+00A0 随词起行）', () => {
    expect(buildVisualLineMap(['abcd\u00a0 x'], 4)).toEqual([
      { line: 0, startCol: 0, length: 4, width: 4 },
      { line: 0, startCol: 4, length: 3, width: 3 },
    ]);
  });

  it('tab 是可断空白（R121 起 8 列停靠行 aware）：abc⇥ a @4 → tab 停靠位 8 越段宽另起段、次停靠宽钳满段', () => {
    // 修前（tab 宽 2）：tab 悬挂前段 [0,5) 宽 3 + 'a'；R121 后 tab@3 停靠位 8 越宽 → 'abc' / '\t'（钳 3
    // 满段）/ ' a'——悬挂空白律同前（空格仍悬挂，tab 按停靠位归段）
    expect(buildVisualLineMap(['abc\t a'], 4)).toEqual([
      { line: 0, startCol: 0, length: 3, width: 3 },
      { line: 0, startCol: 3, length: 1, width: 4 },
      { line: 0, startCol: 4, length: 2, width: 2 },
    ]);
  });

  it('词折下恒等分区与段宽帽不破：切片拼回原行、悬挂不计入 width', () => {
    for (const [text, width] of [
      ['hello world foo', 10],
      ['the quick brown fox jumps', 7],
      ['模型回答了问题（详见下文）再补充一些说明文字', 8],
      ['ab    cd   ef', 4],
      ['    indented line', 6],
      ['a👍b c👨‍👩‍👧d', 3],
    ] as const) {
      const map = buildVisualLineMap([text], width);
      expect(map.map((seg) => text.slice(seg.startCol, seg.startCol + seg.length)).join('')).toBe(text);
      for (const seg of map) {
        expect(seg.width).toBeLessThanOrEqual(width);
        expect(seg.length).toBeGreaterThan(0);
      }
      // 悬挂语义：词折产生的续行行首不是空格（样本无超宽缩进 / 行尾空白 / 禁则
      // 回送空格三例外形——例外形各有专测）
      for (let i = 1; i < map.length; i++) expect(text[map[i]!.startCol]).not.toBe(' ');
    }
  });

  it('词界含断点字符之后（R30 勘正——textwrap 词分隔符集）：连字符 / 斜杠 / 破折号之后可断，断点留行尾不悬挂', () => {
    // codex wrapping_tests.rs preserves_textwrap_word_boundaries 四例 + 破折号例：
    // 'a foo-' 宽 6 + 'barbaz' 宽 6 = 12 > 10 → 断点字符后断、'-' 留行尾（修前整词硬折
    // 「a foo-barb」/「az」——词内无断点）
    expect(rowTexts('a foo-barbaz', 10)).toEqual(['a foo-', 'barbaz']);
    expect(rowTexts('a foo-barbazqux', 10)).toEqual(['a foo-', 'barbazqux']);
    expect(rowTexts('a café-barbaz', 10)).toEqual(['a café-', 'barbaz']);
    expect(rowTexts('a foo/barbaz', 10)).toEqual(['a foo/', 'barbaz']);
    expect(rowTexts('a foo—barbaz', 10)).toEqual(['a foo—', 'barbaz']);
    // 段双坐标：断点字符是正文非空白——计入前段 width（不悬挂、不吞）
    expect(buildVisualLineMap(['a foo-barbaz'], 10)).toEqual([
      { line: 0, startCol: 0, length: 6, width: 6 },
      { line: 0, startCol: 6, length: 6, width: 6 },
    ]);
  });

  it('断点字符同族各一例（连字符族 U+2010 / U+2012 / U+2013 / U+2015、除号斜杠 U+2215）', () => {
    expect(rowTexts('a foo‐barbaz', 10)).toEqual(['a foo‐', 'barbaz']); // U+2010
    expect(rowTexts('a foo‒barbaz', 10)).toEqual(['a foo‒', 'barbaz']); // U+2012
    expect(rowTexts('a foo–barbaz', 10)).toEqual(['a foo–', 'barbaz']); // U+2013
    expect(rowTexts('a foo―barbaz', 10)).toEqual(['a foo―', 'barbaz']); // U+2015
    expect(rowTexts('a foo∕barbaz', 10)).toEqual(['a foo∕', 'barbaz']); // U+2215
  });

  it('U+2011 不断行连字符不在断点集（行类 GL 粘连——L211 R30 勘正）：其处不断、超宽按字素硬折兜底', () => {
    // 'foo‑barbaz'（U+2011）是一个词：恰容 10 → 整词落一行、不在 '‑' 处断
    //（修前 U+2011 误列断点集 → ['a ', 'foo‑', 'barbaz']——产生以 '‑' 行尾的段）
    const whole = rowTexts('a foo‑barbaz', 10);
    expect(whole).toEqual(['a ', 'foo‑barbaz']);
    // 整词超宽 → 既有字素硬折兜底（按宽切、非按 '‑' 切）：'foo‑barbazqux' 宽 13 → 10 + 3
    const folded = rowTexts('a foo‑barbazqux', 10);
    expect(folded).toEqual(['a ', 'foo‑barbaz', 'qux']);
    expect([...whole, ...folded].some((row) => row.endsWith('‑'))).toBe(false); // 不产生以 U+2011 行尾的段
    // 放得下：单段不拆
    expect(buildVisualLineMap(['a foo‑bar'], 10)).toEqual([{ line: 0, startCol: 0, length: 9, width: 9 }]);
  });

  it('断点词放得下时整词不拆（a foo-bar @10 单段）；行首断点字符按词内处理（只在其后可断）', () => {
    expect(buildVisualLineMap(['a foo-bar'], 10)).toEqual([{ line: 0, startCol: 0, length: 9, width: 9 }]);
    // 行首 '-' 是词内容：'-foo-' 成段（'-' 后是断点——'foo-' 放得下不拆）、'barbazqux' 放不下换段
    expect(rowTexts('-foo-barbazqux', 10)).toEqual(['-foo-', 'barbazqux']);
    // 断点字符前不断（破折号不落行首）：'a fo—barbazqux' @10 → 'a fo—' / 'barbazqux'
    expect(rowTexts('a fo—barbazqux', 10)).toEqual(['a fo—', 'barbazqux']);
  });

  it('【须修 #6 修前红】CJK 折行禁则遇词间空白不被绕过：buildVisualLineMap(["abc「   world"], 5) 第 0 行尾不含「且零丢字不超宽', () => {
    const text = 'abc「   world';
    const map = buildVisualLineMap([text], 5);
    const slices = map.map((seg) => text.slice(seg.startCol, seg.startCol + seg.length));
    expect(slices.join('')).toBe(text);
    expect(slices[0]!.trimEnd().endsWith('「')).toBe(false);
    for (const seg of map) expect(seg.width).toBeLessThanOrEqual(5);
  });

  it('【N1 三引擎对拍 修前红】buildVisualLineMap 与 wrapText 同输入折点一致：悬挂空白 editor 入段不计宽 / wrapText 弹出，空格不丢词不黏', () => {
    // 07 篇 L206「三引擎同律」与悬挂空白分工：
    // - editor foldLine：保留源串 1:1 无损分区（光标算术无损），折点悬挂空白归前段 length、不计 width；
    // - wrapText / layoutParts（展示折行）：折点悬挂空白弹出不入新行行首；
    // - 两者对同一「开括号 + 空格 + 词」输入：段界一致（editor 每段 trimEnd 后 === wrapText 对应行），
    //   且开括号被回送进新行时其后空格随行保留、绝不与后词黏连。
    const corpus: ReadonlyArray<readonly [string, number]> = [
      ['abc「   world', 5],
      ['abc「   world', 8],
      ['abc「 world', 8],
      ['他说「 你好」然后走了', 8],
      ['x《 y', 4],
      ['a（ b', 4],
      ['引用「 空格」丢失', 6],
      ['x「 y', 3],
      ['ab「 cd', 4],
      ['a「 「 b', 6],
    ];
    for (const [text, width] of corpus) {
      const map = buildVisualLineMap([text], width);
      const slices = map.map((seg) => text.slice(seg.startCol, seg.startCol + seg.length));
      // editor 分区恒等（零丢字、零丢空格）
      expect(slices.join(''), `partition ${text}@${width}`).toBe(text);
      // 展示层与编辑层段界对拍：剥去 editor 折点悬挂尾空白后与 wrapText 逐行完全一致
      expect(
        slices.map((s) => s.trimEnd()),
        `parity ${text}@${width}`,
      ).toEqual(wrapText(text, width));
    }
  });

  it('【乙 B4 修前红】R121 foldLine 在 indent > 0 首段折向续段时，禁则回送含 \\t 按续段起列 startColumn + indent 计量', () => {
    // 场景一（行首禁则 + 含 \t 回送）：startColumn = 0, indent = 5, width = 13（续段起列 5，可用宽 8）
    // 首段 '123456a\t' 宽 7+1=8，后词 '…abcdef' 宽 7 越 13 触发词前折行；'…' 在 LINE_START_PROHIBITED 中不可起行 →
    // 须回送 'a\t' 进续段；续段起列 5 下 'a'(1) + '\t'@6→8(2) + '…'(1) = 4 ≤ 8 允许回送（'…' 不落续段行首）；
    // 修前误按首段起列 0 计 'a'(1) + '\t'@1→8(7) + '…'(1) = 9 > 8 而放弃回送，把 '…' 留在续段行首！
    const text1 = '123456a\t…abcdef';
    const map1 = buildVisualLineMap([text1], 13, { subsequentIndent: 5, startColumn: 0 });
    const slices1 = map1.map((seg) => text1.slice(seg.startCol, seg.startCol + seg.length));
    expect(slices1.join('')).toBe(text1);
    expect(slices1[0]).toBe('123456');
    expect(slices1[1]!.startsWith('…')).toBe(false); // 修前红：续段行首为行首禁则字 '…'
    expect(map1[0]!.width).toBeLessThanOrEqual(13);
    for (let i = 1; i < map1.length; i++) expect(map1[i]!.width).toBeLessThanOrEqual(8);

    // 场景二（行尾禁则 + 续段缩进）：startColumn = 0, indent = 4, width = 12（续段起列 4，可用宽 8）
    const text2 = '1234「\taaaaa';
    const map2 = buildVisualLineMap([text2], 12, { subsequentIndent: 4, startColumn: 0 });
    const slices2 = map2.map((seg) => text2.slice(seg.startCol, seg.startCol + seg.length));
    expect(slices2.join('')).toBe(text2);
    expect(slices2[0]!.trimEnd()).toBe('1234');
    expect(slices2[1]!.trimEnd()).toBe('「\taaaa');
    expect(slices2[2]).toBe('a');
    expect(map2[0]!.width).toBeLessThanOrEqual(12);
    expect(map2[1]!.width).toBeLessThanOrEqual(8);
  });
});
