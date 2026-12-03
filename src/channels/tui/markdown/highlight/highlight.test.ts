/**
 * 自研高亮器测试（批 10h——纯函数直锁）。
 *
 * 覆盖：串接恒等原文律（零丢字——消费方按原文回放布局的前提）、五类
 * token 判例、跨行 carry（块注释 / 三引号串）、单行串未闭吃行尾不跨行、
 * 语言别名归一、未知语言诚实 null、tokenStyle 主题键映射。
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME } from '../../theme/index.js';
import {
  exceedsHighlightLimits,
  highlight,
  languageForPath,
  resolveSpec,
  tokenize,
  tokenizeLine,
  tokenStyle,
} from './index.js';
import type { CarryState, HighlightToken } from './index.js';
import { JS_SPEC, PYTHON_SPEC, TS_SPEC, YAML_SPEC } from './languages.js';

/** 精确文本找 token（非 plain 类断言用——plain 有弥合不在此断言） */
function tokenOf(tokens: ReturnType<typeof tokenize>, text: string) {
  return tokens.find((t) => t.text === text);
}

/** 多语言串接恒等原文律样本 */
const FIDELITY_SAMPLES: ReadonlyArray<readonly [string, string]> = [
  ['ts', 'const x = 42; // 注释\nfoo(1); "str \'esc\'" `t`'],
  ['js', 'let x = 42; // c\nfn(`t`)'],
  ['python', 'def f(a):\n    """doc\n    string"""\n    return None # c'],
  ['bash', 'echo "hi" # c\nif [ -f x ]; then\n  ls\nfi'],
  ['sql', 'SELECT * FROM t WHERE a = 1 -- c'],
  ['yaml', 'name: bob # 注\nitems:\n  - true'],
  ['go', 'func main() {\n\tx := 0x1F // c\n}'],
  ['rust', 'fn main() {\n    let s = "中"; // c\n}'],
  ['css', 'a { color: #fff; /* c */ }'],
  ['html', '<div class="a"><!-- 注 --></div>'],
  ['markdown', '# 标题\n\n- 项 `code`\n\n> 引'],
  ['json', '{"a": [1, true, null, "s"]}'],
];

