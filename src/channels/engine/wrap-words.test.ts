/**
 * 词优先折行原语测试（07 §4.1 引擎节件 2 增件——2026-12-02 TUI 对标 Codex 批 R32，
 * L206 整字三原语条翻档）。
 *
 * URL 判定启发式用例逐条移植对标来源 codex tui/src/wrapping.rs 测试段
 * （text_contains_url_like_matches_expected_tokens / _rejects_non_urls /
 * line_has_mixed_url_and_non_url_tokens_* / adaptive_wrap_line_* 族）。
 */
import { describe, expect, it } from 'vitest';
import {
  canBreakInsideWord,
  hangingIndentOf,
  isBreakableSpace,
  isSubstantiveNonUrlToken,
  isUrlLikeToken,
  textContainsUrlLike,
  textHasMixedUrlAndNonUrlTokens,
  textIsUrlOnly,
  trimUrlToken,
  urlBranchOf,
  urlTokenRanges,
  wrapGraphemes,
  wrapText,
} from './wrap-words.js';
import { splitGraphemes, stringWidth } from './width.js';

/** 行集 → 文本行（按下标列表取字素拼接；折点悬挂空白不在行内） */
function rowsToLines(graphemes: readonly string[], rows: readonly (readonly number[])[]): string[] {
  return rows.map((row) => row.map((k) => graphemes[k]!).join(''));
}

function wrap(
  text: string,
  width: number,
  options?: { subsequentIndent?: number; urlOnly?: 'split' | 'unwrap' },
): string[] {
  const graphemes = splitGraphemes(text);
  return rowsToLines(graphemes, wrapGraphemes(graphemes, { width, ...options }));
}

describe('URL 判定启发式（对标来源 codex tui/src/wrapping.rs:474-680 逐条移植）', () => {
  it('剥首尾标点集 ()[]{}<>,.;:!"\'——trim_url_token 同集', () => {
    expect(trimUrlToken('(https://example.com/x)')).toBe('https://example.com/x');
    expect(trimUrlToken('"www.example.com".')).toBe('www.example.com');
    expect(trimUrlToken('<ftp://host/p>;')).toBe('ftp://host/p');
    expect(trimUrlToken("'{a}'")).toBe('a'); // ' { } 均在集——逐层剥到非集字符
  });

  it('正例集（wrapping.rs text_contains_url_like_matches_expected_tokens 同集）', () => {
    const positives = [
      'https://example.com/a/b',
      'ftp://host/path',
      'www.example.com/path?x=1',
      'example.test/path#frag',
      'localhost:3000/api',
      '127.0.0.1:8080/health',
      '(https://example.com/wrapped-in-parens)',
    ];
    for (const text of positives) expect(textContainsUrlLike(text), text).toBe(true);
    expect(textContainsUrlLike('myapp://open/some/path')).toBe(true); // 自定义 scheme
  });

  it('负例集（text_contains_url_like_rejects_non_urls 同集——文件路径不算 URL）', () => {
    const negatives = ['src/main.rs', 'foo/bar', 'key:value', 'just-some-text-with-dashes', 'hello.world'];
    for (const text of negatives) expect(textContainsUrlLike(text), text).toBe(false);
    expect(textContainsUrlLike('localhost:99999/path')).toBe(false); // 端口越界
    expect(textContainsUrlLike('example.com:abc/path')).toBe(false); // 非数字端口
    expect(textContainsUrlLike('https://')).toBe(false); // 空 host
  });

  it('裸 host 仅 www. 起头才无需 trailer（is_bare_url_like 注）', () => {
    expect(isUrlLikeToken('www.example.com')).toBe(true);
    expect(isUrlLikeToken('example.com')).toBe(false);
    expect(isUrlLikeToken('example.com/')).toBe(true); // 有 trailer（空路径）
  });

  it('混合判定：装饰性标记（列表符 / 有序标记 / 竖线）不算非 URL 实义 token', () => {
    expect(textHasMixedUrlAndNonUrlTokens('see https://example.com/path for details')).toBe(true);
    expect(textHasMixedUrlAndNonUrlTokens('  │ https://example.com/path')).toBe(false);
    expect(textHasMixedUrlAndNonUrlTokens('1. https://example.com/path')).toBe(false);
    expect(textHasMixedUrlAndNonUrlTokens('- https://example.com/path')).toBe(false);
    expect(isSubstantiveNonUrlToken('•')).toBe(false);
    expect(isSubstantiveNonUrlToken('2)')).toBe(false);
    expect(isSubstantiveNonUrlToken('see')).toBe(true);
    expect(isSubstantiveNonUrlToken('.')).toBe(false); // 剥标点后空
    // Unicode 字母数字口径（Rust char::is_alphanumeric）：CJK 实义词算实义——中文正文夹 URL 是混合行
    expect(isSubstantiveNonUrlToken('见')).toBe(true);
    expect(urlBranchOf('见 https://example.com/b 尾随')).toBe('mixed');
    expect(urlBranchOf('运行 npm ci https://example.com/x 安装')).toBe('mixed');
  });

  it('urlTokenRanges：ASCII 空白切 token、URL 样者记下标区间（编辑器 foldLine 共消费）', () => {
    expect(urlTokenRanges(splitGraphemes('see https://a.io/x, ok'))).toEqual([[4, 19]]);
    expect(urlTokenRanges(splitGraphemes('src/main.rs foo'))).toEqual([]);
  });

  it('三分支判定：none / url-only / mixed', () => {
    expect(urlBranchOf('hello world')).toBe('none');
    expect(textIsUrlOnly('https://example.com/a/b')).toBe(true);
    expect(textIsUrlOnly('• https://example.com/a/b')).toBe(true);
    expect(urlBranchOf('see https://example.com/a/b')).toBe('mixed');
    expect(urlBranchOf('https://a.io https://b.io')).toBe('url-only'); // 多 URL 无实义词
  });
});

describe('词界规则（L211 R30 同集单源——编辑器 foldLine 与本件共消费）', () => {
  it('可断空白：空白但不含不间断空格三件', () => {
    expect(isBreakableSpace(' ')).toBe(true);
    expect(isBreakableSpace('\t')).toBe(true);
    expect(isBreakableSpace(' ')).toBe(false);
    expect(isBreakableSpace(' ')).toBe(false);
    expect(isBreakableSpace('a')).toBe(false);
  });

  it('词内断点：连字符 / 斜杠 / 破折号之后、宽字素两侧；拉丁词内不断', () => {
    expect(canBreakInsideWord('a', 1, 'b', 1)).toBe(false);
    expect(canBreakInsideWord('-', 1, 'b', 1)).toBe(true);
    expect(canBreakInsideWord('/', 1, 'b', 1)).toBe(true);
    expect(canBreakInsideWord('—', 1, 'b', 1)).toBe(true);
    expect(canBreakInsideWord('文', 2, 'a', 1)).toBe(true);
    expect(canBreakInsideWord('a', 1, '文', 2)).toBe(true);
    expect(canBreakInsideWord('‑', 1, 'b', 1)).toBe(false); // 不断行连字符
  });
});

describe('wrapGraphemes 词优先折行（FirstFit + break_words + 禁则回送）', () => {
  it('长句按词断（wrapping.rs word_wrap_does_not_split_words_simple_english 金样 @40）', () => {
    const sample =
      'Years passed, and Willowmere thrived in peace and friendship. Mira’s herb garden flourished with both ordinary and enchanted plants, and travelers spoke of the kindness of the woman who tended them.';
    expect(wrap(sample, 40)).toEqual([
      'Years passed, and Willowmere thrived in',
      'peace and friendship. Mira’s herb garden',
      'flourished with both ordinary and',
      'enchanted plants, and travelers spoke of',
      'the kindness of the woman who tended',
      'them.',
    ]);
  });

  it('超宽词字素切（textwrap break_apart 语义——首块按整行宽、不填前行余位）', () => {
    expect(wrap('aa bbbbbbbbbb', 6)).toEqual(['aa', 'bbbbbb', 'bbbb']);
    expect(wrap('a_very_long_token_without_spaces_to_force_wrapping', 20)).toEqual([
      'a_very_long_token_wi',
      'thout_spaces_to_forc',
      'e_wrapping',
    ]);
    expect(wrap('hello-world', 7)).toEqual(['hello-', 'world']); // 连字符处可断
  });

  it('折点行尾空格修掉 + 词间多空格不落续行行首（wrapping.rs 金样）', () => {
    expect(wrap('hello   world', 8)).toEqual(['hello', 'world']);
    expect(wrap('hello world', 5)).toEqual(['hello', 'world']);
  });

  it('首行前导空白保留（leading_spaces_preserved_on_first_line）', () => {
    expect(wrap('   hello', 8)).toEqual(['   hello']);
  });

  it('CJK 逐字可断 + 禁则回送维持（既有 wrapText 用例同值）', () => {
    expect(wrap('模型回答了问题（详见下文）', 8)).toEqual(['模型回答', '了问题', '（详见下', '文）']);
    expect(wrap('aaaaaaaaaa。', 10)).toEqual(['aaaaaaaaa', 'a。']);
    expect(wrap('ab）c', 3)).toEqual(['a', 'b）', 'c']);
    expect(wrap('ab）c', 2)).toEqual(['ab', '）', 'c']);
    expect(wrap('a（bc', 3)).toEqual(['a', '（b', 'c']);
    expect(wrap('ab 。', 3)).toEqual(['a', 'b。']);
    expect(wrap('  ）你', 2)).toEqual(['）', '你']);
    expect(wrap('一二三四五］', 10)).toEqual(['一二三四', '五］']);
  });

  it('整字独行 + 幽灵空行守卫（既有律）', () => {
    expect(wrap('你好', 1)).toEqual(['你', '好']);
    expect(wrap('echo 你', 1)).toEqual(['e', 'c', 'h', 'o', '你']);
    expect(wrap(`x👨‍👩‍👧`, 1)).toEqual(['x', '👨‍👩‍👧']);
  });

  it('行集分割律：每行字素下标升序、串联即入参全列（不丢字）；折点空白弹丢', () => {
    const graphemes = splitGraphemes('aa bb');
    expect(wrapGraphemes(graphemes, { width: 2 })).toEqual([
      [0, 1],
      [3, 4],
    ]);
    // 末行尾随空白在行内为内容（放得下保留）
    expect(wrapGraphemes(splitGraphemes('ab  '), { width: 5 })).toEqual([[0, 1, 2, 3]]);
    // 禁则回送弹丢折点空格：新行 = 回送字素 + 新词（下标不连续——区间模型不可表达之形）
    expect(wrapGraphemes(splitGraphemes('ab 。'), { width: 3 })).toEqual([[0], [1, 3]]);
    // 行尾空白放不下丢弃（尾推守卫）
    expect(wrapGraphemes(splitGraphemes('abc '), { width: 3 })).toEqual([[0, 1, 2]]);
  });

  it('URL 感知：混合行 URL 整体保留、普通词按词界换行', () => {
    expect(wrap('see https://example.com/path and keep strikethrough intact while wrapping prose', 36)).toEqual([
      'see https://example.com/path and',
      'keep strikethrough intact while',
      'wrapping prose',
    ]);
    // URL 比普通词宽但 ≤ 行宽：URL 独占一行不切
    expect(wrap('see https://example.com/very/long ok', 30)).toEqual(['see', 'https://example.com/very/long', 'ok']);
  });

  it('URL 感知：混合行仍超宽回退 break_words（URL 字素切到行宽内——不溢出）', () => {
    expect(wrap('see https://ex.com/a/b/c/d/e/f/g/h/i/j/k/l/m/n/o/p/q ok', 20)).toEqual([
      'see',
      'https://ex.com/a/b/c',
      '/d/e/f/g/h/i/j/k/l/m',
      '/n/o/p/q ok',
    ]);
  });

  it('URL 感知：整行仅 URL——缺省 split 切到行宽内；unwrap 档单行不预折', () => {
    const url = 'https://example.com/a/very/long/path/that/exceeds?query=1#frag';
    expect(wrap(url, 20)).toEqual(['https://example.com/', 'a/very/long/path/tha', 't/exceeds?query=1#fr', 'ag']);
    expect(wrap(url, 20, { urlOnly: 'unwrap' })).toEqual([url]);
    // 装饰性前缀不破坏 URL-only 判定
    expect(wrap(`• ${url}`, 20, { urlOnly: 'unwrap' })).toEqual([`• ${url}`]);
    // 非超宽行不受档影响
    expect(wrap('see https://ex.com', 30, { urlOnly: 'unwrap' })).toEqual(['see https://ex.com']);
  });

  it('悬挂缩进：续行缩进 subsequentIndent 列、续行可用宽随之收窄（RtOptions subsequent_indent 同律）', () => {
    // wrapping.rs with_initial_and_subsequent_indents 同形：首行 8、续行 6
    expect(wrap('hello world foo', 8, { subsequentIndent: 2 })).toEqual(['hello', 'world', 'foo']);
    // 续行宽收窄使超长 token 按续行宽重切（adaptive_wrap_line_mixed_line_resplits 金样同形——
    // 金样的 URL 比续行宽还宽，本仓混合行回退 break_words 会切它，故换等宽可容的短 URL）
    expect(wrap('abcdefghijklmnopqrst a.co/x', 10, { subsequentIndent: 4 })).toEqual([
      'abcdefghij',
      'klmnop',
      'qrst',
      'a.co/x',
    ]);
    // 无缩进对照：续行可容 "world foo"
    expect(wrap('hello world foo', 11)).toEqual(['hello world', 'foo']);
  });

  it('hangingIndentOf：行首空白前缀宽为悬挂缩进、帽 = ⌊宽/2⌋', () => {
    expect(hangingIndentOf(splitGraphemes('    foo bar'), 40)).toBe(4);
    expect(hangingIndentOf(splitGraphemes('foo bar'), 40)).toBe(0);
    expect(hangingIndentOf(splitGraphemes('          foo'), 12)).toBe(6); // 深缩进受帽
  });

  it('空行集：单空行', () => {
    expect(wrapGraphemes([], { width: 5 })).toEqual([[]]);
  });
});