describe('highlight 自研高亮器', () => {
  it('串接恒等原文律（十二语言样本零丢字——按原文回放布局的前提）', () => {
    for (const [language, code] of FIDELITY_SAMPLES) {
      const tokens = highlight(code, language);
      expect(tokens, `语言 ${language} 应可高亮`).not.toBeNull();
      expect(tokens!.map((t) => t.text).join('')).toBe(code);
    }
  });

  it('五类 token 判例（ts：keyword/number/comment/function/string 各就位）', () => {
    const tokens = tokenize("const x = 42; // 注\nfoo(1); 's'", TS_SPEC);
    expect(tokenOf(tokens, 'const')?.type).toBe('keyword');
    expect(tokenOf(tokens, '42')?.type).toBe('number');
    expect(tokenOf(tokens, '// 注')?.type).toBe('comment');
    expect(tokenOf(tokens, 'foo')?.type).toBe('function'); // ident + ( → 函数名
    expect(tokenOf(tokens, "'s'")?.type).toBe('string');
    // 非关键字标识符归 plain（弥合律 plain 与相邻空白/符号并段——包含断言）
    expect(tokens.some((t) => t.type === 'plain' && t.text.includes('x'))).toBe(true);
  });

  it('JS 独立词表判据（js 别名同达 + JS_SPEC token 级：console=keyword、TS 类型位词剥除）', () => {
    // 别名面：js 短名 → JS_SPEC 可高亮（与 FIDELITY_SAMPLES 的 js 样本互补——
    // 此处进 token 级，样本只锁串接恒等）
    const viaAlias = highlight('let x = 1;', 'js');
    expect(viaAlias).not.toBeNull();
    expect(tokenOf(viaAlias!, 'let')?.type).toBe('keyword');
    // JS_SPEC 直测：console 入 JS 词表（runtime 调试词——与 TS_SPEC 同收）
    const tokens = tokenize('console.log("x")', JS_SPEC);
    expect(tokenOf(tokens, 'console')?.type).toBe('keyword');
    expect(tokenOf(tokens, '"x"')?.type).toBe('string');
    // 分辨形断言：TS 类型位词 interface 不入 JS 词表（JS_SPEC ≠ TS_SPEC 复述
    // ——TS 子集剥除即两词表分界的可红锚点）；plain 弥合并段用包含断言
    expect(tokenize('interface Foo {}', JS_SPEC).some((t) => t.type === 'plain' && t.text.includes('interface'))).toBe(
      true,
    );
    expect(tokenOf(tokenize('interface Foo {}', TS_SPEC), 'interface')?.type).toBe('keyword');
  });

  it('跨行 carry：块注释开于前行、闭后回常规扫描', () => {
    const tokens = tokenize('/* 开\n中间\n闭 */ const', TS_SPEC);
    expect(tokens.map((t) => t.text).join('')).toBe('/* 开\n中间\n闭 */ const');
    expect(tokens.some((t) => t.type === 'comment' && t.text.includes('中间'))).toBe(true);
    expect(tokenOf(tokens, 'const')?.type).toBe('keyword'); // 闭定界后 carry 出——后续常规扫描
  });

  it('跨行 carry：Python 三引号串（先于单引号——前缀撞车序）', () => {
    const tokens = tokenize('"""\na\n"""\nx = 1', PYTHON_SPEC);
    expect(tokens.map((t) => t.text).join('')).toBe('"""\na\n"""\nx = 1');
    expect(tokens.some((t) => t.type === 'string' && t.text.includes('a'))).toBe(true);
    expect(tokenOf(tokens, '1')?.type).toBe('number');
  });

  it('单行串未闭吃行尾不跨行（多数语言字符串不跨行的诚实近似）', () => {
    const tokens = tokenize("'abc\nconst", TS_SPEC);
    expect(tokenOf(tokens, "'abc")?.type).toBe('string'); // 未闭吃行尾
    expect(tokenOf(tokens, 'const')?.type).toBe('keyword'); // 次行常规扫描——无 carry
  });

  it('转义引号承纳（\\\\x 不闭串）', () => {
    const tokens = tokenize(`'a\\'b' x`, TS_SPEC);
    expect(tokenOf(tokens, `'a\\'b'`)?.type).toBe('string');
  });

  it('相邻同类弥合（碎片合并——消费方按类分桶免碎片）', () => {
    // 标识符 + 空白两段 plain 相邻 → 单段弥合
    expect(tokenize('abc def', TS_SPEC).filter((t) => t.type === 'plain')).toHaveLength(1);
    // 相邻同引号两串 `'a''b'` → 单 string 段
    expect(tokenize("'a''b'", TS_SPEC).filter((t) => t.type === 'string')).toHaveLength(1);
  });

  it('SQL 大小写不敏感（SELECT 大写形同 keyword）', () => {
    const tokens = highlight('SELECT x FROM t', 'sql');
    expect(tokenOf(tokens!, 'SELECT')?.type).toBe('keyword');
    expect(tokenOf(tokens!, 'FROM')?.type).toBe('keyword');
  });

  it('YAML 键位判据（ident 紧贴 : → keyword；值位 plain）', () => {
    const tokens = tokenize('name: bob', YAML_SPEC);
    expect(tokenOf(tokens, 'name')?.type).toBe('keyword');
    // ': ' 与 'bob' 相邻同类弥合为单 plain 段（包含断言）
    expect(tokens.some((t) => t.type === 'plain' && t.text.includes('bob'))).toBe(true);
  });

  it('Markdown 行首结构前缀 → keyword（标题/列表标记）', () => {
    const tokens = highlight('# 标题\n- 项', 'markdown');
    expect(tokens!.some((t) => t.type === 'keyword' && t.text === '# ')).toBe(true);
    expect(tokens!.some((t) => t.type === 'keyword' && t.text === '- ')).toBe(true);
  });

  it('别名归一：大小写/空白/长名同达', () => {
    expect(highlight('x', 'TypeScript')).not.toBeNull();
    expect(highlight('x', ' ts ')).not.toBeNull();
    expect(highlight('x', 'PY')).not.toBeNull();
  });

  it('未知语言诚实 null（不发明半高亮）', () => {
    expect(highlight('x', 'brainfuck')).toBeNull();
    expect(highlight('x', undefined)).toBeNull();
  });

  /* 2026-12-02 TUI 对标 Codex 批 R08 连带件：语法高亮扩语言（07 篇 L207 翻档注——
   * 以对标来源 codex ~250 语言清单为对位，自研词法器数据表能诚实覆盖的才列） */

  /** R08 扩语言十三种样本（注释定界 / 引号形 / 关键字集各语言形全覆盖） */
  const EXTENDED_SAMPLES: ReadonlyArray<readonly [string, string]> = [
    ['java', 'public class A { /* 块注 */ String s = "x"; // 注\nint n = 42; }'],
    ['c', "#include <stdio.h>\nint main(void) { char c = 'a'; /* c */ return 0; }"],
    ['cpp', 'namespace n { auto x = nullptr; // c\n}'],
    ['csharp', 'public async Task<int> Get() => await Task.FromResult(1); // c'],
    ['kotlin', 'fun main() { val x: Int = 1 /* c */ }'],
    ['swift', 'func f() -> Int { return 1 // c\n}'],
    ['ruby', 'def f(a) # c\n  puts "x"\nend'],
    ['php', 'function f(int $a): int { return $a; // c\n}'],
    ['toml', '[section] # c\nkey = "value"'],
    ['lua', 'local function f(x) -- c\n  return x\nend'],
    ['r', 'f <- function(x) { # c\n  return(x)\n}'],
    ['makefile', 'all: build # c\n\t@echo "hi"'],
    ['dockerfile', 'FROM node:20 # c\nRUN echo "hi"'],
  ];

  it('R08 扩语言十三种串接恒等原文律（修前：resolveSpec null 退单色）', () => {
    for (const [language, code] of EXTENDED_SAMPLES) {
      const tokens = highlight(code, language);
      expect(tokens, `语言 ${language} 应可高亮`).not.toBeNull();
      expect(tokens!.map((t) => t.text).join('')).toBe(code);
    }
  });

  it('R08 扩语言 token 级判例（关键字 / 注释 / 字符串各就位；dockerfile 指令大小写不敏感）', () => {
    expect(tokenOf(highlight('public class A {}', 'java')!, 'class')?.type).toBe('keyword');
    expect(tokenOf(highlight('int main(void) { return 0; }', 'c')!, 'return')?.type).toBe('keyword');
    expect(tokenOf(highlight('auto x = nullptr;', 'cpp')!, 'nullptr')?.type).toBe('keyword');
    expect(tokenOf(highlight('val x = 1;', 'kotlin')!, 'val')?.type).toBe('keyword');
    // 行注释整段收（前导空白归 plain 弥合——注释 token 文本恰为 '-- c'）
    expect(highlight('local x = 1 -- c', 'lua')!.some((t) => t.type === 'comment' && t.text === '-- c')).toBe(true);
    expect(tokenOf(highlight('puts "x"', 'ruby')!, '"x"')?.type).toBe('string');
    expect(tokenOf(highlight('# comment', 'dockerfile')!, '# comment')?.type).toBe('comment');
    expect(tokenOf(highlight('RUN echo "hi"', 'dockerfile')!, 'RUN')?.type).toBe('keyword');
    expect(tokenOf(highlight('run echo "hi"', 'dockerfile')!, 'run')?.type).toBe('keyword'); // ci 档
    expect(tokenOf(highlight('key = "value" # c', 'toml')!, '"value"')?.type).toBe('string');
    expect(tokenOf(highlight('f <- function(x) { }', 'r')!, 'function')?.type).toBe('keyword');
    expect(tokenOf(highlight('include $(wildcard *.mk)', 'makefile')!, 'include')?.type).toBe('keyword');
  });

  it('R08 别名面：语言名 + 扩展名 + 对标来源 codex 补丁别名（find_syntax 同对位）全同达', () => {
    for (const alias of [
      'java',
      'c',
      'h',
      'cpp',
      'c++',
      'cc',
      'cxx',
      'hpp',
      'hh',
      'hxx',
      'csharp',
      'c-sharp',
      'c#',
      'cs',
      'cu',
      'cuh',
      'cppm',
      'cxxm',
      'ixx',
      'kotlin',
      'kt',
      'kts',
      'swift',
      'ruby',
      'rb',
      'php',
      'toml',
      'lua',
      'r',
      'makefile',
      'make',
      'mk',
      'dockerfile',
      'docker',
    ]) {
      expect(highlight('x', alias), `别名 ${alias}`).not.toBeNull();
    }
    expect(tokenOf(highlight('x = nullptr;', 'c++')!, 'nullptr')?.type).toBe('keyword'); // c++ 键 → CPP_SPEC
    expect(tokenOf(highlight('x = nullptr;', 'ixx')!, 'nullptr')?.type).toBe('keyword'); // cu/ixx 族归 cpp（codex 同律）
    // 覆盖外诚实退单色维持：diff 的行首 +/- 前缀形非本词法器所能（不发明半高亮）
    expect(highlight('x', 'diff')).toBeNull();
    expect(highlight('x', 'objective-c')).toBeNull();
  });

  it('R08 languageForPath：新扩展名直查 ALIASES 一跳（diff 段体语法着色入口随扩）', () => {
    expect(languageForPath('src/A.java')).toBe('java');
    expect(languageForPath('lib/foo.c')).toBe('c');
    expect(languageForPath('inc/bar.h')).toBe('h');
    expect(languageForPath('x/y.cpp')).toBe('cpp');
    expect(languageForPath('z/zz.hpp')).toBe('hpp');
    expect(languageForPath('P.cs')).toBe('cs');
    expect(languageForPath('M.kt')).toBe('kt');
    expect(languageForPath('s.rb')).toBe('rb');
    expect(languageForPath('i.php')).toBe('php');
    expect(languageForPath('c.toml')).toBe('toml');
    expect(languageForPath('m.lua')).toBe('lua');
    expect(languageForPath('a.R')).toBe('r');
    expect(languageForPath('x.mk')).toBe('mk');
  });

  it('tokenStyle 五类各映主题键（fg 单源 = ResolvedTheme 高亮键族）', () => {
    expect(tokenStyle('keyword', DEFAULT_THEME)).toEqual({ fg: DEFAULT_THEME.codeKeyword });
    expect(tokenStyle('string', DEFAULT_THEME)).toEqual({ fg: DEFAULT_THEME.codeString });
    expect(tokenStyle('comment', DEFAULT_THEME)).toEqual({ fg: DEFAULT_THEME.codeComment });
    expect(tokenStyle('number', DEFAULT_THEME)).toEqual({ fg: DEFAULT_THEME.codeNumber });
    expect(tokenStyle('function', DEFAULT_THEME)).toEqual({ fg: DEFAULT_THEME.codeFunction });
  });

  /* 挖掘 39 轮件 I：languageForPath 路径扩展名直查（ALIASES 一跳零新表） */

  it('languageForPath：扩展名小写直查 ALIASES 命中即键名（含 mts/htm 补键与大写归一）', () => {
    expect(languageForPath('src/a.ts')).toBe('ts');
    expect(languageForPath('comp.tsx')).toBe('tsx');
    expect(languageForPath('x.mts')).toBe('mts'); // 39 轮补键
    expect(languageForPath('page.htm')).toBe('htm'); // 39 轮补键
    expect(languageForPath('Script.PY')).toBe('py'); // 大写归一
    expect(languageForPath('dir.zzz')).toBeUndefined(); // 未知扩展名缺席
    expect(languageForPath('noext')).toBeUndefined(); // 无扩展名缺席
    expect(languageForPath('.gitignore')).toBeUndefined(); // 首点隐藏文件形缺席
    expect(languageForPath('C:\\x\\a.rs')).toBe('rs'); // 反斜杠分隔符
  });

  it('languageForPath 返回键可直接作 highlight 语言形（一跳闭环）', () => {
    const lang = languageForPath('a.mts');
    expect(lang).toBe('mts');
    expect(highlight('const x = 1;', lang)).not.toBeNull(); // mts → TS_SPEC 在册
  });

  /* 挖掘 41 轮件 II：tokenizeLine 增量单行入口（开栏代码块逐行续算） */

  it('【件 II】tokenizeLine 逐行 fold ≡ tokenize 全量（对拍锁——含块注释/三引号跨行承载链）', () => {
    // 跨行承载语料（TS 块注释跨行 + Python 三引号串跨行 + 空行/注释边界）
    const langs: readonly (readonly [string, string, typeof TS_SPEC | typeof PYTHON_SPEC])[] = [
      ['ts', '/* 跨行\n注释未闭\n仍开 */ const x = 1; // 尾注', TS_SPEC],
      ['ts', 'const a = 1;\n\n/* 中段注释 */\nfoo(`t`)', TS_SPEC],
      ['python', 's = """三引号\n跨行串"""\ndef f():\n    return None', PYTHON_SPEC],
      ['python', 'x = 1\n# 行注释\ndoc = """未闭', PYTHON_SPEC],
    ];
    for (const [language, code, spec] of langs) {
      const whole = tokenize(code, spec);
      // 逐行 fold：carry 链传递 + '\n' plain 弥合（tokenize 外层同律）
      const folded: HighlightToken[] = [];
      let carry: CarryState | null = null;
      const lines = code.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const r = tokenizeLine(lines[i]!, spec, carry);
        carry = r.carryOut;
        const withNl: HighlightToken[] = [...r.tokens];
        if (i < lines.length - 1) withNl.push({ type: 'plain', text: '\n' });
        for (const t of withNl) {
          const last = folded.at(-1);
          if (last !== undefined && last.type === t.type)
            folded[folded.length - 1] = { type: t.type, text: last.text + t.text };
          else folded.push({ ...t });
        }
      }
      expect(folded, `语言 ${language} 逐行 fold 应与全量 tokenize 同产`).toEqual(whole);
      // 串接恒等原文律双面（fold 腿同守零丢字）
      expect(folded.map((t) => t.text).join('')).toBe(code);
    }
  });

  /* R115 ③：高亮上限短路（codex render/highlight.rs:652-667 三阈值前两档） */

  it('R115 exceedsHighlightLimits：总字节 > 512 KiB 或总行数 > 10 000 整段跳过高亮（边界值不触发）', () => {
    expect(exceedsHighlightLimits(512 * 1024, 10_000)).toBe(false); // 恰等两帽不触发
    expect(exceedsHighlightLimits(512 * 1024 + 1, 1)).toBe(true);
    expect(exceedsHighlightLimits(1, 10_001)).toBe(true);
  });

  it('【修前红】原型链键防御：resolveSpec / highlight / languageForPath 对 constructor / toString / __proto__ 返回空不崩', () => {
    for (const key of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
      expect(resolveSpec(key)).toBeNull();
      expect(highlight('const x = 1;', key)).toBeNull();
      expect(languageForPath(`foo.${key}`)).toBeUndefined();
    }
  });
});