describe('词优先折行（2026-12-02 R32——L206 整字三原语条翻档；原语 wrap-words 件，本件薄壳同律）', () => {
  it('长句按词断、折点行尾无空格（修前字素贪心切词 + 行尾留空格）', () => {
    expect(wrapText('hello wonderful world foo bar', 11)).toEqual(['hello', 'wonderful', 'world foo', 'bar']);
    expect(wrapText('Run npm run typecheck before commit please', 30)).toEqual([
      'Run npm run typecheck before',
      'commit please',
    ]);
    for (const line of wrapText('hello wonderful world foo bar', 11)) expect(line.endsWith(' ')).toBe(false);
  });

  it('超宽词字素切（放不下的词才按字素切——首块按整行宽不填前行余位）', () => {
    expect(wrapText('Hello World', 8)).toEqual(['Hello', 'World']);
    expect(wrapText('aa bbbbbbbbbb', 6)).toEqual(['aa', 'bbbbbb', 'bbbb']);
  });

  it('CJK 与禁则：逐字可断、闭合标点不起行、开括号不收行', () => {
    expect(wrapText('运行 npm ci 安装依赖然后执行门禁', 20)).toEqual(['运行 npm ci 安装依赖', '然后执行门禁']);
    expect(wrapText('然后执行 npm run typecheck 门禁', 20)).toEqual(['然后执行 npm run', 'typecheck 门禁']);
  });

  it('URL 感知：混合行 URL 整体保留（修前任意字符处断开）', () => {
    expect(wrapText('see https://example.com/a/very/long/path/that/exceeds?query=1#frag here', 20)).toEqual([
      'see',
      'https://example.com/',
      'a/very/long/path/tha',
      't/exceeds?query=1#fr',
      'ag here',
    ]);
    expect(wrapText('see https://example.com/docs for more', 24)).toEqual([
      'see',
      'https://example.com/docs',
      'for more',
    ]);
  });

  it('URL 感知：整行仅 URL——缺省 split 切到行宽内；unwrap 档不预折', () => {
    const url = 'https://example.com/a/very/long/path/that/exceeds?query=1#frag';
    expect(wrapText(url, 20)).toEqual(['https://example.com/', 'a/very/long/path/tha', 't/exceeds?query=1#fr', 'ag']);
    expect(wrapText(url, 20, { urlOnly: 'unwrap' })).toEqual([url]);
    expect(wrapText('see ' + url, 20, { urlOnly: 'unwrap' })).toHaveLength(5); // 混合行不受档影响（see + 三块 + ag）
  });

  it('悬挂缩进：续行缩进 = 行首空白前缀宽（insert_history.rs leading_whitespace_prefix 同律）', () => {
    expect(wrapText('    indented line that is long enough to wrap around here', 24)).toEqual([
      '    indented line that',
      '    is long enough to',
      '    wrap around here',
    ]);
    // 无前导空白零缩进
    expect(wrapText('no indent line that is long enough to wrap around', 24)).toEqual([
      'no indent line that is',
      'long enough to wrap',
      'around',
    ]);
    // 深缩进受 ⌊宽/2⌋ 帽：20 空格 @24 → 悬挂 12
    expect(wrapText('                    deep indent wrap around here', 24)).toEqual([
      '                    deep',
      '            indent wrap',
      '            around here',
    ]);
    // 消费位可关（行集须 verbatim 回锚源串的面——wrapTextSegments）
    expect(wrapText('    indented line that is long enough to wrap around here', 24, { hangingIndent: false })).toEqual(
      ['    indented line that', 'is long enough to wrap', 'around here'],
    );
  });

  it('【须修 #6 修前红】CJK 折行禁则遇词间空白不被绕过：abc「   world @5 不把「留在第 0 行行尾', () => {
    const lines = wrapText('abc「   world', 5);
    expect(lines[0]!.endsWith('「')).toBe(false);
    expect(lines[0]).toBe('abc');
  });

  it('【N1 修前红】开括号 + 空格 + 词在词前折行：不丢空格、不黏词（首轮须修 #6 清偿自身引入的回归）', () => {
    // 修前（e3579c8）：禁则检查前无条件弹尾空白 → 空格被丢、「 被回送携入新行与 world 黏连
    expect(wrapText('abc「 world', 8)).toEqual(['abc', '「 world']);
    expect(wrapText('他说「 你好」然后走了', 8)).toEqual(['他说', '「 你', '好」然后', '走了']);
    expect(wrapText('x《 y', 4)).toEqual(['x', '《 y']);
    expect(wrapText('a（ b', 4)).toEqual(['a', '（ b']);
    // 首轮须修 #6 成果维持且不黏词：'「   ' 占满 5 列，词前折行把 '「' 独立推至第 1 行、'world' 落第 2 行
    expect(wrapText('abc「   world', 5)).toEqual(['abc', '「', 'world']);
  });

  it('【N1 不变量锁】两不变量：禁则字不黏后词（不丢空格）∧ 第 0 行行尾不留行尾禁则字', () => {
    const OPENERS = '（【「『〈《［｛〔';
    // 语料：「前文 + 开括号 + 空格 + 词」× 多宽——覆盖宽裕 / 紧凑 / 多空格 / 连续开括号形
    const corpus: Array<[string, number, boolean]> = [];
    for (const open of OPENERS) {
      for (const w of [3, 4, 5, 6, 8, 10, 12]) {
        // 第 3 元 = 第 0 行在开括号前确有前文且单开括号宽≤w，故第 0 行行尾必不留开括号
        corpus.push(
          [`abc${open} world`, w, true],
          [`abc${open}   world`, w, true],
          [`x${open} y`, w, true],
          [`ab${open} cd`, w, true],
        );
        corpus.push([`a${open}${open} b`, w, w !== 5], [`${open} word`, w, false]);
      }
    }
    for (const [text, cols, checkLine0NoOpener] of corpus) {
      const lines = wrapText(text, cols);
      const label = `${JSON.stringify(text)}@${cols}`;
      // 不变量①（首轮须修 #6 成果）：第 0 行行尾不留行尾禁则字（开括号前有前文可收行时）
      if (checkLine0NoOpener && lines.length > 1) {
        expect(
          OPENERS.includes(lines[0]!.trimEnd().slice(-1)),
          `${label} 第0行行尾禁则字 ${JSON.stringify(lines)}`,
        ).toBe(false);
      }
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        // 不变量②（不丢空格、不黏词）：行内紧跟在词前空格之前的开括号，折后同一行内后继必为空白（或行尾已折）
        for (let pos = 0; pos < line.length; pos++) {
          const ch = line[pos]!;
          if (!OPENERS.includes(ch)) continue;
          const next = line[pos + 1];
          if (next === undefined || OPENERS.includes(next)) continue; // 独行/尾开括号或连续开括号
          // 本语料所有非连续开括号在源串中后均紧跟空白 → 同行紧邻非空白即黏词丢空格
          expect(/\s/.test(next), `${label} line=${i} 黏词 ${JSON.stringify(line)}`).toBe(true);
        }
        // 每行显示宽 ≤ 帽（本语料无单字素超 cols 独行形）
        expect(stringWidth(line), `${label} 越帽 line=${i}`).toBeLessThanOrEqual(cols);
      }
      // 不丢字：行集拼接剔空白后与源串剔空白逐字等价
      expect(lines.join('').replace(/\s/g, ''), label).toBe(text.replace(/\s/g, ''));
    }
  });

  it('【说明级 #10 修前红】超宽前导空格不膨胀：wrapText("      hello", 4) 总空格宽不超原前导空格且每行不越宽', () => {
    const lines = wrapText('      hello', 4);
    const totalSpaces = lines
      .join('')
      .split('')
      .filter((ch) => ch === ' ').length;
    expect(totalSpaces).toBeLessThanOrEqual(6);
    expect(lines.map((l) => l.trim()).join('')).toBe('hello');
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(4);
  });

  it('【说明级 #10 修前红】urlBranchOf 按 Unicode 空白（含全角空格）分词，不把全角空格分隔的中文正文误判 url-only', () => {
    expect(urlBranchOf('https://example.com　中文正文')).toBe('mixed');
    const graphemes = splitGraphemes('https://example.com　中文正文');
    const ranges = urlTokenRanges(graphemes);
    expect(ranges).toHaveLength(1);
    expect(graphemes.slice(ranges[0]![0], ranges[0]![1]).join('')).toBe('https://example.com');
  });

  it('【乙 B4 修前红】R121 wrapGraphemes 禁则回送含 \\t 按新行起列投影计宽，不越帽且与 foldLine 一致', () => {
    // '1234「\tabcdef' @12：'「\t' 回送新行后占 2 + 6 = 8 列，仅可再纳 4 字符 'abcd'（满 12 列），'ef' 落第 3 行
    const lines = wrapText('1234「\tabcdef', 12);
    expect(lines).toEqual(['1234', '「\tabcd', 'ef']);
    for (const line of lines) expect(stringWidth(line)).toBeLessThanOrEqual(12);
    // 带续行缩进（subsequentIndent = 4）：'1234「\taaaaa' @12（续行起列 4，可用宽 8）
    // 续行 '「'@4→6（2）+ '\t'@6→8（2）+ 'aaaa'（4）= 8 ≤ 8，'「' 正确回送且每行不越帽
    const indented = wrap('1234「\taaaaa', 12, { subsequentIndent: 4 });
    expect(indented[0]).toBe('1234');
    expect(indented[1]).toBe('「\taaaa');
    expect(indented[2]).toBe('a');
    expect(stringWidth(indented[1]!, 4)).toBeLessThanOrEqual(8);
  });

  it('【乙 N2 修前红】R121 wrapGraphemes 行尾 \\t 放不下时同普通尾空格丢弃，不产幽灵纯空白尾行；纯 \\t 行在极窄屏仍钳制保留', () => {
    expect(wrapText('abc\t', 5)).toEqual(['abc']);
    expect(wrap('abc\t', 5)).toEqual(['abc']);
    // 【二轮乙说明 #1 修前红】极窄屏纯 \t 行不应被尾随丢弃守卫清空成 [""]
    expect(wrapText('\t', 5)).toEqual(['\t']);
    expect(wrap('\t', 5)).toEqual(['\t']);
  });
});
